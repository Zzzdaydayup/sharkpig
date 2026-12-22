/**
 * Travel V5.2 日记归家 集成测试（真实宿主 /diary/compose，无模型 → 模板降级）。
 *
 * 覆盖：
 *   · 低饥饿日 → 生成饥饿篇（entry.hunger:true，正文含饿/晕）；旧 5 篇原样保留；
 *   · 次日（最近 5 篇已有饥饿篇）→ 事实层不提交饥饿类，模板不写饿（fallback dream/self_home），entry.hunger:false；
 *   · 5 篇窗口：饥饿篇在最旧第 6 篇（窗口外）→ 放行；旧条目（无 hunger 字段）关键词也在窗口内 → 拦；
 *   · 旅行归来日 / 收到便当日 / 明信片日 → 不写在家饿着；新模板写旅行/便当；entry.hunger:false；
 *   · diary-llm prompt 带新 facts 与低频/控诉/旅行日口径；validateDiaryDraft 不误杀新 facts。
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHost } from '../../standalone/create-host.mjs';
import { collectFacts, templateIdsForFacts, validateDiaryDraft } from '../../core/diary.js';
import { buildDiarySystemPrompt, buildDiaryUserPrompt } from '../../adapters/dsh/diary-llm.js';

const dataHome = mkdtempSync(join(tmpdir(), 'spg-diary-v52-'));
const host = await createHost({ port: 0, dataHome, runtime: 'off' });
const SAVE = join(dataHome, 'dsh-pet', 'sharkpig-games.json');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const HOUR = 60 * 60 * 1000;

const get = async (p) => {
  const r = await fetch(host.url + p);
  assert.equal(r.status, 200, 'GET ' + p);
  return r.json();
};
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
const reload = async () => {
  const r = await post('/sharkpig-games/reload', {}, { dev: true });
  assert.equal(r.status, 200, 'reload');
  return r.body;
};

/** 相对今天（本地日）偏移 offset 天的日期 'YYYY-MM-DD' 与当天 hh:mm 的本地时间戳。 */
const pad = (n) => String(n).padStart(2, '0');
const dayOffset = (offset) => {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + offset);
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
};
const tsAt = (offset, hh = 12, mm = 0) => {
  const d = new Date();
  d.setHours(hh, mm, 0, 0);
  d.setDate(d.getDate() + offset);
  return d.getTime();
};

async function ensureSave() {
  for (let i = 0; i < 40 && !existsSync(SAVE); i++) await sleep(100);
  if (!existsSync(SAVE)) {
    const r = await post('/sharkpig-games/life/clover');
    assert.equal(r.status, 200);
    await sleep(50);
  }
  assert.equal(existsSync(SAVE), true);
}

/** 重置成「在家、不出门、无旧日记/日记录/旅行/便当」的干净档；可带自定义。 */
async function reset({ days = {}, diary = [], secondLife = {}, canteen = {} } = {}) {
  await ensureSave();
  patchSave((saved) => {
    const sl = saved.secondLife;
    sl.status = 'home';
    sl.trip = null;
    sl.awaySince = 0;
    sl.nextEligibleAt = Date.now() + 24 * HOUR;
    sl.returns = [];
    sl.postcards = [];
    sl.clovers = 3;
    if (sl.capsules) sl.capsules.owned = {};
    Object.assign(sl, secondLife);
    saved.days = days;
    saved.diary = diary;
    saved.canteen = { ...(saved.canteen || {}), satiety: 80, thirst: 80, bento: null, bentoReceipt: null, ...canteen };
  });
  await reload();
}

const compose = async (day) => {
  const r = await post('/sharkpig-games/diary/compose', { day });
  assert.equal(r.status, 200, '/diary/compose 200');
  return r;
};

const hungerRe = /饿|渴|晕|碗空|碗底|前胸贴后背|塞牙缝|啃不动|开饭/;

