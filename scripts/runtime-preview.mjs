#!/usr/bin/env node
/**
 * runtime-preview.mjs —— W2 帧图集渲染器的本地预览服务（零依赖）。
 *
 * 为什么需要它：atlas 页图（atlas-0.webp … atlas-8.webp）不在仓库里，
 * 在 `D:\pet\runtime-spike-v2-work\out\`；预览页又必须用 <script> 直接加载
 * `lib/client/parts/84-runtime.js`（part 是 classic script，不能 import）。
 * 用 file:// 打开会踩 fetch/CORS，所以起一个只读静态服务。
 *
 * 路由：
 *   /                     → design/runtime-preview/index.html
 *   /renderer.js          → lib/client/parts/84-runtime.js
 *   /atlas/*              → --atlas 指定的目录（默认 D:\pet\runtime-spike-v2-work\out）
 *   /favicon.ico          → 204
 *
 * 用法：
 *   node scripts/runtime-preview.mjs
 *   node scripts/runtime-preview.mjs --atlas D:\pet\runtime-spike-v2-work\out --port 8123
 *
 * 只绑定 127.0.0.1；不写文件、不联网、不启动 Chrome。
 */
import http from 'node:http';
import path from 'node:path';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');

const argv = process.argv.slice(2);
function arg(name, fallback) {
  const index = argv.indexOf(name);
  return index >= 0 && argv[index + 1] !== undefined ? argv[index + 1] : fallback;
}

const DEFAULT_ATLAS = 'D:\\pet\\runtime-spike-v2-work\\out';
const ATLAS_DIR = path.resolve(arg('--atlas', DEFAULT_ATLAS));
const REPO_ATLAS = path.join(ROOT, 'design', 'runtime-spike-v2', 'atlas.json');
const INDEX_FILE = path.join(ROOT, 'design', 'runtime-preview', 'index.html');
const RENDERER_FILE = path.join(ROOT, 'lib', 'client', 'parts', '84-runtime.js');
const HOST = arg('--host', '127.0.0.1');
const PORT = Number(arg('--port', '0')) || 0;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.map': 'application/json; charset=utf-8',
};

function mimeFor(file) {
  return MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
}

/** 把 URL 相对路径安全地拼到 base 下；越界返回 null。 */
function resolveInside(base, relative) {
  const file = path.resolve(base, '.' + path.sep + relative);
  const rel = path.relative(base, file);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return file;
}

function sendFile(req, res, file, status = 200) {
  let stat;
  try {
    stat = statSync(file);
  } catch {
    return sendText(res, 404, '404 文件不存在：' + path.basename(file));
  }
  if (!stat.isFile()) return sendText(res, 404, '404 不是文件');

  res.writeHead(status, {
    'Content-Type': mimeFor(file),
    'Content-Length': stat.size,
    'Cache-Control': 'no-store',
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const stream = createReadStream(file);
  stream.on('error', () => {
    try { res.destroy(); } catch { /* 连接已断 */ }
  });
  stream.pipe(res);
}

function sendText(res, status, text, type = 'text/plain; charset=utf-8') {
  const body = Buffer.from(text + '\n', 'utf8');
  res.writeHead(status, {
    'Content-Type': type,
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

const server = http.createServer((req, res) => {
  const startedAt = Date.now();
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://' + HOST).pathname);
  } catch {
    sendText(res, 400, '400 路径无法解码');
    return;
  }

  const finish = () => {
    if (process.env.SPG_PREVIEW_QUIET) return;
    // 只看状态，不打请求体；开发时能一眼看出图片有没有 404。
    console.log(`[runtime-preview] ${req.method} ${pathname} → ${res.statusCode} (${Date.now() - startedAt}ms)`);
  };
  res.on('finish', finish);

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendText(res, 405, '405 只支持 GET/HEAD');
    return;
  }

  if (pathname === '/' || pathname === '/index.html') {
    sendFile(req, res, INDEX_FILE);
    return;
  }
  if (pathname === '/renderer.js') {
    sendFile(req, res, RENDERER_FILE);
    return;
  }
  if (pathname === '/favicon.ico') {
    res.writeHead(204, { 'Cache-Control': 'no-store' });
    res.end();
    return;
  }
  if (pathname === '/atlas') {
    res.writeHead(302, { Location: '/atlas/' });
    res.end();
    return;
  }
  if (pathname.startsWith('/atlas/')) {
    const relative = pathname.slice('/atlas/'.length);
    const file = resolveInside(ATLAS_DIR, relative);
    if (!file) {
      sendText(res, 403, '403 越界路径');
      return;
    }
    if (existsSync(file)) {
      sendFile(req, res, file);
      return;
    }
    // 页图只在 out 里；atlas.json 允许回落到仓库里的冻结 schema。
    if (relative === 'atlas.json' && existsSync(REPO_ATLAS)) {
      sendFile(req, res, REPO_ATLAS);
      return;
    }
    sendText(res, 404, '404 atlas 文件不存在：' + relative + '\n（--atlas 当前指向 ' + ATLAS_DIR + '）');
    return;
  }

  sendText(res, 404, '404 没有这个路由：' + pathname);
});

server.on('error', (error) => {
  if (error && error.code === 'EADDRINUSE') {
    console.error(`[runtime-preview] ✗ 端口 ${PORT} 已被占用；换一个 --port，或传 --port 0 让系统分配。`);
  } else {
    console.error('[runtime-preview] ✗ 服务启动失败：' + (error && error.message ? error.message : error));
  }
  process.exitCode = 1;
});

server.listen(PORT, HOST, () => {
  const address = server.address();
  const actualPort = address && typeof address === 'object' ? address.port : PORT;
  console.log('[runtime-preview] W2 帧图集预览');
  console.log('[runtime-preview]   root      ' + ROOT);
  console.log('[runtime-preview]   atlas     ' + ATLAS_DIR + (existsSync(ATLAS_DIR) ? '' : '  (不存在！)'));
  console.log('[runtime-preview]   renderer  ' + path.relative(ROOT, RENDERER_FILE));
  console.log('[runtime-preview]   page      ' + path.relative(ROOT, INDEX_FILE));
  if (!existsSync(path.join(ATLAS_DIR, 'atlas-0.webp'))) {
    console.log('[runtime-preview]   ! 找不到 atlas-0.webp；用 --atlas 指向 S1b 的 out 目录');
  }
  console.log('[runtime-preview] → http://' + HOST + ':' + actualPort + '/');
  console.log('[runtime-preview]   Ctrl+C 结束');
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
    // 保险：1s 内没关干净也退出。
    setTimeout(() => process.exit(0), 1000).unref();
  });
}
