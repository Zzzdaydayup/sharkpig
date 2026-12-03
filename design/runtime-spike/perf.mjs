#!/usr/bin/env node
/**
 * 性能采样（需要能启动 Chrome；本会话沙箱下 Chrome 起不来，见 REPORT「环境阻塞」）。
 *
 * 做法：
 *   1. 无头 Chrome 打开 preview.html?atlas=<图集>，等 Preview.ready；
 *   2. 静止 10 秒：CDP Performance.getMetrics 前后各取一次，ΔTaskDuration / Δwall = 主线程占用；
 *   3. 播放 10 秒：同样采样，并从页面读每帧绘制耗时（drawImage 三层合成）；
 *   4. 截一张预览页截图（shot-d-preview-live.png）。
 *
 * 判据：
 *   · 单帧绘制 < 4ms（p95 为准，max 也报）；
 *   · 播放时 rAF 间隔中位数 ≈ 16.7ms（≈60fps）；
 *   · 静止时主线程 TaskDuration 占比 < 1%。
 *
 * 用法：
 *   node design/runtime-spike/perf.mjs --out <目录>
 *   node design/runtime-spike/perf.mjs --out <目录> --atlas /out/atlas.json
 */

import { mkdir, writeFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { startServer, launchChrome, connectPage, pageEval, sleep, HERE } from './lib.mjs';

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const OUT = path.resolve(arg('--out', path.join(HERE, 'out')));
const ATLAS = arg('--atlas', '/out/atlas.json');
const SAMPLE_MS = Number(arg('--ms', '10000'));

const metrics = (send) => send('Performance.getMetrics').then((r) => Object.fromEntries(r.metrics.map((m) => [m.name, m.value])));
const delta = (a, b, k) => b[k] - a[k];

async function sample(send, ms) {
  const m0 = await metrics(send);
  const t0 = Date.now();
  await sleep(ms);
  const m1 = await metrics(send);
  const wall = (Date.now() - t0) / 1000;
  return {
    wall,
    task: +delta(m0, m1, 'TaskDuration').toFixed(4),
    script: +delta(m0, m1, 'ScriptDuration').toFixed(4),
    layout: +delta(m0, m1, 'LayoutDuration').toFixed(4),
    recalc: +delta(m0, m1, 'RecalcStyleDuration').toFixed(4),
    frames: m1.Frames - m0.Frames,
    taskPct: +(delta(m0, m1, 'TaskDuration') / wall * 100).toFixed(2),
  };
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const profile = path.join(OUT, '.chrome-perf');
  await rm(profile, { recursive: true, force: true });
  await mkdir(profile, { recursive: true });

  const server = await startServer({ outDir: OUT });
  const pageUrl = `${server.url}/design/runtime-spike/preview.html?atlas=${encodeURIComponent(ATLAS)}`;
  const cdpPort = 9600 + Math.floor(Math.random() * 200);
  const chrome = launchChrome({
    port: cdpPort, userDataDir: profile, url: pageUrl, width: 1920, height: 1080,
  });

  const result = { generatedAt: new Date().toISOString(), atlas: ATLAS, window: [1920, 1080] };
  let client;
  try {
    client = await connectPage(cdpPort, server.url);
    await client.send('Runtime.enable');
    await client.send('Page.enable');
    await client.send('Performance.enable');
    // 等图集加载
    for (let i = 0; i < 100; i++) {
      const ready = await pageEval(client, 'window.Preview && Preview.ready', { awaitPromise: false });
      if (ready) break;
      await sleep(100);
    }
    const err = await pageEval(client, 'window.__previewError || null', { awaitPromise: false });
    if (err) throw new Error('预览页报错：' + err);

    // 1) 静止（不排 rAF，不重绘）
    await pageEval(client, 'Preview.setMode("idle")', { awaitPromise: false });
    await sleep(500);
    await pageEval(client, 'Preview.reset()', { awaitPromise: false });
    result.idle = await sample(client.send.bind(client), SAMPLE_MS);
    result.idle.pageStats = await pageEval(client, 'Preview.stats()');
    result.idle.canvas = result.idle.pageStats.canvas;

    // 2) 播放
    await pageEval(client, 'Preview.reset(); Preview.setMode("cycle")', { awaitPromise: false });
    await sleep(500);
    const play = await sample(client.send.bind(client), SAMPLE_MS);
    const stats = await pageEval(client, 'Preview.stats()');
    result.play = { ...play, drawMs: { mean: stats.drawMean, p50: stats.drawP50, p95: stats.drawP95, max: stats.drawMax }, frameDtMean: stats.frameDtMean, frameDtP95: stats.frameDtP95, frames: stats.frames };

    // 3) 截图（预览页真实截图）
    const shot = await client.send('Page.captureScreenshot', { format: 'png' });
    await writeFile(path.join(OUT, 'shot-d-preview-live.png'), Buffer.from(shot.data, 'base64'));

    // 4) 结论
    const verdict = {
      drawUnder4ms: result.play.drawMs.p95 != null && result.play.drawMs.p95 < 4,
      sixtyFps: result.play.frameDtMean != null && result.play.frameDtMean < 18.5,
      idleUnder1pct: result.idle.taskPct < 1,
    };
    result.verdict = verdict;
    console.log(JSON.stringify(result, null, 2));
    await writeFile(path.join(OUT, 'perf.json'), JSON.stringify(result, null, 2), 'utf8');
    process.exitCode = Object.values(verdict).every(Boolean) ? 0 : 1;
  } finally {
    try { client && client.close(); } catch { /* ignore */ }
    chrome.kill();
    await sleep(300);
    await server.close();
  }
}

main().catch((e) => {
  console.error('[perf] 失败：' + (e && e.stack || e));
  process.exitCode = 1;
});
