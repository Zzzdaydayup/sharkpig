/**
 * Single-writer life core.
 *
 * The whole module is a pure decision layer: callers supply time, and every
 * mutation returns a fresh state. The only action writer is `reduce`; `tick`
 * is limited to reaching an action's deadline and advancing a walk. No wall
 * clock, randomness source, IO, or rendering concern exists here.
 */
import { BEHAVIORS } from './behaviors.js';

/**
 * 直接喂的正面接食片段。图集里已经存在同名动作；directMeal 功能专门映射到它，
 * 和「放桌上」的背身快吃（eat）区分开，避免直接喂也转身。
 */
export const DIRECT_EAT_ACTION = '进食-张嘴接食';

/**
 * 好饱（forced mood=full）的循环片：图集键即动作名。
 * faint（昏迷）仍用 sleep——图集里 sleep 的 label 就是「状态-昏迷-循环」，
 * 两套躺姿素材不能混用，否则「好饱」会被播成「晕倒」。
 */
export const FULL_MOOD_ACTION = '状态-好饱-循环';

export const ACTIONS = [
  'idle', 'walk', 'eat', DIRECT_EAT_ACTION, 'stretch', 'sleep', 'react', 'work', 'wait', 'celebrate',
  // R6-A 长尾动作：自主动作（ambient）与吃后回味。动作名即图集键，新增动作必须同时进图集。
  'scratch', 'pat', 'shake', 'lookup', 'hop', 'aftertaste',
  // 强制情绪「好饱」的循环片（图集键）。新运行时只播循环片，不编排图集里的进入/退出段。
  FULL_MOOD_ACTION,
  // 2026-12-23 桌面漫步：图集已有的移动素材（动作名即图集键，label 分别是
  // 移动-小跑 / 移动-摇摆走 / 移动-滑行 / 移动-蹦跳前进 / 转向-原地转一圈）。
  // 由 BEHAVIORS 的 roam 行 + ROAM_SPEED 驱动；deriveIntent 只认 ACTIONS，漏了会吞成 idle。
  '移动-小跑', '移动-摇摆走', '移动-滑行', '移动-蹦跳前进', '转向-原地转一圈',
];
export const PRIORITY = { forced: 100, user: 80, work: 60, ambient: 40, idle: 0 };

/**
 * 功能动作（番茄钟/食堂/勿扰/点击/情绪）的优先级。
 *
 * 数字越大越优先；同级默认不抢占，但 userTouch 层（点击/完成/投喂/勿扰）都是
 * 用户显式动作，声明了 preemptSame：新的用户动作可以打断同层的旧动作。
 * 勿扰和投喂都在 userTouch(90)，所以它们既能压过 guard(70)/work(60)/forced-mood(50)，
 * 也不会被对方永久挡住——谁后发生谁演，演完回到仍在时限内的另一个。
 */
export const FEATURE_PRIORITY = Object.freeze({
  userTouch: 90,
  guard: 70,
  work: PRIORITY.work,
  forcedMood: 50,
});

// 点击回应池=动作菜单「互动」14 整组；最长 玩耍-左右横跳 60 帧/24fps=2500ms，原 2s 会截断。
// 统一留 100ms 余量 → 2.6s（2026-12-25，互动14 全接进点击池）。
const REACT_MS = 2600;
const EAT_MS = 6000;
// 直接喂接食片是完整 121 帧 / 5.04s 的素材（2026-12-25 已把图集裁掉的尾段补回）；
// 保持 5s 让食物（1.55–3.4s）落完、合嘴/吐舌收尾。
const DIRECT_EAT_MS = 5000;
const CELEBRATE_MS = 3000;
const AFTER_MS = 2800;
const USER_WINDOW_MS = 8000;
const STRETCH_MS = 3000;
export const WALK_SPEED = 0.12;
const X_MIN = 0.08;
const X_MAX = 0.92;

/**
 * 2026-12-23 桌面漫步：移动类 action 的速度系数。对齐客户端 88-world-stage 的
 * V5W_MOVE_SPEED（walk=1、摇摆走 0.92、滑行 1.24、蹦跳前进 1.4、小跑 1.9）。
 * 时长 = 距离 / (WALK_SPEED × 系数)，tick 的每秒位移用同一系数，所以同一段距离
 * 小跑用时最短、摇摆走最长。「转向-原地转一圈」不在表里：不位移，按 STRETCH_MS 演完。
 */
