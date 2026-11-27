import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyReward, STACK_CAP, REWARD_HISTORY_KEEP, FULL_BONUS_SATIETY } from '../../core/stock.js';
import { CATALOG } from '../../core/economy.js';

const T = 1_700_000_000_000;
const corn = { type: 'item', key: 'snack.corn', item: CATALOG['snack.corn'] };

test('普通发奖：背包 +1、写历史、标解锁、记 lastReward', () => {
  const r = applyReward({ inventory: {}, rewardHistory: [], unlocked: {} }, corn, { now: T });
  assert.equal(r.patch.inventory['snack.corn'], 1);
  assert.deepEqual(r.patch.rewardHistory, [{ key: 'snack.corn', at: T }]);
  assert.equal(r.patch.unlocked['snack.corn'], T);
  assert.equal(r.patch.lastReward.key, 'snack.corn');
  assert.equal(r.patch.lastReward.at, T);
  assert.equal(r.swapped, false);
});

test('该食材满了：换同类里有空位的', () => {
  const inventory = { 'snack.corn': STACK_CAP, 'snack.noodle': 1 };
  const r = applyReward({ inventory }, corn, { now: T });
  assert.notEqual(r.patch.lastReward.key, 'snack.corn');
  assert.equal(CATALOG[r.patch.lastReward.key].kind, 'snack', '换出来的应还是零食');
  assert.equal(r.swapped, true);
});

test('背包全满：折算成饱食 +15，不发物品', () => {
  const inventory = {};
  for (const k of Object.keys(CATALOG)) inventory[k] = STACK_CAP;
  const r = applyReward({ inventory, canteen: { satiety: 50, thirst: 50 } }, corn, { now: T });
  assert.equal(r.reward.type, 'bonus');
  assert.equal(r.patch.canteen.satiety, 50 + FULL_BONUS_SATIETY);
  assert.equal(r.patch.lastReward.type, 'bonus');
});

test('饱食已满时 bonus 也不会超过 100', () => {
  const inventory = {};
  for (const k of Object.keys(CATALOG)) inventory[k] = STACK_CAP;
  const r = applyReward({ inventory, canteen: { satiety: 95, thirst: 10 } }, corn, { now: T });
  assert.equal(r.patch.canteen.satiety, 100);
});

test('奖励历史只留最近 12 条', () => {
  const history = Array.from({ length: 20 }, (_, i) => ({ key: 'snack.corn', at: i }));
  const r = applyReward({ inventory: {}, rewardHistory: history, unlocked: {} }, corn, { now: T });
  assert.equal(r.patch.rewardHistory.length, REWARD_HISTORY_KEEP);
  assert.equal(r.patch.rewardHistory.at(-1).at, T);
});

test('集齐 12 种写成就时间，且只写一次', () => {
  const unlocked = {};
  for (const k of Object.keys(CATALOG).slice(0, -1)) unlocked[k] = 1;
  const lastKey = Object.keys(CATALOG).at(-1);
  const first = applyReward({ inventory: {}, rewardHistory: [], unlocked }, { type: 'item', key: lastKey, item: CATALOG[lastKey] }, { now: T });
  assert.equal(first.patch.achievedAll, T);
  const second = applyReward(first.patch, corn, { now: T + 1000 });
  assert.equal(second.patch.achievedAll, T, '成就时间不该被覆盖');
});

test('不改入参', () => {
  const state = { inventory: { 'snack.corn': 1 }, rewardHistory: [], unlocked: {} };
  const snapshot = JSON.stringify(state);
  applyReward(state, corn, { now: T });
  assert.equal(JSON.stringify(state), snapshot);
});
