import test from 'node:test';
import assert from 'node:assert/strict';
import { computeFeastReward, createFeastRewardHandler } from '../../adapters/dsh/feast-reward.js';

function harness(state, body) {
  let persisted = 0;
  let synced = 0;
  let out = null;
  const handler = createFeastRewardHandler({
    ROUTE: '/sharkpig-games',
    get state() { return state; },
    readJsonBody: async () => body,
    nowMs: () => Date.parse('2026-12-16T00:20:00+08:00'),
    json: (_res, status, data) => { out = { status, data }; },
    persist: () => { persisted += 1; },
    syncMenu: async () => { synced += 1; },
  });
  return {
    run: (url = '/sharkpig-games/feast/reward') => handler({ url, method: 'POST' }, {}),
    get out() { return out; },
    get persisted() { return persisted; },
    get synced() { return synced; },
  };
}

test('computeFeastReward: 满分 400 → 饱食/渴度各 +100，按总分线性', () => {
  const full = computeFeastReward(400, 0, 0);
  assert.equal(full.reward, 100);
  assert.deepEqual(full.applied, { food: 100, drink: 100, overflow: 0 });
  assert.equal(full.satiety, 100);
  assert.equal(full.thirst, 100);

  const mid = computeFeastReward(351, 10, 5);
  assert.equal(mid.reward, 88); // round(351 / 400 * 100) = 88
  assert.equal(mid.applied.food, 88);
  assert.equal(mid.applied.drink, 88);
  assert.equal(mid.satiety, 98);
  assert.equal(mid.thirst, 93);
});

test('computeFeastReward: 食堂封顶 100，超出的只算 overflow 不虚报', () => {
  const r = computeFeastReward(400, 97.9, 92.9);
  assert.equal(r.reward, 100);
  assert.equal(r.satiety, 100);
  assert.equal(r.thirst, 100);
  assert.equal(r.applied.food, 2.1);
  assert.equal(r.applied.drink, 7.1);
  assert.ok(r.applied.overflow > 0);
  // 已满时实际 +0
  const full = computeFeastReward(400, 100, 100);
  assert.deepEqual(full.applied, { food: 0, drink: 0, overflow: 200 });
});

test('computeFeastReward: 总分限幅 0..400', () => {
  assert.equal(computeFeastReward(-50, 50, 50).reward, 0);
  assert.equal(computeFeastReward(9999, 0, 0).total, 400);
  assert.equal(computeFeastReward(9999, 0, 0).reward, 100);
});

test('reward route: 每天第一次成功发一次；第二次成功 already=true 且不改数值', async () => {
  const state = { canteen: { satiety: 10, thirst: 5 }, secondLife: { status: 'home' } };
  const h = harness(state, { win: true, total: 351 });
  assert.equal(await h.run(), true);
  assert.equal(h.out.status, 200);
  assert.equal(h.out.data.ok, true);
  assert.equal(h.out.data.already, false);
  assert.equal(h.out.data.reward, 88);
  assert.equal(state.canteen.satiety, 98);
  assert.equal(state.canteen.thirst, 93);
  assert.equal(state.canteen.lastFeastRewardDay, '2026-12-16');
  assert.equal(h.persisted, 1);

  const h2 = harness(state, { win: true, total: 400 });
  assert.equal(await h2.run(), true);
  assert.equal(h2.out.data.already, true);
  assert.equal(h2.out.data.reward, 0);
  assert.deepEqual(h2.out.data.applied, { food: 0, drink: 0, overflow: 0 });
  assert.equal(state.canteen.satiety, 98); // 不重复加
  assert.equal(state.canteen.thirst, 93);
  assert.equal(h2.persisted, 0);
});

test('reward route: 失败不结算、away 不结算、非目标路径交给主路由', async () => {
  const state = { canteen: { satiety: 10, thirst: 5 }, secondLife: { status: 'home' } };
  const fail = harness(state, { win: false, total: 400 });
  await fail.run();
  assert.equal(fail.out.data.win, false);
  assert.equal(fail.out.data.reward, 0);
  assert.equal(state.canteen.satiety, 10);
  assert.equal(state.canteen.lastFeastRewardDay, undefined);

  const awayState = { canteen: { satiety: 10, thirst: 5 }, secondLife: { status: 'away' } };
  const away = harness(awayState, { win: true, total: 400 });
  await away.run();
  assert.equal(away.out.data.ok, false);
  assert.equal(away.out.data.reason, 'away');
  assert.equal(awayState.canteen.satiety, 10);

  const other = harness(state, { win: true, total: 400 });
  assert.equal(await other.run('/sharkpig-games/state'), false);
  assert.equal(other.out, null);
});
