/**
 * test/core/second-life-old-memory.test.mjs —— Travel V5.3「旧日旅行」核心
 *
 * 覆盖 spec §1/§2/§5/§6：
 *   A. normalize 旧卡种子：gacha.cards 的 city:<id> → visited {visits:1,lastAt:0}；
 *      friend:<id> → friends 旧识记录（来自 SL_FRIENDS；metAt:0,lastMetAt:0,times:1）；
 *      只补缺、保留已有真实值、幂等、不增 stats、不碰 trip/stage/away、不 seed 旧物（keepsakes）；
 *      gacha.cards 为空/缺省零变化；只认原始存档的 gacha.cards（不是视图 owned）。
 *   B. chooseTripCity oldCityIds：仅「重访」25% 分支里旧城优先（visits<3 优先；否则仍旧城）；
 *      首趟 starter / promise / explore 分支与无旧卡时行为完全不变；不新增概率/入口。
 *   C. 旧城重游：归来 visited 自然 +1（旧卡种子 1 → 2；已有真实值保留并在其上 +1）；
 *      新出发的旧城重游 stage=2；无额外奖励（只既有 +10 邮票、三叶草补 3）；旧卡不消耗、旧物不动。
 *   D. 旧友重逢：返回到本地旧友所在城且拥有该城 friend 卡 → return.friend 用旧友（覆盖 mat.friendId），
 *      metBefore:true、friends times+1（现有逻辑）；guest:true 不强行触发；无卡/他城卡不变。
 *   E. 用户线上场景：当前 away 去 queenstown（旧城卡）→ 归一化只补 visited，不改 trip/stage/away；
 *      归来后 visited.queenstown.visits: 1 → 2；trip/stage 原样保留；旧卡/旧物/统计/奖励都正确。
 *
 * 只测纯 core（不启宿主、不读写真实存档、不联网）；时间全部用固定毫秒戳伪造。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  emptySecondLife, normalizeSecondLife, tickSecondLife,
  SL_RULES, SL_TIMING, _hashUnit,
} from '../../core/second-life.js';
import { secondLifeView as viewOf } from '../../core/second-life-view.js';
import { emptyGacha } from '../../core/second-life-gacha.js';
import { SL_FRIENDS, SL_STARTER_CITIES } from '../../core/second-life-content.js';
import { CITY_LIST, cityById } from '../../core/cities.js';

const T0 = 1_700_000_000_000;
const MIN = 60 * 1000;
const HOUR = 60 * MIN;

/** 用户原始存档里的旧卡（2026-12-16 spec §0：7 城 + 2 旧物；reykjavik ×2）。 */
const USER_CARDS = Object.freeze({
  'city:newyork': 1, 'city:berlin': 1, 'city:budapest': 1, 'city:queenstown': 1,
  'city:reykjavik': 2, 'city:perth': 1, 'city:asuncion': 1,
  'object:key': 1, 'object:postcard': 1,
});
const USER_CITY_IDS = ['newyork', 'berlin', 'budapest', 'queenstown', 'reykjavik', 'perth', 'asuncion'];
const ALL_IDS = CITY_LIST.map((c) => c.id);

const clone = (v) => JSON.parse(JSON.stringify(v));
const deepFreeze = (o) => {
  if (o && typeof o === 'object') {
    for (const k of Object.keys(o)) deepFreeze(o[k]);
    Object.freeze(o);
  }
  return o;
};
const cardsOf = (life) => Object.keys(life.gacha.cards);
const oldCityIdsOf = (life) => cardsOf(life).filter((k) => k.startsWith('city:')).map((k) => k.slice(5));

/** 造一份原始（未 normalize）secondLife：home/away 均可；gacha.cards 由参数给。 */
function rawLife({ cards = {}, visited, friends, status, trip, stats, gacha = {}, ...rest } = {}) {
  return {
    ...emptySecondLife(),
    ...(visited !== undefined ? { visited: clone(visited) } : {}),
    ...(friends !== undefined ? { friends: clone(friends) } : {}),
    ...(status !== undefined ? { status } : {}),
    ...(trip !== undefined ? { trip: clone(trip) } : {}),
    ...(stats !== undefined ? { stats: clone(stats) } : {}),
    gacha: { ...emptyGacha(), stamps: 10, ...gacha, cards: { ...cards } },
    ...rest,
  };
}

/** 一份「away 去某城」的原始 life（normalize 后可直接 tick 归来）。 */
function rawAway(cityId, { cards = {}, visited, friends, stage = 1, seed = 'v53-away', startedAt = T0, dueAt = T0 + HOUR, gacha = {}, clovers = 3, stats } = {}) {
  return rawLife({
    cards, visited, friends,
    status: 'away',
    awaySince: startedAt,
    trip: { cityId, startedAt, dueAt, stage, seed },
    stats: stats || { trips: 1, returns: 0, postcards: 0 },
    gacha,
    ...(clovers !== 3 ? { clovers } : {}),
  });
}

/** 一份「在家、马上可出发」的原始 life。 */
function rawHomeChoice({ cards = {}, visited = {}, promises = [], stats = { trips: 2, returns: 2, postcards: 0 }, friends } = {}) {
  return rawLife({
    cards, visited, friends,
    status: 'home',
    nextEligibleAt: T0,
    stats,
    ...(promises.length ? { promises } : {}),
    gacha: { stamps: 10, pulls: 0 },
  });
}

/** 出发（T0 到点）——返回 normalize 后、tick 后的新 life；入参深冻结以证明不改入参。 */
function depart(life, seed) {
  const r = tickSecondLife({ secondLife: deepFreeze(clone(life)), inventory: {} }, { now: T0, seed });
  assert.equal(r.ok, true, 'tick 应成功');
  assert.ok(r.events.includes('departed'), '应在 T0 出发（events=' + JSON.stringify(r.events) + '）');
  return r.secondLife;
}

/** 归来（dueAt 到点）——返回 tick 结果。 */
function returnAt(life, dueAt) {
  const r = tickSecondLife({ secondLife: deepFreeze(clone(life)), inventory: {} }, { now: dueAt, seed: 'v53-return' });
  assert.equal(r.ok, true);
  assert.ok(r.events.includes('returned'), '应在 dueAt 归来（events=' + JSON.stringify(r.events) + '）');
  return r;
}

/* ── 选城参考实现（V5.2 之前的原始 chooseTripCity 逻辑，用来验证「无旧卡时完全一致」）── */

function pickByHash(pool, seed, salt) {
  let best = null;
  for (const id of pool) {
    const score = _hashUnit(String(seed) + ':' + salt + ':' + String(id));
    if (!best || score < best.score || (score === best.score && String(id) < String(best.id))) best = { id: String(id), score };
  }
  return best ? best.id : '';
}

