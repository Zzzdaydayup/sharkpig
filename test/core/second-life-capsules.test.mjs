/**
 * test/core/second-life-capsules.test.mjs —— Travel V5 扭蛋机 + V7 旅装新系列（64 小生灵）+ 三叶草 + 迁移
 *
 * 单独跑：node --test test/core/second-life-capsules.test.mjs
 * 不启宿主、不读写存档、不联网、不用真实随机；now / seed 全部固定，结果可重放。
 *
 * 覆盖 TRAVEL-V5 §3.4 / §6.1 验收：
 *   · 64 张 charm 目录（16 SSR 小生灵 / 24 SR 小物 / 24 R 小贴纸；旧 40 在前、V7 旅装新 24 在后）：id 顺序、名称、quip、image；
 *   · 本期 UP 从 16 只 SSR 里按 7 天桶轮换（旧 8 → V7 新 8）；投影与抽卡共用同一个函数；
 *   · 规则与旧 gacha 完全一致：SSR 3% / SR 17% / R 80%；SR+ 10 抽；SSR 60 抽；50/50 + 歪了下次必出；
 *     启程保底（前 10 抽内必出 SSR）；十连=连续 10 单抽且必含 SR+；重复 R+1/SR+3/SSR+10；单抽 1/十连 10；
 *   · 迁移：旧 gacha 存在且 capsules 缺失 → 初始化 capsules、gacha.stamps +10（仅一次）；旧卡/旧计数保留；
 *     新档/空档不双送；已有 capsules 不重送；clovers 默认 3、坏值 clamp；
 *   · 三叶草：采一株 -1、gacha.stamps +1（上限 9999）；0 株 → no-clover；归来补到 3（不叠加）；
 *   · 共享邮票：capsules 视图 stamps 镜像 gacha.stamps；旧 /life/gacha 不动 capsules，新扭蛋不动旧 132 卡；
 *   · 视图 capsules/clovers 字段、坏档安全、不泄露内部（无 welcome/seed/下一张）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as Cap from '../../core/second-life-capsules.js';
import * as SL from '../../core/second-life.js';
import { secondLifeView } from '../../core/second-life-view.js';
import { GACHA_RULES, SL_CARDS, emptyGacha } from '../../core/second-life-gacha.js';
import { cloverIncomeFor } from '../../core/second-life-v6.js';

const {
  SSR_CHARM_IDS, SR_CHARM_IDS, R_CHARM_IDS, SL_CHARMS, CHARM_CATALOG, CHARM_BY_ID, CAPSULE_RULES,
  emptyCapsules, normalizeCapsules, normalizeClovers, featuredCharmId, featuredCharm, drawCapsules,
} = Cap;
const {
  emptySecondLife, normalizeSecondLife, pullCapsules, harvestClover, pullGacha, tickSecondLife, SL_TIMING,
} = SL;

const T0 = 1_700_000_000_000;
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

const clone = (v) => JSON.parse(JSON.stringify(v));
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const k of Object.keys(o)) deepFreeze(o[k]);
  }
  return o;
}

function collectKeys(v, acc = new Set()) {
  if (Array.isArray(v)) {
    for (const x of v) collectKeys(x, acc);
  } else if (v && typeof v === 'object') {
    for (const [k, val] of Object.entries(v)) {
      acc.add(k);
      collectKeys(val, acc);
    }
  }
  return acc;
}

/** 64 个名称（顺序：SSR 16 → SR 24 → R 24；同稀有度旧 40 在前、V7 旅装新 24 在后）。 */
const EXPECT_NAMES = [
  '糖霜云', '月光猫', '纸鹤邮差', '小太阳灯', '露水精灵', '星屑蜗牛', '风铃鳐', '时间茶壶',
  '行李箱精灵', '地图蛾', '车票虫', '邮戳鸟', '守港小灯塔', '云上缆车', '雨衣精灵', '观星小镜',
  '打鼾茶壶', '海盐瓶', '邮戳印章', '雪球', '音乐盒', '小盆栽', '烛台', '放大镜',
  '小罗盘', '布丁', '风铃', '织毛线的小蜘蛛', '贝壳收音机', '星星罐', '墨水瓶', '旅行枕',
  '旅行便当盒', '野餐布', '检票小夹', '晴雨小伞', '保温小壶', '地图折页', '旅行水晶球', '手杖先生',
  '小邮票', '纸船', '钥匙圈', '小徽章', '贝壳', '纽扣', '羽毛', '小石子',
  '糖纸', '干花', '车票', '地图碎片', '小铃铛', '瓶盖', '小木夹', '贴纸',
  '行李牌', '条纹旅行袜', '云朵眼罩', '小胶卷', '小火车哨', '搪瓷小杯', '乘车小币', '小创可贴',
];
const EXPECT_IDS = [...SSR_CHARM_IDS, ...SR_CHARM_IDS, ...R_CHARM_IDS];

