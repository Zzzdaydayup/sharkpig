import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  packTrip, settleTrip, readCard, collectCard, emptyTravel, emptyPostcards,
  emptyDestinations, emptySouvenirs, styleFromSlots, MIN_AWAY_MS, MAX_SLOTS, normalizeTravel,
  emptyGarden, normalizeGarden, gardenRipe, fillWater, pickApples, GARDEN,
  planMsOf, restRemainMs,
} from '../../core/travel.js';
import { emptyAttrs } from '../../core/attributes.js';
import { cityById } from '../../core/cities.js';
import { foodNeedOf, TRIP_RULES } from '../../core/travel-plan.js';

function base(inventory = { 'snack.corn': 3, 'drink.tea': 2, 'snack.chips': 1 }) {
  return {
    attrs: emptyAttrs(),
    travel: emptyTravel(),
    postcards: emptyPostcards(),
    destinations: emptyDestinations(),
    souvenirs: emptySouvenirs(),
    inventory,
  };
}
const t0 = 1_700_000_000_000;
const DAY = 24 * 60 * 60 * 1000;

/**
 * 带够干粮再出发。
 *
 * 新规则按"槽位里有几份"折算干粮，带不够就会写进 `failChance`，结算时按确定性哈希掷骰。
 * 这些用例要验的是状态机/奖励，不该由一次哈希决定成败——所以先补足食堂库存，
 * 把干粮塞到 `foodNeed` 份，保证出发时 `failChance === 0`。
 * 需要测失败路径时不要靠掷骰：直接把 `travel.failChance` 钉成 1。
 */
function packEnough(s, dest, opts = {}) {
  const need = foodNeedOf(cityById(dest));
  s.inventory = { ...s.inventory };
  s.inventory['snack.corn'] = (Number(s.inventory['snack.corn']) || 0) + need;
  const slots = Array.from({ length: need }, () => 'snack.corn');
  return packTrip(s, { dest, slots, now: t0, ...opts });
}

test('装饭：扣料、风格、状态；槽位总上限是 5', () => {
  const s = base();
  const r = packTrip(s, { dest: 'chengdu', slots: ['snack.corn', 'drink.tea'], now: t0 });
  assert.equal(r.ok, true);
  assert.equal(r.travel.status, 'away');
  assert.equal(r.travel.dest, 'chengdu');
  assert.equal(r.inventory['snack.corn'], 2);
  assert.equal(r.inventory['drink.tea'], 1);
  assert.equal(r.travel.style, 'wander'); // 甜 + 苦 → 闲逛胜出
  assert.equal(styleFromSlots([]), 'fair');
  // MAX_SLOTS 是 normalizeSlots 的硬上限；实际槽位按层级收紧（T1 3 / T2 4 / T3 4 / T4 5）。
  assert.equal(MAX_SLOTS, 5);
});

test('装饭：库存不足、锁城、已出门、卡未收', () => {
  const s = base({});
  let r = packTrip(s, { dest: 'chengdu', slots: ['snack.corn'], now: t0 });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'no-stock');
  s.inventory = { 'snack.corn': 1 };
  r = packTrip(s, { dest: 'newyork', slots: [], now: t0 });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'locked');
  r = packTrip(s, { dest: 'chengdu', slots: [], now: t0 });
  assert.equal(r.ok, true);
  s.travel = r.travel;
  r = packTrip(s, { dest: 'chengdu', slots: [], now: t0 });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'already-away');
  s.travel = emptyTravel();
  s.travel = { ...emptyTravel(), status: 'home', dest: 'chengdu', cardId: 'chengdu-1' };
  r = packTrip(s, { dest: 'chengdu', slots: [], now: t0 });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'card-pending');
});

test('结算：到 planMs 才结算；到点带回卡、城市章、属性', () => {
  const s = base();
  const p = packEnough(s, 'chengdu');
  s.travel = p.travel; s.inventory = p.inventory;
  // 成都 = T1 深度城：基础 1 天 + 深度 1 天。45 分钟只剩老存档兜底，不再是规则。
  assert.equal(p.travel.planDays, 2);
  const planMs = p.travel.planMs;
  let r = settleTrip(s, { now: t0 + planMs - 1 });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'too-early');
  r = settleTrip(s, { now: t0 + planMs + 1 });
  assert.equal(r.ok, true);
  assert.equal(r.travel.status, 'home');
  assert.equal(r.travel.cardId, r.card.id);
  assert.equal(r.postcards.stamps, 1);
  assert.equal(Object.keys(r.destinations.seen).length, 1);
  assert.ok(r.attrs.insight >= 4);
  assert.equal(r.travel.readAt, 0);
  assert.equal(r.travel.collectedAt, 0);
});

