import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CITY_LIST, CITY_BY_ID, CITY_COUNT, CARD_COUNT, SOUVENIR_COUNT, DEEP_CITIES,
  CONTINENT_ORDER, CONTINENTS, cityById, citiesInContinent, cityPageDone,
} from '../../core/cities.js';

test('城市数据：100 城 / 160 卡 / 36 纪念品 / 12 深度', () => {
  assert.equal(CITY_COUNT, 100);
  assert.equal(CARD_COUNT, 160);
  assert.equal(SOUVENIR_COUNT, 36);
  assert.equal(DEEP_CITIES.length, 12);
  assert.equal(new Set(CITY_LIST.map((c) => c.id)).size, 100);
});

test('城市数据：六大洲配比 22/24/14/14/16/10', () => {
  const want = { asia: 22, europe: 24, africa: 14, 'north-america': 14, 'south-america': 16, oceania: 10 };
  for (const key of CONTINENT_ORDER) {
    assert.equal(citiesInContinent(key).length, want[key], key);
    assert.ok(CONTINENTS[key]);
  }
  assert.equal(CONTINENT_ORDER.length, 6);
});

test('城市数据：标准 1 卡、深度 6 卡；深度才有纪念品/NPC/小吃', () => {
  for (const c of CITY_LIST) {
    assert.equal(c.cards.length, c.deep ? 6 : 1, c.id);
    assert.equal(c.cards.filter((k) => k.season).length, c.deep ? 1 : 0, c.id);
    assert.equal(c.souvenirs.length, c.deep ? 3 : 0, c.id);
    if (c.deep) {
      assert.ok(c.npc && c.npc.name);
      assert.ok(c.snack && c.snack.name);
      assert.ok(c.facts.length >= 3);
      assert.ok(c.premises.length >= 3);
    }
    for (const k of c.cards) {
      assert.equal(k.cityId, c.id);
      assert.ok(k.scene && k.title && k.fact);
    }
  }
  assert.equal(DEEP_CITIES.length, 12);
});

test('城市查询与页面完成', () => {
  assert.equal(cityById('lisbon').name, '里斯本');
  assert.equal(cityById('nope'), null);
  const c = cityById('shanghai');
  assert.equal(c.cards.length, 1);
  assert.equal(cityPageDone('shanghai', { [c.cards[0].id]: 1 }), true);
  assert.equal(cityPageDone('shanghai', {}), false);
  assert.equal(cityPageDone('chengdu', { 'chengdu-1': 1 }), false);
});

test('城市 id 唯一，卡 id 唯一', () => {
  const cardIds = CITY_LIST.flatMap((c) => c.cards.map((k) => k.id));
  assert.equal(cardIds.length, 160);
  assert.equal(new Set(cardIds).size, 160);
  assert.equal(CITY_BY_ID.lisbon.id, 'lisbon');
});
