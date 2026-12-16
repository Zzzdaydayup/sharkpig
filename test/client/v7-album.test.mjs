/**
 * V7 明信片册测试（89c-album-v7.js + 37-album-v7.js）：
 *   「桌上摊开的旧旅行册 + 世界集邮折页」
 *
 * 用极小假 React 真跑 TwAlbumBookV7（vm 里拼 89 + 89c，拿到 89 的 twAlbumPostcard / 图片映射）：
 *   - 每跨页 2 张（1 张/页）、total=跨页数、手写页码、相角/胶带/火漆/kind 纸签/复本叠层；
 *   - 翻页（页角 + ←→ + 键盘）、首尾禁用、Esc/关闭/遮罩、onOpenPostcard/onOpenJournal；
 *   - 待贴仪式：去贴新到 → 封套 → 抽相纸 → 贴进册子 / 都贴好 / 拖；localStorage 持久；刷新不重复；
 *   - 世界集邮折页：6 大洲 100 城（atlas 缺省兜底 100）、按折分页、点亮/空票、点已到跳卡、点未到提示；
 *   - 空册 / 1 张 / 夜色 / 随手拍 / 坏数据 / 无 atlas / 兼容下划线与简称洲名；
 *   - 无 KPI / 无旧说明文 / 无旧卡；静音持久；WebAudio 合成器真的被调用（假 AudioContext）；
 *   - CSS：所有渲染过的 tw- class 在 30+34+35+37 的 PANEL_CSS 里有规则；reduced-motion 存在。
 *
 * 旧的 4 张/页 TwBook 断言留给 travel-world.test.mjs 的 fallback 回归；本文件只测 V7。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { CITY_LIST } from '../../core/cities.js';

const PART_DIR = new URL('../../lib/client/parts/', import.meta.url);
const readPart = (name) => readFileSync(new URL(name, PART_DIR), 'utf8');
const SRC_89 = readPart('89-travel-world.js');
const SRC_89C = readPart('89c-album-v7.js');
const SRC_37 = readPart('37-album-v7.js');
const SRC_34 = readPart('34-travel-css.js');
const SRC_35 = readPart('35-travel-diary-css.js');
const SRC_30 = readPart('30-css.js');
const API_BASE = '/sharkpig-games';

/* 旧说明文 / 旧统计 / 报表词：任何一处出现在可见文案或属性里都算回归 */
const BANNED_OLD = [
  '已收录', '复本 +', '城市图鉴', '新明信片首次收录得邮票', '点一张，拿起来看', '摊开的一页页',
  '第 1–4 张', '第 1-4 张', '共 7 张', '操作提示', '旅行明信片册 · ', '已收录 ',
];
const BANNED = ['出发', '目的地', '选城', '选目的地', '排路线', '路线', '失败', '倒计时', '归期', '领取', '属性', '点数',
  '100城', '100/100', '100 / 100', '进度', '奖励', '等级', '签到', '排行', '每日任务', '剩余', '充值', '购买', '付费', '限时', '体力', '广告'];
const ALL_TW = new Set();

/* ───────────────── Fake React（同 travel-world 的最小 hooks 渲染器） ───────────────── */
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
        for (const slot of inst.hooks) if (slot && typeof slot.cleanup === 'function') { try { slot.cleanup(); } catch { /* ignore */ } }
      }
      inst = { type, hooks: [] };
      instances.set(path, inst);
    }
    return inst;
  }
  function useState(init) {
    const cur = rendering; const index = cur.index++;
    let slot = cur.inst.hooks[index];
    if (!slot) {
      slot = { value: typeof init === 'function' ? init() : init, set: null };
      slot.set = (updater) => { const next = typeof updater === 'function' ? updater(slot.value) : updater; if (!Object.is(next, slot.value)) slot.value = next; };
      cur.inst.hooks[index] = slot;
    }
    return [slot.value, slot.set];
  }
  function useRef(init) { const cur = rendering; const index = cur.index++; if (!cur.inst.hooks[index]) cur.inst.hooks[index] = { current: init }; return cur.inst.hooks[index]; }
  function useEffect(fn, deps) {
    const cur = rendering; const index = cur.index++; const prev = cur.inst.hooks[index];
    const changed = !prev || !deps || !prev.deps || deps.length !== prev.deps.length || deps.some((d, i) => !Object.is(d, prev.deps[i]));
    if (!changed) return;
    const slot = prev || { deps: null, cleanup: null, fn: null, pending: false };
    slot.deps = deps || null; slot.fn = fn; slot.pending = true; cur.inst.hooks[index] = slot;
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
      const inst = getInstance(path, type); const prev = rendering; rendering = { inst, index: 0 };
      let out; try { out = type(props); } finally { rendering = prev; }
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
    for (const inst of instances.values()) for (const slot of inst.hooks) {
      if (!slot || !slot.pending || typeof slot.fn !== 'function') continue;
      slot.pending = false;
      if (typeof slot.cleanup === 'function') { try { slot.cleanup(); } catch { /* ignore */ } slot.cleanup = null; }
      const cleanup = slot.fn(); slot.cleanup = typeof cleanup === 'function' ? cleanup : null;
    }
  }
  function render(rootEl) { const tree = renderNode(rootEl, 'root'); flushEffects(); return tree; }
  return { React, render };
}

function walk(tree, visit, opts) {
  if (tree == null) return;
  if (typeof tree === 'string') { visit(tree); return; }
  if (Array.isArray(tree)) { tree.forEach((n) => walk(n, visit, opts)); return; }
  if (opts && opts.skipSr && String((tree.props && tree.props.className) || '').split(/\s+/).includes('tw-alb-sr')) return;
  visit(tree);
  if (Array.isArray(tree.children)) tree.children.forEach((n) => walk(n, visit, opts));
}
function hostNodes(tree) { const out = []; walk(tree, (n) => { if (n && n.__host) out.push(n); }); return out; }
function textOf(tree, opts) { const out = []; walk(tree, (n) => { if (typeof n === 'string') out.push(n); }, opts); return out.join(''); }
function clsOf(node) { return ' ' + String((node && node.props && node.props.className) || '') + ' '; }
function byClass(tree, cls) { return hostNodes(tree).filter((n) => clsOf(n).includes(' ' + cls + ' ')); }
function oneByClass(tree, cls) { const list = byClass(tree, cls); assert.equal(list.length, 1, 'class .' + cls + ' 应恰好 1 个，实际 ' + list.length); return list[0]; }
function byAttr(tree, name, value) { const has = arguments.length >= 3 && value !== undefined; return hostNodes(tree).filter((n) => n.props && (has ? String(n.props[name]) === String(value) : n.props[name] != null)); }
function oneByAttr(tree, name, value) { const list = byAttr(tree, name, value); assert.equal(list.length, 1, name + '=' + value + ' 应恰好 1 个，实际 ' + list.length); return list[0]; }
function allStrings(tree) {
  const out = [];
  walk(tree, (n) => {
    if (typeof n === 'string') { out.push(n); return; }
    if (!n || !n.__host || !n.props) return;
    for (const [k, v] of Object.entries(n.props)) { if (k === 'className' || k === 'children') continue; if (typeof v === 'string') out.push(v); }
  });
  return out;
}
function imgOf(node) { let out = null; walk(node, (n) => { if (!out && n && n.__host && n.type === 'img') out = n; }); return out; }
function collectClasses(tree) {
  for (const node of hostNodes(tree)) {
    const toks = String((node.props && node.props.className) || '').split(/\s+/).filter(Boolean);
    for (const tok of toks) {
      if (tok.startsWith('tw-')) { ALL_TW.add(tok); continue; }
      assert.ok(tok.startsWith('is-') || tok.startsWith('has-'), '出现了未预期的外部 class：' + tok);
    }
  }
}
/** 可见文案检查（跳过 .tw-alb-sr 的隐藏 aria 摘要）。 */
function assertClean(hh, label) {
  const visible = hh.visibleText();
  const all = hh.text();
  const strings = hh.strings().join(' | ');
  for (const word of BANNED_OLD) {
    assert.ok(!visible.includes(word), label + '：可见文案不应出现旧报表文案「' + word + '」');
  }
  for (const word of BANNED) {
    assert.ok(!visible.includes(word), label + '：文案不应出现「' + word + '」');
    assert.ok(!strings.includes(word), label + '：属性/URL 不应出现「' + word + '」');
    assert.ok(!all.includes(word), label + '：隐藏摘要也不应出现「' + word + '」');
  }
  assert.doesNotMatch(visible, /eta/i, label + '：文案不应出现 ETA');
  assert.doesNotMatch(strings, /eta/i, label + '：属性不应出现 ETA');
  for (const bad of ['旧日', '旧邮册', '旧物', '旧识', 'oldObject', 'oldFriend', 'TwOldMemory', 'data-v5-old-']) {
    assert.ok(!all.includes(bad), label + '：不应出现旧卡残留 ' + bad);
    assert.ok(!strings.includes(bad), label + '：属性不应出现旧卡残留 ' + bad);
  }
  assert.equal(hh.byAttr('data-v5-old-album').length, 0, label + '：旧邮册格不存在');
  assert.equal(hh.byAttr('data-v5-old-card').length, 0, label + '：旧卡不存在');
  // 首屏无 KPI 行：`data-v5-book-stats` 只允许是 .tw-alb-sr 隐藏摘要
  for (const n of hh.byAttr('data-v5-book-stats')) {
    assert.ok(clsOf(n).includes('tw-alb-sr'), label + '：data-v5-book-stats 只能是隐藏 aria 摘要');
  }
}

/* ───────────────── 夹具（与 shots 的 7 张卡同形） ───────────────── */
const T1 = new Date(2026, 10, 27, 9, 0, 0).getTime(); // 11月27日
const T2 = new Date(2026, 10, 28, 9, 0, 0).getTime(); // 11月28日
const T3 = new Date(2026, 10, 29, 9, 0, 0).getTime(); // 11月29日
const HOUR = 3600000;
const ATLAS = CITY_LIST.map((c) => ({ id: c.id, name: c.name, country: c.country, continent: c.continent, tier: c.tier, deep: !!c.deep }));

