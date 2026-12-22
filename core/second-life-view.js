/**
 * core/second-life-view.js —— 「它不在家的时候」只读投影（TRAVEL-V3-SPEC §5）
 *
 * 只读：不写状态、不读时钟（now 由调用方传入）、不碰 IO。
 * 快照（/state.secondLife）只读这里；UI 不允许自己拿内部字段。
 *
 * 硬要求（§5，测试逐条守着）：
 *   - 没有 dest / remainingMs / dueAt / failChance / foodNeed / stamina / attrs / progress 分母；
 *   - status==='away' 时 awayInfo 只含 { startedAt, day, postcard }，不带目的地；
 *     只有 postcard 已经寄到时，awayInfo.postcard 才带 cityId / cityName / image；
 *   - 不给归期、不给倒计时、不给剩余时间：day 只是「第几天」（1 起，封顶 4）；
 *   - 没有「领取」门槛：latestReturn / returns / keepsakes / visited / friends 在归来那一刻已写好，
 *     seen 只是「有没有打开看过」；
 *   - 坏档不抛错：先过 normalizeSecondLife 再投影；
 *   - 不修改入参；返回全新对象（normalize 已深拷贝，视图不把 state 的引用直接交出去）。
 *
 * 投影字段（与 §5 一一对应）：
 *   exists, version, status, away, awaySince, day, offerings, basket, basketFull, notice,
 *   awayInfo, latestReturn, returns, unseenReturns, keepsakes, shelf, friends, visited,
 *   habits, promises, meta
 *   + Travel V3.1（§4.5）/ V3.2（§2）：gacha（旅行邮局：邮票/保底/邮册/132 张卡面/规则）
 *   + Travel V5 / V7（§3.4）：capsules（扭蛋：64 只小生灵的邮票/保底/卡面/规则/启程/本周小报）、clovers（0..3 株）
 *
 * gacha 投影（§4.5；只读、可公开）：
 *   { stamps, pulls, srPity, ssrPity, guaranteed, featuredId, ownedCount, owned,
 *     featured, catalog(132), rules }
 *   - `catalog` 固定 132 张（V3.2），顺序 SSR 12 → SR 38 → R 82：
 *       · SSR 12 = 12 个深度城（城市卡）；
 *       · SR 38 = 标准城 tier 1–2（22 张城市卡）+ 16 位旅伴（朋友卡）；
 *       · R 82 = 标准城 tier 3–4（66 张城市卡）+ 16 件纪念（物件卡）。
 *     卡面 { id, kind, rarity, name, sub, line, image }：kind ∈ 'city'|'friend'|'object'（卡种），
 *     rarity ∈ 'SSR'|'SR'|'R'（稀有度，单独一维；城市卡可以是 SR/R，SR/R 不全是旅伴/纪念）；
 *     image 是完整 URL（城市卡 /travel/photo/<id>.jpg，朋友/物件 /life/art/...）。
 *   - `rules.beginnerSSR` = 10：启程保底（账号累计前 10 抽内必出至少 1 张 SSR；
 *     抽卡在 pulls=9 且 ssrPity>=9 时强制 SSR；前 9 抽已出 SSR / pulls>=10 不触发）。
 *   - `featured` 是当期远方卡（与 `featuredId` 同 id），由 `featuredCardId(now)` 按 7 天桶轮换，
 *     与抽卡算法共用同一个函数；所有 12 张远方卡始终在 catalog 里。
 *   - `owned` 只含已拥有的合法卡（count>=1），`ownedCount` = 已拥有不同卡数。
 *   - `srPity`/`ssrPity` 是「连续未出次数」（0..9 / 0..59）：UI 的「再抽 N 次必得」= 10-srPity / 60-ssrPity；
 *     `guaranteed:true` 表示下张 SSR 必为当期（公开保底，可显示）。
 *   - 不投影任何内部计时、随机种子、未公开的下一张结果；/life/tick 仍只回 status/away/day。
 *   - 旅行/篮子/归来等投影字段不因 gacha 改变（抽卡只是收藏层）。
 *
 * V5 新投影（TRAVEL-V5 §3.4）：
 *   - `capsules`：`{ stamps, pulls, srPity, ssrPity, guaranteed, beginnerSSR, featuredId, ownedCount, owned,
 *     featured, catalog(64), rules, weekly }`
 *       · `stamps` 只是 `gacha.stamps` 的镜像（两者恒等；唯一权威仍是 gacha.stamps）；
 *       · `catalog` 固定 64 张：SSR 16 小生灵 → SR 24 小物 → R 24 小贴纸；卡面为
 *         `{ id, name, rarity, quip, image, lore, note }`（`id` 为纯 charm id，无前缀；`quip` = 怪癖短句；
 *         `image` = /life/art/charm-<id>.png；`lore` = 一段小传；`note` = 邮差便笺，仅 SSR 非空）；
 *       · `featuredId` = 本期 UP 的 charm id（16 只 SSR 按 7 天桶轮换）；`featured` = 对应卡面；
 *       · `pulls` 是扭蛋累计抽数（不是旧 gacha.pulls）；`beginnerSSR`=10 同时在顶层与 `rules.beginnerSSR`；
 *       · `rules`：rates/costs/srPity/ssrPity/beginnerSSR/dupStamps/tripStamps/welcomeStamps/cloverStamps/cloverMax；
 *       · `weekly` = 「邮局上新 / 本周小报」只读内容：`{ issueNo, headline, deck, ps, sign, featured, arrivals }`；
 *         `featured` 是本期 UP 的完整卡面（含 lore/note），`arrivals` 是 3 位本周新到（非当期 SSR + SR + R），
 *         随 7 天桶在纯函数 weeklyCharmIssue(now) 里轮换（文案静态，无网络/无随机/无时钟读取）；
 *       · 不投影 `welcome`（持久化标记，仅状态层）；不投影任何种子/下一张。
 *   - `clovers`：0..3 的整数（三叶草株数）；不投影每日/冷却/倒计时。
 *   - 旧 `gacha` 投影（132 张旧卡）原样保留；`capsules` 与 `gacha` 共享同一罐邮票（stamps 恒等）。
 *
 * 约定/取舍（实现可更丰富，但不违约；这里写明以免 UI/路由猜）：
 *   - 所有 URL 以 /sharkpig-games 开头：
 *       · 食物图：/sharkpig-games/pic/<catalogKey>.png；另带 emoji 作无图回退；
 *       · 旧物图：/sharkpig-games/life/art/object-<objectId>.jpg；
 *       · 朋友图：/sharkpig-games/life/art/friend-<friendId>.jpg；
 *       · 城市照片：/sharkpig-games/travel/photo/<cityId>.jpg（Return.photo.src / postcard.image）；
 *       · 三张场景图（scene-home/away/return）由 UI 直接拼，不走这个投影。
 *   - keepsakes[].fromCity / Return.keepsake.fromCity 是**城市显示名**（如「成都」），
 *     方便 UI 直接写「从成都带回来的」；内部另有 fromCityId 不投影。
 *   - offerings 只列「真的可以放到门口」的东西：库存 >= 1 的食物（或已在篮子里的那份）
 *     + 已拥有的旧物；inBasket 表示当前在门口。篮子 key 不重复，所以 inBasket 是精确布尔。
 *   - 篮子最多 2 件；basketFull 以实际投影出的篮子件数判断。
 *   - notice 只在 10 分钟窗口内投影（与 tick 清理同一 TTL）；它只是「它注意到了」的短反馈。
 *   - returns：最近 20 条（按时间倒序）；unseenReturns 统计状态里全部未看过的归来。
 *   - friends：按初次相遇时刻升序（同刻按 id）；visited：按最近到访倒序（同刻按 id）；
 *     keepsakes / shelf：按首次获得升序（同刻按 id）；promises：按许下顺序（旧→新）。
 *   - meta.trips = 已出发的次数（stats.trips，含在途那一趟）；meta.firstTime 只在还没出发过时
 *     给 true（缺省不出现）。
 */
