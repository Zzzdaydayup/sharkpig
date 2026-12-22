/**
 * test/core/second-life-v6.test.mjs —— Travel V6 核心整合专测
 *
 * 覆盖：V6 节奏（首趟 10–15m / 在外 20–40m；常规 24–84h 50/30/20；休息同分布 24–84h；max 84h）；
 * 节奏迁移（旧 home 重排、旧 away <24h 延到 start+24h、≥24h 本拍归来、>84h 本拍归来、幂等）；
 * 当前用户场景（计划 56h 但只出门 23.2h → 到 start+24h 才归；旧 returns seed album/journal 无邮票）；
 * 100 城主卡；bento/camera/lantern/charm 与 trip.pack 重载保留；album 唯一+复本+邮票；journal 便签 reply。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  emptySecondLife, normalizeSecondLife, tickSecondLife,
  SL_TIMING, SL_RULES,
} from '../../core/second-life.js';
import { secondLifeView } from '../../core/second-life-view.js';
import {
  emptyPack, normalizePack, bentoDurationMs, cloverIncomeFor,
  buildReturnCards, mergeCardsIntoAlbum, emptyAlbum, albumCityCount, seedAlbumFromReturns,
  setJournalNote, emptyJournal, buildJournalEntry, ALBUM_CITY_IDS,
} from '../../core/second-life-v6.js';
import { emptyGacha } from '../../core/second-life-gacha.js';
import { CITY_LIST, cityById } from '../../core/cities.js';
import { SL_FRIENDS } from '../../core/second-life-content.js';

const T0 = 1_700_000_000_000;
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

const clone = (v) => JSON.parse(JSON.stringify(v));
const stampOf = (rarity) => ({ R: 1, SR: 2, SSR: 3 }[rarity] || 0);
const albumStampsOf = (album) => (album && Array.isArray(album.cards) ? album.cards : [])
  .reduce((n, c) => n + stampOf(c.rarity), 0);

const USER_CARDS = {
  'city:newyork': 1, 'city:berlin': 1, 'city:budapest': 1, 'city:queenstown': 1,
  'city:reykjavik': 2, 'city:perth': 1, 'city:asuncion': 1,
  'object:key': 1, 'object:postcard': 1,
};

/** 一条旧 returns 记录（供 album/journal seed）：给 friend/keepsake 让每趟 2–3 张卡。 */
function oldReturn({ id, at, cityId, stage = 1, friendId = null, objectId = 'ticket' }) {
  const city = cityById(cityId);
  return {
    id, at, cityId, cityName: city.name, stage, seen: true,
    title: city.name + ' · 第 ' + stage + ' 次',
    lines: ['旧句子一：' + city.name + '。', '旧句子二：' + city.name + '。'],
    note: '旧便条：在' + city.name + '转了一圈。', noteSource: 'template',
    photo: { src: '/sharkpig-games/travel/photo/' + cityId + '.jpg', alt: city.name, filter: 'warm', tilt: 0, caption: city.name },
    friend: friendId ? { id: friendId, name: SL_FRIENDS[friendId].name, role: SL_FRIENDS[friendId].role, image: '', metBefore: false } : null,
    guest: null,
    keepsake: objectId ? { id: objectId, name: objectId, image: '', note: '', fromCity: city.name, isNew: false } : null,
    change: null, promise: null, voicePending: false,
  };
}

function legacyAway({ startedAt, dueAt, cityId = 'queenstown', seed = 'legacy-seed', stage = 1, over = {} } = {}) {
  const raw = {
    ...emptySecondLife(),
    ...over,
    status: 'away',
    awaySince: startedAt,
    trip: { cityId, startedAt, dueAt, stage, seed },
    stats: { trips: 1, returns: 0, postcards: 0 },
  };
  delete raw.rhythmVersion;
  // 模拟 V5 旧档：缺 album/journal/pack 字段（若 over 没显式给）→ normalize 才从旧 returns seed
  for (const k of ['album', 'journal', 'pack']) {
    if (!Object.prototype.hasOwnProperty.call(over || {}, k)) delete raw[k];
  }
  return raw;
}

/** 让一个已 home 的 life 在 T0 排期、在排期点出发（带当前版本，不触发迁移）。 */
function firstDepartFromFresh(seed = 'v6-first') {
  let r = tickSecondLife({ secondLife: emptySecondLife(), inventory: {} }, { now: T0, seed: 'plan' });
  assert.ok(r.events.includes('scheduled'));
  const t1 = r.secondLife.nextEligibleAt;
  r = tickSecondLife({ secondLife: r.secondLife, inventory: {} }, { now: t1, seed });
  assert.ok(r.events.includes('departed'));
  return { life: r.secondLife, trip: r.secondLife.trip };
}

/* ══════════════════════════════════════════════════════════════════════════ */

