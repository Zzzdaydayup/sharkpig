#!/usr/bin/env node
/**
 * S1b · 第 3 步：把 9 个短循环窗口打包成 2048² 多页图集，编码 3 个 WebP 候选，量字节 + PSNR。
 *
 * 打包规则：
 *   · 页 0 必须含 idle；walk 放得下也放（本素材放不下，见 REPORT）；
 *   · 每个动作尽量整段在一页（本素材每个动作都恰好一页）；
 *   · off = 共享锚点 − sprite 左上角（源坐标），运行时目标左上角 = anchor − off；
 *     因为 scale=1，这等价于把 sprite 放回源帧的 bbox 位置。
 *
 * 编码候选（每页）：
 *   lossless : -lossless 1 -quality 100 -pix_fmt bgra
 *   q90      : -lossless 0 -quality 90  -pix_fmt yuva420p（libwebp 不支持 yuva444p，已实测记录）
 *   q82      : -lossless 0 -quality 82  -pix_fmt yuva420p（与 S1 可比）
 *
 * PSNR：解码 WebP 页 → 按 off 还原到源坐标 → 与源帧比；抽样帧再做 S1 的 ±2px 对齐。
 *
 * 用法：
 *   node design/runtime-spike-v2/atlas-pack.mjs --out <dir> [--primary q90|q82|lossless] [--dilate 2]
 * 产出：
 *   <out>/pages/page-N.png
 *   <out>/pages/<variant>/page-N.webp
 *   <out>/atlas-N.webp            主候选（复制）
 *   <out>/atlas.json, actions.json, metrics.json
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const has = (k) => argv.includes(k);
const DRY = has('--dry-run');
const OUT = path.resolve(arg('--out', 'D:\\pet\\runtime-spike-v2-work\\out'));
const FFMPEG = arg('--ffmpeg', process.env.FFMPEG_PATH
  || 'D:\\pet\\_tools\\npm-ffmpeg\\node_modules\\@ffmpeg-installer\\win32-x64\\ffmpeg.exe');
const PRIMARY = arg('--primary', 'q90');
const DILATE = Number(arg('--dilate', '2'));   // 透明区 RGB 外扩半径（只影响 lossy 候选）
const PAGE = 2048, PAD = 2;
const ANCHOR = [318.58, 337];                   // S1 实测共享源锚点（本次也复测，见 REPORT）
const ACTION_ORDER = [
  'idle', 'walk', 'eat', 'react', 'work', 'wait', 'sleep', 'stretch', 'celebrate',
  // R6-A 长尾动作
  'scratch', 'pat', 'shake', 'lookup', 'hop', 'shy', 'tilt', 'aftertaste',
];
const VARIANTS = {
  // R6-A：18 个动作只跑交付档 q90；lossless/q82 是选型期的三候选，已验收过，
  // 扩动作时再编码三份只会把时间乘三，不产生新信息。
  // lossless: { lossless: 1, quality: 100, pix: 'bgra' },
  // q90 用 libwebp 最高压缩档（method 6）：仍是 quality=90，只多花编码时间换体积。
  q90: { lossless: 0, quality: 90, pix: 'yuva420p', compressionLevel: 6 },
  // q82: { lossless: 0, quality: 82, pix: 'yuva420p' },
};

const PNG = await import(pathToFileURL(path.join(HERE, '..', 'runtime-spike', 'png.mjs')).href);
const { createCanvas, blitRGBA, encodePng } = PNG;

const extract = JSON.parse(fs.readFileSync(path.join(OUT, 'extract.json'), 'utf8'));
const windows = JSON.parse(fs.readFileSync(path.join(OUT, 'windows.json'), 'utf8'));

// ---------- 1. 生成 sprite 任务 ----------
const sprites = [];
for (const action of ACTION_ORDER) {
  const w = windows.actions[action];
  const clip = extract.clips[w.clip];
  for (let k = 0; k < w.len; k++) {
    const idx = w.start + k;
    const bbox = clip.framesMeta[idx].bbox;
    if (!bbox) throw new Error(`空帧：${w.clip}#${idx}`);
    sprites.push({
      action, clip: w.clip, idx, bbox,
      w: bbox[2], h: bbox[3],
    });
  }
}

// ---------- 2. 货架打包（动作级：先尝试已存在的页，放不下再开新页） ----------
function tryPlaceWhole(page, jobs) {
  let x = page.x, y = page.y, lineH = page.lineH;
  const spots = [];
  for (const j of jobs) {
    if (x + j.w > PAGE) { y += lineH + PAD; x = 0; lineH = 0; }
    if (y + j.h > PAGE) return null;
    spots.push({ job: j, rect: [x, y, j.w, j.h] });
    x += j.w + PAD;
    lineH = Math.max(lineH, j.h);
  }
  return { x, y, lineH, spots };
}

function newPage() { return { items: [], x: 0, y: 0, lineH: 0 }; }

const pages = [];
const splitActions = [];
// 同一段帧的排序会影响货架利用率；按顺序尝试，取第一个能整段放下的。
const ORDERS = [
  (a, b) => b.h - a.h || b.w - a.w || a.idx - b.idx,
  (a, b) => b.w - a.w || b.h - a.h || a.idx - b.idx,
  (a, b) => b.w * b.h - a.w * a.h || b.h - a.h || a.idx - b.idx,
];
for (const action of ACTION_ORDER) {
  const base = sprites.filter((s) => s.action === action);
  let placed = false;

  // 先尝试放进已有的页（整段）
  for (const ord of ORDERS) {
    const jobs = [...base].sort(ord);
    for (const page of pages) {
      const res = tryPlaceWhole(page, jobs);
      if (!res) continue;
      for (const s of res.spots) { s.job.rect = s.rect; page.items.push(s.job); }
      page.x = res.x; page.y = res.y; page.lineH = res.lineH;
      placed = true;
      break;
    }
    if (placed) break;
  }
  if (placed) continue;

  // 新开一页；三种排序都试一遍，必须整段放得下
  for (const ord of ORDERS) {
    const jobs = [...base].sort(ord);
    const page = newPage();
    const res = tryPlaceWhole(page, jobs);
    if (!res) continue;
    for (const s of res.spots) { s.job.rect = s.rect; page.items.push(s.job); }
    page.x = res.x; page.y = res.y; page.lineH = res.lineH;
    pages.push(page);
    placed = true;
    break;
  }
  if (placed) continue;

  // 兜底：整段实在放不下才切页（本素材不应走到这里；报告会标红）
  splitActions.push(action);
  let rest = [...base].sort(ORDERS[0]);
  while (rest.length) {
    const page = newPage();
    pages.push(page);
    let x = 0, y = 0, lineH = 0, k = 0;
    for (; k < rest.length; k++) {
      const j = rest[k];
      if (x + j.w > PAGE) { y += lineH + PAD; x = 0; lineH = 0; }
      if (y + j.h > PAGE) break;
      j.rect = [x, y, j.w, j.h];
      page.items.push(j);
      x += j.w + PAD;
      lineH = Math.max(lineH, j.h);
    }
    page.x = x; page.y = y; page.lineH = lineH;
    rest = rest.slice(k);
  }
}

// 给页编号；p0 必须含 idle
pages.forEach((p, i) => {
  p.id = 'p' + i; p.index = i;
  p.actions = [...new Set(p.items.map((it) => it.action))];
  p.usedW = Math.max(...p.items.map((it) => it.rect[0] + it.rect[2]));
  p.usedH = Math.max(...p.items.map((it) => it.rect[1] + it.rect[3]));
});
const p0Actions = pages[0].actions;
if (!p0Actions.includes('idle')) throw new Error('页 0 不含 idle：' + p0Actions.join(','));

// 回填 page id 到 sprite
for (const p of pages) for (const it of p.items) it.page = p.id;

// 校验 rect 在页内 + off 还原精度
let maxRestoreDelta = 0;
for (const p of pages) {
  for (const it of p.items) {
    const [x, y, w, h] = it.rect;
    if (x < 0 || y < 0 || x + w > PAGE || y + h > PAGE) throw new Error(`rect 越界 ${it.clip}#${it.idx}`);
    const off = [+(ANCHOR[0] - it.bbox[0]).toFixed(2), +(ANCHOR[1] - it.bbox[1]).toFixed(2)];
    it.off = off;
    const tx = ANCHOR[0] - off[0], ty = ANCHOR[1] - off[1];
    maxRestoreDelta = Math.max(maxRestoreDelta, Math.abs(tx - it.bbox[0]), Math.abs(ty - it.bbox[1]));
  }
}
if (maxRestoreDelta > 0.011) throw new Error('off 还原误差过大：' + maxRestoreDelta);

if (DRY) {
  for (const p of pages) {
    console.log(`[dry] ${p.id} actions=${p.actions.join('+')} sprites=${p.items.length} ` +
      `usedW=${p.usedW} usedH=${p.usedH} util=${(p.items.reduce((a, it) => a + it.rect[2] * it.rect[3], 0) / (PAGE * PAGE) * 100).toFixed(0)}%`);
  }
  console.log(`[dry] pages=${pages.length} splitActions=${splitActions.length ? splitActions.join(',') : 'none'}`);
  process.exit(0);
}

// ---------- 3. 合成页 PNG ----------
const CLIP_RAW_CACHE = new Map();
function clipRaw(name) {
  let b = CLIP_RAW_CACHE.get(name);
  if (b) {
    CLIP_RAW_CACHE.delete(name); CLIP_RAW_CACHE.set(name, b);   // LRU 命中续命
    return b;
  }
  const clip = extract.clips[name];
  b = fs.readFileSync(path.join(OUT, clip.raw));
  CLIP_RAW_CACHE.set(name, b);
  while (CLIP_RAW_CACHE.size > 2) CLIP_RAW_CACHE.delete(CLIP_RAW_CACHE.keys().next().value);
  return b;
}

function composePage(page) {
  const c = createCanvas(PAGE, PAGE);
  for (const it of page.items) {
    const clip = extract.clips[it.clip];
    const raw = clipRaw(it.clip);
    const fb = clip.frameBytes;
    const frame = { w: clip.w, h: clip.h, data: raw.subarray(it.idx * fb, (it.idx + 1) * fb) };
    const [bx, by, bw, bh] = it.bbox;
    const [rx, ry, rw, rh] = it.rect;
    blitRGBA(c, frame, bx, by, bw, bh, rx, ry, rw, rh);
  }
  return c;
}

/**
 * 只改「完全透明」像素的 RGB：先清零（去掉源素材透明区的绿幕色 0,245,1），
 * 再从可见边缘向外扩 DILATE 像素。目的：WebP lossy 的 4:2:0 色度会把绿幕
 * 混进边缘，同时大片绿色色度平面也浪费字节。alpha 与可见像素一律不动。
 */
