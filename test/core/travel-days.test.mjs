import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  totalDays, dayIndexOf, dueAt, advanceDays, applyDayChoice, DAY_CHOICES, MAX_TOTAL_DAYS,
} from '../../core/travel-days.js';
import { emptyTravel, normalizeTravel } from '../../core/travel.js';

const DAY = 24 * 60 * 60 * 1000;
const t0 = 1_700_000_000_000;

function away(days = 2, extra = {}) {
  return {
    ...emptyTravel(),
    status: 'away',
    dest: 'kyoto',
    leftAt: t0,
    planDays: days,
    planMs: days * DAY,
    ...extra,
  };
}

test('totalDays：基础天数 + 调整，夹在 1..9', () => {
  assert.equal(totalDays(away(2)), 2);
  assert.equal(totalDays(away(2, { extraDays: 1 })), 3);
  assert.equal(totalDays(away(2, { extraDays: -5 })), 1, '不会少于 1 天');
  assert.equal(totalDays(away(4, { extraDays: 99 })), MAX_TOTAL_DAYS);
});

test('dayIndexOf：按 24 小时递进，且不超过总天数', () => {
  const t = away(3);
  assert.equal(dayIndexOf(t, t0), 1);
  assert.equal(dayIndexOf(t, t0 + DAY - 1), 1);
  assert.equal(dayIndexOf(t, t0 + DAY), 2);
  assert.equal(dayIndexOf(t, t0 + 2 * DAY), 3);
  assert.equal(dayIndexOf(t, t0 + 99 * DAY), 3, '到点后不再涨');
  assert.equal(dayIndexOf(emptyTravel(), t0), 0);
});

test('dueAt 跟着 extraDays 走（多留一天，归期就晚一天）', () => {
  assert.equal(dueAt(away(2)), t0 + 2 * DAY);
  assert.equal(dueAt(away(2, { extraDays: 1 })), t0 + 3 * DAY);
});

test('advanceDays：每天寄一段，且只推进一次', () => {
  const first = advanceDays(away(3), t0 + DAY);
  assert.equal(first.advanced, true);
  assert.equal(first.mailed.length, 2, '第 1 天和第 2 天各一段');
  assert.equal(first.travel.lastDay, 2);
  assert.equal(first.travel.segments.length, 2);
  assert.ok(first.travel.pending && first.travel.pending.day === 2);

  const again = advanceDays(first.travel, t0 + DAY + 1000);
  assert.equal(again.advanced, false, '同一天不能重复推进');
  assert.equal(again.travel.segments.length, 2);
});

test('advanceDays：落后多天会一次补齐（离线后回来）', () => {
  const r = advanceDays(away(4), t0 + 2 * DAY + 1000);   // 第 3 天（不是第 4 天：那天要结算了）
  assert.equal(r.mailed.length, 3);
  assert.equal(r.travel.lastDay, 3);
  assert.equal(r.travel.pending.day, 3);
});

test('advanceDays：出发当天不提问，过完一天才给选择', () => {
  const first = advanceDays(away(2), t0 + 1000);
  assert.equal(first.travel.pending, null, '刚出发就问"多留一天"没有意义');
  const later = advanceDays(away(2), t0 + DAY + 1000);
  assert.ok(later.travel.pending, '过完一天要给一次选择（最后一天也给，用来"多留一天"）');
});

test('advanceDays：一天的行程永远不需要选', () => {
  const r = advanceDays(away(1), t0 + 1000);
  assert.equal(r.travel.pending, null);
  assert.equal(r.travel.segments.length, 1);
});

test('applyDayChoice：多留/抄近道改天数，寄吃的降风险，且只能选一次', () => {
  const base = advanceDays(away(3), t0 + DAY).travel;
  const stay = applyDayChoice(base, { kind: 'stay', now: t0 + DAY + 10 });
  assert.equal(stay.applied, true);
  assert.equal(totalDays(stay.travel), 4);
  assert.equal(stay.travel.pending, null);
  assert.equal(applyDayChoice(stay.travel, { kind: 'stay' }).applied, false, '选过就不能再选');

  const shorter = applyDayChoice(base, { kind: 'shortcut' });
  assert.equal(totalDays(shorter.travel), 2);

  const fed = applyDayChoice({ ...base, failChance: 0.3 }, { kind: 'feed', now: t0 });
  assert.equal(fed.travel.dropFood, 1);
  assert.ok(fed.travel.failChance < 0.3);

  assert.equal(applyDayChoice(base, { kind: 'nope' }).applied, false);
  assert.equal(applyDayChoice(away(2), { kind: 'stay' }).applied, false, '没有 pending 时无效');
});

test('DAY_CHOICES 的三项都有人话标签', () => {
  for (const key of ['stay', 'shortcut', 'feed']) {
    assert.ok(DAY_CHOICES[key] && DAY_CHOICES[key].label.length > 0, key);
  }
});

test('normalizeTravel：segments / pending / extraDays 会被清洗', () => {
  const n = normalizeTravel({
    ...away(2),
    lastDay: 2,
    extraDays: 1,
    segments: [{ day: 1, at: t0, text: '  第一段  ', textSource: 'model' }, { bad: 1 }],
    pending: { day: 2, at: t0, expiresAt: t0 + DAY, options: ['stay'] },
    choiceLog: [{ day: 1, kind: 'stay', at: t0 }, { kind: 'x' }],
  });
  assert.equal(n.lastDay, 2);
  assert.equal(n.extraDays, 1);
  assert.equal(n.segments.length, 1);
  assert.equal(n.segments[0].text, '第一段');
  assert.equal(n.pending.day, 2);
  assert.equal(n.choiceLog.length, 1);
});
