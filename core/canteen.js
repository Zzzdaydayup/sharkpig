/**
 * 食堂数值（纯函数）
 *
 * 饱食/水分的时间衰减、能不能喂、喂一口涨多少。
 * 不读文件、不看真实时钟（`now` 由调用方传）、不碰宠物。
 *
 * 两条踩过的坑写在这里，别再散回 tick：
 *   · 离线/睡眠最多按 8 小时结算，否则一觉醒来直接见底；
 *   · 系统时间被回拨（变成负数）时不能永久冻结衰减，要把基准时间往前推。
 */

import { CATALOG, FEED_VALUE } from './economy.js';
import { cityById } from './cities.js';

/** 每掉 1 点要多少分钟 */
export const DECAY_MIN_PER_POINT = { satiety: 15, thirst: 15 };
/** 一次最多结算多久（分钟） */
export const MAX_DECAY_MINUTES = 8 * 60;
/** 低于这个间隔不动手（避免每秒写盘） */
export const DECAY_EPSILON_MIN = 0.05;
/** 好饱阈值：到这儿就拒食（`fullNow` 例外见 canFeed） */
export const FULL_GUARD = 95;

/**
 * 时间衰减。
 * @returns {{patch: {satiety?:number, thirst?:number, lastDecayAt:number}, minutes:number, decayed:boolean}}
 */
export function decayCanteen(canteen, { now, maxMinutes = MAX_DECAY_MINUTES } = {}) {
  const c = canteen || {};
  const t = Number(now);
  const last = Number(c.lastDecayAt) || t;
  const rawMin = (t - last) / 60_000;
  const minutes = Math.min(rawMin, maxMinutes);

  // 时间回拨 / 非有限值：只把基准推到现在，不衰减
  if (!Number.isFinite(minutes) || minutes < 0) {
    return { patch: { lastDecayAt: t }, minutes: 0, decayed: false };
  }
  if (minutes <= DECAY_EPSILON_MIN) {
    return { patch: { lastDecayAt: last }, minutes, decayed: false };
  }
  const satietyNow = Number(c.satiety) || 0;
  const thirstNow = Number(c.thirst) || 0;
  return {
    patch: {
      satiety: Math.max(0, satietyNow - minutes / DECAY_MIN_PER_POINT.satiety),
      thirst: Math.max(0, thirstNow - minutes / DECAY_MIN_PER_POINT.thirst),
      lastDecayAt: t,
    },
    minutes,
    decayed: true,
  };
}

/** 一口食物涨多少：零食主涨饱食、饮料主涨水分，另一边只涨一点 */
export function feedGain(item) {
  const v = FEED_VALUE[item?.rarity] ?? 22;
  return item?.kind === 'snack' ? { food: v, water: 3 } : { food: 2, water: v };
}

/**
 * 能不能喂。
 *
 * 用户决定（2026-11-28）：**取消 95 的「太饱/太渴就不许吃喝」限制**。
 * 吃到 100 还点，就继续喂：数值封顶在 100（applyFeed 里夹），溢出的部分只用来给
 * 前端显示"涨了多少"，不再变成"不能吃"的拒绝理由。
 * 保留这个函数是给"未来可能的新规则"留一个单一入口，目前它只做最基本的合法性检查。
 */
export function canFeed(canteen, item, _opts = {}) {
  if (!item) return { ok: false, reason: 'unknown-item' };
  return { ok: true, reason: 'ok' };
}

/**
 * 实际喂一口：返回新的数值与"真正涨了多少 / 溢出多少"（前端展示用，保留一位小数）。
 * 不扣库存——库存是另一层（core/stock.js）。
 */
export function applyFeed(canteen, item) {
  const c = canteen || {};
  const gain = feedGain(item);
  const beforeSat = Number(c.satiety) || 0;
  const beforeThi = Number(c.thirst) || 0;
  const satiety = Math.min(100, beforeSat + gain.food);
  const thirst = Math.min(100, beforeThi + gain.water);
  return {
    patch: { satiety, thirst },
    gain,
    applied: {
      food: Math.round((satiety - beforeSat) * 10) / 10,
      drink: Math.round((thirst - beforeThi) * 10) / 10,
      overflow: Math.round(Math.max(0, beforeSat + gain.food - 100) * 10) / 10,
    },
  };
}

/* ── Travel V5.2：寄便当（出门时一份 1..3 件；归来先保底 50 再加便当全额；无额外奖励）── */

/** 一份便当最多装几件（同 key 可多件，按库存计数）。 */
export const BENTO_MAX_ITEMS = 3;
/** 归来保底：不管有没有便当，satiety/thirst 至少回到 50（路上自己吃过了）。 */
export const BENTO_RETURN_FLOOR = 50;

