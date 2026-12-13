/**
 * core/travel.js —— 旅行/明信片/城市页/属性的纯规则
 *
 * 不读时钟、不写文件、不调模型；时间由调用方传入毫秒。
 * 一次操作只产生一个补丁；路由负责落盘，客户端只读投影。
 */
import { CATALOG } from './economy.js';
import { ATTR_KEYS, normalizeAttrs, levelOf, travelTier, gainOnce } from './attributes.js';
import {
  cityById, cardsOwnedIn, cityPageDone, CITY_LIST, CARD_COUNT,
} from './cities.js';
import { choiceDef } from './travel-brief.js';
import { isSeasonOpen } from './season.js';
import { planRoute, simulateRoute, ROUTE_HOME } from './travel-route.js';
import { planTrip, tripDaysOf, tripMsOf, TRIP_RULES, rollFail, autoPickDestination } from './travel-plan.js';
import { WANDER, wanderDue, wanderNote, wanderCount7d } from './travel-wander.js';
import { advanceDays, applyDayChoice, dayIndexOf, dueAt } from './travel-days.js';

/** 旧版单一离屏时长（45 分钟）。只用于给没有 `planMs` 的老存档兜底，不再作为规则。 */
export const MIN_AWAY_MS = 45 * 60 * 1000;
/** 单趟上限：最远 4 天 + 深度城 1 天 = 5 天，留一天余量给时钟漂移。 */
export const MAX_AWAY_MS = 6 * 24 * 60 * 60 * 1000;
/** 槽位上限按旅行层级给（T1=3 / T2=4 / T3=4 / T4=5），这里取最大值。 */
export const MAX_SLOTS = 5;
export const SOUVENIR_NEEDS = Object.freeze([2, 3, 5]);

// 院子里的两口"自己的储备"：不出现在食堂图鉴/背包里，只作为出门的干粮。
export const GARDEN = Object.freeze({
  waterCap: 1,
  appleMax: 3,
  appleGrowMs: 3 * 60 * 60 * 1000,
});

export const GARDEN_ITEMS = Object.freeze({
  'garden.water': { name: '一瓶水', taste: 'cool', emoji: '💧' },
  'garden.apple': { name: '一个苹果', taste: 'sweet', emoji: '🍎' },
});

export const STYLE_LABEL = Object.freeze({
  rush: '赶路',
  wander: '闲逛',
  visit: '串门',
  fair: '赶集',
});

const TASTE = Object.freeze({
  'snack.hotpot': 'spicy',
  'snack.chicken': 'spicy',
  'snack.jianbing': 'savory',
  'snack.noodle': 'savory',
  'snack.chips': 'savory',
  'snack.rice': 'savory',
  'snack.corn': 'sweet',
  'drink.mangopomelo': 'sweet',
  'drink.chagee': 'sweet',
  'drink.luckin': 'sweet',
  'drink.water': 'cool',
  'drink.tea': 'bitter',
});

export function tasteOf(key) {
  if (GARDEN_ITEMS[key]) return GARDEN_ITEMS[key].taste;
  return TASTE[key] || 'bland';
}

/** 便当味道 → 风格；空便当走赶集。 */
export function styleFromSlots(slots) {
  const list = Array.isArray(slots) ? slots.filter((k) => typeof k === 'string' && (CATALOG[k] || GARDEN_ITEMS[k])) : [];
  if (!list.length) return 'fair';
  const counts = { rush: 0, wander: 0, visit: 0 };
  for (const key of list) {
    const t = tasteOf(key);
    if (t === 'spicy' || t === 'savory') counts.rush++;
    else if (t === 'sweet' || t === 'cool') counts.wander++;
    else counts.visit++;
  }
  const order = ['rush', 'wander', 'visit'];
  let best = order[0];
  for (const k of order) if (counts[k] > counts[best]) best = k;
  return best;
}

export function styleGain(style) {
  if (style === 'rush') return { key: 'vitality', n: 1 };
  if (style === 'visit') return { key: 'knowledge', n: 1 };
  return { key: 'insight', n: 1 };
}

/** 清点库存；重复 key 按份数算。 */
export function countSlots(inventory, slots) {
  const inv = inventory && typeof inventory === 'object' ? inventory : {};
  const need = {};
  for (const k of Array.isArray(slots) ? slots : []) {
    if (typeof k === 'string' && CATALOG[k]) need[k] = (need[k] || 0) + 1;
  }
  for (const [k, n] of Object.entries(need)) {
    if (Math.floor(Number(inv[k]) || 0) < n) return { ok: false, reason: 'no-stock', key: k };
  }
  return { ok: true, need };
}

export function normalizeSlots(raw) {
  const list = Array.isArray(raw) ? raw : [];
  const out = [];
  for (const k of list) {
    if (out.length >= MAX_SLOTS) break;
    if (typeof k === 'string' && (CATALOG[k] || GARDEN_ITEMS[k])) out.push(k);
  }
  return out;
}

function consume(inventory, need) {
  const out = { ...(inventory && typeof inventory === 'object' ? inventory : {}) };
  for (const [k, n] of Object.entries(need || {})) {
    out[k] = Math.max(0, (Number(out[k]) || 0) - n);
    if (!out[k]) delete out[k];
  }
  return out;
}


export function emptyGarden() {
  return { water: 0, waterAt: 0, apples: 0, appleAt: 0 };
}

/** 旧档/坏值一律消毒；appleAt 由宿主在加载时补一次"现在"。 */
export function normalizeGarden(raw) {
  const g = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const num = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Math.floor(Number(v)) : 0);
  return {
    water: Math.min(GARDEN.waterCap, num(g.water)),
    waterAt: num(g.waterAt),
    apples: Math.min(GARDEN.appleMax, num(g.apples)),
    appleAt: num(g.appleAt),
  };
}

