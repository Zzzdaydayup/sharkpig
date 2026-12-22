import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  STYLES,
  STYLE_RATIO,
  TEMPLATES,
  TEMPLATE_IDS_BY_STYLE,
  templateIdsForFacts,
  collectFacts,
  composeTemplateDay,
  composeDraftDay,
  renderBlocks,
  validateDiaryDraft,
  chooseFallbackStyle,
  isDiaryDay,
  neighborStyles,
  entryHasHunger,
  recentHungerBlocked,
  HUNGER_WINDOW,
  DIARY_MOOD_IDS,
  TEMPLATE_MOODS,
  STYLE_MOOD_DEFAULT,
} from '../../core/diary.js';

/**
 * 固定本地时刻：和 dayKey() 的「本地日」口径一致，测试不依赖真实时钟。
 * 用本地构造器造时间戳，换台机器跑结论一样。
 */
const at = (y, m, d, hh = 12, mm = 0, ss = 0) => new Date(y, m - 1, d, hh, mm, ss).getTime();
const DAY = '2026-12-02';

/** 可复现的随机源（与宿主里的 mulberry32 同款）；同 seed 必然同序列。 */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 一个「每个字段都非空」的事实对象，用来验证模板池的每个 slot 都能被填满。
 * 模板自检遍历的是 TEMPLATES，不是这份夹具——
 * 夹具只负责证明「Facts 里有这个字段，且能渲染成非空文本」。
 */
function fullFacts(overrides = {}) {
  return {
    day: DAY,
    rounds: 3,
    focusSec: 4500,
    focusMin: 75,
    abandons: 1,
    feeds: 2,
    feedKinds: ['snack.corn'],
    feedNames: ['水果玉米'],
    feedText: '水果玉米',
    pokes: 5,
    panels: 2,
    opens: 3,
    awayGaps: [15],
    awayMin: 15,
    awayMax: 15,
    awayCount: 1,
    night: true,
    questsDone: 2,
    questsClaimed: 1,
    talks: 1,
    talkChars: 120,
    talkTopic: '鱼嘴把岷江分成两股',
    streakDays: 4,
    absentDays: 2,
    firstAt: at(2026, 12, 2, 9, 5),
    lastAt: at(2026, 12, 2, 23, 40),
    firstClock: '09:05',
    lastClock: '23:40',
    // 它自己的事实（DIARY-DESIGN §4.0）：有猪的一天才会有
    satietyMin: 38,
    satietyMax: 92,
    thirstMin: 20,
    faintTimes: 1,
    hasAnyEvent: true,
    // Travel V5.2：在家 / 旅行 / 便当新事实（模板 slot 自检需要每个 slot 都有非空值）
    homeAtHome: true,
    homeCharms: '糖霜云、月光猫',
    homeClovers: 2,
    travelDay: true,
    travelCity: '霍巴特',
    travelTitle: '霍巴特 · 第 1 次',
    travelKeepsake: '车票',
    travelFriend: '鸽子',
    travelPostcard: '霍巴特',
    bentoFood: '水果玉米、东方树叶',
    bentoReturned: true,
    ...overrides,
  };
}

/** 只要句子里的「事实信号」，给 fixtures 用（pig 字段默认缺失，模拟旧档 / 没有它自己的记录） */
function factsOf(overrides = {}) {
  return fullFacts({
    rounds: 0, focusSec: 0, focusMin: 0, abandons: 0, feeds: 0,
    feedKinds: [], feedNames: [], feedText: '', pokes: 0, panels: 0, opens: 0,
    awayGaps: [], awayMin: 0, awayMax: 0, awayCount: 0, night: false,
    questsDone: 0, questsClaimed: 0, talks: 0, talkChars: 0, talkTopic: '',
    streakDays: 0, absentDays: 0,
    satietyMin: undefined, satietyMax: undefined, thirstMin: undefined, faintTimes: undefined,
    // V5.2 新事实默认不出现（普通夹具保持 V5.2 之前的"只有旧事实"形状，避免改变旧模板期望）
    homeAtHome: undefined, homeCharms: undefined, homeClovers: undefined,
    homeLife: undefined, travelDay: undefined, travelCity: undefined, travelTitle: undefined,
    travelKeepsake: undefined, travelFriend: undefined, travelPostcard: undefined,
    travel: undefined, bentoFood: undefined, bentoReturned: undefined, bento: undefined,
    firstAt: at(2026, 12, 2, 9, 5), lastAt: at(2026, 12, 2, 9, 6),
    firstClock: '09:05', lastClock: '09:06',
    ...overrides,
  });
}

// ---------------------------------------------------------------- 契约常量

test('STYLES：九种风格，顺序固定，none 在最后', () => {
  assert.deepEqual(STYLES, ['log', 'lyric', 'one', 'soft', 'self', 'grumpy', 'sleepy', 'dream', 'none']);
});

// ---------------------------------------------------------------- 模板池自检

test('模板池：每种风格 3~7 条（V5.2 新增家/旅行/便当 6 条）、每条 1~4 句、不写死数字、不出现推断词，且都有「我」', () => {
  const groups = new Map();
  for (const id of Object.keys(TEMPLATES)) {
    const style = String(id).split('_')[0];
    assert.ok(STYLES.includes(style), '模板 id 必须带风格前缀：' + id);
    if (!groups.has(style)) groups.set(style, []);
    groups.get(style).push(id);
  }

  const RECORD_UNITS = ['次', '个', '轮', '口', '下', '分钟'];
  for (const style of STYLES) {
    if (style === 'none') {
      assert.equal(groups.has(style), false, 'none 是空页，不该有模板');
      continue;
    }
    const ids = groups.get(style) || [];
    assert.ok(ids.length >= 3 && ids.length <= 7, style + ' 模板数应为 3~7，实际 ' + ids.length);
    for (const id of ids) {
      const tpl = TEMPLATES[id];
      assert.equal(typeof tpl.text, 'string', id + ' 缺 text');
      // 纯主体性模板可以没有插槽（"今日没什么事"本来就不需要事实）；有插槽就必须是数组。
      assert.ok(Array.isArray(tpl.slots), id + ' 缺 slots');
      // 数字一律走 slot，不许写死
      assert.equal(/\d/.test(tpl.text), false, id + ' 文本里写死了数字：' + tpl.text);
      // 不许推断（心情/加班/焦虑）与说教（加油/建议/应该/下次）
      for (const word of ['心情', '加班', '焦虑', '加油', '建议', '应该', '下次']) {
        assert.equal(tpl.text.includes(word), false, id + ' 出现禁用词「' + word + '」');
      }
      // §2.5：每条模板都要有"我"的视角；没有"我"的句子不许只报数据。
      assert.ok(tpl.text.includes('我'), id + ' 没有「我」的视角：' + tpl.text);
      const sentences = tpl.text.split(/[。！？!?\n]/).map((s) => s.trim()).filter(Boolean);
      assert.ok(sentences.length >= 1 && sentences.length <= 4, id + ' 应为 1~4 句，实际 ' + sentences.length);
      for (const s of sentences) {
        if (s.includes('我')) continue;
        assert.equal(/\d/.test(s), false, id + ' 有裸数据句：' + s);
        assert.equal(RECORD_UNITS.some((u) => s.includes(u)), false, id + ' 有裸数据句：' + s);
      }
      for (let i = 0; i + 1 < sentences.length; i += 1) {
        assert.equal(
          sentences[i].startsWith('你') && sentences[i + 1].startsWith('你'),
          false,
          id + ' 连续两句都以「你」开头：' + tpl.text,
        );
      }
    }
  }
});

test('模板池：每个模板的 slot 都能被 Facts 填满，渲染结果无占位符 / undefined / NaN', () => {
  const facts = fullFacts();
  for (const [id, tpl] of Object.entries(TEMPLATES)) {
    for (const name of tpl.slots) {
      assert.ok(Object.prototype.hasOwnProperty.call(facts, name), id + ' 的 slot 不在 Facts 里：' + name);
      const v = facts[name];
      assert.ok(v !== undefined && v !== null && v !== '', id + ' 的 slot 值为空：' + name);
    }
    const slots = {};
    for (const name of tpl.slots) slots[name] = facts[name];
    const text = renderBlocks([{ t: 'tpl', id, slots }], facts);
    assert.ok(text.length > 0, id + ' 渲染为空');
    assert.equal(text.includes('{'), false, id + ' 留下未替换的占位符：' + text);
    assert.equal(/undefined|NaN/.test(text), false, id + ' 渲染出脏值：' + text);
  }
});

// ---------------------------------------------------------------- 两个纯函数规则

test('幂等：同 facts + 同 style + 同 seed 两次 → 文本、blocks、style 完全一致', () => {
  const facts = factsOf({ rounds: 3, focusSec: 4500, focusMin: 75 });
  const a = composeTemplateDay(facts, { style: 'log', rand: mulberry32(7) });
  const b = composeTemplateDay(facts, { style: 'log', rand: mulberry32(7) });
  assert.deepEqual(a, b);
  assert.equal(a.at, 0, 'compose 是纯函数，不读时钟');
  assert.equal(a.source, 'template');
  assert.equal(a.style, 'log');
});

test('空日：hasAnyEvent=false → 空页，不出现 0 / undefined / NaN', () => {
  const facts = collectFacts({}, DAY);
  assert.equal(facts.hasAnyEvent, false);
  assert.equal(facts.rounds, 0);
  assert.equal(facts.awayMin, 0);
  assert.equal(Number.isNaN(facts.focusMin), false);

  for (const style of ['log', 'lyric', 'one', 'soft', 'grumpy', 'sleepy', 'none']) {
    const entry = composeTemplateDay(facts, { style, rand: mulberry32(1) });
    assert.equal(entry.style, 'none', style + '：空日必须空页');
    assert.deepEqual(entry.blocks, []);
    assert.equal(entry.text, '');
  }
  // 就算有人直接拿空事实硬套模板，也不能渲染出脏值
  const text = renderBlocks([{ t: 'tpl', id: 'log_rounds', slots: {} }], facts);
  assert.equal(/undefined|NaN/.test(text), false, '空日渲染出脏值：' + text);
});

test('空日 + self：没有用户事实也能写出（纯主体性）', () => {
  const facts = collectFacts({}, DAY);
  assert.equal(facts.hasAnyEvent, false, '前置：这天什么用户事实都没有');
  const entry = composeTemplateDay(facts, { style: 'self', rand: mulberry32(1) });
  assert.equal(entry.style, 'self');
  assert.equal(entry.blocks.length, 1);
  assert.ok(entry.text.length > 0, 'self 在空日应该能写出一条');
  assert.ok(entry.text.includes('我'), 'self 的主语必须是"我"：' + entry.text);
  assert.equal(entry.text.includes('你'), false, 'self 不该依赖/提及用户：' + entry.text);
});

test('空日 + dream：同样能写，且不依赖用户事实', () => {
  const facts = collectFacts({}, DAY);
  const entry = composeTemplateDay(facts, { style: 'dream', rand: mulberry32(1) });
  assert.equal(entry.style, 'dream');
  assert.equal(entry.blocks.length, 1);
  assert.ok(entry.text.length > 0, 'dream 在空日应该能写出一条');
  assert.ok(entry.text.includes('我'), 'dream 的主语必须是"我"：' + entry.text);
  assert.ok(entry.text.includes('梦'), 'dream 应该真的是梦：' + entry.text);
});

