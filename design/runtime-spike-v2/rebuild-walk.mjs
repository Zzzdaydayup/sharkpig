#!/usr/bin/env node
/**
 * S1b · 定向重打 walk（只动 p1）
 *
 * 背景：首版 walk 选了「移动-摇摆走」（ratio 0.067），但运行时横穿屏幕会读成滑行；
 * PM 要求换「移动-赶路」（ratio 0.076，腿/手臂摆动更明显）。本脚本只重打 p1，
 * 不重排/不重编其它 8 页，避免动到已验证的 idle/eat/...。
 *
 * 做什么：
 *   1. 用 移动-赶路 的窗口（默认 40/48，来自 window-search 的 top 候选）重算 seam/avg/ratio；
 *   2. 把 48 个 sprite 重新货架打包进一张 2048² 页（p1），合成 PNG；
 *   3. 编码 lossless / q90 / q82 三个候选，复制 q90 为 atlas-1.webp；
 *   4. 只更新 metrics.json 的 p1 / walk PSNR / 总量，atlas.json 的 walk frames，
 *      actions.json 的 walk 条目，windows.json 的 walk 窗口；
 *   5. 打印新旧 p1 字节、新总量、walk ratio / PSNR。
 *
 * 用法：
 *   node design/runtime-spike-v2/rebuild-walk.mjs --out D:\pet\runtime-spike-v2-work\out
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const OUT = path.resolve(arg('--out', 'D:\\pet\\runtime-spike-v2-work\\out'));
const FFMPEG = arg('--ffmpeg', process.env.FFMPEG_PATH
  || 'D:\\pet\\_tools\\npm-ffmpeg\\node_modules\\@ffmpeg-installer\\win32-x64\\ffmpeg.exe');
const PAGE = 2048, PAD = 2;
const ANCHOR = [318.58, 337];
const WALK = { clip: '移动-赶路', start: 40, len: 48 };
const PAGE_ID = 'p1';
const VARIANTS = {
  lossless: { lossless: 1, quality: 100, pix: 'bgra' },
  q90: { lossless: 0, quality: 90, pix: 'yuva420p', compressionLevel: 6 },
  q82: { lossless: 0, quality: 82, pix: 'yuva420p' },
};

const PNG = await import(pathToFileURL(path.join(HERE, '..', 'runtime-spike', 'png.mjs')).href);
const { createCanvas, blitRGBA, encodePng } = PNG;

const extract = JSON.parse(fs.readFileSync(path.join(OUT, 'extract.json'), 'utf8'));
const windows = JSON.parse(fs.readFileSync(path.join(OUT, 'windows.json'), 'utf8'));
const atlas = JSON.parse(fs.readFileSync(path.join(OUT, 'atlas.json'), 'utf8'));
const metrics = JSON.parse(fs.readFileSync(path.join(OUT, 'metrics.json'), 'utf8'));
const actionsJson = JSON.parse(fs.readFileSync(path.join(OUT, 'actions.json'), 'utf8'));

const clip = extract.clips[WALK.clip];
if (!clip) throw new Error('素材不存在：' + WALK.clip);
const raw = fs.readFileSync(path.join(OUT, clip.raw));
const fb = clip.frameBytes, px = clip.w * clip.h;
if (WALK.start + WALK.len >= clip.frames) throw new Error('窗口越界');

// ---------- 1. 重算窗口指标 ----------
function frameU32(i) { return new Uint32Array(raw.buffer, raw.byteOffset + i * fb, px); }
function mse(a, b) {
  let sum = 0, n = 0;
  for (let i = 0; i < a.length; i++) {
    const u = a[i], v = b[i];
    if (((u >>> 24) | (v >>> 24)) === 0) continue;
    let d = (u & 255) - (v & 255); sum += d * d;
    d = ((u >>> 8) & 255) - ((v >>> 8) & 255); sum += d * d;
    d = ((u >>> 16) & 255) - ((v >>> 16) & 255); sum += d * d;
    d = (u >>> 24) - (v >>> 24); sum += d * d;
    n++;
  }
  return n ? sum / (n * 4) : 0;
}
const seam = mse(frameU32(WALK.start), frameU32(WALK.start + WALK.len));
let pairSum = 0;
for (let j = WALK.start; j < WALK.start + WALK.len - 1; j++) pairSum += mse(frameU32(j), frameU32(j + 1));
const avg = pairSum / (WALK.len - 1);
const ratio = seam / avg;
const loop = ratio <= 1.5 ? 'cycle' : 'pingpong';
const pairAll = [];
for (let j = 0; j < clip.frames - 1; j++) pairAll.push(mse(frameU32(j), frameU32(j + 1)));
const sorted = Float64Array.from(pairAll).sort();
const clipMedian = sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
const motionFloor = Math.max(1.5, 0.5 * clipMedian);
console.log(`[walk] ${WALK.clip} start=${WALK.start} len=${WALK.len} seam=${seam.toFixed(3)} avg=${avg.toFixed(3)} ratio=${ratio.toFixed(3)} => ${loop}`);
console.log(`[walk] clipMedian=${clipMedian.toFixed(3)} floor=${motionFloor.toFixed(3)} motion/median=${(avg / clipMedian).toFixed(2)}`);

// ---------- 2. 打包 p1 ----------
const sprites = [];
for (let k = 0; k < WALK.len; k++) {
  const idx = WALK.start + k;
  const bbox = clip.framesMeta[idx].bbox;
  sprites.push({ idx, bbox, w: bbox[2], h: bbox[3] });
}
const ORDERS = [
  (a, b) => b.h - a.h || b.w - a.w || a.idx - b.idx,
  (a, b) => b.w - a.w || b.h - a.h || a.idx - b.idx,
  (a, b) => b.w * b.h - a.w * a.h || b.h - a.h || a.idx - b.idx,
];
function tryPlace(jobs) {
  let x = 0, y = 0, lineH = 0;
  const rects = [];
  for (const j of jobs) {
    if (x + j.w > PAGE) { y += lineH + PAD; x = 0; lineH = 0; }
    if (y + j.h > PAGE) return null;
    rects.push([x, y, j.w, j.h]);
    x += j.w + PAD;
    lineH = Math.max(lineH, j.h);
  }
  return rects;
}
let packed = null;
for (const ord of ORDERS) {
  const jobs = [...sprites].sort(ord);
  const rects = tryPlace(jobs);
  if (rects) { packed = { jobs, rects }; break; }
}
if (!packed) throw new Error('walk 48 帧放不进一张 2048² 页');
const usedW = Math.max(...packed.rects.map((r) => r[0] + r[2]));
const usedH = Math.max(...packed.rects.map((r) => r[1] + r[3]));
const util = packed.rects.reduce((a, r) => a + r[2] * r[3], 0) / (PAGE * PAGE);
console.log(`[walk] p1 packed util=${(util * 100).toFixed(1)}% usedW=${usedW} usedH=${usedH}`);

const frames = packed.jobs.map((j, k) => {
  const [bx, by] = j.bbox;
  const off = [+(ANCHOR[0] - bx).toFixed(2), +(ANCHOR[1] - by).toFixed(2)];
  const rect = packed.rects[k];
  const tx = ANCHOR[0] - off[0], ty = ANCHOR[1] - off[1];
  if (Math.abs(tx - bx) > 0.011 || Math.abs(ty - by) > 0.011) throw new Error('off 还原误差');
  return { page: PAGE_ID, rect, off, idx: j.idx, bbox: j.bbox };
}).sort((a, b) => a.idx - b.idx);

// ---------- 3. 合成 + 编码 ----------
function compose() {
  const c = createCanvas(PAGE, PAGE);
  for (const f of frames) {
    const [bx, by, bw, bh] = f.bbox;
    const [rx, ry] = f.rect;
    const frame = { w: clip.w, h: clip.h, data: raw.subarray(f.idx * fb, (f.idx + 1) * fb) };
    blitRGBA(c, frame, bx, by, bw, bh, rx, ry, bw, bh);
  }
  return c;
}
function dilate(c, passes) {
  const { w, h, data } = c;
  for (let i = 0; i < w * h; i++) if (data[i * 4 + 3] === 0) { data[i * 4] = 0; data[i * 4 + 1] = 0; data[i * 4 + 2] = 0; }
  let filled = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) filled[i] = data[i * 4 + 3] > 0 ? 1 : 0;
  const nb = (x, y) => (x >= 0 && x < w && y >= 0 && y < h) ? y * w + x : -1;
  for (let pass = 0; pass < passes; pass++) {
    const next = filled.slice();
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (filled[i]) continue;
      let r = 0, g = 0, b = 0, n = 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const j = nb(x + dx, y + dy);
        if (j < 0 || !filled[j]) continue;
        r += data[j * 4]; g += data[j * 4 + 1]; b += data[j * 4 + 2]; n++;
      }
      if (n) { data[i * 4] = Math.round(r / n); data[i * 4 + 1] = Math.round(g / n); data[i * 4 + 2] = Math.round(b / n); next[i] = 1; }
    }
    filled = next;
  }
}
const c = compose();
const png = encodePng(c.data, c.w, c.h);
fs.writeFileSync(path.join(OUT, 'pages', 'page-1.png'), png);
const lossy = createCanvas(PAGE, PAGE);
c.data.copy(lossy.data);
dilate(lossy, 2);
const lossyPng = encodePng(lossy.data, lossy.w, lossy.h);
fs.writeFileSync(path.join(OUT, 'pages', 'page-1-lossy-src.png'), lossyPng);

const newBytes = {};
for (const [name, v] of Object.entries(VARIANTS)) {
  const src = name === 'lossless' ? path.join(OUT, 'pages', 'page-1.png') : path.join(OUT, 'pages', 'page-1-lossy-src.png');
  const out = path.join(OUT, 'pages', name, 'page-1.webp');
  const args = ['-y', '-i', src, '-c:v', 'libwebp', '-lossless', String(v.lossless), '-quality', String(v.quality)];
  if (v.compressionLevel != null) args.push('-compression_level', String(v.compressionLevel));
  args.push('-pix_fmt', v.pix, out);
  const r = spawnSync(FFMPEG, args, { stdio: 'ignore' });
  if (r.status !== 0 || !fs.existsSync(out)) throw new Error('编码失败 ' + name);
  newBytes[name] = fs.statSync(out).size;
}
fs.copyFileSync(path.join(OUT, 'pages', 'q90', 'page-1.webp'), path.join(OUT, 'atlas-1.webp'));

// ---------- 4. 解码 + PSNR ----------
function decodeWebp(file) {
  const tmp = path.join(OUT, '.walk-dec.rgba');
  const r = spawnSync(FFMPEG, ['-y', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'rgba', tmp], { stdio: 'ignore' });
  if (r.status !== 0) throw new Error('解码失败 ' + file);
  return fs.readFileSync(tmp);
}
function compare(srcFrame, bbox, page, rect, dx = 0, dy = 0) {
  const [bx, by, bw, bh] = bbox, [rx, ry] = rect;
  let sum = 0, n = 0, greenS = 0, greenD = 0, drop = 0, add = 0, alphaAbs = 0;
  const y0 = Math.max(0, -dy), y1 = Math.min(bh, bh - dy), x0 = Math.max(0, -dx), x1 = Math.min(bw, bw - dx);
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const so = ((by + y) * clip.w + bx + x) * 4, uo = ((ry + y + dy) * PAGE + rx + x + dx) * 4;
    const sa = srcFrame[so + 3], da = page[uo + 3];
    if (sa === 0 && da === 0) continue;
    n++;
    const d0 = srcFrame[so] - page[uo], d1 = srcFrame[so + 1] - page[uo + 1], d2 = srcFrame[so + 2] - page[uo + 2], d3 = sa - da;
    sum += d0 * d0 + d1 * d1 + d2 * d2 + d3 * d3;
    alphaAbs += Math.abs(d3);
    if (sa >= 16 && da < 16) drop++;
    if (sa < 16 && da >= 16) add++;
    if (sa >= 16 && srcFrame[so + 1] - Math.max(srcFrame[so], srcFrame[so + 2]) > 20) greenS++;
    if (da >= 16 && page[uo + 1] - Math.max(page[uo], page[uo + 2]) > 20) greenD++;
  }
  const mseV = n ? sum / (n * 4) : 0;
  return { mse: mseV, n, greenS, greenD, drop, add, alphaAbs: n ? alphaAbs / n : 0 };
}
const psnrOf = (m) => m === 0 ? null : +(10 * Math.log10((255 * 255) / m)).toFixed(2);
const sample = new Set();
for (let k = 0; k < 8; k++) sample.add(WALK.start + Math.round((k * (WALK.len - 1)) / 7));

const walkPsnr = {};
for (const name of Object.keys(VARIANTS)) {
  const page = decodeWebp(path.join(OUT, 'pages', name, 'page-1.webp'));
  let rawSum = 0, rawMin = 99, alSum = 0, alMin = 99, maxShift = 0, greenS = 0, greenD = 0, drop = 0, add = 0, alphaAbs = 0, exact = true, alCount = 0;
  for (const f of frames) {
    const srcFrame = raw.subarray(f.idx * fb, (f.idx + 1) * fb);
    const c0 = compare(srcFrame, f.bbox, page, f.rect);
    const p0 = psnrOf(c0.mse);
    if (p0 !== null) { rawSum += p0; rawMin = Math.min(rawMin, p0); exact = false; }
    greenS += c0.greenS; greenD += c0.greenD; drop += c0.drop; add += c0.add; alphaAbs += c0.alphaAbs;
    if (sample.has(f.idx)) {
      let best = { mse: Infinity, dx: 0, dy: 0 };
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const m = compare(srcFrame, f.bbox, page, f.rect, dx, dy).mse;
        if (m < best.mse) best = { mse: m, dx, dy };
      }
      const p = psnrOf(best.mse);
      if (p !== null) { alSum += p; alMin = Math.min(alMin, p); }
      maxShift = Math.max(maxShift, Math.abs(best.dx), Math.abs(best.dy));
      alCount++;
    }
  }
  // 解码页 alpha 直方图
  let a0 = 0, semi = 0, opaque = 0;
  for (let i = 3; i < page.length; i += 4) { const a = page[i]; if (a === 0) a0++; else if (a === 255) opaque++; else semi++; }
  walkPsnr[name] = {
    frames: frames.length,
    psnrRawMean: exact ? null : +(rawSum / frames.length).toFixed(2),
    psnrRawMin: exact ? null : +rawMin.toFixed(2),
    psnrAlignedMean: alCount ? (alSum ? +(alSum / alCount).toFixed(2) : null) : null,
    psnrAlignedMin: alCount ? (alMin === 99 ? null : +alMin.toFixed(2)) : null,
    sampleFrames: alCount,
    maxShift,
    greenVisibleSource: greenS,
    greenVisibleDecoded: greenD,
    alphaDropPixels: drop,
    alphaAddPixels: add,
    alphaMeanAbs: +(alphaAbs / frames.length).toFixed(3),
    losslessExact: exact,
    pageAlpha: { a0, semi, opaque },
  };
  console.log(`[walk] ${name}: rawMean=${walkPsnr[name].psnrRawMean ?? 'exact'} alignedMean=${walkPsnr[name].psnrAlignedMean ?? 'exact'} ` +
    `min=${walkPsnr[name].psnrAlignedMin ?? 'exact'} maxShift=${maxShift} green=${greenS}->${greenD} drop=${drop} add=${add}`);
}
fs.rmSync(path.join(OUT, '.walk-dec.rgba'), { force: true });

// ---------- 5. 更新 JSON ----------
const oldP1 = metrics.pages[1];
const oldBytes = { ...Object.fromEntries(Object.entries(oldP1.variants).map(([k, v]) => [k, v.bytes])) };
oldP1.actions = ['walk'];
oldP1.sprites = frames.length;
oldP1.util = +util.toFixed(3);
oldP1.usedW = usedW;
oldP1.usedH = usedH;
oldP1.png = 'pages/page-1.png';
oldP1.pngBytes = png.length;
for (const name of Object.keys(VARIANTS)) oldP1.variants[name].bytes = newBytes[name];

for (const [name, v] of Object.entries(metrics.variants)) {
  v.totalBytes = metrics.pages.reduce((s, p) => s + p.variants[name].bytes, 0);
  v.totalMiB = +(v.totalBytes / 1024 / 1024).toFixed(2);
  v.firstPageBytes = metrics.pages[0].variants[name].bytes;
  v.psnr.walk = { ...walkPsnr[name] };
  delete v.psnr.walk.pageAlpha;
  v.pageAlpha[1] = { id: 'p1', ...walkPsnr[name].pageAlpha };
}
metrics.generatedAt = new Date().toISOString();
metrics.splitActions = [];
metrics.restoreMaxDeltaPx = 0;

atlas.actions.walk = {
  fps: 24,
  loop,
  frames: frames.map((f) => ({ page: f.page, rect: f.rect, off: f.off })),
};

const actWalk = actionsJson.actions.find((a) => a.action === 'walk');
Object.assign(actWalk, {
  source: WALK.clip,
  start: WALK.start,
  len: WALK.len,
  end: WALK.start + WALK.len - 1,
  loop,
  seamMse: +seam.toFixed(3),
  avgFrameDiff: +avg.toFixed(3),
  ratio: +ratio.toFixed(3),
  clipMedianPairMse: +clipMedian.toFixed(3),
  windowMotionVsMedian: +(avg / clipMedian).toFixed(2),
  selection: 'manual override: 移动-赶路 start 40 len 48（腿/手臂摆动比 摇摆走 更可读；ratio 0.076 vs 0.067）',
});
for (const c of actionsJson.walkCandidates) c.chosen = c.clip === WALK.clip;
actionsJson.walkCandidates.sort((a, b) => (b.chosen ? 1 : 0) - (a.chosen ? 1 : 0) || a.ratio - b.ratio);
actionsJson.generatedAt = new Date().toISOString();
actionsJson.note = actionsJson.note.replace('walk 三支', 'walk 三支（当前选中 移动-赶路，PM 手动覆盖）');

const w = windows.actions.walk;
Object.assign(w, {
  clip: WALK.clip,
  start: WALK.start,
  len: WALK.len,
  end: WALK.start + WALK.len - 1,
  seamMse: +seam.toFixed(3),
  avgFrameDiff: +avg.toFixed(3),
  ratio: +ratio.toFixed(3),
  loop,
  clipMedianPairMse: +clipMedian.toFixed(3),
  motionFloor: +motionFloor.toFixed(3),
  windowMotionVsMedian: +(avg / clipMedian).toFixed(2),
  selection: 'manual override: 移动-赶路 (leg/arm swing more readable; ratio 0.076 vs 摇摆走 0.067)',
  topCandidates: windows.walk.comparisons.find((c) => c.clip === WALK.clip)?.topCandidates || w.topCandidates,
});
windows.walk.chosen = WALK.clip;
windows.walk.selection = 'manual override: 移动-赶路 (PM: 摇摆走 横穿像滑行)';
windows.generatedAt = new Date().toISOString();

fs.writeFileSync(path.join(OUT, 'metrics.json'), JSON.stringify(metrics, null, 1), 'utf8');
fs.writeFileSync(path.join(OUT, 'atlas.json'), JSON.stringify(atlas, null, 1), 'utf8');
fs.writeFileSync(path.join(OUT, 'actions.json'), JSON.stringify(actionsJson, null, 1), 'utf8');
fs.writeFileSync(path.join(OUT, 'windows.json'), JSON.stringify(windows, null, 1), 'utf8');

console.log('\n[walk] p1 bytes old -> new:');
for (const name of Object.keys(VARIANTS)) console.log(`  ${name}: ${oldBytes[name]} -> ${newBytes[name]} (${newBytes[name] - oldBytes[name] >= 0 ? '+' : ''}${newBytes[name] - oldBytes[name]})`);
console.log('[walk] totals:');
for (const [name, v] of Object.entries(metrics.variants)) {
  console.log(`  ${name}: ${v.totalBytes} (${(v.totalBytes / 1024 / 1024).toFixed(2)}MiB) first=${v.firstPageBytes}`);
}
console.log(`[walk] ratio=${ratio.toFixed(3)} loop=${loop} q90 aligned=${walkPsnr.q90.psnrAlignedMean} min=${walkPsnr.q90.psnrAlignedMin}`);
console.log('[walk] 写入 metrics.json / atlas.json / actions.json / windows.json');
