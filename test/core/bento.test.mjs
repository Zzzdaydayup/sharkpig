/**
 * test/core/bento.test.mjs —— Travel V5.2 寄便当（纯函数 + host 归来结算）
 *
 * 覆盖：
 *   · 常量：BENTO_MAX_ITEMS=3、BENTO_RETURN_FLOOR=50；
 *   · bentoGain：1..3 件 feedGain 全额相加（water→drink）、同 key 可多件；
 *   · validateBento / makeBento：bad-bento / out-of-stock、按库存计数扣料、不重复限制、不改入参；
 *   · settleBentoReturn：无便当保底 50；有便当先保底 50 再加全额（封顶 100）；
 *     applied={food,drink,floorFood,floorDrink}、回执字段（foodNames/city/tripId/state）、清 bento；
 *     陈旧便当（tripId 不匹配）视为无便当；缺字段/坏值安全；
 *   · lib/second-life-host.js：away→home 那一拍结算、与 secondLife 写回共用 **一次** persist、
 *     不重复结算；只有 secondLife 既有归来 +10 邮票，便当本身不发邮票/饭票/食材/任务/feedCounts。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BENTO_MAX_ITEMS, BENTO_RETURN_FLOOR, bentoGain, validateBento, makeBento, settleBentoReturn, feedGain,
} from '../../core/canteen.js';
import { CATALOG } from '../../core/economy.js';
import { emptySecondLife, normalizeSecondLife } from '../../core/second-life.js';
import { emptyGacha } from '../../core/second-life-gacha.js';
import { tickSecondLifeHost } from '../../lib/second-life-host.js';

const T0 = 1_700_000_000_000;
const MIN = 60 * 1000;
const HOUR = 60 * MIN;

const clone = (v) => JSON.parse(JSON.stringify(v));

/* ── 1. 常量 & bentoGain ──────────────────────────────────────────────────── */

test('常量与 bentoGain：1..3 件 feedGain 全额相加（water→drink）、同 key 多件、未知忽略、兼容单个 key/item', () => {
  assert.equal(BENTO_MAX_ITEMS, 3);
  assert.equal(BENTO_RETURN_FLOOR, 50);

  // 单件：来自 feedGain 的全额（零食 food + 少量水；饮料少量 food + 大量水）
  assert.deepEqual(bentoGain(['snack.corn']), { food: 30, drink: 3 });
  assert.deepEqual(bentoGain(['drink.tea']), { food: 2, drink: 38 });
  assert.deepEqual(bentoGain(['snack.jianbing']), { food: 38, drink: 3 });
  assert.deepEqual(bentoGain(['drink.chagee']), { food: 2, drink: 38 });

  // 3 件：同 key 可多件，按 feedGain 逐项全额相加（water 记到 drink）
  const keys = ['snack.corn', 'drink.tea', 'snack.corn'];
  assert.deepEqual(bentoGain(keys), { food: 62, drink: 44 }, '30+2+30 / 3+38+3');
  // 与手工逐项 feedGain 求和一致（所有 CATALOG key 都对一遍）
  for (const k of Object.keys(CATALOG)) {
    const g = feedGain(CATALOG[k]);
    assert.deepEqual(bentoGain([k]), { food: g.food, drink: g.water }, 'feedGain 全额: ' + k);
  }
  assert.deepEqual(bentoGain(['snack.rice', 'snack.rice', 'snack.rice']), { food: 144, drink: 9 }, '三份同种：全额相加、未封顶');
  // 兼容：单 key 字符串 / item 对象 / 空 / 未知 / 坏值
  assert.deepEqual(bentoGain('snack.corn'), { food: 30, drink: 3 });
  assert.deepEqual(bentoGain(CATALOG['snack.corn']), { food: 30, drink: 3 });
  assert.deepEqual(bentoGain([]), { food: 0, drink: 0 });
  assert.deepEqual(bentoGain(['nope', null, 42, {}]), { food: 0, drink: 0 });
  assert.deepEqual(bentoGain(null), { food: 0, drink: 0 });
  assert.equal(JSON.stringify(bentoGain(['snack.corn', 'drink.tea'])), JSON.stringify({ food: 32, drink: 41 }));
});

