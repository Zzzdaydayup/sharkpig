/**
 * core/second-life-gacha.js —— 旅行邮局：44 张旅行卡、保底与邮票（TRAVEL-V3.1 §4）
 *
 * 这是 V3 的**收藏层**：只影响邮册与邮票，不影响它去哪、带什么、什么时候回来，
 * 也不提供属性/战力/概率加成。没有充值、没有每日任务、没有限时绝版、没有排行榜。
 *
 * 纯函数：不读时钟（now 由调用方传入）、不写文件、不用全局随机（seed 由宿主生成后传入）；
 * 同一个 (gacha, count, now, seed) 永远得到同一个结果，方便测试重放与伪造时间。
 *
 * 卡池（44 张，固定 ID / 固定顺序；全部来自已有世界资料，不新增城市/人物/物件）：
 *   - SSR 12 · 远方卡：12 个深度城 → `city:<cityId>`，主视觉=城市底图；
 *   - SR  16 · 旅伴卡：16 个 SL_FRIENDS → `friend:<friendId>`，主视觉=朋友头像；
 *   - R   16 · 纪念卡：16 个 SL_OBJECTS → `object:<objectId>`，主视觉=物件图。
 *   所有 12 张远方卡始终在池中；「本期远方」只改变 SSR 内部的当期权重（50% 当期），
 *   不把其它 11 城踢出卡池。
 *
 * 抽卡规则（§4.3，硬保底只抬高下限，不改变基础概率）：
 *   - 基础概率：SSR 3% / SR 17% / R 80%；每抽先按基础概率掷一次稀有度。
 *   - SSR 大保底：SSR 出现时 50% 为当期（`featured`），否则「歪了」并置 `guaranteed=true`；
 *     `guaranteed=true` 时下一次 SSR 必为当期；只有抽到当期 SSR 才清除；跨周/跨期延续。
 *   - SR+ 10 抽硬保底：`srPity` 记「距上次 SR+ 的连续未出次数」（0..9）；当它为 9 时，
 *     这一抽必为 SR+——SSR 仍按 3% 判定（保底只把 R 升级成 SR，不把 SSR 率从 3% 抬高）；
 *     否则为 SR。抽到 SR 或 SSR 后清零。
 *   - SSR 60 抽硬保底：`ssrPity` 记「距上次 SSR 的连续未出次数」（0..59）；当它为 59 时，
 *     这一抽必为 SSR（优先于 SR+ 保底）。抽到 SSR 后清零。
 *   - 十连 = 连续执行 10 次单抽（计数/保底/保底之间完全连续）；十连因此必含 ≥1 张 SR+，
 *     且不会绕过或重置 SSR 保底。
 *   - 随机序列：第 k 抽（k = 抽之前的 `pulls`，即全局第 k+1 抽）只用
 *     `seed + ':pull:' + k + ...` 派生，所以「十连」与「用同一个 seed 连做 10 次单抽」逐张等价。
 *
 * 邮票（唯一货币；上限 9999）：
 *   - 起始/迁移：缺 `gacha` 对象时送 10 张（welcome）；已有 `gacha` 对象时不再送（显式 0 保留）。
 *   - 归来：每趟归来由 core/second-life.js 在结算里 +10（tripStamps；无领取动作）。
 *   - 消耗：单抽 1、十连 10；余额不足 → `no-stamps`，不扣不改。
 *   - 重复卡：R +1 / SR +3 / SSR +10（自动入账，不需要领取）；卡片保留 ×N 获得记录。
 *     邮票到上限后重复卡不再增加（`dupStamps` 记「实际入账」的邮票，gained 为实际入账之和）。
 *   - 没有每日重置：计数器、卡册、邮票全部持久累计（跨周/跨会话延续）。
 *
 * 对外（由 second-life-view.js 投影为 /state.secondLife.gacha）：
 *   stamps, pulls, srPity, ssrPity, guaranteed, featuredId, ownedCount, owned,
 *   featured, catalog(44), rules；不暴露任何内部计时或隐藏状态。
 *   注意：`srPity`/`ssrPity` 在状态里是「连续未出次数」（0..9 / 0..59）；UI 的
 *   「再抽 N 次必得」= 10 - srPity / 60 - ssrPity。
 */