test('空页：style=none 或非法风格 → blocks=[]、text=\'\'，不报错', () => {
  const facts = factsOf({ rounds: 3 });
  for (const style of ['none', 'not-a-style', undefined]) {
    const entry = composeTemplateDay(facts, { style, rand: mulberry32(3) });
    assert.equal(entry.style, 'none');
    assert.deepEqual(entry.blocks, []);
    assert.equal(entry.text, '');
  }
});

test('数字与事实一致：写 3 轮就渲染 3，不是 5；分钟数也一样', () => {
  const three = composeTemplateDay(factsOf({ rounds: 3, focusSec: 4500, focusMin: 75 }), {
    style: 'log', rand: mulberry32(11),
  });
  assert.match(three.text, /3 轮/);
  assert.match(three.text, /75 分钟/);
  assert.equal(three.text.includes('5 轮'), false);

  const five = composeTemplateDay(factsOf({ rounds: 5, focusSec: 3000, focusMin: 50 }), {
    style: 'log', rand: mulberry32(11),
  });
  assert.match(five.text, /5 轮/);
  assert.match(five.text, /50 分钟/);
});

// ---------------------------------------------------------------- 事实组合夹具

test('夹具：有专注日 → 文本包含轮数、分钟与首末钟点', () => {
  const facts = factsOf({ rounds: 3, focusSec: 4500, focusMin: 75 });
  const entry = composeTemplateDay(facts, { style: 'log', rand: mulberry32(5) });
  assert.match(entry.text, /3 轮/);
  assert.match(entry.text, /09:05/);
  assert.match(entry.text, /09:06/);
});

test('夹具：1 轮放弃 → 文本包含「放弃」和数字 1', () => {
  const facts = factsOf({ abandons: 1 });
  const entry = composeTemplateDay(facts, { style: 'log', rand: mulberry32(5) });
  assert.match(entry.text, /放弃/);
  assert.match(entry.text, /1 轮/);
});

test('夹具：熬夜日 → 文本包含「熬」和最后时刻', () => {
  const facts = factsOf({ night: true, lastAt: at(2026, 12, 3, 3, 20), lastClock: '03:20' });
  const entry = composeTemplateDay(facts, { style: 'log', rand: mulberry32(5) });
  assert.match(entry.text, /熬/);
  assert.match(entry.text, /03:20/);
});

test('夹具：吃到东西 → 文本包含喂食口数；零专注但有打开 → 文本包含打开次数', () => {
  const fed = composeTemplateDay(factsOf({ feeds: 2 }), { style: 'log', rand: mulberry32(2) });
  assert.match(fed.text, /我吃了 2 口/);

  const opened = composeTemplateDay(factsOf({ opens: 2 }), { style: 'log', rand: mulberry32(2) });
  assert.match(opened.text, /我数着你来了 2 次/);
  assert.match(opened.text, /我趴着没动/);
});

test('夹具：讲了一道题 → 文本包含题数与字数', () => {
  const facts = factsOf({ talks: 1, talkChars: 120, talkTopic: '鱼嘴把岷江分成两股' });
  const entry = composeTemplateDay(facts, { style: 'soft', rand: mulberry32(9) });
  assert.match(entry.text, /1 道题/);
  assert.match(entry.text, /120 个字/);
});

test('夹具：连续第 N 天 / 断了几天回来', () => {
  const streak = composeTemplateDay(factsOf({ streakDays: 4 }), { style: 'lyric', rand: mulberry32(4) });
  assert.match(streak.text, /我攒了 4 天的连续/);

  const back = composeTemplateDay(factsOf({ absentDays: 3 }), { style: 'lyric', rand: mulberry32(4) });
  assert.match(back.text, /你走了 3 天/);
});

// ---------------------------------------------------------------- collectFacts

test('collectFacts：日记录 + 事件流 + talks + 委托历史全部落到事实里', () => {
  const t1 = at(2026, 12, 2, 9, 5);
  const t2 = at(2026, 12, 2, 23, 40);
  const state = {
    days: {
      [DAY]: {
        firstAt: t1,
        lastAt: t2,
        rounds: 2,
        focusSec: 3000,
        abandons: 1,
        feeds: 1,
        opens: 3,
        panels: 2,
        pokes: 1,
        night: true,
        awayGaps: [12, 29936842],
      },
    },
    events: [
      { t: at(2026, 12, 2, 10, 0), k: 'feed', v: { key: 'snack.corn' } },
      { t: at(2026, 12, 2, 11, 0), k: 'quest.claim', v: { id: 'q_feed' } },
      { t: at(2026, 12, 2, 12, 0), k: 'panel.open', v: null },
      { t: at(2026, 12, 1, 9, 0), k: 'app.open', v: null },   // 别的日子：不能算进来
    ],
    quests: {
      day: DAY,
      list: [],
      history: [{ day: DAY, done: 2, total: 3 }],
    },
    talks: [{ day: DAY, topic: '鱼嘴把岷江分成两股', text: '…', gist: '…', chars: 120, at: t2, reviewed: false }],
  };

  const f = collectFacts(state, DAY);
  assert.equal(f.day, DAY);
  assert.equal(f.rounds, 2);
  assert.equal(f.focusSec, 3000);
  assert.equal(f.focusMin, 50);
  assert.equal(f.abandons, 1);
  assert.equal(f.feeds, 1);
  assert.deepEqual(f.feedKinds, ['snack.corn']);
  assert.deepEqual(f.feedNames, ['水果玉米']);
  assert.equal(f.feedText, '水果玉米');
  assert.equal(f.pokes, 1);
  assert.equal(f.panels, 2);
  assert.equal(f.opens, 3);
  // 脏值（毫秒时间戳）过滤：只留真正的 12 分钟
  assert.deepEqual(f.awayGaps, [12]);
  assert.equal(f.awayMin, 12);
  assert.equal(f.awayCount, 1);
  assert.equal(f.night, true);
  assert.equal(f.questsDone, 2);
  assert.equal(f.questsClaimed, 1);
  assert.equal(f.talks, 1);
  assert.equal(f.talkChars, 120);
  assert.equal(f.talkTopic, '鱼嘴把岷江分成两股');
  assert.equal(f.firstClock, '09:05');
  assert.equal(f.lastClock, '23:40');
  assert.equal(f.hasAnyEvent, true);
});

test('collectFacts：今天还没落盘时从事件流现算，且不会因事件被裁剪把日记录清零', () => {
  const day = '2026-12-02';
  const fromEvents = collectFacts({
    events: [
      { t: at(2026, 12, 2, 9, 0), k: 'focus.complete', v: { sec: 1500 } },
      { t: at(2026, 12, 2, 9, 30), k: 'pet.click', v: null },
    ],
  }, day);
  assert.equal(fromEvents.rounds, 1);
  assert.equal(fromEvents.focusSec, 1500);
  assert.equal(fromEvents.pokes, 1);
  assert.equal(fromEvents.hasAnyEvent, true);

  // 事件流里没有这一天了（环形裁剪），但日记录还在：计数不能变成 0
  const pruned = collectFacts({
    days: { [day]: { rounds: 4, focusSec: 6000, opens: 2, firstAt: at(2026, 12, 2, 8, 0), lastAt: at(2026, 12, 2, 9, 0) } },
    events: [],
  }, day);
  assert.equal(pruned.rounds, 4);
  assert.equal(pruned.focusSec, 6000);
  assert.equal(pruned.opens, 2);
});

test('collectFacts：streakDays / absentDays 由日记录推出来（断了 3 天回来）', () => {
  const days = {
    '2026-11-28': { opens: 1, firstAt: at(2026, 11, 28, 9, 0) },
    '2026-12-01': { opens: 1, firstAt: at(2026, 12, 1, 9, 0) },
    '2026-12-02': { opens: 2, firstAt: at(2026, 12, 2, 9, 0) },
    '2026-12-05': { opens: 1, firstAt: at(2026, 12, 5, 9, 0) },
  };
  const back = collectFacts({ days }, '2026-12-05');
  assert.equal(back.streakDays, 1, '12-05 前一天是空的，连续天数是 1');
  assert.equal(back.absentDays, 2, '12-03、12-04 两天没来（12-02 来过）');

  const run = collectFacts({ days }, '2026-12-02');
  assert.equal(run.streakDays, 2, '12-01、12-02 连续两天');
  assert.equal(run.absentDays, 0, '前一天来过，不算断');
});

test('collectFacts：null / 脏输入不抛异常，也不产生 NaN', () => {
  const f = collectFacts(null, DAY);
  assert.equal(f.hasAnyEvent, false);
  assert.equal(f.rounds, 0);
  assert.equal(f.firstAt, 0);
  assert.equal(f.firstClock, '');
  for (const [k, v] of Object.entries(f)) {
    if (typeof v === 'number') assert.equal(Number.isFinite(v), true, k + ' 出现 NaN/Infinity');
  }

  const dirty = collectFacts({
    days: { [DAY]: { rounds: 'x', focusSec: NaN, awayGaps: [NaN, -1, 0, '12', 29936842] } },
    events: [{ t: 'oops', k: 'feed', v: { key: 'snack.corn' } }],
    talks: [{ day: DAY, chars: 'x' }],
    quests: { history: 'nope' },
  }, DAY);
  assert.equal(dirty.rounds, 0);
  assert.equal(dirty.focusSec, 0);
  assert.deepEqual(dirty.awayGaps, [12]);
  assert.equal(dirty.talks, 1);
  assert.equal(dirty.talkChars, 0);
});

test('collectFacts：days[day].pig 落到事实里；缺失就是 undefined，绝不补 0', () => {
  const withPig = collectFacts({
    days: { [DAY]: { opens: 1, pig: { satietyMin: 38, satietyMax: 92, thirstMin: 20, faintTimes: 1 } } },
  }, DAY);
  assert.equal(withPig.satietyMin, 38);
  assert.equal(withPig.satietyMax, 92);
  assert.equal(withPig.thirstMin, 20);
  assert.equal(withPig.faintTimes, 1);

  // 旧档：没有 pig 字段 → 四个字段都不存在（不是 0）
  const old = collectFacts({ days: { [DAY]: { opens: 1 } } }, DAY);
  assert.equal(old.satietyMin, undefined, '缺失的饱食最小值不许写成 0');
  assert.equal(old.satietyMax, undefined);
  assert.equal(old.thirstMin, undefined);
  assert.equal(old.faintTimes, undefined);
  assert.equal(old.hasAnyEvent, true, '其它用户事实仍然在');

  // 只有 pig（当天没来）也算"有值得写的信号"：self / dream 正为这种日子准备
  const pigOnly = collectFacts({
    days: { [DAY]: { pig: { satietyMin: 30, satietyMax: 80, thirstMin: 18, faintTimes: 0 } } },
  }, DAY);
  assert.equal(pigOnly.hasAnyEvent, true);
  assert.equal(pigOnly.rounds, 0);
  assert.equal(pigOnly.opens, 0);
});

test('collectFacts：pig 只有一半（只记了 min）也不崩，按已有的一半补另一半', () => {
  const f = collectFacts({ days: { [DAY]: { pig: { satietyMin: 38 } } } }, DAY);
  assert.equal(f.satietyMin, 38);
  assert.equal(f.satietyMax, 38, '只有一个值时 min/max 都取它，而不是 undefined');
  assert.equal(f.thirstMin, undefined, '没记的水分仍然缺失');
});

