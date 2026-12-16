/** V7 手账拼贴布局（纯函数）+ 100 城 atlas 投影形状。 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyJournal, normalizeJournal, setJournalCollage, normalizeCollage,
  COLLAGE_MAX_ITEMS, COLLAGE_KINDS,
} from '../../core/second-life-v6.js';
import { secondLifeView } from '../../core/second-life-view.js';

const entry = (id, at) => ({
  id, tripId: id.slice(2), at, cityId: 'chengdu', cityName: '成都', title: '成都',
  lines: ['a', 'b'], note: 'n', clue: 'c', ticket: { code: 'TKT-1', route: '成都' },
  cardIds: ['c:chengdu'], copies: [],
});

test('V7 collage normalize：白名单/边界/去重/最多 16 件/坏值安全', () => {
  assert.deepEqual(COLLAGE_KINDS, ['ticket', 'card', 'copy', 'note', 'clue', 'sticker', 'reply']);
  assert.equal(COLLAGE_MAX_ITEMS, 16);
  const raw = [
    { id: 'ticket', kind: 'ticket', ref: 'TKT-1', x: 120.4, y: 220.6, rot: 99, z: 2 },
    { id: 'bad-kind', kind: 'nope', x: 1, y: 2 },
    { id: 'ticket', kind: 'card', ref: 'c:chengdu', x: 1, y: 2 }, // 同 id 去掉
    { id: 'card', kind: 'card', ref: 'c:chengdu', x: -50, y: 5000, rot: -99, z: -3 },
    { kind: 'note', x: 10, y: 10 }, // 无 id
    null, 42, 'x',
  ];
  const c = normalizeCollage(raw);
  assert.equal(c.length, 2);
  assert.deepEqual(c[0], { id: 'ticket', kind: 'ticket', ref: 'TKT-1', x: 120, y: 221, rot: 45, z: 2 });
  assert.deepEqual(c[1], { id: 'card', kind: 'card', ref: 'c:chengdu', x: 0, y: 1000, rot: -45, z: 0 });
  // 超过 16 件截断
  const many = Array.from({ length: 30 }, (_, i) => ({ id: 's' + i, kind: 'sticker', ref: 'star', x: i, y: i }));
  assert.equal(normalizeCollage(many).length, 16);
  assert.deepEqual(normalizeCollage('bad'), []);
});

test('V7 collage 持久化：setJournalCollage 只改目标页；空数组清除；坏 entry/bad-collage 拒绝；normalize 保留', () => {
  const j = { entries: [entry('j:a', 200), entry('j:b', 100)] };
  const layout = [{ id: 'card-chengdu', kind: 'card', ref: 'c:chengdu', x: 150, y: 300, rot: -3, z: 3 }];
  const r = setJournalCollage(j, { entryId: 'j:a', collage: layout });
  assert.equal(r.ok, true);
  assert.equal(r.changed, true);
  assert.deepEqual(r.entry.collage, layout);
  assert.equal(r.journal.entries[1].collage, undefined, '不改别的页');
  // 幂等
  const again = setJournalCollage(r.journal, { entryId: 'j:a', collage: layout });
  assert.equal(again.ok, true);
  assert.equal(again.changed, false);
  // 经过 normalize / 序列化往返仍保留
  const rt = normalizeJournal(JSON.parse(JSON.stringify(r.journal)));
  assert.deepEqual(rt.entries[0].collage, layout);
  // 坏 entry / 非数组
  assert.equal(setJournalCollage(j, { entryId: 'j:nope', collage: layout }).reason, 'bad-entry');
  assert.equal(setJournalCollage(j, { entryId: 'j:a', collage: 'x' }).reason, 'bad-collage');
  // 空数组 = 清除
  const cleared = setJournalCollage(r.journal, { entryId: 'j:a', collage: [] });
  assert.equal(cleared.ok, true);
  assert.equal(cleared.changed, true);
  assert.equal(Object.hasOwn(cleared.entry, 'collage'), false);
  // 空手账安全
  assert.equal(setJournalCollage(emptyJournal(), { entryId: 'j:a', collage: [] }).reason, 'bad-entry');
});

test('V7 view：album.atlas 100 城齐全（id/name/country/continent/tier/deep），journal.collage 深拷贝', () => {
  const view = secondLifeView({ secondLife: { journal: { entries: [entry('j:a', 10)] }, album: { cards: [], copies: {} } } }, 1000);
  const atlas = view.album.atlas;
  assert.equal(atlas.length, 100);
  assert.equal(new Set(atlas.map((c) => c.id)).size, 100);
  const c = atlas.find((x) => x.id === 'chengdu');
  assert.equal(c.name, '成都');
  assert.equal(c.continent, 'asia');
  assert.ok(c.country && c.tier === 1 && c.deep === true);
  const continents = new Set(atlas.map((x) => x.continent));
  assert.ok(continents.size >= 6, '至少 6 大洲: ' + [...continents].join(','));
  // 把 collage 注入原 state 再投影：view 里的对象不可反向污染状态
  const life = {
    journal: { entries: [{ ...entry('j:a', 10), collage: [{ id: 't', kind: 'ticket', ref: 'TKT', x: 1, y: 2, rot: 0, z: 1 }] }] },
  };
  const v = secondLifeView({ secondLife: life }, 1000);
  assert.equal(v.journal.entries[0].collage.length, 1);
  assert.notEqual(v.journal.entries[0].collage, life.journal.entries[0].collage);
  assert.equal('dest' in v, false);
});