test('V6 节奏常量：首趟 10–15m / 20–40m；常规+休息同分布 24–36/36–60/60–84h 50/30/20（期望 43.8h）；max 84h；rhythmVersion=3', () => {
  assert.equal(SL_TIMING.rhythmVersion, 3);
  assert.equal(SL_TIMING.firstDepartMinMs, 10 * MIN);
  assert.equal(SL_TIMING.firstDepartMaxMs, 15 * MIN);
  assert.equal(SL_TIMING.firstTripMinMs, 20 * MIN);
  assert.equal(SL_TIMING.firstTripMaxMs, 40 * MIN);
  assert.equal(SL_TIMING.restMinMs, 24 * HOUR);
  assert.equal(SL_TIMING.restMaxMs, 84 * HOUR);
  assert.equal(SL_TIMING.maxTripMs, 84 * HOUR);
  assert.equal(SL_TIMING.postcardMinFraction, 0.35);
  assert.equal(SL_TIMING.postcardMaxFraction, 0.55);
  assert.equal(SL_TIMING.noticeTtlMs, 10 * MIN);
  const expected = [[24 * HOUR, 36 * HOUR, 0.50], [36 * HOUR, 60 * HOUR, 0.30], [60 * HOUR, 84 * HOUR, 0.20]];
  assert.deepEqual(SL_TIMING.laterTripBuckets.map((b) => [b.minMs, b.maxMs, b.weight]), expected);
  assert.deepEqual(SL_TIMING.restBuckets.map((b) => [b.minMs, b.maxMs, b.weight]), expected);
  const mean = expected.reduce((n, [lo, hi, w]) => n + ((lo + hi) / 2) * w, 0);
  assert.equal(mean, 43.8 * HOUR, '期望单趟/单次休息 43.8h → 长期约 1.92 趟/周、在家 50%');
  assert.equal(expected.reduce((n, [, , w]) => n + w, 0), 1);

  // empty 默认当前版本；旧档缺省/显式坏值 → 0；已有正版本保留；空/坏输入按新档
  const e = emptySecondLife();
  assert.equal(e.rhythmVersion, 3);
  assert.deepEqual(e.album, { cards: [], copies: {} });
  assert.deepEqual(e.journal, { entries: [] });
  assert.equal(e.cloverWallet, 0);
  assert.deepEqual(e.pack, { bento: null, tool: null, charm: null });
  assert.deepEqual(e.capsules.owned, {});
  for (const raw of [undefined, null, 42, 'x', [], true, {}, { status: 'away' }, { secondLife: 'x' }]) {
    assert.equal(normalizeSecondLife(raw).rhythmVersion, 3, '空/坏输入按新档当前版本: ' + String(raw));
  }
  const old = { ...clone(e), stats: { trips: 2, returns: 2, postcards: 0 }, nextEligibleAt: T0 - 1 };
  delete old.rhythmVersion;
  assert.equal(normalizeSecondLife(old).rhythmVersion, 0, '旧档缺 rhythmVersion → 0');
  assert.equal(normalizeSecondLife({ ...clone(e), rhythmVersion: 0 }).rhythmVersion, 0);
  assert.equal(normalizeSecondLife({ ...clone(e), rhythmVersion: 'bad' }).rhythmVersion, 0);
  assert.equal(normalizeSecondLife({ ...clone(e), rhythmVersion: 1 }).rhythmVersion, 1, '已有版本保留');
  assert.equal(normalizeSecondLife({ ...clone(e), rhythmVersion: 2 }).rhythmVersion, 2);
  assert.equal(normalizeSecondLife(e).rhythmVersion, 3);
  // 不投影 UI
  const v = secondLifeView({ secondLife: e, inventory: {} }, T0);
  assert.equal(Object.hasOwn(v, 'rhythmVersion'), false);
  assert.equal(JSON.stringify(v).includes('rhythmVersion'), false);
  assert.equal(v.album.total, 0);
  assert.equal(v.album.cityCount, 0);
  assert.equal(v.album.cityMax, 100);
  assert.equal(v.cloverWallet, 0);
  assert.deepEqual(v.shop.pack, { bento: null, tool: null, charm: null });
  assert.equal(v.shop.wallet, 0);
  assert.equal(v.shop.items.length, 5);
  assert.deepEqual(v.capsules.bonds, {});
});

test('V6 迁移旧 home：缺版本 → 本拍不出门，重排 now+休息分布（trips>0）/首趟 10–15m（trips=0）；事件/幂等；到点才出门', () => {
  // 旧 home（trips=2，nextEligibleAt 已过）→ 不立刻出门，重排 24–84h
  const raw = { ...clone(emptySecondLife()), stats: { trips: 2, returns: 2, postcards: 0 }, nextEligibleAt: T0 - 1000 };
  delete raw.rhythmVersion;
  const n = normalizeSecondLife(raw);
  assert.equal(n.rhythmVersion, 0);
  const r = tickSecondLife({ secondLife: n, inventory: {} }, { now: T0, seed: 'mig-home' });
  assert.equal(r.changed, true);
  assert.ok(r.events.includes('rhythm-migrated'), 'events 含 rhythm-migrated');
  assert.ok(r.events.includes('scheduled'), 'home 重排 → scheduled');
  assert.equal(r.events.includes('departed'), false, '迁移本拍不出门');
  assert.equal(r.secondLife.status, 'home');
  assert.equal(r.secondLife.rhythmVersion, 3);
  const gap = r.secondLife.nextEligibleAt - T0;
  assert.ok(gap >= 24 * HOUR && gap <= 84 * HOUR, '重排 now+24–84h，实际=' + gap / HOUR + 'h');
  assert.equal(r.secondLife.stats.trips, 2, '不重置/不改历史 stats');
  // 幂等：同一 now 再 tick 不再迁移/不再重排
  const r2 = tickSecondLife({ secondLife: r.secondLife, inventory: {} }, { now: T0, seed: 'mig-home' });
  assert.equal(r2.changed, false);
  assert.deepEqual(r2.events, []);
  assert.equal(r2.secondLife.nextEligibleAt, r.secondLife.nextEligibleAt);
  // 到点前一拍仍在家；到点才出门
  const early = tickSecondLife({ secondLife: r.secondLife, inventory: {} }, { now: r.secondLife.nextEligibleAt - 1, seed: 'early' });
  assert.equal(early.changed, false);
  assert.equal(early.secondLife.status, 'home');
  const go = tickSecondLife({ secondLife: r.secondLife, inventory: {} }, { now: r.secondLife.nextEligibleAt, seed: 'go' });
  assert.ok(go.events.includes('departed'));
  assert.ok(go.secondLife.trip.dueAt - go.secondLife.trip.startedAt >= 24 * HOUR, '常规后续趟 24–84h');
  assert.ok(go.secondLife.trip.dueAt - go.secondLife.trip.startedAt <= 84 * HOUR);

  // 旧 home 首趟（trips=0）→ 重排 now+10–15m；本拍不出门；到点出门首趟 20–40m
  const rawFirst = { ...clone(emptySecondLife()), stats: { trips: 0, returns: 0, postcards: 0 }, nextEligibleAt: T0 - 1 };
  delete rawFirst.rhythmVersion;
  const f = tickSecondLife({ secondLife: normalizeSecondLife(rawFirst), inventory: {} }, { now: T0, seed: 'mig-first' });
  assert.ok(f.events.includes('rhythm-migrated'));
  assert.ok(f.events.includes('scheduled'));
  assert.equal(f.events.includes('departed'), false);
  assert.equal(f.secondLife.status, 'home');
  const fgap = f.secondLife.nextEligibleAt - T0;
  assert.ok(fgap >= 10 * MIN && fgap <= 15 * MIN, '首趟重排 10–15m，实际=' + fgap / MIN + 'm');
  const fgo = tickSecondLife({ secondLife: f.secondLife, inventory: {} }, { now: f.secondLife.nextEligibleAt, seed: 'mig-first-go' });
  assert.ok(fgo.events.includes('departed'));
  const fdur = fgo.secondLife.trip.dueAt - fgo.secondLife.trip.startedAt;
  assert.ok(fdur >= 20 * MIN && fdur <= 40 * MIN, '首趟仍 20–40m；实际=' + fdur / MIN + 'm');
});

