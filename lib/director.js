/**
 * 演出编排器的适配层（唯一 effectful 的一层）。
 *
 * 规则（见 docs/DIRECTOR.md）：
 *   · 只有这里能拿/放宠物锁、能发 /anim；业务层只调用 request()/stop()/setForced()；
 *   · 决策全在 core/director.js（纯状态机），这里只做三件事：执行效果、喂事实、报状态；
 *   · 一个 tick 定时器 + 一个观察定时器，不再有第三处 setTimeout 投帧。
 *
 * 为什么锁要在这里而不是业务层：现在 lockHandle 是共享的（站岗/喂食/姿态都能拿），
 * 谁都在"借"别人的锁，于是出现"喂食失败把站岗的锁释放掉"这类事故。收敛成单一 owner 之后，
 * 锁的语义才可能被测试断言（dispose 后必须 locked=false）。
 *
 * R2/T20：`muted()` 为真时这个适配层彻底闭嘴——不抢锁、不投片、不观察、不续租。
 * 运行时（lib/runtime.js）是新的唯一写者；旧导演只在它关闭时上岗。
 * 唯一例外是 `stop({ all: true })`：开关切换必须能把已经拿到的锁放掉，不能留孤儿锁。
 */

import {
  createShow, request as coreRequest, tick as coreTick, observe as coreObserve,
  setForced as coreSetForced, stop as coreStop, snapshot as coreSnapshot,
  notePlayback as coreNotePlayback, onEnded as coreOnEnded, onTimeout as coreOnTimeout,
  LEAD_MS, MIN_SWITCH_GAP_MS, priorityOf,
} from '../core/director.js';
import { readPetScreen } from './pet-screen.js';

/** 给 /anim 的片段 URL 带缓存破除号（换素材时 +1） */
export const directorClipUrl = (pet, port, clip) => pet.animUrl(port, clip);
export { readPetScreen } from './pet-screen.js';

/**
 * @param {{
 *   pet: ReturnType<import('./pet.js').createPetBridge>,
 *   life: import('./lifecycle.js').Lifecycle,
 *   log?: (m: string) => void,
 *   now?: () => number,
 *   port: () => number,
 *   onSnapshot?: (snap: object) => void,
 *   tickMs?: number,
 *   observeMs?: number,
 *   muted?: () => boolean,
 *   setIntervalFn?: typeof setInterval,
 *   clearIntervalFn?: typeof clearInterval,
 * }} opts
 */
