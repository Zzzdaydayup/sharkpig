#!/usr/bin/env node
/**
 * S1b · 验收脚本：校验 atlas.json（冻结 schema）+ 汇总四个数。
 *
 * 用法：
 *   node design/runtime-spike-v2/validate.mjs --out D:\pet\runtime-spike-v2-work\out
 *   node design/runtime-spike-v2/validate.mjs --atlas design/runtime-spike-v2/atlas.json --out <dir>
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const OUT = path.resolve(arg('--out', 'D:\\pet\\runtime-spike-v2-work\\out'));
const ATLAS_FILE = path.resolve(arg('--atlas', path.join(OUT, 'atlas.json')));

const atlas = JSON.parse(fs.readFileSync(ATLAS_FILE, 'utf8'));
const errors = [], warnings = [];
const EXPECTED = [
  'idle', 'walk', 'eat', 'react', 'work', 'wait', 'sleep', 'stretch', 'celebrate',
  'scratch', 'pat', 'shake', 'lookup', 'hop', 'shy', 'tilt', 'aftertaste',
];

function check(cond, msg) { if (!cond) errors.push(msg); }

check(atlas.version === 1, 'version 必须是 1');
check(atlas.character === 'sharkpig', 'character 必须是 sharkpig');
check(Array.isArray(atlas.sourceSize) && atlas.sourceSize[0] === 640 && atlas.sourceSize[1] === 360, 'sourceSize 必须是 [640,360]');
check(Array.isArray(atlas.anchor) && atlas.anchor.length === 2, 'anchor 必须是 [x,y]');
check(Array.isArray(atlas.pages) && atlas.pages.length > 0, 'pages 不能为空');

const pageById = new Map();
let totalBytes = 0;
for (const p of atlas.pages) {
  check(typeof p.id === 'string' && p.id, 'page.id 缺失');
  check(typeof p.image === 'string' && p.image, `page ${p.id} image 缺失`);
  check(Number.isInteger(p.w) && p.w === 2048, `page ${p.id} w 必须是 2048`);
  check(Number.isInteger(p.h) && p.h === 2048, `page ${p.id} h 必须是 2048`);
  const f = path.join(OUT, p.image);
  if (!fs.existsSync(f)) errors.push(`page ${p.id} 图片不存在：${f}`);
  else totalBytes += fs.statSync(f).size;
  pageById.set(p.id, p);
}

const firstPageBytes = atlas.pages.length ? (() => {
  const f = path.join(OUT, atlas.pages[0].image);
  return fs.existsSync(f) ? fs.statSync(f).size : 0;
})() : 0;

check(!!atlas.actions && typeof atlas.actions === 'object', 'actions 缺失');
for (const a of EXPECTED) {
  const act = atlas.actions?.[a];
  if (!act) { errors.push(`缺少动作：${a}`); continue; }
  check(act.fps === 24, `${a}.fps 必须是 24`);
  check(['cycle', 'pingpong', false].includes(act.loop), `${a}.loop 非法：${act.loop}`);
  check(Array.isArray(act.frames) && act.frames.length >= 42 && act.frames.length <= 60, `${a}.frames 数量应在 42–60`);
  for (const [i, fr] of (act.frames || []).entries()) {
    const p = pageById.get(fr.page);
    if (!p) { errors.push(`${a}#${i} page 不存在：${fr.page}`); continue; }
    check(Array.isArray(fr.rect) && fr.rect.length === 4, `${a}#${i} rect 非法`);
    const [x, y, w, h] = fr.rect;
    check(Number.isInteger(x) && Number.isInteger(y) && Number.isInteger(w) && Number.isInteger(h), `${a}#${i} rect 必须是整数`);
    check(x >= 0 && y >= 0 && x + w <= p.w && y + h <= p.h, `${a}#${i} rect 越界`);
    check(Array.isArray(fr.off) && fr.off.length === 2 && fr.off.every(Number.isFinite), `${a}#${i} off 非法`);
  }
}
const extra = Object.keys(atlas.actions || {}).filter((k) => !EXPECTED.includes(k));
check(extra.length === 0, 'actions 有多余动作：' + extra.join(','));

// 四个数
let metrics = null;
const mf = path.join(OUT, 'metrics.json');
if (fs.existsSync(mf)) metrics = JSON.parse(fs.readFileSync(mf, 'utf8'));
const fmtMiB = (b) => (b / 1024 / 1024).toFixed(2) + 'MiB';
const fmtKB = (b) => (b / 1024).toFixed(0) + 'KB';

console.log('===== atlas.json 校验 =====');
console.log(errors.length ? 'FAIL' : 'PASS', errors.length ? '' : `（${EXPECTED.length} 动作 / ${atlas.pages.length} 页 / ${Object.values(atlas.actions).reduce((s, a) => s + a.frames.length, 0)} 帧）`);
for (const e of errors) console.log('  ERROR', e);
for (const w of warnings) console.log('  WARN ', w);

if (metrics) {
  const v = metrics.variants;
  const rows = [];
  for (const [name, x] of Object.entries(v)) {
    const vals = Object.values(x.psnr);
    const allExact = vals.every((p) => p.losslessExact);
    const worstMean = allExact ? Infinity : Math.min(...vals.map((p) => p.psnrAlignedMean ?? 99));
    const worstMin = allExact ? Infinity : Math.min(...vals.map((p) => p.psnrAlignedMin ?? 99));
    rows.push({ name, total: x.totalBytes, first: x.firstPageBytes, worstMean, worstMin });
  }
  console.log('\n===== 四个数（三个候选）=====');
  console.log('variant   total      first      worstPSNR(mean)  worstPSNR(min)');
  for (const r of rows) {
    const f = (v) => v === Infinity ? 'exact' : String(v);
    console.log(`${r.name.padEnd(9)} ${fmtMiB(r.total).padEnd(10)} ${fmtKB(r.first).padEnd(10)} ${f(r.worstMean).padEnd(16)} ${f(r.worstMin)}`);
  }
  const q90 = rows.find((r) => r.name === 'q90');
  console.log('\n===== 预算对照（q90）=====');
  console.log(`总字节   ${fmtMiB(q90.total)}  <= 5MiB  ${q90.total <= 5 * 1024 * 1024 ? 'PASS' : 'FAIL'}`);
  console.log(`首页字节 ${fmtKB(q90.first)}  <= 0.8MiB ${q90.first <= 0.8 * 1024 * 1024 ? 'PASS' : 'FAIL'}`);
  console.log(`q90 PSNR ${q90.worstMean}dB (动作均值最差)  >= 32dB  ${q90.worstMean >= 32 ? 'PASS' : 'FAIL'}`);
  console.log(`接缝 ratio 见 actions.json / REPORT.md（cycle 动作要求 <=1.5）`);
  console.log('切换无空窗：离线不适用（需要浏览器/CDP，本 spike 未测）');
}

// 接缝 ratio 表（如果 actions.json 在 atlas.json 同目录）
const actionsFile = path.join(path.dirname(ATLAS_FILE), 'actions.json');
if (fs.existsSync(actionsFile)) {
  const act = JSON.parse(fs.readFileSync(actionsFile, 'utf8'));
  console.log('\n===== 接缝 ratio =====');
  console.log('action     source       start len  seamMse  avgFrameDiff ratio  loop');
  for (const a of act.actions) {
    console.log(`${a.action.padEnd(10)} ${String(a.source).padEnd(12)} ${String(a.start).padStart(5)} ${String(a.len).padStart(3)} ` +
      `${String(a.seamMse).padStart(8)} ${String(a.avgFrameDiff).padStart(12)} ${String(a.ratio).padStart(6)} ${a.loop}`);
  }
}
console.log('\n' + (errors.length ? '结论：FAIL' : '结论：PASS（schema 与文件完整）'));
