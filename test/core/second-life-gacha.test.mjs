/**
 * test/core/second-life-gacha.test.mjs —— Travel V3.1/V3.2 旅行邮局（抽卡 / 保底 / 邮票 / 视图）
 *
 * 单独跑：node --test test/core/second-life-gacha.test.mjs
 * 不启宿主、不读写存档、不联网、不用真实随机；now / seed 全部固定，结果可重放。
 * 唯一会碰磁盘的是卡池用例里只读检查 assets/travel/photos + assets/travel/v3 的图片文件存在。
 *
 * 覆盖 TRAVEL-V3.1 §4 / V3.2 §2 验收：
 *   · 132 张卡：SSR 12 深度城 / SR 38（22 标准城 tier1–2 + 16 朋友）/ R 82（66 标准城 tier3–4 + 16 物件）；
 *     城市卡 100 张覆盖全部 100 城，ID `city:<id>`、图 /travel/photo/<id>.jpg；旧 44 个 ID 不变；
 *   · 本期远方每 7 天桶轮换（仅 12 深度城）；投影与抽卡共用同一个函数；SSR 池仍只有 12 张；
 *   · 迁移/起始 10 邮票；已有 gacha 不重复送；坏档清洗（含原型键）；
 *   · 归来自动 +10（不重复、上限 9999）；单抽 1 / 十连 10；
 *   · 基础概率 SSR 3% / SR 17% / R 80%；当期 SSR 50/50；132 张全部可达；
 *   · 启程保底（V3.2）：账号累计前 10 抽内必出至少 1 张 SSR（第 10 抽强制；前 9 抽已出 SSR 不重复强塞；
 *     pulls>=10 不生效；与 50/50、60 抽保底叠加）；
 *   · SR+ 10 抽硬保底、SSR 60 抽硬保底、计数跨调用/跨周延续；
 *   · 大保底：歪了下次必出、只在抽到当期时清除、跨周/跨期延续；
 *   · 重复卡 R+1 / SR+3 / SSR+10，×N 记录，NEW/重复，9999 上限与账目守恒；
 *   · 十连 = 连续 10 次单抽（逐张等价）；十连必含 SR+；不绕过/不重置 SSR 保底；
 *   · 视图 gacha 投影字段、owned/ownedCount、featured、catalog 132、rules（含 beginnerSSR）、不泄露内部；
 *   · 没有付费/购买/每日重置/领取接口；抽卡只影响邮册与邮票。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import * as G from '../../core/second-life-gacha.js';
import * as SL from '../../core/second-life.js';
import { secondLifeView } from '../../core/second-life-view.js';
import { SL_CITY_MOMENTS, SL_FRIENDS, SL_OBJECTS } from '../../core/second-life-content.js';
import { DEEP_IDS, CITY_LIST, cityById } from '../../core/cities.js';

const {
  GACHA_RULES, SSR_CITY_IDS, SR_FRIEND_IDS, R_OBJECT_IDS, SL_CARDS, CARD_BY_ID,
  emptyGacha, normalizeGacha, addGachaStamps, featuredCityId, featuredCardId, featuredCard,
  drawGacha,
} = G;
const { emptySecondLife, normalizeSecondLife, tickSecondLife, pullGacha, SL_TIMING } = SL;

const T0 = 1_700_000_000_000;
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

const clone = (v) => JSON.parse(JSON.stringify(v));
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const k of Object.keys(o)) deepFreeze(o[k]);
  }
  return o;
}

function collectKeys(v, acc = new Set()) {
  if (Array.isArray(v)) {
    for (const x of v) collectKeys(x, acc);
  } else if (v && typeof v === 'object') {
    for (const [k, val] of Object.entries(v)) {
      acc.add(k);
      collectKeys(val, acc);
    }
  }
  return acc;
}

const GACHA_KEYS = [
  'catalog', 'featured', 'featuredId', 'guaranteed', 'owned', 'ownedCount', 'pulls',
  'rules', 'srPity', 'ssrPity', 'stamps',
];
const CARD_KEYS = ['id', 'image', 'kind', 'line', 'name', 'rarity', 'sub'];
const PULL_KEYS = ['count', 'featuredId', 'gained', 'guaranteed', 'results', 'spent', 'srPity', 'ssrPity', 'stampsAfter'];
const RESULT_KEYS = ['cardId', 'dupStamps', 'featured', 'isNew', 'rarity'];
const RULES_EXPECT = {
  rates: { SSR: 3, SR: 17, R: 80 },
  costs: { single: 1, ten: 10 },
  srPity: 10,
  ssrPity: 60,
  beginnerSSR: 10,
  dupStamps: { R: 1, SR: 3, SSR: 10 },
  tripStamps: 10,
  welcomeStamps: 10,
};

/** 只读的「无保底首抽」gacha（给 drawGacha 用；不经过 normalize 也行，drawGacha 自己会洗）。 */
const FRESH_PULL = Object.freeze({ stamps: 1, pulls: 0, srPity: 0, ssrPity: 0, guaranteed: false, cards: {} });

/** 构造一个带指定 gacha 的整份 state（走 normalize，确保状态合法）。 */
function gachaState(over = {}) {
  const gacha = { ...emptyGacha(), ...over };
  return {
    secondLife: normalizeSecondLife({ ...emptySecondLife(), gacha }),
    inventory: {},
  };
}

/** 把 pullGacha/tick 的结果并回整份 state。 */
function merge(state, r) {
  const next = { ...state, secondLife: r.secondLife };
  if (r.inventory) next.inventory = r.inventory;
  return next;
}

/** 在当前状态（克隆）上找第一个能抽出指定稀有度的 seed（确定性循环，不依赖 hash 实现细节）。 */
function findSeed(gacha, want, { now = T0, max = 2000 } = {}) {
  for (let i = 0; i < max; i++) {
    const seed = 'find-' + want + '-' + i;
    const r = drawGacha({ gacha, count: 1, now, seed });
    if (r.ok && r.pull.results[0].rarity === want) return seed;
  }
  throw new Error('找不到基础稀有度为 ' + want + ' 的 seed');
}

/** 在强制 SSR（ssrPity=59）的状态上找 seed：featured=true 的（当期）或 false 的（歪了）。 */
function findSsrSeed(gacha, wantFeatured, { now = T0, max = 400 } = {}) {
  for (let i = 0; i < max; i++) {
    const seed = 'ssr-' + (wantFeatured ? 'hit' : 'miss') + '-' + i;
    const r = drawGacha({ gacha, count: 1, now, seed });
    if (r.ok && r.pull.results[0].rarity === 'SSR' && r.pull.results[0].featured === wantFeatured) return seed;
  }
  throw new Error('找不到 SSR featured=' + wantFeatured + ' 的 seed');
}

/** 校验一次 pull 的结构与账目（不含「具体是哪张卡/保底分支」的细节，那些由各用例断言）。 */
function assertPull(pull, { count, beforeStamps, now = T0 }) {
  assert.ok(isObj(pull), 'pull 必须是对象');
  assert.deepEqual(Object.keys(pull).sort(), [...PULL_KEYS].sort(), 'pull 字段必须严格符合 §4.5');
  assert.equal(pull.count, count);
  const cost = count === 1 ? 1 : 10;
  assert.equal(pull.spent, cost, '单抽 1 / 十连 10');
  assert.equal(pull.featuredId, featuredCardId(now), 'featuredId 必须用与视图同一个函数');
  assert.equal(typeof pull.gained, 'number');
  assert.ok(Array.isArray(pull.results) && pull.results.length === count);
  let dupSum = 0;
  for (const res of pull.results) {
    assert.deepEqual(Object.keys(res).sort(), [...RESULT_KEYS].sort(), 'result 字段必须严格符合 §4.5');
    const card = CARD_BY_ID[res.cardId];
    assert.ok(card, '结果卡必须在 132 张卡里: ' + res.cardId);
    assert.equal(res.rarity, card.rarity, 'rarity 必须与卡面一致');
    assert.equal(typeof res.isNew, 'boolean');
    assert.ok(Number.isInteger(res.dupStamps) && res.dupStamps >= 0 && res.dupStamps <= GACHA_RULES.dupStamps[res.rarity]);
    assert.equal(res.featured, res.cardId === pull.featuredId, 'featured 只表示「这张是当期远方」');
    if (res.isNew) assert.equal(res.dupStamps, 0, '新卡不换邮票');
    dupSum += res.dupStamps;
  }
  assert.equal(pull.gained, dupSum, 'gained = results[].dupStamps 之和');
  assert.equal(pull.stampsAfter, beforeStamps - cost + dupSum, '账目守恒：抽前 - 消耗 + 重复入账 = 抽后');
  assert.ok(pull.stampsAfter >= 0 && pull.stampsAfter <= 9999);
  assert.ok(Number.isInteger(pull.srPity) && pull.srPity >= 0 && pull.srPity <= 9, 'srPity 0..9');
  assert.ok(Number.isInteger(pull.ssrPity) && pull.ssrPity >= 0 && pull.ssrPity <= 59, 'ssrPity 0..59');
  assert.equal(typeof pull.guaranteed, 'boolean');
}

/* ── 1. 卡池：132 张（SSR 12 / SR 38 / R 82；城市 100 / 旅伴 16 / 纪念 16）── */