import { cityById } from './cities.js';
import { SL_CITY_MOMENTS, SL_FRIENDS, SL_OBJECTS } from './second-life-content.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const FEATURED_PERIOD_MS = 7 * DAY_MS;
/** 邮票上限（§4.2）。 */
const MAX_STAMPS = 9999;
/** 卡片短句上限（按「字」算；超长时截断加省略号）。 */
const CARD_LINE_MAX = 36;
/** 卡面主视觉 / 素材 URL 前缀（与 core/second-life-view.js 一致）。 */
const ART_BASE = '/sharkpig-games/life/art/';
const PHOTO_BASE = '/sharkpig-games/travel/photo/';

/**
 * 12 个深度城（SSR 远方卡；顺序固定 = 7 天轮换顺序 = 本期远方的轮换顺序）。
 * 与 docs/TRAVEL-V3.1-SPEC.md §4.1 和 core/cities.js 的 DEEP_IDS 一致。
 */
export const SSR_CITY_IDS = Object.freeze([
  'chengdu', 'kyoto', 'lisbon', 'istanbul', 'capetown', 'marrakech',
  'mexicocity', 'newyork', 'lima', 'rio', 'melbourne', 'sydney',
]);

/** 16 位旅伴（SR；12 位本地朋友 + 4 位客人；顺序固定）。 */
export const SR_FRIEND_IDS = Object.freeze([
  'grandma', 'tea_owner', 'tram_cat', 'ferry_clerk', 'dock_fisher', 'spice_seller',
  'market_auntie', 'bookstore_owner', 'lima_fisher', 'beach_vendor', 'barista', 'ferry_captain',
  'station_cat', 'pigeon', 'little_dog', 'old_traveler',
]);

/** 16 件纪念物（R；顺序固定）。 */
export const R_OBJECT_IDS = Object.freeze([
  'ticket', 'key', 'pressed_leaf', 'shell', 'button', 'ribbon', 'postcard', 'bus_ticket',
  'receipt', 'paper_bag', 'chipped_cup', 'toy_cat', 'feather', 'coin', 'map_scrap', 'lunchbox',
]);

/**
 * 公开规则（视图 rules 的唯一定义处；也与抽卡逻辑共用同一组数字）：
 *   rates 用百分数（SSR 3 / SR 17 / R 80），dupStamps 是重复卡换的邮票数。
 */
export const GACHA_RULES = Object.freeze({
  rates: Object.freeze({ SSR: 3, SR: 17, R: 80 }),
  costs: Object.freeze({ single: 1, ten: 10 }),
  srPity: 10,
  ssrPity: 60,
  dupStamps: Object.freeze({ R: 1, SR: 3, SSR: 10 }),
  tripStamps: 10,
  welcomeStamps: 10,
  /** 上限（不投影进 rules；视图只需上面这些）。 */
  maxStamps: MAX_STAMPS,
  /** 本期远方的轮换周期：每 7 天一个桶（按 epoch 毫秒切桶，测试可伪造 now）。 */
  featuredPeriodMs: FEATURED_PERIOD_MS,
  featuredPeriodDays: 7,
});

/* ── 基础小工具（防御性；坏档不抛错）──────────────────────────────────────── */

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function own(obj, key) {
  return isObj(obj) && typeof key === 'string' && Object.prototype.hasOwnProperty.call(obj, key);
}

function clampInt(v, min, max, fallback) {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n)) return fallback === undefined ? min : fallback;
  return Math.max(min, Math.min(max, n));
}

/** 单行短文本：折叠空白、去首尾、按「字」截断。 */
function text(v, max) {
  if (typeof v !== 'string') return '';
  return Array.from(v.replace(/\s+/g, ' ').trim()).slice(0, Math.max(0, max)).join('');
}

/** URL 片段编码；坏档里的孤立代理项会让 encodeURIComponent 抛错，这里兜底。 */
function urlPart(v) {
  const s = typeof v === 'string' ? v : '';
  try {
    return encodeURIComponent(s);
  } catch {
    return s.replace(/[^A-Za-z0-9._-]/g, '_');
  }
}

