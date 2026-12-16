/**
 * adapters/dsh/desktop-routes.js —— R71 原生桌面壳的 HTTP 壳
 *
 * 从 routes.js 拆出，避免单体路由继续变胖（架构棘轮 1550）。
 * 一次只拉起一个 Electron；关闭/重开走 /desktop/close。
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export function createDesktopRoutes({ deps, json }) {
  let desktopProc = null;
  let desktopLastError = '';

  return async function handleDesktopRoutes(req, res, rest) {
    if (rest === '/desktop/launch' && req.method === 'POST') {
      try {
        if (desktopProc && desktopProc.exitCode === null && !desktopProc.killed) {
          json(res, 200, { ok: true, pid: desktopProc.pid, reused: true });
          return true;
        }
        const home = process.env.DSH_HOME || join(process.env.USERPROFILE || process.env.HOME || '', '.dsh');
        const exe = process.env.SPG_ELECTRON_PATH || join(home, 'electron', 'electron.exe');
        if (!existsSync(exe)) {
          json(res, 200, { ok: false, reason: 'no-electron', detail: exe });
          return true;
        }
        const helper = fileURLToPath(new URL('../../assets/desktop-shell/main.cjs', import.meta.url));
        if (!existsSync(helper)) {
          json(res, 200, { ok: false, reason: 'no-helper', detail: helper });
          return true;
        }
        const apiUrl = 'http://127.0.0.1:' + (deps.port || 3080) + '/sharkpig-games/desktop';
        const args = [helper, '--url=' + apiUrl, '--api=http://127.0.0.1:' + (deps.port || 3080) + '/sharkpig-games'];
        if (process.env.SPG_DESKTOP_SHOT) args.push('--shot=' + process.env.SPG_DESKTOP_SHOT);
        if (process.env.SPG_DESKTOP_TRACE) args.push('--trace=' + process.env.SPG_DESKTOP_TRACE);
        const env = { ...process.env };
        delete env.ELECTRON_RUN_AS_NODE;
        // DSH Web 的鉴权 cookie 在浏览器会话里；独立 Electron 进程没有这份会话。
        // 把发起 /desktop/launch 的请求 Cookie 交给桌面壳，只在本窗口的同源请求上注入，
        // 否则 loadURL(`/sharkpig-games/desktop`) 会得到 401（桌面“消失”的根因）。
        const cookie = req && req.headers && req.headers.cookie ? String(req.headers.cookie) : '';
        if (cookie) env.SPG_DESKTOP_COOKIE = cookie;
        else delete env.SPG_DESKTOP_COOKIE;
        const proc = spawn(exe, args, { detached: true, stdio: 'ignore', env, windowsHide: false });
        desktopProc = proc;
        desktopLastError = '';
        proc.on('exit', () => { if (desktopProc === proc) desktopProc = null; });
        proc.on('error', (err) => { desktopLastError = String(err && err.message || err); });
        const started = await new Promise((resolve) => {
          let settled = false;
          const done = (v) => { if (!settled) { settled = true; resolve(v); } };
          proc.once('spawn', () => done(true));
          proc.once('error', () => done(false));
          setTimeout(() => done(true), 900);
        });
        proc.unref();
        if (!started) {
          json(res, 200, { ok: false, reason: 'spawn-failed', detail: desktopLastError });
          return true;
        }
        json(res, 200, { ok: true, pid: proc.pid });
        return true;
      } catch (e) {
        json(res, 200, { ok: false, reason: 'launch-error', detail: String(e && e.message || e) });
        return true;
      }
    }
    if (rest === '/desktop/close' && req.method === 'POST') {
      try {
        if (desktopProc && desktopProc.exitCode === null) desktopProc.kill();
      } catch { /* ignore */ }
      desktopProc = null;
      json(res, 200, { ok: true });
      return true;
    }
    return false;
  };
}
