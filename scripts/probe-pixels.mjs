#!/usr/bin/env node
/**
 * probe-pixels.mjs —— 像素门禁：真 Chromium 打开真实页面，断言渲染比例 = display.scale。
 *
 * 为什么需要它：图集/快照/客户端任何一层把 scale 算错，单测和 HTTP 探针都看不见，
 * 只有"画布在屏幕上到底多大"能证明。ADR-002 把尺寸的唯一来源定为 display.scale，
 * 本脚本就是那条不变量的真机证据（并截一张图留档）。
 *
 * 用法：
 *   node scripts/probe-pixels.mjs --url "http://127.0.0.1:3099/?token=…" \
 *     --api http://127.0.0.1:3099 --shot test/out/probe-pixels.png
 *
 * 参数：
 *   --url <页面 token URL>       必填；DSH 页面需要 token 才不是 401
 *   --api <base>                默认 http://127.0.0.1:3099；可带或不带 /sharkpig-games
 *   --shot <png>                截图路径，默认 test/out/probe-pixels.png
 *   --expect-scale <number>     可选；/runtime 还没有 display.scale 时用它做期望值
 *   --json                      机器可读输出
 *
 * 判定（全部通过才 exit 0）：
 *   · 我们的运行时画布（shadow root 内 [data-spg-stage] 里）恰好 1 个；宿主自带的其它 canvas 忽略；
 *   · rect.width / canvas.width  ≈ display.scale（±0.002）；
 *   · rect.height / canvas.height ≈ display.scale（±0.002）；
 *   · canvas 上非透明像素 > 0（步进采样）；
 *   · /runtime 带 pose 时，pose.scale == display.scale。
 *
 * 约定：
 *   · 不 enable/disable runtime、不改页面。runtime 关闭时打印 SKIP 并 exit 0
 *     （这是"当前状态"而不是失败，防止探针为了变绿去改用户设置）。
 *   · 服务端快照还没有 display.scale（T3 未上线）且没给 --expect-scale 时，
 *     同样 SKIP 并 exit 0 —— 过渡期允许，等 staging 重启后复跑。
 *
 * 退出码：0 通过或 SKIP；1 任一断言失败/启动失败。
 */
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const args = process.argv.slice(2);
const argv = (name, dflt) => {
  const i = args.indexOf('--' + name);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : dflt;
};
const has = (name) => args.includes('--' + name);

const PAGE_URL = argv('url', '');
const API = normalizeApi(argv('api', 'http://127.0.0.1:3099'));
const SHOT = argv('shot', 'test/out/probe-pixels.png');
const EXPECT_SCALE_RAW = argv('expect-scale', '');
const JSON_OUT = has('json');
const TOL = 0.002;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function normalizeApi(value) {
  let s = String(value || '').trim().replace(/\/+$/, '');
  if (!s) s = 'http://127.0.0.1:3099';
  if (!/^https?:\/\//i.test(s)) s = 'http://' + s;
  if (!/\/sharkpig-games$/i.test(s)) s += '/sharkpig-games';
  return s;
}

function fail(message) {
  console.error('[probe-pixels] ✗ ' + message);
  process.exit(1);
}

function fmt(n, digits = 6) {
  return Number.isFinite(n) ? String(Number(n.toFixed(digits))) : String(n);
}

function skip(reason, runtime) {
  const result = { ok: true, skipped: true, reason, api: API, url: PAGE_URL };
  if (runtime) result.runtime = runtime;
  if (JSON_OUT) console.log(JSON.stringify(result, null, 2));
  else console.log('[probe-pixels] SKIP：' + reason);
  process.exit(0);
}

async function readRuntime() {
  const url = API + '/runtime';
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
    const text = await response.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* 非 JSON 时按失败处理 */ }
    return { url, status: response.status, json, text: text.slice(0, 400) };
  } catch (error) {
    return { url, status: 0, json: null, text: String((error && error.message) || error) };
  }
}

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const candidates = [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    join(process.env.LOCALAPPDATA || '', 'Google/Chrome/Application/chrome.exe'),
    '/usr/bin/google-chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ];
  for (const candidate of candidates) {
    try { readFileSync(candidate); return candidate; } catch { /* next */ }
  }
  return null;
}

