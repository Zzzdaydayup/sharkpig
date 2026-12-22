/**
 * V7「把作品当艺术品」—— 旅行手账拼贴（89e）/ 三叶草小铺 + 行囊（89f）/ 小邮筒（89g）客户端测试。
 *
 * 用与 travel-world.test.mjs 同款的极小假 React 真跑组件（含 ref / pointer 事件 / 定时器 / 假布局），
 * 另加只读源码守卫：89 的 postbox→mailbox / gate→post 接线、数据锚点、旧 alert 文案不得回归。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const PART_DIR = new URL('../../lib/client/parts/', import.meta.url);
const readPart = (name) => readFileSync(new URL(name, PART_DIR), 'utf8');
const SRC_38 = readPart('38-paper-v7.js');
const SRC_89E = readPart('89e-journal-v7.js');
const SRC_89F = readPart('89f-shop-v7.js');
const SRC_89G = readPart('89g-mailbox-v7.js');
const SRC_89 = readPart('89-travel-world.js');
const SRC_89B = readPart('89b-travel-v6.js');

const BANNED = ['出发', '目的地', '选城', '选目的地', '排路线', '路线', '失败', '倒计时', '归期', '领取', '属性', '点数',
  '100城', '100/100', '100 / 100', '进度', '奖励', '等级', '签到', '排行', '每日任务', '剩余', '充值', '购买', '付费', '限时', '体力', '广告'];
const OLD_ALERT = ['复本 1 张', '每趟一页 · 票根', '小铺里的东西', '这趟行囊', '三叶草不够就去院子采一株', '和家里寄的便当不是一回事',
  '先取下「', '复本 +', '已收录 ', '已开 0/10', '这趟贴下的明信片', '在页脚留一句便签', '≤60 字 · 它下次回来会看到', 'SLOW TRAIN', 'ON THE ROAD'];

// ───────────────── Fake React（含 ref / 假布局 / 假 pointer 监听） ─────────────────
function createFakeReact(rectOf) {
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
  const React = { Fragment, createElement, useState, useRef, useEffect, useMemo: (fn) => fn(), useCallback: (fn) => fn };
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
      const node = { __host: true, type, props, children, tagName: String(type).toUpperCase() };
      if (rectOf) { node.getBoundingClientRect = () => rectOf(node); node.setPointerCapture = () => {}; node.releasePointerCapture = () => {}; }
      if (props.ref) {
        try { if (typeof props.ref === 'function') props.ref(node); else if (props.ref && typeof props.ref === 'object') props.ref.current = node; } catch { /* ignore */ }
      }
      return node;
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

function walk(tree, visit) {
  if (tree == null) return;
  if (typeof tree === 'string') { visit(tree); return; }
  if (Array.isArray(tree)) { tree.forEach((n) => walk(n, visit)); return; }
  visit(tree);
  if (Array.isArray(tree.children)) tree.children.forEach((n) => walk(n, visit));
}
function hostNodes(tree) { const out = []; walk(tree, (n) => { if (n && n.__host) out.push(n); }); return out; }
function textOf(tree) { const out = []; walk(tree, (n) => { if (typeof n === 'string') out.push(n); }); return out.join(''); }
function clsOf(node) { return ' ' + String((node && node.props && node.props.className) || '') + ' '; }
function byClass(tree, cls) { return hostNodes(tree).filter((n) => clsOf(n).includes(' ' + cls + ' ')); }
function byAttr(tree, name, value) { const has = arguments.length >= 3; return hostNodes(tree).filter((n) => n.props && (has ? String(n.props[name]) === String(value) : n.props[name] != null)); }
function oneAttr(tree, name, value) { const list = byAttr(tree, name, value); assert.equal(list.length, 1, name + '=' + value + ' 应恰好 1 个，实际 ' + list.length); return list[0]; }
function allStrings(tree) {
  const out = [];
  walk(tree, (n) => {
    if (typeof n === 'string') { out.push(n); return; }
    if (!n || !n.__host || !n.props) return;
    for (const [k, v] of Object.entries(n.props)) { if (k === 'className' || k === 'children') continue; if (typeof v === 'string') out.push(v); }
  });
  return out;
}
function chunksOf(tree) {
  const out = []; walk(tree, (n) => { if (typeof n === 'string' && n.trim()) out.push(n.trim()); }); return out;
}
function assertClean(hh, label) {
  // 按文本节点分块检查（避免「最近便签」+「到那边…」拼出「签到」这类跨节点假阳性）
  const text = chunksOf(hh.tree).join('|');
  const strings = hh.strings().join(' | ');
  for (const word of BANNED) {
    assert.ok(!text.includes(word), label + '：文案不应出现「' + word + '」');
    assert.ok(!strings.includes(word), label + '：属性不应出现「' + word + '」');
  }
  assert.doesNotMatch(text, /eta/i, label + '：文案不应出现 ETA');
}

// ───────────────── 夹具 ─────────────────
const T1 = new Date(2026, 8, 12, 10, 0, 0).getTime();
const T2 = new Date(2026, 8, 13, 10, 0, 0).getTime();
const clone = (x) => JSON.parse(JSON.stringify(x));
const ART = (name) => '/sharkpig-games/life/art/' + name;
const PCS = [
  { id: 'c:lisbon', kind: 'city', cityId: 'lisbon', cityName: '里斯本', title: '坡上的黄色电车', rarity: 'SR', at: T2, illustration: ART('postcard-lisbon.jpg'), photoSrc: '/sharkpig-games/travel/photo/lisbon.jpg' },
  { id: 'f:grandma', kind: 'companion', cityName: '里斯本', title: '织毛衣的奶奶', rarity: 'SR', at: T2, illustration: ART('friend-grandma.jpg'), photoSrc: '' },
  { id: 'p:lisbon', kind: 'photo', variant: 'photo', cityId: 'lisbon', cityName: '里斯本', title: '随手拍 · 海边的雾', rarity: 'R', at: T2, illustration: ART('photo-lisbon.jpg'), photoSrc: '' },
  { id: 'o:ticket', kind: 'keepsake', cityName: '里斯本', title: '旧车票', rarity: 'R', at: T2, illustration: ART('object-ticket.jpg'), photoSrc: '' },
  { id: 'c:kyoto', kind: 'city', cityId: 'kyoto', cityName: '京都', title: '纸门后的风铃', rarity: 'SR', at: T1, illustration: ART('postcard-kyoto.jpg'), photoSrc: '/sharkpig-games/travel/photo/kyoto.jpg' },
];
function makeEntries() {
  return [
    {
      id: 'j:T2:lisbon', tripId: 'T2', at: T2, cityId: 'lisbon', cityName: '里斯本', title: '坡上的黄色电车',
      lines: ['雾太大，渔船还没回；我在海边站着，连自己的脚都快看不清。', '他掰了半根大玉米给我；我捧着，先闻了闻，才想起自己还没吃东西。'],
      note: '头一趟到利马，海边的雾比我想的厚；渔船没等到，大玉米先吃上了。渔夫说我站得离水太近，我往后退了半步，又站回原地。',
      clue: '第一次收录的明信片会变成邮票，攒着能扭到小生灵。',
      ticket: { code: 'TKT-000001', route: '里斯本 · 第 2 次' },
      cardIds: ['c:lisbon', 'f:grandma', 'p:lisbon', 'o:ticket'], copies: ['c:lisbon'],
      userNote: '路上小心，慢慢走。', reply: '你上回写的「路上小心，慢慢走。」，我看到了。',
    },
    {
      id: 'j:T1:kyoto', tripId: 'T1', at: T1, cityId: 'kyoto', cityName: '京都', title: '纸门后的风铃',
      lines: ['风铃响了一下午。', '买了很小的一个风铃。'], note: '下次想带个小提灯。',
      clue: '带上四叶护身符，主明信片也许会稀有一点。',
      ticket: { code: 'TKT-000002', route: '京都 · 第 1 次' },
      cardIds: ['c:kyoto'], copies: [], reply: '你上回写的「慢慢走」，我看到了。',
    },
  ];
}
function makeShopItems() {
  return [
    { id: 'bento_short', kind: 'bento', name: '饭团便当', price: 5, emoji: '🍙', desc: '走短一点：这趟会变成 24–36 小时的小远门。', effect: 'duration:short' },
    { id: 'bento_long', kind: 'bento', name: '丰盛便当', price: 10, emoji: '🍱', desc: '走远一点：这趟会变成 60–84 小时的长途。', effect: 'duration:long' },
    { id: 'lantern', kind: 'tool', name: '小提灯', price: 12, emoji: '🏮', desc: '这趟会多带一张「夜色」明信片。', effect: 'card:night' },
    { id: 'camera', kind: 'tool', name: '小相机', price: 14, emoji: '📷', desc: '这趟会多带一张「随手拍」明信片。', effect: 'card:photo' },
    { id: 'charm', kind: 'charm', name: '四叶护身符', price: 16, emoji: '🍀', desc: '这趟的主城市明信片稀有度升一档。', effect: 'rarity:up' },
  ];
}
function makeShop(over = {}) {
  return Object.assign({ wallet: 23, items: makeShopItems(), pack: { bento: null, tool: null, charm: null } }, over);
}

