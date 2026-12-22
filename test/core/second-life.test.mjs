/**
 * test/core/second-life.test.mjs —— V3「它不在家的时候」纯状态机 + 只读投影
 *
 * 单独跑：node --test test/core/second-life.test.mjs
 * 不启动宿主、不读写存档、不联网；时间全部用固定毫秒戳伪造。
 *
 * 覆盖的不变量（对应 docs/TRAVEL-V3-SPEC.md §3–§7 与 task-2）：
 *   · 没有玩家「选城/出发」接口；没有失败/倒计时/途中选择；
 *   · 首趟可见闭环（注意到 → 自己出发 → 途中至多一张明信片 → 归来自动入库）；
 *   · 首趟之后节奏更慢、不固定、单趟 ≤ 4 天、永远会回来；
 *   · 同一 (state, now) tick 幂等；对输出再 tick 不再变化；不改入参（深冻结）；
 *   · 未带走不扣食物；库存扣除严格等于真实带走的食物；旧物借出会回来；
 *   · 篮子最多 2 件、key 不重复、away 拒绝写篮子；物件架最多 6 件；
 *   · 未看归来不重复结算；seen 只是「看过」，物品/记忆早已入库；
 *   · 旧档/坏值不抛错、不污染原型；视图严格符合 §5，绝不泄露归期/剩余时间/目的地；
 *   · 模型便条每趟最多一次，失败保持模板；
 *   · 内容库 id 全部合法（朋友/客人/物件/习惯/约定）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as SL from '../../core/second-life.js';
import { secondLifeView } from '../../core/second-life-view.js';
import {
  SL_OBJECTS, SL_FRIENDS, SL_HABITS, SL_STARTER_CITIES, SL_CITY_MOMENTS,
} from '../../core/second-life-content.js';
import { CATALOG } from '../../core/economy.js';
import { CITY_LIST, DEEP_IDS, cityById } from '../../core/cities.js';

const {
  emptySecondLife, normalizeSecondLife, addBasket, removeBasket, clearBasket,
  tickSecondLife, markReturnSeen, toggleShelf, applyLifeVoice,
  SL_TIMING, SL_RULES, _hashUnit,
} = SL;

/* ── 固定时间与测试小工具 ─────────────────────────────────────────────────── */

const T0 = 1_700_000_000_000;
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

const clone = (v) => JSON.parse(JSON.stringify(v));
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const k of Object.keys(o)) deepFreeze(o[k]);
  }
  return o;
}

/** 把 tick 结果并回整份 state；入参不动。 */
function merge(state, r) {
  const next = { ...state, secondLife: r.secondLife };
  if (r.inventory) next.inventory = r.inventory;
  return next;
}

/** 往门口放东西；放不下直接让测试红。 */
function withBasket(state, keys, at = T0) {
  let s = state;
  for (const key of keys) {
    const r = addBasket(s, { key, now: at });
    assert.equal(r.ok, true, 'addBasket ' + key + ' 失败: ' + r.reason);
    s = { ...s, secondLife: r.secondLife };
  }
  return s;
}

/**
 * 首趟出发：排期（放下东西时 addBasket 已排；空手时第一次 tick 排）→ 窗口上界 tick → 必已出发。
 * 排期落在 [at+1min, at+2min]；在 at 这一拍不应立刻走。
 */
function firstDepart(state, { at = T0, seed = 'first-depart' } = {}) {
  const r0 = tickSecondLife(state, { now: at, seed: 'plan' });
  assert.equal(r0.ok, true);
  let s = merge(state, r0);
  assert.equal(s.secondLife.status, 'home', '排期/刚放下时不应立刻出发');
  const scheduledAt = s.secondLife.nextEligibleAt;
  assert.ok(
    scheduledAt > at && scheduledAt <= at + SL_TIMING.firstDepartMaxMs,
    '首趟排期应在放下/首次 tick 后的 10–15 分钟内（V6），实际 ' + scheduledAt + ' (at=' + at + ')',
  );
  const r = tickSecondLife(s, { now: at + SL_TIMING.firstDepartMaxMs, seed });
  assert.equal(r.ok, true);
  assert.ok(r.events.includes('departed'), '首趟应在 10–15 分钟窗口内出发（V6）');
  s = merge(s, r);
  return { state: s, tick: r, scheduledAt };
}

/** 休息结束后的出发（把 now 取在 nextEligibleAt 上）。 */
function departLater(state, seed, at) {
  const nextAt = state.secondLife.nextEligibleAt;
  const when = Math.max(nextAt, at === undefined ? 0 : at);
  const r = tickSecondLife(state, { now: when, seed });
  assert.equal(r.ok, true);
  assert.ok(r.events.includes('departed'), '休息结束后应出发');
  return { state: merge(state, r), tick: r, when };
}

/** 完成在途的一趟：中途先收明信片（如果还没寄），到 dueAt 归来。 */
function finishTrip(state, trip, { seed = 'return' } = {}) {
  let s = state;
  if (!s.secondLife.trip.postcard) {
    const mid = tickSecondLife(s, { now: trip.postcardAt, seed: seed + '-mid' });
    assert.ok(mid.events.includes('postcard'), '途中应寄到一张明信片');
    s = merge(s, mid);
    assert.equal(s.secondLife.status, 'away', '明信片拍不应提前归来');
    assert.ok(s.secondLife.trip.postcard);
  }
  // 同一趟再 tick 不会寄第二张
  const midAgain = tickSecondLife(s, { now: trip.postcardAt + 1, seed: seed + '-mid2' });
  assert.equal(midAgain.changed, false, '每趟最多一张明信片');
  const r = tickSecondLife(s, { now: trip.dueAt, seed });
  assert.equal(r.ok, true);
  assert.ok(r.events.includes('returned'), '到 dueAt 必须归来');
  s = merge(s, r);
  return { state: s, tick: r };
}

/** 从空档跑完首趟（默认空手；可带篮子），回 home + 首条归来。 */
function firstTripHome({ inventory = { 'snack.corn': 2, 'drink.tea': 1 }, basket = [], at = T0, seed = 'first-trip' } = {}) {
  let s = { secondLife: emptySecondLife(), inventory: clone(inventory) };
  if (basket.length) s = withBasket(s, basket, at);
  const dep = firstDepart(s, { at, seed });
  const trip = dep.state.secondLife.trip;
  const fin = finishTrip(dep.state, trip, { seed: seed + '-return' });
  return {
    state: fin.state,
    trip,
    ret: fin.state.secondLife.returns[0],
    returnAt: trip.dueAt,
    nextAt: fin.state.secondLife.nextEligibleAt,
  };
}

/** 按 SL_RULES 的取物概率挑一个确定 seed（与引擎用同一个 hashUnit）。 */
function takeSeed(mode) {
  for (let i = 0; i < 500; i++) {
    const seed = 'take-' + mode + '-' + i;
    const roll = _hashUnit(seed + ':take');
    if (mode === 'all' && roll < SL_RULES.takeAllChance) return seed;
    if (mode === 'one' && roll >= SL_RULES.takeAllChance && roll < SL_RULES.takeAllChance + SL_RULES.takeOneChance) return seed;
    if (mode === 'none' && roll >= SL_RULES.takeAllChance + SL_RULES.takeOneChance) return seed;
  }
  throw new Error('找不到满足取物模式的 seed: ' + mode);
}

/* ── 形状守卫（§5 逐字段）────────────────────────────────────────────────── */

const TOP_KEYS = [
  'exists', 'version', 'status', 'away', 'awaySince', 'day', 'offerings', 'basket',
  'basketFull', 'notice', 'awayInfo', 'latestReturn', 'returns', 'unseenReturns',
  'keepsakes', 'shelf', 'friends', 'visited', 'habits', 'promises', 'meta',
  // Travel V3.1：旅行邮局投影（§4.5）
  'gacha',
  // Travel V5 + V7 旅装：64 小生灵扭蛋投影 + 三叶草株数（§3.4）
  'capsules', 'clovers',
  // Travel V6：三叶草钱包 + 明信片册 / 旅行手账 / 小铺行囊
  'cloverWallet', 'album', 'journal', 'shop',
];
const CAPSULE_KEYS = [
  'beginnerSSR', 'bonds', 'bondLevelNames', 'bondNames', 'catalog', 'featured', 'featuredId',
  'guaranteed', 'owned', 'ownedCount', 'pulls', 'rules', 'srPity', 'ssrPity', 'stamps', 'weekly',
];
const CAPSULE_CARD_KEYS = ['id', 'image', 'lore', 'name', 'note', 'quip', 'rarity'];
/** V5 写死的扭蛋公开规则（独立于实现，防止规则被悄悄改掉还能变绿）。 */
const CAPSULE_RULES_EXPECT = {
  rates: { SSR: 3, SR: 17, R: 80 },
  costs: { single: 1, ten: 10 },
  srPity: 10,
  ssrPity: 60,
  beginnerSSR: 10,
  dupStamps: { R: 0, SR: 0, SSR: 0 },
  tripStamps: 0,
  welcomeStamps: 10,
  cloverStamps: 0,
  cloverMax: 3,
};
const CAPSULE_RARITY_COUNT = { SSR: 16, SR: 24, R: 24 };
/** 64 个 charm id（顺序即 catalog 顺序：SSR 16 → SR 24 → R 24；旧 40 在前、V7 新 24 在后）。 */
const CHARM_SSR_IDS = ['cloud', 'moon_cat', 'crane', 'sun_lamp', 'dew', 'star_snail', 'chime_ray', 'tea_time',
  'suitcase_sprite', 'atlas_moth', 'ticket_grub', 'postmark_bird', 'harbor_lighthouse', 'cloud_cable', 'raincoat_sprite', 'stargazer'];
const CHARM_SR_IDS = [
  'snore_pot', 'salt', 'postmark', 'snowball', 'music_box', 'cactus', 'candle', 'magnifier',
  'compass', 'pudding', 'wind_chime', 'knit_spider', 'shell_radio', 'star_jar', 'ink', 'travel_pillow',
  'bento_box', 'picnic_cloth', 'ticket_punch', 'umbrella', 'thermos', 'map_fold', 'snow_globe', 'walking_stick',
];
const CHARM_R_IDS = [
  'stamp', 'paper_boat', 'keyring', 'badge', 'shell', 'button', 'feather', 'pebble',
  'candy_wrap', 'dried_flower', 'ticket', 'map_scrap', 'bell', 'cap', 'clothespin', 'sticker',
  'luggage_tag', 'striped_sock', 'sleep_mask', 'film_roll', 'train_whistle', 'enamel_mug', 'bus_token', 'bandaid',
];
const GACHA_KEYS = [
  'catalog', 'featured', 'featuredId', 'guaranteed', 'owned', 'ownedCount', 'pulls',
  'rules', 'srPity', 'ssrPity', 'stamps',
];
const GACHA_CARD_KEYS = ['id', 'image', 'kind', 'line', 'name', 'rarity', 'sub'];
/** 写死的公开规则（不从实现里读，防止实现改了规则而测试跟着变绿）。 */
const GACHA_RULES_EXPECT = {
  rates: { SSR: 3, SR: 17, R: 80 },
  costs: { single: 1, ten: 10 },
  srPity: 10,
  ssrPity: 60,
  beginnerSSR: 10,
  dupStamps: { R: 1, SR: 3, SSR: 10 },
  tripStamps: 10,
  welcomeStamps: 10,
};
/** V3.2：132 张 = SSR 12 / SR 38 / R 82；卡种城市 100 / 旅伴 16 / 纪念 16。 */
const GACHA_RARITY_COUNT = { SSR: 12, SR: 38, R: 82 };
const GACHA_KIND_COUNT = { city: 100, friend: 16, object: 16 };
const RETURN_KEYS = [
  'id', 'at', 'cityId', 'cityName', 'stage', 'seen', 'title', 'lines', 'note',
  'noteSource', 'photo', 'friend', 'guest', 'keepsake', 'change', 'promise', 'voicePending',
];
/** 这些字段名是 §5 明令禁止出现在视图里的（归期/剩余/失败/属性/进度/内部 trip）。 */
const FORBIDDEN_KEYS = [
  'dest', 'destination', 'dueAt', 'due', 'remainingMs', 'remainMs', 'remaining',
  'remainingTime', 'eta', 'countdown', 'failChance', 'failRate', 'failure', 'foodNeed',
  'hunger', 'hungry', 'stamina', 'attrs', 'progress', 'nextEligibleAt', 'seed', 'trip',
  'takenFood', 'takenKeepsake', 'postcardAt', 'restUntil', 'awayMs', 'planMs', 'planDays',
  'extraDays', 'pending', 'choice', 'choices', 'leaveAt', 'departAt',
  // V6 内部迁移标记 / 行囊快照也不许投影
  'rhythmVersion',
];

function allKeys(v, acc = new Set()) {
  if (Array.isArray(v)) {
    for (const x of v) allKeys(x, acc);
  } else if (v && typeof v === 'object') {
    for (const [k, val] of Object.entries(v)) {
      acc.add(k);
      allKeys(val, acc);
    }
  }
  return acc;
}

function assertReturn(ret, { cityId } = {}) {
  assert.ok(isObj(ret), 'Return 必须是对象');
  assert.deepEqual(Object.keys(ret).sort(), [...RETURN_KEYS].sort(), 'Return 字段必须严格符合 §5');
  assert.ok(typeof ret.id === 'string' && ret.id.length > 0);
  assert.ok(Number.isFinite(ret.at) && ret.at > 0);
  const city = cityById(ret.cityId);
  assert.ok(city, 'Return.cityId 必须是真城: ' + ret.cityId);
  if (cityId) assert.equal(ret.cityId, cityId);
  assert.equal(ret.cityName, city.name);
  assert.ok([1, 2, 3].includes(ret.stage), 'stage 只能是 1/2/3');
  assert.equal(typeof ret.seen, 'boolean');
  assert.ok(typeof ret.title === 'string' && ret.title.length > 0);
  assert.ok(Array.isArray(ret.lines) && ret.lines.length >= 2 && ret.lines.length <= 3, 'lines 2~3 条');
  for (const line of ret.lines) assert.ok(typeof line === 'string' && line.length > 0);
  assert.ok(typeof ret.note === 'string' && ret.note.length > 0);
  assert.ok(ret.noteSource === 'template' || ret.noteSource === 'model');
  assert.equal(typeof ret.voicePending, 'boolean');
  if (ret.noteSource === 'model') assert.equal(ret.voicePending, false);

  assert.ok(isObj(ret.photo));
  assert.deepEqual(Object.keys(ret.photo).sort(), ['alt', 'caption', 'filter', 'src', 'tilt'].sort());
  assert.equal(ret.photo.src, '/sharkpig-games/travel/photo/' + ret.cityId + '.jpg');
  assert.ok(typeof ret.photo.alt === 'string' && ret.photo.alt.length > 0);
  assert.ok(['none', 'warm', 'rain', 'dusk', 'faded'].includes(ret.photo.filter));
  assert.ok(Number.isFinite(ret.photo.tilt) && Math.abs(ret.photo.tilt) <= 7, 'tilt 是轻微歪斜');
  assert.ok(typeof ret.photo.caption === 'string' && ret.photo.caption.length > 0);

  if (ret.friend !== null) {
    assert.deepEqual(Object.keys(ret.friend).sort(), ['id', 'image', 'metBefore', 'name', 'role'].sort());
    const def = SL_FRIENDS[ret.friend.id];
    assert.ok(def, '朋友 id 必须在 SL_FRIENDS 里: ' + ret.friend.id);
    assert.equal(ret.friend.name, def.name);
    assert.equal(typeof ret.friend.metBefore, 'boolean');
    assert.ok(ret.friend.image.startsWith('/sharkpig-games/life/art/friend-'));
  }
  if (ret.guest !== null) {
    assert.deepEqual(Object.keys(ret.guest).sort(), ['id', 'image', 'line', 'name', 'role'].sort());
    const def = SL_FRIENDS[ret.guest.id];
    assert.ok(def, '客人 id 必须在 SL_FRIENDS 里: ' + ret.guest.id);
    assert.equal(ret.guest.name, def.name);
    assert.ok(typeof ret.guest.line === 'string' && ret.guest.line.length > 0);
    assert.ok(ret.guest.image.startsWith('/sharkpig-games/life/art/friend-'));
  }
  // §5 允许 keepsake:null（坏档/旧档清洗后）；新归来由内容库 + 引擎兜底保证非 null，
  // 具体用例里单独断言。非 null 时字段必须严格合法。
  if (ret.keepsake !== null) {
    assert.deepEqual(Object.keys(ret.keepsake).sort(), ['fromCity', 'id', 'image', 'isNew', 'name', 'note'].sort());
    const objDef = SL_OBJECTS[ret.keepsake.id];
    assert.ok(objDef, '物件 id 必须在 SL_OBJECTS 里: ' + ret.keepsake.id);
    assert.equal(ret.keepsake.name, objDef.name);
    assert.equal(typeof ret.keepsake.isNew, 'boolean');
    assert.ok(ret.keepsake.image.startsWith('/sharkpig-games/life/art/object-'));
    if (ret.keepsake.isNew) {
      assert.equal(ret.keepsake.fromCity, city.name, '新物件来自这一趟的城');
    } else {
      assert.ok(CITY_LIST.some((c) => c.name === ret.keepsake.fromCity), '旧物保留最初来处（真实城市名）');
    }
  }

  if (ret.change !== null) {
    assert.deepEqual(Object.keys(ret.change).sort(), ['id', 'text'].sort());
    assert.ok(typeof ret.change.id === 'string' && ret.change.id.length > 0);
    assert.ok(typeof ret.change.text === 'string' && ret.change.text.length > 0);
    assert.ok(Array.isArray(SL_HABITS) && SL_HABITS.some((h) => h && h.id === ret.change.id), '习惯 id 必须在 SL_HABITS 里');
  }
  if (ret.promise !== null) {
    assert.deepEqual(Object.keys(ret.promise).sort(), ['id', 'text'].sort());
    assert.ok(typeof ret.promise.id === 'string' && ret.promise.id.length > 0);
    assert.ok(typeof ret.promise.text === 'string' && ret.promise.text.length > 0);
  }
}

