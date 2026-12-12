import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  packTrip, settleTrip, readCard, collectCard, emptyTravel, emptyPostcards,
  emptyDestinations, emptySouvenirs, styleFromSlots, MIN_AWAY_MS, MAX_SLOTS, normalizeTravel,
  emptyGarden, normalizeGarden, gardenRipe, fillWater, pickApples, GARDEN,
} from '../../core/travel.js';
import { emptyAttrs } from '../../core/attributes.js';
import { cityById } from '../../core/cities.js';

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

test('装饭：扣料、风格、状态；最多三槽', () => {
  const s = base();
  const r = packTrip(s, { dest: 'chengdu', slots: ['snack.corn', 'drink.tea'], now: t0 });
  assert.equal(r.ok, true);
  assert.equal(r.travel.status, 'away');
  assert.equal(r.travel.dest, 'chengdu');
  assert.equal(r.inventory['snack.corn'], 2);
  assert.equal(r.inventory['drink.tea'], 1);
  assert.equal(r.travel.style, 'wander'); // 甜 + 苦 → 闲逛胜出
  assert.equal(styleFromSlots([]), 'fair');
  assert.equal(MAX_SLOTS, 3);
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

test('结算：45 分钟前不结算；到点带回卡、城市章、属性', () => {
  const s = base();
  const p = packTrip(s, { dest: 'chengdu', slots: ['snack.corn'], now: t0 });
  s.travel = p.travel; s.inventory = p.inventory;
  let r = settleTrip(s, { now: t0 + MIN_AWAY_MS - 1 });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'too-early');
  r = settleTrip(s, { now: t0 + MIN_AWAY_MS + 1 });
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
  let p = packTrip(s, { dest: 'chengdu', slots: [], now: t0 });
  s.travel = p.travel;
  let r = settleTrip(s, { now: t0 + MIN_AWAY_MS + 1 });
  Object.assign(s, { travel: r.travel, attrs: r.attrs, postcards: r.postcards, destinations: r.destinations, souvenirs: r.souvenirs });
  const k0 = s.attrs.knowledge;
  r = readCard(s, { now: t0 + MIN_AWAY_MS + 2 });
  assert.equal(r.ok, true);
  assert.equal(r.gained, 1);
  assert.equal(r.travel.readAt > 0, true);
  Object.assign(s, { travel: r.travel, attrs: r.attrs, postcards: r.postcards });
  const readAgain = readCard(s, { now: t0 + MIN_AWAY_MS + 3 });
  assert.equal(readAgain.ok, false);
  assert.equal(readAgain.reason, 'already-read');
  r = collectCard(s, { now: t0 + MIN_AWAY_MS + 4 });
  assert.equal(r.ok, true);
  assert.equal(r.travel.status, 'idle');
  assert.equal(r.travel.lastCard, s.travel.cardId || r.travel.lastCard);
  assert.equal(s.attrs.knowledge, k0 + 1);
});

test('标准城市一卡即页满：城市页 +2；重复卡给 dup', () => {
  const s = base();
  let p = packTrip(s, { dest: 'shanghai', slots: [], now: t0 });
  s.travel = p.travel;
  let r = settleTrip(s, { now: t0 + MIN_AWAY_MS + 1 });
  assert.equal(r.ok, true);
  assert.equal(Object.keys(r.destinations.pages).length, 1);
  assert.equal(r.attrs.insight, 6); // 新城市 3 + 新卡 1 + 页满 2
  // 把上海卡全塞满，再来一次就是重复
  s.travel = emptyTravel();
  s.postcards = r.postcards;
  s.destinations = r.destinations;
  s.attrs = r.attrs;
  p = packTrip(s, { dest: 'shanghai', slots: [], now: t0 + 10 });
  s.travel = p.travel;
  r = settleTrip(s, { now: t0 + 10 + MIN_AWAY_MS + 1 });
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
  const p = packTrip(s, { dest: 'chengdu', slots: [], now: t0 });
  s.travel = p.travel;
  const r = settleTrip(s, { now: t0 + MIN_AWAY_MS + 1 });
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
  const p = packTrip(s, {
    dest: 'chengdu', slots: [], now: spring,
    premise: '雨把巷子洗亮了。', choice: 'follow',
  });
  assert.equal(p.ok, true);
  assert.equal(p.travel.choice, 'follow');
  assert.equal(p.travel.choiceLabel, '跟着本地人走');
  s.travel = p.travel;
  const r = settleTrip(s, { now: spring + MIN_AWAY_MS + 1 });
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
  const again = settleTrip(r, { now: spring + MIN_AWAY_MS + 2 });
  assert.equal(again.ok, false);
  assert.equal(again.reason, 'not-away');
});

test('导演选择 detour 给手艺；缺省时没有选择增益', () => {
  const spring = Date.UTC(2026, 2, 20, 12);
  const s = base();
  const p = packTrip(s, { dest: 'chengdu', slots: [], now: spring, choice: 'detour' });
  s.travel = p.travel;
  const r = settleTrip(s, { now: spring + MIN_AWAY_MS + 1 });
  assert.ok(r.attrs.craft >= 1);
  assert.equal(r.travel.choice, 'detour');

  const s2 = base();
  const p2 = packTrip(s2, { dest: 'chengdu', slots: [], now: spring });
  s2.travel = p2.travel;
  const r2 = settleTrip(s2, { now: spring + MIN_AWAY_MS + 1 });
  assert.equal(r2.travel.choice, '');
  // 没有选“跟着走/绕路”时，不应该出现 choice 来源的属性；路线遭遇仍可给知识。
  assert.equal(Object.keys(r2.attrs.claimed || {}).some((k) => k.startsWith('choice:')), false);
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
