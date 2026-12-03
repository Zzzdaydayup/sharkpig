#!/usr/bin/env node
/**
 * 截图产出（三张）：
 *   shot-a-actions.png        三个动作各取一帧并排（棋盘底，看 alpha 边缘）
 *   shot-b-atlas-vs-source.png 源帧 1:1 vs 图集还原 1:1，外加 6× 放大对比
 *   shot-c-preview.png        预览页布局的离线合成（**不是浏览器截图**，见 REPORT 说明）
 *
 * 为什么是离线合成：本会话沙箱禁止子进程创建命名管道，Chrome 起不来（Mojo FATAL），
 * 拿不到 Page.captureScreenshot。shot-c 用同一套三层合成逻辑在 Node 里画出来，
 * 只用来给 PM 看布局，不能当作「预览页跑通了」的证据。
 *
 * 用法：node design/runtime-spike/shots.mjs --out <目录>
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  createCanvas, checkerboard, blitRGBA, blitFrame, encodePng, drawText,
} from './png.mjs';
import { HERE } from './lib.mjs';

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const OUT = path.resolve(arg('--out', path.join(HERE, 'out')));
const FFMPEG = arg('--ffmpeg', process.env.FFMPEG_PATH
  || 'D:\\pet\\_tools\\npm-ffmpeg\\node_modules\\@ffmpeg-installer\\win32-x64\\ffmpeg.exe');

const extract = JSON.parse(fs.readFileSync(path.join(OUT, 'extract.json'), 'utf8'));
const atlas = JSON.parse(fs.readFileSync(path.join(OUT, 'atlas.json'), 'utf8'));
const nativeAtlas = JSON.parse(fs.readFileSync(path.join(OUT, 'atlas-native.json'), 'utf8'));

/** ffmpeg 解 PNG → RGBA（Node 侧没有 PNG 解码器）。 */
function decodePng(file) {
  const raw = file.replace(/\.png$/, '.tmp.rgba');
  const r = spawnSync(FFMPEG, ['-y', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'rgba', raw], { stdio: 'ignore' });
  if (r.status !== 0) throw new Error('ffmpeg 解码失败：' + file);
  const buf = fs.readFileSync(raw);
  fs.rmSync(raw, { force: true });
  // 宽高从 PNG IHDR 读
  const fh = fs.openSync(file, 'r');
  const head = Buffer.alloc(33);
  fs.readSync(fh, head, 0, 33, 0);
  fs.closeSync(fh);
  return { w: head.readUInt32BE(16), h: head.readUInt32BE(20), data: buf };
}

const clipView = (clipName, idx) => {
  const clip = extract.clips[clipName];
  const frameBytes = clip.w * clip.h * 4;
  const raw = fs.readFileSync(path.join(OUT, 'raw', clipName + '.rgba'));
  return {
    w: clip.w,
    h: clip.h,
    data: raw.subarray(idx * frameBytes, (idx + 1) * frameBytes),
  };
};

/** 把一个 sprite（图集里的矩形）按目标尺寸贴到画布上。 */
function blitSprite(dst, page, rect, dx, dy, dw, dh) {
  blitRGBA(dst, page, rect[0], rect[1], rect[2], rect[3], dx, dy, dw, dh);
}

// ────────────────────────── shot a ──────────────────────────
function shotA() {
  const picks = [['待机', 100, 'IDLE'], ['移动-赶路', 80, 'WALK-RUSH'], ['进食-快吃', 80, 'EAT-FAST']];
  const PW = 640, PH = 360, GAP = 12, TOP = 46, BOT = 64;
  const c = createCanvas(PW * 3 + GAP * 4, PH + TOP + BOT, [24, 26, 32, 255]);
  checkerboard(c, 8, [34, 36, 42, 255], [40, 43, 50, 255]);
  drawText(c, 'A. THREE ACTIONS - ONE FRAME EACH (ALPHA ON CHECKERBOARD)', 14, 14, { scale: 2, color: [235, 238, 245, 255] });
  picks.forEach(([name, idx, en], i) => {
    const f = clipView(name, idx);
    const x = GAP + i * (PW + GAP);
    blitFrame(c, f, x, TOP);
    const clip = extract.clips[name];
    const bb = clip.frameStats[idx].bbox;
    drawText(c, 'CLIP ' + (i + 1) + '  ' + en + '  FRAME ' + idx, x + 4, TOP + PH + 8, { scale: 2, color: [220, 225, 235, 255] });
    drawText(c, 'BBOX ' + bb[2] + 'X' + bb[3] + '  FRAMES ' + clip.frames + '  FPS ' + clip.fps.toFixed(2), x + 4, TOP + PH + 30, { scale: 1, color: [150, 158, 172, 255] });
  });
  const file = path.join(OUT, 'shot-a-actions.png');
  fs.writeFileSync(file, encodePng(c.data, c.w, c.h));
  console.log('[shots] ' + file);
}

