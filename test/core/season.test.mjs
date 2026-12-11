import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isSeasonOpen, seasonMonths, seasonLabel } from '../../core/season.js';
import { availableCards } from '../../core/travel.js';
import { cityById } from '../../core/cities.js';

const north = cityById('chengdu');
const south = cityById('melbourne');

test('季节月：北半球春天 3–5，南半球 9–11', () => {
  assert.deepEqual(seasonMonths(north), [3, 4, 5]);
  assert.deepEqual(seasonMonths(south), [9, 10, 11]);
  assert.ok(seasonLabel(north).indexOf('3–5') >= 0);
});

test('季节卡只在本地春季进池', () => {
  const c = cityById('chengdu');
  const spring = Date.UTC(2026, 2, 20, 12);
  const winter = Date.UTC(2026, 11, 20, 12);
  assert.equal(isSeasonOpen(c, spring), true);
  assert.equal(isSeasonOpen(c, winter), false);
  assert.ok(availableCards(c, spring).some((k) => k.season));
  assert.equal(availableCards(c, winter).some((k) => k.season), false);

  const southSpring = Date.UTC(2026, 9, 20, 12);
  assert.equal(isSeasonOpen(south, southSpring), true);
  assert.ok(availableCards(south, southSpring).some((k) => k.season));
  assert.equal(availableCards(south, spring).some((k) => k.season), false);
});
