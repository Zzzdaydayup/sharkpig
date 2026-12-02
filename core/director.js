/**
 * 演出编排器（Director）—— 纯状态机。
 *
 * 要解决的问题（见 docs/DIRECTOR.md）：同一只宠物上有四套驱动器（姿态引擎、番茄钟站岗、
 * 喂食演出的 setTimeout、宠物本体的随机动作），它们共享一个锁和一个全局动作窗口，
 * 但没有任何一方是"当前画面的 owner"。于是出现：检查窗口 → await → 投帧（窗口早变了）、
 * 收尾定时器到点就投「待机」（把用户刚触发的动作清屏）、站岗按 9800ms 猜 10042ms 的片长……
 *
 * 这里把「屏幕上该是谁」收敛成**一个租约（lease）**：
 *   · 任何演出必须先 request() 拿到租约；没有租约不许投帧；
 *   · 租约带优先级，只有更高优先级 + 合法切换点才能抢；
 *   · 换片段由 tick(now) 在**片尾前 LEAD_MS** 推进，天然没有空窗；
 *   · 时基来自 core/clip-catalog.js 的实测时长，不猜。
 *
 * 本文件零 IO、零定时器、零 Date.now（时间一律由调用方传入），可在毫秒级单测里穷举时序。
 *
 * 依赖：core/clip-catalog.js（常量表）
 */

import { clipMs } from './clip-catalog.js';

/**
 * 优先级：数字越小越高。
 * user-touch 必须最高——SPEC-A3 要求用户操作后立刻有可见反馈，等它演完是"慢的离谱"。
 * work 不由我们投递（它是宠物本体在表达"正在干活"），放这里只为了 observe() 的让位语义。
 */
export const KIND_PRIORITY = Object.freeze({
  'user-touch': 1,
  feed: 2,
  guard: 3,
  work: 4,          // 宠物本体的「工作状态」：压过强制状态与随机动作，但让位给站岗/喂食/用户
  'forced-mood': 5,
  ambient: 6,
  idle: 7,
});

/** 片尾前这么久就把下一段投出去：让客户端有时间换源，且仍在上一段之内（无空窗） */
export const LEAD_MS = 300;
/** 两次投帧的最小间隔：防止抖动把同一段反复重投 */
export const MIN_SWITCH_GAP_MS = 150;
/** 决策流水保留条数（给 /state.debug 用） */
export const LOG_KEEP = 40;

export const priorityOf = (kind) => KIND_PRIORITY[kind] ?? 99;
/** 用户主动触发（点击/喂食）：允许即时打断，不受防抖限制（SPEC-A3） */
const userInitiated = (kind) => kind === 'user-touch' || kind === 'feed';

/** 新建一个编排器状态。`now` 由调用方给（测试可以给 0）。 */
export function createShow({ now = 0 } = {}) {
  return {
    now: Number(now) || 0,
    mode: 'idle',          // idle | playing | yielding
    lease: null,
    forced: null,          // null | 'faint' | 'full'（强制状态是否应该存在）
    blockedUntil: null,    // { kind, until }：外部占地（用户动作窗口/菜单）没到期前，低优先级不许投
    lastPlayAt: Number.NEGATIVE_INFINITY,
    durations: {},         // 片段名 → 学到的真实时长（播放回执校准，见 effectiveMs）
    lastPlayed: null,      // { playbackId, clip, startedAt, baseMs }
    stalls: 0,             // 播放回执迟迟不来的次数（卡死/被冻结的信号）
    seq: 0,
    log: [],
  };
}

function clone(show) {
  return {
    ...show,
    lease: show.lease ? { ...show.lease, clips: show.lease.clips.map((c) => ({ ...c })) } : null,
    durations: { ...(show.durations || {}) },
    log: show.log.slice(),
  };
}

/**
 * 这一段实际该按多久排期：优先用**学到的真实时长**（播放回执校准的 EWMA），
 * 但只在素材实测值的 ±25% 内生效——一次异常回执（比如被系统冻结后补发的 ended）
 * 不能把整条时间线带偏。没有样本时就是素材实测值。
 */
export function effectiveMs(show, clip) {
  const base = Math.max(1, Number(clip && clip.ms) || 1);
  const learned = Number(show && show.durations ? show.durations[clip && clip.name] : 0);
  if (!Number.isFinite(learned) || learned <= 0) return base;
  const lo = base * 0.75;
  const hi = base * 1.25;
  return Math.round(Math.max(lo, Math.min(hi, learned)));
}

