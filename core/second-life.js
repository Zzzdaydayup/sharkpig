/**
 * core/second-life.js —— 「它不在家的时候」纯状态机
 *
 * 产品契约见 docs/TRAVEL-V3-SPEC.md（§3–§7）。一句话：**它不归你管，但它会回来**。
 * 玩家只有三个动词：留、看、摆；它只有三个动词：自己走、带回来、记着。
 *
 * 这一层没有「选城」「出发」「行囊」「失败率」「倒计时」「途中选择」：
 *   - 它什么时候走、去哪、走多久、带不带门口的东西，全部由它自己决定；
 *   - 玩家能调的只有篮子（addBasket / removeBasket / clearBasket）、看归来（markReturnSeen）、
 *     摆物件（toggleShelf）与可选的便条口吻（applyLifeVoice）；
 *   - 唯一推进时间是 tickSecondLife。时间、种子、库存都由调用方传入，本模块不读时钟、
 *     不写文件、不碰随机数、不改入参。
 *
 * 分工：
 *   - 本模块：状态、过渡、清洗（normalizeSecondLife）、纯规则。
 *   - core/second-life-view.js：对外只读投影（§5），绝不泄露归期/剩余时间/目的地。
 *   - core/second-life-content.js：城市/朋友/物件/习惯/文案数据与纯选择函数（§6），
 *     由另一个 agent 维护。内容字段缺失或抛错时本模块有兜底（见 safeBuild*），但正常路径
 *     完全以内容库为准。
 *
 * ── 节奏（首趟与后续，全部由 SL_TIMING 决定；改这里必须同步改注释与报告）─────────────
 *   首趟是「探路」：为了让玩家在一顿饭 / 一个番茄钟里看到完整闭环（注意到 → 走了 →
 *   明信片 → 回来），第一次出门很短：
 *     · 首趟出发窗口 1–2 分钟（firstDepartMinMs / firstDepartMaxMs）：玩家先往门口放了东西
 *       就从放下那一刻起算（addBasket 排期，让「留了东西 → 它注意到 → 它不在了」在合理时间内
 *       发生）；没放东西则从第一次 tick 起算（它自己也会出门）。之后各趟的出发时刻不受篮子影响。
 *     · 首趟在外 20–40 分钟（firstTripMinMs / firstTripMaxMs）；
 *     · 首趟若门口有东西，它把能带的都带上（食物全部可用份 + 至多一件旧物），
 *       让「它真的带走了」立刻可见。
 *   之后节奏变慢且不固定：
 *     · 每次归来后在家休息 45 分钟–3 小时（restMinMs / restMaxMs）；
 *     · 之后每趟在外 6 小时–4 天，四档权重 35% / 35% / 22% / 8%：
 *       6–12h、18–36h、48–72h、84–96h；任何一趟的在外时长硬上限 = 4 天（maxTripMs），
 *       旧档/坏档里的 dueAt 也会被夹回 4 天内——它总会回来。
 *     · 首趟之后，它从篮子里取物是「它的选择」：约 50% 全带（食物 + 至多一件旧物）、
 *       35% 只挑一件、15% 这次什么都不带；没带走的东西原样留在篮子里，库存不扣。
 *     · 明信片：每趟最多一张，在行程 35%~55% 处寄到；离线错过就错过，不补发、不累积。
 *     · 离线不刷收益：一次 tick 最多完成「一趟归来」或「一次出发」之一；离线再久也不会
 *       补跑多趟，归来时刻记在发现它的那一刻，休息从那一刻重新开始。
 *
 * ── 库存不变量 ────────────────────────────────────────────────────────────────
 *   · 只有「真的被带走」的食物才扣库存：扣减集合严格等于 trip.takenFood；
 *     tickSecondLife 返回的 inventory 补丁（若存在）只包含这些 key 各 -1。
 *   · 未带走 / 留在篮子里的食物不扣；addBasket 只是「放到门口」，不预扣。
 *   · 旧物（keepsake）被借走不会消失：归来后仍在 keepsakes 里，usedCount +1。
 *
 * ── 约束（实现时反复确认）────────────────────────────────────────────────────
 *   · 同一 (state, now) 调 tickSecondLife 幂等：不会重复出发、重复结算、重复发物件。
 *     对返回值再调一次 tick（同一 now）不会再变化。
 *   · 不改入参：入参可被 Object.freeze 深冻结。所有返回值都是新对象。
 *   · 旧档/坏值不抛错：normalizeSecondLife 把任何形状洗成安全默认；视图也必须能渲染坏档。
 *   · 没有玩家「出发/选城」接口：本文件不导出任何 depart/packTrip/chooseCity 之类的函数。
 *
 * ── 契约速查（给适配层 / 路由 / 测试）────────────────────────────────────────
 *   state 可以是整份存档（读 state.secondLife / state.inventory），也可以直接传 secondLife
 *   （此时库存只能通过 options.inventory 传）。判定：带 own 的 secondLife 或 inventory 字段
 *   的按整份存档处理，否则按 secondLife 处理。
 *
 *   emptySecondLife()                                  → 默认状态（version 3 / home）
 *   normalizeSecondLife(raw)                           → 清洗后的状态（纯函数）
 *   addBasket(state, { key, now, inventory? })         → { ok, secondLife, changed, reason? }
 *   removeBasket(state, { key })                       → 同上
 *   clearBasket(state, { now? })                       → 同上
 *   tickSecondLife(state, { now, seed?, inventory? })  → { ok, secondLife, changed, events, inventory?, reason? }
 *       events ∈ 'scheduled' | 'departed' | 'postcard' | 'returned' |
 *                'notice-cleared' | 'basket-pruned' | 'trip-shifted' | 'trip-dropped'；
 *       inventory 仅在真实扣减食物时出现（整份新库存）。
 *   markReturnSeen(state, { id })                      → { ok, secondLife, changed, reason? }
 *   toggleShelf(state, { id })                         → { ok, secondLife, changed, placed?, reason? }
 *   applyLifeVoice(state, { id, note?, ok? })          → { ok, secondLife, changed, reason? }
 *       成功写 note + noteSource:'model'、voicePending:false；失败（ok:false / 空 / 超 80 字）
 *       消耗该趟唯一一次机会（voicePending:false），note 保持模板原样。
 *   pullGacha(state, { count, now, seed? })            → { ok, secondLife, pull, changed, reason? }
 *       Travel V3.1 旅行邮局抽卡（§4）：count 只收 1 | 10；花邮票、写卡册、推进保底；
 *       失败 reason ∈ 'bad-count' | 'no-stamps'（不改状态）。规则全在 core/second-life-gacha.js。
 *       只改 secondLife.gacha，不动旅行/篮子/归来；入参不被修改；成功时 changed:true。
 *   pullCapsules(state, { count, now, seed? })         → { ok, secondLife, pull, changed, reason? }
 *       Travel V5 扭蛋（§3.4）：40 只小生灵；与旧 gacha 共享同一罐邮票（gacha.stamps）；
 *       只改 secondLife.capsules 与 gacha.stamps；规则在 core/second-life-capsules.js。
 *   harvestClover(state)                               → { ok, secondLife, clover:{harvested:1,left}, changed }
 *       Travel V5 三叶草：clovers>0 → 减 1 株、gacha.stamps +1（上限 9999）；0 → { ok:false, reason:'no-clover' }。
 *   secondLifeView(state, now)                         → §5 只读投影 + V3.1 gacha + V5 capsules/clovers 投影
 *
 *   key 约定：`food:<catalogKey>` / `keepsake:<objectId>`；篮子最多 2 件、key 不重复。
 *
 * ── Travel V3.1：旅行邮局（gacha）──────────────────────────────────────────
 *   `state.secondLife.gacha` 是收藏层（见 core/second-life-gacha.js）：不改变它去哪、带什么、
 *   什么时候回来，也不提供任何属性/概率加成。本模块只负责三件事：
 *     1) 默认状态带 `gacha`（新档/缺 gacha 对象时送 10 张起始邮票）；
 *     2) normalize 时清洗 gacha（已有对象不再重复送）；
 *     3) 每次归来结算时自动 +10 张邮票（无领取动作；上限 9999）；以及把路由的抽卡请求
 *        转成一次纯状态转移 `pullGacha`。
 *   状态 `version` 仍为 3；抽卡不改其它字段。
 *
 * ── Travel V5：扭蛋（capsules）与三叶草（clovers）──────────────────────────
 *   - 新收藏层 `state.secondLife.capsules`（规则见 core/second-life-capsules.js）：40 只原创小生灵；
 *     `{ pulls, srPity, ssrPity, guaranteed, owned, welcome }`，本模块额外只读/写共享的 gacha.stamps。
 *     旧 gacha（132 张卡/owned/pulls/pity）原样保留；旧 `/life/gacha` 仍可用。
 *   - 迁移（只一次）：`capsules` 缺失 且 旧 `gacha` 对象存在（V3.1/V3.2/V4 老玩家首次进入 V5）→
 *     初始化 capsules、`gacha.stamps += 10`（开张邮票，上限 9999）；已有 capsules 不重送。
 *     新档/空档 `emptySecondLife()` 起始仍是 10 张（不双送）；缺 gacha 的极旧档仍按 V3.1 送 10。
 *   - `state.secondLife.clovers` 0..3（初始/迁移 3）；每次归来补到 3（不叠加，不设每日/倒计时）；
 *     `harvestClover` 采一株 -1 并给 gacha.stamps +1。
 *   - 抽卡/采草不改旅行、篮子、归来；`version` 仍为 3。
 */
import { CATALOG } from './economy.js';
import { cityById, CITY_LIST } from './cities.js';
import {
  SL_OBJECTS, SL_FRIENDS, SL_HABITS, SL_STARTER_CITIES,
  buildMidMaterial, buildReturnMaterial,
} from './second-life-content.js';
import {
  GACHA_RULES, emptyGacha, normalizeGacha, addGachaStamps, drawGacha,
} from './second-life-gacha.js';
import {
  CAPSULE_RULES, emptyCapsules, normalizeCapsules, normalizeClovers, drawCapsules,
} from './second-life-capsules.js';

