import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  DIMS,
  GOAL_KINDS,
  DERIVED_RULES,
  GROW_QUEST,
  QUEST_POOL,
} from '../../core/quests-catalog.js';
import {
  hash32,
  mulberry32,
  rollDay,
  drawable,
  requiredKinds,
  RULE_KINDS,
  applyEvent,
  deriveProgress,
  claim,
  carryOver,
  allDoneState,
  nextDayNeeded,
} from '../../core/quests.js';

const T = 1_700_000_000_000;
const NOW = 1_800_000_000_000;

/**
 * M1 真正会上报的事件种类。
 *
 * 与 `lib/index.js` 的 `AVAILABLE_EVENT_KINDS` 逐字同步；改那边要改这里。
 * core/ 不能依赖 lib/，所以这里手写一份（两边是否一致由集成测试/probe 负责）。
 * 不含 pet.poke / pet.drag / panel.pin（M2 客户端才有上报点），
 * 也不含 panel.close / box.open / mood.change / night.work（这一版没有上报点）。
 */
const M1_KINDS = [
  'app.open', 'app.hide', 'panel.open',
  'focus.start', 'focus.pause', 'focus.resume', 'focus.complete', 'focus.abandon',
  'feed', 'wheel', 'exchange', 'pet.click', 'dnd.toggle', 'quest.claim',
];

