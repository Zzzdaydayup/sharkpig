/**
 * Travel V5 扭蛋机 + V7 旅装新系列（64 小生灵）+ 三叶草 集成测试。
 *
 * 只验 HTTP/存档/迁移/路由接线；概率、保底、50-50、启程、重复、三叶草规则在
 * test/core/second-life-capsules.test.mjs。一个进程一个独立 DSH_HOME，绝不碰真实存档。
 *
 * 重点：
 *   · 新档 /state.capsules：64 张 catalog（16 SSR/24 SR/24 R；旧 40 + V7 旅装 24）、初始 3 株三叶草、共享 10 张邮票；旧 gacha 132 张保留；
 *   · 真实用户状态迁移（gacha.stamps=1、旧卡 9 张、away 到霍巴特明信片已到）→ stamps=11、capsules 空、
 *     首十连启程保底 SSR；旧卡/旧 gacha 计数/在途旅行保留；只送一次；
 *   · POST /life/capsule {count:1|10}：无需 dev 头；成功 {...snapshot, pull}；失败 400 no-stamps/bad-count；
 *   · POST /life/clover：采一株 → clovers-1、gacha.stamps+1；0 株 → 400 no-clover；归来补到 3；
 *   · /life/art：v5 优先、v3 回落、白名单允许下划线/连字符、路径穿越 404；/life/tick 仍轻量。
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHost } from '../../standalone/create-host.mjs';
import { cloverIncomeFor } from '../../core/second-life-v6.js';

const dataHome = mkdtempSync(join(tmpdir(), 'spg-capsules-'));
const host = await createHost({ port: 0, dataHome, runtime: 'off' });
const SAVE = join(dataHome, 'dsh-pet', 'sharkpig-games.json');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const get = async (p) => {
  const r = await fetch(host.url + p);
  assert.equal(r.status, 200, 'GET ' + p);
  return r.json();
};
/** 默认不发 dev 头：/life/capsule、/life/clover 等正式用户操作必须无需 dev 头可用。 */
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
/** /reload 是调试接口，需要 dev 头（与 /life/capsule、/life/clover 无关）。 */
const reload = async () => {
  const r = await post('/sharkpig-games/reload', {}, { dev: true });
  assert.equal(r.status, 200, 'reload');
  return r.body;
};
const hasKeyDeep = (obj, key) => {
  if (!obj || typeof obj !== 'object') return false;
  if (Object.prototype.hasOwnProperty.call(obj, key)) return true;
  return Object.values(obj).some((v) => hasKeyDeep(v, key));
};
/** 等调度器每秒 tick 把状态推进到条件满足（/travel/tick 只是只读投影，不触发 tick）。 */
const waitFor = async (check, label, tries = 40) => {
  for (let i = 0; i < tries; i++) {
    const s = await get('/sharkpig-games/state');
    if (check(s)) return s;
    await sleep(250);
  }
  throw new Error('等待超时：' + label);
};

// V7 邮局上新：视图卡面在原来 5 项之外带只读内容 lore（小传）/ note（邮差便笺，仅 SSR 非空）。
const CHARM_KEYS = ['id', 'image', 'lore', 'name', 'note', 'quip', 'rarity'];
const PULL_KEYS = ['count', 'featuredId', 'gained', 'guaranteed', 'results', 'spent', 'srPity', 'ssrPity', 'stampsAfter'];
const RESULT_KEYS = ['bond', 'charmId', 'copies', 'dupStamps', 'featured', 'isNew', 'rarity'];
const RULES = {
  rates: { SSR: 3, SR: 17, R: 80 },
  costs: { single: 1, ten: 10 },
  srPity: 10,
  ssrPity: 60,
  beginnerSSR: 10,
  dupStamps: { R: 0, SR: 0, SSR: 0 },
  tripStamps: 0,
  welcomeStamps: 10,
  cloverStamps: 0,
  cloverMax: 3,
};
const DUP = { R: 0, SR: 0, SSR: 0 };
const CHARM_SSR_IDS = ['cloud', 'moon_cat', 'crane', 'sun_lamp', 'dew', 'star_snail', 'chime_ray', 'tea_time',
  'suitcase_sprite', 'atlas_moth', 'ticket_grub', 'postmark_bird', 'harbor_lighthouse', 'cloud_cable', 'raincoat_sprite', 'stargazer'];
const CHARM_V7_IDS = ['suitcase_sprite', 'atlas_moth', 'ticket_grub', 'postmark_bird', 'harbor_lighthouse', 'cloud_cable', 'raincoat_sprite', 'stargazer',
  'bento_box', 'picnic_cloth', 'ticket_punch', 'umbrella', 'thermos', 'map_fold', 'snow_globe', 'walking_stick',
  'luggage_tag', 'striped_sock', 'sleep_mask', 'film_roll', 'train_whistle', 'enamel_mug', 'bus_token', 'bandaid'];
const POSTCARD_CITIES = [
  'chengdu', 'kyoto', 'lisbon', 'istanbul', 'capetown', 'marrakech', 'mexicocity', 'newyork',
  'lima', 'rio', 'melbourne', 'sydney', 'hobart', 'tunis', 'shanghai', 'tokyo', 'paris',
  'asuncion', 'queenstown', 'reykjavik', 'berlin', 'budapest', 'perth', 'cairo',
];
/** 校验 /state（或抽卡成功快照）里 capsules/clovers 的公开形状。 */
function assertCapsuleView(sl, { stamps, pulls, clovers } = {}) {
  const g = sl.gacha;
  const cap = sl.capsules;
  assert.ok(g && cap, 'secondLife 必须有 gacha 与 capsules');
  assert.deepEqual(Object.keys(cap).sort(), [
    'beginnerSSR', 'bonds', 'bondLevelNames', 'bondNames', 'catalog', 'featured', 'featuredId',
    'guaranteed', 'owned', 'ownedCount', 'pulls', 'rules', 'srPity', 'ssrPity', 'stamps', 'weekly',
  ].sort(), 'capsules 投影字段必须严格符合 V6 契约');
  assert.equal(Object.hasOwn(cap, 'welcome'), false, 'welcome 只存状态，不投影');
  assert.equal(cap.stamps, g.stamps, 'capsules.stamps 必须镜像 gacha.stamps（共享邮票）');
  if (stamps !== undefined) assert.equal(cap.stamps, stamps);
  if (pulls !== undefined) assert.equal(cap.pulls, pulls);
  if (clovers !== undefined) assert.equal(sl.clovers, clovers);
  assert.ok(Number.isInteger(sl.clovers) && sl.clovers >= 0 && sl.clovers <= 3);
  assert.equal(cap.beginnerSSR, 10);
  assert.equal(cap.rules.beginnerSSR, 10);
  assert.deepEqual(cap.rules, RULES, 'capsules.rules 严格符合 V5 契约');
  assert.equal(cap.catalog.length, 64, '64 只小生灵（旧 40 + V7 旅装 24）');
  assert.equal(new Set(cap.catalog.map((c) => c.id)).size, 64, 'charm id 不重复');
  assert.equal(cap.catalog.filter((c) => c.rarity === 'SSR').length, 16);
  assert.equal(cap.catalog.filter((c) => c.rarity === 'SR').length, 24);
  assert.equal(cap.catalog.filter((c) => c.rarity === 'R').length, 24);
  for (const c of cap.catalog) {
    assert.deepEqual(Object.keys(c).sort(), [...CHARM_KEYS].sort(), 'charm 卡面 7 字段（含 lore/note）: ' + c.id);
    assert.ok(c.name && c.quip);
    assert.ok(Array.from(c.quip).length <= 32);
    assert.equal(c.image, '/sharkpig-games/life/art/charm-' + c.id + '.png');
    assert.ok(typeof c.lore === 'string' && c.lore.length > 0, 'charm 小传 lore 在: ' + c.id);
    assert.equal(typeof c.note, 'string');
    assert.equal(c.note.length > 0, c.rarity === 'SSR', '邮差便笺只给 SSR: ' + c.id);
  }
  // 邮局上新 / 本周小报：只读内容投影（不改抽卡规则/余额；当前 UP 与周报一致）。
  assert.ok(cap.weekly && typeof cap.weekly === 'object', 'capsules.weekly 在');
  assert.deepEqual(Object.keys(cap.weekly).sort(), ['arrivals', 'deck', 'featured', 'headline', 'issueNo', 'ps', 'sign']);
  assert.equal(cap.weekly.featured.id, cap.featuredId, '周报 UP = 本期 UP');
  assert.equal(cap.weekly.featured.lore, cap.featured.lore);
  assert.equal(cap.weekly.featured.note, cap.featured.note);
  assert.equal(cap.weekly.arrivals.length, 3, '本周新到 3 位');
  assert.deepEqual(cap.weekly.arrivals.map((x) => x.rarity), ['SSR', 'SR', 'R']);
  assert.equal(new Set([cap.weekly.featured.id, ...cap.weekly.arrivals.map((x) => x.id)]).size, 4, 'UP 与新到互不重复');
  for (const x of cap.weekly.arrivals) assert.ok(x.lore && x.name && x.image, '新到卡面内容齐: ' + x.id);
  for (const id of CHARM_V7_IDS) assert.ok(cap.catalog.some((c) => c.id === id), 'V7 新系列在 catalog: ' + id);
  assert.ok(cap.catalog.some((c) => c.id === cap.featuredId), 'featuredId 在 catalog 中');
  assert.equal(cap.featured.id, cap.featuredId);
  assert.deepEqual(cap.featured, cap.catalog.find((c) => c.id === cap.featuredId));
  assert.equal(cap.featured.rarity, 'SSR');
  assert.ok(CHARM_SSR_IDS.includes(cap.featuredId), 'featured 只从 16 只 SSR 小生灵里轮换（旧 8 + V7 新 8）');
  assert.equal(cap.ownedCount, Object.keys(cap.owned).length);
  assert.equal(cap.ownedCount <= 64, true);
  for (const [id, n] of Object.entries(cap.owned)) {
    assert.ok(cap.catalog.some((c) => c.id === id), 'owned 只含合法 charm: ' + id);
    assert.ok(Number.isInteger(n) && n >= 1 && n <= 9999);
  }
  // 旧 gacha 132 张卡/规则仍在（手账「旧邮册」数据保留）
  assert.equal(g.catalog.length, 132);
  assert.equal(g.catalog.filter((c) => c.rarity === 'SSR').length, 12);
  assert.equal(g.catalog.filter((c) => c.kind === 'city').length, 100);
  return { g, cap };
}

