/**
 * Travel V3 归来便条（adapters/dsh/life-llm.js）的纯校验 + 无网络模型桩测试。
 *
 * 这里不连真实模型、不读用户存档、不启动宿主：
 *   · 纯校验规则（cleanLifeNote / checkLifeNote / normalizeLifeFacts）；
 *   · 提示词只喂传入事实；
 *   · composeLifeNote 的无模型、超时、无 finish、流错误、校验失败与正常出稿路径。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LIFE_NOTE_MAX,
  LIFE_NOTE_TIMEOUT_MS,
  buildLifeNoteSystemPrompt,
  buildLifeNoteUserPrompt,
  normalizeLifeFacts,
  cleanLifeNote,
  checkLifeNote,
  composeLifeNote,
} from '../../adapters/dsh/life-llm.js';
import { cityById } from '../../core/cities.js';

/** 一组“事实里带数字/人物/地名”的固定素材：只用于校验，不联网。 */
const FACTS = {
  city: { name: '京都', country: '日本' },
  friend: { name: '茶屋老板', role: '本地人' },
  object: { name: '抹茶团子', note: '还带着一点茶香' },
  story: {
    title: '雨里的茶屋',
    lines: ['茶屋老板多塞了一颗团子，说是雨天送的。', '屋檐下的雨滴答滴答。'],
    change: '它开始习惯在雨天慢慢走。',
    promise: '等雨停了再去茶屋坐一会儿。',
  },
};

/** 合规便条（一句；“一颗”有事实支撑）。 */
const GOOD = '茶屋老板多塞的团子我揣在头套里，嘴硬说只尝一口，其实早就想再要一颗了。';
/** 合规便条（两句；带“便条：”标签和首尾引号，应被清理）。 */
const GOOD_WRAPPED = '便条：“收到的团子我先收在头套里，才不是舍不得分。谁让茶屋老板塞得那么实在。”';
const GOOD_CLEAN = '收到的团子我先收在头套里，才不是舍不得分。谁让茶屋老板塞得那么实在。';

/**
 * 无网络模型桩：记录每次 stream(options)；可配置分片、终止形态、抛出错误与 reasoning efforts。
 */
function makeCtx({
  text = '',
  chunks = null,
  finish = { kind: 'stop' },
  error = null,
  efforts = ['off', 'low'],
  infoThrows = false,
  selection = { provider: 'stub-provider', model: 'stub-model' },
} = {}) {
  const calls = [];
  const llm = {
    stream(options) {
      calls.push(options);
      const parts = chunks || [text];
      return (async function* deliver() {
        if (error) {
          const err = new Error(error.message || error.name || 'stub-error');
          err.name = error.name || 'Error';
          if (error.code) err.code = error.code;
          throw err;
        }
        for (const part of parts) yield { type: 'text-delta', text: part };
        if (finish !== null) yield { type: 'finish', reason: finish };
      })();
    },
    async resolveModelInfo() {
      if (infoThrows) throw new Error('model info unavailable');
      return { reasoning: { efforts: efforts.map((id) => ({ id })) } };
    },
  };
  const ctx = { llm };
  if (selection !== null) {
    ctx.agentDefaultModel = { currentSelection: () => selection };
  }
  return { ctx, calls };
}

/* ------------------------------------------------------------------ *
 * 导出与提示词
 * ------------------------------------------------------------------ */

test('导出：composeLifeNote / cleanLifeNote / checkLifeNote 与常量', () => {
  assert.equal(typeof composeLifeNote, 'function');
  assert.equal(typeof cleanLifeNote, 'function');
  assert.equal(typeof checkLifeNote, 'function');
  assert.equal(typeof normalizeLifeFacts, 'function');
  assert.equal(typeof buildLifeNoteSystemPrompt, 'function');
  assert.equal(typeof buildLifeNoteUserPrompt, 'function');
  assert.equal(LIFE_NOTE_MAX, 80);
  assert.ok(LIFE_NOTE_TIMEOUT_MS > 0 && LIFE_NOTE_TIMEOUT_MS <= 10_000);
});

test('提示词：带鲨猪口吻与硬规矩，只喂传入事实，不喂模板 note / id', () => {
  const system = buildLifeNoteSystemPrompt();
  assert.match(system, /鲨猪/);
  assert.match(system, /便条/);
  assert.match(system, /80/);
  assert.match(system, /1~2 句/);
  assert.match(system, /不写用户/);
  assert.match(system, /不替玩家做决定/);
  assert.match(system, /鸡汤/);
  assert.match(system, /不提回来/);
  assert.match(system, /AI/);

  const input = {
    ...FACTS,
    note: '模板便条不该进提示词',
    noteSource: 'template',
    city: { ...FACTS.city, id: 'kyoto', image: 'city.jpg' },
    friend: { ...FACTS.friend, id: 'tea_owner', image: 'friend.jpg' },
    object: { ...FACTS.object, id: 'object_x', image: 'object.jpg' },
  };
  const prompt = buildLifeNoteUserPrompt(input);
  assert.match(prompt, /城市：京都（日本）/);
  assert.match(prompt, /朋友：茶屋老板（本地人）/);
  assert.match(prompt, /它带回的物件：抹茶团子；还带着一点茶香/);
  assert.match(prompt, /故事标题：雨里的茶屋/);
  assert.match(prompt, /茶屋老板多塞了一颗团子，说是雨天送的。/);
  assert.match(prompt, /它开始习惯在雨天慢慢走。/);
  assert.match(prompt, /等雨停了再去茶屋坐一会儿。/);
  assert.match(prompt, /1~2 句/);
  assert.doesNotMatch(prompt, /undefined/);
  assert.doesNotMatch(prompt, /模板便条/);
  assert.doesNotMatch(prompt, /friend\.jpg|object\.jpg|kyoto/);
});

