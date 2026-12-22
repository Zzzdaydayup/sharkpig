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
  // 位移动作：与 86-runtime-mount.js 的 SPG_MOVE_ACTIONS（core/life.js ROAM_SPEED 的键）同一套。
  // 10Hz 快照之间用 100ms CSS transform 过渡补帧；「转向-原地转一圈」不位移，不在表里。
  const MOVE_ACTIONS = ['walk', '移动-小跑', '移动-摇摆走', '移动-滑行', '移动-蹦跳前进'];
  const MOVE_TRANSITION_MS = 100;
  function isMoveAction(action) {
    return typeof action === 'string' && MOVE_ACTIONS.indexOf(action) >= 0;
  }
  const stage = document.getElementById('stage');
  if (!stage) return;
  const nativeBridge = window.spgDesktop && window.spgDesktop.native ? window.spgDesktop : null;
  let renderer = null;
  let RT = null;
  let atlasData = null;
  let lastSnap = null;
  let bongoCtrl = null;
  let bongoStarting = false;
  let awayNow = false;
  let lastKey = '';
  let drag = null;
  let audio = null;
  let lastPose = { x: 0.5, y: 0.92, scale: 1, flip: false };
  let lastSpeechKey = '';
  let menuEl = null;

  try {
    if (nativeBridge && typeof nativeBridge.onGlobalInput === 'function') {
      nativeBridge.onGlobalInput((evt) => {
        if (!bongoCtrl || !evt) return;
        try {
          if (evt.type === 'key') {
            if (evt.down) bongoCtrl.instance.press(evt.name);
            else bongoCtrl.instance.release(evt.name);
          } else if (evt.type === 'mouse') {
            bongoCtrl.instance.mouse(evt.button, evt.down === true);
          }
        } catch { /* ignore */ }
      });
    }
  } catch { /* ignore */ }

  function setLock(value) {
    try { nativeBridge && nativeBridge.setLock(value === true); } catch { /* ignore */ }
  }

  let flight = null;
  let flightRaf = 0;
  let holdPoseUntil = 0;

  function petLimits() {
    let b = null;
    try { b = renderer && typeof renderer.bounds === 'function' ? renderer.bounds() : null; } catch { b = null; }
    if (!b || !(b.w > 0) || !(b.h > 0) || !(innerWidth > 0) || !(innerHeight > 0)) {
      return { left: 0.04, right: 0.96, top: 0.2, floor: 0.96 };
    }
    const s = lastPose.scale || 1;
    const left = Math.max(0.01, (b.anchorX * s) / innerWidth);
    const right = Math.min(0.99, 1 - ((b.w - b.anchorX) * s) / innerWidth);
    const top = Math.max(0.01, (b.anchorY * s) / innerHeight);
    const floor = Math.min(0.99, 1 - ((b.h - b.anchorY) * s) / innerHeight - 0.012);
    if (!(right > left) || !(floor > top)) return { left: 0.04, right: 0.96, top: 0.2, floor: 0.96 };
    return { left, right, top, floor };
  }

  function postPose(pose) {
    holdPoseUntil = Date.now() + 1200;
    fetch(API + '/runtime/input', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'pose', x: pose.x, y: pose.y, flip: pose.flip, build: 'desktop' }),
    }).catch(() => {});
  }

  function stopFlight(commit) {
    if (flightRaf) {
      try { cancelAnimationFrame(flightRaf); } catch { /* ignore */ }
      flightRaf = 0;
    }
    const was = flight;
    flight = null;
    if (commit && was) postPose({ ...lastPose });
    return was;
  }

  /** 与主页面同一套弹球参数：重力 1.3、恢复 0.78、接触摩擦 2.5/s。 */
  function startFlight(vx, vy) {
    if (!renderer) return false;
    if (Math.hypot(vx, vy) < 0.42) return false;
    const lim = petLimits();
    const cap = 2.6;
    let svx = Math.max(-cap, Math.min(cap, vx));
    let svy = Math.max(-cap, Math.min(cap, vy));
    let x = Math.max(lim.left, Math.min(lim.right, lastPose.x));
    let y = Math.max(lim.top, Math.min(lim.floor, lastPose.y));
    if (y >= lim.floor - 0.012 && svy > -0.2) {
      svy = -Math.max(1.0, Math.min(1.35, Math.abs(svx) * 0.3));
    }
    lastPose = { ...lastPose, x, y };
    holdPoseUntil = Infinity;
    flight = { vx: svx, vy: svy, left: lim.left, right: lim.right, top: lim.top, floor: lim.floor,
      groundHits: 0, restFrames: 0, last: performance.now(), start: performance.now() };
    try { renderer.setPose(lastPose); } catch { /* ignore */ }
    // 睡着被甩：唤醒宿主动作，否则整段弹跳都是躺姿。
    if (lastKey.indexOf('sleep|') === 0) {
      fetch(API + '/runtime/input', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: 'click' }) }).catch(() => {});
    }
    const G = 1.3;
    const REST = 0.78;
    const GROUND_FRICTION = 2.5;
    const AIR_DRAG = 0.05;
    const step = (t) => {
      if (!flight || !renderer) return;
      const nowT = typeof t === 'number' ? t : performance.now();
      const dt = Math.min(0.032, Math.max(0.008, (nowT - flight.last) / 1000));
      flight.last = nowT;
      flight.vy += G * dt;
      flight.vx *= Math.max(0, 1 - AIR_DRAG * dt);
      let nx = lastPose.x + flight.vx * dt;
      let ny = lastPose.y + flight.vy * dt;
      if (nx < flight.left) { nx = flight.left; flight.vx = Math.abs(flight.vx) * REST; }
      else if (nx > flight.right) { nx = flight.right; flight.vx = -Math.abs(flight.vx) * REST; }
      if (ny < flight.top) { ny = flight.top; flight.vy = Math.abs(flight.vy) * REST; }
      if (ny >= flight.floor) {
        ny = flight.floor;
        const impact = Math.abs(flight.vy);
        const tangent = Math.abs(flight.vx);
        if ((impact < 0.07 && tangent < 0.06) || flight.restFrames >= 3) {
          lastPose = { ...lastPose, x: nx, y: flight.floor, flip: flight.vx < 0 ? true : lastPose.flip };
          try { renderer.setPose(lastPose); } catch { /* ignore */ }
          if (typeof renderer.squash === 'function') { try { renderer.squash(); } catch { /* ignore */ } }
          stopFlight(true);
          return;
        }
        flight.vy = -impact * REST;
        flight.vx *= Math.max(0, 1 - GROUND_FRICTION * dt);
        flight.groundHits += 1;
        flight.restFrames += 1;
        if (typeof renderer.squash === 'function') { try { renderer.squash(); } catch { /* ignore */ } }
      } else {
        flight.restFrames = 0;
      }
      const flip = Math.abs(flight.vx) > 0.08 ? flight.vx < 0 : lastPose.flip;
      lastPose = { ...lastPose, x: nx, y: ny, flip };
      try { renderer.setPose(lastPose); } catch { /* ignore */ }
      if ((nowT - flight.start) / 1000 > 8) {
        lastPose = { ...lastPose, x: nx, y: Math.max(flight.top, Math.min(flight.floor, ny)), flip };
        stopFlight(true);
        return;
      }
      flightRaf = requestAnimationFrame(step);
    };
    flightRaf = requestAnimationFrame(step);
    return true;
  }

  function closeDesktopMenu() {
    if (!menuEl) return;
    try { menuEl.remove(); } catch { /* ignore */ }
    menuEl = null;
    setLock(false);
    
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
    if (!awayNow) {
      const kb = document.createElement('button');
      kb.type = 'button';
      kb.textContent = bongoCtrl ? '⌨️ 退出敲键盘模式' : '⌨️ 敲键盘模式';
      Object.assign(kb.style, {
        display: 'block', width: '100%', padding: '7px 9px', borderRadius: '6px',
        border: '0', background: 'transparent', color: '#fff', textAlign: 'left', cursor: 'pointer',
        font: 'inherit', whiteSpace: 'nowrap',
      });
      kb.onmouseenter = () => { kb.style.background = 'rgba(255,255,255,.12)'; };
      kb.onmouseleave = () => { kb.style.background = 'transparent'; };
      kb.onclick = () => {
        closeDesktopMenu();
        if (bongoCtrl) exitBongo();
        else void enterBongo();
      };
      el.appendChild(kb);
    }
    el.appendChild(close);
    document.body.appendChild(el);
    menuEl = el;
    setLock(true);
    
  }

  // 原生壳的主进程会按屏幕坐标轮询这个函数；返回 true 时窗口才接收鼠标。
  window.__spgDesktopHitAt = (x, y) => {
    if (menuContains(x, y)) return true;
    if (bongoCtrl) { try { return !!bongoCtrl.hitAt(x, y); } catch { return false; } }
    if (awayNow) return false;
    try { return !!(renderer && renderer.hitTest(x, y)); } catch { return false; }
  };

  // 命中判定由原生壳主进程按屏幕坐标轮询 __spgDesktopHitAt；页面内不再用 mousemove
  // 重复上报，避免“穿透窗转发的坐标”和轮询结果打架，导致窗口在可交互/穿透间抖动。
  document.addEventListener('mousedown', (e) => {
    if (menuEl && !menuContains(e.clientX, e.clientY)) closeDesktopMenu();
  }, true);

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
          stopFlight(true);
          drag = { x: lastPose.x, y: lastPose.y, flip: lastPose.flip, vx: 0, vy: 0, lastAt: Date.now(), lastMoveAt: Date.now() };
          setLock(true);
        }
        const nowAt = Date.now();
        const dx = Number(evt.dx) || 0;
        const dy = Number(evt.dy) || 0;
        const dt = Math.max(0.008, (nowAt - drag.lastAt) / 1000);
        drag.lastAt = nowAt;
        drag.lastMoveAt = nowAt;
        drag.vx = drag.vx * 0.55 + Math.max(-3.2, Math.min(3.2, (dx / innerWidth) / dt)) * 0.45;
        drag.vy = drag.vy * 0.55 + Math.max(-3.2, Math.min(3.2, (dy / innerHeight) / dt)) * 0.45;
        const lim = petLimits();
        drag.x = Math.max(lim.left, Math.min(lim.right, drag.x + dx / innerWidth));
        drag.y = Math.max(lim.top, Math.min(lim.floor, drag.y + dy / innerHeight));
        lastPose = { x: drag.x, y: drag.y, scale: lastPose.scale, flip: drag.flip };
        if (renderer) {
          try { renderer.setPose(lastPose); } catch { /* ignore */ }
        }
        return;
      }
      if (evt.type === 'dragend' && drag) {
        const stale = Date.now() - (drag.lastMoveAt || drag.lastAt || 0) > 140;
        const vx = stale ? 0 : drag.vx;
        const vy = stale ? 0 : drag.vy;
        const finalPose = { ...lastPose };
        drag = null;
        setLock(false);
        if (!startFlight(vx, vy)) postPose(finalPose);
      }
    } catch { /* 输入失败不影响画面 */ }
  }

  /** 默认帧图集渲染器；bongo 进入时销毁、退出/回家时从这里重建。 */
  function ensureRenderer() {
    if (renderer || !RT || !atlasData) return false;
    try {
      renderer = RT.createRenderer({ container: stage, atlas: atlasData, onInput: input, maxPages: 4 });
      try { window.__spgDesktopRenderer = renderer; } catch { /* ignore */ }
      renderer.mount();
      return true;
    } catch {
      renderer = null;
      return false;
    }
  }

  function bongoRectFromCanvas() {
    const c = stage.querySelector('canvas');
    if (c) {
      try {
        const r = c.getBoundingClientRect();
        if (r.width > 40 && r.height > 20) return r;
      } catch { /* fall through */ }
    }
    const width = Math.min(420, Math.max(180, innerWidth - 32));
    const height = width * 236.25 / 420;
    return { left: Math.max(8, innerWidth - 24 - width), top: 100, width, height, bottom: 100 + height };
  }

  /** 桌面页的 bongo：84 的默认渲染器销毁掉，canvas/键盘/拖拽交给同一份 SPG_BONGO。 */
  async function enterBongo() {
    if (bongoCtrl || bongoStarting || awayNow || !renderer) return false;
    if (!window.SPG_BONGO || typeof window.SPG_BONGO.create !== 'function') return false;
    closeDesktopMenu();
    stopFlight(true);
    bongoStarting = true;
    let ctrl = null;
    try {
      ctrl = await window.SPG_BONGO.create({
        shadow: stage,
        api: API,
        rect: bongoRectFromCanvas(),
        getViewport: () => ({ w: innerWidth, h: innerHeight }),
        onDragStart() { setLock(true); },
        onDragEnd(info) {
          setLock(false);
          if (!info || !info.moved || !bongoCtrl) return;
          const x = Math.max(0, Math.min(1, lastPose.x + (Number(info.dx) || 0) / Math.max(1, innerWidth)));
          const y = Math.max(0, Math.min(1, lastPose.y + (Number(info.dy) || 0) / Math.max(1, innerHeight)));
          lastPose = { ...lastPose, x, y };
          postPose(lastPose);
        },
        onContextMenu(evt) { openDesktopMenu(evt.clientX, evt.clientY); },
      });
    } catch { ctrl = null; }
    bongoStarting = false;
    if (!ctrl) return false;
    if (awayNow) { try { ctrl.close(); } catch { /* ignore */ } return false; }
    bongoCtrl = ctrl;
    try { if (nativeBridge && nativeBridge.startGlobalInput) nativeBridge.startGlobalInput(); } catch { /* ignore */ }
    if (renderer) {
      try { renderer.destroy(); } catch { /* ignore */ }
      renderer = null;
      try { window.__spgDesktopRenderer = null; } catch { /* ignore */ }
    }
    return true;
  }

  function exitBongo() {
    if (!bongoCtrl) return;
    const ctrl = bongoCtrl;
    bongoCtrl = null;
    try { ctrl.close(); } catch { /* ignore */ }
    try { if (nativeBridge && nativeBridge.stopGlobalInput) nativeBridge.stopGlobalInput(); } catch { /* ignore */ }
    try { setLock(false); } catch { /* ignore */ }
    lastKey = '';
    if (!awayNow) {
      ensureRenderer();
      if (lastSnap) { try { apply(lastSnap); } catch { /* ignore */ } }
    }
  }

  async function boot() {
    RT = window.SPG_RUNTIME;
    if (!RT || typeof RT.createRenderer !== 'function') return;
    const atlas = await (await fetch(API + '/runtime/atlas/atlas.json', { cache: 'no-store' })).json();
    // 图集里的 image 是相对文件名；desktop 页面在 /sharkpig-games/desktop，必须补 atlas 目录。
    for (const p of (atlas.pages || [])) {
      if (p && typeof p.image === 'string' && p.image.charAt(0) !== '/') p.image = API + '/runtime/atlas/' + p.image;
    }
    atlasData = atlas;
    ensureRenderer();
    const first = await (await fetch(API + '/runtime', { cache: 'no-store' })).json();
    apply(first);
    window.setInterval(async () => {
      try { apply(await (await fetch(API + '/runtime', { cache: 'no-store' })).json()); } catch { /* ignore */ }
    }, 100);

    // ── 出门：浮窗里也要换成木牌 ────────────────────────────────────────
    // 主页面有木牌，但置顶浮窗是另一套渲染（只吃 /runtime），以前 away 时浮窗里还是宠物。
    const sign = document.createElement('div');
    sign.id = 'spg-desk-sign';
    sign.style.cssText = 'position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);display:none;' +
      'padding:10px 14px;border-radius:12px;background:linear-gradient(180deg,rgba(255,235,205,.16),rgba(0,0,0,.26)),repeating-linear-gradient(90deg,#5b3a22 0 16px,#543420 16px 22px,#603e26 22px 38px);' +
      'border:3px solid #d9c49a;color:#f7ecd7;text-align:center;font:700 14px/1.4 "Microsoft YaHei UI",sans-serif;' +
      'text-shadow:0 2px 0 rgba(0,0,0,.5);box-shadow:0 10px 22px rgba(0,0,0,.38);pointer-events:auto;cursor:grab;touch-action:none;user-select:none;';
    sign.innerHTML = '<div id="spg-desk-sign-head" style="width:34px;height:34px;margin:0 auto 4px;border-radius:50%;background:#f6ecd8 center/cover no-repeat;"></div>' +
      '<div>出门啦</div><div id="spg-desk-sign-day" style="font-size:12px;color:#f0d9ae">第 1 天</div>';
    stage.appendChild(sign);
    const signHead = sign.querySelector('#spg-desk-sign-head');
    const signDay = sign.querySelector('#spg-desk-sign-day');
    // V7：浮窗里的「出门啦」木牌也能拖到任意位置（存本机；双击回中间）。
    sign.title = '拖动木牌可换位置，双击归位';
    const DSIGN_KEY = 'sharkpig-games:desk-sign-pos-v1';
    let dsPos = null;
    try {
      const dsRaw = window.localStorage.getItem(DSIGN_KEY);
      if (dsRaw) {
        const ds = JSON.parse(dsRaw);
        if (ds && Number.isFinite(Number(ds.x)) && Number.isFinite(Number(ds.y))) dsPos = { x: Number(ds.x), y: Number(ds.y) };
      }
    } catch { /* ignore */ }
    const applyDsPos = () => {
      if (!dsPos) { sign.style.left = '50%'; sign.style.top = '50%'; return; }
      sign.style.left = (Math.max(0.04, Math.min(0.96, dsPos.x)) * 100) + '%';
      sign.style.top = (Math.max(0.06, Math.min(0.94, dsPos.y)) * 100) + '%';
    };
    applyDsPos();
    let dsDrag = null;
    sign.addEventListener('pointerdown', (ev) => {
      if (ev.button != null && ev.button !== 0) return;
      try { ev.stopPropagation(); ev.preventDefault(); } catch { /* ignore */ }
      const sr = stage.getBoundingClientRect();
      const r = sign.getBoundingClientRect();
      dsDrag = { id: ev.pointerId, startX: ev.clientX, startY: ev.clientY, cx: r.left + r.width / 2 - sr.left, cy: r.top + r.height / 2 - sr.top, sw: sr.width || 1, sh: sr.height || 1, moved: false };
      try { sign.setPointerCapture(ev.pointerId); } catch { /* ignore */ }
      sign.style.cursor = 'grabbing';
    });
    sign.addEventListener('pointermove', (ev) => {
      if (!dsDrag || ev.pointerId !== dsDrag.id) return;
      try { ev.stopPropagation(); ev.preventDefault(); } catch { /* ignore */ }
      const dx = ev.clientX - dsDrag.startX;
      const dy = ev.clientY - dsDrag.startY;
      if (!dsDrag.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
      dsDrag.moved = true;
      dsPos = { x: Math.max(0.04, Math.min(0.96, (dsDrag.cx + dx) / dsDrag.sw)), y: Math.max(0.06, Math.min(0.94, (dsDrag.cy + dy) / dsDrag.sh)) };
      applyDsPos();
    });
    const dsEnd = (ev) => {
      if (!dsDrag) return;
      try { if (sign.releasePointerCapture && ev && ev.pointerId != null) sign.releasePointerCapture(ev.pointerId); } catch { /* ignore */ }
      try { ev.stopPropagation(); } catch { /* ignore */ }
      sign.style.cursor = 'grab';
      if (dsDrag.moved) { try { window.localStorage.setItem(DSIGN_KEY, JSON.stringify(dsPos)); } catch { /* ignore */ } }
      dsDrag = null;
    };
    sign.addEventListener('pointerup', dsEnd);
    sign.addEventListener('pointercancel', dsEnd);
    sign.addEventListener('dblclick', (ev) => {
      try { ev.stopPropagation(); ev.preventDefault(); } catch { /* ignore */ }
      dsPos = null;
      try { window.localStorage.removeItem(DSIGN_KEY); } catch { /* ignore */ }
      applyDsPos();
    });
    try { signHead.style.backgroundImage = 'url(' + API + '/travel/art/desk-sign-head.jpg?v=4)'; } catch { /* ignore */ }

    window.setInterval(async () => {
      try {
        const r = await fetch(API + '/travel/tick', { cache: 'no-store' });
        if (!r.ok) return;
        const j = await r.json();
        const away = !!(j && j.trip && j.trip.status === 'away');
        if (away !== awayNow) {
          awayNow = away;
          if (away) {
            if (bongoCtrl) {
              const ctrl = bongoCtrl;
              bongoCtrl = null;
              try { ctrl.close(); } catch { /* ignore */ }
              try { if (nativeBridge && nativeBridge.stopGlobalInput) nativeBridge.stopGlobalInput(); } catch { /* ignore */ }
            }
            closeDesktopMenu();
            if (renderer) {
              const cv = stage.querySelector('canvas');
              if (cv) cv.style.display = 'none';
            }
            sign.style.display = 'block';
          } else {
            sign.style.display = 'none';
            if (!renderer && !bongoCtrl) {
              lastKey = '';
              ensureRenderer();
              if (lastSnap) { try { apply(lastSnap); } catch { /* ignore */ } }
            }
            if (renderer && !bongoCtrl) {
              const cv = stage.querySelector('canvas');
              if (cv) cv.style.display = '';
            }
          }
        }
        if (away) signDay.textContent = '第 ' + (Number(j.trip.day) || 1) + ' 天';
      } catch { /* 读不到就保持现状 */ }
    }, 4000);
  }

  function apply(snap) {
    if (!snap || typeof snap !== 'object') return;
    lastSnap = snap;
    if (snap.enabled === false || !renderer) return;
    if (snap.pose && !flight && !drag && Date.now() >= holdPoseUntil) {
      const pose = { x: Number(snap.pose.x), y: Number(snap.pose.y), scale: Number(snap.pose.scale), flip: snap.pose.flip === true };
      if (pose.x >= 0 && pose.x <= 1 && pose.y >= 0 && pose.y <= 1 && pose.scale > 0) {
        lastPose = pose;
        // 位移动作给过渡；非移动（含刚离开移动动作）传 null 让 setPose 清掉旧 transition。
        const moving = !!(snap.intent && isMoveAction(snap.intent.action));
        try { renderer.setPose(pose, moving ? { transitionMs: MOVE_TRANSITION_MS } : null); } catch { /* ignore */ }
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