test('卡池 132 张：SSR 12 深度城 / SR 22 城市+16 朋友 / R 66 城市+16 物件；100 城全覆盖、旧 ID 不变、图片文件都在', () => {
  assert.equal(SL_CARDS.length, 132);
  assert.equal(Object.keys(CARD_BY_ID).length, 132);
  assert.ok(Object.isFrozen(SL_CARDS));
  const byRarity = { SSR: [], SR: [], R: [] };
  const byKind = { city: [], friend: [], object: [] };
  const ids = new Set();
  for (const c of SL_CARDS) {
    assert.ok(Object.isFrozen(c), '卡面应冻结（只读收藏数据）');
    assert.deepEqual(Object.keys(c).sort(), [...CARD_KEYS].sort(), '卡面字段必须严格为 7 项: ' + c.id);
    assert.ok(['city', 'friend', 'object'].includes(c.kind));
    assert.ok(['SSR', 'SR', 'R'].includes(c.rarity));
    assert.ok(!ids.has(c.id), '卡 ID 不能重复: ' + c.id);
    ids.add(c.id);
    assert.equal(CARD_BY_ID[c.id], c);
    assert.ok(typeof c.name === 'string' && c.name.length > 0);
    assert.ok(typeof c.sub === 'string' && c.sub.length > 0);
    assert.ok(typeof c.line === 'string' && c.line.length > 0, '卡面必须有一句短话: ' + c.id);
    assert.ok(Array.from(c.line).length <= 36, '卡面短话要短: ' + c.id);
    assert.equal(/[\r\n]/.test(c.name + c.sub + c.line), false, '卡面必须单行: ' + c.id);
    byRarity[c.rarity].push(c);
    byKind[c.kind].push(c);
  }
  // 稀有度计数（V3.2：SSR 12 / SR 38 / R 82）与卡种计数（城市 100 / 旅伴 16 / 纪念 16）
  assert.deepEqual({ SSR: byRarity.SSR.length, SR: byRarity.SR.length, R: byRarity.R.length }, { SSR: 12, SR: 38, R: 82 });
  assert.deepEqual({ city: byKind.city.length, friend: byKind.friend.length, object: byKind.object.length }, { city: 100, friend: 16, object: 16 });
  // 顺序：SSR 12 → SR 38 → R 82（按稀有度分组，与 V3.1 一致）
  assert.deepEqual(SL_CARDS.slice(0, 12).map((c) => c.rarity), Array(12).fill('SSR'));
  assert.deepEqual(SL_CARDS.slice(12, 50).map((c) => c.rarity), Array(38).fill('SR'));
  assert.deepEqual(SL_CARDS.slice(50).map((c) => c.rarity), Array(82).fill('R'));

  // ── 城市卡 100 张：全部 100 城；ID=city:<id>；图=/travel/photo/<id>.jpg；name/sub/line/rarity 分层 ──
  const deepSet = new Set(DEEP_IDS);
  assert.equal(byKind.city.length, 100);
  assert.deepEqual(byKind.city.map((c) => c.id).sort(), CITY_LIST.map((c) => 'city:' + c.id).sort(), '100 城全部入池、ID 规范');
  assert.equal(new Set(byKind.city.map((c) => c.id)).size, 100);
  for (const c of byKind.city) {
    const cityId = c.id.slice('city:'.length);
    const city = cityById(cityId);
    assert.ok(city, '城市卡必须是真城: ' + c.id);
    assert.equal(c.kind, 'city');
    assert.equal(c.name, city.name);
    assert.equal(c.sub, city.country);
    assert.equal(c.image, '/sharkpig-games/travel/photo/' + cityId + '.jpg');
    // 稀有度分层：深度城 → SSR；标准城 tier 1–2 → SR；标准城 tier 3–4 → R
    const expectRarity = deepSet.has(cityId) ? 'SSR' : (city.tier <= 2 ? 'SR' : 'R');
    assert.equal(c.rarity, expectRarity, '城市卡按深度城/标准城 tier 分层: ' + c.id);
    if (deepSet.has(cityId)) {
      assert.equal(c.line, SL_CITY_MOMENTS[cityId][1].caption, '深度城 line = stage 1 caption: ' + c.id);
    } else {
      const expectLine = (city.facts && city.facts[0]) || (city.premises && city.premises[0]) || city.name;
      assert.equal(c.line, expectLine, '标准城 line = facts[0]（缺则 premises[0]）: ' + c.id);
      assert.ok(Array.from(c.line).length <= 36);
    }
    assert.equal(CARD_BY_ID[c.id], c);
  }
  // 图片文件：100 城照片都在 assets/travel/photos；朋友/物件图在 assets/travel/v3；132 张全部本地存在
  const localPath = (image) => {
    if (image.startsWith('/sharkpig-games/travel/photo/')) {
      return new URL('../../assets/travel/photos/' + image.slice('/sharkpig-games/travel/photo/'.length), import.meta.url);
    }
    if (image.startsWith('/sharkpig-games/life/art/')) {
      return new URL('../../assets/travel/v3/' + image.slice('/sharkpig-games/life/art/'.length), import.meta.url);
    }
    throw new Error('未知图片前缀: ' + image);
  };
  const missing = [];
  for (const c of SL_CARDS) {
    if (!existsSync(localPath(c.image))) missing.push(c.id + ' → ' + c.image);
  }
  assert.deepEqual(missing, [], '132 张卡的主视觉文件必须全部存在');
  for (const city of CITY_LIST) {
    assert.ok(existsSync(new URL('../../assets/travel/photos/' + city.id + '.jpg', import.meta.url)), '100 城照片缺失: ' + city.id);
  }

  // ── SSR：12 个深度城（与 DEEP_IDS 完全一致）；SSR 池只有这 12 张，不含任何标准城 ──
  assert.deepEqual([...SSR_CITY_IDS], [...DEEP_IDS], 'SSR 城集合/顺序 = cities.js 的 12 个深度城');
  assert.deepEqual(byRarity.SSR.map((c) => c.id), DEEP_IDS.map((id) => 'city:' + id));
  assert.equal(byRarity.SSR.every((c) => c.kind === 'city' && c.rarity === 'SSR'), true);
  assert.equal(byKind.city.filter((c) => c.rarity === 'SSR').length, 12);

  // ── SR 38 = 标准城 tier 1–2（22）+ 16 位朋友；同稀有度内城市卡在前、朋友在后 ──
  const srCity = byRarity.SR.filter((c) => c.kind === 'city');
  const srFriend = byRarity.SR.filter((c) => c.kind === 'friend');
  assert.equal(srCity.length, 22, 'SR 城市卡 = 标准城 tier 1–2（4 + 18 = 22）');
  assert.equal(srFriend.length, 16, 'SR 旅伴卡 = 16 位 SL_FRIENDS');
  assert.equal(srCity.every((c) => { const city = cityById(c.id.slice(5)); return city && !city.deep && (city.tier === 1 || city.tier === 2); }), true);
  assert.equal(byRarity.SR.slice(0, 22).every((c) => c.kind === 'city'), true, 'SR 组内城市卡在前');
  assert.equal(byRarity.SR.slice(22).every((c) => c.kind === 'friend'), true, 'SR 组内旅伴卡在后');
  assert.equal(byKind.city.filter((c) => c.rarity === 'SR').length, 22);
  // 朋友卡：16 位 SL_FRIENDS；name=名字、sub=角色、图=朋友头像；客人 line 用原台词（与 V3.1 相同）
  assert.deepEqual([...SR_FRIEND_IDS].sort(), Object.keys(SL_FRIENDS).sort(), 'SR 朋友集合 = SL_FRIENDS 16 位');
  assert.deepEqual(srFriend.map((c) => c.id), SR_FRIEND_IDS.map((id) => 'friend:' + id));
  for (const c of srFriend) {
    const id = c.id.slice('friend:'.length);
    const def = SL_FRIENDS[id];
    assert.ok(def);
    assert.equal(c.kind, 'friend');
    assert.equal(c.rarity, 'SR');
    assert.equal(c.name, def.name);
    assert.equal(c.sub, def.role);
    assert.equal(c.image, '/sharkpig-games/life/art/friend-' + id + '.jpg');
    if (def.line) assert.equal(c.line, def.line, '有台词的朋友（4 位客人）line 必须用原台词: ' + id);
    else {
      // 本地朋友内容库没有 line：短句只用已知城名/名字兜底，不能是空/undefined
      assert.ok(c.line.length > 0);
      assert.equal(/undefined|null|\[object/.test(c.line), false);
      assert.ok(c.line.includes(def.name), '本地朋友卡面短句应提到朋友名字: ' + id);
    }
  }

  // ── R 82 = 标准城 tier 3–4（66）+ 16 件 SL_OBJECTS；同稀有度内城市卡在前、物件在后 ──
  const rCity = byRarity.R.filter((c) => c.kind === 'city');
  const rObject = byRarity.R.filter((c) => c.kind === 'object');
  assert.equal(rCity.length, 66, 'R 城市卡 = 标准城 tier 3–4（28 + 38 = 66）');
  assert.equal(rObject.length, 16, 'R 纪念卡 = 16 件 SL_OBJECTS');
  assert.equal(rCity.every((c) => { const city = cityById(c.id.slice(5)); return city && !city.deep && (city.tier === 3 || city.tier === 4); }), true);
  assert.equal(byRarity.R.slice(0, 66).every((c) => c.kind === 'city'), true, 'R 组内城市卡在前');
  assert.equal(byRarity.R.slice(66).every((c) => c.kind === 'object'), true, 'R 组内纪念卡在后');
  assert.equal(byKind.city.filter((c) => c.rarity === 'R').length, 66);
  // 物件卡：16 件 SL_OBJECTS；name=物件名、sub='小东西'、line=note 截短、图=物件图（与 V3.1 相同）
  assert.deepEqual([...R_OBJECT_IDS].sort(), Object.keys(SL_OBJECTS).sort(), 'R 物件集合 = SL_OBJECTS 16 件');
  assert.deepEqual(rObject.map((c) => c.id), R_OBJECT_IDS.map((id) => 'object:' + id));
  for (const c of rObject) {
    const id = c.id.slice('object:'.length);
    const def = SL_OBJECTS[id];
    assert.ok(def);
    assert.equal(c.kind, 'object');
    assert.equal(c.rarity, 'R');
    assert.equal(c.name, def.name);
    assert.equal(c.sub, '小东西');
    assert.equal(c.image, '/sharkpig-games/life/art/object-' + id + '.jpg');
    const stripped = c.line.endsWith('…') ? c.line.slice(0, -1) : c.line;
    assert.ok(def.note.startsWith(stripped), 'R 卡 line 必须是物件 note 的截短（不编新事实）: ' + id);
    assert.ok(Array.from(c.line).length <= 36);
    assert.ok(Array.from(c.line).length <= Array.from(def.note).length + 1, '截短后不应比原文更长: ' + id);
  }

  // ── 旧 V3.1 的 44 个 ID 一个不变：12 深度城 SSR + 16 朋友 SR + 16 物件 R ──
  for (const id of DEEP_IDS) {
    const c = CARD_BY_ID['city:' + id];
    assert.ok(c && c.kind === 'city' && c.rarity === 'SSR', '旧深度城卡必须保留且仍为 SSR: city:' + id);
  }
  for (const id of SR_FRIEND_IDS) {
    const c = CARD_BY_ID['friend:' + id];
    assert.ok(c && c.kind === 'friend' && c.rarity === 'SR', '旧旅伴卡必须保留且仍为 SR: friend:' + id);
  }
  for (const id of R_OBJECT_IDS) {
    const c = CARD_BY_ID['object:' + id];
    assert.ok(c && c.kind === 'object' && c.rarity === 'R', '旧纪念卡必须保留且仍为 R: object:' + id);
  }
  // 没有 `__proto__` 之类混进卡池
  assert.equal(Object.prototype.hasOwnProperty.call(CARD_BY_ID, '__proto__'), false);
});

/* ── 2. 本期远方：每 7 天桶轮换 12 城；投影/抽卡同一函数 ───────────────────── */

test('本期远方：每 7 天桶轮换 12 个深度城；同桶稳定；投影与抽卡共用同一函数；坏 now 安全', () => {
  // 7 天一个桶：epoch 0 起算；第 b 桶 = SSR_CITY_IDS[b % 12]
  for (let b = 0; b < 24; b++) {
    const t = b * WEEK + Math.floor(WEEK / 2);
    assert.equal(featuredCityId(t), SSR_CITY_IDS[b % 12], '第 ' + b + ' 桶');
    assert.equal(featuredCardId(t), 'city:' + SSR_CITY_IDS[b % 12]);
  }
  // 同桶内任意时刻稳定；跨桶边界切换
  const b = Math.floor(T0 / WEEK);
  const start = b * WEEK;
  assert.equal(featuredCityId(start), SSR_CITY_IDS[b % 12]);
  assert.equal(featuredCityId(start + WEEK - 1), SSR_CITY_IDS[b % 12], '桶内最后一毫秒仍属本桶');
  assert.equal(featuredCityId(start + WEEK), SSR_CITY_IDS[(b + 1) % 12], '下一毫秒换桶');
  assert.notEqual(featuredCardId(start), featuredCardId(start + WEEK));
  // 12 个连续桶恰好覆盖 12 个不同深度城（轮换完整）
  const cycle = new Set(Array.from({ length: 12 }, (_, i) => featuredCityId(start + i * WEEK)));
  assert.equal(cycle.size, 12);
  assert.deepEqual([...cycle].sort(), [...DEEP_IDS].sort());
  // featuredCard / featuredCardId 与实际卡面一致
  const fc = featuredCard(T0);
  assert.equal(fc.id, featuredCardId(T0));
  assert.equal(fc.rarity, 'SSR');
  assert.equal(fc.kind, 'city');
  assert.equal(fc.name, cityById(featuredCityId(T0)).name);
  // 坏 now：NaN / 负数 / undefined / 字符串 → 当 0（第 0 桶 = 第一个深度城），不抛错
  for (const bad of [NaN, -1, -WEEK, undefined, null, 'later', Infinity]) {
    assert.equal(featuredCityId(bad), SSR_CITY_IDS[0], '坏 now 当 0 处理: ' + String(bad));
    assert.equal(featuredCardId(bad), 'city:' + SSR_CITY_IDS[0]);
  }

  // 投影与抽卡用同一函数：同一 now → featuredId 相同
  const state = gachaState({ stamps: 10 });
  const now = T0 + 3 * WEEK;
  const v = secondLifeView(state, now);
  assert.equal(v.gacha.featuredId, featuredCardId(now));
  assert.equal(v.gacha.featured.id, featuredCardId(now));
  const r = pullGacha(state, { count: 1, now, seed: 'feat-same' });
  assert.equal(r.pull.featuredId, featuredCardId(now));
  assert.equal(r.pull.featuredId, v.gacha.featuredId);
  // 抽卡时按当期选卡：强制 SSR 且 guaranteed=false 的当期命中 = 当期卡
  const ssr = drawGacha({ gacha: { ...emptyGacha(), stamps: 10, ssrPity: 59 }, count: 1, now, seed: findSsrSeed({ ...emptyGacha(), stamps: 10, ssrPity: 59 }, true, { now }) });
  assert.equal(ssr.pull.results[0].cardId, featuredCardId(now));
  assert.equal(ssr.pull.results[0].featured, true);
});

/* ── 3. 状态：空 / 迁移 / 清洗 ────────────────────────────────────────────── */

test('起始与迁移：缺 gacha 对象送 10；已有 gacha（含 0 张）不重复送；缺字段补默认', () => {
  // 全新 gacha
  assert.deepEqual(emptyGacha(), { stamps: 10, pulls: 0, srPity: 0, ssrPity: 0, guaranteed: false, cards: {} });

  // 缺 gacha 对象（旧档第一次迁移 / 新档 / 坏类型）→ 起始 10 张
  for (const missing of [undefined, null, 'x', 42, true, [], [{ stamps: 0 }]]) {
    const g = normalizeGacha(missing);
    assert.deepEqual(g, emptyGacha(), '缺 gacha 对象 → 起始 10 邮票: ' + String(missing));
  }
  // 新档/旧档 secondLife：缺 gacha → 10；version 仍为 3
  const e = emptySecondLife();
  assert.deepEqual(e.gacha, { stamps: 10, pulls: 0, srPity: 0, ssrPity: 0, guaranteed: false, cards: {} });
  assert.deepEqual(normalizeSecondLife(e), e, 'normalize(empty) === empty（不会重复送）');
  assert.equal(e.version, 3, 'version 不因 gacha 改变');
  const oldRaw = clone(e);
  delete oldRaw.gacha;
  const migrated = normalizeSecondLife(oldRaw);
  assert.equal(migrated.version, 3);
  assert.equal(migrated.gacha.stamps, 10, '旧档缺 gacha → 第一次迁移送 10');
  assert.equal(normalizeSecondLife(migrated).gacha.stamps, 10, '再 normalize 不会变成 20');
  assert.equal(normalizeSecondLife(JSON.parse(JSON.stringify(migrated))).gacha.stamps, 10, '持久化往返后仍是 10');

  // 已有 gacha 对象 → 不再送：显式 0 张保留；缺 stamps 也不送（缺字段补 0/false/{}）
  for (const raw of [
    { stamps: 0 },
    { stamps: 0, pulls: 9, srPity: 4, ssrPity: 30, guaranteed: true, cards: { 'object:ticket': 3 } },
    {},
    { pulls: 5, guaranteed: true },
    { stamps: 'nope', pulls: 2 },
  ]) {
    const g = normalizeGacha(raw);
    assert.equal(g.stamps, 0, '已有 gacha 对象不再送（' + JSON.stringify(raw) + '）');
    assert.equal(normalizeGacha(g).stamps, 0, '已有对象 normalize 幂等，不重复送');
  }
  const zero = normalizeSecondLife({ ...e, gacha: { stamps: 0, pulls: 3, srPity: 2, ssrPity: 10, guaranteed: true, cards: { 'city:chengdu': 2 } } });
  assert.equal(zero.gacha.stamps, 0, '显式 0 张保留');
  assert.equal(zero.gacha.pulls, 3);
  assert.equal(zero.gacha.srPity, 2);
  assert.equal(zero.gacha.ssrPity, 10);
  assert.equal(zero.gacha.guaranteed, true);
  assert.deepEqual(zero.gacha.cards, { 'city:chengdu': 2 });

  // 空档没有任何共享引用：改一个空档的 gacha（含 cards）不影响另一个
  const a = emptySecondLife();
  a.gacha.stamps = 999;
  a.gacha.cards['object:ticket'] = 5;
  assert.equal(emptySecondLife().gacha.stamps, 10, 'emptySecondLife 的 gacha 必须每次全新');
  assert.deepEqual(emptySecondLife().gacha.cards, {});
  assert.deepEqual(emptyGacha().cards, {});
  // 没有任何 secondLife 的极旧档 / 空对象也能直接抽（先用起始 10 张）
  const fromEmpty = pullGacha({}, { count: 1, now: T0, seed: 'empty-state' });
  assert.equal(fromEmpty.ok, true);
  assert.equal(fromEmpty.secondLife.gacha.stamps, 10 - 1 + fromEmpty.pull.gained, '无 secondLife 的旧档按起始 10 张迁移后即可抽');
  assert.equal(fromEmpty.secondLife.gacha.pulls, 1);
  assert.equal(fromEmpty.secondLife.status, 'home');
});

test('坏档清洗：stamps/pulls/pity/guaranteed/cards 全部夹紧；只留合法卡 ID；不污染原型', () => {
  // 范围夹紧
  assert.equal(normalizeGacha({ stamps: 5 }).stamps, 5);
  assert.equal(normalizeGacha({ stamps: 99999 }).stamps, 9999);
  assert.equal(normalizeGacha({ stamps: -3 }).stamps, 0);
  assert.equal(normalizeGacha({ stamps: '7' }).stamps, 7);
  assert.equal(normalizeGacha({ stamps: 3.9 }).stamps, 3);
  assert.equal(normalizeGacha({ stamps: Infinity }).stamps, 0);
  assert.equal(normalizeGacha({ stamps: NaN }).stamps, 0);
  assert.equal(normalizeGacha({ stamps: null }).stamps, 0);
  assert.equal(normalizeGacha({ pulls: -5 }).pulls, 0);
  assert.equal(normalizeGacha({ pulls: '12' }).pulls, 12);
  assert.equal(normalizeGacha({ pulls: 1e30 }).pulls, 1e9);
  assert.equal(normalizeGacha({ srPity: 99 }).srPity, 9, 'srPity 夹到 0..9');
  assert.equal(normalizeGacha({ srPity: -2 }).srPity, 0);
  assert.equal(normalizeGacha({ ssrPity: 999 }).ssrPity, 59, 'ssrPity 夹到 0..59');
  assert.equal(normalizeGacha({ ssrPity: -2 }).ssrPity, 0);
  assert.equal(normalizeGacha({ guaranteed: 'yes' }).guaranteed, false, 'guaranteed 只认 true');
  assert.equal(normalizeGacha({ guaranteed: 1 }).guaranteed, false);
  assert.equal(normalizeGacha({ guaranteed: true }).guaranteed, true);

  // cards：只留 132 张合法卡（含标准城 city:<id>）；次数取 1..9999 整数；0/负/坏值丢弃
  const cards = normalizeGacha({
    stamps: 1,
    cards: {
      'object:ticket': 2,
      'object:nope': 5,
      'city:chengdu': '3',
      'city:shanghai': 4, // 标准城（SR 城市卡）现在也是合法卡
      'friend:pigeon': 1.9,
      'friend:grandma': -1,
      'friend:barista': 0,
      'friend:tea_owner': 99999,
      'friend:firefly': 4,
      '': 4,
      'city:atlantis': 2, // 不存在的城 → 非法
    },
  }).cards;
  assert.deepEqual(cards, {
    'object:ticket': 2,
    'city:chengdu': 3,
    'city:shanghai': 4,
    'friend:pigeon': 1,
    'friend:tea_owner': 9999,
  });

  // 原型污染尝试：__proto__ 不能进 cards、不能污染 Object.prototype
  const evil = JSON.parse('{"stamps":5,"pulls":1,"cards":{"__proto__":{"polluted":true},"constructor":{"x":1},"object:ticket":2,"prototype":3}}');
  const ne = normalizeGacha(evil);
  assert.equal(({}).polluted, undefined, '原型不能被污染');
  assert.deepEqual(Object.keys(ne.cards), ['object:ticket'], '非合法卡 ID（含 __proto__/constructor）全部丢弃');
  assert.equal(ne.cards['object:ticket'], 2);
  assert.equal(Object.getPrototypeOf(ne.cards), Object.prototype);

  // 坏 cards 容器（数组/字符串/数字）→ 当作空卡册
  for (const badCards of [[], 'x', 5, null, true]) {
    assert.deepEqual(normalizeGacha({ stamps: 1, cards: badCards }).cards, {});
  }

  // normalize 幂等；不共享引用
  const raw = { stamps: 12, pulls: 7, srPity: 3, ssrPity: 20, guaranteed: true, cards: { 'object:ticket': 2 } };
  const once = normalizeGacha(raw);
  assert.deepEqual(normalizeGacha(once), once);
  once.cards['object:ticket'] = 99;
  assert.equal(normalizeGacha(raw).cards['object:ticket'], 2, 'normalize 返回全新对象，不共享 cards');
  assert.deepEqual(raw, { stamps: 12, pulls: 7, srPity: 3, ssrPity: 20, guaranteed: true, cards: { 'object:ticket': 2 } }, '不改入参');

  // addGachaStamps：+10 / 夹上限 / 其它字段保留
  assert.equal(addGachaStamps({ ...emptyGacha(), stamps: 0 }, 10).stamps, 10);
  assert.equal(addGachaStamps({ ...emptyGacha(), stamps: 9995 }, 10).stamps, 9999);
  assert.equal(addGachaStamps({ ...emptyGacha(), stamps: 9999 }, 10).stamps, 9999);
  const kept = addGachaStamps({ stamps: 3, pulls: 8, srPity: 2, ssrPity: 41, guaranteed: true, cards: { 'city:rio': 2 } }, 10);
  assert.deepEqual(kept, { stamps: 13, pulls: 8, srPity: 2, ssrPity: 41, guaranteed: true, cards: { 'city:rio': 2 } });
});

/* ── 4. 单抽 / 十连：消耗、结果、只改 gacha、不改入参 ────────────────────── */

test('单抽：扣 1 邮票、写卡册、只改 gacha、不改入参、changed:true；裸 secondLife 也可调用', () => {
  const state = deepFreeze(gachaState({ stamps: 10 }));
  const before = clone(state);
  const r = pullGacha(state, { count: 1, now: T0, seed: 'single-1' });
  assert.equal(r.ok, true);
  assert.equal(r.changed, true);
  assert.equal(r.inventory, undefined, '抽卡不碰库存');
  assert.notEqual(r.secondLife, state.secondLife);
  assert.deepEqual(state, before, '入参不得被修改');
  assertPull(r.pull, { count: 1, beforeStamps: 10, now: T0 });

  const res = r.pull.results[0];
  assert.equal(res.isNew, true, '新档首抽必是新卡');
  assert.equal(res.dupStamps, 0);
  assert.equal(r.pull.gained, 0);
  assert.equal(r.pull.stampsAfter, 9);
  assert.equal(r.secondLife.gacha.stamps, 9);
  assert.equal(r.secondLife.gacha.pulls, 1);
  assert.deepEqual(r.secondLife.gacha.cards, { [res.cardId]: 1 });
  assert.equal(r.secondLife.gacha.srPity, res.rarity === 'R' ? 1 : 0);
  assert.equal(r.secondLife.gacha.ssrPity, res.rarity === 'SSR' ? 0 : 1);
  assert.equal(
    r.secondLife.gacha.guaranteed,
    res.rarity === 'SSR' ? !res.featured : false,
    '只有 SSR 歪了才置大保底；非 SSR / 当期 SSR 都是 false',
  );
  // pull 里的计数 = 抽完后的状态计数
  assert.equal(r.pull.srPity, r.secondLife.gacha.srPity);
  assert.equal(r.pull.ssrPity, r.secondLife.gacha.ssrPity);
  assert.equal(r.pull.guaranteed, r.secondLife.gacha.guaranteed);

  // 只改 gacha：其它 secondLife 字段与 normalize(原状态) 完全一致
  const strip = (life) => { const { gacha, ...rest } = life; return rest; };
  assert.deepEqual(strip(r.secondLife), strip(normalizeSecondLife(state.secondLife)), '抽卡只改 gacha');
  assert.equal(r.secondLife.version, 3);
  assert.equal(r.secondLife.status, 'home');
  assert.deepEqual(r.secondLife.returns, []);
  assert.deepEqual(r.secondLife.basket, []);

  // 直接传裸 secondLife 也可（不带 inventory 的调用方）
  const bare = deepFreeze(normalizeSecondLife({ ...emptySecondLife(), gacha: { ...emptyGacha(), stamps: 5 } }));
  const rb = pullGacha(bare, { count: 1, now: T0, seed: 'single-bare' });
  assert.equal(rb.ok, true);
  assert.equal(rb.secondLife.gacha.stamps, 4);
  assert.equal(bare.gacha.stamps, 5, '裸 secondLife 也不被改');
});

test('十连：扣 10 邮票、必含 SR+、账目守恒、×N 记录正确；十连 = 连续 10 次单抽（逐张等价）', () => {
  const state = deepFreeze(gachaState({ stamps: 10 }));
  const before = clone(state);
  const r = pullGacha(state, { count: 10, now: T0, seed: 'ten-1' });
  assert.equal(r.ok, true);
  assert.equal(r.changed, true);
  assert.deepEqual(state, before, '入参不得被修改');
  assertPull(r.pull, { count: 10, beforeStamps: 10, now: T0 });
  assert.equal(r.pull.spent, 10);
  assert.equal(r.pull.results.length, 10);
  assert.equal(r.pull.stampsAfter, 0 + r.pull.gained);
  assert.equal(r.secondLife.gacha.stamps, r.pull.stampsAfter);
  assert.equal(r.secondLife.gacha.pulls, 10);
  assert.ok(r.pull.results.some((x) => x.rarity === 'SR' || x.rarity === 'SSR'), '十连至少一张 SR+');
  // 结果顺序与 isNew/dupStamps/×N 一致
  const counts = {};
  for (const res of r.pull.results) {
    const first = !counts[res.cardId];
    counts[res.cardId] = (counts[res.cardId] || 0) + 1;
    assert.equal(res.isNew, first, 'isNew = 此前没有（含本十连内先前的抽）');
    if (first) assert.equal(res.dupStamps, 0);
    else assert.equal(res.dupStamps, GACHA_RULES.dupStamps[res.rarity], '同卡重复 → 按稀有度换邮票');
  }
  // 抽完之后：卡册 ×N = 本十连里该卡出现次数（新档先前为空）
  for (const [id, n] of Object.entries(counts)) assert.equal(r.secondLife.gacha.cards[id], n, '×N = 本十连出现次数');
  for (const id of Object.keys(r.secondLife.gacha.cards)) assert.ok(CARD_BY_ID[id], '卡册只含合法卡: ' + id);
  assert.equal(Object.keys(r.secondLife.gacha.cards).length, Object.keys(counts).length);
  assert.equal(r.pull.srPity, r.secondLife.gacha.srPity);
  assert.equal(r.pull.ssrPity, r.secondLife.gacha.ssrPity);
  assert.equal(r.pull.guaranteed, r.secondLife.gacha.guaranteed);
  const strip = (life) => { const { gacha, ...rest } = life; return rest; };
  assert.deepEqual(strip(r.secondLife), strip(normalizeSecondLife(state.secondLife)), '十连也只改 gacha');

  // 逐张等价：同一初始状态 + 同一 now + 同一 seed，十连 ≡ 连做 10 次单抽
  const init = deepFreeze(normalizeSecondLife({
    ...emptySecondLife(),
    gacha: { stamps: 50, pulls: 7, srPity: 9, ssrPity: 12, guaranteed: true, cards: { 'object:ticket': 2, 'city:chengdu': 1 } },
  }));
  const ten = pullGacha(init, { count: 10, now: T0, seed: 'eq-seed' });
  assert.equal(ten.ok, true);
  let seqState = init;
  const seqResults = [];
  let seqGained = 0;
  for (let i = 0; i < 10; i++) {
    const one = pullGacha(seqState, { count: 1, now: T0, seed: 'eq-seed' });
    assert.equal(one.ok, true);
    assert.equal(one.pull.featuredId, ten.pull.featuredId);
    seqResults.push(...one.pull.results);
    seqGained += one.pull.gained;
    seqState = one.secondLife;
  }
  assert.deepEqual(ten.pull.results, seqResults, '十连逐张结果 = 10 次单抽逐张结果');
  assert.equal(ten.pull.gained, seqGained);
  assert.equal(ten.pull.stampsAfter, seqState.gacha.stamps);
  assert.deepEqual(ten.secondLife.gacha, seqState.gacha, '十连后的 gacha = 10 次单抽后的 gacha（计数/保底/卡册全一致）');

  // 无 seed 时也保持确定性：同一状态同 count 两次结果一致（默认 key + pulls 索引）
  const d1 = drawGacha({ gacha: { ...emptyGacha(), stamps: 10 }, count: 10, now: T0 });
  const d2 = drawGacha({ gacha: { ...emptyGacha(), stamps: 10 }, count: 10, now: T0 });
  assert.deepEqual(d1, d2, '无 seed 时同一输入仍确定');
});

test('余额不足 no-stamps / 非法 count bad-count：不扣邮票、不改状态、不返回 pull', () => {
  const zero = deepFreeze(gachaState({
    stamps: 0, pulls: 4, srPity: 2, ssrPity: 10, guaranteed: true, cards: { 'object:ticket': 2 },
  }));
  const frozenStr = JSON.stringify(zero);
  // 0 张单抽 → no-stamps
  let r = pullGacha(zero, { count: 1, now: T0, seed: 'no-stamps' });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'no-stamps');
  assert.equal(r.changed, false);
  assert.equal(r.pull, undefined);
  assert.deepEqual(r.secondLife, normalizeSecondLife(zero.secondLife), '失败状态 = 清洗后的原状态');
  assert.equal(r.secondLife.gacha.stamps, 0);
  assert.equal(r.secondLife.gacha.pulls, 4);
  assert.equal(r.secondLife.gacha.cards['object:ticket'], 2);
  assert.equal(JSON.stringify(zero), frozenStr, '失败不修改入参');
  // 9 张十连 → no-stamps（差 1 张也不给抽）
  const nine = gachaState({ stamps: 9 });
  r = pullGacha(nine, { count: 10, now: T0, seed: 'nine-ten' });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'no-stamps');
  assert.equal(r.secondLife.gacha.stamps, 9);
  assert.equal(r.secondLife.gacha.pulls, 0);
  // 9 张单抽可以
  r = pullGacha(nine, { count: 1, now: T0, seed: 'nine-one' });
  assert.equal(r.ok, true);
  assert.equal(r.secondLife.gacha.stamps, 8);
  // 0 张十连：bad-count 优先于 no-stamps（参数先校验）
  r = pullGacha(zero, { count: 5, now: T0, seed: 'bad-first' });
  assert.equal(r.reason, 'bad-count');

  // 非法 count：只认数字 1 或 10
  for (const bad of [0, 2, 5, 11, -1, 1.5, '1', '10', ' 1', null, undefined, true, false, NaN, Infinity, {}, [], [1], [10]]) {
    const st = deepFreeze(gachaState({ stamps: 20, pulls: 3, srPity: 1, ssrPity: 5, guaranteed: true, cards: { 'city:rio': 2 } }));
    const before = clone(st);
    const rr = pullGacha(st, { count: bad, now: T0, seed: 'bad-count' });
    assert.equal(rr.ok, false, '非法 count 应拒绝: ' + String(bad));
    assert.equal(rr.reason, 'bad-count');
    assert.equal(rr.changed, false);
    assert.equal(rr.pull, undefined);
    assert.deepEqual(rr.secondLife, normalizeSecondLife(st.secondLife));
    assert.equal(rr.secondLife.gacha.stamps, 20, '非法 count 不扣邮票: ' + String(bad));
    assert.equal(rr.secondLife.gacha.pulls, 3);
    assert.deepEqual(st, before, '非法 count 不改入参');
  }
  // drawGacha 同样拒绝（不依赖路由层校验）
  for (const count of [0, 2, 5, 11, '10', true, null, undefined]) {
    const rr = drawGacha({ gacha: { ...emptyGacha(), stamps: 50 }, count, now: T0, seed: 'pure-bad' });
    assert.equal(rr.ok, false);
    assert.equal(rr.reason, 'bad-count');
    assert.equal(rr.gacha, undefined);
    assert.equal(rr.pull, undefined);
  }
  assert.equal(drawGacha({ gacha: { ...emptyGacha(), stamps: 0 }, count: 1, now: T0, seed: 'pure-no' }).reason, 'no-stamps');
});

