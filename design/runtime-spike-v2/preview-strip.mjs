#!/usr/bin/env node
/**
 * S1b · 离线预览条：preview-strip.png
 *
 * 内容（PM 要求的最低集）：
 *   A 区：idle → walk → eat 各 3 帧（窗口首 / 中 / 末）；
 *   B 区：9 个动作的接缝首末帧（首帧 + 末帧），标注动作名 / len / ratio / loop 类型。
 *
 * 这是**离线合成图**，不是浏览器截图；棋盘底用于检查 alpha。
 * 用法：node design/runtime-spike-v2/preview-strip.mjs --out <dir>
 * 产出：<out>/preview-strip.png
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const OUT = path.resolve(arg('--out', 'D:\\pet\\runtime-spike-v2-work\\out'));
const PNG = await import(pathToFileURL(path.join(HERE, '..', 'runtime-spike', 'png.mjs')).href);
const { createCanvas, checkerboard, blitRGBA, drawText, encodePng } = PNG;

const extract = JSON.parse(fs.readFileSync(path.join(OUT, 'extract.json'), 'utf8'));
const windows = JSON.parse(fs.readFileSync(path.join(OUT, 'windows.json'), 'utf8'));
const atlas = JSON.parse(fs.readFileSync(path.join(OUT, 'atlas.json'), 'utf8'));
const ACTIONS = windows.actions;
const ACTION_ORDER = [
  'idle', 'walk', 'eat', 'react', 'work', 'wait', 'sleep', 'stretch', 'celebrate',
  'scratch', 'pat', 'shake', 'lookup', 'hop', 'shy', 'tilt', 'aftertaste',
];
const ACTION_LABEL = {
  idle: 'IDLE', walk: 'WALK', eat: 'EAT', react: 'REACT', work: 'WORK',
  wait: 'WAIT', sleep: 'SLEEP', stretch: 'STRETCH', celebrate: 'CELEBRATE',
  scratch: 'SCRATCH', pat: 'PAT BELLY', shake: 'SHAKE', lookup: 'LOOK UP',
  hop: 'HOP', shy: 'SHY', tilt: 'TILT', aftertaste: 'AFTERTASTE',
};

function picksFor(action, a) {
  // walk 取三个不同相位（抬腿/摆臂），避免首/中/末都落在相似站姿；
  // idle/eat 仍取首/中/末。
  const triple = action === 'walk'
    ? [a.start + 7, a.start + 20, a.start + 34].map((i) => Math.min(a.end, i))
    : [a.start, a.start + Math.floor((a.len - 1) / 2), a.end];
  return { triple, seam: [a.start, a.end] };
}

// 先把需要的帧裁成小 Buffer，随后释放整段 raw（避免 9×200MB 常驻）。
const needed = new Map();
for (const action of ACTION_ORDER) {
  const a = ACTIONS[action];
  const p = picksFor(action, a);
  const set = needed.get(a.clip) || new Set();
  for (const idx of [...p.triple, ...p.seam]) set.add(idx);
  needed.set(a.clip, set);
}
const crops = new Map();
for (const [clipName, idxs] of needed) {
  const clip = extract.clips[clipName];
  const raw = fs.readFileSync(path.join(OUT, clip.raw));
  const frameBytes = clip.frameBytes;
  for (const idx of idxs) {
    const [bx, by, bw, bh] = clip.framesMeta[idx].bbox;
    const data = Buffer.alloc(bw * bh * 4);
    for (let y = 0; y < bh; y++) {
      const srcOff = (by + y) * clip.w * 4 + bx * 4;
      raw.copy(data, y * bw * 4, idx * frameBytes + srcOff, idx * frameBytes + srcOff + bw * 4);
    }
    crops.set(`${clipName}#${idx}`, { w: bw, h: bh, data });
  }
}

// ---------- 版面 ----------
const CELL_W = 330, TILE_H = 296, LABEL_H = 30, CELL_H = TILE_H + LABEL_H;
const GAP = 8, MARGIN = 14, HEADER = 56;
const A_COLS = 3, A_ROWS = 3;
const GROUP_W = 2 * CELL_W + 4;              // 一组 = 首/末两帧
const B_GROUPS_PER_ROW = 3;
const A_W = A_COLS * CELL_W + (A_COLS - 1) * GAP;
const B_W = B_GROUPS_PER_ROW * GROUP_W + (B_GROUPS_PER_ROW - 1) * GAP;
const W = Math.max(A_W, B_W) + 2 * MARGIN;
const A_H = A_ROWS * CELL_H + (A_ROWS - 1) * GAP;
const B_GROUP_H = CELL_H + 22, B_ROWS = Math.ceil(ACTION_ORDER.length / B_GROUPS_PER_ROW);
const B_H = B_ROWS * B_GROUP_H + (B_ROWS - 1) * GAP;
const A_Y = HEADER;
const B_Y = A_Y + A_H + 22;
const H = B_Y + B_H + MARGIN;

const canvas = createCanvas(W, H, [248, 249, 252, 255]);
drawText(canvas, 'S1B SHORT LOOPS  -  IDLE / WALK / EAT X3  +  17 ACTION SEAMS', MARGIN, 14, { scale: 2, color: [20, 20, 24, 255] });
drawText(canvas, 'OFFLINE COMPOSITE (NOT A BROWSER SCREENSHOT)  -  CHECKERBOARD = ALPHA  -  SPRITES 1:1', MARGIN, 34, { scale: 1, color: [90, 90, 100, 255] });

function card(x, y, w, h, fill = [238, 239, 243, 255]) {
  for (let yy = 0; yy < h; yy++) {
    for (let xx = 0; xx < w; xx++) {
      const d = ((y + yy) * canvas.w + x + xx) * 4;
      canvas.data[d] = fill[0]; canvas.data[d + 1] = fill[1]; canvas.data[d + 2] = fill[2]; canvas.data[d + 3] = 255;
    }
  }
}

function tile(x, y, crop) {
  const t = createCanvas(CELL_W - 8, TILE_H - 6, [255, 255, 255, 255]);
  checkerboard(t, 8, [226, 228, 234, 255], [255, 255, 255, 255]);
  if (crop) {
    let sc = Math.min(1, (t.w - 4) / crop.w, (t.h - 4) / crop.h);
    const dw = Math.max(1, Math.round(crop.w * sc)), dh = Math.max(1, Math.round(crop.h * sc));
    blitRGBA(t, crop, 0, 0, crop.w, crop.h, Math.floor((t.w - dw) / 2), t.h - dh - 2, dw, dh);
  }
  blitRGBA(canvas, t, 0, 0, t.w, t.h, x + 4, y + 4);
}

function cell(x, y, label, sub, crop, labelScale = 2) {
  card(x, y, CELL_W, CELL_H);
  drawText(canvas, label, x + 6, y + 5, { scale: labelScale, color: [22, 22, 30, 255] });
  if (sub) drawText(canvas, sub, x + 6, y + 5 + 7 * labelScale + 3, { scale: 1, color: [78, 78, 92, 255] });
  tile(x, y + LABEL_H, crop);
}

// A 区：idle/walk/eat × 3
const tripleActions = ['idle', 'walk', 'eat'];
tripleActions.forEach((action, row) => {
  const a = ACTIONS[action];
  const p = picksFor(action, a);
  p.triple.forEach((idx, col) => {
    const role = action === 'walk' ? ['PHASE A', 'PHASE B', 'PHASE C'][col] : ['FIRST', 'MID', 'LAST'][col];
    cell(MARGIN + col * (CELL_W + GAP), A_Y + row * (CELL_H + GAP),
      `${ACTION_LABEL[action]} ${role}`, `SRC ${idx}  START ${a.start}  LEN ${a.len}`,
      crops.get(`${a.clip}#${idx}`));
  });
});

// 右上角：把四个数直接画在预览图上，PM 不用来回翻报告
let metrics = null;
try { metrics = JSON.parse(fs.readFileSync(path.join(OUT, 'metrics.json'), 'utf8')); } catch { /* 可选 */ }
if (metrics?.variants?.q90) {
  const q = metrics.variants.q90;
  const totalMiB = (q.totalBytes / 1048576).toFixed(2);
  const firstKB = (q.firstPageBytes / 1024).toFixed(0);
  const worst = Math.min(...Object.values(q.psnr).map((p) => p.psnrAlignedMean ?? 99));
  const nCycle = ACTION_ORDER.filter((a) => ACTIONS[a].loop === 'cycle').length;
  const totalFrames = ACTION_ORDER.reduce((sum, a) => sum + ACTIONS[a].len, 0);
  const lines = [
    'S1B BUDGET - DELIVERED Q90',
    '',
    `TOTAL   ${totalMiB} MIB / 10 MIB     ${q.totalBytes < 10 * 1048576 ? 'PASS' : 'FAIL'}`,
    `PAGE 0  ${firstKB} KB / 0.8 MIB      ${q.firstPageBytes <= 0.8 * 1048576 ? 'PASS' : 'FAIL'}`,
    `PSNR    ${worst} DB / 32 DB        ${worst >= 32 ? 'PASS' : 'FAIL'}  (WORST ACTION MEAN)`,
    `LOOPS   ${nCycle}/${ACTION_ORDER.length} CYCLE, ${ACTION_ORDER.length - nCycle}/${ACTION_ORDER.length} PING-PONG`,
    `        ${totalFrames} FRAMES / ${atlas.pages.length} PAGES / 2048 PX`,
    '',
    'Q90 = WEBP Q90 YUVA420P (4:2:0 FALLBACK)',
    'FULL TABLES IN ACTIONS.JSON + REPORT.MD',
  ];
  const px = MARGIN + A_W + 24, py = A_Y + 6;
  const pw = W - px - MARGIN, ph = lines.length * 26 + 20;
  card(px, py, pw, ph, [235, 239, 248, 255]);
  lines.forEach((line, i) => {
    drawText(canvas, line, px + 14, py + 12 + i * 26, { scale: 2, color: i === 0 ? [22, 40, 90, 255] : [40, 44, 56, 255] });
  });
}

// B 区：9 个动作的接缝首末帧，3 组一行
ACTION_ORDER.forEach((action, i) => {
  const a = ACTIONS[action];
  const p = picksFor(action, a);
  const row = Math.floor(i / B_GROUPS_PER_ROW), col = i % B_GROUPS_PER_ROW;
  const gx = MARGIN + col * (GROUP_W + GAP);
  const gy = B_Y + row * (B_GROUP_H + GAP);
  drawText(canvas, `${ACTION_LABEL[action]}  LEN ${a.len}  RATIO ${a.ratio}  ${a.loop.toUpperCase()}`,
    gx + 4, gy + 4, { scale: 2, color: [22, 22, 30, 255] });
  ['SEAM FIRST', 'SEAM LAST'].forEach((role, k) => {
    cell(gx + k * (CELL_W + 4), gy + 22, role, `SRC ${p.seam[k]}`, crops.get(`${a.clip}#${p.seam[k]}`), 1);
  });
});

const png = encodePng(canvas.data, canvas.w, canvas.h);
const file = path.join(OUT, 'preview-strip.png');
fs.writeFileSync(file, png);
console.log(`[preview] ${canvas.w}x${canvas.h} ${(png.length / 1024 / 1024).toFixed(2)}MB -> ${file}`);