/* ── 常量 ─────────────────────────────────────────────────────────────────── */

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const SL_TIMING = Object.freeze({
  /** 首趟出发窗口：第一次调度后 1–2 分钟它就走，玩家不会等太久。 */
  firstDepartMinMs: 1 * MINUTE,
  firstDepartMaxMs: 2 * MINUTE,
  /** 首趟「探路」时长：20–40 分钟，够走完 注意到→出发→明信片→归来 的完整闭环。 */
  firstTripMinMs: 20 * MINUTE,
  firstTripMaxMs: 40 * MINUTE,
  /**
   * 后续每趟的在外时长（四档，权重和 = 1）。最短 6 小时仍明显慢于首趟最长 40 分钟；
   * 最长 96 小时恰好 4 天，与 maxTripMs 对齐——「最长不超过 4 天」。
   */
  laterTripBuckets: Object.freeze([
    Object.freeze({ minMs: 6 * HOUR, maxMs: 12 * HOUR, weight: 0.35 }),
    Object.freeze({ minMs: 18 * HOUR, maxMs: 36 * HOUR, weight: 0.35 }),
    Object.freeze({ minMs: 48 * HOUR, maxMs: 72 * HOUR, weight: 0.22 }),
    Object.freeze({ minMs: 84 * HOUR, maxMs: 96 * HOUR, weight: 0.08 }),
  ]),
  /** 硬上限：任何一趟在外不超过 4 天（坏档 dueAt 也会被夹回这个窗口）。 */
  maxTripMs: 4 * DAY,
  /** 归来后在家休息：45 分钟–3 小时（固定值，不随行程浮动，节奏可预期）。 */
  restMinMs: 45 * MINUTE,
  restMaxMs: 3 * HOUR,
  /** 明信片在行程的 35%~55% 处寄到（每趟最多一张）。 */
  postcardMinFraction: 0.35,
  postcardMaxFraction: 0.55,
  /** notice 的展示窗口：它注意到篮子后的短反馈，10 分钟后不再展示（也不承诺出发）。 */
  noticeTtlMs: 10 * MINUTE,
});

export const SL_RULES = Object.freeze({
  /** 门口最多 2 件（key 不重复：food:<catalogKey> / keepsake:<objectId>）。 */
  maxBasket: 2,
  /** 物件架最多摆 6 件。 */
  maxShelf: 6,
  /** 公开视图里最多投影最近 20 条归来（状态里保留更多，供「所有归来」翻看）。 */
  viewReturns: 20,
  /** 视图里「第几天」的上限：4 天（与 maxTripMs 一致；没有归期，也不显示第 5 天）。 */
  maxDays: 4,
  /** 状态里保留的归来上限（坏档/超长寿命保护；500 趟≈数年）。 */
  maxReturns: 500,
  /** 状态里保留的明信片上限（只作历史；视图只投影当前在途那一张）。 */
  maxPostcards: 500,
  /** 它自己许的约定上限（旧的先淡出）。 */
  maxPromises: 48,
  /** 小习惯上限（内容库固定表，防止坏档塞爆）。 */
  maxHabits: 32,
  /** 便条（模型/模板）最多 80 个汉字；超过视为不合格，保持模板。 */
  maxVoiceNoteChars: 80,
  /** 首趟之后从篮子里取物的概率：全带 50% / 只挑一件 35% / 什么都不带 15%。 */
  takeAllChance: 0.5,
  takeOneChance: 0.35,
  /**
   * 后续选城的分支（roll = hash(seed:route)）：
   *   [0, 0.30)   → 若有「约定」指向某城，优先赴约（旧地方成为下一次的起因）；
   *   [0.30, 0.55) → 重访一座还没到 3 次的城市（把 stage 2/3 的内容走完）；
   *   其余        → 优先没去过的城。
   * 没去过的城走完了就全部变成重访；不会有「没地方可去」的一天。
   */
  promiseRouteChance: 0.30,
  revisitRouteChance: 0.25,
});

/** 照片滤镜白名单（与 §5 对齐）。 */
const PHOTO_FILTERS = Object.freeze(['none', 'warm', 'rain', 'dusk', 'faded']);
/** 旧物、朋友等素材 URL 前缀（由 GET /life/art/<name> 提供）。 */
const ART_BASE = '/sharkpig-games/life/art/';
/** 城市照片 URL 前缀（由 GET /travel/photo/<cityId>.jpg 提供）。 */
const PHOTO_BASE = '/sharkpig-games/travel/photo/';
/** 食材插图 URL 前缀（由 GET /pic/<key>.png 提供）。 */
const FOOD_PIC_BASE = '/sharkpig-games/pic/';

/** 它注意到篮子时的短反馈（不承诺出发、不涉及地点）。 */
const NOTICE_LINES = Object.freeze([
  '它凑到门口，闻了闻你留的东西。',
  '它绕着门口的东西转了一小圈，记下了。',
  '它抬头看了看门口，尾巴轻轻晃了一下。',
]);

/** 内容库没给 guest.line 时的兜底（只作招呼口吻，不是世界事实）。 */
const GUEST_LINES = Object.freeze([
  '下次路过，记得进来坐坐。',
  '慢慢走，不赶时间。',
  '这会儿刚好，多站一会儿吧。',
  '路上留神，别把东西弄丢了。',
]);

/* ── 基础小工具（全部防御性：坏档不抛错）──────────────────────────────────── */

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function own(obj, key) {
  return isObj(obj) && typeof key === 'string' && Object.prototype.hasOwnProperty.call(obj, key);
}

/** 只接受字符串/数字/布尔转字符串，不碰对象（避免坏档里的 toString 抛错或注入）。 */
function safeStr(v) {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  if (typeof v === 'boolean' || typeof v === 'bigint') return String(v);
  return '';
}

/** 正整数（毫秒时间戳等）；非有限 / ≤0 一律 0。 */
function posInt(v, fallback = 0) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(Number.MAX_SAFE_INTEGER, Math.floor(n));
}

function clampInt(v, min, max, fallback) {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n)) return fallback === undefined ? min : fallback;
  return Math.max(min, Math.min(max, n));
}

/** 单行短文本：折叠空白、去首尾、按「字」截断（不是 UTF-16 码元）。 */
function text(v, max) {
  if (typeof v !== 'string') return '';
  return Array.from(v.replace(/\s+/g, ' ').trim()).slice(0, Math.max(0, max)).join('');
}

/** 标识符：只接受字符串，去掉首尾空白后按 UTF-16 截断（id 都是 ASCII）。 */
function idText(v, max = 80) {
  if (typeof v !== 'string') return '';
  const s = v.trim();
  if (!s) return '';
  return s.length > max ? s.slice(0, max) : s;
}

/** URL 片段编码；坏档里的孤立代理项会让 encodeURIComponent 抛错，这里兜底。 */
function urlPart(v) {
  const s = safeStr(v);
  try {
    return encodeURIComponent(s);
  } catch {
    return s.replace(/[^A-Za-z0-9._-]/g, '_');
  }
}

/** 不信任 raw 的 URL：只按约定前缀重新拼，防止坏档注入任意外链/路径。 */
function artUrl(raw, kind, id) {
  const fallbackName = kind + '-' + id + '.jpg';
  let name = typeof raw === 'string' ? raw.trim() : '';
  if (/^https?:\/\//i.test(name) || name.startsWith('/sharkpig-games/')) return name;
  if (name.startsWith('/life/art/')) return '/sharkpig-games' + name;
  name = name.replace(/\\/g, '/').split('/').filter(Boolean).pop() || fallbackName;
  if (!/\.(?:jpe?g|png|webp)$/i.test(name)) name += '.jpg';
  return ART_BASE + urlPart(name);
}

function cityPhotoUrl(cityId) {
  return PHOTO_BASE + urlPart(cityId) + '.jpg';
}

function foodPicUrl(key) {
  return FOOD_PIC_BASE + urlPart(key) + '.png';
}

/** 只认 cities.js 里真实存在且 id 对得上的城；顺带挡住 `__proto__` 这类原型键。 */
function cityOf(id) {
  if (typeof id !== 'string' || !id) return null;
  const c = cityById(id);
  return isObj(c) && typeof c.id === 'string' && c.id === id ? c : null;
}

/** 只认 CATALOG 的自有键（`CATALOG['__proto__']` 会拿到原型对象，必须挡掉）。 */
function catOf(key) {
  if (typeof key !== 'string' || !key) return null;
  return Object.prototype.hasOwnProperty.call(CATALOG, key) && isObj(CATALOG[key]) ? CATALOG[key] : null;
}

/* ── 内容表访问（内容库是数据源；坏 id 一律当不存在）───────────────────────── */

function objectDefOf(id) {
  if (typeof id !== 'string' || !id) return null;
  const table = isObj(SL_OBJECTS) ? SL_OBJECTS : null;
  return table && own(table, id) && isObj(table[id]) ? table[id] : null;
}

function friendDefOf(id) {
  if (typeof id !== 'string' || !id) return null;
  const table = isObj(SL_FRIENDS) ? SL_FRIENDS : null;
  return table && own(table, id) && isObj(table[id]) ? table[id] : null;
}

function habitList() {
  if (Array.isArray(SL_HABITS)) return SL_HABITS;
  if (isObj(SL_HABITS)) return Object.values(SL_HABITS);
  return [];
}

function habitDefOf(id) {
  if (typeof id !== 'string' || !id) return null;
  for (const h of habitList()) {
    if (isObj(h) && h.id === id) {
      const t = text(h.text, 80);
      return t ? { id, text: t } : null;
    }
  }
  return null;
}

/* ── 确定性哈希（与 travel-plan.js / travel-wander.js 同款：FNV-1a + fmix32）──── */

function hash32(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function mix32(h) {
  let x = h >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x85ebca6b) >>> 0;
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35) >>> 0;
  x ^= x >>> 16;
  return x >>> 0;
}

/** 0..1 的确定性「随机」；同一个 seed 永远同一个值。 */
function hashUnit(seed) {
  return mix32(hash32(String(seed))) / 0x100000000;
}

/* ── 篮子 key ─────────────────────────────────────────────────────────────── */

/** `food:<catalogKey>` / `keepsake:<objectId>` → { kind, id, key }；不合法返回 null。 */
function parseBasketKey(raw) {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  if (s.startsWith('food:')) {
    const id = s.slice(5).trim();
    if (!id || !catOf(id)) return null;
    return { kind: 'food', id, key: 'food:' + id };
  }
  if (s.startsWith('keepsake:')) {
    const id = s.slice(9).trim();
    if (!id || !objectDefOf(id)) return null;
    return { kind: 'keepsake', id, key: 'keepsake:' + id };
  }
  return null;
}

/* ── 默认状态 ─────────────────────────────────────────────────────────────── */

/**
 * 空状态：旧档缺省即按这个用。
 * 注意：这里没有「玩家选城/出发」字段，也没有失败率、倒计时、途中选择。
 */
export function emptySecondLife() {
  return {
    version: 3,
    status: 'home',
    awaySince: 0,
    basket: [],
    notice: null,
    trip: null,
    postcards: [],
    returns: [],
    keepsakes: {},
    visited: {},
    friends: {},
    habits: [],
    promises: [],
    // Travel V3.1 旅行邮局：起始 10 张邮票；缺 gacha 对象的旧档首次迁移也走这里。
    gacha: emptyGacha(),
    // Travel V5 扭蛋：40 只小生灵的收藏层；邮票仍是 gacha.stamps（capsules 不另存邮票）。
    // welcome:true = 开张 10 张已结清（新档/空档不再多送；老玩家缺 capsules 时由 normalize 补发一次）。
    capsules: emptyCapsules(),
    // Travel V5 三叶草：0..3 株；初始/迁移 3，每次归来补到 3；采一株 +1 邮票。
    clovers: CAPSULE_RULES.cloverMax,
    stats: { trips: 0, returns: 0, postcards: 0 },
    // 以下为内部节奏字段，绝不出现在对外投影里：
    // 下一次「可以自己出门」的时刻；归来的那趟用 seed 决定休息多久。
    nextEligibleAt: 0,
    lastReturnAt: 0,
    firstReturnAt: 0,
  };
}