// ───────────────── 挂载器 ─────────────────
function makeHarness(kind, opts = {}) {
  const stages = { x: 100, y: 60, width: 800, height: 460 };
  const timers = [];
  const ls = {};
  const listeners = {};
  const calls = [];
  let failNext = ''; let netNext = false;
  const state = { entries: opts.entries ? clone(opts.entries) : makeEntries(), shop: opts.shop ? clone(opts.shop) : makeShop() };
  const opened = []; const closed = []; const said = [];
  let tree = null;

  function rectOf(node) {
    const style = (node && node.props && node.props.style) || {};
    if (node && node.props && (node.props['data-v7-journal-stage'] || node.props['data-v7-shop-stall'] || node.props['data-v5-overlay'])) return { x: stages.x, y: stages.y, width: stages.width, height: stages.height, left: stages.x, top: stages.y, right: stages.x + stages.width, bottom: stages.y + stages.height };
    const l = parseFloat(style.left); const t = parseFloat(style.top);
    const w = 150; const h = 100;
    if (Number.isFinite(l) && Number.isFinite(t)) {
      const cx = stages.x + (l / 100) * stages.width; const cy = stages.y + (t / 100) * stages.height;
      return { x: cx - w / 2, y: cy - h / 2, width: w, height: h, left: cx - w / 2, top: cy - h / 2, right: cx + w / 2, bottom: cy + h / 2 };
    }
    return { x: stages.x, y: stages.y, width: w, height: h, left: stages.x, top: stages.y, right: stages.x + w, bottom: stages.y + h };
  }

  const fake = createFakeReact(rectOf);
  const sandbox = {
    console, API: '/sharkpig-games', React: fake.React, h: fake.React.createElement, PANEL_CSS: '',
    window: {
      innerHeight: opts.height || 780, innerWidth: opts.width || 820,
      setTimeout: (fn, ms) => { timers.push({ fn, ms: Number(ms) || 0, cancelled: false }); return timers.length; },
      clearTimeout: (id) => { const t = timers[id - 1]; if (t) t.cancelled = true; },
      addEventListener: (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); },
      removeEventListener: (type, fn) => { listeners[type] = (listeners[type] || []).filter((x) => x !== fn); },
    },
    localStorage: { getItem: (k) => (ls[k] == null ? null : ls[k]), setItem: (k, v) => { ls[k] = String(v); } },
  };
  sandbox.globalThis = sandbox;
  sandbox.useState = fake.React.useState;
  sandbox.useRef = fake.React.useRef;
  sandbox.useEffect = fake.React.useEffect;

  const act = async (path, body) => {
    calls.push({ path, body: body && typeof body === 'object' ? clone(body) : body });
    if (netNext) { netNext = false; return null; }
    if (failNext) { const r = failNext; failNext = ''; return { ok: false, reason: r }; }
    if (path === '/life/journal-collage') {
      const e = state.entries.find((x) => x.id === (body && body.entryId));
      if (!e) return { ok: false, reason: 'bad-entry' };
      e.collage = clone(body.collage);
      return { ok: true, entry: clone(e) };
    }
    if (path === '/life/journal-note') {
      const e = state.entries.find((x) => x.id === (body && body.entryId));
      if (!e) return { ok: false, reason: 'bad-entry' };
      const text = String((body && body.text) == null ? '' : body.text).trim().slice(0, 60);
      if (text) e.userNote = text; else delete e.userNote;
      return { ok: true, entry: clone(e) };
    }
    if (path === '/life/shop') {
      const sh = state.shop;
      if (body.action === 'buy') {
        const it = sh.items.find((x) => x.id === body.id);
        if (!it) return { ok: false, reason: 'bad-item' };
        const slot = it.slot || it.kind;
        if (sh.pack[slot]) return { ok: false, reason: 'slot-busy' };
        if (sh.wallet < it.price) return { ok: false, reason: 'no-clover' };
        sh.wallet -= it.price; sh.pack[slot] = it.id;
        return { ok: true, shop: clone(sh) };
      }
      if (body.action === 'remove') {
        const cur = sh.pack[body.slot];
        if (!cur) return { ok: false, reason: 'slot-empty' };
        const it = sh.items.find((x) => x.id === cur);
        sh.pack[body.slot] = null;
        if (it) sh.wallet += it.price;
        return { ok: true, shop: clone(sh) };
      }
      return { ok: false, reason: 'bad-action' };
    }
    return { ok: true };
  };

  const mounted = { type: kind, props: {} };
  const paint = () => {
    let props;
    if (kind === 'journal') {
      props = {
        journal: { entries: state.entries }, pcs: opts.pcs || PCS, act, initialPage: opts.initialPage || 0,
        away: opts.away === true,
        embedded: opts.embedded === true,
        ordinal: opts.ordinal, nav: opts.nav,
        onClose: () => { closed.push(1); },
        onOpenCard: (pc, page) => { opened.push({ id: pc.id, page }); },
      };
    } else if (kind === 'shop') {
      props = { shop: state.shop, wallet: state.shop.wallet, act, onClose: () => { closed.push(1); } };
    } else {
      const mbStatus = opts.status || 'away';
      const mbUnseen = opts.unseenReturns != null ? opts.unseenReturns : (mbStatus === 'away' ? 0 : 1);
      props = {
        journal: { entries: state.entries }, pcs: opts.pcs || PCS, act,
        st: { secondLife: { journal: { entries: state.entries }, status: mbStatus, away: mbStatus === 'away', unseenReturns: mbUnseen, returns: [] } },
        unseenReturns: mbUnseen,
        onClose: () => { closed.push(1); }, onSay: (t) => { said.push(t); },
      };
    }
    mounted.props = props;
    const C = kind === 'journal' ? sandbox.TwJournalBookV7 : kind === 'shop' ? sandbox.TwShopBookV7 : sandbox.TwMailboxV7;
    tree = fake.render(fake.React.createElement(C, props));
    return tree;
  };
  const paint2 = () => { paint(); paint(); };

  vm.runInNewContext(SRC_38 + '\n' + SRC_89E + '\n' + SRC_89F + '\n' + SRC_89G + '\n;globalThis.__v7 = { TwJournalBookV7: TwJournalBookV7, TwShopBookV7: TwShopBookV7, TwMailboxV7: TwMailboxV7, tw7JournalAuto: tw7JournalAuto, tw7JournalItems: tw7JournalItems };', sandbox, { filename: 'v7-parts.js' });

  const flush = () => new Promise((r) => setTimeout(r, 0));
  async function click(node) {
    assert.ok(node && node.__host, '点击目标必须是 host');
    const handler = node.props && node.props.onClick;
    assert.equal(typeof handler, 'function', '节点没有 onClick：' + textOf(node).slice(0, 30));
    assert.ok(!node.props.disabled, '节点 disabled，不能点：' + textOf(node).slice(0, 30));
    const ev = { target: node, currentTarget: node, preventDefault() {}, stopPropagation() {} };
    const ret = handler(ev);
    if (ret && typeof ret.then === 'function') await ret;
    await flush();
    paint2();
    return ret;
  }
  async function key(node, k, extra = {}) {
    const handler = node && node.props && node.props.onKeyDown;
    assert.equal(typeof handler, 'function', '节点没有 onKeyDown');
    const ev = Object.assign({ key: k, target: node, currentTarget: node, preventDefault() {}, stopPropagation() {}, shiftKey: false }, extra);
    const ret = handler(ev);
    if (ret && typeof ret.then === 'function') await ret;
    await flush();
    paint2();
  }
  async function change(node, value) {
    const handler = node.props && node.props.onChange;
    assert.equal(typeof handler, 'function', '节点没有 onChange');
    handler({ target: { value }, currentTarget: node });
    await flush();
    paint2();
  }
  async function runTimers(ms) {
    for (const t of timers) {
      if (t.cancelled) continue;
      if (ms != null && t.ms !== ms) continue;
      t.cancelled = true;
      try { t.fn(); } catch (e) { throw e; }
    }
    await flush();
    paint2();
  }
  function fireWindow(type, ev) {
    for (const fn of (listeners[type] || []).slice()) fn(ev);
  }
  function pointerDown(node, x, y) {
    const handler = node.props && node.props.onPointerDown;
    assert.equal(typeof handler, 'function', '节点没有 onPointerDown');
    handler({ button: 0, pointerId: 1, clientX: x, clientY: y, target: node, currentTarget: node, preventDefault() {}, stopPropagation() {} });
  }
  async function pointerDrag(fromNode, from, to) {
    pointerDown(fromNode, from.x, from.y);
    fireWindow('pointermove', { clientX: from.x + 3, clientY: from.y + 2 });
    await flush(); paint2();
    fireWindow('pointermove', { clientX: to.x, clientY: to.y });
    await flush(); paint2();
    fireWindow('pointerup', { clientX: to.x, clientY: to.y });
    await flush(); paint2();
  }
  return {
    sandbox, state, calls, opened, closed, said, timers, listeners, ls,
    paint: paint2, click, key, change, runTimers, fireWindow, pointerDown, pointerDrag, rectOf,
    setFail: (r) => { failNext = r || 'nope'; }, setNetwork: () => { netNext = true; },
    get tree() { return tree; },
    text: () => textOf(tree),
    strings: () => allStrings(tree),
    hosts: () => hostNodes(tree),
    byClass: (cls) => byClass(tree, cls),
    byAttr: (...a) => byAttr(tree, ...a),
    oneAttr: (name, value) => oneAttr(tree, name, value),
  };
}