/* ------------------------------------------------------------------ *
 * normalizeLifeFacts
 * ------------------------------------------------------------------ */

test('normalizeLifeFacts：只取 city/friend/object/story 事实，忽略 note/id/图片，且幂等', () => {
  const rich = {
    city: {
      id: 'chengdu',
      name: '成都',
      country: '中国',
      facts: ['成都的茶馆可以坐一下午。'],
      tags: ['茶馆', '青城山', '外婆'],
      snack: { name: '蛋烘糕' },
      npc: { name: '外婆' },
    },
    friend: { name: '外婆', role: '本地人' },
    guest: { name: '老旅人', role: '同路的人' },
    object: { name: '竹编小筐', note: '有点旧了' },
    story: {
      title: '茶馆的下午',
      lines: ['外婆托它带一道菜，但菜市场收摊了。', '茶馆的竹椅吱呀响。'],
      change: { id: 'c1', text: '它开始喜欢慢慢喝茶。' },
      promise: { id: 'p1', text: '等下次再去茶馆坐一会儿。' },
    },
    note: '模板便条',
    noteSource: 'template',
  };
  const facts = normalizeLifeFacts(rich);
  assert.deepEqual(facts, {
    city: '成都',
    country: '中国',
    cityFacts: ['成都的茶馆可以坐一下午。', '茶馆', '青城山', '外婆', '蛋烘糕'],
    friend: '外婆',
    friendRole: '本地人',
    guest: '老旅人',
    guestRole: '同路的人',
    object: '竹编小筐',
    objectNote: '有点旧了',
    title: '茶馆的下午',
    lines: ['外婆托它带一道菜，但菜市场收摊了。', '茶馆的竹椅吱呀响。'],
    change: '它开始喜欢慢慢喝茶。',
    promise: '等下次再去茶馆坐一会儿。',
  });
  // 幂等：再归一一次结果不变
  assert.deepEqual(normalizeLifeFacts(facts), facts);
  // 模板 note 不进入事实
  assert.ok(!JSON.stringify(facts).includes('模板便条'));
});

test('normalizeLifeFacts：兼容完整 Return 对象、{ return } 与纯字符串事实', () => {
  const ret = {
    id: 'r1',
    at: 1,
    cityId: 'kyoto',
    cityName: '京都',
    stage: 1,
    seen: false,
    title: '雨里的茶屋',
    lines: ['茶屋老板多塞了一颗团子，说是雨天送的。', '屋檐下的雨滴答滴答。'],
    note: '模板便条',
    noteSource: 'template',
    photo: { src: '/x.jpg', alt: 'x', filter: 'none', tilt: 0, caption: 'x' },
    friend: { id: 'tea_owner', name: '茶屋老板', role: '本地人' },
    guest: null,
    keepsake: { id: 'k1', name: '抹茶团子', note: '还带着一点茶香' },
    change: { id: 'h1', text: '它开始习惯在雨天慢慢走。' },
    promise: { id: 'p1', text: '等雨停了再去茶屋坐一会儿。' },
    voicePending: true,
  };

  const direct = normalizeLifeFacts(ret);
  assert.equal(direct.city, '京都');
  assert.equal(direct.country, '日本');
  assert.equal(direct.friend, '茶屋老板');
  assert.equal(direct.friendRole, '本地人');
  assert.equal(direct.guest, '');
  assert.equal(direct.object, '抹茶团子');
  assert.equal(direct.objectNote, '还带着一点茶香');
  assert.equal(direct.title, '雨里的茶屋');
  assert.deepEqual(direct.lines, ret.lines);
  assert.equal(direct.change, '它开始习惯在雨天慢慢走。');
  assert.equal(direct.promise, '等雨停了再去茶屋坐一会儿。');
  assert.ok(!JSON.stringify(direct).includes('模板便条'));

  assert.deepEqual(normalizeLifeFacts({ return: ret }), direct);
  assert.deepEqual(normalizeLifeFacts({ ret }), direct);

  // 纯字符串输入（city/friend/object/story 都可以是字符串）
  const plain = normalizeLifeFacts({
    city: '成都',
    friend: '外婆',
    object: '竹编小筐',
    story: '茶馆里坐了一下午。',
  });
  assert.equal(plain.city, '成都');
  assert.equal(plain.country, '中国');
  assert.equal(plain.friend, '外婆');
  assert.equal(plain.object, '竹编小筐');
  assert.deepEqual(plain.lines, ['茶馆里坐了一下午。']);
  assert.deepEqual(normalizeLifeFacts({}), {
    city: '',
    country: '',
    cityFacts: [],
    friend: '',
    friendRole: '',
    guest: '',
    guestRole: '',
    object: '',
    objectNote: '',
    title: '',
    lines: [],
    change: '',
    promise: '',
  });
});

