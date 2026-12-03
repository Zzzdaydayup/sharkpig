#!/usr/bin/env node
/**
 * 循环态像素探针：让宠物演一段**循环**演出（站岗），逐帧采样两个 <video> 的 opacity。
 *
 * 为什么单独一个探针：`flash-probe` 测的是"一次性换片"（6 次不同片段），
 * 而 2026-12-03 用户报的"昏迷循环中间有断层/白闪"发生在**同一片段循环重投**这条路径上——
 * 那条路径之前没有任何像素级验证，所以 bug 溜过去了。
 *
 * 判定（与 flash-probe 同一套口径）：
 *   · blank（空窗）：某一帧两层都不透明 → 会看到页面底色（白闪）；
 *   · overlap（叠影）：两层同时不透明且都停在各自画面 → 拖影；
 *   · 额外记录"前台的片名变化次数"：循环应该每 ~10s 重投一次，次数太少说明循环没在走。
 *
 * 用法：
 *   node scripts/loop-probe.mjs                 # 26 秒，覆盖 2~3 次循环
 *   node scripts/loop-probe.mjs --seconds 40
 *   node scripts/loop-probe.mjs --attach        # 连已开的 Chrome（沿用 flash-probe 的 9222 端口约定）
 */

import { spawn } from 'node:child_process';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = Number(process.env.CDP_PORT || 9332);
const ROUTE = '/sharkpig-games';
const args = process.argv.slice(2);
const SECONDS = Number((args[args.indexOf('--seconds') + 1] || '').match(/^\d+$/) ? args[args.indexOf('--seconds') + 1] : 26);
const ATTACH = args.includes('--attach');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** dsh web 只认带 token 的 URL（裸地址 401）；从日志里取，不打印 */
function webUrl() {
  for (const base of ['http://127.0.0.1:3080']) {
    const log = path.join(os.homedir(), '.dsh', 'dsh-pet', 'dsh-web.log');
    try {
      const txt = readFileSync(log, 'utf8');
      const m = /https?:\/\/127\.0\.0\.1:3080[^\s"'<>]*/.exec(txt);
      if (m) return m[0];
    } catch { /* ignore */ }
    return base;
  }
  return 'http://127.0.0.1:3080';
}

async function openPage() {
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find((t) => t.type === 'page' && String(t.url).includes('127.0.0.1:3080'));
      if (page && page.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch { /* ignore */ }
    await sleep(250);
  }
  throw new Error('找不到页面目标（Chrome 没起来？）');
}

function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.addEventListener('open', () => resolve(ws), { once: true });
    ws.addEventListener('error', () => reject(new Error('websocket 连接失败')), { once: true });
  });
}

const SAMPLER = `
(() => {
  const vs = [...document.querySelectorAll('.dsh-pet-video')];
  if (vs.length < 2) return { ok: false, reason: 'pet-videos-not-found', count: vs.length };
  if (window.__spgSampling) window.__spgStop();
  const op = (el) => { const v = parseFloat(getComputedStyle(el).opacity); return Number.isFinite(v) ? v : 1; };
  const front = () => { const i = vs.findIndex((v) => v.classList.contains('is-front')); return i < 0 ? -1 : i; };
  window.__spgFrames = [];
  let stop = false;
  window.__spgStop = () => { stop = true; };
  window.__spgSampling = true;
  const tick = () => {
    if (stop) { window.__spgSampling = false; return; }
    const f = front();
    let clip = '';
    try { clip = f >= 0 ? decodeURIComponent(String(vs[f].currentSrc || '').split('/').pop()).replace(/\\.webm.*/, '') : ''; } catch { clip = ''; }
    window.__spgFrames.push([Math.round(performance.now()), op(vs[0]), op(vs[1]), f, clip]);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return { ok: true, count: vs.length };
})()`;

