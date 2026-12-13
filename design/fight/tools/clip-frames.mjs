#!/usr/bin/env node
/**
 * clip-frames.mjs —— 用 headless Chrome + CDP 把 webm/mp4 逐帧抽成 PNG。
 *
 * 为什么不用 ffmpeg：本机没有 ffmpeg，而 Chrome 自带 VP9/VP8/H.264 解码，
 * 并且能正确把 webm 的 VP9 alpha 通道带进 <canvas>（drawImage 后 alpha 保留），
 * 所以“带透明通道的角色动画”可以直接出透明 PNG。
 *
 * 用法（PowerShell / cmd / bash 通用）：
 *   node clip-frames.mjs --src <video> --out <dir> --fps 24 --from 0 --to 2 --width 480
 *
 * 参数：
 *   --src      源视频路径（必填）
 *   --out      输出目录（必填，不存在会自动创建）
 *   --fps      抽帧帧率，默认 24
 *   --from     起始秒，默认 0
 *   --to       结束秒，默认 = 视频时长
 *   --width    输出宽度，0 = 保持原始分辨率（默认 0，不缩放）
 *   --at       指定秒数列表，如 --at 0.2,2.5,4.5（优先于 --fps/--from/--to，验收抽帧用）
 *   --prefix   文件名前缀，默认 frame
 *   --single   只抽 --from 那一帧，文件名直接用 <prefix>.png（不补帧号）
 *   --name     配合 --single 指定确切文件名（如 idle.png）
 *   --meta     meta 文件名，默认 meta.json（同一目录多次抽帧时可分开写）
 *   --chrome   Chrome 可执行文件路径，默认自动探测 / 读 CHROME_PATH
 *   --no-bias  关掉 seek 的 1 ms 偏移（默认开着，见文件末尾说明）
 *   --quiet    不打印进度
 *
 * 输出：
 *   <out>/frame-000.png, frame-001.png, ...
 *   <out>/meta.json  { source, frames, width, height, videoWidth, videoHeight,
 *                      duration, fps, from, to, scale, chrome, generatedAt }
 *
 * 退出码：0 成功；1 参数/环境错误；2 解码/抽帧失败。
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// ---------------------------------------------------------------- CLI

const argv = process.argv.slice(2);
const arg = (name, def = undefined) => {
  const i = argv.indexOf(name);
  if (i < 0) return def;
  const v = argv[i + 1];
  return v === undefined || v.startsWith('--') ? true : v;
};
const num = (name, def) => {
  const v = arg(name);
  if (v === undefined || v === true) return def;
  const n = Number(v);
  if (!Number.isFinite(n)) fail(`--${name} 不是数字: ${v}`);
  return n;
};
const flag = (name) => argv.includes(name);
const log = (...a) => { if (!flag('--quiet')) console.error(...a); };
function fail(msg) { console.error('ERROR ' + msg); process.exit(1); }

const SRC = arg('--src');
const OUT = arg('--out');
if (!SRC || SRC === true) fail('缺少 --src <video>');
if (!OUT || OUT === true) fail('缺少 --out <dir>');

const FPS = num('--fps', 24);
const FROM = num('--from', 0);
const WIDTH = num('--width', 0);
const PREFIX = String(arg('--prefix', 'frame'));
const SEEK_BIAS = !flag('--no-bias');
if (FPS <= 0) fail('--fps 必须 > 0');
if (FROM < 0) fail('--from 必须 >= 0');

// ---------------------------------------------------------------- Chrome 探测

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  path.join(os.homedir(), 'AppData/Local/Google/Chrome/Application/chrome.exe'),
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean);

function findChrome() {
  const explicit = arg('--chrome');
  if (explicit && explicit !== true) {
    if (!fs.existsSync(explicit)) fail(`--chrome 指向的文件不存在: ${explicit}`);
    return explicit;
  }
  for (const c of CHROME_CANDIDATES) if (fs.existsSync(c)) return c;
  fail('找不到 Chrome。用 --chrome <path> 或设置环境变量 CHROME_PATH。');
}

// ---------------------------------------------------------------- CDP 小客户端

class Cdp {
  static async launch(chromePath, { timeoutMs = 40000 } = {}) {
    const udd = await fsp.mkdtemp(path.join(os.tmpdir(), 'clip-frames-'));
    const child = spawn(chromePath, [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${udd}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--allow-file-access-from-files',   // 让 file:// 页面能读 file:// 视频且 canvas 不被 taint
      '--autoplay-policy=no-user-gesture-required',
      '--mute-audio',
      '--hide-scrollbars',
      '--window-size=1920,1080',
      'about:blank',
    ], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });

    let buf = '';
    const browserWs = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('等待 DevTools 端口超时\n' + buf.slice(-1500))), timeoutMs);
      const onData = (d) => {
        buf += String(d);
        const m = buf.match(/DevTools listening on (ws:\/\/\S+)/);
        if (m) { clearTimeout(timer); resolve(m[1]); }
      };
      child.stderr.on('data', onData);
      child.stdout.on('data', onData);
      child.on('exit', (code) => { clearTimeout(timer); reject(new Error(`Chrome 提前退出 code=${code}\n${buf.slice(-1500)}`)); });
    });

    const cdp = new Cdp(child, udd, browserWs);
    await cdp.connectPage();
    return cdp;
  }

  constructor(child, udd, browserWs) {
    this.child = child; this.udd = udd; this.browserWs = browserWs;
    this.id = 0; this.pending = new Map(); this.sock = null;
  }

  _wire(ws) {
    ws.onmessage = (ev) => {
      let msg; try { msg = JSON.parse(typeof ev.data === 'string' ? ev.data : String(ev.data)); } catch { return; }
      const slot = msg.id && this.pending.get(msg.id);
      if (!slot) return;
      this.pending.delete(msg.id);
      if (msg.error) slot.rej(new Error(`${msg.error.message || 'CDP error'} ${JSON.stringify(msg.error.data ?? '')}`.trim()));
      else slot.res(msg.result);
    };
  }

  _open(url) {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(url);
      ws.onopen = () => resolve(ws);
      ws.onerror = (e) => reject(new Error('WebSocket 连接失败: ' + url + ' ' + (e?.message ?? '')));
    });
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++this.id;
      this.pending.set(id, { res: resolve, rej: reject });
      this.sock.send(JSON.stringify({ id, method, params }));
    });
  }

  async connectPage() {
    const base = this.browserWs.replace(/^ws:/, 'http:').replace(/\/devtools\/browser\/.*$/, '');
    // 默认 target 可能还没就绪，最多等 10s
    let page = null;
    for (let i = 0; i < 100; i++) {
      try {
        const list = await (await fetch(base + '/json/list')).json();
        page = list.find((t) => t.type === 'page' && !/^(devtools|chrome)/.test(t.url || ''));
        if (page && page.webSocketDebuggerUrl) break;
      } catch { /* 端口还没起来 */ }
      await new Promise((r) => setTimeout(r, 100));
    }
    if (!page?.webSocketDebuggerUrl) throw new Error('找不到可用的 page target');
    this.sock = await this._open(page.webSocketDebuggerUrl);
    this._wire(this.sock);
    await this.send('Page.enable');
    await this.send('Runtime.enable');
  }

  async evaluate(expression, { awaitPromise = true } = {}) {
    const r = await this.send('Runtime.evaluate', {
      expression, awaitPromise, returnByValue: true, allowUnsafeEvalBlockedByCSP: true,
    });
    if (r.exceptionDetails) {
      const d = r.exceptionDetails;
      throw new Error('页面内 JS 异常: ' + (d.exception?.description || d.text || JSON.stringify(d)).slice(0, 900));
    }
    return r.result?.value;
  }

  async close() {
    // 先礼貌地让浏览器自己退出，再兜底 kill；最后清临时 profile
    try { if (this.sock) this.sock.close(); } catch {}
    try {
      const bws = await this._open(this.browserWs);
      await new Promise((resolve) => {
        bws.onmessage = resolve;
        bws.send(JSON.stringify({ id: 1, method: 'Browser.close', params: {} }));
        setTimeout(resolve, 1500);
      });
      try { bws.close(); } catch {}
    } catch {}
    try { this.child.kill(); } catch {}
    await new Promise((r) => setTimeout(r, 250));
    try { await fsp.rm(this.udd, { recursive: true, force: true, maxRetries: 3 }); } catch {}
  }
}

