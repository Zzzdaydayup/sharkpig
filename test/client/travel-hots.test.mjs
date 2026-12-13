import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * 旅行面板「热区 / 发光 / 场景」接线回归守卫。
 *
 * 这里守的都是"跑不了纯函数测试"的运行时 props 问题——每一条都对应一次真实事故：
 *  - active 传成 React 元素 → 面板崩 "hotspots.map is not a function"
 *  - tgPaint 引用组件作用域的 activeRef → 每帧 ReferenceError，画布整块不画
 *  - 发光与命中不同源 → 物件发光但点不动
 *  - 多日旅程整趟显示火车 → 玩家以为它一直在路上没到
 */
const root = join(process.cwd(), 'lib', 'client', 'parts');
const read = (f) => readFileSync(join(root, f), 'utf8');

test('旅行面板：active 来自 hotList，而不是 React 元素', () => {
  const src = read('81d-travel-game.js');
  assert.ok(src.includes('active: hotList.map('), 'active 必须由 hotList 派生');
  assert.ok(!src.includes('active: hotspots.map('), 'hotspots 是 React 元素，不能 .map');
});

test('TgStage：active 不是数组时退回不过滤，不抛', () => {
  const src = read('81f-travel-stage.js');
  assert.ok(
    src.includes('activeRef.current = Array.isArray(props.active) ? props.active : null;'),
    'TgStage 必须对 active 做类型防御',
  );
});

test('发光与命中都经过 active 过滤（否则会「发光但点不动」）', () => {
  const src = read('81f-travel-stage.js');
  const at = (name) => src.indexOf('function ' + name + '(');
  const hit = src.slice(at('tgHitTest'), at('tgHitTest') + 1200);
  assert.ok(hit.includes('Array.isArray(active)'), '命中测试要接受 active');
  const glow = src.slice(at('tgDrawGlow'), at('tgDrawGlow') + 1200);
  assert.ok(glow.includes('Array.isArray(active)'), '发光也要接受 active');
  assert.ok(src.includes('tgHitTest(place, p.x, p.y, activeRef.current)'), '命中调用要传 activeRef');
});

test('tgPaint 是模块级函数：不许引用组件里的 activeRef', () => {
  const src = read('81f-travel-stage.js');
  const startPaint = src.indexOf('function tgPaint(');
  const endPaint = src.indexOf('function TgStage(', startPaint);
  const paint = src.slice(startPaint, endPaint > startPaint ? endPaint : startPaint + 4200);
  assert.ok(!paint.includes('activeRef'), 'tgPaint 里引用 activeRef 会每帧抛 ReferenceError（画布整块不画）');
  assert.ok(paint.includes('active'), 'tgPaint 应以参数接收 active');
  assert.ok(src.includes('applesRef.current, activeRef.current)'), '渲染循环要把 activeRef.current 传给 tgPaint');
});

test('猪的命中框独立于发光表：任何场景都点得到它', () => {
  const src = read('81f-travel-stage.js');
  assert.ok(src.includes('function tgPigBox(place)'), '猪要有独立的命中框');
  assert.ok(src.includes('.concat([{ id: \'shark\', ...tgPigBox(place) }])'), '命中表要并入猪的框（它不发光）');
  assert.ok(src.includes("place === 'city' ? TG_CITY_STAND"), '城市场景要用自己的落地点');
});

test('多日旅程分「在路上 / 到了」：到达后换城市场景，信封只在路上', () => {
  const src = read('81d-travel-game.js');
  assert.ok(src.includes("awayPhase === 'staying' ? 'city' : 'train'"), '到达后必须换场景');
  assert.ok(src.includes("if (awayPhase !== 'staying') {"), '到达后不应该再画一枚不存在的信封');
  assert.ok(src.includes("label: trip.due ? '拆开信' : '还在路上'"), '信封标签要区分到点/没到点');
  assert.ok(src.includes("say('它还在路上，信还没到。')"), '没到点点击要给面板内解释');
  assert.ok(src.includes("'📮 拆信'"), '到达后到点要有 HUD 拆信按钮');
  assert.ok(src.includes("('在' + ((trip.city"), '到达后标题要写成"在<城市>"');
});
