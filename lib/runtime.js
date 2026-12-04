/**
 * 宿主侧运行时接线（P1 / W3a）
 *
 * 唯一职责是一条链：
 *   DSH session 事件 → core/session-fold 的六档 fold → core/life 的单写者状态 → core/intent 的意图
 *
 * 边界（与 ADR-001 §4 一致）：
 *   · 只在宿主内存里算：不写存档、不写文件、不 import dsh-pet、不发 /anim、不渲染。
 *   · 时间全部来自注入的 now()（只有默认值是 Date.now）；core/ 里不出现墙钟。
 *   · 默认关闭（env DSH_GAMES_RUNTIME === '1'，或宿主按 settings.runtime === 'canvas' 传入
 *     initialEnabled）。关闭时：
 *       - 不排 100ms 定时器；
 *       - snapshot() 只回 { ok, enabled:false, reason }；
 *       - 但 session 事件仍会折叠进内存（只处理 fold 认得的低频事件，未知事件直接返回，
 *         不做任何分配）——这样 setEnabled(true) 时立刻就有当前工作态可用。
 *     关闭路径没有定时器、没有 IO、不碰 /state 与宠物，所以线上行为与旧版逐字节一致。
 *   · 开关本身只改内存；/runtime/enable 的持久化由路由层写 settings 后走现有 persist()。
 *   · 用户输入 click / feed / pose：pose 只改 LifeState.screen（core/life 的 pose/set 纯事件），
 *     位置仍由宿主唯一写者维护，客户端拿到的永远是下一次 snapshot。
 *
 * 生命周期：start()/stop() 可重入；dispose() 之后一切调用都是空操作（插件卸载只发生一次）。
 * 事件监听由宿主（lib/index.js 的 ctx.effect）注册/解绑，本模块不持有订阅。
 */
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLife, FEATURE_KINDS, reduce, tick as tickLife } from '../core/life.js';
import { deriveIntent } from '../core/intent.js';
import { createSessionState, foldSession, workSnapshot } from '../core/session-fold.js';

/** 只读图集前缀：客户端拿 `snapshot().atlas.base` 拼 `<base>/<file>` */
export const ATLAS_BASE = '/sharkpig-games/runtime/atlas';
/** 默认静态目录：包内 assets/pet/atlas（由 scripts/install-atlas.mjs 装入页图） */
export const DEFAULT_ATLAS_DIR = fileURLToPath(new URL('../assets/pet/atlas/', import.meta.url));
/** 一拍 100ms：只推进生活状态，不做任何渲染 */
const BEAT_MS = 100;

/** 开关只认 `'1'`（与文档一致；`'true'` 之类的宽容会让"默认关闭"变得不可预测） */
function envEnabled() {
  return process.env.DSH_GAMES_RUNTIME === '1';
}

/** session.header.id 优先，退回 session.id；都没有 → 忽略这条事件 */
function sessionIdOf(session) {
  if (!session || typeof session !== 'object') return '';
  const header = session.header;
  if (header && typeof header === 'object' && typeof header.id === 'string' && header.id) return header.id;
  return typeof session.id === 'string' ? session.id : '';
}

/**
 * 宿主事实 → 功能层同步的集合。click/meal/finish 是一次性事件，不在这里：
 * 它们由事件点显式 feature(kind, {restart:true})，不能被每秒同步清掉。
 */
const SYNCED_FEATURES = ['focus', 'pause', 'break', 'dnd', 'mood'];

/**
 * 路由用的 pose 薄包装：旧 director/pose 的调用点保持原样，只在 /mood/stop、
 * /mood/resync 两个入口前后通知运行时（抑制本轮情绪 / 立刻重建功能层）。
 */
export function createRoutePose(pose, { onMoodStop, onMoodResync } = {}) {
  const stopHook = typeof onMoodStop === 'function' ? onMoodStop : () => {};
  const resyncHook = typeof onMoodResync === 'function' ? onMoodResync : () => {};
  return {
    sync: (...args) => pose.sync(...args),
    reassert: (...args) => pose.reassert(...args),
    dispose: () => pose.dispose(),
    snapshot: () => pose.snapshot(),
    isPosing: () => pose.isPosing(),
    async stop(...args) {
      stopHook();
      const r = await pose.stop(...args);
      resyncHook();
      return r;
    },
    async resync(...args) {
      const r = await pose.resync(...args);
      resyncHook();
      return r;
    },
    get moodAnim() { return pose.moodAnim; },
    get lease() { return pose.lease; },
  };
}

