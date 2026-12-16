/**
 * V6 集成：/state 新字段（album/journal/shop/cloverWallet/bonds）、/life/shop、/life/journal-note、
 * 行囊→出发 trip.pack→重载保留→归来生成 album/journal、旧 23.2h Queenstown 在途迁移归来。
 * 一个进程一个临时 DSH_HOME；不改真实存档。
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHost } from '../../standalone/create-host.mjs';
import { cloverIncomeFor } from '../../core/second-life-v6.js';

const dataHome = mkdtempSync(join(tmpdir(), 'spg-v6-'));
const host = await createHost({ port: 0, dataHome, runtime: 'off' });
const SAVE = join(dataHome, 'dsh-pet', 'sharkpig-games.json');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const get = async (p) => { const r = await fetch(host.url + p); assert.equal(r.status, 200, 'GET ' + p); return r.json(); };
const post = async (p, body, { dev = false } = {}) => {
  const headers = { 'content-type': 'application/json' };
  if (dev) headers['x-dsh-games-dev'] = '1';
  const r = await fetch(host.url + p, { method: 'POST', headers, body: JSON.stringify(body ?? {}) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const readSave = () => JSON.parse(readFileSync(SAVE, 'utf8'));
const patchSave = (fn) => { const s = readSave(); fn(s); writeFileSync(SAVE, JSON.stringify(s)); };
const reload = async () => { const r = await post('/sharkpig-games/reload', {}, { dev: true }); assert.equal(r.status, 200, 'reload'); return r.body; };
const waitFor = async (check, label, tries = 48) => {
  for (let i = 0; i < tries; i++) { const s = await get('/sharkpig-games/state'); if (check(s)) return s; await sleep(250); }
  let dbg = '';
  try {
    const x = await get('/sharkpig-games/state');
    const sv = readSave().secondLife;
    dbg = ' status=' + (x.secondLife && x.secondLife.status) + ' returns=' + (x.secondLife && x.secondLife.returns && x.secondLife.returns.length) + ' saveStatus=' + sv.status + ' saveTrip=' + JSON.stringify(sv.trip && { city: sv.trip.cityId, startedAt: sv.trip.startedAt, dueAt: sv.trip.dueAt }) + ' saveReturns=' + sv.returns.length + ' now=' + Date.now();
  } catch { /* ignore */ }
  throw new Error('等待超时：' + label + dbg);
};
async function ensureSave() {
  for (let i = 0; i < 40 && !existsSync(SAVE); i++) await sleep(100);
  if (!existsSync(SAVE)) { await post('/sharkpig-games/life/clover'); await sleep(50); }
  assert.equal(existsSync(SAVE), true);
}
const albumStampSum = (cards) => cards.reduce((n, c) => n + ({ R: 1, SR: 2, SSR: 3 }[c.rarity] || 0), 0);

const USER_CARDS = {
  'city:newyork': 1, 'city:berlin': 1, 'city:budapest': 1, 'city:queenstown': 1,
  'city:reykjavik': 2, 'city:perth': 1, 'city:asuncion': 1,
  'object:key': 1, 'object:postcard': 1,
};
const oldReturns = [
  { id: 'r-old-kyoto', at: Date.now() - 10 * DAY, cityId: 'kyoto', stage: 1, seen: true, title: '京都 · 第 1 次', lines: ['旧句一。', '旧句二。'], note: '旧便条：京都。', noteSource: 'template', friend: { id: 'tea_owner' }, guest: null, keepsake: { id: 'ticket' }, change: null, promise: null, voicePending: false },
  { id: 'r-old-lisbon', at: Date.now() - 8 * DAY, cityId: 'lisbon', stage: 1, seen: true, title: '里斯本 · 第 1 次', lines: ['旧句一。', '旧句二。'], note: '旧便条：里斯本。', noteSource: 'template', friend: { id: 'tram_cat' }, guest: null, keepsake: { id: 'ticket' }, change: null, promise: null, voicePending: false },
];

after(async () => { await host.close(); rmSync(dataHome, { recursive: true, force: true }); });

