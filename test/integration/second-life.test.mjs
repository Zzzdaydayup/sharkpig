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
  // Travel V3.1/V3.2：/state 带旅行邮局投影（起始 10 张邮票、132 张卡、规则）；仍无归期/失败/属性字段
  const gacha = sl.gacha;
  assert.ok(gacha && typeof gacha === 'object', '/state.secondLife 必须带 gacha 投影');
  assert.equal(gacha.stamps, 10, '新档起始 10 张邮票');
  assert.equal(gacha.pulls, 0);
  assert.equal(gacha.srPity, 0);
  assert.equal(gacha.ssrPity, 0);
  assert.equal(gacha.guaranteed, false);
  assert.equal(gacha.ownedCount, 0);
  assert.deepEqual(gacha.owned, {});
  assert.equal(gacha.catalog.length, 132, 'catalog 132 张（V3.2）');
  assert.equal(gacha.catalog.filter((c) => c.rarity === 'SSR').length, 12);
  assert.equal(gacha.catalog.filter((c) => c.rarity === 'SR').length, 38);
  assert.equal(gacha.catalog.filter((c) => c.rarity === 'R').length, 82);
  // 卡种与稀有度分开：城市 100 / 旅伴 16 / 纪念 16；SR 里 22 城市 + 16 旅伴，R 里 66 城市 + 16 纪念
  assert.equal(gacha.catalog.filter((c) => c.kind === 'city').length, 100, '100 城全部入池');
  assert.equal(gacha.catalog.filter((c) => c.kind === 'friend').length, 16);
  assert.equal(gacha.catalog.filter((c) => c.kind === 'object').length, 16);
  assert.equal(gacha.catalog.filter((c) => c.kind === 'city' && c.rarity === 'SSR').length, 12);
  assert.equal(gacha.catalog.filter((c) => c.kind === 'city' && c.rarity === 'SR').length, 22);
  assert.equal(gacha.catalog.filter((c) => c.kind === 'city' && c.rarity === 'R').length, 66);
  assert.equal(gacha.catalog.filter((c) => c.kind === 'friend' && c.rarity === 'SR').length, 16);
  assert.equal(gacha.catalog.filter((c) => c.kind === 'object' && c.rarity === 'R').length, 16);
  // 100 个城市卡 ID 不重复（city:<id>）
  assert.equal(new Set(gacha.catalog.filter((c) => c.kind === 'city').map((c) => c.id)).size, 100);
  assert.equal(gacha.featured.id, gacha.featuredId);
  assert.equal(gacha.featured.rarity, 'SSR');
  assert.equal(gacha.featured.kind, 'city');
  assert.deepEqual(gacha.rules, {
    rates: { SSR: 3, SR: 17, R: 80 }, costs: { single: 1, ten: 10 },
    srPity: 10, ssrPity: 60, beginnerSSR: 10, dupStamps: { R: 1, SR: 3, SSR: 10 },
    tripStamps: 10, welcomeStamps: 10,
  });
  for (const key of ['dest', 'detail', 'trip', 'dueAt', 'remainMs', 'remainingMs', 'failChance', 'foodNeed', 'stamina', 'attrs', 'progress']) {
    assert.equal(hasKeyDeep(gacha, key), false, 'gacha 不应泄露内部字段 ' + key);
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
  // Travel V6：无每趟 +10；邮票只按明信片首次收录新卡（R1/SR2/SSR3）；新档 album 空 → 全是新卡
  const albumStamps = home.secondLife.album.cards.reduce((n, c) => n + ({ R: 1, SR: 2, SSR: 3 }[c.rarity] || 0), 0);
  const expectedStamps = 10 + albumStamps;
  assert.ok(albumStamps > 0, '归来生成明信片首次收录 → 有邮票收入');
  assert.equal(home.secondLife.gacha.stamps, expectedStamps, 'V6：起始 10 + 首次收录新卡邮票（不再 +10）');
  assert.ok(expectedStamps < 20, '验证没有旧 +10（首趟最多主城+同行+纪念物）');
  assert.equal(home.secondLife.gacha.pulls, 0);
  assert.equal(ret.seen, false, '刚归来是没拆的包裹');
  assert.ok(ret.keepsake && ret.keepsake.id, '物件在归来时已入库');
  assert.ok(home.secondLife.keepsakes.some((k) => k.id === ret.keepsake.id));
  assert.ok(home.secondLife.visited.length >= 1);
  assert.equal(home.travel.trip.status === 'away', false, '归来后 presence 不能还挂着 away');

  const beforeCount = home.secondLife.returns.length;
  await sleep(1300);
  const again = await get('/sharkpig-games/state');
  assert.equal(again.secondLife.returns.length, beforeCount, '未看归来不能重复结算');
  assert.equal(again.secondLife.gacha.stamps, expectedStamps, '未看/再 tick 不会重复加邮票');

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
  // Travel V3.1：/life/tick 仍只回存在感；不夹带邮局/卡册/邮票/卡面
  assert.equal(JSON.stringify(t).length < 400, true, '/life/tick 应保持轻量（<400 字节）: ' + JSON.stringify(t).length);
  for (const key of ['gacha', 'catalog', 'stamps', 'owned', 'featuredId', 'rules', 'srPity', 'ssrPity', 'pull']) {
    assert.equal(hasKeyDeep(t, key), false, '/life/tick 不应包含 ' + key);
  }

  const art = await fetch(host.url + '/sharkpig-games/life/art/friend-grandma.jpg');
  assert.equal(art.status, 200);
  assert.match(art.headers.get('content-type') || '', /image\/jpeg/);
  // V3.1 修复：v3 素材文件名大量带下划线（friend-tram_cat / friend-spice_seller / object-toy_cat …），
  // 白名单必须放行 `_`，否则这些图 404、十连/邮册只能退回 emoji。
  for (const name of [
    'friend-tram_cat.jpg', 'friend-spice_seller.jpg', 'friend-ferry_clerk.jpg', 'friend-dock_fisher.jpg',
    'friend-market_auntie.jpg', 'friend-bookstore_owner.jpg', 'friend-lima_fisher.jpg', 'friend-beach_vendor.jpg',
    'friend-ferry_captain.jpg', 'friend-station_cat.jpg', 'friend-little_dog.jpg', 'friend-old_traveler.jpg',
    'object-toy_cat.jpg', 'object-bus_ticket.jpg', 'object-pressed_leaf.jpg', 'object-chipped_cup.jpg',
    'object-paper_bag.jpg', 'object-map_scrap.jpg', 'scene-post.jpg',
  ]) {
    const r = await fetch(host.url + '/sharkpig-games/life/art/' + name);
    assert.equal(r.status, 200, '带下划线的 v3 素材必须可服务：' + name);
    assert.match(r.headers.get('content-type') || '', /image\/(jpeg|png)/, '必须是图片：' + name);
    const buf = Buffer.from(await r.arrayBuffer());
    assert.ok(buf.length > 1000, '图片内容不应为空：' + name);
  }
  // 全部 132 张卡的主视觉都能取到（100 城照片走 /travel/photo，朋友/物件走 /life/art）；
  // 即 100 张城市照片全部存在且可服务。
  {
    const gacha = (await get('/sharkpig-games/state')).secondLife.gacha;
    assert.equal(gacha.catalog.length, 132, 'catalog 132 张');
    const cityCards = gacha.catalog.filter((c) => c.kind === 'city');
    assert.equal(cityCards.length, 100, '100 张城市卡');
    for (const c of gacha.catalog) {
      const r = await fetch(host.url + c.image);
      assert.equal(r.status, 200, '卡面图应可访问：' + c.image);
      assert.match(r.headers.get('content-type') || '', /image\/(jpeg|png)/, '卡面图应是图片：' + c.image);
      await r.arrayBuffer();
    }
    for (const c of cityCards) {
      assert.equal(c.image, '/sharkpig-games/travel/photo/' + c.id.slice('city:'.length) + '.jpg');
    }
  }
  // 路径穿越 / 非法文件名仍 404（允许 `_` 不等于放开目录）
  for (const bad of [
    '../state', '..%2Fstate', 'friend-grandma.png', 'no-such.jpg', 'friend-grandma%2F..%2Fstate',
    'friend-tram_cat.jpg%2F..%2Fstate', '..%2F..%2Fpackage.json', 'friend/spice_seller.jpg',
    'friend-grandma.jpg/..', 'FRIEND-GRANDMA.JPG', '.jpg', 'friend-spice_seller.jpeg%00.png',
  ]) {
    const r = await fetch(host.url + '/sharkpig-games/life/art/' + bad);
    assert.equal(r.status, 404, '应拒绝：' + bad);
  }
});
