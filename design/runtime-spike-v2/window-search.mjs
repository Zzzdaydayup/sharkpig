#!/usr/bin/env node
/**
 * S1b · 第 2 步：在每段 42–60 帧的窗口里找「短循环」。
 *
 * 目标：让「首帧 vs 末帧之后一帧」的接缝最小，同时窗口内必须有足够运动
 *       （否则会选到一段几乎静止的画面，接缝当然小，但不是好循环）。
 *
 * 定义（与报告一致）：
 *   · seamMse       = MSE(frame[start], frame[start+len])，全分辨率 RGBA；
 *   · avgFrameDiff  = 窗口内相邻帧 MSE 的均值（同口径，平方差）；
 *   · ratio         = seamMse / avgFrameDiff；≤1.5 记 cycle，否则 ping-pong。
 *   · 两帧 alpha 都为 0 的像素不参与（透明区的绿幕 RGB 没有比较意义，同 S1）。
 *
 * 搜索先在 4× 下采样（160×90）上枚举，再对候选做全分辨率精算。
 * 运动下限 = max(1.5, 0.5 × 该段相邻帧 MSE 中位数)——防止选到静止段，
 * 同时允许「昏迷」这种本来就慢的动作选到相对有运动的窗口。
 *
 * 用法：
 *   node design/runtime-spike-v2/window-search.mjs --out D:\pet\runtime-spike-v2-work\out
 * 产出：<out>/windows.json
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const OUT = path.resolve(arg('--out', 'D:\\pet\\runtime-spike-v2-work\\out'));
const MIN_LEN = Number(arg('--min-len', '42'));
const MAX_LEN = Number(arg('--max-len', '60'));
const REFINE = Number(arg('--refine', '80'));
// walk 默认用 PM 拍板的 移动-赶路（腿/手臂摆动更可读）；传 --walk-clip 移动-摇摆走
// 可回到「机械 ratio 最小」的旧选择。其它动作仍按 min-seam 自动选。
const WALK_CLIP = arg('--walk-clip', '移动-赶路');

const extract = JSON.parse(fs.readFileSync(path.join(OUT, 'extract.json'), 'utf8'));
const CLIPS = extract.clips;
const ACTIONS = {};
for (const e of extract.sourceClips) {
  if (e.walkCandidate) {
    (ACTIONS.walk ||= { action: 'walk', candidates: [] }).candidates.push(e.clip);
  } else {
    ACTIONS[e.action] = { action: e.action, clip: e.clip };
  }
}

const DS = 4;
const dsW = (w) => Math.ceil(w / DS);
const dsH = (h) => Math.ceil(h / DS);

function buildFeatures(raw, clip) {
  const { w, h, frames, frameBytes } = clip;
  const dw = dsW(w), dh = dsH(h);
  const n = dw * dh;
  const feats = [];
  for (let f = 0; f < frames; f++) {
    const u32 = new Uint32Array(raw.buffer, raw.byteOffset + f * frameBytes, w * h);
    const ds = new Uint32Array(n);
    for (let y = 0; y < dh; y++) {
      const sy = y * DS;
      const row = sy * w;
      for (let x = 0; x < dw; x++) ds[y * dw + x] = u32[row + x * DS];
    }
    feats.push(ds);
  }
  return { feats, dw, dh };
}

function mseDs(a, b) {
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

function mseFull(a, b) {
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

const median = (arr) => {
  const s = Float64Array.from(arr).sort();
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : 0;
};

/** 对一段做完整搜索；返回所有候选（含全分辨率精算结果）。 */
function searchClip(clipName) {
  const clip = CLIPS[clipName];
  const raw = fs.readFileSync(path.join(OUT, clip.raw));
  const { w, h, frames, frameBytes } = clip;
  const pxPerFrame = w * h;

  const { feats } = buildFeatures(raw, clip);
  const pairDs = new Float64Array(frames - 1);
  for (let j = 0; j < frames - 1; j++) pairDs[j] = mseDs(feats[j], feats[j + 1]);
  const prefixDs = new Float64Array(frames);
  for (let j = 0; j < frames - 1; j++) prefixDs[j + 1] = prefixDs[j] + pairDs[j];

  const clipMedianDs = median(pairDs);
  const motionFloorDs = Math.max(1.5, 0.5 * clipMedianDs);

  // 候选：先粗排 seam，再精算前 REFINE 个
  const coarse = [];
  for (let len = MIN_LEN; len <= MAX_LEN; len++) {
    for (let start = 0; start + len < frames; start++) {
      const seam = mseDs(feats[start], feats[start + len]);
      const motion = (prefixDs[start + len - 1] - prefixDs[start]) / (len - 1);
      if (motion < motionFloorDs) continue;
      coarse.push({ start, len, seamDs: seam, motionDs: motion, ratioDs: seam / motion });
    }
  }
  coarse.sort((a, b) => a.seamDs - b.seamDs || a.start - b.start || a.len - b.len);

  // 全分辨率相邻帧 MSE（一次算好，供所有候选复用）
  const pairFull = new Float64Array(frames - 1);
  for (let j = 0; j < frames - 1; j++) {
    const a = new Uint32Array(raw.buffer, raw.byteOffset + j * frameBytes, pxPerFrame);
    const b = new Uint32Array(raw.buffer, raw.byteOffset + (j + 1) * frameBytes, pxPerFrame);
    pairFull[j] = mseFull(a, b);
  }
  const prefixFull = new Float64Array(frames);
  for (let j = 0; j < frames - 1; j++) prefixFull[j + 1] = prefixFull[j] + pairFull[j];
  const clipMedianFull = median(pairFull);
  const motionFloorFull = Math.max(1.5, 0.5 * clipMedianFull);

  const refined = [];
  for (const c of coarse.slice(0, REFINE)) {
    const a = new Uint32Array(raw.buffer, raw.byteOffset + c.start * frameBytes, pxPerFrame);
    const b = new Uint32Array(raw.buffer, raw.byteOffset + (c.start + c.len) * frameBytes, pxPerFrame);
    const seamFull = mseFull(a, b);
    const motionFull = (prefixFull[c.start + c.len - 1] - prefixFull[c.start]) / (c.len - 1);
    refined.push({
      start: c.start,
      len: c.len,
      end: c.start + c.len - 1,
      seamMse: +seamFull.toFixed(3),
      avgFrameDiff: +motionFull.toFixed(3),
      ratio: +(seamFull / motionFull).toFixed(3),
      motionOk: motionFull >= motionFloorFull,
      timeSec: +((c.start + c.len / 2) / 24).toFixed(2),
    });
  }
  // 精算候选里重新按 seam 排序（取粗排前 REFINE，个别会被挤出真最优，报告里注明）
  refined.sort((a, b) => a.seamMse - b.seamMse || a.start - b.start);
  const valid = refined.filter((c) => c.motionOk);

  return {
    clip: clipName,
    action: clip.action,
    frames,
    durationMs: clip.durationMs,
    clipMedianPairMse: +clipMedianFull.toFixed(3),
    motionFloor: +motionFloorFull.toFixed(3),
    candidatesEvaluated: coarse.length,
    refined: valid.slice(0, 12),
    bestByRatio: [...valid].sort((a, b) => a.ratio - b.ratio || a.seamMse - b.seamMse)[0] || null,
    bestBySeam: valid[0] || null,
    raw,
  };
}