test('V6 迁移旧 away <24h：延到 startedAt+24h（本拍不归；当前用户 23.2h Queenstown 场景）；到 start+24h+1000 归来；旧 returns seed 无邮票 + 新卡才加邮票', () => {
  const startedAt = T0 - Math.round(23.2 * HOUR); // 已出门 23.2h（当前用户：计划 56h，但只出门了 23.2h）
  const oldReturns = [
    oldReturn({ id: 'r-old-kyoto', at: T0 - 10 * DAY, cityId: 'kyoto', friendId: 'tea_owner', objectId: 'ticket' }),
    oldReturn({ id: 'r-old-lisbon', at: T0 - 8 * DAY, cityId: 'lisbon', friendId: 'tram_cat', objectId: 'ticket' }),
  ];
  const visited = Object.fromEntries(CITY_LIST.slice(0, 7).map((c, i) => [c.id, { visits: 1, lastAt: 100 + i }]));
  visited.queenstown = { visits: 1, lastAt: 500 };
  const raw = legacyAway({
    startedAt, dueAt: startedAt + 56 * HOUR, cityId: 'queenstown', stage: 1, seed: 'queenstown-live',
    over: {
      returns: oldReturns,
      visited,
      friends: { grandma: { times: 2, metAt: 10, lastMetAt: 20, cityId: 'chengdu', placeName: '成都' } },
      gacha: { ...emptyGacha(), stamps: 16, pulls: 10, cards: { ...USER_CARDS } },
      stats: { trips: 3, returns: 2, postcards: 3 },
      clovers: 2,
      capsules: { ...emptySecondLife().capsules, owned: { cloud: 2, stamp: 1 } },
    },
  });
  const n = normalizeSecondLife(raw);
  assert.equal(n.rhythmVersion, 0);
  assert.equal(n.status, 'away');
  assert.equal(n.trip.cityId, 'queenstown');
  assert.equal(n.trip.startedAt, startedAt, '保留旧 trip.startedAt');
  assert.ok(n.trip.dueAt <= startedAt + 84 * HOUR + 1, '旧 trip 先按 max 84h 夹');
  // 旧 returns seed album/journal，但不给邮票（stamps 仍 16）
  assert.equal(n.gacha.stamps, 16, '旧 returns seed album 不给邮票');
  const seededAlbumCount = n.album.cards.length;
  assert.ok(seededAlbumCount >= 5, '旧 returns（京都/里斯本+同行+纪念物）seed album');
  assert.equal(n.album.copies['o:ticket'], 1, '两趟旧 return 都带 ticket → 旧 seed 计入复本 copies=1');
  assert.equal(n.journal.entries.length, 2, '旧 returns → 2 页手账');
  assert.ok(n.journal.entries[0].at > n.journal.entries[1].at, '手账 at 倒序');
  assert.equal(n.journal.entries.some((e) => e.userNote || e.reply), false, '旧手账无 userNote/reply');
  assert.equal(n.album.cards.every((c) => !String(c.id).startsWith('old:')), true, '不生成旧日卡');
  assert.equal(Object.keys(n.visited).length, 8, '旧卡不 seed visited（原 8 城）');

  // 第一次 tick（now=T0，已出门 23.2h <24h）→ 迁移：不归；dueAt 延到 startedAt+24h；postcardAt 夹到 due 前
  const r1 = tickSecondLife({ secondLife: n, inventory: {} }, { now: T0, seed: 'mig-q' });
  assert.equal(r1.changed, true);
  assert.ok(r1.events.includes('rhythm-migrated'));
  assert.equal(r1.events.includes('returned'), false, '已出门 <24h → 本拍不归');
  assert.equal(r1.secondLife.status, 'away');
  assert.equal(r1.secondLife.rhythmVersion, 3);
  assert.equal(r1.secondLife.trip.cityId, 'queenstown');
  assert.equal(r1.secondLife.trip.dueAt, startedAt + 24 * HOUR, 'dueAt = startedAt+24h');
  assert.ok(r1.secondLife.trip.postcardAt >= startedAt + 1 && r1.secondLife.trip.postcardAt <= r1.secondLife.trip.dueAt - 1, 'postcardAt 夹到 due 前');
  assert.equal(r1.secondLife.gacha.stamps, 16, '迁移本身不加邮票');
  assert.equal(r1.secondLife.visited.queenstown.visits, 1, '迁移本身不改 visited');
  assert.equal(r1.secondLife.returns.length, 2, '迁移本身不产生归来');
  // 同一 now 再 tick 不重复迁移/不出发/不归来
  const rIdem = tickSecondLife({ secondLife: r1.secondLife, inventory: {} }, { now: T0, seed: 'mig-q' });
  assert.equal(rIdem.changed, false);
  assert.deepEqual(rIdem.events, []);

  // 到 start+24h+1000：本拍归来；最新 return 皇后镇；visited 正常 1→2；旧卡/旧城无特权；album 旧 seed+本次新卡；只新卡加邮票
  const returnAt = startedAt + 24 * HOUR + 1000;
  const r2 = tickSecondLife({ secondLife: r1.secondLife, inventory: {} }, { now: returnAt, seed: 'mig-q-return' });
  assert.ok(r2.events.includes('returned'));
  const life = r2.secondLife;
  assert.equal(life.status, 'home');
  assert.equal(life.rhythmVersion, 3);
  assert.equal(life.latestReturn, undefined); // 状态层没有 latestReturn，视图才有
  assert.equal(life.returns.length, 3, '旧 2 趟 + 本趟');
  assert.equal(life.returns[0].cityId, 'queenstown', '最新 return 皇后镇');
  assert.equal(life.returns[0].at, returnAt);
  assert.equal(life.returns[0].id, 'r-' + startedAt + '-queenstown', '归来 id 保留旧 trip.startedAt（历史）');
  assert.deepEqual(life.visited.queenstown, { id: 'queenstown', visits: 2, lastAt: returnAt }, 'visited 只按正常 +1');
  assert.equal(Object.keys(life.visited).length, 8, '旧卡没有 seed 其它城');
  assert.equal(life.gacha.cards['city:berlin'], 1, '旧 gacha.cards 原样保留');
  assert.equal(life.friends.grandma.times, 2, '旧友卡不再重新触发重逢');
  // album：旧 seed + 本趟新卡（同 id 复本正常）；只新卡加邮票
  const album0 = n.album;
  const newCardIds = life.album.cards.filter((c) => !album0.cards.some((x) => x.id === c.id)).map((c) => c.id);
  const newStamps = life.album.cards.filter((c) => newCardIds.includes(c.id)).reduce((sum, c) => sum + stampOf(c.rarity), 0);
  assert.ok(newCardIds.length >= 1, '本趟至少新增主城市卡');
  assert.equal(life.gacha.stamps, 16 + newStamps, 'V6：16 + 本趟新卡邮票（无 +10；旧 seed 不计）');
  assert.ok(life.gacha.stamps < 26, '验证没有旧 +10');
  // 复本：album 唯一卡不重复；ticket 旧 seed copies=1；本趟新卡中若同 id 已存在 → copies 增加
  assert.equal(new Set(life.album.cards.map((c) => c.id)).size, life.album.cards.length, 'album 唯一收录');
  assert.ok(life.album.copies['o:ticket'] >= 1, '旧复本保留');
  // journal：本趟 prepend，共 3 页，at 倒序；cardIds=本趟新卡；旧页保留无便签
  assert.equal(life.journal.entries.length, 3);
  assert.equal(life.journal.entries[0].cityId, 'queenstown');
  assert.equal(life.journal.entries[0].id, 'j:' + life.returns[0].id);
  assert.deepEqual([...life.journal.entries[0].cardIds].sort(), [...newCardIds].sort(), '新页 cardIds = 本趟新卡');
  assert.equal(life.journal.entries[0].reply, undefined);
  assert.equal(life.journal.entries[2].id, 'j:r-old-kyoto', '旧页仍在（at 倒序：新→旧 lisbon→kyoto）');
  // 归来奖励：clovers 补 3；cloverWallet += 6..10；rest 24–84h；view 字段齐全
  assert.equal(life.clovers, 3);
  assert.equal(life.cloverWallet, cloverIncomeFor('queenstown-live'), 'V6：归来 cloverWallet += 6..10');
  assert.ok(life.cloverWallet >= 6 && life.cloverWallet <= 10);
  const restGap = life.nextEligibleAt - returnAt;
  assert.ok(restGap >= 24 * HOUR && restGap <= 84 * HOUR, '归来休息 24–84h，实际=' + restGap / HOUR + 'h');
  const v = secondLifeView({ secondLife: life, inventory: {} }, returnAt + 1);
  assert.equal(v.latestReturn.cityId, 'queenstown');
  assert.equal(v.album.total, life.album.cards.length);
  assert.equal(v.album.cityMax, 100);
  assert.ok(v.album.cityCount >= 3, 'album.cityCount = kind=city 去重 cityId 数');
  assert.equal(v.album.cityCount, new Set(life.album.cards.filter((c) => c.kind === 'city').map((c) => c.cityId)).size);
  assert.equal(v.journal.entries.length, 3);
  assert.equal(v.cloverWallet, life.cloverWallet);
  assert.equal(v.shop.wallet, life.cloverWallet);
  assert.deepEqual(v.capsules.bonds, { cloud: 2, stamp: 1 }, 'V6 羁绊：2 份→熟悉(2)，1 份→初见(1)');
  assert.equal(v.capsules.bondNames.cloud, '熟悉');
  assert.equal(v.capsules.bondNames.stamp, '初见');
  // 幂等
  const r3 = tickSecondLife({ secondLife: life, inventory: {} }, { now: returnAt, seed: 'dup' });
  assert.equal(r3.changed, false);
  assert.equal(r3.secondLife.returns.length, 3);
  assert.equal(r3.secondLife.gacha.stamps, life.gacha.stamps);
});