const BENTO_KEYS = new Set(Object.keys(CATALOG));

function isPlainObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function round1(n) {
  return Math.round((Number(n) || 0) * 10) / 10;
}

function clamp100(n) {
  const v = Number(n);
  return Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : 0;
}

/**
 * 一份便当的合计 gain：`1..3` 件按 feedGain 全额相加（未封顶前）。
 * feedGain 的 `water` 在这里记作 `drink`（与 canteen.bento.gains / 回执的字段名一致）。
 * 未知 key / 非数组一律忽略（校验由 validateBento 负责）；返回 `{food, drink}` 两个非负数。
 * 兼容传单个 key 或 item 对象：都返回同形状的 `{food, drink}`。
 */
export function bentoGain(keys) {
  let list;
  if (Array.isArray(keys)) list = keys;
  else if (typeof keys === 'string') list = [keys];
  else if (isPlainObj(keys)) list = [keys];
  else list = [];
  let food = 0;
  let drink = 0;
  for (const item of list) {
    const def = typeof item === 'string'
      ? CATALOG[item]
      : (isPlainObj(item) && (item.kind === 'snack' || item.kind === 'drink') ? item : null);
    if (!def) continue;
    const g = feedGain(def);
    food += Number.isFinite(Number(g.food)) ? Number(g.food) : 0;
    drink += Number.isFinite(Number(g.water)) ? Number(g.water) : 0;
  }
  return { food, drink };
}

/**
 * 校验便当 keys 与库存（纯函数）：
 *   - keys 必须是数组、1..BENTO_MAX_ITEMS 件；每件必须是 CATALOG 里的字符串 key（同 key 可多件）；
 *     格式错/未知 key → `bad-bento`；
 *   - 按「同 key 出现次数」对库存计数，任何一项不够 → `out-of-stock`（不改任何东西）。
 * @returns {{ok:true, keys:string[], counts:Record<string,number>, gains:{food:number,drink:number}}|{ok:false, reason:'bad-bento'|'out-of-stock'}}
 */
export function validateBento(keys, inventory) {
  if (!Array.isArray(keys) || keys.length < 1 || keys.length > BENTO_MAX_ITEMS) return { ok: false, reason: 'bad-bento' };
  const counts = {};
  for (const key of keys) {
    if (typeof key !== 'string' || !BENTO_KEYS.has(key)) return { ok: false, reason: 'bad-bento' };
    counts[key] = (counts[key] || 0) + 1;
  }
  const inv = isPlainObj(inventory) ? inventory : {};
  for (const [key, need] of Object.entries(counts)) {
    const have = Math.max(0, Math.floor(Number(inv[key]) || 0));
    if (have < need) return { ok: false, reason: 'out-of-stock' };
  }
  return { ok: true, keys: [...keys], counts, gains: bentoGain(keys) };
}

/**
 * 装一份便当：校验 → 扣库存（同 key 多件按次数扣，扣到 0 删 key）→ 生成 canteen.bento。
 * 纯函数：不改入参 inventory / keys；返回全新的 inventory 与 bento。
 * 是否「已有一份在途（already-sent）」由调用方按当前 tripId 判断（见 host/route）。
 * @returns {{ok:true, bento:{tripId:string, keys:string[], sentAt:number, gains:{food:number,drink:number}}, inventory:object, gains:object}|{ok:false, reason:'bad-bento'|'out-of-stock'}}
 */
export function makeBento({ keys, inventory, tripId, sentAt = 0 } = {}) {
  const v = validateBento(keys, inventory);
  if (!v.ok) return v;
  const next = isPlainObj(inventory) ? { ...inventory } : {};
  for (const [key, need] of Object.entries(v.counts)) {
    const left = Math.floor(Number(next[key]) || 0) - need;
    if (left > 0) next[key] = left;
    else delete next[key];
  }
  const at = Number(sentAt);
  const bento = {
    tripId: String(tripId ?? ''),
    keys: v.keys,
    sentAt: Number.isFinite(at) && at > 0 ? Math.floor(at) : 0,
    gains: v.gains,
  };
  return { ok: true, bento, inventory: next, gains: v.gains };
}

/** 把一份便当的 gains 归一为非负数字；坏值/缺字段时按 keys 重算全额。 */
function normalBentoGains(bento) {
  const raw = isPlainObj(bento) && isPlainObj(bento.gains) ? bento.gains : null;
  const fallback = bentoGain(isPlainObj(bento) ? bento.keys : []);
  const food = raw && Number.isFinite(Number(raw.food)) && Number(raw.food) >= 0 ? Number(raw.food) : fallback.food;
  const drink = raw && Number.isFinite(Number(raw.drink)) && Number(raw.drink) >= 0 ? Number(raw.drink) : fallback.drink;
  return { food, drink };
}

