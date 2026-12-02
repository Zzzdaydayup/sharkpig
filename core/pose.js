/**
 * 姿态播放的纯规则（从 lib/pose.js 抽出来）
 *
 * 这里只放「该怎么判」：这段片子是不是我们的、让路等多久、循环什么时候重投、兜底 guard 该做什么。
 * 不读文件、不发 HTTP、不碰定时器——那些留在 lib/pose.js。
 *
 * 为什么值得单独抽：这块历史上出过最多"偶发"问题（进入段被 guard 抢、循环和片尾打架、
 * 让路预算算错导致来回跳）。把它们写成纯函数之后，这些时序可以在毫秒级单测里钉死。
 */

/** 已知片段时长（毫秒）：让路时按它算预算，别拿 10.6s 一刀切 */
export const DURATION_HINTS = {
  '吃什么-舔嘴回味-短': 2900,
  '进食-快吃': 8400,
  '进食-张嘴接食': 5000,
  '移动-赶路': 8300,
  '番茄钟-站岗': 10100,
};

/** 用户动作窗口之外，别人（宠物自己的随机动作/残留帧）最多占这么久，然后姿态抢回来。
 *  转盘、碎碎念这类客户端附带动作就属于这一类：它们不是用户点的动作，不该把躺姿顶掉。 */
export const FOREIGN_GRACE_MS = 700;

/** 一次用户动作最长按 10.6 秒算 */
export const YIELD_MAX_MS = 10_600;
export const YIELD_MARGIN_MS = 400;

/** 「工作状态-*」= 宠物本体在表达"正在干活"，属于环境状态而不是一次性动作 */
export const WORK_CLIP_PREFIX = '工作状态';

/** 片尾前这么多毫秒就把下一段投出去，避免片尾闪回待机。
 *  60ms 太紧：客户端收到 cue 后要重渲染 + 重载视频，实测会晚于片尾到达，
 *  那时片段已经结束、画面回到待机，下一次 cue 再把画面拨回去 —— 肉眼就是「躺一会儿、起来一会儿」。
 *  300ms 留足余量，仍在片尾之内，重启点不明显。 */
export const LEAD_MS = 300;
/** 投递失败后的重试间隔 */
export const RETRY_MS = 1000;
/** 到期判定的容差（定时器本身就有 ±几毫秒抖动） */
export const DUE_EPSILON_MS = 30;

export const isWorkClip = (clip) => typeof clip === 'string' && clip.startsWith(WORK_CLIP_PREFIX);

/** 按片段名猜时长；猜不到返回 null（调用方自己决定兜底） */
export function durationHint(clip) {
  if (!clip) return null;
  if (DURATION_HINTS[clip]) return DURATION_HINTS[clip];
  if (clip.startsWith('点击回应')) return 10_100;
  if (clip.startsWith('吃什么')) return 10_100;
  if (clip.startsWith('小动作') || clip.startsWith('工作状态')) return 10_100;
  return null;
}

/**
 * 这段片子是不是"我们的"（待机片段或强制状态片段）。
 * 未知（null / 空串）一律算别人的——否则用户动作会被抢。
 */
export function poseIsOursClip(clip, { idleClips, moodAnims } = {}) {
  if (!clip) return false;
  if (idleClips && typeof idleClips.has === 'function' && idleClips.has(clip)) return true;
  const table = moodAnims && typeof moodAnims === 'object' ? moodAnims : {};
  return Object.values(table).some((c) => c && (c.enter === clip || c.loop === clip || c.exit === clip));
}

/**
 * 让路预算：已知时长就用它；未知按上限算。结果不超过 10.6 秒。
 * `waited < yieldBudget(clip)` 才继续等，超了就该抢回来。
 */
export function yieldBudget(clip, { maxMs = YIELD_MAX_MS, marginMs = YIELD_MARGIN_MS } = {}) {
  const known = durationHint(clip);
  const base = known || maxMs - marginMs;
  return Math.min(base + marginMs, maxMs);
}

/**
 * 兜底 guard 该做什么（每秒一次）。
 *
 * 只处理“有姿态但没有定时器”的坏状态。注意进入段也会被它接上（entering → loop）——
 * 这是刻意的兜底：进入过程若卡在 await 里，只有它能救回来。代价是进入段可能被提前切到循环，
 * 所以 `poseLoopInner` 必须先过相位闸门。这条张力登记在 docs/ARCHITECTURE.md。
 */