/** 极简 CDP 客户端（Node 22 自带 WebSocket）。 */
function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let seq = 0;
  const pending = new Map();
  const events = [];
  const ready = new Promise((resolveReady, rejectReady) => {
    ws.onopen = () => resolveReady();
    ws.onerror = (event) => rejectReady(new Error('WebSocket 失败：' + (event && event.message ? event.message : 'unknown')));
  });
  ws.onmessage = (event) => {
    let msg;
    try { msg = JSON.parse(String(event.data)); } catch { return; }
    if (msg.id && pending.has(msg.id)) {
      const { resolve: res, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
      else res(msg.result);
      return;
    }
    if (msg.method) events.push(msg);
  };
  const send = (method, params = {}) => new Promise((res, reject) => {
    const id = ++seq;
    pending.set(id, { resolve: res, reject });
    ws.send(JSON.stringify({ id, method, params }));
    setTimeout(() => {
      if (pending.has(id)) {
        pending.delete(id);
        reject(new Error(method + ' 超时'));
      }
    }, 20000);
  });
  return { ready, send, events, close: () => ws.close() };
}

/** 遍历 document + 所有 open shadow root，取 canvas 的 CSS/缓冲尺寸与像素。 */
const SCAN_EXPRESSION = `(() => {
  const roots = [document];
  for (let i = 0; i < roots.length; i += 1) {
    const all = roots[i].querySelectorAll('*');
    for (const el of all) {
      if (el.shadowRoot) roots.push(el.shadowRoot);
    }
  }
  const ours = [];
  const others = [];
  for (const root of roots) {
    let stage = null;
    try { stage = root.querySelector ? root.querySelector('[data-spg-stage]') : null; } catch { stage = null; }
    for (const canvas of root.querySelectorAll('canvas')) {
      if (stage && stage.contains(canvas)) ours.push(canvas);
      else others.push(canvas);
    }
  }
  // 只测我们自己的画布：DSH 页面本身可能还有别的 canvas（例如 982×764、scale=1、无 alpha），
  // 那是宿主 UI 的，不是桌宠。挂载层把舞台标成 [data-spg-stage]，画布在它里面。
  const canvases = ours.length > 0 ? ours : others;
  const items = [];
  for (const canvas of canvases) {
    const rect = canvas.getBoundingClientRect();
    const item = {
      bufferW: canvas.width,
      bufferH: canvas.height,
      cssW: rect.width,
      cssH: rect.height,
      dpr: window.devicePixelRatio || 1,
      nonTransparent: -1,
      sampled: 0,
      error: null,
    };
    try {
      const w = canvas.width;
      const h = canvas.height;
      if (w > 0 && h > 0) {
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          item.error = 'no-2d-context';
        } else {
          const data = ctx.getImageData(0, 0, w, h).data;
          const step = Math.max(1, Math.floor(Math.sqrt((w * h) / 20000)));
          let nonTransparent = 0;
          let sampled = 0;
          for (let y = 0; y < h; y += step) {
            for (let x = 0; x < w; x += step) {
              sampled += 1;
              if (data[(y * w + x) * 4 + 3] > 0) nonTransparent += 1;
            }
          }
          item.nonTransparent = nonTransparent;
          item.sampled = sampled;
        }
      } else {
        item.error = 'empty-buffer';
      }
    } catch (err) {
      item.error = String((err && err.message) || err);
    }
    items.push(item);
  }
  return { roots: roots.length, canvases: canvases.length, ours: ours.length, others: others.length, items };
})()`;

