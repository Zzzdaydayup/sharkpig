/**
 * test/core/travel-plan.test.mjs —— core/travel-plan.js 的单元测试
 *
 * 两类断言混着写：
 *   1. 表驱动（四个层级的天数/干粮/槽位）——数值就是设计规格，改数值必须在这里留痕；
 *   2. 账目/风险（planTrip、failChanceOf、rollFail、autoPickDestination）——重点在边界：
 *      带够、带超、没带、脏 city、tier 缺省、概率封顶、同 seed 可重放。
 * 不碰宿主、不读存档、不推状态机，所以这页是毫秒级的。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  TRIP_RULES, difficultyOf, tripDaysOf, tripMsOf, foodNeedOf, slotCapOf,
  failChanceOf, planTrip, rollFail, autoPickDestination,
} from '../../core/travel-plan.js';
import { CITY_LIST, cityById } from '../../core/cities.js';

const DAY = 24 * 60 * 60 * 1000;

/** 最小城市形状：真实数据还带 name/continent/cards，规则只认 id/tier/deep。 */
const mkCity = (id, tier, deep = false) => ({ id, name: id, tier, deep, continent: 'asia' });

test('TRIP_RULES：四张表都冻结，数值就是设计页那一套', () => {
  assert.equal(Object.isFrozen(TRIP_RULES), true);
  assert.equal(Object.isFrozen(TRIP_RULES.daysByTier), true);
  assert.equal(Object.isFrozen(TRIP_RULES.foodByTier), true);
  assert.equal(Object.isFrozen(TRIP_RULES.slotsByTier), true);
  assert.deepEqual({ ...TRIP_RULES.daysByTier }, { 1: 1, 2: 2, 3: 3, 4: 4 });
  assert.deepEqual({ ...TRIP_RULES.foodByTier }, { 1: 1, 2: 2, 3: 2, 4: 3 });
  assert.deepEqual({ ...TRIP_RULES.slotsByTier }, { 1: 3, 2: 4, 3: 4, 4: 5 });
  assert.equal(TRIP_RULES.deepExtraDays, 1);
  assert.equal(TRIP_RULES.deepExtraFood, 1);
  assert.equal(TRIP_RULES.restMs, DAY);
  assert.equal(TRIP_RULES.maxFailChance, 0.75);
  assert.equal(TRIP_RULES.failPerHungry, 0.15);
  assert.equal(TRIP_RULES.failPerTier, 0.05);
});

test('difficultyOf：层级原样，缺省/脏值兜底 1，越界夹到 1..4', () => {
  assert.equal(difficultyOf(mkCity('a', 1)), 1);
  assert.equal(difficultyOf(mkCity('b', 2)), 2);
  assert.equal(difficultyOf(mkCity('c', 3)), 3);
  assert.equal(difficultyOf(mkCity('d', 4)), 4);
  assert.equal(difficultyOf(mkCity('e', '3')), 3);
  assert.equal(difficultyOf(mkCity('f', 2.7)), 2);
  // 没有 tier 的城市、非对象：都当"最近的一站"，不能让表查出 undefined
  assert.equal(difficultyOf({ id: 'g' }), 1);
  assert.equal(difficultyOf({}), 1);
  assert.equal(difficultyOf(null), 1);
  assert.equal(difficultyOf(undefined), 1);
  assert.equal(difficultyOf('chengdu'), 1);
  assert.equal(difficultyOf({ id: 'h', tier: NaN }), 1);
  assert.equal(difficultyOf({ id: 'i', tier: 0 }), 1);
  assert.equal(difficultyOf({ id: 'j', tier: 9 }), 4);
});

test('标准城市：T1..T4 的天数 / 干粮 / 槽位', () => {
  for (const n of [1, 2, 3, 4]) {
    const c = mkCity('std-' + n, n);
    assert.equal(tripDaysOf(c), TRIP_RULES.daysByTier[n], `T${n} 天数`);
    assert.equal(foodNeedOf(c), TRIP_RULES.foodByTier[n], `T${n} 干粮`);
    assert.equal(slotCapOf(n), TRIP_RULES.slotsByTier[n], `T${n} 槽位`);
  }
});

