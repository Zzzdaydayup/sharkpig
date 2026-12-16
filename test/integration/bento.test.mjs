/**
 * Travel V5.2 寄便当 集成测试。
 *
 * 覆盖 HTTP/存档/调度/归来结算接线：
 *   · /feed 在 away（secondLife away 或 legacy travel away）时立即拒绝：不扣库存、不改数值、不写 feedCounts/事件、不播动画；
 *   · POST /bento：not-away / bad-bento / out-of-stock / already-sent；按库存扣料、写 canteen.bento（tripId/keys/sentAt/gains）、
 *     不扣饭票、不发邮票/食材/任务、不触发 questEvent('feed')、不写 feedCounts；
 *   · away→home 归来（调度 tick）：无便当保底 50；有便当先保底 50 再加全额（封顶 100）；写 bentoReceipt（城市/食物名/applied），
 *     清 bento；与 secondLife 写回共用一次 persist；除了 secondLife 既有归来 +10 邮票没有任何额外奖励；
 *   · 旧存档 canteen 没有 bento 字段也安全；/state canteen 自动带 bento/bentoReceipt。
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHost } from '../../standalone/create-host.mjs';

const dataHome = mkdtempSync(join(tmpdir(), 'spg-bento-'));
const host = await createHost({ port: 0, dataHome, runtime: 'off' });
const SAVE = join(dataHome, 'dsh-pet', 'sharkpig-games.json');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const HOUR = 60 * 60 * 1000;

const get = async (p) => {
  const r = await fetch(host.url + p);
  assert.equal(r.status, 200, 'GET ' + p);
  return r.json();
};
/** 默认不发 dev 头：/bento、/feed 是正式用户操作。 */
const post = async (p, body, { dev = false, rawBody } = {}) => {
  const headers = { 'content-type': 'application/json' };
  if (dev) headers['x-dsh-games-dev'] = '1';
  const r = await fetch(host.url + p, {
    method: 'POST',
    headers,
    body: rawBody !== undefined ? rawBody : JSON.stringify(body ?? {}),
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const readSave = () => JSON.parse(readFileSync(SAVE, 'utf8'));
const patchSave = (fn) => {
  const saved = readSave();
  fn(saved);
  writeFileSync(SAVE, JSON.stringify(saved));
};
const reload = async () => {
  const r = await post('/sharkpig-games/reload', {}, { dev: true });
  assert.equal(r.status, 200, 'reload');
  return r.body;
};
const waitFor = async (check, label, tries = 48) => {
  for (let i = 0; i < tries; i++) {
    const s = await get('/sharkpig-games/state');
    if (check(s)) return s;
    await sleep(250);
  }
  throw new Error('等待超时：' + label);
};
const ensureSave = async () => {
  for (let i = 0; i < 40 && !existsSync(SAVE); i++) await sleep(100);
  if (!existsSync(SAVE)) {
    const r = await post('/sharkpig-games/life/clover');
    assert.equal(r.status, 200, 'ensureSave fallback clover');
    await sleep(50);
  }
  assert.equal(existsSync(SAVE), true, '存档文件应存在');
};

/** 当前 state（从存档读）的关键"无奖励"切片快照。 */
function rewardSlices(saved) {
  return {
    tokens: saved.canteen && saved.canteen.tokens,
    feedCounts: JSON.parse(JSON.stringify(saved.feedCounts || {})),
    events: JSON.parse(JSON.stringify(saved.events || [])),
    quests: JSON.parse(JSON.stringify(saved.quests || {})),
    inventory: JSON.parse(JSON.stringify(saved.inventory || {})),
    stamps: saved.secondLife.gacha.stamps,
    gachaCards: JSON.parse(JSON.stringify(saved.secondLife.gacha.cards || {})),
    gachaPulls: saved.secondLife.gacha.pulls,
    capsules: JSON.parse(JSON.stringify(saved.secondLife.capsules || {})),
    clovers: saved.secondLife.clovers,
  };
}

/** 让当前存档进入"出门在途"：away + trip(startedAt 在 2 小时前，dueAt 在 6 小时后)；canteen/库存可控。 */
async function setAway({ startedAt, cityId = 'chengdu', satiety = 20, thirst = 10, tokens = 2, inventory, clearBento = true, receipt } = {}) {
  await ensureSave();
  const start = startedAt ?? Date.now() - 2 * HOUR;
  patchSave((saved) => {
    const sl = saved.secondLife;
    sl.status = 'away';
    sl.awaySince = start;
    sl.trip = { cityId, startedAt: start, dueAt: Date.now() + 6 * HOUR, stage: 1, seed: 'bento-int-' + start };
    sl.nextEligibleAt = 0;
    sl.returns = [];
    saved.canteen = {
      ...(saved.canteen || {}),
      satiety,
      thirst,
      lastDecayAt: Date.now(),
      tokens,
      bento: null,
      bentoReceipt: clearBento ? null : (receipt || null),
    };
    if (inventory) saved.inventory = inventory;
    saved.feedCounts = {};
    saved.events = [];
  });
  await reload();
  return { tripId: String(start), startedAt: start };
}

after(async () => {
  await host.close();
  rmSync(dataHome, { recursive: true, force: true });
});

/* ── 1. 新档：/state canteen 形状；旧档无 bento 字段安全 ───────────────────── */

test('新档 /state：canteen 自动 spread；旧档无 bento/bentoReceipt 字段也安全（null/undefined 都不崩）', async () => {
  const s = await get('/sharkpig-games/state');
  assert.equal(s.phase, 'idle');
  assert.ok(s.canteen && typeof s.canteen === 'object');
  assert.equal(typeof s.canteen.satiety, 'number');
  assert.equal(typeof s.canteen.thirst, 'number');
  assert.equal(typeof s.secondLife.status, 'string');
  assert.equal(typeof s.inventory, 'object');
  // 新档默认 state.canteen 没有 bento 字段（lib/save.js 未改）；spread 原样 → undefined；前端/后端都应安全
  assert.equal(s.canteen.bento === undefined || s.canteen.bento === null, true);
  assert.equal(s.canteen.bentoReceipt === undefined || s.canteen.bentoReceipt === null, true);
  await ensureSave();
  // 显式删掉旧档里的 bento/bentoReceipt（旧档没有这两个字段）→ reload 后仍安全
  patchSave((saved) => { delete saved.canteen.bento; delete saved.canteen.bentoReceipt; });
  await reload();
  const s2 = await get('/sharkpig-games/state');
  assert.equal(s2.canteen.bento === undefined || s2.canteen.bento === null, true);
  assert.equal(typeof s2.canteen.satiety, 'number');
  assert.equal(typeof s2.canteen.thirst, 'number');
});

/* ── 2. /feed away 立即拒绝（不改库存/数值/feedCounts/事件/不播动画）────────── */

test('POST /feed：secondLife away 时立即 200 {ok:false, reason:"away"}；不扣库存、不改饱食/水分、不写 feedCounts/事件、不发邮票', async () => {
  await setAway({ inventory: { 'snack.corn': 3, 'drink.tea': 2, 'snack.noodle': 1 } });
  assert.equal((await get('/sharkpig-games/state')).secondLife.status, 'away');
  await sleep(80);
  const before = readSave();
  const beforeSlices = rewardSlices(before);
  const beforeCanteen = { satiety: before.canteen.satiety, thirst: before.canteen.thirst, tokens: before.canteen.tokens };

  let res = await post('/sharkpig-games/feed', { key: 'snack.corn' });
  assert.equal(res.status, 200, 'away 拒绝沿用 /feed 的 200 业务失败风格');
  assert.equal(res.body.ok, false);
  assert.equal(res.body.reason, 'away', 'reason 必须是 away');
  assert.equal(res.body.fed, undefined, '不应假装喂成功');
  await sleep(200);
  // 快照/存档都不变
  const stateAfter = await get('/sharkpig-games/state');
  assert.deepEqual(stateAfter.inventory, before.inventory, '不扣库存');
  assert.equal(stateAfter.canteen.satiety, beforeCanteen.satiety, '饱食不变');
  assert.equal(stateAfter.canteen.thirst, beforeCanteen.thirst, '水分不变');
  assert.equal(stateAfter.canteen.tokens, beforeCanteen.tokens);
  assert.equal(stateAfter.secondLife.status, 'away');
  await sleep(80);
  const after = readSave();
  const afterSlices = rewardSlices(after);
  assert.deepEqual(afterSlices, beforeSlices, 'feed away 不改库存/数值/feedCounts/事件/邮票/任务/胶囊/三叶草');

  // 连点/不同 key 也一样拒绝
  res = await post('/sharkpig-games/feed', { key: 'drink.tea', mode: 'place', x: 0.5, y: 0.5 });
  assert.equal(res.status, 200);
  assert.equal(res.body.ok, false);
  assert.equal(res.body.reason, 'away');
  assert.deepEqual((await get('/sharkpig-games/state')).inventory, before.inventory);
});

/* ── 3. POST /bento 失败分支：not-away / bad-bento / out-of-stock ────────────── */

test('POST /bento 失败不扣料：bad-bento（空/4件/未知/非数组/非对象 body）、out-of-stock（同 key 按次数）；not-away 在家里拒绝', async () => {
  // 先做 home → not-away（此刻应还 home；若调度把它送出门了就等不了，直接 patch 回 home）
  await ensureSave();
  patchSave((saved) => {
    const sl = saved.secondLife;
    sl.status = 'home'; sl.trip = null; sl.awaySince = 0; sl.nextEligibleAt = Date.now() + HOUR;
    saved.canteen = { ...(saved.canteen || {}), satiety: 20, thirst: 10, tokens: 2, bento: null, bentoReceipt: null };
    saved.inventory = { 'snack.corn': 3, 'drink.tea': 2 };
  });
  await reload();
  let res = await post('/sharkpig-games/bento', { keys: ['snack.corn'] });
  assert.equal(res.status, 200);
  assert.equal(res.body.ok, false);
  assert.equal(res.body.reason, 'not-away', '在家 → not-away');
  assert.deepEqual((await get('/sharkpig-games/state')).inventory, { 'snack.corn': 3, 'drink.tea': 2 }, 'not-away 不扣料');
  assert.equal(readSave().canteen.bento, null);

  // 出门（away + 空 bento）
  await setAway({ inventory: { 'snack.corn': 3, 'drink.tea': 2, 'snack.noodle': 1 } });
  const before = readSave();
  const beforeSlices = rewardSlices(before);
  // bad-bento：格式/内容不合法
  for (const body of [{}, { keys: [] }, { keys: ['snack.corn', 'snack.corn', 'snack.corn', 'snack.corn'] }, { keys: ['nope'] }, { keys: 'snack.corn' }, { keys: ['snack.corn', 42] }, { keys: ['snack.corn', null] }, { keys: [{}] }]) {
    res = await post('/sharkpig-games/bento', body);
    assert.equal(res.status, 200, '业务失败 200: ' + JSON.stringify(body));
    assert.equal(res.body.ok, false);
    assert.equal(res.body.reason, 'bad-bento', '应 bad-bento: ' + JSON.stringify(body));
    assert.equal(res.body.bento, undefined);
  }
  // 非对象 JSON body → 400 bad-request
  res = await post('/sharkpig-games/bento', null, { rawBody: '[]' });
  assert.equal(res.status, 400);
  assert.equal(res.body.reason, 'bad-request');
  // out-of-stock：按同 key 出现次数核库存（corn 3/tea 2/noodle 1）
  for (const keys of [['snack.corn', 'snack.corn', 'snack.corn', 'snack.corn'], ['drink.tea', 'drink.tea', 'drink.tea'], ['snack.noodle', 'snack.noodle'], ['snack.corn', 'snack.noodle', 'snack.noodle']]) {
    res = await post('/sharkpig-games/bento', { keys });
    if (keys.length > 3) { assert.equal(res.body.reason, 'bad-bento'); continue; }
    assert.equal(res.status, 200);
    assert.equal(res.body.ok, false);
    assert.equal(res.body.reason, 'out-of-stock', '库存不足: ' + JSON.stringify(keys));
  }
  // 全部失败后：库存/bento/其它切片完全不变，且未落盘脏数据
  await sleep(80);
  const after = readSave();
  assert.deepEqual(after.inventory, before.inventory, '失败不扣库存');
  assert.equal(after.canteen.bento, null, '失败不写 bento');
  assert.equal(after.canteen.bentoReceipt, null);
  assert.deepEqual(rewardSlices(after), beforeSlices, '失败不改任何切片（票/邮票/事件/任务等）');
});

/* ── 4. POST /bento 成功：扣库存、写 bento、一趟一份、不发奖励、落盘 ───────── */

test('POST /bento 成功：2 件 corn + 1 件 tea → 扣库存、bento{tripId,keys,sentAt,gains:62/44}、already-sent；不发邮票/饭票/任务/事件；落盘且重载保留', async () => {
  const setup = await setAway({ startedAt: Date.now() - 2 * HOUR, inventory: { 'snack.corn': 3, 'drink.tea': 2, 'snack.noodle': 1 }, tokens: 2, satiety: 20, thirst: 10 });
  await sleep(80);
  const before = readSave();
  const beforeSlices = rewardSlices(before);

  const res = await post('/sharkpig-games/bento', { keys: ['snack.corn', 'drink.tea', 'snack.corn'] });
  assert.equal(res.status, 200, 'POST /bento 成功 200');
  assert.equal(res.body.ok, true);
  const bento = res.body.bento;
  assert.ok(bento && typeof bento === 'object');
  assert.equal(bento.tripId, setup.tripId, 'tripId = String(trip.startedAt)');
  assert.deepEqual(bento.keys, ['snack.corn', 'drink.tea', 'snack.corn']);
  assert.equal(typeof bento.sentAt, 'number');
  assert.ok(bento.sentAt > 0);
  assert.deepEqual(bento.gains, { food: 62, drink: 44 }, '3 件 feedGain 全额相加（未封顶前）');
  // 快照：canteen.bento 同一份；库存扣减（同 key 多件按次数；扣到 0 删除）；其它字段不动
  assert.deepEqual(res.body.canteen.bento, bento, '快照 canteen.bento');
  assert.equal(res.body.canteen.bentoReceipt === null || res.body.canteen.bentoReceipt === undefined, true);
  assert.deepEqual(res.body.inventory, { 'snack.corn': 1, 'drink.tea': 1, 'snack.noodle': 1 }, 'corn 3-2=1、tea 2-1=1、noodle 保留');
  assert.equal(res.body.canteen.satiety, 20, '寄便当不立刻加饱食（归来才结算）');
  assert.equal(res.body.canteen.thirst, 10);
  assert.equal(res.body.secondLife.status, 'away');
  assert.equal(res.body.secondLife.gacha.stamps, before.secondLife.gacha.stamps, '不发邮票');
  assert.equal(res.body.secondLife.gacha.pulls, before.secondLife.gacha.pulls);
  assert.deepEqual(res.body.secondLife.gacha.owned, before.secondLife.gacha.cards, '旧卡册不动（视图 gacha.owned vs 存档 cards）');
  assert.equal(res.body.secondLife.clovers, before.secondLife.clovers, '三叶草不动');
  assert.equal(res.body.secondLife.capsules.pulls, before.secondLife.capsules.pulls, '扭蛋累计抽数不动');
  assert.deepEqual(res.body.secondLife.capsules.owned, before.secondLife.capsules.owned, '扭蛋卡册不动');
  assert.equal(res.body.secondLife.capsules.stamps, before.secondLife.gacha.stamps, 'capsules.stamps 仍镜像共享邮票');

  // 落盘：等一拍；检查无奖励切片只有库存变了（bento 在 canteen 里）
  await sleep(100);
  const saved = readSave();
  assert.deepEqual(saved.inventory, { 'snack.corn': 1, 'drink.tea': 1, 'snack.noodle': 1 }, '库存已落盘');
  assert.deepEqual(saved.canteen.bento, bento, 'bento 已落盘');
  assert.equal(saved.canteen.bentoReceipt, null);
  const slices = rewardSlices(saved);
  assert.deepEqual(slices.tokens, beforeSlices.tokens, '不扣饭票');
  assert.deepEqual(slices.feedCounts, beforeSlices.feedCounts, '不写 feedCounts / 不触发喂食 quest');
  assert.deepEqual(slices.events, beforeSlices.events, '不写喂食事件/questEvent');
  assert.deepEqual(slices.quests, beforeSlices.quests, '不触发委托');
  assert.deepEqual(slices.gachaCards, beforeSlices.gachaCards);
  assert.equal(slices.stamps, beforeSlices.stamps, '不发邮票');
  assert.equal(slices.gachaPulls, beforeSlices.gachaPulls);
  assert.deepEqual(slices.capsules, beforeSlices.capsules);
  assert.equal(slices.clovers, beforeSlices.clovers);
  assert.equal(saved.canteen.tokens, 2, '饭票 2（<= 上限 2，不被 scheduler 改）');

  // 一趟一份：再来一次（即使换合法 keys/空 keys）→ already-sent；不扣料不改 bento
  const second = await post('/sharkpig-games/bento', { keys: ['snack.noodle'] });
  assert.equal(second.status, 200);
  assert.equal(second.body.ok, false);
  assert.equal(second.body.reason, 'already-sent');
  const secondEmpty = await post('/sharkpig-games/bento', { keys: [] });
  assert.equal(secondEmpty.body.reason, 'already-sent', '已寄出 → 即使 keys 非法也先报 already-sent');
  assert.deepEqual((await get('/sharkpig-games/state')).inventory, { 'snack.corn': 1, 'drink.tea': 1, 'snack.noodle': 1 }, 'already-sent 不扣料');
  assert.deepEqual(readSave().canteen.bento, bento, 'bento 不变');

  // 重载：在途 status away、bento/库存/票都在
  await reload();
  const s = await waitFor((x) => x.secondLife.status === 'away' || x.secondLife.status === 'home', '重载后状态');
  assert.equal(s.secondLife.status, 'away');
  assert.deepEqual(s.canteen.bento, bento, '重载后 bento 保留');
  assert.deepEqual(s.inventory, { 'snack.corn': 1, 'drink.tea': 1, 'snack.noodle': 1 });
  assert.equal(s.canteen.bentoReceipt === null || s.canteen.bentoReceipt === undefined, true);
  assert.equal(s.secondLife.gacha.stamps, before.secondLife.gacha.stamps);
});

/* ── 5. away→home 归来结算：保底 50 + 便当全额（封顶 100）+ 回执 + 不发奖励 ─── */

test('away→home 有便当：调度归来 → 先保底 50 再加全额（100/94）、bentoReceipt（成都/食物名/applied）、清 bento；只多既有归来 +10 邮票，无其它奖励', async () => {
  // 确保当前是出门且已寄便当（接上一测试的状态；重新 setAway + 寄，避免依赖执行顺序）
  await setAway({ startedAt: Date.now() - 2 * HOUR, inventory: { 'snack.corn': 3, 'drink.tea': 2 }, tokens: 2, satiety: 20, thirst: 10 });
  const sent = await post('/sharkpig-games/bento', { keys: ['snack.corn', 'drink.tea', 'snack.corn'] });
  assert.equal(sent.body.ok, true);
  const bento = sent.body.bento;
  await sleep(100);
  const beforeReturn = readSave();
  const beforeSlices = rewardSlices(beforeReturn);
  assert.equal(beforeReturn.secondLife.status, 'away');
  assert.equal(beforeReturn.canteen.satiety, 20, '寄出后/归来前还没加饱食');
  assert.equal(beforeReturn.canteen.thirst, 10);

  // 把当前 trip 的 dueAt 改到过去（tripId/startedAt 不动，bento.tripId 仍匹配）；等调度 tick 归来
  const retAtBefore = Date.now();
  patchSave((saved) => {
    const trip = saved.secondLife.trip;
    trip.dueAt = Date.now() - 1000;
    trip.postcardAt = Date.now() + HOUR; // 不寄明信片，直接归来
    saved.secondLife.nextEligibleAt = 0;
  });
  await reload();
  const home = await waitFor((x) => x.secondLife.status === 'home' && x.secondLife.returns.length >= 1, '有便当归来');
  const s = home.secondLife;
  assert.equal(home.secondLife.status, 'home');
  assert.equal(s.returns.length, 1);
  assert.equal(s.returns[0].cityId, 'chengdu');
  assert.equal(s.returns[0].cityName, '成都');
  // 饱食：20 → 保底 50（+30）→ +62 → 封顶 100；水分：10 → 50（+40）→ +44 → 94
  assert.equal(home.canteen.satiety, 100, '先保底 50 再加全额 62，封顶 100');
  assert.equal(home.canteen.thirst, 94);
  assert.equal(home.canteen.bento, null, '归来清 bento');
  assert.equal(home.canteen.tokens, 2, '饭票不变（上限 2）');
  const rc = home.canteen.bentoReceipt;
  assert.ok(rc && typeof rc === 'object', '空饭盒回执 bentoReceipt');
  assert.equal(rc.tripId, bento.tripId);
  assert.deepEqual(rc.keys, ['snack.corn', 'drink.tea', 'snack.corn']);
  assert.deepEqual(rc.foodNames, ['水果玉米', '东方树叶', '水果玉米'], '食物名来自 keys→CATALOG');
  assert.equal(rc.sentAt, bento.sentAt);
  assert.equal(typeof rc.returnedAt, 'number');
  assert.ok(rc.returnedAt >= retAtBefore - 2000, 'returnedAt 是归来时刻');
  assert.deepEqual(rc.gains, { food: 62, drink: 44 }, '回执保留便当全额 gains');
  assert.deepEqual(rc.applied, { food: 50, drink: 44, floorFood: 30, floorDrink: 40 }, 'applied：保底 +30/+40；便当实际入账 food 50（封顶）、drink 44');
  assert.equal(rc.cityId, 'chengdu', '城市来自刚返回的 return');
  assert.equal(rc.cityName, '成都');
  assert.equal(rc.state, 'returned');
  // 无额外奖励（V6）：归来不再 +10；邮票只按明信片首次收录新卡（R1/SR2/SSR3）；便当不发任何邮票
  // 库存/饭票/feedCounts/事件/任务/胶囊/三叶草都不动
  await sleep(100);
  const after = readSave();
  const afterSlices = rewardSlices(after);
  const albumStamps = (home.secondLife.album && Array.isArray(home.secondLife.album.cards) ? home.secondLife.album.cards : [])
    .reduce((n, c) => n + ({ R: 1, SR: 2, SSR: 3 }[c.rarity] || 0), 0);
  assert.ok(albumStamps > 0, '归来生成明信片首次收录 → 有邮票收入');
  assert.equal(afterSlices.stamps, beforeSlices.stamps + albumStamps, 'V6：无每趟 +10；只按新卡首次收录加邮票；便当不发任何邮票');
  assert.equal(afterSlices.gachaPulls, beforeSlices.gachaPulls);
  assert.deepEqual(afterSlices.gachaCards, beforeSlices.gachaCards, '旧卡册不动');
  assert.deepEqual(afterSlices.tokens, beforeSlices.tokens, '不扣/不发饭票');
  assert.deepEqual(afterSlices.feedCounts, beforeSlices.feedCounts, '不触发喂食 quest/feedCounts');
  assert.deepEqual(afterSlices.events, beforeSlices.events, '不写喂食事件/questEvent');
  assert.deepEqual(afterSlices.quests, beforeSlices.quests, '不触发委托/奖励');
  assert.deepEqual(afterSlices.inventory, beforeSlices.inventory, '归来不碰库存（寄出时已扣）');
  assert.deepEqual(afterSlices.capsules, beforeSlices.capsules);
  assert.equal(afterSlices.clovers, beforeSlices.clovers, '三叶草仍 3（不因便当多发）');
  assert.equal(after.inventory['snack.corn'], 1);
  assert.equal(after.inventory['drink.tea'], 1);
  assert.equal(after.canteen.bento, null);
  assert.deepEqual(after.canteen.bentoReceipt, rc, '回执已落盘');

  // 已回到 home：/bento → not-away，不扣库存
  const notAway = await post('/sharkpig-games/bento', { keys: ['snack.corn'] });
  assert.equal(notAway.status, 200);
  assert.equal(notAway.body.ok, false);
  assert.equal(notAway.body.reason, 'not-away');
  assert.equal((await get('/sharkpig-games/state')).inventory['snack.corn'], 1, 'not-away 不扣库存');
  // 在家 /feed 不再被 away 拦（dryRun 不扣料/不播动画）
  const dry = await post('/sharkpig-games/feed', { key: 'snack.corn', dryRun: true });
  assert.equal(dry.status, 200);
  assert.equal(dry.body.ok, true, 'home 的 feed 行为照旧（dryRun 成功）');
  assert.equal(dry.body.reason, undefined, '不应再是 away');
  assert.equal(dry.body.dryRun, true);
  assert.equal((await get('/sharkpig-games/state')).inventory['snack.corn'], 1, 'dryRun 不扣库存');
  // 再等一拍：不重复结算（回执/数值/邮票不变）
  await sleep(1300);
  const again = await get('/sharkpig-games/state');
  assert.equal(again.canteen.bentoReceipt.returnedAt, rc.returnedAt);
  assert.equal(again.canteen.satiety, 100);
  assert.equal(again.canteen.thirst, 94);
  assert.equal(again.secondLife.gacha.stamps, afterSlices.stamps);
});

/* ── 6. away→home 无便当：保底 50（不降已高）、最近一次回来无回执、旧档缺字段安全 ── */

test('away→home 无便当：保底 50/50（已高于 50 的不降）、bentoReceipt=null、清旧 bento；旧档 canteen 无 bento 字段安全；仍只有既有归来 +10', async () => {
  // 旧档 canteen：完全没有 bento/bentoReceipt 字段；satiety 80/thirst 20 → 归来 80/50
  await ensureSave();
  const start = Date.now() - 2 * HOUR;
  patchSave((saved) => {
    const sl = saved.secondLife;
    sl.status = 'away';
    sl.awaySince = start;
    sl.trip = { cityId: 'hobart', startedAt: start, dueAt: Date.now() + 6 * HOUR, stage: 1, seed: 'bento-nobento' };
    sl.nextEligibleAt = 0;
    sl.returns = [];
    saved.canteen = { ...(saved.canteen || {}), satiety: 80, thirst: 20, lastDecayAt: Date.now(), tokens: 2 };
    delete saved.canteen.bento;
    delete saved.canteen.bentoReceipt;
    saved.inventory = { 'snack.corn': 2 };
    saved.feedCounts = {};
    saved.events = [];
  });
  await reload();
  await sleep(80);
  const beforeReturn = readSave();
  assert.equal(Object.prototype.hasOwnProperty.call(beforeReturn.canteen, 'bento'), false, '旧档无 bento 字段');
  const beforeSlices = rewardSlices(beforeReturn);

  patchSave((saved) => {
    saved.secondLife.trip.dueAt = Date.now() - 1000;
    saved.secondLife.trip.postcardAt = Date.now() + HOUR;
  });
  await reload();
  const home = await waitFor((x) => x.secondLife.status === 'home' && x.secondLife.returns.length >= 1, '无便当归来');
  assert.equal(home.canteen.satiety, 80, '无便当：已高于 50 的不降、不重复加');
  assert.equal(home.canteen.thirst, 50, '无便当：低于 50 的补到 50');
  assert.equal(home.canteen.bento, null, '无便当也清 bento');
  assert.equal(home.canteen.bentoReceipt, null, '最近一次回来没有便当 → bentoReceipt=null');
  assert.equal(home.canteen.tokens, 2);
  await sleep(100);
  const after = readSave();
  const afterSlices = rewardSlices(after);
  // 只算本趟生成的新卡（album 里 tripAt === 本趟 start；同 id 若早已收录则只是复本、无邮票）
  const newTripStamps = (after.secondLife.album && Array.isArray(after.secondLife.album.cards) ? after.secondLife.album.cards : [])
    .filter((c) => c.tripAt === start)
    .reduce((n, c) => n + ({ R: 1, SR: 2, SSR: 3 }[c.rarity] || 0), 0);
  assert.equal(afterSlices.stamps, beforeSlices.stamps + newTripStamps, 'V6：无每趟 +10；只按本趟首次收录新卡加邮票');
  assert.ok(afterSlices.stamps - beforeSlices.stamps < 10, '验证没有旧 +10（最多主城+同行+纪念物）');
  assert.deepEqual(afterSlices.tokens, beforeSlices.tokens);
  assert.deepEqual(afterSlices.feedCounts, beforeSlices.feedCounts);
  assert.deepEqual(afterSlices.events, beforeSlices.events);
  assert.deepEqual(afterSlices.quests, beforeSlices.quests);
  assert.deepEqual(afterSlices.inventory, beforeSlices.inventory);
  assert.deepEqual(afterSlices.capsules, beforeSlices.capsules);
  assert.equal(afterSlices.clovers, beforeSlices.clovers);
  assert.equal(after.secondLife.returns[0].cityId, 'hobart');
});
