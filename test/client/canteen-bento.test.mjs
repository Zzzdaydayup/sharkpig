/**
 * V7 寄便当「后厨木桌小仪式」测试（39-bento-v7.js 的 BentoV7）。
 *
 * 覆盖：源码/集成守卫、away 木牌入口、在家回执夹、3 格木盒与 12 种大图食材、
 * 点按装盒/取出、拖到指定格、小票随装随变、三格满提示、合盖→丝带→飞行→邮戳、
 * /bento 单次 {keys}（绝不 /feed）、在途防重、失败回滚可重试、已寄重开、
 * auto-tie 不卡人、reduced-motion 直达已寄出、空篮/缺数据安全、回执空盒/城市/食物名、
 * 回执反复看与 Esc 关闭、WebAudio 音效/静音持久。
 *
 * 独立小 fake React 直接挂 BentoV7（真实 39-bento-v7.js），不依赖完整客户端装配。
 * 不启动浏览器、不碰 lib/client.js；真机 856×495 / 820×780 / 560×820 矩阵见
 * D:/pet/_bento-shots/cdp-run.mjs 与 cdp-checks.json（44 项）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const PART_DIR = new URL('../../lib/client/parts/', import.meta.url);
const readPart = (name) => readFileSync(new URL(name, PART_DIR), 'utf8');
const SRC_39 = readPart('39-bento-v7.js');
const SRC_80 = readPart('80-canteen.js');
const SRC_89A = readPart('89a-travel-diary.js');
const SRC_35 = readPart('35-travel-diary-css.js');
const SRC_32 = readPart('32-canteen-v4.js');

const BANNED = ['出发', '目的地', '选城', '选目的地', '排路线', '路线', '行囊', '失败', '倒计时', '归期', '领取', '属性', '点数',
  '100城', '100/100', '100 / 100', '进度', '奖励', '等级', '签到', '排行', '每日任务', '剩余', '充值', '购买', '付费', '限时', '体力', '广告'];

/* ───────────────────────── fake React（同 V5.2 测试的轻量件） ───────────────────────── */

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
      if (inst && Array.isArray(inst.hooks)) for (const slot of inst.hooks) if (slot && typeof slot.cleanup === 'function') { try { slot.cleanup(); } catch { /* ignore */ } }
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
function oneByAttr(tree, name, value) { const list = byAttr(tree, name, value); assert.equal(list.length, 1, name + '=' + value + ' 应恰好 1 个，实际 ' + list.length); return list[0]; }

/* ───────────────────────── 夹具 ───────────────────────── */

const CAT12 = {
  'snack.corn': { kind: 'snack', name: '水果玉米', rarity: 'rare', emoji: '🌽' },
  'snack.jianbing': { kind: 'snack', name: '酱香饼', rarity: 'epic', emoji: '🥞' },
  'snack.noodle': { kind: 'snack', name: '方便面', rarity: 'common', emoji: '🍜' },
  'snack.chips': { kind: 'snack', name: '薯片', rarity: 'rare', emoji: '🍟' },
  'snack.rice': { kind: 'snack', name: '油饭', rarity: 'legendary', emoji: '🍚' },
  'snack.chicken': { kind: 'snack', name: '椒麻鸡', rarity: 'legendary', emoji: '🍗' },
  'snack.hotpot': { kind: 'snack', name: '火锅', rarity: 'legendary', emoji: '🍲' },
  'drink.water': { kind: 'drink', name: '矿泉水', rarity: 'common', emoji: '💧' },
  'drink.tea': { kind: 'drink', name: '东方树叶', rarity: 'epic', emoji: '🍵' },
  'drink.mangopomelo': { kind: 'drink', name: '杨枝甘露', rarity: 'rare', emoji: '🥭' },
  'drink.chagee': { kind: 'drink', name: '霸王茶姬', rarity: 'epic', emoji: '🧋' },
  'drink.luckin': { kind: 'drink', name: '瑞幸', rarity: 'common', emoji: '☕' },
};
const FULL_INV = { 'snack.corn': 2, 'snack.jianbing': 2, 'drink.tea': 2, 'snack.noodle': 1, 'drink.water': 1 };

function bentoState(opts = {}) {
  const away = opts.away !== false;
  const sl = opts.sl !== undefined ? opts.sl : (away
    ? { status: 'away', away: true, awaySince: 1000, trip: { startedAt: 1000, cityName: '霍巴特' } }
    : { status: 'home', away: false, awaySince: 0, trip: null });
  return {
    phase: 'idle',
    catalog: opts.catalog === undefined ? CAT12 : opts.catalog,
    inventory: opts.inv === undefined ? Object.assign({}, FULL_INV) : opts.inv,
    canteen: Object.assign({ satiety: 60, thirst: 50, bento: null, bentoReceipt: null }, opts.canteen || {}),
    secondLife: sl,
  };
}

function makeWindow(opts = {}) {
  const store = Object.assign({}, opts.store || {});
  const audio = { created: 0, osc: 0 };
  const win = {
    localStorage: {
      getItem: (k) => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
    },
    matchMedia: (q) => ({ matches: !!(opts.reduced && /reduce/.test(String(q))), media: String(q) }),
  };
  if (opts.audio !== false) {
    function AC() { audio.created += 1; this.state = 'running'; this.currentTime = 1; this.destination = {}; }
    AC.prototype.createOscillator = function () {
      audio.osc += 1;
      return { type: 'sine', frequency: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() { return this; }, start() {}, stop() {} };
    };
    AC.prototype.createGain = function () { return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() { return this; } }; };
    AC.prototype.resume = function () { return Promise.resolve(); };
    win.AudioContext = AC;
  }
  return { win, store, audio };
}

function makeDoc() {
  const handlers = {};
  return {
    handlers,
    addEventListener(type, fn) { (handlers[type] = handlers[type] || []).push(fn); },
    removeEventListener(type, fn) { const a = handlers[type] || []; const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); },
    fire(type, ev) { (handlers[type] || []).slice().forEach((fn) => fn(ev)); },
  };
}