/** 树上现在有几个熟苹果（按 appleAt 起算，每 appleGrowMs 结一个，封顶 appleMax）。 */
export function gardenRipe(garden, now) {
  const g = normalizeGarden(garden);
  if (!g.appleAt) return 0;
  const grown = Math.floor(Math.max(0, (Number(now) || 0) - g.appleAt) / GARDEN.appleGrowMs);
  return Math.max(0, Math.min(GARDEN.appleMax, grown));
}

/** 池塘打水：满了一瓶就打不了。 */
export function fillWater(state, { now } = {}) {
  const t = normalizeTravel(state && state.travel);
  const g = normalizeGarden(t.garden);
  if (g.water >= GARDEN.waterCap) return { ok: false, reason: 'full' };
  return { ok: true, garden: { ...g, water: GARDEN.waterCap, waterAt: Number(now) || 0 } };
}

/** 摘苹果：把熟的都摘进篮子（篮子同样封顶），再按余数重新计时。 */
export function pickApples(state, { now } = {}) {
  const t = normalizeTravel(state && state.travel);
  const g = normalizeGarden(t.garden);
  const nowMs = Number(now) || 0;
  const ripe = gardenRipe(g, nowMs);
  if (!ripe) return { ok: false, reason: 'not-ripe' };
  const elapsed = Math.max(0, nowMs - g.appleAt);
  const rest = elapsed % GARDEN.appleGrowMs;
  return {
    ok: true,
    ripe,
    garden: { ...g, apples: Math.min(GARDEN.appleMax, g.apples + ripe), appleAt: nowMs - rest },
  };
}

/** 出门时清点院子储备（与食堂库存分开算）。 */
export function countGarden(garden, slots) {
  const g = normalizeGarden(garden);
  let water = 0;
  let apple = 0;
  for (const k of Array.isArray(slots) ? slots : []) {
    if (k === 'garden.water') water++;
    else if (k === 'garden.apple') apple++;
  }
  if (water > g.water) return { ok: false, reason: 'no-water' };
  if (apple > g.apples) return { ok: false, reason: 'no-apple' };
  return { ok: true, water, apple };
}

function consumeGarden(garden, used) {
  const g = normalizeGarden(garden);
  return {
    ...g,
    water: Math.max(0, g.water - (used.water || 0)),
    apples: Math.max(0, g.apples - (used.apple || 0)),
  };
}

export function emptyTravel() {
  return {
    status: 'idle',
    dest: '',
    slots: [],
    garden: emptyGarden(),
    via: [],
    route: { nodeIds: [], names: [], legs: [], distance: 0 },
    stamina: 100,
    events: [],
    photos: [],
    weather: 'clear',
    totalMin: 0,
    journal: '',
    style: '',
    leftAt: 0,
    awayMs: 0,
    // 这一趟的"账"：走几天、要几份干粮、饿了多少、失败概率。
    // 出发时算一次写进存档，结算时照账走——行程中途改规则不会让在途的旅行变形。
    planMs: 0,
    planDays: 0,
    foodNeed: 0,
    hungry: 0,
    failChance: 0,
    // 归来休息到这里为止；期间不能出发（桌宠在家睡觉）。
    restUntil: 0,
    // 上一趟是不是半路折返（结算后仍然保留，结果面板据此写"为什么没走完"）。
    failed: false,
    // 失败自述是不是已经由模型写过（每趟只调一次模型）。
    journalSource: '',
    // 逐日推进（S2）：每天一段明信片 + 当天一次小选择。
    lastDay: 0,
    extraDays: 0,
    segments: [],
    pending: null,
    choiceLog: [],
    dropFood: 0,
    // 便条是不是模型写的（自发出行，每趟只调一次）。
    noteSource: '',
    // 旅途过半寄回的一张明信片（旧字段，保留兼容）。
    mid: null,
    // 自发出行（S4）用的活动时间戳：上次喂食 / 上次摸它。
    // 放在 travel 里是因为它随存档一起归一化，不会像临时字段那样丢掉。
    lastFedAt: 0,
    lastTouchAt: 0,
    origin: '',
    wanderReason: '',
    note: '',
    wanderLog: [],
    settledAt: 0,
    cardId: '',
    cardNew: false,
    dup: 0,
    readAt: 0,
    collectedAt: 0,
    lastCard: '',
    lastAt: 0,
    premise: '',
    choice: '',
    choiceLabel: '',
  };
}

const V2_EVENT_CODES = Object.freeze([
  'depart', 'leg', 'shortcut', 'encounter', 'rest', 'camp', 'photo', 'arrive',
]);
const V2_RARITY = Object.freeze(['normal', 'tools', 'unique']);
const V2_WEATHER = Object.freeze(['clear', 'rain', 'sunset', 'season']);

function shortText(value, max) {
  return typeof value === 'string' ? Array.from(value.replace(/\s+/g, ' ').trim()).slice(0, max).join('') : '';
}

function normalizeVia(raw, dest) {
  const out = [];
  for (const x of Array.isArray(raw) ? raw : []) {
    const id = typeof x === 'string' ? x.slice(0, 40) : '';
    if (!id || id === dest || !cityById(id) || out.includes(id)) continue;
    out.push(id);
    if (out.length >= 2) break;
  }
  return out;
}

function normalizeRoute(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const nodeIds = (Array.isArray(src.nodeIds) ? src.nodeIds : [])
    .filter((x) => typeof x === 'string' && x.length <= 80).slice(0, 12);
  const names = (Array.isArray(src.names) ? src.names : [])
    .map((x) => shortText(x, 20)).filter(Boolean).slice(0, 12);
  const legs = (Array.isArray(src.legs) ? src.legs : [])
    .filter((x) => x && typeof x === 'object')
    .slice(0, 11)
    .map((x) => ({
      from: shortText(x.from, 80),
      to: shortText(x.to, 80),
      way: shortText(x.way, 20) || 'none',
      cost: Math.max(0, Math.floor(Number(x.cost) || 0)),
    }));
  return {
    nodeIds,
    names,
    legs,
    distance: Math.max(0, Math.floor(Number(src.distance) || 0)),
  };
}

