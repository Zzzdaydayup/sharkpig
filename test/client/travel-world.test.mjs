/**
 * V5「鲨猪的慢日子」TravelWorld（89）外壳测试。
 * 用极小假 React + 假 WorldStage（匹配 88 冻结接口）真跑：场景切换、明信片正反、手账书、
 * 小生灵柜、扭蛋机完整状态机、拆包、三叶草、声音开关与 CSS 覆盖。
 * 真实 88 舞台/素材/构建与截图由 Lead + world-smith 的预览负责。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const PART_DIR = new URL('../../lib/client/parts/', import.meta.url);
const readPart = (name) => readFileSync(new URL(name, PART_DIR), 'utf8');
const SRC_89 = readPart('89-travel-world.js');
const SRC_89A = readPart('89a-travel-diary.js');
const SRC_82 = readPart('82-diary.js');
const SRC_34 = readPart('34-travel-css.js');
const SRC_35 = readPart('35-travel-diary-css.js');
const SRC_80 = readPart('80-canteen.js');
const SRC_30 = readPart('30-css.js');
const SRC_31 = readPart('31-away-css.js');
const API_BASE = '/sharkpig-games';

const BANNED = ['出发', '目的地', '选城', '选目的地', '排路线', '路线', '行囊', '失败', '倒计时', '归期', '领取', '属性', '点数',
  '100城', '100/100', '100 / 100', '进度', '奖励', '等级', '签到', '排行', '每日任务', '剩余', '充值', '购买', '付费', '限时', '体力', '广告'];

// ───────────────── Fake React（与 away-panel 同款最小 hooks 渲染器） ─────────────────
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
function oneByClass(tree, cls) { const list = byClass(tree, cls); assert.equal(list.length, 1, 'class .' + cls + ' 应恰好 1 个，实际 ' + list.length); return list[0]; }
function byAttr(tree, name, value) { const has = arguments.length >= 3; return hostNodes(tree).filter((n) => n.props && (has ? String(n.props[name]) === String(value) : n.props[name] != null)); }
function oneByAttr(tree, name, value) { const list = byAttr(tree, name, value); assert.equal(list.length, 1, name + '=' + value + ' 应恰好 1 个，实际 ' + list.length); return list[0]; }
function buttons(tree) { return hostNodes(tree).filter((n) => n.type === 'button'); }
function buttonByText(tree, text) { return buttons(tree).find((b) => textOf(b).includes(text)) || null; }
function allStrings(tree) {
  const out = [];
  walk(tree, (n) => {
    if (typeof n === 'string') { out.push(n); return; }
    if (!n || !n.__host || !n.props) return;
    for (const [k, v] of Object.entries(n.props)) { if (k === 'className' || k === 'children') continue; if (typeof v === 'string') out.push(v); }
  });
  return out;
}

const ALL_TW = new Set();
function assertClean(hh, label) {
  const text = hh.text();
  const strings = hh.strings().join(' | ');
  for (const word of BANNED) {
    assert.ok(!text.includes(word), label + '：文案不应出现「' + word + '」');
    assert.ok(!strings.includes(word), label + '：属性/URL 不应出现「' + word + '」');
  }
  assert.doesNotMatch(text, /eta/i, label + '：文案不应出现 ETA');
  assert.doesNotMatch(strings, /eta/i, label + '：属性不应出现 ETA');
  for (const node of hh.hosts()) {
    const raw = String((node.props && node.props.className) || '');
    for (const token of raw.split(/\s+/).filter(Boolean)) {
      if (token.startsWith('tw-')) { ALL_TW.add(token); continue; }
      if (token === 'prev' || token === 'next') continue; // 82 DiaryPage 原有箭头修饰类（legacy 纸面内部）
      assert.ok(token.startsWith('v5w') || token.startsWith('spg') || token.startsWith('v5'), label + '：出现了非预期的外部类 ' + token);
    }
  }
}

// ───────────────── 夹具（真实 view 形状：capsules/catalog quip/charmId/clover） ─────────────────
const T1 = new Date(2026, 8, 12, 10, 0, 0).getTime();
const T2 = new Date(2026, 8, 13, 10, 0, 0).getTime();
const clone = (x) => JSON.parse(JSON.stringify(x));

const CHARM_ROWS = [
  ['cloud', '糖霜云', 'SSR', '在窗边下一场很小的雨'], ['moon_cat', '月光猫', 'SSR', '趴在窗台打盹'],
  ['crane', '纸鹤邮差', 'SSR', '叼着信飞去又飞回'], ['sun_lamp', '小太阳灯', 'SSR', '夜里把屋子烘得暖暖的'],
  ['dew', '露水精灵', 'SSR', '草叶上刚醒来的小绿芽'], ['star_snail', '星屑蜗牛', 'SSR', '壳上藏着一小片银河'],
  ['chime_ray', '风铃鳐', 'SSR', '游过时留下一串风铃'], ['tea_time', '时间茶壶', 'SSR', '壶嘴冒着慢吞吞的钟表蒸汽'],
  ['snore_pot', '打鼾茶壶', 'SR', '一边烧水一边打小呼噜'], ['salt', '海盐瓶', 'SR', '下雨天会结一小粒盐'],
  ['postmark', '邮戳印章', 'SR', '把今天轻轻盖在信上'], ['snowball', '雪球', 'SR', '住在冰箱里，偶尔滚出来'],
  ['music_box', '音乐盒', 'SR', '只肯唱半首旧曲子'], ['cactus', '小盆栽', 'SR', '不用浇水，也会好好长'],
  ['candle', '烛台', 'SR', '把影子照得很软很软'], ['magnifier', '放大镜', 'SR', '专门找掉在地上的小东西'],
  ['compass', '小罗盘', 'SR', '总是指向有茶香的地方'], ['pudding', '布丁', 'SR', '晃一下，就抖三下'],
  ['wind_chime', '风铃', 'SR', '有风的时候替屋子说话'], ['knit_spider', '织毛线的小蜘蛛', 'SR', '织毛线，也织一点网'],
  ['shell_radio', '贝壳收音机', 'SR', '贴着耳朵能听见海'], ['star_jar', '星星罐', 'SR', '装了一罐会打盹的星星'],
  ['ink', '墨水瓶', 'SR', '只吸夜色和一点点墨'], ['travel_pillow', '旅行枕', 'SR', '记得每一次出门的形状'],
  ['stamp', '小邮票', 'R', '边角有一点没撕齐'], ['paper_boat', '纸船', 'R', '在洗脸盆里绕过一小圈'],
  ['keyring', '钥匙圈', 'R', '替钥匙保管一个秘密'], ['badge', '小徽章', 'R', '别在旧外套上最合适'],
  ['shell', '贝壳', 'R', '贴着耳朵能听见很远的海'], ['button', '纽扣', 'R', '从某件大衣上掉下来的'],
  ['feather', '羽毛', 'R', '不知道是哪只鸟落下的'], ['pebble', '小石子', 'R', '圆圆的，适合放在口袋'],
  ['candy_wrap', '糖纸', 'R', '折一折，会亮亮的'], ['dried_flower', '干花', 'R', '颜色淡了，香味还在'],
  ['ticket', '车票', 'R', '终点站被磨得看不清了'], ['map_scrap', '地图碎片', 'R', '只够画到下一个转角'],
  ['bell', '小铃铛', 'R', '轻轻一碰，就想起放学'], ['cap', '瓶盖', 'R', '还留着一点点汽水味'],
  ['clothespin', '小木夹', 'R', '能夹住一张便条和半句话'], ['sticker', '贴纸', 'R', '贴在哪儿，哪儿就亮一点'],
];
function makeCatalog() {
  return CHARM_ROWS.map((r) => ({ id: r[0], name: r[1], rarity: r[2], quip: r[3], image: API_BASE + '/life/art/charm-' + r[0] + '.png' }));
}
function makeRules() {
  return { rates: { SSR: 3, SR: 17, R: 80 }, costs: { single: 1, ten: 10 }, srPity: 10, ssrPity: 60, beginnerSSR: 10,
    dupStamps: { R: 1, SR: 3, SSR: 10 }, tripStamps: 10, welcomeStamps: 10, cloverStamps: 1, cloverMax: 3 };
}
function makeCaps(over = {}) {
  const owned = Object.assign({ cloud: 1, tea_time: 1, shell_radio: 1, stamp: 2 }, over.owned || {});
  const catalog = over.catalog || makeCatalog();
  const stamps = over.stamps != null ? over.stamps : 11;
  return Object.assign({
    stamps, pulls: 0, srPity: 0, ssrPity: 0, guaranteed: false, beginnerSSR: 10,
    featuredId: 'cloud', featured: catalog.find((c) => c.id === 'cloud') || catalog[0],
    owned, ownedCount: Object.keys(owned).length, catalog, rules: makeRules(),
  }, over, { stamps, ownedCount: Object.keys(owned).length, catalog });
}
function makeOldGacha(stamps = 11) {
  const old = [
    ['city:lisbon', '里斯本', 'SSR', 'city', '旧日的里斯本，电车比现在慢。', '', '/travel/photo/lisbon.jpg'],
    ['city:newyork', '纽约', 'SSR', 'city', '旧日的纽约，霓虹灯还没睡。', '', '/travel/photo/newyork.jpg'],
    ['friend:grandma', '织毛衣的奶奶', 'SR', 'friend', '她总在窗边织毛衣。', '邻居', ''],
    ['friend:tea_owner', '茶馆老板', 'SR', 'friend', '茶馆的灯亮到很晚。', '旧识', ''],
    ['object:ticket', '旧车票', 'SR', 'object', '目的地被磨得看不清了。', '', '/travel/art/object-ticket.jpg'],
    ['object:coin', '旧硬币', 'R', 'object', '硬币背面有一道划痕。', '', '/travel/art/object-coin.jpg'],
    ['object:shell', '小贝壳', 'R', 'object', '贴近耳朵有海的声音。', '', '/travel/art/object-shell.jpg'],
    ['object:key', '旧钥匙', 'R', 'object', '不知道开哪一扇门。', '', '/travel/art/object-key.jpg'],
    ['object:ribbon', '红丝带', 'R', 'object', '系在旧箱子上的红丝带。', '', '/travel/art/object-ribbon.jpg'],
  ];
  const catalog = old.map(([id, name, rarity, kind, line, sub, image]) => ({ id, name, rarity, kind, image: image || '', sub: sub || '', line: line || '' }));
  const owned = { 'city:lisbon': 2, 'city:newyork': 1, 'friend:grandma': 1, 'friend:tea_owner': 1, 'object:ticket': 1, 'object:coin': 1, 'object:shell': 1, 'object:key': 1, 'object:ribbon': 1 };
  return { stamps, pulls: 10, srPity: 3, ssrPity: 17, guaranteed: false, featuredId: 'city:lisbon', owned, ownedCount: 9,
    featured: catalog[0], catalog, rules: makeRules() };
}
function makeRet(over = {}) {
  return Object.assign({
    id: 'ret-lisbon', at: T1, cityId: 'lisbon', cityName: '里斯本', title: '坡上的黄色电车', seen: true,
    lines: ['坡很陡，我走得很慢。', '海风把耳朵吹得凉凉的。'], note: '篮子里的苹果我路上吃了。', noteSource: 'template',
    photo: { src: API_BASE + '/travel/photo/lisbon.jpg', alt: '', filter: 'warm', tilt: -1.4, caption: '从坡顶看下去' },
    friend: { id: 'grandma', name: '织毛衣的奶奶', role: '邻居', image: '', metBefore: false },
    guest: { id: 'station_cat', name: '车站的橘猫', role: '站台常客', image: '', line: '它蹲在行李旁边，看了我很久。' },
    keepsake: { id: 'ticket', name: '旧车票', image: '', note: '边角卷起来了。', fromCity: '里斯本', isNew: true },
    change: { id: 'habit-tea', text: '它开始喜欢在窗边晒太阳。' }, promise: { id: 'promise-sea', text: '下次想去看海。' },
  }, over);
}
function worldHome(over = {}) {
  const returns = over.returns || [makeRet(), makeRet({ id: 'ret-capetown', cityId: 'capetown', cityName: '开普敦', title: '桌山的云', at: T2, note: '山顶的云跑得很快。' })];
  const stamps = over.stamps != null ? over.stamps : 11;
  const owned = over.owned || { cloud: 1, tea_time: 1, shell_radio: 1, stamp: 2 };
  const base = {
    exists: true, version: 3, status: 'home', away: false, awaySince: 0, day: 0,
    awayInfo: { startedAt: 0, day: 0, postcard: null }, latestReturn: returns[0] || null, returns,
    unseenReturns: returns.filter((r) => r && r.seen === false).length,
    keepsakes: [{ id: 'ticket', name: '旧车票', image: '', fromCity: '里斯本', note: '边角卷起来了。', placed: false }],
    friends: [{ id: 'grandma', name: '织毛衣的奶奶', role: '邻居', image: '', placeName: '里斯本', metAt: T1, times: 1 }],
    shelf: [{ id: 'shell', name: '小贝壳', image: '', fromCity: '海边', note: '贴在耳朵上能听见海。' }],
    clovers: 3, gacha: makeOldGacha(stamps), capsules: makeCaps({ stamps, owned, catalog: over.catalog }),
  };
  return Object.assign(base, over, {
    unseenReturns: (over.returns || returns).filter((r) => r && r.seen === false).length,
    gacha: over.gacha || makeOldGacha(stamps),
    capsules: over.capsules || makeCaps({ stamps, owned, catalog: over.catalog }),
  });
}
function worldAway(over = {}) {
  const base = worldHome({ returns: [], unseenReturns: 0 });
  base.status = 'away'; base.away = true; base.awaySince = T1; base.day = 1;
  base.awayInfo = { startedAt: T1, day: 1, postcard: { id: 'pc-hobart', at: T2, cityId: 'hobart', cityName: '霍巴特', image: '', text: '今天海风很大，我在码头坐了很久。', caption: '码头的早晨' } };
  return Object.assign(base, over);
}

function makeWorldServer(initial, options = {}) {
  let sl = clone(initial);
  let fail = '';
  let network = false;
  const fn = async (path, body) => {
    if (fail) { const r = fail; fail = ''; return { ok: false, reason: r }; }
    if (network) return null;
    if (path === '/life/capsule') {
      const count = Number(body && body.count);
      if (count !== 1 && count !== 10) return { ok: false, reason: 'bad-count' };
      const cost = count === 10 ? 10 : 1;
      const stamps = sl.capsules.stamps;
      if (stamps < cost) return { ok: false, reason: 'no-stamps' };
      const pool = options.results || [{ charmId: 'paper_boat', rarity: 'R', isNew: true, dupStamps: 0, featured: false }];
      const results = clone(pool).slice(0, count).map((r) => ({ charmId: r.charmId, rarity: r.rarity, isNew: r.isNew, dupStamps: r.dupStamps, featured: r.featured }));
      let gained = 0;
      sl.capsules.owned = Object.assign({}, sl.capsules.owned);
      results.forEach((r) => { gained += r.dupStamps; sl.capsules.owned[r.charmId] = (sl.capsules.owned[r.charmId] || 0) + 1; });
      const stampsAfter = stamps - cost + gained;
      sl.gacha.stamps = stampsAfter; sl.capsules.stamps = stampsAfter;
      sl.capsules.ownedCount = Object.keys(sl.capsules.owned).length;
      sl.capsules.pulls += count;
      const pull = { count, spent: cost, gained, stampsAfter, featuredId: sl.capsules.featuredId, results,
        srPity: options.srPityAfter != null ? options.srPityAfter : sl.capsules.srPity,
        ssrPity: options.ssrPityAfter != null ? options.ssrPityAfter : sl.capsules.ssrPity,
        guaranteed: options.guaranteedAfter != null ? options.guaranteedAfter : sl.capsules.guaranteed };
      sl.capsules.srPity = pull.srPity; sl.capsules.ssrPity = pull.ssrPity; sl.capsules.guaranteed = pull.guaranteed;
      return { phase: 'idle', secondLife: clone(sl), pull };
    }
    if (path === '/life/see') {
      if (options.seeFail) return { ok: false, reason: 'nope' };
      const id = String(body && body.id);
      const mark = (r) => (r && String(r.id) === id ? Object.assign({}, r, { seen: true }) : r);
      sl.returns = (sl.returns || []).map(mark);
      sl.latestReturn = mark(sl.latestReturn);
      sl.unseenReturns = (sl.returns || []).filter((r) => r && r.seen === false).length;
      return { phase: 'idle', secondLife: clone(sl) };
    }
    if (path === '/life/clover') {
      if (options.cloverFail) return { ok: false, reason: 'no-clover' };
      if (!(sl.clovers > 0)) return { ok: false, reason: 'no-clover' };
      sl.clovers -= 1;
      sl.gacha.stamps += 1; sl.capsules.stamps += 1;
      return { phase: 'idle', secondLife: clone(sl), clover: { harvested: 1, left: sl.clovers } };
    }
    return { ok: false, reason: 'unexpected' };
  };
  return { fn, get sl() { return sl; }, setFail(r) { fail = r || 'nope'; }, setNetwork(v) { network = !!v; } };
}

// ───────────────── 挂载器：假 WorldStage（完全按 world-smith 冻结 props/anchors 的最小替身） ─────────────────
function makeHarness(initialSt, server, extra = {}) {
  const fake = createFakeReact();
  const timers = [];
  const ls = {};
  const diaryFetches = [];
  const sandbox = {
    console, API: API_BASE, React: fake.React, h: fake.React.createElement,
    window: {
      setTimeout: (fn, ms) => { timers.push({ fn, ms: Number(ms) || 0, cancelled: false }); return timers.length; },
      clearTimeout: (id) => { const t = timers[id - 1]; if (t) t.cancelled = true; },
      addEventListener: () => {}, removeEventListener: () => {},
    },
    localStorage: { getItem: (k) => (ls[k] == null ? null : ls[k]), setItem: (k, v) => { ls[k] = String(v); } },
  };
  sandbox.useState = fake.React.useState;
  sandbox.useRef = fake.React.useRef;
  sandbox.useEffect = fake.React.useEffect;
  sandbox.fetch = async (url, opts) => {
    let day = '';
    try { day = JSON.parse((opts && opts.body) || '{}').day || ''; } catch (err) { /* ignore */ }
    diaryFetches.push({ url: String(url), day });
    const entry = extra.diaryEntries ? extra.diaryEntries[day] : null;
    return { json: async () => ({ ok: !!entry, entry: entry || null }) };
  };
  sandbox.globalThis = sandbox;
  sandbox.WorldStage = (props) => {
    sandbox.__stageProps = props;
    const scene = props.scene || 'room';
    const ids = scene === 'room' ? ['door', 'desk', 'shelf', 'diary'] : scene === 'garden' ? ['door', 'gate', 'postbox'] : ['door', 'machine', 'rack'];
    if (scene === 'room' && props.returning) ids.push('parcel');
    if (scene === 'garden' && props.clovers > 0) ids.push('clover');
    const wall = (props.postcards || []).map((pc, i) => fake.React.createElement('button', {
      key: 'wall-' + i, type: 'button', className: 'v5w-wall', 'data-v5-wall-card': String(pc.id || pc.cityId || i), 'data-v5-hot': 'postcard',
      onClick: () => props.onHotspot && props.onHotspot('postcard'),
    }, 'wall'));
    return fake.React.createElement('div', {
      className: 'v5w v5w-test', 'data-v5-world': '1', 'data-v5-scene': scene, 'data-v5-away': props.away ? '1' : '0',
      'data-v5-test-returning': props.returning ? '1' : '0', 'data-v5-test-new-postcard': props.newPostcard ? '1' : '0',
    },
      ids.map((id) => fake.React.createElement('button', {
        key: id, type: 'button', className: 'v5w-hot', 'data-v5-hot': id, 'aria-label': id,
        onClick: () => props.onHotspot && props.onHotspot(id),
      }, id)),
      wall,
      (scene === 'room' ? (props.oldObjects || []) : []).map((o) => fake.React.createElement('button', {
        key: 'oldobj-' + o.id, type: 'button', className: 'v5w-oldobj', 'data-v5-hot': 'old-object:' + o.id,
        'data-v5-old-object': o.id, 'aria-label': '旧物：' + o.name,
        onClick: () => props.onHotspot && props.onHotspot('old-object:' + o.id),
      }, o.name)),
      (scene === 'post' ? (props.oldFriends || []) : []).map((o) => fake.React.createElement('button', {
        key: 'oldfr-' + o.id, type: 'button', className: 'v5w-oldfriend', 'data-v5-hot': 'old-friend:' + o.id,
        'data-v5-old-friend': o.id, 'aria-label': '旧识：' + o.name,
        onClick: () => props.onHotspot && props.onHotspot('old-friend:' + o.id),
      }, o.name)),
    );
  };
  vm.runInNewContext(SRC_82 + '\n' + SRC_89A + '\n' + SRC_89 + '\n;globalThis.__TravelWorld = TravelWorld;\n', sandbox, { filename: '89-travel-world.js' });
  const state = { st: initialSt, calls: [] };
  const act = async (path, body) => {
    state.calls.push({ path, body: body && typeof body === 'object' ? clone(body) : body });
    if (typeof server !== 'function') return { ok: false, reason: 'no-server' };
    const res = await server(path, body, state);
    if (res && res.phase) state.st = res;
    return res;
  };
  let tree = null;
  const paint = () => { tree = fake.render(fake.React.createElement(sandbox.__TravelWorld, { st: state.st, act, setToast: () => {} })); return tree; };
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
  const click = async (node) => {
    assert.ok(node && node.__host, '点击目标必须是 host');
    const handler = node.props && node.props.onClick;
    assert.equal(typeof handler, 'function', '节点没有 onClick');
    assert.ok(!node.props.disabled, '节点 disabled，不能点：' + textOf(node).slice(0, 30));
    const ev = { target: node, currentTarget: node, preventDefault() {}, stopPropagation() {} };
    const ret = handler(ev);
    if (ret && typeof ret.then === 'function') await ret;
    await flush();
    paint();
    return ret;
  };
  const hot = (id) => oneByAttr(tree, 'data-v5-hot', id);
  return {
    state, paint, click, hot,
    tree: () => tree,
    stageProps: () => sandbox.__stageProps,
    text: () => textOf(tree),
    strings: () => allStrings(tree),
    hosts: () => hostNodes(tree),
    byClass: (cls) => byClass(tree, cls),
    one: (cls) => oneByClass(tree, cls),
    byAttr: (...args) => byAttr(tree, ...args),
    oneAttr: (name, value) => oneByAttr(tree, name, value),
    button: (txt) => buttonByText(tree, txt),
    timers: () => timers,
    runTimers: (ms) => { for (const t of timers) { if (t.cancelled) continue; if (ms != null && t.ms !== ms) continue; t.cancelled = true; try { t.fn(); } catch { /* ignore */ } } },
    localStorage: ls,
    diaryFetches,
  };
}

