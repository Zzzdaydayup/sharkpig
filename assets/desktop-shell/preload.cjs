'use strict';
// 页面只能通知窗口状态、接收工作区和敲键盘事件。
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('spgDesktop', {
  native: true,
  ready() { ipcRenderer.send('spg-desktop-ready'); },
  onLayout(cb) {
    if (typeof cb === 'function') ipcRenderer.on('spg-desktop-layout', (_event, value) => cb(value));
  },
  setLock(value) { ipcRenderer.send('spg-desktop-lock', value === true); },
  startGlobalInput() { ipcRenderer.send('spg-desktop-global', true); },
  stopGlobalInput() { ipcRenderer.send('spg-desktop-global', false); },
  onGlobalInput(cb) {
    if (typeof cb !== 'function') return;
    ipcRenderer.on('spg-desktop-global', (_event, evt) => {
      try { cb(evt); } catch { /* ignore */ }
    });
  },
  close() { ipcRenderer.send('spg-desktop-close'); },
  info() { return ipcRenderer.invoke('spg-desktop-info'); },
});