function normalizeEvent(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const code = V2_EVENT_CODES.includes(raw.code) ? raw.code : '';
  if (!code) return null;
  return {
    t: Math.max(0, Math.floor(Number(raw.t) || 0)),
    code,
    cityId: shortText(raw.cityId, 40),
    label: shortText(raw.label, 20) || code,
    detail: shortText(raw.detail, 80),
    val: Math.max(0, Math.floor(Number(raw.val) || 0)),
  };
}

function normalizePhoto(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = shortText(raw.id, 80);
  if (!id) return null;
  return {
    id,
    cityId: shortText(raw.cityId, 40),
    cardId: shortText(raw.cardId, 80),
    sceneKey: shortText(raw.sceneKey, 20) || 'street',
    rarity: V2_RARITY.includes(raw.rarity) ? raw.rarity : 'normal',
    title: shortText(raw.title, 60),
    line: shortText(raw.line, 120),
  };
}


/** 中途明信片：只保留能安全渲染的字段，文本限长。 */
function normalizeMid(raw) {
  const m = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : null;
  if (!m || !Number(m.at)) return null;
  const text = typeof m.text === 'string' ? Array.from(m.text.replace(/\s+/g, ' ').trim()).slice(0, 80).join('') : '';
  if (!text) return null;
  return {
    at: Math.floor(Number(m.at)) || 0,
    cityId: typeof m.cityId === 'string' ? m.cityId.slice(0, 40) : '',
    day: Math.max(1, Math.floor(Number(m.day) || 1)),
    scene: typeof m.scene === 'string' ? m.scene.slice(0, 12) : '',
    text,
    textSource: m.textSource === 'model' ? 'model' : 'template',
  };
}

export function normalizeTravel(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const t = emptyTravel();
  t.status = ['idle', 'away', 'home'].includes(src.status) ? src.status : 'idle';
  t.dest = typeof src.dest === 'string' ? src.dest.slice(0, 40) : '';
  t.slots = normalizeSlots(src.slots);
  t.garden = normalizeGarden(src.garden);
  t.via = normalizeVia(src.via, t.dest);
  t.route = normalizeRoute(src.route);
  t.events = (Array.isArray(src.events) ? src.events : []).map(normalizeEvent).filter(Boolean).slice(0, 24);
  t.photos = (Array.isArray(src.photos) ? src.photos : []).map(normalizePhoto).filter(Boolean).slice(0, 4);
  t.stamina = Math.max(0, Math.min(100, Math.floor(Number(src.stamina) || 0)));
  if (src.stamina === undefined || src.stamina === null) t.stamina = 100;
  t.weather = V2_WEATHER.includes(src.weather) ? src.weather : 'clear';
  t.totalMin = Math.max(0, Math.floor(Number(src.totalMin) || 0));
  t.journal = shortText(src.journal, 160);
  t.style = STYLE_LABEL[src.style] ? src.style : '';
  for (const k of ['leftAt', 'awayMs', 'settledAt', 'readAt', 'collectedAt', 'lastAt']) {
    const n = Math.floor(Number(src[k]));
    t[k] = Number.isFinite(n) && n > 0 ? n : 0;
  }
  for (const k of ['planMs', 'planDays', 'foodNeed', 'hungry', 'restUntil', 'lastFedAt', 'lastTouchAt']) {
    const n = Math.floor(Number(src[k]));
    t[k] = Number.isFinite(n) && n > 0 ? n : 0;
  }
  t.failChance = Math.max(0, Math.min(1, Number(src.failChance) || 0));
  t.failed = !!src.failed;
  t.lastDay = Math.max(0, Math.floor(Number(src.lastDay) || 0));
  t.extraDays = Math.max(-3, Math.min(3, Math.floor(Number(src.extraDays) || 0)));
  t.dropFood = Math.max(0, Math.floor(Number(src.dropFood) || 0));
  t.noteSource = src.noteSource === 'model' ? 'model' : '';
  t.segments = (Array.isArray(src.segments) ? src.segments : [])
    .map((s) => {
      const seg = s && typeof s === 'object' ? s : null;
      if (!seg || !Number(seg.day)) return null;
      const text = typeof seg.text === 'string' ? Array.from(seg.text.replace(/\s+/g, ' ').trim()).slice(0, 60).join('') : '';
      if (!text) return null;
      return { day: Math.floor(Number(seg.day)) || 1, at: Math.floor(Number(seg.at)) || 0, text, textSource: seg.textSource === 'model' ? 'model' : 'template' };
    })
    .filter(Boolean)
    .slice(-12);
  t.pending = (() => {
    const p = src.pending && typeof src.pending === 'object' ? src.pending : null;
    if (!p || !Number(p.day)) return null;
    return {
      day: Math.floor(Number(p.day)) || 1,
      at: Math.floor(Number(p.at)) || 0,
      expiresAt: Math.floor(Number(p.expiresAt)) || 0,
      options: (Array.isArray(p.options) ? p.options : ['stay', 'shortcut', 'feed']).filter((k) => k === 'stay' || k === 'shortcut' || k === 'feed'),
    };
  })();
  t.choiceLog = (Array.isArray(src.choiceLog) ? src.choiceLog : [])
    .map((c) => (c && typeof c === 'object' && typeof c.kind === 'string' && Number(c.day) > 0 ? { day: Math.floor(Number(c.day)), kind: c.kind.slice(0, 12), at: Math.floor(Number(c.at)) || 0 } : null))
    .filter(Boolean)
    .slice(-12);
  t.journalSource = src.journalSource === 'model' ? 'model' : '';
  t.mid = normalizeMid(src.mid);
  // 自发出行（S4）：来源 / 理由 / 便条 / 7 天记录
  t.origin = src.origin === 'self' ? 'self' : '';
  t.wanderReason = ['forage', 'tired', 'bored'].includes(src.wanderReason) ? src.wanderReason : '';
  t.note = typeof src.note === 'string' ? Array.from(src.note.replace(/\s+/g, ' ').trim()).slice(0, 60).join('') : '';
  t.wanderLog = (Array.isArray(src.wanderLog) ? src.wanderLog : [])
    .map((n) => Math.floor(Number(n)))
    .filter((n) => Number.isFinite(n) && n > 0)
    .slice(-6);
  t.cardId = typeof src.cardId === 'string' ? src.cardId.slice(0, 60) : '';
  t.cardNew = !!src.cardNew;
  t.dup = Math.max(0, Math.floor(Number(src.dup) || 0));
  t.lastCard = typeof src.lastCard === 'string' ? src.lastCard.slice(0, 60) : '';
  t.premise = typeof src.premise === 'string' ? Array.from(src.premise.replace(/\s+/g, ' ').trim()).slice(0, 60).join('') : '';
  t.choice = src.choice === 'follow' || src.choice === 'detour' ? src.choice : '';
  t.choiceLabel = typeof src.choiceLabel === 'string' ? Array.from(src.choiceLabel.trim()).slice(0, 20).join('') : '';
  if (t.choice && !t.choiceLabel) t.choiceLabel = (choiceDef(t.choice) || {}).label || '';
  if (t.status === 'away' && (!t.dest || !cityById(t.dest))) {
    return emptyTravel();
  }
  // 失败归来是"home 但没有卡"，这不是坏档：退回 idle 但**保留休息窗口**，
  // 否则那趟白跑的 24 小时休息会被抹掉，玩家立刻又能出发。
  if (t.status === 'home' && (!t.cardId || !t.dest || !cityById(t.dest))) {
    // 失败/自发归来没有卡，但不是坏档：把"它自己的生活"那套记账一并带过去，
    // 否则 wanderLog / settledAt / lastFedAt / lastTouchAt 会被清空，
    // "7 天最多 2 次""24h 静默""48h 没喂过"三个规则同时失效。
    return {
      ...emptyTravel(),
      lastCard: t.lastCard,
      lastAt: t.lastAt,
      restUntil: t.restUntil,
      dest: t.dest,
      failed: !!t.failed,
      journal: t.journal,
      journalSource: t.journalSource,
      hungry: t.hungry,
      wanderLog: t.wanderLog,
      settledAt: t.settledAt,
      origin: t.origin,
      note: t.note,
      wanderReason: t.wanderReason,
      lastFedAt: t.lastFedAt,
      lastTouchAt: t.lastTouchAt,
    };
  }
  return t;
}