/** 校验一次 HTTP 扭蛋成功响应：完整快照 + pull 结构/账目/卡册/共享邮票。 */
function assertCapsuleResponse(res, { count, before, charmIds, catalog }) {
  assert.equal(res.status, 200, 'POST /life/capsule 应 200');
  const body = res.body;
  assert.ok(body && typeof body === 'object');
  assert.ok(body.pull && typeof body.pull === 'object', '成功响应必须带顶层 pull');
  assert.ok(body.secondLife && typeof body.secondLife === 'object', '成功响应必须带完整快照');
  // 与 /state 同结构（完整快照）
  for (const k of ['phase', 'catalog', 'inventory', 'travel', 'settings', 'secondLife', 'canteen']) {
    assert.ok(Object.prototype.hasOwnProperty.call(body, k), '扭蛋响应应是完整快照（缺 ' + k + '）');
  }
  const pull = body.pull;
  assert.deepEqual(Object.keys(pull).sort(), [...PULL_KEYS].sort(), 'pull 字段严格为 10 个（无 pulls）');
  assert.equal(Object.hasOwn(pull, 'pulls'), false, 'pull 没有 pulls；累计抽数看快照 capsules.pulls');
  assert.equal(pull.count, count);
  assert.equal(pull.spent, count === 1 ? 1 : 10);
  assert.ok(Array.isArray(pull.results) && pull.results.length === count);
  assert.ok(CHARM_SSR_IDS.includes(pull.featuredId), 'pull.featuredId 是 charm id（16 只 SSR 之一）');
  assert.ok(catalog.some((c) => c.id === pull.featuredId), 'pull.featuredId 在 64 只 catalog 里');
  let dupSum = 0;
  for (const r of pull.results) {
    assert.deepEqual(Object.keys(r).sort(), [...RESULT_KEYS].sort(), 'result 字段严格为 5 个');
    assert.equal(Object.hasOwn(r, 'cardId'), false, '结果用 charmId 而不是 cardId');
    const charm = charmIds.get(r.charmId);
    assert.ok(charm, '结果 charm 必须在 64 只 catalog 里: ' + r.charmId);
    assert.equal(r.rarity, charm.rarity);
    assert.equal(r.dupStamps, r.isNew ? 0 : DUP[r.rarity], '新 charm 不换；重复按稀有度换邮票');
    assert.equal(r.featured, r.charmId === pull.featuredId, 'featured 只表示当期 UP');
    dupSum += r.dupStamps;
  }
  assert.equal(pull.gained, dupSum);
  assert.equal(pull.stampsAfter, before.stamps - pull.spent + dupSum, '账目守恒');
  assert.ok(pull.stampsAfter >= 0 && pull.stampsAfter <= 9999);
  assert.ok(Number.isInteger(pull.srPity) && pull.srPity >= 0 && pull.srPity <= 9);
  assert.ok(Number.isInteger(pull.ssrPity) && pull.ssrPity >= 0 && pull.ssrPity <= 59);
  assert.equal(typeof pull.guaranteed, 'boolean');

  const g = body.secondLife.gacha;
  const cap = body.secondLife.capsules;
  assert.equal(g.stamps, pull.stampsAfter, '快照 gacha.stamps = pull.stampsAfter');
  assert.equal(cap.stamps, pull.stampsAfter, '快照 capsules.stamps = pull.stampsAfter（镜像）');
  assert.equal(cap.pulls, before.pulls + count, 'capsules.pulls 累计 +count（不是旧 gacha.pulls）');
  assert.equal(g.pulls, before.gachaPulls, '旧 gacha.pulls 不被扭蛋改动');
  assert.deepEqual(g.owned, before.gachaOwned, '旧 132 卡册（视图 gacha.owned）不被扭蛋改动');
  assert.equal(g.srPity, before.gachaSrPity, '旧 gacha 保底不被扭蛋改动');
  assert.equal(g.ssrPity, before.gachaSsrPity);
  assert.equal(g.guaranteed, before.gachaGuaranteed);
  assert.equal(cap.srPity, pull.srPity, '快照 capsules.srPity = pull.srPity（抽完后）');
  assert.equal(cap.ssrPity, pull.ssrPity);
  assert.equal(cap.guaranteed, pull.guaranteed);
  assert.equal(cap.ownedCount, Object.keys(cap.owned).length);
  assert.equal(body.secondLife.clovers, before.clovers, '扭蛋不动三叶草');
  // 快照中 capsules 也满足公开形状（stamps 镜像相等）
  assert.equal(cap.stamps, g.stamps);
  assert.equal(cap.catalog.length, 64);
  for (const bad of ['welcome', 'seed', 'trip', 'dueAt', 'remainMs', 'remainingMs', 'failChance', 'foodNeed', 'stamina', 'attrs', 'progress']) {
    assert.equal(hasKeyDeep(cap, bad), false, 'capsules 不应含内部字段 ' + bad);
  }
  return pull;
}