async function main() {
  let chrome = null;
  let dir = null;
  if (!ATTACH) {
    dir = mkdtempSync(path.join(os.tmpdir(), 'spg-loop-'));
    chrome = spawn(CHROME, [
      '--headless=new', '--no-sandbox', '--disable-gpu', `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${dir}`, '--window-size=1200,900',
      '--autoplay-policy=no-user-gesture-required', webUrl(),
    ], { stdio: 'ignore' });
  }

  let ws;
  try {
    ws = await connect(await openPage());
    let seq = 0;
    const pending = new Map();
    ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result || m); pending.delete(m.id); }
    });
    const send = (method, params = {}) => new Promise((r) => {
      const id = ++seq; pending.set(id, r); ws.send(JSON.stringify({ id, method, params }));
    });
    const pageExpr = (expr) => send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, timeout: 90_000 })
      .then((r) => {
        if (r.exceptionDetails) throw new Error('页面异常：' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
        return r.result?.value;
      });

    await send('Runtime.enable');

    // 等宠物渲染
    let ready = null;
    for (let i = 0; i < 80 && !ready; i++) {
      ready = await pageExpr('(() => { const n = document.querySelectorAll(".dsh-pet-video").length; return { ok: n >= 2, n }; })()')
        .catch(() => null);
      if (!ready?.ok) { ready = null; await sleep(300); }
    }
    if (!ready) throw new Error('页面里找不到两个 <video>');

    // 开一段专注 → 编排器持站岗租约（loop=true），这才会走"循环重投"路径
    const started = await pageExpr(`(async () => {
      const r = await fetch('${ROUTE}/start', { method: 'POST', headers: {'content-type':'application/json'}, body: JSON.stringify({ focusSec: 900 }) });
      return r.status;
    })()`);
    if (started !== 200) throw new Error('无法开始专注（HTTP ' + started + '）');

    // 等租约真的起来
    let leased = false;
    for (let i = 0; i < 40; i++) {
      const s = await pageExpr(`(async () => (await (await fetch('${ROUTE}/state')).json()).debug?.director?.lease?.clip || '')()`);
      if (s) { leased = true; break; }
      await sleep(250);
    }
    if (!leased) throw new Error('站岗租约没起来');
    const guardClip = await pageExpr(`(async () => (await (await fetch('${ROUTE}/state')).json()).debug?.director?.lease?.clip || '')()`);

    const begun = await pageExpr(SAMPLER);
    if (!begun?.ok) throw new Error('采样器启动失败：' + (begun?.reason || ''));
    await sleep(SECONDS * 1000);
    const frames = await pageExpr('(() => { window.__spgStop(); const f = window.__spgFrames || []; return f; })()');
    await pageExpr(`fetch('${ROUTE}/abandon', { method: 'POST', headers: {'content-type':'application/json'}, body: '{}' })`).catch(() => {});

    // ---------------- 分析
    const EPS = 0.01;
    const blankRuns = [];
    const overlapRuns = [];
    let blank = null;
    let overlap = null;
    let frontChanges = 0;
    let lastFront = -1;
    let lastT = 0;
    const clipsSeen = new Map();
    let offClip = 0;
    for (const [t, a, b, f, clip] of frames) {
      const visA = a >= 1 - EPS;
      const visB = b >= 1 - EPS;
      const dt = Math.max(0, t - lastT);
      if (!visA && !visB) {
        if (!blank) blank = { from: t, frames: 0, ms: 0 };
        blank.frames += 1;
        blank.ms += dt;
      } else if (blank) { blankRuns.push(blank); blank = null; }
      if (visA && visB) {
        if (!overlap) overlap = { from: t, frames: 0, ms: 0 };
        overlap.frames += 1;
        overlap.ms += dt;
      } else if (overlap) { overlapRuns.push(overlap); overlap = null; }
      if (clip) clipsSeen.set(clip, (clipsSeen.get(clip) || 0) + 1);
      if (f !== lastFront) { if (lastFront !== -1) frontChanges += 1; lastFront = f; }
      lastT = t;
    }
    if (blank) blankRuns.push(blank);
    if (overlap) overlapRuns.push(overlap);
    const sum = (rs) => rs.reduce((s, r) => s + r.frames, 0);

    const v2 = { blankRuns: blankRuns.length, blankFrames: sum(blankRuns), overlapRuns: overlapRuns.length, overlapFrames: sum(overlapRuns), frontChanges, offClip, clips: [...clipsSeen.keys()] };
    console.log(`\n[loop-probe] 采样 ${frames.length} 帧 / ${SECONDS}s；前台换层 ${v2.frontChanges} 次（循环应在 ${Math.round(SECONDS / 10)} 次左右）`);
    console.log(`  · 空窗 ${v2.blankRuns} 次，共 ${v2.blankFrames} 帧${blankRuns.length ? '，最长 ' + Math.max(...blankRuns.map((r) => Math.round(r.ms))) + 'ms' : ''}`);
    console.log(`  · 两层同时可见 ${v2.overlapRuns} 次，共 ${v2.overlapFrames} 帧`);
    console.log(`  · 前台出现过的片段：${v2.clips.join(' / ') || '(空)'}；非循环片段 ${v2.offClip} 帧（期望片段「${guardClip}」）`);

    // 客户端把 webm 抓成 blob 再播，currentSrc 是 UUID，认不出片名；所以这里断言「换层次数合理」：
    // 太少 = 没循环；太多 = 循环中间被别的片段插进来（例如待机）。
    const expect = Math.max(1, Math.round(SECONDS / 10));
    const ok = v2.blankFrames === 0 && v2.overlapFrames <= 2
      && v2.frontChanges >= expect - 1 && v2.frontChanges <= expect * 2 + 1;
    console.log('[loop-probe] 判定：' + (ok ? 'PASS（循环无空窗、无拖影、换层次数正常）' : 'FAIL（空窗/拖影/换层次数异常）'));
    process.exitCode = ok ? 0 : 1;
  } catch (e) {
    console.error('[loop-probe] 失败：' + (e && e.message));
    process.exitCode = 1;
  } finally {
    try { ws && ws.close(); } catch { /* ignore */ }
    try { chrome && chrome.kill(); } catch { /* ignore */ }
    await sleep(300);
    try { dir && rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

await main();