/**
 * 归来结算（纯函数；host 在 away→home 那一拍调用）：
 *   - 无便当（或 canteen.bento 不是本次 tripId 的；陈旧便当视为没有）：
 *       satiety = max(satiety, 50)、thirst = max(thirst, 50)；lastDecayAt=now；bento=null；
 *       最近一次回来没有便当 → bentoReceipt=null（「最近一次回来」的口径）。
 *   - 有便当（bento.tripId 匹配；tripId 未传时接受任意对象 bento）：
 *       先保底 50，再加便当 gains 全额（food→satiety、drink→thirst），都封顶 100；
 *       写 bentoReceipt（tripId/keys/foodNames/sentAt/returnedAt/gains/applied/cityId/cityName/state:'returned'）；
 *       清 bento；lastDecayAt=now。
 *   - `applied`：`{food, drink, floorFood, floorDrink}` —— floorFood/floorDrink 是保底实际加的量，
 *     food/drink 是便当在保底之后**实际**加进数值的量（封顶后可能小于 gains）。
 *   - 不改入参；返回 `{canteen, receipt, applied, hadBento}`（canteen 是全新对象，保留其它字段）。
 *   - 不发邮票/饭票/食材/扭蛋币/图鉴/任务；不碰 secondLife（归来 +10 邮票是 secondLife 既有规则）。
 *
 * @param {object} canteen 当前 state.canteen
 * @param {{tripId?:string, returnInfo?:object|null, now?:number, trip?:object|null, ret?:object, returned?:object}} [opts]
 * @returns {{canteen:object, receipt:object|null, applied:object|null, hadBento:boolean}}
 */
export function settleBentoReturn(canteen, opts = {}) {
  const o = typeof opts === 'number' ? { now: opts } : (isPlainObj(opts) ? opts : {});
  const base = isPlainObj(canteen) ? canteen : {};
  const nowNum = Number.isFinite(Number(o.now)) ? Number(o.now) : 0;
  const ret = isPlainObj(o.returnInfo) ? o.returnInfo : (isPlainObj(o.ret) ? o.ret : (isPlainObj(o.returned) ? o.returned : (isPlainObj(o.return) ? o.return : null)));
  const trip = isPlainObj(o.trip) ? o.trip : null;
  const currentTripId = o.tripId !== undefined && o.tripId !== null ? String(o.tripId) : '';
  const bento = isPlainObj(base.bento) ? base.bento : null;
  const matches = !!bento && (currentTripId === '' || String(bento.tripId ?? '') === currentTripId);
  const beforeSat = clamp100(base.satiety);
  const beforeThi = clamp100(base.thirst);
  const floorSat = Math.max(beforeSat, BENTO_RETURN_FLOOR);
  const floorThi = Math.max(beforeThi, BENTO_RETURN_FLOOR);
  const floorFood = round1(floorSat - beforeSat);
  const floorDrink = round1(floorThi - beforeThi);

  if (!matches) {
    const canteenOut = {
      ...base,
      satiety: round1(floorSat),
      thirst: round1(floorThi),
      lastDecayAt: nowNum,
      bento: null,
      bentoReceipt: null,
    };
    return { canteen: canteenOut, receipt: null, applied: null, hadBento: false };
  }

  const gains = normalBentoGains(bento);
  const finalSat = Math.min(100, floorSat + gains.food);
  const finalThi = Math.min(100, floorThi + gains.drink);
  const applied = {
    food: round1(finalSat - floorSat),
    drink: round1(finalThi - floorThi),
    floorFood,
    floorDrink,
  };
  const keys = Array.isArray(bento.keys) ? bento.keys.filter((k) => typeof k === 'string') : [];
  const foodNames = keys.map((k) => (CATALOG[k] && CATALOG[k].name) || '').filter(Boolean);
  const cityId = String((ret && ret.cityId) || (trip && trip.cityId) || '');
  const cityName = String((ret && ret.cityName) || (trip && trip.cityName) || (cityId && cityById(cityId) ? cityById(cityId).name : '') || '');
  const sentAt = Number(bento.sentAt);
  const receipt = {
    tripId: String(bento.tripId ?? currentTripId),
    keys: [...keys],
    foodNames,
    sentAt: Number.isFinite(sentAt) ? sentAt : 0,
    returnedAt: nowNum,
    gains: { food: gains.food, drink: gains.drink },
    applied: { ...applied },
    cityId,
    cityName,
    state: 'returned',
  };
  const canteenOut = {
    ...base,
    satiety: round1(finalSat),
    thirst: round1(finalThi),
    lastDecayAt: nowNum,
    bento: null,
    bentoReceipt: receipt,
  };
  return { canteen: canteenOut, receipt, applied: { ...applied }, hadBento: true };
}
