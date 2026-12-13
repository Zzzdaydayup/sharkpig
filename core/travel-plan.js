/**
 * core/travel-plan.js —— 一次旅行的"账"：天数、干粮、槽位、饿肚子失败率、自动挑城
 *
 * 为什么单独一个模块：
 *   `core/travel.js` 已经六百多行，状态机（idle/away/home）、补丁、卡与纪念品都在里面。
 *   而"这趟走几天、要几份饭、能带几槽、饿肚子有多危险"是最常被调、最该被单独算账的一组数：
 *   把它们收到这里，就能用 `node --test` 毫秒级验证，不必先搭宿主、也不必把状态机推一遍。
 *
 * 与 `core/travel.js` 的分工：
 *   - 本模块只"算"，不产生副作用：不读时钟、不读文件、不改传入对象、不用全局随机；
 *     时间与随机都来自调用方给的 tier/seed，所以同一个入参永远得到同一份账。
 *   - `travel.js` 负责状态与落盘：什么时候出发（packTrip）、什么时候结算（settleTrip）、
 *     扣哪份库存、往哪个补丁里写。方向是它 import 本模块，所以本模块反过来不 import 它，
 *     也不 import `travel-route.js`——避免循环依赖，并保证这里可以独立进测试。
 *   - `travel-route.js` 管"怎么走"（路线、事件、体力、照片），本模块管"这一趟值多少"（时长/补给/风险）。
 *
 * 数值联动：`TRIP_RULES` 与 `design/sim-travel.mjs` 是同一套账
 *   （那边的 TRIP_DAYS / FOOD_NEED / SLOT_CAP / failChance / REST_H）。
 *   改这里任何一个数字都要同步改那页，再跑一次 `node design/sim-travel.mjs` 看节奏；
 *   否则设计侧算出来的"集齐 100 城要多少天"会和线上手感对不上。
 */

/** 一天的毫秒数。行程与休息都按整"天"记：玩家心里的单位是天，不是分钟。 */
const DAY_MS = 24 * 60 * 60 * 1000;

/** 层级只有 1..4；所有入口先夹到这个区间，脏数据才不会把表查成 undefined。 */
const MIN_TIER = 1;
const MAX_TIER = 4;

export const TRIP_RULES = Object.freeze({
  /**
   * 越远越久，但最多 4 天：一次出门的"缺席"必须能在几天内收尾。
   * 再长就会让玩家一周只推得动一座城，集齐 100 城变成纯挂机。
   */
  daysByTier: Object.freeze({ 1: 1, 2: 2, 3: 3, 4: 4 }),
  /**
   * 干粮需求涨得比天数慢（T3 仍是 2 份）：跨洲那一天有一半时间在车上，
   * 吃的顿数不按天线性涨，否则高 tier 会变成"背一箱饭出门"的负重游戏。
   */
  foodByTier: Object.freeze({ 1: 1, 2: 2, 3: 2, 4: 3 }),
  /**
   * 槽位总比干粮宽 2 格：永远留出"带特产/带工具"的空位。
   * 若槽位只够装饭，"带什么"就不存在选择了，出门前的取舍才是这套玩法的核心。
   */
  slotsByTier: Object.freeze({ 1: 3, 2: 4, 3: 4, 4: 5 }),
  /** 深度城市多一天：它多出来的不是难度，是内容（6 张卡 + 3 件纪念品），一天走不完。 */
  deepExtraDays: 1,
  /** 多带一份干粮：多待的一天要在外面吃，得让它自己背。 */
  deepExtraFood: 1,
  /**
   * 归来休息固定 24 小时，不随行程长短浮动。
   * 固定值换来"第二天再来"的可预期节奏；按比例浮动会让"什么时候能再出门"
   * 变成一道心算题，而玩家要的是节奏感，不是算术。
   */
  restMs: 24 * 60 * 60 * 1000,
  /** 失败率上限 0.75：硬闯永远留约 1/4 的活路，饿肚子是代价，不是死刑。 */
  maxFailChance: 0.75,
  /** 每缺一份干粮 +15%：缺 5 份就顶到上限，让"少带一份"变成可感知的风险。 */
  failPerHungry: 0.15,
  /**
   * 每高一级 +5%：远处换乘多、语言不通、天气跨度大，不确定性确实更大；
   * 但只给 5%，避免 tier 本身变成惩罚——难度应该来自"没带够饭"，而不是"去得远"。
   */
  failPerTier: 0.05,
});

