// =====================================================================
// 89b · 敲键盘模式（bongo）的浏览器层
//
// 与 dsh-pet helper 里的版本同一套 612×354 WebGL 网格：头部椭圆权重 + 左臂肩根权重，
// 10 张透明 WebP 由 /sharkpig-games/bongo/ 静态路由提供。这里只负责在 DSH 页面里：
//   · 动态装载 bongo-scene.js / bongo.js（同源脚本；加载一次）
//   · 在 shadow root 里建一个与默认鲨猪同一位置的 canvas，挂到 PetBongo.mount
//   · 把页面的 keydown/keyup、mousedown/mouseup、mousemove 转给它（页面聚焦时）
// 模式的生命周期（是否显示、和默认鲨猪/旅游互斥、菜单入口）在 86-runtime-mount 里。
// =====================================================================

const SPG_BONGO_KEY_BY_CODE = Object.freeze({
  KeyA: 'A', KeyB: 'B', KeyC: 'C', KeyD: 'D', KeyE: 'E', KeyF: 'F', KeyG: 'G', KeyH: 'H',
  KeyI: 'I', KeyJ: 'J', KeyK: 'K', KeyL: 'L', KeyM: 'M', KeyN: 'N', KeyO: 'O', KeyP: 'P',
  KeyQ: 'Q', KeyR: 'R', KeyS: 'S', KeyT: 'T', KeyU: 'U', KeyV: 'V', KeyW: 'W', KeyX: 'X',
  KeyY: 'Y', KeyZ: 'Z', Digit0: '0', Digit1: '1', Digit2: '2', Digit3: '3', Digit4: '4',
  Digit5: '5', Digit6: '6', Digit7: '7', Digit8: '8', Digit9: '9',
  Space: 'Space', Enter: 'Enter', NumpadEnter: 'Enter', Backspace: 'Backspace', Tab: 'Tab',
  CapsLock: 'CapsLock', Escape: 'Escape', Backquote: 'Backquote', Slash: 'Slash',
  Delete: 'Delete', ShiftLeft: 'Shift', ShiftRight: 'ShiftRight',
  ControlLeft: 'Ctrl', ControlRight: 'CtrlRight', AltLeft: 'Alt', AltRight: 'AltRight',
  MetaLeft: 'Meta', MetaRight: 'Meta',
});

/** KeyboardEvent.code → bongo-scene 的键名；未知键返回 ''（不吞事件）。 */
function spgBongoKeyName(code) {
  return Object.prototype.hasOwnProperty.call(SPG_BONGO_KEY_BY_CODE, code) ? SPG_BONGO_KEY_BY_CODE[code] : '';
}

/** 视口内的鼠标位置 → bongo 约定的 [-1,1]（右为 +x、下为 +y）。 */
function spgBongoPointer(clientX, clientY, vw, vh) {
  const w = Number(vw) > 0 ? Number(vw) : 1;
  const h = Number(vh) > 0 ? Number(vh) : 1;
  const x = (Number(clientX) / w) * 2 - 1;
  const y = (Number(clientY) / h) * 2 - 1;
  return {
    x: Math.max(-1, Math.min(1, Number.isFinite(x) ? x : 0)),
    y: Math.max(-1, Math.min(1, Number.isFinite(y) ? y : 0)),
  };
}

let spgBongoLoadPromise = null;

/** 2026-12-16：用户反馈 bongo 相对默认鲨猪偏大；不做运行时缩放，固定收小到这里。 */
const SPG_BONGO_WIDTH_FACTOR = 0.8;

/** 动态加载同源脚本：scene 在前，renderer 在后。已加载则直接过。 */
function spgBongoLoadScripts(api) {
  if (globalThis.PetBongo && typeof globalThis.PetBongo.mount === 'function'
      && globalThis.PET_BONGO_SCENE && globalThis.PET_BONGO_KEYS) {
    return Promise.resolve();
  }
  if (spgBongoLoadPromise) return spgBongoLoadPromise;
  const loadOne = (src) => new Promise((resolve, reject) => {
    const el = document.createElement('script');
    el.src = src;
    el.async = false;
    el.setAttribute('data-spg-bongo-script', '');
    el.onload = () => resolve();
    el.onerror = () => reject(new Error('bongo script load failed: ' + src));
    (document.head || document.documentElement).appendChild(el);
  });
  spgBongoLoadPromise = Promise.resolve()
    .then(() => loadOne(api + '/bongo/bongo-scene.js'))
    .then(() => loadOne(api + '/bongo/bongo.js'))
    .catch((err) => { spgBongoLoadPromise = null; throw err; });
  return spgBongoLoadPromise;
}

/**
 * 在 shadow root 里打开一个 bongo 控制器。
 * 返回 Promise<{canvas, instance, hitTest, close}>；加载/挂载失败会 reject（调用方 warn）。
 */