/* ── 2. validateBento / makeBento ─────────────────────────────────────────── */

test('validateBento：keys 必须数组 1..3、全部 CATALOG key；同 key 按次数核库存；bad-bento/out-of-stock', () => {
  const inv = { 'snack.corn': 2, 'drink.tea': 1, 'snack.noodle': 0 };
  // 合法 1..3 件
  let v = validateBento(['snack.corn'], inv);
  assert.equal(v.ok, true);
  assert.deepEqual(v.keys, ['snack.corn']);
  assert.deepEqual(v.counts, { 'snack.corn': 1 });
  assert.deepEqual(v.gains, { food: 30, drink: 3 });
  v = validateBento(['snack.corn', 'drink.tea', 'snack.corn'], inv);
  assert.equal(v.ok, true, '同 key 可多件（库存 2 足够）');
  assert.deepEqual(v.counts, { 'snack.corn': 2, 'drink.tea': 1 });
  assert.deepEqual(v.gains, { food: 62, drink: 44 });
  // 格式错 → bad-bento
  for (const bad of [undefined, null, 'snack.corn', {}, 42, [], ['snack.corn', 'snack.corn', 'snack.corn', 'snack.corn'], ['nope'], ['snack.corn', null], ['snack.corn', 42], [''], ['__proto__']]) {
    const r = validateBento(bad, inv);
    assert.equal(r.ok, false, '应拒绝: ' + JSON.stringify(bad));
    assert.equal(r.reason, 'bad-bento', '格式错/未知 key → bad-bento: ' + JSON.stringify(bad));
  }
  // 库存不足 → out-of-stock（按同 key 出现次数核）
  assert.equal(validateBento(['snack.corn', 'snack.corn', 'snack.corn'], inv).reason, 'out-of-stock', '需要 3 有 2');
  assert.equal(validateBento(['drink.tea', 'drink.tea'], inv).reason, 'out-of-stock');
  assert.equal(validateBento(['snack.noodle'], inv).reason, 'out-of-stock', '库存 0');
  assert.equal(validateBento(['snack.corn'], {}).reason, 'out-of-stock', '缺库存对象');
  // 恰好够 → ok
  assert.equal(validateBento(['snack.corn', 'snack.corn', 'drink.tea'], inv).ok, true);
  // 格式错优先于库存：未知 key 即使库存为空也是 bad-bento
  assert.equal(validateBento(['nope'], {}).reason, 'bad-bento');
  // 不修改入参
  const invCopy = clone(inv);
  validateBento(['snack.corn', 'snack.corn'], inv);
  assert.deepEqual(inv, invCopy);
});