export function emptyPostcards() {
  return { owned: {}, dup: 0, stamps: 0, memories: [], photos: [] };
}

export function emptyDestinations() {
  return { seen: {}, pages: {} };
}

export function emptySouvenirs() {
  return { owned: {} };
}

/**
 * 这趟要离开多久。新存档都有 `planMs`；老存档（这轮之前出发的）没有，按旧版 45 分钟兜底，
 * 保证升级时在路上的那一趟能正常结算，不会突然要多等两天。
 */
export function planMsOf(travel) {
  const t = travel && typeof travel === 'object' ? travel : {};
  const ms = Math.floor(Number(t.planMs));
  return Number.isFinite(ms) && ms > 0 ? Math.min(MAX_AWAY_MS, ms) : MIN_AWAY_MS;
}

export function due(travel, now) {
  const t = normalizeTravel(travel);
  if (t.status !== 'away') return false;
  // 多日旅程按"总天数"算到点；老存档没有 planDays，仍按 45 分钟兜底。
  if (t.planDays > 0) return Number(now) >= dueAt(t);
  return Number(now) - t.leftAt >= planMsOf(t);
}

/** 结算/展示都用这个：真实归期（多日旅程会随"多留/抄近道"变化）。 */
export function dueMsOf(travel, now) {
  const t = normalizeTravel(travel);
  if (t.status !== 'away') return 0;
  return Math.max(0, (t.planDays > 0 ? dueAt(t) : t.leftAt + planMsOf(t)) - Number(now));
}

export function awayMs(travel, now) {
  const t = normalizeTravel(travel);
  if (t.status !== 'away') return 0;
  return Math.max(0, Math.min(MAX_AWAY_MS, Number(now) - t.leftAt));
}

export function remainMs(travel, now) {
  const t = normalizeTravel(travel);
  if (t.status !== 'away') return 0;
  return Math.max(0, planMsOf(t) - (Number(now) - t.leftAt));
}

/** 归来休息还剩多久（0 表示可以再出发）。 */
export const MAX_REST_MS = 48 * 60 * 60 * 1000;

export function restRemainMs(travel, now) {
  const t = normalizeTravel(travel);
  const until = Number(t.restUntil) || 0;
  if (!until) return 0;
  // 脏档 / 系统时钟前跳可能把 restUntil 写到很远的未来，不能因此把出发锁死几个月。
  return Math.max(0, Math.min(MAX_REST_MS, until - Number(now)));
}

export function unlockedCity(city, attrs, stamps) {
  if (!city) return false;
  return city.tier <= travelTier(attrs, stamps);
}

/**
 * 装饭出门。
 * @returns {{ok:true, inventory:object, travel:object}|{ok:false, reason:string, key?:string}}
 */
