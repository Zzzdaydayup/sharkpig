#!/usr/bin/env node
/**
 * 抽帧（ffmpeg 后端）—— 本机可执行的那条路。
 *
 * 为什么不是 Chrome：本会话的沙箱禁止子进程创建命名管道，Chrome 在 Mojo 初始化时
 * 直接 FATAL（证据见 REPORT.md「环境阻塞」一节）。Chrome 版抽帧脚本保留在
 * extract-chrome.mjs / harness.html，在普通终端里可跑；这里用 ffmpeg + libvpx-vp9
 * 走同一条语义：解出 VP9 alpha → unpremultiplied RGBA → 逐帧分析。
 *
 * 关键点：ffmpeg 的**原生 vp9 解码器会丢掉 alpha**，必须显式 `-c:v libvpx-vp9`，
 * 否则得到的全是 a=255（绿幕不透明）。这一点本身就是本次 spike 的结论之一。
 *
 * 用法：
 *   node design/runtime-spike/extract.mjs --out <目录> [--ffmpeg <ffmpeg.exe>] [--fps 24]
 * 产出：
 *   <out>/raw/<clip>.rgba        逐帧 unpremultiplied RGBA8
 *   <out>/extract.json           每帧的哈希/包围盒/alpha 统计
 */

import { mkdir, writeFile, stat, open, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { analyzeFrame, dedupe, findLoop } from './metrics.mjs';
import { HERE, REPO_ROOT } from './lib.mjs';

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };

const OUT = path.resolve(arg('--out', path.join(HERE, 'out')));
const FFMPEG = arg('--ffmpeg', process.env.FFMPEG_PATH
  || 'D:\\pet\\_tools\\npm-ffmpeg\\node_modules\\@ffmpeg-installer\\win32-x64\\ffmpeg.exe');
const CLIPS = ['待机', '移动-赶路', '进食-快吃'];
const ANIM_DIR = path.join(REPO_ROOT, 'pet', '鲨猪-animation');