import { CATALOG } from './economy.js';
import { cityById, CITY_LIST } from './cities.js';
import { cityPoint } from './city-geo.js';
import {
  normalizeSecondLife, SL_TIMING, SL_RULES, _unwrapState,
} from './second-life.js';
import { SL_CARDS, GACHA_RULES, featuredCardId } from './second-life-gacha.js';
import {
  SL_CHARMS, CAPSULE_RULES, featuredCharmId, BOND_NAMES, bondsOf,
} from './second-life-capsules.js';
import { charmLoreOf, weeklyCharmIssue } from './second-life-charm-lore.js';
import { SHOP_ITEMS } from './second-life-v6.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const FOOD_PIC_BASE = '/sharkpig-games/pic/';

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function own(obj, key) {
  return isObj(obj) && typeof key === 'string' && Object.prototype.hasOwnProperty.call(obj, key);
}

function urlPart(v) {
  const s = typeof v === 'string' ? v : '';
  try {
    return encodeURIComponent(s);
  } catch {
    return s.replace(/[^A-Za-z0-9._-]/g, '_');
  }
}

function cityOf(id) {
  if (typeof id !== 'string' || !id) return null;
  const c = cityById(id);
  return isObj(c) && typeof c.id === 'string' && c.id === id ? c : null;
}