test('深度城市：多一天、多一份干粮（标准城市不受影响）', () => {
  assert.equal(tripDaysOf(mkCity('deep-1', 1, true)), 2);
  assert.equal(foodNeedOf(mkCity('deep-1', 1, true)), 2);
  assert.equal(tripDaysOf(mkCity('deep-4', 4, true)), 5);
  assert.equal(foodNeedOf(mkCity('deep-4', 4, true)), 4);
  assert.equal(foodNeedOf(mkCity('deep-3', 3, true)), 3);
  // deep 只认 truthy；字符串 'false' 这种脏值不猜
  assert.equal(tripDaysOf(mkCity('weird', 1, 'false')), 2);
  assert.equal(tripDaysOf({ id: 'x', tier: 1, deep: false }), 1);
  // 真实数据：成都/京都都是 T1 深度城
  assert.equal(tripDaysOf(cityById('chengdu')), 2);
  assert.equal(foodNeedOf(cityById('chengdu')), 2);
});

test('tripMsOf 与 days * 86400000 严格一致', () => {
  for (const n of [1, 2, 3, 4]) {
    for (const deep of [false, true]) {
      const c = mkCity('m-' + n + '-' + deep, n, deep);
      assert.equal(tripMsOf(c), tripDaysOf(c) * DAY);
    }
  }
  assert.equal(tripMsOf(mkCity('one', 1)), 86_400_000);
  assert.equal(tripMsOf(mkCity('deep-one', 1, true)), 172_800_000);
});

test('slotCapOf：夹到 1..4，脏值当 T1', () => {
  assert.equal(slotCapOf(1), 3);
  assert.equal(slotCapOf(2), 4);
  assert.equal(slotCapOf(3), 4);
  assert.equal(slotCapOf(4), 5);
  assert.equal(slotCapOf(0), 3);
  assert.equal(slotCapOf(-5), 3);
  assert.equal(slotCapOf(5), 5);
  assert.equal(slotCapOf('2'), 4);
  assert.equal(slotCapOf(undefined), 3);
  assert.equal(slotCapOf(NaN), 3);
});

test('planTrip：刚好够吃，账目字段严格对齐（多一个字段都算错）', () => {
  const r = planTrip({ city: mkCity('x', 1), slots: ['bento'], tier: 1 });
  assert.deepEqual(r, {
    ok: true,
    cityId: 'x',
    tier: 1,
    difficulty: 1,
    slots: 1,
    slotCap: 3,
    overflow: 0,
    foodNeed: 1,
    foodGiven: 1,
    hungry: 0,
    days: 1,
    ms: DAY,
    failChance: 0,
  });
});

test('planTrip：不够吃 → hungry 数值与失败率一起上报', () => {
  // T3 城市要 2 份，一份没带
  const r = planTrip({ city: mkCity('c', 3), slots: [], tier: 3 });
  assert.equal(r.ok, true);
  assert.equal(r.foodNeed, 2);
  assert.equal(r.foodGiven, 0);
  assert.equal(r.hungry, 2);
  assert.equal(r.failChance, 0.4); // 0.15*2 + 0.05*(3-1)
  assert.equal(r.days, 3);
  assert.equal(r.ms, 3 * DAY);
  // 差一份够吃：hungry 只算差额
  const half = planTrip({ city: mkCity('c', 3), slots: ['a'], tier: 3 });
  assert.equal(half.hungry, 1);
  assert.equal(half.failChance, 0.25); // 0.15*1 + 0.05*(3-1)
  // 多带了也不会把 hungry 算成负数
  const full = planTrip({ city: mkCity('c', 3), slots: ['a', 'b', 'c'], tier: 3 });
  assert.equal(full.hungry, 0);
  assert.equal(full.failChance, 0);
});

