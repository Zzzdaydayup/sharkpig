/**
 * V5.2 食堂便当 UI（89a CanteenBento）与 80-canteen 两页签/奖励/away 守卫测试。
 * 独立小 fake React 直接挂 CanteenBento（真实 89a 代码），不依赖完整客户端装配。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const PART_DIR = new URL('../../lib/client/parts/', import.meta.url);
const readPart = (name) => readFileSync(new URL(name, PART_DIR), 'utf8');
const SRC_50 = readPart('50-panels-core.js');
const SRC_80 = readPart('80-canteen.js');
const SRC_32 = readPart('32-canteen-v4.js');
const SRC_82 = readPart('82-diary.js');
const SRC_89 = readPart('89-travel-world.js');
const SRC_89A = readPart('89a-travel-diary.js');
const SRC_35 = readPart('35-travel-diary-css.js');

const BANNED = ['出发', '目的地', '选城', '选目的地', '排路线', '路线', '行囊', '失败', '倒计时', '归期', '领取', '属性', '点数',
  '100城', '100/100', '100 / 100', '进度', '奖励', '等级', '签到', '排行', '每日任务', '剩余', '充值', '购买', '付费', '限时', '体力', '广告'];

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

const CAT = {
  'snack.corn': { kind: 'snack', name: '水果玉米', rarity: 'rare', emoji: '🌽' },
  'snack.jelly': { kind: 'snack', name: '摇摆果冻', rarity: 'common', emoji: '🍮' },
  'drink.tea': { kind: 'drink', name: '海盐苏打', rarity: 'common', emoji: '🥤' },
  'drink.milk': { kind: 'drink', name: '云朵牛奶', rarity: 'epic', emoji: '🥛' },
};

function bentoState(opts = {}) {
  const away = opts.away !== false;
  const sl = away
    ? { status: 'away', away: true, awaySince: 1000, trip: { startedAt: 1000 } }
    : { status: 'home', away: false, awaySince: 0, trip: null };
  return {
    phase: 'idle', catalog: CAT,
    inventory: opts.inv || { 'snack.corn': 2, 'snack.jelly': 1, 'drink.tea': 1, 'drink.milk': 1 },
    canteen: Object.assign({ satiety: 60, thirst: 50, bento: null, bentoReceipt: null }, opts.canteen || {}),
    secondLife: sl,
  };
}

function makeBento(st, actImpl) {
  const fake = createFakeReact();
  const IcoStub = (name, opts) => fake.React.createElement('svg', {
    'aria-hidden': 'true', 'data-ico': name,
    width: (opts && opts.size) || 14, height: (opts && opts.size) || 14,
  });
  const sandbox = { console, React: fake.React, h: fake.React.createElement, Ico: IcoStub };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(SRC_89A + '\n;globalThis.__Bento = CanteenBento;\n', sandbox, { filename: '89a-travel-diary.js' });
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
  const paint = () => { tree = fake.render(fake.React.createElement(sandbox.__Bento, { st: stNow, act, setToast: (t) => { toasts.push(String(t)); }, away: stNow.secondLife && stNow.secondLife.status === 'away' })); return tree; };
  const click = async (node) => {
    assert.ok(node && node.__host, '点击目标必须是 host');
    const handler = node.props && node.props.onClick;
    assert.equal(typeof handler, 'function', '节点没有 onClick');
    assert.ok(!node.props.disabled, '节点 disabled，不能点：' + textOf(node).slice(0, 26));
    const ev = { target: node, currentTarget: node, preventDefault() {}, stopPropagation() {} };
    const ret = handler(ev);
    if (ret && typeof ret.then === 'function') await ret;
    await new Promise((r) => setTimeout(r, 0));
    paint();
    return ret;
  };
  return {
    paint, click, tree: () => tree, text: () => textOf(tree), calls, toasts,
    byAttr: (...args) => byAttr(tree, ...args), byClass: (c) => byClass(tree, c), oneAttr: (...args) => oneByAttr(tree, ...args),
    setState: (next) => { stNow = next; }, state: () => stNow,
  };
}

const addBtn = (hh, key) => hh.byAttr('data-v5-bento-item', 'add').find((n) => n.props['data-key'] === key) || null;
const remBtn = (hh, key) => hh.byAttr('data-v5-bento-item', 'remove').find((n) => n.props['data-key'] === key) || null;

// ═════════════════════════════ 1. 源码守卫 ═════════════════════════════

test('源码守卫：80 只留 食堂/委托、无 DiaryPage/diary tab、记进日记保留、away 禁 /feed；89 接 diary；89a 只走 /bento；35 CSS 前缀', () => {
  assert.ok(SRC_80.includes("tabBtn('scene', '食堂')") && SRC_80.includes("tabBtn('quests', '委托'"), '食堂只有两枚页签');
  assert.ok(!SRC_80.includes("tabBtn('diary'") && !SRC_80.includes('diaryHeadNode'), '日记 tab 与旧 head 已删');
  assert.ok(!SRC_80.includes('DiaryPage'), '80 不再渲染 DiaryPage');
  assert.ok(SRC_80.includes('记进日记') && SRC_80.includes('title: \'奖励：记进日记\''), '委托奖励「记进日记」保留');
  assert.ok(SRC_80.includes("canteenTab === 'diary'") && SRC_80.includes('canteenTabNow'), '旧 diary 状态回退 scene');
  assert.ok(SRC_80.includes('CanteenBento'), 'away 便当组件接进食堂');
  assert.ok(SRC_80.includes('if (awayNow && sel)') && SRC_80.includes('disabled: awayNow || !sel'), 'away 时喂食/放桌上被拦住');
  assert.ok(SRC_80.includes("act('/feed'"), '在家喂食原逻辑仍在');
  assert.ok(SRC_80.includes("Ico('book'") && SRC_80.includes("'记进日记'"), '委托奖励图标/文案保留');

  assert.ok(SRC_89.includes("hot === 'diary'") && SRC_89.includes("type: 'diary'") && SRC_89.includes('TwDiaryBook'), '89 接 diary hotspot → 日记本 overlay');
  assert.ok(!SRC_89.includes('portalFn(overlayNode, document.body)'), '不 portal 到 body');
  assert.ok(SRC_89.includes('portalHost') && SRC_89.includes(".spg.spg-travelpanel"), '保留 portal 到 .spg.spg-travelpanel');
  assert.ok(SRC_89A.includes('function TwDiaryBook') && SRC_89A.includes('h(DiaryPage, { st: st })'), '89a 复用 82 DiaryPage');
  assert.ok(SRC_89A.includes('鲨猪的日记本') && SRC_89A.includes('data-v5-diary-book'), 'V5 日记本标题/锚点');
  assert.ok(!SRC_89A.includes('createPortal') && !SRC_89A.includes('document.body'), '89a 不 portal');
  assert.ok(!SRC_89A.includes("'/feed'") && !SRC_89A.includes('fetch('), '89a 不碰 /feed、不 fetch');
  assert.ok(SRC_89A.includes("actFn('/bento'") && SRC_89A.includes('data-v5-bento-open') && SRC_89A.includes('data-v5-bento-send') && SRC_89A.includes('data-v5-bento-receipt'), '便当只走 /bento + 契约锚点');
  assert.ok(SRC_89A.includes('这一趟已经寄过一份了') && !SRC_89A.includes('倒计时'), '一趟一份；无倒计时');
  assert.ok(SRC_89A.includes("className: 'spg-allbtn spg-tiffin-entry'") && SRC_89A.includes("'寄便当'")
    && SRC_89A.includes("'data-v5-bento-away': '1'") && SRC_89A.includes("'data-v5-bento-open': '1'"),
    'away 入口是「寄便当」按钮（复用菜单按钮样式）');
  assert.ok(!SRC_89A.includes('spg-tiffin-away') && !SRC_89A.includes('装便当')
    && !SRC_35.includes('spg-tiffin-away') && !SRC_35.includes('spg-tiffin-open'),
    '旧 away 横幅与「装便当」入口已删除');
  assert.ok(SRC_32.includes('.spg.spg-pixel .spg-allbtn.spg-tiffin-entry{top:130px}'),
    '「寄便当」贴在「菜单」（top:96 + 28 + 6）正下方');
  const awayPoolMatch = SRC_32.match(/const CANTEEN_AWAY_SAY = Object\.freeze\(\[([\s\S]*?)\]\);/);
  const awayPool = awayPoolMatch ? [...awayPoolMatch[1].matchAll(/'([^']+)'/g)].map((m) => m[1]) : [];
  assert.ok(awayPool.length >= 6 && awayPool.includes('鲨猪又出门了？真爱出去玩'), 'away 奶蛙台词池 >=6 条，含用户给的示例');
  assert.ok(awayPool.every((s) => !/饿|渴|昏|吃不下/.test(s)), 'away 台词不再使用饥饿/口渴/吃撑等状态话术');
  assert.ok(SRC_32.includes('pickCanteenAwaySay') && SRC_32.includes('Math.random')
    && SRC_50.includes('useState(() => pickCanteenAwaySay())'), '每次打开页面随机抽一句，state 只初始化一次');
  assert.ok(SRC_50.includes("const awayNow = !!(st && st.secondLife && st.secondLife.status === 'away')"),
    'away 判定由 50 统一给出（顶部/食堂/委托共用）');
  assert.ok(SRC_50.includes('const moodNow = (!awayNow &&'), 'away 不再产出 mood 徽章');
  assert.ok(SRC_80.includes('const gaugesNode = awayNow ? null :'), 'away 隐藏饱食/水分条');
  assert.ok(SRC_80.includes("'data-v5-quests-away': '1'") && SRC_80.includes('鲨猪不在家，暂无委托'),
    'away 委托页只显示「鲨猪不在家，暂无委托」占位');
  assert.ok(SRC_80.includes('const moodSay = awayNow ? { text: awaySay') && SRC_80.includes("'data-v5-chef-away'"),
    'away 奶蛙台词来自独立随机池');
  assert.ok(SRC_32.includes('.spg.spg-pixel.spg-canteen-away .spg-chefsay{top:132px}'), 'away 台词避开饭票木牌');
  assert.ok(!SRC_82.includes('🐷') && SRC_82.includes('spg-diary-paper') && SRC_82.includes('diaryShift(today, -1)') && SRC_82.includes("fetch(API + '/diary/compose'"), '82 逻辑保留、V5 里去掉大猪 emoji');

  assert.ok(SRC_35.includes('.tw-diary-book{') && SRC_35.includes('.spg-tiffin-veil{') && SRC_35.includes('.spg-tiffin-receipt{'), '35 纸本/便当样式');
  const raw35 = SRC_35.slice(SRC_35.indexOf('`') + 1, SRC_35.lastIndexOf('`'));
  const cls35 = [...new Set([...raw35.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1]))];
  const bad35 = cls35.filter((c) => !c.startsWith('tw-') && !c.startsWith('spg-tiffin-') && !c.startsWith('spg-diary-') && c !== 'spg-tiffin');
  assert.deepEqual(bad35, [], '35 class 前缀越界：' + bad35.join(', '));
  for (const w of BANNED) {
    assert.ok(!SRC_89A.includes(w), '89a 不应出现禁用词「' + w + '」');
    assert.ok(!SRC_35.includes(w), '35 不应出现禁用词「' + w + '」');
  }
});

// ═════════════════════════════ 2. 在家 / away 入口 ═════════════════════════════

test('便当：在家无回执时不渲染任何便当物件（原有食堂不受影响）；away 只显示「寄便当」按钮；无倒计时', () => {
  const hh = makeBento(bentoState({ away: false }), null);
  hh.paint();
  assert.equal(hh.byAttr('data-v5-bento-away').length, 0);
  assert.equal(hh.byAttr('data-v5-bento-open').length, 0);
  assert.equal(hh.byAttr('data-v5-bento-receipt').length, 0);
  assert.equal(hh.calls.length, 0);
  assert.equal(hh.text(), '');

  const aw = makeBento(bentoState(), null);
  aw.paint();
  assert.equal(aw.byAttr('data-v5-bento-away', '1').length, 1, 'away 提示');
  assert.equal(aw.byAttr('data-v5-bento-open', '1').length, 1, '打开便当盒入口');
  assert.equal(aw.byAttr('data-v5-bento-box').length, 0, '默认不占主画面');
  const t = aw.text();
  const entry = aw.oneAttr('data-v5-bento-open', '1');
  assert.equal(entry.type, 'button', '入口必须是一个按钮');
  assert.equal(t, '寄便当', '只显示「寄便当」三个字，不再有整条提示横幅');
  assert.equal(entry, aw.oneAttr('data-v5-bento-away', '1'), '一个节点同时是 away 入口与打开入口');
  assert.ok(clsOf(entry).includes(' spg-allbtn ') && clsOf(entry).includes(' spg-tiffin-entry '), '复用食堂菜单按钮的像素样式');
  assert.ok(!t.includes('倒计时') && !t.includes('再等') && !t.includes('奖励') && !t.includes('饭票'));
  assert.equal(aw.calls.length, 0, '仅显示不发请求');
});

// ═════════════════════════════ 3. 便当盒选择 / 合计 / 加减 / 三格 ═════════════════════════════

test('便当盒：3 槽、库存选 1..3 件（可重复、可移除）、饱食/水分合计正确、未选不可寄、第四件提示三格', async () => {
  const hh = makeBento(bentoState(), null);
  hh.paint();
  await hh.click(hh.oneAttr('data-v5-bento-open', '1'));
  let t = hh.text();
  assert.ok(t.includes('给它寄一份便当') && t.includes('它在外面会自己吃，这份是加餐'), '便当盒文案');
  assert.equal(hh.byAttr('data-v5-bento-slot').length, 3, '3 格便当盒');
  assert.equal(hh.byAttr('data-v5-bento-item', 'add').length, 4, '库存 4 种可装');
  assert.equal(hh.byAttr('data-v5-bento-empty').length, 0);
  assert.equal(hh.oneAttr('data-v5-bento-send', '1').props.disabled, true, '未选不可寄');
  assert.equal(hh.byAttr('data-v5-bento-total-food')[0].props['data-v5-bento-total-food'], '0');
  assert.equal(hh.byAttr('data-v5-bento-total-drink')[0].props['data-v5-bento-total-drink'], '0');

  // 加：rare 零食 水果玉米 ×2 → 饱食 30+30=60，水分 3+3=6
  await hh.click(addBtn(hh, 'snack.corn'));
  assert.equal(hh.byAttr('data-v5-bento-slot')[0].props['data-key'], 'snack.corn');
  assert.equal(hh.byAttr('data-v5-bento-slot')[1].props['data-key'], '');
  assert.equal(hh.byAttr('data-v5-bento-total-food')[0].props['data-v5-bento-total-food'], '30');
  assert.equal(hh.byAttr('data-v5-bento-total-drink')[0].props['data-v5-bento-total-drink'], '3');
  await hh.click(addBtn(hh, 'snack.corn'));
  assert.equal(hh.byAttr('data-v5-bento-slot')[1].props['data-key'], 'snack.corn', '同 key 可装多件（按库存）');
  assert.equal(hh.byAttr('data-v5-bento-total-food')[0].props['data-v5-bento-total-food'], '60');
  assert.equal(hh.byAttr('data-v5-bento-total-drink')[0].props['data-v5-bento-total-drink'], '6');
  assert.equal(addBtn(hh, 'snack.corn').props['aria-disabled'], 'true', '库存 2 份装完后该食材加不了');
  // 加：common 饮料 海盐苏打（common: drink → 食 2 / 水 22）→ 62 / 28
  await hh.click(addBtn(hh, 'drink.tea'));
  assert.equal(hh.byAttr('data-v5-bento-total-food')[0].props['data-v5-bento-total-food'], '62');
  assert.equal(hh.byAttr('data-v5-bento-total-drink')[0].props['data-v5-bento-total-drink'], '28');
  assert.equal(hh.oneAttr('data-v5-bento-send', '1').props.disabled, false, '选满 3 件可寄');
  assert.ok(hh.text().includes('饱食 +62') && hh.text().includes('水分 +28'), '合计文案可读');
  // 第四件：不增加槽位，给三格提示
  await hh.click(hh.byAttr('data-v5-bento-item', 'add').find((n) => n.props['data-key'] === 'snack.jelly'));
  assert.equal(hh.byAttr('data-v5-bento-item', 'add').filter((n) => n.props['data-key'] === 'snack.jelly').length, 1);
  assert.equal(hh.byAttr('data-v5-bento-slot').filter((n) => n.props['data-key']).length, 3, '仍只有 3 件');
  assert.ok(hh.text().includes('便当盒只有三格'), '第四件提示三格');
  assert.equal(hh.calls.length, 0, '装盒过程不发请求');

  // 移除饮料 → 2 件：60 / 6；再换 epic 饮料 云朵牛奶（食 2 / 水 38）→ 62 / 44
  await hh.click(remBtn(hh, 'drink.tea'));
  assert.equal(hh.byAttr('data-v5-bento-total-food')[0].props['data-v5-bento-total-food'], '60');
  assert.equal(hh.byAttr('data-v5-bento-total-drink')[0].props['data-v5-bento-total-drink'], '6');
  assert.equal(hh.byAttr('data-v5-bento-slot')[2].props['data-key'], '');
  await hh.click(addBtn(hh, 'drink.milk'));
  assert.equal(hh.byAttr('data-v5-bento-total-food')[0].props['data-v5-bento-total-food'], '62');
  assert.equal(hh.byAttr('data-v5-bento-total-drink')[0].props['data-v5-bento-total-drink'], '44');
  assert.equal(hh.calls.length, 0, '移除/装盒都不请求');
});

// ═════════════════════════════ 4. 寄出：POST /bento {keys}、一趟一份、已寄出状态 ═════════════════════════════

test('寄便当：只 POST /bento {keys}（不调 /feed）、成功后已寄出不可再寄；已寄出的远端快照也拦住；一趟一份', async () => {
  const calls = [];
  const hh = makeBento(bentoState(), async (path, body) => { calls.push({ path, body }); return { ok: true, phase: 'idle' }; });
  hh.paint();
  await hh.click(hh.oneAttr('data-v5-bento-open', '1'));
  await hh.click(addBtn(hh, 'snack.corn'));
  await hh.click(addBtn(hh, 'snack.corn'));
  await hh.click(addBtn(hh, 'drink.milk'));
  await hh.click(hh.oneAttr('data-v5-bento-send', '1'));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].path, '/bento', '只走 /bento');
  assert.deepEqual(calls[0].body, { keys: ['snack.corn', 'snack.corn', 'drink.milk'] });
  assert.equal(calls.every((c) => c.path !== '/feed'), true, '绝不经 /feed');
  assert.equal(hh.byAttr('data-v5-bento-sent', '1').length, 1, '已寄出标记');
  assert.equal(hh.oneAttr('data-v5-bento-send', '1').props.disabled, true, '已寄出按钮禁用');
  assert.ok(hh.text().includes('已寄出'), '已寄出');
  assert.ok(hh.text().includes('水果玉米') && hh.text().includes('云朵牛奶'), '已装食物仍可见');
  assert.equal(hh.byAttr('data-v5-bento-total-food')[0].props['data-v5-bento-total-food'], '62', '已寄出后合计仍按已装便当显示');
  assert.equal(hh.byAttr('data-v5-bento-total-drink')[0].props['data-v5-bento-total-drink'], '44');
  assert.equal(hh.byAttr('data-v5-bento-open').length, 0, '已打开便当盒时不重复显示入口');
  // 一趟一份：就算绕过 disabled 再调一次 onClick 也不发第二次请求
  hh.oneAttr('data-v5-bento-send', '1').props.onClick({});
  await new Promise((r) => setTimeout(r, 0));
  hh.paint();
  assert.equal(calls.length, 1, '一趟一份：再点也不请求');
  assert.ok(hh.text().includes('这一趟已经寄过一份了'), '已寄出提示');

  // 重新打开一个已寄出的远端快照（canteen.bento 匹配当前 tripId）→ 直接是已寄出，不可再寄
  const remote = bentoState({ canteen: { bento: { tripId: '1000', keys: ['snack.corn'], gains: { food: 30, water: 3 }, sentAt: 1 } } });
  const hr = makeBento(remote, async () => ({ ok: true }));
  hr.paint();
  assert.equal(hr.byAttr('data-v5-bento-away', '1').length, 1);
  await hr.click(hr.oneAttr('data-v5-bento-open', '1'));
  assert.equal(hr.byAttr('data-v5-bento-sent', '1').length, 1);
  assert.equal(hr.oneAttr('data-v5-bento-send', '1').props.disabled, true);
  assert.ok(hr.text().includes('这一趟已经寄出') && hr.text().includes('水果玉米'));
  assert.equal(hr.byAttr('data-v5-bento-item', 'add').every((n) => n.props.disabled === true), true, '已寄出时不能继续装');
  hr.oneAttr('data-v5-bento-send', '1').props.onClick({});
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(hr.calls.length, 0, '已寄出的快照不再请求');
});

// ═════════════════════════════ 5. 失败 / 空库存 / 回执 ═════════════════════════════

test('便当失败不改状态：out-of-stock 等给短提示、便当还在手里可重试；空库存给空态；回执显示城市+食物名+吃光啦且不挡按钮', async () => {
  const fail = makeBento(bentoState(), async () => ({ ok: false, reason: 'out-of-stock' }));
  fail.paint();
  await fail.click(fail.oneAttr('data-v5-bento-open', '1'));
  await fail.click(addBtn(fail, 'snack.corn'));
  await fail.click(fail.oneAttr('data-v5-bento-send', '1'));
  assert.equal(fail.calls.length, 1);
  assert.equal(fail.calls[0].path, '/bento');
  assert.equal(fail.byAttr('data-v5-bento-sent').length, 0, '没成功不算已寄出');
  assert.ok(fail.text().includes('背包里的这份不够了'), 'out-of-stock 短提示');
  assert.equal(fail.byAttr('data-v5-bento-slot')[0].props['data-key'], 'snack.corn', '便当还在手里');
  assert.equal(fail.oneAttr('data-v5-bento-send', '1').props.disabled, false, '可重试');
  assert.ok(fail.toasts.length >= 1, 'toast 也给');
  fail.oneAttr('data-v5-bento-send', '1').props.onClick({});
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(fail.calls.length, 2, '可重试（仍只发 /bento）');

  const notAway = makeBento(bentoState(), async () => ({ ok: false, reason: 'not-away' }));
  notAway.paint();
  await notAway.click(notAway.oneAttr('data-v5-bento-open', '1'));
  await notAway.click(addBtn(notAway, 'snack.corn'));
  await notAway.click(notAway.oneAttr('data-v5-bento-send', '1'));
  assert.ok(notAway.text().includes('它已经回来了'), 'not-away 提示');
  assert.equal(notAway.byAttr('data-v5-bento-sent').length, 0);

  // 空库存：空态，不可装/不可寄无请求
  const empty = makeBento(bentoState({ inv: {} }), null);
  empty.paint();
  await empty.click(empty.oneAttr('data-v5-bento-open', '1'));
  assert.equal(empty.byAttr('data-v5-bento-empty', '1').length, 1, '空库存空态');
  assert.equal(empty.byAttr('data-v5-bento-item', 'add').length, 0);
  assert.equal(empty.oneAttr('data-v5-bento-send', '1').props.disabled, true);
  assert.ok(empty.text().includes('背包里没有可以装的食物'));
  assert.equal(empty.calls.length, 0);

  // 回执（在家）：小纸条显示城市/食物名/吃光啦；不是按钮、不占操作栏、无便当入口
  const rec = bentoState({
    away: false,
    canteen: { bento: null, bentoReceipt: { tripId: '1000', keys: ['snack.corn', 'drink.tea'], foodNames: ['水果玉米', '海盐苏打'], sentAt: 1, returnedAt: 2, cityName: '霍巴特', state: 'returned' } },
  });
  const hr = makeBento(rec, null);
  hr.paint();
  assert.equal(hr.byAttr('data-v5-bento-receipt', '1').length, 1, '空饭盒回执');
  assert.equal(hr.byAttr('data-v5-bento-away').length, 0, '在家无 away 提示');
  assert.equal(hr.byAttr('data-v5-bento-open').length, 0);
  assert.equal(hr.byAttr('data-v5-bento-send').length, 0);
  const t = hr.text();
  for (const phrase of ['空饭盒回执', '霍巴特', '水果玉米', '海盐苏打', '吃光啦']) assert.ok(t.includes(phrase), '回执应出现：' + phrase);
  assert.ok(!/[<>]/.test(t));
  assert.equal(hr.byClass('spg-tiffin-receipt')[0].type, 'div', '回执是纸条不是按钮');
  assert.equal(hr.byClass('spg-tiffin-veil').length, 0, '在家不弹便当盒/不挡按钮');
  assert.equal(hr.calls.length, 0, '回执不发请求');
});