function makeBento(st, actImpl, opts = {}) {
  const fake = createFakeReact();
  const imgCalls = [];
  const IcoStub = (name, o) => fake.React.createElement('svg', { 'aria-hidden': 'true', 'data-ico': name, width: (o && o.size) || 14, height: (o && o.size) || 14 });
  const foodImg = (key, size, emoji) => {
    imgCalls.push({ key, size: Number(size) });
    return fake.React.createElement('img', { className: 'bv7-test-img', 'data-key': key, 'data-size': String(size), width: size, height: size, alt: '' });
  };
  const sandbox = {
    console, React: fake.React, h: fake.React.createElement, Ico: IcoStub, foodImg,
    PANEL_CSS: '', CANTEEN_BG_URL: 'file:///test/bg.jpg',
    setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (id) => clearTimeout(id),
  };
  if (opts.window) sandbox.window = opts.window;
  if (opts.document) sandbox.document = opts.document;
  sandbox.globalThis = sandbox;
  vm.runInNewContext(SRC_39 + '\n;globalThis.__Bento = BentoV7;\n', sandbox, { filename: '39-bento-v7.js' });

  const timing = Object.assign({ close: 8, fly: 18, tieAuto: 900, reduce: 5 }, opts.timing || {});
  let stNow = st;
  const calls = [];
  const toasts = [];
  const act = async (path, body) => {
    const bodyCopy = body && typeof body === 'object' ? JSON.parse(JSON.stringify(body)) : body;
    calls.push({ path, body: bodyCopy });
    if (typeof actImpl === 'function') return actImpl(path, bodyCopy, calls);
    return { ok: true, phase: 'idle' };
  };
  let tree = null;
  const propsOf = () => {
    const pr = { st: stNow, act, setToast: (t) => { toasts.push(String(t)); }, timing };
    if (opts.awayProp !== undefined) pr.away = opts.awayProp;
    else pr.away = !!(stNow.secondLife && stNow.secondLife.status === 'away');
    if (opts.overlayOpen !== undefined) pr.overlayOpen = opts.overlayOpen;
    return pr;
  };
  const paint = () => { tree = fake.render(fake.React.createElement(sandbox.__Bento, propsOf())); return tree; };
  const invoke = (node) => {
    assert.ok(node && node.__host, '点击目标必须是 host');
    const handler = node.props && node.props.onClick;
    assert.equal(typeof handler, 'function', '节点没有 onClick：' + textOf(node).slice(0, 26));
    const ev = { target: node, currentTarget: node, preventDefault() {}, stopPropagation() {} };
    return handler(ev);
  };
  const click = async (node) => {
    assert.ok(node && node.__host, '点击目标必须是 host');
    assert.ok(!node.props.disabled, '节点 disabled，不能点：' + textOf(node).slice(0, 26));
    const ret = invoke(node);
    if (ret && typeof ret.then === 'function') await ret;
    await new Promise((r) => setTimeout(r, 0));
    paint();
    return ret;
  };
  return {
    paint, click, invoke, tree: () => tree, text: () => textOf(tree), calls, toasts, imgCalls,
    byAttr: (...args) => byAttr(tree, ...args), byClass: (c) => byClass(tree, c), oneAttr: (...args) => oneByAttr(tree, ...args),
    setState: (next) => { stNow = next; }, state: () => stNow,
  };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const addBtn = (hh, key) => hh.byAttr('data-v5-bento-item', 'add').filter((n) => n.props['data-key'] === key)[0] || null;
const remBtn = (hh, key) => hh.byAttr('data-v5-bento-item', 'remove').filter((n) => n.props['data-key'] === key)[0] || null;
const slotNode = (hh, i) => hh.byAttr('data-v5-bento-slot', String(i))[0] || null;
const slotKeys = (hh) => hh.byAttr('data-v5-bento-slot').map((n) => n.props['data-key'] || '');
const pipsOn = (hh) => hh.byClass('spg-bv7-pips')[0].children.filter((n) => n && n.__host && clsOf(n).includes(' on ')).length;
const sayTxt = (hh) => { const s = hh.byClass('spg-bv7-say')[0]; return s ? textOf(s) : ''; };

function makeDT() {
  const store = {};
  return { store, effectAllowed: '', dropEffect: '', setData(t, v) { store[t] = String(v); }, getData(t) { return store[t] || ''; } };
}

async function openBox(hh) {
  await hh.click(hh.oneAttr('data-v5-bento-open', '1'));
  assert.equal(hh.byAttr('data-v5-bento-box', '1').length, 1, '便当盒已打开');
}

async function pack3(hh) {
  await openBox(hh);
  await hh.click(addBtn(hh, 'snack.corn'));
  await hh.click(addBtn(hh, 'snack.corn'));
  await hh.click(addBtn(hh, 'drink.tea'));
}

async function sendToSent(hh, clickTie = true) {
  await hh.click(hh.oneAttr('data-v5-bento-send', '1'));
  const tie = hh.byAttr('data-v5-bento-tie', '1')[0];
  assert.ok(tie, '点交给鸽子后进入拉紧丝带');
  if (clickTie) await hh.click(tie);
  return tie;
}

/* ═════════════════════════════ 1. 源码 / 集成守卫 ═════════════════════════════ */

test('源码守卫：V7 只走 /bento、不碰 /feed、不读城名；80 挂 BentoV7（旧 89a 兜底）；锚点/前缀/降级齐', () => {
  // 新件只调 /bento 一次；不 /feed、不 fetch、不读 trip.cityName
  assert.equal((SRC_39.match(/actFn\('\/bento'/g) || []).length, 1, '只应有一处 actFn(/bento)');
  assert.ok(!SRC_39.includes("'/feed'") && !SRC_39.includes('"/feed"'), '39 绝不碰 /feed');
  assert.ok(!SRC_39.includes('fetch('), '39 不直接 fetch，只走 act');
  assert.ok(!SRC_39.includes('trip.cityName') && !SRC_39.includes('trip.cityId'), '装盒/寄出流程不读城名（不剧透）');
  assert.ok(!SRC_39.includes('createPortal') && !SRC_39.includes('document.body'), '不另 portal（沿用食堂面板内 fixed veil）');
  assert.ok(SRC_39.startsWith('    /*') && SRC_39.includes('PANEL_CSS += `'), '39 以 PANEL_CSS += 追加');
  assert.ok(SRC_39.includes('@media (prefers-reduced-motion: reduce)'), '有 reduced-motion CSS');
  assert.ok(SRC_39.includes('@media (min-width:720px) and (max-height:640px)'), '宽矮屏（856×495）有独立重排');
  assert.ok(SRC_39.includes('CANTEEN_BG_URL'), '复用食堂暖底图做后厨环境');
  assert.ok(SRC_39.includes('window.AudioContext') && SRC_39.includes('catch (err)'), 'WebAudio 有降级');
  // 旧锚点全部保留（新测试/存档预览都吃这一套）
  for (const a of ['data-v5-bento-open', 'data-v5-bento-away', 'data-v5-bento-veil', 'data-v5-bento-box', 'data-v5-bento-close',
    'data-v5-bento-slot', 'data-v5-bento-item', 'data-v5-bento-totals', 'data-v5-bento-total-food', 'data-v5-bento-total-drink',
    'data-v5-bento-send', 'data-v5-bento-sent', 'data-v5-bento-note', 'data-v5-bento-empty', 'data-v5-bento-receipt']) {
    assert.ok(SRC_39.includes(a), '缺锚点 ' + a);
  }
  for (const a of ['data-v5-bento-tie', 'data-v5-bento-postmark', 'data-v5-bento-progress', 'data-v5-bento-mute',
    'data-v5-bento-say', 'data-v5-bento-receipt-view', 'data-v5-bento-receipt-close', 'data-v5-bento-stage']) {
    assert.ok(SRC_39.includes(a), '缺新锚点 ' + a);
  }
  // 旧教程/报表文案不许回流
  for (const bad of ['3 格内，装几样都行', '点一下装进盒子；同一份可以装多件，按库存来', '合计 饱食',
    '它在外面会自己吃，这份是加餐', '装好了，交给鸽子']) {
    assert.ok(!SRC_39.includes(bad), '旧文案回潮：' + bad);
  }
  // 禁用词只扫便当新件（用户可见文案与注释都不许出现）
  for (const w of BANNED) assert.ok(!SRC_39.includes(w), '39 不应出现禁用词「' + w + '」');
  // CSS 类前缀只许 spg-bv7-
  const raw = SRC_39.slice(SRC_39.indexOf('`', SRC_39.indexOf('PANEL_CSS +=')) + 1, SRC_39.indexOf('\n`;', SRC_39.indexOf('PANEL_CSS +=')));
  const cls = [...new Set([...raw.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1]))];
  // 只有从属于 .spg-bv7* 选择器的状态修饰词（is-*、子件 c1/l/on 等）可以不带前缀；其余类必须带 spg-bv7-
  const allow = new Set(['c1', 'c2', 'b1', 'b2', 'l', 'r', 't1', 't2', 'on']);
  const bad = cls.filter((c) => !c.startsWith('spg-bv7') && !/^is-/.test(c) && !allow.has(c));
  assert.deepEqual(bad, [], '39 CSS 前缀越界：' + bad.join(', '));
  assert.ok(raw.includes('.spg-bv7-receipt{') && raw.includes('.spg-bv7-ebox{') && raw.includes('.spg-bv7-town{'), '回执/空盒/夜景剪影样式在');
  const emptyRules = (raw.match(/\.spg-bv7-empty\{[^}]*\}/g) || []).join(' ');
  assert.ok(emptyRules.length > 0, '空篮便条样式在');
  assert.ok(!/position\s*:\s*absolute/.test(emptyRules), '空篮便条不能绝对定位盖住食材格/可交互 UI');
  assert.ok(/pointer-events\s*:\s*none/.test(emptyRules), '空篮便条不接收指针事件');
  assert.ok(/\.spg-bv7-receipt\{[^}]*z-index:\s*11\b/.test(raw), '回执夹 z-index 必须低于转盘(18)/详情(24)/操作栏(22)');

  // 80：V7 由 BentoV7 接管，CanteenBento 旧件保留作兜底；away 入口与传参不动
  assert.ok(SRC_80.includes("typeof BentoV7 === 'function' ? BentoV7 : CanteenBento"), '80 挂 BentoV7 并以旧 CanteenBento 兜底');
  assert.ok(SRC_80.includes('CanteenBento'), '保留 CanteenBento 兼容引用');
  assert.ok(SRC_80.includes("away: awayNow") && SRC_80.includes('act: act') && SRC_80.includes('setToast: setToast'), '80 仍传 st/act/setToast/away');
  assert.ok(SRC_89A.includes('function TwDiaryBook') && SRC_89A.includes('function CanteenBento'), '89a 旧日记/旧便当兜底未动');
  assert.ok(SRC_35.includes('.spg-tiffin-veil{') && SRC_32.includes('.spg-allbtn.spg-tiffin-entry{top:130px}'), '旧入口坐标与旧 CSS 未动');
});

