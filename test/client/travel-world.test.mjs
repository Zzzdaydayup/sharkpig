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
const SRC_89B = readPart('89b-travel-v6.js');
const SRC_89E = readPart('89e-journal-v7.js');
const SRC_82 = readPart('82-diary.js');
const SRC_34 = readPart('34-travel-css.js');
const SRC_35 = readPart('35-travel-diary-css.js');
const SRC_80 = readPart('80-canteen.js');
const SRC_30 = readPart('30-css.js');
const SRC_31 = readPart('31-away-css.js');
const SRC_37B = readPart('37b-gacha-v7.js');
const SRC_37C = readPart('37c-cabinet-v7.js');
const API_BASE = '/sharkpig-games';

const BANNED = ['出发', '目的地', '选城', '选目的地', '排路线', '路线', '失败', '倒计时', '归期', '领取', '属性', '点数',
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
    dupStamps: { R: 0, SR: 0, SSR: 0 }, tripStamps: 0, welcomeStamps: 10, cloverStamps: 0, cloverMax: 3 };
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
function makeAlbumCard(over = {}) {
  return Object.assign({
    id: 'c:lisbon', kind: 'city', cityId: 'lisbon', cityName: '里斯本', title: '坡上的黄色电车',
    note: '篮子里的苹果我路上吃了。', rarity: 'R', at: T1, tripAt: T1,
  }, over);
}
function makeAlbum(cards, copies = {}) {
  const list = cards || [];
  const cityIds = {};
  list.forEach((c) => { if (c && c.kind === 'city' && c.cityId && !c.variant) cityIds[c.cityId] = true; });
  return { cards: list, copies, total: list.length, cityCount: Object.keys(cityIds).length, cityMax: 100 };
}
function makeShopItems() {
  return [
    { id: 'bento_short', slot: 'bento', kind: 'bento', name: '饭团便当', price: 5, emoji: '🍙', desc: '走短一点：这趟会变成 24–36 小时的小远门。', effect: 'duration:short' },
    { id: 'bento_long', slot: 'bento', kind: 'bento', name: '丰盛便当', price: 10, emoji: '🍱', desc: '走远一点：这趟会变成 60–84 小时的长途。', effect: 'duration:long' },
    { id: 'camera', slot: 'tool', kind: 'tool', name: '小相机', price: 14, emoji: '📷', desc: '这趟会多带一张「随手拍」明信片。', effect: 'card:photo' },
    { id: 'lantern', slot: 'tool', kind: 'tool', name: '小提灯', price: 12, emoji: '🏮', desc: '这趟会多带一张「夜色」明信片。', effect: 'card:night' },
    { id: 'charm', slot: 'charm', kind: 'charm', name: '四叶护身符', price: 16, emoji: '🍀', desc: '这趟的主城市明信片稀有度升一档。', effect: 'rarity:up' },
  ];
}
function worldHome(over = {}) {
  const returns = over.returns || [makeRet(), makeRet({ id: 'ret-capetown', cityId: 'capetown', cityName: '开普敦', title: '桌山的云', at: T2, note: '山顶的云跑得很快。' })];
  const stamps = over.stamps != null ? over.stamps : 11;
  const owned = over.owned || { cloud: 1, tea_time: 1, shell_radio: 1, stamp: 2 };
  const wallet = over.cloverWallet != null ? over.cloverWallet : 4;
  const album = over.album !== undefined ? over.album : makeAlbum(returns.map((r) => makeAlbumCard({ id: 'c:' + r.cityId, cityId: r.cityId, cityName: r.cityName, title: r.title, note: r.note, at: r.at, tripAt: r.at })));
  const shop = over.shop || { wallet, items: makeShopItems(), pack: { bento: null, tool: null, charm: null } };
  const base = {
    exists: true, version: 3, status: 'home', away: false, awaySince: 0, day: 0,
    awayInfo: { startedAt: 0, day: 0, postcard: null }, latestReturn: returns[0] || null, returns,
    unseenReturns: returns.filter((r) => r && r.seen === false).length,
    keepsakes: [{ id: 'ticket', name: '旧车票', image: '', fromCity: '里斯本', note: '边角卷起来了。', placed: false }],
    friends: [{ id: 'grandma', name: '织毛衣的奶奶', role: '邻居', image: '', placeName: '里斯本', metAt: T1, times: 1 }],
    shelf: [{ id: 'shell', name: '小贝壳', image: '', fromCity: '海边', note: '贴在耳朵上能听见海。' }],
    clovers: 3, cloverWallet: wallet, album, journal: over.journal || { entries: [] }, shop,
    gacha: makeOldGacha(stamps), capsules: makeCaps({ stamps, owned, catalog: over.catalog }),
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
      const results = clone(pool).slice(0, count).map((r) => ({ charmId: r.charmId, rarity: r.rarity, isNew: r.isNew, dupStamps: 0, featured: r.featured }));
      sl.capsules.owned = Object.assign({}, sl.capsules.owned);
      results.forEach((r) => {
        sl.capsules.owned[r.charmId] = (sl.capsules.owned[r.charmId] || 0) + 1;
        const n = sl.capsules.owned[r.charmId];
        r.copies = n;
        r.bond = n === 1 ? 1 : n <= 3 ? 2 : 3;
      });
      const gained = 0;
      const stampsAfter = stamps - cost;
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
      sl.cloverWallet = Math.min(9999, (sl.cloverWallet || 0) + 1);
      if (sl.shop) sl.shop.wallet = sl.cloverWallet;
      return { phase: 'idle', secondLife: clone(sl), clover: { harvested: 1, left: sl.clovers } };
    }
    if (path === '/life/shop') {
      const shop = sl.shop || { wallet: sl.cloverWallet || 0, items: makeShopItems(), pack: { bento: null, tool: null, charm: null } };
      shop.items = shop.items || makeShopItems();
      shop.pack = Object.assign({ bento: null, tool: null, charm: null }, shop.pack || {});
      shop.wallet = shop.wallet != null ? shop.wallet : (sl.cloverWallet || 0);
      const action = String((body && body.action) || '');
      if (action === 'buy') {
        const id = String((body && body.id) || '');
        const it = shop.items.find((x) => x.id === id);
        if (!it) return { ok: false, reason: 'bad-item' };
        const slot = it.slot || it.kind;
        if (shop.pack[slot]) return { ok: false, reason: 'slot-busy' };
        if (shop.wallet < it.price) return { ok: false, reason: 'no-clover' };
        shop.wallet -= it.price;
        shop.pack[slot] = id;
        sl.shop = shop; sl.cloverWallet = shop.wallet;
        return { phase: 'idle', secondLife: clone(sl), ok: true, shop: clone(shop) };
      }
      if (action === 'remove') {
        const slot = String((body && body.slot) || '');
        if (!['bento', 'tool', 'charm'].includes(slot)) return { ok: false, reason: 'bad-slot' };
        const cur = shop.pack[slot];
        if (!cur) return { ok: false, reason: 'slot-empty' };
        const it = shop.items.find((x) => x.id === cur);
        shop.pack[slot] = null;
        shop.wallet += it ? it.price : 0;
        sl.shop = shop; sl.cloverWallet = shop.wallet;
        return { phase: 'idle', secondLife: clone(sl), ok: true, shop: clone(shop) };
      }
      return { ok: false, reason: 'bad-action' };
    }
    if (path === '/life/journal-note') {
      const entryId = String((body && body.entryId) || '');
      const entries = (sl.journal && sl.journal.entries) || [];
      const entry = entries.find((e) => String(e.id) === entryId);
      if (!entry) return { ok: false, reason: 'bad-entry' };
      const text = String((body && body.text) == null ? '' : body.text).trim().slice(0, 60);
      if (text) entry.userNote = text; else delete entry.userNote;
      sl.journal = { entries };
      return { phase: 'idle', secondLife: clone(sl), ok: true, entry: clone(entry) };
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
    if (scene === 'garden') ids.push('shop');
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
    );
  };
  vm.runInNewContext(SRC_82 + '\n' + SRC_89A + '\n' + SRC_89B + '\n' + SRC_89 + '\n;globalThis.__TravelWorld = TravelWorld;\n', sandbox, { filename: '89-travel-world.js' });
  const state = { st: initialSt, calls: [] };
  const act = async (path, body) => {
    state.calls.push({ path, body: body && typeof body === 'object' ? clone(body) : body });
    if (typeof server !== 'function') return { ok: false, reason: 'no-server' };
    const res = await server(path, body, state);
    if (res && res.phase) {
      const prev = state.st;
      state.st = res;
      // 真实 act 回包带整份 state；这个最小假服务器只回 secondLife。留住测试传入的 diary，
      // 否则一次便签保存会把统一日记本的时间线冲成 365 天空日历（只影响测试夹具，不是产品行为）。
      if (res.diary === undefined && prev && prev.diary !== undefined) state.st = Object.assign({}, res, { diary: prev.diary });
    }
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
  // 日记本在床边（高亮日记本）是唯一入口：同一本按时间混排日常日记 + 旅行手账，away 不过滤。
  assert.ok(SRC_89.includes("hot === 'diary'") && SRC_89.includes("type: 'diaryBook'") && SRC_89.includes('TwDiaryBookTimeline') && SRC_89.includes('twDiaryBookItems'), '89：床边日记本 → 统一书（日常日记 + 旅行手账时间线）');
  assert.ok(SRC_89.includes('onIndex') && SRC_89.includes('fromDiaryBook') && SRC_89.includes('diaryIndex'), '统一翻页跨 日常↔手账，手账卡片回原页');
  assert.ok(SRC_82.includes('fixedDay') && SRC_82.includes('p.nav') && SRC_82.includes('nav.onPrev'), 'DiaryPage 支持受控单日 + 外部翻页');
  assert.ok(SRC_89E.includes('p.nav') && SRC_89E.includes('p.ordinal') && SRC_89B.includes('p.nav') && SRC_89B.includes('p.ordinal'), 'V7/兜底手账接入统一翻页与趟次序号');
  assert.ok(!SRC_89.includes('data-v5-diary-journal-entry') && !SRC_89.includes('tw-dj-entry'), '不再新增「日记手账」按钮/入口');
  assert.ok(!SRC_89A.includes('data-v5-diary-journal-tab') && !SRC_89B.includes('data-v5-diary-journal-tab') && !SRC_89E.includes('data-v5-diary-journal-tab'), '不做双篇章页签');
  assert.ok(SRC_89A.includes('function TwDiaryBook') && SRC_89A.includes('DiaryPage') && SRC_89A.includes('鲨猪的日记本'), '89a 复用 82 DiaryPage 并加 V5 纸本外壳');
  assert.ok(SRC_89E.includes('p.away === true') && SRC_89E.includes('它还没回来') && SRC_89B.includes('p.away === true') && SRC_89B.includes('它还没回来'), 'V7/兜底手账都有 away 在途态');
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
  // V6：旧卡整套退役（旧日明信片/旧物/旧识/TwOldMemory/oldObjects/oldFriends/old-day 全无）
  for (const bad of ['oldObjects', 'oldFriends', 'TwOldMemory', 'old-object', 'old-friend', 'data-v5-old-', 'twOldAlbum', 'twOldCityPostcards', 'twOldObjects', 'twOldFriends', '旧邮册', '旧日', '旧物', '旧识', 'old-day', 'oldCards']) {
    assert.ok(!SRC_89.includes(bad), '89 不应再有旧卡残留：' + bad);
    assert.ok(!SRC_89A.includes(bad), '89a 不应再有旧卡残留：' + bad);
    assert.ok(!SRC_89B.includes(bad), '89b 不应再有旧卡残留：' + bad);
    assert.ok(!SRC_35.includes(bad), '35 CSS 不应再有旧卡残留：' + bad);
  }
  assert.ok(SRC_89.includes('function TwBook') && SRC_89.includes('function twAlbumData'), 'TwBook 改吃 album 派生卡（twAlbumData）');
  assert.ok(SRC_89.includes('function twAlbumData') && SRC_89.includes('function twAlbumPostcard') && SRC_89.includes("source: 'album'"), 'album.cards → 客户端明信片映射');
  assert.ok(SRC_89.includes('albumPcs') && SRC_89.includes('pcs: albumPcs'), 'book 使用 albumPcs（唯一收录）');
  // V7 接线：新 overlay 优先、旧版 typeof 兜底；postbox 不再是 gate 的别名。
  assert.ok(SRC_89.includes('TwAlbumBookV7') && SRC_89.includes('TwJournalBookV7') && SRC_89.includes('TwShopBookV7'), 'V7 明信片册/手账/小铺优先接线');
  assert.ok(SRC_89.includes('TwMailboxV7') && SRC_89.includes("overlay.type === 'mailbox'") && SRC_89.includes("hot === 'postbox'"), 'V7 邮筒 overlay 接线');
  assert.ok(SRC_89.includes('TwGachaCinemaV7') && SRC_89.includes('TwCabinetV7'), 'V7 扭蛋剧场/小生灵柜接线');
  assert.ok(!/hot === 'gate' \|\| hot === 'postbox'/.test(SRC_89), 'postbox 不再与 gate 同义');
  assert.ok(/typeof Tw[A-Za-z0-9]+ === 'function' \? Tw/.test(SRC_89), 'V7 组件用 typeof 安全兜底');
  assert.ok(SRC_89.includes('onOpenJournal') && SRC_89.includes("data-v5-book-tab") && SRC_89.includes('data-v5-action') , '明信片册内有旅行手账入口');
  assert.ok(SRC_89.includes('function TwJournalBook') === false && SRC_89B.includes('function TwJournalBook') && SRC_89B.includes('function TwShopBook'), '89b 提供 TwJournalBook/TwShopBook');
  assert.ok(SRC_89.includes('TwJournalBook') && SRC_89.includes('TwShopBook') && SRC_89.includes("hot === 'shop'"), '89 接 shop hotspot 并挂手账/小铺');
  assert.ok(SRC_89B.includes("'/life/journal-note'") && SRC_89B.includes("'/life/shop'") && SRC_89B.includes('data-v5-journal-save') && SRC_89B.includes('data-v5-shop-buy'), '手账便签/小铺购买走 act 并有锚点');
  assert.ok(!SRC_89B.includes('fetch(') && !SRC_89B.includes('document.body') && !SRC_89B.includes('createPortal'), '89b 不自己 fetch/portal');
  assert.ok(SRC_89.includes('cloverWallet') && SRC_89.includes('data-v5-wallet') && SRC_89.includes("'三叶草 +1，收进小钱包啦。'"), '三叶草钱包展示 + 采集合集钱包（不换邮票）');
  assert.ok(SRC_89.includes('twBondLevel') && SRC_89.includes('twBondName') && SRC_89.includes('data-v5-bond') && SRC_89.includes('已满阶') && SRC_89.includes('羁绊 +1'), '扭蛋三阶羁绊/重复文案');
  assert.ok(SRC_89B.includes('twShopItems') && SRC_89B.includes('data-v5-shop-item') && SRC_89B.includes('slot-busy') && SRC_89B.includes('no-clover') && SRC_89.includes('TwShopBook'), '小铺余额不足/槽满');
  assert.ok(SRC_89.includes('/life/capsule') && SRC_89.includes('/life/clover') && SRC_89.includes('/life/see'), '新接口走 act');
  assert.ok(SRC_89.includes('await actFn(req.path, req.body)') || SRC_89.includes("await actFn('/life/capsule'"), '所有请求经 act');
  assert.ok(!SRC_89.includes('fetch(') && !SRC_89.includes('XMLHttpRequest'), '不自己 fetch');
  assert.doesNotMatch(SRC_89, /Math\.random|crypto\.|getRandomValues/, '不本地掷骰');
  assert.ok(!SRC_89.includes('data-sl-'), '不借用旧 data-sl-* 锚点');
  assert.ok(!SRC_89.includes('TW_POSTCARD_CITIES'), '旧拼写保护常量已删（只留 24 城 TW_PC_CITIES）');
  for (const ico of ['🪙', '🎟', '🥚', '🔮', '🎰', '🧺', '□']) assert.ok(!SRC_89.includes(ico), '89 不用缺字 emoji 做按钮/图标：' + ico);
  assert.ok(!SRC_89.includes('data-v5-tab') && !SRC_89.includes('data-sl-tab'), '不借用旧页签锚点');
  assert.ok(SRC_89.includes('data-v5-book-tab') && SRC_89.includes('tw-book-tabs'), 'V6 明信片册/旅行手账用册内 tab 锚点');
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

test('场景切换：room door→garden；garden gate→post；post door→garden；postbox→mailbox 浮层（不切场景）；不请求网络', async () => {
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
  // V7：小院 postbox 就地打开邮筒浮层；不再与院门同义、不切去邮局 scene
  await hh.click(hh.hot('door'));
  await hh.click(hh.hot('postbox'));
  assert.equal(hh.stageProps().scene, 'garden', 'postbox 不切场景');
  assert.equal(hh.oneAttr('data-v5-overlay', 'mailbox').props['data-v5-overlay'], 'mailbox');
  assert.equal(hh.oneAttr('data-v5-shell', '1').props['data-v5-open'], 'mailbox');
  assert.equal(hh.stageProps().paused, true, '邮筒浮层打开时暂停舞台');
  assertClean(hh, '邮筒浮层');
  await hh.click(hh.oneAttr('data-v5-action', 'close'));
  assert.equal(hh.byAttr('data-v5-overlay').length, 0);
  assert.equal(hh.stageProps().scene, 'garden');
  // gate 仍然去邮局 scene
  await hh.click(hh.hot('gate'));
  assert.equal(hh.stageProps().scene, 'post', '院门仍去邮局');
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
  // 非 24 城：V7 主卡用新 AI 场景；新图缺失时回退旧城市照（同城同图）
  assert.equal(hh.one('tw-pc-art').props.src, API_BASE + '/life/art/photo-tripoli.jpg');
  hh.one('tw-pc-art').props.onError();
  hh.paint();
  assert.equal(hh.one('tw-pc-art').props.src, API_BASE + '/travel/photo/tripoli.jpg', 'V7 新图缺失回退旧城市照');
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
  // V6：明信片与旅行手账分家，单张不再有「展开这趟小记」
  assert.equal(hh.byAttr('data-v5-action', 'postcard-more').length, 0, 'V6 不再有展开这趟小记');
  assert.ok(!text.includes('展开这趟小记') && !text.includes('收起小记'));
  assertClean(hh, '明信片背面（无小记）');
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

test('明信片翻转：3D 类与 reduced-motion；非 24 城 V7 新图缺失→旧照→纸面回退链不裂图', async () => {
  const initial = worldHome({ returns: [makeRet({ id: 'ret-x', cityId: 'tripoli', cityName: '的黎波里', title: ' bookstore', note: 'x' })] });
  const hh = makeHarness({ phase: 'idle', secondLife: initial }, null);
  hh.paint();
  await hh.click(hh.oneAttr('data-v5-wall-card', 'ret-x'));
  const art = hh.one('tw-pc-art');
  assert.equal(art.props.src, API_BASE + '/life/art/photo-tripoli.jpg');
  art.props.onError();
  hh.paint();
  assert.equal(hh.one('tw-pc-art').props.src, API_BASE + '/travel/photo/tripoli.jpg', '第一层回退：旧城市照');
  hh.one('tw-pc-art').props.onError();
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

test('明信片册（album）：唯一卡每页 4 张；城市/随手拍/同行/纪念物/夜色图映射；复本×n、稀有度、新标；已收录 x 张 · 城市图鉴 n/100；点卡看正反回原页', async () => {
  const cards = [
    makeAlbumCard({ id: 'c:lisbon', kind: 'city', cityId: 'lisbon', cityName: '里斯本', title: '坡上的黄色电车', note: '篮子里的苹果我路上吃了。', rarity: 'SR', at: T2 }),
    makeAlbumCard({ id: 'p:lisbon', kind: 'photo', cityId: 'lisbon', cityName: '里斯本', title: '随手拍 · 里斯本', note: '海风把耳朵吹得凉凉的。', rarity: 'R', variant: 'photo', at: T2 }),
    makeAlbumCard({ id: 'f:grandma', kind: 'companion', cityId: 'lisbon', cityName: '里斯本', friendId: 'grandma', title: '织毛衣的奶奶', note: '邻居', rarity: 'SR', at: T2 }),
    makeAlbumCard({ id: 'o:ticket', kind: 'keepsake', cityId: 'lisbon', cityName: '里斯本', objectId: 'ticket', title: '旧车票', note: '边角卷起来了。', rarity: 'R', at: T2 }),
    makeAlbumCard({ id: 'c:kyoto:night', kind: 'city', cityId: 'kyoto', cityName: '京都', title: '夜色 · 京都', note: '纸门后的风铃响了一下午。', rarity: 'SSR', variant: 'night', at: T1, isNew: true }),
    makeAlbumCard({ id: 'c:newyork', kind: 'city', cityId: 'newyork', cityName: '纽约', title: '霓虹灯还没睡', note: '街角有人在弹琴。', rarity: 'R', at: T1 }),
  ];
  const album = makeAlbum(cards, { 'c:lisbon': 2, 'f:grandma': 1 });
  const initial = worldHome({ album });
  const hh = makeHarness({ phase: 'idle', secondLife: initial }, null);
  hh.paint();
  await hh.click(hh.hot('desk'));
  const book = hh.oneAttr('data-v5-overlay', 'book');
  assert.equal(book.props['data-v5-book-total'], '2', '6 张 = 2 页（每页 4 张）');
  assert.equal(book.props['data-v5-book-album-count'], '6');
  assert.equal(book.props['data-v5-book-city-count'], '2', '城市图鉴：kind=city 且非夜色/随手拍，lisbon + newyork；kyoto 夜色不重复计');
  assert.equal(book.props['data-v5-book-view'], 'album');
  assert.equal(hh.byAttr('data-v5-book-tab', 'album').length, 1);
  assert.equal(hh.byAttr('data-v5-book-tab', 'journal').length, 1, '明信片册内有旅行手账入口');
  let text = hh.text();
  for (const phrase of ['明信片册', '旅行明信片册', '已收录 6 张', '城市图鉴 2/100', '复本 +3', '新明信片首次收录得邮票']) assert.ok(text.includes(phrase), '书头应出现：' + phrase);
  assert.ok(!text.includes('它带回来的手账'), '旧标题「它带回来的手账」已改名');
  assert.equal(hh.byAttr('data-v5-book-card').length, 4);
  assert.deepEqual(hh.byAttr('data-v5-book-card').map((n) => n.props['data-v5-album-card']), ['c:lisbon', 'p:lisbon', 'f:grandma', 'o:ticket']);
  assert.equal(hh.byClass('tw-bk-tape').length, 4);
  assert.equal(hh.byClass('tw-bk-stamp').length, 4);
  const lis = hh.oneAttr('data-v5-book-card', 'c:lisbon');
  assert.equal(lis.props['data-v5-kind'], 'city');
  assert.equal(lis.props['data-v5-rarity'], 'SR');
  assert.equal(lis.props['data-v5-copies'], '2');
  assert.equal(lis.props['data-v5-new'], '0');
  assert.ok(hh.text().includes('复本 +3'));
  assert.equal(hh.byAttr('data-v5-copies-badge', '2').length, 1, '复本 ×2 标');
  assert.equal(hh.byAttr('data-v5-copies-badge', '1').length, 1, '复本 ×1 标');
  assert.ok(hh.text().includes('×2') && hh.text().includes('×1'));
  const rarityNodes = hh.byAttr('data-v5-rarity-badge');
  assert.equal(rarityNodes.length, 4, '每张卡有稀有度小标');
  assert.ok(text.includes('SR') && text.includes('R'));
  assert.equal(hh.byAttr('data-v5-kind-badge', 'photo').length, 1, '随手拍标');
  assert.equal(hh.byAttr('data-v5-kind-badge', 'companion').length, 1, '同行标');
  assert.equal(hh.byAttr('data-v5-kind-badge', 'keepsake').length, 1, '纪念物标');
  // 图映射：city→postcard 插画、photo→V7 第二场景（缺图回退城市照）、companion→朋友图、keepsake→物件图
  const imgOf = (node) => { let out = null; walk(node, (n) => { if (!out && n && n.__host && n.type === 'img') out = n; }); return out; };
  assert.ok(String(imgOf(lis).props.src).includes('postcard-lisbon'), 'city 卡用 postcard-lisbon');
  assert.ok(String(imgOf(hh.oneAttr('data-v5-book-card', 'p:lisbon')).props.src).includes('/life/art/photo-lisbon.jpg'), 'photo 卡优先用 V7 第二场景');
  imgOf(hh.oneAttr('data-v5-book-card', 'p:lisbon')).props.onError();
  hh.paint();
  assert.ok(String(imgOf(hh.oneAttr('data-v5-book-card', 'p:lisbon')).props.src).includes('/travel/photo/lisbon'), 'V7 新图缺失时回退旧城市照');
  assert.ok(String(imgOf(hh.oneAttr('data-v5-book-card', 'f:grandma')).props.src).includes('friend-grandma'), 'companion 用朋友图');
  assert.ok(String(imgOf(hh.oneAttr('data-v5-book-card', 'o:ticket')).props.src).includes('object-ticket'), 'keepsake 用物件图');
  assert.ok(!text.includes('旧日') && !text.includes('旧邮册') && hh.byAttr('data-v5-old-album').length === 0 && hh.byAttr('data-v5-old-card').length === 0, '旧日/旧邮册不存在');
  assertClean(hh, '明信片册第 1 页');

  // 点第一张：album 单张正反（不再有展开小记/旧日）
  await hh.click(lis);
  let modal = hh.oneAttr('data-v5-overlay', 'postcard');
  assert.equal(modal.props['data-v5-pc-modal'], 'c:lisbon');
  assert.equal(modal.props['data-v5-pc-from-book'], '1');
  let pc = hh.one('tw-pc');
  assert.equal(pc.props['data-v5-postcard'], 'c:lisbon');
  assert.equal(pc.props['data-v5-pc-source'], 'album');
  assert.equal(pc.props['data-v5-album-card'], 'c:lisbon');
  assert.equal(pc.props['data-v5-kind'], 'city');
  assert.equal(pc.props['data-v5-rarity'], 'SR');
  assert.equal(pc.props['data-v5-copies'], '2');
  assert.equal(pc.props['data-v5-side'], 'front');
  text = hh.text();
  for (const phrase of ['里斯本', '篮子里的苹果我路上吃了。', '坡上的黄色电车', '复本 ×2', 'SR']) assert.ok(text.includes(phrase), 'album 单张正面：' + phrase);
  assert.equal(hh.byAttr('data-v5-action', 'postcard-more').length, 0, '不再有展开这趟小记');
  assert.ok(!text.includes('展开这趟小记') && !text.includes('收起小记') && !text.includes('小记'));
  await hh.click(hh.oneAttr('data-v5-action', 'postcard-flip'));
  assert.equal(hh.one('tw-pc').props['data-v5-side'], 'back');
  text = hh.text();
  for (const phrase of ['坡上的黄色电车', '篮子里的苹果我路上吃了。', '9月13日']) assert.ok(text.includes(phrase), 'album 单张背面：' + phrase);
  assert.equal(hh.byAttr('data-v5-back-away').length, 0, 'album 卡背面没有“在路上/寄自远方”');
  assert.equal(hh.byAttr('data-v5-action', 'postcard-more').length, 0);
  assertClean(hh, 'album 单张背面');
  await hh.click(hh.oneAttr('data-v5-action', 'close'));
  assert.equal(hh.oneAttr('data-v5-overlay', 'book').props['data-v5-book-page'], '0', '合上回原册页');
  assert.equal(hh.byAttr('data-v5-book-card').length, 4);

  // 第 2 页：夜色卡（升级 SSR、新标、夜色 class）+ 纽约城市卡（新=0）
  await hh.click(hh.oneAttr('data-v5-action', 'book-next'));
  assert.deepEqual(hh.byAttr('data-v5-book-card').map((n) => n.props['data-v5-album-card']), ['c:kyoto:night', 'c:newyork']);
  const night = hh.oneAttr('data-v5-book-card', 'c:kyoto:night');
  assert.equal(night.props['data-v5-variant'], 'night');
  assert.equal(night.props['data-v5-rarity'], 'SSR');
  assert.equal(night.props['data-v5-new'], '1');
  assert.equal(hh.byAttr('data-v5-new-badge', '1').length, 1, '新卡标「新」');
  assert.ok(clsOf(night).includes('tw-bk-night'), '夜色卡有夜色 class');
  assert.ok(String(imgOf(night).props.src).includes('postcard-kyoto'), '夜色卡用同城图');
  assert.equal(hh.byAttr('data-v5-kind-badge', 'night').length, 0, '夜色标用文字');
  assert.ok(hh.text().includes('夜色') && hh.text().includes('京都') && hh.text().includes('新'));
  assert.ok(hh.text().includes('第 5–6 张 / 共 6 张 · 2 / 2'));
  await hh.click(night);
  pc = hh.one('tw-pc');
  assert.equal(pc.props['data-v5-kind'], 'city');
  assert.equal(pc.props['data-v5-variant'], 'night');
  assert.ok(clsOf(pc).includes('tw-pc-night'), '单张夜色 class');
  assert.equal(hh.byAttr('data-v5-kind-mark', 'night').length, 1);
  assert.equal(hh.byAttr('data-v5-new-mark', '1').length, 1);
  assert.ok(!hh.text().includes('在路上'));
  assertClean(hh, '夜色明信片');
  await hh.click(hh.oneAttr('data-v5-action', 'close'));
  assert.equal(hh.oneAttr('data-v5-overlay', 'book').props['data-v5-book-page'], '1');
  hh.oneAttr('data-v5-overlay', 'book').props.onKeyDown({ key: 'ArrowLeft', preventDefault() {} });
  hh.paint();
  assert.equal(hh.oneAttr('data-v5-overlay', 'book').props['data-v5-book-page'], '0');
  await hh.click(hh.oneAttr('data-v5-action', 'close'));
  assert.equal(hh.stageProps().scene, 'room');
  assert.equal(hh.state.calls.length, 0, '翻册/看卡不发请求');
});

test('明信片册边界：album 空=空册页；1/4 张一页；5 张两页；无 album 字段时从 returns 容错（不出现旧卡）', async () => {
  const mk = (n) => Array.from({ length: n }, (_, i) => makeAlbumCard({ id: 'c:city' + i, cityId: 'city' + i, cityName: '城' + i, title: '去城' + i, note: '城' + i + '的短句。', at: T1 }));
  // 空 album
  const h0 = makeHarness({ phase: 'idle', secondLife: worldHome({ album: makeAlbum([]) }) }, null);
  h0.paint();
  await h0.click(h0.hot('desk'));
  let b = h0.oneAttr('data-v5-overlay', 'book');
  assert.equal(b.props['data-v5-book-total'], '1');
  assert.equal(b.props['data-v5-book-album-count'], '0');
  assert.equal(h0.byClass('tw-book-empty-page').length, 1);
  assert.ok(h0.text().includes('这本明信片册还空着') && h0.text().includes('已收录 0 张') && h0.text().includes('城市图鉴 0/100'));
  assert.equal(h0.byAttr('data-v5-book-card').length, 0);
  assert.equal(h0.oneAttr('data-v5-action', 'book-next').props.disabled, true);
  assertClean(h0, '空明信片册');

  // 1 / 4 / 5
  for (const [n, pages, pageOne] of [[1, '1', 1], [4, '1', 4], [5, '2', 4]]) {
    const hh = makeHarness({ phase: 'idle', secondLife: worldHome({ album: makeAlbum(mk(n)) }) }, null);
    hh.paint();
    await hh.click(hh.hot('desk'));
    b = hh.oneAttr('data-v5-overlay', 'book');
    assert.equal(b.props['data-v5-book-total'], pages, n + ' 张 → ' + pages + ' 页');
    assert.equal(hh.byAttr('data-v5-book-card').length, pageOne);
    if (n === 1) assert.ok(hh.byClass('tw-book-blank').length >= 1);
    if (n === 5) {
      await hh.click(hh.oneAttr('data-v5-action', 'book-next'));
      assert.equal(hh.byAttr('data-v5-book-card').length, 1);
      assert.equal(hh.oneAttr('data-v5-action', 'book-next').props.disabled, true);
      assert.ok(hh.text().includes('第 5–5 张 / 共 5 张 · 2 / 2'));
    } else {
      assert.equal(hh.oneAttr('data-v5-action', 'book-next').props.disabled, true);
    }
    assertClean(hh, 'album 边界 N=' + n);
  }

  // 无 album 字段：从 returns 兜底为城市主卡，不生成旧日/旧物/旧识
  const legacy = worldHome();
  delete legacy.album;
  const hl = makeHarness({ phase: 'idle', secondLife: legacy }, null);
  hl.paint();
  await hl.click(hl.hot('desk'));
  b = hl.oneAttr('data-v5-overlay', 'book');
  assert.equal(b.props['data-v5-book-total'], '1');
  assert.deepEqual(hl.byAttr('data-v5-book-card').map((n) => n.props['data-v5-album-card']), ['c:lisbon', 'c:capetown']);
  assert.equal(hl.byAttr('data-v5-old-album').length, 0);
  assert.equal(hl.byAttr('data-v5-old-card').length, 0);
  assert.ok(!hl.text().includes('旧日') && !hl.text().includes('旧邮册'));
  assertClean(hl, '无 album 容错');
});

test('相册「日记本」书签：落入统一日记本的对应手账趟次；便签/卡片/同壳跨页/关闭回册；无手账时落到日常页', async () => {
  const cards = [
    makeAlbumCard({ id: 'c:lisbon', cityId: 'lisbon', cityName: '里斯本', title: '坡上的黄色电车', note: '篮子里的苹果我路上吃了。', at: T2 }),
    makeAlbumCard({ id: 'f:grandma', kind: 'companion', friendId: 'grandma', cityName: '里斯本', title: '织毛衣的奶奶', note: '邻居', rarity: 'SR', at: T2 }),
    makeAlbumCard({ id: 'c:kyoto', cityId: 'kyoto', cityName: '京都', title: '纸门后的风铃', note: '风铃响了一下午。', at: T1 }),
  ];
  const older = {
    id: 'j:T1:kyoto', tripId: 'T1', at: T1, cityId: 'kyoto', cityName: '京都', title: '纸门后的风铃',
    lines: ['风铃响了一下午。', '买了很小的一个风铃。'], note: '下次想带个小提灯。',
    clue: '带上四叶护身符，主明信片也许会稀有一点。', ticket: { code: 'TKT-000002', route: '京都 · 第 1 次' },
    cardIds: ['c:kyoto'], copies: [], reply: '你上回写的「慢慢走」，我看到了。',
  };
  const newer = {
    id: 'j:T2:lisbon', tripId: 'T2', at: T2, cityId: 'lisbon', cityName: '里斯本', title: '坡上的黄色电车',
    lines: ['坡很陡，我走得很慢。', '海风把耳朵吹得凉凉的。'], note: '篮子里的苹果我路上吃了。',
    clue: '带小相机出门，好像会多留一张「随手拍」。', ticket: { code: 'TKT-000001', route: '里斯本 · 第 2 次' },
    cardIds: ['c:lisbon', 'f:grandma'], copies: ['c:lisbon'], userNote: '路上小心。',
  };
  const diary = {
    today: '2026-09-13', firstDay: '2026-09-12',
    entries: [{ day: '2026-09-12', style: 'log', source: 'template', text: '出门前写的一页。', at: T1 }],
  };
  const initial = worldHome({ album: makeAlbum(cards, { 'c:lisbon': 1 }), journal: { entries: [older, newer] } });
  const server = makeWorldServer(initial);
  const hh = makeHarness({ phase: 'idle', secondLife: initial, diary }, server.fn);
  hh.paint();
  await hh.click(hh.hot('desk'));
  await hh.click(hh.oneAttr('data-v5-action', 'open-journal'));
  const root = hh.one('tw-diary-veil');
  assert.equal(root.props['data-v5-diary-book'], '1', '相册书签打开同一本日记本');
  assert.equal(root.props['data-v5-overlay'], 'journal', '同一壳当前是手账内页');
  assert.equal(root.props['data-v5-diary-page-kind'], 'journal', '落到相册页对应的手账趟次');
  assert.equal(hh.byClass('tw-journal').length, 0, '不再另开旧整壳手账');
  assert.equal(hh.byAttr('data-v5-diary-book', '1').length, 1, '只有一本统一日记本');
  assert.equal(hh.byClass('tw7-veil-journal').length, 0, '没有独立手账 veil');
  assert.equal(hh.byClass('tw-diary-book').length, 1);
  assert.equal(hh.byClass('tw-diary-foot').length, 1, '手账页共用统一页脚');
  assert.equal(hh.byAttr('data-v5-journal-entry', 'j:T2:lisbon').length, 1, '落到相册页对应的最新那趟');
  let text = hh.text();
  for (const phrase of ['第 2 趟 · 里斯本', '出门写的 · 坡上的黄色电车', 'TKT-000001', '里斯本 · 第 2 次', '9月13日', '坡很陡，我走得很慢。', '海风把耳朵吹得凉凉的。', '篮子里的苹果我路上吃了。', '带小相机出门']) assert.ok(text.includes(phrase), '相册书签落到的手账页应出现：' + phrase);
  assert.equal(hh.byAttr('data-v5-journal-card').length, 2, '本趟卡片缩略 2 张');
  assert.deepEqual(hh.byAttr('data-v5-journal-card').map((n) => n.props['data-v5-journal-card']), ['c:lisbon', 'f:grandma']);
  assert.equal(hh.byAttr('data-v5-journal-card-copy', '1').length, 1, '复本标');
  assert.ok(text.includes('复本 1 张'));
  let ta = hh.oneAttr('data-v5-journal-note', '1');
  assert.equal(ta.props.value, '路上小心。');
  assert.equal(ta.props.maxLength, 60);
  assert.equal(hh.byAttr('data-v5-diary-journal-tab').length, 0, '不做篇章页签');
  assertClean(hh, '相册书签进入手账页');
  // 改便签并保存
  ta.props.onChange({ target: { value: '新便签：慢慢走，别赶路。' } });
  hh.paint();
  await hh.click(hh.oneAttr('data-v5-journal-save', '1'));
  const noteCall = hh.state.calls.find((c) => c.path === '/life/journal-note');
  assert.ok(noteCall, 'POST /life/journal-note');
  assert.deepEqual(noteCall.body, { entryId: 'j:T2:lisbon', text: '新便签：慢慢走，别赶路。' });
  assert.ok(hh.text().includes('贴上了'), '保存成功有短反馈: ' + hh.text().slice(-500));
  assert.equal(hh.state.st.secondLife.journal.entries.find((e) => e.id === 'j:T2:lisbon').userNote, '新便签：慢慢走，别赶路。');
  assertClean(hh, '相册书签手账保存后');
  // 手账卡片打开明信片；合上回原页
  await hh.click(hh.oneAttr('data-v5-journal-card', 'c:lisbon'));
  assert.equal(hh.byAttr('data-v5-overlay', 'postcard').length, 1);
  assert.ok(hh.text().includes('这趟寄回来的 · 合上回日记本'));
  await hh.click(hh.oneAttr('data-v5-action', 'close'));
  assert.equal(hh.byAttr('data-v5-journal-entry', 'j:T2:lisbon').length, 1, '合上明信片回原手账页');
  assert.equal(hh.oneAttr('data-v5-journal-note', '1').props.value, '新便签：慢慢走，别赶路。', '回手账后便签仍在');
  // 同壳往前翻：更早一趟 kyoto
  await hh.click(hh.oneAttr('data-v5-diary-prev', '1'));
  assert.equal(hh.byAttr('data-v5-journal-entry', 'j:T1:kyoto').length, 1, '同壳往前翻到更早一趟');
  text = hh.text();
  for (const phrase of ['TKT-000002', '京都 · 第 1 次', '风铃响了一下午。', '带上四叶护身符', '你上回写的「慢慢走」，我看到了。']) assert.ok(text.includes(phrase), '更早一趟应出现：' + phrase);
  assert.equal(hh.oneAttr('data-v5-journal-note', '1').props.value, '', '旧趟无便签');
  hh.oneAttr('data-v5-journal-note', '1').props.onChange({ target: { value: '' } });
  hh.paint();
  await hh.click(hh.oneAttr('data-v5-journal-save', '1'));
  assert.deepEqual(hh.state.calls.filter((c) => c.path === '/life/journal-note').slice(-1)[0].body, { entryId: 'j:T1:kyoto', text: '' });
  assert.equal(hh.state.st.secondLife.journal.entries.find((e) => e.id === 'j:T1:kyoto').userNote, undefined, '空文本清除 userNote');
  assert.ok(hh.text().includes('那张便签撕掉了'));
  // 从相册来：关闭日记本回相册原页
  await hh.click(hh.oneAttr('data-v5-action', 'close'));
  assert.equal(hh.byAttr('data-v5-overlay', 'book').length, 1, '关闭统一日记本回相册原页');
  assert.equal(hh.byAttr('data-v5-diary-book').length, 0);
  await hh.click(hh.oneAttr('data-v5-action', 'close'));
  assert.equal(hh.byAttr('data-v5-overlay').length, 0);

  // 没有任何手账：书签也回同一本日记的日常页，不再出现旧独立空手账
  const empty = worldHome({ journal: { entries: [] }, album: makeAlbum([makeAlbumCard({ id: 'c:kyoto', cityId: 'kyoto', cityName: '京都', title: '纸门后的风铃', at: T1 })]) });
  const he = makeHarness({ phase: 'idle', secondLife: empty, diary }, makeWorldServer(empty).fn);
  he.paint();
  await he.click(he.hot('desk'));
  await he.click(he.oneAttr('data-v5-action', 'open-journal'));
  assert.equal(he.byAttr('data-v5-diary-book', '1').length, 1, '没有手账也回到同一本日记');
  assert.equal(he.byClass('tw-diary-book').length, 1);
  assert.equal(he.byAttr('data-v5-journal-empty').length, 0, '不再出现旧独立空手账');
  assert.ok(he.text().includes('鲨猪的日记本'));
  assertClean(he, '相册书签无手账');
  await he.click(he.oneAttr('data-v5-action', 'close'));
  assert.equal(he.byAttr('data-v5-overlay', 'book').length, 1, '空手账书签关闭仍回相册');
  assert.equal(he.state.calls.length, 0, '只看不发请求');
});

test('三叶草小铺 + 行囊：garden shop 入口；钱包/三槽/商品/效果；买下→槽/扣款；取下全额退；余额不足/槽满禁用+提示；错误不发请求不扣；不碰 /bento', async () => {
  const initial = worldHome({ cloverWallet: 20, shop: { wallet: 20, items: makeShopItems(), pack: { bento: null, tool: null, charm: null } } });
  const server = makeWorldServer(initial);
  const hh = makeHarness({ phase: 'idle', secondLife: initial }, server.fn);
  hh.paint();
  await hh.click(hh.hot('door'));
  assert.equal(hh.stageProps().scene, 'garden');
  assert.equal(hh.byAttr('data-v5-wallet', '20').length, 1, '庭院显示三叶草钱包');
  await hh.click(hh.hot('shop'));
  let shop = hh.oneAttr('data-v5-overlay', 'shop');
  assert.equal(shop.props['data-v5-shop-wallet'], '20');
  assert.equal(hh.byAttr('data-v5-shop-slot').length, 3, '行囊三槽');
  assert.deepEqual(hh.byAttr('data-v5-shop-slot').map((n) => n.props['data-v5-shop-slot']), ['bento', 'tool', 'charm']);
  assert.equal(hh.byAttr('data-v5-shop-slot-item').filter((n) => n.props['data-v5-shop-slot-item']).length, 0);
  assert.equal(hh.byAttr('data-v5-shop-item').length, 5, '5 件商品');
  let text = hh.text();
  for (const phrase of ['三叶草小铺', '饭团便当', '丰盛便当', '小相机', '小提灯', '四叶护身符', '行粮', '随身物', '护身符', '走短一点', '多带一张「随手拍」']) assert.ok(text.includes(phrase), '小铺应出现：' + phrase);
  assert.ok(!text.includes('寄便当') && !text.includes('食堂'), '小铺不与食堂寄便当混淆');
  assert.equal(hh.byAttr('data-v5-shop-price', '5').length, 1);
  assert.equal(hh.byAttr('data-v5-shop-price', '14').length, 1);
  // 买饭团便当 5株
  await hh.click(hh.oneAttr('data-v5-shop-buy', 'bento_short'));
  let buyCall = hh.state.calls.find((c) => c.path === '/life/shop');
  assert.deepEqual(buyCall.body, { action: 'buy', id: 'bento_short' });
  assert.equal(hh.oneAttr('data-v5-overlay', 'shop').props['data-v5-shop-wallet'], '15');
  assert.equal(hh.oneAttr('data-v5-shop-slot', 'bento').props['data-v5-shop-slot-item'], 'bento_short');
  assert.ok(hh.text().includes('装进行囊：饭团便当'));
  assert.ok(hh.byClass('tw-is-owned').length === 1 || hh.text().includes('已装上'));
  // 槽满：再买丰盛便当禁用并提示先取下
  const longBtn = hh.oneAttr('data-v5-shop-buy', 'bento_long');
  assert.equal(longBtn.props.disabled, true, '槽满买下禁用');
  assert.ok(hh.text().includes('先取下'));
  assert.ok(hh.text().includes('先取下「行粮」里的东西'), '槽满优先提示先取下（不是余额不足）');
  // 取下退款
  await hh.click(hh.oneAttr('data-v5-shop-remove', 'bento'));
  const rmCall = hh.state.calls.filter((c) => c.path === '/life/shop').slice(-1)[0];
  assert.deepEqual(rmCall.body, { action: 'remove', slot: 'bento' });
  assert.equal(hh.oneAttr('data-v5-overlay', 'shop').props['data-v5-shop-wallet'], '20', '取下全额退款');
  assert.equal(hh.oneAttr('data-v5-shop-slot', 'bento').props['data-v5-shop-slot-item'], '');
  assert.ok(hh.text().includes('退回 5 株三叶草'));
  // 买相机 14 → 余 6；工具槽满买提灯禁用；取下相机退 14
  await hh.click(hh.oneAttr('data-v5-shop-buy', 'camera'));
  assert.equal(hh.oneAttr('data-v5-overlay', 'shop').props['data-v5-shop-wallet'], '6');
  assert.equal(hh.oneAttr('data-v5-shop-slot', 'tool').props['data-v5-shop-slot-item'], 'camera');
  assert.equal(hh.oneAttr('data-v5-shop-buy', 'lantern').props.disabled, true);
  await hh.click(hh.oneAttr('data-v5-shop-remove', 'tool'));
  assert.equal(hh.oneAttr('data-v5-overlay', 'shop').props['data-v5-shop-wallet'], '20');
  // 买护身符 16 → 余4；买提灯 12 余额不足禁用 + 提示还差 8
  await hh.click(hh.oneAttr('data-v5-shop-buy', 'charm'));
  assert.equal(hh.oneAttr('data-v5-overlay', 'shop').props['data-v5-shop-wallet'], '4');
  assert.equal(hh.oneAttr('data-v5-shop-slot', 'charm').props['data-v5-shop-slot-item'], 'charm');
  const lantBtn = hh.oneAttr('data-v5-shop-buy', 'lantern');
  assert.equal(lantBtn.props.disabled, true, '余额不足禁用');
  assert.ok(hh.text().includes('还差 8 株'));
  assertClean(hh, '小铺');
  // 仅 /life/shop；绝无 /bento、/feed
  assert.ok(hh.state.calls.every((c) => c.path === '/life/shop'), '小铺只走 /life/shop');
  assert.ok(!hh.state.calls.some((c) => /\/bento|\/feed/.test(c.path)));
  // 关闭回庭院；采三叶草只加钱包不加邮票
  await hh.click(hh.oneAttr('data-v5-action', 'close'));
  assert.equal(hh.byAttr('data-v5-overlay').length, 0);
  assert.equal(hh.stageProps().scene, 'garden');
  await hh.click(hh.hot('clover'));
  const cloverCall = hh.state.calls.find((c) => c.path === '/life/clover');
  assert.ok(cloverCall, '采集走 /life/clover');
  assert.equal(hh.byAttr('data-v5-wallet', '5').length, 1, '钱包 4→5');
  assert.ok(hh.text().includes('三叶草 +1，收进小钱包啦。'));
  assert.ok(!hh.text().includes('邮票'), '采三叶草不换邮票');
  assert.equal(hh.state.st.secondLife.capsules.stamps, 11, '邮票不因三叶草增加');

  // 余额不足：新档 3 株，饭团便当禁用 + 还差 2 株
  const poorInit = worldHome({ cloverWallet: 3, shop: { wallet: 3, items: makeShopItems(), pack: { bento: null, tool: null, charm: null } } });
  const hp = makeHarness({ phase: 'idle', secondLife: poorInit }, makeWorldServer(poorInit).fn);
  hp.paint();
  await hp.click(hp.hot('door'));
  await hp.click(hp.hot('shop'));
  const shortBtn = hp.oneAttr('data-v5-shop-buy', 'bento_short');
  assert.equal(shortBtn.props.disabled, true);
  assert.ok(hp.text().includes('还差 2 株'));
  assertClean(hp, '小铺余额不足');

  // 服务端错误：不扣款、不改槽，提示 no-clover
  const errInit = worldHome({ cloverWallet: 20, shop: { wallet: 20, items: makeShopItems(), pack: { bento: null, tool: null, charm: null } } });
  const errServer = makeWorldServer(errInit);
  const her = makeHarness({ phase: 'idle', secondLife: errInit }, errServer.fn);
  her.paint();
  await her.click(her.hot('door'));
  await her.click(her.hot('shop'));
  errServer.setFail('no-clover');
  await her.click(her.oneAttr('data-v5-shop-buy', 'bento_short'));
  assert.ok(her.text().includes('三叶草不够'));
  assert.equal(her.oneAttr('data-v5-overlay', 'shop').props['data-v5-shop-wallet'], '20', '失败不扣款');
  assert.equal(her.oneAttr('data-v5-shop-slot', 'bento').props['data-v5-shop-slot-item'], '', '失败不改槽');
  assertClean(her, '小铺错误');
});

// ═════════════════════════════ 6. 小生灵柜 ═════════════════════════════

test('小生灵柜：全目录（40/64 动态）三层木柜；已拥有彩色/未拥有剪影；点看大图/名字/怪癖/稀有度/×N；UP；无筛选/无进度条', async () => {
  const initial = worldHome();
  const hh = makeHarness({ phase: 'idle', secondLife: initial }, null);
  hh.paint();
  await hh.click(hh.hot('shelf'));
  const cab = hh.oneAttr('data-v5-overlay', 'cabinet');
  assert.ok(cab);
  assert.equal(hh.byAttr('data-v5-charm').length, makeCatalog().length, '柜子项数 = 后端目录长度（不写死 40）');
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
  assert.equal(hh.byAttr('data-v5-bond', '1').length, 4, '3 只 1 份的柜格 + 糖霜云详情 → 初见');
  assert.equal(hh.byAttr('data-v5-bond-name', '初见').length, 1);
  assert.ok(hh.text().includes('初见') && hh.text().includes('再 1 份升「熟悉」'), '展示当前阶与下一阶所需');
  // 点已拥有的 SR，×2 的 R
  await hh.click(hh.oneAttr('data-v5-charm', 'shell_radio'));
  assert.ok(hh.text().includes('贝壳收音机') && hh.text().includes('贴着耳朵能听见海'));
  await hh.click(hh.oneAttr('data-v5-charm', 'stamp'));
  assert.ok(hh.text().includes('小邮票') && hh.text().includes('已拥有 ×2'));
  assert.equal(hh.byAttr('data-v5-bond-name', '熟悉').length, 1, '小邮票 2 份 → 熟悉');
  assert.ok(hh.text().includes('再 2 份升「旅伴」'), '下一阶所需份数');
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

test('三阶羁绊：1 份初见 / 2–3 份熟悉 / ≥4 份旅伴；小生灵柜与扭蛋重复结果展示「已满阶」，不返邮票', async () => {
  const initial = worldHome({ owned: { cloud: 4, stamp: 2, tea_time: 1, shell_radio: 1 } });
  const hh = makeHarness({ phase: 'idle', secondLife: initial }, null);
  hh.paint();
  await hh.click(hh.hot('shelf'));
  assert.equal(hh.oneAttr('data-v5-charm', 'cloud').props['data-v5-bond'], '3', '4 份 → 旅伴');
  await hh.click(hh.oneAttr('data-v5-charm', 'cloud'));
  let text = hh.text();
  for (const phrase of ['糖霜云', '旅伴', '已满阶', '已拥有 ×4']) assert.ok(text.includes(phrase), '满阶详情：' + phrase);
  assert.equal(hh.oneAttr('data-v5-charm-view', 'cloud').props['data-v5-charm-view'], 'cloud');
  assert.equal(hh.byAttr('data-v5-bond', '3').length >= 2, true);
  await hh.click(hh.oneAttr('data-v5-charm', 'stamp'));
  assert.ok(hh.text().includes('熟悉') && hh.text().includes('再 2 份升「旅伴」'));
  await hh.click(hh.oneAttr('data-v5-action', 'close'));

  // 扭蛋重复（已有 4 份）→ 第 5 份：已满阶，不返邮票
  const server = makeWorldServer(initial, { results: [{ charmId: 'cloud', rarity: 'SSR', isNew: false, dupStamps: 0, featured: true }] });
  const hg = makeHarness({ phase: 'idle', secondLife: initial }, server.fn);
  hg.paint();
  await openMachine(hg);
  await hg.click(hg.oneAttr('data-v5-action', 'coin-1'));
  await hg.click(hg.oneAttr('data-v5-action', 'crank'));
  await hg.click(hg.oneAttr('data-v5-capsule', '0'));
  text = hg.text();
  for (const phrase of ['糖霜云', '已满阶', '旅伴', '这一轮收好啦，羁绊都记下了']) assert.ok(text.includes(phrase), '满阶重复结果：' + phrase);
  assert.equal(hg.oneAttr('data-v5-capsule', '0').props['data-v5-bond'], '3');
  assert.equal(hg.oneAttr('data-v5-capsule', '0').props['data-v5-copies'], '5');
  assert.ok(!text.includes('重复 →') && !text.includes('重复换回') && !text.includes('+10 邮票'), '不再返邮票');
  assert.equal(server.sl.gacha.stamps, 10, '11 - 1；重复不返票');
  assert.equal(hg.oneAttr('data-v5-overlay', 'capsule').props['data-v5-stamps'], '10');
  assertClean(hg, '满阶重复扭蛋');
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

test('扭蛋机·十颗：拖票币卷进投币口→拖摇柄→10 颗胶囊→逐个开/全部打开→NEW/重复→羁绊 +1（不返邮票）；再摇重新请求 count=10', async () => {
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
  for (const phrase of ['糖霜云', 'SSR', '本期 UP', '羁绊 +1', '熟悉（第 2 份）']) assert.ok(text.includes(phrase), '已开结果应出现：' + phrase);
  assert.equal(hh.oneAttr('data-v5-overlay', 'capsule').props['data-v5-bond'], undefined);
  const cloudCap = hh.oneAttr('data-v5-capsule', '0');
  assert.equal(cloudCap.props['data-v5-bond'], '2', '重复一次：糖霜云 2 份 → 熟悉（阶 2）');
  assert.equal(cloudCap.props['data-v5-copies'], '2');
  assertClean(hh, '十连逐开');
  await hh.click(hh.oneAttr('data-v5-action', 'open-all'));
  assert.equal(hh.byAttr('data-v5-capsule').filter((n) => n.props['data-v5-opened'] === '1').length, 10, '全部打开');
  assert.equal(hh.oneAttr('data-v5-overlay', 'capsule').props['data-v5-phase'], 'done');
  assert.equal(hh.byAttr('data-v5-action', 'open-all').length, 0);
  text = hh.text();
  for (const phrase of ['月光猫', '打鼾茶壶', '小邮票', '羁绊 +1', '熟悉（第 3 份）', 'NEW', '这一轮收好啦，羁绊都记下了']) assert.ok(text.includes(phrase), '十颗全开应出现：' + phrase);
  assert.ok(!text.includes('重复换回') && !text.includes('重复 →'), 'V6 重复不返邮票、不出现旧文案');
  assert.equal(server.sl.gacha.stamps, 20, '30 - 10 = 20；重复不返邮票');
  assert.equal(hh.oneAttr('data-v5-overlay', 'capsule').props['data-v5-stamps'], '20');
  assert.equal(hh.oneAttr('data-v5-capsule', '5').props['data-v5-bond'], '2', '小邮票 3 份 → 熟悉');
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

test('三叶草：garden 点 clove→POST /life/clover→clovers-1、cloverWallet+1（不加邮票）、叶片反馈；无则短句不请求；无 clover 热点时也安全', async () => {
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
  assert.equal(server.sl.cloverWallet, 5, '采一株钱包 +1（4→5）');
  assert.equal(server.sl.gacha.stamps, 11, '采三叶草不再加邮票');
  assert.equal(hh.stageProps().clovers, 2, '状态同步到舞台');
  assert.equal(hh.one('tw-root').props['data-v5-shell-clovers'], '2');
  assert.equal(hh.one('tw-root').props['data-v5-shell-wallet'], '5', '钱包同步');
  assert.equal(hh.one('tw-root').props['data-v5-shell-stamps'], '11', '邮票不变');
  assert.equal(hh.byAttr('data-v5-wallet', '5').length, 1, '庭院钱包数字刷新');
  assert.equal(hh.byAttr('data-v5-leaf').length, 1, '叶片飞起反馈');
  assert.ok(hh.text().includes('三叶草 +1，收进小钱包啦。'));
  assert.ok(!hh.text().includes('邮票'));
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
  assert.equal(as.sl.cloverWallet, 5, 'away 时也可采，钱包 +1');
  assert.equal(as.sl.gacha.stamps, 11, 'away 采草不加邮票');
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
  // 迁移后的真实形状：gacha.stamps=11 + capsules.stamps=11、capsules 空、旧 gacha 数据保留但不展示、clovers=3
  const migrated = worldHome({ stamps: 11, owned: { cloud: 0, tea_time: 0, shell_radio: 0, stamp: 0 } });
  const hh = makeHarness({ phase: 'idle', secondLife: migrated }, null);
  hh.paint();
  assert.equal(hh.one('tw-root').props['data-v5-shell-stamps'], '11', '邮票罐读 capsules/gacha 共享票罐');
  assert.equal(hh.one('tw-root').props['data-v5-shell-clovers'], '3');
  await hh.click(hh.hot('desk'));
  assert.equal(hh.oneAttr('data-v5-overlay', 'book').props['data-v5-book-total'], '1', 'album.cards 2 张城市卡 / 1 页');
  assert.equal(hh.byClass('tw-old-card').length, 0, '旧邮册格页已删');
  assert.equal(hh.byAttr('data-v5-old-album').length, 0);
  assert.equal(hh.byAttr('data-v5-album-card').length, 2, '册子用 album.cards（2 城市主卡）');
  assert.ok(!hh.text().includes('旧日') && !hh.text().includes('旧邮册'), '旧 gacha 数据不展示旧日卡');
  await hh.click(hh.oneAttr('data-v5-action', 'close'));
  await hh.click(hh.hot('shelf'));
  assert.equal(hh.byAttr('data-v5-charm').length, makeCatalog().length, 'capsules 空也有全目录柜子（动态）');
  assert.equal(hh.byAttr('data-v5-charm-owned', '0').length, 1, '未拥有详情显示 0');
  assert.equal(hh.byAttr('data-v5-charm').filter((n) => n.props['data-v5-owned'] === '1').length, 0, '空 capsules 时柜子全为剪影');
});

test('目录动态 64：后端 64 只（SSR 16 / SR 24 / R 24）不被截断；不在 40 兜底里的新 id 也能开详情', async () => {
  const cat = makeCatalog().concat(Array.from({ length: 24 }, (_, i) => ({
    id: 's2_' + i, name: '旅装新客' + i, rarity: i < 8 ? 'SSR' : (i < 16 ? 'SR' : 'R'),
    quip: '新系列的小家伙', image: API_BASE + '/life/art/charm-s2_' + i + '.png',
  })));
  const initial = worldHome({ catalog: cat });
  const hh = makeHarness({ phase: 'idle', secondLife: initial }, null);
  hh.paint();
  await hh.click(hh.hot('shelf'));
  assert.equal(hh.byAttr('data-v5-charm').length, 64, '64 项目录全进柜子（TW_CHARM_ROWS 兜底不截断后端目录）');
  assert.equal(hh.byAttr('data-v5-charm').filter((n) => n.props['data-v5-owned'] === '0').length, 60, '默认 owned 4 只 + 60 只未拥有');
  await hh.click(hh.oneAttr('data-v5-charm', 's2_0'));
  assert.equal(hh.oneAttr('data-v5-charm-view', 's2_0').props['data-v5-charm-view'], 's2_0', '新 id 可以选中看详情');
  assert.equal(hh.oneAttr('data-v5-charm-view', 's2_0').props['data-v5-rarity'], 'SSR');
  assert.ok(hh.text().includes('？？？') || hh.text().includes('还没遇见'), '未拥有的新 id 只显示剪影/占位，不崩');
});

// ═════════════════════════════ 10b. V5.2 日记本（日记归家） ═════════════════════════════

test('日常日记：room 高亮日记本 → 在家打开日记本（复用 DiaryPage，默认昨天/旧条目/懒生成/空页/边界/翻页）；关闭/ESC/遮罩回场景；书桌仍是明信片册', async () => {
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
  for (const phrase of ['鲨猪的日记本', '那天它说', '09/13', '今天在窗边看了一下午的云。', '傍晚把三叶草收好了。', '一句也算数']) {
    assert.ok(text.includes(phrase), '日记本应出现：' + phrase + ' 实际：' + text.slice(0, 260));
  }
  assert.ok(!text.includes('鲨猪本猪') && hh.byAttr('data-v5-diary-bongo', '1').length === 0, '左下角鲨猪功能已删');
  assert.ok(!text.includes('它带回来的手账'), '在家打开的是日常日记，不是手账页');
  assert.equal(hh.byAttr('data-v5-diary-journal-tab').length, 0, '不做篇章页签');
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
  assert.ok(hh.text().includes('09/10') && hh.text().includes('没写。问就是嘴懒。'));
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

test('统一日记本（在家）：日常日记与旅行手账按时间排在同一本，箭头直接跨页；无额外按钮/页签', async () => {
  const diary = {
    today: '2026-09-14', firstDay: '2026-09-10',
    entries: [
      { day: '2026-09-13', style: 'log', source: 'template', text: '昨天在家写的。', at: T2 },
      { day: '2026-09-12', style: 'soft', source: 'template', text: '出门前写的一页。', at: T2 },
      { day: '2026-09-11', style: 'one', source: 'template', text: '更早的一页。', at: T2 },
    ],
  };
  const entry = {
    id: 'j:T1:lisbon', tripId: 'r1', at: T1, cityId: 'lisbon', cityName: '里斯本', title: '坡上的黄色电车',
    lines: ['坡很陡，我走得很慢。'], note: '篮子里的苹果我路上吃了。', clue: '带小相机出门',
    ticket: { code: 'TKT-000001', route: '里斯本 · 第 1 次' }, cardIds: [], copies: [],
  };
  const st = worldHome({ journal: { entries: [entry] } });
  const hh = makeHarness({ phase: 'idle', secondLife: st, diary }, null);
  hh.paint();
  assert.equal(hh.byAttr('data-v5-diary-journal-entry').length, 0, '没有额外日记手账按钮');
  assert.equal(hh.byAttr('data-v5-diary-journal-tab').length, 0, '没有篇章页签');
  await hh.click(hh.hot('diary'));
  assert.equal(hh.oneAttr('data-v5-overlay', 'diary').props['data-v5-diary-book'], '1', '统一日记本默认最新一页：日常日记');
  assert.equal(hh.byClass('spg-diary-page').length, 1);
  assert.ok(hh.text().includes('鲨猪的日记本') && hh.text().includes('昨天在家写的。'));
  assert.equal(hh.byAttr('data-v5-diary-backtip', '1').length, 0, '不再显示「往左翻/前一页」类翻页提示');
  // V8 焕新：同一本皮革活页簿的封面/活页环/丝带/纸纹/光晕/翻页光扫/蜡封；日常与手账同一套。
  assert.equal(hh.byClass('tw-diary-page').length, 1, '内页');
  assert.equal(hh.byClass('tw-diary-rings').length, 1, '黄铜活页环');
  assert.equal(hh.byClass('tw-diary-rings')[0].children.filter((n) => n && n.__host).length, 5, '5 枚活页环');
  assert.equal(hh.byClass('tw-diary-ribbon').length, 1, '红色书签丝带');
  assert.equal(hh.byClass('tw-diary-grain').length, 1, '纸纹颗粒层');
  assert.equal(hh.byClass('tw-diary-glow').length, 1, '暖灯呼吸光晕层');
  assert.equal(hh.byClass('tw-diary-flip').length, 1, '翻页光扫层');
  assert.equal(hh.byClass('tw-diary-dust').length, 1, '浮尘粒子层');
  assert.ok(hh.text().includes('鲨猪的日记本') && hh.text().includes('在家写的') && hh.text().includes('共 5 页'), '日常篇同一套页头/页脚');
  assert.equal(hh.byAttr('data-v5-overlay').length, 1, '只有一本日记');
  assert.equal(hh.byClass('tw-diary-head').length, 1, '统一页眉');
  assert.equal(hh.byClass('tw-diary-foot').length, 1, '统一页脚');
  assert.equal(hh.byAttr('data-v5-diary-prev').length, 1, '统一上一页按钮');
  assert.equal(hh.byAttr('data-v5-diary-next').length, 1, '统一下一页按钮');
  assert.equal(hh.byClass('tw-diary-sound').length, 1, '统一声音键');
  assert.equal(hh.byClass('tw-diary-x').length, 1, '统一关闭键');
  await hh.click(hh.oneAttr('data-v5-diary-sound-btn', 'on'));
  assert.equal(hh.localStorage['tw-sfx'], 'off', '统一声音键写 tw-sfx');
  assert.equal(hh.byClass('tw-diary-sound').length, 1, '关声后声音键仍在原位');
  await hh.click(hh.oneAttr('data-v5-diary-sound-btn', 'off'));
  assert.equal(hh.localStorage['tw-sfx'], 'on', '再点恢复');
  const flip1 = hh.one('tw-diary-flip').props['data-v5-diary-flip'];
  assert.ok(flip1, '翻页光扫按日期重挂');

  // 往前翻 → 直接跨进旅行手账页（同一本、不换入口、无页签）
    await hh.click(hh.oneAttr('data-v5-diary-prev', '1'));
  assert.equal(hh.oneAttr('data-v5-overlay', 'journal').props['data-v5-journal-book'], '1', '箭头直接翻到手账页');
  assert.equal(hh.byClass('spg-diary-page').length, 0);
  assert.ok(hh.text().includes('第 1 趟 · 里斯本') && hh.text().includes('TKT-000001'), '手账内容在日记时间线里');
  assert.equal(hh.byClass('tw-diary-book').length, 1, '书壳没有换：仍是同一本');
  assert.equal(hh.byClass('tw-diary-head').length, 1, '页眉同一位置');
  assert.equal(hh.byClass('tw-diary-foot').length, 1, '页脚同一位置');
  assert.equal(hh.byAttr('data-v5-diary-prev').length, 1, '上一页按钮同一位置');
  assert.equal(hh.byAttr('data-v5-diary-next').length, 1, '下一页按钮同一位置');
  assert.equal(hh.byClass('tw-diary-sound').length, 1, '声音键同一位置');
  assert.equal(hh.byClass('tw-diary-x').length, 1, '关闭键同一位置');
  assert.equal(hh.byClass('tw-journal-embed').length, 1, '只换内页内容，不换整本外壳');

  // 从手账页继续往前 → 更早的日常日记；再往后 → 手账 → 最新日常页
  await hh.click(hh.oneAttr('data-v5-diary-prev', '1'));
  assert.equal(hh.oneAttr('data-v5-overlay', 'diary').props['data-v5-diary-book'], '1', '手账页往前翻回日常日记');
  assert.ok(hh.text().includes('09/12') && hh.text().includes('出门前写的一页。'));
  assert.equal(hh.byAttr('data-v5-diary-backtip', '1').length, 0, '翻到日常页也没有翻页提示');
  assert.notEqual(hh.one('tw-diary-flip').props['data-v5-diary-flip'], flip1, '换一天会重播翻页光扫');
  await hh.click(hh.oneAttr('data-v5-diary-next', '1'));
  assert.equal(hh.oneAttr('data-v5-overlay', 'journal').props['data-v5-journal-book'], '1', '日常页往后翻回手账页');
  await hh.click(hh.oneAttr('data-v5-diary-next', '1'));
  assert.equal(hh.oneAttr('data-v5-overlay', 'diary').props['data-v5-diary-book'], '1');
  assert.ok(hh.text().includes('09/13') && hh.text().includes('昨天在家写的。'));
  assert.equal(hh.state.calls.length, 0, '翻统一日记本不发 act');
  assertClean(hh, '统一日记本在家');
  await hh.click(hh.oneAttr('data-v5-action', 'close'));
  assert.equal(hh.byAttr('data-v5-overlay').length, 0);
});

test('统一日记本（away）：出门在外也能翻到在家的日常日记，旅行手账也在同一本时间线里', async () => {
  const diary = {
    today: '2026-09-14', firstDay: '2026-09-10',
    entries: [
      { day: '2026-09-13', style: 'log', source: 'template', text: '昨天在家写的。', at: T2 },
      { day: '2026-09-12', style: 'soft', source: 'template', text: '出门前写的一页。', at: T2 },
    ],
  };
  const entry = {
    id: 'j:T1:lisbon', tripId: 'r1', at: T1, cityId: 'lisbon', cityName: '里斯本', title: '坡上的黄色电车',
    lines: ['坡很陡，我走得很慢。'], note: '篮子里的苹果我路上吃了。', clue: '带小相机出门',
    ticket: { code: 'TKT-000001', route: '里斯本 · 第 1 次' }, cardIds: [], copies: [],
  };
  const st = worldAway({ journal: { entries: [entry] } });
  const hh = makeHarness({ phase: 'idle', secondLife: st, diary }, null);
  hh.paint();
  assert.equal(hh.stageProps().away, true);
  assert.equal(hh.byAttr('data-v5-diary-journal-entry').length, 0);
  await hh.click(hh.hot('diary'));
  assert.equal(hh.oneAttr('data-v5-overlay', 'diary').props['data-v5-diary-book'], '1', 'away 默认仍是最新的日常日记');
  assert.ok(hh.text().includes('昨天在家写的。'), 'away 不把在家写的日记藏掉');
  assert.ok(!hh.text().includes('它正在路上'), 'away 不再只给手账/在途页');

  await hh.click(hh.oneAttr('data-v5-diary-prev', '1'));
  assert.equal(hh.oneAttr('data-v5-overlay', 'journal').props['data-v5-journal-book'], '1', '同一本里往前的旅行手账页');
  assert.ok(hh.text().includes('TKT-000001') && hh.text().includes('第 1 趟 · 里斯本'));
  await hh.click(hh.oneAttr('data-v5-diary-prev', '1'));
  assert.equal(hh.oneAttr('data-v5-overlay', 'diary').props['data-v5-diary-book'], '1');
  assert.ok(hh.text().includes('09/12') && hh.text().includes('出门前写的一页。'));
  assert.equal(hh.stageProps().away, true, '仍是 away，但能看全部日记');
  assert.equal(hh.state.calls.length, 0);
  assertClean(hh, '统一日记本 away');
  await hh.click(hh.oneAttr('data-v5-action', 'close'));
  assert.equal(hh.byAttr('data-v5-overlay').length, 0);
});

test('统一日记本：手账页的卡片打开明信片，合上回原手账页（不丢时间线位置）', async () => {
  const diary = {
    today: '2026-09-14', firstDay: '2026-09-10',
    entries: [{ day: '2026-09-13', style: 'log', source: 'template', text: '昨天在家写的。', at: T2 }],
  };
  const entry = {
    id: 'j:T1:lisbon', tripId: 'r1', at: T1, cityId: 'lisbon', cityName: '里斯本', title: '坡上的黄色电车',
    lines: ['坡很陡，我走得很慢。'], note: '篮子里的苹果我路上吃了。', clue: '带小相机出门',
    ticket: { code: 'TKT-000001', route: '里斯本 · 第 1 次' }, cardIds: ['c:lisbon'], copies: [],
  };
  const st = worldHome({
    album: makeAlbum([makeAlbumCard({ id: 'c:lisbon', cityId: 'lisbon', cityName: '里斯本', title: '坡上的黄色电车' })]),
    journal: { entries: [entry] },
  });
  const hh = makeHarness({ phase: 'idle', secondLife: st, diary }, null);
  hh.paint();
  await hh.click(hh.hot('diary'));
  await hh.click(hh.oneAttr('data-v5-diary-prev', '1'));
  assert.equal(hh.byAttr('data-v5-overlay', 'journal').length, 1, '先翻到手账页');
  assert.equal(hh.byClass('tw-diary-foot').length, 1, '手账页也在同一个书壳里');
  assert.equal(hh.byClass('tw-journal-embed').length, 1, '只换内页');
  await hh.click(hh.oneAttr('data-v5-journal-card', 'c:lisbon'));
  assert.equal(hh.byAttr('data-v5-overlay', 'postcard').length, 1, '手账卡片照样能打开明信片');
  assert.ok(hh.text().includes('这趟寄回来的 · 合上回日记本'));
  await hh.click(hh.byAttr('data-v5-action', 'close').find((n) => n.props['data-v5-action'] === 'close'));
  assert.equal(hh.byAttr('data-v5-overlay', 'journal').length, 1, '合上明信片回原手账页');
  assert.ok(hh.text().includes('TKT-000001') && hh.text().includes('第 1 趟 · 里斯本'), '时间线位置没丢');
  assert.equal(hh.byClass('tw-diary-foot').length, 1, '回原手账页后仍是同一页脚');
  await hh.click(hh.oneAttr('data-v5-diary-prev', '1'));
  assert.equal(hh.byAttr('data-v5-overlay', 'diary').length, 1, '还能继续往前翻回日常日记');
  assert.equal(hh.byAttr('data-v5-overlay').length, 1);
});

test('日常日记：心情由鲨猪自己按风格/内容标好，不可点选；左下角鲨猪与兑换券/翻页提示都不再渲染', async () => {
  const diary = {
    today: '2026-09-14', firstDay: '2026-09-10',
    entries: [
      { day: '2026-09-13', style: 'sleepy', mood: 'sleepy', source: 'template', text: '我熬到 19:38。不写了，再写我就要趴在纸上睡着了。', at: T2 },
      { day: '2026-09-12', style: 'one', mood: 'calm', source: 'template', text: '我数着你来了 38 次。', at: T2 },
      { day: '2026-09-11', style: 'log', mood: 'snack', source: 'template', text: '中午在食堂吃了烤玉米，啃得满脸都是。', at: T2 },
      { day: '2026-09-10', style: 'log', mood: 'calm', source: 'template', text: '今天在窗边看了一下午的云。', at: T2 },
    ],
  };
  const hh = makeHarness({ phase: 'idle', secondLife: worldHome({ journal: { entries: [] } }), diary }, null);
  hh.paint();
  await hh.click(hh.hot('diary'));
  assert.equal(hh.byAttr('data-v5-diary-mood').length, 0, '不再有让人点选的心情按钮');
  assert.equal(hh.byClass('spg-diary-moodbar').length, 0, '不再有心情选择条');
  assert.equal(hh.byAttr('data-v5-diary-mood-stamp', 'sleepy').length, 1, 'entry.mood=sleepy → 鲨猪自己标「困困」');
  assert.ok(hh.text().includes('鲨猪自己标的心情') && hh.text().includes('困困'), '心情章是展示出来的，不是选项');
  assert.equal(hh.byClass('spg-diary-weekday').length, 7, '本周七天集章位');
  const onDays = hh.byClass('spg-diary-weekday-on').map((el) => el.props['data-v5-diary-week-day']).sort();
  assert.deepEqual(onDays, ['2026-09-10', '2026-09-11', '2026-09-12', '2026-09-13'], '周章只按有日记的日期点亮：四天');
  assert.ok(hh.text().includes('🍙') && hh.text().includes('😴'), '周章用鲨猪自己写出来的心情：馋了/困困');
  assert.equal(hh.localStorage['sharkpig-games:diary-mood-v1'], undefined, '不再往 localStorage 写用户选的心情');
  assert.equal(hh.byAttr('data-v5-diary-bongo', '1').length, 0, '左下角鲨猪功能已删');
  assert.equal(hh.byClass('spg-diary-bongo-btn').length, 0);
  assert.ok(!hh.text().includes('鲨猪本猪') && !hh.text().includes('别戳了，痒。') && !hh.text().includes('戳我换一句'));
  assert.equal(hh.byAttr('data-v5-diary-coupon', '1').length, 0, '不再有没实际用途的兑换券');
  assert.ok(!hh.text().includes('兑换券') && !hh.text().includes('凭券找鲨猪换'));
  assert.equal(hh.byAttr('data-v5-diary-backtip', '1').length, 0, '不再有往左翻提示');
  // 重开仍是同一枚（由日记自己算，不依赖本地选择）
  await hh.click(hh.oneAttr('data-v5-action', 'close'));
  await hh.click(hh.hot('diary'));
  assert.equal(hh.byAttr('data-v5-diary-mood-stamp', 'sleepy').length, 1, '重开仍由同一篇日记算出「困困」');
  assert.equal(hh.byClass('spg-diary-weekday-on').length, 4, '重开周章仍只亮有日记的四天');
  // 翻到单句页：一句也算数 + 大题字；one 风格 + 无吃/困词 → 发呆
  await hh.click(hh.oneAttr('data-v5-diary-prev', '1'));
  assert.ok(hh.text().includes('09/12') && hh.text().includes('我数着你来了 38 次。'));
  assert.equal(hh.byClass('spg-diary-short').length, 1, '单句页启用大题字');
  assert.ok(hh.text().includes('一句也算数'));
  assert.equal(hh.byAttr('data-v5-diary-mood-stamp', 'calm').length, 1, 'entry.mood=calm → 发呆');
  assert.equal(hh.byAttr('data-v5-diary-award', '1').length, 1);
  assert.equal(hh.byClass('spg-diary-bongo').length, 0, '单句页也没有鲨猪按钮');
  // 再往前：log 里写到烤玉米 → 馋了；写到看云 → 发呆
  await hh.click(hh.oneAttr('data-v5-diary-prev', '1'));
  assert.equal(hh.byAttr('data-v5-diary-mood-stamp', 'snack').length, 1, 'entry.mood=snack（style=log）→ 馋了');
  await hh.click(hh.oneAttr('data-v5-diary-prev', '1'));
  assert.equal(hh.byAttr('data-v5-diary-mood-stamp', 'calm').length, 1, 'entry.mood=calm → 发呆');
  assertClean(hh, '日常日记自动心情');
});

test('结构守卫：心情没有选择/落盘入口，鲨猪与旧手账贴纸不再渲染', () => {
  assert.ok(SRC_82.includes('diaryMoodOfEntry') && SRC_82.includes('鲨猪自己标的心情'), '心情由日记自身推导并展示');
  assert.ok(!SRC_82.includes('diaryMoodWrite') && !SRC_82.includes('sharkpig-games:diary-mood-v1') && !SRC_82.includes('setBongoPoke'), '没有用户选心情/戳猪的入口');
  assert.ok(!SRC_89E.includes("add('sticker', 'leaf'") && !SRC_89E.includes('data-v5-journal-bongo'), '手账左下角鲨猪贴纸已从自动拼贴与渲染中删除');
  assert.ok(SRC_89E.includes("tw7Str(it.ref) === 'leaf'"), '旧存档里的 leaf 贴纸读取时被过滤');
});

test('自动心情反例：真实模板里的 面板/外面/天气 不会被误标成馋了、困困或气鼓鼓', async () => {
  const diary = {
    today: '2026-09-14', firstDay: '2026-09-11',
    entries: [
      { day: '2026-09-13', style: 'log', source: 'template', text: '我数着你来了 3 次。我趴着没动，其实一直在偷看你翻面板。', at: T2 },
      { day: '2026-09-12', style: 'self', source: 'template', text: '我趴在门口听了会儿墙角。外面没动静，我就跟自己的尾巴玩了一会儿，输了。', at: T2 },
      { day: '2026-09-11', style: 'log', source: 'template', text: '今天天气不错，风也刚刚好。', at: T2 },
    ],
  };
  const hh = makeHarness({ phase: 'idle', secondLife: worldHome({ journal: { entries: [] } }), diary }, null);
  hh.paint();
  await hh.click(hh.hot('diary'));
  assert.equal(hh.byAttr('data-v5-diary-mood-stamp', 'snack').length, 0, '面板 ≠ 馋了');
  assert.equal(hh.byAttr('data-v5-diary-mood-stamp', 'sunny').length, 1, '趴着没动/翻面板 → 元气兜底');
  await hh.click(hh.oneAttr('data-v5-diary-prev', '1'));
  assert.equal(hh.byAttr('data-v5-diary-mood-stamp', 'snack').length, 0, '外面 ≠ 馋了');
  assert.equal(hh.byAttr('data-v5-diary-mood-stamp', 'sleepy').length, 0, '趴在门口 ≠ 困困');
  assert.equal(hh.byAttr('data-v5-diary-mood-stamp', 'sunny').length, 1, 'self_wait → 元气兜底');
  await hh.click(hh.oneAttr('data-v5-diary-prev', '1'));
  assert.equal(hh.byAttr('data-v5-diary-mood-stamp', 'grumpy').length, 0, '天气 ≠ 气鼓鼓');
  assert.equal(hh.byAttr('data-v5-diary-mood-stamp', 'sunny').length, 1, '天气不错 → 元气兜底');
});

// ═════════════════════════════ 11. 全量 class 覆盖 ═════════════════════════════

test('CSS 覆盖：所有渲染过的 tw- class 都在 30+31+34(+V7 37b/37c) 的 PANEL_CSS 里有规则；关键动画存在', () => {
  const css = vm.runInNewContext(SRC_30 + '\n' + SRC_31 + '\n' + SRC_34 + '\n' + SRC_35 + '\n' + SRC_37B + '\n' + SRC_37C + '\n;PANEL_CSS;', { console }, { filename: 'css-combined-v5' });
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
  assert.ok(css.includes('.tw-diary-page{') && css.includes('.tw-diary-rings{') && css.includes('.tw-diary-ribbon{') && css.includes('.tw-diary-flip{') && css.includes('.tw-diary-dust{'), 'V8 日记本：皮革内页/黄铜活页环/丝带/翻页光扫/浮尘样式存在');
  assert.ok(css.includes('@keyframes tw-diary-book-in') && css.includes('@keyframes tw-diary-ink') && css.includes('@keyframes tw-diary-leaf') && css.includes('@keyframes tw-diary-stamp') && css.includes('@keyframes tw-diary-mote') && css.includes('@keyframes tw-diary-ribbon'), 'V8 日记本动效：落本/墨迹显现/翻页光扫/红章落印/浮尘/丝带');
  assert.ok(css.includes('.tw-diary-sheet .spg-diary-paper:before') && css.includes('.tw-diary-kicker:before') && css.includes('.tw-diary-seal:before'), '纸胶带/小羽毛/蜡封内圈细节存在');
  assert.ok(css.includes('@media (prefers-reduced-motion: reduce)') && css.includes('.tw-diary-dust{display:none}') && css.includes('.tw-diary-flip{display:none}'), 'V8 日记本特效有 reduced-motion 降级');
  assert.ok(css.includes('.tw-book-tabs{') && css.includes('.tw-bk-rar{') && css.includes('.tw-bk-nightveil{') && css.includes('.tw-pc-title{') && css.includes('.tw-journal{') && css.includes('.tw-shop{') && css.includes('.tw-wallet{') && css.includes('.tw-gacha-bond{') && css.includes('.tw-cab-view-bond{'), 'V6 册/手账/小铺/钱包/羁绊样式存在');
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