test('读卡/收卡：各一次；都完成后回到 idle；知识只加一次', () => {
  const s = base();
  let p = packEnough(s, 'chengdu');
  s.travel = p.travel;
  const planMs = p.travel.planMs;
  let r = settleTrip(s, { now: t0 + planMs + 1 });
  Object.assign(s, { travel: r.travel, attrs: r.attrs, postcards: r.postcards, destinations: r.destinations, souvenirs: r.souvenirs });
  const k0 = s.attrs.knowledge;
  r = readCard(s, { now: t0 + planMs + 2 });
  assert.equal(r.ok, true);
  assert.equal(r.gained, 1);
  assert.equal(r.travel.readAt > 0, true);
  Object.assign(s, { travel: r.travel, attrs: r.attrs, postcards: r.postcards });
  const readAgain = readCard(s, { now: t0 + planMs + 3 });
  assert.equal(readAgain.ok, false);
  assert.equal(readAgain.reason, 'already-read');
  r = collectCard(s, { now: t0 + planMs + 4 });
  assert.equal(r.ok, true);
  assert.equal(r.travel.status, 'idle');
  assert.equal(r.travel.lastCard, s.travel.cardId || r.travel.lastCard);
  assert.equal(s.attrs.knowledge, k0 + 1);
});

test('标准城市一卡即页满：城市页 +2；重复卡给 dup', () => {
  const s = base();
  let p = packEnough(s, 'shanghai');
  s.travel = p.travel;
  const planMs = p.travel.planMs;
  let r = settleTrip(s, { now: t0 + planMs + 1 });
  assert.equal(r.ok, true);
  assert.equal(Object.keys(r.destinations.pages).length, 1);
  // 新城市 3 + 新卡 1 + 页满 2 + 风格（闲逛 +1 见识）= 7
  assert.equal(r.attrs.insight, 7);
  // 把上海卡全塞满，再来一次就是重复
  s.travel = emptyTravel();
  s.postcards = r.postcards;
  s.destinations = r.destinations;
  s.attrs = r.attrs;
  p = packEnough(s, 'shanghai', { now: t0 + 10 });
  s.travel = p.travel;
  r = settleTrip(s, { now: t0 + 10 + planMs + 1 });
  assert.equal(r.ok, true);
  assert.equal(r.travel.cardNew, false);
  assert.ok(r.travel.dup >= 1);
});

test('深度城市第 2 张卡给第一件纪念品', () => {
  const s = base();
  const c = cityById('chengdu');
  s.postcards.owned[c.cards[0].id] = { at: 1, readAt: 1, collectedAt: 1 };
  s.destinations.seen.chengdu = 1;
  s.attrs.insight = 3;
  const p = packEnough(s, 'chengdu');
  s.travel = p.travel;
  const r = settleTrip(s, { now: t0 + p.travel.planMs + 1 });
  assert.equal(r.ok, true);
  assert.ok(Object.keys(r.souvenirs.owned).length >= 1);
  assert.ok(r.attrs.insight >= 4);
});

test('导演选择：属性 +1 且只加一次；记忆落进护照', () => {
  const spring = Date.UTC(2026, 2, 20, 12);
  const s = base();
  s.attrs.insight = 0;
  s.attrs.knowledge = 0;
  s.attrs.craft = 0;
  const p = packEnough(s, 'chengdu', {
    now: spring,
    premise: '雨把巷子洗亮了。', choice: 'follow',
  });
  assert.equal(p.ok, true);
  assert.equal(p.travel.choice, 'follow');
  assert.equal(p.travel.choiceLabel, '跟着本地人走');
  s.travel = p.travel;
  const r = settleTrip(s, { now: spring + p.travel.planMs + 1 });
  assert.equal(r.ok, true);
  // 导演选项保底 1 点；路线遭遇/照片事件可能再给知识/见识。
  assert.ok(r.attrs.knowledge >= 1);
  assert.equal(r.postcards.memories.length, 1);
  assert.equal(r.postcards.memories[0].premise, '雨把巷子洗亮了。');
  assert.equal(r.postcards.memories[0].choice, 'follow');
  assert.ok(r.postcards.memories[0].line.indexOf('跟着本地人走') >= 0);
  assert.ok(Array.isArray(r.travel.events) && r.travel.events.length >= 2);
  assert.equal(r.memory.choice, 'follow');

  // 同一趟再结算一次不会重复加
  const again = settleTrip(r, { now: spring + p.travel.planMs + 2 });
  assert.equal(again.ok, false);
  assert.equal(again.reason, 'not-away');
});

