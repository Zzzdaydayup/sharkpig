/**
 * 运行时挂载接线的测试（无真实浏览器）—— R1 / T6 / T7
 *
 * 三部分：
 *   1) 纯函数：vm 直接加载 86-runtime-mount.js（不提供 DOM/React），验证
 *      offset / playKey / URL / 轮询间隔 / 摆位 / 拖拽换算 / 菜单项 / buildId；
 *      加载成功本身也证明顶层不碰 DOM。
 *   2) 行为：最小 React/DOM 桩 + 假渲染器，验证「轮询快照 → play/setPose」、
 *      settled 的一次性摆位、拖拽提交（不带 scale）、build 不匹配只 reload 一次、
 *      旧服务端快照兼容。
 *   3) 不验证 Canvas 绘制、真实层叠与 DPR；那些仍由真机验收。
 *
 * 重点回归：rev 每 100ms 都变，play 只认 action|at|mood，不能被 rev 带着 10Hz 重启。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const SOURCE = readFileSync(new URL('../../lib/client/parts/86-runtime-mount.js', import.meta.url), 'utf8');
const ATLAS = JSON.parse(readFileSync(new URL('../../assets/pet/atlas/atlas.json', import.meta.url), 'utf8'));
/** 当前真实图集经 computeBounds 得到的真实 bounds（测试不再只拿 319×297 的旧假值）。 */
const REAL_BOUNDS = (() => {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const action of Object.values(ATLAS.actions)) {
    for (const frame of action.frames) {
      const left = -frame.off[0];
      const top = -frame.off[1];
      minX = Math.min(minX, left);
      minY = Math.min(minY, top);
      maxX = Math.max(maxX, left + frame.rect[2]);
      maxY = Math.max(maxY, top + frame.rect[3]);
    }
  }
  return {
    w: maxX - minX, h: maxY - minY,
    anchorX: -minX, anchorY: -minY,
    sourceW: ATLAS.sourceSize[0], sourceH: ATLAS.sourceSize[1],
    sourceAnchorX: ATLAS.anchor[0], sourceAnchorY: ATLAS.anchor[1],
  };
})();

/** 在干净 vm 里加载片段，返回沙箱（globalThis.SPG_RUNTIME_MOUNT 在沙箱上）。 */
function loadPart(globals) {
  const sandbox = { console, ...(globals || {}) };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(SOURCE, sandbox, { filename: '86-runtime-mount.js' });
  return sandbox;
}

const part = loadPart();
const M = part.SPG_RUNTIME_MOUNT;

function closeTo(actual, expected, label, epsilon = 1e-9) {
  assert.ok(
    Math.abs(actual - expected) <= epsilon,
    (label || '值') + ' 不接近：' + actual + ' vs ' + expected,
  );
}

test('片段：不 import/export，顶层不依赖 DOM/React，并暴露纯函数与 RuntimeMount', () => {
  assert.equal(typeof M, 'object');
  assert.equal(M.version, 'r71-1');
  for (const name of [
    'clockOffset', 'playKey', 'atlasUrl', 'imageUrl', 'petLimits', 'interval', 'idle', 'buildId', 'displayScale',
    'isDefaultPose', 'placement', 'poseFromDelta', 'menuItems', 'viewport', 'normalizePose',
    'foodUrl', 'foodOverlay', 'zzzOverlay', 'zzzSprite', 'overlayItems', 'directFoodOverlay', 'speech', 'speechPlacement',
    'reactClip',
    'actionMenuNames', 'actionMenuVisible', 'actionMenuLabel',
    'actionMenuCluster',
    'isMoveAction',
    'actionPreviewMs',
  ]) {
    assert.equal(typeof M[name], 'function', name + ' 应是函数');
  }
  // 2026-12-25：点击池最终扩成动作菜单「互动」14 整组（点击回应5 + 小动作6 + 玩耍3），
  // 不再只限几个点击回应；全部动作必须真实存在于图集，轮转才有效。
  assert.ok(Array.isArray(M.reactClips), 'reactClips 应是数组');
  assert.equal(M.reactClips.join(','),
    'react,shy,tilt,点击回应-开心跃动,点击回应-比心,stretch,scratch,pat,shake,lookup,小动作-拍脸提神,celebrate,hop,玩耍-左右横跳');
  const interactionClips = Object.keys(ATLAS.actions).filter((name) =>
    M.actionMenuCluster(name, M.actionMenuLabel(name, ATLAS.actions[name])) === '互动');
  assert.equal(interactionClips.length, 14, '互动组应为 14 段');
  assert.deepEqual([...M.reactClips].sort(), interactionClips.slice().sort(),
    '点击池必须正好等于「互动」14 整组（不丢点击回应，也不再漏小动作/玩耍）');
  for (const name of M.reactClips) assert.ok(ATLAS.actions[name], '点击池引用了不存在的图集动作：' + name);
  assert.equal(typeof part.RuntimeMount, 'function');
  assert.doesNotMatch(SOURCE, /^\s*(?:import|export)\b/m);
});

test('位移动作判定：walk + 4 段移动 clip 为真；转向/其他动作为假（两处特判统一）', () => {
  assert.deepEqual([...M.moveActions], ['walk', '移动-小跑', '移动-摇摆走', '移动-滑行', '移动-蹦跳前进']);
  for (const action of ['walk', '移动-小跑', '移动-摇摆走', '移动-滑行', '移动-蹦跳前进']) {
    assert.equal(M.isMoveAction(action), true, action + ' 应判为位移动作');
  }
  for (const action of ['转向-原地转一圈', 'idle', 'react', 'aftertaste', 'sleep', '', null, undefined, 1]) {
    assert.equal(M.isMoveAction(action), false, String(action) + ' 不应判为位移动作');
  }
  // 统一判定：syncPose 的过渡和 handle 的 10Hz 续期都不再单独写 === 'walk'。
  assert.ok(!SOURCE.includes("snap.intent.action === 'walk'"), '不能残留只认 walk 的特判');
  assert.ok(SOURCE.includes('spgMountIsMoveAction(snap.intent.action)'), '两处都要走统一判定');
});

test('buildId：读取 bundle 注入的 SPG_BUILD；没有注入（纯片段/旧产物）返回空串', () => {
  assert.equal(M.buildId(), '', '测试沙箱没有注入常量 → 空串，build 检查跳过');
  const injected = loadPart({ SPG_BUILD: '9f2c00d34d8a11bc' });
  assert.equal(injected.SPG_RUNTIME_MOUNT.buildId(), '9f2c00d34d8a11bc');
});

test('displayScale：只认 display.scale 的有限正数；旧快照缺字段返回 null', () => {
  assert.equal(M.displayScale({ display: { scale: 0.65625 } }), 0.65625);
  assert.equal(M.displayScale({ display: { scale: 0 } }), null);
  assert.equal(M.displayScale({ display: { scale: -1 } }), null);
  assert.equal(M.displayScale({ display: { scale: '0.5' } }), null);
  assert.equal(M.displayScale({ pose: { scale: 0.5 } }), null);
  assert.equal(M.displayScale(null), null);
});

test('clockOffset：offset = serverNow - Date.now()，非法输入回 0', () => {
  assert.equal(M.clockOffset({ serverNow: 1_000_000 }, 999_400), 600);
  assert.equal(M.clockOffset({ serverNow: 1_000_000 }, 1_000_000), 0);
  // 宿主时钟落后本地：允许负偏移（不能夹到 0，否则时基会错）
  assert.equal(M.clockOffset({ serverNow: 500 }, 1_500), -1000);
  assert.equal(M.clockOffset({}, 1_500), 0);
  assert.equal(M.clockOffset(null, 1_500), 0);
  assert.equal(M.clockOffset({ serverNow: null }, 1_500), 0, 'Number(null)=0 不能当宿主时间');
  assert.equal(M.clockOffset({ serverNow: 'abc' }, 1_500), 0);
  assert.equal(M.clockOffset({ serverNow: 100 }, NaN), 0);
});

test('playKey：只认 action|at|mood，rev/intensity 不参与；缺 action 返回空串', () => {
  assert.equal(M.playKey({ action: 'idle', at: 1000, mood: 'ok', rev: 7, intensity: 0.3 }), 'idle|1000|ok');
  // rev 每拍都变：同一个动作身份必须得到同一个 key
  assert.equal(M.playKey({ action: 'idle', at: 1000, mood: 'ok', rev: 8 }), 'idle|1000|ok');
  assert.notEqual(M.playKey({ action: 'idle', at: 1001, mood: 'ok' }), 'idle|1000|ok');
  assert.notEqual(M.playKey({ action: 'idle', at: 1000, mood: 'busy' }), 'idle|1000|ok');
  assert.equal(M.playKey({ action: 'idle', at: 1000 }), 'idle|1000|', 'mood 缺失按空串');
  assert.equal(M.playKey({ action: 'idle', at: '1000', mood: 'ok' }), 'idle||ok', 'at 只认数字');
  assert.equal(M.playKey({ action: '', at: 1000, mood: 'ok' }), '');
  assert.equal(M.playKey({ at: 1000, mood: 'ok' }), '');
  assert.equal(M.playKey(null), '');
});

test('R5 speech：只认 speech + serverNow < until；缺失/过期/坏值返回 null', () => {
  assert.deepEqual(
    { ...M.speech({ serverNow: 1000, speech: { text: '早', at: 900, until: 2000 } }) },
    { text: '早', at: 900, until: 2000 },
  );
  assert.equal(M.speech({ serverNow: 2000, speech: { text: '早', at: 900, until: 2000 } }), null, '到 until 即过期');
  assert.equal(M.speech({ serverNow: 1000, speech: { text: '早', at: 900, until: 999 } }), null, '已过期');
  assert.equal(M.speech({ serverNow: 1000, speech: null }), null);
  assert.equal(M.speech({ serverNow: 1000 }), null);
  assert.equal(M.speech({ serverNow: 1000, speech: { text: '', until: 2000 } }), null);
  assert.equal(M.speech({ serverNow: 1000, speech: { text: '早', until: '2000' } }), null);
  assert.equal(M.speech({ serverNow: '1000', speech: { text: '早', until: 2000 } }), null);
  // 旧服务端没有 serverNow：不做本地时钟猜测，宁可不显示。
  assert.equal(M.speech({ speech: { text: '早', until: 2000 } }), null);
  assert.equal(M.speech(null), null);
});

test('R5 speechPlacement：底边距宠物顶 6px、水平居中、夹在视口内；坏输入返回 null', () => {
  const bounds = { w: 319, h: 297, anchorX: 152.58, anchorY: 285 };
  const vp = { w: 1000, h: 800 };
  const pose = { x: 0.5, y: 0.5, scale: 1, flip: false };

  // 宠物可见矩形：left=500-152.58=347.42, top=400-285=115, w=319 → 中心 506.92
  const placed = M.speechPlacement(bounds, pose, vp, { w: 120, h: 40 });
  closeTo(placed.left, 506.92 - 60, '水平居中');
  closeTo(placed.top, 115 - 6 - 40, '底边距宠物顶 6px（top = 宠物顶 - 6 - 气泡高）');

  // 贴左/贴右：气泡中心靠近视口边缘时夹到 8px 留白，不能出屏。
  const leftEdge = M.speechPlacement(bounds, { ...pose, x: 0.01 }, vp, { w: 120, h: 40 });
  assert.equal(leftEdge.left, 8);
  const rightEdge = M.speechPlacement(bounds, { ...pose, x: 0.99 }, vp, { w: 120, h: 40 });
  closeTo(rightEdge.left, 1000 - 120 - 8, '右侧留白');

  // 宠物贴顶：气泡也被夹到 8px，不出视口。
  const topEdge = M.speechPlacement(bounds, { ...pose, y: 0.01 }, vp, { w: 120, h: 40 });
  assert.equal(topEdge.top, 8);

  // 实测尺寸缺失（0）时仍给中心点，下一拍再校正。
  const unmeasured = M.speechPlacement(bounds, pose, vp, null);
  closeTo(unmeasured.left, 506.92);
  closeTo(unmeasured.top, 115 - 6);

  assert.equal(M.speechPlacement(null, pose, vp, { w: 1, h: 1 }), null);
  assert.equal(M.speechPlacement(bounds, null, vp, { w: 1, h: 1 }), null);
  assert.equal(M.speechPlacement(bounds, pose, null, { w: 1, h: 1 }), null);
  assert.equal(M.speechPlacement({ w: 0, h: 297, anchorX: 1, anchorY: 1 }, pose, vp, { w: 1, h: 1 }), null);
  assert.equal(M.speechPlacement(bounds, { ...pose, scale: 0 }, vp, { w: 1, h: 1 }), null);
});

test('atlasUrl：base/name 各自去重斜杠，空值退化', () => {
  assert.equal(M.atlasUrl('/sharkpig-games/runtime/atlas', 'atlas.json'), '/sharkpig-games/runtime/atlas/atlas.json');
  assert.equal(M.atlasUrl('/sharkpig-games/runtime/atlas/', 'atlas.json'), '/sharkpig-games/runtime/atlas/atlas.json');
  assert.equal(M.atlasUrl('/sharkpig-games/runtime/atlas///', '/atlas-0.webp'), '/sharkpig-games/runtime/atlas/atlas-0.webp');
  assert.equal(M.atlasUrl('', 'atlas.json'), 'atlas.json');
  assert.equal(M.atlasUrl('/base', ''), '/base');
  assert.equal(M.atlasUrl(null, 'x.webp'), 'x.webp');
  assert.equal(M.atlasUrl('/base', null), '/base');
});

test('imageUrl：相对 page.image 补 atlas 前缀；绝对路径/完整 URL 原样保留', () => {
  const base = '/sharkpig-games/runtime/atlas';
  assert.equal(M.imageUrl(base, 'atlas-0.webp'), base + '/atlas-0.webp');
  assert.equal(M.imageUrl(base + '/', 'atlas-3.webp'), base + '/atlas-3.webp');
  // 绝对路径 / data / blob / http 都不能被 base 二次拼接
  assert.equal(M.imageUrl(base, '/abs/atlas-0.webp'), '/abs/atlas-0.webp');
  assert.equal(M.imageUrl(base, 'data:image/webp;base64,AAAA'), 'data:image/webp;base64,AAAA');
  assert.equal(M.imageUrl(base, 'blob:http://127.0.0.1/abc'), 'blob:http://127.0.0.1/abc');
  assert.equal(M.imageUrl(base, 'https://cdn.example/atlas-0.webp'), 'https://cdn.example/atlas-0.webp');
  assert.equal(M.imageUrl(base, ''), '');
});

test('petLimits：物理边界用身体锚点，不让头/左右被裁到屏幕外', () => {
  const lim = M.petLimits(
    { w: 448, h: 357, anchorX: 176.58, anchorY: 337 },
    { w: 1262, h: 704 },
    0.65625,
  );
  closeTo(lim.left, 176.58 * 0.65625 / 1262, 'left 按 anchorX 算');
  closeTo(lim.right, 1 - (448 - 176.58) * 0.65625 / 1262, 'right 按身体右缘算');
  closeTo(lim.top, 337 * 0.65625 / 704, 'top 按 anchorY 算');
  closeTo(lim.floor, 1 - (357 - 337) * 0.65625 / 704 - 0.012, 'floor 让脚底留 1.2% 边');
  assert.ok(lim.right > lim.left && lim.floor > lim.top, '边界必须有序');
  assert.equal(M.petLimits(null, { w: 1, h: 1 }, 1), null);
  assert.equal(M.petLimits({ w: 1, h: 1 }, { w: 0, h: 1 }, 1), null);
  assert.equal(M.petLimits({ w: 1, h: 1 }, { w: 1, h: 1 }, 0), null);
});

test('interval：关闭/隐藏 1s；空闲 4Hz；活跃 10Hz（hidden 优先于 idle）', () => {
  assert.equal(M.interval(false, false, false), 1000);
  assert.equal(M.interval(false, false, true), 1000, '关闭时 idle 不生效');
  assert.equal(M.interval(false, true, true), 1000);
  assert.equal(M.interval(true, true, false), 1000);
  assert.equal(M.interval(true, true, true), 1000, 'hidden 一律 1s，不能被 idle 加快');
  assert.equal(M.interval(true, false, true), 250);
  assert.equal(M.interval(true, false, false), 100);
  assert.equal(M.interval(true, false), 100, '第三参缺省 = 非空闲（兼容旧调用）');
});