function note(show, entry) {
  show.log.push({ at: show.now, ...entry });
  if (show.log.length > LOG_KEEP) show.log.splice(0, show.log.length - LOG_KEEP);
}

/** 把 intent.clips / intent.clip 规整成 [{name, ms}]；未知片段返回 null（拒绝，不许猜时长）。 */
function resolveClips(intent) {
  const raw = Array.isArray(intent && intent.clips)
    ? intent.clips
    : intent && typeof intent.clip === 'string'
      ? [{ name: intent.clip }]
      : [];
  const out = [];
  for (const c of raw) {
    const name = typeof c === 'string' ? c : String(c && c.name);
    if (!name) return null;
    const explicit = typeof c === 'object' && Number(c.ms) > 0 ? Math.round(Number(c.ms)) : null;
    const ms = explicit ?? clipMs(name);
    if (!ms || ms <= 0) return null;
    out.push({ name, ms });
  }
  return out.length ? out : null;
}

function playEffect(show, lease, index) {
  const clip = lease.clips[index];
  lease.idx = index;
  lease.clip = clip.name;
  lease.startedAt = show.now;
  lease.playbackId = '';   // 等 /anim 的回执（notePlayback）再填
  // 片长太短时留一点余量，避免 due() 落在这段开始之前；时长优先用学到的真实值
  lease.endsAt = show.now + Math.max(LEAD_MS, effectiveMs(show, clip));
  show.lastPlayAt = show.now;
  show.mode = 'playing';
  return { type: 'play', kind: lease.kind, clip: clip.name, index, at: show.now, endsAt: lease.endsAt };
}

/** 一段演出的切换点（下一段该在什么时候投） */
export function dueAt(lease) {
  if (!lease) return Infinity;
  return Number(lease.endsAt) - LEAD_MS;
}

/**
 * 还能不能抢：片尾前 LEAD、或租约显式允许即时中断、或**用户主动触发**（点/喂）随时可以。
 *
 * 最后一条是 SPEC-A3/A7：用户点了喂食，不能因为"昏迷进入片还剩 3 秒"就拒绝——
 * 旧实现是直接投进食片（等于立刻打断），这里把它写成显式规则。
 */
export function canPreempt(lease, intentKind, now) {
  if (!lease) return true;
  if (lease.interruptible === 'immediate') return true;
  if (userInitiated(intentKind)) return true;
  return Number(now) >= dueAt(lease);
}

function finish(show, effects, endWith) {
  const lease = show.lease;
  if (!lease) return;
  effects.push({ type: 'end', kind: lease.kind, token: lease.token, endWith, at: show.now });
  show.lease = null;
  show.mode = 'idle';
}

/**
 * 请求一段演出。
 *
 * intent: {
 *   kind: 'user-touch' | 'feed' | 'guard' | 'forced-mood' | 'ambient',
 *   token?: string,                 // 同一段演出的编号（用于 stop / 幂等）
 *   clips: [{name, ms?}] | clip: name,
 *   interruptible?: 'at-end' | 'immediate',   // 默认 at-end
 *   endWith?: 'idle' | 'handback',            // 默认 idle
 *   loop?: boolean, loopFrom?: number,        // 循环（站岗 / 强制状态的循环段）
 * }
 *
 * @returns {{show: object, effects: object[], accepted: boolean, reason: string}}
 */
