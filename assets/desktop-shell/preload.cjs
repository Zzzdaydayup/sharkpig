'use strict';
// 原生桌面壳只暴露这三个能力，页面拿不到 Node/Electron 任意 API。
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('spgDesktop', {
  native: true,
  setHover(over) { ipcRenderer.send('spg-desktop-hover', over === true); },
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