/* ------------------------------------------------------------------ *
 * cleanLifeNote / checkLifeNote：格式与长度
 * ------------------------------------------------------------------ */

test('cleanLifeNote：合法便条返回正文；标签、首尾引号与多余空白被清理', () => {
  assert.equal(cleanLifeNote(GOOD, FACTS), GOOD);
  assert.equal(cleanLifeNote(GOOD_WRAPPED, FACTS), GOOD_CLEAN);
  assert.equal(cleanLifeNote('  ' + GOOD + '  ', FACTS), GOOD);
  assert.equal(cleanLifeNote('“馋了。”'), '馋了。');
  assert.equal(cleanLifeNote('我听见茶屋老板说“这颗团子真香”。', FACTS), '我听见茶屋老板说“这颗团子真香”。');
  // 空/不合规一律 ''
  assert.equal(cleanLifeNote('', FACTS), '');
  assert.equal(cleanLifeNote('第一行。\n第二行。', FACTS), '');
  assert.equal(cleanLifeNote('AI说这趟很好。', FACTS), '');
  assert.equal(cleanLifeNote('馋'.repeat(LIFE_NOTE_MAX + 1), FACTS), '');
  assert.equal(cleanLifeNote('我在巴黎买了个小玩意儿。', FACTS), '');
});

test('checkLifeNote：空 / 多行 / 无中文 / 超长 / 句数边界', () => {
  assert.deepEqual(checkLifeNote(''), { ok: false, reason: 'empty' });
  assert.deepEqual(checkLifeNote('   '), { ok: false, reason: 'empty' });
  assert.deepEqual(checkLifeNote(null), { ok: false, reason: 'empty' });
  assert.deepEqual(checkLifeNote(42), { ok: false, reason: 'empty' });
  assert.deepEqual(checkLifeNote('第一行。\n第二行。'), { ok: false, reason: 'multiline' });
  assert.deepEqual(checkLifeNote('第一行。\r\n第二行。'), { ok: false, reason: 'multiline' });
  assert.deepEqual(checkLifeNote('hello'), { ok: false, reason: 'no-text' });
  assert.deepEqual(checkLifeNote('……'), { ok: false, reason: 'no-text' });

  // 80 字（码点）通过；81 拒绝
  const atLimit = '馋'.repeat(LIFE_NOTE_MAX);
  const overLimit = '馋'.repeat(LIFE_NOTE_MAX + 1);
  assert.equal(Array.from(atLimit).length, LIFE_NOTE_MAX);
  assert.deepEqual(checkLifeNote(atLimit), { ok: true, text: atLimit });
  assert.deepEqual(checkLifeNote(overLimit), { ok: false, reason: 'too-long' });
  // 标点也算进上限（比“80 个汉字”更严）
  assert.deepEqual(checkLifeNote('馋'.repeat(LIFE_NOTE_MAX - 1) + '。'), { ok: true, text: '馋'.repeat(LIFE_NOTE_MAX - 1) + '。' });
  assert.deepEqual(checkLifeNote('馋'.repeat(LIFE_NOTE_MAX) + '。'), { ok: false, reason: 'too-long' });

  // 1~2 句；省略号算一次句末
  assert.deepEqual(checkLifeNote('我馋了。'), { ok: true, text: '我馋了。' });
  assert.deepEqual(checkLifeNote('我馋了。我饿了。'), { ok: true, text: '我馋了。我饿了。' });
  assert.deepEqual(checkLifeNote('我馋了……还想吃。'), { ok: true, text: '我馋了……还想吃。' });
  assert.deepEqual(checkLifeNote('我馋了。我饿了。我还想吃。'), { ok: false, reason: 'too-many-sentences' });
  assert.deepEqual(checkLifeNote('我馋了……我饿了……还想吃。'), { ok: false, reason: 'too-many-sentences' });
});

