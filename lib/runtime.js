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
import { createLife, reduce, tick as tickLife } from '../core/life.js';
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
 * @param {object} [options]
 * @param {() => number} [options.now] 注入时钟（测试给固定序列）
 * @param {(message: string) => void} [options.log] 宿主日志
 * @param {string|null} [options.atlasDir] 图集静态目录（默认包内 assets/pet/atlas；开发可指工作目录）
 * @param {boolean|null} [options.initialEnabled] 宿主持久化开关（settings.runtime === 'canvas'）；env 仍可强制打开
 * @returns {{
 *   enabled: boolean, atlasDir: string,
 *   setEnabled: (value: boolean) => boolean,
 *   onSessionEvent: (session: object, event: object) => boolean,
 *   tick: (nowMs?: number) => object,
 *   input: (payload: { type: string }) => object,
 *   snapshot: () => object,
 *   start: () => boolean, stop: () => boolean, dispose: () => boolean,
 * }}
 */
export function createRuntime({ now = () => Date.now(), log = () => {}, atlasDir = null, initialEnabled = null } = {}) {
  const clock = typeof now === 'function' ? now : () => Date.now();
  const say = typeof log === 'function' ? log : () => {};
  const dir = atlasDir ? String(atlasDir) : DEFAULT_ATLAS_DIR;

  let life = createLife({ now: clock() });
  let fold = createSessionState();
  let intent = deriveIntent(life);
  let enabled = initialEnabled === true || envEnabled();
  let timer = null;
  let disposed = false;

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

  /** 只读快照：关闭时只有三个字段，别把 intent/pose 泄给旧客户端 */
  function snapshot() {
    if (!enabled) return { ok: true, enabled: false, reason: 'disabled' };
    return {
      ok: true,
      enabled: true,
      rev: intent.rev,
      serverNow: clock(),
      intent,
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
    life = reduce(life, { type: type === 'click' ? 'user/click' : 'user/feed' }, t);
    intent = deriveIntent(life);
    return snapshot();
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
    } else {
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
    snapshot,
    start,
    stop,
    dispose,
  };
}
