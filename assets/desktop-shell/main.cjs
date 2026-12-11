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
const { app, BrowserWindow, ipcMain, screen, Tray, Menu, nativeImage, globalShortcut } = require('electron');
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
let hitStreak = 0;
let tray = null;
let shapeMode = false;
let shapeLocked = false;
let lastShapeRects = [];

function trace(line) {
  if (!TRACE) return;
  try { fs.appendFileSync(TRACE, new Date().toISOString() + ' ' + line + '\n'); } catch { /* ignore */ }
}

function setInteractive(next) {
  if (!win || win.isDestroyed() || shapeMode) return;
  const wantIgnore = !next;
  if (wantIgnore === ignoring) return;
  try {
    win.setIgnoreMouseEvents(wantIgnore, { forward: true });
    ignoring = wantIgnore;
    trace('interactive=' + next + ' ignore=' + wantIgnore);
  } catch (e) {
    // 失败时不要把 ignoring 记成成功：下一拍/看门狗还要继续重试。
    trace('set-ignore-failed=' + String(e && e.message || e));
  }
}

function enforceIgnore() {
  if (!win || win.isDestroyed() || hover || locked || shapeMode) return;
  try {
    win.setIgnoreMouseEvents(true, { forward: true });
    ignoring = true;
  } catch (e) {
    trace('enforce-ignore-failed=' + String(e && e.message || e));
  }
}

app.setName('sharkpig-desktop');
if (process.platform === 'win32') app.setAppUserModelId('com.sharkpig.desktop');

// 只允许一个透明桌面窗；DSH reload 后再拉起应该复用已有实例，而不是叠出第二张全屏窗。
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
app.on('second-instance', () => {
  try { if (win && !win.isDestroyed()) win.showInactive(); } catch { /* ignore */ }
});

function quitDesktop() {
  trace('quit requested');
  try {
    fetch(API_BASE + '/settings', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ desktop: false }),
    }).finally(() => app.quit()).catch(() => app.quit());
  } catch { app.quit(); }
  setTimeout(() => app.quit(), 800);
}

function installTray() {
  try {
    const iconPath = path.join(__dirname, '..', '..', 'pet', '鲨猪-memes', '生气.png');
    let img = nativeImage.createFromPath(iconPath);
    if (!img.isEmpty()) img = img.resize({ width: 16, height: 16 });
    tray = new Tray(img.isEmpty() ? nativeImage.createEmpty() : img);
    tray.setToolTip('鲨猪桌面（Ctrl+Alt+Q 关闭）');
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: '关闭桌面', click: () => quitDesktop() },
    ]));
    tray.on('double-click', () => { try { win && win.showInactive(); } catch { /* ignore */ } });
  } catch (e) {
    trace('tray-error=' + String(e && e.message || e));
  }
}

app.whenReady().then(async () => {
  if (!gotLock) return;
  trace('ready url=' + URL_);
  globalShortcut.register('CommandOrControl+Alt+Q', () => quitDesktop());
  installTray();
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
  trace('setShape=' + typeof win.setShape);
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.setIgnoreMouseEvents(true, { forward: true });
  ignoring = true;
  setInterval(enforceIgnore, 1000);

  ipcMain.on('spg-desktop-hover', (_event, over) => {
    hover = over === true;
    setInteractive(hover || locked);
  });
  ipcMain.on('spg-desktop-lock', (_event, value) => {
    locked = value === true;
    setInteractive(hover || locked);
  });
  ipcMain.on('spg-desktop-shape', (_event, rects) => {
    if (!win || win.isDestroyed() || !Array.isArray(rects) || !rects.length) return;
    const clean = rects
      .map((r) => r && ({
        x: Math.round(Number(r.x)),
        y: Math.round(Number(r.y)),
        width: Math.round(Number(r.width)),
        height: Math.round(Number(r.height)),
      }))
      .filter((r) => Number.isFinite(r.x) && Number.isFinite(r.y) && r.width > 1 && r.height > 1);
    if (!clean.length) return;
    lastShapeRects = clean;
    if (shapeLocked) return;
    try {
      win.setShape(clean);
      if (!shapeMode) {
        shapeMode = true;
        win.setIgnoreMouseEvents(false);
        ignoring = false;
        trace('shape-mode rects=' + JSON.stringify(clean));
      }
    } catch (e) {
      // 某些 Windows/显卡组合的 setShape 不可用 → 继续走 90ms 命中轮询。
      trace('set-shape-failed=' + String(e && e.message || e));
    }
  });
  ipcMain.on('spg-desktop-drag', (_event, active) => {
    if (!win || win.isDestroyed() || !shapeMode) return;
    shapeLocked = active === true;
    if (!shapeLocked) {
      if (lastShapeRects.length) {
        try { win.setShape(lastShapeRects); } catch { /* ignore */ }
      }
      return;
    }
    // 拖拽期间必须让整屏都可接收指针，否则指针一离开宠物矩形就丢失 pointerup/拖拽。
    try {
      const b = win.getContentBounds();
      win.setShape([{ x: 0, y: 0, width: b.width, height: b.height }]);
    } catch { /* ignore */ }
  });
  ipcMain.on('spg-desktop-close', () => {
    quitDesktop();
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
    if (shapeMode) return;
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
      // 两次连续命中才切换，避免动画边缘/坐标抖动让窗口在穿透和可交互之间闪。
      hitStreak = hit === true ? Math.min(3, hitStreak + 1) : Math.max(-3, hitStreak - 1);
      hover = hitStreak >= 2;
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
app.on('will-quit', () => {
  try { globalShortcut.unregisterAll(); } catch { /* ignore */ }
  try { if (tray) tray.destroy(); } catch { /* ignore */ }
  tray = null;
});