async function enterPost(hh) {
  await hh.click(hh.hot('door')); // room -> garden
  await hh.click(hh.hot('gate')); // garden -> post
  assert.equal(hh.stageProps().scene, 'post');
}
async function openMachine(hh) {
  await enterPost(hh);
  await hh.click(hh.hot('machine'));
  assert.equal(hh.oneAttr('data-v5-overlay', 'capsule').props['data-v5-phase'] !== undefined, true);
}

// ═════════════════════════════ 1. 源码守卫 ═════════════════════════════

test('源码守卫：新文件/挂载/无旧页签与旧面板；只走 act；无 BANNED/eta；CSS 前缀与注入', () => {
  assert.ok(SRC_89.length > 12000, '89-travel-world.js 不应为空壳');
  assert.ok(SRC_34.length > 6000, '34-travel-css.js 不应为空壳');
  const travelBranch = SRC_80.slice(0, SRC_80.indexOf("if (which === 'chat')"));
  assert.ok(travelBranch.includes('TravelWorld'), '80 travel 分支必须挂 TravelWorld');
  assert.ok(travelBranch.includes("'鲨猪的慢日子'") && travelBranch.includes('🏡'), '标题改「鲨猪的慢日子」');
  assert.ok(!travelBranch.includes('AwayPanel'), '旧 AwayPanel 不再是旅行入口');
  assert.ok(!travelBranch.includes('spg-travelpanel') && SRC_80.includes("root(["), '宽度沿用 root(...,720)');
  assert.ok(!SRC_89.includes('sl-tabs') && !SRC_89.includes('data-sl-tab'), 'V5 不出现旧页签');
  assert.ok(!SRC_89.includes('AwayPanel') && !SRC_89.includes('TgStage') && !SRC_89.includes('SlWorld'), '不复活旧面板/旧舞台');
  assert.ok(SRC_89.includes('WorldStage') && SRC_89.includes('onHotspot'), '挂 88 WorldStage 并传 onHotspot');
  assert.ok(SRC_89.includes('createPortal') && SRC_89.includes(".spg.spg-travelpanel"), '浮层 portal 到旅行面板 .spg（点击浮层不被 DSH panelOutside 当外面关掉面板）');
  assert.ok(!SRC_89.includes('portalFn(overlayNode, document.body)'), '浮层不得 portal 到 document.body（会触发 panelOutside 关闭整个旅行面板）');
  assert.ok(SRC_89.includes('portalHost') && SRC_89.includes('overlayMount = portalFn(overlayNode, portalHost)'), 'portal 目标先找 .spg，找不到回退内联');
  // V5.2：日记本在 V5 家里（床边 diary hotspot）；89a 绝不自己 portal/fetch /feed
  assert.ok(SRC_89.includes("hot === 'diary'") && SRC_89.includes("type: 'diary'") && SRC_89.includes('TwDiaryBook'), '89 接 diary hotspot → 日记本 overlay');
  assert.ok(SRC_89A.includes('function TwDiaryBook') && SRC_89A.includes('DiaryPage') && SRC_89A.includes('鲨猪的日记本'), '89a 复用 82 DiaryPage 并加 V5 纸本外壳');
  assert.ok(!SRC_89A.includes('createPortal') && !SRC_89A.includes('document.body'), '日记本/便当不 portal 到 body');
  assert.ok(!SRC_89A.includes("'/feed'") && !SRC_89A.includes('fetch('), '89a 不碰 /feed、不自己 fetch；便当只走 act(/bento)');
  assert.ok(SRC_89A.includes("actFn('/bento'") && SRC_89A.includes('data-v5-bento-open') && SRC_89A.includes('data-v5-bento-receipt'), '89a 便当只发 /bento，并提供契约锚点');
  // 80：只剩 食堂/委托 两枚页签，不再渲染 DiaryPage；委托奖励「记进日记」保留
  assert.ok(SRC_80.includes("tabBtn('scene', '食堂')") && SRC_80.includes("tabBtn('quests', '委托'"), '食堂只剩两枚页签');
  assert.ok(!SRC_80.includes("tabBtn('diary'") && !SRC_80.includes('diaryHeadNode'), '不再有日记页签/旧 head');
  assert.ok(!SRC_80.includes('DiaryPage'), '80 不再渲染 DiaryPage（日记本只在 V5 家）');
  assert.ok(SRC_80.includes('记进日记'), '委托奖励「记进日记」保留');
  assert.ok(SRC_80.includes("canteenTab === 'diary'") && SRC_80.includes('canteenTabNow'), 'canteenTab===diary 回退 scene');
  assert.ok(SRC_80.includes('CanteenBento'), 'away 便当组件接进食堂');
  assert.ok(SRC_80.includes('if (awayNow && sel)') && SRC_80.includes('disabled: awayNow || !sel'), 'away 时不能走 /feed、不能放桌上');
  assert.ok(SRC_80.includes("act('/feed'"), '在家喂食原逻辑保留');
  // V5.3：旧邮册格页彻底删除；旧城卡→旧日明信片；object/friend 旧卡→旧物/旧识（不加入册子）
  assert.ok(!SRC_89.includes('data-v5-old-album') && !SRC_89.includes('data-v5-old-card') && !SRC_89.includes('twOldAlbum'), '旧邮册格页/旧逻辑已删除');
  assert.ok(!SRC_89.includes('旧邮册'), '不再出现旧邮册旧文案');
  assert.ok(SRC_89.includes('twOldCityPostcards') && SRC_89.includes("source: 'old'") && SRC_89.includes("'old:' + c.id"), '旧城卡 → source old 的旧日明信片');
  assert.ok(SRC_89.includes('twOldObjects') && SRC_89.includes('twOldFriends') && SRC_89.includes("hot.indexOf('old-object:') === 0") && SRC_89.includes("hot.indexOf('old-friend:') === 0"), '89 派生 oldObjects/oldFriends 并接 old-object:/old-friend: 热点');
  assert.ok(SRC_89.includes('oldObjects,') && SRC_89.includes('oldFriends,') && SRC_89.includes('wallPcs = allPcs.filter'), 'oldObjects/oldFriends 传 88；墙上只钉新明信片');
  assert.ok(SRC_89.includes("pc.source !== 'old' && (pc.source === 'away'") && SRC_89.includes('!isOldPc'), 'old 明信片不显示“在路上”/不出现展开这趟小记');
  assert.ok(SRC_89.includes("data-v5-old-day") && SRC_89.includes("data-v5-return-revisit"), '旧日页/旧地重游锚点');
  assert.ok(SRC_89A.includes('function TwOldMemory') && SRC_89A.includes('data-v5-old-memory') && SRC_89A.includes('旧物 · 一直留在屋里') && SRC_89A.includes('重逢 ×'), '89a 旧物/旧识小卡');
  assert.ok(!SRC_89A.includes('data-v5-old-album') && !SRC_89A.includes('data-v5-old-card'), '89a 不复活旧邮册');
  assert.ok(SRC_89.includes('/life/capsule') && SRC_89.includes('/life/clover') && SRC_89.includes('/life/see'), '新接口走 act');
  assert.ok(SRC_89.includes('await actFn(req.path, req.body)') || SRC_89.includes("await actFn('/life/capsule'"), '所有请求经 act');
  assert.ok(!SRC_89.includes('fetch(') && !SRC_89.includes('XMLHttpRequest'), '不自己 fetch');
  assert.doesNotMatch(SRC_89, /Math\.random|crypto\.|getRandomValues/, '不本地掷骰');
  assert.ok(!SRC_89.includes('data-sl-'), '不借用旧 data-sl-* 锚点');
  assert.ok(!SRC_89.includes('TW_POSTCARD_CITIES'), '旧拼写保护常量已删（只留 24 城 TW_PC_CITIES）');
  for (const ico of ['🪙', '🎟', '🥚', '🔮', '🎰', '🧺', '□']) assert.ok(!SRC_89.includes(ico), '89 不用缺字 emoji 做按钮/图标：' + ico);
  for (const word of ['tabs', 'tablist', 'data-v5-tab']) assert.ok(!SRC_89.includes(word), '无页签：' + word);
  for (const [name, src] of [['89', SRC_89], ['34', SRC_34]]) {
    for (const w of BANNED) assert.ok(!src.includes(w), name + ' 不应出现禁用词「' + w + '」');
    assert.doesNotMatch(src, /eta/i, name + ' 不应出现 ETA/eta');
  }
  assert.ok(SRC_34.startsWith('    /*') && SRC_34.includes('PANEL_CSS += `'), '34 以 PANEL_CSS += 追加');
  assert.match(SRC_30, /^\s*let PANEL_CSS\s*=\s*`/m, '30 仍是 let PANEL_CSS');
  assert.ok(!SRC_34.includes('${'), 'CSS 模板不插值');
  const raw34 = SRC_34.slice(SRC_34.indexOf('`') + 1, SRC_34.lastIndexOf('`'));
  assert.ok(!raw34.includes('`'), 'CSS 模板无裸反引号');
  const classes = [...new Set([...raw34.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1]))];
  const bad = classes.filter((c) => !c.startsWith('tw-') && c !== 'v5w');
  assert.deepEqual(bad, [], '34 的 class 必须 tw- 前缀（仅允许 88 的 .v5w）');
  assert.ok(raw34.includes('aspect-ratio:16/10') || SRC_89.includes('tw-stage-wrap'), '舞台按 88 的 16:10 槽位');
});