function loopKind(ratio) { return ratio <= 1.5 ? 'cycle' : 'pingpong'; }

const result = {
  generatedAt: new Date().toISOString(),
  params: {
    fps: extract.fps,
    minLen: MIN_LEN, maxLen: MAX_LEN,
    minSec: +(MIN_LEN / extract.fps).toFixed(2),
    maxSec: +(MAX_LEN / extract.fps).toFixed(2),
    metric: 'MSE over RGBA (both-alpha-0 skipped); seamMse = MSE(first, frameAfterLast); avgFrameDiff = mean adjacent MSE; ratio = seam/avg; ratio<=1.5 => cycle else pingpong',
    motionFloor: 'max(1.5, 0.5 * clip median adjacent-frame MSE)',
    search: '4x downsample enumeration (160x90), top-80 refined at full 640x360',
  },
  actions: {},
  walk: null,
};

// --- 除 walk 外的全部动作（新增动作只改 extract.mjs 的 SOURCE_CLIPS） ---
const fixed = Object.keys(ACTIONS).filter((action) => action !== 'walk');
for (const action of fixed) {
  const entry = ACTIONS[action];
  if (!entry) throw new Error('缺少动作映射：' + action);
  const s = searchClip(entry.clip);
  const best = s.bestBySeam;
  if (!best) {
    // R70：退出/转场类片段本来就没有可循环窗口（状态-好饱-退出 等）。
    // 动作菜单里它们按一次性播放（loop:false），不再让整条打包流水线失败。
    const total = CLIPS[entry.clip].frames;
    const len = Math.min(total, MAX_LEN);
    result.actions[action] = {
      action,
      clip: entry.clip,
      start: 0,
      len,
      end: len - 1,
      seamMse: null,
      avgFrameDiff: null,
      ratio: null,
      loop: false,
      selection: 'fallback: 无可循环窗口，一次性播放',
      clipMedianPairMse: s.clipMedianPairMse,
      motionFloor: s.motionFloor,
      windowMotionVsMedian: null,
      candidatesEvaluated: s.candidatesEvaluated,
      topCandidates: s.refined,
      bestByRatio: s.bestByRatio,
    };
    console.log(`[window] ${action.padEnd(9)} <- ${entry.clip.padEnd(8)} full=${len} => once（无循环窗口）`);
    continue;
  }
  result.actions[action] = {
    action,
    clip: entry.clip,
    start: best.start,
    len: best.len,
    end: best.end,
    seamMse: best.seamMse,
    avgFrameDiff: best.avgFrameDiff,
    ratio: best.ratio,
    loop: loopKind(best.ratio),
    selection: 'min-seam (motion floor met)',
    clipMedianPairMse: s.clipMedianPairMse,
    motionFloor: s.motionFloor,
    windowMotionVsMedian: +(best.avgFrameDiff / s.clipMedianPairMse).toFixed(2),
    candidatesEvaluated: s.candidatesEvaluated,
    topCandidates: s.refined,
    bestByRatio: s.bestByRatio,
  };
  console.log(`[window] ${action.padEnd(9)} <- ${entry.clip.padEnd(8)} start=${best.start} len=${best.len} ` +
    `seam=${best.seamMse} avg=${best.avgFrameDiff} ratio=${best.ratio} => ${loopKind(best.ratio)}`);
}