test('新档 /state：album/journal/cloverWallet/shop/capsules.bonds 形状；V6 规则；不投影 rhythmVersion', async () => {
  const s = await get('/sharkpig-games/state');
  assert.equal(s.phase, 'idle');
  const sl = s.secondLife;
  // album 基础字段 + V7 世界集邮折页 atlas（100 城公开只读数据）
  assert.deepEqual(sl.album.cards, []);
  assert.deepEqual(sl.album.copies, {});
  assert.equal(sl.album.total, 0);
  assert.equal(sl.album.cityCount, 0);
  assert.equal(sl.album.cityMax, 100);
  assert.equal(sl.album.cityTotal, 100);
  assert.equal(Array.isArray(sl.album.atlas), true, 'V7 album.atlas 世界集邮折页');
  assert.equal(sl.album.atlas.length, 100, 'atlas 100 城');
  assert.equal(sl.album.atlas.some((c) => c.id === 'chengdu' && c.name === '成都' && c.continent === 'asia'), true, 'atlas 有城 id/中文名/洲');
  assert.deepEqual(sl.journal, { entries: [] });
  assert.equal(sl.cloverWallet, 0);
  assert.deepEqual(sl.shop.pack, { bento: null, tool: null, charm: null });
  assert.equal(sl.shop.wallet, 0);
  assert.equal(sl.shop.items.length, 5);
  const ids = sl.shop.items.map((i) => i.id);
  assert.deepEqual(ids, ['bento_short', 'bento_long', 'camera', 'lantern', 'charm']);
  for (const it of sl.shop.items) {
    assert.ok(it.slot && it.kind && it.slot === it.kind, 'slot/kind 别名一致: ' + it.id);
    assert.ok(it.icon && it.emoji && it.icon === it.emoji, 'icon/emoji 别名一致: ' + it.id);
    assert.ok(it.name && it.desc && typeof it.price === 'number' && it.effect);
  }
  assert.equal(Object.hasOwn(sl, 'rhythmVersion'), false, 'rhythmVersion 不投影');
  assert.deepEqual(sl.capsules.bonds, {});
  assert.deepEqual(sl.capsules.bondLevelNames, { 1: '初见', 2: '熟悉', 3: '旅伴' });
  assert.equal(sl.capsules.rules.tripStamps, 0);
  assert.equal(sl.capsules.rules.cloverStamps, 0);
  assert.deepEqual(sl.capsules.rules.dupStamps, { R: 0, SR: 0, SSR: 0 });
  await ensureSave();
});

test('POST /life/shop：buy/remove/错误分支（no-clover/slot-busy/bad-item/bad-slot/bad-action）与落盘；空槽 remove 幂等', async () => {
  await ensureSave();
  patchSave((saved) => {
    const sl = saved.secondLife;
    sl.status = 'home'; sl.trip = null; sl.awaySince = 0; sl.nextEligibleAt = Date.now() + HOUR;
    sl.cloverWallet = 20; sl.pack = { bento: null, tool: null, charm: null }; sl.clovers = 0;
  });
  await reload();
  let r = await post('/sharkpig-games/life/shop', { action: 'buy', id: 'camera' });
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.shop.wallet, 6, '20 - 14');
  assert.deepEqual(r.body.shop.pack, { bento: null, tool: 'camera', charm: null });
  assert.equal(r.body.secondLife.cloverWallet, 6);
  r = await post('/sharkpig-games/life/shop', { action: 'buy', id: 'bento_short' });
  assert.equal(r.status, 200);
  assert.equal(r.body.shop.wallet, 1, '6 - 5');
  assert.deepEqual(r.body.shop.pack, { bento: 'bento_short', tool: 'camera', charm: null });
  // 余额不足（charm 槽为空、价格 16 > 余额 1 → no-clover；若槽已占则先报 slot-busy）
  r = await post('/sharkpig-games/life/shop', { action: 'buy', id: 'charm' });
  assert.equal(r.status, 400);
  assert.equal(r.body.ok, false);
  assert.equal(r.body.reason, 'no-clover');
  // 槽已占用（优先于余额判断）
  r = await post('/sharkpig-games/life/shop', { action: 'buy', id: 'camera' });
  assert.equal(r.status, 400);
  assert.equal(r.body.reason, 'slot-busy');
  // 坏物品 / 坏槽 / 坏 action
  r = await post('/sharkpig-games/life/shop', { action: 'buy', id: 'nope' });
  assert.equal(r.status, 400);
  assert.equal(r.body.reason, 'bad-item');
  r = await post('/sharkpig-games/life/shop', { action: 'remove', slot: 'nope' });
  assert.equal(r.status, 400);
  assert.equal(r.body.reason, 'bad-slot');
  r = await post('/sharkpig-games/life/shop', { action: 'dance' });
  assert.equal(r.status, 400);
  assert.equal(r.body.reason, 'bad-action');
  // 取下 tool：全额退 14 → 1+14=15；pack.tool=null
  r = await post('/sharkpig-games/life/shop', { action: 'remove', slot: 'tool' });
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.shop.wallet, 15);
  assert.deepEqual(r.body.shop.pack, { bento: 'bento_short', tool: null, charm: null });
  // 空槽再取：幂等 ok:true、无退款
  r = await post('/sharkpig-games/life/shop', { action: 'remove', slot: 'tool' });
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.shop.wallet, 15);
  assert.deepEqual(r.body.shop.pack, { bento: 'bento_short', tool: null, charm: null });
  // 取下 bento：退 5 → 20
  r = await post('/sharkpig-games/life/shop', { action: 'remove', slot: 'bento' });
  assert.equal(r.status, 200);
  assert.equal(r.body.shop.wallet, 20);
  assert.deepEqual(r.body.shop.pack, { bento: null, tool: null, charm: null });
  await sleep(80);
  const saved = readSave().secondLife;
  assert.equal(saved.cloverWallet, 20, '钱包落盘');
  assert.deepEqual(saved.pack, { bento: null, tool: null, charm: null }, '行囊落盘');
  // 余额/槽满失败不应改存档
  patchSave((sv) => { sv.secondLife.cloverWallet = 3; sv.secondLife.pack = { bento: null, tool: null, charm: null }; });
  await reload();
  r = await post('/sharkpig-games/life/shop', { action: 'buy', id: 'bento_short' });
  assert.equal(r.status, 400);
  assert.equal(r.body.reason, 'no-clover');
  assert.equal(readSave().secondLife.cloverWallet, 3, '失败不改钱包');
  assert.deepEqual(readSave().secondLife.pack, { bento: null, tool: null, charm: null });
});