/* ═════════════════════════════ 2. 入口 / 在家 / 回执夹 ═════════════════════════════ */

test('入口：在家无回执什么都不渲染；away 只有「寄便当」木牌；不回退成整条横幅', async () => {
  const home = makeBento(bentoState({ away: false }), null);
  home.paint();
  assert.equal(home.text(), '', '在家无回执：便当物件一个都不渲染');
  assert.equal(home.byAttr('data-v5-bento-away').length, 0);
  assert.equal(home.byAttr('data-v5-bento-open').length, 0);
  assert.equal(home.byAttr('data-v5-bento-receipt').length, 0);
  assert.equal(home.calls.length, 0);

  const aw = makeBento(bentoState(), null);
  aw.paint();
  const entry = aw.oneAttr('data-v5-bento-open', '1');
  assert.equal(entry, aw.oneAttr('data-v5-bento-away', '1'), '一个节点同时是 away 入口与打开入口');
  assert.equal(entry.type, 'button');
  assert.equal(aw.text(), '寄便当', '只有「寄便当」三个字');
  assert.ok(clsOf(entry).includes(' spg-allbtn ') && clsOf(entry).includes(' spg-tiffin-entry '), '仍复用食堂菜单按钮的像素样式');
  assert.equal(aw.byAttr('data-v5-bento-box').length, 0, '默认不占主画面');
  assert.equal(aw.calls.length, 0, '只显示不发请求');
  assert.ok(!aw.text().includes('倒计时') && !aw.text().includes('再等'));

  // 无 secondLife / 字段缺失：安全，不渲染入口也不崩
  const bare = makeBento({ catalog: CAT12, inventory: FULL_INV, canteen: {} }, null);
  bare.paint();
  assert.equal(bare.text(), '');
  const nullish = makeBento({}, null, { awayProp: true });
  nullish.paint();
  assert.equal(nullish.byAttr('data-v5-bento-box').length, 0);
});

test('回执夹：食堂边角一枚「空饭盒回执」小物；点开实体回执，关掉后同一份不再提示（新回执会重现），不弹 veil 不请求', async () => {
  const doc = makeDoc();
  const winStore = makeWindow();
  const rec = bentoState({
    away: false,
    canteen: {
      bento: null,
      bentoReceipt: {
        tripId: '1000', keys: ['snack.corn', 'snack.corn', 'drink.tea'],
        foodNames: ['水果玉米', '水果玉米', '东方树叶'], sentAt: 1, returnedAt: 2,
        cityName: '霍巴特', state: 'returned',
      },
    },
  });
  const hr = makeBento(rec, null, { document: doc, window: winStore.win });
  hr.paint();
  const entry = hr.oneAttr('data-v5-bento-receipt', '1');
  assert.equal(entry.type, 'button', '回执夹是按钮（可点开）');
  assert.ok(clsOf(entry).includes(' spg-bv7-receipt '), '边角回执夹样式');
  const t0 = hr.text();
  for (const p of ['空饭盒回执', '霍巴特', '吃光啦']) assert.ok(t0.includes(p), '回执夹应出现：' + p);
  assert.ok(String(entry.props['aria-label'] || '').includes('水果玉米') && String(entry.props['aria-label']).includes('东方树叶'), '食物名在 aria-label/title 里（不占小票面）');
  assert.equal(hr.byAttr('data-v5-bento-open').length, 0, '在家无 away 入口');
  assert.equal(hr.byAttr('data-v5-bento-away').length, 0);
  assert.equal(hr.byAttr('data-v5-bento-send').length, 0);
  assert.equal(hr.byAttr('data-v5-bento-box').length, 0);
  assert.equal(hr.byClass('spg-bv7-veil').length, 0, '在家不弹便当 veil / 不挡按钮');
  assert.equal(hr.calls.length, 0, '回执不发请求');
  // 转盘/详情/图鉴等打开时回执夹让位（不能抢点击）。
  const hrOverlay = makeBento(rec, null, { overlayOpen: true });
  hrOverlay.paint();
  assert.equal(hrOverlay.byAttr('data-v5-bento-receipt', '1').length, 0, 'overlayOpen 时回执夹隐藏，不抢转盘/详情/图鉴的点击');

  // 点开实体回执：空盒 + 吃光痕迹 + 城市 + 食物名 + 吃光啦 + 日期；不是表格
  await hr.click(hr.oneAttr('data-v5-bento-receipt', '1'));
  assert.equal(hr.byAttr('data-v5-bento-receipt-view', '1').length, 1, '回执卡打开');
  assert.equal(hr.byAttr('data-v5-bento-receipt-empty', '1').length, 1, '空饭盒（空盒 + 吃光痕迹）');
  const vt = hr.text();
  for (const p of ['空饭盒回执', '霍巴特', '吃光啦', '水果玉米', '东方树叶', '一粒不剩', '舔得发亮', '×2']) assert.ok(vt.includes(p), '回执卡应出现：' + p);
  assert.equal(hr.byClass('spg-bv7-ecell').length, 3, '空盒 3 格');
  assert.equal(hr.byClass('table').length + hr.byAttr('role', 'table').length, 0, '不是表格');
  assert.equal(hr.byAttr('data-v5-bento-send').length, 0);

  // X 关 = 收好回执：回执夹与实体卡都消失；同一份回执 remount 也不再提示
  await hr.click(hr.oneAttr('data-v5-bento-receipt-close', '1'));
  assert.equal(hr.byAttr('data-v5-bento-receipt-view').length, 0, 'X 可关闭');
  assert.equal(hr.byAttr('data-v5-bento-receipt', '1').length, 0, '收好后入口不再一直提示');
  const hrAgain = makeBento(rec, null, { window: winStore.win });
  hrAgain.paint();
  assert.equal(hrAgain.byAttr('data-v5-bento-receipt', '1').length, 0, '同一份回执已读（本机指纹），重载也不再提示');
  // 新回执（returnedAt 变了）→ 重新出现；Esc 关闭也等价于收好
  const rec2 = JSON.parse(JSON.stringify(rec));
  rec2.canteen.bentoReceipt.returnedAt = 3;
  const hr2 = makeBento(rec2, null, { document: doc, window: winStore.win });
  hr2.paint();
  assert.equal(hr2.byAttr('data-v5-bento-receipt', '1').length, 1, '新回执会重新提示');
  await hr2.click(hr2.oneAttr('data-v5-bento-receipt', '1'));
  assert.equal(hr2.byAttr('data-v5-bento-receipt-view', '1').length, 1, '新回执可翻开');
  const esc = doc.handlers.keydown || [];
  assert.ok(esc.length >= 1, 'Esc 监听已挂');
  esc.slice().forEach((fn) => fn({ key: 'Escape', preventDefault() {} }));
  hr2.paint();
  assert.equal(hr2.byAttr('data-v5-bento-receipt-view').length, 0, 'Esc 可关闭回执');
  assert.equal(hr2.byAttr('data-v5-bento-receipt', '1').length, 0, 'Esc 收好回执后入口也消失');
  assert.equal(hr.calls.length, 0, '查看回执全程 0 请求');

  // foodNames 空 → keys 映射；cityName 缺 → 远方；字段稀烂也不崩
  const fb = makeBento(bentoState({
    away: false,
    canteen: { bentoReceipt: { keys: ['snack.corn', 'drink.tea'], returnedAt: 0 } },
  }), null);
  fb.paint();
  const ft = fb.text();
  assert.ok(ft.includes('空饭盒回执') && ft.includes('远方') && ft.includes('吃光啦'), '城名缺省写远方');
  await fb.click(fb.oneAttr('data-v5-bento-receipt', '1'));
  const fvt = fb.text();
  assert.ok(fvt.includes('水果玉米') && fvt.includes('东方树叶'), 'foodNames 空时用 keys 映射名称');
  const junk = makeBento({ phase: 'idle', catalog: CAT12, inventory: FULL_INV, canteen: { bentoReceipt: { foodNames: 'oops', keys: 'x' } }, secondLife: { status: 'home' } }, null);
  junk.paint();
  assert.equal(junk.byAttr('data-v5-bento-receipt', '1').length, 1, '回执字段坏了也仍能安全显示');
});

