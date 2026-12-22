/**
 * V7 「邮局上新 / 本周小报」内容层测试（core/second-life-charm-lore.js + second-life-view.js 只读投影）。
 *
 * 守着四件事：
 *   - 64 只都有 1–2 句有画面的中文小传（SSR 50–90 / SR 28–60 / R 短句），16 只 SSR 另有邮差便笺；
 *     按 id 稳定映射，不重复 quip，不写敏感内容；
 *   - weeklyCharmIssue(now) 纯函数：按 7 天桶轮换 3 位本周新到 + 本期 UP，与 featuredCharmId 对齐；
 *     不读时钟/随机/IO，坏 now 安全落到第 0 桶；
 *   - 视图 capsules.catalog[].lore/note 与 capsules.weekly 只读投影正确，改视图不污染状态；
 *   - 不改抽卡规则/概率/余额（由既有 second-life-capsules 测试守住；这里只核对视图没动规则）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  CHARM_LORE, CHARM_LORE_IDS, WEEKLY_SIGN, charmLoreOf, weekBucketOf, weeklyCharmIssue,
} from '../../core/second-life-charm-lore.js';
import {
  SL_CHARMS, SSR_CHARM_IDS, SR_CHARM_IDS, R_CHARM_IDS, featuredCharmId, CAPSULE_RULES,
} from '../../core/second-life-capsules.js';
import { emptySecondLife } from '../../core/second-life.js';
import { secondLifeView } from '../../core/second-life-view.js';

const LORE_SRC = readFileSync(new URL('../../core/second-life-charm-lore.js', import.meta.url), 'utf8');
const WEEK = CAPSULE_RULES.featuredPeriodMs;
const T0 = Date.UTC(2026, 11, 22, 0, 0, 0);

// 与客户端一致：这些词不该出现在扭蛋/邮局文案里（不写付费、任务、倒计时等）。
const BANNED = ['出发', '目的地', '选城', '排路线', '路线', '失败', '倒计时', '归期', '领取', '属性', '点数',
  '100城', '100/100', '100 / 100', '进度', '奖励', '等级', '签到', '排行', '每日任务', '剩余', '充值', '购买', '付费', '限时', '体力', '广告',
  '这一轮收好啦', '木托盘里的 10 颗胶囊', '已开 0 / 10', '已开 10 / 10', '已开 0/10', '已开 10/10'];
// 内容层不碰政治 / 宗教 / 真实名人 / 敏感题。
const SENSITIVE = ['政治', '宗教', '战争', '总统', '教堂', '寺庙', '皇帝', '疫情', '疫苗'];

const hasBanned = (s) => BANNED.some((w) => s.includes(w));

test('64 只小传：按 id 稳定映射、字数分层（SSR 50–90 / SR 28–60 / R 短句）、16 SSR 便笺、不重复 quip、不碰禁用词', () => {
  assert.equal(SL_CHARMS.length, 64);
  assert.deepEqual(CHARM_LORE_IDS, SL_CHARMS.map((c) => c.id), 'lore 顺序 = 64 只 catalog 顺序（SSR 16 → SR 24 → R 24）');
  assert.deepEqual(Object.keys(CHARM_LORE).sort(), SL_CHARMS.map((c) => c.id).sort(), 'lore 集合 = 64 只');
  assert.equal(CHARM_LORE_IDS.length, 64);
  assert.equal(SSR_CHARM_IDS.length, 16);
  assert.equal(SR_CHARM_IDS.length, 24);
  assert.equal(R_CHARM_IDS.length, 24);

  const stories = new Set();
  const notes = new Set();
  for (const c of SL_CHARMS) {
    const row = CHARM_LORE[c.id];
    assert.ok(row, '缺 ' + c.id + ' 的小传');
    assert.equal(row.id, c.id);
    assert.equal(typeof row.story, 'string');
    const n = Array.from(row.story).length;
    if (c.rarity === 'SSR') assert.ok(n >= 50 && n <= 90, c.id + ' SSR 小传应在 50–90 字，实际 ' + n);
    else if (c.rarity === 'SR') assert.ok(n >= 28 && n <= 60, c.id + ' SR 小传应在 28–60 字，实际 ' + n);
    else assert.ok(n >= 14 && n <= 40, c.id + ' R 短句应在 14–40 字，实际 ' + n);
    assert.ok(!/[\r\n]/.test(row.story), c.id + ' 小传需单段，不换行');
    assert.ok(!/undefined|null|\[object/.test(row.story + row.note), c.id + ' 不应有坏值占位');
    assert.ok(!hasBanned(row.story) && !hasBanned(row.note), c.id + ' 小传/便笺不应出现禁用词');
    assert.ok(!SENSITIVE.some((w) => row.story.includes(w) || row.note.includes(w)), c.id + ' 不写敏感/现实题');
    assert.doesNotMatch(row.story + row.note, /eta/i, c.id + ' 文案不含 ETA');
    assert.notEqual(row.story, c.quip, c.id + ' 小传不是 quip 的复读');
    stories.add(row.story);
    if (c.rarity === 'SSR') {
      assert.equal(typeof row.note, 'string');
      const nn = Array.from(row.note).length;
      assert.ok(nn >= 12 && nn <= 40, c.id + ' 邮差便笺应在 12–40 字，实际 ' + nn);
      assert.ok(!hasBanned(row.note) && !SENSITIVE.some((w) => row.note.includes(w)));
      notes.add(row.note);
    } else {
      assert.equal(row.note, '', c.id + ' 非 SSR 不硬塞邮差便笺');
    }
  }
  assert.equal(stories.size, 64, '64 条小传应各不相同');
  assert.equal(notes.size, 16, '16 条 SSR 邮差便笺应各不相同');

  // 稳定按 id 取 + 坏 id 安全默认（不抛错、不认原型链）
  assert.deepEqual(charmLoreOf('cloud'), { id: 'cloud', story: CHARM_LORE.cloud.story, note: CHARM_LORE.cloud.note });
  assert.equal(charmLoreOf('cloud ').id, 'cloud');
  for (const bad of ['nope', '__proto__', 'constructor', '', null, undefined, 42, {}]) {
    assert.deepEqual(charmLoreOf(bad), { id: '', story: '', note: '' }, '坏 id 安全默认：' + String(bad));
  }
  assert.ok(Object.isFrozen(CHARM_LORE) && Object.isFrozen(CHARM_LORE.cloud), '内容只读冻结');
  assert.equal(WEEKLY_SIGN, '慢递邮局 · 夜班邮差');
});

test('内容模块是纯数据/纯函数：不读时钟、不用随机、不碰 IO/网络/浏览器全局', () => {
  assert.ok(LORE_SRC.includes("from './second-life-capsules.js'"), '只依赖既有的 64 只目录常量');
  for (const re of [/Math\.random/, /Date\.now/, /new\s+Date\b/, /fetch\s*\(/, /XMLHttpRequest/, /node:fs/, /node:http/,
    /process\./, /localStorage/, /\bwindow\b/, /setTimeout/, /setInterval/, /require\s*\(/]) {
    assert.doesNotMatch(LORE_SRC, re, '内容模块不应出现：' + re);
  }
  assert.ok(!/https?:\/\//.test(LORE_SRC), '不引外部网络资源');
});

test('本周小报 weeklyCharmIssue(now)：纯函数；3 位新到 = 非当期 SSR + SR + R（互不重复）；与 featuredCharmId 对齐；按周轮换', () => {
  const a = weeklyCharmIssue(T0);
  const b = weeklyCharmIssue(T0);
  assert.deepEqual(a, b, '同一个 now 永远同一份小报');
  assert.notEqual(a, b, '每次返回全新对象');
  assert.notEqual(a.arrivals[0], b.arrivals[0], '内部卡片也不共享引用');
  assert.deepEqual(Object.keys(a).sort(), ['arrivals', 'deck', 'featured', 'headline', 'issueNo', 'ps', 'sign']);
  assert.deepEqual(Object.keys(a.featured).sort(), ['id', 'image', 'lore', 'name', 'note', 'quip', 'rarity']);
  assert.equal(a.sign, WEEKLY_SIGN);
  assert.ok(Number.isInteger(a.issueNo) && a.issueNo >= 1 && a.issueNo <= 99);
  assert.ok(a.headline.length >= 8 && a.deck.length >= 20 && a.ps.length >= 8, '刊头/导语/尾花都在');
  assert.ok(!hasBanned(a.headline + a.deck + a.ps + a.sign), '小报文案不出现禁用词');

  // 本期 UP = 当期 SSR，小传/便笺/卡面与 64 只内容一致
  assert.equal(a.featured.id, featuredCharmId(T0), '周报 UP 必须与抽卡 featuredCharmId 同源');
  assert.equal(a.featured.rarity, 'SSR');
  assert.ok(a.featured.lore.length > 0 && a.featured.note.length > 0);
  assert.equal(a.featured.lore, charmLoreOf(a.featured.id).story);
  assert.equal(a.featured.note, charmLoreOf(a.featured.id).note);
  assert.equal(a.featured.image, '/sharkpig-games/life/art/charm-' + a.featured.id + '.png');

  // 本周新到：3 位，各不同，也不与 UP 重复；稀有度 = SSR(非 UP) / SR / R
  assert.equal(a.arrivals.length, 3);
  assert.deepEqual(a.arrivals.map((x) => x.rarity), ['SSR', 'SR', 'R']);
  const ids = [a.featured.id, ...a.arrivals.map((x) => x.id)];
  assert.equal(new Set(ids).size, 4, '本期 UP + 3 位新到 应互不重复');
  assert.ok(SR_CHARM_IDS.includes(a.arrivals[1].id));
  assert.ok(R_CHARM_IDS.includes(a.arrivals[2].id));
  for (const it of a.arrivals) {
    assert.equal(it.lore, charmLoreOf(it.id).story, it.id + ' 新到小传按 id 对上');
    assert.ok(it.quip && it.name && it.image);
    assert.ok(!hasBanned(it.lore + it.quip + it.name));
  }

  // 跨周轮换：连续 16 周，UP 覆盖全部 16 只 SSR；新到 SSR 也覆盖 16 只；SR/R 轮换不止一只；刊头/尾花会换
  const base = weekBucketOf(T0) * WEEK;
  const issues = [];
  for (let i = 0; i < 16; i += 1) issues.push(weeklyCharmIssue(base + i * WEEK + 1234));
  assert.deepEqual(new Set(issues.map((x) => x.featured.id)), new Set(SSR_CHARM_IDS), '16 周覆盖全部 SSR');
  assert.equal(new Set(issues.map((x) => x.arrivals[0].id)).size, 16, '新到 SSR 也随周轮完 16 只');
  assert.ok(new Set(issues.map((x) => x.arrivals[1].id)).size >= 8, '新到 SR 随周轮换');
  assert.ok(new Set(issues.map((x) => x.arrivals[2].id)).size >= 8, '新到 R 随周轮换');
  assert.ok(new Set(issues.map((x) => x.headline)).size >= 4, '刊头随周轮换');
  assert.ok(new Set(issues.map((x) => x.ps)).size >= 4, '尾花随周轮换');
  assert.equal(new Set(issues.map((x) => x.issueNo)).size, 16, '16 周内期号连续不同');
  issues.forEach((x, i) => {
    assert.equal(x.featured.id, featuredCharmId(base + i * WEEK + 1234), '第 ' + i + ' 周 UP 对齐');
    assert.notEqual(x.arrivals[0].id, x.featured.id, '新到 SSR 永远不是当期 UP');
    assert.ok(!hasBanned(x.headline + x.deck + x.ps));
  });

  // 坏 now → 安全落到第 0 桶（cloud / 第 1 期），不抛错
  assert.equal(weekBucketOf(NaN), 0);
  assert.equal(weekBucketOf(-1), 0);
  assert.equal(weekBucketOf(null), 0);
  assert.equal(weekBucketOf(undefined), 0);
  assert.deepEqual(weeklyCharmIssue(NaN), weeklyCharmIssue(0));
  assert.deepEqual(weeklyCharmIssue('not-a-time'), weeklyCharmIssue(0));
  assert.equal(weeklyCharmIssue(0).featured.id, 'cloud');
  assert.equal(weekBucketOf(T0 + WEEK), weekBucketOf(T0) + 1, '7 天一个桶');

  // 不改冻结内容
  assert.equal(CHARM_LORE.cloud.story, charmLoreOf('cloud').story);
});

test('视图只读投影：catalog[].lore/note 与 capsules.weekly 到位；跨周 UP 换、catalog 不换；改视图不污染下一次投影', () => {
  const raw = { secondLife: emptySecondLife(), inventory: {} };
  const now = T0 + 12345;
  const before = JSON.parse(JSON.stringify(raw));
  const v = secondLifeView(raw, now);
  assert.deepEqual(raw, before, '视图不改入参（weekly 也是新对象）');
  assert.equal(v.capsules.catalog.length, 64);
  for (const c of v.capsules.catalog) {
    const row = charmLoreOf(c.id);
    assert.equal(c.lore, row.story, c.id + ' catalog.lore');
    assert.equal(c.note, row.note, c.id + ' catalog.note');
  }
  assert.ok(v.capsules.featured.lore && v.capsules.featured.lore === charmLoreOf(v.capsules.featuredId).story);
  assert.equal(v.capsules.featured.note, charmLoreOf(v.capsules.featuredId).note);
  assert.deepEqual(v.capsules.weekly, weeklyCharmIssue(now), 'capsules.weekly 与纯函数一致');
  assert.equal(v.capsules.weekly.featured.id, v.capsules.featuredId, 'weekly.featured = 本期 UP');
  assert.equal(v.capsules.weekly.featured.lore, v.capsules.featured.lore);
  assert.equal(v.capsules.weekly.featured.name, v.capsules.featured.name);
  assert.equal(v.capsules.weekly.arrivals.length, 3);
  assert.notEqual(v.capsules.weekly.featured, v.capsules.featured, 'weekly.featured 是独立副本，不是 catalog 同引用');
  // 不碰规则/余额：与既有契约一致
  assert.deepEqual(v.capsules.rules, {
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
  }, '抽卡规则/概率/成本不变（只是多了只读 weekly 内容）');
  assert.equal(v.capsules.stamps, v.gacha.stamps);

  // 跨周：UP 换一只、weekly 也跟着换；catalog 的 id 列表与各自 lore 不随期变
  const w2 = now + WEEK;
  const v2 = secondLifeView(raw, w2);
  assert.equal(v2.capsules.featuredId, featuredCharmId(w2));
  assert.notEqual(v2.capsules.weekly.featured.id, v.capsules.weekly.featured.id, '跨周小报 UP 换人');
  assert.deepEqual(v2.capsules.weekly, weeklyCharmIssue(w2));
  assert.deepEqual(v2.capsules.catalog.map((c) => c.id), v.capsules.catalog.map((c) => c.id));
  assert.deepEqual(v2.capsules.catalog.map((c) => c.lore), v.capsules.catalog.map((c) => c.lore), '小传是静态内容，不随周变');
  assert.equal(v2.capsules.featured.lore, charmLoreOf(v2.capsules.featuredId).story);

  // 改视图结果不污染状态 / 下一次投影
  v.capsules.catalog[0].lore = 'HACK';
  v.capsules.catalog[0].note = 'HACK';
  v.capsules.featured.lore = 'HACK';
  v.capsules.weekly.headline = 'HACK';
  v.capsules.weekly.featured.lore = 'HACK';
  v.capsules.weekly.arrivals[0].lore = 'HACK';
  assert.deepEqual(raw, before, '改视图不得回写 state');
  const v3 = secondLifeView(raw, now);
  assert.equal(v3.capsules.catalog[0].lore, charmLoreOf(v3.capsules.catalog[0].id).story);
  assert.equal(v3.capsules.catalog[0].note, charmLoreOf(v3.capsules.catalog[0].id).note);
  assert.equal(v3.capsules.featured.lore, charmLoreOf(v3.capsules.featuredId).story);
  assert.equal(v3.capsules.weekly.headline, weeklyCharmIssue(now).headline);
  assert.equal(v3.capsules.weekly.featured.lore, charmLoreOf(v3.capsules.featuredId).story);

  // 坏档 / 坏 now 也不崩，weekly 仍在
  for (const bad of [null, undefined, 42, 'x', [], { secondLife: 'bad' }]) {
    const vv = secondLifeView(bad, NaN);
    assert.equal(vv.capsules.catalog.length, 64);
    assert.ok(vv.capsules.catalog.every((c) => c.lore && c.note === charmLoreOf(c.id).note));
    assert.equal(vv.capsules.weekly.featured.id, 'cloud');
    assert.equal(vv.capsules.weekly.arrivals.length, 3);
  }
});
