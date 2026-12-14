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
  // V3.1 邮局/抽卡：不做真实付费、充值、限时或体力
  '充值', '购买', '付费', '限时', '体力', '广告',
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
  // 只传 name 时按「属性存在」过滤（data-sl-flip / data-sl-kind-filter 等无固定值锚点）。
  const hasValue = arguments.length >= 3;
  return hostNodes(tree).filter((n) => n.props && (hasValue ? String(n.props[name]) === String(value) : n.props[name] != null));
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
// V4 复用 81f/81d 的舞台组件；这些 tg- class 由舞台自身定义，允许出现在渲染结果里。
const STAGE_CLASSES = ['tg-stagewrap', 'tg-hots', 'tg-hot', 'tg-hot-tag', 'tg-art', 'tg-stage-canvas', 'on', 'tg-test-stage', 'tg-test-hot'];

function assertClean(hh, label) {
  const text = hh.text();
  const strings = hh.strings().join(' | ');
  for (const word of BANNED) {
    assert.ok(!text.includes(word), label + '：界面文案不应出现「' + word + '」');
    assert.ok(!strings.includes(word), label + '：属性/URL 文案不应出现「' + word + '」');
  }
  assert.doesNotMatch(text, /eta/i, label + '：界面文案不应出现 ETA');
  assert.doesNotMatch(strings, /eta/i, label + '：属性/URL 不应出现 ETA');
  // V3.2 邮册卡种筛选会显示「城市 100」——卡池规模是合法数字；仍禁止 100 城/100 进度类旧旅行文案。
  assert.doesNotMatch(text, /100\s*城|100\s*\/\s*100/, label + '：界面文案不应出现 100 城/100 进度类数字');
  assert.doesNotMatch(text, /(?:还有|还剩|再过|只要)\s*\d+\s*(?:天|小时|分钟)|倒计时|归期/, label + '：不应出现期限/剩余时间类文案');
  for (const node of hh.hosts()) {
    const raw = String((node.props && node.props.className) || '');
    for (const token of raw.split(/\s+/).filter(Boolean)) {
      if (STAGE_CLASSES.indexOf(token) >= 0) continue; // 81f/81d 舞台自带 class
      assert.ok(token.startsWith('sl-'), label + '：类名必须统一 sl- 前缀，发现 ' + token);
      ALL_CLASSES.add(token);
    }
  }
}

