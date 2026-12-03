#!/usr/bin/env node
/**
 * 第 1 步探针：VP9 alpha 到底保不保得住？
 *
 * 只回答四个问题（全部基于浏览器真实解码，不经 ffmpeg）：
 *   1. 容器/解码器报的时长、分辨率是多少；
 *   2. 源帧率是多少（requestVideoFrameCallback 的 mediaTime 间隔）；
 *   3. 画到 canvas 后 alpha 通道有没有内容（直方图里 a<255 的像素占比）；
 *   4. 半透明像素有没有绿边（g 明显压过 r/b 的像素）。
 *
 * 用法：
 *   node design/runtime-spike/probe.mjs --out <输出目录>
 * 输出：<out>/probe.json
 */

import { mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { startServer, launchChrome, connectPage, pageEval, sleep, HERE, REPO_ROOT } from './lib.mjs';

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const OUT = path.resolve(arg('--out', path.join(HERE, 'out')));
const CLIPS = ['待机', '移动-赶路', '进食-快吃'];

const median = (a) => {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

async function main() {
  await mkdir(OUT, { recursive: true });
  const chromeDir = path.join(OUT, '.chrome-probe');
  await rm(chromeDir, { recursive: true, force: true });
  await mkdir(chromeDir, { recursive: true });

  const server = await startServer({ outDir: OUT });
  const pageUrl = server.url + '/design/runtime-spike/harness.html';
  const cdpPort = 9400 + Math.floor(Math.random() * 200);
  const chrome = launchChrome({ port: cdpPort, userDataDir: chromeDir, url: pageUrl, width: 1200, height: 800 });

  const result = { generatedAt: new Date().toISOString(), chrome, clips: {} };
  let client;
  try {
    client = await connectPage(cdpPort, server.url);
    await client.send('Runtime.enable');
    await pageEval(client, '1'); // 等页面脚本就绪

    for (const name of CLIPS) {
      const url = `${server.url}/pet/${encodeURIComponent('鲨猪-animation')}/${encodeURIComponent(name)}.webm`;
      const meta = await pageEval(client, `Spike.meta(${JSON.stringify(url)})`);
      const times = await pageEval(client, `Spike.playTimes(${JSON.stringify(url)}, 3)`);
      const deltas = [];
      for (let i = 1; i < times.length; i++) deltas.push(+(times[i] - times[i - 1]).toFixed(4));
      const fps = median(deltas) ? +(1 / median(deltas)).toFixed(3) : null;

      // 三处采样：开头 / 中间 / 结尾，避免只测到一帧静止
      const probes = [];
      for (const frac of [0.1, 0.5, 0.9]) {
        const t = +(meta.duration * frac).toFixed(3);
        const f = await pageEval(client, `Spike.frame(${JSON.stringify(url)}, ${t}, {})`);
        probes.push({ t, hist: f.hist, bbox: f.bbox, semi: f.semi, noise: f.noise, green: f.green, greenMax: f.greenMax, greenTransparent: f.greenTransparent, nonEmpty: f.nonEmpty });
      }
      const semiTotal = probes.reduce((s, p) => s + p.semi, 0);
      const greenTotal = probes.reduce((s, p) => s + p.green, 0);
      result.clips[name] = {
        meta,
        rvfcSamples: times.length,
        fps,
        frameDeltaMedian: median(deltas),
        frameDeltaUnique: [...new Set(deltas)].sort((a, b) => a - b).slice(0, 8),
        expectedFrames: fps ? Math.round(meta.duration * fps) : null,
        probes,
        alphaPreserved: semiTotal > 0,
        greenPixels: greenTotal,
        source: `/pet/鲨猪-animation/${name}.webm`,
        bytes: null,
      };
      console.log(`[probe] ${name}: ${meta.w}x${meta.h} ${meta.duration.toFixed(3)}s fps≈${fps} ` +
        `alpha=${semiTotal > 0 ? '有' : '无'} semi=${semiTotal} green=${greenTotal}`);
    }

    // 补文件大小
    const { statSync } = await import('node:fs');
    for (const name of CLIPS) {
      try {
        result.clips[name].bytes = statSync(path.join(REPO_ROOT, 'pet', '鲨猪-animation', name + '.webm')).size;
      } catch { /* ignore */ }
    }
    await pageEval(client, 'Spike.closeAll()');
  } finally {
    try { client && client.close(); } catch { /* ignore */ }
    chrome.kill();
    await sleep(300);
    await server.close();
  }

  const file = path.join(OUT, 'probe.json');
  await writeFile(file, JSON.stringify(result, null, 2), 'utf8');
  console.log('[probe] 写入 ' + file);
}

main().catch((e) => {
  console.error('[probe] 失败：' + (e && e.stack || e));
  process.exitCode = 1;
});