test('V6 迁移旧 away：已出门 ≥24h（30h）→ 本拍归来；>84h（100h）→ normalize 夹 84h 已过期 → 本拍归来；rest 24–84h', () => {
  // 30h：旧 dueAt 还在未来（start+56h）→ 迁移把 dueAt 收到 now → 本拍归来
  const started30 = T0 - 30 * HOUR;
  const n30 = normalizeSecondLife(legacyAway({ startedAt: started30, dueAt: started30 + 56 * HOUR, cityId: 'berlin', seed: 'm30' }));
  assert.equal(n30.trip.dueAt, started30 + 56 * HOUR, '56h ≤84h 不被 max 夹');
  const r30 = tickSecondLife({ secondLife: n30, inventory: {} }, { now: T0, seed: 'm30-go' });
  assert.ok(r30.events.includes('rhythm-migrated'));
  assert.ok(r30.events.includes('returned'), '已出门 ≥24h → 本拍归来（不等旧 56h dueAt）');
  assert.equal(r30.secondLife.status, 'home');
  assert.equal(r30.secondLife.returns[0].cityId, 'berlin');
  assert.equal(r30.secondLife.returns[0].at, T0);
  const gap30 = r30.secondLife.nextEligibleAt - T0;
  assert.ok(gap30 >= 24 * HOUR && gap30 <= 84 * HOUR);

  // 100h：normalize 先夹 dueAt 到 start+84h（已过去）→ 本拍归来
  const started100 = T0 - 100 * HOUR;
  const n100 = normalizeSecondLife(legacyAway({ startedAt: started100, dueAt: started100 + 120 * HOUR, cityId: 'lisbon', seed: 'm100' }));
  assert.equal(n100.trip.dueAt, started100 + 84 * HOUR, 'normalize 夹到 start+84h');
  const r100 = tickSecondLife({ secondLife: n100, inventory: {} }, { now: T0, seed: 'm100-go' });
  assert.ok(r100.events.includes('rhythm-migrated'));
  assert.ok(r100.events.includes('returned'));
  assert.equal(r100.secondLife.status, 'home');
  assert.equal(r100.secondLife.returns[0].cityId, 'lisbon');
  assert.ok(r100.secondLife.nextEligibleAt - T0 >= 24 * HOUR);
  assert.ok(r100.secondLife.nextEligibleAt - T0 <= 84 * HOUR);
});

