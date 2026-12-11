/**
 * R71 桌面模式（Document PiP 独立文档）的最小运行时。
 *
 * 为什么不是把 DSH 页面里的 canvas 搬过去：PiP 文档可见时 DSH 标签页可能在后台，
 * 后台标签的 rAF 会被节流/暂停，宠物就会冻住。这里在 PiP 文档里独立跑一个渲染器，
 * 只通过 HTTP 与宿主同步，进程/帧循环都属于 PiP 文档。
 */
(function () {
  'use strict';
  const API = '/sharkpig-games';
  const stage = document.getElementById('stage');
  if (!stage) return;
  const nativeBridge = window.spgDesktop && window.spgDesktop.native ? window.spgDesktop : null;
  let renderer = null;
  let lastKey = '';
  let drag = null;
  let audio = null;
  let lastPose = { x: 0.5, y: 0.92, scale: 1, flip: false };
  let lastSpeechKey = '';
  let menuEl = null;

  function setLock(value) {
    try { nativeBridge && nativeBridge.setLock(value === true); } catch { /* ignore */ }
  }

  let shapeTimer = 0;
  function pushShape() {
    if (!nativeBridge || typeof nativeBridge.setShape !== 'function') return;
    const rects = [];
    const add = (el, pad) => {
      if (!el) return;
      try {
        const r = el.getBoundingClientRect();
        if (!(r.width > 1) || !(r.height > 1)) return;
        const p = pad || 0;
        rects.push({
          x: Math.max(0, Math.floor(r.left - p)),
          y: Math.max(0, Math.floor(r.top - p)),
          width: Math.ceil(r.width + p * 2),
          height: Math.ceil(r.height + p * 2),
        });
      } catch { /* ignore */ }
    };
    try {
      if (renderer && typeof renderer.bounds === 'function') {
        const b = renderer.bounds();
        if (b && b.w > 0 && b.h > 0) {
          const s = lastPose.scale || 1;
          const x = lastPose.x * window.innerWidth - b.anchorX * s;
          const y = lastPose.y * window.innerHeight - b.anchorY * s;
          rects.push({
            x: Math.max(0, Math.floor(x - 8)),
            y: Math.max(0, Math.floor(y - 8)),
            width: Math.ceil(b.w * s + 16),
            height: Math.ceil(b.h * s + 16),
          });
        }
      }
    } catch { /* ignore */ }
    if (bubble && bubble.style.display !== 'none') add(bubble, 6);
    if (menuEl) add(menuEl, 6);
    if (rects.length) {
      try { nativeBridge.setShape(rects); } catch { /* ignore */ }
    }
  }

  function syncShape() {
    if (shapeTimer) return;
    shapeTimer = window.setTimeout(() => {
      shapeTimer = 0;
      pushShape();
    }, 45);
  }
  // 调试/自检：原生壳的 shape 同步不依赖鼠标，便于外部探针直接验证。
  window.__spgSyncShape = syncShape;
  window.__spgPushShape = pushShape;

  function closeDesktopMenu() {
    if (!menuEl) return;
    try { menuEl.remove(); } catch { /* ignore */ }
    menuEl = null;
    setLock(false);
    syncShape();
  }

  function menuContains(x, y) {
    if (!menuEl) return false;
    const r = menuEl.getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  }

  function openDesktopMenu(x, y) {
    closeDesktopMenu();
    const el = document.createElement('div');
    el.id = 'spg-desktop-menu';
    Object.assign(el.style, {
      position: 'fixed', left: Math.max(8, Math.min(window.innerWidth - 150, x)) + 'px',
      top: Math.max(8, Math.min(window.innerHeight - 80, y)) + 'px',
      minWidth: '132px', padding: '5px', zIndex: '30',
      background: 'rgba(43,32,24,.97)', border: '1px solid rgba(255,255,255,.16)',
      borderRadius: '9px', boxShadow: '0 8px 24px rgba(0,0,0,.35)',
      font: '12px/1.4 "Microsoft YaHei UI",sans-serif', color: '#fff',
    });
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = '关闭桌面';
    Object.assign(close.style, {
      display: 'block', width: '100%', padding: '7px 9px', borderRadius: '6px',
      border: '0', background: 'transparent', color: '#fff', textAlign: 'left', cursor: 'pointer',
      font: 'inherit',
    });
    close.onmouseenter = () => { close.style.background = 'rgba(255,255,255,.12)'; };
    close.onmouseleave = () => { close.style.background = 'transparent'; };
    close.onclick = () => {
      closeDesktopMenu();
      try { if (nativeBridge) nativeBridge.close(); else window.close(); } catch { /* ignore */ }
    };
    el.appendChild(close);
    document.body.appendChild(el);
    menuEl = el;
    setLock(true);
    syncShape();
  }

  // 原生壳的主进程会按屏幕坐标轮询这个函数；返回 true 时窗口才接收鼠标。
  window.__spgDesktopHitAt = (x, y) => {
    if (menuContains(x, y)) return true;
    try { return !!(renderer && renderer.hitTest(x, y)); } catch { return false; }
  };

  // 命中判定由原生壳主进程按屏幕坐标轮询 __spgDesktopHitAt；页面内不再用 mousemove
  // 重复上报，避免“穿透窗转发的坐标”和轮询结果打架，导致窗口在可交互/穿透间抖动。
  document.addEventListener('mousedown', (e) => {
    if (menuEl && !menuContains(e.clientX, e.clientY)) closeDesktopMenu();
  }, true);
  // 原生 shape 模式下 shape 会被临时放大到整屏；指针丢失时必须在 window 级兜底收尾。
  const endDrag = () => {
    if (!drag) return;
    try { nativeBridge && nativeBridge.setDrag(false); } catch { /* ignore */ }
    setLock(false);
    drag = null;
    syncShape();
  };
  window.addEventListener('pointerup', endDrag, true);
  window.addEventListener('pointercancel', endDrag, true);
  window.addEventListener('blur', endDrag, true);

  const bubble = document.createElement('div');
  bubble.id = 'spg-desktop-speech';
  Object.assign(bubble.style, {
    position: 'fixed', left: '50%', top: '8px', transform: 'translateX(-50%)',
    maxWidth: '300px', padding: '7px 10px', borderRadius: '10px',
    background: 'rgba(43,32,24,.95)', color: '#fff', font: '12px/1.45 "Microsoft YaHei UI",sans-serif',
    zIndex: '10', display: 'none', textAlign: 'center', pointerEvents: 'none',
    boxShadow: '0 6px 18px rgba(0,0,0,.28)',
  });
  document.body.appendChild(bubble);

  function saySpeech(rec) {
    if (!rec || typeof rec !== 'object' || typeof rec.text !== 'string') {
      if (lastSpeechKey !== '') {
        lastSpeechKey = '';
        bubble.style.display = 'none';
        bubble.textContent = '';
        syncShape();
      }
      return;
    }
    const key = rec.text + '|' + (rec.image || '') + '|' + (rec.until || '');
    if (key === lastSpeechKey) return;
    lastSpeechKey = key;
    bubble.textContent = '';
    if (rec.image) {
      const img = document.createElement('img');
      img.src = rec.image;
      img.alt = '';
      img.style.display = 'block';
      img.style.maxWidth = '180px';
      img.style.maxHeight = '140px';
      img.style.margin = '0 auto 4px';
      img.style.borderRadius = '8px';
      bubble.appendChild(img);
    }
    const span = document.createElement('span');
    span.textContent = rec.text;
    bubble.appendChild(span);
    bubble.style.display = 'block';
    syncShape();
  }

  function input(evt) {
    if (!evt || typeof evt !== 'object') return;
    try {
      if (evt.type === 'contextmenu') {
        openDesktopMenu(Number(evt.x) || 0, Number(evt.y) || 0);
        return;
      }
      if (evt.type === 'click') {
        closeDesktopMenu();
        try {
          audio = audio || new Audio(API + '/sound/click-duck.wav');
          audio.volume = 0.5;
          audio.currentTime = 0;
          audio.play().catch(() => {});
        } catch { /* ignore */ }
        if (renderer && typeof renderer.squash === 'function') renderer.squash();
        fetch(API + '/runtime/input', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'click' }) }).catch(() => {});
        return;
      }
      if (evt.type === 'drag') {
        if (!drag) {
          drag = { x: lastPose.x, y: lastPose.y, flip: lastPose.flip };
          try { nativeBridge && nativeBridge.setDrag(true); } catch { /* ignore */ }
          setLock(true);
        }
        drag.x = Math.max(0.02, Math.min(0.98, drag.x + (Number(evt.dx) || 0) / window.innerWidth));
        drag.y = Math.max(0.02, Math.min(0.98, drag.y + (Number(evt.dy) || 0) / window.innerHeight));
        lastPose = { x: drag.x, y: drag.y, scale: lastPose.scale, flip: drag.flip };
        if (renderer) {
          try { renderer.setPose(lastPose); } catch { /* ignore */ }
        }
        syncShape();
        return;
      }
      if (evt.type === 'dragend' && drag) {
        fetch(API + '/runtime/input', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ type: 'pose', x: drag.x, y: drag.y, flip: drag.flip, build: 'desktop' }),
        }).catch(() => {});
        drag = null;
        try { nativeBridge && nativeBridge.setDrag(false); } catch { /* ignore */ }
        setLock(false);
        syncShape();
      }
    } catch { /* 输入失败不影响画面 */ }
  }

  async function boot() {
    const RT = window.SPG_RUNTIME;
    if (!RT || typeof RT.createRenderer !== 'function') return;
    const atlas = await (await fetch(API + '/runtime/atlas/atlas.json', { cache: 'no-store' })).json();
    // 图集里的 image 是相对文件名；desktop 页面在 /sharkpig-games/desktop，必须补 atlas 目录。
    for (const p of (atlas.pages || [])) {
      if (p && typeof p.image === 'string' && p.image.charAt(0) !== '/') p.image = API + '/runtime/atlas/' + p.image;
    }
    renderer = RT.createRenderer({ container: stage, atlas, onInput: input, maxPages: 4 });
    try { window.__spgDesktopRenderer = renderer; } catch { /* ignore */ }
    renderer.mount();
    const first = await (await fetch(API + '/runtime', { cache: 'no-store' })).json();
    apply(first);
    window.setInterval(async () => {
      try { apply(await (await fetch(API + '/runtime', { cache: 'no-store' })).json()); } catch { /* ignore */ }
    }, 100);
    // 兜底节拍：姿态/气泡/菜单变化都重算窗口 shape，避免某次同步被节流或早退后一直卡在全屏输入区。
    window.setInterval(syncShape, 500);
  }

  function apply(snap) {
    if (!snap || snap.enabled === false || !renderer) return;
    if (snap.pose) {
      const pose = { x: Number(snap.pose.x), y: Number(snap.pose.y), scale: Number(snap.pose.scale), flip: snap.pose.flip === true };
      if (pose.x >= 0 && pose.x <= 1 && pose.y >= 0 && pose.y <= 1 && pose.scale > 0) {
        lastPose = pose;
        try { renderer.setPose(pose); } catch { /* ignore */ }
        syncShape();
        if (drag) { drag.x = pose.x; drag.y = pose.y; drag.flip = pose.flip; }
      }
    }
    if (snap.intent && typeof snap.intent.action === 'string') {
      const key = snap.intent.action + '|' + snap.intent.at + '|' + snap.intent.mood;
      if (key !== lastKey) {
        lastKey = key;
        try { renderer.play(snap.intent); } catch { /* ignore */ }
      }
    }
    saySpeech(snap.speech);
  }

  boot().catch(() => {});
})();
