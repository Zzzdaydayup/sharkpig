/**
 * 第二生活手账（AwayPanel）的源码守卫、纯辅助函数与假快照渲染测试。
 *
 * 覆盖三块：
 *  1) 源码守卫：87-away.js / 31-away-css.js 存在、只走 /life/*、无禁用文案/入口、
 *     没有 ETA、没有自建请求、CSS 以 PANEL_CSS += 追加且类名统一 sl-。
 *  2) 纯辅助函数：normalizeAway / 篮子 / 场景选择 / 故事投影 / 相册 / 地图 / 物件架 /
 *     voice 计划 / 图片 URL 与照片滤镜，全部挂在 globalThis.SPG_AWAY 上，vm 直接跑。
 *  3) 假快照渲染：用极小的 hooks 渲染器真跑 AwayPanel，点击「放门口 / 拿回来 / 拆开看看 /
 *     摆出来 / 翻开相册 / 切页签 / 合上明信片」，断言请求 path+body、可见文案、
 *     无图回退、出错保留旧状态，以及渲染出的每个 class 都在 CSS 里。
 *
 * 这里不启动浏览器、不碰 lib/client.js；真实构建与截图由 Lead 负责。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const PART_DIR = new URL('../../lib/client/parts/', import.meta.url);
const readPart = (name) => readFileSync(new URL(name, PART_DIR), 'utf8');

const SRC_87 = readPart('87-away.js');
const SRC_31 = readPart('31-away-css.js');
const SRC_30 = readPart('30-css.js');
const API_BASE = '/sharkpig-games';

// 禁用文案 / 入口：源码、样式注释、界面文案、属性文案都不应出现。
// ETA 用 /eta/i 单独守（见 assertClean / 源码守卫），避免大小写绕过。
const BANNED = [
  '出发', '目的地', '选城', '选目的地', '排路线', '路线', '行囊',
  '失败', '倒计时', '归期', '领取', '属性', '点数',
  '100城', '100/100', '100 / 100', '进度',
  '奖励', '等级', '签到', '排行', '每日任务', '剩余',
];

// ───────────────────────── 假 React（hooks + 函数组件 + 事件） ─────────────────────────

function createFakeReact() {
  const Fragment = Symbol('Fragment');
  const instances = new Map();
  let rendering = null;

  function createElement(type, props, ...children) {
    const next = Object.assign({}, props || {});
    if (children.length === 1) next.children = children[0];
    else if (children.length > 1) next.children = children;
    return { __el: true, type, props: next };
  }

  function getInstance(path, type) {
    let inst = instances.get(path);
    if (!inst || inst.type !== type) {
      if (inst && Array.isArray(inst.hooks)) {
        for (const slot of inst.hooks) {
          if (slot && typeof slot.cleanup === 'function') {
            try { slot.cleanup(); } catch { /* ignore */ }
          }
        }
      }
      inst = { type, hooks: [] };
      instances.set(path, inst);
    }
    return inst;
  }

  function useState(init) {
    const cur = rendering;
    const index = cur.index++;
    let slot = cur.inst.hooks[index];
    if (!slot) {
      slot = { value: typeof init === 'function' ? init() : init, set: null };
      slot.set = (updater) => {
        const next = typeof updater === 'function' ? updater(slot.value) : updater;
        if (!Object.is(next, slot.value)) slot.value = next;
      };
      cur.inst.hooks[index] = slot;
    }
    return [slot.value, slot.set];
  }

  function useRef(init) {
    const cur = rendering;
    const index = cur.index++;
    if (!cur.inst.hooks[index]) cur.inst.hooks[index] = { current: init };
    return cur.inst.hooks[index];
  }

  function useEffect(fn, deps) {
    const cur = rendering;
    const index = cur.index++;
    const prev = cur.inst.hooks[index];
    const changed = !prev || !deps || !prev.deps
      || deps.length !== prev.deps.length
      || deps.some((d, i) => !Object.is(d, prev.deps[i]));
    if (!changed) return;
    const slot = prev || { deps: null, cleanup: null, fn: null, pending: false };
    slot.deps = deps || null;
    slot.fn = fn;
    slot.pending = true;
    cur.inst.hooks[index] = slot;
  }

  const React = { Fragment, createElement, useState, useRef, useEffect };

  function renderNode(el, path) {
    if (el == null || el === false || el === true) return null;
    if (typeof el === 'string' || typeof el === 'number') return String(el);
    if (Array.isArray(el)) {
      const out = [];
      el.forEach((child, i) => {
        const key = child && child.props && child.props.key != null ? 'k:' + child.props.key : 'i:' + i;
        const node = renderNode(child, path + '[' + key + ']');
        if (node != null) out.push(node);
      });
      return out;
    }
    if (!el.__el) return null;
    const { type, props } = el;
    if (type === Fragment) return renderNode(props.children, path + '>f');
    if (typeof type === 'function') {
      const inst = getInstance(path, type);
      const prev = rendering;
      rendering = { inst, index: 0 };
      let out;
      try { out = type(props); } finally { rendering = prev; }
      return renderNode(out, path + '>r');
    }
    if (typeof type === 'string') {
      const kids = renderNode(props.children, path + '>h');
      const children = kids == null ? [] : (Array.isArray(kids) ? kids : [kids]);
      return { __host: true, type, props, children };
    }
    return null;
  }

  function flushEffects() {
    for (const inst of instances.values()) {
      for (const slot of inst.hooks) {
        if (!slot || !slot.pending || typeof slot.fn !== 'function') continue;
        slot.pending = false;
        if (typeof slot.cleanup === 'function') {
          try { slot.cleanup(); } catch { /* ignore */ }
          slot.cleanup = null;
        }
        const cleanup = slot.fn();
        slot.cleanup = typeof cleanup === 'function' ? cleanup : null;
      }
    }
  }

  function render(rootEl) {
    const tree = renderNode(rootEl, 'root');
    flushEffects();
    return tree;
  }

  return { React, render };
}

// ───────────────────────── 树工具 ─────────────────────────

function walk(tree, visit) {
  if (tree == null) return;
  if (typeof tree === 'string') { visit(tree); return; }
  if (Array.isArray(tree)) { tree.forEach((n) => walk(n, visit)); return; }
  visit(tree);
  if (Array.isArray(tree.children)) tree.children.forEach((n) => walk(n, visit));
}

function hostNodes(tree) {
  const out = [];
  walk(tree, (n) => { if (n && n.__host) out.push(n); });
  return out;
}

function textOf(tree) {
  const out = [];
  walk(tree, (n) => { if (typeof n === 'string') out.push(n); });
  return out.join('');
}

function clsOf(node) {
  return ' ' + String((node && node.props && node.props.className) || '') + ' ';
}

function byClass(tree, cls) {
  return hostNodes(tree).filter((n) => clsOf(n).includes(' ' + cls + ' '));
}

function oneByClass(tree, cls, label) {
  const list = byClass(tree, cls);
  assert.equal(list.length, 1, (label || ('class .' + cls)) + ' 应该恰好出现 1 个，实际 ' + list.length);
  return list[0];
}

function byAttr(tree, name, value) {
  return hostNodes(tree).filter((n) => n.props && String(n.props[name]) === String(value));
}

function oneByAttr(tree, name, value, label) {
  const list = byAttr(tree, name, value);
  assert.equal(list.length, 1, (label || (name + '=' + value)) + ' 应该恰好出现 1 个，实际 ' + list.length);
  return list[0];
}

function buttons(tree) {
  return hostNodes(tree).filter((n) => n.type === 'button');
}

function buttonByText(tree, text) {
  return buttons(tree).find((b) => textOf(b).includes(text)) || null;
}

function allStrings(tree) {
  const out = [];
  walk(tree, (n) => {
    if (typeof n === 'string') { out.push(n); return; }
    if (!n || !n.__host || !n.props) return;
    for (const [k, v] of Object.entries(n.props)) {
      if (k === 'className' || k === 'children') continue;
      if (typeof v === 'string') out.push(v);
    }
  });
  return out;
}

const ALL_CLASSES = new Set();

function assertClean(hh, label) {
  const text = hh.text();
  const strings = hh.strings().join(' | ');
  for (const word of BANNED) {
    assert.ok(!text.includes(word), label + '：界面文案不应出现「' + word + '」');
    assert.ok(!strings.includes(word), label + '：属性/URL 文案不应出现「' + word + '」');
  }
  assert.doesNotMatch(text, /eta/i, label + '：界面文案不应出现 ETA');
  assert.doesNotMatch(strings, /eta/i, label + '：属性/URL 不应出现 ETA');
  assert.doesNotMatch(text, /100/, label + '：界面文案不应出现 100');
  assert.doesNotMatch(text, /(?:还有|还剩|再过|只要)\s*\d+\s*(?:天|小时|分钟)|倒计时|归期/, label + '：不应出现期限/剩余时间类文案');
  for (const node of hh.hosts()) {
    const raw = String((node.props && node.props.className) || '');
    for (const token of raw.split(/\s+/).filter(Boolean)) {
      assert.ok(token.startsWith('sl-'), label + '：类名必须统一 sl- 前缀，发现 ' + token);
      ALL_CLASSES.add(token);
    }
  }
}

// ───────────────────────── 假快照夹具 ─────────────────────────

const PHOTO = '/sharkpig-games/travel/photo/lisbon.jpg';
const T1 = new Date(2026, 8, 12, 10, 0, 0).getTime();
const T2 = new Date(2026, 8, 13, 10, 0, 0).getTime();
const LISBON = { id: 'lisbon', name: '里斯本', country: '葡萄牙', visits: 2, lastAt: T2, x: 0.42, y: 0.38 };
const PORTO = { id: 'porto', name: '波尔图', country: '葡萄牙', visits: 1, lastAt: T2, x: 0.41, y: 0.37 };

const clone = (x) => JSON.parse(JSON.stringify(x));

function makeReturn(over = {}) {
  return Object.assign({
    id: 'ret-lisbon',
    at: T1,
    cityId: 'lisbon',
    cityName: '里斯本',
    stage: 1,
    seen: false,
    title: '坡上的黄色电车',
    lines: ['坡很陡，我走得很慢。', '海风把耳朵吹得凉凉的。'],
    note: '篮子里的苹果我路上吃了。',
    noteSource: 'template',
    photo: { src: PHOTO, alt: '里斯本的坡道', filter: 'warm', tilt: -2.2, caption: '从坡顶看下去' },
    friend: { id: 'grandma', name: '织毛衣的奶奶', role: '邻居', image: '', metBefore: false },
    guest: null,
    keepsake: { id: 'ticket', name: '旧车票', image: '', note: '边角卷起来了。', fromCity: '里斯本', isNew: true },
    change: { id: 'habit-tea', text: '它开始喜欢在窗边晒太阳。' },
    promise: { id: 'promise-sea', text: '下次想去看海。' },
    voicePending: true,
  }, over);
}

function makeKeepsake(over = {}) {
  return Object.assign({
    id: 'ticket', name: '旧车票', image: '', fromCity: '里斯本', note: '边角卷起来了。',
    placed: false, firstAt: T1, usedCount: 0,
  }, over);
}

function makeOffering(over = {}) {
  return Object.assign({ key: 'food:apple', kind: 'food', name: '苹果', emoji: '🍎' }, over);
}

function makeHome(over = {}) {
  const ticket = makeKeepsake({ id: 'ticket', name: '旧车票' });
  const shell = makeKeepsake({ id: 'shell', name: '小贝壳', fromCity: '海边', note: '贴在耳朵上能听见海。', placed: true });
  return Object.assign({
    exists: true, version: 3, status: 'home', away: false, awaySince: 0, day: 0,
    offerings: [
      makeOffering({ key: 'food:apple', name: '苹果', emoji: '🍎' }),
      makeOffering({ key: 'food:bun', name: '小面包', emoji: '🥯' }),
      makeOffering({ key: 'keepsake:ticket', kind: 'keepsake', name: '旧车票', emoji: '🎫', fromCity: '里斯本' }),
      makeOffering({ key: 'food:soup', name: '热汤', emoji: '🍲' }),
      makeOffering({ key: 'keepsake:shell', kind: 'keepsake', name: '小贝壳', emoji: '🐚', fromCity: '海边' }),
    ],
    basket: [{ key: 'food:apple', kind: 'food', name: '苹果', emoji: '🍎', at: T2 }],
    basketFull: false,
    notice: { at: T2, text: '它凑过来闻了闻篮子。' },
    awayInfo: null,
    latestReturn: null,
    returns: [],
    unseenReturns: 0,
    keepsakes: [
      ticket,
      shell,
      makeKeepsake({ id: 'coin', name: '旧硬币', fromCity: '波尔图', note: '边缘磨得发亮。' }),
    ],
    shelf: [{ id: 'shell', name: '小贝壳', image: '', fromCity: '海边', note: '贴在耳朵上能听见海。' }],
    friends: [{ id: 'grandma', name: '织毛衣的奶奶', role: '邻居', image: '', placeName: '里斯本', metAt: T1, times: 1 }],
    visited: [LISBON, PORTO, { id: 'tripoli', name: '的黎波里', country: '黎巴嫩', visits: 1, lastAt: 0 }],
    habits: [{ id: 'habit-tea', text: '它开始喜欢在窗边晒太阳。' }],
    promises: [{ id: 'promise-sea', text: '下次想去看海。' }],
  }, over);
}

