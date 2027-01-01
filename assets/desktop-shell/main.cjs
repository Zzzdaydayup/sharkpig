/**
 * R71 原生桌面壳（Electron 43）。
 *
 * 为什么还要这个：Document PiP 只能是带边框的置顶网页窗，做不到透明、整屏、
 * 点击穿透。真正“桌面宠物”需要一个原生透明窗口，窗口覆盖整块屏幕，默认鼠标
 * 穿透。仅在命中角色、木牌、菜单或拖动期间接收鼠标。
 *
 * 渲染仍复用 /sharkpig-games/desktop 的 Canvas2D 运行时；本进程只负责窗口。
 */
'use strict';
const { app, BrowserWindow, ipcMain, screen, Tray, Menu, nativeImage, globalShortcut } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');

const argOf = (name, dflt) => {
  const hit = process.argv.find((a) => a.startsWith('--' + name + '='));
  return hit ? hit.slice(name.length + 3) : dflt;
};
const URL_ = argOf('url', 'http://127.0.0.1:3080/sharkpig-games/desktop');
const isolated = process.argv.includes('--spg-sandbox');
// Windows 上整块透明窗只有一个缩放因子。固定其坐标系，防止跨不同 DPI 时鼠标和画面分离。
if (process.platform === 'win32') app.commandLine.appendSwitch('force-device-scale-factor', '1');
// dsh web 的浏览器登录 cookie：desktop-routes 把发起 /desktop/launch 的请求 Cookie 传进来。
// Electron 是独立会话，不注入就会在 /sharkpig-games/desktop 上拿到 401（透明空窗）。
const AUTH_COOKIE = process.env.SPG_DESKTOP_COOKIE || '';
delete process.env.SPG_DESKTOP_COOKIE;
const SHOT = argOf('shot', '');
const TRACE = argOf('trace', process.env.TEMP ? path.join(process.env.TEMP, 'sharkpig-desktop-trace.log') : '');

let win = null;
let ignoring = true;
let hover = false;
let locked = false;
let pollBusy = false;
let hitEpoch = 0;
let lastCursor = null;
let lastPoll = 0;
let tray = null;
let globalKeys = null;
let globalKeyBuf = '';

function trace(line) {
  if (!TRACE) return;
  try { fs.appendFileSync(TRACE, new Date().toISOString() + ' ' + line + '\n'); } catch { /* ignore */ }
}

function globalKeyName(vk) {
  if (vk >= 65 && vk <= 90) return String.fromCharCode(vk);
  if (vk >= 48 && vk <= 57) return String.fromCharCode(vk);
  switch (vk) {
    case 8: return 'Backspace';
    case 9: return 'Tab';
    case 13: return 'Enter';
    case 20: return 'CapsLock';
    case 27: return 'Escape';
    case 32: return 'Space';
    case 46: return 'Delete';
    case 160: return 'Shift';
    case 161: return 'ShiftRight';
    case 162: return 'Ctrl';
    case 163: return 'CtrlRight';
    case 164: return 'Alt';
    case 165: return 'AltRight';
    case 91: case 92: return 'Meta';
    case 191: return 'Slash';
    case 192: return 'Backquote';
    default: return '';
  }
}

function stopGlobalKeys() {
  const proc = globalKeys;
  globalKeys = null;
  globalKeyBuf = '';
  try { if (proc && proc.exitCode === null) proc.kill(); } catch { /* ignore */ }
}

/** bongo 在桌面窗里激活时，用系统轮询给 renderer 送全屏键鼠（无需 npm 原生模块）。 */
function startGlobalKeys() {
  if (globalKeys || process.platform !== 'win32') return;
  try {
    const script = path.join(__dirname, 'global-keys.ps1');
    const ps = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const proc = spawn(ps, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script], {
      stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true,
    });
    globalKeys = proc;
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (chunk) => {
      if (globalKeys !== proc) return;
      globalKeyBuf += chunk;
      let at = -1;
      while ((at = globalKeyBuf.indexOf('\n')) >= 0) {
        const line = globalKeyBuf.slice(0, at).trim();
        globalKeyBuf = globalKeyBuf.slice(at + 1);
        const m = /^([DU])\s+(\d+)$/.exec(line);
        if (!m) continue;
        const down = m[1] === 'D';
        const vk = Number(m[2]);
        try {
          if (!win || win.isDestroyed()) continue;
          if (vk === 1 || vk === 2) win.webContents.send('spg-desktop-global', { type: 'mouse', button: vk === 1 ? 'left' : 'right', down });
          else {
            const name = globalKeyName(vk);
            if (name) win.webContents.send('spg-desktop-global', { type: 'key', name, down });
          }
        } catch { /* ignore */ }
      }
    });
    proc.on('exit', () => { if (globalKeys === proc) globalKeys = null; });
    proc.on('error', () => { if (globalKeys === proc) globalKeys = null; });
  } catch { globalKeys = null; }
}

