#!/usr/bin/env node
/**
 * design/scene/build-world-map.mjs —— 烘焙旅行世界地图底图（设计工具，不随插件发布）
 *
 * 数据源：Natural Earth 50m land（公共领域），经 world-atlas TopoJSON 提供。
 * 只在设计时下载一次并缓存到 generated/，运行时零依赖、零网络。
 *
 * 投影：等距圆柱（x = 经度，y = 纬度），裁到 84°N..58°S —— 与 core/city-geo.js 完全一致，
 * 所以城市针脚（按经纬度算）和海岸线永远对得上。
 *
 * 版面：羊皮纸海面 + 双色陆地 + 墨线海岸 + 经纬网 + 大洲/大洋标注 + 比例尺 + 双层画框。
 *
 * 用法：node design/scene/build-world-map.mjs [--out assets/travel/map-world.jpg]
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');
const cacheDir = join(here, 'generated');
const cacheFile = join(cacheDir, 'land-50m.json');
const out = resolve(root, process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : 'assets/travel/map-world.jpg');

const SRC = 'https://unpkg.com/world-atlas@2/land-50m.json';

// 投影参数（改这里必须同步 core/city-geo.js 的 MAP_PROJ）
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
    // 跨 180° 经线的那一段会在图上横穿整幅：断开成新子路径
    const jump = prevX !== null && Math.abs(x - prevX) > W / 2;
    d += (i === 0 || jump ? 'M' : 'L') + x.toFixed(1) + ' ' + y.toFixed(1);
    prevX = x;
  }
  return d + 'Z';
}

const topo = await loadTopo();
const arcs = decodeArcs(topo);
const paths = [];
for (const g of topo.objects.land.geometries) {
  const polys = g.type === 'Polygon' ? [g.arcs] : g.type === 'MultiPolygon' ? g.arcs : [];
  for (const poly of polys) for (const ring of poly) {
    const d = ringPath(ring, arcs);
    if (d) paths.push(d);
  }
}

// 大洲 / 大洋标注位置：大洲用该洲城市的经纬度重心，大洋手写
const { CITY_LIST, CONTINENTS, CONTINENT_ORDER } = await import(pathToFileURL(join(root, 'core/cities.js')).href);
const { CITY_LL } = await import(pathToFileURL(join(root, 'core/city-geo.js')).href);
const continentLabels = CONTINENT_ORDER.map((key) => {
  const ids = CITY_LIST.filter((c) => c.continent === key).map((c) => c.id);
  const pts = ids.map((id) => CITY_LL[id]).filter(Boolean);
  const lat = pts.reduce((s, p) => s + p[0], 0) / (pts.length || 1);
  const lng = pts.reduce((s, p) => s + p[1], 0) / (pts.length || 1);
  const fix = { europe: [62, 8], oceania: [-26, 134], asia: [47, 86], 'north-america': [50, -104] }[key];
  const [x, y] = fix ? proj(fix[1], fix[0]) : proj(lng, lat + 6);
  return { key, label: CONTINENTS[key], x, y };
});
const oceanLabels = [
  { label: '太 平 洋', lng: -150, lat: 12 },
  { label: '大 西 洋', lng: -30, lat: 22 },
  { label: '印 度 洋', lng: 78, lat: -22 },
];

const gratLines = [];
for (let lng = -150; lng <= 150; lng += 30) {
  const [x] = proj(lng, 0);
  gratLines.push(`<path d="M${x} 0 V${H}" ${lng === 0 ? 'class="prime"' : ''}/>`);
}
for (let lat = -45; lat <= 75; lat += 15) {
  const [, y] = proj(0, lat);
  gratLines.push(`<path d="M0 ${y} H${W}" ${lat === 0 ? 'class="equator"' : ''}/>`);
}

const graticuleLabels = [];
for (let lng = -150; lng <= 150; lng += 30) {
  const [x] = proj(lng, 0);
  graticuleLabels.push(`<text x="${x + 2}" y="${H - 4}" class="grat">${Math.abs(lng)}°${lng === 0 ? '' : lng > 0 ? 'E' : 'W'}</text>`);
}
for (let lat = -45; lat <= 75; lat += 15) {
  const [, y] = proj(0, lat);
  graticuleLabels.push(`<text x="4" y="${y - 2}" class="grat">${Math.abs(lat)}°${lat === 0 ? '' : lat > 0 ? 'N' : 'S'}</text>`);
}

// 比例尺：赤道处 1° ≈ 111.3km
const kmPerPx = 111.3 / (W / 360);
const barKm = 3000;
const barPx = barKm / kmPerPx;

const html = `<!doctype html><html><head><meta charset="utf-8"><title>world map</title>
<style>
  html,body{margin:0;background:#e9dfc6}
  svg{display:block;width:${W * 2}px;height:${H * 2}px}
  .grat{font:5px "Songti SC","SimSun",serif;fill:#7f968c;opacity:.55;letter-spacing:.02em}
  .landlabel{font:600 13px "Songti SC","SimSun",serif;fill:#4f6238;opacity:.62;letter-spacing:.14em}
  .oceanlabel{font:6px "Songti SC","SimSun",serif;fill:#4c7074;opacity:.7;letter-spacing:.3em}
  .scale{font:5px "Songti SC","SimSun",serif;fill:#6b6a52;opacity:.8}
</style>
</head><body>
<svg xmlns="http://www.w3.org/2000/svg" width="${W * 2}" height="${H * 2}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="sea" x1="0" y1="0" x2="0.15" y2="1">
      <stop offset="0" stop-color="#d6e9e2"/><stop offset="45%" stop-color="#c6ded8"/><stop offset="100%" stop-color="#b6d2cc"/>
    </linearGradient>
    <linearGradient id="landg" x1="0" y1="0" x2="0.25" y2="1">
      <stop offset="0" stop-color="#d3e6ae"/><stop offset="55%" stop-color="#bfd894"/><stop offset="100%" stop-color="#a9c87c"/>
    </linearGradient>
    <pattern id="grain" width="4" height="4" patternUnits="userSpaceOnUse">
      <circle cx="1" cy="1" r=".28" fill="#8b8a68" opacity=".5"/>
      <circle cx="3" cy="3" r=".22" fill="#ffffff" opacity=".5"/>
    </pattern>
    <pattern id="waves" width="22" height="10" patternUnits="userSpaceOnUse">
      <path d="M0 6 q5.5 -3 11 0 t11 0" fill="none" stroke="#a9c6c2" stroke-width=".45" opacity=".5"/>
    </pattern>
    <filter id="coast" x="-12%" y="-12%" width="124%" height="124%">
      <feDropShadow dx="0" dy="2" stdDeviation="2.2" flood-color="#4f6242" flood-opacity=".38"/>
    </filter>
    <radialGradient id="vig" cx="48%" cy="44%" r="76%">
      <stop offset="62%" stop-color="#5b4b2c" stop-opacity="0"/>
      <stop offset="100%" stop-color="#5b4b2c" stop-opacity=".18"/>
    </radialGradient>
    <filter id="blurSoft"><feGaussianBlur stdDeviation=".6"/></filter>
  </defs>

  <rect width="${W}" height="${H}" fill="url(#sea)"/>
  <rect width="${W}" height="${H}" fill="url(#waves)" opacity=".55"/>

  <g stroke="#9fb6ad" stroke-width=".45" opacity=".5" fill="none">
    ${gratLines.join('\n    ')}
  </g>
  <style>.equator{stroke:#8aa79a;stroke-width:.6;stroke-dasharray:3 4;opacity:.65}
  .prime{stroke:#8aa79a;stroke-width:.6;opacity:.55}</style>

  <g filter="url(#coast)">
    <g fill="url(#landg)" stroke="#5d7a48" stroke-width="1" stroke-linejoin="round" stroke-linecap="round">
      ${paths.map((d) => `<path d="${d}"/>`).join('\n      ')}
    </g>
  </g>

  <!-- 海面文字：大洲大/洋小，压得很低以免抢针脚 -->
  <g>
    ${oceanLabels.map((o) => {
      const [x, y] = proj(o.lng, o.lat);
      return `<text x="${x}" y="${y}" text-anchor="middle" class="oceanlabel">${o.label}</text>`;
    }).join('\n    ')}
    ${continentLabels.map((c) => `<text x="${c.x}" y="${c.y}" text-anchor="middle" class="landlabel">${c.label}</text>`).join('\n    ')}
  </g>

  <g>${graticuleLabels.join('')}</g>

  <!-- 比例尺 -->
  <g transform="translate(${W - barPx - 18},${H - 16})">
    <rect x="-.5" y="-3.2" width="${barPx + 1}" height="7" fill="#fffdf4" opacity=".55" rx="1"/>
    <path d="M0 0 H${barPx}" stroke="#6b6a52" stroke-width=".9"/>
    <path d="M0 -2 V2 M${barPx / 2} -2 V2 M${barPx} -2 V2" stroke="#6b6a52" stroke-width=".9"/>
    <text x="0" y="-3.6" class="scale">0</text>
    <text x="${barPx}" y="-3.6" text-anchor="end" class="scale">${barKm} km</text>
  </g>

  <rect width="${W}" height="${H}" fill="url(#vig)"/>
  <rect width="${W}" height="${H}" fill="url(#grain)" opacity=".45"/>
  <rect x="1.4" y="1.4" width="${W - 2.8}" height="${H - 2.8}" fill="none" stroke="#a8946a" stroke-width="1.6"/>
  <rect x="4.2" y="4.2" width="${W - 8.4}" height="${H - 8.4}" fill="none" stroke="#c2b18c" stroke-width=".7"/>
</svg></body></html>`;

const tmp = join(cacheDir, 'world-map.html');
await writeFile(tmp, html);
const chrome = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const r = spawnSync(chrome, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run',
  '--force-device-scale-factor=1', `--window-size=${W * 2},${H * 2}`,
  '--screenshot=' + out, 'file:///' + tmp.replace(/\\/g, '/'),
], { encoding: 'utf8', timeout: 60000 });

console.log((r.status === 0 ? '✓ ' : '✗ ') + out + '  paths=' + paths.length + '  bar=' + Math.round(barPx) + 'px');