test('makeBento：扣库存（同 key 多件、扣到 0 删 key）、生成 canteen.bento 形状、不改入参、失败不扣', () => {
  const inv = { 'snack.corn': 3, 'drink.tea': 2, 'snack.noodle': 1 };
  const invBefore = clone(inv);
  const keys = ['snack.corn', 'drink.tea', 'snack.corn'];
  const r = makeBento({ keys, inventory: inv, tripId: 1790000000123, sentAt: 1790000000456 });
  assert.equal(r.ok, true);
  assert.deepEqual(r.inventory, { 'snack.corn': 1, 'drink.tea': 1, 'snack.noodle': 1 }, 'corn 3-2=1、tea 2-1=1，其余保留');
  assert.deepEqual(r.bento, {
    tripId: '1790000000123', // 字符串
    keys: ['snack.corn', 'drink.tea', 'snack.corn'],
    sentAt: 1790000000456,
    gains: { food: 62, drink: 44 },
  });
  assert.deepEqual(r.gains, { food: 62, drink: 44 });
  assert.deepEqual(inv, invBefore, '不改入参 inventory');
  assert.deepEqual(keys, ['snack.corn', 'drink.tea', 'snack.corn'], '不改入参 keys');
  assert.notEqual(r.inventory, inv);
  // 扣到 0 的 key 删除；其它库存保留
  let r2 = makeBento({ keys: ['snack.corn', 'snack.corn', 'snack.corn'], inventory: inv, tripId: 't', sentAt: 5 });
  assert.equal(r2.ok, true);
  assert.deepEqual(r2.inventory, { 'drink.tea': 2, 'snack.noodle': 1 }, 'corn 扣到 0 → 删 key');
  assert.equal(Object.prototype.hasOwnProperty.call(r2.inventory, 'snack.corn'), false);
  // 只带 1 件
  r2 = makeBento({ keys: ['drink.tea'], inventory: inv, tripId: 't', sentAt: 0 });
  assert.deepEqual(r2.bento.gains, { food: 2, drink: 38 });
  assert.deepEqual(r2.inventory, { 'snack.corn': 3, 'drink.tea': 1, 'snack.noodle': 1 });
  assert.equal(r2.bento.sentAt, 0);
  // 失败：不扣库存、不返回 bento/inventory
  for (const [badKeys, want] of [
    [[], 'bad-bento'], [['nope'], 'bad-bento'], [['snack.corn', 'snack.corn', 'snack.corn', 'snack.corn'], 'bad-bento'],
    [['snack.corn', 'snack.corn', 'snack.corn', 'snack.corn'], 'bad-bento'],
    [['drink.tea', 'drink.tea', 'drink.tea'], 'out-of-stock'],
    [['snack.corn', 'snack.corn', 'snack.corn', 'snack.corn'], 'bad-bento'],
  ]) {
    const rr = makeBento({ keys: badKeys, inventory: inv, tripId: 't', sentAt: 1 });
    assert.equal(rr.ok, false);
    assert.equal(rr.reason, want);
    assert.equal(rr.bento, undefined);
    assert.equal(rr.inventory, undefined);
    assert.deepEqual(inv, invBefore, '失败不扣库存: ' + JSON.stringify(badKeys));
  }
  assert.equal(makeBento({ keys: ['snack.corn', 'snack.corn', 'snack.corn'], inventory: { 'snack.corn': 2 }, tripId: 't' }).reason, 'out-of-stock');
  // 缺 inventory → out-of-stock；坏 sentAt → 0（仍可寄）
  assert.equal(makeBento({ keys: ['snack.corn'], tripId: 't' }).reason, 'out-of-stock');
  assert.equal(makeBento({ keys: ['snack.corn'], inventory: { 'snack.corn': 1 }, tripId: 't', sentAt: 'bad' }).bento.sentAt, 0);
});

/* ── 3. settleBentoReturn ─────────────────────────────────────────────────── */

function canteenOf(over = {}) {
  return {
    satiety: 20,
    thirst: 10,
    lastDecayAt: 111,
    tokens: 7,
    issued: { day: '2026-12-14', slots: ['lunch'] },
    mood: { code: 'ok', sinceAt: 5 },
    ...over,
  };
}

