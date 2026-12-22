/**
 * 宿主侧运行时接线（P1 / W3a）
 *
 * 唯一职责是一条链：
 *   DSH session 事件 → core/session-fold 的六档 fold → core/life 的单写者状态 → core/intent 的意图
 *
 * 边界（与 ADR-001 §4 一致）：
 *   · 只在宿主内存里算：不写存档、不写文件、不 import dsh-pet、不发 /anim、不渲染。
 *   · 时间全部来自注入的 now()（只有默认值是 Date.now）；core/ 里不出现墙钟。
 *   · 创建时默认关闭，只认 initialEnabled / env DSH_GAMES_RUNTIME === '1'；
 *     产品层的开关注在 lib/index.js——R2/T23 起默认传 true（settings.runtime !== 'off'），
 *     即"旧档没有字段也开启，只有显式 off 才回退旧引擎"。env '1' 仍可强制打开。
 *     关闭时：
 *       - 不排 100ms 定时器；
 *       - snapshot() 只回 { ok, enabled:false, reason }；
 *       - 但 session 事件仍会折叠进内存（只处理 fold 认得的低频事件，未知事件直接返回，
 *         不做任何分配）——这样 setEnabled(true) 时立刻就有当前工作态可用。
 *     关闭路径没有定时器、不写文件、不碰 /state 与宠物，所以旧回退行为与以前一致。
 *     （创建时仍会只读一次图集/角色档案/构建信息，这是构造期快照，不是每条请求的 IO。）
 *   · 开关本身只改内存；/runtime/enable 的持久化由路由层写 settings 后走现有 persist()。
 *   · 用户输入 click / feed / pose：pose 只改 LifeState.screen（core/life 的 pose/set 纯事件），
 *     位置仍由宿主唯一写者维护，客户端拿到的永远是下一次 snapshot。
 *
 * 生命周期：start()/stop() 可重入；dispose() 之后一切调用都是空操作（插件卸载只发生一次）。
 * 事件监听由宿主（lib/index.js 的 ctx.effect）注册/解绑，本模块不持有订阅。
 */
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DIRECT_EAT_ACTION, createLife, FEATURE_KINDS, reduce, tick as tickLife } from '../core/life.js';
import { deriveIntent } from '../core/intent.js';
import { createSessionState, foldSession, workSnapshot } from '../core/session-fold.js';
import { character } from './character.js';

/** 只读图集前缀：客户端拿 `snapshot().atlas.base` 拼 `<base>/<file>` */
export const ATLAS_BASE = '/sharkpig-games/runtime/atlas';
/** 默认静态目录：包内 assets/pet/atlas（由 scripts/install-atlas.mjs 装入页图） */
export const DEFAULT_ATLAS_DIR = fileURLToPath(new URL('../assets/pet/atlas', import.meta.url));
/** 包根：角色档案里的 display.atlas 是相对它的路径（R4.5 角色 → 图集注册表） */
const PACKAGE_ROOT = fileURLToPath(new URL('../', import.meta.url));
/** 一拍 100ms：只推进生活状态，不做任何渲染 */
const BEAT_MS = 100;
/** 食物叠层默认时长：覆盖一整段进食（与 core/life 的 meal 6s 对齐） */
const OVERLAY_MS = 6000;
/** 气泡默认时长 / 夹取区间：太短看不清，太长会压住别的动作反馈。 */
const SPEECH_MS = 4000;
const SPEECH_MIN_MS = 500;
const SPEECH_MAX_MS = 15000;
/** 单条气泡最多 120 字（按 Unicode 码点算，别把 emoji 切成半个）。 */
const SPEECH_MAX_CHARS = 120;
/** 客户端构建信息（SPEC-C8）：由 scripts/build-client.mjs 生成，宿主只读不写。 */
const CLIENT_BUILD_FILE = fileURLToPath(new URL('./client-build.json', import.meta.url));
const CLIENT_FILE = fileURLToPath(new URL('./client.js', import.meta.url));
/** 图集没有 sourceSize 时的默认源尺寸（与当前角色页图同一比例）。 */
const DEFAULT_SOURCE_WIDTH = 640;
const DEFAULT_SOURCE_HEIGHT = 360;
const SCALE_MIN = 0.5;
const SCALE_MAX = 2;