// ═════════════════════════════ 2. 第一眼：世界、无页签/无清单 ═════════════════════════════

test('第一眼：room 直接挂 WorldStage；无页签/无清单/无常显文字标签；只留声音开关；不崩', () => {
  const initial = worldHome();
  const hh = makeHarness({ phase: 'idle', secondLife: initial }, null);
  hh.paint();
  assert.equal(hh.one('tw-root').props['data-v5-shell'], '1');
  assert.equal(hh.one('tw-root').props['data-v5-overlay'], undefined, '默认没有浮层');
  const stage = hh.oneAttr('data-v5-world', '1');
  assert.equal(stage.props['data-v5-scene'], 'room', '默认 scene=room');
  const p = hh.stageProps();
  assert.equal(p.scene, 'room');
  assert.equal(p.away, false);
  assert.equal(p.returning, false);
  assert.equal(p.newPostcard, false);
  assert.equal(p.paused, false);
  assert.equal(p.clovers, 3);
  assert.equal(p.postcards.length, 2, '墙上给最新两张明信片');
  assert.equal(p.postcards[0].id, 'ret-lisbon');
  assert.ok(p.postcards[0].image.includes('/life/art/postcard-lisbon.jpg'), '24 城明信片用原创插画 URL');
  assert.equal(p.charms.includes('cloud'), true, '已拥有 SSR 传给舞台');
  assert.equal(p.charms.includes('shell_radio'), true, '已拥有 SR 传给舞台');
  assert.equal(p.charms.includes('stamp'), false, 'R 不进屋（贴纸）');
  assert.equal(hh.byClass('sl-tabs').length, 0);
  assert.equal(hh.byAttr('data-sl-tab').length, 0);
  assert.equal(hh.byClass('tw-tab').length, 0);
  assert.equal(hh.byAttr('data-v5-tab').length, 0);
  assert.equal(hh.byClass('sl-hint').length, 0, '无长提示');
  const text = hh.text();
  assert.ok(!text.includes('把想让它带上的东西'), '无旧提示');
  assert.ok(!text.includes('单抽') && !text.includes('十连'), '无表格按钮');
  assert.ok(!text.includes('邮局') && !text.includes('记忆') && !text.includes('物件架'), '无旧页签文字');
  // 角落只留声音开关；邮票数只在浮层里显示
  assert.equal(hh.byAttr('data-v5-action', 'sound').length, 1);
  assert.equal(hh.byClass('tw-sound').length, 1);
  assert.equal(hh.byAttr('data-v5-action', 'sound').length === 1 && textOf(hh.byAttr('data-v5-action', 'sound')[0]).length > 0, true);
  assert.equal(hh.byClass('tw-pc').length, 0);
  assert.equal(hh.byClass('tw-gacha').length, 0);
  assertClean(hh, '第一眼 room');
});

// ═════════════════════════════ 3. 场景：门/院门/邮筒 ═════════════════════════════

test('场景切换：room door→garden；garden gate/postbox→post；post door→garden；不请求网络', async () => {
  const hh = makeHarness({ phase: 'idle', secondLife: worldHome() }, null);
  hh.paint();
  assert.equal(hh.stageProps().scene, 'room');
  await hh.click(hh.hot('door'));
  assert.equal(hh.stageProps().scene, 'garden');
  assert.equal(hh.oneAttr('data-v5-world', '1').props['data-v5-scene'], 'garden');
  assert.equal(hh.one('tw-stage-wrap').props['data-v5-stage'], 'garden', '场景槽显示当前场景');
  assertClean(hh, 'garden');
  await hh.click(hh.hot('gate'));
  assert.equal(hh.stageProps().scene, 'post');
  assert.equal(hh.oneAttr('data-v5-world', '1').props['data-v5-scene'], 'post');
  assertClean(hh, 'post');
  await hh.click(hh.hot('door'));
  assert.equal(hh.stageProps().scene, 'garden', '邮局门→小院');
  await hh.click(hh.hot('door'));
  assert.equal(hh.stageProps().scene, 'room');
  // 小院 postbox 也去邮局
  await hh.click(hh.hot('door'));
  await hh.click(hh.hot('postbox'));
  assert.equal(hh.stageProps().scene, 'post');
  assert.equal(hh.state.calls.length, 0, '走场景不请求');
  assertClean(hh, '场景走完');
});

// ═════════════════════════════ 4. 明信片正反面 ═════════════════════════════

test('明信片：墙上点开→正反面 3D flip；正面原创插画+手写城名+邮票/邮戳；背面便条/朋友/小物/手账；无重复大图页；非 24 城回退城市照', async () => {
  const initial = worldHome({ returns: [
    makeRet({ id: 'ret-tripoli', cityId: 'tripoli', cityName: '的黎波里', title: '海边的旧书店', at: T2, seen: false, note: '书店门口有只猫。' }),
    makeRet({ id: 'ret-lisbon', cityId: 'lisbon', cityName: '里斯本', seen: true }),
  ] });
  const hh = makeHarness({ phase: 'idle', secondLife: initial }, makeWorldServer(initial).fn);
  hh.paint();
  // 墙上卡是第一张（new 的新卡）
  const wall = hh.oneAttr('data-v5-wall-card', 'ret-tripoli');
  await hh.click(wall);
  const modal = hh.oneAttr('data-v5-overlay', 'postcard');
  assert.equal(modal.props['data-v5-pc-modal'], 'ret-tripoli');
  assert.equal(hh.one('tw-pc').props['data-v5-postcard'], 'ret-tripoli');
  assert.equal(hh.one('tw-pc').props['data-v5-side'], 'front');
  assert.equal(hh.one('tw-pc').props['data-v5-flipped'], '0');
  let text = hh.text();
  for (const phrase of ['的黎波里', '坡很陡，我走得很慢。']) {
    assert.ok(text.includes(phrase), '明信片正面应出现：' + phrase);
  }
  // 非 24 城：无原创插画，用城市照（排版仍是明信片）
  assert.equal(hh.one('tw-pc-art').props.src, API_BASE + '/travel/photo/tripoli.jpg');
  assert.equal(hh.byClass('tw-pc-art').length, 1, '不再有目的地大图页/第二张大图');
  // 正面短句来自 return lines[0]；背面才看到便条
  assert.ok(text.includes('坡很陡，我走得很慢。'));
  assert.ok(!text.includes('书店门口有只猫。'), '背面便条默认不提前出现');
  assertClean(hh, '明信片正面');
  // 翻到背面
  await hh.click(hh.oneAttr('data-v5-action', 'postcard-flip'));
  assert.equal(hh.one('tw-pc').props['data-v5-side'], 'back');
  assert.equal(hh.one('tw-pc').props['data-v5-flipped'], '1');
  text = hh.text();
  for (const phrase of ['书店门口有只猫。', '织毛衣的奶奶', '旧车票', '翻回正面']) {
    assert.ok(text.includes(phrase), '明信片背面应出现：' + phrase);
  }
  assertClean(hh, '明信片背面');
  // 展开这趟小记：更多短句/变化/约定（不叫「手账」，避免和明信片册两用）
  await hh.click(hh.oneAttr('data-v5-action', 'postcard-more'));
  text = hh.text();
  for (const phrase of ['海风把耳朵吹得凉凉的。', '它开始喜欢在窗边晒太阳。', '下次想去看海。', '收起小记']) {
    assert.ok(text.includes(phrase), '展开手账应出现：' + phrase);
  }
  assert.ok(!text.includes('手账'), '明信片里不再用「手账」一词（改叫小记）');
  assertClean(hh, '明信片手账');
  await hh.click(hh.oneAttr('data-v5-action', 'close'));
  assert.equal(hh.byAttr('data-v5-overlay').length, 0, '合上回场景');
  assert.equal(hh.stageProps().paused, false);

  // 24 城：原创明信片插画 URL（引擎只回传 'postcard'，所以墙卡点开的是最新一张；用默认两张 24 城验证）
  const h24 = makeHarness({ phase: 'idle', secondLife: worldHome() }, null);
  h24.paint();
  await h24.click(h24.oneAttr('data-v5-wall-card', 'ret-lisbon'));
  assert.equal(h24.one('tw-pc-art').props.src, API_BASE + '/life/art/postcard-lisbon.jpg');
  assert.ok(h24.text().includes('里斯本'));
  await h24.click(h24.oneAttr('data-v5-action', 'close'));
  // 途中明信片（away postcard）：同样正反面，不用目的地页
  const awayInit = worldAway();
  const ah = makeHarness({ phase: 'idle', secondLife: awayInit }, null);
  ah.paint();
  assert.equal(ah.stageProps().away, true);
  assert.equal(ah.stageProps().newPostcard, true);
  assert.equal(ah.stageProps().returning, false);
  assert.equal(ah.stageProps().postcards[0].image, API_BASE + '/life/art/postcard-hobart.jpg');
  await ah.click(ah.oneAttr('data-v5-wall-card', 'pc:pc-hobart'));
  assert.equal(ah.byAttr('data-v5-overlay', 'postcard').length, 1);
  assert.ok(ah.text().includes('霍巴特') && ah.text().includes('码头的早晨'), '途中明信片用 caption/text');
  assert.ok(!ah.byClass('sl-scene').length && !ah.byClass('tw-destination').length, '无目的地大图页');
  assert.ok(!ah.text().includes('倒计时') && !ah.text().includes('归期'));
  // 途中明信片背面：除了便条，还有「在路上」小标注 + 日期 + 小涂鸦（不加长文）
  await ah.click(ah.oneAttr('data-v5-action', 'postcard-flip'));
  assert.equal(ah.one('tw-pc').props['data-v5-side'], 'back');
  assert.equal(ah.byAttr('data-v5-back-away', '1').length, 1);
  assert.ok(ah.text().includes('今天海风很大，我在码头坐了很久。'), '背面是途中短信');
  assert.ok(ah.text().includes('在路上') && ah.text().includes('9月13日'), '背面有「在路上」小标注与日期');
  assertClean(ah, '途中明信片-背面');
  await ah.click(ah.oneAttr('data-v5-action', 'postcard-flip'));
  await ah.click(ah.oneAttr('data-v5-action', 'close'));
  assert.equal(ah.byAttr('data-v5-overlay').length, 0);
  assertClean(ah, '途中明信片');
});

test('明信片翻转：3D 类与 reduced-motion；非 24 城插画缺失回退链不裂图', async () => {
  const initial = worldHome({ returns: [makeRet({ id: 'ret-x', cityId: 'tripoli', cityName: '的黎波里', title: ' bookstore', note: 'x' })] });
  const hh = makeHarness({ phase: 'idle', secondLife: initial }, null);
  hh.paint();
  await hh.click(hh.oneAttr('data-v5-wall-card', 'ret-x'));
  const art = hh.one('tw-pc-art');
  assert.equal(art.props.src, API_BASE + '/travel/photo/tripoli.jpg');
  art.props.onError();
  hh.paint();
  assert.ok(hh.one('tw-pc-art-fallback'), '城市照也缺时回退纸面 ✉，不裂图');
  await hh.click(hh.oneAttr('data-v5-action', 'postcard-flip'));
  assert.ok(clsOf(hh.one('tw-pc')).includes('tw-pc-flipped'));
  assert.equal(hh.one('tw-pc').props['data-v5-side'], 'back');
  await hh.click(hh.oneAttr('data-v5-action', 'postcard-flip'));
  // 也支持点整张卡翻面
  await hh.click(hh.one('tw-pc'));
  assert.equal(hh.one('tw-pc').props['data-v5-side'], 'back');
  assert.equal(hh.one('tw-pc').props['role'], 'button', '明信片是键盘可达按钮');
  const css = vm.runInNewContext(SRC_30 + '\n' + SRC_31 + '\n' + SRC_34 + '\n;PANEL_CSS;', { console }, { filename: 'css-v5' });
  assert.ok(css.includes('.tw-pc-flipped .tw-pc-inner') && css.includes('rotateY(180deg)') && css.includes('transform-style:preserve-3d'), '3D 翻转 CSS');
  assert.ok(css.includes('prefers-reduced-motion') && css.includes('.tw-pc-inner{transition:none!important}'), 'reduced-motion 直接换面');
  assertClean(hh, '翻转回退');
});

// ═════════════════════════════ 5. 手账书 ═════════════════════════════