function assertViewShape(view) {
  assert.ok(isObj(view), '视图必须是对象');
  assert.deepEqual(Object.keys(view).sort(), [...TOP_KEYS].sort(), '视图顶层字段必须严格符合 §5');
  assert.equal(view.exists, true);
  assert.equal(view.version, 3);
  assert.ok(view.status === 'home' || view.status === 'away');
  assert.equal(view.away, view.status === 'away');
  assert.ok(typeof view.awaySince === 'number' && view.awaySince >= 0);
  assert.ok(Number.isInteger(view.day) && view.day >= 0 && view.day <= SL_RULES.maxDays);
  assert.ok(Array.isArray(view.offerings) && Array.isArray(view.basket) && Array.isArray(view.returns));
  assert.ok(Array.isArray(view.keepsakes) && Array.isArray(view.shelf));
  assert.ok(Array.isArray(view.friends) && Array.isArray(view.visited));
  assert.ok(Array.isArray(view.habits) && Array.isArray(view.promises));
  assert.ok(view.basket.length <= SL_RULES.maxBasket);
  assert.equal(view.basketFull, view.basket.length >= SL_RULES.maxBasket);
  assert.equal(view.shelf.length <= SL_RULES.maxShelf, true);
  assert.ok(view.notice === null || (isObj(view.notice) && Number.isFinite(view.notice.at) && typeof view.notice.text === 'string'));
  assert.ok(view.returns.length <= SL_RULES.viewReturns);
  assert.equal(view.latestReturn, view.returns[0] || null);
  assert.equal(typeof view.unseenReturns, 'number');
  // unseenReturns 统计状态里全部未看过的归来，可能多于视图里最近 20 条
  assert.ok(view.unseenReturns >= view.returns.filter((r) => !r.seen).length);
  assert.ok(isObj(view.meta) && Number.isInteger(view.meta.trips) && view.meta.trips >= 0);
  for (const k of Object.keys(view.meta)) assert.ok(['trips', 'firstTime'].includes(k), 'meta 只允许 trips/firstTime');
  if (view.meta.firstTime !== undefined) {
    assert.equal(view.meta.firstTime, true);
    assert.equal(view.meta.trips, 0);
  }

  // 禁用字段名：整棵视图树里一个都不许出现
  const keys = allKeys(view);
  for (const bad of FORBIDDEN_KEYS) {
    assert.equal(keys.has(bad), false, '视图泄露了禁用字段: ' + bad);
  }

  // away 形状：只给 startedAt / day / postcard；目的地只有明信片寄到后才出现
  if (view.away) {
    assert.ok(isObj(view.awayInfo));
    assert.deepEqual(Object.keys(view.awayInfo).sort(), ['day', 'postcard', 'startedAt']);
    assert.equal(view.day, view.awayInfo.day);
    assert.equal(view.awaySince, view.awayInfo.startedAt);
    assert.ok(Number.isInteger(view.awayInfo.day) && view.awayInfo.day >= 1 && view.awayInfo.day <= SL_RULES.maxDays);
    if (view.awayInfo.postcard === null) {
      const ik = allKeys(view.awayInfo);
      for (const bad of ['cityId', 'cityName', 'image', 'photo', 'dest', 'destination']) {
        assert.equal(ik.has(bad), false, '明信片未到时 awayInfo 不能带 ' + bad);
      }
    } else {
      assert.deepEqual(Object.keys(view.awayInfo.postcard).sort(), ['at', 'caption', 'cityId', 'cityName', 'image', 'id', 'text'].sort());
      assert.ok(cityById(view.awayInfo.postcard.cityId));
      assert.equal(view.awayInfo.postcard.image, '/sharkpig-games/travel/photo/' + view.awayInfo.postcard.cityId + '.jpg');
      assert.ok(typeof view.awayInfo.postcard.text === 'string' && view.awayInfo.postcard.text.length > 0);
      assert.ok(typeof view.awayInfo.postcard.caption === 'string' && view.awayInfo.postcard.caption.length > 0);
    }
  } else {
    assert.equal(view.awayInfo, null);
    assert.equal(view.day, 0);
    assert.equal(view.awaySince, 0);
    assert.equal(view.basket.length <= SL_RULES.maxBasket, true);
  }

  for (const ret of view.returns) assertReturn(ret);
  if (view.latestReturn) assertReturn(view.latestReturn);

  for (const b of view.basket) {
    assert.ok(typeof b.key === 'string' && (b.key.startsWith('food:') || b.key.startsWith('keepsake:')));
    assert.ok(b.kind === 'food' || b.kind === 'keepsake');
    assert.ok(typeof b.name === 'string' && b.name.length > 0);
    assert.ok(typeof b.at === 'number');
    if (b.kind === 'food') {
      assert.ok(b.image === '/sharkpig-games/pic/' + b.key.slice(5) + '.png');
      assert.ok(typeof b.emoji === 'string');
    } else {
      assert.ok(b.image.startsWith('/sharkpig-games/life/art/object-'));
    }
  }
  for (const o of view.offerings) {
    assert.ok(typeof o.key === 'string');
    assert.ok(o.kind === 'food' || o.kind === 'keepsake');
    assert.equal(typeof o.inBasket, 'boolean');
    if (o.kind === 'food') {
      assert.ok(CATALOG[o.key.slice(5)], 'offerings 食物必须在 CATALOG 里');
      assert.ok(o.image === '/sharkpig-games/pic/' + o.key.slice(5) + '.png');
    } else {
      assert.ok(SL_OBJECTS[o.key.slice(9)], 'offerings 旧物必须在 SL_OBJECTS 里');
    }
  }
  // inBasket 必须与 basket 精确一致
  const basketKeys = new Set(view.basket.map((b) => b.key));
  for (const o of view.offerings) assert.equal(o.inBasket, basketKeys.has(o.key));

  for (const k of view.keepsakes) {
    assert.deepEqual(Object.keys(k).sort(), ['firstAt', 'fromCity', 'id', 'image', 'name', 'note', 'placed', 'usedCount'].sort());
    assert.ok(SL_OBJECTS[k.id]);
    assert.equal(typeof k.placed, 'boolean');
    assert.ok(Number.isInteger(k.usedCount) && k.usedCount >= 0);
  }
  for (const s of view.shelf) {
    assert.deepEqual(Object.keys(s).sort(), ['fromCity', 'id', 'image', 'name', 'note'].sort());
    assert.equal(view.keepsakes.find((k) => k.id === s.id).placed, true);
  }
  for (const f of view.friends) {
    assert.deepEqual(Object.keys(f).sort(), ['id', 'image', 'metAt', 'name', 'placeName', 'role', 'times'].sort());
    assert.ok(SL_FRIENDS[f.id]);
    assert.ok(Number.isInteger(f.times) && f.times >= 1);
  }
  for (const v of view.visited) {
    assert.deepEqual(Object.keys(v).sort(), ['country', 'id', 'lastAt', 'name', 'visits', 'x', 'y'].sort());
    assert.ok(cityById(v.id));
    assert.ok(v.x >= 0 && v.x <= 1 && v.y >= 0 && v.y <= 1);
    assert.ok(Number.isInteger(v.visits) && v.visits >= 1);
  }
  for (const h of view.habits) {
    assert.deepEqual(Object.keys(h).sort(), ['id', 'text']);
    assert.ok(h.id && h.text);
  }
  for (const p of view.promises) {
    assert.ok(p.id && p.text);
    assert.equal(typeof p.at, 'number');
    if (p.cityId !== undefined) assert.ok(cityById(p.cityId));
  }

  // ── Travel V3.1 旅行邮局投影（§4.5）────────────────────────────────────
  const g = view.gacha;
  assert.ok(isObj(g), '视图必须有 gacha 投影');
  assert.deepEqual(Object.keys(g).sort(), [...GACHA_KEYS].sort(), 'gacha 投影字段必须严格符合 §4.5');
  assert.ok(Number.isInteger(g.stamps) && g.stamps >= 0 && g.stamps <= 9999, 'stamps 0..9999 整数');
  assert.ok(Number.isInteger(g.pulls) && g.pulls >= 0);
  assert.ok(Number.isInteger(g.srPity) && g.srPity >= 0 && g.srPity <= 9);
  assert.ok(Number.isInteger(g.ssrPity) && g.ssrPity >= 0 && g.ssrPity <= 59);
  assert.equal(typeof g.guaranteed, 'boolean');
  assert.ok(Array.isArray(g.catalog) && g.catalog.length === 132, 'catalog 必须是 132 张（V3.2）');
  const gachaIds = new Set();
  const rarityCount = { SSR: 0, SR: 0, R: 0 };
  const kindCount = { city: 0, friend: 0, object: 0 };
  const deepSet = new Set(DEEP_IDS);
  for (const c of g.catalog) {
    assert.ok(isObj(c));
    assert.deepEqual(Object.keys(c).sort(), [...GACHA_CARD_KEYS].sort(), '卡面字段必须严格为 7 项');
    assert.equal(typeof c.id, 'string');
    const sep = c.id.indexOf(':');
    assert.ok(sep > 0, '卡 ID 形如 kind:<id>: ' + c.id);
    const prefix = c.id.slice(0, sep);
    const rawId = c.id.slice(sep + 1);
    assert.equal(c.kind, prefix, '卡 kind 必须与 ID 前缀一致');
    assert.ok(['city', 'friend', 'object'].includes(c.kind));
    assert.ok(['SSR', 'SR', 'R'].includes(c.rarity));
    rarityCount[c.rarity] += 1;
    kindCount[c.kind] += 1;
    assert.ok(!gachaIds.has(c.id), '卡 ID 不能重复: ' + c.id);
    gachaIds.add(c.id);
    assert.ok(typeof c.name === 'string' && c.name.length > 0);
    assert.ok(typeof c.sub === 'string' && c.sub.length > 0);
    assert.ok(typeof c.line === 'string' && c.line.length > 0, '卡面短句不能为空: ' + c.id);
    assert.ok(Array.from(c.line).length <= 36, '卡面短句要短: ' + c.id);
    if (c.kind === 'city') {
      // 城市卡：100 城全覆盖；稀有度按深度城 / 标准城 tier 分层（SSR / SR / R）
      const city = cityById(rawId);
      assert.ok(city, '城市卡必须是真城: ' + rawId);
      const expectRarity = deepSet.has(rawId) ? 'SSR' : (city.tier <= 2 ? 'SR' : 'R');
      assert.equal(c.rarity, expectRarity, '城市卡稀有度分层不符: ' + c.id);
      assert.equal(c.name, city.name);
      assert.equal(c.sub, city.country);
      assert.equal(c.image, '/sharkpig-games/travel/photo/' + rawId + '.jpg');
      if (deepSet.has(rawId)) {
        assert.equal(c.line, SL_CITY_MOMENTS[rawId][1].caption, '深度城 line = stage1 caption: ' + c.id);
      } else {
        const expectLine = (city.facts && city.facts[0]) || (city.premises && city.premises[0]) || city.name;
        assert.equal(c.line, expectLine, '标准城 line = facts[0]（缺则 premises[0]）: ' + c.id);
      }
    } else if (c.kind === 'friend') {
      const f = SL_FRIENDS[rawId];
      assert.ok(f, '旅伴卡必须是 SL_FRIENDS 里的朋友: ' + rawId);
      assert.equal(c.rarity, 'SR');
      assert.equal(c.name, f.name);
      assert.equal(c.sub, f.role);
      assert.equal(c.image, '/sharkpig-games/life/art/friend-' + rawId + '.jpg');
    } else {
      const o = SL_OBJECTS[rawId];
      assert.ok(o, '纪念卡必须是 SL_OBJECTS 里的物件: ' + rawId);
      assert.equal(c.rarity, 'R');
      assert.equal(c.name, o.name);
      assert.equal(c.sub, '小东西');
      assert.equal(c.image, '/sharkpig-games/life/art/object-' + rawId + '.jpg');
      // 纪念卡 line 是物件 note 截短（取第一句或截断加 …），不能凭空编
      const stripped = c.line.endsWith('…') ? c.line.slice(0, -1) : c.line;
      assert.ok((o.note || '').startsWith(stripped), 'R 卡 line 必须来自物件 note: ' + rawId);
    }
  }
  assert.deepEqual(rarityCount, GACHA_RARITY_COUNT, '卡池 12 SSR / 38 SR / 82 R');
  assert.deepEqual(kindCount, GACHA_KIND_COUNT, '卡池 100 城市 / 16 旅伴 / 16 纪念');
  // 顺序：SSR 12 → SR 38（22 城市 + 16 朋友）→ R 82（66 城市 + 16 物件）
  assert.deepEqual(g.catalog.slice(0, 12).map((c) => c.rarity), Array(12).fill('SSR'), 'catalog 顺序 SSR 在前');
  assert.deepEqual(g.catalog.slice(12, 50).map((c) => c.rarity), Array(38).fill('SR'), 'catalog 顺序 SR 居中');
  assert.deepEqual(g.catalog.slice(50).map((c) => c.rarity), Array(82).fill('R'), 'catalog 顺序 R 在后');
  assert.equal(g.catalog.slice(12, 34).every((c) => c.kind === 'city'), true, 'SR 组内 22 张城市卡在前');
  assert.equal(g.catalog.slice(34, 50).every((c) => c.kind === 'friend'), true, 'SR 组内 16 张旅伴卡在后');
  assert.equal(g.catalog.slice(50, 116).every((c) => c.kind === 'city'), true, 'R 组内 66 张城市卡在前');
  assert.equal(g.catalog.slice(116).every((c) => c.kind === 'object'), true, 'R 组内 16 张纪念卡在后');

  assert.ok(gachaIds.has(g.featuredId), 'featuredId 必须是 132 张之一');
  assert.equal(g.featured.id, g.featuredId);
  assert.deepEqual(g.featured, g.catalog.find((c) => c.id === g.featuredId), 'featured 必须是 catalog 里同一张卡');
  assert.equal(g.featured.rarity, 'SSR', '本期远方永远是 SSR 远方卡');
  assert.equal(g.featured.kind, 'city');
  assert.equal(deepSet.has(g.featuredId.slice('city:'.length)), true, 'featured 仍只从 12 深度城轮换');

  assert.ok(isObj(g.owned));
  for (const [cardId, count] of Object.entries(g.owned)) {
    assert.ok(gachaIds.has(cardId), 'owned 只能包含合法卡 ID: ' + cardId);
    assert.ok(Number.isInteger(count) && count >= 1 && count <= 9999, 'owned 次数是正整数');
  }
  assert.equal(g.ownedCount, Object.keys(g.owned).length, 'ownedCount = 已拥有不同卡数');
  assert.ok(g.ownedCount <= 132);

  assert.deepEqual(g.rules, GACHA_RULES_EXPECT, 'rules 必须严格符合 §4.5 + V3.2 beginnerSSR');

  // ── Travel V5 扭蛋 / 三叶草投影（§3.4）────────────────────────────────────
  assert.ok(Number.isInteger(view.clovers) && view.clovers >= 0 && view.clovers <= 3, 'clovers 必须是 0..3 整数');
  const cap = view.capsules;
  assert.ok(isObj(cap), '视图必须有 capsules 投影');
  assert.deepEqual(Object.keys(cap).sort(), [...CAPSULE_KEYS].sort(), 'capsules 投影字段必须严格符合 §3.4');
  assert.equal(cap.stamps, g.stamps, 'capsules.stamps 必须镜像 gacha.stamps（共享同一罐邮票）');
  assert.ok(Number.isInteger(cap.pulls) && cap.pulls >= 0);
  assert.ok(Number.isInteger(cap.srPity) && cap.srPity >= 0 && cap.srPity <= 9);
  assert.ok(Number.isInteger(cap.ssrPity) && cap.ssrPity >= 0 && cap.ssrPity <= 59);
  assert.equal(typeof cap.guaranteed, 'boolean');
  assert.equal(cap.beginnerSSR, 10, 'capsules.beginnerSSR = 10');
  assert.ok(Array.isArray(cap.catalog) && cap.catalog.length === 64, 'capsules.catalog 必须 64 张（旧 40 + V7 旅装 24）');
  const charmIds = new Set();
  const charmRarity = { SSR: 0, SR: 0, R: 0 };
  for (const c of cap.catalog) {
    assert.ok(isObj(c));
    assert.deepEqual(Object.keys(c).sort(), [...CAPSULE_CARD_KEYS].sort(), 'charm 卡面字段严格为 5 项');
    assert.equal(typeof c.id, 'string');
    assert.ok(c.id && !c.id.includes(':'), 'charm id 必须是纯 id（无前缀）: ' + c.id);
    assert.ok(['SSR', 'SR', 'R'].includes(c.rarity));
    assert.ok(typeof c.name === 'string' && c.name.length > 0, 'charm 必须有名字: ' + c.id);
    assert.ok(typeof c.quip === 'string' && c.quip.length > 0, 'charm 必须有怪癖短句: ' + c.id);
    assert.ok(Array.from(c.quip).length <= 32, 'charm 短句要短（V7 旅装最长 25 字）: ' + c.id);
    assert.equal(c.image, '/sharkpig-games/life/art/charm-' + c.id + '.png');
    assert.ok(!charmIds.has(c.id), 'charm id 不能重复: ' + c.id);
    charmIds.add(c.id);
    charmRarity[c.rarity] += 1;
  }
  assert.deepEqual(charmRarity, CAPSULE_RARITY_COUNT, 'charm 池必须 16 SSR / 24 SR / 24 R');
  assert.deepEqual(
    cap.catalog.map((c) => c.id),
    [...CHARM_SSR_IDS, ...CHARM_SR_IDS, ...CHARM_R_IDS],
    'charm id/顺序必须 = 64（SSR 16 → SR 24 → R 24；旧 40 在前、V7 新 24 在后）',
  );
  assert.ok(charmIds.has(cap.featuredId), 'featuredId 必须是 64 只之一');
  assert.equal(cap.featured.id, cap.featuredId);
  assert.deepEqual(cap.featured, cap.catalog.find((c) => c.id === cap.featuredId), 'featured 必须是 catalog 里同一张卡');
  assert.equal(cap.featured.rarity, 'SSR', '本期 UP 永远是 SSR 小生灵');
  assert.ok(CHARM_SSR_IDS.includes(cap.featuredId), '本期 UP 只从 16 只 SSR 小生灵里轮换（旧 8 + V7 新 8）');

  assert.ok(isObj(cap.owned));
  for (const [charmId, count] of Object.entries(cap.owned)) {
    assert.ok(charmIds.has(charmId), 'capsules.owned 只能包含合法 charm id: ' + charmId);
    assert.ok(Number.isInteger(count) && count >= 1 && count <= 9999, 'charm 获得次数是正整数');
  }
  assert.equal(cap.ownedCount, Object.keys(cap.owned).length, 'capsules.ownedCount = 已拥有不同 charm 数');
  assert.ok(cap.ownedCount <= 64);
  assert.deepEqual(cap.rules, CAPSULE_RULES_EXPECT, 'capsules.rules 必须严格符合 §3.4（概率/消耗/保底/启程/重复/邮票/三叶草）');
  assert.equal(cap.rules.beginnerSSR, cap.beginnerSSR, '顶层 beginnerSSR 与 rules.beginnerSSR 同值');
}

