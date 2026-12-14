/**
 * Travel V3「它不在家的时候」集成测试。
 *
 * 只验 HTTP/存档/调度/兼容接线；状态机规则在 test/core/second-life.test.mjs。
 * 一个进程一个独立 DSH_HOME，绝不碰真实存档。
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHost } from '../../standalone/create-host.mjs';
import { CATALOG } from '../../core/economy.js';

const dataHome = mkdtempSync(join(tmpdir(), 'spg-life-'));
const host = await createHost({ port: 0, dataHome, runtime: 'off' });
const SAVE = join(dataHome, 'dsh-pet', 'sharkpig-games.json');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const get = async (p) => {
  const r = await fetch(host.url + p);
  assert.equal(r.status, 200, 'GET ' + p);
  return r.json();
};
const post = async (p, body, headers = {}) => {
  const r = await fetch(host.url + p, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-dsh-games-dev': '1', ...headers },
    body: JSON.stringify(body ?? {}),
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const patchSave = (fn) => {
  const saved = JSON.parse(readFileSync(SAVE, 'utf8'));
  fn(saved);
  writeFileSync(SAVE, JSON.stringify(saved));
};
const waitFor = async (check, label, tries = 30) => {
  for (let i = 0; i < tries; i++) {
    const s = await get('/sharkpig-games/state');
    if (check(s)) return s;
    await sleep(250);
  }
  throw new Error('等待超时：' + label);
};
const hasKeyDeep = (obj, key) => {
  if (!obj || typeof obj !== 'object') return false;
  if (Object.prototype.hasOwnProperty.call(obj, key)) return true;
  return Object.values(obj).some((v) => hasKeyDeep(v, key));
};

after(async () => {
  await host.close();
  rmSync(dataHome, { recursive: true, force: true });
});

test('新存档自带 secondLife；/state 投影只有门口与记忆，没有归期/失败/属性', async () => {
  const s = await get('/sharkpig-games/state');
  const sl = s.secondLife;
  assert.equal(sl.exists, true);
  assert.equal(sl.version, 3);
  assert.equal(sl.status, 'home');
  assert.equal(sl.away, false);
  assert.ok(Array.isArray(sl.offerings));
  assert.ok(Array.isArray(sl.basket));
  assert.ok(Array.isArray(sl.returns));
  assert.equal(sl.latestReturn, null);
  assert.equal(sl.meta.firstTime, true);
  for (const key of ['dest', 'detail', 'trip', 'dueAt', 'remainMs', 'remainingMs', 'failChance', 'foodNeed', 'stamina', 'attrs', 'progress']) {
    assert.equal(hasKeyDeep(sl, key), false, 'secondLife 不应泄露内部字段 ' + key);
  }
});

test('门口篮子：放东西不预扣库存、最多两件、away 时拒放；/life/leave 不是接口', async () => {
  const grant = await post('/sharkpig-games/grant', { key: 'snack.corn', n: 1 });
  assert.equal(grant.status, 200);
  const before = await get('/sharkpig-games/state');

  const add = await post('/sharkpig-games/life/basket', { action: 'add', key: 'food:snack.corn' });
  assert.equal(add.status, 200);
  assert.equal(add.body.secondLife.basket.length, 1);
  assert.equal(add.body.inventory['snack.corn'], before.inventory['snack.corn'], '放下不等于送走，不能先扣库存');
  assert.equal(add.body.secondLife.basket[0].key, 'food:snack.corn');
  assert.ok(add.body.secondLife.notice && typeof add.body.secondLife.notice.text === 'string');

  const dup = await post('/sharkpig-games/life/basket', { action: 'add', key: 'food:snack.corn' });
  assert.equal(dup.status, 400);
  assert.equal(dup.body.reason, 'in-basket');

  const fake = await post('/sharkpig-games/life/basket', { action: 'add', key: 'keepsake:ticket' });
  assert.equal(fake.status, 400);
  assert.equal(fake.body.reason, 'not-owned');

  // 新手礼包是随机的：挑一个当前确实没有库存的食物，验证 no-stock。
  const missingKey = Object.keys(CATALOG).find((k) => !(Number(before.inventory[k]) > 0));
  assert.ok(missingKey, '新手礼包不应占满 12 种食材');
  const noStock = await post('/sharkpig-games/life/basket', { action: 'add', key: 'food:' + missingKey });
  assert.equal(noStock.status, 400);
  assert.equal(noStock.body.reason, 'no-stock');

  const remove = await post('/sharkpig-games/life/basket', { action: 'remove', key: 'food:snack.corn' });
  assert.equal(remove.status, 200);
  assert.equal(remove.body.secondLife.basket.length, 0);

  // 没有“出发/送它走”的 API；旧 kind 也不会在这里变成出发。
  const leave = await post('/sharkpig-games/life/leave', { dest: 'chengdu' });
  assert.equal(leave.status, 404);
});

test('它自己出发：路由/调度不向玩家要目的地；旧旅行投影同步 presence；桌面 /travel/tick 同样认', async () => {
  await post('/sharkpig-games/life/basket', { action: 'add', key: 'food:snack.corn' }).catch(() => {});
  // 把排期拉到过去：只模拟时间流逝，不改核心规则。
  patchSave((saved) => {
    if (!saved.secondLife || typeof saved.secondLife !== 'object') return;
    saved.secondLife.nextEligibleAt = Date.now() - 1000;
  });
  const reload = await post('/sharkpig-games/reload', {});
  assert.equal(reload.status, 200);

  const away = await waitFor((s) => s.secondLife && s.secondLife.status === 'away', '自己出门');
  const sl = away.secondLife;
  assert.equal(sl.away, true);
  assert.ok(sl.day >= 1);
  assert.equal(hasKeyDeep(sl, 'dueAt'), false);
  assert.equal(hasKeyDeep(sl, 'remainMs'), false);
  assert.equal(sl.awayInfo.cityId, undefined);
  assert.equal(sl.awayInfo.cityName, undefined, '途中明信片寄到前不应提前暴露目的地');
  assert.equal(sl.offerings.some((x) => x.kind === 'food' && x.inBasket), false);

  const tick = await get('/sharkpig-games/travel/tick');
  assert.equal(tick.trip.status, 'away');
  assert.equal(tick.trip.day, sl.day);
  assert.equal(hasKeyDeep(tick, 'remainMs'), false);
  assert.equal(hasKeyDeep(tick, 'due'), false);
  const state = await get('/sharkpig-games/state');
  assert.equal(state.travel.trip.status, 'away', '旧状态投影也要让桌面/菜单知道它不在家');
  assert.equal(state.travel.trip.day, sl.day);

  const blocked = await post('/sharkpig-games/life/basket', { action: 'add', key: 'food:drink.water' });
  assert.equal(blocked.status, 400);
  assert.equal(blocked.body.reason, 'away');
});

test('归来自动入库：不要求领取；拆开只是看过；没有模型时便条安全回退', async () => {
  patchSave((saved) => {
    const trip = saved.secondLife && saved.secondLife.trip;
    if (!trip) return;
    trip.startedAt = Date.now() - 5 * 86400000;
    trip.dueAt = Date.now() - 1000;
    trip.postcardAt = Date.now() + 86400000;
  });
  await post('/sharkpig-games/reload', {});
  const home = await waitFor((s) => s.secondLife && s.secondLife.status === 'home' && s.secondLife.returns.length > 0, '归来');
  const ret = home.secondLife.latestReturn;
  assert.equal(home.secondLife.away, false);
  assert.equal(home.secondLife.meta.trips >= 1, true);
  assert.equal(ret.seen, false, '刚归来是没拆的包裹');
  assert.ok(ret.keepsake && ret.keepsake.id, '物件在归来时已入库');
  assert.ok(home.secondLife.keepsakes.some((k) => k.id === ret.keepsake.id));
  assert.ok(home.secondLife.visited.length >= 1);
  assert.equal(home.travel.trip.status === 'away', false, '归来后 presence 不能还挂着 away');

  const beforeCount = home.secondLife.returns.length;
  await sleep(1300);
  const again = await get('/sharkpig-games/state');
  assert.equal(again.secondLife.returns.length, beforeCount, '未看归来不能重复结算');

  const see = await post('/sharkpig-games/life/see', { id: ret.id });
  assert.equal(see.status, 200);
  assert.equal(see.body.secondLife.latestReturn.seen, true);
  assert.ok(see.body.secondLife.keepsakes.some((k) => k.id === ret.keepsake.id), '看见不等于才发奖');

  const shelf = await post('/sharkpig-games/life/shelf', { id: ret.keepsake.id });
  assert.equal(shelf.status, 200);
  assert.ok(shelf.body.secondLife.shelf.some((k) => k.id === ret.keepsake.id));

  const voice = await post('/sharkpig-games/life/voice', { id: ret.id });
  assert.equal(voice.status, 200);
  assert.equal(voice.body.ok, true);
  const latest = voice.body.secondLife.returns.find((r) => r.id === ret.id);
  assert.equal(latest.voicePending, false, '一次尝试后就关闭，避免 UI 重试');
  const voice2 = await post('/sharkpig-games/life/voice', { id: ret.id });
  assert.equal(voice2.status, 200);
});

test('/life/tick 极轻量且无归期；/life/art 只服务 V3 安全文件名', async () => {
  const t = await get('/sharkpig-games/life/tick');
  assert.equal(t.ok, true);
  assert.equal(typeof t.away, 'boolean');
  assert.equal(hasKeyDeep(t, 'remainMs'), false);
  assert.equal(hasKeyDeep(t, 'due'), false);

  const art = await fetch(host.url + '/sharkpig-games/life/art/friend-grandma.jpg');
  assert.equal(art.status, 200);
  assert.match(art.headers.get('content-type') || '', /image\/jpeg/);
  for (const bad of ['../state', 'friend-grandma.png', 'no-such.jpg', 'friend-grandma%2F..%2Fstate']) {
    const r = await fetch(host.url + '/sharkpig-games/life/art/' + bad);
    assert.equal(r.status, 404, '应拒绝：' + bad);
  }
});