test('手账=明信片册：一页 4 张缩略卡（左 2 右 2，无翻面）；旧日明信片同册 4 张/页；无旧邮册格页；点旧日卡开单张回原页；键盘', async () => {
  const six = [
    makeRet({ id: 'ret-1', cityId: 'lisbon', cityName: '里斯本', title: '坡上的黄色电车', note: '书店门口有只猫。', at: T1 }),
    makeRet({ id: 'ret-2', cityId: 'capetown', cityName: '开普敦', title: '桌山的云', note: '山顶的云跑得很快。', at: T2 }),
    makeRet({ id: 'ret-3', cityId: 'porto', cityName: '波尔图', title: '海边的旧书店', note: '旧书页闻起来像下雨。', at: T2 }),
    makeRet({ id: 'ret-4', cityId: 'kyoto', cityName: '京都', title: '纸门后的风铃', note: '风铃响了一下午。', at: T2 }),
    makeRet({ id: 'ret-5', cityId: 'paris', cityName: '巴黎', title: '河边的旧书摊', note: '摊主在打瞌睡。', at: T2 }),
    makeRet({ id: 'ret-6', cityId: 'hobart', cityName: '霍巴特', title: '码头上的风', note: '海风把便条吹皱了。', at: T2 }),
  ];
  const initial = worldHome({ returns: six });
  const hh = makeHarness({ phase: 'idle', secondLife: initial }, null);
  hh.paint();
  await hh.click(hh.hot('desk'));
  let book = hh.oneAttr('data-v5-overlay', 'book');
  assert.equal(book.props['data-v5-book-page'], '0');
  assert.equal(book.props['data-v5-book-total'], '2', '6 张新明信片 + 2 张旧日明信片 = 8 张 = 2 页册页（不再有旧邮册独立页）');
  assert.equal(book.props['data-v5-book-spread'], '1');
  assert.equal(book.props['data-v5-book-kind'], 'spread');
  assert.equal(book.props['data-v5-book-side'], undefined, '册页没有书页翻面');
  assert.equal(book.props['data-v5-old-day'], undefined, '第 1 页没有旧日卡');
  assert.equal(hh.byAttr('data-v5-book-card').length, 4, '一页摊开 4 张缩略卡');
  assert.deepEqual(hh.byAttr('data-v5-book-card').map((n) => n.props['data-v5-book-card']), ['ret-1', 'ret-2', 'ret-3', 'ret-4']);
  assert.equal(hh.byAttr('data-v5-book-card').filter((n) => clsOf(n).includes('tw-bk-card')).length, 4);
  assert.equal(hh.byClass('tw-book-page-left').length, 1);
  assert.equal(hh.byClass('tw-book-page-right').length, 1);
  assert.equal(hh.byClass('tw-book-gutter').length, 1, '有中缝');
  let text = hh.text();
  for (const phrase of ['它带回来的手账', '旅行明信片册', '第 1–4 张 / 共 8 张', '1 / 2', '点一张，拿起来看', '里斯本', '开普敦', '波尔图', '京都', '9月13日', '9月12日']) assert.ok(text.includes(phrase), '册页应出现：' + phrase);
  assert.equal(hh.byClass('tw-bk-stamp').length, 4, '每张有小邮票');
  assert.equal(hh.byClass('tw-bk-tape').length, 4, '每张有小胶带');
  assert.ok(hh.byClass('tw-bk-mark').length >= 4, '朋友/小物小记号');
  assert.equal(hh.byClass('tw-pc').length, 0, '册页不是单张明信片大卡');
  assert.equal(hh.byClass('tw-pc-inner').length, 0, '册页没有 3D 翻面');
  assert.equal(hh.byAttr('data-v5-action', 'book-flip').length, 0, '册页没有翻到背面');
  assert.equal(hh.byAttr('data-v5-action', 'book-more').length, 0, '册页没有展开手账按钮');
  assert.ok(!hh.text().includes('翻到背面') && !hh.text().includes('展开手账'), '册页底部无旧按钮');
  assert.ok(!hh.text().includes('旧邮册'), '旧邮册独立页已删');
  assert.equal(hh.byAttr('data-v5-old-album').length, 0, '不再有 data-v5-old-album 旧格子页');
  assert.equal(hh.byAttr('data-v5-old-card').length, 0, '不再有 data-v5-old-card 旧格');
  assert.equal(hh.byClass('tw-old-card').length, 0, '不再渲染旧邮册格子');
  assertClean(hh, '手账册页第 1 页');

  // 点任意一张缩略卡 → 同一套单张明信片详情；不是循环替换书
  await hh.click(hh.oneAttr('data-v5-book-card', 'ret-2'));
  assert.equal(hh.byAttr('data-v5-overlay', 'book').length, 0);
  let modal = hh.oneAttr('data-v5-overlay', 'postcard');
  assert.equal(modal.props['data-v5-pc-modal'], 'ret-2');
  assert.equal(modal.props['data-v5-pc-from-book'], '1', '从册页拿起来看的');
  assert.equal(hh.byAttr('data-v5-postcard', 'ret-2').length, 1, '同一套 data-v5-postcard 锚点');
  assert.equal(hh.one('tw-pc').props['data-v5-side'], 'front');
  await hh.click(hh.oneAttr('data-v5-action', 'postcard-flip'));
  assert.equal(hh.one('tw-pc').props['data-v5-side'], 'back');
  assert.ok(hh.text().includes('展开这趟小记'), '新明信片背面仍叫小记');
  assert.ok(hh.text().includes('山顶的云跑得很快。'));
  await hh.click(hh.oneAttr('data-v5-action', 'postcard-more'));
  assert.ok(hh.text().includes('收起小记') && !hh.text().includes('手账'), '明信片小记不叫手账');
  assertClean(hh, '从册页打开的单张');
  // 合上单张 → 回到原册页（不是场景、不是重置到第一页）
  await hh.click(hh.oneAttr('data-v5-action', 'close'));
  book = hh.oneAttr('data-v5-overlay', 'book');
  assert.ok(book, '合上明信片回原册页');
  assert.equal(book.props['data-v5-book-page'], '0');
  assert.equal(hh.byAttr('data-v5-book-card').length, 4);

  // 下一页：第 5–8 张（2 张新 + 2 张旧日明信片）；旧日卡有「旧日」标与「重游 ×N」
  await hh.click(hh.oneAttr('data-v5-action', 'book-next'));
  book = hh.oneAttr('data-v5-overlay', 'book');
  assert.equal(book.props['data-v5-book-page'], '1');
  assert.equal(book.props['data-v5-book-spread'], '2');
  assert.equal(book.props['data-v5-old-day'], '1', '本页有旧日明信片');
  assert.deepEqual(hh.byAttr('data-v5-book-card').map((n) => n.props['data-v5-book-card']), ['ret-5', 'ret-6', 'old:city:lisbon', 'old:city:newyork']);
  text = hh.text();
  for (const phrase of ['第 5–8 张 / 共 8 张', '2 / 2', '巴黎', '霍巴特', '里斯本', '纽约', '旧日', '重游 ×1', '旧日 · 它以前去过的地方，重游会盖新戳']) assert.ok(text.includes(phrase), '第 2 页应出现：' + phrase);
  const oldLisbonCard = hh.oneAttr('data-v5-book-card', 'old:city:lisbon');
  assert.equal(oldLisbonCard.props['data-v5-old-postcard'], 'city:lisbon', '旧日卡带旧卡 id');
  assert.equal(oldLisbonCard.props['data-v5-revisit'], '1', '里斯本 returns 同城 1 条 → 重游 ×1');
  assert.ok(clsOf(oldLisbonCard).includes('tw-bk-old'));
  assert.ok(!clsOf(oldLisbonCard).includes('tw-bk-away'), '旧日卡不是在途卡');
  assert.ok(text.includes('重游 ×1'));
  const oldNyCard = hh.oneAttr('data-v5-book-card', 'old:city:newyork');
  assert.equal(oldNyCard.props['data-v5-revisit'], undefined, '纽约没有新 return → 不显示重游次数');
  assert.equal(hh.byAttr('data-v5-old-mark', '1').length, 2, '两张旧日卡都有旧日标');
  assert.equal(hh.byAttr('data-v5-old-album').length, 0);
  assert.equal(hh.byAttr('data-v5-old-card').length, 0);
  assertClean(hh, '手账册页第 2 页（含旧日）');

  // 点旧日明信片 → 同一套单张明信片 overlay（source old）；关闭回原册页
  await hh.click(oldLisbonCard);
  modal = hh.oneAttr('data-v5-overlay', 'postcard');
  assert.equal(modal.props['data-v5-pc-modal'], 'old:city:lisbon');
  assert.equal(modal.props['data-v5-pc-from-book'], '1');
  let pc = hh.one('tw-pc');
  assert.equal(pc.props['data-v5-postcard'], 'old:city:lisbon');
  assert.equal(pc.props['data-v5-old-postcard'], 'city:lisbon');
  assert.equal(pc.props['data-v5-pc-source'], 'old');
  assert.equal(pc.props['data-v5-side'], 'front');
  text = hh.text();
  for (const phrase of ['里斯本', '旧日的里斯本，电车比现在慢。', '旧日', '重游 ×1']) assert.ok(text.includes(phrase), '旧日明信片正面：' + phrase);
  assert.ok(!text.includes('在路上'), '旧日明信片不显示「在路上」');
  assert.ok(!text.includes('收起小记') && !text.includes('展开这趟小记'), '旧日明信片没有新小记按钮');
  // 翻面：背面日期「旧日」，仍不出“在路上”，也没有展开小记
  await hh.click(hh.oneAttr('data-v5-action', 'postcard-flip'));
  assert.equal(hh.one('tw-pc').props['data-v5-side'], 'back');
  text = hh.text();
  for (const phrase of ['旧日 · 里斯本', '旧日的里斯本，电车比现在慢。', '旧日']) assert.ok(text.includes(phrase), '旧日明信片背面：' + phrase);
  assert.ok(!text.includes('在路上') && !text.includes('寄自远方'), 'old 不显示在路上/寄自远方小条');
  assert.equal(hh.byAttr('data-v5-back-away').length, 0, '旧日背面没有 away 小条');
  assert.equal(hh.byAttr('data-v5-action', 'postcard-more').length, 0, 'old 不出现展开这趟小记');
  assert.ok(!hh.text().includes('收起小记') && !hh.text().includes('展开这趟小记'));
  assertClean(hh, '旧日明信片背面');
  // 合上 → 回第 2 页（原册页）
  await hh.click(hh.oneAttr('data-v5-action', 'close'));
  assert.equal(hh.byAttr('data-v5-overlay', 'book').length, 1);
  assert.equal(hh.oneAttr('data-v5-overlay', 'book').props['data-v5-book-page'], '1', '合上旧日明信片回原第 2 页');
  assert.equal(hh.byAttr('data-v5-book-card', 'old:city:lisbon').length, 1);
  // 键盘翻页 + 关书
  book = hh.oneAttr('data-v5-overlay', 'book');
  book.props.onKeyDown({ key: 'ArrowLeft', preventDefault() {} });
  hh.paint();
  assert.equal(hh.oneAttr('data-v5-overlay', 'book').props['data-v5-book-page'], '0');
  assert.equal(hh.oneAttr('data-v5-action', 'book-prev').props.disabled, true, '首页上一页禁用');
  hh.oneAttr('data-v5-overlay', 'book').props.onKeyDown({ key: 'ArrowRight', preventDefault() {} });
  hh.paint();
  assert.equal(hh.oneAttr('data-v5-overlay', 'book').props['data-v5-book-page'], '1');
  assert.equal(hh.oneAttr('data-v5-action', 'book-next').props.disabled, true, '8 张 = 2 页；末页下一页禁用');
  await hh.click(hh.oneAttr('data-v5-action', 'book-prev'));
  assert.equal(hh.oneAttr('data-v5-overlay', 'book').props['data-v5-book-page'], '0');
  hh.oneAttr('data-v5-overlay', 'book').props.onKeyDown({ key: 'Escape', preventDefault() {} });
  hh.paint();
  assert.equal(hh.byAttr('data-v5-overlay').length, 0, 'Esc 合上手账回场景');
  assert.equal(hh.stageProps().scene, 'room');
  assert.equal(hh.state.calls.length, 0, '翻书/看旧日明信片不发请求');
});

test('手账册页边界：N=0 空页（无旧邮册页）；N=1 单卡；N=4 单页；N=5 两页；都没有翻面', async () => {
  // 无新明信片、无旧城卡：只有一页空态（旧邮册独立页已删）
  const s0 = worldHome({ returns: [], unseenReturns: 0 });
  s0.gacha = Object.assign({}, s0.gacha, { owned: {}, ownedCount: 0, catalog: [] });
  const h0 = makeHarness({ phase: 'idle', secondLife: s0 }, null);
  h0.paint();
  await h0.click(h0.hot('desk'));
  let b = h0.oneAttr('data-v5-overlay', 'book');
  assert.equal(b.props['data-v5-book-total'], '1', 'N=0 只有 1 页空册页，不再有旧邮册页');
  assert.equal(h0.byAttr('data-v5-book-card').length, 0);
  assert.equal(h0.byClass('tw-book-empty-page').length, 1);
  assert.ok(h0.text().includes('这本明信片册还空着') && h0.text().includes('还没有明信片'));
  assert.equal(h0.byAttr('data-v5-old-day').length, 0);
  assert.equal(h0.byAttr('data-v5-old-album').length, 0);
  assert.equal(h0.oneAttr('data-v5-action', 'book-next').props.disabled, true);
  assertClean(h0, '手账 N=0');

  // N=1：单卡单页；左页 1 张、右页空位提示
  const s1 = worldHome({ returns: [makeRet({ id: 'ret-one', cityName: '里斯本' })] });
  s1.gacha = Object.assign({}, s1.gacha, { owned: {}, ownedCount: 0, catalog: [] });
  const h1 = makeHarness({ phase: 'idle', secondLife: s1 }, null);
  h1.paint();
  await h1.click(h1.hot('desk'));
  b = h1.oneAttr('data-v5-overlay', 'book');
  assert.equal(b.props['data-v5-book-total'], '1');
  assert.equal(h1.byAttr('data-v5-book-card').length, 1);
  assert.ok(h1.byClass('tw-book-blank').length >= 1, '单卡时其余位置留白');
  assert.ok(h1.text().includes('第 1–1 张 / 共 1 张 · 1 / 1'));
  assert.equal(h1.oneAttr('data-v5-action', 'book-next').props.disabled, true);
  assertClean(h1, '手账 N=1');

  // N=4：正好一页 4 张，不再多一页
  const four = [1, 2, 3, 4].map((n) => makeRet({ id: 'ret-' + n, cityId: ['lisbon', 'capetown', 'porto', 'kyoto'][n - 1], cityName: ['里斯本', '开普敦', '波尔图', '京都'][n - 1] }));
  const s4 = worldHome({ returns: four });
  s4.gacha = Object.assign({}, s4.gacha, { owned: {}, ownedCount: 0, catalog: [] });
  const h4 = makeHarness({ phase: 'idle', secondLife: s4 }, null);
  h4.paint();
  await h4.click(h4.hot('desk'));
  b = h4.oneAttr('data-v5-overlay', 'book');
  assert.equal(b.props['data-v5-book-total'], '1');
  assert.equal(h4.byAttr('data-v5-book-card').length, 4);
  assert.equal(h4.byClass('tw-book-gutter').length, 1);
  assert.equal(h4.byClass('tw-pc').length, 0);
  assertClean(h4, '手账 N=4');

  // N=5：两页（4 + 1）
  const five = [1, 2, 3, 4, 5].map((n) => makeRet({ id: 'ret-' + n, cityId: ['lisbon', 'capetown', 'porto', 'kyoto', 'paris'][n - 1], cityName: ['里斯本', '开普敦', '波尔图', '京都', '巴黎'][n - 1] }));
  const s5 = worldHome({ returns: five });
  s5.gacha = Object.assign({}, s5.gacha, { owned: {}, ownedCount: 0, catalog: [] });
  const h5 = makeHarness({ phase: 'idle', secondLife: s5 }, null);
  h5.paint();
  await h5.click(h5.hot('desk'));
  b = h5.oneAttr('data-v5-overlay', 'book');
  assert.equal(b.props['data-v5-book-total'], '2');
  assert.equal(h5.byAttr('data-v5-book-card').length, 4);
  await h5.click(h5.oneAttr('data-v5-action', 'book-next'));
  b = h5.oneAttr('data-v5-overlay', 'book');
  assert.equal(b.props['data-v5-book-page'], '1');
  assert.equal(h5.byAttr('data-v5-book-card').length, 1);
  assert.equal(h5.oneAttr('data-v5-action', 'book-next').props.disabled, true);
  assert.ok(h5.text().includes('第 5–5 张 / 共 5 张 · 2 / 2'));
  assert.equal(h5.byAttr('data-v5-action', 'book-flip').length, 0);
  assert.equal(h5.byAttr('data-v5-action', 'book-more').length, 0);
  assertClean(h5, '手账 N=5');
});

