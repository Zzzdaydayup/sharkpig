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
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { Lifecycle } from './lifecycle.js';
import { createRuntime, createRoutePose } from './runtime.js';
import {
  CATALOG, FEED_VALUE, RARITY_LABEL, RARITY_ORDER, WHEEL, MEAL_TOKEN_MAX,
  pick, maySay, dayKey, activeStreak, ensureDay, hhmmOf, normalizeIssueAt, minutesOf,
  nextIssueAt, planMealIssue, rollReward, markUnlocked, pickItem,
} from '../core/economy.js';
import { appendEvent, settleDay, pruneDays, addAwayGap, eventDay } from '../core/events.js';
import {
  rollDay, applyEvent, deriveProgress, carryOver, allDoneState, nextDayNeeded,
  hash32, mulberry32,
} from '../core/quests.js';
import { ACTIONS as Q_ACTIONS, FIELDS as Q_FIELDS, pickQuestion } from '../core/question-bank.js';
import {
  DSH_HOME, STATE_FILE, BACKUP_DIR, BACKUP_KEEP,
  defaultState, loadState, listBackups, backupNow, saveState, recordPigFacts,
} from './save.js';
import { applyFocusVitality, tickTravel } from './travel-host.js'; import { tickSecondLifeHost } from './second-life-host.js';
import { createWhisperHost } from './whisper-host.js';
import { createDirector } from './director.js';
import { createRouteDirector, wireRuntimeSwitch } from './director-bridge.js';
import { createMoodShow } from './mood-show.js';
import { createRouteHandler } from '../adapters/dsh/routes.js';
import { createFeastRewardHandler } from '../adapters/dsh/feast-reward.js';
import { available as pigModelAvailable } from '../adapters/dsh/pig-llm.js';
import { available as diaryModelAvailable } from '../adapters/dsh/diary-llm.js';
import { createSnapshot } from '../adapters/dsh/snapshot.js';
import { createScheduler } from '../adapters/dsh/scheduler.js';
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
import { planAmbient } from '../core/ambient.js';
import { applyReward } from '../core/stock.js';
import { character } from './character.js';
import { settingsPatch } from '../core/settings.js';
import { exchangePlan, wheelPlan } from '../core/wheel.js';
import { askWhisper } from '../adapters/dsh/chat-llm.js';
import { MEME_NAMES } from '../core/memes.js';

export const name = 'sharkpig-games';
export const inject = ['webServer'];

const ROUTE = '/sharkpig-games';

/**
 * 本版本（M1）真正会上报的事件种类 —— 只用于 `rollDay` 的能力过滤。
 *
 * 不在这里的事件，即使数据表里有纸条，也永远不会被抽到：
 *   · pet.poke / pet.drag / panel.pin —— M2 客户端才有上报点；
 *   · box.open —— 宝箱尚未上线；
 *   · mood.change / night.work / panel.close —— 这版没有对应路由。
 * 这张表是"抽到了却做不完"的闸（docs/QUEST-DESIGN.md §6.3），
 * 接新事件时**必须**同步加到这里，否则对应纸条永远不出现。
 */
const AVAILABLE_EVENT_KINDS = Object.freeze([
  'app.open', 'app.hide', 'panel.open',
  'focus.start', 'focus.pause', 'focus.resume', 'focus.complete', 'focus.abandon',
  'feed', 'wheel', 'exchange', 'pet.click', 'dnd.toggle', 'quest.claim',
]);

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
  // P1/W3a 的宿主运行时（DSH 事件 → fold → LifeState → Intent）；部署会拷它，必须一起自证
  'runtime.js': 'runtime.js',
  'mood.js': '../core/mood.js',
  'economy.js': '../core/economy.js',
  'save.js': 'save.js',
  'director.js': 'director.js',
  'mood-show.js': 'mood-show.js',
  'pet.js': 'pet.js',
  // WP4 接进来的纯业务模块：线上跑的是不是仓库这版，必须和宿主一起自证
  'core/events.js': '../core/events.js',
  'core/quests.js': '../core/quests.js',
  'core/quests-catalog.js': '../core/quests-catalog.js',
  'core/chat.js': '../core/chat.js',
  'core/question-bank.js': '../core/question-bank.js',
  // 日记（WP11）：事实层 + 主编闸门是纯业务，模型通道是适配层。
  // 它们不进这份自证，「日记改了但没换上线」就会和上面的模块一样查不出来。
  'core/diary.js': '../core/diary.js',
  // 2026-12-03：core/ 下所有会被部署的模块都必须进自证清单。
  // 之前只列了"重构过的那几个"，导演/时基/随机演出这些反而漏了——
  // 它们被 deploy 拷过去、却没被 hash 校验，等于"上线跑的和仓库不一致"查不出来。
  'core/director.js': '../core/director.js',
  'core/clip-catalog.js': '../core/clip-catalog.js',
  'core/ambient.js': '../core/ambient.js',
  'core/canteen.js': '../core/canteen.js',
  'core/lines.js': '../core/lines.js',
  'core/pomodoro.js': '../core/pomodoro.js',
  'core/progress.js': '../core/progress.js',
  'core/settings.js': '../core/settings.js',
  'core/stock.js': '../core/stock.js',
  'core/wheel.js': '../core/wheel.js',
  'routes.js': '../adapters/dsh/routes.js',
  'pig-llm.js': '../adapters/dsh/pig-llm.js',
  'diary-llm.js': '../adapters/dsh/diary-llm.js',
  'snapshot.js': '../adapters/dsh/snapshot.js',
  'scheduler.js': '../adapters/dsh/scheduler.js',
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
// 角色档案也是"运行期资源"：它不进自证的话，"线上没有 config/character.json、静默走兜底"
// 这种事只能靠用户报 bug 才发现（2026-12-03 的"点一下永远招手"就是这么来的）。
const CHARACTER_FILE = join(dirname(SELF_FILE), '..', 'config', 'character.json');
const CHARACTER_BUILD = (() => {
  const h = hashFile(CHARACTER_FILE);
  const ch = character();
  return {
    ...h,
    present: !!h.hash,
    fallback: !(Array.isArray(ch.sources) && ch.sources.length),
    sources: ch.sources || [],
    clicks: Array.isArray(ch.clicks) ? ch.clicks.length : 0,
    name: ch.name,
  };
})();
const buildSnapshot = () => ({ index: BUILD.index, client: clientBuild(), modules: MODULE_HASHES, character: CHARACTER_BUILD });