test('settleBentoReturn（有便当）：先保底 50 再加全额（封顶 100）、applied 四项、回执字段、清 bento、保留其它字段', () => {
  const canteen = canteenOf({ bento: { tripId: 'trip-1', keys: ['snack.corn', 'drink.tea', 'snack.corn'], sentAt: 1000, gains: { food: 62, drink: 44 } } });
  const before = clone(canteen);
  const ret = { cityId: 'chengdu', cityName: '成都', at: 5000 };
  const r = settleBentoReturn(canteen, { tripId: 'trip-1', returnInfo: ret, now: 5000 });
  assert.equal(r.hadBento, true);
  // 初始 20/10 → 保底 50/50（+30/+40）→ +62/+44 → 100/94（satiety 封顶 100）
  assert.equal(r.canteen.satiety, 100);
  assert.equal(r.canteen.thirst, 94);
  assert.equal(r.canteen.lastDecayAt, 5000);
  assert.equal(r.canteen.bento, null, '清 bento');
  assert.equal(r.canteen.tokens, 7, '饭票不动');
  assert.deepEqual(r.canteen.issued, before.issued);
  assert.deepEqual(r.canteen.mood, before.mood);
  assert.deepEqual(canteen, before, '不改入参 canteen');
  assert.notEqual(r.canteen, canteen);
  assert.deepEqual(r.applied, { food: 50, drink: 44, floorFood: 30, floorDrink: 40 }, '便当全额 62 但封顶后实际只加 50');

  const receipt = r.receipt;
  assert.equal(r.canteen.bentoReceipt, receipt);
  assert.deepEqual(receipt, {
    tripId: 'trip-1',
    keys: ['snack.corn', 'drink.tea', 'snack.corn'],
    foodNames: ['水果玉米', '东方树叶', '水果玉米'],
    sentAt: 1000,
    returnedAt: 5000,
    gains: { food: 62, drink: 44 },
    applied: { food: 50, drink: 44, floorFood: 30, floorDrink: 40 },
    cityId: 'chengdu',
    cityName: '成都',
    state: 'returned',
  });
  assert.equal(receipt.state, 'returned');
});

test('settleBentoReturn：未封顶时全额入账；保底不重复加（已高于 50 保持原值）；applied 账目守恒', () => {
  // satiety 60、thirst 40 → 保底 60/50（floorFood 0、floorDrink 10）→ +30/+28 → 90/78
  const canteen = canteenOf({
    satiety: 60, thirst: 40,
    bento: { tripId: 't2', keys: ['snack.corn', 'drink.tea'], sentAt: 100, gains: { food: 32, drink: 41 } },
  });
  const r = settleBentoReturn(canteen, { tripId: 't2', returnInfo: { cityId: 'hobart', cityName: '霍巴特' }, now: 900 });
  assert.equal(r.canteen.satiety, 92);
  assert.equal(r.canteen.thirst, 91);
  assert.deepEqual(r.applied, { food: 32, drink: 41, floorFood: 0, floorDrink: 10 });
  const a = r.applied;
  // 账目守恒：初始 + floor + applied = 最终
  assert.equal(Math.round((60 + a.floorFood + a.food) * 10) / 10, r.canteen.satiety);
  assert.equal(Math.round((40 + a.floorDrink + a.drink) * 10) / 10, r.canteen.thirst);
  assert.deepEqual(r.receipt.applied, a);
  assert.equal(r.receipt.cityId, 'hobart');
  assert.equal(r.receipt.cityName, '霍巴特');

  // 三份同种 90 食：50 + 90=140 → 100；applied food 50、floorFood 30；thirst 50+9=59
  const c3 = canteenOf({ satiety: 20, thirst: 20, bento: { tripId: 't3', keys: ['snack.corn', 'snack.corn', 'snack.corn'], sentAt: 1, gains: { food: 90, drink: 9 } } });
  const r3 = settleBentoReturn(c3, { tripId: 't3', returnInfo: { cityId: 'chengdu' }, now: 2 });
  assert.equal(r3.canteen.satiety, 100);
  assert.equal(r3.canteen.thirst, 59);
  assert.deepEqual(r3.applied, { food: 50, drink: 9, floorFood: 30, floorDrink: 30 });
  assert.equal(r3.receipt.cityName, '成都', 'return 没带 cityName 时由 cityId 取城市名');

  // 已高于 50：保底不降值、不重复加（satiety 80 保持 80；thirst 10→50）
  const high = canteenOf({ satiety: 80, thirst: 10, bento: null });
  const rh = settleBentoReturn(high, { tripId: 'x', returnInfo: { cityId: 'chengdu', cityName: '成都' }, now: 3 });
  assert.equal(rh.hadBento, false);
  assert.equal(rh.canteen.satiety, 80, '已高于保底的不降');
  assert.equal(rh.canteen.thirst, 50);
  assert.equal(rh.canteen.bentoReceipt, null);
});

