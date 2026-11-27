/**
 * 番茄钟状态机（纯函数）
 *
 * 只回答两件事：**状态该变成什么**、**这一轮该给哪些数**。
 * 不发请求、不落盘、不看真实时钟（`now` 由调用方传）、不碰宠物。
 * 副作用（气泡/动画/面板/落盘/解锁）留在适配层——这样"专注 25 分钟后进入长休息"
 * 这类规则可以在毫秒级的单测里验证，不用重启 DSH。
 *
 * 状态字段（都在 `state.pomodoro` 上）：
 *   phase            idle | focus | paused | break
 *   endsAt           当前相位结束的毫秒时间戳（paused 时为 0）
 *   pausedRemainMs   paused 时剩余毫秒
 *   pausedAt         进入 paused 的时刻（用于累计暂停时长）
 *   pausedTotalMs    本轮累计暂停毫秒
 *   roundStartedAt   本轮开始的时刻
 *   focusSec         本轮设定时长（秒）
 *   cycleCount       已完成轮数（决定长休息节奏，与日历日解耦）
 *   breakSec         当前休息的设定时长（秒）
 *   interrupts       本轮被打断次数
 */

export const FOCUS_MIN_SEC = 60;
export const FOCUS_MAX_SEC = 86_400;
export const PAUSED_MAX_MS = 2 * 60 * 60 * 1000;
export const DEFAULT_FOCUS_SEC = 1500;
export const DEFAULT_SHORT_BREAK_SEC = 300;
export const DEFAULT_LONG_BREAK_SEC = 900;
/** 插件关了超过这么久，这一轮按失效处理（不补发奖励） */
export const EXPIRED_AFTER_MS = 2 * 60 * 60 * 1000;
/** 两次 tick 间隔超过它认为机器睡过，本轮顺延 */
export const SLEEP_GAP_MS = 90 * 1000;

/** 时长夹取：60s ~ 24h；非法值回落到 fallback */
export function clampFocusSec(raw, fallback = DEFAULT_FOCUS_SEC) {
  const n = Number(raw);
  if (!Number.isFinite(n)) {
    const f = Number(fallback);
    return Number.isFinite(f) ? Math.min(FOCUS_MAX_SEC, Math.max(FOCUS_MIN_SEC, Math.round(f))) : DEFAULT_FOCUS_SEC;
  }
  return Math.min(FOCUS_MAX_SEC, Math.max(FOCUS_MIN_SEC, Math.round(n)));
}

/** 剩余毫秒：paused 看 pausedRemainMs，idle 是 0，其它看 endsAt */
export function remainMsOf(pomodoro, now) {
  const p = pomodoro || {};
  if (p.phase === 'paused') return Math.max(0, Number(p.pausedRemainMs) || 0);
  if (p.phase === 'idle') return 0;
  return Math.max(0, (Number(p.endsAt) || 0) - Number(now));
}

/** 开始一轮：返回要合并进 pomodoro 的字段 */
export function startFocusState(pomodoro, { now, focusSec }) {
  const p = pomodoro || {};
  const dur = clampFocusSec(focusSec ?? p.focusSec ?? p.settings?.focusSec, DEFAULT_FOCUS_SEC);
  const t = Number(now);
  return {
    focusSec: dur,
    phase: 'focus',
    roundStartedAt: t,
    endsAt: t + dur * 1000,
    pausedRemainMs: 0,
    lastBeatMin: Math.ceil(dur / 60),
    lastAbandonRemainMs: 0,
    pausedTotalMs: 0,
    pausedAt: 0,
    interrupts: 0,
  };
}

/**
 * 暂停：只对 focus 有效，返回 null 表示相位不对。
 * 剩余 ≤0 时由调用方直接走「完成」，这里照样给出 remainMs 让它判断。
 */
export function pauseFocusState(pomodoro, { now }) {
  const p = pomodoro || {};
  if (p.phase !== 'focus') return null;
  const t = Number(now);
  const remain = Math.max(0, (Number(p.endsAt) || 0) - t);
  return {
    phase: 'paused',
    pausedRemainMs: remain,
    pausedAt: t,
    endsAt: 0,
    interrupts: (Number(p.interrupts) || 0) + 1,
    remainMs: remain,
  };
}

/** 暂停太久（超过 2 小时）不允许继续，否则暂停几天也算完成一轮 */
export const pausedTooLong = (pomodoro, { now, maxMs = PAUSED_MAX_MS }) =>
  !!pomodoro && pomodoro.phase === 'paused' && Number(pomodoro.pausedAt) > 0
  && Number(now) - Number(pomodoro.pausedAt) > maxMs;

/** 继续：把暂停时长累计进 pausedTotalMs，并重建 endsAt */
export function resumeFocusState(pomodoro, { now }) {
  const p = pomodoro || {};
  if (p.phase !== 'paused') return null;
  const t = Number(now);
  const remain = Math.max(0, Number(p.pausedRemainMs) || 0);
  const pauseMs = Number(p.pausedAt) > 0 ? Math.max(0, t - Number(p.pausedAt)) : 0;
  return {
    phase: 'focus',
    endsAt: t + remain,
    pausedAt: 0,
    pausedRemainMs: remain,
    pausedTotalMs: (Number(p.pausedTotalMs) || 0) + pauseMs,
  };
}