// ---------------------------------------------------------------- renderBlocks

test('renderBlocks：ai 段照抄、tpl 段查表填 slot、未知模板跳过、缺 slot 回落到 facts', () => {
  const facts = factsOf({ feeds: 2 });
  const blocks = [
    { t: 'ai', text: '上午十点来了。' },
    { t: 'tpl', id: 'log_feed', slots: { feeds: 2 } },
    { t: 'tpl', id: 'log_feed', slots: {} },       // 缺 slot：用 facts 的 feeds
    { t: 'tpl', id: 'no_such_template', slots: {} },
    { t: 'unknown', text: '忽略' },
    null,
  ];
  // 一个 block 一段（DIARY-DESIGN §5）：段间是空行，不是零间隔拼接。
  assert.equal(
    renderBlocks(blocks, facts),
    '上午十点来了。\n\n我吃了 2 口，评价是：还行，就是还没尝出味儿。\n\n我吃了 2 口，评价是：还行，就是还没尝出味儿。',
  );
});

test('renderBlocks：两个 ai block → 中间有空行，且两段顺序与 blocks 一致', () => {
  const text = renderBlocks([
    { t: 'ai', text: '第一段。' },
    { t: 'ai', text: '第二段。' },
  ], factsOf());
  assert.equal(text, '第一段。\n\n第二段。');
  assert.deepEqual(text.split('\n\n'), ['第一段。', '第二段。']);
});

test('renderBlocks：单个 block 不出现多余的段首/段尾空行', () => {
  const one = renderBlocks([{ t: 'ai', text: '就这一段。' }], factsOf());
  assert.equal(one, '就这一段。');
  assert.equal(one.startsWith('\n'), false, '单段不该以换行开头');
  assert.equal(one.endsWith('\n'), false, '单段不该以换行结尾');
  assert.equal(/\n{2,}/.test(one), false, '单段不该出现空行');
});

test('composeTemplateDay：blocks 里的 slot 值来自 Facts，且只带模板声明的 slot', () => {
  const facts = factsOf({ rounds: 3, focusSec: 4500, focusMin: 75 });
  const entry = composeTemplateDay(facts, { style: 'log', rand: mulberry32(1) });
  assert.equal(entry.blocks.length, 1);
  const block = entry.blocks[0];
  assert.equal(block.t, 'tpl');
  assert.ok(TEMPLATES[block.id], 'block.id 必须在模板池里');
  assert.deepEqual(Object.keys(block.slots).sort(), [...TEMPLATES[block.id].slots].sort());
  assert.equal(block.slots.rounds, 3);
  assert.equal(entry.text, renderBlocks(entry.blocks, facts));
});

// ---------------------------------------------------------------- 配比与日期

test('STYLE_RATIO：九种风格各一份、合计 100，lyric/dream 各 8%', () => {
  assert.deepEqual(Object.keys(STYLE_RATIO).sort(), [...STYLES].sort());
  assert.deepEqual({ ...STYLE_RATIO }, {
    log: 20, one: 16, soft: 12, self: 12, grumpy: 8, sleepy: 8, lyric: 8, dream: 8, none: 8,
  });
  assert.equal(
    Object.values(STYLE_RATIO).reduce((a, b) => a + b, 0),
    100,
    '配比是百分比，合计必须正好 100（DIARY-DESIGN §2）',
  );
  assert.equal(STYLE_RATIO.lyric, 8, 'lyric 是最容易腻的一档，必须压到 8%（DIARY-DESIGN §2）');
  assert.equal(STYLE_RATIO.self, 12);
  assert.equal(STYLE_RATIO.dream, 8);
});

test('isDiaryDay：格式 + 真实日期都判（2026-02-30 不能过）', () => {
  assert.equal(isDiaryDay('2026-12-01'), true);
  assert.equal(isDiaryDay('2026-02-28'), true);
  assert.equal(isDiaryDay('2026-02-29'), false, '2026 不是闰年');
  assert.equal(isDiaryDay('2026-13-01'), false);
  assert.equal(isDiaryDay('2026-1-1'), false);
  assert.equal(isDiaryDay(''), false);
  assert.equal(isDiaryDay(null), false);
  assert.equal(isDiaryDay(20261201), false);
});

test('TEMPLATE_IDS_BY_STYLE：每个 id 都在 TEMPLATES 里，且和模板前缀一致', () => {
  for (const style of STYLES) {
    const ids = TEMPLATE_IDS_BY_STYLE[style];
    assert.ok(Array.isArray(ids), style + ' 缺名单');
    for (const id of ids) {
      assert.ok(TEMPLATES[id], style + ' 名单里有不存在的模板：' + id);
      assert.equal(id.split('_')[0], style, id + ' 的前缀和风格不一致');
    }
  }
  assert.deepEqual(TEMPLATE_IDS_BY_STYLE.none, [], 'none 是空页，没有模板');
});

test('templateIdsForFacts：只把当天 when(facts) 配得上的 id 发给主编', () => {
  // 3 轮 75 分钟、2 次打开、0 条委托：log 只剩 log_rounds；sleepy 不该有 sleepy_quest
  const facts = factsOf({ rounds: 3, focusSec: 4500, focusMin: 75, opens: 2 });
  const ids = templateIdsForFacts(facts);
  assert.deepEqual(ids.log, ['log_rounds'], 'log 只该给配得上的那条');
  assert.equal(ids.sleepy.includes('sleepy_quest'), false, '0 条委托却把 sleepy_quest 发给主编');
  assert.equal(ids.sleepy.includes('sleepy_rounds'), true, '有 3 轮，sleepy_rounds 应该可给');
  assert.deepEqual(ids.none, [], 'none 永远是空页');
  // 每条给出去的 id 都必须能真正渲染（when 为真），否则就是"名单在骗模型"
  for (const style of STYLES) {
    for (const id of ids[style]) {
      const tpl = TEMPLATES[id];
      assert.equal(typeof tpl.when === 'function' ? !!tpl.when(facts) : true, true, id + ' 的 when 其实不成立');
    }
  }
  // 空日：报表类风格全部为空；self/dream 仍然给"纯主体性"模板（不依赖任何用户事实）
  const emptyFacts = collectFacts({}, DAY);
  const empty = templateIdsForFacts(emptyFacts);
  for (const style of ['log', 'lyric', 'one', 'soft', 'grumpy', 'sleepy', 'none']) {
    assert.deepEqual(empty[style], [], style + ' 空日不该有可用模板');
  }
  assert.deepEqual(empty.self, ['self_bowl', 'self_wait', 'self_light'], '空日 self 只该给不依赖 pig 的三条');
  assert.deepEqual(empty.dream, ['dream_sky', 'dream_bowl', 'dream_fish', 'dream_door'], '空日 dream 只该给纯梦模板');
  // 有 pig 的"饿过 / 晕过"模板只在真发生时才出现（缺失时绝不硬套）
  const pigFacts = collectFacts({ days: { [DAY]: { pig: { satietyMin: 20, faintTimes: 1 } } } }, DAY);
  const pigIds = templateIdsForFacts(pigFacts);
  assert.equal(pigIds.self.includes('self_hungry'), true);
  assert.equal(pigIds.self.includes('self_faint'), true);
});

// ---------------------------------------------------------------- 主编闸门（九条，含三条主语闸门）

test('neighborStyles：只取 D±2 内已存在的风格，去重、排除当天自己、按日期升序', () => {
  // 线上现场：只有 12-01 sleepy，写 11-30（D+1）时必须看到它 —— 这正是"从后往前补写"
  assert.deepEqual(neighborStyles([{ day: '2026-12-01', style: 'sleepy' }], '2026-11-30'), ['sleepy']);
  // D-1 也算
  assert.deepEqual(neighborStyles([{ day: '2026-11-30', style: 'lyric' }], '2026-12-01'), ['lyric']);
  // D±2 都算（边界）；12-03 相对 12-01 是 +2
  assert.deepEqual(neighborStyles([{ day: '2026-12-03', style: 'one' }], '2026-12-01'), ['one']);
  assert.deepEqual(neighborStyles([{ day: '2026-11-29', style: 'soft' }], '2026-12-01'), ['soft']);
  // D±3 不算
  assert.deepEqual(neighborStyles([{ day: '2026-12-04', style: 'one' }], '2026-12-01'), []);
  assert.deepEqual(neighborStyles([{ day: '2026-11-28', style: 'soft' }], '2026-12-01'), []);
  // 当天自己排除（幂等日不该把自己算成邻居）
  assert.deepEqual(neighborStyles([{ day: '2026-12-01', style: 'sleepy' }], '2026-12-01'), []);
  // 去重：前后两天同一个风格只报一次
  assert.deepEqual(neighborStyles([
    { day: '2026-11-30', style: 'sleepy' },
    { day: '2026-12-02', style: 'sleepy' },
  ], '2026-12-01'), ['sleepy']);
  // 升序（先早后晚），最多 4 个不同风格
  assert.deepEqual(neighborStyles([
    { day: '2026-12-03', style: 'grumpy' },
    { day: '2026-12-02', style: 'soft' },
    { day: '2026-11-29', style: 'log' },
    { day: '2026-11-30', style: 'one' },
  ], '2026-12-01'), ['log', 'one', 'soft', 'grumpy']);
  // 脏输入不抛：非法 day / 非法 style / 非数组 / null 条目
  assert.deepEqual(neighborStyles([{ day: '2026-02-30', style: 'log' }, { day: '2026-12-01', style: 'bogus' }, null], '2026-12-01'), []);
  assert.deepEqual(neighborStyles('nope', '2026-12-01'), []);
  assert.deepEqual(neighborStyles([{ day: '2026-12-01', style: 'log' }], 'bad-day'), []);
});

test('闸门正例：合法风格 + 模板在册 + 无数字 + 不推断 + 长度达标 → 通过', () => {
  const facts = factsOf({ rounds: 3, focusSec: 4500, focusMin: 75 });
  const draft = {
    write: true,
    style: 'log',
    blocks: [
      { t: 'ai', text: '上午你来过，坐了一会儿。' },
      { t: 'tpl', id: 'log_rounds' },
      { t: 'ai', text: '走的时候没说话。' },
    ],
  };
  assert.deepEqual(validateDiaryDraft(draft, facts, []), { ok: true });
});

test('闸门 1：write=false 直接通过（style 写错也不拦：空页是合法结局）', () => {
  const draft = { write: false, style: 'not-a-style', blocks: [{ t: 'ai', text: '12345' }] };
  assert.deepEqual(validateDiaryDraft(draft, factsOf(), ['log']), { ok: true });
});

test('闸门 2：style 不在 STYLES → bad-style；与给出的要避开风格相同 → style-repeat', () => {
  const facts = factsOf({ rounds: 3 });
  const draft = (style) => ({ write: true, style, blocks: [{ t: 'ai', text: '我见你来过。' }] });
  assert.equal(validateDiaryDraft(draft('diary'), facts, []).reason, 'bad-style:diary');
  assert.equal(validateDiaryDraft(draft(''), facts, []).reason, 'bad-style:(empty)');
  assert.equal(validateDiaryDraft(draft('lyric'), facts, ['lyric', 'soft']).reason, 'style-repeat:lyric');
  // 参数是「要避开的风格数组」，数组里每一条都算（调用方给的是 day±2 的邻居，最多 4 条）：
  // 不在这里截前两条，否则"从后往前补写"时又看不到更远的那一天。
  assert.equal(
    validateDiaryDraft(draft('lyric'), facts, ['log', 'soft', 'grumpy', 'lyric']).reason,
    'style-repeat:lyric',
  );
  assert.deepEqual(validateDiaryDraft(draft('one'), facts, ['log', 'soft', 'grumpy', 'lyric']), { ok: true });
});

