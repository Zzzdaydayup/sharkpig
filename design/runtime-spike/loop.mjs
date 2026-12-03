#!/usr/bin/env node
/**
 * 循环周期（近重复版）。
 *
 * 精确哈希法只能找到「逐像素完全相同」的循环。真实素材常常是「动作回到同一姿势，
 * 但有一两像素抖动」。这里再补一刀：把每帧的 alpha 按包围盒归一化成 16×16 网格，
 * 对每个候选周期 p 算平均绝对差，最小值就是最像循环的那个周期。
 *
 * 用法：node design/runtime-spike/loop.mjs --out <目录>
 * 输出：<out>/loop.json
 */

import fs from 'node:fs';
import path from 'node:path';
import { HERE } from './lib.mjs';

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const OUT = path.resolve(arg('--out', path.join(HERE, 'out')));

const extract = JSON.parse(fs.readFileSync(path.join(OUT, 'extract.json'), 'utf8'));
const G = 16;

const result = { generatedAt: new Date().toISOString(), grid: G, clips: {} };

for (const [name, clip] of Object.entries(extract.clips)) {
  const raw = fs.readFileSync(path.join(OUT, 'raw', name + '.rgba'));
  const { w, h } = clip;
  const frameBytes = w * h * 4;
  const sigs = [];
  for (let i = 0; i < clip.frames; i++) {
    const off = i * frameBytes;
    const [bx, by, bw, bh] = clip.frameStats[i].bbox;
    const sig = new Float32Array(G * G);
    const cnt = new Float32Array(G * G);
    for (let y = 0; y < bh; y++) {
      const gy = Math.min(G - 1, Math.floor((y * G) / bh));
      for (let x = 0; x < bw; x++) {
        const gx = Math.min(G - 1, Math.floor((x * G) / bw));
        sig[gy * G + gx] += raw[off + ((by + y) * w + bx + x) * 4 + 3];
        cnt[gy * G + gx]++;
      }
    }
    for (let k = 0; k < sig.length; k++) sig[k] = cnt[k] ? sig[k] / cnt[k] : 0;
    sigs.push(sig);
  }

  const cands = [];
  // p 从 0.5 秒起：p=1/2 帧的「相邻帧本来就像」没有意义
  for (let p = 12; p <= Math.floor(clip.frames / 2); p++) {
    let sum = 0, n = 0;
    for (let i = 0; i + p < clip.frames; i++) {
      const a = sigs[i], b = sigs[i + p];
      for (let k = 0; k < a.length; k++) sum += Math.abs(a[k] - b[k]);
      n++;
    }
    cands.push({ periodFrames: p, meanAbsAlphaDiff: +(sum / (n * G * G)).toFixed(3) });
  }
  cands.sort((a, b) => a.meanAbsAlphaDiff - b.meanAbsAlphaDiff);
  // 整段循环：首帧 vs 末帧（素材可能是「整段 = 一个循环」，p 只在 n/2 内搜是找不到的）
  const diffSig = (a, b) => {
    let s = 0;
    for (let k = 0; k < a.length; k++) s += Math.abs(a[k] - b[k]);
    return +(s / a.length).toFixed(3);
  };
  const firstVsLast = clip.frames > 1 ? diffSig(sigs[0], sigs[clip.frames - 1]) : null;
  const firstVsSecondLast = clip.frames > 2 ? diffSig(sigs[0], sigs[clip.frames - 2]) : null;
  result.clips[name] = {
    frames: clip.frames,
    fps: clip.fps,
    best: cands.slice(0, 5),
    firstVsLast,
    firstVsSecondLast,
    // 首尾差 < 2/255 → 整段就是一个闭环
    fullLengthLoop: firstVsLast != null && firstVsLast < 2,
    // 判据：平均 alpha 差 < 2/255 视为「近似循环」
    nearestLoop: cands[0] && cands[0].meanAbsAlphaDiff < 2 ? cands[0] : null,
  };
  console.log(`${name}: 最像循环 p=${cands[0].periodFrames} 帧（${(cands[0].periodFrames / clip.fps).toFixed(2)}s），` +
    `平均 alpha 差 ${cands[0].meanAbsAlphaDiff}/255; 首帧 vs 末帧 ${firstVsLast}/255` +
    (result.clips[name].fullLengthLoop ? ' → 整段闭环' : ' → 首尾不闭合'));
}

fs.writeFileSync(path.join(OUT, 'loop.json'), JSON.stringify(result, null, 2), 'utf8');
console.log('[loop] 写入 ' + path.join(OUT, 'loop.json'));