test('checkLifeNote：拒绝列表、编号、分点、Markdown 与 JSON（含非法/残缺 JSON）', () => {
  const cases = [
    ['- 吃了一颗团子', 'list'],
    ['* 吃了一颗团子', 'list'],
    ['+ 吃了一颗团子', 'list'],
    ['• 吃了一颗团子', 'list'],
    ['① 吃了一颗团子', 'list'],
    ['1. 吃了一颗团子', 'list'],
    ['(1) 吃了一颗团子', 'list'],
    ['第一、先吃团子', 'list'],
    ['第一，先吃团子', 'list'],
    ['先吃团子，首先，要热乎。', 'list'],
    ['一是馋，二是懒。', 'list'],
    ['便条：“- 吃了一颗团子”', 'list'],
    ['**馋了**', 'markdown'],
    ['# 今日便条', 'markdown'],
    ['> 馋了', 'markdown'],
    ['`馋了`', 'markdown'],
    ['```馋了```', 'markdown'],
    ['[馋了](http://example.test)', 'markdown'],
    ['<b>馋了</b>', 'markdown'],
    ['---', 'markdown'],
    ['便条：“**馋了**”', 'markdown'],
    ['{"text":"馋了"}', 'json'],
    ['{"note":"馋了"}', 'json'],
    ['{"text":"馋了"', 'json'],
    ['["馋了"]', 'json'],
    ['便条：{"text":"馋了"}', 'json'],
    ['便条：“{"text":"馋了"}”', 'json'],
    ['{"text":"hi"}', 'json'],
  ];
  for (const [raw, reason] of cases) {
    const got = checkLifeNote(raw, FACTS);
    assert.equal(got.ok, false, `应拒绝：${raw}`);
    assert.equal(got.reason, reason, `拒绝原因不符：${raw}`);
    assert.equal(cleanLifeNote(raw, FACTS), '', `cleanLifeNote 应返回空串：${raw}`);
  }
  // 正文里的引号不是 Markdown/引号包裹
  assert.deepEqual(
    checkLifeNote('我听见茶屋老板说“这颗团子真香”。', FACTS),
    { ok: true, text: '我听见茶屋老板说“这颗团子真香”。' },
  );
});

/* ------------------------------------------------------------------ *
 * checkLifeNote：违禁词
 * ------------------------------------------------------------------ */

test('checkLifeNote：AI / 模型 / 提示词 → banned:ai', () => {
  for (const raw of [
    'AI说这趟很好。',
    'ai说这趟很好。',
    '模型说好吃。',
    '大模型写的便条。',
    '提示词里写了点心。',
    '这个 prompt 真长。',
    'LLM 说好。',
    '人工智能真懂我。',
  ]) {
    assert.deepEqual(checkLifeNote(raw), { ok: false, reason: 'banned:ai' }, raw);
  }
});

test('checkLifeNote：写用户 / 对用户说话 → banned:user', () => {
  for (const raw of [
    '主人，我带了点心。',
    '你回来啦。',
    '您慢走。',
    '你们先吃。',
    '用户说好。',
    '玩家会喜欢。',
    '咱们走吧。',
    '大家快来吃。',
    '亲爱的，尝尝这个。',
    '铲屎官，我饿了。',
  ]) {
    assert.deepEqual(checkLifeNote(raw), { ok: false, reason: 'banned:user' }, raw);
  }
});

test('checkLifeNote：回来 / 回家 / 几天 / 小时后 / 剩余 → banned:time', () => {
  for (const raw of [
    '我回来了。',
    '带回来的团子还热。',
    '回家路上风好大。',
    '到家了。',
    '还有两天。',
    '只剩一小时。',
    '三天后见。',
    '几个小时后。',
    '一个小时后。',
    '过两天再说。',
    '剩余不多了。',
    '倒计时开始。',
    '归期未定。',
    '快回了。',
    '等我回来。',
  ]) {
    assert.deepEqual(checkLifeNote(raw), { ok: false, reason: 'banned:time' }, raw);
  }
  // 不是归期的“回”字不误杀（内容事实里本来就有“头一回到/放回去了”这类短语）
  assert.deepEqual(checkLifeNote('我把团子带回茶屋了。', { friend: '茶屋老板' }), { ok: true, text: '我把团子带回茶屋了。' });
  assert.deepEqual(checkLifeNote('我回头看了一眼。'), { ok: true, text: '我回头看了一眼。' });
  assert.deepEqual(checkLifeNote('我把团子放回去了。'), { ok: true, text: '我把团子放回去了。' });
  assert.equal(checkLifeNote('头一回到京都，茶屋的门关了一半。', FACTS).ok, true);
  assert.deepEqual(checkLifeNote('明天再吃。'), { ok: true, text: '明天再吃。' });
});

test('checkLifeNote：鸡汤 / 建议 / 总结意义 → banned:advice', () => {
  for (const raw of [
    '这趟旅行很有意义。',
    '建议多尝几口。',
    '应该趁热吃。',
    '一定要尝尝。',
    '相信一切都会好起来。',
    '这趟值得。',
    '加油。',
    '要好好照顾自己。',
    '多喝热水。',
    '总之很开心。',
    '希望这趟旅行开心。',
    '未来会更好。',
    '慢慢来，别着急。',
    '路上小心。',
    '记得喝茶。',
    '别忘了带伞。',
    '我希望再来一趟。',
    '这趟让我明白了很多。',
  ]) {
    assert.deepEqual(checkLifeNote(raw), { ok: false, reason: 'banned:advice' }, raw);
  }
  // “我记得”是回忆不是建议，不误杀
  assert.deepEqual(checkLifeNote('我记得茶屋的灯很暖。'), { ok: true, text: '我记得茶屋的灯很暖。' });
});