/* ═════════════════════════════ 3. 打开木桌：3 格 / 12 种 / 小票 ═════════════════════════════ */

test('打开木桌：3 格空盒 + 12 种 44px+ 食材大图（保留库存 ×N）+ 两枚 0 小票 + 先装点吃的；无旧教程文案', async () => {
  const hh = makeBento(bentoState(), null);
  hh.paint();
  await openBox(hh);
  assert.equal(hh.byAttr('data-v5-bento-slot').length, 3, '3 格便当盒');
  assert.equal(hh.byAttr('data-v5-bento-item', 'add').length, 12, '食材篮 12 种都摆出来');
  assert.deepEqual(slotKeys(hh), ['', '', ''], '初始三格为空');
  assert.equal(hh.byAttr('data-v5-bento-empty').length, 0, '有库存时不显示空篮便条');
  assert.equal(hh.byAttr('data-v5-bento-total-food')[0].props['data-v5-bento-total-food'], '0');
  assert.equal(hh.byAttr('data-v5-bento-total-drink')[0].props['data-v5-bento-total-drink'], '0');
  assert.ok(hh.text().includes('饱足 +0') && hh.text().includes('水分 +0'), '小票可读文本：饱足 +0 / 水分 +0');
  assert.equal(hh.byClass('spg-bv7-progress')[0].props['data-v5-bento-progress'], '0');
  assert.equal(pipsOn(hh), 0, '完成度只留 3 颗小圆点，未装时全灭');
  assert.equal(hh.byClass('spg-bv7-progress')[0].props['aria-live'], 'polite', '完成度只读状态 aria-live');
  assert.equal(hh.byClass('spg-bv7-sr').length, 1, 'sr-only 文案供读屏（视觉只剩三点，不重复一句话）');
  assert.equal(hh.byClass('spg-bv7-sr')[0].children.join(''), '便当盒已装好 0 / 3 格');
  assert.ok(sayTxt(hh).includes('今晚的便当，交给我吧。'), '空盒时鸽邮差说话');
  assert.equal(hh.byClass('spg-bv7-send')[0].props.disabled, true, '未选不可寄');
  assert.equal(hh.byClass('spg-bv7-send')[0].children.join(''), '先装点吃的');
  assert.equal(hh.calls.length, 0, '打开/查看不发请求');
  // 食材图 ≥44（篮），库存数字仍在（×N/空）
  assert.ok(hh.imgCalls.length >= 12, '12 种食材都真的画了图');
  assert.ok(hh.imgCalls.every((c) => c.size >= 44), '食材图尺寸全部 ≥44：' + JSON.stringify([...new Set(hh.imgCalls.map((c) => c.size))]));
  const left = hh.byAttr('data-v5-bento-item', 'add').map((n) => n.props['data-left']);
  assert.ok(left.includes('2') && left.includes('0'), '库存角标仍在（有货 ×2 / 无货 空）');
  assert.ok(hh.text().includes('×2') && hh.text().includes('空'), '角标文本');
  // 旧报表/说明文案无回潮
  const tx = hh.text();
  for (const bad of ['3 格内', '同一份可以装多件', '点一下装进盒子', '合计', '加餐', '它在外面会自己吃']) assert.ok(!tx.includes(bad), '旧说明文案回潮：' + bad);
  assert.ok(!tx.includes('霍巴特'), '不剧透目的地城名');
  assert.ok(!tx.includes('已寄出') && !tx.includes('这一趟'), '未寄出时没有已寄字样');
});

/* ═════════════════════════════ 4. 装盒 / 小票 / 完成度 / 取出 ═════════════════════════════ */