/* ── 5. 基础概率 / 当期 50/50 / 全池可达（无保底首抽）────────────────────── */

test('基础概率：SSR 3% / SR 17% / R 80%；SSR 当期约 50%；132 张卡都能抽到；SSR 只出 12 深度城', () => {
  const N = 6000;
  const rc = { SSR: 0, SR: 0, R: 0 };
  const ssrFeat = { yes: 0, no: 0 };
  const seen = new Map();
  const ssrSeen = new Set();
  const ssrNonDeep = new Set();
  for (let i = 0; i < N; i++) {
    // 每次都是全新无保底状态（pulls=0/srPity=0/ssrPity=0/guaranteed=false）→ 测的是基础概率
    // （pulls 恒为 0 → 不会触发第 10 抽的启程保底；启程保底由后面的专门用例覆盖）
    const r = drawGacha({ gacha: FRESH_PULL, count: 1, now: T0, seed: 'rate-' + i });
    assert.equal(r.ok, true);
    const res = r.pull.results[0];
    rc[res.rarity] += 1;
    seen.set(res.cardId, (seen.get(res.cardId) || 0) + 1);
    if (res.rarity === 'SSR') {
      ssrSeen.add(res.cardId);
      if (!DEEP_IDS.includes(res.cardId.slice('city:'.length))) ssrNonDeep.add(res.cardId);
      if (res.featured) ssrFeat.yes += 1;
      else ssrFeat.no += 1;
    }
  }
  assert.equal(ssrNonDeep.size, 0, 'SSR 只会出 12 个深度城（标准城不进 SSR 池）: ' + [...ssrNonDeep].join(','));
  assert.equal(ssrSeen.size, 12, '12 张 SSR 都可抽到');
  const pSSR = rc.SSR / N;
  const pSR = rc.SR / N;
  const pR = rc.R / N;
  // 固定 seed 下实际值约 2.73% / 17.53% / 79.73%；留出合理统计容差，但必须明显落在 3/17/80 附近
  assert.ok(pSSR >= 0.022 && pSSR <= 0.038, 'SSR 基础概率应约 3%，实际 ' + (pSSR * 100).toFixed(2) + '%');
  assert.ok(pSR >= 0.15 && pSR <= 0.20, 'SR 基础概率应约 17%，实际 ' + (pSR * 100).toFixed(2) + '%');
  assert.ok(pR >= 0.77 && pR <= 0.83, 'R 基础概率应约 80%，实际 ' + (pR * 100).toFixed(2) + '%');
  assert.equal(rc.SSR + rc.SR + rc.R, N);

  // 当期 50/50：SSR 里 featured 比例应约一半（样本里实际约 38%；容差 32%..68%）
  const ssrTotal = rc.SSR;
  assert.equal(ssrFeat.yes + ssrFeat.no, ssrTotal);
  const pFeat = ssrFeat.yes / ssrTotal;
  assert.ok(pFeat >= 0.32 && pFeat <= 0.68, 'SSR 当期概率应约 50%，实际 ' + (pFeat * 100).toFixed(1) + '%');

  // 卡池可达：132 张都出现过（100 城 + 16 朋友 + 16 物件；含本期 SSR 与其它 11 城）
  for (const c of SL_CARDS) assert.ok(seen.get(c.id) > 0, '卡池里应能抽到: ' + c.id);
  assert.equal(seen.size, 132);
  assert.equal([...seen.keys()].filter((id) => CARD_BY_ID[id].kind === 'city').length, 100, '100 城全部可达');
  assert.equal([...seen.keys()].filter((id) => CARD_BY_ID[id].rarity === 'SR').length, 38);
  assert.equal([...seen.keys()].filter((id) => CARD_BY_ID[id].rarity === 'R').length, 82);
});

