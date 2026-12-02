import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { AWAY_GAP_MAX_MIN, defaultState, sanitizeFields } from '../../lib/save.js';

/**
 * awayGaps 单位清洗（DIARY-DESIGN §7）
 *
 * 线上真数据：{ "awayGaps": [29936842, 29936853] } —— 毫秒数被当成了分钟。
 * 规则：单段离席上限 24 小时（1440 分钟），超过的、非正数、非有限值，读档时一律丢掉。
 */

const DAY = '2026-12-02';

/** 造一个通过 sanitizeFields 所需最小形状的存档 */
function stateWith(days) {
  const s = defaultState();
  s.days = days;
  return s;
}

test('AWAY_GAP_MAX_MIN：上限就是 24 小时 = 1440 分钟', () => {
  assert.equal(AWAY_GAP_MAX_MIN, 1440);
});

test('清洗：毫秒时间戳与非法值丢弃，正常分钟数原样保留', () => {
  const s = stateWith({
    [DAY]: {
      rounds: 2,
      awayGaps: [29936842, 29936853, 12, 480, 1440, 1441, -5, 0, NaN, '15', 'x', null],
    },
  });
  const out = sanitizeFields(s);
  assert.deepEqual(out.days[DAY].awayGaps, [12, 480, 1440, 15]);
  // 同一日的其它字段不能被顺手清掉
  assert.equal(out.days[DAY].rounds, 2);
});

test('清洗：本来干净的档一个字节都不变（幂等）', () => {
  const s = stateWith({ [DAY]: { awayGaps: [10, 20, 1440], opens: 1 } });
  const once = sanitizeFields(s);
  assert.deepEqual(once.days[DAY].awayGaps, [10, 20, 1440]);
  const twice = sanitizeFields(once);
  assert.deepEqual(twice.days[DAY].awayGaps, [10, 20, 1440]);
  assert.deepEqual(twice, once);
});

test('清洗：没有 awayGaps 的日记录不凭空造字段；非对象记录直接跳过', () => {
  const s = stateWith({
    [DAY]: { rounds: 1 },
    '2026-12-03': null,
  });
  const out = sanitizeFields(s);
  assert.equal(Object.prototype.hasOwnProperty.call(out.days[DAY], 'awayGaps'), false);
  assert.equal(out.days['2026-12-03'], null);
});

test('清洗：脏值全部丢掉后就是空数组，不是 undefined', () => {
  const out = sanitizeFields(stateWith({ [DAY]: { awayGaps: [29936842] } }));
  assert.deepEqual(out.days[DAY].awayGaps, []);
});

test('客户端：首屏可见（hiddenAt=0）不再上报 awayMs（源码回归守卫）', () => {
  // 这一条是整个 bug 的源头：`Date.now() - 0` 会被当成离席时长。
  // 客户端是拼进 IIFE 的脚本片段、拿不到纯函数单测，所以这里盯住那几行的形状。
  const src = readFileSync(new URL('../../lib/client/parts/50-panels-core.js', import.meta.url), 'utf8');
  assert.equal(src.includes('hiddenAtRef.current || 0'), false, '不能再把 0 当离席起点');
  assert.match(src, /const hiddenAt = Number\(hiddenAtRef\.current\) \|\| 0/);
  assert.match(src, /postPresence\(hiddenAt > 0 \? \{ hidden: false, awayMs: away \} : \{ hidden: false \}\)/);
});
