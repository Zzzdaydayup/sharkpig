#!/usr/bin/env node
/**
 * preview-probe.mjs —— 用真 Chromium 跑 W2 预览页的空窗检测。
 *
 * 为什么需要它：`test/core/atlas.test.mjs` 只能证明帧调度的数学；「切换时 canvas 有没有
 * 空帧」必须在真实浏览器里读像素。预览页自带 `自动切换 20 次 + 空窗检测`，本脚本用 CDP
 * 打开它、点那个按钮、读 `#verdict`，并截一张图。
 *
 * 用法：
 *   node scripts/preview-probe.mjs
 *   node scripts/preview-probe.mjs --url http://127.0.0.1:8123/ --shot design/runtime-preview/preview-check.png
 *
 * 前置：先起 `node scripts/runtime-preview.mjs --port 8123`。
 * 退出码：PASS 0 / FAIL 1 / 启动或页面错误 2。
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
const argv = (name, dflt) => {
  const i = args.indexOf('--' + name);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : dflt;
};
const URL_ = argv('url', 'http://127.0.0.1:8123/');
const SHOT = argv('shot', 'design/runtime-preview/preview-check.png');
const PORT = Number(argv('port', '9333')) || 9333;
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function fail(message, code = 2) {
  console.error('[preview-probe] ✗ ' + message);
  process.exit(code);
}

async function waitFor(fn, timeoutMs, label) {
  const started = Date.now();
  for (;;) {
    const value = await fn().catch(() => null);
    if (value) return value;
    if (Date.now() - started > timeoutMs) fail('等待超时：' + label);
    await sleep(200);
  }
}

/** 极简 CDP 客户端（Node 22 自带 WebSocket）。 */
function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let seq = 0;
  const pending = new Map();
  const events = [];
  const ready = new Promise((resolve, reject) => {
    ws.onopen = () => resolve();
    ws.onerror = (event) => reject(new Error('WebSocket 失败：' + (event && event.message ? event.message : 'unknown')));
  });
  ws.onmessage = (event) => {
    let msg;
    try { msg = JSON.parse(String(event.data)); } catch { return; }
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
      else resolve(msg.result);
      return;
    }
    if (msg.method) events.push(msg);
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
  return { ready, send, events, close: () => ws.close() };
}

async function main() {
  const userDataDir = mkdtempSync(join(tmpdir(), 'spg-preview-'));
  const chrome = spawn(CHROME, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--autoplay-policy=no-user-gesture-required',
    '--window-size=1280,900',
    '--remote-debugging-port=' + PORT,
    '--user-data-dir=' + userDataDir,
    URL_,
  ], { stdio: 'ignore' });

  const cleanup = () => {
    try { chrome.kill(); } catch { /* ignore */ }
    setTimeout(() => { try { rmSync(userDataDir, { recursive: true, force: true }); } catch { /* ignore */ } }, 500);
  };
  process.on('exit', cleanup);
  process.on('SIGINT', () => { cleanup(); process.exit(2); });

  const target = await waitFor(async () => {
    const response = await fetch('http://127.0.0.1:' + PORT + '/json/list');
    const list = await response.json();
    return list.find((item) => item.type === 'page' && String(item.url).startsWith(URL_));
  }, 15000, 'Chrome 页面');

  const cdp = connect(target.webSocketDebuggerUrl);
  await cdp.ready;
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');

  const evaluate = async (expression) => {
    const result = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result && result.exceptionDetails) {
      throw new Error(String(result.exceptionDetails.text || '页面求值异常'));
    }
    return result && result.result ? result.result.value : undefined;
  };

  // 等 atlas 加载完（#stats 不再是“加载中…”）
  await waitFor(async () => {
    const text = await evaluate("document.getElementById('stats').textContent");
    return text && !String(text).startsWith('加载中');
  }, 15000, 'atlas 加载');

  const before = await evaluate("document.getElementById('verdict').textContent");
  await evaluate("document.getElementById('autoswitch').click()");
  await sleep(9000);
  const verdict = String(await evaluate("document.getElementById('verdict').textContent") || '');
  const stats = String(await evaluate("document.getElementById('stats').textContent") || '');
  const errors = await evaluate(`(() => {
    const errs = [];
    for (const e of document.querySelectorAll('#log')) errs.push(e.textContent || '');
    return errs.join('\\n').slice(0, 2000);
  })()`);

  const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
  if (SHOT) {
    writeFileSync(SHOT, Buffer.from(shot.data, 'base64'));
    console.log('[preview-probe] 截图：' + SHOT);
  }

  const consoleErrors = cdp.events
    .filter((e) => e.method === 'Runtime.exceptionThrown' || (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error'))
    .map((e) => e.method + ' ' + JSON.stringify(e.params).slice(0, 300));

  console.log('[preview-probe] before: ' + JSON.stringify(before));
  console.log('[preview-probe] verdict: ' + verdict);
  console.log('[preview-probe] stats:\n' + stats);
  if (errors) console.log('[preview-probe] page log:\n' + errors);
  if (consoleErrors.length) console.log('[preview-probe] console errors:\n' + consoleErrors.join('\n'));

  cdp.close();
  if (verdict.includes('PASS')) {
    console.log('[preview-probe] ✓ PASS');
    process.exit(0);
  }
  console.error('[preview-probe] ✗ FAIL（判定不是 PASS）');
  process.exit(1);
}

main().catch((error) => fail(error && error.stack ? error.stack : String(error), 2));