/** 开关只认 `'1'`（与文档一致；`'true'` 之类的宽容会让"默认关闭"变得不可预测） */
function envEnabled() {
  return process.env.DSH_GAMES_RUNTIME === '1';
}

/**
 * 读客户端构建信息（SPEC-C8 / ADR-002 §2.3）。
 *
 * `ok` 只表示"client-build.json 的 fileSha256 与 lib/client.js 的字节一致"，
 * 是给客户端自检和诊断看的**事实**，不是写入门禁——旧 bundle 仍然可以拖拽（SPEC-C9）。
 * 读不到/坏掉一律回退 `{ id: 'dev', ok: false }`，不能让缺文件把宿主卡死。
 */
function readClientBuild() {
  try {
    const raw = JSON.parse(readFileSync(CLIENT_BUILD_FILE, 'utf8'));
    const id = typeof raw.id === 'string' && raw.id ? raw.id : 'dev';
    const want = typeof raw.fileSha256 === 'string' ? raw.fileSha256.trim().toLowerCase() : '';
    const actual = createHash('sha256').update(readFileSync(CLIENT_FILE)).digest('hex');
    return { id, ok: !!want && want === actual };
  } catch {
    return { id: 'dev', ok: false };
  }
}

/** 测试可注入 buildInfo；没注入就按文件现读（每次创建只读一次）。 */
function resolveBuild(buildInfo) {
  if (!buildInfo || typeof buildInfo !== 'object') return readClientBuild();
  return {
    id: typeof buildInfo.id === 'string' && buildInfo.id ? buildInfo.id : 'dev',
    ok: buildInfo.ok === true,
  };
}

/**
 * 存档里的姿态：只有 `v === 2` 且 x/y/flip 合法才算"用户摆过"。
 * 返回 null 表示未落定（settled=false），调用方用默认位置。
 */
function savedPoseOf(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.v !== 2) return null;
  if (!Number.isFinite(raw.x) || !Number.isFinite(raw.y)) return null;
  let flip;
  if (typeof raw.flip === 'boolean') flip = raw.flip;
  else if (raw.flip === 1 || raw.flip === -1) flip = raw.flip === -1;   // -1 = 镜像
  else return null;
  return { x: raw.x, y: raw.y, flip };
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
 * mood 对应 forced faint（昏迷 sleep）；moodFull 对应 forced full（好饱循环）。
 */
const SYNCED_FEATURES = ['focus', 'pause', 'break', 'dnd', 'mood', 'moodFull'];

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
 * 候选图集目录是否可用：至少 atlas.json 可读。
 * 只判「读得到」——内容坏了由 atlasInfo() 自己回落 version=1 / 640x360，不在这里重复校验。
 */
function hasAtlasFile(dir) {
  try {
    readFileSync(join(dir, 'atlas.json'));
    return true;
  } catch {
    return false;
  }
}

/**
 * 解析图集目录（R4.5 角色 → 图集的配置注册表），优先级：
 *   1. 显式 atlasDir（宿主把 env DSH_GAMES_ATLAS_DIR 从这里传进来）；
 *   2. 角色档案 display.atlas（相对包根）；
 *   3. 包内默认 assets/pet/atlas。
 * 候选目录必须至少有可读的 atlas.json；不可用就回退默认并记一条日志，绝不抛异常。
 */
