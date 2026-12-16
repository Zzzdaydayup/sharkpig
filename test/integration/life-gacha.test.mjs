/**
 * Travel V3.1 旅行邮局（抽卡）集成测试。
 *
 * 只验 HTTP/存档/持久化/迁移接线；抽卡概率、保底、卡池规则在 test/core/second-life-gacha.test.mjs。
 * 一个进程一个独立 DSH_HOME，绝不碰真实存档。
 *
 * 重点：
 *   · POST /life/gacha 不需要 x-dsh-games-dev 头（正式用户操作）；
 *   · 成功 = 200 完整快照（与 /state 同结构）+ 顶层 pull；单抽/十连扣邮票据实入账；
 *   · 余额不足 400 no-stamps、非法 count 400 bad-count：不扣邮票、不改卡册/抽数、不落盘；
 *   · /state.secondLife.gacha 含 132 张 catalog（V3.2：100 城 + 16 旅伴 + 16 纪念）、featured、owned、rules；/life/tick 仍轻量；
 *   · 持久化往返不重复送起始 10 张；旧档无 gacha → 首次迁移送 10；已有 gacha（0 张）不重送。
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHost } from '../../standalone/create-host.mjs';

const dataHome = mkdtempSync(join(tmpdir(), 'spg-gacha-'));
const host = await createHost({ port: 0, dataHome, runtime: 'off' });
const SAVE = join(dataHome, 'dsh-pet', 'sharkpig-games.json');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const get = async (p) => {
  const r = await fetch(host.url + p);
  assert.equal(r.status, 200, 'GET ' + p);
  return r.json();
};
/** 默认不发 dev 头：/life/gacha 等正式用户操作必须无需 dev 头可用。 */
const post = async (p, body, { dev = false } = {}) => {
  const headers = { 'content-type': 'application/json' };
  if (dev) headers['x-dsh-games-dev'] = '1';
  const r = await fetch(host.url + p, { method: 'POST', headers, body: JSON.stringify(body ?? {}) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const readSave = () => JSON.parse(readFileSync(SAVE, 'utf8'));
const patchSave = (fn) => {
  const saved = readSave();
  fn(saved);
  writeFileSync(SAVE, JSON.stringify(saved));
};
/** /reload 是调试接口，需要 dev 头（与 /life/gacha 无关）。 */
const reload = async () => {
  const r = await post('/sharkpig-games/reload', {}, { dev: true });
  assert.equal(r.status, 200, 'reload');
  return r.body;
};
/** 直接改存档里的 gacha 再 reload（模拟已有存档 / 补齐邮票）。 */
const setGacha = async (fn) => {
  patchSave((saved) => {
    if (!saved.secondLife || typeof saved.secondLife !== 'object') saved.secondLife = {};
    if (!saved.secondLife.gacha || typeof saved.secondLife.gacha !== 'object') {
      saved.secondLife.gacha = { stamps: 0, pulls: 0, srPity: 0, ssrPity: 0, guaranteed: false, cards: {} };
    }
    fn(saved.secondLife.gacha, saved);
  });
  await reload();
};
const gachaOf = async () => (await get('/sharkpig-games/state')).secondLife.gacha;

const hasKeyDeep = (obj, key) => {
  if (!obj || typeof obj !== 'object') return false;
  if (Object.prototype.hasOwnProperty.call(obj, key)) return true;
  return Object.values(obj).some((v) => hasKeyDeep(v, key));
};

const PULL_KEYS = ['count', 'featuredId', 'gained', 'guaranteed', 'results', 'spent', 'srPity', 'ssrPity', 'stampsAfter'];
const RESULT_KEYS = ['cardId', 'dupStamps', 'featured', 'isNew', 'rarity'];
const RULES = {
  rates: { SSR: 3, SR: 17, R: 80 },
  costs: { single: 1, ten: 10 },
  srPity: 10,
  ssrPity: 60,
  beginnerSSR: 10,
  dupStamps: { R: 1, SR: 3, SSR: 10 },
  tripStamps: 10,
  welcomeStamps: 10,
};
const DUP = { R: 1, SR: 3, SSR: 10 };

/** 校验一次 HTTP 抽卡成功响应：快照 + pull 结构与账目守恒（不假设具体抽到哪张）。 */
function assertGachaResponse(res, { count, before, catalogIds }) {
  assert.equal(res.status, 200, 'POST /life/gacha 应 200');
  const body = res.body;
  assert.ok(body && typeof body === 'object');
  assert.ok(body.pull && typeof body.pull === 'object', '成功响应必须带顶层 pull');
  assert.ok(body.secondLife && typeof body.secondLife === 'object', '成功响应必须带完整快照');
  // 与 /state 同结构：快照关键顶层字段都在
  for (const k of ['catalog', 'inventory', 'travel', 'settings', 'secondLife', 'canteen']) {
    assert.ok(Object.prototype.hasOwnProperty.call(body, k), '抽卡响应应是完整快照（缺 ' + k + '）');
  }
  const pull = body.pull;
  assert.deepEqual(Object.keys(pull).sort(), [...PULL_KEYS].sort(), 'pull 字段严格符合 §4.5');
  assert.equal(pull.count, count);
  assert.equal(pull.spent, count === 1 ? 1 : 10);
  assert.ok(Array.isArray(pull.results) && pull.results.length === count);
  let dupSum = 0;
  for (const r of pull.results) {
    assert.deepEqual(Object.keys(r).sort(), [...RESULT_KEYS].sort());
    assert.ok(catalogIds.has(r.cardId), '结果卡必须在 catalog 里: ' + r.cardId);
    assert.ok(['SSR', 'SR', 'R'].includes(r.rarity));
    assert.equal(r.dupStamps, r.isNew ? 0 : DUP[r.rarity], '新卡不换；重复按稀有度换邮票');
    assert.equal(r.featured, r.cardId === pull.featuredId, 'featured 只表示当期远方');
    dupSum += r.dupStamps;
  }
  assert.equal(pull.gained, dupSum);
  assert.equal(pull.stampsAfter, before.stamps - pull.spent + dupSum, '账目守恒');
  assert.ok(pull.stampsAfter >= 0 && pull.stampsAfter <= 9999);
  assert.ok(Number.isInteger(pull.srPity) && pull.srPity >= 0 && pull.srPity <= 9);
  assert.ok(Number.isInteger(pull.ssrPity) && pull.ssrPity >= 0 && pull.ssrPity <= 59);
  assert.equal(typeof pull.guaranteed, 'boolean');

  const g = body.secondLife.gacha;
  assert.equal(g.stamps, pull.stampsAfter, '快照里的邮票 = pull.stampsAfter');
  assert.equal(g.pulls, before.pulls + count, 'pulls 累计 +count');
  assert.equal(g.srPity, pull.srPity, '快照 srPity = pull.srPity（抽完后）');
  assert.equal(g.ssrPity, pull.ssrPity, '快照 ssrPity = pull.ssrPity（抽完后）');
  assert.equal(g.guaranteed, pull.guaranteed, '快照 guaranteed = pull.guaranteed（抽完后）');
  assert.equal(g.featuredId, g.featured.id);
  assert.ok(catalogIds.has(pull.featuredId), 'featuredId 必须是 catalog 里的 SSR 远方卡');
  assert.equal(g.catalog.length, 132, 'catalog 132 张（V3.2）');
  assert.equal(g.catalog.filter((c) => c.rarity === 'SSR').length, 12);
  assert.equal(g.catalog.filter((c) => c.rarity === 'SR').length, 38);
  assert.equal(g.catalog.filter((c) => c.rarity === 'R').length, 82);
  assert.equal(g.catalog.filter((c) => c.kind === 'city').length, 100);
  assert.equal(g.catalog.filter((c) => c.kind === 'friend').length, 16);
  assert.equal(g.catalog.filter((c) => c.kind === 'object').length, 16);
  assert.equal(g.ownedCount, Object.keys(g.owned).length);
  assert.ok(Object.keys(g.owned).length >= Object.keys(before.owned).length, '卡册只增不减');
  // 快照不应含内部字段
  for (const bad of ['dest', 'detail', 'trip', 'dueAt', 'remainMs', 'remainingMs', 'failChance', 'foodNeed', 'stamina', 'attrs', 'progress', 'seed']) {
    assert.equal(hasKeyDeep(body.secondLife.gacha, bad), false, 'gacha 不应含内部字段 ' + bad);
  }
  return pull;
}

after(async () => {
  await host.close();
  rmSync(dataHome, { recursive: true, force: true });
});

/* ── 1. 新档 /state：gacha 投影与 132 张 catalog；/life/tick 仍轻量 ────────── */

test('新档 /state.secondLife.gacha：起始 10 张、132 张 catalog（SSR 12/SR 38/R 82；城市 100/旅伴 16/纪念 16）、完整图片 URL、rules；/life/tick 不含邮局', async () => {
  const s = await get('/sharkpig-games/state');
  const g = s.secondLife.gacha;
  assert.ok(g && typeof g === 'object', '/state.secondLife 必须带 gacha 投影');
  assert.equal(g.stamps, 10, '新档起始 10 张邮票');
  assert.equal(g.pulls, 0);
  assert.equal(g.srPity, 0);
  assert.equal(g.ssrPity, 0);
  assert.equal(g.guaranteed, false);
  assert.equal(g.ownedCount, 0);
  assert.deepEqual(g.owned, {});
  assert.deepEqual(g.rules, RULES, 'rules 严格符合 §4.5 + V3.2 beginnerSSR');
  assert.equal(g.catalog.length, 132, 'catalog 132 张（V3.2）');
  assert.equal(g.catalog.filter((c) => c.rarity === 'SSR').length, 12);
  assert.equal(g.catalog.filter((c) => c.rarity === 'SR').length, 38);
  assert.equal(g.catalog.filter((c) => c.rarity === 'R').length, 82);
  assert.equal(g.catalog.filter((c) => c.kind === 'city').length, 100, '100 城全部入池');
  assert.equal(g.catalog.filter((c) => c.kind === 'friend').length, 16);
  assert.equal(g.catalog.filter((c) => c.kind === 'object').length, 16);
  // 卡种与稀有度分开：SR = 22 城市 + 16 旅伴；R = 66 城市 + 16 纪念；SSR 只 12 城
  assert.equal(g.catalog.filter((c) => c.kind === 'city' && c.rarity === 'SSR').length, 12);
  assert.equal(g.catalog.filter((c) => c.kind === 'city' && c.rarity === 'SR').length, 22);
  assert.equal(g.catalog.filter((c) => c.kind === 'city' && c.rarity === 'R').length, 66);
  assert.equal(g.catalog.filter((c) => c.kind === 'friend' && c.rarity === 'SR').length, 16);
  assert.equal(g.catalog.filter((c) => c.kind === 'object' && c.rarity === 'R').length, 16);
  assert.equal(new Set(g.catalog.map((c) => c.id)).size, 132, '卡 ID 不重复');
  assert.equal(new Set(g.catalog.filter((c) => c.kind === 'city').map((c) => c.id)).size, 100, '100 个城市卡 ID 不重复');
  assert.ok(g.catalog.every((c) => c.id.startsWith('city:') || c.id.startsWith('friend:') || c.id.startsWith('object:')));
  assert.equal(g.featuredId, g.featured.id);
  assert.equal(g.featured.rarity, 'SSR');
  assert.equal(g.featured.kind, 'city');
  assert.deepEqual(g.featured, g.catalog.find((c) => c.id === g.featuredId));
  for (const c of g.catalog) {
    assert.deepEqual(Object.keys(c).sort(), ['id', 'image', 'kind', 'line', 'name', 'rarity', 'sub'].sort());
    assert.ok(c.name && c.sub && c.line);
    if (c.kind === 'city') {
      assert.ok(['SSR', 'SR', 'R'].includes(c.rarity));
      assert.equal(c.image, '/sharkpig-games/travel/photo/' + c.id.slice(5) + '.jpg');
    } else if (c.kind === 'friend') {
      assert.equal(c.rarity, 'SR');
      assert.equal(c.image, '/sharkpig-games/life/art/friend-' + c.id.slice(7) + '.jpg');
    } else {
      assert.equal(c.rarity, 'R');
      assert.equal(c.image, '/sharkpig-games/life/art/object-' + c.id.slice(7) + '.jpg');
    }
  }
  // 没有归期/失败/属性/内部字段泄露（整棵 secondLife）
  for (const bad of ['dest', 'detail', 'trip', 'dueAt', 'remainMs', 'remainingMs', 'failChance', 'foodNeed', 'stamina', 'attrs', 'progress']) {
    assert.equal(hasKeyDeep(s.secondLife, bad), false, 'secondLife 不应泄露 ' + bad);
  }

  // /life/tick 仍然极轻量：只有 {ok, serverNow, dnd, status, away, day}，无邮局/卡册/邮票/归期
  const t = await get('/sharkpig-games/life/tick');
  assert.equal(t.ok, true);
  assert.equal(typeof t.away, 'boolean');
  assert.equal(typeof t.day, 'number');
  assert.equal(JSON.stringify(t).length < 400, true, '/life/tick 保持轻量（<400 字节），实际 ' + JSON.stringify(t).length);
  for (const key of ['gacha', 'catalog', 'stamps', 'owned', 'featuredId', 'rules', 'srPity', 'ssrPity', 'pull', 'remainMs', 'due', 'remainMs']) {
    assert.equal(hasKeyDeep(t, key), false, '/life/tick 不应包含 ' + key);
  }
  // /travel/tick 同样不夹带邮局数据
  const tt = await get('/sharkpig-games/travel/tick');
  for (const key of ['gacha', 'catalog', 'stamps', 'owned', 'featuredId', 'rules', 'pull']) {
    assert.equal(hasKeyDeep(tt, key), false, '/travel/tick 不应包含 ' + key);
  }
});

/* ── 2. 单抽：无 dev 头；扣 1；写卡册；落盘；不改旅行/库存 ─────────────────── */

test('POST /life/gacha 单抽：无需 dev 头、200 快照+pull、扣 1 张、写卡册、落盘且不重送', async () => {
  const beforeState = await get('/sharkpig-games/state');
  const before = beforeState.secondLife.gacha;
  assert.equal(before.stamps, 10, '此时应为起始 10 张');
  const catalogIds = new Set(before.catalog.map((c) => c.id));
  assert.equal(before.pulls, 0);
  assert.equal(before.ownedCount, 0);

  // 故意不带 x-dsh-games-dev：正式用户操作必须可用
  const res = await post('/sharkpig-games/life/gacha', { count: 1 });
  const pull = assertGachaResponse(res, { count: 1, before, catalogIds });
  assert.equal(pull.stampsAfter, 9, '首抽必 NEW → 10 - 1 = 9');
  assert.equal(pull.gained, 0);
  assert.equal(pull.results[0].isNew, true, '新档首抽是新卡');
  assert.equal(pull.results[0].dupStamps, 0);
  assert.equal(pull.srPity, pull.results[0].rarity === 'R' ? 1 : 0);
  assert.equal(pull.ssrPity, pull.results[0].rarity === 'SSR' ? 0 : 1);
  const g = res.body.secondLife.gacha;
  assert.equal(g.stamps, 9);
  assert.equal(g.pulls, 1);
  assert.equal(g.ownedCount, 1);
  assert.equal(g.owned[pull.results[0].cardId], 1);
  assert.deepEqual(g.owned, { [pull.results[0].cardId]: 1 });
  assert.equal(pull.featuredId, g.featuredId, '抽卡与投影同一时刻用同一当期（测试内不跨周）');

  // 抽卡只改 gacha（V5：capsules.stamps 是 gacha.stamps 的镜像，随邮票一起变；其余 capsules 字段不动）：
  // 旅行/篮子/归来/库存/旧旅行字段不变。
  // V6：旧卡整套退役 —— 抽到旧城卡也不再 seed/修改 visited；旧 gacha.cards 数据仍原样保留。
  const strip = (sl) => { const { gacha, capsules, visited, ...rest } = sl; return rest; };
  assert.deepEqual(strip(res.body.secondLife), strip(beforeState.secondLife), '旧 gacha 抽卡不改变旅行/篮子/归来等字段');
  {
    const cardId = pull.results[0].cardId;
    assert.equal(res.body.secondLife.visited.length, beforeState.secondLife.visited.length, 'V6：旧城卡不再 seed visited');
    assert.deepEqual(new Set(res.body.secondLife.visited.map((v) => v.id)), new Set(beforeState.secondLife.visited.map((v) => v.id)), 'visited 与抽前一致（旧卡退役）');
    assert.equal(cardId.startsWith('city:') && res.body.secondLife.visited.some((v) => v.id === cardId.slice(5) && !beforeState.secondLife.visited.some((b) => b.id === v.id)), false, '抽到旧城卡不新增 visited');
    assert.deepEqual(res.body.secondLife.visited, beforeState.secondLife.visited, '已有 visited 原样保留');
  }
  assert.equal(res.body.secondLife.capsules.stamps, res.body.secondLife.gacha.stamps, 'V5：旧 gacha 与 capsules 共享同一罐邮票（镜像同步）');
  assert.deepEqual(res.body.secondLife.capsules.owned, beforeState.secondLife.capsules.owned, '旧 gacha 抽卡不动扭蛋卡册');
  assert.equal(res.body.secondLife.capsules.pulls, beforeState.secondLife.capsules.pulls, '旧 gacha 抽卡不动扭蛋累计抽数/保底');
  assert.equal(res.body.secondLife.capsules.srPity, beforeState.secondLife.capsules.srPity);
  assert.equal(res.body.secondLife.capsules.ssrPity, beforeState.secondLife.capsules.ssrPity);
  assert.equal(res.body.secondLife.clovers, beforeState.secondLife.clovers, '旧 gacha 抽卡不动三叶草');
  assert.deepEqual(res.body.inventory, beforeState.inventory, '抽卡不碰库存');
  assert.deepEqual(res.body.travel, beforeState.travel, '抽卡不碰旧旅行');

  // 落盘：等一拍 persist 后读存档文件
  await sleep(80);
  const saved = readSave();
  assert.equal(saved.secondLife.gacha.stamps, 9, '存档里邮票 = 9');
  assert.equal(saved.secondLife.gacha.pulls, 1);
  assert.deepEqual(saved.secondLife.gacha.cards, g.owned, '存档里卡册 = 快照里的 owned');

  // /state 与 reload 后一致；已有 gacha 不重复送（9 仍是 9，不会变 19）
  const stateAfter = await get('/sharkpig-games/state');
  assert.equal(stateAfter.secondLife.gacha.stamps, 9);
  await reload();
  const reloaded = await gachaOf();
  assert.equal(reloaded.stamps, 9, '重载后不重复送起始 10（9 仍是 9）');
  assert.equal(reloaded.pulls, 1, '累计抽数跨重载延续');
  assert.deepEqual(reloaded.owned, g.owned, '卡册跨重载延续');
});

/* ── 3. 十连：补邮票后扣 10、10 张结果、至少 1 张 SR+、计数/卡册累计、落盘 ── */

test('POST /life/gacha 十连：扣 10、10 张结果且至少 1 张 SR+、重复换邮票、累计抽数/卡册延续、落盘不重送', async () => {
  // 给存档补到 25 张：保留已有 pulls/cards/pity；reload 后验证没有重复送
  await setGacha((g) => { g.stamps = 25; });
  const before = await gachaOf();
  assert.equal(before.stamps, 25, '补到 25 张');
  assert.equal(before.pulls, 1, '之前单抽的累计抽数保留');
  assert.equal(before.ownedCount, 1, '之前单抽的卡保留（已有 gacha 不重复送/不重置）');
  const catalogIds = new Set(before.catalog.map((c) => c.id));
  const prevOwned = { ...before.owned };

  const res = await post('/sharkpig-games/life/gacha', { count: 10 });
  const pull = assertGachaResponse(res, { count: 10, before, catalogIds });
  assert.equal(pull.spent, 10);
  assert.equal(pull.results.length, 10);
  assert.ok(pull.results.some((r) => r.rarity === 'SR' || r.rarity === 'SSR'), '十连至少一张 SR+');
  assert.equal(pull.stampsAfter, 25 - 10 + pull.gained, '25 - 10 + 重复换的邮票');
  assert.equal(res.body.secondLife.gacha.stamps, pull.stampsAfter);
  assert.equal(res.body.secondLife.gacha.pulls, 11, '1 + 10');
  assert.equal(res.body.secondLife.gacha.srPity, pull.srPity);
  assert.equal(res.body.secondLife.gacha.ssrPity, pull.ssrPity);
  assert.equal(res.body.secondLife.gacha.guaranteed, pull.guaranteed);

  // owned：旧卡保留；本次新卡 +1；重复卡累加；isNew 与旧卡册/本十连内先前出现一致
  const g = res.body.secondLife.gacha;
  const expected = { ...prevOwned };
  const seenThisTen = new Set();
  for (const r of pull.results) {
    const isNew = !expected[r.cardId] && !seenThisTen.has(r.cardId);
    assert.equal(r.isNew, isNew, 'isNew 取决于此前是否拥有/本十连是否已出现: ' + r.cardId);
    expected[r.cardId] = (expected[r.cardId] || 0) + 1;
    seenThisTen.add(r.cardId);
  }
  assert.deepEqual(g.owned, expected, 'owned 是旧卡册 + 本十连结果的累加');
  assert.equal(g.ownedCount, Object.keys(expected).length);
  assert.equal(g.ownedCount >= before.ownedCount, true);

  // 落盘 + 重载：不重复送、不重置
  await sleep(80);
  const saved = readSave();
  assert.equal(saved.secondLife.gacha.stamps, pull.stampsAfter);
  assert.equal(saved.secondLife.gacha.pulls, 11);
  assert.deepEqual(saved.secondLife.gacha.cards, g.owned);
  await reload();
  const after = await gachaOf();
  assert.equal(after.stamps, pull.stampsAfter, '重载不重送：25 扣完仍是抽后值');
  assert.equal(after.pulls, 11);
  assert.deepEqual(after.owned, g.owned);
  assert.equal(after.srPity, pull.srPity);
  assert.equal(after.ssrPity, pull.ssrPity);
  assert.equal(after.guaranteed, pull.guaranteed);
});

/* ── 4. 余额不足：400 no-stamps；不扣不改不落盘 ───────────────────────────── */

test('余额不足：400 no-stamps（单抽/十连），不扣邮票、不改卡册/抽数、不落盘；9 张单抽可以、9 张十连不行', async () => {
  // 0 张
  await setGacha((g) => { g.stamps = 0; });
  const zeroBefore = await gachaOf();
  assert.equal(zeroBefore.stamps, 0);
  const zeroSavedBefore = JSON.stringify(readSave().secondLife.gacha);

  let res = await post('/sharkpig-games/life/gacha', { count: 1 });
  assert.equal(res.status, 400, '0 张单抽应 400');
  assert.equal(res.body.ok, false);
  assert.equal(res.body.reason, 'no-stamps');
  assert.equal(res.body.pull, undefined, '失败响应不应带 pull');
  assert.equal(JSON.stringify(await gachaOf()), JSON.stringify(zeroBefore), 'no-stamps 不改状态（邮票/卡册/抽数/计数全不动）');

  res = await post('/sharkpig-games/life/gacha', { count: 10 });
  assert.equal(res.status, 400);
  assert.equal(res.body.ok, false);
  assert.equal(res.body.reason, 'no-stamps');
  assert.equal(JSON.stringify(await gachaOf()), JSON.stringify(zeroBefore), '0 张十连同样不改状态');
  await sleep(80);
  assert.equal(JSON.stringify(readSave().secondLife.gacha), zeroSavedBefore, '失败不落盘脏数据');

  // 9 张：十连 400 no-stamps（差 1 张也不行）；单抽可以（9 → 8/9/...）
  await setGacha((g) => { g.stamps = 9; });
  const nineBefore = await gachaOf();
  assert.equal(nineBefore.stamps, 9);
  res = await post('/sharkpig-games/life/gacha', { count: 10 });
  assert.equal(res.status, 400, '9 张十连应 400');
  assert.equal(res.body.reason, 'no-stamps');
  assert.equal((await gachaOf()).stamps, 9, '9 张十连失败后邮票仍 9');
  assert.equal((await gachaOf()).pulls, nineBefore.pulls, '9 张十连失败后抽数不变');

  const beforeSingle = await gachaOf();
  res = await post('/sharkpig-games/life/gacha', { count: 1 });
  assert.equal(res.status, 200, '9 张单抽应成功');
  const pull = res.body.pull;
  assert.equal(pull.spent, 1);
  assert.equal(pull.stampsAfter, 9 - 1 + pull.gained);
  assert.equal(res.body.secondLife.gacha.stamps, pull.stampsAfter);
  assert.equal(res.body.secondLife.gacha.pulls, beforeSingle.pulls + 1);
});

/* ── 5. 非法 count：400 bad-count；不扣不改；无 dev 头 ─────────────────────── */

test('非法 count：400 bad-count（5/0/11/字符串/缺省/布尔），不扣邮票不改状态；无需 dev 头', async () => {
  await setGacha((g) => { g.stamps = 50; g.pulls = 3; g.srPity = 2; g.ssrPity = 10; g.guaranteed = true; });
  const before = await gachaOf();
  assert.equal(before.stamps, 50);
  const beforeStr = JSON.stringify(before);
  const cases = [
    { count: 5 }, { count: 0 }, { count: 2 }, { count: 11 }, { count: -1 }, { count: 1.5 },
    { count: '10' }, { count: '1' }, { count: null }, { count: true }, { count: false }, { count: [] }, { count: [10] },
    {}, // 缺 count
  ];
  for (const body of cases) {
    const res = await post('/sharkpig-games/life/gacha', body);
    assert.equal(res.status, 400, '非法 count 应 400: ' + JSON.stringify(body));
    assert.equal(res.body.ok, false);
    assert.equal(res.body.reason, 'bad-count', 'reason 应为 bad-count: ' + JSON.stringify(body));
    assert.equal(res.body.pull, undefined);
    assert.equal(JSON.stringify(await gachaOf()), beforeStr, '非法 count 不改状态: ' + JSON.stringify(body));
  }
  // 无 dev 头也拿得到准确的 bad-count（不是 403 dev-only）
  const res = await post('/sharkpig-games/life/gacha', { count: 3 });
  assert.equal(res.status, 400);
  assert.equal(res.body.reason, 'bad-count');
  // 非法 count 不消耗邮票：随后合法单抽仍从 50 扣 1
  const ok = await post('/sharkpig-games/life/gacha', { count: 1 });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.pull.spent, 1);
  assert.equal(ok.body.secondLife.gacha.stamps, 50 - 1 + ok.body.pull.gained);
  assert.equal(ok.body.secondLife.gacha.pulls, 4);
});

/* ── 5b. V3.2 启程保底：新号第一次十连必含 SSR；累计第 10 抽必出 SSR ───────── */

test('V3.2 启程保底：新号第一次十连必含 SSR；累计第 10 抽（pulls=9, ssrPity=9）单抽必 SSR；仍走 50/50 大保底；rules.beginnerSSR=10', async () => {
  // 1) 全新 gacha（pulls=0）→ 一次十连（累计第 1..10 抽）必含至少 1 张 SSR
  await setGacha((g) => {
    g.stamps = 10; g.pulls = 0; g.srPity = 0; g.ssrPity = 0; g.guaranteed = false; g.cards = {};
  });
  await reload();
  const before = await gachaOf();
  assert.equal(before.rules.beginnerSSR, 10, 'rules.beginnerSSR = 10');
  const catalogIds = new Set(before.catalog.map((c) => c.id));
  const res = await post('/sharkpig-games/life/gacha', { count: 10 });
  const pull = assertGachaResponse(res, { count: 10, before, catalogIds });
  const ssrResults = pull.results.filter((r) => r.rarity === 'SSR');
  assert.ok(ssrResults.length >= 1, '新号第一次十连必含至少 1 张 SSR（启程保底）');
  // 前 9 抽无 SSR → 第 10 抽必 SSR
  if (!pull.results.slice(0, 9).some((r) => r.rarity === 'SSR')) {
    assert.equal(pull.results[9].rarity, 'SSR', '前 9 抽无 SSR → 第 10 抽必 SSR');
  }
  // 启程 SSR 仍走 50/50 大保底：最后一次 SSR 歪了 → guaranteed=true；当期 → false
  const lastSsr = ssrResults[ssrResults.length - 1];
  assert.equal(pull.guaranteed, !lastSsr.featured, 'guaranteed 取决于最后一次 SSR 是否当期');
  for (const r of ssrResults) {
    const card = before.catalog.find((c) => c.id === r.cardId);
    assert.ok(card && card.kind === 'city' && card.rarity === 'SSR', 'SSR 只会是 12 深度城之一: ' + r.cardId);
    assert.equal(r.featured, r.cardId === pull.featuredId, 'featured 只表示当期远方');
  }
  assert.equal(res.body.secondLife.gacha.pulls, 10);
  assert.equal(res.body.secondLife.gacha.stamps, pull.stampsAfter);

  // 2) 累计第 10 抽（pulls=9, ssrPity=9，前 9 抽无 SSR）→ 单抽必 SSR（即使基础随机位是 R）
  await setGacha((g) => {
    g.stamps = 10; g.pulls = 9; g.srPity = 0; g.ssrPity = 9; g.guaranteed = false; g.cards = {};
  });
  await reload();
  const before10 = await gachaOf();
  assert.equal(before10.pulls, 9);
  assert.equal(before10.ssrPity, 9);
  const res10 = await post('/sharkpig-games/life/gacha', { count: 1 });
  const pull10 = assertGachaResponse(res10, { count: 1, before: before10, catalogIds });
  assert.equal(pull10.results[0].rarity, 'SSR', '累计第 10 抽（前 9 抽无 SSR）必为 SSR（启程保底）');
  assert.equal(pull10.results[0].isNew, true, '空卡册 → SSR 必 NEW');
  assert.equal(pull10.results[0].dupStamps, 0);
  assert.equal(pull10.ssrPity, 0, 'SSR 后 ssrPity 归零');
  assert.equal(res10.body.secondLife.gacha.pulls, 10);
  assert.equal(res10.body.secondLife.gacha.stamps, 9, '新卡 → 10 - 1 = 9');
  assert.equal(pull10.guaranteed, !pull10.results[0].featured, '启程 SSR 走 50/50 大保底');
  const featCard = before10.catalog.find((c) => c.id === pull10.featuredId);
  assert.ok(featCard && featCard.rarity === 'SSR' && featCard.kind === 'city');
  if (pull10.results[0].featured) assert.equal(pull10.results[0].cardId, pull10.featuredId);
});

/* ── 6. 迁移：旧档无 gacha 送 10；已有 gacha（0 张）不重送；删 secondLife 也安全 ── */

test('迁移：旧档缺 gacha 首次送 10；已有 gacha（0 张）不重送；整段 secondLife 缺失也安全；迁移后可直接抽', async () => {
  // 6.1 旧档：secondLife 存在但没有 gacha 字段 → 首次迁移送 10
  patchSave((saved) => { delete saved.secondLife.gacha; });
  await reload();
  let g = await gachaOf();
  assert.equal(g.stamps, 10, '旧档缺 gacha → 首次迁移送 10');
  assert.equal(g.pulls, 0);
  assert.equal(g.ownedCount, 0);
  assert.deepEqual(g.owned, {});
  assert.equal(g.catalog.length, 132, '旧档迁移后 catalog 也是 132 张');
  // 再 reload 一次仍是 10（不是 20）：不会每次读档都重复送
  await reload();
  g = await gachaOf();
  assert.equal(g.stamps, 10, '再次读档不重复送（仍 10，不是 20）');

  // 6.2 已有 gacha 对象且显式为 0 张 → 不再送，也不覆盖其它字段
  await setGacha((gg) => {
    gg.stamps = 0; gg.pulls = 4; gg.srPity = 2; gg.ssrPity = 10; gg.guaranteed = true;
    gg.cards = { 'object:ticket': 2, 'city:chengdu': 1 };
  });
  await reload();
  g = await gachaOf();
  assert.equal(g.stamps, 0, '已有 gacha（0 张）不重复送');
  assert.equal(g.pulls, 4);
  assert.equal(g.srPity, 2);
  assert.equal(g.ssrPity, 10);
  assert.equal(g.guaranteed, true);
  assert.equal(g.ownedCount, 2);
  assert.deepEqual(g.owned, { 'object:ticket': 2, 'city:chengdu': 1 });
  // 0 张抽不了；补到 10 后可以直接抽，且保留原 pulls/cards/pity
  let res = await post('/sharkpig-games/life/gacha', { count: 1 });
  assert.equal(res.status, 400);
  assert.equal(res.body.reason, 'no-stamps');
  await setGacha((gg) => { gg.stamps = 10; });
  const before = await gachaOf();
  res = await post('/sharkpig-games/life/gacha', { count: 1 });
  assert.equal(res.status, 200);
  assert.equal(res.body.pull.stampsAfter, 10 - 1 + res.body.pull.gained);
  assert.equal(res.body.secondLife.gacha.pulls, 5, '原 pulls=4 → 5');
  assert.ok(res.body.secondLife.gacha.owned['object:ticket'] === 2, '原卡册保留');
  assert.ok(res.body.secondLife.gacha.owned['city:chengdu'] === 1, '原卡册保留');
  assert.ok(res.body.secondLife.gacha.ownedCount >= 2);

  // 6.3 更旧的档：连 secondLife 字段都没有 → 默认状态；gacha 起始 10
  patchSave((saved) => { delete saved.secondLife; });
  await reload();
  const s = await get('/sharkpig-games/state');
  assert.ok(s.secondLife && typeof s.secondLife === 'object', 'secondLife 缺失时由默认状态补齐');
  assert.equal(s.secondLife.gacha.stamps, 10, '无 secondLife 的老档 → 默认 gacha 起始 10');
  assert.equal(s.secondLife.gacha.pulls, 0);
  assert.equal(s.secondLife.gacha.catalog.length, 132);
  assert.equal(s.secondLife.status, 'home');
  // 再读一次仍 10
  await reload();
  assert.equal((await gachaOf()).stamps, 10, '再次读档仍 10（不累积送）');
  // 迁移后立刻可抽（起始 10 张可用）
  const first = await post('/sharkpig-games/life/gacha', { count: 1 });
  assert.equal(first.status, 200);
  assert.equal(first.body.secondLife.gacha.stamps, 10 - 1 + first.body.pull.gained);
});
