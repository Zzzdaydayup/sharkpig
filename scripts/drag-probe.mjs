#!/usr/bin/env node
/**
 * 拖拽像素探针：在真页面上真的把小猪拖一段，逐帧采样两个 <video> 的 opacity。
 *
 * 为什么需要它：dsh-pet 的拖拽路径会暂停/接管播放、可能触发物理与位置写入；编排器那边则会在
 * 拖拽期间看到"画面被别的东西占着"。这条路径此前没有任何像素级验证——用户能看到的"拖一下就闪"
 * 只能靠人眼发现。
 *
 * 判定：
 *   · 空窗（两层都不透明）必须为 0；
 *   · 两层同时可见 ≤ 2 帧（拖拽结束那一下允许 1 帧交接）；
 *   · 拖拽结束后宠物必须还有片段在播（不能停在空 src / 黑屏）。
 *
 * 用法：node scripts/drag-probe.mjs [--seconds 6] [--attach]
 */
import { spawn } from 'node:child_process';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = Number(process.env.CDP_PORT || 9331);
const ROUTE = '/sharkpig-games';
const args = process.argv.slice(2);
const ATTACH = args.includes('--attach');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function webUrl() {
  try {
    const txt = readFileSync(path.join(os.homedir(), '.dsh', 'dsh-pet', 'dsh-web.log'), 'utf8');
    const m = /https?:\/\/127\.0\.0\.1:3080[^\s"'<>]*/.exec(txt);
    if (m) return m[0];
  } catch { /* 裸地址 */ }
  return 'http://127.0.0.1:3080';
}

async function openPage() {
  for (let i = 0; i < 60; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find((t) => t.type === 'page' && String(t.url).includes('127.0.0.1:3080'));
      if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
    } catch { /* ignore */ }
    await sleep(250);
  }
  throw new Error('找不到页面目标');
}

const SAMPLER = `
(() => {
  const vs = [...document.querySelectorAll('.dsh-pet-video')];
  if (vs.length < 2) return { ok: false, reason: 'need-2-videos', count: vs.length };
  if (window.__spgSampling) window.__spgStop();
  const op = (el) => { const v = parseFloat(getComputedStyle(el).opacity); return Number.isFinite(v) ? v : 1; };
  window.__spgFrames = [];
  let stop = false;
  window.__spgStop = () => { stop = true; };
  window.__spgSampling = true;
  const tick = () => {
    if (stop) { window.__spgSampling = false; return; }
    const f = vs.findIndex((v) => v.classList.contains('is-front'));
    window.__spgFrames.push([Math.round(performance.now()), op(vs[0]), op(vs[1]), f >= 0 ? vs[f].currentTime : -1]);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  return { ok: true };
})()`;