test('闸门 3：tpl.id 不在模板池 → unknown-template:<id>', () => {
  const facts = factsOf({ rounds: 3 });
  const v = validateDiaryDraft(
    { write: true, style: 'log', blocks: [{ t: 'ai', text: '你来过。' }, { t: 'tpl', id: 'feed' }] },
    facts, [],
  );
  assert.deepEqual(v, { ok: false, reason: 'unknown-template:feed' });
});

test('闸门 4：ai 段里的数字必须在 facts 里找到同值（阿拉伯数字）', () => {
  const facts = factsOf({ rounds: 3, focusSec: 4500, focusMin: 75 });
  const draft = (text) => ({ write: true, style: 'one', blocks: [{ t: 'ai', text }] });
  assert.equal(validateDiaryDraft(draft('跑了 5 轮。'), facts, []).reason, 'number-not-in-facts:5');
  // 同值放行：3 与 75 都在事实里（并且有"我"，过主语闸门）
  assert.deepEqual(validateDiaryDraft(draft('我陪你跑了 3 轮，75 分钟。'), facts, []), { ok: true });
});

test('数字闸门：facts 里有 3 轮，AI 写「四轮」→ 拦（汉字数字也抓）', () => {
  const facts = factsOf({ rounds: 3, focusSec: 4500, focusMin: 75 });
  const draft = { write: true, style: 'one', blocks: [{ t: 'ai', text: '今天四轮。' }] };
  assert.deepEqual(validateDiaryDraft(draft, facts, []), { ok: false, reason: 'number-not-in-facts:4' });
  // 同一个字换成事实里有的 3 就放行
  assert.deepEqual(
    validateDiaryDraft({ write: true, style: 'one', blocks: [{ t: 'ai', text: '我陪你跑了三轮。' }] }, facts, []),
    { ok: true },
  );
});

test('闸门 4 的边界：不带计数单位的汉字数字不算数字（「一共」「一点」不误伤）', () => {
  const facts = factsOf({ rounds: 3 });
  const draft = (text) => ({ write: true, style: 'one', blocks: [{ t: 'ai', text }] });
  assert.deepEqual(validateDiaryDraft(draft('我就剩这些，一点没剩。'), facts, []), { ok: true });
});

test('闸门 5：说教词 → banned-word；推断词 → inferred（只查 ai 段）', () => {
  const facts = factsOf({ rounds: 3 });
  const draft = (text) => ({ write: true, style: 'soft', blocks: [{ t: 'ai', text }] });
  for (const word of ['加油', '建议', '应该', '下次', '心疼', '理解你']) {
    const v = validateDiaryDraft(draft('你说' + word + '我了。'), facts, []);
    assert.deepEqual(v, { ok: false, reason: 'banned-word:' + word }, '禁词没拦住：' + word);
  }
  for (const word of ['心情', '加班', '焦虑', '压力']) {
    const v = validateDiaryDraft(draft('今天你' + word + '了。'), facts, []);
    assert.deepEqual(v, { ok: false, reason: 'inferred:' + word }, '推断词没拦住：' + word);
  }
});

test('闸门 6：总长 ≤120、ai 段 ≤3、总段 ≤4', () => {
  const facts = factsOf({ rounds: 3, focusSec: 4500, focusMin: 75 });
  const ai = (text) => ({ t: 'ai', text });
  const tpl = { t: 'tpl', id: 'log_rounds' };

  assert.equal(
    validateDiaryDraft({ write: true, style: 'one', blocks: [ai('我' + '好'.repeat(120))] }, facts, []).reason,
    'too-long:121',
  );
  // 上限本身（渲染后 59 + '\n\n' + 59 = 120）应该放行；拆成两段也顺带避开闸门 10。
  assert.deepEqual(
    validateDiaryDraft({ write: true, style: 'one', blocks: [ai('我' + '好'.repeat(58)), ai('好'.repeat(59))] }, facts, []),
    { ok: true },
    '120 字是上限本身，应该放行',
  );
  assert.equal(
    validateDiaryDraft({ write: true, style: 'one', blocks: [ai('a。'), ai('b。'), ai('c。'), ai('d。')] }, facts, []).reason,
    'too-many-ai:4',
  );
  assert.equal(
    validateDiaryDraft({ write: true, style: 'log', blocks: [tpl, tpl, tpl, tpl, tpl] }, facts, []).reason,
    'too-many-blocks:5',
  );
  // 上限内：3 个 ai + 1 个 tpl 正好 4 段
  assert.deepEqual(
    validateDiaryDraft({ write: true, style: 'log', blocks: [ai('a。'), tpl, ai('b。'), ai('c。')] }, facts, []),
    { ok: true },
  );
});

test('闸门：空稿与自相矛盾的空页分开判（empty-draft / none-with-text）', () => {
  const facts = factsOf({ rounds: 3 });
  assert.equal(
    validateDiaryDraft({ write: true, style: 'log', blocks: [] }, facts, []).reason,
    'empty-draft',
  );
  assert.equal(
    validateDiaryDraft({ write: true, style: 'none', blocks: [{ t: 'ai', text: '还是写点。' }] }, facts, []).reason,
    'none-with-text',
  );
  assert.deepEqual(validateDiaryDraft({ write: true, style: 'none', blocks: [] }, facts, []), { ok: true });
  assert.equal(validateDiaryDraft(null, facts, []).reason, 'bad-draft');
});

test('闸门 7（no-self）：全篇一次「我」都没有 → 打回', () => {
  const facts = factsOf({ opens: 8 });
  const draft = { write: true, style: 'one', blocks: [{ t: 'ai', text: '来了，坐了一会儿。' }] };
  assert.deepEqual(validateDiaryDraft(draft, facts, []), { ok: false, reason: 'no-self' });
  // 换成"我"的视角就过
  assert.deepEqual(
    validateDiaryDraft({ write: true, style: 'one', blocks: [{ t: 'ai', text: '我坐着，等你来。' }] }, facts, []),
    { ok: true },
  );
});

test('闸门 8（you-twice）：连续两句都以「你」开头 → 打回', () => {
  const facts = factsOf({ rounds: 3, opens: 8 });
  const draft = { write: true, style: 'soft', blocks: [{ t: 'ai', text: '你来过。你又走了。我还在。' }] };
  assert.deepEqual(validateDiaryDraft(draft, facts, []), { ok: false, reason: 'you-twice' });
  // 中间隔一句"我"，就不算连续
  assert.deepEqual(
    validateDiaryDraft({ write: true, style: 'soft', blocks: [{ t: 'ai', text: '你来过。我在门口。你又走了。' }] }, facts, []),
    { ok: true },
  );
});

test('闸门 9（bare-record）：没有「我」的数字/计数句 → 打回', () => {
  const facts = factsOf({ opens: 8 });
  const draft = { write: true, style: 'one', blocks: [{ t: 'ai', text: '我坐了一会儿。你来了 8 次。' }] };
  assert.deepEqual(validateDiaryDraft(draft, facts, []), { ok: false, reason: 'bare-record' });
  // 同一件事包进感知：过
  assert.deepEqual(
    validateDiaryDraft({ write: true, style: 'one', blocks: [{ t: 'ai', text: '我数着你来了 8 次。' }] }, facts, []),
    { ok: true },
  );
});

test('闸门 10（one-block）：50 字单段 → 拦；30 字单段（one 风格）→ 放行', () => {
  const facts = factsOf();
  const long = '我' + '坐'.repeat(49);          // 50 字，挤成一段
  assert.equal(long.length, 50);
  assert.deepEqual(
    validateDiaryDraft({ write: true, style: 'one', blocks: [{ t: 'ai', text: long }] }, facts, []),
    { ok: false, reason: 'one-block' },
  );
  const short = '我' + '坐'.repeat(29);         // 30 字，one 风格允许只有一段
  assert.equal(short.length, 30);
  assert.deepEqual(
    validateDiaryDraft({ write: true, style: 'one', blocks: [{ t: 'ai', text: short }] }, facts, []),
    { ok: true },
  );
  // 同样的 50 字拆成两段就放行：拦的是「挤成一段」，不是长度。
  assert.deepEqual(
    validateDiaryDraft({
      write: true,
      style: 'log',
      blocks: [{ t: 'ai', text: '我' + '坐'.repeat(24) }, { t: 'ai', text: '我' + '坐'.repeat(24) }],
    }, facts, []),
    { ok: true },
  );
});

test('闸门 7/8/9 的组合：模板段 + ai 段拼起来一起判', () => {
  const facts = factsOf({ rounds: 3, focusSec: 4500, focusMin: 75 });
  // 模板本身有"我"，所以 ai 段没有"我"也能靠模板过闸门 7
  assert.deepEqual(
    validateDiaryDraft({ write: true, style: 'log', blocks: [{ t: 'ai', text: '上午你来了。' }, { t: 'tpl', id: 'log_rounds' }] }, facts, []),
    { ok: true },
  );
  // 但"连续两句你开头"是按整条文本判的：ai 段 + 模板段都算
  assert.deepEqual(
    validateDiaryDraft({ write: true, style: 'log', blocks: [{ t: 'ai', text: '你来了。你走了。' }, { t: 'tpl', id: 'log_rounds' }] }, facts, []),
    { ok: false, reason: 'you-twice' },
  );
});

// ---------------------------------------------------------------- 降级风格

test('chooseFallbackStyle：避开要防的风格，且挑一个当天写得出的风格', () => {
  const facts = factsOf({ rounds: 3, focusSec: 4500, focusMin: 75 });
  // 配比最多的 log 优先；被占了就退 one，再退 soft
  assert.equal(chooseFallbackStyle(facts, []), 'log');
  assert.equal(chooseFallbackStyle(facts, ['log']), 'one');
  assert.equal(chooseFallbackStyle(facts, ['log', 'one']), 'soft');
  assert.equal(chooseFallbackStyle(facts, ['one', 'log']), 'soft', '顺序无关，只看集合');
  // day±2 最多会给 4 个邻居：一条都不许漏（这里不截前两条）
  assert.equal(chooseFallbackStyle(facts, ['log', 'one', 'soft']), 'grumpy');
  assert.equal(chooseFallbackStyle(facts, ['log', 'one', 'soft', 'grumpy']), 'sleepy');
});

test('chooseFallbackStyle：事实形状会改偏好（讲题→soft / 熬夜→sleepy / 只开面板→one）', () => {
  assert.equal(chooseFallbackStyle(factsOf({ talks: 1, talkChars: 80 }), []), 'soft');
  assert.equal(chooseFallbackStyle(factsOf({ night: true, lastClock: '02:10' }), []), 'sleepy');
  assert.equal(chooseFallbackStyle(factsOf({ opens: 2 }), []), 'one');
});