/* ── 6. 硬保底：SR+ 10 抽 / SSR 60 抽；计数延续 ───────────────────────────── */

test('SR+ 10 抽硬保底：第 10 抽必 SR+（SSR 仍按 3% 判）；抽到 SR/SSR 清零；十连必含 SR+', () => {
  const base = { ...emptyGacha(), stamps: 2 };
  const seedR = findSeed({ ...base, stamps: 1 }, 'R');
  const seedSR = findSeed({ ...base, stamps: 1 }, 'SR');
  const seedSSR = findSeed({ ...base, stamps: 1 }, 'SSR');

  // srPity=9 + 基础 R 的 seed → 强制 SR（不是 R）；srPity 归零，ssrPity 继续 +1
  let g = { ...emptyGacha(), stamps: 2, srPity: 9, ssrPity: 0 };
  let r = drawGacha({ gacha: g, count: 1, now: T0, seed: seedR });
  assert.equal(r.pull.results[0].rarity, 'SR', '连续 9 抽未出 SR+ → 第 10 抽必 SR+');
  assert.equal(r.gacha.srPity, 0);
  assert.equal(r.gacha.ssrPity, 1);
  // srPity=9 + 基础 SSR 的 seed → 仍是 SSR（保底不压 SSR）
  g = { ...emptyGacha(), stamps: 2, srPity: 9, ssrPity: 0 };
  r = drawGacha({ gacha: g, count: 1, now: T0, seed: seedSSR });
  assert.equal(r.pull.results[0].rarity, 'SSR');
  assert.equal(r.gacha.srPity, 0);
  assert.equal(r.gacha.ssrPity, 0);
  // srPity=9 + 基础 SR 的 seed → SR
  g = { ...emptyGacha(), stamps: 2, srPity: 9, ssrPity: 0 };
  r = drawGacha({ gacha: g, count: 1, now: T0, seed: seedSR });
  assert.equal(r.pull.results[0].rarity, 'SR');

  // 从零开始 10 连：找到「前 9 抽全 R」的 seed → 第 10 抽同时触发 SR+ 保底与启程保底 → 必 SSR
  let demo10 = null;
  for (let i = 0; i < 800 && !demo10; i++) {
    const rr = drawGacha({ gacha: { ...emptyGacha(), stamps: 10 }, count: 10, now: T0, seed: 'sr-pity-' + i });
    if (rr.pull.results.slice(0, 9).every((x) => x.rarity === 'R')) demo10 = rr;
  }
  assert.ok(demo10, '应能找到前 9 抽全 R 的十连 seed');
  assert.equal(demo10.pull.results[9].rarity, 'SSR', '前 9 抽全 R → 第 10 抽触发启程保底（比 SR+ 保底更强）→ SSR');
  assert.equal(demo10.gacha.srPity, 0, '第 10 抽出了 SR+ → srPity 归零');
  assert.equal(demo10.gacha.ssrPity, 0, '第 10 抽出 SSR → ssrPity 归零');
  assert.equal(demo10.pull.results.filter((x) => x.rarity !== 'R').length >= 1, true);

  // 任意 200 个十连 seed（从零开始）：至少 1 张 SR+，且（V3.2 启程保底）必含 SSR；
  // 若前 9 抽无 SSR，则第 10 抽必 SSR
  for (let i = 0; i < 200; i++) {
    const rr = drawGacha({ gacha: { ...emptyGacha(), stamps: 10 }, count: 10, now: T0, seed: 'ten-sr-' + i });
    assert.equal(rr.ok, true);
    assert.ok(rr.pull.results.some((x) => x.rarity === 'SR' || x.rarity === 'SSR'), '十连至少一张 SR+（seed ' + i + '）');
    assert.ok(rr.pull.results.some((x) => x.rarity === 'SSR'), '新手十连必含 SSR（seed ' + i + '）');
    if (rr.pull.results.slice(0, 9).every((x) => x.rarity !== 'SSR')) {
      assert.equal(rr.pull.results[9].rarity, 'SSR', '前 9 抽无 SSR → 第 10 抽必 SSR（启程保底）');
    }
    // 十连末 srPity 可以 > 0（例如第 1 抽出了 SR+，之后连续 9 抽 R → srPity=9，下一抽必 SR+），
    // 但绝不会留下「10 连无 SR+」；范围必须合法，且若为 9 则下一抽被硬保底。
    assert.ok(rr.gacha.srPity >= 0 && rr.gacha.srPity <= 9);
    if (rr.gacha.srPity === 9) {
      const nxt = drawGacha({ gacha: { ...rr.gacha, stamps: 10 }, count: 1, now: T0, seed: 'after-9-' + i });
      assert.notEqual(nxt.pull.results[0].rarity, 'R', 'srPity=9 时下一抽必 SR+');
    }
  }
});