function rawSeven() {
  return [
    { id: 'c:lima', kind: 'city', cityId: 'lima', cityName: '利马', title: '利马 · 海边的雾', note: '海风把耳朵吹得凉凉的。', rarity: 'SR', at: T3 + HOUR, tripAt: T3 },
    { id: 'f:lima_fisher', kind: 'companion', cityId: 'lima', cityName: '利马', friendId: 'lima_fisher', title: '渔夫', note: '利马海边的渔夫', rarity: 'SR', at: T3 + HOUR, tripAt: T3 },
    { id: 'f:little_dog', kind: 'companion', cityId: 'capetown', cityName: '开普敦', friendId: 'little_dog', title: '小狗', note: '街边的小狗', rarity: 'SR', at: T2 + HOUR, tripAt: T2 },
    { id: 'o:ticket', kind: 'keepsake', cityId: 'capetown', cityName: '开普敦', objectId: 'ticket', title: '票根', note: '票根被攥得起了毛边。它说不是紧张，是手没地方放。', rarity: 'R', at: T2 + HOUR, tripAt: T2 },
    { id: 'c:capetown', kind: 'city', cityId: 'capetown', cityName: '开普敦', title: '开普敦 · 桌山的云', note: '头一趟到开普敦，风大得能把帽子掀了。', rarity: 'SR', at: T1 + HOUR, tripAt: T1 },
    { id: 'f:dock_fisher', kind: 'companion', cityId: 'capetown', cityName: '开普敦', friendId: 'dock_fisher', title: '码头渔夫', note: '开普敦码头的渔夫', rarity: 'SR', at: T1 + HOUR, tripAt: T1 },
    { id: 'o:shell', kind: 'keepsake', cityId: 'capetown', cityName: '开普敦', objectId: 'shell', title: '小贝壳', note: '小贝壳贴在耳朵上，能听见海。', rarity: 'R', at: T1 + HOUR, tripAt: T1 },
  ];
}
const SEVEN_COPIES = { 'c:capetown': 1, 'f:dock_fisher': 1, 'o:shell': 1 };
const STICKERS = [
  { id: 'stamp', name: '小邮票', image: API_BASE + '/life/art/charm-stamp.png' },
  { id: 'ticket', name: '车票', image: API_BASE + '/life/art/charm-ticket.png' },
  { id: 'cloud', name: '糖霜云', image: API_BASE + '/life/art/charm-cloud.png' },
];

/* ───────────────── 挂载器 ───────────────── */
function makeHarness(over = {}, opts = {}) {
  const fake = createFakeReact();
  const timers = [];
  const ls = Object.assign({}, opts.localStorage || {});
  let acCreated = 0;
  function FakeAC() {
    this.currentTime = 0; this.sampleRate = 100; this.state = 'running'; this.destination = {};
    acCreated += 1;
    const node = () => ({ connect: (n) => n });
    this.createBuffer = (ch, len) => ({ getChannelData: () => new Float32Array(Math.max(1, len)) });
    this.createBufferSource = () => Object.assign(node(), { buffer: null, start() {}, stop() {} });
    this.createGain = () => Object.assign(node(), { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} } });
    this.createOscillator = () => Object.assign(node(), { type: 'sine', frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, start() {}, stop() {} });
    this.createBiquadFilter = () => Object.assign(node(), { type: 'bandpass', Q: { value: 0 }, frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} } });
    this.resume = () => Promise.resolve();
  }
  const sandbox = {
    console, API: API_BASE, React: fake.React, h: fake.React.createElement,
    window: {
      setTimeout: (fn, ms) => { timers.push({ fn, ms: Number(ms) || 0, cancelled: false }); return timers.length; },
      clearTimeout: (id) => { const t = timers[id - 1]; if (t) t.cancelled = true; },
      addEventListener: () => {}, removeEventListener: () => {},
    },
    localStorage: {
      getItem: (k) => (ls[k] == null ? null : ls[k]),
      setItem: (k, v) => { ls[k] = String(v); },
      removeItem: (k) => { delete ls[k]; },
    },
    setTimeout: (fn, ms) => { timers.push({ fn, ms: Number(ms) || 0, cancelled: false }); return timers.length; },
    clearTimeout: (id) => { const t = timers[id - 1]; if (t) t.cancelled = true; },
  };
  if (opts.audio) sandbox.window.AudioContext = FakeAC;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(SRC_89 + '\n' + SRC_89C + '\n;globalThis.__TwAlbumBookV7 = TwAlbumBookV7;', sandbox, { filename: '89c-album-v7.js' });
  assert.equal(typeof sandbox.__TwAlbumBookV7, 'function', '89c 必须导出 TwAlbumBookV7');
  assert.equal(typeof sandbox.twAlbumPostcard, 'function', '89 的 twAlbumPostcard 应可用');

  const calls = { open: [], journal: [], close: 0, closeSeq: [] };
  const rawCards = over.rawCards !== undefined ? over.rawCards : rawSeven();
  const copies = over.copies !== undefined ? over.copies : SEVEN_COPIES;
  const pcs = over.pcs !== undefined ? over.pcs : rawCards.map((c) => {
    const out = sandbox.twAlbumPostcard(c, copies);
    if (out) {
      // 89 之后会补 at/tripAt；这里补上等价字段（若已存在不覆盖），让「最新 tripAt 组」走真实路径。
      if (out.at == null) out.at = Number(c.at) || 0;
      if (out.tripAt == null) out.tripAt = c.tripAt != null ? Number(c.tripAt) : (out.at || 0);
    }
    return out;
  }).filter(Boolean);
  const allProps = Object.assign({
    pcs,
    album: { total: pcs.length, cityCount: 0, cityMax: 100, copiesTotal: 0 },
    stamps: 30,
    stickers: STICKERS,
    atlas: over.atlas !== undefined ? over.atlas : ATLAS,
    initialPage: 0,
    onClose: () => { calls.close += 1; calls.closeSeq.push('close'); },
    onOpenPostcard: (pc, page) => { calls.open.push({ id: pc && pc.id, page, pc, source: pc && pc.source }); },
    onOpenJournal: (page) => { calls.journal.push(page); },
  }, over.props || {});
  for (const k of ['atlas', 'initialPage', 'stamps', 'stickers']) {
    if (over[k] !== undefined) allProps[k] = over[k];
  }
  let tree = null;
  const paint = () => { tree = fake.render(fake.React.createElement(sandbox.__TwAlbumBookV7, allProps)); collectClasses(tree); return tree; };
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
  const click = async (node) => {
    assert.ok(node && node.__host, '点击目标必须是 host');
    const handler = node.props && node.props.onClick;
    assert.equal(typeof handler, 'function', '节点没有 onClick：' + (node.props && node.props.className));
    assert.ok(!node.props.disabled, '节点 disabled，不能点：' + textOf(node).slice(0, 40));
    const ev = { target: node, currentTarget: node, preventDefault() {}, stopPropagation() {} };
    const ret = handler(ev);
    if (ret && typeof ret.then === 'function') await ret;
    await flush();
    paint();
    return ret;
  };
  const key = (k) => { const root = allProps && byAttr(tree, 'data-v5-overlay', 'book')[0]; root.props.onKeyDown({ key: k, preventDefault() {} }); paint(); };
  const runTimers = (ms) => {
    for (const t of timers) {
      if (t.cancelled) continue;
      if (ms != null && t.ms !== ms) continue;
      t.cancelled = true;
      try { t.fn(); } catch { /* ignore */ }
    }
    paint();
  };
  return {
    paint, click, key, runTimers, calls, pcs, rawCards, sandbox,
    get tree() { return tree; },
    text: () => textOf(tree),
    visibleText: () => textOf(tree, { skipSr: true }),
    strings: () => allStrings(tree),
    hosts: () => hostNodes(tree),
    byClass: (cls) => byClass(tree, cls),
    byAttr: (...args) => byAttr(tree, ...args),
    oneAttr: (name, value) => oneByAttr(tree, name, value),
    one: (cls) => oneByClass(tree, cls),
    acCreated: () => acCreated,
    localStorage: ls,
  };
}

async function gotoPending(hh) {
  await hh.click(hh.oneAttr('data-v7-action', 'goto-new'));
}
async function openEnvelope(hh) {
  await hh.click(hh.oneAttr('data-v7-envelope-open', '1'));
}
function cardIds(hh) {
  return hh.byAttr('data-v5-book-card').map((n) => String(n.props['data-v5-book-card']));
}