function referenceChoose({ visited, promises = [], seed, first }) {
  if (first) {
    const starters = SL_STARTER_CITIES.filter((id) => cityById(id));
    const fresh = starters.filter((id) => !(visited[id] && visited[id].visits > 0));
    if (fresh.length) return pickByHash(fresh, seed, 'starter');
    if (starters.length) return pickByHash(starters, seed, 'starter');
    const deep = CITY_LIST.filter((c) => c.deep).map((c) => c.id);
    return pickByHash(deep.length ? deep : ALL_IDS, seed, 'starter') || ALL_IDS[0];
  }
  const visitedIds = ALL_IDS.filter((id) => visited[id] && visited[id].visits > 0);
  const unvisited = ALL_IDS.filter((id) => !(visited[id] && visited[id].visits > 0));
  const promiseCities = [];
  for (const p of promises) {
    if (p && typeof p === 'object' && cityById(p.cityId) && !promiseCities.includes(p.cityId)) promiseCities.push(p.cityId);
  }
  const roll = _hashUnit(String(seed) + ':route');
  let pool;
  if (promiseCities.length && roll < SL_RULES.promiseRouteChance) {
    pool = promiseCities;
  } else if (visitedIds.length && roll < SL_RULES.promiseRouteChance + SL_RULES.revisitRouteChance) {
    const deepen = visitedIds.filter((id) => (visited[id].visits || 0) < 3);
    pool = deepen.length ? deepen : (unvisited.length ? unvisited : visitedIds);
  } else {
    pool = unvisited.length ? unvisited : (visitedIds.length ? visitedIds : ALL_IDS);
  }
  return pickByHash(pool, seed, 'city') || pickByHash(ALL_IDS, seed, 'fallback') || ALL_IDS[0];
}

/** 找 n 个 `:route` roll 落在 [lo, hi) 的 seed。 */
function seedsIn(lo, hi, n, tag = 'v53-seed') {
  const out = [];
  for (let i = 0; out.length < n && i < 50000; i++) {
    const seed = tag + '-' + i;
    const r = _hashUnit(seed + ':route');
    if (r >= lo && r < hi) out.push(seed);
  }
  if (out.length < n) throw new Error('没找到足够的 route seed: ' + tag);
  return out;
}
const revisitSeeds = seedsIn(SL_RULES.promiseRouteChance, SL_RULES.promiseRouteChance + SL_RULES.revisitRouteChance, 8, 'v53-revisit');
const promiseSeeds = seedsIn(0, SL_RULES.promiseRouteChance, 3, 'v53-promise');
const exploreSeeds = seedsIn(SL_RULES.promiseRouteChance + SL_RULES.revisitRouteChance, 1, 3, 'v53-explore');

/* ══════════════════════════════════════════════════════════════════════════
 * A. normalize：旧卡 → 旧日记忆种子
 * ══════════════════════════════════════════════════════════════════════════ */

test('V5.3 normalize：用户旧卡（7 城 + 2 旧物）→ visited 种子 7 城（reykjavik ×2 仍 visits:1,lastAt:0）；旧物不 seed keepsakes；cards/stats/status/keepsakes 不动；幂等', () => {
  const raw = rawLife({ cards: USER_CARDS, gacha: { stamps: 1, pulls: 10, srPity: 2, ssrPity: 12, guaranteed: true } });
  const rawJson = JSON.stringify(raw);
  const frozen = deepFreeze(clone(raw));
  const n = normalizeSecondLife(frozen);
  assert.equal(JSON.stringify(frozen), rawJson, 'normalize 不改入参');

  assert.deepEqual(Object.keys(n.visited).sort(), [...USER_CITY_IDS].sort(), '旧城卡全部补成 visited 种子');
  for (const id of USER_CITY_IDS) {
    assert.deepEqual(n.visited[id], { id, visits: 1, lastAt: 0 }, '旧城种子 {id, visits:1, lastAt:0}: ' + id);
  }
  assert.equal(n.visited.reykjavik.visits, 1, '旧卡 ×2 只代表「以前去过」，种子 visits 仍 1（不按卡次数）');
  assert.equal(n.visited.reykjavik.lastAt, 0);
  assert.equal(oldCityIdsOf(n).length, 7);

  // 旧物卡：只留在 gacha.cards；不 seed keepsakes（旧物由旧卡展示，由客户端处理）
  assert.deepEqual(n.keepsakes, {}, '旧物卡不 seed keepsakes');
  assert.deepEqual(n.gacha.cards, USER_CARDS, '旧 gacha.cards 原样（含次数）');
  assert.equal(n.gacha.stamps, 1);
  assert.equal(n.gacha.pulls, 10);
  assert.equal(n.gacha.srPity, 2);
  assert.equal(n.gacha.ssrPity, 12);
  assert.equal(n.gacha.guaranteed, true);
  // 不增 stats / 不改 trip/status / 不 seed friends（没有旧友卡）
  assert.deepEqual(n.stats, { trips: 0, returns: 0, postcards: 0 }, '旧城种子不增加 stats.trips/returns');
  assert.equal(n.status, 'home');
  assert.equal(n.trip, null);
  assert.equal(n.awaySince, 0);
  assert.deepEqual(n.friends, {});
  assert.deepEqual(n.basket, []);
  assert.deepEqual(n.postcards, []);
  assert.deepEqual(n.returns, []);
  // 不新增状态字段
  assert.deepEqual(Object.keys(n).sort(), Object.keys(emptySecondLife()).sort(), '不新增 state 字段');
  // 幂等：再 normalize（含 JSON 往返）完全一致，不重复 seed/不重复送票
  const n2 = normalizeSecondLife(n);
  assert.deepEqual(n2, n, 'normalize(normalize(raw)) 必须幂等');
  assert.deepEqual(normalizeSecondLife(JSON.parse(JSON.stringify(n))), n, '持久化往返后仍幂等');
  assert.equal(n2.gacha.stamps, 1);

  // gacha.cards 缺省/空时零变化：不 seed visited/friends，其它与无卡旧档一致
  for (const cards of [{}, undefined]) {
    const emptyRaw = { ...raw, gacha: { ...raw.gacha, ...(cards === undefined ? { cards: undefined } : { cards }) } };
    const z = normalizeSecondLife(emptyRaw);
    assert.deepEqual(z.visited, {}, '无旧城卡 → visited 保持空');
    assert.deepEqual(z.friends, {});
    assert.deepEqual(z.keepsakes, {});
    assert.equal(z.stats.trips, 0);
    assert.equal(z.status, 'home');
    if (cards === undefined) assert.deepEqual(z.gacha.cards, {});
  }
});

