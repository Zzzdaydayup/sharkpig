#!/usr/bin/env node
/**
 * design/travel-v5/v7-paper/integration.mjs —— V7 纸品的「真实 89 集成」截图器（shots.mjs 的私有副本）
 *
 * 与 自己 的 preview.mjs（只加载 38/89e/89f/89g + 假 act）不同：这里跑真实 build 的 lib/client.js
 * （完整 TravelWorld/89 接线、真实 WorldStage、真实 portal、真实 /state 投影），并用临时 DSH_HOME
 * + 独立宿主 + 无头 Chrome。**不写用户存档、不动 3080**。只把产物写到本目录。
 *
 * 与 shots.mjs 的差别（只在本副本里）：
 *  - 页面 fetch 对 /life/journal-note、/life/journal-collage、/life/shop 不 mock，经本地代理打到真宿主
 *    （真的写盘 + 真的回 snapshot；成功响应回写 window.__state，之后被 mock 的 /state 轮询不会倒回旧态）；
 *  - 新增 fill:<selector>=<text> / esc（对 activeElement 派发 keydown）auto token；
 *  - 新增 V7 夹具：mailHome / mailAway / mailEmpty / shopEmpty / shopPoor，每个场景前重写宿主存档并 reload；
 *  - 新增场景：v7-mailbox-{home,away,empty,sent-inline,sent-reopen,esc}(-short)、
 *    v7-shop-{empty,selected,bought,remove,full,poor}(-short)。
 *
 * 用法：node design/travel-v5/v7-paper/integration.mjs --only=v7-mailbox-home,v7-shop-bought
 * 产物：design/travel-v5/v7-paper/v7-*.png
 */
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, existsSync, rmSync, unlinkSync } from 'node:fs';
import { readFile as readFileAsync, stat as statAsync } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { createHost } from '../../../standalone/create-host.mjs';
import {
  emptySecondLife, tickSecondLife, addBasket, clearBasket,
  markReturnSeen, toggleShelf,
} from '../../../core/second-life.js';
import { drawGacha } from '../../../core/second-life-gacha.js';
import { drawCapsules, SL_CHARMS } from '../../../core/second-life-capsules.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..', '..');
const OUT = HERE;
const DAY = 86400000;
const HOUR = 3600000;
const MIN = 60000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function merge(state, r) {
  let next = { ...state, secondLife: r.secondLife };
  if (r.inventory) next.inventory = r.inventory;
  return next;
}

function clearForNudge(state, now) {
  const r = clearBasket(state, { now });
  return r.ok ? { ...state, secondLife: r.secondLife } : state;
}

/** 用真实核心把一趟从「自己出门」推到「寄明信片」再「回来」，返回合并后的存档。 */
function runTrip(state, start, seed, itemKey = 'food:snack.corn') {
  let s = clearForNudge(state, start);
  if (itemKey) {
    const ar = addBasket(s, { key: itemKey, now: start, inventory: s.inventory });
    if (!ar.ok) throw new Error('nudge failed: ' + ar.reason);
    s = { ...s, secondLife: ar.secondLife };
  }
  // 预览只模拟时间：把排期点拨到「现在」。不改变任何规则。
  s = { ...s, secondLife: { ...s.secondLife, nextEligibleAt: start - 1 } };
  const dr = tickSecondLife(s, { now: start, seed, inventory: s.inventory });
  if (!dr.ok || !dr.secondLife.trip) throw new Error('depart failed: ' + JSON.stringify(dr.events || dr.reason));
  s = merge(s, dr);

  const trip1 = s.secondLife.trip;
  const pr = tickSecondLife(s, { now: trip1.postcardAt, seed: seed + ':pc', inventory: s.inventory });
  s = merge(s, pr);
  const due = s.secondLife.trip && s.secondLife.trip.dueAt ? s.secondLife.trip.dueAt : trip1.dueAt;
  const rr = tickSecondLife(s, { now: due + 1, seed: seed + ':ret', inventory: s.inventory });
  if (!rr.ok || !rr.secondLife.returns.length) throw new Error('return failed: ' + JSON.stringify(rr.events || rr.reason));
  s = merge(s, rr);
  return s;
}

function setClockForShot(state) {
  const s = state;
  s.canteen = { ...s.canteen, satiety: 82, thirst: 74, lastDecayAt: Date.now(), mood: null };
  s.pomodoro = { ...s.pomodoro, phase: 'idle', endsAt: 0, pausedRemainMs: 0 };
  if (s.pomodoro && s.pomodoro.settings) s.pomodoro.settings.dnd = false;
  return s;
}

function prepareBase(raw) {
  const can = structuredClone(raw);
  can.secondLife = emptySecondLife();
  can.inventory = { ...can.inventory, 'snack.corn': 9, 'snack.jianbing': 3, 'drink.tea': 4 };
  can.secondLife.nextEligibleAt = 0;
  can.secondLife.notice = null;
  return can;
}

/** 走 n 趟并都标为看过；最后停在 home。 */
function buildHistory(raw, n) {
  let s = setClockForShot(prepareBase(raw));
  let cursor = Date.now() - 20 * DAY;
  for (let i = 0; i < n; i++) {
    s = runTrip(s, cursor, 'preview-' + i);
    const ret = s.secondLife.returns[0];
    if (ret) {
      const seen = markReturnSeen(s, { id: ret.id });
      if (seen.ok) s = { ...s, secondLife: seen.secondLife };
    }
    cursor = (s.secondLife.trip ? 0 : Date.now() - 1); // 只有非在途时使用；实际下一趟从上次 return 后重新给时间
    // 从最后一条归来时间推进一点，保证故事时间单调；不依赖隐藏归期。
    const homeAt = s.secondLife.returns[0] ? s.secondLife.returns[0].at : cursor;
    cursor = homeAt + 6 * HOUR;
  }
  s.secondLife = { ...s.secondLife, nextEligibleAt: Date.now() + 30 * DAY };
  s.secondLife.notice = null;
  return setClockForShot(s);
}

function buildHome(raw) {
  let s = buildHistory(raw, 3);
  // 把最新带回的一件东西摆上架子（如果它已经带回一件）。
  const k = s.secondLife.returns[0] && s.secondLife.returns[0].keepsake;
  if (k && k.id) {
    const r = toggleShelf(s, { id: k.id });
    if (r.ok) s = { ...s, secondLife: r.secondLife };
  }
  s.secondLife = { ...s.secondLife, nextEligibleAt: Date.now() + 30 * DAY };
  return s;
}

function buildReturn(raw, seenBefore = 2) {
  let s = buildHistory(raw, seenBefore);
  let cursor = Date.now() - 8 * DAY;
  s = runTrip(s, cursor, 'preview-return');
  // 刚回来，不标 seen；它在家，下一趟远一点。
  s.secondLife = { ...s.secondLife, nextEligibleAt: Date.now() + 30 * DAY };
  return setClockForShot(s);
}

