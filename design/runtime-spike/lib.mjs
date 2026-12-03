#!/usr/bin/env node
/**
 * 运行时 spike 的公共设施：本地静态服务 + 无头 Chrome + CDP 客户端。
 *
 * 设计约束（与仓库其它探针一致）：
 *   · 零依赖：只用 Node 标准库 + 系统 Chrome；不装包、不联网；
 *   · 中文路径：所有文件读写走 Node fs（不经 PowerShell 管道）；
 *   · Chrome 用临时 profile（默认 <out>/.chrome），退出即删。
 *
 * 服务目录：
 *   /            → 仓库根（pet/*.webm 在这里）
 *   /out/        → 本次产出的输出目录（图集、截图、preview.html 引用的图片）
 *
 * 为什么要有静态服务而不是 file://：canvas 读 <video> 需要同源，file:// 下
 * drawImage 会把 canvas 标成 tainted，toBlob/getImageData 全部抛 SecurityError。
 */

import http from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

/** 本文件所在目录（design/runtime-spike） */
export const HERE = path.dirname(fileURLToPath(import.meta.url));
/** 仓库根 */
export const REPO_ROOT = path.resolve(HERE, '..', '..');

export const CHROME = process.env.CHROME_PATH
  || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.webm': 'video/webm',
  '.jsonc': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 起一个只读静态服务；out 目录挂在 /out/ 下。 */
export async function startServer({ root = REPO_ROOT, outDir, port = 0 } = {}) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    let rel;
    try {
      rel = decodeURIComponent(url.pathname);
    } catch {
      res.writeHead(400).end('bad path');
      return;
    }
    let base = root;
    if (outDir && (rel === '/out' || rel.startsWith('/out/'))) {
      base = outDir;
      rel = rel.slice(4) || '/';
    }
    const file = path.resolve(base, '.' + rel);
    // 目录穿越保护
    if (!file.startsWith(path.resolve(base))) {
      res.writeHead(403).end('forbidden');
      return;
    }
    if (!existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404).end('not found');
      return;
    }
    const size = statSync(file).size;
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    const range = req.headers.range;
    if (range && /^bytes=\d*-\d*$/.test(range)) {
      const [a, b] = range.slice(6).split('-');
      const start = a === '' ? Math.max(0, size - Number(b)) : Number(a);
      const end = a === '' || b === '' ? size - 1 : Math.min(size - 1, Number(b));
      if (start > end || start >= size) {
        res.writeHead(416, { 'content-range': `bytes */${size}` }).end();
        return;
      }
      res.writeHead(206, {
        'content-type': type,
        'content-length': end - start + 1,
        'content-range': `bytes ${start}-${end}/${size}`,
        'accept-ranges': 'bytes',
        'cache-control': 'no-store',
      });
      createReadStream(file, { start, end }).pipe(res);
      return;
    }
    res.writeHead(200, {
      'content-type': type,
      'content-length': size,
      'accept-ranges': 'bytes',
      'cache-control': 'no-store',
    });
    createReadStream(file).pipe(res);
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  const addr = server.address();
  return {
    url: `http://127.0.0.1:${addr.port}`,
    port: addr.port,
    close: () => new Promise((r) => server.close(r)),
  };
}

/** 最小 CDP 客户端（Node 22+ 自带全局 WebSocket，无需 ws 包）。 */
export function cdp(ws) {
  let seq = 0;
  const waiters = new Map();
  const listeners = new Set();
  ws.addEventListener('message', (ev) => {
    let msg;
    try {
      msg = JSON.parse(typeof ev.data === 'string' ? ev.data : String(ev.data));
    } catch {
      return;
    }
    if (msg.id && waiters.has(msg.id)) {
      const { resolve, reject } = waiters.get(msg.id);
      waiters.delete(msg.id);
      msg.error ? reject(new Error(msg.method + ': ' + msg.error.message)) : resolve(msg.result);
      return;
    }
    if (msg.method) for (const fn of listeners) fn(msg);
  });
  return {
    send(method, params = {}) {
      return new Promise((resolve, reject) => {
        const id = ++seq;
        waiters.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
      });
    },
    on(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    close() {
      try {
        ws.close();
      } catch { /* ignore */ }
    },
  };
}

export async function openWs(url) {
  const ws = new WebSocket(url);
  await new Promise((res, rej) => {
    ws.addEventListener('open', res, { once: true });
    ws.addEventListener('error', () => rej(new Error('websocket 连接失败：' + url)), { once: true });
  });
  return ws;
}

/** 等 CDP 端口上出现 URL 前缀匹配的 page target。 */
export async function connectPage(port, urlPrefix, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = list.find((t) => t.type === 'page' && String(t.url || '').startsWith(urlPrefix));
      if (page && page.webSocketDebuggerUrl) {
        const ws = await openWs(page.webSocketDebuggerUrl);
        const client = cdp(ws);
        client.ws = ws;
        return client;
      }
    } catch { /* 还没起来 */ }
    await sleep(200);
  }
  throw new Error(`CDP 端口 ${port} 上没有出现可用的 page target`);
}

/** 页面内求值：Promise 自动等待，异常原样抛出。 */
export async function pageEval(client, expression, { awaitPromise = true, timeout = 180000 } = {}) {
  const r = await client.send('Runtime.evaluate', {
    expression,
    awaitPromise,
    returnByValue: true,
    timeout,
  });
  if (r.exceptionDetails) {
    const d = r.exceptionDetails;
    throw new Error('页面异常：' + (d.exception?.description || d.text));
  }
  return r.result?.value;
}

/**
 * 启动无头 Chrome（每轮一个临时 profile）。
 * @returns {{proc: import('node:child_process').ChildProcess, kill: () => void}}
 */
export function launchChrome({ port, userDataDir, url, width = 1600, height = 1000, flags = [] }) {
  const args = [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    '--hide-scrollbars',
    '--remote-debugging-port=' + port,
    '--user-data-dir=' + userDataDir,
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    '--autoplay-policy=no-user-gesture-required',
    '--force-device-scale-factor=1',
    '--window-size=' + width + ',' + height,
    ...flags,
    url,
  ];
  // Chrome 的 crashpad / 临时文件：指到工作目录，避免写系统 %TEMP%（沙箱下可能不可写）
  const env = { ...process.env, TMP: userDataDir, TEMP: userDataDir };
  const proc = spawn(CHROME, args, { stdio: 'ignore', env });
  return {
    proc,
    kill() {
      try {
        proc.kill();
      } catch { /* ignore */ }
    },
  };
}

/** 读 JSON 文件；不存在返回 null。 */
export async function readJson(file) {
  const { readFile } = await import('node:fs/promises');
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}

/** 把 base64 的 PNG 存盘（数据由页面 toBlob/toDataURL 产生）。 */
export async function savePngBase64(file, dataUrl) {
  const { mkdir, writeFile } = await import('node:fs/promises');
  const b64 = dataUrl.replace(/^data:image\/\w+;base64,/, '');
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, Buffer.from(b64, 'base64'));
  return Buffer.byteLength(b64, 'base64');
}
