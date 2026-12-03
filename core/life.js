/**
 * Single-writer life core.
 *
 * The whole module is a pure decision layer: callers supply time, and every
 * mutation returns a fresh state. The only action writer is `reduce`; `tick`
 * is limited to reaching an action's deadline and advancing a walk. No wall
 * clock, randomness source, IO, or rendering concern exists here.
 */
import { BEHAVIORS } from './behaviors.js';

export const ACTIONS = ['idle', 'walk', 'eat', 'stretch', 'sleep', 'react', 'work', 'wait'];
export const PRIORITY = { forced: 100, user: 80, work: 60, ambient: 40, idle: 0 };

const REACT_MS = 1200;
const EAT_MS = 6000;
const USER_WINDOW_MS = 8000;
const STRETCH_MS = 3000;
const WALK_SPEED = 0.12;
const X_MIN = 0.08;
const X_MAX = 0.92;
const WORK_ACTIVE = new Set(['thinking', 'working', 'result', 'waiting']);
const WORK_TERMINAL = new Set(['success', 'error']);
const SCALE_MIN = 0.5;
const SCALE_MAX = 2;
const EVENT_TYPES = new Set([
  'user/click',
  'user/feed',
  'work/snapshot',
  'ambient/request',
  'action/end',
  'force/action',
  'pose/set',
]);

