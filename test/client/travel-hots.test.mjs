import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * 旅行面板的"热区 → 发光"接线回归守卫。
 *
 * 2026-12-13 出过一次线上事故：`TgStage` 的 `active` 传成了 `hotspots.map(...)`，
 * 而 `hotspots` 是一个 React 元素（`h(React.Fragment, ...)`），不是数组，
 * 于是整块面板崩成「面板出错了：hotspots.map is not a function」。
 *
 * 这类错误跑不了纯函数测试（是运行时 props 类型问题），所以用源码扫描钉住两件事：
 *   1. active 只能从 hotList（数组）来；
 *   2. TgStage 对非数组 active 必须退回"不过滤"，不能抛。
 */
const root = join(process.cwd(), 'lib', 'client', 'parts');

test('旅行面板：active 来自 hotList，而不是 React 元素', () => {
  const src = readFileSync(join(root, '81d-travel-game.js'), 'utf8');
  assert.ok(src.includes('active: hotList.map('), 'active 必须由 hotList 派生');
  assert.ok(!src.includes('active: hotspots.map('), 'hotspots 是 React 元素，不能 .map');
});

test('TgStage：active 不是数组时退回不过滤，不抛', () => {
  const src = readFileSync(join(root, '81f-travel-stage.js'), 'utf8');
  assert.ok(
    src.includes("activeRef.current = Array.isArray(props.active) ? props.active : null;"),
    'TgStage 必须对 active 做类型防御',
  );
});

test('发光与命中都经过 active 过滤（否则会出现"发光但点不动"）', () => {
  const src = readFileSync(join(root, '81f-travel-stage.js'), 'utf8');
  const hit = src.slice(src.indexOf('function tgHitTest'));
  assert.ok(hit.includes('const allow = Array.isArray(active)'), '命中测试要接受 active');
  const glow = src.slice(src.indexOf('function tgDrawGlow'));
  assert.ok(glow.includes('const allow = Array.isArray(active)'), '发光也要接受 active');
  assert.ok(src.includes('tgHitTest(place, p.x, p.y, activeRef.current)'), '命中调用要传 activeRef');
  assert.ok(src.includes('tgDrawGlow(ctx, place, art, t, hoverId'), '绘制调用要存在');
});

test('tgPaint 是模块级函数：不许直接引用组件里的 activeRef', () => {
  const src = readFileSync(join(root, '81f-travel-stage.js'), 'utf8');
  const startPaint = src.indexOf('function tgPaint(');
  const endPaint = src.indexOf('function TgStage(', startPaint);
  const paint = src.slice(startPaint, endPaint > startPaint ? endPaint : startPaint + 4200);
  assert.ok(!paint.includes('activeRef'), 'tgPaint 里引用 activeRef 会在每帧抛 ReferenceError（画布整块不画）');
  assert.ok(paint.includes('active'), 'tgPaint 应以参数接收 active');
  assert.ok(src.includes('applesRef.current, activeRef.current)'), '渲染循环要把 activeRef.current 传给 tgPaint');
});

test('信封一直是热区：没到点也要能点出解释（不是装饰物）', () => {
  const src = readFileSync(join(root, '81d-travel-game.js'), 'utf8');
  assert.ok(src.includes("label: trip.due ? '拆开信' : '还没到'"), '信封的标签要区分到点/没到点');
  assert.ok(!src.includes("if (trip.due) hotList.push({ id: 'envelope'"), '信封不能被条件裁掉');
  assert.ok(src.includes("say('信还没到，它还在路上。')"), '没到点点击必须给面板内提示');
});