test('导演选择 detour 给手艺；缺省时没有选择增益', () => {
  const spring = Date.UTC(2026, 2, 20, 12);
  const s = base();
  const p = packEnough(s, 'chengdu', { now: spring, choice: 'detour' });
  s.travel = p.travel;
  const r = settleTrip(s, { now: spring + p.travel.planMs + 1 });
  assert.ok(r.attrs.craft >= 1);
  assert.equal(r.travel.choice, 'detour');

  const s2 = base();
  const p2 = packEnough(s2, 'chengdu', { now: spring });
  s2.travel = p2.travel;
  const r2 = settleTrip(s2, { now: spring + p2.travel.planMs + 1 });
  assert.equal(r2.travel.choice, '');
  // 没有选“跟着走/绕路”时，不应该出现 choice 来源的属性；路线遭遇仍可给知识。
  assert.equal(Object.keys(r2.attrs.claimed || {}).some((k) => k.startsWith('choice:')), false);
});

// ── S1 新规则：出发写账 / 干粮风险 / 失败归来 / 24 小时休息 ──

test('出发写账：T1 一天，深度城多一天；带够饭 failChance=0', () => {
  const s = base();
  const p = packEnough(s, 'shanghai');
  assert.equal(p.ok, true);
  assert.equal(p.travel.planDays, 1);
  assert.equal(p.travel.planMs, DAY);
  assert.equal(p.travel.foodNeed, 1);
  assert.equal(p.travel.hungry, 0);
  assert.equal(p.travel.failChance, 0);

  // 成都是 T1 深度城：多出来的那 1 天是内容（6 张卡 + 3 件纪念品），不是难度。
  const s2 = base();
  const d = packEnough(s2, 'chengdu');
  assert.equal(d.travel.planDays, 2);
  assert.equal(d.travel.planMs, 2 * DAY);
  assert.equal(d.travel.foodNeed, 2);
  assert.equal(d.travel.hungry, 0);
  assert.equal(d.travel.failChance, 0);
});

test('干粮不够也能出发：hungry>0 带风险；带够就归零', () => {
  // 新规则不在这里拒绝硬闯——代价留到结算时兑现。
  const s = base();
  const r = packTrip(s, { dest: 'shanghai', slots: [], now: t0 });
  assert.equal(r.ok, true);
  assert.equal(r.travel.hungry, 1);
  assert.equal(r.travel.failChance, 0.15);
  assert.ok(r.travel.failChance > 0);

  const enough = packEnough(base(), 'shanghai');
  assert.equal(enough.travel.hungry, 0);
  assert.equal(enough.travel.failChance, 0, '带了够吃的饭就不该再赌运气');
});

test('失败结算：半路折返——不盖章、不给卡、不涨属性', () => {
  const s = base();
  // 没带饭 → hungry>0；再把概率钉成 1，让"这一趟必失败"不取决于哈希。
  const p = packTrip(s, { dest: 'shanghai', slots: [], now: t0 });
  s.travel = { ...p.travel, failChance: 1 };
  s.inventory = p.inventory;
  const r = settleTrip(s, { now: t0 + p.travel.planMs + 1 });
  assert.equal(r.ok, true);
  assert.equal(r.failed, true);
  assert.equal(r.card, null);
  assert.equal(r.memory, null);
  assert.deepEqual(r.gains, {});
  assert.equal(r.travel.status, 'home');
  assert.equal(r.travel.cardId, '');
  assert.equal(r.travel.photos.length, 0);
  assert.equal(r.postcards.stamps, 0);
  assert.deepEqual(r.destinations.seen, {});
  assert.equal(r.attrs.insight, 0);
  assert.ok(r.travel.restUntil > 0, '失败了也要休息');
  assert.ok(r.travel.journal.length > 0, '要留下一段"为什么没走完"');
});