function buildAway(raw) {
  let s = buildHistory(raw, 2);
  const at = Date.now();
  s = runTripAwayOnly(s, at, true);
  return setClockForShot(s);
}

/** 在途、明信片还没到：用来截 V4 火车舞台。 */
function buildAwayNoPostcard(raw) {
  let s = buildHistory(raw, 2);
  const at = Date.now();
  s = runTripAwayOnly(s, at, false);
  return setClockForShot(s);
}

function runTripAwayOnly(state, at, withPostcard = true) {
  let s = clearForNudge(state, at);
  const ar = addBasket(s, { key: 'food:snack.corn', now: at, inventory: s.inventory });
  if (ar.ok) s = { ...s, secondLife: ar.secondLife };
  s = { ...s, secondLife: { ...s.secondLife, nextEligibleAt: at - 1 } };
  const dr = tickSecondLife(s, { now: at, seed: 'preview-away', inventory: s.inventory });
  if (!dr.ok || !dr.secondLife.trip) throw new Error('away depart failed');
  s = merge(s, dr);
  if (!withPostcard) return s;
  // 让明信片现在就在桌上（预览用；不改出发/归期语义）。
  // postcardAt 必须晚于 startedAt（normalize 会把它夹回合法值），所以用 startedAt+1 再 tick 到 +1。
  const ps = s.secondLife.trip.startedAt + 1;
  s.secondLife = {
    ...s.secondLife,
    trip: { ...s.secondLife.trip, postcardAt: ps },
  };
  const pr = tickSecondLife(s, { now: ps, seed: 'preview-away:pc', inventory: s.inventory });
  if (pr.ok) s = merge(s, pr);
  return s;
}

async function writeAndReadSnapshot(host, savePath, rawState, label) {
  writeFileSync(savePath, JSON.stringify(rawState));
  const r = await fetch(host.url + '/sharkpig-games/reload', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-dsh-games-dev': '1' },
    body: '{}',
  });
  if (!r.ok) throw new Error('reload failed ' + label + ' ' + r.status);
  const sr = await fetch(host.url + '/sharkpig-games/state');
  if (!sr.ok) throw new Error('state failed ' + label + ' ' + sr.status);
  const snap = await sr.json();
  snap.openPanel = 'travel';
  snap.openAt = 0;
  console.error('fixture ' + label + ' trips=' + (snap.secondLife && snap.secondLife.meta && snap.secondLife.meta.trips));
  return snap;
}

