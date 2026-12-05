#!/usr/bin/env node
/**
 * S1b · 第 1 步：解码 11 段候选源（9 个动作 + walk 的 3 支候选里除重复者外全部）。
 *
 * 关键点（来自 S1 实测，不重复调研）：
 *   · 必须 `-c:v libvpx-vp9`；ffmpeg 原生 vp9 解码器会**静默丢掉 alpha**。
 *   · 源素材是 640×360 / 24fps / VP9 + WebM alpha；这里按原生帧解码（不重采样）。
 *   · 只做「逐帧 alpha 包围盒 + 脚底中心」，窗口搜索在 window-search.mjs 里做。
 *
 * 用法：
 *   node design/runtime-spike-v2/extract.mjs --out D:\pet\runtime-spike-v2-work\out
 * 产出：
 *   <out>/raw/<clip>.rgba      逐帧 unpremultiplied RGBA8
 *   <out>/extract.json         每段元信息 + 逐帧 bbox + 锚点
 */

import { mkdir, writeFile, stat, open, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '..', '..');
const ANIM_DIR = path.join(REPO_ROOT, 'pet', '鲨猪-animation');

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const OUT = path.resolve(arg('--out', 'D:\\pet\\runtime-spike-v2-work\\out'));
const FFMPEG = arg('--ffmpeg', process.env.FFMPEG_PATH
  || 'D:\\pet\\_tools\\npm-ffmpeg\\node_modules\\@ffmpeg-installer\\win32-x64\\ffmpeg.exe');

/**
 * 要解码的源片段。action 是最终动作名；walk 有三支候选（walk:true），
 * 由 window-search 选 ratio 最小且动作可辨认的一支。
 */
export const SOURCE_CLIPS = [
  { action: 'idle', clip: '待机' },
  { action: 'walk', clip: '移动-赶路', walkCandidate: true },
  { action: 'walk', clip: '移动-小跑', walkCandidate: true },
  { action: 'walk', clip: '移动-摇摆走', walkCandidate: true },
  { action: 'eat', clip: '进食-快吃' },
  { action: 'react', clip: '点击回应-挥手' },
  { action: 'work', clip: '工作状态-忙碌' },
  { action: 'wait', clip: '工作状态-等待' },
  { action: 'sleep', clip: '状态-昏迷-循环' },
  { action: 'stretch', clip: '小动作-伸懒腰' },
  { action: 'celebrate', clip: '玩耍-鼓掌' },
  // R6-A 长尾动作（2026-12-05）：让"活着的室友"有更多可演的东西。
  // 全部来自旧 45 段 webm；窗口由 window-search 自动选 42–60 帧短循环。
  { action: 'scratch', clip: '小动作-挠头' },
  { action: 'pat', clip: '小动作-拍拍肚子' },
  { action: 'shake', clip: '小动作-抖抖身体' },
  { action: 'lookup', clip: '小动作-抬头看天' },
  { action: 'hop', clip: '玩耍-原地蹦两下' },
  { action: 'shy', clip: '点击回应-害羞' },
  { action: 'tilt', clip: '点击回应-歪头卖萌' },
  { action: 'aftertaste', clip: '吃什么-舔嘴回味-短' },
];

