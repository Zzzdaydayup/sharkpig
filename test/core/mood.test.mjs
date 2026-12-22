import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveMood, reconcileMood, MOOD_HOLD_MS, mutterGate } from '../../core/mood.js';

const T0 = 1_700_000_000_000;

test('四个状态按 enter 阈值进入', () => {
  assert.equal(resolveMood({ satiety: 10, thirst: 50 }, null, T0).code, 'faint');
  assert.equal(resolveMood({ satiety: 50, thirst: 30 }, null, T0).code, 'thirsty');
  assert.equal(resolveMood({ satiety: 30, thirst: 50 }, null, T0).code, 'hungry');
  assert.equal(resolveMood({ satiety: 92, thirst: 50 }, null, T0).code, 'full');
  assert.equal(resolveMood({ satiety: 60, thirst: 60 }, null, T0).code, 'ok');
});

test('优先级 faint > thirsty > hungry > full', () => {
  assert.equal(resolveMood({ satiety: 10, thirst: 10 }, null, T0).code, 'faint');
  assert.equal(resolveMood({ satiety: 30, thirst: 30 }, null, T0).code, 'thirsty');
});

test('回滞：已在 full 时用退出阈值（86），不是进入阈值（90）', () => {
  const prev = { code: 'full', sinceAt: T0 };
  // 87 已低于进入阈值，但仍高于退出阈值 → 保持 full
  assert.equal(resolveMood({ satiety: 87, thirst: 50 }, prev, T0 + 1000).code, 'full');
  // 用户现场：饱食/水分都 80 多（86–89），只要上一拍是 full 就仍在回滞区，forced 仍为 true。
  // 新运行时必须把这档 full 映射到「状态-好饱-循环」，不能再落回 sleep（图集 sleep = 状态-昏迷-循环）。
  for (const satiety of [86, 88, 89]) {
    const held = resolveMood({ satiety, thirst: 96 }, prev, T0 + 1000);
    assert.equal(held.code, 'full', 'sat=' + satiety);
    assert.equal(held.forced, true, 'sat=' + satiety);
  }
  // 85 低于退出阈值，且已过最短保持 → 退出
  assert.equal(resolveMood({ satiety: 85, thirst: 50 }, prev, T0 + MOOD_HOLD_MS.full + 1).code, 'ok');
});

test('最短保持：切换要等 hold，昏迷进入不等待', () => {
  const prev = { code: 'hungry', sinceAt: T0 };
  // 饿 → 好饱，1 秒内不许切
  assert.equal(resolveMood({ satiety: 95, thirst: 50 }, prev, T0 + 1000).code, 'hungry');
  // 过了 hold 才切
  assert.equal(resolveMood({ satiety: 95, thirst: 50 }, prev, T0 + MOOD_HOLD_MS.hungry + 1).code, 'full');
  // 任意状态 → 昏迷：立即
  assert.equal(resolveMood({ satiety: 5, thirst: 50 }, prev, T0 + 1).code, 'faint');
});

test('昏迷被喂醒：两个数值都回到 15 以上立即退出，不再被 25 的旧阈值扣住', () => {
  const prev = { code: 'faint', sinceAt: T0 };
  assert.equal(resolveMood({ satiety: 30, thirst: 30 }, prev, T0 + 1000).code, 'thirsty');
  // 只回一个不够：另一项仍在 15 以下，还是昏迷
  assert.equal(resolveMood({ satiety: 30, thirst: 10 }, prev, T0 + 1000).code, 'faint');
});

test('昏迷退出阈值与进入一致：饱食 89 / 水分 16 不再滞留昏迷，应立即回到「好渴」', () => {
  const prev = { code: 'faint', sinceAt: T0 };
  // 真实存档现场：喂了一堆吃的，饱食 89、水分 16（>15 但 <25），旧规则会一直 faint。
  assert.equal(resolveMood({ satiety: 89.36, thirst: 15.92 }, prev, T0 + 3_600_000).code, 'thirsty');
  assert.equal(resolveMood({ satiety: 89.36, thirst: 15.92 }, prev, T0 + 3_600_000, { userAction: true }).code, 'thirsty');
  // 刚进 faint 1 秒也立即醒：不再有 25 的滞留阈值，也不用干等 90s。
  assert.equal(resolveMood({ satiety: 89.36, thirst: 15.92 }, prev, T0 + 1000).code, 'thirsty');
  assert.equal(resolveMood({ satiety: 89.36, thirst: 15.92 }, prev, T0 + 1000, { userAction: true }).code, 'thirsty');
  // 另一项仍低于 15 时，即使喂了食也不能算醒。
  assert.equal(resolveMood({ satiety: 89.36, thirst: 14.99 }, prev, T0 + 1000, { userAction: true }).code, 'faint');
});

test('用户动作（喂食）立即生效，不排最短保持', () => {
  const prev = { code: 'faint', sinceAt: T0 };
  const r = resolveMood({ satiety: 60, thirst: 60 }, prev, T0 + 100, { userAction: true });
  assert.equal(r.code, 'ok');
});

test('sinceAt：同状态沿用旧值，换状态才更新', () => {
  assert.equal(resolveMood({ satiety: 60, thirst: 60 }, { code: 'ok', sinceAt: T0 }, T0 + 5000).sinceAt, T0);
  assert.equal(resolveMood({ satiety: 95, thirst: 60 }, { code: 'ok', sinceAt: T0 }, T0 + 5000).sinceAt, T0 + 5000);
});

test('reconcileMood 写回 canteen.mood，并报告 changed', () => {
  const c = { satiety: 95, thirst: 60, mood: null };
  const r = reconcileMood(c, T0);
  assert.equal(r.changed, true);
  assert.equal(c.mood.code, 'full');
  const again = reconcileMood(c, T0 + 1000);
  assert.equal(again.changed, false);
});

test('时钟回拨：prev.sinceAt 在未来时保留原值（避免每秒重写盘）', () => {
  const future = T0 + 60_000;
  const c = { satiety: 60, thirst: 60, mood: { code: 'ok', sinceAt: future } };
  const r = reconcileMood(c, T0);
  assert.equal(r.code, 'ok');
  assert.equal(c.mood.sinceAt, future);
});

test('数值非法时回落默认 80（不炸）', () => {
  const r = resolveMood({ satiety: 'abc', thirst: undefined }, null, T0);
  assert.equal(r.code, 'ok');
  assert.equal(resolveMood(null, null, T0).code, 'ok');
});

test('碎碎念门禁', () => {
  const base = { moodCode: 'hungry', phase: 'idle', dnd: false, panelOpen: false, quiet: false, recent: 0 };
  assert.equal(mutterGate(base).ok, true);
  assert.equal(mutterGate({ ...base, moodCode: 'ok' }).reason, 'mood');
  assert.equal(mutterGate({ ...base, phase: 'focus' }).reason, 'busy');
  assert.equal(mutterGate({ ...base, dnd: true }).reason, 'dnd');
  assert.equal(mutterGate({ ...base, panelOpen: true }).reason, 'panel-open');
  assert.equal(mutterGate({ ...base, quiet: true }).reason, 'quiet');
  assert.equal(mutterGate({ ...base, recent: 3 }).reason, 'hourly-limit');
});
