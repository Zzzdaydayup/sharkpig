#!/usr/bin/env node
/**
 * design/scene/build-world-map.mjs —— 烘焙旅行世界地图底图（设计工具，不随插件发布）
 *
 * 数据源：Natural Earth 110m land（公共领域），经 world-atlas 的 TopoJSON 提供。
 * 只在设计时下载一次并缓存到 generated/，运行时零依赖、零网络。
 *
 * 投影：等距圆柱（x = 经度，y = 纬度），裁到 84°N..58°S —— 和 core/city-geo.js 完全一致，
 * 所以城市针脚（按经纬度算）和海岸线永远对得上。
 *
 * 用法：node design/scene/build-world-map.mjs [--out assets/travel/map-world.jpg]
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');
const cacheDir = join(here, 'generated');
const cacheFile = join(cacheDir, 'land-110m.json');
const out = resolve(root, process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : 'assets/travel/map-world.jpg');

const SRC = 'https://unpkg.com/world-atlas@2/land-110m.json';

// 投影参数（改这里就必须同步改 core/city-geo.js）
const LNG_MIN = -180;
const LNG_MAX = 180;
const LAT_MAX = 84;
const LAT_MIN = -58;
const W = 760;
const H = 380;

const proj = (lng, lat) => [
  ((lng - LNG_MIN) / (LNG_MAX - LNG_MIN)) * W,
  ((LAT_MAX - Math.max(LAT_MIN, Math.min(LAT_MAX, lat))) / (LAT_MAX - LAT_MIN)) * H,
];

async function loadTopo() {
  if (existsSync(cacheFile)) return JSON.parse(await readFile(cacheFile, 'utf8'));
  await mkdir(cacheDir, { recursive: true });
  const r = await fetch(SRC);
  if (!r.ok) throw new Error('下载失败：HTTP ' + r.status);
  const text = await r.text();
  await writeFile(cacheFile, text);
  return JSON.parse(text);
}

/** TopoJSON 解码：量化增量 → 绝对经纬度弧线。 */
function decodeArcs(topo) {
  const [sx, sy] = topo.transform.scale;
  const [tx, ty] = topo.transform.translate;
  return topo.arcs.map((arc) => {
    let x = 0;
    let y = 0;
    return arc.map(([dx, dy]) => {
      x += dx;
      y += dy;
      return [x * sx + tx, y * sy + ty];
    });
  });
}

function ringPath(ring, arcs) {
  const pts = [];
  for (const idx of ring) {
    const rev = idx < 0;
    const arc = arcs[rev ? ~idx : idx];
    const seq = rev ? [...arc].reverse() : arc;
    for (const p of seq) pts.push(p);
  }
  if (pts.length < 3) return '';
  let d = '';
  let prevX = null;
  for (let i = 0; i < pts.length; i++) {
    const [x, y] = proj(pts[i][0], pts[i][1]);
    // 跨 180° 经线的那一段会在图上横穿整幅：断开成新子路径，别画这条弦
    const jump = prevX !== null && Math.abs(x - prevX) > W / 2;
    d += (i === 0 || jump ? 'M' : 'L') + x.toFixed(1) + ' ' + y.toFixed(1);
    prevX = x;
  }
  return d + 'Z';
}

const topo = await loadTopo();
const arcs = decodeArcs(topo);
const land = topo.objects.land.geometries;
const paths = [];
for (const g of land) {
  if (g.type === 'Polygon') {
    for (const ring of g.arcs) {
      const d = ringPath(ring, arcs);
      if (d) paths.push(d);
    }
  } else if (g.type === 'MultiPolygon') {
    for (const poly of g.arcs) for (const ring of poly) {
      const d = ringPath(ring, arcs);
      if (d) paths.push(d);
    }
  }
}

const html = `<!doctype html><html><head><meta charset="utf-8"><title>world map</title>
<style>html,body{margin:0;background:#efe6cf}svg{display:block;width:${W * 2}px;height:${H * 2}px}</style>
</head><body>
<svg xmlns="http://www.w3.org/2000/svg" width="${W * 2}" height="${H * 2}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="sea" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#dfe9e2"/><stop offset="55%" stop-color="#d3e2dc"/><stop offset="100%" stop-color="#c8dad4"/>
    </linearGradient>
    <linearGradient id="landg" x1="0" y1="0" x2="0.3" y2="1">
      <stop offset="0" stop-color="#d8e7b8"/><stop offset="60%" stop-color="#c8dd9f"/><stop offset="100%" stop-color="#b8d190"/>
    </linearGradient>
    <pattern id="grain" width="3" height="3" patternUnits="userSpaceOnUse">
      <rect width="3" height="3" fill="none"/>
      <circle cx="1" cy="1" r=".35" fill="#8e8a6a" opacity=".25"/>
    </pattern>
    <filter id="coast" x="-10%" y="-10%" width="120%" height="120%">
      <feDropShadow dx="0" dy="1.5" stdDeviation="1.4" flood-color="#5f7050" flood-opacity=".35"/>
    </filter>
  </defs>

  <rect width="${W}" height="${H}" fill="url(#sea)"/>
  <rect width="${W}" height="${H}" fill="url(#grain)" opacity=".35"/>

  <!-- 经纬网 -->
  <g stroke="#9fb6ad" stroke-width=".5" opacity=".45">
    ${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((i) => `<path d="M${(W / 12) * i} 0 V${H}"/>`).join('')}
    ${[1, 2, 3, 4, 5].map((i) => `<path d="M0 ${(H / 6) * i} H${W}"/>`).join('')}
  </g>
  <g stroke="#8aa79a" stroke-width=".7" opacity=".5" stroke-dasharray="3 4">
    <path d="M0 ${proj(0, 0)[1]} H${W}"/>
  </g>

  <!-- 陆地 -->
  <g filter="url(#coast)">
    <g fill="url(#landg)" stroke="#7c935f" stroke-width=".8" stroke-linejoin="round">
      ${paths.map((d) => `<path d="${d}"/>`).join('\n      ')}
    </g>
  </g>

  <!-- 纸感压角 -->
  <rect width="${W}" height="${H}" fill="none" stroke="#b9a982" stroke-width="2"/>
</svg></body></html>`;

const tmp = join(cacheDir, 'world-map.html');
await writeFile(tmp, html);
const chrome = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const r = spawnSync(chrome, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
  '--force-device-scale-factor=1', `--window-size=${W * 2},${H * 2}`,
  '--screenshot=' + out, 'file:///' + tmp.replace(/\\/g, '/'),
], { encoding: 'utf8', timeout: 60000 });

console.log((r.status === 0 ? '✓ ' : '✗ ') + out + '  paths=' + paths.length);