test('planTrip：带超槽位 → overflow 报差额，但只按 slotCap 份算', () => {
  const r = planTrip({ city: mkCity('x', 1), slots: ['a', 'b', 'c', 'd', 'e'], tier: 1 });
  assert.equal(r.slotCap, 3);
  assert.equal(r.slots, 3);
  assert.equal(r.overflow, 2);
  assert.equal(r.foodGiven, 3);
  assert.equal(r.foodNeed, 1);
  assert.equal(r.hungry, 0);
  // 高 tier 槽位更宽：6 份在 T2 只超 2 份
  const t2 = planTrip({ city: mkCity('y', 2), slots: ['a', 'b', 'c', 'd', 'e', 'f'], tier: 2 });
  assert.equal(t2.slotCap, 4);
  assert.equal(t2.slots, 4);
  assert.equal(t2.overflow, 2);
});

test('planTrip：空槽位 / 非数组槽位都当 0 份', () => {
  for (const slots of [undefined, null, [], 'abc', {}, 5, true]) {
    const r = planTrip({ city: mkCity('x', 1), slots, tier: 1 });
    assert.equal(r.ok, true, String(slots));
    assert.equal(r.slots, 0, String(slots));
    assert.equal(r.foodGiven, 0, String(slots));
    assert.equal(r.overflow, 0, String(slots));
    assert.equal(r.hungry, 1, String(slots));
    assert.equal(r.failChance, 0.15, String(slots));
  }
});

test('planTrip：city 缺失或没有 id → bad-city', () => {
  for (const args of [undefined, {}, { city: null }, { city: {} }, { city: { name: '成都' } }, { city: { id: '' } }, { city: 'chengdu' }, { city: 42 }]) {
    assert.deepEqual(planTrip(args), { ok: false, reason: 'bad-city' }, JSON.stringify(args));
  }
});

test('planTrip：tier 缺省/越界一律夹到 1..4', () => {
  const c = mkCity('x', 1);
  assert.equal(planTrip({ city: c, slots: [] }).tier, 1);
  assert.equal(planTrip({ city: c, slots: [], tier: 0 }).tier, 1);
  assert.equal(planTrip({ city: c, slots: [], tier: NaN }).tier, 1);
  assert.equal(planTrip({ city: c, slots: [], tier: '3' }).tier, 3);
  assert.equal(planTrip({ city: c, slots: [], tier: '3' }).slotCap, 4);
  assert.equal(planTrip({ city: c, slots: [], tier: 2.9 }).tier, 2);
  assert.equal(planTrip({ city: c, slots: [], tier: 99 }).tier, 4);
  assert.equal(planTrip({ city: c, slots: [], tier: 99 }).slotCap, 5);
});

test('planTrip：纯函数——两次同参调用结果相同，且不改入参', () => {
  const cityObj = mkCity('pure', 2, true);
  const slotsArr = ['a', 'b'];
  const before = JSON.stringify(cityObj);
  const r1 = planTrip({ city: cityObj, slots: slotsArr, tier: 2 });
  const r2 = planTrip({ city: cityObj, slots: slotsArr, tier: 2 });
  assert.deepEqual(r1, r2);
  assert.notEqual(r1, r2); // 每次都是新对象，调用方可以放心改
  assert.equal(JSON.stringify(cityObj), before);
  assert.equal(slotsArr.length, 2);
});

test('failChanceOf：不饿永远 0（含负数/缺省/NaN）', () => {
  assert.equal(failChanceOf({ hungry: 0, tier: 4 }), 0);
  assert.equal(failChanceOf({ hungry: 0 }), 0);
  assert.equal(failChanceOf({ hungry: -3, tier: 4 }), 0);
  assert.equal(failChanceOf({ tier: 4 }), 0);
  assert.equal(failChanceOf({ hungry: NaN, tier: 4 }), 0);
  assert.equal(failChanceOf(), 0);
});

test('failChanceOf：越饿越高，封顶 0.75', () => {
  const c1 = failChanceOf({ hungry: 1, tier: 1 });
  const c2 = failChanceOf({ hungry: 2, tier: 1 });
  const c3 = failChanceOf({ hungry: 3, tier: 1 });
  assert.ok(c1 < c2 && c2 < c3);
  assert.equal(c1, 0.15);
  assert.equal(c3, 0.45);
  // 缺 5 份就到顶；再饿也不会超过上限
  assert.equal(failChanceOf({ hungry: 5, tier: 1 }), 0.75);
  assert.equal(failChanceOf({ hungry: 10, tier: 4 }), 0.75);
  assert.equal(failChanceOf({ hungry: 999 }), 0.75);
  assert.ok(failChanceOf({ hungry: 999 }) <= TRIP_RULES.maxFailChance);
});

