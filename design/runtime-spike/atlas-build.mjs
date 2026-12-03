#!/usr/bin/env node
/**
 * 图集构建：裁切（按 alpha 包围盒）→ 货架打包 → 合成图集 → PNG/WebP。
 *
 * 两个变体，回答两个不同的问题：
 *   native  —— 24fps / 原尺寸 / 多页：**保真上限**要花多少页、多少字节？
 *   compact —— 12fps / 缩放 / 单页 2048×2048：**能不能塞进一页**，代价是多少 PSNR？
 *
 * 锚点三段统一：都在同一张 640×360 源画布坐标系里取「脚底中心」，图集里存
 * 每帧相对锚点的偏移 off，运行时用同一个世界坐标 anchor 画所有动作 → 动作切换不跳。
 *
 * 用法：
 *   node design/runtime-spike/atlas-build.mjs --out <目录> [--variants native,compact]
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createCanvas, blitRGBA, encodePng } from './png.mjs';
import { HERE } from './lib.mjs';

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const OUT = path.resolve(arg('--out', path.join(HERE, 'out')));
const VARIANTS = (arg('--variants', 'native,compact')).split(',').map((s) => s.trim()).filter(Boolean);
const FFMPEG = arg('--ffmpeg', process.env.FFMPEG_PATH
  || 'D:\\pet\\_tools\\npm-ffmpeg\\node_modules\\@ffmpeg-installer\\win32-x64\\ffmpeg.exe');
const PAGE = Number(arg('--page', '2048'));
const PAD = Number(arg('--pad', '2'));

const extract = JSON.parse(fs.readFileSync(path.join(OUT, 'extract.json'), 'utf8'));
const CLIP_NAMES = Object.keys(extract.clips);

/** 共享锚点：foot 中位数的均值；Y 取三段里最靠下的脚底，避免负偏移。 */
function sharedAnchor() {
  const ax = CLIP_NAMES.map((n) => extract.clips[n].anchor[0]);
  const ay = CLIP_NAMES.map((n) => extract.clips[n].anchor[1]);
  return {
    x: +(ax.reduce((a, b) => a + b, 0) / ax.length).toFixed(2),
    y: +Math.max(...ay).toFixed(2),
    perClip: Object.fromEntries(CLIP_NAMES.map((n) => [n, extract.clips[n].anchor.map((v) => +v.toFixed(2))])),
  };
}
const ANCHOR = sharedAnchor();

/** 取哪些源帧：fps 降采样（24→12 表示隔一帧取一帧）。 */
function frameIndices(clip, fps) {
  const nativeFps = clip.fps;
  const step = nativeFps / fps;
  const out = [];
  for (let k = 0; k * step < clip.frames - 0.5; k++) out.push(Math.round(k * step));
  return [...new Set(out)].filter((i) => i < clip.frames);
}

/** 货架打包。scale 把 bbox 缩成图集里的方块。 */
function pack(jobs, { scale, pageW, pageH, pad }) {
  const items = jobs.map((j) => ({
    ...j,
    sw: Math.max(1, Math.round(j.bw * scale)),
    sh: Math.max(1, Math.round(j.bh * scale)),
  })).sort((a, b) => b.sh - a.sh || (a.clip < b.clip ? -1 : 1) || a.idx - b.idx);

  const pages = [];
  let page = { items: [], y: 0, x: 0, lineH: 0, usedH: 0 };
  const pushPage = () => { pages.push(page); page = { items: [], y: 0, x: 0, lineH: 0, usedH: 0 }; };
  for (const it of items) {
    if (it.sw > pageW) throw new Error(`sprite 比页面还宽：${it.clip}#${it.idx} ${it.sw}px`);
    if (page.x + it.sw > pageW) { page.y += page.lineH + pad; page.x = 0; page.lineH = 0; }
    if (page.y + it.sh > pageH) pushPage();
    it.rect = [page.x, page.y, it.sw, it.sh];
    page.items.push(it);
    page.x += it.sw + pad;
    page.lineH = Math.max(page.lineH, it.sh);
    page.usedH = Math.max(page.usedH, page.y + it.sh);
  }
  if (page.items.length) pages.push(page);
  return { pages, items };
}

function pageOf(pages, idx) { return pages.find((p) => p.items.some((it) => it.page === idx)); }