test('装盒：点按落下一格、同 key 可多件、三格满再点只提示、小票随装随变、完成度=三点、点食物取出', async () => {
  const hh = makeBento(bentoState(), null);
  hh.paint();
  await openBox(hh);

  await hh.click(addBtn(hh, 'snack.corn'));
  assert.deepEqual(slotKeys(hh), ['snack.corn', '', '']);
  assert.equal(hh.byAttr('data-v5-bento-total-food')[0].props['data-v5-bento-total-food'], '30');
  assert.equal(hh.byAttr('data-v5-bento-total-drink')[0].props['data-v5-bento-total-drink'], '3');
  assert.equal(hh.byClass('spg-bv7-progress')[0].props['data-v5-bento-progress'], '1');
  assert.equal(pipsOn(hh), 1);
  assert.ok(sayTxt(hh).includes('还差 2 格，再挑一样？'), '未满时鸽邮差说还差 n 格');
  assert.equal(hh.byClass('spg-bv7-send')[0].props.disabled, false, '装 1 件即可寄');
  assert.equal(hh.byClass('spg-bv7-send')[0].children.join(''), '合上盖 · 交给鸽子');

  await hh.click(addBtn(hh, 'snack.corn'));
  assert.deepEqual(slotKeys(hh), ['snack.corn', 'snack.corn', ''], '同 key 可装多件（按库存）');
  assert.equal(addBtn(hh, 'snack.corn').props['data-left'], '0', '库存 2 份装完后角标归零');
  assert.equal(hh.byAttr('data-v5-bento-total-food')[0].props['data-v5-bento-total-food'], '60');
  assert.equal(hh.byAttr('data-v5-bento-total-drink')[0].props['data-v5-bento-total-drink'], '6');
  assert.ok(sayTxt(hh).includes('还差 1 格，再挑一样？'));

  await hh.click(addBtn(hh, 'drink.tea'));
  assert.deepEqual(slotKeys(hh), ['snack.corn', 'snack.corn', 'drink.tea']);
  assert.equal(hh.byAttr('data-v5-bento-total-food')[0].props['data-v5-bento-total-food'], '62');
  assert.equal(hh.byAttr('data-v5-bento-total-drink')[0].props['data-v5-bento-total-drink'], '44');
  assert.equal(hh.byClass('spg-bv7-progress')[0].props['data-v5-bento-progress'], '3');
  assert.equal(pipsOn(hh), 3);
  assert.ok(sayTxt(hh).includes('装满了！合上盖，我就带走。'));
  assert.equal(hh.byClass('spg-bv7-send')[0].props.disabled, false);
  assert.equal(hh.calls.length, 0, '装盒过程不发请求');
  // 装入的盒内图也 ≥44
  const slotImgs = byClass(hh.tree(), 'spg-bv7-slot-art').map((n) => n.children[0]).filter((n) => n && n.props);
  assert.ok(slotImgs.length === 3 && slotImgs.every((n) => Number(n.props['data-size']) >= 46), '盒内食材图 ≥46');

  // 第四件：不增加槽位；鸽邮差短句 + 抖盒；不弹长说明
  await hh.click(addBtn(hh, 'snack.noodle'));
  assert.deepEqual(slotKeys(hh), ['snack.corn', 'snack.corn', 'drink.tea'], '仍只有 3 件');
  assert.equal(hh.byAttr('data-v5-bento-note', '1').length, 1, '满格提示 = 鸽邮差气泡（data-v5-bento-note）');
  assert.ok(hh.text().includes('三格满啦，先拿掉一格再装。'));
  assert.equal(hh.calls.length, 0);
  assert.equal(hh.byAttr('data-v5-bento-note', '1')[0].children.join(''), '三格满啦，先拿掉一格再装。', '短句，不弹长说明');
  // 清掉提示：换一格
  await hh.click(remBtn(hh, 'drink.tea'));
  assert.deepEqual(slotKeys(hh), ['snack.corn', 'snack.corn', '']);
  assert.equal(hh.byAttr('data-v5-bento-total-food')[0].props['data-v5-bento-total-food'], '60');
  assert.equal(hh.byAttr('data-v5-bento-total-drink')[0].props['data-v5-bento-total-drink'], '6');
  assert.equal(hh.byClass('spg-bv7-progress')[0].props['data-v5-bento-progress'], '2');
  assert.equal(sayTxt(hh).includes('还差 1 格'), true);
  assert.equal(hh.byAttr('data-v5-bento-note').length, 0, '取出后提示消失');
  assert.equal(addBtn(hh, 'drink.tea').props['data-left'], '2', '取出后库存 +1（3→2）');
  // 再装一杯 云朵… 用 epic 茶（水 38）→ 水分回到 44
  await hh.click(addBtn(hh, 'drink.tea'));
  assert.equal(hh.byAttr('data-v5-bento-total-drink')[0].props['data-v5-bento-total-drink'], '44');
  // 点格子（食物）取出：槽 0 的玉米 → 剩 玉米(1) + 东方树叶 → 饱食 30+2=32 / 水分 3+38=41
  await hh.click(remBtn(hh, 'snack.corn'));
  assert.deepEqual(slotKeys(hh), ['', 'snack.corn', 'drink.tea'], '拿掉槽 0 后，后面的格子不能串位');
  assert.equal(hh.byAttr('data-v5-bento-total-food')[0].props['data-v5-bento-total-food'], '32');
  assert.equal(hh.byAttr('data-v5-bento-total-drink')[0].props['data-v5-bento-total-drink'], '41');
  assert.equal(hh.byClass('spg-bv7-progress')[0].props['data-v5-bento-progress'], '2');
});

/* ═════════════════════════════ 5. 拖拽：指定格 / 高亮 / 替换 ═════════════════════════════ */

test('拖拽：拖到指定空位（非尾部追加）、悬停高亮并写「放这里」、拖到已有食物格可替换；点击仍是完整路径', async () => {
  const hh = makeBento(bentoState(), null);
  hh.paint();
  await openBox(hh);
  await hh.click(addBtn(hh, 'snack.corn'));

  const dt = makeDT();
  const src = addBtn(hh, 'snack.jianbing');
  src.props.onDragStart({ dataTransfer: dt, preventDefault() {} });
  hh.paint();
  assert.ok(hh.text().includes('放这里') === false, '悬停前空位写空位');
  const s1 = slotNode(hh, 1);
  s1.props.onDragOver({ dataTransfer: dt, preventDefault() {} });
  hh.paint();
  assert.ok(clsOf(slotNode(hh, 1)).includes(' is-over '), '悬停空格高亮');
  assert.ok(hh.text().includes('放这里'), '悬停空格写「放这里」');
  slotNode(hh, 1).props.onDrop({ dataTransfer: dt, preventDefault() {} });
  hh.paint();
  assert.deepEqual(slotKeys(hh), ['snack.corn', 'snack.jianbing', ''], '落在指定槽 1，而不是尾部追加到 0/1');
  assert.equal(hh.byAttr('data-v5-bento-total-food')[0].props['data-v5-bento-total-food'], '68');
  assert.equal(hh.byAttr('data-v5-bento-total-drink')[0].props['data-v5-bento-total-drink'], '6');

  // 再拖一杯茶到槽 0 → 替换掉玉米（玉米回篮）
  const dt2 = makeDT();
  addBtn(hh, 'drink.tea').props.onDragStart({ dataTransfer: dt2, preventDefault() {} });
  hh.paint();
  slotNode(hh, 0).props.onDrop({ dataTransfer: dt2, preventDefault() {} });
  hh.paint();
  assert.deepEqual(slotKeys(hh), ['drink.tea', 'snack.jianbing', ''], '拖到有食物的格 = 替换');
  assert.equal(hh.byAttr('data-v5-bento-total-food')[0].props['data-v5-bento-total-food'], '40');
  assert.equal(hh.byAttr('data-v5-bento-total-drink')[0].props['data-v5-bento-total-drink'], '41');
  assert.equal(addBtn(hh, 'snack.corn').props['data-left'], '2', '被换下来的玉米回篮');
  assert.equal(addBtn(hh, 'drink.tea').props['data-left'], '1');

  // 拖同 key 到同格：不重复占格，短句提示
  const dt3 = makeDT();
  addBtn(hh, 'drink.tea').props.onDragStart({ dataTransfer: dt3, preventDefault() {} });
  hh.paint();
  slotNode(hh, 0).props.onDrop({ dataTransfer: dt3, preventDefault() {} });
  hh.paint();
  assert.deepEqual(slotKeys(hh), ['drink.tea', 'snack.jianbing', '']);
  assert.ok(hh.text().includes('这一格已经是'));

  // 拖拽只是桌面增强：点按照常 → 填满 3 格
  await hh.click(addBtn(hh, 'snack.corn'));
  assert.deepEqual(slotKeys(hh), ['drink.tea', 'snack.jianbing', 'snack.corn'], '点按走完整路径（下一空格）');
  assert.equal(hh.calls.length, 0, '拖与点都不请求');
});

/* ═════════════════════════════ 6. 寄出仪式：合盖→丝带→飞行→邮戳 ═════════════════════════════ */