test('V6 新节奏：首趟 10–15m 后出发、20–40m 在外；后续 60 个 seed 全部落 24–36/36–60/60–84h 且三档都有；归来休息同分布 24–84h；max 84h', () => {
  const first = firstDepartFromFresh('rhythm-first');
  const fdur = first.trip.dueAt - first.trip.startedAt;
  assert.ok(fdur >= 20 * MIN && fdur <= 40 * MIN, '首趟在外 20–40m');
  assert.equal(first.life.nextEligibleAt, 0, '在途 nextEligibleAt=0');
  // 归来 → 休息 24–84h（三档之一）
  const back = tickSecondLife({ secondLife: first.life, inventory: {} }, { now: first.trip.dueAt, seed: 'rhythm-back' });
  assert.ok(back.events.includes('returned'));
  const home1 = back.secondLife;
  const rest1 = home1.nextEligibleAt - first.trip.dueAt;
  const inBucket = (ms, b) => ms >= b.minMs && ms < b.maxMs;
  assert.ok(rest1 >= 24 * HOUR && rest1 <= 84 * HOUR, '首趟归来休息 24–84h');
  assert.ok(SL_TIMING.restBuckets.some((b) => inBucket(rest1, b)), '休息落在三档之一');
  // 60 个 seed 的后续行程时长
  const durCount = [0, 0, 0];
  const durs = [];
  for (let i = 0; i < 60; i++) {
    const r = tickSecondLife({ secondLife: home1, inventory: {} }, { now: home1.nextEligibleAt, seed: 'later-v6-' + i });
    assert.ok(r.events.includes('departed'));
    const d = r.secondLife.trip.dueAt - r.secondLife.trip.startedAt;
    durs.push(d);
    assert.ok(d >= 24 * HOUR && d <= 84 * HOUR, '后续 24–84h，实际=' + d / HOUR);
    assert.ok(d <= SL_TIMING.maxTripMs);
    const bi = SL_TIMING.laterTripBuckets.findIndex((b) => inBucket(d, b));
    assert.ok(bi >= 0, '时长落在三档之一: ' + d / HOUR);
    durCount[bi] += 1;
    // 后续 stage/城市等照常；旧卡不参与
    assert.ok(CITY_LIST.some((c) => c.id === r.secondLife.trip.cityId));
  }
  assert.ok(durCount.every((n) => n > 0), '三个时长档都应出现: ' + JSON.stringify(durCount));
  assert.ok(durCount[0] > durCount[2], '50% 档应明显多于 20% 档: ' + JSON.stringify(durCount));
  const meanDur = durs.reduce((a, b) => a + b, 0) / durs.length;
  assert.ok(meanDur > 36 * HOUR && meanDur < 52 * HOUR, '60 seed 平均应接近 43.8h，实际=' + (meanDur / HOUR).toFixed(2) + 'h');

  // 60 个 seed 的休息分布（每次一趟短模拟：排期 → 出发 → 到点归来）
  const restCount = [0, 0, 0];
  const rests = [];
  for (let i = 0; i < 60; i++) {
    let r = tickSecondLife({ secondLife: emptySecondLife(), inventory: {} }, { now: T0, seed: 'r-plan-' + i });
    r = tickSecondLife({ secondLife: r.secondLife, inventory: {} }, { now: r.secondLife.nextEligibleAt, seed: 'rest-v6-' + i });
    assert.ok(r.events.includes('departed'));
    const trip = r.secondLife.trip;
    const rr = tickSecondLife({ secondLife: r.secondLife, inventory: {} }, { now: trip.dueAt, seed: 'rest-back-' + i });
    assert.ok(rr.events.includes('returned'));
    const gap = rr.secondLife.nextEligibleAt - trip.dueAt;
    rests.push(gap);
    assert.ok(gap >= 24 * HOUR && gap <= 84 * HOUR, '休息 24–84h，实际=' + gap / HOUR);
    const bi = SL_TIMING.restBuckets.findIndex((b) => inBucket(gap, b));
    assert.ok(bi >= 0, '休息落在三档之一: ' + gap / HOUR);
    restCount[bi] += 1;
  }
  assert.ok(restCount.every((n) => n > 0), '休息三档都应出现: ' + JSON.stringify(restCount));
  assert.ok(restCount[0] > restCount[2], '休息 50% 档应多于 20% 档');
  const meanRest = rests.reduce((a, b) => a + b, 0) / rests.length;
  assert.ok(meanRest > 36 * HOUR && meanRest < 52 * HOUR, '60 seed 平均休息接近 43.8h，实际=' + (meanRest / HOUR).toFixed(2) + 'h');
});

