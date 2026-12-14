/* ═══════════════════ Travel Stage：Canvas2D 分层场景渲染器 ═══════════════════ */
// 为什么要有这一层：
//   之前的旅行场景是「用 JSX 手画 SVG」——美术死在代码里，改一版要改 path，100 座城只能套模板。
//   这里把场景拆成「预渲染资产 + 分层 + 镜头 + 粒子 + 精灵」，美术只换 assets/travel/*.png，
//   逻辑一行不用动；角色用真实图集帧（默认循环 idle，24fps），可切 react/hop 等动作，不再是手绘单帧。
// 分层顺序（下 → 上）：窗外层 → 背景板 → 角色影 → 角色 → 氛围粒子 → 压角。
// 坐标系：场景画布固定 760×560（2x 资产 1520×1120）；运行时按 contain 适配，热区与画面同一坐标系。
const TG_STAGE_W = 760;
const TG_STAGE_H = 560;

// 每个场景用哪几张资产；view 是「窗外的世界」，画在背景板下面，透过挖空露出来。
const TG_SCENE_ART = Object.freeze({
  yard: { bg: 'yard.jpg' },
  room: { bg: 'room.jpg' },
  train: { bg: 'train.jpg' },
});

// 角色站位数（场景坐标 + 缩放）。缩放按「猪约 140px 高」反推：源高 265 → s≈0.53。
// 角色站位（场景坐标 + 缩放）。坐标按 design/scene/grid-*.png 的标定网格量的，
// 换底图就要重新标一次——这是「美术与代码解耦」唯一还必须人工对齐的地方。
// 「在目的地玩」没有专门的插画：直接用这座城的照片当底图（100 城各一张，已经在仓库里），
// 猪站在照片中间偏下。这样多日旅程的"在路上 / 到了"是两个画面，而不是整趟都在火车上。
const TG_CITY_STAND = Object.freeze({ x: 380, y: 474, s: 0.46 });
const TG_STAND = Object.freeze({
  yard: { x: 395, y: 459, s: 0.5 },
  room: { x: 319, y: 521, s: 0.5 },
  train: { x: 380, y: 532, s: 0.42 },
});

const tgArtCache = {
  scenes: Object.create(null),       // place:url → { bg } 底图（换动作/重播动作不重载）
  meta: null,                        // atlas.json 只拉一次
  metaPending: null,
  atlases: Object.create(null),      // action 名 → 该动作的图集（frames/pages/fps/anchor/loop）
  atlasPending: Object.create(null), // action 名 → 加载中的 Promise（并发复用）
  images: Object.create(null),       // 页图 URL → Image（跨动作复用；浏览器已缓存也不重复建 Image）
  imagePending: Object.create(null),
};

function tgLoadImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/**
 * 载入一个场景需要的资产：底图 + 当前动作图集（action 缺省 idle，所以旧调用
 * tgLoadScene(place) 仍拿到 { bg, atlas: idle 图集 }，设计预览台不用改）。
 * 失败不抛错：缺图时仍然渲染角色与粒子，只是背景是纯色——宁可「朴素」也不让整个面板白屏。
 * 底图按场景缓存（换动作/重播动作不重载）；图集按 action 缓存，由 tgLoadActionAtlas 负责。
 */
async function tgLoadScene(place, cityPhotoUrl, action) {
  const isCity = place === 'city' && typeof cityPhotoUrl === 'string' && cityPhotoUrl;
  const spec = isCity ? null : (TG_SCENE_ART[place] || TG_SCENE_ART.yard);
  const url = isCity ? cityPhotoUrl : (API + '/travel/art/' + spec.bg + '?v=3');
  const key = place + ':' + url;
  const cached = tgArtCache.scenes[key];
  const bgTask = cached ? Promise.resolve(cached.bg) : tgLoadImage(url).then((bg) => {
    tgArtCache.scenes[key] = { bg };
    return bg;
  });
  const [bg, atlas] = await Promise.all([
    bgTask,
    tgLoadActionAtlas(action || 'idle'),
  ]);
  return { bg, atlas: atlas || null };
}

