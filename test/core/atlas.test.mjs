/**
 * W2 · 帧图集渲染器的 Node 侧测试（无 DOM、无浏览器）。
 *
 * 用 vm.runInNewContext 直接加载 lib/client/parts/84-runtime.js，
 * 只提供 globalThis / window / document / canvas 的最小桩：
 *   - 顶层脚本不能执行 DOM 操作（加载成功本身就证明这一点）；
 *   - createRenderer 之后的 drawImage 全部落到 FakeContext.ops，可断言「画了哪一页的哪一帧」；
 *   - raf/now/loadImage 全部注入，时间与网络都可控。
 *
 * 这里验证的是调度/缓存/交互的纯逻辑；真实浏览器的 Canvas、WebP alpha、DPR、
 * 空窗可视化仍必须由预览页人工/真机验证（见报告）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const SOURCE = readFileSync(new URL('../../lib/client/parts/84-runtime.js', import.meta.url), 'utf8');
const REAL_ATLAS = JSON.parse(readFileSync(new URL('../../design/runtime-spike-v2/atlas.json', import.meta.url), 'utf8'));

// ── 最小 DOM 桩 ────────────────────────────────────────────────────────────
class FakeContext {
  constructor(canvas) {
    this.canvas = canvas;
    this.ops = [];
    this.imageSmoothingEnabled = true;
    this.transform = null;
    this.globalAlpha = 1;
  }

  setTransform(a, b, c, d, e, f) {
    this.transform = [a, b, c, d, e, f];
  }

  clearRect(x, y, w, h) {
    this.ops.push({ op: 'clearRect', x, y, w, h });
  }

  drawImage(bitmap, sx, sy, sw, sh, dx, dy, dw, dh) {
    this.ops.push({ op: 'drawImage', bitmap, sx, sy, sw, sh, dx, dy, dw, dh, alpha: this.globalAlpha });
  }

  lastDraw() {
    for (let i = this.ops.length - 1; i >= 0; i -= 1) {
      if (this.ops[i].op === 'drawImage') return this.ops[i];
    }
    return null;
  }
}

class FakeCanvas {
  constructor(options = {}) {
    this.width = 0;
    this.height = 0;
    this.style = Object.create(null);
    this.parentNode = null;
    this.listeners = Object.create(null);
    this.ctx = new FakeContext(this);
    this.captured = [];
    this.contexts = [];          // 记录被要过哪些上下文（R4.3：主 canvas 只该被要 2d）
    this.no2d = options.no2d === true;
    this.throw2d = options.throw2d === true;
    this.webgl = options.webgl === true;
  }

  getContext(type) {
    this.contexts.push(type);
    if (type === '2d') {
      if (this.throw2d) throw new Error('2d disabled');
      return this.no2d ? null : this.ctx;
    }
    if (type === 'webgl2' || type === 'webgl') {
      if (!this.webgl) return null;
      return { getExtension: () => ({ loseContext() { /* 探测完释放 */ } }) };
    }
    return null;
  }

  addEventListener(type, handler, options) {
    (this.listeners[type] || (this.listeners[type] = [])).push({ handler, options });
  }

  removeEventListener(type, handler) {
    this.listeners[type] = (this.listeners[type] || []).filter((entry) => entry.handler !== handler);
  }

  setPointerCapture(id) {
    this.captured.push(id);
  }

  releasePointerCapture() { /* noop */ }

  getBoundingClientRect() {
    const width = Number.parseFloat(this.style.width) || this.width;
    const height = Number.parseFloat(this.style.height) || this.height;
    return { left: 0, top: 0, width, height, right: width, bottom: height };
  }

  fire(type, event) {
    for (const entry of this.listeners[type] || []) entry.handler(event);
  }
}

function makeContainer(width = 800, height = 600) {
  const container = {
    children: [],
    clientWidth: width,
    clientHeight: height,
    style: Object.create(null),
    appendChild(child) {
      if (child.parentNode && child.parentNode !== container) child.parentNode.removeChild(child);
      child.parentNode = container;
      container.children.push(child);
      return child;
    },
    removeChild(child) {
      const index = container.children.indexOf(child);
      if (index >= 0) container.children.splice(index, 1);
      child.parentNode = null;
      return child;
    },
    getBoundingClientRect() {
      return { left: 0, top: 0, width, height, right: width, bottom: height };
    },
  };
  return container;
}

function makeDocument(options = {}) {
  const listeners = Object.create(null);
  return {
    visibilityState: 'visible',
    createElement(tag) {
      assert.equal(tag, 'canvas');
      // 每次新建一个：WebGL 能力探测用临时 canvas，不能复用主渲染 canvas。
      return new FakeCanvas({
        no2d: options.context2d === false,
        throw2d: options.throw2d === true,
        webgl: options.webgl === true,
      });
    },
    addEventListener(type, handler) {
      (listeners[type] || (listeners[type] = [])).push(handler);
    },
    removeEventListener(type, handler) {
      listeners[type] = (listeners[type] || []).filter((entry) => entry !== handler);
    },
    emit(type, event) {
      for (const handler of listeners[type] || []) handler(event || { type });
    },
  };
}

function makeWindow() {
  const listeners = Object.create(null);
  return {
    devicePixelRatio: 2,
    addEventListener(type, handler) {
      (listeners[type] || (listeners[type] = [])).push(handler);
    },
    removeEventListener(type, handler) {
      listeners[type] = (listeners[type] || []).filter((entry) => entry !== handler);
    },
    emit(type, event) {
      for (const handler of listeners[type] || []) handler(event || { type });
    },
  };
}