/* ── 1. 默认值 / 清洗幂等 / 没有玩家出发接口 ──────────────────────────────── */

test('空状态默认值、normalize 幂等、无共享引用、没有选城/出发/失败/倒计时入口', () => {
  const e = emptySecondLife();
  assert.equal(e.version, 3);
  assert.equal(e.status, 'home');
  assert.equal(e.trip, null);
  assert.equal(e.awaySince, 0);
  assert.deepEqual(e.basket, []);
  assert.deepEqual(e.returns, []);
  assert.deepEqual(e.keepsakes, {});
  assert.deepEqual(e.visited, {});
  assert.deepEqual(e.friends, {});
  assert.deepEqual(e.habits, []);
  assert.deepEqual(e.promises, []);
  // Travel V3.1：新档起始 10 张邮票；邮册/保底从零开始
  assert.deepEqual(e.gacha, { stamps: 10, pulls: 0, srPity: 0, ssrPity: 0, guaranteed: false, cards: {} }, '新档起始 10 张邮票');
  assert.deepEqual(e.stats, { trips: 0, returns: 0, postcards: 0 });
  assert.deepEqual(normalizeSecondLife(e), e, 'normalize(empty) 必须等于 empty');
  // 迁移：缺 gacha 对象（旧档）→ 送 10；已有 gacha 对象（哪怕 0 张）→ 不重复送
  assert.equal(normalizeSecondLife({ ...e, gacha: undefined }).gacha.stamps, 10, '旧档缺 gacha 首次迁移送 10');
  assert.equal(normalizeSecondLife({ ...e, gacha: { stamps: 0 } }).gacha.stamps, 0, '已有 gacha（0 张）不重复送');
  assert.deepEqual(normalizeSecondLife(undefined), e);
  assert.deepEqual(normalizeSecondLife(null), e);
  assert.deepEqual(normalizeSecondLife(42), e);
  assert.deepEqual(normalizeSecondLife('garbage'), e);
  assert.deepEqual(normalizeSecondLife([]), e);
  assert.deepEqual(normalizeSecondLife(true), e);
  assert.deepEqual(normalizeSecondLife({ status: 'away' }), e, 'away 但没 trip → 安全退回 home');
  assert.deepEqual(normalizeSecondLife({ secondLife: 'x' }), e);

  // 无共享引用：改一个空档不影响另一个
  const a = emptySecondLife();
  a.basket.push({ key: 'food:snack.corn', at: 1 });
  a.keepsakes.ticket = { id: 'ticket' };
  a.returns.push({ id: 'x' });
  assert.deepEqual(emptySecondLife().basket, []);
  assert.deepEqual(emptySecondLife().keepsakes, {});
  assert.deepEqual(emptySecondLife().returns, []);

  // 没有玩家「选城/出发」接口，也没有失败/倒计时/途中选择 API
  for (const name of [
    'depart', 'leave', 'packTrip', 'startTrip', 'startWander', 'chooseCity', 'pickCity',
    'setDestination', 'setDest', 'travelTo', 'selectCity', 'planTrip', 'settleTrip',
    'chooseDay', 'applyDayChoice', 'buyFood', 'feed', 'claim', 'collectReturn',
  ]) {
    assert.equal(typeof SL[name], 'undefined', '不应导出玩家出行/领取接口: ' + name);
  }
  // 导出面就是「留 / 看 / 摆 / 时钟 / 清洗 / 视图」这一组
  assert.equal(typeof addBasket, 'function');
  assert.equal(typeof removeBasket, 'function');
  assert.equal(typeof clearBasket, 'function');
  assert.equal(typeof tickSecondLife, 'function');
  assert.equal(typeof markReturnSeen, 'function');
  assert.equal(typeof toggleShelf, 'function');
  assert.equal(typeof applyLifeVoice, 'function');
  assert.equal(typeof normalizeSecondLife, 'function');
  assert.equal(typeof emptySecondLife, 'function');
});

/* ── 2. 首趟闭环 + 幂等 + 不泄露 ─────────────────────────────────────────── */

