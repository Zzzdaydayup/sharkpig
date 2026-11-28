import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  decayCanteen, feedGain, canFeed, applyFeed,
  DECAY_MIN_PER_POINT, MAX_DECAY_MINUTES, FULL_GUARD,
} from '../../core/canteen.js';

const T = 1_700_000_000_000;
const MIN = 60_000;

test('衰减：每 15 分钟掉一点', () => {
  const r = decayCanteen({ satiety: 80, thirst: 60, lastDecayAt: T }, { now: T + 15 * MIN });
  assert.equal(r.decayed, true);
  assert.equal(r.minutes, 15);
  assert.equal(r.patch.satiety, 80 - 15 / DECAY_MIN_PER_POINT.satiety);
  assert.equal(r.patch.thirst, 60 - 15 / DECAY_MIN_PER_POINT.thirst);
  assert.equal(r.patch.lastDecayAt, T + 15 * MIN);
});

test('衰减：离线最多按 8 小时结算（睡一觉不会直接见底）', () => {
  const r = decayCanteen({ satiety: 100, thirst: 100, lastDecayAt: T }, { now: T + 24 * 60 * MIN });
  assert.equal(r.minutes, MAX_DECAY_MINUTES);
  assert.equal(r.patch.satiety, 100 - MAX_DECAY_MINUTES / DECAY_MIN_PER_POINT.satiety);
});

test('衰减：不会掉到负数', () => {
  const r = decayCanteen({ satiety: 1, thirst: 1, lastDecayAt: T }, { now: T + 600 * MIN });
  assert.equal(r.patch.satiety, 0);
  assert.equal(r.patch.thirst, 0);
});

test('衰减：系统时间回拨时不衰减，只把基准推到现在', () => {
  const r = decayCanteen({ satiety: 80, thirst: 80, lastDecayAt: T }, { now: T - 3600_000 });
  assert.equal(r.decayed, false);
  assert.equal(r.patch.lastDecayAt, T - 3600_000);
  assert.equal(r.patch.satiety, undefined);
});

test('衰减：间隔太短不动手（避免每秒写盘）', () => {
  const r = decayCanteen({ satiety: 80, thirst: 80, lastDecayAt: T }, { now: T + 1000 });
  assert.equal(r.decayed, false);
});

test('衰减：没有 lastDecayAt 时把它补上，不按 1970 年结算', () => {
  const r = decayCanteen({ satiety: 80, thirst: 80 }, { now: T });
  assert.equal(r.decayed, false);
  assert.equal(r.patch.lastDecayAt, T);
});

test('喂食增量：零食主涨饱食，饮料主涨水分', () => {
  assert.deepEqual(feedGain({ kind: 'snack', rarity: 'rare' }), { food: 30, water: 3 });
  assert.deepEqual(feedGain({ kind: 'drink', rarity: 'common' }), { food: 2, water: 22 });
  assert.deepEqual(feedGain({ kind: 'snack', rarity: 'unknown' }), { food: 22, water: 3 });
});

test('能不能喂：不再有 95 上限（用户决定 2026-11-28）', () => {
  // 吃到 100 / 喝到 100 仍然可以继续点；数值由 applyFeed 夹在 100
  assert.equal(canFeed({ satiety: 100, thirst: 0 }, { kind: 'snack' }).ok, true);
  assert.equal(canFeed({ satiety: 0, thirst: 100 }, { kind: 'drink' }).ok, true);
  assert.equal(canFeed({ satiety: FULL_GUARD, thirst: FULL_GUARD }, { kind: 'snack' }).ok, true);
  assert.equal(canFeed({ satiety: 50, thirst: 50 }, { kind: 'snack' }).ok, true);
  assert.equal(canFeed({ satiety: 50, thirst: 50 }, null).ok, false, '没有食材还是要拒绝');
});

test('喂一口：封顶 100，并给出实际涨幅与溢出', () => {
  const r = applyFeed({ satiety: 95, thirst: 10 }, { kind: 'snack', rarity: 'rare' });
  assert.equal(r.patch.satiety, 100);
  assert.equal(r.patch.thirst, 13);
  assert.equal(r.applied.food, 5);
  assert.equal(r.applied.drink, 3);
  assert.equal(r.applied.overflow, 25);
});
