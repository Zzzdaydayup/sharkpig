import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fallbackBrief, normalizeBrief, choiceDef, BRIEF_CHOICES } from '../../core/travel-brief.js';
import { cityById } from '../../core/cities.js';

test('导演选项：id/属性固定，AI 只改文案', () => {
  assert.deepEqual(BRIEF_CHOICES.map((c) => c.id), ['follow', 'detour']);
  assert.equal(choiceDef('follow').attr, 'knowledge');
  assert.equal(choiceDef('detour').attr, 'craft');
  assert.equal(choiceDef('nope'), null);
});

test('导演简报：模型 JSON 收敛；缺字段用规则兜底', () => {
  const city = cityById('chengdu');
  const b = normalizeBrief({
    premise: '  今天的雨把巷子洗亮了。 ',
    choices: { follow: '跟着伞走', detour: '绕去后巷' },
  }, city);
  assert.equal(b.premise, '今天的雨把巷子洗亮了。');
  assert.equal(b.choices[0].label, '跟着伞走');
  assert.equal(b.choices[1].label, '绕去后巷');
  assert.equal(b.choices[0].attr, 'knowledge');
  assert.equal(b.choices[1].attr, 'craft');

  const bad = normalizeBrief({ premise: '', choices: {} }, city);
  assert.equal(bad.premise, city.premises[0]);
  assert.equal(bad.choices.length, 2);
  assert.ok(bad.choices[0].label);

  const long = normalizeBrief({ premise: '很长'.repeat(50), choices: ['x'] }, city);
  assert.ok(Array.from(long.premise).length <= 40);
  assert.equal(long.choices.length, 2);
});

test('导演简报：fallback 不抛、城市名兜底', () => {
  const b = fallbackBrief({ name: '测试城', premises: [] });
  assert.equal(typeof b.premise, 'string');
  assert.ok(b.premise.indexOf('测试城') >= 0);
  assert.equal(b.choices.length, 2);
});