test('首趟闭环：notice → 自己出发并带走食物 → 一张明信片 → 归来入库；全程幂等、不改入参', () => {
  let s = { secondLife: emptySecondLife(), inventory: { 'snack.corn': 2, 'drink.tea': 1 } };
  deepFreeze(s);

  // 2.1 留东西：立刻 notice；不扣库存；入参不变
  let r = addBasket(s, { key: 'food:snack.corn', now: T0 });
  assert.equal(r.ok, true);
  assert.equal(r.changed, true);
  assert.equal(r.secondLife.basket.length, 1);
  assert.equal(r.secondLife.basket[0].key, 'food:snack.corn');
  assert.equal(r.secondLife.basket[0].at, T0);
  assert.ok(r.secondLife.notice && r.secondLife.notice.at === T0 && r.secondLife.notice.text.length > 0, '放下东西立刻有 notice');
  assert.equal(Object.keys(r.secondLife.notice).sort().join(','), 'at,text', 'notice 只含 at/text，不承诺出发');
  assert.equal(s.secondLife.basket.length, 0, '不改入参');
  s = { secondLife: r.secondLife, inventory: s.inventory };

  r = addBasket(s, { key: 'food:drink.tea', now: T0 + 1000 });
  assert.equal(r.ok, true);
  assert.equal(r.secondLife.notice.at, T0 + 1000);
  s = { secondLife: r.secondLife, inventory: s.inventory };

  // 2.2 在家投影：篮子满、offerings 标 inBasket、无禁用字段
  const vHome = secondLifeView(deepFreeze(clone(s)), T0 + 1000);
  assertViewShape(vHome);
  assert.equal(vHome.status, 'home');
  assert.equal(vHome.away, false);
  assert.equal(vHome.basket.length, 2);
  assert.equal(vHome.basketFull, true);
  assert.equal(vHome.notice.at, T0 + 1000);
  const offerCorn = vHome.offerings.find((o) => o.key === 'food:snack.corn');
  assert.ok(offerCorn && offerCorn.inBasket === true);
  assert.equal(offerCorn.name, CATALOG['snack.corn'].name);
  assert.equal(offerCorn.image, '/sharkpig-games/pic/snack.corn.png');
  assert.equal(vHome.offerings.filter((o) => o.kind === 'food').length, 2);
  assert.equal(vHome.meta.trips, 0);
  assert.equal(vHome.meta.firstTime, true);
  assert.equal(vHome.unseenReturns, 0);

  // 2.3 放下东西时已排好首趟出发窗口（V6：10–15 分钟后），但不会立刻走
  const scheduledAt = s.secondLife.nextEligibleAt;
  assert.ok(
    scheduledAt > T0 && scheduledAt <= T0 + SL_TIMING.firstDepartMaxMs,
    '首趟排期应在放下后的 10–15 分钟内（不立刻走，也不是出发按钮）',
  );
  r = tickSecondLife(s, { now: T0, seed: 'phase-1' });
  assert.equal(r.ok, true);
  assert.equal(r.changed, false, '排期已由 addBasket 定好；这一拍不额外改状态');
  assert.deepEqual(r.events, []);
  assert.equal(r.secondLife.status, 'home');
  assert.equal(r.secondLife.stats.trips, 0);
  assert.equal(r.inventory, undefined);
  s = { secondLife: r.secondLife, inventory: s.inventory };

  // 还没到出发窗口：不动。V6：首趟出发窗口 10–15 分钟 > notice TTL 10 分钟；
  // 为了不混入「notice 过期」事件，这里取刚放下后的时刻（T0+1000，notice 尚新鲜、离出发还早）。
  assert.ok(T0 + 1000 < scheduledAt, '刚放下时离首趟出发窗口还早');
  const early = tickSecondLife(s, { now: T0 + 1000, seed: 'phase-1' });
  assert.equal(early.changed, false);
  assert.deepEqual(early.events, []);
  assert.equal(early.secondLife.status, 'home');

  // 同一 (state, now) 幂等：重复调用结果完全一致
  const tDepart = T0 + SL_TIMING.firstDepartMaxMs;
  assert.ok(tDepart >= scheduledAt, '窗口上界必定已到排期');
  const d1 = tickSecondLife(s, { now: tDepart, seed: 'depart-1' });
  const d2 = tickSecondLife(s, { now: tDepart, seed: 'depart-1' });
  assert.deepEqual(d2, d1, '同一 (state, now, seed) 调 tick 必须幂等');
  assert.ok(d1.events.includes('departed'));
  assert.equal(d1.secondLife.status, 'away');
  assert.equal(d1.secondLife.awaySince, tDepart);
  assert.equal(d1.secondLife.notice, null, '出发后 notice 清掉');
  s = merge(s, d1);

  // 2.4 出发快照：首趟 20–40 分钟、首趟城来自 starter、取走全部可带食物、只扣真实带走的
  const trip = s.secondLife.trip;
  assert.ok(cityById(trip.cityId));
  assert.ok(SL_STARTER_CITIES.includes(trip.cityId) || cityById(trip.cityId).deep, '首趟应是 starter/深度城');
  const duration = trip.dueAt - trip.startedAt;
  assert.ok(duration >= SL_TIMING.firstTripMinMs && duration <= SL_TIMING.firstTripMaxMs, '首趟在外 20–40 分钟');
  assert.ok(trip.dueAt <= trip.startedAt + SL_TIMING.maxTripMs);
  assert.equal(trip.stage, 1);
  assert.equal(trip.startedAt, tDepart);
  // 没有失败/倒计时/途中选择：内部 trip 里也不存在这些字段（没有可输的局，也没有要玩家做的选择）
  for (const k of ['failed', 'failChance', 'pending', 'choice', 'choices', 'hungry', 'foodNeed', 'stamina', 'attrs', 'progress']) {
    assert.equal(Object.prototype.hasOwnProperty.call(trip, k), false, 'trip 不应有失败/倒计时/选择字段: ' + k);
  }
  assert.deepEqual([...trip.takenFood].sort(), ['drink.tea', 'snack.corn'], '首趟把门口能带的食物都带上');
  assert.equal(trip.takenKeepsake, null);
  assert.ok(d1.inventory, '带走食物必须返回库存补丁');
  assert.deepEqual(d1.inventory, { 'snack.corn': 1 }, '只扣真实带走的两份：corn 2→1，tea 1→删键');
  assert.equal(s.inventory['snack.corn'], 1);
  assert.equal(s.inventory['drink.tea'], undefined);
  assert.deepEqual(s.secondLife.basket, [], '带走的从篮子移除');
  assert.equal(s.secondLife.stats.trips, 1);
  assert.equal(s.secondLife.stats.returns, 0);
  assert.equal(s.secondLife.gacha.stamps, 10, '出发/在途不改邮票');
  assert.equal(s.secondLife.gacha.pulls, 0);

  // 对输出再 tick 同一 now：不再出发/扣库存
  const dAgain = tickSecondLife(s, { now: tDepart, seed: 'depart-1' });
  assert.equal(dAgain.changed, false);
  assert.deepEqual(dAgain.events, []);
  assert.deepEqual(dAgain.secondLife, s.secondLife);
  assert.equal(dAgain.inventory, undefined);

  // 2.5 途中（明信片前）：视图只给 startedAt/day/postcard，绝不带目的地/归期
  const vAway = secondLifeView(deepFreeze(clone(s)), trip.startedAt + 1000);
  assertViewShape(vAway);
  assert.equal(vAway.status, 'away');
  assert.equal(vAway.away, true);
  assert.equal(vAway.awaySince, trip.startedAt);
  assert.equal(vAway.day, 1);
  assert.equal(vAway.awayInfo.startedAt, trip.startedAt);
  assert.equal(vAway.awayInfo.day, 1);
  assert.equal(vAway.awayInfo.postcard, null, '明信片未到 → 不暴露目的地');
  assert.deepEqual(Object.keys(vAway.awayInfo).sort(), ['day', 'postcard', 'startedAt']);
  assert.equal(JSON.stringify(vAway.awayInfo).includes(trip.cityId), false);
  assert.equal(JSON.stringify(vAway.awayInfo).includes(cityById(trip.cityId).name), false);
  assert.equal(vAway.latestReturn, null);
  assert.equal(vAway.returns.length, 0);
  assert.equal(vAway.meta.trips, 1);
  assert.equal(vAway.meta.firstTime, undefined, '已出发过 → 不再 firstTime');

  // 2.6 途中明信片：一张；第二拍不再发；只有在明信片到了之后才带城
  const pcAt = Math.floor(trip.startedAt + duration * 0.6);
  assert.ok(pcAt < trip.dueAt);
  r = tickSecondLife(s, { now: pcAt, seed: 'mid-1' });
  assert.ok(r.events.includes('postcard'));
  assert.equal(r.secondLife.status, 'away');
  assert.equal(r.secondLife.postcards.length, 1);
  const pc = r.secondLife.trip.postcard;
  assert.ok(pc);
  assert.equal(pc.cityId, trip.cityId);
  assert.equal(pc.cityName, cityById(trip.cityId).name);
  assert.equal(pc.image, '/sharkpig-games/travel/photo/' + trip.cityId + '.jpg');
  assert.ok(pc.text.length > 0 && pc.caption.length > 0);
  assert.equal(pc.at, pcAt);
  assert.equal(r.inventory, undefined);
  s = merge(s, r);

  const midAgain = tickSecondLife(s, { now: pcAt + 1000, seed: 'mid-2' });
  assert.equal(midAgain.changed, false, '途中最多一张明信片');
  assert.equal(midAgain.secondLife.postcards.length, 1);

  const vPc = secondLifeView(deepFreeze(clone(s)), pcAt + 1000);
  assertViewShape(vPc);
  assert.ok(vPc.awayInfo.postcard);
  assert.equal(vPc.awayInfo.postcard.cityId, trip.cityId);
  assert.equal(vPc.awayInfo.postcard.cityName, cityById(trip.cityId).name);
  assert.equal(vPc.awayInfo.postcard.image, '/sharkpig-games/travel/photo/' + trip.cityId + '.jpg');
  assert.ok(vPc.awayInfo.postcard.text.length > 0);

  // 2.7 归来：自动写 returns / keepsakes / visited / friends；不要求领取；不扣库存
  const tBack = trip.dueAt;
  const back = tickSecondLife(s, { now: tBack, seed: 'back-1' });
  assert.equal(back.ok, true);
  assert.ok(back.events.includes('returned'));
  assert.equal(back.inventory, undefined, '归还不改库存');
  assert.equal(back.secondLife.status, 'home');
  assert.equal(back.secondLife.trip, null);
  assert.equal(back.secondLife.awaySince, 0);
  assert.equal(back.secondLife.returns.length, 1);
  assert.equal(back.secondLife.stats.returns, 1);
  // Travel V6：归来不再 +10 邮票；唯一来源是明信片首次收录（新卡 R=1 / SR=2 / SSR=3；复本 0）。
  const gainedCards = back.secondLife.album.cards.filter((c) => c.tripAt === trip.startedAt);
  const stampsGained = gainedCards.reduce((n, c) => n + ({ R: 1, SR: 2, SSR: 3 }[c.rarity] || 0), 0);
  assert.ok(gainedCards.length >= 1 && stampsGained > 0, '首趟归来至少收录主城市卡 + 新卡邮票');
  assert.equal(back.secondLife.gacha.stamps, 10 + stampsGained, 'V6：10 + 首次收录新卡邮票（无每趟 +10）');
  assert.equal(back.secondLife.album.cards.length, gainedCards.length, '首趟前 album 为空 → 本趟卡全是新卡');
  assert.equal(back.secondLife.gacha.pulls, 0);
  assert.deepEqual(back.secondLife.gacha.cards, {});
  assert.ok(back.secondLife.nextEligibleAt >= tBack + SL_TIMING.restMinMs && back.secondLife.nextEligibleAt <= tBack + SL_TIMING.restMaxMs, '归来后有休息窗口');
  s = merge(s, back);

  const ret = s.secondLife.returns[0];
  assertReturn(ret, { cityId: trip.cityId });
  assert.ok(isObj(ret.keepsake), '每趟归来至少带一件物件（首趟必为新物件）');
  assert.equal(ret.id, 'r-' + trip.startedAt + '-' + trip.cityId);
  assert.equal(ret.at, tBack);
  assert.equal(ret.stage, 1);
  assert.equal(ret.seen, false, '未打开看过 → seen:false，但物品与记忆已入库');
  assert.equal(ret.noteSource, 'template');
  assert.equal(ret.voicePending, true, '归来时 voicePending:true，可尝试 /life/voice');
  assert.equal(ret.keepsake.isNew, true);
  assert.equal(ret.photo.src, '/sharkpig-games/travel/photo/' + trip.cityId + '.jpg');

  // 自动入库：keepsakes / visited / friends / habits / promises / returns
  assert.ok(s.secondLife.keepsakes[ret.keepsake.id], '物件已入库（未领取也已在）');
  assert.equal(s.secondLife.keepsakes[ret.keepsake.id].placed, false);
  assert.equal(s.secondLife.keepsakes[ret.keepsake.id].usedCount, 0);
  assert.equal(s.secondLife.keepsakes[ret.keepsake.id].firstAt, tBack);
  assert.deepEqual(s.secondLife.visited[trip.cityId], { id: trip.cityId, visits: 1, lastAt: tBack });
  if (ret.friend) {
    assert.equal(ret.friend.metBefore, false);
    const f = s.secondLife.friends[ret.friend.id];
    assert.ok(f, '朋友已入库');
    assert.equal(f.times, 1);
    assert.equal(f.placeName, cityById(trip.cityId).name);
    assert.equal(f.metAt, tBack);
  }
  if (ret.guest) {
    const g = s.secondLife.friends[ret.guest.id];
    assert.ok(g, '客人也记进 friends');
    assert.equal(g.times, 1);
  }
  if (ret.change) {
    assert.ok(s.secondLife.habits.some((h) => h.id === ret.change.id && h.text === ret.change.text), '小习惯已入库');
    assert.equal(s.secondLife.habits.filter((h) => h.id === ret.change.id).length, 1);
  }
  if (ret.promise) {
    assert.ok(s.secondLife.promises.some((p) => p.id === ret.promise.id && p.text === ret.promise.text), '约定已入库');
  }

  // 2.8 归来后的投影：latestReturn 真实、unseenReturns 计数、物品/地图/朋友可见、无禁用字段
  const vRet = secondLifeView(deepFreeze(clone(s)), tBack + 1000);
  assertViewShape(vRet);
  assert.equal(vRet.status, 'home');
  assert.equal(vRet.away, false);
  assert.equal(vRet.awayInfo, null);
  assert.equal(vRet.day, 0);
  assert.equal(vRet.awaySince, 0);
  assert.equal(vRet.latestReturn.id, ret.id);
  assert.equal(vRet.returns.length, 1);
  assert.equal(vRet.unseenReturns, 1);
  assert.equal(vRet.latestReturn.seen, false);
  assert.equal(vRet.keepsakes.length, 1);
  assert.equal(vRet.keepsakes[0].id, ret.keepsake.id);
  assert.equal(vRet.keepsakes[0].placed, false);
  assert.equal(vRet.keepsakes[0].fromCity, cityById(trip.cityId).name);
  assert.equal(vRet.shelf.length, 0);
  assert.equal(vRet.visited.length, 1);
  assert.equal(vRet.visited[0].id, trip.cityId);
  assert.equal(vRet.visited[0].name, cityById(trip.cityId).name);
  assert.equal(vRet.visited[0].country, cityById(trip.cityId).country);
  assert.equal(vRet.visited[0].visits, 1);
  assert.ok(vRet.visited[0].x >= 0 && vRet.visited[0].x <= 1);
  assert.ok(vRet.visited[0].y >= 0 && vRet.visited[0].y <= 1);
  if (ret.friend) assert.ok(vRet.friends.some((f) => f.id === ret.friend.id && f.times === 1));
  if (ret.change) assert.ok(vRet.habits.some((h) => h.id === ret.change.id));
  if (ret.promise) assert.ok(vRet.promises.some((p) => p.id === ret.promise.id));
  assert.equal(vRet.meta.trips, 1);
  assert.equal(vRet.meta.firstTime, undefined);
  assert.equal(vRet.gacha.stamps, 10 + stampsGained, '视图反映归来后的邮票（只按首次收录新卡）');
  assert.equal(vRet.gacha.pulls, 0);
  assert.equal(vRet.basket.length, 0);
  assert.equal(vRet.offerings.length, 2, '库存只剩 1 份 corn + 1 件新物件 → 1 食物 + 1 旧物');
  assert.equal(vRet.offerings.filter((o) => o.kind === 'food').length, 1);
  assert.equal(vRet.offerings.filter((o) => o.kind === 'keepsake').length, 1);
  assert.equal(vRet.offerings.find((o) => o.kind === 'keepsake').key, 'keepsake:' + ret.keepsake.id);

  // 2.9 同一 now 再 tick：不重复结算、不重复发物件、不重复加 visited
  const dup = tickSecondLife(s, { now: tBack, seed: 'back-1' });
  assert.equal(dup.changed, false, '同一 now 再 tick 不重复结算');
  assert.equal(dup.secondLife.returns.length, 1);
  assert.equal(dup.secondLife.visited[trip.cityId].visits, 1);
  assert.equal(Object.keys(dup.secondLife.keepsakes).length, 1);
  assert.equal(dup.secondLife.stats.returns, 1);
  assert.equal(dup.inventory, undefined);
  assert.deepEqual(dup.secondLife, s.secondLife);

  // 2.10 视图不改入参，改视图结果不污染状态
  const before = clone(s);
  const v1 = secondLifeView(s, tBack + 1);
  v1.latestReturn.title = 'HACKED';
  v1.latestReturn.photo.src = 'https://evil.example/x.jpg';
  v1.keepsakes[0].name = 'HACKED';
  assert.deepEqual(s, before, '视图不得改入参；改视图结果不得影响状态');
  const v2 = secondLifeView(s, tBack + 1);
  assert.equal(v2.latestReturn.title, ret.title);
  assert.equal(v2.keepsakes[0].name, ret.keepsake.name);
});

/* ── 3. 未看归来不重复结算；看只是看过 ──────────────────────────────────── */

test('未看归来不重复结算；markReturnSeen 幂等且不发奖励；物品早已入库', () => {
  const base = firstTripHome();
  const ret = base.ret;
  let s = deepFreeze(clone(base.state)); // 全程不改入参

  // 没看过：东西已经在 keepsakes / visited / returns 里
  assert.equal(ret.seen, false);
  assert.ok(base.state.secondLife.keepsakes[ret.keepsake.id]);
  assert.ok(base.state.secondLife.visited[base.trip.cityId]);
  assert.equal(base.state.secondLife.returns.length, 1);

  // 没看就再 tick：不会因为「没看」重复结算/重复发
  const r1 = tickSecondLife(s, { now: base.returnAt + 1, seed: 'before-seen' });
  assert.equal(r1.changed, false);
  assert.equal(r1.secondLife.returns.length, 1);
  assert.equal(r1.secondLife.visited[base.trip.cityId].visits, 1);
  assert.equal(Object.keys(r1.secondLife.keepsakes).length, Object.keys(base.state.secondLife.keepsakes).length);
  assert.equal(r1.secondLife.gacha.stamps, base.state.secondLife.gacha.stamps, '未看/再 tick 不会重复加邮票');

  // 未知 id / 空 id：安全失败，不改状态
  for (const bad of [{ id: 'r-nope' }, { id: '' }, {}]) {
    const m = markReturnSeen(s, bad);
    assert.equal(m.ok, false);
    assert.equal(m.changed, false);
    assert.deepEqual(m.secondLife, normalizeSecondLife(base.state.secondLife));
  }

  // 标记看过：只改 seen；keepsakes / visited / returns 内容不变
  const keptBefore = clone(base.state.secondLife.keepsakes);
  const visitedBefore = clone(base.state.secondLife.visited);
  const m1 = markReturnSeen(s, { id: ret.id });
  assert.equal(m1.ok, true);
  assert.equal(m1.changed, true);
  assert.equal(m1.secondLife.returns[0].seen, true);
  assert.deepEqual(m1.secondLife.keepsakes, keptBefore);
  assert.deepEqual(m1.secondLife.visited, visitedBefore);
  assert.equal(m1.secondLife.returns.length, 1);
  assert.equal(m1.secondLife.stats.returns, 1);
  assert.equal(m1.secondLife.gacha.stamps, base.state.secondLife.gacha.stamps, '看过归来不改邮票（邮票在归来时已入账）');

  // 幂等：再标一次 ok 且不变
  const m2 = markReturnSeen({ secondLife: m1.secondLife, inventory: base.state.inventory }, { id: ret.id });
  assert.equal(m2.ok, true);
  assert.equal(m2.changed, false);
  assert.deepEqual(m2.secondLife, m1.secondLife);

  // 视图：unseenReturns 归零、latestReturn.seen:true
  const vBefore = secondLifeView(base.state, base.returnAt + 1);
  assert.equal(vBefore.unseenReturns, 1);
  const vAfter = secondLifeView({ secondLife: m1.secondLife, inventory: base.state.inventory }, base.returnAt + 2);
  assertViewShape(vAfter);
  assert.equal(vAfter.unseenReturns, 0);
  assert.equal(vAfter.latestReturn.seen, true);
});

/* ── 4. 后续节奏：更慢、不固定、≤4 天、总会回来 ──────────────────────────── */

test('首趟之后节奏更慢：休息 45 分钟–3 小时；每趟 6 小时–4 天；到点必归；不固定', () => {
  const base = firstTripHome({ seed: 'rhythm-first' });
  const postReturn = deepFreeze(clone(base.state));

  // 休息窗口内：不会立刻又走
  const restMin = base.nextAt - base.returnAt;
  assert.ok(restMin >= SL_TIMING.restMinMs && restMin <= SL_TIMING.restMaxMs);
  for (const offset of [1, SL_TIMING.restMinMs - 1]) {
    const r = tickSecondLife(postReturn, { now: base.returnAt + offset, seed: 'rest-check' });
    assert.equal(r.changed, false, '休息中不应出发 (offset=' + offset + ')');
    assert.equal(r.secondLife.status, 'home');
    assert.equal(r.events.includes('departed'), false);
  }

  // 用同一个 seed 在不同时刻各跑一趟后续行程：时长不固定、都在 6h–4d 内
  const durations = new Set();
  let longTrip = null;
  for (let i = 0; i < 16; i++) {
    const seed = 'later-' + i;
    const dep = departLater(postReturn, seed);
    const trip = dep.state.secondLife.trip;
    assert.ok(cityById(trip.cityId));
    const dur = trip.dueAt - trip.startedAt;
    assert.ok(dur >= 6 * HOUR, '后续最短 6 小时（首趟最长才 40 分钟）');
    assert.ok(dur <= SL_TIMING.maxTripMs, '单趟最长不超过 4 天');
    assert.ok(dur <= 4 * DAY);
    durations.add(dur);
    if (dur > 2 * DAY && !longTrip) longTrip = { dep, trip, dur };

    // 行程中任意时刻视图 day 都在 1..4，且 never 泄露 dueAt
    const v = secondLifeView(dep.state, trip.startedAt + 1);
    assertViewShape(v);
    assert.equal(v.day, 1);
    assert.equal(v.awayInfo.postcard, null);
  }
  assert.ok(durations.size >= 5, '后续时长应明显不固定（16 个 seed 至少 5 种时长），实际 ' + durations.size);

  // 长行程：day 随天数增长但封顶 4；到 dueAt-1 仍未归，到 dueAt 必归
  assert.ok(longTrip, '应有超过 2 天的行程用于验 day');
  const { dep: longDep, trip: lt } = longTrip;
  // 先在中途寄出明信片，再验「dueAt 之前不归」才算数（否则这一拍会寄明信片 → changed）
  const longMid = tickSecondLife(longDep.state, { now: lt.postcardAt, seed: 'long-mid' });
  assert.ok(longMid.events.includes('postcard'));
  const longAway = merge(longDep.state, longMid);
  const home = tickSecondLife(longAway, { now: lt.dueAt - 1, seed: 'not-yet' });
  assert.equal(home.changed, false, 'dueAt 之前不归');
  assert.equal(home.secondLife.status, 'away');
  const vDay2 = secondLifeView(longAway, lt.startedAt + DAY + 1);
  assertViewShape(vDay2);
  assert.equal(vDay2.day, 2, '超过 1 天 → 第 2 天');
  const vDayCap = secondLifeView(longAway, lt.dueAt + 10 * DAY);
  assertViewShape(vDayCap);
  assert.equal(vDayCap.day, 4, 'day 封顶 4，不出现第 5 天');
  const returned = tickSecondLife(longAway, { now: lt.dueAt, seed: 'due' });
  assert.ok(returned.events.includes('returned'), '到 dueAt 必归');
  assert.equal(returned.secondLife.status, 'home');
  assert.equal(returned.secondLife.awaySince, 0);
  assert.equal(returned.secondLife.returns.length, 2, '首趟归来 + 这趟归来');
  assert.equal(returned.secondLife.returns[0].cityId, lt.cityId);
  assert.equal(returned.secondLife.returns[0].at, lt.dueAt);

  // 每次归来后 nextEligibleAt = 归来时刻 + [45m, 3h]，绝不累积多趟
  const nextGap = returned.secondLife.nextEligibleAt - lt.dueAt;
  assert.ok(nextGap >= SL_TIMING.restMinMs && nextGap <= SL_TIMING.restMaxMs);
  // 即使离线很久（休息结束之后很久才 tick），也只出发一趟，不补跑多趟
  const noChain = tickSecondLife({ secondLife: returned.secondLife, inventory: longAway.inventory }, { now: lt.dueAt + nextGap + 1, seed: 'next' });
  assert.ok(noChain.events.includes('departed'), '休息结束后下一趟才出发');
  assert.equal(noChain.secondLife.returns.length, 2, '一次只结算一趟，不补跑');
  assert.equal(noChain.secondLife.stats.trips, 3);

  // 离线很久（30 天后才打开）：只从「现在」出发一趟，不补跑多趟、不补发明信片/归来
  const farLater = tickSecondLife({ secondLife: returned.secondLife, inventory: longAway.inventory }, { now: lt.dueAt + 30 * DAY, seed: 'far-later' });
  assert.ok(farLater.events.includes('departed'), '离线很久后打开 → 从当下出发');
  assert.equal(farLater.secondLife.trip.startedAt, lt.dueAt + 30 * DAY, '出发时刻记为发现它的那一刻，不追补过去');
  assert.equal(farLater.secondLife.returns.length, 2, '离线不累积待领取任务/不补跑');
  assert.equal(farLater.secondLife.postcards.length, returned.secondLife.postcards.length, '离线不积压明信片');
  assert.equal(farLater.secondLife.stats.trips, 3);
  // 之后照常到点归来
  const farMid = tickSecondLife(farLater, { now: farLater.secondLife.trip.postcardAt, seed: 'far-mid' });
  assert.ok(farMid.events.includes('postcard'));
  const farBack = tickSecondLife(merge(farLater, farMid), { now: farLater.secondLife.trip.dueAt, seed: 'far-back' });
  assert.ok(farBack.events.includes('returned'));
  assert.equal(farBack.secondLife.returns.length, 3);
});