test('R4.4b idle：连续 3s 无新 play key 才退避；key 一变立刻回 100ms（假时钟/纯函数）', () => {
  const T0 = 1_000_000;
  assert.equal(M.idleAfterMs, 3000);
  assert.equal(M.idle(false, false, T0, T0 + 10_000), false, '关闭时不算空闲');
  assert.equal(M.idle(true, true, T0, T0 + 10_000), false, '页面隐藏不算空闲');
  assert.equal(M.idle(true, false, T0, T0 + 2999), false, '差 1ms 不满 3s');
  assert.equal(M.idle(true, false, T0, T0 + 3000), true, '满 3s 才空闲');
  assert.equal(M.idle(true, false, 0, T0), false, '没有计时基线（首个快照前）不算空闲');
  assert.equal(M.idle(true, false, NaN, T0), false);

  // 活跃：play key 刚变化（lastChangeAt = now）→ idle=false → 100ms。
  assert.equal(M.interval(true, false, M.idle(true, false, T0, T0 + 100)), 100);
  // 空闲：3s 无变化 → idle=true → 250ms。
  assert.equal(M.interval(true, false, M.idle(true, false, T0, T0 + 3000)), 250);
  // 变化后基线刷新：同一时刻从空闲立刻回到 100ms。
  const afterChange = T0 + 3200;
  assert.equal(M.interval(true, false, M.idle(true, false, afterChange, afterChange)), 100);
});

test('isDefaultPose：只认 0.5 / 0.92 / 1（容差 1e-3），flip 不参与；缺字段一律非默认', () => {
  assert.equal(M.isDefaultPose({ x: 0.5, y: 0.92, scale: 1, flip: false }), true);
  assert.equal(M.isDefaultPose({ x: 0.5004, y: 0.9204, scale: 1.0004, flip: true }), true);
  assert.equal(M.isDefaultPose({ x: 0.6, y: 0.92, scale: 1 }), false);
  assert.equal(M.isDefaultPose({ x: 0.5, y: 0.8, scale: 1 }), false);
  assert.equal(M.isDefaultPose({ x: 0.5, y: 0.92, scale: 1.2 }), false);
  assert.equal(M.isDefaultPose(null), false);
  assert.equal(M.isDefaultPose({ x: 0.5, y: 0.92 }), false);
});

test('placement：420/640 源宽缩放，右上角 margin 24/100，按源帧锚点算边缘；viewport 缺失返回 null', () => {
  const bounds = { w: 319, h: 297, anchorX: 152.58, anchorY: 285, sourceW: 640, sourceH: 360, sourceAnchorX: 318.58, sourceAnchorY: 337 };
  const vp = { w: 1920, h: 1080 };
  const p = M.placement(bounds, vp);
  const scale = 420 / 640;
  closeTo(p.scale, scale, 'scale');
  closeTo(p.x, (1920 - 24 - (640 - 318.58) * scale) / 1920, 'x');
  closeTo(p.y, (100 + 337 * scale) / 1080, 'y');
  assert.equal(p.flip, false);

  // 小视口：x/y 必须夹到 0..1，不能把宠物摆到屏外
  const tiny = M.placement(bounds, { w: 200, h: 200 });
  assert.ok(tiny.x >= 0 && tiny.x <= 1 && tiny.y >= 0 && tiny.y <= 1);

  assert.equal(M.placement(null, vp), null);
  assert.equal(M.placement(bounds, null), null);
  assert.equal(M.placement({ w: 0, h: 297 }, vp), null);
  assert.equal(M.placement(bounds, { w: 0, h: 1080 }), null);

  // 第三个参数 = 快照 display.scale：x/y 按同一比例对齐（换宠物宽度后不会偏）。
  const widened = M.placement(bounds, vp, 0.5);
  closeTo(widened.scale, 0.5, 'display scale');
  closeTo(widened.x, (1920 - 24 - (640 - 318.58) * 0.5) / 1920, 'display scale x');
  closeTo(widened.y, (100 + 337 * 0.5) / 1080, 'display scale y');
});

test('R4.1 foodOverlay：中心 x=anchorX、y=anchorY-h*0.55，长边=w*0.30 且保持宽高比', () => {
  const bounds = { w: 319, h: 297, anchorX: 152.58, anchorY: 285 };
  const side = 319 * 0.30;
  const centerY = 285 - 297 * 0.55;

  const landscape = { width: 100, height: 50 };
  const item = M.foodOverlay(bounds, landscape, 'snack.corn');
  closeTo(item.w, side, '横图长边');
  closeTo(item.h, side * 0.5, '短边按比例');
  closeTo(item.x, 152.58 - side / 2, '以 anchorX 为中心');
  closeTo(item.y, centerY - (side * 0.5) / 2, '以 anchorY-h*0.55 为中心');
  assert.equal(item.image, landscape);
  assert.equal(item.alpha, 1);

  const portrait = { width: 50, height: 100 };
  const p = M.foodOverlay(bounds, portrait, 'snack.corn');
  closeTo(p.h, side, '竖图长边取高');
  closeTo(p.w, side * 0.5, '竖图短边按比例');
  closeTo(p.x, 152.58 - (side * 0.5) / 2);
  closeTo(p.y, centerY - side / 2);

  // 未解码的 <img> 只有 naturalWidth/naturalHeight 时也能算。
  const imageEl = { naturalWidth: 64, naturalHeight: 32 };
  assert.ok(M.foodOverlay(bounds, imageEl));

  assert.equal(M.foodOverlay(null, landscape), null);
  assert.equal(M.foodOverlay({ w: 0, h: 297, anchorX: 1, anchorY: 2 }, landscape), null);
  assert.equal(M.foodOverlay(bounds, { width: 0, height: 0 }), null);
  assert.equal(M.foodOverlay(bounds, null), null);
});

test('foodOverlay(eat)：背身吃时食物藏到猪身正后方（anchorY-h*0.24），不再从下缘露杯', () => {
  const bounds = { w: 319, h: 297, anchorX: 152.58, anchorY: 285 };
  const img = { width: 100, height: 50 };
  const side = 319 * 0.30;
  const item = M.foodOverlay(bounds, img, 'snack.noodle', 'eat');
  closeTo(item.x, 152.58 - side / 2, 'x 仍以 anchorX 居中');
  closeTo(item.y, (285 - 297 * 0.24) - (side * 0.5) / 2, 'y 藏到猪身正后方（整张被遮）');
  assert.ok(item.y > M.foodOverlay(bounds, img).y, 'eat 的落点必须比默认落点低');
});

test('真实图集 bounds：eat 的方形食物整个藏到猪身后，不再露半截杯底', () => {
  const img = { width: 256, height: 256 };
  const item = M.foodOverlay(REAL_BOUNDS, img, 'snack.noodle', 'eat');
  assert.ok(item.x >= 0 && item.y >= 0, '左上不能为负');
  assert.ok(item.x + item.w <= REAL_BOUNDS.w + 1e-9, '右边不能超出 canvas');
  assert.ok(item.y + item.h <= REAL_BOUNDS.h + 1e-9, '底边不能超出 canvas：' + (item.y + item.h) + ' > ' + REAL_BOUNDS.h);
  closeTo(item.x + item.w / 2, REAL_BOUNDS.anchorX, '水平仍以 anchorX 居中');
  assert.ok(item.y + item.h < REAL_BOUNDS.anchorY, 'eat 时食物整个藏在猪身正后方，不得从脚下露出');
  assert.ok(item.y + item.h <= REAL_BOUNDS.h, '整张食物仍在 canvas 内');

  // 复现旧 bug：按原「脚边中心」不夹取时底边确实超过真实 bounds。
  const oldCenter = REAL_BOUNDS.anchorY - REAL_BOUNDS.h * 0.10;
  const oldBottom = oldCenter + REAL_BOUNDS.w * 0.30 / 2;
  assert.ok(oldBottom > REAL_BOUNDS.h, '旧几何底边越界（真实 bounds 下 foods 是 256 方形）');

  // 同一帧里叠的 zzz 也不能趁乱出界。
  const both = M.overlayItems(REAL_BOUNDS, img, { width: 96, height: 96 }, 'eat');
  for (const it of both) {
    assert.ok(it.x >= 0 && it.y >= 0 && it.x + it.w <= REAL_BOUNDS.w + 1e-9 && it.y + it.h <= REAL_BOUNDS.h + 1e-9, 'overlay 项出界');
  }
});

test('直接喂 directFoodOverlay：1.55s 出现 → 落到嘴心 → 3.5s 消失，alpha/尺寸收缩', () => {
  const bounds = {
    w: 319, h: 297, anchorX: 152.58, anchorY: 285,
    sourceW: 640, sourceH: 360, sourceAnchorX: 318.58, sourceAnchorY: 337,
  };
  const img = { width: 100, height: 50 };
  const at = (t) => M.directFoodOverlay(bounds, img, 'snack.corn', t);

  assert.equal(at(0), null, '还没出现');
  assert.equal(at(1.54), null, '1.55s 之前不显示');
  const appear = at(1.6);
  assert.ok(appear, '1.55s 食物从上方出现');
  assert.equal(appear.alpha, 1);
  closeTo(appear.x + appear.w / 2, 152.58, '水平仍对齐 anchorX');
  closeTo(appear.y + appear.h / 2, 4, '出现时中心在头顶上方（旧起点 4，不再压到嘴边）');
  assert.ok(appear.y < 0, '出现帧上半截在画布上缘之外：从上方落进来，位置比现在高');
  const topY = appear.y + appear.h / 2;
  assert.ok(topY < 60, '起点在画布上缘附近');

  const falling = at(2.5);
  assert.ok(falling && falling.y + falling.h / 2 > topY, '下落中');
  const mouth = at(3.2);
  // 素材实测嘴心 (u,v)=(0.498,0.52)，sourceAnchorY=337 → anchorY + (360*0.52 - 337) = 135.2
  closeTo(mouth.y + mouth.h / 2, 135.2, '3.2s 落到嘴心');
  closeTo(mouth.w, 319 * 0.30, '落嘴时还是原尺寸');

  const fallback = M.directFoodOverlay({ w: 319, h: 297, anchorX: 152.58, anchorY: 285 }, img, 'snack.corn', 3.2);
  closeTo(fallback.y + fallback.h / 2, 285 - 297 * 0.50, '缺 source 字段时退回 h*0.50');

  const shrink = at(3.3);
  assert.ok(shrink.w < mouth.w, '3.2–3.4s 向嘴心缩小');
  assert.ok(shrink.alpha < 1 && shrink.alpha > 0, '同时淡出');
  assert.equal(at(3.5), null, '3.5s 完全收尾');
  assert.equal(M.directFeedFx.endSec, 3.5);
});

test('真实图集 bounds：directFoodOverlay 从头顶上方落下（起点比贴边高）；进入后全程不越界', () => {
  const img = { width: 256, height: 256 };
  const first = M.directFoodOverlay(REAL_BOUNDS, img, 'snack.noodle', 1.56);
  assert.ok(first, '1.56s 已出现');
  assert.ok(first.y < 0, '出现时中心回到旧起点 4，食物上半截在画布外（从上方进入）');
  closeTo(first.y + first.h / 2, 4, '起点中心 = 4');
  for (let t = 2.5; t < 3.5; t += 0.05) {
    const item = M.directFoodOverlay(REAL_BOUNDS, img, 'snack.noodle', t);
    if (!item) continue;
    assert.ok(item.x >= -1e-9 && item.y >= -1e-9, `t=${t} 左上越界：${item.x},${item.y}`);
    assert.ok(item.x + item.w <= REAL_BOUNDS.w + 1e-9, `t=${t} 右边越界`);
    assert.ok(item.y + item.h <= REAL_BOUNDS.h + 1e-9, `t=${t} 底边越界`);
  }
});

test('petSourceRect：把运行时 pose 还原成旧 DOM 飞食要的 640×360 源帧屏幕 rect（嘴心对齐）', () => {
  const pose = { x: 0.5, y: 0.9, scale: SPG_DISPLAY_SCALE, flip: false };
  const viewport = { w: 1280, h: 900 };
  const rect = M.petSourceRect(REAL_BOUNDS, pose, viewport);
  assert.ok(rect, '有效 pose/bounds 必须返回 rect');
  closeTo(rect.w, REAL_BOUNDS.sourceW * SPG_DISPLAY_SCALE, '宽 = sourceW*scale');
  closeTo(rect.h, REAL_BOUNDS.sourceH * SPG_DISPLAY_SCALE, '高 = sourceH*scale');
  // 旧 paintFly 公式：mx = left + 0.498*w，my = top + 0.52*h；必须落到真实嘴心。
  const mx = rect.left + 0.498 * rect.w;
  const my = rect.top + 0.52 * rect.h;
  closeTo(mx, pose.x * viewport.w + pose.scale * (REAL_BOUNDS.sourceW * 0.498 - REAL_BOUNDS.sourceAnchorX), '嘴心 x 对齐（不是 448 包围盒的 0.498）', 1e-6);
  closeTo(my, pose.y * viewport.h + pose.scale * (REAL_BOUNDS.sourceH * 0.52 - REAL_BOUNDS.sourceAnchorY), '嘴心 y 对齐', 1e-6);
  assert.ok(Math.abs(mx - (rect.left + 0.498 * REAL_BOUNDS.w * pose.scale)) > 20, '若误用 canvas 包围盒宽度，x 会偏 >20px');
  assert.equal(M.petSourceRect(null, pose, viewport), null);
});

test('R4.1 foodUrl：/pic/<encodeURIComponent(key)>.png；空 key 返回空串', () => {
  assert.equal(M.foodUrl('snack.corn', '/sharkpig-games'), '/sharkpig-games/pic/snack.corn.png');
  assert.equal(M.foodUrl('a b', '/sharkpig-games'), '/sharkpig-games/pic/a%20b.png');
  assert.equal(M.foodUrl('snack.corn'), '/pic/snack.corn.png', 'base 缺省时退化为相对路径');
  assert.equal(M.foodUrl('', '/sharkpig-games'), '');
  assert.equal(M.foodUrl(null, '/sharkpig-games'), '');
});

test('R4.2 zzzOverlay：x=anchorX+w*0.18、y=anchorY-h*0.92、边长=max(12,w*0.28)', () => {
  const bounds = { w: 319, h: 297, anchorX: 152.58, anchorY: 285 };
  const item = M.zzzOverlay(bounds);
  const side = 319 * 0.28;
  closeTo(item.w, side, '边长取 w*0.28');
  closeTo(item.h, side, '正方形');
  closeTo(item.x, 152.58 + 319 * 0.18, 'x');
  closeTo(item.y, 285 - 297 * 0.92, 'y');
  assert.equal(item.alpha, 1);

  // 小尺寸宠物：边长有 12 的下限，但位置公式用的是原始 w/h（不能用夹过的边长反推）。
  const tiny = M.zzzOverlay({ w: 20, h: 30, anchorX: 10, anchorY: 40 });
  closeTo(tiny.w, 12, '下限 12');
  closeTo(tiny.h, 12, '下限 12');
  closeTo(tiny.x, 10 + 20 * 0.18, '小尺寸 x');
  closeTo(tiny.y, 40 - 30 * 0.92, '小尺寸 y');

  assert.equal(M.zzzOverlay(null), null);
  assert.equal(M.zzzOverlay(undefined), null);
  assert.equal(M.zzzOverlay({ w: 0, h: 297, anchorX: 1, anchorY: 2 }), null);
  assert.equal(M.zzzOverlay({ w: 319, h: 0, anchorX: 1, anchorY: 2 }), null);
  assert.equal(M.zzzOverlay({ w: 319, h: 297, anchorY: 2 }), null);
  assert.equal(M.zzzOverlay({ w: 319, h: 297, anchorX: NaN, anchorY: 2 }), null);
});

