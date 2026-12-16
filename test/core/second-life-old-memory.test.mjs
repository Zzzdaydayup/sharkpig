/**
 * test/core/second-life-old-memory.test.mjs —— Travel V6「旧卡整套退役」
 *
 * V5.3 的旧日旅行记忆机制在 V6 整套退役（素材/存档保留，不再参与逻辑）：
 *   · gacha.cards 里的旧城/旧友卡不再 seed visited/friends / keepsakes；
 *   · chooseTripCity 不再有 oldCityIds 旧城优先；重访分支回到原 deepen/unvisited 逻辑；
 *   · 不再有旧友重逢（返回到城不再用旧友卡覆盖 friend / metBefore / times）；
 *   · 旧 gacha.cards 原样保留；已有 visited/friends/keepsakes（过去真实记录）原样保留；
 *   · 当前线上 away 去 Queenstown（旧城卡之一）：V6 只按节奏迁移处理（已出门 ≥24h → 本拍归来），
 *     不会因旧卡补 visited、不会旧卡重游加成；归来 visited 只按正常 +1。
 *
 * 只测纯 core（不启宿主、不读写真实存档、不联网）；时间全部用固定毫秒戳伪造。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  emptySecondLife, normalizeSecondLife, tickSecondLife, SL_TIMING, SL_RULES, _hashUnit,
} from '../../core/second-life.js';
import { emptyGacha } from '../../core/second-life-gacha.js';
import { cloverIncomeFor } from '../../core/second-life-v6.js';
import { CITY_LIST } from '../../core/cities.js';

const T0 = 1_700_000_000_000;
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** 用户原始存档里的旧卡（旧 7 城 + 2 旧物；reykjavik ×2）。 */
const USER_CARDS = Object.freeze({
  'city:newyork': 1, 'city:berlin': 1, 'city:budapest': 1, 'city:queenstown': 1,
  'city:reykjavik': 2, 'city:perth': 1, 'city:asuncion': 1,
  'object:key': 1, 'object:postcard': 1,
});
const OLD_CITY_IDS = ['newyork', 'berlin', 'budapest', 'queenstown', 'reykjavik', 'perth', 'asuncion'];
const ALL_IDS = CITY_LIST.map((c) => c.id);

const clone = (v) => JSON.parse(JSON.stringify(v));
const deepFreeze = (o) => {
  if (o && typeof o === 'object') {
    for (const k of Object.keys(o)) deepFreeze(o[k]);
    Object.freeze(o);
  }
  return o;
};

/** 原始（未 normalize）life；默认带当前 rhythmVersion（除非明确传 legacy:true）。 */
function rawLife({ cards = {}, visited, friends, status, trip, stats, gacha = {}, legacy = false, nextEligibleAt, keepsakes } = {}) {
  const life = {
    ...emptySecondLife(),
    ...(visited !== undefined ? { visited: clone(visited) } : {}),
    ...(friends !== undefined ? { friends: clone(friends) } : {}),
    ...(keepsakes !== undefined ? { keepsakes: clone(keepsakes) } : {}),
    ...(status !== undefined ? { status } : {}),
    ...(trip !== undefined ? { trip: clone(trip) } : {}),
    ...(stats !== undefined ? { stats: clone(stats) } : {}),
    ...(nextEligibleAt !== undefined ? { nextEligibleAt } : {}),
    gacha: { ...emptyGacha(), stamps: 10, ...gacha, cards: { ...cards } },
  };
  if (legacy) delete life.rhythmVersion;
  return life;
}

const oldCityIdsIn = (life) => Object.keys(life.visited).filter((id) => OLD_CITY_IDS.includes(id));

/* ── 1. normalize：旧卡不再 seed 任何东西 ─────────────────────────────────── */