function dilateTransparent(c, passes) {
  const { w, h, data } = c;
  for (let i = 0; i < w * h; i++) {
    if (data[i * 4 + 3] === 0) { data[i * 4] = 0; data[i * 4 + 1] = 0; data[i * 4 + 2] = 0; }
  }
  if (passes <= 0) return;
  let filled = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) filled[i] = data[i * 4 + 3] > 0 ? 1 : 0;
  const nb = (x, y) => (x >= 0 && x < w && y >= 0 && y < h) ? y * w + x : -1;
  for (let pass = 0; pass < passes; pass++) {
    const next = filled.slice();
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (filled[i]) continue;
        let r = 0, g = 0, b = 0, n = 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const j = nb(x + dx, y + dy);
          if (j < 0 || !filled[j]) continue;
          r += data[j * 4]; g += data[j * 4 + 1]; b += data[j * 4 + 2]; n++;
        }
        if (n) {
          data[i * 4] = Math.round(r / n); data[i * 4 + 1] = Math.round(g / n); data[i * 4 + 2] = Math.round(b / n);
          next[i] = 1;
        }
      }
    }
    filled = next;
  }
}

fs.rmSync(path.join(OUT, 'pages'), { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, 'pages'), { recursive: true });
for (const v of Object.keys(VARIANTS)) fs.mkdirSync(path.join(OUT, 'pages', v), { recursive: true });