test('R4.2 zzzSprite：懒创建一次 96×96，画 3 个 Z；没有 document 返回 null', () => {
  assert.equal(M.zzzSprite(), null, '纯片段沙箱没有 document → null（调用方降级成只画食物）');

  const draws = [];
  const ctx = {
    font: '',
    lineWidth: 0,
    textAlign: '',
    textBaseline: '',
    lineJoin: '',
    strokeStyle: '',
    fillStyle: '',
    strokeText(text, x, y) {
      const size = parseInt(this.font.replace(/[^\d]/g, ''), 10);
      draws.push({ type: 'stroke', text, x, y, size });
    },
    fillText(text, x, y) { draws.push({ type: 'fill', text, x, y }); },
  };
  const canvas = { width: 0, height: 0, getContext: () => ctx };
  const sandbox = loadPart({ document: { createElement: () => canvas } });
  const sprite = sandbox.SPG_RUNTIME_MOUNT.zzzSprite();
  assert.equal(sprite, canvas);
  assert.equal(sprite.width, 96);
  assert.equal(sprite.height, 96);
  assert.equal(draws.filter((d) => d.type === 'fill').length, 3, '必须有 3 个 Z');
  for (const d of draws.filter((d) => d.type === 'fill')) assert.equal(d.text, 'Z');
  assert.deepEqual(draws.filter((d) => d.type === 'stroke').map((d) => d.text), ['Z', 'Z', 'Z'], '白字必须描边');
  const sizes = draws.filter((d) => d.type === 'stroke').map((d) => d.size);
  assert.ok(sizes.some((n) => Math.abs(n - 32) <= 6), '字号应约 32：' + sizes.join(','));
  assert.equal(sandbox.SPG_RUNTIME_MOUNT.zzzSprite(), canvas, '懒创建：第二次仍是同一个 canvas');
});

test('R4.2 overlayItems：只食物 / 只 zzz / 两者 [食物, zzz] / 都无 []；食物 under、zzz over', () => {
  const bounds = { w: 319, h: 297, anchorX: 152.58, anchorY: 285 };
  const food = { width: 64, height: 32 };
  const zzz = { width: 96, height: 96 };

  const onlyFood = M.overlayItems(bounds, food, null);
  assert.equal(onlyFood.length, 1);
  assert.equal(onlyFood[0].image, food);
  const foodGeo = M.foodOverlay(bounds, food);
  for (const key of ['x', 'y', 'w', 'h', 'alpha']) {
    assert.equal(onlyFood[0][key], foodGeo[key], '食物几何应与 foodOverlay 一致：' + key);
  }
  assert.equal(onlyFood[0].layer, 'under', '食物项必须是 under 层（被宠物遮挡）');

  const onlyZzz = M.overlayItems(bounds, null, zzz);
  assert.equal(onlyZzz.length, 1);
  assert.equal(onlyZzz[0].image, zzz);
  const geo = M.zzzOverlay(bounds);
  closeTo(onlyZzz[0].x, geo.x, 'zzz x');
  closeTo(onlyZzz[0].y, geo.y, 'zzz y');
  closeTo(onlyZzz[0].w, geo.w, 'zzz w');
  closeTo(onlyZzz[0].h, geo.h, 'zzz h');
  assert.equal(onlyZzz[0].alpha, 1);
  assert.equal(onlyZzz[0].layer, 'over', 'zzz 仍压在最上层');

  const both = M.overlayItems(bounds, food, zzz);
  assert.equal(both.length, 2);
  assert.equal(both[0].image, food, '食物在前');
  assert.equal(both[0].layer, 'under', '食物 under');
  assert.equal(both[1].image, zzz, 'zzz 在后（压在最上层）');
  assert.equal(both[1].layer, 'over', 'zzz over');

  assert.deepEqual([...M.overlayItems(bounds, null, null)], []);
  assert.deepEqual([...M.overlayItems(null, food, zzz)], [], 'bounds 不可用 → 不画');
  assert.deepEqual([...M.overlayItems({ w: 0, h: 0 }, food, zzz)], []);
});

test('poseFromDelta：dx/dy 累加成绝对位移再归一化；越界夹 0..1', () => {
  const base = { x: 0.5, y: 0.5, scale: 1.166666, flip: false };
  const vp = { w: 1000, h: 500 };
  const p = M.poseFromDelta(base, 100, 50, vp);
  closeTo(p.x, 0.6, 'x');
  closeTo(p.y, 0.6, 'y');
  closeTo(p.scale, base.scale, 'scale');
  assert.equal(p.flip, false);

  const clamped = M.poseFromDelta(base, 99999, -99999, vp);
  assert.deepEqual({ ...clamped }, { x: 1, y: 0, scale: base.scale, flip: false });

  const mirrored = M.poseFromDelta({ ...base, flip: -1 }, 0, 0, vp);
  assert.equal(mirrored.flip, true);

  assert.equal(M.poseFromDelta(base, 10, 10, null), null);
  assert.equal(M.poseFromDelta(base, 10, 10, { w: 0, h: 0 }), null);
});

test('menuItems：固定十项；旅行/打鲨猪/对话/设置/碎碎念/勿扰/动作都在', () => {
  assert.deepEqual([...M.menuItems(false)], ['🍅 番茄钟', '🐷 猪猪食堂', '🍀 旅行', '🥊 打鲨猪', '💬 对话', '⚙ 设置', '🔔 勿扰：关', '🌀 碎碎念', '🎬 动作', '⌨️ 敲键盘模式']);
  assert.deepEqual([...M.menuItems(true)], ['🍅 番茄钟', '🐷 猪猪食堂', '🍀 旅行', '🥊 打鲨猪', '💬 对话', '⚙ 设置', '🔕 勿扰：开', '🌀 碎碎念', '🎬 动作', '⌨️ 敲键盘模式']);
});

test('R70 动作菜单隐藏规则：状态/进食整组 + 两段回味隐藏；工作状态/点击回应/其他吃什么不受影响', () => {
  // 机制键即使 label 将来被改也隐藏。
  for (const name of ['sleep', 'eat', 'aftertaste']) {
    assert.equal(M.actionMenuVisible(name, ''), false, name + ' 必须隐藏');
  }
  // 按 label 前缀分组：状态 / 进食 整组（含状态-好饱-*、状态-昏迷-*、进食-*）。
  for (const label of ['状态-好饱-进入', '状态-好饱-循环', '状态-好饱-退出', '状态-昏迷-进入', '状态-昏迷-循环', '状态-昏迷-退出', '进食-快吃', '进食-张嘴接食', '进食-狼吞虎咽']) {
    assert.equal(M.actionMenuVisible('unlisted-key', label), false, '按 label 也应隐藏：' + label);
  }
  // 「吃什么」组只隐藏两段回味，另外两段保留。
  for (const label of ['吃什么-舔嘴回味', '吃什么-舔嘴回味-短']) {
    assert.equal(M.actionMenuVisible('unlisted-key', label), false, '回味必须隐藏：' + label);
  }
  for (const label of ['吃什么-啃玉米', '吃什么-捧肚打嗝']) {
    assert.equal(M.actionMenuVisible('unlisted-key', label), true, '不能误伤：' + label);
  }
  // 其他组不被隐藏：工作状态 / 点击回应 / 小动作 / 玩耍 / 碎碎念 / 番茄钟 …
  for (const [name, label] of [
    ['work', '工作状态-忙碌'], ['wait', '工作状态-等待'], ['react', '点击回应-挥手'], ['shy', '点击回应-害羞'],
    ['stretch', '小动作-伸懒腰'], ['celebrate', '玩耍-鼓掌'], ['hop', '玩耍-原地蹦两下'],
    ['idle', '待机'], ['walk', '移动-赶路'], ['悬空', '悬空'], ['番茄钟-站岗', '番茄钟-站岗'],
  ]) assert.equal(M.actionMenuVisible(name, label), true, '不能误藏 ' + name + '/' + label);
  // fight-* 战斗帧 / 空名永远不进菜单。
  assert.equal(M.actionMenuVisible('fight-walk', 'fight-walk'), false);
  assert.equal(M.actionMenuVisible('', '待机'), false);
  assert.equal(M.actionMenuVisible(null), false);

  // 真实 atlas：逐项独立判规则，可见项必须与规则完全一致（不写死总动作数，图集还在长）。
  const visible = [...M.actionMenuNames(ATLAS.actions)];
  const hidden = Object.keys(ATLAS.actions).filter((name) => {
    const label = (ATLAS.actions[name] && ATLAS.actions[name].label) || name;
    return name.startsWith('fight-') || label.startsWith('状态-') || label.startsWith('进食-')
      || label === '吃什么-舔嘴回味' || label === '吃什么-舔嘴回味-短'
      || name === 'sleep' || name === 'eat' || name === 'aftertaste';
  });
  assert.equal(new Set(visible).size, visible.length, '可见项不能重复');
  for (const name of hidden) assert.ok(!visible.includes(name), '隐藏项混进了菜单：' + name);
  for (const name of ['sleep', 'eat', 'aftertaste', '状态-好饱-循环', '状态-好饱-进入', '状态-好饱-退出', '状态-昏迷-进入', '状态-昏迷-退出', '进食-张嘴接食', '进食-狼吞虎咽', '吃什么-舔嘴回味']) {
    assert.ok(hidden.includes(name), '当前图集应命中隐藏规则：' + name);
    assert.ok(!visible.includes(name), '不应出现在可见项：' + name);
  }
  for (const name of ['work', 'wait', 'react', 'shy', 'idle', 'walk', 'lookup', '吃什么-啃玉米', '吃什么-捧肚打嗝', '工作状态-思考', '点击回应-比心']) {
    assert.ok(visible.includes(name), '非受限动作不应被误藏：' + name);
  }
  assert.equal(visible.length + hidden.length, Object.keys(ATLAS.actions).length, '每个 action 不是可见就是隐藏');
  // 入参异常退化为空菜单（openActionMenu 会直接 return），不抛。
  assert.deepEqual([...M.actionMenuNames(null)], []);
  assert.deepEqual([...M.actionMenuNames({})], []);
  assert.deepEqual([...M.actionMenuNames({ only: { label: '状态-新' }, ok: { label: '小动作-新' } })], ['ok']);
});

test('R71 动作菜单再聚类：13 个前缀组折叠成 4 个语义大类，可见项不增不减', () => {
  assert.deepEqual([...M.actionMenuClusterOrder], ['日常', '互动', '工作', '招牌']);
  const visible = [...M.actionMenuNames(ATLAS.actions)];
  const by = { '日常': [], '互动': [], '工作': [], '招牌': [] };
  for (const name of visible) {
    const label = M.actionMenuLabel(name, ATLAS.actions[name]);
    const cluster = M.actionMenuCluster(name, label);
    assert.ok(by[cluster], name + ' 应落到 4 个语义大类之一：' + cluster);
    by[cluster].push(name);
  }
  assert.deepEqual(by['日常'].slice().sort(), [
    'idle', 'walk', '悬空', '移动-小跑', '移动-摇摆走', '移动-滑行', '移动-蹦跳前进', '转向-原地转一圈',
    '碎碎念-叉腰叹气', '碎碎念-托腮发呆', '碎碎念-摊手耸肩',
  ].sort());
  assert.deepEqual(by['互动'].slice().sort(), [
    'react', 'shy', 'tilt', '点击回应-开心跃动', '点击回应-比心',
    'stretch', 'scratch', 'pat', 'shake', 'lookup', '小动作-拍脸提神',
    'celebrate', 'hop', '玩耍-左右横跳',
  ].sort());
  assert.deepEqual(by['工作'].slice().sort(), [
    'work', 'wait', '工作状态-思考', '工作状态-挺胸得意', '工作状态-摇头叹气', '工作状态-点头确认', '番茄钟-站岗',
  ].sort());
  assert.deepEqual(by['招牌'].slice().sort(), ['老七拳', '乐恩脚', '吃什么-啃玉米', '吃什么-捧肚打嗝'].sort());
  assert.equal(by['日常'].length + by['互动'].length + by['工作'].length + by['招牌'].length, visible.length, '聚类不丢不重');
  // 旧 13 个前缀组头不再作为菜单大类；新未知动作只进一个「其他」兜底类。
  for (const old of ['待机', '移动', '点击回应', '工作状态', '小动作', '玩耍', '吃什么', '悬空', '番茄钟', '碎碎念', '转向', '老七拳', '乐恩脚']) {
    assert.ok(!M.actionMenuClusterOrder.includes(old), old + ' 不应再作为大类');
  }
  assert.equal(M.actionMenuCluster('新动作', '新动作-测试'), '其他');
  assert.equal(M.actionMenuCluster('待机', '待机'), '日常');
  assert.equal(M.actionMenuCluster('老七拳', '老七拳'), '招牌');
  assert.equal(M.actionMenuCluster('', ''), '其他');
  // 普通对象原型键不能当聚类返回（constructor/toString/__proto__ 都要落到其他）。
  for (const proto of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
    assert.equal(M.actionMenuCluster(proto, proto), '其他', proto + ' 不能漏成原型值');
  }
});

test('normalizePose：只接受有限数字，flip 归一成 boolean；坏值返回 null', () => {
  assert.deepEqual({ ...M.normalizePose({ x: 0.2, y: 0.3, scale: 1.2, flip: true }) }, {
    x: 0.2, y: 0.3, scale: 1.2, flip: true,
  });
  assert.deepEqual({ ...M.normalizePose({ x: 2, y: -1, scale: 1, flip: -1 }) }, {
    x: 1, y: 0, scale: 1, flip: true,
  });
  assert.equal(M.normalizePose({ x: '0.2', y: 0.3, scale: 1 }), null);
  assert.equal(M.normalizePose({ x: 0.2, y: 0.3, scale: 0 }), null);
  assert.equal(M.normalizePose(null), null);
});

test('84-runtime.bounds()：返回 319×297 与锚点；scale≠1 时 transform 仍把锚点放到 pose*vw/vh', () => {
  const source = readFileSync(new URL('../../lib/client/parts/84-runtime.js', import.meta.url), 'utf8');
  const canvas = {
    width: 0,
    height: 0,
    style: {},
    getContext() {
      return {
        imageSmoothingEnabled: true,
        setTransform() {},
        clearRect() {},
        drawImage() {},
      };
    },
  };
  const container = {
    clientWidth: 800,
    clientHeight: 600,
    appendChild() {},
    removeChild() {},
  };
  const sandbox = { console, Promise };
  sandbox.globalThis = sandbox;
  sandbox.window = { devicePixelRatio: 1 };
  sandbox.document = {
    visibilityState: 'visible',
    createElement: () => canvas,
    addEventListener() {},
    removeEventListener() {},
  };
  vm.runInNewContext(source, sandbox, { filename: '84-runtime.js' });
  const RT = sandbox.SPG_RUNTIME;
  const page = { id: 'p', image: 'p.webp', w: 600, h: 600 };
  const frame = { page: 'p', rect: [10, 10, 319, 297], off: [152.58, 285] };
  const action = (loop) => ({ fps: 24, loop, frames: [frame] });
  const atlas = {
    version: 1,
    character: 'sharkpig',
    sourceSize: [640, 360],
    anchor: [318.58, 337],
    pages: [page],
    actions: {
      idle: action('cycle'),
      walk: action('cycle'),
      eat: action('cycle'),
      react: action('cycle'),
      work: action('cycle'),
      wait: action('cycle'),
      sleep: action('pingpong'),
      stretch: action('pingpong'),
      celebrate: action('cycle'),
    },
  };
  const renderer = RT.createRenderer({ container, atlas, now: () => 0, raf: () => 0, cancelRaf: () => {} });
  // R69：点击 squash 是渲染器能力；挂载层在点击命中时调用（静态档返回 false）。
  assert.equal(typeof renderer.squash, 'function');
  assert.equal(renderer.squash(), true);

  const bounds = renderer.bounds();
  assert.deepEqual({ ...bounds }, { w: 319, h: 297, anchorX: 152.58, anchorY: 285, sourceW: 640, sourceH: 360, sourceAnchorX: 318.58, sourceAnchorY: 337 });
  assert.deepEqual({ ...renderer.stats().bounds }, { w: 319, h: 297, anchorX: 152.58, anchorY: 285, sourceW: 640, sourceH: 360, sourceAnchorX: 318.58, sourceAnchorY: 337 });

  // 锚点 = (0.7*800, 0.5*600) = (560, 300)；translate 不乘 scale → 560-152.58 / 300-285。
  renderer.setPose({ x: 0.7, y: 0.5, scale: 2, flip: false });
  assert.equal(canvas.style.transformOrigin, '152.58px 285px');
  const parseTransform = (text) => {
    const m = /translate\(([-\d.]+)px,([-\d.]+)px\) scale\(([-\d.]+),([-\d.]+)\)/.exec(text);
    assert.ok(m, 'transform 格式不符：' + text);
    return m.slice(1).map(Number);
  };
  const doubled = parseTransform(canvas.style.transform);
  closeTo(doubled[0], 407.42, 'translate x');
  closeTo(doubled[1], 15, 'translate y');
  closeTo(doubled[2], 2, 'scale x');
  closeTo(doubled[3], 2, 'scale y');

  // 同一公式在旧桌宠 scale=420/360 下：平移仍是「目标锚点 - 未缩放锚点」。
  const scale = 420 / 360;
  renderer.setPose({ x: 0.5, y: 0.5, scale, flip: false });
  const placed = parseTransform(canvas.style.transform);
  closeTo(placed[0], 400 - 152.58, '旧尺寸 translate x');
  closeTo(placed[1], 15, '旧尺寸 translate y');
  closeTo(placed[2], scale, '旧尺寸 scale x');
  closeTo(placed[3], scale, '旧尺寸 scale y');
});