/* ── 5. 取物是它的选择：未带走不扣食物；只在真实带走时扣 ─────────────────── */

test('取物是它的选择：带走的才扣库存；没带走的留在篮子/库存；旧物借出会回来', () => {
  // 首趟带 1 份 corn：inventory 2→1；首趟 → 归一后剩 { corn:1, tea:1 }
  const base = firstTripHome({ inventory: { 'snack.corn': 2, 'drink.tea': 1 }, basket: ['food:snack.corn'] });
  assert.equal(base.state.inventory['snack.corn'], 1, '首趟带走 1 份 corn');
  assert.equal(base.state.inventory['drink.tea'], 1, '首趟没带 tea → 不扣');
  assert.deepEqual(base.trip.takenFood, ['snack.corn']);
  const invBefore = clone(base.state.inventory);
  assert.deepEqual(invBefore, { 'snack.corn': 1, 'drink.tea': 1 });

  // 5.1 后续「只挑一件」：带走的扣 1，没带走的原样留在库存 + 篮子
  let s = withBasket(base.state, ['food:snack.corn', 'food:drink.tea'], base.returnAt + 1);
  let dep = departLater(s, takeSeed('one'));
  let trip = dep.state.secondLife.trip;
  assert.equal(trip.takenFood.length, 1, 'take-one 应只带一件');
  const takenKey = trip.takenFood[0];
  const leftKey = takenKey === 'snack.corn' ? 'drink.tea' : 'snack.corn';
  assert.ok(dep.tick.inventory, '有真实带走 → 有库存补丁');
  assert.equal(dep.tick.inventory[takenKey], undefined, '带走的那份 1→0 删键');
  assert.equal(dep.tick.inventory[leftKey], invBefore[leftKey], '没带走的库存不动');
  assert.deepEqual(dep.state.secondLife.basket.map((b) => b.key), ['food:' + leftKey], '没带走的留在门口');
  // 扣减总和严格 = 带走件数
  const totalBefore = Object.values(invBefore).reduce((a, b) => a + b, 0);
  const totalAfter = Object.values(dep.state.inventory).reduce((a, b) => a + b, 0);
  assert.equal(totalBefore - totalAfter, 1);

  // 5.2 后续「什么都不带」：零库存补丁、库存不变、两件都留在门口；away 时拒绝写篮子
  s = withBasket(base.state, ['food:snack.corn', 'food:drink.tea'], base.returnAt + 1);
  dep = departLater(s, takeSeed('none'));
  trip = dep.state.secondLife.trip;
  assert.deepEqual(trip.takenFood, [], 'take-none 不带食物');
  assert.equal(dep.tick.inventory, undefined, '没带走 → 不返回库存补丁');
  assert.deepEqual(dep.state.inventory, invBefore, '没带走 → 库存一点不动');
  assert.deepEqual(dep.state.secondLife.basket.map((b) => b.key), ['food:snack.corn', 'food:drink.tea'], '没带走 → 原样留在门口（保持放入顺序）');
  const awayState = dep.state;
  const awayAdd = addBasket(awayState, { key: 'food:snack.chips', now: dep.when + 1 });
  assert.equal(awayAdd.ok, false);
  assert.equal(awayAdd.reason, 'away');
  const awayRemove = removeBasket(awayState, { key: 'food:drink.tea' });
  assert.equal(awayRemove.ok, false);
  assert.equal(awayRemove.reason, 'away');
  const awayClear = clearBasket(awayState, { now: dep.when + 1 });
  assert.equal(awayClear.ok, false);
  assert.equal(awayClear.reason, 'away');
  assert.equal(awayAdd.secondLife.basket.length, 2);
  assert.equal(awayRemove.secondLife.basket.length, 2);
  assert.equal(awayClear.secondLife.basket.length, 2);
  // away 视图仍显示门口留着的东西（但它不在家，写操作被拒）
  const vAwayBasket = secondLifeView(awayState, dep.when + 1);
  assertViewShape(vAwayBasket);
  assert.equal(vAwayBasket.basket.length, 2);
  assert.equal(vAwayBasket.basketFull, true);

  // 5.3 后续「全带」：两份都扣、篮子清空
  s = withBasket(base.state, ['food:snack.corn', 'food:drink.tea'], base.returnAt + 1);
  dep = departLater(s, takeSeed('all'));
  trip = dep.state.secondLife.trip;
  assert.deepEqual([...trip.takenFood].sort(), ['drink.tea', 'snack.corn']);
  assert.deepEqual(dep.state.secondLife.basket, []);
  assert.deepEqual(dep.state.inventory, {});
  const totalAll = Object.values(dep.state.inventory).reduce((a, b) => a + b, 0);
  assert.equal(totalBefore - totalAll, 2);

  // 5.4 旧物借出会回来：usedCount+1、仍在 keepsakes、摆放状态保留、不重复结算
  let own = firstTripHome({ seed: 'borrow-first' });
  const kid = own.ret.keepsake.id;
  let sh = own.state;
  let shelf = toggleShelf(sh, { id: kid });
  assert.equal(shelf.ok, true);
  sh = { secondLife: shelf.secondLife, inventory: sh.inventory };
  assert.equal(sh.secondLife.keepsakes[kid].placed, true);
  assert.equal(sh.secondLife.keepsakes[kid].usedCount, 0);

  sh = withBasket(sh, ['keepsake:' + kid], own.returnAt + 1);
  dep = departLater(sh, takeSeed('all'));
  assert.equal(dep.state.secondLife.trip.takenKeepsake, kid, 'take-all 借走旧物');
  assert.deepEqual(dep.state.secondLife.basket, []);
  assert.equal(dep.state.secondLife.keepsakes[kid].usedCount, 0, '在途时尚未 +1');
  const trip2 = dep.state.secondLife.trip;
  const fin = finishTrip(dep.state, trip2, { seed: 'borrow-return' });
  assert.equal(fin.state.secondLife.keepsakes[kid].usedCount, 1, '归还后 usedCount+1');
  assert.equal(fin.state.secondLife.keepsakes[kid].placed, true, '摆放状态保留');
  assert.ok(fin.state.secondLife.keepsakes[kid], '旧物没有消失');
  const ret2 = fin.state.secondLife.returns[0];
  assertReturn(ret2, { cityId: trip2.cityId });
  assert.ok(isObj(ret2.keepsake), '每趟归来至少带一件物件');
  // 若它又把同一件带回来：不算新；若带回新物件：isNew 取决于此前是否拥有
  if (ret2.keepsake.id === kid) assert.equal(ret2.keepsake.isNew, false);
  else assert.equal(ret2.keepsake.isNew, true);
  // 同一 now 再 tick：usedCount 不会被加第二次
  const dup = tickSecondLife(fin.state, { now: trip2.dueAt, seed: 'borrow-return' });
  assert.equal(dup.changed, false);
  assert.equal(dup.secondLife.keepsakes[kid].usedCount, 1);

  // 5.5 两件旧物同时在篮子：一次最多借一件，另一件留在门口
  const twoIds = Object.keys(SL_OBJECTS).slice(0, 2);
  assert.equal(twoIds.length, 2);
  let life = normalizeSecondLife({
    ...emptySecondLife(),
    stats: { trips: 1, returns: 1 },
    nextEligibleAt: T0,
    keepsakes: {
      [twoIds[0]]: { placed: false, firstAt: 1 },
      [twoIds[1]]: { placed: false, firstAt: 2 },
    },
  });
  let two = withBasket({ secondLife: life, inventory: {} }, ['keepsake:' + twoIds[0], 'keepsake:' + twoIds[1]], T0);
  const r2 = tickSecondLife(two, { now: T0, seed: takeSeed('all') });
  assert.ok(r2.events.includes('departed'));
  const borrowed = r2.secondLife.trip.takenKeepsake;
  assert.ok(twoIds.includes(borrowed), '应借走其中一件');
  assert.equal(r2.secondLife.basket.length, 1, '另一件留在门口');
  assert.equal(r2.secondLife.basket[0].key, 'keepsake:' + twoIds.find((id) => id !== borrowed));
});

/* ── 6. 篮子规则 ─────────────────────────────────────────────────────────── */

test('篮子：最多 2 件、key 不重复、只收真实库存/已拥有物件、away 拒绝、可拿可清', () => {
  let s = { secondLife: emptySecondLife(), inventory: { 'snack.corn': 1, 'snack.chips': 1, 'drink.tea': 1 } };
  deepFreeze(s);

  // 不合法 key / 没库存 / 没拥有的旧物
  for (const [key, reason] of [
    ['food:nope', 'bad-key'],
    ['keepsake:ticket', 'not-owned'],
    ['snack.corn', 'bad-key'],
    ['', 'bad-key'],
    [undefined, 'bad-key'],
    [123, 'bad-key'],
    ['keepsake:nope', 'bad-key'],
    ['food:__proto__', 'bad-key'],
    ['keepsake:__proto__', 'bad-key'],
  ]) {
    const r = addBasket(s, { key, now: T0 });
    assert.equal(r.ok, false, '非法 key 应拒绝: ' + String(key));
    assert.equal(r.reason, reason, 'key=' + String(key));
    assert.equal(r.secondLife.basket.length, 0);
    assert.equal(r.changed, false);
  }

  // 库存里没有的（已存在的 key 但 inventory 0）
  let r = addBasket({ secondLife: emptySecondLife(), inventory: {} }, { key: 'food:snack.corn', now: T0 });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'no-stock');
  // 库存未知（没有 state.inventory，也没传 options.inventory）→ 不猜，拒绝
  r = addBasket({ secondLife: emptySecondLife() }, { key: 'food:snack.corn', now: T0 });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'no-stock');
  // options.inventory 优先于 state.inventory
  r = addBasket(s, { key: 'food:snack.corn', now: T0, inventory: {} });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'no-stock');

  // 正常放两件
  r = addBasket(s, { key: 'food:snack.corn', now: T0 });
  assert.equal(r.ok, true);
  s = { secondLife: r.secondLife, inventory: s.inventory };
  assert.equal(s.inventory['snack.corn'], 1, '放到门口不预扣库存');
  r = addBasket(s, { key: 'food:snack.corn', now: T0 + 1 });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'in-basket', '同一 key 不能放两份');
  r = addBasket(s, { key: 'food:snack.chips', now: T0 + 1 });
  assert.equal(r.ok, true);
  s = { secondLife: r.secondLife, inventory: s.inventory };
  r = addBasket(s, { key: 'food:drink.tea', now: T0 + 2 });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'full', '最多 2 件');
  assert.equal(r.secondLife.basket.length, 2);

  // 视图：basketFull / offerings inBasket / basket 解析名字与图
  const v = secondLifeView(s, T0 + 2);
  assertViewShape(v);
  assert.equal(v.basketFull, true);
  assert.deepEqual(v.basket.map((b) => b.key), ['food:snack.corn', 'food:snack.chips']);
  assert.equal(v.basket[0].name, CATALOG['snack.corn'].name);
  assert.equal(v.basket[0].emoji, CATALOG['snack.corn'].emoji);
  assert.equal(v.basket[0].at, T0);
  assert.equal(v.basket[1].at, T0 + 1);
  assert.equal(v.offerings.find((o) => o.key === 'food:snack.corn').inBasket, true);
  assert.equal(v.offerings.find((o) => o.key === 'food:drink.tea').inBasket, false);
  assert.equal(v.notice.at, T0 + 1);

  // 拿回一件
  let rm = removeBasket(s, { key: 'food:snack.chips' });
  assert.equal(rm.ok, true);
  assert.equal(rm.changed, true);
  assert.deepEqual(rm.secondLife.basket.map((b) => b.key), ['food:snack.corn']);
  assert.equal(rm.secondLife.notice.at, T0 + 1, '篮子里还有东西 → notice 保留');
  s = { secondLife: rm.secondLife, inventory: s.inventory };
  rm = removeBasket(s, { key: 'food:snack.chips' });
  assert.equal(rm.ok, false);
  assert.equal(rm.reason, 'not-in-basket');
  rm = removeBasket(s, { key: 'food:nope' });
  assert.equal(rm.ok, false);
  assert.equal(rm.reason, 'bad-key');

  // 清空：basket 空、notice 清掉；再清一次是幂等 no-op
  let cl = clearBasket(s, { now: T0 + 10 });
  assert.equal(cl.ok, true);
  assert.equal(cl.changed, true);
  assert.deepEqual(cl.secondLife.basket, []);
  assert.equal(cl.secondLife.notice, null);
  const cl2 = clearBasket({ secondLife: cl.secondLife, inventory: s.inventory }, { now: T0 + 11 });
  assert.equal(cl2.ok, true);
  assert.equal(cl2.changed, false);
  assert.deepEqual(cl2.secondLife, cl.secondLife);

  // 放/拿都不是出发按钮：篮子操作后状态仍是 home
  assert.equal(s.secondLife.status, 'home');
  assert.equal(rm.secondLife.status, 'home');
});

test('已拥有旧物可以放门口；notice 有 10 分钟时效（tick 清理 + 视图隐藏）', () => {
  const base = firstTripHome({ seed: 'notice-first' });
  const kid = base.ret.keepsake.id;
  let s = withBasket(base.state, ['keepsake:' + kid], base.returnAt + 1);
  assert.equal(s.secondLife.basket.length, 1);
  assert.equal(s.secondLife.basket[0].key, 'keepsake:' + kid);

  const vNow = secondLifeView(s, base.returnAt + 2);
  assertViewShape(vNow);
  assert.ok(vNow.notice);
  assert.equal(vNow.basket[0].kind, 'keepsake');
  assert.ok(vNow.basket[0].image.startsWith('/sharkpig-games/life/art/object-'));
  assert.equal(vNow.basket[0].fromCity, base.ret.keepsake.fromCity);
  const offer = vNow.offerings.find((o) => o.key === 'keepsake:' + kid);
  assert.ok(offer && offer.inBasket === true && offer.fromCity);

  // 超过 10 分钟：视图不再展示；tick 会把它清掉（但不会因此出发/扣东西）
  const staleAt = base.returnAt + 1 + SL_TIMING.noticeTtlMs + 1; // notice.at = returnAt + 1
  const vStale = secondLifeView(s, staleAt);
  assertViewShape(vStale);
  assert.equal(vStale.notice, null, '过期 notice 不再展示');
  const r = tickSecondLife(s, { now: staleAt, seed: 'notice-check' });
  assert.equal(r.ok, true);
  assert.equal(r.secondLife.notice, null);
  assert.ok(r.events.includes('notice-cleared'));
  // 还没到 nextEligibleAt（10 分钟 < 45 分钟休息）→ 不出门
  assert.equal(r.secondLife.status, 'home');
  assert.equal(r.secondLife.basket.length, 1, '清 notice 不影响篮子');
  assert.equal(r.inventory, undefined);
  // 再 tick 同一 now：幂等
  const r2 = tickSecondLife(merge(s, r), { now: staleAt, seed: 'notice-check' });
  assert.equal(r2.changed, false);
  assert.deepEqual(r2.events, []);
});

