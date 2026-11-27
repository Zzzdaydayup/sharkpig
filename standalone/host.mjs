#!/usr/bin/env node
/**
 * 独立宿主（不启动 DSH）
 *
 * 为什么要有它：这个插件的业务逻辑必须能在**没有 DSH、没有浏览器插件机制、没有真宠物**的
 * 环境里跑起来，否则每次改一行数值都得重启宿主 + 刷页面 + 人眼看——工装就是被这种反馈环逼出来的。
 *
 * 做法：
 *   1. 造一个最小的 ctx（只实现插件真正用到的两件事：webServer.register / effect）；
 *   2. 在 import 插件之前把 DSH_HOME 指到仓库内的独立数据目录（存档不碰 ~/.dsh）；
 *   3. 同一个端口上挂三组路由：插件本身（/sharkpig-games）、假宠物（/dsh-pet-7340）、开发页（/）。
 *
 * 用法：
 *   node standalone/host.mjs                 # 默认 http://127.0.0.1:8788
 *   PORT=9000 node standalone/host.mjs
 *   PET_PACK_DIR="D:/pet/sharkpig-dsh-pet/pet" node standalone/host.mjs
 *
 * 数据：standalone/.data/dsh-pet/sharkpig-games.json（独立存档，删了就回到新手档）
 */
import { createServer } from 'node:http';
import { existsSync, mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PORT = Number(process.env.PORT || 8788);
const ROUTE = '/sharkpig-games';

// ── 1. 独立数据目录（必须在 import 插件之前设好：lib/save.js 在模块求值时读 DSH_HOME）
const dataHome = resolve(process.env.SHARKPIG_HOME || join(ROOT, 'standalone', '.data'));
process.env.DSH_HOME = dataHome;
mkdirSync(join(dataHome, 'dsh-pet'), { recursive: true });

// ── 2. 角色包目录（真素材，优先显式指定，其次本机 DSH，最后仓库内）
const packDir = (() => {
  const candidates = [
    process.env.PET_PACK_DIR,
    join(process.env.USERPROFILE || homedir(), '.dsh', 'dsh-pet', 'pet'),
    join(ROOT, 'pet'),
  ].filter(Boolean);
  for (const dir of candidates) if (existsSync(join(dir, '鲨猪-animation'))) return resolve(dir);
  return resolve(candidates[0] || join(ROOT, 'pet'));
})();

const log = (m) => console.log('[standalone] ' + m);

// ── 3. 假宠物（先建，插件一 apply 就会开始调它）
const { createPetStub } = await import('./pet.mjs');
const pet = createPetStub({ packDir, log: () => {} });

// ── 4. 最小 ctx：只实现插件真正碰的两件事
const routes = [];
const effects = [];
const ctx = {
  webServer: {
    port: PORT,
    register(opts) {
      routes.push(opts);
      return { dispose() { routes.splice(routes.indexOf(opts), 1); } };
    },
  },
  on() {},
  effect(fn) {
    const cleanup = fn();
    if (typeof cleanup === 'function') effects.push(cleanup);
    return { dispose: () => cleanup?.() };
  },
};

// ── 5. HTTP：插件路由 / 假宠物 / 开发页
const server = createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://127.0.0.1');
  try {
    if (url.pathname.startsWith('/dsh-pet-7340')) {
      if (await pet.handle(req, res)) return;
    }
    const hit = routes.find((r) => url.pathname === r.path || url.pathname.startsWith(r.path + '/'));
    if (hit) {
      await hit.handler(req, res);
      return;
    }
    if (url.pathname === '/' || url.pathname === '/ui') {
      const html = await readFile(join(ROOT, 'standalone', 'ui.html'));
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      return res.end(html);
    }
    if (url.pathname === '/_info') {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify({ ok: true, port: PORT, dataHome, packDir, routes: routes.map((r) => r.path) }));
    }
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('404');
  } catch (e) {
    log('请求失败 ' + url.pathname + '：' + (e?.stack || e));
    if (!res.headersSent) {
      res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ ok: false, error: String(e?.message || e) }));
    }
  }
});

await new Promise((ok) => server.listen(PORT, '127.0.0.1', ok));
log(`http://127.0.0.1:${PORT}`);
log(`数据目录 ${dataHome}`);
log(`角色包   ${packDir}`);

// ── 6. 现在才 import 插件（DSH_HOME 已就位），然后 apply
const mod = await import(new URL('../lib/index.js', import.meta.url).href);
mod.apply(ctx);

log(`插件已挂载：${routes.map((r) => r.path).join(', ') || '(没有注册路由？)'}`);
log('');
log('开发页  http://127.0.0.1:' + PORT + '/');
log('状态    http://127.0.0.1:' + PORT + ROUTE + '/state');
log('宠物    http://127.0.0.1:' + PORT + '/dsh-pet-7340/_now');
log('');

const shutdown = async () => {
  log('退出中…');
  for (const fn of effects.reverse()) { try { await fn(); } catch { /* ignore */ } }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1500).unref();
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