test('旧日明信片：无新明信片时只有旧城卡也成册；7 城 + 2 旧物（用户形状）→ 3 页、旧城卡在末页、旧物不入册；重游 ×N 来自 returns', async () => {
  const cityRows = [['lisbon', '里斯本'], ['newyork', '纽约'], ['paris', '巴黎'], ['kyoto', '京都'], ['hobart', '霍巴特'], ['capetown', '开普敦'], ['porto', '波尔图']];
  const objRows = [['key', '旧钥匙'], ['postcard', '旧明信片']];
  const catalog = cityRows.map(([id, name], i) => ({ id: 'city:' + id, name, rarity: i < 6 ? 'SSR' : 'SR', kind: 'city', line: '旧日的' + name + '，慢慢走。', sub: '', image: API_BASE + '/travel/photo/' + id + '.jpg' }))
    .concat(objRows.map(([id, name]) => ({ id: 'object:' + id, name, rarity: 'R', kind: 'object', line: name + '的一点旧话。', sub: '', image: API_BASE + '/travel/art/object-' + id + '.jpg' })));
  const owned = {};
  cityRows.forEach(([id], i) => { owned['city:' + id] = i < 6 ? 1 : 2; });
  objRows.forEach(([id]) => { owned['object:' + id] = 1; });
  const g = Object.assign({}, makeOldGacha(), { owned, ownedCount: Object.keys(owned).length, catalog });
  const returns = [
    makeRet({ id: 'ret-a', cityId: 'lisbon', cityName: '里斯本' }),
    makeRet({ id: 'ret-b', cityId: 'capetown', cityName: '开普敦' }),
    makeRet({ id: 'ret-c', cityId: 'lisbon', cityName: '里斯本' }),
  ];
  const initial = worldHome({ returns, gacha: g });
  const hh = makeHarness({ phase: 'idle', secondLife: initial }, null);
  hh.paint();
  // 旧物传 88；旧城卡不进旧物；用户形状无旧友
  assert.deepEqual(Array.from(hh.stageProps().oldObjects, (o) => o.id), ['object:key', 'object:postcard'], '7 城 + 2 旧物：oldObjects 只含 object: 旧卡');
  assert.equal(hh.stageProps().oldFriends.length, 0, '没有 friend: 旧卡 → oldFriends 为空');
  assert.ok(hh.stageProps().oldObjects.every((o) => o.name && o.line && o.image != null));
  await hh.click(hh.hot('desk'));
  let b = hh.oneAttr('data-v5-overlay', 'book');
  assert.equal(b.props['data-v5-book-total'], '3', '3 张新 + 7 城旧日 = 10 张 → 3 页；旧物不占册页');
  assert.deepEqual(hh.byAttr('data-v5-book-card').map((n) => n.props['data-v5-book-card']), ['ret-a', 'ret-b', 'ret-c', 'old:city:lisbon']);
  assert.equal(hh.oneAttr('data-v5-book-card', 'old:city:lisbon').props['data-v5-revisit'], '2', '里斯本同城 return 2 条 → 重游 ×2');
  assert.ok(hh.text().includes('重游 ×2'));
  assert.ok(!hh.byAttr('data-v5-book-card').some((n) => /object:/.test(String(n.props['data-v5-book-card']))), '旧物不进明信片册');
  // 第 2 页：纽约/巴黎/京都/霍巴特（都无 return → 无重游标）
  await hh.click(hh.oneAttr('data-v5-action', 'book-next'));
  assert.equal(hh.oneAttr('data-v5-overlay', 'book').props['data-v5-book-page'], '1');
  assert.deepEqual(hh.byAttr('data-v5-book-card').map((n) => n.props['data-v5-book-card']), ['old:city:newyork', 'old:city:paris', 'old:city:kyoto', 'old:city:hobart']);
  assert.equal(hh.byAttr('data-v5-revisit').length, 0, '这四城没有 return → 不显示重游');
  assert.ok(!hh.text().includes('重游 ×'));
  // 第 3 页：开普敦（×1）/波尔图（0）
  await hh.click(hh.oneAttr('data-v5-action', 'book-next'));
  b = hh.oneAttr('data-v5-overlay', 'book');
  assert.equal(b.props['data-v5-book-page'], '2');
  assert.equal(hh.oneAttr('data-v5-action', 'book-next').props.disabled, true, '10 张 = 3 页');
  assert.deepEqual(hh.byAttr('data-v5-book-card').map((n) => n.props['data-v5-book-card']), ['old:city:capetown', 'old:city:porto']);
  assert.equal(hh.oneAttr('data-v5-book-card', 'old:city:capetown').props['data-v5-revisit'], '1', '开普敦 return 1 条 → 重游 ×1');
  assert.equal(hh.oneAttr('data-v5-book-card', 'old:city:porto').props['data-v5-revisit'], undefined);
  assert.ok(hh.text().includes('重游 ×1'));
  let bookText = textOf(hh.oneAttr('data-v5-overlay', 'book'));
  assert.ok(!bookText.includes('旧钥匙') && !bookText.includes('旧明信片'), '旧物名字不进册页');
  assert.equal(hh.byAttr('data-v5-old-album').length, 0);
  assert.equal(hh.byAttr('data-v5-old-card').length, 0);
  assertClean(hh, '用户形状旧日册页');
  await hh.click(hh.oneAttr('data-v5-action', 'close'));

  // 只有旧城卡、没有新明信片：册子正常显示旧日页（不空）
  const only = worldHome({ returns: [], unseenReturns: 0 });
  const ho = makeHarness({ phase: 'idle', secondLife: only }, null);
  ho.paint();
  await ho.click(ho.hot('desk'));
  b = ho.oneAttr('data-v5-overlay', 'book');
  assert.equal(b.props['data-v5-book-total'], '1');
  assert.equal(b.props['data-v5-old-day'], '1');
  assert.deepEqual(ho.byAttr('data-v5-book-card').map((n) => n.props['data-v5-book-card']), ['old:city:lisbon', 'old:city:newyork']);
  assert.ok(ho.text().includes('第 1–2 张 / 共 2 张 · 1 / 1'));
  assert.ok(ho.text().includes('里斯本') && ho.text().includes('纽约') && ho.text().includes('旧日'));
  assert.equal(ho.byClass('tw-book-empty-page').length, 0, '有旧日卡就不是空册');
  assert.equal(ho.byAttr('data-v5-revisit').length, 0, '没有 return → 无重游标');
  assertClean(ho, '只有旧日卡');
});

test('旧地重游：新 return 到旧城卡城市 → 册页/单张「旧地重游」标；旧日卡仍只显示「旧日」与重游次数', async () => {
  const initial = worldHome(); // 默认 returns：里斯本（旧城卡城市）+ 开普敦
  const hh = makeHarness({ phase: 'idle', secondLife: initial }, null);
  hh.paint();
  await hh.click(hh.hot('desk'));
  assert.equal(hh.oneAttr('data-v5-overlay', 'book').props['data-v5-book-total'], '1', '2 新 + 2 旧城 = 4 张 / 1 页');
  const newCard = hh.oneAttr('data-v5-book-card', 'ret-lisbon');
  assert.equal(newCard.props['data-v5-revisit'], 'new', '新 return 到旧城 → 旧地重游');
  assert.ok(clsOf(newCard).includes('tw-bk-revisit-new'));
  assert.ok(hh.text().includes('旧地重游'));
  const oldCard = hh.oneAttr('data-v5-book-card', 'old:city:lisbon');
  assert.equal(oldCard.props['data-v5-revisit'], '1');
  assert.ok(hh.text().includes('重游 ×1'));
  // 打开新明信片：正面旧地重游标；不是 old；没有「在路上」
  await hh.click(newCard);
  let pc = hh.one('tw-pc');
  assert.equal(pc.props['data-v5-pc-source'], 'return');
  assert.equal(pc.props['data-v5-return-revisit'], '1');
  assert.ok(hh.text().includes('旧地重游'));
  assert.ok(!hh.text().includes('重游 ×'));
  assert.ok(!hh.text().includes('在路上'));
  await hh.click(hh.oneAttr('data-v5-action', 'close'));
  // 打开旧日里斯本：只有旧日同城重游次数，不显示「旧地重游」
  await hh.click(hh.oneAttr('data-v5-book-card', 'old:city:lisbon'));
  pc = hh.one('tw-pc');
  assert.equal(pc.props['data-v5-pc-source'], 'old');
  assert.equal(pc.props['data-v5-return-revisit'], undefined);
  assert.equal(hh.byAttr('data-v5-revisit-mark', '1').length, 1, '旧日卡重游 ×1 标');
  assert.ok(hh.text().includes('重游 ×1'));
  assert.ok(!hh.text().includes('旧地重游'), '旧日卡不冒充新 return');
  assertClean(hh, '旧地重游单张');
});

test('旧物/旧识：oldObjects/oldFriends 传 88；old-object/old-friend → 小卡 overlay；ESC/遮罩/× 可关；不进册子；旧友 fixture 重逢次数', async () => {
  const initial = worldHome({ friends: [{ id: 'grandma', name: '织毛衣的奶奶', role: '邻居', image: '', metAt: T1, times: 3 }] });
  const hh = makeHarness({ phase: 'idle', secondLife: initial }, null);
  hh.paint();
  // 旧物传 88：object: 旧卡；旧友传 88：friend: 旧卡 + friends.times
  const objs = hh.stageProps().oldObjects;
  assert.deepEqual(Array.from(objs, (o) => o.id), ['object:ticket', 'object:coin', 'object:shell', 'object:key', 'object:ribbon']);
  for (const o of objs) for (const k of ['id', 'name', 'image', 'line']) assert.ok(o[k] != null, 'oldObject 字段 ' + k);
  const frs = hh.stageProps().oldFriends;
  assert.deepEqual(Array.from(frs, (o) => o.id), ['friend:grandma', 'friend:tea_owner']);
  let grandma = frs.find((o) => o.id === 'friend:grandma');
  assert.equal(grandma.name, '织毛衣的奶奶');
  assert.equal(grandma.role, '邻居');
  assert.equal(grandma.line, '她总在窗边织毛衣。');
  assert.equal(grandma.times, 3, '重逢次数来自 secondLife.friends.times');
  assert.equal(frs.find((o) => o.id === 'friend:tea_owner').times, 1, '没有 friends 记录的旧识至少 1 次');

  // 旧物小卡（room）
  const keyBtn = hh.oneAttr('data-v5-old-object', 'object:key');
  assert.equal(keyBtn.props['data-v5-hot'], 'old-object:object:key', '旧物热点 id');
  await hh.click(keyBtn);
  let ov = hh.oneAttr('data-v5-overlay', 'old-object');
  assert.equal(ov.props['data-v5-old-memory'], 'object');
  assert.equal(ov.props['data-v5-old-object'], 'object:key');
  let text = hh.text();
  for (const phrase of ['旧钥匙', '不知道开哪一扇门。', '旧日', '旧物 · 一直留在屋里', '旧日的小东西 · 合上回小屋']) assert.ok(text.includes(phrase), '旧物小卡应出现：' + phrase);
  assert.equal(hh.byClass('tw-oldmem-img').length, 1, '旧物图');
  assert.equal(hh.stageProps().paused, true);
  assert.equal(hh.byAttr('data-v5-old-card').length, 0);
  assert.equal(hh.byAttr('data-v5-old-album').length, 0);
  assertClean(hh, '旧物小卡');
  // × 关闭
  await hh.click(hh.oneAttr('data-v5-action', 'close'));
  assert.equal(hh.byAttr('data-v5-overlay').length, 0, '× 合上旧物');
  assert.equal(hh.stageProps().paused, false);
  assert.equal(hh.stageProps().scene, 'room');
  // 遮罩关闭
  await hh.click(hh.oneAttr('data-v5-old-object', 'object:key'));
  ov = hh.oneAttr('data-v5-overlay', 'old-object');
  ov.props.onClick({ target: ov, currentTarget: ov });
  hh.paint();
  assert.equal(hh.byAttr('data-v5-overlay').length, 0, '遮罩合上旧物');
  // ESC 关闭
  await hh.click(hh.oneAttr('data-v5-old-object', 'object:key'));
  hh.oneAttr('data-v5-overlay', 'old-object').props.onKeyDown({ key: 'Escape', preventDefault() {} });
  hh.paint();
  assert.equal(hh.byAttr('data-v5-overlay').length, 0, 'ESC 合上旧物');

  // 旧友小卡（post 邮局）
  await hh.click(hh.hot('door'));
  await hh.click(hh.hot('gate'));
  assert.equal(hh.stageProps().scene, 'post');
  const frBtn = hh.oneAttr('data-v5-old-friend', 'friend:grandma');
  assert.equal(frBtn.props['data-v5-hot'], 'old-friend:friend:grandma', '旧友热点 id');
  await hh.click(frBtn);
  ov = hh.oneAttr('data-v5-overlay', 'old-friend');
  assert.equal(ov.props['data-v5-old-memory'], 'friend');
  assert.equal(ov.props['data-v5-old-friend'], 'friend:grandma');
  text = hh.text();
  for (const phrase of ['织毛衣的奶奶', '邻居', '她总在窗边织毛衣。', '重逢 ×3', '旧日', '旧识 · 以前在路上认识的朋友', '旧日认识的人 · 合上回邮局']) assert.ok(text.includes(phrase), '旧识小卡应出现：' + phrase);
  assert.equal(hh.byAttr('data-v5-oldmem-times', '3').length, 1, '重逢次数锚点');
  assert.equal(hh.stageProps().paused, true);
  assertClean(hh, '旧识小卡');
  // 遮罩关闭
  ov.props.onClick({ target: ov, currentTarget: ov });
  hh.paint();
  assert.equal(hh.byAttr('data-v5-overlay').length, 0, '遮罩合上旧识');
  // 再开：ESC
  await hh.click(hh.oneAttr('data-v5-old-friend', 'friend:grandma'));
  hh.oneAttr('data-v5-overlay', 'old-friend').props.onKeyDown({ key: 'Escape', preventDefault() {} });
  hh.paint();
  assert.equal(hh.byAttr('data-v5-overlay').length, 0, 'ESC 合上旧识');
  // 再开：×
  await hh.click(hh.oneAttr('data-v5-old-friend', 'friend:tea_owner'));
  text = hh.text();
  assert.ok(text.includes('茶馆老板') && text.includes('旧识') && text.includes('茶馆的灯亮到很晚。') && text.includes('重逢 ×1'));
  await hh.click(hh.oneAttr('data-v5-action', 'close'));
  assert.equal(hh.byAttr('data-v5-overlay').length, 0);
  assert.equal(hh.stageProps().scene, 'post');

  // 旧物/旧友不进明信片册（回屋打开书：2 新 + 2 旧城 = 4 张，1 页）
  await hh.click(hh.hot('door')); // post -> garden
  await hh.click(hh.hot('door')); // garden -> room
  await hh.click(hh.hot('desk'));
  assert.equal(hh.oneAttr('data-v5-overlay', 'book').props['data-v5-book-total'], '1');
  const ids = hh.byAttr('data-v5-book-card').map((n) => n.props['data-v5-book-card']);
  assert.deepEqual(ids, ['ret-lisbon', 'ret-capetown', 'old:city:lisbon', 'old:city:newyork']);
  assert.ok(!ids.some((x) => x.startsWith('object:') || x.startsWith('friend:')), '旧物/旧友不加入册子');
  const bookText = textOf(hh.oneAttr('data-v5-overlay', 'book'));
  assert.ok(!bookText.includes('旧钥匙') && !bookText.includes('织毛衣的奶奶'));
  await hh.click(hh.oneAttr('data-v5-action', 'close'));
  assert.equal(hh.state.calls.length, 0, '旧物/旧友/册页全程不发 act');
  assert.equal(hh.byAttr('data-v5-old-album').length, 0);

  // 无旧卡：oldObjects/oldFriends 为空；无旧物热点；册子无旧日页
  const plain = worldHome();
  plain.gacha = Object.assign({}, plain.gacha, { owned: {}, ownedCount: 0, catalog: [] });
  plain.friends = [];
  const hp = makeHarness({ phase: 'idle', secondLife: plain }, null);
  hp.paint();
  assert.equal(hp.stageProps().oldObjects.length, 0);
  assert.equal(hp.stageProps().oldFriends.length, 0);
  assert.equal(hp.byAttr('data-v5-old-object').length, 0);
  assert.equal(hp.byAttr('data-v5-old-friend').length, 0);
  await hp.click(hp.hot('desk'));
  assert.equal(hp.oneAttr('data-v5-overlay', 'book').props['data-v5-book-total'], '1');
  assert.equal(hp.oneAttr('data-v5-overlay', 'book').props['data-v5-old-day'], undefined);
  assert.deepEqual(hp.byAttr('data-v5-book-card').map((n) => n.props['data-v5-book-card']), ['ret-lisbon', 'ret-capetown']);
  assert.equal(hp.byClass('tw-bk-old').length, 0);
  assertClean(hp, '无旧卡');

  // 只有旧物/旧友、没有旧城卡：旧物/旧友仍传给 88，但册子没有旧日页
  const oc = makeOldGacha();
  oc.owned = { 'object:key': 1, 'friend:grandma': 1 };
  oc.ownedCount = 2;
  const onlyOf = worldHome({ gacha: oc });
  const hof = makeHarness({ phase: 'idle', secondLife: onlyOf }, null);
  hof.paint();
  assert.equal(hof.stageProps().oldObjects.length, 1);
  assert.equal(hof.stageProps().oldFriends.length, 1);
  await hof.click(hof.hot('desk'));
  assert.equal(hof.oneAttr('data-v5-overlay', 'book').props['data-v5-old-day'], undefined, '无旧城卡 → 无旧日页');
  assert.deepEqual(hof.byAttr('data-v5-book-card').map((n) => n.props['data-v5-book-card']), ['ret-lisbon', 'ret-capetown']);
  assert.equal(hof.byClass('tw-bk-old').length, 0);
  assertClean(hof, '只有旧物旧友');
});
// ═════════════════════════════ 6. 小生灵柜 ═════════════════════════════