test('V6 bento/camera/lantern/charm：首趟 20–40m 不受便当；常规便当覆盖时长（均匀 24–36 / 60–84h）；trip.pack 随行且重载保留；相机/提灯/护身符生效', () => {
  // 1) 首趟带齐：便当不影响首趟时长；相机+护身符+提灯生效；出发清 life.pack；trip.pack 快照
  const raw = emptySecondLife();
  raw.pack = { bento: 'bento_short', tool: 'camera', charm: 'charm' };
  let r = tickSecondLife({ secondLife: raw, inventory: {} }, { now: T0, seed: 'pack-plan' });
  assert.ok(r.events.includes('scheduled'));
  assert.equal(r.secondLife.pack.bento, 'bento_short', '排期期间行囊还在');
  r = tickSecondLife({ secondLife: r.secondLife, inventory: {} }, { now: r.secondLife.nextEligibleAt, seed: 'pack-first' });
  assert.ok(r.events.includes('departed'));
  const trip1 = r.secondLife.trip;
  const firstDur = trip1.dueAt - trip1.startedAt;
  assert.ok(firstDur >= 20 * MIN && firstDur <= 40 * MIN, '首趟 20–40m 不受便当影响');
  assert.notEqual(firstDur, bentoDurationMs('bento_short', 'pack-first'), '首趟不按便当短档 24–36h');
  assert.deepEqual(r.secondLife.pack, { bento: null, tool: null, charm: null }, '出发清空 life.pack');
  assert.deepEqual(trip1.pack, { bento: 'bento_short', tool: 'camera', charm: 'charm' }, 'trip.pack 随行快照');
  // 重载：trip.pack 必须保留/清洗
  const reloaded = normalizeSecondLife(JSON.parse(JSON.stringify(r.secondLife)));
  assert.deepEqual(reloaded.trip.pack, { bento: 'bento_short', tool: 'camera', charm: 'charm' }, 'normalize 保留 trip.pack（重载后归来仍能用）');
  assert.equal(reloaded.status, 'away');
  // 归来：相机 → p:city；提灯 → c:city:night；护身符 → 主城市卡升一档（starter 深城 SR → SSR）
  const ret1 = tickSecondLife({ secondLife: reloaded, inventory: {} }, { now: trip1.dueAt, seed: 'pack-return' });
  assert.ok(ret1.events.includes('returned'));
  const life1 = ret1.secondLife;
  const c1 = trip1.cityId;
  const cardIds1 = life1.album.cards.map((c) => c.id);
  assert.ok(cardIds1.includes('c:' + c1), '主城市卡');
  assert.ok(cardIds1.includes('p:' + c1), '相机 → 随手拍 p:<cityId>');
  assert.equal(cardIds1.includes('c:' + c1 + ':night'), false, '没带提灯 → 无夜色卡');
  const main1 = life1.album.cards.find((c) => c.id === 'c:' + c1);
  const baseRarity = cityById(c1).deep ? 'SR' : 'R';
  assert.equal(main1.rarity, baseRarity === 'SR' ? 'SSR' : 'SR', '护身符 → 主城市卡稀有度 +1 档');
  // 首趟便当被消耗但无效：手账 clue 不误报便当（相机优先；剥离 bento 后也不应命中便当）
  const entry1 = life1.journal.entries[0];
  assert.equal(entry1.cityId, c1);
  assert.match(entry1.clue, /相机/, '带相机 → clue 提相机（真实机制）');
  assert.equal(entry1.clue.includes('便当'), false, '首趟便当无效 → clue 不提便当');
  assert.deepEqual([...entry1.cardIds].sort(), [...life1.album.cards.map((c) => c.id).filter((id) => life1.album.cards.find((c) => c.id === id).tripAt === trip1.startedAt)].sort(), 'cardIds=本趟新卡');
  const stampsAfter1 = life1.gacha.stamps;
  assert.equal(stampsAfter1, 10 + albumStampsOf(life1.album), '邮票=10+新卡首次收录');
  assert.equal(life1.pack.bento, null);

  // 2) 常规趟：bento_short 覆盖时长 = bentoDurationMs('bento_short', seed) ∈ [24h,36h)；clue 提便当
  let home = { ...life1, pack: normalizePack({ bento: 'bento_short' }) };
  let dep = tickSecondLife({ secondLife: home, inventory: {} }, { now: home.nextEligibleAt, seed: 'bento-s' });
  assert.ok(dep.events.includes('departed'));
  const tripS = dep.secondLife.trip;
  const durS = tripS.dueAt - tripS.startedAt;
  assert.equal(durS, bentoDurationMs('bento_short', 'bento-s'), 'bento_short 覆盖为确定性 [24h,36h) 时长');
  assert.ok(durS >= 24 * HOUR && durS < 36 * HOUR, '短档 24–36h');
  assert.deepEqual(tripS.pack, { bento: 'bento_short', tool: null, charm: null });
  assert.deepEqual(dep.secondLife.pack, { bento: null, tool: null, charm: null });
  assert.deepEqual(normalizeSecondLife(JSON.parse(JSON.stringify(dep.secondLife))).trip.pack, tripS.pack, '重载后 trip.pack 仍保留');
  const backS = tickSecondLife({ secondLife: dep.secondLife, inventory: {} }, { now: tripS.dueAt, seed: 'bento-s-ret' });
  assert.ok(backS.events.includes('returned'));
  assert.match(backS.secondLife.journal.entries[0].clue, /便当/, '带便当 → clue 提便当（真实机制）');
  assert.equal(backS.secondLife.journal.entries[0].reply, undefined);

  // 3) 常规趟：bento_long 覆盖时长 = bentoDurationMs('bento_long', seed) ∈ [60h,84h)
  home = { ...backS.secondLife, pack: normalizePack({ bento: 'bento_long' }) };
  dep = tickSecondLife({ secondLife: home, inventory: {} }, { now: home.nextEligibleAt, seed: 'bento-l' });
  assert.ok(dep.events.includes('departed'));
  const tripL = dep.secondLife.trip;
  const durL = tripL.dueAt - tripL.startedAt;
  assert.equal(durL, bentoDurationMs('bento_long', 'bento-l'), 'bento_long 覆盖为确定性 [60h,84h) 时长');
  assert.ok(durL >= 60 * HOUR && durL < 84 * HOUR, '长档 60–84h');
  assert.deepEqual(tripL.pack, { bento: 'bento_long', tool: null, charm: null });
  assert.deepEqual(normalizeSecondLife(JSON.parse(JSON.stringify(dep.secondLife))).trip.pack, tripL.pack, '重载后长档 trip.pack 仍保留');
  const backL = tickSecondLife({ secondLife: dep.secondLife, inventory: {} }, { now: tripL.dueAt, seed: 'bento-l-ret' });
  assert.ok(backL.events.includes('returned'));
  assert.match(backL.secondLife.journal.entries[0].clue, /便当/);

  // 3b) 提灯：常规趟带 tool:'lantern' → 夜色卡 c:<cityId>:night；clue 提提灯
  const homeLantern = { ...backL.secondLife, pack: normalizePack({ tool: 'lantern' }) };
  const depN = tickSecondLife({ secondLife: homeLantern, inventory: {} }, { now: homeLantern.nextEligibleAt, seed: 'lantern-s' });
  assert.ok(depN.events.includes('departed'));
  assert.deepEqual(depN.secondLife.trip.pack, { bento: null, tool: 'lantern', charm: null });
  const tripN = depN.secondLife.trip;
  const backN = tickSecondLife({ secondLife: depN.secondLife, inventory: {} }, { now: tripN.dueAt, seed: 'lantern-ret' });
  assert.ok(backN.events.includes('returned'));
  const cN = tripN.cityId;
  const night = backN.secondLife.album.cards.find((c) => c.id === 'c:' + cN + ':night');
  assert.ok(night, '提灯 → 夜色卡 c:<cityId>:night');
  assert.equal(night.kind, 'city');
  assert.equal(night.variant, 'night');
  assert.equal(night.title, '夜色 · ' + cityById(cN).name);
  assert.ok(backN.secondLife.journal.entries[0].clue.includes('提灯'), '带提灯 → clue 提提灯');
  assert.equal(backN.secondLife.journal.entries[0].clue.includes('便当'), false, '没有便当 → clue 不提便当');

  // 4) 坏/错槽 pack：normalize 只留合法槽；trip.pack 同样清洗
  assert.deepEqual(normalizePack({ bento: 'camera', tool: 'lantern', charm: 'nope' }), { bento: null, tool: 'lantern', charm: null });
  const rawBad = { ...emptySecondLife(), status: 'away', awaySince: T0, trip: { cityId: 'chengdu', startedAt: T0, dueAt: T0 + HOUR, stage: 1, seed: 'badpack', pack: { bento: 'camera', tool: 'lantern', charm: 'x' } } };
  assert.deepEqual(normalizeSecondLife(rawBad).trip.pack, { bento: null, tool: 'lantern', charm: null });
});