/**
 * 状态清洗：任何形状（undefined / null / 数组 / 字符串 / 半坏对象）都不抛错，
 * 最多退化成安全默认。规则：
 *   - 只保留白名单字段；所有文本限长、所有数字夹到合理范围；
 *   - 未知城市 / 未知物件 / 未知朋友 / 重复 id 一律丢弃；
 *   - away 但 trip 不可用（城市不认识 / 缺字段）→ 退回 home，不让坏档把宠物永远锁在「不在家」；
 *   - dueAt 夹在 startedAt + (0, 4 天]；postcardAt 夹在 [startedAt+1, dueAt-1]；
 *   - 摆放超过 6 件时只保留前 6 件；篮子最多 2 件、key 不重复；
 *   - returns 按 at 倒序、去重，保留最近 maxReturns 条。
 * 纯函数：不修改 raw，返回全新对象（无共享引用）。
 */
export function normalizeSecondLife(raw) {
  const src = isObj(raw) ? raw : {};
  const out = emptySecondLife();

  // 1) keepsakes（篮子、归来、借出都引用它，先洗）
  const keepsakes = {};
  const rawKeepsakes = isObj(src.keepsakes) ? src.keepsakes : {};
  let placedCount = 0;
  for (const [key, val] of Object.entries(rawKeepsakes)) {
    const def = objectDefOf(key);
    if (!def || !isObj(val)) continue;
    const fromCityId = cityOf(val.fromCityId) ? val.fromCityId : '';
    let placed = val.placed === true;
    if (placed && placedCount >= SL_RULES.maxShelf) placed = false;
    if (placed) placedCount++;
    keepsakes[key] = {
      id: key,
      name: text(def.name, 40) || text(val.name, 40) || key,
      image: artUrl(def.image, 'object', key),
      note: text(val.note, 160) || text(def.note, 160),
      fromCity: text(val.fromCity, 40) || (fromCityId ? cityOf(fromCityId).name : ''),
      fromCityId,
      placed,
      firstAt: posInt(val.firstAt) || posInt(val.lastAt) || 0,
      usedCount: clampInt(val.usedCount, 0, 999, 0),
    };
  }

  // 2) visited
  const visited = {};
  const rawVisited = isObj(src.visited) ? src.visited : {};
  for (const [key, val] of Object.entries(rawVisited)) {
    if (!cityOf(key)) continue;
    if (!isObj(val)) continue;
    visited[key] = {
      id: key,
      visits: clampInt(val.visits, 1, 9999, 1),
      lastAt: posInt(val.lastAt) || 0,
    };
  }

  // 3) friends
  const friends = {};
  const rawFriends = isObj(src.friends) ? src.friends : {};
  for (const [key, val] of Object.entries(rawFriends)) {
    const def = friendDefOf(key);
    if (!def || !isObj(val)) continue;
    const cityId = cityOf(val.cityId) ? val.cityId : '';
    friends[key] = {
      id: key,
      name: text(def.name, 40) || text(val.name, 40) || key,
      role: text(def.role, 40),
      image: artUrl(def.image, 'friend', key),
      placeName: text(val.placeName, 40) || (cityId ? cityOf(cityId).name : ''),
      cityId,
      metAt: posInt(val.metAt) || posInt(val.lastMetAt) || 0,
      lastMetAt: posInt(val.lastMetAt) || posInt(val.metAt) || 0,
      times: clampInt(val.times, 1, 9999, 1),
    };
  }

  // 4) habits（按 id 去重；id 必须在内容表里或至少带文案）
  const habits = [];
  const seenHabits = new Set();
  for (const rawHabit of Array.isArray(src.habits) ? src.habits : []) {
    if (habits.length >= SL_RULES.maxHabits) break;
    if (!isObj(rawHabit)) continue;
    const id = idText(rawHabit.id, 60);
    if (!id || seenHabits.has(id)) continue;
    const def = habitDefOf(id);
    const t = text(rawHabit.text, 80) || (def ? def.text : '');
    if (!t) continue;
    seenHabits.add(id);
    habits.push({ id, text: t });
  }

  // 5) promises（按 id 去重；文本必填；cityId 必须是真城）
  const promises = [];
  const seenPromises = new Set();
  for (const rawPromise of Array.isArray(src.promises) ? src.promises : []) {
    if (promises.length >= SL_RULES.maxPromises) break;
    if (!isObj(rawPromise)) continue;
    const t = text(rawPromise.text, 80);
    if (!t) continue;
    const at = posInt(rawPromise.at) || 0;
    const id = idText(rawPromise.id, 80) || ('pr-' + hash32(t + ':' + at).toString(36));
    if (seenPromises.has(id)) continue;
    seenPromises.add(id);
    const cityId = cityOf(rawPromise.cityId) ? rawPromise.cityId : '';
    promises.push({ id, text: t, ...(cityId ? { cityId } : {}), at });
  }

  // 6) returns（先洗后去重、按 at 倒序；只保留有效城的归来）
  const returns = [];
  const seenReturnIds = new Set();
  for (const rawReturn of Array.isArray(src.returns) ? src.returns : []) {
    const ret = normalizeReturn(rawReturn);
    if (!ret || seenReturnIds.has(ret.id)) continue;
    seenReturnIds.add(ret.id);
    returns.push(ret);
  }
  returns.sort((a, b) => b.at - a.at);
  if (returns.length > SL_RULES.maxReturns) returns.length = SL_RULES.maxReturns;

  // 7) 当时在途的明信片（trip 的 postcard 也会并进历史，供状态层留存）
  const postcards = [];
  const seenPostcardIds = new Set();
  for (const rawPostcard of Array.isArray(src.postcards) ? src.postcards : []) {
    if (postcards.length >= SL_RULES.maxPostcards) break;
    const pc = normalizePostcard(rawPostcard, null);
    if (!pc || seenPostcardIds.has(pc.id)) continue;
    seenPostcardIds.add(pc.id);
    postcards.push(pc);
  }

  // 8) 在途 trip：only status==='away' + 可用 trip + 真实城市 才保留在途
  let trip = null;
  let status = 'home';
  if (src.status === 'away') {
    const rawTrip = isObj(src.trip) ? src.trip : null;
    const city = rawTrip ? cityOf(rawTrip.cityId) : null;
    if (rawTrip && city) {
      const startedAt = posInt(rawTrip.startedAt) || 1;
      let duration = Number(rawTrip.dueAt) - startedAt;
      if (!Number.isFinite(duration) || duration <= 0) duration = SL_TIMING.firstTripMinMs;
      duration = Math.max(1, Math.min(SL_TIMING.maxTripMs, Math.floor(duration)));
      const dueAt = startedAt + duration;
      const stage = clampInt(rawTrip.stage, 1, 3, 1);
      const seed = idText(rawTrip.seed, 120) || ('legacy:' + city.id + ':' + startedAt);
      const takenFood = [];
      for (const k of Array.isArray(rawTrip.takenFood) ? rawTrip.takenFood : []) {
        if (typeof k === 'string' && catOf(k) && !takenFood.includes(k)) takenFood.push(k);
        if (takenFood.length >= SL_RULES.maxBasket) break;
      }
      const takenKeepsake = typeof rawTrip.takenKeepsake === 'string' && own(keepsakes, rawTrip.takenKeepsake)
        ? rawTrip.takenKeepsake
        : null;
      let postcardAt = posInt(rawTrip.postcardAt) || 0;
      if (!postcardAt) postcardAt = postcardAtOf(seed, startedAt, dueAt);
      postcardAt = Math.max(startedAt + 1, Math.min(Math.max(startedAt + 1, dueAt - 1), postcardAt));
      let postcard = rawTrip.postcard ? normalizePostcard(rawTrip.postcard, city) : null;
      if (postcard && postcard.cityId !== city.id) postcard = null;
      if (postcard) {
        if (!seenPostcardIds.has(postcard.id)) {
          seenPostcardIds.add(postcard.id);
          postcards.push(postcard);
        }
        postcardAt = Math.min(postcardAt, Math.max(startedAt + 1, dueAt - 1));
      }
      postcards.sort((a, b) => a.at - b.at);
      trip = {
        cityId: city.id,
        stage,
        startedAt,
        dueAt,
        seed,
        takenFood,
        takenKeepsake,
        postcard,
        postcardAt,
      };
      status = 'away';
    }
  }

  // 9) 篮子（最多 2 件、key 不重复；食物必须是已知 catalog key，旧物必须真的拥有）
  const basket = [];
  const seenBasketKeys = new Set();
  for (const rawItem of Array.isArray(src.basket) ? src.basket : []) {
    if (basket.length >= SL_RULES.maxBasket) break;
    const rawKey = typeof rawItem === 'string' ? rawItem : isObj(rawItem) ? rawItem.key : '';
    const parsed = parseBasketKey(rawKey);
    if (!parsed || seenBasketKeys.has(parsed.key)) continue;
    if (parsed.kind === 'keepsake' && !own(keepsakes, parsed.id)) continue;
    seenBasketKeys.add(parsed.key);
    basket.push({ key: parsed.key, at: isObj(rawItem) ? posInt(rawItem.at) || 0 : 0 });
  }

  // 10) notice（只有在途被清掉；离开时它已经不在家了）
  let notice = null;
  if (status !== 'away' && isObj(src.notice)) {
    const at = posInt(src.notice.at) || 0;
    const t = text(src.notice.text, 60);
    if (at > 0 && t) notice = { at, text: t };
  }

  // 10b) 旅行邮局：缺 gacha 对象 → 起始 10 张（旧档第一次迁移/新档）；已有对象 → 只清洗不重送。
  //      注意必须在 src 还是原始入参时取 src.gacha；归一化后的状态带 gacha，重复 normalize 不会多送。
  //      Travel V5：老玩家（旧 gacha 对象存在）第一次进入 V5 且还没有 capsules → 开张邮票 +10，
  //      仅一次（之后有 capsules 就不再送）；新档/空档没有旧 gacha → 不双送（仍是 V3.1 的 10 张）。
  const hadGachaObject = isObj(src.gacha);
  const hadCapsulesObject = isObj(src.capsules);
  let gacha = normalizeGacha(src.gacha);
  const capsules = normalizeCapsules(src.capsules);
  const clovers = normalizeClovers(src.clovers);
  if (hadGachaObject && !hadCapsulesObject) {
    gacha = addGachaStamps(gacha, CAPSULE_RULES.welcomeStamps);
  }

  // 10c) Travel V5.3：旧日旅行记忆种子 —— 旧卡不是收藏，是它以前去过的地方 / 认识的人。
  //      从（清洗后的）gacha.cards 读取已拥有的旧卡：city:<id> → visited「以前去过」
  //      {id, visits:1, lastAt:0}；friend:<id> → friends 旧识记录（metAt:0, lastMetAt:0, times:1）。
  //      只补缺：已有 visited / friends 保留真实值，不覆盖；不 seed keepsakes（旧物由旧卡展示）；
  //      不增加 stats、不碰 trip/status/awaySince；不修改 gacha.cards；重复 normalize 幂等。
  for (const [cardKey, count] of Object.entries(gacha.cards)) {
    if (!(Number(count) > 0)) continue;
    if (cardKey.startsWith('city:')) {
      const cid = cardKey.slice('city:'.length);
      if (!cityOf(cid) || own(visited, cid)) continue;
      visited[cid] = { id: cid, visits: 1, lastAt: 0 };
    } else if (cardKey.startsWith('friend:')) {
      const fid = cardKey.slice('friend:'.length);
      const def = friendDefOf(fid);
      if (!def || own(friends, fid)) continue;
      const fc = def.cityId ? cityOf(def.cityId) : null;
      friends[fid] = {
        id: fid,
        name: text(def.name, 40) || fid,
        role: text(def.role, 40),
        image: artUrl(def.image, 'friend', fid),
        placeName: fc ? fc.name : '',
        cityId: fc ? fc.id : '',
        metAt: 0,
        lastMetAt: 0,
        times: 1,
      };
    }
  }

  // 11) 内部节奏字段 + 诊断统计
  const rawStats = isObj(src.stats) ? src.stats : {};
  const returnsCount = returns.length;
  const awayCount = status === 'away' ? 1 : 0;
  const statTrips = Math.max(
    clampInt(rawStats.trips, 0, 1e7, 0),
    returnsCount + awayCount,
  );
  const statReturns = Math.max(clampInt(rawStats.returns, 0, 1e7, 0), returnsCount);
  const statPostcards = Math.max(clampInt(rawStats.postcards, 0, 1e7, 0), postcards.length);
  const firstReturnAt = posInt(src.firstReturnAt) || (returns.length ? returns[returns.length - 1].at : 0);
  const lastReturnAt = posInt(src.lastReturnAt) || (returns.length ? returns[0].at : 0);
  const nextEligibleAt = posInt(src.nextEligibleAt) || 0;

  return {
    version: 3,
    status,
    awaySince: status === 'away' && trip ? trip.startedAt : 0,
    basket,
    notice,
    trip,
    postcards,
    returns,
    keepsakes,
    visited,
    friends,
    habits,
    promises,
    gacha,
    capsules,
    clovers,
    stats: { trips: statTrips, returns: statReturns, postcards: statPostcards },
    nextEligibleAt,
    lastReturnAt,
    firstReturnAt,
  };
}