/** 把任意输入夹成 1..4 的整数层级；非数字（undefined/NaN/''）一律当 1，旧档里这种空值最常见。 */
function clampTier(raw) {
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n)) return MIN_TIER;
  return Math.max(MIN_TIER, Math.min(MAX_TIER, n));
}

/** 深度城市判定：只有显式 truthy 才算，字符串 'false' 之类不猜。 */
function isDeep(city) {
  return !!(city && city.deep);
}

/**
 * 难度 = 城市的 tier（1..4）。
 * 缺失/脏值兜底 1：宁可把脏档当成最近的城，也不要让它算出一个表里没有的层级。
 */
export function difficultyOf(city) {
  if (!city || typeof city !== 'object') return MIN_TIER;
  return clampTier(city.tier);
}

/** 这一趟要出门几天。 */
export function tripDaysOf(city) {
  const n = difficultyOf(city);
  return TRIP_RULES.daysByTier[n] + (isDeep(city) ? TRIP_RULES.deepExtraDays : 0);
}

/** 这一趟的毫秒时长；调用方拿它和 leftAt 相加，本模块不碰时间。 */
export function tripMsOf(city) {
  return tripDaysOf(city) * DAY_MS;
}

/** 这一趟需要几份干粮才算吃饱。 */
export function foodNeedOf(city) {
  const n = difficultyOf(city);
  return TRIP_RULES.foodByTier[n] + (isDeep(city) ? TRIP_RULES.deepExtraFood : 0);
}

/** 该层级最多能带几槽东西（便当/特产/工具共用这些槽）。 */
export function slotCapOf(tier) {
  return TRIP_RULES.slotsByTier[clampTier(tier)];
}

/**
 * 饿着肚子出门的失败概率。
 * 不饿（hungry<=0）永远 0：带了够吃的饭就不该赌运气。
 * 结果保留 4 位小数，避免 0.30000000000000004 这种浮点尾巴漏到存档与界面上。
 */
export function failChanceOf({ hungry, tier } = {}) {
  const h = Number(hungry);
  if (!(h > 0)) return 0; // 顺带挡掉 NaN 与负数
  const raw = TRIP_RULES.failPerHungry * h + TRIP_RULES.failPerTier * (clampTier(tier) - 1);
  const capped = Math.min(TRIP_RULES.maxFailChance, raw);
  return Math.round(capped * 1e4) / 1e4;
}

/**
 * 算一趟旅行的账，不改变任何状态。
 * @returns {{ok:true, cityId:string, tier:number, difficulty:number, slots:number,
 *   slotCap:number, overflow:number, foodNeed:number, foodGiven:number, hungry:number,
 *   days:number, ms:number, failChance:number}|{ok:false, reason:string}}
 */
export function planTrip({ city, slots, tier } = {}) {
  const dest = city && typeof city === 'object' ? city : null;
  if (!dest || !dest.id) return { ok: false, reason: 'bad-city' };
  const effTier = clampTier(tier);
  const cap = slotCapOf(effTier);
  // 非数组一律当"没带"：调用方传 null/字符串是常态，不必让它抛错。
  const carried = Array.isArray(slots) ? slots.length : 0;
  const slotsGiven = Math.min(carried, cap);
  const foodNeed = foodNeedOf(dest);
  const hungry = Math.max(0, foodNeed - slotsGiven);
  const days = tripDaysOf(dest);
  return {
    ok: true,
    cityId: dest.id,
    tier: effTier,
    difficulty: difficultyOf(dest),
    slots: slotsGiven,
    slotCap: cap,
    // 带超了既不报错也不隐瞒：把差额写进 overflow，是提示"少带点"还是照收，由调用方决定。
    overflow: Math.max(0, carried - cap),
    foodNeed,
    foodGiven: slotsGiven,
    hungry,
    days,
    ms: days * DAY_MS,
    failChance: failChanceOf({ hungry, tier: effTier }),
  };
}

