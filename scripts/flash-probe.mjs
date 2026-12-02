#!/usr/bin/env node
/**
 * 白闪探针：用 CDP 驱动真实 Chromium，逐帧采样两个 <video> 的 opacity。
 *
 * 判据（比"看起来像闪"可测）：
 *   · 空窗 blank —— 两层同时不可见。此时露出的就是页面底色（浅色主题下=白闪）。
 *   · 叠影 overlap —— 两层同时可见且帧不同，会看到两只猪/重影。
 * 健康标准：blank = 0；overlap 允许存在（新层压旧层时必然同时可见），但必须是"新层在上面"。
 *
 * 它会跑两轮：
 *   1) 当前实现（v2：先加新层、首帧后撤旧层）
 *   2) 把 __spgReveal 临时换成旧行为（rAF×2 才加类 + 立即摘旧层）——用来证明探针**真的能看见**那个 bug
 * 第二轮必须 blank > 0，否则说明探针是瞎的（比如页面压根没换过片段）。
 *
 * 用法：
 *   node scripts/flash-probe.mjs                     # 默认 3080 + 系统 Chrome
 *   node scripts/flash-probe.mjs --switches 4
 *   node scripts/flash-probe.mjs --chrome "C:/.../chrome.exe"
 *
 * 注意：它会向正在跑的 DSH 实例发几次 /anim（宠物会真的换动作几秒钟），结束时回到「待机」。
 */