/** 读当前快照里扭蛋相关「抽前」摘要。 */
const capsuleBefore = async () => {
  const s = await get('/sharkpig-games/state');
  const sl = s.secondLife;
  assertCapsuleView(sl);
  return {
    stamps: sl.gacha.stamps,
    pulls: sl.capsules.pulls,
    srPity: sl.capsules.srPity,
    ssrPity: sl.capsules.ssrPity,
    guaranteed: sl.capsules.guaranteed,
    owned: { ...sl.capsules.owned },
    clovers: sl.clovers,
    gachaPulls: sl.gacha.pulls,
    gachaOwned: JSON.parse(JSON.stringify(sl.gacha.owned)),
    gachaSrPity: sl.gacha.srPity,
    gachaSsrPity: sl.gacha.ssrPity,
    gachaGuaranteed: sl.gacha.guaranteed,
    catalog: sl.capsules.catalog,
    featuredId: sl.capsules.featuredId,
    charmIds: new Map(sl.capsules.catalog.map((c) => [c.id, c])),
  };
};

/** 改存档里的 gacha 邮票 / capsules / clovers 再 reload。 */
const setCapsuleState = async ({ stamps, cards, gachaPulls, caps, clovers, cloverWallet }) => {
  patchSave((saved) => {
    const life = saved.secondLife;
    if (stamps !== undefined) life.gacha.stamps = stamps;
    if (cards !== undefined) life.gacha.cards = cards;
    if (gachaPulls !== undefined) life.gacha.pulls = gachaPulls;
    if (caps !== undefined) life.capsules = { ...(life.capsules || {}), ...caps };
    if (clovers !== undefined) life.clovers = clovers;
    if (cloverWallet !== undefined) life.cloverWallet = cloverWallet;
  });
  await reload();
};

after(async () => {
  await host.close();
  rmSync(dataHome, { recursive: true, force: true });
});

/* ── 1. 新档 /state：capsules/clovers 投影 + 旧 gacha 132 保留；/life/tick 仍轻量 ── */

test('新档 /state：capsules 64（SSR 16/SR 24/R 24；旧 40 + V7 旅装 24）、clovers 3、共享 10 张邮票；旧 gacha 132 保留；/life/tick 不含扭蛋/三叶草', async () => {
  const s = await get('/sharkpig-games/state');
  const sl = s.secondLife;
  const { g, cap } = assertCapsuleView(sl, { stamps: 10, pulls: 0, clovers: 3 });
  assert.equal(g.pulls, 0);
  assert.deepEqual(g.owned, {}, '旧 132 卡册为空（新档）');
  assert.equal(g.stamps, 10, '新玩家起始 10 张邮票（不双送）');
  assert.equal(cap.stamps, 10, 'capsules.stamps 镜像');
  assert.deepEqual(cap.owned, {});
  assert.equal(cap.ownedCount, 0);
  assert.equal(cap.srPity, 0);
  assert.equal(cap.ssrPity, 0);
  assert.equal(cap.guaranteed, false);
  assert.equal(cap.pulls, 0, 'capsules.pulls 从 0 开始（首十连启程保底按它算）');
  assert.equal(sl.version, 3, 'state version 仍为 3');
  // 旧 gacha 的 12 深度城 SSR + 旧规则仍在（V3/V3.2 不回归）
  assert.equal(g.featuredId, g.featured.id);
  assert.equal(g.featured.kind, 'city');
  assert.equal(g.rules.beginnerSSR, 10);
  assert.equal(g.rules.srPity, 10);
  assert.equal(g.rules.ssrPity, 60);

  // /life/tick 仍然极轻量：只有 {ok, serverNow, dnd, status, away, day}，不含 capsules/catalog/clovers
  const t = await get('/sharkpig-games/life/tick');
  assert.equal(t.ok, true);
  assert.equal(typeof t.away, 'boolean');
  assert.equal(typeof t.day, 'number');
  assert.equal(JSON.stringify(t).length < 400, true, '/life/tick 保持轻量（<400 字节），实际 ' + JSON.stringify(t).length);
  for (const key of ['capsules', 'catalog', 'clovers', 'charmId', 'pull', 'featuredId', 'rules', 'gacha', 'stamps', 'owned']) {
    assert.equal(hasKeyDeep(t, key), false, '/life/tick 不应包含 ' + key);
  }
  // /travel/tick 也不夹带 capsules/clovers
  const tt = await get('/sharkpig-games/travel/tick');
  for (const key of ['capsules', 'clovers', 'charmId', 'pull']) {
    assert.equal(hasKeyDeep(tt, key), false, '/travel/tick 不应包含 ' + key);
  }

  // 采一株：验证初始可采 + 落盘（让 SAVE 文件存在，后续迁移测试可 patch）
  const clover = await post('/sharkpig-games/life/clover');
  assert.equal(clover.status, 200, '新档初始 3 株 → 可采');
  assert.equal(clover.body.clover.harvested, 1);
  assert.equal(clover.body.clover.left, 2);
  assert.equal(clover.body.secondLife.clovers, 2);
  // V6：采草改加 cloverWallet+1，不再 +邮票
  assert.equal(clover.body.secondLife.gacha.stamps, 10, '采草不再 +邮票');
  assert.equal(clover.body.secondLife.capsules.stamps, 10, 'capsules.stamps 仍镜像 gacha.stamps（不因采草变）');
  assert.equal(clover.body.secondLife.cloverWallet, 1, '采草 → cloverWallet +1');
  assert.equal(clover.body.secondLife.capsules.ownedCount, 0, '采草不碰扭蛋卡册');
  await sleep(80);
  const saved = readSave();
  assert.equal(saved.secondLife.gacha.stamps, 10, '采草后邮票仍 10（V6 不加邮票）');
  assert.equal(saved.secondLife.cloverWallet, 1, 'cloverWallet 已落盘');
  assert.equal(saved.secondLife.clovers, 2);
  assert.equal(saved.secondLife.capsules.stamps, undefined, '状态 capsules 不存 stamps（邮票只在 gacha.stamps）');
});

/* ── 2. 真实用户状态迁移：stamps=1 + 旧 9 卡 + away 霍巴特（明信片已到）→ 11 ── */

