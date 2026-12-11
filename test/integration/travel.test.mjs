import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHost } from '../../standalone/create-host.mjs';

// 一个进程一个宿主；旅行集成只验路由/快照/拒绝，45 分钟结算在 core 测。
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
  assert.equal(s.travel.passport.attrs.list.length, 4);
  assert.equal(s.travel.passport.stamps, 0);
  assert.equal(s.travel.trip.status, 'idle');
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

test('菜单「✈️ 旅行」单独开面板，不经过食堂页签', async () => {
  const r = await post('/sharkpig-games/menu/action', { label: '✈️ 旅行' });
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  const s = await get('/sharkpig-games/state');
  assert.equal(s.openPanel, 'travel');
  assert.ok(s.openAt > 0);
});

test('/travel/pack 扣料出门；重复出门/未到点/无卡读都被拒', async () => {
  const g = await post('/sharkpig-games/grant', { key: 'snack.corn', n: 2 });
  assert.equal(g.status, 200);
  const packed = await post('/sharkpig-games/travel/pack', {
    dest: 'chengdu', slots: ['snack.corn'],
    premise: '雨把巷子洗亮了。', choice: 'follow',
  });
  assert.equal(packed.status, 200);
  assert.equal(packed.body.ok, true);
  assert.equal(packed.body.travel.trip.status, 'away');
  assert.equal(packed.body.travel.trip.city.id, 'chengdu');
  assert.equal(packed.body.travel.trip.style, 'wander');
  assert.equal(packed.body.travel.trip.premise, '雨把巷子洗亮了。');
  assert.equal(packed.body.travel.trip.choice, 'follow');

  const again = await post('/sharkpig-games/travel/pack', { dest: 'chengdu', slots: [] });
  assert.equal(again.status, 400);
  assert.equal(again.body.reason, 'already-away');

  const early = await post('/sharkpig-games/travel/settle', {});
  assert.equal(early.status, 400);
  assert.equal(early.body.reason, 'too-early');

  const read = await post('/sharkpig-games/travel/read', {});
  assert.equal(read.status, 400);
  assert.equal(read.body.reason, 'no-card');

  // 把离屏时间拨到 46 分钟：重载后 tick 自动结算 → 读卡 → 收进护照。
  const savePath = join(dataHome, 'dsh-pet', 'sharkpig-games.json');
  const saved = JSON.parse(readFileSync(savePath, 'utf8'));
  saved.travel.leftAt = Date.now() - 46 * 60 * 1000;
  writeFileSync(savePath, JSON.stringify(saved));
  await post('/sharkpig-games/reload', {});
  await sleep(1600);
  const home = await get('/sharkpig-games/state');
  assert.equal(home.travel.trip.status, 'home');
  assert.ok(home.travel.trip.card && home.travel.trip.card.id);
  assert.equal(home.travel.trip.premise, '雨把巷子洗亮了。');
  assert.equal(home.travel.trip.choice, 'follow');
  assert.equal(home.travel.passport.memories.length, 1);
  assert.ok(home.travel.passport.memories[0].line.indexOf('跟着本地人走') >= 0);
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
});

test('/travel/ps 没有卡/没有模型时给人工兜底，不 500', async () => {
  const r = await post('/sharkpig-games/travel/ps', { cardId: 'chengdu-1' });
  assert.equal(r.status, 200);
  assert.equal(typeof r.body.ok, 'boolean');
  assert.equal(typeof r.body.ps, 'string');
  assert.ok(r.body.ps.length > 0);
});
