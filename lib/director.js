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
 */

import {
  createShow, request as coreRequest, tick as coreTick, observe as coreObserve,
  setForced as coreSetForced, stop as coreStop, snapshot as coreSnapshot,
  LEAD_MS, MIN_SWITCH_GAP_MS,
} from '../core/director.js';

/** 给 /anim 的片段 URL 带缓存破除号（换素材时 +1） */
export const directorClipUrl = (pet, port, clip) => pet.animUrl(port, clip);

/**
 * 从宠物 /state 的返回里读出「屏幕上是什么」。
 * 形状来自 dsh-pet：pets.<id>.anim.data.url + sections.workStatus.data.state。
 */
export function readPetScreen(j, pid) {
  const leaf = j && j.pets && j.pets[pid];
  const d = (leaf && leaf.anim && leaf.anim.data) || {};
  const url = d.url ? String(d.url) : '';
  const clip = url ? decodeURIComponent(url).split('/').pop().replace(/\.webm.*/, '') : String(d.name || '');
  const working = String(j?.sections?.workStatus?.data?.state || '') === 'working';
  return { clip: clip || null, working };
}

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
 *   setIntervalFn?: typeof setInterval,
 *   clearIntervalFn?: typeof clearInterval,
 * }} opts
 */
export function createDirector({
  pet, life, log, now, port, onSnapshot,
  tickMs = 200, observeMs = 1000,
  setIntervalFn = setInterval, clearIntervalFn = clearInterval,
}) {
  const clock = typeof now === 'function' ? now : () => Date.now();
  const portNow = typeof port === 'function' ? port : () => 0;
  const warn = typeof log === 'function' ? log : (m) => console.log('[director] ' + String(m));
  const notify = typeof onSnapshot === 'function' ? onSnapshot : null;
  const alive = () => (life && typeof life.isActive === 'function' ? life.isActive() : true);

  let show = createShow({ now: clock() });
  let started = false;
  let tickTimer = null;
  let observeTimer = null;
  let disposed = false;

  /** 效果串行执行：同一时刻只允许一个 /anim 在飞，避免两次投递互相覆盖 */
  let chain = Promise.resolve();
  const queue = (fn) => { chain = chain.then(fn).catch((e) => warn('effect 失败：' + String((e && e.message) || e))); return chain; };

  // ---------------------------------------------------------------- 事实：宠物端屏幕现状
  let screen = { clip: null, working: false, at: 0 };
  let blocked = null;      // { by:'lock'|'work', since, clip }
  let lastRetryAt = 0;

  async function fetchScreen() {
    const p = portNow();
    if (!p || !alive()) return null;
    const j = await pet.fetch(p, '/state', { method: 'GET' });
    if (!j) return null;
    const pid = (await pet.discover(p)) || 'sharkpig1';
    const s = readPetScreen(j, pid);
    screen = { ...s, at: clock() };
    return screen;
  }

  // ---------------------------------------------------------------- 效果执行
  async function ensureLock() {
    const p = portNow();
    if (!p) return false;
    if (pet.getLockHandle()) return true;
    const r = await pet.lock(p);
    if (r && r.ok) return true;
    blocked = { by: 'lock', since: (blocked && blocked.since) || clock(), reason: (r && r.reason) || 'lock-failed' };
    return false;
  }

  /** 投一段片：带锁；lock-lost / lock-required 各允许"重建锁 + 重试一次" */
  async function postClip(clip) {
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
    return r || { ok: false, reason: 'no-response' };
  }

  async function releaseLock(reason) {
    const p = portNow();
    if (!p) return;
    if (!pet.getLockHandle()) return;
    await pet.unlock(p);
    warn('释放宠物锁：' + String(reason || ''));
  }

  function runEffects(effects, { onEnd } = {}) {
    for (const e of effects) {
      if (e.type === 'play') {
        queue(() => postClip(e.clip));
      } else if (e.type === 'end') {
        queue(() => releaseLock('end:' + e.kind));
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
    const r = coreRequest(show, intent, clock());
    show = r.show;
    runEffects(r.effects);
    notify?.(coreSnapshot(show));
    return { accepted: r.accepted, reason: r.reason, lease: coreSnapshot(show).lease };
  }

  function tick() {
    if (disposed) return;
    const r = coreTick(show, clock());
    show = r.show;
    runEffects(r.effects);
    // 投递被锁挡住（别的插件持锁/站岗在跑）时，租约还在，但画面还没换上去：
    // 每秒重试一次，拿到锁就立刻补投——不用调用方自己写"等锁"的循环。
    if (show.lease && blocked && blocked.by === 'lock' && clock() - lastRetryAt >= 1000) {
      lastRetryAt = clock();
      const clip = show.lease.clip;
      queue(() => postClip(clip));
    }
    notify?.(coreSnapshot(show));
  }

  function setForced(code) {
    const r = coreSetForced(show, code, clock());
    show = r.show;
    notify?.(coreSnapshot(show));
  }

  function stop(opts) {
    const r = coreStop(show, opts, clock());
    show = r.show;
    runEffects(r.effects);
    notify?.(coreSnapshot(show));
    return { stopped: r.stopped };
  }

  /** 读一次宠物状态 → 让位判定（工作状态/用户拖拽把画面抢走） */
  async function observeNow() {
    if (disposed || !alive()) return;
    const s = await fetchScreen();
    if (!s) return;
    const r = coreObserve(show, { working: s.working, clip: s.clip }, clock());
    show = r.show;
    runEffects(r.effects);
    if (r.effects.length) notify?.(coreSnapshot(show));
  }

  function start() {
    if (started || disposed) return;
    started = true;
    tickTimer = setIntervalFn(() => tick(), tickMs);
    observeTimer = setIntervalFn(() => { void observeNow(); }, observeMs);
    try { tickTimer.unref?.(); observeTimer.unref?.(); } catch { /* ignore */ }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    try { if (tickTimer) clearIntervalFn(tickTimer); } catch { /* ignore */ }
    try { if (observeTimer) clearIntervalFn(observeTimer); } catch { /* ignore */ }
    tickTimer = null;
    observeTimer = null;
    queue(() => releaseLock('dispose'));
  }

  return {
    request,
    tick,
    observeNow,
    setForced,
    stop,
    start,
    dispose,
    snapshot: () => ({ ...coreSnapshot(show), screen, blocked, started, disposed }),
    // 测试/排障用的只读事实
    get lease() { return show.lease; },
    get mode() { return show.mode; },
    constants: { LEAD_MS, MIN_SWITCH_GAP_MS },
  };
}
