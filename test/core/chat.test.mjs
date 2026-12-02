import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MOVES, MAX_TURNS, MAX_MS,
  allowedMoves, pickMove, shouldClose, checkLine, domainOf, normalizeLine,
} from '../../core/chat.js';

/**
 * 固定种子的 LCG：测试要的是"可复现的随机"。
 * 用 Math.random 会让频率断言偶发变红——这里必须注入。
 */
function lcg(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** 用同一随机源抽 n 次，数每个动作出现多少次。 */
function tally(ctx, n = 1000, seed = 20261129) {
  const rand = lcg(seed);
  const out = {};
  for (let i = 0; i < n; i += 1) {
    const move = pickMove(ctx, rand);
    out[move] = (out[move] || 0) + 1;
  }
  return out;
}

const sorted = (xs) => [...xs].sort();
const QUOTE = { userText: '飞沙堰把沙子甩出去' };

// ---------------------------------------------------------------- 契约与兜底
test('契约：11 个动作与预算常量', () => {
  assert.deepEqual(MOVES, ['probe', 'wonder', 'relate', 'tease', 'drift', 'dumb', 'comfort', 'sleepy', 'hungry', 'wrap', 'refuse']);
  assert.equal(MAX_TURNS, 4);
  assert.equal(MAX_MS, 10 * 60 * 1000);
});

test('缺省 ctx 一律有兜底，不抛异常', () => {
  assert.deepEqual(allowedMoves(undefined), ['probe', 'dumb', 'wonder']);
  assert.deepEqual(allowedMoves(null), ['probe', 'dumb', 'wonder']);
  assert.equal(typeof pickMove(null, () => 0), 'string');
  assert.deepEqual(shouldClose(null), { close: false });
  assert.deepEqual(checkLine('随便', {}), { ok: false, reason: 'no-quote' });
  assert.equal(domainOf(null), '');
  assert.equal(typeof pickMove({ turn: 0 }, () => 0.999), 'string');
});

test('11 个动作都可达：没有"允许但永远抽不到"的死动作', () => {
  const contexts = [
    { turn: 0, lastUserChars: 10 },   // probe / dumb / wonder
    { turn: 0, lastUserChars: 40 },   // wonder / relate / probe
    { turn: 1 },                      // relate / tease / drift / probe
    { turn: 2 },                      // wrap / relate / wonder
    { turn: 1, userTired: true },     // comfort / wrap / probe
    { turn: 1, shortTurns: 2 },       // wrap / sleepy
    { turn: 1, hour: 23 },            // + sleepy
    { turn: 1, mood: 'hungry' },      // + hungry / drift
    { turn: 1, teased: true },        // + refuse
  ];
  const seen = new Set(contexts.flatMap((ctx) => allowedMoves(ctx)));
  assert.deepEqual([...seen].sort(), [...MOVES].sort());
});

// ---------------------------------------------------------------- 1. 轮次预算
test('第 4 轮只剩 wrap：allowedMoves / pickMove 都收口', () => {
  assert.deepEqual(allowedMoves({ turn: MAX_TURNS }), ['wrap']);
  // 预算优先于一切状态：饿了累了被逗过，也都只能收场
  assert.deepEqual(allowedMoves({ turn: 5, hour: 23, mood: 'hungry', userTired: true, shortTurns: 3, teased: true }), ['wrap']);
  for (const r of [0, 0.4, 0.999]) {
    assert.equal(pickMove({ turn: MAX_TURNS }, () => r), 'wrap');
  }
});

test('第 1~3 轮的集合按文档给', () => {
  assert.deepEqual(allowedMoves({ turn: 0, lastUserChars: 10 }), ['probe', 'dumb', 'wonder']);
  assert.deepEqual(allowedMoves({ turn: 0, lastUserChars: 25 }), ['wonder', 'relate', 'probe']);
  assert.deepEqual(allowedMoves({ turn: 1 }), ['relate', 'tease', 'drift', 'probe']);
  assert.deepEqual(allowedMoves({ turn: 2 }), ['wrap', 'relate', 'wonder']);
});

// ---------------------------------------------------------------- 2. 深夜 sleepy
test('深夜：sleepy 排最前、权重 3，出现率至少是白天的 2 倍', () => {
  const day = { turn: 0, hour: 14, lastUserChars: 40 };
  const night = { turn: 0, hour: 23, lastUserChars: 40 };
  assert.equal(allowedMoves(night)[0], 'sleepy', '深夜 sleepy 要排到最前面');

  const daySleepy = tally(day).sleepy || 0;
  const nightTally = tally(night);
  const nightSleepy = nightTally.sleepy || 0;

  assert.ok(nightSleepy >= 2 * Math.max(1, daySleepy), `深夜 ${nightSleepy} vs 白天 ${daySleepy}`);
  // 权重 3 对 1：约占总数的 3/6，且比其它每个动作都多一倍以上
  assert.ok(nightSleepy >= 400 && nightSleepy <= 600, `sleepy 占比异常：${nightSleepy}/1000`);
  for (const [move, count] of Object.entries(nightTally)) {
    if (move === 'sleepy') continue;
    assert.ok(nightSleepy >= 2 * count, `sleepy 应比 ${move} 多：${nightSleepy} vs ${count}`);
  }
});

// ---------------------------------------------------------------- 3. 你说累了
test('你说累了：只给 comfort/wrap/probe，深夜也不许 tease', () => {
  const contexts = [
    { turn: 1, userTired: true },
    { turn: 1, userTired: true, hour: 23 },
    { turn: 2, userTired: true, hour: 2, mood: 'hungry' },
    { turn: 1, userTired: true, teased: true },
  ];
  for (const ctx of contexts) {
    const moves = allowedMoves(ctx);
    assert.ok(!moves.includes('tease'), `不该出 tease：${JSON.stringify(ctx)} → ${moves}`);
    // 累了连 refuse 都不许：被逗过也不追加（耍赖是冒犯），严格只有这三个
    assert.deepEqual(sorted(moves), ['comfort', 'probe', 'wrap']);
  }
});

test('你说累了：teased 也不追加 refuse，累了就安静收场', () => {
  assert.ok(!allowedMoves({ turn: 1, userTired: true, teased: true }).includes('refuse'));
  const t = tally({ turn: 1, userTired: true, teased: true });
  assert.equal(t.refuse || 0, 0);
  // 没累的时候仍然会耍赖，限制只作用在 userTired 上
  assert.ok(allowedMoves({ turn: 1, teased: true }).includes('refuse'));
});

// ---------------------------------------------------------------- 4. 连续敷衍
test('连续两轮 <8 字：只允许 wrap/sleepy', () => {
  assert.deepEqual(sorted(allowedMoves({ turn: 1, shortTurns: 2, lastUserChars: 3 })), ['sleepy', 'wrap']);
  const t = tally({ turn: 1, shortTurns: 2 });
  assert.deepEqual(sorted(Object.keys(t)), ['sleepy', 'wrap']);
});

test('优先级：预算 > 敷衍 > 累了 > 深夜 > 饿', () => {
  assert.deepEqual(allowedMoves({ turn: 4, shortTurns: 2 }), ['wrap']);
  assert.deepEqual(sorted(allowedMoves({ turn: 1, shortTurns: 2, userTired: true })), ['sleepy', 'wrap']);
  // 累了压过深夜：不许 sleepy，也不许 tease
  assert.deepEqual(sorted(allowedMoves({ turn: 1, hour: 23, userTired: true })), ['comfort', 'probe', 'wrap']);
});

// ---------------------------------------------------------------- 5. 饿 / 渴
test('饿/渴：hungry、drift 进允许集合，抽样出现率高于基线', () => {
  const ctxHungry = { turn: 1, hour: 14, mood: 'hungry' };
  const moves = allowedMoves(ctxHungry);
  assert.ok(moves.includes('hungry'));
  assert.ok(moves.includes('drift'));
  assert.ok(allowedMoves({ turn: 1, mood: 'thirsty' }).includes('hungry'), '渴了走同一条规则');
  // turn=1 基础集合本身含 drift，加权后不能出现重复候选
  assert.equal(moves.filter((m) => m === 'drift').length, 1);

  const base = tally({ turn: 1, hour: 14, mood: 'ok' });
  const hungry = tally(ctxHungry);
  assert.equal(base.hungry || 0, 0);
  assert.ok((hungry.hungry || 0) > 250, `hungry 出现 ${hungry.hungry}/1000`);
  assert.ok((hungry.drift || 0) > 250, `drift 出现 ${hungry.drift}/1000`);
  assert.ok((hungry.hungry || 0) > 2 * (base.hungry || 0));
});

// ---------------------------------------------------------------- 5.5 好饱（变懒）
test('好饱变懒：从第 0 轮就允许 wrap，权重 2', () => {
  const fullTurn0 = allowedMoves({ turn: 0, lastUserChars: 10, mood: 'full' });
  assert.ok(fullTurn0.includes('wrap'), '好饱时第 0 轮就许收场');
  assert.deepEqual(sorted(fullTurn0), ['dumb', 'probe', 'wonder', 'wrap']);
  // 深夜 + 好饱：sleepy 仍排最前，wrap 也要在
  const fullNight = allowedMoves({ turn: 0, lastUserChars: 40, hour: 23, mood: 'full' });
  assert.equal(fullNight[0], 'sleepy');
  assert.ok(fullNight.includes('wrap'));
  // 第 2 轮好饱保证 wrap 在场；饿了不补 wrap——补 wrap 只属于好饱
  assert.ok(allowedMoves({ turn: 2, mood: 'full' }).includes('wrap'));
  assert.ok(!allowedMoves({ turn: 1, mood: 'hungry' }).includes('wrap'), '只有好饱才补 wrap');
  assert.ok(allowedMoves({ turn: 1, mood: 'full', teased: true }).includes('refuse'), '好饱不挡耍赖');

  const base = tally({ turn: 0, hour: 14, lastUserChars: 10 });
  const full = tally({ turn: 0, hour: 14, lastUserChars: 10, mood: 'full' });
  assert.equal(base.wrap || 0, 0, '不好饱的第 0 轮本来没有 wrap');
  assert.ok((full.wrap || 0) >= 320 && (full.wrap || 0) <= 480, `wrap 占比异常：${full.wrap}/1000`);
  assert.ok((full.wrap || 0) > 2 * (base.wrap || 0));

  // 第 3 轮 + 好饱：wrap 仍是 2，不做乘法
  const late = tally({ turn: 3, hour: 14, mood: 'full' });
  assert.ok((late.wrap || 0) >= 400 && (late.wrap || 0) <= 600, `晚了也好饱：${late.wrap}/1000`);
});

// ---------------------------------------------------------------- 6. 被逗过
test('被逗过才可能耍赖：refuse 只在 teased 时进集合，且抽中率很低', () => {
  assert.ok(!allowedMoves({ turn: 1 }).includes('refuse'));
  const moves = allowedMoves({ turn: 1, teased: true });
  assert.ok(moves.includes('refuse'));
  assert.ok(moves.includes('tease'));

  const t = tally({ turn: 1, teased: true });
  assert.ok((t.refuse || 0) > 0, 'refuse 应偶尔被抽到');
  assert.ok((t.refuse || 0) < 200, `refuse 不该太常见：${t.refuse}/1000`);
});

// ---------------------------------------------------------------- 7. checkLine
test('闸门 1 正例：引用你说过的词就放行', () => {
  assert.deepEqual(checkLine('沙子是被甩出去的', { userText: '飞沙堰把沙子甩出去' }), { ok: true });
  assert.deepEqual(checkLine('沙子是被甩出去的', QUOTE), { ok: true });
});

test('闸门 1 反例：没有引用 → no-quote', () => {
  const ctx = { questText: '都江堰是怎么分水的', userText: '鱼嘴把岷江分成两股' };
  assert.deepEqual(checkLine('你知道唐朝的事吗', ctx), { ok: false, reason: 'no-quote' });
  assert.deepEqual(checkLine('', ctx), { ok: false, reason: 'no-quote' });
  // 只引用了它自己说过的话 → 不算引用
  const pigOnly = { history: [{ who: 'pig', text: '鱼嘴分水' }] };
  assert.deepEqual(checkLine('鱼嘴分水是什么', pigOnly), { ok: false, reason: 'no-quote' });
});

test('domainOf：题面 + 你的回答 + 历史里你说的话，不含它自己说的', () => {
  const ctx = {
    questText: '都江堰',
    userText: '鱼嘴分水',
    history: [
      { who: 'pig', text: '飞沙堰' },
      { who: 'user', text: '甩到外江' },
      { who: 'user', text: 42 },
      null,
    ],
  };
  const domain = domainOf(ctx);
  assert.ok(domain.includes('都江堰'));
  assert.ok(domain.includes('鱼嘴分水'));
  assert.ok(domain.includes('甩到外江'));
  assert.ok(!domain.includes('飞沙堰'), '它自己说过的话不算引语来源');
});

test('闸门 2：阿拉伯数字 / 中文数字+单位 / 英文 / 书名号 → has-fact', () => {
  const cases = [
    ['修了两千多年吧', '古人在岷江边修了个东西'],   // 千+多+年
    ['修了2年吧', '古人在岷江边修了个东西'],
    ['一面墙三米高', '那面墙是用石头垒的'],
    ['这修的是IMAX吗', '这修的是个坝'],
    ['《都江堰》好看吗', '都江堰好看'],
  ];
  for (const [line, userText] of cases) {
    assert.deepEqual(checkLine(line, { userText }), { ok: false, reason: 'has-fact' }, line);
  }
});

test('闸门 2 的宽松度：「一个」「一句」这类普通量词放行', () => {
  assert.deepEqual(checkLine('就是一个沙子被甩出去的事', QUOTE), { ok: true });
  assert.deepEqual(checkLine('说一句沙子的事', QUOTE), { ok: true });
});

test('闸门 3：说教 → advice；因为…所以… → reasoning', () => {
  assert.deepEqual(checkLine('其实你应该去看看', { userText: '我想去看看' }), { ok: false, reason: 'advice' });
  assert.deepEqual(checkLine('倒是建议你去看看', { userText: '我想去看看' }), { ok: false, reason: 'advice' });
  assert.deepEqual(checkLine('因为沙子甩出去了所以水就清了', { userText: '沙子甩出去了' }), { ok: false, reason: 'reasoning' });
  // 两道词都出现时，advice 先判
  assert.deepEqual(checkLine('其实因为沙子所以', { userText: '沙子甩出去了' }), { ok: false, reason: 'advice' });
});

test('闸门 4：超长 → too-long（22 字，第 3 轮起 16 字）', () => {
  const long23 = `沙子${'啊'.repeat(21)}`;   // 23 字
  const line22 = `沙子${'啊'.repeat(20)}`;   // 22 字
  const long17 = `沙子${'啊'.repeat(15)}`;   // 17 字
  const line16 = `沙子${'啊'.repeat(14)}`;   // 16 字
  assert.equal(long23.length, 23);
  assert.equal(line22.length, 22);
  assert.equal(long17.length, 17);
  assert.equal(line16.length, 16);

  assert.deepEqual(checkLine(long23, QUOTE), { ok: false, reason: 'too-long' });
  assert.deepEqual(checkLine(line22, QUOTE), { ok: true });
  assert.deepEqual(checkLine(line16, { ...QUOTE, turn: 3 }), { ok: true });
  assert.deepEqual(checkLine(long17, { ...QUOTE, turn: 3 }), { ok: false, reason: 'too-long' });
  // 同样的 17 字，第 2 轮还放行——变短是"越聊越短"，不是一刀切
  assert.deepEqual(checkLine(long17, { ...QUOTE, turn: 2 }), { ok: true });
});

test('闸门 4：书面腔 → stiff', () => {
  for (const word of ['首先', '其次', '综上', '总之']) {
    assert.deepEqual(checkLine(`${word}沙子甩出去了`, QUOTE), { ok: false, reason: 'stiff' }, word);
  }
});

test('闸门顺序：先 1 再 2、3、4，第一个不过的原因胜出', () => {
  // 同时没引用 + 有数字 + 说教 + 超长：只报 no-quote
  const ugly = `你知道2千年的其实应该去看看吗${'啊'.repeat(40)}`;
  assert.deepEqual(checkLine(ugly, { userText: '沙子甩出去了' }), { ok: false, reason: 'no-quote' });
  // 有引用 + 有数字 + 说教：只报 has-fact
  assert.deepEqual(checkLine('其实沙子有2个', { userText: '沙子甩出去了' }), { ok: false, reason: 'has-fact' });
  // 有引用 + 说教 + 超长：只报 advice
  const adviceLong = `其实沙子${'啊'.repeat(30)}`;
  assert.deepEqual(checkLine(adviceLong, QUOTE), { ok: false, reason: 'advice' });
});

// ---------------------------------------------------------------- 7.5 闸门前清洗（v2）
test('规范化：外层成对引号三种都剥，不成对不动', () => {
  assert.equal(normalizeLine('“沙子甩出去了”'), '沙子甩出去了');
  assert.equal(normalizeLine('「沙子甩出去了」'), '沙子甩出去了');
  assert.equal(normalizeLine('"沙子甩出去了"'), '沙子甩出去了');
  // 只剥一层：里面那层是内容
  assert.equal(normalizeLine('“「沙子」”'), '「沙子」');
  // 不成对 / 只在一侧：原样保留（可能是有意引用，不能替模型改语义）
  assert.equal(normalizeLine('“沙子甩出去了'), '“沙子甩出去了');
  assert.equal(normalizeLine('沙子甩出去了”'), '沙子甩出去了”');
  assert.equal(normalizeLine('"沙子'), '"沙子');
  assert.equal(normalizeLine('“”'), '');
  // 首尾空白先 trim；非字符串按空串
  assert.equal(normalizeLine('  “沙子”  '), '沙子');
  assert.equal(normalizeLine(''), '');
  assert.equal(normalizeLine(null), '');
  assert.equal(normalizeLine(42), '');
});

test('规范化：客服腔前缀去掉，「哼唧，」这类角色口音保留', () => {
  for (const prefix of ['好的，', '嗯嗯，', '收到，', '明白，']) {
    assert.equal(normalizeLine(prefix + '沙子甩出去了'), '沙子甩出去了', prefix);
  }
  // 角色口音不在白名单里：一个字节都不许动
  assert.equal(normalizeLine('哼唧，饿了，快开饭'), '哼唧，饿了，快开饭');
  assert.equal(normalizeLine('嗝…沙子在哪儿'), '嗝…沙子在哪儿');
  // 前缀只在开头生效：句中/句尾不动
  assert.equal(normalizeLine('沙子好的，甩出去了'), '沙子好的，甩出去了');
  // 只有前缀、没有正文：不动（否则会清成空串，丢一句话）
  assert.equal(normalizeLine('好的，'), '好的，');
  // 引号与前缀同时出现：先剥引号，再去前缀
  assert.equal(normalizeLine('“好的，沙子甩出去了”'), '沙子甩出去了');
});

test('checkLine 在规范化之后：引号/客服腔不再把合格句挤成超长', () => {
  const line22 = `沙子${'啊'.repeat(20)}`;   // 正 22 字，闸门 4 放行
  assert.equal(line22.length, 22);
  assert.deepEqual(checkLine(line22, QUOTE), { ok: true });
  // 带外层引号 = 24 字 → 直接喂 checkLine 会被判超长；规范化后放行
  assert.deepEqual(checkLine(`“${line22}”`, QUOTE), { ok: false, reason: 'too-long' });
  assert.deepEqual(checkLine(normalizeLine(`“${line22}”`), QUOTE), { ok: true });
  // 客服腔同理：前缀把 20 字顶成 23 字
  const line20 = `沙子${'啊'.repeat(18)}`;
  assert.deepEqual(checkLine(`好的，${line20}`, QUOTE), { ok: false, reason: 'too-long' });
  assert.deepEqual(checkLine(normalizeLine(`好的，${line20}`), QUOTE), { ok: true });
  // 规范化不会放过真正的数字：脏东西洗掉包装也还是脏
  assert.deepEqual(checkLine(normalizeLine('“好的，沙子有2个”'), QUOTE), { ok: false, reason: 'has-fact' });
});

// ---------------------------------------------------------------- 8. shouldClose
test('shouldClose：budget / sleepy / 不收场 各一例（reason 直接是落盘词表）', () => {
  assert.deepEqual(shouldClose({ turn: MAX_TURNS }), { close: true, reason: 'budget' });
  assert.deepEqual(shouldClose({ turn: 1, elapsedMs: MAX_MS }), { close: true, reason: 'budget' });
  assert.deepEqual(shouldClose({ turn: 1, shortTurns: 2 }), { close: true, reason: 'sleepy' });
  assert.deepEqual(shouldClose({ turn: 2, hour: 23 }), { close: true, reason: 'sleepy' });
  assert.deepEqual(shouldClose({ turn: 2, hour: 4 }), { close: true, reason: 'sleepy' });
  // 深夜但才聊一轮：还不困到要收
  assert.deepEqual(shouldClose({ turn: 1, hour: 23 }), { close: false });
  assert.deepEqual(shouldClose({ turn: 2, hour: 12 }), { close: false });
  assert.deepEqual(shouldClose({}), { close: false });
  // 预算优先于其它原因
  assert.deepEqual(shouldClose({ turn: 4, shortTurns: 2, hour: 23 }), { close: true, reason: 'budget' });
  assert.deepEqual(shouldClose({ turn: 2, shortTurns: 2, hour: 23 }), { close: true, reason: 'sleepy' });
  // reason 只可能是落盘词表里的两个词，宿主可以原样写进 closeReason
  const reasons = [
    shouldClose({ turn: 4 }).reason,
    shouldClose({ turn: 1, shortTurns: 2 }).reason,
    shouldClose({ turn: 2, hour: 23 }).reason,
  ];
  assert.deepEqual([...new Set(reasons)].sort(), ['budget', 'sleepy']);
});