/* ── 6b. V3.2 启程保底：账号累计前 10 抽内必出至少 1 张 SSR ─────────────────── */

test('启程保底（V3.2）：累计前 10 抽内必出 SSR；前 9 抽已出 SSR 不重复强塞；pulls>=10 不生效；与 50/50、60 保底叠加', () => {
  assert.equal(GACHA_RULES.beginnerSSR, 10, 'rules.beginnerSSR = 10');

  // 1) 单抽路径：从零开始的 10 次单抽必含 SSR；前 9 抽无 SSR 时第 10 抽必 SSR
  for (let i = 0; i < 150; i++) {
    let g = { ...emptyGacha(), stamps: 10 };
    const rarities = [];
    for (let k = 0; k < 10; k++) {
      const r = drawGacha({ gacha: g, count: 1, now: T0, seed: 'beginner-single-' + i });
      assert.equal(r.ok, true);
      rarities.push(r.pull.results[0].rarity);
      g = r.gacha;
    }
    assert.ok(rarities.includes('SSR'), '10 次单抽内必含 SSR（seed ' + i + '）');
    if (!rarities.slice(0, 9).includes('SSR')) assert.equal(rarities[9], 'SSR', '前 9 抽无 SSR → 第 10 抽必 SSR');
    assert.equal(g.pulls, 10);
  }

  // 2) 模拟「前 9 抽已出过 SSR」：pulls=9 但 ssrPity=0（SSR 恰在第 9 抽）或 8（SSR 在第 1 抽、
  //    之后 8 抽没出）→ 第 10 抽不额外强塞；找基础为 R 的 seed 验证仍出 R
  const P0 = { ...emptyGacha(), stamps: 5, pulls: 9, ssrPity: 0, srPity: 0, guaranteed: false };
  const seedR9 = findSeed(P0, 'R'); // 第 10 抽（pulls=9）基础稀有度 = R 的 seed
  {
    const r = drawGacha({ gacha: P0, count: 1, now: T0, seed: seedR9 });
    assert.equal(r.pull.results[0].rarity, 'R', '前 9 抽已出 SSR（ssrPity=0）→ 第 10 抽不强制 SSR，照常出 R');
    assert.equal(r.gacha.ssrPity, 1);
    assert.equal(r.gacha.pulls, 10);
  }
  {
    const P8 = { ...P0, ssrPity: 8 }; // 第 1 抽 SSR，之后 8 抽没出 → 第 9 抽后 ssrPity=8
    const r = drawGacha({ gacha: P8, count: 1, now: T0, seed: seedR9 });
    assert.equal(r.pull.results[0].rarity, 'R', '前 9 抽已出 SSR（ssrPity=8 < 9）→ 第 10 抽不强制 SSR');
    assert.equal(r.gacha.ssrPity, 9);
    assert.equal(r.gacha.pulls, 10);
  }
  // 端到端：真抽 9 次且其中出过 SSR → 第 10 抽用「基础 R」的 seed 仍出 R（不重复强塞）
  {
    let g = { ...emptyGacha(), stamps: 10 };
    let first9 = [];
    for (let i = 0; i < 200; i++) {
      let gg = { ...emptyGacha(), stamps: 10 };
      const arr = [];
      for (let k = 0; k < 9; k++) {
        const r = drawGacha({ gacha: gg, count: 1, now: T0, seed: 'first9-ssr-' + i });
        arr.push(r.pull.results[0].rarity);
        gg = r.gacha;
      }
      if (arr.includes('SSR')) { g = gg; first9 = arr; break; }
    }
    assert.ok(first9.includes('SSR'), '应能找到前 9 抽出过 SSR 的 seed');
    assert.equal(g.pulls, 9);
    assert.ok(g.ssrPity <= 8, '前 9 抽已出 SSR → ssrPity 最大 8');
    const seedR = findSeed(g, 'R'); // 该状态（pulls=9, ssrPity<=8）下基础为 R 的 seed
    const tenth = drawGacha({ gacha: g, count: 1, now: T0, seed: seedR });
    assert.equal(tenth.pull.results[0].rarity, 'R', '前 9 抽已出过 SSR → 第 10 抽不再强制 SSR（基础 R 就出 R）');
    assert.equal(tenth.gacha.pulls, 10);
  }

  // 3) 前 9 抽无 SSR（pulls=9, ssrPity=9）→ 第 10 抽即使基础是 R 也强制 SSR（与 SR+ 保底无关：
  //    即使 srPity=0，也必 SSR；反之 srPity=9 时 SSR 也优先）
  {
    const B = { ...P0, ssrPity: 9 };
    const r = drawGacha({ gacha: B, count: 1, now: T0, seed: seedR9 });
    assert.equal(r.pull.results[0].rarity, 'SSR', '前 9 抽无 SSR → 第 10 抽必 SSR（即使基础 R、srPity=0）');
    assert.equal(r.gacha.pulls, 10);
    assert.equal(r.gacha.ssrPity, 0);
    assert.equal(r.gacha.srPity, 0);
    assert.equal(r.gacha.guaranteed, !r.pull.results[0].featured, '启程 SSR 也走 50/50 大保底规则：歪了 → guaranteed=true');
    assert.ok(DEEP_IDS.includes(r.pull.results[0].cardId.slice('city:'.length)), '启程 SSR 只会是 12 个深度城之一');
    // srPity=9 时同样 SSR 优先
    const B2 = { ...B, srPity: 9 };
    const r2 = drawGacha({ gacha: B2, count: 1, now: T0, seed: seedR9 });
    assert.equal(r2.pull.results[0].rarity, 'SSR', '启程保底（SSR）优先于 SR+ 保底');
    assert.equal(r2.gacha.srPity, 0);
    assert.equal(r2.gacha.ssrPity, 0);
  }

  // 4) 与 50/50 大保底叠加：第 10 抽强制 SSR 的当期/歪了照常影响 guaranteed
  {
    const B = { ...P0, ssrPity: 9 }; // guaranteed=false
    const missSeed = findSsrSeed(B, false, { now: T0 }); // 第 10 抽会歪的 seed（forced SSR）
    const miss = drawGacha({ gacha: B, count: 1, now: T0, seed: missSeed });
    assert.equal(miss.pull.results[0].rarity, 'SSR');
    assert.equal(miss.pull.results[0].featured, false);
    assert.equal(miss.gacha.guaranteed, true, '启程 SSR 歪了 → 下次 SSR 必为当期');
    assert.notEqual(miss.pull.results[0].cardId, featuredCardId(T0));
    const hitSeed = findSsrSeed(B, true, { now: T0 });
    const hit = drawGacha({ gacha: B, count: 1, now: T0, seed: hitSeed });
    assert.equal(hit.pull.results[0].featured, true);
    assert.equal(hit.pull.results[0].cardId, featuredCardId(T0));
    assert.equal(hit.gacha.guaranteed, false);
    // 已带大保底（guaranteed=true）进入第 10 抽 → 启程 SSR 必为当期
    const G = { ...B, guaranteed: true };
    for (let i = 0; i < 8; i++) {
      const r = drawGacha({ gacha: G, count: 1, now: T0, seed: 'beginner-guaranteed-' + i });
      assert.equal(r.pull.results[0].rarity, 'SSR', '前 9 抽无 SSR → 第 10 抽必 SSR');
      assert.equal(r.pull.results[0].featured, true, '大保底 + 启程 SSR → 必为当期');
      assert.equal(r.pull.results[0].cardId, featuredCardId(T0));
      assert.equal(r.gacha.guaranteed, false, '抽到当期后清除大保底');
    }
  }

  // 5) pulls >= 10 后启程保底不生效：pulls=10 / 11、ssrPity=9（前 10 抽无 SSR？此处为边界构造）
  //    且 srPity=0 → 基础 R 的 seed 出 R，不再强制 SSR；ssrPity 正常累加
  {
    const P10 = { ...P0, pulls: 10, ssrPity: 9 };
    const seedR10 = findSeed(P10, 'R');
    const r = drawGacha({ gacha: P10, count: 1, now: T0, seed: seedR10 });
    assert.equal(r.pull.results[0].rarity, 'R', 'pulls=10 后启程保底失效：即使 ssrPity=9，基础 R 仍出 R');
    assert.equal(r.gacha.pulls, 11);
    assert.equal(r.gacha.ssrPity, 10);
    const P11 = { ...P0, pulls: 11, ssrPity: 9 };
    const seedR11 = findSeed(P11, 'R');
    const r11 = drawGacha({ gacha: P11, count: 1, now: T0, seed: seedR11 });
    assert.equal(r11.pull.results[0].rarity, 'R', 'pulls=11 后启程保底不生效');
    assert.equal(r11.gacha.ssrPity, 10);
  }

  // 6) 与 60 抽硬保底叠加：pulls=9 时 ssrPity=59（异常/跨期构造）→ 仍必 SSR；
  //    pulls=10 之后 ssrPity=59 的 60 抽硬保底照常生效
  {
    const B = { ...P0, ssrPity: 59, guaranteed: false };
    const r = drawGacha({ gacha: B, count: 1, now: T0, seed: seedR9 });
    assert.equal(r.pull.results[0].rarity, 'SSR', '启程保底与 60 抽保底叠加 → 必 SSR');
    assert.equal(r.gacha.ssrPity, 0);
    const P60 = { ...P0, pulls: 100, ssrPity: 59, guaranteed: false };
    const seedR = findSeed({ ...P60, ssrPity: 0 }, 'R');
    const r60 = drawGacha({ gacha: P60, count: 1, now: T0, seed: seedR });
    assert.equal(r60.pull.results[0].rarity, 'SSR', 'pulls>=10 后 60 抽硬保底仍生效');
    assert.equal(r60.gacha.ssrPity, 0);
  }
});

