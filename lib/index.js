import { readFile } from 'node:fs/promises';
/**
 * dsh-pet-games · 宿主侧（P1：番茄钟，做进宠物里）
 *
 * 原则：
 *   · 不碰 dsh-pet 的代码，只用它的公开 HTTP 接口驱动宠物
 *   · 控制入口是宠物自己的右键菜单（/menu/item + /menu/events）
 *   · 专注时用 /lock 占住宠物（随机动作停摆），循环播「番茄钟-站岗」
 *   · 倒计时由前端小挂件渲染，宿主只给 endsAt（绝对时间戳），前端本地每秒算
 *
 * 对外路由 /sharkpig-games/*：
 *   GET  /state    → phase / endsAt / 库存
 *   POST /start {focusSec?} | /pause | /resume | /abandon | /skip
 *   POST /settings {focusSec, shortBreakSec, longBreakSec, longEvery}
 */

import { copyFileSync, existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Lifecycle } from './lifecycle.js';
import {
  CATALOG, FEED_VALUE, RARITY_LABEL, RARITY_ORDER, WHEEL, MEAL_TOKEN_MAX,
  pick, maySay, dayKey, activeStreak, ensureDay, hhmmOf, normalizeIssueAt, minutesOf,
  nextIssueAt, planMealIssue, rollReward, markUnlocked,
} from '../core/economy.js';
import {
  DSH_HOME, STATE_FILE, BACKUP_DIR, BACKUP_KEEP,
  defaultState, loadState, listBackups, backupNow, saveState,
} from './save.js';
import { createPoseEngine } from './pose.js';
import { createRouteHandler } from '../adapters/dsh/routes.js';
import { createPetBridge, PET_ROUTE } from './pet.js';
import {
  MOOD_LABEL, MOOD_FORCED,
  resolveMood, reconcileMood,
  quietHourValue, mutterGate,
} from '../core/mood.js';
import {
  clampFocusSec, remainMsOf, startFocusState, pauseFocusState, pausedTooLong, resumeFocusState,
  abandonFocusState, completeFocusState, focusExpired, sleepGapShift, undoAbandonState,
} from '../core/pomodoro.js';
import { decayCanteen, canFeed, applyFeed, FULL_GUARD, DECAY_MIN_PER_POINT } from '../core/canteen.js';
import { recordRound } from '../core/progress.js';
import { MOOD_SAY, planMoodSay, nextMutterClock, planMutter } from '../core/lines.js';
import { applyReward } from '../core/stock.js';
import { settingsPatch } from '../core/settings.js';
import { exchangePlan, wheelPlan } from '../core/wheel.js';

export const name = 'sharkpig-games';
export const inject = ['webServer'];

const ROUTE = '/sharkpig-games';

/**
 * 构建指纹（SPEC-C2）：把本文件与 client.js 的**内容 hash** 暴露到 /state.debug.build。
 * 测试脚本拿它和仓库里的文件比对：不相等 ⇒ 这次跑的根本不是仓库这版代码，必须判红。
 * 以前的问题正是"改了代码、测的是内存里旧的那份、报绿"。
 */
const SELF_FILE = fileURLToPath(import.meta.url);
const CLIENT_FILE = join(dirname(SELF_FILE), 'client.js');
function hashFile(p) {
  try {
    const buf = readFileSync(p);
    return {
      hash: createHash('sha256').update(buf).digest('hex').slice(0, 16),
      bytes: buf.length,
      at: Math.round(statSync(p).mtimeMs),
    };
  } catch {
    return { hash: '', bytes: 0, at: 0 };
  }
}
/**
 * 构建指纹分两种，语义不同，别混：
 *   · index —— **模块加载那一刻**的字节。它证明"正在跑的宿主代码就是这些字节"，
 *     所以必须在模块求值时算一次，不能在请求时算（那样只能证明磁盘上的文件，证不了内存里的代码）。
 *   · client —— **当前会被下发给浏览器的**字节。客户端脚本是每次请求从磁盘读的，
 *     所以按 mtime 缓存、在请求时算才是正确语义（模块加载时算会永远停在进程启动那一版）。
 * 2026-11-27 实测踩坑：client 用模块加载时算，改完 client.js 后线上自报永远是旧 hash，
 * deploy 的构建自证必然失败，只能靠重启 dsh web 才能通过 —— 那是把"重启"当创可贴。
 */
const BUILD = { index: hashFile(SELF_FILE) };
// 拆分后宿主逻辑还散在这几个模块里：它们同样必须能自证"线上跑的就是仓库这版"，
// 否则会出现"pet.js 改了、部署没换、测试却全绿"这种事故。模块求值时算一次即可（加载语义）。
// 键 = 文件名（deploy.ps1 按 basename 与仓库对账），值 = 相对 lib/ 的路径。
// 纯业务层在 core/，所以这里既有 lib/ 自己的模块，也有 ../core/ 的两个。
const MODULE_FILES = {
  'lifecycle.js': 'lifecycle.js',
  'mood.js': '../core/mood.js',
  'economy.js': '../core/economy.js',
  'save.js': 'save.js',
  'pose.js': 'pose.js',
  'pet.js': 'pet.js',
  'routes.js': '../adapters/dsh/routes.js',
};
const MODULE_HASHES = Object.fromEntries(
  Object.entries(MODULE_FILES).map(([n, p]) => [n, hashFile(join(dirname(SELF_FILE), p)).hash]),
);
let clientBuildCache = { at: -1, info: null };
function clientBuild() {
  try {
    const mtime = Math.round(statSync(CLIENT_FILE).mtimeMs);
    if (clientBuildCache.info && clientBuildCache.at === mtime) return clientBuildCache.info;
    const info = hashFile(CLIENT_FILE);
    clientBuildCache = { at: mtime, info };
    return info;
  } catch {
    return { hash: '', bytes: 0, at: 0 };
  }
}
const buildSnapshot = () => ({ index: BUILD.index, client: clientBuild(), modules: MODULE_HASHES });

const OWNER = '🐷 鲨猪';

/**
 * 进程级诊断（只读排障用，不参与任何判定）。
 *
 * 为什么放在 globalThis：热重载时模块作用域可能被重新求值，只有进程级按 Symbol 取到的对象
 * 才能跨实例累计。它回答的是一个历史上被猜了很久的问题——"旧实例的 apply/清理到底跑了没有"：
 *   · applies       本进程 apply 了几次（热重载一次 +1）
 *   · ctxDisposes   ctx.on('dispose') 触发了几次
 *   · effectCleanups ctx.effect 的清理函数跑了几次（长轮询的 abort 就在它里面）
 *   · pollers       当前登记在册的长轮询（id + 是否已 abort）；清理没跑的话旧条目会一直留着
 * 注意：它不是"存活判定"，存活只问 lib/lifecycle.js（SPEC-C1）。
 */
const DIAG = Symbol.for('dsh-pet-games.diag.v1');
/**
 * 进程级 HTTP 探针 + 旧实例熔断（排障用；带调用栈）。
 *
 * 背景（2026-11-27 实测定位）：热重载后进程里可能还留着**旧版本模块**的 pollClicks 循环。
 * 它跑的是老代码（用全局 fetch 长轮询 /menu/events），没有 life 检查，所以永远不会自己退出；
 * 它在宠物端不停重挂 waiter，而 MenuRegistry 是"谁先跑完谁读走（读即清空）"，于是每一次点击
 * 都可能被它吃掉（实测：老实例常驻时连点 30 次 30 次收不到；它有时排后时又碰巧能收到 →
 * 这就是"偶发"的来源）。
 *
 * 当前版本的点击轮询走 node:http 独立短连接（见 lib/pet.js 的 menuEventsOnce），**不会**用 fetch 打
 * /menu/events。所以本进程里任何"用 fetch 请求 /menu/events"的调用，都必然来自旧版本残留代码：
 * 把它永久挂起（不发出请求、也不结算）即可让那些僵尸循环再也挂不上 waiter。
 * 这不是存活判定（存活只问 lib/lifecycle.js，SPEC-C1），只是给"上一个版本的我"断电。
 */