const CAPSULE_KEYS = [
  'beginnerSSR', 'bonds', 'bondLevelNames', 'bondNames', 'catalog', 'featured', 'featuredId',
  'guaranteed', 'owned', 'ownedCount', 'pulls', 'rules', 'srPity', 'ssrPity', 'stamps', 'weekly',
];
const CHARM_KEYS = ['id', 'image', 'name', 'quip', 'rarity'];
// 视图里每张 charm 额外带只读内容字段 lore（小传）与 note（邮差便笺）；核心 SL_CHARMS 仍是原 5 项。
const VIEW_CHARM_KEYS = ['id', 'image', 'lore', 'name', 'note', 'quip', 'rarity'];
const PULL_KEYS = ['count', 'featuredId', 'gained', 'guaranteed', 'results', 'spent', 'srPity', 'ssrPity', 'stampsAfter'];
// V6：results 增 copies/bond（drawn 之后份数/羁绊阶）；dupStamps 恒 0。
const RESULT_KEYS = ['bond', 'charmId', 'copies', 'dupStamps', 'featured', 'isNew', 'rarity'];
const RULES_EXPECT = {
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

/** 只读的「全新无保底」capsules（给 drawCapsules 用）。 */
const FRESH_CAPS = Object.freeze(emptyCapsules());

/** 构造带指定 gacha/capsules/clovers 的整份 state（走 normalize）。 */
function mkState({ gacha = {}, capsules = {}, clovers, extra = {} } = {}) {
  const raw = {
    ...emptySecondLife(),
    gacha: { ...emptyGacha(), ...gacha },
    capsules: { ...emptyCapsules(), ...capsules },
    ...extra,
  };
  if (clovers !== undefined) raw.clovers = clovers;
  return { secondLife: normalizeSecondLife(raw), inventory: {} };
}

/** 把 pullCapsules/tick 的结果并回整份 state。 */
function merge(state, r) {
  const next = { ...state, secondLife: r.secondLife };
  if (r.inventory) next.inventory = r.inventory;
  return next;
}

/** 在当前 capsules 状态（克隆）上找第一个能抽出指定稀有度的 seed。 */
function findSeed(capsules, stamps, want, { now = T0, max = 3000 } = {}) {
  for (let i = 0; i < max; i++) {
    const seed = 'cfind-' + want + '-' + i;
    const r = drawCapsules({ capsules, stamps, count: 1, now, seed });
    if (r.ok && r.pull.results[0].rarity === want) return seed;
  }
  throw new Error('找不到基础稀有度为 ' + want + ' 的 seed');
}

/** 在强制 SSR（ssrPity=59）的状态上找 seed：featured=true（当期）或 false（歪了）。 */
function findSsrSeed(capsules, stamps, wantFeatured, { now = T0, max = 500 } = {}) {
  for (let i = 0; i < max; i++) {
    const seed = 'cssr-' + (wantFeatured ? 'hit' : 'miss') + '-' + i;
    const r = drawCapsules({ capsules, stamps, count: 1, now, seed });
    if (r.ok && r.pull.results[0].rarity === 'SSR' && r.pull.results[0].featured === wantFeatured) return seed;
  }
  throw new Error('找不到 SSR featured=' + wantFeatured + ' 的 seed');
}

/** 校验一次 pull 的结构与账目（不假设具体抽到哪只/哪个保底分支）。 */
function assertPull(pull, { count, beforeStamps, now = T0 }) {
  assert.ok(isObj(pull), 'pull 必须是对象');
  assert.deepEqual(Object.keys(pull).sort(), [...PULL_KEYS].sort(), 'pull 字段必须严格为 10 个（不含 pulls）');
  assert.equal(Object.hasOwn(pull, 'pulls'), false, 'pull 里没有 pulls（累计抽数在快照 capsules.pulls）');
  assert.equal(pull.count, count);
  const cost = count === 1 ? 1 : 10;
  assert.equal(pull.spent, cost, '单抽 1 / 十连 10');
  assert.equal(pull.featuredId, featuredCharmId(now), 'featuredId 必须用与视图同一个函数（charm id）');
  assert.ok(SSR_CHARM_IDS.includes(pull.featuredId), 'featuredId 必须是 16 只 SSR 之一');
  assert.equal(typeof pull.gained, 'number');
  assert.ok(Array.isArray(pull.results) && pull.results.length === count);
  let dupSum = 0;
  const seen = {};
  for (const res of pull.results) {
    assert.deepEqual(Object.keys(res).sort(), [...RESULT_KEYS].sort(), 'V6 result 字段必须严格为 7 个（含 copies/bond）');
    assert.equal(Object.hasOwn(res, 'cardId'), false, '扭蛋结果用 charmId，不用 cardId');
    const charm = CHARM_BY_ID[res.charmId];
    assert.ok(charm, '结果 charm 必须在 64 只目录里: ' + res.charmId);
    assert.equal(res.rarity, charm.rarity, 'rarity 必须与卡面一致');
    assert.equal(typeof res.isNew, 'boolean');
    // V6：重复不返邮票（dupStamps 恒 0）；copies=抽后份数；bond=由份数派生的羁绊阶。
    assert.equal(res.dupStamps, 0, 'V6：重复不返邮票');
    seen[res.charmId] = (seen[res.charmId] || 0) + 1;
    assert.equal(res.isNew, seen[res.charmId] === 1, 'isNew = 此前没有（含本十连内先前的抽）');
    assert.ok(Number.isInteger(res.copies) && res.copies >= 1, 'copies = 抽后拥有份数');
    assert.equal(res.bond, Cap.bondLevelOf(res.copies), 'bond 必须等于份数派生阶（1/2–3/≥4）');
    assert.equal(res.featured, res.charmId === pull.featuredId, 'featured 只表示当期 UP');
    dupSum += res.dupStamps;
  }
  assert.equal(pull.gained, 0, 'V6：pull.gained 恒 0（不返票）');
  assert.equal(dupSum, 0);
  assert.equal(pull.stampsAfter, beforeStamps - cost, 'V6 账目：抽前 - 消耗（无重复入账） = 抽后');
  assert.ok(pull.stampsAfter >= 0 && pull.stampsAfter <= 9999);
  assert.ok(Number.isInteger(pull.srPity) && pull.srPity >= 0 && pull.srPity <= 9, 'srPity 0..9');
  assert.ok(Number.isInteger(pull.ssrPity) && pull.ssrPity >= 0 && pull.ssrPity <= 59, 'ssrPity 0..59');
  assert.equal(typeof pull.guaranteed, 'boolean');
}

/** 模拟一位 V4 老玩家：gacha 有票/旧卡，但没有 capsules/clovers。 */
function v4Raw({ stamps = 1, cards = {}, pulls = 10 } = {}) {
  const raw = JSON.parse(JSON.stringify(emptySecondLife()));
  delete raw.capsules;
  delete raw.clovers;
  raw.gacha = {
    ...emptyGacha(),
    stamps,
    pulls,
    srPity: 0,
    ssrPity: 0,
    guaranteed: false,
    cards: { 'city:newyork': 1, 'city:reykjavik': 2, ...cards },
  };
  return raw;
}

/* ── 1. 64 只小生灵目录（旧 40 + V7 旅装 24）──────────────────────────────── */

test('64 张 charm 目录：SSR 16 小生灵 / SR 24 小物 / R 24 小贴纸；旧 40 在前、V7 新 24 在后；id/名称/顺序 = spec + manifest；quip 与图 URL', () => {
  assert.equal(SL_CHARMS.length, 64);
  assert.equal(CHARM_CATALOG, SL_CHARMS, 'CHARM_CATALOG 是同一份冻结目录的别名');
  assert.equal(Object.keys(CHARM_BY_ID).length, 64);
  assert.ok(Object.isFrozen(SL_CHARMS));
  assert.deepEqual([...SSR_CHARM_IDS], EXPECT_IDS.slice(0, 16));
  assert.deepEqual([...SR_CHARM_IDS], EXPECT_IDS.slice(16, 40));
  assert.deepEqual([...R_CHARM_IDS], EXPECT_IDS.slice(40));
  assert.equal(new Set(EXPECT_IDS).size, 64);
  // V7 新 24 只：与旧 40 不重叠、同稀有度排在旧之后
  const oldIds = new Set([
    ...EXPECT_IDS.slice(0, 8), ...EXPECT_IDS.slice(16, 32), ...EXPECT_IDS.slice(40, 56),
  ]);
  const newIds = [...EXPECT_IDS.slice(8, 16), ...EXPECT_IDS.slice(32, 40), ...EXPECT_IDS.slice(56)];
  assert.equal(newIds.length, 24);
  assert.equal(newIds.every((id) => !oldIds.has(id)), true, 'V7 新 id 不与旧 40 重复');
  assert.deepEqual(newIds, [
    'suitcase_sprite', 'atlas_moth', 'ticket_grub', 'postmark_bird', 'harbor_lighthouse', 'cloud_cable', 'raincoat_sprite', 'stargazer',
    'bento_box', 'picnic_cloth', 'ticket_punch', 'umbrella', 'thermos', 'map_fold', 'snow_globe', 'walking_stick',
    'luggage_tag', 'striped_sock', 'sleep_mask', 'film_roll', 'train_whistle', 'enamel_mug', 'bus_token', 'bandaid',
  ]);

  const byRarity = { SSR: [], SR: [], R: [] };
  const ids = new Set();
  for (const c of SL_CHARMS) {
    assert.ok(Object.isFrozen(c), 'charm 卡面应冻结');
    assert.deepEqual(Object.keys(c).sort(), [...CHARM_KEYS].sort(), 'charm 卡面字段必须严格为 5 项: ' + c.id);
    assert.ok(['SSR', 'SR', 'R'].includes(c.rarity));
    assert.equal(typeof c.id, 'string');
    assert.ok(!c.id.includes(':'), 'charm id 必须是纯 id（无前缀）: ' + c.id);
    assert.ok(!ids.has(c.id), 'charm id 不能重复: ' + c.id);
    ids.add(c.id);
    assert.equal(CHARM_BY_ID[c.id], c);
    assert.ok(typeof c.name === 'string' && c.name.length > 0);
    assert.ok(typeof c.quip === 'string' && c.quip.length > 0, '每只 charm 都要有怪癖短句: ' + c.id);
    assert.ok(Array.from(c.quip).length <= 32, '怪癖短句要短（≤32 字，V7 旅装最长 25 字）: ' + c.id);
    assert.equal(/[\r\n]/.test(c.name + c.quip), false, 'charm 卡面必须单行: ' + c.id);
    assert.equal(c.image, '/sharkpig-games/life/art/charm-' + c.id + '.png', 'charm 图 URL: ' + c.id);
    assert.ok(!/undefined|null|\[object/.test(c.name + c.quip));
    byRarity[c.rarity].push(c);
  }
  assert.deepEqual(
    { SSR: byRarity.SSR.length, SR: byRarity.SR.length, R: byRarity.R.length },
    { SSR: 16, SR: 24, R: 24 },
    'charm 池必须 16 SSR / 24 SR / 24 R',
  );
  // 顺序固定：SSR 16 → SR 24 → R 24；同稀有度旧 40 在前、V7 新 24 在后
  assert.deepEqual(SL_CHARMS.map((c) => c.id), EXPECT_IDS);
  assert.deepEqual(SL_CHARMS.map((c) => c.name), EXPECT_NAMES);
  assert.deepEqual(SL_CHARMS.slice(0, 16).map((c) => c.rarity), Array(16).fill('SSR'));
  assert.deepEqual(SL_CHARMS.slice(16, 40).map((c) => c.rarity), Array(24).fill('SR'));
  assert.deepEqual(SL_CHARMS.slice(40).map((c) => c.rarity), Array(24).fill('R'));
  assert.equal(SL_CHARMS[0].id, 'cloud', '旧 40 第一只仍在最前');
  assert.equal(SL_CHARMS[8].id, 'suitcase_sprite', 'V7 SSR 紧接旧 SSR 之后');
  assert.equal(SL_CHARMS[16].id, 'snore_pot', '旧 SR 在 SSR 之后、V7 SR 之前');
  assert.equal(SL_CHARMS[40].id, 'stamp', '旧 R 在 V7 R 之前');
  // 怪癖短句不重复、不写长文案；都是单句（不换行）；V7 用 manifest 原文（最长 25 字）
  assert.equal(new Set(SL_CHARMS.map((c) => c.quip)).size, 64, '64 条怪癖短句应各不相同');
  for (const c of SL_CHARMS) assert.ok(Array.from(c.quip).length <= 32);
  // V7 旅装：抽几只核对 name/quip/rarity 与 manifest 一致（不截断）
  assert.deepEqual([CHARM_BY_ID.suitcase_sprite.name, CHARM_BY_ID.suitcase_sprite.rarity, CHARM_BY_ID.suitcase_sprite.quip], ['行李箱精灵', 'SSR', '总想再塞进一件小东西，箱子合上时还会满足地打个嗝。']);
  assert.deepEqual([CHARM_BY_ID.bento_box.name, CHARM_BY_ID.bento_box.rarity, CHARM_BY_ID.bento_box.quip], ['旅行便当盒', 'SR', '盖子一掀开，香味先替它打招呼。']);
  assert.deepEqual([CHARM_BY_ID.bandaid.name, CHARM_BY_ID.bandaid.rarity, CHARM_BY_ID.bandaid.quip], ['小创可贴', 'R', '走累了贴上它，连路都变得温柔。']);
  for (const id of newIds) assert.equal(CHARM_BY_ID[id].image, '/sharkpig-games/life/art/charm-' + id + '.png', 'V7 图 URL 同规则 charm-<id>.png: ' + id);
  // 不是旧 132 卡换皮：旧卡 ID 全带 kind: 前缀，charm id 全是纯 id（无前缀），两组 ID 不相交
  assert.equal(SL_CARDS.every((x) => x.id.includes(':')), true, '旧 132 卡 ID 形如 kind:<id>');
  assert.equal(SL_CHARMS.some((c) => SL_CARDS.some((x) => x.id === c.id)), false, 'charm id 不与旧卡 ID 重名');
  assert.equal(Object.prototype.hasOwnProperty.call(CHARM_BY_ID, '__proto__'), false);
  // 选几只见证：名称/怪癖来自 spec §6.1
  assert.deepEqual([CHARM_BY_ID.cloud.name, CHARM_BY_ID.cloud.quip], ['糖霜云', '窗边下一场很小的雨']);
  assert.deepEqual([CHARM_BY_ID.moon_cat.name, CHARM_BY_ID.moon_cat.quip], ['月光猫', '趴在窗台打盹']);
  assert.deepEqual([CHARM_BY_ID.tea_time.name, CHARM_BY_ID.tea_time.quip], ['时间茶壶', '壶嘴冒着慢吞吞的钟表蒸汽']);
  assert.deepEqual([CHARM_BY_ID.knit_spider.name, CHARM_BY_ID.knit_spider.quip], ['织毛线的小蜘蛛', '织的围巾总少一个角']);
  assert.deepEqual([CHARM_BY_ID.sticker.name, CHARM_BY_ID.sticker.quip], ['贴纸', '粘上了就舍不得撕']);
  // Travel V6：三叶草改钱包（cloverStamps=0）；重复不返邮票（dupStamps=0）；每趟不再 +10（tripStamps=0）
  assert.equal(CAPSULE_RULES.cloverStamps, 0);
  assert.equal(CAPSULE_RULES.cloverMax, 3);
  assert.equal(CAPSULE_RULES.beginnerSSR, 10);
  assert.equal(CAPSULE_RULES.rates.SSR, GACHA_RULES.rates.SSR, '扭蛋与旧 gacha 共用同一组概率数字');
  assert.deepEqual(CAPSULE_RULES.dupStamps, { R: 0, SR: 0, SSR: 0 }, 'V6：重复不再返邮票');
  assert.equal(CAPSULE_RULES.tripStamps, 0, 'V6：归来不再 +10');
  assert.equal(CAPSULE_RULES.welcomeStamps, 10, '开张 10 张保留');
  // 羁绊派生：1 份=初见 1；2–3 份=熟悉 2；≥4 份=旅伴 3；0/坏值=0
  const charge = Cap.bondLevelOf;
  assert.deepEqual([0, -1, 'x', 1, 2, 3, 4, 99].map(charge), [0, 0, 0, 1, 2, 2, 3, 3]);
  assert.deepEqual(Cap.BOND_NAMES, { 1: '初见', 2: '熟悉', 3: '旅伴' });
  assert.deepEqual(Cap.bondsOf({ cloud: 1, moon_cat: 2, crane: 3, dew: 4, nope: 2 }), { cloud: 1, moon_cat: 2, crane: 2, dew: 3 });
});

/* ── 2. 本期 UP：16 只 SSR 每 7 天桶轮换（旧 8 → V7 新 8）；投影/抽卡同一函数 ── */

test('本期 UP：16 只 SSR 每 7 天桶轮换（旧 8 之后接 V7 新 8）；同桶稳定；投影与抽卡共用同一函数；坏 now 安全', () => {
  for (let b = 0; b < 40; b++) {
    const t = b * WEEK + Math.floor(WEEK / 2);
    assert.equal(featuredCharmId(t), SSR_CHARM_IDS[b % 16], '第 ' + b + ' 桶');
    assert.equal(featuredCharm(t).id, SSR_CHARM_IDS[b % 16]);
  }
  const b = Math.floor(T0 / WEEK);
  const start = b * WEEK;
  assert.equal(featuredCharmId(start), SSR_CHARM_IDS[b % 16]);
  assert.equal(featuredCharmId(start + WEEK - 1), SSR_CHARM_IDS[b % 16], '桶内最后一毫秒仍属本桶');
  assert.equal(featuredCharmId(start + WEEK), SSR_CHARM_IDS[(b + 1) % 16], '下一毫秒换桶');
  assert.notEqual(featuredCharmId(start), featuredCharmId(start + WEEK));
  // 16 个连续桶恰好覆盖 16 只 SSR（旧 8 + V7 新 8，轮换完整；第 16 桶回到 cloud）
  const cycle = new Set(Array.from({ length: 16 }, (_, i) => featuredCharmId(start + i * WEEK)));
  assert.equal(cycle.size, 16);
  assert.deepEqual([...cycle].sort(), [...SSR_CHARM_IDS].sort());
  assert.equal(featuredCharmId(8 * WEEK), 'suitcase_sprite', '旧 8 只之后接 V7 新 8 只（epoch 第 8 桶=行李箱精灵）');
  assert.equal(featuredCharmId(15 * WEEK), 'stargazer', 'V7 新 8 只最后一只是观星小镜');
  assert.equal(featuredCharmId(16 * WEEK), 'cloud', '第 16 桶回到旧第一只 cloud（16 桶循环）');
  assert.equal(featuredCharmId(start + 16 * WEEK), featuredCharmId(start), '16 桶循环');
  assert.ok(SSR_CHARM_IDS.includes('stargazer'));
  assert.equal(featuredCharmId(T0), featuredCharmId(T0));
  // 坏 now：NaN / 负数 / undefined / 字符串 → 当 0（第 0 桶 = cloud）
  for (const bad of [NaN, -1, -WEEK, undefined, null, 'later', Infinity]) {
    assert.equal(featuredCharmId(bad), 'cloud', '坏 now 当 0 处理: ' + String(bad));
  }
  // featuredCharm 是 catalog 里的同一张
  const fc = featuredCharm(T0);
  assert.equal(fc.id, featuredCharmId(T0));
  assert.equal(fc.rarity, 'SSR');
  assert.ok(SSR_CHARM_IDS.includes(fc.id));

  // 投影、抽卡同一函数：同一 now → featuredId 相同（且是纯 charm id）
  const state = mkState();
  const now = T0 + 3 * WEEK;
  const v = secondLifeView(state, now);
  assert.equal(v.capsules.featuredId, featuredCharmId(now));
  assert.equal(v.capsules.featured.id, featuredCharmId(now));
  assert.ok(SSR_CHARM_IDS.includes(v.capsules.featuredId));
  assert.equal(v.capsules.featuredId.includes(':'), false, 'featuredId 不是 city:/charm: 前缀');
  const r = pullCapsules(state, { count: 1, now, seed: 'feat-same' });
  assert.equal(r.ok, true);
  assert.equal(r.pull.featuredId, featuredCharmId(now));
  assert.equal(r.pull.featuredId, v.capsules.featuredId);
  // 强制 SSR 且未大保底：当期 seed 命中 → 当期 UP 小生灵
  const B = { ...FRESH_CAPS, pulls: 10, ssrPity: 59, guaranteed: false };
  const hit = findSsrSeed(B, 10, true, { now });
  const rr = drawCapsules({ capsules: B, stamps: 10, count: 1, now, seed: hit });
  assert.equal(rr.pull.results[0].charmId, featuredCharmId(now));
  assert.equal(rr.pull.results[0].featured, true);
});

/* ── 3. 默认状态 / 迁移 / 三叶草清洗 ──────────────────────────────────────── */

test('默认与迁移：capsules 缺失 + 旧 gacha 存在 → +10（仅一次）、旧 9 张卡保留；新档/已有 capsules 不重送', () => {
  // 全新状态
  assert.deepEqual(emptyCapsules(), { pulls: 0, srPity: 0, ssrPity: 0, guaranteed: false, owned: {}, welcome: true });
  const e = emptySecondLife();
  assert.deepEqual(e.capsules, emptyCapsules());
  assert.equal(e.clovers, 3, '初始三叶草 3 株');
  assert.equal(e.gacha.stamps, 10, '新玩家仍从 10 张邮票开始（不双送）');
  assert.deepEqual(normalizeSecondLife(e), e, 'normalize(empty) === empty');
  for (const bad of [undefined, null, 42, 'x', [], true, { status: 'away' }]) {
    assert.deepEqual(normalizeSecondLife(bad), e, '空/坏档等同于空状态: ' + String(bad));
  }
  assert.deepEqual(normalizeSecondLife({}), e, '空对象 == 空状态（不双送 20）');
  // 没有旧 gacha 的极旧档：仍按 V3.1 送 10，不额外 +10
  assert.deepEqual(normalizeSecondLife({ ...e, gacha: undefined, capsules: undefined, clovers: undefined }), e);
  assert.deepEqual(normalizeSecondLife({ ...e, gacha: 'bad', capsules: 'bad' }), e);

  // ── 用户真实状态复刻：gacha.stamps=1、旧卡 9 张、pulls=10、away 到霍巴特（明信片已到）──
  const raw = v4Raw({
    stamps: 1,
    pulls: 10,
    cards: { 'object:ticket': 2, 'object:shell': 1, 'friend:pigeon': 1 },
  });
  const hobart = 'hobart';
  raw.status = 'away';
  raw.awaySince = T0 - HOUR;
  raw.trip = {
    cityId: hobart,
    startedAt: T0 - HOUR,
    dueAt: T0 + 5 * HOUR,
    stage: 1,
    seed: 'user-hobart-1',
    postcard: {
      id: 'pc-user-hobart-1',
      at: T0 - 10 * MIN,
      cityId: hobart,
      cityName: '霍巴特',
      image: '/sharkpig-games/travel/photo/hobart.jpg',
      text: '海风把信纸吹得有点皱。',
      caption: '霍巴特的海边',
    },
  };
  raw.postcards = [raw.trip.postcard];

  const m = normalizeSecondLife(raw);
  assert.equal(m.gacha.stamps, 11, '老玩家首次进 V5：1 + 10 = 11 张开张邮票');
  assert.deepEqual(m.capsules, { pulls: 0, srPity: 0, ssrPity: 0, guaranteed: false, owned: {}, welcome: true }, 'capsules 初始化且为空');
  assert.equal(m.clovers, 3, 'clovers 迁移默认 3');
  assert.equal(m.status, 'away', '迁移不改在途旅行');
  assert.equal(m.trip.cityId, hobart, '在途目的地保留');
  assert.equal(m.trip.postcard.cityId, hobart, '已到的明信片保留');
  assert.equal(m.gacha.pulls, 10, '旧 gacha 累计抽数保留');
  assert.deepEqual(m.gacha.cards, raw.gacha.cards, '旧 9 张卡（含重复）原样保留');
  assert.equal(m.gacha.cards['city:reykjavik'], 2, '旧卡 ×N 保留');
  // 再 normalize 不重复送
  assert.equal(normalizeSecondLife(m).gacha.stamps, 11, '第二次 normalize 不再 +10');
  assert.equal(normalizeSecondLife(m).capsules.welcome, true);
  assert.equal(normalizeSecondLife(JSON.parse(JSON.stringify(m))).gacha.stamps, 11, '持久化往返不重送');

  // 迁移后首十连：启程保底必含 SSR；花 10 张；旧卡/旧 gacha 计数原样
  const state = deepFreeze({ secondLife: m, inventory: {} });
  const r = pullCapsules(state, { count: 10, now: T0, seed: 'user-first-ten' });
  assert.equal(r.ok, true);
  assert.equal(r.pull.spent, 10);
  assert.equal(r.pull.stampsAfter, 11 - 10 + r.pull.gained, '11 - 10 + 重复入账');
  assert.equal(r.pull.results.length, 10);
  assert.ok(r.pull.results.some((x) => x.rarity === 'SSR'), '迁移后首十连必含 SSR（启程保底按 capsules.pulls=0 算）');
  if (!r.pull.results.slice(0, 9).some((x) => x.rarity === 'SSR')) {
    assert.equal(r.pull.results[9].rarity, 'SSR', '前 9 张无 SSR → 第 10 张必 SSR');
  }
  assert.equal(r.secondLife.capsules.pulls, 10);
  assert.equal(r.secondLife.gacha.pulls, 10, '旧 gacha.pulls 不动');
  assert.deepEqual(r.secondLife.gacha.cards, raw.gacha.cards, '扭蛋不动旧 132 卡册');
  assert.equal(r.secondLife.gacha.stamps, r.pull.stampsAfter, '邮票共享：gacha.stamps 同步');
  assert.equal(r.secondLife.clovers, 3, '扭蛋不动三叶草');
  assert.equal(r.secondLife.status, 'away', '扭蛋不动在途旅行');
  assert.equal(state.secondLife.gacha.stamps, 11, '入参不被修改');
  const v = secondLifeView({ secondLife: r.secondLife, inventory: {} }, T0);
  assert.equal(v.capsules.stamps, v.gacha.stamps, '视图 capsules.stamps 镜像 gacha.stamps');
  assert.equal(v.capsules.stamps, r.pull.stampsAfter);
  assert.equal(v.capsules.pulls, 10);
  assert.equal(v.capsules.ownedCount, Object.keys(r.secondLife.capsules.owned).length);
  assert.equal(v.gacha.catalog.length, 132, '旧 132 卡池仍完整保留');

  // ── 已有 capsules：不重送（即使 welcome:false / 缺字段 / 0 票）──
  for (const caps of [
    { ...emptyCapsules() },
    { ...emptyCapsules(), welcome: false },
    {},
    { pulls: 2, owned: { cloud: 1 } },
  ]) {
    const st = normalizeSecondLife({ ...e, gacha: { ...e.gacha, stamps: 5 }, capsules: caps });
    assert.equal(st.gacha.stamps, 5, '已有 capsules 不重送: ' + JSON.stringify(caps));
    assert.equal(st.capsules.welcome, true, 'normalize 后 welcome=true（开张已结清）');
  }
  // 已有 capsules 有票/卡时只清洗不清空
  const kept = normalizeSecondLife({
    ...e,
    gacha: { ...e.gacha, stamps: 7 },
    capsules: { pulls: 3, srPity: 2, ssrPity: 10, guaranteed: true, owned: { cloud: 2, stamp: 1 } },
  });
  assert.equal(kept.gacha.stamps, 7, '已有 capsules：显式 7 张保留，不 +10');
  assert.equal(kept.capsules.pulls, 3);
  assert.equal(kept.capsules.srPity, 2);
  assert.equal(kept.capsules.ssrPity, 10);
  assert.equal(kept.capsules.guaranteed, true);
  assert.deepEqual(kept.capsules.owned, { cloud: 2, stamp: 1 });
  // 缺 capsules 且旧 gacha 存在（即使是 0 票）→ +10
  assert.equal(normalizeSecondLife({ ...e, gacha: { ...e.gacha, stamps: 0 }, capsules: undefined }).gacha.stamps, 10, '旧 gacha 0 票 + 10');
  // 缺 capsules 但旧 gacha 缺失（新/极旧）→ 不 +10
  assert.equal(normalizeSecondLife({ ...e, gacha: undefined, capsules: undefined }).gacha.stamps, 10, '无旧 gacha → 不双送');
  // 0 票 + 空卡册的老玩家也应得到 10 张开张（仍不够十连 → 用 10 算恰好可十连）
  const zeroOld = normalizeSecondLife({ ...e, gacha: { ...emptyGacha(), stamps: 0 }, capsules: undefined });
  assert.equal(zeroOld.gacha.stamps, 10);
  const tenFromZeroOld = pullCapsules({ secondLife: zeroOld, inventory: {} }, { count: 10, now: T0, seed: 'zero-old-ten' });
  assert.equal(tenFromZeroOld.ok, true, '老玩家 0 票 + 10 = 10 → 可十连');
  assert.equal(tenFromZeroOld.pull.spent, 10);
});

test('三叶草清洗：默认 3、0..3 夹紧、坏值回落；capsules 坏档清洗/原型安全/不共享引用', () => {
  assert.equal(normalizeClovers(undefined), 3);
  assert.equal(normalizeClovers(null), 3);
  assert.equal(normalizeClovers(''), 3);
  assert.equal(normalizeClovers('x'), 3);
  assert.equal(normalizeClovers(NaN), 3);
  assert.equal(normalizeClovers(Infinity), 3);
  assert.equal(normalizeClovers({}), 3);
  assert.equal(normalizeClovers([]), 3);
  assert.equal(normalizeClovers(true), 3);
  assert.equal(normalizeClovers(0), 0);
  assert.equal(normalizeClovers(3), 3);
  assert.equal(normalizeClovers(5), 3);
  assert.equal(normalizeClovers(99), 3);
  assert.equal(normalizeClovers(-2), 0);
  assert.equal(normalizeClovers(2.9), 2);
  assert.equal(normalizeClovers('2'), 2);
  assert.equal(normalizeClovers(' 1 '), 1);
  assert.equal(normalizeClovers('-1'), 0);
  // 通过 normalizeSecondLife 同样生效
  const e = emptySecondLife();
  for (const [rawClovers, want] of [[undefined, 3], [0, 0], [1, 1], [2, 2], [3, 3], [5, 3], [-1, 0], ['2', 2], ['bad', 3], [1.9, 1]]) {
    const raw = { ...e, clovers: rawClovers };
    if (rawClovers === undefined) delete raw.clovers;
    assert.equal(normalizeSecondLife(raw).clovers, want, 'normalize clovers = ' + String(rawClovers));
  }

  // capsules：非对象 → 空状态；对象 → 只清洗、不在此发邮票
  for (const bad of [undefined, null, 42, 'x', [], true]) {
    assert.deepEqual(normalizeCapsules(bad), emptyCapsules());
  }
  assert.equal(normalizeCapsules({ pulls: -5 }).pulls, 0);
  assert.equal(normalizeCapsules({ pulls: '12' }).pulls, 12);
  assert.equal(normalizeCapsules({ pulls: 1e30 }).pulls, 1e9);
  assert.equal(normalizeCapsules({ srPity: 99 }).srPity, 9, 'srPity 夹到 0..9');
  assert.equal(normalizeCapsules({ srPity: -2 }).srPity, 0);
  assert.equal(normalizeCapsules({ ssrPity: 999 }).ssrPity, 59, 'ssrPity 夹到 0..59');
  assert.equal(normalizeCapsules({ ssrPity: -1 }).ssrPity, 0);
  assert.equal(normalizeCapsules({ guaranteed: 'yes' }).guaranteed, false, 'guaranteed 只认 true');
  assert.equal(normalizeCapsules({ guaranteed: 1 }).guaranteed, false);
  assert.equal(normalizeCapsules({ guaranteed: true }).guaranteed, true);
  assert.equal(normalizeCapsules({ welcome: false }).welcome, true, '归一后 welcome 恒为 true');
  assert.equal(normalizeCapsules({ welcome: 'no' }).welcome, true);

  // owned：只留 64 只合法 charm；次数 1..9999；0/负/坏值/非法 id 丢弃
  const owned = normalizeCapsules({
    pulls: 1,
    owned: {
      cloud: 2,
      moon_cat: '3',
      stamp: 1.9,
      pebble: -1,
      button: 0,
      'charm:cloud': 5, // 带前缀不是合法 id
      'city:chengdu': 4, // 旧卡 id 不进 charm 卡册
      cardId: 9,
      '': 4,
      ticket: 99999,
      shell: 99999,
      __proto__: { polluted: true },
    },
  }).owned;
  assert.deepEqual(owned, { cloud: 2, moon_cat: 3, stamp: 1, ticket: 9999, shell: 9999 });
  // 原型污染尝试（JSON 里的 __proto__）
  const evil = JSON.parse('{"pulls":1,"owned":{"__proto__":{"polluted":true},"constructor":{"x":1},"cloud":1,"prototype":2}}');
  const ne = normalizeCapsules(evil);
  assert.equal(({}).polluted, undefined, '原型不能被污染');
  assert.deepEqual(Object.keys(ne.owned), ['cloud'], '非合法 charm id（含 __proto__/constructor）全部丢弃');
  assert.equal(ne.owned.cloud, 1);
  assert.equal(Object.getPrototypeOf(ne.owned), Object.prototype);
  for (const badOwned of [[], 'x', 5, null, true]) {
    assert.deepEqual(normalizeCapsules({ pulls: 1, owned: badOwned }).owned, {});
  }
  // 幂等 + 不共享引用 + 不改入参
  const raw = { pulls: 5, srPity: 2, ssrPity: 10, guaranteed: true, owned: { cloud: 2, stamp: 1 }, welcome: true };
  const once = normalizeCapsules(raw);
  assert.deepEqual(normalizeCapsules(once), once, 'normalizeCapsules 幂等');
  once.owned.cloud = 99;
  assert.equal(normalizeCapsules(raw).owned.cloud, 2, 'normalizeCapsules 返回全新 owned');
  assert.deepEqual(raw.owned, { cloud: 2, stamp: 1 }, '不改入参');
  const a = emptyCapsules();
  a.owned.cloud = 1;
  assert.deepEqual(emptyCapsules().owned, {}, 'emptyCapsules 每次全新');
  const sa = emptySecondLife();
  sa.capsules.owned.cloud = 1;
  sa.gacha.stamps = 999;
  assert.equal(emptySecondLife().capsules.owned.cloud, undefined, 'emptySecondLife 的 capsules 每次全新');
  assert.equal(emptySecondLife().gacha.stamps, 10, 'emptySecondLife 的 gacha 每次全新');
});

/* ── 4. 单抽 / 十连：扣票、只改 capsules + gacha.stamps、十连=10 单抽 ─────── */

test('单抽：扣 1 票、写小人册、暂不改旧 132 卡册；只改 capsules + gacha.stamps；入参冻结；pull 字段严格', () => {
  const state = deepFreeze(mkState({ gacha: { stamps: 10 } }));
  const before = clone(state);
  const r = pullCapsules(state, { count: 1, now: T0, seed: 'capsule-single-1' });
  assert.equal(r.ok, true);
  assert.equal(r.changed, true);
  assert.equal(r.inventory, undefined, '扭蛋不碰库存');
  assert.notEqual(r.secondLife, state.secondLife);
  assert.deepEqual(state, before, '入参不得被修改');
  assertPull(r.pull, { count: 1, beforeStamps: 10, now: T0 });

  const res = r.pull.results[0];
  assert.equal(res.isNew, true, '空卡册首抽必是新 charm');
  assert.equal(res.dupStamps, 0);
  assert.equal(r.pull.gained, 0);
  assert.equal(r.pull.stampsAfter, 9);
  assert.equal(r.secondLife.gacha.stamps, 9, '邮票唯一权威：gacha.stamps 扣 1');
  assert.equal(r.secondLife.capsules.pulls, 1);
  assert.deepEqual(r.secondLife.capsules.owned, { [res.charmId]: 1 });
  assert.equal(r.secondLife.capsules.welcome, true);
  assert.equal(r.secondLife.capsules.srPity, res.rarity === 'R' ? 1 : 0);
  assert.equal(r.secondLife.capsules.ssrPity, res.rarity === 'SSR' ? 0 : 1);
  assert.equal(
    r.secondLife.capsules.guaranteed,
    res.rarity === 'SSR' ? !res.featured : false,
    '只有 SSR 歪了才置大保底',
  );
  assert.equal(r.pull.srPity, r.secondLife.capsules.srPity);
  assert.equal(r.pull.ssrPity, r.secondLife.capsules.ssrPity);
  assert.equal(r.pull.guaranteed, r.secondLife.capsules.guaranteed);

  // 只改 capsules + gacha.stamps：旧 gacha 的 cards/pulls/srPity/ssrPity/guaranteed、旅行/篮子/三叶草都不动
  const { gacha: gA, capsules: cA, ...restA } = r.secondLife;
  const { gacha: gB, capsules: cB, ...restB } = normalizeSecondLife(state.secondLife);
  assert.deepEqual(restA, restB, '扭蛋不改旅行/篮子/归来/三叶草等其它字段');
  assert.deepEqual(
    { ...gA, stamps: 0 },
    { ...gB, stamps: 0 },
    '旧 gacha 除邮票外全部原样（owned/pulls/保底/132 卡册不动）',
  );
  assert.equal(gA.stamps, 9);
  assert.equal(gB.stamps, 10);
  assert.equal(cA.stamps, undefined, '状态 capsules 不存 stamps（邮票只在 gacha.stamps）');
  assert.equal(r.secondLife.clovers, 3);

  // 裸 secondLife 也可调用
  const bare = deepFreeze(normalizeSecondLife({ ...emptySecondLife(), gacha: { ...emptyGacha(), stamps: 5 } }));
  const rb = pullCapsules(bare, { count: 1, now: T0, seed: 'capsule-bare' });
  assert.equal(rb.ok, true);
  assert.equal(rb.secondLife.gacha.stamps, 4);
  assert.equal(bare.gacha.stamps, 5, '裸 secondLife 也不被改');
});

test('十连：扣 10、10 张结果、必含 SR+、新手首次十连必含 SSR、账目守恒、×N；十连 = 连续 10 次单抽', () => {
  const state = deepFreeze(mkState({ gacha: { stamps: 10 } }));
  const before = clone(state);
  const r = pullCapsules(state, { count: 10, now: T0, seed: 'capsule-ten-1' });
  assert.equal(r.ok, true);
  assert.equal(r.changed, true);
  assert.deepEqual(state, before, '入参不得被修改');
  assertPull(r.pull, { count: 10, beforeStamps: 10, now: T0 });
  assert.equal(r.pull.spent, 10);
  assert.equal(r.pull.results.length, 10);
  assert.equal(r.pull.stampsAfter, 0 + r.pull.gained);
  assert.equal(r.secondLife.gacha.stamps, r.pull.stampsAfter);
  assert.equal(r.secondLife.capsules.pulls, 10);
  assert.ok(r.pull.results.some((x) => x.rarity === 'SR' || x.rarity === 'SSR'), '十连至少一张 SR+');
  assert.ok(r.pull.results.some((x) => x.rarity === 'SSR'), '新号第一次十连必含 SSR（启程保底）');
  if (!r.pull.results.slice(0, 9).some((x) => x.rarity === 'SSR')) {
    assert.equal(r.pull.results[9].rarity, 'SSR', '前 9 张无 SSR → 第 10 张必 SSR');
  }
  // 结果顺序与 isNew/dupStamps/×N 一致
  const counts = {};
  for (const res of r.pull.results) {
    const first = !counts[res.charmId];
    counts[res.charmId] = (counts[res.charmId] || 0) + 1;
    assert.equal(res.isNew, first, 'isNew = 此前没有（含本十连内先前的抽）');
    if (first) assert.equal(res.dupStamps, 0);
    else assert.equal(res.dupStamps, CAPSULE_RULES.dupStamps[res.rarity], '同 charm 重复 → 按稀有度换邮票');
  }
  for (const [id, n] of Object.entries(counts)) {
    assert.equal(r.secondLife.capsules.owned[id], n, '×N = 本十连出现次数');
    assert.ok(CHARM_BY_ID[id]);
  }
  assert.equal(Object.keys(r.secondLife.capsules.owned).length, Object.keys(counts).length);
  assert.equal(r.pull.srPity, r.secondLife.capsules.srPity);
  assert.equal(r.pull.ssrPity, r.secondLife.capsules.ssrPity);
  assert.equal(r.pull.guaranteed, r.secondLife.capsules.guaranteed);
  // 旧 gacha 其它字段不动
  assert.deepEqual(r.secondLife.gacha.cards, {});
  assert.equal(r.secondLife.gacha.pulls, 0);
  assert.equal(r.secondLife.gacha.srPity, 0);
  assert.equal(r.secondLife.gacha.ssrPity, 0);
  assert.equal(r.secondLife.gacha.guaranteed, false);

  // 逐张等价：同一初始状态 + 同一 now + 同一 seed，十连 ≡ 连做 10 次单抽
  const init = deepFreeze(mkState({
    gacha: { stamps: 50 },
    capsules: { pulls: 7, srPity: 9, ssrPity: 12, guaranteed: true, owned: { cloud: 2, stamp: 1 } },
  }));
  const ten = pullCapsules(init, { count: 10, now: T0, seed: 'capsule-eq' });
  assert.equal(ten.ok, true);
  let seqState = init;
  const seqResults = [];
  let seqGained = 0;
  for (let i = 0; i < 10; i++) {
    const one = pullCapsules(seqState, { count: 1, now: T0, seed: 'capsule-eq' });
    assert.equal(one.ok, true);
    assert.equal(one.pull.featuredId, ten.pull.featuredId);
    seqResults.push(...one.pull.results);
    seqGained += one.pull.gained;
    seqState = one.secondLife;
  }
  assert.deepEqual(ten.pull.results, seqResults, '十连逐张结果 = 10 次单抽逐张结果');
  assert.equal(ten.pull.gained, seqGained);
  assert.equal(ten.pull.stampsAfter, seqState.gacha.stamps);
  assert.deepEqual(ten.secondLife.capsules, seqState.capsules, '十连后的 capsules = 10 次单抽后的 capsules');
  assert.deepEqual(ten.secondLife.gacha, seqState.gacha, '十连后的 gacha（只有 stamps 变）= 10 次单抽后的 gacha');

  // 无 seed 也确定
  const d1 = drawCapsules({ capsules: FRESH_CAPS, stamps: 10, count: 10, now: T0 });
  const d2 = drawCapsules({ capsules: FRESH_CAPS, stamps: 10, count: 10, now: T0 });
  assert.deepEqual(d1, d2, '无 seed 时同一输入仍确定');
});

test('余额不足 no-stamps / 非法 count bad-count：不扣票、不改状态、不返回 pull；非对象 body 语义在路由测', () => {
  // 0 张：单抽/十连都 no-stamps
  const zero = deepFreeze(mkState({ gacha: { stamps: 0 }, capsules: { pulls: 4, srPity: 2, ssrPity: 10, guaranteed: true, owned: { cloud: 2 } } }));
  const zeroStr = JSON.stringify(zero);
  let r = pullCapsules(zero, { count: 1, now: T0, seed: 'no-stamps' });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'no-stamps');
  assert.equal(r.changed, false);
  assert.equal(r.pull, undefined);
  assert.deepEqual(r.secondLife, normalizeSecondLife(zero.secondLife));
  assert.equal(r.secondLife.gacha.stamps, 0);
  assert.equal(r.secondLife.capsules.pulls, 4);
  assert.deepEqual(r.secondLife.capsules.owned, { cloud: 2 });
  assert.equal(JSON.stringify(zero), zeroStr, '失败不修改入参');
  r = pullCapsules(zero, { count: 10, now: T0, seed: 'no-ten' });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'no-stamps');
  assert.equal(r.secondLife.gacha.stamps, 0);
  // 9 张：十连 no-stamps；单抽可以
  const nine = mkState({ gacha: { stamps: 9 } });
  r = pullCapsules(nine, { count: 10, now: T0, seed: 'nine-ten' });
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'no-stamps');
  assert.equal(r.secondLife.gacha.stamps, 9);
  assert.equal(r.secondLife.capsules.pulls, 0);
  r = pullCapsules(nine, { count: 1, now: T0, seed: 'nine-one' });
  assert.equal(r.ok, true);
  assert.equal(r.secondLife.gacha.stamps, 8);
  // 0 张 + 非法 count：bad-count 优先
  r = pullCapsules(zero, { count: 5, now: T0, seed: 'bad-first' });
  assert.equal(r.reason, 'bad-count');

  // 非法 count：只认数字 1 或 10
  for (const bad of [0, 2, 5, 11, -1, 1.5, '1', '10', ' 1', null, undefined, true, false, NaN, Infinity, {}, [], [1], [10]]) {
    const st = deepFreeze(mkState({ gacha: { stamps: 20 }, capsules: { pulls: 3, srPity: 1, ssrPity: 5, guaranteed: true, owned: { cloud: 2 } } }));
    const before = clone(st);
    const rr = pullCapsules(st, { count: bad, now: T0, seed: 'bad-count' });
    assert.equal(rr.ok, false, '非法 count 应拒绝: ' + String(bad));
    assert.equal(rr.reason, 'bad-count');
    assert.equal(rr.changed, false);
    assert.equal(rr.pull, undefined);
    assert.deepEqual(rr.secondLife, normalizeSecondLife(st.secondLife));
    assert.equal(rr.secondLife.gacha.stamps, 20, '非法 count 不扣邮票: ' + String(bad));
    assert.equal(rr.secondLife.capsules.pulls, 3);
    assert.deepEqual(rr.secondLife.capsules.owned, { cloud: 2 });
    assert.deepEqual(st, before, '非法 count 不改入参');
  }
  for (const count of [0, 2, 5, 11, '10', true, null, undefined]) {
    const rr = drawCapsules({ capsules: FRESH_CAPS, stamps: 50, count, now: T0, seed: 'pure-bad' });
    assert.equal(rr.ok, false);
    assert.equal(rr.reason, 'bad-count');
    assert.equal(rr.capsules, undefined);
    assert.equal(rr.pull, undefined);
  }
  assert.equal(drawCapsules({ capsules: FRESH_CAPS, stamps: 0, count: 1, now: T0, seed: 'pure-no' }).reason, 'no-stamps');
  assert.equal(drawCapsules({ capsules: FRESH_CAPS, stamps: 9, count: 10, now: T0, seed: 'pure-nine' }).reason, 'no-stamps');
});