// 菜单 owner 也来自角色档案：别人换角色包时这里不用改代码
const OWNER = character().menuOwner;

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
// 片段名一律来自角色档案（config/character.json；用户可用 $DSH_HOME/dsh-pet-games/character.json 覆盖）
const GOBBLE_ANIM = character().clips.eat;           // 放桌上：背身猛吃（走到食物边上再背过身）
const DIRECT_EAT_ANIM = character().clips.directEat; // 直接喂：正面、猪自己张吃豆人的大嘴
/**
 * 直接喂的食物叠层时间轴：全部是**素材时间（秒）**，按成片实测标定（张嘴 0.5s → 保持 → 3.5s 合嘴）。
 * 客户端按宠物的真实播放进度驱动（petApi7340.progress），跟不上才退回墙钟。
 * 换素材 / 重新标定只改这里，宿主与客户端都不用动别的。
 */
const FEED_FX = {
  clip: DIRECT_EAT_ANIM,
  mouth: { u: 0.498, v: 0.52 },        // 口腔中心（归一化，step04 实测）
  appearSec: 1.55,                     // 食物出现在头顶
  fallStartSec: 1.75, fallSec: 1.45,   // 平移到嘴心：3.20s 到嘴
  suckStartSec: 3.2, suckSec: 0.2,     // 吸入：3.40s 消失（3.50s 合嘴）
  endSec: 3.5,
};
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

/** 'YYYY-MM-DD' 加减天数（按 UTC 日期算，不受本地夏令时影响——和 core/diary.js 同一口径）。 */
function shiftDayKey(day, delta) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day || ''));
  if (!m) return '';
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  d.setUTCDate(d.getUTCDate() + Number(delta || 0));
  const p = (n) => String(n).padStart(2, '0');
  return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate());
}

// （mmss 已被删除：全文无调用点）