const pageMeta = [];
for (const page of pages) {
  const c = composePage(page);
  const png = encodePng(c.data, c.w, c.h);
  const pngFile = path.join(OUT, 'pages', `page-${page.index}.png`);
  fs.writeFileSync(pngFile, png);

  // lossy 用「透明区外扩」版本；lossless 用原图
  const lossy = createCanvas(c.w, c.h);
  c.data.copy(lossy.data);
  dilateTransparent(lossy, DILATE);
  const lossyPng = encodePng(lossy.data, lossy.w, lossy.h);
  const lossyPngFile = path.join(OUT, 'pages', `page-${page.index}-lossy-src.png`);
  fs.writeFileSync(lossyPngFile, lossyPng);

  const variants = {};
  for (const [name, v] of Object.entries(VARIANTS)) {
    const srcPng = name === 'lossless' ? pngFile : lossyPngFile;
    const outFile = path.join(OUT, 'pages', name, `page-${page.index}.webp`);
    const args = ['-y', '-i', srcPng, '-c:v', 'libwebp', '-lossless', String(v.lossless),
      '-quality', String(v.quality)];
    if (v.compressionLevel != null) args.push('-compression_level', String(v.compressionLevel));
    args.push('-pix_fmt', v.pix, outFile);
    // 本会话沙箱禁止子进程走管道 stdio（EPERM），所以只用 ignore + 文件校验。
    const r = spawnSync(FFMPEG, args, { stdio: 'ignore' });
    if (r.status !== 0 || !fs.existsSync(outFile) || fs.statSync(outFile).size === 0) {
      throw new Error(`WebP 编码失败 ${name} page ${page.index}（status=${r.status}, err=${r.error?.code || ''}）`);
    }
    variants[name] = { file: path.relative(OUT, outFile).replace(/\\/g, '/'), bytes: fs.statSync(outFile).size };
  }

  const util = +page.items.reduce((a, it) => a + it.rect[2] * it.rect[3], 0) / (PAGE * PAGE);
  pageMeta.push({
    id: page.id, w: PAGE, h: PAGE,
    usedW: page.usedW, usedH: page.usedH,
    actions: page.actions,
    sprites: page.items.length,
    util: +util.toFixed(3),
    png: path.relative(OUT, pngFile).replace(/\\/g, '/'),
    pngBytes: png.length,
    variants,
  });
  console.log(`[atlas] ${page.id} actions=${page.actions.join('+')} sprites=${page.items.length} util=${(util * 100).toFixed(0)}% ` +
    Object.entries(variants).map(([k, x]) => `${k}=${(x.bytes / 1024).toFixed(0)}KB`).join(' '));
}