/* ── 5. 基础概率 / 当期 50/50 / 64 只可达（16 SSR / 24 SR / 24 R）──────────── */

test('基础概率：SSR 3% / SR 17% / R 80%；SSR 当期约 50%；64 只全部可达；SSR 只出 16 只；V7 新 24 只也在池里', () => {
  // 16 SSR 中 1 只当期、其余 15 只分 50% → 每只非当期约 0.1%；N=12000 时每只期望 ~12 次，保证可达
  const N = 12000;
  const rc = { SSR: 0, SR: 0, R: 0 };
  const ssrFeat = { yes: 0, no: 0 };
  const seen = new Map();
  const ssrSeen = new Set();
  const ssrNonRare = new Set();
  for (let i = 0; i < N; i++) {
    // 每次都是全新无保底状态（pulls=0/srPity=0/ssrPity=0/guaranteed=false）→ 测的是基础概率；
    // pulls=0 → 不会触发第 10 抽启程保底（启程保底由专门用例覆盖）。
    const r = drawCapsules({ capsules: FRESH_CAPS, stamps: 1, count: 1, now: T0, seed: 'crate-' + i });
    assert.equal(r.ok, true);
    const res = r.pull.results[0];
    rc[res.rarity] += 1;
    seen.set(res.charmId, (seen.get(res.charmId) || 0) + 1);
    if (res.rarity === 'SSR') {
      ssrSeen.add(res.charmId);
      if (!SSR_CHARM_IDS.includes(res.charmId)) ssrNonRare.add(res.charmId);
      if (res.featured) ssrFeat.yes += 1;
      else ssrFeat.no += 1;
    }
  }
  const pSSR = rc.SSR / N;
  const pSR = rc.SR / N;
  const pR = rc.R / N;
  // 固定 seed 下实际约 3.00% / 17.25% / 79.75%；留统计容差但必须落在 3/17/80 附近
  assert.ok(pSSR >= 0.022 && pSSR <= 0.038, 'SSR 基础概率应约 3%，实际 ' + (pSSR * 100).toFixed(2) + '%');
  assert.ok(pSR >= 0.15 && pSR <= 0.20, 'SR 基础概率应约 17%，实际 ' + (pSR * 100).toFixed(2) + '%');
  assert.ok(pR >= 0.77 && pR <= 0.83, 'R 基础概率应约 80%，实际 ' + (pR * 100).toFixed(2) + '%');
  assert.equal(rc.SSR + rc.SR + rc.R, N);

  // 当期 50/50：SSR 里 featured 比例约一半（样本实际约 52%；容差 32%..68%）
  const ssrTotal = rc.SSR;
  assert.equal(ssrFeat.yes + ssrFeat.no, ssrTotal);
  const pFeat = ssrFeat.yes / ssrTotal;
  assert.ok(pFeat >= 0.32 && pFeat <= 0.68, 'SSR 当期概率应约 50%，实际 ' + (pFeat * 100).toFixed(1) + '%');

  // 池可达：64 只全部出现过（16 SSR + 24 SR + 24 R）；SSR 池只出 16 只小生灵（含 V7 新 8）
  for (const c of SL_CHARMS) assert.ok(seen.get(c.id) > 0, '扭蛋池里应能抽到: ' + c.id);
  assert.equal(seen.size, 64, '64 只全部可达');
  assert.equal(ssrSeen.size, 16);
  assert.equal(ssrNonRare.size, 0, 'SSR 只会出 16 只 SSR 小生灵: ' + [...ssrNonRare].join(','));
  assert.equal([...seen.keys()].filter((id) => CHARM_BY_ID[id].rarity === 'SSR').length, 16);
  assert.equal([...seen.keys()].filter((id) => CHARM_BY_ID[id].rarity === 'SR').length, 24);
  assert.equal([...seen.keys()].filter((id) => CHARM_BY_ID[id].rarity === 'R').length, 24);
  // V7 新 24 只（8 SSR + 8 SR + 8 R）全部可达
  for (const id of ['suitcase_sprite', 'atlas_moth', 'ticket_grub', 'postmark_bird', 'harbor_lighthouse', 'cloud_cable', 'raincoat_sprite', 'stargazer',
    'bento_box', 'picnic_cloth', 'ticket_punch', 'umbrella', 'thermos', 'map_fold', 'snow_globe', 'walking_stick',
    'luggage_tag', 'striped_sock', 'sleep_mask', 'film_roll', 'train_whistle', 'enamel_mug', 'bus_token', 'bandaid']) {
    assert.ok(seen.get(id) > 0, 'V7 新系列可抽到: ' + id);
  }
});

