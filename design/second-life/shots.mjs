#!/usr/bin/env node
/**
 * design/second-life/shots.mjs —— 用真实客户端 + 真实素材截 V3 手账的五张真机图
 *
 * 为什么不用手写 mock HTML：这五张要证明的是「真实组件、真实 CSS、真实接口投影、真实图片」。
 * 所以在临时 DSH_HOME 里起一个独立宿主，拿真实 /state，再用无头 Chrome 打开真实构建的 client.js。
 * 不写用户存档、不启动/重启 3080、不依赖网络。
 *
 * 用法：node design/second-life/shots.mjs
 * 产物：design/second-life/{home,away,return,story,memory}.png
 */
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, existsSync, rmSync, unlinkSync } from 'node:fs';
import { readFile as readFileAsync, stat as statAsync } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { createHost } from '../../standalone/create-host.mjs';
import {
  emptySecondLife, tickSecondLife, addBasket, clearBasket,
  markReturnSeen, toggleShelf,
} from '../../core/second-life.js';
import { drawGacha } from '../../core/second-life-gacha.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..', '..');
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
  s = runTripAwayOnly(s, at);
  return setClockForShot(s);
}

function runTripAwayOnly(state, at) {
  let s = clearForNudge(state, at);
  const ar = addBasket(s, { key: 'food:snack.corn', now: at, inventory: s.inventory });
  if (ar.ok) s = { ...s, secondLife: ar.secondLife };
  s = { ...s, secondLife: { ...s.secondLife, nextEligibleAt: at - 1 } };
  const dr = tickSecondLife(s, { now: at, seed: 'preview-away', inventory: s.inventory });
  if (!dr.ok || !dr.secondLife.trip) throw new Error('away depart failed');
  s = merge(s, dr);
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

function pageOf(snapshot, auto, gachaShot) {
  const st = JSON.stringify(snapshot).replace(/</g, '\\u003c');
  const gs = JSON.stringify(gachaShot || null).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>Travel V3 shot</title>
<style>
html,body{margin:0;height:100%;overflow:hidden;background:radial-gradient(110% 90% at 50% 0%,#3c3128 0%,#211913 62%,#18120e 100%);font-family:"Microsoft YaHei UI","Segoe UI",sans-serif}
.dsh-pet-root{position:fixed;left:300px;top:520px;width:120px;height:120px;opacity:0;pointer-events:none}
.dsh-pet-video{width:120px;height:120px}.dsh-pet-hit{position:absolute;inset:0}
</style></head><body>
<div class="dsh-pet-root"><video class="dsh-pet-video"></video><div class="dsh-pet-hit"></div></div>
<div id="mount"></div>
<script>
window.__state = ${st};
window.__state.openPanel = 'travel';
window.__state.openAt = 0;
window.__shotGacha = ${gs};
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
window.fetch = (url, opts) => {
  if (String(url).endsWith('/life/see') && typeof opts?.body === 'string') {
    try { window.__previewSeeId = String(JSON.parse(opts.body).id || ''); } catch (e) { window.__previewSeeId = ''; }
    __lifeSeeMarkSeen();
    return __resp(window.__state);
  }
  if (String(url).endsWith('/life/gacha') && window.__shotGacha) {
    // 结果由真实 core 预计算并嵌入；这里只把「抽完后的快照 + pull」交给 UI，行为与真实路由一致。
    const after = Object.assign({}, window.__shotGacha.after, { openAt: window.__state.openAt || Date.now() });
    window.__state = after;
    return __resp(Object.assign({}, after, { pull: window.__shotGacha.pull }));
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
        document.body.setAttribute('data-probe', JSON.stringify(o));
      } catch (err) { document.body.setAttribute('data-probe', 'err:' + err.message); }
    }, 4500);
  }
  if (autoSteps.length) {
    let step = 0;
    const sel = {
      unpack: '[data-sl-action="unpack"]',
      more: '[data-sl-action="story-more"]',
      memory: '[data-sl-tab="memory"]',
      post: '[data-sl-tab="post"]',
      ten: '[data-sl-action="gacha-ten"]',
      one: '[data-sl-action="gacha-one"]',
      album: '[data-sl-action="post-album"]',
      rules: '[data-sl-action="post-rules"]',
    };
    const timer = setInterval(function () {
      if (step >= autoSteps.length) { clearInterval(timer); return; }
      const query = sel[autoSteps[step]];
      const el = query ? document.querySelector(query) : null;
      if (el) { el.click(); step++; }
    }, 200);
    setTimeout(function () { clearInterval(timer); }, 9500);
  }
})();
</script>
</body></html>`;
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.png': 'image/png', '.css': 'text/css; charset=utf-8',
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

function shoot(url, outPath) {
  const chrome = findChrome();
  const profile = mkdtempSync(join(tmpdir(), 'spg-shot-profile-'));
  const args = [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
    '--window-size=820,780', '--force-device-scale-factor=2', '--run-all-compositor-stages-before-draw',
    '--virtual-time-budget=11000', '--user-data-dir=' + profile, '--screenshot=' + outPath, url,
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
    fixtures.home = await writeAndReadSnapshot(host, savePath, buildHome(raw), 'home');
    fixtures.away = await writeAndReadSnapshot(host, savePath, buildAway(raw), 'away');
    fixtures.return = await writeAndReadSnapshot(host, savePath, buildReturn(raw), 'return');

    // 邮局预览夹具：在真实 /state 投影上放 4 张已拥有卡 + 30 张邮票，便于截邮局/邮册。
    // 十连结果由真实 core.second-life-gacha 的 drawGacha 预计算（同一 now、固定 seed），
    // 页面 mock 只负责把「抽完后的快照 + pull」交回 UI，不重新掷骰。
    // 选让邮册首屏能同时看到已拥有的远方/旅伴/纪念卡；抽卡时仍会有重复换邮票。
    const owned = {
      'city:chengdu': 1, 'city:kyoto': 1, 'city:lisbon': 1, 'city:newyork': 1,
      'friend:grandma': 1, 'object:ticket': 1,
    };
    const gachaBase = JSON.parse(JSON.stringify(fixtures.home));
    if (!gachaBase.secondLife || !gachaBase.secondLife.gacha) throw new Error('fixture 缺 secondLife.gacha，先跑 V3.1 核心测试');
    Object.assign(gachaBase.secondLife.gacha, {
      stamps: 30, pulls: 14, srPity: 3, ssrPity: 17, guaranteed: false,
      owned, ownedCount: Object.keys(owned).length,
    });
    fixtures.gacha = gachaBase;
    const gNow = Date.now();
    const g0 = {
      stamps: 30, pulls: 14, srPity: 3, ssrPity: 17, guaranteed: false,
      cards: { ...owned },
    };
    let gachaTen = null;
    for (let i = 0; i < 20000 && !gachaTen; i++) {
      const r = drawGacha({ gacha: g0, count: 10, now: gNow, seed: 'preview-v31:' + i });
      if (!r.ok) continue;
      const ssr = r.pull.results.filter((x) => x.rarity === 'SSR').length;
      const sr = r.pull.results.filter((x) => x.rarity === 'SR').length;
      const feat = r.pull.results.some((x) => x.featured);
      const someNew = r.pull.results.some((x) => x.isNew);
      if (ssr >= 1 && sr >= 2 && r.pull.gained > 0 && someNew && (feat || i >= 800)) gachaTen = r;
    }
    if (!gachaTen) throw new Error('找不到合适的十连预览 seed');
    const afterGacha = JSON.parse(JSON.stringify(gachaBase));
    Object.assign(afterGacha.secondLife.gacha, {
      stamps: gachaTen.gacha.stamps,
      pulls: gachaTen.gacha.pulls,
      srPity: gachaTen.gacha.srPity,
      ssrPity: gachaTen.gacha.ssrPity,
      guaranteed: gachaTen.gacha.guaranteed,
      owned: gachaTen.gacha.cards,
      ownedCount: Object.keys(gachaTen.gacha.cards).length,
    });
    const gachaShot = { after: afterGacha, pull: gachaTen.pull };

    const allScenes = [
      { name: 'home', fixture: 'home', auto: '' },
      { name: 'away', fixture: 'away', auto: '' },
      { name: 'return', fixture: 'return', auto: '' },
      { name: 'story', fixture: 'return', auto: 'unpack' },
      { name: 'story-open', fixture: 'return', auto: 'unpack,more' },
      { name: 'memory', fixture: 'home', auto: 'memory' },
      { name: 'post', fixture: 'gacha', auto: 'post' },
      { name: 'gacha-ten', fixture: 'gacha', auto: 'post,ten', gachaShot },
      { name: 'post-album', fixture: 'gacha', auto: 'post,album' },
    ];
    const onlyArg = process.argv.find((a) => a.startsWith('--only='));
    const only = onlyArg ? onlyArg.slice(7).split(',').map((s) => s.trim()).filter(Boolean) : null;
    const scenes = only ? allScenes.filter((s) => only.includes(s.name)) : allScenes;
    console.error('gacha ten preview: SSR=' + gachaTen.pull.results.filter((x) => x.rarity === 'SSR').length
      + ' SR=' + gachaTen.pull.results.filter((x) => x.rarity === 'SR').length
      + ' gained=' + gachaTen.pull.gained + ' new=' + gachaTen.pull.results.filter((x) => x.isNew).length);

    server = createServer(async (req, res) => {
      try {
        const u = new URL(req.url || '/', 'http://127.0.0.1');
        if (u.pathname === '/page' || u.pathname === '/') {
          const scene = scenes.find((x) => x.name === (u.searchParams.get('scene') || 'home')) || scenes[0];
          res.writeHead(200, { 'content-type': MIME['.html'], 'cache-control': 'no-store' });
          return res.end(pageOf(fixtures[scene.fixture] || fixtures.home, scene.auto, scene.gachaShot));
        }
        // 默认用仓库当前构建；并发开发时可用 SPG_SHOT_CLIENT 指向一份私有构建，避免被别人重构建覆盖。
        if (u.pathname === '/client.js') return sendFile(res, process.env.SPG_SHOT_CLIENT || join(ROOT, 'lib', 'client.js'));
        if (u.pathname === '/react.js') return sendFile(res, join(ROOT, 'test', 'harness', 'react.js'));
        if (u.pathname === '/react-dom.js') return sendFile(res, join(ROOT, 'test', 'harness', 'react-dom.js'));
        if (u.pathname.startsWith('/sharkpig-games/life/art/')) {
          const name = decodeURIComponent(u.pathname.slice('/sharkpig-games/life/art/'.length));
          // 与真实 /life/art 路由一致：素材文件名允许下划线（friend-tram_cat.jpg / object-toy_cat.jpg）。
          if (!/^[a-z0-9][a-z0-9_-]*\.(jpg|jpeg|png)$/i.test(name)) { res.writeHead(404); return res.end(); }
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
      const child = spawn(chrome, [
        '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
        '--virtual-time-budget=11000', '--user-data-dir=' + profile,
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
      console.log(out.slice(0, 12000));
      console.log('--- STDERR ---');
      console.log(err.slice(-8000));
      return;
    }

    for (const s of scenes) {
      const out = join(OUT, s.name + '.png');
      if (existsSync(out)) unlinkSync(out);
      await shoot(base + '/page?scene=' + s.name, out);
      console.log('✓ ' + s.name + '.png');
    }
  } finally {
    if (server) await new Promise((ok) => server.close(ok));
    if (host) await host.close().catch(() => {});
    rmSync(dataHome, { recursive: true, force: true });
  }
}

main().catch((e) => { console.error(e && e.stack ? e.stack : e); process.exit(1); });