// ────────────────────────── shot b ──────────────────────────
function shotB() {
  const pageFile = path.join(OUT, 'compact', 'page-00.png');
  const page = decodePng(pageFile);
  const name = '待机';
  const idx = 100;
  const clip = extract.clips[name];
  const f = clip.frameStats[idx];
  const [bx, by, bw, bh] = f.bbox;
  const af = atlas.clips[name].frames.find((x) => x.src === idx);
  const rect = af.rect;
  const scale = atlas.scale;

  // 左：源帧裁切 1:1；右：图集块放大回原尺寸 1:1
  const gap = 16, pad = 16;
  const zoom = 6;
  const zr = [Math.floor(bw * 0.18), Math.floor(bh * 0.06), 56, 56]; // 头/鳍边缘
  const pairW = bw * 2 + gap;
  const zoomW = 56 * zoom * 2 + gap;
  const cw = pad * 2 + Math.max(pairW, zoomW);
  const ch = 40 + bh + gap + 56 * zoom + 26;
  const c = createCanvas(cw, ch, [24, 26, 32, 255]);
  checkerboard(c, 8, [34, 36, 42, 255], [40, 43, 50, 255]);
  drawText(c, 'B. ATLAS VS SOURCE 1:1  (SOURCE / ATLAS 0.46X UPSCALED)', 12, 10, { scale: 1, color: [235, 238, 245, 255] });

  // 源帧裁切
  const srcCrop = createCanvas(bw, bh);
  blitRGBA(srcCrop, { w: clip.w, h: clip.h, data: clipView(name, idx).data }, bx, by, bw, bh, 0, 0, bw, bh);
  blitRGBA(c, srcCrop, 0, 0, bw, bh, pad, 40, bw, bh);
  // 图集还原
  blitSprite(c, page, rect, pad + bw + gap, 40, bw, bh);

  // 6× 放大对比
  const zy = 40 + bh + gap;
  const zLeft = createCanvas(56, 56);
  blitRGBA(zLeft, c, pad + zr[0], 40 + zr[1], 56, 56, 0, 0, 56, 56);
  blitRGBA(c, zLeft, 0, 0, 56, 56, pad, zy, 56 * zoom, 56 * zoom);
  const zRight = createCanvas(56, 56);
  blitRGBA(zRight, c, pad + bw + gap + zr[0], 40 + zr[1], 56, 56, 0, 0, 56, 56);
  blitRGBA(c, zRight, 0, 0, 56, 56, pad + 56 * zoom + gap, zy, 56 * zoom, 56 * zoom);

  const psnr = JSON.parse(fs.readFileSync(path.join(OUT, 'variants.json'), 'utf8')).results.find((r) => r.name === 'compact').psnr;
  const p = psnr[name];
  drawText(c, '6X NEAREST  LEFT SOURCE / RIGHT ATLAS', pad, zy + 56 * zoom + 4, { scale: 1, color: [200, 206, 218, 255] });
  drawText(c, 'PSNR ' + p.psnrMean + 'DB MIN ' + p.psnrMin + 'DB  PACK ' + rect[2] + 'X' + rect[3] + ' FROM ' + bw + 'X' + bh,
    pad, zy + 56 * zoom + 14, { scale: 1, color: [200, 206, 218, 255] });

  const file = path.join(OUT, 'shot-b-atlas-vs-source.png');
  fs.writeFileSync(file, encodePng(c.data, c.w, c.h));
  console.log('[shots] ' + file);
}