test('V5.3 normalize：已有真实 visited/friends 保留不覆盖（只补缺）；旧友种子字段来自 SL_FRIENDS；不增 stats、不碰 trip/stage/away；不 seed 旧物', () => {
  const raw = rawLife({
    cards: {
      'city:chengdu': 1, 'city:newyork': 2, 'city:reykjavik': 1,
      'friend:grandma': 1, 'friend:tea_owner': 2, 'friend:pigeon': 1,
      'object:key': 1, 'object:postcard': 1,
    },
    gacha: { stamps: 4, pulls: 3 },
    visited: { chengdu: { visits: 4, lastAt: 123456 }, kyoto: { visits: 2, lastAt: 999 } },
    friends: {
      grandma: { times: 4, metAt: 111, lastMetAt: 222, cityId: 'chengdu', placeName: '成都' },
      tram_cat: { times: 2, metAt: 10, lastMetAt: 20, cityId: 'lisbon', placeName: '里斯本' },
    },
    status: 'away',
    trip: { cityId: 'queenstown', startedAt: T0, dueAt: T0 + HOUR, stage: 2, seed: 'q-live' },
    stats: { trips: 7, returns: 5, postcards: 2 },
  });
  const noCardsRaw = clone(raw);
  noCardsRaw.gacha.cards = {};
  const n = normalizeSecondLife(raw);
  const noCards = normalizeSecondLife(noCardsRaw);

  // visited：已有 chengdu/kyoto 保留真实值；缺的 newyork/reykjavik/queenstown 只补种子
  assert.deepEqual(n.visited.chengdu, { id: 'chengdu', visits: 4, lastAt: 123456 }, '已有真实 visited 保留，不覆盖为 1');
  assert.deepEqual(n.visited.kyoto, { id: 'kyoto', visits: 2, lastAt: 999 });
  assert.deepEqual(n.visited.newyork, { id: 'newyork', visits: 1, lastAt: 0 });
  assert.deepEqual(n.visited.reykjavik, { id: 'reykjavik', visits: 1, lastAt: 0 });
  assert.equal(n.visited.queenstown, undefined, '没有 city:queenstown 旧卡，在途 trip 不会自动 seed visited（只按旧卡补）');
  assert.deepEqual(Object.keys(n.visited).sort(), ['chengdu', 'kyoto', 'newyork', 'reykjavik']);

  // friends：已有 grandma/tram_cat 保留真实值（times/metAt/lastMetAt 不覆盖）；缺的 tea_owner/pigeon 补种子
  assert.equal(n.friends.grandma.times, 4, '已有真实 friends.times 保留');
  assert.equal(n.friends.grandma.metAt, 111);
  assert.equal(n.friends.grandma.lastMetAt, 222);
  assert.equal(n.friends.grandma.cityId, 'chengdu');
  assert.equal(n.friends.grandma.placeName, '成都');
  assert.equal(n.friends.grandma.name, SL_FRIENDS.grandma.name);
  assert.equal(n.friends.tram_cat.times, 2, '没旧友卡但有真实 friend 记录 → 保留');
  assert.equal(n.friends.tram_cat.metAt, 10);
  // 旧友种子：字段全部来自 SL_FRIENDS 定义 + 城市名；metAt:0,lastMetAt:0,times:1
  const teaDef = SL_FRIENDS.tea_owner;
  assert.deepEqual(n.friends.tea_owner, {
    id: 'tea_owner',
    name: teaDef.name,
    role: teaDef.role,
    image: '/sharkpig-games/life/art/' + teaDef.image,
    placeName: cityById(teaDef.cityId).name,
    cityId: teaDef.cityId,
    metAt: 0,
    lastMetAt: 0,
    times: 1,
  }, '旧友种子字段严格来自 SL_FRIENDS（metAt/lastMetAt:0, times:1）');
  assert.deepEqual(n.friends.pigeon, {
    id: 'pigeon',
    name: SL_FRIENDS.pigeon.name,
    role: SL_FRIENDS.pigeon.role,
    image: '/sharkpig-games/life/art/' + SL_FRIENDS.pigeon.image,
    placeName: '',
    cityId: '',
    metAt: 0,
    lastMetAt: 0,
    times: 1,
  }, 'guest 旧友卡也 seed friends（没有 cityId/placeName）；但不强行触发重逢');
  assert.deepEqual(Object.keys(n.friends).sort(), ['grandma', 'pigeon', 'tea_owner', 'tram_cat']);

  // 不 seed 旧物
  assert.deepEqual(n.keepsakes, {}, '旧物卡不 seed keepsakes');
  // 不增 stats（与无旧卡同一档的 stats 完全一致）
  assert.deepEqual(n.stats, { trips: 7, returns: 5, postcards: 2 }, '种子不增 stats');
  assert.deepEqual(n.stats, noCards.stats, '有卡/无卡 stats 相同');
  // 不碰 trip/stage/away（种子只补 visited/friends）
  assert.equal(n.status, 'away');
  assert.equal(n.awaySince, T0);
  assert.equal(n.trip.cityId, 'queenstown');
  assert.equal(n.trip.stage, 2, 'trip.stage 原样保留');
  assert.equal(n.trip.startedAt, T0);
  assert.equal(n.trip.dueAt, T0 + HOUR);
  assert.equal(n.trip.seed, 'q-live');
  assert.deepEqual(n.trip, noCards.trip, 'trip 与无旧卡版本完全一致');
  assert.equal(n.awaySince, noCards.awaySince);
  // cards 原样；幂等
  assert.deepEqual(n.gacha.cards, raw.gacha.cards);
  assert.deepEqual(normalizeSecondLife(n), n, '带已有 visited/friends 时仍幂等');
  // 再 normalize 不会把已有真实值覆盖成种子
  assert.equal(normalizeSecondLife(n).visited.chengdu.visits, 4);
  assert.equal(normalizeSecondLife(n).friends.grandma.times, 4);
});

/* ══════════════════════════════════════════════════════════════════════════
 * B. 用户线上场景：away 去 queenstown（旧城卡）→ 归一化保 trip；归来 visited→2
 * ══════════════════════════════════════════════════════════════════════════ */

