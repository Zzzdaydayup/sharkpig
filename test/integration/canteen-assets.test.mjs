/**
 * 猪猪食堂 V4 素材与内容外显闸门
 *
 * 为什么要有：食堂 V4 的菜单/详情/转盘/喂食叠层全部依赖「catalog 里每一道菜都有
 * 一张手绘贴纸 + 一句风味描述」。以后加菜只改 core/economy.js 的话，UI 会静默退回
 * 旧照片/emoji——这个测试在提交前就把这种"半成品内容"拦下来。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, statSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { CATALOG, RARITY_LABEL, FEED_VALUE } from '../../core/economy.js';
import { createHost } from '../../standalone/create-host.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const artDir = join(root, 'assets', 'canteen');
const foodDir = join(artDir, 'food');

const jpegMagic = (buf) => buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;

test('食堂 V4：12 道菜都有风味描述、有效稀有度与喂食数值', () => {
  const keys = Object.keys(CATALOG);
  assert.equal(keys.length, 12, '食材目录应为 12 道');
  for (const key of keys) {
    const it = CATALOG[key];
    assert.ok(typeof it.desc === 'string' && it.desc.trim().length >= 6, key + ' 缺风味描述（菜单/详情会空一块）');
    assert.ok(RARITY_LABEL[it.rarity], key + ' 稀有度非法：' + it.rarity);
    assert.ok(Number(FEED_VALUE[it.rarity]) > 0, key + ' 缺喂食数值');
    assert.ok(it.kind === 'snack' || it.kind === 'drink', key + ' 品类非法');
  }
});

test('食堂 V4：每道菜都有手绘贴纸（assets/canteen/food/<key>.jpg，真实 JPEG）', () => {
  for (const key of Object.keys(CATALOG)) {
    const file = join(foodDir, key + '.jpg');
    assert.ok(existsSync(file), '缺素材：assets/canteen/food/' + key + '.jpg');
    const size = statSync(file).size;
    assert.ok(size > 2048 && size < 80 * 1024, key + '.jpg 体积异常：' + size + 'B（目标 4~60KB）');
    assert.ok(jpegMagic(readFileSync(file)), key + '.jpg 不是 JPEG');
  }
});

test('食堂 V4：小店底图存在、体积在预算内', () => {
  const file = join(artDir, 'bg-dusk.jpg');
  assert.ok(existsSync(file), '缺底图：assets/canteen/bg-dusk.jpg');
  const size = statSync(file).size;
  assert.ok(size > 20 * 1024 && size < 400 * 1024, 'bg-dusk.jpg 体积异常：' + size + 'B（目标 40~400KB）');
  assert.ok(jpegMagic(readFileSync(file)), 'bg-dusk.jpg 不是 JPEG');
});

test('食堂 V4：/canteen/art 只放行白名单、拒绝穿越、MIME 正确', async () => {
  const dataHome = mkdtempSync(join(tmpdir(), 'spg-canteen-art-'));
  const host = await createHost({ port: 0, dataHome });
  try {
    const base = host.url + '/sharkpig-games/canteen/art/';
    for (const name of ['bg-dusk.jpg', 'food/snack.corn.jpg', 'food/drink.chagee.jpg']) {
      const r = await fetch(base + name);
      assert.equal(r.status, 200, name + ' 应可访问');
      assert.equal(r.headers.get('content-type'), 'image/jpeg', name + ' MIME');
      assert.ok(jpegMagic(Buffer.from(await r.arrayBuffer())), name + ' 响应应为 JPEG');
    }
    for (const name of ['bg-dusk.png', '../secret', 'food/%2e%2e/%2e%2e/package.json', 'food/unknown.jpg', 'food/snack.corn.svg']) {
      const r = await fetch(base + name);
      assert.equal(r.status, 404, name + ' 必须 404（白名单/防穿越）');
    }
  } finally {
    await host.close();
    rmSync(dataHome, { recursive: true, force: true });
  }
});