/* ── 6. 保底：启程 10 抽 SSR / SR+ 10 抽 / SSR 60 抽 / 大保底 50-50 ─────────── */

test('启程保底：前 10 抽内必出 SSR；前 9 抽已出 SSR 不重复强塞；pulls>=10 不生效；与 50-50、60 抽叠加', () => {
  assert.equal(CAPSULE_RULES.beginnerSSR, 10);
  assert.equal(GACHA_RULES.beginnerSSR, 10);

  // 1) 从零开始的 10 次单抽必含 SSR；前 9 抽无 SSR 时第 10 抽必 SSR
  for (let i = 0; i < 150; i++) {
    let c = FRESH_CAPS;
    const rarities = [];
    for (let k = 0; k < 10; k++) {
      const r = drawCapsules({ capsules: c, stamps: 10, count: 1, now: T0, seed: 'cbeginner-single-' + i });
      assert.equal(r.ok, true);
      rarities.push(r.pull.results[0].rarity);
      c = r.capsules;
    }
    assert.ok(rarities.includes('SSR'), '10 次单抽内必含 SSR（seed ' + i + '）');
    if (!rarities.slice(0, 9).includes('SSR')) assert.equal(rarities[9], 'SSR', '前 9 抽无 SSR → 第 10 抽必 SSR');
    assert.equal(c.pulls, 10);
  }

  // 2) 前 9 抽已出 SSR（ssrPity=0 / 8）→ 第 10 抽不额外强塞：基础 R 的 seed 仍出 R
  const P0 = { ...FRESH_CAPS, pulls: 9, ssrPity: 0, srPity: 0, guaranteed: false };
  const seedR9 = findSeed(P0, 5, 'R'); // 第 10 抽（pulls=9，未触发启程）基础稀有度 = R 的 seed
  {
    const r = drawCapsules({ capsules: P0, stamps: 5, count: 1, now: T0, seed: seedR9 });
    assert.equal(r.pull.results[0].rarity, 'R', '前 9 抽已出 SSR（ssrPity=0）→ 第 10 抽不强制 SSR，照常出 R');
    assert.equal(r.capsules.ssrPity, 1);
    assert.equal(r.capsules.pulls, 10);
  }
  {
    const P8 = { ...P0, ssrPity: 8 };
    const r = drawCapsules({ capsules: P8, stamps: 5, count: 1, now: T0, seed: seedR9 });
    assert.equal(r.pull.results[0].rarity, 'R', '前 9 抽已出 SSR（ssrPity=8 < 9）→ 第 10 抽不强制 SSR');
    assert.equal(r.capsules.ssrPity, 9);
    assert.equal(r.capsules.pulls, 10);
  }
  // 端到端：真抽 9 次且其中出过 SSR → 第 10 抽用基础 R seed 仍出 R
  {
    let g = null;
    let first9 = [];
    for (let i = 0; i < 300; i++) {
      let c = FRESH_CAPS;
      const arr = [];
      for (let k = 0; k < 9; k++) {
        const r = drawCapsules({ capsules: c, stamps: 10, count: 1, now: T0, seed: 'cfirst9-ssr-' + i });
        arr.push(r.pull.results[0].rarity);
        c = r.capsules;
      }
      if (arr.includes('SSR')) { g = c; first9 = arr; break; }
    }
    assert.ok(first9.includes('SSR'), '应能找到前 9 抽出过 SSR 的 seed');
    assert.equal(g.pulls, 9);
    assert.ok(g.ssrPity <= 8, '前 9 抽已出 SSR → ssrPity 最大 8');
    const seedR = findSeed(g, 5, 'R');
    const tenth = drawCapsules({ capsules: g, stamps: 5, count: 1, now: T0, seed: seedR });
    assert.equal(tenth.pull.results[0].rarity, 'R', '前 9 抽已出过 SSR → 第 10 抽不再强制 SSR（基础 R 就出 R）');
    assert.equal(tenth.capsules.pulls, 10);
  }

  // 3) 前 9 抽无 SSR（pulls=9, ssrPity=9）→ 第 10 抽即使基础 R、srPity=0 也强制 SSR；srPity=9 时 SSR 优先
  {
    const B = { ...P0, ssrPity: 9 };
    const r = drawCapsules({ capsules: B, stamps: 5, count: 1, now: T0, seed: seedR9 });
    assert.equal(r.pull.results[0].rarity, 'SSR', '前 9 抽无 SSR → 第 10 抽必 SSR（即使基础 R、srPity=0）');
    assert.equal(r.capsules.pulls, 10);
    assert.equal(r.capsules.ssrPity, 0);
    assert.equal(r.capsules.srPity, 0);
    assert.equal(r.capsules.guaranteed, !r.pull.results[0].featured, '启程 SSR 也走 50/50 大保底：歪了 → guaranteed=true');
    assert.ok(SSR_CHARM_IDS.includes(r.pull.results[0].charmId), '启程 SSR 只会是 16 只 SSR 小生灵之一');
    const B2 = { ...B, srPity: 9 };
    const r2 = drawCapsules({ capsules: B2, stamps: 5, count: 1, now: T0, seed: seedR9 });
    assert.equal(r2.pull.results[0].rarity, 'SSR', '启程保底（SSR）优先于 SR+ 保底');
    assert.equal(r2.capsules.srPity, 0);
    assert.equal(r2.capsules.ssrPity, 0);
  }

  // 4) 与 50/50 大保底叠加：第 10 抽强制 SSR 的当期/歪了照常影响 guaranteed
  {
    const B = { ...P0, ssrPity: 9 };
    const missSeed = findSsrSeed(B, 5, false, { now: T0 });
    const miss = drawCapsules({ capsules: B, stamps: 5, count: 1, now: T0, seed: missSeed });
    assert.equal(miss.pull.results[0].rarity, 'SSR');
    assert.equal(miss.pull.results[0].featured, false);
    assert.equal(miss.capsules.guaranteed, true, '启程 SSR 歪了 → 下次 SSR 必为当期');
    assert.notEqual(miss.pull.results[0].charmId, featuredCharmId(T0));
    const hitSeed = findSsrSeed(B, 5, true, { now: T0 });
    const hit = drawCapsules({ capsules: B, stamps: 5, count: 1, now: T0, seed: hitSeed });
    assert.equal(hit.pull.results[0].featured, true);
    assert.equal(hit.pull.results[0].charmId, featuredCharmId(T0));
    assert.equal(hit.capsules.guaranteed, false);
    // 带大保底进第 10 抽 → 启程 SSR 必为当期
    const G = { ...B, guaranteed: true };
    for (let i = 0; i < 8; i++) {
      const r = drawCapsules({ capsules: G, stamps: 5, count: 1, now: T0, seed: 'cbeginner-guaranteed-' + i });
      assert.equal(r.pull.results[0].rarity, 'SSR', '前 9 抽无 SSR → 第 10 抽必 SSR');
      assert.equal(r.pull.results[0].featured, true, '大保底 + 启程 SSR → 必为当期');
      assert.equal(r.pull.results[0].charmId, featuredCharmId(T0));
      assert.equal(r.capsules.guaranteed, false, '抽到当期后清除大保底');
    }
  }

  // 5) pulls>=10 后启程保底不生效：pulls=10/11、ssrPity=9、srPity=0 → 基础 R 的 seed 出 R
  {
    const P10 = { ...FRESH_CAPS, pulls: 10, ssrPity: 9, srPity: 0, guaranteed: false };
    const seedR10 = findSeed(P10, 5, 'R');
    const r = drawCapsules({ capsules: P10, stamps: 5, count: 1, now: T0, seed: seedR10 });
    assert.equal(r.pull.results[0].rarity, 'R', 'pulls=10 后启程保底失效：即使 ssrPity=9，基础 R 仍出 R');
    assert.equal(r.capsules.pulls, 11);
    assert.equal(r.capsules.ssrPity, 10);
    const P11 = { ...P10, pulls: 11 };
    const r11 = drawCapsules({ capsules: P11, stamps: 5, count: 1, now: T0, seed: findSeed(P11, 5, 'R') });
    assert.equal(r11.pull.results[0].rarity, 'R', 'pulls=11 后启程保底不生效');
    assert.equal(r11.capsules.ssrPity, 10);
  }

  // 6) 与 60 抽硬保底叠加：pulls=9 且 ssrPity=59 → 必 SSR；pulls>=10 后 ssrPity=59 仍必 SSR
  {
    const B = { ...P0, ssrPity: 59 };
    const r = drawCapsules({ capsules: B, stamps: 5, count: 1, now: T0, seed: seedR9 });
    assert.equal(r.pull.results[0].rarity, 'SSR', '启程保底与 60 抽保底叠加 → 必 SSR');
    assert.equal(r.capsules.ssrPity, 0);
    const P60 = { ...FRESH_CAPS, pulls: 100, ssrPity: 59, guaranteed: false };
    const seedR = findSeed({ ...P60, ssrPity: 0 }, 5, 'R');
    const r60 = drawCapsules({ capsules: P60, stamps: 5, count: 1, now: T0, seed: seedR });
    assert.equal(r60.pull.results[0].rarity, 'SSR', 'pulls>=10 后 60 抽硬保底仍生效');
    assert.equal(r60.capsules.ssrPity, 0);
  }
});