function catOf(key) {
  if (typeof key !== 'string' || !key) return null;
  return Object.prototype.hasOwnProperty.call(CATALOG, key) && isObj(CATALOG[key]) ? CATALOG[key] : null;
}

/** 门口 key 解析（与 second-life.js 同一约定）；视图只认合法 key，坏条目直接不投影。 */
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
    if (!id) return null;
    return { kind: 'keepsake', id, key: 'keepsake:' + id };
  }
  return null;
}

function foodPicUrl(key) {
  return FOOD_PIC_BASE + urlPart(key) + '.png';
}

/** 在途第几天：1 起、封顶 maxDays；没有归期，也不显示「还有多久」。 */
function dayOfTrip(trip, nowMs) {
  const base = nowMs > 0 ? nowMs : trip.startedAt;
  const elapsed = Math.max(0, base - trip.startedAt);
  return Math.max(1, Math.min(SL_RULES.maxDays, Math.floor(elapsed / DAY_MS) + 1));
}

/** 把一条归一化后的 Return 原样投影（归一化已经只保留 §5 字段、且不引用 state）。 */
function projectReturn(ret) {
  if (!isObj(ret)) return null;
  return {
    id: ret.id,
    at: ret.at,
    cityId: ret.cityId,
    cityName: ret.cityName,
    stage: ret.stage,
    seen: ret.seen,
    title: ret.title,
    lines: [...ret.lines],
    note: ret.note,
    noteSource: ret.noteSource,
    photo: { ...ret.photo },
    friend: ret.friend ? { ...ret.friend } : null,
    guest: ret.guest ? { ...ret.guest } : null,
    keepsake: ret.keepsake ? { ...ret.keepsake } : null,
    change: ret.change ? { ...ret.change } : null,
    promise: ret.promise ? { ...ret.promise } : null,
    voicePending: !!ret.voicePending,
  };
}

/**
 * 对外只读投影（/state.secondLife）。
 * @param {object} state 整份存档（读 state.secondLife / state.inventory），或直接传 secondLife
 * @param {number} [now] 调用方传入的当前时刻（毫秒）；只用于算 day / notice 是否还在时效内
 * @returns {object} §5 形状；坏档也返回安全默认（exists:true）
 */
