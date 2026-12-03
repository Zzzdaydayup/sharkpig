/**
 * Pure fold of DSH session events into the six visible work states.
 *
 * Multiple sessions are folded independently; the display snapshot is always
 * one session's state, task, and identity, selected by priority and then by the
 * newest sequence number. No event mutates the input state.
 */

export const WORK_STATES = ['thinking', 'working', 'result', 'waiting', 'success', 'error'];
export const WORK_PRIORITY = {
  waiting: 60,
  error: 50,
  working: 40,
  thinking: 30,
  result: 25,
  success: 20,
};

const KNOWN_EVENTS = new Set([
  'turn/start',
  'tool/call',
  'tool/result',
  'approval/asked',
  'turn/end',
  'user/message',
  'todo/write',
]);

const TASK_MAX_CODEPOINTS = 40;

function finite(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function emptySnap() {
  return { state: null, task: null, sessionId: null, ts: 0 };
}

function truncateTask(text) {
  const chars = Array.from(String(text));
  return chars.length > TASK_MAX_CODEPOINTS
    ? `${chars.slice(0, TASK_MAX_CODEPOINTS).join('')}…`
    : chars.join('');
}

function pickTask(todos) {
  if (!Array.isArray(todos)) return null;
  let inProgress = null;
  let pending = null;
  for (const item of todos) {
    if (!item || typeof item !== 'object' || typeof item.content !== 'string') continue;
    if (item.status === 'in_progress') inProgress = item.content;
    else if (item.status === 'pending' && pending === null) pending = item.content;
  }
  const chosen = inProgress !== null ? inProgress : pending;
  return chosen === null ? null : truncateTask(chosen);
}

function parseUpdateGoalAction(raw) {
  let value = raw;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const action = value.action;
  return action === 'complete' || action === 'blocked' ? action : null;
}

function cloneFold(state) {
  const src = state && typeof state === 'object' ? state : createSessionState();
  const sessions = {};
  for (const [id, entry] of Object.entries(src.sessions || {})) {
    if (!entry || typeof entry !== 'object') continue;
    sessions[id] = {
      state: WORK_STATES.includes(entry.state) ? entry.state : null,
      task: typeof entry.task === 'string' ? entry.task : null,
      seq: finite(entry.seq, 0),
      ts: finite(entry.ts, 0),
      goalRound: !!entry.goalRound,
      closing: entry.closing === 'complete' || entry.closing === 'blocked' ? entry.closing : null,
    };
  }
  const turn = src.turn && typeof src.turn === 'object'
    ? {
      goalRound: !!src.turn.goalRound,
      closing: src.turn.closing === 'complete' || src.turn.closing === 'blocked'
        ? src.turn.closing
        : null,
    }
    : {};
  return {
    sessions,
    turn,
    snap: src.snap && typeof src.snap === 'object' ? { ...src.snap } : emptySnap(),
  };
}

function ensureSession(state, sessionId, now) {
  if (!Object.prototype.hasOwnProperty.call(state.sessions, sessionId)) {
    state.sessions[sessionId] = {
      state: null,
      task: null,
      seq: 0,
      ts: now,
      goalRound: false,
      closing: null,
    };
  }
  return state.sessions[sessionId];
}

function deriveSnap(sessions) {
  let best = null;
  let bestPriority = -1;
  let bestSeq = -1;
  for (const [sessionId, entry] of Object.entries(sessions || {})) {
    if (!entry || !WORK_STATES.includes(entry.state)) continue;
    const priority = WORK_PRIORITY[entry.state];
    if (!Number.isFinite(priority)) continue;
    const seq = finite(entry.seq, 0);
    if (priority > bestPriority || (priority === bestPriority && seq > bestSeq)) {
      best = {
        state: entry.state,
        task: typeof entry.task === 'string' ? entry.task : null,
        sessionId,
        ts: finite(entry.ts, 0),
      };
      bestPriority = priority;
      bestSeq = seq;
    }
  }
  return best || emptySnap();
}

function readTime(now, event, state) {
  const n = Number(now);
  if (Number.isFinite(n)) return n;
  const at = Number(event && event.at);
  if (Number.isFinite(at)) return at;
  return finite(state && state.snap && state.snap.ts, 0);
}

export function createSessionState() {
  return { sessions: {}, turn: {}, snap: emptySnap() };
}

export function foldSession(state, input = {}, now) {
  const base = state && typeof state === 'object' ? state : createSessionState();
  if (!input || typeof input !== 'object') return base;
  const { sessionId, event, seq } = input;
  if (typeof sessionId !== 'string' || sessionId.length === 0) return base;
  if (!event || typeof event !== 'object' || typeof event.type !== 'string') return base;
  if (!KNOWN_EVENTS.has(event.type)) return base;
  if (event.type === 'todo/write' && !Object.prototype.hasOwnProperty.call(base.sessions || {}, sessionId)) {
    return base;
  }

  const t = readTime(now, event, base);
  const seqN = finite(seq, 0);
  const data = event.data && typeof event.data === 'object' ? event.data : event;

  const next = cloneFold(base);
  const session = ensureSession(next, sessionId, t);

  let nextState = session.state;
  let nextTask = session.task;
  let nextGoalRound = session.goalRound;
  let nextClosing = session.closing;
  let dropSession = false;

  switch (event.type) {
    case 'turn/start': {
      nextState = 'thinking';
      nextTask = null;
      nextGoalRound = false;
      nextClosing = null;
      break;
    }

    case 'tool/call': {
      const name = typeof data.name === 'string' ? data.name : '';
      nextState = name === 'ask_user_question' ? 'waiting' : 'working';
      if (name === 'update_goal') nextClosing = parseUpdateGoalAction(data.arguments);
      break;
    }

    case 'tool/result': {
      nextState = 'result';
      break;
    }

    case 'approval/asked': {
      nextState = 'waiting';
      break;
    }

    case 'turn/end': {
      const reason = data.reason && typeof data.reason === 'object' ? data.reason : {};
      const kind = typeof reason.kind === 'string' ? reason.kind : '';
      if (kind === 'completed') {
        if (!nextGoalRound) nextState = 'success';
        else if (nextClosing === 'blocked') nextState = 'error';
        else if (nextClosing === 'complete') nextState = 'success';
        else nextState = 'result';
      } else if (kind === 'error' || kind === 'max-tokens' || kind === 'timeout') {
        nextState = 'error';
      } else if (kind === 'blocked') {
        nextState = 'waiting';
      } else {
        nextState = null;
        nextTask = null;
        nextGoalRound = false;
        nextClosing = null;
        dropSession = true;
      }
      break;
    }

    case 'user/message': {
      const source = data.source && typeof data.source === 'object' ? data.source : {};
      if (source.kind === 'goal') nextGoalRound = true;
      break;
    }

    case 'todo/write': {
      if (Array.isArray(data.todos)) nextTask = pickTask(data.todos);
      break;
    }

    default:
      return base;
  }

  // The same visible tier and task with a non-advancing sequence is a replay
  // or a redraw storm. A task update is content, not a state transition, so it
  // must survive even when the state tier itself does not move.
  if (nextState === session.state && nextTask === session.task && seqN <= session.seq) {
    return base;
  }

  if (dropSession) {
    delete next.sessions[sessionId];
    next.turn = { goalRound: false, closing: null };
    next.snap = deriveSnap(next.sessions);
    return next;
  }

  session.state = nextState;
  session.task = nextTask;
  session.seq = Math.max(session.seq, seqN);
  session.ts = t;
  session.goalRound = nextGoalRound;
  session.closing = nextClosing;
  next.turn = { goalRound: nextGoalRound, closing: nextClosing };
  next.snap = deriveSnap(next.sessions);
  return next;
}

export function workSnapshot(state) {
  const src = state && typeof state === 'object' ? state : createSessionState();
  return deriveSnap(src.sessions);
}