test('SR+ 10 抽硬保底与 SSR 60 抽硬保底：第 10 抽必 SR+（SSR 仍按 3%）；第 60 抽必 SSR；计数延续', () => {
  const base = { ...FRESH_CAPS, pulls: 10 }; // 过了启程保底窗口（pulls>=10），单测 SR+/60 保底本身
  const seedR = findSeed(base, 5, 'R');
  const seedSR = findSeed(base, 5, 'SR');
  const seedSSR = findSeed(base, 5, 'SSR');

  // SR+ 保底拍：srPity=9 + 基础 R → SR；ssrPity 继续 +1
  let c = { ...base, srPity: 9, ssrPity: 0 };
  let r = drawCapsules({ capsules: c, stamps: 5, count: 1, now: T0, seed: seedR });
  assert.equal(r.pull.results[0].rarity, 'SR', '连续 9 抽未出 SR+ → 第 10 抽必 SR+');
  assert.equal(r.capsules.srPity, 0);
  assert.equal(r.capsules.ssrPity, 1);
  // srPity=9 + 基础 SSR → 仍是 SSR（保底不压 SSR）
  c = { ...base, srPity: 9, ssrPity: 0 };
  r = drawCapsules({ capsules: c, stamps: 5, count: 1, now: T0, seed: seedSSR });
  assert.equal(r.pull.results[0].rarity, 'SSR');
  assert.equal(r.capsules.srPity, 0);
  assert.equal(r.capsules.ssrPity, 0);
  // srPity=9 + 基础 SR → SR
  c = { ...base, srPity: 9, ssrPity: 0 };
  r = drawCapsules({ capsules: c, stamps: 5, count: 1, now: T0, seed: seedSR });
  assert.equal(r.pull.results[0].rarity, 'SR');

  // 从零开始的新号十连：前 9 张全 R → 第 10 张同时触发 SR+ 保底与启程保底 → 必 SSR
  let demo10 = null;
  for (let i = 0; i < 800 && !demo10; i++) {
    const rr = drawCapsules({ capsules: FRESH_CAPS, stamps: 10, count: 10, now: T0, seed: 'csr-pity-' + i });
    if (rr.pull.results.slice(0, 9).every((x) => x.rarity === 'R')) demo10 = rr;
  }
  assert.ok(demo10, '应能找到前 9 张全 R 的十连 seed');
  assert.equal(demo10.pull.results[9].rarity, 'SSR', '前 9 张全 R → 第 10 张触发启程保底 → SSR');
  assert.equal(demo10.capsules.srPity, 0);
  assert.equal(demo10.capsules.ssrPity, 0);

  // 任意 200 个新号十连：至少 1 张 SR+ 且必含 SSR；前 9 张无 SSR → 第 10 张必 SSR
  for (let i = 0; i < 200; i++) {
    const rr = drawCapsules({ capsules: FRESH_CAPS, stamps: 10, count: 10, now: T0, seed: 'cten-sr-' + i });
    assert.equal(rr.ok, true);
    assert.ok(rr.pull.results.some((x) => x.rarity === 'SR' || x.rarity === 'SSR'), '十连至少一张 SR+（seed ' + i + '）');
    assert.ok(rr.pull.results.some((x) => x.rarity === 'SSR'), '新号十连必含 SSR（seed ' + i + '）');
    if (!rr.pull.results.slice(0, 9).some((x) => x.rarity === 'SSR')) {
      assert.equal(rr.pull.results[9].rarity, 'SSR', '前 9 张无 SSR → 第 10 张必 SSR');
    }
    assert.ok(rr.capsules.srPity >= 0 && rr.capsules.srPity <= 9);
    if (rr.capsules.srPity === 9) {
      const nxt = drawCapsules({ capsules: { ...rr.capsules, pulls: 10 }, stamps: 10, count: 1, now: T0, seed: 'cafter-9-' + i });
      assert.notEqual(nxt.pull.results[0].rarity, 'R', 'srPity=9 时下一抽必 SR+');
    }
  }

  // SSR 60 抽硬保底（从 pulls=10 起，绕过启程保底）：前 59 抽无 SSR → 第 60 抽必 SSR
  let demo60 = null;
  for (let i = 0; i < 300 && !demo60; i++) {
    let cc = { ...FRESH_CAPS, pulls: 10 };
    let firstSsrAt = -1;
    for (let k = 0; k < 60; k++) {
      const rr = drawCapsules({ capsules: cc, stamps: 60, count: 1, now: T0, seed: 'cssr-pity-' + i });
      assert.equal(rr.ok, true);
      const isSsr = rr.pull.results[0].rarity === 'SSR';
      if (k === 59 && firstSsrAt < 0 && isSsr) demo60 = { last: rr, before: cc };
      if (isSsr && firstSsrAt < 0) firstSsrAt = k;
      cc = rr.capsules;
    }
    assert.ok(firstSsrAt >= 0 && firstSsrAt <= 59, '60 抽内必出 SSR（seed ' + i + '）');
  }
  assert.ok(demo60, '应能找到前 59 抽无 SSR 的 seed');
  assert.equal(demo60.before.pulls, 69, '抽前累计 10 + 59 = 69 抽（已过新手期）');
  assert.equal(demo60.before.ssrPity, 59, '前 59 抽无 SSR → ssrPity 累计到 59');
  assert.equal(demo60.last.pull.results[0].rarity, 'SSR', '第 60 抽必 SSR');
  assert.equal(demo60.last.capsules.ssrPity, 0);

  // 20 个 60 连（从 pulls=10 开始）都至少 1 张 SSR
  for (let i = 0; i < 20; i++) {
    let cc = { ...FRESH_CAPS, pulls: 10 };
    let ssr = 0;
    for (let k = 0; k < 60; k++) {
      const rr = drawCapsules({ capsules: cc, stamps: 60, count: 1, now: T0, seed: 'csixy-any-' + i });
      if (rr.pull.results[0].rarity === 'SSR') ssr += 1;
      cc = rr.capsules;
    }
    assert.ok(ssr >= 1, '60 抽必出 SSR（seed ' + i + '）');
  }

  // 两条保底叠加：ssrPity=58 + srPity=9 + 基础 R → 这抽是 SR（不是 SSR），ssrPity 到 59；下一抽必 SSR
  const combo = { ...base, ssrPity: 58, srPity: 9, guaranteed: false };
  const r1 = drawCapsules({ capsules: combo, stamps: 5, count: 1, now: T0, seed: seedR });
  assert.equal(r1.pull.results[0].rarity, 'SR', '第 59 抽无 SSR 且触发 SR+ 保底 → SR；SSR 硬保底留给第 60 抽');
  assert.equal(r1.capsules.ssrPity, 59);
  assert.equal(r1.capsules.srPity, 0);
  const r2 = drawCapsules({ capsules: r1.capsules, stamps: 5, count: 1, now: T0, seed: seedR });
  assert.equal(r2.pull.results[0].rarity, 'SSR', 'ssrPity=59 → 下一抽必 SSR');
  assert.equal(r2.capsules.ssrPity, 0);
  assert.equal(r2.capsules.srPity, 0);
});