function resolveAtlasDir(explicitDir, profile, say) {
  const fallback = DEFAULT_ATLAS_DIR;
  if (explicitDir) {
    const dir = String(explicitDir);
    if (hasAtlasFile(dir)) return dir;
    say('图集目录不可用（显式 atlasDir=' + dir + '），回退默认 ' + fallback);
    return fallback;
  }
  const raw = profile && profile.display ? profile.display.atlas : null;
  // 第二道防线：character.js 已校验；这里再挡一次 `..`/绝对路径，避免未来别的入口直接塞档案。
  const rel = typeof raw === 'string' ? raw.trim() : '';
  const safe = !!rel && !rel.includes('..') && !/^[a-zA-Z]:/.test(rel)
    && !rel.startsWith('/') && !rel.startsWith('\\');
  if (safe) {
    const dir = resolve(PACKAGE_ROOT, rel);
    if (hasAtlasFile(dir)) return dir;
    say('图集目录不可用（character.display.atlas=' + rel + '），回退默认 ' + fallback);
    return fallback;
  }
  // 没有配置（旧档案）直接用默认；配置非法时 character.js 已归一成默认，这里通常走不到。
  if (raw !== null && raw !== undefined) {
    say('character.display.atlas 非法（' + String(raw) + '），回退默认 ' + fallback);
  }
  return fallback;
}