after(async () => {
  await host.close();
  rmSync(dataHome, { recursive: true, force: true });
});

/* ── 1. 低饥饿日 → 饥饿篇；旧 5 篇原样；次日窗口拦；重载后关键词兜底仍拦 ───── */

test('低饥饿日生成饥饿篇（entry.hunger:true、正文有饿/晕）；旧 5 篇原样；5 篇窗口内的次日不写饿（fallback 非饥饿模板）；重载后关键词兜底仍拦', async () => {
  const target = dayOffset(-10);
  const oldEntries = [
    { day: dayOffset(-15), style: 'log', source: 'template', blocks: [], text: '旧篇一：今天风很大，我在门口站了一会儿。', at: tsAt(-15, 20) },
    { day: dayOffset(-14), style: 'one', source: 'template', blocks: [], text: '旧篇二：今天吃了一碗热汤面。', at: tsAt(-14, 20) },
    { day: dayOffset(-13), style: 'soft', source: 'template', blocks: [], text: '旧篇三：窗台上的光很好看。', at: tsAt(-13, 20) },
    { day: dayOffset(-12), style: 'grumpy', source: 'template', blocks: [], text: '旧篇四：今天地板有点凉。', at: tsAt(-12, 20) },
    { day: dayOffset(-11), style: 'sleepy', source: 'template', blocks: [], text: '旧篇五：我打了个哈欠。', at: tsAt(-11, 20) },
  ];
  await reset({
    days: { [target]: { pig: { satietyMin: 15, satietyMax: 60, thirstMin: 12, faintTimes: 1 }, feeds: 0 } },
    diary: oldEntries,
    secondLife: { clovers: 2 },
  });
  // 读回宿主规范化后的旧 5 篇（sanitizeDiary 会补 blocks:[] 等）——之后应一字不改
  const oldBefore = JSON.parse(JSON.stringify(readSave().diary));
  assert.equal(oldBefore.length, 5);
  const res = await compose(target);
  assert.equal(res.body.ok, true, '低饥饿日应写出一篇');
  const entry = res.body.entry;
  // 对外 entry = 原五个字段 + 生成端自己标的 mood（去重/饿标记/hunger 不改变旧视图契约）
  assert.deepEqual(Object.keys(entry).sort(), ['at', 'day', 'mood', 'source', 'style', 'text'].sort(), 'entry 对外字段：五字段 + mood');
  assert.equal(entry.mood, 'snack', '低饥饿 self_faint/self_hungry → 生成端标 mood=snack（馋了）');
  assert.equal(entry.source, 'template', '无模型 → 模板降级');
  assert.equal(entry.day, target);
  assert.equal(hungerRe.test(entry.text), true, '饥饿篇正文应出现饿/晕: ' + entry.text);
  assert.equal(entry.style, 'self', '低饥饿事实 → self（self_faint 30 / self_hungry 20 最高）');

  await sleep(100);
  const saved = readSave();
  const newEntry = saved.diary.find((e) => e.day === target);
  assert.ok(newEntry, '新篇已落盘');
  assert.equal(newEntry.hunger, true, '新饥饿篇在 state.diary 里带 hunger:true');
  assert.equal(newEntry.text, entry.text);
  assert.deepEqual(saved.diary.filter((e) => e.day !== target), oldBefore, '旧 5 篇原样（内容/顺序/字段不变）');
  assert.equal(saved.diary.length, 6);

  // /state 投影：旧 5 篇文本原样；新篇也在；entry 仍只有 5 个字段
  const s = await get('/sharkpig-games/state');
  const viewOld = s.diary.entries.filter((e) => e.day !== target);
  assert.deepEqual(viewOld.map((e) => e.text), oldBefore.map((e) => e.text), '/state 旧 5 篇文本原样');
  const viewNew = s.diary.entries.find((e) => e.day === target);
  assert.equal(viewNew.text, entry.text);
  assert.deepEqual(Object.keys(viewNew).sort(), ['at', 'day', 'mood', 'source', 'style', 'text'].sort(), '/state 日记视图 = 五字段 + 生成端 mood');
  assert.equal(viewNew.mood, 'snack', '/state 里也带着生成端标好的心情');

  // 重载：sanitizeDiary 保留布尔 hunger（V5.2）；旧条目无该字段仍走关键词识别。
  await reload();
  assert.equal(readSave().diary.find((e) => e.day === target).hunger, true, '重载后新饥饿篇仍保留 hunger:true');
  const next = dayOffset(-9);
  patchSave((sv) => {
    sv.days[next] = { pig: { satietyMin: 15, satietyMax: 60, thirstMin: 12, faintTimes: 1 }, feeds: 0 };
    sv.secondLife.status = 'home';
    sv.secondLife.nextEligibleAt = Date.now() + 24 * HOUR;
    sv.secondLife.clovers = 2;
  });
  await reload();
  const res2 = await compose(next);
  assert.equal(res2.body.ok, true, '次日（窗口内）仍可写非饥饿日记');
  const e2 = res2.body.entry;
  assert.equal(e2.style === 'none' ? true : !hungerRe.test(e2.text), true, '窗口内次日不应出现饥饿词: ' + e2.text);
  await sleep(100);
  const saved2 = readSave();
  const new2 = saved2.diary.find((e) => e.day === next);
  assert.ok(new2);
  assert.equal(new2.hunger, false, '窗口内次日新篇显式 hunger:false');
  assert.equal(hungerRe.test(new2.text), false, '窗口内次日正文不含饥饿词: ' + new2.text);
  assert.deepEqual(saved2.diary.filter((e) => e.day !== next && e.day !== target), oldBefore, '旧 5 篇仍原样');
  assert.equal(saved2.diary.find((e) => e.day === target).text, entry.text, '饥饿篇正文不变');
});