test('寄出：/bento 恰一次 {keys}、绝不 /feed；合盖→拉紧丝带→放飞→邮戳「已寄出」；一趟一份且不可再改', async () => {
  const hh = makeBento(bentoState(), async () => ({ ok: true, phase: 'idle' }));
  hh.paint();
  await pack3(hh);
  const send = hh.oneAttr('data-v5-bento-send', '1');
  assert.equal(send.props.disabled, false);

  const p = hh.invoke(send);   // 不立刻 await：先看「合盖 / 拉丝带」中间态
  await wait(30);
  hh.paint();
  assert.equal(hh.byAttr('data-v5-bento-tie', '1').length, 1, '合盖后出现「拉紧丝带」签');
  assert.equal(hh.byAttr('data-v5-bento-sent').length, 0, '拉丝带前绝不显示已寄出');
  assert.equal(hh.byClass('spg-bv7-send')[0].props.disabled, true, '系带中主按钮禁用');
  assert.ok(hh.byClass('spg-bv7-send')[0].children.join('').includes('正在系丝带'));
  assert.equal(hh.calls.length, 1, '只发一次 /bento');
  assert.equal(hh.calls[0].path, '/bento', '只走 /bento');
  assert.deepEqual(hh.calls[0].body, { keys: ['snack.corn', 'snack.corn', 'drink.tea'] });
  assert.ok(!hh.calls.some((c) => /\/feed/.test(c.path)), '绝不 /feed');
  await p;
  hh.paint();

  // 点「拉紧丝带」→ 飞行 → 邮戳落定
  const tie = hh.byAttr('data-v5-bento-tie', '1')[0];
  assert.equal(tie.type, 'button', '丝带签可点/可回车（button）');
  assert.ok(textOf(tie).includes('拉紧丝带'));
  // 拉紧前已锁：不能加/减
  assert.equal(hh.byAttr('data-v5-bento-item', 'add').every((n) => n.props.disabled === true), true, '系带中食材篮已锁');
  assert.equal(hh.byAttr('data-v5-bento-item', 'remove').length, 0, '系带中不能取出');
  const p2 = hh.invoke(tie);
  await wait(4);
  hh.paint();
  assert.equal(hh.byClass('spg-bv7-send')[0].children.join(''), '鸽子衔着便当飞走了…', '飞行中按钮文案');
  assert.equal(hh.byAttr('data-v5-bento-sent').length, 0, '飞完/邮戳前不标 sent');
  await p2;
  hh.paint();

  assert.equal(hh.byAttr('data-v5-bento-sent', '1').length, 1, '邮戳落下：data-v5-bento-sent');
  const pm = hh.byAttr('data-v5-bento-postmark', '1')[0];
  assert.ok(pm && textOf(pm).includes('已寄出'), '邮戳文字「已寄出」');
  const stxt = textOf(hh.byAttr('data-v5-bento-sent', '1')[0]);
  assert.ok(stxt.includes('已寄出') && stxt.includes('水果玉米') && stxt.includes('东方树叶'), '已寄小票写食物名：' + stxt);
  assert.ok(!stxt.includes('霍巴特'), '不剧透城名');
  const sb = hh.byClass('spg-bv7-send')[0];
  assert.equal(sb.props.disabled, true, '已寄出按钮禁用');
  assert.ok(textOf(sb).includes('已寄出') && textOf(sb).includes('锁好'), '已寄出锁态');
  assert.deepEqual(slotKeys(hh), ['snack.corn', 'snack.corn', 'drink.tea'], '三格仍可见但已封盒');
  assert.equal(hh.byAttr('data-v5-bento-item', 'remove').length, 0, '已寄不可取出');
  assert.equal(hh.byAttr('data-v5-bento-item', 'add').every((n) => n.props.disabled === true), true, '已寄不可再加');
  assert.equal(hh.byAttr('data-v5-bento-total-food')[0].props['data-v5-bento-total-food'], '62', '已寄后小票仍按这盒显示');
  assert.equal(hh.byAttr('data-v5-bento-total-drink')[0].props['data-v5-bento-total-drink'], '44');
  assert.equal(hh.byAttr('data-v5-bento-open').length, 0, '打开时不重复显示入口');
  assert.equal(hh.byAttr('data-v5-bento-tie').length, 0, '丝带签收走');
  assert.ok(!hh.text().includes('霍巴特'), '寄出态仍不剧透');

  // 绕过 disabled 直接点 onClick：不再请求，只给短句「这一趟已经寄过一份了」
  hh.invoke(hh.byClass('spg-bv7-send')[0]);
  await wait(5);
  hh.paint();
  assert.equal(hh.calls.length, 1, '一趟一份：再点也不请求');
  assert.ok(hh.text().includes('这一趟已经寄过一份了'));

  // 关盒：这一趟已寄出，入口木牌应消失（不再留一个只能看「已寄出」的按钮）
  await hh.click(hh.oneAttr('data-v5-bento-close', '1'));
  assert.equal(hh.byAttr('data-v5-bento-open').length, 0, '寄出后「寄便当」入口消失');
  assert.equal(hh.byAttr('data-v5-bento-box').length, 0, '木桌已合上');
  assert.equal(hh.calls.length, 1);

  // remote 快照（canteen.bento 匹配 tripId）：重新挂载时入口同样消失，不会诱导重复寄，0 请求
  const remote = bentoState({ canteen: { bento: { tripId: '1000', keys: ['snack.corn', 'drink.tea'], sentAt: 1 } } });
  const hr = makeBento(remote, async () => ({ ok: true }));
  hr.paint();
  assert.equal(hr.byAttr('data-v5-bento-open').length, 0, '远端已寄：入口木牌不出现');
  assert.equal(hr.byAttr('data-v5-bento-box').length, 0);
  assert.equal(hr.calls.length, 0, '远端已寄不再请求');
});

test('已寄出后不二次扣库存：sent 回显的 keys 不算手里还拿着，剩余 1 份不误报空篮', async () => {
  let hh;
  hh = makeBento(bentoState({ inv: { 'snack.corn': 2 } }), async () => {
    // 服务端 /bento 已扣掉 1 份：响应快照 inventory={snack.corn:1}，canteen.bento 带 sent keys
    hh.setState(bentoState({
      inv: { 'snack.corn': 1 },
      canteen: { bento: { tripId: '1000', keys: ['snack.corn'], sentAt: 1 } },
    }));
    return { ok: true };
  }, { timing: { close: 2, fly: 4, tieAuto: 500 } });
  hh.paint();
  await openBox(hh);
  await hh.click(addBtn(hh, 'snack.corn'));
  await sendToSent(hh);
  assert.equal(hh.byAttr('data-v5-bento-sent', '1').length, 1, '已寄出');
  assert.equal(hh.byAttr('data-v5-bento-empty').length, 0, '库存还剩 1 份，不能再误报「篮子空着」');
  const corn = hh.byAttr('data-v5-bento-item', 'add').filter((n) => n.props['data-key'] === 'snack.corn')[0];
  assert.equal(corn && corn.props['data-left'], '1', 'sent 回显不该从已扣库存里再扣一次');
});

/* ═════════════════════════════ 7. 失败回滚 / 在途防重 ═════════════════════════════ */

