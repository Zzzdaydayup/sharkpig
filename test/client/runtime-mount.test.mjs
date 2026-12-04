/**
 * W3b / P2a · 客户端挂载接线的测试（无真实浏览器）
 *
 * 三部分：
 *   1) 纯函数：vm 直接加载 86-runtime-mount.js（不提供 DOM/React），验证
 *      offset / playKey / URL / 轮询间隔 / 默认摆位 / 拖拽换算 / 菜单项；
 *      加载成功本身也证明顶层不碰 DOM。
 *   2) 行为：最小 React/DOM 桩 + 假渲染器，验证「轮询快照 → play/setPose」和
 *      P2a 的默认摆位 / 拖拽提交 / 右键菜单开关。
 *   3) 不验证 Canvas 绘制、真实层叠与 DPR；那些仍由真机验收。
 *
 * 重点回归：rev 每 100ms 都变，play 只认 action|at|mood，不能被 rev 带着 10Hz 重启。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const SOURCE = readFileSync(new URL('../../lib/client/parts/86-runtime-mount.js', import.meta.url), 'utf8');

/** 在干净 vm 里加载片段，返回沙箱（globalThis.SPG_RUNTIME_MOUNT 在沙箱上）。 */
function loadPart() {
  const sandbox = { console };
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
  assert.equal(M.version, 'w3b-2');
  for (const name of [
    'clockOffset', 'playKey', 'atlasUrl', 'imageUrl', 'interval',
    'isDefaultPose', 'needsPlacement', 'placement', 'poseFromDelta', 'menuItems', 'viewport', 'normalizePose',
  ]) {
    assert.equal(typeof M[name], 'function', name + ' 应是函数');
  }
  closeTo(M.defaultScale, 420 / 640, 'defaultScale');
  assert.equal(typeof part.RuntimeMount, 'function');
  assert.doesNotMatch(SOURCE, /^\s*(?:import|export)\b/m);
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

test('interval：关闭 1s；打开 10Hz；页面隐藏一律 1s', () => {
  assert.equal(M.interval(false, false), 1000);
  assert.equal(M.interval(false, true), 1000);
  assert.equal(M.interval(true, false), 100);
  assert.equal(M.interval(true, true), 1000);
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

test('needsPlacement：canonical 或任何非 0.65625 的 scale 都要重算；0.65625（含拖拽后）不重算', () => {
  const d = 420 / 640;
  assert.equal(M.defaultScale, d);
  // canonical 不能丢
  assert.equal(M.needsPlacement({ x: 0.5, y: 0.92, scale: 1, flip: false }), true);
  // 旧 1× 但 x/y 不是 canonical（旧页面拖过）：只看 scale
  assert.equal(M.needsPlacement({ x: 0.79, y: 0.718, scale: 1, flip: true }), true);
  assert.equal(M.needsPlacement({ x: 0.5, y: 0.92, scale: 1.1667 }), true);
  assert.equal(M.needsPlacement({ x: 0.2, y: 0.3, scale: 1.2 }), true);
  // 新默认/拖拽后的 0.65625：不重算
  assert.equal(M.needsPlacement({ x: 0.2, y: 0.3, scale: d, flip: true }), false);
  assert.equal(M.needsPlacement({ x: 0.5004, y: 0.9204, scale: d + 0.0004 }), false);
  // 非法值不触发重算
  assert.equal(M.needsPlacement(null), false);
  assert.equal(M.needsPlacement({ x: 0.5, y: 0.92 }), false);
  assert.equal(M.needsPlacement({ x: 0.5, y: 0.92, scale: 0 }), false);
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

test('menuItems：固定三项；勿扰文案跟 dnd 切换', () => {
  assert.deepEqual([...M.menuItems(false)], ['🍅 番茄钟', '🐷 猪猪食堂', '🔔 勿扰：关']);
  assert.deepEqual([...M.menuItems(true)], ['🍅 番茄钟', '🐷 猪猪食堂', '🔕 勿扰：开']);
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

function makeMountHarness() {
  let now = 1000;
  let nextTimerId = 1;
  const timers = new Map();
  const plays = [];
  const poses = [];
  const posts = [];
  const menuPosts = [];
  let inputHandler = null;
  let snapshot = { ok: true, enabled: false, reason: 'disabled' };
  let hostPose = { x: 0.5, y: 0.92, scale: 1, flip: false };
  let dnd = false;
  const atlas = { version: 1, pages: [], actions: {} };

  const head = makeElement('head');
  const shadow = makeElement('shadow-root');
  shadow.attach = true;
  const canvas = makeElement('canvas');
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, right: 320, bottom: 300, width: 320, height: 300 });
  const root = {
    shadowRoot: null,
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
    setPose(pose) { poses.push({ ...pose }); },
    bounds() { return { w: 319, h: 297, anchorX: 152.58, anchorY: 285, sourceW: 640, sourceH: 360, sourceAnchorX: 318.58, sourceAnchorY: 337 }; },
    hitTest(x, y) { hitCalls.push([x, y]); return hitTarget; },
    destroy() {},
  };

  const resp = (obj) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(obj) });
  const sandbox = {
    console,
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
  };
  sandbox.globalThis = sandbox;
  sandbox.SPG_RUNTIME = {
    createRenderer(options) {
      inputHandler = options.onInput;
      rendererContainer = options.container;
      return renderer;
    },
  };
  sandbox.fetch = (url, opts) => {
    const u = String(url);
    const body = opts && opts.body ? JSON.parse(opts.body) : null;
    if (u.endsWith('/atlas.json')) return resp(atlas);
    if (u.endsWith('/runtime/input')) {
      posts.push(body);
      if (body && body.type === 'pose') {
        // 假宿主：把提交的 pose 写回 LifeState，下一次 /runtime 快照带上它（与真实宿主同语义）。
        hostPose = { x: body.x, y: body.y, scale: body.scale, flip: body.flip === true };
      }
      return resp({ ok: true });
    }
    if (u.endsWith('/runtime')) return resp({ ...snapshot, pose: { ...hostPose } });
    if (u.endsWith('/state')) return resp({ settings: { dnd } });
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
    posts,
    menuPosts,
    shadow,
    document,
    window,
    canvas,
    hitCalls,
    flush,
    get inputHandler() { return inputHandler; },
    setSnapshot(next) { snapshot = next; },
    setHostPose(pose) { hostPose = { ...pose }; },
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

/** 挂载后推进到第一份 enabled 快照处理完（atlas→createRenderer→首次 play）。 */
async function startEnabled(intent) {
  const harness = makeMountHarness();
  harness.setSnapshot(enabledSnapshot(intent));
  await harness.step(16);
  assert.equal(harness.plays.length, 1, '首个 intent 必须 play 一次');
  return harness;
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

test('P2a 默认摆位：首次 enabled + 宿主默认 pose → POST 一次 pose，scale=420/640、右上角 margin 24/100', async () => {
  const harness = await startEnabled({ rev: 1, action: 'idle', at: 5000, mood: 'ok' });
  const posePosts = harness.posts.filter((body) => body && body.type === 'pose');
  assert.equal(posePosts.length, 1, '默认摆位必须提交且只提交一次');

  const sent = posePosts[0];
  const scale = 420 / 640;
  closeTo(sent.scale, scale, 'scale');
  closeTo(sent.x, (1920 - 24 - (640 - 318.58) * scale) / 1920, 'x');
  closeTo(sent.y, (100 + 337 * scale) / 1080, 'y');
  assert.equal(sent.flip, false);

  // 本地先跟手（ADR-001 §4：输入期间允许本地 setPose），下一拍宿主回显后仍用同一位置。
  const localPose = harness.poses.find((pose) => Math.abs(pose.scale - scale) < 1e-9);
  assert.ok(localPose, '本地也必须先 setPose，不能等 100ms 才动');
  closeTo(localPose.x, sent.x, 'local x');
  closeTo(localPose.y, sent.y, 'local y');

  // 宿主回显 0.65625 后不能再每拍重发
  for (let i = 0; i < 10; i += 1) await harness.step(100);
  assert.equal(
    harness.posts.filter((body) => body && body.type === 'pose').length,
    1,
    'canonical 的自动摆位也只能做一次',
  );
  harness.cleanup();
});

test('P-size-root：宿主 scale=1（旧 1×，x/y 非 canonical）→ 自动算 0.65625 并只 POST 一次', async () => {
  const harness = makeMountHarness();
  const scale = 420 / 640;
  // 真实线上出现过的样子：scale=1 但 x/y 已经不是 canonical（旧页面拖过/写过）
  harness.setHostPose({ x: 0.79296875, y: 0.7181836528758829, scale: 1, flip: true });
  harness.setSnapshot(enabledSnapshot({ rev: 1, action: 'idle', at: 5000, mood: 'ok' }));
  await harness.step(16);

  const posePosts = harness.posts.filter((body) => body && body.type === 'pose');
  assert.equal(posePosts.length, 1, '旧 1× 必须自动重算且只提交一次');
  const sent = posePosts[0];
  closeTo(sent.scale, scale, 'scale');
  closeTo(sent.x, (1920 - 24 - (640 - 318.58) * scale) / 1920, 'x');
  closeTo(sent.y, (100 + 337 * scale) / 1080, 'y');
  assert.equal(sent.flip, true, '重算尺寸不能把用户翻的面翻回去');

  const localPose = harness.poses.find((pose) => Math.abs(pose.scale - scale) < 1e-9);
  assert.ok(localPose, '本地也必须先 setPose 到 0.65625');
  closeTo(localPose.x, sent.x, 'local x');
  closeTo(localPose.y, sent.y, 'local y');

  // 宿主回显 0.65625 后，连续 10 拍都不许重发（自动重算只做一次）
  for (let i = 0; i < 10; i += 1) await harness.step(100);
  assert.equal(
    harness.posts.filter((body) => body && body.type === 'pose').length,
    1,
    '宿主已是 0.65625 时不能再提交默认位',
  );
  harness.cleanup();
});

test('P-size-root：宿主 scale=1.1667（P2a 旧默认）→ 同样重算 0.65625', async () => {
  const harness = makeMountHarness();
  const scale = 420 / 640;
  harness.setHostPose({ x: 0.5, y: 0.92, scale: 1.166666, flip: false });
  harness.setSnapshot(enabledSnapshot({ rev: 1, action: 'idle', at: 5000, mood: 'ok' }));
  await harness.step(16);

  const posePosts = harness.posts.filter((body) => body && body.type === 'pose');
  assert.equal(posePosts.length, 1, 'P2a 旧默认也要重算且只提交一次');
  closeTo(posePosts[0].scale, scale, 'scale');
  closeTo(posePosts[0].x, (1920 - 24 - (640 - 318.58) * scale) / 1920, 'x');
  closeTo(posePosts[0].y, (100 + 337 * scale) / 1080, 'y');
  assert.ok(
    harness.poses.some((pose) => Math.abs(pose.scale - scale) < 1e-9),
    '本地必须 setPose 到 0.65625',
  );

  for (let i = 0; i < 10; i += 1) await harness.step(100);
  assert.equal(
    harness.posts.filter((body) => body && body.type === 'pose').length,
    1,
    '宿主回显后不能再重发',
  );
  harness.cleanup();
});

test('P2a 默认摆位：宿主已是 0.65625（用户拖过）→ 不覆盖、不提交 pose', async () => {
  const harness = makeMountHarness();
  const scale = 420 / 640;
  harness.setHostPose({ x: 0.2, y: 0.3, scale, flip: true });
  harness.setSnapshot(enabledSnapshot({ rev: 1, action: 'idle', at: 5000, mood: 'ok' }));
  await harness.step(16);

  assert.equal(harness.posts.filter((body) => body && body.type === 'pose').length, 0, '0.65625 的拖拽位置绝不能覆盖');
  const settled = harness.poses.at(-1);
  assert.deepEqual({ ...settled }, { x: 0.2, y: 0.3, scale, flip: true });

  for (let i = 0; i < 5; i += 1) await harness.step(100);
  assert.equal(harness.posts.filter((body) => body && body.type === 'pose').length, 0, '多拍也不能重算');
  harness.cleanup();
});

test('P-size-root：旧客户端重算后又写回 1× → 能再次纠正，但不会每 100ms 重发', async () => {
  const harness = makeMountHarness();
  const scale = 420 / 640;
  const posePosts = () => harness.posts.filter((body) => body && body.type === 'pose');
  harness.setHostPose({ x: 0.5, y: 0.92, scale: 1, flip: false });
  harness.setSnapshot(enabledSnapshot({ rev: 1, action: 'idle', at: 5000, mood: 'ok' }));
  await harness.step(16);
  assert.equal(posePosts().length, 1, '首次重算');
  await harness.step(100);   // 宿主回显 0.65625，optimistic 清空

  // 旧客户端写回 1× 并连续 10 拍都保持旧值：冷却窗口内不能每拍重发
  harness.setHostPose({ x: 0.5, y: 0.92, scale: 1, flip: false });
  for (let i = 0; i < 10; i += 1) await harness.step(100);
  assert.equal(posePosts().length, 1, '冷却期内不能每 100ms 重发');
  closeTo(harness.poses.at(-1).scale, scale, '旧 1× 不能被演出来，保持 0.65625');

  // 冷却结束：只补一次纠正
  await harness.step(1000);
  assert.equal(posePosts().length, 2, '冷却后应再次纠正且只一次');
  closeTo(posePosts().at(-1).scale, scale, '第二次纠正仍是 0.65625');
  await harness.step(100);   // 宿主回显
  assert.equal(harness.poses.at(-1).scale, scale);

  // 再写回 P2a 旧默认：同样能纠正，证明不是只对 1× 生效
  harness.setHostPose({ x: 0.5, y: 0.92, scale: 1.166666, flip: false });
  for (let i = 0; i < 5; i += 1) await harness.step(100);
  assert.equal(posePosts().length, 2, '第二次冷却期内也不能重发');
  await harness.step(2000);
  assert.equal(posePosts().length, 3, '冷却结束后再次纠正');
  closeTo(posePosts().at(-1).scale, scale, '第三次纠正仍是 0.65625');
  harness.cleanup();
});

test('P2a 拖拽：dx/dy 累加成绝对位移，拖动中本地跟手，dragend 提交最终 pose 且不发 click', async () => {
  const harness = await startEnabled({ rev: 1, action: 'idle', at: 5000, mood: 'ok' });
  await harness.flush();
  const startPose = harness.poses.at(-1);
  const posePostsBefore = harness.posts.filter((body) => body && body.type === 'pose').length;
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
  const posePosts = harness.posts.filter((body) => body && body.type === 'pose');
  assert.equal(posePosts.length, posePostsBefore + 1, 'dragend 必须提交一次最终 pose');
  const sent = posePosts.at(-1);
  closeTo(sent.x, expected.x, '提交 x');
  closeTo(sent.y, expected.y, '提交 y');
  closeTo(sent.scale, startPose.scale, '提交 scale');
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

test('P2a 右键菜单：三项 / 从 /state 读 dnd / 点击 POST /menu/action 后关闭', async () => {
  const harness = await startEnabled({ rev: 1, action: 'idle', at: 5000, mood: 'ok' });
  harness.setDnd(true);

  harness.inputHandler({ type: 'contextmenu', x: 600, y: 400 });
  await harness.flush();

  const menuEl = harness.shadow.querySelector('[data-spg-menu]');
  assert.ok(menuEl, '右键应弹出 shadow 内菜单');
  assert.equal(menuEl.children.length, 3);
  assert.deepEqual(
    Array.from(menuEl.children, (item) => item.textContent),
    ['🍅 番茄钟', '🐷 猪猪食堂', '🔕 勿扰：开'],
    '第三项应跟 GET /state 的 settings.dnd',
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
  assert.equal(menus[0].children.length, 3);
  assert.deepEqual(Array.from(menus[0].children, (item) => item.textContent), ['🍅 番茄钟', '🐷 猪猪食堂', '🔔 勿扰：关']);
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
