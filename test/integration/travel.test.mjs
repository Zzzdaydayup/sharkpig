import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHost } from '../../standalone/create-host.mjs';

// 一个进程一个宿主；旅行集成只验路由/快照/拒绝，结算时长（planMs）在 core 测。
const dataHome = mkdtempSync(join(tmpdir(), 'spg-travel-'));
const host = await createHost({ port: 0, dataHome, runtime: 'off' });

after(async () => {
  await host.close();
  rmSync(dataHome, { recursive: true, force: true });
});

const get = async (p) => {
  const r = await fetch(host.url + p);
  assert.equal(r.status, 200, 'GET ' + p);
  return r.json();
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const post = async (p, body) => {
  const r = await fetch(host.url + p, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-dsh-games-dev': '1' },
    body: JSON.stringify(body ?? {}),
  });
  return { status: r.status, body: await r.json() };
};

test('/state 带 100 城/160 卡/四属性/护照投影', async () => {
  const s = await get('/sharkpig-games/state');
  assert.equal(s.ok, true);
  assert.ok(s.travel && typeof s.travel === 'object');
  assert.equal(s.travel.atlas.total, 100);
  assert.equal(s.travel.atlas.cities.length, 100);
  // 地图针脚依赖 x/y：每座城都必须带地图坐标（0..1）
  const noPoint = s.travel.atlas.cities.filter((c) => typeof c.x !== 'number' || typeof c.y !== 'number' || c.x < 0 || c.x > 1 || c.y < 0 || c.y > 1);
  assert.equal(noPoint.length, 0, '缺地图坐标：' + noPoint.slice(0, 5).map((c) => c.id).join(','));
  assert.equal(s.travel.passport.attrs.list.length, 4);
  assert.equal(s.travel.passport.stamps, 0);
  assert.equal(s.travel.trip.status, 'idle');
  // 院子储备必须出现在 trip 投影里（客户端读的是 state.travel.trip.garden）
  assert.ok(s.travel.trip.garden && typeof s.travel.trip.garden === 'object');
  assert.equal(s.travel.trip.garden.water, 0);
  assert.equal(s.travel.trip.garden.ripe, 0);
});

test('/travel/note 在没有模型时是安全的空操作', async () => {
  // 测试宿主没有接模型：路由必须返回 200 + 原样快照，不能 500，也不能把模板文案清掉。
  const mid = await post('/sharkpig-games/travel/note', { kind: 'mid' });
  assert.equal(mid.status, 200);
  assert.equal(mid.body.ok, true);
  const fail = await post('/sharkpig-games/travel/note', { kind: 'fail' });
  assert.equal(fail.status, 200);
  assert.equal(fail.body.ok, true);
  // 不认识 kind 时按 mid 处理，同样不能炸
  const junk = await post('/sharkpig-games/travel/note', { kind: 'nope' });
  assert.equal(junk.status, 200);
});

test('/travel/choice 闲时是 200 空操作，非法 kind 也不炸', async () => {
  const idle = await post('/sharkpig-games/travel/choice', { kind: 'stay' });
  assert.equal(idle.status, 200);
  assert.equal(idle.body.ok, true);
  const junk = await post('/sharkpig-games/travel/choice', { kind: 'nope' });
  assert.equal(junk.status, 200);
});

test('/travel/photo 只服务合法文件名，越界与坏后缀一律 404', async () => {
  const ok = await fetch(host.url + '/sharkpig-games/travel/photo/chengdu.jpg');
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get('content-type') || '', /image\/jpeg/);
  for (const bad of ['../state', 'chengdu.png', 'no-such.jpg']) {
    const r = await fetch(host.url + '/sharkpig-games/travel/photo/' + encodeURIComponent(bad));
    assert.equal(r.status, 404, '应拒绝：' + bad);
  }
});

