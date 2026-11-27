/**
 * 长期进度（纯函数）
 *
 * 每日轮数、连续天数、累计专注、打断总数、里程碑。
 * 全部只读入参、返回新对象，不改调用方的 state（避免"结算一半抛异常"留下半个状态）。
 */

export const MILESTONES = [10, 30, 60, 100, 200, 365];
/** 每日轮数只留这么多天，别让存档无限长 */
export const DAY_STATS_KEEP = 30;

/** 裁掉过老的每日统计 */
export function trimDayStats(dayStats, keep = DAY_STATS_KEEP) {
  const src = dayStats && typeof dayStats === 'object' ? dayStats : {};
  const keys = Object.keys(src).sort();
  if (keys.length <= keep) return { ...src };
  const out = {};
  for (const k of keys.slice(keys.length - keep)) out[k] = src[k];
  return out;
}

/**
 * 记录一次"完成一轮"。
 * @param {object} state 当前存档（只读）
 * @param {{today:string, yesterday:string, now:number, netFocusSec:number, interrupts:number, roundsTotal:number}} input
 * @returns {{patch: object, streakDays:number, isNewStreak:boolean}}
 */
export function recordRound(state, { today, yesterday, now, netFocusSec = 0, interrupts = 0, roundsTotal } = {}) {
  const src = state || {};
  const t = String(today);

  // —— 每日轮数 ——
  const dayStats = { ...(src.dayStats && typeof src.dayStats === 'object' ? src.dayStats : {}) };
  dayStats[t] = (Number(dayStats[t]) || 0) + 1;

  // —— 连续天数 ——
  const prev = src.streak && typeof src.streak === 'object' ? src.streak : { days: 0, last: '' };
  const streak = { ...prev };
  const continued = !!streak.last && streak.last === yesterday;
  const isNewStreak = streak.last !== t;
  if (isNewStreak) {
    if (!continued) {
      // 断签（或首轮）：把旧连签的「天数 + 区间两端」存下来，供"上次连续 N 天"显示
      if (streak.last) streak.prev = { days: Number(streak.days) || 0, from: streak.from || streak.last, to: streak.last };
      streak.from = t;
    }
    if (!streak.from) streak.from = streak.last || t;   // 老档兼容：没有 from 就补上
    streak.days = continued ? (Number(streak.days) || 0) + 1 : 1;
    streak.last = t;
  }

  // —— 里程碑 ——
  const total = Number(roundsTotal ?? src.roundsTotal ?? 0);
  const milestones = Array.isArray(src.milestones) ? [...src.milestones] : [];
  for (const m of MILESTONES) if (total >= m && !milestones.includes(m)) milestones.push(m);

  return {
    patch: {
      dayStats: trimDayStats(dayStats),
      streak,
      focusTotalSec: Number(src.focusTotalSec ?? 0) + Math.max(0, Number(netFocusSec) || 0),
      interruptsTotal: Number(src.interruptsTotal ?? 0) + Math.max(0, Number(interrupts) || 0),
      milestones,
    },
    streakDays: Number(streak.days) || 0,
    isNewStreak,
    at: Number(now) || 0,
  };
}