export const ROAM_SPEED = Object.freeze({
  walk: 1,
  '移动-摇摆走': 0.92,
  '移动-滑行': 1.24,
  '移动-蹦跳前进': 1.4,
  '移动-小跑': 1.9,
});

/** 一次 roam 至少走出去的屏宽比例（0.18 = 18%）：不许抽到几乎原地不动的目标点。 */
export const ROAM_MIN_DISTANCE = 0.18;
/** roamReadyAt 到点后还要安静这么久才起步：点击/工作刚结束时不立刻走开。 */
const ROAM_MIN_IDLE_MS = 15 * 1000;
/** createLife 之后第一次 roam 的就绪时刻。 */
const ROAM_FIRST_MS = 30 * 1000;
/** 一次 roam 后，下一次 roam 在 [GAP_MIN, GAP_MIN + GAP_SPAN] 里用 rng 抽一个就绪时刻。 */
const ROAM_GAP_MIN_MS = 60 * 1000;
const ROAM_GAP_SPAN_MS = 30 * 1000;
const WORK_ACTIVE = new Set(['thinking', 'working', 'result', 'waiting']);
const WORK_TERMINAL = new Set(['success', 'error']);
const SCALE_MIN = 0.5;
const SCALE_MAX = 2;

/**
 * 功能层固定映射：调用方只报「哪件事」，动作名不越过 core 边界。
 * 休息用 sleep，暂停用 wait（等用户回来）；其余按任务书固定。
 *
 * 注意图集里 `sleep` 的 label 是「状态-昏迷-循环」（不是中性的睡觉片）：
 *   · 强制情绪 faint 沿用它没问题；
 *   · 好饱（full）是另一套素材，必须走 moodFull → 状态-好饱-循环，不能复用 sleep，
 *     否则高饱食度（含 86–89 的回滞区）会被播成「晕倒」；
 *   · break / dnd 也用 sleep：图集没有中性的打盹/休息片，这是 P4a 起的既有取舍，
 *     本次不动它们的语义（换动作会连带改变既有行为与测试）。
 * 新运行时只播循环片，不编排图集里的 进入/退出 段（faint/full 一致）。
 */
const FEATURE_SPECS = Object.freeze({
  focus: Object.freeze({ kind: 'focus', action: 'work', priority: FEATURE_PRIORITY.guard, ms: 0 }),
  break: Object.freeze({ kind: 'break', action: 'sleep', priority: FEATURE_PRIORITY.guard, ms: 0 }),
  pause: Object.freeze({ kind: 'pause', action: 'wait', priority: FEATURE_PRIORITY.guard, ms: 0 }),
  finish: Object.freeze({ kind: 'finish', action: 'celebrate', priority: FEATURE_PRIORITY.userTouch, ms: CELEBRATE_MS, preemptSame: true }),
  meal: Object.freeze({ kind: 'meal', action: 'eat', priority: FEATURE_PRIORITY.userTouch, ms: EAT_MS, preemptSame: true }),
  directMeal: Object.freeze({ kind: 'directMeal', action: DIRECT_EAT_ACTION, priority: FEATURE_PRIORITY.userTouch, ms: DIRECT_EAT_MS, preemptSame: true }),
  dnd: Object.freeze({ kind: 'dnd', action: 'sleep', priority: FEATURE_PRIORITY.userTouch, ms: 0, preemptSame: true }),
  click: Object.freeze({ kind: 'click', action: 'react', priority: FEATURE_PRIORITY.userTouch, ms: REACT_MS, preemptSame: true }),
  mood: Object.freeze({ kind: 'mood', action: 'sleep', priority: FEATURE_PRIORITY.forcedMood, ms: 0 }),
  moodFull: Object.freeze({ kind: 'moodFull', action: FULL_MOOD_ACTION, priority: FEATURE_PRIORITY.forcedMood, ms: 0 }),
});
export const FEATURE_KINDS = Object.freeze(Object.keys(FEATURE_SPECS));