test('V6 normalize：旧城/旧友/旧物卡不 seed visited/friends/keepsakes；gacha.cards 原样保留；不增 stats、不动 trip/status；幂等', () => {
  const raw = rawLife({
    cards: { ...USER_CARDS, 'friend:grandma': 1, 'friend:pigeon': 1 },
    gacha: { stamps: 16, pulls: 10, srPity: 3, ssrPity: 20, guaranteed: true },
  });
  const frozen = deepFreeze(clone(raw));
  const n = normalizeSecondLife(frozen);
  assert.deepEqual(n.visited, {}, '旧城卡不再 seed visited');
  assert.deepEqual(n.friends, {}, '旧友卡不再 seed friends（本地/guest 都不 seed）');
  assert.deepEqual(n.keepsakes, {}, '旧物卡不 seed keepsakes');
  assert.deepEqual(n.gacha.cards, raw.gacha.cards, '旧 gacha.cards 原样保留（含次数）');
  assert.equal(n.gacha.stamps, 16);
  assert.equal(n.gacha.pulls, 10);
  assert.equal(n.gacha.srPity, 3);
  assert.equal(n.gacha.ssrPity, 20);
  assert.equal(n.gacha.guaranteed, true);
  assert.deepEqual(n.stats, { trips: 0, returns: 0, postcards: 0 }, '不因旧卡增加 stats');
  assert.equal(n.status, 'home');
  assert.equal(n.trip, null);
  assert.equal(n.rhythmVersion, SL_TIMING.rhythmVersion, '新档/当前档不触发迁移');
  assert.deepEqual(normalizeSecondLife(n), n, '幂等');

  // 旧卡为空/缺省：零变化（与没有旧卡的同一档一致）
  for (const cards of [{}, undefined]) {
    const noCardsRaw = rawLife({ gacha: { stamps: 16, pulls: 10 } });
    if (cards === undefined) delete noCardsRaw.gacha.cards;
    const z = normalizeSecondLife(noCardsRaw);
    assert.deepEqual(z.visited, {});
    assert.deepEqual(z.friends, {});
    assert.deepEqual(z.keepsakes, {});
    assert.deepEqual(z.gacha.cards, {});
    assert.equal(z.rhythmVersion, SL_TIMING.rhythmVersion);
  }
});

test('V6 normalize：已有真实 visited/friends/keepsakes 原样保留（旧数据不删）；旧卡不再补缺、不覆盖真实值', () => {
  const raw = rawLife({
    cards: { ...USER_CARDS, 'friend:grandma': 1 },
    gacha: { stamps: 16, pulls: 10 },
    visited: { chengdu: { visits: 4, lastAt: 123456 }, newyork: { visits: 2, lastAt: 777 } },
    friends: { grandma: { times: 4, metAt: 111, lastMetAt: 222, cityId: 'chengdu', placeName: '成都' } },
    keepsakes: { ticket: { placed: true, firstAt: 5, usedCount: 2 } },
    stats: { trips: 5, returns: 4, postcards: 2 },
  });
  const n = normalizeSecondLife(raw);
  assert.deepEqual(n.visited, {
    chengdu: { id: 'chengdu', visits: 4, lastAt: 123456 },
    newyork: { id: 'newyork', visits: 2, lastAt: 777 },
  }, '已有 visited 保留；旧卡未 seed 其它城（无 berlin/budapest/queenstown/...）');
  assert.deepEqual(Object.keys(n.visited).sort(), ['chengdu', 'newyork']);
  assert.deepEqual(Object.keys(n.friends), ['grandma'], '已有 friends 保留；没有从旧友卡补别的');
  assert.equal(n.friends.grandma.times, 4);
  assert.equal(n.friends.grandma.metAt, 111);
  assert.equal(n.friends.grandma.lastMetAt, 222);
  assert.deepEqual(Object.keys(n.keepsakes), ['ticket'], '已有 keepsakes 保留；旧物卡不进 keepsakes');
  assert.equal(n.keepsakes.ticket.placed, true);
  assert.equal(n.keepsakes.ticket.usedCount, 2);
  assert.deepEqual(n.stats, { trips: 5, returns: 4, postcards: 2 });
  assert.deepEqual(n.gacha.cards, raw.gacha.cards, '旧卡册原样');
  assert.deepEqual(normalizeSecondLife(n), n);
});

/* ── 2. 当前线上场景：away 56h Queenstown → 本拍正常归来（正常 visited +1），旧卡无特权 ── */