import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const BASE = arg('--url', 'http://127.0.0.1:3080');
const SWITCHES = Number(arg('--switches', '6'));
const PORT = Number(arg('--cdp-port', '9333'));
const CHROME = arg('--chrome', process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe');
const ROUTE = '/dsh-pet-7340';
const CLIPS = ['点击回应-挥手', '待机', '点击回应-比心', '待机', '小动作-拍拍肚子', '待机', '点击回应-害羞', '待机'];

/**
 * dsh web 只认启动时打印的带 token 的 URL（裸地址返回 401）。
 * 这里从 `~/.dsh/dsh-pet/dsh-web.log` 把它取出来，**不打印**（避免 token 进日志/终端）。
 */
function resolveUrl() {
  if (/[?&](token|t)=/.test(BASE)) return BASE;
  try {
    const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
    const log = readFileSync(path.join(home, 'dsh-pet', 'dsh-web.log'), 'utf8');
    const m = /https?:\/\/127\.0\.0\.1:3080[^\s"'<>]*/.exec(log);
    if (m) {
      const u = m[0];
      const base = new URL(BASE);
      const real = new URL(u);
      if (real.port === base.port) return u;
    }
  } catch { /* 没日志就按裸地址试 */ }
  return BASE;
}
const PAGE_URL = resolveUrl();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function cdp(ws) {
  let seq = 0;
  const waiters = new Map();
  ws.addEventListener('message', (ev) => {
    let msg;
    try { msg = JSON.parse(typeof ev.data === 'string' ? ev.data : String(ev.data)); } catch { return; }
    if (msg.id && waiters.has(msg.id)) {
      const { resolve, reject } = waiters.get(msg.id);
      waiters.delete(msg.id);
      msg.error ? reject(new Error(msg.method + ': ' + msg.error.message)) : resolve(msg.result);
    }
  });
  return (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq;
    waiters.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

async function wsUrl() {
  for (let i = 0; i < 120; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find((t) => t.type === 'page' && String(t.url || '').startsWith(BASE));
      if (page && page.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch { /* 还没起来 */ }
    await sleep(250);
  }
  throw new Error('CDP 端口没有出现可用的 page target');
}

async function openWs(url) {
  const ws = new WebSocket(url);
  await new Promise((res, rej) => {
    ws.addEventListener('open', res, { once: true });
    ws.addEventListener('error', () => rej(new Error('websocket 连接失败')), { once: true });
  });
  return ws;
}

const pageExpr = (send, expression, awaitPromise = true) =>
  send('Runtime.evaluate', { expression, awaitPromise, returnByValue: true, timeout: 60_000 })
    .then((r) => {
      if (r.exceptionDetails) throw new Error('页面异常：' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
      return r.result?.value;
    });

const SAMPLER = `
(() => {
  const vs = [...document.querySelectorAll('.dsh-pet-video')];
  if (vs.length < 2) return { ok: false, reason: 'pet-videos-not-found', count: vs.length };
  if (window.__spgSampling) window.__spgStop();
  const op = (el) => { const v = parseFloat(getComputedStyle(el).opacity); return Number.isFinite(v) ? v : 1; };
  window.__spgFrames = [];
  let stop = false;
  window.__spgStop = () => { stop = true; };
  window.__spgSampling = true;
  const tick = () => {
    if (stop) { window.__spgSampling = false; return; }
    window.__spgFrames.push([Math.round(performance.now()), op(vs[0]), op(vs[1])]);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return { ok: true, count: vs.length, src: vs.map((v) => String(v.src || '').split('/').pop().slice(0, 40)) };
})()`;

async function driveSwitches(send) {
  const names = [];
  for (let i = 0; i < SWITCHES; i++) names.push(CLIPS[i % CLIPS.length]);
  return pageExpr(send, `(async () => {
    const st = await (await fetch('${ROUTE}/state')).json();
    const id = Object.keys(st.pets || {})[0];
    if (!id) return { ok: false, reason: 'no-pet' };
    const names = ${JSON.stringify(names)};

    // 2026-12 起 /anim 由编排器持锁：先等它空闲（有租约时第三方点播会被 lock-required 拒掉），
    // 再自己拿一把锁把画面借出来，切完还回去。否则探针只能测到 4/6 次换片。
    const idleBy = Date.now() + 20000;
    while (Date.now() < idleBy) {
      const now = await (await fetch('${ROUTE}/state')).json();
      if (!now.debug?.director?.lease) break;
      await new Promise((r) => setTimeout(r, 300));
    }
    let lockId = '';
    const lk = await fetch('${ROUTE}/lock?pet=' + encodeURIComponent(id), {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ttl: 60000 }),
    }).then((x) => x.json()).catch(() => ({}));
    if (lk && lk.lockId) lockId = lk.lockId;
    const q = '&lock=' + encodeURIComponent(lockId);

    const charName = (window.__spgChar && window.__spgChar.name) || '鲨猪';
    const out = [];
    for (const name of names) {
      // 用 url 而不是 name：2026-12 起 animations.clicks 被清空，点击回应已不在宠物的「已知片段池」里，
      // /anim {name} 会被判 unknown-animation；url 形态只校验 http(s)，正好用来做像素探针。
      const clipUrl = new URL('${ROUTE}/thumb/' + encodeURIComponent(charName) + '/' + encodeURIComponent(name) + '.webm', location.origin).href;
      const r = await fetch('${ROUTE}/anim?pet=' + encodeURIComponent(id) + '&surface=web' + q, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: clipUrl }),
      }).then((x) => x.json()).catch(() => ({ ok: false, reason: 'fetch-failed' }));
      out.push({ name, ok: r.ok !== false, reason: r.reason || '' });
      await new Promise((res) => setTimeout(res, 650));
    }
    if (lockId) {
      await fetch('${ROUTE}/lock/release?pet=' + encodeURIComponent(id), {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lockId }),
      }).catch(() => {});
    }
    return { ok: true, id, lockId, out };
  })()`);
}

/** 把「两层同时不可见」的连续帧夹成一次空窗 */
function analyze(frames) {
  if (!frames || !frames.length) return { frames: 0, blankRuns: [], overlapRuns: [] };
  const blankRuns = [];
  const overlapRuns = [];
  let run = null;
  let orun = null;
  for (let i = 0; i < frames.length; i++) {
    const [t, a, b] = frames[i];
    const blank = a < 0.5 && b < 0.5;
    const overlap = a >= 0.99 && b >= 0.99;
    if (blank) {
      if (!run) run = { start: t, frames: 0, end: t };
      run.frames++; run.end = t;
    } else if (run) { blankRuns.push({ ms: run.end - run.start, frames: run.frames }); run = null; }
    if (overlap) {
      if (!orun) orun = { start: t, frames: 0, end: t };
      orun.frames++; orun.end = t;
    } else if (orun) { overlapRuns.push({ ms: orun.end - orun.start, frames: orun.frames }); orun = null; }
  }
  if (run) blankRuns.push({ ms: run.end - run.start, frames: run.frames });
  if (orun) overlapRuns.push({ ms: orun.end - orun.start, frames: orun.frames });
  const dur = frames[frames.length - 1][0] - frames[0][0];
  return {
    frames: frames.length,
    spanMs: dur,
    fps: dur > 0 ? +((frames.length - 1) / (dur / 1000)).toFixed(1) : 0,
    blankRuns,
    blankFrames: blankRuns.reduce((s, r) => s + r.frames, 0),
    maxBlankMs: blankRuns.reduce((s, r) => Math.max(s, r.ms), 0),
    overlapRuns: overlapRuns.length,
    overlapFrames: overlapRuns.reduce((s, r) => s + r.frames, 0),
    maxOverlapMs: overlapRuns.reduce((s, r) => Math.max(s, r.ms), 0),
  };
}

async function runRound(send, label) {
  const started = await pageExpr(send, SAMPLER);
  if (!started?.ok) throw new Error('采样器起不来：' + JSON.stringify(started));
  const driven = await driveSwitches(send);
  await sleep(300);
  const frames = await pageExpr(send, 'window.__spgStop(); window.__spgFrames', false);
  const stats = analyze(frames);
  console.log(`\n=== ${label} ===`);
  console.log(`  采样 ${stats.frames} 帧 / ${stats.spanMs}ms（≈${stats.fps}fps）；换片 ${driven.out.filter((x) => x.ok).length}/${driven.out.length} 成功`);
  const failed = driven.out.filter((x) => !x.ok);
  if (failed.length) console.log('  被拒：' + failed.map((x) => `${x.name}:${x.reason}`).join('、'));
  if (stats.blankRuns.length) {
    console.log(`  ✗ 空窗 ${stats.blankRuns.length} 次，共 ${stats.blankFrames} 帧，最长 ${stats.maxBlankMs}ms`);
    for (const r of stats.blankRuns.slice(0, 6)) console.log(`      · ${r.frames} 帧 / ${r.ms}ms`);
  } else {
    console.log('  ✓ 空窗 0 次（每一帧都至少有一层有画面）');
  }
  console.log(`  · 两层同时可见 ${stats.overlapRuns} 次，共 ${stats.overlapFrames} 帧，最长 ${stats.maxOverlapMs}ms（超过 2 帧就是拖影）`);
  return stats;
}

async function main() {
  const userDataDir = mkdtempSync(path.join(os.tmpdir(), 'spg-flash-'));
  const chrome = spawn(CHROME, [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
    '--remote-debugging-port=' + PORT, '--user-data-dir=' + userDataDir,
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
    '--autoplay-policy=no-user-gesture-required', '--window-size=1200,900', PAGE_URL,
  ], { stdio: 'ignore' });

  let ws;
  try {
    const url = await wsUrl();
    ws = await openWs(url);
    const send = cdp(ws);
    await send('Runtime.enable');
    await send('Page.enable');

    // 等宠物视频挂上来
    let ready = null;
    for (let i = 0; i < 60; i++) {
      ready = await pageExpr(send, `(() => { const n = document.querySelectorAll('.dsh-pet-video').length; return { n, revealed: typeof window.__spgReveal }; })()`, false);
      if (ready && ready.n >= 2) break;
      await sleep(500);
    }
    if (!ready || ready.n < 2) throw new Error('页面里没有找到桌宠的两个 <video>（DSH 页面没加载宠物？）');
    console.log(`[flash-probe] 找到 ${ready.n} 个 pet video；__spgReveal=${ready.revealed}`);

    const v2 = await runRound(send, '当前实现（v2：先加后撤）');

    // 把 reveal 换成旧行为，证明探针能看见那个 bug
    await pageExpr(send, `(() => {
      window.__spgV2 = window.__spgReveal;
      window.__spgReveal = (el, outgoing) => {
        const raf2 = () => requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('is-front')));
        raf2();
        if (outgoing && outgoing !== el) { outgoing.classList.remove('is-front'); outgoing.pause(); }
      };
      return true;
    })()`, false);
    const v1 = await runRound(send, '故意撤回旧行为（rAF×2 才加类 + 立即摘旧层）');

    // 收尾：恢复 v2 并回到待机
    await pageExpr(send, `(async () => {
      if (window.__spgV2) window.__spgReveal = window.__spgV2;
      const st = await (await fetch('${ROUTE}/state')).json();
      const id = Object.keys(st.pets || {})[0];
      if (id) await fetch('${ROUTE}/anim?pet=' + encodeURIComponent(id) + '&surface=web', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: '待机' }),
      });
      return true;
    })()`, false);

    // v3 的验收：空窗 0（不白闪）+ 两层同帧 ≤2 帧（不拖影）；对照组必须能看见空窗，否则探针是瞎的。
    const ok = v2.blankFrames === 0 && v2.overlapFrames <= 2 && v1.blankFrames > 0;
    console.log('\n[flash-probe] 判定：' + (ok ? 'PASS（v3 空窗 0 / 拖影 ≤2 帧，且探针对旧行为可见）' : 'FAIL'));
    process.exitCode = ok ? 0 : 1;
  } catch (e) {
    console.error('[flash-probe] 失败：' + (e && e.message));
    process.exitCode = 1;
  } finally {
    try { ws && ws.close(); } catch { /* ignore */ }
    try { chrome.kill(); } catch { /* ignore */ }
    await sleep(400);
    try { rmSync(userDataDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

main();
