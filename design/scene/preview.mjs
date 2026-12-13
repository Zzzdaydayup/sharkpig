#!/usr/bin/env node
/**
 * design/scene/preview.mjs —— 旅行场景的离线预览台（设计工具，不随插件发布）
 *
 * 两个页面：
 *   /           只跑渲染函数（tgLoadScene + tgPaint），用来看底图/角色落点/粒子；
 *   /mount      真 React 挂载 TgStage，并注入**真实的** PANEL_CSS + 热区数据，
 *               用来看徽章、标签、画面与热区的对位。
 *
 * 为什么不用 --virtual-time-budget：React 18 的调度走 MessageChannel，虚拟时间不推进，
 * createRoot 会「静默空白」。所以截图用 _tools/cdp-shot.cjs（真时间 + CDP）。
 *
 * 用法：
 *   node design/scene/preview.mjs --serve --port 3130
 *   node _tools/cdp-shot.cjs "http://127.0.0.1:3130/mount?place=yard" out.png 3000 760 620
 *   node design/scene/preview.mjs --place yard --out design/scene/preview-yard.png   # 一次跑完
 *
 * 只读仓库内 assets/ 与 lib/client/parts/；只写 --out 指定的 png。
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');

function argOf(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
}

const place = argOf('place', 'yard');
const t = argOf('t', '900');
const out = resolve(argOf('out', join(here, 'preview-' + place + '.png')));
const port = Number(argOf('port', '3123'));
const serveOnly = process.argv.includes('--serve');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
};

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>travel stage preview</title>
<style>html,body{margin:0;background:#2b2b2b}canvas{display:block;width:760px;height:560px}</style>
</head><body>
<canvas id="cv" width="760" height="560"></canvas>
<script>var API='';</script>
<script src="/parts/81f-travel-stage.js"></script>
<script>window.h = React && React.createElement;</script>
<script>
(async () => {
  const qs = new URLSearchParams(location.search);
  const place = qs.get('place') || 'yard';
  const t = Number(qs.get('t') || 900);
  const cv = document.getElementById('cv');
  const ctx = cv.getContext('2d');
  const art = await tgLoadScene(place);
  tgPaint(ctx, 760, 560, place, art, t, false);
  document.title = art && art.bg ? 'ready' : 'bg-missing';
})();
</script>
</body></html>`;

// 挂载页：真 React + 真 PANEL_CSS，热区数据与 81d 保持一致（改坐标时两边一起改）。
const MOUNT = `<!doctype html><html><head><meta charset="utf-8"><title>stage mount</title>
<style>
  html,body{margin:0;background:#3a2f26;font-family:"Microsoft YaHei UI",sans-serif}
  .board{position:relative;width:720px;height:574px;margin:10px auto;background:#f6e7c8;overflow:hidden;border-radius:6px}
</style>
</head><body>
<div class="board spg-tg" id="board" style="width:720px;height:574px"></div>
<script src="/react.js"></script><script src="/react-dom.js"></script>
<script src="/parts/30-css.js"></script>
<script>document.head.appendChild(Object.assign(document.createElement('style'), { textContent: PANEL_CSS }));</script>
<script>var API='';</script>
<script src="/parts/81f-travel-stage.js"></script>
<script>window.h = React.createElement;</script>
<script>
(function () {
  const qs = new URLSearchParams(location.search);
  const place = qs.get('place') || 'yard';
  const HOT = {
    yard: [['door','进屋',73,60.5],['gate','出发',38,88],['pond','打水',22,74],['tree','摘苹果 ×2',17,42]],
    room: [['door','出门',8,45],['map','摊开地图',57,60],['passport','护照',65,59],['bag','行囊',18,82],['photo','照片墙',49,38]],
    train: [['envelope','拆开信',36,66]],
  };
  const PIG = { yard: [52, 82], room: [42, 93], train: [50, 95] };
  const simId = qs.get('sim') || '';
  const apples = Number(qs.get('apples') || 0);
  const hotEl = (id, label, x, y, i, on) => h('button', {
    key: id, className: 'tg-hot tg-hot-' + id + (on ? ' on' : ''),
    style: { '--tg-x': x + '%', '--tg-y': y + '%', '--tg-i': i },
  }, h('span', { className: 'tg-hot-tag' }, label));
  const App = () => {
    const [hv, setHv] = React.useState('');
    return h(TgStage, {
      place,
      apples,
      onHot: (id) => { window.__hoverCalls = (window.__hoverCalls || 0) + 1; window.__hovered = id; setHv(id); },
      onActivate: (id) => { window.__pressed = id; },
    }, [
      ...(HOT[place] || []).map((it, i) => hotEl(it[0], it[1], it[2], it[3], i, hv === it[0])),
      h('button', {
        key: 'pig', className: 'tg-hot tg-hot-shark' + (hv === 'shark' ? ' on' : ''),
        style: { '--tg-x': PIG[place][0] + '%', '--tg-y': PIG[place][1] + '%', '--tg-i': 9 },
      }),
    ]);
  };
  window.__wm = 0; window.__wd = 0;
  window.addEventListener('pointermove', function () { window.__wm++; }, true);
  window.addEventListener('pointerdown', function () { window.__wd++; }, true);
  if (simId) setTimeout(function () {
    var el = document.querySelector('.tg-hot-' + simId);
    if (!el) { window.__note = 'no-hot-' + simId; return; }
    var r = el.getBoundingClientRect();
    var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    var target = document.elementFromPoint(cx, cy) || document.querySelector('.tg-stage-canvas');
    window.__targetClass = target.className;
    var at = { clientX: cx, clientY: cy, pointerId: 1, bubbles: true };
    for (var i = 0; i < 16; i++) target.dispatchEvent(new PointerEvent('pointermove', at));
    target.dispatchEvent(new PointerEvent('pointerdown', at));
    target.dispatchEvent(new PointerEvent('pointerup', at));
  }, 1400);
  try {
    var tree = h(App);
    if (ReactDOM.createRoot) ReactDOM.createRoot(document.getElementById('board')).render(tree);
    else ReactDOM.render(tree, document.getElementById('board'));
  } catch (e) { window.__note = 'MOUNT-ERR ' + e.message; }
  setTimeout(function () {
    const cv = document.querySelector('.tg-stage-canvas');
    const hots = document.querySelectorAll('.tg-hots .tg-hot');
    const box = document.querySelector('.tg-hots');
    const b = document.getElementById('board').getBoundingClientRect();
    const hb = box ? box.getBoundingClientRect() : null;
    document.title = JSON.stringify({
      canvas: cv ? [cv.width, cv.height] : null,
      hots: hots.length,
      hotBox: hb ? [Math.round(hb.left - b.left), Math.round(hb.top - b.top), Math.round(hb.width), Math.round(hb.height)] : null,
      board: [Math.round(b.width), Math.round(b.height)],
      wrap: (function () { const w = document.querySelector('.tg-stagewrap'); if (!w) return null; const r = w.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; })(),
      pressed: window.__pressed || null,
      winMoves: window.__wm || 0,
      targetClass: window.__targetClass || null,
      winDowns: window.__wd || 0,
      hoverCalls: window.__hoverCalls || 0,
      hovered: window.__hovered || null,
      onLabel: (function () { const el = document.querySelector('.tg-hot.on'); return el ? el.textContent : null; })(),
      bagClass: (function () { const el = document.querySelector('.tg-hot-bag'); return el ? el.className : null; })(),
      tagOpacity: (function () { const el = document.querySelector('.tg-hot-bag .tg-hot-tag'); return el ? getComputedStyle(el).opacity : null; })(),
      cursor: (document.querySelector('.tg-stage-canvas') || {}).style ? document.querySelector('.tg-stage-canvas').style.cursor : null,
      probe: (function () {
        var el = document.querySelector('.tg-hot-bag') || document.querySelector('.tg-hot');
        if (!el) return null;
        var r = el.getBoundingClientRect();
        var at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        var wrap = document.querySelector('.tg-stagewrap');
        var cv = document.querySelector('.tg-stage-canvas');
        var hots = document.querySelector('.tg-hots');
        var pe = function (n) { return n ? getComputedStyle(n).pointerEvents : null; };
        return { at: at ? (at.className + '|' + at.tagName) : null, wrap: pe(wrap), canvas: pe(cv), hots: pe(hots) };
      })(),
      note: window.__note || null,
    });
  }, 2200);
})();
</script>
</body></html>`;


// 标定页：把底图铺满 760×570，叠 5% 网格与百分比刻度，用来量热区坐标
const GRID = `<!doctype html><html><head><meta charset="utf-8"><title>grid</title>
<style>html,body{margin:0;background:#111}canvas{display:block}</style></head><body>
<canvas id="cv" width="760" height="570"></canvas>
<script>var API='';</script>
<script src="/parts/81f-travel-stage.js"></script>
<script>
(async () => {
  const qs = new URLSearchParams(location.search);
  const place = qs.get('place') || 'yard';
  const art = await tgLoadScene(place);
  const cv = document.getElementById('cv');
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#111'; ctx.fillRect(0, 0, 760, 570);
  const W = 760, H = 570;
  if (art && art.bg) ctx.drawImage(art.bg, 0, 0, W, H);
  ctx.font = '11px Consolas, monospace';
  for (let i = 0; i <= 20; i++) {
    const x = (i / 20) * W, y = (i / 20) * H;
    ctx.strokeStyle = i % 2 ? 'rgba(255,80,80,.35)' : 'rgba(255,220,0,.75)';
    ctx.lineWidth = i % 2 ? 1 : 1.6;
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
    if (i % 2 === 0) {
      ctx.fillStyle = 'rgba(0,0,0,.65)'; ctx.fillRect(x + 2, 2, 30, 14);
      ctx.fillStyle = '#ffd'; ctx.fillText((i * 5) + '%', x + 4, 13);
      ctx.fillStyle = 'rgba(0,0,0,.65)'; ctx.fillRect(2, y + 2, 34, 14);
      ctx.fillStyle = '#ffd'; ctx.fillText((i * 5) + '%', 4, y + 13);
    }
  }
  document.title = 'grid-ready';
})();
</script></body></html>`;


const SHEET = `<!doctype html><html><head><meta charset="utf-8"><title>sheet</title>
<style>html,body{margin:0;background:#2a241c}canvas{display:none}</style></head><body>
<div class="board spg-tg" id="board" style="width:620px;height:600px;background:#6b7a5f;position:relative"></div>
<script src="/parts/30-css.js"></script>
<script>document.head.appendChild(Object.assign(document.createElement('style'), { textContent: PANEL_CSS }));</script>
<script src="/react.js"></script><script src="/react-dom.js"></script>
<script>var API=''; window.h = React.createElement;</script>
<script src="/parts/81f-travel-stage.js"></script>
<script>
(function () {
  const h = window.h;
  const qs = new URLSearchParams(location.search);
  const kind = qs.get('kind') || 'passport';
  const A = (t) => h('div', { className: 'tg-attr' }, [h('b', { key: 'b' }, t), h('span', { key: 's' }, 'Lv.3 · 214/400'), h('i', { key: 'i' }, [0,1,2,3,4].map((n) => h('em', { key: n, className: n < 3 ? 'on' : '' }))) ]);
  const passport = h('div', { className: 'tg-passport' }, [
    h('div', { key: 't', className: 'tg-sheet-title' }, [h('b', { key: 'b' }, '鲨猪的护照'), h('small', { key: 's' }, '12 / 100 城 · 37 张照片')]),
    h('div', { key: 'a', className: 'tg-attr-row' }, ['知识','手艺','见识','体力'].map(A)),
    h('div', { key: 'g', className: 'tg-seal-grid' }, Array.from({ length: 100 }, (_, i) => h('i', { key: i, className: i % 7 === 0 ? 'on' : '' }))),
    h('div', { key: 'm', className: 'tg-mem' }, ['成都 · 雨把巷子洗亮了','京都 · 跟着本地人拐进小巷','里斯本 · 电车经过时风很大'].map((x, i) => h('div', { key: i }, [h('b', { key: 'b' }, x), h('span', { key: 's' }, '跟着走 · 2 张照片 · 45 分钟'), h('small', { key: 's2' }, '2026-12-11')]))),
  ]);
  const letter = h('div', { className: 'tg-letter' }, [
    h('div', { key: 'h', className: 'tg-letter-head' }, [h('b', { key: 'b' }, '这一趟'), h('small', { key: 's' }, '成都')]),
    h('p', { key: 'p', className: 'tg-letter-note' }, '雨把巷子洗亮了。它跟着卖花的人拐进一条更窄的巷子，墙头有一盆开过了的三角梅。'),
    h('div', { key: 'r', className: 'tg-result-actions' }, [h('button', { key: 'a', className: 'tg-tag done' }, '✓ 读过'), h('button', { key: 'b', className: 'tg-tag primary' }, '盖进护照')]),
  ]);
  const sheet = h('div', { className: 'tg-sheet', style: { width: '560px' } }, [
    h('button', { key: 'c', className: 'tg-close' }, '×'),
    kind === 'passport' ? passport : letter,
  ]);
  const overlay = h('div', { className: 'tg-overlay', style: { position: 'absolute', inset: 0 } }, sheet);
  ReactDOM.createRoot(document.getElementById('board')).render(overlay);
  document.title = 'sheet-ready-' + kind;
})();
</script></body></html>`;


const MAP_PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>map</title>
<style>html,body{margin:0;background:#2b2118;font-family:"Microsoft YaHei UI",sans-serif}
.board{width:720px;margin:12px auto;background:#fffdf6;padding:16px;border-radius:16px}</style>
</head><body><div class="board spg-tg" id="board"></div>
<script src="/react.js"></script><script src="/react-dom.js"></script>
<script src="/parts/30-css.js"></script>
<script>document.head.appendChild(Object.assign(document.createElement('style'), { textContent: PANEL_CSS }));</script>
<script>var API='';</script>
<script src="/parts/81g-travel-map.js"></script>
<script>
window.h = React.createElement;
(async () => {
  const data = await (await fetch('/cities.json')).json();
  const qs = new URLSearchParams(location.search);
  const dest = qs.get('dest') || 'kyoto';
  const via = qs.get('via') ? [qs.get('via')] : [];
  const App = () => h('div', { className: 'tg-sheet tg-sheet-map', style: { width: '100%' } }, h(TravelMap, {
    cities: data.cities, continents: data.continents, dest, via, defaultZoom: qs.get('zoom') || '',
    onPick: function () {}, onVia: function () {}, onClose: function () {},
  }));
  ReactDOM.createRoot(document.getElementById('board')).render(h(App));
  setTimeout(function () {
    var st = document.querySelector('.tgm-stage');
    var pins = document.querySelectorAll('.tgm-pin');
    document.title = JSON.stringify({ pins: pins.length, stage: st ? [Math.round(st.getBoundingClientRect().width), Math.round(st.getBoundingClientRect().height)] : null, errs: (window.__errs || []).length });
  }, 2200);
})();
</script></body></html>`;


const ALBUM_PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>album</title>
<style>html,body{margin:0;background:#2b2118;font-family:"Microsoft YaHei UI",sans-serif}
.board{width:680px;margin:12px auto;background:#fffdf6;padding:16px;border-radius:16px}</style>
</head><body><div class="board spg-tg" id="board"></div>
<script src="/react.js"></script><script src="/react-dom.js"></script>
<script src="/parts/30-css.js"></script>
<script>document.head.appendChild(Object.assign(document.createElement('style'), { textContent: PANEL_CSS }));</script>
<script>var API='';</script>
<script src="/parts/81e-travel-scenes.js"></script>
<script src="/parts/81b-travel-v2.js"></script>
<script>window.h = React.createElement;</script>
<script>
(async () => {
  const data = await (await fetch('/cities.json')).json();
  const qs = new URLSearchParams(location.search);
  const ids = (qs.get('ids') || 'chengdu,kyoto,shanghai').split(',');
  const photos = qs.get('empty') === '1' ? [] : ids.map((id, i) => ({ id: 'p' + i, cityId: id, rarity: i === 0 ? 'unique' : 'normal', title: (data.cities.find((c) => c.id === id) || {}).name }));
  const App = () => h('div', { className: 'tg-album', style: { width: '100%' } },
    h(TravelPhotoGrid, { photos, cities: data.cities, onOpen: function () {}, onPlan: function () {} }));
  ReactDOM.createRoot(document.getElementById('board')).render(h(App));
  setTimeout(function () {
    var imgs = Array.prototype.slice.call(document.querySelectorAll('.spg-v2-photo-art img'));
    document.title = JSON.stringify({ imgs: imgs.length, ok: imgs.filter(function (i) { return i.naturalWidth > 0; }).length, h: imgs[0] ? imgs[0].naturalHeight : null });
  }, 2500);
})();
</script></body></html>`;


const PANEL = await readFile(new URL('./panel.html', import.meta.url), 'utf8');


const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const path = decodeURIComponent(url.pathname);
  const send = (buf, type) => {
    res.writeHead(200, { 'content-type': type, connection: 'close' });
    res.end(buf);
  };
  try {
    if (path === '/' || path === '/index.html') return send(PAGE, TYPES['.html']);
    if (path === '/mount') return send(MOUNT, TYPES['.html']);
    if (path === '/map') return send(MAP_PAGE, TYPES['.html']);
    if (path === '/album') return send(ALBUM_PAGE, TYPES['.html']);

    if (path === '/panel-state.json') {
      const view = await import(pathToFileURL(join(root, 'core/travel-view.js')).href);
      const attrsMod = await import(pathToFileURL(join(root, 'core/attributes.js')).href);
      const travelMod = await import(pathToFileURL(join(root, 'core/travel.js')).href);
      const now = Date.now();
      const scene = url.searchParams.get('scene') || 'idle';
      const DAY = 86400000;
      const baseCity = scene === 'self' ? 'singapore' : 'kyoto';
      const days = scene === 'idle' ? 0 : 2;
      const travel = {
        ...travelMod.emptyTravel(),
        status: scene === 'idle' ? 'idle' : 'away',
        dest: scene === 'idle' ? '' : baseCity,
        leftAt: scene === 'idle' ? 0 : now - (scene === 'due' ? DAY * 3 : DAY * 0.2),
        planDays: days,
        planMs: days * DAY,
        planMsFallback: 0,
        lastFedAt: now - 3600000,
        lastTouchAt: now - 3600000,
        origin: scene === 'self' ? 'self' : '',
        wanderReason: scene === 'self' ? 'forage' : '',
        note: scene === 'self' ? '饿了，我去新加坡找吃的。' : '',
        style: 'wander',
        segments: scene === 'idle' ? [] : [{ day: 1, at: now - DAY, text: '它在路边坐了一会儿，说这里的风比家里软。', textSource: 'template' }],
        lastDay: scene === 'idle' ? 0 : 1,
        pending: scene === 'self' ? { day: 1, at: now, expiresAt: now + DAY, options: ['stay', 'shortcut', 'feed'] } : null,
      };
      // 多日旅程的"到达"判定：前 35% 在路上，之后算到达（城市场景）
      const stayElapsed = { stay: 1.2, staydue: 2.1, due: 3 }[scene];
      if (stayElapsed) travel.leftAt = now - Math.round(stayElapsed * DAY);
      if (scene === 'staydue') travel.planDays = 1;
      const state = {
        attrs: attrsMod.emptyAttrs(),
        travel,
        postcards: travelMod.emptyPostcards(),
        destinations: { seen: { kyoto: now - DAY * 30, chengdu: now - DAY * 40 }, pages: {} },
        souvenirs: travelMod.emptySouvenirs(),
        inventory: { 'snack.corn': 2, 'drink.tea': 1 },
        catalog: { 'snack.corn': { name: '玉米', emoji: '🌽', kind: 'snack' }, 'drink.tea': { name: '茶', emoji: '🍵', kind: 'drink' } },
      };
      const v = view.travelView(state, now);
      return send(JSON.stringify({ travel: v, catalog: state.catalog, inventory: state.inventory, attrs: state.attrs, scene }), TYPES['.json']);
    }
    if (path === '/panel') return send(PANEL, TYPES['.html']);
    if (path === '/sign.html') return send(await readFile(join(root, 'design/scene/sign.html'), 'utf8'), TYPES['.html']);
    if (path === '/headref.html') return send(await readFile(join(root, 'design/scene/headref.html'), 'utf8'), TYPES['.html']);
    if (path.startsWith('/pet-atlas/')) return send(await readFile(join(root, 'assets/pet/atlas', path.slice('/pet-atlas/'.length))), TYPES['.webp']);
    if (path === '/cities.json') {
      const citiesMod = await import(pathToFileURL(join(root, 'core/cities.js')).href);
      const geo = await import(pathToFileURL(join(root, 'core/city-geo.js')).href);
      const list = citiesMod.CITY_LIST.map((c) => {
        const p = geo.cityPoint(c.id);
        return { id: c.id, name: c.name, country: c.country, continent: c.continent, deep: !!c.deep, locked: false, cards: 0, total: c.cards.length, x: p ? p.x : 0, y: p ? p.y : 0 };
      });
      const continents = citiesMod.CONTINENT_ORDER.map((key) => ({ key, label: citiesMod.CONTINENTS[key], total: list.filter((c) => c.continent === key).length, stamps: 0 }));
      return send(JSON.stringify({ cities: list, continents }), TYPES['.json']);
    }
    if (path === '/grid') return send(GRID, TYPES['.html']);
    if (path === '/sheet') return send(SHEET, TYPES['.html']);
    if (path === '/react.js' || path === '/react-dom.js') {
      return send(await readFile(join(root, 'test/harness', path.slice(1))), TYPES['.js']);
    }
    if (path.startsWith('/runtime/atlas/')) {
      const name = path.slice('/runtime/atlas/'.length);
      return send(await readFile(join(root, 'assets/pet/atlas', name)), name.endsWith('.json') ? TYPES['.json'] : TYPES['.webp']);
    }
    if (path.startsWith('/travel/photo/')) {
      const name = path.slice('/travel/photo/'.length);
      return send(await readFile(join(root, 'assets/travel/photos', name)), TYPES['.jpg']);
    }
    if (path.startsWith('/travel/art/')) {
      const name = path.slice('/travel/art/'.length);
      return send(await readFile(join(root, 'assets/travel', name)), TYPES[extname(name)] || 'application/octet-stream');
    }
    if (path.startsWith('/parts/')) {
      return send(await readFile(join(root, 'lib/client/parts', path.slice('/parts/'.length))), TYPES['.js']);
    }
    res.writeHead(404);
    res.end('not found');
  } catch (err) {
    res.writeHead(404);
    res.end(String((err && err.message) || err));
  }
});

await new Promise((ok) => server.listen(port, '127.0.0.1', ok));

if (serveOnly) {
  console.log('serving http://127.0.0.1:' + port + '/?place=' + place + '  (mount: /mount?place=' + place + ')');
} else {
  const chrome = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
  const pageUrl = 'http://127.0.0.1:' + port + '/?place=' + encodeURIComponent(place) + '&t=' + encodeURIComponent(t);
  const r = spawnSync(chrome, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
    '--force-device-scale-factor=1', '--window-size=760,560',
    '--virtual-time-budget=4000',
    '--screenshot=' + out, pageUrl,
  ], { encoding: 'utf8', timeout: 60000 });
  server.close();
  const ok = r.status === 0;
  console.log((ok ? '✓ ' : '✗ ') + place + ' → ' + out);
  if (!ok) {
    console.error((r.stderr || '').split('\n').slice(-6).join('\n'));
    process.exit(1);
  }
}
