#!/usr/bin/env node
/**
 * 对齐后 PSNR：图集块放大回原尺寸后，在 ±2px 内找最佳整数位移再比。
 *
 * 为什么要对齐：0.46× 缩放时每帧 bbox 取整会带来 0.5–1px 的位移，
 * 直接逐像素比 PSNR 会把「位移」算成「发糊」（6–16dB 明显偏低）。
 * 对齐后剩下的才是真正的重采样损失。
 *
 * 用法：node design/runtime-spike/psnr.mjs --out <目录>
 * 输出：<out>/psnr.json
 */

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { HERE } from './lib.mjs';

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const OUT = path.resolve(arg('--out', path.join(HERE, 'out')));
const FFMPEG = arg('--ffmpeg', process.env.FFMPEG_PATH
  || 'D:\\pet\\_tools\\npm-ffmpeg\\node_modules\\@ffmpeg-installer\\win32-x64\\ffmpeg.exe');

const extract = JSON.parse(fs.readFileSync(path.join(OUT, 'extract.json'), 'utf8'));

function decodePng(file) {
  const raw = path.join(OUT, '.psnr.tmp.rgba');
  const r = spawnSync(FFMPEG, ['-y', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'rgba', raw], { stdio: 'ignore' });
  if (r.status !== 0) throw new Error('ffmpeg 解码失败：' + file);
  const buf = fs.readFileSync(raw);
  fs.rmSync(raw, { force: true });
  const fh = fs.openSync(file, 'r');
  const head = Buffer.alloc(33);
  fs.readSync(fh, head, 0, 33, 0);
  fs.closeSync(fh);
  return { w: head.readUInt32BE(16), h: head.readUInt32BE(20), data: buf };
}

function upscale(page, rect, dw, dh) {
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

/** 在 ±R 内找最佳整数位移，返回最小 MSE 与位移。 */
function bestAlignedMse(raw, clip, bbox, up, bw, bh, R = 2) {
  const [bx, by] = bbox;
  const { w } = clip;
  let best = { mse: Infinity, dx: 0, dy: 0 };
  for (let dy = -R; dy <= R; dy++) {
    for (let dx = -R; dx <= R; dx++) {
      let sumSq = 0, counted = 0;
      for (let y = Math.max(0, -dy); y < Math.min(bh, bh - dy); y++) {
        for (let x = Math.max(0, -dx); x < Math.min(bw, bw - dx); x++) {
          const so = ((by + y) * w + (bx + x)) * 4;
          const uo = ((y + dy) * bw + (x + dx)) * 4;
          if (raw[so + 3] === 0 && up[uo + 3] === 0) continue;
          counted++;
          for (let k = 0; k < 4; k++) {
            const d = raw[so + k] - up[uo + k];
            sumSq += d * d;
          }
        }
      }
      const mse = counted ? sumSq / (counted * 4) : Infinity;
      if (mse < best.mse) best = { mse, dx, dy };
    }
  }
  return best;
}

const result = { generatedAt: new Date().toISOString(), variants: {} };

for (const variant of ['compact', 'perclip']) {
  const atlasFile = variant === 'compact' ? 'atlas.json' : `atlas-${variant}.json`;
  const af = path.join(OUT, atlasFile);
  if (!fs.existsSync(af)) continue;
  const atlas = JSON.parse(fs.readFileSync(af, 'utf8'));
  const dir = atlas.page.dir || variant;
  const pages = atlas.page.pages.map((p) => decodePng(path.join(OUT, dir, p.file)));
  const out = { scale: atlas.scale, fps: atlas.clips[Object.keys(atlas.clips)[0]].fps, clips: {} };
  for (const [name, clipMeta] of Object.entries(atlas.clips)) {
    const clip = extract.clips[name];
    const raw = fs.readFileSync(path.join(OUT, 'raw', name + '.rgba'));
    const frameBytes = clip.w * clip.h * 4;
    const frames = clipMeta.frames;
    const picks = [0, 1, 2, 3, 4, 5].map((k) => frames[Math.floor((k * (frames.length - 1)) / 5)]).filter(Boolean);
    const rows = [];
    for (const f of picks) {
      const [bx, by, bw, bh] = clip.frameStats[f.src].bbox;
      const page = pages[f.page];
      const up = upscale(page, f.rect, bw, bh);
      const src = raw.subarray(f.src * frameBytes, (f.src + 1) * frameBytes);
      const al = bestAlignedMse(src, clip, [bx, by], up, bw, bh);
      // 未对齐的 MSE（dx=dy=0）
      let sumSq = 0, counted = 0;
      for (let y = 0; y < bh; y++) {
        for (let x = 0; x < bw; x++) {
          const so = ((by + y) * clip.w + (bx + x)) * 4;
          const uo = (y * bw + x) * 4;
          if (src[so + 3] === 0 && up[uo + 3] === 0) continue;
          counted++;
          for (let k = 0; k < 4; k++) { const d = src[so + k] - up[uo + k]; sumSq += d * d; }
        }
      }
      const mse0 = counted ? sumSq / (counted * 4) : 0;
      rows.push({
        src: f.src,
        psnrAligned: al.mse ? +(10 * Math.log10((255 * 255) / al.mse)).toFixed(2) : null,
        shift: [al.dx, al.dy],
        psnrRaw: mse0 ? +(10 * Math.log10((255 * 255) / mse0)).toFixed(2) : null,
      });
    }
    const p = rows.map((r) => r.psnrAligned).filter((v) => v != null);
    out.clips[name] = {
      frames: rows,
      meanAligned: +(p.reduce((a, b) => a + b, 0) / p.length).toFixed(2),
      minAligned: Math.min(...p),
    };
  }
  result.variants[variant] = out;
  console.log(`[psnr] ${variant} (scale ${atlas.scale}, fps ${out.fps}):`);
  for (const [n, c] of Object.entries(out.clips)) {
    console.log(`   ${n}: 对齐后均值 ${c.meanAligned}dB / 最差 ${c.minAligned}dB`);
  }
}

fs.writeFileSync(path.join(OUT, 'psnr.json'), JSON.stringify(result, null, 2), 'utf8');
console.log('[psnr] 写入 ' + path.join(OUT, 'psnr.json'));
