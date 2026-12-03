#!/usr/bin/env node
/**
 * 汇总所有实测数字，输出 <out>/summary.json + 控制台表格。
 * REPORT.md 里的每个数都来自这里（避免手抄出错）。
 */

import fs from 'node:fs';
import path from 'node:path';
import { HERE } from './lib.mjs';

const OUT = path.resolve(process.argv.includes('--out')
  ? process.argv[process.argv.indexOf('--out') + 1]
  : path.join(HERE, 'out'));

const extract = JSON.parse(fs.readFileSync(path.join(OUT, 'extract.json'), 'utf8'));
const compact = JSON.parse(fs.readFileSync(path.join(OUT, 'atlas.json'), 'utf8'));
const native = JSON.parse(fs.readFileSync(path.join(OUT, 'atlas-native.json'), 'utf8'));
const variants = JSON.parse(fs.readFileSync(path.join(OUT, 'variants.json'), 'utf8'));

const sum = (arr, k) => arr.reduce((s, x) => s + x[k], 0);
const pct = (a, b) => (b ? +((a / b) * 100).toFixed(2) : null);

const clips = {};
let srcTotal = 0, frameTotal = 0;
for (const [name, c] of Object.entries(extract.clips)) {
  const f = c.frameStats;
  const semi = sum(f, 'semi');
  const noise1 = sum(f, 'noise');
  const noise2 = sum(f, 'noise2');
  const greenAll = sum(f, 'green');
  const greenVisible = sum(f, 'greenVisible');
  const opaque = c.histTotal[6];
  const alphaPx = semi + opaque;
  const md = f.filter((x) => x.meanDiff !== null).map((x) => x.meanDiff);
  const bboxW = f.map((x) => x.bbox[2]), bboxH = f.map((x) => x.bbox[3]);
  srcTotal += c.srcBytes;
  frameTotal += c.frames;
  clips[name] = {
    source: c.source,
    srcBytes: c.srcBytes,
    durationMs: c.durationMs,
    containerFrames: c.containerFrames,
    decodedFrames: c.frames,
    fps: c.fps,
    size: [c.w, c.h],
    unionBBox: c.unionBBox,
    bboxWRange: [Math.min(...bboxW), Math.max(...bboxW)],
    bboxHRange: [Math.min(...bboxH), Math.max(...bboxH)],
    anchor: c.anchor.map((v) => +v.toFixed(2)),
    anchorOffsetFromShared: [+(c.anchor[0] - variants.anchor.x).toFixed(2), +(c.anchor[1] - variants.anchor.y).toFixed(2)],
    alpha: {
      transparentPx: c.histTotal[0],
      semiPx: semi,
      opaquePx: opaque,
      semiShareOfVisible: pct(semi, alphaPx),
      meanSemiAlpha: +(sum(f, 'meanSemiAlpha') / c.frames).toFixed(1),
      noiseR1: noise1,
      noiseR1ShareOfSemi: pct(noise1, semi),
      noiseR2: noise2,
      noiseR2ShareOfSemi: pct(noise2, semi),
      greenAll,
      greenAllShareOfSemi: pct(greenAll, semi),
      greenVisible,
      greenVisibleShareOfSemi: pct(greenVisible, semi),
      greenMaxExcess: Math.max(...f.map((x) => x.greenMax)),
      greenTransparentPx: sum(f, 'greenTransparent'),
    },
    dedupe: {
      uniqueFrames: c.unique,
      dedupRatioPct: +(c.dedupRatio * 100).toFixed(2),
      maxHold: Math.max(...c.holds),
      holdsGt1: c.holds.filter((h) => h > 1).length,
    },
    loop: c.loop,
    loopBestCandidate: c.loopBestCandidate,
    motion: {
      meanDiffMean: +(md.reduce((a, b) => a + b, 0) / md.length).toFixed(2),
      meanDiffMin: Math.min(...md),
      meanDiffMax: Math.max(...md),
      big8PerFrame: Math.round(sum(f, 'big8') / c.frames),
      big24PerFrame: Math.round(sum(f, 'big24') / c.frames),
    },
  };
}

const compactPsnr = variants.results.find((r) => r.name === 'compact')?.psnr || null;

const summary = {
  generatedAt: new Date().toISOString(),
  decoder: extract.decoder,
  source: {
    totalWebmBytes: srcTotal,
    totalFrames: frameTotal,
    clipCount: Object.keys(extract.clips).length,
  },
  sharedAnchor: variants.anchor,
  clips,
  atlas: {
    native: {
      variant: 'native', fps: 24, scale: 1,
      pages: native.page.count, pageSize: [native.page.width, native.page.height],
      pngBytes: native.page.pngBytes, webp82Bytes: native.page.webpBytes,
      totalAreaPx: variants.results.find((r) => r.name === 'native')?.uncompressedPx,
      util: variants.results.find((r) => r.name === 'native')?.util,
      sprites: variants.results.find((r) => r.name === 'native')?.spriteCount,
    },
    compact: {
      variant: 'compact', fps: 12, scale: compact.scale,
      pages: compact.page.count, pageSize: [compact.page.width, compact.page.height],
      pngBytes: compact.page.pngBytes, webp82Bytes: compact.page.webpBytes,
      util: variants.results.find((r) => r.name === 'compact')?.util,
      sprites: variants.results.find((r) => r.name === 'compact')?.spriteCount,
      psnr: compactPsnr,
    },
    ratioNativeOverSource: +(native.page.pngBytes / srcTotal).toFixed(2),
  },
};
// 面积公式：area = Σ per-frame bbox 面积
let area = 0;
for (const c of Object.values(extract.clips)) for (const f of c.frameStats) area += f.bbox[2] * f.bbox[3];
summary.areaMath = {
  totalTightAreaPx: area,
  page2048AreaPx: 2048 * 2048,
  minPagesRequired: +(area / (2048 * 2048)).toFixed(2),
  areaPerFramePx: Math.round(area / frameTotal),
};

fs.writeFileSync(path.join(OUT, 'summary.json'), JSON.stringify(summary, null, 2), 'utf8');

// 控制台表格
console.log('clip           frames fps  bbox(union)     semi%  noiseR2%  greenVis%  dedup%  loop');
for (const [name, c] of Object.entries(clips)) {
  console.log(
    (name + '            ').slice(0, 14),
    String(c.decodedFrames).padStart(6),
    c.fps.toFixed(2).padStart(5),
    (c.unionBBox.join(',')).padEnd(14),
    String(c.alpha.semiShareOfVisible).padStart(6),
    String(c.alpha.noiseR2ShareOfSemi).padStart(8),
    String(c.alpha.greenVisibleShareOfSemi).padStart(9),
    String(c.dedupe.dedupRatioPct).padStart(6),
    c.loop ? 'yes' : 'none');
}
console.log('\nsource webm total', (srcTotal / 1048576).toFixed(2), 'MB /', frameTotal, 'frames');
console.log('native atlas  ', native.page.count, 'pages', (native.page.pngBytes / 1048576).toFixed(2), 'MB png /', (native.page.webpBytes / 1048576).toFixed(2), 'MB webp82');
console.log('compact atlas ', compact.page.count, 'page', (compact.page.pngBytes / 1048576).toFixed(2), 'MB png /', (compact.page.webpBytes / 1024).toFixed(0), 'KB webp82  scale', compact.scale);
console.log('area math     ', (area / 1e6).toFixed(2), 'Mpx tight =', summary.areaMath.minPagesRequired, 'x page2048');
console.log('[summary] 写入 ' + path.join(OUT, 'summary.json'));