test('失败回滚：ok:false 不标已寄、不丢已选、库存未动、可改可重试；原因映射正确；网络错同', async () => {
  let mode = 'fail';
  const hh = makeBento(bentoState(), async () => (mode === 'fail' ? { ok: false, reason: 'out-of-stock' } : { ok: true }));
  hh.paint();
  await pack3(hh);
  const invBefore = JSON.stringify(hh.state().inventory);
  const keysBefore = slotKeys(hh);

  await hh.click(hh.oneAttr('data-v5-bento-send', '1'));
  assert.equal(hh.calls.length, 1);
  assert.equal(hh.calls[0].path, '/bento');
  assert.equal(hh.byAttr('data-v5-bento-sent').length, 0, '没成功不标已寄出');
  assert.equal(hh.byAttr('data-v5-bento-tie').length, 0, '失败不进入系带/飞行');
  assert.equal(hh.byAttr('data-v5-bento-postmark').length, 0, '失败不落邮戳');
  assert.ok(!hh.byClass('spg-bv7')[0] || !clsOf(hh.byClass('spg-bv7')[0]).includes('is-sent'), '不挂 is-sent');
  assert.equal(hh.byClass('spg-bv7')[0].props['data-v5-bento-stage'], 'pack', '回到打包前');
  assert.deepEqual(slotKeys(hh), keysBefore, '已选三件还在盒里');
  assert.equal(hh.byAttr('data-v5-bento-total-food')[0].props['data-v5-bento-total-food'], '62', '小票合计不回退错');
  assert.equal(hh.byAttr('data-v5-bento-total-drink')[0].props['data-v5-bento-total-drink'], '44');
  assert.equal(hh.byAttr('data-v5-bento-note', '1').length, 1, '鸽邮差气泡给短反馈');
  assert.ok(textOf(hh.byAttr('data-v5-bento-note', '1')[0]).includes('背包里的这份不够了，换一样再装。'));
  assert.equal(hh.byClass('spg-bv7-send')[0].props.disabled, false, '可重试');
  assert.equal(addBtn(hh, 'snack.corn').props['data-left'], '0', '库存角标未重复扣');
  assert.equal(addBtn(hh, 'drink.tea').props['data-left'], '1');
  assert.equal(JSON.stringify(hh.state().inventory), invBefore, '客户端库存对象没被改');
  assert.equal(hh.calls.some((c) => /\/feed/.test(c.path)), false, '全程不碰 /feed');

  // 改一下再重试成功：只发第二次 /bento；随后正常进入丝带→邮戳
  mode = 'ok';
  await hh.click(hh.oneAttr('data-v5-bento-send', '1'));
  assert.equal(hh.calls.length, 2, '重试仍只走 /bento');
  assert.deepEqual(hh.calls[1].body, { keys: keysBefore });
  assert.equal(hh.byAttr('data-v5-bento-tie', '1').length, 1, '重试成功才进入丝带');
  await hh.click(hh.byAttr('data-v5-bento-tie', '1')[0]);
  assert.equal(hh.byAttr('data-v5-bento-sent', '1').length, 1, '重试后成功寄出');
  assert.equal(hh.calls.length, 2);

  // 各原因映射 + 未选/网络错
  const cases = [
    ['already-sent', '这一趟已经寄过一份了，等它回来吧。'],
    ['not-away', '它已经回来了，这一份不用寄啦。'],
    ['out-of-stock', '背包里的这份不够了，换一样再装。'],
    ['bad-bento', '便当还没装好，检查一下再交给鸽子。'],
    ['readonly', '存档只读，先寄不出去。'],
    ['inflight', '鸽子还没飞回来，等一小会儿。'],
  ];
  for (const [reason, expect] of cases) {
    const h2 = makeBento(bentoState(), async () => ({ ok: false, reason }), { timing: { close: 2, fly: 5, tieAuto: 500 } });
    h2.paint();
    await openBox(h2);
    await h2.click(addBtn(h2, 'snack.corn'));
    await h2.click(h2.oneAttr('data-v5-bento-send', '1'));
    assert.equal(h2.byAttr('data-v5-bento-sent').length, 0, reason + ' 不误标已寄');
    assert.deepEqual(slotKeys(h2), ['snack.corn', '', ''], reason + ' 不丢已选');
    assert.ok(h2.text().includes(expect), reason + ' 提示：' + expect);
    assert.equal(h2.byClass('spg-bv7-send')[0].props.disabled, false, reason + ' 可重试');
  }
  // 网络抛错
  const net = makeBento(bentoState(), async () => { throw new Error('offline'); }, { timing: { close: 2, fly: 5, tieAuto: 500 } });
  net.paint();
  await openBox(net);
  await net.click(addBtn(net, 'snack.corn'));
  await net.click(net.oneAttr('data-v5-bento-send', '1'));
  assert.equal(net.byAttr('data-v5-bento-sent').length, 0);
  assert.ok(net.text().includes('没连上，便当还在手里；稍后再交给鸽子。'));
  assert.deepEqual(slotKeys(net), ['snack.corn', '', '']);
  assert.equal(net.byClass('spg-bv7-send')[0].props.disabled, false);
});

test('在途防重：/bento 回应前连点只发一次；期间加/取被锁；回应成功才进丝带', async () => {
  let release;
  const gate = new Promise((res) => { release = res; });
  const hh = makeBento(bentoState(), async () => { await gate; return { ok: true }; });
  hh.paint();
  await pack3(hh);
  const p = hh.invoke(hh.oneAttr('data-v5-bento-send', '1'));
  await wait(25);
  hh.paint();
  assert.equal(hh.byAttr('data-v5-bento-tie').length, 0, '回应前不显示丝带');
  assert.equal(hh.byAttr('data-v5-bento-sent').length, 0);
  assert.equal(hh.byClass('spg-bv7-send')[0].props.disabled, true, '在途禁用（防连点）');
  assert.equal(hh.byClass('spg-bv7')[0].props['data-v5-bento-stage'], 'closing');
  // 连点第二次（绕过 disabled 直接调旧 handler）→ 仍只有一次请求
  hh.invoke(hh.byClass('spg-bv7-send')[0]);
  await wait(15);
  assert.equal(hh.calls.length, 1, '在途再点不发起第二个 /bento');
  // 在途时取出/加菜按钮都已 disabled（合盖开始锁）
  assert.equal(hh.byAttr('data-v5-bento-item', 'remove').length, 3);
  assert.equal(hh.byAttr('data-v5-bento-item', 'remove').every((n) => n.props.disabled === true), true, '在途三格锁住');
  assert.equal(hh.byAttr('data-v5-bento-item', 'add').every((n) => n.props.disabled === true), true);
  release();
  await p;
  hh.paint();
  assert.equal(hh.calls.length, 1);
  assert.equal(hh.byAttr('data-v5-bento-tie', '1').length, 1, '回应成功 → 拉紧丝带');
  await hh.click(hh.byAttr('data-v5-bento-tie', '1')[0]);
  assert.equal(hh.byAttr('data-v5-bento-sent', '1').length, 1);
});

/* ═════════════════════════════ 8. auto-tie / reduced / 音效 / 空篮 ═════════════════════════════ */

test('auto-tie：不操作也会自动系好丝带并寄出（不会卡在 tie）；回车/点击同样可完成', async () => {
  const hh = makeBento(bentoState(), async () => ({ ok: true }), { timing: { close: 4, fly: 8, tieAuto: 35 } });
  hh.paint();
  await openBox(hh);
  await hh.click(addBtn(hh, 'snack.corn'));
  await hh.click(addBtn(hh, 'snack.jianbing'));
  await hh.click(hh.oneAttr('data-v5-bento-send', '1'));
  // click 已 await handler → 现在应为 tie；paint 后 effect 注册自动系带定时器
  assert.equal(hh.byAttr('data-v5-bento-tie', '1').length, 1, '进入 tie');
  hh.paint();
  await wait(90);
  hh.paint();
  await wait(40);
  hh.paint();
  assert.equal(hh.byAttr('data-v5-bento-sent', '1').length, 1, '超时自动系带 → 放飞 → 已寄出');
  assert.equal(hh.calls.length, 1, '自动流程仍只发一次 /bento');
  assert.equal(hh.byAttr('data-v5-bento-tie').length, 0);
});