// ---------------------------------------------------------------- 页面内注入的抽帧器

const PAGE_HTML = `<!doctype html><meta charset="utf-8">
<style>html,body{margin:0;background:transparent}canvas{display:block}</style>
<video id="v" muted playsinline preload="auto"></video>
<canvas id="c"></canvas>`;

const SETUP_JS = String.raw`
window.__v = document.getElementById('v');
window.__c = document.getElementById('c');
window.__load = async (src) => {
  const v = window.__v;
  v.src = src;
  await new Promise((resolve, reject) => {
    const ok = () => resolve();
    const bad = () => reject(new Error('video error: ' + (v.error ? v.error.code + ' ' + v.error.message : 'unknown')));
    if (v.readyState >= 2) return ok();
    v.addEventListener('loadeddata', ok, { once: true });
    v.addEventListener('error', bad, { once: true });
    setTimeout(() => reject(new Error('等待 loadeddata 超时（文件可能不是浏览器可解码的视频）')), 30000);
  });
  return { width: v.videoWidth, height: v.videoHeight, duration: v.duration };
};
const raf2 = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
window.__seek = async (t) => {
  const v = window.__v;
  const target = Math.max(0, Math.min(t, Math.max(0, v.duration - 0.0001)));
  if (Math.abs(v.currentTime - target) <= 1e-4 && v.readyState >= 2) { await raf2(); return 'same'; }
  let timedOut = false;
  await new Promise((resolve) => {
    let done = false;
    const fin = (why) => { if (done) return; done = true; v.removeEventListener('seeked', on); resolve(why); };
    const on = () => fin('seeked');
    v.addEventListener('seeked', on, { once: true });
    v.currentTime = target;
    setTimeout(() => { timedOut = true; fin('timeout'); }, 8000);
  });
  await raf2();
  return timedOut ? 'timeout' : 'seeked';
};
window.__frame = async (t, w) => {
  const why = await window.__seek(t);
  const v = window.__v, c = window.__c;
  const vw = v.videoWidth, vh = v.videoHeight;
  let cw = vw, ch = vh;
  if (w && w > 0 && w < vw) { cw = Math.round(w); ch = Math.max(1, Math.round(vh * (w / vw))); }
  if (c.width !== cw) c.width = cw;
  if (c.height !== ch) c.height = ch;
  const ctx = c.getContext('2d', { alpha: true });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.clearRect(0, 0, cw, ch);
  ctx.drawImage(v, 0, 0, cw, ch);
  return { dataUrl: c.toDataURL('image/png'), width: cw, height: ch, seek: why, time: v.currentTime };
};
`;
// ---------------------------------------------------------------- 主流程