// ────────────────────────── shot c ──────────────────────────
function shotC() {
  // 模拟 1920×1080 预览页：暗色渐变 + L0 阴影 + L1 身体 + L2 柔光
  const W = 1920, H = 1080;
  const c = createCanvas(W, H, [15, 17, 21, 255]);
  for (let y = 0; y < H; y++) {
    const t = y / H;
    const col = [Math.round(26 + (15 - 26) * t), Math.round(31 + (17 - 31) * t), Math.round(42 + (21 - 42) * t)];
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4;
      c.data[o] = col[0]; c.data[o + 1] = col[1]; c.data[o + 2] = col[2]; c.data[o + 3] = 255;
    }
  }
  const page = decodePng(path.join(OUT, 'compact', 'page-00.png'));
  const name = '待机';
  const idx = 100;
  const af = atlas.clips[name].frames.find((x) => x.src === idx);
  const clip = extract.clips[name];
  const [bx, by, bw, bh] = clip.frameStats[idx].bbox;
  const a = { x: W / 2, y: H * 0.78 };
  const zoom = 1.6;

  // L0 阴影（径向渐变）
  const R = 86 * zoom;
  for (let y = -R; y <= R; y++) {
    for (let x = -R; x <= R; x++) {
      const d = Math.hypot(x, y / 0.26);
      if (d > R) continue;
      const alpha = Math.round(0.28 * (1 - d / R) * 255);
      const px = Math.round(a.x + x), py = Math.round(a.y + y * 0.26 + 2);
      if (px < 0 || px >= W || py < 0 || py >= H) continue;
      const o = (py * W + px) * 4;
      for (let k = 0; k < 3; k++) c.data[o + k] = Math.round(c.data[o + k] * (1 - alpha / 255));
    }
  }
  // L2 柔光
  for (let y = -200; y <= 200; y++) {
    for (let x = -200; x <= 200; x++) {
      const d = Math.hypot(x, y);
      if (d > 200) continue;
      const alpha = 0.10 * (1 - d / 200);
      const px = Math.round(a.x + x), py = Math.round(a.y - 120 * zoom + y);
      if (px < 0 || px >= W || py < 0 || py >= H) continue;
      const o = (py * W + px) * 4;
      c.data[o] = Math.round(c.data[o] * (1 - alpha) + 255 * alpha);
      c.data[o + 1] = Math.round(c.data[o + 1] * (1 - alpha) + 196 * alpha);
      c.data[o + 2] = Math.round(c.data[o + 2] * (1 - alpha) + 222 * alpha);
    }
  }
  // L1 身体
  const dw = Math.round(af.rect[2] * zoom), dh = Math.round(af.rect[3] * zoom);
  const dx = Math.round(a.x - af.off[0] * zoom), dy = Math.round(a.y - af.off[1] * zoom);
  blitSprite(c, page, af.rect, dx, dy, dw, dh);

  drawText(c, 'C. PREVIEW LAYOUT - OFFLINE COMPOSITE (NO BROWSER SCREENSHOT IN THIS SANDBOX)', 24, 24, { scale: 2, color: [200, 206, 218, 255] });
  drawText(c, 'L0 SHADOW + L1 BODY + L2 GLOW   ANCHOR ' + atlas.anchor.x + ',' + atlas.anchor.y + '   1920X1080', 24, 60, { scale: 1, color: [140, 148, 162, 255] });
  const file = path.join(OUT, 'shot-c-preview.png');
  fs.writeFileSync(file, encodePng(c.data, c.w, c.h));
  console.log('[shots] ' + file);
}

shotA();
shotB();
shotC();

// 顺手把 native 变体的页数/字节写进一份小摘要，REPORT 直接用
const sum = {
  native: { pages: nativeAtlas.page.count, bytes: nativeAtlas.page.pngBytes, scale: nativeAtlas.scale },
  compact: { pages: atlas.page.count, bytes: atlas.page.pngBytes, webpBytes: atlas.page.webpBytes, scale: atlas.scale },
};
fs.writeFileSync(path.join(OUT, 'atlas-summary.json'), JSON.stringify(sum, null, 2), 'utf8');
