#!/usr/bin/env node
/**
 * perf-probe.mjs —— R4.4 空闲 CPU/绘制探针：真 Chromium + CDP Performance 域名，量"静置 N 秒"的
 * 主线程 CPU 占比（TaskDuration / 实际时长）、rAF 帧数、JS 堆与页面可见性。数据落 JSON/截图，不靠感觉。
 *
 * 为什么不用 performance.measure：那只能测到我们自己包住的代码；TaskDuration 是渲染进程主线程
 * 真正花掉的任务时间（含宿主 UI、轮询、GC 等），是"桌宠让浏览器多用多少 CPU"的**上界**——
 * 想只算桌宠自己的增量，还得另做控制组或渲染器内计时（本探针不假装能拆账）。
 *
 * 用法：
 *   node scripts/perf-probe.mjs --url "http://127.0.0.1:3099/?token=…" \
 *     --api http://127.0.0.1:3099 --seconds 10 --json --shot test/out/perf.png
 *
 * 参数：
 *   --url <页面 token URL>       必填；DSH 页面需要 token 才不是 401
 *   --api <base>                默认 http://127.0.0.1:3099；可带或不带 /sharkpig-games
 *   --seconds <n>               静置采样秒数，默认 10（必须 > 0）
 *   --max-task-pct <n>          空闲 CPU 阈值（百分比），默认 3
 *   --json                      机器可读输出（只输出一个 JSON 对象）
 *   --shot <png>                可选；采样结束后截图（不传则不截图）
 *
 * ⚠ 只在 staging / 独立 DSH_HOME 上跑：开头的 POST /runtime/enable 会走现有 persist 路径，
 *   把 settings.runtime 写成 'canvas'。不要指向用户正在用的 3080。
 *
 * 流程（每步都有证据）：
 *   1) GET {api}/runtime 读当前开关；POST {api}/runtime/enable {enabled:true}（带 dev 头）
 *      —— 运行时关闭时挂载层会 teardown、把 canvas 摘掉（86-runtime-mount 的 handle→teardown），
 *      所以"确保运行时开启"必须发生在等 canvas 之前，否则会误判成"无 canvas"而 SKIP。
 *   2) headless Chromium 打开 about:blank，Page.addScriptToEvaluateOnNewDocument 注入
 *      window.__spgFrames（包装 requestAnimationFrame，每个真正执行的回调 +1），再导航到 token 页面。
 *   3) 等 shadow root 里 [data-spg-stage] 内的 canvas 出现并至少画过一帧（最多 15s）；
 *      没有 canvas → SKIP（exit 0，与 probe-pixels 一致）；有 canvas 但一直空白 → FAIL（拒绝假绿）。
 *   4) Performance.enable → getMetrics 基线（记 __spgFrames）→ 静置 --seconds（不发任何输入）
 *      → getMetrics 结束值 + 结束帧数 + document.visibilityState。
 *   5) 判定：taskPct <= --max-task-pct 且 fps > 0 → PASS；否则 FAIL（exit 1）。
 *
 * 单位：CDP 的 Timestamp / TaskDuration 都是**秒**（不是毫秒）；JSHeapUsedSize 是字节。
 *   taskPct = ΔTaskDuration(秒) / Δduration(秒) × 100
 *   duration 优先取同名指标；Chrome 不提供 duration 指标时用 ΔTimestamp（同为秒）兜底。
 *
 * SKIP（exit 0）：runtime 无法开启/仍关闭、页面 15s 内没有我们的 canvas。
 *   这是"当前状态"而不是失败，不为了变绿去改用户设置（staging 例外：任务书要求显式开启）。
 * FAIL（exit 1）：启动失败、采样期间整页重载、canvas 空白、taskPct 超阈值、fps == 0。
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
const SECONDS_RAW = argv('seconds', '10');
const MAX_TASK_PCT_RAW = argv('max-task-pct', '3');
const JSON_OUT = has('json');
const SHOT = argv('shot', '');

const SECONDS = Number(SECONDS_RAW);
const MAX_TASK_PCT = Number(MAX_TASK_PCT_RAW);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function normalizeApi(value) {
  let s = String(value || '').trim().replace(/\/+$/, '');
  if (!s) s = 'http://127.0.0.1:3099';
  if (!/^https?:\/\//i.test(s)) s = 'http://' + s;
  if (!/\/sharkpig-games$/i.test(s)) s += '/sharkpig-games';
  return s;
}

function fmt(n, digits = 3) {
  return Number.isFinite(n) ? String(Number(n.toFixed(digits))) : String(n);
}

function fail(message) {
  console.error('[perf-probe] ✗ ' + message);
  process.exit(1);
}

function skip(reason, extra) {
  const result = {
    ok: true,
    skipped: true,
    reason,
    api: API,
    url: PAGE_URL,
    seconds: { configured: SECONDS, measured: null },
    maxTaskPct: MAX_TASK_PCT,
  };
  if (extra && typeof extra === 'object') Object.assign(result, extra);
  if (JSON_OUT) console.log(JSON.stringify(result, null, 2));
  else console.log('[perf-probe] SKIP：' + reason);
  process.exit(0);
}

async function readRuntime() {
  const url = API + '/runtime';
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
    const text = await response.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* 非 JSON 按失败处理 */ }
    return { url, status: response.status, json, text: text.slice(0, 400) };
  } catch (error) {
    return { url, status: 0, json: null, text: String((error && error.message) || error) };
  }
}