test('SSR 60 抽硬保底：第 60 抽必 SSR；与 SR+ 保底叠加时 SSR 优先；计数延续', () => {
  const base = { ...emptyGacha(), stamps: 2 };
  const seedR = findSeed({ ...base, stamps: 1 }, 'R');

  // ssrPity=59 + 基础 R 的 seed → 强制 SSR（哪怕基础是 R）
  let g = { ...emptyGacha(), stamps: 2, ssrPity: 59, srPity: 0, guaranteed: false };
  let r = drawGacha({ gacha: g, count: 1, now: T0, seed: seedR });
  assert.equal(r.pull.results[0].rarity, 'SSR', '连续 59 抽未出 SSR → 第 60 抽必 SSR');
  assert.equal(r.gacha.ssrPity, 0);
  assert.equal(r.gacha.srPity, 0);
  // 不依赖这次 SSR 是当期还是歪了：只断言它是合法的 12 城之一，以及大保底随结果正确设置
  assert.ok(r.pull.results[0].cardId.startsWith('city:'));
  assert.equal(r.gacha.guaranteed, r.pull.results[0].featured ? false : true);

  // 两条保底叠加：ssrPity=58 + srPity=9 + 基础 R → 这抽是 SR（不是 SSR），ssrPity 到 59；下一抽必 SSR
  g = { ...emptyGacha(), stamps: 3, ssrPity: 58, srPity: 9, guaranteed: false };
  r = drawGacha({ gacha: g, count: 1, now: T0, seed: seedR });
  assert.equal(r.pull.results[0].rarity, 'SR', '第 59 抽无 SSR 且触发 SR+ 保底 → SR；SSR 硬保底留给第 60 抽');
  assert.equal(r.gacha.ssrPity, 59);
  assert.equal(r.gacha.srPity, 0);
  const r2 = drawGacha({ gacha: r.gacha, count: 1, now: T0, seed: seedR });
  assert.equal(r2.pull.results[0].rarity, 'SSR', 'ssrPity=59 → 下一抽（第 60 抽）必 SSR');
  assert.equal(r2.gacha.ssrPity, 0);
  assert.equal(r2.gacha.srPity, 0);

  // 过了新手期（pulls=10；启程保底不再生效）再连抽 60 次：必出 SSR；
  // 找到「前 59 抽无 SSR」的 seed → 第 60 抽必 SSR（V3.2 启程保底不影响 60 抽硬保底）
  let demo60 = null;
  for (let i = 0; i < 300 && !demo60; i++) {
    let gg = { ...emptyGacha(), stamps: 60, pulls: 10 };
    let firstSsrAt = -1;
    for (let k = 0; k < 60; k++) {
      const rr = drawGacha({ gacha: gg, count: 1, now: T0, seed: 'ssr-pity-' + i });
      assert.equal(rr.ok, true);
      const isSsr = rr.pull.results[0].rarity === 'SSR';
      // 前 59 抽都没出 SSR 时，第 60 抽（k=59）必是 SSR；记下「抽前状态」供断言
      if (k === 59 && firstSsrAt < 0 && isSsr) demo60 = { last: rr, before: gg };
      if (isSsr && firstSsrAt < 0) firstSsrAt = k;
      gg = rr.gacha;
    }
    assert.ok(firstSsrAt >= 0 && firstSsrAt <= 59, '60 抽内必出 SSR（seed ' + i + '）');
  }
  assert.ok(demo60, '应能找到前 59 抽无 SSR 的 seed');
  assert.equal(demo60.before.pulls, 69, '抽前累计 10 + 59 = 69 抽（已过新手期）');
  assert.equal(demo60.before.ssrPity, 59, '前 59 抽无 SSR → ssrPity 累计到 59');
  assert.equal(demo60.last.pull.results[0].rarity, 'SSR', '第 60 抽必 SSR');
  assert.equal(demo60.last.gacha.ssrPity, 0);

  // 任意 20 个 60 连（从 pulls=10 开始）：都至少 1 张 SSR
  for (let i = 0; i < 20; i++) {
    let gg = { ...emptyGacha(), stamps: 60, pulls: 10 };
    let ssr = 0;
    for (let k = 0; k < 60; k++) {
      const rr = drawGacha({ gacha: gg, count: 1, now: T0, seed: 'sixty-any-' + i });
      if (rr.pull.results[0].rarity === 'SSR') ssr += 1;
      gg = rr.gacha;
    }
    assert.ok(ssr >= 1, '60 抽必出 SSR（seed ' + i + '）');
  }
});

test('计数跨调用延续：R 累加两条、SR 清 srPity、SSR 清两条；跨周不重置；大保底只在当期 SSR 时清除', () => {
  // 从 0 开始：R → R → SR → R → SSR（自然抽，跨周继续）
  let g = { ...emptyGacha(), stamps: 100, pulls: 0, srPity: 0, ssrPity: 0, guaranteed: false, cards: {} };
  const week2 = T0 + WEEK;
  assert.notEqual(featuredCardId(T0), featuredCardId(week2), '跨周 → 当期远方换城');

  let seed = findSeed(g, 'R', { now: T0 });
  let r = drawGacha({ gacha: g, count: 1, now: T0, seed });
  assert.equal(r.pull.results[0].rarity, 'R');
  g = r.gacha;
  assert.equal(g.srPity, 1, 'R → srPity+1');
  assert.equal(g.ssrPity, 1, 'R → ssrPity+1');
  assert.equal(g.guaranteed, false);
  assert.equal(g.pulls, 1);

  seed = findSeed(g, 'R', { now: T0 });
  r = drawGacha({ gacha: g, count: 1, now: T0, seed });
  g = r.gacha;
  assert.equal(g.srPity, 2);
  assert.equal(g.ssrPity, 2);
  assert.equal(g.pulls, 2);

  seed = findSeed(g, 'SR', { now: T0 });
  r = drawGacha({ gacha: g, count: 1, now: T0, seed });
  g = r.gacha;
  assert.equal(r.pull.results[0].rarity, 'SR');
  assert.equal(g.srPity, 0, 'SR → srPity 清零');
  assert.equal(g.ssrPity, 3, 'SR → ssrPity 继续 +1');
  assert.equal(g.pulls, 3);

  // 跨周继续：计数不因换周/换期重置（仍用 R 累加）
  seed = findSeed(g, 'R', { now: week2 });
  r = drawGacha({ gacha: g, count: 1, now: week2, seed });
  g = r.gacha;
  assert.equal(r.pull.results[0].rarity, 'R');
  assert.equal(r.pull.featuredId, featuredCardId(week2), '跨周抽卡用新一周的当期');
  assert.equal(g.srPity, 1);
  assert.equal(g.ssrPity, 4, '跨周后 ssrPity 从 3 → 4（不重置）');
  assert.equal(g.pulls, 4);

  // 自然 SSR（跨周）：清两条；guaranteed 视是否当期而定
  seed = findSeed(g, 'SSR', { now: week2, max: 3000 });
  r = drawGacha({ gacha: g, count: 1, now: week2, seed });
  g = r.gacha;
  assert.equal(r.pull.results[0].rarity, 'SSR');
  assert.equal(r.pull.results[0].cardId.startsWith('city:'), true);
  assert.equal(g.srPity, 0, 'SSR → srPity 清零');
  assert.equal(g.ssrPity, 0, 'SSR → ssrPity 清零');
  assert.equal(g.guaranteed, !r.pull.results[0].featured, '歪了 → guaranteed=true；当期 → false');
  assert.equal(g.pulls, 5);

  // 会话往返（JSON 序列化再读回）后计数/卡册/邮票原样延续
  const round = normalizeSecondLife({ ...emptySecondLife(), gacha: JSON.parse(JSON.stringify(g)) });
  assert.deepEqual(round.gacha, g, '跨会话（持久化往返）不丢计数/卡册/邮票，也不重送');
  const next = drawGacha({ gacha: round.gacha, count: 1, now: week2, seed: 'after-roundtrip' });
  assert.equal(next.gacha.pulls, 6);
  assert.equal(next.gacha.stamps, g.stamps - 1 + next.pull.gained);
  for (const id of Object.keys(next.gacha.cards)) assert.ok(CARD_BY_ID[id]);
});

/* ── 7. 大保底：50/50、歪了下次必出、跨周/跨期延续 ─────────────────────────── */

test('大保底：SSR 当期 50/50；歪了下次 SSR 必为当期；跨周/跨期延续；非 SSR 不清除', () => {
  const base = { ...emptyGacha(), stamps: 100, pulls: 0, srPity: 0, ssrPity: 59, guaranteed: false };
  const feat0 = featuredCardId(T0);
  const week2 = T0 + WEEK;
  const feat1 = featuredCardId(week2);
  assert.notEqual(feat0, feat1);

  // 歪了：forced SSR（ssrPity=59）且 coin 落在非当期 → 其它 11 城之一，guaranteed=true
  const missSeed = findSsrSeed(base, false, { now: T0 });
  let r = drawGacha({ gacha: base, count: 1, now: T0, seed: missSeed });
  assert.equal(r.pull.results[0].rarity, 'SSR');
  assert.equal(r.pull.results[0].featured, false, '歪了');
  assert.notEqual(r.pull.results[0].cardId, feat0);
  assert.ok(r.pull.results[0].cardId.startsWith('city:'));
  assert.ok(DEEP_IDS.includes(r.pull.results[0].cardId.slice(5)), '歪到的仍是 12 个深度城之一（不是限定池外）');
  assert.equal(r.gacha.guaranteed, true, '歪了 → 下次 SSR 必为当期');
  assert.equal(r.pull.guaranteed, true);

  // 中间抽到非 SSR：大保底不清除、计数继续
  const g1 = r.gacha; // pulls=1, srPity=0, ssrPity=0, guaranteed=true
  const nonSeed = findSeed(g1, 'R', { now: week2 });
  const non = drawGacha({ gacha: g1, count: 1, now: week2, seed: nonSeed });
  assert.equal(non.pull.results[0].rarity, 'R');
  assert.equal(non.gacha.guaranteed, true, '非 SSR 不清除大保底');
  assert.equal(non.gacha.srPity, 1);
  assert.equal(non.gacha.ssrPity, 1);

  // 跨周强行 SSR：即使 coin 原本会歪（在「无大保底」探针上找会歪的 seed），
  // 因为 guaranteed=true 必须给新一期的当期（feat1），并清除大保底
  const g2 = { ...non.gacha, ssrPity: 59, stamps: 100 };
  const g2Probe = { ...g2, guaranteed: false }; // 探针：同一 pulls/计数，找「没有大保底时会歪」的 seed
  const missSeed2 = findSsrSeed(g2Probe, false, { now: week2 });
  const hit = drawGacha({ gacha: g2, count: 1, now: week2, seed: missSeed2 });
  assert.equal(hit.pull.results[0].rarity, 'SSR');
  assert.equal(hit.pull.results[0].featured, true, '大保底：下张 SSR 必为当期（跨周/跨期延续）');
  assert.equal(hit.pull.results[0].cardId, feat1, '当期 = 新一周的远方，不是上周的');
  assert.equal(hit.gacha.guaranteed, false, '抽到当期后清除大保底');
  assert.equal(hit.pull.guaranteed, false);

  // 没歪（当期）时：guaranteed 保持 false；下一次 SSR 仍按 50/50
  const hitSeed = findSsrSeed(base, true, { now: T0 });
  const h = drawGacha({ gacha: base, count: 1, now: T0, seed: hitSeed });
  assert.equal(h.pull.results[0].featured, true);
  assert.equal(h.pull.results[0].cardId, feat0);
  assert.equal(h.gacha.guaranteed, false);
  // 再歪一次 → 又是 true；再强制 SSR → 必当期
  const missAgainBase = { ...h.gacha, ssrPity: 59, stamps: 100 };
  const missSeed3 = findSsrSeed(missAgainBase, false, { now: T0 });
  const missAgain = drawGacha({ gacha: missAgainBase, count: 1, now: T0, seed: missSeed3 });
  assert.equal(missAgain.pull.results[0].featured, false);
  assert.equal(missAgain.gacha.guaranteed, true);
  const g3 = { ...missAgain.gacha, ssrPity: 59, stamps: 100 };
  // 在「无大保底」探针上找一个会歪的 seed → guaranteed=true 时必须当期
  const g3Probe = { ...g3, guaranteed: false };
  const anyMiss = findSsrSeed(g3Probe, false, { now: T0 });
  const forcedHit = drawGacha({ gacha: g3, count: 1, now: T0, seed: anyMiss });
  assert.equal(forcedHit.pull.results[0].featured, true, 'guaranteed=true：无论 50/50 结果都出当期');
  assert.equal(forcedHit.pull.results[0].cardId, feat0);
  assert.equal(forcedHit.gacha.guaranteed, false);

  // 当期/歪了都只影响 SSR 的大保底，不影响 SR / R 的保底计数
  assert.equal(missAgain.gacha.srPity, 0);
  assert.equal(missAgain.gacha.ssrPity, 0);
});

/* ── 8. 重复卡换邮票 / ×N / 上限 ─────────────────────────────────────────── */