test('真实用户状态迁移：gacha.stamps=1 + 旧 9 卡 + away 霍巴特明信片已到 → 迁移 stamps=11、capsules 空、clovers 3、首十连启程保底 SSR；旧数据/只送一次', async () => {
  const now = Date.now();
  const oldCards = {
    'city:newyork': 1,
    'city:reykjavik': 2,
    'city:chengdu': 1,
    'friend:pigeon': 1,
    'friend:grandma': 1,
    'object:ticket': 1,
    'object:shell': 1,
    'object:key': 1,
    'object:lunchbox': 1,
  };
  assert.equal(Object.keys(oldCards).length, 9, '复刻用户旧卡 9 张（含重复瑞克雅未克 ×2）');
  const postcard = {
    id: 'pc-user-hobart-1',
    at: now - 10 * 60 * 1000,
    cityId: 'hobart',
    cityName: '霍巴特',
    image: '/sharkpig-games/travel/photo/hobart.jpg',
    text: '海风把信纸吹得有点皱。',
    caption: '霍巴特的海边',
  };
  patchSave((saved) => {
    const life = saved.secondLife;
    life.status = 'away';
    life.awaySince = now - 60 * 60 * 1000;
    life.trip = {
      cityId: 'hobart',
      startedAt: now - 60 * 60 * 1000,
      dueAt: now + 6 * 60 * 60 * 1000,
      stage: 1,
      seed: 'user-hobart-1',
      postcard,
    };
    life.postcards = [postcard];
    life.stats = { trips: 1, returns: 0, postcards: 1 };
    life.gacha.stamps = 1;
    life.gacha.pulls = 10;
    life.gacha.srPity = 0;
    life.gacha.ssrPity = 0;
    life.gacha.guaranteed = false;
    life.gacha.cards = oldCards;
    delete life.capsules;
    delete life.clovers;
  });
  await reload();

  const s = await get('/sharkpig-games/state');
  const sl = s.secondLife;
  const { g, cap } = assertCapsuleView(sl, { stamps: 11, pulls: 0, clovers: 3 });
  assert.equal(g.stamps, 11, '真实迁移：1 + 10 = 11 张开张邮票');
  assert.equal(cap.stamps, 11, 'capsules.stamps 镜像 11');
  assert.equal(cap.pulls, 0);
  assert.equal(cap.ownedCount, 0);
  assert.deepEqual(cap.owned, {}, 'capsules 空（旧 132 卡不进扭蛋卡册）');
  assert.equal(cap.srPity, 0);
  assert.equal(cap.ssrPity, 0);
  assert.equal(cap.guaranteed, false);
  // 旧数据原样保留
  assert.deepEqual(g.owned, oldCards, '旧 9 张卡（含重复）原样保留（视图 gacha.owned）');
  assert.equal(g.pulls, 10, '旧 gacha.pulls 保留 10');
  assert.equal(g.catalog.length, 132);
  assert.equal(sl.clovers, 3);
  assert.equal(sl.status, 'away', '在途状态保留');
  assert.equal(sl.away, true);
  assert.equal(sl.awayInfo.postcard.cityId, 'hobart', '已到的霍巴特明信片仍在墙上');
  assert.equal(sl.awayInfo.postcard.image, '/sharkpig-games/travel/photo/hobart.jpg');
  // 状态层确实有 welcome 标记（仅状态，不投影）
  await sleep(80);
  // 迁移只读 state 不必落盘；直接看内存/保存（若已落盘也应含 capsules/welcome）
  const savedNow = readSave();
  if (savedNow.secondLife.capsules) {
    assert.equal(savedNow.secondLife.capsules.welcome, true, '持久化 capsules.welcome=true');
    assert.equal(savedNow.secondLife.gacha.stamps, 11, '持久化邮票=11（不重复送）');
  }

  // 首十连：启程保底必含 SSR；11 - 10 = 1 + 重复入账；旧数据不动
  const before = await capsuleBefore();
  assert.equal(before.stamps, 11);
  assert.equal(before.pulls, 0);
  const res = await post('/sharkpig-games/life/capsule', { count: 10 });
  const pull = assertCapsuleResponse(res, { count: 10, before, charmIds: before.charmIds, catalog: before.catalog });
  assert.ok(pull.results.some((r) => r.rarity === 'SSR'), '迁移后首十连必含 SSR（启程保底）');
  if (!pull.results.slice(0, 9).some((r) => r.rarity === 'SSR')) {
    assert.equal(pull.results[9].rarity, 'SSR', '前 9 张无 SSR → 第 10 张必 SSR');
  }
  assert.equal(pull.stampsAfter, 11 - 10 + pull.gained, '11 - 10 + 重复入账');
  assert.equal(res.body.secondLife.capsules.pulls, 10);
  assert.equal(res.body.secondLife.capsules.ownedCount >= 1, true);
  assert.deepEqual(res.body.secondLife.gacha.owned, oldCards, '首十连不动旧 9 张卡');
  assert.equal(res.body.secondLife.gacha.pulls, 10, '旧 gacha.pulls 仍 10');
  assert.equal(res.body.secondLife.status, 'away');
  // 50/50 大保底：最后一次 SSR 是否当期决定 guaranteed
  const ssrResults = pull.results.filter((r) => r.rarity === 'SSR');
  const lastSsr = ssrResults[ssrResults.length - 1];
  assert.equal(pull.guaranteed, !lastSsr.featured, 'guaranteed 取决于最后一次 SSR 是否当期');
  for (const r of ssrResults) {
    assert.ok(CHARM_SSR_IDS.includes(r.charmId), 'SSR 只出 16 只 SSR 小生灵（旧 8 + V7 新 8）');
    assert.equal(r.featured, r.charmId === pull.featuredId);
  }
  assert.ok(res.body.secondLife.capsules.catalog.some((c) => c.id === pull.featuredId));

  // 落盘 + 重载：不重送 10；旧卡/扭蛋结果保留
  await sleep(80);
  const saved = readSave();
  assert.equal(saved.secondLife.gacha.stamps, pull.stampsAfter);
  assert.equal(saved.secondLife.capsules.pulls, 10);
  assert.equal(saved.secondLife.capsules.welcome, true);
  assert.deepEqual(saved.secondLife.gacha.cards, oldCards);
  await reload();
  const after = await get('/sharkpig-games/state');
  const a = after.secondLife;
  assert.equal(a.gacha.stamps, pull.stampsAfter, '重载不重送：11 扣完仍是抽后值');
  assert.equal(a.capsules.stamps, a.gacha.stamps);
  assert.equal(a.capsules.pulls, 10, '扭蛋累计抽数跨重载延续');
  assert.equal(a.clovers, 3);
  assert.deepEqual(a.gacha.owned, oldCards, '旧 9 张卡跨重载保留');
  assert.equal(a.gacha.pulls, 10);
  assert.equal(a.status, 'away');
});

/* ── 3. 单抽/十连：扣票、写小人册、共享邮票、旧 gacha 不动、落盘 ───────────── */

test('/life/capsule 单抽与十连：无需 dev 头、200 快照+pull、扣 1/10、共享邮票、旧 132 卡与旧 gacha 计数不动、落盘不重送', async () => {
  const cards = { 'city:newyork': 1, 'city:reykjavik': 2, 'object:ticket': 1 };
  await setCapsuleState({
    stamps: 20,
    cards,
    gachaPulls: 10,
    caps: { pulls: 0, srPity: 0, ssrPity: 0, guaranteed: false, owned: {}, welcome: true },
    clovers: 3,
  });
  // 单抽
  const before1 = await capsuleBefore();
  assert.equal(before1.stamps, 20);
  assert.equal(before1.pulls, 0);
  const res1 = await post('/sharkpig-games/life/capsule', { count: 1 });
  const pull1 = assertCapsuleResponse(res1, { count: 1, before: before1, charmIds: before1.charmIds, catalog: before1.catalog });
  assert.equal(pull1.stampsAfter, 20 - 1 + pull1.gained);
  assert.equal(pull1.results[0].isNew, true, '空扭蛋卡册 → 首抽必 NEW');
  assert.equal(pull1.results[0].dupStamps, 0);
  assert.equal(res1.body.secondLife.capsules.pulls, 1);
  assert.equal(res1.body.secondLife.capsules.owned[pull1.results[0].charmId], 1);
  assert.deepEqual(res1.body.secondLife.gacha.owned, cards, '扭蛋不动旧 132 卡册');
  assert.equal(res1.body.secondLife.gacha.pulls, 10);
  assert.equal(res1.body.secondLife.gacha.stamps, pull1.stampsAfter, '共享邮票：gacha.stamps 同步');
  // 落盘
  await sleep(80);
  let saved = readSave();
  assert.equal(saved.secondLife.gacha.stamps, pull1.stampsAfter, '单抽已落盘');
  assert.equal(saved.secondLife.capsules.pulls, 1);
  assert.equal(saved.secondLife.capsules.owned[pull1.results[0].charmId], 1);
  assert.deepEqual(saved.secondLife.gacha.cards, cards);

  // 十连（此时 pulls=1；可能触发的是账号第 10 抽：第 9 张位置；不强制要求本次必含 SSR）
  const before2 = await capsuleBefore();
  assert.equal(before2.pulls, 1);
  assert.equal(before2.stamps, pull1.stampsAfter);
  const res2 = await post('/sharkpig-games/life/capsule', { count: 10 });
  const pull2 = assertCapsuleResponse(res2, { count: 10, before: before2, charmIds: before2.charmIds, catalog: before2.catalog });
  assert.equal(pull2.results.length, 10);
  assert.ok(pull2.results.some((r) => r.rarity === 'SR' || r.rarity === 'SSR'), '十连至少一张 SR+');
  assert.equal(pull2.stampsAfter, before2.stamps - 10 + pull2.gained, '20 扣完后：stampsAfter = 抽前 - 10 + 重复');
  assert.equal(res2.body.secondLife.capsules.pulls, 11, '1 + 10');
  assert.deepEqual(res2.body.secondLife.gacha.owned, cards, '十连不动旧卡册');
  assert.equal(res2.body.secondLife.gacha.pulls, 10, '十连不动旧 gacha.pulls');
  // owned = 单抽那只 + 十连结果累加
  const expected = { ...before2.owned };
  for (const r of pull2.results) expected[r.charmId] = (expected[r.charmId] || 0) + 1;
  assert.deepEqual(res2.body.secondLife.capsules.owned, expected, 'owned 是旧卡册 + 本次十连的累加（×N）');
  assert.equal(res2.body.secondLife.capsules.ownedCount, Object.keys(expected).length);
  // 落盘 + 重载：不重送、不重置
  await sleep(80);
  saved = readSave();
  assert.equal(saved.secondLife.gacha.stamps, pull2.stampsAfter);
  assert.equal(saved.secondLife.capsules.pulls, 11);
  assert.deepEqual(saved.secondLife.capsules.owned, expected);
  await reload();
  const after = await get('/sharkpig-games/state');
  assertCapsuleView(after.secondLife, { stamps: pull2.stampsAfter, pulls: 11, clovers: 3 });
  assert.deepEqual(after.secondLife.capsules.owned, expected);
  assert.deepEqual(after.secondLife.gacha.owned, cards);
  assert.equal(after.secondLife.gacha.stamps, pull2.stampsAfter, '重载不重送（约 11 张不会变 21）');
});

