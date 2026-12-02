/**
 * 强制状态（好饱 / 昏迷）的演出编排 —— Director 的第一个迁移对象。
 *
 * 它取代 lib/pose.js（594 行的"重投 + 让路 + guard"引擎）：旧引擎每一拍都要读 /state 判断
 * "屏幕上是不是我们的片"，再用预算去等外来动作；新引擎只做一件事——
 * **把 mood 事实翻译成一次 request/stop**，其余（何时换片、何时收尾、锁、让位）全归 Director。
 *
 * 对外的形状与旧引擎保持一致（sync / reassert / stop / resync / snapshot / moodAnim / isPosing），
 * 这样 index.js / routes.js / scheduler.js / snapshot.js 的接线不用重写；等站岗与喂食也迁完，
 * 这些兼容字段再一起删。
 */

import { MOOD_ANIM } from '../core/mood.js';

const EXIT_TOKEN = 'mood-exit';
const tokOf = (code) => 'mood:' + code;
const codeOfToken = (t) => (typeof t === 'string' && t.startsWith('mood:') && t !== EXIT_TOKEN ? t.slice(5) : null);

/**
 * @param {{
 *   director: ReturnType<import('./director.js').createDirector>,
 *   moodView: () => { forced?: boolean, code?: string },
 *   now?: () => number,
 *   log?: (m: string) => void,
 * }} opts
 */
