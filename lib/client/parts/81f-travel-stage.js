/* ═══════════════════ Travel Stage：Canvas2D 分层场景渲染器 ═══════════════════ */
// 为什么要有这一层：
//   之前的旅行场景是「用 JSX 手画 SVG」——美术死在代码里，改一版要改 path，100 座城只能套模板。
//   这里把场景拆成「预渲染资产 + 分层 + 镜头 + 粒子 + 精灵」，美术只换 assets/travel/*.png，
//   逻辑一行不用动；角色直接用真实图集 idle 60 帧（24fps），不再是手绘单帧。
// 分层顺序（下 → 上）：窗外层 → 背景板 → 角色影 → 角色 → 氛围粒子 → 压角。
// 坐标系：场景画布固定 760×560（2x 资产 1520×1120）；运行时按 contain 适配，热区与画面同一坐标系。
const TG_STAGE_W = 760;
const TG_STAGE_H = 560;

// 每个场景用哪几张资产；view 是「窗外的世界」，画在背景板下面，透过挖空露出来。
const TG_SCENE_ART = Object.freeze({
  yard: { bg: 'yard.png' },
  room: { bg: 'room.png' },
  train: { bg: 'train.png', view: 'train-view.png' },
});

// 角色站位数（场景坐标 + 缩放）。缩放按「猪约 140px 高」反推：源高 265 → s≈0.53。
const TG_STAND = Object.freeze({
  yard: { x: 432, y: 486, s: 0.54 },
  room: { x: 392, y: 512, s: 0.56 },
  train: { x: 418, y: 546, s: 0.46 },
});

// 窗外风景滚动的速度（场景像素/秒）。火车越快，速度感越强。
const TG_VIEW_SPEED = 34;

const tgArtCache = { scenes: {}, atlas: null, pending: null };

function tgLoadImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/**
 * 载入一个场景需要的全部资产。失败不抛错：缺图时仍然渲染角色与粒子，
 * 只是背景是纯色——宁可「朴素」也不让整个面板白屏。
 */
async function tgLoadScene(place) {
  const spec = TG_SCENE_ART[place] || TG_SCENE_ART.yard;
  const key = place + ':' + spec.bg + ':' + (spec.view || '');
  if (tgArtCache.scenes[key]) return tgArtCache.scenes[key];
  const jobs = [tgLoadImage(API + '/travel/art/' + spec.bg + '?v=2')];
  if (spec.view) jobs.push(tgLoadImage(API + '/travel/art/' + spec.view + '?v=2'));
  const atlasJob = tgLoadAtlas();
  const [bg, viewOrNull, atlas] = await Promise.all([jobs[0], spec.view ? jobs[1] : Promise.resolve(null), atlasJob]);
  const art = { bg, view: viewOrNull, atlas };
  tgArtCache.scenes[key] = art;
  return art;
}

/** 图集：只要 idle 一条动作的 60 帧（页图浏览器已缓存，与桌宠共用同一份 URL）。 */
async function tgLoadAtlas() {
  if (tgArtCache.atlas) return tgArtCache.atlas;
  if (tgArtCache.pending) return tgArtCache.pending;
  tgArtCache.pending = (async () => {
    try {
      const r = await fetch(API + '/runtime/atlas/atlas.json');
      const meta = await r.json();
      const action = meta && meta.actions && meta.actions.idle;
      if (!action || !Array.isArray(action.frames) || !action.frames.length) return null;
      const pageIds = [];
      for (const f of action.frames) if (pageIds.indexOf(f.page) < 0) pageIds.push(f.page);
      const pages = {};
      for (const id of pageIds) {
        const pageMeta = (meta.pages || []).find((p) => p.id === id);
        if (!pageMeta) continue;
        pages[id] = await tgLoadImage(API + '/runtime/atlas/' + pageMeta.image);
      }
      const anchor = Array.isArray(meta.anchor) ? meta.anchor : [0, 0];
      const atlas = { frames: action.frames, pages, anchor, fps: action.fps || 24 };
      tgArtCache.atlas = atlas;
      return atlas;
    } catch (_) {
      return null;
    } finally {
      tgArtCache.pending = null;
    }
  })();
  return tgArtCache.pending;
}