test('V6 album：100 城都能生成主城市卡（deep=SR / 其他=R）；album 唯一收录 + 复本；首次才给邮票（R1/SR2/SSR3），复本不给', () => {
  assert.equal(ALBUM_CITY_IDS.length, 100);
  let album = emptyAlbum();
  let totalStamps = 0;
  const seen = new Set();
  for (const cityId of ALBUM_CITY_IDS) {
    const city = cityById(cityId);
    assert.ok(city);
    const at = T0 + seen.size * 1000;
    const ret = { at, title: city.name + ' · 旅行', note: '在' + city.name + '的便条', lines: ['我在' + city.name + '转了一圈。'], friend: null, guest: null, keepsake: null };
    const cards = buildReturnCards({ trip: { cityId, startedAt: at, stage: 1, pack: emptyPack() }, city, ret, pack: emptyPack() });
    assert.equal(Array.isArray(cards), true);
    const main = cards.find((c) => c.id === 'c:' + cityId);
    assert.ok(main, '100 城都应生成主城市卡: ' + cityId);
    assert.equal(main.kind, 'city');
    assert.equal(main.cityId, cityId);
    assert.equal(main.cityName, city.name);
    assert.equal(main.rarity, city.deep ? 'SR' : 'R', '深城 SR / 其它 R: ' + cityId);
    assert.equal(new Set(cards.map((c) => c.id)).size, cards.length, '一趟内卡 id 不重复');
    const m = mergeCardsIntoAlbum(album, cards);
    assert.equal(m.found.length, 1, '新城市主卡 → 1 张新卡');
    assert.equal(m.copies.length, 0);
    assert.equal(m.stamps, main.rarity === 'SR' ? 2 : 1, '首次收录邮票 R1/SR2');
    assert.equal(m.album.cards.filter((c) => c.kind === 'city').length, seen.size + 1);
    seen.add(cityId);
    album = m.album;
    totalStamps += m.stamps;
  }
  assert.equal(album.cards.length, 100);
  assert.equal(albumCityCount(album), 100, '100 城图鉴');
  assert.equal(totalStamps, 12 * 2 + 88 * 1, '12 深城 SR×2 + 88 城 R×1');
  assert.deepEqual(album.copies, {}, '每城只一次 → 无复本');

  // 同一批卡再来一次：全是复本 → 无新卡、无邮票、copies +1；album 仍 100 唯一卡
  let again = album;
  let stamps2 = 0;
  let copyCount = 0;
  for (const cityId of ALBUM_CITY_IDS) {
    const city = cityById(cityId);
    const ret = { at: T0 + 999999, title: city.name, note: 'n', lines: ['l'] };
    const cards = buildReturnCards({ trip: { cityId, startedAt: T0 + 999999, stage: 1, pack: emptyPack() }, city, ret, pack: emptyPack() });
    const m = mergeCardsIntoAlbum(again, cards);
    stamps2 += m.stamps;
    copyCount += m.copies.length;
    again = m.album;
  }
  assert.equal(stamps2, 0, '复本不给邮票');
  assert.equal(copyCount, 100);
  assert.equal(again.cards.length, 100, 'album 唯一卡仍 100');
  assert.equal(Object.keys(again.copies).length, 100);
  assert.ok(Object.values(again.copies).every((n) => n === 1));
});

test('V6 旧档迁移 album/journal：只在 raw 缺字段时从旧 returns seed（无邮票、无 userNote/reply）；已有 album/journal 不重算覆盖', () => {
  const oldReturns = [
    oldReturn({ id: 'r-old-kyoto', at: T0 - 10 * DAY, cityId: 'kyoto', friendId: 'tea_owner', objectId: 'ticket' }),
    oldReturn({ id: 'r-old-lisbon', at: T0 - 8 * DAY, cityId: 'lisbon', friendId: 'tram_cat', objectId: 'ticket' }),
  ];
  const base = {
    ...emptySecondLife(),
    returns: oldReturns,
    gacha: { ...emptyGacha(), stamps: 16, pulls: 10, cards: { ...USER_CARDS } },
    visited: { queenstown: { visits: 1, lastAt: 500 } },
    stats: { trips: 2, returns: 2, postcards: 0 },
  };
  delete base.album; delete base.journal;
  const n = normalizeSecondLife(base);
  assert.equal(n.gacha.stamps, 16, '旧 returns seed album 不给邮票');
  assert.deepEqual(n.gacha.cards, { ...USER_CARDS }, '旧 gacha.cards 保留');
  assert.deepEqual(n.visited, { queenstown: { id: 'queenstown', visits: 1, lastAt: 500 } }, '旧卡不 seed visited');
  // 旧 returns 2 趟：京都(city SR + f:tea_owner SR + o:ticket R) + 里斯本(city SR + f:tram_cat SR + o:ticket 复本)
  assert.equal(n.album.cards.length, 5, '旧 returns 基础卡 5 张唯一（两趟 duplicate ticket）');
  assert.equal(n.album.copies['o:ticket'], 1, '重复卡 → copies 1');
  const ids = n.album.cards.map((c) => c.id).sort();
  assert.deepEqual(ids, ['c:kyoto', 'c:lisbon', 'f:tea_owner', 'f:tram_cat', 'o:ticket'].sort());
  assert.equal(n.journal.entries.length, 2);
  assert.deepEqual(n.journal.entries.map((e) => e.cityId), ['lisbon', 'kyoto'], 'at 倒序（新→旧）');
  const kyotoEntry = n.journal.entries.find((e) => e.cityId === 'kyoto');
  assert.equal(kyotoEntry.id, 'j:r-old-kyoto', 'id = j:+ret.id');
  assert.deepEqual([...kyotoEntry.cardIds].sort(), ['c:kyoto', 'f:tea_owner', 'o:ticket'].sort(), 'seed cardIds = 该趟卡');
  assert.equal(n.journal.entries.some((e) => e.userNote || e.reply), false, 'seed 手账无 userNote/reply');
  assert.equal(n.album.cards.every((c) => c.id.startsWith('c:') || c.id.startsWith('p:') || c.id.startsWith('f:') || c.id.startsWith('o:')), true, '无旧日卡');
  // 幂等：再 normalize 不重算/不重复
  assert.deepEqual(normalizeSecondLife(n), n, 'album/journal seed 幂等');
  // 已有 album/journal（哪怕空/自定义）→ 只清洗，不 seed 覆盖
  const customAlbum = {
    cards: [{ id: 'c:paris', kind: 'city', cityId: 'paris', cityName: '巴黎', title: '自定义册页', note: '我的旧页', rarity: 'R', at: 111, tripAt: 111 }],
    copies: { 'c:paris': 2 },
  };
  const customJournal = emptyJournal();
  customJournal.entries.push({
    id: 'j:r-custom-paris', tripId: 'r-custom-paris', at: 111, cityId: 'paris', cityName: '巴黎', title: '自定义手账',
    lines: ['自定义'], note: '自定义短签', clue: '自定义线索', ticket: { code: 'TKT-X', route: '巴黎' }, cardIds: [], copies: [], userNote: '我的便签',
  });
  const withOwn = normalizeSecondLife({ ...base, album: customAlbum, journal: customJournal });
  assert.equal(withOwn.album.cards.length, 1, '已有 album → 不从 returns 重算');
  assert.equal(withOwn.album.cards[0].id, 'c:paris');
  assert.equal(withOwn.album.cards[0].note, '我的旧页');
  assert.equal(withOwn.album.copies['c:paris'], 2);
  assert.equal(withOwn.journal.entries.length, 1, '已有 journal → 不从 returns 重算');
  assert.equal(withOwn.journal.entries[0].userNote, '我的便签');
  assert.equal(withOwn.gacha.stamps, 16);
  // 空 album/journal（显式 {}）也算已有 → 不 seed
  const emptyOwn = normalizeSecondLife({ ...base, album: {}, journal: {} });
  assert.equal(emptyOwn.album.cards.length, 0, '显式 album:{} 不 seed 旧 returns');
  assert.equal(emptyOwn.journal.entries.length, 0);
});

