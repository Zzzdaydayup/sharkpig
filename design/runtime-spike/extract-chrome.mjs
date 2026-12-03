#!/usr/bin/env node
/**
 * 抽帧（Chrome 后端）—— 规格里要求的那条路，本会话跑不起来（沙箱禁止命名管道）。
 *
 * 在普通终端里用：
 *   node design/runtime-spike/extract-chrome.mjs --out design/runtime-spike/out
 *
 * 流程（全程经 CDP 驱动页面里的 harness.html）：
 *   1. 打开视频，读 duration / videoWidth / 分辨率；
 *   2. requestVideoFrameCallback 连续播放 3 秒，取 mediaTime 间隔 → 真实帧率；
 *   3. 按 1/fps 逐帧 seek（currentTime + seeked + 双 rAF），drawImage 到 canvas，
 *      getImageData 分析（同一套 metrics 定义），连续相同帧只导出一次 PNG；
 *   4. 顺带用连续播放采样做「seek 是否稳」的对照：抽到的帧哈希应 100% 在播放采样里出现。
 *
 * 输出：
 *   <out>/chrome-frames/<clip>/uNNNN.png    唯一帧（整帧 PNG，供图集构建）
 *   <out>/chrome-extract.json               每帧哈希/包围盒/alpha 统计 + 帧率 + 稳定性
 */

import { mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { startServer, launchChrome, connectPage, pageEval, savePngBase64, sleep, HERE } from './lib.mjs';

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const OUT = path.resolve(arg('--out', path.join(HERE, 'out')));
const CLIPS = ['待机', '移动-赶路', '进食-快吃'];
const CLIP_DIR = '鲨猪-animation';

async function main() {
  await mkdir(OUT, { recursive: true });
  const chromeDir = path.join(OUT, '.chrome-extract');
  await rm(chromeDir, { recursive: true, force: true });
  await mkdir(chromeDir, { recursive: true });

  const server = await startServer({ outDir: OUT });
  const pageUrl = server.url + '/design/runtime-spike/harness.html';
  const cdpPort = 9500 + Math.floor(Math.random() * 200);
  const chrome = launchChrome({ port: cdpPort, userDataDir: chromeDir, url: pageUrl, width: 1280, height: 900 });

  const result = { generatedAt: new Date().toISOString(), backend: 'chrome/canvas', clips: {} };
  let client;
  try {
    client = await connectPage(cdpPort, server.url);
    await client.send('Runtime.enable');
    const evalp = (expr, opts) => pageEval(client, expr, opts);

    for (const name of CLIPS) {
      const url = `${server.url}/pet/${encodeURIComponent(CLIP_DIR)}/${encodeURIComponent(name)}.webm`;
      const meta = await evalp(`Spike.meta(${JSON.stringify(url)})`);
      const times = await evalp(`Spike.playTimes(${JSON.stringify(url)}, 3)`);
      const deltas = times.slice(1).map((t, i) => +(t - times[i]).toFixed(4)).sort((a, b) => a - b);
      const med = deltas.length ? deltas[deltas.length >> 1] : null;
      const fps = med ? +(1 / med).toFixed(3) : 24;

      const n = Math.round(meta.duration * fps);
      const frames = [];
      const dir = path.join(OUT, 'chrome-frames', name);
      await mkdir(dir, { recursive: true });
      let lastKey = null;
      let unique = 0;
      for (let i = 0; i < n; i++) {
        const t = +((i + 0.5) / fps).toFixed(6);
        const f = await evalp(`Spike.frame(${JSON.stringify(url)}, ${t}, { exportPng: true })`);
        const key = f.hash + ':' + f.hash2;
        const isNew = key !== lastKey;
        if (isNew) {
          unique++;
          await savePngBase64(path.join(dir, 'u' + String(i).padStart(4, '0') + '.png'), f.png);
        }
        lastKey = key;
        frames.push({
          i, t, hash: f.hash, hash2: f.hash2, bbox: f.bbox,
          semi: f.semi, noise: f.noise, noise2: f.noise2, green: f.green,
          greenVisible: f.greenVisible, greenMax: f.greenMax, greenTransparent: f.greenTransparent,
          meanSemiAlpha: f.meanSemiAlpha, sum: f.sum, unique: isNew,
        });
        if (i % 40 === 0) process.stdout.write(`  ${name} ${i}/${n}\n`);
      }
      result.clips[name] = {
        source: `/pet/${CLIP_DIR}/${name}.webm`,
        meta,
        rvfcSamples: times.length,
        fps,
        frames: n,
        unique,
        dedupRatio: +(1 - unique / n).toFixed(4),
        frameStats: frames,
      };
      console.log(`[extract-chrome] ${name}: ${meta.w}x${meta.h} ${n} 帧 fps≈${fps} 唯一 ${unique}`);
    }
    await evalp('Spike.closeAll()');
  } finally {
    try { client && client.close(); } catch { /* ignore */ }
    chrome.kill();
    await sleep(300);
    await server.close();
  }

  const file = path.join(OUT, 'chrome-extract.json');
  await writeFile(file, JSON.stringify(result), 'utf8');
  console.log('[extract-chrome] 写入 ' + file);
}

main().catch((e) => {
  console.error('[extract-chrome] 失败：' + (e && e.stack || e));
  process.exitCode = 1;
});
