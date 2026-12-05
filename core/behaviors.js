/**
 * Ambient behavior catalog.
 *
 * This module is data only. Adding a behavior means adding one row here; the
 * life core reads the table and does not hold behavior-specific branches beyond
 * the generic fallback duration.
 *
 * `minIdleMs` gates how long the pet must have been continuously idle.
 * `cooldownMs` is applied after the behavior's action ends. The life state has
 * no extra bookkeeping field, so the idle action's `until` value carries the
 * end of the current cooldown window.
 *
 * R6-A（2026-12-05）：新增 5 条短间隔小动作。此前只有 stretch(30min) 与
 * wander(10min)，一个工作日的空闲里几乎看不到它自己找事；现在 25–75s 的空闲
 * 就可能触发一次 2–3s 的小动作，动作之间仍由 cooldown 与权重控制，不刷屏。
 * 旧两行（stretch/wander）的阈值保持不变：它们代表"大动作"，需要更长的空闲。
 */
export const BEHAVIORS = Object.freeze([
  Object.freeze({
    id: 'scratch',
    action: 'scratch',
    weight: 2,
    minIdleMs: 25 * 1000,
    cooldownMs: 45 * 1000,
  }),
  Object.freeze({
    id: 'shake',
    action: 'shake',
    weight: 2,
    minIdleMs: 35 * 1000,
    cooldownMs: 55 * 1000,
  }),
  Object.freeze({
    id: 'pat',
    action: 'pat',
    weight: 2,
    minIdleMs: 45 * 1000,
    cooldownMs: 65 * 1000,
  }),
  Object.freeze({
    id: 'lookup',
    action: 'lookup',
    weight: 2,
    minIdleMs: 55 * 1000,
    cooldownMs: 75 * 1000,
  }),
  Object.freeze({
    id: 'hop',
    action: 'hop',
    weight: 1,
    minIdleMs: 75 * 1000,
    cooldownMs: 120 * 1000,
  }),
  Object.freeze({
    id: 'stretch',
    action: 'stretch',
    weight: 3,
    minIdleMs: 30 * 60 * 1000,
    cooldownMs: 10 * 60 * 1000,
  }),
  Object.freeze({
    id: 'wander',
    action: 'walk',
    weight: 1,
    minIdleMs: 10 * 60 * 1000,
    cooldownMs: 15 * 60 * 1000,
  }),
]);