/** 从 ffmpeg 输出的单帧 PNG 头里读宽高（不解码、不依赖图像库）。 */
async function probeSize(src, tmp) {
  const r = spawnSync(FFMPEG, ['-y', '-c:v', 'libvpx-vp9', '-i', src,
    '-frames:v', '1', '-pix_fmt', 'rgba', tmp], { stdio: 'ignore' });
  if (r.status !== 0 || !existsSync(tmp)) throw new Error('ffmpeg 单帧探测失败：' + src);
  const fh = await open(tmp, 'r');
  const buf = Buffer.alloc(33);
  await fh.read(buf, 0, 33, 0);
  await fh.close();
  if (buf.slice(1, 4).toString('latin1') !== 'PNG') throw new Error('不是 PNG：' + tmp);
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

async function decodeRaw(src, dst, w, h) {
  // -vsync 0：一帧不丢、不补；libvpx-vp9 才认 WebM alpha
  const r = spawnSync(FFMPEG, [
    '-y', '-c:v', 'libvpx-vp9', '-i', src,
    '-f', 'rawvideo', '-pix_fmt', 'rgba', '-vsync', '0', dst,
  ], { stdio: 'ignore' });
  if (r.status !== 0) throw new Error('ffmpeg 解码失败：' + src);
  const st = await stat(dst);
  const frameBytes = w * h * 4;
  if (st.size % frameBytes !== 0) throw new Error(`raw 大小 ${st.size} 不是帧长 ${frameBytes} 的整数倍`);
  return { frames: st.size / frameBytes, frameBytes, bytes: st.size };
}

/** 逐帧 alpha 包围盒：紧裁，并用脚底中心（bbox 底边中点）算每段锚点。 */
function scanFrame(buf, w, h) {
  const px = w * h;
  const u32 = new Uint32Array(buf.buffer, buf.byteOffset, px);
  let x0 = w, y0 = h, x1 = -1, y1 = -1, opaque = 0, semi = 0, sum = 0;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const a = u32[row + x] >>> 24;
      if (a === 0) continue;
      sum += a;
      if (a === 255) opaque++; else semi++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  const bbox = x1 < 0 ? null : [x0, y0, x1 - x0 + 1, y1 - y0 + 1];
  return { bbox, opaque, semi, alphaSum: sum };
}

const med = (arr) => {
  const s = [...arr].sort((a, b) => a - b);
  return s.length ? (s.length % 2 ? s[Math.floor(s.length / 2)] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null;
};

async function main() {
  await mkdir(path.join(OUT, 'raw'), { recursive: true });
  const result = {
    generatedAt: new Date().toISOString(),
    decoder: 'ffmpeg/libvpx-vp9',
    sourceSize: [640, 360],
    fps: 24,
    sourceClips: SOURCE_CLIPS,
    clips: {},
  };

  for (const entry of SOURCE_CLIPS) {
    const name = entry.clip;
    const src = path.join(ANIM_DIR, name + '.webm');
    if (!existsSync(src)) throw new Error('素材不存在：' + src);

    const tmpPng = path.join(OUT, 'raw', '.probe.png');
    const { w, h } = await probeSize(src, tmpPng);
    const rawPath = path.join(OUT, 'raw', name + '.rgba');
    const info = await decodeRaw(src, rawPath, w, h);
    const srcBytes = (await stat(src)).size;

    const buf = Buffer.alloc(info.frameBytes);
    const fh = await open(rawPath, 'r');
    const frames = [];
    let ux0 = w, uy0 = h, ux1 = -1, uy1 = -1;
    const feet = [];
    for (let i = 0; i < info.frames; i++) {
      await fh.read(buf, 0, info.frameBytes, i * info.frameBytes);
      const s = scanFrame(buf, w, h);
      frames.push({ i, bbox: s.bbox, opaque: s.opaque, semi: s.semi, alphaSum: s.alphaSum });
      if (s.bbox) {
        const [bx, by, bw, bh] = s.bbox;
        feet.push([bx + bw / 2, by + bh]);
        ux0 = Math.min(ux0, bx); uy0 = Math.min(uy0, by);
        ux1 = Math.max(ux1, bx + bw); uy1 = Math.max(uy1, by + bh);
      }
    }
    await fh.close();
    await rm(tmpPng, { force: true });

    const anchor = feet.length ? [med(feet.map((p) => p[0])), med(feet.map((p) => p[1]))] : null;
    const footSpread = feet.length ? {
      xMin: Math.min(...feet.map((p) => p[0])), xMax: Math.max(...feet.map((p) => p[0])),
      yMin: Math.min(...feet.map((p) => p[1])), yMax: Math.max(...feet.map((p) => p[1])),
    } : null;

    result.clips[name] = {
      action: entry.action,
      walkCandidate: !!entry.walkCandidate,
      source: `pet/鲨猪-animation/${name}.webm`,
      srcBytes,
      w, h,
      frames: info.frames,
      frameBytes: info.frameBytes,
      rawBytes: info.bytes,
      raw: `raw/${name}.rgba`,
      unionBBox: feet.length ? [ux0, uy0, ux1 - ux0, uy1 - uy0] : null,
      anchor,
      footSpread,
      framesMeta: frames,
    };
    console.log(`[extract] ${name} (${entry.action}): ${w}x${h} frames=${info.frames} ` +
      `union=${result.clips[name].unionBBox.join(',')} anchor=(${anchor[0].toFixed(2)},${anchor[1].toFixed(2)})`);
  }

  // 容器时长 / 帧数（纯 Node 读 EBML，不解码）
  const { readWebmMeta } = await import(pathToFileURL(path.join(REPO_ROOT, 'scripts', 'webm-meta.mjs')).href);
  for (const entry of SOURCE_CLIPS) {
    const c = result.clips[entry.clip];
    const m = readWebmMeta(path.join(ANIM_DIR, entry.clip + '.webm'));
    c.durationMs = m.durationMs;
    c.containerFrames = m.frames;
    c.fps = +(c.frames / (m.durationMs / 1000)).toFixed(3);
    if (Math.abs(c.frames - m.frames) > 1) {
      c.frameCountWarning = `解码 ${c.frames} 帧 vs 容器 ${m.frames} 帧`;
    }
  }

  const file = path.join(OUT, 'extract.json');
  await writeFile(file, JSON.stringify(result, null, 1), 'utf8');
  console.log('[extract] 写入 ' + file);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error('[extract] 失败：' + (e && e.stack || e));
    process.exitCode = 1;
  });
}
