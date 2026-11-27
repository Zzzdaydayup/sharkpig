import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recordRound, trimDayStats, MILESTONES, DAY_STATS_KEEP } from '../../core/progress.js';

const T = 1_700_000_000_000;

test('每日轮数：当天 +1', () => {
  const r = recordRound({ dayStats: { '2026-11-26': 2 } }, { today: '2026-11-27', yesterday: '2026-11-26', now: T, roundsTotal: 1 });
  assert.equal(r.patch.dayStats['2026-11-27'], 1);
  assert.equal(r.patch.dayStats['2026-11-26'], 2);
});

test('每日轮数：只留 30 天（保留最新的）', () => {
  const stats = {};
  for (let i = 1; i <= 35; i += 1) stats['2026-10-' + String(i).padStart(2, '0')] = i;
  const trimmed = trimDayStats(stats);
  assert.equal(Object.keys(trimmed).length, DAY_STATS_KEEP);
  assert.equal(trimmed['2026-10-06'], 6);       // 保留 06..35 共 30 天
  assert.equal(trimmed['2026-10-05'], undefined); // 更早的被裁掉
  assert.equal(trimmed['2026-10-35'], 35);
});

test('连签：第一次完成 → 1 天，from=今天', () => {
  const r = recordRound({}, { today: '2026-11-27', yesterday: '2026-11-26', now: T, roundsTotal: 1 });
  assert.equal(r.patch.streak.days, 1);
  assert.equal(r.patch.streak.from, '2026-11-27');
  assert.equal(r.patch.streak.last, '2026-11-27');
  assert.equal(r.isNewStreak, true);
});

test('连签：昨天也做过 → +1', () => {
  const state = { streak: { days: 3, last: '2026-11-26', from: '2026-11-23' } };
  const r = recordRound(state, { today: '2026-11-27', yesterday: '2026-11-26', now: T, roundsTotal: 4 });
  assert.equal(r.patch.streak.days, 4);
  assert.equal(r.patch.streak.from, '2026-11-23');
});

test('连签：断签 → 重置为 1，并把旧连签存进 prev', () => {
  const state = { streak: { days: 5, last: '2026-11-20', from: '2026-11-15' } };
  const r = recordRound(state, { today: '2026-11-27', yesterday: '2026-11-26', now: T, roundsTotal: 6 });
  assert.equal(r.patch.streak.days, 1);
  assert.deepEqual(r.patch.streak.prev, { days: 5, from: '2026-11-15', to: '2026-11-20' });
  assert.equal(r.patch.streak.from, '2026-11-27');
});

test('连签：同一天再完成一轮不重复加天', () => {
  const state = { streak: { days: 2, last: '2026-11-27', from: '2026-11-26' } };
  const r = recordRound(state, { today: '2026-11-27', yesterday: '2026-11-26', now: T, roundsTotal: 3 });
  assert.equal(r.patch.streak.days, 2);
  assert.equal(r.isNewStreak, false);
});

test('里程碑：累计轮数到点记一次，不重复记', () => {
  const first = recordRound({ milestones: [] }, { today: '2026-11-27', yesterday: '2026-11-26', now: T, roundsTotal: MILESTONES[0] });
  assert.deepEqual(first.patch.milestones, [MILESTONES[0]]);
  const again = recordRound(first.patch, { today: '2026-11-27', yesterday: '2026-11-26', now: T, roundsTotal: MILESTONES[0] + 1 });
  assert.deepEqual(again.patch.milestones, [MILESTONES[0]]);
});

test('累计专注与打断：在前值上累加', () => {
  const r = recordRound({ focusTotalSec: 600, interruptsTotal: 2 }, { today: '2026-11-27', yesterday: '2026-11-26', now: T, netFocusSec: 1440, interrupts: 3 });
  assert.equal(r.patch.focusTotalSec, 2040);
  assert.equal(r.patch.interruptsTotal, 5);
});

test('不改入参：返回的是新对象', () => {
  const state = { dayStats: {}, streak: { days: 1, last: '2026-11-26' }, milestones: [], focusTotalSec: 0, interruptsTotal: 0 };
  const snapshot = JSON.stringify(state);
  recordRound(state, { today: '2026-11-27', yesterday: '2026-11-26', now: T, roundsTotal: 5, netFocusSec: 60, interrupts: 1 });
  assert.equal(JSON.stringify(state), snapshot);
});