export function request(show0, intent, now = show0.now) {
  const show = clone(show0);
  show.now = Number(now) || 0;
  const effects = [];
  const reject = (reason) => {
    note(show, { op: 'request', kind: intent && intent.kind, reason });
    return { show, effects, accepted: false, reason };
  };

  if (!intent || typeof intent !== 'object') return reject('bad-intent');
  const kind = String(intent.kind || '');
  if (!(kind in KIND_PRIORITY) || kind === 'work' || kind === 'idle') return reject('bad-kind');
  const clips = resolveClips(intent);
  if (!clips) return reject('unknown-clip');

  // 外部占地（用户动作窗口）未到期：比它低的优先级一律不许投（SPEC-A1/A3）
  const occ = show.blockedUntil;
  if (occ && show.now < occ.until && priorityOf(kind) > priorityOf(occ.kind)) return reject('occupied');

  const cur = show.lease;
  if (cur) {
    // 同一段演出的重复请求：幂等（例如站岗每拍都想确认自己在播）
    if (intent.token && cur.token && intent.token === cur.token) return reject('duplicate');
    const pNew = priorityOf(kind);
    const pCur = priorityOf(cur.kind);
    if (pNew >= pCur) {
      // 用户又点了一次同类演出（连点/连喂），或者用户的新操作压过上一段"用户演出"（例如庆祝片还在播，
      // 用户直接点喂食）：替换掉旧的尾巴，而不是并发两段，也不让用户操作被一段旧动画挡住（SPEC-A7）。
      // 随机动作/站岗这类非用户触发的不替换——那才是"两条动作叠在一起"。
      if (userInitiated(kind) && userInitiated(cur.kind)) {
        note(show, { op: 'replace', kind, from: cur.token });
        show.lease = null;
      } else {
        return reject(pNew === pCur ? 'same-priority' : 'busy');
      }
    } else if (!canPreempt(cur, kind, show.now)) {
      return reject('switch-point');
    } else if (!userInitiated(kind) && show.now - show.lastPlayAt < MIN_SWITCH_GAP_MS) {
      return reject('too-soon');
    }
    // 只有"更高优先级抢走"才是 preempt；同类替换只是把旧尾巴换掉，不产生打断语义。
    if (pNew < pCur) {
      effects.push({ type: 'preempt', from: cur.kind, fromClip: cur.clip, to: kind, at: show.now });
      note(show, { op: 'preempt', from: cur.kind, to: kind, fromClip: cur.clip });
    }
    show.lease = null;
  } else if (!userInitiated(kind) && show.now - show.lastPlayAt < MIN_SWITCH_GAP_MS) {
    return reject('too-soon');
  }

  // 强制状态期间不许随机动作插进来（SPEC-A1）
  if (show.forced && kind === 'ambient') return reject('forced-state');

  const lease = {
    kind,
    token: String(intent.token || ''),
    priority: priorityOf(kind),
    clips,
    loop: !!intent.loop,
    loopFrom: Number.isFinite(intent.loopFrom) ? Math.max(0, Math.min(clips.length - 1, intent.loopFrom)) : 0,
    interruptible: intent.interruptible === 'immediate' ? 'immediate' : 'at-end',
    endWith: intent.endWith === 'handback' ? 'handback' : 'idle',
    idx: -1,
    clip: '',
    startedAt: show.now,
    endsAt: show.now,
  };
  show.lease = lease;
  show.seq = (show.seq || 0) + 1;
  lease.seq = show.seq;
  effects.push(playEffect(show, lease, 0));
  note(show, { op: 'start', kind, token: lease.token, clip: lease.clip, clips: clips.map((c) => c.name) });
  return { show, effects, accepted: true, reason: 'ok' };
}

/**
 * 推进时间。幂等：同一个 now 反复调用不会重复出帧（第二次 due 条件已不成立或间隔不够）。
 */
export function tick(show0, now) {
  const show = clone(show0);
  show.now = Number(now) || 0;
  const effects = [];
  // 外部占地到期就清掉
  if (show.blockedUntil && show.now >= show.blockedUntil.until) show.blockedUntil = null;
  const lease = show.lease;
  if (!lease) {
    show.mode = show.mode === 'yielding' ? 'yielding' : 'idle';
    return { show, effects };
  }

  const t = show.now;
  const last = lease.idx >= lease.clips.length - 1;
  const canPlay = t - show.lastPlayAt >= MIN_SWITCH_GAP_MS;

  if (!last) {
    if (t >= dueAt(lease) && canPlay) {
      effects.push(playEffect(show, lease, lease.idx + 1));
      note(show, { op: 'advance', kind: lease.kind, clip: lease.clip });
    }
    return { show, effects };
  }

  // 最后一段播完：循环还是收尾
  if (t >= lease.endsAt) {
    if (lease.loop && canPlay) {
      effects.push(playEffect(show, lease, lease.loopFrom));
      note(show, { op: 'loop', kind: lease.kind, clip: lease.clip });
      return { show, effects };
    }
    finish(show, effects, lease.endWith);
    note(show, { op: 'finish', kind: lease.kind, endWith: lease.endWith });
  }
  return { show, effects };
}