/** vm 沙箱里加载 part；返回 SPG_RUNTIME 与 document/window 桩。 */
function makeRuntime(options = {}) {
  const doc = makeDocument(options);
  const win = makeWindow();
  const sandbox = {
    console,
    Promise,
    setTimeout,
    clearTimeout,
    window: win,
    document: doc,
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(SOURCE, sandbox, { filename: '84-runtime.js' });
  return { RT: sandbox.SPG_RUNTIME, doc, win, sandbox };
}

// ── 可控时钟 / 可控页加载器 ────────────────────────────────────────────────
function makeClock() {
  let time = 0;
  let nextId = 1;
  let rafCalls = 0;
  const queue = new Map();
  return {
    now: () => time,
    raf(callback) {
      rafCalls += 1;
      const id = nextId;
      nextId += 1;
      queue.set(id, callback);
      return id;
    },
    cancelRaf(id) {
      queue.delete(id);
    },
    step(ms = 0) {
      time += ms;
      const callbacks = Array.from(queue.values());
      queue.clear();
      for (const callback of callbacks) callback(time);
      return callbacks.length;
    },
    pending: () => queue.size,
    // R4.3：static 档的硬断言是「一次 rAF 都不许排」，所以单独数调用次数（不只是队列长度）。
    get rafCalls() { return rafCalls; },
    setNow(value) {
      time = value;
    },
  };
}

function makeLoader() {
  const calls = [];
  const records = new Map();
  return {
    calls,
    loadImage(url) {
      calls.push(url);
      let resolve;
      let reject;
      const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
      records.set(url, { url, promise, resolve, reject });
      return promise;
    },
    resolve(url) {
      const record = records.get(url);
      assert.ok(record, `没有在等 ${url} 的加载`);
      const bitmap = {
        url,
        closed: false,
        close() { this.closed = true; },
      };
      record.resolve(bitmap);
      return bitmap;
    },
    reject(url, error) {
      const record = records.get(url);
      assert.ok(record, `没有在等 ${url} 的加载`);
      record.reject(error || new Error('load failed: ' + url));
    },
  };
}

/** 让 Promise 链跑完（不是 rAF：rAF 只由 clock.step 驱动）。 */
function flush() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/** vm 沙箱里造出来的数组原型不同，跨 realm 断言前先转成宿主数组。 */
function hostArray(value) {
  return Array.from(value);
}

/** 小 atlas：9 个动作 + 一个 loop:false 的 once；p0/p1/p2 各一页。 */
function makeAtlas() {
  const pages = [
    { id: 'p0', image: 'atlas-0.webp', w: 2048, h: 2048 },
    { id: 'p1', image: 'atlas-1.webp', w: 2048, h: 2048 },
    { id: 'p2', image: 'atlas-2.webp', w: 2048, h: 2048 },
  ];
  const action = (page, count, loop = 'cycle') => ({
    fps: 24,
    loop,
    frames: Array.from({ length: count }, () => ({ page, rect: [0, 0, 10, 10], off: [0, 0] })),
  });
  return {
    version: 1,
    character: 'sharkpig',
    sourceSize: [640, 360],
    anchor: [0, 0],
    pages,
    actions: {
      idle: action('p0', 60),
      walk: action('p1', 10),
      eat: action('p2', 10),
      react: action('p0', 1),
      work: action('p0', 1),
      wait: action('p0', 1),
      sleep: action('p0', 1, 'pingpong'),
      stretch: action('p0', 1, 'pingpong'),
      celebrate: action('p0', 1),
      once: action('p0', 3, false),
    },
  };
}

function setup(options = {}) {
  const { RT, doc, win } = makeRuntime(options);
  const clock = makeClock();
  const loader = makeLoader();
  const container = makeContainer();
  const inputs = [];
  const renderer = RT.createRenderer({
    container,
    atlas: options.atlas || makeAtlas(),
    mode: options.mode,
    loadImage: options.loadImage || loader.loadImage,
    now: clock.now,
    raf: clock.raf,
    cancelRaf: clock.cancelRaf,
    maxPages: options.maxPages,
    smoothing: options.smoothing,
    onInput: (event) => inputs.push(event),
  });
  if (options.mount !== false) renderer.mount();
  return { RT, renderer, loader, container, clock, doc, win, inputs, canvas: container.children[0] };
}

// ── validateAtlas ─────────────────────────────────────────────────────────
test('validateAtlas：冻结 schema 的真实 atlas 通过', () => {
  const { RT } = makeRuntime();
  const result = RT.validateAtlas(REAL_ATLAS);
  assert.equal(result.ok, true, result.errors.join('\n'));
  assert.deepEqual(Array.from(result.errors), []);
});

test('validateAtlas：rect 越界 / 缺 page / fps<=0 / loop 非法 / 缺帧 / 缺动作都报错', () => {
  const { RT } = makeRuntime();
  const cases = [
    ['rect 越界', (atlas) => { atlas.actions.idle.frames[0].rect = [2040, 0, 100, 10]; }, /越界/],
    ['缺 page', (atlas) => { atlas.actions.idle.frames[0].page = 'p404'; }, /page/],
    ['fps<=0', (atlas) => { atlas.actions.idle.fps = 0; }, /fps/],
    ['loop 非法', (atlas) => { atlas.actions.idle.loop = 'bounce'; }, /loop/],
    ['缺帧', (atlas) => { atlas.actions.idle.frames = []; }, /frames/],
    ['缺动作', (atlas) => { delete atlas.actions.sleep; }, /缺少动作/],
  ];
  for (const [name, mutate, pattern] of cases) {
    const atlas = structuredClone(REAL_ATLAS);
    mutate(atlas);
    const result = RT.validateAtlas(atlas);
    assert.equal(result.ok, false, name + ' 应该报错');
    assert.ok(
      result.errors.some((message) => pattern.test(message)),
      name + ' 的错误信息不匹配：' + result.errors.join(' | '),
    );
  }
});

test('createRenderer：非法 atlas 直接抛错，不静默降级', () => {
  const { RT } = makeRuntime();
  const atlas = structuredClone(REAL_ATLAS);
  atlas.actions.idle.fps = -1;
  assert.throws(
    () => RT.createRenderer({ container: makeContainer(), atlas }),
    (error) => /atlas 非法/.test(error.message) && Array.isArray(error.errors),
  );
});

// ── frameAt ───────────────────────────────────────────────────────────────
test('frameAt：cycle 回绕、fps=24 边界、elapsed<0 夹到 0', () => {
  const { RT } = makeRuntime();
  const idle = REAL_ATLAS.actions.idle; // 57 帧 / 24fps / cycle
  assert.equal(idle.frames.length, 57);

  assert.equal(RT.frameAt(idle, -1), 0);
  assert.equal(RT.frameAt(idle, Number.NaN), 0);
  assert.equal(RT.frameAt(idle, 0), 0);
  assert.equal(RT.frameAt(idle, 41), 0);    // 41*24/1000 = 0.984
  assert.equal(RT.frameAt(idle, 42), 1);    // 42*24/1000 = 1.008（24fps 的帧边界）
  assert.equal(RT.frameAt(idle, 1000), 24);
  assert.equal(RT.frameAt(idle, 1042), 25);
  assert.equal(RT.frameAt(idle, 2334), 56);
  assert.equal(RT.frameAt(idle, 2375), 0);  // 57 帧回绕
  assert.equal(RT.frameAt(idle, 2417), 1);
  assert.equal(RT.frameAt(idle, 60_000), Math.floor((60_000 * 24) / 1000) % 57);
});

test('frameAt：pingpong 对称、周期 2n-2、端点只出现一次', () => {
  const { RT } = makeRuntime();
  const sleep = REAL_ATLAS.actions.sleep; // 42 帧 / pingpong
  assert.equal(RT.frameAt(sleep, 0), 0);
  assert.equal(RT.frameAt(sleep, 1709), 41); // step 41
  assert.equal(RT.frameAt(sleep, 1750), 40); // step 42 → 82-42
  assert.equal(RT.frameAt(sleep, 1751), 40); // step 42
  assert.equal(RT.frameAt(sleep, 3375), 1);  // step 81 → 82-81
  assert.equal(RT.frameAt(sleep, 3417), 0);  // step 82 → 周期回绕

  const seq = [];
  const action = { fps: 1000, loop: 'pingpong', frames: new Array(42).fill(null) };
  for (let step = 0; step < 84; step += 1) seq.push(RT.frameAt(action, step));
  assert.deepEqual(seq.slice(0, 4), [0, 1, 2, 3]);
  assert.deepEqual(seq.slice(40, 45), [40, 41, 40, 39, 38]);
  assert.deepEqual(seq.slice(80, 84), [2, 1, 0, 1]);
  assert.equal(new Set(seq.slice(0, 82)).size, 42);
});

test('frameAt：loop:false 到末帧夹住，不再前进', () => {
  const { RT } = makeRuntime();
  const action = { fps: 24, loop: false, frames: new Array(44).fill(null) };
  assert.equal(RT.frameAt(action, -50), 0);
  assert.equal(RT.frameAt(action, 0), 0);
  assert.equal(RT.frameAt(action, 100), 2);
  assert.equal(RT.frameAt(action, 1791), 42); // 42.984
  assert.equal(RT.frameAt(action, 1792), 43); // 43.008
  assert.equal(RT.frameAt(action, 100_000), 43);
});

// ── 页管理 / 不空白 ───────────────────────────────────────────────────────
test('页管理：maxPages=2 时加载第 3 页会淘汰最旧页并 close()', async () => {
  const s = setup({ maxPages: 2 });
  s.renderer.play({ action: 'idle', at: 0 });
  const bitmap0 = s.loader.resolve('atlas-0.webp');
  await flush();
  s.clock.step(0);
  assert.equal(s.renderer.stats().action, 'idle');

  s.renderer.play({ action: 'walk', at: s.clock.now() });
  const bitmap1 = s.loader.resolve('atlas-1.webp');
  await flush();
  s.clock.step(16);
  assert.equal(s.renderer.stats().action, 'walk');
  assert.deepEqual(hostArray(s.renderer.stats().pages).map((page) => page.id).sort(), ['p0', 'p1']);
  assert.equal(bitmap0.closed, false);

  s.renderer.play({ action: 'eat', at: s.clock.now() });
  // p2 开始加载前，最旧的 p0 已被淘汰；正在演的 p1 与等待中的 p2 受保护。
  assert.equal(bitmap0.closed, true, '最旧页必须 close()');
  assert.deepEqual(hostArray(s.renderer.stats().pages).map((page) => page.id).sort(), ['p1', 'p2']);

  const bitmap2 = s.loader.resolve('atlas-2.webp');
  await flush();
  s.clock.step(16);
  assert.equal(s.renderer.stats().action, 'eat');
  assert.equal(s.renderer.stats().pages.length, 2);
  assert.equal(bitmap1.closed, false);
  assert.equal(bitmap2.closed, false);
});

test('页管理：maxPages=1 时切换完成立即回收旧页（切换期间允许短暂 2 张）', async () => {
  const s = setup({ maxPages: 1 });
  s.renderer.play({ action: 'idle', at: 0 });
  const bitmap0 = s.loader.resolve('atlas-0.webp');
  await flush();
  s.clock.step(0);

  s.renderer.play({ action: 'walk', at: s.clock.now() });
  const bitmap1 = s.loader.resolve('atlas-1.webp');
  await flush();
  // 目标页就绪前必须保留旧页，否则会空白；此时短暂驻留 2 张是「不空窗」的代价。
  assert.equal(s.renderer.stats().pages.length, 2);

  s.clock.step(16); // 下一个 rAF 切过去，activate 里立即 enforceCap
  assert.equal(s.renderer.stats().action, 'walk');
  assert.equal(bitmap0.closed, true);
  assert.equal(s.renderer.stats().pages.length, 1);
  assert.equal(bitmap1.closed, false);
});

test('不空白：页 B 未就绪时旧动作继续演；B 就绪后从第 0 帧切过去', async () => {
  const s = setup();
  s.renderer.play({ action: 'idle', at: 0 });
  const bitmap0 = s.loader.resolve('atlas-0.webp');
  await flush();
  s.clock.step(0);   // 首帧页就绪：在 t=0 激活，动画起点 = intent.at
  s.clock.step(210); // idle 第 5 帧（210*24/1000 = 5.04）
  assert.equal(s.renderer.stats().action, 'idle');
  assert.equal(s.renderer.stats().frameIndex, 5);

  const playAt = s.clock.now();
  s.renderer.play({ action: 'walk', at: playAt });
  assert.equal(s.loader.calls.includes('atlas-1.webp'), true, 'play 必须预取目标页');

  s.clock.step(42); // 252ms：idle 第 6 帧；此时 B 还没就绪
  let stats = s.renderer.stats();
  assert.equal(stats.action, 'idle', '页未就绪时不能切换动作');
  assert.equal(stats.frameIndex, 6, '旧动作必须继续走，不能停在 5');
  assert.equal(s.canvas.ctx.lastDraw().bitmap, bitmap0, '仍画 A 页，绝不能空白');

  const bitmap1 = s.loader.resolve('atlas-1.webp');
  await flush();
  s.clock.step(16); // 下一个 rAF 才切
  stats = s.renderer.stats();
  assert.equal(stats.action, 'walk');
  assert.equal(stats.frameIndex, 0, '延迟切换在就绪那一拍从第 0 帧开始');
  assert.equal(s.canvas.ctx.lastDraw().bitmap, bitmap1);
});

test('页加载失败：保留当前画面 + stats().lastError，不向宿主抛异常', async () => {
  const s = setup();
  s.renderer.play({ action: 'idle', at: 0 });
  const bitmap0 = s.loader.resolve('atlas-0.webp');
  await flush();
  s.clock.step(10);
  const before = s.renderer.stats();

  s.renderer.play({ action: 'walk', at: s.clock.now() });
  s.loader.reject('atlas-1.webp', new Error('network down'));
  await flush();

  const stats = s.renderer.stats();
  assert.match(stats.lastError, /network down|加载失败/);
  assert.equal(stats.action, 'idle');
  assert.equal(s.canvas.ctx.lastDraw().bitmap, bitmap0);
  assert.equal(stats.framesDrawn, before.framesDrawn, '失败不应触发重画或清空');

  s.clock.step(50);
  assert.equal(s.renderer.stats().action, 'idle', '旧动作还在继续');
});

// ── 幂等 play（宿主 10Hz 重推同一份 intent）───────────────────────────────
test('幂等 play：同 action + 同 at 连调 3 次不重启动画、不重复加载页', async () => {
  const s = setup();
  s.renderer.play({ action: 'idle', at: 0 });
  s.loader.resolve('atlas-0.webp');
  await flush();
  s.clock.step(0);
  s.clock.step(210); // idle 第 5 帧
  assert.equal(s.renderer.stats().frameIndex, 5);

  const callsBefore = s.loader.calls.length;
  const intent = { rev: 1, action: 'idle', intensity: 0.3, mood: 'ok', at: 0, durationMs: 0 };
  assert.equal(s.renderer.play(intent), true);
  assert.equal(s.renderer.play({ ...intent, rev: 2, mood: 'busy' }), true);
  assert.equal(s.renderer.play({ ...intent, rev: 3, intensity: 1 }), true);

  s.clock.step(42); // t=252 → 第 6 帧；若被重启会回到 0
  assert.equal(s.renderer.stats().frameIndex, 6);
  assert.equal(s.renderer.stats().action, 'idle');
  assert.equal(s.loader.calls.length, callsBefore, '幂等调用不能重新预取页');
  assert.equal(s.loader.calls.filter((url) => url === 'atlas-0.webp').length, 1);
});

test('重启动画：同 action + 更晚的 at 更新起点，帧号回到 0', async () => {
  const s = setup();
  s.renderer.play({ action: 'idle', at: 0 });
  s.loader.resolve('atlas-0.webp');
  await flush();
  s.clock.step(0);
  s.clock.step(210);
  assert.equal(s.renderer.stats().frameIndex, 5);

  const restartAt = s.clock.now(); // 210：更晚的 at → 用户又点了一次
  s.renderer.play({ action: 'idle', at: restartAt });
  s.clock.step(0); // 页已就绪：下一个 rAF 画第 0 帧
  assert.equal(s.renderer.stats().frameIndex, 0);

  s.clock.step(42);
  assert.equal(s.renderer.stats().frameIndex, 1, '重启后按新 at 前进');
});

test('不同 action：先预取目标页，页就绪前不切换', async () => {
  const s = setup();
  s.renderer.play({ action: 'idle', at: 0 });
  const bitmap0 = s.loader.resolve('atlas-0.webp');
  await flush();
  s.clock.step(0);
  s.clock.step(100);
  const playsBefore = s.loader.calls.length;

  s.renderer.play({ action: 'walk', at: s.clock.now() });
  assert.equal(s.loader.calls.length, playsBefore + 1, 'play 必须发起目标页加载');
  assert.equal(s.renderer.stats().action, 'idle', '页未就绪时仍是旧动作');
  assert.equal(s.canvas.ctx.lastDraw().bitmap, bitmap0);

  const bitmap1 = s.loader.resolve('atlas-1.webp');
  await flush();
  s.clock.step(16);
  assert.equal(s.renderer.stats().action, 'walk');
  assert.equal(s.canvas.ctx.lastDraw().bitmap, bitmap1);
});

test('幂等 play：延迟切页激活后，宿主继续用原 at 推送不会重启动画', async () => {
  const s = setup();
  s.renderer.play({ action: 'idle', at: 0 });
  s.loader.resolve('atlas-0.webp');
  await flush();
  s.clock.step(0);

  const switchAt = s.clock.now(); // 0
  s.renderer.play({ action: 'walk', at: switchAt });
  s.clock.step(210); // idle 继续演到第 5 帧；walk 页仍未就绪
  assert.equal(s.loader.calls.includes('atlas-1.webp'), true);

  const bitmap1 = s.loader.resolve('atlas-1.webp');
  await flush();
  s.clock.step(16); // 延迟激活：动画起点对齐到这一拍
  assert.equal(s.renderer.stats().action, 'walk');
  assert.equal(s.renderer.stats().frameIndex, 0);

  const callsBefore = s.loader.calls.length;
  s.clock.step(42); // walk 第 1 帧
  assert.equal(s.renderer.stats().frameIndex, 1);

  // 宿主 10Hz 重推同一份 intent：at 仍是切换时的 0，不能把 startAt 重置回去。
  assert.equal(s.renderer.play({ rev: 8, action: 'walk', at: switchAt, mood: 'ok' }), true);
  assert.equal(s.renderer.play({ rev: 9, action: 'walk', at: switchAt, mood: 'busy' }), true);
  s.clock.step(42); // 继续前进到第 2 帧
  assert.equal(s.renderer.stats().frameIndex, 2);
  assert.equal(s.renderer.stats().action, 'walk');
  assert.equal(s.loader.calls.length, callsBefore, '幂等推送不能重新加载页');
  assert.equal(bitmap1.closed, false);
});

// ── 循环 / 可见性 ─────────────────────────────────────────────────────────
test('loop:false：末帧只触发一次 onEnded，之后停 rAF 保持静态帧', async () => {
  const s = setup();
  const ended = [];
  s.renderer.play({ action: 'once', at: 0 }, (event) => ended.push(event));
  s.loader.resolve('atlas-0.webp');
  await flush();

  s.clock.step(0);
  assert.equal(s.renderer.stats().frameIndex, 0);
  assert.equal(s.clock.pending(), 1, '未到末帧时应该继续调度');

  s.clock.step(100); // 100*24/1000 = 2.4 → 末帧 2
  assert.equal(s.renderer.stats().frameIndex, 2);
  assert.equal(ended.length, 1);
  assert.equal(s.clock.pending(), 0, '末帧后必须停 rAF');

  const drawn = s.renderer.stats().framesDrawn;
  s.clock.step(1000);
  assert.equal(s.renderer.stats().framesDrawn, drawn, '静态帧不再重画');
  assert.equal(ended.length, 1, 'onEnded 只能发一次');
});

test('visibility：hidden 停 rAF，恢复时按 now 续上（不从头播）', async () => {
  const s = setup();
  s.renderer.play({ action: 'idle', at: 0 });
  s.loader.resolve('atlas-0.webp');
  await flush();
  s.clock.step(0);
  assert.equal(s.renderer.stats().frameIndex, 0);
  assert.equal(s.clock.pending(), 1);

  s.doc.visibilityState = 'hidden';
  s.doc.emit('visibilitychange');
  assert.equal(s.clock.pending(), 0, 'hidden 时必须停 rAF');

  s.clock.step(1000); // 时间照走，没有回调
  s.doc.visibilityState = 'visible';
  s.doc.emit('visibilitychange');
  assert.equal(s.clock.pending(), 1, '恢复时重新调度');

  s.clock.step(0); // 当前 at=1000ms → idle 第 24 帧，不是第 0 帧
  assert.equal(s.renderer.stats().frameIndex, 24);
  assert.equal(s.renderer.stats().action, 'idle');
});

// ── 输入 / 命中 ───────────────────────────────────────────────────────────
test('输入：click / drag / dragend / contextmenu，且长按与右键不误判', async () => {
  const s = setup();
  s.renderer.play({ action: 'idle', at: 0 });
  s.loader.resolve('atlas-0.webp');
  await flush();
  s.clock.step(0);
  const canvas = s.canvas;

  // 点击：位移 2.2px、100ms
  canvas.fire('pointerdown', { button: 0, pointerId: 1, clientX: 100, clientY: 100, isPrimary: true });
  s.clock.step(100);
  canvas.fire('pointerup', { pointerId: 1, clientX: 102, clientY: 101 });
  assert.deepEqual({ ...s.inputs.at(-1) }, { type: 'click', x: 102, y: 101 });

  // 拖拽：第一次越过 8px 时给出完整位移，之后给增量
  canvas.fire('pointerdown', { button: 0, pointerId: 2, clientX: 100, clientY: 100 });
  canvas.fire('pointermove', { pointerId: 2, clientX: 120, clientY: 100 });
  canvas.fire('pointermove', { pointerId: 2, clientX: 125, clientY: 100 });
  canvas.fire('pointerup', { pointerId: 2, clientX: 125, clientY: 100 });
  const drags = s.inputs.filter((event) => event.type === 'drag');
  assert.deepEqual(drags.map((event) => [event.dx, event.dy]), [[20, 0], [5, 0]]);
  assert.equal(s.inputs.at(-1).type, 'dragend');

  // 长按不算点击
  const beforeSlow = s.inputs.length;
  canvas.fire('pointerdown', { button: 0, pointerId: 3, clientX: 200, clientY: 200 });
  s.clock.step(1000);
  canvas.fire('pointerup', { pointerId: 3, clientX: 200, clientY: 200 });
  assert.equal(s.inputs.length, beforeSlow, '>900ms 不算 click');

  // 右键：pointerdown 忽略；只有命中猪身的 contextmenu 才上报并 preventDefault。
  // 2026-12-05 对齐 P4 真实右键行为：canvas 包围盒的透明边不吞宿主菜单。
  canvas.fire('pointerdown', { button: 2, pointerId: 4, clientX: 10, clientY: 10 });
  assert.equal(s.inputs.length, beforeSlow, '右键 pointerdown 不产生事件');
  const missEvent = {
    clientX: 50,
    clientY: 60,
    preventDefault() { this.prevented = (this.prevented || 0) + 1; },
  };
  const beforeMiss = s.inputs.length;
  canvas.fire('contextmenu', missEvent);
  assert.equal(missEvent.prevented, undefined, '未命中不吞宿主右键');
  assert.equal(s.inputs.length, beforeMiss, '未命中不上报 contextmenu');
  const contextEvent = {
    clientX: 5,
    clientY: 5,
    preventDefault() { this.prevented = (this.prevented || 0) + 1; },
  };
  canvas.fire('contextmenu', contextEvent);
  assert.equal(contextEvent.prevented, 1);
  assert.deepEqual({ ...s.inputs.at(-1) }, { type: 'contextmenu', x: 5, y: 5 });

  // 命中：canvas 10×10，当前帧矩形就是本地 0..10
  assert.equal(s.renderer.hitTest(5, 5), true);
  assert.equal(s.renderer.hitTest(11, 5), false);
  assert.equal(s.renderer.hitTest(-1, 5), false);
});

test('destroy：取消 rAF、close 所有位图、移除 canvas，且可重复调用', async () => {
  const s = setup();
  s.renderer.play({ action: 'idle', at: 0 });
  const bitmap0 = s.loader.resolve('atlas-0.webp');
  await flush();
  s.clock.step(0);
  assert.equal(s.container.children.length, 1);
  assert.equal(s.clock.pending(), 1);

  s.renderer.destroy();
  assert.equal(bitmap0.closed, true);
  assert.equal(s.clock.pending(), 0);
  assert.equal(s.container.children.length, 0);
  assert.equal(s.renderer.stats().pages.length, 0);

  s.doc.emit('visibilitychange');
  assert.equal(s.clock.pending(), 0, 'destroy 后监听已移除');

  assert.doesNotThrow(() => s.renderer.destroy());
});

test('setPose：归一化 x/y、scale、flip 只改 transform（公式 px=x*vw-anchorX*scale）', () => {
  const s = setup();
  // 小 atlas：anchor [0,0]，所以 anchorLocal 也是 (0,0)。
  s.renderer.setPose({ x: 0.5, y: 0.85, scale: 2, flip: -1 });
  assert.equal(s.canvas.style.transformOrigin, '0px 0px');
  assert.equal(s.canvas.style.transform, 'translate(400px,510px) scale(-2,2)');

  s.renderer.setPose({ x: 2, y: -1, scale: 1, flip: true });
  assert.equal(s.canvas.style.transform, 'translate(800px,0px) scale(-1,1)', 'x/y 夹到 0..1，flip=true 等价 -1');
});

test('setPose transitionMs：走位时打开 transform 过渡；普通 setPose 立即清掉（拖拽/抛出不拖慢）', () => {
  const s = setup();
  s.renderer.setPose({ x: 0.5, y: 0.85 }, { transitionMs: 100 });
  assert.equal(s.canvas.style.transition, 'transform 100ms linear');
  assert.equal(s.canvas.style.transform, 'translate(400px,510px) scale(1,1)');

  s.renderer.setPose({ x: 0.6, y: 0.8 });
  assert.equal(s.canvas.style.transition, '', '普通 setPose 必须清空过渡');
  assert.equal(s.canvas.style.transform, 'translate(480px,480px) scale(1,1)', '清除过渡与写新位置同一拍完成');

  s.renderer.setPose({ x: 0.7 }, { transitionMs: 9999 });
  assert.equal(s.canvas.style.transition, 'transform 300ms linear', '上限 300ms，防一次过渡拖住拖拽');
  s.renderer.setPose({ x: 0.7 }, { transitionMs: -20 });
  assert.equal(s.canvas.style.transition, '', '负值/非法值按 0');
});

test('DPR / 包围盒：canvas buffer 按 devicePixelRatio=2 放大，CSS 尺寸用逻辑像素', async () => {
  const s = setup();
  // 小 atlas 的并集包围盒是 10×10（off=0，rect=10×10）
  assert.equal(s.canvas.width, 20);
  assert.equal(s.canvas.height, 20);
  assert.equal(s.canvas.style.width, '10px');
  assert.equal(s.canvas.style.height, '10px');
  assert.deepEqual(s.canvas.ctx.transform, [2, 0, 0, 2, 0, 0]);
  assert.equal(s.canvas.ctx.imageSmoothingEnabled, true);
});

// ── R4.1：叠加层 / 播放速率 ──────────────────────────────────────────────
test('R4.1 setOverlay：每帧先画底帧再按数组顺序画叠加层；alpha 缺省 1，非法元素跳过', async () => {
  const s = setup();
  s.renderer.play({ action: 'idle', at: 0 });
  const bitmap0 = s.loader.resolve('atlas-0.webp');
  await flush();
  s.clock.step(0);
  const pagesBefore = s.renderer.stats().pages.length;
  const overlayA = { name: 'food-a' };
  const overlayB = { name: 'food-b' };

  s.renderer.setOverlay([
    { image: overlayA, x: 1, y: 2, w: 20, h: 10 },
    { image: null, x: 0, y: 0, w: 10, h: 10 },
    { image: overlayB, x: Number.NaN, y: 0, w: 10, h: 10 },
    { image: overlayB, x: 0, y: 0, w: 0, h: 10 },
    { image: overlayB, x: 3, y: 4, w: 6, h: 6, alpha: 0.5 },
  ]);
  assert.equal(s.renderer.stats().overlayCount, 2, '非法元素必须跳过');
  assert.equal(s.renderer.stats().pages.length, pagesBefore, '叠加层不占页缓存');
  assert.equal(s.canvas.width, 20, '叠加层不改变 canvas buffer');
  assert.equal(s.canvas.style.width, '10px', '叠加层不改变 canvas 尺寸');

  s.clock.step(16);   // idle 第 0 帧
  const draws = s.canvas.ctx.ops.filter((op) => op.op === 'drawImage');
  const tail = draws.slice(-3);
  assert.equal(tail.length, 3, '底帧 + 两张叠加');
  assert.equal(tail[0].bitmap, bitmap0, '先画底帧');
  assert.equal(tail[1].bitmap, overlayA, '再画第一张叠加（数组顺序）');
  assert.equal(tail[1].alpha, 1, 'alpha 缺省 1');
  assert.deepEqual(
    [tail[1].sx, tail[1].sy, tail[1].sw, tail[1].sh],
    [1, 2, 20, 10],
    '叠加层用源逻辑坐标/尺寸（5 参数 drawImage）',
  );
  assert.equal(tail[2].bitmap, overlayB, '再画第二张叠加');
  assert.equal(tail[2].alpha, 0.5, 'alpha 显式生效');
  assert.equal(s.canvas.ctx.globalAlpha, 1, '画完必须复位 globalAlpha');

  // 叠加层不参与命中测试：命中仍按底帧矩形算，bound 不变。
  assert.equal(s.renderer.stats().bounds.w, 10);
  assert.equal(s.renderer.hitTest(5, 5), true);
  assert.equal(s.renderer.hitTest(15, 5), false);

  // 动画每帧都重画叠加层（不是只在 setOverlay 那一拍画一次）。
  const overlayADraws = () => s.canvas.ctx.ops.filter((op) => op.op === 'drawImage' && op.bitmap === overlayA).length;
  const before = overlayADraws();
  s.clock.step(42);   // idle 第 1 帧
  assert.equal(overlayADraws(), before + 1, '每帧都要画叠加层');
});

test('R4.1 setOverlay：overlayCount 正确；空数组清空后底帧重画且不再画叠加', async () => {
  const s = setup();
  s.renderer.play({ action: 'idle', at: 0 });
  s.loader.resolve('atlas-0.webp');
  await flush();
  s.clock.step(0);

  const overlayA = { name: 'food-a' };
  const overlayB = { name: 'food-b' };
  s.renderer.setOverlay([
    { image: overlayA, x: 0, y: 0, w: 5, h: 5 },
    { image: overlayB, x: 0, y: 0, w: 5, h: 5 },
  ]);
  assert.equal(s.renderer.stats().overlayCount, 2);

  s.clock.step(16);
  const countA = () => s.canvas.ctx.ops.filter((op) => op.op === 'drawImage' && op.bitmap === overlayA).length;
  const countBase = () => s.canvas.ctx.ops.filter((op) => op.op === 'drawImage' && op.dx !== undefined).length;
  assert.equal(countA(), 1);

  s.renderer.setOverlay([]);
  assert.equal(s.renderer.stats().overlayCount, 0, '空数组必须清空');
  const baseBefore = countBase();
  s.clock.step(16);
  assert.equal(countA(), 1, '清空后不再画叠加层');
  assert.equal(countBase(), baseBefore + 1, '清空那一拍要重画底帧，把旧叠加擦掉');
});

test('R4.1 setOverlay layer：under 画在底帧之前（被宠物遮挡），over 画在底帧之后', async () => {
  const s = setup();
  s.renderer.play({ action: 'idle', at: 0 });
  const bitmap0 = s.loader.resolve('atlas-0.webp');
  await flush();
  s.clock.step(0);
  const underImg = { name: 'food-under' };
  const overImg = { name: 'zzz-over' };
  // 数组顺序故意把 over 放前面：绘制顺序只由 layer 决定，同层才按数组顺序。
  s.renderer.setOverlay([
    { image: overImg, x: 0, y: 0, w: 5, h: 5 },
    { image: underImg, x: 1, y: 2, w: 20, h: 10, layer: 'under' },
  ]);
  assert.equal(s.renderer.stats().overlayCount, 2);
  s.clock.step(16);
  const tail = s.canvas.ctx.ops.filter((op) => op.op === 'drawImage').slice(-3);
  assert.deepEqual(
    tail.map((op) => op.bitmap),
    [underImg, bitmap0, overImg],
    '顺序必须是 under 叠加 → 底帧 → over 叠加',
  );
  assert.equal(s.canvas.ctx.globalAlpha, 1, '画完必须复位 globalAlpha');
  s.renderer.destroy();
});

test('R4.1 play rate：帧号 = elapsed * rate；默认 1；夹 0.1..4', async () => {
  async function frameAtWith(rateArg, elapsedMs, intentExtra) {
    const s = setup();
    const intent = { action: 'idle', at: 0, ...(intentExtra || {}) };
    if (rateArg === undefined) s.renderer.play(intent);
    else s.renderer.play(intent, null, rateArg);
    s.loader.resolve('atlas-0.webp');
    await flush();
    s.clock.step(0);
    s.clock.step(elapsedMs);
    const index = s.renderer.stats().frameIndex;
    s.renderer.destroy();
    return index;
  }

  assert.equal(await frameAtWith(2, 210), 10, '210ms * 2 = 420ms → 第 10 帧');
  assert.equal(await frameAtWith(undefined, 210), 5, '默认 rate=1 → 第 5 帧');
  assert.equal(await frameAtWith(0.01, 1000), 2, '低于 0.1 夹到 0.1 → 100ms → 第 2 帧');
  assert.equal(await frameAtWith(99, 1000), 36, '高于 4 夹到 4 → 96 帧 % 60 = 36');

  // 兼容写法：play(intent, rate)（第二参是数字时当 rate，而不是回调）。
  const s2 = setup();
  s2.renderer.play({ action: 'idle', at: 0 }, 2);
  s2.loader.resolve('atlas-0.webp');
  await flush();
  s2.clock.step(0);
  s2.clock.step(210);
  assert.equal(s2.renderer.stats().frameIndex, 10, 'play(intent, 2) 也按 rate=2');
  s2.renderer.destroy();

  // 兼容写法：intent.rate。
  assert.equal(await frameAtWith(undefined, 210, { rate: 2 }), 10, 'intent.rate 同样生效');
});

test('R4.1 destroy：清空叠加层（overlayCount=0）', () => {
  const s = setup();
  s.renderer.setOverlay([{ image: {}, x: 0, y: 0, w: 1, h: 1 }]);
  assert.equal(s.renderer.stats().overlayCount, 1);
  s.renderer.destroy();
  assert.equal(s.renderer.stats().overlayCount, 0);
  assert.doesNotThrow(() => s.renderer.setOverlay([{ image: {}, x: 0, y: 0, w: 1, h: 1 }]));
  assert.equal(s.renderer.stats().overlayCount, 0, 'destroy 后 setOverlay 是空操作');
});

// ── R4.3：降级链 Canvas2D → 静态帧 ──────────────────────────────────────
test('R4.3 auto：2D 上下文不可用 → static（degradedReason=no-2d），一次 rAF 都不排', async () => {
  const s = setup({ mode: 'auto', context2d: false });
  const stats = s.renderer.stats();

  assert.equal(stats.mode, 'static');
  assert.equal(stats.degraded, true);
  assert.equal(stats.degradedReason, 'no-2d');
  assert.equal(stats.capabilities.canvas2d, false, '2D 不可用必须如实上报');
  assert.equal(typeof stats.capabilities.webgl, 'boolean');

  // mount 已按契约兜底 idle 第 0 帧；无 2D 时像素落不了屏，但帧号/几何必须立即可用。
  assert.equal(stats.action, 'idle');
  assert.equal(stats.frameIndex, 0);
  assert.ok(stats.framesDrawn >= 1, '静态降级也必须锁定并呈现一帧');
  assert.equal(s.clock.rafCalls, 0, 'static 下 mount 不得调用 rAF');
  assert.deepEqual(s.loader.calls, [], '无 2D 时不加载注定画不出来的页位图');

  // play 也只定一帧：不随时间推进、不排 rAF。
  s.renderer.play({ action: 'walk', at: 0 });
  await flush();
  assert.equal(s.renderer.stats().action, 'walk');
  assert.equal(s.renderer.stats().frameIndex, 0);
  s.clock.step(500);
  assert.equal(s.clock.rafCalls, 0, 'play 后仍不得调用 rAF');
  assert.equal(s.renderer.stats().frameIndex, 0, '静态档不推进帧号');
  const drawn = s.renderer.stats().framesDrawn;

  // 页面可见性切换在 static 下直接跳过（没有循环可停/可恢复）。
  s.doc.visibilityState = 'hidden';
  s.doc.emit('visibilitychange');
  s.doc.visibilityState = 'visible';
  s.doc.emit('visibilitychange');
  assert.equal(s.clock.rafCalls, 0);
  assert.equal(s.renderer.stats().framesDrawn, drawn);

  // 几何能力仍保留：bounds / setPose / hitTest 不依赖 2D 上下文。
  assert.equal(s.renderer.bounds().w, 10);
  assert.equal(s.renderer.hitTest(5, 5), true);
  assert.equal(s.renderer.hitTest(11, 5), false);
  s.renderer.setPose({ x: 0.5, y: 0.5, flip: true });
  assert.equal(s.canvas.style.transform, 'translate(400px,300px) scale(-1,1)');

  s.renderer.destroy();
  assert.equal(s.container.children.length, 0);
});

test('R4.3 auto：getContext(2d) 抛错也降级 static，不把异常抛给挂载层', () => {
  const s = setup({ mode: 'auto', throw2d: true });
  const stats = s.renderer.stats();
  assert.equal(stats.mode, 'static');
  assert.equal(stats.degraded, true);
  assert.equal(stats.degradedReason, 'no-2d');
  assert.equal(stats.capabilities.canvas2d, false);
  assert.equal(s.clock.rafCalls, 0);
  s.renderer.destroy();
});

test('R4.3 mode=static：2D 可用也只画一帧、不排 rAF；setPose/hitTest 保留', async () => {
  const s = setup({ mode: 'static' });
  let stats = s.renderer.stats();
  assert.equal(stats.mode, 'static');
  assert.equal(stats.degraded, true);
  assert.equal(stats.degradedReason, null, '不是「缺 2D」被迫降级：强制静态档');
  assert.equal(stats.capabilities.canvas2d, true);

  // mount 没 intent：只在 idle 页就绪后画 idle 第 0 帧。
  assert.deepEqual(s.loader.calls, ['atlas-0.webp'], 'static 也应预取 idle 页');
  assert.equal(s.renderer.stats().framesDrawn, 0, '页未就绪前不画');
  const idleBitmap = s.loader.resolve('atlas-0.webp');
  await flush();
  stats = s.renderer.stats();
  assert.equal(stats.action, 'idle');
  assert.equal(stats.frameIndex, 0);
  assert.equal(stats.framesDrawn, 1, 'mount 只画一帧');
  assert.equal(s.canvas.ctx.lastDraw().bitmap, idleBitmap);
  assert.equal(s.clock.rafCalls, 0, 'static 下 mount 不得调用 rAF');

  s.clock.step(1000);
  assert.equal(s.renderer.stats().framesDrawn, 1, '不排 rAF：时钟走也不重画');
  assert.equal(s.renderer.stats().frameIndex, 0, '静态帧不推进帧号');

  // 换动作：等目标页就绪后只画这一帧，仍然没有 rAF。
  s.renderer.play({ action: 'walk', at: s.clock.now() });
  assert.equal(s.renderer.stats().action, 'idle', '页未就绪时保留当前静态帧');
  assert.equal(s.clock.rafCalls, 0);
  const walkBitmap = s.loader.resolve('atlas-1.webp');
  await flush();
  stats = s.renderer.stats();
  assert.equal(stats.action, 'walk');
  assert.equal(stats.frameIndex, 0);
  assert.equal(stats.framesDrawn, 2, '每个 intent 只呈现一帧（mount 的 idle + 这次 walk）');
  assert.equal(s.canvas.ctx.lastDraw().bitmap, walkBitmap);
  assert.equal(s.clock.rafCalls, 0, 'play 也不得调用 rAF');

  s.clock.step(2000);
  assert.equal(s.renderer.stats().framesDrawn, 2, '静态档不会自己往前走');
  assert.equal(s.renderer.stats().frameIndex, 0);

  // 可见性切换不能把循环叫回来。
  s.doc.visibilityState = 'hidden';
  s.doc.emit('visibilitychange');
  s.doc.visibilityState = 'visible';
  s.doc.emit('visibilitychange');
  assert.equal(s.clock.rafCalls, 0);
  assert.equal(s.renderer.stats().framesDrawn, 2);

  // hitTest 基于图集几何（当前帧 10×10）。
  assert.equal(s.renderer.hitTest(5, 5), true);
  assert.equal(s.renderer.hitTest(11, 5), false);

  s.renderer.destroy();
  assert.equal(idleBitmap.closed, true, 'destroy 照常回收位图');
  assert.equal(walkBitmap.closed, true);
  assert.equal(s.container.children.length, 0);
});

test('R4.3 mode=canvas：显式 Canvas2D 档与既有行为一致（仍排 rAF）', async () => {
  const s = setup({ mode: 'canvas' });
  const stats = s.renderer.stats();
  assert.equal(stats.mode, 'canvas');
  assert.equal(stats.degraded, false);
  assert.equal(stats.degradedReason, null);
  assert.equal(stats.capabilities.canvas2d, true);
  assert.equal(typeof stats.capabilities.webgl, 'boolean');

  s.renderer.play({ action: 'idle', at: 0 });
  s.loader.resolve('atlas-0.webp');
  await flush();
  s.clock.step(0);
  assert.equal(s.renderer.stats().frameIndex, 0);
  assert.ok(s.clock.rafCalls >= 1, 'canvas 档必须继续用 rAF 播放');
  s.clock.step(210);
  assert.equal(s.renderer.stats().frameIndex, 5, 'canvas 档照常推进帧号');
  s.renderer.destroy();
});

test('R4.3 mode=canvas：2D 不可用仍是配置错误（不静默降级）', () => {
  assert.throws(
    () => setup({ mode: 'canvas', context2d: false }),
    /canvas 2d context 不可用/,
  );
});

test('R4.3 capabilities：webgl 只用临时 canvas 探测，主 canvas 只拿 2d', () => {
  const s = setup({ webgl: true });
  const stats = s.renderer.stats();
  assert.equal(stats.capabilities.webgl, true);
  assert.equal(stats.capabilities.canvas2d, true);
  assert.deepEqual(s.canvas.contexts, ['2d'], '主渲染 canvas 不得被要 webgl 上下文');
  s.renderer.destroy();

  const noGl = setup({ webgl: false });
  assert.equal(noGl.renderer.stats().capabilities.webgl, false);
  noGl.renderer.destroy();
});

// ── R4.4b：空闲不重绘 ─────────────────────────────────────────────────────
test('R4.4b 24fps 在 60Hz rAF 下跑 1000ms：约画 24 次、跳 36 次', async () => {
  const s = setup();
  s.renderer.play({ action: 'idle', at: 0 });
  s.loader.resolve('atlas-0.webp');
  await flush();
  s.clock.step(0);   // 首帧

  for (let i = 0; i < 60; i += 1) s.clock.step(1000 / 60);

  const stats = s.renderer.stats();
  assert.ok(
    Math.abs(stats.framesDrawn - 24) <= 3,
    '1000ms 24fps 应约 24 次真实绘制，实际 ' + stats.framesDrawn,
  );
  assert.ok(
    Math.abs(stats.skippedDraws - 36) <= 3,
    '其余拍应跳过（约 36），实际 ' + stats.skippedDraws,
  );
  assert.equal(
    stats.framesDrawn + stats.skippedDraws,
    61,
    '每个 rAF 拍要么真画一次、要么记一次跳过（1 首帧 + 60 拍）',
  );
});

test('R4.4b setPose 变化补画一次、同值不补；setOverlay 变化补画一次', async () => {
  const s = setup();
  s.renderer.play({ action: 'idle', at: 0 });
  s.loader.resolve('atlas-0.webp');
  await flush();
  s.clock.step(0);
  let stats = s.renderer.stats();
  const drawn0 = stats.framesDrawn;

  // 时间不变 → 帧号不变，只有 pose 变化这一个触发条件。
  s.renderer.setPose({ x: 0.2, y: 0.4 });
  s.clock.step(0);
  stats = s.renderer.stats();
  assert.equal(stats.framesDrawn, drawn0 + 1, 'pose 变化必须补画一次');
  const drawn1 = stats.framesDrawn;

  // 挂载层 10Hz 快照会反复推同一个 pose：值没变不能触发重绘。
  s.renderer.setPose({ x: 0.2, y: 0.4 });
  s.clock.step(0);
  stats = s.renderer.stats();
  assert.equal(stats.framesDrawn, drawn1, 'pose 同值不得重画');
  const skipped1 = stats.skippedDraws;

  s.renderer.setOverlay([{ image: { width: 2, height: 2 }, x: 1, y: 1, w: 2, h: 2 }]);
  s.clock.step(0);
  stats = s.renderer.stats();
  assert.equal(stats.framesDrawn, drawn1 + 1, '叠加层变化必须补画一次');
  assert.equal(stats.skippedDraws, skipped1, '真实绘制那一拍不记跳过');
});

test('R4.4b 无变化时连续 step：不重画，只累计 skippedDraws', async () => {
  const s = setup();
  s.renderer.play({ action: 'idle', at: 0 });
  s.loader.resolve('atlas-0.webp');
  await flush();
  s.clock.step(0);

  const before = s.renderer.stats();
  for (let i = 0; i < 10; i += 1) s.clock.step(1); // 10ms 内帧号不变
  const stats = s.renderer.stats();
  assert.equal(stats.framesDrawn, before.framesDrawn, '帧号/pose/叠加/尺寸都没变，不能重画');
  assert.equal(stats.skippedDraws, before.skippedDraws + 10, '每拍都要记一次跳过');
});

test('R4.4b static 仍只画一帧：时钟推进不重画、skippedDraws 恒 0', async () => {
  const s = setup({ mode: 'static' });
  s.loader.resolve('atlas-0.webp');
  await flush();
  assert.equal(s.renderer.stats().framesDrawn, 1, 'mount 只呈现一帧');

  for (let i = 0; i < 30; i += 1) s.clock.step(16);
  const stats = s.renderer.stats();
  assert.equal(stats.framesDrawn, 1, 'static 不随时间推进重画');
  assert.equal(stats.skippedDraws, 0, 'static 不排 rAF，没有「跳过」可记');
  assert.equal(s.clock.rafCalls, 0, 'static 一次 rAF 都不排');
});