export function packTrip(state, { dest, slots, now, premise, choice, via } = {}) {
  const s = state && typeof state === 'object' ? state : {};
  const t = normalizeTravel(s.travel);
  if (t.status === 'away') return { ok: false, reason: 'already-away' };
  // 休息优先于"卡未收"：它还在睡觉，先如实说在休息。
  const restAt = Number(now) || Date.now();
  const restLeft = Math.min(MAX_REST_MS, (Number(t.restUntil) || 0) - restAt);
  if (restLeft > 0) return { ok: false, reason: 'resting', remainMs: restLeft };
  if (t.status === 'home') return { ok: false, reason: 'card-pending' };
  const city = cityById(dest);
  if (!city) return { ok: false, reason: 'bad-dest' };
  const attrs = normalizeAttrs(s.attrs);
  const stamps = uniqueStamps(s.destinations);
  if (!unlockedCity(city, attrs, stamps)) return { ok: false, reason: 'locked' };
  const picked = normalizeSlots(slots);
  const check = countSlots(s.inventory, picked);
  if (!check.ok) return { ok: false, reason: check.reason, key: check.key };
  const gardenCheck = countGarden(t.garden, picked);
  if (!gardenCheck.ok) return { ok: false, reason: gardenCheck.reason };
  const viaIds = normalizeVia(via, city.id);
  for (const id of viaIds) {
    const c = cityById(id);
    if (!c || !c.deep || !unlockedCity(c, attrs, stamps)) return { ok: false, reason: 'bad-via' };
  }
  const plan = planRoute({ dest: city.id, via: viaIds });
  if (!plan || plan.ok === false) return { ok: false, reason: (plan && plan.reason) || 'bad-route' };
  // 难度账：走几天、要几份干粮、带不够就有饿肚子失败的风险。
  // 这里不做"干粮不够就拒绝"——玩家可以硬闯，代价在结算时兑现。
  const at = Number(now) || Date.now();
  const diff = planTrip({ city, slots: picked, tier: travelTier(attrs, stamps) });
  if (!diff.ok) return { ok: false, reason: diff.reason || 'bad-plan' };
  if (diff.overflow > 0) return { ok: false, reason: 'too-many-slots', overflow: diff.overflow };
  const choiceOk = choiceDef(choice);
  const next = {
    ...t,
    garden: consumeGarden(t.garden, gardenCheck),
    status: 'away',
    dest: city.id,
    slots: picked,
    via: viaIds,
    route: plan.route,
    stamina: 100,
    events: [],
    photos: [],
    weather: 'clear',
    totalMin: 0,
    journal: '',
    style: styleFromSlots(picked),
    leftAt: at,
    awayMs: 0,
    planMs: diff.ms,
    planDays: diff.days,
    foodNeed: diff.foodNeed,
    hungry: diff.hungry,
    failChance: diff.failChance,
    settledAt: 0,
    cardId: '',
    cardNew: false,
    dup: 0,
    readAt: 0,
    collectedAt: 0,
    premise: typeof premise === 'string' ? Array.from(premise.replace(/\s+/g, ' ').trim()).slice(0, 60).join('') : '',
    choice: choiceOk ? choiceOk.id : '',
    choiceLabel: choiceOk ? choiceOk.label : '',
  };
  return { ok: true, inventory: consume(s.inventory, check.need), travel: next };
}

/**
 * 记一次"用户在照顾它"：喂食或摸它。
 * 自发出行的三条触发线全靠这两个时间戳，所以任何喂食/点击路径都必须经过这里，
 * 否则会出现"明明刚喂过，它还是说饿了 48 小时"。
 */
export function markActivity(travel, { now, kind } = {}) {
  const t = normalizeTravel(travel);
  const at = Number(now) || Date.now();
  if (kind === 'feed') return { ...t, lastFedAt: at };
  if (kind === 'touch') return { ...t, lastTouchAt: at };
  return t;
}

/**
 * 它自己出门（S4）。判定与文案在 core/travel-wander.js，这里只把它变成一趟真的旅行：
 * 不带干粮、不掷失败、走 1 天，origin: 'self' 让结算走「没有卡」的分支。
 * @returns {{ok:true, travel:object}|{ok:false, reason:string}}
 */
export function startWander(state, { now, seed, focusMs } = {}) {
  const s = state && typeof state === 'object' ? state : {};
  const t = normalizeTravel(s.travel);
  const at = Number(now) || Date.now();
  const due = wanderDue({ travel: t, canteen: s.canteen, focusMs: Number(focusMs) || 0, now: at, seed: seed || String(at) });
  if (!due.ok) return due;
  const attrs = normalizeAttrs(s.attrs);
  const tier = travelTier(attrs, uniqueStamps(s.destinations));
  const seen = s.destinations && s.destinations.seen && typeof s.destinations.seen === 'object' ? s.destinations.seen : {};
  const cityId = autoPickDestination({ cities: CITY_LIST, tier, seen, seed: String(seed || at) });
  if (!cityId) return { ok: false, reason: 'no-city' };
  const city = cityById(cityId);
  if (!city) return { ok: false, reason: 'no-city' };
  const log = (Array.isArray(t.wanderLog) ? t.wanderLog : []).filter((ts) => Number(ts) > 0).slice(-6);
  return {
    ok: true,
    reason: due.reason,
    travel: {
      ...t,
      status: 'away',
      origin: 'self',
      wanderReason: due.reason,
      note: wanderNote(due.reason, city, at),
      dest: city.id,
      slots: [],
      via: [],
      route: { nodeIds: [ROUTE_HOME, city.id], names: ['家', city.name], legs: 1, distance: 0 },
      stamina: 100,
      events: [],
      photos: [],
      weather: 'clear',
      totalMin: 0,
      journal: '',
      style: 'wander',
      leftAt: at,
      awayMs: 0,
      planMs: WANDER.durationMs,
      planDays: 1,
      foodNeed: 0,
      hungry: 0,
      failChance: 0,
      restUntil: 0,
      settledAt: 0,
      cardId: '',
      cardNew: false,
      dup: 0,
      readAt: 0,
      collectedAt: 0,
      premise: '',
      choice: '',
      choiceLabel: '',
      wanderLog: [...log, at],
    },
  };
}

export function uniqueStamps(destinations) {
  const seen = destinations && destinations.seen && typeof destinations.seen === 'object' ? destinations.seen : {};
  return Object.keys(seen).filter((id) => cityById(id)).length;
}