function makeAway(over = {}) {
  return Object.assign({
    exists: true, version: 3, status: 'away', away: true, awaySince: T1, day: 2,
    offerings: [], basket: [], basketFull: false, notice: null,
    awayInfo: {
      startedAt: T1,
      day: 2,
      postcard: {
        id: 'pc-lisbon', at: T2, cityId: 'lisbon', cityName: '里斯本', image: '',
        text: '今天海风很大，我在坡上吃了蛋挞。', caption: '坡上的黄色电车',
      },
    },
    latestReturn: null, returns: [], unseenReturns: 0,
    keepsakes: [], shelf: [], friends: [], visited: [], habits: [], promises: [],
  }, over);
}

function homeSnap(sl) {
  return { phase: 'idle', secondLife: sl };
}

// ───────────────────────── 假服务端（只实现 /life/*，返回整份快照） ─────────────────────────

function makeBasketServer(initialSl, options = {}) {
  let sl = clone(initialSl);
  const fn = async (path, body) => {
    if (path !== '/life/basket') return { ok: false, reason: 'unexpected' };
    if (options.fail) return { ok: false, reason: options.fail };
    if (options.network) return null;
    if (body.action === 'add') {
      if (sl.basket.length >= 2) return { ok: false, reason: 'full' };
      const item = sl.offerings.find((o) => o.key === body.key);
      if (!item) return { ok: false, reason: 'not-found' };
      sl.basket = [...sl.basket, { key: item.key, kind: item.kind, name: item.name, emoji: item.emoji, fromCity: item.fromCity, at: T2 }];
    } else if (body.action === 'remove') {
      sl.basket = sl.basket.filter((b) => b.key !== body.key);
    } else if (body.action === 'clear') {
      sl.basket = [];
    } else {
      return { ok: false, reason: 'bad-action' };
    }
    sl.basketFull = sl.basket.length >= 2;
    sl.offerings = sl.offerings.map((o) => ({ ...o, inBasket: sl.basket.some((b) => b.key === o.key) }));
    return { phase: 'idle', secondLife: clone(sl) };
  };
  return { fn, get sl() { return sl; } };
}

function makeReturnServer(initialSl, options = {}) {
  let sl = clone(initialSl);
  let voiceCalls = 0;
  let seeCalls = 0;
  const fn = async (path, body) => {
    if (path === '/life/see') {
      seeCalls += 1;
      if (options.seeFails) return { ok: false, reason: 'nope' };
      if (body.id == null) return { ok: false, reason: 'bad-id' };
      sl = clone(sl);
      const mark = (r) => (r && String(r.id) === String(body.id) ? { ...r, seen: true } : r);
      sl.latestReturn = mark(sl.latestReturn);
      sl.returns = (sl.returns || []).map(mark);
      sl.unseenReturns = (sl.returns || []).filter((r) => r && r.seen === false).length;
      return { phase: 'idle', secondLife: clone(sl) };
    }
    if (path === '/life/voice') {
      voiceCalls += 1;
      if (options.voiceFails) return { ok: false, reason: 'no-model' };
      if (voiceCalls > 1) return { ok: false, reason: 'once' };
      sl = clone(sl);
      const note = options.voiceNote || '海风很大，我把苹果留到了最后一口。';
      const upd = (r) => (r && String(r.id) === String(body.id)
        ? { ...r, note, noteSource: 'model', voicePending: false } : r);
      sl.latestReturn = upd(sl.latestReturn);
      sl.returns = (sl.returns || []).map(upd);
      return { phase: 'idle', secondLife: clone(sl) };
    }
    return { ok: false, reason: 'unexpected' };
  };
  return {
    fn,
    get sl() { return sl; },
    get voiceCalls() { return voiceCalls; },
    get seeCalls() { return seeCalls; },
  };
}

function makeShelfServer(initialSl) {
  let sl = clone(initialSl);
  let failNext = '';
  const fn = async (path, body) => {
    if (path !== '/life/shelf') return { ok: false, reason: 'unexpected' };
    if (failNext) {
      const reason = failNext;
      failNext = '';
      return { ok: false, reason };
    }
    if (body.id == null) return { ok: false, reason: 'bad-id' };
    sl = clone(sl);
    const id = String(body.id);
    const keep = (sl.keepsakes || []).find((k) => String(k.id) === id);
    if (!keep) return { ok: false, reason: 'not-found' };
    const on = (sl.shelf || []).some((k) => String(k.id) === id) || keep.placed === true;
    if (on) {
      sl.shelf = (sl.shelf || []).filter((k) => String(k.id) !== id);
      sl.keepsakes = (sl.keepsakes || []).map((k) => (String(k.id) === id ? { ...k, placed: false } : k));
    } else {
      if ((sl.shelf || []).length >= 6) return { ok: false, reason: 'full' };
      sl.shelf = [...(sl.shelf || []), { id: keep.id, name: keep.name, image: keep.image || '', fromCity: keep.fromCity || '', note: keep.note || '' }];
      sl.keepsakes = (sl.keepsakes || []).map((k) => (String(k.id) === id ? { ...k, placed: true } : k));
    }
    return { phase: 'idle', secondLife: clone(sl) };
  };
  return { fn, get sl() { return sl; }, failNext(reason) { failNext = reason || 'nope'; } };
}

// ───────────────────────── 渲染挂载器 ─────────────────────────