test('小生灵柜：40 项三层木柜；已拥有彩色/未拥有剪影；点看大图/名字/怪癖/稀有度/×N；UP；无筛选/无进度条', async () => {
  const initial = worldHome();
  const hh = makeHarness({ phase: 'idle', secondLife: initial }, null);
  hh.paint();
  await hh.click(hh.hot('shelf'));
  const cab = hh.oneAttr('data-v5-overlay', 'cabinet');
  assert.ok(cab);
  assert.equal(hh.byAttr('data-v5-charm').length, 40, '柜子 40 项');
  assert.equal(hh.byAttr('data-v5-shelf', 'SSR').length, 1);
  assert.equal(hh.byAttr('data-v5-shelf', 'SR').length, 1);
  assert.equal(hh.byAttr('data-v5-shelf', 'R').length, 1);
  assert.equal(hh.byAttr('data-v5-charm').filter((n) => n.props['data-v5-owned'] === '1').length, 4, '已拥有 4 只');
  assert.equal(hh.byAttr('data-v5-charm').filter((n) => n.props['data-v5-owned'] === '0').length, 36);
  assert.equal(hh.byAttr('data-v5-up', 'cloud').length, 1, '本期 UP 展示');
  assert.equal(hh.byClass('tw-cab-up').length, 1);
  // 点已拥有的 SSR：大图/名字/怪癖/稀有度/×1
  await hh.click(hh.oneAttr('data-v5-charm', 'cloud'));
  let detail = hh.oneAttr('data-v5-charm-view', 'cloud');
  assert.equal(detail.props['data-v5-rarity'], 'SSR');
  let text = hh.text();
  for (const phrase of ['糖霜云', '在窗边下一场很小的雨', 'SSR', '已拥有 ×1']) assert.ok(text.includes(phrase), '已拥有详情：' + phrase);
  assert.ok(hh.byAttr('data-v5-charm-owned', '1').length === 1);
  // 点已拥有的 SR，×2 的 R
  await hh.click(hh.oneAttr('data-v5-charm', 'shell_radio'));
  assert.ok(hh.text().includes('贝壳收音机') && hh.text().includes('贴着耳朵能听见海'));
  await hh.click(hh.oneAttr('data-v5-charm', 'stamp'));
  assert.ok(hh.text().includes('小邮票') && hh.text().includes('已拥有 ×2'));
  // 未拥有：剪影 + 还没遇见；不剧透怪癖
  const locked = hh.oneAttr('data-v5-charm', 'moon_cat');
  assert.ok(clsOf(locked).includes('tw-locked'));
  await hh.click(locked);
  detail = hh.oneAttr('data-v5-charm-view', 'moon_cat');
  assert.equal(detail.props['data-v5-rarity'], 'SSR');
  text = hh.text();
  assert.ok(text.includes('月光猫') && text.includes('还没遇见') && text.includes('未拥有'));
  assert.ok(!text.includes('趴在窗台打盹'), '未拥有不显示怪癖');
  assert.ok(!hh.text().includes('筛选') && !hh.text().includes('图鉴'), '无筛选表/图鉴表');
  assert.equal(hh.byAttr('data-v5-action', 'filter').length, 0);
  assert.equal(hh.byClass('tw-cab-shelf').length, 3, '三层木柜');
  await hh.click(hh.oneAttr('data-v5-action', 'close'));
  assert.equal(hh.byAttr('data-v5-overlay').length, 0);
  assert.equal(hh.stageProps().paused, false);
  assert.equal(hh.state.calls.length, 0, '看柜子不发请求');
  assertClean(hh, '小生灵柜');
});

// ═════════════════════════════ 7. 扭蛋机 ═════════════════════════════

test('扭蛋机·一枚：真机器/真票币（点币→投币口亮→摇柄可摇）→拖/点摇柄→胶囊滚到木托盘→点开揭示；再摇重新请求；小票纸签', async () => {
  const initial = worldHome({ stamps: 11 });
  const results = [{ charmId: 'moon_cat', rarity: 'SSR', isNew: true, dupStamps: 0, featured: false }];
  const server = makeWorldServer(initial, { results });
  const hh = makeHarness({ phase: 'idle', secondLife: initial }, server.fn);
  hh.paint();
  await openMachine(hh);
  let g = hh.oneAttr('data-v5-overlay', 'capsule');
  assert.equal(g.props['data-v5-phase'], 'idle');
  assert.equal(g.props['data-v5-stamps'], '11');
  assert.equal(g.props['data-v5-inserted'], '0');
  // 初始就是一台机器：没有右栏大空栏/旧药丸/缺字 emoji；机器与票币是主体
  assert.equal(hh.byClass('tw-machine').length, 1);
  assert.equal(hh.byClass('tw-gacha-world').length, 1);
  assert.equal(hh.byClass('tw-gacha-right').length, 0, '无右侧大空栏');
  assert.equal(hh.byClass('tw-gacha-empty').length, 0, '无空态大段占位');
  assert.equal(hh.byClass('tw-coin').length, 0, '旧药丸币按钮已删');
  assert.equal(hh.byAttr('data-v5-tender').length, 2, '两枚真票币：一枚 / 一小卷');
  assert.equal(hh.byAttr('data-v5-action', 'coin-1').length, 1);
  assert.equal(hh.byAttr('data-v5-action', 'coin-10').length, 1);
  assert.equal(hh.byAttr('data-v5-tender', '1')[0] ? true : false, true);
  assert.equal(hh.byAttr('data-v5-tender', '10').length, 1);
  assert.equal(hh.byAttr('data-v5-coin-tray').length, 1);
  assert.equal(hh.byAttr('data-v5-slot', '1').length, 1, '投币口');
  assert.ok(hh.one('tw-machine-slot'), '投币口是真的落点');
  // 没有按钮感的本期 UP / 看看小票；UP 是挂机海报，规则是小纸签
  assert.equal(hh.byAttr('data-v5-up-poster', '1').length, 1, 'UP 是小海报');
  assert.ok(hh.oneAttr('data-v5-up', 'cloud'), '海报显示本期 UP');
  assert.ok(!hh.oneAttr('data-v5-up', 'cloud').props['data-v5-action'], 'UP 不是按钮');
  assert.equal(hh.byClass('tw-gacha-up-card').length, 1);
  assert.ok(!hh.text().includes('看看小票'), '不再有「看看小票」大按钮');
  assert.ok(!hh.text().includes('玻璃球仓里'), '没有空右栏大段文案');
  assert.equal(hh.byAttr('data-v5-ticket').length, 0, '小票默认折叠');
  assert.ok(hh.oneAttr('data-v5-action', 'ticket'), '小纸签仍可点开规则');
  assert.equal(hh.byAttr('data-v5-action', 'crank-again').length, 0);
  assert.ok(hh.text().includes('11') && hh.text().includes('邮票'), '邮票罐显示当前邮票');
  assert.ok(!hh.text().includes('□') && !['🪙', '🎟', '🥚', '🔮', '🎰', '🧺'].some((c) => hh.text().includes(c)), '没有缺字方块/无保证 emoji 作按钮');
  // 摇柄初始不可摇（还没投币）；真摇柄是黄铜旋钮，不再写「摇一摇」圆按钮
  let crank = hh.oneAttr('data-v5-action', 'crank');
  assert.equal(crank.props.disabled, true, '没投币摇柄不可摇');
  assert.equal(hh.byClass('tw-crank-knob').length, 1);
  assert.equal(hh.byClass('tw-crank-arm').length, 1);
  assert.ok(!hh.text().includes('摇一摇'), '不叠「摇一摇」圆按钮');
  assert.equal(crank.props['data-v5-crank-ready'], '0');
  assertClean(hh, '扭蛋机 idle');

  // 小票纸签：点开才显示规则/保底；默认不占主画面
  await hh.click(hh.oneAttr('data-v5-action', 'ticket'));
  assert.equal(hh.byAttr('data-v5-ticket', '1').length, 1);
  const ticketText = hh.text();
  for (const phrase of ['SSR 3%', 'SR 17%', 'R 80%', '启程', '前 10 回内必见 SSR', '还差 10 回', '本期 UP', '重复', '一枚 1 邮票']) {
    assert.ok(ticketText.includes(phrase), '小票应出现：' + phrase);
  }
  assert.ok(!ticketText.includes('任务') && !ticketText.includes('签到'));
  await hh.click(hh.oneAttr('data-v5-action', 'ticket'));
  assert.equal(hh.byAttr('data-v5-ticket').length, 0);

  // 点真币 → 直接投入：不请求、不扣票；币消失在投币口，显示「已投 1 枚」，摇柄变可摇
  await hh.click(hh.oneAttr('data-v5-action', 'coin-1'));
  g = hh.oneAttr('data-v5-overlay', 'capsule');
  assert.equal(g.props['data-v5-inserted'], '1');
  assert.equal(g.props['data-v5-count'], '1');
  assert.equal(hh.state.calls.length, 0, '投币不发请求/不扣票');
  assert.equal(hh.oneAttr('data-v5-action', 'coin-1').props['data-v5-used'], '1');
  assert.ok(clsOf(hh.oneAttr('data-v5-action', 'coin-1')).includes('tw-tender-used'));
  assert.ok(clsOf(hh.oneAttr('data-v5-slot', '1')).includes('tw-slot-on'), '投币口发亮');
  assert.ok(hh.text().includes('已投 1 枚'));
  crank = hh.oneAttr('data-v5-action', 'crank');
  assert.equal(crank.props.disabled, false, '投币后摇柄可摇');
  assert.equal(crank.props['data-v5-crank-ready'], '1');
  assert.equal(typeof crank.props.onPointerDown, 'function');
  assert.equal(typeof crank.props.onPointerMove, 'function');
  assert.equal(typeof crank.props.onClick, 'function');

  // 点摇柄 → 请求 /life/capsule {count:1}；胶囊滚到木托盘
  await hh.click(crank);
  assert.deepEqual(hh.state.calls.map((c) => [c.path, c.body]), [['/life/capsule', { count: 1 }]]);
  g = hh.oneAttr('data-v5-overlay', 'capsule');
  assert.equal(g.props['data-v5-phase'], 'ready');
  assert.equal(g.props['data-v5-opened-count'], '0');
  assert.equal(g.props['data-v5-inserted'], '0', '硬币已投进机器');
  assert.equal(hh.byClass('tw-gacha-tray').length, 1, '木托盘出现');
  assert.equal(hh.byAttr('data-v5-capsule', '0').length, 1);
  const cap = hh.oneAttr('data-v5-capsule', '0');
  assert.equal(cap.props['data-v5-opened'], '0');
  assert.equal(cap.props['data-v5-charm-result'], 'moon_cat');
  assert.equal(hh.byClass('tw-pill-shell').length, 1, '未开是 CSS 胶囊，不是 emoji 蛋');
  assert.ok(!hh.text().includes('月光猫'), '未拧开前不剧透小生灵名字');
  assert.ok(!hh.text().includes('趴在窗台打盹'));
  assert.equal(hh.byClass('tw-gacha-closed').length, 1);
  assert.equal(hh.byAttr('data-v5-action', 'open-all').length, 1, '一颗也能全部打开');
  assert.equal(hh.byAttr('data-v5-short', '1').length, 0, '成功滚落后不再挂提示');
  assertClean(hh, '胶囊滚落未开');

  // 点开胶囊 → 揭示名字/怪癖/SSR/NEW；金色 SSR 类
  await hh.click(hh.oneAttr('data-v5-capsule', '0'));
  const opened = hh.oneAttr('data-v5-capsule', '0');
  assert.equal(opened.props['data-v5-opened'], '1');
  assert.equal(opened.props['data-v5-rarity'], 'SSR');
  assert.equal(opened.props['data-v5-new'], '1');
  assert.ok(clsOf(opened).includes('tw-rar-ssr'));
  let text = hh.text();
  for (const phrase of ['月光猫', '趴在窗台打盹', 'SSR', 'NEW']) assert.ok(text.includes(phrase), '揭示应出现：' + phrase);
  assert.equal(hh.oneAttr('data-v5-overlay', 'capsule').props['data-v5-phase'], 'done');
  assert.equal(hh.byAttr('data-v5-action', 'open-all').length, 0, '全开后不再显示全部打开');
  assert.equal(hh.byAttr('data-v5-action', 'crank-again').length, 1, '全开后出现小字再摇一次');
  assert.equal(hh.byAttr('data-v5-gain').length, 1);
  assert.ok(hh.text().includes('都是新朋友'), '未重复时给新朋友反馈');
  assert.equal(server.sl.gacha.stamps, 10, '11 - 1 + 0 = 10');
  assert.equal(hh.oneAttr('data-v5-overlay', 'capsule').props['data-v5-stamps'], '10', '托盘与罐子同步新余额');
  // 开胶囊不发请求
  assert.equal(hh.state.calls.length, 1);
  assertClean(hh, '扭蛋揭示');

  // 再摇一次：必须重新 POST，不本地重放
  await hh.click(hh.oneAttr('data-v5-action', 'crank-again'));
  assert.deepEqual(hh.state.calls.map((c) => [c.path, c.body]), [['/life/capsule', { count: 1 }], ['/life/capsule', { count: 1 }]]);
  g = hh.oneAttr('data-v5-overlay', 'capsule');
  assert.equal(g.props['data-v5-phase'], 'ready', '新一轮回到未开');
  assert.equal(hh.oneAttr('data-v5-capsule', '0').props['data-v5-opened'], '0');
  assert.equal(g.props['data-v5-opened-count'], '0');
  // 全开后摇柄也可直接再摇（同样重新请求）；先开完
  await hh.click(hh.oneAttr('data-v5-capsule', '0'));
  assert.equal(hh.oneAttr('data-v5-action', 'crank').props.disabled, false, '开完一轮后摇柄可再摇');
  await hh.click(hh.oneAttr('data-v5-action', 'crank'));
  assert.equal(hh.state.calls.length, 3);
  assert.deepEqual(hh.state.calls[2], { path: '/life/capsule', body: { count: 1 } });

  // 关机器回场景
  await hh.click(hh.oneAttr('data-v5-action', 'close'));
  assert.equal(hh.byAttr('data-v5-overlay').length, 0);
  assert.equal(hh.stageProps().scene, 'post');
  assert.equal(hh.stageProps().paused, false);
  assertClean(hh, '扭蛋机关闭');
});