test('failChanceOf：同饥饿度下 tier 越高越危险，结果收在 4 位小数', () => {
  assert.equal(failChanceOf({ hungry: 2, tier: 1 }), 0.3);
  assert.equal(failChanceOf({ hungry: 2, tier: 2 }), 0.35);
  assert.equal(failChanceOf({ hungry: 2, tier: 4 }), 0.45);
  // 0.15*3 + 0.05*2 在浮点里是 0.5499999999999999；不四舍五入会漏进存档
  assert.equal(failChanceOf({ hungry: 3, tier: 3 }), 0.55);
  const samples = [
    { hungry: 1, tier: 1 }, { hungry: 3, tier: 3 }, { hungry: 4, tier: 2 }, { hungry: 7, tier: 2 },
  ];
  for (const s of samples) {
    const v = failChanceOf(s);
    assert.equal(Number(v.toFixed(4)), v, JSON.stringify(s));
  }
});

test('rollFail：同 seed 永远同一结果；不同 seed 会开出两边', () => {
  const first = rollFail('trip:chengdu:1700000000000:wander', 0.5);
  for (let i = 0; i < 5; i++) assert.equal(rollFail('trip:chengdu:1700000000000:wander', 0.5), first);
  // 26 个 seed 里必须两边都有，否则等于"概率恒 0 / 恒 1"
  const seen = new Set();
  for (const s of 'abcdefghijklmnopqrstuvwxyz') seen.add(rollFail(s, 0.5));
  assert.deepEqual([...seen].sort(), [false, true]);
});

test('rollFail：chance 边界 0 / 负数 / 1 / >1 / NaN', () => {
  for (const seed of ['x', 'trip:1', 0, '']) {
    assert.equal(rollFail(seed, 0), false, String(seed));
    assert.equal(rollFail(seed, -1), false, String(seed));
    assert.equal(rollFail(seed, 1), true, String(seed));
    assert.equal(rollFail(seed, 2), true, String(seed));
    assert.equal(rollFail(seed, NaN), false, String(seed));
  }
});

test('rollFail：seed 非字符串按 String(seed) 处理', () => {
  assert.equal(rollFail(42, 0.5), rollFail('42', 0.5));
  assert.equal(rollFail(null, 0.5), rollFail('null', 0.5));
  assert.equal(rollFail(undefined, 0.5), rollFail('undefined', 0.5));
  assert.equal(rollFail(true, 0.5), rollFail('true', 0.5));
});

test('rollFail：3000 次采样贴合理论概率（误差 < 0.05）', () => {
  for (const p of [0.3, 0.75]) {
    let hits = 0;
    for (let i = 0; i < 3000; i++) if (rollFail('sample:' + i, p)) hits++;
    const rate = hits / 3000;
    assert.ok(Math.abs(rate - p) < 0.05, `chance=${p} 实测 ${rate}（${hits}/3000）`);
  }
});

test('autoPickDestination：只挑 tier 内、没去过的城', () => {
  const cities = [mkCity('t1', 1), mkCity('t1b', 1), mkCity('t2', 2), mkCity('t3', 3)];
  const picked = autoPickDestination({ cities, tier: 1, seen: new Set(), seed: 'pick-1' });
  assert.ok(['t1', 't1b'].includes(picked), 'T1 只能挑到 T1：' + picked);
  // 只有一个候选时，结果就是它
  assert.equal(
    autoPickDestination({ cities: [mkCity('t2', 2)], tier: 2, seen: new Set(), seed: 's' }),
    't2',
  );
  // 高 tier 可去低 tier 城
  const wide = new Set();
  for (let i = 0; i < 40; i++) wide.add(autoPickDestination({ cities, tier: 4, seen: new Set(), seed: 'w' + i }));
  assert.ok(wide.has('t1'));
  assert.equal(wide.has('nope'), false);
});