async function main() {
  let chrome = null;
  let dir = null;
  if (!ATTACH) {
    dir = mkdtempSync(path.join(os.tmpdir(), 'spg-drag-'));
    chrome = spawn(CHROME, [
      '--headless=new', '--no-sandbox', '--disable-gpu', `--remote-debugging-port=${PORT}`,
      `--user-data-dir=${dir}`, '--window-size=1200,900',
      '--autoplay-policy=no-user-gesture-required', webUrl(),
    ], { stdio: 'ignore' });
  }

  let ws;
  try {
    const wsUrl = await openPage();
    ws = await new Promise((resolve, reject) => {
      const s = new WebSocket(wsUrl);
      s.addEventListener('open', () => resolve(s), { once: true });
      s.addEventListener('error', () => reject(new Error('websocket 连接失败')), { once: true });
    });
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
    let box = null;
    for (let i = 0; i < 80 && !box; i++) {
      box = await pageExpr(`(() => { const el = document.querySelector('.dsh-pet-hit'); if (!el) return null; const r = el.getBoundingClientRect(); return r.width > 20 ? { x: r.left + r.width / 2, y: r.top + Math.min(r.height / 2, 120) } : null; })()`)
        .catch(() => null);
      if (!box) await sleep(300);
    }
    if (!box) throw new Error('找不到可拖拽的宠物热区');

    // 起点必须在宠物身上：先让宠物进入一个有片段的正常状态（站岗）
    await pageExpr(`fetch('${ROUTE}/start', { method: 'POST', headers: {'content-type':'application/json'}, body: JSON.stringify({ focusSec: 300 }) })`);
    await sleep(1500);

    const begun = await pageExpr(SAMPLER);
    if (!begun?.ok) throw new Error('采样器启动失败：' + (begun?.reason || ''));

    // 真拖：pointerdown → 20 次 pointermove（每步 4px）→ pointerup
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', buttons: 1, clickCount: 1 });
    await sleep(80);
    for (let i = 1; i <= 20; i += 1) {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x + i * 4, y: box.y + i * 2, button: 'left', buttons: 1 });
      await sleep(25);
    }
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x + 80, y: box.y + 40, button: 'left', buttons: 0, clickCount: 1 });
    await sleep(1200);

    const frames = await pageExpr('(() => { window.__spgStop(); return window.__spgFrames || []; })()');
    const after = await pageExpr(`(async () => { const s = await (await fetch('${ROUTE}/state')).json(); const st = await (await fetch('/dsh-pet-7340/state')).json(); const id = Object.keys(st.pets || {})[0] || ''; return { clip: st.pets?.[id]?.anim?.data?.name || '', lease: s.debug?.director?.lease?.clip || '' }; })()`);

    // 拖完把专注收掉，别把用户留在专注里
    await pageExpr(`fetch('${ROUTE}/abandon', { method: 'POST', headers: {'content-type':'application/json'}, body: '{}' })`).catch(() => {});

    const EPS = 0.01;
    let blank = 0;
    let overlap = 0;
    let run = null;
    const blanks = [];
    let tMin = Infinity;
    let tMax = -Infinity;
    for (const [, , , tt] of frames) { if (tt >= 0) { tMin = Math.min(tMin, tt); tMax = Math.max(tMax, tt); } }
    for (const [, a, b] of frames) {
      const va = a >= 1 - EPS;
      const vb = b >= 1 - EPS;
      if (!va && !vb) { blank += 1; run = run || { frames: 0 }; run.frames += 1; }
      else if (run) { blanks.push(run); run = null; }
      if (va && vb) overlap += 1;
    }
    if (run) blanks.push(run);

    console.log(`\n[drag-probe] 采样 ${frames.length} 帧；拖拽后 pet.clip=${after.clip || '(空)'} lease=${after.lease || '(无)'}`);
    console.log(`  · 空窗 ${blanks.length} 次，共 ${blank} 帧`);
    console.log(`  · 两层同时可见 ${overlap} 帧`);
    console.log(`  · 前台视频播放进度 ${Number.isFinite(tMin) ? Math.round((tMax - tMin) * 1000) + 'ms' : '未知'}（拖拽期间应当在走）`);
    // 播放进度必须真的在走：opacity 是 1 但视频冻结（没有帧）时，人眼看到的是"卡住的猪"，
    // 只测 opacity 会漏判。
    const advancing = Number.isFinite(tMin) && (tMax - tMin) > 0.3;
    const ok = blank === 0 && overlap <= 2 && advancing;
    console.log('[drag-probe] 判定：' + (ok ? 'PASS（拖拽全程无空窗/无拖影，且在播）' : 'FAIL'));
    process.exitCode = ok ? 0 : 1;
  } catch (e) {
    console.error('[drag-probe] 失败：' + (e && e.message));
    process.exitCode = 1;
  } finally {
    try { ws && ws.close(); } catch { /* ignore */ }
    try { chrome && chrome.kill(); } catch { /* ignore */ }
    await sleep(300);
    try { dir && rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

await main();