async function spgBongoCreate(opts) {
  const api = String(opts.api || '');
  await spgBongoLoadScripts(api);
  const scene = globalThis.PET_BONGO_SCENE;
  const PetBongo = globalThis.PetBongo;
  if (!scene || !PetBongo || typeof PetBongo.mount !== 'function') {
    throw new Error('bongo runtime scripts not ready');
  }
  // 场景配置里的路径是 dsh-pet helper 的相对路径；在 DSH 页面里改写为同源路由。
  try {
    const layers = scene.layers || {};
    for (const key of Object.keys(layers)) {
      const value = String(layers[key] || '');
      if (value.indexOf('bongo-art/') === 0) layers[key] = api + '/bongo/' + value.slice('bongo-art/'.length);
    }
  } catch { /* mount 会报真实错误 */ }

  const rect = opts.rect || { left: 0, top: 0, width: 420, height: 236.25 };
  const rawWidth = Number(rect.width) > 0 ? Number(rect.width) : 420;
  const width = Math.max(160, rawWidth * SPG_BONGO_WIDTH_FACTOR);
  const height = Math.max(90, width * 236.25 / 420); // 与 helper 的 420×236.25 舞台保持一致
  const rawLeft = Number.isFinite(Number(rect.left)) ? Number(rect.left) : 0;
  const bottom = Number.isFinite(Number(rect.bottom))
    ? Number(rect.bottom)
    : (Number(rect.top) || 0) + (Number(rect.height) > 0 ? Number(rect.height) : height);
  let left = rawLeft + (rawWidth - width) / 2;
  let top = bottom - height;

  const canvas = document.createElement('canvas');
  canvas.className = 'spg-bongo-canvas';
  canvas.setAttribute('data-spg-bongo-canvas', '');
  canvas.setAttribute('aria-hidden', 'true');
  try {
    canvas.style.position = 'fixed';
    canvas.style.left = Math.round(left) + 'px';
    canvas.style.top = Math.round(top) + 'px';
    canvas.style.width = width + 'px';
    canvas.style.height = height + 'px';
    canvas.style.pointerEvents = 'auto';
    canvas.style.zIndex = '2147482000'; // 低于 shadow 内的自建右键菜单（2147483000）
    canvas.style.userSelect = 'none';
    canvas.style.touchAction = 'none';
    canvas.style.background = 'transparent';
    shadowAppend(opts.shadow, canvas);
  } catch (err) {
    try { canvas.remove(); } catch { /* ignore */ }
    throw err;
  }

  function shadowAppend(shadow, node) {
    if (shadow && typeof shadow.appendChild === 'function') shadow.appendChild(node);
    else document.body.appendChild(node);
  }

  let inst = null;
  try {
    inst = PetBongo.mount(canvas, { scene, keys: globalThis.PET_BONGO_KEYS });
    if (!inst) throw new Error('bongo mount returned null');
  } catch (err) {
    try { canvas.remove(); } catch { /* ignore */ }
    throw err;
  }

  const win = globalThis;
  const getViewport = typeof opts.getViewport === 'function' ? opts.getViewport : () => ({
    w: Number(win.innerWidth) || 0, h: Number(win.innerHeight) || 0,
  });
  let drag = null;
  function setCanvasPosition() {
    try {
      if (typeof opts.fitPosition === 'function') {
        const next = opts.fitPosition(left, top, width, height);
        left = next.left;
        top = next.top;
      }
      canvas.style.left = Math.round(left) + 'px';
      canvas.style.top = Math.round(top) + 'px';
    } catch { /* ignore */ }
  }
  function hitAt(clientX, clientY) {
    try {
      const r = canvas.getBoundingClientRect();
      if (clientX < r.left || clientX >= r.right || clientY < r.top || clientY >= r.bottom) return false;
      const hb = scene.hitBox;
      if (hb && Number(scene.w) > 0 && Number(scene.h) > 0) {
        const x0 = r.left + (Number(hb.x0) / Number(scene.w)) * r.width;
        const x1 = r.left + (Number(hb.x1) / Number(scene.w)) * r.width;
        const y0 = r.top + (Number(hb.y0) / Number(scene.h)) * r.height;
        const y1 = r.top + (Number(hb.y1) / Number(scene.h)) * r.height;
        if (clientX < x0 || clientX >= x1 || clientY < y0 || clientY >= y1) return false;
      }
      return true;
    } catch { return false; }
  }
  function eventHits(evt) {
    if (!evt) return false;
    try {
      if (typeof evt.composedPath === 'function') {
        const path = evt.composedPath();
        if (path && path.length && path.indexOf(canvas) < 0) return false;
      }
      return hitAt(evt.clientX, evt.clientY);
    } catch { return false; }
  }
  const onKeyDown = (evt) => {
    const name = spgBongoKeyName(evt && evt.code);
    if (!name) return;
    try { inst.press(name); } catch { /* ignore */ }
  };
  const onKeyUp = (evt) => {
    const name = spgBongoKeyName(evt && evt.code);
    if (!name) return;
    try { inst.release(name); } catch { /* ignore */ }
  };
  const onPointerMove = (evt) => {
    try {
      const vp = getViewport() || {};
      const p = spgBongoPointer(evt.clientX, evt.clientY, vp.w, vp.h);
      inst.pointer(p.x, p.y);
    } catch { /* ignore */ }
    if (!drag) return;
    try {
      const dx = evt.clientX - drag.startX;
      const dy = evt.clientY - drag.startY;
      if (!drag.moved && Math.hypot(dx, dy) < 3) return;
      drag.moved = true;
      drag.dx = dx;
      drag.dy = dy;
      const vp = getViewport() || {};
      const vw = Number(vp.w) > 0 ? Number(vp.w) : (Number(win.innerWidth) || 0);
      const vh = Number(vp.h) > 0 ? Number(vp.h) : (Number(win.innerHeight) || 0);
      left = Math.max(0, Math.min(Math.max(0, vw - width), drag.left + dx));
      top = Math.max(0, Math.min(Math.max(0, vh - height), drag.top + dy));
      setCanvasPosition();
    } catch { /* ignore */ }
  };
  const onMouseDown = (evt) => {
    if (!evt) return;
    if (evt.button === 0) {
      try { inst.mouse('left', true); } catch { /* ignore */ }
      let over = false;
      try { over = hitAt(evt.clientX, evt.clientY) && (typeof evt.composedPath !== 'function'
        || evt.composedPath().indexOf(canvas) >= 0); } catch { over = false; }
      if (over) {
        drag = { startX: evt.clientX, startY: evt.clientY, left, top, dx: 0, dy: 0, moved: false };
        try { if (typeof opts.onDragStart === 'function') opts.onDragStart(); } catch { /* ignore */ }
      }
    }
    else if (evt.button === 2) { try { inst.mouse('right', true); } catch { /* ignore */ } }
  };
  const onMouseUp = (evt) => {
    if (!evt) return;
    if (evt.button === 0) {
      try { inst.mouse('left', false); } catch { /* ignore */ }
      const ended = drag;
      drag = null;
      if (ended) {
        try {
          if (typeof opts.onDragEnd === 'function') {
            opts.onDragEnd({ dx: ended.dx, dy: ended.dy, left, top, width, height, moved: ended.moved });
          }
        } catch { /* ignore */ }
      }
    }
    else if (evt.button === 2) { try { inst.mouse('right', false); } catch { /* ignore */ } }
  };
  const onReset = () => {
    if (drag) onMouseUp({button:0});
    try { inst.reset(); } catch { /* ignore */ }
  };
  const onVisibility = () => { try { if (document.visibilityState === 'hidden') inst.reset(); } catch { /* ignore */ } };
  const onContext = (evt) => {
    if (typeof opts.onContextMenu !== 'function') return;
    try {
      if (!eventHits(evt)) return;
      evt.preventDefault();
      opts.onContextMenu({ clientX: evt.clientX, clientY: evt.clientY });
    } catch { /* ignore */ }
  };

  try {
    win.addEventListener('keydown', onKeyDown, true);
    win.addEventListener('keyup', onKeyUp, true);
    win.addEventListener('mousemove', onPointerMove, true);
    win.addEventListener('mousedown', onMouseDown, true);
    win.addEventListener('mouseup', onMouseUp, true);
    win.addEventListener('blur', onReset);
    document.addEventListener('visibilitychange', onVisibility);
    if (typeof opts.onContextMenu === 'function') win.addEventListener('contextmenu', onContext, true);
  } catch { /* 监听失败时仍可点击退出；模式本身可关闭 */ }

  let closed = false;
  if (typeof opts.fitPosition === 'function') setCanvasPosition();
  return {
    canvas,
    reflow: setCanvasPosition,
    instance: inst,
    hitTest(evt) {
      return eventHits(evt);
    },
    hitAt,
    close() {
      if (closed) return;
      closed = true;
      try { win.removeEventListener('keydown', onKeyDown, true); } catch { /* ignore */ }
      try { win.removeEventListener('keyup', onKeyUp, true); } catch { /* ignore */ }
      try { win.removeEventListener('mousemove', onPointerMove, true); } catch { /* ignore */ }
      try { win.removeEventListener('mousedown', onMouseDown, true); } catch { /* ignore */ }
      try { win.removeEventListener('mouseup', onMouseUp, true); } catch { /* ignore */ }
      try { win.removeEventListener('blur', onReset); } catch { /* ignore */ }
      try { if (typeof opts.onContextMenu === 'function') win.removeEventListener('contextmenu', onContext, true); } catch { /* ignore */ }
      try { document.removeEventListener('visibilitychange', onVisibility); } catch { /* ignore */ }
      if (drag) {
        drag = null;
        try { if (typeof opts.onDragEnd === 'function') opts.onDragEnd({ dx: 0, dy: 0, left, top, width, height, moved: false }); } catch { /* ignore */ }
      }
      try { inst.destroy(); } catch { /* ignore */ }
      try { canvas.remove(); } catch { /* ignore */ }
    },
  };
}

globalThis.SPG_BONGO = {
  keyName: spgBongoKeyName,
  pointer: spgBongoPointer,
  create: spgBongoCreate,
};