/* ── 7. 物件架 ───────────────────────────────────────────────────────────── */

test('物件架：toggleShelf 摆出/收回；最多 6 件；未拥有拒绝；允许 away 时整理', () => {
  const base = firstTripHome({ seed: 'shelf-first' });
  const kid = base.ret.keepsake.id;
  let s = deepFreeze(clone(base.state));

  // 未拥有 / 非法 id
  for (const bad of ['nope', '', null, 'keepsake:nope']) {
    const r = toggleShelf(s, { id: bad });
    assert.equal(r.ok, false);
    assert.equal(r.changed, false);
    assert.equal(r.secondLife.keepsakes[kid].placed, false);
  }

  // 摆出
  let r = toggleShelf(s, { id: kid });
  assert.equal(r.ok, true);
  assert.equal(r.changed, true);
  assert.equal(r.placed, true);
  assert.equal(r.secondLife.keepsakes[kid].placed, true);
  s = { secondLife: r.secondLife, inventory: s.inventory };
  let v = secondLifeView(s, base.returnAt + 5);
  assertViewShape(v);
  assert.equal(v.shelf.length, 1);
  assert.equal(v.shelf[0].id, kid);
  assert.equal(v.shelf[0].name, base.ret.keepsake.name);
  assert.equal(v.keepsakes.find((k) => k.id === kid).placed, true);

  // 收回（也接受 keepsake: 前缀）
  r = toggleShelf(s, { id: 'keepsake:' + kid });
  assert.equal(r.ok, true);
  assert.equal(r.placed, false);
  s = { secondLife: r.secondLife, inventory: s.inventory };
  v = secondLifeView(s, base.returnAt + 6);
  assertViewShape(v);
  assert.equal(v.shelf.length, 0);
  assert.equal(v.keepsakes.find((k) => k.id === kid).placed, false);

  // 摆满 6 件（用合法物件 id 构造一个已拥有 7 件的状态）
  const ids = Object.keys(SL_OBJECTS).filter((id) => SL_OBJECTS[id]);
  assert.ok(ids.length >= 7, 'SL_OBJECTS 至少 7 件');
  const rawLife = normalizeSecondLife({
    ...emptySecondLife(),
    keepsakes: Object.fromEntries(ids.slice(0, 7).map((id, i) => [id, { placed: i < 6, firstAt: T0 + i }])),
  });
  let many = { secondLife: rawLife, inventory: {} };
  v = secondLifeView(many, T0 + 100);
  assertViewShape(v);
  assert.equal(v.keepsakes.length, 7);
  assert.equal(v.shelf.length, 6, '最多 6 件摆放');
  const seventh = ids[6];
  r = toggleShelf(many, { id: seventh });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'shelf-full');
  assert.equal(r.secondLife.keepsakes[seventh].placed, false);
  // 先收回一件，再摆第七件
  const first = ids[0];
  r = toggleShelf(many, { id: first });
  assert.equal(r.ok, true);
  assert.equal(r.placed, false);
  many = { secondLife: r.secondLife, inventory: {} };
  r = toggleShelf(many, { id: seventh });
  assert.equal(r.ok, true);
  assert.equal(r.placed, true);
  many = { secondLife: r.secondLife, inventory: {} };
  v = secondLifeView(many, T0 + 101);
  assertViewShape(v);
  assert.equal(v.shelf.length, 6);

  // 坏档里摆了 7 件：normalize 只保留前 6 件
  const over = normalizeSecondLife({
    keepsakes: Object.fromEntries(ids.slice(0, 7).map((id, i) => [id, { placed: true, firstAt: T0 + i }])),
  });
  assert.equal(Object.values(over.keepsakes).filter((k) => k.placed).length, 6);

  // away 时也可以整理架子（这是「家」的事，不是出发）
  const awayState = { secondLife: normalizeSecondLife({ ...emptySecondLife(), status: 'away', trip: { cityId: ids.length ? 'chengdu' : 'chengdu', startedAt: T0, dueAt: T0 + HOUR, stage: 1, seed: 's' }, keepsakes: { [ids[0]]: { placed: false, firstAt: T0 } } }), inventory: {} };
  const aw = toggleShelf(awayState, { id: ids[0] });
  assert.equal(aw.ok, true);
  assert.equal(aw.secondLife.status, 'away');
  assert.equal(aw.secondLife.keepsakes[ids[0]].placed, true);
});

/* ── 8. 模型便条：每趟最多一次；失败保持模板 ─────────────────────────────── */

test('applyLifeVoice：成功写 note/model；每趟最多一次；失败消耗机会但保持模板', () => {
  const base = firstTripHome({ seed: 'voice-first' });
  const ret = base.ret;
  const s = base.state;
  assert.equal(ret.noteSource, 'template');
  assert.equal(ret.voicePending, true);

  // 未知 id / 空 id
  for (const bad of [{ id: 'r-nope', note: '写点什么' }, { id: '', note: '写点什么' }]) {
    const r = applyLifeVoice(s, bad);
    assert.equal(r.ok, false);
    assert.equal(r.changed, false);
    assert.deepEqual(r.secondLife, normalizeSecondLife(s.secondLife));
  }

  // 失败路径 A：ok:false（模型超时/无模型）→ voicePending 消耗、note 保持模板、changed:true
  const failA = applyLifeVoice(s, { id: ret.id, ok: false });
  assert.equal(failA.ok, false);
  assert.equal(failA.reason, 'model-failed');
  assert.equal(failA.changed, true);
  assert.equal(failA.secondLife.returns[0].note, ret.note, '失败保持模板便条');
  assert.equal(failA.secondLife.returns[0].noteSource, 'template');
  assert.equal(failA.secondLife.returns[0].voicePending, false, '失败也消耗这趟唯一一次机会');
  // 之后不允许再写
  const afterFail = applyLifeVoice({ secondLife: failA.secondLife, inventory: s.inventory }, { id: ret.id, note: '它说面很好吃。' });
  assert.equal(afterFail.ok, false);
  assert.equal(afterFail.reason, 'already-tried');
  assert.equal(afterFail.changed, false);
  assert.equal(afterFail.secondLife.returns[0].note, ret.note);

  // 失败路径 B：空便条 / 超 80 字 → bad-note，仍保持模板
  for (const note of ['', '   ', '\n\n', '啊'.repeat(SL_RULES.maxVoiceNoteChars + 1)]) {
    const r = applyLifeVoice(s, { id: ret.id, note });
    assert.equal(r.ok, false, '不合格便条应拒绝: ' + JSON.stringify(note.slice(0, 10)));
    assert.equal(r.reason, 'bad-note');
    assert.equal(r.changed, true);
    assert.equal(r.secondLife.returns[0].note, ret.note);
    assert.equal(r.secondLife.returns[0].noteSource, 'template');
    assert.equal(r.secondLife.returns[0].voicePending, false);
  }

  // 成功路径
  const note = '它在巷口吃了碗面，汤没喝完，也没说好不好吃。';
  assert.ok(Array.from(note).length <= SL_RULES.maxVoiceNoteChars);
  const ok = applyLifeVoice(s, { id: ret.id, note });
  assert.equal(ok.ok, true);
  assert.equal(ok.changed, true);
  assert.equal(ok.secondLife.returns[0].note, note);
  assert.equal(ok.secondLife.returns[0].noteSource, 'model');
  assert.equal(ok.secondLife.returns[0].voicePending, false);
  assert.equal(ok.secondLife.returns[0].seen, false, '写便条不算看过');
  // 其余字段不变
  assert.deepEqual(ok.secondLife.keepsakes, s.secondLife.keepsakes);
  assert.deepEqual(ok.secondLife.visited, s.secondLife.visited);

  // 第二次调用：already-tried，不改 note
  const again = applyLifeVoice({ secondLife: ok.secondLife, inventory: s.inventory }, { id: ret.id, note: '另一句。' });
  assert.equal(again.ok, false);
  assert.equal(again.reason, 'already-tried');
  assert.equal(again.changed, false);
  assert.equal(again.secondLife.returns[0].note, note);
  assert.equal(again.secondLife.returns[0].noteSource, 'model');

  // 视图反映 model 便条 + voicePending:false；仍是合法 Return
  const v = secondLifeView({ secondLife: ok.secondLife, inventory: s.inventory }, base.returnAt + 10);
  assertViewShape(v);
  assert.equal(v.latestReturn.note, note);
  assert.equal(v.latestReturn.noteSource, 'model');
  assert.equal(v.latestReturn.voicePending, false);

  // 空白会被折叠成单行再写入（仍是 80 字以内）
  const note2 = '  它在 巷口\n 停了停。  ';
  const ok2 = applyLifeVoice(s, { id: ret.id, note: note2 });
  assert.equal(ok2.ok, true);
  assert.equal(ok2.secondLife.returns[0].note, '它在 巷口 停了停。');
  assert.equal(ok2.secondLife.returns[0].noteSource, 'model');
});

/* ── 9. 坏档 / 坏值清洗 ───────────────────────────────────────────────────── */

test('坏档清洗：任何形状不抛错、不污染原型；坏值退化成安全默认', () => {
  // 整段乱来也不抛错
  const garbage = [
    undefined, null, 0, 1, -1, 'x', true, [], [1, 2, 3], () => {},
    { status: 'away', trip: 'bad' },
    { status: 'away', trip: { cityId: 'not-a-city', startedAt: 1, dueAt: 2 } },
    { status: 'away', trip: { cityId: 'chengdu', startedAt: 'x', dueAt: 'y', stage: 99, takenFood: ['nope', 2], postcard: { cityId: 'bad' } } },
    { basket: 'bad', notice: 'bad', returns: 'bad', keepsakes: [], visited: [], friends: [], habits: {}, promises: {}, stats: 'bad' },
    { status: 'home', nextEligibleAt: 'later', lastReturnAt: -5, firstReturnAt: NaN },
    { basket: [{ key: 'food:snack.corn', at: -9 }, { key: 'food:nope' }, { key: 'food:snack.corn' }, { key: 'food:snack.chips' }, { key: 'food:drink.tea' }, { key: 'keepsake:ticket' }] },
  ];
  for (const g of garbage) {
    const n = normalizeSecondLife(deepFreeze(g === undefined ? undefined : cloneable(g)));
    assert.equal(n.version, 3);
    assert.ok(n.status === 'home' || n.status === 'away');
    assert.ok(Array.isArray(n.returns) && Array.isArray(n.basket) && Array.isArray(n.postcards));
    // 清洗后的状态本身也必须稳定：normalize 两遍一样
    assert.deepEqual(normalizeSecondLife(n), n);
    // 视图/时钟对坏档都不抛错
    assertViewShape(secondLifeView({ secondLife: g, inventory: g && g.inventory }, T0));
    const r = tickSecondLife({ secondLife: g, inventory: { 'snack.corn': 1 } }, { now: T0, seed: 'bad' });
    assert.equal(typeof r.ok, 'boolean');
    assert.equal(r.secondLife.version, 3);
  }

  function cloneable(v) {
    try {
      return clone(v);
    } catch {
      return v;
    }
  }

  // __proto__ 污染尝试：不能通过任何表查/赋值污染原型
  const evil = JSON.parse('{"__proto__":{"polluted":true},"keepsakes":{"__proto__":{"x":1},"ticket":{"placed":true,"firstAt":5}},"visited":{"__proto__":{"visits":9},"chengdu":{"visits":2,"lastAt":7}},"friends":{"__proto__":{},"grandma":{"times":2,"metAt":3,"placeName":"成都"}},"basket":[{"key":"food:__proto__"},{"key":"keepsake:__proto__"},{"key":"food:snack.corn","at":4}],"returns":[{"id":"__proto__","cityId":"chengdu","at":1}],"promises":[{"id":"__proto__","text":"下次还来"}]}');
  const n = normalizeSecondLife(evil);
  assert.equal(({}).polluted, undefined, '原型不能被污染');
  assert.equal(Object.getPrototypeOf(n.keepsakes), Object.prototype);
  assert.deepEqual(Object.keys(n.keepsakes), ['ticket']);
  assert.equal(n.keepsakes.ticket.id, 'ticket');
  assert.equal(n.keepsakes.ticket.placed, true);
  assert.deepEqual(Object.keys(n.visited), ['chengdu']);
  assert.equal(n.visited.chengdu.visits, 2);
  assert.deepEqual(Object.keys(n.friends), ['grandma']);
  assert.equal(n.friends.grandma.times, 2);
  assert.deepEqual(n.basket, [{ key: 'food:snack.corn', at: 4 }]);
  assert.ok(n.promises.some((p) => p.text === '下次还来'));
  // 视图同样安全
  const v = secondLifeView({ secondLife: evil, inventory: { 'snack.corn': 1 } }, T0);
  assertViewShape(v);
  assert.deepEqual(v.basket.map((b) => b.key), ['food:snack.corn']);
  assert.equal(v.keepsakes.length, 1);
  assert.equal(v.visited.length, 1);
  assert.equal(v.friends.length, 1);
  assert.equal(({}).polluted, undefined);

  // 篮子：最多 2 件、去重、未知旧物/坏 key 丢弃、负 at → 0
  const b = normalizeSecondLife({ basket: [{ key: 'food:snack.corn', at: -9 }, { key: 'food:nope' }, { key: 'food:snack.corn' }, { key: 'food:snack.chips' }, { key: 'food:drink.tea' }, { key: 'keepsake:ticket' }] });
  assert.deepEqual(b.basket, [{ key: 'food:snack.corn', at: 0 }, { key: 'food:snack.chips', at: 0 }]);

  // away 但城不认识 → home；away + 合法城 + 坏时间戳 → 仍能归来
  assert.equal(normalizeSecondLife({ status: 'away', trip: { cityId: 'not-a-city', startedAt: T0, dueAt: T0 + HOUR } }).status, 'home');
  const weirdAway = normalizeSecondLife({ status: 'away', trip: { cityId: 'chengdu', startedAt: 'x', dueAt: 'y', stage: 99, takenFood: ['nope', 2], postcard: { cityId: 'bad' } } });
  assert.equal(weirdAway.status, 'away');
  assert.equal(weirdAway.trip.cityId, 'chengdu');
  assert.equal(weirdAway.trip.stage, 3, 'stage 夹到 1..3');
  assert.deepEqual(weirdAway.trip.takenFood, []);
  assert.equal(weirdAway.trip.postcard, null);
  // dueAt 被夹进 (0, 84h]；旧档（缺 rhythmVersion）<24h 的旧行程迁移到 startedAt+24h，到点必归
  const dur = weirdAway.trip.dueAt - weirdAway.trip.startedAt;
  assert.ok(dur >= 1 && dur <= SL_TIMING.maxTripMs, '旧 trip 先按 maxTripMs=84h 夹');
  const weirdFirst = tickSecondLife({ secondLife: weirdAway, inventory: {} }, { now: weirdAway.trip.dueAt, seed: 'weird' });
  assert.ok(weirdFirst.events.includes('rhythm-migrated'), '旧档首次 tick 迁移');
  assert.equal(weirdFirst.secondLife.status, 'away', '已出门 <24h → 延到 startedAt+24h（旧 dueAt 20m 时不归）');
  assert.equal(weirdFirst.secondLife.trip.dueAt, weirdFirst.secondLife.trip.startedAt + 24 * HOUR, 'V6：<24h 的旧行程 dueAt=startedAt+24h');
  const homeAgain = tickSecondLife({ secondLife: weirdFirst.secondLife, inventory: {} }, { now: weirdFirst.secondLife.trip.dueAt, seed: 'weird-2' });
  assert.equal(homeAgain.secondLife.status, 'home', '坏时间戳/旧行程也一定会回来');
  assert.equal(homeAgain.secondLife.returns.length, 1);

  // away 的 dueAt 被写到 30 天后：V6 夹回 84h；旧档 elapsed=84h ≥24h → 本拍归来（不等到 30 天后）
  const farAway = normalizeSecondLife({ status: 'away', trip: { cityId: 'chengdu', startedAt: T0, dueAt: T0 + 30 * DAY, stage: 2, seed: 'far' } });
  assert.equal(farAway.status, 'away');
  assert.equal(farAway.trip.dueAt, T0 + 84 * HOUR, '最长不超过 84 小时（maxTripMs）');
  assert.equal(farAway.rhythmVersion, 0, '旧档缺 rhythmVersion');
  const vFar = secondLifeView({ secondLife: farAway, inventory: {} }, T0 + 84 * HOUR - 1);
  assertViewShape(vFar);
  assert.equal(vFar.day, 4, '84h 在途 → 第 4 天（day 封顶 4）');
  const farHome = tickSecondLife({ secondLife: farAway, inventory: {} }, { now: T0 + 84 * HOUR, seed: 'far-home' });
  assert.ok(farHome.events.includes('rhythm-migrated'));
  assert.ok(farHome.events.includes('returned'), '坏档也不能永远不回来');
  assert.equal(farHome.secondLife.status, 'home');
  assert.ok(farHome.secondLife.nextEligibleAt - (T0 + 84 * HOUR) >= 24 * HOUR, '归来休息 24–84h');

  // 出发时刻跑到未来（时钟回拨/坏档）：迁移先补 24h 最短，再整趟平移回 now，仍会在剩余时长后回来
  const futureAway = normalizeSecondLife({ status: 'away', trip: { cityId: 'chengdu', startedAt: T0 + 10 * DAY, dueAt: T0 + 11 * DAY, stage: 1, seed: 'future' } });
  const shifted = tickSecondLife({ secondLife: futureAway, inventory: {} }, { now: T0, seed: 'shift' });
  assert.ok(shifted.events.includes('rhythm-migrated'));
  assert.ok(shifted.events.includes('trip-shifted'));
  assert.equal(shifted.secondLife.status, 'away');
  assert.equal(shifted.secondLife.trip.startedAt, T0);
  assert.equal(shifted.secondLife.trip.dueAt, T0 + 24 * HOUR, '未来 startedAt 的旧行程：迁移补 24h 最短后平移');
  const vShift = secondLifeView(shifted, T0 + 1);
  assertViewShape(vShift);
  assert.equal(vShift.day, 1);
  const shiftHome = tickSecondLife({ secondLife: shifted.secondLife, inventory: {} }, { now: T0 + 24 * HOUR, seed: 'shift-home' });
  assert.ok(shiftHome.events.includes('returned'), '未来时间戳也不会让它永远不回来');

  // 坏 now：不抛错、不改、不出发
  for (const badNow of [undefined, null, NaN, -1, 0, 'soon', Infinity]) {
    const r = tickSecondLife({ secondLife: emptySecondLife(), inventory: {} }, { now: badNow, seed: 'bad-now' });
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'bad-now');
    assert.equal(r.changed, false);
    assert.equal(r.secondLife.status, 'home');
    assert.equal(r.inventory, undefined);
  }
  // null / 非对象 state 也不抛错
  for (const badState of [null, undefined, 42, 'x', []]) {
    assertViewShape(secondLifeView(badState, T0));
    const r = tickSecondLife(badState, { now: T0, seed: 'bad-state' });
    assert.equal(r.ok, true);
    assert.equal(r.secondLife.version, 3);
  }
});