// ═════════════════════════ 1. 源码守卫 ═════════════════════════
test('V7 源码守卫：三件组件 + 89 接线（postbox→mailbox / gate→post）+ 旧 alert 文案清退 + tw7 前缀', () => {
  assert.ok(SRC_38.length > 20000, '38-paper-v7.js 应有完整纸品 CSS/工具');
  assert.ok(/\.tw7-shop-say\{[^}]*pointer-events\s*:\s*none/.test(SRC_38), '小铺短反馈 2.8s 内必须点击穿透，不能挡住下排商品价签/按钮');
  assert.ok(SRC_38.includes("localStorage.getItem('tw-sfx')") && SRC_38.includes("localStorage.setItem('tw-sfx'"),
    '手账/小铺/邮筒与 album/gacha 统一使用 tw-sfx 静音偏好（旧 tw7-sound 仅迁移兜底）');
  assert.ok(SRC_38.includes('.tw7-veil-journal:before') && SRC_38.includes('@keyframes tw7-diary-bokeh') && SRC_38.includes('.tw7-diary-seal{')
    && SRC_38.includes('.tw7-journal .tw7-page{box-shadow:'), 'V8 统一手账：暖光浮尘/共同红蜡封/叠页阴影');
  assert.ok(SRC_38.includes('.tw7-jembed .tw7-piece{position:absolute}') && SRC_38.includes('.tw7-jembed *{box-sizing:border-box}'),
    '内嵌舞台里便签/照片等仍绝对定位（不被 .tw7-note/.tw7-photo 的 relative 改成文档流）');
  assert.ok(SRC_38.includes('.tw7-note textarea{field-sizing:content;height:84px;min-height:84px;max-height:none;overflow-y:hidden')
    || (SRC_38.includes('.tw7-note textarea{field-sizing:content') && SRC_38.includes('min-height:84px')), '长便签随内容长高、不被固定高度裁掉');
  assert.ok(SRC_38.includes('.tw7-note{width:300px') && SRC_89E.includes('rows: (compact || tw7JournalCrowded(items)) ? 3 : 4'), '便签加宽并按拥挤页/短屏自适应行数');
  assert.ok(SRC_89E.includes('日记本 · 旅行手账') && SRC_89E.includes('tw7-diary-seal'), '手账页头统一为「日记本 · 旅行手账」+ 红蜡封');
  assert.ok(SRC_38.includes('tw7-veil-journal:before{animation:none!important;opacity:.5}'), '手账新增光尘有 reduced-motion 降级');
  assert.ok(SRC_89E.includes('function TwJournalBookV7') && SRC_89F.includes('function TwShopBookV7') && SRC_89G.includes('function TwMailboxV7'), '三件 V7 组件都在');
  // 89 接线（gacha-ui-lead 负责 89）：postbox 原地开 mailbox，gate 仍去邮局
  const gateIdx = SRC_89.indexOf("if (hot === 'gate')");
  const postIdx = SRC_89.indexOf("if (hot === 'postbox')");
  assert.ok(gateIdx > 0 && postIdx > gateIdx, '89 中 gate 与 postbox 已拆分两个分支');
  const gateBlock = SRC_89.slice(gateIdx, postIdx);
  assert.ok(gateBlock.includes("switchScene('post')"), 'gate 仍进 post 小邮局');
  const postBlock = SRC_89.slice(postIdx, postIdx + 500);
  assert.ok(postBlock.includes("type: 'mailbox'"), 'postbox 打开 mailbox overlay');
  assert.ok(!postBlock.includes('switchScene'), 'postbox 不得切场景');
  assert.ok(SRC_89.includes("typeof TwJournalBookV7 === 'function'") && SRC_89.includes("typeof TwShopBookV7 === 'function'") && SRC_89.includes("typeof TwMailboxV7 === 'function'"), '89 对 V7 做 typeof 优先 + 旧版兜底');
  assert.ok(SRC_89.includes("overlay.type === 'mailbox'"), '89 渲染 mailbox overlay');
  // 接口与数据锚点
  for (const s of ["'/life/journal-collage'", "'/life/journal-note'", 'data-v5-journal-card', 'data-v5-journal-card-kind', 'data-v5-journal-card-copy',
    'data-v5-journal-ticket', 'data-v5-journal-line', 'data-v5-journal-short', 'data-v5-journal-clue', 'data-v5-journal-reply', 'data-v5-journal-note',
    'data-v5-journal-save', 'data-v5-journal-status', 'data-v5-journal-entry', 'data-v5-journal-page', 'data-v5-journal-total', 'data-v5-journal-page-indicator', 'data-v5-journal-empty', 'data-v5-journal-city']) {
    if (s === 'data-v5-journal-page') assert.ok(SRC_89E.includes('data-v5-journal-page'), '缺锚点 ' + s);
    else if (s === 'data-v5-journal-total') assert.ok(SRC_89E.includes('data-v5-journal-total'), '缺锚点 ' + s);
    else assert.ok(SRC_89E.includes(s), '手账缺锚点 ' + s);
  }
  for (const s of ['data-v5-shop-wallet', 'data-v5-shop-slot', 'data-v5-shop-slot-item', 'data-v5-shop-item', 'data-v5-shop-price', 'data-v5-shop-buy', 'data-v5-shop-remove', 'data-v5-shop-note', 'data-v5-shop-empty', 'data-v5-action']) {
    assert.ok(SRC_89F.includes(s), '小铺缺锚点 ' + s);
  }
  assert.ok(SRC_89F.includes('shop-') && SRC_89F.includes('tw7Art') && SRC_89F.includes('slot-busy') && SRC_89F.includes('no-clover'), '小铺：商品图映射 + 错误码');
  assert.ok(SRC_89E.includes('Math.sqrt(dx * dx + dy * dy) <= 6'), '手账拖拽 6px 阈值');
  assert.ok(SRC_89F.includes('Math.sqrt(dx * dx + dy * dy) <= 6'), '小铺拖拽 6px 阈值');
  assert.ok(!SRC_89E.includes('data-v5-journal-note-wrap') && !SRC_89E.includes('tw-journal-note-input'), '不再用旧全宽表单骨架');
  // 旧 alert / 报表文案不得复活
  for (const w of OLD_ALERT) {
    assert.ok(!SRC_89E.includes(w), '手账不应出现旧文案：' + w);
    assert.ok(!SRC_89F.includes(w), '小铺不应出现旧文案：' + w);
  }
  assert.ok(!SRC_89E.includes('tw7-clue') || SRC_38.includes('.tw7-clue-paper'), '线索是纸片样式');
  assert.ok(!/tw-(?!7)/.test(SRC_89E + SRC_89F + SRC_89G), 'V7 组件只用 tw7- 类前缀（不碰旧 tw-*）');
  // 89 的 mailbox / journal / shop 新锚点与旧版兜底仍在
  assert.ok(SRC_89B.includes('function TwJournalBook') && SRC_89B.includes('function TwShopBook'), 'V6 旧版仍保留为兜底');
  for (const w of ['slot-busy', 'no-clover', 'bad-item', 'slot-empty', 'bad-action', 'readonly']) {
    assert.ok(SRC_89F.includes("'" + w + "'"), '小铺错误码映射：' + w);
  }
  for (const w of ['bad-entry', 'readonly']) assert.ok(SRC_89E.includes("'" + w + "'"), '手账/邮筒错误码映射：' + w);
});

test('V7 自动拼贴：确定性 / ≤16 件 / 5 类齐全 / 旧 entry 无 collage 也成立 / 存过 collage 优先且去重', () => {
  const entries = makeEntries();
  const h = makeHarness('journal');
  const auto = h.sandbox.__v7.tw7JournalAuto(entries[0], PCS, false);
  const auto2 = h.sandbox.__v7.tw7JournalAuto(entries[0], PCS, false);
  assert.deepEqual(auto, auto2, '同一 entry 自动拼贴必须确定');
  assert.ok(auto.length <= 16, '≤16 件');
  const kinds = new Set(auto.map((x) => x.kind));
  for (const k of ['ticket', 'card', 'copy', 'clue', 'note', 'reply', 'sticker']) assert.ok(kinds.has(k), '应有 ' + k);
  assert.equal(auto.filter((x) => x.kind === 'card').length, 4, '4 张卡');
  assert.equal(auto.filter((x) => x.kind === 'copy').length, 2, '两段短句（它写 + 路上）');
  assert.ok(auto.some((x) => x.kind === 'sticker' && x.ref === 'copy:c:lisbon'), '复本叠印贴纸');
  assert.ok(auto.some((x) => x.kind === 'sticker' && x.ref === 'postmark'), '邮戳贴纸仍在');
  assert.ok(!auto.some((x) => x.ref === 'leaf'), '旧压叶/鲨猪贴纸不再进自动拼贴');
  for (const it of auto) {
    assert.ok(it.id && it.x >= 0 && it.x <= 1000 && it.y >= 0 && it.y <= 1000, '坐标合法 ' + it.id);
    assert.ok(Math.abs(it.rot) <= 45 && it.z >= 0 && it.z <= 999, 'rot/z 合法');
  }
  assert.equal(new Set(auto.map((x) => x.id)).size, auto.length, 'id 唯一');
  // 紧凑档位同样确定、仍 ≤16
  const ca = h.sandbox.__v7.tw7JournalAuto(entries[0], PCS, true);
  assert.equal(ca.length, auto.length);
  assert.notDeepEqual(ca.map((x) => x.x), auto.map((x) => x.x), 'compact 有独立槽位');

  // 存过 collage：原样优先；缺件用自动补齐；重 id 去重
  const stored = [
    { id: 'ticket', kind: 'ticket', ref: 'ticket', x: 123, y: 456, rot: 12, z: 99 },
    { id: 'note', kind: 'note', ref: 'user', x: 700, y: 800, rot: 0, z: 88 },
    { id: 'ticket', kind: 'ticket', ref: 'ticket', x: 1, y: 1, rot: 0, z: 1 },
    { id: 'bogus', kind: 'nope', ref: '', x: 5, y: 5, rot: 0, z: 1 },
    { id: 'leaf', kind: 'sticker', ref: 'leaf', x: 50, y: 900, rot: 0, z: 5 },
  ];
  const merged = h.sandbox.__v7.tw7JournalItems(Object.assign({}, entries[0], { collage: stored }), PCS, false);
  assert.equal(merged.filter((x) => x.id === 'ticket').length, 1, '重复 id 去重');
  assert.equal(merged.find((x) => x.id === 'ticket').x, 123, '玩家摆的坐标优先');
  assert.equal(merged.find((x) => x.id === 'note').y, 800);
  assert.ok(merged.length <= 16);
  assert.ok(merged.some((x) => x.kind === 'card'), '缺的卡由自动拼贴补齐，内容不丢');
  assert.ok(!merged.some((x) => x.id === 'bogus'), '未知 kind 丢弃');
  assert.ok(!merged.some((x) => x.id === 'leaf' || x.ref === 'leaf'), '旧存档里的鲨猪贴纸读取时被过滤');
  // 极简页：只有 1 张卡、无 reply/clue，仍可拼贴
  const minimal = { id: 'j:mini', at: T1, cityName: '巴黎', ticket: { code: 'X', route: '巴黎' }, cardIds: ['c:kyoto'], copies: [] };
  const ma = h.sandbox.__v7.tw7JournalAuto(minimal, PCS, true);
  assert.ok(ma.some((x) => x.kind === 'ticket') && ma.some((x) => x.kind === 'note') && ma.filter((x) => x.kind === 'card').length === 1);
  assert.ok(!ma.some((x) => x.kind === 'reply') && !ma.some((x) => x.kind === 'clue'), '缺字段不渲染幽灵件');
});