/* ── 4. 启程保底：新号首十连必含 SSR；累计第 10 抽单抽必 SSR ───────────────── */

test('启程保底（路由）：新号首十连必含 SSR；capsules.pulls=9 且 ssrPity=9 时单抽必 SSR（走 50/50）；仍共享票/旧卡不动', async () => {
  // 4.1 全新扭蛋状态 + 10 张票 → 十连（累计第 1..10 抽）必含 SSR
  await setCapsuleState({
    stamps: 10,
    cards: { 'city:newyork': 1 },
    gachaPulls: 10,
    caps: { pulls: 0, srPity: 0, ssrPity: 0, guaranteed: false, owned: {}, welcome: true },
  });
  const before = await capsuleBefore();
  const res = await post('/sharkpig-games/life/capsule', { count: 10 });
  const pull = assertCapsuleResponse(res, { count: 10, before, charmIds: before.charmIds, catalog: before.catalog });
  assert.ok(pull.results.some((r) => r.rarity === 'SSR'), '新号第一次十连必含至少 1 张 SSR（启程保底）');
  if (!pull.results.slice(0, 9).some((r) => r.rarity === 'SSR')) {
    assert.equal(pull.results[9].rarity, 'SSR', '前 9 张无 SSR → 第 10 张必 SSR');
  }
  assert.equal(res.body.secondLife.capsules.pulls, 10);
  assert.equal(res.body.secondLife.gacha.stamps, 10 - 10 + pull.gained);
  assert.deepEqual(res.body.secondLife.gacha.owned, { 'city:newyork': 1 }, '旧卡册不动');
  assert.equal(res.body.secondLife.gacha.pulls, 10);
  await sleep(80);
  assert.equal(readSave().secondLife.capsules.pulls, 10);

  // 4.2 累计第 10 抽（pulls=9, ssrPity=9；前 9 抽无 SSR）→ 单抽必 SSR（即使基础随机位是 R）
  await setCapsuleState({
    stamps: 5,
    cards: { 'city:newyork': 1 },
    gachaPulls: 10,
    caps: { pulls: 9, srPity: 0, ssrPity: 9, guaranteed: false, owned: {}, welcome: true },
  });
  const before10 = await capsuleBefore();
  assert.equal(before10.pulls, 9);
  assert.equal(before10.ssrPity, 9);
  const res10 = await post('/sharkpig-games/life/capsule', { count: 1 });
  const pull10 = assertCapsuleResponse(res10, { count: 1, before: before10, charmIds: before10.charmIds, catalog: before10.catalog });
  assert.equal(pull10.results[0].rarity, 'SSR', '累计第 10 抽（前 9 抽无 SSR）必为 SSR（启程保底）');
  assert.ok(CHARM_SSR_IDS.includes(pull10.results[0].charmId));
  assert.equal(pull10.results[0].isNew, true, '空卡册 → SSR 必 NEW');
  assert.equal(pull10.results[0].dupStamps, 0);
  assert.equal(pull10.ssrPity, 0, 'SSR 后 ssrPity 归零');
  assert.equal(res10.body.secondLife.capsules.pulls, 10);
  assert.equal(res10.body.secondLife.gacha.stamps, 5 - 1, '新卡 → 5 - 1 = 4');
  assert.equal(pull10.guaranteed, !pull10.results[0].featured, '启程 SSR 走 50/50 大保底');
  if (pull10.results[0].featured) assert.equal(pull10.results[0].charmId, pull10.featuredId);
  assert.ok(CHARM_SSR_IDS.includes(res10.body.secondLife.capsules.featuredId), '快照 featuredId 仍是 SSR charm');
  assert.deepEqual(res10.body.secondLife.gacha.owned, { 'city:newyork': 1 }, '旧卡册不动');
  await sleep(80);
  const saved = readSave();
  assert.equal(saved.secondLife.capsules.pulls, 10, '累计第 10 抽已落盘');
  assert.equal(saved.secondLife.gacha.stamps, 4);
});

/* ── 5. 失败：no-stamps / bad-count；不扣票、不改状态、不落盘；无需 dev 头 ────── */