test('计数跨调用延续：R 累加两条、SR 清 srPity、SSR 清两条；跨周不重置；大保底只在当期 SSR 时清除；跨周/跨期延续', () => {
  // 从 pulls=10 开始（避开启程保底）：R → R → SR → R → 跨周 → R → SSR（自然）
  let c = { ...FRESH_CAPS, pulls: 10, srPity: 0, ssrPity: 0, guaranteed: false };
  const week2 = T0 + WEEK;
  assert.notEqual(featuredCharmId(T0), featuredCharmId(week2), '跨周 → 本期 UP 换一只');

  let seed = findSeed(c, 100, 'R', { now: T0 });
  let r = drawCapsules({ capsules: c, stamps: 100, count: 1, now: T0, seed });
  assert.equal(r.pull.results[0].rarity, 'R');
  c = r.capsules;
  assert.equal(c.srPity, 1);
  assert.equal(c.ssrPity, 1);
  assert.equal(c.guaranteed, false);
  assert.equal(c.pulls, 11);

  seed = findSeed(c, 100, 'R', { now: T0 });
  r = drawCapsules({ capsules: c, stamps: 100, count: 1, now: T0, seed });
  c = r.capsules;
  assert.equal(c.srPity, 2);
  assert.equal(c.ssrPity, 2);
  assert.equal(c.pulls, 12);

  seed = findSeed(c, 100, 'SR', { now: T0 });
  r = drawCapsules({ capsules: c, stamps: 100, count: 1, now: T0, seed });
  c = r.capsules;
  assert.equal(r.pull.results[0].rarity, 'SR');
  assert.equal(c.srPity, 0, 'SR → srPity 清零');
  assert.equal(c.ssrPity, 3, 'SR → ssrPity 继续 +1');
  assert.equal(c.pulls, 13);

  seed = findSeed(c, 100, 'R', { now: week2 });
  r = drawCapsules({ capsules: c, stamps: 100, count: 1, now: week2, seed });
  c = r.capsules;
  assert.equal(r.pull.results[0].rarity, 'R');
  assert.equal(r.pull.featuredId, featuredCharmId(week2), '跨周抽卡用新一周的 UP');
  assert.equal(c.srPity, 1);
  assert.equal(c.ssrPity, 4, '跨周后 ssrPity 从 3 → 4（不重置）');
  assert.equal(c.pulls, 14);

  seed = findSeed(c, 100, 'SSR', { now: week2, max: 3000 });
  r = drawCapsules({ capsules: c, stamps: 100, count: 1, now: week2, seed });
  c = r.capsules;
  assert.equal(r.pull.results[0].rarity, 'SSR');
  assert.ok(SSR_CHARM_IDS.includes(r.pull.results[0].charmId));
  assert.equal(c.srPity, 0, 'SSR → srPity 清零');
  assert.equal(c.ssrPity, 0, 'SSR → ssrPity 清零');
  assert.equal(c.guaranteed, !r.pull.results[0].featured, '歪了 → guaranteed=true；当期 → false');
  assert.equal(c.pulls, 15);

  // 持久化往返：计数/卡册/三叶草/旧 gacha 原样；不重送
  const round = normalizeSecondLife({ ...emptySecondLife(), gacha: { ...emptyGacha(), stamps: 2 }, capsules: JSON.parse(JSON.stringify(c)), clovers: 1 });
  assert.deepEqual(round.capsules, c, 'JSON 往返不丢 capsules 计数/卡册，也不重送');
  assert.equal(round.gacha.stamps, 2, '已有 capsules → 不 +10');
  assert.equal(round.clovers, 1);
  const next = drawCapsules({ capsules: round.capsules, stamps: round.gacha.stamps, count: 1, now: week2, seed: 'after-roundtrip' });
  assert.equal(next.capsules.pulls, 16);

  // 大保底 50/50（从 pulls=10 起、强制 SSR）：
  const base = { ...FRESH_CAPS, pulls: 10, ssrPity: 59, guaranteed: false };
  const missSeed = findSsrSeed(base, 100, false, { now: T0 });
  const miss = drawCapsules({ capsules: base, stamps: 100, count: 1, now: T0, seed: missSeed });
  assert.equal(miss.pull.results[0].rarity, 'SSR');
  assert.equal(miss.pull.results[0].featured, false, '歪了');
  assert.notEqual(miss.pull.results[0].charmId, featuredCharmId(T0));
  assert.ok(SSR_CHARM_IDS.includes(miss.pull.results[0].charmId), '歪到的仍是 16 只 SSR 之一');
  assert.equal(miss.capsules.guaranteed, true, '歪了 → 下次 SSR 必为当期');
  // 中间非 SSR：大保底不清除、计数继续
  const nonSeed = findSeed(miss.capsules, 100, 'R', { now: week2 });
  const non = drawCapsules({ capsules: miss.capsules, stamps: 100, count: 1, now: week2, seed: nonSeed });
  assert.equal(non.pull.results[0].rarity, 'R');
  assert.equal(non.capsules.guaranteed, true, '非 SSR 不清除大保底');
  // 跨周强制 SSR：即使无大保底时会歪的 seed，guaranteed=true 必须给新一期 UP
  const g2 = { ...non.capsules, ssrPity: 59 };
  const probe = { ...g2, guaranteed: false };
  const missSeed2 = findSsrSeed(probe, 100, false, { now: week2 });
  const forceHit = drawCapsules({ capsules: g2, stamps: 100, count: 1, now: week2, seed: missSeed2 });
  assert.equal(forceHit.pull.results[0].rarity, 'SSR');
  assert.equal(forceHit.pull.results[0].featured, true, '大保底：下张 SSR 必为当期（跨周延续）');
  assert.equal(forceHit.pull.results[0].charmId, featuredCharmId(week2), '当期 = 新一周的 UP，不是上周的');
  assert.equal(forceHit.capsules.guaranteed, false, '抽到当期后清除大保底');
  // 当期命中 → guaranteed=false；再歪 → true；再强制 → 必当期
  const hitSeed = findSsrSeed(base, 100, true, { now: T0 });
  const hit = drawCapsules({ capsules: base, stamps: 100, count: 1, now: T0, seed: hitSeed });
  assert.equal(hit.pull.results[0].featured, true);
  assert.equal(hit.pull.results[0].charmId, featuredCharmId(T0));
  assert.equal(hit.capsules.guaranteed, false);
  const missAgainBase = { ...hit.capsules, ssrPity: 59 };
  const missSeed3 = findSsrSeed(missAgainBase, 100, false, { now: T0 });
  const missAgain = drawCapsules({ capsules: missAgainBase, stamps: 100, count: 1, now: T0, seed: missSeed3 });
  assert.equal(missAgain.pull.results[0].featured, false);
  assert.equal(missAgain.capsules.guaranteed, true);
  const g3 = { ...missAgain.capsules, ssrPity: 59, guaranteed: true };
  const anyMiss = findSsrSeed({ ...g3, guaranteed: false }, 100, false, { now: T0 });
  const forced = drawCapsules({ capsules: g3, stamps: 100, count: 1, now: T0, seed: anyMiss });
  assert.equal(forced.pull.results[0].featured, true);
  assert.equal(forced.pull.results[0].charmId, featuredCharmId(T0));
  assert.equal(forced.capsules.guaranteed, false);
});

/* ── 7. 重复换邮票 / ×N / 上限 ────────────────────────────────────────────── */

test('V6 重复不返邮票：NEW/×N/copies/bond（1 初见 / 2–3 熟悉 / ≥4 旅伴）；十连内重复；只扣票不返票（共享 gacha.stamps 同步）', () => {
  // 同一状态 + 同一 seed → 同一只 charm；预先拥有它 → 变重复
  const base = { ...FRESH_CAPS, pulls: 10 };
  const stamps = 20;

  // R +1
  let seed = findSeed(base, stamps, 'R');
  let first = drawCapsules({ capsules: base, stamps, count: 1, now: T0, seed });
  let charmId = first.pull.results[0].charmId;
  assert.equal(first.pull.results[0].rarity, 'R');
  assert.equal(first.pull.results[0].isNew, true);
  assert.equal(first.pull.results[0].dupStamps, 0);
  assert.equal(first.stamps, 19, '新 charm：20 - 1');
  assert.equal(first.capsules.owned[charmId], 1);
  let dup = drawCapsules({ capsules: { ...base, owned: { [charmId]: 2 } }, stamps, count: 1, now: T0, seed });
  assert.equal(dup.pull.results[0].charmId, charmId, '同状态同 seed → 同一只');
  assert.equal(dup.pull.results[0].isNew, false);
  assert.equal(dup.pull.results[0].dupStamps, 0, 'V6：R 重复不返邮票');
  assert.equal(dup.pull.gained, 0);
  assert.equal(dup.pull.stampsAfter, 19, '20 - 1（无返票）');
  assert.equal(dup.stamps, 19);
  assert.equal(dup.capsules.owned[charmId], 3, '×N 记录 +1（2 → 3）');
  assert.equal(dup.pull.results[0].copies, 3);
  assert.equal(dup.pull.results[0].bond, 2, '2–3 份 → 熟悉(2)');

  // SR +3
  seed = findSeed(base, stamps, 'SR');
  first = drawCapsules({ capsules: base, stamps, count: 1, now: T0, seed });
  charmId = first.pull.results[0].charmId;
  assert.equal(first.pull.results[0].rarity, 'SR');
  dup = drawCapsules({ capsules: { ...base, owned: { [charmId]: 1 } }, stamps, count: 1, now: T0, seed });
  assert.equal(dup.pull.results[0].isNew, false);
  assert.equal(dup.pull.results[0].dupStamps, 0, 'V6：SR 重复不返邮票');
  assert.equal(dup.pull.gained, 0);
  assert.equal(dup.stamps, 19, '20 - 1（无返票）');
  assert.equal(dup.capsules.owned[charmId], 2);
  assert.equal(dup.pull.results[0].copies, 2);
  assert.equal(dup.pull.results[0].bond, 2, '2 份 → 熟悉(2)');

  // SSR +10（强制 ssrPity=59；歪了也照常按 SSR 换 10）
  const ssrBase = { ...base, ssrPity: 59, guaranteed: false };
  seed = findSsrSeed(ssrBase, stamps, false, { now: T0 });
  first = drawCapsules({ capsules: ssrBase, stamps, count: 1, now: T0, seed });
  charmId = first.pull.results[0].charmId;
  assert.equal(first.pull.results[0].rarity, 'SSR');
  assert.equal(first.pull.results[0].featured, false);
  dup = drawCapsules({ capsules: { ...ssrBase, owned: { [charmId]: 1 } }, stamps, count: 1, now: T0, seed });
  assert.equal(dup.pull.results[0].charmId, charmId);
  assert.equal(dup.pull.results[0].isNew, false);
  assert.equal(dup.pull.results[0].dupStamps, 0, 'V6：SSR 重复不返邮票');
  assert.equal(dup.pull.gained, 0);
  assert.equal(dup.stamps, 19, '20 - 1（无返票）');
  assert.equal(dup.capsules.owned[charmId], 2);
  assert.equal(dup.pull.results[0].copies, 2);
  assert.equal(dup.pull.results[0].bond, 2, '2 份 → 熟悉(2)');
  assert.equal(dup.capsules.guaranteed, true, '歪了 → 大保底仍生效（与换邮票无关）');

  // 全 64 只已拥有 → 十连十张全重复；gained/dupStamps/×N/账目守恒（state 层，票从 gacha.stamps 共享）
  const allOwned = Object.fromEntries(SL_CHARMS.map((c) => [c.id, 1]));
  const st = mkState({ gacha: { stamps: 100 }, capsules: { pulls: 10, owned: allOwned } });
  const ten = pullCapsules(st, { count: 10, now: T0, seed: 'capsule-dup-ten' });
  assert.equal(ten.ok, true);
  assert.equal(ten.pull.results.length, 10);
  assert.ok(ten.pull.results.every((x) => x.isNew === false), '全拥有 → 十张全重复');
  const occ = {};
  let dupSum = 0;
  for (const res of ten.pull.results) {
    assert.equal(res.dupStamps, 0, 'V6：重复不返邮票（全稀有度）');
    occ[res.charmId] = (occ[res.charmId] || 0) + 1;
    assert.equal(res.copies, 1 + occ[res.charmId], '原 1 份 + 本次内第 n 次抽到 → copies = 1 + n');
    assert.equal(res.bond, Cap.bondLevelOf(res.copies), 'bond 由 copies 派生（≥4 → 旅伴）');
    dupSum += res.dupStamps;
  }
  assert.equal(ten.pull.gained, 0);
  assert.equal(ten.pull.stampsAfter, 100 - 10, '只扣 10 票、无返票');
  assert.equal(ten.secondLife.gacha.stamps, 90, '共享邮票：gacha.stamps = 90');
  assert.equal(ten.secondLife.capsules.pulls, 20);
  for (const [id, n] of Object.entries(occ)) assert.equal(ten.secondLife.capsules.owned[id], 1 + n, '×N 记录累加: ' + id);
  assert.equal(Object.values(ten.secondLife.capsules.owned).reduce((a, b) => a + b, 0), 64 + 10, '总获得次数 = 原 64 + 本次 10');
  assert.deepEqual(ten.secondLife.gacha.cards, {}, '扭蛋不写旧 132 卡册');
  assert.equal(ten.secondLife.gacha.pulls, 0);

  // 十连内出现同 charm 重复：第一张 NEW，后面的 isNew:false + 换邮票
  let within = null;
  for (let i = 0; i < 300 && !within; i++) {
    const rr = drawCapsules({ capsules: FRESH_CAPS, stamps: 10, count: 10, now: T0, seed: 'cwithin-' + i });
    const seenIdx = new Map();
    for (let k = 0; k < rr.pull.results.length; k++) {
      const id = rr.pull.results[k].charmId;
      if (seenIdx.has(id)) { within = { rr, dupIdx: k, firstIdx: seenIdx.get(id) }; break; }
      seenIdx.set(id, k);
    }
  }
  assert.ok(within, '十连里应能找到同 charm 重复');
  {
    const { rr, dupIdx, firstIdx } = within;
    const res = rr.pull.results[dupIdx];
    assert.equal(res.isNew, false, '同十连里第二次出现的 charm isNew:false');
    assert.equal(res.dupStamps, 0, 'V6：同十连内重复也不返邮票');
    assert.equal(res.copies, 2, '同十连里第二次出现 → copies=2');
    assert.equal(res.bond, 3 - 1, '2 份 → 熟悉(2)');
    assert.equal(rr.pull.results[firstIdx].isNew, true, '第一次出现仍是 NEW');
    assert.equal(rr.pull.results[firstIdx].dupStamps, 0);
    assert.equal(rr.pull.results[firstIdx].copies, 1);
    assert.equal(rr.pull.results[firstIdx].bond, 1, '1 份 → 初见(1)');
    assert.equal(rr.capsules.owned[res.charmId], rr.pull.results.filter((x) => x.charmId === res.charmId).length);
  }

  // 9999 上限：V6 不再返票 → 只扣成本；高余额不会因重复入账触顶/溢出
  const capG = mkState({ gacha: { stamps: 9999 }, capsules: { pulls: 10, owned: allOwned } });
  const seedCapR = findSeed(capG.secondLife.capsules, 9999, 'R');
  const capR = pullCapsules(capG, { count: 1, now: T0, seed: seedCapR });
  assert.equal(capR.ok, true);
  assert.equal(capR.pull.results[0].rarity, 'R');
  assert.equal(capR.pull.results[0].isNew, false);
  assert.equal(capR.pull.results[0].dupStamps, 0);
  assert.equal(capR.pull.gained, 0);
  assert.equal(capR.pull.stampsAfter, 9998, '只扣 1 票，不返票');
  assert.equal(capR.secondLife.gacha.stamps, 9998);
  assert.equal(viewCaps(capR.secondLife).stamps, 9998);
  const capTen = pullCapsules(capG, { count: 10, now: T0, seed: 'capsule-cap-ten' });
  assert.equal(capTen.ok, true);
  assert.equal(capTen.pull.stampsAfter, 9999 - 10);
  assert.equal(capTen.pull.gained, 0);
  assert.equal(capTen.pull.results.reduce((a, x) => a + x.dupStamps, 0), 0);
});