// ═════════════════════════ 2. 手账渲染 / 交互 ═════════════════════════
test('手账 V7：一页拼贴（票根/短句/线索/回信/便签/4 卡/复本/贴纸）；读完整长文案；点卡开正反；空态', async () => {
  const h = makeHarness('journal');
  h.paint();
  const root = h.oneAttr('data-v5-overlay', 'journal');
  assert.equal(root.props['data-v5-journal-book'], '1');
  assert.equal(root.props['data-v7-journal'], '1');
  assert.equal(h.oneAttr('data-v7-journal-entry', 'j:T2:lisbon').props['data-v5-journal-total'], '2', 'entries 按 at 倒序');
  let text = h.text();
  for (const phrase of ['旅行手账', '第 2 趟 · 里斯本', '坡上的黄色电车', 'TKT-000001', '里斯本 · 第 2 次', '9月13日',
    '头一趟到利马，海边的雾比我想的厚；渔船没等到', '雾太大，渔船还没回', '第一次收录的明信片会变成邮票',
    '你上回写的「路上小心，慢慢走。」，我看到了。', '路上小心，慢慢走。', '它回你的', '它写的', '小抄', '复本', '到此一游']) {
    assert.ok(text.includes(phrase), '手账应出现：' + phrase);
  }
  assert.ok(!text.includes('鲨猪本猪') && h.byAttr('data-v5-journal-bongo').length === 0, '手账左下角鲨猪贴纸已删');
  assert.equal(h.byAttr('data-v5-journal-card').length, 4, '4 张卡缩略');
  assert.deepEqual(h.byAttr('data-v5-journal-card').map((n) => n.props['data-v5-journal-card']).slice().sort(), ['c:lisbon', 'f:grandma', 'o:ticket', 'p:lisbon'], '4 张卡都在（DOM 顺序按 z 叠放）');
  assert.equal(h.oneAttr('data-v5-journal-card-copy', '1').props['data-v5-journal-card-copy'], '1', '复本锚点');
  assert.equal(h.byAttr('data-v5-journal-line').length, 2, '两行短句');
  assert.ok(h.byAttr('data-v5-journal-clue').length === 1 && h.byAttr('data-v5-journal-reply').length === 1 && h.byAttr('data-v5-journal-short').length === 1);
  // 纯 draggable 纸片（≥ 8 件，全部 tabIndex 0）
  const pieces = h.byAttr('data-v7-piece');
  assert.ok(pieces.length >= 10, '纸片数量：' + pieces.length);
  assert.ok(pieces.every((p) => p.props.tabIndex === 0), '每张纸片键盘可达');
  assert.equal(pieces.length, h.byAttr('data-v7-journal-drag').length, '每张纸片有 drag id');
  // 旧表单骨架不存在
  assert.equal(h.byAttr('data-v5-journal-note').length, 1, '只有一个纸内 textarea');
  assert.ok(!text.includes('上一页 ‹') && !text.includes('1 / 2'), '不是报表分页');
  // 便签字数默认不常显；聚焦后才出现
  assert.equal(h.byAttr('data-v7-note-count').length, 0, '便签字数默认隐藏');
  let ta = h.oneAttr('data-v5-journal-note', '1');
  assert.equal(ta.props.value, '路上小心，慢慢走。');
  assert.equal(ta.props.maxLength, 60);
  assert.ok(ta.props.rows >= 3 && ta.props.rows <= 5, '便签按拥挤度给最少 3~4 行，再加 field-sizing 随内容长高');
  ta.props.onFocus();
  h.paint();
  assert.equal(h.byAttr('data-v7-note-count').length, 1, '聚焦后显示字数');
  assertClean(h, '手账第 1 页');

  // 点卡（没有拖动）→ onOpenCard(pc, page=0)
  await h.click(h.oneAttr('data-v5-journal-card', 'c:lisbon'));
  assert.deepEqual(h.opened, [{ id: 'c:lisbon', page: 0 }], '点卡开正反面并带原页');

  // 空手账：好看留白，无便签/保存按钮，不发请求
  const he = makeHarness('journal', { entries: [] });
  he.paint();
  assert.equal(he.byAttr('data-v5-journal-empty', '1').length, 1);
  assert.ok(he.text().includes('这页还没贴上东西'));
  assert.equal(he.byAttr('data-v5-journal-note').length, 0);
  assert.equal(he.byAttr('data-v5-journal-save').length, 0);
  await he.click(he.oneAttr('data-v5-action', 'close'));
  assert.equal(he.closed.length, 1, '空手账也能合上');
  assert.equal(he.calls.length, 0, '只看空手账不发请求');
});

test('手账 V7：便签保存（≤60 / 空清除 / 失败保留草稿）、字数只在聚焦/近上限显示、已压好印记', async () => {
  const h = makeHarness('journal');
  h.paint();
  let ta = h.oneAttr('data-v5-journal-note', '1');
  await h.change(ta, '慢慢走，别赶路。');
  assert.equal(h.oneAttr('data-v5-journal-note', '1').props.value, '慢慢走，别赶路。');
  await h.click(h.oneAttr('data-v5-journal-save', '1'));
  let call = h.calls.filter((c) => c.path === '/life/journal-note').slice(-1)[0];
  assert.deepEqual(call.body, { entryId: 'j:T2:lisbon', text: '慢慢走，别赶路。' });
  assert.ok(h.text().includes('贴上了'), '保存成功有短反馈');
  assert.ok(h.text().includes('贴牢了'), '便签出现贴牢了印记');
  assert.equal(h.byAttr('data-v5-journal-status', '1').length, 1);
  assert.equal(h.state.entries[0].userNote, '慢慢走，别赶路。');

  // 60 字截断 + 近上限才显字数
  const long = '一'.repeat(70);
  await h.change(h.oneAttr('data-v5-journal-note', '1'), long);
  assert.equal(h.oneAttr('data-v5-journal-note', '1').props.value.length, 60, '最多 60 字');
  assert.equal(h.byAttr('data-v7-note-count').length, 1, '≥50 字显示字数');
  assert.ok(h.text().includes('还能写 0 字'));

  // 失败：草稿不丢 + 错误短句
  h.setFail('readonly');
  await h.click(h.oneAttr('data-v5-journal-save', '1'));
  assert.equal(h.oneAttr('data-v5-journal-note', '1').props.value.length, 60, '失败后草稿仍在');
  assert.ok(h.text().includes('便签先留在手里'), '失败原因短反馈');
  assert.equal(h.state.entries[0].userNote, '慢慢走，别赶路。', '失败不改服务端');

  // 空文本 = 清除
  await h.change(h.oneAttr('data-v5-journal-note', '1'), '');
  await h.click(h.oneAttr('data-v5-journal-save', '1'));
  call = h.calls.filter((c) => c.path === '/life/journal-note').slice(-1)[0];
  assert.deepEqual(call.body, { entryId: 'j:T2:lisbon', text: '' });
  assert.equal(h.state.entries[0].userNote, undefined, '空文本清除');
  assert.ok(h.text().includes('那张便签撕掉了'));
  assertClean(h, '便签保存后');
  // 真实 60 字、含一次换行的便签：原样保存，不裁不改（显示高度由 field-sizing:content 自动长高）
  const sixty = '今天风好大，我把围巾又绕了一圈。\n下次出门记得带上那个会响的小铃铛，不然我老远听不见你说话的声音，可千万别忘了带上它呀。';
  assert.equal(Array.from(sixty).length, 60);
  await h.change(h.oneAttr('data-v5-journal-note', '1'), sixty);
  await h.click(h.oneAttr('data-v5-journal-save', '1'));
  const sixtyCall = h.calls.filter((c) => c.path === '/life/journal-note').slice(-1)[0];
  assert.equal(sixtyCall.body.text, sixty, '60 字含换行原样发到 /life/journal-note');
  assert.equal(h.state.entries[0].userNote, sixty, '重开读回同一段 60 字换行便签');
  assert.ok(h.text().includes('贴牢了'));
  assertClean(h, '60字换行便签');
});