/* ── 2. 5 篇窗口：第 6 篇（窗口外）放行；旧条目无 hunger 字段用关键词识别 ────── */

test('5 篇窗口：饥饿篇在最旧第 6 篇（窗口外）→ 低事实放行并生成新饥饿篇；旧条目无 hunger 字段但关键词在窗口内 → 拦', async () => {
  // 2.1 窗口外放行：-15 饥饿旧篇（无 hunger 字段，关键词识别），-14..-10 五篇非饥饿；目标 -9
  const target = dayOffset(-9);
  const oldHunger = { day: dayOffset(-15), style: 'log', source: 'template', text: '最旧的一篇：我今天饿得前胸贴后背。', at: tsAt(-15, 20) };
  const five = [-14, -13, -12, -11, -10].map((off) => ({
    day: dayOffset(off), style: 'log', source: 'template', text: '普通的一天，我数了数窗格。', at: tsAt(off, 20),
  }));
  await reset({
    days: { [target]: { pig: { satietyMin: 15, satietyMax: 60, thirstMin: 12, faintTimes: 1 }, feeds: 0 } },
    diary: [oldHunger, ...five],
    secondLife: { clovers: 2 },
  });
  let res = await compose(target);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.entry.source, 'template');
  assert.equal(hungerRe.test(res.body.entry.text), true, '第 6 篇（窗口外）不拦 → 低事实放行，写出饥饿篇: ' + res.body.entry.text);
  await sleep(100);
  let saved = readSave();
  const newEntry = saved.diary.find((e) => e.day === target);
  assert.equal(newEntry.hunger, true, '新饥饿篇带 hunger:true');
  assert.equal(newEntry.style, 'self');
  assert.equal(saved.diary.length, 7);
  assert.equal(saved.diary.find((e) => e.day === oldHunger.day).hunger, undefined, '旧条目不被补写 hunger 字段');

  // 2.2 旧条目关键词在窗口内 → 拦：把 -10 改成带「碗底」的旧条目（无 hunger 字段），目标 -9
  const target2 = dayOffset(-9);
  const five2 = [...five.slice(0, 4), { day: dayOffset(-10), style: 'log', source: 'template', text: '今天碗底又照出我的脸了。', at: tsAt(-10, 20) }];
  await reset({
    days: { [target2]: { pig: { satietyMin: 15, satietyMax: 60, thirstMin: 12, faintTimes: 1 }, feeds: 0 } },
    diary: [oldHunger, ...five2],
    secondLife: { clovers: 2 },
  });
  res = await compose(target2);
  assert.equal(res.body.ok, true);
  assert.equal(hungerRe.test(res.body.entry.text), false, '旧条目关键词在最近 5 篇内 → 当天不写饿: ' + res.body.entry.text);
  await sleep(100);
  saved = readSave();
  const new2 = saved.diary.find((e) => e.day === target2);
  assert.equal(new2.hunger, false, '被拦日的新篇 hunger:false');
  assert.equal(new2.style, 'self', 'fallback self，但只能是 self_home（无饥饿事实）');
  assert.equal(new2.text.includes('饿'), false, '不写饿');
  assert.equal(new2.text.includes('没出门'), true, '在家模板 self_home 可写: ' + new2.text);
  // 旧条目仍原样（无 hunger 字段）
  assert.equal(saved.diary.find((e) => e.day === dayOffset(-10)).hunger, undefined);
});