function finite(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function seedValue(seed) {
  const n = Number(seed);
  return Number.isFinite(n) ? (Math.floor(n) >>> 0) : 1;
}

function drawRandom(state) {
  const next = (seedValue(state) + 0x6d2b79f5) >>> 0;
  let t = next;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return { rng: next, value };
}

function clampX(value) {
  if (!Number.isFinite(value)) return 0.5;
  return Math.max(X_MIN, Math.min(X_MAX, value));
}

function clampUnit(value) {
  return Math.max(0, Math.min(1, value));
}

function clampScale(value) {
  return Math.max(SCALE_MIN, Math.min(SCALE_MAX, value));
}

function actionCooldown(kind) {
  const row = BEHAVIORS.find((item) => item.action === kind);
  return row ? Math.max(0, finite(row.cooldownMs, 0)) : 0;
}

function putAction(state, kind, startedAt, until, priority, source, targetX = null) {
  state.action = {
    kind,
    startedAt,
    until,
    priority,
    source,
    targetX: targetX !== null && targetX !== undefined && Number.isFinite(Number(targetX))
      ? Number(targetX)
      : null,
  };
}

function enterIdle(state, startedAt) {
  putAction(state, 'idle', finite(startedAt, state.t), 0, PRIORITY.idle, 'idle');
}

function startTimed(state, kind, now, ms, priority, source) {
  const duration = Math.max(0, finite(ms, 0));
  putAction(state, kind, now, now + duration, priority, source);
}

function settle(state, at) {
  const work = state.work.state;
  if (work === 'waiting') {
    putAction(state, 'wait', finite(at, state.t), 0, PRIORITY.work, 'work');
  } else if (WORK_ACTIVE.has(work)) {
    putAction(state, 'work', finite(at, state.t), 0, PRIORITY.work, 'work');
  } else {
    enterIdle(state, at);
  }
}

function closeAmbient(state, at) {
  if (state.action.source !== 'ambient') return;
  const until = Math.max(
    finite(state.ambientReadyAt, 0),
    finite(at, state.t) + actionCooldown(state.action.kind),
  );
  state.ambientReadyAt = until;
}

export function canReplace(state, priority, now) {
  if (state.action.kind === 'idle') return true;
  if (state.action.until > 0 && now >= state.action.until) return true;
  return priority >= state.action.priority;
}

function normalizeWorkState(value) {
  return WORK_ACTIVE.has(value) || WORK_TERMINAL.has(value) ? value : null;
}

function readWork(event, now) {
  const raw = event.work && typeof event.work === 'object'
    ? event.work
    : event.data && typeof event.data === 'object' && event.state === undefined
      ? event.data
      : event;
  return {
    state: normalizeWorkState(raw.state),
    task: typeof raw.task === 'string' ? raw.task : null,
    sessionId: typeof raw.sessionId === 'string' ? raw.sessionId : null,
    ts: finite(raw.ts, now),
  };
}

function timeFor(now, event, state) {
  const n = Number(now);
  if (Number.isFinite(n)) return n;
  const at = Number(event && event.at);
  if (Number.isFinite(at)) return at;
  return finite(state && state.t, 0);
}

export function createLife({ now = 0, seed = 1 } = {}) {
  const t = finite(now, 0);
  return {
    rev: 0,
    t,
    action: {
      kind: 'idle',
      startedAt: t,
      until: 0,
      priority: PRIORITY.idle,
      source: 'idle',
      targetX: null,
    },
    screen: { x: 0.5, y: 0.92, scale: 1, flip: false },
    work: { state: null, task: null, sessionId: null, ts: 0 },
    userUntil: 0,
    ambientReadyAt: 0,
    rng: seedValue(seed),
  };
}

export function cloneLife(state) {
  const src = state && typeof state === 'object' ? state : createLife();
  return {
    rev: finite(src.rev, 0),
    t: finite(src.t, 0),
    action: {
      kind: src.action && ACTIONS.includes(src.action.kind) ? src.action.kind : 'idle',
      startedAt: finite(src.action && src.action.startedAt, 0),
      until: finite(src.action && src.action.until, 0),
      priority: finite(src.action && src.action.priority, PRIORITY.idle),
      source: src.action && typeof src.action.source === 'string' ? src.action.source : 'idle',
      targetX: src.action && src.action.targetX !== null && src.action.targetX !== undefined
        && Number.isFinite(Number(src.action.targetX))
        ? Number(src.action.targetX)
        : null,
    },
    screen: {
      x: finite(src.screen && src.screen.x, 0.5),
      y: finite(src.screen && src.screen.y, 0.92),
      scale: finite(src.screen && src.screen.scale, 1),
      flip: !!(src.screen && src.screen.flip),
    },
    work: {
      state: normalizeWorkState(src.work && src.work.state),
      task: src.work && typeof src.work.task === 'string' ? src.work.task : null,
      sessionId: src.work && typeof src.work.sessionId === 'string' ? src.work.sessionId : null,
      ts: finite(src.work && src.work.ts, 0),
    },
    userUntil: finite(src.userUntil, 0),
    ambientReadyAt: finite(src.ambientReadyAt, 0),
    rng: seedValue(src.rng),
  };
}

export function reduce(state, event, now) {
  if (!event || typeof event !== 'object' || typeof event.type !== 'string') return state;
  if (!EVENT_TYPES.has(event.type)) return state;

  const prev = state && typeof state === 'object' ? state : createLife();
  const t = timeFor(now, event, prev);
  const next = cloneLife(prev);
  next.rev = finite(prev.rev, 0) + 1;
  next.t = t;

  switch (event.type) {
    case 'user/click': {
      next.userUntil = t + USER_WINDOW_MS;
      if (canReplace(next, PRIORITY.user, t)) {
        closeAmbient(next, t);
        startTimed(next, 'react', t, REACT_MS, PRIORITY.user, 'user');
      }
      break;
    }

    case 'user/feed': {
      next.userUntil = t + USER_WINDOW_MS;
      if (canReplace(next, PRIORITY.user, t)) {
        closeAmbient(next, t);
        startTimed(next, 'eat', t, EAT_MS, PRIORITY.user, 'user');
      }
      break;
    }

    case 'work/snapshot': {
      const work = readWork(event, t);
      next.work = work;
      const userActionPlaying = t < next.userUntil && next.action.source === 'user';
      if (userActionPlaying) break;

      if (work.state === 'waiting') {
        if (canReplace(next, PRIORITY.work, t)) {
          closeAmbient(next, t);
          putAction(next, 'wait', t, 0, PRIORITY.work, 'work');
        }
      } else if (WORK_ACTIVE.has(work.state)) {
        if (canReplace(next, PRIORITY.work, t)) {
          closeAmbient(next, t);
          putAction(next, 'work', t, 0, PRIORITY.work, 'work');
        }
      } else if (next.action.source === 'work') {
        // A terminal snapshot has no work action of its own; release the old
        // work/wait action instead of letting it linger.
        settle(next, t);
      }
      break;
    }

    case 'ambient/request': {
      if (next.action.kind !== 'idle') break;
      if (t < next.userUntil) break;
      if (WORK_ACTIVE.has(next.work.state)) break;
      if (t < next.ambientReadyAt) break;

      const idleFor = Math.max(0, t - next.action.startedAt);
      const eligible = BEHAVIORS.filter((item) => (
        item && item.weight > 0 && idleFor >= finite(item.minIdleMs, 0)
      ));
      if (eligible.length === 0) break;

      const draw = drawRandom(next.rng);
      next.rng = draw.rng;
      const total = eligible.reduce((sum, item) => sum + finite(item.weight, 0), 0);
      let pick = draw.value * total;
      let chosen = eligible[eligible.length - 1];
      for (const item of eligible) {
        pick -= finite(item.weight, 0);
        if (pick < 0) {
          chosen = item;
          break;
        }
      }

      let ms = STRETCH_MS;
      let target = null;
      if (chosen.action === 'walk') {
        const position = drawRandom(next.rng);
        next.rng = position.rng;
        target = X_MIN + position.value * (X_MAX - X_MIN);
        const startX = clampX(next.screen.x);
        const distance = Math.abs(target - startX);
        next.screen.flip = target < startX;
        ms = Math.max(1, Math.round((distance / WALK_SPEED) * 1000));
      }
      putAction(next, chosen.action, t, t + ms, PRIORITY.ambient, 'ambient', target);
      break;
    }

    case 'action/end': {
      closeAmbient(next, t);
      settle(next, t);
      break;
    }

    case 'force/action': {
      const payload = event.data && typeof event.data === 'object' && event.kind === undefined
        ? event.data
        : event;
      const kind = ACTIONS.includes(payload.kind) ? payload.kind : 'idle';
      const ms = Math.max(0, finite(payload.ms, 1000));
      if (kind === 'idle') {
        closeAmbient(next, t);
        settle(next, t);
      } else {
        closeAmbient(next, t);
        startTimed(next, kind, t, ms, PRIORITY.forced, 'forced');
      }
      break;
    }

    // 用户把宠物拖到新位置 / 挂载层按旧桌宠尺寸摆位。
    // 只改 screen，不碰 action/work/userUntil：位置不是行为，不该打断当前演出。
    case 'pose/set': {
      const raw = event.pose && typeof event.pose === 'object' ? event.pose : event;
      if (Number.isFinite(raw.x)) next.screen.x = clampUnit(raw.x);
      if (Number.isFinite(raw.y)) next.screen.y = clampUnit(raw.y);
      if (Number.isFinite(raw.scale)) next.screen.scale = clampScale(raw.scale);
      if (typeof raw.flip === 'boolean') next.screen.flip = raw.flip;
      else if (raw.flip === 1 || raw.flip === -1) next.screen.flip = raw.flip === -1;
      break;
    }

    default:
      return state;
  }

  return next;
}

export function tick(state, now) {
  const prev = state && typeof state === 'object' ? state : createLife();
  const t = Number.isFinite(Number(now)) ? Number(now) : finite(prev.t, 0);
  const next = cloneLife(prev);
  next.rev = finite(prev.rev, 0) + 1;
  next.t = t;

  const action = prev.action;
  if (!action || action.kind === 'idle') return next;

  const until = finite(action.until, 0);
  if (action.kind === 'walk') {
    const dt = Math.max(0, t - finite(prev.t, t));
    const target = action.targetX;
    if (target !== null) {
      const dx = target - prev.screen.x;
      const step = WALK_SPEED * (dt / 1000);
      if (Math.abs(dx) <= step || (until > 0 && t >= until)) {
        next.screen.x = clampX(target);
        if (action.source === 'ambient') {
          next.ambientReadyAt = Math.max(
            next.ambientReadyAt,
            t + actionCooldown('walk'),
          );
        }
        settle(next, t);
      } else {
        next.screen.x = clampX(prev.screen.x + Math.sign(dx) * step);
      }
      return next;
    }

    if (dt > 0) {
      const direction = prev.screen.flip ? -1 : 1;
      next.screen.x = clampX(prev.screen.x + direction * WALK_SPEED * (dt / 1000));
    }
    if (until > 0 && t >= until) {
      if (action.source === 'ambient') {
        next.ambientReadyAt = Math.max(next.ambientReadyAt, t + actionCooldown('walk'));
      }
      settle(next, t);
    }
    return next;
  }

  if (until > 0 && t >= until) {
    if (action.source === 'ambient') {
      next.ambientReadyAt = Math.max(
        next.ambientReadyAt,
        t + actionCooldown(action.kind),
      );
    }
    settle(next, until);
  }
  return next;
}

export function lifeDigest(state) {
  const s = state && typeof state === 'object' ? state : createLife();
  const q = (value) => finite(value, 0);
  return JSON.stringify([
    q(s.rev),
    q(s.t),
    s.action && s.action.kind,
    q(s.action && s.action.startedAt),
    q(s.action && s.action.until),
    q(s.action && s.action.priority),
    s.action && s.action.source,
    s.action && s.action.targetX !== null && s.action.targetX !== undefined
      ? q(s.action.targetX)
      : null,
    q(s.screen && s.screen.x),
    q(s.screen && s.screen.y),
    q(s.screen && s.screen.scale),
    !!(s.screen && s.screen.flip),
    s.work && s.work.state,
    s.work && s.work.task,
    s.work && s.work.sessionId,
    q(s.work && s.work.ts),
    q(s.userUntil),
    q(s.ambientReadyAt),
    seedValue(s.rng),
  ]);
}
