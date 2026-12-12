import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CITY_LIST } from '../../core/cities.js';
import { CITY_LL, cityPoint, projectLL, MAP_PROJ } from '../../core/city-geo.js';

test('100 座城市都有经纬度，且投影落在图内', () => {
  assert.equal(CITY_LIST.length, 100);
  for (const c of CITY_LIST) {
    const ll = CITY_LL[c.id];
    assert.ok(Array.isArray(ll) && ll.length === 2, c.id + ' 缺经纬度');
    const p = cityPoint(c.id);
    assert.ok(p, c.id + ' 没有投影');
    assert.ok(p.x >= 0 && p.x <= 1, c.id + ' x 越界：' + p.x);
    assert.ok(p.y >= 0 && p.y <= 1, c.id + ' y 越界：' + p.y);
  }
});

test('投影方向正确（东经在右、北纬在上）', () => {
  const london = cityPoint('london');
  const tokyo = cityPoint('tokyo');
  assert.ok(tokyo.x > london.x, '东京应该在伦敦东边');
  const sydney = cityPoint('sydney');
  const stockholm = cityPoint('stockholm');
  assert.ok(stockholm.y < sydney.y, '斯德哥尔摩应该在南半球北边');
});

test('投影边界与裁剪范围一致', () => {
  assert.deepEqual(projectLL(MAP_PROJ.latMax, MAP_PROJ.lngMin), { x: 0, y: 0 });
  const se = projectLL(MAP_PROJ.latMin, MAP_PROJ.lngMax);
  assert.equal(Math.round(se.x * 1000) / 1000, 1);
  assert.equal(Math.round(se.y * 1000) / 1000, 1);
  // 超出范围要夹住，不能跑到图外
  const clamped = projectLL(90, 200);
  assert.ok(clamped.x === 1 && clamped.y === 0);
});
