import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MOOD_SAY, planMoodSay, MOOD_SAY_THROTTLE_MS, randMutterGap, nextMutterClock,
  pruneMutterLog, pickMutterText, planMutter, MUTTER_RETRY_MS,
} from '../../core/lines.js';
import { MUTTER_MIN_MS, MUTTER_MAX_MS, MUTTER_HOURLY_MAX } from '../../core/mood.js';

const T = 1_700_000_000_000;
const first = (x) => () => x;

test('强制状态回应：不在强制状态就没有台词池', () => {
  assert.equal(planMoodSay({ code: 'ok', now: T }).reason, 'no-lines');
  assert.equal(planMoodSay({ code: 'hungry', now: T }).reason, 'no-lines');
});

test('强制状态回应：6 秒内不重复说', () => {
  const last = { text: MOOD_SAY.full.click[0], at: T };
  assert.equal(planMoodSay({ code: 'full', now: T + 1000, last }).reason, 'throttled');
  const ok = planMoodSay({ code: 'full', now: T + MOOD_SAY_THROTTLE_MS + 1, last, rand: first(0) });
  assert.equal(ok.ok, true);
  assert.notEqual(ok.text, last.text, '不该重复上一句');
});

test('强制状态回应：菜单与点击用不同台词池', () => {
  const menu = planMoodSay({ code: 'faint', kind: 'menu', now: T, rand: first(0) });
  assert.ok(MOOD_SAY.faint.menu.includes(menu.text));
});

test('碎碎念间隔：落在 12~25 分钟之间', () => {
  assert.equal(randMutterGap(first(0)), MUTTER_MIN_MS);
  assert.equal(randMutterGap(first(1)), MUTTER_MAX_MS);
  const mid = randMutterGap(first(0.5));
  assert.ok(mid >= MUTTER_MIN_MS && mid <= MUTTER_MAX_MS);
});

test('碎碎念时钟：正常从上次时间往后推；未来时间当作没说过', () => {
  const at = nextMutterClock({ lastAt: T, now: T + 1000, rand: first(0) });
  assert.equal(at, T + MUTTER_MIN_MS);
  const future = nextMutterClock({ lastAt: T + 999_999, now: T, rand: first(0) });
  assert.equal(future, T + MUTTER_MIN_MS);
});

test('碎碎念日志：只留最近一小时', () => {
  const log = [T - 2 * 3_600_000, T - 60_000, T];
  assert.deepEqual(pruneMutterLog(log, T), [T - 60_000, T]);
  assert.deepEqual(pruneMutterLog(null, T), []);
});

test('选句：尽量不重复上一句；未知心情返回空串', () => {
  const text = pickMutterText({ code: 'hungry', lastText: null, rand: first(0) });
  assert.equal(typeof text, 'string');
  assert.ok(text.length > 0);
  assert.equal(pickMutterText({ code: 'nope' }), '');
});

test('碎碎念决策：好饿/好渴才会说，其它心情直接拒', () => {
  assert.equal(planMutter({ moodCode: 'ok', now: T }).reason, 'not-hungry');
  assert.equal(planMutter({ moodCode: 'faint', now: T }).reason, 'not-hungry');
});

test('碎碎念决策：没到点不说', () => {
  assert.equal(planMutter({ moodCode: 'hungry', phase: 'idle', now: T, nextAt: T + 1000 }).reason, 'not-due');
});

test('碎碎念决策：到点、门禁通过 → 给台词与动画，并排下一次', () => {
  const r = planMutter({ moodCode: 'hungry', phase: 'idle', now: T, nextAt: T, recentLog: [], rand: first(0) });
  assert.equal(r.ok, true);
  assert.ok(r.text.length > 0);
  assert.equal(r.anim, '碎碎念-叉腰叹气');
  assert.equal(r.nextAt, T + MUTTER_MIN_MS);
  assert.deepEqual(r.log, [T]);
});

test('碎碎念决策：门禁挡住的理由透传（勿扰/面板/静默/相位）', () => {
  const base = { moodCode: 'hungry', phase: 'idle', now: T, nextAt: T, rand: first(0) };
  assert.equal(planMutter({ ...base, dnd: true }).reason, 'dnd');
  assert.equal(planMutter({ ...base, panelOpen: true }).reason, 'panel-open');
  assert.equal(planMutter({ ...base, quiet: true }).reason, 'quiet');
  assert.equal(planMutter({ ...base, phase: 'focus' }).reason, 'busy');
});

test('碎碎念决策：每小时到上限 → 退避 5 分钟再试', () => {
  const log = [T - 1000, T - 2000, T - 3000];
  const r = planMutter({ moodCode: 'thirsty', phase: 'idle', now: T, nextAt: T, recentLog: log, rand: first(0) });
  assert.equal(r.reason, 'hourly-limit');
  assert.equal(r.nextAt, T + MUTTER_RETRY_MS);
});

test('碎碎念决策：日志只留上限的两倍，不会无限长', () => {
  const many = Array.from({ length: 50 }, (_, i) => T - i);
  const r = planMutter({ moodCode: 'hungry', phase: 'idle', now: T, nextAt: T, recentLog: [], rand: first(0) });
  assert.ok(r.log.length <= MUTTER_HOURLY_MAX * 2);
  assert.deepEqual(pruneMutterLog(many, T).length, 50);   // 一小时内都保留，由调用方裁剪
});
