/**
 * 环境演出（ambient）的纯调度规则。
 *
 * 为什么需要它：2026-12-02 起，宠物本体的随机动作与点击回应被关掉（配置里
 * `animations.clicks: []` + `animationWeights` 让 idle/turn/move 占满 100%），
 * 所有「它自己想做点小动作」的时机改由编排器决定。这样画面只有一个来源，
 * 不再出现"编排器投完、客户端又自己换一段"的抢画面。
 *
 * 这里只回答「现在该不该主动演一段、下次什么时候再考虑」，不选片段、不做 IO。
 */

export const AMBIENT_DEFAULT_MIN_MS = 180_000;    // 3 分钟
export const AMBIENT_DEFAULT_MAX_MS = 420_000;    // 7 分钟
/** 距离上次环境演出至少这么久，避免刚播完又挑一段（防抖） */
export const AMBIENT_MIN_GAP_MS = 60_000;

/**
 * @param {{
 *   now: number,
 *   nextAt: number,
 *   phase?: string,        // 番茄钟相位：只有 idle 才演
 *   dnd?: boolean,
 *   panelOpen?: boolean,
 *   quiet?: boolean,       // 静默时段（23–07）
 *   forced?: boolean,      // 强制状态（好饱/昏迷）
 *   hasLease?: boolean,    // 编排器正忙
 *   lastAt?: number,
 *   minMs?: number,
 *   maxMs?: number,
 *   rand?: () => number,
 * }} opts
 * @returns {{ ok: boolean, reason: string, nextAt?: number }}
 */
export function planAmbient({
  now = 0, nextAt = 0, phase = 'idle', dnd = false, panelOpen = false, quiet = false,
  forced = false, hasLease = false, lastAt = 0,
  minMs = AMBIENT_DEFAULT_MIN_MS, maxMs = AMBIENT_DEFAULT_MAX_MS, rand = Math.random,
} = {}) {
  if (phase !== 'idle') return { ok: false, reason: 'phase' };
  if (dnd) return { ok: false, reason: 'dnd' };
  if (panelOpen) return { ok: false, reason: 'panel' };
  if (quiet) return { ok: false, reason: 'quiet' };
  if (forced) return { ok: false, reason: 'forced' };
  if (hasLease) return { ok: false, reason: 'busy' };
  if (lastAt && Number(now) - Number(lastAt) < AMBIENT_MIN_GAP_MS) return { ok: false, reason: 'gap' };
  if (Number(now) < Number(nextAt)) return { ok: false, reason: 'wait' };

  const lo = Math.max(5_000, Math.round(Number(minMs) || AMBIENT_DEFAULT_MIN_MS));
  const hi = Math.max(lo, Math.round(Number(maxMs) || AMBIENT_DEFAULT_MAX_MS));
  const span = Math.max(1, hi - lo);
  return { ok: true, reason: 'ok', nextAt: Math.round(Number(now) + lo + rand() * span) };
}