test('settleBentoReturn（无便当/陈旧便当）：保底 50；清 bento、回执按「最近一次回来」为 null；不改其它字段', () => {
  const canteen = canteenOf({ satiety: 20, thirst: 10, bento: null, bentoReceipt: { tripId: 'old', state: 'returned' } });
  const before = clone(canteen);
  const r = settleBentoReturn(canteen, { tripId: 'new-trip', returnInfo: { cityId: 'chengdu', cityName: '成都' }, now: 7000 });
  assert.equal(r.hadBento, false);
  assert.equal(r.receipt, null);
  assert.equal(r.applied, null);
  assert.equal(r.canteen.satiety, 50, '无便当也保底 50');
  assert.equal(r.canteen.thirst, 50);
  assert.equal(r.canteen.lastDecayAt, 7000);
  assert.equal(r.canteen.bento, null);
  assert.equal(r.canteen.bentoReceipt, null, '最近一次回来没有便当 → 回执 null');
  assert.equal(r.canteen.tokens, 7);
  assert.deepEqual(canteen, before, '不改入参');

  // 陈旧便当（tripId 不匹配当前 trip）视为无便当：保底 50、清掉旧 bento、无回执、不按旧 gains 加
  const stale = canteenOf({ satiety: 20, thirst: 20, bento: { tripId: 'old-trip', keys: ['snack.corn'], sentAt: 5, gains: { food: 30, drink: 3 } } });
  const rs = settleBentoReturn(stale, { tripId: 'new-trip', returnInfo: { cityId: 'hobart' }, now: 8000 });
  assert.equal(rs.hadBento, false);
  assert.equal(rs.receipt, null);
  assert.equal(rs.canteen.satiety, 50, '不按陈旧便当的 gains 加');
  assert.equal(rs.canteen.thirst, 50);
  assert.equal(rs.canteen.bento, null, '陈旧 bento 被清掉');
  // 未传 tripId（或空）时：接受任意对象 bento（纯函数方便单测/调用方）
  const noTrip = canteenOf({ satiety: 20, thirst: 20, bento: { tripId: 'whatever', keys: ['snack.corn'], sentAt: 5, gains: { food: 30, drink: 3 } } });
  const rn = settleBentoReturn(noTrip, { returnInfo: { cityId: 'hobart' }, now: 9000 });
  assert.equal(rn.hadBento, true);
  assert.equal(rn.canteen.satiety, 80);
  assert.equal(rn.canteen.thirst, 53);
  assert.equal(rn.receipt.tripId, 'whatever');
});