function viewCaps(life) {
  return secondLifeView({ secondLife: life, inventory: {} }, T0).capsules;
}

/* ── 8. 三叶草：采一株 +1 邮票；0 株 no-clover；归来补到 3（不叠加）─────────── */

test('V6 三叶草：采一株 -1 株、cloverWallet +1（不再 +邮票）；0 株 no-clover 不改状态；不设每日/冷却', () => {
  // 3 → 2 → 1 → 0；每次 +1 邮票；只改 clovers + gacha.stamps
  let state = mkState({ gacha: { stamps: 10 }, capsules: { pulls: 2, srPity: 1, ssrPity: 5, guaranteed: true, owned: { cloud: 2, stamp: 1 } } });
  const capsBefore = clone(state.secondLife.capsules);
  for (let i = 0; i < 3; i++) {
    const before = state;
    const r = harvestClover(before);
    assert.equal(r.ok, true);
    assert.equal(r.changed, true);
    assert.deepEqual(r.clover, { harvested: 1, left: 2 - i });
    assert.equal(r.secondLife.clovers, 2 - i);
    assert.equal(r.secondLife.gacha.stamps, 10, 'V6：采草不再 +邮票（gacha.stamps 保持 10）');
    assert.equal(r.secondLife.cloverWallet, 1 + i, '每采一株 cloverWallet +1');
    assert.deepEqual(r.secondLife.capsules, before.secondLife.capsules, '采草不动扭蛋状态/卡册/保底');
    assert.deepEqual(r.secondLife.gacha.cards, before.secondLife.gacha.cards, '采草不动旧 132 卡册');
    assert.equal(r.secondLife.gacha.pulls, before.secondLife.gacha.pulls, '采草不算抽数');
    assert.deepEqual(r.secondLife.capsules, capsBefore);
    // 除 clovers 与 cloverWallet 外全部不变
    const strip = (life) => { const { clovers, cloverWallet, ...rest } = life; return rest; };
    assert.deepEqual(strip(r.secondLife), strip(normalizeSecondLife(before.secondLife)), '采草只改 clovers + cloverWallet');
    // 视图同步
    const v = secondLifeView({ secondLife: r.secondLife, inventory: {} }, T0);
    assert.equal(v.clovers, 2 - i);
    assert.equal(v.cloverWallet, 1 + i, '视图 cloverWallet 同步 +1');
    assert.equal(v.capsules.stamps, 10, 'V6：capsules.stamps 不因采草增加');
    assert.equal(v.gacha.stamps, 10);
    assert.equal(v.capsules.ownedCount, 2);
    state = { secondLife: r.secondLife, inventory: {} };
  }
  assert.equal(state.secondLife.clovers, 0);
  assert.equal(state.secondLife.cloverWallet, 3);
  assert.equal(state.secondLife.gacha.stamps, 10);

  // 0 株：no-clover，不改状态、不扣票
  const at0 = deepFreeze(state);
  const at0Str = JSON.stringify(at0);
  const fail = harvestClover(at0);
  assert.equal(fail.ok, false);
  assert.equal(fail.reason, 'no-clover');
  assert.equal(fail.changed, false);
  assert.equal(fail.clover, undefined);
  assert.deepEqual(fail.secondLife, normalizeSecondLife(at0.secondLife));
  assert.equal(fail.secondLife.gacha.stamps, 10);
  assert.equal(fail.secondLife.clovers, 0);
  assert.equal(JSON.stringify(at0), at0Str, '失败不修改入参');

  // 初始 3 株、无 capsules/clovers 的空 state 也能采（按默认 3 株、10 票；钱包 0 → 1）
  const fromEmpty = harvestClover({});
  assert.equal(fromEmpty.ok, true);
  assert.equal(fromEmpty.clover.left, 2);
  assert.equal(fromEmpty.secondLife.gacha.stamps, 10, '采草不再 +邮票');
  assert.equal(fromEmpty.secondLife.cloverWallet, 1, '采一株 → 钱包 1');
  assert.equal(fromEmpty.secondLife.clovers, 2);
  // 裸 secondLife 也可
  const bare = deepFreeze(normalizeSecondLife({ ...emptySecondLife(), clovers: 1, gacha: { ...emptyGacha(), stamps: 5 } }));
  const hb = harvestClover(bare);
  assert.equal(hb.ok, true);
  assert.equal(hb.clover.left, 0);
  assert.equal(hb.secondLife.gacha.stamps, 5, '采草不动邮票');
  assert.equal(hb.secondLife.cloverWallet, 1);
  assert.equal(bare.clovers, 1, '入参不被修改');

  // 钱包上限 9999：仍可采（clovers -1），钱包夹在 9999
  const capState = mkState({ gacha: { stamps: 9999 }, clovers: 2, extra: { cloverWallet: 9999 } });
  const cap = harvestClover(capState);
  assert.equal(cap.ok, true);
  assert.deepEqual(cap.clover, { harvested: 1, left: 1 });
  assert.equal(cap.secondLife.clovers, 1);
  assert.equal(cap.secondLife.cloverWallet, 9999, '钱包上限 9999');
  assert.equal(cap.secondLife.gacha.stamps, 9999, '邮票不动');
  assert.equal(viewCaps(cap.secondLife).stamps, 9999);

  // 不设每日/冷却：连续采 3 株都成功，第 4 次才 no-clover；不依赖时间
  const c0 = mkState();
  let cur = c0;
  for (let i = 0; i < 3; i++) { const r = harvestClover(cur); assert.equal(r.ok, true); cur = { secondLife: r.secondLife, inventory: {} }; }
  assert.equal(cur.secondLife.clovers, 0);
  assert.equal(harvestClover(cur).reason, 'no-clover');
  // 没有任何「每天重置」「冷却」导出；capsules 抽卡也不消耗/重置三叶草
  for (const name of ['resetDaily', 'dailyReset', 'claimDaily', 'signIn', 'checkIn', 'cooldown', 'refillCloversDaily']) {
    assert.equal(typeof Cap[name], 'undefined', 'capsules 模块不应有日常/冷却接口: ' + name);
    assert.equal(typeof SL[name], 'undefined', 'second-life 模块不应有日常/冷却接口: ' + name);
  }
  const pulled = pullCapsules(mkState({ gacha: { stamps: 10 }, clovers: 2 }), { count: 1, now: T0, seed: 'clover-untouched' });
  assert.equal(pulled.secondLife.clovers, 2, '扭蛋不动三叶草');
});

test('V6 三叶草归来：0/1/2 株归来都补到 3；归来给 cloverWallet+6..10（不再 +10 邮票）；扭蛋/旧卡不动；再 tick 不重复', () => {
  function awayLife({ clovers, stamps = 5, caps = {} }) {
    const raw = {
      ...emptySecondLife(),
      status: 'away',
      awaySince: T0,
      trip: { cityId: 'chengdu', startedAt: T0, dueAt: T0 + HOUR, stage: 1, seed: 'clover-trip' },
      stats: { trips: 1, returns: 0, postcards: 0 },
      gacha: { ...emptyGacha(), stamps, cards: { 'city:chengdu': 2 } },
      capsules: { ...emptyCapsules(), ...caps },
      clovers,
    };
    return normalizeSecondLife(raw);
  }
  for (const [before, after] of [[0, 3], [1, 3], [2, 3], [3, 3]]) {
    const life = awayLife({ clovers: before, stamps: 5, caps: { pulls: 2, srPity: 3, ssrPity: 20, guaranteed: true, owned: { cloud: 1 } } });
    // 途中 tick（未到归期；可能寄明信片）不补三叶草、不加邮票
    const mid = tickSecondLife({ secondLife: life, inventory: {} }, { now: T0 + HOUR - 1, seed: 'not-yet' });
    assert.equal(mid.events.includes('returned'), false, '未到归期不归来');
    assert.equal(mid.secondLife.clovers, before, '途中不补三叶草');
    assert.equal(mid.secondLife.gacha.stamps, 5, '途中不加邮票');
    // 到点归来：clovers 补到 3（不是 +3）；cloverWallet +6..10；邮票只按新卡（不再 +10）；capsules 原样
    const rr = tickSecondLife({ secondLife: life, inventory: {} }, { now: T0 + HOUR, seed: 'back' });
    assert.ok(rr.events.includes('returned'));
    assert.equal(rr.secondLife.clovers, after, before + ' 株归来 → ' + after);
    const albumStamps = rr.secondLife.album.cards.reduce((n, c) => n + ({ R: 1, SR: 2, SSR: 3 }[c.rarity] || 0), 0);
    const rrStamps = 5 + albumStamps;
    const walletAfter = cloverIncomeFor('clover-trip');
    assert.equal(rr.secondLife.gacha.stamps, rrStamps, 'V6：归来不再 +10；5 + 首次收录新卡邮票');
    assert.equal(rr.secondLife.cloverWallet, walletAfter, 'V6：归来 cloverWallet += 6..10');
    assert.ok(walletAfter >= 6 && walletAfter <= 10);
    assert.deepEqual(rr.secondLife.capsules, life.capsules, '归来不动扭蛋状态/卡册/保底');
    assert.deepEqual(rr.secondLife.gacha.cards, { 'city:chengdu': 2 }, '归来不动旧卡册');
    // 同一 now 再 tick 不重复补/不加
    const dup = tickSecondLife({ secondLife: rr.secondLife, inventory: {} }, { now: T0 + HOUR, seed: 'back' });
    assert.equal(dup.changed, false);
    assert.equal(dup.secondLife.clovers, after);
    assert.equal(dup.secondLife.gacha.stamps, rrStamps);
    assert.equal(dup.secondLife.cloverWallet, walletAfter);
    // 采一株：left = after-1；钱包 +1；邮票不变；再采也成功（不设冷却）
    const h = harvestClover({ secondLife: rr.secondLife, inventory: {} });
    assert.equal(h.ok, true);
    assert.equal(h.clover.left, after - 1);
    assert.equal(h.secondLife.cloverWallet, walletAfter + 1, '采一株 → cloverWallet +1');
    assert.equal(h.secondLife.gacha.stamps, rrStamps, '采草不再 +邮票');
    const h2 = harvestClover({ secondLife: rr.secondLife, inventory: {} });
    assert.equal(h2.ok, true);
  }
  // 完整时间线：归来 → 采光 3 株（0 株）→ 下一趟归来又长回 3
  let s = { secondLife: emptySecondLife(), inventory: {} };
  let r = tickSecondLife(s, { now: T0, seed: 'plan' }); s = merge(s, r);
  r = tickSecondLife(s, { now: T0 + SL_TIMING.firstDepartMaxMs, seed: 'go' }); s = merge(s, r);
  assert.ok(r.events.includes('departed'));
  const trip = s.secondLife.trip;
  r = tickSecondLife(s, { now: trip.postcardAt + 1, seed: 'mid' }); s = merge(s, r);
  r = tickSecondLife(s, { now: trip.dueAt, seed: 'back' }); s = merge(s, r);
  assert.ok(r.events.includes('returned'));
  assert.equal(s.secondLife.clovers, 3, '第一趟归来：三叶草补到 3');
  for (let i = 0; i < 3; i++) {
    const h = harvestClover(s);
    assert.equal(h.ok, true);
    s = { secondLife: h.secondLife, inventory: {} };
  }
  assert.equal(s.secondLife.clovers, 0);
  const albumStamps1 = s.secondLife.album.cards.reduce((n, c) => n + ({ R: 1, SR: 2, SSR: 3 }[c.rarity] || 0), 0);
  assert.equal(s.secondLife.gacha.stamps, 10 + albumStamps1, 'V6：起始 10 + 首次收录新卡邮票；采 3 株不加邮票');
  assert.equal(s.secondLife.cloverWallet, cloverIncomeFor('go') + 3, '归来钱包 + 采 3 株（不再换邮票）');
  // 再出发 → 归来：0 株 → 3
  r = tickSecondLife(s, { now: s.secondLife.nextEligibleAt, seed: 'plan2' }); s = merge(s, r);
  r = tickSecondLife(s, { now: s.secondLife.nextEligibleAt + SL_TIMING.firstDepartMaxMs + HOUR, seed: 'go2' }); s = merge(s, r);
  assert.equal(s.secondLife.status, 'away', '第二趟已出发');
  r = tickSecondLife(s, { now: s.secondLife.trip.dueAt, seed: 'back2' }); s = merge(s, r);
  assert.ok(r.events.includes('returned'));
  assert.equal(s.secondLife.clovers, 3, '第二趟归来：0 → 3（补到 3，不叠加）');
  const albumStamps2 = s.secondLife.album.cards.reduce((n, c) => n + ({ R: 1, SR: 2, SSR: 3 }[c.rarity] || 0), 0);
  const expectedStamps2 = 10 + albumStamps2;
  assert.equal(s.secondLife.gacha.stamps, expectedStamps2, 'V6：无每趟 +10；只按 album 首次收录新卡累计');
  assert.ok(expectedStamps2 <= 10 + albumStamps1 + 9, '第二趟最多再加主城+同行+纪念物等新卡邮票（无 +10）');
  const v = secondLifeView(s, s.secondLife.lastReturnAt + 1);
  assert.equal(v.clovers, 3);
  assert.equal(v.capsules.stamps, expectedStamps2);
  assert.equal(v.gacha.stamps, expectedStamps2);
});

/* ── 9. 视图：capsules/clovers 投影与旧 gacha 保留 ─────────────────────────── */