export function createDirector({
  pet, life, log, now, port, onSnapshot, onEffect,
  tickMs = 200, observeMs = 1000, muted = () => false,
  setIntervalFn = setInterval, clearIntervalFn = clearInterval,
}) {
  const clock = typeof now === 'function' ? now : () => Date.now();
  const portNow = typeof port === 'function' ? port : () => 0;
  const warn = typeof log === 'function' ? log : (m) => console.log('[director] ' + String(m));
  const notify = typeof onSnapshot === 'function' ? onSnapshot : null;
  const alive = () => (life && typeof life.isActive === 'function' ? life.isActive() : true);
  /** 静音门：默认永不静音；运行时开启时由宿主注入 `() => runtime.enabled` */
  const isMuted = typeof muted === 'function' ? muted : () => false;


  let show = createShow({ now: clock() });
  let started = false;
  let tickTimer = null;
  let observeLoopRunning = false;
  let disposed = false;

  /** 效果串行执行：同一时刻只允许一个 /anim 在飞，避免两次投递互相覆盖 */
  let chain = Promise.resolve();
  const queue = (fn) => { chain = chain.then(fn).catch((e) => warn('effect 失败：' + String((e && e.message) || e))); return chain; };

  // ---------------------------------------------------------------- 事实：宠物端屏幕现状
  let screen = { clip: null, working: false, at: 0 };
  let blocked = null;      // { by:'lock'|'work', since, clip }
  let lastRetryAt = 0;
  let lastPostAt = 0;
  let lastRenewAt = 0;
  let playbackApi = true;   // 宿主支不支持 /playback 回执；不支持就退回纯时长
  let lastRestoreAt = 0;
  const effectListeners = new Set(typeof onEffect === 'function' ? [onEffect] : []);
  let ownedHandle = null;   // 这把锁是我们拿的；别人（站岗）接手后我们就不能替他放

  async function fetchScreen() {
    const p = portNow();
    if (!p || !alive() || isMuted()) return null;   // 静音：连观察的读都不发
    const j = await pet.fetch(p, '/state', { method: 'GET' });
    if (!j || isMuted()) return null;
    applyStatePayload(j);
    return screen;
  }

  /** 把一份 /state 负载折算成"屏幕上是什么 + 要不要让位"（两条观察路径共用） */
  function applyStatePayload(j) {
    if (isMuted()) return screen;   // 静音时观察只读不写：不产生让位效果
    const pid = (typeof pet.getPetId === 'function' ? pet.getPetId() : '') || 'sharkpig1';
    const s = readPetScreen(j, pid);
    // ── 工作状态：只让位给**看得见的工作动画**，不让位给一个会撒谎的 flag ─────────
    // `workStatus=working` 可能是幽灵（某个会话死在中途，flag 永远停在 working）。
    // 2026-12-03 就因此把猪冻在默认态：屏幕上明明是「待机」，编排器却一直让位。
    // 契约：让位的依据 = 屏幕上真正在播 `工作状态-*`；flag 只作为诊断字段保留。
    //   真实工作 → dsh-pet 会播工作动画 → workOnScreen=true → 让位（行为与以前一致）；
    //   幽灵     → 屏幕上没有工作动画 → 不让位 → 宠物照常演出（并且可观测）。
    const workOnScreen = !!(s.clip && s.clip.startsWith('工作状态'));
    const workGhost = !!s.working && !workOnScreen;
    // 注意：screen.working 必须是**有效**工作态（=屏幕上有工作动画）。
    // 上游（mood-show / request）读的就是这个字段；保留原始 flag 到 workFlag 供排障。
    screen = { ...s, working: workOnScreen, workFlag: !!s.working, at: clock(), workOnScreen, workGhost };
    const r = coreObserve(show, { working: workOnScreen, clip: s.clip }, clock());
    show = r.show;
    // 工作让路的可观测性：mood-show 的 pose.blocked 只反映 lock/anim；这里补上 by:'work'，
    // 让"被工作顶掉"和"自己演完/被别的用例结束"可区分（run.ps1 的 114 条里有一条依赖它）。
    if (workOnScreen && show.mode === 'yielding') {
      blocked = {
        by: 'work',
        since: blocked && blocked.by === 'work' ? blocked.since : clock(),
        clip: s.clip || '',
      };
    } else if (blocked && blocked.by === 'work' && !workOnScreen) {
      blocked = null;
    }
    runEffects(r.effects);
    if (r.effects.length) notify?.(coreSnapshot(show));
    return screen;
  }

  // ---------------------------------------------------------------- 事件驱动的观察
  // dsh-pet 的 /state 是长轮询：/state?since=<counter>&timeout=<ms> 在任意叶子变化或超时后返回。
  // 用它替掉 1s 轮询，工作状态/拖拽抢画面从"最多晚 1 秒"变成"立刻"。
  let observeSince = 0;
  let observeFallback = false;
  const observeTimeoutMs = 5000;

  /**
   * 观察一拍：长轮询一次并让位。返回 true 表示走的是长轮询、false 表示退回了轮询模式。
   * 单独抽出来是为了能在测试里不启定时器直接驱动。
   */
  async function pumpObserve() {
    const p = portNow();
    if (!p || disposed || !alive() || isMuted()) return false;
    if (observeFallback) { await fetchScreen(); return false; }
    const j = await pet.fetch(p, '/state?since=' + observeSince + '&timeout=' + observeTimeoutMs, {
      method: 'GET', timeoutMs: observeTimeoutMs + 3000,
    });
    if (disposed || !alive() || isMuted()) return false;
    if (!j || typeof j.counter !== 'number') {
      observeFallback = true;
      warn('宿主不支持 /state 长轮询，退回每秒轮询');
      return false;
    }
    observeSince = j.counter;
    applyStatePayload(j);
    return true;
  }

  async function observeForever() {
    try {
      while (!disposed && alive()) {
        if (isMuted()) return;   // 静音：长轮询立刻退出；重新启用时由 start() 拉起
        if (!portNow()) { await new Promise((r) => setTimeout(r, 800)); continue; }
        const t0 = Date.now();
        try { await pumpObserve(); } catch { /* 单次失败不退出循环 */ }
        if (disposed || !alive() || isMuted()) return;
        if (observeFallback) { await new Promise((r) => setTimeout(r, Math.max(200, observeMs))); continue; }
        // 宿主如果"立刻"返回（假宠物/异常），这里必须让出一拍：
        // 纯微任务的死循环会饿死定时器，dispose 永远跑不到。
        if (Date.now() - t0 < 50) await new Promise((r) => setTimeout(r, 100));
      }
    } finally {
      observeLoopRunning = false;   // 允许静音解除后 start() 重新拉起观察
    }
  }

  // ---------------------------------------------------------------- 效果执行
  async function ensureLock() {
    if (isMuted()) return false;   // 静音：不抢锁
    const p = portNow();
    if (!p) return false;
    if (pet.getLockHandle()) return true;   // 借别人的锁（站岗）：能用，但收尾时不能替他放
    const r = await pet.lock(p);
    if (r && r.ok) { ownedHandle = pet.getLockHandle(); return true; }
    blocked = { by: 'lock', since: (blocked && blocked.since) || clock(), reason: (r && r.reason) || 'lock-failed' };
    return false;
  }

  /** 投一段片：带锁；lock-lost / lock-required 各允许"重建锁 + 重试一次" */
  async function postClip(clip) {
    if (isMuted()) return { ok: false, reason: 'muted' };   // 静音：不发 /anim
    const p = portNow();
    if (!p || !alive()) return { ok: false, reason: 'inactive' };
    if (!(await ensureLock())) return { ok: false, reason: 'lock-blocked', detail: blocked };

    let r = await pet.fetch(p, '/anim', { body: { url: directorClipUrl(pet, p, clip) }, lock: true });
    const needRetry = r && r.ok === false && (r.reason === 'lock-lost' || r.reason === 'lock-required');
    if (needRetry) {
      pet.setLockHandle(null);
      if (await ensureLock()) {
        r = await pet.fetch(p, '/anim', { body: { url: directorClipUrl(pet, p, clip) }, lock: true });
      }
    }
    if (r && r.ok === false) {
      blocked = { by: 'anim', since: (blocked && blocked.since) || clock(), reason: String(r.reason || 'error') };
      warn(`投「${clip}」被拒：${r.reason || 'error'}`);
      return r;
    }
    blocked = null;
    lastPostAt = clock();
    // 播放回执：拿到 playbackId 才谈得上"事件校正"。watcher 在后台挂着（不占效果队列），
    // 演完立刻推进；迟迟不结束就记一次 stall，交给 tick 的时长兜底。
    const playbackId = playbackApi && r && typeof r.playbackId === 'string' ? r.playbackId : '';
    if (playbackId) {
      const np = coreNotePlayback(show, { playbackId }, clock());
      show = np.show;
      void watchEnded(playbackId);
    }
    return r || { ok: false, reason: 'no-response' };
  }

  /** 等这一段的 ended 回执（长轮询）。用素材时长 +3s 作超时，避免卡死在这里。 */
  const watched = new Set();
  async function watchEnded(playbackId) {
    const p = portNow();
    if (!p || disposed || !alive() || watched.has(playbackId)) return;
    watched.add(playbackId);
    const lease = show.lease;
    const idx = lease && Number.isFinite(lease.idx) ? lease.idx : 0;
    const baseMs = Number(lease && lease.clips && lease.clips[idx] ? lease.clips[idx].ms : 0) || 10_000;
    // dsh-pet 的 /playback 只接受 timeout ≤ 10000ms（超过直接 bad-request）。
    // 所以长片段要**分段等**：先等 10s，没结束就再等一小段，直到 片长+4s 的截止时间。
    const deadline = Date.now() + baseMs + 4000;
    let status = '';
    try {
      while (!disposed && alive() && !isMuted() && Date.now() < deadline) {
        const remain = Math.max(0, Math.min(10_000, deadline - Date.now()));
        const r = await pet.fetch(p, '/playback/' + encodeURIComponent(playbackId) + '?wait=ended&timeout=' + remain, {
          method: 'GET', timeoutMs: remain + 2500,
        });
        if (disposed || !alive() || isMuted()) return;
        if (!r || typeof r.status !== 'string') {
          // 宿主没有 /playback 接口（老版本/假宠物）：关掉回执，避免每次投片都白等一个超时
          playbackApi = false;
          warn('宿主不支持播放回执，回退为纯时长兜底');
          return;
        }
        status = r.status;
        if (status === 'ended' || status === 'cancelled' || status === 'failed') break;
        // matched:false = 这一段还没演完：继续等（不当作卡死）
      }
    } finally {
      watched.delete(playbackId);
    }
    if (disposed || !alive() || isMuted()) return;
    if (status === 'ended') {
      const res = coreOnEnded(show, { playbackId }, clock());
      show = res.show;
      runEffects(res.effects);
      notify?.(coreSnapshot(show));
    } else if (status === 'cancelled' || status === 'failed') {
      warn('播放回执 ' + status + '：' + playbackId);
    } else {
      const t = coreOnTimeout(show, { playbackId }, clock());
      show = t.show;
      notify?.(coreSnapshot(show));
      warn('播放回执超时（等了 ' + (baseMs + 4000) + 'ms）：' + playbackId);
    }
  }

  async function releaseLock(reason) {
    const p = portNow();
    if (!p) return;
    const cur = pet.getLockHandle();
    // 只有「当前锁就是我们自己申请的那把」才允许释放。三种不能放的情况：
    //   · 借来的锁（ownedHandle 为空）——站岗还在用它；
    //   · 锁已易主（cur !== ownedHandle）——别人接手了；
    //   · 锁已经没了。
    // 2026-12-03 的锁穷举测试在这里抓到过真 bug：借来的锁被编排器释放，站岗下一拍空转。
    const mine = !!ownedHandle && cur === ownedHandle;
    if (!mine) {
      if (cur && ownedHandle && cur !== ownedHandle) warn('锁已易主，跳过释放：' + String(reason || ''));
      ownedHandle = null;
      return;
    }
    ownedHandle = null;
    await pet.unlock(p);
    warn('释放宠物锁：' + String(reason || ''));
  }

  function runEffects(effects, { onEnd } = {}) {
    // 静音时**只**允许"收尾放锁"这一种效果穿过（开关切换要能停干净），投片一律丢弃。
    const quiet = isMuted();
    for (const e of effects) {
      if (quiet && e.type === 'play') continue;
      for (const fn of effectListeners) { try { fn(e); } catch { /* 观察者不许影响编排 */ } }
      if (e.type === 'play') {
        queue(() => postClip(e.clip));
      } else if (e.type === 'end') {
        if (e.thenIdle) {
          // 显式清屏（/mood/stop 这类）：先把「待机」投上去再放锁，否则会停在半截姿态
          queue(async () => { await postClip('待机'); await releaseLock('end:' + e.kind); });
        } else {
          queue(() => releaseLock('end:' + e.kind));
        }
        if (onEnd) onEnd(e);
      } else if (e.type === 'yield') {
        queue(() => releaseLock('yield:' + (e.by || '')));
      } else if (e.type === 'preempt') {
        // 抢占不释放锁：下一段马上要用同一把
        warn(`抢占：${e.from}(${e.fromClip || '?'}) → ${e.to}`);
      }
    }
  }

  // ---------------------------------------------------------------- 对外 API
  function request(intent) {
    if (disposed) return { accepted: false, reason: 'disposed' };
    // 静音门：不碰 core、不产生 effects、不发任何 HTTP。业务层看到明确的拒绝原因。
    if (isMuted()) return { accepted: false, reason: 'muted' };

    // 宠物本体在「工作状态」时不许抢画面（它比强制状态/随机动作都高，仅次于用户手势）
    if (screen.working && priorityOf(intent && intent.kind) > priorityOf('work')) {
      return { accepted: false, reason: 'working' };
    }
    const r = coreRequest(show, intent, clock());
    show = r.show;
    runEffects(r.effects);
    notify?.(coreSnapshot(show));
    return { accepted: r.accepted, reason: r.reason, lease: coreSnapshot(show).lease };
  }

  function tick() {
    if (disposed || isMuted()) return;   // 静音：不推进、不续租、不重试

    const r = coreTick(show, clock());
    show = r.show;
    runEffects(r.effects);
    // 投递被锁挡住（别的插件持锁/站岗在跑）时，租约还在，但画面还没换上去：
    // 每秒重试一次，拿到锁就立刻补投——不用调用方自己写"等锁"的循环。
    // 锁租约：DSH 的锁 TTL 是 60s，每 10s 续一次（旧代码在 scheduler 里每 2.5s 续，现在归编排器）
    if (show.lease && pet.getLockHandle() && clock() - lastRenewAt >= 10_000) {
      lastRenewAt = clock();
      queue(() => pet.lock(portNow()));
    }
    if (show.lease && blocked && blocked.by === 'lock' && clock() - lastRetryAt >= 1000) {
      lastRetryAt = clock();
      const clip = show.lease.clip;
      queue(() => postClip(clip));
    }
    notify?.(coreSnapshot(show));
  }

  function setForced(code) {
    if (disposed || isMuted()) return;
    const r = coreSetForced(show, code, clock());
    show = r.show;
    notify?.(coreSnapshot(show));
  }

  /**
   * 结束一段演出，或（all:true）结束所有租约并放掉自己持有的锁。
   *
   * `all` 是 R2/T21 的开关切换入口：运行时接管的那一刻旧导演可能还握着 guard 租约和锁，
   * 必须一次停干净——否则宠物被锁在原地直到 TTL 过期，新渲染器也抢不到画面。
   * 静音状态下这条路径仍然放锁：静音禁止的是"写内容"，不是"清理自己造的锁"。
   */
  function stop(opts = {}) {
    const all = !!(opts && opts.all);
    const coreOpts = all
      ? { reason: opts.reason || 'stop:all', thenIdle: !!opts.thenIdle }
      : opts;
    const r = coreStop(show, coreOpts, clock());
    show = r.show;
    runEffects(r.effects);
    if (all) {
      // 即使当前没有租约，也要把 ownedHandle 放掉；releaseLock 只放自己那把，且幂等。
      queue(() => releaseLock(opts.reason || 'stop:all'));
    }
    notify?.(coreSnapshot(show));
    return { stopped: r.stopped, all };
  }

  /**
   * 读一次宠物状态 → 让位判定（工作状态/用户拖拽把画面抢走）。
   *
   * 也被 mood-show 的 sync 在「决定要不要进入强制状态」之前调用：否则工作状态刚打开的那 1 秒里，
   * 我们会先把昏迷投上去、下一拍才让位，肉眼就是工作动画与昏迷来回切。
   */
  async function refreshScreen() {
    if (disposed || !alive() || isMuted()) return null;   // 静音：不读 /state，也不补投
    const s = await fetchScreen();
    if (!s) return null;
    const r = coreObserve(show, { working: s.working, clip: s.clip }, clock());
    show = r.show;
    runEffects(r.effects);
    // 画面被外来片段顶掉（宠物自己的随机动作/第三方插件）：宽限 700ms 后把租约里的片段补回去。
    // 700ms 是旧姿态引擎的 FOREIGN_GRACE_MS：太短会和刚投出去、/state 还没回写的自己打架。
    const l = show.lease;
    if (l && s.clip && s.clip !== l.clip && clock() - Math.max(lastPostAt, l.startedAt) > 700 && clock() - lastRestoreAt > 700) {
      lastRestoreAt = clock();
      warn('画面被「' + s.clip + '」顶掉，补投「' + l.clip + '」');
      queue(() => postClip(l.clip));
    }
    if (r.effects.length) notify?.(coreSnapshot(show));
    return s;
  }
  const observeNow = refreshScreen;

  function start() {
    if (disposed || isMuted()) return false;   // 静音时不排 tick、也不起长轮询
    if (!started) {
      started = true;
      tickTimer = setIntervalFn(() => tick(), tickMs);
      try { tickTimer.unref?.(); } catch { /* ignore */ }
    }
    // 可重入：静音期间观察循环退出过，解除静音后 start() 要能把它拉起来
    if (!observeLoopRunning) { observeLoopRunning = true; void observeForever(); }
    return true;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    try { if (tickTimer) clearIntervalFn(tickTimer); } catch { /* ignore */ }
    tickTimer = null;
    queue(() => releaseLock('dispose'));
  }

  return {
    request,
    tick,
    observeNow,
    pumpObserve,
    refreshScreen,
    setForced,
    stop,
    start,
    dispose,
    snapshot: () => ({ ...coreSnapshot(show), screen, blocked, started, disposed, muted: !!isMuted() }),
    /** 追加一个效果观察者（可多个：mood-show 计数、index 收尾交接） */
    addEffectListener(fn) { if (typeof fn === 'function') effectListeners.add(fn); return () => effectListeners.delete(fn); },
    setEffectListener(fn) { effectListeners.clear(); if (typeof fn === 'function') effectListeners.add(fn); },
    // 测试/排障用的只读事实
    get lease() { return show.lease; },
    get mode() { return show.mode; },
    constants: { LEAD_MS, MIN_SWITCH_GAP_MS },
  };
}