// ---------- 4. 实测 yuva444p 是否可用（要求里写「优先」，要给出证据） ----------
// 注意：ffmpeg 对不支持的 pix_fmt 会**静默协商**到支持格式并返回 0，所以不能只看 status。
// 判据：同一张图分别用 yuva444p / yuva420p 编码，若输出字节完全相同 => 实际落到了 4:2:0。
const yuvaProbe = { requested: 'yuva444p', supported: false, note: '' };
{
  const tiny = createCanvas(8, 8, [10, 20, 30, 128]);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    const o = (y * 8 + x) * 4;
    tiny.data[o] = (x * 37) & 255; tiny.data[o + 1] = (y * 41) & 255; tiny.data[o + 2] = (x * y * 13) & 255;
  }
  const tinyPng = path.join(OUT, 'pages', '.yuva-probe.png');
  fs.writeFileSync(tinyPng, encodePng(tiny.data, 8, 8));
  const f444 = path.join(OUT, 'pages', '.yuva444p-probe.webp');
  const f420 = path.join(OUT, 'pages', '.yuva420p-probe.webp');
  const enc = (pix, out) => spawnSync(FFMPEG, ['-y', '-i', tinyPng, '-c:v', 'libwebp', '-lossless', '0',
    '-quality', '90', '-pix_fmt', pix, out], { stdio: 'ignore' });
  const r444 = enc('yuva444p', f444);
  const r420 = enc('yuva420p', f420);
  const ok444 = r444.status === 0 && fs.existsSync(f444);
  const ok420 = r420.status === 0 && fs.existsSync(f420);
  const same = ok444 && ok420 && fs.statSync(f444).size === fs.statSync(f420).size
    && fs.readFileSync(f444).equals(fs.readFileSync(f420));
  yuvaProbe.supported = ok444 && ok420 && !same;
  yuvaProbe.sameAs420Output = !!same;
  yuvaProbe.note = yuvaProbe.supported
    ? 'yuva444p 输出与 yuva420p 不同，按 4:4:4 生效'
    : `ffmpeg 返回 ${r444.status}，但输出与 yuva420p ${same ? '逐字节相同' : '不同'}；` +
      'libwebp 的 Supported pixel formats 只有 bgra/yuv420p/yuva420p，判定实际为 4:2:0 回退';
  for (const f of [tinyPng, f444, f420]) fs.rmSync(f, { force: true });
  console.log(`[atlas] yuva444p supported=${yuvaProbe.supported} sameAs420=${yuvaProbe.sameAs420Output}`);
}