/* ── 归来 / 明信片记录清洗 ─────────────────────────────────────────────────── */

function normalizePostcard(raw, city) {
  if (!isObj(raw)) return null;
  const c = city || cityOf(raw.cityId);
  if (!c) return null;
  const at = posInt(raw.at) || 0;
  if (!at) return null;
  const id = idText(raw.id, 100) || ('pc-' + (posInt(raw.at) || 0) + '-' + c.id);
  return {
    id,
    at,
    cityId: c.id,
    cityName: c.name,
    image: cityPhotoUrl(c.id),
    text: text(raw.text, 160) || ('它在' + c.name + '的街角站了一会儿，拍了张照。'),
    caption: text(raw.caption, 80) || c.name,
  };
}

function normalizeTilt(v, seed) {
  const n = Number(v);
  if (Number.isFinite(n)) return Math.max(-7, Math.min(7, Math.round(n * 10) / 10));
  // 缺省：由 seed 派生一个 −4..4 的轻微歪斜，像它随手拍的
  return Math.round((hashUnit(String(seed || '') + ':tilt') * 8 - 4) * 10) / 10;
}

function normalizeReturn(raw) {
  if (!isObj(raw)) return null;
  const city = cityOf(raw.cityId);
  if (!city) return null;
  const at = posInt(raw.at);
  if (!at) return null;
  const stage = clampInt(raw.stage, 1, 3, 1);
  let id = idText(raw.id, 100);
  if (!id) id = 'r-' + at + '-' + city.id;

  const title = text(raw.title, 60) || (city.name + ' · 第 ' + stage + ' 次');
  const lines = [];
  for (const rawLine of Array.isArray(raw.lines) ? raw.lines : []) {
    const s = text(rawLine, 100);
    if (s && !lines.includes(s) && lines.length < 3) lines.push(s);
  }
  for (const fb of [city.facts && city.facts[0], city.premises && city.premises[0]]) {
    if (lines.length >= 2) break;
    const s = text(fb, 100);
    if (s && !lines.includes(s)) lines.push(s);
  }
  while (lines.length < 2) lines.push('它回来了。');

  let note = text(raw.note, 160);
  let noteSource = raw.noteSource === 'model' ? 'model' : 'template';
  if (!note) {
    note = text(city.facts && city.facts[0], 160) || '它回来了。';
    noteSource = 'template';
  }
  const voicePending = noteSource !== 'model' && raw.voicePending !== false;

  const rawPhoto = isObj(raw.photo) ? raw.photo : {};
  const filter = PHOTO_FILTERS.includes(rawPhoto.filter) ? rawPhoto.filter : 'none';
  const caption = text(rawPhoto.caption, 80) || title;
  const photo = {
    src: cityPhotoUrl(city.id),
    alt: text(rawPhoto.alt, 100) || (city.name + ' · ' + caption),
    filter,
    tilt: normalizeTilt(rawPhoto.tilt, id),
    caption,
  };

  let friend = null;
  if (isObj(raw.friend)) {
    const fid = idText(raw.friend.id, 60);
    const def = friendDefOf(fid);
    if (def) {
      friend = {
        id: fid,
        name: text(def.name, 40) || fid,
        role: text(def.role, 40),
        image: artUrl(def.image, 'friend', fid),
        metBefore: raw.friend.metBefore === true,
      };
    }
  }

  let guest = null;
  if (isObj(raw.guest)) {
    const gid = idText(raw.guest.id, 60);
    const def = friendDefOf(gid);
    if (def && (!friend || friend.id !== gid)) {
      guest = {
        id: gid,
        name: text(def.name, 40) || gid,
        role: text(def.role, 40),
        image: artUrl(def.image, 'friend', gid),
        line: text(raw.guest.line, 80) || text(def.line, 80) || fallbackGuestLine(gid, id),
      };
    }
  }

  let keepsake = null;
  if (isObj(raw.keepsake)) {
    const kid = idText(raw.keepsake.id, 60);
    const def = objectDefOf(kid);
    if (def) {
      keepsake = {
        id: kid,
        name: text(def.name, 40) || kid,
        image: artUrl(def.image, 'object', kid),
        note: text(raw.keepsake.note, 160) || text(def.note, 160),
        fromCity: text(raw.keepsake.fromCity, 40) || city.name,
        isNew: raw.keepsake.isNew === true,
      };
    }
  }

  let change = null;
  if (isObj(raw.change)) {
    const cid = idText(raw.change.id, 60);
    const def = habitDefOf(cid);
    const t = text(raw.change.text, 80) || (def ? def.text : '');
    if (cid && t) change = { id: cid, text: t };
  }

  let promise = null;
  if (isObj(raw.promise)) {
    const pid = idText(raw.promise.id, 80) || ('pr-' + (id || at));
    const t = text(raw.promise.text, 80);
    if (t) promise = { id: pid, text: t };
  } else if (typeof raw.promise === 'string') {
    const t = text(raw.promise, 80);
    if (t) promise = { id: 'pr-' + hash32(t + ':' + at).toString(36), text: t };
  }

  return {
    id,
    at,
    cityId: city.id,
    cityName: city.name,
    stage,
    seen: raw.seen === true,
    title,
    lines,
    note,
    noteSource,
    photo,
    friend,
    guest,
    keepsake,
    change,
    promise,
    voicePending,
  };
}

/* ── 节奏计算（全部只看 seed + 起止时刻，可重放）────────────────────────────── */

function firstDepartDelay(seed) {
  const { firstDepartMinMs, firstDepartMaxMs } = SL_TIMING;
  return Math.floor(firstDepartMinMs + hashUnit(String(seed) + ':first-depart') * (firstDepartMaxMs - firstDepartMinMs));
}

function firstTripDuration(seed) {
  const { firstTripMinMs, firstTripMaxMs } = SL_TIMING;
  return Math.max(1, Math.floor(firstTripMinMs + hashUnit(String(seed) + ':first-trip') * (firstTripMaxMs - firstTripMinMs)));
}

function laterTripDuration(seed) {
  const key = String(seed) + ':later-trip';
  const roll = hashUnit(key);
  let acc = 0;
  let bucket = null;
  for (const b of SL_TIMING.laterTripBuckets) {
    acc += b.weight;
    if (roll < acc) {
      bucket = b;
      break;
    }
  }
  if (!bucket) bucket = SL_TIMING.laterTripBuckets[SL_TIMING.laterTripBuckets.length - 1];
  const ms = Math.floor(bucket.minMs + hashUnit(key + ':len') * (bucket.maxMs - bucket.minMs));
  return Math.max(1, Math.min(SL_TIMING.maxTripMs, ms));
}

function restMsFor(seed) {
  const { restMinMs, restMaxMs } = SL_TIMING;
  return Math.floor(restMinMs + hashUnit(String(seed) + ':rest') * (restMaxMs - restMinMs));
}

function postcardAtOf(seed, startedAt, dueAt) {
  const duration = Math.max(1, dueAt - startedAt);
  const { postcardMinFraction, postcardMaxFraction } = SL_TIMING;
  const frac = postcardMinFraction + hashUnit(String(seed) + ':postcard') * (postcardMaxFraction - postcardMinFraction);
  const offset = Math.max(1, Math.min(duration - 1, Math.round(duration * frac)));
  return startedAt + offset;
}

/** 按 seed 从不重复的候选里挑一个；与候选数组顺序无关（平票按 id 字典序）。 */
function pickBySeed(pool, seed, salt) {
  let best = null;
  for (const id of pool) {
    const score = hashUnit(String(seed) + ':' + salt + ':' + String(id));
    if (!best || score < best.score || (score === best.score && String(id) < String(best.id))) {
      best = { id: String(id), score };
    }
  }
  return best ? best.id : '';
}

/**
 * 旧 gacha 卡册里的旧城 id（city:<id>，有效城，次数 > 0）。Travel V5.3：只作为「重访」分支的优先候选，
 * 不增加概率/路线；无旧城卡 → 空数组，选城与旧版完全一致。
 */
