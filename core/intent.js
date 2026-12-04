/**
 * One beat, one intent.
 *
 * The intent is the complete renderer-facing decision for a beat. It carries no
 * asset names, transport addresses, or screen geometry: position stays in the
 * life state, and the renderer owns presentation.
 */
import { ACTIONS, FEATURE_PRIORITY, PRIORITY } from './life.js';

const INTENSITY = {
  user: 1,
  forced: 1,
  work: 0.8,
  ambient: 0.6,
  idle: 0.3,
};

function finite(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function intensityFor(state) {
  const action = state && state.action;
  const source = action && action.source;
  if (source === 'feature') {
    // 功能层不把 kind 名字带进 Intent，只按优先级折算强度：
    // user-touch / feed = 1，guard/work = 0.8，forced-mood（sleep）= 1。
    const p = finite(action.priority, 0);
    if (p >= FEATURE_PRIORITY.userTouch) return 1;
    if (p >= FEATURE_PRIORITY.guard) return 0.8;
    if (p >= FEATURE_PRIORITY.work) return 0.8;
    return 1;
  }
  if (source && Object.prototype.hasOwnProperty.call(INTENSITY, source)) {
    return INTENSITY[source];
  }
  const priority = finite(action && action.priority, PRIORITY.idle);
  if (priority >= PRIORITY.user) return INTENSITY.user;
  if (priority >= PRIORITY.work) return INTENSITY.work;
  if (priority >= PRIORITY.ambient) return INTENSITY.ambient;
  return INTENSITY.idle;
}

function moodFor(state) {
  const work = state && state.work ? state.work.state : null;
  if (work === 'working' || work === 'thinking' || work === 'result') return 'busy';
  if (work === 'waiting') return 'waiting';
  return 'ok';
}

export function deriveIntent(state) {
  const src = state && typeof state === 'object' ? state : {};
  const kind = src.action && ACTIONS.includes(src.action.kind) ? src.action.kind : 'idle';
  const startedAt = finite(src.action && src.action.startedAt, 0);
  const until = finite(src.action && src.action.until, 0);
  return {
    rev: finite(src.rev, 0),
    action: kind,
    intensity: intensityFor(src),
    mood: moodFor(src),
    // Stable for the whole action: the client can compare `at` at 10Hz
    // without mistaking a continuing action for a restart.
    at: startedAt,
    durationMs: kind === 'idle' ? 0 : Math.max(0, until - startedAt),
  };
}

export function intentDigest(intent) {
  const i = intent && typeof intent === 'object' ? intent : {};
  return JSON.stringify([
    finite(i.rev, 0),
    i.action,
    finite(i.intensity, 0),
    i.mood,
    finite(i.at, 0),
    finite(i.durationMs, 0),
  ]);
}