// ---------- 5. 解码 WebP → PSNR / 绿边 / alpha ----------
function decodeWebp(file, tmp) {
  const r = spawnSync(FFMPEG, ['-y', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'rgba', tmp], { stdio: 'ignore' });
  if (r.status !== 0) throw new Error('WebP 解码失败：' + file);
  return fs.readFileSync(tmp);
}

function frameSlice(raw, clip, idx) {
  const fb = clip.frameBytes;
  return raw.subarray(idx * fb, (idx + 1) * fb);
}

/** dx/dy 位移下的比较（对齐用）。返回 mse/counts。 */
function compare(srcFrame, clip, bbox, decPage, rect, dx = 0, dy = 0) {
  const [bx, by, bw, bh] = bbox;
  const [rx, ry] = rect;
  const sw = clip.w;
  let sumSq = 0, counted = 0;
  let greenSrc = 0, greenDec = 0;
  let alphaDrop = 0, alphaAdd = 0, alphaAbs = 0;
  const y0 = Math.max(0, -dy), y1 = Math.min(bh, bh - dy);
  const x0 = Math.max(0, -dx), x1 = Math.min(bw, bw - dx);
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const so = ((by + y) * sw + (bx + x)) * 4;
      const uo = ((ry + y + dy) * decPage.w + (rx + x + dx)) * 4;
      const sa = srcFrame[so + 3], da = decPage.data[uo + 3];
      if (sa === 0 && da === 0) continue;
      counted++;
      const dr = srcFrame[so] - decPage.data[uo];
      const dg = srcFrame[so + 1] - decPage.data[uo + 1];
      const db = srcFrame[so + 2] - decPage.data[uo + 2];
      const daa = sa - da;
      sumSq += dr * dr + dg * dg + db * db + daa * daa;
      alphaAbs += Math.abs(daa);
      if (sa >= 16 && da < 16) alphaDrop++;
      if (sa < 16 && da >= 16) alphaAdd++;
      if (sa >= 16) {
        const g = srcFrame[so + 1] - Math.max(srcFrame[so], srcFrame[so + 2]);
        if (g > 20) greenSrc++;
      }
      if (da >= 16) {
        const g = decPage.data[uo + 1] - Math.max(decPage.data[uo], decPage.data[uo + 2]);
        if (g > 20) greenDec++;
      }
    }
  }
  return {
    mse: counted ? sumSq / (counted * 4) : 0,
    counted, greenSrc, greenDec, alphaDrop, alphaAdd,
    alphaMeanAbs: counted ? +(alphaAbs / counted).toFixed(3) : 0,
  };
}

function bestAligned(srcFrame, clip, bbox, decPage, rect, R = 2) {
  let best = { mse: Infinity, dx: 0, dy: 0 };
  for (let dy = -R; dy <= R; dy++) {
    for (let dx = -R; dx <= R; dx++) {
      const m = compare(srcFrame, clip, bbox, decPage, rect, dx, dy).mse;
      if (m < best.mse) best = { mse: m, dx, dy };
    }
  }
  return best;
}

const psnrOf = (mse) => mse === 0 ? null : +(10 * Math.log10((255 * 255) / mse)).toFixed(2);

// 抽样帧（每动作 8 帧）做 ±2px 对齐
const sampleSet = new Map();
for (const action of ACTION_ORDER) {
  const a = windows.actions[action];
  const picks = new Set();
  for (let k = 0; k < 8; k++) picks.add(a.start + Math.round((k * (a.len - 1)) / 7));
  sampleSet.set(action, picks);
}