test('坏档清洗：returns / keepsakes / friends / visited / habits / promises 的细粒度兜底', () => {
  const raw = {
    status: 'home',
    nextEligibleAt: 0,
    returns: [
      { id: 'r1', at: T0 + 100, cityId: 'chengdu', stage: 9, seen: 'yes', title: '', lines: [], note: '', noteSource: 'model', photo: { src: 'https://evil.example/x.jpg', filter: 'evil', tilt: 99, caption: '' }, friend: { id: 'nobody' }, guest: { id: 'nobody2' }, keepsake: { id: 'nope' }, change: { id: '' }, promise: '下次还来' },
      { id: 'r2', at: T0 + 200, cityId: 'chengdu', stage: 2, seen: true, title: '第二次', lines: ['a'], note: 'n', noteSource: 'template', friend: { id: 'grandma', metBefore: true }, keepsake: { id: 'ticket', isNew: false }, promise: { id: 'p1', text: '再来' }, voicePending: false },
      { id: 'r3', at: T0 + 300, cityId: 'not-a-city', seen: false },
      'garbage', null,
      { id: 'r2', at: T0 + 400, cityId: 'chengdu' }, // 重复 id → 丢弃
    ],
    keepsakes: {
      ticket: { placed: true, firstAt: 10, usedCount: -3, fromCity: '成都' },
      nope: { placed: true, firstAt: 1 },
      key: { placed: 1, firstAt: 'x', usedCount: 'many' },
    },
    friends: {
      grandma: { times: 3, metAt: 5, lastMetAt: 9, placeName: '成都', cityId: 'chengdu' },
      stranger: { times: 9 },
      tea_owner: { times: 0, metAt: -1 },
    },
    visited: {
      chengdu: { visits: 99, lastAt: T0 },
      kyoto: { visits: 0, lastAt: 'x' },
      nowhere: { visits: 5, lastAt: T0 },
    },
    habits: [
      { id: 'habit-x', text: '会自己叠东西' },
      { id: 'habit-x', text: '重复的' },
      { id: '', text: 'no id' },
      { id: 'habit-y', text: '' },
    ],
    promises: [
      { id: 'p1', text: '再来', cityId: 'kyoto', at: T0 },
      { id: 'p1', text: '重复 id' },
      { id: '', text: '会补 id', at: T0 + 1 },
      { id: 'p2', text: '   ', at: T0 },
      { id: 'p3', text: '未知城', cityId: 'nowhere', at: -5 },
    ],
  };
  const n = normalizeSecondLife(raw);

  // returns：按 at 倒序、去重、未知城丢弃、坏字段安全补全
  assert.deepEqual(n.returns.map((r) => r.id), ['r2', 'r1']);
  const r1 = n.returns.find((r) => r.id === 'r1');
  assert.equal(r1.seen, false, 'seen 非 true 一律 false');
  assert.equal(r1.stage, 3, 'stage 夹到 1..3');
  assert.ok(r1.lines.length >= 2 && r1.lines.length <= 3, '空 lines 用城市事实补齐');
  assert.equal(r1.noteSource, 'template', '模板都空时 noteSource 回 template');
  assert.ok(r1.note.length > 0);
  assert.equal(r1.photo.src, '/sharkpig-games/travel/photo/chengdu.jpg', '不信任 raw 的 photo.src');
  assert.equal(r1.photo.filter, 'none', '非法 filter 回 none');
  assert.ok(Math.abs(r1.photo.tilt) <= 7, 'tilt 夹到轻微歪斜');
  assert.equal(r1.friend, null, '未知朋友丢弃');
  assert.equal(r1.guest, null, '未知客人丢弃');
  assert.equal(r1.keepsake, null, '未知物件丢弃');
  assert.equal(r1.change, null, '无 id 的变化丢弃');
  assert.ok(r1.promise && r1.promise.text === '下次还来' && r1.promise.id);
  assert.equal(r1.voicePending, true, '模板且未标记 false → voicePending:true');

  const r2 = n.returns.find((r) => r.id === 'r2');
  assert.equal(r2.seen, true);
  assert.equal(r2.stage, 2);
  assert.equal(r2.friend.id, 'grandma');
  assert.equal(r2.friend.metBefore, true);
  assert.equal(r2.keepsake.id, 'ticket');
  assert.equal(r2.keepsake.fromCity, '成都');
  assert.equal(r2.promise.id, 'p1');
  assert.equal(r2.voicePending, false, 'voicePending:false 保留');

  // keepsakes：未知 id 丢弃；负 usedCount → 0；坏 firstAt → 0；placed:1 不算 true
  assert.deepEqual(Object.keys(n.keepsakes).sort(), ['key', 'ticket']);
  assert.equal(n.keepsakes.ticket.usedCount, 0);
  assert.equal(n.keepsakes.ticket.placed, true);
  assert.equal(n.keepsakes.ticket.fromCity, '成都');
  assert.equal(n.keepsakes.key.placed, false, 'placed 只认 true');
  assert.equal(n.keepsakes.key.firstAt, 0);

  // friends / visited：未知 id 丢弃；次数至少 1
  assert.deepEqual(Object.keys(n.friends).sort(), ['grandma', 'tea_owner']);
  assert.equal(n.friends.grandma.times, 3);
  assert.equal(n.friends.grandma.metAt, 5);
  assert.equal(n.friends.grandma.placeName, '成都');
  assert.equal(n.friends.tea_owner.times, 1);
  assert.equal(n.friends.tea_owner.metAt, 0);
  assert.deepEqual(Object.keys(n.visited).sort(), ['chengdu', 'kyoto']);
  assert.equal(n.visited.chengdu.visits, 99);
  assert.equal(n.visited.kyoto.visits, 1);
  assert.equal(n.visited.kyoto.lastAt, 0);

  // habits：按 id 去重；文本空且不在内容表里的丢弃
  assert.deepEqual(n.habits, [{ id: 'habit-x', text: '会自己叠东西' }]);

  // promises：按 id 去重；空文本丢弃；未知城不保留；首个合法 p1 保留 kyoto；空 id 补确定性 id；负 at → 0
  assert.ok(n.promises.some((p) => p.id === 'p1' && p.cityId === 'kyoto' && p.at === T0));
  assert.equal(n.promises.filter((p) => p.id === 'p1').length, 1);
  assert.equal(n.promises.filter((p) => p.text === '会补 id').length, 1);
  const noId = n.promises.find((p) => p.text === '会补 id');
  assert.ok(noId.id && noId.id !== 'p1');
  const p3 = n.promises.find((p) => p.text === '未知城');
  assert.ok(p3 && p3.cityId === undefined && p3.at === 0);

  // 视图照常可投影
  const v = secondLifeView({ secondLife: raw, inventory: {} }, T0 + 500);
  assertViewShape(v);
  assert.equal(v.returns.length, 2);
  assert.equal(v.returns[0].id, 'r2');
  assert.equal(v.unseenReturns, 1);
  assert.equal(v.habits.length, 1);
  assert.equal(v.friends.length, 2);
  assert.equal(v.visited.length, 2);
  assert.equal(v.shelf.length, 1);
  assert.equal(v.keepsakes.length, 2);
  assert.ok(v.meta.trips >= 1, '有归来 → trips 至少 1');
});

/* ── 10. 视图严格性：多种状态下都不泄露归期/剩余时间/失败/属性/目的地 ────── */

test('视图严格不泄露：顶层/Return/awayInfo 字段白名单 + 禁用字段名整棵树为零', () => {
  // fresh / home + basket / away（无明信片）/ away（有明信片）/ 归来后 / 多趟后
  assertViewShape(secondLifeView({ secondLife: emptySecondLife(), inventory: { 'snack.corn': 1 } }, T0));
  assertViewShape(secondLifeView({}, T0));
  assertViewShape(secondLifeView(undefined, T0));

  let s = { secondLife: emptySecondLife(), inventory: { 'snack.corn': 2, 'drink.tea': 1 } };
  s = withBasket(s, ['food:snack.corn'], T0);
  assertViewShape(secondLifeView(s, T0 + 1));

  const dep = firstDepart(s, { at: T0, seed: 'strict-1' });
  const trip = dep.state.secondLife.trip;
  // away 无明信片
  const vAway = secondLifeView(dep.state, trip.startedAt + 1);
  assertViewShape(vAway);
  assert.equal(vAway.awayInfo.postcard, null);
  assert.equal(allKeys(vAway).has('cityId'), false, '归途未寄明信片时整棵视图不应出现当前目的地 cityId');
  assert.equal(allKeys(vAway).has('cityName'), false);
  // away 有明信片
  const mid = tickSecondLife(dep.state, { now: trip.postcardAt, seed: 'strict-mid' });
  const sMid = merge(dep.state, mid);
  const vMid = secondLifeView(sMid, trip.postcardAt + 1);
  assertViewShape(vMid);
  assert.ok(vMid.awayInfo.postcard);
  // 归来
  const back = tickSecondLife(sMid, { now: trip.dueAt, seed: 'strict-back' });
  const sBack = merge(sMid, back);
  assertViewShape(secondLifeView(sBack, trip.dueAt + 1));

  // 多趟之后（含朋友/习惯/约定/多物件/多归来）
  let cur = sBack;
  for (let i = 0; i < 6; i++) {
    const life = cur.secondLife;
    const d = tickSecondLife(cur, { now: life.nextEligibleAt, seed: 'strict-later-' + i });
    assert.ok(d.events.includes('departed'));
    cur = merge(cur, d);
    const tr = cur.secondLife.trip;
    assertViewShape(secondLifeView(cur, tr.startedAt + 1));
    const m = tickSecondLife(cur, { now: tr.postcardAt, seed: 'strict-later-mid-' + i });
    cur = merge(cur, m);
    assertViewShape(secondLifeView(cur, tr.postcardAt + 1));
    const b = tickSecondLife(cur, { now: tr.dueAt, seed: 'strict-later-back-' + i });
    assert.ok(b.events.includes('returned'));
    cur = merge(cur, b);
    assertViewShape(secondLifeView(cur, tr.dueAt + 1));
  }
  const finalView = secondLifeView(cur, cur.secondLife.lastReturnAt + 1);
  assertViewShape(finalView);
  assert.ok(finalView.returns.length >= 7);
  assert.ok(finalView.returns.length <= 20, '视图只投影最近 20 条');
  assert.ok(finalView.keepsakes.length >= 1);

  // 超过 20 条时：returns 仍是最近 20 条，unseenReturns 统计全部未看
  const manyReturns = [];
  for (let i = 0; i < 25; i++) {
    manyReturns.push({
      id: 'r-' + i,
      at: T0 + i * 1000,
      cityId: 'chengdu',
      cityName: '成都',
      stage: 1,
      seen: i < 5,
      title: 't' + i,
      lines: ['a', 'b'],
      note: 'n',
      noteSource: 'template',
      photo: { src: 'x', alt: 'a', filter: 'warm', tilt: 0, caption: 'c' },
      friend: null,
      guest: null,
      keepsake: { id: 'ticket', name: '车票', image: '/sharkpig-games/life/art/object-ticket.jpg', note: '', fromCity: '成都', isNew: true },
      change: null,
      promise: null,
      voicePending: true,
    });
  }
  const vMany = secondLifeView({ secondLife: { returns: manyReturns }, inventory: {} }, T0 + 30_000);
  assertViewShape(vMany);
  assert.equal(vMany.returns.length, 20, '只投影最近 20 条');
  assert.equal(vMany.returns[0].id, 'r-24', '按时间倒序、最新在前');
  assert.equal(vMany.returns[19].id, 'r-5');
  assert.equal(vMany.unseenReturns, 20, '25 条里 5 条已看 → 20 条未看');
  assert.equal(vMany.latestReturn.id, 'r-24');
});

/* ── 10b. 到访深度与「旧地方成为下一次的起因」 ────────────────────────────── */

function routeSeed(kind) {
  for (let i = 0; i < 600; i++) {
    const seed = 'route-' + kind + '-' + i;
    const roll = _hashUnit(seed + ':route');
    if (kind === 'promise' && roll < SL_RULES.promiseRouteChance) return seed;
    if (kind === 'explore' && roll >= SL_RULES.promiseRouteChance + SL_RULES.revisitRouteChance) return seed;
  }
  throw new Error('找不到满足路由分支的 seed: ' + kind);
}