function countOf(text, sub) {
  return String(text).split(sub).length - 1;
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

// ───────────────────────── V3.2 邮局夹具（132 张：SSR 12 / SR 38 / R 82；城市 100 / 旅伴 16 / 纪念 16） ─────────────────────────

const GACHA_CITIES = ['chengdu', 'kyoto', 'lisbon', 'istanbul', 'capetown', 'marrakech', 'mexicocity', 'newyork', 'lima', 'rio', 'melbourne', 'sydney'];
const GACHA_CITY_NAMES = {
  chengdu: '成都', kyoto: '京都', lisbon: '里斯本', istanbul: '伊斯坦布尔', capetown: '开普敦', marrakech: '马拉喀什',
  mexicocity: '墨西哥城', newyork: '纽约', lima: '利马', rio: '里约', melbourne: '墨尔本', sydney: '悉尼',
};
const GACHA_CITY_COUNTRIES = {
  chengdu: '中国', kyoto: '日本', lisbon: '葡萄牙', istanbul: '土耳其', capetown: '南非', marrakech: '摩洛哥',
  mexicocity: '墨西哥', newyork: '美国', lima: '秘鲁', rio: '巴西', melbourne: '澳大利亚', sydney: '澳大利亚',
};
// 标准城：22 张 SR 城市卡（城市总池 = 12 SSR + 22 SR + 66 R = 100）。
const GACHA_SR_CITY_IDS = ['porto', 'seville', 'naples', 'prague', 'vienna', 'budapest', 'athens', 'cairo', 'nairobi', 'delhi', 'bangkok', 'hanoi', 'seoul', 'osaka', 'taipei', 'hongkong', 'havana', 'bogota', 'santiago', 'buenosaires', 'reykjavik', 'casablanca'];
const GACHA_SR_CITY_NAMES = ['波尔图', '塞维利亚', '那不勒斯', '布拉格', '维也纳', '布达佩斯', '雅典', '开罗', '内罗毕', '德里', '曼谷', '河内', '首尔', '大阪', '台北', '香港', '哈瓦那', '波哥大', '圣地亚哥', '布宜诺斯艾利斯', '雷克雅未克', '卡萨布兰卡'];
const GACHA_R_CITY_COUNT = 66;
const GACHA_FRIEND_IDS = ['grandma', 'tea_owner', 'tram_cat', 'ferry_clerk', 'dock_fisher', 'spice_seller', 'market_auntie', 'bookstore_owner', 'lima_fisher', 'beach_vendor', 'barista', 'ferry_captain', 'station_cat', 'pigeon', 'little_dog', 'old_traveler'];
const GACHA_FRIEND_NAMES = ['织毛衣的奶奶', '茶馆老板', '电车上的猫', '渡口职员', '码头渔夫', '香料摊主', '集市阿姨', '书店老板', '利马渔夫', '海滩小贩', '咖啡师', '渡轮船长', '车站的猫', '广场鸽子', '小黄狗', '老旅人'];
const GACHA_OBJECT_IDS = ['ticket', 'key', 'pressed_leaf', 'shell', 'button', 'ribbon', 'postcard', 'bus_ticket', 'receipt', 'paper_bag', 'chipped_cup', 'toy_cat', 'feather', 'coin', 'map_scrap', 'lunchbox'];
const GACHA_OBJECT_NAMES = ['旧车票', '旧钥匙', '压干的叶子', '小贝壳', '旧纽扣', '红丝带', '旧明信片', '巴士票', '小票根', '纸袋', '缺口的杯子', '玩具猫', '羽毛', '旧硬币', '地图碎片', '便当盒'];

function makeGachaRules(over = {}) {
  return Object.assign({
    rates: { SSR: 3, SR: 17, R: 80 },
    costs: { single: 1, ten: 10 },
    srPity: 10,
    ssrPity: 60,
    beginnerSSR: 10,
    dupStamps: { R: 1, SR: 3, SSR: 10 },
    tripStamps: 10,
    welcomeStamps: 10,
  }, over);
}

function makeGachaCatalog() {
  const out = [];
  GACHA_CITIES.forEach((id) => {
    const name = GACHA_CITY_NAMES[id];
    out.push({
      id: 'city:' + id, kind: 'city', rarity: 'SSR', name, sub: GACHA_CITY_COUNTRIES[id],
      line: '在' + name + '的街角，风里有一点面包香。',
      image: API_BASE + '/travel/photo/' + id + '.jpg',
    });
  });
  GACHA_SR_CITY_IDS.forEach((id, i) => {
    out.push({
      id: 'city:' + id, kind: 'city', rarity: 'SR', name: GACHA_SR_CITY_NAMES[i], sub: '沿途',
      line: GACHA_SR_CITY_NAMES[i] + '的早晨，从一杯热茶开始。',
      image: API_BASE + '/travel/photo/' + id + '.jpg',
    });
  });
  GACHA_FRIEND_IDS.forEach((id, i) => {
    out.push({
      id: 'friend:' + id, kind: 'friend', rarity: 'SR', name: GACHA_FRIEND_NAMES[i], sub: '本地人',
      line: '去那边的话，可以去找我。',
      image: API_BASE + '/life/art/friend-' + id + '.jpg',
    });
  });
  for (let i = 1; i <= GACHA_R_CITY_COUNT; i += 1) {
    const num = String(i).padStart(2, '0');
    out.push({
      id: 'city:rc' + num, kind: 'city', rarity: 'R', name: '小城' + num, sub: '沿途',
      line: '小城' + num + '的街角，风里有一点面包香。',
      image: API_BASE + '/travel/photo/rc' + num + '.jpg',
    });
  }
  GACHA_OBJECT_IDS.forEach((id, i) => {
    out.push({
      id: 'object:' + id, kind: 'object', rarity: 'R', name: GACHA_OBJECT_NAMES[i], sub: '小东西',
      line: '它被放在桌上，边角有点旧。',
      image: API_BASE + '/life/art/object-' + id + '.jpg',
    });
  });
  return out;
}

function makeGacha(over = {}) {
  const catalog = Array.isArray(over.catalog) ? over.catalog : makeGachaCatalog();
  const defaultFeatured = catalog.find((c) => c.id === 'city:lisbon') ? 'city:lisbon' : ((catalog[0] && catalog[0].id) || '');
  const featuredId = over.featuredId || defaultFeatured;
  const featured = over.featured || catalog.find((c) => c.id === featuredId) || catalog[0] || null;
  const owned = Object.assign({ 'city:lisbon': 2, 'friend:grandma': 1, 'object:ticket': 1 }, over.owned || {});
  return {
    stamps: over.stamps != null ? over.stamps : 12,
    pulls: over.pulls != null ? over.pulls : 5,
    srPity: over.srPity != null ? over.srPity : 3,
    ssrPity: over.ssrPity != null ? over.ssrPity : 17,
    guaranteed: over.guaranteed === true,
    featuredId,
    ownedCount: over.ownedCount != null ? over.ownedCount : Object.keys(owned).length,
    owned,
    featured,
    catalog,
    rules: makeGachaRules(over.rules || {}),
  };
}

function makePostHome(gachaOver = {}) {
  return makeHome({ gacha: makeGacha(gachaOver) });
}

// ───────────────────────── 假服务端（只实现 /life/*，返回整份快照） ─────────────────────────

function makeBasketServer(initialSl, options = {}) {
  let sl = clone(initialSl);
  let fail = '';
  let gate = null;
  let release = null;
  if (options.gate) gate = new Promise((resolve) => { release = resolve; });
  const fn = async (path, body) => {
    if (path !== '/life/basket') return { ok: false, reason: 'unexpected' };
    if (gate) await gate;
    if (fail) { const r = fail; fail = ''; return { ok: false, reason: r }; }
    if (options.fail) return { ok: false, reason: options.fail };
    if (options.network) return null;
    if (body.action === 'add') {
      if (sl.basket.some((b) => b.key === body.key)) return { phase: 'idle', secondLife: clone(sl) };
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
  return {
    fn,
    get sl() { return sl; },
    setFail(reason) { fail = reason || 'nope'; },
    release() { if (release) release(); },
  };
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

/** 抽卡假服务端：按 core-smith 契约返回整份快照 + 顶层 pull；失败不改存档。 */
function makeGachaServer(initialSl, options = {}) {
  let sl = clone(initialSl);
  let g = clone(initialSl.gacha);
  let fail = options.fail || '';
  let network = !!options.network;
  const defaultResults = (count) => {
    if (count === 1) return [{ cardId: 'object:coin', rarity: 'R' }];
    return [
      { cardId: 'object:coin', rarity: 'R' },
      { cardId: 'object:ticket', rarity: 'R' },
      { cardId: 'friend:grandma', rarity: 'SR' },
      { cardId: 'object:shell', rarity: 'R' },
      { cardId: 'friend:tea_owner', rarity: 'SR' },
      { cardId: 'object:key', rarity: 'R' },
      { cardId: 'city:lisbon', rarity: 'SSR' },
      { cardId: 'object:ribbon', rarity: 'R' },
      { cardId: 'friend:station_cat', rarity: 'SR' },
      { cardId: 'object:receipt', rarity: 'R' },
    ];
  };
  const fn = async (path, body) => {
    if (path !== '/life/gacha') return { ok: false, reason: 'unexpected' };
    if (network) return null;
    if (fail) {
      const reason = fail;
      fail = '';
      return { ok: false, reason };
    }
    const count = Number(body && body.count) === 10 ? 10 : 1;
    if (body && body.count !== 1 && body.count !== 10) return { ok: false, reason: 'bad-count' };
    const cost = count === 10 ? g.rules.costs.ten : g.rules.costs.single;
    if (g.stamps < cost) return { ok: false, reason: 'no-stamps' };
    const rawResults = options.results ? clone(options.results) : defaultResults(count);
    const results = rawResults.slice(0, count);
    let gained = 0;
    results.forEach((r) => {
      const card = g.catalog.find((c) => c.id === r.cardId);
      const rarity = r.rarity || (card && card.rarity) || 'R';
      const prev = g.owned[r.cardId] || 0;
      const isNew = r.isNew != null ? !!r.isNew : prev === 0;
      const dup = isNew ? 0 : (r.dupStamps != null ? r.dupStamps : (g.rules.dupStamps[rarity] || 1));
      r.rarity = rarity;
      r.isNew = isNew;
      r.dupStamps = dup;
      r.featured = r.featured != null ? !!r.featured : (rarity === 'SSR' && r.cardId === g.featuredId);
      gained += dup;
      g.owned[r.cardId] = prev + 1;
    });
    g.stamps = Math.min(9999, g.stamps - cost + gained);
    g.ownedCount = Object.keys(g.owned).length;
    g.pulls += count;
    const pull = {
      count,
      spent: cost,
      gained,
      stampsAfter: g.stamps,
      featuredId: g.featuredId,
      results,
      srPity: options.srPityAfter != null ? options.srPityAfter : g.srPity,
      ssrPity: options.ssrPityAfter != null ? options.ssrPityAfter : g.ssrPity,
      guaranteed: options.guaranteedAfter != null ? options.guaranteedAfter : g.guaranteed,
    };
    g.srPity = pull.srPity;
    g.ssrPity = pull.ssrPity;
    g.guaranteed = pull.guaranteed;
    sl.gacha = clone(g);
    return { phase: 'idle', secondLife: clone(sl), pull };
  };
  return {
    fn,
    get sl() { return sl; },
    setFail(reason) { fail = reason || 'nope'; },
    setNetwork(v) { network = !!v; },
  };
}

// ───────────────────────── 渲染挂载器 ─────────────────────────

function makeAwayHarness(initialSt, server, opts = {}) {
  const fake = createFakeReact();
  const timers = [];
  const sandbox = {
    console,
    API: API_BASE,
    React: fake.React,
    h: fake.React.createElement,
    window: {
      // 记录定时器，测试可用 runTimers(ms) 精确推进（鲨猪 ~1.6s 回 idle、flash 2.6s 等）。
      setTimeout: (fn, ms) => { timers.push({ fn, ms: Number(ms) || 0, cancelled: false }); return timers.length; },
      clearTimeout: (id) => { const t = timers[id - 1]; if (t) t.cancelled = true; },
    },
  };
  sandbox.globalThis = sandbox;
  if (opts.tg) {
    // 模拟 stage-smith 的 TgStage/TgHot 接口（真实构建里由 81f/81d 提供）。
    sandbox.TgHot = (props) => fake.React.createElement('button', {
      type: 'button',
      className: 'tg-hot tg-test-hot ' + (props.cls || '') + (props.on ? ' on' : ''),
      'data-tg-hot': props.id || '',
      'data-sl-hot': props.id || '',
      'aria-label': props.label,
      style: { '--tg-x': props.x + '%', '--tg-y': props.y + '%', width: props.w + '%', height: props.h + '%' },
      onClick: (ev) => { if (ev && ev.preventDefault) ev.preventDefault(); if (props.onClick) props.onClick(ev); },
    }, fake.React.createElement('span', { className: 'tg-hot-tag' }, props.label));
    sandbox.TgStage = (props) => {
      sandbox.__lastStageProps = props;
      return fake.React.createElement('div', {
        className: 'tg-stagewrap tg-test-stage',
        'data-tg-stage': props.place,
        'data-tg-action': props.action || 'idle',
        'data-tg-action-key': String(props.actionKey == null ? '' : props.actionKey),
        'data-tg-city': props.cityPhoto || '',
        'data-tg-active': (Array.isArray(props.active) ? props.active : []).join(','),
      },
        fake.React.createElement('canvas', { className: 'tg-art tg-stage-canvas', 'aria-hidden': 'true' }),
        fake.React.createElement('div', { className: 'tg-hots' }, props.children),
      );
    };
  }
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

  const runTimers = (ms) => {
    for (const t of timers) {
      if (t.cancelled) continue;
      if (ms != null && t.ms !== ms) continue;
      t.cancelled = true;
      try { t.fn(); } catch (err) { /* 计时回调里的 setState 交给下一次 paint */ }
    }
  };

  return {
    A: sandbox.SPG_AWAY,
    state,
    paint,
    click,
    runTimers,
    timers: () => timers,
    stageProps: () => sandbox.__lastStageProps || null,
    tree: () => tree,
    text: () => textOf(tree),
    strings: () => allStrings(tree),
    hosts: () => hostNodes(tree),
    buttons: () => buttons(tree),
    byClass: (cls) => byClass(tree, cls),
    one: (cls) => oneByClass(tree, cls),
    byAttr: (...args) => byAttr(tree, ...args),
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
  // V4 按规范复用 81d/81f 的 TgHot/TgStage（tg-hot / tg-hots / tg-stage*）；旧 TravelGame / tg-scene / tg-sheet 不碰。
  assert.doesNotMatch(SRC_87, /TravelGame|tg-scene|tg-sheet/, '新面板不应复用旧旅行页面/类名');
  assert.ok(typeof A.slHotBox === 'function' && typeof A.slWorldMode === 'function', 'V4 世界辅助挂到 SPG_AWAY');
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
  // 抽卡是纯展示：客户端不生成随机数、不自己算保底/隐藏状态
  assert.doesNotMatch(SRC_87, /Math\.random|crypto\.|getRandomValues/, '抽卡随机性只能来自宿主，客户端不掷骰');
  assert.doesNotMatch(SRC_87, /nextSsr|secretPity|hiddenPity|baseRate|weightTable/i, '不维护投影之外的抽卡内部字段');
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
    '/life/art/', '/life/art/card-back.jpg', '/life/art/clover.png', '/life/art/envelope-sealed.jpg',
    '/life/art/parcel.png', '/life/art/postbox.png',
    '/life/art/scene-away.jpg', '/life/art/scene-home.jpg', '/life/art/scene-post.jpg', '/life/art/scene-return.jpg',
    '/life/basket', '/life/gacha', '/life/see', '/life/shelf', '/life/voice',
  ], '/life/* 只应有这些：卡背/封信/三张贴片/四张场景、art 前缀、basket、gacha、see、shelf、voice');
  const travelPaths = [...new Set([...SRC_87.matchAll(/\/travel\/[a-z0-9/_.-]+/gi)].map((m) => m[0]))].sort();
  assert.deepEqual(travelPaths, ['/travel/art/', '/travel/art/map-world.jpg', '/travel/art/room.jpg', '/travel/photo/'],
    '只应复用舞台底图 / 城市照片 / map-world；不接旧旅行其它路由');
  assert.ok(SRC_87.includes("'/life/art/'"), '场景/朋友/物件/卡面走 /life/art/');
  assert.ok(SRC_87.includes('photo.src'), '城市照片优先用投影里的 photo.src');
  assert.ok(SRC_87.includes("API + '/life/art/scene-home.jpg'") && SRC_87.includes("API + '/life/art/scene-away.jpg'") && SRC_87.includes("API + '/life/art/scene-return.jpg'"), '三张场景图必须用 API 常量拼 /life/art/scene-*.jpg');
  assert.ok(SRC_87.includes("API + '/life/art/scene-post.jpg'"), '邮局主视觉固定用 API + /life/art/scene-post.jpg');
  assert.ok(SRC_87.includes("API + '/life/art/envelope-sealed.jpg'"), '封信固定用 API + /life/art/envelope-sealed.jpg');
  assert.ok(SRC_87.includes("API + '/life/art/card-back.jpg'"), '卡背固定用 API + /life/art/card-back.jpg');
  assert.ok(SRC_87.includes("API + '/travel/art/map-world.jpg'"), '地图底图固定用 API + /travel/art/map-world.jpg');
  assert.ok(SRC_87.includes('friend-') && SRC_87.includes('object-'), '朋友/物件按 friend-ID.jpg / object-ID.jpg 约定回退');
  assert.ok(SRC_87.includes('fallbackSrc: slSceneUrl(\'return\')'), 'scene-post 缺失时回退 scene-return');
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
  // V4：门口=小院世界，长提示横幅收掉，提示交给鲨猪短句与场景热点标签（SL_HINT 只留给空态）。
  assert.ok(!SRC_87.includes("tab === 'door' ? hintNode : null"), 'V4 世界页不放长提示横幅');
  assert.ok(SRC_87.includes('sl-world') && SRC_87.includes("'data-sl-world'"), '世界根节点可见');
  assert.ok(SRC_87.includes('sl-world-decor-label') && SRC_87.includes("'玄关'"), '玄关小架子有标签');
  for (const action of ['story-more', 'gacha-one', 'gacha-ten', 'gacha-close', 'post-album', 'post-rules', 'post-album-close', 'post-album-back',
    // V3.2 拆信翻牌
    'pull-seal', 'pull-flip-all', 'pull-again', 'pull-close']) {
    assert.ok(SRC_87.includes("'" + action + "'"), '缺少动作锚点：' + action);
  }
  for (const attr of ['data-sl-phase', 'data-sl-aura', 'data-sl-flip', 'data-sl-revealed', 'data-sl-kind-filter', 'data-sl-post-progress', 'data-sl-beginner', 'data-sl-again-short']) {
    assert.ok(SRC_87.includes("'" + attr + "'"), '缺少 data 锚点：' + attr);
  }
  assert.ok(SRC_87.includes('翻开手账') && SRC_87.includes('合上手账'), '默认折叠按钮文案：翻开手账 / 合上手账');
  assert.ok(SRC_87.includes('旅行邮局') && SRC_87.includes('邮册') && SRC_87.includes('规则'), '邮局标题与入口');
  assert.ok(SRC_87.includes('data-sl-page'), '根节点应暴露当前页签 data-sl-page');
  assert.ok(!SRC_87.includes('从\' + v.cityName + \'回来'), '手账默认不应保留「从X回来」kicker');
  // V3.2：拆信仪式不允许自动跳过 seal；必须由 pull-seal 进入 cards；结果卡保留 data-sl-result
  assert.ok(SRC_87.includes('轻点，拆开这封信'), '封信短句');
  assert.ok(SRC_87.includes("'data-sl-action': 'pull-seal'"), '必须由点击 pull-seal 拆信');
  assert.ok(SRC_87.includes("'data-sl-result': card.cardId"), '结果卡保留 data-sl-result');
  assert.ok(SRC_87.includes('再抽一次'), '总结里的再抽文案');
  assert.ok(SRC_87.includes('城市卡') && SRC_87.includes('旅伴卡') && SRC_87.includes('纪念卡'), '卡种标签按 kind');
  // 等级/计数不写死：87 里不应出现 132/100 城/44 这类池子数字
  assert.doesNotMatch(SRC_87, /132|44\s*张|100\s*城/, '卡池规模必须从 catalog 动态计算，不写死 132/44/100');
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
  // V4 舞台复用 81f 的 tg-stagewrap/tg-hots/tg-hot/tg-hot-tag/tg-art/tg-stage-canvas；
  // 其它新 class 仍必须 sl- 前缀。
  const bad = classes.filter((c) => !c.startsWith('sl-') && STAGE_CLASSES.indexOf(c) < 0);
  assert.deepEqual(bad, [], '31-away-css.js 里的 class 必须全部 sl- 前缀（除复用舞台的 6 个 tg-）');
  // 样式组装后仍能被浏览器注入：30 + 31 拼接后取 PANEL_CSS
  const sandbox = { console };
  const combined = vm.runInNewContext(SRC_30 + '\n' + SRC_31 + '\n;PANEL_CSS;', sandbox, { filename: 'css-combined' });
  for (const cls of ['sl-root', 'sl-hint', 'sl-tabs', 'sl-tab', 'sl-scene', 'sl-door', 'sl-slot', 'sl-offer',
    'sl-envelope', 'sl-postcard', 'sl-parcel', 'sl-story', 'sl-photo', 'sl-note', 'sl-album', 'sl-map', 'sl-pin',
    'sl-shelf', 'sl-keep', 'sl-veil', 'sl-flash', 'sl-empty', 'sl-seal', 'sl-tape',
    // V3.1
    'sl-decor', 'sl-lead', 'sl-peeks', 'sl-peek', 'sl-story-open', 'sl-story-toggle', 'sl-parcel-opening',
    'sl-post', 'sl-post-hero', 'sl-post-feature-card', 'sl-post-actions', 'sl-pity', 'sl-pity-bar', 'sl-guarantee',
    'sl-post-rules', 'sl-rules-card', 'sl-rules-row-beginner', 'sl-post-progress', 'sl-post-beginner',
    'sl-gacha-sheet', 'sl-ritual-sheet', 'sl-rar-ssr', 'sl-rar-sr', 'sl-rar-r', 'sl-aura-ssr', 'sl-aura-sr', 'sl-aura-r',
    'sl-kind-city', 'sl-kind-friend', 'sl-kind-object', 'sl-gacha-kind', 'sl-seal-stage', 'sl-seal-glow', 'sl-seal-btn',
    'sl-seal-img', 'sl-seal-fallback', 'sl-seal-flap', 'sl-seal-wax', 'sl-seal-hint', 'sl-seal-burst',
    'sl-flip-grid', 'sl-flip-grid-single', 'sl-flip-grid-ten', 'sl-flip-card', 'sl-flip-inner', 'sl-flip-face',
    'sl-flip-back', 'sl-flip-front', 'sl-revealed', 'sl-face-down', 'sl-cardback-img', 'sl-cardback-fallback',
    'sl-ritual-body', 'sl-ritual-tools', 'sl-flip-all', 'sl-gacha-sum', 'sl-summary', 'sl-gacha-sum-line',
    'sl-gacha-sum-actions', 'sl-gacha-again-short', 'sl-done',
    'sl-album-sheet', 'sl-filter', 'sl-filter-label', 'sl-album-grid', 'sl-acard', 'sl-acard-kind', 'sl-album-empty',
    'sl-card-focus', 'sl-card-focus-tags', 'sl-card-focus-kind', 'sl-muted', 'sl-single', 'sl-ten', 'sl-new', 'sl-dup', 'sl-owned', 'sl-locked']) {
    assert.ok(combined.includes('.' + cls), '组装后的 PANEL_CSS 缺少 .' + cls);
  }
  assert.ok(combined.includes('@keyframes sl-nudge'), '拆包按钮保留轻微提示动画');
  assert.ok(combined.includes('@keyframes sl-seal-burst') && combined.includes('@keyframes sl-glow-pulse') && combined.includes('@keyframes sl-box-lift'), '拆信/光晕/拆包反馈用 CSS 动画');
  assert.ok(combined.includes('transition:transform .4s'), '卡牌 3D 翻面用 CSS transition（300–450ms）');
  assert.ok(combined.includes('prefers-reduced-motion'), '要尊重减少动效偏好');
  assert.match(combined, /prefers-reduced-motion[^}]*animation-delay:0s!important/, 'reduced-motion 下抽卡延时/动画要直接落到结果');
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
  assert.deepEqual(plain(A.slRequest('gacha', 1)), { path: '/life/gacha', body: { count: 1 } });
  assert.deepEqual(plain(A.slRequest('gacha', 10)), { path: '/life/gacha', body: { count: 10 } });
  assert.deepEqual(plain(A.slRequest('gacha', '10')), { path: '/life/gacha', body: { count: 10 } }, 'count 只认 10，其余按单抽');
  assert.deepEqual(plain(A.slRequest('gacha', 3)), { path: '/life/gacha', body: { count: 1 } }, '非法 count 不会发给宿主');
  assert.equal(A.slRequest('leave', 'lisbon'), null, '没有离门接口');
  assert.equal(A.slRequest('route', 'x'), null, '没有路线接口');
  assert.equal(A.slRequest('claim', 'x'), null, '没有领取接口');
  assert.equal(A.slRequest('unknown'), null);
  assert.deepEqual(plain(A.slRequest('see', 42)), { path: '/life/see', body: { id: '42' } }, 'id 统一转字符串');
  // 任何请求 body 都不带目的地 / 时长 / 失败率字段；gacha 只有 count
  for (const kind of ['basket-add', 'basket-remove', 'see', 'shelf', 'voice', 'gacha']) {
    const req = A.slRequest(kind, 'x');
    const keys = kind.startsWith('basket') ? ['action', 'key'] : (kind === 'gacha' ? ['count'] : ['id']);
    assert.deepEqual(Object.keys(req.body).sort(), keys);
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
  // V3.1 折叠：默认 1 句优先 note；其余短句放 moreLines
  assert.equal(v.lead, '篮子里的苹果我路上吃了。');
  assert.equal(v.leadFrom, 'note');
  assert.deepEqual([...v.moreLines], ['坡很陡，我走得很慢。', '海风把耳朵吹得凉凉的。'], '默认用 note 时，展开仍保留全部短句且不重复同一句');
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
  assert.equal(bare.lead, '');
  assert.equal(bare.leadFrom, '');
  assert.deepEqual([...bare.moreLines], []);

  // 没有便条时默认取 lines[0]，展开只放其余短句
  const noNote = A.slStoryParts(makeReturn({ note: '', lines: ['第一句。', '第二句。', '第三句。'] }));
  assert.equal(noNote.lead, '第一句。');
  assert.equal(noNote.leadFrom, 'line');
  assert.deepEqual([...noNote.moreLines], ['第二句。', '第三句。'], '默认已用 lines[0] 时展开不重复第一句');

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
  assert.equal(A.slSceneUrl('post'), API_BASE + '/life/art/scene-post.jpg', '邮局背景');
  assert.equal(A.slPostSceneUrl(), API_BASE + '/life/art/scene-post.jpg');
  assert.equal(A.slSceneUrl('unknown'), API_BASE + '/life/art/scene-home.jpg', '未知场景回退 home');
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

test('纯函数：slPlaceTitle 不重复城市；slStoryPeeks 只给朋友/客人/物件小图', () => {
  assert.equal(A.slPlaceTitle('里斯本', '坡上的黄色电车'), '里斯本 · 坡上的黄色电车');
  assert.equal(A.slPlaceTitle('曼谷', '曼谷 · 河边的早市'), '曼谷 · 河边的早市', '标题已带城市/分隔符时不再重复');
  assert.equal(A.slPlaceTitle('', '坡上的黄色电车'), '坡上的黄色电车');
  assert.equal(A.slPlaceTitle('里斯本', ''), '里斯本');
  assert.equal(A.slPlaceTitle('', ''), '一个小包裹');
  assert.equal(A.slPlaceTitle(null, null), '一个小包裹');

  const full = A.slStoryParts(makeReturn({
    guest: { id: 'station_cat', name: '车站的橘猫', role: '站台常客', image: '', line: '它蹲在行李旁边。' },
  }));
  const peeks = A.slStoryPeeks(full);
  assert.deepEqual([...peeks.map((p) => p.key)], ['friend', 'guest', 'keepsake']);
  assert.equal(peeks[0].name, '织毛衣的奶奶');
  assert.equal(peeks[0].src, API_BASE + '/life/art/friend-grandma.jpg');
  assert.equal(peeks[1].name, '车站的橘猫');
  assert.equal(peeks[2].name, '旧车票');
  assert.equal(peeks[2].src, API_BASE + '/life/art/object-ticket.jpg');
  assert.equal(A.slStoryPeeks(A.slStoryParts({})).length, 0);
  assert.equal(A.slStoryPeeks(null).length, 0);
});

test('纯函数：normalizeGacha 兜底 / 清洗 / 132 张卡面形状，normalizeAway 带上 gacha', () => {
  const empty = A.normalizeGacha(null);
  assert.equal(empty.exists, false);
  assert.equal(empty.stamps, 0);
  assert.equal(empty.catalog.length, 0);
  assert.equal(empty.rules.costs.ten, 10);
  assert.equal(empty.rules.srPity, 10);
  assert.equal(empty.rules.beginnerSSR, 10, '启程保底默认 10');
  assert.equal(A.normalizeAway(makeHome()).gacha.exists, false, '缺 gacha 时 exists=false 走空态');

  const raw = makeGacha({ stamps: 30, srPity: 9, ssrPity: 59, guaranteed: true, owned: { 'city:lisbon': 2, 'object:coin': 1 } });
  const g = A.normalizeGacha(raw);
  assert.equal(g.exists, true);
  assert.equal(g.stamps, 30);
  assert.equal(g.pulls, 5);
  assert.equal(g.srPity, 9);
  assert.equal(g.ssrPity, 59);
  assert.equal(g.guaranteed, true);
  assert.equal(g.featuredId, 'city:lisbon');
  assert.equal(g.featured.name, '里斯本');
  assert.equal(g.featured.kind, 'city');
  assert.equal(g.featured.rarity, 'SSR');
  assert.equal(g.catalog.length, 132, 'V3.2 卡池 132 张');
  assert.equal(g.catalog.filter((c) => c.rarity === 'SSR').length, 12);
  assert.equal(g.catalog.filter((c) => c.rarity === 'SR').length, 38);
  assert.equal(g.catalog.filter((c) => c.rarity === 'R').length, 82);
  assert.equal(g.catalog.filter((c) => c.kind === 'city').length, 100);
  assert.equal(g.catalog.filter((c) => c.kind === 'friend').length, 16);
  assert.equal(g.catalog.filter((c) => c.kind === 'object').length, 16);
  assert.deepEqual([...Object.keys(g.owned).sort()], ['city:lisbon', 'friend:grandma', 'object:coin', 'object:ticket'].sort());
  assert.equal(g.ownedCount, 4);
  assert.deepEqual({ ...A.normalizeAway(makeHome({ gacha: raw })).gacha.rules.dupStamps }, { R: 1, SR: 3, SSR: 10 });
  assert.equal(A.normalizeAway(makeHome({ gacha: raw })).gacha.rules.beginnerSSR, 10);
  assert.equal(A.slSealImgSrc(), API_BASE + '/life/art/envelope-sealed.jpg');
  assert.equal(A.slCardBackSrc(), API_BASE + '/life/art/card-back.jpg');
  // 只有卡片图片缺失时按 ID 回退完整 URL
  assert.equal(A.slCardImgSrc({ id: 'city:kyoto' }), API_BASE + '/travel/photo/kyoto.jpg');
  assert.equal(A.slCardImgSrc({ id: 'friend:grandma' }), API_BASE + '/life/art/friend-grandma.jpg');
  assert.equal(A.slCardImgSrc({ id: 'object:ticket' }), API_BASE + '/life/art/object-ticket.jpg');
  assert.equal(A.slCardImgSrc({ id: 'city:kyoto', image: '/x/custom.jpg' }), '/x/custom.jpg', '投影给的 image 优先');
  assert.equal(A.slCardEmoji({ id: 'city:kyoto' }), '🌍');
  assert.equal(A.slCardEmoji({ id: 'friend:grandma' }), '👵');
  assert.equal(A.slCardEmoji({ id: 'object:ticket' }), '🎫');
  assert.equal(A.slCardEmoji({ id: 'weird' }), '🎴');
  // 卡种归一：按卡自身 kind；未知 kind 才按 ID 前缀；都没有归 other（不按稀有度推）
  assert.equal(A.slKindKey('friend', 'city:porto'), 'friend', '以卡自身 kind 为准');
  assert.equal(A.slKindKey('', 'city:rc01'), 'city');
  assert.equal(A.slKindKey('', 'object:ticket'), 'object');
  assert.equal(A.slKindKey('', 'weird'), 'other');
  assert.equal(A.slKindLabel('city', 'city:lisbon'), '城市卡');
  assert.equal(A.slKindLabel('friend', 'friend:grandma'), '旅伴卡');
  assert.equal(A.slKindLabel('object', 'object:coin'), '纪念卡');
  assert.equal(A.slKindLabel('other', 'weird'), '旅行卡');
  assert.equal(A.slKindClass('city', 'city:lisbon'), 'sl-kind-city');
  assert.equal(A.slRarityLabel('SSR'), 'SSR', '稀有度标签只有 SSR/SR/R，不再写远方/旅伴/纪念');
  assert.equal(A.slRarityLabel('SR'), 'SR');
  assert.equal(A.slRarityLabel('R'), 'R');

  // 脏值：负数/字符串/坏 catalog 不崩；owned 兼容 state 里的 cards 字段
  const dirtyRaw = A.normalizeGacha({
    stamps: -5, pulls: 'x', srPity: -2, ssrPity: 999, guaranteed: 'yes',
    cards: { 'object:ticket': 2, bad: 0, nope: -3 },
    catalog: [null, { id: 'object:ticket', name: 5 }, { id: 'city:lisbon', rarity: 'SSR' }],
    featuredId: 'city:lisbon',
    rules: { costs: { single: 0, ten: '' }, rates: { SSR: 'x' } },
  });
  assert.equal(dirtyRaw.stamps, 0);
  assert.equal(dirtyRaw.pulls, 0);
  assert.equal(dirtyRaw.srPity, 0);
  assert.equal(dirtyRaw.guaranteed, false);
  assert.deepEqual({ ...dirtyRaw.owned }, { 'object:ticket': 2 });
  assert.equal(dirtyRaw.catalog.length, 2);
  assert.equal(dirtyRaw.featured.id, 'city:lisbon');
  assert.equal(dirtyRaw.rules.costs.single, 1, '非法 cost 回退默认');
  assert.equal(dirtyRaw.rules.costs.ten, 10);
  assert.equal(dirtyRaw.rules.rates.SSR, 3);
  assert.equal(A.normalizeGacha([]).exists, false);

  // 缺 featured 对象时从 catalog + featuredId 找回；缺头像/名字有兜底
  const noFeatured = A.normalizeGacha({ stamps: 1, catalog: makeGachaCatalog(), featuredId: 'city:kyoto' });
  assert.equal(noFeatured.featured.id, 'city:kyoto');
  assert.equal(noFeatured.featured.name, '京都');
  assert.equal(noFeatured.rules.srPity, 10);
});

test('纯函数：邮册筛选 / 保底条 / 规则折页 / 结果卡 / 汇总', () => {
  const g = A.normalizeGacha(makeGacha());
  const counts = A.slGachaFilterCounts(g);
  assert.deepEqual({ ...counts }, { all: 132, SSR: 12, SR: 38, R: 82 });
  const kindCounts = A.slGachaKindCounts(g);
  assert.deepEqual({ ...kindCounts }, { all: 132, city: 100, friend: 16, object: 16, other: 0 });
  assert.equal(A.slGachaCards(g, '').length, 132);
  assert.equal(A.slGachaCards(g, 'ALL').length, 132);
  assert.equal(A.slGachaCards(g, 'ALL', 'ALL').length, 132);
  const ssr = A.slGachaCards(g, 'SSR');
  assert.equal(ssr.length, 12);
  assert.ok(ssr.every((c) => c.rarity === 'SSR' && c.rarityClass === 'sl-rar-ssr' && c.rarityLabel === 'SSR'));
  assert.equal(A.slGachaCards(g, 'SR').length, 38);
  assert.equal(A.slGachaCards(g, 'R').length, 82);
  // 两级筛选：卡种 × 稀有度；数字全部由 catalog 动态算
  assert.equal(A.slGachaCards(g, '', 'city').length, 100);
  assert.equal(A.slGachaCards(g, '', 'friend').length, 16);
  assert.equal(A.slGachaCards(g, '', 'object').length, 16);
  assert.equal(A.slGachaCards(g, 'SSR', 'city').length, 12);
  assert.equal(A.slGachaCards(g, 'SR', 'city').length, 22);
  assert.equal(A.slGachaCards(g, 'SR', 'friend').length, 16);
  assert.equal(A.slGachaCards(g, 'R', 'city').length, 66);
  assert.equal(A.slGachaCards(g, 'R', 'object').length, 16);
  assert.equal(A.slGachaCards(g, 'SSR', 'friend').length, 0, '旅伴没有 SSR');
  assert.equal(A.slGachaCards(g, 'ALL', 'object').length, 16);
  const lisbon = A.slGachaCards(g, 'SSR').find((c) => c.id === 'city:lisbon');
  assert.equal(lisbon.owned, true);
  assert.equal(lisbon.times, 2);
  assert.equal(lisbon.image, API_BASE + '/travel/photo/lisbon.jpg');
  assert.equal(lisbon.kind, 'city');
  assert.equal(lisbon.kindLabel, '城市卡');
  assert.equal(lisbon.kindClass, 'sl-kind-city');
  // 卡种标签按 kind，不按稀有度：SR 城市卡不是旅伴卡、R 城市卡不是纪念卡
  const srCity = A.slGachaCards(g, 'SR', 'city').find((c) => c.id === 'city:porto');
  assert.equal(srCity.kindLabel, '城市卡');
  assert.equal(srCity.rarityLabel, 'SR');
  const srFriend = A.slGachaCards(g, 'SR', 'friend')[0];
  assert.equal(srFriend.kindLabel, '旅伴卡');
  assert.equal(srFriend.rarityLabel, 'SR');
  const rCity = A.slGachaCards(g, 'R', 'city')[0];
  assert.equal(rCity.kindLabel, '城市卡');
  assert.equal(rCity.rarityLabel, 'R');
  const rObject = A.slGachaCards(g, 'R', 'object').find((c) => c.id === 'object:coin');
  assert.equal(rObject.kindLabel, '纪念卡');
  assert.equal(rObject.rarityLabel, 'R');
  const unowned = A.slGachaCards(g, 'R', 'object').find((c) => c.id === 'object:coin');
  assert.equal(unowned.owned, false);
  assert.equal(unowned.times, 0);
  assert.equal(A.slGachaCards(null, 'SSR').length, 0);

  // 保底条：srPity=3 → 3 / 10、再抽 7 次必得；ssrPity=17 → 17 / 60、再抽 43 次必得
  const pity = A.slGachaPity(g);
  assert.equal(pity.sr.value, '3 / 10');
  assert.equal(pity.sr.hint, '再抽 7 次必得');
  assert.equal(pity.sr.pct, '30.00%');
  assert.equal(pity.ssr.value, '17 / 60');
  assert.equal(pity.ssr.hint, '再抽 43 次必得');
  assert.equal(pity.guarantee, false);
  assert.equal(pity.guaranteeText, '当期 50%');
  const near = A.slGachaPity({ srPity: 9, ssrPity: 59, guaranteed: true, rules: makeGachaRules() });
  assert.equal(near.sr.hint, '再抽 1 次必得');
  assert.equal(near.ssr.hint, '再抽 1 次必得');
  assert.equal(near.guaranteeText, '下张 SSR 必为当期');
  assert.equal(A.slGachaPity({ srPity: 99, ssrPity: -3, rules: makeGachaRules() }).sr.value, '10 / 10', '越界计数夹回条内');
  assert.equal(A.slGachaPity({}).sr.value, '0 / 10');

  // 规则折页短行：不出现被禁词，数字来自 rules
  const rv = A.slGachaRulesView(makeGachaRules());
  assert.equal(rv.rates, 'SSR 3% · SR 17% · R 80%');
  assert.equal(rv.costs, '单抽 1 张 · 十连 10 张');
  assert.ok(rv.sr.includes('连续 10 抽') && rv.sr.includes('第 10 抽必为 SR+'));
  assert.ok(rv.ssr.includes('连续 60 抽') && rv.ssr.includes('第 60 抽必为 SSR'));
  assert.ok(rv.featured.includes('当期 SSR 占 50%') && rv.featured.includes('下一张 SSR 必为当期'));
  assert.ok(rv.dup.includes('R +1') && rv.dup.includes('SR +3') && rv.dup.includes('SSR +10'));
  assert.ok(rv.trip.includes('10 张') && rv.trip.includes('SR+'));
  assert.equal(rv.beginner, '启程保底：前 10 抽内必得 SSR');
  assert.equal(A.slGachaRulesView(makeGachaRules({ beginnerSSR: 0 })).beginner, '', 'beginnerSSR=0 时不显示启程保底行');
  for (const word of BANNED) {
    assert.ok(!JSON.stringify(rv).includes(word), '规则文案不应出现「' + word + '」');
  }
  assert.equal(A.slPostShortText(makeGachaRules()), '邮票不够，它回来会带 10 张');
  assert.equal(A.slPostShortText({ tripStamps: 12 }), '邮票不够，它回来会带 12 张');
  // 启程保底：pulls < beginnerSSR 才显示；0 抽显示 10，7 抽显示 3，满 10 抽隐藏
  assert.equal(A.slBeginnerHint(makeGacha({ pulls: 0 })), '启程保底：前 10 抽内必得 SSR · 还差 10 抽');
  assert.equal(A.slBeginnerHint(makeGacha({ pulls: 7 })), '启程保底：前 10 抽内必得 SSR · 还差 3 抽');
  assert.equal(A.slBeginnerHint(makeGacha({ pulls: 9 })), '启程保底：前 10 抽内必得 SSR · 还差 1 抽');
  assert.equal(A.slBeginnerHint(makeGacha({ pulls: 10 })), '', '满 10 抽隐藏');
  assert.equal(A.slBeginnerHint(makeGacha({ pulls: 30 })), '', '超过 10 抽也隐藏');
  assert.equal(A.slBeginnerHint(makeGacha({ pulls: 2, rules: { beginnerSSR: 5 } })), '启程保底：前 5 抽内必得 SSR · 还差 3 抽');
  assert.equal(A.slBeginnerHint(makeGacha({ pulls: 2, rules: { beginnerSSR: 0 } })), '', '关闭启程保底时隐藏');
  assert.equal(A.slBeginnerHint(null), '启程保底：前 10 抽内必得 SSR · 还差 10 抽');
  // 光晕：本次最高稀有度 → ssr / sr / r
  assert.equal(A.slGachaAura([]), 'r');
  assert.equal(A.slGachaAura([{ rarity: 'R' }, { rarity: 'R' }]), 'r');
  assert.equal(A.slGachaAura([{ rarity: 'R' }, { rarity: 'SR' }]), 'sr');
  assert.equal(A.slGachaAura([{ rarity: 'SR' }, { rarity: 'R' }]), 'sr');
  assert.equal(A.slGachaAura([{ rarity: 'R' }, { rarity: 'SSR' }, { rarity: 'SR' }]), 'ssr');
  assert.equal(A.slGachaAura([{ rarity: 'SSR' }, { rarity: 'SSR' }]), 'ssr');

  // 单抽结果：按 pull.results 顺序映射 catalog；NEW / 重复 +N 邮票
  const catalog = g.catalog;
  const single = A.slGachaResultCards({ count: 1, results: [{ cardId: 'object:coin', rarity: 'R', isNew: true, dupStamps: 0, featured: false }] }, catalog);
  assert.equal(single.length, 1);
  assert.equal(single[0].cardId, 'object:coin');
  assert.equal(single[0].name, '旧硬币');
  assert.equal(single[0].rarity, 'R');
  assert.equal(single[0].isNew, true);
  assert.equal(single[0].dupStamps, 0);
  assert.equal(single[0].kind, 'object');
  assert.equal(single[0].kindLabel, '纪念卡');
  assert.equal(single[0].kindClass, 'sl-kind-object');
  assert.equal(single[0].rarityLabel, 'R');
  assert.equal(single[0].image, API_BASE + '/life/art/object-coin.jpg');
  const dupTen = A.slGachaResultCards({
    count: 10,
    results: [
      { cardId: 'city:lisbon', rarity: 'SSR', isNew: false, dupStamps: 10, featured: true },
      { cardId: 'friend:grandma', rarity: 'SR', isNew: false, dupStamps: 3, featured: false },
      { cardId: 'object:newthing', rarity: 'R', isNew: true, dupStamps: 0, featured: false },
      { cardId: 'city:porto', rarity: 'SR', isNew: true, dupStamps: 0, featured: false },
    ],
  }, catalog);
  assert.equal(dupTen.length, 4);
  assert.equal(dupTen[0].rarityClass, 'sl-rar-ssr');
  assert.equal(dupTen[0].kindLabel, '城市卡');
  assert.equal(dupTen[0].featured, true);
  assert.equal(dupTen[0].isNew, false);
  assert.equal(dupTen[0].dupStamps, 10);
  assert.equal(dupTen[1].rarityClass, 'sl-rar-sr');
  assert.equal(dupTen[1].kindLabel, '旅伴卡');
  assert.equal(dupTen[2].name, 'object:newthing', 'catalog 缺卡时用 cardId 兜底');
  assert.equal(dupTen[2].rarityClass, 'sl-rar-r');
  assert.equal(dupTen[2].kindLabel, '纪念卡');
  assert.equal(dupTen[3].kindLabel, '城市卡', 'SR 城市卡的结果卡种是城市卡，不是旅伴卡');
  assert.equal(dupTen[3].rarityLabel, 'SR');
  assert.equal(dupTen[3].kindClass, 'sl-kind-city');
  assert.equal(A.slGachaResultCards(null, catalog).length, 0);

  const sumTen = A.slGachaPullSummary({ count: 10, gained: 14, stampsAfter: 34, results: [] }, 30);
  assert.deepEqual({ ...sumTen }, { count: 10, single: false, gained: 14, stampsAfter: 34 });
  const sumOne = A.slGachaPullSummary({ count: 1, results: [{ dupStamps: 1 }] }, 11);
  assert.equal(sumOne.single, true);
  assert.equal(sumOne.gained, 1, 'pull.gained 缺失时按 results.dupStamps 求和');
  assert.equal(sumOne.stampsAfter, 11, 'stampsAfter 缺失时用快照余额兜底');
  assert.equal(A.slGachaPullSummary(null, 7).single, true);
});

test('纯函数：slDecorItems 只取真摆出的前 3 件；没有摆出就是空', () => {
  const base = makeHome();
  assert.deepEqual([...A.slDecorItems(base).map((k) => k.id)], ['shell'], '默认只摆了小贝壳');
  const none = makeHome({ shelf: [], keepsakes: [makeKeepsake({ id: 'ticket', placed: false })] });
  assert.equal(A.slDecorItems(none).length, 0);
  const four = makeHome({
    shelf: ['a', 'b', 'c', 'd'].map((id) => ({ id, name: '物件' + id, image: '', fromCity: '', note: '' })),
    keepsakes: ['a', 'b', 'c', 'd'].map((id) => makeKeepsake({ id, placed: true })),
  });
  assert.deepEqual([...A.slDecorItems(four).map((k) => k.id)], ['a', 'b', 'c'], '场景里最多显示 3 件');
  assert.equal(A.slDecorItems(null).length, 0);
});

// ═════════════════════════════ 3. 假快照渲染 ═════════════════════════════

test('渲染 · 旅行小院：默认门口就是 world 舞台 + 鲨猪；room/yard 门切换；热点直达地图/记忆/邮局/篮子', async () => {
  const initial = makeHome();
  const hh = makeAwayHarness(homeSnap(initial), null);
  hh.paint();

  // 第一眼就是舞台，不是静态大图 + 长清单
  assert.equal(hh.one('sl-root').props['data-sl-page'], 'door');
  const world = hh.one('sl-world');
  assert.equal(world.props['data-sl-world'], 'home');
  assert.equal(world.props['data-sl-place'], 'room');
  assert.equal(world.props['data-sl-state'], 'home-room');
  assert.equal(world.props['data-sl-pig-action'], 'idle');
  assert.equal(world.props['data-sl-pig'], '1');
  assert.equal(hh.byClass('sl-world-stage').length, 1);
  assert.equal(hh.byAttr('data-sl-stage', '1').length, 1);
  assert.equal(hh.byClass('sl-stage-fallback').length, 1, '无舞台组件时也有舞台兜底');
  assert.equal(hh.byClass('tg-stage-canvas').length, 1);
  assert.equal(hh.byClass('sl-pig-fallback').length, 1, '舞台里有鲨猪');
  assert.equal(hh.byClass('sl-world-say').length, 1);
  assert.equal(textOf(hh.oneAttr('data-sl-world-say', '1')), '摸摸我，或者去院子里看看。');
  assert.equal(textOf(hh.oneAttr('data-sl-world-place', '1')), '小屋');
  // 默认不铺篮子清单/长列表；旧静态场景不出现
  assert.equal(hh.byClass('sl-door').length, 0, '默认不铺门口篮子');
  assert.equal(hh.byClass('sl-slot').length, 0);
  assert.equal(hh.byClass('sl-scene').length, 0, '不再用旧静态场景页');
  assert.equal(hh.byClass('sl-titlecard').length, 0);
  assert.ok(!hh.text().includes('门口的小篮子'), '默认不显示篮子标题');
  assert.ok(!hh.text().includes('可以放到门口的'));
  assert.ok(!hh.text().includes('翻翻记忆相册 →'), '不再用长列表链接');
  // 摆件变成玄关小贴片（最多 3 件）
  assert.equal(hh.byClass('sl-world-decor').length, 1);
  assert.equal(hh.byClass('sl-decor-item').length, 1, 'shelf 里摆出的 1 件出现在舞台');
  assertClean(hh, '小院 room');

  // room 热点：door/map/photo/bag/passport/shark
  assert.deepEqual(hh.byAttr('data-tg-hot').map((n) => n.props['data-tg-hot']).sort(),
    ['bag', 'door', 'map', 'passport', 'photo', 'shark'], 'room 热区齐全');
  for (const n of hh.byAttr('data-tg-hot')) {
    assert.equal(n.type, 'button', '热点必须是 DOM 按钮');
    assert.ok(n.props['aria-label'], '热点必须有 aria-label');
  }
  assert.equal(hh.oneAttr('data-tg-hot', 'door').props['aria-label'], '去院子');
  assert.equal(hh.oneAttr('data-tg-hot', 'shark').props['aria-label'], '摸摸鲨猪');

  // 门 → 院子；再点屋门回屋；切换不刷新数据
  await hh.click(hh.oneAttr('data-tg-hot', 'door'));
  assert.equal(hh.one('sl-world').props['data-sl-world'], 'home');
  assert.equal(hh.one('sl-world').props['data-sl-place'], 'yard');
  assert.equal(hh.one('sl-world').props['data-sl-state'], 'home-yard');
  assert.equal(hh.one('sl-world').props['data-sl-pig-action'], 'idle');
  assert.equal(hh.oneAttr('data-tg-hot', 'door').props['aria-label'], '回屋');
  assert.deepEqual(hh.byAttr('data-tg-hot').map((n) => n.props['data-tg-hot']).sort(),
    ['clover', 'door', 'gate', 'pond', 'postbox', 'shark', 'tree'], 'yard 热区齐全');
  assert.equal(hh.byClass('sl-decor-item').length, 1, '摆件贴片在院子舞台也在');
  for (const phrase of ['小邮筒', '三叶草']) {
    assert.ok(hh.text().includes(phrase), '院子贴片标签应可见：' + phrase);
  }
  assertClean(hh, '小院 yard');
  await hh.click(hh.oneAttr('data-tg-hot', 'door'));
  assert.equal(hh.one('sl-world').props['data-sl-place'], 'room');
  assert.equal(hh.state.calls.length, 0, '门切换不请求网络');

  // 地图热点
  await hh.click(hh.oneAttr('data-tg-hot', 'map'));
  assert.equal(hh.one('sl-root').props['data-sl-page'], 'map');
  assert.ok(hh.text().includes('它去过的地方'));
  await hh.click(hh.oneAttr('data-sl-tab', 'door'));
  assert.equal(hh.one('sl-root').props['data-sl-page'], 'door');
  assert.equal(hh.one('sl-world').props['data-sl-place'], 'room', '切页签回来仍在舞台');
  // 照片墙 → 记忆
  await hh.click(hh.oneAttr('data-tg-hot', 'photo'));
  assert.equal(hh.one('sl-root').props['data-sl-page'], 'memory');
  assert.ok(hh.text().includes('记忆相册'));
  await hh.click(hh.oneAttr('data-sl-tab', 'door'));
  // 护照 → 邮局
  await hh.click(hh.oneAttr('data-tg-hot', 'passport'));
  assert.equal(hh.one('sl-root').props['data-sl-page'], 'post');
  assert.ok(hh.text().includes('旅行邮局'));
  await hh.click(hh.oneAttr('data-sl-tab', 'door'));
  // 行囊 → 篮子浮层（默认不铺在主页，点开才出现）
  await hh.click(hh.oneAttr('data-tg-hot', 'bag'));
  assert.equal(hh.byAttr('data-sl-overlay', 'basket').length, 1);
  assert.equal(hh.byAttr('data-sl-basket', '1').length, 1);
  assert.ok(hh.text().includes('门口的小篮子'));
  assert.equal(hh.byClass('sl-door').length, 1, '浮层里复用现有篮子清单');
  await hh.click(hh.oneAttr('data-sl-action', 'basket-close'));
  assert.equal(hh.byAttr('data-sl-overlay', 'basket').length, 0);
  assert.equal(hh.one('sl-root').props['data-sl-page'], 'door', '关闭浮层回舞台');
  assert.equal(hh.byClass('sl-scene').length, 0, '关闭后不换成静态页');
  // 小按钮也能开篮子
  await hh.click(hh.oneAttr('data-sl-action', 'open-basket'));
  assert.equal(hh.byAttr('data-sl-basket', '1').length, 1);
  await hh.click(hh.oneAttr('data-sl-action', 'basket-close'));
  assert.equal(hh.state.calls.length, 0, '地图/记忆/邮局/篮子开关都不请求网络');
});

test('渲染 · 戳鲨猪：动作/短句轮换、data-sl-pig-action、~1.6s 回 idle；TgStage 接口与池塘/树/三叶草反馈', async () => {
  const initial = makeHome();
  const hh = makeAwayHarness(homeSnap(initial), null, { tg: true });
  hh.paint();

  // 真实构建里把 place/action/actionKey/active/onActivate/onHot 传给 TgStage
  assert.equal(hh.one('tg-test-stage').props['data-tg-stage'], 'room');
  assert.equal(hh.one('tg-test-stage').props['data-tg-action'], 'idle');
  assert.equal(hh.one('tg-test-stage').props['data-tg-action-key'], '0');
  assert.ok(hh.one('tg-test-stage').props['data-tg-active'].includes('shark'));
  assert.equal(typeof hh.stageProps().onActivate, 'function');
  assert.equal(typeof hh.stageProps().onHot, 'function');
  assert.equal(hh.byClass('tg-hot').length, 6, '标准热点由 TgHot 渲染（data-tg-hot）');

  // 第一次摸：react
  await hh.click(hh.oneAttr('data-tg-hot', 'shark'));
  let w = hh.one('sl-world');
  assert.equal(w.props['data-sl-pig-action'], 'react');
  assert.equal(textOf(hh.oneAttr('data-sl-world-say', '1')), '嗯？摸我做什么。');
  assert.equal(hh.one('tg-test-stage').props['data-tg-action'], 'react');
  assert.equal(hh.one('tg-test-stage').props['data-tg-action-key'], '1');
  assert.equal(hh.stageProps().action, 'react');
  assertClean(hh, '摸猪 react');

  // 再摸：hop（至少 react + hop）
  await hh.click(hh.oneAttr('data-tg-hot', 'shark'));
  w = hh.one('sl-world');
  assert.equal(w.props['data-sl-pig-action'], 'hop');
  assert.equal(textOf(hh.oneAttr('data-sl-world-say', '1')), '今天也想多走两步。');
  assert.equal(hh.stageProps().action, 'hop');
  assert.equal(hh.stageProps().actionKey, 2);
  // 再摸：shy
  await hh.click(hh.oneAttr('data-tg-hot', 'shark'));
  assert.equal(hh.one('sl-world').props['data-sl-pig-action'], 'shy');
  assert.equal(textOf(hh.oneAttr('data-sl-world-say', '1')), '别一直看啦，会害羞。');
  // ~1.6s 后回 idle；短句保留（不突然清空）
  assert.ok(hh.timers().some((t) => t.ms === 1600), '摸猪安排 1.6s 回 idle 的定时器');
  hh.runTimers(1600);
  hh.paint();
  assert.equal(hh.one('sl-world').props['data-sl-pig-action'], 'idle');
  assert.equal(hh.one('tg-test-stage').props['data-tg-action'], 'idle');
  assertClean(hh, '摸猪回 idle');

  // 去院子：池塘→lookup、树→hop、三叶草→hop；canvas 命中与 DOM 热点同动作
  await hh.click(hh.oneAttr('data-tg-hot', 'door'));
  // 用 Canvas onActivate 触发池塘：与 DOM 热点走同一个处理
  hh.stageProps().onActivate('pond');
  hh.paint();
  assert.equal(hh.one('sl-world').props['data-sl-pig-action'], 'lookup');
  assert.equal(textOf(hh.oneAttr('data-sl-world-say', '1')), '池塘里有一条慢吞吞的鱼。');
  assert.equal(hh.stageProps().action, 'lookup');
  assert.equal(hh.stageProps().actionKey, 4);
  hh.runTimers(1600); hh.paint();
  assert.equal(hh.one('sl-world').props['data-sl-pig-action'], 'idle');

  await hh.click(hh.oneAttr('data-tg-hot', 'tree'));
  assert.equal(hh.one('sl-world').props['data-sl-pig-action'], 'hop');
  assert.equal(textOf(hh.oneAttr('data-sl-world-say', '1')), '叶子沙沙响，像在打招呼。');
  hh.runTimers(1600); hh.paint();

  await hh.click(hh.oneAttr('data-tg-hot', 'clover'));
  assert.equal(hh.one('sl-world').props['data-sl-pig-action'], 'hop');
  assert.equal(textOf(hh.oneAttr('data-sl-world-say', '1')), '采了一把三叶草，放进口袋。');
  assert.ok(hh.oneAttr('data-sl-clover', '1'), '三叶草是真实 DOM 按钮');
  assert.equal(hh.oneAttr('data-sl-clover', '1').props['data-tg-hot'], 'clover');
  // 摸猪/池塘/树/三叶草只改表现，不发请求、不改存档
  assert.equal(hh.state.calls.length, 0, '鲨猪与场景物件动作不写接口');
  // 纯函数层面：轮换动作/短句都 ≤26 字，且至少含 react 与 hop
  for (const mode of ['home', 'return']) for (const it of A.slPigCycle(mode, 'room')) {
    assert.ok(Array.from(it.say).length <= 26, '短句 ≤26 字：' + it.say);
  }
  const homeActs = A.slPigCycle('home', 'room').map((x) => x.action);
  assert.ok(homeActs.includes('react') && homeActs.includes('hop'), '至少 react 与 hop');
  assert.deepEqual([...A.slPigCycle('away', 'train')].map((x) => x.action).slice(0, 1), ['lookup'], '火车→lookup');
  assert.deepEqual([...A.slPigCycle('away', 'city')].map((x) => x.action).slice(0, 2), ['celebrate', 'lookup'], '到达城市→celebrate/lookup');
  for (const [mode, place] of [['away', 'train'], ['away', 'city']]) {
    for (const it of A.slPigCycle(mode, place)) assert.ok(Array.from(it.say).length <= 26, '短句 ≤26 字：' + it.say);
  }
  assertClean(hh, '摸猪/院子动作');
});

test('渲染 · 篮子浮层：bag/gate/小按钮打开；放/拿、最多两件、满提示；关闭回舞台；默认不铺主页', async () => {
  const initial = makeHome();
  const server = makeBasketServer(initial);
  const hh = makeAwayHarness(homeSnap(initial), server.fn);
  const offerOf = (key) => hh.byAttr('data-sl-key', key).find((n) => n.props['aria-pressed'] != null);
  const slotOf = (key) => hh.byAttr('data-sl-key', key).find((n) => n.props['data-sl-slot'] != null);
  hh.paint();
  assert.equal(hh.byClass('sl-door').length, 0, '默认主页没有篮子清单');

  // bag 打开；列出 2 格（1 满 1 空）+ 5 件可放
  await hh.click(hh.oneAttr('data-tg-hot', 'bag'));
  const veil = hh.oneAttr('data-sl-overlay', 'basket');
  assert.equal(veil.props['aria-label'], '门口的小篮子');
  assert.equal(hh.byClass('sl-slot').length, 2);
  assert.equal(hh.byClass('sl-slot-filled').length, 1);
  assert.equal(hh.byClass('sl-slot-empty').length, 1);
  assert.equal(hh.byClass('sl-offer').length, 5);
  assert.equal(offerOf('food:apple').props['data-sl-in'], '1');
  assert.equal(offerOf('food:bun').props['data-sl-in'], '0');
  assertClean(hh, '篮子浮层-初始');

  // 放第二件：POST /life/basket {action:'add', key:'food:bun'}；浮层保留，满两件
  await hh.click(offerOf('food:bun'));
  assert.deepEqual(hh.state.calls, [{ path: '/life/basket', body: { action: 'add', key: 'food:bun' } }]);
  assert.equal(hh.byClass('sl-slot-filled').length, 2, '满两件');
  assert.equal(hh.byClass('sl-door-full').length, 1);
  assert.ok(hh.text().includes('满'));
  assert.ok(hh.text().includes('放到门口了。'));
  assert.equal(offerOf('food:bun').props['data-sl-in'], '1');
  assert.equal(offerOf('food:soup').props['aria-disabled'], 'true', '满后其它物品置灰');
  assertClean(hh, '篮子浮层-放满');

  // 满了再点第三件：本地拦截，不发请求
  const callsBefore = hh.state.calls.length;
  await hh.click(offerOf('food:soup'));
  assert.equal(hh.state.calls.length, callsBefore, '满了两件后不再请求');
  assert.ok(hh.text().includes('篮子满了，先拿一件下来吧。'));
  // 点篮子里的物品拿回来：POST remove；浮层保留
  await hh.click(slotOf('food:apple'));
  assert.deepEqual(hh.state.calls[hh.state.calls.length - 1], { path: '/life/basket', body: { action: 'remove', key: 'food:apple' } });
  assert.equal(hh.byClass('sl-slot-filled').length, 1);
  assert.equal(hh.byClass('sl-door-full').length, 0);
  assert.ok(hh.text().includes('拿回屋里了。'));
  assertClean(hh, '篮子浮层-拿回');

  // 关闭：× 回舞台；世界仍在 room；不发额外请求
  await hh.click(hh.oneAttr('data-sl-action', 'basket-close'));
  assert.equal(hh.byAttr('data-sl-overlay', 'basket').length, 0);
  assert.equal(hh.one('sl-root').props['data-sl-page'], 'door');
  assert.equal(hh.one('sl-world').props['data-sl-place'], 'room');
  assert.equal(hh.state.calls.length, callsBefore + 1);

  // 院子 gate 打开同一个浮层；底部「合上篮子」也能关
  await hh.click(hh.oneAttr('data-tg-hot', 'door'));
  await hh.click(hh.oneAttr('data-tg-hot', 'gate'));
  assert.equal(hh.byAttr('data-sl-basket', '1').length, 1);
  await hh.click(buttonByText(hh.tree(), '合上篮子'));
  assert.equal(hh.byAttr('data-sl-basket', '1').length, 0);
  assert.equal(hh.one('sl-world').props['data-sl-place'], 'yard', '关闭后回到打开前的院子');
  assertClean(hh, '篮子关闭回院子');

  // 点遮罩也能关
  await hh.click(hh.oneAttr('data-sl-action', 'open-basket'));
  assert.equal(hh.byAttr('data-sl-basket', '1').length, 1);
  await hh.click(hh.oneAttr('data-sl-overlay', 'basket'));
  assert.equal(hh.byAttr('data-sl-basket', '1').length, 0);

  // 网络失败：保留旧状态、不关浮层、flash + toast
  server.setFail('nope');
  await hh.click(hh.oneAttr('data-sl-action', 'open-basket'));
  const beforeFail = hh.state.calls.length;
  await hh.click(offerOf('food:soup'));
  assert.equal(hh.state.calls.length, beforeFail + 1);
  assert.ok(hh.text().includes('没连上，门口还是原来的样子。'));
  assert.ok(hh.state.toasts.includes('没连上，门口还是原来的样子。'));
  assert.equal(hh.byAttr('data-sl-basket', '1').length, 1, '失败后浮层保留');
  assert.equal(hh.byClass('sl-slot-filled').length, 1, '失败不改篮子');
  assertClean(hh, '篮子失败');
});

test('渲染 · 不在家（明信片未到）：train 舞台 + 鲨猪 + 在路上；点窗外/鲨猪有动作；无倒计时、不泄露城市', async () => {
  const initial = makeAway({ awayInfo: { startedAt: T1, day: 2, postcard: null } });
  const hh = makeAwayHarness(homeSnap(initial), null);
  hh.paint();
  assert.equal(hh.one('sl-root').props['data-sl-scene'], 'away');
  const world = hh.one('sl-world');
  assert.equal(world.props['data-sl-world'], 'away');
  assert.equal(world.props['data-sl-place'], 'train');
  assert.equal(world.props['data-sl-state'], 'away-train');
  assert.equal(textOf(hh.oneAttr('data-sl-world-place', '1')), '在路上');
  assert.ok(hh.text().includes('在路上'), 'HUD 显示「在路上」');
  assert.equal(hh.one('sl-stage-bg').props.src, API_BASE + '/travel/art/train.jpg', '火车舞台底图');
  assert.equal(hh.byClass('sl-pig-fallback').length, 1, '火车上也有鲨猪');
  assert.deepEqual(hh.byAttr('data-tg-hot').map((n) => n.props['data-tg-hot']).sort(), ['shark', 'window'], 'train 热区：鲨猪 + 车窗');
  assert.equal(hh.byAttr('data-sl-postcard').length, 0, '明信片未到，没有明信片入口');
  assert.equal(hh.byAttr('data-sl-parcel').length, 0);
  // 无倒计时/归期/天数承诺；不泄露还没到的城市
  const text = hh.text();
  for (const word of ['还有', '还剩', '归期', '倒计时', '天', '里斯本']) {
    assert.ok(!text.includes(word), 'train 舞台不应出现「' + word + '」');
  }
  assertClean(hh, '火车舞台');

  // 点车窗 → lookup + 短句；点鲨猪 → 火车轮换（lookup/react/shy）
  await hh.click(hh.oneAttr('data-tg-hot', 'window'));
  assert.equal(hh.one('sl-world').props['data-sl-pig-action'], 'lookup');
  assert.equal(textOf(hh.oneAttr('data-sl-world-say', '1')), '窗外的树，一排排往后跑。');
  hh.runTimers(1600); hh.paint();
  assert.equal(hh.one('sl-world').props['data-sl-pig-action'], 'idle');
  await hh.click(hh.oneAttr('data-tg-hot', 'shark'));
  assert.equal(hh.one('sl-world').props['data-sl-pig-action'], 'lookup');
  await hh.click(hh.oneAttr('data-tg-hot', 'shark'));
  assert.equal(hh.one('sl-world').props['data-sl-pig-action'], 'react');
  await hh.click(hh.oneAttr('data-tg-hot', 'shark'));
  assert.equal(hh.one('sl-world').props['data-sl-pig-action'], 'shy');
  assert.ok(hh.text().includes('别一直看啦，会害羞。'), '不在家也不写「它累了」等冲突话');
  assert.equal(hh.state.calls.length, 0, '看窗外/摸猪不发请求');
  // 没有明信片浮层可开
  assert.equal(hh.byAttr('data-sl-overlay', 'postcard').length, 0);
  // 旧静态空家/信封页不出现
  assert.equal(hh.byClass('sl-envelope').length, 0);
  assert.equal(hh.byClass('sl-scene').length, 0);
  assert.equal(hh.byAttr('data-sl-action', 'open-basket').length, 0, '不在家没有篮子按钮');
  assertClean(hh, '火车舞台-动作');
});

test('渲染 · 不在家（明信片已到）：city 舞台用明信片/城市照片 + 鲨猪 + 明信片入口；点开再合上', async () => {
  const initial = makeAway(); // 默认带里斯本明信片
  const hh = makeAwayHarness(homeSnap(initial), null, { tg: true });
  hh.paint();
  const world = hh.one('sl-world');
  assert.equal(world.props['data-sl-world'], 'away');
  assert.equal(world.props['data-sl-place'], 'city');
  assert.equal(world.props['data-sl-state'], 'away-city');
  assert.equal(hh.one('tg-test-stage').props['data-tg-stage'], 'city');
  assert.equal(hh.one('tg-test-stage').props['data-tg-city'], API_BASE + '/travel/photo/lisbon.jpg', 'city 舞台用明信片城市照片作底图');
  assert.equal(hh.stageProps().place, 'city');
  assert.equal(hh.stageProps().cityPhoto, API_BASE + '/travel/photo/lisbon.jpg');
  assert.equal(textOf(hh.oneAttr('data-sl-world-place', '1')), '在里斯本', '明信片到了才显示城市名');
  assert.ok(hh.text().includes('在里斯本'));
  assert.equal(hh.byClass('sl-pig-fallback').length, 0, '真实 TgStage 由 Canvas 画鲨猪');
  assert.deepEqual(hh.byAttr('data-tg-hot').map((n) => n.props['data-tg-hot']).sort(), ['postcard', 'shark', 'view'], 'city 热区：明信片 + 看风景 + 鲨猪');
  const card = hh.oneAttr('data-sl-postcard', '1');
  assert.equal(card.props['data-tg-hot'], 'postcard');
  assert.equal(card.props['aria-label'], '看明信片');
  assert.equal(hh.one('sl-obj-art').props.src, API_BASE + '/travel/photo/lisbon.jpg', '明信片入口用明信片图/城市照片');
  assert.ok(!hh.text().includes('还有'), '无倒计时');
  assert.ok(!hh.text().includes('归期'));
  assertClean(hh, '城市舞台');

  // 看风景 → celebrate + 短句；回 idle
  await hh.click(hh.oneAttr('data-tg-hot', 'view'));
  assert.equal(hh.one('sl-world').props['data-sl-pig-action'], 'celebrate');
  assert.equal(textOf(hh.oneAttr('data-sl-world-say', '1')), '这里的风，和家里不一样。');
  hh.runTimers(1600); hh.paint();
  assert.equal(hh.one('sl-world').props['data-sl-pig-action'], 'idle');

  // 鲨猪轮换：celebrate → lookup → react
  await hh.click(hh.oneAttr('data-tg-hot', 'shark'));
  assert.equal(hh.one('sl-world').props['data-sl-pig-action'], 'celebrate');
  await hh.click(hh.oneAttr('data-tg-hot', 'shark'));
  assert.equal(hh.one('sl-world').props['data-sl-pig-action'], 'lookup');
  assert.equal(textOf(hh.oneAttr('data-sl-world-say', '1')), '这里的风景，想给你看看。');
  hh.runTimers(1600); hh.paint();

  // 点明信片 → 现有明信片浮层；合上回城市舞台
  await hh.click(hh.oneAttr('data-tg-hot', 'postcard'));
  assert.equal(hh.byAttr('data-sl-overlay', 'postcard').length, 1);
  const cardText = hh.text();
  for (const phrase of ['途中寄来的明信片', '里斯本', '今天海风很大，我在坡上吃了蛋挞。', '坡上的黄色电车']) {
    assert.ok(cardText.includes(phrase), '明信片浮层应出现：' + phrase);
  }
  assert.ok(hh.byClass('sl-postcard-city')[0] && textOf(hh.byClass('sl-postcard-city')[0]).includes('里斯本'));
  assertClean(hh, '明信片浮层');
  await hh.click(hh.oneAttr('data-sl-postcard-close', '1'));
  assert.equal(hh.byAttr('data-sl-overlay', 'postcard').length, 0);
  assert.equal(hh.one('sl-root').props['data-sl-page'], 'door', '合上明信片回世界');
  assert.equal(hh.one('sl-world').props['data-sl-place'], 'city', '仍是城市舞台');
  assert.equal(hh.state.calls.length, 0, '看风景/摸猪/看明信片都不发请求');
});

function worldPendingReturns() {
  const r1 = makeReturn({ id: 'ret-lisbon', seen: false });
  const r2 = makeReturn({ id: 'ret-porto', seen: false, cityId: 'porto', cityName: '波尔图', title: '海边的旧书店' });
  return { r1, r2 };
}

test('渲染 · 归来包裹：room 舞台 + 可点包裹；点包裹→see→手账浮层；紧凑/翻开/关闭回场景；不整页替换', async () => {
  const { r1 } = worldPendingReturns();
  const initial = makeHome({ latestReturn: r1, returns: [r1], unseenReturns: 1 });
  const server = makeReturnServer(initial);
  const hh = makeAwayHarness(homeSnap(initial), server.fn);
  hh.paint();

  // 未读归来：还是小院舞台，不是旧静态 return 页
  assert.equal(hh.one('sl-root').props['data-sl-page'], 'door');
  assert.equal(hh.one('sl-root').props['data-sl-scene'], 'return');
  const world = hh.one('sl-world');
  assert.equal(world.props['data-sl-world'], 'return');
  assert.equal(world.props['data-sl-place'], 'room');
  assert.equal(world.props['data-sl-state'], 'return-parcel');
  assert.equal(hh.byClass('sl-world-stage').length, 1);
  assert.equal(hh.byClass('sl-pig-fallback').length, 1, '归来时鲨猪也在');
  assert.equal(hh.byClass('sl-scene').length, 0, '不再整页换静态 return 页');
  assert.equal(hh.byClass('sl-parcel').length, 0);
  assert.ok(!hh.text().includes('它回来了'), '不整页替换成旧的「它回来了」');
  const parcel = hh.oneAttr('data-sl-parcel', '1');
  assert.ok(parcel, '舞台上有可点包裹');
  assert.equal(parcel.props['data-tg-hot'], 'parcel');
  assert.equal(parcel.props['data-sl-return'], 'ret-lisbon');
  assert.equal(parcel.props['aria-label'], '拆开包裹');
  assert.equal(hh.one('sl-obj-art').props.src, API_BASE + '/life/art/parcel.png', '包裹用 parcel 资源');
  assert.ok(hh.text().includes('包裹'));
  assert.equal(textOf(hh.oneAttr('data-sl-world-say', '1')), '门口有个包裹，拆开看看吧。');
  assert.equal(hh.byAttr('data-sl-story').length, 0, '没点包裹前不展示手账');
  assert.equal(hh.byAttr('data-sl-overlay', 'story').length, 0);
  assert.ok(!hh.text().includes('坡上的黄色电车'), '没点包裹前不剧透手账');
  // 其它热点仍可达：地图/照片/篮子/邮局/门
  assert.deepEqual(hh.byAttr('data-tg-hot').map((n) => n.props['data-tg-hot']).sort(),
    ['bag', 'door', 'map', 'parcel', 'passport', 'photo', 'shark'], 'room 热点 + 包裹');
  assertClean(hh, '归来包裹场景');

  // 点包裹：先 /life/see，再 /life/voice；打开手账浮层，但仍是舞台上的浮层
  await hh.click(parcel);
  assert.equal(hh.state.calls[0].path, '/life/see');
  assert.deepEqual(hh.state.calls[0].body, { id: 'ret-lisbon' });
  assert.equal(server.seeCalls, 1);
  assert.equal(server.voiceCalls, 1, '拆开后静默试一次 voice');
  assert.ok(hh.state.calls.some((c) => c.path === '/life/voice'), 'voice 在 see 之后发出');
  assert.equal(hh.one('sl-root').props['data-sl-page'], 'door', '手账是舞台浮层，不换页');
  assert.equal(hh.byAttr('data-sl-overlay', 'story').length, 1);
  assert.equal(hh.byAttr('data-sl-story', 'ret-lisbon').length, 1);
  const story = hh.one('sl-story');
  assert.equal(story.props['data-sl-story'], 'ret-lisbon');
  assert.equal(story.props['data-sl-expanded'], '0', '默认紧凑');
  const compact = hh.text();
  for (const phrase of ['里斯本 · 坡上的黄色电车', '海风很大，我把苹果留到了最后一口。', '它自己写的', '翻开手账', '回小院']) {
    assert.ok(compact.includes(phrase), '紧凑手账应出现：' + phrase);
  }
  assert.ok(!compact.includes('坡很陡，我走得很慢。'), '默认折叠：不展开更多短句');
  assert.ok(!compact.includes('它开始喜欢在窗边晒太阳。'), '默认折叠：不展开变化/约定');
  assert.equal(hh.byClass('sl-photo-img').length, 1, '紧凑手账有照片');
  assert.equal(hh.one('sl-photo-img').props.src, PHOTO);
  assert.equal(hh.one('sl-photo-img').props.loading, 'eager', '手账照片是唯一 eager 大图（保留 V3.1 体验）');
  assertClean(hh, '手账浮层紧凑');

  // 点「翻开手账」→ 展开更多短句 + 卡片；再点合上
  await hh.click(hh.oneAttr('data-sl-action', 'story-more'));
  assert.equal(hh.one('sl-story').props['data-sl-expanded'], '1');
  assert.equal(hh.byClass('sl-story-open').length, 1);
  let openText = hh.text();
  for (const phrase of ['坡很陡，我走得很慢。', '路上认识的', '织毛衣的奶奶', '带回来的小东西', '旧车票', '它开始喜欢在窗边晒太阳。', '下次想去看海。']) {
    assert.ok(openText.includes(phrase), '翻开手账应出现：' + phrase);
  }
  assertClean(hh, '手账浮层翻开');
  await hh.click(hh.oneAttr('data-sl-action', 'story-more'));
  assert.equal(hh.one('sl-story').props['data-sl-expanded'], '0');

  // × 关闭手账：回到场景；已 seen，包裹消失；世界回 home；没有整页替换
  await hh.click(hh.oneAttr('data-sl-action', 'story-close'));
  assert.equal(hh.byAttr('data-sl-overlay', 'story').length, 0);
  assert.equal(hh.byAttr('data-sl-story').length, 0);
  assert.equal(hh.one('sl-root').props['data-sl-page'], 'door');
  assert.equal(hh.one('sl-world').props['data-sl-world'], 'home', '都看过了，包裹消失');
  assert.equal(hh.one('sl-world').props['data-sl-state'], 'home-room');
  assert.equal(hh.byAttr('data-sl-parcel').length, 0);
  assert.equal(hh.byClass('sl-scene').length, 0);
  assert.equal(hh.one('sl-world').props['data-sl-pig-action'], 'idle');
  assert.equal(hh.state.calls.filter((c) => c.path === '/life/see').length, 1, '只标一次 seen');
  // 回到「记忆」里仍可重看这份手账（已看过不再发 see/voice）
  await hh.click(hh.oneAttr('data-sl-tab', 'memory'));
  assert.equal(hh.byClass('sl-album-card').length, 1);
  await hh.click(hh.oneAttr('data-sl-return', 'ret-lisbon'));
  assert.equal(hh.one('sl-story').props['data-sl-expanded'], '0');
  assert.equal(hh.state.calls.filter((c) => c.path === '/life/see').length, 1, '记忆重看不再 see');
  assertClean(hh, '记忆重看');
});

test('渲染 · 归来多份：第一份关闭后包裹继续；第二份打开/回小院后消失；voice 只试一次', async () => {
  const { r1, r2 } = worldPendingReturns();
  const initial = makeHome({ latestReturn: r1, returns: [r1, r2], unseenReturns: 2 });
  const server = makeReturnServer(initial);
  const hh = makeAwayHarness(homeSnap(initial), server.fn);
  hh.paint();
  assert.equal(hh.one('sl-world').props['data-sl-world'], 'return');
  assert.equal(hh.oneAttr('data-sl-parcel', '1').props['data-sl-return'], 'ret-lisbon');

  // 第一份 → 手账显示「还有 1 份没拆」；关闭后包裹继续（下一份）
  await hh.click(hh.oneAttr('data-sl-parcel', '1'));
  assert.equal(hh.byAttr('data-sl-story', 'ret-lisbon').length, 1);
  assert.ok(hh.text().includes('还有 1 份没拆。'));
  await hh.click(hh.oneAttr('data-sl-action', 'story-close'));
  assert.equal(hh.byAttr('data-sl-overlay', 'story').length, 0);
  assert.equal(hh.one('sl-world').props['data-sl-world'], 'return', '还有未读，仍是归来态');
  assert.equal(hh.one('sl-world').props['data-sl-state'], 'return-parcel');
  const second = hh.oneAttr('data-sl-parcel', '1');
  assert.ok(second, '第二份包裹继续留在小屋');
  assert.equal(second.props['data-sl-return'], 'ret-porto');
  assert.equal(hh.byAttr('data-sl-story').length, 0);

  // 第二份 → 这次用「回小院」关闭；包裹消失，回 home
  await hh.click(second);
  assert.equal(hh.byAttr('data-sl-story', 'ret-porto').length, 1);
  assert.ok(hh.text().includes('波尔图 · 海边的旧书店'));
  assert.ok(!hh.text().includes('还有 '), '最后一份不再显示还有');
  assert.equal(server.voiceCalls, 2, '每份归来各试一次 voice；服务端只允许一次，第二份保留模板便条');
  assert.ok(!hh.text().includes('它自己写的'), '第二份没有 model 便条');
  await hh.click(hh.oneAttr('data-sl-action', 'home'));
  assert.equal(hh.one('sl-root').props['data-sl-page'], 'door', '回小院是回场景，不是换页');
  assert.equal(hh.byAttr('data-sl-overlay', 'story').length, 0);
  assert.equal(hh.one('sl-world').props['data-sl-world'], 'home');
  assert.equal(hh.byAttr('data-sl-parcel').length, 0);
  assert.equal(hh.byClass('sl-scene').length, 0);
  assert.equal(hh.state.calls.filter((c) => c.path === '/life/see').length, 2);
  assertClean(hh, '两份包裹');
});

test('渲染 · 包裹失败与 voice 失败：保留包裹/手账，不丢旧状态', async () => {
  // see 失败：保留包裹、不打开手账、不试 voice、flash + toast
  const { r1 } = worldPendingReturns();
  const initial = makeHome({ latestReturn: r1, returns: [r1], unseenReturns: 1 });
  const failServer = makeReturnServer(initial, { seeFails: true });
  const hh = makeAwayHarness(homeSnap(initial), failServer.fn);
  hh.paint();
  await hh.click(hh.oneAttr('data-sl-parcel', '1'));
  assert.equal(failServer.seeCalls, 1);
  assert.equal(failServer.voiceCalls, 0, 'see 失败不试 voice');
  assert.equal(hh.byAttr('data-sl-overlay', 'story').length, 0, 'see 失败不打开手账');
  assert.equal(hh.byAttr('data-sl-parcel', '1').length, 1, '包裹保留');
  assert.equal(hh.one('sl-world').props['data-sl-world'], 'return');
  assert.ok(hh.text().includes('没连上，这条先记着还没拆。'));
  assert.ok(hh.state.toasts.includes('没连上，这条先记着还没拆。'));
  assert.equal(hh.oneAttr('data-sl-parcel', '1').props.disabled, false, '失败后可以再点');
  assertClean(hh, '包裹 see 失败');

  // voice 失败：手账照常打开且保留模板便条，不弹错；之后重看也不重试 voice
  const vs = makeReturnServer(initial, { voiceFails: true });
  const vh = makeAwayHarness(homeSnap(initial), vs.fn);
  vh.paint();
  await vh.click(vh.oneAttr('data-sl-parcel', '1'));
  assert.equal(vs.seeCalls, 1);
  assert.equal(vs.voiceCalls, 1);
  assert.equal(vh.byAttr('data-sl-overlay', 'story').length, 1, 'voice 失败不影响手账打开');
  assert.ok(vh.text().includes('篮子里的苹果我路上吃了。'), '模板便条保留');
  assert.ok(!vh.text().includes('它自己写的'), '没有 model 便条就不打 model 标');
  assert.ok(!vh.byAttr('data-sl-flash').some((n) => textOf(n).includes('没连上')), 'voice 失败静默，不弹错');
  assert.ok(!vh.state.toasts.some((t) => t.includes('没连上')), 'voice 失败不 toast');
  assert.equal(vh.byAttr('data-sl-flash').length <= 1, true);
  await vh.click(vh.oneAttr('data-sl-action', 'story-close'));
  await vh.click(vh.oneAttr('data-sl-tab', 'memory'));
  await vh.click(vh.oneAttr('data-sl-return', 'ret-lisbon'));
  assert.equal(vs.voiceCalls, 1, '重看已看过的归来不再试 voice');
  assert.equal(vs.seeCalls, 1);
  assertClean(vh, 'voice 失败重看');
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
  assert.equal(hh.one('sl-world').props['data-sl-world'], 'home');
  assert.equal(hh.byAttr('data-sl-parcel').length, 0, '都看过了，小屋门口没有包裹');
  assert.ok(!hh.text().includes('翻翻记忆相册 →'), 'V4 不再用长列表链接');
  assert.ok(hh.byClass('sl-world-stage').length === 1, '主界面是舞台');

  await hh.click(hh.oneAttr('data-sl-tab', 'memory'));
  assert.ok(hh.text().includes('记忆相册'));
  assert.ok(!hh.text().includes('它带回来的照片和故事'), '相册页只留短标题，不写第二句');
  assert.ok(!hh.text().includes('把想让它带上的东西放在门口'), '记忆页不出现门口提示');
  assert.equal(hh.byClass('sl-album-card').length, 2);
  assert.deepEqual(hh.byClass('sl-album-card').map((n) => n.props['data-sl-return']), ['ret-new', 'ret-old'], '按投影顺序（新→旧）');
  assert.equal(hh.byClass('sl-album-new').length, 0, '都已看过，不显示还没拆');
  // 相册卡片只留：照片 + 标题 + 日期；不再有摘要/便条/城市小字
  assert.equal(hh.byClass('sl-album-note').length, 0, '相册卡片不再渲染摘要');
  assert.deepEqual(hh.byClass('sl-album-sub').map((n) => textOf(n)), ['9月12日', '9月12日'], '只保留日期');
  const albumText = hh.text();
  assert.ok(albumText.includes('坡上的黄色电车'));
  assert.ok(albumText.includes('海边的旧书店'));
  assert.ok(!albumText.includes('篮子里的苹果我路上吃了。'), '相册列表不显示摘要/便条');
  assert.ok(!albumText.includes('坡很陡，我走得很慢。'), '相册列表不显示正文短句');
  assertClean(hh, '相册列表');

  // 翻开旧的那页：默认仍是紧凑手账（照片+标题+1 句+小图）；照片缺 src → 回退城市照片
  await hh.click(hh.oneAttr('data-sl-return', 'ret-old'));
  assert.equal(hh.byClass('sl-story').length, 1);
  assert.equal(hh.byClass('sl-story-open').length, 0, '相册点开先是紧凑手账');
  let text = hh.text();
  for (const phrase of ['波尔图 · 海边的旧书店', '旧书店的门口', '小贝壳', '翻开手账', '← 回到相册']) {
    assert.ok(text.includes(phrase), '相册紧凑详情应出现：' + phrase);
  }
  assert.ok(!text.includes('带回来的小东西'), '默认折叠：不展开物件卡片');
  assert.ok(!text.includes('贴在耳朵上能听见海。'), '默认折叠：不展开物件注脚');
  assert.equal(hh.one('sl-photo-img').props.src, API_BASE + '/travel/photo/porto.jpg', '缺 photo.src 回退城市照片');
  assert.equal(hh.byClass('sl-card-friend').length, 0);
  assert.equal(hh.byClass('sl-card-change').length, 0);
  assert.equal(hh.byClass('sl-card-promise').length, 0);
  assert.equal(hh.byClass('sl-card-keep').length, 0, '物件卡在展开后才出现');
  assert.equal(hh.byClass('sl-peek').length, 1, '默认小图只有物件（无好友/客人）');
  assert.equal(hh.oneAttr('data-sl-peek', 'keepsake').props['title'], '小贝壳');
  assert.ok(!text.includes('它自己写的'), '旧便条保持模板样式');
  assert.equal(hh.state.calls.length, 0, '重看已看过的一页不发 see，也不额外发 voice');
  assertClean(hh, '相册紧凑详情');

  // 翻开：无好友/变化/约定时只出现物件卡；物件注脚可读
  await hh.click(hh.oneAttr('data-sl-action', 'story-more'));
  assert.equal(hh.byClass('sl-story-open').length, 1);
  text = hh.text();
  for (const phrase of ['带回来的小东西', '小贝壳', '来自波尔图', '贴在耳朵上能听见海。']) {
    assert.ok(text.includes(phrase), '相册翻开后应出现：' + phrase);
  }
  assert.equal(hh.byClass('sl-card-friend').length, 0);
  assert.equal(hh.byClass('sl-card-change').length, 0);
  assert.equal(hh.byClass('sl-card-promise').length, 0);
  assert.equal(hh.byClass('sl-card-keep').length, 1);
  assertClean(hh, '相册翻开详情');

  // 回到相册（重置折叠）
  await hh.click(buttonByText(hh.tree(), '← 回到相册'));
  assert.equal(hh.byClass('sl-album-card').length, 2);
  await hh.click(hh.oneAttr('data-sl-return', 'ret-old'));
  assert.equal(hh.byClass('sl-story-open').length, 0, '返回相册再点开时恢复默认紧凑');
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
  assert.ok(!hh.text().includes('把想让它带上的东西放在门口'), '记忆页不重复门口提示');
  assert.equal(hh.byClass('sl-album-card').length, 0);
  assertClean(hh, '相册空态');

  // 地图：底图 + 只有带坐标的图钉；点图钉/名字切换
  await hh.click(hh.oneAttr('data-sl-tab', 'map'));
  assert.ok(hh.text().includes('它去过的地方'));
  assert.ok(!hh.text().includes('地图上只插它真的去过的图钉'), '地图页只留短标题');
  assert.ok(!hh.text().includes('把想让它带上的东西放在门口'), '地图页不重复门口提示');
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
  assert.ok(hh.text().includes('架子还空着。'));
  assert.ok(!hh.text().includes('摆一件它带回来的东西吧'), '架子空态只留一行');
  assert.ok(!hh.text().includes('它带回来的小东西，摆出来就是家里的样子。'), '物件架只留短标题');
  assert.ok(!hh.text().includes('把想让它带上的东西放在门口'), '物件架页不重复门口提示');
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
  assert.ok(!hh.text().includes('它带回来的小东西，摆出来就是家里的样子。'), '物件架只留短标题');
  assert.equal(hh.byClass('sl-shelf-item').length, 1);
  assert.equal(hh.byClass('sl-keep').length, 3);
  assert.equal(hh.byClass('sl-keep').filter((n) => clsOf(n).includes('sl-on')).length, 1);
  assert.equal(hh.byClass('sl-shelf-count')[0] ? textOf(hh.byClass('sl-shelf-count')[0]) : '', '已经摆出来 1 件最多六件');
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

  // 字段残缺：仍能渲染一个安静的小院世界，不崩、不发请求
  const partial = makeAwayHarness({ phase: 'idle', secondLife: {} }, null);
  assert.doesNotThrow(() => partial.paint());
  assert.equal(partial.one('sl-root').props['data-sl-scene'], 'home');
  assert.equal(partial.one('sl-world').props['data-sl-place'], 'room');
  assert.equal(partial.one('sl-world').props['data-sl-world'], 'home');
  assert.ok(partial.text().includes('摸摸我，或者去院子里看看。'));
  assert.equal(partial.byAttr('data-sl-parcel').length, 0);
  assert.equal(partial.byClass('sl-slot').length, 0, '默认不铺篮子清单');
  assert.equal(partial.byClass('sl-offer').length, 0);
  // 点 bag 打开空篮子：两格空位 + 安静空态
  await partial.click(partial.oneAttr('data-tg-hot', 'bag'));
  assert.equal(partial.byAttr('data-sl-basket', '1').length, 1);
  assert.equal(partial.byClass('sl-slot').length, 2);
  assert.equal(partial.byClass('sl-offer').length, 0);
  assert.ok(partial.text().includes('门口还没有能放的东西。'));
  assert.equal(partial.state.calls.length, 0);
  await partial.click(partial.oneAttr('data-sl-action', 'basket-close'));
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
  assert.equal(dirty.one('sl-root').props['data-sl-scene'], 'return', '有未拆的 r1 → 归来态');
  assert.equal(dirty.one('sl-world').props['data-sl-world'], 'return');
  assert.equal(dirty.one('sl-world').props['data-sl-place'], 'room');
  assert.equal(dirty.byAttr('data-sl-parcel', '1').length, 1, '有未读 → 舞台上有包裹');
  assert.ok(dirty.text().includes('门口有个包裹，拆开看看吧。'));
  assert.ok(!dirty.text().includes('它回来了'), '不整页换成旧静态归来页');
  assert.equal(dirty.byAttr('data-sl-action', 'unpack').length, 0, '旧的静态拆包按钮不再出现');
  assert.equal(dirty.byClass('sl-parcel-opening').length, 0);
  assertClean(dirty, '脏 secondLife');
});

test('渲染 · 页签顺序与 V4 轻提示：门口=小院世界，SL_HINT 横幅收起；其它页签不重复', async () => {
  const seenRet = makeReturn({ id: 'ret-old', seen: true });
  const initial = makePostHome({ stamps: 30 });
  initial.latestReturn = seenRet;
  initial.returns = [seenRet];
  initial.unseenReturns = 0;
  initial.keepsakes = [makeKeepsake({ id: 'ticket', placed: false })];
  initial.shelf = [];
  const hh = makeAwayHarness(homeSnap(initial), null);
  hh.paint();
  const HINT = A.SL_HINT;
  assert.equal(hh.one('sl-root').props['data-sl-page'], 'door');
  // V4：世界页收起长提示横幅，第一眼是舞台；提示交给鲨猪短句与热点标签
  assert.equal(hh.byClass('sl-hint').length, 0, '世界页不再放 SL_HINT 横幅');
  assert.ok(!hh.text().includes(HINT), '世界页不出现长提示');
  assert.equal(hh.byClass('sl-world-stage').length, 1, '门口第一屏是舞台');
  assert.equal(hh.byClass('sl-tabs').length, 1);
  // 邮局页签在门口之后；5 个页签顺序固定
  const tabBtns = hh.byClass('sl-tab');
  assert.deepEqual(tabBtns.map((b) => b.props['data-sl-tab']), ['door', 'post', 'memory', 'map', 'shelf']);
  assert.deepEqual(tabBtns.map((b) => textOf(b)), ['🏠门口', '📮邮局', '📷记忆', '🗺️地图', '🧸物件架']);
  assertClean(hh, '世界页无横幅');

  // 记忆页
  await hh.click(hh.oneAttr('data-sl-tab', 'memory'));
  assert.equal(hh.one('sl-root').props['data-sl-page'], 'memory');
  assert.equal(hh.byClass('sl-hint').length, 0, '记忆页不显示提示');
  assert.ok(!hh.text().includes(HINT));
  assert.ok(hh.text().includes('记忆相册'));
  assertClean(hh, '记忆页无提示');

  // 地图页
  await hh.click(hh.oneAttr('data-sl-tab', 'map'));
  assert.equal(hh.byClass('sl-hint').length, 0);
  assert.ok(!hh.text().includes(HINT));
  assertClean(hh, '地图页无提示');

  // 物件架页
  await hh.click(hh.oneAttr('data-sl-tab', 'shelf'));
  assert.equal(hh.byClass('sl-hint').length, 0);
  assert.ok(!hh.text().includes(HINT));
  assertClean(hh, '物件架页无提示');

  // 邮局页：尤其不要出现篮子提示
  await hh.click(hh.oneAttr('data-sl-tab', 'post'));
  assert.equal(hh.one('sl-root').props['data-sl-page'], 'post');
  assert.equal(hh.byClass('sl-hint').length, 0, '邮局页不显示提示');
  assert.ok(!hh.text().includes(HINT));
  assert.ok(hh.text().includes('旅行邮局'));
  assertClean(hh, '邮局页无提示');

  // 回门口：仍是世界、仍无长横幅；从场景热点进记忆
  await hh.click(hh.oneAttr('data-sl-tab', 'door'));
  assert.equal(hh.byClass('sl-world-stage').length, 1);
  assert.equal(hh.byClass('sl-hint').length, 0);
  assert.ok(!hh.text().includes(HINT));
  await hh.click(hh.oneAttr('data-tg-hot', 'photo'));
  assert.equal(hh.one('sl-root').props['data-sl-page'], 'memory');
  assert.equal(hh.byClass('sl-album-card').length, 1);
  assert.equal(hh.byClass('sl-hint').length, 0);
  assert.equal(hh.state.calls.length, 0, '纯浏览不发写请求');
  assert.equal(hh.state.toasts.length, 0);
  assertClean(hh, '轻提示收尾');
});

test('渲染 · 摆件：舞台玄关小架子最多 3 件；未摆出时不出空架；不挡热点', async () => {
  const four = ['a', 'b', 'c', 'd'].map((id) => makeKeepsake({ id, name: '物件' + id, placed: true, image: '', fromCity: '路上' }));
  const homeBase = makeHome({
    shelf: four.slice(0, 3).map((k) => ({ id: k.id, name: k.name, image: '', fromCity: k.fromCity, note: k.note })),
    keepsakes: four,
  });
  const hh = makeAwayHarness(homeSnap(homeBase), null);
  hh.paint();
  assert.equal(hh.one('sl-root').props['data-sl-scene'], 'home');
  assert.equal(hh.byClass('sl-world-decor').length, 1, '有摆出物件时出现玄关小架子');
  assert.equal(textOf(hh.one('sl-world-decor-label')), '玄关', '小架子有「玄关」小签');
  assert.deepEqual(hh.byClass('sl-decor-item').map((n) => n.props['data-sl-decor-item']), ['a', 'b', 'c'], '舞台最多显示前 3 件');
  assert.equal(hh.byClass('sl-decor-item').length, 3);
  // 小架子是横向搁板，不是 1 格竖条；3 件时渲染 3 个格子
  assert.equal(hh.byClass('sl-decor-board').length, 1);
  assert.equal(hh.byClass('sl-decor-ledge').length, 1);
  // 摆件图按 object-<id>.jpg 拼；破图回退 emoji
  const decoImg = hh.byClass('sl-decor-img')[0];
  assert.ok(decoImg && decoImg.type === 'img');
  assert.equal(decoImg.props.src, API_BASE + '/life/art/object-a.jpg');
  decoImg.props.onError();
  hh.paint();
  assert.equal(hh.byClass('sl-decor-emoji').length, 1, '摆件图加载不出来时回退 emoji');
  // 仍是世界舞台（不是旧静态页）；摆件不新增可操作篮子
  assert.equal(hh.one('sl-world').props['data-sl-place'], 'room');
  assert.equal(hh.byClass('sl-titlecard').length, 0, '不再有旧大标题卡');
  assert.equal(hh.byClass('sl-door').length, 0, '不默认铺篮子清单');
  assert.equal(hh.byClass('sl-slot').length, 0);
  assertClean(hh, 'home 摆件');

  // 不在家（城市/火车）：玄关不搬到旅途舞台（玄关只在家的小屋/小院），也不新增可操作篮子
  const away = makeAway({
    shelf: [{ id: 'shell', name: '小贝壳', image: '', fromCity: '海边', note: '' }],
    keepsakes: [makeKeepsake({ id: 'shell', placed: true })],
  });
  const ah = makeAwayHarness(homeSnap(away), null);
  ah.paint();
  assert.equal(ah.one('sl-root').props['data-sl-scene'], 'away');
  assert.equal(ah.one('sl-world').props['data-sl-place'], 'city');
  assert.equal(ah.byClass('sl-world-decor').length, 0, '旅途舞台不显示玄关小架子');
  assert.equal(ah.byClass('sl-decor-item').length, 0);
  assert.ok(ah.text().includes('在里斯本'));
  assert.equal(ah.byClass('sl-slot').length, 0, '摆件不会变出可操作篮子');
  assert.equal(ah.byClass('sl-scene').length, 0, '不再用旧静态场景');
  assertClean(ah, 'away 无玄关');

  // 没摆出：不出现空架子
  const none = makeHome({ shelf: [], keepsakes: [makeKeepsake({ id: 'ticket', placed: false })] });
  const nh = makeAwayHarness(homeSnap(none), null);
  nh.paint();
  assert.equal(nh.byClass('sl-world-decor').length, 0, '没有摆出物件时不出现空架子');
  assert.equal(nh.byClass('sl-decor').length, 0);
  assert.equal(nh.byClass('sl-decor-item').length, 0);
  assertClean(nh, 'home 无摆件');
});

test('渲染 · 手账折叠（包裹浮层）：没有便条时默认取 lines[0]；同行者台词/物件注脚收在展开里', async () => {
  const ret = makeReturn({
    note: '',
    lines: ['第一句：街角的面包香。', '第二句：电车慢慢爬坡。', '第三句：海风把帽子吹歪了。'],
    guest: { id: 'station_cat', name: '车站的橘猫', role: '站台常客', image: '', line: '它蹲在行李旁边，看了我很久。' },
    noteSource: 'template', voicePending: false,
  });
  const initial = makeHome({
    latestReturn: ret, returns: [ret], unseenReturns: 1,
    keepsakes: [makeKeepsake({ id: 'ticket', placed: false })], shelf: [],
  });
  const server = makeReturnServer(initial);
  const hh = makeAwayHarness(homeSnap(initial), server.fn);
  hh.paint();
  await hh.click(hh.oneAttr('data-sl-parcel', '1'));
  assert.equal(server.voiceCalls, 0, '没有便条时不发 voice');
  let text = hh.text();
  assert.equal(hh.byAttr('data-sl-overlay', 'story').length, 1, '点包裹后在舞台上打开手账浮层');
  assert.equal(hh.one('sl-lead').props['data-sl-lead'], 'line');
  assert.equal(textOf(hh.one('sl-lead')), '第一句：街角的面包香。');
  assert.equal(countOf(text, '第一句：街角的面包香。'), 1);
  for (const hidden of ['第二句：电车慢慢爬坡。', '第三句：海风把帽子吹歪了。', '它蹲在行李旁边，看了我很久。', '站台常客']) {
    assert.ok(!text.includes(hidden), '默认折叠不出现：' + hidden);
  }
  assert.equal(hh.byClass('sl-peek').length, 3, '默认小图：朋友 + 同行者 + 物件');
  assert.deepEqual(hh.byClass('sl-peek').map((n) => n.props['data-sl-peek']), ['friend', 'guest', 'keepsake']);
  assert.equal(hh.byClass('sl-card').length, 0);
  assertClean(hh, 'no-note 默认');

  await hh.click(hh.oneAttr('data-sl-action', 'story-more'));
  assert.equal(hh.byClass('sl-line').length, 2, '默认已用 lines[0]，展开只补其余 2 句');
  text = hh.text();
  for (const phrase of ['第二句：电车慢慢爬坡。', '第三句：海风把帽子吹歪了。', '同行的', '车站的橘猫', '站台常客', '它蹲在行李旁边，看了我很久。']) {
    assert.ok(text.includes(phrase), '展开应出现：' + phrase);
  }
  assert.equal(countOf(text, '第一句：街角的面包香。'), 1, '默认那句不重复');
  assert.ok(!text.includes('它写的便条'), '不再有「它写的便条」大纸标题');
  assert.equal(hh.byClass('sl-scene').length, 0, '手账始终是舞台浮层，不整页替换');
  assertClean(hh, 'no-note 展开');
});

test('渲染 · 拆包进行中：点包裹后禁用并进 busy 态；see 回来立刻在舞台上打开手账，不提前剧透', async () => {
  const ret = makeReturn();
  const initial = makeHome({
    latestReturn: ret, returns: [ret], unseenReturns: 1,
    keepsakes: [makeKeepsake({ id: 'ticket', placed: false })], shelf: [],
  });
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const base = makeReturnServer(initial);
  const server = async (path, body) => { await gate; return base.fn(path, body); };
  const hh = makeAwayHarness(homeSnap(initial), server);
  hh.paint();

  const btn = hh.oneAttr('data-sl-parcel', '1');
  assert.equal(btn.props['aria-label'], '拆开包裹');
  const ev = { target: btn, currentTarget: btn, preventDefault() {}, stopPropagation() {} };
  const pending = btn.props.onClick(ev);
  await Promise.resolve();
  await Promise.resolve();
  hh.paint();
  // 等待 see 时：包裹按钮禁用 + busy 态；不提前打开手账
  assert.equal(hh.oneAttr('data-sl-parcel', '1').props.disabled, true, '拆包中不重复点');
  assert.ok(clsOf(hh.oneAttr('data-sl-parcel', '1')).includes('sl-obj-busy'));
  assert.equal(hh.byAttr('data-sl-overlay', 'story').length, 0, '反馈期间不提前显示手账');
  assert.equal(hh.byClass('sl-story').length, 0);
  assert.equal(hh.one('sl-world').props['data-sl-world'], 'return', '等待时仍在归来场景');
  assertClean(hh, '拆包进行中');

  release();
  await pending;
  await new Promise((resolve) => setTimeout(resolve, 0));
  hh.paint();
  assert.equal(hh.byAttr('data-sl-overlay', 'story').length, 1, 'see 回来立刻在舞台上打开手账');
  assert.equal(hh.byClass('sl-story').length, 1);
  assert.ok(hh.text().includes('翻开手账'));
  assert.equal(hh.byAttr('data-sl-parcel').length, 0, '已 seen 且无其它未读 → 包裹消失');
  assert.equal(hh.one('sl-world').props['data-sl-world'], 'home');
  assert.equal(hh.byClass('sl-scene').length, 0, '不整页换静态页');
  assertClean(hh, '拆包完成');
});

test('渲染 · 邮局：页签/标题/邮票/本期远方/单抽十连/保底条；规则默认收起，点开才读', async () => {
  const initial = makePostHome({ stamps: 12, srPity: 3, ssrPity: 17, guaranteed: false });
  const hh = makeAwayHarness(homeSnap(initial), null);
  hh.paint();
  await hh.click(hh.oneAttr('data-sl-tab', 'post'));
  assert.equal(hh.one('sl-root').props['data-sl-page'], 'post');
  assert.ok(hh.text().includes('旅行邮局'));
  assert.equal(hh.one('sl-post-stamps').props['data-sl-stamps'], '12');
  assert.ok(hh.text().includes('邮票 12'));
  assert.equal(hh.oneAttr('data-sl-post-progress', '1').props['data-sl-post-progress'], '1');
  assert.equal(textOf(hh.oneAttr('data-sl-post-progress', '1')), '邮册 3 / 132', '邮局页显示卡池规模与已收集数（动态 132）');
  assert.equal(hh.one('sl-post-hero').props['data-sl-featured'], 'city:lisbon');
  assert.equal(hh.one('sl-post-hero-img').props.src, API_BASE + '/life/art/scene-post.jpg');
  for (const phrase of [
    '本期远方', '里斯本', '葡萄牙', '在里斯本的街角，风里有一点面包香。', 'SSR',
    '单抽 · 1 邮票', '十连 · 10 邮票',
    'SR+ 保底', '3 / 10', '再抽 7 次必得', 'SSR 保底', '17 / 60', '再抽 43 次必得',
    '启程保底：前 10 抽内必得 SSR · 还差 5 抽',
    '当期 50%', '邮册', '规则',
  ]) {
    assert.ok(hh.text().includes(phrase), '邮局默认页应出现：' + phrase);
  }
  assert.equal(hh.byClass('sl-hint').length, 0, '邮局不出现门口提示');
  assert.equal(hh.byClass('sl-post-rules').length, 0, '规则默认收起');
  assert.ok(!hh.text().includes('SSR 3%'), '默认页不显示规则长文');
  assert.equal(hh.oneAttr('data-sl-action', 'gacha-one').props.disabled, false);
  assert.equal(hh.oneAttr('data-sl-action', 'gacha-ten').props.disabled, false);
  assert.equal(hh.byClass('sl-post-short').length, 0, '邮票够时不提示不足');
  assertClean(hh, '邮局默认');

  // 点「规则」→ 折页展开
  const rulesBtn = hh.oneAttr('data-sl-action', 'post-rules');
  assert.equal(textOf(rulesBtn), '规则');
  await hh.click(rulesBtn);
  assert.equal(hh.byClass('sl-post-rules').length, 1);
  assert.equal(textOf(hh.oneAttr('data-sl-action', 'post-rules')), '收起规则');
  assert.equal(hh.oneAttr('data-sl-action', 'post-rules').props['aria-expanded'], 'true');
  assert.equal(hh.byClass('sl-rules-row').length, 8);
  for (const phrase of [
    '概率', 'SSR 3% · SR 17% · R 80%', '单抽 1 张 · 十连 10 张',
    '连续 10 抽没有 SR 或以上，第 10 抽必为 SR+',
    '连续 60 抽没有 SSR，第 60 抽必为 SSR',
    '启程保底：前 10 抽内必得 SSR',
    '当期 SSR 占 50%', '重复卡换成邮票：R +1 · SR +3 · SSR +10',
    '它每次回来会带 10 张邮票', '十连至少有一张 SR+',
  ]) {
    assert.ok(hh.text().includes(phrase), '规则折页应出现：' + phrase);
  }
  assertClean(hh, '规则展开');
  await hh.click(hh.oneAttr('data-sl-action', 'post-rules'));
  assert.equal(hh.byClass('sl-post-rules').length, 0, '再点收起规则');
  assert.equal(textOf(hh.oneAttr('data-sl-action', 'post-rules')), '规则');

  // 切走再切回：规则保持收起（默认不写长文）
  await hh.click(hh.oneAttr('data-sl-tab', 'door'));
  await hh.click(hh.oneAttr('data-sl-tab', 'post'));
  assert.equal(hh.byClass('sl-post-rules').length, 0);

  // 当期大保底：guaranteed=true 显示「下张 SSR 必为当期」
  const g2 = makePostHome({ stamps: 12, guaranteed: true });
  const hh2 = makeAwayHarness(homeSnap(g2), null);
  hh2.paint();
  await hh2.click(hh2.oneAttr('data-sl-tab', 'post'));
  assert.equal(hh2.one('sl-guarantee').props['data-sl-guarantee'], 'on');
  assert.ok(hh2.text().includes('下张 SSR 必为当期'));
  assert.ok(!hh2.text().includes('当期 50%'));
  assertClean(hh2, '邮局大保底');
});

test('渲染 · 邮局启程保底：pulls=0 显示、pulls=10 隐藏；规则折页始终有该行', async () => {
  const fresh = makePostHome({ pulls: 0 });
  const hh = makeAwayHarness(homeSnap(fresh), null);
  hh.paint();
  await hh.click(hh.oneAttr('data-sl-tab', 'post'));
  assert.equal(hh.byAttr('data-sl-beginner', '1').length, 1, 'pulls=0 显示启程保底一行');
  assert.ok(hh.text().includes('启程保底：前 10 抽内必得 SSR · 还差 10 抽'));
  assertClean(hh, '启程保底 0 抽');

  const mid = makePostHome({ pulls: 7 });
  const hh2 = makeAwayHarness(homeSnap(mid), null);
  hh2.paint();
  await hh2.click(hh2.oneAttr('data-sl-tab', 'post'));
  assert.ok(hh2.text().includes('启程保底：前 10 抽内必得 SSR · 还差 3 抽'));
  assertClean(hh2, '启程保底 7 抽');

  const done = makePostHome({ pulls: 10 });
  const hh3 = makeAwayHarness(homeSnap(done), null);
  hh3.paint();
  await hh3.click(hh3.oneAttr('data-sl-tab', 'post'));
  assert.equal(hh3.byAttr('data-sl-beginner', '1').length, 0, 'pulls=10 隐藏邮局页启程保底提示');
  assert.ok(!hh3.text().includes('还差'), '满 10 抽后不再显示还差 N 抽');
  // 规则折页仍保留启程保底规则行
  await hh3.click(hh3.oneAttr('data-sl-action', 'post-rules'));
  assert.ok(hh3.text().includes('启程保底：前 10 抽内必得 SSR'), '规则折页始终保留启程保底');
  assertClean(hh3, '启程保底 10 抽');
});

test('渲染 · 邮局背景：scene-post 缺失时回退 scene-return；再缺回退纸面，不显示裂图', async () => {
  const initial = makePostHome({ stamps: 12 });
  const hh = makeAwayHarness(homeSnap(initial), null);
  hh.paint();
  await hh.click(hh.oneAttr('data-sl-tab', 'post'));
  const heroImg = hh.one('sl-post-hero-img');
  assert.equal(heroImg.props.src, API_BASE + '/life/art/scene-post.jpg');
  heroImg.props.onError();
  hh.paint();
  const fallback = hh.one('sl-post-hero-img');
  assert.equal(fallback.props.src, API_BASE + '/life/art/scene-return.jpg', 'scene-post 缺失回退 scene-return');
  fallback.props.onError();
  hh.paint();
  assert.equal(hh.byClass('sl-post-hero-img').length, 0, '两张都没有时回到纸面底色');
  assert.equal(hh.byClass('sl-post-hero').length, 1);
  assertClean(hh, '邮局背景回退');
});

test('渲染 · 邮局余额不足：禁用按钮并提示「邮票不够，它回来会带 10 张」', async () => {
  const four = makePostHome({ stamps: 4 });
  const hh = makeAwayHarness(homeSnap(four), null);
  hh.paint();
  await hh.click(hh.oneAttr('data-sl-tab', 'post'));
  assert.equal(hh.oneAttr('data-sl-action', 'gacha-one').props.disabled, false, '4 张还能单抽');
  assert.equal(hh.oneAttr('data-sl-action', 'gacha-ten').props.disabled, true, '4 张不够十连');
  assert.equal(hh.byClass('sl-post-short').length, 1);
  assert.equal(textOf(hh.one('sl-post-short')), '邮票不够，它回来会带 10 张');
  assertClean(hh, '邮局 4 张');

  const zero = makePostHome({ stamps: 0 });
  const hh2 = makeAwayHarness(homeSnap(zero), null);
  hh2.paint();
  await hh2.click(hh2.oneAttr('data-sl-tab', 'post'));
  assert.equal(hh2.oneAttr('data-sl-action', 'gacha-one').props.disabled, true);
  assert.equal(hh2.oneAttr('data-sl-action', 'gacha-ten').props.disabled, true);
  assert.equal(textOf(hh2.one('sl-post-short')), '邮票不够，它回来会带 10 张');
  assert.ok(hh2.text().includes('邮票 0'));
  assertClean(hh2, '邮局 0 张');

  const ten = makePostHome({ stamps: 10 });
  const hh3 = makeAwayHarness(homeSnap(ten), null);
  hh3.paint();
  await hh3.click(hh3.oneAttr('data-sl-tab', 'post'));
  assert.equal(hh3.oneAttr('data-sl-action', 'gacha-one').props.disabled, false);
  assert.equal(hh3.oneAttr('data-sl-action', 'gacha-ten').props.disabled, false, '刚好 10 张可十连');
  assert.equal(hh3.byClass('sl-post-short').length, 0);
  assertClean(hh3, '邮局 10 张');
});

test('渲染 · 单抽拆信：请求中「正在投递…」；seal 必须点 pull-seal 才进 cards；逐张翻面 → 总结 → 收下', async () => {
  const initial = makePostHome({ stamps: 12 });
  const baseServer = makeGachaServer(initial, { srPityAfter: 4, ssrPityAfter: 18, guaranteedAfter: true });
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const server = async (path, body) => { await gate; return baseServer.fn(path, body); };
  const hh = makeAwayHarness(homeSnap(initial), server);
  hh.paint();
  await hh.click(hh.oneAttr('data-sl-tab', 'post'));

  // 请求在途：按钮禁用 + 正在投递…，不提前打开 overlay
  const oneBtn = hh.oneAttr('data-sl-action', 'gacha-one');
  const pending = oneBtn.props.onClick({ target: oneBtn, currentTarget: oneBtn, preventDefault() {}, stopPropagation() {} });
  await Promise.resolve();
  await Promise.resolve();
  hh.paint();
  assert.equal(hh.state.calls.length, 1);
  assert.equal(hh.byClass('sl-veil').length, 0, '请求中不打开仪式 overlay');
  assert.equal(hh.oneAttr('data-sl-action', 'gacha-one').props.disabled, true, '请求中单抽禁用');
  assert.equal(hh.oneAttr('data-sl-action', 'gacha-ten').props.disabled, true, '请求中十连也禁用，避免连点双扣');
  assert.ok(textOf(hh.oneAttr('data-sl-action', 'gacha-one')).includes('正在投递…'));
  assert.ok(textOf(hh.oneAttr('data-sl-action', 'gacha-ten')).includes('正在投递…'));
  assertClean(hh, '邮局正在投递');

  release();
  await pending;
  await new Promise((resolve) => setTimeout(resolve, 0));
  hh.paint();
  assert.deepEqual(hh.state.calls, [{ path: '/life/gacha', body: { count: 1 } }]);

  // seal 阶段：封信 + 光晕；必须点 pull-seal 才进入 cards
  const veil = hh.oneAttr('data-sl-overlay', 'gacha');
  assert.equal(veil.props['data-sl-phase'], 'seal');
  assert.equal(veil.props['data-sl-aura'], 'r', '单抽 R → 光晕 r');
  assert.equal(veil.props['data-sl-done'], '0');
  assert.equal(hh.one('sl-gacha-sheet').props['data-sl-gacha-sheet'], 'single');
  assert.equal(hh.byClass('sl-seal-stage').length, 1);
  assert.equal(hh.byClass('sl-seal-img').length, 1);
  assert.equal(hh.one('sl-seal-img').props.src, API_BASE + '/life/art/envelope-sealed.jpg');
  assert.equal(hh.one('sl-seal-img').props.loading, 'lazy');
  assert.equal(hh.byClass('sl-seal-glow').length, 1);
  assert.equal(hh.byAttr('data-sl-flip').length, 0, 'seal 阶段还没有牌');
  assert.equal(hh.byAttr('data-sl-action', 'pull-flip-all').length, 0);
  assert.equal(hh.byAttr('data-sl-action', 'gacha-close').length, 0, '未翻完不显示收下');
  assert.equal(hh.byAttr('data-sl-action', 'pull-again').length, 0);
  assert.ok(hh.text().includes('轻点，拆开这封信'));
  assert.equal(hh.byClass('sl-veil-close').length, 1, 'seal 阶段可随时关闭');
  assertClean(hh, '单抽 seal');

  // 点封信 → cards：1 张卡背朝上，不提前渲染正面内容
  await hh.click(hh.oneAttr('data-sl-action', 'pull-seal'));
  assert.equal(hh.oneAttr('data-sl-overlay', 'gacha').props['data-sl-phase'], 'cards');
  assert.equal(hh.oneAttr('data-sl-overlay', 'gacha').props['data-sl-done'], '0');
  assert.equal(hh.oneAttr('data-sl-overlay', 'gacha').props['data-sl-aura'], 'r');
  const backs = hh.byAttr('data-sl-flip');
  assert.equal(backs.length, 1, '单抽 1 张');
  assert.equal(backs[0].props['data-sl-flip'], '0');
  assert.equal(backs[0].props['data-sl-revealed'], '0');
  assert.equal(backs[0].props['data-sl-result'], 'object:coin');
  assert.equal(backs[0].props['data-sl-rarity'], 'R');
  assert.equal(backs[0].props['data-sl-kind'], 'object');
  assert.equal(hh.byClass('sl-cardback-img').length, 1);
  assert.equal(hh.one('sl-cardback-img').props.src, API_BASE + '/life/art/card-back.jpg');
  assert.ok(hh.byClass('sl-flip-card').length === 1);
  assert.ok(!hh.text().includes('旧硬币'), '未翻开时不提前显示卡面名字');
  assert.ok(!hh.text().includes('NEW'), '未翻开时不显示 NEW');
  assert.equal(hh.byAttr('data-sl-action', 'pull-flip-all').length, 1, '可以全部翻开');
  assert.equal(hh.byAttr('data-sl-action', 'gacha-close').length, 0, '未翻开不出总结');
  assert.equal(hh.byAttr('data-sl-gain').length, 0);
  assert.equal(hh.byAttr('data-sl-balance').length, 0);
  // 无 eager 大图：overlay 内图片全部 lazy
  const imgs = hostNodes(hh.oneAttr('data-sl-overlay', 'gacha')).filter((n) => n.type === 'img');
  assert.ok(imgs.length >= 1);
  assert.ok(imgs.every((im) => im.props.loading === 'lazy'), '仪式里的图片全部 loading=lazy');
  assertClean(hh, '单抽卡背');

  // 点第 0 张翻面：3D 翻面由 CSS 过渡；DOM 显示正面、卡种、稀有度、NEW
  await hh.click(hh.oneAttr('data-sl-flip', '0'));
  const shown = hh.oneAttr('data-sl-flip', '0');
  assert.equal(shown.props['data-sl-revealed'], '1');
  assert.ok(clsOf(shown).includes('sl-revealed'));
  assert.ok(clsOf(shown).includes('sl-kind-object'));
  assert.equal(hh.byAttr('data-sl-action', 'pull-flip-all').length, 0, '翻完后不再显示全部翻开');
  assert.equal(hh.oneAttr('data-sl-overlay', 'gacha').props['data-sl-done'], '1');
  assert.equal(hh.oneAttr('data-sl-overlay', 'gacha').props['data-sl-phase'], 'cards', 'done 仍留在 cards 阶段');
  assert.equal(hh.byAttr('data-sl-summary').length, 1);
  for (const phrase of ['单抽', '旧硬币', '纪念卡', 'R', 'NEW', '本次 +0 邮票', '邮票 11', '收下', '再抽一次']) {
    assert.ok(hh.text().includes(phrase), '翻开后的单抽应出现：' + phrase);
  }
  assert.equal(textOf(hh.oneAttr('data-sl-gain', '1')), '本次 +0 邮票');
  assert.equal(textOf(hh.oneAttr('data-sl-balance', '1')), '邮票 11');
  assert.equal(hh.one('sl-gacha-img').props.src, API_BASE + '/life/art/object-coin.jpg');
  assert.equal(hh.one('sl-gacha-img').props.loading, 'lazy');
  assert.ok(!hh.text().includes('重复 →'), 'NEW 卡不显示重复换邮票');
  // 破图回退 emoji
  hh.byClass('sl-gacha-img')[0].props.onError();
  hh.paint();
  assert.equal(hh.byClass('sl-gacha-emoji').length, 1, '结果卡破图回退 emoji');
  assertClean(hh, '单抽翻开');

  // 收下关闭；回邮局读回新快照（邮票/保底/大保底）
  await hh.click(hh.oneAttr('data-sl-action', 'gacha-close'));
  assert.equal(hh.byClass('sl-veil').length, 0);
  assert.equal(hh.one('sl-root').props['data-sl-page'], 'post');
  assert.equal(hh.one('sl-post-stamps').props['data-sl-stamps'], '11');
  for (const phrase of ['邮票 11', '4 / 10', '18 / 60', '下张 SSR 必为当期', '邮册 4 / 132']) {
    assert.ok(hh.text().includes(phrase), '收下后邮局应反映新快照：' + phrase);
  }
  assertClean(hh, '单抽收下后');
});

test('渲染 · 单抽重复卡：翻开后显示「重复 → +N 邮票」，不显示 NEW，余额按返回快照更新', async () => {
  const initial = makePostHome({ stamps: 12 });
  const server = makeGachaServer(initial, { results: [{ cardId: 'object:ticket', rarity: 'R' }] });
  const hh = makeAwayHarness(homeSnap(initial), server.fn);
  hh.paint();
  await hh.click(hh.oneAttr('data-sl-tab', 'post'));
  await hh.click(hh.oneAttr('data-sl-action', 'gacha-one'));
  assert.equal(hh.oneAttr('data-sl-overlay', 'gacha').props['data-sl-phase'], 'seal');
  await hh.click(hh.oneAttr('data-sl-action', 'pull-seal'));
  assert.equal(hh.byAttr('data-sl-flip').length, 1);
  assert.ok(clsOf(hh.oneAttr('data-sl-flip', '0')).includes('sl-dup'));
  assert.ok(!clsOf(hh.oneAttr('data-sl-flip', '0')).includes('sl-new'));
  await hh.click(hh.oneAttr('data-sl-flip', '0'));
  const text = hh.text();
  for (const phrase of ['旧车票', '纪念卡', '重复 → +1 邮票', '本次 +1 邮票', '邮票 12']) {
    assert.ok(text.includes(phrase), '单抽重复结果应出现：' + phrase);
  }
  assert.ok(!text.includes('NEW'), '重复卡不应出现 NEW');
  assertClean(hh, '单抽重复结果');
  await hh.click(hh.oneAttr('data-sl-action', 'gacha-close'));
  assert.equal(hh.one('sl-post-stamps').props['data-sl-stamps'], '12');
  assertClean(hh, '单抽重复收下后');
});

test('渲染 · 十连：5×2 卡背 → 部分翻开不出总结 → 全部翻开 → 总结；收下后邮册 10/132', async () => {
  const initial = makePostHome({ stamps: 30 });
  const server = makeGachaServer(initial, { srPityAfter: 0, ssrPityAfter: 0, guaranteedAfter: false });
  const hh = makeAwayHarness(homeSnap(initial), server.fn);
  hh.paint();
  await hh.click(hh.oneAttr('data-sl-tab', 'post'));
  await hh.click(hh.oneAttr('data-sl-action', 'gacha-ten'));
  assert.deepEqual(hh.state.calls, [{ path: '/life/gacha', body: { count: 10 } }]);
  const vein = () => hh.oneAttr('data-sl-overlay', 'gacha');
  assert.equal(vein().props['data-sl-phase'], 'seal');
  assert.equal(vein().props['data-sl-aura'], 'ssr', '十连含 SSR → 光晕 ssr');
  assert.equal(hh.one('sl-gacha-sheet').props['data-sl-gacha-sheet'], 'ten');
  await hh.click(hh.oneAttr('data-sl-action', 'pull-seal'));

  // 10 张全部背面朝上，5×2 网格由 CSS 控制
  let cards = hh.byAttr('data-sl-flip');
  assert.equal(cards.length, 10, '十连 10 张');
  assert.deepEqual(cards.map((n) => n.props['data-sl-result']), [
    'object:coin', 'object:ticket', 'friend:grandma', 'object:shell', 'friend:tea_owner',
    'object:key', 'city:lisbon', 'object:ribbon', 'friend:station_cat', 'object:receipt',
  ]);
  assert.ok(cards.every((n) => n.props['data-sl-revealed'] === '0'), '初始全部背面');
  assert.equal(hh.byClass('sl-cardback-img').length, 10);
  assert.equal(hh.byClass('sl-gacha-art').length, 0, '未翻开时正面内容不进入文本/DOM');
  assert.ok(!hh.text().includes('旧车票'), '未翻开不泄露卡名');
  assert.equal(hh.byAttr('data-sl-action', 'pull-flip-all').length, 1);
  assert.equal(hh.byAttr('data-sl-summary').length, 0);
  assert.equal(hh.byAttr('data-sl-action', 'gacha-close').length, 0);
  assertClean(hh, '十连全背面');

  // 逐张点开 0、3：只有 2 张翻开；仍未出总结
  await hh.click(hh.oneAttr('data-sl-flip', '0'));
  await hh.click(hh.oneAttr('data-sl-flip', '3'));
  cards = hh.byAttr('data-sl-flip');
  assert.equal(cards.filter((n) => n.props['data-sl-revealed'] === '1').length, 2, '逐张翻 2 张');
  assert.equal(cards.filter((n) => n.props['data-sl-revealed'] === '0').length, 8);
  assert.equal(hh.byAttr('data-sl-summary').length, 0, '未全部翻开不出总结');
  assert.equal(hh.byAttr('data-sl-action', 'gacha-close').length, 0);
  assert.equal(hh.byAttr('data-sl-action', 'pull-flip-all').length, 1, '仍可全部翻开');
  assert.equal(vein().props['data-sl-done'], '0');
  assert.ok(hh.text().includes('翻开 2 / 10'));
  assert.ok(hh.text().includes('旧硬币'));
  assert.ok(!hh.text().includes('旧车票'), '没翻开的卡仍不泄露');
  assert.ok(hh.text().includes('NEW'));
  assertClean(hh, '十连部分翻开');

  // 全部翻开 → done + 总结
  await hh.click(hh.oneAttr('data-sl-action', 'pull-flip-all'));
  cards = hh.byAttr('data-sl-flip');
  assert.ok(cards.every((n) => n.props['data-sl-revealed'] === '1'), '全部翻开');
  assert.equal(vein().props['data-sl-phase'], 'cards');
  assert.equal(vein().props['data-sl-done'], '1');
  assert.equal(vein().props['data-sl-aura'], 'ssr');
  assert.equal(hh.byAttr('data-sl-action', 'pull-flip-all').length, 0, '翻完不再显示全部翻开');
  assert.equal(hh.byAttr('data-sl-summary').length, 1);
  assert.equal(hh.byClass('sl-gacha-art').length, 10);
  assert.equal(cards.filter((n) => clsOf(n).includes('sl-new')).length, 7, '7 张新卡');
  assert.equal(cards.filter((n) => clsOf(n).includes('sl-dup')).length, 3, '3 张重复');
  assert.equal(cards.filter((n) => clsOf(n).includes('sl-rar-ssr')).length, 1);
  assert.equal(cards.filter((n) => clsOf(n).includes('sl-rar-sr')).length, 3);
  assert.equal(cards.filter((n) => clsOf(n).includes('sl-rar-r')).length, 6);
  assert.equal(cards.filter((n) => clsOf(n).includes('sl-kind-city')).length, 1, '卡种按 kind：城市卡 1');
  assert.equal(cards.filter((n) => clsOf(n).includes('sl-kind-friend')).length, 3, '旅伴卡 3');
  assert.equal(cards.filter((n) => clsOf(n).includes('sl-kind-object')).length, 6, '纪念卡 6');
  const text = hh.text();
  for (const phrase of [
    '十连', '旧车票', '纪念卡', '重复 → +1 邮票', '织毛衣的奶奶', '旅伴卡', '重复 → +3 邮票',
    '里斯本', '城市卡', '重复 → +10 邮票', '当期', 'NEW', '本次 +14 邮票', '邮票 34', '收下', '再抽一次',
  ]) {
    assert.ok(text.includes(phrase), '十连结果应出现：' + phrase);
  }
  assert.equal(countOf(textOf(hh.oneAttr('data-sl-overlay', 'gacha')), '当期'), 1, '只有当期 SSR 带「当期」角标');
  assert.equal(countOf(text, '重复 → +1 邮票'), 1, '重复 R 只有旧车票一张');
  assert.equal(textOf(hh.oneAttr('data-sl-gain', '1')), '本次 +14 邮票');
  assert.equal(textOf(hh.oneAttr('data-sl-balance', '1')), '邮票 34');
  assert.equal(hh.byClass('sl-gacha-line').length, 0, '十连小卡不展开短句');
  assert.equal(hh.byAttr('data-sl-action', 'gacha-close').length, 1);
  assert.equal(hh.byAttr('data-sl-action', 'pull-again').length, 1);
  assertClean(hh, '十连全部翻开');

  await hh.click(hh.oneAttr('data-sl-action', 'gacha-close'));
  assert.equal(hh.byClass('sl-veil').length, 0);
  assert.equal(hh.one('sl-post-stamps').props['data-sl-stamps'], '34');
  for (const phrase of ['邮票 34', '0 / 10', '0 / 60', '当期 50%', '邮册 10 / 132']) {
    assert.ok(hh.text().includes(phrase), '十连后邮局应反映新快照：' + phrase);
  }
  // 新抽到的 7 张在邮册里变成已拥有（3 + 7 = 10 / 132）
  await hh.click(hh.oneAttr('data-sl-action', 'post-album'));
  assert.equal(textOf(hh.oneAttr('data-sl-collected', '1')), '已收集 10 / 132');
  assert.equal(hh.byClass('sl-acard').filter((n) => clsOf(n).includes('sl-owned')).length, 10);
  assertClean(hh, '十连后邮册');
});

test('渲染 · 拆信素材回退与光晕：封信/卡背/卡面破图都有 CSS 兜底；SSR 金 / SR 紫 / R 蓝', async () => {
  // R 单抽：封信 + 卡背 + 卡面依次破图
  const initial = makePostHome({ stamps: 12 });
  const server = makeGachaServer(initial);
  const hh = makeAwayHarness(homeSnap(initial), server.fn);
  hh.paint();
  await hh.click(hh.oneAttr('data-sl-tab', 'post'));
  await hh.click(hh.oneAttr('data-sl-action', 'gacha-one'));
  assert.equal(hh.oneAttr('data-sl-overlay', 'gacha').props['data-sl-aura'], 'r');
  assert.ok(clsOf(hh.oneAttr('data-sl-overlay', 'gacha')).includes('sl-aura-r'));
  hh.one('sl-seal-img').props.onError();
  hh.paint();
  assert.equal(hh.byClass('sl-seal-img').length, 0, '封信图坏掉后不显示裂图');
  assert.equal(hh.byClass('sl-seal-fallback').length, 1, '封信回退 CSS 信封');
  assert.equal(hh.byClass('sl-seal-wax').length, 1, 'CSS 回退仍有火漆');
  assert.equal(hh.byClass('sl-seal-flap').length, 1);
  assert.equal(hh.byAttr('data-sl-action', 'pull-seal').length, 1, '回退后仍可点开拆信');
  assert.ok(textOf(hh.oneAttr('data-sl-action', 'pull-seal')).includes('轻点，拆开这封信'));
  assertClean(hh, '封信回退');
  await hh.click(hh.oneAttr('data-sl-action', 'pull-seal'));
  hh.one('sl-cardback-img').props.onError();
  hh.paint();
  assert.equal(hh.byClass('sl-cardback-img').length, 0);
  assert.equal(hh.byClass('sl-cardback-fallback').length, 1, '卡背回退 CSS 图案');
  assertClean(hh, '卡背回退');
  await hh.click(hh.oneAttr('data-sl-flip', '0'));
  hh.one('sl-gacha-img').props.onError();
  hh.paint();
  assert.equal(hh.byClass('sl-gacha-emoji').length, 1, '卡面回退 emoji');
  assert.equal(hh.byClass('sl-flip-card').length, 1);
  assert.ok(hh.text().includes('旧硬币'));
  assertClean(hh, '卡面回退');
  await hh.click(hh.oneAttr('data-sl-action', 'gacha-close'));

  // SR 光晕：本次最高 SR → 紫
  const srInit = makePostHome({ stamps: 12 });
  const srServer = makeGachaServer(srInit, { results: [{ cardId: 'friend:grandma', rarity: 'SR' }] });
  const sh = makeAwayHarness(homeSnap(srInit), srServer.fn);
  sh.paint();
  await sh.click(sh.oneAttr('data-sl-tab', 'post'));
  await sh.click(sh.oneAttr('data-sl-action', 'gacha-one'));
  assert.equal(sh.oneAttr('data-sl-overlay', 'gacha').props['data-sl-aura'], 'sr');
  assert.ok(clsOf(sh.oneAttr('data-sl-overlay', 'gacha')).includes('sl-aura-sr'));
  assert.ok(clsOf(sh.one('sl-gacha-sheet')).includes('sl-aura-sr'));
  assertClean(sh, 'SR 光晕');
  await sh.click(sh.one('sl-veil-close'));
  assert.equal(sh.byClass('sl-veil').length, 0);

  // SSR 光晕：本次最高 SSR → 金
  const ssrInit = makePostHome({ stamps: 12 });
  const ssrServer = makeGachaServer(ssrInit, { results: [{ cardId: 'city:lisbon', rarity: 'SSR' }] });
  const zh = makeAwayHarness(homeSnap(ssrInit), ssrServer.fn);
  zh.paint();
  await zh.click(zh.oneAttr('data-sl-tab', 'post'));
  await zh.click(zh.oneAttr('data-sl-action', 'gacha-one'));
  assert.equal(zh.oneAttr('data-sl-overlay', 'gacha').props['data-sl-aura'], 'ssr');
  assert.ok(clsOf(zh.oneAttr('data-sl-overlay', 'gacha')).includes('sl-aura-ssr'));
  await zh.click(zh.oneAttr('data-sl-action', 'pull-seal'));
  assert.equal(zh.one('sl-flip-card').props['data-sl-kind'], 'city');
  await zh.click(zh.oneAttr('data-sl-flip', '0'));
  assert.ok(zh.text().includes('城市卡'));
  assert.ok(zh.text().includes('当期'), '当期 SSR 带「当期」角标');
  assertClean(zh, 'SSR 单抽');
});

test('渲染 · 再抽一次：重新 POST /life/gacha、新结果重置 seal/cards；余额不足禁用并提示', async () => {
  const initial = makePostHome({ stamps: 30 });
  const server = makeGachaServer(initial);
  const hh = makeAwayHarness(homeSnap(initial), server.fn);
  hh.paint();
  await hh.click(hh.oneAttr('data-sl-tab', 'post'));
  await hh.click(hh.oneAttr('data-sl-action', 'gacha-ten'));
  await hh.click(hh.oneAttr('data-sl-action', 'pull-seal'));
  await hh.click(hh.oneAttr('data-sl-action', 'pull-flip-all'));
  assert.equal(hh.oneAttr('data-sl-overlay', 'gacha').props['data-sl-done'], '1');
  assert.equal(textOf(hh.oneAttr('data-sl-action', 'pull-again')), '再抽一次');
  assert.equal(hh.oneAttr('data-sl-action', 'pull-again').props.disabled, false);

  // 点再抽一次 → 重新请求同 count；成功后回到新 seal，旧牌清空
  await hh.click(hh.oneAttr('data-sl-action', 'pull-again'));
  assert.deepEqual(hh.state.calls, [
    { path: '/life/gacha', body: { count: 10 } },
    { path: '/life/gacha', body: { count: 10 } },
  ], '再抽必须重新调用接口，不本地重放/扣票');
  assert.equal(hh.oneAttr('data-sl-overlay', 'gacha').props['data-sl-phase'], 'seal', '新结果重置回 seal');
  assert.equal(hh.oneAttr('data-sl-overlay', 'gacha').props['data-sl-done'], '0');
  assert.equal(hh.oneAttr('data-sl-overlay', 'gacha').props['data-sl-aura'], 'ssr');
  assert.equal(hh.byAttr('data-sl-action', 'pull-seal').length, 1);
  assert.equal(hh.byAttr('data-sl-flip').length, 0, '新结果尚未拆信，不保留旧卡');
  assert.equal(hh.byAttr('data-sl-action', 'gacha-close').length, 0);
  assert.equal(hh.byAttr('data-sl-action', 'pull-again').length, 0);
  await hh.click(hh.oneAttr('data-sl-action', 'pull-seal'));
  const freshCards = hh.byAttr('data-sl-flip');
  assert.equal(freshCards.length, 10);
  assert.ok(freshCards.every((n) => n.props['data-sl-revealed'] === '0'), '新结果全部重新背面朝上');
  // 第二次十连后再全部翻开并汇总；余额使用第二次返回快照
  await hh.click(hh.oneAttr('data-sl-action', 'pull-flip-all'));
  assert.equal(hh.oneAttr('data-sl-overlay', 'gacha').props['data-sl-done'], '1');
  await hh.click(hh.oneAttr('data-sl-action', 'gacha-close'));
  assert.equal(hh.one('sl-post-stamps').props['data-sl-stamps'], String(server.sl.gacha.stamps));
  assert.equal(hh.oneAttr('data-sl-post-progress', '1').props['data-sl-post-progress'], '1');
  assert.ok(hh.text().includes('邮册 10 / 132'), '第二抽没有新增卡，收集数仍 10 / 132');
  assertClean(hh, '再抽成功');

  // 再抽失败：旧 overlay 保留、旧结果不丢、不产生新 seal
  await hh.click(hh.oneAttr('data-sl-action', 'gacha-ten'));
  await hh.click(hh.oneAttr('data-sl-action', 'pull-seal'));
  await hh.click(hh.oneAttr('data-sl-action', 'pull-flip-all'));
  const callsBefore = hh.state.calls.length;
  server.setFail('bad-count');
  await hh.click(hh.oneAttr('data-sl-action', 'pull-again'));
  assert.equal(hh.state.calls.length, callsBefore + 1);
  assert.equal(hh.oneAttr('data-sl-overlay', 'gacha').props['data-sl-phase'], 'cards', '再抽失败不重置仪式');
  assert.equal(hh.oneAttr('data-sl-overlay', 'gacha').props['data-sl-done'], '1');
  assert.ok(hh.byAttr('data-sl-flip').every((n) => n.props['data-sl-revealed'] === '1'));
  assert.ok(hh.text().includes('邮局没开门，再试一次。'));
  assertClean(hh, '再抽失败');
  await hh.click(hh.oneAttr('data-sl-action', 'gacha-close'));

  // 余额不足：单抽后余额 0 → 再抽一次禁用 + 提示邮票不够
  const poor = makePostHome({ stamps: 1 });
  const poorServer = makeGachaServer(poor);
  const ph = makeAwayHarness(homeSnap(poor), poorServer.fn);
  ph.paint();
  await ph.click(ph.oneAttr('data-sl-tab', 'post'));
  await ph.click(ph.oneAttr('data-sl-action', 'gacha-one'));
  await ph.click(ph.oneAttr('data-sl-action', 'pull-seal'));
  await ph.click(ph.oneAttr('data-sl-flip', '0'));
  assert.equal(textOf(ph.oneAttr('data-sl-balance', '1')), '邮票 0');
  const againBtn = ph.oneAttr('data-sl-action', 'pull-again');
  assert.equal(againBtn.props.disabled, true, '余额不足时再抽一次禁用');
  assert.equal(ph.byAttr('data-sl-again-short').length, 1);
  assert.equal(textOf(ph.oneAttr('data-sl-again-short', '1')), '邮票不够，它回来会带 10 张');
  const calls = ph.state.calls.length;
  againBtn.props.onClick({ target: againBtn, currentTarget: againBtn, preventDefault() {}, stopPropagation() {} });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(ph.state.calls.length, calls, '余额不足时即使触发也不发请求');
  assertClean(ph, '再抽余额不足');
});

test('渲染 · 再抽一次（单抽）：按本次 count=1 重新请求，新结果仍回到 seal', async () => {
  const initial = makePostHome({ stamps: 12 });
  const server = makeGachaServer(initial);
  const hh = makeAwayHarness(homeSnap(initial), server.fn);
  hh.paint();
  await hh.click(hh.oneAttr('data-sl-tab', 'post'));
  await hh.click(hh.oneAttr('data-sl-action', 'gacha-one'));
  await hh.click(hh.oneAttr('data-sl-action', 'pull-seal'));
  await hh.click(hh.oneAttr('data-sl-flip', '0'));
  assert.equal(hh.oneAttr('data-sl-overlay', 'gacha').props['data-sl-done'], '1');
  await hh.click(hh.oneAttr('data-sl-action', 'pull-again'));
  assert.deepEqual(hh.state.calls, [
    { path: '/life/gacha', body: { count: 1 } },
    { path: '/life/gacha', body: { count: 1 } },
  ], '单抽的再抽一次仍发 count=1');
  assert.equal(hh.oneAttr('data-sl-overlay', 'gacha').props['data-sl-phase'], 'seal');
  assert.equal(hh.oneAttr('data-sl-overlay', 'gacha').props['data-sl-done'], '0');
  assert.equal(hh.byAttr('data-sl-flip').length, 0);
  assert.equal(hh.byAttr('data-sl-action', 'pull-seal').length, 1);
  await hh.click(hh.one('sl-veil-close'));
  assert.equal(hh.byClass('sl-veil').length, 0);
  assertClean(hh, '单抽再抽');
});

test('渲染 · 提前关闭不丢卡：seal / 翻牌中随时关闭，结果已入库；再抽仍重新请求', async () => {
  const initial = makePostHome({ stamps: 30 });
  const server = makeGachaServer(initial);
  const hh = makeAwayHarness(homeSnap(initial), server.fn);
  hh.paint();
  await hh.click(hh.oneAttr('data-sl-tab', 'post'));
  await hh.click(hh.oneAttr('data-sl-action', 'gacha-ten'));
  assert.equal(hh.oneAttr('data-sl-overlay', 'gacha').props['data-sl-phase'], 'seal');
  // seal 阶段用右上角 × 提前关闭
  await hh.click(hh.one('sl-veil-close'));
  assert.equal(hh.byClass('sl-veil').length, 0);
  assert.equal(hh.state.calls.length, 1, '关闭不发额外请求');
  assert.equal(hh.one('sl-post-stamps').props['data-sl-stamps'], '34', '已抽到的邮票保留');
  assert.ok(hh.text().includes('邮册 10 / 132'));
  await hh.click(hh.oneAttr('data-sl-action', 'post-album'));
  assert.equal(textOf(hh.oneAttr('data-sl-collected', '1')), '已收集 10 / 132', '提前关闭的卡已在邮册里');
  assert.equal(hh.byClass('sl-acard').filter((n) => clsOf(n).includes('sl-owned')).length, 10);
  await hh.click(hh.oneAttr('data-sl-action', 'post-album-close'));

  // 再抽一次，拆信后只翻 2 张就关闭：结果同样已入库
  await hh.click(hh.oneAttr('data-sl-action', 'gacha-ten'));
  await hh.click(hh.oneAttr('data-sl-action', 'pull-seal'));
  await hh.click(hh.oneAttr('data-sl-flip', '0'));
  await hh.click(hh.oneAttr('data-sl-flip', '1'));
  assert.equal(hh.byAttr('data-sl-flip').filter((n) => n.props['data-sl-revealed'] === '1').length, 2);
  await hh.click(hh.oneAttr('data-sl-action', 'pull-close'));
  assert.equal(hh.byClass('sl-veil').length, 0);
  assert.equal(hh.state.calls.length, 2);
  assert.equal(hh.one('sl-post-stamps').props['data-sl-stamps'], String(server.sl.gacha.stamps));
  // 关闭后再抽必须重新调接口（不是重放旧结果）
  await hh.click(hh.oneAttr('data-sl-action', 'gacha-ten'));
  assert.equal(hh.state.calls.length, 3);
  assert.deepEqual(hh.state.calls[2], { path: '/life/gacha', body: { count: 10 } });
  assert.equal(hh.oneAttr('data-sl-overlay', 'gacha').props['data-sl-phase'], 'seal', '重新进入新一次的 seal');
  assert.equal(hh.byAttr('data-sl-action', 'pull-seal').length, 1);
  assertClean(hh, '提前关闭后再抽');
});

test('渲染 · 邮局抽卡出错：保留原邮票与邮册，不弹结果、给可见反馈；可再次尝试', async () => {
  const initial = makePostHome({ stamps: 12 });
  const server = makeGachaServer(initial, { fail: 'no-stamps' });
  const hh = makeAwayHarness(homeSnap(initial), server.fn);
  hh.paint();
  await hh.click(hh.oneAttr('data-sl-tab', 'post'));
  await hh.click(hh.oneAttr('data-sl-action', 'gacha-ten'));
  assert.deepEqual(hh.state.calls, [{ path: '/life/gacha', body: { count: 10 } }]);
  assert.equal(hh.byClass('sl-veil').length, 0, '出错不弹结果 overlay');
  assert.equal(hh.byClass('sl-gacha-card').length, 0);
  assert.equal(hh.one('sl-post-stamps').props['data-sl-stamps'], '12', '旧邮票保留');
  assert.ok(hh.text().includes('邮票不够，它回来会带 10 张'));
  assert.ok(hh.state.toasts.includes('邮票不够，它回来会带 10 张'));
  assertClean(hh, '抽卡 no-stamps');

  // 请求回来后按钮恢复可点（可再次尝试）
  assert.equal(hh.oneAttr('data-sl-action', 'gacha-ten').props.disabled, false);
  // 换个真实错误：服务端 400 bad-count 走通用提示
  server.setFail('bad-count');
  await hh.click(hh.oneAttr('data-sl-action', 'gacha-one'));
  assert.equal(hh.byClass('sl-veil').length, 0);
  assert.ok(hh.text().includes('邮局没开门，再试一次。'));
  assert.equal(hh.one('sl-post-stamps').props['data-sl-stamps'], '12');
  assertClean(hh, '抽卡 bad-count');

  // 断网（act 返回 null）
  const net = makeGachaServer(initial, { network: true });
  const hh2 = makeAwayHarness(homeSnap(initial), net.fn);
  hh2.paint();
  await hh2.click(hh2.oneAttr('data-sl-tab', 'post'));
  await hh2.click(hh2.oneAttr('data-sl-action', 'gacha-one'));
  assert.equal(hh2.byClass('sl-veil').length, 0);
  assert.equal(hh2.one('sl-post-stamps').props['data-sl-stamps'], '12');
  assert.ok(hh2.text().includes('没连上，邮票还在。'));
  assert.ok(hh2.state.toasts.includes('没连上，邮票还在。'));
  assertClean(hh2, '抽卡断网');
});

test('渲染 · 邮册 132：卡种 × 稀有度双筛选、动态计数、标签不按稀有度误标、焦点、全部 lazy', async () => {
  const initial = makePostHome({ stamps: 12, owned: { 'city:porto': 1 } });
  const hh = makeAwayHarness(homeSnap(initial), null);
  hh.paint();
  await hh.click(hh.oneAttr('data-sl-tab', 'post'));
  await hh.click(hh.oneAttr('data-sl-action', 'post-album'));
  assert.equal(hh.oneAttr('data-sl-overlay', 'album').props['data-sl-overlay'], 'album');
  assert.ok(hh.text().includes('旅行邮册'));
  assert.equal(textOf(hh.oneAttr('data-sl-collected', '1')), '已收集 4 / 132');
  // 两级筛选：卡种（data-sl-kind-filter）与稀有度（data-sl-filter）
  assert.deepEqual(hh.byClass('sl-filter').filter((n) => n.props['data-sl-kind-filter'] != null).map((n) => n.props['data-sl-kind-filter']), ['ALL', 'city', 'friend', 'object']);
  assert.deepEqual(hh.byClass('sl-filter').filter((n) => n.props['data-sl-filter'] != null).map((n) => n.props['data-sl-filter']), ['ALL', 'SSR', 'SR', 'R']);
  for (const phrase of ['卡种', '全部 132', '城市 100', '旅伴 16', '纪念 16', '稀有度', 'SSR 12', 'SR 38', 'R 82']) {
    assert.ok(hh.text().includes(phrase), '筛选计数应出现：' + phrase);
  }
  assert.equal(hh.byClass('sl-acard').length, 132, '邮册展示 132 张');
  assert.equal(hh.byClass('sl-acard').filter((n) => clsOf(n).includes('sl-owned')).length, 4, '已拥有 4 张亮色');
  assert.equal(hh.byClass('sl-acard').filter((n) => clsOf(n).includes('sl-locked')).length, 128, '其余 128 张未拥有');
  assert.equal(hh.byAttr('data-sl-kind', 'city').length, 100, '卡种分布：城市 100');
  assert.equal(hh.byAttr('data-sl-kind', 'friend').length, 16);
  assert.equal(hh.byAttr('data-sl-kind', 'object').length, 16);

  // 卡种标签按 kind：SR 城市卡标城市卡；SR 旅伴卡标旅伴卡；R 城市卡标城市卡；R 纪念卡标纪念卡
  const porto = hh.byAttr('data-sl-card', 'city:porto')[0];
  assert.ok(porto, 'SR 城市卡应在邮册中');
  assert.ok(clsOf(porto).includes('sl-rar-sr'));
  assert.ok(clsOf(porto).includes('sl-kind-city'));
  assert.ok(textOf(porto).includes('城市卡'), 'SR 城市卡标城市卡');
  assert.ok(!textOf(porto).includes('旅伴卡'), 'SR 城市卡不能误标旅伴卡');
  assert.ok(textOf(porto).includes('SR'));
  assert.ok(clsOf(hh.byAttr('data-sl-card', 'friend:grandma')[0]).includes('sl-kind-friend'));
  assert.ok(textOf(hh.byAttr('data-sl-card', 'friend:grandma')[0]).includes('旅伴卡'));
  assert.ok(clsOf(hh.byAttr('data-sl-card', 'city:rc01')[0]).includes('sl-kind-city'));
  assert.ok(textOf(hh.byAttr('data-sl-card', 'city:rc01')[0]).includes('城市卡'));
  assert.ok(!textOf(hh.byAttr('data-sl-card', 'city:rc01')[0]).includes('纪念卡'));
  assert.ok(clsOf(hh.byAttr('data-sl-card', 'object:coin')[0]).includes('sl-kind-object'));
  assert.ok(textOf(hh.byAttr('data-sl-card', 'object:coin')[0]).includes('纪念卡'));

  // 已拥有 / 未拥有
  assert.ok(clsOf(hh.byAttr('data-sl-card', 'city:lisbon')[0]).includes('sl-owned'));
  assert.ok(hh.text().includes('获得 ×2'));
  assert.ok(clsOf(hh.byAttr('data-sl-card', 'object:coin')[0]).includes('sl-locked'));
  assert.ok(textOf(hh.byAttr('data-sl-card', 'object:coin')[0]).includes('未获得'));

  // 132 张全部 lazy；overlay 内无 eager 大图
  const albumImgs = hostNodes(hh.oneAttr('data-sl-overlay', 'album')).filter((n) => n.type === 'img');
  assert.equal(albumImgs.length, 132);
  assert.ok(albumImgs.every((im) => im.props.loading === 'lazy'), '132 张全部 loading=lazy，不 eager 加载');
  assertClean(hh, '邮册全部 132');

  // 卡种筛选：城市 100 / 旅伴 16 / 纪念 16
  await hh.click(hh.oneAttr('data-sl-kind-filter', 'city'));
  assert.equal(hh.oneAttr('data-sl-kind-filter', 'city').props['aria-pressed'], 'true');
  assert.equal(hh.byClass('sl-acard').length, 100);
  assert.ok(hh.byClass('sl-acard').every((n) => clsOf(n).includes('sl-kind-city')));
  await hh.click(hh.oneAttr('data-sl-kind-filter', 'friend'));
  assert.equal(hh.byClass('sl-acard').length, 16);
  assert.ok(hh.byClass('sl-acard').every((n) => clsOf(n).includes('sl-kind-friend')));
  await hh.click(hh.oneAttr('data-sl-kind-filter', 'object'));
  assert.equal(hh.byClass('sl-acard').length, 16);
  assert.ok(hh.byClass('sl-acard').every((n) => clsOf(n).includes('sl-kind-object')));
  await hh.click(hh.oneAttr('data-sl-kind-filter', 'ALL'));
  assert.equal(hh.byClass('sl-acard').length, 132);
  assertClean(hh, '邮册卡种筛选');

  // 稀有度筛选：SSR 12 / SR 38（城市 22 + 旅伴 16）/ R 82（城市 66 + 纪念 16）
  await hh.click(hh.oneAttr('data-sl-filter', 'SSR'));
  assert.equal(hh.byClass('sl-acard').length, 12);
  assert.ok(hh.byClass('sl-acard').every((n) => clsOf(n).includes('sl-rar-ssr')));
  await hh.click(hh.oneAttr('data-sl-filter', 'SR'));
  assert.equal(hh.byClass('sl-acard').length, 38);
  assert.equal(hh.byAttr('data-sl-kind', 'city').length, 22);
  assert.equal(hh.byAttr('data-sl-kind', 'friend').length, 16);
  assert.ok(hh.byClass('sl-acard').every((n) => clsOf(n).includes('sl-rar-sr')));
  await hh.click(hh.oneAttr('data-sl-filter', 'R'));
  assert.equal(hh.byClass('sl-acard').length, 82);
  assert.equal(hh.byAttr('data-sl-kind', 'city').length, 66);
  assert.equal(hh.byAttr('data-sl-kind', 'object').length, 16);
  assertClean(hh, '邮册稀有度筛选');

  // 组合筛选（AND）：SR + 城市 = 22；R + 纪念 = 16；SSR + 旅伴 = 0 → 空态
  await hh.click(hh.oneAttr('data-sl-filter', 'SR'));
  await hh.click(hh.oneAttr('data-sl-kind-filter', 'city'));
  assert.equal(hh.byClass('sl-acard').length, 22);
  assert.ok(hh.byClass('sl-acard').every((n) => clsOf(n).includes('sl-rar-sr') && clsOf(n).includes('sl-kind-city')));
  await hh.click(hh.oneAttr('data-sl-kind-filter', 'friend'));
  assert.equal(hh.byClass('sl-acard').length, 16);
  await hh.click(hh.oneAttr('data-sl-kind-filter', 'object'));
  assert.equal(hh.byClass('sl-acard').length, 0, 'SR + 纪念没有卡');
  assert.equal(hh.byAttr('data-sl-album-empty', '1').length, 1);
  assert.ok(hh.text().includes('这一格还没有卡'));
  assert.equal(hh.byAttr('data-sl-kind-filter', 'object').length, 1, '空态仍保留筛选可切回');
  assertClean(hh, '邮册空组合');
  await hh.click(hh.oneAttr('data-sl-filter', 'R'));
  assert.equal(hh.byClass('sl-acard').length, 16, '空组合可直接切到 R + 纪念 = 16');
  await hh.click(hh.oneAttr('data-sl-filter', 'ALL'));
  await hh.click(hh.oneAttr('data-sl-kind-filter', 'ALL'));
  assert.equal(hh.byClass('sl-acard').length, 132);
  assert.equal(hh.state.calls.length, 0, '筛选切换不发任何请求');

  // 焦点：已拥有的 SR 城市卡 → 城市卡 + SR + 短句 + 获得次数；不能出现「旅伴卡」
  await hh.click(hh.byAttr('data-sl-card', 'city:porto')[0]);
  assert.equal(hh.one('sl-card-focus').props['data-sl-card-focus'], 'city:porto');
  assert.equal(hh.one('sl-card-focus').props['data-sl-kind'], 'city');
  const ftext = hh.text();
  for (const phrase of ['城市卡', 'SR', '波尔图', '沿途', '波尔图的早晨，从一杯热茶开始。', '获得 ×1', '← 回邮册']) {
    assert.ok(ftext.includes(phrase), 'SR 城市卡焦点应出现：' + phrase);
  }
  assert.ok(!ftext.includes('旅伴卡'), '焦点卡不能把 SR 城市卡标成旅伴卡');
  assert.equal(hh.one('sl-card-focus-img').props.src, API_BASE + '/travel/photo/porto.jpg');
  assert.equal(hh.one('sl-card-focus-img').props.loading, 'lazy', '焦点大图也 lazy');
  assertClean(hh, '邮册焦点-SR 城市卡');

  // 回邮册，点未拥有的 R 城市卡：城市卡 + R + 还没遇见 + 不剧透短句
  await hh.click(hh.oneAttr('data-sl-action', 'post-album-back'));
  assert.equal(hh.byClass('sl-acard').length, 132);
  await hh.click(hh.byAttr('data-sl-card', 'city:rc01')[0]);
  assert.equal(hh.one('sl-card-focus').props['data-sl-card-focus'], 'city:rc01');
  assert.equal(hh.one('sl-card-focus').props['data-sl-kind'], 'city');
  const rtext = hh.text();
  for (const phrase of ['城市卡', 'R', '小城01', '还没遇见', '未获得']) {
    assert.ok(rtext.includes(phrase), '未拥有 R 城市卡焦点应出现：' + phrase);
  }
  assert.ok(!rtext.includes('纪念卡'), 'R 城市卡不能误标纪念卡');
  assert.ok(!rtext.includes('小城01的街角，风里有一点面包香。'), '未拥有卡不展示短句');
  assert.ok(clsOf(hh.one('sl-card-focus-art')).includes('sl-locked'));
  assertClean(hh, '邮册焦点-R 城市卡');

  // 回邮册，点未拥有的纪念卡
  await hh.click(hh.oneAttr('data-sl-action', 'post-album-back'));
  await hh.click(hh.byAttr('data-sl-card', 'object:coin')[0]);
  const otext = hh.text();
  for (const phrase of ['纪念卡', 'R', '旧硬币', '还没遇见', '未获得']) {
    assert.ok(otext.includes(phrase), '纪念卡焦点应出现：' + phrase);
  }
  assert.ok(!otext.includes('城市卡'), '纪念卡不能误标城市卡');
  assertClean(hh, '邮册焦点-纪念卡');

  // 关闭邮册，回邮局；收集数保持 4 / 132
  await hh.click(hh.oneAttr('data-sl-action', 'post-album-close'));
  assert.equal(hh.byClass('sl-veil').length, 0);
  assert.equal(hh.one('sl-root').props['data-sl-page'], 'post');
  assert.ok(hh.text().includes('旅行邮局'));
  assert.ok(hh.text().includes('邮册 4 / 132'));
  assertClean(hh, '邮册关闭');
});

test('渲染 · 卡池数字全部动态：小 catalog 的邮局进度与邮册双筛选不写死 132/44', async () => {
  const small = [
    { id: 'city:a', kind: 'city', rarity: 'SSR', name: '甲城', sub: '甲国', line: '甲城的一句。', image: API_BASE + '/travel/photo/a.jpg' },
    { id: 'city:b', kind: 'city', rarity: 'SR', name: '乙城', sub: '乙国', line: '乙城的一句。', image: API_BASE + '/travel/photo/b.jpg' },
    { id: 'friend:x', kind: 'friend', rarity: 'SR', name: '朋友甲', sub: '旅伴', line: '朋友甲的一句。', image: API_BASE + '/life/art/friend-x.jpg' },
    { id: 'object:y', kind: 'object', rarity: 'R', name: '物件甲', sub: '小东西', line: '物件甲的一句。', image: API_BASE + '/life/art/object-y.jpg' },
    { id: 'object:z', kind: 'object', rarity: 'R', name: '物件乙', sub: '小东西', line: '物件乙的一句。', image: API_BASE + '/life/art/object-z.jpg' },
  ];
  const initial = makePostHome({
    stamps: 12,
    catalog: small,
    featuredId: 'city:a',
    owned: { 'city:lisbon': 0, 'friend:grandma': 0, 'object:ticket': 0, 'city:a': 1 },
    ownedCount: 1,
  });
  const hh = makeAwayHarness(homeSnap(initial), null);
  hh.paint();
  await hh.click(hh.oneAttr('data-sl-tab', 'post'));
  assert.equal(textOf(hh.oneAttr('data-sl-post-progress', '1')), '邮册 1 / 5', '邮局页收集数按 catalog 动态算');
  await hh.click(hh.oneAttr('data-sl-action', 'post-album'));
  assert.equal(textOf(hh.oneAttr('data-sl-collected', '1')), '已收集 1 / 5', '邮册收集数按 catalog 动态算');
  assert.deepEqual(hh.byAttr('data-sl-kind-filter').map((n) => n.props['data-sl-kind-filter']), ['ALL', 'city', 'friend', 'object']);
  assert.equal(textOf(hh.oneAttr('data-sl-kind-filter', 'ALL')), '全部 5');
  assert.equal(textOf(hh.oneAttr('data-sl-kind-filter', 'city')), '城市 2');
  assert.equal(textOf(hh.oneAttr('data-sl-kind-filter', 'friend')), '旅伴 1');
  assert.equal(textOf(hh.oneAttr('data-sl-kind-filter', 'object')), '纪念 2');
  assert.equal(textOf(hh.oneAttr('data-sl-filter', 'ALL')), '全部 5');
  assert.equal(textOf(hh.oneAttr('data-sl-filter', 'SSR')), 'SSR 1');
  assert.equal(textOf(hh.oneAttr('data-sl-filter', 'SR')), 'SR 2');
  assert.equal(textOf(hh.oneAttr('data-sl-filter', 'R')), 'R 2');
  assert.equal(hh.byClass('sl-acard').length, 5);
  await hh.click(hh.oneAttr('data-sl-kind-filter', 'city'));
  assert.equal(hh.byClass('sl-acard').length, 2);
  await hh.click(hh.oneAttr('data-sl-filter', 'SR'));
  assert.equal(hh.byClass('sl-acard').length, 1, '城市 2 × SR → 1');
  await hh.click(hh.oneAttr('data-sl-filter', 'R'));
  assert.equal(hh.byClass('sl-acard').length, 0, '城市 × R → 0（小 catalog 无 R 城市）');
  assert.equal(hh.byAttr('data-sl-album-empty', '1').length, 1);
  assert.equal(hh.state.calls.length, 0);
  assertClean(hh, '动态小卡池');
});

test('渲染 · 邮局空态：secondLife 没有 gacha 或 catalog 为空时安全兜底，不渲染抽卡按钮、不发请求', async () => {
  const noGacha = makeHome(); // 没有 gacha 字段
  const hh = makeAwayHarness(homeSnap(noGacha), null);
  hh.paint();
  await hh.click(hh.oneAttr('data-sl-tab', 'post'));
  assert.equal(hh.one('sl-root').props['data-sl-page'], 'post');
  assert.ok(hh.text().includes('旅行邮局'));
  assert.ok(hh.text().includes('邮局还没开门'));
  assert.ok(hh.text().includes('等它回来，这里会有新的远方。'));
  assert.equal(hh.one('sl-post').props['data-sl-post'], 'empty');
  assert.equal(hh.byAttr('data-sl-action', 'gacha-one').length, 0);
  assert.equal(hh.byAttr('data-sl-action', 'gacha-ten').length, 0);
  assert.equal(hh.byAttr('data-sl-action', 'post-album').length, 0);
  assert.equal(hh.byAttr('data-sl-action', 'post-rules').length, 0);
  assert.equal(hh.byClass('sl-hint').length, 0);
  assert.equal(hh.state.calls.length, 0);
  assertClean(hh, '邮局空态');

  // 有 gacha 对象但 catalog 为空（旧/坏投影）：同样空态兜底
  const badGacha = makeHome({ gacha: { stamps: 10, catalog: [], featured: null, owned: {} } });
  const hh2 = makeAwayHarness(homeSnap(badGacha), null);
  hh2.paint();
  await hh2.click(hh2.oneAttr('data-sl-tab', 'post'));
  assert.ok(hh2.text().includes('邮局还没开门'));
  assert.equal(hh2.byAttr('data-sl-action', 'gacha-one').length, 0);
  assertClean(hh2, '邮局空 catalog');
});

test('渲染 · V4 视觉结构：小院舞台/鲨猪/玄关/篮子/手账/拆信翻牌/邮局/132 邮册元素齐全；渲染 class 全覆盖 CSS', async () => {
  // 在家：一屏就是舞台 + 鲨猪 + 玄关小架子 + 热点（不再有旧标题卡/长清单）
  const homeHh = makeAwayHarness(homeSnap(makeHome()), null);
  homeHh.paint();
  assert.equal(homeHh.byClass('sl-world').length, 1);
  assert.equal(homeHh.byClass('sl-world-home').length, 1);
  assert.equal(homeHh.byClass('sl-place-room').length, 1);
  assert.equal(homeHh.byClass('sl-world-stage').length, 1);
  assert.equal(homeHh.byClass('sl-world-decor').length, 1);
  assert.equal(homeHh.byClass('sl-world-decor-label').length, 1);
  assert.equal(homeHh.byClass('sl-decor-board').length, 1);
  assert.equal(homeHh.byClass('sl-decor-ledge').length, 1);
  assert.equal(homeHh.byClass('sl-world-hots').length, 1);
  assert.equal(homeHh.byClass('sl-world-tools').length, 1);
  assert.equal(homeHh.byClass('sl-world-tool').length, 1, '篮子小按钮');
  assert.equal(homeHh.byClass('sl-hot-fallback').length, 6, '无 81d 时兜底热点按钮带 tg-hot + data-tg-hot');
  assert.equal(homeHh.byClass('tg-hot').length, 6, 'room 6 个热点按钮');
  assert.equal(homeHh.byClass('sl-obj-hot').length, 0, '无包裹/贴片时不出现额外对象');
  assert.equal(homeHh.byClass('sl-titlecard').length, 0);
  assert.equal(homeHh.byClass('sl-door').length, 0);
  assert.equal(homeHh.byClass('sl-hint').length, 0);
  assertClean(homeHh, '覆盖-world-room');

  // 院子：门/池塘/树 + 三叶草/小邮筒贴片（真实 DOM 按钮）
  await homeHh.click(homeHh.oneAttr('data-tg-hot', 'door'));
  assert.equal(homeHh.byClass('sl-world-home').length, 1);
  assert.equal(homeHh.byClass('sl-place-yard').length, 1);
  assert.equal(homeHh.byClass('tg-hot').length, 5, 'yard：door/gate/pond/tree/shark（三叶草/邮筒是 DOM 贴片）');
  assert.equal(homeHh.byClass('sl-obj-hot').length, 2, '三叶草 + 小邮筒');
  for (const id of ['clover', 'postbox']) {
    assert.equal(homeHh.oneAttr('data-sl-obj', id).props['data-tg-hot'], id);
  }
  assert.ok(homeHh.byClass('sl-obj-art').length >= 1);
  assert.equal(homeHh.byClass('sl-obj-labelled').length, 2, '三叶草/小邮筒标签常显');
  assertClean(homeHh, '覆盖-world-yard');

  // 不在家（城市）：舞台 + 明信片 DOM 入口 + 看风景 ghost 热区
  const awayHh = makeAwayHarness(homeSnap(makeAway()), null);
  awayHh.paint();
  assert.equal(awayHh.byClass('sl-world-away').length, 1);
  assert.equal(awayHh.byClass('sl-place-city').length, 1);
  assert.equal(awayHh.byClass('sl-postcard').length, 0);
  assert.equal(awayHh.byClass('sl-obj-ghost').length, 1, '看风景是透明热区');
  assert.equal(awayHh.byClass('sl-obj-labelled').length, 1, '明信片入口常显标签');
  assert.equal(awayHh.byClass('sl-obj-hot').length, 2);
  assert.equal(awayHh.byClass('sl-hint').length, 0);
  assertClean(awayHh, '覆盖-world-city');
  await awayHh.click(awayHh.oneAttr('data-tg-hot', 'postcard'));
  assert.equal(awayHh.byClass('sl-postcard').length, 1);
  assertClean(awayHh, '覆盖-postcard');
  await awayHh.click(awayHh.oneAttr('data-sl-postcard-close', '1'));

  // 归来包裹 → 舞台手账浮层（紧凑/翻开）；包裹破图回退 emoji
  const ret = makeReturn({ seen: false });
  const retInit = makeHome({ latestReturn: ret, returns: [ret], unseenReturns: 1 });
  const retServer = makeReturnServer(retInit);
  const retHh = makeAwayHarness(homeSnap(retInit), retServer.fn);
  retHh.paint();
  assert.equal(retHh.byClass('sl-world-return').length, 1);
  assert.equal(retHh.byClass('sl-obj-labelled').length, 1, '包裹标签常显');
  assert.equal(retHh.byClass('sl-obj-art').length, 1);
  retHh.one('sl-obj-art').props.onError();
  retHh.paint();
  assert.equal(retHh.byClass('sl-obj-emoji').length, 1, '包裹缺图回退 emoji');
  assertClean(retHh, '覆盖-world-return');
  await retHh.click(retHh.oneAttr('data-sl-parcel', '1'));
  assert.equal(retHh.byClass('sl-story-veil').length, 1);
  assert.equal(retHh.byClass('sl-story-sheet').length, 1);
  assertClean(retHh, '覆盖-story-compact');
  await retHh.click(retHh.oneAttr('data-sl-action', 'story-more'));
  assert.equal(retHh.byClass('sl-story-open').length, 1);
  assert.equal(retHh.byClass('sl-card').length >= 4, true);
  assertClean(retHh, '覆盖-story-open');
  await retHh.click(retHh.oneAttr('data-sl-action', 'story-close'));

  // 邮局首页 + 规则 + 十连拆信/翻牌/总结 + 132 邮册/焦点（V3.2 回归）
  const postBase = makePostHome({ stamps: 30 });
  const postHh = makeAwayHarness(homeSnap(postBase), makeGachaServer(postBase).fn);
  postHh.paint();
  await postHh.click(postHh.oneAttr('data-sl-tab', 'post'));
  assert.equal(postHh.oneAttr('data-sl-post-progress', '1').props['data-sl-post-progress'], '1');
  assert.equal(textOf(postHh.oneAttr('data-sl-post-progress', '1')), '邮册 3 / 132');
  assert.equal(postHh.byAttr('data-sl-beginner', '1').length, 1);
  assert.equal(postHh.byClass('sl-post-hero').length, 1);
  assert.equal(postHh.byClass('sl-post-feature-card').length, 1);
  assert.equal(postHh.byClass('sl-post-feature-img').length, 1);
  assert.equal(postHh.byClass('sl-pity').length, 1);
  assert.equal(postHh.byClass('sl-pity-item').length, 2);
  assert.equal(postHh.byClass('sl-pity-bar').length, 2);
  assert.equal(postHh.byClass('sl-guarantee').length, 1);
  assertClean(postHh, '覆盖-post');
  await postHh.click(postHh.oneAttr('data-sl-action', 'post-rules'));
  assert.equal(postHh.byClass('sl-post-rules').length, 1);
  assert.equal(postHh.byClass('sl-rules-card').length, 1);
  assert.equal(postHh.byClass('sl-rules-row').length, 8);
  assert.equal(postHh.byClass('sl-rules-row-beginner').length, 1);
  assertClean(postHh, '覆盖-rules');
  await postHh.click(postHh.oneAttr('data-sl-action', 'post-rules'));

  await postHh.click(postHh.oneAttr('data-sl-action', 'gacha-ten'));
  assert.equal(postHh.oneAttr('data-sl-overlay', 'gacha').props['data-sl-phase'], 'seal');
  assert.equal(postHh.oneAttr('data-sl-overlay', 'gacha').props['data-sl-aura'], 'ssr');
  assert.equal(postHh.byClass('sl-seal-stage').length, 1);
  assert.equal(postHh.byClass('sl-seal-glow').length, 1);
  assert.equal(postHh.byClass('sl-seal-btn').length, 1);
  assert.equal(postHh.byClass('sl-seal-img').length, 1);
  assert.equal(postHh.byClass('sl-seal-hint').length, 1);
  assert.equal(postHh.byClass('sl-veil-close').length, 1);
  assertClean(postHh, '覆盖-gacha-seal');
  await postHh.click(postHh.oneAttr('data-sl-action', 'pull-seal'));
  assert.equal(postHh.oneAttr('data-sl-overlay', 'gacha').props['data-sl-phase'], 'cards');
  assert.equal(postHh.byClass('sl-ritual-body').length, 1);
  assert.equal(postHh.byClass('sl-seal-burst').length, 1);
  assert.equal(postHh.byClass('sl-gacha-head').length, 1);
  assert.equal(postHh.byClass('sl-flip-grid-ten').length, 1);
  assert.equal(postHh.byClass('sl-flip-card').length, 10);
  assert.equal(postHh.byClass('sl-flip-inner').length, 10);
  assert.equal(postHh.byClass('sl-flip-back').length, 10);
  assert.equal(postHh.byClass('sl-cardback-img').length, 10);
  assert.equal(postHh.byClass('sl-flip-front').length, 0);
  assert.equal(postHh.byClass('sl-flip-all').length, 1);
  assert.equal(postHh.byClass('sl-ritual-tools').length, 1);
  assertClean(postHh, '覆盖-gacha-backs');
  await postHh.click(postHh.oneAttr('data-sl-flip', '0'));
  assert.equal(postHh.byClass('sl-flip-front').length, 1);
  assert.equal(postHh.byClass('sl-gacha-art').length, 1);
  assert.equal(postHh.byClass('sl-gacha-rar').length, 1);
  assert.equal(postHh.byClass('sl-gacha-kind').length, 1);
  assert.equal(postHh.byClass('sl-gacha-tags').length, 1);
  assert.equal(postHh.byClass('sl-gacha-tag').length, 1);
  assert.equal(postHh.byClass('sl-gacha-info').length, 1);
  assertClean(postHh, '覆盖-gacha-partial');
  await postHh.click(postHh.oneAttr('data-sl-action', 'pull-flip-all'));
  assert.equal(postHh.byClass('sl-gacha-art').length, 10);
  assert.equal(postHh.byClass('sl-gacha-kind').length, 10);
  assert.ok(postHh.byClass('sl-gacha-feat').length >= 1);
  assert.equal(postHh.byClass('sl-gacha-sum').length, 1);
  assert.equal(postHh.byClass('sl-summary').length, 1);
  assert.equal(postHh.byClass('sl-gacha-sum-line').length, 1);
  assert.equal(postHh.byClass('sl-gacha-sum-actions').length, 1);
  assert.equal(postHh.byClass('sl-gacha-gain').length, 1);
  assert.equal(postHh.byClass('sl-gacha-balance').length, 1);
  assert.equal(postHh.oneAttr('data-sl-overlay', 'gacha').props['data-sl-done'], '1');
  assert.equal(postHh.byAttr('data-sl-action', 'pull-again').length, 1);
  assert.equal(postHh.byAttr('data-sl-action', 'gacha-close').length, 1);
  assertClean(postHh, '覆盖-gacha-done');
  await postHh.click(postHh.oneAttr('data-sl-action', 'gacha-close'));

  await postHh.click(postHh.oneAttr('data-sl-action', 'post-album'));
  assert.equal(postHh.byClass('sl-album-sheet').length, 1);
  assert.equal(postHh.byClass('sl-album-head').length, 1);
  assert.equal(postHh.byClass('sl-album-filters').length, 2);
  assert.equal(postHh.byClass('sl-filter-label').length, 2);
  assert.equal(postHh.byClass('sl-album-grid').length, 1);
  assert.equal(postHh.byClass('sl-acard').length, 132);
  assert.equal(postHh.byClass('sl-acard-kind').length, 132);
  assert.ok(postHh.byClass('sl-acard').some((n) => clsOf(n).includes('sl-owned')));
  assert.ok(postHh.byClass('sl-acard').some((n) => clsOf(n).includes('sl-locked')));
  assertClean(postHh, '覆盖-album');
  await postHh.click(postHh.byAttr('data-sl-card', 'city:porto')[0]);
  assert.equal(postHh.byClass('sl-card-focus').length, 1);
  assert.equal(postHh.byClass('sl-card-focus-art').length, 1);
  assert.equal(postHh.byClass('sl-card-focus-info').length, 1);
  assert.equal(postHh.byClass('sl-card-focus-tags').length, 1);
  assert.equal(postHh.byClass('sl-card-focus-kind').length, 1);
  assert.equal(postHh.byClass('sl-card-focus-rar').length, 1);
  assertClean(postHh, '覆盖-card-focus');
  await postHh.click(postHh.oneAttr('data-sl-action', 'post-album-back'));
  await postHh.click(postHh.byAttr('data-sl-card', 'city:rc01')[0]);
  assert.equal(postHh.byClass('sl-muted').length, 1);
  assertClean(postHh, '覆盖-card-focus-locked');
  await postHh.click(postHh.oneAttr('data-sl-action', 'post-album-close'));

  // 记忆 / 地图 / 物件架（含展开后的手账）仍正常
  const seenRet = makeReturn({ seen: true });
  const full = makeHome({
    latestReturn: seenRet, returns: [seenRet], unseenReturns: 0,
    keepsakes: [makeKeepsake({ id: 'ticket' }), makeKeepsake({ id: 'shell', placed: true })],
  });
  const fullHh = makeAwayHarness(homeSnap(full), null);
  fullHh.paint();
  assert.equal(fullHh.byClass('sl-world-stage').length, 1, '看过归来后仍是小院舞台');
  assert.equal(fullHh.byClass('sl-hint').length, 0);
  assertClean(fullHh, '覆盖-home');
  await fullHh.click(fullHh.oneAttr('data-sl-tab', 'memory'));
  assertClean(fullHh, '覆盖-album-page');
  await fullHh.click(fullHh.oneAttr('data-sl-return', 'ret-lisbon'));
  assertClean(fullHh, '覆盖-album-story');
  await fullHh.click(fullHh.oneAttr('data-sl-action', 'story-more'));
  assert.equal(fullHh.byClass('sl-story-open').length, 1);
  assertClean(fullHh, '覆盖-album-story-open');
  await fullHh.click(buttonByText(fullHh.tree(), '← 回到相册'));
  await fullHh.click(fullHh.oneAttr('data-sl-tab', 'map'));
  assertClean(fullHh, '覆盖-map');
  await fullHh.click(fullHh.oneAttr('data-sl-tab', 'shelf'));
  assertClean(fullHh, '覆盖-shelf');

  // 每个渲染出来的 sl- class 都要在组装后的 CSS 里有规则
  const css = vm.runInNewContext(SRC_30 + '\n' + SRC_31 + '\n;PANEL_CSS;', { console }, { filename: 'css-combined' });
  const missing = [...ALL_CLASSES].filter((cls) => !css.includes('.' + cls));
  assert.deepEqual(missing, [], '渲染用到但 CSS 没定义的 class：' + missing.join(', '));
  assert.ok(ALL_CLASSES.size > 160, '覆盖的 sl- class 数量应足够多，实际 ' + ALL_CLASSES.size);
  // V4 新增关键 CSS 规则
  for (const rule of ['sl-world-stage', 'sl-obj-hot', 'sl-world-decor-label', 'sl-basket-sheet', 'sl-story-sheet', 'sl-world-objs', 'sl-world-home', 'sl-world-return', 'sl-world-away', 'sl-hot-shark']) {
    assert.ok(css.includes('.' + rule), 'V4 CSS 缺 .' + rule);
  }
  assert.ok(css.includes('aspect-ratio:760/560'), '舞台保持 760×560 比例');
  assert.ok(css.includes('max-width:560px'), '舞台最大宽 560，保证 HUD+tools 一屏放下');
  assert.ok(css.includes('.sl-world .tg-hot:not(.sl-hot-shark) .tg-hot-tag'), '标准热点标签常显（可发现性）');
});