test('checkLifeNote：替玩家做决定 / 下指令 → banned:decision', () => {
  for (const raw of [
    '听我的，准没错。',
    '交给我吧。',
    '不用管。',
    '别犹豫了。',
    '快去。',
    '快去吧。',
    '去吧。',
    '别走。',
    '不要走。',
    '别离开。',
    '我做主。',
    '听我安排。',
  ]) {
    assert.deepEqual(checkLifeNote(raw), { ok: false, reason: 'banned:decision' }, raw);
  }
});

/* ------------------------------------------------------------------ *
 * checkLifeNote：数字
 * ------------------------------------------------------------------ */

test('checkLifeNote：编造数字 → number；事实里的数字放行；口语虚指不误杀', () => {
  // 没有事实：任何数字都算“编的”
  for (const raw of [
    '我吃了3块点心。',
    '我吃了三块点心。',
    '我等了半小时。',
    '我吃了两个团子。',
    '我看了三个小时。',
    '今天星期三。',
    '我一个月没吃团子了。',
    '我吃了第一个。',
    '我吃了10块点心。',
    '我吃了十三块点心。',
  ]) {
    assert.deepEqual(checkLifeNote(raw), { ok: false, reason: 'number' }, raw);
  }

  // 事实里明确写了的数字可以引用
  assert.equal(checkLifeNote('我吃了3块点心。', { story: '我吃了3块点心。' }).ok, true);
  assert.equal(checkLifeNote('我吃了三块点心。', { story: { lines: ['三块点心'] } }).ok, true);
  assert.equal(checkLifeNote('我等了半小时。', { story: '半小时' }).ok, true);
  assert.equal(checkLifeNote('今天星期三。', { story: '星期三' }).ok, true);
  assert.equal(checkLifeNote('我一个月没吃团子了。', { story: '一个月' }).ok, true);

  // 不能被别的数字“顶替”：“十三块”不支撑“三块”，“13”不支撑“3”
  assert.deepEqual(
    checkLifeNote('我吃了三块点心。', { story: '十三块点心' }),
    { ok: false, reason: 'number' },
  );
  assert.deepEqual(
    checkLifeNote('我吃了3块点心。', { story: '13块点心' }),
    { ok: false, reason: 'number' },
  );

  // 口语里的“一个/几个/一口/一下/一点/一起/半天/一会儿”不是数字事实
  for (const raw of [
    '我尝了一口，没多吃。',
    '我挑了一个最圆的。',
    '我看了半天，还是没舍得吃。',
    '我一口都没剩下。',
    '我只想再吃一点。',
    '我坐在一边等了一会儿。',
    '我几个朋友都爱吃。',
    '我一路走一路闻。',
    '我一下子没忍住。',
    '有一天，我馋得直咂嘴。',
    '有一次，我差点把舌头也咽下去。',
    '头一趟到京都，茶屋的门关了一半。',
    '头一回闻到这么香的团子。',
    '我一回头，团子已经没了。',
    '我来了几趟，还是没认全路。',
    '我数了几只鸽子。',
    '我吃了好几块点心。',
  ]) {
    assert.equal(checkLifeNote(raw).ok, true, raw);
  }
  // “有一天/头一趟”是叙事虚指，“一颗”有事实支撑：同时出现也放行
  assert.equal(checkLifeNote('有一天，茶屋老板多塞了一颗团子。', FACTS).ok, true);
  assert.equal(checkLifeNote('头一趟到京都，茶屋老板多塞了一颗团子。', FACTS).ok, true);
});

/* ------------------------------------------------------------------ *
 * checkLifeNote：事实接地
 * ------------------------------------------------------------------ */

test('checkLifeNote：只允许事实里的地名/人物；新地名拒绝', () => {
  assert.equal(checkLifeNote('京都的茶屋老板递来热茶，日本的风也没那么冷了。', FACTS).ok, true);
  assert.equal(checkLifeNote('我把抹茶团子塞进头套里，京都的雨还在下。', FACTS).ok, true);

  // 别的目录城市 / 国家
  const paris = checkLifeNote('我在巴黎买了个小玩意儿。', FACTS);
  assert.equal(paris.ok, false);
  assert.match(paris.reason, /^new-place:/);
  assert.match(paris.reason, /巴黎/);

  // 只传城市名时，目录里的国家（京都→日本）算已知事实；别的国家不算
  assert.equal(checkLifeNote('我在日本买了个小玩意儿。', { city: { name: '京都' } }).ok, true);
  const france = checkLifeNote('我在法国买了个小玩意儿。', { city: { name: '京都' } });
  assert.equal(france.ok, false);
  assert.match(france.reason, /^new-place:/);
  assert.match(france.reason, /法国/);

  // 常见场所词：事实没提就不许写
  const teahouse = checkLifeNote('我推开茶馆的门。', FACTS);
  assert.equal(teahouse.ok, false);
  assert.equal(teahouse.reason, 'new-place:茶馆');
  assert.equal(
    checkLifeNote('我推开茶馆的门。', { friend: '茶屋老板', story: '茶馆的灯还亮着。' }).ok,
    true,
  );

  // 不传 facts 时不做接地（纯格式/违禁/数字校验）；composeLifeNote 始终传事实。
  assert.equal(checkLifeNote('我在巴黎买了个小玩意儿。').ok, true);
});