test('settleBentoReturn：坏档/缺字段安全（satiety 缺失当 0、夹 0..100、gains 坏值按 keys 重算、trip 兜底城市、1 位小数）', () => {
  // 缺 satiety/thirst → 0 → 保底 50
  const empty = settleBentoReturn({}, { tripId: '', returnInfo: null, now: 123 });
  assert.equal(empty.hadBento, false);
  assert.equal(empty.canteen.satiety, 50);
  assert.equal(empty.canteen.thirst, 50);
  assert.equal(empty.canteen.lastDecayAt, 123);
  assert.equal(empty.canteen.bento, null);
  assert.equal(empty.canteen.bentoReceipt, null);
  assert.deepEqual(empty.canteen, { satiety: 50, thirst: 50, lastDecayAt: 123, bento: null, bentoReceipt: null });

  // 非数字/越界：satiety 'x' → 0；thirst 200 → 100
  const weird = settleBentoReturn({ satiety: 'x', thirst: 200, tokens: 2 }, { now: 5 });
  assert.equal(weird.canteen.satiety, 50);
  assert.equal(weird.canteen.thirst, 100);
  assert.equal(weird.canteen.tokens, 2);

  // gains 坏值 → 按 keys 重算；trip 兜底 cityId → 城市名；sentAt 保留数字
  const bento = { tripId: 't', keys: ['snack.corn'], sentAt: 77, gains: { food: 'bad', drink: -5 } };
  const rr = settleBentoReturn({ satiety: 40, thirst: 40, bento }, { tripId: 't', trip: { cityId: 'hobart' }, now: 500 });
  assert.equal(rr.hadBento, true);
  assert.deepEqual(rr.receipt.gains, { food: 30, drink: 3 }, '坏 gains 按 keys 重算全额');
  assert.equal(rr.canteen.satiety, 80, '40→floor50 +30');
  assert.equal(rr.canteen.thirst, 53, '40→floor50 +3');
  assert.equal(rr.receipt.cityId, 'hobart');
  assert.equal(rr.receipt.cityName, '霍巴特');
  assert.equal(rr.receipt.sentAt, 77);

  // 1 位小数：satiety 21.66 → floor 50 → floorFood 28.3；加 gains 后夹 100
  const frac = settleBentoReturn(
    { satiety: 21.66, thirst: 49.94, bento: { tripId: 'f', keys: ['snack.corn', 'drink.tea'], sentAt: 1, gains: { food: 32, drink: 41 } } },
    { tripId: 'f', returnInfo: { cityId: 'chengdu', cityName: '成都' }, now: 10 },
  );
  assert.equal(frac.applied.floorFood, 28.3, '50 - 21.66 = 28.34 → 28.3');
  assert.equal(frac.applied.floorDrink, 0.1, '50 - 49.94 = 0.06 → 0.1');
  assert.equal(frac.canteen.satiety, 82, '50 + 32');
  assert.equal(frac.canteen.thirst, 91, '50 + 41');
  assert.equal(frac.applied.food, 32);
  assert.equal(frac.applied.drink, 41);

  // bento 坏类型（字符串/数组）→ 当无便当
  for (const badBento of ['x', 42, [], true, null]) {
    const r = settleBentoReturn({ satiety: 20, thirst: 20, bento: badBento }, { tripId: 't', now: 1 });
    assert.equal(r.hadBento, false, 'bad bento → 无便当: ' + JSON.stringify(badBento));
    assert.equal(r.canteen.satiety, 50);
    assert.equal(r.canteen.bento, null);
    assert.equal(r.canteen.bentoReceipt, null);
  }
});

/* ── 4. host 归来结算：与 secondLife 同一拍、一次 persist、不发奖励 ────────── */

function awayState({ stamps = 20, canteen = {}, tripOver = {}, extra = {} } = {}) {
  const sl = normalizeSecondLife({
    ...emptySecondLife(),
    status: 'away',
    awaySince: T0,
    trip: { cityId: 'chengdu', startedAt: T0, dueAt: T0 + HOUR, stage: 1, seed: 'bento-host-trip', ...tripOver },
    stats: { trips: 1, returns: 0, postcards: 0 },
    gacha: { ...emptyGacha(), stamps, cards: { 'city:chengdu': 2 } },
    ...extra,
  });
  return {
    secondLife: sl,
    canteen: { satiety: 20, thirst: 10, lastDecayAt: T0, tokens: 7, mood: { code: 'ok', sinceAt: 1 }, ...canteen },
    inventory: { 'snack.corn': 1, 'drink.tea': 2 },
    feedCounts: { 'snack.corn': 3 },
    events: [],
    ...extra,
  };
}