test('V5.3 用户线上场景：away 去 queenstown（旧城卡）→ normalize 只补 visited，不改 trip/stage/away；归来 visited 1→2、旧卡重游、旧物不 seed、只既有 +10 邮票/三叶草补 3、旧卡不消耗；再 tick 不重复', () => {
  const raw = rawLife({
    cards: USER_CARDS,
    gacha: { stamps: 1, pulls: 10 },
    clovers: 1,
    status: 'away',
    awaySince: T0,
    trip: { cityId: 'queenstown', startedAt: T0, dueAt: T0 + HOUR, stage: 1, seed: 'queenstown-live', takenFood: [], takenKeepsake: null },
    stats: { trips: 1, returns: 0, postcards: 0 },
    visited: { kyoto: { visits: 1, lastAt: 500 } },
  });
  const frozen = deepFreeze(clone(raw));
  const n = normalizeSecondLife(frozen);

  // 归一化：只补 visited 种子；在途 trip/status/away/stage 原样
  assert.equal(n.status, 'away', '当前 away 必须保持');
  assert.equal(n.awaySince, T0);
  assert.equal(n.trip.cityId, 'queenstown', '在途目的地 queenstown 保持');
  assert.equal(n.trip.stage, 1, 'trip.stage 原样（不能因种子 visits 而重算）');
  assert.equal(n.trip.startedAt, T0);
  assert.equal(n.trip.dueAt, T0 + HOUR);
  assert.equal(n.trip.seed, 'queenstown-live');
  assert.equal(n.trip.takenKeepsake, null);
  assert.equal(n.trip.postcard, null);
  assert.ok(n.trip.postcardAt > T0 && n.trip.postcardAt < T0 + HOUR, 'postcardAt 仍按原 seed 算在行程内');
  assert.deepEqual(Object.keys(n.visited).sort(), ['kyoto', ...USER_CITY_IDS].sort(), '旧 7 城全部补齐；已有 kyoto 保留');
  assert.deepEqual(n.visited.kyoto, { id: 'kyoto', visits: 1, lastAt: 500 }, '已有真实 visited 不被覆盖');
  assert.deepEqual(n.visited.queenstown, { id: 'queenstown', visits: 1, lastAt: 0 }, '在途旧城先补「以前去过 1 次」');
  assert.equal(n.stats.trips, 1, '种子不增 stats.trips');
  assert.equal(n.stats.returns, 0);
  assert.equal(n.stats.postcards, 0);
  assert.deepEqual(n.keepsakes, {}, '旧物卡（key/postcard）不 seed keepsakes');
  assert.deepEqual(n.gacha.cards, USER_CARDS);
  assert.equal(n.gacha.stamps, 1);
  assert.equal(n.clovers, 1);
  // 再 normalize（宿主重载/调度 contextOf 每次都会 normalize）：保持 away/trip
  const again = normalizeSecondLife(n);
  assert.deepEqual(again, n, 'away 状态 normalize 幂等');
  assert.equal(again.status, 'away');
  assert.equal(again.trip.cityId, 'queenstown');

  // 到点归来
  const r = returnAt(n, T0 + HOUR);
  const life = r.secondLife;
  assert.equal(life.status, 'home');
  assert.equal(life.trip, null);
  assert.equal(life.awaySince, 0);
  assert.equal(life.returns.length, 1);
  const ret = life.returns[0];
  assert.equal(ret.cityId, 'queenstown');
  assert.equal(ret.at, T0 + HOUR);
  assert.equal(ret.stage, 1, '在途这趟的 stage 以出发时 trip.stage 为准（不事后改写成 2）');
  assert.equal(ret.cityName, cityById('queenstown').name);
  // 旧城重游：visited 1 → 2；lastAt=归来时刻；其它旧城种子仍 1/0；已有 kyoto 仍 1/500
  assert.deepEqual(life.visited.queenstown, { id: 'queenstown', visits: 2, lastAt: T0 + HOUR }, '旧城归来 visited 自然 1 → 2（重游 ×1）');
  for (const id of USER_CITY_IDS.filter((x) => x !== 'queenstown')) {
    assert.deepEqual(life.visited[id], { id, visits: 1, lastAt: 0 }, '其它旧城种子不被这一趟影响: ' + id);
  }
  assert.deepEqual(life.visited.kyoto, { id: 'kyoto', visits: 1, lastAt: 500 }, '已有真实 visited 仍保留');
  // 无额外奖励：只既有归来 +10 邮票（1 → 11）、三叶草补到 3；旧卡不消耗、旧物不动
  assert.equal(life.gacha.stamps, 11, '只有既有归来 +10 邮票（1 → 11），便当/旧卡不另发');
  assert.deepEqual(life.gacha.cards, USER_CARDS, '旧卡不消耗、次数原样（含 reykjavik:2）');
  assert.equal(life.gacha.pulls, 10, '旧 gacha.pulls 不动');
  assert.equal(life.clovers, 3, '三叶草补到 3（既有规则，不叠加）');
  assert.equal(life.stats.trips, 1);
  assert.equal(life.stats.returns, 1);
  assert.equal(life.stats.postcards, 0);
  assert.equal(Object.keys(life.keepsakes).length, 1, '只新增这趟带回来的物件；旧物卡不 seed');
  assert.equal(life.keepsakes[ret.keepsake.id].id, ret.keepsake.id);
  for (const oldObj of ['key', 'postcard']) {
    if (oldObj === ret.keepsake.id) continue; // 这趟恰好带回同名物件属正常掉落，不是旧物种子
    assert.equal(Object.prototype.hasOwnProperty.call(life.keepsakes, oldObj), false, '旧物卡不因种子进 keepsakes: ' + oldObj);
  }
  assert.deepEqual(Object.keys(life).sort(), Object.keys(emptySecondLife()).sort(), '归来不新增状态字段（无 revisitCount 等）');

  // 同一 now 再 tick：不重复结算/不重复加票/不重复 visited+1
  const dup = tickSecondLife({ secondLife: deepFreeze(clone(life)), inventory: {} }, { now: T0 + HOUR, seed: 'dup' });
  assert.equal(dup.changed, false, '同一 now 再 tick 无变化');
  assert.equal(dup.secondLife.gacha.stamps, 11);
  assert.equal(dup.secondLife.visited.queenstown.visits, 2);
  assert.equal(dup.secondLife.returns.length, 1);

  // 视图仍正常；visited 能看到 queenstown 重游 2 次；gacha 旧卡 owned 保留
  const view = viewOf({ secondLife: life, inventory: {} }, T0 + HOUR + 1);
  assert.equal(view.visited.find((c) => c.id === 'queenstown').visits, 2, '视图 visited.visits = 2');
  assert.equal(view.gacha.owned['city:queenstown'], 1, '旧卡仍在 owned');
  assert.equal(view.gacha.owned['object:key'], 1);
});