function setInteractive(next) {
  if (!win || win.isDestroyed()) return;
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
  if (!win || win.isDestroyed() || hover || locked) return;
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
  // 宿主监听自己创建的子进程退出，统一收回桌面模式，包括 Alt+F4 和异常崩溃。
  app.quit();
}
if (process.connected) {
  process.on('message', msg => { if (msg === 'close') quitDesktop(); });
  process.once('disconnect', quitDesktop);
}

function desktopBounds() {
  const displays = screen.getAllDisplays();
  const x = Math.min(...displays.map(d => d.bounds.x));
  const y = Math.min(...displays.map(d => d.bounds.y));
  return {
    x, y,
    width: Math.max(...displays.map(d => d.bounds.x + d.bounds.width)) - x,
    height: Math.max(...displays.map(d => d.bounds.y + d.bounds.height)) - y,
  };
}

function layout() {
  const b = win.getContentBounds();
  return { native:true, bounds:b, primary:screen.getPrimaryDisplay().id,
    displays:screen.getAllDisplays().map(({id,workArea:a}) => ({
      id, x:a.x-b.x, y:a.y-b.y, width:a.width, height:a.height,
    })) };
}

function unlock() {
  hitEpoch++;
  locked = hover = false;
  lastCursor = null;
  setInteractive(false);
}

function refreshDisplays() {
  if (!win || win.isDestroyed()) return;
  unlock();
  win.setBounds(desktopBounds(), false);
  win.webContents.send('spg-desktop-layout', layout());
}

async function pollHit() {
  if (!win || win.isDestroyed() || pollBusy || locked) return;
  const p = screen.getCursorScreenPoint();
  const now = Date.now();
  if (lastCursor && p.x === lastCursor.x && p.y === lastCursor.y && now - lastPoll < 72) return;
  lastCursor = p;
  lastPoll = now;
  const b = win.getContentBounds();
  const x = p.x - b.x, y = p.y - b.y;
  const epoch = hitEpoch;
  pollBusy = true;
  try {
    const hit = await win.webContents.executeJavaScript(
      '!!(window.__spgDesktopHitAt && window.__spgDesktopHitAt(' + x + ',' + y + '))'
    ).catch(() => false);
    if (epoch !== hitEpoch || locked) return;
    hover = hit;
    setInteractive(hit);
  } finally { pollBusy = false; }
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
  if (!isolated) {
    globalShortcut.register('CommandOrControl+Alt+Q', quitDesktop);
    installTray();
  }
  win = new BrowserWindow({
    ...desktopBounds(),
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
  const origin = new URL(URL_).origin;
  if (AUTH_COOKIE) {
    win.webContents.session.webRequest.onBeforeSendHeaders((details, callback) => {
      if (new URL(details.url).origin === origin) details.requestHeaders.Cookie = AUTH_COOKIE;
      callback({ requestHeaders:details.requestHeaders });
    });
  }
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.setIgnoreMouseEvents(true, { forward: true });
  ignoring = true;
  setInterval(enforceIgnore, 1000);

  ipcMain.on('spg-desktop-lock', (_event, value) => {
    if (value !== true) { unlock(); return; }
    hitEpoch++;
    locked = true;
    setInteractive(true);
  });
  ipcMain.on('spg-desktop-global', (_event, value) => {
    if (value === true && !isolated) startGlobalKeys();
    else stopGlobalKeys();
  });
  ipcMain.on('spg-desktop-close', quitDesktop);
  ipcMain.handle('spg-desktop-info', layout);
  ipcMain.once('spg-desktop-ready', () => {
    trace('desktop-ready');
    if (process.connected) process.send('ready');
  });
  for (const event of ['display-added', 'display-removed', 'display-metrics-changed']) {
    screen.on(event, refreshDisplays);
  }
  win.on('blur', unlock);
  win.on('unresponsive', quitDesktop);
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
  win.webContents.on('render-process-gone', quitDesktop);
  win.on('closed', () => { win = null; app.quit(); });
  await win.loadURL(URL_);
  setInterval(pollHit, 20);
}).catch((e) => {
  trace('fatal=' + String(e && e.stack || e));
  try { fs.appendFileSync(TRACE || path.join(__dirname, 'desktop-shell-error.log'), String(e && e.stack || e) + '\n'); } catch { /* ignore */ }
  app.exit(1);
});

app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => {
  stopGlobalKeys();
  try { globalShortcut.unregisterAll(); } catch { /* ignore */ }
  try { if (tray) tray.destroy(); } catch { /* ignore */ }
  tray = null;
});