/** 把一页合成出 RGBA 缓冲（只用前 usedH 行）。 */
function compose(page, pageW) {
  const h = Math.max(1, Math.ceil(page.usedH));
  const c = createCanvas(pageW, h);
  for (const it of page.items) {
    const clip = extract.clips[it.clip];
    const raw = readClipRaw(it.clip);
    const f = clip.frameStats[it.idx];
    const [bx, by, bw, bh] = f.bbox;
    const [rx, ry, rw, rh] = it.rect;
    const frameBytes = clip.w * clip.h * 4;
    const src = {
      w: clip.w,
      h: clip.h,
      data: raw.subarray(it.idx * frameBytes, (it.idx + 1) * frameBytes),
    };
    blitRGBA(c, src, bx, by, bw, bh, rx, ry, rw, rh);
  }
  return c;
}

/** 三段 raw 常驻（最大 3×222MB）；按需读、永不淘汰，避免反复读 200MB 文件。 */
const RAW_CACHE = new Map();
function readClipRaw(clipName) {
  let b = RAW_CACHE.get(clipName);
  if (!b) {
    b = fs.readFileSync(path.join(OUT, 'raw', clipName + '.rgba'));
    RAW_CACHE.set(clipName, b);
  }
  return b;
}

/** WebP 编码交给 ffmpeg（本机没有别的编码器）。quality 0-100。 */
function webpFromPng(pngFile, webpFile, quality) {
  const r = spawnSync(FFMPEG, ['-y', '-i', pngFile, '-c:v', 'libwebp', '-lossless', '0',
    '-q:v', String(quality), '-pix_fmt', 'yuva420p', webpFile], { stdio: 'ignore' });
  if (r.status !== 0 || !fs.existsSync(webpFile)) return null;
  return fs.statSync(webpFile).size;
}

/** 双线性放大一块 sprite 回源尺寸，用于和原帧比 PSNR。 */
function upscaleBilinear(page, rect, dw, dh) {
  const [rx, ry, rw, rh] = rect;
  const out = Buffer.alloc(dw * dh * 4);
  for (let y = 0; y < dh; y++) {
    const sy = Math.min(rh - 1, Math.max(0, ((y + 0.5) * rh) / dh - 0.5));
    const y0 = Math.floor(sy), y1 = Math.min(rh - 1, y0 + 1), fy = sy - y0;
    for (let x = 0; x < dw; x++) {
      const sx = Math.min(rw - 1, Math.max(0, ((x + 0.5) * rw) / dw - 0.5));
      const x0 = Math.floor(sx), x1 = Math.min(rw - 1, x0 + 1), fx = sx - x0;
      const o = (y * dw + x) * 4;
      for (let k = 0; k < 4; k++) {
        const p00 = page.data[((ry + y0) * page.w + (rx + x0)) * 4 + k];
        const p10 = page.data[((ry + y0) * page.w + (rx + x1)) * 4 + k];
        const p01 = page.data[((ry + y1) * page.w + (rx + x0)) * 4 + k];
        const p11 = page.data[((ry + y1) * page.w + (rx + x1)) * 4 + k];
        const top = p00 + (p10 - p00) * fx;
        const bot = p01 + (p11 - p01) * fx;
        out[o + k] = Math.round(top + (bot - top) * fy);
      }
    }
  }
  return out;
}

/** 对抽样帧算 PSNR（sprite→放大回原尺寸 vs 源帧裁切）。 */
function psnrSample(pageBuffers, items, clipName, indices) {
  const clip = extract.clips[clipName];
  const raw = readClipRaw(clipName);
  const results = [];
  for (const idx of indices) {
    const job = items.find((j) => j.clip === clipName && j.idx === idx);
    if (!job) continue;
    const page = pageBuffers[job.page];
    const up = upscaleBilinear(page, job.rect, job.bw, job.bh);
    const f = clip.frameStats[idx];
    const [bx, by, bw, bh] = f.bbox;
    let sumSq = 0, counted = 0, maxDiff = 0;
    for (let y = 0; y < bh; y++) {
      for (let x = 0; x < bw; x++) {
        const so = ((by + y) * clip.w + (bx + x)) * 4;
        const uo = (y * bw + x) * 4;
        if (raw[so + 3] === 0 && up[uo + 3] === 0) continue;
        counted++;
        for (let k = 0; k < 4; k++) {
          const d = Math.abs(raw[so + k] - up[uo + k]);
          if (d > maxDiff) maxDiff = d;
          sumSq += d * d;
        }
      }
    }
    const mse = counted ? sumSq / (counted * 4) : 0;
    results.push({ idx, psnr: mse === 0 ? Infinity : +(10 * Math.log10((255 * 255) / mse)).toFixed(2), maxDiff });
  }
  const finite = results.filter((r) => Number.isFinite(r.psnr));
  return {
    frames: results.length,
    psnrMean: finite.length ? +(finite.reduce((s, r) => s + r.psnr, 0) / finite.length).toFixed(2) : null,
    psnrMin: finite.length ? Math.min(...finite.map((r) => r.psnr)) : null,
    maxDiff: results.length ? Math.max(...results.map((r) => r.maxDiff)) : null,
    exact: results.every((r) => r.maxDiff === 0),
  };
}

