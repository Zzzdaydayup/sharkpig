import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTIONS, FIELDS, QUESTIONS, byCell, pickQuestion,
  validateQuestion, checkBank, validateAiQuestion,
} from '../../core/question-bank.js';

const byId = (id) => QUESTIONS.find((q) => q.id === id);

test('checkBank：60 条全部通过，problems 为空', () => {
  const r = checkBank();
  for (const p of r.problems) console.log('[problem]', p);
  assert.equal(r.ok, true);
  assert.deepEqual(r.problems, []);
});

test('规模：60 条，六动作 × 五领域每格恰好 2 条', () => {
  assert.equal(QUESTIONS.length, 60);
  for (const action of ACTIONS) {
    for (const field of FIELDS) {
      const cell = byCell(action, field);
      assert.equal(cell.length, 2, `${action}×${field} 应为 2 条，实际 ${cell.length} 条`);
      assert.equal(new Set(cell.map((q) => q.id)).size, 2, `${action}×${field} 的 id 不应重复`);
    }
  }
  for (const q of QUESTIONS) {
    assert.equal(q.safety, 'normal', q.id);
    assert.equal(q.source, 'bank', q.id);
  }
});

test('理解行：10 条全部带非空 verified，其它行不带', () => {
  const und = QUESTIONS.filter((q) => q.action === '理解');
  assert.equal(und.length, 10);
  for (const q of und) {
    assert.equal(typeof q.verified, 'string', q.id);
    assert.ok(q.verified.trim().length > 0, `${q.id} 的 verified 为空`);
  }
  for (const q of QUESTIONS.filter((x) => x.action !== '理解')) {
    assert.equal('verified' in q, false, `${q.id} 不该有 verified`);
  }
});

test('pickQuestion：跳过 recentIds，全被过滤时返回 null', () => {
  const [a, b] = byCell('观察', '自然');
  assert.equal(pickQuestion({ action: '观察', field: '自然', rand: () => 0 }).id, a.id);
  assert.equal(pickQuestion({ action: '观察', field: '自然', rand: () => 0.999 }).id, b.id);
  assert.equal(pickQuestion({ action: '观察', field: '自然', rand: () => 1 }).id, b.id);   // 兜底夹到末条
  assert.equal(pickQuestion({ action: '观察', field: '自然', recentIds: [a.id], rand: () => 0 }).id, b.id);
  assert.equal(pickQuestion({
    action: '观察', field: '自然', recentIds: [a.id, b.id],
  }), null);
  assert.equal(pickQuestion({ action: '观察', field: '不存在' }), null);
});

test('validateQuestion：合法输入与各类不合格分支', () => {
  const base = {
    id: 'tmp-01', action: '观察', field: '自然', text: '你好', hint: '我猜',
    difficulty: 'light', safety: 'normal', source: 'bank',
  };
  assert.deepEqual(validateQuestion(base), { ok: true });
  assert.deepEqual(validateQuestion({ ...base, text: '说“你好”' }), { ok: true });
  assert.deepEqual(validateQuestion({ ...base, text: '说"你好"' }), { ok: false, reason: 'bad-chars' });
  assert.deepEqual(validateQuestion({ ...base, text: '啊'.repeat(29) }), { ok: false, reason: 'too-long' });
  assert.deepEqual(validateQuestion({ ...base, text: 'hello' }), { ok: false, reason: 'bad-chars' });
  assert.deepEqual(validateQuestion({ ...base, hint: '  ' }), { ok: false, reason: 'no-hint' });
  assert.deepEqual(validateQuestion({ ...base, action: '发呆' }), { ok: false, reason: 'bad-action' });
  assert.deepEqual(validateQuestion({ ...base, field: '其他' }), { ok: false, reason: 'bad-field' });
  assert.deepEqual(validateQuestion({ ...base, difficulty: 'hard' }), { ok: false, reason: 'bad-difficulty' });
  assert.deepEqual(validateQuestion({ ...base, action: '理解' }), { ok: false, reason: 'no-verified' });
  assert.deepEqual(validateQuestion(null), { ok: false, reason: 'bad-question' });
});

test('checkBank：能抓出重复 id 与缺格', () => {
  const dup = checkBank([...QUESTIONS, { ...byId('obs-nat-01') }]);
  assert.equal(dup.ok, false);
  assert.ok(dup.problems.some((p) => p.includes('重复 id：obs-nat-01')), dup.problems.join('; '));

  const missing = checkBank(QUESTIONS.filter((q) => q.id !== 'und-nat-02'));
  assert.equal(missing.ok, false);
  assert.ok(missing.problems.some((p) => p.includes('理解×自然')), missing.problems.join('; '));

  assert.deepEqual(checkBank(null), { ok: false, problems: ['bank-not-array'] });

  const noId = checkBank([{ ...byId('obs-nat-01'), id: undefined }]);
  assert.ok(noId.problems.some((p) => p.includes('缺少 id')), noId.problems.join('; '));
});

test('validateAiQuestion：正例 5 条通过（含听/闻）', () => {
  const cases = [
    '数一下你手边有几样东西',
    '你摸一下手边的桌面，是凉的吗',
    '你估一下这杯水有多满',
    '你听一下窗外有什么声音',
    '你闻一下手边这样东西',
  ];
  for (const text of cases) {
    assert.deepEqual(validateAiQuestion(text), { ok: true }, text);
  }
});

test('validateAiQuestion：五种不合格原因各命中一次', () => {
  const tooLong = '你看看窗外现在的天色，再说说云是什么形状，最后猜一下明天会不会下雨';
  assert.ok(tooLong.length > 28);
  const cases = [
    ['数一下手边有几样东西', 'no-you'],
    ['你手边有几样东西', 'no-action'],
    ['你说说 1954 年的事', 'has-fact'],
    ['你说说《小王子》讲了什么', 'has-external'],
    ['你写一句 hello 给我看', 'has-external'],   // 连续 2+ 拉丁字母也算外部
    [tooLong, 'too-long'],
  ];
  for (const [text, reason] of cases) {
    assert.deepEqual(validateAiQuestion(text), { ok: false, reason }, text);
  }
});

test('抽查 4 条题面与文档原文逐字一致（含中文引号）', () => {
  assert.equal(byId('obs-nat-01').text, '窗外的天，现在有几种颜色？');
  assert.equal(byId('und-nat-01').text, '冰为什么是滑的？我一直想不通');
  assert.equal(byId('bod-life-02').text, '现在去把一样东西放回它该在的地方');
  assert.equal(byId('exp-lang-02').text, '用一个词替换“还行”，但不能是“还可以”');
});