/** 显式开启运行时（dev 头），等 2s 让客户端挂载层轮询到新状态。 */
async function enableRuntime() {
  const url = API + '/runtime/enable';
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-dsh-games-dev': '1' },
      body: JSON.stringify({ enabled: true }),
      signal: AbortSignal.timeout(8000),
    });
    const text = await response.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* 非 JSON 按失败处理 */ }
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

/** 极简 CDP 客户端（Node 22 自带 WebSocket），与 probe-pixels 同一套写法。 */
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

/**
 * 注入到每个新文档：包装 requestAnimationFrame，回调真正执行时 window.__spgFrames + 1。
 * 只计数，不改回调参数与返回值；页面自身用 rAF 也会被计到（我们量的是"页面还在出帧"）。
 */
const RAF_COUNTER = `(() => {
  try {
    window.__spgFrames = 0;
    const raf = window.requestAnimationFrame;
    if (typeof raf === 'function') {
      window.requestAnimationFrame = function (callback) {
        if (typeof callback !== 'function') return raf.call(window, callback);
        return raf.call(window, function (timestamp) {
          try { window.__spgFrames = (window.__spgFrames || 0) + 1; } catch (_) { /* 忽略 */ }
          return callback(timestamp);
        });
      };
    }
  } catch (_) { /* 注入失败时 __spgFrames 保持 undefined，采样会判 FAIL */ }
})();`;

/** 遍历 document + 所有 open shadow root，找 [data-spg-stage] 里的 canvas，采样非透明像素。 */
const SCAN_EXPRESSION = `(() => {
  const roots = [document];
  for (let i = 0; i < roots.length; i += 1) {
    for (const el of roots[i].querySelectorAll('*')) {
      if (el.shadowRoot) roots.push(el.shadowRoot);
    }
  }
  let canvases = 0;
  let painted = 0;
  for (const root of roots) {
    let stage = null;
    try { stage = root.querySelector ? root.querySelector('[data-spg-stage]') : null; } catch { stage = null; }
    if (!stage) continue;
    for (const canvas of stage.querySelectorAll('canvas')) {
      canvases += 1;
      try {
        const w = canvas.width;
        const h = canvas.height;
        if (w <= 0 || h <= 0) continue;
        const ctx = canvas.getContext('2d');
        if (!ctx) continue;
        const data = ctx.getImageData(0, 0, w, h).data;
        const step = Math.max(1, Math.floor(Math.sqrt((w * h) / 20000)));
        for (let y = 0; y < h; y += step) {
          for (let x = 0; x < w; x += step) {
            if (data[(y * w + x) * 4 + 3] > 0) painted += 1;
          }
        }
      } catch (_) { /* 读像素失败按未绘制处理 */ }
    }
  }
  return { canvases, painted };
})()`;