test('V5.3 旧城重游：已有真实 visited 保留并在其上 +1（2 → 3）；新出发的旧城重游 stage=2（旧城 visits 1 → 先 stage 2，再归来 2）', () => {
  // 1) 已有真实 visited（queenstown 2）→ 种子不覆盖；归来 2 → 3
  const raw = rawAway('queenstown', {
    cards: { 'city:queenstown': 1, 'city:newyork': 1 },
    visited: { queenstown: { visits: 2, lastAt: 777 } },
    stage: 3,
    seed: 'q-existing',
  });
  const n = normalizeSecondLife(raw);
  assert.deepEqual(n.visited.queenstown, { id: 'queenstown', visits: 2, lastAt: 777 }, '已有真实 visited 不被种子覆盖');
  assert.deepEqual(n.visited.newyork, { id: 'newyork', visits: 1, lastAt: 0 });
  const r = returnAt(n, T0 + HOUR);
  assert.deepEqual(r.secondLife.visited.queenstown, { id: 'queenstown', visits: 3, lastAt: T0 + HOUR }, '归来在真实值上自然 +1（2 → 3）');
  assert.equal(r.secondLife.returns[0].stage, 3, 'return.stage 跟 trip.stage');
  assert.equal(r.secondLife.gacha.stamps, 20, '只 +10 邮票（10 → 20）');
  assert.deepEqual(r.secondLife.gacha.cards, { 'city:queenstown': 1, 'city:newyork': 1 });

  // 2) 新出发：旧城（种子 visits 1）→ stage 2；归来 visited 2、return.stage 2
  const life = normalizeSecondLife(rawHomeChoice({
    cards: { 'city:newyork': 1, 'city:berlin': 1 },
    visited: { kyoto: { visits: 1, lastAt: 5 }, chengdu: { visits: 2, lastAt: 6 } },
  }));
  const seed = revisitSeeds[0];
  const departed = depart(life, seed);
  assert.ok(['newyork', 'berlin'].includes(departed.trip.cityId), '旧城优先，实际=' + departed.trip.cityId);
  assert.equal(departed.trip.stage, 2, '旧城种子 visits=1 → 重游 stage 2');
  assert.equal(departed.status, 'away');
  assert.deepEqual(departed.gacha.cards, { 'city:newyork': 1, 'city:berlin': 1 }, '出发不消耗旧卡');
  assert.equal(departed.gacha.stamps, 10, '出发不加票');
  const ret = returnAt(departed, departed.trip.dueAt);
  const city = departed.trip.cityId;
  assert.equal(ret.secondLife.visited[city].visits, 2, '旧城重游归来 visited 1 → 2');
  assert.equal(ret.secondLife.visited[city].lastAt, departed.trip.dueAt);
  assert.equal(ret.secondLife.returns[0].stage, 2, '归来记录 stage=2（旧地重游）');
  assert.equal(ret.secondLife.returns[0].cityId, city);
  assert.equal(ret.secondLife.gacha.stamps, 20, '归来只既有 +10 邮票（10 → 20）');
  assert.deepEqual(ret.secondLife.gacha.cards, { 'city:newyork': 1, 'city:berlin': 1 }, '归来不消耗旧卡');
  assert.equal(ret.secondLife.clovers, 3, '三叶草补到 3（既有）');
  assert.equal(ret.secondLife.stats.trips, 3);
  assert.equal(ret.secondLife.stats.returns, 3);
});

/* ══════════════════════════════════════════════════════════════════════════
 * C. 旧友重逢
 * ══════════════════════════════════════════════════════════════════════════ */

test('V5.3 旧友重逢：拥有本地旧友卡 → 返回同城 friend=旧友、metBefore:true、times 1→2；无卡时 metBefore:false/times 1；guest 逻辑照旧；无额外奖励、旧卡不消耗', () => {
  // 成都 stage 2 的内容材料：本地旧友 grandma + 客人 old_traveler
  const baseLife = normalizeSecondLife(rawAway('chengdu', { cards: {}, stage: 2, seed: 'reunion-chengdu', gacha: { stamps: 10 } }));
  const base = returnAt(baseLife, T0 + HOUR).secondLife;
  assert.equal(base.returns[0].friend.id, 'grandma', '无旧友卡：既有内容 friend 照旧');
  assert.equal(base.returns[0].friend.metBefore, false, '无旧友卡：首次遇见 metBefore=false');
  assert.equal(base.returns[0].friend.metBefore, false);
  assert.equal(base.friends.grandma.times, 1, '无旧友卡：首次 times=1');
  assert.equal(base.friends.grandma.metAt, T0 + HOUR, '首次遇见 metAt=归来时刻');
  assert.equal(base.friends.grandma.lastMetAt, T0 + HOUR);
  assert.equal(base.returns[0].guest.id, 'old_traveler', '无旧友卡：guest 照旧');
  assert.equal(base.friends.old_traveler.times, 1);
  assert.equal(base.gacha.stamps, 20, '无旧友卡：只既有 +10（10 → 20）');

  // 旧友卡（grandma，成都本地旧友）→ 同城归来：friend=grandma、metBefore=true、times 1→2
  const seededLife = normalizeSecondLife(rawAway('chengdu', { cards: { 'friend:grandma': 1 }, stage: 2, seed: 'reunion-chengdu', gacha: { stamps: 10 } }));
  assert.deepEqual(seededLife.friends.grandma && {
    times: seededLife.friends.grandma.times, metAt: seededLife.friends.grandma.metAt, lastMetAt: seededLife.friends.grandma.lastMetAt,
  }, { times: 1, metAt: 0, lastMetAt: 0 }, '种子：旧识没有日期（metAt/lastMetAt:0），times:1');
  const withCard = returnAt(seededLife, T0 + HOUR).secondLife;
  const ret = withCard.returns[0];
  assert.equal(ret.friend.id, 'grandma', '旧友重逢：friend 是本地旧友 grandma');
  assert.equal(ret.friend.name, SL_FRIENDS.grandma.name);
  assert.equal(ret.friend.role, SL_FRIENDS.grandma.role);
  assert.equal(ret.friend.image, '/sharkpig-games/life/art/' + SL_FRIENDS.grandma.image);
  assert.equal(ret.friend.metBefore, true, '旧友卡 → metBefore 必为 true（即使 V5 首次回来）');
  assert.equal(withCard.friends.grandma.times, 2, '旧识记录 times 1 → 2（现有 +1 逻辑）');
  assert.equal(withCard.friends.grandma.metAt, T0 + HOUR, 'metAt 走现有逻辑（种子 0 → 本次归来时刻）');
  assert.equal(withCard.friends.grandma.lastMetAt, T0 + HOUR);
  assert.equal(withCard.friends.grandma.cityId, 'chengdu');
  assert.equal(withCard.friends.grandma.placeName, '成都');
  assert.equal(ret.guest && ret.guest.id, 'old_traveler', 'guest 逻辑不变：客人仍是 old_traveler');
  assert.equal(withCard.friends.old_traveler.times, 1, 'guest 相遇不受旧友重逢影响');
  // 不发奖励/不新增卡/旧卡不消耗：只既有 +10 邮票、三叶草 3
  assert.equal(withCard.gacha.stamps, 20, '只既有归来 +10 邮票（10 → 20）');
  assert.deepEqual(withCard.gacha.cards, { 'friend:grandma': 1 }, '旧友卡不消耗、不增卡');
  assert.equal(withCard.gacha.pulls, 0);
  assert.equal(withCard.clovers, 3);
  assert.equal(withCard.returns.length, 1);
  assert.equal(withCard.stats.returns, 1);
  assert.equal(Object.keys(withCard.friends).length, 2, 'friends 仅 grandma + old_traveler');
  assert.deepEqual(Object.keys(withCard).sort(), Object.keys(emptySecondLife()).sort(), '不新增状态字段');
});