test('host：away→home 有便当 → 结算（保底 50 + 全额封顶）+ 回执；只 persist 一次；不发额外奖励；再 tick 不重复', () => {
  const state = awayState({
    stamps: 20,
    canteen: {
      satiety: 20, thirst: 10, lastDecayAt: T0,
      bento: { tripId: String(T0), keys: ['snack.corn', 'drink.tea', 'snack.corn'], sentAt: T0 + 1000, gains: { food: 62, drink: 44 } },
    },
  });
  const before = clone(state);
  let persistCalls = 0;
  const persist = () => { persistCalls += 1; };
  const changed = tickSecondLifeHost(state, T0 + HOUR, { persist });
  assert.equal(changed, true);
  assert.equal(persistCalls, 1, '与 secondLife 写回共用一次 persist，不重复落盘');
  assert.equal(state.secondLife.status, 'home');
  assert.equal(state.secondLife.away, undefined);
  assert.equal(state.secondLife.returns.length, 1);
  assert.equal(state.secondLife.returns[0].cityId, 'chengdu');
  // 保底 50 + 62/44，封顶 100：100 / 94
  assert.equal(state.canteen.satiety, 100);
  assert.equal(state.canteen.thirst, 94);
  assert.equal(state.canteen.lastDecayAt, T0 + HOUR, 'lastDecayAt = 归来时刻');
  assert.equal(state.canteen.bento, null, '清 bento');
  assert.deepEqual(state.canteen.bentoReceipt, {
    tripId: String(T0),
    keys: ['snack.corn', 'drink.tea', 'snack.corn'],
    foodNames: ['水果玉米', '东方树叶', '水果玉米'],
    sentAt: T0 + 1000,
    returnedAt: T0 + HOUR,
    gains: { food: 62, drink: 44 },
    applied: { food: 50, drink: 44, floorFood: 30, floorDrink: 40 },
    cityId: 'chengdu',
    cityName: '成都',
    state: 'returned',
  }, '空饭盒回执：城市来自刚返回的 return，食物名来自 keys→CATALOG');
  // 无额外奖励：饭票/库存/feedCounts/事件 不动；邮票只有 secondLife 既有归来 +10（20 → 30）
  assert.equal(state.canteen.tokens, 7);
  assert.deepEqual(state.inventory, before.inventory, '便当在寄出时已扣；归来不碰库存');
  assert.deepEqual(state.feedCounts, before.feedCounts, '不触发喂食 quest/feedCounts');
  assert.deepEqual(state.events, before.events, '不写喂食事件/questEvent');
  assert.deepEqual(state.secondLife.gacha.cards, { 'city:chengdu': 2 }, '旧卡册不动');
  const albumStamps = state.secondLife.album.cards.reduce((n, c) => n + ({ R: 1, SR: 2, SSR: 3 }[c.rarity] || 0), 0);
  assert.ok(albumStamps > 0, '归来生成明信片首次收录 → 有邮票收入');
  assert.equal(state.secondLife.gacha.stamps, 20 + albumStamps, 'V6：无每趟 +10；只按新卡首次收录加邮票；便当不发额外邮票');
  assert.equal(state.secondLife.gacha.pulls, 0);
  assert.equal(state.secondLife.gacha.cards['city:chengdu'], 2);

  // 同一 now 再 tick：不重复结算/不加票/不重复回执
  let persist2 = 0;
  const again = tickSecondLifeHost(state, T0 + HOUR, { persist: () => { persist2 += 1; } });
  assert.equal(again, false, '已归来且未到下一趟 → 不改状态');
  assert.equal(persist2, 0);
  assert.equal(state.canteen.satiety, 100);
  assert.equal(state.canteen.bentoReceipt.returnedAt, T0 + HOUR);
  assert.equal(state.secondLife.gacha.stamps, 20 + albumStamps, '再 tick 不重复加邮票');

  // 回执是「最近一次回来」：下一次无便当归来的归来会把 bentoReceipt 清成 null
  const st2 = awayState({ canteen: { satiety: 30, thirst: 20, bentoReceipt: state.canteen.bentoReceipt }, tripOver: { startedAt: T0 + 10 * HOUR, dueAt: T0 + 12 * HOUR } });
  st2.secondLife = normalizeSecondLife({ ...st2.secondLife, awaySince: T0 + 10 * HOUR, trip: { cityId: 'hobart', startedAt: T0 + 10 * HOUR, dueAt: T0 + 12 * HOUR, stage: 1, seed: 'second-trip' } });
  tickSecondLifeHost(st2, T0 + 12 * HOUR, { persist: () => {} });
  assert.equal(st2.secondLife.status, 'home');
  assert.equal(st2.canteen.satiety, 50, '无便当保底 50');
  assert.equal(st2.canteen.thirst, 50);
  assert.equal(st2.canteen.bento, null);
  assert.equal(st2.canteen.bentoReceipt, null, '最近一次回来没有便当 → 回执 null');
});