test('reduced-motion：读 matchMedia 跳过系带与飞行，直接到已寄出；仍完成一键寄出', async () => {
  const w = makeWindow({ reduced: true, audio: false });
  const hh = makeBento(bentoState(), async () => ({ ok: true }), { window: w.win, timing: { close: 4, fly: 500, tieAuto: 500 } });
  hh.paint();
  await openBox(hh);
  await hh.click(addBtn(hh, 'snack.corn'));
  await hh.click(addBtn(hh, 'snack.corn'));
  await hh.click(addBtn(hh, 'drink.tea'));
  const t0 = Date.now();
  await hh.click(hh.oneAttr('data-v5-bento-send', '1'));
  const spent = Date.now() - t0;
  hh.paint();
  assert.equal(hh.byAttr('data-v5-bento-sent', '1').length, 1, '减少动态：直接已寄出');
  assert.equal(hh.byAttr('data-v5-bento-tie').length, 0, '不出现丝带步骤');
  assert.equal(hh.byAttr('data-v5-bento-postmark', '1').length, 1, '邮戳直接落定');
  assert.equal(hh.calls.length, 1);
  assert.ok(spent < 350, '不等待 fly/tieAuto 的 JS 时间线：' + spent + 'ms');

  // 音乐/静音不影响动作完成；无 AudioContext 也静默降级（其它用例的默认 sandbox 就没有 window）
  const noAc = makeWindow({ audio: false });
  const h2 = makeBento(bentoState(), async () => ({ ok: true }), { window: noAc.win, timing: { close: 2, fly: 5, tieAuto: 500 } });
  h2.paint();
  await openBox(h2);
  await h2.click(addBtn(h2, 'snack.corn'));
  assert.equal(h2.byAttr('data-v5-bento-total-food')[0].props['data-v5-bento-total-food'], '30', '无 AudioContext 照常');
});

test('声音：落盒走 WebAudio 合成；静音钮可关/持久；重挂载保持静音；再开声恢复；无自动播放报错', async () => {
  const w = makeWindow();
  const st = bentoState();
  const hh = makeBento(st, null, { window: w.win });
  hh.paint();
  await openBox(hh);
  assert.equal(w.audio.created, 0, '打开不自动建 AudioContext（只进用户手势）');
  await hh.click(addBtn(hh, 'snack.corn'));
  assert.ok(w.audio.osc > 0, '落盒发声：有振荡器被创建');
  const oscAfterAdd = w.audio.osc;

  const mute = hh.oneAttr('data-v5-bento-mute', '1');
  assert.equal(mute.type, 'button');
  assert.equal(mute.props['aria-pressed'], 'false', '默认开声');
  await hh.click(mute);
  assert.equal(hh.oneAttr('data-v5-bento-mute', '1').props['aria-pressed'], 'true', '静音态 aria-pressed');
  assert.equal(w.store['sharkpig-games:bento-v7-mute'], '1', '静音写 localStorage');
  assert.ok(String(hh.oneAttr('data-v5-bento-mute', '1').props['aria-label']).includes('打开便当音效'));
  await hh.click(addBtn(hh, 'snack.jianbing'));
  assert.equal(w.audio.osc, oscAfterAdd, '静音后落盒不再发声');
  assert.equal(hh.byAttr('data-v5-bento-total-food')[0].props['data-v5-bento-total-food'], '68', '静音不挡装盒');

  // 模拟刷新：同 localStorage 重新挂 → 仍静音
  const w2 = makeWindow({ store: w.store });
  const h2 = makeBento(bentoState(), null, { window: w2.win });
  h2.paint();
  await openBox(h2);
  assert.equal(h2.oneAttr('data-v5-bento-mute', '1').props['aria-pressed'], 'true', '重挂载仍静音');
  await h2.click(addBtn(h2, 'snack.corn'));
  assert.equal(w2.audio.osc, 0, '保持静音时不建振荡器');
  // 点开声 → 有声
  await h2.click(h2.oneAttr('data-v5-bento-mute', '1'));
  assert.equal(w2.store['sharkpig-games:bento-v7-mute'], '0');
  await h2.click(addBtn(h2, 'snack.jianbing'));
  assert.ok(w2.audio.osc > 0, '开声后恢复落盒音');
});

test('空篮 / 缺数据：12 格全空显示「篮子空着」便条、0 件不可寄、点空食材只给短句、无目录不崩', async () => {
  const empty = makeBento(bentoState({ inv: {} }), null);
  empty.paint();
  await openBox(empty);
  assert.equal(empty.byAttr('data-v5-bento-empty', '1').length, 1, '空篮便条');
  assert.ok(empty.text().includes('篮子空着，先去做点吃的。'));
  assert.equal(empty.byAttr('data-v5-bento-item', 'add').length, 12, '12 格仍在（展示空篮）');
  assert.equal(empty.byAttr('data-v5-bento-item', 'add').every((n) => n.props['data-left'] === '0'), true);
  assert.equal(empty.text().includes('空'), true);
  assert.equal(empty.byClass('spg-bv7-send')[0].props.disabled, true, '0 件不可寄');
  assert.equal(empty.byClass('spg-bv7-send')[0].children.join(''), '先装点吃的');
  await empty.click(addBtn(empty, 'snack.corn'));
  assert.ok(empty.text().includes('背包里的「水果玉米」不够了，换一样吧。'), '点空食材：短句');
  assert.equal(empty.byAttr('data-v5-bento-empty', '1').length, 1, '空态仍在');
  assert.equal(empty.calls.length, 0);

  // catalog 缺失：不崩、空态、没有可装按钮
  const noCat = makeBento({ phase: 'idle', inventory: {}, canteen: {}, secondLife: { status: 'away', trip: { startedAt: 5 } } }, null);
  noCat.paint();
  await openBox(noCat);
  assert.equal(noCat.byAttr('data-v5-bento-empty', '1').length, 1);
  assert.equal(noCat.byAttr('data-v5-bento-item', 'add').length, 0);
  assert.equal(noCat.byClass('spg-bv7-send')[0].props.disabled, true);
  assert.equal(noCat.byAttr('data-v5-bento-slot').length, 3);

  // 三格未满也能寄：1 件 → 直接丝带 → 已寄出
  const one = makeBento(bentoState(), async () => ({ ok: true }), { timing: { close: 2, fly: 5, tieAuto: 500 } });
  one.paint();
  await openBox(one);
  await one.click(addBtn(one, 'snack.corn'));
  await one.click(one.oneAttr('data-v5-bento-send', '1'));
  assert.equal(one.byAttr('data-v5-bento-tie', '1').length, 1, '1 件也能寄（不强制装满）');
  await one.click(one.byAttr('data-v5-bento-tie', '1')[0]);
  assert.equal(one.byAttr('data-v5-bento-sent', '1').length, 1);
  assert.deepEqual(slotKeys(one), ['snack.corn', '', '']);
});

test('trip 切换：新一趟重置已寄锁、三格与丝带，不让上一趟状态粘住新行程', async () => {
  const hh = makeBento(bentoState(), async () => ({ ok: true }), { timing: { close: 2, fly: 4, tieAuto: 500 } });
  hh.paint();
  await pack3(hh);
  await sendToSent(hh);
  assert.equal(hh.byAttr('data-v5-bento-sent', '1').length, 1);
  // 新一趟（新 tripId）回来又出门：组件仍挂载但 trip 变了
  const next = bentoState({ sl: { status: 'away', away: true, awaySince: 2000, trip: { startedAt: 2000 } } });
  next.canteen.bento = null;
  hh.setState(next);
  hh.paint();
  hh.paint();
  assert.equal(hh.byAttr('data-v5-bento-box').length, 0, '换趟后合上木桌');
  assert.equal(hh.byAttr('data-v5-bento-open', '1').length, 1, '入口回来');
  await openBox(hh);
  assert.equal(hh.byAttr('data-v5-bento-sent').length, 0, '新一趟不再继承已寄锁');
  assert.deepEqual(slotKeys(hh), ['', '', ''], '三格清空');
  assert.equal(hh.byClass('spg-bv7-progress')[0].props['data-v5-bento-progress'], '0');
  assert.equal(hh.byClass('spg-bv7-send')[0].props.disabled, true);
});
