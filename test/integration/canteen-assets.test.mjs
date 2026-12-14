/**
 * 猪猪食堂 V4 素材与内容外显闸门
 *
 * 素材分工（2026-12-14 用户指定）：
 *   - 食材主视觉：旧 12 张实拍产品抠图 assets/food/<key>.png（256×256 透明 PNG，/pic/ 路由）
 *   - 备用兜底：V4 手绘贴纸 assets/canteen/food/<key>.jpg（旧图 404 时才用）
 *   - 奶蛙厨师：assets/canteen/chef/{clay,ink,flat,chibi}.webp（4 款样式同画布；奶蛙不是鲨猪）
 *   - 底图：assets/canteen/bg-dusk.jpg
 * 以后加菜只改 core/economy.js 会静默退回 emoji——这个测试在提交前把半成品内容拦下来。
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
const oldFoodDir = join(root, 'assets', 'food');
const chefDir = join(artDir, 'chef');
const chefStyles = ['clay', 'ink', 'flat', 'chibi'];

const jpegMagic = (buf) => buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
const pngMagic = (buf) => buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
const webpMagic = (buf) => buf.length > 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP';
const pngSize = (buf) => ({ w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) });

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

test('食堂主视觉：旧 12 张实拍抠图齐全（assets/food/<key>.png，256×256 透明 PNG）', () => {
  for (const key of Object.keys(CATALOG)) {
    const file = join(oldFoodDir, key + '.png');
    assert.ok(existsSync(file), '缺主视觉：assets/food/' + key + '.png');
    const size = statSync(file).size;
    assert.ok(size > 50 * 1024 && size < 260 * 1024, key + '.png 体积异常：' + size + 'B');
    const buf = readFileSync(file);
    assert.ok(pngMagic(buf), key + '.png 不是 PNG');
    const dim = pngSize(buf);
    assert.equal(dim.w, 256, key + '.png 宽应为 256');
    assert.equal(dim.h, 256, key + '.png 高应为 256');
    assert.equal(buf[25], 6, key + '.png 应为 RGBA（透明底抠图）');
  }
});

test('食堂兜底：每道菜仍有一张 V4 手绘贴纸（assets/canteen/food/<key>.jpg，真实 JPEG）', () => {
  for (const key of Object.keys(CATALOG)) {
    const file = join(foodDir, key + '.jpg');
    assert.ok(existsSync(file), '缺素材：assets/canteen/food/' + key + '.jpg');
    const size = statSync(file).size;
    assert.ok(size > 2048 && size < 80 * 1024, key + '.jpg 体积异常：' + size + 'B（目标 4~60KB）');
    assert.ok(jpegMagic(readFileSync(file)), key + '.jpg 不是 JPEG');
  }
});

test('奶蛙厨师：4 款样式 WebP 齐全（同画布、带 alpha、体积受控）+ 旧名兼容别名', () => {
  for (const style of chefStyles) {
    const file = join(chefDir, style + '.webp');
    assert.ok(existsSync(file), '缺奶蛙厨师样式：assets/canteen/chef/' + style + '.webp');
    const size = statSync(file).size;
    assert.ok(size > 20 * 1024 && size < 120 * 1024, style + '.webp 体积异常：' + size + 'B（目标 20~120KB）');
    assert.ok(webpMagic(readFileSync(file)), style + '.webp 不是 WebP');
  }
  // 旧服务端白名单只认 ok/faint/hungry/thirsty；它们必须是 4 款样式的字节级别名（老进程 + 新客户端不空白/可换装）
  const aliases = { ok: 'clay', faint: 'ink', hungry: 'flat', thirsty: 'chibi' };
  for (const [alias, style] of Object.entries(aliases)) {
    const file = join(chefDir, alias + '.webp');
    assert.ok(existsSync(file), '缺兼容别名：assets/canteen/chef/' + alias + '.webp');
    assert.ok(readFileSync(file).equals(readFileSync(join(chefDir, style + '.webp'))), alias + '.webp 应与 ' + style + '.webp 字节一致');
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
    for (const name of ['chef/clay.webp', 'chef/ink.webp', 'chef/flat.webp', 'chef/chibi.webp', 'chef/ok.webp', 'chef/faint.webp', 'chef/hungry.webp', 'chef/thirsty.webp']) {
      const r = await fetch(base + name);
      assert.equal(r.status, 200, name + ' 应可访问');
      assert.equal(r.headers.get('content-type'), 'image/webp', name + ' MIME');
      assert.ok(webpMagic(Buffer.from(await r.arrayBuffer())), name + ' 响应应为 WebP');
    }
    // 用双重编码（%252e）避免 fetch 先把 .. 规范化掉；路由 decode 一次后必须拒绝穿越
    for (const name of ['bg-dusk.png', '../secret', 'food/%252e%252e%252f%252e%252e%252fpackage.json', 'food/unknown.jpg', 'food/snack.corn.svg', 'chef/unknown.webp', 'chef/full.webp', 'chef/old.webp', 'chef/clay.png', 'chef/%252e%252e%252fbg-dusk.jpg']) {
      const r = await fetch(base + name);
      assert.equal(r.status, 404, name + ' 必须 404（白名单/防穿越）');
    }
  } finally {
    await host.close();
    rmSync(dataHome, { recursive: true, force: true });
  }
});