test('chooseFallbackStyle：空事实 → none；只有 pig → self/dream；要防的风格一定不会再选', () => {
  assert.equal(chooseFallbackStyle(collectFacts({}, DAY), []), 'none');
  // 用户什么都没干，但有它自己的记录（饿过）：报表风格全写不出，退到只写自己的 self
  const pigOnly = collectFacts({ days: { [DAY]: { pig: { satietyMin: 30, faintTimes: 1 } } } }, DAY);
  assert.equal(chooseFallbackStyle(pigOnly, []), 'self');
  assert.equal(chooseFallbackStyle(pigOnly, ['self']), 'dream');
  // 只开了面板：报表写不出，但 self 能写（不再是空页——主体性两档就是为了这一天）
  assert.equal(chooseFallbackStyle(factsOf({ panels: 3 }), []), 'self');
  const facts = factsOf({ rounds: 3, focusSec: 4500, focusMin: 75 });
  const recent = ['log', 'one'];
  const picked = chooseFallbackStyle(facts, recent);
  assert.equal(recent.includes(picked), false, '降级也不能连续两天同一个风格：' + picked);
  // 同事实同最近风格 → 确定性（日记不许重掷骰子）
  assert.equal(chooseFallbackStyle(facts, recent), picked);
});

// ---------------------------------------------------------------- 主编稿 → 落盘条目

test('composeDraftDay：ai 段原样、tpl 段从事实现填 slots、text 一次渲染', () => {
  const facts = factsOf({ rounds: 3, focusSec: 4500, focusMin: 75 });
  const draft = {
    write: true,
    style: 'log',
    blocks: [{ t: 'tpl', id: 'log_rounds' }, { t: 'ai', text: '就这样。' }],
  };
  const entry = composeDraftDay(facts, draft, { at: 123 });
  assert.equal(entry.day, DAY);
  assert.equal(entry.style, 'log');
  assert.equal(entry.source, 'ai');
  assert.equal(entry.at, 123);
  assert.equal(entry.blocks[0].t, 'tpl');
  assert.deepEqual(Object.keys(entry.blocks[0].slots).sort(), [...TEMPLATES.log_rounds.slots].sort());
  assert.equal(entry.blocks[0].slots.rounds, 3);
  assert.deepEqual(entry.blocks[1], { t: 'ai', text: '就这样。' });
  assert.equal(entry.text, renderBlocks(entry.blocks, facts));
  assert.match(entry.text, /3 轮/);
});

test('composeDraftDay：write=false / style=none → 空页（blocks=[]、text=\'\'）', () => {
  const facts = factsOf({ rounds: 3 });
  for (const draft of [{ write: false, style: 'log', blocks: [{ t: 'ai', text: '假的' }] }, { write: true, style: 'none', blocks: [] }]) {
    const entry = composeDraftDay(facts, draft, { at: 1 });
    assert.equal(entry.style, 'none');
    assert.deepEqual(entry.blocks, []);
    assert.equal(entry.text, '');
    assert.equal(entry.source, 'ai');
  }
});

test('composeDraftDay：落盘 style 跟着通过闸门的那一稿（self/dream 不许被洗成 none）', () => {
  const facts = factsOf({ rounds: 3, focusSec: 4500, focusMin: 75 });
  for (const style of ['log', 'lyric', 'one', 'soft', 'self', 'grumpy', 'sleepy', 'dream']) {
    const draft = { write: true, style, blocks: [{ t: 'ai', text: '我坐了一会儿。' }] };
    assert.deepEqual(validateDiaryDraft(draft, facts, []), { ok: true }, style + ' 应该过闸门');
    const entry = composeDraftDay(facts, draft, { at: 1 });
    assert.equal(entry.style, style, '落盘 style 必须取 draft 的 style：' + style);
    assert.ok(entry.text.length > 0);
    assert.notEqual(entry.style, 'none', '有正文就不能落 none');
  }
});

/* ══════════════════════════════════════════════════════════════════════════
 * Travel V5.2：饿/渴/昏倒低频闸 + 在家/旅行/便当 facts + 新模板 + 吐槽不控诉
 * ══════════════════════════════════════════════════════════════════════════ */

test('V5.2 饥饿篇识别：新条目 hunger:true、旧条目关键词（饿/渴/晕/碗空/碗底/前胸贴后背/塞牙缝/啃不动/开饭）', () => {
  assert.equal(HUNGER_WINDOW, 5);
  for (const kw of ['饿', '渴', '晕', '碗空', '碗底', '前胸贴后背', '塞牙缝', '啃不动', '开饭']) {
    assert.equal(entryHasHunger({ day: DAY, style: 'self', text: '今天' + kw + '了一下。' }), true, '关键词应识别: ' + kw);
  }
  assert.equal(entryHasHunger({ hunger: true, day: DAY, style: 'self', text: '今天很好，吃得很饱。' }), true, '新条目显式 hunger:true');
  assert.equal(entryHasHunger({ hunger: false, day: DAY, style: 'self', text: '我饿得前胸贴后背。' }), false, '新条目显式 hunger:false：以 flag 为准（旧模板「塞牙缝」不误记）');
  assert.equal(entryHasHunger({ day: DAY, style: 'self', text: '我饿得前胸贴后背。' }), true, '旧条目无 hunger 字段：关键词识别');
  assert.equal(entryHasHunger({ day: DAY, style: 'soft', text: '今天吃了水果玉米，很满足。' }), false, '正常吃饱不算饥饿篇');
  assert.equal(entryHasHunger({ day: DAY, style: 'soft', text: '我馋了，但今天没有饿。' }), true, '出现「饿」即算（关键词口径）');
  assert.equal(entryHasHunger({ day: DAY, style: 'self', text: '' }), false, '空页不算');
  for (const bad of [null, undefined, '饿', 42, [], { text: 5 }, { text: null }]) {
    assert.equal(entryHasHunger(bad), false, '坏条目不算: ' + JSON.stringify(bad));
  }
});

test('V5.2 最近 5 篇窗口：最近 5 篇有饥饿篇 → 拦；第 6 篇（窗口外）不拦；目标日自己不算；倒着补写时目标日之后的条目也算', () => {
  const day = '2026-12-10';
  const non = (d) => ({ day: d, style: 'self', text: '今天没什么事。' });
  const base5 = ['2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09'].map(non);
  assert.equal(recentHungerBlocked([], day), false);
  assert.equal(recentHungerBlocked(base5, day), false, '最近 5 篇都没有饥饿篇 → 不拦');
  // 第 6 篇（窗口外）是饥饿篇 → 不拦
  assert.equal(recentHungerBlocked([...base5, { day: '2026-12-04', hunger: true, text: '今天很好。' }], day), false, '第 6 篇（窗口外）不拦');
  // 最近 5 篇里第 5 篇（最旧那篇）是饥饿篇 → 拦（新条目 flag）
  assert.equal(recentHungerBlocked([...base5.slice(1), { day: '2026-12-05', hunger: true, text: '今天很好。' }], day), true, '第 5 篇 hunger:true → 拦');
  // 旧条目没有 flag，用关键词识别
  assert.equal(recentHungerBlocked([...base5.slice(1), { day: '2026-12-05', text: '今天碗底又照出我的脸了。' }], day), true, '第 5 篇旧条目关键词 → 拦');
  // 目标日自己不算（哪怕它已是饥饿篇）
  assert.equal(recentHungerBlocked([{ day, hunger: true, text: '好饿。' }, ...base5], day), false, '目标日自己不算在 5 篇窗口里');
  // 倒着补写：目标日之后已写好的条目也算「最近 5 篇」
  assert.equal(recentHungerBlocked([...base5, { day: '2026-12-11', hunger: true, text: '今天很好。' }], day), true, '目标日之后的饥饿篇（最新 5 篇内）→ 拦');
  // 排序与输入顺序无关；窗口可显式覆盖
  assert.equal(recentHungerBlocked(base5.slice().reverse(), day), false);
  assert.equal(recentHungerBlocked([{ day: '2026-12-09', text: '我渴了。' }, ...base5.slice(0, 4)], day), true);
  assert.equal(recentHungerBlocked([{ day: '2026-12-09', text: '我渴了。' }, ...base5.slice(0, 4)], day, 1), true, 'window=1 看最新 1 篇');
  assert.equal(recentHungerBlocked(base5, day, 1), false);
  assert.equal(recentHungerBlocked(null, day), false);
  assert.equal(recentHungerBlocked([{ day: 'bad', hunger: true }, null, 42], day), true, '坏 day 字符串仍按字符序排序；坏条目跳过（不抛错）');
});

/** DAY 当天猪的低事实（饿/渴/晕）+ feeds。 */
function pigLow(extraDays = {}) {
  return {
    [DAY]: { pig: { satietyMin: 15, satietyMax: 60, thirstMin: 12, faintTimes: 2 }, feeds: 1 },
    ...extraDays,
  };
}

