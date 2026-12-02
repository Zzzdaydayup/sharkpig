import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  durationHint, poseIsOursClip, yieldBudget, guardAction,
  dueAfterEnter, dueAfterLoop, isLoopDue, nextLoopTimerMs, isWorkClip,
  syncAction, forcedAction, ACTION_MIN_WAIT_MS, ACTION_WAKE_MARGIN_MS, LOCK_RENEW_MS,
  YIELD_MAX_MS, RETRY_MS,
} from '../../core/pose.js';
import { MOOD_ANIM } from '../../core/mood.js';

test('时长猜测：已知片段优先，前缀规则兜底，未知返回 null', () => {
  assert.equal(durationHint('番茄钟-站岗'), 10_100);
  assert.equal(durationHint('进食-快吃'), 8400);
  // 直接喂的接食片只有 5s：让路预算按它算，别把"吃完回待机"拖到 10.6s
  assert.equal(durationHint('进食-张嘴接食'), 5000);
  assert.equal(durationHint('点击回应-挥手'), 10_100);
  assert.equal(durationHint('吃什么-啃玉米'), 10_100);
  assert.equal(durationHint('小动作-挠头'), 10_100);
  assert.equal(durationHint('工作状态-思考'), 10_100);
  assert.equal(durationHint('用户乱点的东西'), null);
  assert.equal(durationHint(null), null);
});

test('是不是我们的：待机片段 / 强制状态三段算，其它都不算', () => {
  const idleClips = new Set(['待机', '待机呼吸休闲']);
  assert.equal(poseIsOursClip('待机', { idleClips, moodAnims: MOOD_ANIM }), true);
  assert.equal(poseIsOursClip('状态-昏迷-循环', { idleClips, moodAnims: MOOD_ANIM }), true);
  assert.equal(poseIsOursClip('状态-好饱-退出', { idleClips, moodAnims: MOOD_ANIM }), true);
  assert.equal(poseIsOursClip('点击回应-挥手', { idleClips, moodAnims: MOOD_ANIM }), false);
  // 未知一律算别人的，避免抢用户动作
  assert.equal(poseIsOursClip(null, { idleClips, moodAnims: MOOD_ANIM }), false);
  assert.equal(poseIsOursClip('', { idleClips, moodAnims: MOOD_ANIM }), false);
});

test('让路预算：已知时长 + 400ms 余量，未知按 10.6s 上限', () => {
  assert.equal(yieldBudget('吃什么-舔嘴回味-短'), 2900 + 400);   // 实测片长 2.83s
  assert.equal(yieldBudget('用户乱点的东西'), YIELD_MAX_MS);
  // 已知时长超过上限时也夹住
  assert.equal(yieldBudget('番茄钟-站岗'), 10_500);   // 已知 10100 + 400，仍在上限内
});

test('兜底 guard：只在“有姿态没定时器”时动手', () => {
  // 进入段也会被接上：这是刻意的兜底（进入过程卡死时只有它能救回来），代价见 core/pose.js 注释
  assert.equal(guardAction({ code: 'faint', phase: 'entering', timer: null, busy: false }), 'loop');
  assert.equal(guardAction({ code: 'faint', phase: 'entering', timer: null, busy: true }), 'none');
  assert.equal(guardAction({ code: 'faint', phase: 'exiting', timer: null, busy: false }), 'stop');
  assert.equal(guardAction({ code: 'faint', phase: 'looping', timer: null, busy: false }), 'loop');
  // 没有姿态 / 已有定时器 → 什么都不做
  assert.equal(guardAction({ code: null, phase: 'idle' }), 'none');
  assert.equal(guardAction({ code: 'faint', phase: 'looping', timer: {}, busy: false }), 'none');
  assert.equal(guardAction({ code: 'faint', phase: 'idle' }), 'none');
});

test('循环排期：进入/循环都提前 60ms 投，且有下限', () => {
  assert.equal(dueAfterEnter({ enterSentAt: 1000, enterMs: 3755 }), 1000 + 3455);
  assert.equal(dueAfterEnter({ enterSentAt: 1000, enterMs: 100 }), 1000 + 200);   // 下限 200
  assert.equal(dueAfterLoop({ postedAt: 5000, loopMs: 7135 }), 5000 + 6835);
  assert.equal(dueAfterLoop({ postedAt: 5000, loopMs: 100 }), 5000 + 300);        // 下限 300
});

test('到期判定带 30ms 容差', () => {
  assert.equal(isLoopDue(10_000, 9_970), true);
  assert.equal(isLoopDue(10_000, 9_969), false);
  assert.equal(isLoopDue(10_000, 12_000), true);
});

