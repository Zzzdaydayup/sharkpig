import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { SERVE } from '../../core/fight.js';

const source = readFileSync(new URL('../../lib/client/parts/83-fight.js', import.meta.url), 'utf8');
const assetUrl = new URL('../../assets/food/fight.goldpot.png', import.meta.url);

test('金锅 v2 使用独立新素材，不再复用 snack.hotpot.png', () => {
  const a = source.indexOf('function feastDrawPot');
  const b = source.indexOf('function feastDrawFx', a);
  assert.ok(a > 0 && b > a, 'feastDrawPot 函数应存在');
  const block = source.slice(a, b);
  assert.match(block, /images\.food && images\.food\.goldpot/);
  assert.equal(block.includes('images.food.hotpot'), false, '金锅渲染不得再引用旧 hotpot 素材');
  assert.equal(block.includes('images.food && images.food.hotpot'), false, '金锅渲染不得再引用旧 hotpot 素材');
  assert.match(source, /loadImg\(API \+ '\/pic\/fight\.goldpot\.png'/);
  assert.equal(SERVE.radius, 96);
  assert.match(source, /potR:\s*F\.SERVE\.radius/);
  // 新锅约 322px 宽（r×3.35）；旧锅 142px（r×1.78）被放大到约 2.3 倍
  assert.match(block, /potW = r \* 3\.35/);
  // 用户 2026-12-16：锅上不要再写“金锅”二字；feastDrawPot 不再接收/绘制 label
  assert.match(block, /function feastDrawPot\(g, x, baseY\)/);
  assert.equal(source.includes("feastDrawPot(g, feast.potX, feast.potBase, '金 锅')"), false);
  assert.equal(block.includes('strokeText('), false);
});

test('新金锅素材存在、为 768 宽透明 PNG 且体积可控', () => {
  const buf = readFileSync(assetUrl);
  assert.equal(buf.subarray(1, 4).toString('ascii'), 'PNG');
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
  assert.equal(w, 768);
  assert.ok(h > 420 && h < 540, `unexpected height ${h}`);
  assert.ok(statSync(assetUrl).size < 220 * 1024, '素材应保持轻量（<220KB）');
  // 原始设计稿与抠像脚本可复现（设计目录）
  assert.ok(statSync(new URL('../../design/fight/pot-gen1.jpg', import.meta.url)).size > 50 * 1024);
  assert.ok(statSync(new URL('../../design/fight/key-pot.py', import.meta.url)).size > 1000);
});