function makeAwayHarness(initialSt, server) {
  const fake = createFakeReact();
  const sandbox = {
    console,
    API: API_BASE,
    React: fake.React,
    h: fake.React.createElement,
    window: { setTimeout: () => 0, clearTimeout: () => {} },
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(SRC_87 + '\n;globalThis.__AwayPanel = AwayPanel;\n', sandbox, { filename: '87-away.js' });

  const state = { st: initialSt, calls: [], toasts: [] };

  const act = async (path, body) => {
    state.calls.push({ path, body: body && typeof body === 'object' ? clone(body) : body });
    if (typeof server !== 'function') return { ok: false, reason: 'no-server' };
    const res = await server(path, body, state);
    if (res && res.phase) state.st = res; // 与 50-panels-core 的 act 一致：整份快照才替换 st
    return res;
  };
  const setToast = (msg) => { state.toasts.push(String(msg == null ? '' : msg)); };

  let tree = null;
  const paint = () => {
    tree = fake.render(fake.React.createElement(sandbox.__AwayPanel, { st: state.st, act, setToast }));
    return tree;
  };
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

  const click = async (node) => {
    assert.ok(node && node.__host, '点击目标必须是 host 节点');
    const handler = node.props && node.props.onClick;
    assert.equal(typeof handler, 'function', '节点没有 onClick：' + node.type);
    assert.ok(!node.props.disabled, '节点处于 disabled，不能点：' + textOf(node).slice(0, 30));
    const ev = { target: node, currentTarget: node, preventDefault() {}, stopPropagation() {} };
    const ret = handler(ev);
    if (ret && typeof ret.then === 'function') await ret;
    await flush(); // 等 onUnpack 里 void tryVoice 的微任务落地
    paint();
    return ret;
  };

  return {
    A: sandbox.SPG_AWAY,
    state,
    paint,
    click,
    tree: () => tree,
    text: () => textOf(tree),
    strings: () => allStrings(tree),
    hosts: () => hostNodes(tree),
    buttons: () => buttons(tree),
    byClass: (cls) => byClass(tree, cls),
    one: (cls) => oneByClass(tree, cls),
    byAttr: (name, value) => byAttr(tree, name, value),
    oneAttr: (name, value) => oneByAttr(tree, name, value),
    button: (txt) => buttonByText(tree, txt),
  };
}

// 纯函数沙箱：只加载 87，拿 globalThis.SPG_AWAY（不需要 React 渲染）。
function loadAwayHelpers() {
  const sandbox = {
    console,
    API: API_BASE,
    window: { setTimeout: () => 0, clearTimeout: () => {} },
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(SRC_87, sandbox, { filename: '87-away.js' });
  return sandbox.SPG_AWAY;
}

const A = loadAwayHelpers();

// ═════════════════════════════ 1. 源码守卫 ═════════════════════════════

test('源码守卫：三个文件存在，AwayPanel 是函数声明，87 是普通脚本片段', () => {
  assert.ok(SRC_87.length > 4000, '87-away.js 不应为空壳');
  assert.ok(SRC_31.length > 2000, '31-away-css.js 不应为空壳');
  assert.match(SRC_87, /function AwayPanel\(\{ st, act, setToast \} = \{\}\)/, 'AwayPanel 必须按 { st, act, setToast } 契约声明');
  assert.ok(SRC_87.includes('stObj.secondLife'), '必须从 st.secondLife 读取投影');
  assert.ok(SRC_87.includes('globalThis.SPG_AWAY'), '纯函数必须挂到 SPG_AWAY 供测试');
  assert.ok(SRC_87.includes('AwayPanel({ st, act, setToast }'), '签名应保留可读的 { st, act, setToast }');
  assert.doesNotMatch(SRC_87, /^\s*(?:import|export)\b/m, '客户端片段不能出现 import/export');
  assert.doesNotMatch(SRC_31, /^\s*(?:import|export)\b/m, 'CSS 片段不能出现 import/export');
  assert.doesNotMatch(SRC_87, /<[a-z][^>]*>/, '87 是 h() 片段，不写 JSX');
  assert.doesNotMatch(SRC_87, /TravelGame|tg-hot|tg-scene|tg-sheet/, '新面板不应复用旧旅行组件/类名');
  assert.doesNotMatch(SRC_87, /\.travel\b|st\.travel\b/, '只消费 st.secondLife，不读旧 st.travel');
});

test('源码守卫：禁用文案 / 入口 / 倒计时 / ETA 在 87 与 31 中都不存在', () => {
  for (const [name, src] of [['87-away.js', SRC_87], ['31-away-css.js', SRC_31]]) {
    for (const word of BANNED) {
      assert.ok(!src.includes(word), name + ' 不应出现禁用词「' + word + '」');
    }
    assert.doesNotMatch(src, /eta/i, name + ' 不应出现 ETA/eta');
    assert.doesNotMatch(src, /100\s*城|100\s*\/\s*100/, name + ' 不应出现城市进度类数字');
  }
  assert.doesNotMatch(SRC_87, /100/, '87-away.js 里连 100 字面量都没必要出现（百分比用 1e2）');
  // 旧旅行的禁用入口 / 调用
  assert.doesNotMatch(SRC_87, /\/travel\/(?:pack|collect|settle|read|choice|brief|water|apple|note|ack)/, '不得调用旧旅行写接口');
  assert.doesNotMatch(SRC_87, /\/life\/(?:leave|depart|route|dest|plan)\b/, '不得出现离门/目的地类接口');
});

test('源码守卫：只走 act(path, body)，不自己 fetch / 不改 st / 不写存档', () => {
  assert.ok(SRC_87.includes('await actFn(req.path, req.body)'), '所有请求必须汇聚到 act(path, body)');
  assert.doesNotMatch(SRC_87, /\bfetch\s*\(/, '不得自己 fetch');
  assert.doesNotMatch(SRC_87, /XMLHttpRequest|sendBeacon|WebSocket|EventSource/, '不得使用其它网络 API');
  assert.doesNotMatch(SRC_87, /\/api\/|axios|\.ajax\b/, '不得绕过 act');
  assert.doesNotMatch(SRC_87, /(?:st|stObj|state)\.secondLife\s*=(?!=)/, '不得直接改 st.secondLife');
  assert.doesNotMatch(SRC_87, /(?:st|stObj)\.\w+\s*=(?!=)/, '不得写 st 的字段');
  assert.doesNotMatch(SRC_87, /localStorage|sessionStorage|document\.cookie/, '面板状态只来自 st 与本地 UI 状态');
  assert.doesNotMatch(SRC_87, /\/state\b/, '不得自己拉 /state');
});

test('源码守卫：写接口只有 /life/*，图片只复用约定路径', () => {
  const lifePaths = [...new Set([...SRC_87.matchAll(/\/life\/[a-z0-9/_.-]+/gi)].map((m) => m[0]))].sort();
  assert.deepEqual(lifePaths, [
    '/life/art/', '/life/art/scene-away.jpg', '/life/art/scene-home.jpg', '/life/art/scene-return.jpg',
    '/life/basket', '/life/see', '/life/shelf', '/life/voice',
  ], '/life/* 只应有这些：三张场景、art 前缀、basket、see、shelf、voice');
  const travelPaths = [...new Set([...SRC_87.matchAll(/\/travel\/[a-z0-9/_.-]+/gi)].map((m) => m[0]))].sort();
  assert.deepEqual(travelPaths, ['/travel/art/map-world.jpg', '/travel/photo/'],
    '只应复用城市照片与 map-world 底图；不接旧旅行其它路由');
  assert.ok(SRC_87.includes("'/life/art/'"), '场景/朋友/物件走 /life/art/');
  assert.ok(SRC_87.includes('photo.src'), '城市照片优先用投影里的 photo.src');
  assert.ok(SRC_87.includes("API + '/life/art/scene-home.jpg'") && SRC_87.includes("API + '/life/art/scene-away.jpg'") && SRC_87.includes("API + '/life/art/scene-return.jpg'"), '三张场景图必须用 API 常量拼 /life/art/scene-*.jpg');
  assert.ok(SRC_87.includes("API + '/travel/art/map-world.jpg'"), '地图底图固定用 API + /travel/art/map-world.jpg');
  assert.ok(SRC_87.includes('friend-') && SRC_87.includes('object-'), '朋友/物件按 friend-<id>.jpg / object-<id>.jpg 约定回退');
});

test('源码守卫：首屏提示原文、文案约束与 setToast 接线', () => {
  assert.equal(A.SL_HINT, '把想让它带上的东西放在门口。它什么时候走，由它决定。');
  assert.ok(SRC_87.includes('把想让它带上的东西放在门口。它什么时候走，由它决定。'), '提示文案必须原样出现在组件里');
  assert.ok(SRC_87.includes('拆开看看'), '包裹必须提供「拆开看看」');
  assert.ok(SRC_87.includes('回门口看看'), '拆开后应能回门口');
  assert.ok(SRC_87.includes('它不在家'), 'away 场景标题');
  assert.ok(SRC_87.includes('它回来了'), 'return 场景标题');
  assert.ok(SRC_87.includes('记忆相册') && SRC_87.includes('物件架') && SRC_87.includes('它去过的地方'), '记忆 / 物件架 / 地图页标题');
  assert.ok(SRC_87.includes('setToast') && SRC_87.includes('toastFn'), 'setToast 要接进错误反馈');
  assert.ok(SRC_87.includes('data-sl-action'), '关键动作应带可测锚点');
});

test('源码守卫：31-away-css 以 PANEL_CSS += 追加、类名统一 sl-、30-css 已改为 let', () => {
  assert.match(SRC_30, /^\s*let PANEL_CSS\s*=\s*`/m, '30-css.js 必须用 let PANEL_CSS，31 才能 += 追加');
  assert.match(SRC_31, /^\s*PANEL_CSS\s*\+=\s*`/m, '31-away-css.js 必须以 PANEL_CSS += 模板字符串追加');
  const body = SRC_31.slice(SRC_31.indexOf('`') + 1, SRC_31.lastIndexOf('`'));
  assert.ok(body.length > 2000, 'CSS 模板内容不应为空');
  assert.ok(!body.includes('`'), 'CSS 模板里不能出现未转义的反引号');
  assert.ok(!body.includes('${'), 'CSS 模板里不需要 ${} 插值');
  const classes = [...new Set([...body.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1]))];
  assert.ok(classes.length > 40, '应定义足够多的 sl- 样式，实际 ' + classes.length);
  const bad = classes.filter((c) => !c.startsWith('sl-'));
  assert.deepEqual(bad, [], '31-away-css.js 里的 class 必须全部 sl- 前缀');
  // 样式组装后仍能被浏览器注入：30 + 31 拼接后取 PANEL_CSS
  const sandbox = { console };
  const combined = vm.runInNewContext(SRC_30 + '\n' + SRC_31 + '\n;PANEL_CSS;', sandbox, { filename: 'css-combined' });
  for (const cls of ['sl-root', 'sl-hint', 'sl-tabs', 'sl-tab', 'sl-scene', 'sl-door', 'sl-slot', 'sl-offer',
    'sl-envelope', 'sl-postcard', 'sl-parcel', 'sl-story', 'sl-photo', 'sl-note', 'sl-album', 'sl-map', 'sl-pin',
    'sl-shelf', 'sl-keep', 'sl-veil', 'sl-flash', 'sl-empty', 'sl-seal', 'sl-tape']) {
    assert.ok(combined.includes('.' + cls), '组装后的 PANEL_CSS 缺少 .' + cls);
  }
  assert.ok(combined.includes('@keyframes sl-nudge'), '保留轻微动画但仅用于拆包按钮');
  assert.ok(combined.includes('prefers-reduced-motion'), '要尊重减少动效偏好');
});

// ═════════════════════════════ 2. 纯辅助函数 ═════════════════════════════

test('纯函数：slRequest 只生成 /life/* 的 path+body，action 与接口一一对应', () => {
  // vm 里的对象属于另一个 realm；先摊回本 realm 再 deepEqual。
  const plain = (req) => (req ? { path: req.path, body: { ...req.body } } : req);
  assert.deepEqual(plain(A.slRequest('basket-add', 'food:apple')), { path: '/life/basket', body: { action: 'add', key: 'food:apple' } });
  assert.deepEqual(plain(A.slRequest('basket-remove', 'keepsake:ticket')), { path: '/life/basket', body: { action: 'remove', key: 'keepsake:ticket' } });
  assert.deepEqual(plain(A.slRequest('see', 'ret-1')), { path: '/life/see', body: { id: 'ret-1' } });
  assert.deepEqual(plain(A.slRequest('shelf', 'ticket')), { path: '/life/shelf', body: { id: 'ticket' } });
  assert.deepEqual(plain(A.slRequest('voice', 'ret-1')), { path: '/life/voice', body: { id: 'ret-1' } });
  assert.equal(A.slRequest('leave', 'lisbon'), null, '没有离门接口');
  assert.equal(A.slRequest('route', 'x'), null, '没有路线接口');
  assert.equal(A.slRequest('claim', 'x'), null, '没有领取接口');
  assert.equal(A.slRequest('unknown'), null);
  assert.deepEqual(plain(A.slRequest('see', 42)), { path: '/life/see', body: { id: '42' } }, 'id 统一转字符串');
  // 任何请求 body 都不带目的地 / 时长 / 失败率字段
  for (const kind of ['basket-add', 'basket-remove', 'see', 'shelf', 'voice']) {
    const req = A.slRequest(kind, 'x');
    assert.deepEqual(Object.keys(req.body).sort(), kind.startsWith('basket') ? ['action', 'key'] : ['id']);
  }
});

test('纯函数：normalizeAway 对缺失/脏值不抛错，字段兜底', () => {
  for (const dirty of [undefined, null, 0, 'x', [], true, {}, { status: 42 }, { status: 'away', day: '3' },
    { status: 'home', basket: 'x', offerings: 'x', returns: 'x', keepsakes: null, shelf: 5, visited: {}, awayInfo: 'x', notice: { text: '' } }]) {
    assert.doesNotThrow(() => A.normalizeAway(dirty), '脏值不能抛：' + JSON.stringify(dirty));
  }
  const empty = A.normalizeAway(undefined);
  assert.equal(empty.status, 'home');
  assert.equal(empty.away, false);
  assert.deepEqual([...empty.basket], []);
  assert.deepEqual([...empty.returns], []);
  assert.equal(empty.notice, null);
  assert.equal(empty.awayInfo.postcard, null);
  assert.equal(empty.unseenReturns, 0);

  const away = A.normalizeAway({ status: 'away', day: 2.9, away: false });
  assert.equal(away.status, 'away');
  assert.equal(away.away, true);
  assert.equal(away.day, 2);
  assert.equal(A.normalizeAway({ away: true }).status, 'away', '缺 status 时认 away=true');
  assert.equal(A.normalizeAway({ status: 'home', away: true }).status, 'home', 'status 是唯一权威');

  const dirty = A.normalizeAway({
    status: 'home',
    basket: [null, 'x', { key: '' }, { key: 'food:apple', name: '苹果' }],
    offerings: [null, 3, { key: 'food:apple' }, { key: 'keepsake:ticket' }],
    returns: [null, 7, { id: 'r1', seen: false }],
    latestReturn: { id: 'r1', seen: false },
    keepsakes: [null, { id: 'ticket' }, { name: '没有 id' }],
    shelf: 'bad',
    visited: [null, { id: 'lisbon' }, { name: '没有 id' }],
    awayInfo: { postcard: 'x', day: 2 },
    notice: { text: '   ' },
    unseenReturns: 'bad',
  });
  assert.equal(dirty.basket.length, 1);
  assert.equal(dirty.offerings.length, 2);
  assert.equal(dirty.returns.length, 1);
  assert.equal(dirty.keepsakes.length, 1);
  assert.deepEqual([...dirty.shelf], []);
  assert.equal(dirty.visited.length, 1);
  assert.equal(dirty.awayInfo.postcard, null);
  assert.equal(dirty.awayInfo.day, 2);
  assert.equal(dirty.notice, null);
  assert.equal(dirty.unseenReturns, 1, 'unseenReturns 缺失/非法时按 returns 里 seen=false 实数兜底');

  const full = A.normalizeAway({ status: 'home', basket: [{ key: 'a' }, { key: 'b' }] });
  assert.equal(full.basketFull, true);
  assert.equal(A.normalizeAway({ status: 'home', basket: [{ key: 'a' }], basketFull: true }).basketFull, true);
});

test('纯函数：slBasketView 固定两格、最多两件、inBasket 以篮子为准并兼容 offering 标记', () => {
  const sl = A.normalizeAway(makeHome());
  const bv = A.slBasketView(sl);
  assert.deepEqual([...bv.basket.map((b) => b.key)], ['food:apple']);
  assert.equal(bv.slots.length, 2);
  assert.equal(bv.slots[0].key, 'food:apple');
  assert.equal(bv.slots[1], null);
  assert.equal(bv.full, false);
  const byKey = Object.fromEntries(bv.offerings.map((o) => [o.item.key, o.inBasket]));
  assert.equal(byKey['food:apple'], true);
  assert.equal(byKey['food:bun'], false);
  assert.equal(byKey['keepsake:ticket'], false);

  const three = A.slBasketView(A.normalizeAway(makeHome({
    basket: [{ key: 'food:apple' }, { key: 'food:bun' }, { key: 'food:soup' }],
  })));
  assert.equal(three.basket.length, 2, '投影异常给 3 件时展示也最多两件');
  assert.equal(three.full, true);
  assert.equal(three.slots[0].key, 'food:apple');
  assert.equal(three.slots[1].key, 'food:bun');

  const flagged = A.slBasketView(A.normalizeAway(makeHome({
    basket: [],
    offerings: [{ key: 'food:bun', inBasket: true }, { key: 'food:soup', inBasket: false }],
  })));
  assert.equal(flagged.full, false);
  assert.equal(flagged.offerings[0].inBasket, true, '篮子投影缺失时兼容 offering.inBasket');
  assert.equal(flagged.offerings[1].inBasket, false);

  assert.equal(A.slBasketView(null).slots.length, 2);
  assert.equal(A.slBasketView({ basketFull: true }).full, true);
});

test('纯函数：slSceneOf 先 away、再看刚拆开、再看待拆包裹、最后 home', () => {
  const unseen = makeReturn({ id: 'r-unseen', seen: false });
  const seen = makeReturn({ id: 'r-seen', seen: true });
  const older = makeReturn({ id: 'r-old', seen: false });

  assert.equal(A.slSceneOf(A.normalizeAway(makeAway({ latestReturn: unseen, returns: [unseen] })), '').key, 'away', 'away 永远优先');
  assert.equal(A.slSceneOf(A.normalizeAway(makeAway({ latestReturn: unseen, returns: [unseen] })), 'r-unseen').key, 'away', 'away 时即使本地有 openedId 也不显示归来页');

  const home = A.normalizeAway(makeHome({ latestReturn: null, returns: [] }));
  assert.deepEqual({ ...A.slSceneOf(home, '') }, { key: 'home', ret: null, opened: false });
  assert.deepEqual({ ...A.slSceneOf(home, 'ghost') }, { key: 'home', ret: null, opened: false });

  const pendingSl = A.normalizeAway(makeHome({ latestReturn: unseen, returns: [unseen], unseenReturns: 1 }));
  const p = A.slSceneOf(pendingSl, '');
  assert.equal(p.key, 'return');
  assert.equal(p.opened, false);
  assert.equal(p.ret.id, 'r-unseen');

  // 点「拆开看看」成功后：st 里 seen=true，openedId 匹配 → 继续展示故事页，不回 home
  const openedSl = A.normalizeAway(makeHome({ latestReturn: seen, returns: [seen], unseenReturns: 0 }));
  const o = A.slSceneOf(openedSl, 'r-seen');
  assert.equal(o.key, 'return');
  assert.equal(o.opened, true);
  assert.equal(o.ret.id, 'r-seen');
  assert.equal(A.slSceneOf(openedSl, '').key, 'home', '没有 openedId 且没有待拆包裹时回 home');

  // 还有一份旧包裹没拆：主场景先给第一份待拆的
  const twoSl = A.normalizeAway(makeHome({ latestReturn: seen, returns: [seen, older], unseenReturns: 1 }));
  const t = A.slSceneOf(twoSl, '');
  assert.equal(t.key, 'return');
  assert.equal(t.opened, false);
  assert.equal(t.ret.id, 'r-old');
  // 刚拆完最新那封（openedId=latest）：继续给刚拆开的故事，不立刻跳到旧包裹
  const t2 = A.slSceneOf(twoSl, 'r-seen');
  assert.equal(t2.key, 'return');
  assert.equal(t2.opened, true);
  assert.equal(t2.ret.id, 'r-seen');
});

test('纯函数：相册/待拆/查找辅助函数去重、容错、计数取大值', () => {
  const r1 = makeReturn({ id: 'r1', seen: true });
  const r2 = makeReturn({ id: 'r2', seen: false });
  const sl = A.normalizeAway(makeHome({ returns: [r1, r2, r1], latestReturn: r1, unseenReturns: 1 }));
  assert.equal(A.slAlbumReturns(sl).length, 2, '相册去重');
  assert.equal(A.slFindReturn(sl, 'r2').id, 'r2');
  assert.equal(A.slFindReturn(sl, 'nope'), null);
  assert.equal(A.slFindReturn(sl, null), null);
  assert.equal(A.slPendingReturn(sl).id, 'r2');
  assert.equal(A.slPendingCount(sl), 1);

  // latestReturn 不在 returns 里也要补进相册 / 待拆
  const onlyLatest = A.normalizeAway(makeHome({ returns: [], latestReturn: r2, unseenReturns: 0 }));
  assert.equal(A.slAlbumReturns(onlyLatest).length, 1);
  assert.equal(A.slPendingReturn(onlyLatest).id, 'r2');
  assert.equal(A.slPendingCount(onlyLatest), 1, 'unseenReturns 给 0 也按实际未拆兜底');
  assert.equal(A.slPendingCount(A.normalizeAway(makeHome({ returns: [r2], unseenReturns: 5 }))), 5, 'unseenReturns 更大时以投影计数为准');
  assert.equal(A.slAlbumReturns(null).length, 0);
  assert.equal(A.slPendingReturn({}), null);
});

test('纯函数：slStoryParts 全字段兜底，照片用 photo.src，缺字段不抛错', () => {
  const v = A.slStoryParts(makeReturn());
  assert.equal(v.id, 'ret-lisbon');
  assert.equal(v.cityName, '里斯本');
  assert.equal(v.title, '坡上的黄色电车');
  assert.deepEqual([...v.lines], ['坡很陡，我走得很慢。', '海风把耳朵吹得凉凉的。']);
  assert.equal(v.note, '篮子里的苹果我路上吃了。');
  assert.equal(v.noteSource, 'template');
  assert.equal(v.photo.src, PHOTO, '照片优先用 photo.src');
  assert.equal(v.photo.filter, 'warm');
  assert.equal(v.photo.tilt, -2.2);
  assert.equal(v.photo.caption, '从坡顶看下去');
  assert.equal(v.friend.name, '织毛衣的奶奶');
  assert.equal(v.friend.role, '邻居');
  assert.equal(v.friend.metBefore, false);
  assert.equal(v.guest, null);
  assert.equal(v.keepsake.name, '旧车票');
  assert.equal(v.keepsake.fromCity, '里斯本');
  assert.equal(v.keepsake.isNew, true);
  assert.equal(v.change.text, '它开始喜欢在窗边晒太阳。');
  assert.equal(v.promise.text, '下次想去看海。');
  assert.equal(v.unseen, true);
  assert.equal(v.dateText, '9月12日');

  for (const dirty of [undefined, null, 0, 'x', [], {}, { lines: 'x', photo: 'x', friend: 3, guest: [], keepsake: null, change: { text: '' }, promise: { text: 5 } }]) {
    assert.doesNotThrow(() => A.slStoryParts(dirty), '脏 ret 不能抛：' + JSON.stringify(dirty));
  }
  const bare = A.slStoryParts({});
  assert.equal(bare.title, '这一趟');
  assert.equal(bare.lines.length, 0);
  assert.equal(bare.friend, null);
  assert.equal(bare.guest, null);
  assert.equal(bare.keepsake, null);
  assert.equal(bare.change, null);
  assert.equal(bare.promise, null);
  assert.equal(bare.photo.src, '');
  assert.equal(bare.dateText, '');

  // 缺 photo.src 时回退城市照片；photo 完全缺失也能回退
  assert.equal(A.slStoryParts({ cityId: 'porto' }).photo.src, API_BASE + '/travel/photo/porto.jpg');
  assert.equal(A.slStoryParts({ cityId: 'bad id!' }).photo.src, '');
  // 非布尔标记不被当成 true
  assert.equal(A.slStoryParts({ friend: { id: 'x', metBefore: 'yes' } }).friend.metBefore, false);
  assert.equal(A.slStoryParts({ keepsake: { id: 'x', isNew: 1 } }).keepsake.isNew, false);
});

test('纯函数：图片 URL 解析兼容裸文件名/完整路径/无效值，场景与地图路径固定', () => {
  assert.equal(A.slArtUrl('scene-home.jpg'), API_BASE + '/life/art/scene-home.jpg');
  assert.equal(A.slSceneUrl('home'), API_BASE + '/life/art/scene-home.jpg');
  assert.equal(A.slSceneUrl('away'), API_BASE + '/life/art/scene-away.jpg');
  assert.equal(A.slSceneUrl('return'), API_BASE + '/life/art/scene-return.jpg');
  assert.equal(A.slSceneUrl('nope'), API_BASE + '/life/art/scene-home.jpg', '未知场景回退 home');

  assert.equal(A.slImageSrc('/sharkpig-games/life/art/friend-grandma.jpg'), '/sharkpig-games/life/art/friend-grandma.jpg');
  assert.equal(A.slImageSrc('friend-grandma.jpg'), API_BASE + '/life/art/friend-grandma.jpg', '裸文件名按 /life/art/ 拼');
  assert.equal(A.slImageSrc('life/art/object-ticket.jpg'), API_BASE + '/life/art/object-ticket.jpg');
  assert.equal(A.slImageSrc('https://example.test/a.jpg'), 'https://example.test/a.jpg');
  assert.equal(A.slImageSrc('data:image/png;base64,AAAA'), 'data:image/png;base64,AAAA');
  assert.equal(A.slImageSrc('not a path'), '');
  assert.equal(A.slImageSrc('', 'fallback.jpg'), API_BASE + '/life/art/fallback.jpg');
  assert.equal(A.slImageSrc(null), '');

  assert.equal(A.slKeepsakeSrc({ id: 'ticket' }), API_BASE + '/life/art/object-ticket.jpg');
  assert.equal(A.slKeepsakeSrc({ id: 'ticket', image: 'object-ticket.jpg' }), API_BASE + '/life/art/object-ticket.jpg');
  assert.equal(A.slKeepsakeSrc({ id: 'ticket', image: '/sharkpig-games/life/art/object-ticket.jpg' }), '/sharkpig-games/life/art/object-ticket.jpg');
  assert.equal(A.slKeepsakeSrc({ id: 'bad id!' }), '', '非法 id 不拼路径');
  assert.equal(A.slFriendSrc({ id: 'grandma' }), API_BASE + '/life/art/friend-grandma.jpg');
  assert.equal(A.slFriendSrc({ id: 'tea_owner', image: 'friend-tea_owner.jpg' }), API_BASE + '/life/art/friend-tea_owner.jpg');
  assert.equal(A.slFriendSrc({ id: 'x', image: 'https://example.test/f.jpg' }), 'https://example.test/f.jpg');

  assert.equal(A.slCityPhoto('lisbon'), API_BASE + '/travel/photo/lisbon.jpg');
  assert.equal(A.slCityPhoto('bad id'), '');
  assert.equal(A.slCityPhoto(''), '');
  assert.equal(A.slReturnPhoto({ photo: { src: '/x/custom.jpg' }, cityId: 'lisbon' }), '/x/custom.jpg', 'photo.src 优先');
  assert.equal(A.slReturnPhoto({ cityId: 'lisbon' }), API_BASE + '/travel/photo/lisbon.jpg');
  assert.equal(A.slReturnPhoto({ photo: { src: 'travel/photo/porto.jpg' } }), API_BASE + '/travel/photo/porto.jpg');
  assert.equal(A.slPostcardPhoto({ image: 'photo-lisbon-b.jpg' }), API_BASE + '/life/art/photo-lisbon-b.jpg');
  assert.equal(A.slPostcardPhoto({ image: '', cityId: 'lisbon' }), API_BASE + '/travel/photo/lisbon.jpg');
  assert.equal(A.slPostcardPhoto(null), '');
});

test('纯函数：emoji 回退覆盖 16 物件 / 16 朋友与食物/篮子物品', () => {
  assert.equal(A.slObjectEmoji('ticket'), '🎫');
  assert.equal(A.slObjectEmoji('lunchbox'), '🍱');
  assert.equal(A.slObjectEmoji('coin'), '💰');
  assert.equal(A.slObjectEmoji('unknown'), '🎁');
  assert.equal(A.slFriendEmoji('grandma'), '👵');
  assert.equal(A.slFriendEmoji('old_traveler'), '🎒');
  assert.equal(A.slFriendEmoji('someone'), '🧑');
  assert.equal(A.slItemEmoji({ kind: 'food', key: 'food:apple', emoji: '🍎' }), '🍎');
  assert.equal(A.slItemEmoji({ kind: 'food', key: 'food:x' }), '🍎');
  assert.equal(A.slItemEmoji({ kind: 'keepsake', key: 'keepsake:ticket' }), '🎫');
  assert.equal(A.slItemEmoji({ kind: 'keepsake', key: 'keepsake:unknown' }), '🎁');
  assert.equal(A.slItemSrc({ image: 'object-ticket.jpg' }), API_BASE + '/life/art/object-ticket.jpg');
  assert.equal(A.slItemSrc({}), '');
  assert.equal(Object.keys(A.SL_OBJECT_EMOJI).length, 16);
  assert.equal(Object.keys(A.SL_FRIEND_EMOJI).length, 16);
});

test('纯函数：slPhotoStyle 白名单滤镜 + 歪斜夹在 ±8 度内；slDate 只给合法时间', () => {
  const warm = A.slPhotoStyle({ filter: 'warm', tilt: -2.2 });
  assert.equal(warm.transform, 'rotate(-2.20deg)');
  assert.match(warm.filter, /sepia/);
  const none = A.slPhotoStyle({ filter: 'nope', tilt: 'x' });
  assert.equal(none.filter, 'none');
  assert.equal(none.transform, 'rotate(0.00deg)');
  assert.equal(A.slPhotoStyle({ filter: 'rain', tilt: 99 }).transform, 'rotate(8.00deg)');
  assert.equal(A.slPhotoStyle({ filter: 'dusk', tilt: -99 }).transform, 'rotate(-8.00deg)');
  assert.equal(A.slPhotoStyle({ filter: 'faded', tilt: 0 }).filter, A.SL_PHOTO_FILTERS.faded);
  assert.equal(A.slPhotoStyle(null).transform, 'rotate(0.00deg)');
  assert.deepEqual(Object.keys(A.SL_PHOTO_FILTERS).sort(), ['dusk', 'faded', 'none', 'rain', 'warm']);
  assert.equal(A.slPhotoTilt({ tilt: 3.5 }), 3.5);

  assert.equal(A.slDate(T1), '9月12日');
  for (const bad of [0, -1, undefined, null, 'x', NaN, Infinity]) {
    assert.equal(A.slDate(bad), '', '非法时间应返回空串：' + String(bad));
  }
});

test('纯函数：地图图钉按 x/y 0..1 定位，缺坐标/坏坐标不上图钉', () => {
  assert.equal(A.slPct(0), '0.00%');
  assert.equal(A.slPct(0.5), '50.00%');
  assert.equal(A.slPct(1), '100.00%');
  assert.equal(A.slPct(-1), '0.00%');
  assert.equal(A.slPct(2), '100.00%');
  assert.equal(A.slPct('x'), '0.00%');
  const pins = A.slVisitedPins([LISBON, PORTO, { id: 'tripoli', name: '的黎波里' }, { id: 'bad', x: 'x', y: 0.2 }, null]);
  assert.equal(pins.length, 2);
  assert.equal(pins[0].left, '42.00%');
  assert.equal(pins[0].top, '38.00%');
  assert.equal(pins[1].item.id, 'porto');
  assert.equal(A.slVisitedPins(null).length, 0);
  assert.equal(A.slVisitedPins('bad').length, 0);
});

test('纯函数：slShelfItems / slShelfPlan 合并 shelf 与 placed 标记、去重、上限六件', () => {
  const placed = A.slShelfItems(A.normalizeAway(makeHome()));
  assert.deepEqual([...placed.map((k) => k.id)], ['shell'], 'shelf 里的 + keepsakes.placed=true 的合并去重');
  const fallback = A.slShelfItems(A.normalizeAway(makeHome({ shelf: [], keepsakes: [makeKeepsake({ id: 'a', placed: true }), makeKeepsake({ id: 'b', placed: false })] })));
  assert.deepEqual([...fallback.map((k) => k.id)], ['a']);

  const six = Array.from({ length: 7 }, (_, i) => makeKeepsake({ id: 'k' + i, name: '物件' + i, placed: i < 6 }));
  const capped = A.slShelfItems({ shelf: six.slice(0, 6), keepsakes: six });
  assert.equal(capped.length, 6, '最多摆六件');

  const planAdd = A.slShelfPlan(A.normalizeAway(makeHome()), 'ticket');
  assert.deepEqual({ ...planAdd }, { id: 'ticket', removing: false, full: false, allowed: true });
  const planRemove = A.slShelfPlan(A.normalizeAway(makeHome()), 'shell');
  assert.deepEqual({ ...planRemove }, { id: 'shell', removing: true, full: false, allowed: true });

  const fullSl = A.normalizeAway(makeHome({ shelf: six.slice(0, 6), keepsakes: six }));
  const blocked = A.slShelfPlan(fullSl, 'k6');
  assert.equal(blocked.full, true);
  assert.equal(blocked.allowed, false, '满六件时不能再摆第七件');
  const allowRemove = A.slShelfPlan(fullSl, 'k0');
  assert.equal(allowRemove.removing, true);
  assert.equal(allowRemove.allowed, true, '满六件时仍可收回');
  assert.equal(A.slShelfPlan(fullSl, null).id, '');
});

test('纯函数：voice 只在 voicePending 可试时计划一次；模板回退/模型便条/已试过都不再发', () => {
  const template = makeReturn();
  assert.equal(A.slShouldVoice(template), true);
  assert.equal(A.slShouldVoice(makeReturn({ noteSource: 'model', voicePending: false })), false);
  assert.equal(A.slShouldVoice(makeReturn({ noteSource: 'template', voicePending: false })), false, 'voicePending=false 是显式拒绝');
  assert.equal(A.slShouldVoice(makeReturn({ noteSource: 'model', voicePending: true })), false, '已是 model 便条不重复写');
  assert.equal(A.slShouldVoice(makeReturn({ noteSource: undefined, voicePending: undefined })), true, '字段缺失时仍可静默试一次');
  assert.equal(A.slShouldVoice({ noteSource: 'template' }), false, '没有 id 不能发请求');
  assert.equal(A.slShouldVoice(null), false);

  const tried = {};
  const plan = A.slVoicePlan(template, tried);
  assert.deepEqual({ ...plan, body: { ...plan.body } }, { path: '/life/voice', body: { id: 'ret-lisbon' } });
  tried['ret-lisbon'] = true;
  assert.equal(A.slVoicePlan(template, tried), null, '同一份归来本次只试一次');
  assert.equal(A.slVoicePlan(makeReturn({ id: 'other', noteSource: 'model' }), tried), null);
  assert.equal(A.slVoicePlan({ id: 'x', voicePending: true, noteSource: 'template' }, {}).body.id, 'x');
});

// ═════════════════════════════ 3. 假快照渲染 ═════════════════════════════

test('渲染 · 在家：门口两格 + 可放物品 + 轻提示；点物品放门口，点篮子拿回来', async () => {
  const seenRet = makeReturn({ id: 'ret-old', seen: true });
  const base = makeHome({ latestReturn: seenRet, returns: [seenRet], unseenReturns: 0 });
  const server = makeBasketServer(base);
  const hh = makeAwayHarness(homeSnap(base), server.fn);
  hh.paint();

  assert.equal(hh.one('sl-root').props['data-sl-scene'], 'home');
  assert.equal(hh.one('sl-scene-img').props.src, API_BASE + '/life/art/scene-home.jpg');
  const text = hh.text();
  for (const phrase of [
    '把想让它带上的东西放在门口。它什么时候走，由它决定。',
    '它在家', '门口的小篮子', '最多两件', '可以放到门口的',
    '苹果', '小面包', '旧车票', '它注意到了', '它凑过来闻了闻篮子。',
    '翻翻记忆相册 →', '看看物件架 →', '空着',
  ]) {
    assert.ok(text.includes(phrase), 'home 首屏应出现：' + phrase);
  }
  assertClean(hh, 'home 首屏');
  assert.equal(hh.byClass('sl-slot').length, 2, '篮子固定两格');
  assert.equal(hh.byClass('sl-slot').filter((n) => clsOf(n).includes('sl-slot-filled')).length, 1);
  assert.equal(hh.byAttr('data-sl-key', 'food:apple').filter((n) => clsOf(n).includes('sl-slot')).length, 1);
  assert.equal(hh.byAttr('data-sl-key', 'food:bun').length, 1);
  assert.equal(hh.byClass('sl-offer').length, 5);
  assert.equal(hh.state.calls.length, 0, '首屏不发请求');
  assert.ok(!hh.buttons().some((b) => textOf(b).includes('出发')), '没有出发按钮');

  // 点「小面包」放门口 → POST /life/basket { action:'add', key:'food:bun' }
  const bun = hh.oneAttr('data-sl-key', 'food:bun');
  await hh.click(bun);
  assert.deepEqual(hh.state.calls[0], { path: '/life/basket', body: { action: 'add', key: 'food:bun' } });
  assert.ok(hh.text().includes('放到门口了。它走的时候会自己看。'), '放好要有可见反馈');
  assert.equal(hh.byClass('sl-slot').filter((n) => clsOf(n).includes('sl-slot-filled')).length, 2, '篮子现在满两件');
  assert.equal(hh.byAttr('data-sl-key', 'food:bun').find((n) => clsOf(n).includes('sl-offer')).props['data-sl-in'], '1');
  assert.equal(hh.one('sl-door').props.className.includes('sl-door-full'), true, '满两件给篮子加满标记');
  assert.ok(hh.text().includes('篮子满了'), '满篮子要给提示');
  assertClean(hh, 'home 满篮子');
  assert.equal(hh.state.toasts.length, 0, '正常放好不用全局 toast');

  // 满了以后再点第三个物品：不发请求、保留旧状态、给提示
  const soup = hh.oneAttr('data-sl-key', 'food:soup');
  assert.equal(soup.props['aria-disabled'], 'true');
  await hh.click(soup);
  assert.equal(hh.state.calls.length, 1, '满篮子时不应再发 basket 请求');
  assert.ok(hh.text().includes('篮子满了，最多放两件。先拿一件下来吧。'));
  assert.equal(hh.byClass('sl-slot').filter((n) => clsOf(n).includes('sl-slot-filled')).length, 2, '旧状态保持不变');
  assertClean(hh, 'home 满篮子点击被拦');

  // 点篮子里的苹果 → POST /life/basket { action:'remove', key:'food:apple' }
  const slotApple = hh.byAttr('data-sl-slot', '0')[0];
  await hh.click(slotApple);
  assert.deepEqual(hh.state.calls[1], { path: '/life/basket', body: { action: 'remove', key: 'food:apple' } });
  assert.ok(hh.text().includes('拿回屋里了。'));
  assert.equal(hh.byClass('sl-slot').filter((n) => clsOf(n).includes('sl-slot-filled')).length, 1, '拿回一件后只剩小面包');
  assert.equal(hh.oneAttr('data-sl-key', 'food:soup').props['aria-disabled'], undefined, '空出一格后第三个物品可放');
  assertClean(hh, 'home 拿回一件');

  // 点「小面包」篮子物品本身 → 也应 remove
  const bunSlot = hh.byAttr('data-sl-key', 'food:bun').find((n) => clsOf(n).includes('sl-slot'));
  await hh.click(bunSlot);
  assert.deepEqual(hh.state.calls[2], { path: '/life/basket', body: { action: 'remove', key: 'food:bun' } });
  assert.equal(hh.byClass('sl-slot').filter((n) => clsOf(n).includes('sl-slot-filled')).length, 0);
  assert.ok(hh.text().includes('空着'));
  assertClean(hh, 'home 拿空篮子');
});

test('渲染 · 在家：点已在篮子里的物品等于拿回来；没有可放物品时给安静空态', async () => {
  const base = makeHome({ offerings: [makeOffering({ key: 'food:apple', inBasket: true }), makeOffering({ key: 'food:bun' })] });
  const server = makeBasketServer(base);
  const hh = makeAwayHarness(homeSnap(base), server.fn);
  hh.paint();
  const appleOffer = hh.byAttr('data-sl-key', 'food:apple').find((n) => clsOf(n).includes('sl-offer'));
  assert.ok(appleOffer, '应找到苹果的门口物品');
  await hh.click(appleOffer);
  assert.deepEqual(hh.state.calls[0], { path: '/life/basket', body: { action: 'remove', key: 'food:apple' } });
  assert.ok(hh.text().includes('拿回屋里了。'));
  assertClean(hh, 'home 点已放物品');

  const empty = makeHome({ offerings: [], basket: [], basketFull: false });
  const hh2 = makeAwayHarness(homeSnap(empty), makeBasketServer(empty).fn);
  hh2.paint();
  assert.ok(hh2.text().includes('门口还没有能放的东西。等厨房里有了吃的，或者它带回小物件，再来看看。'));
  assert.equal(hh2.byClass('sl-offer').length, 0);
  assert.equal(hh2.byClass('sl-slot').filter((n) => clsOf(n).includes('sl-slot-empty')).length, 2, '没有物品时仍保留两个空格');
  assertClean(hh2, 'home 无物品');
});

test('渲染 · 在家：网络出错保留旧状态，flash + setToast 给明确反馈', async () => {
  const base = makeHome();
  // ① 后端拒绝（比如它不在家）
  const reject = makeBasketServer(base, { fail: 'away' });
  const hh = makeAwayHarness(homeSnap(base), reject.fn);
  hh.paint();
  await hh.click(hh.oneAttr('data-sl-key', 'food:bun'));
  assert.equal(hh.state.calls.length, 1);
  assert.ok(hh.text().includes('它不在家，门口先不放了。'));
  assert.ok(hh.state.toasts.includes('它不在家，门口先不放了。'), '错误要同步到 setToast');
  assert.equal(hh.byClass('sl-slot').filter((n) => clsOf(n).includes('sl-slot-filled')).length, 1, '失败后篮子仍是旧样子');
  assert.equal(hh.byAttr('data-sl-key', 'food:bun').find((n) => clsOf(n).includes('sl-offer')).props['data-sl-in'], '0');
  assertClean(hh, 'home 后端拒绝');

  // ② 断网（act 返回 null）
  const net = makeBasketServer(base, { network: true });
  const hh2 = makeAwayHarness(homeSnap(base), net.fn);
  hh2.paint();
  await hh2.click(hh2.oneAttr('data-sl-key', 'food:bun'));
  assert.ok(hh2.text().includes('没连上，门口还是原来的样子。'));
  assert.ok(hh2.state.toasts.includes('没连上，门口还是原来的样子。'));
  assert.equal(hh2.byClass('sl-slot').filter((n) => clsOf(n).includes('sl-slot-filled')).length, 1, '断网也保留旧状态');
  assertClean(hh2, 'home 断网');
});

test('渲染 · 不在家：空家 + 途中明信片；没有归期/倒计时/ETA；点信封看明信片再合上', async () => {
  const base = makeAway();
  const hh = makeAwayHarness(homeSnap(base), null);
  hh.paint();

  assert.equal(hh.one('sl-root').props['data-sl-scene'], 'away');
  assert.equal(hh.one('sl-scene-img').props.src, API_BASE + '/life/art/scene-away.jpg');
  const text = hh.text();
  for (const phrase of [
    '把想让它带上的东西放在门口。它什么时候走，由它决定。',
    '它不在家', '它自己出门了。什么时候回来，它说了算。', '出门第 2 天',
    '途中寄来的明信片', '从 里斯本 寄来', '点开看看 →',
    '它没说什么时候回来，只寄了这一张。',
  ]) {
    assert.ok(text.includes(phrase), 'away 场景应出现：' + phrase);
  }
  assert.ok(!text.includes('拆开看看'), '不在家时不应出现拆包按钮');
  assert.equal(hh.byClass('sl-slot').length, 0, '不在家时门口没有可操作的篮子');
  assert.ok(!hh.buttons().some((b) => /出发|领|拆开/.test(textOf(b))), 'away 没有出发/领取/拆包按钮');
  assertClean(hh, 'away 首屏');
  assert.equal(hh.state.calls.length, 0);

  // 点信封 → 明信片弹层：城市照片回退 + 正文 + 配文
  await hh.click(hh.oneAttr('data-sl-postcard', '1'));
  assert.equal(hh.byClass('sl-veil').length, 1);
  const cardText = hh.text();
  for (const phrase of ['今天海风很大，我在坡上吃了蛋挞。', '坡上的黄色电车', '里斯本', '途中寄来的明信片', '合上明信片', '—— 它']) {
    assert.ok(cardText.includes(phrase), '明信片弹层应出现：' + phrase);
  }
  const imgs = hostNodes(hh.one('sl-veil')).filter((n) => n.type === 'img');
  assert.ok(imgs.some((im) => im.props.src === API_BASE + '/travel/photo/lisbon.jpg'), 'postcard.image 为空时回退城市照片');
  assertClean(hh, '明信片弹层');
  assert.equal(hh.state.calls.length, 0, '拆明信片不发请求');

  // 合上
  await hh.click(hh.oneAttr('data-sl-postcard-close', '1'));
  assert.equal(hh.byClass('sl-veil').length, 0);
  assert.ok(hh.text().includes('它不在家'));
  assertClean(hh, 'away 合上明信片');
});

test('渲染 · 不在家：没有明信片 / 门口还留着东西 / 缺字段都不崩', async () => {
  const noCard = makeAway({ day: 0, awayInfo: { startedAt: T1, day: 0, postcard: null } });
  const hh = makeAwayHarness(homeSnap(noCard), null);
  hh.paint();
  assert.ok(hh.text().includes('路上还没有信'));
  assert.ok(hh.text().includes('它大概正忙着看别的。等它寄来，信封会出现在这里。'));
  assert.equal(hh.byAttr('data-sl-postcard', '1').length, 0);
  assert.equal(hh.byClass('sl-veil').length, 0);
  assert.ok(!hh.text().includes('出门第'), 'day 为 0/缺失时不硬写天数');
  assertClean(hh, 'away 无信');

  const left = makeAway({
    day: 0,
    awayInfo: { startedAt: T1, day: 0, postcard: null },
    basket: [{ key: 'food:apple', kind: 'food', name: '苹果', emoji: '🍎' }],
  });
  const hh2 = makeAwayHarness(homeSnap(left), null);
  hh2.paint();
  assert.ok(hh2.text().includes('门口还留着：'));
  assert.ok(hh2.text().includes('苹果'));
  assert.equal(hh2.byClass('sl-slot').length, 0, 'away 时篮子只读，不渲染可点槽位');
  assertClean(hh2, 'away 门口留物');
});

test('渲染 · 归来：包裹先不给故事；点「拆开看看」→ see + 静默 voice → 展示照片/短句/朋友/物件/变化/约定', async () => {
  const ret = makeReturn();
  const initial = makeHome({
    latestReturn: ret,
    returns: [ret],
    unseenReturns: 1,
    keepsakes: [makeKeepsake({ id: 'ticket', name: '旧车票', placed: false })],
    shelf: [],
  });
  const server = makeReturnServer(initial);
  const hh = makeAwayHarness(homeSnap(initial), server.fn);
  hh.paint();

  assert.equal(hh.one('sl-root').props['data-sl-scene'], 'return');
  assert.equal(hh.one('sl-scene-img').props.src, API_BASE + '/life/art/scene-return.jpg');
  let text = hh.text();
  for (const phrase of [
    '它回来了', '门口放着一个包裹，还带着路上的潮气。',
    '拆开看看', '东西已经替你收好了，都在这个包裹里。拆开看看，它这一趟遇见了什么。',
    '里斯本 · 坡上的黄色电车',
  ]) {
    assert.ok(text.includes(phrase), 'return 包裹页应出现：' + phrase);
  }
  assert.equal(hh.byClass('sl-story').length, 0, '没拆之前不展示故事');
  assert.ok(!text.includes('织毛衣的奶奶'), '没拆之前不泄露朋友');
  assertClean(hh, 'return 包裹');

  // 点「拆开看看」
  await hh.click(hh.oneAttr('data-sl-action', 'unpack'));
  assert.deepEqual(hh.state.calls, [
    { path: '/life/see', body: { id: 'ret-lisbon' } },
    { path: '/life/voice', body: { id: 'ret-lisbon' } },
  ], '先 POST /life/see，成功后静默 POST /life/voice 一次');
  assert.equal(server.seeCalls, 1);
  assert.equal(server.voiceCalls, 1);

  assert.equal(hh.one('sl-root').props['data-sl-scene'], 'return', '拆开后仍留在归来手账页');
  assert.equal(hh.byClass('sl-story').length, 1);
  assert.equal(hh.byClass('sl-parcel').length, 0);
  text = hh.text();
  for (const phrase of [
    '坡很陡，我走得很慢。', '海风把耳朵吹得凉凉的。',
    '从里斯本回来', '坡上的黄色电车',
    '它写的便条', '它自己写的', '海风很大，我把苹果留到了最后一口。',
    '路上认识的', '织毛衣的奶奶', '邻居', '第一次见',
    '带回来的小东西', '旧车票', '来自里斯本', '边角卷起来了。', '新',
    '它的一点变化', '它开始喜欢在窗边晒太阳。',
    '它自己的小约定', '下次想去看海。',
    '从坡顶看下去', '9月12日', '回门口看看',
  ]) {
    assert.ok(text.includes(phrase), '拆开后故事应出现：' + phrase);
  }
  assert.ok(!text.includes('篮子里的苹果我路上吃了。'), 'voice 成功后便条应更新为 model 文本');
  assert.ok(!text.includes('它还没走'), '无意义残留');

  // 照片：src 用投影 photo.src，滤镜/歪斜来自 photo.filter/tilt
  assert.equal(hh.one('sl-photo-img').props.src, PHOTO);
  assert.ok(String(hh.one('sl-photo-img').props.style.filter).includes('sepia'), '应用 warm 滤镜');
  assert.equal(hh.one('sl-photo').props.style.transform, 'rotate(-2.20deg)', '照片保留轻微歪斜');
  // 朋友/物件图按约定拼 /life/art/friend-<id>.jpg、object-<id>.jpg；破图时回退 emoji
  const friendImg = hh.byClass('sl-avatar')[0];
  assert.ok(friendImg && friendImg.type === 'img', '朋友图应渲染为 img');
  assert.equal(friendImg.props.src, API_BASE + '/life/art/friend-grandma.jpg');
  const keepImg = hh.byClass('sl-keep-pic').find((n) => n.type === 'img');
  assert.ok(keepImg, '物件图应渲染为 img');
  assert.equal(keepImg.props.src, API_BASE + '/life/art/object-ticket.jpg');
  friendImg.props.onError();
  keepImg.props.onError();
  hh.paint();
  assert.equal(hh.byClass('sl-avatar-fallback').length, 1, '朋友图加载不出来时回退 emoji');
  assert.equal(textOf(hh.one('sl-avatar-fallback')), '👵');
  assert.ok(hh.byClass('sl-keep-emoji').some((n) => textOf(n) === '🎫'), '物件图加载不出来时回退 emoji');

  assertClean(hh, 'return 拆开后');
  assert.equal(hh.state.toasts.length, 0, '正常拆包不弹错误 toast');

  // 回门口：没有待拆包裹 → home
  await hh.click(hh.oneAttr('data-sl-action', 'home'));
  assert.equal(hh.one('sl-root').props['data-sl-scene'], 'home');
  assert.ok(hh.text().includes('它在家'));
  assert.ok(hh.text().includes('门口的小篮子'));
  assert.equal(hh.byClass('sl-story').length, 0);
  assertClean(hh, '拆完回门口');

  // 去记忆里重看：已 seen，不再 see、不再 voice（每份只试一次）
  const before = hh.state.calls.length;
  hh.state.calls.length = 0;
  await hh.click(hh.oneAttr('data-sl-tab', 'memory'));
  assert.ok(hh.text().includes('记忆相册'));
  const albumCard = hh.oneAttr('data-sl-return', 'ret-lisbon');
  await hh.click(albumCard);
  assert.ok(hh.text().includes('坡上的黄色电车'));
  assert.ok(hh.text().includes('从坡顶看下去'));
  assert.equal(hh.state.calls.length, 0, '重看已看过的归来不应再发 see/voice（之前已发 ' + before + ' 次）');
  assert.ok(server.voiceCalls === 1, 'voice 每份归来只试一次');
  assertClean(hh, '记忆里重看归来');

  // 回到相册
  await hh.click(buttonByText(hh.tree(), '← 回到相册'));
  assert.ok(hh.text().includes('记忆相册'));
  assert.equal(hh.byClass('sl-album-card').length, 1);
  assertClean(hh, '相册列表');
});

test('渲染 · 归来：/life/voice 出错保持模板便条且静默；再次打开不重复尝试', async () => {
  const ret = makeReturn();
  const initial = makeHome({
    latestReturn: ret, returns: [ret], unseenReturns: 1,
    keepsakes: [makeKeepsake({ id: 'ticket', name: '旧车票', placed: false })], shelf: [],
  });
  const server = makeReturnServer(initial, { voiceFails: true });
  const hh = makeAwayHarness(homeSnap(initial), server.fn);
  hh.paint();
  await hh.click(hh.oneAttr('data-sl-action', 'unpack'));

  assert.equal(server.seeCalls, 1);
  assert.equal(server.voiceCalls, 1, '仍会静默试一次 voice');
  assert.deepEqual(hh.state.calls.map((c) => c.path), ['/life/see', '/life/voice']);
  const text = hh.text();
  assert.ok(text.includes('篮子里的苹果我路上吃了。'), 'voice 失败时保留模板便条');
  assert.ok(!text.includes('它自己写的'), '没有 model 便条就不打「它自己写的」标记');
  assert.ok(text.includes('拆开了。东西都在这儿，慢慢看。'), '拆包仍然成功，错误不打断');
  assert.ok(!hh.state.toasts.some((t) => /voice|便条|没连上/.test(t)), 'voice 静默，不弹错误 toast');
  assert.equal(server.voiceCalls, 1);
  assertClean(hh, 'return voice 失败');

  // 去相册重看同一份（voicePending 仍为 true）：voiceTried 已记过，不再试
  await hh.click(hh.oneAttr('data-sl-tab', 'memory'));
  await hh.click(hh.oneAttr('data-sl-return', 'ret-lisbon'));
  assert.equal(server.voiceCalls, 1, '同一份归来本次挂载只试一次 voice');
  assert.equal(server.seeCalls, 1);
  assert.ok(hh.text().includes('篮子里的苹果我路上吃了。'));
  assertClean(hh, 'return voice 失败后重看');
});

test('渲染 · 归来：拆包请求出错时保留包裹与旧状态，不展示故事、不试 voice', async () => {
  const ret = makeReturn();
  const initial = makeHome({
    latestReturn: ret, returns: [ret], unseenReturns: 1,
    keepsakes: [makeKeepsake({ id: 'ticket', name: '旧车票', placed: false })], shelf: [],
  });
  const server = makeReturnServer(initial, { seeFails: true });
  const hh = makeAwayHarness(homeSnap(initial), server.fn);
  hh.paint();
  const before = hh.state.st;
  await hh.click(hh.oneAttr('data-sl-action', 'unpack'));

  assert.deepEqual(hh.state.calls, [{ path: '/life/see', body: { id: 'ret-lisbon' } }], 'see 失败后不试 voice');
  assert.equal(hh.byClass('sl-story').length, 0, '没拆开就不展示故事');
  assert.equal(hh.byClass('sl-parcel').length, 1, '包裹原样保留');
  assert.ok(hh.oneAttr('data-sl-action', 'unpack'));
  assert.ok(hh.text().includes('拆开看看'));
  assert.ok(hh.text().includes('没拆开，等会儿再试一次。'));
  assert.ok(hh.state.toasts.includes('没拆开，等会儿再试一次。'));
  assert.equal(hh.state.st, before, 'act 没有返回快照，st 保持旧状态');
  assert.equal(hh.byAttr('data-sl-return', 'ret-lisbon').length, 0);
  assertClean(hh, 'return see 失败');
});

test('渲染 · 归来：已经看过且已有 model 便条的归来，拆包只发 see、不发 voice', async () => {
  const ret = makeReturn({ note: '它自己写的便条。', noteSource: 'model', voicePending: false });
  const initial = makeHome({
    latestReturn: ret, returns: [ret], unseenReturns: 1,
    keepsakes: [makeKeepsake({ id: 'ticket', name: '旧车票', placed: false })], shelf: [],
  });
  const server = makeReturnServer(initial);
  const hh = makeAwayHarness(homeSnap(initial), server.fn);
  hh.paint();
  await hh.click(hh.oneAttr('data-sl-action', 'unpack'));
  assert.deepEqual(hh.state.calls.map((c) => c.path), ['/life/see'], '已有 model 便条时无需写 voice');
  assert.equal(server.voiceCalls, 0);
  assert.ok(hh.text().includes('它自己写的便条。'));
  assert.ok(hh.text().includes('它自己写的'));
  assertClean(hh, 'return 已有 model 便条');
});

test('渲染 · 归来：还有第二份待拆包裹时，回门口前先看刚拆开的故事', async () => {
  const newer = makeReturn({ id: 'ret-new', title: '海边的旧书店', seen: false });
  const older = makeReturn({ id: 'ret-old', title: '山城的小邮局', seen: false, cityId: 'porto', cityName: '波尔图' });
  const initial = makeHome({
    latestReturn: newer, returns: [newer, older], unseenReturns: 2,
    keepsakes: [makeKeepsake({ id: 'ticket', name: '旧车票', placed: false })], shelf: [],
  });
  const server = makeReturnServer(initial);
  const hh = makeAwayHarness(homeSnap(initial), server.fn);
  hh.paint();
  assert.ok(hh.text().includes('还有 1 份没拆，一件一件慢慢看。'), '两份待拆时包裹页要提示还有一份');
  await hh.click(hh.oneAttr('data-sl-action', 'unpack'));
  assert.ok(hh.text().includes('海边的旧书店'), '拆开后展示刚拆的这份');
  assert.ok(hh.text().includes('还有 1 份没拆。'));
  assert.ok(hh.text().includes('回门口看看'));
  // 回门口 → 第二份包裹还在等
  await hh.click(hh.oneAttr('data-sl-action', 'home'));
  assert.equal(hh.one('sl-root').props['data-sl-scene'], 'return');
  assert.ok(hh.text().includes('拆开看看'));
  assert.ok(hh.text().includes('山城的小邮局'));
  assert.ok(hh.text().includes('波尔图'));
  assertClean(hh, '第二份包裹');
});

test('渲染 · 记忆相册：已看过的归来按时间列卡片，点开看照片/故事，再回相册', async () => {
  const newest = makeReturn({ id: 'ret-new', title: '坡上的黄色电车', seen: true });
  const older = makeReturn({
    id: 'ret-old', title: '海边的旧书店', seen: true, cityId: 'porto', cityName: '波尔图',
    friend: null,
    keepsake: { id: 'shell', name: '小贝壳', image: '', note: '贴在耳朵上能听见海。', fromCity: '波尔图', isNew: false },
    change: null, promise: null, voicePending: false,
    photo: { src: '', alt: '', filter: 'faded', tilt: 1.4, caption: '旧书店的门口' },
  });
  const initial = makeHome({
    latestReturn: newest, returns: [newest, older], unseenReturns: 0,
    keepsakes: [makeKeepsake({ id: 'ticket' }), makeKeepsake({ id: 'shell', name: '小贝壳' })],
    shelf: [],
  });
  const hh = makeAwayHarness(homeSnap(initial), null);
  hh.paint();
  assert.equal(hh.one('sl-root').props['data-sl-scene'], 'home', '都看过了，主场景回 home');
  assert.ok(hh.text().includes('翻翻记忆相册 →'));

  await hh.click(hh.oneAttr('data-sl-tab', 'memory'));
  assert.ok(hh.text().includes('记忆相册'));
  assert.ok(hh.text().includes('它带回来的照片和故事，都贴在这本手账里。'));
  assert.equal(hh.byClass('sl-album-card').length, 2);
  assert.deepEqual(hh.byClass('sl-album-card').map((n) => n.props['data-sl-return']), ['ret-new', 'ret-old'], '按投影顺序（新→旧）');
  assert.equal(hh.byClass('sl-album-new').length, 0, '都已看过，不显示还没拆');
  assert.ok(hh.text().includes('坡上的黄色电车'));
  assert.ok(hh.text().includes('海边的旧书店'));
  assertClean(hh, '相册列表');

  // 翻开旧的那页：照片缺 src → 回退城市照片；无好友/变化/约定时对应块不渲染
  await hh.click(hh.oneAttr('data-sl-return', 'ret-old'));
  assert.equal(hh.byClass('sl-story').length, 1);
  const text = hh.text();
  for (const phrase of ['海边的旧书店', '波尔图', '旧书店的门口', '它写的便条', '小贝壳', '带回来的小东西', '← 回到相册']) {
    assert.ok(text.includes(phrase), '相册详情应出现：' + phrase);
  }
  assert.equal(hh.one('sl-photo-img').props.src, API_BASE + '/travel/photo/porto.jpg', '缺 photo.src 回退城市照片');
  assert.equal(hh.byClass('sl-card-friend').length, 0);
  assert.equal(hh.byClass('sl-card-change').length, 0);
  assert.equal(hh.byClass('sl-card-promise').length, 0);
  assert.equal(hh.byClass('sl-card-keep').length, 1);
  assert.ok(!text.includes('它自己写的'), '旧便条保持模板样式');
  assert.equal(hh.state.calls.length, 0, '重看已看过的一页不发 see，也不额外发 voice');
  assertClean(hh, '相册详情');

  // 回到相册
  await hh.click(buttonByText(hh.tree(), '← 回到相册'));
  assert.equal(hh.byClass('sl-album-card').length, 2);
  assertClean(hh, '相册返回');
});

test('渲染 · 记忆相册空态 / 地图 / 物件架', async () => {
  const initial = makeHome({
    latestReturn: null, returns: [], unseenReturns: 0,
    keepsakes: [], shelf: [], visited: [LISBON, PORTO, { id: 'tripoli', name: '的黎波里', country: '黎巴嫩', visits: 1, lastAt: 0 }],
  });
  const hh = makeAwayHarness(homeSnap(initial), null);
  hh.paint();

  // 空相册
  await hh.click(hh.oneAttr('data-sl-tab', 'memory'));
  assert.ok(hh.text().includes('相册还是空的'));
  assert.ok(hh.text().includes('等它回来，第一张照片就会贴上来。'));
  assert.equal(hh.byClass('sl-album-card').length, 0);
  assertClean(hh, '相册空态');

  // 地图：底图 + 只有带坐标的图钉；点图钉/名字切换
  await hh.click(hh.oneAttr('data-sl-tab', 'map'));
  assert.ok(hh.text().includes('它去过的地方'));
  assert.equal(hh.one('sl-map-bg').props.src, API_BASE + '/travel/art/map-world.jpg');
  const pins = hh.byClass('sl-pin');
  assert.equal(pins.length, 2, '没有 x/y 的城市不上图钉');
  assert.equal(pins[0].props.style.left, '42.00%');
  assert.equal(pins[0].props.style.top, '38.00%');
  assert.equal(pins[1].props['data-sl-visit'], 'porto');
  assert.ok(hh.text().includes('里斯本'));
  assert.ok(hh.text().includes('去过 2 次'));
  assert.ok(hh.text().includes('上次去 9月13日'));
  assert.ok(hh.text().includes('的黎波里'), '缺坐标的城市仍在下方清单里');
  assert.equal(hh.byClass('sl-visit-chip').length, 3);
  assertClean(hh, '地图默认');
  const portoPin = hh.byAttr('data-sl-visit', 'porto').find((n) => clsOf(n).includes('sl-pin'));
  assert.ok(portoPin, '应找到波尔图的图钉');
  await hh.click(portoPin);
  assert.equal(hh.one('sl-visit-card').props['data-sl-visit-card'], 'porto');
  assert.ok(hh.text().includes('波尔图'));
  assert.ok(hh.text().includes('去过 1 次'));
  assertClean(hh, '地图选中波尔图');
  // 点没有坐标的城市：不崩，卡片仍能显示
  const chips = hh.byClass('sl-visit-chip');
  await hh.click(chips.find((n) => n.props['data-sl-visit'] === 'tripoli'));
  assert.equal(hh.one('sl-visit-card').props['data-sl-visit-card'], 'tripoli');
  assert.ok(hh.text().includes('的黎波里'));
  assertClean(hh, '地图选中无坐标城市');

  // 物件架空态
  await hh.click(hh.oneAttr('data-sl-tab', 'shelf'));
  assert.ok(hh.text().includes('物件架'));
  assert.ok(hh.text().includes('架子还空着。摆一件它带回来的东西吧。'));
  assert.ok(hh.text().includes('还没有带回来的小东西'));
  assert.equal(hh.byClass('sl-keep').length, 0);
  assertClean(hh, '物件架空态');
});

test('渲染 · 地图空态：没去过任何地方时保留地图与安静提示', async () => {
  const initial = makeHome({ visited: [], keepsakes: [], shelf: [], returns: [], latestReturn: null });
  const hh = makeAwayHarness(homeSnap(initial), null);
  hh.paint();
  await hh.click(hh.oneAttr('data-sl-tab', 'map'));
  assert.ok(hh.text().includes('地图还空着'));
  assert.ok(hh.text().includes('它去过的地方，会在这里插上小图钉。'));
  assert.equal(hh.one('sl-map-bg').props.src, API_BASE + '/travel/art/map-world.jpg');
  assert.equal(hh.byClass('sl-pin').length, 0);
  assert.equal(hh.byClass('sl-visit-card').length, 0);
  assertClean(hh, '地图空态');
});

test('渲染 · 物件架：摆出来 / 收回发 /life/shelf {id}；满六件拦在本地；失败保留旧状态', async () => {
  const base = makeHome({
    keepsakes: [
      makeKeepsake({ id: 'ticket', name: '旧车票', placed: false }),
      makeKeepsake({ id: 'shell', name: '小贝壳', placed: true }),
      makeKeepsake({ id: 'coin', name: '旧硬币', placed: false }),
    ],
    shelf: [{ id: 'shell', name: '小贝壳', image: '', fromCity: '海边', note: '贴在耳朵上能听见海。' }],
  });
  const server = makeShelfServer(base);
  const hh = makeAwayHarness(homeSnap(base), server.fn);
  hh.paint();
  await hh.click(hh.oneAttr('data-sl-tab', 'shelf'));

  assert.ok(hh.text().includes('物件架'));
  assert.ok(hh.text().includes('它带回来的小东西，摆出来就是家里的样子。'));
  assert.equal(hh.byClass('sl-shelf-item').length, 1);
  assert.equal(hh.byClass('sl-keep').length, 3);
  assert.equal(hh.byClass('sl-keep').filter((n) => clsOf(n).includes('sl-on')).length, 1);
  assert.equal(hh.byClass('sl-shelf-count')[0] ? textOf(hh.byClass('sl-shelf-count')[0]) : '', '已经摆出来 1 件架子最多摆六件；点下面的按钮摆出或收回');
  assertClean(hh, '物件架初始');

  // 摆出旧车票
  const ticketBtn = hh.byAttr('data-sl-shelf', 'ticket')[0];
  assert.equal(textOf(ticketBtn), '摆出来');
  await hh.click(ticketBtn);
  assert.deepEqual(hh.state.calls[0], { path: '/life/shelf', body: { id: 'ticket' } });
  assert.equal(hh.byClass('sl-shelf-item').length, 2);
  assert.equal(textOf(hh.byAttr('data-sl-shelf', 'ticket')[0]), '收回');
  assert.ok(hh.text().includes('摆到架子上了。'));
  assert.ok(hh.text().includes('在架上'));
  assertClean(hh, '物件架摆出后');

  // 收回小贝壳
  const shellBtn = hh.byAttr('data-sl-shelf', 'shell')[0];
  assert.equal(textOf(shellBtn), '收回');
  await hh.click(shellBtn);
  assert.deepEqual(hh.state.calls[1], { path: '/life/shelf', body: { id: 'shell' } });
  assert.equal(hh.byClass('sl-shelf-item').length, 1);
  assert.equal(textOf(hh.byAttr('data-sl-shelf', 'shell')[0]), '摆出来');
  assert.ok(hh.text().includes('收回抽屉里了。'));
  assertClean(hh, '物件架收回后');

  // 服务端说满了：保留旧状态 + 错误反馈
  server.failNext('full');
  await hh.click(hh.byAttr('data-sl-shelf', 'coin')[0]);
  assert.deepEqual(hh.state.calls[2], { path: '/life/shelf', body: { id: 'coin' } });
  assert.ok(hh.text().includes('架子最多摆六件，先收回一件吧。'));
  assert.ok(hh.state.toasts.includes('架子最多摆六件，先收回一件吧。'));
  assert.equal(hh.byClass('sl-shelf-item').length, 1, '失败后架子保持旧状态');
  assert.equal(textOf(hh.byAttr('data-sl-shelf', 'coin')[0]), '摆出来');
  assertClean(hh, '物件架服务端满');

  // 满六件时本地拦截：不发请求
  const seven = Array.from({ length: 7 }, (_, i) => makeKeepsake({ id: 'k' + i, name: '物件' + i, placed: i < 6 }));
  const fullBase = makeHome({ keepsakes: seven, shelf: seven.slice(0, 6).map((k) => ({ id: k.id, name: k.name, image: '', fromCity: k.fromCity, note: k.note })) });
  const hh2 = makeAwayHarness(homeSnap(fullBase), makeShelfServer(fullBase).fn);
  hh2.paint();
  await hh2.click(hh2.oneAttr('data-sl-tab', 'shelf'));
  assert.equal(hh2.byClass('sl-shelf-item').length, 6);
  await hh2.click(hh2.byAttr('data-sl-shelf', 'k6')[0]);
  assert.equal(hh2.state.calls.length, 0, '满六件时本地先拦，不发 /life/shelf');
  assert.ok(hh2.text().includes('架子最多摆六件，先收回一件吧。'));
  assert.equal(hh2.byClass('sl-shelf-item').length, 6);
  assertClean(hh2, '物件架满六件');
});

test('渲染 · 缺失与不完整 secondLife：旧服务端没有该字段也安全，不抛错、不发请求', async () => {
  for (const st of [{ phase: 'idle' }, { phase: 'idle', secondLife: null }, { phase: 'idle', secondLife: 'broken' }, { phase: 'idle', secondLife: [] }]) {
    const hh = makeAwayHarness(st, null);
    assert.doesNotThrow(() => hh.paint());
    const text = hh.text();
    assert.ok(text.includes('把想让它带上的东西放在门口。它什么时候走，由它决定。'), '缺失数据时也保留轻提示');
    assert.ok(text.includes('手账还没翻开'));
    assert.equal(hh.byClass('sl-tabs').length, 0, '没有投影时不渲染会发空请求的页签');
    assert.equal(hh.buttons().length, 0);
    assert.equal(hh.state.calls.length, 0);
    assertClean(hh, '缺失 secondLife ' + JSON.stringify(st));
  }

  // 字段残缺：仍能渲染一个安静的 home，不崩、不发请求
  const partial = makeAwayHarness({ phase: 'idle', secondLife: {} }, null);
  assert.doesNotThrow(() => partial.paint());
  assert.equal(partial.one('sl-root').props['data-sl-scene'], 'home');
  assert.ok(partial.text().includes('它在家'));
  assert.ok(partial.text().includes('门口还没有能放的东西'));
  assert.equal(partial.byClass('sl-offer').length, 0);
  assert.equal(partial.byClass('sl-slot').length, 2);
  assert.equal(partial.state.calls.length, 0);
  assertClean(partial, '空 secondLife 对象');

  // 各种脏字段：不崩；坏数组被过滤；缺字段走兜底
  const dirtySl = {
    status: 'home',
    basket: [null, 'x', { key: '' }, { key: 'food:apple', name: 5 }],
    offerings: [null, 3, { key: 'food:apple' }, { key: 'keepsake:ticket', kind: 'keepsake', name: '旧车票' }],
    returns: [null, 7, { id: 'r1', seen: false, title: 5, note: '它留了一张便条。', noteSource: 'template' }],
    latestReturn: { id: 'r1', seen: false, title: 5 },
    keepsakes: [null, { id: 'ticket' }],
    shelf: 'bad',
    visited: [{ id: 'a', x: 'bad' }, null],
    awayInfo: { postcard: 'x' },
    notice: { text: 5 },
    unseenReturns: 'bad',
  };
  const dirty = makeAwayHarness({ phase: 'idle', secondLife: dirtySl }, null);
  assert.doesNotThrow(() => dirty.paint());
  assert.equal(dirty.one('sl-root').props['data-sl-scene'], 'return', '有未拆的 r1 → 先给包裹');
  assert.ok(dirty.text().includes('它回来了'));
  assert.ok(dirty.text().includes('拆开看看'));
  assertClean(dirty, '脏 secondLife');
});

test('渲染 · 页签切换与门口链接：任意页都保留轻提示，且不触发写请求', async () => {
  const ret = makeReturn({ seen: true });
  const initial = makeHome({
    latestReturn: ret, returns: [ret], unseenReturns: 0,
    keepsakes: [makeKeepsake({ id: 'ticket', placed: false })], shelf: [],
  });
  const hh = makeAwayHarness(homeSnap(initial), null);
  hh.paint();
  assert.equal(hh.one('sl-root').props['data-sl-scene'], 'home');
  // 首屏→记忆（从门口链接）
  await hh.click(buttonByText(hh.tree(), '翻翻记忆相册 →'));
  assert.equal(hh.byClass('sl-album-card').length, 1);
  assert.ok(hh.text().includes('把想让它带上的东西放在门口。它什么时候走，由它决定。'), '记忆页也要有轻提示');
  assertClean(hh, '链接进记忆');
  // 记忆→物件架（链接在门口页，回门口再点）
  await hh.click(hh.oneAttr('data-sl-tab', 'door'));
  assert.equal(hh.one('sl-root').props['data-sl-scene'], 'home');
  await hh.click(buttonByText(hh.tree(), '看看物件架 →'));
  assert.ok(hh.text().includes('物件架'));
  assert.equal(hh.byClass('sl-keep').length, 1);
  assert.ok(hh.text().includes('把想让它带上的东西放在门口。它什么时候走，由它决定。'), '物件架页也要有轻提示');
  assertClean(hh, '链接进物件架');
  // 页签切回门口
  await hh.click(hh.oneAttr('data-sl-tab', 'door'));
  assert.equal(hh.one('sl-root').props['data-sl-scene'], 'home');
  assert.equal(hh.state.calls.length, 0, '纯浏览不发写请求');
  assert.equal(hh.state.toasts.length, 0);
});

test('渲染 · 视觉结构：关键元素都在（胶带/邮票/明信片/包裹/照片/印章/纸签）且 class 全覆盖 CSS', async () => {
  // 收集各主要状态的 class，最终确认每个都用到了 CSS 里有定义的 sl- 规则。
  const homeHh = makeAwayHarness(homeSnap(makeHome()), null);
  homeHh.paint();
  assertClean(homeHh, '覆盖-home');
  assert.equal(homeHh.byClass('sl-tape').length, 0, 'home 的便签用 .sl-note:before 做胶带，不重复塞 .sl-tape');

  const awayHh = makeAwayHarness(homeSnap(makeAway()), null);
  awayHh.paint();
  assert.equal(awayHh.byClass('sl-envelope').length, 1);
  assert.equal(awayHh.byClass('sl-env-stamp').length, 1, '信封有邮票');
  assert.equal(awayHh.byClass('sl-env-postmark').length, 1, '信封有邮戳');
  assert.equal(awayHh.byClass('sl-env-flap').length, 1);
  assertClean(awayHh, '覆盖-away');

  const ret = makeReturn();
  const initial = makeHome({
    latestReturn: ret, returns: [ret], unseenReturns: 1,
    keepsakes: [makeKeepsake({ id: 'ticket', placed: false })], shelf: [],
  });
  const retHh = makeAwayHarness(homeSnap(initial), makeReturnServer(initial).fn);
  retHh.paint();
  assert.equal(retHh.byClass('sl-parcel').length, 1);
  assert.equal(retHh.byClass('sl-parcel-box').length, 1, '包裹盒');
  assert.equal(retHh.byClass('sl-parcel-tag').length, 1, '包裹纸签');
  assert.equal(retHh.byClass('sl-parcel-box-mark').length, 1);
  assertClean(retHh, '覆盖-parcel');

  // 触发拆包以收集 story 的 class
  await retHh.click(retHh.oneAttr('data-sl-action', 'unpack'));
  assertClean(retHh, '覆盖-story');
  assert.equal(retHh.byClass('sl-photo').length, 1);
  assert.equal(retHh.byClass('sl-photo-img').length, 1);
  assert.equal(retHh.byClass('sl-note-paper').length, 1);
  assert.ok(retHh.byClass('sl-tape').length >= 2, '照片与便条各有胶带');
  assert.equal(retHh.byClass('sl-story-grid').length, 1);

  // 相册 / 地图 / 物件架的 class：再补一次完整收集
  const seenRet = makeReturn({ seen: true });
  const full = makeHome({
    latestReturn: seenRet, returns: [seenRet], unseenReturns: 0,
    keepsakes: [makeKeepsake({ id: 'ticket' }), makeKeepsake({ id: 'shell', placed: true })],
  });
  const fullHh = makeAwayHarness(homeSnap(full), null);
  fullHh.paint();
  assertClean(fullHh, '覆盖-home-links');
  await fullHh.click(fullHh.oneAttr('data-sl-tab', 'memory'));
  assertClean(fullHh, '覆盖-album');
  await fullHh.click(fullHh.oneAttr('data-sl-return', 'ret-lisbon'));
  assertClean(fullHh, '覆盖-album-story');
  await fullHh.click(buttonByText(fullHh.tree(), '← 回到相册'));
  await fullHh.click(fullHh.oneAttr('data-sl-tab', 'map'));
  assertClean(fullHh, '覆盖-map');
  await fullHh.click(fullHh.oneAttr('data-sl-tab', 'shelf'));
  assertClean(fullHh, '覆盖-shelf');

  // 每个渲染出来的 sl- class 都要在组装后的 CSS 里有规则
  const css = vm.runInNewContext(SRC_30 + '\n' + SRC_31 + '\n;PANEL_CSS;', { console }, { filename: 'css-combined' });
  const missing = [...ALL_CLASSES].filter((cls) => !css.includes('.' + cls));
  assert.deepEqual(missing, [], '渲染用到但 CSS 没定义的 class：' + missing.join(', '));
  assert.ok(ALL_CLASSES.size > 70, '覆盖的 sl- class 数量应足够多，实际 ' + ALL_CLASSES.size);
});