test('手账 V7：键盘方向键挪纸片 → 600ms 内防抖存 collage；失败回滚；重开后读回；键盘 Delete 复位 / 重摆', async () => {
  const h = makeHarness('journal');
  h.paint();
  const before = h.oneAttr('data-v7-piece', 'card:c:lisbon');
  const x0 = parseFloat(before.props.style.left); const y0 = parseFloat(before.props.style.top);
  assert.ok(x0 > 55, '主卡默认在右半页');
  // 方向键 → 右移 8、下移 8
  await h.key(before, 'ArrowRight');
  await h.key(h.oneAttr('data-v7-piece', 'card:c:lisbon'), 'ArrowDown');
  const moved = h.oneAttr('data-v7-piece', 'card:c:lisbon');
  assert.ok(Math.abs(parseFloat(moved.props.style.left) - (x0 + 0.8)) < 0.01, 'ArrowRight 移 0.8% 页面');
  assert.ok(Math.abs(parseFloat(moved.props.style.top) - (y0 + 0.8)) < 0.01, 'ArrowDown 移 0.8% 页面');
  assert.equal(h.byAttr('data-v7-journal-hint', '1').length, 1, '提示不永久消失，随时还能看到');
  assert.equal(h.ls['tw7-journal-hinted'], '1', '提示记忆写入 localStorage');
  assert.equal(h.calls.filter((c) => c.path === '/life/journal-collage').length, 0, '防抖期间还没发请求');
  await h.runTimers(520);
  const cc = h.calls.filter((c) => c.path === '/life/journal-collage');
  assert.equal(cc.length, 1, '防抖 520ms 后发一次保存');
  assert.equal(cc[0].body.entryId, 'j:T2:lisbon');
  assert.ok(Array.isArray(cc[0].body.collage) && cc[0].body.collage.length >= 10 && cc[0].body.collage.length <= 16);
  const savedCard = cc[0].body.collage.find((it) => it.id === 'card:c:lisbon');
  assert.ok(savedCard && savedCard.x > 600 && savedCard.y > 150, '存的是挪过之后的位置');
  assert.ok(h.text().includes('摆好了'), '成功后页角小印记');
  assert.equal(h.byAttr('data-v7-journal-save-msg', '1').length, 1);

  // 模拟「关掉重开 / 刷新」：用服务端保存的 collage 重新挂载 → 位置一致
  const savedCollage = clone(cc[0].body.collage);
  const entries2 = makeEntries();
  entries2[0].collage = savedCollage;
  const hr = makeHarness('journal', { entries: entries2 });
  hr.paint();
  const reopened = hr.oneAttr('data-v7-piece', 'card:c:lisbon');
  assert.equal(reopened.props.style.left, (savedCard.x / 10) + '%', '重开后位置来自 entry.collage');
  assert.equal(reopened.props.style.top, (savedCard.y / 10) + '%');
  assert.equal(hr.oneAttr('data-v7-piece', 'card:c:lisbon').props.style.zIndex, Math.round(savedCard.z));

  // 失败回滚：再挪一次，服务端 readonly → 纸片回原位 + 错误提示
  await h.key(h.oneAttr('data-v7-piece', 'card:c:lisbon'), 'ArrowLeft');
  const xBeforeFail = parseFloat(h.oneAttr('data-v7-piece', 'card:c:lisbon').props.style.left);
  h.setFail('readonly');
  await h.runTimers(520);
  assert.equal(h.byAttr('data-v7-journal-save-state', 'error').length, 1, '失败状态');
  assert.ok(h.text().includes('纸片先滑回去'), '失败短反馈');
  assert.equal(parseFloat(h.oneAttr('data-v7-piece', 'card:c:lisbon').props.style.left), x0 + 0.8, '失败后回滚到上次确认的位置');
  assert.notEqual(xBeforeFail, x0 + 0.8);

  // Delete 复位单张；「重摆」全部回自动槽位
  await h.key(h.oneAttr('data-v7-piece', 'card:c:lisbon'), 'Delete');
  assert.ok(Math.abs(parseFloat(h.oneAttr('data-v7-piece', 'card:c:lisbon').props.style.left) - x0) < 0.01, 'Delete 回到自动位置');
  await h.click(h.oneAttr('data-v7-journal-reset', 'all'));
  assert.ok(h.text().includes('再点一下，全部摊回原样'), '摊回原样先要确认，不一键抹掉');
  assert.equal(h.oneAttr('data-v7-journal-reset', 'all').props['data-v7-journal-reset'], 'all', '仍可再点确认');
  await h.click(h.oneAttr('data-v7-journal-reset', 'all'));
  assert.equal(h.byAttr('data-v7-journal-save-msg', '1').length, 0);

  // 键盘 Enter 开卡（不靠鼠标）
  h.opened.length = 0;
  await h.key(h.oneAttr('data-v5-journal-card', 'f:grandma'), 'Enter');
  assert.deepEqual(h.opened, [{ id: 'f:grandma', page: 0 }], 'Enter 开卡');
  assertClean(h, '手账键盘后');
});

test('手账 V7：真实 pointer 拖拽（跟手/边界/抬层）；拖 >6px 不误触开卡；点卡仍开；保存走 collage', async () => {
  const h = makeHarness('journal');
  h.paint();
  const card = h.oneAttr('data-v5-journal-card', 'c:lisbon');
  const style = card.props.style;
  const x = parseFloat(style.left) / 100 * 800 + 100;
  const y = parseFloat(style.top) / 100 * 460 + 60;
  // 拖 (x,y) → (x+80,y+46)  （页面坐标 +100, +100）
  await h.pointerDrag(card, { x, y }, { x: x + 80, y: y + 46 });
  const dragged = h.oneAttr('data-v7-piece', 'card:c:lisbon');
  assert.ok(parseFloat(dragged.props.style.left) > parseFloat(style.left) + 9, '跟手：left 增大');
  assert.ok(parseFloat(dragged.props.style.top) > parseFloat(style.top) + 9, '跟手：top 增大');
  assert.equal(h.opened.length, 0, '拖 >6px 不得触发开卡');
  await h.runTimers(520);
  const cc = h.calls.filter((c) => c.path === '/life/journal-collage').slice(-1)[0];
  assert.ok(cc, '拖完防抖保存');
  const it = cc.body.collage.find((z) => z.id === 'card:c:lisbon');
  assert.ok(it.x > 700 && Math.abs(it.y - 245) < 8, '保存坐标来自拖拽（x≈731, y≈245，拥挤页首卡槽位）实际 ' + JSON.stringify(it));
  assert.ok(it.z >= 35, '拖完抬到最上层');

  // 拖后残留 click 被吞（同一次 pointerup 后浏览器会派发 click）
  card.props.onClick({ target: card, currentTarget: card, stopPropagation() {} });
  h.paint();
  assert.equal(h.opened.length, 0, '拖后的 click 被吞掉');
  // 没有 pointerdown 的新一次点击（浏览器里会 pointerdown 重置）→ 再点可开
  await h.click(h.oneAttr('data-v5-journal-card', 'c:lisbon'));
  assert.deepEqual(h.opened, [{ id: 'c:lisbon', page: 0 }], '下一次正常点击仍能开卡');

  // 边界约束：把票根拖到页面右上角之外 → 被夹在页内
  const ticket = h.oneAttr('data-v7-piece', 'ticket');
  await h.pointerDrag(ticket, { x: 300, y: 140 }, { x: 3000, y: 4000 });
  const tl = parseFloat(h.oneAttr('data-v7-piece', 'ticket').props.style.left);
  const tt = parseFloat(h.oneAttr('data-v7-piece', 'ticket').props.style.top);
  assert.ok(tl <= 98 && tt <= 98, '拖出页外被夹回页面内（left ' + tl + ', top ' + tt + '）');
  assert.ok(h.oneAttr('data-v7-piece', 'ticket').props.className.includes('tw7-ticket'));
  assertClean(h, '拖拽后');
});

test('手账 V7：翻页（按钮/键盘/点输入框不翻）、翻页前 flush 保存、草稿不串页、Esc/关闭回原页', async () => {
  const h = makeHarness('journal');
  h.paint();
  // 挪一下 → 立刻翻页：应先 flush 旧页的保存
  await h.key(h.oneAttr('data-v7-piece', 'ticket'), 'ArrowRight');
  await h.click(h.oneAttr('data-v5-action', 'journal-next'));
  assert.equal(h.byAttr('data-v5-journal-entry', 'j:T1:kyoto').length, 1, '翻到更早一趟');
  const flushCall = h.calls.filter((c) => c.path === '/life/journal-collage')[0];
  assert.ok(flushCall && flushCall.body.entryId === 'j:T2:lisbon', '翻页前 flush 旧页 collage（旧 entryId）');
  assert.ok(h.text().includes('京都') && h.text().includes('你上回写的「慢慢走」，我看到了。'));
  assert.ok(h.text().includes('第 1 趟 · 京都'));
  assert.equal(h.oneAttr('data-v5-journal-note', '1').props.value, '', '第 2 页没有便签草稿（不串页）');
  assert.equal(h.byAttr('data-v5-journal-card').length, 1);
  // 在文本框里按 ← 不翻页（仍是京都），方向键只属于光标
  h.oneAttr('data-v5-journal-note', '1').props.onKeyDown({ key: 'ArrowLeft', stopPropagation() {} });
  h.paint();
  assert.equal(h.byAttr('data-v5-journal-entry', 'j:T1:kyoto').length, 1, '输入框里 ← 不翻页');
  // 键盘 ← 回上一页（焦点不在输入框）
  await h.key(h.oneAttr('data-v5-overlay', 'journal'), 'ArrowLeft');
  assert.equal(h.byAttr('data-v5-journal-entry', 'j:T2:lisbon').length, 1, '键盘 ← 翻回');
  // 首页上一页 disabled
  assert.equal(h.oneAttr('data-v5-action', 'journal-prev').props.disabled, true);
  // Esc 关闭
  await h.key(h.oneAttr('data-v5-overlay', 'journal'), 'Escape');
  assert.equal(h.closed.length, 1, 'Esc 调 onClose（由 89 决定回册页/桌面）');
  // 初始页 props
  const h2 = makeHarness('journal', { initialPage: 1 });
  h2.paint();
  assert.equal(h2.byAttr('data-v5-journal-entry', 'j:T1:kyoto').length, 1, 'initialPage 进入原页（自册子回跳）');
});