test('V5.2 新 facts：homeLife / travel / bento 命名空间 + 扁平字段；缺省不补 0（undefined 语义）；正常吃饱不写饿', () => {
  // 1) 只有 pig 的低事实（无 secondLife/diary/canteen）：饥饿事实照常提交（旧测试语义不变）
  const f0 = collectFacts({ days: pigLow() }, DAY);
  assert.equal(f0.satietyMin, 15);
  assert.equal(f0.satietyMax, 60);
  assert.equal(f0.thirstMin, 12);
  assert.equal(f0.faintTimes, 2);
  assert.equal(f0.homeAtHome, true, '没有旅行事实 → 当天不是旅行日');
  assert.equal(f0.travelDay, false);
  assert.equal(f0.bentoReturned, false);
  assert.equal(f0.homeCharms, undefined, '缺省不补 0');
  assert.equal(f0.homeClovers, undefined);
  assert.equal(f0.travelCity, undefined);
  assert.equal(f0.travelTitle, undefined);
  assert.equal(f0.travelKeepsake, undefined);
  assert.equal(f0.travelFriend, undefined);
  assert.equal(f0.travelPostcard, undefined);
  assert.equal(f0.bentoFood, undefined);
  assert.deepEqual(f0.homeLife, { homeAtHome: true });
  assert.deepEqual(f0.travel, { travelDay: false });
  assert.deepEqual(f0.bento, { bentoReturned: false });
  assert.equal(f0.hasAnyEvent, true);
  // 低事实才触发：satietyMin < 35 / faintTimes > 0
  const ids0 = templateIdsForFacts(f0);
  assert.equal(ids0.self.includes('self_hungry'), true);
  assert.equal(ids0.self.includes('self_faint'), true);
  assert.equal(ids0.dream.includes('dream_faint'), true);

  // 2) 正常吃饱（satietyMin 80 / thirstMin 70 / faintTimes 0）→ 不写饿
  const fOk = collectFacts({ days: { [DAY]: { pig: { satietyMin: 80, satietyMax: 90, thirstMin: 70, faintTimes: 0 }, opens: 1 } } }, DAY);
  assert.equal(fOk.satietyMin, 80);
  assert.equal(fOk.thirstMin, 70);
  assert.equal(fOk.faintTimes, 0);
  const idsOk = templateIdsForFacts(fOk);
  assert.equal(idsOk.self.includes('self_hungry'), false, '正常吃饱不写饿');
  assert.equal(idsOk.self.includes('self_faint'), false);
  assert.equal(idsOk.dream.includes('dream_faint'), false);

  // 3) 在家事实：clovers 0..3、owned SSR/SR 名字最多 2 个（不含 R 贴纸）
  const homeState = {
    days: { [DAY]: { pig: { satietyMin: 80, satietyMax: 90, thirstMin: 70, faintTimes: 0 }, opens: 1 } },
    secondLife: {
      status: 'home', clovers: 2,
      capsules: { owned: { cloud: 2, moon_cat: 1, crane: 1, stamp: 3 } },
    },
  };
  const fh = collectFacts(homeState, DAY);
  assert.equal(fh.homeAtHome, true);
  assert.equal(fh.travelDay, false);
  assert.equal(fh.homeClovers, 2);
  assert.equal(fh.homeCharms, '糖霜云、月光猫', 'SSR/SR 名字最多 2 个、按 catalog 顺序；R 贴纸不算');
  assert.deepEqual(fh.homeLife, { homeAtHome: true, homeCharms: '糖霜云、月光猫', homeClovers: 2 });
  assert.equal(fh.homeClovers >= 0 && fh.homeClovers <= 3, true);
  assert.equal(fh.satietyMin, 80, '在家非旅行日、无饥饿篇 → 饥饿事实可提交');
  // 坏值/缺省：clovers 99 → 3；-1 → 0；缺 clovers 但 secondLife 在 → 默认 3；无 R 以外的 charm → homeCharms undefined；无 secondLife → homeClovers undefined
  assert.equal(collectFacts({ secondLife: { status: 'home', clovers: 99 } }, DAY).homeClovers, 3);
  assert.equal(collectFacts({ secondLife: { status: 'home', clovers: -1 } }, DAY).homeClovers, 0);
  assert.equal(collectFacts({ secondLife: { status: 'home', capsules: { owned: { cloud: 1 } } } }, DAY).homeClovers, 3, 'secondLife 缺 clovers → 默认 3');
  const rOnly = collectFacts({ secondLife: { status: 'home', clovers: 1, capsules: { owned: { stamp: 4, ticket: 2 } } } }, DAY);
  assert.equal(rOnly.homeCharms, undefined, '只有 R 贴纸 → 没有 homeCharms');
  assert.deepEqual(rOnly.homeLife, { homeAtHome: true, homeClovers: 1 });
  const noLife = collectFacts({}, DAY);
  assert.equal(noLife.homeClovers, undefined);
  assert.equal(noLife.homeCharms, undefined);
  assert.deepEqual(noLife.homeLife, { homeAtHome: true });
  // 在家日可渲染 home 模板（soft_home / self_home）；空日/普通旧事实不会误触发
  const idsHome = templateIdsForFacts(fh);
  assert.equal(idsHome.soft.includes('soft_home'), true);
  assert.equal(idsHome.self.includes('self_home'), true);
  const eSoft = composeTemplateDay(fh, { style: 'soft', rand: () => 0 });
  assert.equal(eSoft.blocks[0].id, 'soft_home');
  assert.match(eSoft.text, /糖霜云、月光猫/);
  const eSelfHome = composeTemplateDay(fh, { style: 'self', rand: () => 0 });
  assert.equal(eSelfHome.blocks[0].id, 'self_home');
  assert.match(eSelfHome.text, /没出门/);
  assert.equal(entryHasHunger(eSelfHome), false, '在家模板不是饥饿篇');
  // 普通旧 factsOf（没有新事实）不会触发新模板
  const idsOld = templateIdsForFacts(factsOf({ opens: 1 }));
  for (const id of ['log_travel', 'one_postcard', 'one_bento', 'soft_home', 'self_home', 'grumpy_bento']) {
    assert.equal(idsOld.self.includes(id) || idsOld.log.includes(id) || idsOld.one.includes(id) || idsOld.soft.includes(id) || idsOld.grumpy.includes(id), false, '旧事实不匹配新模板: ' + id);
  }
});

test('V5.2 旅行日第一道闸：return / postcard / bento 日期 / 当前 away 覆盖 → 不提交饥饿类事实（satietyMax 可留），可写旅行/便当', () => {
  const lowDays = { days: pigLow() };
  // 1) return 日（霍巴特 · 回来）
  const retAt = at(2026, 12, 2, 10, 0);
  const travelState = {
    ...lowDays,
    secondLife: {
      status: 'home', clovers: 2, capsules: { owned: { cloud: 1 } },
      returns: [{ at: retAt, cityId: 'hobart', cityName: '霍巴特', title: '霍巴特 · 第 1 次', keepsake: { id: 'ticket', name: '车票' }, friend: { id: 'pigeon', name: '鸽子' }, guest: null }],
      postcards: [],
    },
    diary: [],
  };
  const ft = collectFacts(travelState, DAY);
  assert.equal(ft.travelDay, true);
  assert.equal(ft.homeAtHome, false);
  assert.equal(ft.travelCity, '霍巴特');
  assert.equal(ft.travelTitle, '霍巴特 · 第 1 次');
  assert.equal(ft.travelKeepsake, '车票');
  assert.equal(ft.travelFriend, '鸽子');
  assert.equal(ft.travelPostcard, undefined);
  assert.equal(ft.satietyMin, undefined, '旅行日不提交 satietyMin');
  assert.equal(ft.thirstMin, undefined, '旅行日不提交 thirstMin');
  assert.equal(ft.faintTimes, undefined, '旅行日不提交 faintTimes');
  assert.equal(ft.satietyMax, 60, 'satietyMax 可留供「吃了什么」');
  assert.equal(ft.feeds, 1, 'feeds 保留');
  assert.deepEqual(ft.travel, { travelDay: true, travelCity: '霍巴特', travelTitle: '霍巴特 · 第 1 次', travelKeepsake: '车票', travelFriend: '鸽子' });
  assert.deepEqual(ft.homeLife, { homeAtHome: false, homeCharms: '糖霜云', homeClovers: 2 });
  assert.equal(ft.hasAnyEvent, true);
  const ids = templateIdsForFacts(ft);
  assert.equal(ids.log.includes('log_travel'), true);
  assert.equal(ids.self.includes('self_hungry'), false);
  assert.equal(ids.self.includes('self_faint'), false);
  assert.equal(ids.dream.includes('dream_faint'), false);
  assert.equal(chooseFallbackStyle(ft, []), 'log', '旅行归来日 → log（log_travel）');
  const eTravel = composeTemplateDay(ft, { style: 'log', rand: () => 0 });
  assert.equal(eTravel.blocks[0].id, 'log_travel');
  assert.match(eTravel.text, /霍巴特/);
  assert.match(eTravel.text, /车票/);
  assert.equal(entryHasHunger(eTravel), false);
  // 旅行日之外（隔天）不误拦：同 state 的另一天（有 pig 记录）→ 可提交饥饿事实
  travelState.days['2026-12-03'] = { pig: { satietyMin: 18, satietyMax: 60, thirstMin: 15, faintTimes: 1 } };
  const fNext = collectFacts(travelState, '2026-12-03');
  assert.equal(fNext.travelDay, false, 'return 日不泄漏到次日');
  assert.equal(fNext.homeAtHome, true);
  assert.equal(fNext.satietyMin, 18, '非旅行日可提交饥饿事实');
  assert.equal(fNext.travelCity, undefined);

  // 2) postcard 日（当天没有喂食记录：log 无模板可用 → 选 one_postcard）
  const pcState = {
    days: { [DAY]: { pig: { satietyMin: 15, satietyMax: 60, thirstMin: 12, faintTimes: 2 }, feeds: 0 } },
    secondLife: { status: 'home', clovers: 3, postcards: [{ at: at(2026, 12, 2, 9, 0), cityId: 'hobart', cityName: '霍巴特' }], returns: [] },
    diary: [],
  };
  const fp = collectFacts(pcState, DAY);
  assert.equal(fp.travelDay, true);
  assert.equal(fp.homeAtHome, false);
  assert.equal(fp.travelPostcard, '霍巴特');
  assert.equal(fp.travelCity, undefined);
  assert.equal(fp.satietyMin, undefined);
  assert.equal(fp.thirstMin, undefined);
  assert.equal(fp.faintTimes, undefined);
  assert.equal(fp.satietyMax, 60);
  const idsPc = templateIdsForFacts(fp);
  assert.equal(idsPc.one.includes('one_postcard'), true);
  assert.equal(idsPc.self.includes('self_hungry'), false);
  assert.equal(chooseFallbackStyle(fp, []), 'one');
  const ePc = composeTemplateDay(fp, { style: 'one', rand: () => 0 });
  assert.equal(ePc.blocks[0].id, 'one_postcard');
  assert.match(ePc.text, /霍巴特/);
  assert.equal(entryHasHunger(ePc), false);

  // 3) 当前 away 覆盖该日（trip 期间，即使当天还没 return/postcard）→ 旅行日、不写在家饿着
  const awayState = {
    ...lowDays,
    secondLife: {
      status: 'away', clovers: 2,
      awaySince: at(2026, 12, 1, 9, 0),
      trip: { cityId: 'chengdu', startedAt: at(2026, 12, 1, 9, 0), dueAt: at(2026, 12, 3, 18, 0), stage: 1, seed: 'away-cover' },
      returns: [], postcards: [],
    },
    diary: [],
  };
  const fa = collectFacts(awayState, DAY);
  assert.equal(fa.travelDay, true, '当前 away 覆盖该日');
  assert.equal(fa.homeAtHome, false);
  assert.equal(fa.satietyMin, undefined);
  assert.equal(fa.thirstMin, undefined);
  assert.equal(fa.faintTimes, undefined);
  assert.equal(fa.satietyMax, 60);
  assert.equal(fa.travelCity, undefined, '没有 return → 不编旅行事实');
  const faBefore = collectFacts(awayState, '2026-11-30');
  assert.equal(faBefore.travelDay, false, 'away 起始前一天不算旅行日');
  assert.equal(faBefore.homeAtHome, true);
});