test('host：away→home 无便当 → 保底 50（不降已高的）、无回执；旧档 canteen 无 bento 字段安全；persist 一次；不发额外奖励', () => {
  // canteen 没有任何 bento/bentoReceipt 字段（旧档）；satiety 30/thirst 80 → 50/80
  const state = awayState({ stamps: 15, canteen: { satiety: 30, thirst: 80, lastDecayAt: T0, tokens: 2 } });
  assert.equal(Object.prototype.hasOwnProperty.call(state.canteen, 'bento'), false, '旧档无 bento 字段');
  let persistCalls = 0;
  const changed = tickSecondLifeHost(state, T0 + HOUR, { persist: () => { persistCalls += 1; } });
  assert.equal(changed, true);
  assert.equal(persistCalls, 1, '一次 persist');
  assert.equal(state.secondLife.status, 'home');
  assert.equal(state.canteen.satiety, 50, '无便当也保底 50');
  assert.equal(state.canteen.thirst, 80, '已高于 50 的不降、不重复加');
  assert.equal(state.canteen.lastDecayAt, T0 + HOUR);
  assert.equal(state.canteen.bento, null);
  assert.equal(state.canteen.bentoReceipt, null);
  assert.equal(state.canteen.tokens, 2);
  const albumStamps = state.secondLife.album.cards.reduce((n, c) => n + ({ R: 1, SR: 2, SSR: 3 }[c.rarity] || 0), 0);
  assert.ok(albumStamps > 0, '归来生成明信片首次收录 → 有邮票收入');
  assert.equal(state.secondLife.gacha.stamps, 15 + albumStamps, 'V6：无每趟 +10；只按新卡首次收录加邮票；无便当不额外发');
  assert.equal(state.secondLife.returns.length, 1);

  // 未到归期：不结算、不 settle、不 persist
  const away = awayState({ canteen: { satiety: 20, thirst: 10, bento: { tripId: String(T0), keys: ['snack.corn'], sentAt: T0, gains: { food: 30, drink: 3 } } } });
  let p3 = 0;
  const notYet = tickSecondLifeHost(away, T0 + 1000, { persist: () => { p3 += 1; } });
  assert.equal(notYet, false);
  assert.equal(p3, 0);
  assert.equal(away.canteen.satiety, 20, '途中不结算');
  assert.equal(away.canteen.bento.tripId, String(T0), '途中 bento 保留');

  // 旧旅行 away（legacy）→ host 仍按原策略直接返回 false，不推进 secondLife、不结算便当
  const legacy = awayState({ canteen: { satiety: 20, thirst: 10 } });
  legacy.travel = { status: 'away' };
  legacy.secondLife.status = 'away';
  let p4 = 0;
  assert.equal(tickSecondLifeHost(legacy, T0 + HOUR, { persist: () => { p4 += 1; } }), false);
  assert.equal(p4, 0);
  assert.equal(legacy.canteen.satiety, 20, 'legacy away 不归 V5.2 host 结算（由旧 travel-host 负责）');

  // 缺 canteen 的坏档：归来仍安全（新建最小 canteen：保底 50）
  const noCanteen = awayState({ stamps: 10 });
  delete noCanteen.canteen;
  let p5 = 0;
  assert.equal(tickSecondLifeHost(noCanteen, T0 + HOUR, { persist: () => { p5 += 1; } }), true);
  assert.equal(p5, 1);
  assert.equal(noCanteen.canteen.satiety, 50);
  assert.equal(noCanteen.canteen.thirst, 50);
  assert.equal(noCanteen.canteen.bento, null);
  assert.equal(noCanteen.canteen.bentoReceipt, null);
  assert.equal(noCanteen.secondLife.status, 'home');
});