/** 本轮实际专注毫秒（扣掉暂停），至少 1 分钟 */
export function elapsedFocusMs(pomodoro, { now }) {
  const p = pomodoro || {};
  const focusMs = (Number(p.focusSec) || Number(p.settings?.focusSec) || DEFAULT_FOCUS_SEC) * 1000;
  const pausedSoFar = (Number(p.pausedTotalMs) || 0)
    + (p.phase === 'paused' && Number(p.pausedAt) > 0 ? Math.max(0, Number(now) - Number(p.pausedAt)) : 0);
  return Math.max(60_000, Math.min(focusMs, Number(now) - (Number(p.roundStartedAt) || Number(now)) - pausedSoFar));
}

/** 放弃：回到 idle，并记下剩余时长（供"撤销放弃"用） */
export function abandonFocusState(pomodoro, { now }) {
  const p = pomodoro || {};
  const t = Number(now);
  return {
    patch: {
      phase: 'idle',
      endsAt: 0,
      pausedRemainMs: 0,
      pausedAt: 0,
      lastAbandonRemainMs: remainMsOf(p, t),
    },
    remainBefore: remainMsOf(p, t),
    mins: Math.max(1, Math.round(elapsedFocusMs(p, { now: t }) / 60_000)),
  };
}

/**
 * 完成一轮：轮数 +1、按 longEvery 决定长/短休息、进入 break。
 * `roundsToday` 的跨天归零由调用方先做（`ensureDay`），这里只做 +1。
 */
export function completeFocusState(pomodoro, { now }) {
  const p = pomodoro || {};
  const st = p.settings || {};
  const cycleCount = (Number(p.cycleCount) || 0) + 1;
  const longEvery = Number(st.longEvery) || 0;
  const long = longEvery > 0 && cycleCount % longEvery === 0;
  const breakSec = long
    ? (Number(st.longBreakSec) || DEFAULT_LONG_BREAK_SEC)
    : (Number(st.shortBreakSec) || DEFAULT_SHORT_BREAK_SEC);
  const t = Number(now);
  return {
    patch: {
      roundsToday: (Number(p.roundsToday) || 0) + 1,
      roundsTotal: (Number(p.roundsTotal) || 0) + 1,
      cycleCount,
      breakSec,
      phase: 'break',
      endsAt: t + breakSec * 1000,
      interrupts: 0,
    },
    long,
    breakSec,
    /** 计入"累计专注"的秒数：计划时长扣掉暂停，至少 60s */
    netFocusSec: Math.max(60, Math.round(((Number(p.focusSec) || DEFAULT_FOCUS_SEC) * 1000 - (Number(p.pausedTotalMs) || 0)) / 1000)),
  };
}

/** 插件关了太久、这轮早该结束：按失效处理，不给奖励 */
export const focusExpired = (pomodoro, { now, maxMs = EXPIRED_AFTER_MS }) => {
  const p = pomodoro || {};
  return p.phase === 'focus' && Number(p.endsAt) > 0 && Number(now) - Number(p.endsAt) > maxMs;
};

/** 合盖/休眠：间隔过大就把本轮结束时间顺延同样的时长；返回 null 表示不需要动 */
export function sleepGapShift(pomodoro, { gapMs, thresholdMs = SLEEP_GAP_MS }) {
  const p = pomodoro || {};
  if (!(Number(gapMs) > thresholdMs)) return null;
  if (p.phase !== 'focus' || !(Number(p.endsAt) > 0)) return null;
  return { endsAt: Number(p.endsAt) + Number(gapMs) };
}

/** 撤销放弃最多能恢复多久（防止改档开出 24 小时的一轮） */
export const UNDO_MAX_SEC = 86_400;

/**
 * 撤销放弃：按服务端记下的剩余时长恢复一轮。
 * 只认 `lastAbandonRemainMs`——客户端传什么都不影响，也杜绝"开一个 24h 的一轮"。
 * @returns {{ok:boolean, reason?:string, leftSec?:number, patch?:object}}
 */
export function undoAbandonState(pomodoro, { now }) {
  const p = pomodoro || {};
  const serverLeft = Number(p.lastAbandonRemainMs) || 0;
  if (serverLeft <= 0) return { ok: false, reason: 'nothing-to-undo' };
  if (p.phase !== 'idle') return { ok: false, reason: 'busy' };

  const t = Number(now);
  const leftSec = Math.max(1, Math.min(UNDO_MAX_SEC, Math.ceil(serverLeft / 1000)));
  const planned = Number(p.focusSec ?? p.settings?.focusSec ?? DEFAULT_FOCUS_SEC);
  return {
    ok: true,
    leftSec,
    patch: {
      phase: 'focus',
      endsAt: t + leftSec * 1000,
      // 把开轮时间往前推，保证「实际已专注」= 计划时长 − 恢复的剩余
      roundStartedAt: t - Math.max(0, planned * 1000 - leftSec * 1000),
      pausedRemainMs: 0,
      pausedTotalMs: 0,
      pausedAt: 0,
      interrupts: 0,
      lastBeatMin: Math.ceil(leftSec / 60),
      lastAbandonRemainMs: 0,
    },
  };
}