/* ── 3. 旅行日 / 便当日：不写在家饿着，写旅行/便当新模板 ───────────────────── */

test('旅行日与便当日：return 日 → log_travel（霍巴特/车票）；明信片日 → one_postcard；收到便当日 → one_bento/grumpy_bento；都不写在家饿着（hunger:false）', async () => {
  // 3.1 归来日（同时有 pig 低事实 + feeds 1：旅行日闸优先 → 无饥饿事实）
  const returnDay = dayOffset(-9);
  await reset({
    days: { [returnDay]: { pig: { satietyMin: 15, satietyMax: 60, thirstMin: 12, faintTimes: 2 }, feeds: 1 } },
    secondLife: {
      clovers: 2,
      returns: [{
        at: tsAt(-9, 10), cityId: 'hobart', cityName: '霍巴特', stage: 1, title: '霍巴特 · 第 1 次',
        keepsake: { id: 'ticket', name: '车票' }, friend: { id: 'pigeon', name: '鸽子' }, guest: null, seen: true,
      }],
      postcards: [],
    },
  });
  let res = await compose(returnDay);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.entry.style, 'log', '归来日 fallback log_travel');
  assert.match(res.body.entry.text, /霍巴特/);
  // 真实存档经 normalizeReturn 后 keepsake 名字取 SL_OBJECTS（ticket = 票根）；facts.travelKeepsake 就是「票根」
  assert.match(res.body.entry.text, /票根/);
  assert.equal(hungerRe.test(res.body.entry.text), false, '旅行归来日不写在家饿着: ' + res.body.entry.text);
  await sleep(100);
  let saved = readSave();
  let e = saved.diary.find((x) => x.day === returnDay);
  assert.equal(e.hunger, false, '旅行日新篇 hunger:false');

  // 3.2 明信片日（pig 低事实 + 无 feeds → 不写饿；one_postcard）
  const postcardDay = dayOffset(-8);
  await reset({
    days: { [postcardDay]: { pig: { satietyMin: 15, satietyMax: 60, thirstMin: 12, faintTimes: 2 }, feeds: 0 } },
    secondLife: {
      clovers: 2,
      returns: [],
      postcards: [{ at: tsAt(-8, 9), cityId: 'hobart', cityName: '霍巴特', image: '/sharkpig-games/travel/photo/hobart.jpg' }],
    },
  });
  res = await compose(postcardDay);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.entry.style, 'one', '明信片日 fallback one_postcard');
  assert.match(res.body.entry.text, /霍巴特/);
  assert.equal(hungerRe.test(res.body.entry.text), false, '明信片日不写饿');
  await sleep(100);
  saved = readSave();
  e = saved.diary.find((x) => x.day === postcardDay);
  assert.equal(e.hunger, false);

  // 3.3 收到便当回执日（pig 低事实 + 无 feeds → 不写饿；one_bento；grumpy 风格可选 grumpy_bento）
  const receiptDay = dayOffset(-7);
  const receipt = {
    tripId: 't-receipt', keys: ['snack.corn', 'drink.tea', 'snack.corn'], foodNames: ['水果玉米', '东方树叶', '水果玉米'],
    sentAt: tsAt(-8, 10), returnedAt: tsAt(-7, 15), gains: { food: 62, drink: 44 },
    applied: { food: 50, drink: 44, floorFood: 30, floorDrink: 40 }, cityId: 'chengdu', cityName: '成都', state: 'returned',
  };
  await reset({
    days: { [receiptDay]: { pig: { satietyMin: 15, satietyMax: 60, thirstMin: 12, faintTimes: 2 }, feeds: 0 } },
    secondLife: { clovers: 2, returns: [], postcards: [] },
    canteen: { bentoReceipt: receipt },
  });
  res = await compose(receiptDay);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.entry.style, 'one', '收到便当日 fallback one_bento');
  assert.match(res.body.entry.text, /水果玉米/);
  assert.match(res.body.entry.text, /东方树叶/);
  assert.equal(hungerRe.test(res.body.entry.text), false, '收到便当日不写在家饿着: ' + res.body.entry.text);
  await sleep(100);
  saved = readSave();
  e = saved.diary.find((x) => x.day === receiptDay);
  assert.equal(e.hunger, false);
  // 同日事实：模板名单里同时有 grumpy_bento（主编可挑）
  const recFacts = collectFacts({
    days: { [receiptDay]: { pig: { satietyMin: 15, satietyMax: 60, thirstMin: 12, faintTimes: 2 }, feeds: 0 } },
    secondLife: { status: 'home', clovers: 2 },
    canteen: { bentoReceipt: receipt },
    diary: [],
  }, receiptDay);
  assert.equal(recFacts.travelDay, true);
  assert.equal(recFacts.bentoReturned, true);
  assert.equal(templateIdsForFacts(recFacts).grumpy.includes('grumpy_bento'), true);
  assert.equal(templateIdsForFacts(recFacts).self.includes('self_hungry'), false, '便当日不下发饥饿模板');
});