test('V6 当前线上场景：legacy away 56h Queenstown（旧城卡 + 旧友卡）→ 本拍归来、visited 只按正常规则 +1（旧卡不 seed 其它城、不旧卡加成）', () => {
  const startedAt = T0 - 56 * HOUR;
  const raw = rawLife({
    cards: { ...USER_CARDS, 'friend:grandma': 1 },
    gacha: { stamps: 16, pulls: 10 },
    legacy: true, // 旧档缺 rhythmVersion → tick 迁移
    status: 'away',
    awaySince: startedAt,
    trip: { cityId: 'queenstown', startedAt, dueAt: T0 + 8 * HOUR, stage: 1, seed: 'queenstown-live', takenFood: [], takenKeepsake: null },
    stats: { trips: 3, returns: 2, postcards: 3 },
    clovers: 2,
    // 用户已有真实记录：visited 9（含 queenstown 1 次）；friends/returns/postcards 原样
    visited: {
      queenstown: { visits: 1, lastAt: 500 },
      newyork: { visits: 2, lastAt: 600 },
      ...Object.fromEntries(CITY_LIST.map((c) => c.id).filter((id) => !['queenstown', 'newyork'].includes(id)).slice(0, 7).map((id, i) => [id, { visits: 1, lastAt: 700 + i }])),
    },
    friends: { grandma: { times: 2, metAt: 10, lastMetAt: 20, cityId: 'chengdu', placeName: '成都' } },
  });
  const frozen = deepFreeze(clone(raw));
  const n = normalizeSecondLife(frozen);
  // normalize：旧卡不补城、不补友；已有 9 个 visited 与 friends 保留；trip 原样（dueAt 按 V6 max 84h 夹）
  assert.equal(Object.keys(n.visited).length, 9, '仍只有原有 9 个 visited（不加旧卡 7 城）');
  assert.deepEqual(Object.keys(n.visited).sort(), Object.keys(raw.visited).sort());
  assert.deepEqual(n.friends.grandma && { times: n.friends.grandma.times, metAt: n.friends.grandma.metAt }, { times: 2, metAt: 10 });
  assert.equal(n.status, 'away');
  assert.equal(n.trip.cityId, 'queenstown');
  assert.equal(n.trip.startedAt, startedAt, '旧行程 startedAt 保留（不改历史）');
  assert.ok(n.trip.dueAt <= startedAt + SL_TIMING.maxTripMs + 1, '旧在途 dueAt 按 V6 max 84h 夹');
  assert.equal(n.rhythmVersion, 0, '旧档缺 rhythmVersion → 0（待迁移）');

  // 第一次 tick：迁移 + elapsed 56h ≥24h → 本拍归来
  const r = tickSecondLife({ secondLife: n, inventory: {} }, { now: T0, seed: 'migrate-q' });
  assert.equal(r.ok, true);
  assert.ok(r.events.includes('rhythm-migrated'), 'events 含 rhythm-migrated');
  assert.ok(r.events.includes('returned'), '已出门 ≥24h → 本拍归来');
  const life = r.secondLife;
  assert.equal(life.status, 'home');
  assert.equal(life.trip, null);
  assert.equal(life.rhythmVersion, SL_TIMING.rhythmVersion);
  assert.equal(life.returns.length, 1);
  assert.equal(life.returns[0].cityId, 'queenstown', 'latestReturn 皇后镇');
  assert.equal(life.returns[0].at, T0);
  assert.equal(life.returns[0].id, 'r-' + startedAt + '-queenstown', '归来 id 保留旧 trip.startedAt（不改历史）');
  assert.equal(life.returns[0].stage, 1, 'trip.stage 原样');
  // visited 只按正常 +1：queenstown 1 → 2；其它 8 城原样；旧卡没有 seed 的城一个都不多
  assert.deepEqual(life.visited.queenstown, { id: 'queenstown', visits: 2, lastAt: T0 }, '旧城重游计数仅来自正常归来 +1');
  assert.deepEqual(life.visited.newyork, { id: 'newyork', visits: 2, lastAt: 600 }, '已有真实 visited 保留');
  assert.equal(Object.keys(life.visited).length, 9, '旧卡不新增 visited 城');
  // 旧卡原样保留；旧友卡不再触发重逢：归来的 friend 走内容材料（不是旧友卡特权）；已有 friends 保留
  assert.deepEqual(life.gacha.cards, raw.gacha.cards, '旧 gacha.cards 原样保留、不消耗');
  assert.equal(Object.keys(life.gacha.cards).filter((k) => k.startsWith('city:')).length, 7);
  assert.equal(life.friends.grandma.times, 2, '旧友卡不再触发重逢 times+1');
  if (life.returns[0].friend) {
    // 本趟内容材料自带的本地朋友（若有）走原 metBefore/times 逻辑；不因旧友卡被强制 metBefore
    const fid = life.returns[0].friend.id;
    assert.equal(life.friends[fid].times, 1, '首次遇见 times=1（无旧友卡 seed 的 +1）');
    assert.equal(life.returns[0].friend.metBefore, false, '无旧友卡重逢：metBefore 按现有 friends 记录判断');
  }
  // 节奏：本轮休息 24–84h；无每趟 +10 邮票（此处还没接 album，stamps 不变）
  const gap = life.nextEligibleAt - T0;
  assert.ok(gap >= 24 * HOUR && gap <= 84 * HOUR, '休息 24–84h，实际=' + gap / HOUR + 'h');
  assert.equal(life.clovers, 3, '三叶草补到 3（既有）');
  assert.equal(life.cloverWallet, cloverIncomeFor('queenstown-live'), 'V6：归来 cloverWallet += 6..10（旧档缺省 0，此处由 seed 决定）');
  assert.ok(life.cloverWallet >= 6 && life.cloverWallet <= 10);
  // V6：无每趟 +10 邮票；只按本次新收录的明信片加邮票（旧档 returns 为空 → 本趟卡全是新卡）
  const albumStamps = life.album.cards.reduce((n, c) => n + ({ R: 1, SR: 2, SSR: 3 }[c.rarity] || 0), 0);
  assert.equal(life.gacha.stamps, 16 + albumStamps, 'stamps 16 + 新卡邮票；不再 +10');
  assert.ok(albumStamps > 0);
  assert.equal(life.stats.returns, 3, 'stats.returns 原 2 → 3');

  // 幂等：同一 now 再 tick 不再迁移/不再归来/不重复 visited
  const again = tickSecondLife({ secondLife: deepFreeze(clone(life)), inventory: {} }, { now: T0, seed: 'dupe' });
  assert.equal(again.changed, false);
  assert.deepEqual(again.events, []);
  assert.equal(again.secondLife.returns.length, 1);
  assert.equal(again.secondLife.visited.queenstown.visits, 2);
});