/**
 * @param {object} [options]
 * @param {() => number} [options.now] 注入时钟（测试给固定序列）
 * @param {(message: string) => void} [options.log] 宿主日志
 * @param {string|null} [options.atlasDir] 显式图集静态目录（优先于角色档案；null 时用 display.atlas，再回退默认）
 * @param {boolean|null} [options.initialEnabled] 宿主持久化开关（settings.runtime === 'canvas'）；env 仍可强制打开
 * @param {() => {phase?:string, dnd?:boolean, moodCode?:string, moodForced?:boolean}} [options.facts]
 *   宿主事实（番茄钟相位/勿扰/强制情绪）；syncFeatures() 用它重建功能层
 * @param {{ id?: string, ok?: boolean }|null} [options.buildInfo] 测试注入的构建信息（默认读 lib/client-build.json）
 * @param {{ x?: number, y?: number, flip?: boolean|number, v?: number }|null} [options.pose]
 *   settings.pose 原样传入：只有 v===2 且数值合法才 settled=true 并沿用 x/y（ADR-002 §2.2）
 * @param {(enabled: boolean) => void} [options.onEnabledChange]
 *   开关**真正变化**时回调一次（同值不回调）；回调异常只记日志，不影响开关本身。
 *   宿主用它启停旧引擎（R2/T21）。也可事后用 `runtime.onEnabledChange(cb)` 订阅。
 * @returns {{
 *   enabled: boolean, atlasDir: string,
 *   setEnabled: (value: boolean) => boolean,
 *   onEnabledChange: (cb: (enabled: boolean) => void) => () => void,
 *   onSessionEvent: (session: object, event: object) => boolean,
 *   tick: (nowMs?: number) => object,
 *   input: (payload: { type: string, key?: string }) => object,
 *   overlay: (rec: { kind: string, key: string, ms?: number } | null) => object,
 *   say: (text: string, ms?: number) => object,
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
  buildInfo = null, pose = null, onEnabledChange: onEnabledChangeOption = null,
} = {}) {
  const clock = typeof now === 'function' ? now : () => Date.now();
  const logLine = typeof log === 'function' ? log : () => {};
  const profile = character();
  // R4.5：显式 atlasDir（env 覆盖）> character.display.atlas > 默认图集；目录不可用只记日志、不抛。
  const dir = resolveAtlasDir(atlasDir, profile, logLine);

  let fold = createSessionState();
  let enabled = initialEnabled === true || envEnabled();
  let timer = null;
  let disposed = false;
  let featureSig = null;
  let suppressedMoodCode = '';   // /mood/stop 只压住「当时的 code」，code 一变自动恢复
  /**
   * 当前叠加层（R4.1）：{ kind, key, at, until } 或 null。
   * 只服务渲染提示，不参与 intent；过期值由 tick()/snapshot() 惰性清掉，
   * 因此任何路径都不会把过期值发给客户端。
   */
  let overlayRec = null;
  /**
   * 当前气泡（R5）：{ text, at, until } 或 null。
   * 与 overlayRec 同一套惰性过期：tick()/snapshot() 到 until 即清，
   * 关闭/卸载时一并清空，客户端永远不会收到过期气泡。
   */
  let speechRec = null;
  const factsProvider = typeof facts === 'function' ? facts : null;
  /** 开关变化的订阅者（宿主用来启停旧引擎）；Set 允许重复订阅/退订 */
  const enabledListeners = new Set(typeof onEnabledChangeOption === 'function' ? [onEnabledChangeOption] : []);

  /**
   * 广播开关变化。顺序上先完成状态迁移再回调，订阅者读到的 enabled 一定是新值。
   * 单个回调抛错不能把开关带坏（宿主里那是旧导演的启停，失败要能降级成"只有新运行时"）。
   */
  function emitEnabledChange() {
    for (const fn of Array.from(enabledListeners)) {
      try { fn(enabled); } catch (e) {
        logLine('onEnabledChange 回调失败：' + String((e && e.message) || e));
      }
    }
  }

  // 图集信息：version（旧契约）+ sourceSize（尺寸唯一来源）。按 mtime 缓存；
  // 文件缺失/坏掉回落 version=1、source 640x360（"没有就默认"）。
  const atlasCache = {
    at: -1,
    info: { version: 1, sourceWidth: DEFAULT_SOURCE_WIDTH, sourceHeight: DEFAULT_SOURCE_HEIGHT },
  };
  function atlasInfo() {
    try {
      const file = join(dir, 'atlas.json');
      const mtime = statSync(file).mtimeMs;
      if (mtime !== atlasCache.at) {
        const raw = JSON.parse(readFileSync(file, 'utf8'));
        const v = Number(raw && raw.version);
        const size = Array.isArray(raw && raw.sourceSize) ? raw.sourceSize : [];
        const w = Number(size[0]);
        const h = Number(size[1]);
        atlasCache.info = {
          version: Number.isFinite(v) && v > 0 ? v : 1,
          sourceWidth: Number.isFinite(w) && w > 0 ? w : DEFAULT_SOURCE_WIDTH,
          sourceHeight: Number.isFinite(h) && h > 0 ? h : DEFAULT_SOURCE_HEIGHT,
        };
        atlasCache.at = mtime;
      }
      return atlasCache.info;
    } catch {
      return atlasCache.info;
    }
  }

  // ── 尺寸只有一个来源（SPEC-C6 / ADR-002 §2.1）────────────────────────────
  // petWidth 来自角色档案；scale = petWidth / 图集源宽，夹 0.5..2。只在创建时算一次。
  const atlas = atlasInfo();
  const rawPetWidth = Number(profile && profile.display && profile.display.petWidth);
  const petWidth = Number.isFinite(rawPetWidth) && rawPetWidth > 0 ? rawPetWidth : 420;
  const display = {
    sourceWidth: atlas.sourceWidth,
    sourceHeight: atlas.sourceHeight,
    petWidth,
    scale: Math.max(SCALE_MIN, Math.min(SCALE_MAX, petWidth / atlas.sourceWidth)),
  };
  const build = resolveBuild(buildInfo);

  // ── 姿态初值（ADR-002 §2.2）──────────────────────────────────────────────
  // 存档 v===2 且合法 → settled=true 且用存档位置；否则 settled=false 用默认位置。
  const saved = savedPoseOf(pose);
  let settled = !!saved;
  let life = createLife({
    now: clock(),
    screen: saved
      ? { x: saved.x, y: saved.y, scale: display.scale, flip: saved.flip }
      : { x: 0.5, y: 0.92, scale: display.scale, flip: false },
  });
  let intent = deriveIntent(life);

  /** 快照里的功能层（只读投影；关闭时不出现，保持旧契约逐字节不变） */
  function featureView() {
    return Object.keys(life.features || {}).sort().map((kind) => {
      const rec = life.features[kind] || {};
      return { kind, at: rec.at || 0, until: rec.until || 0 };
    });
  }

  /**
   * R4.2 睡意 zzz（多层合成的快照侧）：吃的时候还困着/勿扰，才叠 zzz。
   * 判定完全按当前投影：正在吃（背身 eat 或正面张嘴接食），且功能层里仍有 forced mood
   * （mood=昏迷 / moodFull=好饱）或 dnd（勿扰）——沿用 R4.2 对「吃时仍在强制状态」的 zzz 约定。
   * 每次快照实时算，不排定时器、不新增可写状态；at 用宿主时钟（本次快照时刻）。
   * 不满足时返回空数组：字段始终存在（仅 enabled）；关闭时整份快照仍只有三个字段。
   */
  function effectView(nowMs) {
    if (!intent || (intent.action !== 'eat' && intent.action !== DIRECT_EAT_ACTION)) return [];
    const features = life.features || {};
    if (!features.mood && !features.moodFull && !features.dnd) return [];
    return [{ kind: 'zzz', at: nowMs }];
  }

  /**
   * 当前有效的叠加层；到 until 即清空并返回 null。
   * tick 与 snapshot 共用：10Hz 轮询即使夹在两次 tick 之间，也不会发出过期值。
   */
  function overlayView(t) {
    if (overlayRec && t >= overlayRec.until) overlayRec = null;
    return overlayRec ? { ...overlayRec } : null;
  }

  /** 写入一条叠加层记录（内部）；at/until 都用宿主时钟。 */
  function applyOverlay(kind, key, ms) {
    const t = clock();
    overlayRec = { kind, key, at: t, until: t + ms };
  }

  /** 当前有效气泡；到 until 即清空并返回 null（与 overlayView 同语义）。 */
  function speechView(t) {
    if (speechRec && t >= speechRec.until) speechRec = null;
    return speechRec ? { ...speechRec } : null;
  }

  /** 只读快照：关闭时只有三个字段，别把 intent/pose/build 泄给旧客户端 */
  function snapshot() {
    if (!enabled) return { ok: true, enabled: false, reason: 'disabled' };
    const nowMs = clock();
    return {
      ok: true,
      enabled: true,
      rev: intent.rev,
      serverNow: nowMs,
      intent,
      features: featureView(),
      // R4.2：只可能是 [{kind:'zzz', at}]（吃 + 困/勿扰）或 []；每拍实时算，不落状态。
      effects: effectView(nowMs),
      // R4.1：只可能是 {kind:'food', key, at, until} 或 null；过期已在 overlayView 清掉。
      overlay: overlayView(nowMs),
      // R5：只可能是 {text, at, until} 或 null；关闭时整份快照仍只有三个字段。
      speech: speechView(nowMs),
      // build.ok/id 只用于客户端自检（旧 bundle 只 reload 一次/不挂载），不做写入门禁。
      build: { id: build.id, ok: build.ok },
      display: { ...display },
      pose: {
        x: life.screen.x,
        y: life.screen.y,
        // 永远等于 display.scale：pose/set 不接受 scale（SPEC-C6 / ADR-002 §2.1）
        scale: display.scale,
        flip: life.screen.flip,
        settled,
      },
      atlas: { base: ATLAS_BASE, version: atlasInfo().version },
    };
  }

  /**
   * 一拍：先给环境演出一个机会，再推进时钟/行走/到期收尾，最后重算意图。
   * 时间由调用方给（定时器传 now()，测试传固定序列）。
   */
  function tick(nowMs) {
    if (disposed) return intent;
    // 宿主事实可能在两次 1s 调度之间才变（/feed、/feast/reward 里 reconcileMood 改 mood，
    // 或衰减跨过 full→ok/faint 阈值）：100ms 拍自己按事实重建一次长期功能层，
    // 不要让旧 mood 特征多滞留 1s。签名没变时 syncFeatures 只读一次 facts，不重启动作；
    // 一次性 click/meal/finish 不在 SYNCED_FEATURES 里，不会被这里清掉。
    syncFeatures();
    const t = Number.isFinite(Number(nowMs)) ? Number(nowMs) : clock();
    life = reduce(life, { type: 'ambient/request' }, t);
    life = tickLife(life, t);
    intent = deriveIntent(life);
    overlayView(t);   // 过期即清，别把旧叠层留在内存里
    speechView(t);    // 气泡同样惰性过期：下一份快照不会再发出来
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
   * pose 由客户端（拖拽结束 / 首次摆位）上报，只改 LifeState.screen 的 x/y/flip；
   * scale 是**尺寸配置**不是输入（SPEC-C6），这里一律忽略，快照永远回 display.scale。
   * 旧 bundle 没有 build / build 不对也照收（SPEC-C9：不能逼用户刷新页面）。
   * 非法输入返回 bad-input，不改状态；关闭时返回 disabled 快照。
   */
  function input(payload) {
    const type = payload && payload.type;
    if (type === 'pose') {
      if (!Number.isFinite(payload.x) || !Number.isFinite(payload.y)) {
        return { ...snapshot(), ok: false, reason: 'bad-input' };
      }
      if (disposed || !enabled) return snapshot();
      const nextPose = { x: payload.x, y: payload.y };
      if (typeof payload.flip === 'boolean') nextPose.flip = payload.flip;
      else if (payload.flip === 1) nextPose.flip = true;
      else if (payload.flip === -1) nextPose.flip = true;   // 与 core/life 的 -1 = 镜像一致
      const t = clock();
      life = reduce(life, { type: 'pose/set', pose: nextPose }, t);
      intent = deriveIntent(life);
      settled = true;   // 位置已被用户/首次摆位写定：之后客户端不再重复摆位
      return snapshot();
    }
    if (type !== 'click' && type !== 'feed') {
      return { ...snapshot(), ok: false, reason: 'bad-input' };
    }
    if (disposed || !enabled) return snapshot();
    const t = clock();
    // 点击走功能层（与 /click 路由同一层）：DND(userTouch 90) 开着时，新的点击
    // 也能按 preemptSame 打断它，保证渲染器点击始终有反馈。feed 仍走用户喂食语义。
    const direct = type === 'feed' && payload.mode === 'direct';
    const event = type === 'click'
      ? { type: 'feature/set', kind: 'click', restart: true }
      : { type: 'user/feed', ...(direct ? { mode: 'direct' } : {}) };
    life = reduce(life, event, t);
    intent = deriveIntent(life);
    // R4.1：喂食成功时叠食物图（key 非空字符串）；click/pose 语义不变，也不清叠层。
    if (type === 'feed' && typeof payload.key === 'string' && payload.key) {
      applyOverlay('food', payload.key, OVERLAY_MS);
    }
    return snapshot();
  }

  /**
   * 设置/清除渲染叠加层（R4.1）。目前只允许 kind='food'：
   *   overlay({ kind:'food', key:'snack.corn', ms? }) → { kind, key, at: now, until: now+ms }
   *   overlay(null) 清除；非法 kind / 空 key 忽略（不改状态，返回 bad-input）。
   * ms 缺省 6000；负数按 0 处理（立刻过期）。关闭时返回不可见的 disabled 快照。
   */
  function overlay(rec) {
    if (disposed || !enabled) return snapshot();
    if (rec === null || rec === undefined) {
      overlayRec = null;
      return snapshot();
    }
    if (!rec || typeof rec !== 'object' || rec.kind !== 'food'
      || typeof rec.key !== 'string' || !rec.key) {
      return { ...snapshot(), ok: false, reason: 'bad-input' };
    }
    let ms = OVERLAY_MS;
    if (rec.ms !== undefined && rec.ms !== null) {
      const n = Number(rec.ms);
      if (Number.isFinite(n)) ms = Math.max(0, n);
    }
    applyOverlay('food', rec.key, ms);
    return snapshot();
  }

  /**
   * 走位（R67）：把二维目标 + 时长交给 core 的 walk/to，客户端演 walk 片段。
   * 只服务「放桌上」这类宿主发起的位移；不写尺寸、不做实例判定。
   * x/y 非数字 → bad-input；ms 夹 200..10000，缺省 1500。
   */
  function walkTo(target) {
    if (disposed || !enabled) return snapshot();
    const x = Number(target && target.x);
    const y = Number(target && target.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      return { ...snapshot(), ok: false, reason: 'bad-input' };
    }
    let ms = 1500;
    if (target && target.ms !== undefined && target.ms !== null) {
      const n = Number(target.ms);
      if (Number.isFinite(n)) ms = Math.max(200, Math.min(10000, n));
    }
    life = reduce(life, { type: 'walk/to', x, y, ms }, clock());
    intent = deriveIntent(life);
    settled = true;
    return snapshot();
  }

  /**
   * 说一句（R5）：写入快照里的 speech，由客户端画成头顶气泡。
   *   · text 先 trim；空/非字符串 → bad-input，不改已有气泡。
   *   · 超过 120 字截断（按码点，emoji 不会被切成半截）。
   *   · ms 缺省 4000，夹 500..15000；at 用宿主时钟，until = at + ms。
   *   · 关闭/卸载时是空操作，返回 disabled 快照（没有 speech 字段）。
   */
  function say(text, ms, image) {
    if (disposed || !enabled) return snapshot();
    const raw = typeof text === 'string' ? text.trim() : '';
    if (!raw) return { ...snapshot(), ok: false, reason: 'bad-input' };
    const clipped = Array.from(raw).slice(0, SPEECH_MAX_CHARS).join('');
    let duration = SPEECH_MS;
    if (ms !== undefined && ms !== null) {
      const n = Number(ms);
      if (Number.isFinite(n)) duration = Math.max(SPEECH_MIN_MS, Math.min(SPEECH_MAX_MS, n));
    }
    const at = clock();
    // R71 配图：只接受本站 /sharkpig-games/meme/ 路径，避免气泡里被塞外链/脚本。
    const pic = typeof image === 'string' && /^\/sharkpig-games\/meme\/[^"'<>\\]+\.png$/.test(image) ? image : '';
    speechRec = { text: clipped, at, until: at + duration, ...(pic ? { image: pic } : {}) };
    return snapshot();
  }

  /**
   * 功能动作：番茄钟/食堂/勿扰/点击/情绪等宿主事件 → core/life 的 feature 覆盖层。
   * kind 只认 core/life 的固定映射（focus/break/pause/finish/meal/directMeal/dnd/click/mood/moodFull），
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
   * 按宿主事实重建长期功能层（focus/pause/break/dnd/mood/moodFull）。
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
    if (f.moodForced && f.moodCode !== suppressedMoodCode) {
      // 图集里 sleep 的 label 是「状态-昏迷-循环」：只有 faint 该用它。
      // 好饱是另一套素材（状态-好饱-循环），必须走独立 feature，否则会被播成晕倒；
      // 未知 code 仍按旧行为落到 mood（sleep），保持兼容。
      desired.add(f.moodCode === 'full' ? 'moodFull' : 'mood');
    }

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
      logLine('runtime tick 失败：' + String((e && e.message) || e));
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

  /** 只改内存开关；打开时顺带起 timer，关闭时停掉。真正变化才通知订阅者（幂等）。 */
  function setEnabled(value) {
    if (disposed) return enabled;
    const next = value === true;
    if (next === enabled) return enabled;   // 没有变化：不重复启停、不重复回调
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
      overlayRec = null;   // 关闭期间没有画面；重开不复活旧叠层
      speechRec = null;    // 气泡同理：关闭再打开不能补发上一句
      stop();
    }
    logLine('runtime ' + (next ? '已启用' : '已停用'));
    emitEnabledChange();   // 状态迁移完成后再通知：宿主在回调里读到的 enabled 已是新值
    return enabled;
  }

  /** 订阅开关变化；返回退订函数。回调异常同样只记日志。 */
  function onEnabledChange(cb) {
    if (typeof cb !== 'function') return () => {};
    enabledListeners.add(cb);
    return () => { enabledListeners.delete(cb); };
  }

  /** 清 timer、关开关、置 disposed；之后的 start/setEnabled/事件全是空操作 */
  function dispose() {
    if (disposed) return false;
    stop();
    enabled = false;
    disposed = true;
    overlayRec = null;
    speechRec = null;
    enabledListeners.clear();   // 实例没了就不再通知（旧引擎的收尾由宿主显式做）
    return true;
  }

  return {
    get enabled() { return enabled; },
    /** 图集静态目录：路由层按它读文件，和 snapshot().atlas.version 是同一个来源 */
    get atlasDir() { return dir; },
    setEnabled,
    onEnabledChange,
    onSessionEvent,
    tick,
    input,
    walkTo,
    overlay,
    say,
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