// ── 行为测试：最小 React/DOM 桩 + 假渲染器 ────────────────────────────────
// 不实现 Canvas/Shadow DOM 的真实语义，真实渲染由真机验收。

function makeElement(tag) {
  const el = {
    tag,
    style: {},
    attrs: {},
    children: [],
    textContent: '',
    id: '',
    parentNode: null,
    listeners: {},
    setAttribute(name, value) { this.attrs[name] = String(value); },
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
    },
    removeAttribute(name) { delete this.attrs[name]; },
    appendChild(child) {
      if (child.parentNode && child.parentNode.removeChild) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.children.push(child);
      return child;
    },
    removeChild(child) {
      const index = this.children.indexOf(child);
      if (index >= 0) this.children.splice(index, 1);
      if (child.parentNode === this) child.parentNode = null;
      return child;
    },
    addEventListener(type, handler) {
      (this.listeners[type] || (this.listeners[type] = [])).push(handler);
    },
    removeEventListener(type, handler) {
      this.listeners[type] = (this.listeners[type] || []).filter((entry) => entry !== handler);
    },
    dispatch(type, event) {
      for (const handler of this.listeners[type] || []) handler.call(this, event || { type, target: this });
    },
    querySelector(selector) { return queryIn(this, selector); },
    contains(node) {
      let cur = node;
      while (cur) {
        if (cur === this) return true;
        cur = cur.parentNode;
      }
      return false;
    },
    get firstChild() { return this.children[0] || null; },
  };
  // R4.2：zzz 精灵用离屏 canvas 画字；桩只需要能设尺寸 + 2d context。
  if (tag === 'canvas') {
    el.width = 0;
    el.height = 0;
    el.drawLog = [];
    const ctx = {
      font: '',
      lineWidth: 0,
      textAlign: '',
      textBaseline: '',
      lineJoin: '',
      strokeStyle: '',
      fillStyle: '',
      strokeText(text, x, y) { el.drawLog.push({ type: 'stroke', text, x, y }); },
      fillText(text, x, y) { el.drawLog.push({ type: 'fill', text, x, y }); },
    };
    el.getContext = () => ctx;
  }
  return el;
}

/** 只支持测试用到的选择器：标签名 / [attr] / [attr="value"]（递归子节点）。 */
function queryIn(root, selector) {
  const tag = /^[A-Za-z][\w-]*$/.test(String(selector || '')) ? String(selector) : '';
  const m = tag ? null : /^\[([\w-]+)(?:="([^"]*)")?\]$/.exec(String(selector || ''));
  if (!tag && !m) return null;
  function walk(node) {
    for (const child of node.children || []) {
      if (tag) {
        if (child.tag === tag) return child;
      } else if (child.attrs && child.attrs[m[1]] !== undefined
        && (m[2] === undefined || child.attrs[m[1]] === m[2])) return child;
      const found = walk(child);
      if (found) return found;
    }
    return null;
  }
  return walk(root);
}

function makeMountHarness(options = {}) {
  let now = 1000;
  let nextTimerId = 1;
  const timers = new Map();
  const plays = [];
  const poses = [];
  const poseOpts = [];
  const posts = [];
  const menuPosts = [];
  const overlays = [];
  const fetches = [];
  const warnings = [];
  const storage = new Map();
  let reloads = 0;
  let inputHandler = null;
  let snapshot = { ok: true, enabled: false, reason: 'disabled' };
  let dnd = false;
  const failPic = options.failPic === true;
  const atlas = { version: 1, pages: [], actions: options.atlasActions || {} };

  const head = makeElement('head');
  const shadow = makeElement('shadow-root');
  shadow.attach = true;
  const canvas = makeElement('canvas');
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, right: 320, bottom: 300, width: 320, height: 300 });
  const root = {
    shadowRoot: null,
    style: {},
    attachShadow(options) { this.mode = options.mode; this.shadowRoot = shadow; return shadow; },
  };
  const docListeners = {};
  const document = {
    head,
    documentElement: makeElement('html'),
    hidden: false,
    visibilityState: 'visible',
    createElement: makeElement,
    getElementById(id) {
      function walk(node) {
        for (const child of node.children || []) {
          if (child.id === id) return child;
          const found = walk(child);
          if (found) return found;
        }
        return null;
      }
      return walk(head) || walk(document.documentElement);
    },
    addEventListener(type, handler) {
      (docListeners[type] || (docListeners[type] = [])).push(handler);
    },
    removeEventListener(type, handler) {
      docListeners[type] = (docListeners[type] || []).filter((entry) => entry !== handler);
    },
    dispatch(type, event) {
      for (const handler of (docListeners[type] || []).slice()) handler(event || { type });
    },
  };
  const winListeners = [];
  const window = {
    innerWidth: 1920,
    innerHeight: 1080,
    devicePixelRatio: 1,
    addEventListener(type, handler, options) {
      winListeners.push({ type, handler, capture: options === true || !!(options && options.capture) });
    },
    removeEventListener(type, handler, options) {
      const capture = options === true || !!(options && options.capture);
      for (let i = winListeners.length - 1; i >= 0; i -= 1) {
        const entry = winListeners[i];
        if (entry.type === type && entry.handler === handler && entry.capture === capture) winListeners.splice(i, 1);
      }
    },
    /** 模拟真实事件：按注册顺序调用（本套件里 contextmenu 只有 capture 监听）。 */
    dispatch(type, event) {
      for (const entry of winListeners.slice()) {
        if (entry.type !== type) continue;
        entry.handler(event);
        if (event && event.__immediateStopped) break;
      }
    },
    listenerCount(type) { return winListeners.filter((entry) => entry.type === type).length; },
  };
  const hitCalls = [];
  let hitTarget = false;
  let rendererContainer = null;
  const renderer = {
    mount() {
      if (rendererContainer && canvas.parentNode !== rendererContainer) rendererContainer.appendChild(canvas);
    },
    play(intent) { plays.push(intent); },
    hasAction(name) { return typeof name === 'string' && name.length > 0; },
    setPose(pose, opts) { poses.push({ ...pose }); poseOpts.push(opts || null); },
    setOverlay(items) { overlays.push(items === null ? null : Array.from(items)); },
    bounds() { return { w: 319, h: 297, anchorX: 152.58, anchorY: 285, sourceW: 640, sourceH: 360, sourceAnchorX: 318.58, sourceAnchorY: 337 }; },
    hitTest(x, y) { hitCalls.push([x, y]); return hitTarget; },
    destroy() {},
  };

  const resp = (obj) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(obj) });
  const blobResp = (blob) => Promise.resolve({ ok: true, status: 200, blob: () => Promise.resolve(blob) });
  const sandboxConsole = {
    log: console.log,
    error: console.error,
    warn(message) { warnings.push(String(message)); },
  };
  const sandbox = {
    console: sandboxConsole,
    API: '/sharkpig-games',
    Promise, JSON, Math, Number, Array, Object,
    setTimeout(fn, ms) {
      const id = nextTimerId;
      nextTimerId += 1;
      timers.set(id, { fn, at: now + Math.max(0, ms) });
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
    Date: { now: () => now },
    document,
    window,
    sessionStorage: {
      getItem(key) { return storage.has(key) ? storage.get(key) : null; },
      setItem(key, value) { storage.set(key, String(value)); },
      removeItem(key) { storage.delete(key); },
    },
    location: { reload() { reloads += 1; } },
  };
  // 模拟构建脚本注入的 `var SPG_BUILD`；传 build:'' 可模拟没有注入的旧 bundle。
  sandbox.SPG_BUILD = options.build === undefined ? 'test-build-1' : options.build;
  sandbox.globalThis = sandbox;
  sandbox.SPG_RUNTIME = {
    createRenderer(options) {
      inputHandler = options.onInput;
      rendererContainer = options.container;
      return renderer;
    },
  };
  if (options.fightUI) sandbox.SPG_FIGHT_UI = options.fightUI;
  sandbox.createImageBitmap = (blob) => Promise.resolve({ width: 64, height: 32, blob });
  sandbox.fetch = (url, opts) => {
    const u = String(url);
    fetches.push(u);
    const body = opts && opts.body ? JSON.parse(opts.body) : null;
    if (u.includes('/pic/')) {
      return failPic
        ? Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({}) })
        : blobResp({ url: u });
    }
    if (u.endsWith('/atlas.json')) return resp(atlas);
    if (u.endsWith('/runtime/input')) {
      posts.push(body);
      if (body && body.type === 'pose') {
        // 假宿主与真实宿主的 T4/T5 同语义：忽略客户端 scale（尺寸单源），落定 settled=true，
        // 下一次 /runtime 快照带上新位置。
        const current = snapshot.pose || {};
        const displayScale = snapshot.display && snapshot.display.scale;
        const scale = Number.isFinite(body.scale)
          ? body.scale
          : (Number.isFinite(displayScale) ? displayScale : current.scale);
        snapshot = {
          ...snapshot,
          pose: { ...current, x: body.x, y: body.y, scale, flip: body.flip === true, settled: true },
        };
      }
      return resp({ ok: true });
    }
    if (u.endsWith('/runtime')) return resp({ ...snapshot, pose: { ...(snapshot.pose || {}) } });
    if (u.endsWith('/state')) return resp({ settings: { dnd } });
    if (u.endsWith('/travel/tick')) return resp({ ok: true, dnd, trip: { status: 'idle' } });
    if (u.endsWith('/menu/action')) { menuPosts.push(body); return resp({ ok: true }); }
    return resp({ ok: true });
  };
  let effect = null;
  const ref = { current: root };
  sandbox.React = {
    useRef: () => ref,
    useEffect: (fn) => { effect = fn; },
  };
  sandbox.h = (type, props) => ({ type, props });
  vm.runInNewContext(SOURCE, sandbox, { filename: '86-runtime-mount.js' });
  sandbox.RuntimeMount();
  const cleanup = effect();

  async function flush() {
    for (let i = 0; i < 10; i += 1) await Promise.resolve();
  }

  return {
    plays,
    poses,
    poseOpts,
    posts,
    menuPosts,
    overlays,
    fetches,
    warnings,
    storage,
    shadow,
    document,
    window,
    canvas,
    root,
    renderer,
    sandbox,
    hitCalls,
    flush,
    get reloads() { return reloads; },
    get inputHandler() { return inputHandler; },
    setSnapshot(next) { snapshot = next; },
    setDnd(value) { dnd = !!value; },
    setHitTarget(value) { hitTarget = !!value; },
    async step(ms = 100) {
      now += ms;
      const due = [];
      for (const [id, timer] of timers) {
        if (timer.at <= now) { timers.delete(id); due.push(timer); }
      }
      for (const timer of due) timer.fn();
      await flush();
    },
    cleanup,
  };
}

/** 构造一份 enabled 快照；serverNow 固定（本组测试只看 playKey，不看时基）。 */
function enabledSnapshot(intent) {
  return {
    ok: true,
    enabled: true,
    rev: intent.rev,
    serverNow: 1_700_000_000_000,
    intent,
    pose: { x: 0.5, y: 0.92, scale: 1, flip: false },
    atlas: { base: '/sharkpig-games/runtime/atlas', version: 1 },
  };
}

/** ADR-002 §2.4 的新服务端快照：build + display + pose.settled。 */
const SPG_DISPLAY_SCALE = 420 / 640;
const SPG_DISPLAY = { sourceWidth: 640, sourceHeight: 360, petWidth: 420, scale: SPG_DISPLAY_SCALE };

function builtSnapshot(options = {}) {
  return {
    ok: true,
    enabled: true,
    rev: options.rev || 1,
    serverNow: 1_700_000_000_000,
    intent: options.intent || { rev: 1, action: 'idle', at: 5000, mood: 'ok' },
    pose: options.pose || { x: 0.5, y: 0.92, scale: SPG_DISPLAY_SCALE, flip: false, settled: false },
    atlas: { base: '/sharkpig-games/runtime/atlas', version: 1 },
    build: { id: options.buildId || 'test-build-1', ok: true },
    display: { ...SPG_DISPLAY, ...(options.display || {}) },
    overlay: options.overlay === undefined ? null : options.overlay,
    effects: options.effects === undefined ? [] : options.effects,
    speech: options.speech === undefined ? null : options.speech,
  };
}

/** 挂载后推进到第一份 enabled 快照处理完（atlas→createRenderer→首次 play）。 */
async function startEnabled(intent, options) {
  const harness = makeMountHarness(options);
  harness.setSnapshot(enabledSnapshot(intent));
  await harness.step(16);
  assert.equal(harness.plays.length, 1, '首个 intent 必须 play 一次');
  return harness;
}

/** 本 harness 里所有 pose POST（拖拽/摆位都算）。 */
function collectPosePosts(harness) {
  return harness.posts.filter((body) => body && body.type === 'pose');
}

test('挂载：同 action/at/mood、rev 变 5 次 → play 仍 1 次，setPose 5 次', async () => {
  const harness = await startEnabled({ rev: 1, action: 'idle', at: 5000, mood: 'ok' });
  const posesBefore = harness.poses.length;

  for (let rev = 2; rev <= 6; rev += 1) {
    harness.setSnapshot(enabledSnapshot({ rev, action: 'idle', at: 5000, mood: 'ok' }));
    await harness.step(100);
  }

  assert.equal(harness.plays.length, 1, 'rev 变化绝不能重新 play');
  assert.equal(harness.poses.length - posesBefore, 5, '每个 enabled 快照都要 setPose');
  harness.cleanup();
});

test('挂载：at 变（动作重启）→ play 2 次', async () => {
  const harness = await startEnabled({ rev: 1, action: 'walk', at: 5000, mood: 'ok' });

  harness.setSnapshot(enabledSnapshot({ rev: 2, action: 'walk', at: 6200, mood: 'ok' }));
  await harness.step(100);

  assert.equal(harness.plays.length, 2, 'at 变了是新动作，必须重播');
  assert.equal(harness.plays[1].at, 6200);
  harness.cleanup();
});

test('挂载：mood 变（working→waiting）→ play 2 次', async () => {
  const harness = await startEnabled({ rev: 1, action: 'work', at: 5000, mood: 'busy' });

  harness.setSnapshot(enabledSnapshot({ rev: 2, action: 'work', at: 5000, mood: 'waiting' }));
  await harness.step(100);

  assert.equal(harness.plays.length, 2, 'mood 变了也要重播');
  assert.equal(harness.plays[1].mood, 'waiting');
  harness.cleanup();
});

test('T6 settled:true：只按快照渲染，不发起任何 pose POST', async () => {
  const harness = makeMountHarness();
  harness.setSnapshot(builtSnapshot({
    pose: { x: 0.81, y: 0.45, scale: SPG_DISPLAY_SCALE, flip: true, settled: true },
  }));
  await harness.step(16);
  for (let i = 0; i < 4; i += 1) await harness.step(100);

  assert.equal(collectPosePosts(harness).length, 0, 'settled:true 绝不能写 pose');
  const last = harness.poses.at(-1);
  closeTo(last.x, 0.81, 'x');
  closeTo(last.y, 0.45, 'y');
  closeTo(last.scale, SPG_DISPLAY_SCALE, 'scale 来自 snap.pose.scale');
  assert.equal(last.flip, true);
  assert.equal(harness.reloads, 0, 'build 相同不刷新');
  harness.cleanup();
});