test('重复卡换邮票：R+1 / SR+3 / SSR+10；isNew 与 ×N 记录；十连内重复；9999 上限账目守恒', () => {
  // 同一状态 + 同一 seed → 同一张卡；预先拥有它 → 变重复
  const base = { ...emptyGacha(), stamps: 20 };

  // R +1
  let seed = findSeed(base, 'R');
  let first = drawGacha({ gacha: base, count: 1, now: T0, seed });
  let cardId = first.pull.results[0].cardId;
  assert.equal(first.pull.results[0].rarity, 'R');
  assert.equal(first.pull.results[0].isNew, true);
  assert.equal(first.pull.results[0].dupStamps, 0);
  assert.equal(first.gacha.stamps, 19, '新卡：20 - 1');
  assert.equal(first.gacha.cards[cardId], 1);
  let dup = drawGacha({ gacha: { ...base, cards: { [cardId]: 2 } }, count: 1, now: T0, seed });
  assert.equal(dup.pull.results[0].cardId, cardId, '同状态同 seed → 同一张卡');
  assert.equal(dup.pull.results[0].isNew, false);
  assert.equal(dup.pull.results[0].dupStamps, 1, 'R 重复 +1');
  assert.equal(dup.pull.gained, 1);
  assert.equal(dup.pull.stampsAfter, 20, '20 - 1 + 1');
  assert.equal(dup.gacha.stamps, 20);
  assert.equal(dup.gacha.cards[cardId], 3, '×N 记录 +1（2 → 3）');

  // SR +3
  seed = findSeed(base, 'SR');
  first = drawGacha({ gacha: base, count: 1, now: T0, seed });
  cardId = first.pull.results[0].cardId;
  assert.equal(first.pull.results[0].rarity, 'SR');
  dup = drawGacha({ gacha: { ...base, cards: { [cardId]: 1 } }, count: 1, now: T0, seed });
  assert.equal(dup.pull.results[0].isNew, false);
  assert.equal(dup.pull.results[0].dupStamps, 3, 'SR 重复 +3');
  assert.equal(dup.pull.gained, 3);
  assert.equal(dup.gacha.stamps, 22, '20 - 1 + 3');
  assert.equal(dup.gacha.cards[cardId], 2);

  // SSR +10（强制 ssrPity=59；歪了也照样按 SSR 换 10）
  const ssrBase = { ...base, ssrPity: 59, guaranteed: false };
  seed = findSsrSeed(ssrBase, false, { now: T0 });
  first = drawGacha({ gacha: ssrBase, count: 1, now: T0, seed });
  cardId = first.pull.results[0].cardId;
  assert.equal(first.pull.results[0].rarity, 'SSR');
  assert.equal(first.pull.results[0].featured, false);
  dup = drawGacha({ gacha: { ...ssrBase, cards: { [cardId]: 1 } }, count: 1, now: T0, seed });
  assert.equal(dup.pull.results[0].cardId, cardId);
  assert.equal(dup.pull.results[0].isNew, false);
  assert.equal(dup.pull.results[0].dupStamps, 10, 'SSR 重复 +10');
  assert.equal(dup.pull.gained, 10);
  assert.equal(dup.gacha.stamps, 29, '20 - 1 + 10');
  assert.equal(dup.gacha.cards[cardId], 2);
  assert.equal(dup.gacha.guaranteed, true, '歪了 → 大保底仍生效（与换邮票无关）');

  // 全 132 张已拥有 → 十连十张全重复；gained/dupStamps/×N/账目守恒
  const allOwned = Object.fromEntries(SL_CARDS.map((c) => [c.id, 1]));
  const tenG = { ...emptyGacha(), stamps: 100, cards: allOwned };
  const ten = drawGacha({ gacha: tenG, count: 10, now: T0, seed: 'dup-ten' });
  assert.equal(ten.pull.results.length, 10);
  assert.ok(ten.pull.results.every((x) => x.isNew === false), '全拥有 → 十张全重复');
  const occ = {};
  let dupSum = 0;
  for (const res of ten.pull.results) {
    assert.equal(res.dupStamps, GACHA_RULES.dupStamps[res.rarity], '重复换邮票按稀有度足额');
    dupSum += res.dupStamps;
    occ[res.cardId] = (occ[res.cardId] || 0) + 1;
  }
  assert.equal(ten.pull.gained, dupSum);
  assert.equal(ten.pull.stampsAfter, 100 - 10 + dupSum);
  assert.equal(ten.gacha.stamps, ten.pull.stampsAfter);
  for (const [id, n] of Object.entries(occ)) assert.equal(ten.gacha.cards[id], 1 + n, '×N 记录累加: ' + id);
  assert.equal(Object.values(ten.gacha.cards).reduce((a, b) => a + b, 0), 132 + 10, '总获得次数 = 原 132 + 本次 10');

  // 十连内出现同卡重复：第一张 NEW，后面的同卡 isNew:false + 换邮票
  let within = null;
  for (let i = 0; i < 300 && !within; i++) {
    const rr = drawGacha({ gacha: { ...emptyGacha(), stamps: 10 }, count: 10, now: T0, seed: 'within-' + i });
    const seenIdx = new Map();
    for (let k = 0; k < rr.pull.results.length; k++) {
      const id = rr.pull.results[k].cardId;
      if (seenIdx.has(id)) { within = { rr, dupIdx: k, firstIdx: seenIdx.get(id) }; break; }
      seenIdx.set(id, k);
    }
  }
  assert.ok(within, '十连里应能找到同卡重复（10 抽落在 82 张 R + 38 张 SR 的池子里，仍会出现同卡）');
  {
    const { rr, dupIdx, firstIdx } = within;
    const res = rr.pull.results[dupIdx];
    assert.equal(res.isNew, false, '同十连里第二次出现的卡 isNew:false');
    assert.equal(res.dupStamps, GACHA_RULES.dupStamps[res.rarity]);
    assert.equal(rr.pull.results[firstIdx].isNew, true, '第一次出现仍是 NEW');
    assert.equal(rr.pull.results[firstIdx].dupStamps, 0);
    const n = rr.pull.results.filter((x) => x.cardId === res.cardId).length;
    assert.equal(rr.gacha.cards[res.cardId], n, '×N = 本十连出现次数');
  }

  // 9999 上限：到顶后重复卡只入账剩余空间，dupStamps 记「实际入账」，账目仍守恒
  const capBase = { ...emptyGacha(), stamps: 9999, cards: allOwned };
  // R：9999 - 1 = 9998；R 重复 +1 → 9999
  let capSeed = findSeed(capBase, 'R');
  let cap = drawGacha({ gacha: capBase, count: 1, now: T0, seed: capSeed });
  assert.equal(cap.pull.results[0].rarity, 'R');
  assert.equal(cap.pull.results[0].isNew, false);
  assert.equal(cap.pull.results[0].dupStamps, 1);
  assert.equal(cap.pull.gained, 1);
  assert.equal(cap.pull.stampsAfter, 9999);
  assert.equal(cap.gacha.stamps, 9999);
  // SSR：9999 - 1 = 9998；想要 +10，只能入账 1
  const capSsrBase = { ...capBase, ssrPity: 59 };
  capSeed = findSsrSeed(capSsrBase, false, { now: T0 });
  cap = drawGacha({ gacha: capSsrBase, count: 1, now: T0, seed: capSeed });
  assert.equal(cap.pull.results[0].rarity, 'SSR');
  assert.equal(cap.pull.results[0].dupStamps, 1, '到顶后 SSR 重复只入账 1（实际入账）');
  assert.equal(cap.pull.gained, 1);
  assert.equal(cap.pull.stampsAfter, 9999);
  assert.equal(cap.gacha.stamps, 9999);
  // 十连在顶：total ≤ 9999，且 stampsAfter === 9999 - 10 + gained
  const capTen = drawGacha({ gacha: capBase, count: 10, now: T0, seed: 'cap-ten' });
  assert.equal(capTen.pull.stampsAfter, 9999 - 10 + capTen.pull.gained);
  assert.ok(capTen.pull.stampsAfter <= 9999);
  assert.equal(capTen.pull.gained, capTen.pull.results.reduce((a, x) => a + x.dupStamps, 0));
});

/* ── 9. 归来 +10 / 迁移不重送 / 与抽卡协同 ────────────────────────────────── */

test('V6 归来不再 +10：邮票只按明信片首次收录新卡（R1/SR2/SSR3）；抽卡后归来保留旧卡册/抽数；不重复加；旧档迁移不重送', () => {
  const albumStampSum = (life) => life.album.cards.reduce((n, c) => n + ({ R: 1, SR: 2, SSR: 3 }[c.rarity] || 0), 0);
  // 抽卡后归来：起始 10 → 单抽 1（剩 9）→ 归来只加本趟新卡邮票（不再 +10）；pulls/旧卡册保留
  let s = { secondLife: emptySecondLife(), inventory: {} };
  assert.equal(s.secondLife.gacha.stamps, 10);
  const pr = pullGacha(s, { count: 1, now: T0, seed: 'before-trip' });
  assert.equal(pr.ok, true);
  assert.equal(pr.secondLife.gacha.stamps, 9);
  s = { secondLife: pr.secondLife, inventory: {} };
  const pulledCard = pr.pull.results[0].cardId;
  assert.equal(s.secondLife.gacha.pulls, 1);

  let r = tickSecondLife(s, { now: T0, seed: 'plan' });
  s = merge(s, r);
  r = tickSecondLife(s, { now: T0 + SL_TIMING.firstDepartMaxMs, seed: 'trip' });
  assert.ok(r.events.includes('departed'));
  s = merge(s, r);
  const trip = s.secondLife.trip;
  r = tickSecondLife(s, { now: trip.postcardAt, seed: 'mid' });
  s = merge(s, r);
  r = tickSecondLife(s, { now: trip.dueAt, seed: 'back' });
  assert.ok(r.events.includes('returned'));
  s = merge(s, r);
  const expected = 9 + albumStampSum(s.secondLife);
  assert.equal(s.secondLife.gacha.stamps, expected, 'V6：9 + 首次收录新卡邮票（不再 +10）');
  assert.ok(expected > 9, '至少主城市卡首次收录 → 有邮票收入');
  assert.ok(expected < 19, '验证没有旧 +10：新卡最多主城+同行+纪念物');
  assert.equal(s.secondLife.gacha.pulls, 1, '归还不重置累计抽数');
  assert.equal(s.secondLife.gacha.cards[pulledCard], 1, '归还不清空旧邮册');
  // 同一 now 再 tick：不重复加
  const dup = tickSecondLife(s, { now: trip.dueAt, seed: 'back' });
  assert.equal(dup.changed, false);
  assert.equal(dup.secondLife.gacha.stamps, expected);
  // normalize / 持久化往返：不重复送 welcome、不重复加新卡邮票
  assert.equal(normalizeSecondLife(s.secondLife).gacha.stamps, expected);
  assert.equal(normalizeSecondLife(JSON.parse(JSON.stringify(s.secondLife))).gacha.stamps, expected, '持久化往返不重送/不重加');

  // 旧在途（无 album → normalize seed from returns=空；缺 rhythmVersion：已出门 1h <24h → 延到 start+24h 才归）
  const awayRaw = (stamps) => {
    const raw = {
      ...emptySecondLife(),
      status: 'away',
      awaySince: T0,
      trip: { cityId: 'chengdu', startedAt: T0, dueAt: T0 + HOUR, stage: 1, seed: 'cap-trip' },
      stats: { trips: 1, returns: 0, postcards: 0 },
      gacha: { stamps, pulls: 7, srPity: 3, ssrPity: 20, guaranteed: true, cards: { 'object:ticket': 2 } },
    };
    delete raw.rhythmVersion; // 模拟 V5 旧档（缺 rhythmVersion）
    return normalizeSecondLife(raw);
  };
  for (const before of [0, 5, 9995, 9999]) {
    const raw = awayRaw(before);
    const first = tickSecondLife({ secondLife: raw, inventory: {} }, { now: T0 + HOUR, seed: 'cap-return' });
    assert.ok(first.events.includes('rhythm-migrated'), '缺 rhythmVersion 的旧档先迁移');
    assert.equal(first.secondLife.status, 'away', '<24h 旧行程先延到 start+24h');
    const rr = tickSecondLife({ secondLife: first.secondLife, inventory: {} }, { now: first.secondLife.trip.dueAt, seed: 'cap-return-2' });
    assert.ok(rr.events.includes('returned'));
    const gained = albumStampSum(rr.secondLife);
    assert.equal(rr.secondLife.gacha.stamps, Math.min(9999, before + gained), 'V6：before + 首次收录新卡邮票（无 +10），上限 9999');
    assert.ok(gained > 0);
    assert.equal(rr.secondLife.gacha.pulls, 7);
    assert.equal(rr.secondLife.gacha.srPity, 3);
    assert.equal(rr.secondLife.gacha.ssrPity, 20);
    assert.equal(rr.secondLife.gacha.guaranteed, true);
    assert.equal(rr.secondLife.gacha.cards['object:ticket'], 2);
  }

  // 旧档第一次迁移送 10；已有 0 张不送
  const oldRaw = clone(emptySecondLife());
  delete oldRaw.gacha;
  assert.equal(normalizeSecondLife(oldRaw).gacha.stamps, 10);
  assert.equal(normalizeSecondLife({ ...oldRaw, gacha: { stamps: 0, pulls: 3 } }).gacha.stamps, 0);

  // 视图同步
  const v = secondLifeView(s, s.secondLife.lastReturnAt + 1);
  assert.equal(v.gacha.stamps, expected);
  assert.equal(v.gacha.pulls, 1);
  assert.equal(v.gacha.owned[pulledCard], 1);
  assert.equal(v.gacha.ownedCount, Object.keys(s.secondLife.gacha.cards).length);
});