test('扭蛋机·十颗：拖票币卷进投币口→拖摇柄→10 颗胶囊→逐个开/全部打开→NEW/重复→+N 邮票；再摇重新请求 count=10', async () => {
  const initial = worldHome({ stamps: 30 });
  const ten = [
    { charmId: 'cloud', rarity: 'SSR', isNew: false, dupStamps: 10, featured: true },
    { charmId: 'moon_cat', rarity: 'SSR', isNew: true, dupStamps: 0, featured: false },
    { charmId: 'snore_pot', rarity: 'SR', isNew: true, dupStamps: 0, featured: false },
    { charmId: 'salt', rarity: 'SR', isNew: true, dupStamps: 0, featured: false },
    { charmId: 'music_box', rarity: 'SR', isNew: true, dupStamps: 0, featured: false },
    { charmId: 'stamp', rarity: 'R', isNew: false, dupStamps: 1, featured: false },
    { charmId: 'paper_boat', rarity: 'R', isNew: true, dupStamps: 0, featured: false },
    { charmId: 'keyring', rarity: 'R', isNew: true, dupStamps: 0, featured: false },
    { charmId: 'shell', rarity: 'R', isNew: true, dupStamps: 0, featured: false },
    { charmId: 'ticket', rarity: 'R', isNew: true, dupStamps: 0, featured: false },
  ];
  const server = makeWorldServer(initial, { results: ten });
  const hh = makeHarness({ phase: 'idle', secondLife: initial }, server.fn);
  hh.paint();
  await openMachine(hh);
  // 拖「一小卷 · 10 枚」到投币口：币跟手（data-v5-coin-drag / data-v5-dragging），松手成功投入
  let coin10 = hh.oneAttr('data-v5-action', 'coin-10');
  coin10.props.onPointerDown({ clientX: 10, clientY: 10, currentTarget: { setPointerCapture() {} }, pointerId: 2 });
  hh.paint();
  coin10 = hh.oneAttr('data-v5-action', 'coin-10');
  coin10.props.onPointerMove({ clientX: 92, clientY: 70, currentTarget: {} });
  hh.paint();
  assert.equal(hh.oneAttr('data-v5-overlay', 'capsule').props['data-v5-coin-drag'], '1', '拖动中标记');
  assert.equal(hh.oneAttr('data-v5-action', 'coin-10').props['data-v5-dragging'], '1');
  assert.ok(clsOf(hh.oneAttr('data-v5-action', 'coin-10')).includes('tw-tender-dragging'), '币跟手');
  coin10.props.onPointerUp({ clientX: 92, clientY: 70, target: null });
  hh.paint();
  assert.equal(hh.oneAttr('data-v5-overlay', 'capsule').props['data-v5-inserted'], '10', '一小卷拖进投币口');
  assert.equal(hh.state.calls.length, 0, '拖币投入不请求');
  assert.equal(hh.oneAttr('data-v5-action', 'coin-10').props['data-v5-used'], '1');
  assert.ok(hh.text().includes('已投 10 枚'));
  assert.equal(hh.oneAttr('data-v5-action', 'crank').props.disabled, false);
  // 拖摇柄（pointerDown+Move 超阈值）→ 请求 count=10，而不是本地掷骰
  const crank = hh.oneAttr('data-v5-action', 'crank');
  crank.props.onPointerDown({ clientX: 10, clientY: 10, currentTarget: { setPointerCapture() {} }, pointerId: 1 });
  crank.props.onPointerMove({ clientX: 80, clientY: 12, currentTarget: {} });
  await new Promise((resolve) => setTimeout(resolve, 0));
  hh.paint();
  assert.deepEqual(hh.state.calls.map((c) => [c.path, c.body]), [['/life/capsule', { count: 10 }]], '拖摇柄触发十枚请求');
  let g = hh.oneAttr('data-v5-overlay', 'capsule');
  assert.equal(g.props['data-v5-phase'], 'ready');
  assert.equal(g.props['data-v5-count'], '10');
  assert.equal(hh.byAttr('data-v5-capsule').length, 10, '十颗胶囊在托盘');
  assert.equal(hh.byAttr('data-v5-capsule').filter((n) => n.props['data-v5-opened'] === '1').length, 0);
  assert.ok(!hh.text().includes('月光猫') && !hh.text().includes('打鼾茶壶'), '未开不剧透');
  // 逐个开一颗 → 不自动全开；再全部打开
  await hh.click(hh.oneAttr('data-v5-capsule', '0'));
  assert.equal(hh.byAttr('data-v5-capsule').filter((n) => n.props['data-v5-opened'] === '1').length, 1);
  assert.equal(hh.oneAttr('data-v5-overlay', 'capsule').props['data-v5-phase'], 'ready', '未全开仍是 ready');
  assert.equal(hh.byAttr('data-v5-action', 'open-all').length, 1);
  let text = hh.text();
  for (const phrase of ['糖霜云', 'SSR', '本期 UP', '重复 → +10 邮票']) assert.ok(text.includes(phrase), '已开结果应出现：' + phrase);
  assertClean(hh, '十连逐开');
  await hh.click(hh.oneAttr('data-v5-action', 'open-all'));
  assert.equal(hh.byAttr('data-v5-capsule').filter((n) => n.props['data-v5-opened'] === '1').length, 10, '全部打开');
  assert.equal(hh.oneAttr('data-v5-overlay', 'capsule').props['data-v5-phase'], 'done');
  assert.equal(hh.byAttr('data-v5-action', 'open-all').length, 0);
  text = hh.text();
  for (const phrase of ['月光猫', '打鼾茶壶', '小邮票', '重复 → +1 邮票', 'NEW', '重复换回 11 张邮票']) assert.ok(text.includes(phrase), '十颗全开应出现：' + phrase);
  assert.equal(server.sl.gacha.stamps, 31, '30 - 10 + 11 = 31');
  assert.equal(hh.oneAttr('data-v5-overlay', 'capsule').props['data-v5-stamps'], '31');
  assert.equal(hh.oneAttr('data-v5-overlay', 'capsule').props['data-v5-count'], '10');
  // 再摇一次：重新请求 count=10，新托盘重置
  await hh.click(hh.oneAttr('data-v5-action', 'crank-again'));
  assert.equal(hh.state.calls.length, 2);
  assert.deepEqual(hh.state.calls[1], { path: '/life/capsule', body: { count: 10 } });
  assert.equal(hh.oneAttr('data-v5-overlay', 'capsule').props['data-v5-phase'], 'ready');
  assert.equal(hh.byAttr('data-v5-capsule').filter((n) => n.props['data-v5-opened'] === '1').length, 0);
  assert.equal(hh.byAttr('data-v5-capsule', '0').length, 1);
  assert.ok(!hh.text().includes('NEW') || hh.byAttr('data-v5-capsule').every((n) => n.props['data-v5-opened'] === '0'));
  assertClean(hh, '十连再摇');
});

test('扭蛋机·余额不足/没成功：不请求或没成功不扣票、不出胶囊；再摇不足禁用+短提示', async () => {
  // 0 邮票：票币变灰（aria-disabled），点币只给短句不请求；摇柄禁用
  const poor0 = worldHome({ stamps: 0 });
  const h0 = makeHarness({ phase: 'idle', secondLife: poor0 }, makeWorldServer(poor0).fn);
  h0.paint();
  await openMachine(h0);
  assert.equal(h0.oneAttr('data-v5-action', 'crank').props.disabled, true, '没票摇柄禁用');
  assert.equal(h0.oneAttr('data-v5-action', 'coin-1').props['aria-disabled'], 'true');
  assert.equal(h0.oneAttr('data-v5-action', 'coin-10').props['aria-disabled'], 'true');
  assert.ok(clsOf(h0.oneAttr('data-v5-action', 'coin-1')).includes('tw-tender-off'), '余额不足币变灰');
  await h0.click(h0.oneAttr('data-v5-action', 'coin-1'));
  assert.ok(h0.byAttr('data-v5-short', '1').length >= 1 && h0.text().includes('邮票不够'), '余额不足给短提示');
  assert.equal(h0.oneAttr('data-v5-overlay', 'capsule').props['data-v5-inserted'], '0', '余额不足投不进去');
  assert.equal(h0.byAttr('data-v5-capsule').length, 0);
  assert.equal(h0.state.calls.length, 0);
  assertClean(h0, '扭蛋 0 票');

  // 1 邮票：投一枚 → 摇 → 开完 → 余额 0；再摇禁用；调用也拦
  const poor1 = worldHome({ stamps: 1 });
  const server1 = makeWorldServer(poor1, { results: [{ charmId: 'paper_boat', rarity: 'R', isNew: true, dupStamps: 0, featured: false }] });
  const h1 = makeHarness({ phase: 'idle', secondLife: poor1 }, server1.fn);
  h1.paint();
  await openMachine(h1);
  await h1.click(h1.oneAttr('data-v5-action', 'coin-1'));
  await h1.click(h1.oneAttr('data-v5-action', 'crank'));
  await h1.click(h1.oneAttr('data-v5-capsule', '0'));
  assert.equal(h1.oneAttr('data-v5-overlay', 'capsule').props['data-v5-phase'], 'done');
  assert.equal(h1.oneAttr('data-v5-action', 'crank-again').props.disabled, true, '余额不足再摇禁用');
  assert.equal(h1.oneAttr('data-v5-action', 'crank').props.disabled, true, '余额不足摇柄禁用');
  const callsBefore = h1.state.calls.length;
  h1.oneAttr('data-v5-action', 'crank-again').props.onClick({ preventDefault() {}, stopPropagation() {} });
  await new Promise((resolve) => setTimeout(resolve, 0));
  h1.paint();
  assert.equal(h1.state.calls.length, callsBefore, '再摇不足时不发请求');
  assert.ok(h1.text().includes('邮票不够') || h1.byAttr('data-v5-short', '1').length >= 1);
  assert.equal(server1.sl.gacha.stamps, 0);
  assertClean(h1, '扭蛋再摇不足');

  // 服务端 no-stamps（stamps=11 但拒绝）→ 不扣票、不出胶囊、停在 idle；已投的币保留可重摇
  const failInit = worldHome({ stamps: 11 });
  const fs = makeWorldServer(failInit);
  fs.setFail('no-stamps');
  const hf = makeHarness({ phase: 'idle', secondLife: failInit }, fs.fn);
  hf.paint();
  await openMachine(hf);
  await hf.click(hf.oneAttr('data-v5-action', 'coin-1'));
  await hf.click(hf.oneAttr('data-v5-action', 'crank'));
  assert.equal(hf.state.calls.length, 1);
  assert.equal(hf.state.calls[0].path, '/life/capsule');
  assert.equal(hf.oneAttr('data-v5-overlay', 'capsule').props['data-v5-phase'], 'idle', '没成功仍停在 idle');
  assert.equal(hf.oneAttr('data-v5-overlay', 'capsule').props['data-v5-inserted'], '1', '币还在投币口');
  assert.equal(hf.byAttr('data-v5-capsule').length, 0, '不出胶囊/不打开');
  assert.equal(hf.state.st.secondLife.gacha.stamps, 11, '不扣票');
  assert.ok(hf.text().includes('邮票不够'), '短提示');
  assert.ok(hf.byAttr('data-v5-short', '1').length >= 1);
  assertClean(hf, '扭蛋 no-stamps');

  // 断网：不扣票、不出胶囊、币保留
  const netInit = worldHome({ stamps: 11 });
  const ns = makeWorldServer(netInit); ns.setNetwork(true);
  const hn = makeHarness({ phase: 'idle', secondLife: netInit }, ns.fn);
  hn.paint();
  await openMachine(hn);
  await hn.click(hn.oneAttr('data-v5-action', 'coin-1'));
  await hn.click(hn.oneAttr('data-v5-action', 'crank'));
  assert.equal(hn.oneAttr('data-v5-overlay', 'capsule').props['data-v5-phase'], 'idle');
  assert.equal(hn.oneAttr('data-v5-overlay', 'capsule').props['data-v5-inserted'], '1');
  assert.equal(hn.byAttr('data-v5-capsule').length, 0);
  assert.equal(hn.state.st.secondLife.gacha.stamps, 11);
  assert.ok(hn.text().includes('没连上'), '断网有短提示');
  assertClean(hn, '扭蛋断网');
});

// ═════════════════════════════ 8. 拆包 ═════════════════════════════

test('拆包：parcel→/life/see→拆纸反馈+新明信片正反+纪念物；标记 seen 后包裹消失；失败保留包裹', async () => {
  const r = makeRet({ id: 'ret-new', cityId: 'hobart', cityName: '霍巴特', title: '码头上的风', seen: false, at: T2, note: '海风把便条吹皱了。' });
  const initial = worldHome({ returns: [r], latestReturn: r, unseenReturns: 1 });
  const server = makeWorldServer(initial);
  const hh = makeHarness({ phase: 'idle', secondLife: initial }, server.fn);
  hh.paint();
  assert.equal(hh.stageProps().returning, true);
  assert.equal(hh.stageProps().away, false);
  assert.equal(hh.hot('parcel').props['aria-label'], 'parcel');
  // 墙上已能看到未拆的新明信片（最新）
  assert.equal(hh.stageProps().postcards[0].id, 'ret-new');
  assert.equal(hh.stageProps().postcards[0].seen, false);
  await hh.click(hh.hot('parcel'));
  assert.deepEqual(hh.state.calls.map((c) => [c.path, c.body]), [['/life/see', { id: 'ret-new' }]]);
  assert.equal(server.sl.returns[0].seen, true, '已标 seen');
  const modal = hh.oneAttr('data-v5-overlay', 'postcard');
  assert.equal(modal.props['data-v5-parcel'], '1', '拆纸/包裹态');
  assert.equal(modal.props['data-v5-pc-modal'], 'ret-new');
  assert.equal(hh.byAttr('data-v5-unseal', '1').length, 1, '有拆纸反馈');
  assert.equal(hh.byAttr('data-v5-keepsake-pop', '1').length, 1, '这次带回来的纪念物');
  let text = hh.text();
  for (const phrase of ['霍巴特', '坡很陡，我走得很慢。', '旧车票', '边角卷起来了。']) assert.ok(text.includes(phrase), '拆包后应出现：' + phrase);
  assert.ok(!text.includes('它回来了') && !text.includes('整页'), '不整页文字');
  assert.equal(hh.stageProps().returning, false, 'seen 后舞台不再 returning');
  assert.ok(!hh.byClass('sl-story').length, '不回到旧文字故事页');
  assertClean(hh, '拆包浮层');
  // 正反面
  await hh.click(hh.oneAttr('data-v5-action', 'postcard-flip'));
  assert.equal(hh.one('tw-pc').props['data-v5-side'], 'back');
  assert.ok(hh.text().includes('海风把便条吹皱了。'));
  assert.ok(hh.text().includes('霍巴特 · 码头上的风'), '背面才出现完整题名');
  await hh.click(hh.oneAttr('data-v5-action', 'close'));
  assert.equal(hh.byAttr('data-v5-overlay').length, 0);
  assert.equal(hh.stageProps().returning, false);
  // 关闭后再看包裹热点已不在（stub 不再给 parcel）
  assert.equal(hh.byAttr('data-v5-hot', 'parcel').length, 0);
  // 手账里能回看
  await hh.click(hh.hot('desk'));
  assert.equal(hh.oneAttr('data-v5-overlay', 'book').props['data-v5-book-page'], '0');
  assert.ok(hh.text().includes('霍巴特'));
  await hh.click(hh.oneAttr('data-v5-action', 'close'));

  // see 失败：保留包裹、不打开明信片、不扣票、有短句
  const r2 = makeRet({ id: 'ret-fail', cityId: 'lisbon', cityName: '里斯本', seen: false, note: '没寄出去。' });
  const init2 = worldHome({ returns: [r2], latestReturn: r2, unseenReturns: 1 });
  const fs = makeWorldServer(init2, { seeFail: true });
  const h2 = makeHarness({ phase: 'idle', secondLife: init2 }, fs.fn);
  h2.paint();
  await h2.click(h2.hot('parcel'));
  assert.equal(h2.byAttr('data-v5-overlay').length, 0, 'see 失败不打开明信片');
  assert.equal(h2.stageProps().returning, true, '失败仍是未读归来，包裹保留');
  assert.equal(h2.state.st.secondLife.gacha.stamps, 11);
  assert.ok(h2.text().includes('没拆开'), '失败短句');
  assert.equal(h2.state.calls.length, 1);
  assertClean(h2, '拆包失败');
});

// ═════════════════════════════ 9. 三叶草 ═════════════════════════════

test('三叶草：garden 点 clove→POST /life/clover→clovers-1、邮票+1、叶片反馈；无则短句不请求；无 clover 热点时也安全', async () => {
  const initial = worldHome({ clovers: 3 });
  const server = makeWorldServer(initial);
  const hh = makeHarness({ phase: 'idle', secondLife: initial }, server.fn);
  hh.paint();
  await hh.click(hh.hot('door'));
  assert.equal(hh.stageProps().clovers, 3);
  assert.equal(hh.hot('clover').props['data-v5-hot'], 'clover');
  await hh.click(hh.hot('clover'));
  assert.deepEqual(hh.state.calls.map((c) => [c.path, c.body]), [['/life/clover', {}]]);
  assert.equal(server.sl.clovers, 2, '采一株 -1');
  assert.equal(server.sl.gacha.stamps, 12, '采一株 +1 邮票');
  assert.equal(hh.stageProps().clovers, 2, '状态同步到舞台');
  assert.equal(hh.one('tw-root').props['data-v5-shell-clovers'], '2');
  assert.equal(hh.one('tw-root').props['data-v5-shell-stamps'], '12', '邮票罐同步');
  assert.equal(hh.byAttr('data-v5-leaf').length, 1, '叶片飞起反馈');
  assert.ok(hh.text().includes('三叶草 +1 邮票'));
  assertClean(hh, '采三叶草');
  // 再采到 0
  await hh.click(hh.hot('clover'));
  await hh.click(hh.hot('clover'));
  assert.equal(server.sl.clovers, 0);
  assert.equal(hh.stageProps().clovers, 0);
  assert.equal(hh.byAttr('data-v5-hot', 'clover').length, 0, '没有三叶草时无 clover 热点');
  // 仍可被 engine/键盘触发：给短句，不请求
  const calls = hh.state.calls.length;
  hh.stageProps().onHotspot('clover');
  await new Promise((resolve) => setTimeout(resolve, 0));
  hh.paint();
  assert.equal(hh.state.calls.length, calls, '没草不发请求');
  assert.ok(hh.text().includes('今天刚采完，等它再长。'), '无草短句，不写倒计时');
  assert.ok(!hh.text().includes('倒计时') && !hh.text().includes('明天') && !hh.text().includes('小时'));
  assertClean(hh, '无草短句');

  // 不在家也能采（away + garden 不拦）
  const awayInit = worldAway({ clovers: 2 });
  const as = makeWorldServer(awayInit);
  const ah = makeHarness({ phase: 'idle', secondLife: awayInit }, as.fn);
  ah.paint();
  await ah.click(ah.hot('door'));
  assert.equal(ah.stageProps().away, true);
  await ah.click(ah.hot('clover'));
  assert.equal(ah.state.calls[0].path, '/life/clover');
  assert.equal(as.sl.clovers, 1);
  assert.equal(as.sl.gacha.stamps, 12, 'away 时也可采，+1 邮票');
  assertClean(ah, 'away 采草');

  // 服务端 no-clover：短句且票不变
  const init3 = worldHome({ clovers: 1 });
  const s3 = makeWorldServer(init3, { cloverFail: true });
  const h3 = makeHarness({ phase: 'idle', secondLife: init3 }, s3.fn);
  h3.paint();
  await h3.click(h3.hot('door'));
  await h3.click(h3.hot('clover'));
  assert.ok(h3.text().includes('今天刚采完，等它再长。'));
  assert.equal(s3.sl.gacha.stamps, 11);
  assertClean(h3, 'clover 失败');
});