test('成功后休息 24 小时：休息中不能出发，休息完可以', () => {
  const s = base();
  const p = packEnough(s, 'shanghai');
  s.travel = p.travel; s.inventory = p.inventory;
  const at = t0 + p.travel.planMs + 1;
  const r = settleTrip(s, { now: at });
  assert.equal(r.ok, true);
  assert.equal(r.failed, undefined);
  assert.equal(r.travel.restUntil, r.travel.settledAt + DAY);
  assert.equal(r.travel.restUntil, at + TRIP_RULES.restMs);
  assert.equal(restRemainMs(r.travel, at), TRIP_RULES.restMs);
  assert.equal(restRemainMs(r.travel, at + 1000), TRIP_RULES.restMs - 1000);

  // 结算后是 home（卡还没读），packTrip 会先报 card-pending；这里把这一趟收成 idle、
  // 只留下 restUntil，单独验"休息门"本身（读卡/收卡由上面的用例覆盖）。
  const idle = { ...emptyTravel(), dest: 'shanghai', restUntil: r.travel.restUntil };
  const resting = packTrip({ ...s, travel: idle }, { dest: 'shanghai', slots: [], now: at + 1000 });
  assert.equal(resting.ok, false);
  assert.equal(resting.reason, 'resting');
  assert.equal(resting.remainMs, r.travel.restUntil - (at + 1000));

  // 24 小时一过，同一份状态就能再出发
  const later = packTrip({ ...s, travel: idle }, { dest: 'shanghai', slots: [], now: r.travel.restUntil + 1 });
  assert.equal(later.ok, true);
  assert.equal(later.travel.status, 'away');
});

test('老存档兼容：没有 planMs 的在途旅行仍按 45 分钟结算', () => {
  const s = base();
  // 这一轮之前出发的存档没有 planMs；升级不能让玩家在路上突然多等两天。
  s.travel = normalizeTravel({
    status: 'away', dest: 'chengdu', leftAt: t0, failChance: 0,
    slots: ['snack.corn', 'snack.corn'],
  });
  assert.equal(s.travel.planMs, 0);
  assert.equal(planMsOf(s.travel), MIN_AWAY_MS);
  let r = settleTrip(s, { now: t0 + MIN_AWAY_MS - 1 });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'too-early');
  r = settleTrip(s, { now: t0 + MIN_AWAY_MS + 1 });
  assert.equal(r.ok, true);
  assert.equal(r.travel.status, 'home');
  assert.ok(r.travel.cardId);
});

test('超槽位：T1 只有 3 槽，带 4 份被拒', () => {
  const s = base();
  const r = packTrip(s, {
    dest: 'shanghai',
    slots: ['snack.corn', 'snack.corn', 'snack.corn', 'drink.tea'],
    now: t0,
  });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'too-many-slots');
  assert.equal(r.overflow, 1);
});

test('饿着回来但成功：照片少 2 张、见识 -1', () => {
  // t0+1 出发的上海线会走满 2 张照片（确定性种子），砍 2 张正好落到 0，能验到边界。
  const at = t0 + 1;
  const s = base();
  const p = packEnough(s, 'shanghai', { now: at });
  const settleAt = at + p.travel.planMs + 1;
  const full = settleTrip({ ...s, travel: p.travel, inventory: p.inventory }, { now: settleAt });
  // 同一趟只改"饿了几份"：路线种子（城市/时刻/风格/行李）完全一样，差异只来自结算惩罚。
  const hungry = settleTrip(
    { ...s, travel: { ...p.travel, hungry: 1, failChance: 0 }, inventory: p.inventory },
    { now: settleAt },
  );
  assert.equal(full.ok, true);
  assert.equal(hungry.ok, true);
  assert.equal(hungry.failed, undefined);
  assert.ok(full.travel.photos.length >= 2, '正常这趟至少 2 张照片，否则"砍 2 张"验不出来');
  assert.equal(hungry.travel.photos.length, full.travel.photos.length - 2);
  assert.equal(hungry.attrs.insight, Math.max(0, full.attrs.insight - 1));
});