test('T6 settled:false + bounds 就绪：恰好一次 POST，body 含 build、不含 scale，scale 用 display.scale', async () => {
  const harness = makeMountHarness({ build: 'client-build-1' });
  harness.setSnapshot(builtSnapshot({ buildId: 'client-build-1' }));
  await harness.step(16);

  const sentList = collectPosePosts(harness);
  assert.equal(sentList.length, 1, '首次摆位必须提交且只提交一次');
  const sent = sentList[0];
  const scale = SPG_DISPLAY_SCALE;
  closeTo(sent.x, (1920 - 24 - (640 - 318.58) * scale) / 1920, 'x');
  closeTo(sent.y, (100 + 337 * scale) / 1080, 'y');
  assert.equal(sent.flip, false);
  assert.equal(sent.build, 'client-build-1', '姿态写入必须带 build id');
  assert.equal('scale' in sent, false, '客户端不得提交 scale（尺寸是服务端配置）');

  // 本地乐观跟手：提交那一拍就已经按 display.scale / 右上角 setPose。
  const localPose = harness.poses[0];
  closeTo(localPose.x, sent.x, 'local x');
  closeTo(localPose.y, sent.y, 'local y');
  closeTo(localPose.scale, scale, 'local scale = display.scale');

  for (let i = 0; i < 5; i += 1) await harness.step(100);
  assert.equal(collectPosePosts(harness).length, 1, '回显后的快照不得重复摆位');
  harness.cleanup();
});

test('T6 settled:false 且宿主 pose 非默认：仍按 settled 摆一次，不再用“默认 pose”反推', async () => {
  const harness = makeMountHarness({ build: 'client-build-1' });
  harness.setSnapshot(builtSnapshot({
    buildId: 'client-build-1',
    pose: { x: 0.2, y: 0.3, scale: 1.2, flip: true, settled: false },
  }));
  await harness.step(16);

  const sent = collectPosePosts(harness)[0];
  assert.ok(sent, 'settled:false 必须摆位（不管宿主当前值像不像默认 pose）');
  closeTo(sent.x, (1920 - 24 - (640 - 318.58) * SPG_DISPLAY_SCALE) / 1920, 'x 仍按右上角');
  closeTo(sent.y, (100 + 337 * SPG_DISPLAY_SCALE) / 1080, 'y 仍按右上角');
  assert.equal(sent.flip, true, 'flip 跟宿主一致');
  assert.equal('scale' in sent, false, '摆位也不提交 scale');
  harness.cleanup();
});

test('T6 旧服务端快照（无 build/display/settled）：不崩、不摆位、按 pose.scale 渲染', async () => {
  const harness = makeMountHarness({ build: 'client-build-1' });
  // 宿主仍是默认 pose：旧逻辑会摆位；新逻辑只认 settled，必须什么都不写。
  harness.setSnapshot(enabledSnapshot({ rev: 1, action: 'idle', at: 5000, mood: 'ok' }));
  await harness.step(16);
  await harness.step(100);

  assert.equal(collectPosePosts(harness).length, 0, '无 settled 不得自动摆位（部署顺序安全）');
  assert.deepEqual({ ...harness.poses.at(-1) }, { x: 0.5, y: 0.92, scale: 1, flip: false });

  // 旧快照里的任意 scale 都照原样渲染，客户端不重算。
  const legacy = enabledSnapshot({ rev: 2, action: 'idle', at: 5000, mood: 'ok' });
  legacy.pose = { x: 0.3, y: 0.4, scale: 1.2, flip: true };
  harness.setSnapshot(legacy);
  await harness.step(100);
  assert.deepEqual({ ...harness.poses.at(-1) }, { x: 0.3, y: 0.4, scale: 1.2, flip: true });
  assert.equal(collectPosePosts(harness).length, 0);
  assert.equal(harness.reloads, 0, '无 build 字段 → 跳过 build 检查');
  assert.equal(harness.warnings.length, 0);
  harness.cleanup();
});

test('T6 拖拽：dx/dy 累加成绝对位移，拖动中本地跟手，dragend 只提交 x/y/flip/build（不带 scale）', async () => {
  const harness = await startEnabled({ rev: 1, action: 'idle', at: 5000, mood: 'ok' }, { build: 'client-build-1' });
  await harness.flush();
  // 这条测的是“拖拽落点即写”的旧语义；物理抛掷另测，先关掉。
  harness.window.__spgPhysicsOn = false;
  const startPose = harness.poses.at(-1);
  const posePostsBefore = collectPosePosts(harness).length;
  const clicksBefore = harness.posts.filter((body) => body && body.type === 'click').length;

  harness.inputHandler({ type: 'drag', dx: 100, dy: 50 });
  harness.inputHandler({ type: 'drag', dx: 20, dy: 10 });

  const expected = M.poseFromDelta(startPose, 120, 60, { w: 1920, h: 1080 });
  const dragged = harness.poses.at(-1);
  closeTo(dragged.x, expected.x, 'drag x');
  closeTo(dragged.y, expected.y, 'drag y');
  closeTo(dragged.scale, startPose.scale, 'drag scale 不变');

  // 拖动期间不得触发 click（渲染器只在 pointerup 非拖拽时发 click；这里证明挂载层不补发）
  assert.equal(
    harness.posts.filter((body) => body && body.type === 'click').length,
    clicksBefore,
    '拖拽不能触发 click',
  );

  harness.inputHandler({ type: 'dragend' });
  await harness.flush();
  assert.equal(collectPosePosts(harness).length, posePostsBefore + 1, 'dragend 必须提交一次最终 pose');
  const sent = collectPosePosts(harness).at(-1);
  closeTo(sent.x, expected.x, '提交 x');
  closeTo(sent.y, expected.y, '提交 y');
  assert.equal('scale' in sent, false, 'dragend 不再提交 scale（尺寸是服务端配置）');
  assert.equal(sent.build, 'client-build-1', '姿态写入必须带 build id');
  assert.equal(sent.flip, startPose.flip);
  assert.equal(sent.flip, startPose.flip);

  // 普通 click 仍照常上报
  harness.inputHandler({ type: 'click' });
  await harness.flush();
  assert.equal(
    harness.posts.filter((body) => body && body.type === 'click').length,
    clicksBefore + 1,
    '非拖拽的 click 必须照常上报',
  );
  harness.cleanup();
});

test('T6 宿主回显后不再 POST：多份快照序列计数，重复 settled:false 也不重摆', async () => {
  const harness = makeMountHarness({ build: 'client-build-1' });
  harness.setSnapshot(builtSnapshot({ buildId: 'client-build-1' }));
  await harness.step(16);
  assert.equal(collectPosePosts(harness).length, 1, '首次摆位一次');

  for (let i = 0; i < 4; i += 1) await harness.step(100);
  assert.equal(collectPosePosts(harness).length, 1, '宿主回显后的快照不得再 POST');

  // 服务端重放一份 settled:false（例如快照乱序/回放）：也不能再次摆位。
  harness.setSnapshot(builtSnapshot({ buildId: 'client-build-1' }));
  await harness.step(100);
  await harness.step(100);
  assert.equal(collectPosePosts(harness).length, 1, '客户端不得因为快照反复重摆');
  harness.cleanup();
});

test('R4.1 食物叠层：快照 overlay → setOverlay；null 清空；同图重复快照不重复加载', async () => {
  const harness = makeMountHarness({ build: 'test-build-1' });
  const pose = { x: 0.4, y: 0.6, scale: SPG_DISPLAY_SCALE, flip: false, settled: true };
  const overlay = { kind: 'food', key: 'snack.corn', at: 1, until: 9_999_999_999_999 };
  const picFetches = () => harness.fetches.filter((url) => url.includes('/pic/'));
  harness.setSnapshot(builtSnapshot({ overlay, pose }));
  await harness.step(16);
  await harness.step(100);
  await harness.step(100);

  assert.equal(picFetches().length, 1, '出现食物叠层时只加载一次 /pic/<key>.png');
  assert.equal(picFetches()[0], '/sharkpig-games/pic/snack.corn.png', 'URL 必须是 /pic/ + encodeURIComponent(key) + .png');
  const applied = harness.overlays.at(-1);
  assert.ok(Array.isArray(applied) && applied.length === 1, '必须 setOverlay([item])');
  assert.equal(applied[0].image.width, 64, '用的是 /pic 加载出来的图片');
  closeTo(applied[0].w, 319 * 0.30, '图片 64×32（横图）长边 = bounds.w*0.30');
  closeTo(applied[0].h, 319 * 0.30 * 0.5, '短边保持宽高比');
  closeTo(applied[0].x, 152.58 - (319 * 0.30) / 2, '以 anchorX 为中心');
  assert.equal(applied[0].alpha, 1);

  const setsAfterApply = harness.overlays.length;
  for (let i = 0; i < 4; i += 1) await harness.step(100);
  assert.equal(picFetches().length, 1, '同一 key 的重复快照不能重复下载');
  assert.equal(harness.overlays.length, setsAfterApply, '同一 key 的重复快照不能重复 setOverlay');

  // 快照 overlay 变 null：立刻清空，不等任何图片。
  harness.setSnapshot(builtSnapshot({ overlay: null, pose }));
  await harness.step(100);
  assert.equal(harness.overlays.at(-1), null, 'overlay 变 null 必须 setOverlay(null)');

  // 再变回同一 key：命中缓存，直接复用，不再下载。
  harness.setSnapshot(builtSnapshot({ overlay, pose }));
  await harness.step(100);
  assert.equal(picFetches().length, 1, '缓存命中不得再次下载');
  assert.ok(Array.isArray(harness.overlays.at(-1)), '缓存命中必须重新画上');

  harness.cleanup();
  assert.equal(harness.overlays.at(-1), null, 'teardown 必须清空叠加层');
});

test('直接喂逐帧：1.55s 前不画食物；1.55s 后出现并落到嘴心；3.5s 后消失', async () => {
  const harness = makeMountHarness({ build: 'test-build-1' });
  const T = 1_700_000_000_000;
  const pose = { x: 0.4, y: 0.6, scale: SPG_DISPLAY_SCALE, flip: false, settled: true };
  const intent = { rev: 1, action: '进食-张嘴接食', at: T, mood: 'ok' };
  let snap = builtSnapshot({
    overlay: { kind: 'food', key: 'snack.corn', at: T, until: T + 6000 },
    effects: [],
    pose,
    intent,
  });
  let elapsed = 0;
  // builtSnapshot 的 serverNow 是固定的；动画时基要对齐真实宿主（serverNow 随本地时钟走），
  // 否则每 100ms 轮询都会把 offset 重置，t 永远停在 0。这里手动让 serverNow 跟着 step 走。
  const advance = async (ms) => {
    elapsed += ms;
    snap = { ...snap, serverNow: T + elapsed };
    harness.setSnapshot(snap);
    await harness.step(ms);
  };
  harness.setSnapshot(snap);
  await advance(16);
  await advance(100);
  await advance(100);
  await advance(100);
  // 此刻距 overlay.at ≈ 316ms：食物还没出现，但动画已接管，不能是旧版静态叠层。
  let items = harness.overlays.at(-1);
  assert.ok(Array.isArray(items), '直接喂应已进入逐帧动画（不再是静态食物）');
  assert.equal(items.length, 0, '1.55s 前不画食物（先让大嘴等一等）');

  await advance(1200);   // t≈1.516s
  assert.equal(harness.overlays.at(-1).length, 0, '1.55s 前仍然不显示食物');
  await advance(100);    // t≈1.616s
  items = harness.overlays.at(-1);
  const appeared = items.find((it) => it && it.layer === 'over' && it.image && it.image.width === 64);
  assert.ok(appeared, '1.55s 后必须出现 over 层的食物（从上方落进嘴里）');
  assert.equal(appeared.image.width, 64, '用的是 /pic 加载的玉米图');
  assert.equal(appeared.alpha, 1);
  assert.ok(appeared.y < 0, '起点在画布上缘之上（比贴边的 0 更高，下落距离完整）');

  await advance(1600);   // t≈3.216s：到嘴心
  items = harness.overlays.at(-1);
  const mouth = items.find((it) => it && it.layer === 'over' && it.image && it.image.width === 64);
  assert.ok(mouth, '落嘴时食物仍在');
  closeTo(mouth.y + mouth.h / 2, 135.2, '中心对齐嘴心（sourceH/sourceAnchorY 换算）', 1.5);

  await advance(300);    // t≈3.516s：收尾
  items = harness.overlays.at(-1);
  assert.equal(items.filter((it) => it && it.layer === 'over' && it.image && it.image.width === 64).length, 0, '3.5s 后食物必须消失');

  snap = {
    ...snap,
    overlay: null, effects: [], pose,
    intent: { rev: 2, action: 'idle', at: T + 5200, mood: 'ok' },
  };
  for (let i = 0; i < 6 && harness.overlays.at(-1) !== null; i += 1) await advance(100);
  assert.equal(harness.overlays.at(-1), null, 'overlay 过期后清空');
  harness.cleanup();
});

test('R4.2 快照 effects：食物 + zzz 合成 [food, zzz]；缺失项逐个移除，teardown 清空', async () => {
  const harness = makeMountHarness({ build: 'test-build-1' });
  const pose = { x: 0.4, y: 0.6, scale: SPG_DISPLAY_SCALE, flip: false, settled: true };
  const overlay = { kind: 'food', key: 'snack.corn', at: 1, until: 9_999_999_999_999 };
  const zzz = { kind: 'zzz', at: 1 };

  // 吃 + 困：两项同屏，顺序固定（食物在前、zzz 在后）。
  harness.setSnapshot(builtSnapshot({ overlay, pose, effects: [zzz] }));
  await harness.step(16);
  await harness.step(100);
  await harness.step(100);

  let list = harness.overlays.at(-1);
  assert.ok(Array.isArray(list), '必须 setOverlay(数组)');
  assert.equal(list.length, 2, '吃 + 困必须两项同屏');
  assert.equal(list[0].image.width, 64, '第一项是 /pic 加载的食物图');
  assert.equal(list[1].image.width, 96, '第二项是 96×96 的 zzz 精灵');
  closeTo(list[1].w, 319 * 0.28, 'zzz 边长 = bounds.w*0.28');
  closeTo(list[1].x, 152.58 + 319 * 0.18, 'zzz x');
  closeTo(list[1].y, 285 - 297 * 0.92, 'zzz y');
  assert.equal(list[1].alpha, 1);

  // 同一个食物 key 的重复快照：签名没变，不能反复 setOverlay。
  const setsAfterBoth = harness.overlays.length;
  for (let i = 0; i < 4; i += 1) await harness.step(100);
  assert.equal(harness.overlays.length, setsAfterBoth, '同一份列表的 10Hz 快照不能重复 setOverlay');

  // 不困了（仍在吃）：zzz 移除，只剩食物。
  harness.setSnapshot(builtSnapshot({ overlay, pose, effects: [] }));
  await harness.step(100);
  list = harness.overlays.at(-1);
  assert.ok(Array.isArray(list));
  assert.equal(list.length, 1);
  assert.equal(list[0].image.width, 64, '只剩食物');

  // 食物叠层过期、只剩 zzz：只画 zzz。
  harness.setSnapshot(builtSnapshot({ overlay: null, pose, effects: [zzz] }));
  await harness.step(100);
  list = harness.overlays.at(-1);
  assert.ok(Array.isArray(list));
  assert.equal(list.length, 1);
  assert.equal(list[0].image.width, 96, '只剩 zzz');

  // 两者都没有：清空。
  harness.setSnapshot(builtSnapshot({ overlay: null, pose, effects: [] }));
  await harness.step(100);
  assert.equal(harness.overlays.at(-1), null, '没有任何一项必须 setOverlay(null)');

  // teardown 清空（重新画上之后卸载）。
  harness.setSnapshot(builtSnapshot({ overlay, pose, effects: [zzz] }));
  await harness.step(100);
  assert.ok(Array.isArray(harness.overlays.at(-1)));
  harness.cleanup();
  assert.equal(harness.overlays.at(-1), null, 'teardown 必须清空食物 + zzz');
});

test('R4.1 食物叠层：图片加载失败静默，同一 key 在 5s 内不重试', async () => {
  const harness = makeMountHarness({ failPic: true });
  const pose = { x: 0.4, y: 0.6, scale: SPG_DISPLAY_SCALE, flip: false, settled: true };
  const overlay = { kind: 'food', key: 'missing.food', at: 1, until: 9_999_999_999_999 };
  const picFetches = () => harness.fetches.filter((url) => url.includes('/pic/'));
  harness.setSnapshot(builtSnapshot({ overlay, pose }));
  await harness.step(16);
  await harness.step(100);
  await harness.step(100);

  assert.equal(picFetches().length, 1, '首次出现叠层尝试加载一次');
  assert.equal(harness.warnings.length, 0, '图片加载失败必须静默（不 warn）');
  assert.equal(harness.overlays.length, 0, '加载失败不能画叠加层');

  for (let i = 0; i < 10; i += 1) await harness.step(100);   // 1s 内约 10 次快照
  assert.equal(picFetches().length, 1, '5s 退避内不得每 100ms 重试');

  for (let i = 0; i < 60; i += 1) await harness.step(100);   // 越过 5s
  assert.equal(picFetches().length, 2, '5s 后允许重试一次（仍失败则继续退避）');
  harness.cleanup();
});

