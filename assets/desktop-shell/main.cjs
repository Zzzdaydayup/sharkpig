/**
 * R71 原生桌面壳（Electron 43）。
 *
 * 为什么还要这个：Document PiP 只能是带边框的置顶网页窗，做不到透明、整屏、
 * 点击穿透。真正“桌面宠物”需要一个原生透明窗口，窗口覆盖整块屏幕，默认鼠标
 * 穿透；只有指针落在猪身上时才切回可交互，离开立刻恢复穿透。
 *
 * 渲染仍复用 /sharkpig-games/desktop 的 Canvas2D 运行时；本进程只负责窗口。
 */
'use strict';
const { app, BrowserWindow, ipcMain, screen } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

const argOf = (name, dflt) => {
  const hit = process.argv.find((a) => a.startsWith('--' + name + '='));
  return hit ? hit.slice(name.length + 3) : dflt;
};
const URL_ = argOf('url', 'http://127.0.0.1:3080/sharkpig-games/desktop');
const API_BASE = argOf('api', 'http://127.0.0.1:3080/sharkpig-games');
const SHOT = argOf('shot', '');
const TRACE = argOf('trace', process.env.TEMP ? path.join(process.env.TEMP, 'sharkpig-desktop-trace.log') : '');

let win = null;
let ignoring = true;
let hover = false;
let locked = false;
let pollBusy = false;

function trace(line) {
  if (!TRACE) return;
  try { fs.appendFileSync(TRACE, new Date().toISOString() + ' ' + line + '\n'); } catch { /* ignore */ }
}

function setInteractive(next) {
  if (!win || win.isDestroyed()) return;
  const wantIgnore = !next;
  if (wantIgnore === ignoring) return;
  ignoring = wantIgnore;
  try { win.setIgnoreMouseEvents(wantIgnore, { forward: true }); } catch { /* ignore */ }
  trace('interactive=' + next + ' ignore=' + wantIgnore);
}

app.setName('sharkpig-desktop');
if (process.platform === 'win32') app.setAppUserModelId('com.sharkpig.desktop');

app.whenReady().then(async () => {
  trace('ready url=' + URL_);
  const displays = screen.getAllDisplays();
  // 主屏优先；跨屏时用所有屏幕的并集，宠物可以跨屏活动。
  const primary = screen.getPrimaryDisplay();
  let x = primary.bounds.x;
  let y = primary.bounds.y;
  let right = primary.bounds.x + primary.bounds.width;
  let bottom = primary.bounds.y + primary.bounds.height;
  for (const d of displays) {
    x = Math.min(x, d.bounds.x);
    y = Math.min(y, d.bounds.y);
    right = Math.max(right, d.bounds.x + d.bounds.width);
    bottom = Math.max(bottom, d.bounds.y + d.bounds.height);
  }

  win = new BrowserWindow({
    x, y, width: right - x, height: bottom - y,
    transparent: true, frame: false, hasShadow: false, resizable: false,
    movable: false, minimizable: false, maximizable: false, fullscreenable: false,
    skipTaskbar: true, focusable: true, show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      sandbox: false,
    },
  });
  win.setMenuBarVisibility(false);
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.setIgnoreMouseEvents(true, { forward: true });
  ignoring = true;

  ipcMain.on('spg-desktop-hover', (_event, over) => {
    hover = over === true;
    setInteractive(hover || locked);
  });
  ipcMain.on('spg-desktop-lock', (_event, value) => {
    locked = value === true;
    setInteractive(hover || locked);
  });
  ipcMain.on('spg-desktop-close', () => {
    trace('close requested');
    // 先把设置关掉，再退出；否则下次打开设置还显示“桌面模式：开”。
    try {
      fetch(API_BASE + '/settings', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ desktop: false }),
      }).finally(() => app.quit()).catch(() => app.quit());
    } catch { app.quit(); }
    setTimeout(() => app.quit(), 800);
  });
  ipcMain.handle('spg-desktop-info', () => ({
    native: true,
    bounds: win ? win.getBounds() : null,
  }));

  win.once('ready-to-show', () => {
    win.showInactive();
    trace('shown bounds=' + JSON.stringify(win.getBounds()));
  });
  win.webContents.on('did-finish-load', () => {
    trace('loaded');
    if (SHOT) {
      setTimeout(async () => {
        try {
          const img = await win.webContents.capturePage();
          fs.writeFileSync(SHOT, img.toPNG());
          trace('shot=' + SHOT);
        } catch (e) {
          trace('shot-error=' + String(e && e.message || e));
        }
      }, 2200);
    }
  });
  win.webContents.on('render-process-gone', (_e, details) => trace('render-gone ' + JSON.stringify(details)));
  win.on('closed', () => { win = null; app.quit(); });
  await win.loadURL(URL_);
  trace('url=' + URL_);

  // 兜底命中轮询：不依赖 setIgnoreMouseEvents(forward) 在每台 Windows 上都能收到 mousemove。
  setInterval(async () => {
    if (!win || win.isDestroyed() || pollBusy) return;
    pollBusy = true;
    try {
      const p = screen.getCursorScreenPoint();
      const b = win.getContentBounds();
      const x = p.x - b.x;
      const y = p.y - b.y;
      const hit = await win.webContents.executeJavaScript(
        '!!(window.__spgDesktopHitAt && window.__spgDesktopHitAt(' + x + ',' + y + '))',
        true,
      ).catch(() => false);
      hover = hit === true;
      setInteractive(hover || locked);
    } finally {
      pollBusy = false;
    }
  }, 90);
}).catch((e) => {
  trace('fatal=' + String(e && e.stack || e));
  try { fs.appendFileSync(TRACE || path.join(__dirname, 'desktop-shell-error.log'), String(e && e.stack || e) + '\n'); } catch { /* ignore */ }
  app.exit(1);
});

app.on('window-all-closed', () => app.quit());
