import { test } from 'node:test';
import assert from 'node:assert/strict';

import { planAmbient, AMBIENT_MIN_GAP_MS, AMBIENT_DEFAULT_MIN_MS, AMBIENT_DEFAULT_MAX_MS } from '../../core/ambient.js';

/** 一个"什么门禁都通过"的基线 */
const base = { now: 1_000_000, nextAt: 0, phase: 'idle', dnd: false, panelOpen: false, quiet: false, forced: false, hasLease: false, lastAt: 0 };

test('空闲且到点：允许演出，并把下一次安排在 [min,max] 之间', () => {
  const r = planAmbient({ ...base, rand: () => 0.5 });
  assert.equal(r.ok, true);
  assert.equal(r.reason, 'ok');
  const lo = base.now + AMBIENT_DEFAULT_MIN_MS;
  const hi = base.now + AMBIENT_DEFAULT_MAX_MS;
  assert.ok(r.nextAt >= lo && r.nextAt <= hi, 'nextAt 越界：' + r.nextAt);
  // rand=0.5 → 正好中点
  assert.equal(r.nextAt, Math.round(base.now + (AMBIENT_DEFAULT_MIN_MS + AMBIENT_DEFAULT_MAX_MS) / 2));
});

test('每一条门禁都能挡住演出（专注/勿扰/面板/静默/强制状态/编排器忙）', () => {
  assert.equal(planAmbient({ ...base, phase: 'focus' }).reason, 'phase');
  assert.equal(planAmbient({ ...base, phase: 'break' }).reason, 'phase');
  assert.equal(planAmbient({ ...base, dnd: true }).reason, 'dnd');
  assert.equal(planAmbient({ ...base, panelOpen: true }).reason, 'panel');
  assert.equal(planAmbient({ ...base, quiet: true }).reason, 'quiet');
  assert.equal(planAmbient({ ...base, forced: true }).reason, 'forced');
  assert.equal(planAmbient({ ...base, hasLease: true }).reason, 'busy');
});

test('没到点不演；离上次太近也不演（防抖）', () => {
  assert.equal(planAmbient({ ...base, nextAt: base.now + 1 }).reason, 'wait');
  assert.equal(planAmbient({ ...base, lastAt: base.now - (AMBIENT_MIN_GAP_MS - 1) }).reason, 'gap');
  assert.equal(planAmbient({ ...base, lastAt: base.now - AMBIENT_MIN_GAP_MS }).ok, true);
});

test('min/max 会被夹住：非法值回退默认、max 小于 min 时抬到 min', () => {
  const r1 = planAmbient({ ...base, minMs: 0, maxMs: 0, rand: () => 0 });
  assert.equal(r1.ok, true);
  assert.ok(r1.nextAt >= base.now + 5_000);

  const r2 = planAmbient({ ...base, minMs: 60_000, maxMs: 1_000, rand: () => 0.99 });
  assert.equal(r2.ok, true);
  assert.ok(r2.nextAt >= base.now + 60_000, 'max 小于 min 时应以 min 为下界');
});
