#!/usr/bin/env node
/**
 * design/scene/preview.mjs —— 旅行场景的离线预览台（设计工具，不随插件发布）
 *
 * 为什么要有它：Canvas 舞台的构图、热区位置、角色落点，光看代码判断不了。这个脚本
 * 把「真实的渲染代码 + 真实的烘焙资产」放进一个最小页面，用 headless Chrome 出图，
 * 改一版资产或改一次镜头参数就能立刻看到结果，不用起 DSH、不用碰用户存档。
 *
 * 用法：
 *   node design/scene/preview.mjs --place yard  --out design/scene/preview-yard.png
 *   node design/scene/preview.mjs --place room  --out design/scene/preview-room.png
 *   node design/scene/preview.mjs --place train --out design/scene/preview-train.png
 *   node design/scene/preview.mjs --place yard --t 2600 --out ...   # 取时间轴上的某一帧
 *
 * 约束：只读仓库内的 assets/ 与 lib/client/parts/；只写 --out 指定的 png。
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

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

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>travel stage preview</title>
<style>html,body{margin:0;background:#2b2b2b}canvas{display:block;width:760px;height:560px}</style>
</head><body>
<canvas id="cv" width="760" height="560"></canvas>
<script>var API='';</script>
<script src="/parts/81f-travel-stage.js"></script><script>window.h = React.createElement;</script>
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

// 组件挂载页：验证 TgStage 的 React 生命周期（尺寸观察 / rAF / 子节点投影 / 卸载清理）
const MOUNT = `<!doctype html><html><head><meta charset="utf-8"><title>stage mount</title>
<style>
  html,body{margin:0;background:#3a2f26;font-family:"Microsoft YaHei UI",sans-serif}
  .board{position:relative;width:720px;height:574px;margin:10px auto;background:#f6e7c8;overflow:hidden}
  .tg-stagewrap{position:absolute;inset:0;overflow:hidden;background:#f6e7c8}
  .tg-stage-canvas{position:absolute;inset:0;width:100%;height:100%}
  .tg-hots{position:absolute}
  .tg-hots .tg-hot{position:absolute;left:var(--tg-x);top:var(--tg-y);width:56px;height:56px;margin:-28px 0 0 -28px;
    border:0;background:transparent;border-radius:50%;cursor:pointer;padding:0}
  .tg-hots .tg-hot-tag{position:absolute;left:50%;bottom:-9px;transform:translateX(-50%);white-space:nowrap;
    background:#fffdf6;border:1px solid #d9dfcd;border-radius:99px;color:#66785e;font-size:11px;padding:3px 8px;opacity:1}
</style>
</head><body>
<div class="board" id="board"></div>
<script src="/react.js"></script><script src="/react-dom.js"></script>
<script>var API='';</script>
<script src="/parts/81f-travel-stage.js"></script><script>window.h = React.createElement;</script>
<script>
(function () {
  const qs = new URLSearchParams(location.search);
  const place = qs.get('place') || 'yard';
  const h = React.createElement;
  const hot = (label, x, y) => h('button', { key: label, className: 'tg-hot', style: { '--tg-x': x + '%', '--tg-y': y + '%' } },
    h('span', { className: 'tg-hot-tag' }, label));
  const App = () => h(TgStage, { place }, [
    hot('进屋', 91, 68.5), hot('出发', 6.8, 78), hot('邮箱', 41.3, 73), hot('鲨猪', 57, 87),
  ]);
  window.__errs = []; var _ce = console.error; console.error = function () { window.__errs.push(Array.prototype.map.call(arguments, String).join(' ').slice(0,300)); _ce.apply(console, arguments); };
  window.addEventListener('error', function (e) { window.__errs.push('onerror ' + e.message); });
  try {
    var plain = new URLSearchParams(location.search).get('plain');
    var tree = plain ? h('div', null, 'plain-ok') : h(App);
    if (ReactDOM.createRoot) ReactDOM.createRoot(document.getElementById('board')).render(tree);
    else ReactDOM.render(tree, document.getElementById('board'));
  } catch (e) { window.__note = 'MOUNT-ERR ' + e.message; }
  setTimeout(function () { window.__note = (window.__note || 'ok') + ' children=' + document.getElementById('board').children.length + ' Tg=' + typeof TgStage + ' root=' + typeof (ReactDOM && ReactDOM.createRoot) + ' h=' + typeof h + ' errs=' + JSON.stringify((window.__errs||[]).slice(0,2)); }, 500);
  setTimeout(function () {
    const cv = document.querySelector('.tg-stage-canvas');
    const hots = document.querySelectorAll('.tg-hots .tg-hot');
    const box = document.querySelector('.tg-hots');
    const b = board.getBoundingClientRect();
    const hb = box ? box.getBoundingClientRect() : null;
    document.title = JSON.stringify({
      canvas: cv ? [cv.width, cv.height, Math.round(cv.getBoundingClientRect().width), Math.round(cv.getBoundingClientRect().height)] : null,
      hots: hots.length,
      hotBox: hb ? [Math.round(hb.left - b.left), Math.round(hb.top - b.top), Math.round(hb.width), Math.round(hb.height)] : null,
      painted: cv ? cv.toDataURL('image/png').length : 0,
      note: window.__note || null,
    });
  }, 2200);
})();
</script>
</body></html>`;

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  let path = decodeURIComponent(url.pathname);
  try {
    if (path === '/' || path === '/index.html') {
      res.writeHead(200, { 'content-type': TYPES['.html'], connection: 'close' });
      return res.end(PAGE);
    }
    if (path === '/mount') {
      res.writeHead(200, { 'content-type': TYPES['.html'], connection: 'close' });
      return res.end(MOUNT);
    }
    if (path === '/react.js' || path === '/react-dom.js') {
      const buf = await readFile(join(root, 'test/harness', path.slice(1)));
      res.writeHead(200, { 'content-type': TYPES['.js'], connection: 'close' });
      return res.end(buf);
    }
    if (path.startsWith('/runtime/atlas/')) {
      const buf = await readFile(join(root, 'assets/pet/atlas', path.slice('/runtime/atlas/'.length)));
      res.writeHead(200, { 'content-type': path.endsWith('.json') ? TYPES['.json'] : TYPES['.webp'], connection: 'close' });
      return res.end(buf);
    }
    if (path.startsWith('/travel/art/')) {
      const buf = await readFile(join(root, 'assets/travel', path.slice('/travel/art/'.length)));
      res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream', connection: 'close' });
      return res.end(buf);
    }
    if (path.startsWith('/parts/')) {
      const buf = await readFile(join(root, 'lib/client/parts', path.slice('/parts/'.length)));
      res.writeHead(200, { 'content-type': TYPES['.js'], connection: 'close' });
      return res.end(buf);
    }
    res.writeHead(404);
    res.end('not found');
  } catch (err) {
    res.writeHead(404);
    res.end(String(err && err.message));
  }
});

await new Promise((ok) => server.listen(port, '127.0.0.1', ok));

if (process.argv.includes('--serve')) { console.log('serving http://127.0.0.1:' + port + '/?place=' + place); } else {
const chrome = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const pageUrl = `http://127.0.0.1:${port}/?place=${encodeURIComponent(place)}&t=${encodeURIComponent(t)}`;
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
  console.error((r.stderr || '').split('\n').slice(-8).join('\n'));
  process.exit(1);
}
}