// --- walk：三支候选各搜一遍，选 ratio 最小（且运动足够）的一支 ---
const walkRuns = [];
for (const clipName of ACTIONS.walk.candidates) {
  const s = searchClip(clipName);
  const best = s.bestBySeam;
  const bestRatio = s.bestByRatio;
  if (!best) throw new Error('walk 候选没有合格窗口：' + clipName);
  // 选 ratio 最小（并列时 seam 小者）；同时要求窗口运动达到该段中位数的 40%，
  // 避免为了 ratio 选到一段几乎不动的「假循环」。
  const pick = (s.refined.filter((c) => c.avgFrameDiff >= 0.4 * s.clipMedianPairMse)
    .sort((a, b) => a.ratio - b.ratio || a.seamMse - b.seamMse)[0]) || bestRatio || best;
  walkRuns.push({ clip: clipName, pick, best, bestRatio, candidates: s.refined, clipMedianPairMse: s.clipMedianPairMse, motionFloor: s.motionFloor });
}
walkRuns.sort((a, b) => a.pick.ratio - b.pick.ratio || a.pick.seamMse - b.pick.seamMse);
const chosenWalk = walkRuns.find((r) => r.clip === WALK_CLIP) || walkRuns[0];
const walkSelection = chosenWalk.clip === walkRuns[0].clip
  ? 'min ratio among 3 walk candidates (window motion >= 40% of clip median)'
  : `PM override: ${chosenWalk.clip}（机械 min-ratio 会选 ${walkRuns[0].clip} ${walkRuns[0].pick.ratio}；PM 判定横穿像滑行）`;
result.walk = {
  chosen: chosenWalk.clip,
  selection: walkSelection,
  requestedWalkClip: WALK_CLIP,
  mechanicalMinRatio: walkRuns[0].clip,
  comparisons: walkRuns.map((r) => ({
    clip: r.clip,
    start: r.pick.start, len: r.pick.len, end: r.pick.end,
    seamMse: r.pick.seamMse, avgFrameDiff: r.pick.avgFrameDiff, ratio: r.pick.ratio,
    loop: loopKind(r.pick.ratio),
    motionVsMedian: +(r.pick.avgFrameDiff / r.clipMedianPairMse).toFixed(2),
    topCandidates: r.candidates.slice(0, 6),
  })),
};
result.actions.walk = {
  action: 'walk',
  clip: chosenWalk.clip,
  start: chosenWalk.pick.start,
  len: chosenWalk.pick.len,
  end: chosenWalk.pick.end,
  seamMse: chosenWalk.pick.seamMse,
  avgFrameDiff: chosenWalk.pick.avgFrameDiff,
  ratio: chosenWalk.pick.ratio,
  loop: loopKind(chosenWalk.pick.ratio),
  selection: result.walk.selection,
  clipMedianPairMse: chosenWalk.clipMedianPairMse,
  motionFloor: chosenWalk.motionFloor,
  windowMotionVsMedian: +(chosenWalk.pick.avgFrameDiff / chosenWalk.clipMedianPairMse).toFixed(2),
  candidatesEvaluated: chosenWalk.candidates.length,
  topCandidates: chosenWalk.candidates.slice(0, 12),
  alternatives: result.walk.comparisons,
};
console.log(`[window] walk      <- ${chosenWalk.clip} start=${chosenWalk.pick.start} len=${chosenWalk.pick.len} ` +
  `seam=${chosenWalk.pick.seamMse} avg=${chosenWalk.pick.avgFrameDiff} ratio=${chosenWalk.pick.ratio} => ${loopKind(chosenWalk.pick.ratio)}`);

fs.writeFileSync(path.join(OUT, 'windows.json'), JSON.stringify(result, null, 1), 'utf8');
console.log('[window] 写入 ' + path.join(OUT, 'windows.json'));