test('行囊→出发：trip.pack 随行且 reload 保留；归来 album 得随手拍、journal cardIds/copies；旧 gacha 不变、无 +10；clover 仍 3', async () => {
  await ensureSave();
  patchSave((saved) => {
    const sl = saved.secondLife;
    sl.status = 'home'; sl.trip = null; sl.awaySince = 0; sl.nextEligibleAt = Date.now() - 1000;
    sl.stats = { trips: 1, returns: 1, postcards: 0 };
    sl.returns = []; sl.album = { cards: [], copies: {} }; sl.journal = { entries: [] };
    sl.gacha = { ...sl.gacha, stamps: 30, cards: { ...USER_CARDS } };
    sl.cloverWallet = 0; sl.clovers = 2;
    sl.pack = { bento: null, tool: 'camera', charm: null };
    sl.capsules = { ...sl.capsules, owned: { cloud: 2, stamp: 1 } };
  });
  await reload();
  const away = await waitFor((x) => x.secondLife.status === 'away', '出发');
  await sleep(100);
  const s1 = readSave().secondLife;
  assert.equal(s1.pack.tool, null, '出发清空 life.pack');
  assert.equal(s1.trip.pack.tool, 'camera', 'trip.pack 带相机随行');
  const trip = s1.trip;
  assert.ok(trip.dueAt - trip.startedAt >= 24 * HOUR && trip.dueAt - trip.startedAt <= 84 * HOUR, '常规趟 24–84h');
  // 重载后 trip.pack 仍保留
  await reload();
  const s2 = readSave().secondLife;
  assert.equal(s2.status, 'away');
  assert.equal(s2.trip.pack.tool, 'camera', 'reload 后 trip.pack 保留（归来还能用）');
  // 把 dueAt 改到过去（但不能早于 startedAt，否则 normalize 会按坏时间回退 20m 首趟默认）→ 调度归来
  patchSave((sv) => {
    const tr = sv.secondLife.trip;
    tr.dueAt = Math.max(tr.startedAt + 1, Date.now() - 500);
    tr.postcardAt = Math.min(tr.dueAt - 1, Date.now() + HOUR);
  });
  await reload();
  const home = await waitFor((x) => x.secondLife.status === 'home' && x.secondLife.returns.length >= 1, '归来');
  const sl = home.secondLife;
  const cid = sl.latestReturn.cityId;
  assert.equal(sl.album.cards.some((c) => c.id === 'p:' + cid), true, '相机 → 本趟 album 得到随手拍 p:city');
  assert.equal(sl.journal.entries.length, 1);
  const e = sl.journal.entries[0];
  assert.equal(e.id, 'j:' + sl.latestReturn.id, 'j:+ret.id');
  assert.ok(e.cardIds.includes('p:' + cid), 'journal.cardIds 含随手拍');
  assert.ok(e.cardIds.includes('c:' + cid), 'journal.cardIds 含主城市卡');
  // 邮票：30 + 本趟首次收录新卡（旧 gacha.cards 保留；不再 +10）
  const expected = 30 + albumStampSum(sl.album.cards);
  assert.equal(sl.gacha.stamps, expected, 'V6：邮票只按新卡首次收录（无 +10）');
  assert.ok(sl.gacha.stamps < 40, '验证没有 +10');
  assert.equal(sl.gacha.pulls, 0);
  assert.deepEqual(sl.gacha.owned, { ...USER_CARDS }, '旧 gacha 卡册（视图 owned）不动');
  assert.equal(sl.clovers, 3, '归来三叶草补 3');
  assert.equal(sl.cloverWallet, cloverIncomeFor(trip.seed), '归来 cloverWallet += 6..10');
  assert.deepEqual(sl.capsules.bonds, { cloud: 2, stamp: 1 }, 'capsules.bonds 派生');
  assert.equal(sl.capsules.bondNames.cloud, '熟悉');
  assert.equal(sl.capsules.stamps, sl.gacha.stamps, 'capsules.stamps 镜像');
  assert.equal(sl.album.total, sl.album.cards.length);
  assert.equal(sl.album.cityMax, 100);
  await sleep(1300);
  const again = await get('/sharkpig-games/state');
  assert.equal(again.secondLife.gacha.stamps, expected, '再 tick 不重复加');
  assert.equal(again.secondLife.returns.length, 1);
});