const tmpDec = path.join(OUT, '.tmp-dec.rgba');
const metrics = {
  generatedAt: new Date().toISOString(),
  params: {
    page: PAGE, pad: PAD, fps: extract.fps, anchor: ANCHOR,
    scale: 1, dilateTransparentRgbPasses: DILATE,
    metric: 'PSNR over RGBA; both-alpha-0 skipped; aligned = best integer shift in ±2px',
  },
  yuva444p: yuvaProbe,
  pages: pageMeta,
  variants: {},
};
let restoreMax = 0;

for (const variant of Object.keys(VARIANTS)) {
  const perAction = {};
  for (const action of ACTION_ORDER) {
    perAction[action] = {
      frames: 0, psnrRaw: [], psnrAligned: [], shifts: [], greenSrc: 0, greenDec: 0,
      alphaDrop: 0, alphaAdd: 0, alphaMeanAbsSum: 0,
    };
  }
  const pageAlpha = [];
  for (const page of pages) {
    const meta = pageMeta[page.index];
    const v = meta.variants[variant];
    const decData = decodeWebp(path.join(OUT, v.file), tmpDec);
    const decPage = { w: PAGE, h: PAGE, data: decData };

    // 解码 alpha 直方图（确认 alpha 没被静默丢掉）
    let a0 = 0, semi = 0, opaque = 0;
    for (let i = 3; i < decData.length; i += 4) {
      const a = decData[i];
      if (a === 0) a0++; else if (a === 255) opaque++; else semi++;
    }
    pageAlpha.push({ id: page.id, a0, semi, opaque });

    for (const it of page.items) {
      const clip = extract.clips[it.clip];
      const raw = clipRaw(it.clip);
      const src = frameSlice(raw, clip, it.idx);
      const c = compare(src, clip, it.bbox, decPage, it.rect);
      const acc = perAction[it.action];
      acc.frames++;
      acc.psnrRaw.push(psnrOf(c.mse));
      acc.greenSrc += c.greenSrc;
      acc.greenDec += c.greenDec;
      acc.alphaDrop += c.alphaDrop;
      acc.alphaAdd += c.alphaAdd;
      acc.alphaMeanAbsSum += c.alphaMeanAbs;
      const tx = ANCHOR[0] - it.off[0], ty = ANCHOR[1] - it.off[1];
      restoreMax = Math.max(restoreMax, Math.abs(tx - it.bbox[0]), Math.abs(ty - it.bbox[1]));
      if (sampleSet.get(it.action).has(it.idx)) {
        const al = bestAligned(src, clip, it.bbox, decPage, it.rect);
        acc.psnrAligned.push(psnrOf(al.mse));
        acc.shifts.push([al.dx, al.dy]);
      }
    }
  }

  const actionOut = {};
  for (const action of ACTION_ORDER) {
    const a = perAction[action];
    const rawP = a.psnrRaw.filter((v) => v !== null);
    const alP = a.psnrAligned.filter((v) => v !== null);
    const mean = (arr) => arr.length ? +(arr.reduce((s, x) => s + x, 0) / arr.length).toFixed(2) : null;
    actionOut[action] = {
      frames: a.frames,
      psnrRawMean: mean(rawP),
      psnrRawMin: rawP.length ? Math.min(...rawP) : null,
      psnrAlignedMean: mean(alP),
      psnrAlignedMin: alP.length ? Math.min(...alP) : null,
      sampleFrames: alP.length,
      maxShift: a.shifts.length ? Math.max(...a.shifts.map(([x, y]) => Math.max(Math.abs(x), Math.abs(y)))) : 0,
      greenVisibleSource: a.greenSrc,
      greenVisibleDecoded: a.greenDec,
      alphaDropPixels: a.alphaDrop,
      alphaAddPixels: a.alphaAdd,
      alphaMeanAbs: +(a.alphaMeanAbsSum / a.frames).toFixed(3),
      losslessExact: a.psnrRaw.every((v) => v === null),
    };
  }
  const totalBytes = pageMeta.reduce((s, p) => s + p.variants[variant].bytes, 0);
  const firstPageBytes = pageMeta[0].variants[variant].bytes;
  metrics.variants[variant] = {
    totalBytes,
    totalMiB: +(totalBytes / 1024 / 1024).toFixed(2),
    firstPageBytes,
    psnr: actionOut,
    pageAlpha,
  };
  const worst = Math.min(...ACTION_ORDER.map((k) => actionOut[k].psnrAlignedMean ?? 99));
  console.log(`[atlas] ${variant}: total=${(totalBytes / 1024 / 1024).toFixed(2)}MiB first=${(firstPageBytes / 1024).toFixed(0)}KB ` +
    `worstAlignedPSNR=${worst}dB`);
}