/**
 * @param {object} [options]
 * @param {() => number} [options.now] 注入时钟（测试给固定序列）
 * @param {(message: string) => void} [options.log] 宿主日志
 * @param {string|null} [options.atlasDir] 图集静态目录（默认包内 assets/pet/atlas；开发可指工作目录）
 * @param {boolean|null} [options.initialEnabled] 宿主持久化开关（settings.runtime === 'canvas'）；env 仍可强制打开
 * @param {() => {phase?:string, dnd?:boolean, moodCode?:string, moodForced?:boolean}} [options.facts]
 *   宿主事实（番茄钟相位/勿扰/强制情绪）；syncFeatures() 用它重建功能层
 * @returns {{
 *   enabled: boolean, atlasDir: string,
 *   setEnabled: (value: boolean) => boolean,
 *   onSessionEvent: (session: object, event: object) => boolean,
 *   tick: (nowMs?: number) => object,
 *   input: (payload: { type: string }) => object,
 *   feature: (kind: string, opts?: { ms?: number, restart?: boolean }) => object,
 *   featureClear: (kind?: string) => object,
 *   syncFeatures: (facts?: object) => object,
 *   suppressMood: (code: string) => boolean,
 *   snapshot: () => object,
 *   start: () => boolean, stop: () => boolean, dispose: () => boolean,
 * }}
 */
