/**
 * adapters/dsh/desktop-routes.js —— R71 原生桌面壳的 HTTP 壳
 *
 * 从 routes.js 拆出，避免单体路由继续变胖（架构棘轮 1550）。
 * 一次只拉起一个 Electron；关闭/重开走 /desktop/close。
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export function createDesktopRoutes({ deps, json }) {
  // 只有收到桌面页首帧确认的子进程才接管网页。设置由宿主提交，不依赖托盘进程的 HTTP 登录态。
  let current = null;
  let popup = false;
  let closing = Promise.resolve();
  let revision = 0;

  function setEnabled(enabled) {
    const s = deps.P().settings;
    if (!!s.desktop === enabled) return;
    s.desktop = enabled;
    deps.persist();
  }

  function stop(clear = true) {
    popup = false;
    revision++;
    const session = current;
    current = null;
    if (clear) setEnabled(false);
    if (!session) return closing;
    session.finish(false);
    const proc = session.proc;
    closing = new Promise(resolve => {
      const timeout = setTimeout(() => {
        try { proc.kill(); } catch { /* 已退出 */ }
        resolve();
      }, 1800);
      proc.once('exit', () => { clearTimeout(timeout); resolve(); });
      try { proc.send('close', () => {}); } catch { /* 超时后兜底 */ }
    });
    return closing;
  }
  // 热重载时只关闭自己创建的窗口，保留用户选择，下一实例可恢复。
  deps.llmCtx?.effect?.(() => () => { void stop(false); });

  async function launch(req) {
    const request = revision;
    await closing;
    if (request !== revision) return { ok:false, reason:'cancelled' };
    if (current) {
      const session = current;
      const ok = await session.started;
      return ok && current === session ? { ok:true, pid:session.proc.pid, reused:true } : { ok:false, reason:'cancelled' };
    }
    const home = process.env.DSH_HOME || join(process.env.USERPROFILE || process.env.HOME || '', '.dsh');
    const exe = process.env.SPG_ELECTRON_PATH || join(home, 'electron', 'electron.exe');
    const helper = fileURLToPath(new URL('../../assets/desktop-shell/main.cjs', import.meta.url));
    const port = req.socket?.localPort || deps.port;
    if (!existsSync(exe) || !existsSync(helper) || !port) {
      setEnabled(false);
      return { ok:false, reason:!existsSync(exe) ? 'no-electron' : !port ? 'no-port' : 'no-helper' };
    }
    const args = [helper, '--url=http://127.0.0.1:' + port + '/sharkpig-games/desktop'];
    if (existsSync(join(home, '.spg-sandbox'))) {
      args.push('--user-data-dir=' + join(home,'desktop-profile'), '--spg-sandbox');
      if (process.env.SPG_DESKTOP_E2E === '1') args.push('--remote-debugging-port=0');
    }
    if (process.env.SPG_DESKTOP_SHOT) args.push('--shot=' + process.env.SPG_DESKTOP_SHOT);
    if (process.env.SPG_DESKTOP_TRACE) args.push('--trace=' + process.env.SPG_DESKTOP_TRACE);
    const env = { ...process.env, SPG_DESKTOP_COOKIE:String(req.headers?.cookie || '') };
    delete env.ELECTRON_RUN_AS_NODE;
    const proc = spawn(exe, args, { stdio:['ignore','ignore','ignore','ipc'], env, windowsHide:true });
    const session = current = { proc, ready:false };
    session.started = new Promise(resolve => { session.finish = resolve; });
    const failed = () => {
      session.finish(false);
      if (current !== session) return;
      current = null;
      setEnabled(false);
    };
    proc.once('exit', failed);
    proc.on('error', failed);
    proc.on('message', msg => {
      if (current !== session || msg !== 'ready' || session.ready) return;
      session.ready = true;
      setEnabled(true);
      session.finish(true);
    });
    const timer = setTimeout(() => session.finish(false), 12000);
    const ok = await session.started;
    clearTimeout(timer);
    if (!ok || current !== session) {
      if (current === session) void stop();
      return { ok:false, reason:request !== revision ? 'cancelled' : 'desktop-unavailable' };
    }
    return { ok:true, pid:proc.pid };
  }

  async function handle(req, res, rest) {
    if (req.method === 'GET' && rest === '/desktop') {
      res.setHeader('content-type', 'text/html; charset=utf-8');
      res.setHeader('cache-control', 'no-store');
      res.end('<!doctype html><html><head><meta charset="utf-8">'
        + '<meta name="viewport" content="width=device-width,initial-scale=1">'
        + '<style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:transparent}'
        + 'body{position:relative}#stage{position:fixed;inset:0}</style></head>'
        + '<body><div id="stage"></div>'
        + '<script src="' + deps.ROUTE + '/runtime/renderer.js"></script>'
        + '<script src="' + deps.ROUTE + '/bongo/controller.js"></script>'
        + '<script src="' + deps.ROUTE + '/desktop.js"></script></body></html>');
      return true;
    }
    if (req.method === 'GET' && rest === '/desktop.js') {
      const buf = await readFile(new URL('../../assets/desktop/desktop.js', import.meta.url));
      res.setHeader('content-type', 'text/javascript; charset=utf-8');
      res.setHeader('cache-control', 'no-store');
      res.end(buf);
      return true;
    }
    if (req.method !== 'POST') return false;
    if (rest === '/desktop/launch') {
      try { json(res, 200, await launch(req)); }
      catch { if (!current) setEnabled(false); json(res, 200, { ok:false, reason:'launch-error' }); }
      return true;
    }
    if (rest === '/desktop/close') {
      await stop();
      json(res, 200, { ok:true });
      return true;
    }
    return false;
  }
  handle.stop = stop;
  handle.popup = () => { if (!current) popup = true; };
  handle.status = () => {
    const settings = deps.P().settings;
    return {
      enabled:!!settings.desktop, active:!!current?.ready, popup,
      physics:settings.physics !== false, clickSound:settings.clickSound !== false,
    };
  };
  return handle;
}
