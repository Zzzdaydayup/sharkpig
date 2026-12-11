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
  let renderer = null;
  let lastKey = '';
  let drag = null;
  let audio = null;
  let lastPose = { x: 0.5, y: 0.92, scale: 1, flip: false };
  let lastSpeechKey = '';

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
      if (evt.type === 'click') {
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
        if (!drag) drag = { x: lastPose.x, y: lastPose.y, flip: lastPose.flip };
        drag.x = Math.max(0.02, Math.min(0.98, drag.x + (Number(evt.dx) || 0) / window.innerWidth));
        drag.y = Math.max(0.02, Math.min(0.98, drag.y + (Number(evt.dy) || 0) / window.innerHeight));
        lastPose = { x: drag.x, y: drag.y, scale: lastPose.scale, flip: drag.flip };
        if (renderer) {
          try { renderer.setPose(lastPose); } catch { /* ignore */ }
        }
        return;
      }
      if (evt.type === 'dragend' && drag) {
        fetch(API + '/runtime/input', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ type: 'pose', x: drag.x, y: drag.y, flip: drag.flip, build: 'desktop' }),
        }).catch(() => {});
        drag = null;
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
  }

  function apply(snap) {
    if (!snap || snap.enabled === false || !renderer) return;
    if (snap.pose) {
      const pose = { x: Number(snap.pose.x), y: Number(snap.pose.y), scale: Number(snap.pose.scale), flip: snap.pose.flip === true };
      if (pose.x >= 0 && pose.x <= 1 && pose.y >= 0 && pose.y <= 1 && pose.scale > 0) {
        lastPose = pose;
        try { renderer.setPose(pose); } catch { /* ignore */ }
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
