import { test } from 'node:test';
import assert from 'node:assert/strict';
import { midDue, makeMid, dayOf } from '../../core/travel-mid.js';
import { emptyTravel, normalizeTravel } from '../../core/travel.js';
import { cityById } from '../../core/cities.js';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const t0 = 1_700_000_000_000;

function away(planDays = 2, extra = {}) {
  return {
    ...emptyTravel(),
    status: 'away',
    dest: 'chengdu',
    leftAt: t0,
    planMs: planDays * DAY,
    planDays,
    ...extra,
  };
}

test('midDue：没到 45% 不寄，到了就寄，寄过一次不再寄', () => {
  const t = away(2);
  assert.equal(midDue(t, t0), false);
  assert.equal(midDue(t, t0 + t.planMs * 0.44), false);
  assert.equal(midDue(t, t0 + t.planMs * 0.45), true);
  const sent = { ...t, mid: { at: t0 + 1, text: 'x', day: 1, cityId: 'chengdu', scene: 'street', textSource: 'template' } };
  assert.equal(midDue(sent, t0 + t.planMs * 0.9), false);
});

test('midDue：不在路上 / 没有计划时长 → 不寄', () => {
  assert.equal(midDue({ ...away(2), status: 'idle' }, t0 + DAY), false);
  assert.equal(midDue({ ...away(2), planMs: 0 }, t0 + DAY), false);
  assert.equal(midDue(null, t0), false);
});

test('dayOf：从 1 开始按天递增', () => {
  const t = away(3);
  assert.equal(dayOf(t, t0), 1);
  assert.equal(dayOf(t, t0 + DAY - 1), 1);
  assert.equal(dayOf(t, t0 + DAY), 2);
  assert.equal(dayOf(t, t0 + DAY * 2 + 1), 3);
  assert.equal(dayOf({ ...t, leftAt: 0 }, t0), 0);
});

test('makeMid：同一趟永远同一张，且不泄露归期', () => {
  const t = away(2);
  const city = cityById('chengdu');
  const a = makeMid({ travel: t, city, now: t0 + DAY });
  const b = makeMid({ travel: t, city, now: t0 + DAY + 5000 });
  assert.deepEqual(a, b, '文案/场景不能因为刷新面板而变');
  assert.equal(a.cityId, 'chengdu');
  assert.equal(a.day, 1, '2 天的行程在 45% 时仍是第 1 天');
  assert.equal(a.at, t0 + Math.floor(t.planMs * 0.45), '时间戳固定在 45% 那一刻');
  assert.equal(a.textSource, 'template');
  assert.ok(a.text.length > 0 && a.text.length <= 80);
  assert.ok(!/小时|分钟|点回|马上回/.test(a.text), '明信片里不能出现归期线索');
});

test('makeMid：不同城市/不同趟会换文案或场景', () => {
  const seen = new Set();
  for (const id of ['chengdu', 'kyoto', 'lisbon', 'lima', 'sydney']) {
    const m = makeMid({ travel: { ...away(2), dest: id }, city: cityById(id), now: t0 + DAY });
    seen.add(m.scene + '|' + m.text);
  }
  assert.ok(seen.size >= 3, '至少三种组合，不能全一样');
});

test('normalizeTravel：mid 会被清洗成安全结构，脏数据丢弃', () => {
  const ok = normalizeTravel({ ...away(2), mid: { at: t0, cityId: 'chengdu', day: 2, scene: 'water', text: '  水很凉  ', textSource: 'model' } });
  assert.deepEqual(ok.mid, { at: t0, cityId: 'chengdu', day: 2, scene: 'water', text: '水很凉', textSource: 'model' });
  assert.equal(normalizeTravel({ ...away(2), mid: { text: '没有时间戳' } }).mid, null);
  assert.equal(normalizeTravel({ ...away(2), mid: { at: t0, text: '   ' } }).mid, null);
  assert.equal(normalizeTravel({ ...away(2), mid: 'nope' }).mid, null);
});

test('normalizeTravel：mid 文本超长会被截断到 80 字', () => {
  const long = '很'.repeat(200);
  const t = normalizeTravel({ ...away(2), mid: { at: t0, text: long, day: 1, cityId: 'chengdu', scene: 'street' } });
  assert.equal(Array.from(t.mid.text).length, 80);
});