test('checkLifeNote：只允许事实里的人物/动物；新人物、引出式新名字、拉丁词拒绝', () => {
  assert.equal(checkLifeNote('茶屋老板塞给我点心，还冲我笑。', FACTS).ok, true);
  assert.equal(checkLifeNote('我追着鸽子跑了好远。', { story: '鸽子在屋檐下打盹。' }).ok, true);

  const grandma = checkLifeNote('外婆塞给我点心。', FACTS);
  assert.equal(grandma.ok, false);
  assert.equal(grandma.reason, 'new-person:外婆');
  assert.equal(checkLifeNote('外婆塞给我点心。', { friend: { name: '外婆' } }).ok, true);

  const pigeon = checkLifeNote('我追着鸽子跑了好远。', FACTS);
  assert.equal(pigeon.ok, false);
  assert.equal(pigeon.reason, 'new-person:鸽子');

  const captain = checkLifeNote('渡轮船长多送了一碟小菜。', FACTS);
  assert.equal(captain.ok, false);
  assert.equal(captain.reason, 'new-person:船长');

  // “认识了小明”：事实里没有小明 → 拒绝；事实里确有小明 → 放行
  const xiaoming = checkLifeNote('路上认识了小明。', FACTS);
  assert.equal(xiaoming.ok, false);
  assert.equal(xiaoming.reason, 'new-name:小明');
  assert.equal(checkLifeNote('路上认识了小明。', { ...FACTS, friend: { name: '小明', role: '新朋友' } }).ok, true);
  assert.equal(checkLifeNote('路上认识了茶屋老板。', FACTS).ok, true);

  // 拉丁词（非 AI）不在事实里 → 拒绝；事实里有才放行
  const lisbon = checkLifeNote('我在 Lisbon 吃了蛋挞。', FACTS);
  assert.equal(lisbon.ok, false);
  assert.equal(lisbon.reason, 'new-name:Lisbon');
  assert.equal(
    checkLifeNote('我在 Lisbon 吃了蛋挞。', { ...FACTS, story: { title: 'Lisbon', lines: [] } }).ok,
    true,
  );
});

/* ------------------------------------------------------------------ *
 * composeLifeNote：无模型 / 无事实
 * ------------------------------------------------------------------ */

test('composeLifeNote：无模型 / 无默认模型 / 无事实时安全返回，不抛异常、不调模型', async () => {
  assert.deepEqual(await composeLifeNote(undefined, FACTS), { ok: false, reason: 'no-llm' });
  assert.deepEqual(await composeLifeNote({}, FACTS), { ok: false, reason: 'no-llm' });
  assert.deepEqual(await composeLifeNote(null, FACTS), { ok: false, reason: 'no-llm' });

  // ctx.llm 读取本身抛错（Cordis 未 inject 的典型形态）→ 当作没模型
  const throwing = {};
  Object.defineProperty(throwing, 'llm', { get() { throw new Error('cannot get property "llm" without inject'); } });
  assert.deepEqual(await composeLifeNote(throwing, FACTS), { ok: false, reason: 'no-llm' });

  // 有 llm、无默认模型 / 空选择
  const noSel = makeCtx({ text: GOOD, selection: null });
  assert.deepEqual(await composeLifeNote(noSel.ctx, FACTS), { ok: false, reason: 'no-model' });
  assert.equal(noSel.calls.length, 0);

  const emptySel = makeCtx({ text: GOOD, selection: { provider: '', model: '' } });
  assert.deepEqual(await composeLifeNote(emptySel.ctx, FACTS), { ok: false, reason: 'no-model' });
  assert.equal(emptySel.calls.length, 0);

  // 没有事实：不调模型；模板 note 不算事实
  const noFacts = makeCtx({ text: GOOD });
  assert.deepEqual(await composeLifeNote(noFacts.ctx, {}), { ok: false, reason: 'no-facts' });
  assert.deepEqual(await composeLifeNote(noFacts.ctx, null), { ok: false, reason: 'no-facts' });
  assert.deepEqual(
    await composeLifeNote(noFacts.ctx, { note: '模板便条', noteSource: 'template' }),
    { ok: false, reason: 'no-facts' },
  );
  assert.equal(noFacts.calls.length, 0);
});

/* ------------------------------------------------------------------ *
 * composeLifeNote：正常出稿
 * ------------------------------------------------------------------ */

