/**
 * W3b · 客户端挂载接线的测试（无真实浏览器）
 *
 * 两部分：
 *   1) 纯函数：vm 直接加载 86-runtime-mount.js（不提供 DOM/React），验证
 *      offset / playKey / URL / 轮询间隔；加载成功本身也证明顶层不碰 DOM。
 *   2) 行为：最小 React/DOM 桩 + 假渲染器，只验证「轮询快照 → play/setPose」的门控，
 *      不验证 Canvas 绘制；真实浏览器渲染仍由真机验收。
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

test('片段：不 import/export，顶层不依赖 DOM/React，并暴露纯函数与 RuntimeMount', () => {
  assert.equal(typeof M, 'object');
  assert.equal(M.version, 'w3b-1');
  for (const name of ['clockOffset', 'playKey', 'atlasUrl', 'imageUrl', 'interval']) {
    assert.equal(typeof M[name], 'function', name + ' 应是函数');
  }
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

// ── 行为测试：最小 React/DOM 桩 + 假渲染器 ────────────────────────────────
// 只验证「每份 enabled 快照 → setPose；只有 playKey 变 → play」的计数。
// 不实现 Canvas/Shadow DOM 的真实语义，真实渲染由真机验收。

function makeElement(tag) {
  return {
    tag, style: {}, attrs: {}, children: [], textContent: '', id: '',
    setAttribute(name, value) { this.attrs[name] = value; },
    appendChild(child) { this.children.push(child); child.parentNode = this; },
    removeChild(child) {
      const index = this.children.indexOf(child);
      if (index >= 0) this.children.splice(index, 1);
      child.parentNode = null;
    },
    get firstChild() { return this.children[0] || null; },
  };
}

function makeMountHarness() {
  let now = 1000;
  let nextTimerId = 1;
  const timers = new Map();
  const plays = [];
  const poses = [];
  let snapshot = { ok: true, enabled: false, reason: 'disabled' };
  const atlas = { version: 1, pages: [], actions: {} };

  const head = makeElement('head');
  const shadow = {
    children: [],
    appendChild(child) { this.children.push(child); },
    querySelector(selector) {
      const attr = selector.slice(1, -1);
      return this.children.find((child) => child.attrs[attr] !== undefined) || null;
    },
  };
  const root = {
    shadowRoot: null,
    attachShadow(options) { this.mode = options.mode; this.shadowRoot = shadow; return shadow; },
  };
  const document = {
    head,
    documentElement: makeElement('html'),
    hidden: false,
    visibilityState: 'visible',
    createElement: makeElement,
    getElementById(id) { return head.children.find((child) => child.id === id) || null; },
    addEventListener() {}, removeEventListener() {},
  };
  const renderer = {
    mount() {},
    play(intent) { plays.push(intent); },
    setPose(pose) { poses.push(pose); },
    destroy() {},
  };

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
  };
  sandbox.globalThis = sandbox;
  sandbox.SPG_RUNTIME = { createRenderer() { return renderer; } };
  sandbox.fetch = (url) => {
    if (url.endsWith('/atlas.json')) {
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(atlas) });
    }
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(snapshot) });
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
    setSnapshot(next) { snapshot = next; },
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
    pose: { x: 0.5, y: 1, scale: 1, flip: 1 },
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