/** 从 ffmpeg 输出的一帧 PNG 头里读宽高（不解码、不依赖图像库）。 */
async function probeSize(src, tmp) {
  const r = spawnSync(FFMPEG, ['-y', '-c:v', 'libvpx-vp9', '-i', src, '-frames:v', '1', '-pix_fmt', 'rgba', tmp], { stdio: 'ignore' });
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

async function main() {
  await mkdir(path.join(OUT, 'raw'), { recursive: true });
  const result = { generatedAt: new Date().toISOString(), decoder: 'ffmpeg/libvpx-vp9', clips: {} };

  for (const name of CLIPS) {
    const src = path.join(ANIM_DIR, name + '.webm');
    if (!existsSync(src)) throw new Error('素材不存在：' + src);
    const tmpPng = path.join(OUT, 'raw', '.probe.png');
    const { w, h } = await probeSize(src, tmpPng);
    const rawPath = path.join(OUT, 'raw', name + '.rgba');
    const info = await decodeRaw(src, rawPath, w, h);
    const srcBytes = (await stat(src)).size;

    const buf = Buffer.alloc(info.frameBytes);
    const prevFrame = Buffer.alloc(info.frameBytes);
    let hasPrev = false;
    const fh = await open(rawPath, 'r');
    const frames = [];
    const histTotal = [0, 0, 0, 0, 0, 0, 0];
    for (let i = 0; i < info.frames; i++) {
      await fh.read(buf, 0, info.frameBytes, i * info.frameBytes);
      const a = analyzeFrame(buf, w, h);
      for (let k = 0; k < 7; k++) histTotal[k] += a.hist[k];
      // 与上一帧的像素差：判断「24fps 里是不是混进了大量近似重复帧」，
      // 这是「连续相同帧去重」拿不到 50% 时唯一还有救的方向
      let meanDiff = null, big8 = 0, big24 = 0;
      if (hasPrev) {
        let sum = 0, n = 0;
        for (let p = 0; p < info.frameBytes; p += 4) {
          if (buf[p + 3] === 0 && prevFrame[p + 3] === 0) continue;
          const d0 = Math.abs(buf[p] - prevFrame[p]);
          const d1 = Math.abs(buf[p + 1] - prevFrame[p + 1]);
          const d2 = Math.abs(buf[p + 2] - prevFrame[p + 2]);
          const d3 = Math.abs(buf[p + 3] - prevFrame[p + 3]);
          const m = Math.max(d0, d1, d2, d3);
          sum += m;
          n++;
          if (m > 8) big8++;
          if (m > 24) big24++;
        }
        meanDiff = n ? +(sum / n).toFixed(3) : 0;
      }
      buf.copy(prevFrame);
      hasPrev = true;
      frames.push({
        i,
        hash: a.hash.toString(16).padStart(8, '0'),
        hash2: a.hash2.toString(16).padStart(8, '0'),
        bbox: a.bbox,
        semi: a.semi,
        noise: a.noise,
        noise2: a.noise2,
        semiAdj: a.semiAdj,
        green: a.green,
        greenVisible: a.greenVisible,
        greenMax: a.greenMax,
        greenTransparent: a.greenTransparent,
        meanSemiAlpha: a.meanSemiAlpha,
        sum: a.sum,
        meanDiff,
        big8,
        big24,
      });
    }
    await fh.close();
    await rm(tmpPng, { force: true });

    const { uniq, holds } = dedupe(frames);
    const loopInfo = findLoop(frames);

    // 三段共用锚点：脚底中心（包围盒底边中点）的逐帧中位数
    const feet = [];
    let ux0 = w, uy0 = h, ux1 = -1, uy1 = -1;
    for (const f of frames) {
      if (!f.bbox) continue;
      const [x, y, bw, bh] = f.bbox;
      feet.push([x + bw / 2, y + bh]);
      ux0 = Math.min(ux0, x); uy0 = Math.min(uy0, y);
      ux1 = Math.max(ux1, x + bw); uy1 = Math.max(uy1, y + bh);
    }
    const med = (arr) => {
      const s = [...arr].sort((a, b) => a - b);
      return s.length ? (s.length % 2 ? s[Math.floor(s.length / 2)] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null;
    };
    const anchor = feet.length ? [med(feet.map((p) => p[0])), med(feet.map((p) => p[1]))] : null;

    result.clips[name] = {
      source: `/pet/鲨猪-animation/${name}.webm`,
      srcBytes,
      w, h,
      durationMs: null,
      frames: info.frames,
      fps: null,
      frameBytes: info.frameBytes,
      rawBytes: info.bytes,
      histTotal,
      unionBBox: feet.length ? [ux0, uy0, ux1 - ux0, uy1 - uy0] : null,
      anchor,
      unique: uniq.length,
      dedupRatio: +(1 - uniq.length / info.frames).toFixed(4),
      uniq,
      holds,
      loop: loopInfo.loop,
      loopBestCandidate: loopInfo.bestCandidate,
      loopTop: loopInfo.top,
      frameStats: frames,
    };
    console.log(`[extract] ${name}: ${w}x${h} frames=${info.frames} unique=${uniq.length} ` +
      `dedup=${(100 * (1 - uniq.length / info.frames)).toFixed(1)}% ` +
      `loop=${loopInfo.loop ? loopInfo.loop.periodFrames + 'f x' + loopInfo.loop.loops : 'none'} ` +
      `bestPeriod=${loopInfo.bestCandidate ? loopInfo.bestCandidate.periodFrames + 'f@' + (loopInfo.bestCandidate.matchRatio * 100).toFixed(1) + '%' : '-'}`);
  }

  // 时长从容器读（Node 侧，避免 ffmpeg 输出重定向）
  const { readWebmMeta } = await import('../../scripts/webm-meta.mjs');
  for (const name of CLIPS) {
    const m = readWebmMeta(path.join(ANIM_DIR, name + '.webm'));
    const c = result.clips[name];
    c.durationMs = m.durationMs;
    c.containerFrames = m.frames;
    c.fps = +(c.frames / (m.durationMs / 1000)).toFixed(3);
  }

  const file = path.join(OUT, 'extract.json');
  await writeFile(file, JSON.stringify(result), 'utf8');
  console.log('[extract] 写入 ' + file);
}

main().catch((e) => {
  console.error('[extract] 失败：' + (e && e.stack || e));
  process.exitCode = 1;
});