function cityPhotoUrl(cityId) {
  return PHOTO_BASE + urlPart(cityId) + '.jpg';
}

/** 朋友/物件图：统一按 `/sharkpig-games/life/art/<friend|object>-<id>.jpg` 拼（只认安全文件名）。 */
function artUrl(def, kind, id) {
  const fallbackName = kind + '-' + id + '.jpg';
  let name = def && typeof def.image === 'string' ? def.image.trim() : '';
  if (/^https?:\/\//i.test(name) || name.startsWith('/sharkpig-games/')) return name;
  name = name.replace(/\\/g, '/').split('/').filter(Boolean).pop() || fallbackName;
  if (!/\.(?:jpe?g|png|webp)$/i.test(name)) name += '.jpg';
  return ART_BASE + urlPart(name);
}

/** 物件 note → 卡片短句：取第一句（到第一个句号），超长再截断加省略号。 */
function shortLineFromNote(note) {
  const full = text(note, 200);
  if (!full) return '一件小东西。';
  const m = /^([^。！？]*[。！？])/.exec(full);
  let line = m ? m[1] : full;
  const chars = Array.from(line);
  if (chars.length > CARD_LINE_MAX) line = chars.slice(0, CARD_LINE_MAX - 1).join('') + '…';
  return line || '一件小东西。';
}

/** 本地朋友（SL_FRIENDS 里没有 line）的卡片短句：只用已知的城名/名字，不编新事实。 */
function localFriendLine(friend) {
  const name = text(friend && friend.name, 20) || '朋友';
  const city = friend && friend.cityId ? cityById(friend.cityId) : null;
  if (city && city.name) return '去' + text(city.name, 20) + '的话，可以去找' + name + '。';
  return '路上认识的' + name + '。';
}

/* ── 44 张卡（模块加载时构建一次；冻结防改）────────────────────────────────── */

function buildCards() {
  const cards = [];

  // SSR · 远方卡：12 个深度城；line 取该城 stage 1 的 caption（内容库固定，不随 seed 变）。
  for (const cityId of SSR_CITY_IDS) {
    const city = cityById(cityId);
    if (!city) continue;
    const moment = isObj(SL_CITY_MOMENTS) && isObj(SL_CITY_MOMENTS[cityId]) ? SL_CITY_MOMENTS[cityId][1] : null;
    const caption = text(moment && moment.caption, CARD_LINE_MAX)
      || text(city.facts && city.facts[0], CARD_LINE_MAX)
      || text(city.name, CARD_LINE_MAX);
    cards.push(Object.freeze({
      id: 'city:' + cityId,
      kind: 'city',
      rarity: 'SSR',
      name: text(city.name, 40) || cityId,
      sub: text(city.country, 40),
      line: caption,
      image: cityPhotoUrl(cityId),
    }));
  }

  // SR · 旅伴卡：16 位朋友；line 优先取朋友自己的台词（4 位客人有），本地朋友用已知事实兜底。
  for (const friendId of SR_FRIEND_IDS) {
    const def = isObj(SL_FRIENDS) && own(SL_FRIENDS, friendId) && isObj(SL_FRIENDS[friendId]) ? SL_FRIENDS[friendId] : null;
    if (!def) continue;
    const ownLine = text(def.line, CARD_LINE_MAX);
    cards.push(Object.freeze({
      id: 'friend:' + friendId,
      kind: 'friend',
      rarity: 'SR',
      name: text(def.name, 30) || friendId,
      sub: text(def.role, 40) || '旅伴',
      line: ownLine || localFriendLine(def),
      image: artUrl(def, 'friend', friendId),
    }));
  }

  // R · 纪念卡：16 件小东西；line = 物件 note 截短为卡片长度；sub 统一「小东西」。
  for (const objectId of R_OBJECT_IDS) {
    const def = isObj(SL_OBJECTS) && own(SL_OBJECTS, objectId) && isObj(SL_OBJECTS[objectId]) ? SL_OBJECTS[objectId] : null;
    if (!def) continue;
    cards.push(Object.freeze({
      id: 'object:' + objectId,
      kind: 'object',
      rarity: 'R',
      name: text(def.name, 30) || objectId,
      sub: '小东西',
      line: shortLineFromNote(def.note),
      image: artUrl(def, 'object', objectId),
    }));
  }

  return cards;
}

/** 44 张卡的固定列表（SSR 12 → SR 16 → R 16）。视图 catalog 直接读它（只读）。 */
export const SL_CARDS = Object.freeze(buildCards());

/** cardId → 卡面；只认自有键（`__proto__` 之类挡掉）。 */
export const CARD_BY_ID = Object.freeze(Object.fromEntries(SL_CARDS.map((c) => [c.id, c])));

/** 按稀有度分组的固定卡 ID（抽卡选卡用；顺序固定，便于重放）。 */
const CARD_IDS_BY_RARITY = Object.freeze({
  SSR: Object.freeze(SL_CARDS.filter((c) => c.rarity === 'SSR').map((c) => c.id)),
  SR: Object.freeze(SL_CARDS.filter((c) => c.rarity === 'SR').map((c) => c.id)),
  R: Object.freeze(SL_CARDS.filter((c) => c.rarity === 'R').map((c) => c.id)),
});

/* ── 确定性哈希（与 core/travel-plan.js / core/second-life.js 同款 FNV-1a + fmix32）── */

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

/** 0..1 的确定性随机；同一个字符串永远同一个值。 */
function hashUnit(seed) {
  return mix32(hash32(String(seed))) / 0x100000000;
}

/** 抽卡阈值（从 GACHA_RULES.rates 派生，避免规则与算法两份数字漂移）。 */
const RATE_SSR = GACHA_RULES.rates.SSR / 100;
const RATE_SR_PLUS = (GACHA_RULES.rates.SSR + GACHA_RULES.rates.SR) / 100;
/** SSR 出现时命中的当期概率（50/50；guaranteed=true 时直接 100%）。 */
const FEATURED_CHANCE = 0.5;

/** 从固定池里按 seed 确定性地挑一个（与池顺序无关：哈希最小的胜出，平票按 id）。 */
function pickCard(pool, seed) {
  let best = null;
  for (const id of pool) {
    const score = hashUnit(String(seed) + ':' + id);
    if (!best || score < best.score || (score === best.score && id < best.id)) best = { id, score };
  }
  return best ? best.id : '';
}

/* ── 本期远方（每 7 天桶轮换 12 个深度城；投影与抽卡共用同一个函数）────────── */

/**
 * 当前「本期远方」的城 id：按 epoch 毫秒每 7 天切一个桶，12 城循环。
 * 同一函数被 `secondLifeView` 与 `drawGacha` 共用；坏 now（NaN/负数）当 0 处理。
 */
export function featuredCityId(now) {
  const n = Number(now);
  const ms = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  const bucket = Math.floor(ms / FEATURED_PERIOD_MS);
  const len = SSR_CITY_IDS.length;
  return SSR_CITY_IDS[((bucket % len) + len) % len];
}

/** 当前「本期远方」的卡 ID：`city:<cityId>`。 */
export function featuredCardId(now) {
  return 'city:' + featuredCityId(now);
}

/** 当前「本期远方」的卡面（只读）；轮换表异常时退回第一张 SSR。 */
export function featuredCard(now) {
  const id = featuredCardId(now);
  return CARD_BY_ID[id] || SL_CARDS[0];
}

/* ── 状态：默认 / 迁移 / 清洗 ─────────────────────────────────────────────── */

/**
 * 全新的邮局状态：赠送起始 10 张邮票（welcomeStamps）。
 * 只在「没有 gacha 对象」（新档 / 旧档第一次迁移 / 坏类型）时使用；
 * 已有 gacha 对象（哪怕 stamps:0）走 normalizeGacha，不会再送。
 */
export function emptyGacha() {
  return {
    stamps: GACHA_RULES.welcomeStamps,
    pulls: 0,
    srPity: 0,
    ssrPity: 0,
    guaranteed: false,
    cards: {},
  };
}

/**
 * 清洗 gacha 状态（坏档不抛错）：
 *   - 入参不是普通对象（undefined/null/数组/字符串/数字…）→ 视为「缺 gacha 对象」→ 起始 10 邮票；
 *   - 入参是普通对象 → 「已有 gacha 对象」→ 不送 welcome：
 *       · stamps：显式值保留并夹到 0..9999；缺失/坏值 → 0（不重复送；0 张也原样保留）；
 *       · pulls：>=0 整数（封顶 1e9）；srPity：0..9；ssrPity：0..59；guaranteed：只认 true；
 *       · cards：只保留 44 张合法卡 ID（自有键，挡 `__proto__`），次数取 1..9999 整数；
 *   - 结果永远是全新对象（无共享引用），version 不在这里改（secondLife 仍是 3）。
 */
export function normalizeGacha(raw) {
  if (!isObj(raw)) return emptyGacha();

  const cards = {};
  const rawCards = isObj(raw.cards) ? raw.cards : {};
  for (const [cardId, val] of Object.entries(rawCards)) {
    if (!own(CARD_BY_ID, cardId)) continue;
    const n = Math.floor(Number(val));
    if (!Number.isFinite(n) || n < 1) continue;
    cards[cardId] = Math.min(9999, n);
  }

  const stampsRaw = Number(raw.stamps);
  const stamps = Number.isFinite(stampsRaw) && stampsRaw > 0
    ? Math.min(MAX_STAMPS, Math.floor(stampsRaw))
    : 0;

  return {
    stamps,
    pulls: clampInt(raw.pulls, 0, 1e9, 0),
    srPity: clampInt(raw.srPity, 0, GACHA_RULES.srPity - 1, 0),
    ssrPity: clampInt(raw.ssrPity, 0, GACHA_RULES.ssrPity - 1, 0),
    guaranteed: raw.guaranteed === true,
    cards,
  };
}

/**
 * 给邮票加/减一笔（归来 +10 用；也供测试/工具用）。返回新 gacha（先 normalize），
 * 结果夹在 0..9999；其他字段（pulls/pity/cards/guaranteed）原样保留。
 */
export function addGachaStamps(gacha, delta) {
  const g = normalizeGacha(gacha);
  const d = Math.floor(Number(delta));
  if (!Number.isFinite(d) || d === 0) return g;
  return { ...g, stamps: Math.max(0, Math.min(MAX_STAMPS, g.stamps + d)) };
}

/* ── 抽卡：纯算法（十连 = 连续 10 次单抽）────────────────────────────────── */

/** seed 归一：只接受字符串/数字/布尔等标量，对象/空值走默认 key（不影响确定性）。 */
function seedKeyOf(seed) {
  if (typeof seed === 'string' && seed) return seed;
  if (typeof seed === 'number' && Number.isFinite(seed)) return String(seed);
  if (typeof seed === 'bigint' || typeof seed === 'boolean') return String(seed);
  // 没有 seed（或传了对象）时用固定 key：第 k 抽仍由 pulls 区分 → 仍然确定性、十连与单抽等价。
  return 'gacha-default';
}

/**
 * 抽卡纯函数：不改入参，返回新 gacha 与对外 pull 摘要。
 * @param {{gacha?:object, count?:number, now?:number, seed?:any}} [input]
 * @returns {{ok:true, gacha:object, pull:object}|{ok:false, reason:'bad-count'|'no-stamps'}}
 */
export function drawGacha({ gacha, count, now, seed } = {}) {
  const g0 = normalizeGacha(gacha);
  // 只收数字 1 或 10（'10' / true / 1.5 / 2 一律 bad-count；路由 body 来自 JSON，正常是 number）。
  const n = count;
  if (n !== 1 && n !== 10) return { ok: false, reason: 'bad-count' };
  const cost = n === 1 ? GACHA_RULES.costs.single : GACHA_RULES.costs.ten;
  if (g0.stamps < cost) return { ok: false, reason: 'no-stamps' };

  const seedKey = seedKeyOf(seed);
  const featuredId = featuredCardId(now);
  const featuredCity = featuredCityId(now);

  const cards = { ...g0.cards };
  let stamps = g0.stamps - cost;
  let pulls = g0.pulls;
  let srPity = g0.srPity;
  let ssrPity = g0.ssrPity;
  let guaranteed = g0.guaranteed;
  let gained = 0;
  const results = [];

  for (let i = 0; i < n; i++) {
    // 全局第 (pulls + 1) 抽：盐里只放全局索引，所以十连与「同 seed 连做 10 次单抽」逐张一致。
    const k = pulls;
    const salt = 'pull:' + k + ':';

    // 1) 稀有度：先按基础概率掷（SSR 3% / SR 17% / R 80%），再看硬保底把下限抬高
    const forceSSR = ssrPity >= GACHA_RULES.ssrPity - 1;      // 已连续 59 抽无 SSR → 第 60 抽必 SSR
    const forceSRPlus = srPity >= GACHA_RULES.srPity - 1;     // 已连续 9 抽无 SR+ → 第 10 抽必 SR+
    const r = hashUnit(seedKey + ':' + salt + 'r');
    let rarity;
    if (forceSSR) {
      rarity = 'SSR';
    } else if (forceSRPlus) {
      // SR+ 保底只把 R 升级成 SR；SSR 仍按基础 3% 判（保底不抬高 SSR 率）
      rarity = r < RATE_SSR ? 'SSR' : 'SR';
    } else {
      rarity = r < RATE_SSR ? 'SSR' : r < RATE_SR_PLUS ? 'SR' : 'R';
    }

    // 2) 选卡
    let cardId = '';
    let featured = false;
    if (rarity === 'SSR') {
      // 大保底：guaranteed=true 直接当期；否则 50% 当期 / 50% 其余 11 城（全池始终在池）
      const coin = hashUnit(seedKey + ':' + salt + 'featured');
      const takeFeatured = guaranteed || coin < FEATURED_CHANCE;
      if (takeFeatured) {
        cardId = featuredId;
        featured = true;
      } else {
        const others = CARD_IDS_BY_RARITY.SSR.filter((id) => id !== featuredId);
        cardId = pickCard(others, seedKey + ':' + salt + 'card');
      }
      guaranteed = !featured; // 当期 → 清大保底；歪了 → 下次 SSR 必当期
    } else {
      cardId = pickCard(rarity === 'SR' ? CARD_IDS_BY_RARITY.SR : CARD_IDS_BY_RARITY.R, seedKey + ':' + salt + 'card');
    }

    // 3) 计数：抽到对应稀有度清零；否则连续未出 +1（有硬保底，不会溢出上限）
    if (rarity === 'SSR') {
      ssrPity = 0;
      srPity = 0;
    } else if (rarity === 'SR') {
      ssrPity = Math.min(GACHA_RULES.ssrPity - 1, ssrPity + 1);
      srPity = 0;
    } else {
      ssrPity = Math.min(GACHA_RULES.ssrPity - 1, ssrPity + 1);
      srPity = Math.min(GACHA_RULES.srPity - 1, srPity + 1);
    }

    // 4) 入库 / 重复换邮票（上限 9999；dupStamps 记实际入账，gained 为其总和）
    const had = own(cards, cardId) ? cards[cardId] : 0;
    const isNew = had === 0;
    let dupStamps = 0;
    if (isNew) {
      cards[cardId] = 1;
    } else {
      cards[cardId] = Math.min(9999, had + 1);
      const want = GACHA_RULES.dupStamps[rarity] || 0;
      dupStamps = Math.max(0, Math.min(want, MAX_STAMPS - stamps));
      stamps += dupStamps;
      gained += dupStamps;
    }
    pulls += 1;
    results.push({ cardId, rarity, isNew, dupStamps, featured });
  }

  const gachaOut = { stamps, pulls, srPity, ssrPity, guaranteed, cards };
  const pull = {
    count: n,
    spent: cost,
    gained,
    stampsAfter: stamps,
    featuredId,
    results,
    // 以下三个是「抽完之后」的计数，供 UI 直接展示进度
    srPity,
    ssrPity,
    guaranteed,
  };
  return { ok: true, gacha: gachaOut, pull };
}