test('到访深度：重访 stage+1（封顶 3）；约定指向的城会被优先赴约；没约定时探索新城', () => {
  // 已去过京都一次，并许下「下次来京都」的约定；还去过成都一次（保证有已访问集合）
  const makeRaw = () => normalizeSecondLife({
    ...emptySecondLife(),
    stats: { trips: 2, returns: 2, postcards: 1 },
    nextEligibleAt: T0,
    lastReturnAt: T0 - HOUR,
    firstReturnAt: T0 - 2 * HOUR,
    visited: {
      kyoto: { visits: 1, lastAt: T0 - HOUR },
      chengdu: { visits: 1, lastAt: T0 - 2 * HOUR },
    },
    promises: [{ id: 'promise-kyoto', text: '下次来京都，要在鸭川边好好等一场雨。', cityId: 'kyoto', at: T0 - HOUR }],
  });

  // 约定分支：会赴约去京都，stage 从 1 → 2
  let s = { secondLife: makeRaw(), inventory: { 'snack.corn': 2 } };
  const routeP = routeSeed('promise');
  let r = tickSecondLife(s, { now: T0, seed: routeP });
  assert.ok(r.events.includes('departed'));
  s = merge(s, r);
  assert.equal(s.secondLife.trip.cityId, 'kyoto', '有约定时优先赴约');
  assert.equal(s.secondLife.trip.stage, 2, '第二次到访 → stage 2');
  let fin = finishTrip(s, s.secondLife.trip, { seed: 'route-p-return' });
  s = fin.state;
  assert.equal(s.secondLife.returns[0].stage, 2);
  assertReturn(s.secondLife.returns[0], { cityId: 'kyoto' });
  assert.equal(s.secondLife.visited.kyoto.visits, 2);
  assert.ok(s.secondLife.promises.some((p) => p.id === 'promise-kyoto' && p.cityId === 'kyoto'), '约定仍在，可再次成为起因');
  // 视图里 visited.visits 反映到访次数
  const v2 = secondLifeView(s, s.secondLife.lastReturnAt + 1);
  assertViewShape(v2);
  assert.equal(v2.visited.find((c) => c.id === 'kyoto').visits, 2);

  // 再来一次：1 → 2 → 3
  let dep2 = departLater(s, routeP);
  s = dep2.state;
  assert.equal(s.secondLife.trip.cityId, 'kyoto');
  assert.equal(s.secondLife.trip.stage, 3, '第三次到访 → stage 3');
  fin = finishTrip(s, s.secondLife.trip, { seed: 'route-p2-return' });
  s = fin.state;
  assert.equal(s.secondLife.returns[0].stage, 3);
  assert.equal(s.secondLife.visited.kyoto.visits, 3);

  // 第四次到访：stage 封顶 3
  const dep3 = departLater(s, routeP);
  s = dep3.state;
  assert.equal(s.secondLife.trip.cityId, 'kyoto');
  assert.equal(s.secondLife.trip.stage, 3, 'stage 封顶 3');
  fin = finishTrip(s, s.secondLife.trip, { seed: 'route-p3-return' });
  s = fin.state;
  assert.equal(s.secondLife.returns[0].stage, 3);
  assert.equal(s.secondLife.visited.kyoto.visits, 4);

  // 探索分支：roll 落在探索区 → 优先没去过的城（不是 kyoto / chengdu）
  let exp = { secondLife: makeRaw(), inventory: {} };
  r = tickSecondLife(exp, { now: T0, seed: routeSeed('explore') });
  assert.ok(r.events.includes('departed'));
  const trip = r.secondLife.trip;
  assert.ok(cityById(trip.cityId));
  assert.ok(!['kyoto', 'chengdu'].includes(trip.cityId), '探索分支应挑没去过的城，实际: ' + trip.cityId);
  assert.equal(trip.stage, 1, '新城的第一次到访 → stage 1');
});

/* ── 11. 长时间线：内容库 id 全合法、30 趟全回来、节奏/记忆/视图全程成立 ──── */

test('长时间线 30 趟：全部归来、id 合法、首趟最快、每趟≤4天、自动入库、视图全程干净', () => {
  let s = { secondLife: emptySecondLife(), inventory: { 'snack.corn': 3, 'drink.tea': 2, 'snack.chips': 2 } };
  let now = T0;
  const plan = tickSecondLife(s, { now: T0, seed: 'soak-plan' });
  assert.ok(plan.events.includes('scheduled'));
  s = merge(s, plan);

  const returnIds = new Set();
  const postcardIds = new Set();
  const TARGET = 30;
  let trips = 0;
  let postcards = 0;
  let firstDuration = 0;
  let laterMin = Infinity;
  let laterMax = 0;

  for (let guard = 0; guard < 200 && trips < TARGET; guard++) {
    assertViewShape(secondLifeView(s, now));

    if (s.secondLife.status === 'home') {
      // 每隔一两趟往门口放一份库存里的食物，让「带走 / 没带走」两条路都走到
      if (s.secondLife.basket.length === 0 && trips > 0 && trips % 2 === 0) {
        const stock = Object.keys(s.inventory).filter((k) => (Number(s.inventory[k]) || 0) >= 1);
        if (stock.length) {
          const key = stock[trips % stock.length];
          const add = addBasket(s, { key: 'food:' + key, now: now + 1 });
          assert.equal(add.ok, true, 'addBasket 失败: ' + add.reason);
          s = { ...s, secondLife: add.secondLife };
        }
      }
      const life = s.secondLife;
      const when = life.nextEligibleAt;
      assert.ok(when > now, '排期应在未来 (now=' + now + ', next=' + when + ')');
      const first = life.stats.trips === 0;
      const friendsBefore = Object.fromEntries(Object.entries(life.friends).map(([id, f]) => [id, f.times || 0]));
      const ownedBefore = new Set(Object.keys(life.keepsakes));
      const habitsBefore = new Set(life.habits.map((h) => h.id));
      const promisesBefore = new Set(life.promises.map((p) => p.id));
      const visitsBefore = Object.fromEntries(Object.entries(life.visited).map(([id, v]) => [id, v.visits || 0]));
      const invBefore = { ...s.inventory };
      const basketBefore = life.basket.map((b) => b.key);

      const r = tickSecondLife(s, { now: when, seed: 'soak-depart-' + trips });
      assert.ok(r.events.includes('departed'), 'guard=' + guard + ' 应出发');
      s = merge(s, r);
      now = when;
      const trip = s.secondLife.trip;
      const city = cityById(trip.cityId);
      assert.ok(city, '目的地必须是真城');
      const dur = trip.dueAt - trip.startedAt;
      assert.equal(trip.startedAt, when);
      assert.ok(dur <= SL_TIMING.maxTripMs, '单趟 ≤ 4 天');
      if (first) {
        firstDuration = dur;
        assert.ok(dur >= SL_TIMING.firstTripMinMs && dur <= SL_TIMING.firstTripMaxMs, '首趟 20–40 分钟');
        assert.ok(SL_STARTER_CITIES.includes(trip.cityId) || city.deep, '首趟应是 starter/深度城');
      } else {
        assert.ok(dur >= 6 * HOUR, '后续至少 6 小时');
        laterMin = Math.min(laterMin, dur);
        laterMax = Math.max(laterMax, dur);
      }
      assert.equal(trip.stage, Math.min(3, (visitsBefore[trip.cityId] || 0) + 1), 'stage = 到访深度');

      // 取物：带走的食物必须都在篮子且库存真的够；扣减严格等于 takenFood
      for (const k of trip.takenFood) {
        assert.ok(CATALOG[k], 'takenFood 必须是真食物');
        assert.ok(basketBefore.includes('food:' + k), '带走的食物必须真的在门口');
        assert.ok((Number(invBefore[k]) || 0) >= 1, '带走的食物必须真的有库存');
      }
      const newInv = s.inventory || {};
      for (const k of Object.keys(invBefore)) {
        const expect = (Number(invBefore[k]) || 0) - (trip.takenFood.includes(k) ? 1 : 0);
        assert.equal(Number(newInv[k]) || 0, expect, '库存扣减只能来自真实带走的食物: ' + k);
      }
      for (const k of Object.keys(newInv)) assert.ok(k in invBefore, '不应凭空多出库存 key: ' + k);
      if (trip.takenFood.length) assert.ok(r.inventory, '带走食物 → 必须有库存补丁');
      if (!trip.takenFood.length) assert.equal(r.inventory, undefined, '没带走 → 不许有库存补丁');
      // 篮子：被带走的移除，未带走的原样留着
      const takenKeys = new Set([
        ...trip.takenFood.map((k) => 'food:' + k),
        ...(trip.takenKeepsake ? ['keepsake:' + trip.takenKeepsake] : []),
      ]);
      assert.deepEqual(s.secondLife.basket.map((b) => b.key), basketBefore.filter((k) => !takenKeys.has(k)), '没带走的留在门口');
      if (trip.takenKeepsake) assert.ok(ownedBefore.has(trip.takenKeepsake), '借走的旧物必须是已拥有的');
      assert.ok(trip.dueAt - trip.startedAt <= 4 * DAY);

      // 途中：先收明信片（每趟一张），再在 dueAt 归来
      const mid = tickSecondLife(s, { now: trip.postcardAt, seed: 'soak-mid-' + trips });
      assert.ok(mid.events.includes('postcard'), '每趟途中寄一张明信片');
      s = merge(s, mid);
      assert.equal(s.secondLife.status, 'away');
      const pc = s.secondLife.trip.postcard;
      assert.ok(pc && pc.cityId === trip.cityId);
      assert.ok(!postcardIds.has(pc.id), '明信片 id 不重复');
      postcardIds.add(pc.id);
      postcards += 1;
      assert.equal(s.secondLife.postcards.length, postcards);
      const vPc = secondLifeView(s, trip.postcardAt);
      assertViewShape(vPc);
      assert.ok(vPc.awayInfo.postcard && vPc.awayInfo.postcard.cityId === trip.cityId);
      // 同一趟再 tick 不会第二张
      const midAgain = tickSecondLife(s, { now: trip.postcardAt + 1, seed: 'soak-mid2-' + trips });
      assert.equal(midAgain.changed, false, '每趟最多一张明信片');
      assert.equal(s.secondLife.postcards.length, postcards);

      const back = tickSecondLife(s, { now: trip.dueAt, seed: 'soak-return-' + trips });
      assert.ok(back.events.includes('returned'), '到 dueAt 必归');
      assert.equal(back.inventory, undefined, '归还不改库存');
      s = merge(s, back);
      now = trip.dueAt;
      trips += 1;

      const ret = s.secondLife.returns[0];
      assertReturn(ret, { cityId: trip.cityId });
      assert.ok(isObj(ret.keepsake), '每趟归来至少带一件物件');
      assert.equal(ret.at, trip.dueAt);
      assert.equal(ret.seen, false);
      assert.equal(ret.stage, trip.stage);
      assert.equal(ret.noteSource, 'template');
      assert.equal(ret.voicePending, true);
      assert.ok(!returnIds.has(ret.id), '归来 id 不重复');
      returnIds.add(ret.id);

      // 自动入库（不看也已在）
      assert.equal(s.secondLife.returns.length, trips);
      assert.equal(s.secondLife.stats.returns, trips);
      assert.equal(s.secondLife.stats.trips, trips);
      // Travel V6：无每趟 +10；邮票只来自明信片首次收录（R1/SR2/SSR3；复本 0）。
      // 本 soak 不抽卡 → 邮票 = 起始 10 + album 里所有首次收录卡的邮票总和（album 无重复卡）。
      const albumStamps = s.secondLife.album.cards.reduce((n, c) => n + ({ R: 1, SR: 2, SSR: 3 }[c.rarity] || 0), 0);
      assert.equal(s.secondLife.gacha.stamps, 10 + albumStamps, '每趟归来只按首次收录新卡加邮票（无每趟 +10）');
      assert.ok(albumStamps > 0, '每趟归来至少收录主城市卡 → 至少 +1 邮票');
      assert.equal(s.secondLife.gacha.pulls, 0);
      assert.deepEqual(s.secondLife.gacha.cards, {}, '只归来不抽卡 → 旧邮册为空');
      assert.equal(s.secondLife.visited[trip.cityId].visits, (visitsBefore[trip.cityId] || 0) + 1);
      assert.equal(s.secondLife.visited[trip.cityId].lastAt, trip.dueAt);
      assert.equal(ret.keepsake.isNew, !ownedBefore.has(ret.keepsake.id), 'isNew = 此前没有这件');
      assert.ok(s.secondLife.keepsakes[ret.keepsake.id], '物件已入库');
      assert.equal(s.secondLife.keepsakes[ret.keepsake.id].firstAt <= trip.dueAt, true);
      if (ret.friend) {
        const had = Object.prototype.hasOwnProperty.call(friendsBefore, ret.friend.id);
        assert.equal(ret.friend.metBefore, had, 'metBefore = 此前是否认识');
        const f = s.secondLife.friends[ret.friend.id];
        assert.ok(f, '朋友已入库');
        assert.equal(f.times, (friendsBefore[ret.friend.id] || 0) + 1, '相遇次数 +1');
      }
      if (ret.guest) {
        const g = s.secondLife.friends[ret.guest.id];
        assert.ok(g, '客人也入库 friends');
        assert.equal(g.times, (friendsBefore[ret.guest.id] || 0) + 1);
      }
      // habits：只增不减；change 非空 ⇔ 这次新学会一个习惯
      for (const h of s.secondLife.habits) assert.ok(habitsBefore.has(h.id) || (ret.change && ret.change.id === h.id), '习惯只能由这次 change 新增: ' + h.id);
      if (ret.change) {
        assert.ok(!habitsBefore.has(ret.change.id), 'change 必须是新学会的');
        assert.ok(s.secondLife.habits.some((h) => h.id === ret.change.id && h.text === ret.change.text));
      } else {
        assert.deepEqual(new Set(s.secondLife.habits.map((h) => h.id)), habitsBefore, 'change 为空 → 不应新增习惯');
      }
      // promises：非空必须在状态里；没变化时集合不膨胀
      if (ret.promise) {
        assert.ok(s.secondLife.promises.some((p) => p.id === ret.promise.id && p.text === ret.promise.text), '约定已入库');
      }
      const newPromiseIds = s.secondLife.promises.filter((p) => !promisesBefore.has(p.id));
      assert.ok(newPromiseIds.length <= 1, '一次归来最多新增一个约定');
      if (!ret.promise) assert.equal(newPromiseIds.length, 0, '没有约定 → 不应新增');
      // 休息窗口
      const gap = s.secondLife.nextEligibleAt - trip.dueAt;
      assert.ok(gap >= SL_TIMING.restMinMs && gap <= SL_TIMING.restMaxMs, '归来后有 45m–3h 休息');

      // 归来后视图
      const vRet = secondLifeView(s, trip.dueAt + 1);
      assertViewShape(vRet);
      assert.equal(vRet.latestReturn.id, ret.id);
      assert.equal(vRet.gacha.stamps, 10 + albumStamps, '视图里的邮票 = 起始 10 + 首次收录新卡邮票');
      assert.equal(vRet.gacha.ownedCount, 0);
      assert.equal(vRet.returns.length, Math.min(trips, 20));
      assert.equal(vRet.unseenReturns, trips, '都没看过 → 全部未看');
      assert.equal(vRet.keepsakes.length, Object.keys(s.secondLife.keepsakes).length);
      assert.equal(vRet.visited.length, Object.keys(s.secondLife.visited).length);
      assert.equal(vRet.friends.length, Object.keys(s.secondLife.friends).length);
      assert.equal(vRet.meta.trips, trips);
      assert.equal(vRet.meta.firstTime, undefined);
      assert.ok(vRet.keepsakes.length <= Object.keys(SL_OBJECTS).length);
    } else {
      // 理论上不会在循环开头停在 away；真停住也要能继续（防死循环）
      assert.fail('循环开头不应停留在 away 状态');
    }
  }

  assert.equal(trips, TARGET, '应完成 30 趟');
  assert.equal(s.secondLife.returns.length, TARGET);
  assert.equal(s.secondLife.stats.returns, TARGET);
  assert.equal(s.secondLife.stats.trips, TARGET);
  assert.equal(s.secondLife.status, 'home');
  const finalAlbumStamps = s.secondLife.album.cards.reduce((n, c) => n + ({ R: 1, SR: 2, SSR: 3 }[c.rarity] || 0), 0);
  assert.equal(s.secondLife.gacha.stamps, 10 + finalAlbumStamps, '30 趟归来：起始 10 + 首次收录新卡邮票（无每趟 +10）');
  assert.equal(s.secondLife.gacha.stamps < 310, true, 'V6 取消了每趟 +10 → 邮票不再按 10×趟数增长');
  assert.equal(postcards, TARGET, '每趟至多一张，且这里每趟都寄到一张');
  assert.equal(new Set(postcardIds).size, TARGET);
  assert.ok(firstDuration > 0, '首趟有时长');
  assert.ok(laterMin >= 6 * HOUR, '后续最短 ≥ 6h');
  assert.ok(firstDuration < laterMin, '首趟应明显快于后续（节奏变慢）');
  assert.ok(laterMax <= SL_TIMING.maxTripMs, '后续最长 ≤ 4 天');
  assert.ok(Object.keys(s.secondLife.visited).length >= 1);
  assert.ok(Object.keys(s.secondLife.visited).length <= 100);
  // 视图最后仍然干净：最近 20 条、unseen 全部
  const vFinal = secondLifeView(s, now);
  assertViewShape(vFinal);
  assert.equal(vFinal.returns.length, 20);
  assert.equal(vFinal.unseenReturns, TARGET);
  assert.equal(vFinal.meta.trips, TARGET);
});