test('autoPickDestination：seen 用 Set 与对象（以及数组）等价', () => {
  const cities = [mkCity('a', 1), mkCity('b', 1), mkCity('c', 1)];
  assert.equal(autoPickDestination({ cities, tier: 1, seen: new Set(['a', 'b']), seed: 's' }), 'c');
  assert.equal(autoPickDestination({ cities, tier: 1, seen: { a: 1, b: 1 }, seed: 's' }), 'c');
  assert.equal(autoPickDestination({ cities, tier: 1, seen: ['a', 'b'], seed: 's' }), 'c');
  // 只排除一座：剩下两座都可能被挑到，但绝不会是 a
  const rest = new Set();
  for (let i = 0; i < 20; i++) rest.add(autoPickDestination({ cities, tier: 1, seen: { a: 1 }, seed: 'x' + i }));
  assert.equal(rest.has('a'), false);
  assert.ok(rest.size >= 1);
});

test('autoPickDestination：无候选 → null；cities 非数组 → null', () => {
  const cities = [mkCity('a', 1), mkCity('b', 1)];
  assert.equal(autoPickDestination({ cities, tier: 1, seen: new Set(['a', 'b']), seed: 's' }), null);
  assert.equal(autoPickDestination({ cities: [mkCity('z', 3)], tier: 1, seen: new Set(), seed: 's' }), null);
  assert.equal(autoPickDestination({ cities: [], tier: 4, seen: new Set(), seed: 's' }), null);
  for (const bad of [undefined, null, 'chengdu', {}, 7]) {
    assert.equal(autoPickDestination({ cities: bad, tier: 4, seen: new Set(), seed: 's' }), null, String(bad));
  }
  assert.equal(autoPickDestination(), null);
});

test('autoPickDestination：同 seed 稳定，不同 seed 会挑到不同城', () => {
  const cities = ['a', 'b', 'c', 'd', 'e'].map((id) => mkCity(id, 1));
  const one = autoPickDestination({ cities, tier: 1, seen: new Set(), seed: 'stable' });
  assert.equal(autoPickDestination({ cities, tier: 1, seen: new Set(), seed: 'stable' }), one);
  const picks = new Set();
  for (let i = 0; i < 30; i++) picks.add(autoPickDestination({ cities, tier: 1, seen: new Set(), seed: 's' + i }));
  assert.ok(picks.size >= 2, '30 个 seed 只挑到同一座城：' + [...picks]);
  for (const p of picks) assert.ok(['a', 'b', 'c', 'd', 'e'].includes(p));
});

test('真实 100 城数据与规则表对得上（接入前的兼容检查）', () => {
  assert.ok(CITY_LIST.length >= 100);
  for (const c of CITY_LIST) {
    const t = difficultyOf(c);
    assert.ok(t >= 1 && t <= 4, `${c.id} tier=${c.tier}`);
    assert.equal(tripDaysOf(c), TRIP_RULES.daysByTier[t] + (c.deep ? 1 : 0), c.id);
    assert.equal(foodNeedOf(c), TRIP_RULES.foodByTier[t] + (c.deep ? 1 : 0), c.id);
    const r = planTrip({ city: c, slots: [], tier: 4 });
    assert.equal(r.ok, true, c.id);
    assert.equal(r.slotCap, 5);
    assert.equal(r.hungry, r.foodNeed);
    assert.equal(r.overflow, 0);
    assert.equal(r.ms, tripDaysOf(c) * DAY);
  }
});

test('模块源码：不读时钟、不用全局随机、零 import', () => {
  const src = readFileSync(new URL('../../core/travel-plan.js', import.meta.url), 'utf8');
  const forbidden = [
    [/Math\.random/, 'Math.random'],
    [/\bDate\.now\b/, 'Date.now'],
    [/\bnew Date\b/, 'new Date'],
    [/\bprocess\.env\b/, 'process.env'],
    [/^import\s/m, 'import（本模块应零依赖，避免与 travel.js 循环依赖）'],
    [/\bsetTimeout\s*\(/, 'setTimeout'],
  ];
  for (const [re, why] of forbidden) {
    assert.equal(src.match(re), null, `travel-plan.js 出现${why}`);
  }
});