export function guardAction({ code, timer, busy, phase } = {}) {
  if (!code || timer || busy) return 'none';
  if (phase === 'exiting') return 'stop';
  if (phase === 'entering' || phase === 'looping') return 'loop';
  return 'none';
}

/** 进入段投完之后，循环该在什么时刻投（进入片结束前 LEAD_MS） */
export function dueAfterEnter({ enterSentAt, enterMs, lead = LEAD_MS, floor = 200 } = {}) {
  return Number(enterSentAt) + Math.max(floor, Number(enterMs) - lead);
}

/** 循环投递成功后，下一次该在什么时刻投（循环片结束前 LEAD_MS） */
export function dueAfterLoop({ postedAt, loopMs, lead = LEAD_MS, floor = 300 } = {}) {
  return Number(postedAt) + Math.max(floor, Number(loopMs) - lead);
}

/** 到点了吗（留一点容差） */
export const isLoopDue = (dueAt, now, epsilon = DUE_EPSILON_MS) => Number(now) >= Number(dueAt) - epsilon;

/** 下一次巡检定时器：夹在 60~400ms，避免一次性睡太久错过片尾 */
export function nextLoopTimerMs({ dueAt, now, min = 60, max = 400 } = {}) {
  return Math.max(min, Math.min(max, Number(dueAt) - Number(now)));
}

// ---------------------------------------------------------------- 强制状态仲裁（sync 的决策部分）

/** 有动作在播时要等它演完，最少等这么久、留这么多余量 */
export const ACTION_MIN_WAIT_MS = 120;
export const ACTION_WAKE_MARGIN_MS = 80;
/** 持锁时每隔这么久续一次租（防止外部踢锁后没人续） */
export const LOCK_RENEW_MS = 10_000;

/** 用户动作（点宠物 / 菜单选动作）占用的窗口：点击回应片长约 10.1s，留一点余量。
 *  这段时间里姿态引擎必须完全让路——否则会把用户刚触发的动作顶掉。 */
export const USER_ACTION_MS = 11_000;

/** 只打开面板的菜单项（番茄钟 / 猪猪食堂 / 勿扰）不算「让宠物演动作」：
 *  它们只需要盖住宠物那一下点击回应，给 2.2s 就够。用 11s 会把小猪按在站姿上很久。 */
export const MENU_UI_MS = 2_200;

/**
 * sync 第一层：现在该干什么？
 *   wait   —— 有动作正在播，等它演完再来（带上要等多久）
 *   exit   —— 不在强制状态但有姿态没退，去退
 *   inspect—— 在强制状态，需要先读一次当前片段才能决定（读片段是 IO，留在调用方）
 *   none   —— 什么都不用做
 */
export function syncAction({ forced, anim = {}, now, actionUntil = 0 } = {}) {
  const t = Number(now);
  if (t < Number(actionUntil)) {
    return { action: 'wait', waitMs: Math.max(ACTION_MIN_WAIT_MS, Number(actionUntil) - t + ACTION_WAKE_MARGIN_MS) };
  }
  if (!forced) {
    const hasPose = !!anim.code && anim.phase !== 'exiting';
    return { action: hasPose ? 'exit' : 'none' };
  }
  return { action: 'inspect' };
}

/**
 * sync 第二层：强制状态下，按"当前宠物在播什么"决定。
 *   cancel-work —— 宠物本体在播「工作状态-*」：取消强制姿态（不投、不排定时器）
 *   enter       —— code 变了 / 已回到 idle / 正在退出：重新进
 *   renew-lock  —— 一切正常，只是锁租约到期了，续一下
 *   none        —— 由各自的定时器推进即可
 */
export function forcedAction({
  moodCode, anim = {}, currentClip, isWork = false, ours = false, working = false,
  hasLock = false, lockRenewAgeMs = 0, renewAfterMs = LOCK_RENEW_MS,
} = {}) {
  // 「正在工作」是状态，不是片段：工作动画播完的间隙里片段会回到待机，
  // 只看片段就会在这里重新进入强制姿态，随后又被工作动画顶掉 → 每 2 秒来回切。
  if (working) return { action: 'cancel-work', clip: currentClip || '' };
  if (isWork && !ours) return { action: 'cancel-work', clip: currentClip || '' };
  if (anim.code !== moodCode || anim.phase === 'idle' || anim.phase === 'exiting') return { action: 'enter' };
  if (hasLock && Number(lockRenewAgeMs) >= renewAfterMs) return { action: 'renew-lock' };
  return { action: 'none' };
}
