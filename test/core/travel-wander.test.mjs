import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  WANDER, WANDER_REASON, wanderConditions, wanderDue, wanderRoll, wanderNote, wanderCount7d,
} from '../../core/travel-wander.js';
import { emptyTravel, startWander, settleTrip, normalizeTravel } from '../../core/travel.js';
import { emptyAttrs } from '../../core/attributes.js';
import { emptyDestinations, emptyPostcards, emptySouvenirs } from '../../core/travel.js';
import { CITY_LIST } from '../../core/cities.js';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const t0 = 1_700_000_000_000;

/** 找一个"骰子会过"的种子：直接扫，避免测试里写死某个魔法字符串。 */
/** 骰子按「天」掷一次（多条触发线共用），所以这里也按天去找种子。 */
function seedThatPasses(_reason, from = 0) {
  for (let i = from; i < 5000; i++) {
    const seed = 'seed-' + i;
    if (wanderRoll(seed + ':' + Math.floor(t0 / DAY)) < WANDER.chance) return seed;
  }
  throw new Error('找不到通过骰子的种子');
}

function idleTravel(extra = {}) {
  return { ...emptyTravel(), status: 'idle', ...extra };
}

function state(extra = {}) {
  return {
    attrs: emptyAttrs(),
    travel: idleTravel(),
    postcards: emptyPostcards(),
    destinations: emptyDestinations(),
    souvenirs: emptySouvenirs(),
    inventory: {},
    canteen: { satiety: 80 },
    ...extra,
  };
}

test('触发条件：饿到 0 且 48h 没喂才觅食', () => {
  const base = { now: t0, canteen: { satiety: 0 }, travel: idleTravel() };
  assert.equal(wanderConditions({ ...base, travel: idleTravel({ lastFedAt: t0 - 47 * HOUR }) }).forage, false, '47 小时不算');
  assert.equal(wanderConditions({ ...base, travel: idleTravel({ lastFedAt: t0 - 49 * HOUR }) }).forage, true);
  assert.equal(wanderConditions({ ...base, canteen: { satiety: 30 }, travel: idleTravel({ lastFedAt: t0 - 60 * HOUR }) }).forage, false, '不饿就不算');
});

test('触发条件：连续专注 120 分钟且期间没被摸过才算太累', () => {
  const t = idleTravel({ lastTouchAt: t0 - 3 * HOUR });
  assert.equal(wanderConditions({ travel: t, now: t0, focusMs: 119 * 60 * 1000 }).tired, false);
  assert.equal(wanderConditions({ travel: t, now: t0, focusMs: 121 * 60 * 1000 }).tired, true);
  const touched = idleTravel({ lastTouchAt: t0 - 10 * 60 * 1000 });
  assert.equal(wanderConditions({ travel: touched, now: t0, focusMs: 180 * 60 * 1000 }).tired, false, '刚摸过就不算');
});

test('触发条件：48h 没点它 → 无聊', () => {
  assert.equal(wanderConditions({ travel: idleTravel({ lastTouchAt: t0 - 47 * HOUR }), now: t0 }).bored, false);
  assert.equal(wanderConditions({ travel: idleTravel({ lastTouchAt: t0 - 49 * HOUR }), now: t0 }).bored, true);
});

test('wanderDue：不在家 / 休息中 / 刚玩完 24h 内 都不触发', () => {
  const canteen = { satiety: 0 };
  const t = idleTravel({ lastFedAt: t0 - 50 * HOUR, lastTouchAt: t0 - 50 * HOUR });
  const seed = seedThatPasses('forage');
  assert.equal(wanderDue({ travel: { ...t, status: 'away' }, canteen, now: t0, seed }).reason, 'not-idle');
  assert.equal(wanderDue({ travel: { ...t, restUntil: t0 + HOUR }, canteen, now: t0, seed }).reason, 'resting');
  assert.equal(wanderDue({ travel: { ...t, settledAt: t0 - HOUR }, canteen, now: t0, seed }).reason, 'quiet');
});