const FETCH_WATCH = Symbol.for('dsh-pet-games.fetchwatch.v1');
const FETCH_GUARD_VERSION = 2;   // 换逻辑时必须 +1，否则旧模块装的 wrapper 会被沿用（踩过）
function watchMenuEventsCalls() {
  let w = globalThis[FETCH_WATCH];
  if (!w || typeof w !== 'object') {
    w = { hits: 0, blocked: 0, lastAt: 0, samples: [] };
    Object.defineProperty(globalThis, FETCH_WATCH, { value: w, configurable: true, writable: true, enumerable: false });
  }
  if (typeof w.hits !== 'number') w.hits = 0;
  if (typeof w.blocked !== 'number') w.blocked = 0;
  if (!Array.isArray(w.samples)) w.samples = [];
  const isEvents = (u) => {
    try { return String(u).includes('/menu/events'); } catch { return false; }
  };
  if (typeof globalThis.fetch === 'function' && globalThis.fetch.__spgGuardVersion !== FETCH_GUARD_VERSION) {
    const orig = globalThis.fetch;
    const wrapped = function (url, opts) {
      if (isEvents(url)) {
        w.lastAt = Date.now();
        if (w.blocked === 0) {
          // 只在第一次留证据：这是旧版本模块的 pollClicks（当前版本走独立短连接，不用 fetch）
          w.hits++;
          try { w.samples.push(new Error('trace').stack.split('\n').slice(2, 7).join(' << ')); } catch { /* ignore */ }
          if (w.samples.length > 4) w.samples.shift();
        }
        w.blocked++;
        return new Promise(() => {});   // 永不结算：旧循环停在 await 上，再也挂不上 waiter
      }
      return orig.call(this, url, opts);
    };
    wrapped.__spgGuardVersion = FETCH_GUARD_VERSION;
    globalThis.fetch = wrapped;
  }
  return w;
}
function diag() {
  let d = globalThis[DIAG];
  if (!d || typeof d !== 'object') {
    d = { applies: 0, ctxDisposes: 0, effectCleanups: 0, pollStarts: 0, listenerAdds: 0, listenerRemoves: 0, pollers: new Set() };
    Object.defineProperty(globalThis, DIAG, { value: d, configurable: true, writable: true, enumerable: false });
  }
  // 旧代码版本留下的对象可能缺字段（热重载期间模块可能换版），补齐而不是崩
  if (!(d.pollers instanceof Set)) d.pollers = new Set();
  for (const k of ['applies', 'ctxDisposes', 'effectCleanups', 'pollStarts', 'listenerAdds', 'listenerRemoves']) {
    if (typeof d[k] !== 'number' || !Number.isFinite(d[k])) d[k] = 0;
  }
  return d;
}
const GOBBLE_ANIM = '进食-快吃'; // 裁掉开头 1.7 秒静止：走到就跟上转身，不站着发懵  // 背过身猛吃，所有食物通用
const PLACE_MODE_ENABLED = true; // 投放链路（走过去吃）暂不启用：位置协调 bug 太多         // 新素材装好后改 true

/**
 * 随时间衰减：每 X 分钟掉 1 点（0-100）
 * 参考 MiroPets（同类虚拟宠物）：饥饿 -2/小时 = 50 小时清空；我们略快，留出投喂的意义。
 *   satiety / thirst 都是 15 分钟/点 → 约 25 小时清空（≈ 每日 96 点消耗）
 * 按"每天 4-6 轮番茄钟 + 2 次饭点转盘"校准：5 轮 + 2 转盘 ≈ 196 点收入 vs 192 点消耗，基本打平。
 */
/** 低于这个值才开始喊饿/渴 */
const BEG_BELOW = 35;
/** 两次喊话的最小间隔（毫秒） */
const BEG_GAP_MS = 20 * 60000;
/** 太饱时拒绝投喂的阈值 */

const FEED_LINES_EAT = ['好吃！', '唔…香', '这口真不错', '再来一份也行'];
const FEED_LINES_DRINK = ['咕嘟咕嘟…', '好喝！', '解渴', '你也喝一口'];
const FEED_LINES_COFFEE = ['这个点还喝咖啡？那我陪你到几点', '喝完这杯，再撑一轮', '咖啡管够，我管陪着'];
const CANTEEN_REFUSE = ['吃不下了…', '再吃要撑死了', '等等，让我消化一下'];
const GUARD_REPLAY_MS = 9_800;   // 站岗素材 10.042s；1 秒量化的 tick 下会落在第 10 拍 = 10.0s（片尾前 42ms）
const MENU_REFRESH_MS = 30_000;


/** 给前端看的目录：补上数值与稀有度文案（FEED_VALUE 定义在下面，用函数延迟取） */
const catalogView = () =>
  Object.fromEntries(
    Object.entries(CATALOG).map(([k, v]) => [
      k,
      {
        ...v,
        rarityLabel: RARITY_LABEL[v.rarity] ?? '普通',
        value: FEED_VALUE[v.rarity] ?? 18,
      },
    ]),
  );


/** 按时段挑开场语：凌晨别喊"早上好"，深夜别喊"加油" */
function startLineFor(ts) {
  const h = new Date(ts || Date.now()).getHours();
  const pool =
    h < 6 ? ['这个点还在？我陪你一会儿', '凌晨了，小声点干活', '夜猫子，开始吧']
      : h < 11 ? ['早上好，开工', '早，今天第一轮', '清早适合做点难的']
        : h < 14 ? ['中午也别闲着', '吃完饭来一轮', '午休时间，正好']
          : h < 18 ? ['下午了，来一轮', '这个点最容易困，撑住', '下午茶时间——先做完再说']
            : h < 22 ? ['晚上好，来一轮', '今天的收尾，开始吧', '晚上安静，适合专注']
              : ['夜深了，这一轮做完就睡', '夜里的效率最高', '还醒着？那来一轮'];
  return pool[Math.floor(Math.random() * pool.length)];
}
const LINE_SUPERVISE = [
  '还剩 {m} 分钟',
  '过半了',
  '{m} 分钟，继续',
  '快到头了',
];
const LINE_DONE = ['搞定！奖励拿去', '干得漂亮，这是你的', '这轮完成，休息一下'];
const LINE_ABANDON = ['先歇着，{m} 分钟也不算白坐', '…行，下次再战', '那就先这样'];
const LINE_NOTHING = ['这轮啥也没捞着，下次加油', '运气不好，空手而归'];
const LINE_BONUS = ['塞不下那么多，这份直接进肚子了', '塞不下了，折算成饱食 +15'];

/** 喂食台词：咖啡有自己的一套，零食/饮料分开 */
function feedLineFor(item) {
  if (!item) return pick(FEED_LINES_EAT);
  if (item.kind === 'snack') return pick(FEED_LINES_EAT);
  const key = String(item.key || '');
  const isCoffee = /luckin|starbucks|coffee|咖啡/.test(key) || /瑞幸|咖啡/.test(String(item.name || ''));
  return pick(isCoffee ? FEED_LINES_COFFEE : FEED_LINES_DRINK);
}

