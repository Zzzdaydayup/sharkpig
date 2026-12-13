#!/usr/bin/env node
/**
 * build-anim.mjs —— 把生成的绿幕动作片，归一化成「游戏里能直接 drawImage」的 PNG 帧序列。
 *
 *   node build-anim.mjs --state block --mp4 design/fight/ref/gen/block-v2.mp4 \
 *        --from 0.3 --to 1.3 --fps 24
 *
 * 做四件事（全在 headless Chrome 里做，不依赖 PIL/ffmpeg）：
 *   1. 逐帧 seek 抽帧（和 clip-frames.mjs 同一套 1ms 偏移，避免边界重复帧）
 *   2. 抠绿：移植 design/fight/key2.py 的边缘泛洪 + 去绿边（is_bg 判据完全一致）
 *   3. 可选 --deye：把「头套上的深色圆点」（模型硬加的假眼睛）用周围灰色涂掉
 *   4. 归一化：把猪缩放到底边中点 = 画布 (50%, 96%)、身高 = idle 猪身高 × (236/361)
 *
 * 关键设计：**每套片子只有一个固定变换**（由第一帧的包围盒决定），
 * 所以缩放/位移在整套帧里是恒定的 —— 猪自己在片子里动（呼吸、晃、蹲）不会被抹平，
 * 只是"相机"固定了。切到 420×236 之后和 webm 待机同尺寸，可以直接替换。
 *
 * 参数：
 *   --state <name>     状态名，决定输出目录 anim/<state>/ 和 meta 里的 state
 *   --mp4 <file>       源视频（必填）
 *   --from / --to      起始/结束秒（默认 0 / 片尾）
 *   --fps <n>          抽帧帧率，默认 24
 *   --out <dir>        输出目录，默认 design/fight/anim/<state>
 *   --canvas <WxH>     目标画布，默认 420x236
 *   --anchor <x,y>     猪「底边中点」在画布上的相对位置，默认 0.5,0.96
 *   --camera-ref <s>   用另一时刻（如 0）的包围盒定缩放和站位；取段本身不变。
 *                      缩壳/抱团这类「首帧已经不是站立姿态」的片子必须用：否则球会被
 *                      按站立身高放大到 174px，比站着还大，和别的 state 对不上。
 *   --scale <n>        直接指定缩放（与 --camera-ref 二选一；给了 --scale 时仍按
 *                      取段首帧的包围盒站位，即把这一坨东西「按原样放到地上」）
 *   --idle <png>       量"猪身高"的参照图，默认 design/fight/ref/idle.png
 *   --deye / --no-deye 是否清掉头套上的深色圆点（默认开）
 *   --deye-report      只统计会被清掉的点数，不写文件
 *   --key-shadow       额外把「低饱和偏亮的灰白」也当绿幕（key2.py 的做法，会吃掉灰色头套，默认关）
 *   --chrome <path>    Chrome 路径
 *   --quiet
 *
 * 输出：f00.png … fNN.png + meta.json（含每帧猪包围盒，方便算命中框）
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// ---------------------------------------------------------------- CLI

const argv = process.argv.slice(2);
const arg = (n, d = undefined) => {
  const i = argv.indexOf(n);
  if (i < 0) return d;
  const v = argv[i + 1];
  return v === undefined || v.startsWith('--') ? true : v;
};
const has = (n) => argv.includes(n);
const num = (n, d) => { const v = arg(n); if (v === undefined || v === true) return d; const x = Number(v); return Number.isFinite(x) ? x : d; };
const die = (m, c = 1) => { console.error('ERROR ' + m); process.exit(c); };
const log = (...a) => { if (!has('--quiet')) console.error(...a); };

const STATE = String(arg('--state', ''));
if (!STATE || STATE === 'true') die('缺少 --state <name>');
const SRC = String(arg('--mp4', ''));
if (!SRC || SRC === 'true') die('缺少 --mp4 <file>');
if (!fs.existsSync(SRC)) die('源视频不存在: ' + SRC);

const FPS = num('--fps', 24);
if (FPS <= 0) die('--fps 必须 > 0');
const OUT = String(arg('--out', `design/fight/anim/${STATE}`));
const [CW, CH] = String(arg('--canvas', '420x236')).toLowerCase().split('x').map(Number);
if (!CW || !CH) die('--canvas 要写成 420x236');
const [ANCHOR_X, ANCHOR_Y] = String(arg('--anchor', '0.5,0.96')).split(',').map(Number);
if (!(ANCHOR_X >= 0 && ANCHOR_X <= 1 && ANCHOR_Y >= 0 && ANCHOR_Y <= 1)) die('--anchor 要写成 0.5,0.96');
const IDLE = String(arg('--idle', 'design/fight/ref/idle.png'));
const CAMERA_REF = num('--camera-ref', undefined);
const SCALE_OVERRIDE = num('--scale', undefined);
const DEYE = !has('--no-deye');
const DEYE_REPORT = has('--deye-report');
const BIAS = has('--no-bias') ? 0 : 0.001;

// ---------------------------------------------------------------- Chrome

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  path.join(os.homedir(), 'AppData/Local/Google/Chrome/Application/chrome.exe'),
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean);

function findChrome() {
  const explicit = arg('--chrome');
  if (explicit && explicit !== true) { if (!fs.existsSync(explicit)) die('--chrome 不存在: ' + explicit); return explicit; }
  for (const c of CHROME_CANDIDATES) if (fs.existsSync(c)) return c;
  die('找不到 Chrome（--chrome 或 CHROME_PATH）');
}

class Cdp {
  static async launch(chromePath) {
    const udd = await fsp.mkdtemp(path.join(os.tmpdir(), 'build-anim-'));
    const child = spawn(chromePath, [
      '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${udd}`,
      '--no-first-run', '--no-default-browser-check', '--no-sandbox', '--disable-dev-shm-usage',
      '--allow-file-access-from-files', '--autoplay-policy=no-user-gesture-required',
      '--mute-audio', '--hide-scrollbars', 'about:blank',
    ], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    let buf = '';
    const ws = await new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('DevTools 超时\n' + buf.slice(-800))), 40000);
      const on = (d) => { buf += String(d); const m = buf.match(/DevTools listening on (ws:\/\/\S+)/); if (m) { clearTimeout(t); resolve(m[1]); } };
      child.stderr.on('data', on); child.stdout.on('data', on);
      child.on('exit', (c) => { clearTimeout(t); reject(new Error('Chrome 退出 ' + c)); });
    });
    const cdp = new Cdp(child, udd, ws);
    await cdp.openPage();
    return cdp;
  }
  constructor(child, udd, browserWs) { this.child = child; this.udd = udd; this.browserWs = browserWs; this.id = 0; this.pending = new Map(); }
  _open(url) { return new Promise((res, rej) => { const s = new WebSocket(url); s.onopen = () => res(s); s.onerror = () => rej(new Error('ws 失败 ' + url)); }); }
  send(method, params = {}) {
    return new Promise((res, rej) => { const id = ++this.id; this.pending.set(id, { res, rej }); this.sock.send(JSON.stringify({ id, method, params })); });
  }
  async openPage() {
    const base = this.browserWs.replace(/^ws:/, 'http:').replace(/\/devtools\/browser\/.*$/, '');
    let page = null;
    for (let i = 0; i < 100; i++) {
      try {
        const list = await (await fetch(base + '/json/list')).json();
        page = list.find((t) => t.type === 'page' && !/^(devtools|chrome)/.test(t.url || ''));
        if (page?.webSocketDebuggerUrl) break;
      } catch {}
      await new Promise((r) => setTimeout(r, 100));
    }
    if (!page) throw new Error('找不到 page target');
    this.sock = await this._open(page.webSocketDebuggerUrl);
    this.sock.onmessage = (ev) => {
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      const slot = m.id && this.pending.get(m.id);
      if (!slot) return;
      this.pending.delete(m.id);
      if (m.error) slot.rej(new Error(m.error.message || 'CDP error')); else slot.res(m.result);
    };
    await this.send('Page.enable');
    await this.send('Runtime.enable');
  }
  async eval(expression, awaitPromise = true) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise, returnByValue: true });
    if (r.exceptionDetails) throw new Error('页面异常: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text || '').slice(0, 900));
    return r.result?.value;
  }
  async close() {
    try { this.sock?.close(); } catch {}
    try {
      const b = await this._open(this.browserWs);
      await new Promise((res) => { b.onmessage = res; b.send(JSON.stringify({ id: 1, method: 'Browser.close', params: {} })); setTimeout(res, 1500); });
      try { b.close(); } catch {}
    } catch {}
    try { this.child.kill(); } catch {}
    await new Promise((r) => setTimeout(r, 250));
    try { await fsp.rm(this.udd, { recursive: true, force: true, maxRetries: 3 }); } catch {}
  }
}

// ---------------------------------------------------------------- 页面内处理（抠像 / deye / 归一化）

const PAGE_JS = String.raw`
(() => {
  const v = document.createElement('video');
  v.muted = true; v.playsInline = true; v.preload = 'auto';
  document.body.appendChild(v);
  const src = document.createElement('canvas');
  const sctx = src.getContext('2d', { willReadFrequently: true, alpha: true });
  const out = document.createElement('canvas');
  const octx = out.getContext('2d', { alpha: true });
  const raf2 = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

  const load = async (url) => {
    v.src = url;
    await new Promise((res, rej) => {
      if (v.readyState >= 2) return res();
      v.addEventListener('loadeddata', res, { once: true });
      v.addEventListener('error', () => rej(new Error('video error ' + (v.error && v.error.code))), { once: true });
      setTimeout(() => rej(new Error('loadeddata 超时')), 30000);
    });
    return { width: v.videoWidth, height: v.videoHeight, duration: v.duration };
  };

  const seek = async (t) => {
    const target = Math.max(0, Math.min(t, Math.max(0, v.duration - 0.0001)));
    if (Math.abs(v.currentTime - target) <= 1e-4 && v.readyState >= 2) { await raf2(); return; }
    await new Promise((res) => {
      let done = false;
      const fin = () => { if (done) return; done = true; v.removeEventListener('seeked', on); res(); };
      const on = () => fin();
      v.addEventListener('seeked', on, { once: true });
      v.currentTime = target;
      setTimeout(fin, 8000);
    });
    await raf2();
  };

  // 抠绿判据。默认只认「绿占优」这一条：
  //   key2.py 里还有一条「低饱和 + 偏亮 + r≈b 也算背景」，那是为了吃掉地面投影，
  //   但对本角色是致命的 —— 鲨鱼头套本身就是中性灰（r≈g≈b、彩度<10），会被整块吃掉。
  //   需要时用 --key-shadow 打开。
  let KEY_SHADOW = false;
  const isBg = (r, g, b) => {
    if (g - Math.max(r, b) > 10) return true;
    if (KEY_SHADOW) {
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      const sat = mx === 0 ? 0 : (mx - mn) / mx;
      if (sat < 0.16 && g > 70 && Math.abs(r - b) < 26) return true;
    }
    return false;
  };

  // 抽帧 + 抠绿，返回 {data, mask, w, h}
  const grab = () => {
    const w = v.videoWidth, h = v.videoHeight;
    if (src.width !== w) src.width = w;
    if (src.height !== h) src.height = h;
    sctx.clearRect(0, 0, w, h);
    sctx.drawImage(v, 0, 0, w, h);
    const img = sctx.getImageData(0, 0, w, h);
    const d = img.data;
    const mask = new Uint8Array(w * h);
    const q = new Int32Array(w * h);
    let qh = 0, qt = 0;
    const push = (i) => {
      if (mask[i]) return;
      const o = i * 4;
      if (!isBg(d[o], d[o + 1], d[o + 2])) return;
      mask[i] = 1; q[qt++] = i;
    };
    for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
    for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
    while (qh < qt) {
      const i = q[qh++];
      const x = i % w, y = (i - x) / w;
      if (x > 0) push(i - 1);
      if (x < w - 1) push(i + 1);
      if (y > 0) push(i - w);
      if (y < h - 1) push(i + w);
    }
    for (let i = 0; i < w * h; i++) {
      const o = i * 4;
      if (mask[i]) { d[o + 3] = 0; continue; }
      const r = d[o], g = d[o + 1], b = d[o + 2];
      const m = Math.max(r, b);
      if (g > m) d[o + 1] = Math.min(255, Math.round(m * 1.06));  // 去绿边
      d[o + 3] = 255;
    }
    let bgN = 0;
    for (let i = 0; i < w * h; i++) if (mask[i]) bgN++;
    return { data: d, mask, w, h, bgFrac: bgN / (w * h) };
  };

  const bboxOf = (mask, w, h) => {
    let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        if (mask[row + x]) continue;      // mask=1 是绿幕，跳过；剩下的才是猪
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
    if (x1 < 0) return null;
    return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  };

  // 量化统计：把颜色按 4bit 量化后数直方图，取主色（等价于"绿幕底色"）
  const dominant = (d, w, h) => {
    const hist = new Map();
    for (let i = 0; i < w * h; i += 1) {
      const o = i * 4;
      const k = ((d[o] >> 4) << 8) | ((d[o + 1] >> 4) << 4) | (d[o + 2] >> 4);
      hist.set(k, (hist.get(k) || 0) + 1);
    }
    let best = 0, bk = 0;
    for (const [k, c] of hist) if (c > best) { best = c; bk = k; }
    return [((bk >> 8) & 15) * 16 + 8, ((bk >> 4) & 15) * 16 + 8, (bk & 15) * 16 + 8];
  };

  // 头套上的假眼睛：小面积、近圆形、四周是低彩度的灰（头套布）
  const deye = (d, mask, w, h) => {
    const lum = new Float32Array(w * h);
    const DARK = 108;
    for (let i = 0; i < w * h; i++) {
      const o = i * 4;
      lum[i] = mask[i] ? 0 : (0.299 * d[o] + 0.587 * d[o + 1] + 0.114 * d[o + 2]);
    }
    const seen = new Uint8Array(w * h);
    const stack = new Int32Array(w * h);
    let removed = 0;
    const comps = [];
    for (let start = 0; start < w * h; start++) {
      if (seen[start] || mask[start] || lum[start] >= DARK) continue;
      let sp = 0; stack[sp++] = start; seen[start] = 1;
      const pix = [];
      let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
      while (sp) {
        const i = stack[--sp];
        pix.push(i);
        const x = i % w, y = (i - x) / w;
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
        const nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1];
        for (const j of nb) {
          if (j < 0 || seen[j] || mask[j] || lum[j] >= DARK) continue;
          seen[j] = 1; stack[sp++] = j;
        }
      }
      comps.push({ pix, x0, y0, x1, y1 });
    }
    for (const c of comps) {
      const bw = c.x1 - c.x0 + 1, bh = c.y1 - c.y0 + 1;
      if (c.pix.length < 25 || c.pix.length > 1500) continue;
      if (bw < 5 || bh < 5 || bw > 46 || bh > 46) continue;
      const ar = bw / bh;
      if (ar < 0.45 || ar > 2.2) continue;
      // 环采样：包围盒外扩 3..6 px
      let n = 0, sumR = 0, sumG = 0, sumB = 0, greyHits = 0;
      for (let y = Math.max(0, c.y0 - 6); y <= Math.min(h - 1, c.y1 + 6); y++) {
        for (let x = Math.max(0, c.x0 - 6); x <= Math.min(w - 1, c.x1 + 6); x++) {
          if (x >= c.x0 && x <= c.x1 && y >= c.y0 && y <= c.y1) continue;
          const dx = x < c.x0 ? c.x0 - x : x > c.x1 ? x - c.x1 : 0;
          const dy = y < c.y0 ? c.y0 - y : y > c.y1 ? y - c.y1 : 0;
          const dd = Math.max(dx, dy);
          if (dd < 2 || dd > 6) continue;
          const i = y * w + x;
          if (mask[i]) continue;
          const o = i * 4;
          const r = d[o], g = d[o + 1], b = d[o + 2];
          const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
          const chroma = mx - mn;
          const L = 0.299 * r + 0.587 * g + 0.114 * b;
          n++;
          sumR += r; sumG += g; sumB += b;
          if (chroma < 22 && L > 88 && L < 215) greyHits++;
        }
      }
      if (!n || greyHits / n < 0.55) continue;   // 四周不是灰布 → 不是头套上的点（猪脸/腮红会落这里）
      const fr = Math.round(sumR / n), fg = Math.round(sumG / n), fb = Math.round(sumB / n);
      for (const i of c.pix) {
        const o = i * 4;
        d[o] = fr; d[o + 1] = fg; d[o + 2] = fb; d[o + 3] = 255;
      }
      removed++;
    }
    return removed;
  };

  window.__anim = {
    load,
    setKeyShadow: (v) => { KEY_SHADOW = !!v; },
    // 只回报第一帧的包围盒 + 底色，用来定"固定相机"
    probe: async (t, bias, doDeye) => {
      await seek(t + bias);
      const { data, mask, w, h, bgFrac } = grab();
      const bg = dominant(data, w, h);
      let deyeCount = 0;
      if (doDeye) deyeCount = deye(data, mask, w, h);
      return { w, h, bgFrac, bbox: bboxOf(mask, w, h), bg, deyeCount };
    },
    // 归一化一帧：固定窗口裁剪 + 缩放
    emit: async (t, bias, win, cw, ch, doDeye) => {
      await seek(t + bias);
      const { data, mask, w, h } = grab();
      let deyeCount = 0;
      if (doDeye) deyeCount = deye(data, mask, w, h);
      const bb = bboxOf(mask, w, h);
      const img = new ImageData(new Uint8ClampedArray(data), w, h);
      if (src.width !== w) src.width = w;
      if (src.height !== h) src.height = h;
      sctx.putImageData(img, 0, 0);
      if (out.width !== cw) out.width = cw;
      if (out.height !== ch) out.height = ch;
      octx.clearRect(0, 0, cw, ch);
      octx.imageSmoothingEnabled = true;
      octx.imageSmoothingQuality = 'high';
      octx.drawImage(src, win.x, win.y, win.w, win.h, 0, 0, cw, ch);
      const s = cw / win.w;
      const bbox = bb ? {
        x: Math.round((bb.x - win.x) * s), y: Math.round((bb.y - win.y) * s),
        w: Math.round(bb.w * s), h: Math.round(bb.h * s),
      } : null;
      return { dataUrl: out.toDataURL('image/png'), bbox, deyeCount, srcBBox: bb };
    },
    // idle.png 的 alpha 包围盒（量身高用）
    idleBox: async (url) => {
      const im = new Image();
      im.src = url;
      await new Promise((res, rej) => { im.onload = res; im.onerror = () => rej(new Error('idle 图加载失败')); });
      const c = document.createElement('canvas');
      c.width = im.naturalWidth; c.height = im.naturalHeight;
      const cx = c.getContext('2d', { willReadFrequently: true });
      cx.drawImage(im, 0, 0);
      const d = cx.getImageData(0, 0, c.width, c.height).data;
      let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
      for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
        if (d[(y * c.width + x) * 4 + 3] < 8) continue;
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
      return { w: c.width, h: c.height, bbox: { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 } };
    },
  };
})();
`;

// ---------------------------------------------------------------- 主流程

const toFileUrl = (p) => 'file:///' + path.resolve(p).replace(/\\/g, '/').replace(/^\//, '');

async function main() {
  const chrome = findChrome();
  log(`Chrome: ${chrome}`);
  const cdp = await Cdp.launch(chrome);
  try {
    const html = path.join(cdp.udd, 'p.html');
    await fsp.writeFile(html, '<!doctype html><meta charset="utf-8"><style>html,body{margin:0;background:transparent}</style>', 'utf8');
    await cdp.send('Page.navigate', { url: toFileUrl(html) });
    await new Promise((r) => setTimeout(r, 250));
    await cdp.eval(PAGE_JS, false);
    await cdp.eval(`window.__anim.setKeyShadow(${has('--key-shadow')})`, false);

    // 1) 身高基准
    const idle = await cdp.eval(`window.__anim.idleBox(${JSON.stringify(toFileUrl(IDLE))})`);
    const targetH = Math.round(idle.bbox.h * (CH / idle.h));
    log(`idle: ${idle.w}x${idle.h} 猪身高 ${idle.bbox.h}px → 画布 ${CW}x${CH} 目标猪高 ${targetH}px`);

    // 2) 载入源片，读时长
    const info = await cdp.eval(`window.__anim.load(${JSON.stringify(toFileUrl(SRC))})`);
    const from = num('--from', 0);
    const to = num('--to', info.duration);
    const span = Math.max(0, Math.min(to, info.duration) - from);
    const count = Math.max(1, Math.round(span * FPS));
    log(`源片 ${info.width}x${info.height} ${info.duration.toFixed(3)}s → ${from}s..${Math.min(to, info.duration).toFixed(2)}s @${FPS}fps = ${count} 帧`);

    // 3) 用第一帧定"固定相机"
    const probe = await cdp.eval(`window.__anim.probe(${from}, ${BIAS}, ${DEYE})`);
    if (!probe.bbox) die('第一帧抠完是空的：绿幕判据可能不适用（检查 --from 是否落在纯绿场）');
    // 首帧健康检查：正常绿幕帧的背景占比应该在 60%~95%。
    // 掉到 40% 以下几乎一定是淡入帧/白闪帧或换景，拿它定"固定相机"会把整套缩放搞错。
    if (probe.bgFrac < 0.4) {
      die(`首帧绿幕占比只有 ${(probe.bgFrac * 100).toFixed(1)}%（正常 60–95%），像是淡入/白闪/非绿幕帧；` +
          `把 --from 往后挪 0.2–0.5 s 再跑（这一帧会决定整套的缩放和位置）`);
    }
    // 相机参照帧：默认就是取段首帧。但缩壳/抱团这种「首帧已经不是站立姿态」的片子，
    // 用首帧包围盒会把球按站立身高 174px 放大 —— 球比站着还大，和别的 state 对不上。
    // 这时用 --camera-ref 0：缩放和站位仍以站立帧为准，只是取段从 --from 开始。
    let cam = probe;
    if (CAMERA_REF !== undefined) {
      cam = await cdp.eval(`window.__anim.probe(${CAMERA_REF}, ${BIAS}, ${DEYE})`);
      if (!cam.bbox) die(`相机参照 ${CAMERA_REF}s 抠完是空的`);
      if (cam.bgFrac < 0.4) die(`相机参照 ${CAMERA_REF}s 绿幕占比只有 ${(cam.bgFrac * 100).toFixed(1)}%，不适合当相机基准`);
      log(`相机参照 ${CAMERA_REF}s: 包围盒 ${cam.bbox.w}x${cam.bbox.h} @ (${cam.bbox.x},${cam.bbox.y})`);
    }
    const scale = SCALE_OVERRIDE !== undefined && SCALE_OVERRIDE > 0 ? SCALE_OVERRIDE : targetH / cam.bbox.h;
    if (SCALE_OVERRIDE !== undefined && SCALE_OVERRIDE > 0) log(`缩放用 --scale 指定: ${scale.toFixed(5)}（站位仍按 ${CAMERA_REF !== undefined ? '相机参照' : '首帧'}包围盒）`);
    const win = {
      w: CW / scale, h: CH / scale,
      x: (cam.bbox.x + cam.bbox.w / 2) - (CW * ANCHOR_X) / scale,
      y: (cam.bbox.y + cam.bbox.h) - (CH * ANCHOR_Y) / scale,
    };
    log(`固定相机: scale=${scale.toFixed(4)} 窗口=${win.w.toFixed(1)}x${win.h.toFixed(1)} @ (${win.x.toFixed(1)},${win.y.toFixed(1)})  绿底≈rgb(${probe.bg.join(',')})`);

    if (DEYE_REPORT) {
      let total = probe.deyeCount;
      for (let i = 1; i < count; i++) {
        const p = await cdp.eval(`window.__anim.probe(${(from + i / FPS).toFixed(4)}, ${BIAS}, true)`);
        total += p.deyeCount || 0;
      }
      console.log(JSON.stringify({ ok: true, deyeReportOnly: true, state: STATE, frames: count, deyeDots: total }));
      return;
    }

    // 4) 逐帧输出
    await fsp.mkdir(OUT, { recursive: true });
    // 先清掉上一次留下的 fNN.png：否则这次帧数变少（换了 --from/--to）会留下旧帧，
    // 游戏按文件名顺序读就会读到上一版的尾巴（踩过一次：10 帧的结果里混着 2 张旧帧）。
    for (const f of await fsp.readdir(OUT)) {
      if (/^f\d+\.png$/.test(f)) await fsp.rm(path.join(OUT, f), { force: true });
    }
    const files = [];
    const deyePerFrame = [];
    let union = null;
    const pad = Math.max(2, String(count - 1).length);
    for (let i = 0; i < count; i++) {
      const t = from + i / FPS;
      const r = await cdp.eval(`window.__anim.emit(${t.toFixed(4)}, ${BIAS}, ${JSON.stringify(win)}, ${CW}, ${CH}, ${DEYE})`);
      const name = `f${String(i).padStart(pad, '0')}.png`;
      const buf = Buffer.from(String(r.dataUrl).split(',', 2)[1] || '', 'base64');
      await fsp.writeFile(path.join(OUT, name), buf);
      files.push({ file: name, bbox: r.bbox, bytes: buf.length });
      deyePerFrame.push(r.deyeCount || 0);
      if (r.bbox) {
        union = union
          ? { x: Math.min(union.x, r.bbox.x), y: Math.min(union.y, r.bbox.y),
              x2: Math.max(union.x2, r.bbox.x + r.bbox.w), y2: Math.max(union.y2, r.bbox.y + r.bbox.h) }
          : { x: r.bbox.x, y: r.bbox.y, x2: r.bbox.x + r.bbox.w, y2: r.bbox.y + r.bbox.h };
      }
      if (!has('--quiet') && (i % 8 === 0 || i === count - 1)) {
        process.stderr.write(`\r  归一化 ${i + 1}/${count} ${name}      `);
      }
    }
    if (!has('--quiet')) process.stderr.write('\n');

    const pigBBox = union ? [union.x, union.y, union.x2 - union.x, union.y2 - union.y] : null;
    const meta = {
      state: STATE,
      fps: FPS,
      frames: count,
      w: CW,
      h: CH,
      src: path.resolve(SRC),
      from: Number(from.toFixed(4)),
      to: Number(Math.min(to, info.duration).toFixed(4)),
      pigBBox,
      firstFramePigBBox: files[0]?.bbox ?? null,
      canvas: { w: CW, h: CH, anchor: [ANCHOR_X, ANCHOR_Y], targetPigHeight: targetH },
      camera: { scale: Number(scale.toFixed(5)), window: { x: Number(win.x.toFixed(2)), y: Number(win.y.toFixed(2)), w: Number(win.w.toFixed(2)), h: Number(win.h.toFixed(2)) }, refSeconds: CAMERA_REF ?? null, scaleOverride: SCALE_OVERRIDE ?? null, refBBox: cam.bbox },
      idle: { file: path.resolve(IDLE), w: idle.w, h: idle.h, pigBBox: idle.bbox },
      greenScreen: `rgb(${probe.bg.join(',')})`,
      deye: { enabled: DEYE, removedPerFrame: deyePerFrame, totalRemoved: deyePerFrame.reduce((a, b) => a + b, 0) },
      frameList: files,
      generatedAt: new Date().toISOString(),
    };
    await fsp.writeFile(path.join(OUT, 'meta.json'), JSON.stringify(meta, null, 2) + '\n', 'utf8');

    const bytes = files.reduce((a, f) => a + f.bytes, 0);
    log(`OK ${count} 帧 → ${path.resolve(OUT)}  ${(bytes / 1024 / 1024).toFixed(2)} MB  deye 清掉 ${meta.deye.totalRemoved} 个点`);
    console.log(JSON.stringify({ ok: true, state: STATE, out: path.resolve(OUT), frames: count, bytes, pigBBox, deye: meta.deye.totalRemoved }));
  } finally {
    await cdp.close();
  }
}

main().catch((e) => { console.error('ERROR ' + (e?.stack || e)); process.exit(2); });
