'use strict';
// 原生桌面壳只暴露这三个能力，页面拿不到 Node/Electron 任意 API。
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('spgDesktop', {
  native: true,
  setHover(over) { ipcRenderer.send('spg-desktop-hover', over === true); },
  setLock(value) { ipcRenderer.send('spg-desktop-lock', value === true); },
  setDrag(active) { ipcRenderer.send('spg-desktop-drag', active === true); },
  setShape(rects) { ipcRenderer.send('spg-desktop-shape', Array.isArray(rects) ? rects : []); },
  close() { ipcRenderer.send('spg-desktop-close'); },
  info() { return ipcRenderer.invoke('spg-desktop-info'); },
});
