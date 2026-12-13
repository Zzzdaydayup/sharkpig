#!/usr/bin/env node
/**
 * design/scene/shrink-photos.mjs —— 把城市照片统一压到 640×400（设计工具）
 *
 * 为什么要压：Seedream 最小出图面积 921600 像素，只能出 1280×800；但照片在相册里
 * 最多显示到 ~300px 宽，原图 300KB × 100 张 = 30MB 会白白撑大仓库。
 *
 * 做法：本地起一个只读小服务 + headless Chrome 当图片解码器，canvas 重绘后
 * 以 POST 回传 JPEG 覆盖原文件（体积必须变小才覆盖）。
 *
 * 用法：node design/scene/shrink-photos.mjs [--width 640] [--height 400] [--quality 0.82]
 */
import { createServer } from 'node:http';
import { readFile, writeFile, readdir, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');
const dir = join(root, 'assets/travel/photos');

const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 0 && process.argv[i + 1] ? Number(process.argv[i + 1]) : d;
};
const W = arg('width', 640);
const H = arg('height', 400);
const Q = arg('quality', 0.82);

const files = (await readdir(dir)).filter((f) => f.endsWith('.jpg'));
if (!files.length) {
  console.log('没有照片可压');
  process.exit(0);
}

let saved = 0;
let bytesBefore = 0;
let bytesAfter = 0;

const PAGE = `<!doctype html><meta charset="utf-8"><title>shrink</title><body style="margin:0;background:#111">
<script>
(async () => {
  const ids = ${JSON.stringify(files)};
  let done = 0;
  for (const name of ids) {
    const img = new Image();
    img.src = '/photo/' + name;
    await img.decode().catch(() => null);
    if (!img.naturalWidth) { done++; continue; }
    const c = document.createElement('canvas');
    c.width = ${W}; c.height = ${H};
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0, ${W}, ${H});
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', ${Q}));
    await fetch('/save?name=' + encodeURIComponent(name), { method: 'POST', body: blob });
    done++;
  }
  document.title = 'done ' + done;
})();
</script>`;

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname === '/') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', connection: 'close' });
    return res.end(PAGE);
  }
  if (url.pathname.startsWith('/photo/')) {
    const name = decodeURIComponent(url.pathname.slice('/photo/'.length));
    try {
      const buf = await readFile(join(dir, name));
      res.writeHead(200, { 'content-type': 'image/jpeg', connection: 'close' });
      return res.end(buf);
    } catch {
      res.writeHead(404);
      return res.end('nope');
    }
  }
  if (url.pathname === '/save' && req.method === 'POST') {
    const name = url.searchParams.get('name') || '';
    if (!/^[a-z0-9-]+\.jpg$/.test(name)) {
      res.writeHead(400);
      return res.end('bad name');
    }
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const buf = Buffer.concat(chunks);
    const target = join(dir, name);
    const before = (await stat(target)).size;
    if (buf.length > 0 && buf.length < before) {
      await writeFile(target, buf);
      saved++;
      bytesBefore += before;
      bytesAfter += buf.length;
    }
    res.writeHead(200, { connection: 'close' });
    return res.end('ok');
  }
  res.writeHead(404);
  res.end('nope');
});

await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const port = server.address().port;

const chrome = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const child = spawn(chrome, [
  '--headless=new', '--disable-gpu', '--no-first-run', '--hide-scrollbars',
  '--remote-debugging-port=0', '--user-data-dir=' + join(root, 'design/scene/generated/chrome-shrink'),
  'http://127.0.0.1:' + port + '/',
], { stdio: 'ignore' });

// 等页面把活干完（标题变 done 说明循环结束）
const deadline = Date.now() + 180000;
while (Date.now() < deadline) {
  await new Promise((r) => setTimeout(r, 1000));
  if (saved >= files.length) break;
}
child.kill();
server.close();

console.log(`✓ 压缩 ${saved}/${files.length} 张：${Math.round(bytesBefore / 1024)}KB → ${Math.round(bytesAfter / 1024)}KB`);