test('视图 capsules/clovers：字段严格、64 catalog、featured 轮换、owned/ownedCount、stamps 镜像、rules/beginnerSSR；抽卡与采草后同步；不泄露内部', () => {
  const fresh = { secondLife: emptySecondLife(), inventory: {} };
  const now = T0;
  const v = secondLifeView(fresh, now);
  assert.deepEqual(Object.keys(v.capsules).sort(), [...CAPSULE_KEYS].sort(), 'capsules 投影字段必须严格符合契约');
  assert.equal(v.clovers, 3);
  assert.equal(v.capsules.stamps, 10, 'capsules.stamps 镜像 gacha.stamps');
  assert.equal(v.capsules.stamps, v.gacha.stamps);
  assert.equal(v.capsules.pulls, 0);
  assert.equal(v.capsules.srPity, 0);
  assert.equal(v.capsules.ssrPity, 0);
  assert.equal(v.capsules.guaranteed, false);
  assert.equal(v.capsules.beginnerSSR, 10);
  assert.equal(v.capsules.ownedCount, 0);
  assert.deepEqual(v.capsules.owned, {});
  assert.deepEqual(v.capsules.rules, RULES_EXPECT, 'capsules.rules 必须严格符合契约（含 cloverStamps/cloverMax）');
  assert.equal(v.capsules.rules.beginnerSSR, 10);
  assert.equal(Object.hasOwn(v.capsules, 'welcome'), false, 'welcome 只存状态，不投影');
  assert.equal(v.capsules.catalog.length, 64);
  for (const c of v.capsules.catalog) {
    assert.deepEqual(Object.keys(c).sort(), [...VIEW_CHARM_KEYS].sort());
    assert.equal(c.image, '/sharkpig-games/life/art/charm-' + c.id + '.png');
    assert.ok(c.name && c.quip);
    assert.ok(Array.from(c.quip).length <= 32);
  }
  assert.equal(v.capsules.catalog.filter((c) => c.rarity === 'SSR').length, 16);
  assert.equal(v.capsules.catalog.filter((c) => c.rarity === 'SR').length, 24);
  assert.equal(v.capsules.catalog.filter((c) => c.rarity === 'R').length, 24);
  const feat = v.capsules.catalog.find((c) => c.id === v.capsules.featuredId);
  assert.ok(feat, 'featured 必须在 catalog 里');
  assert.deepEqual(v.capsules.featured, feat, 'featured 是 catalog 里的同一张');
  assert.equal(v.capsules.featured.rarity, 'SSR');
  assert.ok(SSR_CHARM_IDS.includes(v.capsules.featuredId), 'featured 只从 16 只 SSR 里出');
  // 旧 gacha 投影仍完整（132 张旧卡 + 旧规则）
  assert.equal(v.gacha.catalog.length, 132);
  assert.equal(v.gacha.catalog.filter((c) => c.rarity === 'SSR').length, 12);
  assert.deepEqual(v.gacha.rules, {
    rates: { SSR: 3, SR: 17, R: 80 }, costs: { single: 1, ten: 10 }, srPity: 10, ssrPity: 60,
    beginnerSSR: 10, dupStamps: { R: 1, SR: 3, SSR: 10 }, tripStamps: 10, welcomeStamps: 10,
  });

  // 抽卡后同步：owned/ownedCount/pulls/stamps/pity/guaranteed/featuredId
  const r = pullCapsules(fresh, { count: 10, now, seed: 'view-capsule-ten' });
  assert.equal(r.ok, true);
  const st = { secondLife: r.secondLife, inventory: {} };
  const v2 = secondLifeView(st, now);
  assert.equal(v2.capsules.stamps, r.pull.stampsAfter);
  assert.equal(v2.capsules.stamps, v2.gacha.stamps, '抽卡后镜像仍相等');
  assert.equal(v2.capsules.pulls, 10);
  assert.equal(v2.capsules.srPity, r.pull.srPity);
  assert.equal(v2.capsules.ssrPity, r.pull.ssrPity);
  assert.equal(v2.capsules.guaranteed, r.pull.guaranteed);
  assert.equal(v2.capsules.featuredId, r.pull.featuredId);
  assert.deepEqual(v2.capsules.owned, r.secondLife.capsules.owned);
  assert.equal(v2.capsules.ownedCount, Object.keys(r.secondLife.capsules.owned).length);
  assert.ok(v2.capsules.ownedCount >= 1 && v2.capsules.ownedCount <= 10);
  for (const [id, n] of Object.entries(v2.capsules.owned)) {
    assert.ok(n >= 1 && Number.isInteger(n));
    assert.ok(v2.capsules.catalog.some((c) => c.id === id));
  }
  // 旧 gacha 132 卡册没被扭蛋动过
  assert.deepEqual(v2.gacha.owned, {});
  assert.equal(v2.gacha.pulls, 0);

  // 跨周：本期 UP 换一只（16 只循环）；catalog 仍是同一 64 只（全池始终在）；计数/卡册/邮票不变
  const week2 = T0 + WEEK;
  const v3 = secondLifeView(st, week2);
  assert.notEqual(v3.capsules.featuredId, v2.capsules.featuredId, '跨周 → 本期 UP 换一只');
  assert.equal(v3.capsules.featuredId, featuredCharmId(week2));
  assert.equal(v3.capsules.featured.id, featuredCharmId(week2));
  assert.deepEqual(v3.capsules.catalog.map((c) => c.id), v2.capsules.catalog.map((c) => c.id), 'catalog 不随期变化');
  assert.equal(v3.capsules.catalog.length, 64);
  assert.equal(v3.capsules.stamps, v2.capsules.stamps);
  assert.equal(v3.capsules.pulls, v2.capsules.pulls);
  assert.equal(v3.capsules.srPity, v2.capsules.srPity);
  assert.equal(v3.capsules.ssrPity, v2.capsules.ssrPity);
  assert.equal(v3.capsules.guaranteed, v2.capsules.guaranteed);
  assert.deepEqual(v3.capsules.owned, v2.capsules.owned);
  assert.equal(v3.clovers, v2.clovers);

  // V6 羁绊投影：bonds 仅已拥有 id→1|2|3；bondNames 对应阶名；未拥有不在 bonds 里
  assert.deepEqual(v.capsules.bonds, {}, '新档无已拥有 → bonds 空');
  assert.deepEqual(v.capsules.bondLevelNames, { 1: '初见', 2: '熟悉', 3: '旅伴' });
  for (const [id, n] of Object.entries(v2.capsules.owned)) {
    assert.equal(v2.capsules.bonds[id], Cap.bondLevelOf(n), 'bonds = 份数派生阶: ' + id);
    assert.equal(v2.capsules.bondNames[id], ['', '初见', '熟悉', '旅伴'][Cap.bondLevelOf(n)]);
  }
  assert.equal(Object.keys(v2.capsules.bonds).length, Object.keys(v2.capsules.owned).length, 'bonds 只含已拥有 id');

  // 采草后同步（V6）：clovers -1、cloverWallet +1；邮票不变（不再 +1 邮票）
  const h = harvestClover(st);
  assert.equal(h.ok, true);
  const v4 = secondLifeView({ secondLife: h.secondLife, inventory: {} }, now);
  assert.equal(v4.clovers, 2);
  assert.equal(v4.cloverWallet, v2.cloverWallet + 1, 'cloverWallet +1');
  assert.equal(v4.capsules.stamps, v2.capsules.stamps, '采草不再 +邮票');
  assert.equal(v4.gacha.stamps, v4.capsules.stamps);
  assert.equal(v4.shop.wallet, 1, 'V6：view.shop.wallet 同步 cloverWallet');
  assert.equal(v4.cloverWallet, 1);

  // 不泄露内部：capsules 子树无 welcome/seed/trip/dueAt/下一张；welcome 只存在 state
  const keys = collectKeys(v2.capsules);
  for (const bad of ['welcome', 'seed', 'trip', 'dueAt', 'remainingMs', 'remainMs', 'remaining', 'dest', 'failChance', 'stampsBefore', 'nextCharm', 'nextRarity', 'pityBefore', 'rngState']) {
    assert.equal(keys.has(bad), false, 'capsules 不得泄露内部字段: ' + bad);
  }
  assert.equal(keys.has('cards'), false, 'capsules 投影用 owned，不投影旧 gacha 的 cards');
  assert.equal(collectKeys(v4).has('clovers'), true);
  assert.equal(hasKeyDeep(v4.capsules, 'cooldown'), false);

  // 改视图结果不污染 state（owned/catalog/featured/rules 都是副本）
  const before = clone(r.secondLife);
  const firstOwned = Object.keys(v2.capsules.owned)[0];
  v2.capsules.owned[firstOwned] = 999;
  v2.capsules.catalog[0].name = 'HACK';
  v2.capsules.featured.name = 'HACK';
  v2.capsules.rules.rates.SSR = 100;
  assert.deepEqual(r.secondLife, before, '改视图不得污染状态');
  const v5 = secondLifeView(st, now);
  assert.equal(v5.capsules.catalog[0].name, SL_CHARMS[0].name);
  assert.notEqual(v5.capsules.featured.name, 'HACK');
  assert.equal(v5.capsules.rules.rates.SSR, 3);
  assert.equal(v5.capsules.owned[firstOwned], r.secondLife.capsules.owned[firstOwned]);

  // 坏 now / 坏状态：安全默认（64 张、10 票、clovers 3、capsules 空）
  for (const badState of [null, undefined, 42, 'x', [], {}, { secondLife: 'bad' }, { secondLife: { capsules: 'bad', gacha: 'bad', clovers: 'bad' } }]) {
    const vv = secondLifeView(badState, NaN);
    assert.equal(vv.capsules.catalog.length, 64);
    assert.equal(vv.capsules.stamps, 10, '缺胶囊/坏档 → 起始 10');
    assert.equal(vv.capsules.pulls, 0);
    assert.equal(vv.capsules.featuredId, featuredCharmId(0));
    assert.deepEqual(vv.capsules.owned, {});
    assert.equal(vv.capsules.ownedCount, 0);
    assert.equal(vv.clovers, 3);
    assert.equal(vv.gacha.catalog.length, 132);
  }
});

/* ── 10. 旧 gacha 不回归 / 共享邮票；无付费/每日 ───────────────────────────── */

test('新旧共存：旧 /life/gacha 的 pullGacha 不动 capsules、扭蛋不动旧卡；邮票共享；往返不重送；无付费/每日接口', () => {
  // 旧 gacha 单抽：只改 gacha；capsules 状态（除视图镜像）不动
  const st0 = mkState({
    gacha: { stamps: 10, pulls: 3, srPity: 2, ssrPity: 10, guaranteed: true, cards: { 'city:chengdu': 2 } },
    capsules: { pulls: 4, srPity: 1, ssrPity: 6, guaranteed: true, owned: { cloud: 2, stamp: 1 } },
    clovers: 2,
  });
  const g1 = pullGacha(st0, { count: 1, now: T0, seed: 'legacy-gacha-1' });
  assert.equal(g1.ok, true);
  assert.equal(g1.secondLife.gacha.stamps, 10 - 1 + g1.pull.gained);
  assert.deepEqual(g1.secondLife.capsules, st0.secondLife.capsules, '旧 gacha 抽卡不动 capsules（pulls/pity/owned 原样）');
  assert.equal(g1.secondLife.clovers, 2, '旧 gacha 抽卡不动三叶草');
  assert.equal(viewCaps(g1.secondLife).stamps, g1.secondLife.gacha.stamps, '视图 capsules.stamps 随共享邮票镜像更新');
  assert.equal(viewCaps(g1.secondLife).ownedCount, 2);
  assert.equal(g1.secondLife.gacha.pulls, 4, '旧 gacha 抽数正常 +1');
  assert.equal(g1.secondLife.clovers, 2);

  // 扭蛋：不动旧 gacha 的 pulls/pity/guaranteed/cards；只改邮票 + capsules
  const c1 = pullCapsules(st0, { count: 1, now: T0, seed: 'new-capsule-1' });
  assert.equal(c1.ok, true);
  const { stamps: _gs, ...gachaRestNew } = c1.secondLife.gacha;
  const { stamps: _gs2, ...gachaRestOld } = st0.secondLife.gacha;
  assert.deepEqual(gachaRestNew, gachaRestOld, '扭蛋只改 gacha.stamps，不动旧 gacha 其它字段/旧卡');
  assert.equal(c1.secondLife.gacha.stamps, 10 - 1 + c1.pull.gained);
  assert.equal(c1.secondLife.clovers, 2);

  // V6 三叶草采草 +1 进 cloverWallet，不再进邮票罐
  const h = harvestClover(st0);
  assert.equal(h.ok, true);
  assert.equal(h.secondLife.gacha.stamps, 10, '采草不再 +邮票');
  assert.equal(h.secondLife.cloverWallet, 1, '采草 → cloverWallet +1');
  assert.deepEqual(h.secondLife.capsules, st0.secondLife.capsules);
  assert.equal(h.secondLife.clovers, 1);

  // 持久化往返（JSON）：capsules/clovers/gacha 全保留；再次 normalize 不 +10
  const roundRaw = JSON.parse(JSON.stringify(st0.secondLife));
  const round = normalizeSecondLife(roundRaw);
  assert.deepEqual(round.capsules, st0.secondLife.capsules);
  assert.equal(round.clovers, 2);
  assert.equal(round.gacha.stamps, 10, '已有 capsules 的往返不 +10');
  assert.deepEqual(round.gacha.cards, { 'city:chengdu': 2 });

  // 旧 gacha 132 卡池/规则未改
  assert.equal(SL_CARDS.length, 132);
  assert.equal(SL_CARDS.filter((c) => c.rarity === 'SR').length, 38);
  assert.equal(SL_CARDS.filter((c) => c.rarity === 'R').length, 82);
  assert.equal(GACHA_RULES.beginnerSSR, 10);
  assert.equal(GACHA_RULES.rates.SR, 17);

  // 没有付费/购买/每日/限时/排行接口；抽卡只影响邮册与邮票
  const forbidden = [
    'buyStamps', 'purchase', 'recharge', 'pay', 'topUp', 'shop', 'store', 'order',
    'resetDaily', 'dailyReset', 'claimDaily', 'signIn', 'checkIn', 'daily', 'claim',
    'reward', 'grantStamps', 'leaderboard', 'rank', 'stamina', 'limited', 'gift',
  ];
  for (const name of forbidden) {
    assert.equal(typeof Cap[name], 'undefined', 'capsules 模块不应导出付费/每日/领取接口: ' + name);
    assert.equal(typeof SL[name], 'undefined', 'second-life 模块不应导出付费/每日/领取接口: ' + name);
  }
  const r = pullCapsules(mkState(), { count: 1, now: T0, seed: 'no-side' });
  assert.equal(r.ok, true);
  assert.equal(Object.hasOwn(r, 'inventory'), false, '扭蛋不返回库存补丁');
  for (const k of ['attrs', 'travel', 'canteen', 'inventory', 'souvenirs']) {
    assert.equal(Object.hasOwn(r.secondLife, k), false, 'secondLife 不应有副作用字段: ' + k);
  }
});

function hasKeyDeep(obj, key) {
  if (!obj || typeof obj !== 'object') return false;
  if (Object.prototype.hasOwnProperty.call(obj, key)) return true;
  return Object.values(obj).some((v) => hasKeyDeep(v, key));
}