test('V6 归来：album 新卡才加邮票、同卡复本不加；journal 每趟一页 prepend；userNote → 下一趟 reply；旧页/旧卡册不动；无每趟 +10', () => {
  // 第一趟：fresh → 首次收录主城/同行/纪念物；邮票只按新卡
  const first = firstDepartFromFresh('v6-journal-1');
  const trip1 = first.trip;
  const city1 = trip1.cityId;
  const back1 = tickSecondLife({ secondLife: first.life, inventory: {} }, { now: trip1.dueAt, seed: 'j-back-1' });
  assert.ok(back1.events.includes('returned'));
  const life1 = back1.secondLife;
  const stamps1 = life1.gacha.stamps;
  assert.equal(stamps1, 10 + albumStampsOf(life1.album), '邮票=10+album 新卡（无 +10）');
  assert.ok(stamps1 > 10 && stamps1 < 20);
  assert.equal(life1.returns.length, 1);
  const ret1 = life1.returns[0];
  assert.equal(life1.journal.entries.length, 1);
  const e1 = life1.journal.entries[0];
  assert.equal(e1.id, 'j:' + ret1.id, 'id = j:+ret.id');
  assert.equal(e1.tripId, ret1.id);
  assert.equal(e1.cityId, city1);
  assert.ok(e1.lines.length >= 1 && e1.lines.length <= 2, 'lines ≤2');
  assert.ok(Array.from(e1.note).length <= 80, '手账主引文 80 字内不截断（最长城市 note 68）');
  assert.ok(e1.ticket && e1.ticket.code && e1.ticket.route);
  assert.ok(e1.clue && e1.clue.length > 0);
  assert.deepEqual([...e1.cardIds].sort(), life1.album.cards.map((c) => c.id).sort(), '首次全部为新卡 → cardIds=album 卡');
  assert.deepEqual(e1.copies, []);
  assert.equal(e1.userNote, undefined);
  assert.equal(e1.reply, undefined);
  const oldGachaCards = clone(life1.gacha.cards);
  const oldGachaPulls = life1.gacha.pulls;

  // 给最新一页写便签
  const noteRes = setJournalNote(life1.journal, { entryId: e1.id, text: '  下次带相机呀  ' });
  assert.equal(noteRes.ok, true);
  assert.equal(noteRes.entry.userNote, '下次带相机呀', 'userNote 去空白/保存');
  const lifeNote = { ...life1, journal: noteRes.journal };

  // 第二趟：手工置 away 回同一城（同 stage）→ 归来全部同 id → 全是复本：不加邮票、copies 增加、reply 带上一条便签
  const started2 = trip1.dueAt + 1000;
  const raw2 = {
    ...clone(lifeNote),
    status: 'away', awaySince: started2,
    trip: { cityId: city1, stage: 1, startedAt: started2, dueAt: started2 + HOUR, seed: 'v6-journal-2' },
    stats: { ...lifeNote.stats, trips: lifeNote.stats.trips + 1 },
  };
  const life2raw = normalizeSecondLife(raw2);
  assert.equal(life2raw.status, 'away');
  const back2 = tickSecondLife({ secondLife: life2raw, inventory: {} }, { now: started2 + HOUR, seed: 'j-back-2' });
  assert.ok(back2.events.includes('returned'));
  const life2 = back2.secondLife;
  assert.equal(life2.journal.entries.length, 2, '两趟 → 两页');
  const e2 = life2.journal.entries[0];
  assert.equal(e2.id, 'j:' + life2.returns[0].id, '新页 prepend 在最前');
  assert.equal(e2.userNote, undefined, '新页不复制上一条 userNote');
  assert.equal(e2.reply, '你上回写的「下次带相机呀」，我看到了。', 'prevEntry.userNote → reply');
  const punctEntry = buildJournalEntry({
    trip: { id: 't-punc', cityId: 'test', startedAt: 1 },
    city: { id: 'test', name: '测试城' },
    ret: { at: 1 },
    prevEntry: { userNote: '今晚别熬太晚，记得关窗。' },
  });
  assert.equal(punctEntry.reply, '你上回写的「今晚别熬太晚，记得关窗」，我看到了。', '便签末尾句号不拼成「。」，」');
  assert.equal(life2.journal.entries[1].id, e1.id, '旧页仍在');
  assert.equal(life2.journal.entries[1].userNote, '下次带相机呀', '旧页 userNote 保留');
  // 复本：同城/同行/纪念物都同 id → 全是复本，无新卡，无邮票
  assert.equal(life2.album.cards.length, life1.album.cards.length, 'album 唯一卡不增');
  assert.equal(life2.gacha.stamps, stamps1, '复本不给邮票（无 +10），stamps 不变');
  assert.deepEqual(life2.gacha.cards, oldGachaCards, '旧 gacha.cards 不变');
  assert.equal(life2.gacha.pulls, oldGachaPulls);
  assert.equal(e2.cardIds.length, 0, '全是复本 → 本趟无新卡 id');
  assert.ok(e2.copies.length >= 1, '本趟复本 id 列表非空');
  assert.ok(e2.copies.includes('c:' + city1), '主城市卡复本');
  for (const id of e2.copies) assert.ok((life2.album.copies[id] || 0) >= 1, 'album.copies 记录复本: ' + id);
  // 全量：只新卡给邮票，复本不给
  assert.equal(life2.gacha.stamps, 10 + albumStampsOf(life2.album), '邮票=10+album 唯一新卡首次收录之和');
  // 第三趟：不同城 → 新卡给邮票；prevEntry=e2（无 userNote）→ 新页无 reply
  // （直接验证 seed/回复只取最新一页；此处用 fresh 另起已覆盖 reply；跳过更多 trip）
});