/** atlas.json 只取一次；失败不缓存，下次换动作还能重试。 */
async function tgLoadAtlasMeta() {
  if (tgArtCache.meta) return tgArtCache.meta;
  if (tgArtCache.metaPending) return tgArtCache.metaPending;
  const task = (async () => {
    try {
      const r = await fetch(API + '/runtime/atlas/atlas.json');
      if (r && r.ok === false) return null;
      const meta = await r.json();
      if (meta && typeof meta === 'object') {
        tgArtCache.meta = meta;
        return meta;
      }
      return null;
    } catch (_) {
      return null;
    }
  })().finally(() => {
    if (tgArtCache.metaPending === task) tgArtCache.metaPending = null;
  });
  tgArtCache.metaPending = task;
  return task;
}

/** 图集页图：按 URL 复用同一张 Image（不同动作引用同一页时不重复加载）。 */
function tgLoadAtlasPage(pageMeta) {
  const url = API + '/runtime/atlas/' + pageMeta.image;
  if (tgArtCache.images[url]) return Promise.resolve(tgArtCache.images[url]);
  if (tgArtCache.imagePending[url]) return tgArtCache.imagePending[url];
  const task = tgLoadImage(url).then((img) => {
    if (img) tgArtCache.images[url] = img;
    return img;
  }).finally(() => {
    if (tgArtCache.imagePending[url] === task) delete tgArtCache.imagePending[url];
  });
  tgArtCache.imagePending[url] = task;
  return task;
}

/**
 * 按动作加载图集：从 atlas.json 的 actions[action] 取 frames/fps/loop，
 * 只加载这些帧引用的页图（frames[].page → meta.pages[].image）；
 * anchor 优先用动作自带的，实际图集里 anchor 在顶层（meta.anchor），没有就沿用顶层。
 * 缺这个动作回退 idle；每个动作只加载一次（按动作缓存），失败返回 null（不缓存失败，可重试）。
 */