/**
 * 外部占地：用户动作窗口（点宠物 11s / 菜单 2.2s / 喂食 11.5s）到期前，比它低的优先级不许投。
 *
 * 为什么这条必须是 first-class：旧实现把它藏在 `actionBusyUntil` 里，只有姿态引擎自己在
 * "决策前"看一眼——检查完再 await /state，回来时窗口可能已经打开，于是照样把点击回应顶掉。
 * 现在它和租约在同一个状态机里，request()/tick() 都会检查，抢不走。
 */
export function occupy(show0, { kind = 'user-touch', until = 0 } = {}, now = show0.now) {
  const show = clone(show0);
  show.now = Number(now) || 0;
  const effects = [];
  const u = Number(until) || 0;
  if (u > show.now) {
    show.blockedUntil = { kind, until: u };
  } else if (show.blockedUntil && show.blockedUntil.until <= show.now) {
    show.blockedUntil = null;
  }
  const b = show.blockedUntil;
  if (b && show.now < b.until && show.lease && priorityOf(show.lease.kind) > priorityOf(b.kind)) {
    effects.push({ type: 'yield', by: b.kind, until: b.until, kind: show.lease.kind, at: show.now });
    note(show, { op: 'yield', by: b.kind, kind: show.lease.kind });
    show.lease = null;
    show.mode = 'yielding';
  }
  return { show, effects };
}

/**
 * 外部占用：宠物本体在播「工作状态-*」/ 用户拖拽把画面抢走。
 * 工作状态期间我们**取消**租约（不是"让路一会儿再续投"——那会造成工作动画与姿态来回跳）。
 */
export function observe(show0, { working = false, clip = '' } = {}, now = show0.now) {
  const show = clone(show0);
  show.now = Number(now) || 0;
  const effects = [];
  if (working && show.lease && show.lease.kind !== 'work') {
    // 用户手势/喂食/站岗比工作状态高：它们不因为"在工作"被掐掉
    if (priorityOf(show.lease.kind) <= priorityOf('work')) return { show, effects };
    effects.push({ type: 'yield', by: 'work', clip, kind: show.lease.kind, at: show.now });
    note(show, { op: 'yield', by: 'work', clip, kind: show.lease.kind });
    show.lease = null;
    show.mode = 'yielding';
    return { show, effects };
  }
  if (!working && show.mode === 'yielding') {
    show.mode = 'idle';
    note(show, { op: 'resume', clip });
  }
  return { show, effects };
}

/**
 * 记录一次「我们投出去的这一段」的播放回执（/anim 返回的 playbackId）。
 * 回执是唯一能证明"渲染端真的接了这一段"的证据，也是事件校正的锚点。
 */
export function notePlayback(show0, { playbackId } = {}, now = show0.now) {
  const show = clone(show0);
  show.now = Number(now) || 0;
  const id = String(playbackId || '');
  if (!show.lease || !id) return { show, effects: [] };
  const clip = show.lease.clips[show.lease.idx] || { name: show.lease.clip, ms: 1 };
  show.lease.playbackId = id;
  show.lastPlayed = {
    playbackId: id,
    clip: clip.name,
    startedAt: show.lease.startedAt,
    baseMs: Math.max(1, Number(clip.ms) || 1),
  };
  note(show, { op: 'playback', id, clip: clip.name });
  return { show, effects: [] };
}

/**
 * 播放回执：这一段**真的演完了**。两件事：
 *   1) 校准：用「实际演了多久」更新 show.durations（EWMA，±25% 夹取），下一次排期就用真实时长；
 *   2) 推进：如果结束的正是当前这一段，立刻推下一段/收尾（不再等 tick 的时长兜底）。
 *      如果它已经被预测提前推走了（常见），就只校准、不推进——那说明我们估早了，下次会用新样本。
 */
