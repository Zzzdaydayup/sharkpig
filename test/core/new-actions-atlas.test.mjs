// 2026-12-23 新增动作「老七拳」「乐恩脚」的图集不变量。
// 目的：保证追加不会扩大全图集的 union bbox（桌宠 canvas 尺寸不能变）、帧矩形合法、菜单 label 自成一组。
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const DIR = fileURLToPath(new URL('../../assets/pet/atlas/', import.meta.url));
const atlas = JSON.parse(readFileSync(DIR + 'atlas.json', 'utf8'));
const NEW = ['老七拳', '乐恩脚'];
const BEFORE_UNION = [-176.58, -337, 271.42, 20];

function union(actions) {
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  for (const a of Object.values(actions)) {
    for (const f of a.frames) {
      const L = -f.off[0], T = -f.off[1];
      l = Math.min(l, L); t = Math.min(t, T);
      r = Math.max(r, L + f.rect[2]); b = Math.max(b, T + f.rect[3]);
    }
  }
  return [l, t, r, b];
}

test('新动作「老七拳」「乐恩脚」：追加进 atlas，label 无 dash、24fps cycle', () => {
  for (const name of NEW) {
    const a = atlas.actions[name];
    assert.ok(a, '缺少动作 ' + name);
    assert.equal(a.fps, 24, name + ' 必须 24fps');
    assert.equal(a.loop, 'cycle', name + ' 必须可循环');
    assert.equal(a.label, name, name + ' 的 label 必须与 key 同名');
    assert.ok(!a.label.includes('-'), name + ' 的 label 不能含短横线（菜单会按短横线分组）');
    assert.ok(a.frames.length >= 60, name + ' 必须是完整动作而不是静帧：' + a.frames.length + ' 帧');
  }
  // 2026-12-23 返工：老七拳按原 GIF 81 帧 / 2.71s 的 24fps 重映射 = 65 帧；乐恩脚换成两条腿的正确版 = 121 帧。
  assert.equal(atlas.actions['老七拳'].frames.length, 65, '老七拳必须 65 帧（原 GIF 2.71s @24fps）');
  assert.equal(atlas.actions['乐恩脚'].frames.length, 121, '乐恩脚必须 121 帧（5.04s）');
  // 运行时页缓存默认 maxPages=3：一个动作不能散到 4 页（会超过页缓存，导致换页抖动）。
  for (const name of NEW) {
    const pageCount = new Set(atlas.actions[name].frames.map((f) => f.page)).size;
    assert.ok(pageCount <= 3, name + ' 不要跨超过 3 页（运行时 maxPages=3）：' + pageCount);
  }
});

test('新动作只引用新页 p46..p48；页面矩形合法、无重叠', () => {
  // 2026-12-25：直接喂接食补帧在后面的 p49..p50，不再属于这两个新动作的追加页。
  const newPages = atlas.pages.slice(46, 49);
  assert.deepEqual(newPages.map((p) => p.id), ['p46', 'p47', 'p48']);
  for (const p of newPages) {
    assert.equal(p.image, 'atlas-' + p.id.slice(1) + '.webp');
    assert.ok(existsSync(DIR + p.image), '缺页文件 ' + p.image);
  }
  const pageById = new Map(atlas.pages.map((p) => [p.id, p]));
  const newIds = new Set(newPages.map((p) => p.id));
  const rects = [];
  for (const name of NEW) {
    for (const f of atlas.actions[name].frames) {
      assert.ok(newIds.has(f.page), name + ' 帧引用了非新页：' + f.page);
      const p = pageById.get(f.page);
      const [x, y, w, h] = f.rect;
      assert.ok(w > 0 && h > 0 && x >= 0 && y >= 0 && x + w <= p.w && y + h <= p.h, name + ' rect 越界：' + JSON.stringify(f.rect));
      assert.ok(Number.isFinite(f.off[0]) && Number.isFinite(f.off[1]), name + ' off 非有限数');
      rects.push({ page: f.page, x, y, w, h });
    }
  }
  for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
    const a = rects[i], b = rects[j];
    if (a.page !== b.page) continue;
    const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    assert.equal(overlap, false, '新帧矩形重叠：' + JSON.stringify(a) + ' / ' + JSON.stringify(b));
  }
});

test('新帧 union bbox 不扩大原图集包围盒（不会改变桌宠 canvas 尺寸）', () => {
  const baseActions = Object.fromEntries(Object.entries(atlas.actions).filter(([k]) => !NEW.includes(k)));
  assert.equal(Object.keys(baseActions).length, 55, '原有 55 个动作不应被改动');
  assert.deepEqual(union(baseActions), BEFORE_UNION, '旧动作 union 必须保持原值');
  assert.deepEqual(union(atlas.actions), BEFORE_UNION, '追加后全图集 union 不能扩大');
  const nu = union(Object.fromEntries(NEW.map((k) => [k, atlas.actions[k]])));
  assert.ok(nu[0] >= BEFORE_UNION[0] && nu[1] >= BEFORE_UNION[1] && nu[2] <= BEFORE_UNION[2] && nu[3] <= BEFORE_UNION[3],
    '新帧 union 越出旧包围盒：' + JSON.stringify(nu));
});

test('旧 46 页页面定义保持不变，新动作页 46..48、直接喂补帧页 49..50 接续', () => {
  assert.equal(atlas.pages.length, 51);
  assert.equal(atlas.pages[45].id, 'p45');
  assert.equal(atlas.pages[45].image, 'atlas-45.webp');
  assert.deepEqual(atlas.pages.slice(46, 49).map((p) => p.image), ['atlas-46.webp', 'atlas-47.webp', 'atlas-48.webp']);
  assert.deepEqual(atlas.pages.slice(49).map((p) => p.id), ['p49', 'p50']);
  assert.deepEqual(atlas.pages.slice(49).map((p) => p.image), ['atlas-49.webp', 'atlas-50.webp']);
  assert.deepEqual(atlas.pages.map((p) => p.id).slice(0, 46), Array.from({ length: 46 }, (_, i) => 'p' + i));
});