test('T7 build 不匹配：恰好 reload 一次；第二次只 warn 一次且仍正常渲染', async () => {
  const harness = makeMountHarness({ build: 'client-build-1' });
  harness.setSnapshot(builtSnapshot({
    buildId: 'server-build-2',
    pose: { x: 0.4, y: 0.6, scale: SPG_DISPLAY_SCALE, flip: false, settled: true },
  }));

  await harness.step(16);
  assert.equal(harness.reloads, 1, '第一次不匹配必须 reload 恰好一次');
  assert.equal(harness.storage.get('sharkpig-games.build-reload'), 'client-build-1', 'sessionStorage 记下已 reload');
  assert.equal(harness.plays.length, 0, 'reload 那一拍不继续处理快照（页面要刷新）');

  await harness.step(100);
  assert.equal(harness.reloads, 1, '同一个 build 不许反复刷');
  assert.equal(harness.plays.length, 1, 'reload 过仍不匹配 → 继续正常渲染');
  assert.equal(harness.warnings.filter((w) => w.includes('build')).length, 1, '只 warn 一次');

  await harness.step(100);
  await harness.step(100);
  assert.equal(harness.reloads, 1);
  assert.equal(harness.warnings.filter((w) => w.includes('build')).length, 1);
  assert.equal(harness.plays.length, 1, '轮询与渲染都继续（不卸载 canvas）');
  harness.cleanup();
});

test('P2a 右键菜单：十项 / 从 /state 读 dnd / 点击 POST /menu/action 后关闭', async () => {
  const harness = await startEnabled({ rev: 1, action: 'idle', at: 5000, mood: 'ok' });
  harness.setDnd(true);

  harness.inputHandler({ type: 'contextmenu', x: 600, y: 400 });
  await harness.flush();

  const menuEl = harness.shadow.querySelector('[data-spg-menu]');
  assert.ok(menuEl, '右键应弹出 shadow 内菜单');
  assert.equal(menuEl.children.length, 10);
  assert.deepEqual(
    Array.from(menuEl.children, (item) => item.textContent),
    ['🍅 番茄钟', '🐷 猪猪食堂', '🍀 旅行', '🥊 打鲨猪', '💬 对话', '⚙ 设置', '🔕 勿扰：开', '🌀 碎碎念', '🎬 动作', '⌨️ 敲键盘模式'],
    '勿扰文案跟 /state.settings.dnd；旅行/打鲨猪/对话/设置/碎碎念/动作都在',
  );
  const styleEl = harness.shadow.querySelector('[data-spg-menu-style]');
  assert.ok(styleEl && styleEl.textContent.includes('2147483000'), '菜单 z-index 必须足够高');
  assert.ok(styleEl.textContent.includes('pointer-events:auto'), '菜单必须能接收指针事件');

  const first = menuEl.children[0];
  menuEl.dispatch('click', {
    target: first,
    preventDefault() {},
    stopPropagation() {},
  });
  await harness.flush();
  assert.equal(harness.menuPosts.length, 1);
  assert.equal(harness.menuPosts[0].label, '🍅 番茄钟');
  assert.equal(harness.shadow.querySelector('[data-spg-menu]'), null, '点击菜单项后必须关闭');
  harness.cleanup();
});

test('R70 动作菜单 DOM：点「动作」只列过滤后的可见动作（真实 atlas），隐藏组不出现', async () => {
  const harness = await startEnabled({ rev: 1, action: 'idle', at: 5000, mood: 'ok' }, { atlasActions: ATLAS.actions });
  harness.inputHandler({ type: 'contextmenu', x: 600, y: 400 });
  await harness.flush();
  const menuEl = harness.shadow.querySelector('[data-spg-menu]');
  assert.ok(menuEl, '右键菜单应打开');
  const actionsItem = menuEl.children.find((c) => c.getAttribute && c.getAttribute('data-spg-menu-item') === 'actions');
  assert.ok(actionsItem, '右键菜单里应有「🎬 动作」项');
  assert.equal(actionsItem.textContent, '🎬 动作');
  menuEl.getBoundingClientRect = () => ({ left: 100, top: 100, right: 290, bottom: 270 });
  menuEl.dispatch('click', { target: actionsItem, preventDefault() {}, stopPropagation() {} });
  await harness.flush();

  const actionMenu = harness.shadow.querySelector('[data-spg-menu-actions]');
  assert.ok(actionMenu, '点「动作」应打开动作菜单');
  const all = [];
  const collect = (node) => { for (const c of node.children || []) { all.push(c); collect(c); } };
  collect(actionMenu);
  const btns = all.filter((c) => c.attrs && c.attrs['data-spg-action'] !== undefined);
  const visible = [...M.actionMenuNames(ATLAS.actions)];
  // 菜单按 4 个语义大类聚类（日常/互动/工作/招牌），所以与 atlas key 顺序无关：比集合。
  assert.deepEqual(
    btns.map((b) => b.getAttribute('data-spg-action')).sort(),
    visible.slice().sort(),
    '菜单按钮应正好是过滤后的可见项（不多不少）',
  );
  for (const b of btns) {
    const name = b.getAttribute('data-spg-action');
    const label = b.getAttribute('data-spg-label');
    assert.equal(M.actionMenuVisible(name, label), true, '菜单里不能有隐藏动作：' + name);
    assert.ok(!['sleep', 'eat', 'aftertaste'].includes(name), '状态/进食/回味不在菜单：' + name);
  }
  assert.ok(btns.some((b) => b.getAttribute('data-spg-action') === 'work'), '工作状态等正常动作还在');
  assert.ok(btns.some((b) => b.getAttribute('data-spg-action') === 'react'), '点击回应还在');
  assert.ok(btns.some((b) => b.getAttribute('data-spg-action') === '吃什么-啃玉米'), '「吃什么」组其他动作还在');
  const title = all.find((c) => c.className === 'spg-menu-title');
  assert.ok(title, '动作菜单要有标题');
  assert.equal(title.textContent, '动作 · ' + visible.length + ' 段', '标题段数 = 过滤后可见数');
  const groups = all.filter((c) => c.className === 'spg-menu-group').map((c) => c.textContent);
  assert.deepEqual(groups, ['日常', '互动', '工作', '招牌'], '动作菜单应只有 4 个语义大类');
  assert.ok(!groups.includes('状态') && !groups.includes('进食'), '隐藏组的组头也不能出现');
  for (const old of ['待机', '移动', '点击回应', '工作状态', '小动作', '玩耍', '吃什么', '悬空', '番茄钟', '碎碎念', '转向', '老七拳', '乐恩脚']) {
    assert.ok(!groups.includes(old), '旧前缀组头不该再出现：' + old);
  }
  // 类内按旧前缀再次聚拢（同前缀保留 atlas 原序）；避免「移动」5 段被悬空/碎碎念隔开。
  const byGroup = {};
  let curGroup = '';
  for (const c of all) {
    if (c.className === 'spg-menu-group') { curGroup = c.textContent; byGroup[curGroup] = []; continue; }
    if (curGroup && c.attrs && c.attrs['data-spg-action'] !== undefined) byGroup[curGroup].push(c.getAttribute('data-spg-action'));
  }
  assert.deepEqual(byGroup['日常'], [
    'idle', 'walk', '移动-小跑', '移动-摇摆走', '移动-滑行', '移动-蹦跳前进', '转向-原地转一圈', '悬空',
    '碎碎念-叉腰叹气', '碎碎念-托腮发呆', '碎碎念-摊手耸肩',
  ]);
  assert.deepEqual(byGroup['互动'], [
    'react', 'shy', 'tilt', '点击回应-开心跃动', '点击回应-比心',
    'stretch', 'scratch', 'pat', 'shake', 'lookup', '小动作-拍脸提神',
    'celebrate', 'hop', '玩耍-左右横跳',
  ]);
  assert.deepEqual(byGroup['工作'], [
    'work', 'wait', '工作状态-思考', '工作状态-挺胸得意', '工作状态-摇头叹气', '工作状态-点头确认', '番茄钟-站岗',
  ]);
  assert.deepEqual(byGroup['招牌'], ['老七拳', '乐恩脚', '吃什么-啃玉米', '吃什么-捧肚打嗝']);
  harness.cleanup();
});

test('R70 动作预览时长：按 atlas frames/fps（≥4s）；老七拳 2.71s 完整播放并 hold 到 4s 保底', async () => {
  // 纯函数：短片段保底 4000ms；长片段按 frames/fps + 100ms 余量。
  assert.equal(M.actionPreviewMs({ frames: new Array(48), fps: 24 }), 4000, '短片段仍保底 4000ms');
  assert.equal(M.actionPreviewMs({ frames: new Array(120), fps: 24 }), 5100, '长片段按 frames/fps + 100ms');
  assert.equal(M.actionPreviewMs(null), 4000, '缺 entry 退回 4000ms');
  assert.equal(M.actionPreviewMs({}), 4000, '缺 frames 退回 4000ms');
  const laoqi = ATLAS.actions['老七拳'];
  assert.ok(laoqi, '当前图集应有老七拳');
  assert.equal(laoqi.frames.length, 65, '老七拳按原 GIF 重映射后是 65 帧');
  const duration = Math.ceil(laoqi.frames.length / laoqi.fps * 1000);
  assert.equal(duration, 2709, '65 帧 / 24fps = 2.709s（原 GIF 2710ms）');
  const hold = M.actionPreviewMs(laoqi);
  assert.equal(hold, 4000, '2.709s 不足 4s，hold 仍是 4s 保底');
  assert.ok(hold > duration, '4s 保底必须覆盖 2.709s 正片');
  for (const [name, entry] of Object.entries(ATLAS.actions)) {
    if (!entry || !Array.isArray(entry.frames) || !entry.frames.length) continue;
    assert.ok(M.actionPreviewMs(entry) >= 4000, name + ' 预览时长应 ≥ 4000ms');
  }

  const harness = await startEnabled({ rev: 1, action: 'idle', at: 5000, mood: 'ok' }, { atlasActions: ATLAS.actions });
  harness.inputHandler({ type: 'contextmenu', x: 600, y: 400 });
  await harness.flush();
  const menuEl = harness.shadow.querySelector('[data-spg-menu]');
  assert.ok(menuEl, '右键菜单应打开');
  const actionsItem = menuEl.children.find((c) => c.getAttribute && c.getAttribute('data-spg-menu-item') === 'actions');
  assert.ok(actionsItem, '右键菜单里应有「🎬 动作」项');
  menuEl.getBoundingClientRect = () => ({ left: 100, top: 100, right: 290, bottom: 270 });
  menuEl.dispatch('click', { target: actionsItem, preventDefault() {}, stopPropagation() {} });
  await harness.flush();
  const actionMenu = harness.shadow.querySelector('[data-spg-menu-actions]');
  assert.ok(actionMenu, '点「动作」应打开动作菜单');
  const all = [];
  const collect = (node) => { for (const c of node.children || []) { all.push(c); collect(c); } };
  collect(actionMenu);
  const laoqiBtn = all.find((c) => c.attrs && c.attrs['data-spg-action'] === '老七拳');
  assert.ok(laoqiBtn, '动作菜单里应有老七拳');
  const playsBefore = harness.plays.length;
  actionMenu.dispatch('click', { target: laoqiBtn, preventDefault() {}, stopPropagation() {} });
  await harness.flush();

  assert.equal(harness.plays.length, playsBefore + 1, '点老七拳只本地预览一次');
  assert.equal(harness.plays.at(-1).action, '老七拳');
  assert.ok(harness.shadow.querySelector('[data-spg-preview]'), '预览中 stage 带 data-spg-preview 标记');
  assert.equal(harness.shadow.querySelector('[data-spg-menu]'), null, '选动作后菜单关闭');

  // 2.709s 的正片在 4s 保底内完整播放：余下的预览尾巴由 cycle 循环填充。
  for (let i = 0; i < 27; i += 1) await harness.step(100);   // 2700ms：刚过正片时长
  assert.ok(harness.shadow.querySelector('[data-spg-preview]'), '2700ms 时仍在预览');
  await harness.step(500);   // 3200ms
  assert.ok(harness.shadow.querySelector('[data-spg-preview]'), '3200ms 仍在预览');
  await harness.step(700);   // 3900ms
  assert.ok(harness.shadow.querySelector('[data-spg-preview]'), '3900ms 仍在预览（4s 保底未到）');
  assert.equal(harness.plays.length, playsBefore + 1, '4000ms 之前还没有重播宿主 intent');

  // 到 4000ms 保底边界时自动回到当前 intent（idle），并清掉预览标记。
  await harness.step(100);   // 4000ms → setTimeout 到点
  assert.equal(harness.shadow.querySelector('[data-spg-preview]'), null, '预览结束后清掉 data-spg-preview');
  assert.equal(harness.plays.length, playsBefore + 2, '预览结束后回播当前 intent');
  assert.equal(harness.plays.at(-1).action, 'idle', '结束回到当前 intent');
  harness.cleanup();
});

test('P2b 打鲨猪菜单：不 POST 宿主、同一 renderer 进入游戏；游戏态忽略宿主快照；退出恢复', async () => {
  let layerOptions = null;
  let destroyed = 0;
  const fightUI = {
    create(opts) {
      layerOptions = opts;
      return {
        destroy() { destroyed += 1; },
        debug() { return { probe: true }; },
        isActive() { return true; },
      };
    },
  };
  const harness = await startEnabled({ rev: 1, action: 'idle', at: 5000, mood: 'ok' }, { fightUI });
  const plays0 = harness.plays.length;
  const poses0 = harness.poses.length;

  harness.inputHandler({ type: 'contextmenu', x: 600, y: 400 });
  await harness.flush();
  const menuEl = harness.shadow.querySelector('[data-spg-menu]');
  assert.ok(menuEl);
  const fightItem = Array.from(menuEl.children).find((item) => item.textContent.includes('打鲨猪'));
  assert.ok(fightItem, '菜单里必须有打鲨猪');
  assert.equal(fightItem.getAttribute('data-spg-menu-item'), 'fight');
  menuEl.dispatch('click', {
    target: fightItem,
    preventDefault() {},
    stopPropagation() {},
  });
  await harness.flush();

  assert.ok(layerOptions, '必须调用 SPG_FIGHT_UI.create');
  assert.equal(harness.menuPosts.length, 0, '打鲨猪不能走 /menu/action');
  assert.equal(typeof layerOptions.renderer.play, 'function', '必须把当前 renderer 交进去');
  assert.equal(typeof layerOptions.renderer.setPose, 'function');
  assert.equal(layerOptions.renderer, harness.renderer, '必须复用同一个 renderer，不复制一只猪');
  assert.equal(layerOptions.basePose.scale, 1, '初始姿态的 scale 传给游戏');
  assert.equal(harness.sandbox.__spgFight && harness.sandbox.__spgFight.isActive(), true, '全局诊断钩子应报告 active');

  // 游戏态：新的宿主快照不得顶掉游戏控制的动作/姿态。
  harness.setSnapshot(enabledSnapshot({ rev: 2, action: 'walk', at: 6200, mood: 'ok' }));
  await harness.step(100);
  assert.equal(harness.plays.length, plays0, '游戏态不应再 play 宿主动作');
  assert.equal(harness.poses.length, poses0, '游戏态不应再 setPose 宿主姿态');

  layerOptions.onExit();
  await harness.flush();
  assert.equal(destroyed, 1, '退出必须销毁游戏层');
  assert.equal(harness.plays.length, plays0 + 1, '退出后补播最新宿主意图');
  assert.equal(harness.plays.at(-1).action, 'walk');
  assert.ok(harness.poses.length > poses0, '退出后恢复宿主姿态');
  assert.equal(harness.sandbox.__spgFight, undefined, '退出后清掉诊断钩子');
  harness.cleanup();
});

