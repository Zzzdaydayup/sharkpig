import { test } from 'node:test';
import assert from 'node:assert/strict';
import { settingsPatch, SETTINGS_RANGE, MEAL_ISSUE_AT_MAX } from '../../core/settings.js';

test('布尔开关：只认真正的 boolean', () => {
  const { patch } = settingsPatch({ quiet: true, dnd: 'yes', sound: 1, autoOpen: false });
  assert.deepEqual(patch, { quiet: true, autoOpen: false });
});

test('数值型设置：在区间内接受并取整', () => {
  const { patch, bad } = settingsPatch({ focusSec: 1500.6, longEvery: 4 });
  assert.deepEqual(bad, []);
  assert.equal(patch.focusSec, 1501);
  assert.equal(patch.longEvery, 4);
});

test('数值型设置：越界/非法整份拒绝（别的字段也不写）', () => {
  const { patch, bad } = settingsPatch({ quiet: true, focusSec: SETTINGS_RANGE.focusSec[1] + 1 });
  assert.deepEqual(bad, ['focusSec']);
  assert.equal(patch.focusSec, undefined);
  // patch 里可以留着合法的字段，但调用方约定：bad 非空就整份不写
  assert.equal(patch.quiet, true);
});

test('数值型设置：字符串数字也接受，NaN 拒绝', () => {
  assert.equal(settingsPatch({ focusSec: '300' }).patch.focusSec, 300);
  assert.deepEqual(settingsPatch({ focusSec: 'abc' }).bad, ['focusSec']);
});

test('发放时间点：规范化、去重、升序、最多 4 个', () => {
  const { patch, bad } = settingsPatch({ mealIssueAt: ['17:30', '9:05', '9:05', '12:00', '23:00', '01:00'] });
  assert.deepEqual(bad, []);
  assert.equal(patch.mealIssueAt.length, MEAL_ISSUE_AT_MAX);
  assert.deepEqual(patch.mealIssueAt, ['01:00', '09:05', '12:00', '17:30']);
});

test('发放时间点：全部非法 → 记一个 bad', () => {
  const { bad } = settingsPatch({ mealIssueAt: ['xx', '99:99'] });
  assert.deepEqual(bad, ['mealIssueAt']);
});

test('没提到的字段不动', () => {
  const { patch } = settingsPatch({});
  assert.deepEqual(patch, {});
});
