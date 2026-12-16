/** V7 集成：/state.album.atlas 100 城；POST /life/journal-collage 落盘/清除/错误；旧档无 collage 安全。 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHost } from '../../standalone/create-host.mjs';

const dataHome = mkdtempSync(join(tmpdir(), 'spg-v7-collage-'));
const host = await createHost({ port: 0, dataHome, runtime: 'off' });
const SAVE = join(dataHome, 'dsh-pet', 'sharkpig-games.json');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const post = async (p, body = {}, { dev = false } = {}) => {
  const headers = { 'content-type': 'application/json' };
  if (dev) headers['x-dsh-games-dev'] = '1';
  const r = await fetch(host.url + p, { method: 'POST', headers, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => ({})) };
};
const state = async () => (await (await fetch(host.url + '/sharkpig-games/state')).json());

try {
  await sleep(200);
  if (!existsSync(SAVE)) await post('/sharkpig-games/grant', { key: 'snack.corn', n: 1 }, { dev: true });
  for (let i = 0; i < 20 && !existsSync(SAVE); i++) await sleep(100);
  const raw = JSON.parse(readFileSync(SAVE, 'utf8'));
  const entry = {
    id: 'j:r-v7-collage', tripId: 'r-v7-collage', at: 1700000000000,
    cityId: 'chengdu', cityName: '成都', title: '成都', lines: ['a', 'b'], note: 'n', clue: 'c',
    ticket: { code: 'TKT-V7', route: '成都' }, cardIds: ['c:chengdu'], copies: [],
  };
  raw.secondLife = raw.secondLife || {};
  raw.secondLife.journal = { entries: [entry] };
  writeFileSync(SAVE, JSON.stringify(raw));
  const rl = await post('/sharkpig-games/reload', {}, { dev: true });
  assert.equal(rl.status, 200);

  await test('album.atlas：100 城/6 大洲/字段只读', async () => {
    const s = await state();
    const atlas = s.secondLife.album.atlas;
    assert.equal(atlas.length, 100);
    assert.equal(new Set(atlas.map((c) => c.id)).size, 100);
    assert.ok(new Set(atlas.map((c) => c.continent)).size >= 6);
    const c = atlas.find((x) => x.id === 'chengdu');
    assert.equal(c.name, '成都');
    assert.equal(c.continent, 'asia');
    assert.ok(Array.isArray(c.tags) === false, 'atlas 不带故事正文/tags');
  });

  await test('POST /life/journal-collage：保存→落盘→reload 保留；清除；坏 entry/坏 collage 400', async () => {
    const collage = [
      { id: 'card-chengdu', kind: 'card', ref: 'c:chengdu', x: 160, y: 280, rot: -4, z: 2 },
      { id: 'ticket', kind: 'ticket', ref: 'TKT-V7', x: 60, y: 80, rot: 3, z: 3 },
      { id: 'nope', kind: 'bad', ref: 'x', x: 1, y: 2 },
    ];
    let r = await post('/sharkpig-games/life/journal-collage', { entryId: entry.id, collage });
    assert.equal(r.status, 200);
    assert.equal(r.body.ok, true);
    assert.equal(r.body.entry.collage.length, 2, '坏 kind 被丢弃');
    assert.equal(r.body.entry.collage[0].x, 160);
    assert.equal(JSON.parse(readFileSync(SAVE, 'utf8')).secondLife.journal.entries[0].collage.length, 2, '落盘');
    // 重载后仍在
    await post('/sharkpig-games/reload', {}, { dev: true });
    let s = await state();
    assert.equal(s.secondLife.journal.entries[0].collage.length, 2);
    // 清除（空数组）
    r = await post('/sharkpig-games/life/journal-collage', { entryId: entry.id, collage: [] });
    assert.equal(r.status, 200);
    assert.equal(r.body.entry.collage, undefined);
    assert.equal(JSON.parse(readFileSync(SAVE, 'utf8')).secondLife.journal.entries[0].collage, undefined);
    // 坏输入
    r = await post('/sharkpig-games/life/journal-collage', { entryId: 'j:nope', collage: [] });
    assert.equal(r.status, 400);
    assert.equal(r.body.reason, 'bad-entry');
    r = await post('/sharkpig-games/life/journal-collage', { entryId: entry.id, collage: 'no' });
    assert.equal(r.status, 400);
    assert.equal(r.body.reason, 'bad-collage');
    // 便签接口不受影响
    r = await post('/sharkpig-games/life/journal-note', { entryId: entry.id, text: '留一句' });
    assert.equal(r.status, 200);
    assert.equal(r.body.entry.userNote, '留一句');
  });
} finally {
  await host.close().catch(() => {});
  rmSync(dataHome, { recursive: true, force: true });
}