const EVENT_TYPES = new Set([
  'user/click',
  'user/feed',
  'work/snapshot',
  'ambient/request',
  'action/end',
  'force/action',
  'walk/to',
  'pose/set',
  'feature/set',
  'feature/clear',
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

/** 初值 screen 的字段校验：坏字段/缺字段各自落回默认，不因为一个脏字段丢掉整份初值。 */
function initialScreen(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  let flip = false;
  if (typeof src.flip === 'boolean') flip = src.flip;
  else if (src.flip === 1 || src.flip === -1) flip = src.flip === -1;   // -1 = 镜像（与 pose/set 同义）
  return {
    x: Number.isFinite(src.x) ? clampUnit(src.x) : 0.5,
    y: Number.isFinite(src.y) ? clampUnit(src.y) : 0.92,
    scale: Number.isFinite(src.scale) ? clampScale(src.scale) : 1,
    flip,
  };
}

function actionCooldown(kind) {
  const row = BEHAVIORS.find((item) => item.action === kind);
  return row ? Math.max(0, finite(row.cooldownMs, 0)) : 0;
}

function putAction(state, kind, startedAt, until, priority, source, targetX = null, targetY = null, fromX = null, fromY = null) {
  const tx = targetX !== null && targetX !== undefined && Number.isFinite(Number(targetX))
    ? Number(targetX)
    : null;
  const ty = targetY !== null && targetY !== undefined && Number.isFinite(Number(targetY))
    ? Number(targetY)
    : null;
  state.action = {
    kind,
    startedAt,
    until,
    priority,
    source,
    targetX: tx,
    targetY: ty,
    // host 走路（R6-B/R67）的起点：有 from/to 才走「按 ms 插值」的路径，否则保持旧行为。
    fromX: fromX !== null && fromX !== undefined && Number.isFinite(Number(fromX)) ? Number(fromX) : null,
    fromY: fromY !== null && fromY !== undefined && Number.isFinite(Number(fromY)) ? Number(fromY) : null,
  };
}

function enterIdle(state, startedAt) {
  putAction(state, 'idle', finite(startedAt, state.t), 0, PRIORITY.idle, 'idle');
}

function startTimed(state, kind, now, ms, priority, source) {
  const duration = Math.max(0, finite(ms, 0));
  putAction(state, kind, now, now + duration, priority, source);
}

function featureSpecOf(kind) {
  return typeof kind === 'string' && Object.prototype.hasOwnProperty.call(FEATURE_SPECS, kind)
    ? FEATURE_SPECS[kind]
    : null;
}

/** 当前未到期的功能记录；顺序 = 写入顺序，同级时先写的优先（同级不抢占）。 */
function activeFeatures(state) {
  const out = [];
  const features = state && state.features && typeof state.features === 'object' ? state.features : {};
  for (const rec of Object.values(features)) {
    if (!rec || typeof rec !== 'object') continue;
    const spec = featureSpecOf(rec.kind);
    if (!spec) continue;
    const until = finite(rec.until, 0);
    if (until > 0 && state.t >= until) continue;
    out.push({ rec, spec });
  }
  return out;
}

function bestFeature(state) {
  let best = null;
  for (const item of activeFeatures(state)) {
    if (!best) { best = item; continue; }
    if (item.spec.priority > best.spec.priority) { best = item; continue; }
    // 同层时默认保留先写入的；但 preemptSame 的新 user-touch 可以接过同层（新的点击/完成）。
    if (item.spec.priority === best.spec.priority
      && item.spec.preemptSame === true
      && item.rec.at >= best.rec.at) best = item;
  }
  return best;
}

/** 当前 action 是否由某个仍存在的功能记录产生（用 kind/at/priority 反查，不新增 action 字段）。 */
function currentFeature(state) {
  const action = state && state.action;
  if (!action || action.source !== 'feature') return null;
  for (const item of activeFeatures(state)) {
    if (item.spec.action === action.kind
      && item.spec.priority === action.priority
      && item.rec.at === action.startedAt) return item;
  }
  return null;
}

function putFeatureAction(state, item) {
  putAction(state, item.spec.action, item.rec.at, item.rec.until, item.spec.priority, 'feature');
}

/**
 * 把功能层叠回 action。规则：
 *   · 功能优先级 >= 当前动作优先级才顶掉（高优先级的 work/user 不被低功能打断）；
 *   · 同级功能默认不抢占（user-touch 的 click/finish 例外，新的用户动作可打断旧的）；
 *   · at 用功能写入时刻，不随 rev/tick 变；until=0 表示状态驱动，durationMs 为 0。
 */
function resolveFeature(state, at) {
  const best = bestFeature(state);
  const action = state.action;
  const fromFeature = !!action && action.source === 'feature';
  if (!best) {
    if (fromFeature) settleBase(state, at);
    return;
  }
  // 当前记录可能刚被 clear/过期删掉，所以不能只用 currentFeature 判断「有没有功能动作」。
  const current = fromFeature ? currentFeature(state) : null;
  if (!fromFeature) {
    if (action.priority > best.spec.priority) return;
  } else if (current) {
    if (current.rec.kind === best.rec.kind) {
      // 同一段功能动作：只跟随 until（at/priority 不变，playKey 不会因 tick 重启）。
      action.until = best.rec.until;
      return;
    }
    if (current.spec.priority > best.spec.priority) return;
    // 同级默认不抢占；但 user-touch（click/finish）显式声明 preemptSame：
    // 用户的新一次点击/完成可以打断同层的旧 user-touch 动作（DND 之类的用户指令本身不声明）。
    if (current.spec.priority === best.spec.priority
      && !(best.spec.preemptSame === true && best.rec.at >= current.rec.at)) return;
  } else {
    // 产生当前动作的 feature 记录已经不在（tick 到期删掉 / featureClear 删掉）。不能
    // 直接让「下一个」feature 接位：底层 work(60) 可能比残余的 mood(50) 更该先恢复。
    // 先 settleBase 回 work/wait/idle 再比优先级；否则 工作→点击→睡→工作 来回跳。
    settleBase(state, at);
    if (state.action.priority > best.spec.priority) return;
  }
  putFeatureAction(state, best);
}

/** 只按 work 状态落回基础动作，不看功能层。 */
function settleBase(state, at) {
  const work = state.work.state;
  if (work === 'waiting') {
    putAction(state, 'wait', finite(at, state.t), 0, PRIORITY.work, 'work');
  } else if (WORK_ACTIVE.has(work)) {
    putAction(state, 'work', finite(at, state.t), 0, PRIORITY.work, 'work');
  } else {
    enterIdle(state, at);
  }
}

function settle(state, at) {
  settleBase(state, at);
  resolveFeature(state, at);
}

function closeAmbient(state, at) {
  if (state.action.source !== 'ambient') return;
  const until = Math.max(
    finite(state.ambientReadyAt, 0),
    finite(at, state.t) + actionCooldown(state.action.kind),
  );
  state.ambientReadyAt = until;
}

/**
 * 局部判定：当前 action 是否可被 priority 替换（只看当前动作的时间/优先级）。
 * 这不是最终裁决——事件 handlers 在 canReplace 放行新动作后还会 resolveFeature，活跃 feature 的
 * 优先级仍会压回来（例如已到期未 tick 的 click 被 work/snapshot 接手时，dnd90 不能被 work60 挤掉）。
 */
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

/**
 * @param {{ now?: number, seed?: number, screen?: { x?: number, y?: number, scale?: number, flip?: boolean|number } }} [opts]
 *   screen 只是**初始值**：scale 由宿主按角色档案 + 图集源宽算好后传入（ADR-002 §2.1），
 *   之后只有 display 一个来源，`pose/set` 不再改它。
 */
export function createLife({ now = 0, seed = 1, screen = null } = {}) {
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
      targetY: null,
      fromX: null,
      fromY: null,
    },
    screen: initialScreen(screen),
    work: { state: null, task: null, sessionId: null, ts: 0 },
    features: {},
    userUntil: 0,
    ambientReadyAt: 0,
    // 2026-12-23：下一次「桌面漫步」的就绪时刻。到点后 ambient/request 只在
    // BEHAVIORS 的 roam 行里抽（见 ambient/request 注释）；roam 开始时用 rng 重排。
    roamReadyAt: t + ROAM_FIRST_MS,
    // R6-A：上一次自主动作。只用于「不连续演同一段」，不参与优先级/功能层判定。
    lastAmbient: '',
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
      targetY: src.action && src.action.targetY !== null && src.action.targetY !== undefined
        && Number.isFinite(Number(src.action.targetY))
        ? Number(src.action.targetY)
        : null,
      fromX: src.action && src.action.fromX !== null && src.action.fromX !== undefined
        && Number.isFinite(Number(src.action.fromX))
        ? Number(src.action.fromX)
        : null,
      fromY: src.action && src.action.fromY !== null && src.action.fromY !== undefined
        && Number.isFinite(Number(src.action.fromY))
        ? Number(src.action.fromY)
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
    features: (() => {
      const out = {};
      const srcFeatures = src.features && typeof src.features === 'object' ? src.features : {};
      for (const [kind, rec] of Object.entries(srcFeatures)) {
        if (!featureSpecOf(kind) || !rec || typeof rec !== 'object') continue;
        out[kind] = {
          kind,
          at: finite(rec.at, 0),
          until: Math.max(0, finite(rec.until, 0)),
        };
      }
      return out;
    })(),
    userUntil: finite(src.userUntil, 0),
    ambientReadyAt: finite(src.ambientReadyAt, 0),
    roamReadyAt: finite(src.roamReadyAt, 0),
    lastAmbient: typeof src.lastAmbient === 'string' ? src.lastAmbient : '',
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
        resolveFeature(next, t);
      }
      break;
    }

    case 'user/feed': {
      next.userUntil = t + USER_WINDOW_MS;
      if (canReplace(next, PRIORITY.user, t)) {
        closeAmbient(next, t);
        // 默认（旧调用方 / 不传 mode）仍走背身 eat；直接喂显式 mode:'direct'。
        const direct = event.mode === 'direct';
        startTimed(next, direct ? DIRECT_EAT_ACTION : 'eat', t, direct ? DIRECT_EAT_MS : EAT_MS, PRIORITY.user, 'user');
        resolveFeature(next, t);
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
          resolveFeature(next, t);
        }
      } else if (WORK_ACTIVE.has(work.state)) {
        if (canReplace(next, PRIORITY.work, t)) {
          closeAmbient(next, t);
          putAction(next, 'work', t, 0, PRIORITY.work, 'work');
          resolveFeature(next, t);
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

      // 2026-12-23 桌面漫步：wander 不再挂在「连续 idle 满 10 分钟」这个永远等不到
      // 的门槛上——短动作每演一次都会重置 idle.startedAt。现在：
      //   · roamReadyAt 到点（且已安静 ROAM_MIN_IDLE_MS）→ 这一拍只在 roam 行里按
      //     weight 抽；小动作抢不走这一拍，wander 不会再被饿死；
      //   · 没到点 → 照旧按 idleFor >= minIdleMs 抽小动作 / stretch。
      //   · P1-1：roam 后的首拍 idleFor 只有 45s，lookup/hop 的 minIdleMs 必须 ≤45s
      //     才进得了这个池（见 behaviors.js）；否则它们永远轮不到。
      //   · 抽中 roam 后立刻用 rng 排出下一次 roamReadyAt（60–90s）。
      const roamDue = t >= finite(next.roamReadyAt, 0) && idleFor >= ROAM_MIN_IDLE_MS;
      let eligible = BEHAVIORS.filter((item) => {
        if (!item || !(item.weight > 0)) return false;
        if (item.roam === true) return roamDue;
        return !roamDue && idleFor >= finite(item.minIdleMs, 0);
      });
      if (eligible.length === 0) break;

      // R6-A：不连续演同一段。只有一种可选时仍然允许（总比不动好）。
      if (eligible.length > 1 && next.lastAmbient) {
        const fresh = eligible.filter((item) => item.action !== next.lastAmbient);
        if (fresh.length > 0) eligible = fresh;
      }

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
      const speedFactor = ROAM_SPEED[chosen.action];
      if (speedFactor !== undefined) {
        // 目标点必须走出实际距离：按左右两侧剩余空间抽方向，再在
        // [ROAM_MIN_DISTANCE, 该方向可用空间] 里抽距离——不会抽到原地小步。
        // flip=true 表示镜像（朝左），所以 target < startX 时必须朝左。
        const startX = clampUnit(next.screen.x);
        const leftRoom = startX - X_MIN;
        const rightRoom = X_MAX - startX;
        const leftOk = leftRoom >= ROAM_MIN_DISTANCE;
        const rightOk = rightRoom >= ROAM_MIN_DISTANCE;
        const turn = drawRandom(next.rng);
        next.rng = turn.rng;
        const goLeft = leftOk && rightOk
          ? turn.value * (leftRoom + rightRoom) < leftRoom
          : leftOk || !rightOk;
        const room = goLeft ? leftRoom : rightRoom;
        const reach = drawRandom(next.rng);
        next.rng = reach.rng;
        const distance = ROAM_MIN_DISTANCE
          + reach.value * Math.max(0, room - ROAM_MIN_DISTANCE);
        target = clampX(goLeft ? startX - distance : startX + distance);
        next.screen.flip = target < startX;
        // 时长按速度系数反比折算：同一段距离小跑最短、摇摆走最长。
        ms = Math.max(1, Math.round(
          (Math.abs(target - startX) / (WALK_SPEED * speedFactor)) * 1000,
        ));
      }
      if (chosen.roam === true) {
        const gap = drawRandom(next.rng);
        next.rng = gap.rng;
        next.roamReadyAt = t + ROAM_GAP_MIN_MS + Math.round(gap.value * ROAM_GAP_SPAN_MS);
      }
      putAction(next, chosen.action, t, t + ms, PRIORITY.ambient, 'ambient', target);
      next.lastAmbient = chosen.action;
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

    // R67：宿主发起的「走到某点」——按 ms 插值，走完/被顶掉都由通用收尾处理。
    // 只给 place 模式用；ambient 的走路仍走 targetX/WALK_SPEED 的旧路径。
    case 'walk/to': {
      const x = Number(event.x);
      const y = Number(event.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) break;
      const ms = Math.max(200, Math.min(10000, finite(event.ms, 1500)));
      closeAmbient(next, t);
      next.screen.flip = clampUnit(x) < next.screen.x;
      putAction(
        next, 'walk', t, t + ms, PRIORITY.user, 'host-walk',
        clampUnit(x), clampUnit(y), next.screen.x, next.screen.y,
      );
      // walk/to 以前直接 put 80 级 walk（不看 feature）→ 能越过仍活跃的 click/dnd/meal 90。
      // 放行后再按权威 feature 优先级 resolve：focus70/mood50 让路步行，90 级仍压住。
      resolveFeature(next, t);
      break;
    }

    // 功能层：番茄钟/食堂/勿扰/点击/情绪。调用方只给语义 kind，动作映射固定在本文件。
    // 同一 kind 重复 set（比如每秒同步相位）不重启：只有显式 restart 或记录已过期才换 at。
    case 'feature/set': {
      const spec = featureSpecOf(event.kind);
      if (!spec) break;
      const requestedMs = Math.max(0, finite(event.ms, spec.ms));
      const until = requestedMs > 0 ? t + requestedMs : 0;
      const existing = next.features[spec.kind];
      const restart = event.restart === true;
      const expired = existing && finite(existing.until, 0) > 0 && t >= finite(existing.until, 0);
      const modeChanged = !!existing && (finite(existing.until, 0) > 0) !== (until > 0);
      if (!existing || restart || expired || modeChanged) {
        next.features[spec.kind] = { kind: spec.kind, at: t, until };
      }
      resolveFeature(next, t);
      break;
    }

    case 'feature/clear': {
      const kind = typeof event.kind === 'string' ? event.kind : '';
      if (!kind || kind === '*') next.features = {};
      else delete next.features[kind];
      resolveFeature(next, t);
      break;
    }

    // 用户把宠物拖到新位置 / 挂载层按旧桌宠尺寸摆位。
    // 只改 screen 的 x/y/flip，不碰 action/work/userUntil：位置不是行为，不该打断当前演出。
    // scale 不再是输入：尺寸只有一个来源 display.scale（ADR-002 §2.1 / SPEC-C6），
    // 客户端传了 scale 也在这里被忽略。
    case 'pose/set': {
      const raw = event.pose && typeof event.pose === 'object' ? event.pose : event;
      if (Number.isFinite(raw.x)) next.screen.x = clampUnit(raw.x);
      if (Number.isFinite(raw.y)) next.screen.y = clampUnit(raw.y);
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

  // 功能层先过期；功能动作的 until 由这里处理，不走下面的普通限时动作收尾。
  for (const [kind, rec] of Object.entries(next.features)) {
    if (finite(rec.until, 0) > 0 && t >= finite(rec.until, 0)) delete next.features[kind];
  }

  const action = prev.action;
  if (action && action.source === 'feature') {
    // 功能动作到期：先让功能层结算（可能落到 work/另一个功能），再决定要不要接回味。
    // R6-A：一顿饭正点吃完（不是被点击/勿扰打断）才接 2.8s「舔嘴回味」。
    const afterMeal = action.kind === 'eat'
      && finite(action.until, 0) > 0
      && t >= finite(action.until, 0);
    resolveFeature(next, t);
    if (afterMeal && next.action.kind === 'idle') {
      startTimed(next, 'aftertaste', t, AFTER_MS, PRIORITY.ambient, 'followup');
    }
    return next;
  }
  if (!action || action.kind === 'idle') return next;

  const until = finite(action.until, 0);
  // 2026-12-23 桌面漫步：walk + 4 段新移动片都走这套位移。速度 = WALK_SPEED ×
  // ROAM_SPEED[kind]（与 ambient/request 的时长折算同一个系数）；「转向-原地转一圈」
  // 不在表里，走下面通用的限时动作收尾。
  const moveSpeed = ROAM_SPEED[action.kind];
  if (moveSpeed !== undefined) {
    // R67：host 走路（from/to + ms）按 smoothstep 插值，路径可以是二维的。
    if (until > 0 && Number.isFinite(action.fromX) && Number.isFinite(action.fromY)
      && Number.isFinite(action.targetX) && Number.isFinite(action.targetY)) {
      const total = Math.max(1, until - action.startedAt);
      const u = Math.max(0, Math.min(1, (t - action.startedAt) / total));
      const p = u * u * (3 - 2 * u);
      next.screen.x = clampUnit(action.fromX + (action.targetX - action.fromX) * p);
      next.screen.y = clampUnit(action.fromY + (action.targetY - action.fromY) * p);
      if (t >= until) {
        next.screen.x = clampUnit(action.targetX);
        next.screen.y = clampUnit(action.targetY);
        settle(next, t);
      }
      return next;
    }

    const dt = Math.max(0, t - finite(prev.t, t));
    const target = action.targetX;
    const step = WALK_SPEED * moveSpeed * (dt / 1000);
    if (target !== null) {
      const dx = target - prev.screen.x;
      if (Math.abs(dx) <= step || (until > 0 && t >= until)) {
        next.screen.x = clampX(target);
        if (action.source === 'ambient') {
          next.ambientReadyAt = Math.max(
            next.ambientReadyAt,
            t + actionCooldown(action.kind),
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
      next.screen.x = clampX(prev.screen.x + direction * WALK_SPEED * moveSpeed * (dt / 1000));
    }
    if (until > 0 && t >= until) {
      if (action.source === 'ambient') {
        next.ambientReadyAt = Math.max(next.ambientReadyAt, t + actionCooldown(action.kind));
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
    s.action && s.action.targetY !== null && s.action.targetY !== undefined
      ? q(s.action.targetY)
      : null,
    s.action && s.action.fromX !== null && s.action.fromX !== undefined
      ? q(s.action.fromX)
      : null,
    s.action && s.action.fromY !== null && s.action.fromY !== undefined
      ? q(s.action.fromY)
      : null,
    q(s.screen && s.screen.x),
    q(s.screen && s.screen.y),
    q(s.screen && s.screen.scale),
    !!(s.screen && s.screen.flip),
    s.work && s.work.state,
    s.work && s.work.task,
    s.work && s.work.sessionId,
    q(s.work && s.work.ts),
    Object.keys(s.features || {}).sort().map((kind) => [
      kind,
      q(s.features[kind] && s.features[kind].at),
      q(s.features[kind] && s.features[kind].until),
    ]),
    q(s.userUntil),
    q(s.ambientReadyAt),
    q(s.roamReadyAt),
    typeof s.lastAmbient === 'string' ? s.lastAmbient : '',
    seedValue(s.rng),
  ]);
}