/* ── 10. 视图 gacha 投影 ──────────────────────────────────────────────────── */

test('视图 gacha 投影：字段严格、132 张 catalog/图片、featured 轮换、owned/ownedCount、rules（含 beginnerSSR）；抽卡后同步；不泄露内部', () => {
  const fresh = { secondLife: emptySecondLife(), inventory: {} };
  const v = secondLifeView(fresh, T0);
  assert.deepEqual(Object.keys(v.gacha).sort(), [...GACHA_KEYS].sort(), 'gacha 投影字段必须严格符合 §4.5');
  assert.equal(v.gacha.stamps, 10);
  assert.equal(v.gacha.pulls, 0);
  assert.equal(v.gacha.srPity, 0);
  assert.equal(v.gacha.ssrPity, 0);
  assert.equal(v.gacha.guaranteed, false);
  assert.equal(v.gacha.featuredId, featuredCardId(T0));
  assert.equal(v.gacha.ownedCount, 0);
  assert.deepEqual(v.gacha.owned, {});
  assert.deepEqual(v.gacha.rules, RULES_EXPECT, 'rules 必须严格符合 §4.5 + V3.2 beginnerSSR');
  assert.equal(v.gacha.rules.beginnerSSR, 10, 'rules.beginnerSSR = 10');
  assert.equal(v.gacha.catalog.length, 132);
  assert.equal(v.gacha.catalog.filter((c) => c.rarity === 'SSR').length, 12);
  assert.equal(v.gacha.catalog.filter((c) => c.rarity === 'SR').length, 38);
  assert.equal(v.gacha.catalog.filter((c) => c.rarity === 'R').length, 82);
  assert.equal(v.gacha.catalog.filter((c) => c.kind === 'city').length, 100);
  assert.equal(v.gacha.catalog.filter((c) => c.kind === 'friend').length, 16);
  assert.equal(v.gacha.catalog.filter((c) => c.kind === 'object').length, 16);
  // 每张卡：字段/图片 URL 完整；卡种与稀有度是两维（城市卡有 SSR/SR/R；SR/R 不全是旅伴/纪念）
  for (const c of v.gacha.catalog) {
    assert.deepEqual(Object.keys(c).sort(), [...CARD_KEYS].sort());
    assert.ok(['city', 'friend', 'object'].includes(c.kind));
    assert.ok(['SSR', 'SR', 'R'].includes(c.rarity));
    if (c.kind === 'city') {
      assert.ok(['SSR', 'SR', 'R'].includes(c.rarity));
      assert.equal(c.image, '/sharkpig-games/travel/photo/' + c.id.slice(5) + '.jpg');
    } else if (c.kind === 'friend') {
      assert.equal(c.rarity, 'SR');
      assert.equal(c.image, '/sharkpig-games/life/art/friend-' + c.id.slice(7) + '.jpg');
    } else {
      assert.equal(c.rarity, 'R');
      assert.equal(c.image, '/sharkpig-games/life/art/object-' + c.id.slice(7) + '.jpg');
    }
  }
  // 卡种≠稀有度：SR 里既有城市也有旅伴；R 里既有城市也有纪念
  assert.equal(v.gacha.catalog.filter((c) => c.rarity === 'SR' && c.kind === 'city').length, 22);
  assert.equal(v.gacha.catalog.filter((c) => c.rarity === 'SR' && c.kind === 'friend').length, 16);
  assert.equal(v.gacha.catalog.filter((c) => c.rarity === 'R' && c.kind === 'city').length, 66);
  assert.equal(v.gacha.catalog.filter((c) => c.rarity === 'R' && c.kind === 'object').length, 16);
  assert.equal(v.gacha.catalog.filter((c) => c.rarity === 'SSR' && c.kind === 'city').length, 12);
  const feat = v.gacha.catalog.find((c) => c.id === v.gacha.featuredId);
  assert.ok(feat, 'featured 必须在 catalog 里');
  assert.deepEqual(v.gacha.featured, feat, 'featured 是 catalog 里的同一张卡');
  assert.equal(v.gacha.featured.rarity, 'SSR');

  // 抽卡后同步：owned/ownedCount/pulls/stamps/pity/guaranteed
  const r = pullGacha(fresh, { count: 10, now: T0, seed: 'view-ten' });
  assert.equal(r.ok, true);
  const st = { secondLife: r.secondLife, inventory: {} };
  const v2 = secondLifeView(st, T0);
  assert.equal(v2.gacha.stamps, r.pull.stampsAfter);
  assert.equal(v2.gacha.pulls, 10);
  assert.equal(v2.gacha.srPity, r.pull.srPity);
  assert.equal(v2.gacha.ssrPity, r.pull.ssrPity);
  assert.equal(v2.gacha.guaranteed, r.pull.guaranteed);
  assert.equal(v2.gacha.featuredId, r.pull.featuredId);
  assert.deepEqual(v2.gacha.owned, r.secondLife.gacha.cards);
  assert.equal(v2.gacha.ownedCount, Object.keys(r.secondLife.gacha.cards).length);
  assert.ok(v2.gacha.ownedCount >= 1 && v2.gacha.ownedCount <= 10);
  for (const [id, n] of Object.entries(v2.gacha.owned)) {
    assert.ok(n >= 1 && Number.isInteger(n));
    assert.ok(v2.gacha.catalog.some((c) => c.id === id));
  }

  // 跨周：featured 换城；catalog 仍是同一 132 张（全池始终在，不是限定池）；计数/卡册/邮票不变
  const week2 = T0 + WEEK;
  const v3 = secondLifeView(st, week2);
  assert.notEqual(v3.gacha.featuredId, v2.gacha.featuredId, '跨周 → 本期换城');
  assert.equal(v3.gacha.featuredId, featuredCardId(week2));
  assert.equal(v3.gacha.featured.id, featuredCardId(week2));
  assert.deepEqual(v3.gacha.catalog.map((c) => c.id), v2.gacha.catalog.map((c) => c.id), 'catalog 不随期变化');
  assert.equal(v3.gacha.catalog.length, 132);
  assert.equal(v3.gacha.catalog.filter((c) => c.rarity === 'SSR').length, 12, '12 张远方卡始终都在池中');
  assert.equal(v3.gacha.catalog.filter((c) => c.rarity === 'SR').length, 38);
  assert.equal(v3.gacha.catalog.filter((c) => c.rarity === 'R').length, 82);
  assert.equal(DEEP_IDS.includes(v3.gacha.featuredId.slice('city:'.length)), true, 'featured 仍从 12 深度城轮换');
  assert.equal(v3.gacha.stamps, v2.gacha.stamps);
  assert.equal(v3.gacha.pulls, v2.gacha.pulls);
  assert.equal(v3.gacha.srPity, v2.gacha.srPity);
  assert.equal(v3.gacha.ssrPity, v2.gacha.ssrPity);
  assert.equal(v3.gacha.guaranteed, v2.gacha.guaranteed);
  assert.deepEqual(v3.gacha.owned, v2.gacha.owned);

  // 不泄露内部：gacha 子树里没有种子/旅行/归期/剩余时间/未公开的「下一张」字段
  const keys = collectKeys(v2.gacha);
  for (const bad of ['seed', 'trip', 'dueAt', 'remainingMs', 'remainMs', 'remaining', 'dest', 'failChance', 'stampsBefore', 'nextCard', 'nextRarity', 'pityBefore', 'rngState']) {
    assert.equal(keys.has(bad), false, 'gacha 不得泄露内部字段: ' + bad);
  }
  assert.equal(keys.has('cityId'), false, 'gacha 卡面用 id/kind，不另带 cityId 之类内部键');
  // 改视图结果不污染 state（owned/catalog/featured 都是副本）
  const before = clone(r.secondLife);
  const firstOwned = Object.keys(v2.gacha.owned)[0];
  v2.gacha.owned[firstOwned] = 999;
  v2.gacha.catalog[0].name = 'HACK';
  v2.gacha.featured.name = 'HACK';
  v2.gacha.rules.rates.SSR = 100;
  assert.deepEqual(r.secondLife, before, '改视图不得污染状态');
  const v4 = secondLifeView(st, T0);
  assert.equal(v4.gacha.catalog[0].name, SL_CARDS[0].name, '改视图 catalog 不污染状态/下一次投影');
  assert.notEqual(v4.gacha.featured.name, 'HACK', '改视图 featured 不污染状态/下一次投影');
  assert.equal(v4.gacha.rules.rates.SSR, 3);
  assert.equal(v4.gacha.owned[firstOwned], r.secondLife.gacha.cards[firstOwned]);

  // 坏 now / 坏状态：视图照常给安全 gacha（不抛错、132 张、10 张起始）
  for (const badState of [null, undefined, 42, 'x', [], {}, { secondLife: 'bad' }, { secondLife: { gacha: 'bad' } }]) {
    const vv = secondLifeView(badState, NaN);
    assert.equal(vv.gacha.catalog.length, 132);
    assert.equal(vv.gacha.catalog.filter((c) => c.kind === 'city').length, 100);
    assert.equal(vv.gacha.stamps, 10, '缺 gacha/坏档 → 起始 10');
    assert.equal(vv.gacha.pulls, 0);
    assert.equal(vv.gacha.featuredId, featuredCardId(0));
    assert.deepEqual(vv.gacha.owned, {});
    assert.equal(vv.gacha.ownedCount, 0);
  }
});

/* ── 11. 不做：没有付费 / 每日重置 / 领取接口；抽卡只影响邮册与邮票 ───────── */

test('没有真实付费/购买/每日重置/领取接口；抽卡只影响邮册与邮票，不碰旅行与属性', () => {
  const forbidden = [
    'buyStamps', 'purchase', 'recharge', 'pay', 'topUp', 'shop', 'store', 'order',
    'resetDaily', 'dailyReset', 'claimDaily', 'signIn', 'checkIn', 'daily', 'claim',
    'reward', 'grantStamps', 'addStampsByPay', 'leaderboard', 'rank', 'stamina',
  ];
  for (const name of forbidden) {
    assert.equal(typeof G[name], 'undefined', 'gacha 模块不应导出付费/每日/领取接口: ' + name);
    assert.equal(typeof SL[name], 'undefined', 'second-life 模块不应导出付费/每日/领取接口: ' + name);
  }
  // 抽卡结果的顶层只有 pull；不夹带 inventory / attrs / travel 等副作用补丁
  const state = deepFreeze(gachaState({ stamps: 10 }));
  const r = pullGacha(state, { count: 1, now: T0, seed: 'no-side' });
  assert.equal(r.ok, true);
  assert.equal(Object.prototype.hasOwnProperty.call(r, 'inventory'), false, '抽卡不返回库存补丁');
  for (const k of ['attrs', 'travel', 'canteen', 'inventory', 'souvenirs']) {
    assert.equal(Object.prototype.hasOwnProperty.call(r.secondLife, k), false, 'secondLife 不应有副作用字段: ' + k);
  }
  // 没有任何「按天重置」：跨天/跨周连抽，累计抽数/邮票/保底延续
  let g = { ...emptyGacha(), stamps: 100, cards: {} };
  const s0 = { secondLife: normalizeSecondLife({ ...emptySecondLife(), gacha: g }), inventory: {} };
  const r1 = pullGacha(s0, { count: 1, now: T0, seed: 'day1' });
  const s1 = { secondLife: r1.secondLife, inventory: {} };
  const r2 = pullGacha(s1, { count: 1, now: T0 + DAY, seed: 'day2' });
  const s2 = { secondLife: r2.secondLife, inventory: {} };
  const r3 = pullGacha(s2, { count: 1, now: T0 + 8 * DAY, seed: 'day8' });
  assert.equal(r3.secondLife.gacha.pulls, 3, '跨多天累计抽数不清零（无每日重置）');
  assert.equal(r3.secondLife.gacha.stamps, r2.secondLife.gacha.stamps - 1 + r3.pull.gained, '邮票跨天连续记账');
  assert.equal(r3.secondLife.gacha.stamps <= 100, true);
});