const nowMs = () => Date.now();
const log = (m) => console.log('[sharkpig-games] ' + String(m));

// （mmss 已被删除：全文无调用点）

// ---------------------------------------------------------------- 插件主体

export function apply(ctx) {
  let state = loadState();

  // ── 单实例权威（SPEC-C1）──────────────────────────────────────────────
  // 必须在 apply 最早期创建：新实例一出现就取代旧实例，旧实例在飞的 tick/定时器会立刻拿到 false。
  // 全插件所有"门"（落盘、tick、菜单、点击、姿态投递）都只问 alive()。
  const life = new Lifecycle('spg');
  const alive = () => life.isActive();
  diag().applies++;
  watchMenuEventsCalls();
  // state 归属戳：写成字符串（旧版把对象身份令牌写进存档，JSON 里是 "{}"）
  state.__spgOwner = life.id;

  let lastMoodSay = { text: '', at: 0 };
  let moodWatchMiss = 0;
  let moodWaitRetry = null;
  let lastTickError = null;   // 最近一次 tick 异常（运行期健康度）
  let moodWatchDiag = null;
  const moodDiagCounts = { defer: 0, idleRepost: 0, backToPose: 0, reset: 0 };   // 分支计数（诊断）   // 看门狗诊断
  let actionBusyUntil = 0;
  let actionBusyName = '';
  function markAction(ms, name) {
    actionBusyUntil = Math.max(actionBusyUntil, nowMs() + ms);
    actionBusyName = name || '';
  }
  const actionBusy = () => nowMs() < actionBusyUntil;

  /** 强制状态下说一句；返回 { ok, reason, text } */
  async function moodSay(kind) {
    const mood = state.canteen && state.canteen.mood;
    // 存档里只存 {code, sinceAt}，forced 要按 code 判（不能读 mood.forced）
    if (!mood || !MOOD_FORCED[mood.code]) return { ok: false, reason: 'not-forced' };
    // 节流与选句在 core/lines.js（6 秒节流、不重复上一句）
    const plan = planMoodSay({ code: mood.code, kind, last: lastMoodSay, now: nowMs() });
    if (!plan.ok) return plan;
    lastMoodSay = { text: plan.text, at: nowMs() };
    if (port) void pet.say(port, plan.text, 3500);
    return { ok: true, text: plan.text, mood: mood.code };
  }
  // 新手礼包：第一次装好、库存还是空的时候给两份，避免"打开食堂什么都没有"
  if (!state.starterGranted) {
    state.starterGranted = true;
    if (!Object.keys(state.inventory || {}).length) {
      const commons = Object.keys(CATALOG).filter((k) => CATALOG[k].rarity === 'common');
      const gift = [];
      for (let i = 0; i < 2 && commons.length; i++) {
        const k = commons[Math.floor(Math.random() * commons.length)];
        state.inventory[k] = (state.inventory[k] ?? 0) + 1;
        markUnlocked(state, k);
        gift.push(CATALOG[k].name);
      }
      if (gift.length) console.log('[sharkpig-games] 新手礼包：' + gift.join('、'));
    }
    saveState(state, life);
  }
  let port = 0;
  let ticking = null;
  let lockTimer = null;
  let lastGuardPost = 0;
  let pendingFeed = false;   // 一次只允许一个投喂在飞行中（连点会绕过"太饱"判定）
// 点击链路诊断（/state.debug.clicks）：长轮询是否在跑、轮询了几次、收到过什么事件。
// purges = 接管/抢回队首时"注销+重注册"了几次；stolen = 被别的 waiter 先读走了几次。
const clickDiag = { running: false, polls: 0, events: 0, idleReplies: 0, purges: 0, stolen: 0, lastAt: 0, lastLabel: '', lastReason: '', trace: [], inflightNow: 0, inflightPeak: 0 };
// 「我是不是当前活动实例」只由 lib/lifecycle.js 的 Lifecycle 回答（SPEC-C1）。
// 旧的 disposed / instanceActiveHook / __spgInst / __spgSaveToken / __poseInst 已全部删除。
  // 宠物 HTTP 桥接（lib/pet.js）：petId / lockHandle / lastLockRenew / moodHoldLocked / lastPetError
  // 都收敛到桥接实例内，index 只通过 getter/setter 读写，避免出现第二份真相。
  const pet = createPetBridge({
    life,
    log,
    now: nowMs,
    settings: () => state.pomodoro,
    owner: OWNER,
    onEventInflight: (delta) => {
      clickDiag.inflightNow += delta;
      if (clickDiag.inflightNow > clickDiag.inflightPeak) clickDiag.inflightPeak = clickDiag.inflightNow;
    },
  });
  let lastAnimResult = null;
  let menuTimer = null;
  let menuSig = '';
  let pollAbort = null;

  const readPort = () => {
    port = typeof ctx.webServer?.port === 'number' ? ctx.webServer.port : 0;
  };
  readPort();
  if (!port) {
    // webServer 可能晚于插件启动就绪：持续重试，拿到为止
    let tries = 0;
    const retry = () => {
      readPort();
      if (port || tries++ > 60) return;
      const id = setTimeout(retry, 1000);
      if (typeof id.unref === 'function') id.unref();
    };
    const t = setTimeout(retry, 500);
    if (typeof t.unref === 'function') t.unref();
  }

  // 落盘一律经过这里：先确认自己仍是活动实例，再打归属戳（SPEC-B1 / SPEC-C1）
  const persist = () => {
    if (!alive()) return false;
    state.__spgOwner = life.id;
    return saveState(state, life);
  };
  /** 收尾落盘：只给"仍在位"的实例用，防止旧实例把过期状态盖回去 */
  const flush = () => {
    state.__spgOwner = life.id;
    return saveState(state, life, { force: true });
  };
  const P = () => state.pomodoro;

  // ---------------------------------------------------------------- P2 强制状态动画仲裁（宿主内存状态机）
  // idle → entering → looping（每 loopMs 重播）→ exiting → idle
  // 状态机本身在 lib/pose.js（createPoseEngine）；这里只注入它需要的只读运行时事实。
  const pose = createPoseEngine({
    pet,
    life,
    log,
    now: nowMs,
    port: () => port,
    pomodoroPhase: () => P() && P().phase,
    actionBusyUntil: () => actionBusyUntil,
    moodStateView: () => moodStateView(),
  });

  // 看门狗：dsh-pet 自己的点击回应/悬空等动画不走我们的锁，直接查它当前播的是哪段，
  // 发现被顶掉就立刻把姿态按回去（最多 1.2 秒的视觉误差）
  let moodWatchTimer = null;

    /** 统一的状态视图：存档里只有 {code,sinceAt}，forced/label 一律现算，避免内部调用拿到不完整对象 */
  function moodStateView() {
    const raw = state.canteen && state.canteen.mood;
    const code = (raw && raw.code) || 'ok';
    return {
      code,
      label: MOOD_LABEL[code] || '正常',
      forced: !!MOOD_FORCED[code],
      sinceAt: (raw && raw.sinceAt) || 0,
    };
  }

  // ---------------------------------------------------------------- P3 碎碎念时钟
  let nextMutterAt = 0;

  function initMutterClock() {
    nextMutterAt = nextMutterClock({ lastAt: state.canteen.lastMutterAt, now: Date.now() });
  }
  initMutterClock();

  /** 好饿/好渴才碎碎念：12–25 分钟一次、每小时 ≤3 次、23–07 静默、面板开着不说 */
  function maybeMutter(moodRes, nowT) {
    const s = P();
    // 到点/门禁/选句/记账全在 core/lines.js 的 planMutter 里
    const plan = planMutter({
      moodCode: moodRes && moodRes.code,
      phase: s.phase,
      dnd: !!(s.settings && s.settings.dnd),
      panelOpen: !!openAt,
      quiet: quietHourValue(new Date(nowT).getHours()),
      now: nowT,
      nextAt: nextMutterAt,
      recentLog: state.canteen.mutterLog || [],
      lastText: state.canteen.lastMutterText,
    });
    if (!plan.ok) {
      if (plan.nextAt) nextMutterAt = plan.nextAt;   // 小时上限：退避 5 分钟
      return;
    }
    const c = state.canteen;
    // 先落节流状态再说话：中途失败也不会下一 tick 重播
    c.lastMutterAt = plan.at;
    c.lastMutterText = plan.text;
    c.mutterLog = plan.log;
    nextMutterAt = plan.nextAt;
    persist();
    const withAnim = !(s.settings && s.settings.sound === false);
    void (async () => {
      await pet.say(port, plan.text, 5000);
      // settings.sound === false：照说，但不配动画
      if (withAnim) {
        markAction(2600, 'aftertaste');
        await pet.animByName(port, plan.anim);
      }
    })();
  }

  const remainMs = () => remainMsOf(P(), nowMs());

  // 菜单只是入口；开始/设置都在贴着宠物的小面板里
  // 同一个 owner 下的两个入口；菜单里不放数值（面板里看）
  // 菜单里的勿扰项跟着状态变，用户不用进面板也能静音
  const menuLabels = () => [
    '🍅 番茄钟',
    '🐷 猪猪食堂',
    (P().settings && P().settings.dnd) ? '🔕 勿扰：开' : '🔔 勿扰：关',
  ];

  async function syncMenu(force = false) {
  if (!alive()) return;   // 只有卸载后才不注册；菜单注册必须始终允许（实例门在这里会挡住注册）
    const labels = menuLabels();
    const sig = labels.join('|');
    if (!force && sig === menuSig) return;
    menuSig = sig;
    if (!port) return;
    try {
      await fetch(`http://127.0.0.1:${port}${PET_ROUTE}/menu/item`, {
        method: 'POST',
        headers: { 'content-type': 'application/json; charset=utf-8' },
        body: JSON.stringify({ owner: OWNER, labels }),
        signal: AbortSignal.timeout ? AbortSignal.timeout(3000) : undefined,
      });
    } catch {
      /* ignore */
    }
  }

  /**
   * 定时发饭票：tick 与启动时调用。
   * 离线补发当天已过的发放点；跨天只补当天（不补前几天）；上限 2 张，超出作废。
   */
  async function syncMealTokens(nowOverride) {
    const c = state.canteen;
    const plan = planMealIssue({
      now: nowOverride ? new Date(nowOverride) : new Date(),
      settings: P().settings,
      tokens: c.tokens,
      issued: c.issued,
    });
    if (!plan.changed) return { changed: false, tokens: plan.tokens };
    c.tokens = plan.tokens;
    c.issued = { day: plan.day, slots: plan.slots };
    persist();
    void syncMenu(true);   // 菜单文案不含饭票，sig 不变时 syncMenu 自己会跳过
    log('饭票同步：今天已发 ' + plan.slots.join(' / ') + '，当前 ' + plan.tokens + ' 张');
    return { changed: true, tokens: plan.tokens };
  }

  // 站岗由 1 秒主时钟 drive（见 tick），这里保留空函数避免调用点报错
  const startGuardLoop = () => {};
  const stopGuardLoop = () => {};

  async function enterIdle() {
    const s = P();
    s.phase = 'idle';
    s.endsAt = 0;
    s.pausedRemainMs = 0;
    stopGuardLoop();
    if (port) await pet.unlock(port);
    persist();
    await syncMenu(true);
  }

  async function startFocus(focusSec) {
    const s = P();
    // 相位与计时由 core/pomodoro 的纯函数算（可单测），这里只负责落盘与宠物反应
    Object.assign(s, startFocusState(s, { now: nowMs(), focusSec: focusSec ?? s.settings.focusSec }));
    persist();
    await syncMenu(true);
    if (port) {
      startGuardLoop();
      if (maySay('start', s.settings)) void pet.say(port, startLineFor(), 5000);
    }
  }

  async function finishFocus(completed) {
    const s = P();
    const now = nowMs();
    stopGuardLoop();
    // 相位、时长、剩余量都由 core/pomodoro 的纯函数算；这里只落盘 + 发宠物指令
    let mins = 0;

    // —— 状态与发奖必须在任何 await 之前一次性落定，否则 tick 重入会重复结算 ——
    let reward = { type: 'none' };
    if (!completed) {
      const ab = abandonFocusState(s, { now });
      Object.assign(s, ab.patch);
      mins = ab.mins;
      persist();
    } else {
      ensureDay(s);
      // 打断数要在 completeFocusState 把它清零之前取走（否则 interruptsTotal 永远 +0）
      const interruptsThisRound = Number(s.interrupts) || 0;
      const done = completeFocusState(s, { now });
      Object.assign(s, done.patch);

      // —— 长期反馈：每日轮数、连签、净专注、里程碑 ——（纯函数在 core/progress.js）
      Object.assign(state, recordRound(state, {
        today: dayKey(),
        yesterday: dayKey(new Date(now - 86400000)),
        now,
        netFocusSec: done.netFocusSec,
        interrupts: interruptsThisRound,
        roundsTotal: s.roundsTotal,
      }).patch);

      // 抽奖 + 落账：容量换货、历史、图鉴、lastReward 都在 core/stock.js
      const applied = applyReward(state, rollReward(state), { now });
      Object.assign(state, applied.patch);
      reward = applied.reward;

      persist();

      // 完成一轮：弹出番茄钟面板（带 token 的一次性信号）
      if (s.settings.autoOpen !== false) {
        openPanel = 'pomodoro';
        flushOpenWaiters();
        openAt = now;
        const token = openAt;
        setTimeout(() => {
          if (openAt === token) openAt = 0;
        }, 6000);
      } else {
        state.rewardUnseen = now;   // 不弹面板，改用角标提示
      }
    }

    if (port) await pet.unlock(port);
    await syncMenu(true);
    if (!port) return;

    if (!completed) {
      await pet.say(port, pick(LINE_ABANDON, { m: mins }), 5000);
      await pet.animByName(port, '碎碎念-叉腰叹气');
      return;
    }
    if (reward.type === 'item') {
      const foodTxt = reward && reward.item ? ' ' + reward.item.emoji + ' ' + reward.item.name : '';
      const nth = Number(s.roundsToday || 0);
      const streak = activeStreak(state);
      const hh = new Date(now).getHours();
      const nthTxt = nth >= 3 ? '（今天第 ' + nth + ' 轮）' : '';
      // 深夜或今天已经做过 3 轮以上：允许收工，别一直画饼
      const wrapTxt = hh >= 23 || hh < 5 ? '，这个点了，做完就睡' : nth >= 4 ? '，今天够了' : '';
      const streakTxt = streak >= 7 ? '，第 ' + streak + ' 天了' : '';
      await pet.say(port, pick(LINE_DONE) + foodTxt + nthTxt + streakTxt + wrapTxt, 6000);
      markAction(2200, 'click');
      // 庆祝片播完会由宠物端自己回 idle（锁已释放、未 frozen），不需要我们再投一次。
      // 之前这里有段 setTimeout 回待机，判的是 phase!=='idle'，而结算后相位是 'break' → 永不执行，已删。
      await pet.animByName(port, '点击回应-开心跃动');
    } else {
      await pet.say(port, pick(reward.type === 'bonus' ? LINE_BONUS : LINE_NOTHING), 6000);
      await pet.animByName(port, '碎碎念-摊手耸肩');
    }
  }

  async function tick() {
    if (!alive()) return;
    const s = P();
    ensureDay(s);
    // —— 饭票：到点自动发（离线补当天已过的点，上限 2 张）——
    void syncMealTokens();
    // 插件被关了很久（>2h）且这轮早该结束：按失效处理，别第二天开机白拿奖励
    if (focusExpired(s, { now: Date.now() })) {
      s.phase = 'idle';
      s.endsAt = 0;
      s.pausedRemainMs = 0;
      s.lastExpired = { at: Date.now(), focusSec: s.focusSec || 0 };
      persist();
      log('本轮已过期（离开超过 2 小时），不计奖励');
    }
    // 合盖/休眠：两次 tick 间隔过大说明机器睡过，把这段顺延掉，别当成"专注完成"
    {
      const nowTick = Date.now();
      const gap = s.lastTickAt ? nowTick - s.lastTickAt : 0;
      s.lastTickAt = nowTick;
      const shifted = sleepGapShift(s, { gapMs: gap });
      if (shifted) {
        s.endsAt = shifted.endsAt;
        persist();   // 顺延要立刻落盘，否则短时间连崩两次会重复顺延
        log('检测到 ' + Math.round(gap / 60000) + ' 分钟休眠，已顺延本轮结束时间');
      }
    }
    // —— 食堂：饱食/水分随时间下降 ——
    {
      const c = state.canteen;
      const nowT = Date.now();
      const decayed = decayCanteen(c, { now: nowT });   // 8 小时封顶 / 时间回拨 都在 core 里
      Object.assign(c, decayed.patch);
      if (decayed.decayed) {
        // —— 关系层：每天第一次见面，说一句"它记得你"的话 ——
    if (maySay('beg', s.settings) && port) {
      const todayM = dayKey();
      if (state.lastSeenDay !== todayM) {
        const stats = state.dayStats || {};
        const y = new Date(nowT - 86400000);
        const yKey = y.getFullYear() + '-' + String(y.getMonth() + 1).padStart(2, '0') + '-' + String(y.getDate()).padStart(2, '0');
        const yRounds = stats[yKey] || 0;
        const gapDays = state.lastSeenDay ? Math.round((new Date(todayM) - new Date(state.lastSeenDay)) / 86400000) : 0;
        const fav = Object.entries(state.feedCounts || {}).sort((a, b2) => b2[1] - a[1])[0];
        let line = '';
        if (gapDays >= 2) line = gapDays + ' 天没见，我以为你把我删了';
        else if (activeStreak(state) >= 2) line = '连续第 ' + activeStreak(state) + ' 天，今天来一轮？';
        else if (yRounds > 0) line = '昨天做了 ' + yRounds + ' 轮，今天呢？';
        else if (fav && CATALOG[fav[0]]) line = '上次那个' + CATALOG[fav[0]].name + '，还有吗';
        if (line) void pet.say(port, line, 5000);
        state.lastSeenDay = todayM;
      }
    }

        // 只在它闲着的时候嘟囔，专注中不打断
        const idle = s.phase === 'idle';
        if (port && idle && maySay('beg', s.settings) && c.satiety < BEG_BELOW && nowT - (c.lastBegFood ?? 0) > BEG_GAP_MS) {
          c.lastBegFood = nowT;
          void pet.say(port, pick(['有点饿了…', '肚子在叫', '想吃点东西']), 4000);
        }
        if (port && idle && maySay('beg', s.settings) && c.thirst < BEG_BELOW && nowT - (c.lastBegDrink ?? 0) > BEG_GAP_MS) {
          c.lastBegDrink = nowT;
          void pet.say(port, pick(['好渴…', '想喝点什么', '嘴巴干了']), 4000);
        }

        if (++canteenSaveTick >= 30) {
          canteenSaveTick = 0;
          persist();
          void syncMenu(true);
        }
      }
    }
    // —— 状态判定 / 强制状态动画仲裁 / 碎碎念：每 tick 都跑 ——
    // 不放在衰减分支里：系统时间被回拨、衰减被冻住时，状态和动画也得继续推进
    {
      const moodNowT = Date.now();
      const moodNowRes = reconcileMood(state.canteen, moodNowT);
      if (moodNowRes.changed) persist();
      if (port) {
        await pose.sync(moodNowRes);
        maybeMutter(moodNowRes, moodNowT);
      }
    }
    // —— 番茄钟站岗：每 2.5s 续租锁，每 10.2s 无条件重播动画 ——
    if (s.phase === 'focus' && port && !pet.isHoldLocked()) {
      const nowT = Date.now();
      if (nowT - pet.getLastLockRenew() >= 2500) {
        pet.setLastLockRenew(nowT);
        await pet.lock(port);
      }
      if (pet.getLockHandle() && nowT - lastGuardPost >= GUARD_REPLAY_MS) {
        lastGuardPost = nowT;
        lastAnimResult = await pet.animByUrl(port, pet.guardUrl(port));
        if (lastAnimResult && lastAnimResult.ok === false) log('站岗动画被拒：' + JSON.stringify(lastAnimResult));
      }
    }
    if (s.phase === 'idle' || s.phase === 'paused') return;
    if (nowMs() >= s.endsAt) {
      if (s.phase === 'focus') await finishFocus(true);
      else if (s.phase === 'break') {
        s.phase = 'idle';
        s.endsAt = 0;
        persist();
        await syncMenu(true);
        if (port) await pet.say(port, '休息结束，下一轮？', 4000);
      }
      return;
    }
    if (s.phase === 'focus') {
      const leftMin = Math.ceil((s.endsAt - nowMs()) / 60000);
      if (s.lastBeatMin - leftMin >= 5) {
        s.lastBeatMin = leftMin;
        // 按进度选词：20% 别说"过半了"
        const totalMin = Math.max(1, Math.round((Number(s.focusSec) || 1500) / 60));
        const donePct = Math.min(1, Math.max(0, (totalMin - leftMin) / totalMin));
        const text = donePct >= 0.8 ? pick(['快到头了', '最后一小段']) : donePct >= 0.5 ? '过半了' : '还剩 ' + leftMin + ' 分钟';
        state.lastSupervise = { text, m: leftMin, at: nowMs() };
        // 安静模式：只在面板里显示，不在嘴边冒泡
        if (port && maySay('supervise', s.settings)) await pet.say(port, text, 4000);
      }
    }
  }

  let lastClick = null;
  let openAt = 0;
  // 面板打开的长轮询：菜单点击后立即唤醒前端，省掉 1 秒轮询延迟
  const openWaiters = new Set();
  function flushOpenWaiters() {
    const v = { openAt, openPanel };
    for (const w of Array.from(openWaiters)) {
      try { w(v); } catch { /* ignore */ }
    }
    openWaiters.clear();
  }
  let openPanel = 'pomodoro';
  let canteenSaveTick = 0;
  let selftest = null;
  let feedDebug = null;
  let lastPos = null;
  let feedSeq = 0; // 每次投喂自增，用来作废旧的「回到待机」定时器 // 页面每秒上报的真实位置（比例坐标）
  let selftestAt = 0;

  async function handleLabel(label) {
  clickDiag.events++; clickDiag.lastAt = Date.now(); clickDiag.lastLabel = String(label || '');
    lastClick = { label, at: nowMs() };
    if (label.includes('勿扰')) {
      const s = P();
      s.settings.dnd = !s.settings.dnd;
      persist();
      await syncMenu(true);
      if (port) {
        void pet.say(port, s.settings.dnd ? '好，我不吵你了' : '那我继续陪你', 3000);
      }
      return;
    }
    if (label.includes('猪猪食堂') || label.startsWith('🍖')) {
      const token = nowMs();
      openAt = token;
      openPanel = 'canteen';
      flushOpenWaiters();
      setTimeout(() => {
        if (openAt === token) openAt = 0;
      }, 4000);
      return;
    }
    // 番茄钟菜单项：打开番茄钟面板
    if (label.includes('番茄钟') || label.startsWith('🍅')) {
      const token = nowMs();
      openAt = token;
      openPanel = 'pomodoro';
      flushOpenWaiters();
      // 一次性信号：4 秒后清零，避免前端重挂载时又弹出来
      setTimeout(() => {
        if (openAt === token) openAt = 0;
      }, 4000);
    }
  }

  // ── 菜单点击长轮询 ────────────────────────────────────────────────────────
  // 宠物端 MenuRegistry 的语义（读源码 + 实测，见 BUGFIX-TASKS.md B 节）：
  //   · 同一个 owner 可以同时挂多个 waiter；一次 click 会把它们**全部**叫醒；
  //   · 醒来的 waiter 谁先跑完 poll()，谁就把触发标记读走（读取即清空），其余人拿到全 null；
  //   · waiter 是**服务端对象**：客户端 abort / 断连**不会**把它摘掉，它要等下一次点击或超时。
  // 所以热重载时旧实例那个"停泊中"的 waiter 排在新实例前面，点击被它读走，新实例永远收不到。
  // 客户端这边做两件事：
  //   1) 每一轮（尤其每次 await 之后）都问 life.isActive()，被取代立即 return（SPEC-C1，
  //      不允许再引入第二套存活判定）；
  //   2) 接管时先注销一次菜单再重注册——只有"注销"能叫醒旧 waiter 又不投喂它（醒来看到
  //      owner 已注销 → 404 → 下一轮自查存活后退出），随后自己立刻重新排队，站到队首。
  const CLICK_WAIT_MS = 8000;    // 低于宠物端 10s 上限，超时时刻可控（全 null 回复的判据要用）
  const CLICK_STOLEN_MS = 5000;  // 空回复早于这个时刻 = 有别的 waiter 比我们先读走了 → 被偷
  const pollSleep = (ms) => new Promise((res) => setTimeout(res, ms));

  /** 注销一次再重注册：把排在队首的旧 waiter 叫醒清掉，然后自己重新排到队首。 */
  async function reapMenuWaiters(ac) {
    if (!alive() || !port) return false;
    try {
      const r = await fetch(
        `http://127.0.0.1:${port}${PET_ROUTE}/menu/item?owner=${encodeURIComponent(OWNER)}`,
        { method: 'DELETE', signal: ac.signal },
      );
      if (!alive()) return false;   // 期间自己被取代：别把新实例刚注册的菜单也带走
      if (!r.ok) return false;
      clickDiag.purges++;
    } catch {
      return false;
    }
    menuSig = '';                   // 菜单刚被注销，强制重注册
    await syncMenu(true);
    return alive();
  }

  async function pollClicks(ac) {
    if (!alive()) return;   // 只有卸载后才停：这一层若被实例门挡住，点击就没人接了（delivered:false）
    const self = { id: life.id, ac };
    diag().pollers.add(self);
    clickDiag.running = true;
    try {
      // 热重载接管：先叫醒上一实例残留的 waiter，再排队。
      // 为什么要清两次：上一实例被取代时可能正好有一条请求"在飞"，它会在我们的 DELETE
      // **之后**才落到宠物端并占住队首（DELETE 叫不醒还不存在的东西）。等它落定再清一次，
      // 队首才干净。这段窗口只有几百毫秒，之后才真正开始排队。
      // 冷启动（epoch 1）没有旧 waiter，别动菜单，免得白闪一下。
      if (life.epoch > 1) {
        await reapMenuWaiters(ac);
        if (!alive()) return;
        await pollSleep(400);
        if (!alive()) return;
        await reapMenuWaiters(ac);
        if (!alive()) return;
      }
      diag().pollStarts++;
      while (!ac.signal.aborted) {
        if (!alive()) return;
        clickDiag.polls++;
        if (!port) {
          await pollSleep(1000);
          continue;
        }
        const t0 = Date.now();
        let j;
        try {
          j = await pet.menuEventsOnce(port, CLICK_WAIT_MS, ac);
          if (!alive()) return;
        } catch {
          if (ac.signal.aborted || !alive()) return;
          await pollSleep(1500);
          continue;
        }
        if (!alive()) return;
        if (!j?.ok) {
          clickDiag.lastReason = String(j?.reason || 'not-ok');
          if (j?.reason === 'unknown-owner') await syncMenu(true);
          await pollSleep(500);
          continue;
        }
        const evs = j.events;
        // events 是完整映射 { label: petId | null }，只有值非 null 的才是"这次被点了"
        let labels = [];
        if (Array.isArray(evs)) {
          labels = evs.map((e) => (typeof e === 'string' ? e : String(e?.label ?? '')));
        } else if (evs && typeof evs === 'object') {
          labels = Object.entries(evs)
            .filter(([, v]) => v !== null && v !== undefined && v !== false)
            .map(([k]) => k);
        }
        if (!labels.length) {
          clickDiag.idleReplies++;
          clickDiag.trace.push({ park: t0, ms: Date.now() - t0, n: 0, reaps: clickDiag.purges });
          if (clickDiag.trace.length > 12) clickDiag.trace.shift();
          // 超时才会在 CLICK_WAIT_MS 之后返回全 null；提前返回说明队首还有别的 waiter
          // 把这次点击读走了。重新排队抢回队首（配合下面的探针定位是谁在偷）。
          if (Date.now() - t0 < CLICK_STOLEN_MS) {
            clickDiag.stolen++;
            await reapMenuWaiters(ac);
          }
          continue;
        }
        clickDiag.trace.push({ park: t0, ms: Date.now() - t0, n: labels.length, reaps: clickDiag.purges });
        if (clickDiag.trace.length > 12) clickDiag.trace.shift();
        for (const label of labels) {
          if (!label) continue;
          if (!alive()) return;
          try {
            await handleLabel(String(label));
          } catch (err) {
            lastClick = { label, at: nowMs(), error: String(err) };
          }
          if (!alive()) return;
        }
      }
    } finally {
      diag().pollers.delete(self);
      clickDiag.running = false;
    }
  }

  // ---------- 路由 ----------

  const json = (res, status, obj) => {
    res.statusCode = status;
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(obj));
  };

  /** 统一解析 JSON body：空 → {}；非对象（null/1/"x"/[]）→ null，调用方回 400 */
  async function readJsonBody(req) {
    const raw = String((await readBody(req)) || '');
    if (!raw.trim()) return {};
    const parsed = JSON.parse(raw);   // 语法错误交给上层 catch → 400
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed;
  }

  const readBody = (req) =>
    new Promise((resolve) => {
      let buf = '';
      let done = false;
      const finish = (v) => {
        if (done) return;
        done = true;
        resolve(v);
      };
      // 客户端只发 headers 不发 body 时不能永远挂着
      const timer = setTimeout(() => finish(''), 8000);
      if (typeof timer.unref === 'function') timer.unref();
      req.on('data', (c) => {
        buf += c;
        if (buf.length > 1e6) {
          finish('');
          try { req.destroy(); } catch { /* ignore */ }
        }
      });
      req.on('end', () => { clearTimeout(timer); finish(buf); });
      req.on('close', () => { clearTimeout(timer); finish(buf); });
      req.on('error', () => { clearTimeout(timer); finish(''); });
    });

  /** 给前端/P2 动画仲裁用：始终返回 code/label/forced/sinceAt 四件套 */
  const moodView = (ts) => {
    const r = reconcileMood(state.canteen, ts);
    return { code: r.code, label: r.label, forced: r.forced, sinceAt: r.sinceAt };
  };

  const snapshot = () => {
    // 一次遍历算完 14 天：今日/近 7 天/前 7 天/逐日数组共用，避免每个请求 21 次 new Date
    const agg = (() => {
      const stats = state.dayStats || {};
      let weekNow = 0;
      let weekPrev = 0;
      const d7 = [];
      for (let i = 0; i < 14; i++) {
        const k = dayKey(new Date(Date.now() - i * 86400000));
        const c = stats[k] || 0;
        if (i < 7) {
          weekNow += c;
          d7.unshift({ d: k, n: c });
        } else {
          weekPrev += c;
        }
      }
      return { weekNow, weekPrev, d7 };
    })();
    const s = P();
    return {
      ok: true,
      phase: s.phase,
      endsAt: s.endsAt,
      remainMs: remainMs(),
      totalMs: (s.phase === 'break' ? (s.breakSec ?? s.settings.shortBreakSec) : s.focusSec) * 1000,
      roundsToday: s.roundsToday,
      roundsTotal: s.roundsTotal,
      breakLong: !!s.breakSec && s.breakSec > (s.settings.shortBreakSec || 0),
      pity: Number(state.pity || 0),
      achievedAll: state.achievedAll || 0,
      interruptsToday: s.interrupts || 0,
      interruptsTotal: state.interruptsTotal || 0,
      streakDays: activeStreak(state),
      streakRange: (() => {
        const s = state.streak;
        if (!s || !s.last) return null;
        const to = new Date(s.last + 'T00:00:00');
        if (Number.isNaN(to.getTime())) return null;
        const fmt = (d) => (d.getMonth() + 1) + '/' + d.getDate();
        // 有落盘的起点就用它（真实区间）；老档没有 from 时才退回"按天数反推"
        if (s.from) {
          const from = new Date(s.from + 'T00:00:00');
          if (!Number.isNaN(from.getTime())) return { from: fmt(from), to: fmt(to) };
        }
        // 老档没有 from：只有 days===1 时能确定区间就是当天；多天且无起点则不给区间（避免造假）
        if (Number(s.days) === 1) return { from: fmt(to), to: fmt(to) };
        return null;
      })(),
      streakPrevRange: (() => {
        const p = state.streak && state.streak.prev;
        if (!p || typeof p !== 'object' || !p.from || !p.to) return null;
        const f = new Date(p.from + 'T00:00:00');
        const t = new Date(p.to + 'T00:00:00');
        if (Number.isNaN(f.getTime()) || Number.isNaN(t.getTime())) return null;
        const fmt = (d) => (d.getMonth() + 1) + '/' + d.getDate();
        return { from: fmt(f), to: fmt(t) };
      })(),
      streakLast: (() => {
        const p = state.streak && state.streak.prev;
        if (typeof p === 'number') return p;            // 老档
        if (p && typeof p.days === 'number') return p.days;
        return (state.streak && state.streak.days) || 0;
      })(),   // 断签前的连续天数，用于"上次连续 N 天"
      weekRounds: agg.weekNow,
      milestones: state.milestones || [],
      dayStats7: agg.d7,
      weekBeforeRounds: agg.weekPrev,
      focusTotalSec: Number(state.focusTotalSec ?? 0),
      focusSec: s.focusSec,
      settings: s.settings,
      inventory: state.inventory,
      unlocked: state.unlocked || {},
      lastReward: state.lastReward,
      lastSupervise: state.lastSupervise || null,
      rewardHistory: state.rewardHistory || [],
      rewardUnseen: state.rewardUnseen || 0,
      lastExpired: state.lastExpired || null,
      undoAbandon: s.phase === 'idle' && s.lastAbandonRemainMs > 0 ? { remainMs: s.lastAbandonRemainMs } : null,
      openAt,
      openPanel,
      canteen: {
        ...state.canteen,
        mood: moodView(nowMs()),
        decayMin: DECAY_MIN_PER_POINT,
        begBelow: BEG_BELOW,
        fullGuard: FULL_GUARD,
        meal: (() => {
          const c = state.canteen;
          const tokens = Math.max(0, Math.min(MEAL_TOKEN_MAX, Math.round(Number(c.tokens) || 0)));
          return {
            tokens,
            max: MEAL_TOKEN_MAX,
            nextAt: nextIssueAt(new Date(), P().settings),
            issueAt: normalizeIssueAt(P().settings.mealIssueAt),
            wheel: WHEEL,
          };
        })(),
      },
      selftestAt,
      lastPos,
      selftest,
      debug: {
        // 构建指纹（SPEC-C2）：测试脚本拿它比对仓库文件，不一致即"测的不是这版代码"
        build: buildSnapshot(),
        // 单实例权威快照（SPEC-C1）
        instance: life.snapshot(),
        clicks: {
          ...clickDiag,
          running: clickDiag.running && alive(),
          // 进程级排障：证明旧实例的清理跑没跑、还有几个长轮询在册（判定只看 life）
          life: {
            applies: diag().applies,
            ctxDisposes: diag().ctxDisposes,
            effectCleanups: diag().effectCleanups,
            pollStarts: diag().pollStarts,
            // 每个实例注册 2 个进程级兜底监听；adds-removes 持续变大 = 清理没跑（泄漏）
            listenersOwn: diag().listenerAdds - diag().listenerRemoves,
            listenersTotal: process.listenerCount('unhandledRejection'),
            menuEventsFetch: (() => {
              const w = globalThis[FETCH_WATCH];
              return w ? { hits: w.hits, lastAt: w.lastAt, samples: w.samples.slice(-2) } : null;
            })(),
            // 本进程当前到宠物端口还开着的客户端 socket 数（长轮询每条占一个）。>1 说明本进程
            // 里同时停着不止一条长轮询 —— 那就是"点击被别人读走"的来源。
            outboundSockets: (() => {
              try {
                const hs = typeof process._getActiveHandles === 'function' ? process._getActiveHandles() : [];
                return hs.filter((h) => h && h.remotePort === port).length;
              } catch { return -1; }
            })(),
            pollers: Array.from(diag().pollers).map((p) => ({ id: p.id, aborted: !!p.ac.signal.aborted })),
          },
        },
      locked: !!pet.getLockHandle(),
        lastPostAt: lastGuardPost,
        lastAnim: lastAnimResult,
        moodAnim: (() => {
          const ps = pose.snapshot();
          return {
            phase: ps.phase,
            code: ps.code,
            since: ps.since,
            enters: ps.enters,
            loops: ps.loops,
            lastClip: ps.lastClip,
            lastAt: ps.lastAt,
            error: ps.error,
            deferred: ps.deferred,
            lastForeignAt: ps.lastForeignAt,
            watch: moodWatchDiag,
            watchTimer: !!moodWatchTimer,
            counts: moodDiagCounts,
            lastTickError,
            lastPetError: pet.getLastPetError(),
            pose: ps.pose,
            lastPoseFail: ps.lastPoseFail,
            actionBusyFor: Math.max(0, actionBusyUntil - nowMs()),
            log: ps.log,
            holdLocked: pet.isHoldLocked(),
          };
        })(),
        mutter: {
          nextAt: nextMutterAt,
          hourly: Array.isArray(state.canteen.mutterLog)
            ? state.canteen.mutterLog.filter((t) => nowMs() - Number(t) < 3_600_000).length
            : 0,
          lastAt: Number(state.canteen.lastMutterAt) || 0,
          lastText: state.canteen.lastMutterText || '',
          quiet: quietHourValue(new Date(nowMs()).getHours()),
        },
      },
      petId: pet.getPetId(),
      lastClick,
      catalog: catalogView(),
    };
  };

  /**
   * 交给 adapters/dsh/routes.js 的依赖。
   *   函数/常量：直接给引用；
   *   可变的运行时状态：用 getter/setter，路由层读到的永远是"此刻的值"（快照式传递会读到旧值）。
   */
  const routeDeps = {
    get state() { return state; },
    set state(v) { state = v; },
    get port() { return port; },
    set port(v) { port = v; },
    get openAt() { return openAt; },
    get openPanel() { return openPanel; },
    get pendingFeed() { return pendingFeed; },
    set pendingFeed(v) { pendingFeed = v; },
    get actionBusyUntil() { return actionBusyUntil; },
    set actionBusyUntil(v) { actionBusyUntil = v; },
    get lastPos() { return lastPos; },
    set lastPos(v) { lastPos = v; },
    get selftest() { return selftest; },
    set selftest(v) { selftest = v; },
    get selftestAt() { return selftestAt; },
    set selftestAt(v) { selftestAt = v; },
    get feedSeq() { return feedSeq; },
    set feedSeq(v) { feedSeq = v; },

    pet, pose, P, persist, remainMs, syncMenu, syncMealTokens, startGuardLoop, stopGuardLoop, nowMs, feedLineFor,
    enterIdle, startFocus, finishFocus, tick, moodView, snapshot, json, readJsonBody, readBody,
    handleLabel, markAction, moodSay, openWaiters,

    ROUTE, GOBBLE_ANIM, PLACE_MODE_ENABLED, FEED_LINES_EAT, FEED_LINES_DRINK, CANTEEN_REFUSE,
  };

  ctx.effect(() =>
    ctx.webServer.register({
      kind: 'prefix',
      path: ROUTE,
      handler: createRouteHandler(routeDeps),
    }),
  );

  void syncMenu(true);
  void syncMealTokens();   // 启动补发：离线期间已过的发放点
  // 热重载/重启后若仍在专注，自动恢复站岗
  if (P().phase === 'focus') startGuardLoop();
  // 插件重载后，上一次实例的锁可能还挂在宠物上（TTL 60s）：启动时强制释放一次，否则第一次
  // pet.moodAnim 会拿到 lock-required，姿态按不上去
  void (async () => {
    try {
      await pet.fetch(port, '/lock/release', { body: { lockId: '', force: true } });
      pet.setLockHandle(null);
    } catch (e) { moodWatchDiag = Object.assign({}, moodWatchDiag || {}, { err: String((e && e.message) || e) }); }
  })();
  // 进程级兜底：单次异步异常不该让整个 DSH 挂掉（我们踩过 ReferenceError 直接 fatal load failure）
  const onAsyncError = (tag) => (e) => {
    lastTickError = { at: Date.now(), message: tag + ': ' + String((e && e.message) || e) };
    console.warn('[sharkpig-games] ' + tag + ' 已捕获（不中断宿主）：', e);
  };
  const onRejection = onAsyncError('unhandledRejection');
  const onUncaught = onAsyncError('uncaughtException');
  process.on('unhandledRejection', onRejection);
  process.on('uncaughtException', onUncaught);
  diag().listenerAdds += 2;
  // 曾经的 `ctx.on('dispose')` 从不触发（实测 ctxDisposes 恒为 0，而 effectCleanups 每轮 +1），
  // 于是这里的姿态定时器清理与 process 监听移除全部没跑过 → 每次热重载泄漏 2 个监听。
  // 收尾统一挪到下面 ctx.effect 的清理函数里（那是唯一真正会被调用的 dispose 路径）。

  // 单实例仲裁已上收到 lib/lifecycle.js（SPEC-C1）：构造 Lifecycle 时自动 supersede 旧实例，
  // 这里不再维护 __spgInst / __spgSelfId / __spgSaveToken / __spgInstToken 任何全局令牌。
  const amActive = alive;
  const iAmActive = alive;

  void pet.discover(port);

  let tickBusy = false;
  let tickStartAt = 0;
  ticking = setInterval(() => {
    // 已不是活动实例（被新实例取代）：静默停机，绝不改状态、绝不写盘（N32）
    if (!amActive()) { try { clearInterval(ticking); } catch { /* ignore */ } return; }
    // 看门狗：上一拍卡死（宠物端无响应）超过 8s 就强制放行，避免整个插件停摆
    if (tickBusy && Date.now() - tickStartAt > 8000) {
      console.warn('[sharkpig-games] tick 超时，强制复位');
      tickBusy = false;
    }
    if (tickBusy) return;
    tickBusy = true;
    tickStartAt = Date.now();
    tick()
      .catch((e) => {
            lastTickError = { at: Date.now(), message: String((e && e.message) || e) };
            console.warn('[sharkpig-games] tick 失败：', e);
          })
      .finally(() => {
        tickBusy = false;
      });
  }, 1000);
  if (typeof ticking.unref === 'function') ticking.unref();

  // 周期性强制重注册：菜单被其它工具覆盖时能自愈
  menuTimer = setInterval(async () => {
    if (!port) return;
    try {
      const r = await fetch(`http://127.0.0.1:${port}${PET_ROUTE}/state`, { cache: 'no-store', signal: AbortSignal.timeout(3000) });
      if (!r.ok) return;
      const j = await r.json();
      const items = j?.sections?.menu?.data?.items ?? [];
      const mine = items.filter((it) => it?.owner === OWNER).map((it) => it.label);
      const want = menuLabels();
      // 只要"实际菜单"和"应有的"不是同一组就重注册。
      // 原来只判"缺项"，所以文案过期（dnd 已是 false 但菜单还写「勿扰：开」）永远不自愈。
      const sameSet = want.length === mine.length && want.every((w) => mine.includes(w));
      if (!sameSet) await syncMenu(true);
    } catch {
      /* ignore */
    }
  }, MENU_REFRESH_MS);
  if (typeof menuTimer.unref === 'function') menuTimer.unref();

  pollAbort = new AbortController();
  void pollClicks(pollAbort);

  ctx.effect(() => () => {
    diag().effectCleanups++;
    const wasCurrent = life.isCurrent();
    life.close('effect-dispose');
    pet.setHoldLocked(false);
    if (port) void pet.unlock(port);   // 只放自己那把（白盒 BUG-22：force 会踢掉别的持有者）
    if (ticking) clearInterval(ticking);
    if (menuTimer) clearInterval(menuTimer);
    stopGuardLoop();
    pollAbort?.abort();
    // 以下是原来挂在「从不触发的 ctx.on('dispose')」里的清理，现在归到这里（唯一会跑的路径）
    pose.dispose();
    diag().listenerRemoves += 2;
    process.removeListener('unhandledRejection', onRejection);
    process.removeListener('uncaughtException', onUncaught);
    if (wasCurrent) flush();   // 只有仍在位的实例做收尾落盘，旧实例不许把过期状态盖回去
  });
}