/** '2026-10-01' 起第 i 天（用 UTC 整日推，跨时区稳定） */
function dayKey(i, start = '2026-10-01') {
  const [y, m, d] = start.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d) + i * 86400000);
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${dt.getUTCFullYear()}-${mm}-${dd}`;
}

/** 本地时区的某天某时某分（window/absence 的“上午”按用户本地时间算） */
function localAt(day, hour, minute = 0) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d, hour, minute).getTime();
}

/** 'YYYY-MM-DD' 的星期（0=周日）；用 UTC 整日推，不依赖本机时区 */
function weekdayOfDay(day) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

const byId = (id) => QUEST_POOL.find((q) => q.id === id);

/** 从数据表构造纸条实例（供 applyEvent 用） */
function questFromCatalog(id, over = {}) {
  const def = byId(id);
  return {
    id: def.id,
    dim: def.dim,
    text: def.text,
    reward: def.reward,
    need: def.goal.need ?? 1,
    prog: 0,
    doneAt: 0,
    claimedAt: 0,
    meta: {},
    goal: { ...def.goal },
    ...over,
  };
}

/** 派生型纸条实例（prog 不落盘，只有 goal） */
function derivedQuest(id, over = {}) {
  const def = byId(id);
  return {
    id: def.id,
    dim: def.dim,
    text: def.text,
    reward: def.reward,
    need: 1,
    prog: 0,
    doneAt: 0,
    claimedAt: 0,
    meta: {},
    goal: { ...def.goal },
    ...over,
  };
}

/** 增量型纸条实例 */
function counterQuest(over = {}) {
  return {
    id: 'q_touch',
    dim: 'body',
    text: '摸摸头，五下就好',
    reward: 'common',
    need: 5,
    prog: 0,
    doneAt: 0,
    claimedAt: 0,
    meta: {},
    goal: { kind: 'counter', on: 'pet.click', need: 5 },
    ...over,
  };
}

// ---------------------------------------------------------------- 数据表

test('数据表：22 条、body 8 / rhythm 9 / focus 5 / grow 0、id 唯一', () => {
  assert.equal(QUEST_POOL.length, 22);
  const countByDim = { body: 8, rhythm: 9, focus: 5, grow: 0 };
  for (const dim of DIMS) {
    assert.equal(QUEST_POOL.filter((q) => q.dim === dim).length, countByDim[dim], dim);
  }
  const ids = QUEST_POOL.map((q) => q.id);
  assert.equal(new Set(ids).size, ids.length, 'id 不允许重复');
  for (const q of QUEST_POOL) {
    assert.ok(DIMS.includes(q.dim), `${q.id} 的维度不在 M1 范围`);
    assert.ok(GOAL_KINDS.includes(q.goal.kind), `${q.id} 的 goal.kind 不认识`);
    assert.ok(Number(q.weight) > 0, `${q.id} 的 weight 必须为正`);
    assert.ok(q.text && q.reward, `${q.id} 缺 text / reward`);
    if (q.goal.kind === 'derived') {
      assert.ok(DERIVED_RULES.includes(q.goal.rule), `${q.id} 的派生规则不在表里`);
    }
  }

  // 本轮替换：q_no_midnight / q_clean 下线，q_dinner / q_nopause 上线
  for (const id of ['q_lunch', 'q_dinner', 'q_nopause', 'q_am', 'q_slow', 'q_exchange']) {
    assert.ok(byId(id), `缺少 ${id}`);
  }
  for (const id of ['q_no_midnight', 'q_clean', 'q_newfood']) {
    assert.equal(byId(id), undefined, `${id} 应已下线`);
  }
  assert.equal(byId('q_lunch').goal.rule, 'lunch');
  assert.equal(byId('q_dinner').goal.rule, 'dinner');
  assert.equal(byId('q_nopause').goal.rule, 'nopause');
  assert.equal(byId('q_am').goal.from, '06:00');
  // 三条数据改成真实事件
  assert.equal(byId('q_greet').goal.on, 'pet.click');
  assert.equal(byId('q_look').goal.on, 'panel.open');
  assert.equal(byId('q_look').text, '打开食堂看一眼');
  assert.deepEqual(byId('q_look').goal.match, { which: 'canteen' });
  assert.equal(byId('q_exchange').goal.on, 'exchange');
  assert.equal(byId('q_exchange').goal.need, 1);
  for (const rule of ['lunch', 'dinner', 'nopause']) {
    assert.ok(DERIVED_RULES.includes(rule), `DERIVED_RULES 缺 ${rule}`);
  }
  assert.ok(!DERIVED_RULES.includes('nofeedduring'), 'nofeedduring 应已移除');
});

test('展示字段：22 条 + GROW 的 text/where/doneLine 齐全，how 可选且合规', () => {
  const WHERES = ['canteen', 'focus', 'desktop', 'none'];
  const OLD_WORDS = /弃权|换时长|三份一样的|转个盘/;
  // how 的硬上限 22 字：和它说话的单句上限一致，不按条目开例外。
  for (const q of QUEST_POOL) {
    for (const k of ['text', 'where', 'doneLine']) {
      assert.ok(q[k] && String(q[k]).trim(), q.id + ' 缺展示字段 ' + k);
    }
    assert.equal(typeof q.how, 'string', q.id + ' 的 how 必须是字符串（允许空串）');
    assert.ok(q.text.length <= 14, q.id + ' 标题超 14 字：' + q.text);
    if (q.how) assert.ok(q.how.length <= 22, q.id + ' how 超 22 字：' + q.how);
    assert.ok(q.doneLine.length <= 16, q.id + ' doneLine 超 16 字：' + q.doneLine);
    assert.ok(WHERES.includes(q.where), q.id + ' where 非法：' + q.where);
    assert.ok(!OLD_WORDS.test(q.text + q.how), q.id + ' 命中旧词：' + (q.text + ' / ' + q.how));
  }

  // how 只写「标题看不出来的判定条件」：恰好这 6 条非空，其余留空串（不换句话重复）。
  const HOW = {
    q_exchange: '同种食材凑 3 份，换 1 份更好的',
    q_lunch: '11:30–13:30，离开 20 分钟以上',
    q_dinner: '18:00–19:30，离开 20 分钟以上',
    q_standup: '完成一轮番茄钟 + 离开电脑 10 分钟以上',
    q_water: '离开电脑 10 分钟以上，共 3 次',
    q_slow: '跑完一轮番茄钟，且不是 25 分钟',
  };
  const withHow = QUEST_POOL.filter((q) => q.how);
  assert.deepEqual(
    new Set(withHow.map((q) => q.id)),
    new Set(Object.keys(HOW)),
    '非空 how 的集合不符：' + withHow.map((q) => q.id).join(', '),
  );
  for (const [id, how] of Object.entries(HOW)) {
    assert.equal(byId(id).how, how, id + ' 的 how 文案不符');
  }
  for (const q of QUEST_POOL) {
    if (!(q.id in HOW)) assert.equal(q.how, '', q.id + ' 的 how 应留空（标题已说清，不要重复）');
  }

  // GROW_QUEST.text 是模板占位（宿主会换成当天题库题面）；how 留空（讲完就算，
  // 按钮已说明下一步），其余展示字段必须齐全。
  for (const k of ['where', 'doneLine']) {
    assert.ok(GROW_QUEST[k] && String(GROW_QUEST[k]).trim(), 'GROW_QUEST 缺展示字段 ' + k);
  }
  assert.equal(GROW_QUEST.text, '', 'GROW_QUEST.text 应为空，由宿主填题面');
  assert.equal(GROW_QUEST.how, '', 'GROW_QUEST.how 应为空：没有判定条件可写，按钮已说明下一步');
  assert.ok(GROW_QUEST.doneLine.length <= 16, 'GROW_QUEST.doneLine 超 16 字');
  assert.ok(WHERES.includes(GROW_QUEST.where), 'GROW_QUEST.where 非法');
  assert.ok(!OLD_WORDS.test(GROW_QUEST.text), 'GROW_QUEST 命中旧词');
});

test('GROW_QUEST.minChars = 1：门槛只为防空，不拦短答', () => {
  assert.equal(GROW_QUEST.goal.kind, 'teach');
  assert.equal(GROW_QUEST.goal.minChars, 1, 'minChars 是「至少 1 字」的防空语义，不是最短字数门槛');
});

test('文案打磨：时间一律 24 小时制、专注写「番茄钟」；不再挂跨夜 absence 题', () => {
  for (const q of QUEST_POOL) {
    const copy = q.text + ' / ' + q.how;
    assert.doesNotMatch(copy, /十一点|六点半|开钟/, q.id + ' 还在用含糊的钟点/行话：' + copy);
    if (copy.includes('轮')) assert.ok(copy.includes('番茄钟'), q.id + ' 写了「一轮」却没说是番茄钟：' + copy);
  }
  for (const id of ['q_sleep_early', 'q_off_work']) {
    const q = byId(id);
    assert.equal(q.goal.kind, 'window', id + ' 必须改成跑完就能领的窗口目标');
    assert.equal(q.goal.on, 'focus.complete');
    assert.ok(q.text.includes('番茄钟') && /\d\d:\d\d/.test(q.text), id + ' 标题要写清 24h 钟点 + 番茄钟');
    assert.equal(q.where, 'focus', id + ' 应带「去专注」入口');
  }
  assert.equal(QUEST_POOL.filter((q) => q.goal.kind === 'absence').length, 0, '每日池不再有要等跨夜才判的 absence 题');
});

test('requiredKinds / RULE_KINDS：事件依赖表与 goal 一一对应', () => {
  assert.deepEqual(RULE_KINDS, {
    standup: ['focus.complete', 'app.hide', 'app.open'],
    weekend: ['app.open'],
    nogiveup: ['focus.complete', 'focus.abandon'],
    away3: ['app.hide', 'app.open'],
    not25: ['focus.complete'],
    lunch: ['app.hide', 'app.open'],
    dinner: ['app.hide', 'app.open'],
    nopause: ['focus.start', 'focus.complete', 'focus.pause'],
  });

  assert.deepEqual(requiredKinds({ goal: { kind: 'counter', on: 'feed' } }), ['feed']);
  assert.deepEqual(requiredKinds({ goal: { kind: 'flag', on: 'panel.open' } }), ['panel.open']);
  assert.deepEqual(requiredKinds({ goal: { kind: 'window', on: 'focus.complete' } }), ['focus.complete']);
  assert.deepEqual(requiredKinds({ goal: { kind: 'absence', of: 'app.open' } }), ['app.open']);

  for (const q of QUEST_POOL) {
    if (q.goal.kind === 'derived') {
      assert.deepEqual(requiredKinds(q), RULE_KINDS[q.goal.rule], q.id);
    } else if (q.goal.kind === 'absence') {
      assert.deepEqual(requiredKinds(q), [q.goal.of], q.id);
    } else {
      assert.deepEqual(requiredKinds(q), [q.goal.on], q.id);
    }
  }
});

test('hash32 / mulberry32：同种子可复现', () => {
  assert.equal(hash32('sharkpig-quests:2026-11-29'), hash32('sharkpig-quests:2026-11-29'));
  const a = mulberry32(hash32('x'));
  const b = mulberry32(hash32('x'));
  for (let i = 0; i < 8; i += 1) assert.equal(a(), b());
});

// ---------------------------------------------------------------- 抽签

test('确定性：同 day 同 lastSeen，两次 rollDay 完全一致', () => {
  const day = '2026-11-29';
  const lastSeen = { q_touch: '2026-11-20', q_round2: '2026-11-10', q_weekend: '2026-10-01' };
  const first = rollDay({ day, activeToday: true, lastSeen });
  const second = rollDay({ day, activeToday: true, lastSeen });
  assert.deepEqual(second, first);
  assert.deepEqual(first.map((q) => q.id), second.map((q) => q.id));
});

test('维度组合：跑 60 天，每张 dim 正确且三张 id 不重复', () => {
  const ids = new Set(QUEST_POOL.map((q) => q.id));
  for (let i = 0; i < 60; i += 1) {
    const day = dayKey(i);
    const list = rollDay({ day, activeToday: i % 2 === 0 });
    assert.equal(list.length, 3, `渲染不出三张：${day}`);
    assert.deepEqual(list.map((q) => q.dim), ['body', 'rhythm', 'focus'], day);
    assert.equal(new Set(list.map((q) => q.id)).size, 3, `同日重复：${day}`);
    for (const q of list) {
      assert.ok(ids.has(q.id), `${day} 抽到池子外的 ${q.id}`);
      assert.ok(q.need >= 1 && q.prog === 0 && q.doneAt === 0 && q.claimedAt === 0);
      assert.ok(q.reward, `${q.id} 没有 reward`);
    }
  }
});

test('grow：allowed + question → 第三张是 teach 纸条，text 用题面', () => {
  const question = { id: 'obs-nat-01', text: '窗外的天，现在有几种颜色？', hint: '我猜最上面最浅' };
  assert.ok(GOAL_KINDS.includes('teach'), 'GOAL_KINDS 缺 teach');
  assert.ok(DIMS.includes('grow'), 'DIMS 缺 grow');
  const list = rollDay({ day: '2026-11-29', grow: { allowed: true, question } });
  assert.equal(list.length, 3, 'grow 仍应凑齐三张');
  assert.equal(list[2].dim, 'grow', '第三张必须是 grow');
  const grow = list[2];
  assert.equal(grow.id, GROW_QUEST.id);
  assert.equal(grow.goal.kind, 'teach');
  assert.equal(grow.text, question.text);
  assert.equal(grow.needs, 'text');
  assert.deepEqual(grow.meta, { questionId: question.id, hint: question.hint });
  assert.deepEqual(grow.reward, { kind: 'knowledge' });
  assert.deepEqual(requiredKinds(grow), [], 'teach 不依赖任何事件');
  assert.equal(new Set(list.map((q) => q.id)).size, 3, '三张 id 不许重复');
  assert.ok(!list.slice(0, 2).some((q) => q.dim === 'grow'), 'grow 只能有一张');
});

test('grow：allowed=false 或没有题面 → 第三张回到 focus 池', () => {
  const question = { id: 'obs-nat-01', text: '窗外的天，现在有几种颜色？', hint: '我猜最上面最浅' };
  for (const grow of [
    { allowed: false, question },
    { allowed: true, question: null },
    undefined,
  ]) {
    const list = rollDay({ day: '2026-11-29', grow });
    assert.equal(list.length, 3);
    assert.equal(list[2].dim, 'focus', '不该抽到 grow：' + JSON.stringify(grow));
    assert.ok(!list.some((q) => q.dim === 'grow'));
  }
});

test('grow：同 day + 同 lastSeen + 同 grow 参数，两次结果完全一致', () => {
  const question = { id: 'cre-hum-01', text: '给我编一句台词，像我会说的那种', hint: '越短越好，最好带个"嗝"' };
  const args = {
    day: '2026-11-29',
    activeToday: true,
    lastSeen: { q_touch: '2026-11-20', q_round2: '2026-11-10' },
    grow: { allowed: true, question },
  };
  assert.deepEqual(rollDay(args), rollDay(args));
});


test('能力过滤：M1 事件集下，抽到的每张 requiredKinds 都被包含', () => {
  const allowed = new Set(M1_KINDS);
  for (let i = 0; i < 200; i += 1) {
    const day = dayKey(i);
    const list = rollDay({ day, availableKinds: M1_KINDS });
    assert.equal(list.length, 3, `M1 池子应能出三张：${day}`);
    for (const q of list) {
      for (const k of requiredKinds(q)) {
        assert.ok(allowed.has(k), `${day} 抽到 ${q.id}，需要未上报的 ${k}`);
      }
    }
  }
});

test('能力过滤：M2 事件未上报时 q_triple / q_drag / q_pin 一次都不出现', () => {
  const blocked = new Set(['q_triple', 'q_drag', 'q_pin']);
  for (let i = 0; i < 200; i += 1) {
    const day = dayKey(i);
    const list = rollDay({ day, availableKinds: M1_KINDS });
    for (const q of list) assert.ok(!blocked.has(q.id), `${day} 抽到了 ${q.id}`);
  }
});

test('能力过滤：不传 availableKinds 等价于传入全量事件集', () => {
  const all = [...new Set(QUEST_POOL.flatMap((q) => requiredKinds(q)))];
  for (let i = 0; i < 60; i += 1) {
    const day = dayKey(i);
    assert.deepEqual(
      rollDay({ day, availableKinds: all }),
      rollDay({ day }),
      `${day} 过滤全量事件后应与不过滤一致`,
    );
  }
});

test('能力过滤：某维度被滤空时不抛异常，返回少于 3 张', () => {
  // 只有 panel.open：body 只剩 q_look，rhythm / focus 全空
  const list = rollDay({ day: '2026-11-29', availableKinds: ['panel.open'] });
  assert.ok(Array.isArray(list));
  assert.equal(list.length, 1);
  assert.equal(list[0].id, 'q_look');

  // 空数组：全部滤光，返回空数组
  assert.deepEqual(rollDay({ day: '2026-11-29', availableKinds: [] }), []);
});

// ---------------------------------------------------------------- 时间闸门

test('drawable：无 when 全天可抽、days 命中、before 左闭右开、非法 when 放行', () => {
  const wed = { weekday: 3, minutes: 10 * 60 };
  assert.equal(drawable({ id: 'x' }, wed), true, '没有 when 应全天可抽');

  const weekend = { when: { days: [6, 0] } };
  assert.equal(drawable(weekend, { weekday: 6, minutes: 0 }), true, '周六 00:00 应可抽');
  assert.equal(drawable(weekend, { weekday: 0, minutes: 1439 }), true, '周日 23:59 应可抽');
  assert.equal(drawable(weekend, wed), false, '周三不该过 days 闸');

  const am = { when: { before: '12:00' } };
  assert.equal(drawable(am, { weekday: 3, minutes: 11 * 60 + 59 }), true, '11:59 应可抽');
  assert.equal(drawable(am, { weekday: 3, minutes: 12 * 60 }), false, '12:00 整不该可抽');
  assert.equal(drawable(am, { weekday: 3, minutes: 0 }), true, '00:00 应可抽');

  const combo = { when: { days: [6, 0], before: '24:00' } };
  assert.equal(drawable(combo, { weekday: 6, minutes: 1439 }), true, '组合条件命中应可抽');
  assert.equal(drawable(combo, { weekday: 4, minutes: 10 * 60 }), false, '组合条件任一条不命中即不可抽');

  // 形状不合法一律放行：宁可多抽，不要静默消池
  for (const when of [
    'nope',
    [],
    { days: [9] },
    { days: '6' },
    { days: [] },
    { before: '25:00' },
    { before: 12 },
  ]) {
    assert.equal(drawable({ when }, wed), true, '非法 when 应放行：' + JSON.stringify(when));
  }
  // 判不了也不拦：at 缺失 / 越界
  assert.equal(drawable(weekend, undefined), true, '没有 at 应放行');
  assert.equal(drawable(weekend, { weekday: 7, minutes: 0 }), true, 'weekday 越界应放行');
  assert.equal(drawable(weekend, { weekday: 3, minutes: 1440 }), true, 'minutes 越界应放行');
});

test('时间闸门：周三 200 天一次都不出 q_weekend；周六/周日会出现', () => {
  for (let i = 0; i < 200; i += 1) {
    const day = dayKey(i);
    const list = rollDay({ day, at: { weekday: 3, minutes: 10 * 60 } });
    assert.equal(list.length, 3, `周三应能抽满三张：${day}`);
    assert.deepEqual(list.map((q) => q.dim), ['body', 'rhythm', 'focus'], day);
    assert.ok(!list.some((q) => q.id === 'q_weekend'), `${day} 周三抽到了 q_weekend`);
  }

  // 周末两天都可能出现（多给几天，避免“确定性种子刚好一次没中”的假绿/假红）
  let sat = 0;
  let sun = 0;
  for (let i = 0; i < 400; i += 1) {
    const day = dayKey(i);
    const wd = weekdayOfDay(day);
    if (wd !== 6 && wd !== 0) continue;
    const list = rollDay({ day, at: { weekday: wd, minutes: 10 * 60 } });
    if (list.some((q) => q.id === 'q_weekend')) {
      if (wd === 6) sat += 1;
      else sun += 1;
    }
  }
  assert.ok(sat > 0, '400 天里周六一次都没抽到 q_weekend');
  assert.ok(sun > 0, '400 天里周日一次都没抽到 q_weekend');
});

test('时间闸门：15:00 抽 200 天，q_am 零出现', () => {
  for (let i = 0; i < 200; i += 1) {
    const day = dayKey(i);
    const list = rollDay({ day, at: { weekday: weekdayOfDay(day), minutes: 15 * 60 } });
    assert.equal(list.length, 3, `15:00 应能抽满三张：${day}`);
    assert.ok(!list.some((q) => q.id === 'q_am'), `${day} 15:00 抽到了 q_am`);
  }
});

test('时间闸门：11:45 抽 200 天，q_am 零出现（11:59 抽到只剩 1 分钟，跑不完一轮）', () => {
  for (let i = 0; i < 200; i += 1) {
    const day = dayKey(i);
    const list = rollDay({ day, at: { weekday: weekdayOfDay(day), minutes: 11 * 60 + 45 } });
    assert.equal(list.length, 3, `11:45 应能抽满三张：${day}`);
    assert.ok(!list.some((q) => q.id === 'q_am'), `${day} 11:45 抽到了 q_am`);
  }
});

test('时间闸门：23:30 抽不到睡眠/跑一轮类；三张仍抽满（focus 位按兜底落到 body）', () => {
  const at = { weekday: 3, minutes: 23 * 60 + 30 };
  const BANNED = ['q_sleep_early', 'q_round1', 'q_round2', 'q_nogiveup', 'q_nopause', 'q_standup', 'q_slow', 'q_am'];

  for (let i = 0; i < 200; i += 1) {
    const day = dayKey(i);
    const list = rollDay({ day, at });
    assert.equal(list.length, 3, `23:30 应能抽满三张：${day}`);
    assert.ok(list.every((q) => q && q.id), `23:30 出现了 null 位：${day}`);
    for (const q of list) {
      assert.ok(!BANNED.includes(q.id), `${day} 23:30 抽到了 ${q.id}`);
    }
    // 23:30 之后 focus 维度的 5 张全部带 when，兜底池里也没有“没加 when 的 focus 题”，
    // 所以第三张按既有 fallback 链落到 body：body / rhythm / body。
    assert.deepEqual(list.map((q) => q.dim), ['body', 'rhythm', 'body'], day);
  }

  // 这条断言说明“23:30 时三个维度都非空”本身做不到：focus 没有任何可抽项。
  assert.equal(
    QUEST_POOL.filter((q) => q.dim === 'focus' && drawable(q, at)).length,
    0,
    '23:30 不该还有可抽的 focus 题（若有，说明 when 表跟测试假设不一致）',
  );
  // 但 body / rhythm 仍有可抽项，所以三张不会缺
  assert.ok(QUEST_POOL.some((q) => q.dim === 'body' && drawable(q, at)));
  assert.ok(QUEST_POOL.some((q) => q.dim === 'rhythm' && drawable(q, at)));
});

test('时间闸门：08:00 各时间窗纸条都可能出现（闸门不是把池子关死）', () => {
  const must = [
    'q_weekend', 'q_am', 'q_lunch', 'q_dinner', 'q_sleep_early', 'q_off_work',
    'q_round1', 'q_round2', 'q_nogiveup', 'q_nopause', 'q_standup', 'q_slow',
  ];
  const seen = new Set();
  for (let i = 0; i < 400; i += 1) {
    const day = dayKey(i);
    const list = rollDay({ day, at: { weekday: weekdayOfDay(day), minutes: 8 * 60 } });
    for (const q of list) seen.add(q.id);
  }
  for (const id of must) assert.ok(seen.has(id), `400 天里 08:00 一次都没抽到 ${id}`);
});

test('时间闸门：截止题/单轮题留够 25 分钟；两轮题留够 50 分钟', () => {
  const at = (h, m) => ({ weekday: 3, minutes: h * 60 + m });
  assert.equal(drawable(byId('q_sleep_early'), at(22, 29)), true);
  assert.equal(drawable(byId('q_sleep_early'), at(22, 30)), false, '22:30 后不再抽 23:00 截止的单轮题');
  assert.equal(drawable(byId('q_off_work'), at(17, 59)), true);
  assert.equal(drawable(byId('q_off_work'), at(18, 0)), false, '18:00 后不再抽 18:30 截止的单轮题');
  assert.equal(drawable(byId('q_round2'), at(21, 29)), true);
  assert.equal(drawable(byId('q_round2'), at(21, 30)), false, '21:30 后不再抽两轮题');
  for (const id of ['q_round1', 'q_nogiveup', 'q_nopause', 'q_standup', 'q_slow']) {
    assert.equal(drawable(byId(id), at(22, 29)), true, id + ' 22:29 仍可抽');
    assert.equal(drawable(byId(id), at(22, 30)), false, id + ' 22:30 后不抽（25 分钟跑不完）');
  }
});

test('时间闸门：不传 at 时与改动前逐日 deepEqual（默认不按时间过滤）', () => {
  // 改动前（未加 when / 未加 at 参数）跑出来的 14 天结果，逐日快照。
  // 不传 at 时时间闸门必须整个关闭，抽签结果与改动前逐字一致。
  const LEGACY_NO_AT = [
    ['2026-10-01', [['q_drag', 'body', '把我拖到角落', 'common', 1, { kind: 'flag', on: 'pet.drag' }], ['q_slow', 'rhythm', '换个番茄钟时长', 'common', 1, { kind: 'derived', rule: 'not25' }], ['q_round2', 'focus', '陪我跑完两轮番茄钟', 'rare', 2, { kind: 'counter', on: 'focus.complete', need: 2 }]]],
    ['2026-10-02', [['q_feed', 'body', '喂我一口', 'common', 1, { kind: 'counter', on: 'feed', need: 1 }], ['q_standup', 'rhythm', '跑完一轮番茄钟，起来走走', 'rare', 1, { kind: 'derived', rule: 'standup' }], ['q_round2', 'focus', '陪我跑完两轮番茄钟', 'rare', 2, { kind: 'counter', on: 'focus.complete', need: 2 }]]],
    ['2026-10-03', [['q_drag', 'body', '把我拖到角落', 'common', 1, { kind: 'flag', on: 'pet.drag' }], ['q_slow', 'rhythm', '换个番茄钟时长', 'common', 1, { kind: 'derived', rule: 'not25' }], ['q_nopause', 'focus', '跑完一轮番茄钟，中途不暂停', 'common', 1, { kind: 'derived', rule: 'nopause' }]]],
    ['2026-10-04', [['q_touch', 'body', '点我五下', 'common', 5, { kind: 'counter', on: 'pet.click', need: 5 }], ['q_dinner', 'rhythm', '晚上离开电脑吃个饭', 'rare', 1, { kind: 'derived', rule: 'dinner' }], ['q_nopause', 'focus', '跑完一轮番茄钟，中途不暂停', 'common', 1, { kind: 'derived', rule: 'nopause' }]]],
    ['2026-10-05', [['q_pin', 'body', '把我钉在桌上', 'common', 1, { kind: 'flag', on: 'panel.pin' }], ['q_sleep_early', 'rhythm', '23:00 前跑完一轮番茄钟', 'rare', 1, { kind: 'window', on: 'focus.complete', from: '06:00', to: '23:00', need: 1 }], ['q_nogiveup', 'focus', '今天不点放弃，跑完一轮番茄钟', 'ticket', 1, { kind: 'derived', rule: 'nogiveup' }]]],
    ['2026-10-06', [['q_look', 'body', '打开食堂看一眼', 'common', 1, { kind: 'flag', on: 'panel.open', match: { which: 'canteen' } }], ['q_dinner', 'rhythm', '晚上离开电脑吃个饭', 'rare', 1, { kind: 'derived', rule: 'dinner' }], ['q_am', 'focus', '上午跑完一轮番茄钟', 'rare', 1, { kind: 'window', on: 'focus.complete', from: '06:00', to: '12:00', need: 1 }]]],
    ['2026-10-07', [['q_triple', 'body', '连戳我三下', 'common', 3, { kind: 'counter', on: 'pet.poke', need: 3 }], ['q_water', 'rhythm', '起来三次，顺便喝水', 'common', 1, { kind: 'derived', rule: 'away3' }], ['q_round2', 'focus', '陪我跑完两轮番茄钟', 'rare', 2, { kind: 'counter', on: 'focus.complete', need: 2 }]]],
    ['2026-10-08', [['q_feed', 'body', '喂我一口', 'common', 1, { kind: 'counter', on: 'feed', need: 1 }], ['q_off_work', 'rhythm', '18:30 前跑完一轮番茄钟', 'ticket', 1, { kind: 'window', on: 'focus.complete', from: '06:00', to: '18:30', need: 1 }], ['q_round2', 'focus', '陪我跑完两轮番茄钟', 'rare', 2, { kind: 'counter', on: 'focus.complete', need: 2 }]]],
    ['2026-10-09', [['q_look', 'body', '打开食堂看一眼', 'common', 1, { kind: 'flag', on: 'panel.open', match: { which: 'canteen' } }], ['q_sleep_early', 'rhythm', '23:00 前跑完一轮番茄钟', 'rare', 1, { kind: 'window', on: 'focus.complete', from: '06:00', to: '23:00', need: 1 }], ['q_round1', 'focus', '陪我跑完一轮番茄钟', 'rare', 1, { kind: 'counter', on: 'focus.complete', need: 1 }]]],
    ['2026-10-10', [['q_triple', 'body', '连戳我三下', 'common', 3, { kind: 'counter', on: 'pet.poke', need: 3 }], ['q_standup', 'rhythm', '跑完一轮番茄钟，起来走走', 'rare', 1, { kind: 'derived', rule: 'standup' }], ['q_round2', 'focus', '陪我跑完两轮番茄钟', 'rare', 2, { kind: 'counter', on: 'focus.complete', need: 2 }]]],
    ['2026-10-11', [['q_triple', 'body', '连戳我三下', 'common', 3, { kind: 'counter', on: 'pet.poke', need: 3 }], ['q_lunch', 'rhythm', '中午离开电脑吃个饭', 'rare', 1, { kind: 'derived', rule: 'lunch' }], ['q_nogiveup', 'focus', '今天不点放弃，跑完一轮番茄钟', 'ticket', 1, { kind: 'derived', rule: 'nogiveup' }]]],
    ['2026-10-12', [['q_look', 'body', '打开食堂看一眼', 'common', 1, { kind: 'flag', on: 'panel.open', match: { which: 'canteen' } }], ['q_off_work', 'rhythm', '18:30 前跑完一轮番茄钟', 'ticket', 1, { kind: 'window', on: 'focus.complete', from: '06:00', to: '18:30', need: 1 }], ['q_am', 'focus', '上午跑完一轮番茄钟', 'rare', 1, { kind: 'window', on: 'focus.complete', from: '06:00', to: '12:00', need: 1 }]]],
    ['2026-10-13', [['q_pin', 'body', '把我钉在桌上', 'common', 1, { kind: 'flag', on: 'panel.pin' }], ['q_sleep_early', 'rhythm', '23:00 前跑完一轮番茄钟', 'rare', 1, { kind: 'window', on: 'focus.complete', from: '06:00', to: '23:00', need: 1 }], ['q_round2', 'focus', '陪我跑完两轮番茄钟', 'rare', 2, { kind: 'counter', on: 'focus.complete', need: 2 }]]],
    ['2026-10-14', [['q_drag', 'body', '把我拖到角落', 'common', 1, { kind: 'flag', on: 'pet.drag' }], ['q_slow', 'rhythm', '换个番茄钟时长', 'common', 1, { kind: 'derived', rule: 'not25' }], ['q_am', 'focus', '上午跑完一轮番茄钟', 'rare', 1, { kind: 'window', on: 'focus.complete', from: '06:00', to: '12:00', need: 1 }]]],
  ];

  for (const [day, expected] of LEGACY_NO_AT) {
    const got = rollDay({ day }).map((q) => [q.id, q.dim, q.text, q.reward, q.need, q.goal]);
    assert.deepEqual(got, expected, `${day} 不传 at 时抽签结果变了`);
  }
});

test('冷启动补偿：某张 30 天没出现时，被抽中的概率 ≥ 基线 1.5 倍', () => {
  const target = 'q_wheel';   // body 池里唯一的 weight 0.8，便于观察权重变化
  let base = 0;
  let boosted = 0;

  for (let i = 0; i < 200; i += 1) {
    const day = dayKey(i);
    const seenToday = {};
    const seenCold = {};
    for (const q of QUEST_POOL) {
      seenToday[q.id] = day;
      seenCold[q.id] = day;
    }
    // 基线：今天刚见过（gap 0 → ×1）
    seenToday[target] = day;
    // 补偿：30 天没见（10 天起提权、每 5 天 +1、最多 ×4 → gap 30 得 ×4）
    seenCold[target] = dayKey(i - 30);

    if (rollDay({ day, lastSeen: seenToday }).some((q) => q.id === target)) base += 1;
    if (rollDay({ day, lastSeen: seenCold }).some((q) => q.id === target)) boosted += 1;
  }

  assert.ok(base > 0, '基线样本太少，测试本身失效');
  assert.ok(
    boosted >= base * 1.5,
    `冷启动补偿不足：base=${base} boosted=${boosted} ratio=${(boosted / base).toFixed(2)}`,
  );
});

// ---------------------------------------------------------------- 增量判定

test('applyEvent：同 seq 重复投递，prog 只 +1', () => {
  const list = [counterQuest({ need: 3, goal: { kind: 'counter', on: 'pet.click', need: 3 } })];
  const event = { k: 'pet.click', t: T, v: { n: 1 } };

  const first = applyEvent(list, event, { seq: 42 });
  assert.equal(first.list[0].prog, 1);
  assert.equal(first.list[0].meta.lastSeq, 42);
  assert.deepEqual(first.completed, []);

  const again = applyEvent(first.list, event, { seq: 42 });
  assert.equal(again.list[0].prog, 1, '同一 seq 不得重复加');
  assert.deepEqual(again.completed, []);

  const next = applyEvent(again.list, event, { seq: 43 });
  assert.equal(next.list[0].prog, 2, '新 seq 应该继续加');
});

test('applyEvent：counter 封顶、达成写 doneAt、返回完成的 id；不改入参', () => {
  const list = [counterQuest()];
  const snapshot = JSON.stringify(list);
  const r = applyEvent(list, { k: 'pet.click', t: T, v: { n: 99 } }, { seq: 1 });

  assert.equal(r.list[0].prog, 5);
  assert.equal(r.list[0].doneAt, T);
  assert.deepEqual(r.completed, ['q_touch']);
  assert.equal(list[0].prog, 0, '入参不能被改');
  assert.equal(JSON.stringify(list), snapshot);
});

test('applyEvent：flag 类设 1；不匹配的事件 / 派生类不碰', () => {
  const flag = {
    id: 'q_drag',
    dim: 'body',
    need: 1,
    prog: 0,
    doneAt: 0,
    claimedAt: 0,
    meta: {},
    goal: { kind: 'flag', on: 'pet.drag' },
  };
  const derived = derivedQuest('q_standup');

  const r = applyEvent([flag, derived], { k: 'pet.drag', t: T }, { seq: 3 });
  assert.equal(r.list[0].prog, 1);
  assert.equal(r.list[0].doneAt, T);
  assert.deepEqual(r.completed, ['q_drag']);
  assert.equal(r.list[1].prog, 0, '派生型不落盘');

  const miss = applyEvent([flag], { k: 'feed', t: T }, { seq: 4 });
  assert.equal(miss.list[0].prog, 0);
  assert.deepEqual(miss.completed, []);
});

test('applyEvent：q_exchange / q_greet / q_look 命中真实事件', () => {
  const cases = [
    ['q_exchange', 'exchange', undefined],
    ['q_greet', 'pet.click', undefined],
    ['q_look', 'panel.open', { which: 'canteen' }],
  ];
  for (const [id, kind, value] of cases) {
    const r = applyEvent([questFromCatalog(id)], { k: kind, t: T, v: value }, { seq: 7 });
    assert.equal(r.list[0].prog, 1, id);
    assert.equal(r.list[0].doneAt, T, id);
    assert.deepEqual(r.completed, [id], id);
  }
});

// ---------------------------------------------------------------- 领取

test('applyEvent：goal.match 按事件负载过滤（q_look 只认食堂面板）', () => {
  const wrong = applyEvent([questFromCatalog('q_look')], { k: 'panel.open', t: T, v: { which: 'pomodoro' } }, { seq: 1 });
  assert.equal(wrong.list[0].prog, 0);
  assert.equal(wrong.list[0].doneAt, 0);
  assert.deepEqual(wrong.completed, []);
  assert.equal(wrong.list[0].meta.lastSeq, undefined, '不匹配的 seq 不应消耗');

  const right = applyEvent(wrong.list, { k: 'panel.open', t: T, v: { which: 'canteen' } }, { seq: 2 });
  assert.equal(right.list[0].prog, 1);
  assert.equal(right.list[0].doneAt, T);
  assert.deepEqual(right.completed, ['q_look']);

  const noValue = applyEvent([questFromCatalog('q_look')], { k: 'panel.open', t: T }, { seq: 1 });
  assert.equal(noValue.list[0].prog, 0, 'match 缺字段按不匹配处理');
  assert.equal(noValue.list[0].doneAt, 0);

  // 不带 match 的纸条行为不变
  const wheel = applyEvent([questFromCatalog('q_wheel')], { k: 'wheel', t: T, v: { which: 'whatever' } }, { seq: 1 });
  assert.equal(wheel.list[0].prog, 1);
  assert.equal(wheel.list[0].doneAt, T);
  assert.deepEqual(wheel.completed, ['q_wheel']);
});

test('claim：成功 / claimed / not-done 三种返回值，重复领取不改 claimedAt', () => {
  const done = counterQuest({ id: 'q_round1', dim: 'focus', reward: 'rare', need: 1, prog: 1, doneAt: T, claimedAt: 0 });
  const list = [done];

  const ok = claim(list, 'q_round1', { now: NOW });
  assert.equal(ok.ok, true);
  assert.equal(ok.reason, 'ok');
  assert.equal(ok.quest.claimedAt, NOW);
  assert.equal(ok.quest.reward, 'rare', '成功领取要带回 reward 供发奖');
  assert.equal(ok.list[0].claimedAt, NOW);
  assert.equal(list[0].claimedAt, 0, '入参不能被改');

  const again = claim(ok.list, 'q_round1', { now: NOW + 1000 });
  assert.equal(again.ok, false);
  assert.equal(again.reason, 'claimed');
  assert.equal(again.list[0].claimedAt, NOW, '重复领取不得刷新 claimedAt');

  const notDone = claim([counterQuest({ id: 'q_round2', need: 2, prog: 1 })], 'q_round2', { now: NOW });
  assert.equal(notDone.ok, false);
  assert.equal(notDone.reason, 'not-done');
  assert.equal(notDone.list[0].claimedAt, 0);

  const unknown = claim(list, 'q_nope', { now: NOW });
  assert.equal(unknown.ok, false);
  assert.equal(unknown.reason, 'unknown');
});

// ---------------------------------------------------------------- 结算

test('carryOver：只补发 done 未领的，其它不动', () => {
  const base = (id, over) => counterQuest({ id, need: 1, prog: 1, ...over });
  const list = [
    base('q_a', { doneAt: T, claimedAt: 0 }),
    base('q_b', { doneAt: T, claimedAt: 100 }),
    base('q_c', { prog: 0, doneAt: 0, claimedAt: 0 }),
  ];

  const r = carryOver(list, { now: NOW });
  assert.deepEqual(r.carried, ['q_a']);
  assert.equal(r.list[0].claimedAt, NOW);
  assert.equal(r.list[1].claimedAt, 100);
  assert.equal(r.list[2].claimedAt, 0);
  assert.equal(list[0].claimedAt, 0, '入参不能被改');

  const empty = carryOver([], { now: NOW });
  assert.deepEqual(empty.carried, []);
});

test('allDoneState：三张都领才发，allDoneAt 只写一次', () => {
  const claimed = (id) => counterQuest({ id, claimedAt: 10 });
  const full = [claimed('q_a'), claimed('q_b'), claimed('q_c')];

  const first = allDoneState(full, 0, { now: NOW });
  assert.deepEqual(first, { allDoneAt: NOW, justDone: true });

  const second = allDoneState(full, first.allDoneAt, { now: NOW + 5000 });
  assert.deepEqual(second, { allDoneAt: NOW, justDone: false });

  const partial = allDoneState([claimed('q_a'), claimed('q_b'), counterQuest({ id: 'q_c' })], 0, { now: NOW });
  assert.deepEqual(partial, { allDoneAt: 0, justDone: false });

  const empty = allDoneState([], 0, { now: NOW });
  assert.deepEqual(empty, { allDoneAt: 0, justDone: false });
});

test('nextDayNeeded：同一天不重抽，跨天重抽，时间回拨不重抽', () => {
  assert.equal(nextDayNeeded('', '2026-11-29'), true);
  assert.equal(nextDayNeeded('2026-11-28', '2026-11-29'), true);
  assert.equal(nextDayNeeded('2026-11-29', '2026-11-29'), false);
  assert.equal(nextDayNeeded('2026-11-30', '2026-11-29'), false);
});

// ---------------------------------------------------------------- 派生规则

test('deriveProgress standup：完成过一轮 + 有过离席', () => {
  const day = '2026-10-05';
  const hit = deriveProgress(derivedQuest('q_standup'), {
    day,
    days: { [day]: { rounds: 1, awayGaps: [12] } },
    events: [],
  });
  assert.deepEqual(hit, { prog: 1, need: 1, closable: true });

  const miss = deriveProgress(derivedQuest('q_standup'), {
    day,
    days: { [day]: { rounds: 1, awayGaps: [] } },
    events: [],
  });
  assert.deepEqual(miss, { prog: 0, need: 1, closable: false });
});

test('deriveProgress weekend：周六/周日有任意活动才算', () => {
  const saturday = '2026-10-03';
  const monday = '2026-10-05';
  const events = [{ k: 'app.open', t: localAt(saturday, 10, 0) }];

  assert.deepEqual(
    deriveProgress(derivedQuest('q_weekend'), { day: saturday, days: {}, events }),
    { prog: 1, need: 1, closable: true },
  );
  assert.deepEqual(
    deriveProgress(derivedQuest('q_weekend'), { day: monday, days: {}, events: [{ k: 'app.open', t: localAt(monday, 10, 0) }] }),
    { prog: 0, need: 1, closable: false },
  );
});

test('deriveProgress nogiveup：有一轮且零弃权', () => {
  const day = '2026-10-05';
  assert.deepEqual(
    deriveProgress(derivedQuest('q_nogiveup'), { day, days: { [day]: { rounds: 1, abandons: 0 } }, events: [] }),
    { prog: 1, need: 1, closable: true },
  );
  assert.deepEqual(
    deriveProgress(derivedQuest('q_nogiveup'), { day, days: { [day]: { rounds: 1, abandons: 1 } }, events: [] }),
    { prog: 0, need: 1, closable: false },
  );
});

test('deriveProgress away3：离席 ≥3 段', () => {
  const day = '2026-10-05';
  assert.deepEqual(
    deriveProgress(derivedQuest('q_water'), { day, days: { [day]: { awayGaps: [11, 13, 25] } }, events: [] }),
    { prog: 1, need: 1, closable: true },
  );
  assert.deepEqual(
    deriveProgress(derivedQuest('q_water'), { day, days: { [day]: { awayGaps: [11] } }, events: [] }),
    { prog: 0, need: 1, closable: false },
  );
});

test('deriveProgress not25：当日任意一轮 focus.complete 的 v.sec !== 1500', () => {
  const day = '2026-10-05';
  const q = derivedQuest('q_slow');
  const at = localAt(day, 10, 0);

  assert.deepEqual(
    deriveProgress(q, { day, days: {}, events: [{ k: 'focus.complete', t: at, v: { sec: 1800 } }] }),
    { prog: 1, need: 1, closable: true },
  );
  assert.deepEqual(
    deriveProgress(q, { day, days: {}, events: [{ k: 'focus.complete', t: at, v: { sec: 1500 } }] }),
    { prog: 0, need: 1, closable: false },
  );
});

test('deriveProgress nopause：start→complete 之间无 pause；缺配对 start 不可判', () => {
  const day = '2026-10-05';
  const q = derivedQuest('q_nopause');
  const start = localAt(day, 10, 0);
  const end = localAt(day, 10, 25);

  const clean = deriveProgress(q, {
    day,
    events: [
      { k: 'focus.start', t: start },
      { k: 'focus.complete', t: end, v: { sec: 1500 } },
    ],
  });
  assert.deepEqual(clean, { prog: 1, need: 1, closable: true });

  const paused = deriveProgress(q, {
    day,
    events: [
      { k: 'focus.start', t: start },
      { k: 'focus.pause', t: localAt(day, 10, 10) },
      { k: 'focus.complete', t: end, v: { sec: 1500 } },
    ],
  });
  assert.deepEqual(paused, { prog: 0, need: 1, closable: false });

  const orphan = deriveProgress(q, { day, events: [{ k: 'focus.complete', t: end }] });
  assert.deepEqual(orphan, { prog: 0, need: 1, closable: false }, '缺配对 focus.start → 不可判');

  // 多轮里只要有一轮干净就算
  const secondRoundClean = deriveProgress(q, {
    day,
    events: [
      { k: 'focus.start', t: start },
      { k: 'focus.pause', t: localAt(day, 10, 10) },
      { k: 'focus.complete', t: end },
      { k: 'focus.start', t: localAt(day, 11, 0) },
      { k: 'focus.complete', t: localAt(day, 11, 25) },
    ],
  });
  assert.deepEqual(secondRoundClean, { prog: 1, need: 1, closable: true });
});

test('deriveProgress lunch：11:30–13:30 内 ≥20 分钟离席（hide→open）', () => {
  const day = '2026-10-05';
  const q = derivedQuest('q_lunch');
  const after = localAt(day, 14, 0);

  const hit = deriveProgress(q, {
    day,
    now: after,
    events: [
      { k: 'app.hide', t: localAt(day, 12, 0) },
      { k: 'app.open', t: localAt(day, 12, 30) },
    ],
  });
  assert.deepEqual(hit, { prog: 1, need: 1, closable: true });

  const short = deriveProgress(q, {
    day,
    now: after,
    events: [
      { k: 'app.hide', t: localAt(day, 12, 0) },
      { k: 'app.open', t: localAt(day, 12, 10) },
    ],
  });
  assert.deepEqual(short, { prog: 0, need: 1, closable: true }, '窗口结束后可判没吃到');

  const pending = deriveProgress(q, {
    day,
    now: localAt(day, 12, 10),
    events: [{ k: 'app.hide', t: localAt(day, 12, 0) }],
  });
  assert.deepEqual(pending, { prog: 0, need: 1, closable: false }, '窗口未结束、还没满 20 分钟');

  // 窗口内没有 app.open：从 hide 算到窗口结束
  const noOpen = deriveProgress(q, {
    day,
    now: after,
    events: [{ k: 'app.hide', t: localAt(day, 12, 45) }],
  });
  assert.deepEqual(noOpen, { prog: 1, need: 1, closable: true });
});

test('deriveProgress lunch：离席按与窗口的重叠时长裁剪', () => {
  const day = '2026-10-05';
  const q = derivedQuest('q_lunch');
  const after = localAt(day, 14, 0);

  // 09:00 离开 → 11:35 回：只重叠 5 分钟，不算
  const beforeWindow = deriveProgress(q, {
    day,
    now: after,
    events: [
      { k: 'app.hide', t: localAt(day, 9, 0) },
      { k: 'app.open', t: localAt(day, 11, 35) },
    ],
  });
  assert.deepEqual(beforeWindow, { prog: 0, need: 1, closable: true });

  // 11:40 离开 → 12:05 回：重叠 25 分钟，算
  const inside = deriveProgress(q, {
    day,
    now: after,
    events: [
      { k: 'app.hide', t: localAt(day, 11, 40) },
      { k: 'app.open', t: localAt(day, 12, 5) },
    ],
  });
  assert.deepEqual(inside, { prog: 1, need: 1, closable: true });

  // 09:00 离开 → 13:10 回：整个饭点都不在，算
  const whole = deriveProgress(q, {
    day,
    now: after,
    events: [
      { k: 'app.hide', t: localAt(day, 9, 0) },
      { k: 'app.open', t: localAt(day, 13, 10) },
    ],
  });
  assert.deepEqual(whole, { prog: 1, need: 1, closable: true });
});

test('deriveProgress lunch：没有 app.hide 时用相邻事件对补隐式离席', () => {
  const day = '2026-10-05';
  const q = derivedQuest('q_lunch');
  const after = localAt(day, 14, 0);

  // 11:40 最后一条事件，11:45 关浏览器，12:20 重新打开 app.open
  const implicit = deriveProgress(q, {
    day,
    now: after,
    events: [
      { k: 'pet.click', t: localAt(day, 11, 40) },
      { k: 'app.open', t: localAt(day, 12, 20) },
    ],
  });
  assert.deepEqual(implicit, { prog: 1, need: 1, closable: true });

  // 反例：相邻对 a 是 focus.*（专注中没事件），不算隐式离席
  const focusBlocked = deriveProgress(q, {
    day,
    now: after,
    events: [
      { k: 'focus.start', t: localAt(day, 11, 0) },
      { k: 'focus.complete', t: localAt(day, 11, 50) },
      { k: 'app.open', t: localAt(day, 12, 20) },
    ],
  });
  assert.deepEqual(focusBlocked, { prog: 0, need: 1, closable: true });
});

test('deriveProgress dinner：18:00–19:30 用同一套离席规则', () => {
  const day = '2026-10-05';
  const q = derivedQuest('q_dinner');
  const after = localAt(day, 20, 0);

  const hit = deriveProgress(q, {
    day,
    now: after,
    events: [
      { k: 'app.hide', t: localAt(day, 18, 30) },
      { k: 'app.open', t: localAt(day, 19, 0) },
    ],
  });
  assert.deepEqual(hit, { prog: 1, need: 1, closable: true });

  // 午饭的离席不覆盖晚饭窗口
  const notDinner = deriveProgress(q, {
    day,
    now: after,
    events: [
      { k: 'app.hide', t: localAt(day, 12, 0) },
      { k: 'app.open', t: localAt(day, 12, 30) },
    ],
  });
  assert.deepEqual(notDinner, { prog: 0, need: 1, closable: true });
});

// ---------------------------------------------------------------- 窗口 / 末日

test('deriveProgress window（q_am）：06:00–12:00 才算上午，凌晨不算', () => {
  const day = '2026-10-05';
  const q = derivedQuest('q_am');

  assert.deepEqual(
    deriveProgress(q, { day, days: {}, events: [{ k: 'focus.complete', t: localAt(day, 9, 30) }] }),
    { prog: 1, need: 1, closable: true },
  );
  assert.deepEqual(
    deriveProgress(q, { day, days: {}, events: [{ k: 'focus.complete', t: localAt(day, 14, 0) }] }),
    { prog: 0, need: 1, closable: false },
  );
  // 凌晨 3 点完成一轮不算“上午”
  assert.deepEqual(
    deriveProgress(q, { day, days: {}, events: [{ k: 'focus.complete', t: localAt(day, 3, 0) }] }),
    { prog: 0, need: 1, closable: false },
  );
  // 有 days[day].focusAt 时优先用它
  assert.deepEqual(
    deriveProgress(q, { day, days: { [day]: { focusAt: localAt(day, 8, 0) } }, events: [] }),
    { prog: 1, need: 1, closable: true },
  );
});

test('deriveProgress window（q_sleep_early / q_off_work）：截止前跑完立刻可领，不再等跨夜', () => {
  const day = '2026-10-05';
  const early = derivedQuest('q_sleep_early');   // 06:00–23:00 完成一轮
  const offWork = derivedQuest('q_off_work');    // 06:00–18:30 完成一轮

  assert.deepEqual(
    deriveProgress(early, { day, now: localAt(day, 22, 0), events: [{ k: 'focus.complete', t: localAt(day, 21, 30) }] }),
    { prog: 1, need: 1, closable: true },
    '23:00 前跑完，当场就该能领取（不用熬到零点）',
  );
  assert.deepEqual(
    deriveProgress(offWork, { day, now: localAt(day, 18, 0), events: [{ k: 'focus.complete', t: localAt(day, 17, 30) }] }),
    { prog: 1, need: 1, closable: true },
    '18:30 前跑完，当场就该能领取',
  );
  assert.deepEqual(
    deriveProgress(early, { day, events: [{ k: 'focus.complete', t: localAt(day, 23, 1) }] }),
    { prog: 0, need: 1, closable: false },
    '过了 23:00 的那轮不算',
  );
  assert.deepEqual(
    deriveProgress(offWork, { day, events: [{ k: 'focus.complete', t: localAt(day, 18, 31) }] }),
    { prog: 0, need: 1, closable: false },
    '过了 18:30 的那轮不算',
  );
});

test('deriveProgress absence：窗口未结束不可判，结束后才判（通用能力，不再挂每日纸条）', () => {
  const day = '2026-10-03';
  const q = {
    id: 'q_absence_probe',
    need: 1,
    goal: { kind: 'absence', of: 'app.open', from: '23:00', to: '24:00' },
  };

  const before = deriveProgress(q, { day, now: localAt(day, 23, 30), events: [] });
  assert.deepEqual(before, { prog: 0, need: 1, closable: false }, '窗口内不能判');

  const clean = deriveProgress(q, { day, now: localAt('2026-10-04', 0, 30), events: [] });
  assert.deepEqual(clean, { prog: 1, need: 1, closable: true });

  const violated = deriveProgress(q, {
    day,
    now: localAt('2026-10-04', 0, 30),
    events: [{ k: 'app.open', t: localAt(day, 23, 30) }],
  });
  assert.deepEqual(violated, { prog: 0, need: 1, closable: true }, '窗口结束后判为没做到，但可结算');
});