test('下一次巡检定时器夹在 60~400ms', () => {
  assert.equal(nextLoopTimerMs({ dueAt: 10_000, now: 9_000 }), 400);
  assert.equal(nextLoopTimerMs({ dueAt: 10_000, now: 9_980 }), 60);
  assert.equal(nextLoopTimerMs({ dueAt: 10_000, now: 9_900 }), 100);
});

test('工作状态前缀', () => {
  assert.equal(isWorkClip('工作状态-思考'), true);
  assert.equal(isWorkClip('工作状态'), true);
  assert.equal(isWorkClip('状态-昏迷-循环'), false);
  assert.equal(isWorkClip(null), false);
});

test('重试间隔是个常量，别在代码里写魔数', () => {
  assert.equal(RETRY_MS, 1000);
});

// ---------------------------------------------------------------- sync 的两层判定

test('sync 第一层：有动作在播就等它演完（带最小等待与余量）', () => {
  const r = syncAction({ forced: true, anim: {}, now: 1000, actionUntil: 1600 });
  assert.equal(r.action, 'wait');
  assert.equal(r.waitMs, 600 + ACTION_WAKE_MARGIN_MS);
  // 动作马上结束也要至少等 120ms，避免同一 tick 反复唤醒
  assert.equal(syncAction({ forced: true, anim: {}, now: 1000, actionUntil: 1010 }).waitMs, ACTION_MIN_WAIT_MS);
});

test('sync 第一层：不强制时，有姿态没退就去退，否则什么都不做', () => {
  assert.equal(syncAction({ forced: false, anim: { code: 'faint', phase: 'looping' }, now: 1 }).action, 'exit');
  assert.equal(syncAction({ forced: false, anim: { code: 'faint', phase: 'exiting' }, now: 1 }).action, 'none');
  assert.equal(syncAction({ forced: false, anim: { code: null, phase: 'idle' }, now: 1 }).action, 'none');
});

test('sync 第一层：强制状态要先读片段才能决定', () => {
  assert.equal(syncAction({ forced: true, anim: { code: 'faint', phase: 'looping' }, now: 1 }).action, 'inspect');
});

test('sync 第二层：工作状态优先取消（即使是我们的片段也不算）', () => {
  const r = forcedAction({ moodCode: 'faint', anim: { code: 'faint', phase: 'looping' }, currentClip: '工作状态-思考', isWork: true, ours: false });
  assert.equal(r.action, 'cancel-work');
  assert.equal(r.clip, '工作状态-思考');
});

test('sync 第二层：code 变了 / 回到 idle / 正在退出 → 重新进入', () => {
  assert.equal(forcedAction({ moodCode: 'full', anim: { code: 'faint', phase: 'looping' } }).action, 'enter');
  assert.equal(forcedAction({ moodCode: 'full', anim: { code: 'full', phase: 'idle' } }).action, 'enter');
  assert.equal(forcedAction({ moodCode: 'full', anim: { code: 'full', phase: 'exiting' } }).action, 'enter');
});

test('sync 第二层：一切正常时只在锁租约到期才续租', () => {
  const base = { moodCode: 'full', anim: { code: 'full', phase: 'looping' }, currentClip: '状态-好饱-循环', isWork: false, ours: true };
  assert.equal(forcedAction({ ...base, hasLock: true, lockRenewAgeMs: 5000 }).action, 'none');
  assert.equal(forcedAction({ ...base, hasLock: true, lockRenewAgeMs: LOCK_RENEW_MS }).action, 'renew-lock');
  assert.equal(forcedAction({ ...base, hasLock: false, lockRenewAgeMs: 99_999 }).action, 'none');
});

test('sync 第二层：没有工作片段时不会误取消', () => {
  const r = forcedAction({ moodCode: 'faint', anim: {}, currentClip: '点击回应-挥手', isWork: false, ours: false });
  assert.equal(r.action, 'enter');
});
test('sync 第二层：只要在「工作状态」，就不进强制姿态（哪怕当前片段是待机）', () => {
  // 这是 2026-11-27 的 BUG：工作动画播完的间隙里片段回到待机（不是工作片段），
  // 仲裁就重新进入昏迷；随后工作动画又顶掉它 → 每 2 秒来回切。
  const r = forcedAction({ moodCode: 'faint', anim: {}, currentClip: '待机', isWork: false, ours: true, working: true });
  assert.equal(r.action, 'cancel-work');
});

test('sync 第二层：不在工作状态时，idle 片段照常重新进入', () => {
  const r = forcedAction({ moodCode: 'faint', anim: {}, currentClip: '待机', isWork: false, ours: true, working: false });
  assert.equal(r.action, 'enter');
});