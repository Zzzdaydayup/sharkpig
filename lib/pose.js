/**
 * 姿态（强制状态动画）引擎 —— 判定规则 + 状态机
 *
 * 从 lib/index.js 抽出的第四块（先抽判定规则，2026-11-27 再把状态机搬进来）。
 *   · 纯判定住在 core/pose.js：片段时长、是不是我们的、让路预算、guard 判定、循环排期
 *   · 状态机：createPoseEngine —— enter → loop（每 loopMs 重投）→ exit → stop(待机)
 *
 * 为什么引擎需要这么多只读提供者：状态机的每一拍都要问 index 的运行时事实
 * （宠物端口 / 番茄钟相位 / 动作窗口 / 当前 mood 视图）。直接 import index.js 会循环依赖；
 * 复制一份状态又会出现"第二份真相"。所以这些事实一律以函数形式注入，引擎只读不写。
 * 唯一的双向状态是宠物锁（lockHandle / moodHoldLocked）——那已经收敛到 lib/pet.js，
 * 引擎通过 pet.setLockHandle() / pet.setHoldLocked() 访问，不 import 任何可变 let。
 *
 * 依赖方向：mood.js / save.js / pet.js(实例) ← pose.js ← index.js
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { MOOD_ANIM, MOOD_FORCED, MOOD_LABEL } from '../core/mood.js';
import {
  DURATION_HINTS, durationHint, poseIsOursClip, yieldBudget, guardAction, FOREIGN_GRACE_MS,
  dueAfterEnter, dueAfterLoop, isLoopDue, nextLoopTimerMs, isWorkClip, LEAD_MS,
  syncAction, forcedAction,
  RETRY_MS,
} from '../core/pose.js';

// 纯规则住在 core/pose.js（可单测）；这里只做转出，保持原有 import 路径可用
export { DURATION_HINTS, durationHint };
import { character } from './character.js';
import { DSH_HOME } from './save.js';

// 只读：从宠物配置取「默认闲置」片段名（animations.idle），作为“动作已结束”的判据。
// 这样不依赖秒数——宠物自己回到默认状态，我们才切回姿态。
let petIdleClips = null;
let petIdleAt = 0;
export function getIdleClipNames() {
  const nowT = Date.now();
  if (petIdleClips && nowT - petIdleAt < 60_000) return petIdleClips;
  petIdleAt = nowT;
  const set = new Set(['待机']);
  try {
    const cfgFile = join(DSH_HOME, 'dsh-pet', 'pet', character().name + '-config.jsonc');
  const raw = readFileSync(cfgFile, 'utf8');
    const cfg = JSON.parse(raw);
    const idle = cfg && cfg.animations && cfg.animations.idle;
    if (Array.isArray(idle)) for (const x of idle) if (typeof x === 'string') set.add(x);
  } catch { /* 读不到就用默认 */ }
  petIdleClips = set;
  return set;
}

// 判定逻辑在 core/pose.js：这里只把「待机片段集合」和「强制状态表」喂进去
// 我们自己刚投过的片段（进食/回味/赶路…）：短时间内算「我们的」，
// 否则姿态循环会把它们当成"别人的动作"，白等一个让路预算（最多 10.6 秒），
// 用户看到的就是「吃完 / 走完就呆站着」。
const ourClips = new Map();   // name -> 过期时刻

export function noteOurClip(name, ms) {
  if (!name) return;
  ourClips.set(String(name), Date.now() + Math.max(0, Number(ms) || 0));
  if (ourClips.size > 24) {
    const now = Date.now();
    for (const [k, until] of ourClips) if (until <= now) ourClips.delete(k);
  }
}

export function poseIsOurs(clip) {
  if (clip && (ourClips.get(String(clip)) || 0) > Date.now()) return true;
  return poseIsOursClip(clip, { idleClips: getIdleClipNames(), moodAnims: MOOD_ANIM });
}

const moodCfg = (code) => MOOD_ANIM[code] || null;   // 被重写误删，补回

/**
 * 姿态状态机 + 强制状态动画仲裁（原 lib/index.js 的 P2 段）。
 *
 * @param {{
 *   pet: ReturnType<import('./pet.js').createPetBridge>,
 *   life: import('./lifecycle.js').Lifecycle,
 *   log?: (m: string) => void,
 *   now?: () => number,
 *   onSnapshot?: (snap: object) => void,
 *   port: () => number,
 *   pomodoroPhase: () => string,
 *   actionBusyUntil: () => number,
 *   moodStateView: () => object,
 * }} opts
 */