/* ── 3. chooseTripCity：没有 oldCityIds 优先；重访分支回归原逻辑 ─────────────── */

function seedsIn(lo, hi, n, tag = 'v6-old') {
  const out = [];
  for (let i = 0; out.length < n && i < 50000; i++) {
    const seed = tag + '-' + i;
    const r = _hashUnit(seed + ':route');
    if (r >= lo && r < hi) out.push(seed);
  }
  if (out.length < n) throw new Error('没找到足够 seeds');
  return out;
}
const revisitSeeds = seedsIn(SL_RULES.promiseRouteChance, SL_RULES.promiseRouteChance + SL_RULES.revisitRouteChance, 8, 'v6-old-revisit');

function pickByHash(pool, seed, salt) {
  let best = null;
  for (const id of pool) {
    const score = _hashUnit(String(seed) + ':' + salt + ':' + String(id));
    if (!best || score < best.score || (score === best.score && String(id) < String(best.id))) best = { id: String(id), score };
  }
  return best ? best.id : '';
}

test('V6 chooseTripCity：旧城卡不再优先；revisit 分支按原 deepen 逻辑（旧卡城市即使已 visited 也不是旧城特权）', () => {
  // 已有 visited：kyoto 1 / chengdu 2（普通 deepen）；旧卡 city:newyork/berlin（不再 seed → 不算 visited）
  const raw = rawLife({
    cards: { 'city:newyork': 1, 'city:berlin': 1, 'city:queenstown': 1 },
    visited: { kyoto: { visits: 1, lastAt: 1 }, chengdu: { visits: 2, lastAt: 2 } },
    status: 'home',
    stats: { trips: 2, returns: 2, postcards: 0 },
    nextEligibleAt: T0,
  });
  const life = normalizeSecondLife(raw);
  assert.deepEqual(Object.keys(life.visited).sort(), ['chengdu', 'kyoto'], '旧城卡不 seed visited');
  const deepen = ['kyoto', 'chengdu'];
  for (const seed of revisitSeeds) {
    const r = tickSecondLife({ secondLife: deepFreeze(clone(life)), inventory: {} }, { now: T0, seed });
    assert.ok(r.events.includes('departed'));
    const city = r.secondLife.trip.cityId;
    assert.ok(deepen.includes(city), 'revisit 分支应从普通 deepen（kyoto/chengdu）挑，实际=' + city);
    assert.equal(city, pickByHash(deepen, seed, 'city'), '按原 hash/盐在 deepen 里选');
    assert.equal(OLD_CITY_IDS.includes(city), false, '不会因旧城卡选到 newyork/berlin/queenstown');
    assert.deepEqual(r.secondLife.gacha.cards, raw.gacha.cards, '旧卡不消耗');
  }

  // 旧卡城市若本来就真实 visited（过去去过、保留数据）：它按普通到访深度参与，不享受额外优先
  const raw2 = rawLife({
    cards: { 'city:newyork': 1, 'city:berlin': 1 },
    visited: { newyork: { visits: 3, lastAt: 10 }, berlin: { visits: 4, lastAt: 20 }, kyoto: { visits: 1, lastAt: 30 } },
    status: 'home',
    stats: { trips: 6, returns: 6, postcards: 0 },
    nextEligibleAt: T0,
  });
  const life2 = normalizeSecondLife(raw2);
  // 原逻辑：deepen = [kyoto]（visits<3）→ 即使旧城 newyork/berlin 存在，也选 deepen 的 kyoto
  for (const seed of revisitSeeds.slice(0, 4)) {
    const r = tickSecondLife({ secondLife: deepFreeze(clone(life2)), inventory: {} }, { now: T0, seed });
    assert.equal(r.secondLife.trip.cityId, 'kyoto', '旧城已 visited 但不享优先：revisit 仍按原 deepen 选 kyoto');
  }
});
