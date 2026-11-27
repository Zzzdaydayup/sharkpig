import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CATALOG, MEAL_TOKEN_MAX, normalizeIssueAt, hhmmOf, minutesOf, nextIssueAt,
  planMealIssue, rollReward, markUnlocked, activeStreak, dayKey, maySay,
} from '../../core/economy.js';

const at = (h, m = 0) => new Date(2026, 10, 27, h, m, 0, 0);   // 本机时区，dayKey 也按本机

test('HH:MM 规范化：非法丢弃、去重、升序、最多 4 个', () => {
  assert.equal(hhmmOf('9:05'), '09:05');
  assert.equal(hhmmOf('1:5'), null);
  assert.equal(hhmmOf('25:00'), null);
  assert.deepEqual(normalizeIssueAt(['23:00', '9:05', '9:05', 'xx', '12:00']), ['09:05', '12:00', '23:00']);
  assert.deepEqual(normalizeIssueAt([]), ['12:00', '17:30']);
  assert.deepEqual(normalizeIssueAt(['01:00', '02:00', '03:00', '04:00', '05:00']), ['01:00', '02:00', '03:00', '04:00']);
  assert.equal(minutesOf('17:30'), 1050);
});

test('nextIssueAt：今天还有点位就指今天，否则明天第一个点', () => {
  const s = { mealIssueAt: ['12:00', '17:30'] };
  assert.equal(nextIssueAt(at(11, 0), s), at(12, 0).getTime());
  assert.equal(nextIssueAt(at(18, 0), s), at(12, 0).getTime() + 86_400_000);
});

test('饭票：到点发一张，并把点位记进 slots', () => {
  const r = planMealIssue({ now: at(12, 30), settings: {}, tokens: 0, issued: {} });
  assert.equal(r.tokens, 1);
  assert.deepEqual(r.slots, ['12:00']);
  assert.equal(r.day, dayKey(at(12, 30)));
  assert.equal(r.changed, true);
});

test('饭票：超过 3 小时宽限只记点位、不补发', () => {
  const r = planMealIssue({ now: at(16, 0), settings: {}, tokens: 0, issued: {} });
  assert.equal(r.tokens, 0);
  assert.deepEqual(r.slots, ['12:00']);
});

test('饭票：上限 2 张，到第三个点也不再加', () => {
  const r = planMealIssue({ now: at(23, 0), settings: { mealIssueAt: ['12:00', '17:30', '20:00'] }, tokens: 2, issued: {} });
  assert.equal(r.tokens, MEAL_TOKEN_MAX);
  assert.deepEqual(r.slots, ['12:00', '17:30', '20:00']);
});

test('饭票：同一天同一批点位不重复发（幂等）', () => {
  const day = dayKey(at(13, 0));
  const r = planMealIssue({ now: at(13, 0), settings: {}, tokens: 1, issued: { day, slots: ['12:00'] } });
  assert.equal(r.tokens, 1);
  assert.equal(r.changed, false);
});

test('饭票：跨天只重置当天记录', () => {
  const r = planMealIssue({ now: at(12, 30), settings: {}, tokens: 2, issued: { day: '2000-01-01', slots: ['12:00', '17:30'] } });
  assert.equal(r.tokens, MEAL_TOKEN_MAX);   // 张数不跨天清零，只重置「今天发过哪些点」
  assert.deepEqual(r.slots, ['12:00']);
});

test('奖励：保底 pity≥9 时必出史诗以上，并清零', () => {
  for (let i = 0; i < 40; i += 1) {
    const state = { pity: 9 };
    const r = rollReward(state);
    assert.equal(r.type, 'item');
    assert.ok(['epic', 'legendary'].includes(r.item.rarity), 'pity 保底失效：' + r.item.rarity);
    assert.equal(state.pity, 0);
  }
});

test('奖励：没出史诗以上时 pity 递增', () => {
  for (let i = 0; i < 40; i += 1) {
    const state = { pity: 0 };
    const r = rollReward(state);
    if (r.item.rarity === 'epic' || r.item.rarity === 'legendary') assert.equal(state.pity, 0);
    else assert.equal(state.pity, 1);
  }
});

test('奖励：抽到的 key 一定在目录里', () => {
  for (let i = 0; i < 50; i += 1) {
    const r = rollReward({ pity: 0 });
    assert.ok(CATALOG[r.key], '抽到了目录外的 key：' + r.key);
  }
});

test('解锁：集齐 12 种写成就时间', () => {
  const state = { unlocked: {} };
  const keys = Object.keys(CATALOG);
  for (const k of keys.slice(0, -1)) markUnlocked(state, k);
  assert.ok(!state.achievedAll);
  markUnlocked(state, keys[keys.length - 1]);
  assert.ok(state.achievedAll > 0);
});

test('连续天数：昨天/今天算连上，前天算断', () => {
  const today = dayKey();
  const y = dayKey(new Date(Date.now() - 86_400_000));
  const before = dayKey(new Date(Date.now() - 2 * 86_400_000));
  assert.equal(activeStreak({ streak: { days: 3, last: today } }), 3);
  assert.equal(activeStreak({ streak: { days: 3, last: y } }), 3);
  assert.equal(activeStreak({ streak: { days: 3, last: before } }), 0);
  assert.equal(activeStreak({}), 0);
});

test('出声策略：勿扰只留完成语，安静掐掉监督语', () => {
  assert.equal(maySay('done', { dnd: true }), true);
  assert.equal(maySay('supervise', { dnd: true }), false);
  assert.equal(maySay('supervise', { quiet: true }), false);
  assert.equal(maySay('done', { quiet: true }), true);
  assert.equal(maySay('supervise', {}), true);
});