test('V5.2 便当 facts：当天寄出/收到便当 → travelDay + bentoFood（keys→CATALOG）/bentoReturned；不写在家饿着', () => {
  const lowDays = { days: pigLow() };
  const sentAt = at(2026, 12, 2, 10, 0);
  // 1) 在途便当（寄出日）；away 覆盖该日（当天没有喂食记录：log 无模板 → 选 one_bento）
  const sentState = {
    days: { [DAY]: { pig: { satietyMin: 15, satietyMax: 60, thirstMin: 12, faintTimes: 2 }, feeds: 0 } },
    secondLife: {
      status: 'away', clovers: 2, capsules: { owned: {} },
      awaySince: at(2026, 12, 2, 9, 0),
      trip: { cityId: 'chengdu', startedAt: at(2026, 12, 2, 9, 0), dueAt: at(2026, 12, 2, 23, 0), stage: 1, seed: 'sent-day' },
      returns: [], postcards: [],
    },
    canteen: { bento: { tripId: String(at(2026, 12, 2, 9, 0)), keys: ['snack.corn', 'drink.tea'], sentAt, gains: { food: 32, drink: 41 } } },
    diary: [],
  };
  const fs = collectFacts(sentState, DAY);
  assert.equal(fs.travelDay, true);
  assert.equal(fs.homeAtHome, false);
  assert.equal(fs.bentoFood, '水果玉米、东方树叶', '寄出便当里的食物名（keys→CATALOG，去重）');
  assert.equal(fs.bentoReturned, false, '还在路上，没收到回执');
  assert.deepEqual(fs.bento, { bentoReturned: false, bentoFood: '水果玉米、东方树叶' });
  assert.equal(fs.satietyMin, undefined, '便当日不写在家饿着');
  assert.equal(fs.thirstMin, undefined);
  assert.equal(fs.faintTimes, undefined);
  assert.equal(fs.travelCity, undefined);
  const idsSent = templateIdsForFacts(fs);
  assert.equal(idsSent.one.includes('one_bento'), true);
  assert.equal(idsSent.self.includes('self_hungry'), false);
  assert.equal(chooseFallbackStyle(fs, []), 'one', '寄便当日 → one_bento');
  const eSent = composeTemplateDay(fs, { style: 'one', rand: () => 0 });
  assert.equal(eSent.blocks[0].id, 'one_bento');
  assert.match(eSent.text, /水果玉米/);
  assert.equal(entryHasHunger(eSent), false);

  // 2) 收到便当回执的归来日（bentoReceipt.returnedAt = 当天）
  const retAt = at(2026, 12, 2, 15, 0);
  const receipt = {
    tripId: 't-1', keys: ['snack.corn', 'drink.tea', 'snack.corn'], foodNames: ['水果玉米', '东方树叶', '水果玉米'],
    sentAt: at(2026, 12, 1, 10, 0), returnedAt: retAt, gains: { food: 62, drink: 44 },
    applied: { food: 50, drink: 44, floorFood: 30, floorDrink: 40 }, cityId: 'chengdu', cityName: '成都', state: 'returned',
  };
  const recState = {
    days: { [DAY]: { pig: { satietyMin: 15, satietyMax: 60, thirstMin: 12, faintTimes: 2 }, feeds: 0 } },
    secondLife: { status: 'home', clovers: 1, capsules: { owned: {} }, returns: [], postcards: [] },
    canteen: { bentoReceipt: receipt },
    diary: [],
  };
  const fr = collectFacts(recState, DAY);
  assert.equal(fr.travelDay, true, '收到便当日是旅行日（bento 日期）');
  assert.equal(fr.homeAtHome, false);
  assert.equal(fr.bentoReturned, true);
  assert.equal(fr.bentoFood, '水果玉米、东方树叶');
  assert.deepEqual(fr.bento, { bentoReturned: true, bentoFood: '水果玉米、东方树叶' });
  assert.equal(fr.satietyMin, undefined, '收到便当日不写在家饿着');
  assert.equal(fr.thirstMin, undefined);
  assert.equal(fr.faintTimes, undefined);
  assert.equal(fr.satietyMax, 60);
  const idsRec = templateIdsForFacts(fr);
  assert.equal(idsRec.grumpy.includes('grumpy_bento'), true);
  assert.equal(idsRec.one.includes('one_bento'), true);
  assert.equal(idsRec.self.includes('self_hungry'), false);
  assert.equal(chooseFallbackStyle(fr, []), 'one', '收到便当：one_bento（fallback 先 one 后 grumpy）');
  const eRec = composeTemplateDay(fr, { style: 'one', rand: () => 0 });
  assert.equal(eRec.blocks[0].id, 'one_bento');
  assert.match(eRec.text, /水果玉米/);
  const eGrumpy = composeTemplateDay(fr, { style: 'grumpy', rand: () => 0 });
  assert.equal(eGrumpy.blocks[0].id, 'grumpy_bento');
  assert.match(eGrumpy.text, /空饭盒/);
  assert.match(eGrumpy.text, /水果玉米/);
  assert.equal(entryHasHunger(eGrumpy), false);
  // 寄出日（receipt.sentAt 当天，但收到是次日）→ 也是旅行日；bentoReturned=false（不是当天收到的）
  recState.days['2026-12-01'] = { pig: { satietyMin: 15, satietyMax: 60, thirstMin: 12, faintTimes: 2 } };
  const fSentDay = collectFacts(recState, '2026-12-01');
  assert.equal(fSentDay.travelDay, true, 'receipt.sentAt 当天也算旅行日（bento 日期）');
  assert.equal(fSentDay.bentoFood, '水果玉米、东方树叶');
  assert.equal(fSentDay.bentoReturned, false, '当天还没回来');
  assert.equal(fSentDay.satietyMin, undefined);
  assert.equal(fSentDay.homeAtHome, false);
  // 没有任何便当/旅行/away：bento 字段缺省不补 0，travelDay false
  const none = collectFacts({ days: pigLow() }, DAY);
  assert.equal(none.bentoFood, undefined);
  assert.equal(none.bentoReturned, false);
  assert.deepEqual(none.bento, { bentoReturned: false });
  assert.equal(none.travelDay, false);
});

test('V5.2 第二道闸（最近 5 篇有饥饿篇）：不下发 satietyMin/thirstMin/faintTimes，模板不写饿；第 6 篇窗口外放行；不连续/约 1/5', () => {
  const day = '2026-12-10';
  const pig = { satietyMin: 15, satietyMax: 60, thirstMin: 12, faintTimes: 2 };
  const mk = (entries) => ({ days: { [day]: { pig, feeds: 0 } }, secondLife: { status: 'home', clovers: 2, capsules: { owned: {} } }, diary: entries });
  const non = (d) => ({ day: d, style: 'self', source: 'template', text: '今天没什么事。' });
  const base5 = ['2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09'].map(non);

  // 最近 5 篇里有一篇饥饿（新条目 hunger:true）→ 拦
  {
    const entries = [...base5, { day: '2026-12-04', style: 'self', hunger: true, text: '今天很好。' }];
    // 让饥饿篇落在最近 5 篇内：替换 12-05 那篇
    entries[1] = { day: '2026-12-05', style: 'self', hunger: true, text: '今天很好。' };
    const f = collectFacts(mk(entries), day);
    assert.equal(f.satietyMin, undefined, '最近 5 篇有饥饿篇 → 不提交 satietyMin');
    assert.equal(f.thirstMin, undefined);
    assert.equal(f.faintTimes, undefined);
    assert.equal(f.satietyMax, 60, 'satietyMax 可留');
    assert.equal(f.feeds, 0);
    assert.equal(f.hasAnyEvent, true);
    const ids = templateIdsForFacts(f);
    assert.equal(ids.self.includes('self_hungry'), false, '饥饿模板不匹配');
    assert.equal(ids.self.includes('self_faint'), false);
    assert.equal(ids.dream.includes('dream_faint'), false);
    assert.equal(ids.self.includes('self_home'), true, '在家模板仍可写（非饥饿）');
    // 模板降级：不会写饥饿篇（新 entry 以 hunger flag 为准；grumpy_feed 旧文案的「塞牙缝」是吐槽惯用语，不算饥饿篇）
    for (const style of ['self', 'dream', 'log', 'one', 'soft', 'grumpy', 'sleepy', 'lyric']) {
      const e = composeTemplateDay(f, { style, rand: () => 0 });
      assert.equal(entryHasHunger(e), false, style + '：闸关闭时模板不能写饥饿篇');
      if (e.style !== 'none') {
        assert.equal(e.hunger, false, style + '：非空新 entry 显式 hunger:false');
        assert.notEqual(e.hunger, true);
      }
      if (style !== 'grumpy') {
        assert.equal(/饿|渴|晕|碗空|碗底|前胸贴后背|塞牙缝|啃不动|开饭/.test(e.text), false, style + '：正文不应出现饥饿词: ' + e.text);
      }
    }
    // 兜底风格：self_home（在家）而不是 self_hungry；entry 不带 hunger:true
    assert.equal(chooseFallbackStyle(f, []), 'self');
    const eb = composeTemplateDay(f, { style: 'self', rand: () => 0 });
    assert.equal(eb.blocks[0].id, 'self_home');
    assert.equal(eb.hunger, false, '非饥饿新篇显式 hunger:false');
    assert.equal(entryHasHunger(eb), false);
  }

  // 旧条目（无 hunger flag）用关键词识别 → 同样拦
  {
    const entries = [...base5.slice(0, 4), { day: '2026-12-09', style: 'self', text: '今天碗底又照出我的脸了。' }];
    const f = collectFacts(mk(entries), day);
    assert.equal(f.satietyMin, undefined);
    assert.equal(f.thirstMin, undefined);
    assert.equal(f.faintTimes, undefined);
    assert.equal(f.satietyMax, 60);
    assert.equal(templateIdsForFacts(f).self.includes('self_hungry'), false);
  }

  // 第 6 篇（窗口外）是饥饿篇；最近 5 篇都无饥饿 → 放行（低事实触发）
  {
    const entries = [{ day: '2026-12-04', style: 'self', hunger: true, text: '今天很好。' }, ...base5];
    const f = collectFacts(mk(entries), day);
    assert.equal(f.satietyMin, 15, '窗口外饥饿篇不拦：低事实恢复提交');
    assert.equal(f.satietyMax, 60);
    assert.equal(f.thirstMin, 12);
    assert.equal(f.faintTimes, 2);
    const ids = templateIdsForFacts(f);
    assert.equal(ids.self.includes('self_hungry'), true);
    assert.equal(ids.self.includes('self_faint'), true);
    assert.equal(ids.dream.includes('dream_faint'), true);
    // 低事实窗口打开：self 风格实际会选饥饿模板（self_faint 30 / self_hungry 20 都高于 self_home 11），新 entry 带 hunger:true
    const eLow = composeTemplateDay(f, { style: 'self', rand: () => 0 });
    assert.equal(eLow.blocks[0].id, 'self_faint');
    assert.equal(eLow.hunger, true, '低事实窗口打开时新饥饿篇带 hunger:true');
  }

  // 目标日之后已写好的饥饿篇也算最近 5 篇（从后往前补写）→ 拦；相邻前两天都不连续写
  {
    const entries = [{ day: '2026-12-11', style: 'self', hunger: true, text: '今天很好。' }, non('2026-12-09'), non('2026-12-08')];
    for (const target of ['2026-12-10', '2026-12-07']) {
      const st = { days: { [target]: { pig } }, secondLife: { status: 'home', clovers: 2 }, diary: entries };
      const f = collectFacts(st, target);
      assert.equal(f.satietyMin, undefined, '目标日之后 5 篇内有饥饿 → 拦: ' + target);
      assert.equal(f.faintTimes, undefined);
    }
  }
});