test('V5.3 旧友重逢：已有真实 friends 保留并 times+1（metAt 不覆盖）；他城旧友卡不触发；guest 旧友卡不强行触发（不改 friend 逻辑）', () => {
  // 1) 已有真实 grandma 记录（times 4, metAt 111）→ 种子不覆盖；重逢 times 5、metAt 保留、lastMetAt 更新
  const existing = normalizeSecondLife(rawAway('chengdu', {
    cards: { 'friend:grandma': 1 },
    friends: { grandma: { times: 4, metAt: 111, lastMetAt: 222, cityId: 'chengdu', placeName: '成都' } },
    stage: 1,
    seed: 'reunion-existing',
  }));
  assert.equal(existing.friends.grandma.times, 4, '已有真实 times 保留');
  assert.equal(existing.friends.grandma.metAt, 111);
  assert.equal(existing.friends.grandma.lastMetAt, 222);
  const exRet = returnAt(existing, T0 + HOUR).secondLife;
  assert.equal(exRet.returns[0].friend.id, 'grandma');
  assert.equal(exRet.returns[0].friend.metBefore, true);
  assert.equal(exRet.friends.grandma.times, 5, '已有 times 4 → 5');
  assert.equal(exRet.friends.grandma.metAt, 111, '已有 metAt 不被覆盖');
  assert.equal(exRet.friends.grandma.lastMetAt, T0 + HOUR);
  assert.equal(exRet.gacha.stamps, 20);

  // 2) 他城旧友卡（tea_owner → 京都）不触发成都的旧友重逢：成都仍是 grandma、metBefore=false、times=1
  const otherCard = normalizeSecondLife(rawAway('chengdu', { cards: { 'friend:tea_owner': 1 }, stage: 1, seed: 'reunion-othercity' }));
  assert.equal(otherCard.friends.tea_owner.cityId, 'kyoto', '旧友种子仍是京都的茶屋老板');
  const otherRet = returnAt(otherCard, T0 + HOUR).secondLife;
  assert.equal(otherRet.returns[0].friend.id, 'grandma', '他城旧友卡不覆盖本地 friend');
  assert.equal(otherRet.returns[0].friend.metBefore, false, '无本地旧友卡 → 仍首次遇见');
  assert.equal(otherRet.friends.grandma.times, 1);
  assert.equal(otherRet.friends.tea_owner.times, 1, '他城旧识只是种子，不因这趟成都行 times+1');
  assert.equal(otherRet.gacha.stamps, 20);
  assert.deepEqual(otherRet.gacha.cards, { 'friend:tea_owner': 1 });

  // 3) guest 旧友卡（pigeon，guest:true，无 cityId）不强行触发：京都 stage 2 的 friend 仍是茶屋老板，
  //    鸽子只是「自然来串门的客人」；种子让 pigeon 已存在 friends → 现有 guest 逻辑 times 1 → 2。
  const guestCard = normalizeSecondLife(rawAway('kyoto', { cards: { 'friend:pigeon': 1 }, stage: 2, seed: 'reunion-guest' }));
  assert.equal(guestCard.friends.pigeon.cityId, '', 'guest 旧友卡没有 cityId');
  assert.equal(guestCard.friends.pigeon.placeName, '');
  assert.equal(guestCard.friends.pigeon.times, 1);
  const gRet = returnAt(guestCard, T0 + HOUR).secondLife;
  assert.equal(gRet.returns[0].friend.id, 'tea_owner', 'guest 旧友卡不覆盖本地 friend');
  assert.equal(gRet.returns[0].friend.metBefore, false, '茶屋老板首次遇见仍 false');
  assert.equal(gRet.friends.tea_owner.times, 1);
  assert.equal(gRet.returns[0].guest && gRet.returns[0].guest.id, 'pigeon', '自然 guest 逻辑不变');
  assert.equal(gRet.friends.pigeon.times, 2, 'guest 种子已有 times 1 → 自然 guest 相遇走现有 +1 → 2');
  assert.equal(gRet.returns[0].friend.id === 'pigeon', false, 'guest 旧友不强行成为 friend');
  assert.deepEqual(gRet.gacha.cards, { 'friend:pigeon': 1 }, '旧卡不消耗');
  assert.equal(gRet.gacha.stamps, 20, '只既有 +10 邮票');

  // 4) 无旧友卡：guest 首次相遇 times=1（与 3 对照）
  const noCard = returnAt(normalizeSecondLife(rawAway('kyoto', { cards: {}, stage: 2, seed: 'reunion-guest' })), T0 + HOUR).secondLife;
  assert.equal(noCard.friends.pigeon.times, 1, '无旧友卡：guest 首次 times=1');
  assert.equal(noCard.returns[0].friend.metBefore, false);
});

/* ══════════════════════════════════════════════════════════════════════════
 * D. chooseTripCity：无旧卡时与旧逻辑完全一致
 * ══════════════════════════════════════════════════════════════════════════ */