test('wanderDue：7 天最多 2 次', () => {
  const canteen = { satiety: 0 };
  const t = idleTravel({ lastFedAt: t0 - 50 * HOUR, lastTouchAt: t0 - 50 * HOUR, wanderLog: [t0 - DAY, t0 - 2 * DAY] });
  const seed = seedThatPasses('forage');
  assert.equal(wanderDue({ travel: t, canteen, now: t0, seed }).reason, 'too-many');
  assert.equal(wanderCount7d({ wanderLog: [t0 - 8 * DAY, t0 - DAY] }, t0), 1, '窗口外的旧记录不算');
});

test('wanderDue：条件成立也只有 20% 会触发（同 seed 稳定）', () => {
  const canteen = { satiety: 0 };
  const t = idleTravel({ lastFedAt: t0 - 50 * HOUR, lastTouchAt: t0 - 50 * HOUR });
  let pass = 0;
  for (let i = 0; i < 2000; i++) {
    const r = wanderDue({ travel: t, canteen, now: t0, seed: 's' + i });
    if (r.ok) pass++;
    assert.deepEqual(wanderDue({ travel: t, canteen, now: t0, seed: 's' + i }), r, '同 seed 必须同结果');
  }
  const rate = pass / 2000;
  assert.ok(rate > 0.14 && rate < 0.26, '通过率应在 20% 附近，实测 ' + rate);
});

test('wanderNote：三种理由各自成句，且提到目的地', () => {
  const city = CITY_LIST[0];
  for (const reason of Object.keys(WANDER_REASON)) {
    const line = wanderNote(reason, city, t0);
    assert.ok(line.includes(city.name), reason + ' 的便条要写目的地');
    assert.ok(line.length <= 60, '便条要短');
  }
});

test('startWander → settle：算集城、不给卡、只休 6 小时', () => {
  const s = state({
    travel: idleTravel({ lastFedAt: t0 - 50 * HOUR, lastTouchAt: t0 - 50 * HOUR }),
    canteen: { satiety: 0 },
  });
  const seed = seedThatPasses('forage');
  const w = startWander(s, { now: t0, seed });
  assert.equal(w.ok, true);
  assert.equal(w.travel.status, 'away');
  assert.equal(w.travel.origin, 'self');
  assert.equal(w.travel.planDays, 1);
  assert.equal(w.travel.planMs, DAY);
  assert.equal(w.travel.foodNeed, 0);
  assert.equal(w.travel.failChance, 0);
  assert.ok(w.travel.note.length > 0);

  s.travel = w.travel;
  const r = settleTrip(s, { now: t0 + DAY });
  assert.equal(r.ok, true);
  assert.equal(r.self, true);
  assert.equal(r.card, null, '自发出行不给卡');
  assert.equal(r.travel.status, 'home');
  assert.equal(r.travel.cardId, '');
  assert.equal(Object.keys(r.destinations.seen).length, 1, '要盖章（算集城）');
  assert.equal(r.travel.restUntil - (t0 + DAY), 6 * HOUR, '自发出行只休 6 小时');
  assert.ok(r.gains.insight >= 3, '首访给见识');
  assert.ok(r.inventory && Object.keys(r.inventory).length === 1, '觅食带回一份吃的');
});

test('startWander：条件不成立时不动存档', () => {
  const s = state({ canteen: { satiety: 90 } });
  const r = startWander(s, { now: t0, seed: 'x' });
  assert.equal(r.ok, false);
});

test('normalizeTravel：origin/便条/日志 会被清洗', () => {
  const n = normalizeTravel({
    ...idleTravel(),
    status: 'away',
    dest: 'chengdu',
    origin: 'self',
    wanderReason: 'bored',
    note: '  我出去转转  ',
    wanderLog: [t0, -5, 'x', t0 + 1],
  });
  assert.equal(n.origin, 'self');
  assert.equal(n.wanderReason, 'bored');
  assert.equal(n.note, '我出去转转');
  assert.deepEqual(n.wanderLog, [t0, t0 + 1]);
  assert.equal(normalizeTravel({ ...idleTravel(), origin: 'hack' }).origin, '');
});
