import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  WORD_POOL, WORD_CATS, ARCADE_ANSWERS, ASKS_MAX, ARCADE_HISTORY_KEEP,
  wordById, pickWordForDay, normalizeText, hitAnswer, validateAnswer, rollArcadeState,
} from '../../core/arcade-word.js';

const byId = (id) => WORD_POOL.find((w) => w.id === id);

test('词库规模：150 个词，五类各 30', () => {
  assert.equal(WORD_POOL.length, 150);
  assert.deepEqual([...WORD_CATS].sort(), ['动物', '日用品', '身体', '食物', '自然'].sort());
  for (const cat of WORD_CATS) {
    const list = WORD_POOL.filter((w) => w.cat === cat);
    assert.equal(list.length, 30, cat + ' 应有 30 个词，实际 ' + list.length);
  }
});

test('词条字段：id 唯一、aliases 非空、traits 3~6、hint 非空', () => {
  assert.equal(new Set(WORD_POOL.map((w) => w.id)).size, WORD_POOL.length, 'id 有重复');
  for (const w of WORD_POOL) {
    assert.ok(w.id && typeof w.id === 'string', '坏 id：' + JSON.stringify(w));
    assert.ok(w.word && typeof w.word === 'string', w.id + ' 缺 word');
    assert.ok(WORD_CATS.includes(w.cat), w.id + ' 的 cat 不在五类里：' + w.cat);
    assert.ok(Array.isArray(w.aliases) && w.aliases.length >= 1, w.id + ' 的 aliases 为空');
    for (const a of w.aliases) assert.ok(typeof a === 'string' && a.trim(), w.id + ' 的 alias 不是非空字符串');
    assert.ok(Array.isArray(w.traits) && w.traits.length >= 3 && w.traits.length <= 6,
      w.id + ' 的 traits 条数应为 3~6，实际 ' + (w.traits || []).length);
    for (const t of w.traits) assert.ok(typeof t === 'string' && t.trim(), w.id + ' 的 trait 不是非空字符串');
    assert.ok(typeof w.hint === 'string' && w.hint.trim(), w.id + ' 缺 hint');
    assert.ok(w.hint.includes(w.word), w.id + ' 的 hint 没引用那个词：' + w.hint);
  }
});

test('wordById：认识词库里的 id，坏 id 返回 null', () => {
  assert.equal(wordById('bowl').word, '碗');
  assert.equal(wordById('__nope__'), null);
  assert.equal(wordById(null), null);
});

test('pickWordForDay：同一天同词、不同日不同词（30 天至少 20 个不同）', () => {
  assert.equal(pickWordForDay('2026-12-03').id, pickWordForDay('2026-12-03').id);
  assert.equal(pickWordForDay('2026-12-03').word, pickWordForDay('2026-12-03').word);
  const days = [];
  for (let i = 0; i < 30; i += 1) {
    const d = new Date(Date.UTC(2026, 11, 3 + i));
    days.push(d.toISOString().slice(0, 10));
  }
  const picked = days.map((d) => pickWordForDay(d).id);
  assert.ok(new Set(picked).size >= 20, '30 天只抽到 ' + new Set(picked).size + ' 个不同词');
  // 确定性：同一天永远同一个词（不读时钟、不掷骰子）
  for (const d of days) assert.equal(pickWordForDay(d).id, pickWordForDay(d).id);
});

test('normalizeText：去空格/标点、全角转半角、繁简同形', () => {
  assert.equal(normalizeText('  是 ， 能 吃 的 。🍚 '), '是能吃的');
  assert.equal(normalizeText('是！？'), '是');
  assert.equal(normalizeText('烏龜'), normalizeText('乌龟'));
  assert.equal(normalizeText('碗'), normalizeText('碗'));
  assert.equal(normalizeText('ＡＢＣ'), 'abc', '全角字母应转半角并小写');
  assert.equal(normalizeText(null), '');
});

test('hitAnswer：「是碗吗」「我猜碗」「碗」都中；「筷子」不中', () => {
  const bowl = byId('bowl');
  assert.equal(hitAnswer('是碗吗', bowl), true);
  assert.equal(hitAnswer('我猜碗', bowl), true);
  assert.equal(hitAnswer('碗', bowl), true);
  assert.equal(hitAnswer('  碗。 ', bowl), true);
  assert.equal(hitAnswer('是飯碗嗎', bowl), true, '繁体 + 别名应命中');
  assert.equal(hitAnswer('筷子', bowl), false);
  assert.equal(hitAnswer('', bowl), false);
  // 别名表也参与判猜：碗 → ['碗','饭碗']
  assert.equal(hitAnswer('是饭碗吗', bowl), true);
  // 传字符串同样可用（路由/测试都别各写一份）
  assert.equal(hitAnswer('我猜碗', '碗'), true);
  assert.equal(hitAnswer('筷子', '碗'), false);
});

test('validateAnswer：三词通过；带解释/标点一律不通过', () => {
  assert.deepEqual([...ARCADE_ANSWERS], ['是', '不是', '不好说']);
  assert.equal(validateAnswer('是'), '是');
  assert.equal(validateAnswer('是。'), '是');
  assert.equal(validateAnswer(' 不是！ '), '不是');
  assert.equal(validateAnswer('不好說'), '不好说');
  assert.equal(validateAnswer('是，能吃的'), null);
  assert.equal(validateAnswer('是的'), null);
  assert.equal(validateAnswer(''), null);
  assert.equal(validateAnswer('不是不是'), null);
});

test('rollArcadeState：同一天不换；跨天归档旧词并换新词、只留 30 天', () => {
  const day = '2026-12-03';
  const same = { word: { day, key: 'bowl', solvedAt: 0, asks: [], reward: null }, history: [] };
  assert.equal(rollArcadeState(same, day), null, '同一天不该重掷骰子');

  const next = rollArcadeState(same, '2026-12-04');
  assert.equal(next.word.day, '2026-12-04');
  assert.equal(next.word.key, pickWordForDay('2026-12-04').id);
  assert.equal(next.word.solvedAt, 0);
  assert.deepEqual(next.word.asks, []);
  assert.deepEqual(next.history, [{ day, solved: false, asks: 0 }]);

  // 已猜中的旧词归档 solved=true，asks 记次数而不是全文
  const solved = { word: { day, key: 'bowl', solvedAt: 123, asks: [{ q: 'a', a: '是', at: 1 }, { q: 'b', a: '不是', at: 2 }], reward: null }, history: [] };
  assert.deepEqual(rollArcadeState(solved, '2026-12-04').history, [{ day, solved: true, asks: 2 }]);

  // history 只留末尾 30 条
  const many = { word: { day, key: 'bowl', solvedAt: 0, asks: [], reward: null }, history: [] };
  for (let i = 0; i < 40; i += 1) {
    const d = new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
    many.history.push({ day: d, solved: false, asks: 0 });
  }
  const trimmed = rollArcadeState(many, '2026-12-04');
  assert.equal(trimmed.history.length, ARCADE_HISTORY_KEEP);
  assert.equal(trimmed.history.at(-1).day, day, '新归档应该排在最后');

  // 坏日期不换词（宿主用 isDiaryDay 同一口径）
  assert.equal(rollArcadeState(same, '2026-02-30'), null);
});