/* ── 确定性随机 ──────────────────────────────────────────────────────────── */

/**
 * FNV-1a 32 位字符串哈希（与 core/travel-route.js 同款）。
 * 不用全局随机是为了可重放：同一个 seed 永远同一次判定，测试、离线模拟、
 * 客户端预演才能和宿主里发生的那一次对上。注意它高位有偏，所以概率映射一律走 hashUnit()。
 */
function fnv1a(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/**
 * 32 位收尾扩散（murmur3 的 fmix32）。
 *
 * 为什么不能直接拿 fnv1a 的值当概率：FNV-1a 是"低位进、高位出"，字符串前几个字节一样，
 * 高位就几乎不动。实测单字符 seed 'a'..'z' 全部落在 0.89~0.99——若直接 hash/2^32 与 chance 比较，
 * 短 seed 会系统性倒向同一侧（chance=0.5 时全判"不失败"），概率就成了摆设。
 * 加一步雪崩，改一个字符就换一半结论，采样才真的贴合 chance。
 */
function mix32(h) {
  let x = h >>> 0;
  x ^= x >>> 16;
  x = Math.imul(x, 0x85ebca6b) >>> 0;
  x ^= x >>> 13;
  x = Math.imul(x, 0xc2b2ae35) >>> 0;
  x ^= x >>> 16;
  return x >>> 0;
}

/** 把哈希映射到 [0,1)：除以 2^32，与概率直接可比。 */
function hashUnit(str) {
  return mix32(fnv1a(str)) / 0x100000000;
}

/** 这一趟会不会失败。chance 是概率，seed 决定"这一次"落在哪。 */
export function rollFail(seed, chance) {
  const p = Number(chance);
  if (!(p > 0)) return false; // 0、负数、NaN 都不失败
  if (p >= 1) return true;
  return hashUnit(String(seed)) < p;
}

/** seen 可以是 Set、数组或普通对象（destinations.seen 就是对象）；只问"有没有"，不问值。 */
function seenHas(seen, id) {
  if (!seen || typeof seen !== 'object') return false;
  if (typeof seen.has === 'function') return !!seen.has(id);
  if (Array.isArray(seen)) return seen.includes(id);
  return Object.prototype.hasOwnProperty.call(seen, id);
}

/**
 * 自动散策：从能去且没去过的城里挑一座。
 *
 * 为什么不挑"最该去的那座"（最高 tier / 最近未访问）：自发出行是猪自己的决定，
 * 系统替它按最优解挑城，玩家的路线就等于被安排好了。用 seed 决定，既保留意外感，
 * 又保证同一存档重放时挑的是同一座城（可测试、可复现）。
 */
export function autoPickDestination({ cities, tier, seen, seed } = {}) {
  if (!Array.isArray(cities)) return null;
  const effTier = clampTier(tier);
  const prefix = String(seed) + ':';
  let best = null;
  for (const city of cities) {
    if (!city || typeof city !== 'object' || !city.id) continue;
    if (difficultyOf(city) > effTier) continue;
    if (seenHas(seen, city.id)) continue;
    const score = hashUnit(prefix + city.id);
    // 平票按 id 字典序：哈希碰撞时结果也不能取决于 cities 的排列顺序。
    if (!best || score < best.score || (score === best.score && String(city.id) < String(best.id))) {
      best = { score, id: city.id, cityId: city.id };
    }
  }
  return best ? best.cityId : null;
}