test('P2a 菜单关闭路径：Esc / 点外部 / 再次右键', async () => {
  const harness = await startEnabled({ rev: 1, action: 'idle', at: 5000, mood: 'ok' });

  // Esc
  harness.inputHandler({ type: 'contextmenu', x: 10, y: 10 });
  await harness.flush();
  assert.ok(harness.shadow.querySelector('[data-spg-menu]'));
  harness.document.dispatch('keydown', { key: 'Escape' });
  assert.equal(harness.shadow.querySelector('[data-spg-menu]'), null, 'Esc 应关闭菜单');

  // 点外部
  harness.inputHandler({ type: 'contextmenu', x: 10, y: 10 });
  await harness.flush();
  assert.ok(harness.shadow.querySelector('[data-spg-menu]'));
  harness.document.dispatch('pointerdown', { target: harness.document.documentElement });
  assert.equal(harness.shadow.querySelector('[data-spg-menu]'), null, '点外部应关闭菜单');

  // 再次右键
  harness.inputHandler({ type: 'contextmenu', x: 10, y: 10 });
  await harness.flush();
  assert.ok(harness.shadow.querySelector('[data-spg-menu]'));
  harness.inputHandler({ type: 'contextmenu', x: 20, y: 20 });
  assert.equal(harness.shadow.querySelector('[data-spg-menu]'), null, '再次右键应关闭菜单');
  harness.cleanup();
});

// ── P4：真实右键（window capture）与光标 ────────────────────────────────

/** 构造一个 contextmenu 事件桩：带 composedPath / 吞事件计数。 */
function contextMenuEvent(x, y, path) {
  const evt = {
    type: 'contextmenu',
    button: 2,
    clientX: x,
    clientY: y,
    defaultPrevented: false,
    __prevented: 0,
    __propagationStopped: 0,
    __immediateStopped: 0,
    preventDefault() { evt.__prevented += 1; evt.defaultPrevented = true; },
    stopPropagation() { evt.__propagationStopped += 1; },
    stopImmediatePropagation() {
      evt.__immediateStopped += 1;
      evt.__propagationStopped += 1;
    },
    composedPath() { return path || []; },
  };
  return evt;
}

test('P4 window capture 右键：猪身内 → preventDefault + stopImmediatePropagation，只开一次菜单', async () => {
  const harness = await startEnabled({ rev: 1, action: 'idle', at: 5000, mood: 'ok' });
  harness.setHitTarget(true);

  // canvas 的 bubble 监听代表 84-runtime 的同名入口；注册更晚的 window capture
  // 代表宿主页面上的其它监听。stopImmediatePropagation 之后两者都不该被调用。
  let canvasBubble = 0;
  harness.canvas.addEventListener('contextmenu', () => { canvasBubble += 1; });
  let laterWindowCapture = 0;
  harness.window.addEventListener('contextmenu', () => { laterWindowCapture += 1; }, true);

  const evt = contextMenuEvent(600, 400, [harness.canvas]);
  harness.window.dispatch('contextmenu', evt);
  await harness.flush();

  assert.equal(evt.__prevented, 1, '必须 preventDefault，浏览器菜单不能出现');
  assert.equal(evt.__immediateStopped, 1, '必须 stopImmediatePropagation，同一次事件不再往下传');
  assert.equal(canvasBubble, 0, 'canvas bubble 不能再收到同一事件（否则会二次 toggle）');
  assert.equal(laterWindowCapture, 0, '注册更晚的 window capture 也不能收到');
  assert.deepEqual([...harness.hitCalls.at(-1)], [600, 400], '命中判定必须用真实坐标');

  const menus = harness.shadow.children.filter((child) => child.attrs && child.attrs['data-spg-menu'] !== undefined);
  assert.equal(menus.length, 1, '同一次右键只能有一个菜单 DOM');
  assert.equal(menus[0].children.length, 10);
  assert.deepEqual(Array.from(menus[0].children, (item) => item.textContent), ['🍅 番茄钟', '🐷 猪猪食堂', '🍀 旅行', '🥊 打鲨猪', '💬 对话', '⚙ 设置', '🔔 勿扰：关', '🌀 碎碎念', '🎬 动作', '⌨️ 敲键盘模式']);
  harness.cleanup();
});

test('P4 window capture 右键：猪身外 → 不拦截、不开菜单', async () => {
  const harness = await startEnabled({ rev: 1, action: 'idle', at: 5000, mood: 'ok' });
  harness.setHitTarget(false);

  const evt = contextMenuEvent(40, 40, [harness.canvas]);
  harness.window.dispatch('contextmenu', evt);
  await harness.flush();

  assert.equal(evt.__prevented, 0, '猪身外不能 preventDefault（宿主菜单要能开）');
  assert.equal(evt.__immediateStopped, 0, '猪身外不能吞事件');
  assert.equal(harness.shadow.querySelector('[data-spg-menu]'), null, '猪身外不能开我们的菜单');
  assert.deepEqual([...harness.hitCalls.at(-1)], [40, 40], '即使不拦也要用坐标做命中判定');
  harness.cleanup();
});

test('P4 window capture 右键：坐标在猪身上但事件目标是宿主浮层 → 不抢右键', async () => {
  const harness = await startEnabled({ rev: 1, action: 'idle', at: 5000, mood: 'ok' });
  harness.setHitTarget(true);

  const overlay = makeElement('div');
  const evt = contextMenuEvent(600, 400, [overlay]);
  harness.window.dispatch('contextmenu', evt);
  await harness.flush();

  assert.equal(evt.__prevented, 0, '事件目标不是 canvas 时不能抢宿主右键');
  assert.equal(evt.__immediateStopped, 0);
  assert.equal(harness.shadow.querySelector('[data-spg-menu]'), null);
  assert.equal(harness.hitCalls.length, 0, 'composedPath 不含 canvas 时连 hitTest 都不该调');
  harness.cleanup();
});

test('P4 window capture 菜单关闭路径：再次右键 / 点外部 / Esc 都不回归', async () => {
  const harness = await startEnabled({ rev: 1, action: 'idle', at: 5000, mood: 'ok' });
  harness.setHitTarget(true);

  // 打开
  harness.window.dispatch('contextmenu', contextMenuEvent(600, 400, [harness.canvas]));
  await harness.flush();
  assert.ok(harness.shadow.querySelector('[data-spg-menu]'), '第一次右键应打开');

  // 同一位置再次右键：toggle 关闭（而不是重开/叠两个）
  harness.window.dispatch('contextmenu', contextMenuEvent(600, 400, [harness.canvas]));
  assert.equal(harness.shadow.querySelector('[data-spg-menu]'), null, '再次右键应关闭');

  // 菜单就开在落点上，真实第二次右键的 target 是菜单按钮而不是 canvas：
  // 菜单自己的 contextmenu 必须关掉自己（否则真实页面“再次右键”不生效）。
  harness.window.dispatch('contextmenu', contextMenuEvent(600, 400, [harness.canvas]));
  await harness.flush();
  const menuOnItem = harness.shadow.querySelector('[data-spg-menu]');
  assert.ok(menuOnItem);
  let itemPrevented = 0;
  menuOnItem.dispatch('contextmenu', {
    target: menuOnItem.children[0],
    preventDefault() { itemPrevented += 1; },
    stopPropagation() {},
  });
  assert.equal(itemPrevented, 1, '菜单上的右键也要 preventDefault');
  assert.equal(harness.shadow.querySelector('[data-spg-menu]'), null, '菜单上再次右键应关闭');

  // 菜单开着 → 点外部
  harness.window.dispatch('contextmenu', contextMenuEvent(600, 400, [harness.canvas]));
  await harness.flush();
  harness.document.dispatch('pointerdown', { target: harness.document.documentElement });
  assert.equal(harness.shadow.querySelector('[data-spg-menu]'), null, '点外部应关闭');

  // 菜单开着 → Esc
  harness.window.dispatch('contextmenu', contextMenuEvent(600, 400, [harness.canvas]));
  await harness.flush();
  harness.document.dispatch('keydown', { key: 'Escape' });
  assert.equal(harness.shadow.querySelector('[data-spg-menu]'), null, 'Esc 应关闭');

  // 菜单开着 → 在猪身外右键：我们不管，document 的关闭监听负责收掉
  harness.window.dispatch('contextmenu', contextMenuEvent(600, 400, [harness.canvas]));
  await harness.flush();
  harness.setHitTarget(false);
  const outside = contextMenuEvent(10, 10, [harness.canvas]);
  harness.window.dispatch('contextmenu', outside);
  harness.document.dispatch('contextmenu', outside);
  assert.equal(harness.shadow.querySelector('[data-spg-menu]'), null, '猪身外右键应关闭菜单且不重开');
  harness.cleanup();
});

test('R4.4b 轮询退避：3s 无新 play key → 4Hz；key 变化 → 恢复 10Hz（假时钟）', async () => {
  const harness = await startEnabled({ rev: 1, action: 'idle', at: 5000, mood: 'ok' });
  const runtimeFetches = () => harness.fetches.filter((url) => url.endsWith('/runtime')).length;

  // 30×100ms 跨过 3s 空闲阈值（计时基线 = 首个 enabled 快照）。
  for (let i = 0; i < 30; i += 1) await harness.step(100);

  const idleStart = runtimeFetches();
  for (let i = 0; i < 10; i += 1) await harness.step(100);
  const idlePolls = runtimeFetches() - idleStart;

  // key 变化（at 变 = 新动作）：下一拍被看到后立刻回 10Hz。
  harness.setSnapshot(enabledSnapshot({ rev: 2, action: 'idle', at: 6000, mood: 'ok' }));
  const activeStart = runtimeFetches();
  for (let i = 0; i < 10; i += 1) await harness.step(100);
  const activePolls = runtimeFetches() - activeStart;

  assert.ok(idlePolls <= 5, '空闲 1s 内应约 4 次轮询（4Hz），实际 ' + idlePolls);
  assert.ok(
    activePolls >= idlePolls + 3,
    'key 变化后应恢复 10Hz：实际 ' + activePolls + ' 次 vs 空闲 ' + idlePolls + ' 次',
  );
  harness.cleanup();
});

test('走位平滑：5 个移动 clip 超过 3s 仍保持 10Hz 轮询；setPose 带 100ms 过渡，结束后清掉', async () => {
  const moveClips = ['walk', '移动-小跑', '移动-摇摆走', '移动-滑行', '移动-蹦跳前进'];
  assert.deepEqual([...M.moveActions], moveClips, '统一位移动作表 = walk + 4 段移动 clip');
  for (const action of moveClips) {
    const harness = await startEnabled({ rev: 1, action, at: 5000, mood: 'ok' });
    const runtimeFetches = () => harness.fetches.filter((url) => url.endsWith('/runtime')).length;
    harness.setSnapshot(enabledSnapshot({ rev: 2, action, at: 5000, mood: 'ok' }));
    for (let i = 0; i < 35; i += 1) await harness.step(100);   // 越过 3s idle 阈值

    const before = runtimeFetches();
    for (let i = 0; i < 10; i += 1) await harness.step(100);
    const after = runtimeFetches();
    assert.ok(after - before >= 8, action + ' 期间 1s 仍应约 10 次轮询（不降到 4Hz），实际 ' + (after - before));
    assert.equal(
      harness.poseOpts.at(-1) && harness.poseOpts.at(-1).transitionMs,
      100,
      action + ' 期每次 setPose 带 100ms 过渡',
    );

    harness.setSnapshot(enabledSnapshot({ rev: 3, action: 'idle', at: 6000, mood: 'ok' }));
    await harness.step(100);
    assert.equal(harness.poseOpts.at(-1), null, action + ' 结束后下一次 setPose 必须清掉过渡');
    harness.cleanup();
  }
});

test('转向-原地转一圈不位移：setPose 不带过渡，3s 后照常退避 4Hz', async () => {
  const harness = await startEnabled({ rev: 1, action: '转向-原地转一圈', at: 5000, mood: 'ok' });
  const runtimeFetches = () => harness.fetches.filter((url) => url.endsWith('/runtime')).length;
  await harness.step(100);
  assert.equal(harness.poseOpts.at(-1), null, '转向动作的 setPose 不能带过渡');
  for (let i = 0; i < 35; i += 1) await harness.step(100);   // 越过 3s idle 阈值
  const before = runtimeFetches();
  for (let i = 0; i < 10; i += 1) await harness.step(100);
  const after = runtimeFetches();
  assert.ok(after - before <= 5, '转向不续 10Hz：3s 后应退避 4Hz，实际 ' + (after - before));
  assert.equal(harness.poseOpts.at(-1), null, '转向期间 setPose 仍不带过渡');
  harness.cleanup();
});

test('84-runtime 光标：pointermove 按 hitTest 切 pointer/default，pointerleave 恢复；透明区不吞右键', async () => {
  const source = readFileSync(new URL('../../lib/client/parts/84-runtime.js', import.meta.url), 'utf8');
  const listeners = {};
  const canvas = {
    width: 0,
    height: 0,
    style: {},
    parentNode: null,
    addEventListener(type, fn) { (listeners[type] || (listeners[type] = [])).push(fn); },
    removeEventListener(type, fn) { listeners[type] = (listeners[type] || []).filter((entry) => entry !== fn); },
    dispatch(type, evt) { for (const fn of (listeners[type] || []).slice()) fn(evt); },
    getContext() {
      return { imageSmoothingEnabled: true, setTransform() {}, clearRect() {}, drawImage() {} };
    },
    // 与下面 atlas 的并集包围盒一致：400×400（锚点 100,100）。
    getBoundingClientRect() { return { left: 0, top: 0, right: 400, bottom: 400, width: 400, height: 400 }; },
    setPointerCapture() {},
    releasePointerCapture() {},
  };
  const container = {
    clientWidth: 800,
    clientHeight: 600,
    appendChild(child) { child.parentNode = this; this.child = child; },
    removeChild(child) { if (this.child === child) this.child = null; if (child) child.parentNode = null; },
  };
  const sandbox = { console, Promise, Math, Object, Number, Array };
  sandbox.globalThis = sandbox;
  sandbox.window = { devicePixelRatio: 1 };
  sandbox.document = {
    visibilityState: 'visible',
    createElement: () => canvas,
    addEventListener() {},
    removeEventListener() {},
  };
  vm.runInNewContext(source, sandbox, { filename: '84-runtime.js' });
  const RT = sandbox.SPG_RUNTIME;

  const page = { id: 'p', image: 'p.webp', w: 600, h: 600 };
  // frame0（当前帧）：绘制在 0..100；frame1 把并集包围盒撑到 400×400。
  const small = { page: 'p', rect: [10, 10, 100, 100], off: [100, 100] };
  const big = { page: 'p', rect: [10, 10, 200, 200], off: [-100, -100] };
  const loop = (frames) => ({ fps: 24, loop: 'cycle', frames });
  const atlas = {
    version: 1,
    character: 'sharkpig',
    sourceSize: [640, 360],
    anchor: [318.58, 337],
    pages: [page],
    actions: {
      idle: loop([small, big]),
      walk: loop([small]),
      eat: loop([small]),
      react: loop([small]),
      work: loop([small]),
      wait: loop([small]),
      sleep: { fps: 24, loop: 'pingpong', frames: [small] },
      stretch: { fps: 24, loop: 'pingpong', frames: [small] },
      celebrate: loop([small]),
    },
  };
  let rafCallback = null;
  const inputs = [];
  const renderer = RT.createRenderer({
    container,
    atlas,
    loadImage: () => Promise.resolve({ close() {}, width: 600, height: 600 }),
    now: () => 0,
    raf: (cb) => { rafCallback = cb; return 1; },
    cancelRaf: () => {},
    onInput: (evt) => inputs.push(evt),
  });
  renderer.mount();
  assert.equal(canvas.style.cursor, 'default', '初始光标必须是 default（整块 canvas 不假装可点）');

  renderer.play({ action: 'idle', at: 0 });
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
  assert.equal(typeof rafCallback, 'function', '页就绪后应排一次 rAF');
  rafCallback();
  assert.equal(renderer.stats().frameIndex, 0);

  // 当前帧命中：pointer
  canvas.dispatch('pointermove', { clientX: 50, clientY: 50 });
  assert.equal(canvas.style.cursor, 'pointer', '进入猪身应变 pointer');
  // 仍在 canvas 包围盒内、但不在当前帧：不能误报可点
  canvas.dispatch('pointermove', { clientX: 250, clientY: 250 });
  assert.equal(canvas.style.cursor, 'default', '透明区必须恢复 default');
  canvas.dispatch('pointermove', { clientX: 50, clientY: 50 });
  assert.equal(canvas.style.cursor, 'pointer');
  canvas.dispatch('pointerleave', {});
  assert.equal(canvas.style.cursor, 'default', '移出画布必须恢复 default');

  // canvas 自己的 contextmenu 兜底：透明区不吞、不 emit；猪身内才吞并上报。
  let prevented = 0;
  canvas.dispatch('contextmenu', { clientX: 250, clientY: 250, preventDefault() { prevented += 1; } });
  assert.equal(prevented, 0, '透明区不能 preventDefault');
  assert.equal(inputs.length, 0, '透明区不能上报 contextmenu');
  canvas.dispatch('contextmenu', { clientX: 50, clientY: 50, preventDefault() { prevented += 1; } });
  assert.equal(prevented, 1, '猪身内必须吞掉浏览器菜单');
  assert.equal(inputs.length, 1);
  assert.equal(inputs[0].type, 'contextmenu');
  assert.equal(inputs[0].x, 50);

  renderer.destroy();
});