test('composeLifeNote：流式拼接、选项与事实提示词正确，返回清理后的正文（纯桩无网络）', async () => {
  const { ctx, calls } = makeCtx({
    chunks: ['茶屋老板多塞的团子', '我揣在头套里，嘴硬说只尝一口，其实早就想再要一颗了。'],
  });
  const res = await composeLifeNote(ctx, FACTS);
  assert.deepEqual(res, { ok: true, text: GOOD });
  assert.equal(calls.length, 1);

  const opt = calls[0];
  assert.equal(opt.provider, 'stub-provider');
  assert.equal(opt.model, 'stub-model');
  assert.equal(opt.reasoningEffort, 'off');
  assert.equal(opt.maxTokens, 160);
  assert.equal(opt.temperature, 0.9);
  assert.ok(opt.signal instanceof AbortSignal);
  assert.equal(opt.messages.length, 1);
  assert.equal(opt.messages[0].role, 'user');
  assert.equal(opt.messages[0].content[0].type, 'text');
  const prompt = opt.messages[0].content[0].text;
  assert.match(prompt, /城市：京都（日本）/);
  assert.match(prompt, /茶屋老板/);
  assert.match(prompt, /抹茶团子/);
  assert.match(prompt, /茶屋老板多塞了一颗团子/);
  assert.match(opt.system, /鲨猪/);
  assert.match(opt.system, /80/);
});

test('composeLifeNote：模型带“便条：”标签/引号时清理后再返回；带事实数字的便条可通过', async () => {
  const wrapped = makeCtx({ text: GOOD_WRAPPED });
  assert.deepEqual(await composeLifeNote(wrapped.ctx, FACTS), { ok: true, text: GOOD_CLEAN });

  const withNum = makeCtx({ text: '茶屋老板多塞了一颗团子，我嘴硬说只尝了一口。' });
  assert.deepEqual(await composeLifeNote(withNum.ctx, FACTS), {
    ok: true,
    text: '茶屋老板多塞了一颗团子，我嘴硬说只尝了一口。',
  });
});

test('与 /life/voice 实际调用形态兼容：{ city: cityById(), return: ret }（含 guest、城市事实、模板 note 不进提示词）', async () => {
  const city = cityById('kyoto');
  assert.equal(city && city.name, '京都');
  const ret = {
    id: 'r-1-kyoto',
    cityId: 'kyoto',
    cityName: '京都',
    title: '雨里的茶屋',
    lines: ['茶屋老板多塞了一颗团子，说是雨天送的。', '屋檐下的雨滴答滴答。'],
    // 模板便条不进提示词，也不因它含“回来”而影响模型
    note: '它回来了，包里多了点东西。',
    noteSource: 'template',
    friend: { id: 'tea_owner', name: '茶屋老板', role: '本地人' },
    guest: { id: 'station_cat', name: '站台猫', role: '猫', line: '喵。' },
    keepsake: { id: 'k1', name: '抹茶团子', note: '还带着一点茶香' },
    change: { id: 'h1', text: '它开始习惯在雨天慢慢走。' },
    promise: { id: 'p1', text: '等雨停了再去茶屋坐一会儿。' },
    voicePending: true,
  };
  const input = { city, return: ret };

  const prompt = buildLifeNoteUserPrompt(input);
  assert.match(prompt, /城市：京都（日本）/);
  assert.match(prompt, /城市事实：.*鸭川/);
  assert.match(prompt, /朋友：茶屋老板（本地人）/);
  assert.match(prompt, /途中遇到的人：站台猫（猫）/);
  assert.match(prompt, /它带回的物件：抹茶团子；还带着一点茶香/);
  assert.match(prompt, /故事标题：雨里的茶屋/);
  assert.doesNotMatch(prompt, /它回来了/);
  assert.doesNotMatch(prompt, /模板/);

  // 城市事实/小吃/本地人/客人/物件都能在便条里引用
  assert.equal(checkLifeNote('我沿着鸭川走了好久，风里都是团子的香味。', input).ok, true);
  assert.equal(checkLifeNote('站台猫蹲在茶屋门口，我嘴硬说没分它抹茶团子。', input).ok, true);
  // 事实之外的城市仍会被拦
  const outside = checkLifeNote('我在巴黎买了个小玩意儿。', input);
  assert.equal(outside.ok, false);
  assert.match(outside.reason, /^new-place:/);

  const { ctx, calls } = makeCtx({ text: '站台猫蹲在茶屋门口，我嘴硬说没分它抹茶团子。' });
  assert.deepEqual(await composeLifeNote(ctx, input), {
    ok: true,
    text: '站台猫蹲在茶屋门口，我嘴硬说没分它抹茶团子。',
  });
  assert.equal(calls.length, 1);
  assert.match(calls[0].messages[0].content[0].text, /城市事实：/);
  assert.match(calls[0].messages[0].content[0].text, /站台猫/);
});