/* ── 4. prompt / validate：新 facts 与低频/控诉/旅行日口径 ─────────────────── */

test('diary-llm prompt：列出 homeLife/travel/bento 新 facts；含低频、事实触发、吐槽不控诉、旅行日不写饿口径；validateDiaryDraft 不误杀新 facts', () => {
  const day = dayOffset(-3);
  const facts = collectFacts({
    days: { [day]: { pig: { satietyMin: 80, satietyMax: 90, thirstMin: 70, faintTimes: 0 }, opens: 1 } },
    secondLife: {
      status: 'home', clovers: 2,
      capsules: { owned: { cloud: 1, moon_cat: 1 } },
      returns: [{ at: tsAt(-3, 10), cityId: 'hobart', cityName: '霍巴特', title: '霍巴特 · 第 1 次', keepsake: { name: '车票' }, friend: { name: '鸽子' } }],
      postcards: [{ at: tsAt(-3, 9), cityId: 'hobart', cityName: '霍巴特' }],
    },
    canteen: { bentoReceipt: { tripId: 't', keys: ['snack.corn', 'drink.tea'], sentAt: tsAt(-4, 10), returnedAt: tsAt(-3, 15), foodNames: ['水果玉米', '东方树叶'], cityId: 'chengdu', cityName: '成都', state: 'returned' } },
    diary: [],
  }, day);
  assert.equal(facts.homeLife.homeAtHome, false);
  assert.equal(facts.homeLife.homeCharms, '糖霜云、月光猫');
  assert.equal(facts.homeLife.homeClovers, 2);
  assert.equal(facts.travel.travelCity, '霍巴特');
  assert.equal(facts.bento.bentoReturned, true);
  assert.equal(facts.bento.bentoFood, '水果玉米、东方树叶');

  const sys = buildDiarySystemPrompt();
  for (const kw of ['homeLife', 'homeAtHome', 'homeCharms', 'homeClovers', 'travelDay', 'travelCity', 'travelKeepsake', 'travelPostcard', 'bentoFood', 'bentoReturned', '低频', '事实触发', '控诉', '你不管我', '好可怜', '旅行日']) {
    assert.ok(sys.includes(kw), '系统提示应包含新口径/新 facts: ' + kw);
  }
  assert.equal(/关于「我」[^\n]*可以自由——/.test(sys), true, '保留旧主语规则');
  assert.match(sys, /饿\/渴\/晕只在事实里真的出现 satietyMin\/thirstMin\/faintTimes 时才写/, '饿/渴/晕必须有事实才写');

  const user = buildDiaryUserPrompt({
    facts,
    recentStyles: [],
    recentOpeners: [],
    templateIds: templateIdsForFacts(facts),
  });
  for (const kw of ['homeClovers', 'homeCharms', 'homeLife', 'homeAtHome', 'travelCity', 'travelTitle', 'travelKeepsake', 'travelFriend', 'travelPostcard', 'travelDay', 'bentoFood', 'bentoReturned', '低频', '最近 5 篇', '不控诉', '你不管我', '旅行日']) {
    assert.ok(user.includes(kw), '用户提示应包含新 facts/口径: ' + kw);
  }
  assert.ok(user.includes('"travelCity": "霍巴特"'), 'prompt JSON 带旅行城市事实');
  assert.ok(user.includes('"bentoFood": "水果玉米、东方树叶"'), 'prompt JSON 带便当食物事实');

  // validateDiaryDraft 不误杀新 facts（homeClovers=2 的「2」允许；新地名/车票不拦；无饥饿事实时也无需报错）
  const mk = (text, style = 'self') => ({ write: true, style, blocks: [{ t: 'ai', text }] });
  assert.deepEqual(validateDiaryDraft(mk('我数了数，家里一共 2 只小生灵。'), facts, []), { ok: true }, 'homeClovers=2 → 数字 2 来自新 facts，允许');
  assert.equal(validateDiaryDraft(mk('我数了数，家里一共 3 只小生灵。'), facts, []).reason, 'number-not-in-facts:3', '不在新 facts 里的数字仍拦');
  assert.deepEqual(validateDiaryDraft(mk('我从霍巴特回来了，兜里还揣着一张车票。', 'soft'), facts, []), { ok: true }, '新旅行事实不误杀');
  assert.equal(validateDiaryDraft(mk('你不管我了。'), facts, []).reason, 'banned-word:你不管我', '控诉词仍拦（V5.2 口径）');
  assert.equal(validateDiaryDraft(mk('我好可怜啊。'), facts, []).reason, 'banned-word:好可怜');
  assert.deepEqual(validateDiaryDraft(mk('我趴在窗边看了一会儿云。'), facts, []), { ok: true }, '通顺的普通句子可过');
});

test('diary-llm 写多少：平常日也写 2~3 句（约 60~110 字），只有 one 风格允许一句', () => {
  const system = buildDiarySystemPrompt();
  assert.match(system, /平平常常也写 2~3 句/);
  assert.match(system, /约 60~110 字/);
  assert.match(system, /只有 style=one/);
  assert.ok(!system.includes('平平常常 1~2 句'), '旧的「平常日 1~2 句」口径已移除');
  assert.ok(!system.includes('几乎没来 0~1 句'), '旧的一来就空页口径已移除');
});
