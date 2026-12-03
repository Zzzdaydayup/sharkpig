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
 */
export const BEHAVIORS = Object.freeze([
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
