/**
 * V7「夜场慢吞吞扭蛋剧场」测试（89d-gacha-v7.js + 37b-gacha-v7.js + 89 接线）。
 *
 * 用极小假 React + 假时钟 + 假 WebAudio 真跑 TravelWorld → 机台 → 投币 → 摇柄 → 落蛋 → 开壳 → SSR → 结算：
 *  - 演出时间线（R/SR/SSR 四段、十连落蛋、全部打开连开、跳过、reduced-motion）
 *  - 结果先落数据锚点（opened/data-v5-*），演出层只是呈现
 *  - 静音持久 + WebAudio 分层（SSR 低频下潜）；失败不扣票、投币保留
 *  - 不重发请求、跳过不丢结果、再摇重新 POST
 * 不依赖 89c/89e/89f/89h（这些由各自测试覆盖）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { SL_CHARMS, featuredCharmId } from '../../core/second-life-capsules.js';
import { CHARM_LORE, charmLoreOf, weeklyCharmIssue } from '../../core/second-life-charm-lore.js';

const PART_DIR = new URL('../../lib/client/parts/', import.meta.url);
const readPart = (name) => readFileSync(new URL(name, PART_DIR), 'utf8');
const SRC_82 = readPart('82-diary.js');
const SRC_89 = readPart('89-travel-world.js');
const SRC_89A = readPart('89a-travel-diary.js');
const SRC_89B = readPart('89b-travel-v6.js');
const SRC_89D = readPart('89d-gacha-v7.js');
const SRC_89H = readPart('89h-cabinet-v7.js');
const SRC_37B = readPart('37b-gacha-v7.js');
const SRC_37C = readPart('37c-cabinet-v7.js');
const API_BASE = '/sharkpig-games';
// 第 3 个 7 天桶 → featuredCharmId(GC_NOW) === 'sun_lamp'（与夹具默认 UP 对齐）；第 4 期小报。
const GC_NOW = 3 * 7 * 24 * 60 * 60 * 1000 + 1000;

const BANNED = ['出发', '目的地', '选城', '排路线', '路线', '失败', '倒计时', '归期', '领取', '属性', '点数',
  '100城', '100/100', '100 / 100', '进度', '奖励', '等级', '签到', '排行', '每日任务', '剩余', '充值', '购买', '付费', '限时', '体力', '广告',
  '这一轮收好啦', '木托盘里的 10 颗胶囊', '已开 0 / 10', '已开 10 / 10', '已开 0/10', '已开 10/10'];

// ───────────────── Fake React（支持 useState/useRef/useEffect；与 travel-world 同款） ─────────────────
function createFakeReact() {
  const Fragment = Symbol('Fragment');
  const instances = new Map();
  let rendering = null;
  let tick = 0;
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
    inst.__tick = tick;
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
  function render(rootEl) {
    tick += 1;
    const tree = renderNode(rootEl, 'root');
    flushEffects();
    // 更接近真 React：本帧没被访问到的组件实例视为卸载 → 跑 cleanup 并清掉状态。
    for (const [k, inst] of Array.from(instances)) {
      if (inst.__tick !== tick) {
        for (const slot of inst.hooks) if (slot && typeof slot.cleanup === 'function') { try { slot.cleanup(); } catch { /* ignore */ } }
        instances.delete(k);
      }
    }
    return tree;
  }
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
function allStrings(tree) {
  const out = [];
  walk(tree, (n) => {
    if (typeof n === 'string') { out.push(n); return; }
    if (!n || !n.__host || !n.props) return;
    for (const [k, v] of Object.entries(n.props)) { if (k === 'className' || k === 'children') continue; if (typeof v === 'string') out.push(v); }
  });
  return out;
}
function assertClean(hh, label) {
  const text = hh.text();
  const strings = hh.strings().join(' | ');
  for (const word of BANNED) {
    assert.ok(!text.includes(word), label + '：文案不应出现「' + word + '」');
    assert.ok(!strings.includes(word), label + '：属性/URL 不应出现「' + word + '」');
  }
  assert.doesNotMatch(text, /eta/i, label + '：文案不应出现 ETA');
}

// ───────────────── 假 WebAudio（记录节点；支持 ramp） ─────────────────
function createFakeAudio() {
  const stats = { contexts: 0, oscs: 0, gains: 0, sources: 0, filters: 0, buffers: 0, closed: 0, oscLog: [] };
  class FakeParam {
    constructor(v, log) { this.value = v; this.log = log || null; }
    setValueAtTime(v) { this.value = v; if (this.log) this.log.push(['set', v]); return this; }
    linearRampToValueAtTime(v) { this.value = v; if (this.log) this.log.push(['lin', v]); return this; }
    exponentialRampToValueAtTime(v) { this.value = v; if (this.log) this.log.push(['exp', v]); return this; }
  }
  class FakeNode { connect() { return this; } disconnect() {} }
  class FakeGain extends FakeNode { constructor() { super(); this.gain = new FakeParam(1); } }
  class FakeFilter extends FakeNode { constructor() { super(); this.type = 'lowpass'; this.frequency = new FakeParam(350); this.Q = new FakeParam(1); } }
  class FakeOsc extends FakeNode {
    constructor() { super(); const log = []; this.__log = log; this.type = 'sine'; this.frequency = new FakeParam(440, log); }
    start(t) { stats.oscLog.push({ type: this.type, at: Number(t) || 0, log: this.__log, freq: this.frequency.value }); }
    stop() {}
  }
  class FakeSource extends FakeNode {
    constructor() { super(); this.buffer = null; this.loop = false; }
    start() { stats.sources += 1; }
    stop() {}
  }
  class FakeCtx {
    constructor() { stats.contexts += 1; this.currentTime = 0; this.sampleRate = 44100; this.state = 'running'; this.destination = {}; }
    createOscillator() { stats.oscs += 1; return new FakeOsc(); }
    createGain() { stats.gains += 1; return new FakeGain(); }
    createBiquadFilter() { stats.filters += 1; return new FakeFilter(); }
    createBuffer(ch, len, rate) { stats.buffers += 1; return { getChannelData: () => new Float32Array(Math.max(1, Number(len) || 1)), length: len, sampleRate: rate }; }
    createBufferSource() { return new FakeSource(); }
    resume() { return Promise.resolve(); }
    close() { stats.closed += 1; this.state = 'closed'; return Promise.resolve(); }
  }
  return { stats, AudioContext: FakeCtx };
}

// ───────────────── 夹具 ─────────────────
const clone = (x) => JSON.parse(JSON.stringify(x));
const CHARM_ROWS = [
  ['sun_lamp', '小太阳灯', 'SSR', '夜里把屋子烘得暖暖的'],
  ['cloud', '糖霜云', 'SSR', '在窗边下一场很小的雨'],
  ['moon_cat', '月光猫', 'SSR', '趴在窗台打盹'],
  ['crane', '纸鹤邮差', 'SSR', '叼着信飞去又飞回'],
  ['dew', '露水精灵', 'SSR', '草叶上刚醒来的小绿芽'],
  ['star_snail', '星屑蜗牛', 'SSR', '壳上藏着一小片银河'],
  ['chime_ray', '风铃鳐', 'SSR', '游过时留下一串风铃'],
  ['tea_time', '时间茶壶', 'SSR', '壶嘴冒着慢吞吞的钟表蒸汽'],
  ['snore_pot', '打鼾茶壶', 'SR', '一边烧水一边打小呼噜'],
  ['snowball', '雪球', 'SR', '住在冰箱里，偶尔滚出来'],
  ['music_box', '音乐盒', 'SR', '只肯唱半首旧曲子'],
  ['compass', '小罗盘', 'SR', '总是指向有茶香的地方'],
  ['stamp', '小邮票', 'R', '边角有一点没撕齐'],
  ['paper_boat', '纸船', 'R', '在洗脸盆里绕过一小圈'],
  ['ticket', '车票', 'R', '终点站被磨得看不清了'],
  ['button', '纽扣', 'R', '从某件大衣上掉下来的'],
  ['shell', '贝壳', 'R', '贴着耳朵能听见很远的海'],
];
const SSR_IDS = ['sun_lamp', 'cloud', 'moon_cat', 'crane', 'dew', 'star_snail', 'chime_ray', 'tea_time'];
// 余下的老 40 只内置角色（补齐 40 旧系列 + 24 新系列 = 64 → SSR 16 / SR 24 / R 24）。
const REST_ROWS = [
  ['salt', '海盐瓶', 'SR', '下雨天会结一小粒盐'], ['postmark', '邮戳印章', 'SR', '把今天轻轻盖在信上'], ['cactus', '小盆栽', 'SR', '不用浇水，也会好好长'],
  ['candle', '烛台', 'SR', '把影子照得很软很软'], ['magnifier', '放大镜', 'SR', '专门找掉在地上的小东西'], ['pudding', '布丁', 'SR', '晃一下，就抖三下'],
  ['wind_chime', '风铃', 'SR', '有风的时候替屋子说话'], ['knit_spider', '织毛线的小蜘蛛', 'SR', '织毛线，也织一点网'], ['shell_radio', '贝壳收音机', 'SR', '贴着耳朵能听见海'],
  ['star_jar', '星星罐', 'SR', '装了一罐会打盹的星星'], ['ink', '墨水瓶', 'SR', '只吸夜色和一点点墨'], ['travel_pillow', '旅行枕', 'SR', '记得每一次出门的形状'],
  ['keyring', '钥匙圈', 'R', '替钥匙保管一个秘密'], ['badge', '小徽章', 'R', '别在旧外套上最合适'], ['feather', '羽毛', 'R', '不知道是哪只鸟落下的'],
  ['pebble', '小石子', 'R', '圆圆的，适合放在口袋'], ['candy_wrap', '糖纸', 'R', '折一折，会亮亮的'], ['dried_flower', '干花', 'R', '颜色淡了，香味还在'],
  ['map_scrap', '地图碎片', 'R', '只够画到下一个转角'], ['bell', '小铃铛', 'R', '轻轻一碰，就想起放学'], ['cap', '瓶盖', 'R', '还留着一点点汽水味'],
  ['clothespin', '小木夹', 'R', '能夹住一张便条和半句话'], ['sticker', '贴纸', 'R', '贴在哪儿，哪儿就亮一点'],
];
// 「旅装季」第二系列 24 只（SSR 8 / SR 8 / R 8）→ 后端目录 64 只（16 / 24 / 24）。
const NEW_SERIES_ROWS = [
  ['suitcase_sprite', '行李箱精灵', 'SSR', '总想再塞进一件小东西'], ['atlas_moth', '地图蛾', 'SSR', '夜里沿着虚线飞'],
  ['ticket_grub', '车票虫', 'SSR', '每爬过一站就长出一截新票根'], ['postmark_bird', '邮戳鸟', 'SSR', '落在谁的信上就给谁盖一枚邮戳'],
  ['harbor_lighthouse', '守港小灯塔', 'SSR', '总在等一艘晚归的小船'], ['cloud_cable', '云上缆车', 'SSR', '上坡慢吞吞，下坡忍不住哼歌'],
  ['raincoat_sprite', '雨衣精灵', 'SSR', '只在下雨天出门'], ['stargazer', '观星小镜', 'SSR', '夜里盯着最亮的那颗星'],
  ['bento_box', '旅行便当盒', 'SR', '盖子一掀开，香味先替它打招呼'], ['picnic_cloth', '野餐布', 'SR', '只要铺开来，哪儿都能变成草地'],
  ['ticket_punch', '检票小夹', 'SR', '见到票根就轻轻捏一口'], ['umbrella', '晴雨小伞', 'SR', '撑开时总往旁边偏一点'],
  ['thermos', '保温小壶', 'SR', '抱在怀里能暖很久'], ['map_fold', '地图折页', 'SR', '折起来就认不得路'],
  ['snow_globe', '旅行水晶球', 'SR', '摇一摇就下一场小城雪'], ['walking_stick', '手杖先生', 'SR', '走路总比它慢半拍'],
  ['luggage_tag', '行李牌', 'R', '写着不给人看的去处'], ['striped_sock', '条纹旅行袜', 'R', '总少一只，另一只在路上'],
  ['sleep_mask', '云朵眼罩', 'R', '戴上就梦见软绵绵的东西'], ['film_roll', '小胶卷', 'R', '藏着一整卷没洗的日子'],
  ['train_whistle', '小火车哨', 'R', '一吹就有火车进站'], ['enamel_mug', '搪瓷小杯', 'R', '杯沿磕掉了一小块'],
  ['bus_token', '乘车小币', 'R', '投进去会当啷一声'], ['bandaid', '小创可贴', 'R', '把一小道口子哄好'],
];
function makeCatalog() {
  return CHARM_ROWS.concat(REST_ROWS, NEW_SERIES_ROWS).map((r) => {
    const l = CHARM_LORE[r[0]] || { story: '', note: '' };
    return {
      id: r[0], name: r[1], rarity: r[2], quip: r[3],
      image: API_BASE + '/life/art/charm-' + r[0] + '.png',
      lore: l.story, note: l.note,
    };
  });
}
function makeCaps(over = {}) {
  const owned = Object.assign({ cloud: 1, tea_time: 1, shell_radio: 0 }, over.owned || {});
  const catalog = makeCatalog();
  const stamps = over.stamps != null ? over.stamps : 30;
  return Object.assign({
    stamps, pulls: 0, srPity: 0, ssrPity: 0, guaranteed: false, beginnerSSR: 10,
    featuredId: 'sun_lamp', featured: catalog.find((c) => c.id === 'sun_lamp'),
    weekly: weeklyCharmIssue(GC_NOW),
    owned, ownedCount: Object.keys(owned).length, catalog,
    rules: { rates: { SSR: 3, SR: 17, R: 80 }, costs: { single: 1, ten: 10 }, srPity: 10, ssrPity: 60, beginnerSSR: 10,
      dupStamps: { R: 0, SR: 0, SSR: 0 }, tripStamps: 0, welcomeStamps: 10, cloverStamps: 0, cloverMax: 3 },
  }, over, { stamps, owned, ownedCount: Object.keys(owned).length, catalog });
}
function worldHome(over = {}) {
  const stamps = over.stamps != null ? over.stamps : 30;
  const base = {
    exists: true, version: 3, status: 'home', away: false, awaySince: 0, day: 0,
    awayInfo: { startedAt: 0, day: 0, postcard: null }, latestReturn: null, returns: [],
    unseenReturns: 0, keepsakes: [], friends: [], shelf: [], clovers: 3, cloverWallet: 4,
    album: { cards: [], copies: {}, total: 0, cityCount: 0, cityMax: 100, atlas: { cities: [] } },
    journal: { entries: [] }, shop: { wallet: 4, items: [], pack: { bento: null, tool: null, charm: null } },
    gacha: { stamps, pulls: 0, srPity: 0, ssrPity: 0, guaranteed: false, featuredId: 'sun_lamp', owned: {}, catalog: [] },
    capsules: makeCaps({ stamps, owned: over.owned, catalog: over.catalog }),
  };
  return Object.assign(base, over, { capsules: over.capsules || makeCaps({ stamps, owned: over.owned, catalog: over.catalog }) });
}

function makeServer(initial, results) {
  let sl = clone(initial);
  const state = { calls: [], failMode: '', failNext: '' };
  const fn = async (path, body) => {
    state.calls.push({ path, body: body && typeof body === 'object' ? clone(body) : body });
    if (state.failMode === 'network') return null;
    if (state.failMode === 'no-stamps') return { ok: false, reason: 'no-stamps' };
    if (path === '/life/capsule') {
      const count = Number(body && body.count);
      if (count !== 1 && count !== 10) return { ok: false, reason: 'bad-count' };
      const cost = count === 10 ? 10 : 1;
      if (sl.capsules.stamps < cost) return { ok: false, reason: 'no-stamps' };
      const pool = typeof results === 'function' ? results(count, state.calls.length) : results;
      const list = clone(pool || []).slice(0, count).map((r) => Object.assign({ dupStamps: 0, featured: false }, r));
      const after = sl.capsules.stamps - cost;
      const acquired = [];
      list.forEach((r) => {
        sl.capsules.owned[r.charmId] = (sl.capsules.owned[r.charmId] || 0) + 1;
        r.copies = sl.capsules.owned[r.charmId];
        if (r.isNew) acquired.push(r.charmId);
      });
      sl.capsules.stamps = after; sl.gacha.stamps = after;
      sl.capsules.pulls = (sl.capsules.pulls || 0) + count;
      sl.capsules.ownedCount = Object.keys(sl.capsules.owned).length;
      const pull = { count, spent: cost, gained: 0, stampsAfter: after, featuredId: sl.capsules.featuredId, results: list,
        srPity: 0, ssrPity: 0, guaranteed: false };
      return { phase: 'idle', secondLife: clone(sl), pull };
    }
    return { ok: true, secondLife: clone(sl) };
  };
  return { fn, state, initial: clone(initial), get sl() { return sl; }, setFail(mode) { state.failMode = mode || ''; } };
}

