/**
 * 独立宿主的可编程版本（host.mjs 与集成测试共用）
 *
 * 只做三件事，别的一概不做：
 *   1. 把 DSH_HOME 指到隔离目录（必须在 import 插件之前）；
 *   2. 造一个最小 ctx（webServer.register / port / effect）；
 *   3. 同一端口挂三组路由：插件 /sharkpig-games、假宠物 /dsh-pet-7340、开发页 /。
 *
 * 注意：DSH_HOME 是进程级环境变量，一个进程只能有一个宿主。测试请一进程一宿主。
 */
import { createServer } from 'node:http';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPetStub } from './pet.mjs';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
export const ROUTE = '/sharkpig-games';

/**
 * @param {object} [opts]
 * @param {'off'|'canvas'|null} [opts.runtime] 建宿主前预置 settings.runtime（测试旧回退路径用）。
 *   默认 null = 不写存档，保持各调用方的原有行为（缺省即开启新运行时）。
 */
export async function createHost({ port = 0, dataHome, packDir, quiet = true, runtime = null } = {}) {
  const log = quiet ? () => {} : (m) => console.log('[standalone] ' + m);

  const home = resolve(dataHome || join(ROOT, 'standalone', '.data'));
  process.env.DSH_HOME = home;
  mkdirSync(join(home, 'dsh-pet'), { recursive: true });
  // 可选：预置运行时开关。放在 import 插件之前写，apply() 读档时就能看到。
  // 只写 settings.runtime 一个字段，其余由 loadState 的默认值/合并补齐。
  if (runtime === 'off' || runtime === 'canvas') {
    const saveFile = join(home, 'dsh-pet', 'sharkpig-games.json');
    if (!existsSync(saveFile)) {
      writeFileSync(saveFile, JSON.stringify({ pomodoro: { settings: { runtime } } }, null, 2), 'utf8');
    }
  }

  const pack = resolve(packDir || resolvePackDir());
  const pet = createPetStub({ packDir: pack, log });

  // ── 最小 ctx ────────────────────────────────────────────────
  const routes = [];
  const effects = [];
  const ctx = {
    webServer: {
      port: 0,
      register(opts) {
        routes.push(opts);
        return { dispose() { const i = routes.indexOf(opts); if (i >= 0) routes.splice(i, 1); } };
      },
    },
    on() {},
    effect(fn) {
      const cleanup = fn();
      if (typeof cleanup === 'function') effects.push(cleanup);
      return { dispose: () => cleanup?.() };
    },
  };

  // ── HTTP ────────────────────────────────────────────────────
  const server = createServer(async (req, res) => {
    const url = new URL(req.url || '/', 'http://127.0.0.1');
    try {
      if (url.pathname.startsWith('/dsh-pet-7340') && (await pet.handle(req, res))) return;
      const hit = routes.find((r) => url.pathname === r.path || url.pathname.startsWith(r.path + '/'));
      if (hit) return await hit.handler(req, res);
      if (url.pathname === '/' || url.pathname === '/ui') {
        const html = await readFile(join(ROOT, 'standalone', 'ui.html'));
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        return res.end(html);
      }
      if (url.pathname === '/_info') {
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
        return res.end(JSON.stringify({ ok: true, port, dataHome: home, packDir: pack, routes: routes.map((r) => r.path) }));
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

  await new Promise((ok) => server.listen(port, '127.0.0.1', ok));
  const actual = server.address().port;
  ctx.webServer.port = actual;   // 插件在 apply 时读这个值拼宠物 URL，必须先就位

  // ── 现在才 import 插件（DSH_HOME 已就位） ───────────────────
  const mod = await import(new URL('../lib/index.js', import.meta.url).href);
  mod.apply(ctx);

  const close = async () => {
    for (const fn of effects.reverse()) { try { await fn(); } catch { /* ignore */ } }
    await new Promise((ok) => { server.close(ok); server.closeAllConnections?.(); });
  };

  return { server, port: actual, dataHome: home, packDir: pack, routes, pet, ctx, url: `http://127.0.0.1:${actual}`, close };
}

function resolvePackDir() {
  const candidates = [
    process.env.PET_PACK_DIR,
    join(process.env.USERPROFILE || homedir(), '.dsh', 'dsh-pet', 'pet'),
    join(ROOT, 'pet'),
  ].filter(Boolean);
  for (const dir of candidates) if (existsSync(join(dir, '鲨猪-animation'))) return dir;
  return candidates[0];
}