test('V5.3 chooseTripCity：无旧城卡时与旧版逻辑完全一致（revisit/deepen/explore/promise/first；仅旧物/旧友卡不算旧城）', () => {
  const profiles = [
    { kyoto: { visits: 1, lastAt: 1 }, chengdu: { visits: 2, lastAt: 2 }, lisbon: { visits: 3, lastAt: 3 } },
    { kyoto: { visits: 3, lastAt: 1 } },
    { kyoto: { visits: 3, lastAt: 1 }, chengdu: { visits: 2, lastAt: 2 } },
    {}, // 没有 visited 的非首趟（历史坏档）：走 explore 分支兜底
  ];
  const allSeeds = [...promiseSeeds, ...revisitSeeds.slice(0, 5), ...exploreSeeds];
  const promises = [{ id: 'pr-kyoto', text: '下次去京都，要在鸭川边好好等一场雨。', cityId: 'kyoto', at: T0 - 1 }];
  let checked = 0;
  for (const visited of profiles) {
    for (const withPromise of [false, true]) {
      for (const seed of allSeeds) {
        const life = normalizeSecondLife(rawHomeChoice({
          cards: {},
          visited,
          promises: withPromise ? promises : [],
        }));
        const trip = depart(life, seed).trip;
        const expected = referenceChoose({ visited: life.visited, promises: life.promises, seed, first: false });
        assert.equal(trip.cityId, expected, '无旧卡选城应完全等同旧逻辑（profile=' + JSON.stringify(visited) + ', promise=' + withPromise + ', seed=' + seed + '）');
        checked++;
      }
    }
  }
  assert.ok(checked >= 40, '应覆盖足够多 seed/档组合: ' + checked);

  // 仅有旧物/旧友卡（无 city: 卡）→ 不算旧城卡，仍与旧逻辑一致（旧友会被 seed，但不影响选城）
  for (const seed of revisitSeeds.slice(0, 4)) {
    const life = normalizeSecondLife(rawHomeChoice({
      cards: { 'object:key': 1, 'object:postcard': 1, 'friend:tea_owner': 1 },
      visited: { kyoto: { visits: 1, lastAt: 1 }, chengdu: { visits: 1, lastAt: 2 } },
    }));
    assert.deepEqual(oldCityIdsOf(life), [], '没有 city 旧卡 → 无旧城候选');
    assert.equal(life.friends.tea_owner.cityId, 'kyoto', '旧友种子仍生效（与选城无关）');
    const trip = depart(life, seed).trip;
    assert.equal(trip.cityId, referenceChoose({ visited: life.visited, promises: life.promises, seed, first: false }), '仅旧物/旧友卡不改变选城');
  }

  // 首趟 starter 路线：有/无旧卡（非 starter）都一样走 starter 池
  for (const seed of [...revisitSeeds.slice(0, 3), ...exploreSeeds.slice(0, 2)]) {
    const withCards = normalizeSecondLife(rawHomeChoice({
      cards: { 'city:queenstown': 1, 'city:newyork': 1 },
      stats: { trips: 0, returns: 0, postcards: 0 },
    }));
    const trip = depart(withCards, seed).trip;
    assert.ok(SL_STARTER_CITIES.includes(trip.cityId), '首趟仍从 starter 里挑（不受旧卡影响），实际=' + trip.cityId);
    assert.equal(trip.cityId, referenceChoose({ visited: withCards.visited, promises: withCards.promises, seed, first: true }));
    assert.equal(trip.stage, 1, '非 starter 旧卡不占 starter；首趟新 starter → stage 1');
  }
});

/* ══════════════════════════════════════════════════════════════════════════
 * E. chooseTripCity：revisit 分支旧城优先（只在该分支）
 * ══════════════════════════════════════════════════════════════════════════ */

test('V5.3 chooseTripCity：进入 revisit 25% 分支且旧城存在 → 优先旧城（visits<3 优先；全≥3 仍旧城）；不新增概率、旧卡不消耗', () => {
  const cards = { 'city:newyork': 1, 'city:berlin': 1 };

  // 1) 旧城 visits 都 <3（种子 1），还有非旧城的 deepen（kyoto 1/chengdu 2）→ 只从旧城 deepen 里挑
  const life1 = normalizeSecondLife(rawHomeChoice({
    cards,
    visited: { kyoto: { visits: 1, lastAt: 5 }, chengdu: { visits: 2, lastAt: 6 } },
  }));
  assert.deepEqual(oldCityIdsOf(life1), ['newyork', 'berlin'], '旧城卡 → oldCityIds');
  for (const seed of revisitSeeds) {
    const d = depart(life1, seed);
    assert.ok(['newyork', 'berlin'].includes(d.trip.cityId), 'revisit 分支应挑旧城，实际=' + d.trip.cityId);
    assert.equal(d.trip.cityId, pickByHash(['newyork', 'berlin'], seed, 'city'), '在旧城 deep 池里按原 hash/盐选');
    assert.equal(d.trip.stage, 2, '旧城种子 visits=1 → 重游 stage 2');
    assert.deepEqual(d.gacha.cards, cards, '出发不消耗旧卡');
    assert.deepEqual(d.visited.newyork, { id: 'newyork', visits: 1, lastAt: 0 });
    assert.equal(d.visited.kyoto.visits, 1, '未选的旧城/非旧城不被这次出发改动');
  }

  // 2) 旧城有 visits<3 的也有 visits≥3 的 → 只在 visits<3 的旧城里挑（优先旧城且未满 3 次）
  const life2 = normalizeSecondLife(rawHomeChoice({
    cards,
    visited: { newyork: { visits: 3, lastAt: 10 }, berlin: { visits: 1, lastAt: 20 }, kyoto: { visits: 1, lastAt: 30 } },
  }));
  for (const seed of revisitSeeds.slice(0, 5)) {
    const d = depart(life2, seed);
    assert.equal(d.trip.cityId, 'berlin', '旧城 visits<3 优先（newyork 已 3 次、kyoto 非旧城）：实际=' + d.trip.cityId);
    assert.equal(d.trip.stage, 2);
  }

  // 3) 旧城全都 ≥3 次 → 仍从旧城里挑（旧卡优先；不是走原逻辑去 deepen/unvisited）
  const life3 = normalizeSecondLife(rawHomeChoice({
    cards,
    visited: { newyork: { visits: 3, lastAt: 10 }, berlin: { visits: 4, lastAt: 20 }, kyoto: { visits: 1, lastAt: 30 } },
  }));
  for (const seed of revisitSeeds) {
    const d = depart(life3, seed);
    assert.ok(['newyork', 'berlin'].includes(d.trip.cityId), '旧城全≥3 → 仍旧城，实际=' + d.trip.cityId);
    assert.equal(d.trip.cityId, pickByHash(['newyork', 'berlin'], seed, 'city'));
    assert.equal(d.trip.stage, 3, '已到访≥3 → stage 封顶 3');
    assert.notEqual(d.trip.cityId, 'kyoto', '不会因 deepen 而选非旧城 kyoto');
  }

  // 4) 只有一张旧城卡且已 ≥3 次，还有非旧城 deepen 和大量未去城 → revisit 仍选这张旧城（旧卡优先）
  const life4 = normalizeSecondLife(rawHomeChoice({
    cards: { 'city:newyork': 1 },
    visited: { newyork: { visits: 4, lastAt: 10 }, kyoto: { visits: 1, lastAt: 20 } },
  }));
  for (const seed of revisitSeeds.slice(0, 4)) {
    const d = depart(life4, seed);
    assert.equal(d.trip.cityId, 'newyork', '旧城全≥3 且仍有未去城 → revisit 分支仍旧城');
    assert.equal(d.trip.stage, 3);
  }

  // 不新增概率：规则常量仍是 30% 赴约 / 25% 重访（roll 分界不变）
  assert.equal(SL_RULES.promiseRouteChance, 0.30);
  assert.equal(SL_RULES.revisitRouteChance, 0.25);
  for (const seed of revisitSeeds) {
    const roll = _hashUnit(seed + ':route');
    assert.ok(roll >= SL_RULES.promiseRouteChance && roll < SL_RULES.promiseRouteChance + SL_RULES.revisitRouteChance, 'revisitSeeds 确实落在 25% 重访区间');
  }
});