// ---------------------------------------------------------------- 插件主体
export function apply(ctx) {
  let state = loadState();

  // ── 单实例权威（SPEC-C1）──────────────────────────────────────────────
  // 必须在 apply 最早期创建：新实例一出现就取代旧实例，旧实例在飞的 tick/定时器会立刻拿到 false。
  // 全插件所有"门"（落盘、tick、菜单、点击、姿态投递）都只问 alive()。
  const life = new Lifecycle('spg');
  const alive = () => life.isActive();
  // ── 新运行时（P1/W3a）────────────────────────────────────────────────────
  // DSH 会话事件 → core/session-fold 六档 fold → core/life 单写者状态 → core/intent 意图。
  // 开关（R2/T23）：settings.runtime !== 'off' 即开启——缺省/旧档没有字段也算开启，
  // 'canvas' 开启，只有显式 'off' 才回退旧引擎；env DSH_GAMES_RUNTIME==='1' 仍强制开启。
  // 关闭时不排定时器、不写任何东西，/state 也不掺 runtime 投影——旧客户端与现有测试看到的东西逐字节不变。
  // 监听/收尾与实例生命周期在下面的 ctx.effect 里统一处理（不新增第二套实例判定，SPEC-C1）。
  // 开发期可用 DSH_GAMES_ATLAS_DIR 指向工作目录里的页图（默认包内 assets/pet/atlas）。
  const persistedRuntime = state.pomodoro?.settings?.runtime;
  const runtime = createRuntime({
    now: nowMs,
    log,
    atlasDir: process.env.DSH_GAMES_ATLAS_DIR || null,
    initialEnabled: persistedRuntime !== 'off',
    pose: state.pomodoro && state.pomodoro.settings ? state.pomodoro.settings.pose : null,
    // P4a：功能层的事实来源仍是宿主（番茄钟相位/勿扰/强制情绪），runtime 只做投影。
    facts: () => {
      const s = P();
      const mood = moodStateView();
      return { phase: s.phase, dnd: !!(s.settings && s.settings.dnd), moodCode: mood.code, moodForced: mood.forced };
    },
  });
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
  // 2026-12-02：`actionBusyUntil` / `markAction` 这套"手工动作窗口"已删除。
  // 现在"谁占着画面、占多久"只有一个来源：编排器租约（/state.debug.director.lease），
  // /state.debug.actionBusy 是从租约派生的兼容投影。

  /** 强制状态下说一句；返回 { ok, reason, text } */
  async function moodSay(kind) {
    // P4a：强制情绪也是新运行时的功能动作（sleep），但保持期仍由 core/mood 决定。
    runtime.syncFeatures();
    const mood = state.canteen && state.canteen.mood;
    // 存档里只存 {code, sinceAt}，forced 要按 code 判（不能读 mood.forced）
    if (!mood || !MOOD_FORCED[mood.code]) return { ok: false, reason: 'not-forced' };
    // 节流与选句在 core/lines.js（6 秒节流、不重复上一句）
    const plan = planMoodSay({ code: mood.code, kind, last: lastMoodSay, now: nowMs() });
    if (!plan.ok) return plan;
    lastMoodSay = { text: plan.text, at: nowMs() };
    void say(plan.text, 3500);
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
  function say(text, ms, image) {   // R5 气泡出口：运行时开启走新气泡，否则回退旧 pet.say；勿扰时两条路径都不说话
    if (P() && P().settings && P().settings.dnd) return;
    if (runtime.enabled) runtime.say(text, ms, image); else if (port) void pet.say(port, text, ms);
  }
  let lockTimer = null;
  let lastGuardPost = 0;
  let pendingFeed = false;   // 一次只允许一个投喂在飞行中（连点会绕过"太饱"判定）
  // 日记预生成（DIARY-DESIGN §8「打开即见」）：记下"这个前一日已经尝试过了"，每天只跑一次。
  // 不在 tick 里按"缺几天补几天"循环：一次换日只写前一日，别的日子仍按用户翻到才写。
  let diaryPregenDay = '';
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
  let menuSig = '';
  // 客户端自检台：最近一次心跳 + 合并后的事件环（给 /debug/console 用，不落盘）
  let debugReport = null;
  const debugEvents = [];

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

  // ── 它自己的事实（DIARY-DESIGN §4.0）────────────────────────────────────
  // 只记四个数：当天饱食最小/最大、水分最小、进入 faint 的次数。
  // **不额外起定时器**：情绪变化、喂食、昏迷都会走 persist，落盘前顺手记一笔就够了。
  // 旧档没有 days[day].pig 很正常：第一次记录时 min/max 同时设成当前值；
  // 缺项就保持缺项（读侧 collectFacts 不会把它补成 0，免得写出"我饿到 0"）。
  let pigMoodCode = (state.canteen && state.canteen.mood && state.canteen.mood.code) || 'ok';

  // 落盘一律经过这里：先确认自己仍是活动实例，再打归属戳（SPEC-B1 / SPEC-C1）
  const persist = () => {
    if (!alive()) return false;
    state.__spgOwner = life.id;
    pigMoodCode = recordPigFacts(state, nowMs(), pigMoodCode);
    return saveState(state, life);
  };
  /** 收尾落盘：只给"仍在位"的实例用，防止旧实例把过期状态盖回去 */
  const flush = () => {
    state.__spgOwner = life.id;
    pigMoodCode = recordPigFacts(state, nowMs(), pigMoodCode);
    return saveState(state, life, { force: true });
  };

  /** 到点自动结算旅行：只有“离开 ≥45 分钟”才会动；规则/补丁在 lib/travel-host.js。 */
  const travelTick = () => { tickTravel(state, nowMs(), { alive, persist }); tickSecondLifeHost(state, nowMs(), { alive, persist }); };
  const P = () => state.pomodoro;

  // ---------------------------------------------------------------- 委托引擎（WP4 唯一入口）
  // 规则全在 core/quests.js；这里只做三件事：接事件、跨天结算、把奖励落进现有背包。
  // 所有函数都是同步的：状态在任何 await 之前落定（SPEC-A5），tick/路由重入也不会重复结算。

  /** 当日事件流水（只读，派生型判定用） */
  function eventsOfDay(day) {
    return (Array.isArray(state.events) ? state.events : []).filter((e) => e && eventDay(e.t) === day);
  }

  /**
   * 当日的日聚合：跨天前不落盘，读时现算。
   * 这样派生型（standup / nogiveup / weekend…）当天就能判，不必等跨天结算；
   * prev 里的 awayGaps 由 settleDay 原样保留（离席是实时写进 state.days 的）。
   */
  function questDayRecord(day) {
    return settleDay(state.events, day, state.days && state.days[day]);
  }

  function questCtx(day, now) {
    return { days: { [day]: questDayRecord(day) }, day, now, events: eventsOfDay(day) };
  }

  function hasQuestActivity(record) {
    if (!record || typeof record !== 'object') return false;
    if (['opens', 'panels', 'rounds', 'feeds', 'pokes', 'abandons', 'wheels', 'boxes']
      .some((k) => Number(record[k]) > 0)) return true;
    return Array.isArray(record.awayGaps) && record.awayGaps.length > 0;
  }

  /**
   * ISO 周键 'YYYY-Www'（传 'YYYY-MM-DD'）。
   * 用 UTC 的星期四定位 ISO 周，避免本地夏令时把周界算错；输入是本地日期键，
   * 所以"周"仍按用户本地日历周划分。
   */
  function isoWeekKey(day) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day ?? ''));
    if (!m) return '';
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    const dayNum = d.getUTCDay() || 7;          // 1=周一 … 7=周日
    d.setUTCDate(d.getUTCDate() + 4 - dayNum);  // 移到本周四
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    const week = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
    return d.getUTCFullYear() + '-W' + String(week).padStart(2, '0');
  }

  /**
   * 从题库里选一道长本事题：先 light，没有 light 才退 mid；都空则这周不排。
   * 用 day 做种子，同一天 + 同 recentIds 可复现；recentIds 由宿主维护 30 条。
   * 每个 action×field 格都问一次 pickQuestion，保证所有格都有机会。
   */
  function pickGrowQuestion(recentIds, day) {
    const rand = mulberry32(hash32('spg-grow:' + day));
    const candidates = [];
    for (const action of Q_ACTIONS) {
      for (const field of Q_FIELDS) {
        const q = pickQuestion({ action, field, recentIds, rand });
        if (q) candidates.push(q);
      }
    }
    const light = candidates.filter((q) => q.difficulty === 'light');
    const mid = candidates.filter((q) => q.difficulty === 'mid');
    const pool = light.length ? light : mid;
    if (!pool.length) return null;
    return pool[Math.min(pool.length - 1, Math.floor(rand() * pool.length))];
  }

  /**
   * 长本事闸：每周最多 3 张；换周清零；题目近 30 道不重复。
   * **没有可用模型时直接关闸**（AI-SADDLE.md §5）：出了题却聊不起来，比不出更糟。
   * 判据是 pig-llm.available(ctx)——ctx 拿不到就按"无模型"处理（宁可不出题）。
   * 返回 rollDay 需要的 `{ allowed, question }`；抽中后由调用方记 weekCount / recentQuestionIds。
   */
  function growRollInput(day) {
    const g = state.grow;
    const week = isoWeekKey(day);
    if (g.weekKey !== week) {
      g.weekKey = week;
      g.weekCount = 0;
    }
    const allowed = (Number(g.weekCount) || 0) < 3 && pigModelAvailable(ctx);
    let question = null;
    if (allowed) {
      const recent = Array.isArray(g.recentQuestionIds) ? g.recentQuestionIds : [];
      const q = pickGrowQuestion(recent, day);
      if (q) question = { id: q.id, text: q.text, hint: q.hint };
    }
    return { allowed, question };
  }

  /** 把一件食材按稀有度发进背包：唯一入口是 core/stock.js 的 applyReward */
  function grantQuestItem(rarity, now) {
    const order = Math.random() < 0.5 ? ['snack', 'drink'] : ['drink', 'snack'];
    let hit = null;
    for (const kind of order) {
      hit = pickItem(kind, rarity);
      if (hit) break;
    }
    if (!hit) {
      for (const kind of order) {
        hit = pickItem(kind, 'rare') || pickItem(kind, 'common');
        if (hit) break;
      }
    }
    if (!hit) return { type: 'none' };
    const applied = applyReward(state, { type: 'item', key: hit[0], item: hit[1] }, { now });
    Object.assign(state, applied.patch);
    return applied.reward;
  }

  /**
   * 委托奖励落账（docs/QUEST-DESIGN.md §7.2）。
   *   item（common/rare/epic/legendary）→ 按稀有度抽一件；
   *   ticket → 饭票 +1，满 2 张改发稀有食材；
   *   flower → 小花 +1（只计数）；
   *   knowledge → 只记账（对话已写进 state.talks），不发食材。
   */
  function questGrant(quest, now) {
    const reward = quest && quest.reward;
    // 普通纸条的 reward 是字符串（'rare' / 'ticket'）；GROW_QUEST 用对象 {kind:'knowledge'}，
    // 这里统一取 kind，避免把 knowledge 误判成普通食材的 'common'。
    const kind = reward && typeof reward === 'object' ? reward.kind : reward;
    if (kind === 'ticket') {
      const c = state.canteen;
      const tokens = Math.max(0, Math.min(MEAL_TOKEN_MAX, Math.round(Number(c.tokens) || 0)));
      if (tokens < MEAL_TOKEN_MAX) {
        c.tokens = tokens + 1;
        return { type: 'ticket', tokens: c.tokens };
      }
      return grantQuestItem('rare', now);
    }
    if (kind === 'flower') {
      state.flowers = Math.max(0, Math.floor(Number(state.flowers) || 0)) + 1;
      return { type: 'flower', flowers: state.flowers };
    }
    if (kind === 'knowledge') return { type: 'knowledge' };
    const rarity = ['common', 'rare', 'epic', 'legendary'].includes(kind) ? kind : 'common';
    return grantQuestItem(rarity, now);
  }

  /** 三张全领完 → 全勤奖只发一次（§7.3）；返回本次奖励，没触发返回 null */
  function questAllDone(now) {
    const all = allDoneState(state.quests.list, state.quests.allDoneAt, { now });
    if (!all.justDone) return null;
    state.quests.allDoneAt = all.allDoneAt;
    state.quests.streakAll = (Number(state.quests.streakAll) || 0) + 1;
    return questGrant({ reward: 'ticket' }, now);
  }

  /** 事件到达后重算派生/窗口/末日型进度，达成的立刻记 doneAt（不落盘） */
  function refreshDerivedDone(now) {
    const day = state.quests.day || dayKey(new Date(now));
    const list = Array.isArray(state.quests.list) ? state.quests.list : [];
    const ctx = questCtx(day, now);
    let changed = false;
    const next = list.map((quest) => {
      if (!quest) return quest;
      const kind = quest.goal && quest.goal.kind;
      if (kind === 'counter' || kind === 'flag') return quest;
      if (Number(quest.doneAt) > 0) return quest;
      const d = deriveProgress(quest, ctx);
      if (d.closable && d.prog >= d.need) {
        changed = true;
        return { ...quest, doneAt: now || 1 };
      }
      return quest;
    });
    if (changed) state.quests.list = next;
  }

  /**
   * 委托事件的**唯一**入口。
   * 顺序固定：追加事件 → applyEvent 更新 counter/flag → 重算派生进度并标 doneAt。
   * 不在这里 persist：tick 已有落盘节流，事件跟着那一拍走即可（SPEC-B1 的延伸）。
   * @returns {{t:number,k:string,v:any,s:number}|null} 旧实例返回 null（在途事件丢弃）
   */
  function questEvent(kind, v) {
    if (!alive()) return null;
    ensureQuestDay();
    const now = nowMs();
    const patch = appendEvent({ events: state.events, seq: state.__eventSeq }, kind, v ?? null, now);
    state.events = patch.events;
    state.__eventSeq = patch.seq;
    const applied = applyEvent(state.quests.list, patch.event, { seq: patch.seq });
    state.quests.list = applied.list;
    refreshDerivedDone(now);
    // P4a：点击/食堂接进新运行时（只加新路径；旧 director 调用保持原样）。
    if (runtime.enabled) {
      if (kind === 'pet.click') runtime.feature('click', { restart: true });
      else if (kind === 'wheel' || kind === 'feed') runtime.feature('meal', { restart: kind === 'wheel' });
    }
    return patch.event;
  }

  /**
   * 跨天三段式（docs/QUEST-DESIGN.md §7.4）：
   *   ① 结算旧一批（日聚合 + 末日型 absence）→ ② carryOver 自动补发 → ③ rollDay 当日三张。
   * 只在 `quests.day !== 当日` 时跑；跑完就把 day 写成当日，所以可重入安全。
   * 时钟回拨（quests.day > 当日）由 nextDayNeeded 挡住：不重抽、不结算。
   */
  function ensureQuestDay() {
    if (!alive()) return false;
    const now = nowMs();
    // 用同一个 now 推本地日期和“可抽窗口”的时刻：跨天判定与抽签时间窗必须看同一刻，
    // 否则 23:59 抽签可能拿到 00:00 的日期 + 23:59 的分钟。星期/分钟一律用本地时间。
    const today = dayKey(new Date(now));
    const q = state.quests;
    if (!nextDayNeeded(q.day, today)) return false;
    const prevDay = q.day;

    // ① 结算旧一批：先把前一日聚合成日记录（保留实时写入的 awayGaps），再判末日型。
    if (prevDay) {
      state.days[prevDay] = settleDay(state.events, prevDay, state.days[prevDay]);
      state.days = pruneDays(state.days);
      const ctx = questCtx(prevDay, now);
      q.list = (Array.isArray(q.list) ? q.list : []).map((quest) => {
        if (!quest) return quest;
        const kind = quest.goal && quest.goal.kind;
        if (kind === 'counter' || kind === 'flag') return quest;
        if (Number(quest.doneAt) > 0) return quest;
        const d = deriveProgress(quest, ctx);
        return d.closable && d.prog >= d.need ? { ...quest, doneAt: now || 1 } : quest;
      });
      const total = q.list.length;
      const done = q.list.filter((x) => x && Number(x.doneAt) > 0).length;
      q.history = [...(Array.isArray(q.history) ? q.history : []), { day: prevDay, done, total }].slice(-14);
      // 上一批没全勤 → 连续天数断在这里；今天再全勤才重新 +1
      if (!(Number(q.allDoneAt) > 0)) q.streakAll = 0;
    }

    // ② 已达成未领取的自动入账（发奖、记 carriedAt）：奖已经算出来了，忘了领不该丢。
    const carried = carryOver(q.list, { now });
    q.list = carried.list;
    for (const id of carried.carried) {
      const quest = q.list.find((x) => x && x.id === id);
      if (quest) questGrant(quest, now);
    }
    if (carried.carried.length) q.carriedAt = now;
    questAllDone(now);   // 补发后可能刚好三张全领完 → 全勤奖在这一拍发

    // ③ 抽当日三张。availableKinds 必须是"本版本真正会上报的事件"，
    //    否则会抽到 M2 才有上报点的纸条（例如 q_drag），用户永远做不完。
    //    时间闸门同理：按本地时间过滤掉“现在抽到已经做不了”的纸条（周三不抽 q_weekend、
    //    15:00 不抽 q_am、23:30 不抽跑一轮类），滤空时才退回该维度全天可抽的题。
    //    长本事闸由宿主先算好：每周 ≤3 张、30 天不重复题；抽中后才记账。
    const todayRec = questDayRecord(today);
    const grow = growRollInput(today);
    const local = new Date(now);
    const at = { weekday: local.getDay(), minutes: local.getHours() * 60 + local.getMinutes() };
    const rolled = rollDay({
      day: today,
      activeToday: hasQuestActivity(todayRec),
      lastSeen: q.lastSeen,
      availableKinds: AVAILABLE_EVENT_KINDS,
      at,
      grow,
    });
    const lastSeen = { ...(q.lastSeen || {}) };
    for (const quest of rolled) lastSeen[quest.id] = today;
    q.lastSeen = lastSeen;
    q.day = today;
    q.list = rolled;
    q.allDoneAt = 0;

    // 本周配额与题目去重只在"真的抽到 grow"时推进（allowed=true 但题库被 recent 抽空不算）
    const growQuest = rolled.find((x) => x && x.dim === 'grow');
    if (growQuest) {
      state.grow.weekCount = (Number(state.grow.weekCount) || 0) + 1;
      const questionId = growQuest.meta && growQuest.meta.questionId;
      if (questionId) {
        const ids = [...(Array.isArray(state.grow.recentQuestionIds) ? state.grow.recentQuestionIds : []), questionId];
        state.grow.recentQuestionIds = [...new Set(ids)].slice(-30);
      }
    }

    persist();   // 跨天只写这一拍；一天最多一次，不随事件增长
    return true;
  }

  /** 离席上限：正常人不会连续离开 24 小时，超过的一律当脏值（见下） */
  const MAX_AWAY_MS = 24 * 60 * 60_000;
  /**
   * 浏览器在线状态（/presence）：app.hide / app.open 的唯一来源。
   * 离席 ≥10 分钟才记一段 awayGaps（当日实时写；一天最多几次，值得立刻落盘）。
   */
  function questPresence(hidden, awayMs) {
    if (!alive()) return { ok: false };
    ensureQuestDay();
    const now = nowMs();
    if (hidden) {
      questEvent('app.hide', null);
      return { ok: true, hidden: true };
    }
    questEvent('app.open', null);
    const ms = Number(awayMs);
    // 防御脏值：>24 小时或 <=0 都不可能是「离席分钟数」。
    // 历史 bug：页面首次可见时 hiddenAt=0，客户端算出 Date.now()-0（毫秒时间戳），
    // 于是 awayGaps 里出现过 29936842 这种值。客户端已修，宿主这层也绝不写盘。
    const validAway = Number.isFinite(ms) && ms > 0 && ms <= MAX_AWAY_MS;
    let gapMinutes = 0;
    if (validAway && ms >= 10 * 60000) {
      const day = dayKey(new Date(now));
      const minutes = Math.round(ms / 60000);
      state.days[day] = addAwayGap(state.days[day] || {}, minutes, { minMinutes: 10 });
      gapMinutes = minutes;
      // 离席是"读时判定"（q_water / q_standup 读 awayGaps），刚落盘的这段必须立刻参与判定：
      // 否则面板显示已达成、点领取却因 doneAt 还是 0 被拒（等下一个事件才补上）。
      refreshDerivedDone(now);
      persist();
    }
    return { ok: true, hidden: false, awayGapMin: gapMinutes };
  }

  // 启动即抽当日三张：/state 第一次被读到时就有委托，不用等第一拍 tick。
  ensureQuestDay();

  // ---------------------------------------------------------------- P2 强制状态动画（演出编排器）
  // 编排器：唯一持锁、唯一发 /anim；强制状态只是它的一段租约（进入 → 循环 → 退出）。
  // 旧的重投/让路/guard 引擎（lib/pose.js）已删除，判定都在 core/director.js。
  const director = createDirector({
    pet,
    life,
    log,
    now: nowMs,
    port: () => port,
    // R2/T20：运行时开启时旧导演整体静音（request/锁/投片/观察全部空转），是唯一写者的最后一道闸。
    muted: () => runtime.enabled,
  });
  // R2/T21：运行时开启就不启动旧导演（连观察长轮询都不排）；关闭时才照旧。
  if (!runtime.enabled) director.start();
  const pose = createMoodShow({
    director,
    now: nowMs,
    log,
    moodView: () => moodStateView(),
  });
  // 喂食/其它演出演完的那一刻，如果应该处于强制状态就立刻补一帧（不用等下一拍 tick）
  director.addEffectListener((e) => {
    if (e.type === 'end' && e.kind !== 'forced-mood') pose.reassert();
  });

  // 路由用的 pose 薄包装：只在 /mood/stop、/mood/resync 两个入口通知运行时。
  const routePose = createRoutePose(pose, {
    onMoodStop: () => runtime.suppressMood(moodStateView().code),
    onMoodResync: () => runtime.syncFeatures(),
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
  // R71 独立碎碎念时钟拆到 lib/whisper-host.js（index 棘轮 1500）
  const maybeWhisper = createWhisperHost({ ctx, getState: () => state, P, say, getOpenAt: () => openAt });

  function initMutterClock() {
    nextMutterAt = nextMutterClock({ lastAt: state.canteen.lastMutterAt, now: Date.now() });
  }
  initMutterClock();

  /** 好饿/好渴才碎碎念：12–25 分钟一次、每小时 ≤3 次、23–07 静默、面板开着不说 */
  function maybeMutter(moodRes, nowT) {
    const s = P();
    // R71：自动碎碎念总开关（手动菜单 /whisper 不受它限制）
    if (!(s.settings && s.settings.whisperEnabled)) return;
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
    // 用户设置的最小间隔：比 core 的默认节奏更长时以用户为准（短于 12 分钟仍按 core 的防刷屏）。
    const everyMin = Math.max(5, Math.min(180, Math.floor(Number(s.settings.whisperEveryMin) || 30)));
    nextMutterAt = Math.max(plan.nextAt, plan.at + everyMin * 60_000);
    persist();
    const withAnim = !(s.settings && s.settings.sound === false);
    void (async () => {
      // R71：碎碎念优先走模型（人设来自设置/角色），失败再退回模板句；配图独立开关。
      let text = plan.text;
      let image = '';
      if (s.settings && s.settings.whisperEnabled) {
        try {
          const facts = {
            clock: new Date(nowT).toTimeString().slice(0, 5),
            phase: s.phase,
            dnd: !!(s.settings && s.settings.dnd),
            satiety: state.canteen && state.canteen.satiety,
            thirst: state.canteen && state.canteen.thirst,
          };
          const r = await askWhisper(ctx, { settings: s.settings, facts });
          if (r.ok) text = r.text;
          if (s.settings.whisperImage && Math.random() < 0.5) {
            image = '/sharkpig-games/meme/' + encodeURIComponent(MEME_NAMES[Math.floor(Math.random() * MEME_NAMES.length)]) + '.png';
          }
        } catch { /* 模型失败就用模板句 */ }
      }
      await say(text, 6000, image);
      // settings.sound === false：照说，但不配动画
      if (withAnim) {
        // 碎碎念是「环境演出」：走编排器的 ambient 租约，不再手动压动作窗口
        const r = director.request({ kind: 'ambient', token: 'mutter', clips: [{ name: plan.anim }] });
        if (!r.accepted) log('碎碎念动画被推迟：' + r.reason);
      }
    })();
  }

  const remainMs = () => remainMsOf(P(), nowMs());

  // ---------------------------------------------------------------- P3.5 环境演出（由编排器驱动）
  // dsh-pet 自己的随机动作已关（animationWeights 让 idle/turn/move 占满 100%），
  // 「它自己想做点小动作」的时机改由我们决定：3–7 分钟一次，静默时段/专注/面板开着/强制状态都不打扰。
  let nextAmbientAt = 0;
  let lastAmbientAt = 0;
  function initAmbientClock() {
    const a = character().ambient;
    nextAmbientAt = Date.now() + Math.round((a.minMs + a.maxMs) / 2);
  }
  initAmbientClock();

  function maybeAmbient(moodRes, nowT) {
    const plan = planAmbient({
      now: nowT,
      nextAt: nextAmbientAt,
      phase: P().phase,
      dnd: !!(state.settings && state.settings.dnd),
      panelOpen: !!openAt,
      quiet: quietHourValue(new Date(nowT).getHours()),
      forced: !!(moodRes && moodRes.forced),
      hasLease: !!director.snapshot().lease,
      lastAt: lastAmbientAt,
      minMs: character().ambient.minMs,
      maxMs: character().ambient.maxMs,
    });
    if (!plan.ok) return;
    const pool = character().ambient.pool;
    const clip = pool[Math.floor(Math.random() * pool.length)];
    const r = director.request({ kind: 'ambient', token: 'ambient', clips: [{ name: clip }] });
    nextAmbientAt = plan.nextAt;
    if (r.accepted) lastAmbientAt = nowT;
    else log('环境演出被推迟：' + r.reason);
  }
  const menuLabels = () => [
    '🍅 番茄钟',
    '🐷 猪猪食堂',
    '🍀 旅行',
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

  // 站岗由 1 秒主时钟 drive（见 tick）；P4a 起它也是 /pause、/resume 改 phase 后的同步接缝。
  const startGuardLoop = () => { runtime.syncFeatures(); };
  const stopGuardLoop = () => { runtime.syncFeatures(); };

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
    // 事件在状态落定之后、任何 await 之前写入（docs/QUEST-DESIGN.md §3.1）
    questEvent('focus.start', { sec: Number(s.focusSec) || null });
    persist();
    runtime.syncFeatures();   // P4a：新宠物立刻站岗（旧路径的 startGuardLoop 保持原样）
    await syncMenu(true);
    if (port) startGuardLoop();
    if (maySay('start', s.settings)) void say(startLineFor(), 5000);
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
      // SPEC-A5：结算事件必须在任何 await 之前落定，否则被打断会丢事件
      questEvent('focus.abandon', { mins });
      persist();
    } else {
      ensureDay(s);
      // 打断数要在 completeFocusState 把它清零之前取走（否则 interruptsTotal 永远 +0）
      const interruptsThisRound = Number(s.interrupts) || 0;
      const done = completeFocusState(s, { now });
      Object.assign(s, done.patch);
      // SPEC-A5：完成事件必须在任何 await 之前写入（focus.complete 是委托计数的来源）
      questEvent('focus.complete', { sec: done.netFocusSec });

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
      applyFocusVitality(state, dayKey());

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

    // P4a：相位已经落定——先把功能层同步到新相位；完成额外庆祝一段（一次性，演完接 break）。
    runtime.syncFeatures();
    if (completed && runtime.enabled) runtime.feature('finish', { restart: true });

    if (port) await pet.unlock(port);
    await syncMenu(true);
    if (!port && !runtime.enabled) return;

    if (!completed) {
      await say(pick(LINE_ABANDON, { m: mins }), 5000);
      director.request({ kind: 'ambient', token: 'abandon-say', clips: [{ name: '碎碎念-叉腰叹气' }] });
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
      await say(pick(LINE_DONE) + foodTxt + nthTxt + streakTxt + wrapTxt, 6000);
      // 庆祝片 = user-touch 租约：优先级最高，强制状态/站岗都不会把它顶掉。
      // 播完由编排器收尾（锁释放），宠物端自己回 idle。
      director.request({ kind: 'user-touch', token: 'celebrate', clips: [{ name: '点击回应-开心跃动' }] });
    } else {
      await say(pick(reward.type === 'bonus' ? LINE_BONUS : LINE_NOTHING), 6000);
      director.request({ kind: 'ambient', token: 'abandon', clips: [{ name: '碎碎念-摊手耸肩' }] });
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
    // 这三个菜单项都只是「打开面板」，不是让宠物演动作：既不建租约、也不占画面。
  clickDiag.events++; clickDiag.lastAt = Date.now(); clickDiag.lastLabel = String(label || '');
    lastClick = { label, at: nowMs() };
    if (label.includes('勿扰')) {
      const s = P();
      s.settings.dnd = !s.settings.dnd;
      questEvent('dnd.toggle', { on: !!s.settings.dnd });
      persist();
      runtime.syncFeatures();   // 勿扰开 → sleep / 关 → 回 idle（只在 runtime.enabled 时写 core/life）
      await syncMenu(true);
      void say(s.settings.dnd ? '好，我不吵你了' : '那我继续陪你', 3000);
      return;
    }
    if (label.includes('猪猪食堂') || label.startsWith('🍖')) {
      const token = nowMs();
      openAt = token;
      openPanel = 'canteen';
      // 面板打开事件带 which：q_look 只认食堂（docs/QUEST-DESIGN.md §5.1 match）
      questEvent('panel.open', { which: 'canteen' });
      flushOpenWaiters();
      setTimeout(() => {
        if (openAt === token) openAt = 0;
      }, 4000);
      return;
    }
    if (label.includes('旅行')) {
      const token = nowMs();
      openAt = token;
      openPanel = 'travel';
      questEvent('panel.open', { which: 'travel' });
      flushOpenWaiters();
      setTimeout(() => {
        if (openAt === token) openAt = 0;
      }, 4000);
      return;
    }
    // R71：对话 / 设置面板走同一套一次性 openAt 信号
    if (label.includes('对话')) {
      const token = nowMs();
      openAt = token;
      openPanel = 'chat';
      flushOpenWaiters();
      setTimeout(() => {
        if (openAt === token) openAt = 0;
      }, 4000);
      return;
    }
    if (label.includes('设置')) {
      const token = nowMs();
      openAt = token;
      openPanel = 'settings';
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
      questEvent('panel.open', { which: 'pomodoro' });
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

  // ---------- 路由 ----------


  // 快照与 HTTP 工具在 adapters/dsh/snapshot.js；这里只把能力交进去。
  // snapshot 要读引擎的诊断与计时字段，所以可变项一律用 getter（读到的永远是此刻的值）。
  const { json, readJsonBody, readBody, moodView, snapshot } = createSnapshot({
    P, pet, pose, life, nowMs, remainMs, moodStateView, catalogView, log,
    director,
    alive, diag, buildSnapshot, FETCH_WATCH, BEG_BELOW,
    moodDiagCounts, clickDiag,
    feedFx: FEED_FX,
    get state() { return state; },
    get lastTickError() { return lastTickError; },
    get moodWatchDiag() { return moodWatchDiag; },
    get lastGuardPost() { return lastGuardPost; },
    set lastGuardPost(v) { lastGuardPost = Number(v) || 0; },
    get lastAnimResult() { return lastAnimResult; },
    get moodWatchTimer() { return moodWatchTimer; },
    get nextMutterAt() { return nextMutterAt; },
    get port() { return port; },
    get lastClick() { return lastClick; },
    get openAt() { return openAt; },
    get openPanel() { return openPanel; },
    get selftest() { return selftest; },
    get lastPos() { return lastPos; },
    get selftestAt() { return selftestAt; },
  });

  /**
   * 交给 adapters/dsh/routes.js 的依赖。
   *   函数/常量：直接给引用；
   *   可变的运行时状态：用 getter/setter，路由层读到的永远是"此刻的值"（快照式传递会读到旧值）。
   */
  const routeDeps = {
    // 路由看到的旧导演壳（R2/T21）：运行时接管时只回业务许可，不产生任何效果。
    director: createRouteDirector(director, () => runtime.enabled),
    // 新运行时（W3a）：/runtime* 只读快照 / 输入 / dev 开关都走它；关闭时
    // 只返回 {ok:true, enabled:false}，不影响下面任何既有路由
    runtime,
    CLICK_ANIMS: character().clicks,
    get state() { return state; },
    // /reload 与 /reset 会整体换掉 state：预生成的"这个前一日试过了"必须跟着作废，
    // 否则换了一份存档还拿旧记录挡住（测试里 reload 换 days 后要能重新预热）。
    set state(v) { state = v; diaryPregenDay = ''; },
    get port() { return port; },
    set port(v) { port = v; },
    get openAt() { return openAt; },
    get openPanel() { return openPanel; },
    get pendingFeed() { return pendingFeed; },
    set pendingFeed(v) { pendingFeed = v; },
    get lastPos() { return lastPos; },
    set lastPos(v) { lastPos = v; },
    get selftest() { return selftest; },
    set selftest(v) { selftest = v; },
    get selftestAt() { return selftestAt; },
    set selftestAt(v) { selftestAt = v; },
    get feedSeq() { return feedSeq; },
    set feedSeq(v) { feedSeq = v; },
    get debugReport() { return debugReport; },
    set debugReport(v) { debugReport = v; },
    debugEvents,

    pet, pose: routePose, P, persist, remainMs, syncMenu, syncMealTokens, startGuardLoop, stopGuardLoop, nowMs, feedLineFor,
    enterIdle, startFocus, finishFocus, tick: (...a) => scheduler.tick(...a), moodView, snapshot, json, readJsonBody, readBody,
    handleLabel, moodSay, openWaiters,
    // 委托：事件/在线状态/发奖 都只经宿主这几个入口，路由不直接动 state.quests
    questEvent, questPresence, questGrant, questAllDone, refreshQuestProgress: refreshDerivedDone,
    // 模型通道：把 Cordis ctx 原样交给路由，由 pig-llm **每次请求现读** ctx.llm /
    // ctx.agentDefaultModel（不要在 apply 顶部缓存选择，服务可能后挂、模型会切）
    llmCtx: ctx,

    ROUTE, GOBBLE_ANIM, DIRECT_EAT_ANIM, FEED_FX, PLACE_MODE_ENABLED, FEED_LINES_EAT, FEED_LINES_DRINK, CANTEEN_REFUSE,
  };

  // 路由处理器只创建一次：日记预生成要复用它（同一条 compose 路径 + 同一把 diaryInflight 锁）。
  const handleRoute = createRouteHandler(routeDeps);
  // 金锅大满贯 v2：独立的「每日首次成功 → 食堂奖励」小路由；不改主 routes.js。
  const handleFeastReward = createFeastRewardHandler(routeDeps);

  /**
   * 后台把某一天的日记写掉：**直接调用真实的路由处理器**，不是另写一份生成逻辑。
   *
   * 为什么这么做：`/diary/compose` 的幂等（已有条目直接返回）、no-facts 判定、以及
   * "同一天只允许一个模型请求"的单飞锁（diaryInflight，闭包在 routes.js 里）都在 handler 内部。
   * 走同一个 handler 就等于走同一条路径：预生成和用户翻页撞车时只会共享同一个 Promise，
   * 不会并发调两次模型，也不会出现"后台写了一半、前台又重掷骰子"。
   *
   * 用内存里的 req/res 而不是 self-HTTP：不依赖端口/鉴权/网络，standalone 测试也能真跑。
   * 永远 resolve，不向调用方抛异常（调用方是每秒的 tick）。
   */
  function composeDiaryInBackground(day) {
    return new Promise((resolve) => {
      let done = false;
      const finish = () => { if (!done) { done = true; resolve(); } };
      if (!alive()) return finish();
      const req = Readable.from([Buffer.from(JSON.stringify({ day }), 'utf8')]);
      req.url = ROUTE + '/diary/compose';
      req.method = 'POST';
      req.headers = { 'content-type': 'application/json' };
      const res = {
        statusCode: 0,
        setHeader() {},
        writeHead() {},
        end() { finish(); },
      };
      try {
        const p = handleRoute(req, res);
        if (p && typeof p.then === 'function') p.then(finish, finish);
      } catch {
        finish();   // 路由内部有 try/catch；这里只兜"连 handler 都没跑起来"的极端情况
      }
    });
  }

  /**
   * 每拍 tick 的跨天预热：把"前一日"的日记写好（缺才写、有事实才写）。
   *
   * 为什么挂在 tick 而不是只在换日那一拍：换日可能由任意事件路由先触发（ensureQuestDay 的
   * day 已经写成今天），tick 再看到时已经没有"换日"信号了；这里按"今天是几号"独立判定，
   * 所以无论谁先跨的天，下一拍都能补上。
   *
   * 一个 tick 最多预生成 1 天：只处理昨天；同一"前一日"只尝试一次（模型超时也不重试，
   * 免得每秒刷模型）。并发由 `/diary/compose` 自己的 diaryInflight 锁兜住；state 被
   * /reload 或 /reset 换掉时由 setter 清空尝试记录。
   *
   * 静默：无模型直接跳过（没有模型时打开日记本来就瞬间出模板，不需要预热）；compose 的
   * 失败（超时/闸门不过/no-facts）在路由内部已经有降级链，这里只吞异常、不写日志。
   */
  function pregenDiary() {
    if (!alive()) return;
    const prev = shiftDayKey(dayKey(new Date(nowMs())), -1);
    if (!prev) return;
    // 缺才写：已经有过完那一天的条目就永远不动它（§6 幂等）
    const entries = Array.isArray(state.diary) ? state.diary : [];
    if (entries.some((e) => e && e.day === prev)) return;
    if (diaryPregenDay === prev) return;                   // 一个"前一日"只尝试一次
    if (!diaryModelAvailable(ctx)) return;                 // 无模型：不预热，也不记"已尝试"
    diaryPregenDay = prev;
    void composeDiaryInBackground(prev).catch(() => {});
  }

  ctx.effect(() =>
    ctx.webServer.register({
      kind: 'prefix',
      path: ROUTE,
      handler: async (req, res) => {
        if (await handleFeastReward(req, res)) return;
        return handleRoute(req, res);
      },
    }),
  );

  // ── 运行时事件接线（P1/W3a）──────────────────────────────────────────────
  // 只做一件事：把 DSH 的 session/event 交给 runtime；解绑和 dispose 都在同一个 effect 里，
  // 不另建实例门（存活/卸载仍然只由 lib/lifecycle.js 与 ctx.effect 决定，SPEC-C1）。
  // 关闭状态（默认）下这里没有定时器，fold 也只处理 turn/tool 这类低频事件。
  ctx.effect(() => {
    const off = ctx.on('session/event', (session, event) => runtime.onSessionEvent(session, event));
    return () => {
      if (typeof off === 'function') off();
      else if (off && typeof off.dispose === 'function') off.dispose();
      runtime.dispose();
    };
  });
  // 只有显式打开才起 100ms 定时器；默认关闭时 start() 不会被调用，旧行为不变。
  if (runtime.enabled) runtime.start();
  // P4a：启动即按持久化相位/勿扰/情绪恢复功能层（不依赖第一拍 timer）。
  runtime.syncFeatures();

  void syncMenu(true);
  void syncMealTokens();   // 启动补发：离线期间已过的发放点
  // 热重载/重启后若仍在专注，自动恢复站岗
  if (P().phase === 'focus') startGuardLoop();
  // 旧引擎上岗时清一次上一实例的孤儿锁（TTL 60s）；运行时接管后不碰锁，免得踢掉别人。
  if (!runtime.enabled) void pet.fetch(port, '/lock/release', { body: { lockId: '', force: true } })
    .then(() => pet.setLockHandle(null))
    .catch((e) => { moodWatchDiag = Object.assign({}, moodWatchDiag || {}, { err: String((e && e.message) || e) }); });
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

  // 调度（每秒 tick / 菜单自愈 / 点击长轮询）在 adapters/dsh/scheduler.js
  const scheduler = createScheduler({
    alive, amActive, diag, life, P, ensureDay,
    // tick 第一件事就是跨天结算：把 ensureQuestDay 挂在每拍必调的饭票同步上，
    // 这样 scheduler.js 不需要知道委托的存在（也避免它是第二个「当前日」权威）。
    // 日记预生成也挂这里（在 ensureQuestDay 之后：前一日已经 settle 成日记录）：
    // 它按"今天是几号"自己判定，不依赖 ensureQuestDay 的返回值。
    // P4a：tick 起点兜底同步功能层（相位变化可能发生在路由里；事件点仍会立刻同步）。
    syncMealTokens: () => { runtime.syncFeatures(); ensureQuestDay(); pregenDiary(); return syncMealTokens(); },
    finishFocus, persist, log, nowMs,
    travelTick,
    pose, director, pet, maybeMutter, maybeWhisper, maybeAmbient, syncMenu, handleLabel, menuLabels, clickDiag,
    runtime,
    BEG_BELOW, BEG_GAP_MS, MENU_REFRESH_MS, OWNER,
    get state() { return state; },
    get port() { return port; },
    get canteenSaveTick() { return canteenSaveTick; },
    set canteenSaveTick(v) { canteenSaveTick = v; },
    get lastClick() { return lastClick; },
    set lastClick(v) { lastClick = v; },
    get lastGuardPost() { return lastGuardPost; },
    set lastGuardPost(v) { lastGuardPost = v; },
    get lastAnimResult() { return lastAnimResult; },
    set lastAnimResult(v) { lastAnimResult = v; },
    get menuSig() { return menuSig; },
    set menuSig(v) { menuSig = v; },
    set lastTickError(v) { lastTickError = v; },
  });
  scheduler.start();
  // R2/T21：开关切换时启停旧引擎。guard 由 scheduler 每拍驱动，这里只清站岗计时。
  const offEnabledChange = wireRuntimeSwitch(runtime, director, () => { lastGuardPost = 0; });

  ctx.effect(() => () => {
    diag().effectCleanups++;
    const wasCurrent = life.isCurrent();
    life.close('effect-dispose');
    pet.setHoldLocked(false);
    if (port) void pet.unlock(port);   // 只放自己那把（白盒 BUG-22：force 会踢掉别的持有者）
    scheduler.stop();
    stopGuardLoop();
    offEnabledChange();
    // 以下是原来挂在「从不触发的 ctx.on('dispose')」里的清理，现在归到这里（唯一会跑的路径）
    pose.dispose();
  director.dispose();
    diag().listenerRemoves += 2;
    process.removeListener('unhandledRejection', onRejection);
    process.removeListener('uncaughtException', onUncaught);
    if (wasCurrent) flush();   // 只有仍在位的实例做收尾落盘，旧实例不许把过期状态盖回去
  });
}