test('失败归来没有卡：读卡/收卡都以 no-card 拒绝', () => {
  const s = base();
  const p = packTrip(s, { dest: 'shanghai', slots: [], now: t0 });
  s.travel = { ...p.travel, failChance: 1 };
  s.inventory = p.inventory;
  const r = settleTrip(s, { now: t0 + p.travel.planMs + 1 });
  assert.equal(r.failed, true);
  const state = { ...s, travel: r.travel };
  assert.equal(readCard(state, { now: t0 + p.travel.planMs + 2 }).reason, 'no-card');
  assert.equal(collectCard(state, { now: t0 + p.travel.planMs + 3 }).reason, 'no-card');
});

test('normalizeTravel V2：via/route/events/photos/体力 清洗，坏值不把旧档带崩', () => {
  const t = normalizeTravel({
    status: 'away', dest: 'chengdu',
    via: ['kyoto', 'kyoto', 'nope', 'chengdu', 'lisbon'],
    route: {
      nodeIds: ['__home', 'kyoto', 'chengdu'],
      names: ['家', '京都', '成都'],
      legs: [{ from: '__home', to: 'kyoto', way: 'train', cost: 4, junk: 1 }],
      distance: 10,
    },
    events: [
      { t: 0, code: 'depart', cityId: '__home', label: '出发', detail: '走', val: 0 },
      { t: 10, code: 'bogus', label: '坏事件' },
      { t: 20, code: 'photo', cityId: 'kyoto', label: '照片', detail: '茶', val: 2 },
    ],
    photos: [
      { id: 'p1', cityId: 'kyoto', sceneKey: 'street', rarity: 'unique', title: '茶', line: '一张' },
      { id: '', rarity: 'normal' },
    ],
    stamina: 999, weather: 'rain', totalMin: 120, journal: '从家里出发。',
  });
  assert.deepEqual(t.via, ['kyoto', 'lisbon']);
  assert.equal(t.route.names.length, 3);
  assert.equal(t.route.legs[0].cost, 4);
  assert.equal(t.route.legs[0].junk, undefined);
  assert.equal(t.events.length, 2);
  assert.equal(t.events[1].code, 'photo');
  assert.equal(t.events[1].val, 2);
  assert.equal(t.photos.length, 1);
  assert.equal(t.photos[0].rarity, 'unique');
  assert.equal(t.stamina, 100);
  assert.equal(t.weather, 'rain');
  assert.equal(t.totalMin, 120);
  assert.equal(t.journal, '从家里出发。');

  const bad = normalizeTravel({ status: 'away', dest: 'nope', stamina: -3, weather: 'snow' });
  assert.equal(bad.status, 'idle');
  assert.equal(bad.stamina, 100);
  assert.equal(bad.weather, 'clear');
});

// ── 院子：池塘打水 / 树上摘苹果（与食堂库存完全隔离） ──
const H = 60 * 60 * 1000;

test('池塘打水：一瓶为满，满了再打被拒', () => {
  const s = base();
  assert.equal(s.travel.garden.water, 0);
  const a = fillWater(s, { now: t0 });
  assert.equal(a.ok, true);
  assert.equal(a.garden.water, 1);
  s.travel.garden = a.garden;
  const b = fillWater(s, { now: t0 + 1000 });
  assert.equal(b.ok, false);
  assert.equal(b.reason, 'full');
});

test('苹果树：每 3 小时结一个，最多 3 个', () => {
  const g = { ...emptyGarden(), appleAt: t0 };
  assert.equal(gardenRipe(g, t0), 0);
  assert.equal(gardenRipe(g, t0 + 3 * H), 1);
  assert.equal(gardenRipe(g, t0 + 7 * H), 2);
  assert.equal(gardenRipe(g, t0 + 100 * H), GARDEN.appleMax);
  assert.equal(gardenRipe({ ...g, appleAt: 0 }, t0), 0, '没有计时起点就不结果');
});

test('摘苹果：熟的进篮子，余数重新计时', () => {
  const s = base();
  s.travel.garden = { ...emptyGarden(), appleAt: t0 };
  const early = pickApples(s, { now: t0 + 2 * H });
  assert.equal(early.ok, false);
  assert.equal(early.reason, 'not-ripe');

  const r = pickApples(s, { now: t0 + 7 * H });
  assert.equal(r.ok, true);
  assert.equal(r.ripe, 2);
  assert.equal(r.garden.apples, 2);
  // 7 小时 = 2 个 + 1 小时余数：下一轮再从 1 小时处继续长
  assert.equal(r.garden.appleAt, t0 + 7 * H - 1 * H);
});