test('V5.2 旧 5 篇不变：collectFacts / 模板 / compose 不改已有 entries；新生成饥饿篇带 hunger:true，非饥饿篇不带', () => {
  const oldEntries = [
    { day: '2026-11-27', style: 'log', source: 'template', text: '旧篇一：今天风很大。', at: 1 },
    { day: '2026-11-28', style: 'soft', source: 'ai', text: '旧篇二：我趴在窗边看云。', at: 2 },
    { day: '2026-11-29', style: 'self', source: 'template', text: '旧篇三：我饿得前胸贴后背。', at: 3 },
    { day: '2026-11-30', style: 'one', source: 'template', text: '旧篇四：一碗饭的事。', at: 4 },
    { day: '2026-12-01', style: 'dream', source: 'template', text: '旧篇五：我梦见会走路的碗。', at: 5 },
  ];
  const beforeEntries = JSON.parse(JSON.stringify(oldEntries));
  const state = { days: pigLow(), secondLife: { status: 'home', clovers: 2 }, diary: oldEntries };
  const facts = collectFacts(state, DAY);
  assert.deepEqual(oldEntries, beforeEntries, 'collectFacts 不改旧 entries');
  // 旧篇三（11-29）有关键词「饿」且在最近 5 篇窗口内（11-27..12-01 共 5 篇）→ 当天不提交饥饿事实
  assert.equal(facts.satietyMin, undefined, '旧篇关键词在 5 篇窗口内 → 当天不写饿');
  assert.equal(facts.faintTimes, undefined);
  assert.equal(facts.satietyMax, 60);
  composeTemplateDay(facts, { style: 'self', rand: () => 0 });
  composeTemplateDay(facts, { style: 'dream', rand: () => 0 });
  assert.deepEqual(oldEntries, beforeEntries, 'compose 不改旧 entries');
  assert.deepEqual(state.diary, beforeEntries, 'state.diary 引用/内容未被改');

  // 新生成饥饿篇：模板 self_hungry → entry.hunger === true（旧条目没有该字段，不受影响）
  const lowFacts = collectFacts({ days: { [DAY]: { pig: { satietyMin: 20, satietyMax: 80, thirstMin: 70, faintTimes: 0 } } } }, DAY);
  const eHungry = composeTemplateDay(lowFacts, { style: 'self', rand: () => 0 });
  assert.equal(eHungry.blocks[0].id, 'self_hungry');
  assert.equal(eHungry.hunger, true, '新饥饿篇可带 hunger:true');
  assert.equal(entryHasHunger(eHungry), true);
  assert.equal(entryHasHunger({ ...eHungry, hunger: undefined }), true, '去掉 flag 仍靠关键词识别');
  // 新生成非饥饿篇：不带 hunger:true
  const normalFacts = collectFacts({ days: { [DAY]: { pig: { satietyMin: 80, satietyMax: 90, thirstMin: 70, faintTimes: 0 }, opens: 1 } } }, DAY);
  const eNormal = composeTemplateDay(normalFacts, { style: 'self', rand: () => 0 });
  assert.equal(eNormal.hunger, false, '非饥饿新篇显式 hunger:false');
  assert.equal(entryHasHunger(eNormal), false);
  // 空页 / none 不带 hunger（即使 facts 有饥饿）
  const eNone = composeTemplateDay(lowFacts, { style: 'none', rand: () => 0 });
  assert.equal(eNone.style, 'none');
  assert.equal(eNone.hunger, undefined, '空页（无正文）不加 hunger 字段');
  // AI 稿：文本有饥饿词 → hunger:true；没有 → 不带
  const draftHungry = { write: true, style: 'self', blocks: [{ t: 'ai', text: '我今天饿得前胸贴后背。' }] };
  assert.deepEqual(validateDiaryDraft(draftHungry, lowFacts, []), { ok: true });
  const eDh = composeDraftDay(lowFacts, draftHungry, { at: 99 });
  assert.equal(eDh.hunger, true);
  const draftNormal = { write: true, style: 'self', blocks: [{ t: 'ai', text: '我今天在窗边看了会儿云。' }] };
  assert.deepEqual(validateDiaryDraft(draftNormal, normalFacts, []), { ok: true });
  const eDn = composeDraftDay(normalFacts, draftNormal, { at: 99 });
  assert.equal(eDn.hunger, false);
  // 新饥饿篇进入窗口：下一次（另一天）的事实被拦；旧 5 篇仍原样
  const nextState = { days: { '2026-12-03': { pig: { satietyMin: 15, satietyMax: 60, thirstMin: 12, faintTimes: 2 } } }, diary: [...beforeEntries, { ...eHungry, day: DAY }], secondLife: { status: 'home', clovers: 2 } };
  const fNext = collectFacts(nextState, '2026-12-03');
  assert.equal(fNext.satietyMin, undefined, '新饥饿篇（带 hunger:true）进入最近 5 篇 → 次日不写饿');
  assert.equal(fNext.faintTimes, undefined);
  assert.deepEqual(nextState.diary.slice(0, 5), beforeEntries, '旧 5 篇原样');
});

test('V5.2 吐槽不控诉 & validateDiaryDraft 不误杀新 facts：控诉词 banned；homeClovers/travel 事实里的数字/新地名允许；示例饥饿句可过', () => {
  const baseFacts = factsOf({ opens: 1 });
  const mk = (text, style = 'self') => ({ write: true, style, blocks: [{ t: 'ai', text }] });
  // 控诉/道德绑架 → banned-word（与说教词共用 reason 前缀，回灌提示里已说明）
  assert.equal(validateDiaryDraft(mk('你不管我了，我自己吃。'), baseFacts, []).reason, 'banned-word:你不管我');
  assert.equal(validateDiaryDraft(mk('你是不是要抛弃我。'), baseFacts, []).reason, 'banned-word:抛弃');
  assert.equal(validateDiaryDraft(mk('我好可怜啊。'), baseFacts, []).reason, 'banned-word:好可怜');
  assert.equal(validateDiaryDraft(mk('你都不管我。'), baseFacts, []).reason, 'banned-word:不管我');
  // 吐槽/自嘲（spec 示例）可以过：不控诉、不推断、不超长。
  // 注意：示例里的「一个角」会被现有数字闸门识别为「一（个）」→ 需要事实里真有 1（这里 opens:1/homeClovers:1）；
  // 数字闸门本身不放松（新 facts 的数字同样走 factNumbers）。
  const lowFacts = collectFacts({
    days: { [DAY]: { pig: { satietyMin: 20, satietyMax: 80, thirstMin: 70, faintTimes: 0 }, opens: 1 } },
    secondLife: { status: 'home', clovers: 1 },
  }, DAY);
  const example = '今天碗底又照出我的脸了。你忙你的，我先把这页纸啃出一个角，假装是饼干。';
  assert.deepEqual(validateDiaryDraft(mk(example), lowFacts, []), { ok: true }, 'spec 示例：吐槽不控诉 → 应过闸门');

  // 新 facts 的数字允许：homeClovers = 2 → AI 可写 2（不误杀）
  const homeFacts = collectFacts({
    days: { [DAY]: { opens: 1 } },
    secondLife: { status: 'home', clovers: 2, capsules: { owned: { cloud: 1, moon_cat: 1 } } },
  }, DAY);
  assert.equal(homeFacts.homeClovers, 2);
  assert.equal(homeFacts.homeCharms, '糖霜云、月光猫');
  assert.deepEqual(validateDiaryDraft(mk('我数了数，家里一共 2 只小生灵。'), homeFacts, []), { ok: true }, 'homeClovers=2 的数字允许');
  assert.equal(validateDiaryDraft(mk('我数了数，家里一共 3 只小生灵。'), homeFacts, []).reason, 'number-not-in-facts:3', '不在新 facts 里的数字仍要拦');
  // 新事实（旅行）地名/物件：不因新 facts 被误杀；没有数字
  const travelFacts = collectFacts({
    days: { [DAY]: { opens: 1 } },
    secondLife: {
      status: 'home', clovers: 2,
      returns: [{ at: at(2026, 12, 2, 10), cityId: 'hobart', cityName: '霍巴特', title: '霍巴特 · 第 1 次', keepsake: { name: '车票' }, friend: { name: '鸽子' } }],
      postcards: [],
    },
  }, DAY);
  assert.equal(travelFacts.travelCity, '霍巴特');
  const travelText = '我从霍巴特回来了，兜里还揣着一张车票。';
  assert.deepEqual(validateDiaryDraft(mk(travelText, 'soft'), travelFacts, []), { ok: true }, '新旅行 facts 不误杀');
  // 新 facts 存在但 AI 写「3」→ 仍按数字闸门拦
  assert.equal(validateDiaryDraft(mk('我去了 3 个地方。', 'soft'), travelFacts, []).reason, 'number-not-in-facts:3');
});

test('日记心情：生成端给五选一 mood；正式模板全量覆盖、值合法', () => {
  const ids = Object.values(TEMPLATE_IDS_BY_STYLE).flat();
  assert.deepEqual(Object.keys(TEMPLATE_MOODS).sort(), ids.slice().sort(), 'TEMPLATE_MOODS 必须覆盖全部正式模板');
  for (const id of ids) assert.ok(DIARY_MOOD_IDS.includes(TEMPLATE_MOODS[id]), id + ' 的 mood 不合法：' + TEMPLATE_MOODS[id]);
  for (const style of STYLES) {
    if (style === 'none') assert.equal(STYLE_MOOD_DEFAULT[style], '');
    else assert.ok(DIARY_MOOD_IDS.includes(STYLE_MOOD_DEFAULT[style]), style + ' 的兜底 mood 不合法');
  }
});

test('日记心情：模板条目带 mood 落盘（self_faint→snack / log_feed→snack / soft_talk→snack），空页不带', () => {
  const faint = composeTemplateDay(factsOf({ faintTimes: 1 }), { style: 'self', rand: mulberry32(1) });
  assert.equal(faint.blocks[0].id, 'self_faint');
  assert.equal(faint.mood, 'snack', '饿晕 → 馋了');
  const feed = composeTemplateDay(factsOf({ feeds: 2 }), { style: 'log', rand: mulberry32(1) });
  assert.equal(feed.blocks[0].id, 'log_feed');
  assert.equal(feed.mood, 'snack', '我吃了 2 口 → 馋了');
  const talk = composeTemplateDay(factsOf({ talks: 1, talkChars: 5 }), { style: 'soft', rand: mulberry32(1) });
  assert.equal(talk.blocks[0].id, 'soft_talk');
  assert.equal(talk.mood, 'snack', '饭好了没 → 馋了');
  const open = composeTemplateDay(factsOf({ opens: 1 }), { style: 'log', rand: mulberry32(1) });
  assert.equal(open.blocks[0].id, 'log_open');
  assert.equal(open.mood, 'sunny', '翻面板的 log_open → 元气（不是馋了）');
  const empty = composeTemplateDay(collectFacts({}, DAY), { style: 'log', rand: mulberry32(1) });
  assert.equal('mood' in empty, false, '空页不应该硬标心情');
});

test('日记心情：AI 稿以 style 兜底（log→sunny / one→calm / grumpy→grumpy），也接受模型显式给的合法 mood', () => {
  const facts = factsOf({ rounds: 2, focusSec: 3000, focusMin: 50 });
  const log = composeDraftDay(facts, { style: 'log', blocks: [{ t: 'ai', text: '今天风有点大。' }] }, { at: 7 });
  assert.equal(log.mood, 'sunny');
  const one = composeDraftDay(facts, { style: 'one', blocks: [{ t: 'ai', text: '今天风有点大。' }] }, { at: 7 });
  assert.equal(one.mood, 'calm');
  const grumpy = composeDraftDay(facts, { style: 'grumpy', blocks: [{ t: 'ai', text: '今天风有点大。' }] }, { at: 7 });
  assert.equal(grumpy.mood, 'grumpy');
  const picked = composeDraftDay(facts, { style: 'log', mood: 'snack', blocks: [{ t: 'ai', text: '今天风有点大。' }] }, { at: 7 });
  assert.equal(picked.mood, 'snack', '模型显式给的五选一优先');
  const bad = composeDraftDay(facts, { style: 'log', mood: 'hungry', blocks: [{ t: 'ai', text: '今天风有点大。' }] }, { at: 7 });
  assert.equal(bad.mood, 'sunny', '非法 mood 回落到 style');
  const none = composeDraftDay(facts, { write: false, style: 'none', blocks: [] }, { at: 7 });
  assert.equal('mood' in none, false);
});