test('/travel/water 打满一瓶就拒绝，苹果没熟也拒绝', async () => {
  const first = await post('/sharkpig-games/travel/water', {});
  assert.equal(first.status, 200);
  assert.equal(first.body.travel.trip.garden.water, 1);
  const again = await post('/sharkpig-games/travel/water', {});
  assert.equal(again.status, 400);
  assert.equal(again.body.reason, 'full');
  const apple = await post('/sharkpig-games/travel/apple', {});
  assert.equal(apple.status, 400);
  assert.equal(apple.body.reason, 'not-ripe');
});

test('/travel/brief 给 AI/规则简报，两个固定选项', async () => {
  const r = await post('/sharkpig-games/travel/brief', { cityId: 'chengdu' });
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(typeof r.body.brief.premise, 'string');
  assert.ok(r.body.brief.premise.length > 0);
  assert.equal(r.body.brief.choices.length, 2);
  assert.deepEqual(r.body.brief.choices.map((c) => c.id), ['follow', 'detour']);
});

test('菜单「🍀 旅行」单独开面板，不经过食堂页签', async () => {
  const r = await post('/sharkpig-games/menu/action', { label: '🍀 旅行' });
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  const s = await get('/sharkpig-games/state');
  assert.equal(s.openPanel, 'travel');
  assert.ok(s.openAt > 0);
});

test('/travel/route 预览图路线；via 按 home→经由→目的地', async () => {
  const r = await post('/sharkpig-games/travel/route', { dest: 'chengdu', via: ['kyoto'] });
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  const route = r.body.route;
  assert.ok(Array.isArray(route.names));
  assert.equal(route.names[0], '家');
  assert.equal(route.names[route.names.length - 1], '成都');
  assert.ok(route.names.includes('京都'));
  assert.ok(route.nodeIds.indexOf('kyoto') < route.nodeIds.indexOf('chengdu'));
  assert.ok(route.distance > 0);
  const bad = await post('/sharkpig-games/travel/route', { dest: 'chengdu', via: ['paris'] });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.reason, 'bad-via');
});