test('composeLifeNote：ctx.root 兜底与抛错 getter 可恢复（DSH 兄弟插件场景）', async () => {
  // 自身 ctx 只有 root：pig-llm 的 readLlm/readSelection 应退到 root
  const inner = makeCtx({ text: GOOD });
  const rootOnly = { llm: null, agentDefaultModel: null, root: inner.ctx };
  assert.deepEqual(await composeLifeNote(rootOnly, FACTS), { ok: true, text: GOOD });
  assert.equal(inner.calls.length, 1);

  // 自身 getter 抛错时退到 root
  const inner2 = makeCtx({ text: GOOD });
  const guarded = { root: inner2.ctx };
  Object.defineProperty(guarded, 'llm', { get() { throw new Error('cannot get property "llm" without inject'); } });
  Object.defineProperty(guarded, 'agentDefaultModel', { get() { throw new Error('cannot get property "agentDefaultModel" without inject'); } });
  assert.deepEqual(await composeLifeNote(guarded, FACTS), { ok: true, text: GOOD });
  assert.equal(inner2.calls.length, 1);
});

test('composeLifeNote：resolveEffort 不支持低档/查不到型号信息时省略 reasoningEffort', async () => {
  const { ctx, calls } = makeCtx({ text: GOOD, infoThrows: true });
  assert.deepEqual(await composeLifeNote(ctx, FACTS), { ok: true, text: GOOD });
  assert.equal(calls[0].reasoningEffort, undefined);
  assert.ok(!('reasoningEffort' in calls[0]));
  assert.equal(calls[0].maxTokens, 160);

  const low = makeCtx({ text: GOOD, efforts: ['low'] });
  assert.deepEqual(await composeLifeNote(low.ctx, FACTS), { ok: true, text: GOOD });
  assert.equal(low.calls[0].reasoningEffort, 'low');
  assert.equal(low.calls[0].maxTokens, 160);
});

/* ------------------------------------------------------------------ *
 * composeLifeNote：失败一律 ok:false
 * ------------------------------------------------------------------ */

test('composeLifeNote：超时 / 流错误 / 非 stop 终止 / 无 finish → ok:false', async () => {
  const cases = [
    [{ error: { name: 'TimeoutError' } }, 'timeout'],
    [{ error: { name: 'AbortError' } }, 'timeout'],
    [{ error: { name: 'Error', code: 'ECONNRESET' } }, 'llm-error:ECONNRESET'],
    [{ error: { name: 'Error' } }, 'llm-error:Error'],
    [{ finish: { kind: 'aborted' } }, 'timeout'],
    [{ finish: { kind: 'error', failure: { code: 'RATE_LIMIT' } } }, 'finish:error:RATE_LIMIT'],
    [{ finish: { kind: 'length' } }, 'finish:length'],
    [{ finish: { kind: 'content-filter' } }, 'finish:content-filter'],
    [{ finish: null, text: '京都的雨下得我直咂嘴。' }, 'no-finish'],
    [{ text: '', finish: { kind: 'stop' } }, 'empty-reply'],
    [{ text: '   ', finish: { kind: 'stop' } }, 'empty-reply'],
  ];
  for (const [config, reason] of cases) {
    const { ctx } = makeCtx({ ...config });
    const res = await composeLifeNote(ctx, FACTS);
    assert.deepEqual(res, { ok: false, reason }, JSON.stringify(config));
  }

  // stream() 同步抛错也要被接住（不是只接住 for-await 里的异步错误）
  const syncThrow = {
    llm: {
      stream() {
        const err = new Error('sync timeout');
        err.name = 'TimeoutError';
        throw err;
      },
      async resolveModelInfo() { return { reasoning: { efforts: [{ id: 'off' }] } }; },
    },
    agentDefaultModel: { currentSelection: () => ({ provider: 'stub', model: 'stub' }) },
  };
  assert.deepEqual(await composeLifeNote(syncThrow, FACTS), { ok: false, reason: 'timeout' });
});

test('composeLifeNote：模型输出不合规 → bad-note:<原因>，不泄露原文、不抛异常', async () => {
  const cases = [
    ['馋'.repeat(LIFE_NOTE_MAX + 1), 'bad-note:too-long'],
    ['我回来啦，还带了一颗团子。', 'bad-note:banned:time'],
    ['主人，我带了点心。', 'bad-note:banned:user'],
    ['AI说这趟很好。', 'bad-note:banned:ai'],
    ['这趟很有意义。', 'bad-note:banned:advice'],
    ['听我的，准没错。', 'bad-note:banned:decision'],
    ['我吃了3块点心。', 'bad-note:number'],
    ['{"text":"馋了"}', 'bad-note:json'],
    ['- 吃了点心', 'bad-note:list'],
    ['**馋了**', 'bad-note:markdown'],
    ['第一行。\n第二行。', 'bad-note:multiline'],
    ['我在巴黎买了个小玩意儿。', 'bad-note:new-place:巴黎'],
    ['外婆塞给我点心。', 'bad-note:new-person:外婆'],
    ['路上认识了小明。', 'bad-note:new-name:小明'],
  ];
  for (const [text, reason] of cases) {
    const { ctx } = makeCtx({ text });
    const res = await composeLifeNote(ctx, FACTS);
    assert.deepEqual(res, { ok: false, reason }, text);
    assert.equal('text' in res, false, '失败结果不应带 text');
  }
});