export function createMoodShow({ director, moodView, now, log }) {
  const clock = typeof now === 'function' ? now : () => Date.now();
  const warn = typeof log === 'function' ? log : (m) => console.log('[mood-show] ' + String(m));

  /** 与旧引擎同名的可观测对象（routes/snapshot 会读/改 enters、loops、phase） */
  const moodAnim = {
    phase: 'idle', code: null, since: 0, enters: 0, loops: 0,
    lastClip: null, lastAt: 0, error: null, deferred: null,
  };

  let pendingExit = null;   // { code, at }：退出片因为间隔/锁被拒时的重试意图

  const leaseOf = () => director.snapshot().lease;
  const isMoodLease = (l) => !!l && l.kind === 'forced-mood';

  function phaseOf(l) {
    if (!isMoodLease(l)) {
      // 2026-12-03：非强制状态的演出（站岗/喂食/点击/随机）也要在投影里显形。
      // 之前一律返回 idle，排障时"到底在演什么"只能去翻 debug.director.lease；
      // run.ps1 的宿主断言读的正是这套投影，于是站岗/循环重播那几条永远是空。
      if (!l) return pendingExit ? 'exiting' : 'idle';
      if (l.of === 1 && l.loop) return 'looping';
      return l.index === 0 ? 'entering' : 'looping';
    }
    if (l.token === EXIT_TOKEN) return 'exiting';
    // reassert 补的是"单段循环"租约（只有一个 loop 片段、loop=true）：它一上来就是循环，
    // 不能按 index 0 判成 entering —— 否则 /state 永远显示"进入中"，等循环的断言会超时。
    if (l.of === 1 && l.loop) return 'looping';
    return l.index === 0 ? 'entering' : 'looping';
  }

  // 计数与最后片段：由 Director 的效果流水驱动（不再自己排定时器）
  director.addEffectListener((e) => {
    if (e.type !== 'play' || e.kind !== 'forced-mood') return;
    moodAnim.lastClip = e.clip;
    moodAnim.lastAt = e.at;
    if (e.token === EXIT_TOKEN) return;
    if (e.index === 0) moodAnim.enters++;
    else moodAnim.loops++;
  });

  /** 每秒 tick 调一次：把 mood 事实翻译成编排指令（幂等） */
  async function sync(mood) {
    if (!mood) mood = moodView();
    if (!mood) return;
    // 先读一次宠物现状：工作状态刚打开时，不能先投昏迷再让位（会来回切）
    await director.refreshScreen();
    const forced = !!mood.forced;
    const code = forced ? mood.code : null;
    director.setForced(code);

    const l = leaseOf();

    if (forced) {
      const anim = MOOD_ANIM[code];
      if (!anim) return;
      if (isMoodLease(l) && l.token === tokOf(code)) {         // 正在演这一状态
        moodAnim.code = code;
        return;
      }
      if (isMoodLease(l)) director.stop({ kind: 'forced-mood' });   // 状态切换：先收旧
      pendingExit = null;
      const r = director.request({
        kind: 'forced-mood',
        token: tokOf(code),
        clips: [{ name: anim.enter }, { name: anim.loop }],
        loop: true,
        loopFrom: 1,
      });
      if (r.accepted) {
        moodAnim.code = code;
        moodAnim.since = clock();
      } else {
        warn(`进入强制状态被推迟（${r.reason}），下一拍重试`);
      }
      return;
    }

    // 不再强制：把当前强制状态优雅退出（进入 → 循环 → 退出）
    if (isMoodLease(l) && l.token !== EXIT_TOKEN) {
      const oldCode = codeOfToken(l.token);
      director.stop({ kind: 'forced-mood' });
      if (oldCode && MOOD_ANIM[oldCode]) pendingExit = { code: oldCode, at: clock() };
    }
    if (pendingExit) {
      if (isMoodLease(l) && l.token === EXIT_TOKEN) { pendingExit = null; return; }
      const anim = MOOD_ANIM[pendingExit.code];
      if (!anim) { pendingExit = null; return; }
      const r = director.request({ kind: 'forced-mood', token: EXIT_TOKEN, clips: [{ name: anim.exit }] });
      if (r.accepted) pendingExit = null;
      else if (clock() - pendingExit.at > 5000) { pendingExit = null; warn('退出片始终投不进去，放弃'); }
    }
  }

  /**
   * 外部演出（喂食/点击回应）结束后把强制状态立刻按回去。
   * 与旧 pose.reassert 的差别：不再"无条件抢画面"——如果别人的租约还在，就等 sync 在下一秒接手。
   */
  function reassert() {
    const mood = moodView();
    if (!mood || !mood.forced) return;
    const l = leaseOf();
    if (isMoodLease(l)) return;
    const anim = MOOD_ANIM[mood.code];
    if (!anim) return;
    const r = director.request({ kind: 'forced-mood', token: tokOf(mood.code), clips: [{ name: anim.loop }], loop: true });
    if (!r.accepted) warn(`补姿态被推迟（${r.reason}）`);
  }

  /** /mood/stop：立刻清屏回待机（显式 thenIdle，由 Director 统一投递 + 放锁） */
  async function stop() {
    pendingExit = null;
    const r = director.stop({ kind: 'forced-mood', thenIdle: true, reason: 'mood-stop' });
    moodAnim.phase = 'idle';
    moodAnim.code = null;
    moodAnim.enters = 0;
    moodAnim.loops = 0;
    moodAnim.deferred = null;
    return r;
  }

  /** 拖拽结束：拖拽会绕过我们的锁把画面抢走，这里把循环补回去 */
  async function resync() {
    const mood = moodView();
    if (!mood || !mood.forced) return { skipped: true, phase: phaseOf(leaseOf()) };
    if (isMoodLease(leaseOf())) return { skipped: true, phase: phaseOf(leaseOf()) };
    reassert();
    return { skipped: false, phase: phaseOf(leaseOf()) };
  }

  function dispose() {
    pendingExit = null;
  }

  function snapshot() {
    const d = director.snapshot();
    const l = d.lease;
    const phase = phaseOf(l);
    moodAnim.phase = phase;
    moodAnim.code = isMoodLease(l) ? (codeOfToken(l.token) || moodAnim.code) : (pendingExit ? pendingExit.code : null);
    return {
      phase,
      code: moodAnim.code,
      since: moodAnim.since,
      enters: moodAnim.enters,
      loops: moodAnim.loops,
      lastClip: moodAnim.lastClip,
      lastAt: moodAnim.lastAt,
      error: moodAnim.error,
      deferred: moodAnim.deferred,
      lastForeignAt: 0,
      lastSnap: d.screen ? { clip: d.screen.clip, working: !!d.screen.working, at: d.screen.at } : null,
      // 兼容字段：旧 /state.debug 里被测试/排障读取的形状
      pose: {
        code: moodAnim.code,
        phase,
        phaseAt: moodAnim.since,
        clip: l ? l.clip : '',
        clipAt: moodAnim.lastAt,
        timerActive: !!l,
        skipped: 0,
        blocked: d.blocked || null,
        busy: false,
        foreignSince: 0,
        foreignClip: '',
        loopDueAt: 0,
        loopPostedAt: 0,
        pb: '',
        endedAt: 0,
        droppedTimers: 0,
      },
      lastPoseFail: null,
      log: d.log,
    };
  }

  return {
    sync,
    reassert,
    stop,
    resync,
    dispose,
    snapshot,
    moodAnim,
    isPosing: () => isMoodLease(leaseOf()),
    /** 只读：当前租约（测试/排障用） */
    get lease() { return leaseOf(); },
  };
}