test('/travel/pack 扣料出门；重复出门/未到点/无卡读都被拒', async () => {
  const g = await post('/sharkpig-games/grant', { key: 'snack.corn', n: 2 });
  assert.equal(g.status, 200);
  // 成都深度城要 2 份干粮；带够才不会在结算时按 failChance 掷骰（测试不能靠运气）。
  const packed = await post('/sharkpig-games/travel/pack', {
    dest: 'chengdu', slots: ['snack.corn', 'snack.corn'], via: ['kyoto'],
    premise: '雨把巷子洗亮了。', choice: 'follow',
  });
  assert.equal(packed.status, 200);
  assert.equal(packed.body.ok, true);
  assert.equal(packed.body.travel.trip.status, 'away');
  assert.equal(packed.body.travel.trip.city.id, 'chengdu');
  assert.equal(packed.body.travel.trip.style, 'wander');
  assert.equal(packed.body.travel.trip.premise, '雨把巷子洗亮了。');
  assert.equal(packed.body.travel.trip.choice, 'follow');
  assert.equal(packed.body.travel.trip.foodNeed, 2);
  assert.equal(packed.body.travel.trip.hungry, 0);
  assert.equal(packed.body.travel.trip.planDays, 2);
  assert.deepEqual(packed.body.travel.trip.via, ['kyoto']);
  assert.equal(packed.body.travel.trip.route.names[0], '家');
  assert.ok(packed.body.travel.trip.route.names.includes('京都'));

  const again = await post('/sharkpig-games/travel/pack', { dest: 'chengdu', slots: [] });
  assert.equal(again.status, 400);
  assert.equal(again.body.reason, 'already-away');

  const early = await post('/sharkpig-games/travel/settle', {});
  assert.equal(early.status, 400);
  assert.equal(early.body.reason, 'too-early');

  const read = await post('/sharkpig-games/travel/read', {});
  assert.equal(read.status, 400);
  assert.equal(read.body.reason, 'no-card');

  // 把离屏时间拨到 planMs 之后：重载后 tick 自动结算 → 读卡 → 收进护照。
  const savePath = join(dataHome, 'dsh-pet', 'sharkpig-games.json');
  const saved = JSON.parse(readFileSync(savePath, 'utf8'));
  const planMs = Number(saved.travel.planMs);
  assert.ok(planMs > 0, '新规则下出发必须把 planMs 写进存档');
  saved.travel.leftAt = Date.now() - planMs - 60 * 1000;
  writeFileSync(savePath, JSON.stringify(saved));
  await post('/sharkpig-games/reload', {});
  // tick 可能先用一拍寄"半路明信片"、下一拍才结算（mid 先于 settle 判定），
  // 所以轮询到 home 为止，别赌固定睡眠时长。
  let home = await get('/sharkpig-games/state');
  for (let i = 0; i < 12 && home.travel.trip.status !== 'home'; i += 1) {
    await sleep(500);
    home = await get('/sharkpig-games/state');
  }
  assert.equal(home.travel.trip.status, 'home');
  assert.ok(home.travel.trip.card && home.travel.trip.card.id);
  assert.equal(home.travel.trip.premise, '雨把巷子洗亮了。');
  assert.equal(home.travel.trip.choice, 'follow');
  assert.ok(Array.isArray(home.travel.trip.events) && home.travel.trip.events.length >= 2);
  assert.ok(Array.isArray(home.travel.trip.photos));
  assert.ok(home.travel.trip.route && Array.isArray(home.travel.trip.route.names));
  assert.equal(home.travel.trip.events[0].code, 'depart');
  assert.equal(home.travel.trip.events[home.travel.trip.events.length - 1].code, 'arrive');
  assert.ok(home.travel.album && Array.isArray(home.travel.album.photos));
  assert.equal(home.travel.passport.memories.length, 1);
  assert.ok(home.travel.passport.memories[0].line.indexOf('跟着本地人走') >= 0);
  assert.ok(home.travel.passport.memories[0].routeNames.includes('京都'));
  const readOk = await post('/sharkpig-games/travel/read', {});
  assert.equal(readOk.status, 200);
  assert.equal(readOk.body.travel.passport.attrs.list.find((x) => x.key === 'knowledge').points >= 1, true);
  const collect = await post('/sharkpig-games/travel/collect', {});
  assert.equal(collect.status, 200);
  assert.equal(collect.body.travel.trip.status, 'idle');
  assert.equal(collect.body.travel.passport.stamps, 1);
});

test('/travel/pack 锁城/坏城/无库存', async () => {
  await post('/sharkpig-games/reset', {});
  const locked = await post('/sharkpig-games/travel/pack', { dest: 'newyork', slots: [] });
  assert.equal(locked.status, 400);
  assert.equal(locked.body.reason, 'locked');
  const bad = await post('/sharkpig-games/travel/pack', { dest: 'nope', slots: [] });
  assert.equal(bad.status, 400);
  assert.equal(bad.body.reason, 'bad-dest');
  const noStock = await post('/sharkpig-games/travel/pack', { dest: 'chengdu', slots: ['drink.tea'] });
  assert.equal(noStock.status, 400);
  assert.equal(noStock.body.reason, 'no-stock');
  const badVia = await post('/sharkpig-games/travel/pack', { dest: 'chengdu', slots: [], via: ['paris'] });
  assert.equal(badVia.status, 400);
  assert.equal(badVia.body.reason, 'bad-via');
});

test('/travel/ps 没有卡/没有模型时给人工兜底，不 500', async () => {
  const r = await post('/sharkpig-games/travel/ps', { cardId: 'chengdu-1' });
  assert.equal(r.status, 200);
  assert.equal(typeof r.body.ok, 'boolean');
  assert.equal(typeof r.body.ps, 'string');
  assert.ok(r.body.ps.length > 0);
});