// ═════════════════════════════ 10. 声音开关 & 数据缺失兜底 ═════════════════════════════

test('环境声开关：角落小喇叭；开关切换/偏好存储/无 AudioContext 不崩；不阻塞其它交互', async () => {
  const initial = worldHome();
  const hh = makeHarness({ phase: 'idle', secondLife: initial }, null);
  hh.paint();
  const btn = hh.oneAttr('data-v5-action', 'sound');
  assert.equal(btn.props['aria-pressed'], 'false');
  assert.equal(hh.one('tw-root').props['data-v5-sound'], 'off');
  assert.equal(btn.props['data-v5-sound-btn'], 'off');
  await hh.click(btn);
  assert.equal(hh.one('tw-root').props['data-v5-sound'], 'on');
  assert.equal(hh.oneAttr('data-v5-action', 'sound').props['aria-pressed'], 'true');
  assert.equal(hh.localStorage['tw-sound'], '1', '声音偏好写 localStorage');
  assert.equal(hh.oneAttr('data-v5-action', 'sound').props['aria-label'], '关掉环境声');
  await hh.click(hh.oneAttr('data-v5-action', 'sound'));
  assert.equal(hh.one('tw-root').props['data-v5-sound'], 'off');
  assert.equal(hh.localStorage['tw-sound'], '0', '关闭也记偏好');
  assert.equal(hh.oneAttr('data-v5-action', 'sound').props['aria-pressed'], 'false');
  // 开着声音仍可正常开门；无 WebAudio 环境不抛错
  await hh.click(hh.oneAttr('data-v5-action', 'sound'));
  await hh.click(hh.hot('door'));
  assert.equal(hh.stageProps().scene, 'garden');
  assertClean(hh, '声音开关');
});

test('数据缺失/旧字段：无 secondLife、无 capsules/clovers、旧状态都安全兜底，不抛错、不发请求', async () => {
  for (const st of [{ phase: 'idle' }, { phase: 'idle', secondLife: null }, { phase: 'idle', secondLife: 'broken' }, { phase: 'idle', secondLife: [] }]) {
    const hh = makeHarness(st, null);
    assert.doesNotThrow(() => hh.paint());
    assert.equal(hh.one('tw-root').props['data-v5-shell'], '1');
    assert.equal(hh.oneAttr('data-v5-world', '1').props['data-v5-scene'], 'room');
    assert.equal(hh.byClass('sl-tabs').length, 0);
    assert.equal(hh.byAttr('data-v5-hot', 'door').length, 1, '没数据也能看世界、进门');
    assert.equal(hh.state.calls.length, 0);
    assertClean(hh, '缺失 ' + JSON.stringify(st));
  }
  // 迁移后的真实形状：gacha.stamps=11 + capsules.stamps=11、capsules 空、旧 9 卡保留、clovers=3
  const migrated = worldHome({ stamps: 11, owned: { cloud: 0, tea_time: 0, shell_radio: 0, stamp: 0 } });
  const hh = makeHarness({ phase: 'idle', secondLife: migrated }, null);
  hh.paint();
  assert.equal(hh.one('tw-root').props['data-v5-shell-stamps'], '11', '邮票罐读 capsules/gacha 共享票罐');
  assert.equal(hh.one('tw-root').props['data-v5-shell-clovers'], '3');
  await hh.click(hh.hot('desk'));
  assert.equal(hh.oneAttr('data-v5-overlay', 'book').props['data-v5-book-total'], '1', '2 新 + 2 旧城 = 4 张 / 1 页（无旧邮册页）');
  assert.equal(hh.byClass('tw-old-card').length, 0, '旧邮册格页已删');
  assert.equal(hh.byAttr('data-v5-old-album').length, 0);
  assert.equal(hh.byAttr('data-v5-old-postcard').length, 2, '旧城卡以旧日明信片进册');
  await hh.click(hh.oneAttr('data-v5-action', 'close'));
  await hh.click(hh.hot('shelf'));
  assert.equal(hh.byAttr('data-v5-charm').length, 40, 'capsules 空也有 40 项柜子');
  assert.equal(hh.byAttr('data-v5-charm-owned', '0').length, 1, '未拥有详情显示 0');
  assert.equal(hh.byAttr('data-v5-charm').filter((n) => n.props['data-v5-owned'] === '1').length, 0, '空 capsules 时柜子全为剪影');
});

// ═════════════════════════════ 10b. V5.2 日记本（日记归家） ═════════════════════════════

test('日记本：room diary hotspot → V5 日记本 overlay（复用 DiaryPage，默认昨天/旧条目/懒生成/空页/边界/翻页）；关闭/ESC/遮罩回场景；书桌仍是明信片册', async () => {
  const diary = {
    today: '2026-09-14', firstDay: '2026-09-10',
    entries: [
      { day: '2026-09-13', style: 'log', source: 'template', text: '今天在窗边看了一下午的云。\n\n傍晚把三叶草收好了。', at: T2 },
      { day: '2026-09-12', style: 'soft', source: 'template', text: '旧的一页。', at: T1 },
    ],
  };
  const initial = worldHome();
  const hh = makeHarness({ phase: 'idle', secondLife: initial, diary }, null, {
    diaryEntries: { '2026-09-11': { day: '2026-09-11', style: 'one', source: 'template', text: '懒生成的一页。', at: T2 } },
  });
  hh.paint();
  // 书桌 → 明信片册（不是日记本）
  await hh.click(hh.hot('desk'));
  assert.ok(hh.oneAttr('data-v5-overlay', 'book'));
  assert.equal(hh.byClass('spg-diary-page').length, 0, '明信片册里没有日记页');
  assert.equal(hh.byAttr('data-v5-overlay', 'diary').length, 0);
  await hh.click(hh.oneAttr('data-v5-action', 'close'));

  // 点床边日记本 hotspot → V5 日记本 overlay；在旅行面板内（同一壳）、不关旅行面板
  await hh.click(hh.hot('diary'));
  let ov = hh.oneAttr('data-v5-overlay', 'diary');
  assert.equal(ov.props['data-v5-diary-book'], '1');
  assert.equal(hh.one('tw-veil').props['data-v5-overlay'], 'diary');
  assert.equal(hh.byClass('spg-diary-page').length, 1, '复用 82 DiaryPage');
  assert.equal(hh.byClass('spg-diary-paper').length, 1);
  assert.equal(hh.byClass('tw-book').length, 0, '日记本不是明信片册');
  assert.equal(hh.byClass('tw-bk-card').length, 0);
  let text = hh.text();
  for (const phrase of ['鲨猪的日记本', '鲨猪的碎碎念', '09/13', '今天在窗边看了一下午的云。', '傍晚把三叶草收好了。']) {
    assert.ok(text.includes(phrase), '日记本应出现：' + phrase + ' 实际：' + text.slice(0, 260));
  }
  assert.ok(!text.includes('它带回来的手账'), '日记本不是手账');
  assert.equal(hh.diaryFetches.length, 0, '默认昨天已有条目，不请求 /diary/compose');
  assert.equal(hh.state.calls.length, 0, '看日记不发 act');
  assert.equal(hh.stageProps().paused, true, '日记浮层期间舞台暂停');
  assertClean(hh, '日记本默认昨天');

  // 翻页：前一天（已有旧条目不生成）→ 再前一天（无条目，懒生成）→ 再前一天（空页）
  const arrow = (dir) => hh.byClass('spg-diary-arrow').find((n) => clsOf(n).includes(dir));
  await hh.click(arrow('prev'));
  text = hh.text();
  assert.ok(text.includes('09/12') && text.includes('旧的一页。'), '翻到昨天之前的那页');
  assert.equal(hh.diaryFetches.length, 0, '已有条目不做懒生成');
  await hh.click(arrow('prev'));
  await new Promise((r) => setTimeout(r, 0));
  hh.paint();
  assert.equal(hh.diaryFetches.length, 1, '无条目的日子才懒生成');
  assert.equal(hh.diaryFetches[0].url, API_BASE + '/diary/compose');
  assert.equal(hh.diaryFetches[0].day, '2026-09-11');
  assert.ok(hh.text().includes('懒生成的一页。'), '懒生成结果上页');
  await hh.click(arrow('prev'));
  await new Promise((r) => setTimeout(r, 0));
  hh.paint();
  assert.equal(hh.diaryFetches.length, 2, '再往前一天也按需生成');
  assert.equal(hh.diaryFetches[1].day, '2026-09-10');
  assert.equal(hh.byClass('spg-diary-blanknote').length, 1, '无事实的空页显示摸鱼贴纸');
  assert.ok(hh.text().includes('09/10') && hh.text().includes('今天没写，可能去摸鱼了'));
  let arrows = hh.byClass('spg-diary-arrow');
  assert.equal(arrows.find((n) => clsOf(n).includes('prev')).props.disabled, true, '到最早一天（firstDay）左翻禁用');
  assertClean(hh, '日记本空页');
  // 回到昨天：右翻三次；右边界禁用
  await hh.click(arrow('next'));
  await hh.click(arrow('next'));
  await hh.click(arrow('next'));
  text = hh.text();
  assert.ok(text.includes('09/13') && text.includes('今天在窗边看了一下午的云。'));
  arrows = hh.byClass('spg-diary-arrow');
  assert.equal(arrows.find((n) => clsOf(n).includes('next')).props.disabled, true, '最多翻到昨天');

  // 关闭按钮 → 回场景；旅行面板仍在、场景不变
  await hh.click(hh.oneAttr('data-v5-action', 'close'));
  assert.equal(hh.byAttr('data-v5-overlay').length, 0, '合上日记本回场景');
  assert.equal(hh.stageProps().scene, 'room');
  assert.equal(hh.stageProps().paused, false);
  assert.equal(hh.byClass('tw-root').length, 1, '旅行面板还在');

  // ESC 可关（V5 根上的 Escape 处理 + 日记本自身）
  await hh.click(hh.hot('diary'));
  ov = hh.oneAttr('data-v5-overlay', 'diary');
  ov.props.onKeyDown({ key: 'Escape', preventDefault() {} });
  hh.paint();
  assert.equal(hh.byAttr('data-v5-overlay').length, 0, 'ESC 合上日记本');

  // 点遮罩可关
  await hh.click(hh.hot('diary'));
  ov = hh.oneAttr('data-v5-overlay', 'diary');
  ov.props.onClick({ target: ov, currentTarget: ov });
  hh.paint();
  assert.equal(hh.byAttr('data-v5-overlay').length, 0, '点遮罩合上日记本');

  // 默认昨天/旧 5 篇/空页逻辑沿用 82：确认 82 仍保留默认昨天与懒生成、旧逻辑未改
  assert.ok(SRC_82.includes('diaryShift(today, -1)') && SRC_82.includes("fetch(API + '/diary/compose'") && SRC_82.includes('spg-diary-paper'), 'DiaryPage 逻辑保留');
  assert.equal(SRC_82.includes('diaryEntryMap'), true);
  assert.equal(hh.state.calls.length, 0, '日记本全程不发食堂/旅行 act');
  assertClean(hh, '日记本关闭');
});

// ═════════════════════════════ 11. 全量 class 覆盖 ═════════════════════════════

test('CSS 覆盖：所有渲染过的 tw- class 都在 30+31+34 的 PANEL_CSS 里有规则；关键动画存在', () => {
  const css = vm.runInNewContext(SRC_30 + '\n' + SRC_31 + '\n' + SRC_34 + '\n' + SRC_35 + '\n;PANEL_CSS;', { console }, { filename: 'css-combined-v5' });
  assert.ok(ALL_TW.size > 55, '渲染过的 tw- class 应足够多，实际 ' + ALL_TW.size);
  const missing = [...ALL_TW].filter((cls) => !css.includes('.' + cls));
  assert.deepEqual(missing, [], '渲染用到但 CSS 没定义的 tw- class：' + missing.join(', '));
  for (const rule of ['.tw-root', '.tw-pc', '.tw-pc-flipped', '.tw-book', '.tw-bk-card', '.tw-book-spread', '.tw-cab', '.tw-gacha', '.tw-machine', '.tw-machine-slot', '.tw-crank', '.tw-tender', '.tw-gacha-up-card', '.tw-ticket', '.tw-ticket-tag', '.tw-gacha-cap', '.tw-say', '.tw-veil', '.tw-sound']) {
    assert.ok(css.includes(rule), '缺少 CSS：' + rule);
  }
  assert.ok(css.includes('@keyframes tw-scene-in') && css.includes('@keyframes tw-pop') && css.includes('@keyframes tw-crank-spin') && css.includes('@keyframes tw-reveal') && css.includes('@keyframes tw-leaf-fly'), '关键动效存在');
  assert.ok(css.includes('.tw-veil{position:fixed;inset:0;z-index:2147483500'), '浮层 fixed 全屏 + 最高 z-index');
  assert.ok(css.includes('max-height:calc(100vh - 32px)'), '浮层按视口限高，内部滚动');
  assert.ok(css.includes('.tw-pc-modal{') && css.includes('.tw-book{') && css.includes('.tw-cab{') && css.includes('.tw-gacha{'), '四类浮层都有视口限高');
  assert.ok(css.includes('.tw-bk-card{') && css.includes('.tw-gacha-world{') && css.includes('.tw-tender-coin{'), 'V5.1 册页/真机器/真票币样式存在');
  assert.ok(css.includes('.tw-diary-book{') && css.includes('.tw-diary-sheet .spg-diary-page{') && css.includes('.spg-tiffin-veil{') && css.includes('.spg-tiffin-slot{'), 'V5.2 日记本/便当样式存在');
  assert.ok(css.includes('.tw-bk-oldmark{') && css.includes('.tw-bk-revisit{') && css.includes('.tw-pc-oldmark{') && css.includes('.tw-oldmem-card{') && css.includes('.tw-oldmem-veil{') && css.includes('.tw-pc-revisit{'), 'V5.3 旧日明信片/旧物旧识小卡样式存在');
  // 35 的 class 前缀守卫：只许 tw-（V5 外壳）与 spg-tiffin-/spg-diary-（复用食堂纸面/便当），不能污染别家
  const raw35 = SRC_35.slice(SRC_35.indexOf('`') + 1, SRC_35.lastIndexOf('`'));
  assert.ok(!SRC_35.includes('${') && !raw35.includes('`'), '35 模板安全');
  const cls35 = [...new Set([...raw35.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1]))];
  const bad35 = cls35.filter((c) => !c.startsWith('tw-') && !c.startsWith('spg-tiffin-') && !c.startsWith('spg-diary-') && c !== 'spg-tiffin');
  assert.deepEqual(bad35, [], '35 class 前缀越界：' + bad35.join(', '));
  assert.ok(css.includes('overflow-y:auto'), '浮层/内部可滚动');
  assert.ok(css.includes('prefers-reduced-motion') && css.includes('.tw-root *,.tw-veil *{animation-duration:.001ms!important'), 'reduced-motion 降级（含 portal 浮层）');
  assert.ok(css.includes('aspect-ratio:16/10') === false || SRC_34.includes('v5w'), '尊重 88 的 16:10 根');
});