test('失败分支：400 no-stamps / bad-count / bad-request；不扣票、不改胶囊/保底/旧卡、不落盘；无需 dev 头', async () => {
  // 0 张
  await setCapsuleState({
    stamps: 0,
    cards: { 'city:newyork': 1 },
    gachaPulls: 10,
    caps: { pulls: 4, srPity: 2, ssrPity: 10, guaranteed: true, owned: { cloud: 2 }, welcome: true },
    clovers: 2,
  });
  const before = await capsuleBefore();
  assert.equal(before.stamps, 0);
  const slBefore = (await get('/sharkpig-games/state')).secondLife;
  assert.equal(slBefore.capsules.ownedCount, 1, '测试夹具：已有 cloud ×2');
  let res = await post('/sharkpig-games/life/capsule', { count: 1 });
  assert.equal(res.status, 400, '0 张单抽应 400');
  assert.equal(res.body.ok, false);
  assert.equal(res.body.reason, 'no-stamps');
  assert.equal(res.body.pull, undefined);
  let now = await get('/sharkpig-games/state');
  assert.deepEqual(now.secondLife, slBefore, 'no-stamps 不改状态（票/胶囊/保底/旧卡/三叶草/旅行全不动）');
  res = await post('/sharkpig-games/life/capsule', { count: 10 });
  assert.equal(res.status, 400);
  assert.equal(res.body.reason, 'no-stamps');
  await sleep(80);
  assert.equal(readSave().secondLife.gacha.stamps, 0, '失败不落盘脏数据');

  // 9 张：十连 no-stamps；单抽可以
  await setCapsuleState({ stamps: 9, cards: { 'city:newyork': 1 }, gachaPulls: 10, caps: { pulls: 4, srPity: 2, ssrPity: 10, guaranteed: true, owned: { cloud: 2 }, welcome: true } });
  const nineBefore = await capsuleBefore();
  res = await post('/sharkpig-games/life/capsule', { count: 10 });
  assert.equal(res.status, 400, '9 张十连应 400');
  assert.equal(res.body.reason, 'no-stamps');
  let cur = await capsuleBefore();
  assert.equal(cur.stamps, 9, '9 张十连失败后邮票仍 9');
  assert.equal(cur.pulls, nineBefore.pulls);
  res = await post('/sharkpig-games/life/capsule', { count: 1 });
  assert.equal(res.status, 200, '9 张单抽应成功');
  assert.equal(res.body.pull.spent, 1);
  assert.equal(res.body.secondLife.gacha.stamps, 9 - 1 + res.body.pull.gained);
  assert.equal(res.body.secondLife.capsules.pulls, 5);

  // 非法 count：只认数字 1 / 10；不改任何状态
  await setCapsuleState({
    stamps: 50,
    cards: { 'city:newyork': 1 },
    gachaPulls: 10,
    caps: { pulls: 3, srPity: 2, ssrPity: 10, guaranteed: true, owned: { cloud: 2 }, welcome: true },
    clovers: 2,
  });
  await capsuleBefore();
  const slBase = (await get('/sharkpig-games/state')).secondLife;
  for (const body of [{ count: 5 }, { count: 0 }, { count: 2 }, { count: 11 }, { count: -1 }, { count: 1.5 }, { count: '10' }, { count: '1' }, { count: null }, { count: true }, { count: [10] }, {}]) {
    const rr = await post('/sharkpig-games/life/capsule', body);
    assert.equal(rr.status, 400, '非法 count 应 400: ' + JSON.stringify(body));
    assert.equal(rr.body.ok, false);
    assert.equal(rr.body.reason, 'bad-count', 'reason 应为 bad-count: ' + JSON.stringify(body));
    assert.equal(rr.body.pull, undefined);
  }
  assert.deepEqual((await get('/sharkpig-games/state')).secondLife, slBase, '非法 count 不改状态（票/胶囊/保底/旧卡/三叶草全不动）');
  // 非对象 JSON body → 通用 bad-request
  const arrRes = await post('/sharkpig-games/life/capsule', null, { rawBody: '[]' });
  assert.equal(arrRes.status, 400);
  assert.equal(arrRes.body.reason, 'bad-request');
  assert.deepEqual((await get('/sharkpig-games/state')).secondLife, slBase, 'bad-request 不改状态');
  // 无 dev 头也能准确拿到 bad-count（不是 403）
  const noDev = await post('/sharkpig-games/life/capsule', { count: 3 });
  assert.equal(noDev.status, 400);
  assert.equal(noDev.body.reason, 'bad-count');
  // 失败不消耗邮票：合法单抽仍从 50 扣 1
  const ok = await post('/sharkpig-games/life/capsule', { count: 1 });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.pull.spent, 1);
  assert.equal(ok.body.secondLife.capsules.stamps, 50 - 1 + ok.body.pull.gained);
  assert.equal(ok.body.secondLife.capsules.pulls, 4);
});

/* ── 6. 三叶草：POST /life/clover；0 株 400 no-clover；上限/落盘 ──────────────── */

test('V6 /life/clover：采一株 clovers-1、cloverWallet+1（不再 +邮票）；0 株 → 400 no-clover；钱包 9999 上限；落盘；不碰扭蛋/旧卡', async () => {
  const caps = { pulls: 2, srPity: 1, ssrPity: 6, guaranteed: true, owned: { cloud: 2 }, welcome: true };
  const cards = { 'city:newyork': 1 };
  await setCapsuleState({ stamps: 20, cards, gachaPulls: 10, caps, clovers: 3, cloverWallet: 0 });
  let res = await post('/sharkpig-games/life/clover'); // 无 body、无 dev
  assert.equal(res.status, 200, '有 3 株 → 采一株 200');
  assert.deepEqual(res.body.clover, { harvested: 1, left: 2 });
  assert.equal(res.body.secondLife.clovers, 2);
  assert.equal(res.body.secondLife.gacha.stamps, 20, 'V6：采一株不再 +邮票');
  assert.equal(res.body.secondLife.capsules.stamps, 20, 'capsules.stamps 仍镜像（不因采草变）');
  assert.equal(res.body.secondLife.cloverWallet, 1, '采一株 → cloverWallet +1');
  assert.equal(res.body.secondLife.capsules.pulls, 2, '采草不算抽数/不动保底');
  assert.equal(res.body.secondLife.capsules.srPity, 1);
  assert.equal(res.body.secondLife.capsules.ssrPity, 6);
  assert.equal(res.body.secondLife.capsules.guaranteed, true);
  assert.deepEqual(res.body.secondLife.capsules.owned, { cloud: 2 }, '采草不动扭蛋卡册');
  assert.deepEqual(res.body.secondLife.gacha.owned, cards, '采草不动旧 132 卡册');
  assert.equal(res.body.secondLife.gacha.pulls, 10);
  assert.ok(Array.isArray(res.body.secondLife.capsules.catalog) && res.body.secondLife.capsules.catalog.length === 64, '采草返回完整快照（含 capsules）');
  await sleep(80);
  let saved = readSave();
  assert.equal(saved.secondLife.clovers, 2, '采草已落盘');
  assert.equal(saved.secondLife.gacha.stamps, 20, 'V6：采草不改邮票（落盘）');
  assert.equal(saved.secondLife.cloverWallet, 1, 'cloverWallet 已落盘');
  // 再采两株 → 0
  res = await post('/sharkpig-games/life/clover');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.clover, { harvested: 1, left: 1 });
  res = await post('/sharkpig-games/life/clover');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.clover, { harvested: 1, left: 0 });
  assert.equal(res.body.secondLife.clovers, 0);
  assert.equal(res.body.secondLife.gacha.stamps, 20, '采 3 株也不再 +邮票');
  assert.equal(res.body.secondLife.cloverWallet, 3, '采 3 株 → 钱包 3');
  // 0 株 → 400 no-clover，不改状态
  const before = await capsuleBefore();
  assert.equal(before.clovers, 0);
  const beforeStr = JSON.stringify(before);
  res = await post('/sharkpig-games/life/clover');
  assert.equal(res.status, 400, '0 株应 400');
  assert.equal(res.body.ok, false);
  assert.equal(res.body.reason, 'no-clover');
  assert.equal(res.body.clover, undefined);
  assert.equal(JSON.stringify(await capsuleBefore()), beforeStr, 'no-clover 不改状态（邮票/三叶草/胶囊全不动）');
  // 补到 1 株：可采；钱包 9999 上限时仍可采、钱包不再涨、邮票不变
  await setCapsuleState({ stamps: 9999, clovers: 1, cloverWallet: 9999, caps, cards });
  res = await post('/sharkpig-games/life/clover');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.clover, { harvested: 1, left: 0 });
  assert.equal(res.body.secondLife.clovers, 0);
  assert.equal(res.body.secondLife.gacha.stamps, 9999, '邮票上限 9999（采草不再改邮票）');
  assert.equal(res.body.secondLife.cloverWallet, 9999, '钱包上限 9999');
  assert.equal(res.body.secondLife.capsules.stamps, 9999);
  // 再无株 → no-clover
  res = await post('/sharkpig-games/life/clover');
  assert.equal(res.status, 400);
  assert.equal(res.body.reason, 'no-clover');
});

/* ── 7. V6 归来：三叶草补到 3（不叠加）+ cloverWallet 6..10；邮票只按新卡；不再 +10 ── */