export function secondLifeView(state, now = 0) {
  const { lifeRaw, inv } = _unwrapState(state);
  const life = normalizeSecondLife(lifeRaw);
  const inventory = isObj(inv) ? inv : {};
  const at = Number(now);
  const nowMs = Number.isFinite(at) && at > 0 ? Math.floor(at) : 0;

  const away = life.status === 'away' && !!life.trip;
  const trip = away ? life.trip : null;
  const day = trip ? dayOfTrip(trip, nowMs) : 0;

  const basketKeys = new Set(life.basket.map((b) => b.key));

  // 已拥有旧物（按首得时间升序；同刻按 id）
  const keepsakeList = Object.values(life.keepsakes).sort((a, b) => (
    (a.firstAt || 0) - (b.firstAt || 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  ));

  // offerings：库存 >=1 的食物（或已在篮子里的那份）+ 已拥有的旧物
  const offerings = [];
  for (const key of Object.keys(CATALOG)) {
    const cat = catOf(key);
    if (!cat) continue;
    const fullKey = 'food:' + key;
    const inBasket = basketKeys.has(fullKey);
    const count = Math.floor(Number(inventory[key]) || 0);
    if (count < 1 && !inBasket) continue;
    offerings.push({
      key: fullKey,
      kind: 'food',
      name: String(cat.name || key),
      image: foodPicUrl(key),
      emoji: String(cat.emoji || ''),
      inBasket,
    });
  }
  for (const k of keepsakeList) {
    const fullKey = 'keepsake:' + k.id;
    offerings.push({
      key: fullKey,
      kind: 'keepsake',
      name: k.name,
      image: k.image,
      ...(k.fromCity ? { fromCity: k.fromCity } : {}),
      inBasket: basketKeys.has(fullKey),
    });
  }

  // 门口真的放着的（最多 2 件）；坏 key / 失效旧物不投影
  const basket = [];
  for (const b of life.basket) {
    const parsed = parseBasketKey(b.key);
    if (!parsed) continue;
    if (parsed.kind === 'food') {
      const cat = catOf(parsed.id);
      if (!cat) continue;
      basket.push({
        key: parsed.key,
        kind: 'food',
        name: String(cat.name || parsed.id),
        image: foodPicUrl(parsed.id),
        emoji: String(cat.emoji || ''),
        at: b.at,
      });
    } else {
      const k = own(life.keepsakes, parsed.id) ? life.keepsakes[parsed.id] : null;
      if (!k) continue;
      basket.push({
        key: parsed.key,
        kind: 'keepsake',
        name: k.name,
        image: k.image,
        ...(k.fromCity ? { fromCity: k.fromCity } : {}),
        at: b.at,
      });
    }
  }

  // notice：短反馈，10 分钟 TTL（与 tick 清理一致；视图侧也按 now 隐藏，避免没 tick 时一直挂着）
  let notice = null;
  if (life.notice) {
    const fresh = !nowMs || nowMs - life.notice.at <= SL_TIMING.noticeTtlMs;
    if (fresh) notice = { at: life.notice.at, text: life.notice.text };
  }

  // awayInfo：只给 startedAt / day / postcard；目的地只在明信片寄到后随照片出现
  let awayInfo = null;
  if (trip) {
    awayInfo = {
      startedAt: trip.startedAt,
      day,
      postcard: trip.postcard
        ? {
          id: trip.postcard.id,
          at: trip.postcard.at,
          cityId: trip.postcard.cityId,
          cityName: trip.postcard.cityName,
          image: trip.postcard.image,
          text: trip.postcard.text,
          caption: trip.postcard.caption,
        }
        : null,
    };
  }

  // 归来：最近 20 条（状态里按时间倒序）；latestReturn 是最近一条真实归来；seen 不影响入库
  const returns = life.returns.slice(0, SL_RULES.viewReturns).map(projectReturn).filter(Boolean);
  const unseenReturns = life.returns.reduce((n, r) => n + (r.seen ? 0 : 1), 0);

  const keepsakes = keepsakeList.map((k) => ({
    id: k.id,
    name: k.name,
    image: k.image,
    fromCity: k.fromCity || '',
    note: k.note || '',
    placed: !!k.placed,
    firstAt: k.firstAt || 0,
    usedCount: k.usedCount || 0,
  }));
  const shelf = keepsakeList.filter((k) => k.placed).map((k) => ({
    id: k.id,
    name: k.name,
    image: k.image,
    fromCity: k.fromCity || '',
    note: k.note || '',
  }));

  const friends = Object.values(life.friends)
    .sort((a, b) => (a.metAt || 0) - (b.metAt || 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((f) => ({
      id: f.id,
      name: f.name,
      role: f.role,
      image: f.image,
      placeName: f.placeName || '',
      metAt: f.metAt || 0,
      times: f.times || 1,
    }));

  const visited = Object.values(life.visited)
    .sort((a, b) => (b.lastAt || 0) - (a.lastAt || 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((v) => {
      const city = cityOf(v.id);
      if (!city) return null;
      const pt = cityPoint(v.id);
      return {
        id: city.id,
        name: city.name,
        country: city.country,
        visits: v.visits || 1,
        lastAt: v.lastAt || 0,
        x: pt && Number.isFinite(pt.x) ? Math.max(0, Math.min(1, pt.x)) : 0.5,
        y: pt && Number.isFinite(pt.y) ? Math.max(0, Math.min(1, pt.y)) : 0.5,
      };
    })
    .filter(Boolean);

  const habits = life.habits.map((h) => ({ id: h.id, text: h.text }));
  const promises = life.promises.map((p) => ({
    id: p.id,
    text: p.text,
    ...(p.cityId && cityOf(p.cityId) ? { cityId: p.cityId } : {}),
    at: p.at || 0,
  }));

  const meta = { trips: life.stats.trips };
  if (life.stats.trips === 0 && !away) meta.firstTime = true;

  // ── Travel V3.1 旅行邮局投影（§4.5）────────────────────────────────────────
  // 只读、可公开：邮票、累计抽数、两条硬保底计数、大保底、当期、已拥有、132 张卡面与规则。
  // 不包含随机种子、内部计时或任何「下一张会是什么」的秘密状态；guaranteed 是公开保底。
  const featuredId = featuredCardId(nowMs);
  const cardView = (c) => ({
    id: c.id,
    kind: c.kind,
    rarity: c.rarity,
    name: c.name,
    sub: c.sub,
    line: c.line,
    image: c.image,
  });
  const catalog = SL_CARDS.map(cardView);
  const featuredSrc = SL_CARDS.find((c) => c.id === featuredId) || SL_CARDS[0];
  const owned = {};
  for (const [cardId, count] of Object.entries(life.gacha.cards)) {
    // normalizeGacha 已保证只留合法卡 ID 与正整数次数；这里再复制一份，避免把 state 引用交出去。
    if (count > 0) owned[cardId] = count;
  }
  const gacha = {
    stamps: life.gacha.stamps,
    pulls: life.gacha.pulls,
    srPity: life.gacha.srPity,
    ssrPity: life.gacha.ssrPity,
    guaranteed: life.gacha.guaranteed,
    featuredId,
    ownedCount: Object.keys(owned).length,
    owned,
    featured: cardView(featuredSrc),
    catalog,
    rules: {
      rates: { SSR: GACHA_RULES.rates.SSR, SR: GACHA_RULES.rates.SR, R: GACHA_RULES.rates.R },
      costs: { single: GACHA_RULES.costs.single, ten: GACHA_RULES.costs.ten },
      srPity: GACHA_RULES.srPity,
      ssrPity: GACHA_RULES.ssrPity,
      beginnerSSR: GACHA_RULES.beginnerSSR,
      dupStamps: {
        R: GACHA_RULES.dupStamps.R,
        SR: GACHA_RULES.dupStamps.SR,
        SSR: GACHA_RULES.dupStamps.SSR,
      },
      tripStamps: GACHA_RULES.tripStamps,
      welcomeStamps: GACHA_RULES.welcomeStamps,
    },
  };

  // ── Travel V5 扭蛋 / 三叶草投影（§3.4）──────────────────────────────────────
  // 只读、可公开：邮票（镜像 gacha.stamps）、扭蛋累计抽数、两条硬保底、大保底、本期 UP、
  // 已拥有、64 张 charm 卡面与规则、本周小报（只读）；不投影 welcome 标记、种子或下一张。
  const charmFeaturedId = featuredCharmId(nowMs);
  const charmView = (c) => {
    const lore = charmLoreOf(c.id);
    return {
      id: c.id,
      name: c.name,
      rarity: c.rarity,
      quip: c.quip,
      image: c.image,
      lore: lore.story,
      note: lore.note,
    };
  };
  const charmCatalog = SL_CHARMS.map(charmView);
  const charmFeaturedSrc = SL_CHARMS.find((c) => c.id === charmFeaturedId) || SL_CHARMS[0];
  const charmsOwned = {};
  for (const [charmId, count] of Object.entries(life.capsules.owned)) {
    // normalizeCapsules 已保证只留合法 charm id 与正整数次数；这里再复制一份，避免交 state 引用。
    if (count > 0) charmsOwned[charmId] = count;
  }
  // Travel V6：3 阶羁绊（由 owned 份数派生；仅已拥有 id→1|2|3；不改存储形状）。
  const bonds = bondsOf(charmsOwned);
  const bondNames = {};
  for (const [id, level] of Object.entries(bonds)) bondNames[id] = BOND_NAMES[level] || '';
  const capsules = {
    // 邮票唯一权威是 gacha.stamps；capsules 视图只做镜像（两者恒等）。
    stamps: life.gacha.stamps,
    pulls: life.capsules.pulls,
    srPity: life.capsules.srPity,
    ssrPity: life.capsules.ssrPity,
    guaranteed: life.capsules.guaranteed,
    beginnerSSR: CAPSULE_RULES.beginnerSSR,
    featuredId: charmFeaturedId,
    ownedCount: Object.keys(charmsOwned).length,
    owned: charmsOwned,
    bonds,
    bondNames,
    bondLevelNames: { 1: BOND_NAMES[1], 2: BOND_NAMES[2], 3: BOND_NAMES[3] },
    featured: charmView(charmFeaturedSrc),
    catalog: charmCatalog,
    // 邮局上新 / 本周小报：纯内容投影（不参与抽卡、不发奖；缺数据时客户端自行安全降级）。
    weekly: weeklyCharmIssue(nowMs),
    rules: {
      rates: { SSR: CAPSULE_RULES.rates.SSR, SR: CAPSULE_RULES.rates.SR, R: CAPSULE_RULES.rates.R },
      costs: { single: CAPSULE_RULES.costs.single, ten: CAPSULE_RULES.costs.ten },
      srPity: CAPSULE_RULES.srPity,
      ssrPity: CAPSULE_RULES.ssrPity,
      beginnerSSR: CAPSULE_RULES.beginnerSSR,
      dupStamps: {
        R: CAPSULE_RULES.dupStamps.R,
        SR: CAPSULE_RULES.dupStamps.SR,
        SSR: CAPSULE_RULES.dupStamps.SSR,
      },
      tripStamps: CAPSULE_RULES.tripStamps,
      welcomeStamps: CAPSULE_RULES.welcomeStamps,
      cloverStamps: CAPSULE_RULES.cloverStamps,
      cloverMax: CAPSULE_RULES.cloverMax,
    },
  };

  // ── Travel V6：明信片册 / 旅行手账 / 三叶草小铺 + 行囊投影 ───────────────────
  // 只读、可公开：album（唯一收录 cards + copies + total/cityCount/cityMax）、journal（每趟一页，at 倒序）、
  // cloverWallet、shop（wallet/items/pack）、capsules.bonds（在上方 capsules 内）。
  const albumCards = (life.album && Array.isArray(life.album.cards) ? life.album.cards : [])
    .filter((c) => c && typeof c === 'object')
    .map((c) => ({ ...c }));
  const albumCopies = {};
  if (life.album && isObj(life.album.copies)) {
    for (const [id, n] of Object.entries(life.album.copies)) {
      const count = Math.floor(Number(n));
      if (count >= 1) albumCopies[id] = count;
    }
  }
  const cityCount = new Set(
    albumCards.filter((c) => c.kind === 'city' && typeof c.cityId === 'string' && c.cityId).map((c) => c.cityId),
  ).size;
  const album = {
    cards: albumCards,
    copies: albumCopies,
    total: albumCards.length,
    cityCount,
    cityMax: 100,
    cityTotal: 100,
    // V7 世界集邮折页：100 城 id/中文名/洲（只读公开数据；不含故事正文）。
    atlas: (Array.isArray(CITY_LIST) ? CITY_LIST : []).map((c) => ({
      id: c.id, name: c.name, country: c.country || '', continent: c.continent || '', tier: c.tier || 0, deep: !!c.deep,
    })),
  };
  const journalEntries = (life.journal && Array.isArray(life.journal.entries) ? life.journal.entries : [])
    .filter((e) => e && typeof e === 'object')
    .map((e) => ({
      ...e,
      lines: Array.isArray(e.lines) ? [...e.lines] : [],
      ...(e.ticket && typeof e.ticket === 'object' ? { ticket: { ...e.ticket } } : {}),
      cardIds: Array.isArray(e.cardIds) ? [...e.cardIds] : [],
      copies: Array.isArray(e.copies) ? [...e.copies] : [],
      ...(Array.isArray(e.collage) ? { collage: e.collage.map((it) => ({ ...it })) } : {}),
    }))
    .sort((a, b) => (Number(b.at) || 0) - (Number(a.at) || 0));
  const journal = { entries: journalEntries };
  const pack = life.pack && typeof life.pack === 'object'
    ? { bento: life.pack.bento || null, tool: life.pack.tool || null, charm: life.pack.charm || null }
    : { bento: null, tool: null, charm: null };
  const shopItems = (Array.isArray(SHOP_ITEMS) ? SHOP_ITEMS : Object.values(SHOP_ITEMS || {}))
    .filter((it) => it && typeof it === 'object')
    .map((it) => ({
      ...it,
      // 兼容两种命名：v6 模块用 kind/emoji；视图同时给 slot/icon 方便客户端（同一值）。
      slot: it.slot || it.kind || '',
      icon: it.icon || it.emoji || '',
    }));
  const shop = { wallet: life.cloverWallet, items: shopItems, pack: { ...pack } };

  return {
    exists: true,
    version: 3,
    status: away ? 'away' : 'home',
    away,
    awaySince: away ? trip.startedAt : 0,
    day,
    offerings,
    basket,
    basketFull: basket.length >= SL_RULES.maxBasket,
    notice,
    awayInfo,
    latestReturn: returns[0] || null,
    returns,
    unseenReturns,
    keepsakes,
    shelf,
    friends,
    visited,
    habits,
    promises,
    meta,
    gacha,
    capsules,
    clovers: life.clovers,
    cloverWallet: life.cloverWallet,
    album,
    journal,
    shop,
  };
}