function hash32(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/**
 * 半路折返时的"为什么没走完"。
 * 现在用确定性模板（同一趟永远同一句），S5 会换成模型生成 + 这里兜底。
 */
const FAIL_LINES = Object.freeze([
  '半路上干粮就见了底，它在路边坐了很久，最后还是往回走了。',
  '走到一半开始下雨，兜里没有能填肚子的东西，它掉头回来了。',
  '它在车站把最后一块饼分给了等车的野猫，自己饿着走回来的。',
  '路比想象中远，它数着剩下的干粮，走了一天就打道回府了。',
]);

function failLine(hungry, city) {
  const salt = (city && city.id ? city.id : '') + ':' + (Number(hungry) || 0);
  return FAIL_LINES[hash32(salt) % FAIL_LINES.length];
}

export function availableCards(city, now) {
  if (!city) return [];
  const open = isSeasonOpen(city, now);
  return city.cards.filter((c) => !c.season || open);
}

function pickCard(city, owned, seed, now) {
  const o = owned && typeof owned === 'object' ? owned : {};
  const avail = availableCards(city, now);
  const poolAll = avail.length ? avail : city.cards;
  const fresh = poolAll.filter((k) => !o[k.id]);
  const pool = fresh.length ? fresh : poolAll;
  return pool[hash32(seed) % pool.length];
}

/**
 * 结算：只产出一个补丁，调用方在 await 之前落盘。
 * @returns {{ok:true, travel:object, attrs:object, postcards:object, destinations:object, souvenirs:object, gains:object, card:object}|{ok:false, reason:string}}
 */
export function settleTrip(state, { now } = {}) {
  const s = state && typeof state === 'object' ? state : {};
  const t = normalizeTravel(s.travel);
  if (t.status !== 'away') return { ok: false, reason: 'not-away' };
  if (!Number.isFinite(Number(now)) || Number(now) <= 0) return { ok: false, reason: 'bad-now' };
  const elapsed = Number(now) - t.leftAt;
  if (t.planDays > 0 ? Number(now) < dueAt(t) : elapsed < planMsOf(t)) return { ok: false, reason: 'too-early' };
  const city = cityById(t.dest);
  if (!city) return { ok: false, reason: 'bad-dest' };
  const away = Math.min(MAX_AWAY_MS, elapsed);
  const at = Number(now) || Date.now();
  // 饿肚子硬闯的后果：按出发时算好的概率掷一次。失败 = 半路折返，
  // 这趟什么也不带回来（没有卡、没有章、没有属性），只留一段"为什么没走完"。
  // 掷骰用确定性哈希（城市+出发时刻），同一趟不会因为重开面板而改变结果。
  if (rollFail(city.id + ':' + t.leftAt + ':' + t.style, Number(t.failChance) || 0)) {
    const nextFail = {
      ...t,
      failed: true,
      status: 'home',
      awayMs: away,
      settledAt: at,
      cardId: '',
      cardNew: false,
      photos: [],
      events: [],
      journal: failLine(t.hungry, city),
      restUntil: at + TRIP_RULES.restMs,
    };
    return {
      ok: true,
      failed: true,
      travel: nextFail,
      attrs: normalizeAttrs(s.attrs),
      postcards: s.postcards && typeof s.postcards === 'object' ? s.postcards : emptyPostcards(),
      destinations: s.destinations && typeof s.destinations === 'object' ? s.destinations : emptyDestinations(),
      souvenirs: s.souvenirs && typeof s.souvenirs === 'object' ? s.souvenirs : emptySouvenirs(),
      gains: {},
      card: null,
      memory: null,
    };
  }
  // 自发出行：没有卡、没有失败、只带回照片（或觅食带回来的吃的），但要盖章（用户要求算集城）。
  if (t.origin === 'self') {
    const destinations = {
      ...(s.destinations && typeof s.destinations === 'object' ? s.destinations : emptyDestinations()),
      seen: { ...(s.destinations && s.destinations.seen && typeof s.destinations.seen === 'object' ? s.destinations.seen : {}) },
      pages: { ...(s.destinations && s.destinations.pages && typeof s.destinations.pages === 'object' ? s.destinations.pages : {}) },
    };
    const firstVisit = !destinations.seen[city.id];
    if (firstVisit) destinations.seen[city.id] = at;
    const attrs = normalizeAttrs(s.attrs);
    const gains = {};
    if (firstVisit) {
      const r = gainOnce(attrs, 'insight', 3, 'dest:' + city.id);
      attrs.insight = r.attrs.insight;
      attrs.claimed = r.attrs.claimed;
      if (r.gained) gains.insight = r.gained;
    }
    const why = t.wanderReason === 'tired' ? 2 : t.wanderReason === 'bored' ? 1 : 0;
    const selfPhotos = [];
    for (let i = 0; i < why; i++) {
      selfPhotos.push({ id: 'ph-' + t.leftAt + '-s' + i, at, cityId: city.id, cardId: '', sceneKey: 'photo', rarity: 'normal', title: city.name, line: '' });
    }
    let inventory = null;
    if (t.wanderReason === 'forage') {
      const foods = Object.keys(CATALOG).filter((k) => CATALOG[k] && CATALOG[k].kind === 'snack');
      const pickKey = foods[hash32(city.id + ':' + t.leftAt) % Math.max(1, foods.length)] || '';
      if (pickKey) inventory = { [pickKey]: 1 };
    }
    const postcards = {
      ...(s.postcards && typeof s.postcards === 'object' ? s.postcards : emptyPostcards()),
      photos: [...(Array.isArray(s.postcards && s.postcards.photos) ? s.postcards.photos : []), ...selfPhotos].slice(-200),
    };
    const next = {
      ...t,
      status: 'home',
      origin: '',
      awayMs: away,
      settledAt: at,
      cardId: '',
      cardNew: false,
      photos: selfPhotos,
      events: [],
      journal: t.note || '它自己出去转了一圈。',
      restUntil: at + 6 * 60 * 60 * 1000,
    };
    return { ok: true, self: true, travel: next, attrs, postcards, destinations, souvenirs: s.souvenirs && typeof s.souvenirs === 'object' ? s.souvenirs : emptySouvenirs(), gains, card: null, memory: null, inventory };
  }

  const owned = s.postcards && s.postcards.owned && typeof s.postcards.owned === 'object' ? s.postcards.owned : {};
  const card = pickCard(city, owned, city.id + ':' + t.leftAt + ':' + t.style, at);
  const cd = choiceDef(t.choice);
  const isNew = !owned[card.id];
  const nextOwned = { ...owned };
  if (isNew) nextOwned[card.id] = { at, readAt: 0, collectedAt: 0 };
  const seed = city.id + ':' + t.leftAt + ':' + t.style + ':' + t.choice + ':' + (t.via || []).join(',');
  let sim = null;
  try {
    sim = simulateRoute({
      dest: city.id, via: t.via, style: t.style, choice: t.choice,
      slots: t.slots, attrs: s.attrs, now: at, seed,
    });
  } catch { /* 路线引擎异常时不能把一趟旅行卡死 */ }
  if (!sim || sim.ok === false) {
    sim = {
      route: t.route, stamina: t.stamina, photos: [], weather: 'clear', totalMin: 0,
      events: [
        { t: 0, code: 'depart', cityId: city.id, label: '出发', detail: '从家门口出发。', val: 0 },
        { t: 45, code: 'arrive', cityId: city.id, label: '到达', detail: '在' + city.name + '落脚。', val: 0 },
      ],
      journal: '从家门口出发，在' + city.name + '落脚。',
    };
  }
  const photos = (Array.isArray(sim.photos) ? sim.photos : []).slice(0, 4).map((p, i) => ({
    ...p,
    id: 'ph-' + t.leftAt + '-' + i,
    at,
    cityId: p.cityId || city.id,
    cardId: card.id,
  }));
  const rarityRank = { normal: 1, tools: 2, unique: 3 };
  let topPhoto = '';
  for (const p of photos) if ((rarityRank[p.rarity] || 0) > (rarityRank[topPhoto] || 0)) topPhoto = p.rarity;
  const prevMemories = Array.isArray(s.postcards && s.postcards.memories) ? s.postcards.memories : [];
  const memory = {
    at,
    cityId: city.id,
    cardId: card.id,
    premise: t.premise || '',
    choice: cd ? cd.id : '',
    choiceLabel: cd ? cd.label : '',
    line: (t.premise ? t.premise + ' · ' : '') + (cd ? cd.label : city.name),
    routeNames: (sim.route && sim.route.names) || [],
    photoCount: photos.length,
    photoRarity: topPhoto,
    journal: sim.journal || '',
  };
  const memories = [...prevMemories, memory].slice(-100);
  const prevPhotos = Array.isArray(s.postcards && s.postcards.photos) ? s.postcards.photos : [];
  const postcards = {
    ...(s.postcards && typeof s.postcards === 'object' ? s.postcards : emptyPostcards()),
    owned: nextOwned,
    dup: Math.max(0, Math.floor(Number(s.postcards && s.postcards.dup) || 0)) + (isNew ? 0 : 1),
    stamps: 0,
    memories,
    photos: [...prevPhotos, ...photos].slice(-200),
  };

  const destinations = {
    ...(s.destinations && typeof s.destinations === 'object' ? s.destinations : emptyDestinations()),
    seen: { ...(s.destinations && s.destinations.seen && typeof s.destinations.seen === 'object' ? s.destinations.seen : {}) },
    pages: { ...(s.destinations && s.destinations.pages && typeof s.destinations.pages === 'object' ? s.destinations.pages : {}) },
  };
  const firstVisit = !destinations.seen[city.id];
  if (firstVisit) destinations.seen[city.id] = at;
  postcards.stamps = uniqueStamps(destinations);

  const attrs = normalizeAttrs(s.attrs);
  const gains = {};
  const add = (key, n, id) => {
    const r = gainOnce(attrs, key, n, id);
    attrs[key] = r.attrs[key];
    attrs.claimed = r.attrs.claimed;
    if (r.gained) gains[ATTR_KEYS.includes(key) ? key : 'insight'] = (gains[key] || 0) + r.gained;
    return r.gained;
  };

  // 新城市 +3；新卡 +1；城市页满 +2；纪念品 +1。
  if (firstVisit) add('insight', 3, 'dest:' + city.id);
  if (isNew) add('insight', 1, 'card:' + card.id);
  const ownedInCity = cardsOwnedIn(city.id, nextOwned);
  if (cityPageDone(city.id, nextOwned)) {
    if (!destinations.pages[city.id]) {
      destinations.pages[city.id] = at;
      add('insight', 2, 'page:' + city.id);
    }
  }

  const souvenirs = {
    ...(s.souvenirs && typeof s.souvenirs === 'object' ? s.souvenirs : emptySouvenirs()),
    owned: { ...(s.souvenirs && s.souvenirs.owned && typeof s.souvenirs.owned === 'object' ? s.souvenirs.owned : {}) },
  };
  if (city.deep) {
    for (let i = 0; i < city.souvenirs.length; i++) {
      const sv = city.souvenirs[i];
      if (!sv || !(ownedInCity >= SOUVENIR_NEEDS[i]) || souvenirs.owned[sv.id]) continue;
      souvenirs.owned[sv.id] = at;
      add('insight', 1, 'souvenir:' + sv.id);
    }
  }
  // 旅行风格：前端 styleGain() 一直在承诺"赶路 +体力 / 串门 +知识"，但结算从没兑现过。
  // 这是纯旅行玩家唯一能涨体力的途径（否则永远卡在 T1）。
  const styleBonus = styleGain(t.style);
  if (styleBonus && styleBonus.key) add(styleBonus.key, styleBonus.n || 1, 'style:' + t.leftAt);
  // 导演选项：用户选择本身给 1 点属性；同一趟只加一次（来源用 leftAt）。
  if (cd) add(cd.attr, 1, 'choice:' + t.leftAt);
  // 路线事件只做少量“这一趟发生过”的加成，避免把四属性刷成数值表。
  const codes = new Set((Array.isArray(sim.events) ? sim.events : []).map((e) => e.code));
  if (codes.has('encounter')) add('knowledge', 1, 'enc:' + t.leftAt);
  if (codes.has('rest') || codes.has('camp')) add('vitality', 1, 'rest:' + t.leftAt);
  if (codes.has('shortcut')) add('craft', 1, 'shortcut:' + t.leftAt);
  if (topPhoto === 'unique') add('insight', 1, 'photo:' + t.leftAt);

  // 饿着回来但成功：照片少两张、见识 -1。硬闯不是零成本，但也不至于白跑。
  const hungry = Math.max(0, Math.floor(Number(t.hungry) || 0));
  if (hungry > 0 && photos.length) photos.splice(Math.max(0, photos.length - 2), 2);
  if (hungry > 0) attrs.insight = Math.max(0, attrs.insight - 1);

  const next = {
    ...t,
    failed: false,
    status: 'home',
    awayMs: away,
    settledAt: at,
    restUntil: at + TRIP_RULES.restMs,
    pending: null,
    cardId: card.id,
    cardNew: isNew,
    dup: isNew ? 0 : postcards.dup,
    readAt: 0,
    collectedAt: 0,
    route: sim.route || t.route,
    stamina: Math.max(0, Math.min(100, Math.floor(Number(sim.stamina) || 0))),
    events: Array.isArray(sim.events) ? sim.events.slice(0, 24) : [],
    photos,
    weather: V2_WEATHER.includes(sim.weather) ? sim.weather : 'clear',
    totalMin: Math.max(0, Math.floor(Number(sim.totalMin) || 0)),
    journal: shortText(sim.journal, 160),
  };
  return { ok: true, travel: next, attrs, postcards, destinations, souvenirs, gains, card, memory };
}

/** 玩家确认"这趟没走完"之后清掉失败标记（休息窗口不动）。 */
export function ackFail(travel) {
  const t = normalizeTravel(travel);
  if (!t.failed) return t;
  return { ...t, failed: false, journal: '', journalSource: '' };
}

export function readCard(state, { now } = {}) {
  const s = state && typeof state === 'object' ? state : {};
  const t = normalizeTravel(s.travel);
  if (t.status !== 'home' || !t.cardId) return { ok: false, reason: 'no-card' };
  if (t.readAt) return { ok: false, reason: 'already-read' };
  const at = Number(now) || Date.now();
  const owned = s.postcards && s.postcards.owned ? s.postcards.owned : {};
  const cardOwned = owned[t.cardId] || { at, readAt: 0, collectedAt: 0 };
  // 重复卡已经读过：不再加知识，但允许把这一趟收尾（否则会卡在 home）。
  if (cardOwned.readAt) {
    const travel = t.collectedAt ? { ...emptyTravel(), lastCard: t.cardId, lastAt: at, restUntil: t.restUntil } : { ...t, readAt: at };
    return { ok: true, travel, postcards: s.postcards || emptyPostcards(), gained: 0 };
  }
  const attrs = normalizeAttrs(s.attrs);
  const r = gainOnce(attrs, 'knowledge', 1, 'read:' + t.cardId);
  const postcards = {
    ...(s.postcards && typeof s.postcards === 'object' ? s.postcards : emptyPostcards()),
    owned: { ...owned, [t.cardId]: { ...cardOwned, readAt: cardOwned.readAt || at } },
  };
  const travel = t.collectedAt
    ? { ...emptyTravel(), lastCard: t.cardId, lastAt: at, restUntil: t.restUntil }
    : { ...t, readAt: at };
  return { ok: true, travel, attrs: r.attrs, postcards, gained: r.gained };
}

export function collectCard(state, { now } = {}) {
  const s = state && typeof state === 'object' ? state : {};
  const t = normalizeTravel(s.travel);
  if (t.status !== 'home' || !t.cardId) return { ok: false, reason: 'no-card' };
  if (t.collectedAt) return { ok: false, reason: 'already-collected' };
  const at = Number(now) || Date.now();
  const owned = s.postcards && s.postcards.owned ? s.postcards.owned : {};
  const cardOwned = owned[t.cardId] || { at, readAt: 0, collectedAt: 0 };
  const postcards = {
    ...(s.postcards && typeof s.postcards === 'object' ? s.postcards : emptyPostcards()),
    owned: { ...owned, [t.cardId]: { ...cardOwned, collectedAt: cardOwned.collectedAt || at } },
  };
  const done = { ...t, collectedAt: at };
  // 只有“读过 + 收进护照”都完成，才算这一趟结束；重复卡已经读过，也直接收尾。
  const finished = !!(done.readAt || cardOwned.readAt);
  const travel = finished
    ? { ...emptyTravel(), lastCard: t.cardId, lastAt: at, restUntil: t.restUntil }
    : done;
  return { ok: true, travel, postcards };
}

export function currentCity(state) {
  const t = normalizeTravel(state && state.travel);
  return t.dest ? cityById(t.dest) : null;
}

export function availableCities(state) {
  const s = state && typeof state === 'object' ? state : {};
  const attrs = normalizeAttrs(s.attrs);
  const stamps = uniqueStamps(s.destinations);
  return CITY_LIST.filter((c) => unlockedCity(c, attrs, stamps));
}

export function cityProgress(state, cityId) {
  const s = state && typeof state === 'object' ? state : {};
  const owned = s.postcards && s.postcards.owned ? s.postcards.owned : {};
  const c = cityById(cityId);
  if (!c) return { cards: 0, total: 0, souvenirs: 0, totalSouvenirs: 0 };
  return {
    cards: cardsOwnedIn(cityId, owned),
    total: c.cards.length,
    souvenirs: c.souvenirs.filter((x) => s.souvenirs && s.souvenirs.owned && s.souvenirs.owned[x.id]).length,
    totalSouvenirs: c.souvenirs.length,
  };
}

export { CARD_COUNT, levelOf };