test('V6 归来：away 到点后 clovers 0 → 3、cloverWallet +6..10、邮票只按首次收录新卡（无 +10）；扭蛋状态/旧卡不变；再 tick 不重复；/life/see 快照', async () => {
  const now = Date.now();
  await setCapsuleState({
    stamps: 5,
    cards: { 'city:newyork': 1, 'city:reykjavik': 2 },
    gachaPulls: 10,
    caps: { pulls: 2, srPity: 3, ssrPity: 20, guaranteed: true, owned: { cloud: 1 }, welcome: true },
    clovers: 0,
    cloverWallet: 0,
  });
  patchSave((saved) => {
    const life = saved.secondLife;
    life.status = 'away';
    life.awaySince = now - 2 * 60 * 60 * 1000;
    life.trip = {
      cityId: 'chengdu',
      startedAt: now - 2 * 60 * 60 * 1000,
      dueAt: now - 1000, // 已到归期
      stage: 1,
      seed: 'clover-return-trip',
    };
    life.postcards = [];
    life.stats = { trips: 1, returns: 0, postcards: 0 };
  });
  await reload();
  // 调度器每秒 tick：等它把到点的 trip 结算掉（/travel/tick 只读，不触发 tick）
  const s = await waitFor((x) => x.secondLife && x.secondLife.status === 'home' && x.secondLife.returns.length >= 1, '归来');
  const sl = s.secondLife;
  assert.equal(sl.status, 'home', '到点已归来');
  assert.equal(sl.returns.length >= 1, true, '归来已入库');
  // V6：无每趟 +10；邮票只按本趟首次收录的新卡（album 里 tripAt=本趟 startedAt 的新卡；若同 id 已有则只是复本、无邮票）
  const startedAt = now - 2 * 60 * 60 * 1000;
  const tripCards = sl.album.cards.filter((c) => c.tripAt === startedAt);
  const newStamps = tripCards.reduce((n, c) => n + ({ R: 1, SR: 2, SSR: 3 }[c.rarity] || 0), 0);
  assert.ok(tripCards.length >= 1 && newStamps > 0, '归来生成明信片新卡 → 至少主城卡 + 邮票');
  const expectedStamps = 5 + newStamps;
  const expectedWallet = cloverIncomeFor('clover-return-trip');
  assert.ok(expectedWallet >= 6 && expectedWallet <= 10);
  const { g, cap } = assertCapsuleView(sl, { stamps: expectedStamps, pulls: 2, clovers: 3 });
  assert.equal(g.stamps, expectedStamps, 'V6：5 + 新卡首次收录邮票（不再 +10）');
  assert.equal(cap.stamps, expectedStamps, '共享邮票镜像');
  assert.equal(sl.cloverWallet, expectedWallet, 'V6：归来 cloverWallet += 6..10');
  assert.equal(sl.clovers, 3, '0 株归来补到 3（不叠加）');
  assert.equal(cap.pulls, 2, '归来不动扭蛋累计抽数/保底/卡册');
  assert.equal(cap.srPity, 3);
  assert.equal(cap.ssrPity, 20);
  assert.equal(cap.guaranteed, true);
  assert.deepEqual(cap.owned, { cloud: 1 }, '归来不动扭蛋卡册');
  assert.deepEqual(g.owned, { 'city:newyork': 1, 'city:reykjavik': 2 }, '归来不动旧卡册');
  assert.equal(g.pulls, 10);
  // 再等一拍 tick：不重复加票/不重复补三叶草/不重复结算
  await sleep(1300);
  const again = await get('/sharkpig-games/state');
  assert.equal(again.secondLife.gacha.stamps, expectedStamps, '再 tick 不重复加邮票');
  assert.equal(again.secondLife.clovers, 3);
  assert.equal(again.secondLife.cloverWallet, expectedWallet, '再 tick 不重复加钱包');
  assert.equal(again.secondLife.returns.length, sl.returns.length, '未看归来不重复结算');
  // 采一株：clovers 2、钱包 +1；邮票不变；再等 tick 仍不重复补
  const clover = await post('/sharkpig-games/life/clover');
  assert.equal(clover.status, 200);
  assert.deepEqual(clover.body.clover, { harvested: 1, left: 2 });
  assert.equal(clover.body.secondLife.gacha.stamps, expectedStamps, '采草不再 +邮票');
  assert.equal(clover.body.secondLife.cloverWallet, expectedWallet + 1, '采草 → 钱包 +1');
  await sleep(1300);
  const afterHarvest = await get('/sharkpig-games/state');
  assert.equal(afterHarvest.secondLife.clovers, 2, '归来后采过一株，不会又被 tick 补回 3');
  assert.equal(afterHarvest.secondLife.gacha.stamps, expectedStamps);
  assert.equal(afterHarvest.secondLife.cloverWallet, expectedWallet + 1);

  // /life/see 合约不变：仍返回完整快照（自动带 capsules/clovers），只消未看标记
  const ret = sl.latestReturn;
  assert.ok(ret && ret.id);
  const seen = await post('/sharkpig-games/life/see', { id: ret.id });
  assert.equal(seen.status, 200);
  assert.equal(seen.body.secondLife.returns.find((r) => r.id === ret.id).seen, true);
  assert.ok(Array.isArray(seen.body.secondLife.capsules.catalog) && seen.body.secondLife.capsules.catalog.length === 64, '/life/see 快照含 capsules');
  assert.equal(seen.body.secondLife.clovers, 2, '/life/see 快照含 clovers');
  assert.equal(seen.body.secondLife.capsules.stamps, expectedStamps);
  assert.equal(seen.body.secondLife.gacha.stamps, expectedStamps);
  assert.equal(seen.body.secondLife.cloverWallet, expectedWallet + 1, '/life/see 快照含 cloverWallet');
});

/* ── 8. 旧 /life/gacha 仍可用 + 与 capsules 共享邮票；capsules 与旧卡互不污染 ──── */

test('旧 /life/gacha 保留：仍可抽 132 卡；只动旧 gacha 与共享邮票（capsules.stamps 镜像），不动扭蛋卡册/抽数/三叶草', async () => {
  await setCapsuleState({
    stamps: 20,
    cards: { 'city:newyork': 1 },
    gachaPulls: 10,
    caps: { pulls: 2, srPity: 1, ssrPity: 6, guaranteed: true, owned: { cloud: 2, stamp: 1 }, welcome: true },
    clovers: 2,
  });
  const before = await capsuleBefore();
  const res = await post('/sharkpig-games/life/gacha', { count: 1 });
  assert.equal(res.status, 200, '旧 /life/gacha 仍 200');
  const pull = res.body.pull;
  assert.ok(pull && Array.isArray(pull.results) && pull.results.length === 1);
  assert.equal(pull.count, 1);
  assert.equal(pull.spent, 1);
  assert.ok(pull.results[0].cardId.includes(':'), '旧 gacha 结果仍是 cardId');
  const after = await get('/sharkpig-games/state');
  const a = after.secondLife;
  assert.equal(a.gacha.stamps, 20 - 1 + pull.gained, '旧 gacha 与 capsules 共享同一罐邮票');
  assert.equal(a.capsules.stamps, a.gacha.stamps, 'capsules.stamps 镜像同步旧 gacha 扣票');
  assert.equal(a.gacha.pulls, 11, '旧 gacha.pulls +1');
  assert.equal(a.capsules.pulls, 2, '旧 gacha 不动 capsules.pulls');
  assert.equal(a.capsules.srPity, 1);
  assert.equal(a.capsules.ssrPity, 6);
  assert.equal(a.capsules.guaranteed, true);
  assert.deepEqual(a.capsules.owned, { cloud: 2, stamp: 1 }, '旧 gacha 不动扭蛋卡册');
  assert.equal(a.clovers, 2, '旧 gacha 不动三叶草');
  assert.equal(a.gacha.catalog.length, 132);
  assert.equal(a.gacha.ownedCount >= 1, true);
  // 扭蛋也不动旧 gacha（反向）：单抽只增 capsules、共享邮票；旧 gacha owned/pulls/保底不变
  const before2 = await capsuleBefore();
  const res2 = await post('/sharkpig-games/life/capsule', { count: 1 });
  assert.equal(res2.status, 200);
  const p2 = res2.body.pull;
  assert.equal(res2.body.secondLife.gacha.stamps, before2.stamps - 1 + p2.gained);
  assert.equal(res2.body.secondLife.capsules.stamps, res2.body.secondLife.gacha.stamps);
  assert.equal(res2.body.secondLife.gacha.pulls, 11, '扭蛋不动旧 gacha.pulls');
  assert.deepEqual(res2.body.secondLife.gacha.owned, a.gacha.owned, '扭蛋不动旧 132 卡册');
  assert.equal(res2.body.secondLife.gacha.srPity, a.gacha.srPity);
  assert.equal(res2.body.secondLife.gacha.ssrPity, a.gacha.ssrPity);
  assert.equal(res2.body.secondLife.gacha.guaranteed, a.gacha.guaranteed);
  assert.equal(res2.body.secondLife.capsules.pulls, before2.pulls + 1);
});

