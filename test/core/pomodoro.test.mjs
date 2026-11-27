import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  clampFocusSec, remainMsOf, startFocusState, pauseFocusState, pausedTooLong, resumeFocusState,
  elapsedFocusMs, abandonFocusState, completeFocusState, focusExpired, sleepGapShift,
  undoAbandonState, UNDO_MAX_SEC,
  FOCUS_MIN_SEC, FOCUS_MAX_SEC, PAUSED_MAX_MS,
} from '../../core/pomodoro.js';

const T = 1_700_000_000_000;
const settings = { focusSec: 1500, shortBreakSec: 300, longBreakSec: 900, longEvery: 4 };

test('时长夹取：60s ~ 24h，非法回落', () => {
  assert.equal(clampFocusSec(3), FOCUS_MIN_SEC);
  assert.equal(clampFocusSec(99_999), FOCUS_MAX_SEC);
  assert.equal(clampFocusSec('abc'), 1500);
  assert.equal(clampFocusSec('abc', 300), 300);
  assert.equal(clampFocusSec(1500.6), 1501);
});

test('剩余毫秒：idle 恒 0，paused 看 pausedRemainMs，focus 看 endsAt', () => {
  assert.equal(remainMsOf({ phase: 'idle' }, T), 0);
  assert.equal(remainMsOf({ phase: 'focus', endsAt: T + 5000 }, T), 5000);
  assert.equal(remainMsOf({ phase: 'focus', endsAt: T - 5000 }, T), 0);
  assert.equal(remainMsOf({ phase: 'paused', pausedRemainMs: 1234 }, T), 1234);
});

test('开始一轮：字段齐全，计时从 now 起算', () => {
  const s = startFocusState({ settings }, { now: T, focusSec: 25 * 60 });
  assert.equal(s.phase, 'focus');
  assert.equal(s.focusSec, 1500);
  assert.equal(s.endsAt, T + 1500 * 1000);
  assert.equal(s.roundStartedAt, T);
  assert.equal(s.pausedRemainMs, 0);
  assert.equal(s.pausedTotalMs, 0);
  assert.equal(s.interrupts, 0);
  assert.equal(s.lastBeatMin, 25);
});

test('开始一轮：不传时长就用设置里的', () => {
  assert.equal(startFocusState({ settings }, { now: T }).focusSec, 1500);
});

test('暂停：记剩余与时刻，打断 +1，endsAt 归零', () => {
  const p = { phase: 'focus', endsAt: T + 60_000, interrupts: 2 };
  const s = pauseFocusState(p, { now: T });
  assert.equal(s.phase, 'paused');
  assert.equal(s.remainMs, 60_000);
  assert.equal(s.pausedAt, T);
  assert.equal(s.endsAt, 0);
  assert.equal(s.interrupts, 3);
});

test('暂停：不在 focus 上返回 null（相位不对不硬改）', () => {
  assert.equal(pauseFocusState({ phase: 'break' }, { now: T }), null);
  assert.equal(pauseFocusState({ phase: 'idle' }, { now: T }), null);
});

test('暂停超过 2 小时不许继续', () => {
  const p = { phase: 'paused', pausedAt: T };
  assert.equal(pausedTooLong(p, { now: T + PAUSED_MAX_MS - 1 }), false);
  assert.equal(pausedTooLong(p, { now: T + PAUSED_MAX_MS + 1 }), true);
  assert.equal(pausedTooLong({ phase: 'focus', pausedAt: T }, { now: T + 10 * PAUSED_MAX_MS }), false);
});

test('继续：累计暂停时长，重建 endsAt', () => {
  const p = { phase: 'paused', pausedAt: T, pausedRemainMs: 60_000, pausedTotalMs: 5000 };
  const s = resumeFocusState(p, { now: T + 30_000 });
  assert.equal(s.phase, 'focus');
  assert.equal(s.endsAt, T + 30_000 + 60_000);
  assert.equal(s.pausedTotalMs, 35_000);
  assert.equal(s.pausedAt, 0);
});

test('实际专注：扣掉累计暂停，且不少于 1 分钟、不多于设定时长', () => {
  const p = { focusSec: 1500, roundStartedAt: T, pausedTotalMs: 600_000 };
  assert.equal(elapsedFocusMs(p, { now: T + 1500 * 1000 }), 1500 * 1000 - 600_000);
  // 起手就放弃：至少算 1 分钟
  assert.equal(elapsedFocusMs({ focusSec: 1500, roundStartedAt: T }, { now: T + 1000 }), 60_000);
  // 暂停中的时间也算扣掉
  assert.equal(elapsedFocusMs({ ...p, phase: 'paused', pausedAt: T + 1400 * 1000 }, { now: T + 1500 * 1000 }),
    1500 * 1000 - 600_000 - 100 * 1000);
});