function oldCityIdsFromGacha(gacha) {
  const cards = isObj(gacha) && isObj(gacha.cards) ? gacha.cards : null;
  if (!cards) return [];
  const ids = [];
  for (const [key, count] of Object.entries(cards)) {
    if (!(Number(count) > 0) || !key.startsWith('city:')) continue;
    const id = key.slice('city:'.length);
    if (cityOf(id) && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

/**
 * 旧友卡里的「本地旧友」：friend:<id> 已拥有、friendDefOf 有效、非 guest、且朋友定义的城市就是本次返回的城。
 * 没有 → ''（旧友重逢不触发，既有 friend/guest 逻辑照旧）。
 */
function oldLocalFriendForCity(gacha, cityId) {
  const cards = isObj(gacha) && isObj(gacha.cards) ? gacha.cards : null;
  if (!cards || !cityOf(cityId)) return '';
  const ids = [];
  for (const [key, count] of Object.entries(cards)) {
    if (!(Number(count) > 0) || !key.startsWith('friend:')) continue;
    const fid = key.slice('friend:'.length);
    const def = friendDefOf(fid);
    if (!def || def.guest === true) continue;
    if (def.cityId === cityId) ids.push(fid);
  }
  ids.sort();
  return ids[0] || '';
}

/**
 * 它自己选下一座城（内部函数，不导出——玩家没有选城接口）。
 * 首趟：SL_STARTER_CITIES 里挑一座还没去过的深度城（内容库的「首趟优先」）。
 * 之后：按 SL_RULES 的三条分支（赴约 / 重访 / 探索）从候选里确定性挑一座。
 * Travel V5.3：重访分支里若 oldCityIds 非空，优先旧城（visits<3 优先；否则旧城）；无旧城卡时与旧版一致。
 */
function chooseTripCity({ visited, promises, seed, first, oldCityIds }) {
  const allIds = CITY_LIST.map((c) => c.id);
  if (first) {
    const starters = (Array.isArray(SL_STARTER_CITIES) ? SL_STARTER_CITIES : [])
      .filter((id) => cityOf(id));
    const freshStarters = starters.filter((id) => !(visited[id] && visited[id].visits > 0));
    if (freshStarters.length) return pickBySeed(freshStarters, seed, 'starter');
    if (starters.length) return pickBySeed(starters, seed, 'starter');
    const deep = CITY_LIST.filter((c) => c.deep).map((c) => c.id);
    return pickBySeed(deep.length ? deep : allIds, seed, 'starter') || allIds[0];
  }

  const visitedIds = allIds.filter((id) => visited[id] && visited[id].visits > 0);
  const unvisited = allIds.filter((id) => !(visited[id] && visited[id].visits > 0));
  const promiseCities = [];
  for (const p of promises) {
    if (isObj(p) && cityOf(p.cityId) && !promiseCities.includes(p.cityId)) promiseCities.push(p.cityId);
  }
  const roll = hashUnit(String(seed) + ':route');
  let pool = null;
  if (promiseCities.length && roll < SL_RULES.promiseRouteChance) {
    pool = promiseCities;
  } else if (visitedIds.length && roll < SL_RULES.promiseRouteChance + SL_RULES.revisitRouteChance) {
    // Travel V5.3：重访分支（既有 25% 区间）里，旧城卡城市优先「旧地重游」。
    //  - 旧城且 visits<3 → 只从这些里挑；
    //  - 否则若还有旧城（都到访 ≥3）→ 仍从旧城里挑（旧卡优先，不新增概率）；
    //  - 无旧城卡 / 旧城已不在 visited（坏档）→ 完全走旧逻辑。
    const oldSet = new Set((Array.isArray(oldCityIds) ? oldCityIds : [])
      .map((v) => {
        const s = typeof v === 'string' ? v.trim() : '';
        return s.startsWith('city:') ? s.slice('city:'.length) : s;
      })
      .filter((id) => cityOf(id)));
    const oldVisited = oldSet.size ? visitedIds.filter((id) => oldSet.has(id)) : [];
    const oldDeepen = oldVisited.filter((id) => (visited[id].visits || 0) < 3);
    if (oldDeepen.length) {
      pool = oldDeepen;
    } else if (oldVisited.length) {
      pool = oldVisited;
    } else {
      const deepen = visitedIds.filter((id) => (visited[id].visits || 0) < 3);
      pool = deepen.length ? deepen : (unvisited.length ? unvisited : visitedIds);
    }
  } else {
    pool = unvisited.length ? unvisited : (visitedIds.length ? visitedIds : allIds);
  }
  return pickBySeed(pool, seed, 'city') || pickBySeed(allIds, seed, 'fallback') || allIds[0];
}

/* ── 内容调用兜底（内容库正常时不会用到；保证「它总会回来」不被文案异常卡死）── */

function fallbackMid(city) {
  return {
    text: city ? ('它在' + city.name + '的街角站了一会儿，拍了张照。') : '它寄来一张照片。',
    caption: city ? city.name : '途中',
  };
}

function safeBuildMid(input) {
  try {
    const m = buildMidMaterial(input);
    if (isObj(m)) return m;
  } catch {
    /* 内容库异常 → 用兜底文案，绝不让 tick 抛错 */
  }
  return fallbackMid(cityOf(input && input.cityId));
}

function safeBuildReturn(input, city) {
  try {
    const m = buildReturnMaterial(input);
    if (isObj(m)) return m;
  } catch {
    /* 内容库异常 → 用兜底材料，归来照常结算 */
  }
  return {
    title: city.name + ' · 第 ' + input.stage + ' 次',
    lines: [city.facts && city.facts[0], city.premises && city.premises[0]].filter(Boolean),
    note: (city.facts && city.facts[0]) || ('它从' + city.name + '回来了。'),
    photo: { filter: 'warm', caption: city.name },
    objectId: '',
    friendId: null,
    guestId: null,
    habitId: null,
    promise: null,
    ...(input.takenKeepsakeId ? { usedKeepsakeId: input.takenKeepsakeId } : {}),
  };
}

/** 内容库缺 objectId 时的兜底：优先挑一件还没拥有的物件。 */
function fallbackObjectId(keepsakes, seed, cityId) {
  const table = isObj(SL_OBJECTS) ? SL_OBJECTS : {};
  const ids = Object.keys(table).filter((id) => isObj(table[id]));
  if (!ids.length) return '';
  const fresh = ids.filter((id) => !own(keepsakes, id));
  const pool = fresh.length ? fresh : ids;
  return pickBySeed(pool, String(seed) + ':' + String(cityId || ''), 'obj');
}

function fallbackGuestLine(guestId, seed) {
  return GUEST_LINES[hash32(String(guestId) + ':' + String(seed)) % GUEST_LINES.length];
}

function noticeLine(key, at) {
  return NOTICE_LINES[hash32(String(key) + ':' + String(at)) % NOTICE_LINES.length];
}

/* ── 出发时的取物决策 ─────────────────────────────────────────────────────── */

/**
 * 它从篮子里带走什么。返回被带走的 basket key 集合、食物 key、至多一件旧物 id。
 *   - 首趟：食物全带 + 至多一件旧物（让「带走了」可见）；
 *   - 之后：50% 全带 / 35% 只挑一件 / 15% 什么都不带；
 *   - 食物必须库存里真的至少有 1 份（inventory 未知时一律不碰食物，宁可不带也不误扣）；
 *   - 旧物必须真的拥有；最多借一件（第二件留在篮子里）。
 * 没被带走的条目原样留在篮子里（调用方只移除被带走的 key）。
 */
function chooseTake({ basket, inventory, keepsakes, seed, first }) {
  const available = [];
  for (const b of basket) {
    const parsed = parseBasketKey(b.key);
    if (!parsed) continue;
    if (parsed.kind === 'food') {
      if (!inventory) continue;
      const have = Math.floor(Number(inventory[parsed.id]) || 0);
      if (have < 1) continue;
      available.push({ key: parsed.key, kind: 'food', id: parsed.id });
    } else if (own(keepsakes, parsed.id)) {
      available.push({ key: parsed.key, kind: 'keepsake', id: parsed.id });
    }
  }
  if (!available.length) return { keys: [], food: [], keepsake: null };

  const foods = available.filter((x) => x.kind === 'food');
  const keeps = available.filter((x) => x.kind === 'keepsake');
  let takeFoods = [];
  let takeKeeps = [];
  let mode = 'all';
  if (!first) {
    const roll = hashUnit(String(seed) + ':take');
    if (roll < SL_RULES.takeAllChance) mode = 'all';
    else if (roll < SL_RULES.takeAllChance + SL_RULES.takeOneChance) mode = 'one';
    else mode = 'none';
  }
  if (mode === 'all') {
    takeFoods = foods;
    takeKeeps = keeps;
  } else if (mode === 'one') {
    let best = null;
    for (const item of available) {
      const score = hashUnit(String(seed) + ':pick:' + item.key);
      if (!best || score < best.score || (score === best.score && item.key < best.item.key)) {
        best = { item, score };
      }
    }
    if (best) {
      if (best.item.kind === 'food') takeFoods = [best.item];
      else takeKeeps = [best.item];
    }
  }
  // 旧物每次最多借一件（第二件留在门口，等下一次）
  if (takeKeeps.length > 1) {
    let best = null;
    for (const item of takeKeeps) {
      const score = hashUnit(String(seed) + ':pick-keepsake:' + item.key);
      if (!best || score < best.score || (score === best.score && item.key < best.item.key)) {
        best = { item, score };
      }
    }
    takeKeeps = best ? [best.item] : [];
  }
  const pickKeepsake = takeKeeps.length ? takeKeeps[0] : null;
  const keys = [...takeFoods.map((x) => x.key), ...(pickKeepsake ? [pickKeepsake.key] : [])];
  return {
    keys,
    food: takeFoods.map((x) => x.id),
    keepsake: pickKeepsake ? pickKeepsake.id : null,
  };
}

/* ── 归来结算：自动写 returns / keepsakes / visited / friends / habits / promises ── */

/**
 * 生成一条 §5 Return，并就地更新传入的可变副本（keepsakes/friends/habits/promises）。
 * 卡片、人物、物件、变化、约定一律按内容库给的 id 落库；id 不合法就安全降级（null/兜底）。
 * 不要求玩家领取：物品与记忆在归来这一刻就已入库，seen 只表示有没有打开看过。
 */
function makeReturnRecord(work, trip, city, at, oldFriendId = '') {
  const { keepsakes, friends, habits, promises } = work;
  const seed = trip.seed;
  const stage = trip.stage;
  const rawMaterial = safeBuildReturn(
    { cityId: city.id, stage, seed, takenKeepsakeId: trip.takenKeepsake || null },
    city,
  );
  const mat = isObj(rawMaterial) ? rawMaterial : {};
  const rawPhoto = isObj(mat.photo) ? mat.photo : {};
  // Travel V5.3 旧友重逢：已拥有该城本地旧友卡（非 guest；friendDefOf(id).cityId === city.id）时，
  // 这次 return 的 friend 换成该旧友（覆盖内容材料给的 mat.friendId）。不新增卡/奖励；guest 逻辑不变。
  const oldFriendWanted = idText(oldFriendId, 60);
  const oldFriendDef = friendDefOf(oldFriendWanted);
  const oldFriendUsed = !!(oldFriendDef && oldFriendDef.guest !== true && oldFriendDef.cityId === city.id);

  // 标题 / 短句 / 便条：内容优先；缺字段时用城市事实兜底（不编新事实）
  const title = text(mat.title, 60) || (city.name + ' · 第 ' + stage + ' 次');
  const lines = [];
  for (const rawLine of Array.isArray(mat.lines) ? mat.lines : []) {
    const s = text(rawLine, 100);
    if (s && !lines.includes(s) && lines.length < 3) lines.push(s);
  }
  for (const fb of [city.facts && city.facts[0], city.premises && city.premises[0], '它回来了，包里多了点东西。']) {
    if (lines.length >= 2) break;
    const s = text(fb, 100);
    if (s && !lines.includes(s)) lines.push(s);
  }
  while (lines.length < 2) lines.push('它回来了。');

  let note = text(mat.note, 160);
  if (!note) note = text(city.facts && city.facts[0], 160) || '它回来了。';

  // 照片：src 只由 cityId 拼；filter 白名单；tilt 夹到轻微歪斜
  const filter = PHOTO_FILTERS.includes(rawPhoto.filter) ? rawPhoto.filter : 'warm';
  const caption = text(rawPhoto.caption, 80) || title;
  const photo = {
    src: cityPhotoUrl(city.id),
    alt: city.name + ' · ' + caption,
    filter,
    tilt: normalizeTilt(rawPhoto.tilt, seed),
    caption,
  };

  // 朋友（本地熟人）：首次遇见 metBefore=false；每次相遇 times+1。
  // 旧友重逢（oldFriendUsed）：friend 用旧友卡的人，metBefore 必为 true；times 仍按现有 friends 记录 +1。
  let friend = null;
  const friendId = oldFriendUsed ? oldFriendWanted : idText(mat.friendId, 60);
  if (friendDefOf(friendId)) {
    const def = friendDefOf(friendId);
    const prev = own(friends, friendId) ? friends[friendId] : null;
    friends[friendId] = {
      id: friendId,
      name: text(def.name, 40) || friendId,
      role: text(def.role, 40),
      image: artUrl(def.image, 'friend', friendId),
      placeName: city.name,
      cityId: city.id,
      metAt: prev && prev.metAt ? prev.metAt : at,
      lastMetAt: at,
      times: Math.min(9999, (prev && prev.times ? prev.times : 0) + 1),
    };
    friend = {
      id: friendId,
      name: friends[friendId].name,
      role: friends[friendId].role,
      image: friends[friendId].image,
      metBefore: oldFriendUsed || !!prev,
    };
  }

  // 客人（路过的人/猫/鸽子；也算「认识的人」，同样记进 friends）
  let guest = null;
  const guestId = idText(mat.guestId, 60);
  if (friendDefOf(guestId) && guestId !== friendId) {
    const def = friendDefOf(guestId);
    const prev = own(friends, guestId) ? friends[guestId] : null;
    friends[guestId] = {
      id: guestId,
      name: text(def.name, 40) || guestId,
      role: text(def.role, 40),
      image: artUrl(def.image, 'friend', guestId),
      placeName: city.name,
      cityId: city.id,
      metAt: prev && prev.metAt ? prev.metAt : at,
      lastMetAt: at,
      times: Math.min(9999, (prev && prev.times ? prev.times : 0) + 1),
    };
    guest = {
      id: guestId,
      name: friends[guestId].name,
      role: friends[guestId].role,
      image: friends[guestId].image,
      line: text(def.line, 80)
        || text(mat.guestLine, 80)
        || fallbackGuestLine(guestId, seed),
    };
  }

  // 旧物归还不消失：被借走的那件 usedCount +1（保留摆放状态与首得时刻）
  let usedId = idText(mat.usedKeepsakeId, 60);
  if (!own(keepsakes, usedId)) {
    usedId = trip.takenKeepsake && own(keepsakes, trip.takenKeepsake) ? trip.takenKeepsake : '';
  }
  if (usedId) {
    const k = keepsakes[usedId];
    keepsakes[usedId] = { ...k, usedCount: Math.min(999, (k.usedCount || 0) + 1) };
  }

  // 它带回来的新物件（同一件重复带回不算新，保留原摆放/首得/使用次数）
  let keepsake = null;
  let objectId = idText(mat.objectId, 60);
  if (!objectDefOf(objectId)) objectId = fallbackObjectId(keepsakes, seed, city.id);
  const objectDef = objectDefOf(objectId);
  if (objectDef) {
    const isNew = !own(keepsakes, objectId);
    const objectNote = text(objectDef.note, 160);
    if (isNew) {
      keepsakes[objectId] = {
        id: objectId,
        name: text(objectDef.name, 40) || objectId,
        image: artUrl(objectDef.image, 'object', objectId),
        note: objectNote,
        fromCity: city.name,
        fromCityId: city.id,
        placed: false,
        firstAt: at,
        usedCount: 0,
      };
    } else {
      const old = keepsakes[objectId];
      keepsakes[objectId] = {
        ...old,
        name: old.name || text(objectDef.name, 40) || objectId,
        image: old.image || artUrl(objectDef.image, 'object', objectId),
        note: old.note || objectNote,
        fromCity: old.fromCity || city.name,
        fromCityId: old.fromCityId || city.id,
      };
    }
    const k = keepsakes[objectId];
    keepsake = {
      id: k.id,
      name: k.name,
      image: k.image,
      note: k.note,
      fromCity: k.fromCity,
      isNew,
    };
  }

  // 一点变化：小习惯只加一次；已经会了就不再算「新变化」（change:null）
  let change = null;
  const habitId = idText(mat.habitId, 60);
  const habitDef = habitDefOf(habitId);
  if (habitDef && !habits.some((h) => h.id === habitDef.id)) {
    habits.push({ id: habitDef.id, text: habitDef.text });
    change = { id: habitDef.id, text: habitDef.text };
  }

  // 小约定：没有截止时间；同 id 或同文本不重复记；它以后可能为了这个约定再访那座城
  let promise = null;
  let promiseDraft = null;
  if (isObj(mat.promise)) {
    const t = text(mat.promise.text, 80);
    if (t) promiseDraft = { id: idText(mat.promise.id, 80) || ('pr-' + at + '-' + city.id), text: t };
  } else if (typeof mat.promise === 'string') {
    const t = text(mat.promise, 80);
    if (t) promiseDraft = { id: 'pr-' + hash32(t + ':' + at).toString(36), text: t };
  }
  if (promiseDraft) {
    let existing = promises.find((p) => p.id === promiseDraft.id) || promises.find((p) => p.text === promiseDraft.text);
    if (!existing) {
      existing = { id: promiseDraft.id, text: promiseDraft.text, cityId: city.id, at };
      promises.push(existing);
      if (promises.length > SL_RULES.maxPromises) promises.splice(0, promises.length - SL_RULES.maxPromises);
    }
    promise = { id: existing.id, text: existing.text };
  }

  return {
    id: 'r-' + trip.startedAt + '-' + city.id,
    at,
    cityId: city.id,
    cityName: city.name,
    stage,
    seen: false,
    title,
    lines,
    note,
    noteSource: 'template',
    photo,
    friend,
    guest,
    keepsake,
    change,
    promise,
    voicePending: true,
  };
}

/* ── 取上下文 ─────────────────────────────────────────────────────────────── */

/**
 * 解析第一个入参：整份存档（带 own 的 secondLife 或 inventory）还是裸 secondLife。
 * 库存来源优先级：options.inventory > state.inventory；裸 secondLife 只能靠 options.inventory。
 */
function unwrap(state) {
  if (!isObj(state)) return { lifeRaw: null, inv: null };
  const hasSecondLife = own(state, 'secondLife');
  const hasInventory = own(state, 'inventory');
  const looksLikeLife = !hasSecondLife && !hasInventory
    && (own(state, 'status') || own(state, 'basket') || own(state, 'trip') || own(state, 'keepsakes')
      || own(state, 'returns') || own(state, 'visited') || own(state, 'friends') || own(state, 'stats'));
  if (looksLikeLife) return { lifeRaw: state, inv: null };
  return { lifeRaw: hasSecondLife ? state.secondLife : null, inv: isObj(state.inventory) ? state.inventory : null };
}

function contextOf(state, options) {
  const { lifeRaw, inv } = unwrap(state);
  const life = normalizeSecondLife(lifeRaw);
  let inventory = null;
  if (isObj(options) && isObj(options.inventory)) inventory = options.inventory;
  else if (inv) inventory = inv;
  return { life, inventory };
}

function fail(reason, life, extra) {
  return { ok: false, reason, changed: false, secondLife: life, ...(extra || {}) };
}

/* ── 篮子：留 ─────────────────────────────────────────────────────────────── */

/**
 * 把一件东西放到门口（不是出发按钮！）。
 *   - away 时拒绝写篮子（reason:'away'）；
 *   - 只允许真实可用的食物（inventory 里至少有 1 份）与已拥有的物件；
 *   - 最多 2 件，key 不重复（同一食物 key 只能放一份；key 是元素的标识）；
 *   - 不预扣库存：只有它真的带走才扣；
 *   - 放下时立刻写 notice（它注意到了）；首趟之后它不一定带走；
 *   - 首趟：如果还没有排期，就按「放下这一刻 + 1–2 分钟」排第一次出发（不立刻走，也不是
 *     出发按钮——它只是注意到了，决定 1–2 分钟后出门看看）；之后各趟的出发时刻与篮子无关。
 * @returns {{ok:boolean, secondLife:object, changed:boolean, reason?:string}}
 */
export function addBasket(state, { key, now, inventory } = {}) {
  const ctx = contextOf(state, { inventory });
  const life = ctx.life;
  if (life.status === 'away') return fail('away', life);
  const parsed = parseBasketKey(key);
  if (!parsed) return fail('bad-key', life);
  const fullKey = parsed.kind === 'food' ? 'food:' + parsed.id : 'keepsake:' + parsed.id;
  if (life.basket.some((b) => b.key === fullKey)) return fail('in-basket', life);
  if (life.basket.length >= SL_RULES.maxBasket) return fail('full', life);
  if (parsed.kind === 'food') {
    if (!ctx.inventory) return fail('no-stock', life);
    const have = Math.floor(Number(ctx.inventory[parsed.id]) || 0);
    if (have < 1) return fail('no-stock', life);
  } else if (!own(life.keepsakes, parsed.id)) {
    return fail('not-owned', life);
  }
  const at = posInt(now, 0);
  const next = { ...life, basket: [...life.basket, { key: fullKey, at }] };
  if (at > 0) next.notice = { at, text: noticeLine(fullKey, at) };
  // 首趟：还没排期就按「放下这一刻 → 1–2 分钟后」排第一次出发；已有排期/后续趟不动。
  // 没有 now（at=0）时排一个很小的时刻，下一次 tick 就能正常出发（不让 addBasket 卡住首趟）。
  if (life.stats.trips === 0 && !(life.nextEligibleAt > 0)) {
    next.nextEligibleAt = at + firstDepartDelay('basket:' + (at || 'now'));
  }
  return { ok: true, secondLife: next, changed: true };
}

/** 从门口拿回一件东西。away 时拒绝；不在篮子里 → not-in-basket。清空后 notice 一并消失。 */
export function removeBasket(state, { key } = {}) {
  const ctx = contextOf(state);
  const life = ctx.life;
  if (life.status === 'away') return fail('away', life);
  const parsed = parseBasketKey(key);
  if (!parsed) return fail('bad-key', life);
  const fullKey = parsed.kind === 'food' ? 'food:' + parsed.id : 'keepsake:' + parsed.id;
  const idx = life.basket.findIndex((b) => b.key === fullKey);
  if (idx < 0) return fail('not-in-basket', life);
  const basket = life.basket.filter((_, i) => i !== idx);
  return {
    ok: true,
    secondLife: { ...life, basket, notice: basket.length ? life.notice : null },
    changed: true,
  };
}

/** 把门口清空。away 时拒绝；本来空且没有 notice → 幂等 no-op（ok:true, changed:false）。 */
export function clearBasket(state, { now } = {}) {
  const ctx = contextOf(state);
  const life = ctx.life;
  if (life.status === 'away') return fail('away', life);
  if (!life.basket.length && !life.notice) return { ok: true, secondLife: life, changed: false };
  return { ok: true, secondLife: { ...life, basket: [], notice: null }, changed: true };
}

/* ── 归来：看、摆、便条 ───────────────────────────────────────────────────── */

/**
 * 标记一条归来「已看过」。不发放任何奖励、不改 keepsakes/visited（它们早已入库）；
 * 重复标记同一 id 是幂等 no-op；未知 id → not-found。
 */
export function markReturnSeen(state, { id } = {}) {
  const ctx = contextOf(state);
  const life = ctx.life;
  const rid = idText(id, 100);
  if (!rid) return fail('bad-id', life);
  const idx = life.returns.findIndex((r) => r.id === rid);
  if (idx < 0) return fail('not-found', life);
  if (life.returns[idx].seen) return { ok: true, secondLife: life, changed: false };
  const returns = life.returns.map((r, i) => (i === idx ? { ...r, seen: true } : r));
  return { ok: true, secondLife: { ...life, returns }, changed: true };
}

/**
 * 摆出 / 收回一件已拥有的 keepsake（最多 6 件摆放）。
 * 允许在它不在家时整理架子（这是「家」的事，不是出发）。重复切换按当前状态取反。
 */
export function toggleShelf(state, { id } = {}) {
  const ctx = contextOf(state);
  const life = ctx.life;
  let kid = idText(id, 60);
  if (kid.startsWith('keepsake:')) kid = kid.slice(9).trim();
  if (!kid) return fail('bad-id', life);
  if (!own(life.keepsakes, kid)) return fail('not-owned', life);
  const current = life.keepsakes[kid];
  const placedCount = Object.values(life.keepsakes).filter((k) => k.placed).length;
  if (!current.placed && placedCount >= SL_RULES.maxShelf) return fail('shelf-full', life);
  const nextPlaced = !current.placed;
  const keepsakes = { ...life.keepsakes, [kid]: { ...current, placed: nextPlaced } };
  return { ok: true, secondLife: { ...life, keepsakes }, changed: true, placed: nextPlaced };
}

/**
 * 把模型写好的便条落到某条归来的 note 上（可选能力；无模型时宿主不调用即可）。
 *   - 仅对已存在、且还「可尝试」的归来生效；每趟最多一次；
 *   - 成功：note=清洗后的文本、noteSource:'model'、voicePending:false → ok:true；
 *   - 失败（ok:false / 空 / 超 80 字）：消耗该趟机会（voicePending:false），note 与 noteSource
 *     保持模板原样 → ok:false, reason:'model-failed'|'bad-note', changed:true；
 *   - 已经写过/已经尝试过 → 幂等 no-op（ok:false, reason:'already-tried', changed:false）。
 * 这样「每趟最多一次」由状态机兜底：失败后返回的快照里 voicePending 已是 false，
 * UI/路由不会再为同一条归来调模型。
 */
export function applyLifeVoice(state, { id, note, ok } = {}) {
  const ctx = contextOf(state);
  const life = ctx.life;
  const rid = idText(id, 100);
  if (!rid) return fail('bad-id', life);
  const idx = life.returns.findIndex((r) => r.id === rid);
  if (idx < 0) return fail('not-found', life);
  const ret = life.returns[idx];
  if (!ret.voicePending || ret.noteSource === 'model') return fail('already-tried', life);

  const consume = (reason) => {
    const returns = life.returns.map((r, i) => (i === idx ? { ...r, voicePending: false } : r));
    return { ok: false, reason, changed: true, secondLife: { ...life, returns } };
  };
  if (ok === false) return consume('model-failed');
  const cleaned = typeof note === 'string' ? note.replace(/\s+/g, ' ').trim() : '';
  if (!cleaned) return consume('bad-note');
  if (Array.from(cleaned).length > SL_RULES.maxVoiceNoteChars) return consume('bad-note');
  const returns = life.returns.map((r, i) => (
    i === idx
      ? { ...r, note: cleaned, noteSource: 'model', voicePending: false }
      : r
  ));
  return { ok: true, secondLife: { ...life, returns }, changed: true };
}

/* ── 旅行邮局：抽卡状态转移（V3.1 §4；纯规则在 second-life-gacha.js）────────── */

/**
 * 抽卡：花邮票 → 写卡册/保底 → 返回新的 secondLife 与对外 pull 摘要。
 *   - count 只收数字 1 或 10；否则 `{ ok:false, reason:'bad-count' }`，状态不变；
 *   - 余额不足 → `{ ok:false, reason:'no-stamps' }`，不扣邮票、不改计数；
 *   - 成功只改 `secondLife.gacha`，其它字段（trip/returns/basket/…）原样保留；入参不被修改；
 *   - 随机 seed 由宿主生成后传入（纯函数可重放）；`now` 决定本期远方（每 7 天桶）。
 * 路由（GET /life/gacha 的 POST 壳）只负责生成 seed、写回 state、persist 一次、回快照 + pull。
 * @returns {{ok:true, secondLife:object, pull:object, changed:true}|{ok:false, reason:string, secondLife:object, changed:false}}
 */
export function pullGacha(state, { count, now, seed } = {}) {
  const ctx = contextOf(state);
  const life = ctx.life;
  const r = drawGacha({ gacha: life.gacha, count, now, seed });
  if (!r || !r.ok) return fail((r && r.reason) || 'bad-count', life);
  return {
    ok: true,
    secondLife: { ...life, gacha: r.gacha },
    pull: r.pull,
    changed: true,
  };
}

/* ── Travel V5 扭蛋机 + 三叶草（纯规则在 second-life-capsules.js）──────────── */

/**
 * 扭蛋：花邮票 → 写小人册/保底 → 返回新的 secondLife 与对外 pull 摘要。
 *   - count 只收数字 1 或 10；否则 `{ ok:false, reason:'bad-count' }`，状态不变；
 *   - 余额不足（共享 gacha.stamps < 1/10）→ `{ ok:false, reason:'no-stamps' }`，不扣邮票、不改计数；
 *   - 成功只改 `secondLife.capsules` 与 `secondLife.gacha.stamps`（旧 gacha 的 owned/pulls/pity 不动，
 *     旧 132 卡原样保留）；旅行/篮子/归来/三叶草不动；入参不被修改；
 *   - 随机 seed 由宿主生成后传入（纯函数可重放）；`now` 决定本期 UP 小生灵（每 7 天桶）。
 * 路由只负责生成 seed、写回 state、persist 一次、回快照 + pull。
 * @returns {{ok:true, secondLife:object, pull:object, changed:true}|{ok:false, reason:string, secondLife:object, changed:false}}
 */
export function pullCapsules(state, { count, now, seed } = {}) {
  const ctx = contextOf(state);
  const life = ctx.life;
  const r = drawCapsules({
    capsules: life.capsules,
    stamps: life.gacha.stamps,
    count,
    now,
    seed,
  });
  if (!r || !r.ok) return fail((r && r.reason) || 'bad-count', life);
  return {
    ok: true,
    secondLife: {
      ...life,
      // 邮票唯一权威仍是 gacha.stamps；capsules 不另存邮票（视图 capsules.stamps 只是镜像）。
      gacha: { ...life.gacha, stamps: r.stamps },
      capsules: r.capsules,
    },
    pull: r.pull,
    changed: true,
  };
}

/**
 * 采一株三叶草：clovers>0 → 减 1 株、gacha.stamps +1（上限 9999）；0 → no-clover（不改状态）。
 * 不设每日/冷却/倒计时；不碰扭蛋保底/卡册、旧 gacha 卡册、旅行/篮子/归来；入参不被修改。
 * @returns {{ok:true, secondLife:object, clover:{harvested:1,left:number}, changed:true}|{ok:false, reason:'no-clover', secondLife:object, changed:false}}
 */
export function harvestClover(state) {
  const ctx = contextOf(state);
  const life = ctx.life;
  if (life.clovers <= 0) return fail('no-clover', life);
  const stamps = Math.min(GACHA_RULES.maxStamps, life.gacha.stamps + CAPSULE_RULES.cloverStamps);
  const next = {
    ...life,
    clovers: life.clovers - 1,
    gacha: { ...life.gacha, stamps },
  };
  return {
    ok: true,
    secondLife: next,
    clover: { harvested: 1, left: next.clovers },
    changed: true,
  };
}

/* ── 主时钟：它自己的节奏 ─────────────────────────────────────────────────── */

/**
 * 推进 secondLife（幂等）。调用方每次调度/tick 调一次；时间、种子、库存都由调用方给。
 *
 * 行为（一次调用最多发生一个「阶段变化」，离线再久也不补跑多趟）：
 *   1. 在家：
 *        · 清掉过期的 notice；库存已知时把「已不存在于库存」的门口食物清掉（坏档/被吃掉）；
 *        · 没有 nextEligibleAt 时排下一趟：首趟 = now + 1–2 分钟；之后 = now + 45 分钟–3 小时；
 *          （坏档里若 nextEligibleAt 远到不合理，也当没有，重新排）
 *        · now >= nextEligibleAt → 它自己出发：选城、算时长/明信片时刻、按规则取物；
 *          首趟取「能带的都带」；后代取物是它的选择；没带走的留在篮子；
 *          只有真的被带走的食物才扣库存并返回 inventory 补丁。
 *   2. 不在家：
 *        · now >= dueAt → 归来结算（自动写 returns / keepsakes / visited / friends / habits /
 *          promises）；同一 now 再 tick 不会重复结算；下一趟排到 now + 休息时长；
 *        · 否则若还没寄明信片且 now >= postcardAt → 寄出本趟唯一一张（at = 发现它的 now）；
 *        · 否则什么都不做。
 *   3. 若在途 trip 的 startedAt 跑到未来（时钟回拨/坏档），先把整趟平移到 now 并保留剩余时长，
 *      保证不会因为坏时间戳「永远不回来」。
 *
 * @param {object} state 整份存档或裸 secondLife
 * @param {{now:number, seed?:string|number, inventory?:object}} [options]
 * @returns {{ok:boolean, secondLife:object, changed:boolean, events:string[], inventory?:object, reason?:string}}
 */
export function tickSecondLife(state, { now, seed, inventory } = {}) {
  const ctx = contextOf(state, { inventory });
  let life = ctx.life;
  const inv = ctx.inventory;
  const at = Number(now);
  if (!Number.isFinite(at) || at <= 0) {
    return { ok: false, reason: 'bad-now', secondLife: life, changed: false, events: [] };
  }
  const roundAt = Math.floor(at);
  const seedStr = typeof seed === 'string' && seed
    ? seed
    : typeof seed === 'number' && Number.isFinite(seed)
      ? String(seed)
      : String(roundAt);

  const events = [];
  let changed = false;
  let inventoryPatch = null;

  // 门口食物若已不在库存（被吃掉 / 坏档），先从篮子里清掉；库存未知时不猜。
  if (inv && life.basket.length) {
    const kept = life.basket.filter((b) => {
      const parsed = parseBasketKey(b.key);
      if (!parsed) return false;
      if (parsed.kind === 'food') return Math.floor(Number(inv[parsed.id]) || 0) >= 1;
      return own(life.keepsakes, parsed.id);
    });
    if (kept.length !== life.basket.length) {
      life = { ...life, basket: kept };
      if (!kept.length && life.status !== 'away') life = { ...life, notice: null };
      changed = true;
      events.push('basket-pruned');
    }
  }

  /* ── 在家：等待 → 出发 ── */
  if (life.status === 'home') {
    // 过期 notice：只是短反馈，不承诺出发；过 TTL 后 tick 会清掉（视图侧也会按 now 隐藏）
    if (life.notice && roundAt - life.notice.at > SL_TIMING.noticeTtlMs) {
      life = { ...life, notice: null };
      changed = true;
      events.push('notice-cleared');
    }

    // 排下一次出发：首趟 1–2 分钟；之后 45 分钟–3 小时；坏档里离谱的未来时刻当没有
    const maxWait = life.stats.trips === 0 ? SL_TIMING.firstDepartMaxMs : SL_TIMING.restMaxMs;
    const eligible = life.nextEligibleAt;
    const corruptEligible = !(eligible > 0) || eligible > roundAt + maxWait + 1000;
    if (corruptEligible) {
      const delay = life.stats.trips === 0
        ? firstDepartDelay(seedStr)
        : restMsFor(seedStr + ':resume:' + life.stats.trips);
      life = { ...life, nextEligibleAt: roundAt + delay };
      changed = true;
      events.push('scheduled');
    }

    // 到点：它自己出发
    if (roundAt >= life.nextEligibleAt) {
      const first = life.stats.trips === 0;
      const cityId = chooseTripCity({
        visited: life.visited,
        promises: life.promises,
        seed: seedStr,
        first,
        // Travel V5.3：旧城卡城市只作为「重访」分支的优先候选；首趟/赴约/探索分支不变。
        oldCityIds: oldCityIdsFromGacha(life.gacha),
      });
      const city = cityOf(cityId);
      if (city) {
        const priorVisits = life.visited[cityId] ? life.visited[cityId].visits || 0 : 0;
        const stage = Math.max(1, Math.min(3, priorVisits + 1));
        const duration = first ? firstTripDuration(seedStr) : laterTripDuration(seedStr);
        const startedAt = roundAt;
        const dueAt = startedAt + Math.min(SL_TIMING.maxTripMs, Math.max(1, duration));
        const postcardAt = postcardAtOf(seedStr, startedAt, dueAt);
        const take = chooseTake({
          basket: life.basket,
          inventory: inv,
          keepsakes: life.keepsakes,
          seed: seedStr,
          first,
        });
        const takenKeys = new Set(take.keys);
        const basket = life.basket.filter((b) => !takenKeys.has(b.key));

        // 库存扣除严格等于「真实带走的食物」：每种被带走的 key 各 -1，扣到 0 就删键。
        if (take.food.length && inv) {
          const nextInv = { ...inv };
          for (const key of take.food) {
            const have = Math.floor(Number(nextInv[key]) || 0);
            if (have <= 1) delete nextInv[key];
            else nextInv[key] = have - 1;
          }
          inventoryPatch = nextInv;
        }

        life = {
          ...life,
          status: 'away',
          awaySince: startedAt,
          basket,
          notice: null,
          trip: {
            cityId: city.id,
            stage,
            startedAt,
            dueAt,
            seed: seedStr,
            takenFood: take.food,
            takenKeepsake: take.keepsake,
            postcard: null,
            postcardAt,
          },
          stats: { ...life.stats, trips: life.stats.trips + 1 },
          // 在途期间 nextEligibleAt 不再有意义；归来时按休息时长重新排
          nextEligibleAt: 0,
        };
        changed = true;
        events.push('departed');
      }
    }
  } else if (life.status === 'away' && life.trip) {
    /* ── 不在家：明信片 → 归来 ── */
    let trip = life.trip;
    const city = cityOf(trip.cityId);
    if (!city) {
      // 理论上 normalize 已挡掉；这里再做最后一道兜底：城没了就当成回家，不把宠物永远锁在外面。
      life = {
        ...life,
        status: 'home',
        awaySince: 0,
        trip: null,
        nextEligibleAt: roundAt + restMsFor(String(trip.seed || roundAt) + ':dropped'),
      };
      changed = true;
      events.push('trip-dropped');
    }

    // 坏档/时钟回拨：出发时刻跑到未来 → 把整趟平移到 now，保留剩余时长
    if (trip.startedAt > roundAt) {
      const shift = trip.startedAt - roundAt;
      const duration = Math.max(1, Math.min(SL_TIMING.maxTripMs, trip.dueAt - trip.startedAt));
      const newStarted = roundAt;
      const newDue = newStarted + duration;
      let newPostcardAt = trip.postcardAt > trip.startedAt ? trip.postcardAt - shift : newStarted + 1;
      newPostcardAt = Math.max(newStarted + 1, Math.min(Math.max(newStarted + 1, newDue - 1), newPostcardAt));
      trip = { ...trip, startedAt: newStarted, dueAt: newDue, postcardAt: newPostcardAt };
      life = { ...life, trip, awaySince: newStarted };
      changed = true;
      events.push('trip-shifted');
    }

    if (city && roundAt >= trip.dueAt) {
      /* 归来结算：自动入库，不要求玩家领取；不重复结算（trip 立即清空，之后的 tick 走 home 分支） */
      const keepsakes = { ...life.keepsakes };
      const friends = { ...life.friends };
      const habits = life.habits.map((h) => ({ ...h }));
      const promises = life.promises.map((p) => ({ ...p }));
      // Travel V5.3：返回到该城时若拥有本地旧友卡 → 本次 return 的 friend 换成该旧友（metBefore:true / times+1）。
      const oldFriendId = oldLocalFriendForCity(life.gacha, city.id);
      let ret = makeReturnRecord({ keepsakes, friends, habits, promises }, trip, city, roundAt, oldFriendId);
      // 极坏档：同一时刻同一城已有同 id 归来 → 加后缀，绝不覆盖记忆
      if (life.returns.some((r) => r.id === ret.id)) {
        let n = 2;
        let rid = ret.id + '-' + n;
        while (life.returns.some((r) => r.id === rid)) {
          n++;
          rid = ret.id + '-' + n;
        }
        ret = { ...ret, id: rid };
      }
      const visited = {
        ...life.visited,
        [city.id]: {
          id: city.id,
          visits: Math.min(9999, (life.visited[city.id] ? life.visited[city.id].visits || 0 : 0) + 1),
          lastAt: roundAt,
        },
      };
      // 与 normalize 保持同一排序口径（at 倒序、同刻新归来在前），
      // 否则坏档里带未来时间戳的旧归来会让「对输出再 tick」重排 → 破坏幂等。
      const returns = [ret, ...life.returns].sort((a, b) => b.at - a.at);
      if (returns.length > SL_RULES.maxReturns) returns.length = SL_RULES.maxReturns;
      const rest = restMsFor(trip.seed);
      life = {
        ...life,
        status: 'home',
        awaySince: 0,
        trip: null,
        returns,
        keepsakes,
        friends,
        visited,
        habits,
        promises,
        // Travel V3.1：每趟归来自动 +10 张邮票（直接入库、无需领取；上限 9999）。
        // 同一 now 再 tick 不会重复结算 → 不会重复加；其它 gacha 字段（卡册/保底/累计抽数）原样保留。
        gacha: addGachaStamps(life.gacha, GACHA_RULES.tripStamps),
        // Travel V5：每次归来三叶草补到 3 株（不叠加、不设每日/倒计时；采完归来就又长好）。
        clovers: CAPSULE_RULES.cloverMax,
        notice: null,
        stats: { ...life.stats, returns: life.stats.returns + 1 },
        nextEligibleAt: roundAt + rest,
        lastReturnAt: roundAt,
        firstReturnAt: life.firstReturnAt || roundAt,
      };
      changed = true;
      events.push('returned');
    } else if (city && !trip.postcard && roundAt >= trip.postcardAt) {
      /* 途中最多一张明信片；离线错过不补发（归来优先于明信片） */
      const mid = safeBuildMid({ cityId: city.id, stage: trip.stage, seed: trip.seed });
      let pcId = 'pc-' + trip.startedAt + '-' + city.id;
      let n = 2;
      while (life.postcards.some((p) => p.id === pcId) || (trip.postcard && trip.postcard.id === pcId)) {
        pcId = 'pc-' + trip.startedAt + '-' + city.id + '-' + n;
        n++;
      }
      const postcard = {
        id: pcId,
        at: roundAt,
        cityId: city.id,
        cityName: city.name,
        image: cityPhotoUrl(city.id),
        text: text(mid.text, 160) || fallbackMid(city).text,
        caption: text(mid.caption, 80) || city.name,
      };
      // 与 normalize 同一口径：postcards 按 at 升序（坏档里的未来明信片不会打乱幂等）
      const postcards = [...life.postcards, postcard].sort((a, b) => a.at - b.at);
      if (postcards.length > SL_RULES.maxPostcards) postcards.splice(0, postcards.length - SL_RULES.maxPostcards);
      life = {
        ...life,
        trip: { ...trip, postcard },
        postcards,
        stats: { ...life.stats, postcards: life.stats.postcards + 1 },
      };
      changed = true;
      events.push('postcard');
    }
  }

  const result = { ok: true, secondLife: life, changed, events };
  if (inventoryPatch) result.inventory = inventoryPatch;
  return result;
}

/* 仅供 core 内部/测试使用的下划线工具（不改变状态）——注意：不导出任何「出发/选城」入口。 */
export { hashUnit as _hashUnit, unwrap as _unwrapState };