// ═════════════════════════ 3. 三叶草小铺 ═════════════════════════
test('小铺 V7：摊位实物（5 图/5 名/5 价签）+ 三袋 + 罐；常态无效果文案，选中才出 1 行吊牌；选/买/装袋/取下全流程', async () => {
  const h = makeHarness('shop');
  h.paint();
  const root = h.oneAttr('data-v5-overlay', 'shop');
  assert.equal(root.props['data-v5-shop-book'], '1');
  assert.equal(root.props['data-v5-shop-wallet'], '23');
  assert.equal(h.byAttr('data-v5-shop-item').length, 5, '5 件商品');
  assert.deepEqual(h.byAttr('data-v5-shop-slot').map((n) => n.props['data-v5-shop-slot']), ['bento', 'tool', 'charm']);
  assert.equal(h.byAttr('data-v5-shop-slot-item').filter((n) => n.props['data-v5-shop-slot-item']).length, 0, '初始三袋空');
  assert.equal(h.byAttr('data-v5-shop-art').length, 5, '5 件都有商品图槽');
  for (const id of ['bento_short', 'bento_long', 'lantern', 'camera', 'charm']) {
    assert.ok(h.byAttr('data-v5-shop-item', id).length === 1, '商品 ' + id);
    assert.equal(h.oneAttr('data-v5-shop-art', id).props['data-v5-shop-art'], id);
  }
  // 商品图走 shop-<id>.png；不是 emoji 主视觉
  const imgs = hostNodes(h.tree).filter((n) => n.type === 'img');
  assert.equal(imgs.length, 5, '5 张真实商品图');
  assert.ok(imgs.every((im) => /shop-[a-z_]+\.png$/.test(im.props.src)), '图地址 /life/art/shop-<id>.png');
  let text = h.text();
  for (const phrase of ['三叶草小铺', '出门前，挑一样', '饭团便当', '丰盛便当', '小提灯', '小相机', '四叶护身符', '旧 行 囊', '行粮', '随身物', '护身符', '三叶草']) assert.ok(text.includes(phrase), '小铺应出现：' + phrase);
  // 常态：不铺 5 段效果，无旧说明/旧禁用原因
  assert.equal(h.byAttr('data-v5-shop-desc').length, 0, '未选中没有效果说明');
  for (const old of ['先取下', '行粮改这趟的远近', '三叶草不够就去院子采一株', '和家里寄的便当不是一回事', '小铺里的东西', '这趟行囊']) assert.ok(!text.includes(old), '旧说明不应常驻：' + old);
  assertClean(h, '小铺默认');

  // 选中相机 → 1 行吊牌 + 价格 + 装进行囊；随身物袋高亮
  await h.click(h.oneAttr('data-v7-shop-pick', 'camera'));
  assert.equal(h.byAttr('data-v5-shop-desc').length, 1, '选中才出 1 行吊牌');
  assert.ok(h.text().includes('这趟会多带一张「随手拍」明信片。'));
  assert.ok(h.byAttr('data-v7-shop-tag', 'camera').length === 1);
  const buyBtn = h.oneAttr('data-v5-shop-buy', 'camera');
  assert.equal(!!buyBtn.props.disabled, false, '够钱/槽空时可买');
  assert.equal(h.oneAttr('data-v7-shop-slot', 'tool').props['data-v7-shop-over'], '0');

  // 点「装进行囊」→ /life/shop buy → 扣款 23→9、入袋、已取走、短反馈
  await h.click(buyBtn);
  const buyCall = h.calls.find((c) => c.path === '/life/shop');
  assert.deepEqual(buyCall.body, { action: 'buy', id: 'camera' });
  assert.equal(h.state.shop.wallet, 9);
  assert.equal(h.oneAttr('data-v5-overlay', 'shop').props['data-v5-shop-wallet'], '9', '钱包同步后端');
  assert.equal(h.oneAttr('data-v5-shop-slot-item', 'camera').props['data-v5-shop-slot'], 'tool');
  assert.equal(h.oneAttr('data-v5-shop-slot-item', 'camera').props['data-v5-shop-slot-item'], 'camera');
  assert.ok(h.text().includes('装进行囊：小相机'), '入袋短反馈');
  assert.ok(h.byAttr('data-v7-shop-wallet-num').length === 1);
  // 买完把货品留在原摊位置，但挂「已取走」+ 变暗
  assert.ok(h.byAttr('data-v7-shop-lot', 'camera').length === 1);
  assert.ok(h.byAttr('data-v7-shop-lot', 'camera')[0].props.className.includes('is-owned'));
  assert.ok(h.text().includes('已取走'));
  // 吊牌收起；点「已被取走」的商品 → 吊牌说明已装好，CTA 不可用
  await h.click(h.oneAttr('data-v7-shop-pick', 'camera'));
  const ownedBtn = h.oneAttr('data-v5-shop-buy', 'camera');
  assert.equal(ownedBtn.props.disabled, true, '已装上时买下按钮 disabled');
  assert.ok(h.text().includes('已经在行囊里了'));
  // 点已装袋的袋口 → remove → 全额退款 14、物品回摊
  await h.click(h.oneAttr('data-v5-shop-remove', 'tool'));
  const rmCall = h.calls.filter((c) => c.path === '/life/shop').slice(-1)[0];
  assert.deepEqual(rmCall.body, { action: 'remove', slot: 'tool' });
  assert.equal(h.state.shop.wallet, 23);
  assert.equal(h.oneAttr('data-v5-overlay', 'shop').props['data-v5-shop-wallet'], '23');
  assert.equal(h.oneAttr('data-v5-shop-slot', 'tool').props['data-v5-shop-slot-item'], '');
  assert.ok(h.text().includes('退回 14 株三叶草'));
  assert.ok(!h.text().includes('已取走'), '取下后回摊，不再已取走');
  assert.ok(h.state.shop.pack.tool === null);
  assertClean(h, '小铺买退后');
  assert.ok(h.calls.every((c) => c.path === '/life/shop'), '小铺只走 /life/shop，绝不碰 /bento');
});

test('小铺 V7：余额不足 / 槽满用物件状态 + 一次场景反馈（不常驻）；失败回滚；空钱包仍好看可摸罐', async () => {
  // 余额不足：3 株，选相机 → tag CTA disabled 且写明差多少 + 场景气泡；不发请求
  const hp = makeHarness('shop', { shop: makeShop({ wallet: 3 }) });
  hp.paint();
  await hp.click(hp.oneAttr('data-v7-shop-pick', 'camera'));
  const poorBtn = hp.oneAttr('data-v5-shop-buy', 'camera');
  assert.equal(poorBtn.props.disabled, true, '余额不足 CTA 禁用');
  assert.equal(poorBtn.props['data-v7-shop-why'], 'no-clover');
  assert.ok(hp.text().includes('还差 11 株'), '价格签/吊牌写明差额');
  assert.equal(hp.byAttr('data-v5-shop-note', '1').length, 1, '一次性场景气泡出现');
  assert.ok(hp.text().includes('三叶草还差 11 株'));
  assert.equal(hp.calls.length, 0, '余额不足不发请求、不扣款');
  assert.equal(hp.state.shop.wallet, 3);
  // 气泡会自动淡出（不常驻）：跑 2800ms 定时器后消失
  await hp.runTimers(2800);
  assert.equal(hp.byAttr('data-v5-shop-note').length, 0, '场景反馈一次性，不常驻');
  assertClean(hp, '小铺余额不足');

  // 槽满：先装相机（14），再选提灯（12）→ CTA 禁用 + 气泡「随身物满了」；不发第二次 buy
  const hf = makeHarness('shop');
  hf.paint();
  await hf.click(hf.oneAttr('data-v7-shop-pick', 'camera'));
  await hf.click(hf.oneAttr('data-v5-shop-buy', 'camera'));
  const callsAfterBuy = hf.calls.length;
  await hf.click(hf.oneAttr('data-v7-shop-pick', 'lantern'));
  const fullBtn = hf.oneAttr('data-v5-shop-buy', 'lantern');
  assert.equal(fullBtn.props.disabled, true, '槽满 CTA 禁用');
  assert.equal(fullBtn.props['data-v7-shop-why'], 'slot-busy');
  assert.ok(hf.text().includes('这格已经装着了'));
  assert.ok(hf.text().includes('「随身物」的布袋已经装满了'), '一次场景反馈说明槽满');
  assert.equal(hf.calls.length, callsAfterBuy, '槽满不再发请求');
  // 给对应槽 class 高亮/束紧状态
  assert.ok(hf.oneAttr('data-v7-shop-slot', 'tool').props.className.includes('is-filled'));
  assertClean(hf, '小铺槽满');

  // 服务端失败 no-clover → 回滚视觉、不扣款、不改槽、不误报已装
  const he = makeHarness('shop');
  he.paint();
  await he.click(he.oneAttr('data-v7-shop-pick', 'charm'));
  he.setFail('no-clover');
  await he.click(he.oneAttr('data-v5-shop-buy', 'charm'));
  assert.ok(he.text().includes('三叶草不够'), '服务端失败短反馈');
  assert.equal(he.oneAttr('data-v5-overlay', 'shop').props['data-v5-shop-wallet'], '23', '失败不扣款');
  assert.equal(he.oneAttr('data-v5-shop-slot', 'charm').props['data-v5-shop-slot-item'], '', '失败不改槽');
  assert.ok(!he.text().includes('装进行囊：'), '买下失败不误报装进行囊');
  he.setNetwork();
  await he.click(he.oneAttr('data-v5-shop-buy', 'charm'));
  assert.ok(he.text().includes('没连上'), '断网短反馈');
  assert.equal(he.oneAttr('data-v5-overlay', 'shop').props['data-v5-shop-wallet'], '23', '断网不扣款');

  // 空钱包：罐子空态 + 点罐提示；仍能选中看吊牌（差额明确）
  const hz = makeHarness('shop', { shop: makeShop({ wallet: 0 }) });
  hz.paint();
  assert.ok(hz.oneAttr('data-v7-shop-jar', '1').props.className.includes('is-empty'), '空罐状态');
  assert.equal(hz.byAttr('data-v7-shop-wallet-num')[0].props.children, '0');
  await hz.click(hz.oneAttr('data-v7-shop-jar', '1'));
  assert.ok(hz.text().includes('罐子空空的'), '摸空罐提示');
  await hz.click(hz.oneAttr('data-v7-shop-pick', 'bento_short'));
  assert.ok(hz.text().includes('还差 5 株'));
  assert.equal(hz.oneAttr('data-v5-shop-buy', 'bento_short').props.disabled, true);
  assert.equal(hz.calls.length, 0);
  assertClean(hz, '小铺空钱包');
});