function pageOf(snapshot, auto, gachaShot, hour) {
  const st = JSON.stringify(snapshot).replace(/</g, '\\u003c');
  const gs = JSON.stringify(gachaShot || null).replace(/</g, '\\u003c');
  const shotHour = Number.isFinite(Number(hour)) ? Number(hour) : 15;
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>Travel V5 shot</title>
<style>
html,body{margin:0;height:100%;overflow:hidden;background:radial-gradient(110% 90% at 50% 0%,#3c3128 0%,#211913 62%,#18120e 100%);font-family:"Microsoft YaHei UI","Segoe UI",sans-serif}
.dsh-pet-root{position:fixed;left:300px;top:520px;width:120px;height:120px;opacity:0;pointer-events:none}
.dsh-pet-video{width:120px;height:120px}.dsh-pet-hit{position:absolute;inset:0}
/* 截图用：headless 的 virtual-time 下，JS 触发的 CSS 入场动画会停在 0% 或中途（.25 透明 / 半透明卡片）；
   截静帧时统一禁用动画/过渡。真实浏览器/线上不加载这段，转场照常。 */
*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition-duration:0s!important}
</style></head><body>
<div class="dsh-pet-root"><video class="dsh-pet-video"></video><div class="dsh-pet-hit"></div></div>
<div id="mount"></div>
<script>
window.__state = ${st};
window.__state.openPanel = 'travel';
window.__state.openAt = 0;
window.__shotGacha = ${gs};
window.__shotCapsule = ${gs};
// 预览固定「本地小时」，让截图可复现：15 点暖阳 / 18 点黄昏 / 21 点夜灯。
window.__shotHour = ${shotHour};
(function () {
  const __orig = Date.prototype.getHours;
  Date.prototype.getHours = function () { return typeof window.__shotHour === 'number' ? window.__shotHour : __orig.call(this); };
})();
try { localStorage.setItem('sharkpig-games:seen-guide', '1'); } catch (e) {}
const __resp = (obj) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(obj) });
function __lifeSeeMarkSeen() {
  // 预览只需要拆包这一步有真实宿主语义：see 会把归来标记为看过；否则组件会继续显示未拆包裹。
  try {
    const sl = window.__state && window.__state.secondLife;
    if (!sl) return;
    for (const r of (Array.isArray(sl.returns) ? sl.returns : [])) if (r && String(r.id) === window.__previewSeeId) r.seen = true;
    if (sl.latestReturn && String(sl.latestReturn.id) === window.__previewSeeId) sl.latestReturn.seen = true;
    if (typeof sl.unseenReturns === 'number') sl.unseenReturns = Math.max(0, sl.unseenReturns - 1);
  } catch (e) { /* ignore */ }
}
const __nativeFetch = window.fetch.bind(window);
window.fetch = (url, opts) => {
  // V7 真机集成：手账便签 / 拼贴 / 小铺 走真实宿主路由（真的写盘、真的回 snapshot），不走 mock。
  if (String(url).includes('/life/journal-note') || String(url).includes('/life/journal-collage') || String(url).includes('/life/shop')) {
    // 成功响应同时回写 window.__state：后续被 mock 的 /state 轮询就带回新便签/新行囊，不会把状态倒回去。
    return __nativeFetch(url, opts).then(function (r) {
      try { r.clone().json().then(function (j) { if (j && j.phase) window.__state = j; }).catch(function () {}); } catch (e) { /* ignore */ }
      return r;
    });
  }
  // V4 舞台：图集/页图是静态资源，必须走真实网络；只 mock 宿主 API。
  if (String(url).includes('/runtime/atlas/')) return __nativeFetch(url, opts);
  if (String(url).endsWith('/life/see') && typeof opts?.body === 'string') {
    try { window.__previewSeeId = String(JSON.parse(opts.body).id || ''); } catch (e) { window.__previewSeeId = ''; }
    __lifeSeeMarkSeen();
    return __resp(window.__state);
  }
  if (String(url).endsWith('/life/gacha') && window.__shotGacha) {
    // V3.2 旧卡池（V5 不再渲染）；保留以防旧场景。
    const after = Object.assign({}, window.__shotGacha.after, { openAt: window.__state.openAt || Date.now() });
    window.__state = after;
    return __resp(Object.assign({}, after, { pull: window.__shotGacha.pull }));
  }
  if (String(url).endsWith('/life/capsule') && window.__shotCapsule) {
    // V5 扭蛋：结果由真实 core.second-life-capsules.drawCapsules 预计算；只回快照 + pull。
    const after = Object.assign({}, window.__shotCapsule.after, { openAt: window.__state.openAt || Date.now() });
    window.__state = after;
    return __resp(Object.assign({}, after, { pull: window.__shotCapsule.pull }));
  }
  if (String(url).endsWith('/life/clover')) {
    // V5 三叶草：与真实 /life/clover 的 +1 邮票语义一致（只供预览/截图）。
    try {
      const sl = window.__state.secondLife || {};
      if (Number(sl.clovers) > 0) {
        sl.clovers = Number(sl.clovers) - 1;
        sl.gacha = sl.gacha || {}; sl.gacha.stamps = Math.min(9999, Number(sl.gacha.stamps || 0) + 1);
        if (sl.capsules) sl.capsules.stamps = sl.gacha.stamps;
        return __resp(Object.assign({}, window.__state, { ok: true, clover: { harvested: 1, left: sl.clovers } }));
      }
      return __resp(Object.assign({}, window.__state, { ok: false, reason: 'no-clover' }));
    } catch (err) { return __resp(window.__state); }
  }
  return __resp(window.__state);
};
</script>
<script src="/react.js"></script>
<script src="/react-dom.js"></script>
<script>window.__ModuleLoader__ = { load: ({ id, factory }) => { window.__factory = factory; } };</script>
<script src="/client.js"></script>
<script>
(function () {
  const mod = window.__factory(function (n) { return n === 'react' ? window.React : undefined; });
  const registered = [];
  // 真实 DSH 的两个 shell.overlay 注册：先是手账面板，再是运行时悬置层。
  // 预览只需要面板；仍把 inject 调起来，才能拿到组件（空 inject 会什么都不注册）。
  const ctx = {
    slots: {
      inject: function (name, gen) { const it = gen(); it.next(); },
      register: function (opts, comp) { registered.push(comp); return function () {}; },
    },
  };
  mod.apply(ctx);
  if (registered[0]) window.ReactDOM.createRoot(document.getElementById('mount')).render(window.React.createElement(registered[0]));
  // 开面板：和真实宿主一样，openAt 变化让客户端切换到 travel。
  let tries = 0;
  const opener = setInterval(function () {
    tries++;
    if (tries === 3) { window.__state.openAt = Date.now(); }
    if (tries > 40) clearInterval(opener);
  }, 200);
  const autoSteps = ${JSON.stringify(String(auto || '').split(',').filter(Boolean))};
  if (location.search.includes('probe')) {
    // V4 舞台调试：确认预览服务器的 atlas.json / 页图真的可达（否则鲨猪不会出现）。
    fetch('/sharkpig-games/runtime/atlas/atlas.json').then(function (r) {
      return r.text().then(function (t) {
        document.body.setAttribute('data-atlas-probe', r.status + ':' + t.length + ':' + t.slice(0, 36));
      });
    }).catch(function (e) { document.body.setAttribute('data-atlas-probe', 'err:' + (e && e.message)); });
    fetch('/sharkpig-games/runtime/atlas/atlas-0.webp').then(function (r) {
      return r.arrayBuffer().then(function (b) {
        document.body.setAttribute('data-atlas-page-probe', r.status + ':' + b.byteLength);
      });
    }).catch(function (e) { document.body.setAttribute('data-atlas-page-probe', 'err:' + (e && e.message)); });
    setTimeout(function () {
      try {
        const o = {};
        for (const n of ['.sl-post-feature-name', '.sl-post-feature-sub', '.sl-post-hero-veil', '.sl-post-hero-body', '.sl-post-hero-img']) {
          const el = document.querySelector(n);
          if (!el) continue;
          const cs = getComputedStyle(el);
          o[n] = { color: cs.color, zIndex: cs.zIndex, position: cs.position, opacity: cs.opacity, display: cs.display, filter: cs.filter };
        }
        const el = document.querySelector('.sl-post-feature-name');
        if (el) {
          const r = el.getBoundingClientRect();
          o.rect = { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
          const top = document.elementFromPoint(r.x + 5, r.y + 5);
          o.topAtTitle = top ? (top.className || top.tagName) : null;
        }
        const q = (sel) => {
          const el = document.querySelector(sel);
          if (!el) return null;
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), op: cs.opacity, tf: cs.transform, an: cs.animationName, fl: cs.filter };
        };
        const rectOf = (el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), bottom: Math.round(r.bottom) }; };
        o.geom = { root: q('.tw-root'), stage: q('.tw-stage-wrap'), world: q('.v5w'), panel: q('.spg-travelpanel'), head: q('.spg-head') };
        o.geom.gacha = q('.tw-gacha');
        o.geom.gWorld = q('.tw-gacha-world');
        o.geom.coins = q('.tw-gacha-coins');
        o.geom.labels = Array.from(document.querySelectorAll('.tw-tender-label')).map(rectOf);
        o.geom.tenders = Array.from(document.querySelectorAll('.tw-tender')).map(rectOf);
        o.geom.gLeft = q('.tw-gacha-left');
        o.geom.book = q('.tw-book');
        o.geom.bookFoot = q('.tw-book-foot');
        o.geom.pcModal = q('.tw-pc-modal');
        document.body.setAttribute('data-probe', JSON.stringify(o));
      } catch (err) { document.body.setAttribute('data-probe', 'err:' + err.message); }
    }, 4500);
  }
  if (autoSteps.length) {
    let step = 0;
    let waitUntil = 0;
    const sel = {
      // V5 世界热点（WorldStage，默认无文字标签，DOM 可点）
      door: '[data-v5-hot="door"]',
      gate: '[data-v5-hot="gate"]',
      postbox: '[data-v5-hot="postbox"]',
      machine: '[data-v5-hot="machine"]',
      desk: '[data-v5-hot="desk"]',
      shelf: '[data-v5-hot="shelf"]',
      postcard: '[data-v5-hot="postcard"]',
      parcel: '[data-v5-hot="parcel"]',
      clover: '[data-v5-hot="clover"]',
      window: '[data-v5-hot="window"]',
      // 明信片/手账/扭蛋机 overlays
      flip: '[data-v5-action="postcard-flip"]',
      more: '[data-v5-action="postcard-more"]',
      booknext: '[data-v5-action="book-next"]',
      bookprev: '[data-v5-action="book-prev"]',
      bookcard: '[data-v5-book-card]',
      bookflip: '[data-v5-action="book-flip"]',
      bookmore: '[data-v5-action="book-more"]',
      coin10: '[data-v5-action="coin-10"]',
      crank: '[data-v5-action="crank"]',
      openall: '[data-v5-action="open-all"]',
      ticket: '[data-v5-action="ticket"]',
      again: '[data-v5-action="crank-again"]',
      diary: '[data-v5-hot="diary"]',
      journal: '[data-v5-action="open-journal"]',
      shop: '[data-v5-hot="shop"]',
      buycam: '[data-v5-shop-buy="camera"]',
      close: '[data-v5-action="close"]',
    };
    const timer = setInterval(function () {
      if (step >= autoSteps.length) { clearInterval(timer); return; }
      if (Date.now() < waitUntil) return;
      const s = autoSteps[step];
      if (String(s).startsWith('wait:')) {
        waitUntil = Date.now() + Math.max(0, Number(String(s).slice(5)) || 0);
        step++;
        try { document.body.setAttribute('data-auto-step', String(step) + ':' + s); } catch (e2) {}
        return;
      }
      if (s === 'closereal') {
        // 回归：真实浏览器关闭浮层会先发 mousedown。DSH 的 panelOutside 在 document 捕获阶段监听
        // mousedown，若浮层不在 .spg 里会把整个旅行面板关掉（用户报的 bug）。
        const el = document.querySelector('[data-v5-action="close"]');
        if (el) {
          try {
            el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, view: window }));
            el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, view: window }));
            el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
          } catch (e3) { /* ignore */ }
          step++;
          try { document.body.setAttribute('data-auto-step', String(step) + ':' + s); } catch (e2) {}
        }
        return;
      }
      if (String(s).startsWith('fill:')) {
        const spec = String(s).slice(5);
        const eq = spec.indexOf('=');
        const q = eq >= 0 ? spec.slice(0, eq) : spec;
        const txt = eq >= 0 ? spec.slice(eq + 1) : '';
        const ta = document.querySelector(q);
        if (ta) {
          const proto = ta.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
          const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
          setter.call(ta, txt);
          ta.dispatchEvent(new Event('input', { bubbles: true }));
          step++;
          try { document.body.setAttribute('data-auto-step', String(step) + ':' + s); } catch (e2) {}
        }
        return;
      }
      if (s === 'esc') {
        // 模拟真实按键：keydown 的目标是当前焦点（打开 overlay 时焦点在 overlay 根上）
        const ae = document.activeElement || document.body;
        ae.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        step++;
        try { document.body.setAttribute('data-auto-step', String(step) + ':' + s); } catch (e2) {}
        return;
      }
      const query = /^flip\\d+$/.test(s) ? '[data-sl-flip="' + s.slice(4) + '"]'
        : (String(s).startsWith('click:') ? String(s).slice(6) : sel[s]);
      const el = query ? document.querySelector(query) : null;
      if (el) {
        el.click();
        step++;
        try { document.body.setAttribute('data-auto-step', String(step) + ':' + s); } catch (e2) {}
      }
    }, 200);
    setTimeout(function () { clearInterval(timer); }, 16000);
  }
})();
</script>
</body></html>`;
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.png': 'image/png', '.webp': 'image/webp', '.css': 'text/css; charset=utf-8',
};

async function sendFile(res, file) {
  try {
    const st = await statAsync(file);
    if (!st.isFile()) throw new Error('not file');
    res.writeHead(200, { 'content-type': MIME[extname(file).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(await readFileAsync(file));
  } catch {
    res.writeHead(404);
    res.end('not found');
  }
}

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  ].filter(Boolean);
  for (const p of candidates) if (existsSync(p)) return p;
  throw new Error('没找到 Chrome/Edge；设 CHROME_PATH');
}

function shoot(url, outPath, sizeArg, budgetArg) {
  const chrome = findChrome();
  const profile = mkdtempSync(join(tmpdir(), 'spg-shot-profile-'));
  const winSize = sizeArg || (process.argv.find((a) => a.startsWith('--size=')) || '--size=820,780').slice(7);
  const args = [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
    '--window-size=' + winSize, '--force-device-scale-factor=2', '--run-all-compositor-stages-before-draw',
        '--virtual-time-budget=' + (Number(budgetArg) || 18000), '--user-data-dir=' + profile, '--screenshot=' + outPath, url,
  ];
  return new Promise((resolveShot, reject) => {
    const child = spawn(chrome, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    child.stderr.on('data', (b) => { err += String(b); if (err.length > 20000) err = err.slice(-20000); });
    child.on('error', (e) => { rmSync(profile, { recursive: true, force: true }); reject(e); });
    child.on('close', (code) => {
      rmSync(profile, { recursive: true, force: true });
      if (code === 0 && existsSync(outPath)) resolveShot();
      else reject(new Error('Chrome 截图失败 code=' + code + '\n' + err.slice(-2000)));
    });
  });
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const dataHome = mkdtempSync(join(tmpdir(), 'spg-shots-'));
  let host = null;
  let server = null;
  try {
    host = await createHost({ port: 0, dataHome, runtime: 'off' });
    const savePath = join(dataHome, 'dsh-pet', 'sharkpig-games.json');
    // 首次启动可能还没落盘（没有持久性改动时）；给一拍，还没有就用一次 grant 强制写盘。
    for (let i = 0; i < 20 && !existsSync(savePath); i++) await sleep(100);
    if (!existsSync(savePath)) {
      await fetch(host.url + '/sharkpig-games/grant', {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-dsh-games-dev': '1' },
        body: JSON.stringify({ key: 'snack.corn', n: 1 }),
      });
      await sleep(150);
    }
    const raw = JSON.parse(readFileSync(savePath, 'utf8'));

    const fixtures = {};
    fixtures.homeBase = await writeAndReadSnapshot(host, savePath, buildHome(raw), 'home');
    fixtures.awayBase = await writeAndReadSnapshot(host, savePath, buildAway(raw), 'away');
    fixtures.awayNoPostcard = await writeAndReadSnapshot(host, savePath, buildAwayNoPostcard(raw), 'away-train');
    fixtures.returnBase = await writeAndReadSnapshot(host, savePath, buildReturn(raw), 'return');

    // V5 预览夹具：在真实 /state 投影上放 12 只小生灵、30 邮票、3 株三叶草；
    // 旧邮册放 4 张旧卡（证明 9 张旧卡保留）；扭蛋十连由真实 drawCapsules 预计算。
    const CHARM_OWNED = {
      cloud: 4, moon_cat: 2, crane: 1, star_snail: 1,
      music_box: 1, cactus: 1, candle: 1, compass: 1, shell_radio: 1,
      sticker: 1, stamp: 1, ticket: 1,
    };
    const shiftDayLocal = (day, delta) => {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day || ''));
      if (!m) return '';
      const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
      dt.setDate(dt.getDate() + Number(delta || 0));
      const p = (n) => String(n).padStart(2, '0');
      return dt.getFullYear() + '-' + p(dt.getMonth() + 1) + '-' + p(dt.getDate());
    };
    // V5.2 预览：真实旧日记 5 篇由 live 导出替换为同结构的 4 篇夹具（3 有字 + 1 空页），
    // 展示搬进 V5 家后的「鲨猪的日记本」；不写入任何真实存档。
    const withDiary = (snap) => {
      const today = snap.diary && snap.diary.today ? snap.diary.today : shiftDayLocal(new Date().toISOString().slice(0, 10), 0);
      const day = (n) => shiftDayLocal(today, n);
      snap.diary = {
        today,
        firstDay: day(-4),
        entries: [
          { day: day(-3), style: 'log', source: 'template', text: '我从霍巴特回来了。带回来的苹果在桌上滚了半圈，停在你杯子旁边。\n\n你寄来的布丁，我在路上就吃掉了。\n\n下次还去。', at: Date.now() - 3 * 86400000 },
          { day: day(-2), style: 'grumpy', source: 'template', text: '今天碗底又照出我的脸了。你在忙，我先把这页纸啃出一个角，假装是饼干。\n\n晚上你终于想起来，我故意多等了十秒才吃。', at: Date.now() - 2 * 86400000 },
          { day: day(-1), style: 'self', source: 'template', text: '今天没出门。我在窗边数了七片叶子，第八片被风拿走了。\n\n中午在食堂吃了烤玉米，啃得满脸都是。\n\n下午在地毯上睡了一觉，醒来发现天还没黑，赚了。', at: Date.now() - 86400000 },
          { day: day(-4), style: 'none', source: 'template', text: '', at: Date.now() - 4 * 86400000 },
        ],
      };
      return snap;
    };
    const withV5 = (base, stamps) => {
      const snap = JSON.parse(JSON.stringify(base));
      const sl = snap.secondLife;
      sl.gacha = sl.gacha || {};
      sl.gacha.stamps = stamps;
      sl.cloverWallet = 23;
      sl.clovers = 3;
      sl.pack = { bento: null, tool: 'camera', charm: 'charm' };
      if (sl.shop && typeof sl.shop === 'object') sl.shop = { ...sl.shop, wallet: sl.cloverWallet, pack: sl.pack };
      const caps = sl.capsules && typeof sl.capsules === 'object' ? sl.capsules : {};
      Object.assign(caps, {
        stamps, pulls: 14, srPity: 2, ssrPity: 8, guaranteed: false,
        owned: { ...CHARM_OWNED }, ownedCount: Object.keys(CHARM_OWNED).length,
        welcome: true,
      });
      // V6 预览：按 owned 份数派生 3 阶羁绊（1 初见 / 2–3 熟悉 / 4+ 旅伴）
      caps.bonds = Object.fromEntries(Object.entries(caps.owned).map(([id, n]) => [id, n >= 4 ? 3 : n >= 2 ? 2 : 1]));
      caps.bondNames = { 1: '初见', 2: '熟悉', 3: '旅伴' };
      sl.capsules = caps;
      return snap;
    };
    fixtures.home = withDiary(withV5(fixtures.homeBase, 30));
    fixtures.away = withDiary(withV5(fixtures.awayBase, 30));
    fixtures.return = withDiary(withV5(fixtures.returnBase, 30));
    fixtures.awayNoPostcard = withDiary(withV5(fixtures.awayNoPostcard, 30));

    // ── V7 纸品真机集成夹具：邮筒（home / away / 空手账）与小铺（空袋 / 余额不足）
    // 页面 fetch 对 /life/journal-note、/life/journal-collage、/life/shop 走真实宿主路由，
    // 所以每个场景前把对应 raw 存档写回 host+reload，保证 host 状态与页面快照一致。
    const rawClone = (x) => JSON.parse(JSON.stringify(x));
    const rawHome = buildHome(raw);
    const rawMailHome = rawClone(rawHome);
    if (rawMailHome.secondLife) {
      const slm = rawMailHome.secondLife;
      if (Array.isArray(slm.returns) && slm.returns.length) slm.returns = slm.returns.map((r, i) => (i === 0 ? Object.assign({}, r, { seen: false }) : r));
      if (slm.latestReturn) slm.latestReturn = Object.assign({}, slm.latestReturn, { seen: false });
    }
    const rawMailAway = buildAway(raw);
    const rawMailEmpty = rawClone(rawHome);
    if (rawMailEmpty.secondLife) {
      rawMailEmpty.secondLife.journal = { entries: [] };
      rawMailEmpty.secondLife.returns = [];
      rawMailEmpty.secondLife.latestReturn = null;
    }
    const rawShopEmpty = rawClone(rawHome);
    if (rawShopEmpty.secondLife) {
      rawShopEmpty.secondLife.cloverWallet = 23;
      rawShopEmpty.secondLife.pack = { bento: null, tool: null, charm: null };
      rawShopEmpty.secondLife.returns = [];
      rawShopEmpty.secondLife.latestReturn = null;
    }
    const rawShopPoor = rawClone(rawShopEmpty);
    if (rawShopPoor.secondLife) rawShopPoor.secondLife.cloverWallet = 3;
    const RAW_FOR = { mailHome: rawMailHome, mailAway: rawMailAway, mailEmpty: rawMailEmpty, shopEmpty: rawShopEmpty, shopPoor: rawShopPoor };
    for (const k of Object.keys(RAW_FOR)) fixtures[k] = await writeAndReadSnapshot(host, savePath, rawClone(RAW_FOR[k]), k);

    // V5 扭蛋预览夹具：真实 core.second-life-capsules.drawCapsules 预计算十连结果
    // （同一 now、固定 seed）；页面 mock 只回「抽完后的快照 + pull」，不重新掷骰。
    const capsuleBase = JSON.parse(JSON.stringify(fixtures.home));
    const gNow = Date.now();
    const isGoodCapsuleTen = (r, strict) => {
      const ssr = r.pull.results.filter((x) => x.rarity === 'SSR').length;
      const sr = r.pull.results.filter((x) => x.rarity === 'SR').length;
      const someNew = r.pull.results.some((x) => x.isNew);
      const ok = ssr >= 1 && sr >= (strict ? 2 : 1) && someNew;
      return ok ? r : null;
    };
    let capsuleTen = null;
    let fallbackCap = null;
    for (let i = 0; i < 30000 && !capsuleTen; i++) {
      const r = drawCapsules({ capsules: capsuleBase.secondLife.capsules, stamps: 30, count: 10, now: gNow, seed: 'preview-v5:' + i });
      if (!r.ok) continue;
      if (!isGoodCapsuleTen(r, true)) continue;
      if (r.pull.results.some((x) => x.featured)) { capsuleTen = r; break; }
      if (!fallbackCap) fallbackCap = r;
    }
    capsuleTen = capsuleTen || fallbackCap;
    if (!capsuleTen) {
      for (let i = 0; i < 30000 && !capsuleTen; i++) {
        const r = drawCapsules({ capsules: capsuleBase.secondLife.capsules, stamps: 30, count: 10, now: gNow, seed: 'preview-v5:' + i });
        if (r.ok) capsuleTen = isGoodCapsuleTen(r, false);
      }
    }
    if (!capsuleTen) throw new Error('找不到合适的扭蛋十连预览 seed');
    const afterCapsule = JSON.parse(JSON.stringify(capsuleBase));
    Object.assign(afterCapsule.secondLife.capsules, {
      stamps: capsuleTen.stamps,
      pulls: capsuleTen.capsules.pulls,
      srPity: capsuleTen.capsules.srPity,
      ssrPity: capsuleTen.capsules.ssrPity,
      guaranteed: capsuleTen.capsules.guaranteed,
      owned: capsuleTen.capsules.owned,
      ownedCount: Object.keys(capsuleTen.capsules.owned).length,
      bonds: Object.fromEntries(Object.entries(capsuleTen.capsules.owned).map(([id, n]) => [id, n >= 4 ? 3 : n >= 2 ? 2 : 1])),
      bondNames: { 1: '初见', 2: '熟悉', 3: '旅伴' },
      welcome: true,
    });
    afterCapsule.secondLife.gacha.stamps = capsuleTen.stamps;
    const capsuleShot = { after: afterCapsule, pull: capsuleTen.pull };
    const ssrIdx = capsuleTen.pull.results.findIndex((x) => x.rarity === 'SSR');

    const allScenes = [
      // V5：默认进入有自主鲨猪的小屋；一切由场景物件进入，无页签。
      { name: 'home-room', fixture: 'home', auto: '', hour: 15 },
      { name: 'home-night', fixture: 'home', auto: '', hour: 21 },
      { name: 'home-garden', fixture: 'home', auto: 'door', hour: 16 },
      { name: 'garden-night', fixture: 'home', auto: 'door', hour: 22, size: '876,550' },
      { name: 'post-office', fixture: 'home', auto: 'door,gate', hour: 15 },
      { name: 'away', fixture: 'away', auto: '', hour: 18 },
      { name: 'away-postcard', fixture: 'away', auto: 'postcard', hour: 18 },
      { name: 'away-postcard-back', fixture: 'away', auto: 'postcard,flip', hour: 18 },
      { name: 'return', fixture: 'return', auto: '', hour: 15 },
      { name: 'parcel-open', fixture: 'return', auto: 'parcel', hour: 15 },
      { name: 'parcel-back', fixture: 'return', auto: 'parcel,flip,more', hour: 15 },
      { name: 'parcel-close', fixture: 'return', auto: 'parcel,closereal', hour: 15 },
      { name: 'postcard-close', fixture: 'away', auto: 'postcard,flip,closereal', hour: 18 },
      { name: 'book', fixture: 'home', auto: 'desk', hour: 15 },
      { name: 'book-pending', fixture: 'home', auto: 'desk,click:[data-v7-action="goto-new"],wait:500', hour: 15 },
      { name: 'book-lift', fixture: 'home', auto: 'desk,click:[data-v7-action="goto-new"],wait:500,click:[data-v7-envelope-open],wait:450', hour: 15 },
      { name: 'book-pasted', fixture: 'home', auto: 'desk,click:[data-v7-action="goto-new"],wait:400,click:[data-v7-action="stick-all"],wait:800', hour: 15 },
      { name: 'diary', fixture: 'home', auto: 'diary', hour: 15 },
      { name: 'diary-short', fixture: 'home', auto: 'diary', hour: 15, size: '856,495' },
      { name: 'book-later', fixture: 'home', auto: 'desk,booknext', hour: 15 },
      { name: 'book-atlas', fixture: 'home', auto: 'desk,click:[data-v7-action="tab-atlas"]', hour: 15 },
      { name: 'book-atlas-short', fixture: 'home', auto: 'desk,click:[data-v7-action="tab-atlas"]', hour: 15, size: '856,495' },
      { name: 'journal', fixture: 'home', auto: 'desk,journal', hour: 15 },
      { name: 'journal-short', fixture: 'home', auto: 'desk,journal', hour: 15, size: '856,495' },
      { name: 'shop', fixture: 'home', auto: 'door,shop', hour: 15 },
      { name: 'shop-short', fixture: 'home', auto: 'door,shop', hour: 15, size: '856,495' },
      { name: 'shop-bought', fixture: 'home', auto: 'door,shop,buycam', hour: 15 },
      { name: 'book-card', fixture: 'home', auto: 'desk,bookcard', hour: 15 },
      { name: 'book-card-close', fixture: 'home', auto: 'desk,bookcard,closereal', hour: 15 },
      { name: 'book-card-open', fixture: 'home', auto: 'desk,click:[data-v7-action="goto-new"],wait:400,click:[data-v7-action="stick-all"],wait:800,bookcard', hour: 15 },
      { name: 'book-card-open-short', fixture: 'home', auto: 'desk,click:[data-v7-action="goto-new"],wait:400,click:[data-v7-action="stick-all"],wait:800,bookcard', hour: 15, size: '856,495' },
      { name: 'cabinet', fixture: 'home', auto: 'shelf', hour: 15 },
      { name: 'gacha', fixture: 'home', auto: 'door,gate,machine', hour: 15 },
      { name: 'gacha-insert', fixture: 'home', auto: 'door,gate,machine,click:[data-v5-action="coin-1"],wait:650', hour: 15 },
      { name: 'gacha-capsules', fixture: 'home', auto: 'door,gate,machine,click:[data-v5-action="coin-10"],wait:350,click:[data-v5-action="crank"],wait:3200', capsuleShot, hour: 15, budget: 8000 },
      { name: 'gacha-open', fixture: 'home', auto: 'door,gate,machine,click:[data-v5-action="coin-10"],wait:350,click:[data-v5-action="crank"],wait:3900,click:[data-v5-action="open-all"],wait:450,click:[data-v5-action="skip-reveal"],wait:600', capsuleShot, hour: 15 },
      { name: 'gacha-short', fixture: 'home', auto: 'door,gate,machine', hour: 15, size: '856,495' },
      { name: 'gacha-open-short', fixture: 'home', auto: 'door,gate,machine,click:[data-v5-action="coin-10"],wait:350,click:[data-v5-action="crank"],wait:3900,click:[data-v5-action="open-all"],wait:450,click:[data-v5-action="skip-reveal"],wait:600', capsuleShot, hour: 15, size: '856,495' },
      // V7 扭蛋剧场：落蛋托盘 / 单开 SSR 揭示 / 十连总览（时序由 shots.mjs 的 wait/click 驱动）
      { name: 'gacha-tray', fixture: 'home', auto: 'door,gate,machine,click:[data-v5-action="coin-10"],wait:350,click:[data-v5-action="crank"],wait:3900', capsuleShot, hour: 15, budget: 8000 },
      { name: 'gacha-ssr', fixture: 'home', auto: 'door,gate,machine,click:[data-v5-action="coin-10"],wait:350,click:[data-v5-action="crank"],wait:3900,click:[data-v5-capsule="' + ssrIdx + '"]', capsuleShot, hour: 15, budget: 7300 },
      { name: 'gacha-overview', fixture: 'home', auto: 'door,gate,machine,click:[data-v5-action="coin-10"],wait:350,click:[data-v5-action="crank"],wait:3900,click:[data-v5-action="open-all"],wait:450,click:[data-v5-action="skip-reveal"],wait:600', capsuleShot, hour: 15 },
      { name: 'gacha-tray-short', fixture: 'home', auto: 'door,gate,machine,click:[data-v5-action="coin-10"],wait:350,click:[data-v5-action="crank"],wait:3900', capsuleShot, hour: 15, budget: 8000, size: '856,495' },
      { name: 'gacha-ssr-short', fixture: 'home', auto: 'door,gate,machine,click:[data-v5-action="coin-10"],wait:350,click:[data-v5-action="crank"],wait:3900,click:[data-v5-capsule="' + ssrIdx + '"]', capsuleShot, hour: 15, budget: 7300, size: '856,495' },
      { name: 'gacha-overview-short', fixture: 'home', auto: 'door,gate,machine,click:[data-v5-action="coin-10"],wait:350,click:[data-v5-action="crank"],wait:3900,click:[data-v5-action="open-all"],wait:450,click:[data-v5-action="skip-reveal"],wait:600', capsuleShot, hour: 15, size: '856,495' },
      { name: 'book-short', fixture: 'home', auto: 'desk', hour: 15, size: '856,495' },
      { name: 'book-card-short', fixture: 'home', auto: 'desk,bookcard', hour: 15, size: '856,495' },
      // ── V7 真机集成：邮筒原地开（不切 post）/ home · away · 空手账 / 投递后关掉再开仍在 / Esc 回院
      { name: 'v7-mailbox-home', fixture: 'mailHome', integ: true, auto: 'door,postbox', hour: 15, budget: 5000 },
      { name: 'v7-mailbox-home-short', fixture: 'mailHome', integ: true, auto: 'door,postbox', hour: 15, budget: 5000, size: '856,495' },
      { name: 'v7-mailbox-away', fixture: 'mailAway', integ: true, auto: 'door,postbox', hour: 15, budget: 5000 },
      { name: 'v7-mailbox-away-short', fixture: 'mailAway', integ: true, auto: 'door,postbox', hour: 15, budget: 5000, size: '856,495' },
      { name: 'v7-mailbox-empty', fixture: 'mailEmpty', integ: true, auto: 'door,postbox', hour: 15, budget: 5000 },
      { name: 'v7-mailbox-sent-reopen', fixture: 'mailHome', integ: true, auto: 'door,postbox,fill:[data-v7-mail-input]=下次出门记得带伞。,click:[data-v7-mail-send],wait:700,closereal,wait:450,postbox,wait:600', hour: 15, budget: 6000 },
      { name: 'v7-mailbox-sent-inline', fixture: 'mailHome', integ: true, auto: 'door,postbox,fill:[data-v7-mail-input]=下次出门记得带伞。,click:[data-v7-mail-send],wait:900', hour: 15, budget: 5000 },
      { name: 'v7-mailbox-esc', fixture: 'mailHome', integ: true, auto: 'door,postbox,wait:400,esc,wait:500', hour: 15, budget: 5000 },
      // ── V7 真机集成：小铺空袋 → 选中 → 买下 → 取下；槽满 / 余额不足
      { name: 'v7-shop-empty', fixture: 'shopEmpty', integ: true, auto: 'door,shop', hour: 15, budget: 5000 },
      { name: 'v7-shop-empty-short', fixture: 'shopEmpty', integ: true, auto: 'door,shop', hour: 15, budget: 5000, size: '856,495' },
      { name: 'v7-shop-selected', fixture: 'shopEmpty', integ: true, auto: 'door,shop,click:[data-v7-shop-pick="bento_short"],wait:450', hour: 15, budget: 5000 },
      { name: 'v7-shop-bought', fixture: 'shopEmpty', integ: true, auto: 'door,shop,click:[data-v7-shop-pick="bento_short"],wait:350,click:[data-v7-shop-bag-btn="bento_short"],wait:800', hour: 15, budget: 5000 },
      { name: 'v7-shop-bought-short', fixture: 'shopEmpty', integ: true, auto: 'door,shop,click:[data-v7-shop-pick="bento_short"],wait:350,click:[data-v7-shop-bag-btn="bento_short"],wait:800', hour: 15, budget: 5000, size: '856,495' },
      { name: 'v7-shop-remove', fixture: 'shopEmpty', integ: true, auto: 'door,shop,click:[data-v7-shop-pick="bento_short"],wait:350,click:[data-v7-shop-bag-btn="bento_short"],wait:700,click:[data-v7-shop-remove="bento"],wait:800', hour: 15, budget: 5000 },
      { name: 'v7-shop-full', fixture: 'shopEmpty', integ: true, auto: 'door,shop,click:[data-v7-shop-pick="bento_short"],wait:350,click:[data-v7-shop-bag-btn="bento_short"],wait:700,click:[data-v7-shop-pick="bento_long"],wait:450', hour: 15, budget: 5000 },
      { name: 'v7-shop-poor', fixture: 'shopPoor', integ: true, auto: 'door,shop,click:[data-v7-shop-pick="bento_short"],wait:450', hour: 15, budget: 5000 },
    ];
    const onlyArg = process.argv.find((a) => a.startsWith('--only='));
    const only = onlyArg ? onlyArg.slice(7).split(',').map((s) => s.trim()).filter(Boolean) : null;
    const scenes = only ? allScenes.filter((s) => only.includes(s.name)) : allScenes;
    console.error('capsule ten preview: SSR=' + capsuleTen.pull.results.filter((x) => x.rarity === 'SSR').length
      + ' SR=' + capsuleTen.pull.results.filter((x) => x.rarity === 'SR').length
      + ' new=' + capsuleTen.pull.results.filter((x) => x.isNew).length);

    server = createServer(async (req, res) => {
      try {
        const u = new URL(req.url || '/', 'http://127.0.0.1');
        // V7 真机集成：把三条真实写接口代理到真正的宿主（页面里的 fetch 直连这里，不 mock）。
        if (host && (u.pathname === '/sharkpig-games/life/journal-note' || u.pathname === '/sharkpig-games/life/journal-collage' || u.pathname === '/sharkpig-games/life/shop')) {
          const chunks = [];
          for await (const c of req) chunks.push(c);
          const body = chunks.length ? Buffer.concat(chunks) : undefined;
          const upstream = await fetch(host.url + u.pathname, {
            method: req.method,
            headers: { 'content-type': 'application/json', 'x-dsh-games-dev': '1' },
            body: req.method === 'POST' ? body : undefined,
          });
          const txt = await upstream.text();
          console.error('PROXY', req.method, u.pathname, 'status=' + upstream.status, 'body=' + String(body || '').slice(0, 220), '→', txt.slice(0, 120));
          res.writeHead(upstream.status, { 'content-type': upstream.headers.get('content-type') || 'application/json; charset=utf-8', 'cache-control': 'no-store' });
          res.end(txt);
          return;
        }
        if (u.pathname === '/page' || u.pathname === '/') {
          const scene = scenes.find((x) => x.name === (u.searchParams.get('scene') || 'home')) || scenes[0];
          res.writeHead(200, { 'content-type': MIME['.html'], 'cache-control': 'no-store' });
          return res.end(pageOf(fixtures[scene.fixture] || fixtures.home, scene.auto, scene.capsuleShot || scene.gachaShot, scene.hour));
        }
        // 默认用仓库当前构建；并发开发时可用 SPG_SHOT_CLIENT 指向一份私有构建，避免被别人重构建覆盖。
        if (u.pathname === '/client.js') return sendFile(res, process.env.SPG_SHOT_CLIENT || join(ROOT, 'lib', 'client.js'));
        if (u.pathname === '/react.js') return sendFile(res, join(ROOT, 'test', 'harness', 'react.js'));
        if (u.pathname === '/react-dom.js') return sendFile(res, join(ROOT, 'test', 'harness', 'react-dom.js'));
        if (u.pathname.startsWith('/sharkpig-games/life/art/')) {
          const name = decodeURIComponent(u.pathname.slice('/sharkpig-games/life/art/'.length));
          // 与真实 /life/art 路由一致：素材文件名允许下划线（friend-tram_cat.jpg / object-toy_cat.jpg）。
          if (!/^[a-z0-9][a-z0-9_-]*\.(jpg|jpeg|png)$/i.test(name)) { res.writeHead(404); return res.end(); }
          // V7 优先：assets/travel/v7 新图（100 城第二场景/小铺/旅装）→ v5 → v3。
          if (existsSync(join(ROOT, 'assets', 'travel', 'v7', name))) return sendFile(res, join(ROOT, 'assets', 'travel', 'v7', name));
          if (existsSync(join(ROOT, 'assets', 'travel', 'v5', name))) return sendFile(res, join(ROOT, 'assets', 'travel', 'v5', name));
          return sendFile(res, join(ROOT, 'assets', 'travel', 'v3', name));
        }
        if (u.pathname.startsWith('/sharkpig-games/travel/photo/')) {
          const name = decodeURIComponent(u.pathname.slice('/sharkpig-games/travel/photo/'.length));
          if (!/^[a-z0-9][a-z0-9-]*\.jpg$/.test(name)) { res.writeHead(404); return res.end(); }
          return sendFile(res, join(ROOT, 'assets', 'travel', 'photos', name));
        }
        if (u.pathname.startsWith('/sharkpig-games/travel/art/')) {
          const name = decodeURIComponent(u.pathname.slice('/sharkpig-games/travel/art/'.length));
          if (!/^[a-z0-9][a-z0-9._-]*\.(jpg|jpeg|png)$/.test(name)) { res.writeHead(404); return res.end(); }
          return sendFile(res, join(ROOT, 'assets', 'travel', name));
        }
        // V4 舞台：预览也必须提供真实图集（鲨猪 idle / 动作帧）与页图。
        if (u.pathname === '/sharkpig-games/runtime/atlas/atlas.json') {
          return sendFile(res, join(ROOT, 'assets', 'pet', 'atlas', 'atlas.json'));
        }
        if (u.pathname.startsWith('/sharkpig-games/runtime/atlas/')) {
          const name = decodeURIComponent(u.pathname.slice('/sharkpig-games/runtime/atlas/'.length));
          if (!/^[a-z0-9][a-z0-9._-]*\.(webp|png|jpg|jpeg)$/i.test(name)) { res.writeHead(404); return res.end(); }
          return sendFile(res, join(ROOT, 'assets', 'pet', 'atlas', name));
        }
        if (u.pathname.startsWith('/sharkpig-games/pic/')) {
          const name = decodeURIComponent(u.pathname.slice('/sharkpig-games/pic/'.length));
          if (!/^[a-z0-9][a-z0-9._-]*\.png$/.test(name)) { res.writeHead(404); return res.end(); }
          return sendFile(res, join(ROOT, 'assets', 'food', name));
        }
        if (u.pathname === '/favicon.ico') { res.writeHead(204); return res.end(); }
        res.writeHead(404); res.end('not found');
      } catch {
        res.writeHead(500); res.end('err');
      }
    });
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const port = server.address().port;
    const base = 'http://127.0.0.1:' + port;

    if (process.argv.includes('--debug')) {
      const sceneArg = (process.argv.find((a) => a.startsWith('--scene=')) || '--scene=home').slice(8);
      const chrome = findChrome();
      const profile = mkdtempSync(join(tmpdir(), 'spg-shot-debug-'));
      const dbgSize = (process.argv.find((a) => a.startsWith('--size=')) || '--size=856,495').slice(7);
      const child = spawn(chrome, [
        '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
        '--window-size=' + dbgSize, '--force-device-scale-factor=2', '--run-all-compositor-stages-before-draw',
        '--virtual-time-budget=18000', '--user-data-dir=' + profile,
        '--enable-logging=stderr', '--v=1', '--dump-dom', base + '/page?scene=' + encodeURIComponent(sceneArg) + '&probe=1',
      ], { stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '';
      let err = '';
      child.stdout.on('data', (b) => { out += String(b); });
      child.stderr.on('data', (b) => { err += String(b); });
      await new Promise((ok) => child.on('close', ok));
      rmSync(profile, { recursive: true, force: true });
      writeFileSync(join(OUT, 'debug-dom.html'), out);
      console.log('--- DOM ---');
      const __bi = out.indexOf('<body'); console.log(out.slice(__bi, __bi + 16000));
      console.log('--- STDERR ---');
      console.log(err.slice(-8000));
      return;
    }

    for (const s of scenes) {
      if (s.integ && RAW_FOR[s.fixture]) {
        fixtures[s.fixture] = await writeAndReadSnapshot(host, savePath, rawClone(RAW_FOR[s.fixture]), 'pre-' + s.name);
      }
      const out = join(OUT, s.name + '.png');
      if (existsSync(out)) unlinkSync(out);
      await shoot(base + '/page?scene=' + s.name, out, s.size, s.budget);
      console.log('✓ ' + s.name + '.png');
      if (s.integ && s.name.startsWith('v7-mailbox')) {
        try {
          const sj = await (await fetch(host.url + '/sharkpig-games/state')).json();
          console.error('POSTSTATE ' + s.name, (sj.secondLife && sj.secondLife.journal && sj.secondLife.journal.entries || []).slice(0, 4).map((e) => e.id + ':' + (e.userNote || '') + ':' + e.at).join(' | '));
        } catch (e) { /* ignore */ }
      }
    }
  } finally {
    if (server) await new Promise((ok) => server.close(ok));
    if (host) await host.close().catch(() => {});
    rmSync(dataHome, { recursive: true, force: true });
  }
}

main().catch((e) => { console.error(e && e.stack ? e.stack : e); process.exit(1); });