function toFileUrl(p) {
  return 'file:///' + path.resolve(p).replace(/\\/g, '/').replace(/^\//, '');
}

async function main() {
  if (!fs.existsSync(SRC)) fail(`源文件不存在: ${SRC}`);
  await fsp.mkdir(OUT, { recursive: true });

  const chrome = findChrome();
  log(`Chrome: ${chrome}`);
  const t0 = Date.now();
  const cdp = await Cdp.launch(chrome);

  try {
    // 用 data: URL 建页面太受限（file:// 视频会被拦），改成写临时 html 再 file:// 打开
    const htmlPath = path.join(cdp.udd, 'page.html');
    await fsp.writeFile(htmlPath, PAGE_HTML, 'utf8');
    await cdp.send('Page.navigate', { url: toFileUrl(htmlPath) });
    await new Promise((r) => setTimeout(r, 300));
    await cdp.evaluate(SETUP_JS, { awaitPromise: false });

    const info = await cdp.evaluate(`window.__load(${JSON.stringify(toFileUrl(SRC))})`);
    if (!info || !info.width) fail(`视频信息读取失败: ${JSON.stringify(info)}`);
    log(`源视频: ${info.width}x${info.height}  时长 ${info.duration.toFixed(3)}s`);

    const duration = info.duration;
    const to = arg('--to') !== undefined ? num('--to', duration) : duration;
    const from = Math.min(FROM, Math.max(0, duration - 0.0001));
    const span = Math.max(0, Math.min(to, duration) - from);
    const single = flag('--single');
    const atArg = arg('--at');
    const atTimes = atArg && atArg !== true ? String(atArg).split(',').map((s) => Number(s.trim())).filter((n) => Number.isFinite(n)) : null;
    if (atTimes && !atTimes.length) fail('--at 需要逗号分隔的秒数，例如 --at 0.2,2.5,4.5');
    const count = atTimes ? atTimes.length : single ? 1 : Math.max(1, Math.round(span * FPS));

    const pad = Math.max(3, String(count - 1).length);
    const singleName = arg('--name') !== true && arg('--name') ? String(arg('--name')) : `${PREFIX}.png`;
    let outW = 0, outH = 0;
    const warnings = [];
    const frameTimes = [];
    const frameHashes = [];

    for (let i = 0; i < count; i++) {
      const t = atTimes ? atTimes[i] : single ? from : from + i / FPS;
      // 1 ms 偏移：seek 目标正好压在源帧边界时，Chrome 会随机给上一帧 → 重复帧。
      // 往帧内挪 1 ms 就稳定了（实测 24fps 抽 24 帧：无偏移 16 张不同，加偏移 24 张全不同）
      const tSeek = SEEK_BIAS ? t + 0.001 : t;
      const r = await cdp.evaluate(`window.__frame(${tSeek}, ${WIDTH})`);
      if (r.seek === 'timeout') warnings.push(`frame ${i} @${t.toFixed(3)}s seek 超时，可能取到邻近帧`);
      outW = r.width; outH = r.height;
      frameTimes.push(Number(Number(r.time).toFixed(4)));
      const b64 = String(r.dataUrl).split(',', 2)[1] || '';
      const png = Buffer.from(b64, 'base64');
      frameHashes.push(createHash('sha1').update(png).digest('hex'));
      const name = single ? singleName : `${PREFIX}-${String(i).padStart(pad, '0')}.png`;
      await fsp.writeFile(path.join(OUT, name), png);
      if (!flag('--quiet') && (i % 12 === 0 || i === count - 1)) {
        process.stderr.write(`\r  抽帧 ${i + 1}/${count}  (${t.toFixed(2)}s) ${name}      `);
      }
    }
    if (!flag('--quiet')) process.stderr.write('\n');

    const uniqueFrames = new Set(frameHashes).size;
    const meta = {
      source: path.resolve(SRC),
      sourceName: path.basename(SRC),
      frames: count,
      width: outW,
      height: outH,
      videoWidth: info.width,
      videoHeight: info.height,
      duration: Number(duration.toFixed(4)),
      fps: single || atTimes ? null : FPS,
      from: Number(from.toFixed(4)),
      to: Number(to.toFixed(4)),
      scale: info.width ? Number((outW / info.width).toFixed(4)) : 1,
      prefix: single ? singleName.replace(/\.png$/i, '') : PREFIX,
      frameTimes,
      uniqueFrames,
      duplicateFrames: count - uniqueFrames,
      chrome,
      warnings,
      generatedAt: new Date().toISOString(),
    };
    if (meta.duplicateFrames > 0) warnings.push(`有 ${meta.duplicateFrames} 帧和前面的帧完全一样（源内容重复或 seek 落在同一帧）`);
    await fsp.writeFile(path.join(OUT, String(arg('--meta', 'meta.json'))), JSON.stringify(meta, null, 2) + '\n', 'utf8');

    log(`OK ${count} 帧 -> ${path.resolve(OUT)}  (${outW}x${outH}, ${((Date.now() - t0) / 1000).toFixed(1)}s)`);
    console.log(JSON.stringify({ ok: true, out: path.resolve(OUT), frames: count, width: outW, height: outH, duration: meta.duration, elapsedMs: Date.now() - t0 }));
  } finally {
    await cdp.close();
  }
}

main().catch((e) => { console.error('ERROR ' + (e?.stack || e)); process.exit(2); });
