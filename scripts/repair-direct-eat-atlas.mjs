#!/usr/bin/env node
/**
 * 2026-12-25 直接喂接食动画修复：把「进食-张嘴接食」从窗口化搜索留下的 44 帧
 * （源片 28..71 的纯张嘴段）扩回完整 121 帧（0..120），找回合嘴/咀嚼/舔嘴尾段。
 *
 * 为什么是脚本而不是手改 atlas.json：旧 44 帧仍在 p42 上（已验证 = 源帧 28..71），
 * 只需把缺的 77 帧按原 2048 页货架规则装进新页 p49/p50。可复跑（当前帧数不是 44 即报错）。
 *
 * 数据来自旧的 runtime-spike-v2 抽取：--work D:\pet\runtime-spike-v2-work\out
 *   extract.json + raw/进食-张嘴接食.rgba（640x360 RGBA / 121 帧）
 * 用法：
 *   node scripts/repair-direct-eat-atlas.mjs --dry-run
 *   node scripts/repair-direct-eat-atlas.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ATLAS_DIR = path.join(ROOT, 'assets', 'pet', 'atlas');
const ATLAS_JSON = path.join(ATLAS_DIR, 'atlas.json');
const ACTION = '进食-张嘴接食';
const OLD_START = 28;
const OLD_LEN = 44;
const PAGE = 2048;
const PAD = 2;
const DILATE = 2;
const args = process.argv.slice(2);
const arg = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const DRY = args.includes('--dry-run');
const WORK = path.resolve(arg('--work', 'D:/pet/runtime-spike-v2-work/out'));
const FFMPEG = arg('--ffmpeg', process.env.FFMPEG_PATH
  || 'D:/pet/_tools/npm-ffmpeg/node_modules/@ffmpeg-installer/win32-x64/ffmpeg.exe');

const round2 = (v) => Math.round(v * 100) / 100;
const unionOf = (actions) => {
  let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
  for (const a of Object.values(actions)) for (const f of a.frames) {
    const L = -f.off[0], T = -f.off[1];
    l = Math.min(l, L); t = Math.min(t, T);
    r = Math.max(r, L + f.rect[2]); b = Math.max(b, T + f.rect[3]);
  }
  return [l, t, r, b];
};

const atlas = JSON.parse(fs.readFileSync(ATLAS_JSON, 'utf8'));
const action = atlas.actions[ACTION];
if (!action) throw new Error('缺少动作：' + ACTION);
if (action.frames.length !== OLD_LEN) {
  throw new Error(ACTION + ' 当前是 ' + action.frames.length + ' 帧，不是窗口化时的 44 帧；中止以免重复插入');
}
if (atlas.pages.length !== 49) throw new Error('当前应是 49 页，实际 ' + atlas.pages.length + '；先确认是不是已修过');
const extract = JSON.parse(fs.readFileSync(path.join(WORK, 'extract.json'), 'utf8'));
const clip = extract.clips[ACTION];
if (!clip || clip.frames !== 121) throw new Error('extract.json 里找不到 121 帧的 ' + ACTION);
const fmeta = clip.framesMeta;
const anchor = atlas.anchor;
for (let i = 0; i < OLD_LEN; i++) {
  const m = fmeta[OLD_START + i].bbox;
  const want = [round2(anchor[0] - m[0]), round2(anchor[1] - m[1]), m[2], m[3]];
  const f = action.frames[i];
  const got = [f.off[0], f.off[1], f.rect[2], f.rect[3]];
  if (JSON.stringify(want) !== JSON.stringify(got)) {
    throw new Error('旧 44 帧与源帧 28..71 的 bbox 对不上：i=' + i + ' want=' + JSON.stringify(want) + ' got=' + JSON.stringify(got));
  }
}

const missing = [];
for (let i = 0; i < fmeta.length; i++) {
  if (i >= OLD_START && i < OLD_START + OLD_LEN) continue;
  const m = fmeta[i].bbox;
  missing.push({ idx: i, w: m[2], h: m[3] });
}
missing.sort((a, b) => b.h - a.h || b.w - a.w || a.idx - b.idx);

const states = [];
let curPage = null;
const makeState = () => {
  const n = atlas.pages.length + states.length;
  return { id: 'p' + n, image: 'atlas-' + n + '.webp', jobs: [], x: 0, y: 0, lineH: 0 };
};
for (const job of missing) {
  if (!curPage) curPage = makeState();
  if (curPage.x + job.w > PAGE) { curPage.y += curPage.lineH + PAD; curPage.x = 0; curPage.lineH = 0; }
  if (curPage.y + job.h > PAGE) { states.push(curPage); curPage = makeState(); }
  job.rect = [curPage.x, curPage.y, job.w, job.h];
  curPage.x += job.w + PAD;
  curPage.lineH = Math.max(curPage.lineH, job.h);
  curPage.jobs.push(job);
}
if (curPage) states.push(curPage);

const byIdx = new Map();
for (const s of states) for (const j of s.jobs) {
  const m = fmeta[j.idx].bbox;
  byIdx.set(j.idx, { page: s.id, rect: j.rect, off: [round2(anchor[0] - m[0]), round2(anchor[1] - m[1])] });
}
if (byIdx.size !== 77) throw new Error('缺帧列表不是 77：' + byIdx.size);
const newFrames = [];
for (let i = 0; i < fmeta.length; i++) {
  if (i >= OLD_START && i < OLD_START + OLD_LEN) newFrames.push(action.frames[i - OLD_START]);
  else newFrames.push(byIdx.get(i));
}
if (newFrames.some((f) => !f)) throw new Error('拼回 121 帧时出现 undefined');

console.log('[repair] missing sprites=' + missing.length + ' new pages=' + states.length + ' -> '
  + states.map((s) => s.id + '(' + s.jobs.length + '帧)').join(', '));
for (const s of states) console.log('  ' + s.id + ': usedH=' + (s.y + s.lineH) + ' jobs=' + s.jobs.length);
const beforeUnion = unionOf(atlas.actions);

if (DRY) {
  console.log('[repair] dry-run ok; 预计 frame 121 + 新页 ' + states.map((s) => s.image).join(', '));
  process.exit(0);
}

const PNG = await import(pathToFileURL(path.join(ROOT, 'design', 'runtime-spike', 'png.mjs')).href);
const { createCanvas, blitRGBA, encodePng } = PNG;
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
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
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
    filled = next;
  }
}
const raw = fs.readFileSync(path.join(WORK, clip.raw));
const frameBytes = clip.frameBytes;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'spg-direct-eat-atlas-'));
try {
  for (const s of states) {
    const c = createCanvas(PAGE, PAGE);
    for (const j of s.jobs) {
      const m = fmeta[j.idx].bbox;
      const frame = { w: clip.w, h: clip.h, data: raw.subarray(j.idx * frameBytes, (j.idx + 1) * frameBytes) };
      blitRGBA(c, frame, m[0], m[1], m[2], m[3], j.rect[0], j.rect[1], j.rect[2], j.rect[3]);
    }
    const lossy = createCanvas(PAGE, PAGE);
    c.data.copy(lossy.data);
    dilateTransparent(lossy, DILATE);
    const pngFile = path.join(tmp, s.id + '.png');
    fs.writeFileSync(pngFile, encodePng(lossy.data, PAGE, PAGE));
    const outFile = path.join(ATLAS_DIR, s.image);
    const r = spawnSync(FFMPEG, ['-y', '-i', pngFile, '-c:v', 'libwebp', '-lossless', '0',
      '-quality', '90', '-compression_level', '6', '-pix_fmt', 'yuva420p', outFile], { stdio: 'ignore' });
    if (r.status !== 0 || !fs.existsSync(outFile) || fs.statSync(outFile).size === 0) {
      throw new Error('WebP 编码失败：' + s.image + ' status=' + r.status);
    }
    console.log('[repair] wrote ' + s.image + ' ' + fs.statSync(outFile).size + ' B');
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

for (const s of states) atlas.pages.push({ id: s.id, image: s.image, w: PAGE, h: PAGE });
action.loop = false;
action.frames = newFrames;
const afterUnion = unionOf(atlas.actions);
if (JSON.stringify(beforeUnion) !== JSON.stringify(afterUnion)) {
  throw new Error('union 变化了：' + JSON.stringify(beforeUnion) + ' -> ' + JSON.stringify(afterUnion));
}
fs.writeFileSync(ATLAS_JSON, JSON.stringify(atlas, null, 1).replace(/\n/g, '\r\n'), 'utf8');
console.log('[repair] atlas.json updated: ' + ACTION + ' 44 -> ' + newFrames.length + ' 帧，loop=false，pages ' + atlas.pages.length + '，union 不变');