async function tgLoadActionAtlas(name) {
  const requested = typeof name === 'string' && name ? name : 'idle';
  const meta = await tgLoadAtlasMeta();
  if (!meta) return null;
  const actions = meta.actions && typeof meta.actions === 'object' && !Array.isArray(meta.actions) ? meta.actions : {};
  const usable = (n) => {
    const a = actions[n];
    return a && Array.isArray(a.frames) && a.frames.length ? a : null;
  };
  const resolved = usable(requested) ? requested : (usable('idle') ? 'idle' : '');
  if (!resolved) return null;
  if (tgArtCache.atlases[resolved]) return tgArtCache.atlases[resolved];
  if (tgArtCache.atlasPending[resolved]) return tgArtCache.atlasPending[resolved];
  const action = actions[resolved];
  const pageList = Array.isArray(meta.pages) ? meta.pages : [];
  const task = (async () => {
    try {
      const pageIds = [];
      for (const f of action.frames) {
        if (f && f.page && pageIds.indexOf(f.page) < 0) pageIds.push(f.page);
      }
      const pages = {};
      for (const id of pageIds) {
        const pageMeta = pageList.find((p) => p && p.id === id);
        if (!pageMeta || !pageMeta.image) continue;
        pages[id] = await tgLoadAtlasPage(pageMeta);
      }
      const anchor = Array.isArray(action.anchor) && action.anchor.length >= 2
        ? action.anchor
        : (Array.isArray(meta.anchor) ? meta.anchor : [0, 0]);
      const atlas = {
        action: resolved,
        requested,
        frames: action.frames,
        pages,
        anchor,
        fps: Number(action.fps) > 0 ? Number(action.fps) : 24,
        loop: action.loop === 'pingpong' || action.loop === false ? action.loop : 'cycle',
      };
      tgArtCache.atlases[resolved] = atlas;
      return atlas;
    } catch (_) {
      return null;
    }
  })().finally(() => {
    if (tgArtCache.atlasPending[resolved] === task) delete tgArtCache.atlasPending[resolved];
  });
  tgArtCache.atlasPending[resolved] = task;
  return task;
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


// 可交互物件的包围盒（场景坐标 760×560），用来从底图上裁出「那件东西」。
// 注意这里只是裁剪框，不是高亮形状：真正发光的是裁出来的像素本身（见 tgMakeGlow）。
const TG_GLOW = Object.freeze({
  yard: [
    { id: 'door', x: 528, y: 286, w: 62, h: 114, i: 0 },
    { id: 'gate', x: 228, y: 466, w: 124, h: 54, i: 1 },
    { id: 'pond', x: 78, y: 396, w: 180, h: 86, i: 2 },
    { id: 'tree', x: 16, y: 132, w: 168, h: 232, i: 3 },
  ],
  room: [
    { id: 'door', x: 26, y: 146, w: 70, h: 226, i: 0 },
    { id: 'map', x: 378, y: 316, w: 94, h: 40, i: 1 },
    { id: 'passport', x: 477, y: 313, w: 34, h: 26, i: 2 },
    { id: 'bag', x: 74, y: 404, w: 130, h: 106, i: 3 },
    { id: 'photo', x: 268, y: 176, w: 208, h: 76, i: 4 },
  ],
  train: [
    { id: 'envelope', x: 232, y: 340, w: 88, h: 54, i: 1 },
  ],
});

/**
 * 为每个可交互物件预烘一张「发光贴片」：裁下那块像素，用椭圆渐变把边缘羽化掉。
 * 之后每帧只要 drawImage + globalAlpha，开销可以忽略；换美术也不用改形状。
 */
function tgMakeGlow(art, place) {
  if (art.glowReady || !art.bg) return;
  const bg = art.bg;
  const sx = bg.naturalWidth / TG_STAGE_W;
  const sy = bg.naturalHeight / TG_STAGE_H;
  art.glow = (TG_GLOW[place] || []).map((g) => {
    const pad = 16;
    const x = Math.max(0, g.x - pad);
    const y = Math.max(0, g.y - pad);
    const w = Math.max(8, Math.min(TG_STAGE_W - x, g.w + pad * 2));
    const h = Math.max(8, Math.min(TG_STAGE_H - y, g.h + pad * 2));
    const c = document.createElement('canvas');
    c.width = Math.round(w);
    c.height = Math.round(h);
    const cx = c.getContext('2d');
    if (!cx) return null;
    cx.drawImage(bg, x * sx, y * sy, w * sx, h * sy, 0, 0, w, h);
    // 羽化：destination-in 一个椭圆渐变，边缘自然消失，不会出现硬框
    cx.globalCompositeOperation = 'destination-in';
    cx.save();
    // 把单位圆映射到整块贴片：椭圆渐变恰好贴住四条边，边缘才不会有直边
    cx.translate(c.width / 2, c.height / 2);
    cx.scale(c.width / 2, c.height / 2);
    const grad = cx.createRadialGradient(0, 0, 0, 0, 0, 1);
    grad.addColorStop(0, 'rgba(0,0,0,1)');
    grad.addColorStop(0.62, 'rgba(0,0,0,0.92)');
    grad.addColorStop(0.86, 'rgba(0,0,0,0.35)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    cx.fillStyle = grad;
    cx.fillRect(-1, -1, 2, 2);
    cx.restore();
    return { id: g.id, i: g.i, canvas: c, x, y, w: c.width, h: c.height };
  }).filter(Boolean);
  art.glowReady = true;
}

/**
 * 物件高亮：把发光贴片以 lighter 叠回原位——亮起来的是物件本身。
 * 静止时极轻的呼吸（像有光在它身上流动）；hover 时明显加亮并冒星点。
 * 进场 2.6 秒做一次错峰点亮，告诉玩家「这几件东西能点」。
 */
function tgDrawGlow(ctx, place, art, t, hoverId, reduced, intro, active) {
  const allow = Array.isArray(active) ? active : null;
  // 只给「当前真的可点」的物件发光：以前按固定表画，没到点的信封也在发光，点了却没反应。
  const list = (art.glow || []).filter((g) => !allow || allow.indexOf(g.id) >= 0);
  for (const s of list) {
    const hot = s.id === hoverId;
    const wave = intro > 0 ? Math.max(0, 1 - Math.abs(intro - s.i * 0.16) * 2.4) : 0;
    const breath = reduced ? 0 : (Math.sin(t / 1600 + s.i * 0.9) * 0.5 + 0.5);
    const a = (hot ? 0.62 : 0.17 + breath * 0.08) + wave * 0.34;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = Math.min(0.85, a);
    ctx.drawImage(s.canvas, s.x, s.y, s.w, s.h);
    ctx.restore();

    if (reduced) continue;
    const n = hot ? 5 : 2;
    for (let k = 0; k < n; k++) {
      const seed = s.i * 7 + k * 3 + 1;
      const cyc = 2600 + tgRand(seed) * 2200;
      const ph = ((t / cyc) + tgRand(seed * 3)) % 1;
      const x = s.x + s.w * (0.25 + tgRand(seed * 5) * 0.5) + Math.sin(ph * 6 + seed) * 3;
      const y = s.y + s.h * (0.25 + tgRand(seed * 7) * 0.5) - ph * 16;
      const alpha = (hot ? 0.9 : 0.45) * Math.sin(ph * Math.PI);
      if (alpha <= 0.02) continue;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = '#fff6d8';
      ctx.beginPath();
      ctx.arc(x, y, hot ? 1.8 : 1.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
}

/** 屏幕坐标 → 场景坐标（tgPaint 的镜头变换的逆：zoom + 呼吸漂移都反算掉）。 */
function tgScreenToScene(cssX, cssY, cssW, cssH, t, reduced) {
  const fit = tgFitRect(cssW, cssH);
  const drift = reduced ? 0 : 1;
  const camX = Math.sin(t / 9000) * 6 * drift;
  const camY = Math.sin(t / 12000) * 3.5 * drift;
  const zoom = 1.035 + (reduced ? 0 : Math.sin(t / 15000) * 0.008);
  const sx = (cssX - fit.left) / fit.scale;
  const sy = (cssY - fit.top) / fit.scale;
  return {
    x: TG_STAGE_W / 2 + (sx - TG_STAGE_W / 2) / zoom - camX,
    y: TG_STAGE_H / 2 + (sy - TG_STAGE_H / 2) / zoom - camY,
  };
}

/**
 * 命中测试：直接用物件的包围盒（就是发光贴片那块），留 8px 宽容。
 * 同一条判定同时服务「悬停高亮」和「点击」——看到发光的地方一定点得中。
 */
function tgHitTest(place, sx, sy, active) {
  const allow = Array.isArray(active) ? active : null;
  const list = (TG_GLOW[place] || []).concat([{ id: 'shark', ...tgPigBox(place) }])
    .filter((g) => !allow || allow.indexOf(g.id) >= 0);
  let best = '';
  let bestScore = Infinity;
  for (const g of list) {
    const pad = Math.max(6, Math.min(14, Math.min(g.w, g.h) * 0.34));
    const dx = Math.abs(sx - (g.x + g.w / 2));
    const dy = Math.abs(sy - (g.y + g.h / 2));
    if (dx > g.w / 2 + pad || dy > g.h / 2 + pad) continue;
    // 椭圆归一化距离：越靠近物件中心越优先，重叠区域不会打架
    const score = (dx / (g.w / 2 + pad)) ** 2 + (dy / (g.h / 2 + pad)) ** 2;
    if (score < bestScore) { bestScore = score; best = g.id; }
  }
  if (best) return best;
  const st = place === 'city' ? TG_CITY_STAND : (TG_STAND[place] || TG_STAND.yard);
  if (Math.hypot((sx - st.x) / 1.15, sy - (st.y - 56)) < 66) return 'shark';
  return '';
}

/**
 * 物件在场景里的中心与尺寸（百分比）。DOM 标签就挂在物件上沿，
 * 尺寸跟着物件走——护照这种小东西的标签才不会飘到半空中。
 */
/** 猪的命中框（场景坐标）。它不在发光表里：猪本来就一直在那儿，不需要发光来提示。 */
function tgPigBox(place) {
  const st = place === 'city' ? TG_CITY_STAND : (TG_STAND[place] || TG_STAND.yard);
  const w = 120;
  const h = 150;
  return { x: st.x - w / 2, y: st.y - h + 6, w, h };
}

function tgHotBox(place, id) {
  if (id === 'shark') {
    const st = place === 'city' ? TG_CITY_STAND : (TG_STAND[place] || TG_STAND.yard);
    const w = 120;
    const h = 150;
    return {
      cx: (st.x / TG_STAGE_W) * 100,
      cy: ((st.y - h / 2 + 6) / TG_STAGE_H) * 100,
      w: (w / TG_STAGE_W) * 100,
      h: (h / TG_STAGE_H) * 100,
    };
  }
  const g = (TG_GLOW[place] || []).find((x) => x.id === id);
  if (!g) return { cx: 50, cy: 50, w: 10, h: 10 };
  return {
    cx: ((g.x + g.w / 2) / TG_STAGE_W) * 100,
    cy: ((g.y + g.h / 2) / TG_STAGE_H) * 100,
    w: (g.w / TG_STAGE_W) * 100,
    h: (g.h / TG_STAGE_H) * 100,
  };
}

// 树冠上三个苹果位（场景坐标）。熟了才画，所以"长出来"是真的长出来。
const TG_FRUIT = Object.freeze([
  { x: 108, y: 214 }, { x: 186, y: 162 }, { x: 224, y: 210 },
]);

function tgDrawApples(ctx, place, count, t, reduced) {
  if (place !== 'yard' || !count) return;
  for (let i = 0; i < Math.min(count, TG_FRUIT.length); i++) {
    const f = TG_FRUIT[i];
    const sway = reduced ? 0 : Math.sin(t / 1400 + i * 1.3) * 1.6;
    ctx.save();
    ctx.translate(f.x + sway, f.y);
    ctx.fillStyle = 'rgba(90,60,40,.22)';
    ctx.beginPath();
    ctx.ellipse(1, 3, 6.5, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e2564a';
    ctx.strokeStyle = '#8a3b2f';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(0, 0, 5.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#6b4a2f';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(0, -5);
    ctx.lineTo(1.8, -9);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.75)';
    ctx.beginPath();
    ctx.arc(-1.8, -1.6, 1.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

/**
 * 动作帧下标：默认循环（cycle），也尊重图集里的 loop（pingpong / false 停末帧）。
 * elapsed 是「这个动作开播以来」的毫秒数——换动作/重播时从 0 起算。
 */
function tgAtlasFrameIndex(atlas, elapsed) {
  const frames = atlas && Array.isArray(atlas.frames) ? atlas.frames : [];
  const n = frames.length;
  if (!n) return -1;
  const fps = Number(atlas.fps) > 0 ? Number(atlas.fps) : 24;
  const t = Math.max(0, Number(elapsed) || 0);
  const step = Math.floor((t / 1000) * fps);
  if (atlas.loop === 'pingpong' && n > 1) {
    const period = 2 * n - 2;
    const p = ((step % period) + period) % period;
    return p < n ? p : period - p;
  }
  if (atlas.loop === false) return Math.min(step, n - 1);
  return ((step % n) + n) % n;
}

/** 角色：真实图集当前动作帧（idle / react / hop …），按 anchor 落地。 */
function tgDrawPig(ctx, art, stand, t, actionElapsed) {
  const atlas = art.atlas;
  if (!atlas || !atlas.frames.length) return;
  const i = tgAtlasFrameIndex(atlas, typeof actionElapsed === 'number' ? actionElapsed : t);
  if (i < 0) return;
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
function tgPaint(ctx, cssW, cssH, place, art, t, reduced, hoverId, intro, apples, active) {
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

  // 3) 物件高亮（画在角色之前：角色会挡在发光物件前面，层次才对）
  tgMakeGlow(art, place);
  tgDrawGlow(ctx, place, art, t, hoverId || '', reduced, intro || 0, active);

  // 4) 树上的苹果（熟了才有）
  tgDrawApples(ctx, place, apples || 0, t, reduced);

  // 5) 角色：动作帧从「这个动作开播」的时刻起算（换动作/actionKey 重播时归零）；
  //    镜头/粒子仍按挂载以来的 t 走，所以重播动作不会重置背景、粒子与热点。
  const actionOffset = Number(art && art.actionOffset) || 0;
  const actionElapsed = Math.max(0, t - actionOffset);
  tgDrawPig(ctx, art, place === 'city' ? TG_CITY_STAND : (TG_STAND[place] || TG_STAND.yard), t, actionElapsed);

  // 6) 粒子
  tgDrawParticles(ctx, place, t, reduced);

  // 7) 压角：把注意力收回画面中心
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
 *
 * 可选 props（都不传时与旧行为一致：循环 idle 图集）：
 *   action    'idle'（默认）| 'react' | 'hop' | 'shy' | 'celebrate' | 'lookup' | 'wait' | 'eat' …
 *             缺这个动作时自动回退 idle；对 room/yard/train/city 都生效。
 *   actionKey 数字/字符串；变化时同一动作从第 0 帧重播（父组件重复摸猪时递增即可）。
 */
function TgStage(props) {
  const place = props.place || 'yard';
  const actionName = typeof props.action === 'string' && props.action.trim() ? props.action.trim() : 'idle';
  const actionKey = props.actionKey == null ? '' : String(props.actionKey);
  const hostRef = React.useRef(null);
  const canvasRef = React.useRef(null);
  const [box, setBox] = React.useState(null);
  const artRef = React.useRef(null);
  const atlasRef = React.useRef(null);          // 最近一次加载成功的动作图集
  const actionStartRef = React.useRef(Date.now()); // 当前动作开播时刻（epoch ms）
  const actionSeqRef = React.useRef(0);         // 丢弃过期的异步加载结果
  const wantedActionRef = React.useRef(actionName); // 最新请求的动作（场景/动作加载竞态时挑对齐的图集）
  wantedActionRef.current = actionName;
  const mountT0Ref = React.useRef(0);           // 渲染循环的 t0（art.actionOffset 基准）
  const drawOnceRef = React.useRef(null);       // 静态档/动作就绪时的单帧重绘
  const hoverRef = React.useRef('');
  const applesRef = React.useRef(0);
  applesRef.current = Number(props.apples) || 0;
  const cityPhotoRef = React.useRef('');
  cityPhotoRef.current = typeof props.cityPhoto === 'string' ? props.cityPhoto : '';
  const activeRef = React.useRef([]);
  // 传进来的必须是 id 数组；传错（元素/函数/undefined）时退回「不过滤」，宁可发光略多也不能整块面板崩掉。
  activeRef.current = Array.isArray(props.active) ? props.active : null;
  const cbRef = React.useRef({});
  cbRef.current = { onHot: props.onHot, onActivate: props.onActivate };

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

  // 动作图集：action / actionKey 变化时按动作加载（按动作缓存），加载完成后
  // 让该动作从第 0 帧开始循环；actionKey 变化即重播同一动作。
  React.useEffect(() => {
    const seq = ++actionSeqRef.current;
    let live = true;
    tgLoadActionAtlas(actionName).then((atlas) => {
      if (!live || seq !== actionSeqRef.current || !atlas) return;
      atlasRef.current = atlas;
      actionStartRef.current = Date.now();
      const art = artRef.current;
      if (!art) return; // 场景底图还在加载：场景就绪时会取用最新 atlasRef 并从第 0 帧开播
      art.atlas = atlas;
      art.actionOffset = Math.max(0, actionStartRef.current - mountT0Ref.current);
      if (drawOnceRef.current) drawOnceRef.current();
    });
    return () => { live = false; };
  }, [actionName, actionKey]);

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
    mountT0Ref.current = loop.t0;
    artRef.current = null;

    const paintNow = () => {
      const w = host.clientWidth || 0;
      const h = host.clientHeight || 0;
      if (w && h && artRef.current) {
        const elapsed = Date.now() - loop.t0;
        // 进场 3.6 秒内做一次错峰点亮（intro 用秒表示），之后归零
        const intro = elapsed < 3600 ? elapsed / 1000 : 0;
        tgPaint(ctx, w, h, place, artRef.current, elapsed, reduced, hoverRef.current, intro, applesRef.current, activeRef.current);
      }
    };
    drawOnceRef.current = paintNow;
    const step = () => {
      if (loop.stop) return;
      paintNow();
      if (reduced) return; // 静态档：只画一帧
      loop.raf = window.requestAnimationFrame(step);
    };

    tgLoadScene(place, cityPhotoRef.current, actionName).then((scene) => {
      if (loop.stop) return;
      const art = { bg: scene && scene.bg ? scene.bg : null };
      // 场景加载期间 action 可能又变了：优先选「最新请求的动作」对应的图集；
      // 都没对上时先用现有图集兜底，等最新动作加载完成再替换（角色不会消失）。
      const wanted = wantedActionRef.current;
      const loaded = scene && scene.atlas ? scene.atlas : null;
      let atlas = null;
      if (loaded && loaded.requested === wanted) atlas = loaded;
      else if (atlasRef.current && atlasRef.current.requested === wanted) atlas = atlasRef.current;
      else atlas = atlasRef.current || loaded;
      if (atlas) art.atlas = atlas;
      // 场景就绪这一刻算当前动作的开播起点：新场景/新动作都从第 0 帧开始
      actionStartRef.current = Date.now();
      art.actionOffset = Math.max(0, actionStartRef.current - loop.t0);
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

    // 指针：命中测试在场景坐标里做（和发光贴片同一套包围盒），不依赖 DOM 热区。
    const atScene = (ev) => {
      const r = canvas.getBoundingClientRect();
      return tgScreenToScene(ev.clientX - r.left, ev.clientY - r.top, r.width, r.height, Date.now() - loop.t0, reduced);
    };
    const setHover = (id) => {
      if (id === hoverRef.current) return;
      hoverRef.current = id;
      canvas.style.cursor = id ? 'pointer' : 'default';
      if (cbRef.current.onHot) cbRef.current.onHot(id);
    };
    const onPointerMove = (ev) => {
      const p = atScene(ev);
      setHover(tgHitTest(place, p.x, p.y, activeRef.current));
    };
    const onPointerDown = (ev) => {
      const p = atScene(ev);
      const id = tgHitTest(place, p.x, p.y, activeRef.current);
      if (id) {
        // 按下就锁住指针，避免在物件边缘按下、移出后抬起导致 click 丢掉
        try { host.setPointerCapture(ev.pointerId); } catch (_) { /* 捕获失败仍可继续 */ }
      }
    };
    const onPointerUp = (ev) => {
      const p = atScene(ev);
      const id = tgHitTest(place, p.x, p.y, activeRef.current);
      try { host.releasePointerCapture(ev.pointerId); } catch (_) { /* 已释放 */ }
      setHover(id); // 松开时若已移出物件，顺手把悬停清掉
      if (id && cbRef.current.onActivate) cbRef.current.onActivate(id);
    };
    const onPointerLeave = () => { setHover(''); };
    // 监听挂在 wrap 上：命中测试在场景坐标里做，不依赖"事件恰好落在 canvas 上"。
    host.addEventListener('pointermove', onPointerMove);
    host.addEventListener('pointerdown', onPointerDown);
    host.addEventListener('pointerup', onPointerUp);
    host.addEventListener('pointerleave', onPointerLeave);

    return () => {
      loop.stop = true;
      if (loop.raf) window.cancelAnimationFrame(loop.raf);
      if (drawOnceRef.current === paintNow) drawOnceRef.current = null;
      artRef.current = null;
      document.removeEventListener('visibilitychange', onVis);
      host.removeEventListener('pointermove', onPointerMove);
      host.removeEventListener('pointerdown', onPointerDown);
      host.removeEventListener('pointerup', onPointerUp);
      host.removeEventListener('pointerleave', onPointerLeave);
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