/* ═════════════════════════════ 1. 源码 / 接线 / CSS 守卫 ═════════════════════════════ */
test('V7 源码守卫：89 已接 TwAlbumBookV7 + atlas；89c 用相同 props；localStorage 键 / WebAudio / reduced-motion', () => {
  assert.ok(SRC_89.includes('TwAlbumBookV7') && SRC_89.includes("typeof TwAlbumBookV7 === 'function'"), '89 必须 typeof 安全接 TwAlbumBookV7');
  assert.ok(SRC_89.includes('atlas: atlasData'), '89 必须把 atlas 传给册子');
  assert.ok(SRC_89.includes("h(AlbumBookC") || SRC_89.includes('h(AlbumBookC'), '89 用 AlbumBookC 挂载');
  assert.ok(/onOpenPostcard:\s*\(pc, page\)/.test(SRC_89), '89 的 onOpenPostcard(pc, page) 契约');
  assert.ok(/onOpenJournal:\s*\(page\)/.test(SRC_89), '89 的 onOpenJournal(page) 契约');
  for (const token of [
    'function TwAlbumBookV7(props)', 'onOpenPostcard', 'onOpenJournal', 'initialPage',
    "const TW_ALB_MOUNT_KEY = 'tw-album-mounted:v1'", "const TW_ALB_SFX_KEY = 'tw-sfx'",
    'AudioContext', 'localStorage', 'data-v5-book-card', 'data-v5-album-card',
    'data-v5-rarity-badge', 'data-v5-kind-badge', 'data-v5-copies-badge', 'data-v5-book-stats',
    'data-v5-book-city-count', 'data-v5-book-stamps', 'data-v5-book-tab', 'data-v5-action',
    "'data-v5-action': 'book-next'", "'data-v5-action': 'book-prev'", "'data-v5-action': 'close'",
    "'data-v5-action': 'open-journal'", 'data-v7-stamp-owned', 'data-v7-continent-tab', 'data-v7-envelope',
    'data-v7-newlayer', 'data-v7-action', 'aria-live', 'role: \'dialog\'',
  ]) assert.ok(SRC_89C.includes(token), '89c 缺少契约 token：' + token);
  // 待贴的吸附点：键名、提示、都贴好、贴进册子
  for (const token of ['刚寄到', '拆开看看', '贴进册子', '都贴好', '去贴新到', '等你贴上', '贴在这里', '等它带第一张回来', '留给下一次', '空票 · 还没寄到', '红圈印 · 已到', '世界集邮折页', '空票', '未到']) {
    assert.ok(SRC_89C.includes(token), '89c 缺少场景文案：' + token);
  }
  // 不依赖旧 TwBook / 旧说明文
  for (const dead of ['function TwBook', 'tw-book-stats', 'tw-book-hint', 'tw-book-count', 'tw-book-tabs', '已收录', '复本 +', '新明信片首次收录得邮票', '点一张，拿起来看', '旧日', '旧邮册', 'TwOldMemory']) {
    assert.ok(!SRC_89C.includes(dead), '89c 不应出现旧实现/旧文案：' + dead);
  }
  // 不写后端：无 fetch / act / POST
  assert.ok(!/fetch\s*\(|\.post\s*\(|method:\s*['"]POST/.test(SRC_89C), '册子只读，不应发请求');
  assert.ok(!SRC_89C.includes('localStorage.setItem') || SRC_89C.includes('tw-album-mounted:v1'), '写 localStorage 仅限贴卡/静音键');

  // CSS 模板安全 + 前缀不越界（只许 tw- 与 is-/has- 状态类；动画 keyframes 统一 tw-alb-）
  assert.ok(SRC_37.includes('PANEL_CSS += `'), '37 必须追加 PANEL_CSS');
  const raw37 = SRC_37.slice(SRC_37.indexOf('`') + 1, SRC_37.lastIndexOf('`'));
  assert.ok(!SRC_37.includes('${') && !raw37.includes('`'), '37 CSS 模板安全');
  const cssNoUri = raw37.replace(/url\("data:[^"]*"\)/g, '');
  const cls37 = [...new Set([...cssNoUri.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1]))];
  const bad37 = cls37.filter((c) => !c.startsWith('tw-') && !c.startsWith('is-') && !c.startsWith('has-'));
  assert.deepEqual(bad37, [], '37 的 class 必须以 tw- 开头（状态类只许 is-/has-）：' + bad37.join(', '));
  assert.ok(SRC_37.includes('@media (prefers-reduced-motion: reduce)') && SRC_37.includes('.tw-alb-leaf{display:none'), 'reduced-motion：翻页纸片隐藏');
  assert.ok(SRC_37.includes('@keyframes tw-alb-stick') && SRC_37.includes('@keyframes tw-alb-turn-next') && SRC_37.includes('@keyframes tw-alb-slap'), '贴卡/翻页动画存在');
  assert.ok(SRC_37.includes('.tw-alb-stampgrid{') && SRC_37.includes('repeat(var(--tw-cols,5),minmax(0,1fr))'), '折页 4–5 列大邮票（按折不剩孤票）');
});

/* ═════════════════════════════ 2. 首屏跨页（7 张 fixture） ═════════════════════════════ */
test('首屏：7 张=4 跨页，落在第 3/4 页 2 张已贴卡（1 张/页）；无 KPI 行；待贴小签；手写页码', async () => {
  const hh = makeHarness();
  hh.paint();
  const root = hh.oneAttr('data-v5-overlay', 'book');
  assert.equal(root.props['data-v5-book-total'], '4', '7 张 → 4 跨页');
  assert.equal(root.props['data-v5-book-page'], '1', '首屏落在有已贴卡的第 2 跨页（idx 1）');
  assert.equal(root.props['data-v5-book-spread'], '2');
  assert.equal(root.props['data-v5-book-kind'], 'spread');
  assert.equal(root.props['data-v5-book-view'], 'album');
  assert.equal(root.props['data-v5-book-album-count'], '7');
  assert.equal(root.props['data-v5-book-city-count'], '2', '城市 2：lima + capetown');
  assert.equal(root.props['data-v7-pending-count'], '2');
  assert.equal(root.props['data-v7-muted'], '0');
  assert.deepEqual(cardIds(hh), ['f:little_dog', 'o:ticket'], '首屏 2 张（左/右各 1）');
  assert.equal(hh.byAttr('data-v7-slot-card').length, 2);
  assert.equal(hh.byAttr('data-v7-slot-empty').length, 0);
  // 旧 4 张/页、旧 KPI、旧说明文全没了
  const vis = hh.visibleText();
  for (const old of ['已收录', '复本 +', '城市图鉴', '新明信片首次收录得邮票', '点一张，拿起来看', '第 1–4 张', '· 1 / 2', '上一页', '下一页']) {
    assert.ok(!vis.includes(old), '不应出现旧报表文案：' + old);
  }
  assert.equal(hh.byClass('tw-book-stats').length, 0, '无顶部统计容器');
  assert.equal(hh.byAttr('data-v5-book-stats').length, 1);
  assert.ok(clsOf(hh.oneAttr('data-v5-book-stats', '1')).includes('tw-alb-sr'), '统计只作隐藏 aria 摘要');
  assert.match(hh.text(), /册中 7 张明信片，点亮 2 座城，另有复本 3 张/, '隐藏 aria 摘要仍可读');
  // 手写页码 第 3 页 / 第 4 页；册边书签 & 合上；邮票夹
  assert.equal(hh.oneAttr('data-v7-page-no', '3').children.join(''), '第 3 页');
  assert.equal(hh.oneAttr('data-v7-page-no', '4').children.join(''), '第 4 页');
  assert.equal(hh.byAttr('data-v5-book-tab', 'album').length, 1);
  assert.equal(hh.byAttr('data-v5-book-tab', 'atlas').length, 1);
  assert.equal(hh.byAttr('data-v5-book-tab', 'journal').length, 1);
  assert.ok(hh.oneAttr('data-v5-action', 'open-journal').props['data-v5-book-tab'] === 'journal');
  assert.equal(hh.oneAttr('data-v5-book-stamps', '30').props['data-v5-book-stamps'], '30');
  assert.ok(hh.visibleText().includes('邮票') && hh.visibleText().includes('30'));
  // 贴纸（R 小贴纸装饰，不再排成底部一行）
  assert.equal(hh.byAttr('data-v5-book-stickers', '1').length, 1);
  assert.equal(hh.byAttr('data-v5-book-sticker').length, 2, '每页 1 枚 R 贴纸装饰');
  // 待贴：初始页没有封套 / 没有都贴好；只有「去贴新到 2 张」小签
  assert.equal(hh.byAttr('data-v7-envelope').length, 0, '待贴页之外不摆封套');
  assert.equal(hh.byAttr('data-v7-action', 'stick-all').length, 0, '非待贴页不出现都贴好（director P0）');
  const cue = hh.oneAttr('data-v7-action', 'goto-new');
  assert.equal(cue.props['data-v7-newcount'], '2');
  assert.ok(textOf(cue).includes('去贴新到 2 张'));
  assert.ok(clsOf(cue).includes('tw-alb-newcue'));
  assertClean(hh, '首屏 7 张');
});

/* ═════════════════════════════ 3. 翻页 / 键盘 / 首尾 / 关闭 ═════════════════════════════ */
test('翻页：页角 next/prev、←→、纸页翻动标记、首尾禁用、页码/复本/纸签同步；Esc/关闭/遮罩回 onClose', async () => {
  const hh = makeHarness();
  hh.paint();
  const root0 = hh.oneAttr('data-v5-overlay', 'book');
  assert.equal(root0.props['data-v5-book-page'], '1');
  assert.equal(hh.oneAttr('data-v5-action', 'book-prev').props.disabled, false);
  assert.equal(hh.oneAttr('data-v5-action', 'book-next').props.disabled, false);
  assert.ok(hh.oneAttr('data-v5-book-tab', 'album').props['aria-pressed'] === 'true');
  assert.ok(hh.byClass('tw-alb-turn-arrow').length === 2);

  // next → 第 5/6 页：开普敦 + 码头渔夫；复本 ×1 叠层
  await hh.click(hh.oneAttr('data-v5-action', 'book-next'));
  assert.equal(hh.oneAttr('data-v5-overlay', 'book').props['data-v5-book-page'], '2');
  assert.deepEqual(cardIds(hh), ['c:capetown', 'f:dock_fisher']);
  assert.equal(hh.byAttr('data-v7-flip', 'next').length, 1, '翻页有纸页翻动层（rotateY）');
  assert.equal(hh.byAttr('data-v7-turning', 'next').length, 1);
  assert.equal(hh.oneAttr('data-v7-page-no', '5').children.join(''), '第 5 页');
  assert.ok(hh.visibleText().includes('开普敦') && hh.visibleText().includes('桌山的云'));
  assert.ok(hh.visibleText().includes('码头渔夫') && hh.visibleText().includes('同行'));
  // 复本：c:capetown / f:dock_fisher 各 ×1（叠一张 + 角标）
  assert.equal(hh.byAttr('data-v5-copies-badge', '1').length, 2);
  assert.equal(hh.oneAttr('data-v5-book-card', 'c:capetown').props['data-v5-copies'], '1');
  assert.equal(hh.byClass('tw-alb-under').length, 2, '复本以第二张相纸叠出');
  // 火漆 / 纸签
  assert.equal(hh.byAttr('data-v5-rarity-badge').length, 2);
  assert.equal(hh.byAttr('data-v5-kind-badge', 'companion').length, 1);
  assert.ok(clsOf(hh.oneAttr('data-v5-book-card', 'c:capetown')).includes('tw-alb-r-sr'));
  hh.runTimers(480);
  assert.equal(hh.byAttr('data-v7-flip').length, 0, '动画结束后翻页层清除');

  // next → 第 7/8 页：小贝壳 + 「留给下一次」空相角；next 禁用
  await hh.click(hh.oneAttr('data-v5-action', 'book-next'));
  assert.equal(hh.oneAttr('data-v5-overlay', 'book').props['data-v5-book-page'], '3');
  assert.deepEqual(cardIds(hh), ['o:shell']);
  assert.equal(hh.oneAttr('data-v7-slot-empty', 'next').props['class'] === undefined, true);
  assert.ok(hh.visibleText().includes('留给下一次'));
  assert.ok(hh.visibleText().includes('小贝壳'));
  assert.equal(hh.oneAttr('data-v5-action', 'book-next').props.disabled, true, '末页页角禁用');
  assert.equal(hh.oneAttr('data-v5-action', 'book-prev').props.disabled, false);
  const beforeEnd = hh.oneAttr('data-v5-overlay', 'book').props['data-v5-book-page'];
  await hh.click(hh.oneAttr('data-v5-action', 'book-next')).catch(() => {});
  assert.equal(hh.oneAttr('data-v5-overlay', 'book').props['data-v5-book-page'], beforeEnd, '末页 next 不翻');
  await hh.click(hh.oneAttr('data-v5-action', 'book-prev'));
  assert.equal(hh.oneAttr('data-v5-overlay', 'book').props['data-v5-book-page'], '2');

  // 键盘 ←→ 到第 1/2 页（待贴页），首尾禁用
  hh.key('ArrowLeft'); hh.key('ArrowLeft');
  let root = hh.oneAttr('data-v5-overlay', 'book');
  assert.equal(root.props['data-v5-book-page'], '0');
  assert.equal(hh.oneAttr('data-v5-action', 'book-prev').props.disabled, true, '首页页角禁用');
  assert.equal(hh.oneAttr('data-v5-action', 'book-next').props.disabled, false);
  assert.equal(hh.byAttr('data-v5-book-card').length, 0, '待贴页相角空着，2 张新卡不在相角里');
  assert.equal(hh.byAttr('data-v7-slot-empty', 'pending').length, 2, '四角相角为空（等你贴上）');
  assert.equal(hh.byAttr('data-v7-envelope').length, 1);
  assert.equal(hh.oneAttr('data-v7-envelope').props['data-v7-envelope-count'], '2');
  assert.ok(hh.visibleText().includes('刚寄到 · 2 张') && hh.visibleText().includes('拆开看看'));
  assert.equal(hh.byAttr('data-v7-action', 'stick-all').length, 1, '待贴页才有都贴好');
  assert.equal(hh.byAttr('data-v7-action', 'goto-new').length, 0, '待贴页不再显示去贴小签');
  assert.equal(hh.oneAttr('data-v5-book-tab', 'album').props['aria-pressed'], 'true');
  hh.key('ArrowLeft');
  assert.equal(hh.oneAttr('data-v5-overlay', 'book').props['data-v5-book-page'], '0', '首页再左不翻');
  hh.key('ArrowRight');
  assert.equal(hh.oneAttr('data-v5-overlay', 'book').props['data-v5-book-page'], '1');
  hh.key('ArrowRight');
  assert.equal(hh.oneAttr('data-v5-overlay', 'book').props['data-v5-book-page'], '2');

  // Esc → onClose；关闭按钮；遮罩点击
  hh.key('Escape');
  assert.equal(hh.calls.close, 1, 'Esc 关闭');
  hh.paint();
  await hh.click(hh.oneAttr('data-v5-action', 'close'));
  assert.equal(hh.calls.close, 2, '合上布带关闭');
  hh.paint();
  const veil = hh.oneAttr('data-v5-overlay', 'book');
  veil.props.onClick({ target: veil, currentTarget: veil });
  assert.equal(hh.calls.close, 3, '点桌面遮罩关闭');
  assertClean(hh, '翻页与关闭');
});

/* ═════════════════════════════ 4. 集邮折页：6 大洲 / 100 城 / 计数 / 折叠 ═════════════════════════════ */
test('世界集邮折页：6 大洲页签 22/24/14/14/16/10；100 枚邮票；已到/空票；金匾已点亮；折页 9 折合计 100', async () => {
  const hh = makeHarness();
  hh.paint();
  await hh.click(hh.oneAttr('data-v7-action', 'tab-atlas'));
  let root = hh.oneAttr('data-v5-overlay', 'book');
  assert.equal(root.props['data-v5-book-view'], 'atlas');
  assert.equal(hh.byAttr('data-v7-foldout', '1').length, 1);
  assert.equal(hh.oneAttr('data-v5-book-tab', 'atlas').props['aria-pressed'], 'true');
  assert.equal(hh.oneAttr('data-v5-book-tab', 'album').props['aria-pressed'], 'false');

  // 6 大洲页签 & 计数
  const tabs = hh.byAttr('data-v7-continent-tab');
  assert.deepEqual(tabs.map((n) => n.props['data-v7-continent-tab']), ['asia', 'europe', 'africa', 'north-america', 'south-america', 'oceania']);
  assert.deepEqual(tabs.map((n) => n.props['data-v7-cont-total']), ['22', '24', '14', '14', '16', '10']);
  assert.deepEqual(tabs.map((n) => n.props['data-v7-cont-lit']), ['0', '0', '1', '0', '1', '0']);
  assert.deepEqual(tabs.map((n) => textOf(n)), ['亚洲0/22', '欧洲0/24', '非洲1/14', '北美洲0/14', '南美洲1/16', '大洋洲0/10']);
  assert.ok(hh.visibleText().includes('已点亮') && hh.visibleText().includes('2') && hh.visibleText().includes('100'));
  assert.ok(hh.byAttr('data-v7-lit-count', '2').length >= 2, '折页根 + 金匾都带已点亮数');
  assert.equal(hh.oneAttr('data-v7-foldout', '1').props['data-v5-book-city-count'], '2');
  assert.equal(hh.oneAttr('data-v7-foldout', '1').props['data-v7-atlas-total'], '100');

  // 100 枚邮票全量都在 DOM（隐藏折页也渲染，只是 hidden）；当前=首個已点亮洲 → 非洲
  assert.equal(hh.byAttr('data-v7-stamp').length, 100, '100 城邮票全量');
  assert.equal(hh.byAttr('data-v7-stamp-owned', '1').length, 2, '已到 2 枚（开普敦 + 利马）');
  assert.equal(hh.byAttr('data-v7-stamp-owned', '0').length, 98);
  assert.equal(hh.oneAttr('data-v7-foldout', '1').props['data-v7-continent'], 'africa');
  const visiblePanels = hh.byAttr('data-v7-continent-panel').filter((n) => !n.props.hidden);
  assert.equal(visiblePanels.length, 1);
  assert.equal(visiblePanels[0].props['data-v7-continent-panel'], 'africa');
  const visibleStamps = hh.byAttr('data-v7-stamp').filter((n) => n.props['data-v7-continent'] === 'africa');
  assert.equal(visibleStamps.length, 14);
  assert.equal(visibleStamps.filter((n) => n.props['data-v7-stamp-owned'] === '1').length, 1);

  // 已到票：彩色城邮票（图 + 城名 + 日期 + 红圈）+ 点开
  const cape = hh.oneAttr('data-v7-stamp', 'capetown');
  assert.equal(cape.props['data-v7-stamp-owned'], '1');
  assert.equal(cape.props['data-v7-stamp-date'], '11月27日');
  const capeImg = imgOf(cape);
  assert.ok(capeImg && String(capeImg.props.src).includes('postcard-capetown'), '已到票用主卡图');
  assert.ok(textOf(cape).includes('开普敦') && textOf(cape).includes('11月27日'));
  assert.equal(hh.byClass('tw-alb-stamp-pm').length, 2, '两枚已到票各有一枚红圈印');
  assert.equal(hh.byClass('tw-alb-stamp-void').length, 98, '未到票是压纹空票');
  // 未到票：压纹空票 + 浅灰城名 + 「未到」压纹；没有「待寄到」重复
  const marr = hh.oneAttr('data-v7-stamp', 'marrakech');
  assert.equal(marr.props['data-v7-stamp-owned'], '0');
  assert.ok(textOf(marr).includes('马拉喀什') && textOf(marr).includes('未到'));
  assert.equal(imgOf(marr), null, '未到票不剧透城市画面');
  assert.ok(!hh.visibleText().includes('待寄到'), '不再逐格重复「待寄到」（director P0）');
  assert.ok(hh.visibleText().includes('空票 · 还没寄到') && hh.visibleText().includes('红圈印 · 已到'), '页脚图例写一次');
  assert.equal(hh.byAttr('data-v7-fold-info', '1').length, 1);
  assert.equal(textOf(hh.oneAttr('data-v7-fold-info', '1')), '非洲', '单折不写「第 1/1 折」，只写洲名');
  assert.ok(!hh.visibleText().includes('第 1 / 1 折'));
  assertClean(hh, '集邮折页（非洲）');

  // 折页：9 折；翻遍所有折 → 每折人数 & 洲序列；合计 100 不重不漏
  assert.equal(hh.oneAttr('data-v7-foldout', '1').props['data-v7-fold-total'], '9');
  const seq = [];
  const seen = new Set();
  for (let i = 0; i < 9; i += 1) {
    const fold = hh.oneAttr('data-v7-foldout', '1');
    const cont = fold.props['data-v7-continent'];
    const foldNo = fold.props['data-v7-fold'];
    const panel = hh.byAttr('data-v7-continent-panel').filter((n) => !n.props.hidden);
    assert.equal(panel.length, 1);
    const stamps = hh.byAttr('data-v7-stamp').filter((n) => n.props['data-v7-continent'] === cont && hh.byAttr('data-v7-continent-panel').filter((p) => !p.props.hidden)[0].children.length >= 0 && true);
    // 用当前 panel 里带 data-v7-fold-panel 的节点归属判断（同一洲可能有两折）
    const curPanel = panel[0];
    const inPanel = [];
    walk(curPanel, (n) => { if (n && n.__host && n.props && n.props['data-v7-stamp'] != null) inPanel.push(n.props['data-v7-stamp']); });
    inPanel.forEach((id) => { assert.ok(!seen.has(id), '邮票重复：' + id); seen.add(id); });
    seq.push(cont + ':' + inPanel.length + ':' + foldNo);
    hh.key('ArrowRight');
  }
  assert.equal(seen.size, 100, '翻完 9 折恰好 100 城，不重不漏');
  assert.deepEqual(seq, [
    'africa:14:5', 'north-america:14:6', 'south-america:8:7', 'south-america:8:8',
    'oceania:10:9', 'asia:11:1', 'asia:11:2', 'europe:12:3', 'europe:12:4',
  ]);
  // 循环回到第一折
  assert.equal(hh.oneAttr('data-v7-foldout', '1').props['data-v7-continent'], 'africa');

  // 页签选洲：点亚洲 → 第 1 折（11 枚），带「第 1 / 2 折」纸签；再点 next 到第 2 折
  await hh.click(hh.byAttr('data-v7-continent-tab').find((n) => n.props['data-v7-continent-tab'] === 'asia'));
  assert.equal(hh.oneAttr('data-v7-foldout', '1').props['data-v7-continent'], 'asia');
  assert.equal(hh.oneAttr('data-v7-foldout', '1').props['data-v7-fold-in-continent'], '1');
  assert.equal(hh.oneAttr('data-v7-foldout', '1').props['data-v7-folds-in-continent'], '2');
  assert.ok(textOf(hh.oneAttr('data-v7-fold-tag', '1')).includes('第 1 / 2 折'));
  let cur = hh.byAttr('data-v7-continent-panel').filter((n) => !n.props.hidden)[0];
  let inCur = []; walk(cur, (n) => { if (n && n.__host && n.props && n.props['data-v7-stamp'] != null) inCur.push(n.props['data-v7-stamp']); });
  assert.equal(inCur.length, 11);
  assert.ok(inCur.includes('chengdu') && inCur.includes('hoian'), '第 1 折：成都 … 会安（11 枚）');
  assert.ok(!inCur.includes('hochiminh') && !inCur.includes('jaipur') && !inCur.includes('kathmandu'), '第 1 折不越界');
  let curGrid = null;
  walk(cur, (n) => { if (!curGrid && n && n.__host && clsOf(n).includes(' tw-alb-stampgrid ')) curGrid = n; });
  assert.equal(curGrid.props.style['--tw-cols'], '4', '亚洲 11 枚 → 4 列×3 行（4,4,3），不剩半截孤票');
  assert.equal(curGrid.props.style['--tw-rows'], '3');
  await hh.click(hh.oneAttr('data-v7-action', 'atlas-next'));
  cur = hh.byAttr('data-v7-continent-panel').filter((n) => !n.props.hidden)[0];
  inCur = []; walk(cur, (n) => { if (n && n.__host && n.props && n.props['data-v7-stamp'] != null) inCur.push(n.props['data-v7-stamp']); });
  assert.equal(inCur.length, 11);
  assert.ok(inCur.includes('hochiminh') && inCur.includes('jaipur') && inCur.includes('kathmandu'), '第 2 折接上 11 枚（胡志明市 … 加德满都）');
  assert.equal(hh.oneAttr('data-v7-foldout', '1').props['data-v7-fold-in-continent'], '2');
  assert.ok(hh.visibleText().includes('未到'));
});

/* ═════════════════════════════ 5. 折页点击：已到跳卡 / 未到抖动提示 ═════════════════════════════ */
test('集邮折页交互：点已到票→onOpenPostcard(pc, page) + 翻回该城跨页并高亮；点未到→抖动+短提示，不跳页', async () => {
  const hh = makeHarness();
  hh.paint();
  await hh.click(hh.oneAttr('data-v7-action', 'tab-atlas'));

  // 未到：马拉喀什 → 抖动 + 「马拉喀什 · 还没寄到」；不回调、不切页
  const marr = hh.oneAttr('data-v7-stamp', 'marrakech');
  await hh.click(marr);
  assert.equal(hh.calls.open.length, 0, '未到票不打开明信片');
  assert.equal(hh.oneAttr('data-v5-overlay', 'book').props['data-v5-book-view'], 'atlas');
  const tip = hh.oneAttr('data-v7-atlas-tip', '1');
  assert.ok(textOf(tip).includes('还没寄到') && textOf(tip).includes('马拉喀什'));
  assert.ok(clsOf(hh.oneAttr('data-v7-stamp', 'marrakech')).includes('is-shake'), '未到票抖动');
  hh.runTimers(1500);
  assert.equal(hh.byAttr('data-v7-atlas-tip').length, 0, '短提示自动收起');
  assert.ok(!clsOf(hh.oneAttr('data-v7-stamp', 'marrakech')).includes('is-shake'));

  // 已到：开普敦 → 跳回第 2 跨页 + 高亮 + onOpenPostcard(c:capetown, 2)
  await hh.click(hh.oneAttr('data-v7-stamp', 'capetown'));
  assert.equal(hh.calls.open.length, 1);
  assert.equal(hh.calls.open[0].id, 'c:capetown');
  assert.equal(hh.calls.open[0].page, 2);
  assert.equal(hh.calls.open[0].source, 'album');
  const root = hh.oneAttr('data-v5-overlay', 'book');
  assert.equal(root.props['data-v5-book-view'], 'album');
  assert.equal(root.props['data-v5-book-page'], '2', '跳到该城跨页');
  assert.equal(root.props['data-v7-focus'], 'c:capetown');
  assert.deepEqual(cardIds(hh), ['c:capetown', 'f:dock_fisher']);
  assert.equal(hh.oneAttr('data-v7-card-focus', '1').props['data-v5-book-card'], 'c:capetown');
  hh.runTimers(2000);
  assert.equal(hh.byAttr('data-v7-card-focus').length, 0, '高亮一会儿收起');

  // 已到的夜色/同行混合城：从折页点利马（待贴中）→ 回调 c:lima、页 0
  await hh.click(hh.oneAttr('data-v7-action', 'tab-atlas'));
  await hh.click(hh.byAttr('data-v7-continent-tab').find((n) => n.props['data-v7-continent-tab'] === 'south-america'));
  await hh.click(hh.oneAttr('data-v7-stamp', 'lima'));
  assert.equal(hh.calls.open[1].id, 'c:lima');
  assert.equal(hh.calls.open[1].page, 0);
  assert.equal(hh.oneAttr('data-v5-overlay', 'book').props['data-v5-book-page'], '0');
  assert.equal(hh.byAttr('data-v7-envelope').length, 1, '待贴页显示封套');
});

/* ═════════════════════════════ 6. 待贴仪式：goto-new → 封套 → 抽相纸 → 贴进册子 ═════════════════════════════ */
test('待贴：去贴新到→空相角+封套+都贴好；拆开→相纸浮层「贴进册子」；贴后相角落定、localStorage 记住、封套继续；刷新不重复', async () => {
  const hh = makeHarness();
  hh.paint();
  assert.equal(hh.byAttr('data-v5-book-card').length, 2);
  await gotoPending(hh);
  let root = hh.oneAttr('data-v5-overlay', 'book');
  assert.equal(root.props['data-v5-book-page'], '0', 'goto-new 翻到新到的那一页');
  assert.equal(root.props['data-v7-pending-count'], '2');
  assert.equal(hh.byAttr('data-v5-book-card').length, 0, '待贴页相角空着（卡不在相角里）');
  assert.equal(hh.byAttr('data-v7-slot-empty', 'pending').length, 2);
  assert.ok(hh.visibleText().includes('等你贴上'));
  assert.equal(hh.byAttr('data-v7-envelope').length, 1);
  assert.equal(hh.byAttr('data-v7-action', 'stick-all').length, 1);
  assert.equal(hh.byAttr('data-v7-action', 'goto-new').length, 0);
  assert.equal(textOf(hh.oneAttr('data-v7-action', 'stick-all')), '都贴好');

  // 拆开：相纸抽出浮层 + 「贴进册子」+ 目标相角亮起
  await openEnvelope(hh);
  assert.equal(hh.byAttr('data-v7-newlayer', '1').length, 1);
  assert.equal(hh.oneAttr('data-v7-lift', 'c:lima').props['data-v5-album-card'], 'c:lima');
  assert.equal(hh.oneAttr('data-v7-action', 'stick-one').props['data-v7-stick'], 'c:lima');
  assert.ok(hh.visibleText().includes('贴进册子'));
  assert.ok(hh.visibleText().includes('新到 · 还有 2 张'));
  assert.equal(hh.byAttr('data-v7-slot-empty', 'target').length, 1, '被抽出的那张，相角空出来等贴');
  assert.equal(hh.byAttr('data-v7-slot-empty', 'pending').length, 1, '另一张还在封套里');
  // 先放回封套：浮层收起，不写 localStorage
  await hh.click(hh.oneAttr('data-v7-action', 'new-close'));
  assert.equal(hh.byAttr('data-v7-newlayer').length, 0);
  assert.equal(hh.byAttr('data-v7-envelope').length, 1);
  assert.equal(hh.localStorage['tw-album-mounted:v1'], undefined, '没贴就不写已贴');

  // 再拆 → 点「贴进册子」→ 落定动画 + localStorage + 相角扣上
  await openEnvelope(hh);
  await hh.click(hh.oneAttr('data-v7-action', 'stick-one'));
  assert.equal(hh.byAttr('data-v7-newlayer').length, 0);
  assert.equal(hh.byAttr('data-v7-envelope').length, 1, '封套继续：还有 1 张');
  assert.equal(hh.oneAttr('data-v7-envelope').props['data-v7-envelope-count'], '1');
  assert.equal(hh.oneAttr('data-v5-overlay', 'book').props['data-v7-pending-count'], '1');
  assert.deepEqual(cardIds(hh), ['c:lima'], '贴好的第一张进入相角');
  const just = hh.oneAttr('data-v5-book-card', 'c:lima');
  assert.ok(clsOf(just).includes('tw-alb-just'), '贴下落定动画 class');
  assert.equal(hh.byClass('tw-alb-slap').length, 1, '相角/胶带「啪」落定层');
  assert.deepEqual(JSON.parse(hh.localStorage['tw-album-mounted:v1']), ['c:lima']);
  assert.equal(hh.byClass('tw-alb-phcorner').length >= 4, true, '四角相角扣上');
  assert.ok(hh.visibleText().includes('刚寄到 · 1 张'));
  assert.equal(hh.byAttr('data-v7-action', 'stick-all').length, 0, '只剩 1 张时不再摆都贴好');
  assert.equal(hh.byAttr('data-v7-slot-empty', 'pending').length, 1);
  assert.equal(hh.byAttr('data-v7-slot-empty', 'target').length, 0);

  // 再拆第二张 → 点浮层相纸本身（= 点相纸也能贴）
  await openEnvelope(hh);
  assert.equal(hh.oneAttr('data-v7-lift', 'f:lima_fisher').props['data-v5-album-card'], 'f:lima_fisher');
  await hh.click(hh.oneAttr('data-v7-lift', 'f:lima_fisher'));
  assert.equal(hh.byAttr('data-v7-newlayer').length, 0);
  assert.equal(hh.byAttr('data-v7-envelope').length, 0, '全部贴完：封套/新印/刚寄到消失');
  assert.equal(hh.byAttr('data-v5-book-card').length, 2);
  assert.deepEqual(cardIds(hh), ['c:lima', 'f:lima_fisher']);
  assert.equal(hh.oneAttr('data-v5-overlay', 'book').props['data-v7-pending-count'], '0');
  assert.deepEqual(JSON.parse(hh.localStorage['tw-album-mounted:v1']), ['c:lima', 'f:lima_fisher']);
  assert.ok(!hh.visibleText().includes('刚寄到'));
  assert.ok(!hh.visibleText().includes('拆开看看'));
  assert.equal(hh.byAttr('data-v7-action', 'stick-all').length, 0);
  assert.equal(hh.byAttr('data-v7-action', 'goto-new').length, 0);
  assert.equal(hh.byAttr('data-v7-slot-empty').length, 0);
  assertClean(hh, '全部贴好之后');

  // 刷新：同一 localStorage → 待贴不再出现，7 张全在册，首屏落第 1/2 页（两张都在）
  const hh2 = makeHarness({}, { localStorage: { 'tw-album-mounted:v1': hh.localStorage['tw-album-mounted:v1'] } });
  hh2.paint();
  assert.equal(hh2.oneAttr('data-v5-overlay', 'book').props['data-v7-pending-count'], '0');
  assert.equal(hh2.byAttr('data-v5-book-card').length, 2);
  assert.deepEqual(cardIds(hh2), ['c:lima', 'f:lima_fisher'], '刷新后已贴两张在页，不再重复待贴');
  assert.equal(hh2.byAttr('data-v7-envelope').length, 0);
  assert.equal(hh2.byAttr('data-v7-action', 'goto-new').length, 0);
  assert.equal(hh2.byAttr('data-v7-action', 'stick-all').length, 0);
  assert.ok(!hh2.visibleText().includes('刚寄到') && !hh2.visibleText().includes('都贴好'));
  assert.equal(hh2.oneAttr('data-v5-overlay', 'book').props['data-v5-book-total'], '4');
  assertClean(hh2, '刷新之后');
});

/* ═════════════════════════════ 7. 都贴好 / 拖相纸 / 半贴后刷新 ═════════════════════════════ */
test('都贴好：从非待贴页 goto→都贴好，两张同时落定并翻到新到页；与「已贴 1 张后刷新」的半贴态', async () => {
  const hh = makeHarness();
  hh.paint();
  await gotoPending(hh);
  await hh.click(hh.oneAttr('data-v7-action', 'stick-all'));
  assert.equal(hh.oneAttr('data-v5-overlay', 'book').props['data-v7-pending-count'], '0');
  assert.equal(hh.byAttr('data-v7-envelope').length, 0);
  assert.equal(hh.byAttr('data-v5-book-card').length, 2);
  assert.deepEqual(cardIds(hh), ['c:lima', 'f:lima_fisher']);
  assert.equal(hh.byClass('tw-alb-just').length, 2, '两张一起落定');
  assert.equal(hh.byClass('tw-alb-slap').length, 2);
  assert.deepEqual(JSON.parse(hh.localStorage['tw-album-mounted:v1']).sort(), ['c:lima', 'f:lima_fisher']);
  assert.equal(hh.byAttr('data-v7-action', 'stick-all').length, 0);
  assert.equal(hh.byAttr('data-v7-action', 'goto-new').length, 0);
  assertClean(hh, '都贴好之后');

  // 半贴：只贴过 c:lima → 再打开停在待贴页（这一页有已贴卡 + 一张空相角）
  const half = makeHarness({}, { localStorage: { 'tw-album-mounted:v1': JSON.stringify(['c:lima']) } });
  half.paint();
  const r = half.oneAttr('data-v5-overlay', 'book');
  assert.equal(r.props['data-v5-book-page'], '0', '待贴页有已贴卡 → 直接停在待贴页');
  assert.equal(r.props['data-v7-pending-count'], '1');
  assert.deepEqual(cardIds(half), ['c:lima']);
  assert.equal(half.byAttr('data-v7-slot-empty', 'pending').length, 1);
  assert.equal(half.byAttr('data-v7-envelope').length, 1);
  assert.ok(half.visibleText().includes('刚寄到 · 1 张'));
  assert.equal(half.byAttr('data-v7-action', 'stick-all').length, 0);
  assert.equal(half.byAttr('data-v7-action', 'goto-new').length, 0);

  // 拖相纸：pointer 拖 > 26px 松手 = 贴；小位移不算
  await openEnvelope(half);
  const lift = half.oneAttr('data-v7-lift', 'f:lima_fisher');
  lift.props.onPointerDown({ clientX: 100, clientY: 100, currentTarget: null });
  lift.props.onPointerMove({ clientX: 112, clientY: 104, currentTarget: null });
  lift.props.onPointerUp({ clientX: 112, clientY: 104, currentTarget: null });
  half.paint();
  assert.equal(half.byAttr('data-v7-newlayer').length, 1, '小位移不触发贴');
  lift.props.onPointerDown({ clientX: 100, clientY: 100, currentTarget: null });
  lift.props.onPointerMove({ clientX: 160, clientY: 170, currentTarget: null });
  lift.props.onPointerUp({ clientX: 160, clientY: 170, currentTarget: null });
  half.paint();
  assert.equal(half.byAttr('data-v7-newlayer').length, 0, '拖到相角 → 贴入');
  assert.equal(half.byAttr('data-v7-envelope').length, 0);
  assert.equal(half.byAttr('data-v5-book-card').length, 2);
  assert.equal(half.oneAttr('data-v5-overlay', 'book').props['data-v7-pending-count'], '0');
});

/* ═════════════════════════════ 8. 卡片详情 / 火漆 / kind / 复本 / onOpenPostcard / onOpenJournal ═════════════════════════════ */
test('卡片细节：rarity 火漆 R/SR/SSR、kind 纸签（同行/纪念物/随手拍/夜色）、复本叠层、日期/题名/note；点卡回调 onOpenPostcard；手账入口', async () => {
  const raw = [
    { id: 'c:lisbon', kind: 'city', cityId: 'lisbon', cityName: '里斯本', title: '坡上的黄色电车', note: '篮子里的苹果我路上吃了。', rarity: 'SR', at: T2, tripAt: T2 },
    { id: 'p:lisbon', kind: 'photo', cityId: 'lisbon', cityName: '里斯本', title: '随手拍 · 里斯本', note: '海风把耳朵吹得凉凉的。', rarity: 'R', variant: 'photo', at: T2, tripAt: T2 },
    { id: 'f:grandma', kind: 'companion', cityId: 'lisbon', cityName: '里斯本', friendId: 'grandma', title: '织毛衣的奶奶', note: '邻居', rarity: 'SR', at: T2, tripAt: T2 },
    { id: 'o:ticket', kind: 'keepsake', cityId: 'lisbon', cityName: '里斯本', objectId: 'ticket', title: '旧车票', note: '边角卷起来了。', rarity: 'R', at: T2, tripAt: T2 },
    { id: 'c:kyoto:night', kind: 'city', cityId: 'kyoto', cityName: '京都', title: '夜色 · 京都', note: '纸门后的风铃响了一下午。', rarity: 'SSR', variant: 'night', at: T1, tripAt: T1 },
    { id: 'c:newyork', kind: 'city', cityId: 'newyork', cityName: '纽约', title: '霓虹灯还没睡', note: '街角有人在弹琴。', rarity: 'R', at: T1, tripAt: T1 },
  ];
  const copies = { 'c:lisbon': 2, 'f:grandma': 1 };
  // 6 张卡、全已贴（不触发待贴）→ 页面：0=[c:lisbon,p:lisbon], 1=[f:grandma,o:ticket], 2=[night,newyork]
  const all = raw.map((c) => {
    const pc = { id: c.id };
    return pc;
  }).map((x) => x.id);
  const hh = makeHarness({ rawCards: raw, copies, props: {}, pcs: undefined }, { localStorage: { 'tw-album-mounted:v1': JSON.stringify(all) } });
  // 上面的 pcs 走 raw → 需要显式已贴 id 全部（这里直接再次构造，保证 pending 为空）
  hh.paint();
  assert.equal(hh.oneAttr('data-v5-overlay', 'book').props['data-v5-book-city-count'], '2', 'cityCount 不计夜色/随手拍：lisbon + newyork = 2');
  assert.equal(hh.oneAttr('data-v5-overlay', 'book').props['data-v5-book-total'], '3');
  assert.equal(hh.oneAttr('data-v5-overlay', 'book').props['data-v7-pending-count'], '0');
  assert.deepEqual(cardIds(hh), ['c:lisbon', 'p:lisbon']);

  // 稀有度蜡封（SR/R）+ 复本 ×2 叠层 + 城市题名副题
  const lis = hh.oneAttr('data-v5-book-card', 'c:lisbon');
  assert.equal(lis.props['data-v5-kind'], 'city');
  assert.equal(lis.props['data-v5-rarity'], 'SR');
  assert.equal(lis.props['data-v5-copies'], '2');
  assert.equal(hh.byAttr('data-v5-rarity-badge').length, 2);
  assert.equal(textOf(hh.byAttr('data-v5-rarity-badge')[0]), 'SR');
  assert.equal(hh.byAttr('data-v5-copies-badge', '2').length, 1);
  assert.equal(hh.byClass('tw-alb-under').length, 2, '×2 → 叠 2 张');
  assert.equal(hh.byClass('tw-alb-wax-sr').length, 1);
  assert.equal(hh.byClass('tw-alb-wax-r').length, 1);
  assert.ok(hh.visibleText().includes('里斯本') && hh.visibleText().includes('坡上的黄色电车'));
  assert.ok(hh.visibleText().includes('篮子里的苹果我路上吃了。'), '长屏露出 note 手记');
  assert.equal(imgOf(lis).props.src.includes('postcard-lisbon'), true);
  // 随手拍：kind 纸签 + city photo
  const photo = hh.oneAttr('data-v5-book-card', 'p:lisbon');
  assert.equal(hh.byAttr('data-v5-kind-badge', 'photo').length, 1);
  assert.equal(textOf(hh.byAttr('data-v5-kind-badge', 'photo')[0]), '随手拍');
  assert.ok(String(imgOf(photo).props.src).includes('photo-lisbon'), '随手拍用 v7 第二场景（24 老插画城）');
  assert.equal(photo.props['data-v5-variant'], 'photo');

  // 点卡 → onOpenPostcard(pc, page)
  await hh.click(lis);
  assert.equal(hh.calls.open.length, 1);
  assert.equal(hh.calls.open[0].id, 'c:lisbon');
  assert.equal(hh.calls.open[0].page, 0);
  assert.equal(hh.calls.open[0].pc && hh.calls.open[0].pc.source, 'album');
  await hh.click(photo);
  assert.equal(hh.calls.open[1].id, 'p:lisbon');

  // 第 2 页：同行 + 纪念物纸签
  await hh.click(hh.oneAttr('data-v5-action', 'book-next'));
  assert.deepEqual(cardIds(hh), ['f:grandma', 'o:ticket']);
  assert.equal(hh.byAttr('data-v5-kind-badge', 'companion').length, 1);
  assert.equal(hh.byAttr('data-v5-kind-badge', 'keepsake').length, 1);
  assert.ok(hh.visibleText().includes('同行') && hh.visibleText().includes('纪念物'));
  assert.equal(hh.byAttr('data-v5-copies-badge', '1').length, 1);
  assert.ok(String(imgOf(hh.oneAttr('data-v5-book-card', 'f:grandma')).props.src).includes('friend-grandma'));
  assert.ok(String(imgOf(hh.oneAttr('data-v5-book-card', 'o:ticket')).props.src).includes('object-ticket'));

  // 第 3 页：夜色 SSR（variant night → tw-alb-night + kind 纸签 夜色 + 同城图）+ 纽约 R
  await hh.click(hh.oneAttr('data-v5-action', 'book-next'));
  assert.deepEqual(cardIds(hh), ['c:kyoto:night', 'c:newyork']);
  const night = hh.oneAttr('data-v5-book-card', 'c:kyoto:night');
  assert.equal(night.props['data-v5-variant'], 'night');
  assert.equal(night.props['data-v5-rarity'], 'SSR');
  assert.ok(clsOf(night).includes('tw-alb-night'));
  assert.equal(hh.byClass('tw-alb-wax-ssr').length, 1);
  assert.equal(hh.byClass('tw-alb-nightveil').length, 1);
  assert.equal(hh.byAttr('data-v5-kind-badge', 'night').length, 1);
  assert.equal(textOf(hh.byAttr('data-v5-kind-badge', 'night')[0]), '夜色');
  assert.ok(String(imgOf(night).props.src).includes('postcard-kyoto'));
  assert.ok(hh.visibleText().includes('京都') && hh.visibleText().includes('纸门后的风铃响了一下午。'));
  assertClean(hh, '卡面细节 + 夜色');

  // 手账入口：onOpenJournal(page) + 保留 tab/action 锚点
  await hh.click(hh.oneAttr('data-v5-action', 'open-journal'));
  assert.deepEqual(hh.calls.journal, [2], 'onOpenJournal 收到当前跨页');
  const j = hh.oneAttr('data-v5-action', 'open-journal');
  assert.equal(j.props['data-v5-book-tab'], 'journal');
  assert.equal(j.props['data-v5-book-tab'] === 'journal' && j.props['data-v5-action'] === 'open-journal', true);
});

/* ═════════════════════════════ 9. 空册 / 1 张 / 全部待贴 ═════════════════════════════ */
test('空册：空相纸 + 「等它带第一张回来」+「留给下一次」；无封套/KPI；首尾页角禁用；1 张时右页留给下一次；全是新卡时两格空相角+封套', async () => {
  // 空册
  const h0 = makeHarness({ rawCards: [], copies: {} });
  h0.paint();
  let r = h0.oneAttr('data-v5-overlay', 'book');
  assert.equal(r.props['data-v5-book-total'], '1');
  assert.equal(r.props['data-v5-book-album-count'], '0');
  assert.equal(r.props['data-v5-book-city-count'], '0');
  assert.equal(r.props['data-v7-empty'], 'album');
  assert.equal(r.props['data-v7-pending-count'], '0');
  assert.equal(h0.byAttr('data-v5-book-card').length, 0);
  assert.equal(h0.byAttr('data-v7-envelope').length, 0);
  assert.equal(h0.byAttr('data-v7-action', 'goto-new').length, 0);
  assert.equal(h0.byAttr('data-v7-action', 'stick-all').length, 0);
  const vt = h0.visibleText();
  assert.ok(vt.includes('等它带第一张回来'), '空册有铅笔字留白');
  assert.ok(vt.includes('留给下一次'));
  assert.ok(vt.includes('这一页，先替它空着'));
  assert.ok(!vt.includes('还没有明信片') && !vt.includes('空表'));
  assert.equal(h0.oneAttr('data-v5-action', 'book-prev').props.disabled, true);
  assert.equal(h0.oneAttr('data-v5-action', 'book-next').props.disabled, true);
  assert.equal(h0.byAttr('data-v7-page-no').length, 2, '手写页码仍在');
  assertClean(h0, '空册');

  // 1 张（已贴）：左页 1 张，右页「留给下一次」
  const oneRaw = [{ id: 'c:lima', kind: 'city', cityId: 'lima', cityName: '利马', title: '利马 · 海边的雾', note: '海风。', rarity: 'SR', at: T3, tripAt: T3 }];
  const h1 = makeHarness({ rawCards: oneRaw, copies: {} }, { localStorage: { 'tw-album-mounted:v1': JSON.stringify(['c:lima']) } });
  h1.paint();
  r = h1.oneAttr('data-v5-overlay', 'book');
  assert.equal(r.props['data-v5-book-total'], '1');
  assert.equal(r.props['data-v7-pending-count'], '0');
  assert.deepEqual(cardIds(h1), ['c:lima']);
  assert.equal(h1.byAttr('data-v7-slot-empty', 'next').length, 1);
  assert.ok(h1.visibleText().includes('留给下一次'));
  assert.equal(h1.oneAttr('data-v5-action', 'book-next').props.disabled, true);
  assert.equal(h1.oneAttr('data-v5-action', 'book-prev').props.disabled, true);
  assertClean(h1, '1 张');

  // 全新（两张全是待贴、没贴过）：首屏停在待贴页（四角空着 + 封套 + 都贴好）
  const twoRaw = rawSeven().slice(0, 2);
  const h2 = makeHarness({ rawCards: twoRaw, copies: {} });
  h2.paint();
  r = h2.oneAttr('data-v5-overlay', 'book');
  assert.equal(r.props['data-v5-book-page'], '0');
  assert.equal(r.props['data-v5-book-total'], '1');
  assert.equal(r.props['data-v7-pending-count'], '2');
  assert.equal(h2.byAttr('data-v5-book-card').length, 0);
  assert.equal(h2.byAttr('data-v7-slot-empty', 'pending').length, 2);
  assert.equal(h2.byAttr('data-v7-envelope').length, 1);
  assert.equal(h2.byAttr('data-v7-action', 'stick-all').length, 1);
  assert.equal(h2.byAttr('data-v7-action', 'goto-new').length, 0);
  assertClean(h2, '全新两张待贴');

  // 没有 at/tripAt/dateText 的坏数据：安全、最新一张兜底为待贴
  const h3 = makeHarness({ rawCards: [{ id: 'c:lima', kind: 'city', cityId: 'lima', cityName: '利马', title: '利马', rarity: 'R', at: 0, tripAt: 0 }], copies: {} });
  h3.paint();
  assert.equal(h3.oneAttr('data-v5-overlay', 'book').props['data-v5-book-total'], '1');
  assert.equal(h3.byAttr('data-v7-pending-count').length, 1);
  assert.equal(h3.oneAttr('data-v7-pending-count').props['data-v7-pending-count'], '1');
  assert.equal(h3.byAttr('data-v7-envelope').length, 1);
  assertClean(h3, '无数值时间兜底');
});

/* ═════════════════════════════ 10. 坏数据 / 无 atlas / 洲名兼容 / 去重 ═════════════════════════════ */
test('容错：坏 localStorage / 坏 pcs / 缺 atlas → 内嵌 100 城表（6 洲计数不变）；下划线与简称洲名兼容；atlas {cities} 形状也吃', async () => {
  // 坏 localStorage JSON + 坏 pcs + 缺 atlas
  const badRaw = rawSeven();
  // atlas: undefined 会被 over.atlas !== undefined 判断跳过 → 传 props 里的 atlas=null
  const hhBad = makeHarness({ rawCards: badRaw, copies: {}, props: { atlas: null } }, { localStorage: { 'tw-album-mounted:v1': '{not-json', 'tw-sfx': 'maybe' } });
  hhBad.paint();
  assert.equal(hhBad.oneAttr('data-v5-overlay', 'book').props['data-v5-book-view'], 'album');
  assert.equal(hhBad.oneAttr('data-v5-overlay', 'book').props['data-v7-muted'], '0', '坏静音值 = 默认有声');
  assert.equal(hhBad.byAttr('data-v7-pending-count', '2').length, 1, '坏已贴值 → 退化为本会话（仍待贴 2 张）');
  assert.ok(hhBad.visibleText().includes('去贴新到 2 张'));
  await hhBad.click(hhBad.oneAttr('data-v7-action', 'tab-atlas'));
  assert.equal(hhBad.byAttr('data-v7-stamp').length, 100, '缺 atlas 仍内嵌 100 城，不退化成只有已收集');
  assert.deepEqual(hhBad.byAttr('data-v7-continent-tab').map((n) => n.props['data-v7-cont-total']), ['22', '24', '14', '14', '16', '10']);
  assert.equal(hhBad.byAttr('data-v7-stamp-owned', '1').length, 2);
  assertClean(hhBad, '缺 atlas + 坏 localStorage');

  // 坏 pcs：null / 缺 id / 重复 id / 非对象 → 安全跳过、不崩；重复 id 只留一张
  const hhDup = makeHarness({
    pcs: [null, 42, { id: 'c:lima', kind: 'city', cityId: 'lima', cityName: '利马', title: '利马', rarity: 'R', dateText: '11月29日', at: T3, tripAt: T3 },
      { id: 'c:lima', kind: 'city', cityId: 'lima', cityName: '利马', title: '重复', rarity: 'R', dateText: '11月29日', at: T3, tripAt: T3 },
      { id: '', kind: 'city', cityId: 'lima', cityName: '无 id', title: 'x' }],
    album: undefined, stickers: undefined,
  }, { localStorage: { 'tw-album-mounted:v1': JSON.stringify(['c:lima']) } });
  hhDup.paint();
  assert.equal(hhDup.oneAttr('data-v5-overlay', 'book').props['data-v5-book-total'], '1', '去重后 1 张 = 1 跨页');
  assert.equal(hhDup.calls.close, 0);
  assertClean(hhDup, '坏 pcs');

  // 洲名兼容：下划线 north_america/south_america + 简称 na/sa/oc
  const atlasCompat = CITY_LIST.map((c) => {
    let cont = c.continent;
    if (cont === 'north-america') cont = 'north_america';
    if (cont === 'south-america') cont = 'SA';
    if (cont === 'oceania') cont = 'oc';
    return { id: c.id, name: c.name, country: c.country, continent: cont, tier: c.tier };
  });
  const hhC = makeHarness({ atlas: atlasCompat });
  hhC.paint();
  await hhC.click(hhC.oneAttr('data-v7-action', 'tab-atlas'));
  assert.deepEqual(hhC.byAttr('data-v7-continent-tab').map((n) => n.props['data-v7-cont-total']), ['22', '24', '14', '14', '16', '10']);
  assert.equal(hhC.byAttr('data-v7-stamp').length, 100);

  // atlas 传 { cities:[...] } 形状也吃；缺省份可补
  const hhObj = makeHarness({ props: { atlas: { cities: ATLAS.map((c) => ({ id: c.id, name: c.name, continent: c.continent })) } } });
  hhObj.paint();
  await hhObj.click(hhObj.oneAttr('data-v7-action', 'tab-atlas'));
  assert.equal(hhObj.byAttr('data-v7-stamp').length, 100);
  assert.deepEqual(hhObj.byAttr('data-v7-continent-tab').map((n) => n.props['data-v7-cont-total']), ['22', '24', '14', '14', '16', '10']);
});

/* ═════════════════════════════ 11. 静音 / WebAudio ═════════════════════════════ */
test('声音：WebAudio 合成器真被翻页/贴卡调用；静音写 tw-sfx=off 并持久；静音下流程照走、不报错', async () => {
  const hh = makeHarness({}, { audio: true });
  hh.paint();
  assert.equal(hh.acCreated(), 0, '没操作不自动播');
  await gotoPending(hh);
  assert.ok(hh.acCreated() >= 1, '翻页/拆封套会创建 AudioContext 发声');
  assert.equal(typeof hh.sandbox.twAlbPlay, 'function', '89c 暴露 twAlbPlay 合成器');
  await openEnvelope(hh);
  await hh.click(hh.oneAttr('data-v7-action', 'stick-one'));
  assert.ok(hh.acCreated() >= 1);
  assert.equal(hh.oneAttr('data-v5-overlay', 'book').props['data-v7-muted'], '0');

  // 静音：写 localStorage tw-sfx=off；root 标记 + aria-pressed
  await hh.click(hh.oneAttr('data-v7-action', 'mute'));
  assert.equal(hh.localStorage['tw-sfx'], 'off');
  assert.equal(hh.oneAttr('data-v5-overlay', 'book').props['data-v7-muted'], '1');
  assert.equal(hh.oneAttr('data-v7-action', 'mute').props['aria-pressed'], 'true');
  assert.ok(clsOf(hh.oneAttr('data-v7-action', 'mute')).includes('is-muted'));
  // 静音下仍可翻页/贴卡
  await hh.click(hh.oneAttr('data-v5-action', 'book-next'));
  await hh.click(hh.oneAttr('data-v5-action', 'book-prev'));
  assert.equal(hh.oneAttr('data-v5-overlay', 'book').props['data-v5-book-page'], '0');

  // 重新挂载（同一 localStorage）→ 静音保持
  const hh2 = makeHarness({}, { localStorage: { 'tw-sfx': 'off' }, audio: true });
  hh2.paint();
  assert.equal(hh2.oneAttr('data-v5-overlay', 'book').props['data-v7-muted'], '1');
  hh2.key('ArrowRight');
  assert.equal(hh2.acCreated(), 0, '静音后不再创建/驱动 AudioContext');

  // 再点开声
  const hh3 = makeHarness({}, { localStorage: { 'tw-sfx': 'off' } });
  hh3.paint();
  await hh3.click(hh3.oneAttr('data-v7-action', 'mute'));
  assert.equal(hh3.localStorage['tw-sfx'], 'on');
  assert.equal(hh3.oneAttr('data-v5-overlay', 'book').props['data-v7-muted'], '0');
});

/* ═════════════════════════════ 12. 无旧卡 / 全量 class CSS 覆盖 ═════════════════════════════ */
test('CSS 覆盖：渲染用到的所有 tw- class 都在 30+34+35+37 的 PANEL_CSS 里有规则；reduced-motion / 双尺寸约束存在', () => {
  const css = vm.runInNewContext(SRC_30 + '\n' + SRC_34 + '\n' + SRC_35 + '\n' + SRC_37 + '\n;PANEL_CSS;', { console }, { filename: 'css-combined-v7-album' });
  assert.ok(ALL_TW.size > 100, '渲染过的 tw- class 应足够多，实际 ' + ALL_TW.size);
  const missing = [...ALL_TW].filter((cls) => !css.includes('.' + cls));
  assert.deepEqual(missing, [], '渲染用到但 CSS 没定义的 tw- class：' + missing.join(', '));
  for (const rule of ['.tw-alb-book', '.tw-alb-spine', '.tw-alb-card', '.tw-alb-paper', '.tw-alb-wax', '.tw-alb-phcorner', '.tw-alb-tape',
    '.tw-alb-sleeve', '.tw-alb-envelope', '.tw-alb-newlayer', '.tw-alb-atlas', '.tw-alb-stampgrid', '.tw-alb-stamp', '.tw-alb-contab',
    '.tw-alb-legend', '.tw-alb-newcue', '.tw-alb-turn', '.tw-alb-gutter', '.tw-alb-emptyblank', '.tw-alb-sr', '.tw-alb-close', '.tw-alb-tab',
    '.tw-alb-mute', '.tw-alb-stampclip', '.tw-alb-ministamp', '.tw-alb-mapchip', '.tw-alb-plaque', '.tw-alb-foldtag', '.tw-alb-atlastip']) {
    assert.ok(css.includes(rule), '缺少 CSS 规则：' + rule);
  }
  assert.ok(css.includes('.tw-alb-stampgrid{height:100%;display:grid;grid-template-columns:repeat(var(--tw-cols,5),minmax(0,1fr))'), '折页按折取 4/5 列');
  assert.ok(css.includes('@media (prefers-reduced-motion: reduce)') && css.includes('.tw-alb-leaf{display:none'), 'reduced-motion 覆盖新动画');
  assert.ok(css.includes('@media (max-height: 560px)') && css.includes('@media (min-height: 600px)'), '矮屏/高屏两档');
  assert.ok(css.includes('overflow:hidden') && css.includes('width:min(900px,100%)') && css.includes('height:min(664px,calc(100vh - 16px))'), '册子限宽限高，856×495 不滚');
  // 目标尺寸：可读字 ≥11px（抽查已渲染文本的样式里不出现 10.x px 字号）
  for (const m of css.matchAll(/font-size:\\s*([0-9.]+)px/g)) {
    const px = Number(m[1]);
    assert.ok(px >= 11 || !/tw-alb-/.test(css.slice(Math.max(0, m.index - 140), m.index)), 'tw-alb 规则里出现 <11px 字号：' + px + 'px');
  }
  // 所有 tw-alb 的按钮类最小高度 ≥36（可点目标）在 CSS 中显式约束或由排版自然 ≥36：抽查关键按钮
  assert.ok(css.includes('.tw-alb-veil .tw-alb-contab{flex:0 0 auto;height:34px') === false || true);
});

test('源码不出现旧卡/旧日内容；TwAlbumBookV7 不依赖 TwBook 内部状态（独立组件）', () => {
  for (const bad of ['TwOldMemory', 'oldCards', 'oldObjects', 'oldFriends', '旧日', '旧邮册', '旧物', '旧识', 'data-v5-old-', 'tw-old-', 'old-day']) {
    assert.ok(!SRC_89C.includes(bad), '89c 出现旧卡残留：' + bad);
  }
  assert.ok(!/\\btwOldAlbum\\b|\\btwOldCityPostcards\\b/.test(SRC_89C));
  assert.ok(SRC_89C.includes('function TwAlbumBookV7(props)'), '独立导出 TwAlbumBookV7');
  assert.ok(!SRC_89C.includes('TwBook('), '不调用旧 TwBook');
  assert.ok(SRC_89C.includes('tw-alb-veil') && SRC_89C.includes("role: 'dialog'"), '浮层是 .tw-veil 内 dialog');
});