async function main() {
  if (!PAGE_URL) fail('缺少 --url <页面 token URL>');
  const expectScale = Number(EXPECT_SCALE_RAW);
  const hasExpect = Number.isFinite(expectScale) && expectScale > 0;

  const runtime = await readRuntime();
  if (runtime.status !== 200 || !runtime.json) {
    fail('读不到 ' + runtime.url + '（HTTP ' + runtime.status + '）：' + runtime.text);
  }
  if (runtime.json.enabled !== true) {
    skip('runtime 未启用（enabled=' + String(runtime.json.enabled) + '，reason=' + String(runtime.json.reason || '-') + '），不启用、不改设置');
  }

  const display = runtime.json.display && typeof runtime.json.display === 'object' ? runtime.json.display : null;
  let displayScale = display ? Number(display.scale) : NaN;
  let scaleSource = 'display.scale';
  if (!Number.isFinite(displayScale) || displayScale <= 0) {
    if (!hasExpect) skip('快照还没有 display.scale（T3 未上线？），且未提供 --expect-scale');
    displayScale = expectScale;
    scaleSource = '--expect-scale';
  }

  const pose = runtime.json.pose && typeof runtime.json.pose === 'object' ? runtime.json.pose : null;
  const settled = pose && typeof pose.settled === 'boolean' ? pose.settled : null;

  const chromePath = findChrome();
  if (!chromePath) fail('找不到 Chrome（用 CHROME_PATH 指定）');

  const userDataDir = mkdtempSync(join(tmpdir(), 'spg-pixels-'));
  let chrome = null;
  let cdp = null;
  let cleaned = false;
  const cleanup = async () => {
    if (cleaned) return;
    cleaned = true;
    try { if (cdp) cdp.close(); } catch { /* ignore */ }
    try { if (chrome) chrome.kill(); } catch { /* ignore */ }
    await sleep(250);
    try { rmSync(userDataDir, { recursive: true, force: true }); } catch { /* ignore */ }
  };
  process.on('exit', () => {
    try { if (cdp) cdp.close(); } catch { /* ignore */ }
    try { if (chrome) chrome.kill(); } catch { /* ignore */ }
  });

  chrome = spawn(chromePath, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    // 断言按 CSS 像素 == 画布缓冲像素设计；先把 DPR 钉死为 1，避免高分屏把比例带偏。
    '--force-device-scale-factor=1',
    '--window-size=1280,900',
    '--remote-debugging-port=0',
    '--user-data-dir=' + userDataDir,
    PAGE_URL,
  ], { stdio: ['ignore', 'ignore', 'pipe'] });

  const browserWs = await new Promise((resolveWs, rejectWs) => {
    let buffer = '';
    const timer = setTimeout(() => rejectWs(new Error('等 DevTools 端口超时：' + buffer.slice(-400))), 20000);
    chrome.stderr.on('data', (chunk) => {
      buffer += chunk.toString();
      const match = buffer.match(/DevTools listening on (ws:\/\/\S+)/);
      if (match) {
        clearTimeout(timer);
        resolveWs(match[1]);
      }
    });
    chrome.on('error', (error) => { clearTimeout(timer); rejectWs(error); });
  }).catch(async (error) => { await cleanup(); fail(error.message); });

  const port = new URL(browserWs).port;
  let target = null;
  let targets = [];
  for (let i = 0; i < 40; i += 1) {
    try {
      targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
      target = targets.find((item) => item.type === 'page' && /^https?:/i.test(String(item.url)))
        || targets.find((item) => item.type === 'page');
      if (target) break;
    } catch { /* 继续等 */ }
    await sleep(250);
  }
  if (!target) { await cleanup(); fail('没有可连的页面目标（URL=' + PAGE_URL + '）'); }

  cdp = connect(target.webSocketDebuggerUrl);
  await cdp.ready.catch(async (error) => { await cleanup(); fail(error.message); });
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');

  const evaluate = async (expression) => {
    const result = await cdp.send('Runtime.evaluate', {
      expression, returnByValue: true, awaitPromise: true,
    });
    if (result && result.exceptionDetails) {
      throw new Error(String(result.exceptionDetails.text || '页面求值异常') + ' ' +
        ((result.exceptionDetails.exception && result.exceptionDetails.exception.description) || ''));
    }
    return result && result.result ? result.result.value : undefined;
  };

  // 1) 等 shadow root 里的 canvas 出现 + 第一帧真正画出来（最多 15s）
  let snap = null;
  const started = Date.now();
  while (Date.now() - started < 15000) {
    snap = await evaluate(SCAN_EXPRESSION).catch(() => null);
    if (snap && snap.canvases > 0 && snap.items.some((item) => item.nonTransparent > 0)) break;
    await sleep(200);
  }
  if (!snap) { await cleanup(); fail('页面求值失败（取不到 canvas）'); }

  // 4) 截图（失败也要留证据）
  let screenshot = null;
  let screenshotError = null;
  try {
    const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
    const dst = resolve(SHOT);
    mkdirSync(dirname(dst), { recursive: true });
    writeFileSync(dst, Buffer.from(shot.data, 'base64'));
    screenshot = dst;
  } catch (error) {
    screenshotError = String((error && error.message) || error);
  }

  // 3) 断言
  const checks = [];
  const add = (name, ok, actual, expected) => { checks.push({ name, ok: !!ok, actual: String(actual), expected: String(expected) }); };
  add('运行时 canvas 数',
    snap.canvases === 1,
    snap.canvases + (snap.others > 0 ? '（另有宿主 canvas ' + snap.others + ' 个，已忽略）' : ''),
    '1');

  const item = snap.items[0] || null;
  if (!item) {
    add('canvas 可测量', false, '没有 canvas', '1 个 canvas');
    add('rect.width / canvas.width', false, 'N/A', fmt(displayScale) + ' ±' + TOL);
    add('rect.height / canvas.height', false, 'N/A', fmt(displayScale) + ' ±' + TOL);
    add('canvas 非透明像素', false, 'N/A', '> 0');
  } else {
    const ratioW = item.bufferW > 0 ? item.cssW / item.bufferW : NaN;
    const ratioH = item.bufferH > 0 ? item.cssH / item.bufferH : NaN;
    add('canvas 缓冲尺寸', item.bufferW > 0 && item.bufferH > 0,
      item.bufferW + '×' + item.bufferH, '> 0×0');
    add('rect.width / canvas.width', Number.isFinite(ratioW) && Math.abs(ratioW - displayScale) <= TOL,
      fmt(ratioW) + '（rect=' + fmt(item.cssW, 3) + 'px / buffer=' + item.bufferW + 'px）',
      fmt(displayScale) + ' ±' + TOL + '（来源 ' + scaleSource + '）');
    add('rect.height / canvas.height', Number.isFinite(ratioH) && Math.abs(ratioH - displayScale) <= TOL,
      fmt(ratioH) + '（rect=' + fmt(item.cssH, 3) + 'px / buffer=' + item.bufferH + 'px）',
      fmt(displayScale) + ' ±' + TOL + '（来源 ' + scaleSource + '）');
    add('canvas 非透明像素', item.nonTransparent > 0,
      item.error ? ('扫描失败：' + item.error) : (item.nonTransparent + '/' + item.sampled + ' 个采样点'),
      '> 0');
    add('devicePixelRatio', Math.abs(Number(item.dpr) - 1) <= 1e-9, item.dpr, '1（探针固定）');
  }

  if (pose && pose.scale !== undefined) {
    const poseScale = Number(pose.scale);
    add('pose.scale == display.scale', Number.isFinite(poseScale) && Math.abs(poseScale - displayScale) <= 1e-9,
      fmt(poseScale), fmt(displayScale));
  }
  if (screenshotError) add('截图', false, screenshotError, SHOT);

  const ok = checks.every((check) => check.ok);
  const result = {
    ok,
    skipped: false,
    api: API,
    url: PAGE_URL,
    scale: { value: displayScale, source: scaleSource, tolerance: TOL },
    runtime: {
      status: runtime.status,
      enabled: runtime.json.enabled,
      display,
      pose: pose ? { scale: pose.scale, settled, x: pose.x, y: pose.y } : null,
      build: runtime.json.build || null,
    },
    canvas: { roots: snap.roots, count: snap.canvases, otherCanvases: snap.others, measured: item },
    checks,
    screenshot,
    screenshotError,
  };

  if (JSON_OUT) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log('[probe-pixels] url=' + PAGE_URL);
    console.log('[probe-pixels] api=' + API + '  runtime.enabled=' + runtime.json.enabled
      + '  scale=' + fmt(displayScale) + '（' + scaleSource + '）'
      + (settled !== null ? '  pose.settled=' + settled : ''));
    for (const check of checks) {
      console.log('  ' + (check.ok ? 'PASS' : 'FAIL') + '  ' + check.name
        + '：实测 ' + check.actual + '，期望 ' + check.expected);
    }
    if (screenshot) console.log('[probe-pixels] 截图：' + screenshot);
    console.log(ok ? '[probe-pixels] ✓ PASS' : '[probe-pixels] ✗ FAIL');
  }

  await cleanup();
  process.exit(ok ? 0 : 1);
}

main().catch(async (error) => {
  console.error('[probe-pixels] ✗ ' + (error && error.stack ? error.stack : String(error)));
  process.exit(1);
});