// ───────────────── 假 WorldStage + 挂载（真 TravelWorld + 真 TwGachaCinemaV7） ─────────────────
function makeHarness(opts = {}) {
  const fake = createFakeReact();
  const timers = [];
  const winListeners = {};
  // 传入 storage 时直接用同一份对象：便于验证「关掉重开 / 重新挂载后已读仍持久」。
  const ls = opts.storage || {};
  const lsBroken = !!opts.lsBroken;
  const audio = createFakeAudio();
  const media = { matches: !!opts.reduced, listeners: [] };
  let vnow = 0;
  const sandbox = {
    console, API: API_BASE, React: fake.React, h: fake.React.createElement,
    window: {
      setTimeout: (fn, ms) => { timers.push({ fn, due: vnow + (Number(ms) || 0), cancelled: false, seq: timers.length }); return timers.length; },
      clearTimeout: (id) => { const t = timers[id - 1]; if (t) t.cancelled = true; },
      addEventListener: (type, fn) => { (winListeners[type] = winListeners[type] || []).push(fn); },
      removeEventListener: (type, fn) => { const a = winListeners[type] || []; const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1); },
      matchMedia: (q) => ({
        matches: media.matches,
        addEventListener: (t, fn) => { if (t === 'change') media.listeners.push(fn); },
        removeEventListener: (t, fn) => { const i = media.listeners.indexOf(fn); if (i >= 0) media.listeners.splice(i, 1); },
      }),
      AudioContext: audio.AudioContext,
      Image: function FakeImage() { this.src = ''; },
      devicePixelRatio: 1,
    },
    localStorage: {
      getItem: (k) => { if (lsBroken) throw new Error('storage denied'); return (ls[k] == null ? null : ls[k]); },
      setItem: (k, v) => { if (lsBroken) throw new Error('storage denied'); ls[k] = String(v); },
      removeItem: (k) => { if (lsBroken) throw new Error('storage denied'); delete ls[k]; },
    },
  };
  sandbox.globalThis = sandbox;
  sandbox.WorldStage = (props) => {
    sandbox.__stageProps = props;
    const scene = props.scene || 'room';
    const ids = scene === 'room' ? ['door', 'desk', 'shelf', 'diary'] : scene === 'garden' ? ['door', 'gate', 'postbox', 'shop'] : ['door', 'machine', 'rack'];
    return fake.React.createElement('div', { className: 'v5w v5w-test', 'data-v5-world': '1', 'data-v5-scene': scene },
      ids.map((id) => fake.React.createElement('button', {
        key: id, type: 'button', className: 'v5w-hot', 'data-v5-hot': id, 'aria-label': id,
        onClick: () => props.onHotspot && props.onHotspot(id),
      }, id)));
  };
  vm.runInNewContext(SRC_82 + '\n' + SRC_89A + '\n' + SRC_89B + '\n' + SRC_89D + '\n' + SRC_89H + '\n' + SRC_89 + '\n;globalThis.__TravelWorld = TravelWorld;\n', sandbox, { filename: 'v7-gacha-vm.js' });
  const initialSl = opts.sl || (opts.server && opts.server.initial) || worldHome();
  const state = { st: opts.st ?? { phase: 'idle', secondLife: initialSl }, calls: [] };
  const server = opts.server || makeServer(initialSl, opts.results || []);
  const act = async (path, body) => {
    state.calls.push({ path, body: body && typeof body === 'object' ? clone(body) : body });
    const res = await server.fn(path, body);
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
  const advance = (ms) => {
    vnow += Number(ms) || 0;
    let guard = 0;
    while (guard < 400) {
      guard += 1;
      const due = timers.filter((t) => !t.cancelled && t.due <= vnow).sort((a, b) => (a.due - b.due) || (a.seq - b.seq))[0];
      if (!due) break;
      due.cancelled = true;
      try { due.fn(); } catch (err) { sandbox.__timerError = err; throw err; }
    }
    paint();
  };
  const hot = (id) => oneByAttr(tree, 'data-v5-hot', id);
  return {
    sandbox, state, server, audio, paint, click, advance, hot,
    tree: () => tree,
    text: () => textOf(tree),
    strings: () => allStrings(tree),
    hosts: () => hostNodes(tree),
    byClass: (cls) => byClass(tree, cls),
    one: (cls) => oneByClass(tree, cls),
    byAttr: (...args) => byAttr(tree, ...args),
    oneAttr: (name, value) => oneByAttr(tree, name, value),
    pendingTimers: () => timers.filter((t) => !t.cancelled).length,
    windowListeners: () => winListeners,
    ls: () => ls,
    media,
    fireKey: async (key) => { (winListeners.keydown || []).forEach((fn) => fn({ key, preventDefault() {}, stopPropagation() {} })); await flush(); paint(); },
  };
}

async function openMachine(hh) {
  await hh.click(hh.hot('door'));
  await hh.click(hh.hot('gate'));
  await hh.click(hh.hot('machine'));
  assert.equal(hh.oneAttr('data-v5-overlay', 'capsule').props['data-v7-overlay'], 'gacha', 'TravelWorld 必须选 TwGachaCinemaV7');
}

async function pull(hh, n) {
  await hh.click(hh.oneAttr('data-v5-action', n === 10 ? 'coin-10' : 'coin-1'));
  await hh.click(hh.oneAttr('data-v5-action', 'crank'));
  await hh.flush?.();
}

const ITEM = (charmId, rarity, isNew, extra = {}) => Object.assign({ charmId, rarity, isNew, dupStamps: 0, featured: false }, extra);

// ═════════════════════════════ 1. 源码守卫 ═════════════════════════════