// ── R5 气泡：快照 speech → shadow DOM 气泡（不进 canvas）────────────────────
test('R5 气泡：文本/显隐/样式/定位/本地定时器/teardown 清理', async () => {
  const pose = { x: 0.4, y: 0.6, scale: SPG_DISPLAY_SCALE, flip: false, settled: true };
  const SN = 1_700_000_000_000;
  const harness = makeMountHarness({ build: 'test-build-1' });
  harness.setSnapshot(builtSnapshot({
    pose,
    speech: { text: '早上好，开工\n第二行', at: SN, until: SN + 3000 },
  }));
  await harness.step(16);
  await harness.step(100);

  const bubble = harness.shadow.querySelector('[data-spg-speech]');
  assert.ok(bubble, 'speech 有效时必须在 shadow root 创建气泡');
  assert.equal(bubble.textContent, '早上好，开工\n第二行', '气泡文本必须来自快照（保留换行）');
  assert.equal(bubble.style.display, 'block', '有效 speech 必须显示');
  assert.equal(bubble.style.position, 'fixed');
  assert.equal(bubble.style.maxWidth, '220px');
  assert.equal(bubble.style.pointerEvents, 'none', '气泡不得拦截 pointer');
  assert.equal(bubble.style.whiteSpace, 'pre-wrap');
  assert.equal(bubble.style.color, '#fff');
  assert.match(String(bubble.style.background), /rgba\(36,28,22/);
  assert.ok(Number(bubble.style.zIndex) >= 1100, '气泡 z-index 必须高于宿主浮层');
  assert.ok(Number(bubble.style.zIndex) < 2147483000, '气泡必须低于自建菜单，菜单不能被气泡盖住');
  assert.match(String(bubble.style.left), /px$/);
  assert.match(String(bubble.style.top), /px$/);
  assert.equal(bubble.parentNode, harness.shadow, '气泡直挂 shadow root，不进 stage/canvas');
  assert.equal(bubble.children.length, 0, '气泡只承载文本，不得包含 canvas');

  // 快照 null → 清定时器并移除 DOM。
  harness.setSnapshot(builtSnapshot({ pose, speech: null }));
  await harness.step(100);
  assert.equal(harness.shadow.querySelector('[data-spg-speech]'), null, 'speech 变 null 必须移除气泡 DOM');

  // 再次出现 → 重新建；teardown 必须清掉。
  harness.setSnapshot(builtSnapshot({ pose, speech: { text: '再见', at: SN, until: SN + 3000 } }));
  await harness.step(100);
  assert.ok(harness.shadow.querySelector('[data-spg-speech]'), '新 speech 必须能重新显示');
  harness.cleanup();
  assert.equal(harness.shadow.querySelector('[data-spg-speech]'), null, 'teardown 必须移除气泡');
});

test('R5 气泡：本地定时器按 until 到点隐藏（不等下一份快照）', async () => {
  const pose = { x: 0.4, y: 0.6, scale: SPG_DISPLAY_SCALE, flip: false, settled: true };
  const SN = 1_700_000_000_000;
  const harness = makeMountHarness({ build: 'test-build-1' });
  // 50ms 后到期：比下一次轮询（100ms）更早，能单独验证本地定时器。
  harness.setSnapshot(builtSnapshot({ pose, speech: { text: '短句', at: SN, until: SN + 50 } }));
  await harness.step(16);
  await harness.step(100);

  const bubble = harness.shadow.querySelector('[data-spg-speech]');
  assert.ok(bubble, '气泡应已创建');
  assert.equal(bubble.style.display, 'block');

  // 只推进 50ms（下一拍轮询还没到）：本地定时器必须先把气泡藏起来。
  await harness.step(50);
  assert.equal(bubble.style.display, 'none', '到 until 本地定时器必须隐藏气泡');
  harness.cleanup();
});

test('R6-A 点击回应选段：确定性轮转、不连续重复、缺素材时保持原动作', () => {
  const pick = (available, turn, last) => {
    const got = M.reactClip(available, turn, last);
    return { clip: got.clip, turn: got.turn };
  };
  assert.deepEqual(pick(['react', 'shy', 'tilt'], 0, ''), { clip: 'react', turn: 1 });
  assert.deepEqual(pick(['react', 'shy', 'tilt'], 1, 'react'), { clip: 'shy', turn: 2 });
  assert.deepEqual(pick(['react', 'shy', 'tilt'], 2, 'shy'), { clip: 'tilt', turn: 3 });
  assert.deepEqual(pick(['react', 'shy', 'tilt'], 3, 'tilt'), { clip: 'react', turn: 4 });

  // 上一段与新选相同 → 跳过，绝不让同一条回应连播两次。
  assert.deepEqual(pick(['react', 'shy', 'tilt'], 3, 'react'), { clip: 'shy', turn: 5 });

  // 旧图集只有 react：保持原动作；空图集也不抛。
  assert.deepEqual(pick(['react'], 0, ''), { clip: 'react', turn: 0 });
  assert.deepEqual(pick([], 0, ''), { clip: '', turn: 0 });

  // 14 段全池都轮得到（不是只在前几段里打转），且全程不连重。
  const pool = [...M.reactClips];
  let tr = 0, lt = '';
  const seen = new Set();
  for (let i = 0; i < pool.length * 2; i += 1) {
    const got = M.reactClip(pool, tr, lt);
    assert.notEqual(got.clip, lt, '不得连播同一回应');
    seen.add(got.clip); tr = got.turn; lt = got.clip;
  }
  assert.deepEqual([...seen].sort(), [...pool].sort(), '点击池全部 14 段都轮得到');
});




test('bongo 菜单/状态：进入后默认鲨猪藏起来、renderer 停掉；退出恢复；菜单只给退出项', async () => {
  const harness = await startEnabled({ rev: 1, action: 'idle', at: 5000, mood: 'ok' });
  let closes = 0;
  let destroyed = 0;
  harness.renderer.destroy = () => { destroyed += 1; };
  harness.sandbox.SPG_BONGO = {
    create: async () => ({ close() { closes += 1; }, hitTest() { return true; } }),
  };
  const ok = await harness.sandbox.__spgBongo.enter();
  assert.equal(ok, true);
  assert.equal(harness.sandbox.__spgBongo.active(), true);
  assert.equal(destroyed, 1, '进入 bongo 后默认 renderer 必须销毁，不能在后台跑');
  const playsBefore = harness.plays.length;
  harness.setSnapshot(enabledSnapshot({ rev: 2, action: 'idle', at: 5000, mood: 'ok' }));
  await harness.step(100);
  assert.equal(harness.plays.length, playsBefore, 'bongo 接管期间 /runtime 不能重新播放默认鲨猪');
  harness.sandbox.__spgBongo.exit();
  assert.equal(closes, 1, '退出必须 close bongo 控制器');
  assert.equal(harness.sandbox.__spgBongo.active(), false);
  assert.equal(harness.plays.length, playsBefore + 1, '退出后应从 latest 快照恢复默认鲨猪');
  harness.cleanup();
});

test('menuItems：bongo 模式只给退出项；away 优先（旅游时不能进 bongo）', () => {
  assert.deepEqual([...M.menuItems(false, false, true)], ['⌨️ 退出敲键盘模式']);
  assert.deepEqual([...M.menuItems(false, true, true)], ['🐷 猪猪食堂', '🍀 旅行']);
  assert.equal(M.menuItemKind('⌨️ 敲键盘模式'), 'bongo');
  assert.equal(M.menuItemKind('⌨️ 退出敲键盘模式'), 'bongo');
});


test('bongo：旅游开始（away）→ 强制退出，不再占着画面', async () => {
  const harness = await startEnabled({ rev: 1, action: 'idle', at: 5000, mood: 'ok' });
  let closes = 0;
  harness.sandbox.SPG_BONGO = { create: async () => ({ close() { closes += 1; }, hitTest() { return true; } }) };
  assert.equal(await harness.sandbox.__spgBongo.enter(), true);
  const baseFetch = harness.sandbox.fetch;
  harness.sandbox.fetch = (url, opts) => {
    if (String(url).endsWith('/travel/tick')) {
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true, dnd: false, trip: { status: 'away', day: 1, city: { name: '远处' } } }) });
    }
    return baseFetch(url, opts);
  };
  await harness.step(7000);
  await harness.flush();
  assert.equal(harness.sandbox.__spgBongo.active(), false, '旅游状态必须踢出 bongo');
  assert.equal(closes, 1, 'bongo controller 必须被关闭');
  harness.cleanup();
});


test('bongo 拖动：dragEnd 的位移写回宿主 pose（x 向右加、y 向下加）', async () => {
  const harness = await startEnabled({ rev: 1, action: 'idle', at: 5000, mood: 'ok' });
  let captured = null;
  harness.sandbox.SPG_BONGO = { create: async (opts) => { captured = opts; return { close() {}, hitTest() { return false; } }; } };
  assert.equal(await harness.sandbox.__spgBongo.enter(), true);
  assert.ok(captured && typeof captured.onDragEnd === 'function', 'bongo controller 必须拿到拖动回调');
  captured.onDragStart();
  const before = harness.posts.length;
  captured.onDragEnd({ dx: 192, dy: -54, moved: true });
  await harness.flush();
  const last = harness.posts[harness.posts.length - 1];
  assert.equal(harness.posts.length, before + 1);
  assert.equal(last.type, 'pose');
  assert.ok(Math.abs(last.x - (0.5 + 192 / 1920)) < 1e-9, 'x 应加 dx / viewport.w：' + last.x);
  assert.ok(Math.abs(last.y - (0.92 - 54 / 1080)) < 1e-9, 'y 应加 dy / viewport.h：' + last.y);
  assert.ok(!Object.prototype.hasOwnProperty.call(last, 'scale') || last.scale === undefined, 'pose 写入不带 scale');
  harness.cleanup();
});

test('桌面模式等待首帧时保留网页，关闭后忽略迟到的启动回复', async t => {
  const h = await startEnabled({rev:1, action:'idle', at:5000, mood:'ok'});
  t.after(h.cleanup);
  const fetch = h.sandbox.fetch;
  let finish;
  h.sandbox.fetch = (url,opts) => String(url).endsWith('/desktop/launch')
    ? new Promise(resolve => { finish = resolve; }) : fetch(url,opts);
  const pending = h.window.__spgOpenDesktop();
  await h.flush();
  assert.notEqual(h.root.style.display,'none');
  await h.window.__spgCloseDesktop();
  finish({ok:true,json:async () => ({ok:true})});
  assert.equal(await pending,false);
  assert.notEqual(h.root.style.display,'none');
});

test('持久化的桌面模式启动失败，网页保持可见且不循环启动', async t => {
  const h = makeMountHarness();
  t.after(h.cleanup);
  const fetch = h.sandbox.fetch;
  let launches = 0;
  h.sandbox.fetch = (url,opts) => {
    if (!String(url).endsWith('/desktop/launch')) return fetch(url,opts);
    launches++;
    return Promise.resolve({ok:true,json:async () => ({ok:false,reason:'desktop-unavailable'})});
  };
  h.setSnapshot({...builtSnapshot(), desktop:{enabled:true,active:false}});
  for (const ms of [16,7000,7000]) {
    await h.step(ms);
    assert.notEqual(h.root.style.display,'none');
  }
  assert.equal(launches,1);
});

test('宿主确认桌面退出后，过期的旅行状态不能再隐藏网页或重开进程', async t => {
  const h = makeMountHarness();
  t.after(h.cleanup);
  const fetch = h.sandbox.fetch;
  h.sandbox.fetch = (url,opts) => String(url).endsWith('/travel/tick')
    ? Promise.resolve({ok:true,json:async () => ({ok:true,desktop:true,trip:{status:'idle'}})}) : fetch(url,opts);
  h.setSnapshot({...builtSnapshot(), desktop:{enabled:true,active:true}});
  await h.step(16);
  assert.equal(h.root.style.display,'none');
  h.setSnapshot({...builtSnapshot(), desktop:{enabled:false,active:false}});
  await h.step(500);
  await h.step(7000);
  assert.equal(h.root.style.display,'');
  assert.equal(h.root.hidden,false);
  assert.equal(h.fetches.some(url => String(url).endsWith('/desktop/launch')),false);
});

test('桌面模式设置：tick.desktop=true → 隐藏网页并调 /desktop/launch；false → 恢复网页', async () => {
  const harness = await startEnabled({ rev: 1, action: 'idle', at: 5000, mood: 'ok' });
  const baseFetch = harness.sandbox.fetch;
  let desk = true;
  harness.sandbox.fetch = (url, opts) => {
    if (String(url).endsWith('/travel/tick')) {
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true, dnd: false, desktop: desk, trip: { status: 'idle' } }) });
    }
    return baseFetch(url, opts);
  };
  await harness.step(7000);
  await harness.flush();
  assert.equal(harness.root.style.display, 'none', '桌面模式开启时，网页里的那份必须让位');
  assert.ok(harness.fetches.some((u) => String(u).endsWith('/desktop/launch')), '刷新后要能自动尝试拉起/复用桌面窗');
  desk = false;
  await harness.step(7000);
  await harness.flush();
  assert.equal(harness.root.style.display, '', '关闭桌面模式后恢复网页显示');
  harness.cleanup();
});

test('R70 动作菜单靠下/大视口：挂载后用真实排版高度二次夹取，菜单底边不得出屏', async () => {
  // 真浏览器 1354 高视口：动作菜单 CSS max-height:72vh≈975，但 openActionMenu 原先只按 estH=540
  // 去 clamp；clientY=400 时 top 仍是 400 → 底边 1177 出屏（用户截图）。
  const harness = await startEnabled({ rev: 1, action: 'idle', at: 5000, mood: 'ok' }, { atlasActions: ATLAS.actions });
  const create = harness.document.createElement;
  harness.document.createElement = (tag) => {
    const el = create(tag);
    if (el && el.setAttribute) {
      const setAttr = el.setAttribute;
      el.setAttribute = function (name, value) {
        setAttr.call(this, name, value);
        if (name === 'data-spg-menu-actions') {
          // 模拟 1354 高视口下 36 段菜单实际 72vh = 975 高（这里取 777.6 方便断言）。
          this.getBoundingClientRect = () => ({ left: 0, top: 0, right: 300, bottom: 777.6, width: 300, height: 777.6 });
        }
      };
    }
    return el;
  };
  harness.inputHandler({ type: 'contextmenu', x: 600, y: 400 });
  await harness.flush();
  const menuEl = harness.shadow.querySelector('[data-spg-menu]');
  const actionsItem = menuEl.children.find((c) => c.getAttribute && c.getAttribute('data-spg-menu-item') === 'actions');
  assert.ok(actionsItem, '右键菜单应有动作入口');
  // 主菜单被夹到 clientY=400 打开；点它后动作菜单的初始 anchor 也是 top=400。
  menuEl.getBoundingClientRect = () => ({ left: 100, top: 400, right: 290, bottom: 570, width: 190, height: 170 });
  menuEl.dispatch('click', { target: actionsItem, preventDefault() {}, stopPropagation() {} });
  await harness.flush();
  const actionMenu = harness.shadow.querySelector('[data-spg-menu-actions]');
  assert.ok(actionMenu, '动作菜单应打开');
  const top = parseFloat(actionMenu.style.top);
  const left = parseFloat(actionMenu.style.left);
  assert.ok(Number.isFinite(top) && Number.isFinite(left), '菜单必须设置数字 left/top');
  assert.equal(Math.round(top * 10) / 10, 294.4, '应用真实高度 777.6 重新夹取：1080 - 777.6 - 8 = 294.4');
  assert.ok(top + 777.6 <= harness.window.innerHeight - 8 + 0.01,
    '菜单底边不得出屏：top=' + top + ' vh=' + harness.window.innerHeight);
  assert.ok(left + 300 <= harness.window.innerWidth - 8, '横向也要夹在视口内');
  harness.cleanup();
});