test('小铺 V7：真实真图版 fixture 对照（默认空袋 → 买 → 取）；空摊降级；Esc 关闭；错误码兜底', async () => {
  // 空摊（罕见）：木台小纸条 + 仍能关
  const h0 = makeHarness('shop', { shop: { wallet: 4, items: [], pack: null } });
  h0.paint();
  assert.equal(h0.byAttr('data-v5-shop-empty', '1').length, 1);
  assert.ok(h0.text().includes('摊上今天空着'));
  await h0.click(h0.oneAttr('data-v5-action', 'close'));
  assert.equal(h0.closed.length, 1);

  // 买下后以后端 shop 为准（钱包/槽/已取走同步）
  const h = makeHarness('shop');
  h.paint();
  await h.click(h.oneAttr('data-v7-shop-pick', 'bento_short'));
  await h.click(h.oneAttr('data-v5-shop-buy', 'bento_short'));
  assert.equal(h.oneAttr('data-v5-overlay', 'shop').props['data-v5-shop-wallet'], '18');
  assert.equal(h.state.shop.wallet, 18);
  // Esc：先收吊牌，再关小铺（不误关）
  await h.click(h.oneAttr('data-v7-shop-pick', 'bento_long'));
  await h.key(h.oneAttr('data-v5-overlay', 'shop'), 'Escape');
  assert.equal(h.closed.length, 0, 'Esc 第一次只收吊牌');
  await h.key(h.oneAttr('data-v5-overlay', 'shop'), 'Escape');
  assert.equal(h.closed.length, 1, 'Esc 再关小铺');
  assertClean(h, '小铺 Esc');
});

// ═════════════════════════ 4. 小邮筒 ═════════════════════════
test('小邮筒 V7：原地信箱（不切 post）；away 文案；留一句 → /life/journal-note 对最新页 → 已投递/等它回来；回信/最近便签', async () => {
  const h = makeHarness('mailbox', { status: 'away', unseenReturns: 0 });
  h.paint();
  const root = h.oneAttr('data-v5-overlay', 'mailbox');
  assert.equal(root.props['data-v7-mailbox'], '1');
  assert.equal(root.props['data-v7-mail-has-entry'], '1');
  assert.equal(root.props['data-v7-mail-away'], '1');
  assert.equal(root.props['data-v7-mail-unseen'], '0');
  let text = h.text();
  for (const phrase of ['小邮筒', '慢 递', 'TO · 正在路上的它', '给正在路上的它', '第 2 趟 · 里斯本', '9月13日', '它 上 次 回 你', '你上回写的「路上小心，慢慢走。」，我看到了。', '最 近 便 签', '路上小心，慢慢走。', '投进邮筒']) {
    assert.ok(text.includes(phrase), '邮筒应出现：' + phrase);
  }
  assert.equal(h.byAttr('data-v7-mail-unseen-hint').length, 0, 'away 时不该出现屋里邮包提示');
  assert.equal(h.oneAttr('data-v7-mail-input', '1').props.value, '路上小心，慢慢走。', '预填最新页便签');
  assert.equal(h.oneAttr('data-v7-mail-entry', 'j:T2:lisbon').props['data-v7-mail-entry'], 'j:T2:lisbon', '目标是手账最新页');
  // 改写并投递
  await h.change(h.oneAttr('data-v7-mail-input', '1'), '路上凉，记得把围巾围好。');
  assert.equal(h.byAttr('data-v7-mail-count').length, 0, '字数默认收起');
  await h.click(h.oneAttr('data-v7-mail-send', '1'));
  const call = h.calls.find((c) => c.path === '/life/journal-note');
  assert.ok(call, '走 /life/journal-note');
  assert.deepEqual(call.body, { entryId: 'j:T2:lisbon', text: '路上凉，记得把围巾围好。' });
  assert.equal(h.state.entries[0].userNote, '路上凉，记得把围巾围好。');
  assert.ok(h.text().includes('投进邮筒了') && h.text().includes('等它回来会读到'), '投递反馈');
  assert.equal(h.byAttr('data-v7-mail-msg', '1').length, 1);
  assert.ok(h.byClass('tw7-sent-stamp').length === 1, '已投递邮戳');
  assert.ok(h.text().includes('已 投 递'));
  assert.ok(h.text().includes('路上凉，记得把围巾围好。'), '最近便签同步');
  assert.ok(h.said.some((x) => x.includes('小邮筒收下')), 'onSay 场景短句');
  assert.equal(h.closed.length, 0, '投递不关邮筒、不切场景');
  assert.ok(h.calls.every((c) => c.path === '/life/journal-note'), '邮筒只读/写手账便签，不复制邮局接口');
  // 已寄出后按钮禁用（不能反复重投同一句）；改字后恢复
  let sentBtn = h.oneAttr('data-v7-mail-send', '1');
  assert.equal(sentBtn.props.disabled, true, '已投递后按钮禁用');
  assert.ok(h.text().includes('已寄出'));
  await h.change(h.oneAttr('data-v7-mail-input', '1'), '路上凉，记得把围巾围好。');
  // 改成同一句也算改过（sent 复位）→ 能再寄；把内容改成空 → 取下便签
  assert.equal(h.oneAttr('data-v7-mail-send', '1').props.disabled, false, '文本变动后可再寄');
  await h.change(h.oneAttr('data-v7-mail-input', '1'), '');
  await h.click(h.oneAttr('data-v7-mail-send', '1'));
  const clearCall = h.calls.filter((c) => c.path === '/life/journal-note').slice(-1)[0];
  assert.deepEqual(clearCall.body, { entryId: 'j:T2:lisbon', text: '' });
  assert.equal(h.state.entries[0].userNote, undefined);
  assert.ok(h.text().includes('便签取下来了'));
  // 再点发送（空 + 无便签）→ 优雅提示，不发请求
  const nCalls = h.calls.length;
  await h.click(h.oneAttr('data-v7-mail-send', '1'));
  assert.equal(h.calls.length, nCalls, '没写字不发请求');
  assert.ok(h.text().includes('还没写呢'));
  // 关闭 / Esc
  await h.click(h.oneAttr('data-v7-mail-close', '1'));
  assert.equal(h.closed.length, 1);
  assertClean(h, '邮筒');

  // 在家：不是「正在路上」；便签收进手账、下次出门才读；屋里邮包是可读不可点的纯信息
  const hh = makeHarness('mailbox', { status: 'home', unseenReturns: 2 });
  hh.paint();
  const hr = hh.oneAttr('data-v5-overlay', 'mailbox');
  assert.equal(hr.props['data-v7-mail-away'], '0');
  assert.equal(hr.props['data-v7-mail-unseen'], '2');
  const ht = hh.text();
  for (const phrase of ['TO · 下一次出门的它', '给下一次上路的它', '收进手账', '屋里还留着 2 个邮包']) assert.ok(ht.includes(phrase), '在家文案应出现：' + phrase);
  assert.ok(!ht.includes('正在路上的它'), '在家不应写「正在路上的它」');
  assert.ok(!ht.includes('等它回来会读到'), '在家不应写「等它回来会读到」');
  assert.equal(hh.byAttr('data-v7-mail-unseen-hint').length, 1);
  assert.equal(hh.byAttr('data-v7-mail-unseen-hint')[0].type, 'span', '邮包提示是纯信息，不是死按钮');
  await hh.change(hh.oneAttr('data-v7-mail-input', '1'), '下次出门，记得带伞。');
  await hh.click(hh.oneAttr('data-v7-mail-send', '1'));
  assert.ok(hh.text().includes('收进手账了') && hh.text().includes('下次出门它会读到'), '在家投递反馈');
  assert.ok(hh.text().includes('记 下 了'), '在家盖「记下了」章');
  assert.equal(hh.oneAttr('data-v7-mail-send', '1').props.disabled, true, '投递后禁用');
  assert.ok(hh.text().includes('已收好'));
  assert.equal(hh.state.entries[0].userNote, '下次出门，记得带伞。');
  assertClean(hh, '邮筒在家');
});