test('当前用户场景：旧档缺 rhythmVersion、queenstown 在途 23.2h（计划 56h）、旧 returns2/旧卡9 → 不立刻归；到 start+24h+1000 归；album 旧 seed+新卡、只新卡加邮票、cloverWallet+6..10；journal-note 保存/清除/截断', async () => {
  await ensureSave();
  const now = Date.now();
  const startedAt = now - Math.round(23.2 * HOUR);
  patchSave((saved) => {
    const sl = saved.secondLife;
    sl.status = 'away'; sl.awaySince = startedAt;
    sl.trip = { cityId: 'queenstown', startedAt, dueAt: startedAt + 56 * HOUR, stage: 1, seed: 'queenstown-live', takenFood: [], takenKeepsake: null, pack: { bento: null, tool: null, charm: null } };
    sl.nextEligibleAt = 0;
    sl.stats = { trips: 3, returns: 2, postcards: 3 };
    sl.returns = JSON.parse(JSON.stringify(oldReturns));
    sl.visited = Object.fromEntries(['newyork', 'berlin', 'budapest', 'queenstown', 'reykjavik', 'perth', 'asuncion', 'kyoto', 'lisbon'].map((id, i) => [id, { visits: 1, lastAt: 100 + i }]));
    sl.friends = { grandma: { times: 2, metAt: 10, lastMetAt: 20, cityId: 'chengdu', placeName: '成都' } };
    sl.gacha = { ...sl.gacha, stamps: 16, pulls: 10, cards: { ...USER_CARDS } };
    sl.clovers = 2; sl.cloverWallet = 0;
    sl.capsules = { ...sl.capsules, owned: { cloud: 2, stamp: 1 } };
    delete sl.album; delete sl.journal; delete sl.pack; delete sl.rhythmVersion; // 旧 V5 档
  });
  await reload();
  // 第一拍迁移：已出门 23.2h <24h → 不归；dueAt=start+24h；旧 returns seed album/journal，但不给邮票
  // 等调度器 tick 迁移并落盘（rhythmVersion 随下一次 persist；GET /state 的 normalize 不会写盘）
  for (let i = 0; i < 40 && readSave().secondLife.rhythmVersion !== 3; i++) await sleep(250);
  let s = await get('/sharkpig-games/state');
  let sl = s.secondLife;
  assert.equal(sl.status, 'away', '23.2h <24h → 迁移后仍在途，不立刻归');
  const f1 = readSave().secondLife;
  assert.equal(f1.rhythmVersion, 3, '迁移补 rhythmVersion=3 并落盘');
  assert.equal(f1.trip.cityId, 'queenstown');
  assert.equal(f1.trip.startedAt, startedAt, '旧 trip.startedAt 保留');
  assert.equal(f1.trip.dueAt, startedAt + 24 * HOUR, 'dueAt 延到 startedAt+24h');
  assert.equal(f1.gacha.stamps, 16, '迁移/旧 returns seed 不加邮票');
  assert.equal(f1.album.cards.length, 5, '旧 returns 2 趟 seed 5 张唯一卡（两趟同 ticket → 复本 1）');
  assert.equal(f1.album.copies['o:ticket'], 1);
  assert.equal(f1.journal.entries.length, 2, '旧 returns → 2 页手账');
  assert.deepEqual(sl.capsules.bonds, { cloud: 2, stamp: 1 });
  assert.equal(Object.keys(sl.visited).length, 9, '旧卡退役：不 seed 其它城；旧 visited 9 保留');

  // 模拟到 start+24h+1000 归来（改 dueAt 过去再 reload）
  patchSave((sv) => { sv.secondLife.trip.dueAt = Date.now() - 1000; sv.secondLife.trip.postcardAt = Date.now() - 500; });
  await reload();
  const home = await waitFor((x) => x.secondLife.status === 'home' && x.secondLife.returns.length >= 3, '当前用户场景归来');
  sl = home.secondLife;
  assert.equal(sl.latestReturn.cityId, 'queenstown', '最新返回皇后镇');
  const retCity = sl.latestReturn.cityId;
  // album：旧 5 + 本次新卡（去重）；只本次新卡加邮票
  const newCards = sl.album.cards.filter((c) => !['c:kyoto', 'c:lisbon', 'f:tea_owner', 'f:tram_cat', 'o:ticket'].includes(c.id));
  const newStamps = albumStampSum(newCards);
  assert.ok(newCards.length >= 1, '本趟生成新卡（至少皇后镇主卡）');
  assert.equal(sl.album.cards.length, 5 + newCards.length, 'album = 旧 seed + 本次新卡（唯一收录）');
  assert.equal(sl.gacha.stamps, 16 + newStamps, 'V6：16 + 本次新卡邮票；无 +10；旧 seed 不计');
  assert.ok(sl.gacha.stamps < 26, '没有旧 +10');
  assert.equal(sl.gacha.pulls, 10);
  assert.deepEqual(sl.gacha.owned, { ...USER_CARDS }, '旧 gacha 卡册（视图 owned）九张原样保留');
  assert.equal(sl.visited.find((v) => v.id === 'queenstown').visits, 2, 'visited 只按正常归来 +1（旧卡无 seed/无特权）');
  assert.equal(sl.visited.length, 9, '不新增旧卡城');
  assert.equal(sl.clovers, 3, '三叶草补 3');
  assert.equal(sl.cloverWallet, cloverIncomeFor('queenstown-live'), 'cloverWallet += 6..10');
  assert.ok(sl.cloverWallet >= 6 && sl.cloverWallet <= 10);
  assert.equal(sl.journal.entries.length, 3, '手账 2 旧页 + 1 新页');
  const newest = sl.journal.entries[0];
  assert.equal(newest.cityId, 'queenstown', '新页在最前（at 倒序）');
  assert.equal(newest.id, 'j:' + sl.latestReturn.id, 'id=j:+ret.id');
  assert.ok(newest.cardIds.length >= 1, '新页 cardIds=本趟新卡');
  assert.equal(newest.reply, undefined);
  // 保存便签（去空白）
  let r = await post('/sharkpig-games/life/journal-note', { entryId: newest.id, text: '  下次带相机去  ' });
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.entry.userNote, '下次带相机去');
  assert.equal(r.body.secondLife.journal.entries[0].userNote, '下次带相机去');
  await sleep(80);
  assert.equal(readSave().secondLife.journal.entries[0].userNote, '下次带相机去', '便签落盘');
  // 超 60 字自动截到 60
  r = await post('/sharkpig-games/life/journal-note', { entryId: newest.id, text: '长'.repeat(80) });
  assert.equal(r.status, 200);
  assert.equal(Array.from(r.body.entry.userNote).length, 60, '超 60 截断');
  // 空文本清除
  r = await post('/sharkpig-games/life/journal-note', { entryId: newest.id, text: '' });
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.entry.userNote, undefined, '空文本清除便签');
  assert.equal(Object.hasOwn(r.body.secondLife.journal.entries[0], 'userNote'), false);
  // 未知 entry → 400 bad-entry；不改状态
  r = await post('/sharkpig-games/life/journal-note', { entryId: 'j:nope', text: 'xxx' });
  assert.equal(r.status, 400);
  assert.equal(r.body.ok, false);
  assert.equal(r.body.reason, 'bad-entry');
  // 三叶草：采一株 → 钱包 +1，不增邮票
  const stampsBefore = sl.gacha.stamps;
  r = await post('/sharkpig-games/life/clover');
  assert.equal(r.status, 200);
  assert.equal(r.body.secondLife.clovers, 2);
  assert.equal(r.body.secondLife.cloverWallet, sl.cloverWallet + 1, '采草 → 钱包 +1');
  assert.equal(r.body.secondLife.gacha.stamps, stampsBefore, '采草不再 +邮票');
});