test('出门时水/苹果从院子扣，不走食堂库存', () => {
  const s = base();
  s.travel.garden = { water: 1, waterAt: t0, apples: 2, appleAt: t0 };
  const r = packTrip(s, { dest: 'chengdu', slots: ['garden.water', 'garden.apple'], now: t0 });
  assert.equal(r.ok, true);
  assert.equal(r.travel.garden.water, 0);
  assert.equal(r.travel.garden.apples, 1);
  // 食堂库存一分没动
  assert.equal(r.inventory['snack.corn'], 3);
  assert.equal(r.inventory['drink.tea'], 2);
});

test('院子里没有的干粮不能带上路', () => {
  const s = base();
  s.travel.garden = { ...emptyGarden(), appleAt: t0 };
  const noWater = packTrip(s, { dest: 'chengdu', slots: ['garden.water'], now: t0 });
  assert.equal(noWater.ok, false);
  assert.equal(noWater.reason, 'no-water');
  const noApple = packTrip(s, { dest: 'chengdu', slots: ['garden.apple'], now: t0 });
  assert.equal(noApple.reason, 'no-apple');
});

test('水/苹果也能决定旅行风格', () => {
  assert.equal(styleFromSlots(['garden.water']), 'wander');
  assert.equal(styleFromSlots(['garden.apple']), 'wander');
  assert.equal(styleFromSlots(['garden.water', 'snack.hotpot']), 'rush');
});

test('休息窗口要熬过"收卡"和"失败归来"（否则 24 小时休息形同虚设）', async () => {
  const { readCard, collectCard, restRemainMs } = await import('../../core/travel.js');
  const DAY = 24 * 60 * 60 * 1000;
  const s = base({ 'snack.corn': 4 });
  s.travel = { ...emptyTravel(), status: 'away', dest: 'chengdu', leftAt: t0, planMs: 2 * DAY, planDays: 2, foodNeed: 2, hungry: 0, failChance: 0 };
  const settled = settleTrip(s, { now: t0 + 2 * DAY });
  assert.equal(settled.ok, true);
  s.travel = settled.travel;
  s.attrs = settled.attrs;
  s.postcards = settled.postcards;
  s.destinations = settled.destinations;
  s.souvenirs = settled.souvenirs;

  // 读卡 → 收卡：休息窗口必须还在
  const read = readCard(s, { now: t0 + 2 * DAY + 1000 });
  s.travel = read.travel;
  const collected = collectCard(s, { now: t0 + 2 * DAY + 2000 });
  s.travel = collected.travel;
  assert.equal(s.travel.status, 'idle');
  assert.equal(restRemainMs(s.travel, t0 + 2 * DAY + 2000), DAY - 2000);
  const blocked = packTrip(s, { dest: 'kyoto', slots: [], now: t0 + 2 * DAY + 3000 });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, 'resting');

  // 失败归来（没有卡）：也不是坏档，休息窗口同样要保住
  const f = base({});
  f.travel = { ...emptyTravel(), status: 'away', dest: 'chengdu', leftAt: t0, planMs: 2 * DAY, planDays: 2, foodNeed: 2, hungry: 3, failChance: 1 };
  const failed = settleTrip(f, { now: t0 + 2 * DAY });
  assert.equal(failed.failed, true);
  f.travel = failed.travel;
  const norm = normalizeTravel(f.travel);
  assert.equal(norm.status, 'idle');
  assert.ok(restRemainMs(norm, t0 + 2 * DAY + 5000) > 0);
  const blocked2 = packTrip({ ...f, travel: norm }, { dest: 'kyoto', slots: [], now: t0 + 2 * DAY + 5000 });
  assert.equal(blocked2.reason, 'resting');
});