test('放弃：回 idle，记下剩余时长与已完成分钟数', () => {
  const p = { phase: 'focus', endsAt: T + 90_000, roundStartedAt: T, focusSec: 1500, pausedTotalMs: 0 };
  const r = abandonFocusState(p, { now: T });
  assert.equal(r.patch.phase, 'idle');
  assert.equal(r.patch.endsAt, 0);
  assert.equal(r.patch.lastAbandonRemainMs, 90_000);
  assert.equal(r.remainBefore, 90_000);
  assert.equal(r.mins, 1);
});

test('完成：轮数 +1、按 longEvery 决定长休、净专注扣暂停', () => {
  const p = { settings, phase: 'focus', focusSec: 1500, roundsToday: 2, roundsTotal: 9, cycleCount: 3, pausedTotalMs: 60_000 };
  const r = completeFocusState(p, { now: T });
  assert.equal(r.patch.roundsToday, 3);
  assert.equal(r.patch.roundsTotal, 10);
  assert.equal(r.patch.cycleCount, 4);
  assert.equal(r.long, true, '第 4 轮应该是长休息');
  assert.equal(r.patch.breakSec, 900);
  assert.equal(r.patch.endsAt, T + 900 * 1000);
  assert.equal(r.patch.phase, 'break');
  assert.equal(r.patch.interrupts, 0);
  assert.equal(r.netFocusSec, 1440);
});

test('完成：longEvery=0 永远短休息；轮数与日历日解耦', () => {
  const p = { settings: { ...settings, longEvery: 0 }, cycleCount: 7, roundsToday: 0, roundsTotal: 0, focusSec: 300, pausedTotalMs: 0 };
  const r = completeFocusState(p, { now: T });
  assert.equal(r.long, false);
  assert.equal(r.patch.breakSec, 300);
});

test('过期：离开超过 2 小时的 focus 不算完成', () => {
  assert.equal(focusExpired({ phase: 'focus', endsAt: T }, { now: T + 3 * 3600 * 1000 }), true);
  assert.equal(focusExpired({ phase: 'focus', endsAt: T }, { now: T + 1000 }), false);
  assert.equal(focusExpired({ phase: 'break', endsAt: T }, { now: T + 3 * 3600 * 1000 }), false);
});

test('休眠顺延：只在 focus 且间隔够大时把 endsAt 往后挪', () => {
  assert.equal(sleepGapShift({ phase: 'focus', endsAt: T }, { gapMs: 30_000 }), null);
  assert.equal(sleepGapShift({ phase: 'break', endsAt: T }, { gapMs: 10 * 60_000 }), null);
  assert.deepEqual(sleepGapShift({ phase: 'focus', endsAt: T }, { gapMs: 10 * 60_000 }), { endsAt: T + 10 * 60_000 });
});

test('撤销放弃：只认服务端记的剩余，没记录就拒绝', () => {
  assert.equal(undoAbandonState({ phase: 'idle', lastAbandonRemainMs: 0 }, { now: T }).reason, 'nothing-to-undo');
});

test('撤销放弃：非 idle 相位拒绝（正在专注时不叠一轮）', () => {
  assert.equal(undoAbandonState({ phase: 'focus', lastAbandonRemainMs: 90_000 }, { now: T }).reason, 'busy');
});

test('撤销放弃：按剩余秒数恢复，并把开轮时间往前推', () => {
  const r = undoAbandonState({ phase: 'idle', lastAbandonRemainMs: 90_000, focusSec: 1500 }, { now: T });
  assert.equal(r.ok, true);
  assert.equal(r.leftSec, 90);
  assert.equal(r.patch.phase, 'focus');
  assert.equal(r.patch.endsAt, T + 90_000);
  // 已专注 = 计划 1500s − 恢复的 90s
  assert.equal(r.patch.roundStartedAt, T - (1500 - 90) * 1000);
  assert.equal(r.patch.lastAbandonRemainMs, 0);
  assert.equal(r.patch.lastBeatMin, 2);
});

test('撤销放弃：最多恢复到 24 小时，且不足 1 秒按 1 秒', () => {
  assert.equal(undoAbandonState({ phase: 'idle', lastAbandonRemainMs: 99 * 3600_000 }, { now: T }).leftSec, UNDO_MAX_SEC);
  assert.equal(undoAbandonState({ phase: 'idle', lastAbandonRemainMs: 200 }, { now: T }).leftSec, 1);
});