test('小邮筒 V7：无手账页 → 优雅空信纸（无 textarea/发送，不发请求）；发送失败保留草稿；键盘 Ctrl+Enter 投递；不出现邮局/切场景', async () => {
  const he = makeHarness('mailbox', { entries: [], unseenReturns: 0, status: 'home' });
  he.paint();
  assert.equal(he.byAttr('data-v7-mail-empty', '1').length, 1);
  assert.equal(he.byAttr('data-v7-mail-input').length, 0, '无手账页不给空表单');
  assert.equal(he.byAttr('data-v7-mail-send').length, 0);
  assert.ok(he.text().includes('手账还没有第一页'));
  assert.ok(he.text().includes('信纸先压在邮筒底下'));
  assert.ok(he.text().includes('TO · 下一次出门的它'), '空信纸在家文案');
  assert.ok(he.text().includes('等它下次出门，这页就会有第一句回信。'));
  assert.equal(he.byAttr('data-v7-mail-unseen-hint').length, 0, '没有邮包不显示提示');
  await he.key(he.oneAttr('data-v5-overlay', 'mailbox'), 'Escape');
  assert.equal(he.closed.length, 1);
  assert.equal(he.calls.length, 0, '空信纸不发请求');
  assertClean(he, '空邮筒');

  // 发送失败：草稿/正文不丢 + 短反馈；随后 Ctrl+Enter 重试成功
  const h = makeHarness('mailbox');
  h.paint();
  await h.change(h.oneAttr('data-v7-mail-input', '1'), '到那边记得吃饭。');
  h.setFail('readonly');
  await h.click(h.oneAttr('data-v7-mail-send', '1'));
  assert.equal(h.oneAttr('data-v7-mail-input', '1').props.value, '到那边记得吃饭。', '失败后草稿保留');
  assert.ok(h.text().includes('存档只读'));
  await h.key(h.oneAttr('data-v5-overlay', 'mailbox'), 'Enter', { ctrlKey: true, target: h.oneAttr('data-v7-mail-input', '1') });
  const okCall = h.calls.filter((c) => c.path === '/life/journal-note').slice(-1)[0];
  assert.deepEqual(okCall.body, { entryId: 'j:T2:lisbon', text: '到那边记得吃饭。' });
  assert.equal(h.state.entries[0].userNote, '到那边记得吃饭。');
  // 场景不变量：无切场景 / 无 post / 无机器 / 无领取
  const all = (h.text() + ' ' + h.strings().join(' ')).toLowerCase();
  for (const bad of ['switchscene', 'capsule', '扭蛋', '机器', '领取', '邮票']) assert.ok(!all.includes(bad), '邮筒不复制邮局：' + bad);
  assertClean(h, '邮筒失败重试');
  // 再测：journal-note 失败不触发 onSay 成功语
  const h2 = makeHarness('mailbox');
  h2.paint();
  h2.setNetwork();
  await h2.click(h2.oneAttr('data-v7-mail-send', '1'));
  assert.ok(h2.text().includes('没连上'), '断网短反馈');
  assert.equal(h2.said.length, 0, '失败不报成功');
  assert.equal(h2.oneAttr('data-v7-mail-input', '1').props.value, '路上小心，慢慢走。', '断网草稿仍在');
});

test('V7 集成契约：89 的 mailbox / journal / shop 接线不复制邮局；旧 V6 仍在；新流程互不覆盖（collage vs userNote）', () => {
  // 89 的 mailbox overlay 分支：onClose 直接 closeOverlay（原地），不切 scene
  const mb = SRC_89.indexOf("overlay.type === 'mailbox'");
  assert.ok(mb > 0, '89 有 mailbox overlay 分支');
  const mbBlock = SRC_89.slice(mb, mb + 900);
  assert.ok(mbBlock.includes('TwMailboxV7') || mbBlock.includes('MailboxC'), '89 挂 TwMailboxV7/MailboxC');
  assert.ok(mbBlock.includes('onClose'), 'mailbox 可关');
  assert.ok(!mbBlock.includes('switchScene') && !mbBlock.includes("scene: 'post'"), 'mailbox 不切 post');
  // 89 的 postbox 分支只 setOverlay({type:'mailbox'})；gate 分支才 switchScene('post')
  assert.ok(/if \(hot === 'postbox'\)[\s\S]{0,160}type: 'mailbox'/.test(SRC_89), 'postbox → mailbox');
  assert.ok(/if \(hot === 'gate'\)[\s\S]{0,200}switchScene\('post'\)/.test(SRC_89), 'gate → post');
  // 手账默认从册子来（initialPage / onClose 回册），桌面独立入口由 89 负责（源码检查现有接线）
  assert.ok(SRC_89.includes('initialPage: twNum(overlay.initialPage, 0)') && SRC_89.includes('onOpenCard'), '手账 initialPage / onOpenCard 接线');
  assert.ok(SRC_89.includes('closeJournal'), '手账关闭回原处（册页）');
  // 互不覆盖：collage 端点只带 entryId+collage；note 端点只带 entryId+text
  const collageBlock = SRC_89E.slice(SRC_89E.indexOf("'/life/journal-collage'"), SRC_89E.indexOf("'/life/journal-collage'") + 120);
  assert.ok(collageBlock.includes('entryId') && collageBlock.includes('collage') && !collageBlock.includes('text'), 'collage 请求不夹带 text');
  const noteBlock = SRC_89E.slice(SRC_89E.indexOf("'/life/journal-note'") - 40, SRC_89E.indexOf("'/life/journal-note'") + 100);
  assert.ok(noteBlock.includes('entryId') && noteBlock.includes('text') && !noteBlock.includes('collage'), 'note 请求不夹带 collage');
  // 小铺/邮筒不修改 journal 的 userNote/collage 交叉字段
  assert.ok(!SRC_89F.includes('/life/journal-note') && !SRC_89F.includes('/life/journal-collage'), '小铺不写手账');
  assert.ok(!SRC_89G.includes('/life/shop') && !SRC_89G.includes('/life/journal-collage'), '邮筒不写小铺/collage');
});

test('V7 手账 away 在途态：页头小签 + 空手账提示；不再有篇章页签', async () => {
  const h = makeHarness('journal', { away: true });
  h.paint();
  assert.equal(h.byAttr('data-v5-diary-journal-tab').length, 0, '不做双篇章页签');
  assert.equal(h.byAttr('data-v5-journal-away', '1').length, 1, 'away 页头显示在途');
  assert.ok(h.text().includes('它还没回来'));
  assert.equal(h.calls.length, 0, '切篇章不发请求');
  assert.equal(h.closed.length, 0, '打开不会自己关');

  const h0 = makeHarness('journal', { entries: [], away: true });
  h0.paint();
  assert.ok(h0.text().includes('它还没回来'), 'away 空手账显示在途');
  assert.ok(!h0.text().includes('先翻翻日记'), 'away 日记本打开就是手账，不再让用户翻另一套');
  assert.equal(h0.byAttr('data-v5-journal-empty').length, 1);
  assert.ok(/\.tw7-jaway\{/.test(SRC_38), 'V7 在途小签样式在 38');
  assert.ok(!SRC_89E.includes('data-v5-diary-journal-tab') && SRC_89E.includes('data-v5-journal-away'), 'V7 手账：不设篇章页签，保留在途状态');
});

test('V7 手账页接入统一日记本：ordinal 趟次、外部 nav 翻页（按钮/键盘）、隐藏 1/1 页号', async () => {
  const calls = [];
  const nav = {
    canPrev: true, canNext: true,
    onPrev: () => { calls.push('prev'); },
    onNext: () => { calls.push('next'); },
  };
  const h = makeHarness('journal', { ordinal: 3, nav });
  h.paint();
  assert.ok(h.text().includes('第 3 趟 · 里斯本'), '统一时间线传入原始趟次序号');
  assert.ok(h.text().includes('日记本 · 旅行手账'), '手账页头与日常日记同一套「日记本」品牌');
  assert.equal(h.byClass('tw7-diary-seal').length, 1, '手账页头有与日常篇同款红蜡封');
  assert.equal(h.byAttr('data-v5-journal-page-indicator').length, 0, '统一书里不显示单页 1 / 1 页号');
  assert.ok(h.text().includes('日记 · 旅行手账'), '统一书里的手账页标');
  await h.click(h.oneAttr('data-v5-action', 'journal-prev'));
  assert.deepEqual(calls, ['prev'], '手账上一页走统一时间线');
  await h.click(h.oneAttr('data-v5-action', 'journal-next'));
  assert.deepEqual(calls, ['prev', 'next'], '手账下一页走统一时间线');
  await h.key(h.oneAttr('data-v7-journal', '1'), 'ArrowLeft');
  assert.deepEqual(calls, ['prev', 'next', 'prev'], '键盘 ← 也走统一时间线');
  assert.equal(h.calls.length, 0, '翻页不发请求');
});

test('V7 手账内嵌统一日记本：只交出舞台（无自有 veil/页眉/页脚），工具行/卡片/便签/键盘翻页照常', async () => {
  const calls = [];
  const nav = {
    canPrev: true, canNext: true,
    onPrev: () => { calls.push('prev'); },
    onNext: () => { calls.push('next'); },
  };
  const h = makeHarness('journal', { embedded: true, ordinal: 3, nav });
  h.paint();
  assert.equal(h.byAttr('data-v7-journal-embedded', '1').length, 1, '内嵌舞台模式');
  assert.equal(h.byClass('tw7-veil').length, 0, '不套自带 veil');
  assert.equal(h.byClass('tw7-book').length, 0, '不套自带书壳');
  assert.equal(h.byClass('tw7-page').length, 0);
  assert.equal(h.byClass('tw7-jhead').length, 0, '页眉交给统一书壳');
  assert.equal(h.byClass('tw7-jfoot').length, 0, '页脚交给统一书壳');
  assert.equal(h.byAttr('data-v5-journal-card').length, 4, '拼贴卡面保留');
  assert.equal(h.byAttr('data-v5-action', 'journal-reset').length, 1, '重摆工具保留在内页');
  assert.equal(h.byAttr('data-v7-journal-hint').length, 1, '拖拽提示保留在内页');
  assert.ok(h.text().includes('TKT-000001'));
  await h.key(h.oneAttr('data-v7-journal', '1'), 'ArrowLeft');
  assert.deepEqual(calls, ['prev'], '内嵌舞台键盘 ← 仍走统一翻页');
  await h.key(h.oneAttr('data-v7-journal', '1'), 'ArrowRight');
  assert.deepEqual(calls, ['prev', 'next']);
  await h.click(h.byAttr('data-v5-journal-card')[0]);
  assert.equal(h.opened.length, 1, '卡片点开仍回明信片');
  const ta = h.oneAttr('data-v5-journal-note', '1');
  await h.change(ta, '内嵌便签');
  await h.click(h.oneAttr('data-v5-journal-save', '1'));
  const noteCall = h.calls.find((c) => c.path === '/life/journal-note');
  assert.ok(noteCall && noteCall.body.text === '内嵌便签', '内嵌舞台的便签保存仍生效');
});