function build({ name, fps, scale, maxPages, notes }) {
  const jobs = [];
  for (const clipName of CLIP_NAMES) {
    const clip = extract.clips[clipName];
    for (const idx of frameIndices(clip, fps)) {
      const f = clip.frameStats[idx];
      if (!f.bbox) continue;
      const [bx, by, bw, bh] = f.bbox;
      jobs.push({
        clip: clipName, idx, bbox: f.bbox, bw, bh,
        // 图集内偏移按同比例缩放，保证锚点对齐
        offScaled: [+((ANCHOR.x - bx) * scale).toFixed(3), +((ANCHOR.y - by) * scale).toFixed(3)],
      });
    }
  }

  // 先试给定 scale；单页装不下就自动缩小
  let s = scale;
  let packed = null;
  for (let attempt = 0; attempt < 200; attempt++) {
    const p = pack(jobs.map((j) => ({ ...j })), { scale: s, pageW: PAGE, pageH: PAGE, pad: PAD });
    if (!maxPages || p.pages.length <= maxPages) { packed = p; break; }
    s = +(s - 0.02).toFixed(2);
    if (s <= 0.1) throw new Error('缩到 0.1 还装不下');
  }
  if (!packed) throw new Error('打包失败');

  // 最终缩放可能比入参小（单页装不下时自动缩），偏移必须按**最终** s 重算，
  // 否则锚点会偏（第一版就是这里错了 8.7%）。
  for (const it of packed.items) {
    it.offScaled = [
      +((ANCHOR.x - it.bbox[0]) * s).toFixed(3),
      +((ANCHOR.y - it.bbox[1]) * s).toFixed(3),
    ];
  }

  // 回填 page 号 + 实际 rect
  const used = new Set();
  packed.pages.forEach((page, pi) => {
    for (const it of page.items) {
      it.page = pi;
      used.add(pi);
    }
  });

  // 合成 + 编码
  const dir = path.join(OUT, name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const pageBuffers = [];
  const pagesMeta = [];
  for (let pi = 0; pi < packed.pages.length; pi++) {
    const page = packed.pages[pi];
    const c = compose(page, PAGE);
    pageBuffers.push(c);
    const png = encodePng(c.data, c.w, c.h);
    const file = path.join(dir, `page-${String(pi).padStart(2, '0')}.png`);
    fs.writeFileSync(file, png);
    let webp = null;
    if (notes.webp) webp = webpFromPng(file, file.replace(/\.png$/, '.webp'), notes.webpQuality);
    pagesMeta.push({ file: path.basename(file), width: c.w, height: c.h, bytes: png.length, webpBytes: webp });
    process.stdout.write(`  page ${pi}: ${c.w}x${c.h} png=${(png.length / 1024 / 1024).toFixed(2)}MB` +
      (webp ? ` webp=${(webp / 1024).toFixed(0)}KB` : '') + '\n');
  }

  const pngBytes = pagesMeta.reduce((a, p) => a + p.bytes, 0);
  const webpBytes = pagesMeta.every((p) => p.webpBytes) ? pagesMeta.reduce((a, p) => a + p.webpBytes, 0) : null;

  // atlas.json
  const clips = {};
  for (const clipName of CLIP_NAMES) {
    const clip = extract.clips[clipName];
    const mine = packed.items.filter((it) => it.clip === clipName)
      .sort((a, b) => a.idx - b.idx);
    clips[clipName] = {
      fps: Math.min(fps, +clip.fps),
      sourceFrames: clip.frames,
      sampledFrames: frameIndices(clip, fps).length,
      uniqueFrames: mine.length,
      dedupRatio: +(1 - mine.length / clip.frames).toFixed(4),
      loop: clip.loop ? { periodFrames: clip.loop.periodFrames, matchRatio: clip.loop.matchRatio, loops: clip.loop.loops } : null,
      loopKind: clip.loop ? 'loop' : 'one-shot',
      loopBestCandidate: clip.loopBestCandidate,
      anchor: clip.anchor.map((v) => +v.toFixed(2)),
      anchorOffset: [+(clip.anchor[0] - ANCHOR.x).toFixed(2), +(clip.anchor[1] - ANCHOR.y).toFixed(2)],
      frames: mine.map((it) => ({
        page: it.page,
        rect: it.rect,
        off: it.offScaled,
        src: it.idx,
        hold: 1,
      })),
      holds: mine.map(() => 1),
    };
  }
  const atlas = {
    version: 1,
    generator: 'design/runtime-spike/atlas-build.mjs',
    createdAt: new Date().toISOString(),
    variant: name,
    decoder: extract.decoder,
    source: {
      clipSize: [extract.clips[CLIP_NAMES[0]].w, extract.clips[CLIP_NAMES[0]].h],
      nativeFps: extract.clips[CLIP_NAMES[0]].fps,
      webmBytes: Object.fromEntries(CLIP_NAMES.map((n) => [n, extract.clips[n].srcBytes])),
      frames: Object.fromEntries(CLIP_NAMES.map((n) => [n, extract.clips[n].frames])),
    },
    scale: s,
    anchor: { x: ANCHOR.x, y: ANCHOR.y, space: 'source px (640x360), 脚底中心' },
    page: {
      width: PAGE,
      height: Math.max(...pagesMeta.map((p) => p.height)),
      count: packed.pages.length,
      pngBytes,
      webpBytes,
      pages: pagesMeta,
    },
    clips,
  };
  fs.writeFileSync(path.join(OUT, name === 'compact' ? 'atlas.json' : `atlas-${name}.json`),
    JSON.stringify(atlas, null, 1), 'utf8');

  // PSNR 抽样（每段 6 帧）
  let psnr = null;
  if (notes.psnr) {
    const samples = {};
    for (const clipName of CLIP_NAMES) {
      const mine = packed.items.filter((it) => it.clip === clipName).sort((a, b) => a.idx - b.idx);
      const pick = [0, 1, 2, 3, 4, 5].map((k) => mine[Math.floor((k * (mine.length - 1)) / 5)]).filter(Boolean).map((it) => it.idx);
      samples[clipName] = psnrSample(pageBuffers, packed.items, clipName, pick);
    }
    psnr = samples;
  }

  return {
    name, fps, scale: s, pages: packed.pages.length, pngBytes, webpBytes,
    uncompressedPx: packed.pages.reduce((a, p) => a + p.usedH * PAGE, 0),
    spriteCount: packed.items.length,
    util: +(packed.items.reduce((a, it) => a + it.rect[2] * it.rect[3], 0)
      / packed.pages.reduce((a, p) => a + PAGE * Math.ceil(p.usedH), 0)).toFixed(3),
    psnr,
    atlasFile: name === 'compact' ? 'atlas.json' : `atlas-${name}.json`,
    dir: name,
  };
}

const results = [];
for (const v of VARIANTS) {
  if (v === 'native') {
    results.push(build({ name: 'native', fps: 24, scale: 1, maxPages: Infinity, notes: { webp: false } }));
  } else if (v === 'compact') {
    results.push(build({ name: 'compact', fps: 12, scale: 0.5, maxPages: 1, notes: { webp: true, webpQuality: 82, psnr: true } }));
  } else if (v === 'perclip') {
    // 中间方案：12fps + 0.85×，允许 3 页（大约每动作 1 页）
    results.push(build({ name: 'perclip', fps: 12, scale: 0.85, maxPages: 3, notes: { webp: true, webpQuality: 82, psnr: true } }));
  } else {
    throw new Error('未知变体：' + v);
  }
}

// 合并进已有的 variants.json（只重建一个变体时不丢其它变体的数）
const vFile = path.join(OUT, 'variants.json');
let merged = { anchor: ANCHOR, results: [] };
try {
  const old = JSON.parse(fs.readFileSync(vFile, 'utf8'));
  merged.results = (old.results || []).filter((r) => !results.some((n) => n.name === r.name));
} catch { /* 首次运行 */ }
merged.results.push(...results);
fs.writeFileSync(vFile, JSON.stringify(merged, null, 2), 'utf8');
for (const r of results) {
  console.log(`[atlas] ${r.name}: ${r.spriteCount} sprites / ${r.pages} page(s) scale=${r.scale} ` +
    `png=${(r.pngBytes / 1024 / 1024).toFixed(2)}MB` +
    (r.webpBytes ? ` webp=${(r.webpBytes / 1024).toFixed(0)}KB` : '') +
    ` util=${(r.util * 100).toFixed(0)}%` +
    (r.psnr ? ` psnr=${Math.min(...Object.values(r.psnr).map((p) => p.psnrMin ?? 99))}dB` : ''));
}
