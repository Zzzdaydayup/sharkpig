import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ATTR_KEYS, emptyAttrs, levelOf, nextThreshold, gainOnce, travelTier, titlesFor,
} from '../../core/attributes.js';

test('属性：L1-L5 阈值与名称', () => {
  assert.equal(levelOf(0, 'insight'), 0);
  assert.equal(levelOf(6, 'insight'), 1);
  assert.equal(levelOf(17, 'insight'), 1);
  assert.equal(levelOf(18, 'insight'), 2);
  assert.equal(levelOf(90, 'insight'), 5);
  assert.equal(levelOf(9999, 'insight'), 5);
  assert.equal(nextThreshold(0, 'insight'), 6);
  assert.equal(nextThreshold(6, 'insight'), 18);
  assert.equal(nextThreshold(90, 'insight'), 0);
  for (const k of ATTR_KEYS) assert.equal(levelOf(0, k), 0);
});

test('属性：gainOnce 同一来源只加一次', () => {
  const a = emptyAttrs();
  const r1 = gainOnce(a, 'insight', 3, 'dest:chengdu');
  assert.equal(r1.gained, 3);
  assert.equal(r1.attrs.insight, 3);
  const r2 = gainOnce(r1.attrs, 'insight', 3, 'dest:chengdu');
  assert.equal(r2.gained, 0);
  assert.equal(r2.duplicate, true);
  assert.equal(r2.attrs.insight, 3);
  const r3 = gainOnce(r2.attrs, 'insight', 1, 'card:chengdu-1');
  assert.equal(r3.attrs.insight, 4);
});

test('旅行层级：T1 开局，T2/T3/T4 由属性+章数共同决定', () => {
  const a = emptyAttrs();
  assert.equal(travelTier(a, 0), 1);
  a.insight = 18; a.vitality = 30;
  // 章数门槛 8/28/50：T1+T2+T3 一共只有 60 座城，旧的 70 章永远达不到（已修）。
  assert.equal(travelTier(a, 7), 1);
  assert.equal(travelTier(a, 8), 2);
  a.insight = 38; a.vitality = 65;
  assert.equal(travelTier(a, 27), 2);
  assert.equal(travelTier(a, 28), 3);
  a.insight = 65; a.vitality = 100;
  assert.equal(travelTier(a, 49), 3);
  assert.equal(travelTier(a, 50), 4);
});

test('称号：只返回已达成的，且不产生重复 id', () => {
  const a = emptyAttrs();
  a.insight = 38; a.knowledge = 55; a.craft = 28; a.vitality = 65;
  const t = titlesFor(a, { stamps: 100, continents: 6, pages: 12, cards: 160 });
  const ids = t.map((x) => x.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.includes('traveler'));
  assert.ok(ids.includes('scholar'));
  assert.ok(ids.includes('world'));
  assert.ok(ids.includes('six'));
  assert.ok(ids.includes('twelve'));
  assert.ok(ids.includes('album'));
});