test('源码守卫：TwGachaCinemaV7 存在；请求只走 act；无本地掷骰/外链；8 母题/粒子/静音/reduced-motion/skip 锚点在', () => {
  assert.ok(SRC_89D.length > 30000, '89d 不是空壳');
  assert.ok(SRC_89D.includes('function TwGachaCinemaV7'), '导出 TwGachaCinemaV7');
  assert.ok(SRC_89D.includes("await actFn('/life/capsule'"), '抽卡走传入的 act(/life/capsule)');
  assert.ok(!SRC_89D.includes('fetch(') && !SRC_89D.includes('XMLHttpRequest'), '89d 不自己 fetch');
  assert.ok(!/Math\.random|crypto\.|getRandomValues/.test(SRC_89D), '不本地掷骰（噪声用确定性 LCG）');
  assert.ok(!/https?:\/\//.test(SRC_89D), '不引外部网络资源');
  assert.ok(SRC_89D.includes('AudioContext') && SRC_89D.includes('createOscillator') && SRC_89D.includes('exponentialRampToValueAtTime'), 'WebAudio 全合成');
  assert.ok(SRC_89D.includes('prefers-reduced-motion') && SRC_89D.includes('twGcIsReduced'), 'reduced-motion 支持');
  assert.ok(SRC_89D.includes('localStorage') && SRC_89D.includes("'tw-sfx'"), '静音偏好持久（tw-sfx）');
  assert.ok(SRC_89D.includes('requestAnimationFrame') && SRC_89D.includes('cancelAnimationFrame') && SRC_89D.includes('devicePixelRatio'), 'Canvas DPR/rAF 清理');
  assert.ok(SRC_89D.includes('destroy()') && SRC_89D.includes('sfxRef.current.dispose'), '卸载清理音频/Canvas');
  // 8 只 SSR 母题
  for (const id of SSR_IDS) {
    assert.ok(SRC_89D.includes(id + ':'), 'SSR 母题映射缺 ' + id);
    assert.ok(SRC_37B.includes('tw-gc-motif-' + ({ sun_lamp: 'sun', cloud: 'cloud', moon_cat: 'moon', crane: 'crane', dew: 'dew', star_snail: 'snail', chime_ray: 'ray', tea_time: 'tea' }[id])), 'CSS 缺母题主题 ' + id);
  }
  for (const deco of ['sun', 'cloud', 'moon', 'crane', 'dew', 'snail', 'ray', 'tea']) {
    assert.ok(SRC_89D.includes("deco === '" + deco + "'"), '母题装饰缺 ' + deco);
  }
  // 关键锚点
  for (const a of ['data-v5-overlay', 'data-v5-phase', 'data-v5-stamps', 'data-v5-opened-count', 'data-v5-capsule', 'data-v5-opened',
    'data-v5-charm-result', 'data-v5-rarity', 'data-v5-new', 'data-v5-featured', 'data-v5-bond', 'data-v5-bond-name', 'data-v5-copies',
    'data-v5-tray', 'data-v5-gain', 'data-v5-short', 'data-v5-jar', 'data-v5-up', 'data-v5-ticket', 'data-v5-coin-tray', 'data-v5-machine',
    'data-v5-slot', 'data-v5-inserted', 'data-v5-crank-ready', 'data-v5-crank-turns', 'data-v5-action', 'data-v5-summary', 'data-v5-best',
    'data-v5-reveal', 'data-v5-reveal-charm', 'data-v5-reveal-stage', 'data-v5-reveal-skip']) {
    assert.ok(SRC_89D.includes(a), '89d 缺锚点 ' + a);
  }
  for (const act of ['coin-1', 'coin-10', 'crank', 'open-all', 'crank-again', 'ticket', 'close', 'skip-reveal']) {
    assert.ok(SRC_89D.includes(act), '89d 缺 data-v5-action ' + act);
  }
  // 时长常量：R 0.8–1.1s、SR 1.6–2.2s、SSR 3.5–5s、46 金粒
  assert.ok(SRC_89D.includes('quick ? 420 : 950') && SRC_89D.includes('quick ? 900 : 1900'), 'R/SR 揭示时长落区间');
  assert.ok(SRC_89D.includes('ascend ? 4900 : 4600'), 'SSR 总时长 3.5–5s');
  assert.ok(SRC_89D.includes('const TW_GC_SSR_PARTICLES = 46'), 'SSR 金粒 30–50');
  // BANNED 文案（89d 与 37b 源码）
  for (const word of ['出发', '目的地', '失败', '倒计时', '归期', '领取', '属性', '进度', '奖励', '等级', '每日任务', '剩余', '充值', '购买', '付费', '限时', '体力', '广告', '这一轮收好啦', '木托盘里的 10 颗胶囊']) {
    assert.ok(!SRC_89D.includes(word), '89d 不应出现禁用词「' + word + '」');
    assert.ok(!SRC_37B.includes(word), '37b 不应出现禁用词「' + word + '」');
  }
  for (const ico of ['🪙', '🎟', '🥚', '🔮', '🎰', '🧺', '□']) assert.ok(!SRC_89D.includes(ico), '不用缺字 emoji 当按钮：' + ico);
  assert.ok(SRC_37B.includes('@keyframes tw-gc-shake') && SRC_37B.includes('@keyframes tw-gc-cap-drop') && SRC_37B.includes('@keyframes tw-gc-ssr-flash') && SRC_37B.includes('@keyframes tw-gc-rays-turn'), '关键动效存在');
  assert.ok(SRC_37B.includes('prefers-reduced-motion'), 'CSS reduced-motion 降级存在');
  assert.ok(SRC_89.includes('TwGachaCinemaV7') && SRC_89.includes('TwCabinetV7'), '89 接线 V7 gacha/cabinet');
});

// ═════════════════════════════ 2. 待机：夜场 + 机台 + 票币 + UP + 规则 ═════════════════════════════

test('待机：TravelWorld 选 V7 剧场；机台/两枚票币/UP 海报/邮票罐/小票；摇柄未投币禁用；规则可查；静音持久', async () => {
  const hh = makeHarness();
  hh.paint();
  await openMachine(hh);
  let g = hh.oneAttr('data-v5-overlay', 'capsule');
  assert.equal(g.props['data-v7-overlay'], 'gacha');
  assert.equal(g.props['data-v5-phase'], 'idle');
  assert.equal(g.props['data-v5-stamps'], '30');
  assert.equal(g.props['data-v5-inserted'], '0');
  assert.equal(hh.byClass('tw-gc-stage-idle').length, 1);
  assert.equal(hh.byClass('tw-gc-machine').length, 1);
  assert.equal(hh.byClass('tw-gc-machine-art').length, 1, '机台图在');
  assert.equal(hh.byClass('tw-gc-fx').length, 1, 'Canvas 粒子层在（无 rAF 环境不启动）');
  assert.equal(hh.oneAttr('data-v5-tender', '1').props['data-v5-action'], 'coin-1');
  assert.equal(hh.oneAttr('data-v5-tender', '10').props['data-v5-action'], 'coin-10');
  assert.equal(hh.byClass('tw-gc-coin').length, 2, '两枚实物票币');
  assert.equal(hh.oneAttr('data-v5-up-poster', '1').props['data-v5-up'], 'sun_lamp');
  assert.equal(hh.byClass('tw-gc-up-img').length, 1, 'UP 海报图');
  assert.equal(hh.byClass('tw-gc-jar').length, 1, '邮票罐');
  assert.ok(hh.text().includes('慢吞吞扭蛋剧场') && hh.text().includes('夜场'));
  assert.ok(hh.text().includes('本期 UP') && hh.text().includes('小太阳灯'));
  assert.equal(hh.byClass('tw-gc-steps').length, 0, '删掉底部 ①投币 ②摇柄 ③开蛋 步骤条');
  assert.ok(hh.byClass('tw-gc-idle-plaque').length === 1 && hh.text().includes('先投币'), '只留机台小牌「先投币」');
  assert.equal(hh.byClass('tw-gc-card').length, 0, '还没抽，无结果卡');
  const crank = hh.oneAttr('data-v5-action', 'crank');
  assert.equal(crank.props.disabled, true, '没投币摇柄不可摇');
  assert.equal(crank.props['data-v5-crank-ready'], '0');
  assert.equal(hh.oneAttr('data-v5-slot', '1').props['data-v5-slot'], '1');
  assertClean(hh, 'V7 待机');
  // 小票 · 规则（默认折叠 → 点开可查概率/保底/UP/重复/邮票来源）
  assert.equal(hh.byAttr('data-v5-ticket').length, 0, '规则默认折叠');
  await hh.click(hh.oneAttr('data-v5-action', 'ticket'));
  assert.equal(hh.oneAttr('data-v5-overlay', 'capsule').props['data-v5-ticket-open'], '1');
  let text = hh.text();
  for (const phrase of ['SSR 3%', 'SR 17%', 'R 80%', '启程', '前 10 回内必见 SSR', '还差 10 回', '本期 UP', '重复', '一枚 1 邮票', '新明信片首次收录得邮票']) {
    assert.ok(text.includes(phrase), '小票应出现：' + phrase);
  }
  assert.ok(!text.includes('任务') && !text.includes('签到'));
  await hh.click(hh.oneAttr('data-v7-action', 'ticket-close'));
  assert.equal(hh.byAttr('data-v5-ticket').length, 0);
  assertClean(hh, 'V7 规则小票');
  // 静音开关：持久到 localStorage['tw-sfx']
  assert.equal(hh.oneAttr('data-v7-action', 'sound').props['data-v7-sound'], 'on');
  await hh.click(hh.oneAttr('data-v7-action', 'sound'));
  assert.equal(hh.oneAttr('data-v7-action', 'sound').props['data-v7-sound'], 'off');
  assert.equal(hh.ls()['tw-sfx'], 'off');
  await hh.click(hh.oneAttr('data-v7-action', 'sound'));
  assert.equal(hh.ls()['tw-sfx'], 'on');
  // 关闭回邮局场景
  await hh.click(hh.oneAttr('data-v5-action', 'close'));
  assert.equal(hh.byAttr('data-v5-overlay').length, 0);
  assert.equal(hh.sandbox.__stageProps.scene, 'post');
  assertClean(hh, 'V7 关闭');
});

// ═════════════════════════════ 3. 投币 → 摇柄 → 落蛋 → R 揭示 → 结算 ═════════════════════════════

test('单抽 R：投币（不请求）→ 摇柄（POST count=1）→ 落蛋计时 → 点蛋先 opened 再揭示 0.95s → 结算；再摇重新 POST', async () => {
  const server = makeServer(worldHome({ stamps: 11 }), [ITEM('paper_boat', 'R', true)]);
  const hh = makeHarness({ server });
  hh.paint();
  await openMachine(hh);
  await hh.click(hh.oneAttr('data-v5-action', 'coin-1'));
  assert.equal(hh.state.calls.length, 0, '投币不发请求');
  assert.equal(hh.oneAttr('data-v5-overlay', 'capsule').props['data-v5-inserted'], '1');
  assert.equal(hh.oneAttr('data-v5-action', 'coin-1').props['data-v5-used'], '1');
  assert.equal(hh.oneAttr('data-v5-action', 'crank').props.disabled, false, '投币后摇柄可摇');
  assert.ok(hh.byClass('tw-gc-slot-on').length === 1, '投币口发亮');
  assert.ok(hh.text().includes('已投 1 枚'));
  assertClean(hh, '投币后');
  // 摇柄 → 请求发出，进入 rolling；结果还没落盘前没有胶囊
  await hh.click(hh.oneAttr('data-v5-action', 'crank'));
  assert.deepEqual(hh.state.calls.map((c) => [c.path, c.body]), [['/life/capsule', { count: 1 }]]);
  let g = hh.oneAttr('data-v5-overlay', 'capsule');
  assert.equal(g.props['data-v5-phase'], 'rolling');
  assert.equal(g.props['data-v5-inserted'], '0', '投入的币已入机器');
  assert.equal(hh.byAttr('data-v5-capsule').length, 0, '摇的时间还没落蛋');
  assert.equal(hh.oneAttr('data-v5-tray', '1').props['data-v5-tray'], '1');
  assertClean(hh, '摇柄 rolling');
  // 760ms 第一颗落下
  hh.advance(700);
  assert.equal(hh.byAttr('data-v5-capsule').length, 0, '700ms 还没落蛋');
  hh.advance(60);
  assert.equal(hh.byAttr('data-v5-capsule').length, 1, '760ms 胶囊落盘');
  let cap = hh.oneAttr('data-v5-capsule', '0');
  assert.equal(cap.props['data-v5-opened'], '0');
  assert.equal(cap.props['data-v5-rarity'], undefined, '未开不泄露稀有度');
  assert.equal(cap.props['data-v5-charm-result'], undefined, '未开不泄露名字');
  assert.ok(!hh.text().includes('纸船'), '未开不剧透名字');
  assert.ok(clsOf(cap).includes('tw-gc-cap'));
  hh.advance(300);
  g = hh.oneAttr('data-v5-overlay', 'capsule');
  assert.equal(g.props['data-v5-phase'], 'ready');
  assert.equal(hh.byAttr('data-v5-action', 'open-all').length, 1, '落完出现「全部打开」');
  assertClean(hh, '胶囊落盘');
  // 点蛋：opened 先落（底下的 mini 卡已有结果锚点），再叠 R 揭示层
  await hh.click(hh.oneAttr('data-v5-capsule', '0'));
  let opened = hh.byAttr('data-v5-capsule', '0');
  assert.equal(opened.length, 1);
  assert.equal(opened[0].props['data-v5-opened'], '1', '点击先写 opened');
  assert.equal(opened[0].props['data-v5-rarity'], 'R');
  assert.equal(opened[0].props['data-v5-charm-result'], 'paper_boat');
  assert.equal(hh.oneAttr('data-v5-overlay', 'capsule').props['data-v5-opened-count'], '1');
  assert.equal(hh.oneAttr('data-v5-overlay', 'capsule').props['data-v7-phase'], 'reveal');
  assert.equal(hh.oneAttr('data-v5-reveal', 'R').props['data-v5-reveal-charm'], 'paper_boat');
  assert.equal(hh.oneAttr('data-v5-reveal', 'R').props['data-v5-reveal-stage'], 'show');
  let text = hh.text();
  for (const phrase of ['纸船', 'R', '初见', 'NEW', '在洗脸盆里绕过一小圈']) assert.ok(text.includes(phrase), 'R 揭示应出现：' + phrase);
  assertClean(hh, 'R 揭示');
  // R 0.8–1.1s：950ms 后自动收好 → 结算
  hh.advance(900);
  assert.equal(hh.byAttr('data-v5-reveal').length, 1, '900ms 仍在 R 揭示（≥0.8s）');
  hh.advance(60);
  assert.equal(hh.byAttr('data-v5-reveal').length, 0, '950ms 收好');
  const over = hh.oneAttr('data-v5-summary', '1');
  assert.equal(over.props['data-v5-capsule'], '0');
  assert.equal(over.props['data-v5-opened'], '1');
  assert.equal(over.props['data-v5-bond'], '1');
  text = hh.text();
  assert.ok(text.includes('纸船') && text.includes('初见'));
  assert.ok(text.includes('都是新朋友，住进来啦'));
  assert.equal(hh.oneAttr('data-v5-overlay', 'capsule').props['data-v5-phase'], 'done');
  assert.equal(hh.oneAttr('data-v5-overlay', 'capsule').props['data-v5-stamps'], '10');
  assert.equal(hh.state.calls.length, 1, '开蛋/揭示/结算不发请求');
  assert.equal(hh.server.sl.capsules.stamps, 10, '11 - 1');
  // 再摇一次：重新 POST，不本地重放
  await hh.click(hh.oneAttr('data-v5-action', 'crank-again'));
  assert.equal(hh.state.calls.length, 2);
  assert.deepEqual(hh.state.calls[1], { path: '/life/capsule', body: { count: 1 } });
  assert.equal(hh.oneAttr('data-v5-overlay', 'capsule').props['data-v5-phase'], 'rolling');
  hh.advance(1100);
  assert.equal(hh.byAttr('data-v5-capsule').length, 1);
  assert.equal(hh.byAttr('data-v5-capsule')[0].props['data-v5-opened'], '0', '新一轮回到未开');
  assertClean(hh, '再摇一次');
});

// ═════════════════════════════ 4. SR 揭示时长 ═════════════════════════════

test('单抽 SR：旋光星屑；1.6–2.2s 窗口内保持揭示，1.9s 收好进结算', async () => {
  const server = makeServer(worldHome({ stamps: 11 }), [ITEM('snowball', 'SR', true, { featured: false })]);
  const hh = makeHarness({ server });
  hh.paint();
  await openMachine(hh);
  await hh.click(hh.oneAttr('data-v5-action', 'coin-1'));
  await hh.click(hh.oneAttr('data-v5-action', 'crank'));
  hh.advance(1100);
  await hh.click(hh.oneAttr('data-v5-capsule', '0'));
  const rv = hh.oneAttr('data-v5-reveal', 'SR');
  assert.equal(rv.props['data-v5-reveal-charm'], 'snowball');
  assert.ok(hh.byClass('tw-gc-rv-ring').length === 1, 'SR 环状光效');
  assert.ok(hh.byClass('tw-gc-rv-star').length >= 12, 'SR 星屑 ≥12');
  assert.ok(hh.text().includes('雪球') && hh.text().includes('SR') && hh.text().includes('初见'));
  hh.advance(1600);
  assert.equal(hh.byAttr('data-v5-reveal').length, 1, '1.6s 时仍在 SR 揭示');
  hh.advance(300);
  assert.equal(hh.byAttr('data-v5-reveal').length, 0, '1.9s 收好');
  assert.equal(hh.oneAttr('data-v5-summary', '1').props['data-v5-rarity'], 'SR');
  assert.equal(hh.state.calls.length, 1);
  assertClean(hh, 'SR 结算');
});

// ═════════════════════════════ 5. SSR：四段 + 8 母题 + 升阶再炸 ═════════════════════════════

test('单抽 SSR：seam→burst→world→identity→settle 四段；46 金粒/震屏/母题/大图/UP·初见·铜印；4.6s 后自动进结算', async () => {
  const server = makeServer(worldHome({ stamps: 11 }), [ITEM('sun_lamp', 'SSR', true, { featured: true })]);
  const hh = makeHarness({ server });
  hh.paint();
  await openMachine(hh);
  await hh.click(hh.oneAttr('data-v5-action', 'coin-1'));
  await hh.click(hh.oneAttr('data-v5-action', 'crank'));
  hh.advance(1100);
  await hh.click(hh.oneAttr('data-v5-capsule', '0'));
  let rv = hh.oneAttr('data-v5-reveal', 'SSR');
  assert.equal(rv.props['data-v5-reveal-charm'], 'sun_lamp');
  assert.equal(rv.props['data-v5-reveal-stage'], 'seam', '0–0.55s 屏息金缝');
  assert.equal(rv.props['data-v7-motif'], 'sun');
  assert.equal(rv.props['data-v7-ssr-particles'], '46');
  assert.equal(rv.props['data-v7-ssr-upgrade'], '0');
  assert.ok(hh.byClass('tw-gc-ssr-seam').length === 1);
  assert.ok(hh.byClass('tw-gc-ssr-rays').length === 1 && hh.byClass('tw-gc-ssr-beam').length === 1);
  assert.ok(hh.byClass('tw-gc-mo-ray').length >= 12, '太阳灯母题：光轮射线');
  assertClean(hh, 'SSR seam');
  hh.advance(550);
  rv = hh.oneAttr('data-v5-reveal', 'SSR');
  assert.equal(rv.props['data-v5-reveal-stage'], 'burst', '0.55s 光爆');
  assert.ok(clsOf(rv).includes('tw-gc-st-burst'));
  hh.advance(500);
  assert.equal(hh.oneAttr('data-v5-reveal', 'SSR').props['data-v5-reveal-stage'], 'world', '1.05s 它的世界');
  assert.ok(hh.byClass('tw-gc-ssr-img').length === 1, '大图在 DOM');
  assert.ok(hh.text().includes('小太阳灯') && hh.text().includes('金色日出'), '名字 + 母题文案');
  hh.advance(1550);
  rv = hh.oneAttr('data-v5-reveal', 'SSR');
  assert.equal(rv.props['data-v5-reveal-stage'], 'identity', '2.6s 身份与关系');
  let text = hh.text();
  for (const p of ['SSR', '本期 UP', 'NEW · 初遇', '第一位住进小生灵柜', '夜里把屋子烘得暖暖的', '初见', '熟悉', '旅伴']) assert.ok(text.includes(p), 'SSR 身份区应出现：' + p);
  assert.equal(text.split('初见').length - 1, 1, '「初见」只在铜印出现一次（不再三遍重复）');
  assert.ok(!text.includes('初见 · NEW') && !text.includes('初见 · 第一位'), '旧的三遍「初见」文案已删');
  assert.equal(hh.byClass('tw-gc-seals-lg').length, 1, '三枚羁绊铜印');
  assert.equal(hh.byClass('tw-gc-seal').length, 3);
  assert.equal(hh.byClass('tw-gc-seal-on').length, 1, '新 SSR：只亮第 1 枚「初见」');
  assert.equal(hh.byClass('tw-gc-seal-off').length, 2, '后两枚未点亮');
  assert.ok(!hh.byClass('tw-gc-ssr-hint').length && !hh.byClass('tw-gc-ssr-skipnote').length, '删掉「点一下继续/右上角可跳过」说明文');
  assert.ok(hh.byAttr('data-v7-action', 'accept').length === 1, '收下按钮');
  hh.advance(800);
  assert.equal(hh.oneAttr('data-v5-reveal', 'SSR').props['data-v5-reveal-stage'], 'settle', '3.4s 定格');
  assert.equal(hh.byAttr('data-v5-reveal').length, 1, '定格仍保留');
  hh.advance(1300);
  assert.equal(hh.byAttr('data-v5-reveal').length, 0, '4.6s 自动进结算');
  assert.equal(hh.oneAttr('data-v5-summary', '1').props['data-v5-rarity'], 'SSR');
  assert.ok(hh.text().includes('都是新朋友，住进来啦'));
  assert.equal(hh.state.calls.length, 1);
  assertClean(hh, 'SSR 结算');
});

test('SSR 升阶：第 2 份在 3.05s 再炸一次（ascend），闪现/粒子二次 + 铜印「熟悉」；总时 4.9s', async () => {
  const server = makeServer(worldHome({ stamps: 11, owned: { moon_cat: 1 } }), [ITEM('moon_cat', 'SSR', false, { featured: false })]);
  const hh = makeHarness({ server });
  hh.paint();
  await openMachine(hh);
  await hh.click(hh.oneAttr('data-v5-action', 'coin-1'));
  await hh.click(hh.oneAttr('data-v5-action', 'crank'));
  hh.advance(1100);
  await hh.click(hh.oneAttr('data-v5-capsule', '0'));
  let rv = hh.oneAttr('data-v5-reveal', 'SSR');
  assert.equal(rv.props['data-v7-motif'], 'moon');
  assert.equal(rv.props['data-v7-ssr-upgrade'], '1', '第 2 份 → 升阶');
  assert.equal(rv.props['data-v5-reveal-stage'], 'seam');
  hh.advance(550); hh.advance(500); hh.advance(1550);
  assert.equal(hh.oneAttr('data-v5-reveal', 'SSR').props['data-v5-reveal-stage'], 'identity');
  assert.ok(hh.text().includes('升阶 · 初见 → 熟悉'), '升阶文案：初见 → 熟悉');
  assert.ok(hh.text().includes('羁绊 +1 · 熟悉'));
  assert.equal(hh.byClass('tw-gc-seal-on').length, 2, '升阶：亮到第 2 枚「熟悉」');
  assert.equal(hh.byClass('tw-gc-seal-cur').length, 1, '当前阶高亮');
  assert.equal(hh.byAttr('data-v7-new-stamp').length, 0, '不是初遇，不盖 NEW 印章');
  assert.equal(hh.byAttr('data-v7-postmark').length, 1, '升阶也落一枚邮戳');
  hh.advance(450);
  rv = hh.oneAttr('data-v5-reveal', 'SSR');
  assert.equal(rv.props['data-v5-reveal-stage'], 'ascend', '3.05s 再炸一次');
  assert.ok(hh.byClass('tw-gc-ssr-upg').length === 1);
  hh.advance(350);
  assert.equal(hh.oneAttr('data-v5-reveal', 'SSR').props['data-v5-reveal-stage'], 'settle');
  assert.equal(hh.byAttr('data-v5-reveal').length, 1, '定格');
  hh.advance(1500);
  assert.equal(hh.byAttr('data-v5-reveal').length, 0, '4.9s 收好');
  assert.equal(hh.oneAttr('data-v5-summary', '1').props['data-v5-bond'], '2');
  assert.equal(hh.oneAttr('data-v5-summary', '1').props['data-v5-bond-name'], '熟悉');
  assert.ok(hh.text().includes('羁绊 +1 · 熟悉'));
  assert.ok(!hh.text().includes('已满阶'));
  assertClean(hh, 'SSR 升阶结算');
});

test('8 只 SSR 母题：不同 id 给出不同 data-v7-motif 与不同母题装饰（云/蜗牛/茶壶抽样）', async () => {
  const cases = [
    ['cloud', 'cloud', 'tw-gc-mo-puff', '糖霜星雨'],
    ['star_snail', 'snail', 'tw-gc-mo-spiral', '银河旋臂'],
    ['tea_time', 'tea', 'tw-gc-mo-clock', '钟表蒸汽'],
  ];
  for (const [id, key, cls, world] of cases) {
    const server = makeServer(worldHome({ stamps: 11 }), [ITEM(id, 'SSR', true)]);
    const hh = makeHarness({ server });
    hh.paint();
    await openMachine(hh);
    await hh.click(hh.oneAttr('data-v5-action', 'coin-1'));
    await hh.click(hh.oneAttr('data-v5-action', 'crank'));
    hh.advance(1100);
    await hh.click(hh.oneAttr('data-v5-capsule', '0'));
    const rv = hh.oneAttr('data-v5-reveal', 'SSR');
    assert.equal(rv.props['data-v7-motif'], key, id + ' 的母题 key');
    assert.ok(hh.byClass(cls).length >= 1, id + ' 应有 ' + cls);
    hh.advance(1050);
    assert.ok(hh.text().includes(world), id + ' 世界文案「' + world + '」');
    assert.ok(hh.text().includes(CHARM_ROWS.find((r) => r[0] === id)[1]), id + ' 名字');
    assertClean(hh, 'SSR 母题 ' + id);
  }
});

test('SSR 跳过/收下/Esc：演出中「跳过」直达结算不丢结果不发请求；收下按钮同理', async () => {
  // 跳过：在 burst 阶段点跳过 → 立刻结算
  const s1 = makeServer(worldHome({ stamps: 11 }), [ITEM('crane', 'SSR', true)]);
  const h1 = makeHarness({ server: s1 });
  h1.paint();
  await openMachine(h1);
  await h1.click(h1.oneAttr('data-v5-action', 'coin-1'));
  await h1.click(h1.oneAttr('data-v5-action', 'crank'));
  h1.advance(1100);
  await h1.click(h1.oneAttr('data-v5-capsule', '0'));
  h1.advance(600);
  assert.equal(h1.oneAttr('data-v5-reveal', 'SSR').props['data-v5-reveal-stage'], 'burst');
  assert.equal(h1.oneAttr('data-v5-action', 'skip-reveal').props['data-v5-reveal-skip'], '1');
  await h1.click(h1.oneAttr('data-v5-action', 'skip-reveal'));
  assert.equal(h1.byAttr('data-v5-reveal').length, 0, '跳过立刻隐藏揭示层');
  assert.equal(h1.oneAttr('data-v5-summary', '1').props['data-v5-charm-result'], 'crane');
  assert.equal(h1.oneAttr('data-v5-summary', '1').props['data-v5-opened'], '1');
  assert.equal(h1.state.calls.length, 1, '跳过不重发请求');
  assert.equal(h1.pendingTimers(), 0, '跳过清空定时器');
  h1.advance(5000);
  assert.equal(h1.oneAttr('data-v5-summary', '1').props['data-v5-charm-result'], 'crane', '结果不丢');
  assertClean(h1, 'SSR 跳过');

  // 收下：identity 阶段点「收下」直接进结算（不自动再演）
  const s2 = makeServer(worldHome({ stamps: 11 }), [ITEM('dew', 'SSR', true)]);
  const h2 = makeHarness({ server: s2 });
  h2.paint();
  await openMachine(h2);
  await h2.click(h2.oneAttr('data-v5-action', 'coin-1'));
  await h2.click(h2.oneAttr('data-v5-action', 'crank'));
  h2.advance(1100);
  await h2.click(h2.oneAttr('data-v5-capsule', '0'));
  h2.advance(2600);
  assert.equal(h2.oneAttr('data-v5-reveal', 'SSR').props['data-v5-reveal-stage'], 'identity');
  const accept = h2.oneAttr('data-v7-action', 'accept');
  accept.props.onClick({ stopPropagation() {} });
  h2.paint();
  assert.equal(h2.byAttr('data-v5-reveal').length, 0);
  assert.equal(h2.oneAttr('data-v5-summary', '1').props['data-v5-charm-result'], 'dew');
  assert.equal(h2.state.calls.length, 1);

  // Esc 在演出中 = 跳过（不是关面板）；静止托盘 Esc 不动作
  const s3 = makeServer(worldHome({ stamps: 11 }), [ITEM('cloud', 'SSR', true)]);
  const h3 = makeHarness({ server: s3 });
  h3.paint();
  await openMachine(h3);
  await h3.click(h3.oneAttr('data-v5-action', 'coin-1'));
  await h3.click(h3.oneAttr('data-v5-action', 'crank'));
  h3.advance(1100);
  await h3.click(h3.oneAttr('data-v5-capsule', '0'));
  h3.advance(600);
  await h3.fireKey('Escape');
  assert.equal(h3.byAttr('data-v5-reveal').length, 0, 'Esc 跳过揭示');
  assert.equal(h3.oneAttr('data-v5-summary', '1').props['data-v5-charm-result'], 'cloud', 'Esc 不关面板、不丢结果');
  assert.equal(h3.byAttr('data-v5-overlay', 'capsule').length, 1);
  assert.equal(h3.state.calls.length, 1);
});

test('十连：10 颗依次落盘（间隔 122ms）→ 点一颗先 opened → 全部打开快速连开（R 420ms / SR 900ms / SSR 全屏）→ 跳过直达总览；再摇重新 POST count=10', async () => {
  const ten = [
    ITEM('paper_boat', 'R', true),
    ITEM('snowball', 'SR', true),
    ITEM('cloud', 'SSR', true, { featured: true }),
    ITEM('stamp', 'R', false),
    ITEM('moon_cat', 'SSR', true),
    ITEM('music_box', 'SR', false),
    ITEM('ticket', 'R', true),
    ITEM('button', 'R', true),
    ITEM('shell', 'R', true),
    ITEM('snore_pot', 'SR', true),
  ];
  const server = makeServer(worldHome({ stamps: 30 }), ten);
  const hh = makeHarness({ server });
  hh.paint();
  await openMachine(hh);
  await hh.click(hh.oneAttr('data-v5-action', 'coin-10'));
  assert.equal(hh.oneAttr('data-v5-overlay', 'capsule').props['data-v5-inserted'], '10');
  await hh.click(hh.oneAttr('data-v5-action', 'crank'));
  assert.deepEqual(hh.state.calls.map((c) => [c.path, c.body]), [['/life/capsule', { count: 10 }]]);
  assert.equal(hh.oneAttr('data-v5-overlay', 'capsule').props['data-v5-phase'], 'rolling');
  assert.equal(hh.byAttr('data-v5-capsule').length, 0);
  hh.advance(1000);
  assert.equal(hh.byAttr('data-v5-capsule').length, 1, '1000ms 第 1 颗落盘');
  hh.advance(122 * 4);
  assert.equal(hh.byAttr('data-v5-capsule').length, 5, '4×122ms 后第 5 颗');
  hh.advance(122 * 5 + 300);
  assert.equal(hh.byAttr('data-v5-capsule').length, 10, '十颗依次落盘');
  assert.equal(hh.byAttr('data-v5-capsule').filter((n) => n.props['data-v5-opened'] === '1').length, 0);
  assert.ok(!hh.text().includes('糖霜云') && !hh.text().includes('月光猫'), '未开不剧透');
  assert.equal(hh.byAttr('data-v5-capsule').filter((n) => n.props['data-v5-rarity'] != null).length, 0, '未开无稀有度泄漏');
  let g = hh.oneAttr('data-v5-overlay', 'capsule');
  assert.equal(g.props['data-v5-phase'], 'ready');
  assert.equal(g.props['data-v5-count'], '10');
  assert.equal(g.props['data-v5-opened-count'], '0');
  assert.ok(hh.oneAttr('data-v5-tray', '1'));
  assert.ok(hh.byAttr('data-v5-action', 'open-all').length === 1);
  assertClean(hh, '十连落盘');

  // 先点开第 0 颗（R），0.95s 后回托盘，已开的那颗变成 mini 结果卡
  await hh.click(hh.oneAttr('data-v5-capsule', '0'));
  assert.equal(hh.oneAttr('data-v5-overlay', 'capsule').props['data-v5-opened-count'], '1');
  assert.equal(hh.oneAttr('data-v5-reveal', 'R').props['data-v5-reveal-charm'], 'paper_boat');
  hh.advance(1000);
  assert.equal(hh.byAttr('data-v5-reveal').length, 0);
  assert.equal(hh.byAttr('data-v5-capsule').length, 10, '已开 1 颗 + 未开 9 颗仍在托盘');
  assert.equal(hh.oneAttr('data-v5-overlay', 'capsule').props['data-v5-phase'], 'ready', '未全开仍是 ready');
  assert.equal(hh.byAttr('data-v5-capsule', '0')[0].props['data-v5-opened'], '1');
  assert.equal(hh.byAttr('data-v5-action', 'open-all').length, 1);
  assert.ok(hh.text().includes('纸船'));

  // 全部打开：快速连开；结果先全部 opened=10（数据先落），再演
  await hh.click(hh.oneAttr('data-v5-action', 'open-all'));
  g = hh.oneAttr('data-v5-overlay', 'capsule');
  assert.equal(g.props['data-v5-opened-count'], '10', '全部打开先把 opened 写满');
  assert.equal(hh.byAttr('data-v5-capsule').filter((n) => n.props['data-v5-opened'] === '1').length, 10);
  assert.equal(hh.byAttr('data-v5-reveal')[0].props['data-v5-reveal'], 'SR', '第 2 颗 SR 进入快速连开（第一颗之前已开）');
  hh.advance(900);
  assert.equal(hh.byAttr('data-v5-reveal')[0].props['data-v5-reveal'], 'SSR', 'SSR 打断连开进入全屏');
  assert.equal(hh.oneAttr('data-v5-reveal', 'SSR').props['data-v5-reveal-charm'], 'cloud');
  assert.equal(hh.oneAttr('data-v5-reveal', 'SSR').props['data-v7-motif'], 'cloud');
  // 跳过 → 直达结算，不重发请求
  await hh.click(hh.oneAttr('data-v5-action', 'skip-reveal'));
  assert.equal(hh.byAttr('data-v5-reveal').length, 0);
  let sum = hh.oneAttr('data-v5-summary', '1');
  assert.equal(sum.props['data-v5-summary'], '1');
  assert.equal(hh.oneAttr('data-v5-overlay', 'capsule').props['data-v5-phase'], 'done');
  assert.equal(hh.byAttr('data-v5-capsule').length, 10, '结算托盘 10 张');
  assert.equal(hh.byAttr('data-v5-capsule').filter((n) => n.props['data-v5-opened'] === '1').length, 10);
  const got = hh.byAttr('data-v5-charm-result').map((n) => n.props['data-v5-charm-result']).sort();
  assert.deepEqual(got, ten.map((x) => x.charmId).sort(), '跳过不丢任何结果');
  assert.equal(hh.byAttr('data-v5-rarity', 'SSR').length >= 2, true);
  assert.equal(hh.byAttr('data-v5-best', '1').length, 1, '最高稀有度「最亮的一颗」1 枚');
  assert.ok(clsOf(hh.oneAttr('data-v5-best', '1')).includes('tw-gc-best'));
  assert.ok(hh.text().includes('都是新朋友') === false, '有重复时不写「都是新朋友」');
  assert.ok(hh.text().includes('收好这一轮，柜子里又热闹了一点'));
  assert.equal(hh.byAttr('data-v5-capsule').filter((n) => n.props['data-v5-new'] === '1').length, 8);
  assert.equal(hh.oneAttr('data-v5-overlay', 'capsule').props['data-v5-stamps'], '20');
  assert.equal(hh.state.calls.length, 1, '全部打开/跳过都不发请求');
  assertClean(hh, '十连结算');
  // 再摇一次：重新 POST count=10，新托盘重置
  await hh.click(hh.oneAttr('data-v5-action', 'crank-again'));
  assert.equal(hh.state.calls.length, 2);
  assert.deepEqual(hh.state.calls[1], { path: '/life/capsule', body: { count: 10 } });
  assert.equal(hh.oneAttr('data-v5-overlay', 'capsule').props['data-v5-phase'], 'rolling');
  hh.advance(2600);
  assert.equal(hh.byAttr('data-v5-capsule').length, 10);
  assert.equal(hh.byAttr('data-v5-capsule').filter((n) => n.props['data-v5-opened'] === '1').length, 0, '新托盘全部重置为未开');
  assert.equal(hh.byAttr('data-v5-summary').length, 0);
  assertClean(hh, '十连再摇');
});

test('十连·全程跳过：落蛋途中点跳过 → 立刻完整结算（10 张、opened=10、不发额外请求、定时器清空）', async () => {
  const ten = SSR_IDS.map((id) => ITEM(id, 'SSR', true)).slice(0, 8).concat([ITEM('stamp', 'R', true), ITEM('shell', 'R', true)]);
  const server = makeServer(worldHome({ stamps: 30 }), ten);
  const hh = makeHarness({ server });
  hh.paint();
  await openMachine(hh);
  await hh.click(hh.oneAttr('data-v5-action', 'coin-10'));
  await hh.click(hh.oneAttr('data-v5-action', 'crank'));
  hh.advance(1100);
  assert.equal(hh.byAttr('data-v5-capsule').length, 1);
  const skip = hh.oneAttr('data-v5-action', 'skip-reveal');
  assert.ok(skip, '落蛋中也有跳过');
  await hh.click(skip);
  assert.equal(hh.byAttr('data-v5-reveal').length, 0);
  assert.equal(hh.byAttr('data-v5-capsule').length, 10, '跳过立刻显示全部 10 张');
  assert.equal(hh.byAttr('data-v5-capsule').filter((n) => n.props['data-v5-opened'] === '1').length, 10);
  assert.equal(hh.state.calls.length, 1, '跳过不重复请求');
  assert.equal(hh.pendingTimers(), 0, '跳过后定时器清空');
  assert.equal(hh.oneAttr('data-v5-overlay', 'capsule').props['data-v5-phase'], 'done');
  assert.equal(hh.byAttr('data-v5-best', '1').length, 1);
  hh.advance(3000);
  assert.equal(hh.byAttr('data-v5-summary', '1').length, 1);
  assert.equal(hh.byAttr('data-v5-capsule').length, 10);
  assertClean(hh, '十连跳过');
});

test('托盘静止时 Esc 不误关；关闭按钮再打开是全新待机；暗场演出中关闭可回场景', async () => {
  const server = makeServer(worldHome({ stamps: 30 }), [ITEM('paper_boat', 'R', true)]);
  const hh = makeHarness({ server });
  hh.paint();
  await openMachine(hh);
  await hh.click(hh.oneAttr('data-v5-action', 'coin-1'));
  await hh.click(hh.oneAttr('data-v5-action', 'crank'));
  hh.advance(1100);
  await hh.fireKey('Escape');
  assert.equal(hh.byAttr('data-v5-overlay', 'capsule').length, 1, '托盘静止 Esc 不动作（不误关）');
  assert.equal(hh.byAttr('data-v5-phase').length >= 1, true);
  await hh.click(hh.oneAttr('data-v5-capsule', '0'));
  // 演出中关闭：结果已落数据，关闭回场景（reduced 已无揭示时也安全）
  await hh.click(hh.oneAttr('data-v5-action', 'close'));
  assert.equal(hh.byAttr('data-v5-overlay').length, 0);
  assert.equal(hh.sandbox.__stageProps.scene, 'post');
  assert.equal(hh.server.sl.capsules.stamps, 29, '结果已入账，不因关闭回滚');
  await hh.click(hh.hot('machine'));
  const g = hh.oneAttr('data-v5-overlay', 'capsule');
  assert.equal(g.props['data-v5-phase'], 'idle', '重开回到全新待机');
  assert.equal(g.props['data-v5-stamps'], '29');
  assert.equal(hh.byAttr('data-v5-capsule').length, 0);
  assertClean(hh, '重开待机');
});

// ═════════════════════════════ 6. 跳过请求中 / reduced-motion / 静音 / 失败 ═════════════════════════════

test('reduced-motion：不挂演出层/不播粒子；摇完直接出完整结果，仍可再摇/收下', async () => {
  const ten = [ITEM('cloud', 'SSR', true), ITEM('paper_boat', 'R', true), ITEM('snowball', 'SR', true), ITEM('stamp', 'R', true),
    ITEM('shell', 'R', true), ITEM('button', 'R', true), ITEM('ticket', 'R', true), ITEM('music_box', 'SR', true), ITEM('moon_cat', 'SSR', true), ITEM('compass', 'SR', true)];
  const server = makeServer(worldHome({ stamps: 30 }), ten);
  const hh = makeHarness({ server, reduced: true });
  hh.paint();
  await openMachine(hh);
  assert.equal(hh.oneAttr('data-v5-overlay', 'capsule').props['data-v7-reduced'], '1');
  await hh.click(hh.oneAttr('data-v5-action', 'coin-10'));
  await hh.click(hh.oneAttr('data-v5-action', 'crank'));
  await hh.flush?.();
  let g = hh.oneAttr('data-v5-overlay', 'capsule');
  assert.equal(g.props['data-v5-phase'], 'done', 'reduced：响应回来直接 done');
  assert.equal(hh.byAttr('data-v5-reveal').length, 0, '不挂揭示层');
  assert.equal(hh.byAttr('data-v5-capsule').length, 10, '直接完整结算');
  assert.equal(hh.byAttr('data-v5-capsule').filter((n) => n.props['data-v5-opened'] === '1').length, 10);
  assert.equal(hh.byAttr('data-v5-summary', '1').length, 1);
  assert.equal(hh.byAttr('data-v5-best', '1').length, 1);
  assert.equal(hh.pendingTimers(), 0, 'reduced 不排演出定时器');
  assert.equal(hh.state.calls.length, 1);
  assertClean(hh, 'reduced 结算');
  // reduced 下仍可再摇（重新请求）→ 再次直接结算
  await hh.click(hh.oneAttr('data-v5-action', 'crank-again'));
  assert.equal(hh.state.calls.length, 2);
  await hh.flush?.();
  assert.equal(hh.oneAttr('data-v5-overlay', 'capsule').props['data-v5-phase'], 'done');
  assert.equal(hh.state.calls.length, 2);
  // 收下关闭
  await hh.click(hh.oneAttr('data-v7-action', 'accept'));
  assert.equal(hh.byAttr('data-v5-overlay').length, 0);
});

test('静音：默认开；Toggle 写 tw-sfx=off 后不再建音频节点；SSR 有低频下潜（90→38Hz）+ 钟声；恢复后可静音', async () => {
  const server = makeServer(worldHome({ stamps: 11 }), [ITEM('sun_lamp', 'SSR', true, { featured: true })]);
  const hh = makeHarness({ server });
  hh.paint();
  await openMachine(hh);
  assert.equal(hh.audio.stats.oscs, 0, '打开不自动播音（等用户操作）');
  await hh.click(hh.oneAttr('data-v5-action', 'coin-1'));
  assert.ok(hh.audio.stats.oscs > 0, '投币有金属叮');
  assert.equal(hh.audio.stats.contexts, 1, '复用单个 AudioContext');
  const afterCoin = hh.audio.stats.oscs;
  await hh.click(hh.oneAttr('data-v5-action', 'crank'));
  assert.ok(hh.audio.stats.oscs > afterCoin, '摇柄有棘轮/蓄力声');
  const beforeMute = hh.audio.stats.oscs;
  await hh.click(hh.oneAttr('data-v7-action', 'sound'));
  assert.equal(hh.oneAttr('data-v7-action', 'sound').props['data-v7-sound'], 'off');
  assert.equal(hh.ls()['tw-sfx'], 'off');
  hh.advance(1100);
  assert.equal(hh.audio.stats.oscs, beforeMute, '静音后落蛋不再建节点');
  await hh.click(hh.oneAttr('data-v5-capsule', '0'));
  hh.advance(600);
  assert.equal(hh.audio.stats.oscs, beforeMute, '静音后 SSR 也不建节点');
  // 静音下流程仍完整：跳过 → 结算
  await hh.click(hh.oneAttr('data-v5-action', 'skip-reveal'));
  assert.equal(hh.oneAttr('data-v5-summary', '1').props['data-v5-charm-result'], 'sun_lamp');
  // 恢复声音：下次操作重新建节点
  await hh.click(hh.byAttr('data-v7-action', 'sound')[0]);
  assert.equal(hh.ls()['tw-sfx'], 'on');
  await hh.click(hh.oneAttr('data-v5-action', 'crank-again'));
  assert.ok(hh.audio.stats.oscs > beforeMute, '取消静音后重新有声音');
  assert.equal(hh.audio.stats.contexts, 1, '仍复用同一 AudioContext');

  // SSR 低频下潜 + 钟声：新 harness 跑一次未静音的 SSR
  const s2 = makeServer(worldHome({ stamps: 11 }), [ITEM('moon_cat', 'SSR', true)]);
  const h2 = makeHarness({ server: s2 });
  h2.paint();
  await openMachine(h2);
  await h2.click(h2.oneAttr('data-v5-action', 'coin-1'));
  await h2.click(h2.oneAttr('data-v5-action', 'crank'));
  h2.advance(1100);
  await h2.click(h2.oneAttr('data-v5-capsule', '0'));
  h2.advance(550);
  const log = h2.audio.stats.oscLog;
  assert.ok(log.some((e) => e.type === 'sine' && e.log.some(([m, v]) => m === 'exp' && v <= 40)), 'SSR 低频下潜到 ≤40Hz');
  assert.ok(log.some((e) => e.freq === 523 || e.freq === 659 || e.freq === 784 || e.freq === 988), 'SSR 钟声琶音（C5/E5/G5/B5）');
  assert.ok(log.length > 24, 'SSR 分层叠加多层音（实际振荡器 ' + log.length + ' 个）');
});

test('失败/余额不足：不扣票、不出胶囊、投币保留；断网/服务端 no-stamps 同语义；恢复后可重摇', async () => {
  const init = worldHome({ stamps: 11 });
  const server = makeServer(init, [ITEM('paper_boat', 'R', true)]);
  const hh = makeHarness({ server });
  hh.paint();
  await openMachine(hh);
  server.setFail('no-stamps');
  await hh.click(hh.oneAttr('data-v5-action', 'coin-1'));
  await hh.click(hh.oneAttr('data-v5-action', 'crank'));
  await hh.flush?.();
  assert.equal(hh.state.calls.length, 1);
  assert.equal(hh.state.calls[0].path, '/life/capsule');
  let g = hh.oneAttr('data-v5-overlay', 'capsule');
  assert.equal(g.props['data-v5-phase'], 'idle', '失败仍停在待机');
  assert.equal(g.props['data-v5-inserted'], '1', '投币保留在投币口');
  assert.equal(hh.byAttr('data-v5-capsule').length, 0, '不出胶囊');
  assert.equal(hh.byAttr('data-v5-short', '1').length, 1, '有短提示');
  assert.ok(hh.text().includes('邮票不够'));
  assert.equal(hh.server.sl.capsules.stamps, 11, '不扣票');
  assertClean(hh, '失败 no-stamps');
  // 恢复：可再次摇（不用重新投币）
  server.setFail('');
  await hh.click(hh.oneAttr('data-v5-action', 'crank'));
  assert.equal(hh.state.calls.length, 2);
  hh.advance(1100);
  assert.equal(hh.byAttr('data-v5-capsule').length, 1, '恢复后正常落蛋');
  // 再开一轮：断网
  await hh.click(hh.oneAttr('data-v5-capsule', '0'));
  hh.advance(1000);
  server.setFail('network');
  await hh.click(hh.oneAttr('data-v5-action', 'crank-again'));
  assert.equal(hh.state.calls.length, 3);
  g = hh.oneAttr('data-v5-overlay', 'capsule');
  assert.equal(g.props['data-v5-phase'], 'done', '失败回到上一轮结算（结果不丢）');
  assert.equal(hh.oneAttr('data-v5-summary', '1').props['data-v5-charm-result'], 'paper_boat');
  assert.ok(hh.text().includes('没连上') || hh.byAttr('data-v5-short', '1').length >= 1);
  assert.equal(hh.server.sl.capsules.stamps, 10, '失败不扣票');
  assertClean(hh, '失败 network');

  // 0 邮票：点币只短提示、不请求
  const poor = worldHome({ stamps: 0 });
  const s0 = makeServer(poor, [ITEM('paper_boat', 'R', true)]);
  const h0 = makeHarness({ server: s0 });
  h0.paint();
  await openMachine(h0);
  assert.equal(h0.oneAttr('data-v5-action', 'coin-1').props['aria-disabled'], 'true');
  assert.equal(h0.oneAttr('data-v5-action', 'coin-10').props['aria-disabled'], 'true');
  await h0.click(h0.oneAttr('data-v5-action', 'coin-1'));
  assert.equal(h0.state.calls.length, 0, '余额不足不发请求');
  assert.equal(h0.oneAttr('data-v5-overlay', 'capsule').props['data-v5-inserted'], '0');
  assert.ok(h0.text().includes('邮票不够'));
  assertClean(h0, '0 邮票');
});

test('开合 5 次无残留：关在演出中 → 清定时器/关 AudioContext/卸载组件；重开全新 idle；无自动播放', async () => {
  const server = makeServer(worldHome({ stamps: 30 }), [ITEM('paper_boat', 'R', true), ITEM('snowball', 'SR', true)]);
  const hh = makeHarness({ server });
  hh.paint();
  assert.equal(hh.audio.stats.oscs, 0, '打开前无音频');
  for (let round = 0; round < 5; round += 1) {
    if (round === 0) await hh.click(hh.hot('door'));
    if (round === 0) await hh.click(hh.hot('gate'));
    const oscBeforeOpen = hh.audio.stats.oscs;
    await hh.click(hh.hot('machine'));
    assert.equal(hh.audio.stats.oscs, oscBeforeOpen, '打开本身不自动播放');
    assert.equal(hh.oneAttr('data-v5-overlay', 'capsule').props['data-v5-phase'], 'idle', '第 ' + (round + 1) + ' 次重开是全新 idle');
    assert.equal(hh.byAttr('data-v5-capsule').length, 0, '旧结果不带回来');
    await hh.click(hh.oneAttr('data-v5-action', 'coin-1'));
    assert.ok(hh.audio.stats.oscs > oscBeforeOpen, '投币有金属叮（每次新 context）');
    await hh.click(hh.oneAttr('data-v5-action', 'crank'));
    hh.advance(1100);
    assert.equal(hh.byAttr('data-v5-capsule').length, 1);
    await hh.click(hh.oneAttr('data-v5-capsule', '0'));
    assert.equal(hh.byAttr('data-v5-reveal').length, 1, '正在揭示时关闭');
    assert.ok(hh.pendingTimers() > 0);
    await hh.click(hh.oneAttr('data-v5-action', 'close'));
    assert.equal(hh.byAttr('data-v5-overlay').length, 0, '关闭回场景');
    assert.equal(hh.pendingTimers(), 0, '卸载清空定时器');
    assert.equal(hh.audio.stats.closed, round + 1, '卸载关闭 AudioContext');
    hh.advance(5000);
    assert.equal(hh.byAttr('data-v5-overlay').length, 0, '旧定时器不再弹层');
  }
  assert.equal(hh.audio.stats.contexts, 5, '每次重开各一个 AudioContext，无累积泄漏');
  assert.equal(hh.audio.stats.closed, 5);
  assert.equal(hh.sandbox.__stageProps.scene, 'post', '场景不丢');
  const beforeReopen = hh.audio.stats.oscs;
  await hh.click(hh.hot('machine'));
  assert.equal(hh.oneAttr('data-v5-overlay', 'capsule').props['data-v5-phase'], 'idle');
  assert.equal(hh.audio.stats.oscs, beforeReopen, '打开本身不自动播音');
  assertClean(hh, '重开 5 次');
});

// ═════════════════════════════ 7. 小生灵柜 V7（89h / 37c） ═════════════════════════════

test('小生灵柜 V7：64 只动态三层展架（16/24/24）+ 大图展台 + 三铜印/下一阶 + 未拥有剪影不剧透 + 新住客 + 旅装满阶换图', async () => {
  const initial = worldHome({ owned: { cloud: 4, tea_time: 2, moon_cat: 1 } });
  const server = makeServer(initial, []);
  const hh = makeHarness({ server, storage: { 'tw-cab-new:v1': JSON.stringify(['cloud', 'moon_cat']) } });
  hh.paint();
  await hh.click(hh.hot('shelf'));
  const cab = hh.oneAttr('data-v5-overlay', 'cabinet');
  assert.equal(cab.props['data-v7-overlay'], 'cabinet');
  assert.equal(hh.byAttr('data-v5-shelf').length, 3, '三层展架（SSR/SR/R）');
  assert.equal(hh.byAttr('data-v5-charm').length, 64, '64 只都摆上展架（目录来自后端，不写死 40）');
  assert.equal(hh.byAttr('data-v5-charm').filter((n) => n.props['data-v5-owned'] === '1').length, 3, '3 只已拥有');
  assert.ok(hh.oneAttr('data-v5-up', 'sun_lamp'), 'UP 铜牌');
  assert.ok(hh.byClass('tw-cabv7-dome').length === 64, '每只是灯罩展位（不是 40 格库存表）');
  // 默认选中已拥有的一只（不是锁定的 UP sun_lamp）：首屏右展台就是大图 + 名字 + quip
  assert.equal(hh.byAttr('data-v5-charm-view')[0].props['data-v5-charm-view'], 'cloud', '默认选中已拥有的糖霜云');
  assert.ok(hh.text().includes('糖霜云') && hh.text().includes('在窗边下一场很小的雨'), '首屏右展台不空白');
  assert.equal(hh.byClass('tw-cabv7-view-lock').length, 0, '默认选中不是锁定剪影');
  assert.equal(textOf(hh.one('tw-cabv7-viewname')), '糖霜云', '右展台名字是已拥有的糖霜云');
  // 16 SSR / 24 SR / 24 R 每层都 > 8 格 → 3 对左右箭头 + 边缘渐隐 + 「共 N 只」提示
  assert.equal(hh.byClass('tw-cabv7-arrow').length, 6, 'SSR/SR/R 三层各一对左右箭头');
  assert.equal(hh.byClass('tw-cabv7-arrow-l').length, 3);
  assert.equal(hh.byClass('tw-cabv7-arrow-r').length, 3);
  assert.equal(hh.byClass('tw-cabv7-rowwrap-scroll').length, 3, '可横滑三层都有边缘渐隐');
  assert.equal(hh.byClass('tw-cabv7-more').length, 3);
  assert.ok(hh.text().includes('共 16 只 · 左右滑动') && hh.text().includes('共 24 只 · 左右滑动'), '可滑提示（含每层总数）');
  // 箭头点击：把行 scrollLeft 往右推（假 DOM：给 row 一个可写 scrollLeft）
  const arrowR = hh.byClass('tw-cabv7-arrow-r')[0];
  const fakeRow = { scrollLeft: 0, clientWidth: 480 };
  const fakeShelf = { querySelector: () => fakeRow };
  arrowR.props.onClick({ currentTarget: { closest: () => fakeShelf } });
  assert.ok(fakeRow.scrollLeft > 0, '点箭头把展架往右翻');
  assert.equal(arrowR.props['data-cab-rar'], 'SSR', '箭头属于第一层 SSR 行');
  // 24 只的 R 行：点右箭头同样推进滚动
  const rArrow = hh.byClass('tw-cabv7-arrow-r').filter((n) => n.props['data-cab-rar'] === 'R')[0];
  const rRow = { scrollLeft: 0, clientWidth: 480 };
  rArrow.props.onClick({ currentTarget: { closest: () => ({ querySelector: () => rRow }) } });
  assert.ok(rRow.scrollLeft > 0, 'R 行箭头也能翻');
  // 未拥有：不剧透名字/怪癖；「？」铜牌
  const locked = hh.oneAttr('data-v5-charm', 'snore_pot');
  assert.equal(locked.props['data-v5-owned'], '0');
  assert.ok(!hh.text().includes('打鼾茶壶'), '未拥有不显示名字');
  assert.ok(hh.byClass('tw-cabv7-q').length > 0, '未拥有有「？」黄铜牌');
  // 选中已拥有：糖霜云（4 份 → 旅伴）
  await hh.click(hh.oneAttr('data-v5-charm', 'cloud'));
  let view = hh.oneAttr('data-v5-charm-view', 'cloud');
  assert.equal(view.props['data-v5-rarity'], 'SSR');
  assert.equal(hh.oneAttr('data-v5-charm', 'cloud').props['data-v5-bond'], '3');
  let text = hh.text();
  for (const ph of ['糖霜云', '在窗边下一场很小的雨', '旅伴', '已拥有 ×4', '已满阶 · 旅伴', '新住客', '旅装']) assert.ok(text.includes(ph), '选中糖霜云应出现：' + ph);
  assert.equal(hh.byClass('tw-cabv7-seal-on').length, 3, '三枚铜印全亮');
  assert.equal(hh.byClass('tw-cabv7-bigimg').length, 1, '大图展台图在');
  // 旅装：满阶 SSR → trip-<id>.png（缺图自动回落 charm-<id>.png）
  let big = hh.one('tw-cabv7-bigimg');
  assert.ok(String(big.props.src).includes('/life/art/trip-cloud.png'), '满阶 SSR 大图用旅装');
  big.props.onError();
  hh.paint();
  big = hh.one('tw-cabv7-bigimg');
  assert.ok(String(big.props.src).includes('/life/art/charm-cloud.png'), '旅装缺图回落普通图');
  assert.equal(hh.oneAttr('data-v5-charm', 'cloud').props['data-v5-trip'], '1');
  assertClean(hh, '柜子-糖霜云');
  // 未满阶：tea_time 2 份 → 熟悉（2 枚亮），不用旅装；下一阶差 2 份
  await hh.click(hh.oneAttr('data-v5-charm', 'tea_time'));
  assert.equal(hh.oneAttr('data-v5-charm-view', 'tea_time').props['data-v5-rarity'], 'SSR');
  text = hh.text();
  for (const ph of ['时间茶壶', '熟悉', '已拥有 ×2', '再 2 份 · 旅伴']) assert.ok(text.includes(ph), 'tea_time 详情：' + ph);
  assert.equal(hh.byClass('tw-cabv7-seal-on').length, 2);
  assert.equal(hh.oneAttr('data-v5-charm', 'tea_time').props['data-v5-trip'], undefined);
  assert.ok(String(hh.one('tw-cabv7-bigimg').props.src).includes('charm-tea_time.png'), '未满阶用普通图');
  // 未拥有：选中后仍不剧透名字/怪癖
  await hh.click(hh.oneAttr('data-v5-charm', 'snore_pot'));
  view = hh.oneAttr('data-v5-charm-view', 'snore_pot');
  assert.equal(view.props['data-v5-charm-view'], 'snore_pot');
  text = hh.text();
  assert.ok(text.includes('？？？') && text.includes('还没遇见') && text.includes('未拥有'));
  assert.ok(!text.includes('打鼾茶壶') && !text.includes('一边烧水一边打小呼噜'), '未拥有不显示名字/怪癖');
  assert.equal(hh.byAttr('data-v5-charm-owned', '0').length >= 1, true);
  // 新住客：cloud / moon_cat 两枚高亮；开柜后消费标记
  assert.equal(hh.byAttr('data-v5-cab-new', '1').length, 2);
  assert.equal(hh.ls()['tw-cab-new:v1'], undefined, '开柜后消费「新住客」标记');
  // 键盘选择仍可换人；关闭回房间；看柜子不发请求
  const beforeKey = hh.oneAttr('data-v5-charm-view', 'snore_pot').props['data-v5-charm-view'];
  const ov = hh.byAttr('data-v5-overlay', 'cabinet')[0];
  ov.props.onKeyDown({ key: 'ArrowRight', preventDefault() {} });
  hh.paint();
  assert.notEqual(hh.byAttr('data-v5-charm-view')[0].props['data-v5-charm-view'], beforeKey, '方向键可换展品');
  await hh.click(hh.oneAttr('data-v5-action', 'close'));
  assert.equal(hh.byAttr('data-v5-overlay').length, 0);
  assert.equal(hh.sandbox.__stageProps.scene, 'room');
  assert.equal(hh.state.calls.length, 0, '看柜子不发请求');
});

test('扭蛋 → 新住客 → 去柜子看看：新 SSR 写入柜子标记；总览入口切柜子并高亮「新住客」；不再回落旧 TwCabinet', async () => {
  const server = makeServer(worldHome({ stamps: 11 }), [ITEM('sun_lamp', 'SSR', true, { featured: true })]);
  const hh = makeHarness({ server });
  hh.paint();
  await openMachine(hh);
  await hh.click(hh.oneAttr('data-v5-action', 'coin-1'));
  await hh.click(hh.oneAttr('data-v5-action', 'crank'));
  hh.advance(1100);
  await hh.click(hh.oneAttr('data-v5-capsule', '0'));
  hh.advance(600);
  await hh.click(hh.oneAttr('data-v5-action', 'skip-reveal'));
  // 总览：NEW SSR → 去柜子看看；新住客写入 localStorage
  assert.equal(hh.byAttr('data-v7-action', 'to-cabinet').length, 1, 'NEW SSR 给「去柜子看看」入口');
  assert.deepEqual(JSON.parse(hh.ls()['tw-cab-new:v1'] || '[]'), ['sun_lamp']);
  const toCab = hh.oneAttr('data-v7-action', 'to-cabinet');
  await hh.click(toCab);
  assert.equal(hh.byAttr('data-v5-overlay', 'capsule').length, 0, '切柜子后扭蛋层卸载');
  assert.equal(hh.byAttr('data-v5-overlay', 'cabinet').length, 1);
  assert.equal(hh.byAttr('data-v5-cab-new', '1').length, 1, '小太阳灯 = 新住客');
  let text = hh.text();
  for (const ph of ['新住客', '小太阳灯', '本期 UP', '初见', '已拥有 ×1']) assert.ok(text.includes(ph), '柜子新住客：' + ph);
  assert.equal(hh.oneAttr('data-v5-charm-view', 'sun_lamp').props['data-v5-rarity'], 'SSR');
  assert.equal(hh.oneAttr('data-v5-charm', 'sun_lamp').props['data-v5-bond'], '1');
  assert.equal(hh.byClass('tw-cabv7-seal-on').length, 1, '新 SSR 只亮第 1 枚铜印');
  assertClean(hh, '柜子新住客');
  await hh.click(hh.oneAttr('data-v5-action', 'close'));
  assert.equal(hh.byAttr('data-v5-overlay').length, 0);
  assert.equal(hh.sandbox.__stageProps.scene, 'post', '关柜子回邮局场景');
});

test('小生灵柜 CSS 覆盖/尺寸：89h 的 tw-cabv7-* 都在 37c 有规则；大图 ≥140、暖灯、短屏/reduced；新住客/旅装标在', () => {
  const used = new Set();
  for (const m of SRC_89H.matchAll(/tw-cabv7-[a-z0-9-]+/g)) {
    const t = m[0];
    if (t.endsWith('-')) continue;
    used.add(t);
  }
  for (const s of ['shelf-ssr', 'shelf-sr', 'shelf-r', 'rar-ssr', 'rar-sr', 'rar-r']) used.add('tw-cabv7-' + s);
  const missing = [...used].filter((c) => !SRC_37C.includes('.' + c));
  assert.deepEqual(missing, [], '89h 用了但 37c 没定义的 class：' + missing.join(', '));
  assert.ok(SRC_37C.includes('width:clamp(140px,26vh,206px)'), '大图下限 140px（26vh，≥130 要求）');
  assert.ok(SRC_37C.includes('.tw-cabv7-lamps') && SRC_37C.includes('tw-cabv7-lamp'), '暖灯/闪灯在');
  assert.ok(SRC_37C.includes('.tw-cabv7-newflag') && SRC_37C.includes('.tw-cabv7-tripflag') && SRC_37C.includes('.tw-cabv7-vtrip'), '新住客/旅装铜牌');
  assert.ok(SRC_37C.includes('@media (max-height:560px)') && SRC_37C.includes('prefers-reduced-motion'), '短屏 + reduced-motion');
  assert.ok(!SRC_37C.includes('${'), '37c 模板无插值');
  assert.ok(SRC_89H.includes("twArt('trip-' + c.id + '.png')") && SRC_89H.includes('fallbackSrc: c.image'), '旅装换图 + 缺图回落 charm');
  assert.ok(SRC_89H.includes("'data-v5-shelf'") && SRC_89H.includes("'data-v5-charm'") && SRC_89H.includes("'data-v5-owned'") && SRC_89H.includes("'data-v5-bond'"), '保留 data-v5 锚点');
  assert.ok(SRC_89H.includes('tw-cab-new:v1') && SRC_89D.includes('tw-cab-new:v1'), '新住客标记两端共用');
  assert.ok(SRC_37C.includes('.tw-cabv7-arrow{flex:0 0 auto;width:36px;height:36px'), '左右箭头热区 ≥36');
  assert.ok(SRC_37C.includes('-webkit-line-clamp:2'), '名字允许两行，不再只剩前 2 字');
  assert.ok(SRC_89H.includes("twNum(owned[featuredId], 0) > 0") && SRC_89H.includes('const firstOwned = catalog.find'), '默认选已拥有（UP 已拥有优先/否则首只 owned）');
});

test('小生灵柜·空柜（全锁定）：仍不空白不报错；默认落到 UP 剪影 + ？？？ + 未拥有；点锁定也不剧透名字/怪癖', async () => {
  const init = worldHome();
  init.capsules.owned = {};
  init.capsules.ownedCount = 0;
  init.capsules.bonds = {};
  init.capsules.bondNames = {};
  const hh = makeHarness({ sl: init });
  hh.paint();
  await hh.click(hh.hot('shelf'));
  assert.equal(hh.byAttr('data-v5-charm').length, 64, '空柜仍是 64 个展位');
  assert.equal(hh.byAttr('data-v5-charm').filter((n) => n.props['data-v5-owned'] === '1').length, 0, '全锁定');
  const view = hh.byAttr('data-v5-charm-view')[0];
  assert.ok(view, '仍有展台（不空白）');
  let text = hh.text();
  assert.ok(text.includes('？？？') && text.includes('还没遇见') && text.includes('未拥有'));
  assert.ok(!text.includes('夜里把屋子烘得暖暖的'), '锁定不显示怪癖');
  await hh.click(hh.oneAttr('data-v5-charm', 'cloud'));
  assert.equal(hh.byAttr('data-v5-charm-view')[0].props['data-v5-charm-view'], 'cloud');
  text = hh.text();
  assert.ok(text.includes('？？？') && text.includes('还没遇见'));
  assert.ok(!text.includes('糖霜云'), '锁定不显示名字');
  assert.ok(!text.includes('在窗边下一场很小的雨'), '锁定不显示怪癖');
  assertClean(hh, '空柜');
});

test('第二系列 64 只兼容（旅装季）：目录 64（16/24/24）全在；三层动态可滚；旅装季标；旅装只给老 8 SSR；新 SSR 有自己的母题词', async () => {
  // 测试夹具必须跟后端 64 目录同集合（避免手抄漂移：16 SSR / 24 SR / 24 R，旧 40 + 旅装季 24）。
  assert.equal(SL_CHARMS.length, 64, 'core 目录 64 只');
  assert.deepEqual(makeCatalog().map((c) => c.id).sort(), SL_CHARMS.map((c) => c.id).sort(), 'fixture id 集合 == 后端 SL_CHARMS');
  assert.deepEqual(
    ['SSR', 'SR', 'R'].map((r) => makeCatalog().filter((c) => c.rarity === r).length),
    [16, 24, 24], 'fixture 分层 16 / 24 / 24',
  );
  const init = worldHome({ stamps: 11, owned: { cloud: 4, suitcase_sprite: 4, atlas_moth: 1 } });
  const server = makeServer(init, [ITEM('stargazer', 'SSR', true)]);
  const hh = makeHarness({ server });
  hh.paint();
  await hh.click(hh.hot('shelf'));
  assert.equal(hh.byAttr('data-v5-charm').length, 64, '64 只全在展架');
  assert.equal(hh.byAttr('data-v5-series', 's2').length, 24, '旅装季 24 只有系列标');
  assert.equal(hh.byClass('tw-cabv7-arrow').length, 6, '三层各一对箭头（SSR 16 也 >8）');
  assert.ok(hh.text().includes('共 24 只 · 左右滑动'), 'SR/R 24 只动态提示');
  // 新系列 SSR 已满阶：有旅装季标/旅伴，但没有旅装异画 → 不挂旅装标，用 charm-<id>.png
  await hh.click(hh.oneAttr('data-v5-charm', 'suitcase_sprite'));
  const sv = hh.oneAttr('data-v5-charm-view', 'suitcase_sprite');
  assert.equal(sv.props['data-v5-rarity'], 'SSR');
  assert.equal(sv.props['data-v5-series'], 's2');
  assert.equal(sv.props['data-v5-trip'], undefined, '新系列无旅装异画 → 不挂旅装标');
  assert.equal(hh.oneAttr('data-v5-charm', 'suitcase_sprite').props['data-v5-trip'], undefined);
  let text = hh.text();
  for (const ph of ['行李箱精灵', '旅装季', '旅伴', '已满阶 · 旅伴', '已拥有 ×4', '总想再塞进一件小东西']) assert.ok(text.includes(ph), '新系列 SSR 详情：' + ph);
  assert.ok(String(hh.one('tw-cabv7-bigimg').props.src).includes('charm-suitcase_sprite.png'), '新系列用 charm-<id>.png');
  // 老 8 SSR 满阶仍有旅装异画
  await hh.click(hh.oneAttr('data-v5-charm', 'cloud'));
  assert.equal(hh.oneAttr('data-v5-charm-view', 'cloud').props['data-v5-trip'], '1');
  assert.ok(String(hh.one('tw-cabv7-bigimg').props.src).includes('trip-cloud.png'));
  await hh.click(hh.oneAttr('data-v5-action', 'close'));
  // 扭蛋：新系列 SSR 揭示 → 母题词/新名字/专属 key（不是 40 兜底里的旧角色）
  await hh.click(hh.hot('door'));
  await hh.click(hh.hot('gate'));
  await hh.click(hh.hot('machine'));
  await hh.click(hh.oneAttr('data-v5-action', 'coin-1'));
  await hh.click(hh.oneAttr('data-v5-action', 'crank'));
  hh.advance(1100);
  await hh.click(hh.oneAttr('data-v5-capsule', '0'));
  const rv = hh.oneAttr('data-v5-reveal', 'SSR');
  assert.equal(rv.props['data-v5-reveal-charm'], 'stargazer');
  assert.equal(rv.props['data-v7-motif'], 'snail');
  hh.advance(1050);
  text = hh.text();
  for (const ph of ['观星银河', '观星小镜', 'NEW · 初遇', '第一位住进小生灵柜', '夜里盯着最亮的那颗星']) assert.ok(text.includes(ph), '新系列 SSR 揭示：' + ph);
  assert.equal(hh.byAttr('data-v5-reveal').length, 1);
  assertClean(hh, '新系列 SSR');
});

// ═════════════════════════════ 8. CSS 覆盖 / 尺寸 ═════════════════════════════

test('CSS 覆盖：89d 使用的全部 tw-gc-* 类在 37b 中有规则；关键尺寸（SSR 大图 ≥180/196、震屏 2–3px、无障碍/短屏）与 reduced-motion 在', () => {
  const css = SRC_37B;
  const dynSuffix = ['ssr-upg', 'rv-r', 'rv-sr', 'rv-upg', 'rv-quick',
    'motif-sun', 'motif-cloud', 'motif-moon', 'motif-crane', 'motif-dew', 'motif-snail', 'motif-ray', 'motif-tea', 'motif-star',
    'mo-ray', 'mo-dust', 'mo-puff', 'mo-star', 'mo-moon', 'mo-cloudlet', 'mo-env', 'mo-post', 'mo-feather', 'mo-leaf', 'mo-drop', 'mo-fly',
    'mo-spiral', 'mo-neb', 'mo-chime', 'mo-wave', 'mo-bubble', 'mo-clock', 'mo-gear', 'mo-steam',
    'stage-idle', 'stage-roll', 'stage-tray', 'stage-overview', 'tray-one', 'tray-ten', 'traying',
    'mini-r', 'mini-sr', 'mini-ssr', 'card-r', 'card-sr', 'card-ssr', 'final-r', 'final-sr', 'final-ssr',
    'rar-r', 'rar-sr', 'rar-ssr'];
  const used = new Set();
  for (const m of SRC_89D.matchAll(/tw-gc-[a-z0-9-]+/g)) {
    const t = m[0];
    if (t.endsWith('-')) continue;
    used.add(t);
  }
  for (const s of dynSuffix) used.add('tw-gc-' + s);
  // 动态拼接的类：tw-gc-ssr-<sub> / tw-gc-rv-<tier> / tw-gc-motif-<key> 等（上面已补）
  const missing = [...used].filter((c) => !css.includes('.' + c));
  assert.deepEqual(missing, [], '89d 用了但 37b 没定义的 class：' + missing.join(', '));
  assert.ok(used.size > 110, 'V7 gacha 类数量足够（' + used.size + '）');
  // SSR 大图尺寸：≥180px（CSS clamp 下限 196）
  assert.match(css, /\.tw-gc-ssr-artwrap\{[^}]*width:clamp\(196px/);
  assert.match(css, /\.tw-gc-final-ssr \.tw-gc-final-art\{[^}]*clamp\(196px/);
  // 震屏 2–3px
  assert.ok(css.includes('@keyframes tw-gc-shake') && /\b3px\b/.test(css) && /\b2px\b/.test(css), '震屏 2–3px');
  // 主舞台铺满视口、不得内部滚动
  assert.ok(css.includes('.tw-gc-veil{overflow:hidden!important') && css.includes('height:min(670px,calc(100vh - 20px))'), '舞台铺满且不滚动');
  // 短屏媒体查询 & reduced-motion
  assert.ok(css.includes('@media (max-height:560px)') && css.includes('@media (prefers-reduced-motion:reduce)'), '短屏 + reduced-motion');
  // 触控：可点按钮都有 ≥34–36 高
  for (const sel of ['.tw-gc-coin{', '.tw-gc-openall{', '.tw-gc-btn{', '.tw-gc-cap{', '.tw-gc-skip{', '.tw-gc-snd{', '.tw-gc-x{']) assert.ok(css.includes(sel), '触控样式缺 ' + sel);
  assert.ok(!css.includes('${'), '37b 模板无插值');
  const raw = css.slice(css.indexOf('`') + 1, css.lastIndexOf('`'));
  assert.ok(!raw.includes('`'), '37b 模板无裸反引号');
  assert.ok(css.includes('prefers-reduced-motion') && css.includes('.tw-gc-is-reduced .tw-gc-fx{display:none}'), 'reduced-motion 关闭粒子层');
});

// ═════════════════════════════ 9. 邮局上新 / 本周小报（V7 内容层 + 新特效） ═════════════════════════════

test('邮局上新·源码守卫：内容模块 64 条小传；纸签/小报/邮戳金环金箔/NEW 印章/Canvas 纸屑/reduced 规则都在；只读不碰概率与请求', () => {
  // 读内容模块：64 只都有小传，16 只 SSR 有便笺，按 id 稳定映射
  assert.equal(Object.keys(CHARM_LORE).length, 64);
  for (const c of SL_CHARMS) {
    assert.ok(CHARM_LORE[c.id] && CHARM_LORE[c.id].story, '内容模块缺 ' + c.id);
    assert.equal(charmLoreOf(c.id).story, CHARM_LORE[c.id].story);
    assert.equal(charmLoreOf(c.id).note.length > 0, c.rarity === 'SSR', c.id + ' 便笺只给 SSR');
  }
  // 新 data 锚点
  for (const a of ['data-v7-action', 'weekly-open', 'weekly-close', 'weekly-fold', 'data-v7-weekly', 'data-v7-weekly-card',
    'data-v7-weekly-item', 'data-v7-weekly-feature', 'data-v7-weekly-up', 'data-v7-weekly-issue', 'data-v7-weekly-open',
    'data-v7-weekly-new', 'data-v7-lore', 'data-v7-postman-note', 'data-v7-up-lore', 'data-v7-new-stamp', 'data-v7-postmark']) {
    assert.ok(SRC_89D.includes(a), '89d 缺新锚点 ' + a);
  }
  assert.ok(SRC_89D.includes('sharkpig-games:gacha-weekly-seen-v1'), '已读标记 localStorage 键');
  // 只读：请求入口仍只有一处 /life/capsule；不本地掷骰/外链
  assert.equal((SRC_89D.match(/actFn\('\/life\/capsule'/g) || []).length, 1, '仍只走一处 act(/life/capsule)');
  assert.ok(!/Math\.random|crypto\.|getRandomValues/.test(SRC_89D), '新内容不本地掷骰');
  assert.ok(!/https?:\/\//.test(SRC_89D), '不引外部网络资源');
  // 新特效类与 helper
  for (const cls of ['tw-gc-posttag', 'tw-gc-paperwrap', 'tw-gc-paper', 'tw-gc-ssr-goldring', 'tw-gc-ssr-foil',
    'tw-gc-ssr-postmark', 'tw-gc-ssr-newstamp', 'tw-gc-ssr-note', 'tw-gc-final-lore', 'tw-gc-rv-lore']) {
    assert.ok(SRC_89D.includes(cls), '89d 缺类 ' + cls);
    assert.ok(SRC_37B.includes('.' + cls), '37b 缺样式 ' + cls);
  }
  assert.ok(SRC_89D.includes('twGcWeeklyOf') && SRC_89D.includes('twGcLoreOf') && SRC_89D.includes('twGcNoteOf'), '内容视图 helper');
  assert.ok(SRC_89D.includes('fxRef.current.paper') && SRC_89D.includes('paper(cols, count)'), 'Canvas 纸屑层（只做加法）');
  assert.ok(SRC_89D.includes('const TW_GC_SSR_PARTICLES = 46'), '原 46 金粒常量不动');
  for (const k of ['@keyframes tw-gc-paper-in', '@keyframes tw-gc-stamp-slam', '@keyframes tw-gc-goldring-out', '@keyframes tw-gc-foil-fall']) {
    assert.ok(SRC_37B.includes(k), '37b 缺关键帧 ' + k);
  }
  assert.ok(SRC_37B.includes('.tw-gc-is-reduced .tw-gc-ssr-foil') && SRC_37B.includes('.tw-gc-is-reduced .tw-gc-ssr-goldring'), 'reduced 隐藏金箔/金环');
  assert.ok(SRC_37B.includes('@media (prefers-reduced-motion:reduce)') && SRC_37B.includes('.tw-gc-paper,.tw-gc-posttag{animation:none!important'), 'reduced 静态降级');
  assert.ok(SRC_37B.includes('.tw-gc-posttag-new::after{content:'), 'NEW 角标只在未读类上出现（非永久常显）');
  assert.ok(!SRC_37B.includes('.tw-gc-posttag::after{content:'), '不再有常显 NEW 伪元素');
});

test('邮局上新：idle UP 海报下有纸签 + 小传摘录；小报开合（× / 背景 / Esc / 折好）；3 位新到 + 本期 UP 小传/便笺；零请求零扣票', async () => {
  const server = makeServer(worldHome({ stamps: 30 }), []);
  const hh = makeHarness({ server });
  hh.paint();
  await openMachine(hh);
  const week = weeklyCharmIssue(GC_NOW);
  assert.equal(week.featured.id, 'sun_lamp', '夹具 now 对齐默认 UP');
  assert.equal(featuredCharmId(GC_NOW), 'sun_lamp');
  assert.equal(hh.oneAttr('data-v5-overlay', 'capsule').props['data-v7-weekly-open'], '0');
  assert.equal(hh.byAttr('data-v7-weekly').length, 0, '小报默认不挂载');

  const entry = hh.oneAttr('data-v7-action', 'weekly-open');
  assert.equal(entry.props['data-v7-weekly-open'], '1');
  assert.equal(entry.props['data-v7-weekly-issue'], String(week.issueNo));
  assert.equal(entry.props['data-v7-weekly-new'], '1', '首次打开：有 NEW');
  assert.ok(clsOf(entry).includes('tw-gc-posttag-new'), 'NEW 角标只在未读时挂');
  assert.equal(textOf(hh.byClass('tw-gc-posttag-stamp')[0]), '新', '未读时纸签小戳为「新」');
  assert.equal(entry.props['aria-haspopup'], 'dialog');
  assert.equal(entry.props['aria-expanded'], 'false');
  assert.ok(textOf(entry).includes('邮局上新') && textOf(entry).includes('本周小报') && textOf(entry).includes('第 ' + week.issueNo + ' 期'));
  // 首页（idle）：UP 海报展示新增小传，不是只重复 quip
  const upLore = hh.oneAttr('data-v7-up-lore', 'sun_lamp');
  assert.equal(textOf(upLore), charmLoreOf('sun_lamp').story);
  assert.ok(hh.text().includes(charmLoreOf('sun_lamp').story), 'idle 就有新增 lore');
  assertClean(hh, '邮局上新 idle');
  assert.equal(hh.state.calls.length, 0);
  assert.equal(hh.oneAttr('data-v5-overlay', 'capsule').props['data-v5-stamps'], '30');

  // 打开小报
  await hh.click(entry);
  let g = hh.oneAttr('data-v5-overlay', 'capsule');
  assert.equal(g.props['data-v7-weekly-open'], '1');
  assert.equal(g.props['data-v5-ticket-open'], '0');
  assert.equal(hh.byAttr('data-v7-weekly').length, 1, '小报浮层挂载');
  assert.equal(hh.oneAttr('data-v7-action', 'weekly-open').props['aria-expanded'], 'true');
  const paper = hh.oneAttr('data-v7-weekly-card', '1');
  assert.equal(paper.props['data-v7-weekly-feature'], week.featured.id);
  assert.ok(hh.byAttr('data-v7-weekly-issue', String(week.issueNo)).length >= 2, '期号在纸签/报头/根节点可见');
  const items = hh.byAttr('data-v7-weekly-item');
  assert.equal(items.length, 3, '本周新到 3 位');
  assert.deepEqual(items.map((n) => n.props['data-v7-weekly-item']), week.arrivals.map((a) => a.id));
  assert.deepEqual(items.map((n) => n.props['data-v7-weekly-item-rarity']), ['SSR', 'SR', 'R']);
  let text = hh.text();
  for (const a of week.arrivals) assert.ok(text.includes(a.name) && text.includes(a.lore), '新到内容在：' + a.id);
  assert.ok(text.includes(charmLoreOf('sun_lamp').story), '本期 UP 小传在');
  assert.ok(text.includes(charmLoreOf('sun_lamp').note), '本期 UP 邮差便笺在');
  for (const ph of ['邮局上新', '本周小报', '本周新到', '本期 UP', '邮差便笺', week.headline, week.deck, week.ps, week.sign, '把报纸折好']) {
    assert.ok(text.includes(ph), '小报应出现：' + ph);
  }
  assert.ok(!text.includes('undefined') && !text.includes('[object Object]'));
  const loreInPaper = hh.byAttr('data-v7-lore').map((n) => textOf(n));
  assert.ok(loreInPaper.includes(week.featured.lore), '报内 UP 小传带 data-v7-lore');
  for (const a of week.arrivals) assert.ok(loreInPaper.includes(a.lore), '报内新到小传带 data-v7-lore：' + a.id);
  assert.equal(hh.oneAttr('data-v7-action', 'weekly-close').props['aria-label'], '合上小报');
  assertClean(hh, '小报打开');
  assert.equal(hh.state.calls.length, 0, '开小报不发请求');
  assert.equal(hh.oneAttr('data-v5-overlay', 'capsule').props['data-v5-stamps'], '30', '开小报不动邮票');

  // × 关闭
  await hh.click(hh.oneAttr('data-v7-action', 'weekly-close'));
  assert.equal(hh.byAttr('data-v7-weekly').length, 0, '× 关闭');
  assert.equal(hh.oneAttr('data-v5-overlay', 'capsule').props['data-v7-weekly-open'], '0');
  assert.equal(hh.byAttr('data-v7-weekly-item').length, 0);
  assert.equal(hh.oneAttr('data-v7-action', 'weekly-open').props['data-v7-weekly-new'], '0', '看完关闭 → NEW 收起');
  assert.ok(!clsOf(hh.oneAttr('data-v7-action', 'weekly-open')).includes('tw-gc-posttag-new'));
  assert.equal(textOf(hh.byClass('tw-gc-posttag-stamp')[0]), '邮', '看完后小戳收成「邮」，不留常显新提醒');
  assert.equal(hh.ls()['sharkpig-games:gacha-weekly-seen-v1'], 'sun_lamp:4', '已读按期记到 localStorage');
  // 再开 → 点报纸内容不误关 → 点背景关闭
  await hh.click(hh.oneAttr('data-v7-action', 'weekly-open'));
  assert.equal(hh.byAttr('data-v7-weekly').length, 1);
  assert.equal(hh.oneAttr('data-v7-action', 'weekly-open').props['data-v7-weekly-new'], '0', '重开未换期：NEW 不再出现');
  const wrapNode = hh.oneAttr('data-v7-weekly', '1');
  wrapNode.props.onClick({ target: hh.oneAttr('data-v7-weekly-card', '1'), currentTarget: wrapNode });
  hh.paint();
  assert.equal(hh.byAttr('data-v7-weekly').length, 1, '点小报内容不吞、也不误关');
  await hh.click(hh.oneAttr('data-v7-weekly', '1'));
  assert.equal(hh.byAttr('data-v7-weekly').length, 0, '背景点击关闭');
  // 再开 → 点舞台外沿的暗背景（根节点）也只关小报，不误关整台扭蛋机
  await hh.click(hh.oneAttr('data-v7-action', 'weekly-open'));
  const rootNode = hh.oneAttr('data-v5-overlay', 'capsule');
  rootNode.props.onClick({ target: rootNode, currentTarget: rootNode });
  hh.paint();
  assert.equal(hh.byAttr('data-v7-weekly').length, 0, '舞台外背景也关小报');
  assert.equal(hh.byAttr('data-v5-overlay', 'capsule').length, 1, '不误关扭蛋机');
  // 再开 → Esc 关闭（只关小报，不关扭蛋机）
  await hh.click(hh.oneAttr('data-v7-action', 'weekly-open'));
  await hh.fireKey('Escape');
  assert.equal(hh.byAttr('data-v7-weekly').length, 0, 'Esc 关闭小报');
  assert.equal(hh.byAttr('data-v5-overlay', 'capsule').length, 1, 'Esc 只关小报');
  // 再开 → 折好按钮关闭；再开 → 投币自动收起
  await hh.click(hh.oneAttr('data-v7-action', 'weekly-open'));
  await hh.click(hh.oneAttr('data-v7-action', 'weekly-fold'));
  assert.equal(hh.byAttr('data-v7-weekly').length, 0, '折好按钮关闭');
  // 「刷新」：关掉整个扭蛋机再重开（组件卸载重挂），已读仍从 localStorage 读回来，NEW 不再出现
  await hh.click(hh.oneAttr('data-v5-action', 'close'));
  assert.equal(hh.byAttr('data-v5-overlay').length, 0);
  await hh.click(hh.hot('machine'));
  const entry2 = hh.oneAttr('data-v7-action', 'weekly-open');
  assert.equal(entry2.props['data-v7-weekly-new'], '0', '刷新/重开后已读仍在');
  assert.ok(!clsOf(entry2).includes('tw-gc-posttag-new'));
  await hh.click(entry2);
  await hh.click(hh.oneAttr('data-v5-action', 'coin-1'));
  assert.equal(hh.byAttr('data-v7-weekly').length, 0, '投币时自动收起小报');
  assert.equal(hh.oneAttr('data-v5-overlay', 'capsule').props['data-v5-inserted'], '1');
  assert.equal(hh.state.calls.length, 0, '全程仍未发请求');
  assertClean(hh, '小报关后');
});

test('SSR 揭示·邮局新动效：金环 3 圈/16 金箔/信纸小传/邮戳落纸/NEW 印章；结算再显 lore；旧 4.6s 时间线不变', async () => {
  const server = makeServer(worldHome({ stamps: 11 }), [ITEM('sun_lamp', 'SSR', true, { featured: true })]);
  const hh = makeHarness({ server });
  hh.paint();
  await openMachine(hh);
  await hh.click(hh.oneAttr('data-v5-action', 'coin-1'));
  await hh.click(hh.oneAttr('data-v5-action', 'crank'));
  hh.advance(1100);
  await hh.click(hh.oneAttr('data-v5-capsule', '0'));
  assert.equal(hh.oneAttr('data-v5-reveal', 'SSR').props['data-v5-reveal-stage'], 'seam');
  assert.equal(hh.byAttr('data-v7-lore').length, 0, 'seam 还没揭晓身份/小传');
  assert.equal(hh.byAttr('data-v7-new-stamp').length, 0, 'seam 还没盖 NEW 印章');
  assert.equal(hh.byClass('tw-gc-ssr-goldring').length, 1, '金环层在');
  assert.equal(hh.byClass('tw-gc-ssr-goldring')[0].children.length, 3, '金环 3 圈');
  assert.equal(hh.byClass('tw-gc-ssr-foil').length, 1, '金箔/纸屑层在');
  assert.equal(hh.byClass('tw-gc-ssr-foil')[0].children.length, 16, '16 枚 CSS 金箔纸屑');
  hh.advance(550); // burst
  assert.equal(hh.oneAttr('data-v5-reveal', 'SSR').props['data-v5-reveal-stage'], 'burst');
  hh.advance(500); // world
  assert.equal(hh.oneAttr('data-v5-reveal', 'SSR').props['data-v5-reveal-stage'], 'world');
  assert.equal(hh.byAttr('data-v7-lore').length, 0, 'world 仍没揭晓身份');
  hh.advance(1550); // identity（2.6s）
  assert.equal(hh.oneAttr('data-v5-reveal', 'SSR').props['data-v5-reveal-stage'], 'identity');
  const lore = hh.oneAttr('data-v7-lore', 'sun_lamp');
  assert.equal(textOf(lore), charmLoreOf('sun_lamp').story, '揭示层显示内容模块里的新增小传（不是 quip）');
  assert.notEqual(textOf(lore), charmLoreOf('sun_lamp').quip);
  assert.equal(hh.byClass('tw-gc-ssr-note').length, 1, '信纸便笺在');
  assert.equal(hh.oneAttr('data-v7-postmark', '1').props['data-v7-postmark'], '1', '邮戳落纸');
  assert.equal(hh.byClass('tw-gc-ssr-postmark').length, 1);
  assert.equal(hh.oneAttr('data-v7-new-stamp', '1').props['data-v7-new-stamp'], '1', 'NEW 印章');
  assert.equal(hh.byClass('tw-gc-ssr-newstamp').length, 1);
  assert.equal(textOf(hh.oneAttr('data-v7-postman-note', 'sun_lamp')), charmLoreOf('sun_lamp').note, '邮差便笺在');
  assert.ok(hh.text().includes(charmLoreOf('sun_lamp').note));
  assertClean(hh, 'SSR 身份 + 邮局新动效');
  // 旧时间线：3.4s settle、4.6s 结算
  hh.advance(800);
  assert.equal(hh.oneAttr('data-v5-reveal', 'SSR').props['data-v5-reveal-stage'], 'settle');
  hh.advance(1300);
  assert.equal(hh.byAttr('data-v5-reveal').length, 0, '4.6s 照旧收好');
  const sum = hh.oneAttr('data-v5-summary', '1');
  assert.equal(sum.props['data-v5-charm-result'], 'sun_lamp');
  const sumLore = hh.byAttr('data-v7-lore', 'sun_lamp');
  assert.equal(sumLore.length, 1, '结算再显新增 lore');
  assert.ok(textOf(sumLore[0]).includes(charmLoreOf('sun_lamp').story));
  assert.ok(hh.text().includes(charmLoreOf('sun_lamp').note));
  assert.equal(hh.byClass('tw-gc-final-lore').length, 1);
  assert.equal(hh.state.calls.length, 1, '新特效/小传不额外请求');
  assertClean(hh, 'SSR 结算 lore');
});

test('十连结算：最亮一颗的小传以「邮差便笺」小字显示（不挤卡片、不额外请求）；其余流程照旧', async () => {
  const ten = [
    ITEM('stamp', 'R', true), ITEM('cloud', 'SSR', true), ITEM('moon_cat', 'SSR', true), ITEM('paper_boat', 'R', true),
    ITEM('snowball', 'SR', true), ITEM('music_box', 'SR', false), ITEM('ticket', 'R', true), ITEM('button', 'R', true),
    ITEM('shell', 'R', true), ITEM('compass', 'SR', true),
  ];
  const server = makeServer(worldHome({ stamps: 30 }), ten);
  const hh = makeHarness({ server });
  hh.paint();
  await openMachine(hh);
  await hh.click(hh.oneAttr('data-v5-action', 'coin-10'));
  await hh.click(hh.oneAttr('data-v5-action', 'crank'));
  hh.advance(2600);
  await hh.click(hh.oneAttr('data-v5-action', 'skip-reveal'));
  assert.equal(hh.byAttr('data-v5-capsule').length, 10, '十连结算 10 张');
  const note = hh.oneAttr('data-v7-lore', 'cloud');
  assert.equal(textOf(note), '邮差便笺 · ' + charmLoreOf('cloud').story);
  assert.equal(hh.byClass('tw-gc-sumfoot-note').length, 1, '最亮一颗的小传用 sumfoot 小字');
  assert.ok(hh.text().includes(charmLoreOf('cloud').story));
  assert.equal(hh.byAttr('data-v5-best', '1').length, 1);
  assert.equal(hh.state.calls.length, 1);
  assertClean(hh, '十连结算小传');
});

test('R/SR 揭示与结算也读得到新增小传（纸张便笺）；不挂 SSR 的邮戳/新印章；流程时长照旧', async () => {
  const server = makeServer(worldHome({ stamps: 11 }), [ITEM('snowball', 'SR', true)]);
  const hh = makeHarness({ server });
  hh.paint();
  await openMachine(hh);
  await hh.click(hh.oneAttr('data-v5-action', 'coin-1'));
  await hh.click(hh.oneAttr('data-v5-action', 'crank'));
  hh.advance(1100);
  await hh.click(hh.oneAttr('data-v5-capsule', '0'));
  assert.equal(hh.oneAttr('data-v5-reveal', 'SR').props['data-v5-reveal-charm'], 'snowball');
  const lore = hh.oneAttr('data-v7-lore', 'snowball');
  assert.equal(textOf(lore), charmLoreOf('snowball').story, 'SR 揭示显示小传');
  assert.equal(hh.byClass('tw-gc-rv-lore').length, 1);
  assert.equal(hh.byAttr('data-v7-new-stamp').length, 0, 'SR 不挂 SSR 的 NEW 印章');
  assert.equal(hh.byAttr('data-v7-postmark').length, 0, 'SR 不挂邮戳');
  assertClean(hh, 'SR 小传揭示');
  hh.advance(1900);
  assert.equal(hh.byAttr('data-v5-reveal').length, 0);
  const sumLore = hh.oneAttr('data-v7-lore', 'snowball');
  assert.equal(textOf(sumLore), charmLoreOf('snowball').story, 'SR 结算也显小传');
  assert.equal(hh.state.calls.length, 1);
  assertClean(hh, 'SR 小传结算');
});

test('无数据降级：无 lore/note/weekly 时纸签照常、小报回退 quip 与静态刊头、SSR 揭示不崩仍走完流程（零请求）', async () => {
  const init = worldHome({ stamps: 30 });
  init.capsules.catalog = init.capsules.catalog.map((c) => {
    const x = Object.assign({}, c);
    delete x.lore; delete x.note;
    return x;
  });
  init.capsules.featured = init.capsules.catalog.find((c) => c.id === init.capsules.featuredId) || null;
  delete init.capsules.weekly;
  const server = makeServer(init, [ITEM('sun_lamp', 'SSR', true, { featured: true })]);
  const hh = makeHarness({ server });
  hh.paint();
  await openMachine(hh);
  // 没有 lore 时不在海报下渲染空摘录
  assert.equal(hh.byAttr('data-v7-up-lore').length, 0, '缺 lore 不渲染空摘录');
  const entry = hh.oneAttr('data-v7-action', 'weekly-open');
  assert.ok(textOf(entry).includes('邮局上新'), '纸签仍可用');
  await hh.click(entry);
  assert.equal(hh.byAttr('data-v7-weekly').length, 1, '缺 weekly 也能打开小报');
  assert.equal(hh.byAttr('data-v7-weekly-item').length, 3, '缺 weekly 仍按目录补 3 位新到');
  assert.deepEqual(hh.byAttr('data-v7-weekly-item-rarity').map((n) => n.props['data-v7-weekly-item-rarity']), ['SSR', 'SR', 'R']);
  let text = hh.text();
  for (const ph of ['邮局上新', '本周小报', '本周新到', '本期 UP', '邮差便笺']) assert.ok(text.includes(ph), '降级小报仍出现：' + ph);
  const catById = new Map(init.capsules.catalog.map((c) => [c.id, c]));
  for (const n of hh.byAttr('data-v7-weekly-item')) {
    const id = n.props['data-v7-weekly-item'];
    assert.ok(catById.get(id) && text.includes(catById.get(id).quip), '降级用 quip 顶替故事：' + id);
  }
  assert.ok(!text.includes('undefined') && !text.includes('[object Object]') && !text.includes('null'), '不露坏值占位');
  assertClean(hh, '无数据小报');
  await hh.click(hh.oneAttr('data-v7-action', 'weekly-close'));
  // 无 lore 的 SSR：信纸回退 quip，邮戳/新印章仍出现，流程不崩
  await hh.click(hh.oneAttr('data-v5-action', 'coin-1'));
  await hh.click(hh.oneAttr('data-v5-action', 'crank'));
  hh.advance(1100);
  await hh.click(hh.oneAttr('data-v5-capsule', '0'));
  hh.advance(2600);
  assert.equal(hh.oneAttr('data-v5-reveal', 'SSR').props['data-v5-reveal-stage'], 'identity');
  const fallback = hh.oneAttr('data-v7-lore', 'sun_lamp');
  assert.ok(textOf(fallback).includes('夜里把屋子烘得暖暖的'), '缺 lore 时信纸回退 quip');
  assert.equal(hh.byAttr('data-v7-new-stamp').length, 1, '无 lore 也有 NEW 印章');
  assert.equal(hh.byAttr('data-v7-postmark').length, 1, '无 lore 也有邮戳');
  assertClean(hh, '无数据 SSR 身份');
  hh.advance(2000);
  assert.equal(hh.byAttr('data-v5-reveal').length, 0, '仍按 4.6s 收好');
  assert.equal(hh.oneAttr('data-v5-summary', '1').props['data-v5-charm-result'], 'sun_lamp');
  assert.equal(hh.byAttr('data-v7-lore').length, 0, '无数据结算不硬塞空 lore');
  assert.equal(hh.state.calls.length, 1, '无数据降级全程只有一次抽卡请求');
  assertClean(hh, '无数据 SSR 结算');
});

test('reduced-motion：小报仍可开合（静态无动画）；金箔/金环被隐藏；SSR 直接结算不挂揭示/新印章；结算仍显 lore', async () => {
  const server = makeServer(worldHome({ stamps: 11 }), [ITEM('sun_lamp', 'SSR', true, { featured: true })]);
  const hh = makeHarness({ server, reduced: true });
  hh.paint();
  await openMachine(hh);
  const g = hh.oneAttr('data-v5-overlay', 'capsule');
  assert.equal(g.props['data-v7-reduced'], '1');
  assert.ok(clsOf(g).includes('tw-gc-is-reduced'), 'reduced 根类在');
  assert.equal(hh.oneAttr('data-v7-action', 'weekly-open').props['data-v7-weekly-new'], '1', 'reduced 下未读 NEW 仍在');
  await hh.click(hh.oneAttr('data-v7-action', 'weekly-open'));
  assert.equal(hh.byAttr('data-v7-weekly').length, 1, 'reduced 下小报照样能开');
  assert.equal(hh.byClass('tw-gc-paper-still').length, 1, '小报走静态 class');
  assert.ok(hh.byAttr('data-v7-lore').length >= 4, 'reduced 下小报内容照常');
  await hh.click(hh.oneAttr('data-v7-action', 'weekly-close'));
  assert.equal(hh.byAttr('data-v7-weekly').length, 0);
  assert.equal(hh.oneAttr('data-v7-action', 'weekly-open').props['data-v7-weekly-new'], '0', 'reduced 下看完同样记已读');
  assert.equal(hh.ls()['sharkpig-games:gacha-weekly-seen-v1'], 'sun_lamp:4');
  // reduced：抽完直接结算，不挂揭示层/邮戳/金环/新印章，但结算显示小传
  await hh.click(hh.oneAttr('data-v5-action', 'coin-1'));
  await hh.click(hh.oneAttr('data-v5-action', 'crank'));
  await hh.flush?.();
  assert.equal(hh.oneAttr('data-v5-overlay', 'capsule').props['data-v5-phase'], 'done');
  assert.equal(hh.byAttr('data-v5-reveal').length, 0, 'reduced 跳过整场揭示');
  assert.equal(hh.byAttr('data-v7-new-stamp').length, 0, 'reduced 不挂 NEW 印章');
  assert.equal(hh.byAttr('data-v7-postmark').length, 0, 'reduced 不挂邮戳');
  assert.equal(hh.byClass('tw-gc-ssr-goldring').length, 0);
  assert.equal(hh.byClass('tw-gc-ssr-foil').length, 0);
  assert.equal(hh.pendingTimers(), 0, 'reduced 不排演出定时器');
  const lore = hh.byAttr('data-v7-lore', 'sun_lamp');
  assert.equal(lore.length, 1, 'reduced 结算仍显 lore');
  assert.ok(textOf(lore[0]).includes(charmLoreOf('sun_lamp').story));
  assert.ok(hh.text().includes(charmLoreOf('sun_lamp').note));
  assert.equal(hh.state.calls.length, 1);
  assertClean(hh, 'reduced 邮局上新');
});

test('邮局上新·已读与换期：看完 NEW 消失并写入 localStorage；刷新重挂仍隐藏；下一期（issueNo/UP 变化）NEW 重新出现，再看完又消失', async () => {
  const storage = {};
  const h1 = makeHarness({ storage });
  h1.paint();
  await openMachine(h1);
  let entry = h1.oneAttr('data-v7-action', 'weekly-open');
  assert.equal(entry.props['data-v7-weekly-new'], '1', '首次打开：未读 NEW');
  assert.ok(clsOf(entry).includes('tw-gc-posttag-new'));
  await h1.click(entry);
  await h1.click(h1.oneAttr('data-v7-action', 'weekly-close'));
  assert.equal(storage['sharkpig-games:gacha-weekly-seen-v1'], 'sun_lamp:4', '已读记「UP:期号」');
  entry = h1.oneAttr('data-v7-action', 'weekly-open');
  assert.equal(entry.props['data-v7-weekly-new'], '0');
  assert.ok(!clsOf(entry).includes('tw-gc-posttag-new'));
  // 刷新：关掉扭蛋机再开 = 组件卸载重挂；同一份 localStorage 里读到已读 → NEW 不回来
  await h1.click(h1.oneAttr('data-v5-action', 'close'));
  assert.equal(h1.byAttr('data-v5-overlay').length, 0);
  await h1.click(h1.hot('machine'));
  entry = h1.oneAttr('data-v7-action', 'weekly-open');
  assert.equal(entry.props['data-v7-weekly-new'], '0', '刷新后已读仍生效');
  assert.ok(!clsOf(entry).includes('tw-gc-posttag-new'));

  // 下一期：issueNo 4 → 5、UP sun_lamp → dew；同一份 storage（相当于下周再打开）
  const nextWeek = weeklyCharmIssue(GC_NOW + 7 * 24 * 60 * 60 * 1000);
  assert.notEqual(nextWeek.issueNo, 4, '换期会换 issueNo');
  assert.notEqual(nextWeek.featured.id, 'sun_lamp', '换期会换 UP');
  const init2 = worldHome({ stamps: 20 });
  init2.capsules.weekly = nextWeek;
  init2.capsules.featuredId = nextWeek.featured.id;
  init2.capsules.featured = init2.capsules.catalog.find((c) => c.id === nextWeek.featured.id) || init2.capsules.featured;
  const h2 = makeHarness({ sl: init2, storage });
  h2.paint();
  await openMachine(h2);
  entry = h2.oneAttr('data-v7-action', 'weekly-open');
  assert.equal(entry.props['data-v7-weekly-issue'], String(nextWeek.issueNo));
  assert.equal(entry.props['data-v7-weekly-new'], '1', '下一期重新亮 NEW');
  assert.ok(clsOf(entry).includes('tw-gc-posttag-new'));
  await h2.click(entry);
  const text = h2.text();
  assert.ok(text.includes(nextWeek.headline) && text.includes(nextWeek.featured.name), '打开的是下一期内容');
  assert.ok(text.includes(charmLoreOf(nextWeek.featured.id).story));
  await h2.click(h2.oneAttr('data-v7-action', 'weekly-close'));
  assert.equal(storage['sharkpig-games:gacha-weekly-seen-v1'], nextWeek.featured.id + ':' + nextWeek.issueNo, '看完记下一期');
  assert.equal(h2.oneAttr('data-v7-action', 'weekly-open').props['data-v7-weekly-new'], '0');
  await h2.click(h2.oneAttr('data-v5-action', 'close'));
  await h2.click(h2.hot('machine'));
  assert.equal(h2.oneAttr('data-v7-action', 'weekly-open').props['data-v7-weekly-new'], '0', '下一期看完刷新也不再 NEW');
  assert.equal(h2.state.calls.length, 0, '看小报/换期全程不发请求、不动票');
  assertClean(h2, '换期小报');
});

test('邮局上新·存储不可用安全降级：读写抛错不崩；本次会话看完仍收 NEW；静音等旧偏好照常；重挂后因无存储回到未读', async () => {
  const hh = makeHarness({ lsBroken: true });
  hh.paint();
  await openMachine(hh);
  const entry = hh.oneAttr('data-v7-action', 'weekly-open');
  assert.equal(entry.props['data-v7-weekly-new'], '1', '读不到已读 → 当未读');
  await hh.click(entry);
  assert.equal(hh.byAttr('data-v7-weekly').length, 1, '存储报错不影响开小报');
  assert.equal(hh.byAttr('data-v7-weekly-item').length, 3);
  await hh.click(hh.oneAttr('data-v7-action', 'weekly-close'));
  assert.equal(hh.byAttr('data-v7-weekly').length, 0);
  assert.equal(hh.oneAttr('data-v7-action', 'weekly-open').props['data-v7-weekly-new'], '0', '本次会话内仍能收起 NEW');
  // 原有静音偏好写 localStorage 也带 try/catch，存储坏时不崩
  await hh.click(hh.oneAttr('data-v7-action', 'sound'));
  assert.equal(hh.oneAttr('data-v7-action', 'sound').props['data-v7-sound'], 'off');
  await hh.click(hh.oneAttr('data-v7-action', 'sound'));
  assert.equal(hh.oneAttr('data-v7-action', 'sound').props['data-v7-sound'], 'on');
  // 关闭重开：存储写不进去，NEW 回到未读（可接受的安全降级，不崩、不显示坏值）
  await hh.click(hh.oneAttr('data-v5-action', 'close'));
  await hh.click(hh.hot('machine'));
  assert.equal(hh.oneAttr('data-v7-action', 'weekly-open').props['data-v7-weekly-new'], '1');
  assertClean(hh, '存储不可用');
});