/** contain 适配：把 760×560 场景放进容器，返回画布内的场景矩形（CSS px）。 */
function tgFitRect(w, h) {
  const s = Math.min(w / TG_STAGE_W, h / TG_STAGE_H);
  const dw = TG_STAGE_W * s;
  const dh = TG_STAGE_H * s;
  return { left: (w - dw) / 2, top: (h - dh) / 2, w: dw, h: dh, scale: s };
}

function tgRoundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** 确定性伪随机：同一个种子每帧一致，粒子不会跳。 */
function tgRand(seed) {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

/** 窗外风景：左右镜像平铺，滚动起来首尾无缝。 */
function tgDrawView(ctx, img, scroll, x, y, w, h) {
  const tile = TG_STAGE_W;
  const start = Math.floor(scroll / tile);
  for (let i = 0; i < 3; i++) {
    const idx = start + i;
    const px = x + (idx * tile - scroll);
    if (px > x + w || px + tile < x) continue;
    ctx.save();
    if (idx % 2 === 1) {
      // 镜像：把图水平翻转，接缝处对齐
      ctx.translate(px + tile, y);
      ctx.scale(-1, 1);
      ctx.drawImage(img, 0, 0, tile, h);
    } else {
      ctx.drawImage(img, px, y, tile, h);
    }
    ctx.restore();
  }
}

/** 角色：真实图集 idle 帧，按 anchor 落地。 */
function tgDrawPig(ctx, art, stand, t) {
  const atlas = art.atlas;
  if (!atlas || !atlas.frames.length) return;
  const fps = atlas.fps || 24;
  const i = Math.floor((t / 1000) * fps) % atlas.frames.length;
  const f = atlas.frames[i];
  const page = atlas.pages[f.page];
  if (!page) return;
  const s = stand.s;
  const rect = f.rect;
  const off = f.off;
  // 图集约定（见 84-runtime computeBounds）：off 是「锚点 - 源帧左上角」，
  // 所以帧左上角相对锚点 = -off。把锚点对到场景里的落地点即可。
  const dx = stand.x - off[0] * s;
  const dy = stand.y - off[1] * s;
  ctx.save();
  // 落地影：跟着 idle 的呼吸轻微缩放，让角色感觉「压在地上」
  const breathe = 1 + Math.sin(t / 900) * 0.03;
  ctx.globalAlpha = 0.24;
  ctx.fillStyle = '#4a5f33';
  ctx.beginPath();
  ctx.ellipse(stand.x, stand.y - 2, 44 * s * 1.9 * breathe, 9 * s * 1.9, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.drawImage(page, rect[0], rect[1], rect[2], rect[3], dx, dy, rect[2] * s, rect[3] * s);
  ctx.restore();
}

/** 氛围粒子：按场景给不同的「活气」，全部确定性生成 + 时间驱动。 */
function tgDrawParticles(ctx, place, t, reduced) {
  if (reduced) return;
  if (place === 'yard') {
    // 炊烟
    ctx.save();
    for (let i = 0; i < 5; i++) {
      const p = ((t / 2600) + i * 0.2) % 1;
      ctx.globalAlpha = (1 - p) * 0.34;
      ctx.fillStyle = '#fffaf0';
      ctx.beginPath();
      ctx.ellipse(702 + Math.sin(p * 6 + i) * 8, 96 - p * 62, 7 + p * 7, 6 + p * 5, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // 落叶
    for (let i = 0; i < 7; i++) {
      const seed = i + 1;
      const speed = 2600 + tgRand(seed) * 2200;
      const p = ((t / speed) + tgRand(seed * 3)) % 1;
      const x = 40 + tgRand(seed * 5) * 520 + Math.sin(p * 8 + i) * 22;
      const y = -20 + p * 520;
      ctx.globalAlpha = 0.75 * (1 - Math.abs(p - 0.5) * 1.2);
      ctx.fillStyle = i % 2 ? '#b6c46a' : '#d7a463';
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(p * 7 + i);
      ctx.beginPath();
      ctx.ellipse(0, 0, 6, 3, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  } else if (place === 'room') {
    // 光柱里的浮尘
    ctx.save();
    for (let i = 0; i < 16; i++) {
      const seed = i + 11;
      const p = ((t / (5200 + tgRand(seed) * 3800)) + tgRand(seed * 7)) % 1;
      const x = 486 + tgRand(seed * 3) * 232 + Math.sin(t / 2400 + i) * 10;
      const y = 110 + p * 330;
      ctx.globalAlpha = 0.34 * (1 - Math.abs(p - 0.5) * 1.5);
      ctx.fillStyle = '#fff6d2';
      ctx.beginPath();
      ctx.arc(x, y, 1.6 + tgRand(seed) * 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  } else if (place === 'train') {
    // 掠过车厢的光带：火车跑的「速度感」
    ctx.save();
    for (let i = 0; i < 3; i++) {
      const p = ((t / 3400) + i * 0.33) % 1;
      ctx.globalAlpha = 0.12 * Math.sin(p * Math.PI);
      ctx.fillStyle = '#fff3c8';
      ctx.beginPath();
      ctx.moveTo(-60 + p * 900, 70);
      ctx.lineTo(-10 + p * 900, 70);
      ctx.lineTo(-70 + p * 900, 300);
      ctx.lineTo(-120 + p * 900, 300);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }
}

/** 画一帧。t 是毫秒（从组件挂载起算）。 */
function tgPaint(ctx, cssW, cssH, place, art, t, reduced) {
  const dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
  const bw = Math.max(1, Math.round(cssW * dpr));
  const bh = Math.max(1, Math.round(cssH * dpr));
  if (ctx.canvas.width !== bw || ctx.canvas.height !== bh) {
    ctx.canvas.width = bw;
    ctx.canvas.height = bh;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);
  // 画布外的留边用场景底色，避免黑边
  ctx.fillStyle = '#f6e7c8';
  ctx.fillRect(0, 0, cssW, cssH);

  const fit = tgFitRect(cssW, cssH);
  ctx.save();
  ctx.translate(fit.left, fit.top);
  ctx.scale(fit.scale, fit.scale);

  // 镜头：极慢的呼吸式推拉，画面不会「死」
  const drift = reduced ? 0 : 1;
  const camX = Math.sin(t / 9000) * 6 * drift;
  const camY = Math.sin(t / 12000) * 3.5 * drift;
  const zoom = 1.035 + (reduced ? 0 : Math.sin(t / 15000) * 0.008);
  ctx.translate(TG_STAGE_W / 2, TG_STAGE_H / 2);
  ctx.scale(zoom, zoom);
  ctx.translate(-TG_STAGE_W / 2 + camX, -TG_STAGE_H / 2 + camY);

  // 1) 窗外层（火车专属）：先画风景，再让背景板挖空处透出来
  if (place === 'train' && art.view) {
    ctx.save();
    tgRoundRect(ctx, 92, 70, 576, 226, 18);
    ctx.clip();
    ctx.fillStyle = '#ffe3b0';
    ctx.fillRect(92, 70, 576, 226);
    const scroll = reduced ? 0 : ((t / 1000) * TG_VIEW_SPEED) % TG_STAGE_W;
    tgDrawView(ctx, art.view, scroll, 80, 70, 600, 226);
    ctx.restore();
  }

  // 2) 背景板
  if (art.bg) ctx.drawImage(art.bg, 0, 0, TG_STAGE_W, TG_STAGE_H);
  else {
    ctx.fillStyle = '#e9d9b8';
    ctx.fillRect(0, 0, TG_STAGE_W, TG_STAGE_H);
  }

  // 3) 角色
  tgDrawPig(ctx, art, TG_STAND[place] || TG_STAND.yard, t);

  // 4) 粒子
  tgDrawParticles(ctx, place, t, reduced);

  // 5) 压角：把注意力收回画面中心
  const g = ctx.createRadialGradient(TG_STAGE_W / 2, TG_STAGE_H * 0.44, TG_STAGE_H * 0.42, TG_STAGE_W / 2, TG_STAGE_H * 0.5, TG_STAGE_H * 0.95);
  g.addColorStop(0, 'rgba(63,74,44,0)');
  g.addColorStop(1, 'rgba(63,74,44,0.22)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, TG_STAGE_W, TG_STAGE_H);

  ctx.restore();
}

/**
 * 旅行舞台组件：canvas 铺满场景区，按 contain 适配；子节点（热区）放在与画面完全重合的层里，
 * 所以热区用 0–100 的场景百分比定位即可，不会因为面板尺寸变化而错位。
 */
function TgStage(props) {
  const place = props.place || 'yard';
  const hostRef = React.useRef(null);
  const canvasRef = React.useRef(null);
  const [box, setBox] = React.useState(null);
  const artRef = React.useRef(null);

  // 尺寸观察：容器变化 → 重新算 contain 矩形
  React.useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return undefined;
    const measure = () => {
      const w = host.clientWidth || 0;
      const h = host.clientHeight || 0;
      if (!w || !h) return;
      const fit = tgFitRect(w, h);
      setBox((old) => {
        if (old && Math.abs(old.left - fit.left) < 0.5 && Math.abs(old.top - fit.top) < 0.5
          && Math.abs(old.w - fit.w) < 0.5 && Math.abs(old.h - fit.h) < 0.5) return old;
        return fit;
      });
    };
    measure();
    let ro = null;
    if (typeof ResizeObserver === 'function') {
      ro = new ResizeObserver(measure);
      ro.observe(host);
    }
    if (typeof window !== 'undefined') window.addEventListener('resize', measure);
    return () => {
      if (ro) ro.disconnect();
      if (typeof window !== 'undefined') window.removeEventListener('resize', measure);
    };
  }, []);

  // 渲染循环：资产载入后启动；页面不可见时暂停，回来接着跑（不重置时间轴）
  React.useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas || typeof canvas.getContext !== 'function') return undefined;
    let ctx = null;
    try { ctx = canvas.getContext('2d'); } catch (_) { ctx = null; }
    if (!ctx) return undefined;

    const reduced = typeof window !== 'undefined' && window.matchMedia
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const loop = { raf: 0, stop: false, t0: Date.now() };

    const step = () => {
      if (loop.stop) return;
      const w = host.clientWidth || 0;
      const h = host.clientHeight || 0;
      if (w && h && artRef.current) {
        tgPaint(ctx, w, h, place, artRef.current, Date.now() - loop.t0, reduced);
      }
      if (reduced) return; // 静态档：只画一帧
      loop.raf = window.requestAnimationFrame(step);
    };

    tgLoadScene(place).then((art) => {
      if (loop.stop) return;
      artRef.current = art;
      step();
    });

    const onVis = () => {
      if (loop.stop || reduced) return;
      if (document.hidden) {
        if (loop.raf) { window.cancelAnimationFrame(loop.raf); loop.raf = 0; }
      } else if (!loop.raf) {
        loop.raf = window.requestAnimationFrame(step);
      }
    };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      loop.stop = true;
      if (loop.raf) window.cancelAnimationFrame(loop.raf);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [place]);

  return h('div', { ref: hostRef, className: 'tg-stagewrap' },
    h('canvas', { ref: canvasRef, className: 'tg-art tg-stage-canvas', 'aria-hidden': 'true' }),
    box ? h('div', {
      className: 'tg-hots',
      style: { left: box.left + 'px', top: box.top + 'px', width: box.w + 'px', height: box.h + 'px' },
    }, props.children) : null,
  );
}