export function createPoseEngine({
  pet, life, log, now, onSnapshot,
  port, pomodoroPhase, actionBusyUntil, moodStateView,
}) {
  const clock = typeof now === 'function' ? now : () => Date.now();
  const portNow = typeof port === 'function' ? port : () => 0;
  const pomoPhase = typeof pomodoroPhase === 'function' ? pomodoroPhase : () => '';
  const actionUntil = typeof actionBusyUntil === 'function' ? actionBusyUntil : () => 0;
  const moodView = typeof moodStateView === 'function' ? moodStateView : () => null;
  const notify = typeof onSnapshot === 'function' ? onSnapshot : null;
  const poseAlive = () => (life && typeof life.isActive === 'function' ? life.isActive() : true);

  // ---------------------------------------------------------------- 强制状态（moodAnim）
  const moodAnim = { phase: 'idle', code: null, since: 0, enters: 0, loops: 0, lastClip: null, lastAt: 0, error: null, deferred: null };
  let moodTimer = null;
  let moodSeq = 0;
  /** 清掉当前这一拍的姿态定时器（幂等）。dispose 与大状态切换共用。 */
  function clearMoodTimer() {
    if (moodTimer) {
      clearTimeout(moodTimer);
      moodTimer = null;
    }
  }

  // ---------------------------------------------------------------- 极简姿态引擎
  //   规则只有三条：
  //     1) 想显示某个姿态 → 投它的「进入」片，enterMs 后转「循环」，每 loopMs 重投一次
  //     2) 姿态要结束时 → 投「退出」片，exitMs 后投「待机」，回到 idle
  //     3) 不用锁、不用 deferred/waitIdle/actionBusy、不用看门狗定时器
  //   抗干扰靠重投：别人插进来的动作最多显示 loopMs，然后被我们盖回来。
  const pose = { code: null, phase: 'idle', since: 0, timer: null, stage: '', gen: 0, skipped: 0, foreignClip: '', phaseAt: 0, clipAt: 0, clip: '', blocked: null, busy: false, droppedTimers: 0, foreignSince: 0, loopDueAt: 0, loopPostedAt: 0, pb: '', endedAt: 0 };

  /** 排一个"带代际、带阶段"的定时器：过期或阶段不符就丢弃（BUG-49） */
  function poseTimer(ms, stage, fn) {
    poseClear();
    const gen = pose.gen;
    pose.stage = stage;
    pose.timer = setTimeout(() => {
      pose.timer = null;
      if (gen !== pose.gen || !poseAlive()) return;
      if (pose.phase !== stage) { pose.droppedTimers = (pose.droppedTimers || 0) + 1; return; }
      fn();
    }, ms);
    try { pose.timer.unref?.(); } catch { /* ignore */ }
  }

  const moodLogRing = [];
  function moodLogPush(action, clip) {
    moodLogRing.push({ at: clock(), action, clip: clip || '', phase: pose.phase, code: pose.code });
    if (moodLogRing.length > 20) moodLogRing.shift();
  }

  function poseClear() {
    if (pose.timer) { clearTimeout(pose.timer); pose.timer = null; }
    pose.stage = '';
  }

  let lastPoseFail = null;   // 最近一次姿态投递失败（排障用）

  /** 投一个姿态片段：带锁投，锁失效时降级为无锁再试一次（BUG-48） */
  async function posePost(name, gate) {
    const okNow = () => (!gate || gate()) && poseAlive();
    if (!name || !portNow() || !okNow()) return null;
    let r = await pet.fetch(portNow(), '/anim', { body: { url: pet.animUrl(portNow(), name) }, lock: true });
    if (r && r.ok === false && r.reason === 'lock-lost') {
      if (!okNow()) return null;                      // 重试前再验一次：退出/换段就别再投
      pet.setLockHandle(null);
      r = await pet.fetch(portNow(), '/anim', { body: { url: pet.animUrl(portNow(), name) } });
    }
    if (!okNow()) return null;                        // 回写前再验一次，避免"idle + clip=循环"
    if (r === null || r === undefined) {
      pose.blocked = null;
      lastPoseFail = { name, reason: 'no-response', at: clock() };
      moodLogPush('fail', name);
      return null;
    }
    const reason = r && r.ok === false ? String(r.reason || '') : '';
    moodLogPush(reason ? (reason === 'lock-required' ? 'yield' : 'fail') : 'play', name);
    if (reason === 'lock-required') {
      // 别人（番茄钟站岗/喂食）正持有宠物锁：这是正常让路，不算失败
      pose.blocked = { by: 'lock', since: pose.blocked && pose.blocked.since ? pose.blocked.since : clock() };
      lastPoseFail = null;
    } else if (reason) {
      pose.blocked = null;
      lastPoseFail = { name, reason, at: clock() };
    } else {
      pose.blocked = null;
      lastPoseFail = null;
    }
    if (r && r.ok !== false) {
      pose.clip = name;
      pose.clipAt = clock();
      moodAnim.lastClip = name;
      moodAnim.lastAt = clock();
      if (r.playbackId) pose.pb = String(r.playbackId);
    }
    return r;
  }

  async function posePetLocked() {
    // 站岗（番茄钟）优先：它在专注/休息期间持有宠物锁，姿态一律让路。
    // 注意锁句柄是桥接层共享的（站岗拿的也是它），所以不能用它判断"是不是别人的锁"。
    try {
      const phase = pomoPhase();
      if (phase && phase !== 'idle') return true;      // 专注/暂停/休息：站岗在跑
    } catch { /* ignore */ }
    try {
      const j = await pet.fetch(portNow(), '/state', { method: 'GET' });
      const pid = (await pet.discover(portNow())) || 'sharkpig1';
      const leaf = j && j.pets && j.pets[pid];
      return !!(leaf && leaf.lock && leaf.lock.data && leaf.lock.data.locked);
    } catch { return false; }
  }

  /**
   * 一次 /state 同时拿两件事：宠物当前在播什么、它是不是处于「工作状态」。
   *
   * 为什么要把工作状态单独读出来：工作动画是**一阵一阵**的，播完会回到待机；
   * 只看"当前片段是不是工作片段"，就会在工作动画的间隙里重新进入强制姿态，
   * 随后又被下一段工作动画顶掉 —— 肉眼就是「躺 2 秒、起来 2 秒」无限循环。
   * 「在工作」是状态，必须参与仲裁。
   */
  async function posePetSnapshot() {
    if (!portNow()) return { clip: null, working: false };
    try {
      const j = await pet.fetch(portNow(), '/state', { method: 'GET' });
      const pid = (await pet.discover(portNow())) || 'sharkpig1';
      const leaf = j && j.pets && j.pets[pid];
      const d = (leaf && leaf.anim && leaf.anim.data) || {};
      const name = d.url ? decodeURIComponent(String(d.url)).split('/').pop().replace(/\.webm.*/, '') : String(d.name || '');
      const working = String(j?.sections?.workStatus?.data?.state || '') === 'working';
      return { clip: name || null, working, keys: Object.keys(j?.sections || {}) };   // 查不到片段就返回 null（未知），不要谎报「是我们的」
    } catch { return { clip: null, working: false }; }
  }

  async function poseEnter(code) {
    const cfg = moodCfg(code);
    if (!cfg || !poseAlive()) return;
    const gen = ++pose.gen;
    pose.code = code;
    pose.phase = 'entering'; pose.phaseAt = clock();
    pose.skipped = 0;   // 新姿态重新计让路（BUG-54）
    pose.foreignClip = '';
    pose.since = clock();
    moodAnim.code = code;
    moodAnim.phase = 'entering';
    moodAnim.since = pose.since;
    moodAnim.enters++;
    // 用户/别的插件正在演动作时，先别切：按「该片段的已知时长」等它演完（未知则最多 12 秒）
    const first = await posePetSnapshot();
    if (gen !== pose.gen || !poseAlive()) return;
    if (first.working) { cancelForWork(first.clip); return; }   // 正在干活：绝不躺下
    const clipFirst = first.clip;
    if (!poseIsOurs(clipFirst)) {
      const budget = durationHint(clipFirst) || 12_000;
      const waitUntil = clock() + budget + 400;
      while (clock() < waitUntil) {
        await new Promise((r) => setTimeout(r, 500));
        if (gen !== pose.gen || !poseAlive()) return;
        const c2 = (await posePetSnapshot()).clip;
        if (poseIsOurs(c2)) break;
      }
    }
    for (let w = 0; w < 30; w++) {
      if (!(await posePetLocked())) break;
      pose.blocked = { by: 'lock', since: (pose.blocked && pose.blocked.since) || clock() };
      await new Promise((r) => setTimeout(r, 800));
      if (gen !== pose.gen || !poseAlive()) return;
    }
    if (await posePetLocked()) {
      // 还是被占着：不投、不抢，交给 poseGuard 在解锁后重发
      pose.blocked = { by: 'lock', since: (pose.blocked && pose.blocked.since) || clock() };
      pose.phase = 'idle';
      pose.code = null;
      moodAnim.phase = 'idle';
      moodAnim.code = null;
      return;
    }
    pose.blocked = null;
    const enterSentAt = clock();
    await posePost(cfg.enter, () => pose.gen === gen && pose.phase === 'entering');
    if (gen !== pose.gen || !poseAlive()) return;       // await 期间被切换/停止
    // 刚接手：清掉进入前的让路记账，否则上一段残留的 foreignSince 会吃掉第一轮循环的等待预算
    pose.foreignClip = '';
    pose.foreignSince = 0;
    pose.skipped = 0;
    // 本段的循环到期时刻：进入片结束前 60ms 就投循环（避免片尾闪回随机待机）
    pose.loopDueAt = dueAfterEnter({ enterSentAt, enterMs: cfg.enterMs });
    pose.loopPostedAt = 0;
    // 同样提前 LEAD_MS 投循环：60ms 会让「进入段播完 → 回到待机 → 再被接上」露出空档
    poseTimer(Math.max(200, cfg.enterMs - LEAD_MS), 'entering', () => { void poseLoop(); });
  }

  async function poseLoop() {
    if (pose.busy) { pose.droppedTimers = (pose.droppedTimers || 0) + 1; return; }
    pose.busy = true;
    try { await poseLoopInner(); } finally { pose.busy = false; }
  }

  async function poseLoopInner() {
    const cfg = moodCfg(pose.code);
    if (!cfg || !poseAlive()) return;
    if (pose.phase === 'idle' || pose.phase === 'exiting') return;
    const gen = pose.gen;
    if (await posePetLocked()) {
      // 站岗/喂食正持锁：让路到底，不要强投（N17）
      pose.blocked = { by: 'lock', since: (pose.blocked && pose.blocked.since) || clock() };
      if (gen !== pose.gen || !poseAlive()) return;
      poseTimer(cfg.loopMs, pose.phase, () => { void poseLoop(); });
      return;
    }
    pose.blocked = null;
    // 用户刚点过/刚选了菜单动作：这一小段时间内绝不投帧，否则会把用户触发的动作顶掉
    if (clock() < actionUntil()) {
      poseTimer(400, pose.phase, () => { void poseLoop(); });
      return;
    }
    const snap = await posePetSnapshot();
    if (gen !== pose.gen || pose.phase === 'exiting' || pose.phase === 'idle') return;   // BUG-50
    if (snap.working) { cancelForWork(snap.clip); return; }   // 正在干活：取消姿态，把画面让给工作动画
    const clip = snap.clip;
    // 别人在演动作：按「时间预算」让路（用户动作片最长约 10s，留 0.6s 余量）
    // 宠物端把 anim.data 写回有延迟：刚投完 1.2 秒内读到的"旧片段"不算外来打断
    const justPosted = pose.clipAt && clock() - pose.clipAt < 1200;
    if (!poseIsOurs(clip) && !justPosted) {
      if (clip && pose.foreignClip !== clip) { pose.foreignClip = clip; pose.foreignSince = clock(); pose.skipped = 0; }
      if (!pose.foreignSince) pose.foreignSince = clock();
      // 和站岗让路保持同一套可观测语义：blocked 标明"被谁挡住"
      pose.blocked = { by: 'user', clip: pose.foreignClip, since: pose.foreignSince };
      // 「工作状态-*」= 宠物本体在表达"正在干活"。这是环境状态，不是一次性动作。
      // 用户的要求（2026-11-27）：**工作状态期间直接取消强制姿态**，让宠物安安静静播它的
      // 工作动画；等它回到待机、或下一轮 tick 发现不在工作时，再由 sync 重新进入。
      // 早先按普通动作给 10.6s 预算的做法是错的：超时后引擎会强制续投一次，
      // 肉眼就是「工作状态 / 昏迷」来回跳变；而且"让一半"的状态很难解释。
      // 注意：这里**不能**调 poseStop()——那会投一帧「待机」去跟宠物本体抢画面。
      if (isWorkClip(pose.foreignClip)) {
        cancelForWork(pose.foreignClip);
        return;
      }
      const waited = clock() - (pose.foreignSince || clock());
      pose.skipped = (pose.skipped || 0) + 1;
      // 走到这里说明「用户动作窗口」已经过期：剩下的外来片段最多给 FOREIGN_GRACE_MS 宽限，
      // 然后抢回画面。否则宠物自己的随机动作（转盘/碎碎念会带出来）会把躺姿顶掉很久。
      if (waited < FOREIGN_GRACE_MS) {
        poseTimer(300, pose.phase, () => { void poseLoop(); });
        return;
      }
      pose.skipped = 0;
      pose.foreignClip = '';
      pose.foreignSince = 0;
      // 宽限用完了就立刻抢回：把下一拍提前到现在。否则要等 loopDueAt（最多 3.6 秒），
      // 用户看到的就是「小猪还在做那个动作」。
      pose.loopDueAt = 0;
    }
    pose.foreignClip = '';
    pose.foreignSince = 0;
    pose.skipped = 0;
    if (pose.phase !== 'looping') pose.phaseAt = clock();
    pose.phase = 'looping';
    moodAnim.phase = 'looping';
    // 两件事分开：
    //   · 巡检（500ms 一次 /state）：用户点了猪，0.5 秒内就能发现并让路
    //   · 重投：只在「距上次投递 ≥ loopMs」时发生，且用精确剩余时间排期（误差 ±60ms）
    const nowT = clock();
    if (!pose.loopDueAt) pose.loopDueAt = nowT;          // 兜底：没设过就立刻投一次
    // 两条触发线：真实片尾信号（endedAt）优先，其次按时长估算的到期时刻
    // 防抖：一次投递后至少过 40% 片长才允许被 ended 信号触发（避免"立即 ended"打成疯转）
    const endedOk = pose.endedAt && nowT - (pose.loopPostedAt || 0) > Math.min(1500, cfg.loopMs * 0.4);
    // ended 信号实测比定时器更抖（3309-3921 vs 3902-4058）：只作诊断字段，不作触发条件
    const dueByEnded = false;
    if (dueByEnded || isLoopDue(pose.loopDueAt, nowT)) {
      const t0 = clock();
      moodAnim.loops++;
      const r = await posePost(cfg.loop, () => pose.gen === gen && pose.phase === 'looping');
      if (gen !== pose.gen || !poseAlive() || pose.phase !== 'looping') return;
      if (r && r.ok !== false) {
        pose.loopPostedAt = t0;
        pose.endedAt = 0;
        pose.loopDueAt = dueAfterLoop({ postedAt: t0, loopMs: cfg.loopMs });   // 片长前 60ms 投下一轮
      } else {
        pose.loopDueAt = clock() + RETRY_MS;                  // 失败 1 秒后重试，不白等一个 loopMs
      }
    }
    poseTimer(nextLoopTimerMs({ dueAt: pose.loopDueAt, now: clock() }), 'looping', () => { void poseLoop(); });
  }

  async function poseExit() {
    if (!poseAlive()) return;
    pose.gen++;
    const cfg = moodCfg(pose.code);
    if (!cfg) { await poseStop(); return; }
    poseClear();
    pose.blocked = null;
    if (pose.phase !== 'exiting') pose.phaseAt = clock();
    pose.phase = 'exiting'; pose.phaseAt = clock();
    moodAnim.phase = 'exiting';
    await posePost(cfg.exit, () => pose.phase === 'exiting');
    if (!poseAlive() || pose.phase !== 'exiting') return;
    poseTimer(Math.max(120, cfg.exitMs - 40), 'exiting', () => { void poseStop(); });
  }

  async function poseStop() {
    pose.gen++;
    poseClear();
    const hadPose = !!pose.code;
    pose.code = null;
    pose.phase = 'idle'; pose.phaseAt = clock();
    pose.skipped = 0;
    moodAnim.phase = 'idle';
    moodAnim.code = null;
    moodAnim.deferred = null;
    pet.setHoldLocked(false);
    if (hadPose && portNow() && poseAlive()) await posePost('待机');
    // 姿态引擎从不持锁，所以也绝不释放（锁句柄可能是站岗/喂食的）——BUG-62
    pose.blocked = null;
    pose.foreignClip = '';
    pose.foreignSince = 0;
    pose.loopDueAt = 0;
    pose.loopPostedAt = 0;
    pose.droppedTimers = 0;
  }

  // 兜底：任何原因导致"有姿态但没有定时器"，1 秒后自己接上（BUG-49 的最坏形态）
  const poseGuard = setInterval(() => {
    if (!poseAlive()) return;
    const act = guardAction(pose);   // 判定在 core/pose.js
    if (act === 'stop') void poseStop();
    else if (act === 'loop') void poseLoop();
  }, 1000);
  try { poseGuard.unref?.(); } catch { /* ignore */ }

  // ---------------------------------------------------------------- 工作状态让位（取消，而不是"让路"）
  /**
   * 「工作状态-*」是宠物本体在表达"正在干活"的环境状态（忙碌/思考/等待轮换，可能持续几分钟）。
   * 用户在 2026-11-27 明确要求：**工作状态期间取消强制姿态**，让它安心播工作动画。
   *
   * 为什么不是"让路一会儿再续投"：早先给这一类 10.6s 预算，超时后强制续投一次，
   * 结果就是「工作状态 / 昏迷」来回跳。取消（清空内部状态、不投任何帧）才是干净的语义：
   *   · 不投「待机」（会跟宠物本体抢画面）
   *   · 不排定时器（由 index 的 1 秒 tick 调 sync 重新评估）
   *   · 工作结束后，sync 看到 code 为空会自然重新进入
   */

  function cancelForWork(clip) {
    pose.gen++;
    poseClear();
    pose.code = null;
    pose.phase = 'idle';
    pose.phaseAt = clock();
    pose.skipped = 0;
    moodAnim.phase = 'idle';
    moodAnim.code = null;
    moodAnim.deferred = null;
    pet.setHoldLocked(false);              // 姿态不再占位，别挡住别人的锁
    pose.blocked = { by: 'work', clip, since: clock() };
  }

  // ---------------------------------------------------------------- 强制状态仲裁
  let moodWakeTimer = null;

  /**
   * 每 tick 调一次：幂等。
   * 同一个 mood.code 反复 tick 不会重复进入；只有 code 变化（或动画已结束）才重播进入段。
   */
  async function sync(mood) {
    if (!mood) mood = moodView();
    // 兜底：外部传进来的对象可能只有 code（没有 forced），这里补齐
    if (mood && mood.forced === undefined) {
      mood = { ...mood, forced: !!MOOD_FORCED[mood.code], label: MOOD_LABEL[mood.code] || '正常' };
    }
    if (!portNow() || !mood) return;

    // 第一层：要不要等、要不要退、还是得先读一次片段（判定在 core/pose.js 的 syncAction）
    const step = syncAction({ forced: !!mood.forced, anim: moodAnim, now: clock(), actionUntil: actionUntil() });
    if (step.action === 'wait') {
      // 注意：这里绝不能 clearMoodTimer()，否则会把退出段/进入段的收尾定时器一起清掉，状态机卡死
      if (!moodWakeTimer) {
        moodWakeTimer = setTimeout(() => {
          moodWakeTimer = null;
          void sync(moodView());
        }, step.waitMs);
      }
      return;
    }
    if (step.action === 'exit') { await poseExit(); return; }
    if (step.action !== 'inspect') return;

    // 第二层：强制状态要按"宠物现在在播什么 + 它是不是在工作"决定，所以先读一次 /state（IO 留在这里）
    const snap = await posePetSnapshot();
    const curClip = snap.clip;
    // 诊断：把这一次仲裁读到的内容留档（排查「工作状态下仍被重新进入」用）
    moodAnim.lastSnap = { clip: curClip, working: snap.working, keys: snap.keys, at: clock() };
    const act = forcedAction({
      moodCode: mood.code,
      anim: moodAnim,
      currentClip: curClip,
      isWork: isWorkClip(curClip),
      ours: poseIsOurs(curClip),
      working: snap.working,
      hasLock: !!pet.getLockHandle(),
      lockRenewAgeMs: clock() - pet.getLastLockRenew(),
    });
    if (act.action === 'cancel-work') {
      // 工作状态优先：不投、不排定时器；工作一结束，下一次 tick 会重新评估
      if (pose.code || moodAnim.code) cancelForWork(act.clip);
      else pose.blocked = { by: 'work', clip: act.clip, since: (pose.blocked && pose.blocked.by === 'work' && pose.blocked.since) || clock() };
      return;
    }
    if (act.action === 'enter') { await poseEnter(mood.code); return; }
    if (act.action === 'renew-lock') {
      // entering/looping 由自己的定时器推进；这里只补一次续租，防止外部踢锁后没人续
      pet.setLastLockRenew(clock());
      await pet.lock(portNow());
    }
  }

  /** /state.debug.moodAnim 里由引擎拥有的字段（index 负责再拼上 watch/counts/…）。 */
  /**
   * 外部动作（吃东西/走路）结束后，把画面立刻还给姿态引擎。
   *
   * 为什么需要它：别的流程收尾时习惯性投一段「待机」，那会把刚补上的姿态帧盖掉；
   * 而姿态自己的下一拍要等 loopDueAt（最多 3.6 秒），中间就是「呆站着」。
   * 这里清掉让路记账并立即补一帧，画面就不会停在待机。
   */
  function reassert() {
    if (!poseAlive()) return;
    pose.foreignSince = 0;
    pose.foreignClip = '';
    pose.blocked = null;
    const mood = moodView();
    if (!mood || !mood.forced) return;          // 不是强制状态：待机就是对的，别抢
    if (!pose.code || pose.phase === 'idle') { void poseEnter(mood.code); return; }
    if (pose.phase === 'exiting') return;
    pose.loopDueAt = 0;
    void poseLoop();
  }

  function snapshot() {
    const snap = {
      phase: moodAnim.phase,
      code: moodAnim.code,
      since: moodAnim.since,
      enters: moodAnim.enters,
      loops: moodAnim.loops,
      lastClip: moodAnim.lastClip,
      lastAt: moodAnim.lastAt,
      error: moodAnim.error,
      deferred: moodAnim.deferred ? { clip: moodAnim.deferred.clip, idleStreak: moodAnim.deferred.idleStreak || 0 } : null,
      lastForeignAt: moodAnim.lastForeignAt || 0,
      pose: { code: pose.code, phase: pose.phase, phaseAt: pose.phaseAt, clip: pose.clip, clipAt: pose.clipAt, timerActive: !!pose.timer, skipped: pose.skipped, blocked: pose.blocked, busy: !!pose.busy, foreignSince: pose.foreignSince, foreignClip: pose.foreignClip, loopDueAt: pose.loopDueAt, loopPostedAt: pose.loopPostedAt, pb: pose.pb, endedAt: pose.endedAt, droppedTimers: pose.droppedTimers || 0 },
      lastPoseFail,
      lastSnap: moodAnim.lastSnap || null,
      log: moodLogRing.slice(-20),
    };
    if (notify) { try { notify(snap); } catch { /* 诊断回调不许影响状态机 */ } }
    return snap;
  }

  /**
   * /mood/resync：拖拽这类宠物自身交互会绕过我们的锁、把姿态顶掉；前端在拖拽结束时打这个，
   * 立刻把强制状态姿态重新按上去（最多 1 帧的视觉延迟）。
   */
  async function resync() {
    if (pet.isHoldLocked() && moodAnim.code && portNow()) {
      // 只在"确实在循环/空闲"时补姿态：进入/退出阶段一律不动，否则会把 exiting 拉回 looping（白盒 BUG-04）
      if (moodAnim.phase !== 'looping' && moodAnim.phase !== 'idle') return { skipped: true, phase: moodAnim.phase };
      pet.setLockHandle(null);                       // 拖拽可能把锁踢了，先让 pet.lock 重建
      const cfg = moodCfg(moodAnim.code);
      if (cfg) {
        moodAnim.phase = 'looping';
        moodAnim.since = clock();
        await pet.lock(portNow());
        await pet.moodAnim(portNow(), cfg.loop);
      }
    }
    return { skipped: false };
  }

  /** 卸载清理：只清定时器，绝不走 poseStop（那会往宠物投「待机」）。 */
  function dispose() {
    moodSeq++;
    clearMoodTimer();
    poseClear();
    try { clearInterval(poseGuard); } catch { /* ignore */ }
    if (moodWakeTimer) { clearTimeout(moodWakeTimer); moodWakeTimer = null; }
  }

  return {
    enter: poseEnter,
    loop: poseLoop,
    exit: poseExit,
    stop: poseStop,
    clear: poseClear,
    post: posePost,
    guard: poseGuard,
    snapshot,
    moodAnim,
    resync,
    sync,
    reassert,
    noteOurClip,
    dispose,
    isPosing: () => pose.code !== null,
  };
}
