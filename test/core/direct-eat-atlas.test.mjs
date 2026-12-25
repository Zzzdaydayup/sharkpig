// 2026-12-25 直接喂接食动画回归：图集不能只剩「44 帧纯张嘴窗口」。
// 旧窗口化搜索把源片 121 帧裁成 28..71（loop cycle）→ 食物落地后仍一直张嘴，
// 没有合嘴/咀嚼/舔嘴，5s 后硬切。这里锁住：全 121 帧 one-shot、尾段在、union 不扩。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const DIR = fileURLToPath(new URL('../../assets/pet/atlas/', import.meta.url));
const atlas = JSON.parse(readFileSync(DIR + 'atlas.json', 'utf8'));
const NAME = '进食-张嘴接食';

test('直接喂接食恢复源片 121 帧 one-shot：旧 44 帧张开段 + p49/p50 补回合嘴/舔嘴尾段', () => {
  const a = atlas.actions[NAME];
  assert.ok(a, '缺少 ' + NAME);
  assert.equal(a.fps, 24);
  assert.equal(a.loop, false, '整段 5.04s 必须只播一次（loop:false），不能把张嘴段当 cycle 循环');
  assert.equal(a.frames.length, 121, '源片 121 帧/5.04s，不能只剩 44 帧窗口');
  // 旧 44 帧仍在 p42（28..71），补的 77 帧在 p49(63)/p50(14)。
  assert.deepEqual([...new Set(a.frames.map((f) => f.page))].sort(), ['p42', 'p49', 'p50']);
  assert.equal(a.frames.slice(28, 72).filter((f) => f.page === 'p42').length, 44);
  assert.equal(a.frames.slice(0, 28).concat(a.frames.slice(72)).filter((f) => f.page === 'p49').length, 63);
  assert.equal(a.frames.slice(0, 28).concat(a.frames.slice(72)).filter((f) => f.page === 'p50').length, 14);
  // 首帧是闭嘴待喂（203x268），末帧是舔嘴收尾（200x268），不是旧窗口的首尾张嘴。
  assert.deepEqual(a.frames[0].off, [101.58, 273]);
  assert.deepEqual(a.frames[0].rect.slice(2), [203, 268]);
  assert.deepEqual(a.frames[120].off, [98.58, 273]);
  assert.deepEqual(a.frames[120].rect.slice(2), [200, 269]);
  // union 必须仍是整图集旧值（桌宠 canvas 尺寸不变）。
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  for (const f of a.frames) {
    l = Math.min(l, -f.off[0]); t = Math.min(t, -f.off[1]);
    r = Math.max(r, -f.off[0] + f.rect[2]); b = Math.max(b, -f.off[1] + f.rect[3]);
  }
  assert.deepEqual([l, t, r, b], [-119.58, -281, 117.42, -3]);
});

test('新补 p49/p50 页：文件存在、所有帧矩形合法且互不重叠', () => {
  const pageById = new Map(atlas.pages.map((p) => [p.id, p]));
  for (const id of ['p49', 'p50']) {
    const p = pageById.get(id);
    assert.ok(p, '缺页 ' + id);
    assert.equal(p.image, 'atlas-' + id.slice(1) + '.webp');
    assert.ok(existsSync(DIR + p.image), '缺页文件 ' + p.image);
    assert.equal(p.w, 2048); assert.equal(p.h, 2048);
  }
  const rects = [];
  for (const [name, action] of Object.entries(atlas.actions)) {
    for (const f of action.frames) {
      const p = pageById.get(f.page);
      assert.ok(p, name + ' 引用了不存在的页 ' + f.page);
      const [x, y, w, h] = f.rect;
      assert.ok(w > 0 && h > 0 && x >= 0 && y >= 0 && x + w <= p.w && y + h <= p.h,
        name + ' rect 越界：' + JSON.stringify(f.rect));
      if (f.page === 'p49' || f.page === 'p50') rects.push({ name, page: f.page, x, y, w, h });
    }
  }
  for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
    const a = rects[i], c = rects[j];
    if (a.page !== c.page) continue;
    const overlap = a.x < c.x + c.w && c.x < a.x + a.w && a.y < c.y + c.h && c.y < a.y + a.h;
    assert.equal(overlap, false, '新补帧矩形重叠：' + JSON.stringify(a) + ' / ' + JSON.stringify(c));
  }
});