test('风格加成进结算：赶路给体力、串门给知识（前端一直这么承诺）', async () => {
  const { styleGain } = await import('../../core/travel.js');
  assert.deepEqual(styleGain('rush'), { key: 'vitality', n: 1 });
  assert.deepEqual(styleGain('visit'), { key: 'knowledge', n: 1 });
  // 体力是纯旅行玩家唯一的层级来源：跑一趟赶路，必须真的涨 1 点体力
  const s = base({ 'snack.hotpot': 4 });
  const p = packTrip(s, { dest: 'shanghai', slots: ['snack.hotpot'], now: t0 });
  assert.equal(p.ok, true);
  assert.equal(p.travel.style, 'rush', '火锅（辣）应该判成赶路');
  s.travel = p.travel;
  const r = settleTrip(s, { now: t0 + p.travel.planMs + 1 });
  assert.equal(r.ok, true);
  assert.ok(r.attrs.vitality >= 1, '赶路归来必须涨体力，否则纯旅行玩家永远进不了 T2');
  assert.ok(Object.keys(r.attrs.claimed).some((k) => k.startsWith('style:')), '来源要记成 style:<leftAt>');
});

test('自发出行：同一天内任意毫秒的决策必须一致（不能每秒重掷）', async () => {
  const { startWander } = await import('../../core/travel.js');
  const canteen = { satiety: 0 };
  const baseTravel = { ...emptyTravel(), status: 'idle', lastFedAt: t0 - 50 * 3600000, lastTouchAt: t0 - 50 * 3600000 };
  // 同一天里取 600 个不同毫秒：要么全走、要么全不走，不能随 now 变化
  const decisions = new Set();
  for (let i = 0; i < 600; i++) {
    const s = { ...base(), travel: baseTravel, canteen };
    decisions.add(startWander(s, { now: t0 + i * 1000 }).ok ? 'yes' : 'no');
  }
  assert.equal(decisions.size, 1, '同一天的骰子必须固定，实测出现两种结果：' + [...decisions]);

  // 换 300 天：通过率应该在 20% 附近（而不是"几秒内必走"）
  let yes = 0;
  for (let d = 0; d < 300; d++) {
    const s = { ...base(), travel: baseTravel, canteen };
    if (startWander(s, { now: t0 + d * 86400000 + 3600000 }).ok) yes++;
  }
  const rate = yes / 300;
  assert.ok(rate > 0.1 && rate < 0.3, '每天通过率应在 20% 附近，实测 ' + rate);
});

test('归来后活动记账不被清空：7 天 2 次 / 24h 静默仍生效', async () => {
  const { startWander, settleTrip, normalizeTravel } = await import('../../core/travel.js');
  const HOUR = 3600000;
  const DAY2 = 86400000;
  const t = { ...emptyTravel(), status: 'idle', lastFedAt: t0 - 50 * HOUR, lastTouchAt: t0 - 50 * HOUR };
  const s = { ...base(), travel: t, canteen: { satiety: 0 } };
  let seed = '';
  for (let i = 0; i < 5000; i++) { if (startWander(s, { now: t0, seed: 'k' + i }).ok) { seed = 'k' + i; break; } }
  const w = startWander(s, { now: t0, seed });
  assert.equal(w.ok, true);
  s.travel = w.travel;
  const r = settleTrip(s, { now: t0 + 2 * DAY2 });
  const n = normalizeTravel(r.travel);
  assert.equal(n.wanderLog.length, 1, '归来后 wanderLog 不能丢（否则 7 天 2 次失效）');
  assert.ok(n.settledAt > 0, 'settledAt 不能丢（否则 24h 静默失效）');
  assert.equal(n.lastFedAt, t0 - 50 * HOUR, 'lastFedAt 不能丢');
  assert.equal(n.lastTouchAt, t0 - 50 * HOUR, 'lastTouchAt 不能丢');
});

test('失败归来：failed/journal 要活到投影，客户端才有失败面板', async () => {
  const { packTrip, settleTrip } = await import('../../core/travel.js');
  const { travelView } = await import('../../core/travel-view.js');
  const s = base({});
  const p = packTrip(s, { dest: 'shanghai', slots: [], now: t0 });
  assert.equal(p.ok, true);
  s.travel = { ...p.travel, failChance: 1 };
  const r = settleTrip(s, { now: t0 + p.travel.planMs + 1 });
  assert.equal(r.failed, true);
  const v = travelView({ ...s, travel: r.travel }, t0 + p.travel.planMs + 2);
  assert.equal(v.trip.failed, true, '投影必须告诉客户端这趟失败了');
  assert.ok(v.trip.journal && v.trip.journal.length > 0, '要有"为什么没走完"');
  assert.equal(v.trip.card, null);
});