export function createRuntime({
  now = () => Date.now(), log = () => {}, atlasDir = null, initialEnabled = null, facts = null,
} = {}) {
  const clock = typeof now === 'function' ? now : () => Date.now();
  const say = typeof log === 'function' ? log : () => {};
  const dir = atlasDir ? String(atlasDir) : DEFAULT_ATLAS_DIR;

  let life = createLife({ now: clock() });
  let fold = createSessionState();
  let intent = deriveIntent(life);
  let enabled = initialEnabled === true || envEnabled();
  let timer = null;
  let disposed = false;
  let featureSig = null;
  let suppressedMoodCode = '';   // /mood/stop 只压住「当时的 code」，code 一变自动恢复
  const factsProvider = typeof facts === 'function' ? facts : null;

  // atlas.json 的 version：按 mtime 缓存，文件缺失/坏掉一律 1（"没有就 1"）。
  const atlasCache = { at: -1, version: 1 };
  function atlasVersion() {
    try {
      const file = join(dir, 'atlas.json');
      const mtime = statSync(file).mtimeMs;
      if (mtime !== atlasCache.at) {
        const raw = JSON.parse(readFileSync(file, 'utf8'));
        const v = Number(raw && raw.version);
        atlasCache.version = Number.isFinite(v) && v > 0 ? v : 1;
        atlasCache.at = mtime;
      }
      return atlasCache.version;
    } catch {
      return 1;
    }
  }

  /** 快照里的功能层（只读投影；关闭时不出现，保持旧契约逐字节不变） */
  function featureView() {
    return Object.keys(life.features || {}).sort().map((kind) => {
      const rec = life.features[kind] || {};
      return { kind, at: rec.at || 0, until: rec.until || 0 };
    });
  }

  /** 只读快照：关闭时只有三个字段，别把 intent/pose 泄给旧客户端 */
  function snapshot() {
    if (!enabled) return { ok: true, enabled: false, reason: 'disabled' };
    return {
      ok: true,
      enabled: true,
      rev: intent.rev,
      serverNow: clock(),
      intent,
      features: featureView(),
      pose: {
        x: life.screen.x,
        y: life.screen.y,
        scale: life.screen.scale,
        flip: life.screen.flip,
      },
      atlas: { base: ATLAS_BASE, version: atlasVersion() },
    };
  }

  /**
   * 一拍：先给环境演出一个机会，再推进时钟/行走/到期收尾，最后重算意图。
   * 时间由调用方给（定时器传 now()，测试传固定序列）。
   */
  function tick(nowMs) {
    if (disposed) return intent;
    const t = Number.isFinite(Number(nowMs)) ? Number(nowMs) : clock();
    life = reduce(life, { type: 'ambient/request' }, t);
    life = tickLife(life, t);
    intent = deriveIntent(life);
    return intent;
  }

  /**
   * 折叠一条 DSH 会话事件。
   * fold 认不出的事件（token delta 之类）会原样返回旧对象，这里直接跳过——
   * 高频事件不产生分配，关闭状态下也没有额外成本。
   */
  function onSessionEvent(session, event) {
    if (disposed) return false;
    const sessionId = sessionIdOf(session);
    if (!sessionId) return false;
    if (!event || typeof event !== 'object' || typeof event.type !== 'string') return false;
    const t = clock();
    const nextFold = foldSession(fold, { sessionId, event, seq: event.seq }, t);
    if (nextFold === fold) return false;   // 未知事件 / 无进展：不算处理过
    fold = nextFold;
    life = reduce(life, { type: 'work/snapshot', work: workSnapshot(fold) }, t);
    intent = deriveIntent(life);
    return true;
  }

  /**
   * 用户输入：click / feed / pose。
   * pose 由挂载层（默认摆位、拖拽结束）上报，只改 LifeState.screen；
   * x/y 夹 0..1、scale 夹 0.5..2 在 core/life.js 的 pose/set 里完成（纯规则）。
   * 非法输入返回 bad-input，不改状态；关闭时返回 disabled 快照。
   */
  function input(payload) {
    const type = payload && payload.type;
    if (type === 'pose') {
      if (!Number.isFinite(payload.x) || !Number.isFinite(payload.y) || !Number.isFinite(payload.scale)) {
        return { ...snapshot(), ok: false, reason: 'bad-input' };
      }
      if (disposed || !enabled) return snapshot();
      const pose = { x: payload.x, y: payload.y, scale: payload.scale };
      if (typeof payload.flip === 'boolean') pose.flip = payload.flip;
      const t = clock();
      life = reduce(life, { type: 'pose/set', pose }, t);
      intent = deriveIntent(life);
      return snapshot();
    }
    if (type !== 'click' && type !== 'feed') {
      return { ...snapshot(), ok: false, reason: 'bad-input' };
    }
    if (disposed || !enabled) return snapshot();
    const t = clock();
    // 点击走功能层（与 /click 路由同一层）：DND(userTouch 90) 开着时，新的点击
    // 也能按 preemptSame 打断它，保证渲染器点击始终有反馈。feed 仍走用户喂食语义。
    const event = type === 'click'
      ? { type: 'feature/set', kind: 'click', restart: true }
      : { type: 'user/feed' };
    life = reduce(life, event, t);
    intent = deriveIntent(life);
    return snapshot();
  }

  /**
   * 功能动作：番茄钟/食堂/勿扰/点击/情绪等宿主事件 → core/life 的 feature 覆盖层。
   * kind 只认 core/life 的固定映射（focus/break/pause/finish/meal/dnd/click/mood），
   * 调用方不传动作名、不传 URL/坐标。opts.ms 覆盖默认时长；opts.restart=true 表示
   * 同一 kind 也要重新起一段（点击/喂食这类一次性事件）；默认幂等，每秒同步不会重启。
   * 关闭时返回 disabled 快照，不改 LifeState。
   */
  function feature(kind, opts = {}) {
    if (disposed || !enabled) return snapshot();
    if (typeof kind !== 'string' || !FEATURE_KINDS.includes(kind)) {
      return { ...snapshot(), ok: false, reason: 'bad-input' };
    }
    const rawMs = opts && opts.ms;
    const ms = rawMs === undefined || rawMs === null ? undefined : Math.max(0, Number(rawMs) || 0);
    const event = { type: 'feature/set', kind, restart: !!(opts && opts.restart) };
    if (ms !== undefined) event.ms = ms;
    life = reduce(life, event, clock());
    intent = deriveIntent(life);
    return snapshot();
  }

  /** 清掉一层功能动作；不传 kind / 传 '*' 清全部。关闭时是空操作。 */
  function featureClear(kind) {
    if (disposed || !enabled) return snapshot();
    life = reduce(life, {
      type: 'feature/clear',
      kind: typeof kind === 'string' ? kind : '',
    }, clock());
    intent = deriveIntent(life);
    return snapshot();
  }

  /**
   * 按宿主事实重建长期功能层（focus/pause/break/dnd/mood）。
   * 签名不变就什么都不做：每秒调用不会改 at、不会让客户端重播。
   * 关闭时只清内部签名；没有 facts provider 时也直接返回（unit 调用可显式传 facts）。
   */
  function syncFeatures(factsOverride) {
    if (disposed || !enabled) { featureSig = null; return snapshot(); }
    const f = factsOverride && typeof factsOverride === 'object'
      ? factsOverride
      : (factsProvider ? factsProvider() : null);
    if (!f) return snapshot();

    if (suppressedMoodCode && suppressedMoodCode !== f.moodCode) suppressedMoodCode = '';
    const desired = new Set();
    if (f.phase === 'focus') desired.add('focus');
    else if (f.phase === 'paused') desired.add('pause');
    else if (f.phase === 'break') desired.add('break');
    if (f.dnd) desired.add('dnd');
    if (f.moodForced && f.moodCode !== suppressedMoodCode) desired.add('mood');

    const sig = Array.from(desired).sort().join('|');
    if (sig === featureSig) return snapshot();
    for (const kind of SYNCED_FEATURES) {
      if (!desired.has(kind) && life.features[kind]) featureClear(kind);
    }
    for (const kind of desired) feature(kind);
    featureSig = sig;
    return snapshot();
  }

  /** /mood/stop：只压住当前 code；情绪 code 变化后自动恢复。关闭时无意义。 */
  function suppressMood(code) {
    if (disposed || !enabled) return false;
    suppressedMoodCode = typeof code === 'string' ? code : '';
    return true;
  }

  function beat() {
    if (disposed || !enabled) return;
    try {
      tick(clock());
    } catch (e) {
      // 一拍算错不该让宿主跟着挂：记一条日志，下一拍继续
      say('runtime tick 失败：' + String((e && e.message) || e));
    }
  }

  /** 可重入：已启用且未 dispose 时才有 timer；重复调用不会排第二条 */
  function start() {
    if (disposed || !enabled) return false;
    if (timer) return true;
    timer = setInterval(beat, BEAT_MS);
    if (timer && typeof timer.unref === 'function') timer.unref();
    return true;
  }

  /** 可重入：没 timer 也安全 */
  function stop() {
    if (!timer) return false;
    clearInterval(timer);
    timer = null;
    return true;
  }

  /** 只改内存开关；打开时顺带起 timer，关闭时停掉 */
  function setEnabled(value) {
    if (disposed) return enabled;
    const next = value === true;
    enabled = next;
    if (next) {
      intent = deriveIntent(life);   // 关闭期间可能已经折叠过事件：打开即有当前态
      start();
      syncFeatures();                // 打开即恢复当前相位/勿扰/情绪（facts 由宿主提供）
    } else {
      // 不清功能层：关闭期间 rev 不能前进（关闭 = 没有定时器、没有状态推进）；
      // 重开时 syncFeatures() 按当前事实重建（feature/set 是幂等的）。
      featureSig = null;
      suppressedMoodCode = '';
      stop();
    }
    say('runtime ' + (next ? '已启用' : '已停用'));
    return enabled;
  }

  /** 清 timer、关开关、置 disposed；之后的 start/setEnabled/事件全是空操作 */
  function dispose() {
    if (disposed) return false;
    stop();
    enabled = false;
    disposed = true;
    return true;
  }

  return {
    get enabled() { return enabled; },
    /** 图集静态目录：路由层按它读文件，和 snapshot().atlas.version 是同一个来源 */
    get atlasDir() { return dir; },
    setEnabled,
    onSessionEvent,
    tick,
    input,
    feature,
    featureClear,
    syncFeatures,
    suppressMood,
    snapshot,
    start,
    stop,
    dispose,
  };
}
