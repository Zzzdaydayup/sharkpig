import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exchangePlan, wheelPlan } from '../../core/wheel.js';
import { CATALOG, RARITY_ORDER, WHEEL, MEAL_TOKEN_MAX } from '../../core/economy.js';
import { STACK_CAP } from '../../core/stock.js';

const T = 1_700_000_000_000;
const first = (rand) => () => rand;

test('合成：凑不够 3 份拒绝', () => {
  assert.deepEqual(exchangePlan({ inventory: { 'snack.noodle': 2 } }, 'snack.noodle'), { ok: false, reason: 'not-enough' });
});

test('合成：不认识的食材拒绝', () => {
  assert.equal(exchangePlan({ inventory: {} }, 'snack.不存在').reason, 'unknown-item');
});

test('合成：已是最稀有拒绝', () => {
  const top = RARITY_ORDER[RARITY_ORDER.length - 1];
  const key = Object.keys(CATALOG).find((k) => CATALOG[k].rarity === top);
  const r = exchangePlan({ inventory: { [key]: 5 } }, key);
  assert.equal(r.reason, 'max-rarity');
});

test('合成：3 份普通 → 1 份同类别稀有，扣 3 加 1', () => {
  const r = exchangePlan({ inventory: { 'snack.noodle': 3 } }, 'snack.noodle', { now: T, rand: first(0) });
  assert.equal(r.ok, true);
  assert.equal(CATALOG[r.toKey].kind, 'snack');
  assert.equal(CATALOG[r.toKey].rarity, 'rare');
  assert.equal(r.patch.inventory['snack.noodle'], undefined, '3 份正好扣完');
  assert.equal(r.patch.inventory[r.toKey], 1);
  assert.equal(r.patch.unlocked[r.toKey], T);
});

test('合成：优先给还没解锁的那一种', () => {
  const rares = Object.keys(CATALOG).filter((k) => CATALOG[k].kind === 'snack' && CATALOG[k].rarity === 'rare');
  const owned = Object.fromEntries(rares.map((k) => [k, T]));
  const target = rares[rares.length - 1];
  delete owned[target];
  const r = exchangePlan({ inventory: { 'snack.noodle': 4 }, unlocked: owned }, 'snack.noodle', { now: T, rand: first(0) });
  assert.equal(r.ok, true);
  assert.equal(r.toKey, target, '应优先补没解锁的那一种');
});

test('合成：目标全都满了 → no-target', () => {
  const inventory = { 'snack.noodle': 3 };
  for (const k of Object.keys(CATALOG)) inventory[k] = STACK_CAP;
  inventory['snack.noodle'] = 3;
  const r = exchangePlan({ inventory }, 'snack.noodle');
  assert.equal(r.reason, 'no-target');
});

test('转盘：没票拒绝，unlimited 放行且不扣票', () => {
  const noToken = wheelPlan({ canteen: { tokens: 0 } });
  assert.equal(noToken.reason, 'no-token');
  const free = wheelPlan({ canteen: { tokens: 0 } }, { now: T, rand: first(0), unlimited: true });
  assert.equal(free.ok, true);
  assert.equal(free.patch.tokens, 0);
});

test('转盘：抽中第 0 格、扣一张票、进背包', () => {
  const r = wheelPlan({ canteen: { tokens: 2 }, inventory: {} }, { now: T, rand: first(0) });
  assert.equal(r.ok, true);
  assert.equal(r.index, 0);
  assert.equal(r.key, WHEEL[0]);
  assert.equal(r.patch.tokens, 1);
  assert.equal(r.patch.inventory[WHEEL[0]], 1);
  assert.equal(r.patch.rewardHistory.at(-1).key, WHEEL[0]);
});

test('转盘：抽中的格子满了 → 换成其它还有空位的格子', () => {
  const inventory = {};
  for (const k of WHEEL) inventory[k] = STACK_CAP;
  inventory[WHEEL[2]] = 0;
  const r = wheelPlan({ canteen: { tokens: 1 }, inventory }, { now: T, rand: first(0) });
  assert.equal(r.ok, true);
  assert.notEqual(r.key, WHEEL[0]);
  assert.equal(r.key, WHEEL[2]);
});

test('转盘：票数上限被夹住', () => {
  const r = wheelPlan({ canteen: { tokens: 99 }, inventory: {} }, { now: T, rand: first(0) });
  assert.equal(r.patch.tokens, MEAL_TOKEN_MAX - 1);
});

test('转盘从不自动吃掉（ate 恒为 false）', () => {
  const r = wheelPlan({ canteen: { tokens: 1 }, inventory: {} }, { now: T, rand: first(0) });
  assert.equal(r.ate, false);
  assert.equal(r.applied, null);
});