/* ── 9. /life/art：v7 优先（V7 新 24）→ v5（旧 40 + 场景）→ v3 回落 → 根旧图；64 charm + 24 明信片可服务 ── */

test('/life/art：v7 优先（V7 新 charm 24）、v5（旧 40 charm + capsule-machine/room-v5/postcard-*）、v3 回落（旧 132 卡/clover）；穿越/非法名 404；全部 64 charm 素材 200', async () => {
  const fetchArt = async (name) => {
    const r = await fetch(host.url + '/sharkpig-games/life/art/' + name);
    return { r, buf: Buffer.from(await r.arrayBuffer()) };
  };
  // v7 新素材（ETag 前缀 v7- 证明优先从 assets/travel/v7 取；V7 charm 图由 asset-forge 产出，已落盘的都应 200）
  for (const name of ['charm-suitcase_sprite.png', 'charm-atlas_moth.png', 'charm-bento_box.png', 'charm-picnic_cloth.png', 'charm-stargazer.png']) {
    assert.equal(existsSync(join(process.cwd(), 'assets', 'travel', 'v7', name)), true, 'v7 素材应已落盘: ' + name);
    const { r, buf } = await fetchArt(name);
    assert.equal(r.status, 200, 'v7 素材应 200: ' + name);
    assert.match(r.headers.get('content-type') || '', /image\/png/, 'v7 charm 是透明 PNG: ' + name);
    assert.ok(buf.length > 1000, 'v7 图片内容不应为空: ' + name);
    assert.match(r.headers.get('etag') || '', /^"v7-/, 'V7 新 charm 应优先来自 v7 目录: ' + name);
  }
  // v5 新素材（ETag 前缀 v5- 证明优先从 assets/travel/v5 取）
  const v5Names = [
    'capsule-machine.png', 'room-v5.jpg', 'post-v5.jpg', 'room-v5-fg.png', 'post-v5-fg.png',
    'charm-cloud.png', 'charm-moon_cat.png', 'charm-stamp.png', 'charm-star_snail.png',
    'postcard-chengdu.jpg', 'postcard-hobart.jpg',
  ];
  for (const name of v5Names) {
    const { r, buf } = await fetchArt(name);
    assert.equal(r.status, 200, 'v5 素材应 200: ' + name);
    assert.match(r.headers.get('content-type') || '', /image\/(jpeg|png)/, '应是图片: ' + name);
    assert.ok(buf.length > 1000, '图片内容不应为空: ' + name);
    assert.match(r.headers.get('etag') || '', /^"v5-/, '应优先来自 v5 目录: ' + name);
  }
  // v3 回落（旧卡/旧场景/三叶草/包裹/邮筒/信封卡背）：ETag 前缀 v3-
  for (const name of ['friend-grandma.jpg', 'object-toy_cat.jpg', 'scene-post.jpg', 'envelope-sealed.jpg', 'card-back.jpg', 'clover.png', 'parcel.png', 'postbox.png']) {
    const { r, buf } = await fetchArt(name);
    assert.equal(r.status, 200, 'v3 回落应 200: ' + name);
    assert.match(r.headers.get('content-type') || '', /image\/(jpeg|png)/);
    assert.ok(buf.length > 1000);
    assert.match(r.headers.get('etag') || '', /^"v3-/, '应来自 v3 目录: ' + name);
  }
  // 根旧场景回落（V5 舞台可直接 /life/art/yard.jpg、/life/art/room.jpg 取旧图）
  for (const name of ['yard.jpg', 'room.jpg']) {
    const { r } = await fetchArt(name);
    assert.equal(r.status, 200, '根目录旧场景回落应 200: ' + name);
    assert.match(r.headers.get('content-type') || '', /image\/jpeg/);
    assert.match(r.headers.get('etag') || '', /^"travel-/);
  }
  // 64 只 charm 图：旧 40 走 v5（ETag v5-）；V7 新 24 走 v7（ETag v7-）。
  // 注：V7 新图由 asset-forge 产出；尚未落盘的 V7 图跳过并统计（落盘后自动校验其 v7 ETag/PNG/内容）。
  const s = await get('/sharkpig-games/state');
  const catalog = s.secondLife.capsules.catalog;
  assert.equal(catalog.length, 64);
  const v7Set = new Set(CHARM_V7_IDS);
  const missingV7 = [];
  let servedV7 = 0;
  for (const c of catalog) {
    const name = c.image.slice('/sharkpig-games/life/art/'.length);
    const isV7 = v7Set.has(c.id);
    if (isV7 && !existsSync(join(process.cwd(), 'assets', 'travel', 'v7', name))) {
      missingV7.push(c.id);
      continue; // asset-forge 还在出图；缺图不作为当前核心/路由回归失败
    }
    const { r, buf } = await fetchArt(name); // fetchArt 已读完 body；不要再对 r 二次读取
    assert.equal(r.status, 200, 'charm 图应可访问: ' + c.image);
    assert.match(r.headers.get('content-type') || '', /image\/png/, 'charm 是透明 PNG: ' + c.id);
    assert.ok(buf.length > 1000, 'charm 图片内容不应为空: ' + c.id);
    assert.match(r.headers.get('etag') || '', isV7 ? /^"v7-/ : /^"v5-/, 'charm 图目录: ' + c.id);
    if (isV7) servedV7 += 1;
  }
  assert.equal(servedV7 + missingV7.length, 24, 'V7 新 24 只：已出图校验 + 待出图统计 = 24');
  // 24 只 V7 图现已全部落盘 → 全部必须已校验 200/PNG/v7 ETag；若 asset-forge 尚缺图会给出明确清单
  assert.equal(missingV7.length, 0, 'V7 24 只 charm 图应全部落盘（当前缺 ' + missingV7.length + '：' + missingV7.join(',') + '）');
  // 24 张原创明信片插画（spec §6.2）都存在并可服务（v5）
  for (const city of POSTCARD_CITIES) {
    const { r, buf } = await fetchArt('postcard-' + city + '.jpg');
    assert.equal(r.status, 200, '明信片插画应可访问: postcard-' + city + '.jpg');
    assert.match(r.headers.get('content-type') || '', /image\/jpeg/);
    assert.match(r.headers.get('etag') || '', /^"v5-/);
    assert.ok(buf.length > 1000);
  }
  // 条件请求：同 ETag → 304
  {
    const first = await fetch(host.url + '/sharkpig-games/life/art/charm-cloud.png');
    const etag = first.headers.get('etag');
    await first.arrayBuffer();
    assert.ok(etag);
    const second = await fetch(host.url + '/sharkpig-games/life/art/charm-cloud.png', { headers: { 'if-none-match': etag } });
    assert.equal(second.status, 304, '同 ETag 应 304');
  }
  // 穿越 / 非法文件名仍 404（允许 `_` 不等于放开目录）
  for (const bad of [
    '../state', '..%2Fstate', '..%2F..%2Fpackage.json', 'charm-cloud.png%2F..%2Fstate',
    'friend-grandma.jpg%2F..%2Fstate', 'charm-cloud.png/..', 'charm-cloud.svg', 'FRIEND-GRANDMA.JPG',
    'charm-cloud.png%00.jpg', 'no-such.png', '', 'charm-cloud.PNG', 'sub/charm-cloud.png',
  ]) {
    const r = await fetch(host.url + '/sharkpig-games/life/art/' + bad);
    assert.equal(r.status, 404, '应拒绝：' + bad);
    await r.arrayBuffer().catch(() => {});
  }
});