export function onEnded(show0, { playbackId } = {}, now = show0.now) {
  const show = clone(show0);
  show.now = Number(now) || 0;
  const effects = [];
  const id = String(playbackId || '');
  const lp = show.lastPlayed;
  let actualMs = null;

  if (lp && id && lp.playbackId === id && Number.isFinite(lp.startedAt)) {
    actualMs = Math.max(0, show.now - lp.startedAt);
    const lo = lp.baseMs * 0.75;
    const hi = lp.baseMs * 1.25;
    const sample = Math.round(Math.max(lo, Math.min(hi, actualMs)));
    const prev = Number(show.durations[lp.clip]);
    show.durations[lp.clip] = Number.isFinite(prev) && prev > 0
      ? Math.round(prev * 0.7 + sample * 0.3)
      : sample;
    note(show, { op: 'calibrate', clip: lp.clip, actualMs, sample, learned: show.durations[lp.clip] });
  }

  const lease = show.lease;
  if (!lease || !id || lease.playbackId !== id) return { show, effects, actualMs };

  const last = lease.idx >= lease.clips.length - 1;
  const canPlay = show.now - show.lastPlayAt >= MIN_SWITCH_GAP_MS;
  if (!last) {
    effects.push(playEffect(show, lease, lease.idx + 1));
    note(show, { op: 'advance-by-ended', from: lease.clip, actualMs });
  } else if (lease.loop && canPlay) {
    effects.push(playEffect(show, lease, lease.loopFrom));
    note(show, { op: 'loop-by-ended', clip: lease.clip, actualMs });
  } else if (!lease.loop) {
    finish(show, effects, lease.endWith);
    note(show, { op: 'finish-by-ended', kind: lease.kind, actualMs });
  }
  return { show, effects, actualMs };
}

/**
 * 播放回执超时（该结束的片段迟迟没 ended）：记一次 stall，交给 tick 的时长兜底推进。
 * 这是"视频被冻结/被系统挂起"的唯一可靠信号，写进 /state 方便排障。
 */
export function onTimeout(show0, { playbackId } = {}, now = show0.now) {
  const show = clone(show0);
  show.now = Number(now) || 0;
  const id = String(playbackId || '');
  if (show.lease && id && show.lease.playbackId === id) {
    show.stalls = (show.stalls || 0) + 1;
    note(show, { op: 'stall', id, clip: show.lease.clip });
  }
  return { show, effects: [] };
}

/** 强制状态该不该存在（好饱/昏迷）。只记录事实，不投帧——投帧由 request 决定。 */
export function setForced(show0, code, now = show0.now) {  const show = clone(show0);
  show.now = Number(now) || 0;
  const next = code || null;
  if (show.forced !== next) note(show, { op: 'forced', from: show.forced, to: next });
  show.forced = next;
  return { show, effects: [] };
}

/**
 * 主动结束一段演出（mood 退出、用户拖走、外部接管）。
 * 只结束匹配的租约：`{ kind }` 或 `{ token }`，防止误杀别人的画面。
 */
export function stop(show0, { kind, token, reason = 'stop', thenIdle = false } = {}, now = show0.now) {
  const show = clone(show0);
  show.now = Number(now) || 0;
  const effects = [];
  const lease = show.lease;
  if (!lease) return { show, effects, stopped: false };
  if (kind && lease.kind !== kind) return { show, effects, stopped: false };
  if (token && lease.token !== token) return { show, effects, stopped: false };
  effects.push({ type: 'end', kind: lease.kind, token: lease.token, endWith: lease.endWith, at: show.now, reason, thenIdle: !!thenIdle });
  note(show, { op: 'stop', kind: lease.kind, token: lease.token, reason });
  show.lease = null;
  show.mode = 'idle';
  return { show, effects, stopped: true };
}

/** 给 /state.debug 的只读投影 */
export function snapshot(show) {
  return {
    mode: show.mode,
    forced: show.forced,
    lease: show.lease
      ? {
          kind: show.lease.kind,
          token: show.lease.token,
          clip: show.lease.clip,
          index: show.lease.idx,
          of: show.lease.clips.length,
          loop: show.lease.loop,
          startedAt: show.lease.startedAt,
          endsAt: show.lease.endsAt,
          interruptible: show.lease.interruptible,
          endWith: show.lease.endWith,
          playbackId: show.lease.playbackId || '',
        }
      : null,
    lastPlayAt: Number.isFinite(show.lastPlayAt) ? show.lastPlayAt : null,
    // 自校准结果 + 卡死计数：排障时一眼看出"这条时间线学得准不准"
    durations: { ...(show.durations || {}) },
    stalls: show.stalls || 0,
    lastPlayed: show.lastPlayed ? { ...show.lastPlayed } : null,
    log: show.log.slice(-10),
  };
}