test('V5.3 chooseTripCity：旧城优先不占 explore / promise / first 分支（新概率/新入口都无）', () => {
  const cards = { 'city:newyork': 1, 'city:berlin': 1 };

  // 1) explore 分支（roll ≥ 0.55）：旧卡不参与 → 仍挑没去过的城；不能是旧城（旧城都已 seed 为去过）
  const lifeExplore = normalizeSecondLife(rawHomeChoice({ cards, visited: {} }));
  assert.deepEqual(oldCityIdsOf(lifeExplore), ['newyork', 'berlin']);
  const unvisited = ALL_IDS.filter((id) => !(lifeExplore.visited[id] && lifeExplore.visited[id].visits > 0));
  for (const seed of exploreSeeds) {
    const d = depart(lifeExplore, seed);
    assert.equal(d.trip.cityId, pickByHash(unvisited, seed, 'city'), 'explore 分支仍按原逻辑从未去城里挑');
    assert.equal(oldCityIdsOf(lifeExplore).includes(d.trip.cityId), false, 'explore 不选旧城（旧城已算去过）');
    assert.equal(d.trip.stage, 1, 'explore 新城 stage 1');
  }
  // 对照旧逻辑参考：有旧卡但 explore 结果与参考 explore 一致（因 visited 种子只增加旧城为去过）
  for (const seed of exploreSeeds) {
    const life = normalizeSecondLife(rawHomeChoice({ cards, visited: { kyoto: { visits: 3, lastAt: 1 } } }));
    const d = depart(life, seed);
    assert.equal(d.trip.cityId, referenceChoose({ visited: life.visited, promises: life.promises, seed, first: false }));
  }

  // 2) promise 分支（roll < 0.30）：旧城存在也必须先赴约（路线语义不变）
  const promises = [{ id: 'pr-kyoto', text: '下次去京都，要在鸭川边好好等一场雨。', cityId: 'kyoto', at: T0 - 1 }];
  const lifePromise = normalizeSecondLife(rawHomeChoice({ cards, visited: {}, promises }));
  assert.deepEqual(oldCityIdsOf(lifePromise), ['newyork', 'berlin']);
  for (const seed of promiseSeeds) {
    const d = depart(lifePromise, seed);
    assert.equal(d.trip.cityId, 'kyoto', 'promise 分支优先赴约（不被旧城卡抢走）');
    assert.equal(d.trip.stage, 1);
    assert.deepEqual(d.gacha.cards, cards, '旧卡不动');
  }
  // 同一档 + roll 落在 revisit 区间（0.30–0.55）→ 才轮到旧城优先（仍不是 kyoto）
  for (const seed of revisitSeeds.slice(0, 4)) {
    const d = depart(lifePromise, seed);
    assert.ok(['newyork', 'berlin'].includes(d.trip.cityId), 'revisit 区间：旧城优先（不赴约），实际=' + d.trip.cityId);
    assert.equal(d.trip.cityId, pickByHash(['newyork', 'berlin'], seed, 'city'));
  }

  // 3) 首趟 starter 路线：旧卡（非 starter）不影响；全部 starter 都是旧卡时仍按原 starter 兜底，不选非 starter 旧卡
  const nonStarterCards = { 'city:queenstown': 1, 'city:newyork': 1 };
  const starters = SL_STARTER_CITIES.filter((id) => cityById(id));
  for (const seed of [...revisitSeeds.slice(0, 3), ...exploreSeeds.slice(0, 2)]) {
    const life = normalizeSecondLife(rawHomeChoice({ cards: nonStarterCards, stats: { trips: 0, returns: 0, postcards: 0 } }));
    const d = depart(life, seed);
    const fresh = starters.filter((id) => !(life.visited[id] && life.visited[id].visits > 0));
    assert.equal(d.trip.cityId, pickByHash(fresh, seed, 'starter'), '首趟仍从 starter（未去过的）里按原 hash 挑');
    assert.equal(SL_STARTER_CITIES.includes(d.trip.cityId), true);
    assert.equal(nonStarterCards['city:' + d.trip.cityId] === undefined, true, '首趟不会因旧卡选到非 starter');
    assert.equal(d.trip.stage, 1);
  }
  const allStarterCards = Object.fromEntries(starters.map((id) => ['city:' + id, 1]));
  allStarterCards['city:queenstown'] = 1;
  for (const seed of [...revisitSeeds.slice(0, 3), ...exploreSeeds.slice(0, 2)]) {
    const life = normalizeSecondLife(rawHomeChoice({ cards: allStarterCards, stats: { trips: 0, returns: 0, postcards: 0 } }));
    assert.equal(starters.every((id) => life.visited[id] && life.visited[id].visits === 1), true, '全部 starter 已由旧卡 seed 为去过');
    const d = depart(life, seed);
    assert.equal(SL_STARTER_CITIES.includes(d.trip.cityId), true, '首趟全部 starter 都去过 → 仍从 starter 池按原兜底挑');
    assert.equal(d.trip.cityId, pickByHash(starters, seed, 'starter'), 'starter 兜底池与原逻辑一致（旧卡不参与）');
    assert.notEqual(d.trip.cityId, 'queenstown', '首趟不选非 starter 旧卡');
    assert.equal(d.trip.stage, 2, 'starter 旧卡已 seed visits=1 → 原逻辑 priorVisits+1=2（不额外压制）');
  }
});