async function main() {
  if (!PAGE_URL) fail('缺少 --url <页面 token URL>');
  if (!Number.isFinite(SECONDS) || SECONDS <= 0) fail('--seconds 必须是 > 0 的数字（收到 ' + SECONDS_RAW + '）');
  if (!Number.isFinite(MAX_TASK_PCT) || MAX_TASK_PCT < 0) fail('--max-task-pct 必须是 >= 0 的数字（收到 ' + MAX_TASK_PCT_RAW + '）');

  // 1) 先确认宿主在，并显式开启运行时（见文件头的"为什么在等 canvas 之前"）。
  const before = await readRuntime();
  if (before.status !== 200 || !before.json) {
    fail('读不到 ' + before.url + '（HTTP ' + before.status + '）：' + before.text);
  }
  const enabledBefore = before.json.enabled === true;

  const enabled = await enableRuntime();
  if (enabled.status !== 200 || !enabled.json || enabled.json.ok !== true || enabled.json.enabled !== true) {
    skip('runtime 无法开启（HTTP ' + enabled.status + '，响应 ' + enabled.text + '）', {
      runtime: { enabledBefore, enable: { status: enabled.status, response: enabled.json } },
    });
  }
  await sleep(2000); // 客户端关闭时 1s 才轮询一次；给挂载层足够时间看到 enabled=true

  const runtime = await readRuntime();
  if (runtime.status !== 200 || !runtime.json) {
    fail('开启后读不到 ' + runtime.url + '（HTTP ' + runtime.status + '）：' + runtime.text);
  }
  if (runtime.json.enabled !== true) {
    skip('runtime 仍关闭（enabled=' + String(runtime.json.enabled) + '，reason=' + String(runtime.json.reason || '-') + '）', {
      runtime: { enabledBefore, enabled: runtime.json.enabled, reason: runtime.json.reason || null },
    });
  }

  const buildId = runtime.json.build && typeof runtime.json.build.id === 'string' ? runtime.json.build.id : null;
  const displayScale = runtime.json.display && Number.isFinite(Number(runtime.json.display.scale))
    ? Number(runtime.json.display.scale) : null;

  const chromePath = findChrome();
  if (!chromePath) fail('找不到 Chrome（用 CHROME_PATH 指定）');

  const userDataDir = mkdtempSync(join(tmpdir(), 'spg-perf-'));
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
    try { rmSync(userDataDir, { recursive: true, force: true }); } catch { /* ignore */ }
  });

  // 关键：从 about:blank 起，先注入再导航，才能保证 __spgFrames 在页面脚本之前就位。
  chrome = spawn(chromePath, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--force-device-scale-factor=1',
    '--window-size=1280,900',
    // 空闲测量别被 headless 的后台节流污染：页面不可见时 rAF 会被降频/停掉。
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    '--remote-debugging-port=0',
    '--user-data-dir=' + userDataDir,
    'about:blank',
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
  for (let i = 0; i < 40; i += 1) {
    try {
      const targets = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json();
      target = targets.find((item) => item.type === 'page' && /^about:blank/i.test(String(item.url)))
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

  await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: RAF_COUNTER });
  const navigation = await cdp.send('Page.navigate', { url: PAGE_URL });
  if (navigation && navigation.errorText) {
    await cleanup();
    fail('导航失败：' + navigation.errorText + '（URL=' + PAGE_URL + '）');
  }

  // 3) 等 canvas 出现并至少画过一帧（最多 15s）。
  let snap = null;
  const waitStarted = Date.now();
  while (Date.now() - waitStarted < 15000) {
    snap = await evaluate(SCAN_EXPRESSION).catch(() => null);
    if (snap && snap.canvases > 0 && snap.painted > 0) break;
    await sleep(200);
  }
  if (!snap || snap.canvases === 0) {
    await cleanup();
    skip('15s 内没有找到 [data-spg-stage] 里的 canvas（运行时关闭或页面未加载）', {
      runtime: { enabled: true, buildId, displayScale },
    });
  }
  if (snap.painted === 0) {
    await cleanup();
    fail('canvas 已出现但 15s 内没有画过一帧（非透明像素 = 0），采样会失去意义');
  }

  // 记录页面实际加载的 bundle id（junction 下宿主内存里的 build 可能比磁盘旧，两个都留下才好归因）。
  const clientBuildId = await evaluate('typeof globalThis.SPG_BUILD === "string" ? globalThis.SPG_BUILD : null')
    .catch(() => null);

  // 页面/图集刚就绪时还有首屏加载的尾巴，先落定 0.5s 再取基线，测的是"空闲"而不是"启动"。
  await sleep(500);

  await cdp.send('Performance.enable');
  const metricMap = (result) => {
    const map = Object.create(null);
    for (const metric of (result && result.metrics) || []) map[metric.name] = metric.value;
    return map;
  };
  const readMetrics = async () => metricMap(await cdp.send('Performance.getMetrics'));

  const metricsStart = await readMetrics();
  const framesStartRaw = await evaluate('window.__spgFrames');
  const framesStart = Number(framesStartRaw);
  if (!Number.isFinite(framesStart)) {
    await cleanup();
    fail('window.__spgFrames 不存在：rAF 计数器注入失败（Page.addScriptToEvaluateOnNewDocument 未生效？）');
  }
  const eventsAtStart = cdp.events.length;

  // 5) 静置：不输入、不 evaluate、不截图，让 TaskDuration 只包含空闲成本。
  await sleep(SECONDS * 1000);

  const framesEnd = Number(await evaluate('window.__spgFrames')) || 0;
  const metricsEnd = await readMetrics();
  const visibility = await evaluate('document.visibilityState').catch(() => null);

  const taskStart = Number(metricsStart.TaskDuration);
  const taskEnd = Number(metricsEnd.TaskDuration);
  if (!Number.isFinite(taskStart) || !Number.isFinite(taskEnd)) {
    await cleanup();
    fail('CDP 没有返回 TaskDuration（Performance.getMetrics 不可用）');
  }
  const taskSeconds = taskEnd - taskStart;

  // duration 优先用同名指标，没有就用 Timestamp（CDP 两者单位都是秒）。
  let durationSeconds;
  let durationMetric = 'duration';
  if (Number.isFinite(Number(metricsStart.duration)) && Number.isFinite(Number(metricsEnd.duration))
    && Number(metricsEnd.duration) > Number(metricsStart.duration)) {
    durationSeconds = Number(metricsEnd.duration) - Number(metricsStart.duration);
  } else {
    durationMetric = 'Timestamp';
    durationSeconds = Number(metricsEnd.Timestamp) - Number(metricsStart.Timestamp);
  }
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    await cleanup();
    fail('采样时长为 0 或不可用（Δ' + durationMetric + '=' + fmt(durationSeconds, 6) + 's），无法计算占比');
  }

  const frames = framesEnd - framesStart;
  const taskPct = (taskSeconds / durationSeconds) * 100;
  const fps = frames / durationSeconds;
  const heapBytes = Number(metricsEnd.JSHeapUsedSize);
  const heapMB = Number.isFinite(heapBytes) ? heapBytes / (1024 * 1024) : NaN;

  // 采样期间发生整页导航（例如 build 自证 reload）会让帧数/任务时间对不上，数据作废。
  const navigatedDuringMeasure = cdp.events.slice(eventsAtStart).some((event) =>
    event.method === 'Page.frameNavigated' && event.params && event.params.frame && !event.params.frame.parentId);

  const taskOk = Number.isFinite(taskPct) && taskPct <= MAX_TASK_PCT;
  const fpsOk = Number.isFinite(fps) && fps > 0;
  const ok = taskOk && fpsOk && !navigatedDuringMeasure;

  // 截图是可选证据，失败只告警，不改变 CPU/帧率判定。
  let screenshot = null;
  let screenshotError = null;
  if (SHOT) {
    try {
      const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
      const dst = resolve(SHOT);
      mkdirSync(dirname(dst), { recursive: true });
      writeFileSync(dst, Buffer.from(shot.data, 'base64'));
      screenshot = dst;
    } catch (error) {
      screenshotError = String((error && error.message) || error);
    }
  }

  const result = {
    ok,
    skipped: false,
    verdict: ok ? 'PASS' : 'FAIL',
    url: PAGE_URL,
    api: API,
    seconds: { configured: SECONDS, measured: Number(durationSeconds.toFixed(3)) },
    maxTaskPct: MAX_TASK_PCT,
    taskPct: Number(taskPct.toFixed(3)),
    frames,
    fps: Number(fps.toFixed(2)),
    heapMB: Number.isFinite(heapMB) ? Number(heapMB.toFixed(2)) : null,
    hidden: visibility,
    measurement: {
      taskSeconds: Number(taskSeconds.toFixed(6)),
      durationSeconds: Number(durationSeconds.toFixed(6)),
      durationMetric,
      jsHeapUsedBytes: Number.isFinite(heapBytes) ? heapBytes : null,
      framesStart,
      framesEnd,
      navigatedDuringMeasure,
    },
    runtime: { enabledBefore, enabled: true, buildId, clientBuildId, displayScale },
    canvas: { canvases: snap.canvases, paintedSamples: snap.painted },
    screenshot,
    screenshotError,
  };

  if (JSON_OUT) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log('[perf-probe] url=' + PAGE_URL);
    console.log('[perf-probe] api=' + API + '  runtime.enabled=true  build=' + String(buildId || '-')
      + '  client=' + String(clientBuildId || '-') + '  scale=' + fmt(displayScale, 5));
    if (clientBuildId && buildId && clientBuildId !== buildId) {
      console.log('[perf-probe] ⚠ 服务端 build 与页面 bundle 不一致（junction/热更常见；页面按自证规则 reload 一次）');
    }
    console.log('[perf-probe] 采样 ' + fmt(durationSeconds, 2) + 's（Δ' + durationMetric + '）：TaskDuration '
      + fmt(taskSeconds, 4) + 's → taskPct ' + fmt(taskPct, 3) + '%（阈值 ' + MAX_TASK_PCT + '%）');
    console.log('[perf-probe] frames=' + frames + '  fps=' + fmt(fps, 2)
      + '  heapMB=' + (Number.isFinite(heapMB) ? fmt(heapMB, 2) : 'N/A')
      + '  hidden=' + String(visibility));
    if (navigatedDuringMeasure) console.log('[perf-probe] ⚠ 采样期间页面发生了整页导航，数据作废');
    if (screenshot) console.log('[perf-probe] 截图：' + screenshot);
    if (screenshotError) console.log('[perf-probe] ⚠ 截图失败：' + screenshotError);
    console.log('[perf-probe] ' + (ok ? '✓ PASS' : '✗ FAIL'));
  }

  await cleanup();
  process.exit(ok ? 0 : 1);
}

main().catch(async (error) => {
  console.error('[perf-probe] ✗ ' + (error && error.stack ? error.stack : String(error)));
  process.exit(1);
});