metrics.restoreMaxDeltaPx = +restoreMax.toFixed(4);
fs.rmSync(tmpDec, { force: true });   // 16.8MB 的解码临时文件，不留在产物目录
metrics.splitActions = splitActions;   // 空数组 = 每个动作都完整落在一页
if (splitActions.length) console.warn('[atlas] 警告：以下动作跨页了 ' + splitActions.join(','));
metrics.sourceWebmBytes = Object.fromEntries(Object.entries(extract.clips).map(([k, v]) => [k, v.srcBytes]));

// ---------- 6. atlas.json / actions.json ----------
const atlas = {
  version: 1,
  character: 'sharkpig',
  sourceSize: [extract.sourceSize[0], extract.sourceSize[1]],
  anchor: ANCHOR,
  pages: pageMeta.map((p) => ({ id: p.id, image: `atlas-${p.id.slice(1)}.webp`, w: p.w, h: p.h })),
  actions: {},
};
for (const action of ACTION_ORDER) {
  const a = windows.actions[action];
  const frames = sprites.filter((s) => s.action === action)
    .sort((x, y) => x.idx - y.idx)
    .map((s) => ({ page: s.page, rect: s.rect, off: s.off }));
  if (frames.length !== a.len) throw new Error(`${action} 帧数不一致 ${frames.length} vs ${a.len}`);
  atlas.actions[action] = { fps: 24, loop: a.loop, frames };
}

// 主候选复制成 atlas-N.webp（atlas.json 里 image 指向这里）
for (const p of pageMeta) {
  const src = path.join(OUT, p.variants[PRIMARY].file);
  const dst = path.join(OUT, `atlas-${p.id.slice(1)}.webp`);
  fs.copyFileSync(src, dst);
}

const actionsJson = {
  version: 1,
  generatedAt: new Date().toISOString(),
  note: '人可编辑的窗口清单。改 start/len 后重跑 run-all.mjs；loop=cycle 正放循环，pingpong 正放再倒放。' +
    'seamMse = 首帧 vs 末帧之后一帧的 MSE；avgFrameDiff = 窗口内相邻帧 MSE 均值；ratio = seam/avg。',
  fps: extract.fps,
  anchor: ANCHOR,
  windowParams: windows.params,
  actions: ACTION_ORDER.map((action) => {
    const a = windows.actions[action];
    return {
      action,
      source: a.clip,
      start: a.start, len: a.len, end: a.end,
      loop: a.loop,
      seamMse: a.seamMse,
      avgFrameDiff: a.avgFrameDiff,
      ratio: a.ratio,
      clipMedianPairMse: a.clipMedianPairMse,
      windowMotionVsMedian: a.windowMotionVsMedian,
      selection: a.selection,
    };
  }),
  walkCandidates: windows.walk.comparisons
    .map((c) => ({ ...c, chosen: c.clip === windows.actions.walk.clip }))
    .sort((a, b) => (b.chosen ? 1 : 0) - (a.chosen ? 1 : 0) || a.ratio - b.ratio),
  walkChosen: windows.actions.walk.clip,
  primaryVariant: PRIMARY,
};

fs.writeFileSync(path.join(OUT, 'atlas.json'), JSON.stringify(atlas, null, 1), 'utf8');
fs.writeFileSync(path.join(OUT, 'actions.json'), JSON.stringify(actionsJson, null, 1), 'utf8');
fs.writeFileSync(path.join(OUT, 'metrics.json'), JSON.stringify(metrics, null, 1), 'utf8');
console.log(`[atlas] 写入 atlas.json / actions.json / metrics.json（primary=${PRIMARY}）`);
console.log(`[atlas] pages=${pages.length} restoreMaxDelta=${metrics.restoreMaxDeltaPx}px`);
