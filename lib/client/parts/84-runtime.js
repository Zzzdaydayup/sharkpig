/**
 * SPG_RUNTIME · W2 —— 帧图集 Canvas2D 渲染器（自包含 classic script）
 *
 * 定位：新地基 L1 的唯一渲染实现。只认两样东西：
 *   - 宿主发来的 intent：{ rev, action, intensity, mood, at, durationMs }
 *   - 冻结 schema 的 atlas：{ version, character, sourceSize, anchor, pages, actions }
 *
 * 硬约束：
 *   1) 这个文件不 import/export，也不依赖 lib/client/parts/* 的其它变量；
 *      浏览器可以直接 <script src="84-runtime.js"> 加载，挂到 globalThis.SPG_RUNTIME。
 *   2) 顶层只做函数定义，不碰 DOM —— 所有 document/window 访问都在 createRenderer 之后。
 *   3) 一个 canvas、一个时钟、没有 <video>，不读 /state、不读 DOM 反推动作。
 *
 * ── 时钟契约（写死，W2 不解决宿主/客户端时钟桥）────────────────────────────
 *   intent.at 与 options.now() **必须使用同一时基**。W2 不做时基换算，也不猜。
 *   预览页两边都用 performance.now()；将来宿主接入时，桥接由 W3 负责。
 *   帧号 = frameAt(action, max(0, now() - 动画起点))。
 *   正常切换（目标页已就绪）严格以 intent.at 为动画起点；
 *   若切换因目标页未就绪而排队，则把动画起点对齐到真正切过去的那一拍
 *   （见 activate(..., deferred)），避免加载延迟把动作开头整段吃掉。
 *   为此 current 同时记 requestedAt（= 最近一次 intent.at）与 startAt（= 动画
 *   实际起点）。宿主 10Hz 重推同一份 intent 时，用 requestedAt 判等，避免每次
 *   调用都把动画从头开始（见 play 的幂等分支）。
 *
 * ── 页管理（硬要求）────────────────────────────────────────────────────────
 *   9 页 × 2048² × 4B ≈ 151MB，绝不能全部常驻。默认最多 maxPages=3 张；
 *   LRU 淘汰时 bitmap.close()。当前动作所在页与正在等待的切换页受保护，
 *   因此极限情况下（maxPages 很小且正在切页）允许短暂多驻留一张在途页。
 *   页没就绪时继续画当前动作的下一帧，绝不清空 canvas；页就绪后在下一个 rAF 切换。
 *
 * ── 对外 API ──────────────────────────────────────────────────────────────
 *   SPG_RUNTIME.createRenderer({
 *     container, atlas, loadImage, now, raf, cancelRaf,
 *     maxPages = 3, smoothing = true, onInput,
 *     mode = 'auto' | 'canvas' | 'static',
 *   }) -> { mount, play, setOverlay, setPose, bounds, hitTest, destroy, stats }
 *   SPG_RUNTIME.frameAt(action, elapsedMs) -> frameIndex
 *   SPG_RUNTIME.validateAtlas(atlas) -> { ok, errors }
 *
 *   mode（R4.3 降级链）：
 *     auto（缺省）：canvas.getContext('2d') 可用 → canvas；不可用/抛错 → static。
 *     canvas：与降级链引入前完全一致（2D 不可用 = 配置错误，直接抛错）。
 *     static：只呈现一帧（当前 intent 的当前帧；没有 intent 就 idle 第 0 帧），
 *             永不排 rAF、不推进帧号；setPose/bounds/hitTest 仍按图集几何可用。
 *             无 2D 上下文时像素无法落屏（浏览器能力缺失），但帧号/几何/降级原因仍可观测。
 *             WebGL 不在本档范围内（只探测能力，不实现）。
 *
 *   play(intent, onEnded?, rate?)：onEnded 只在 loop:false 到末帧时触发一次；
 *     rate 默认 1、夹 0.1..4，帧号 = floor(elapsed * rate * fps / 1000)，intent.at 语义不变。
 *     static 下只呈现一帧，rate 只影响这一帧的取帧相位。
 *   setOverlay(items)：食物/道具叠加层 { image, x, y, w, h, alpha? }，源逻辑坐标；
 *     按数组顺序画在底帧之后，每次真实绘制都重画，不参与页缓存。static 下重画那一帧。
 *   onInput({ type, ... })：click / contextmenu / drag / dragend（见文件末尾）。
 *   bounds()：{ w, h, anchorX, anchorY }——所有帧相对锚点的并集包围盒（逻辑像素，
 *             CSS transform 未缩放之前的尺寸）。挂载层用它把旧桌宠的 size/位置换算成 pose。
 *   stats()：{ mode, degraded, degradedReason, capabilities, framesDrawn, skippedDraws,
 *             lastDrawMs, pages:[{id,state,used,error}], lastError, action, frameIndex,
 *             overlayCount, bounds }
 *     framesDrawn: 真实 clearRect+drawImage 的次数；skippedDraws: rAF 跑了但判定无需重绘的次数
 *                  （R4.4b：帧号/pose/叠加层/尺寸都没变就不碰 canvas，24fps 动作不再按 60fps 画）。
 *     mode: 'canvas' | 'static'（本版本没有 'webgl'）；
 *     degraded: mode === 'static'；
 *     degradedReason: 'no-2d'（2D 上下文缺失）或 null；
 *     capabilities: { canvas2d, webgl }（webgl 只用临时 canvas 探测）。
 */
;(function (root) {
  'use strict';

  var API_VERSION = 'w2-1';

  // 冻结 schema 要求至少这 9 个动作；额外动作允许存在（将来加长尾动作不用改运行时）。
  var REQUIRED_ACTIONS = ['idle', 'walk', 'eat', 'react', 'work', 'wait', 'sleep', 'stretch', 'celebrate'];

  var DRAG_START_PX = 8;   // 位移 >= 8px 才算拖拽
  var CLICK_MAX_MS = 900;  // 按下到松开 < 900ms 才算点击
  var RATE_MIN = 0.1;      // 播放速率下限（0 会让动画静止）
  var RATE_MAX = 4;        // 播放速率上限（避免一帧跳过整段动作）

  function isFiniteNumber(value) {
    return typeof value === 'number' && Number.isFinite(value);
  }

  function errorText(err) {
    if (!err) return 'unknown';
    if (typeof err === 'string') return err;
    return String(err.message || err);
  }

  function closeBitmap(bitmap) {
    if (!bitmap || typeof bitmap.close !== 'function') return;
    try { bitmap.close(); } catch (_) { /* 关不掉也不能影响渲染 */ }
  }

  /**
   * 校验冻结 atlas schema。只做结构/边界检查，不碰文件系统。
   * 返回 { ok, errors }；createRenderer 对 !ok 直接抛错（配置错误，不静默）。
   */
  function validateAtlas(atlas) {
    var errors = [];

    function fail(message) { errors.push(message); }

    if (!atlas || typeof atlas !== 'object' || Array.isArray(atlas)) {
      return { ok: false, errors: ['atlas 必须是对象'] };
    }
    if (atlas.version !== 1) fail('version 必须是 1');
    if (typeof atlas.character !== 'string' || !atlas.character) fail('character 必须是非空字符串');
    if (!Array.isArray(atlas.sourceSize) || atlas.sourceSize.length !== 2
      || !isFiniteNumber(atlas.sourceSize[0]) || !isFiniteNumber(atlas.sourceSize[1])
      || atlas.sourceSize[0] <= 0 || atlas.sourceSize[1] <= 0) {
      fail('sourceSize 必须是 [正整数宽, 正整数高]');
    }
    if (!Array.isArray(atlas.anchor) || atlas.anchor.length !== 2
      || !isFiniteNumber(atlas.anchor[0]) || !isFiniteNumber(atlas.anchor[1])) {
      fail('anchor 必须是 [x, y]');
    }
    if (!Array.isArray(atlas.pages) || atlas.pages.length === 0) fail('pages 不能为空');

    var pageById = Object.create(null);
    var seenPageIds = Object.create(null);
    (atlas.pages || []).forEach(function (page, index) {
      if (!page || typeof page !== 'object') { fail('pages[' + index + '] 必须是对象'); return; }
      if (typeof page.id !== 'string' || !page.id) {
        fail('pages[' + index + '].id 必须是非空字符串');
      } else if (seenPageIds[page.id]) {
        fail('page id 重复：' + page.id);
      } else {
        seenPageIds[page.id] = true;
        pageById[page.id] = page;
      }
      if (typeof page.image !== 'string' || !page.image) fail('page ' + page.id + '.image 必须是非空字符串');
      if (!Number.isInteger(page.w) || page.w <= 0) fail('page ' + page.id + '.w 必须是正整数');
      if (!Number.isInteger(page.h) || page.h <= 0) fail('page ' + page.id + '.h 必须是正整数');
    });

    if (!atlas.actions || typeof atlas.actions !== 'object' || Array.isArray(atlas.actions)) {
      fail('actions 必须是对象');
    } else {
      REQUIRED_ACTIONS.forEach(function (name) {
        if (!atlas.actions[name]) fail('缺少动作：' + name);
      });
      Object.keys(atlas.actions).forEach(function (name) {
        var action = atlas.actions[name];
        if (!action || typeof action !== 'object' || Array.isArray(action)) {
          fail(name + ' 必须是对象');
          return;
        }
        if (!isFiniteNumber(action.fps) || action.fps <= 0) fail(name + '.fps 必须是 > 0 的数字');
        if (!(action.loop === 'cycle' || action.loop === 'pingpong' || action.loop === false)) {
          fail(name + '.loop 必须是 cycle | pingpong | false');
        }
        if (!Array.isArray(action.frames) || action.frames.length === 0) {
          fail(name + '.frames 不能为空');
          return;
        }
        action.frames.forEach(function (frame, index) {
          if (!frame || typeof frame !== 'object') { fail(name + '#' + index + ' 必须是对象'); return; }
          var page = pageById[frame.page];
          if (!page) { fail(name + '#' + index + ' 引用了不存在的 page：' + frame.page); return; }
          if (!Array.isArray(frame.rect) || frame.rect.length !== 4
            || !frame.rect.every(function (v) { return Number.isInteger(v); })) {
            fail(name + '#' + index + ' rect 必须是 [x,y,w,h] 整数');
            return;
          }
          var x = frame.rect[0];
          var y = frame.rect[1];
          var w = frame.rect[2];
          var h = frame.rect[3];
          if (w <= 0 || h <= 0 || x < 0 || y < 0 || x + w > page.w || y + h > page.h) {
            fail(name + '#' + index + ' rect 越界');
          }
          if (!Array.isArray(frame.off) || frame.off.length !== 2
            || !isFiniteNumber(frame.off[0]) || !isFiniteNumber(frame.off[1])) {
            fail(name + '#' + index + ' off 必须是 [dx,dy]');
          }
        });
      });
    }

    return { ok: errors.length === 0, errors: errors };
  }

  /**
   * 纯帧调度：给定动作与 elapsed(ms)，返回帧下标。
   *   cycle:    idx = floor(elapsed*fps/1000) % n
   *   pingpong: period = 2n-2; p = floor(...) % period; idx = p < n ? p : period - p
   *   false:    idx = min(floor(...), n-1)
   * elapsed < 0 / NaN 一律夹到 0；n <= 1 恒为 0（避免 pingpong 的 period=0）。
   */
  function frameAt(action, elapsedMs) {
    var frames = action && Array.isArray(action.frames) ? action.frames : [];
    var n = frames.length;
    if (n <= 1) return 0;

    var fps = Number(action.fps);
    var elapsed = Number(elapsedMs);
    if (!Number.isFinite(elapsed) || elapsed < 0) elapsed = 0;
    if (!Number.isFinite(fps) || fps <= 0) return 0;

    var step = Math.floor((elapsed * fps) / 1000);
    if (!Number.isFinite(step) || step < 0) step = 0;

    if (action.loop === 'cycle') return step % n;
    if (action.loop === 'pingpong') {
      var period = 2 * n - 2;
      var p = step % period;
      return p < n ? p : period - p;
    }
    // loop:false（以及未知 loop，validation 会拦住未知值）：到末帧后静止。
    return step < n ? step : n - 1;
  }

  function defaultNow() {
    if (typeof performance !== 'undefined' && performance && typeof performance.now === 'function') {
      return performance.now();
    }
    return Date.now();
  }

  function defaultRaf(callback) {
    if (typeof requestAnimationFrame === 'function') return requestAnimationFrame(callback);
    return setTimeout(function () { callback(defaultNow()); }, 16);
  }

  function defaultCancelRaf(id) {
    if (typeof cancelAnimationFrame === 'function') { cancelAnimationFrame(id); return; }
    if (typeof clearTimeout === 'function') clearTimeout(id);
  }

  function readDpr() {
    if (typeof window !== 'undefined' && window && isFiniteNumber(window.devicePixelRatio) && window.devicePixelRatio > 0) {
      return window.devicePixelRatio;
    }
    if (root && isFiniteNumber(root.devicePixelRatio) && root.devicePixelRatio > 0) return root.devicePixelRatio;
    return 1;
  }

  function isDocumentHidden() {
    return typeof document !== 'undefined' && document && document.visibilityState === 'hidden';
  }

  function clamp01(value) {
    if (value < 0) return 0;
    if (value > 1) return 1;
    return value;
  }

  /** 播放速率：缺省 1，夹在 0.1..4；非数字回落 1（NaN 不该把动画停住）。 */
  function normalizeRate(value) {
    if (value === undefined || value === null) return 1;
    var n = Number(value);
    if (!Number.isFinite(n)) return 1;
    if (n < RATE_MIN) return RATE_MIN;
    if (n > RATE_MAX) return RATE_MAX;
    return n;
  }

  /**
   * 渲染模式归一化（R4.3）：只认 canvas / static；缺省或未知值一律按 auto。
   * 未知值不猜成 canvas —— auto 会按真实 2D 能力决定，避免拼错 mode 时静默锁定错误路径。
   */
  function normalizeMode(value) {
    if (value === 'canvas' || value === 'static') return value;
    return 'auto';
  }

  // WebGL 能力探测缓存：-1 未探测，0 不支持，1 支持。每次 createRenderer 都探测一次代价高，
  // 同一页面能力不会变，缓存即可（探测本身也不产生渲染上下文）。
  var webglSupportState = -1;

  /**
   * 只探测 WebGL 能力，不实现 WebGL 渲染。
   * 关键约束：**绝不在渲染 canvas 上要第二个上下文**——已拿过 2d 的 canvas 再要 webgl
   * 会失败/告警，还可能影响主渲染。这里用一个临时 canvas，用完尝试 loseContext 释放。
   */
  function probeWebglSupport() {
    if (webglSupportState !== -1) return webglSupportState === 1;
    webglSupportState = 0;
    if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') {
      return false;
    }
    var probe = null;
    try { probe = document.createElement('canvas'); } catch (_) { return false; }
    if (!probe || typeof probe.getContext !== 'function') return false;
    var gl = null;
    try { gl = probe.getContext('webgl2') || probe.getContext('webgl'); } catch (_) { gl = null; }
    if (!gl) return false;
    try {
      var lose = typeof gl.getExtension === 'function' ? gl.getExtension('WEBGL_lose_context') : null;
      if (lose && typeof lose.loseContext === 'function') lose.loseContext();
    } catch (_) { /* 释放失败不影响能力判定 */ }
    webglSupportState = 1;
    return true;
  }

  /** 默认图片加载：fetch -> blob -> createImageBitmap；没有 createImageBitmap 时退回 <img>。 */
  function defaultLoadImage(url) {
    if (typeof fetch !== 'function') return Promise.reject(new Error('fetch 不可用，无法加载 ' + url));
    return fetch(url).then(function (response) {
      if (!response.ok) throw new Error('HTTP ' + response.status + '：' + url);
      return response.blob();
    }).then(function (blob) {
      if (typeof createImageBitmap === 'function') return createImageBitmap(blob);
      return new Promise(function (resolve, reject) {
        var image = new Image();
        image.onload = function () { resolve(image); };
        image.onerror = function () { reject(new Error('图片解码失败：' + url)); };
        image.src = URL.createObjectURL(blob);
      });
    });
  }

  /**
   * 所有动作帧相对锚点的并集包围盒（源像素坐标）。
   * off 已经是「锚点 - 源帧左上角」，所以相对锚点左上角 = -off。
   * canvas 本地锚点 anchorLocal = -min，绘制目标 = anchorLocal - off。
   */
  function computeBounds(atlas) {
    var minX = Infinity;
    var minY = Infinity;
    var maxX = -Infinity;
    var maxY = -Infinity;

    Object.keys(atlas.actions).forEach(function (name) {
      atlas.actions[name].frames.forEach(function (frame) {
        var left = -frame.off[0];
        var top = -frame.off[1];
        var right = left + frame.rect[2];
        var bottom = top + frame.rect[3];
        if (left < minX) minX = left;
        if (top < minY) minY = top;
        if (right > maxX) maxX = right;
        if (bottom > maxY) maxY = bottom;
      });
    });

    if (!Number.isFinite(minX) || !Number.isFinite(minY) || !Number.isFinite(maxX) || !Number.isFinite(maxY)) {
      minX = 0; minY = 0; maxX = 1; maxY = 1;
    }

    return {
      minX: minX,
      minY: minY,
      maxX: maxX,
      maxY: maxY,
      w: Math.max(1, maxX - minX),
      h: Math.max(1, maxY - minY),
      anchorX: -minX,
      anchorY: -minY,
    };
  }

  function createRenderer(options) {
    var opts = options || {};
    var container = opts.container;
    if (!container || typeof container.appendChild !== 'function') {
      throw new Error('createRenderer：container 必须是可 appendChild 的 DOM 容器');
    }
    if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') {
      throw new Error('createRenderer：需要浏览器 document');
    }

    var atlas = opts.atlas;
    var check = validateAtlas(atlas);
    if (!check.ok) {
      var atlasError = new Error('atlas 非法：' + check.errors.slice(0, 5).join('；'));
      atlasError.errors = check.errors;
      throw atlasError;
    }

    var loadImage = typeof opts.loadImage === 'function' ? opts.loadImage : defaultLoadImage;
    var now = typeof opts.now === 'function' ? opts.now : defaultNow;
    var raf = typeof opts.raf === 'function' ? opts.raf : defaultRaf;
    var cancelRaf = typeof opts.cancelRaf === 'function' ? opts.cancelRaf : defaultCancelRaf;

    var maxPages = 3;
    if (opts.maxPages !== undefined && opts.maxPages !== null) {
      var wanted = Number(opts.maxPages);
      if (Number.isFinite(wanted)) maxPages = Math.max(1, Math.floor(wanted));
    }
    var smoothing = opts.smoothing !== false;

    var pageById = Object.create(null);
    atlas.pages.forEach(function (page) { pageById[page.id] = page; });
    var bounds = computeBounds(atlas);

    var canvas = document.createElement('canvas');
    var requestedMode = normalizeMode(opts.mode);
    var ctx = null;
    var contextError = null;
    if (canvas && typeof canvas.getContext === 'function') {
      try { ctx = canvas.getContext('2d') || null; } catch (err) { ctx = null; contextError = err; }
    }
    if (requestedMode === 'canvas' && !ctx) {
      throw new Error(
        'createRenderer：canvas 2d context 不可用'
        + (contextError ? '（' + errorText(contextError) + '）' : ''),
      );
    }
    // auto：2D 可用走 canvas，不可用/抛错降级 static；static：不管 2D 是否可用都只画一帧。
    var mode = requestedMode === 'canvas'
      ? 'canvas'
      : (requestedMode === 'static' ? 'static' : (ctx ? 'canvas' : 'static'));
    var degraded = mode === 'static';
    var degradedReason = mode === 'static' && !ctx ? 'no-2d' : null;
    var capabilities = { canvas2d: !!ctx, webgl: probeWebglSupport() };
    canvas.style.position = 'absolute';
    canvas.style.left = '0';
    canvas.style.top = '0';
    canvas.style.pointerEvents = 'auto';
    canvas.style.userSelect = 'none';
    canvas.style.touchAction = 'none';
    // 默认光标：命中猪身（hitTest）时才切成 pointer，移出/离开画布恢复。
    // 不能只靠 CSS 把整块包围盒都设成 pointer——包围盒含透明边，右键/光标都会误判。
    canvas.style.cursor = 'default';

    // ── 生命周期 / 绘制状态 ────────────────────────────────────────────────
    var destroyed = false;
    var mounted = false;
    var listenersInstalled = false;
    var running = false;
    var rafHandle = 0;
    var dpr = 0;
    var needsRedraw = true;
    var framesDrawn = 0;
    var skippedDraws = 0;
    var lastDrawMs = 0;
    var lastError = null;
    var currentIndex = -1;
    var lastDrawKey = null;
    // R69 点击手感：180ms 的 squash/stretch（旧 dsh-pet 的 markSquash 等价物）。
    // 画在 canvas 里而不是改 CSS transform，避免覆盖 translate/scale 的定位。
    var SQUASH_MS = 180;
    var squashStart = 0;
    var squashing = false;
    // CSS transform 过渡：只在宿主走位时由 setPose 的 opts 打开，把 10Hz 的位姿快照补成连续位移。
    // 其它 setPose 调用不带 opts → 立刻清空过渡，拖拽/抛出/游戏态不会被拖慢。
    var POSE_TRANSITION_MAX_MS = 300;
    // 叠加层（R4.1）：源逻辑坐标，按数组顺序画在底帧之上；不参与页缓存/LRU。
    var overlayItems = [];

    // 当前在演的动作。startAt 是动画起点（通常就是 intent.at；延迟切页时是切换那一拍）。
    var current = null;
    // 因目标页未就绪而排队的切换；就绪前 current 继续演。
    var pending = null;

    var pose = { x: 0.5, y: 1, scale: 1, flip: 1, rot: 0 };

    // ── 页缓存（LRU）──────────────────────────────────────────────────────
    var pages = Object.create(null);
    var useClock = 0;

    function touchPage(entry) {
      useClock += 1;
      entry.used = useClock;
    }

    function pageList() {
      return Object.keys(pages).map(function (id) {
        var entry = pages[id];
        return {
          id: id,
          state: entry.state,
          used: entry.used,
          error: entry.error || null,
        };
      });
    }

    function protectedPages() {
      var set = Object.create(null);
      if (current) current.pageIds.forEach(function (id) { set[id] = true; });
      if (pending) pending.pageIds.forEach(function (id) { set[id] = true; });
      return set;
    }

    function pickVictim(prot) {
      var victim = null;
      Object.keys(pages).forEach(function (id) {
        var entry = pages[id];
        if (!entry || prot[id] || entry.state === 'loading') return;
        if (!victim) { victim = entry; return; }
        var errorRank = entry.state === 'error' ? 0 : 1;
        var victimRank = victim.state === 'error' ? 0 : 1;
        if (errorRank < victimRank || (errorRank === victimRank && entry.used < victim.used)) {
          victim = entry;
        }
      });
      return victim;
    }

    function dropPage(id) {
      var entry = pages[id];
      if (!entry) return;
      closeBitmap(entry.bitmap);
      entry.bitmap = null;
      delete pages[id];
    }

    function makeRoom() {
      var prot = protectedPages();
      while (Object.keys(pages).length >= maxPages) {
        var victim = pickVictim(prot);
        if (!victim) return; // 只剩受保护页/在途页：允许短暂超一张
        dropPage(victim.id);
      }
    }

    function enforceCap() {
      var prot = protectedPages();
      while (Object.keys(pages).length > maxPages) {
        var victim = pickVictim(prot);
        if (!victim) return;
        dropPage(victim.id);
      }
    }

    function pageIdsOf(action) {
      var ids = [];
      var seen = Object.create(null);
      action.frames.forEach(function (frame) {
        if (!seen[frame.page]) {
          seen[frame.page] = true;
          ids.push(frame.page);
        }
      });
      return ids;
    }

    function pagesReady(candidate) {
      for (var i = 0; i < candidate.pageIds.length; i += 1) {
        var entry = pages[candidate.pageIds[i]];
        if (!entry || entry.state !== 'ready' || !entry.bitmap) return false;
      }
      return true;
    }

    function onPageSettled() {
      if (destroyed) return;
      // 静态档没有 rAF 可排：页就绪就在事件里把那一帧补上（只画一次）。
      if (mode === 'static') { presentStatic(); return; }
      // 页就绪后不在事件里直接画：交给下一个 rAF，统一走 tick。
      if (pending && pagesReady(pending)) ensureLoop(true);
      else ensureLoop(false);
    }

    function loadPage(entry) {
      var loading;
      try {
        loading = Promise.resolve(loadImage(entry.image));
      } catch (err) {
        loading = Promise.reject(err);
      }
      entry.promise = loading;

      loading.then(function (bitmap) {
        if (destroyed) { closeBitmap(bitmap); return; }
        if (pages[entry.id] !== entry) { closeBitmap(bitmap); return; } // 已被淘汰/替换
        if (!bitmap) {
          entry.state = 'error';
          entry.error = 'loadImage 返回空';
          lastError = '页 ' + entry.id + '（' + entry.image + '）加载失败：返回空';
          if (pending && pending.pageIds.indexOf(entry.id) >= 0) pending = null;
          onPageSettled();
          return;
        }
        entry.bitmap = bitmap;
        entry.state = 'ready';
        entry.error = null;
        touchPage(entry);
        enforceCap();
        onPageSettled();
      }, function (err) {
        if (destroyed || pages[entry.id] !== entry) return;
        entry.state = 'error';
        entry.error = errorText(err);
        entry.bitmap = null;
        lastError = '页 ' + entry.id + '（' + entry.image + '）加载失败：' + entry.error;
        // 目标页失败：放弃这次切换，保留当前画面；不向宿主抛异常。
        if (pending && pending.pageIds.indexOf(entry.id) >= 0) pending = null;
        enforceCap();
        onPageSettled();
      });
    }

    function ensurePage(id) {
      var entry = pages[id];
      if (entry && entry.state === 'error') {
        dropPage(id); // 下一次 play 允许重试
        entry = null;
      }
      if (entry) {
        touchPage(entry);
        return entry;
      }
      makeRoom();
      entry = {
        id: id,
        image: pageById[id].image,
        state: 'loading',
        bitmap: null,
        error: null,
        used: 0,
        promise: null,
      };
      touchPage(entry);
      pages[id] = entry;
      loadPage(entry);
      return entry;
    }

    // ── 帧与绘制 ──────────────────────────────────────────────────────────
    var occluded = false;
    var visibilityObserver = null;
    function ensureLoop(force) {
      // 静态档永不排 rAF（mount / play / setOverlay / resize / 页就绪都走这里）。
      if (destroyed || mode === 'static') return;
      if (running || occluded || isDocumentHidden()) return;
      if (!force && !needsAnimation()) return;
      running = true;
      rafHandle = raf(tick);
    }

    function stopLoop() {
      if (rafHandle && cancelRaf) {
        try { cancelRaf(rafHandle); } catch (_) { /* 取消失败也不影响状态复位 */ }
      }
      rafHandle = 0;
      running = false;
    }

    function needsAnimation() {
      if (!current) return false;
      if (current.action.loop !== false) return true;
      return !current.ended;
    }

    function activate(candidate, deferred, at) {
      current = candidate;
      if (deferred && isFiniteNumber(at)) current.startAt = at;
      pending = null;
      currentIndex = -1;
      lastDrawKey = null;
      needsRedraw = true;
      // 切换完成：旧动作页不再受保护；maxPages 很小时在这里立即回收。
      enforceCap();
    }

    /**
     * 按层绘制叠加层：'under' 在底帧之前（会被宠物遮挡），'over' 在底帧之后。
     * 同层内保持数组顺序。坐标与 frame.off 同一坐标系（源逻辑像素），canvas 的
     * CSS transform 会统一缩放/镜像。单张失败只记 lastError，不影响底帧与其它叠加。
     * 不参与页缓存/LRU —— 每次真实绘制都重画，页淘汰与它无关。
     */
    function drawOverlayItems(layer) {
      for (var i = 0; i < overlayItems.length; i += 1) {
        var item = overlayItems[i];
        var itemLayer = item.layer === 'under' ? 'under' : 'over';
        if (itemLayer !== layer) continue;
        try {
          ctx.globalAlpha = item.alpha;
          ctx.drawImage(item.image, item.x, item.y, item.w, item.h);
        } catch (err) {
          lastError = '叠加层绘制失败：' + errorText(err);
        }
      }
      ctx.globalAlpha = 1;
    }

    /** 真实绘制的身份：动作 + 帧号 + 页。帧号不变且没有其它触发条件时，这一拍就可以整拍跳过。 */
    function frameKey(actionName, index, frame) {
      return actionName + '#' + index + '@' + frame.page;
    }

    function drawFrame(actionName, action, index, frame) {
      var entry = pages[frame.page];
      if (!entry || entry.state !== 'ready' || !entry.bitmap) return false;

      var squashT = squashing ? (now() - squashStart) / SQUASH_MS : 1;
      var active = squashing && squashT >= 0 && squashT < 1;
      var key = frameKey(actionName, index, frame);
      if (!needsRedraw && !active && key === lastDrawKey) {
        currentIndex = index;
        return true;
      }

      var drawX = bounds.anchorX - frame.off[0];
      var drawY = bounds.anchorY - frame.off[1];
      var startedAt = now();
      try {
        if (active) {
          var ease = Math.sin(Math.PI * squashT);
          ctx.save();
          ctx.translate(bounds.anchorX, bounds.anchorY);
          ctx.scale(1 + 0.06 * ease, 1 - 0.10 * ease);
          ctx.translate(-bounds.anchorX, -bounds.anchorY);
        }
        ctx.clearRect(0, 0, bounds.w, bounds.h);
        drawOverlayItems('under');   // 食物等「在宠物后面」的层先画
        ctx.drawImage(
          entry.bitmap,
          frame.rect[0], frame.rect[1], frame.rect[2], frame.rect[3],
          drawX, drawY, frame.rect[2], frame.rect[3],
        );
        drawOverlayItems('over');    // zzz 等最上层仍压在宠物上
        if (active) ctx.restore();
      } catch (err) {
        if (active) { try { ctx.restore(); } catch (_) { /* ignore */ } }
        lastError = '绘制失败：' + errorText(err);
        return false;
      }
      framesDrawn += 1;
      currentIndex = index;
      lastDrawKey = key;
      needsRedraw = false;
      lastDrawMs = Math.max(0, now() - startedAt);
      return true;
    }

    /** 静态档就绪判定：没有 2D 时不加载页位图，几何就足以定帧。 */
    function pagesReadyForStatic(candidate) {
      if (!ctx) return true;
      return pagesReady(candidate);
    }

    /**
     * 静态档定帧：只在「首次呈现」时按当前相位算一次，之后冻结（不推进帧号）。
     * 没有 intent 的兜底 idle 固定第 0 帧（契约：没有 intent 就 idle 第 0 帧）。
     */
    function staticFrameIndex(candidate) {
      if (candidate.staticIndex !== null && candidate.staticIndex !== undefined) {
        return candidate.staticIndex;
      }
      var index;
      if (!candidate.intent && candidate.actionName === 'idle') {
        index = 0;
      } else {
        var elapsed = (now() - candidate.startAt) * candidate.rate;
        index = frameAt(candidate.action, elapsed);
      }
      candidate.staticIndex = index;
      return index;
    }

    /**
     * 静态档唯一入口：不排 rAF、不算动画，只把「当前 intent 的当前帧」呈现一次。
     *   有 2D：clearRect + drawImage + 叠加层各一次；
     *   无 2D：canvas 拿不到上下文，像素无法落屏（degradedReason='no-2d'），
     *          但仍锁定帧号并计入 framesDrawn —— 降级行为必须可观测，且几何能力保留。
     * 页没就绪时直接返回；loadPage 的 settle 回调会再进一次（不经过 rAF）。
     */
    function presentStatic() {
      if (destroyed || mode !== 'static') return false;

      // 排队的切换页就绪：现在切过去，并把这一拍算成它的定格相位。
      if (pending && pagesReadyForStatic(pending)) {
        var nextIndex = staticFrameIndex(pending);
        activate(pending, true, now());
        current.staticIndex = nextIndex;
      }

      // 没有 intent（或还没 play 过）：按契约用 idle 第 0 帧兜底。
      if (!current) {
        var idleAction = atlas.actions.idle;
        current = {
          actionName: 'idle',
          action: idleAction,
          intent: null,
          requestedAt: null,
          startAt: now(),
          rate: 1,
          pageIds: pageIdsOf(idleAction),
          ended: true, // 静态帧没有「播完」事件
          onEnded: null,
          staticIndex: 0,
        };
        currentIndex = 0;
        needsRedraw = true;
        lastDrawKey = null;
        if (ctx) current.pageIds.forEach(ensurePage);
      }

      var index = staticFrameIndex(current);
      currentIndex = index;
      var frame = current.action.frames[index];
      if (!frame) return false;

      // 同一帧且没有新内容（例如无关页 settle）：静态档不重复画/重复计数。
      var staticKey = current.actionName + '#' + index + '@' + frame.page;
      if (!needsRedraw && staticKey === lastDrawKey) return true;

      if (ctx) {
        var entry = pages[frame.page];
        // 加载中/失败：等下一次 play / setOverlay / 页 settle，绝不在这里重试成死循环。
        if (!entry || entry.state !== 'ready' || !entry.bitmap) return false;
        var drawX = bounds.anchorX - frame.off[0];
        var drawY = bounds.anchorY - frame.off[1];
        var startedAt = now();
        try {
          ctx.clearRect(0, 0, bounds.w, bounds.h);
          drawOverlayItems('under');
          ctx.drawImage(
            entry.bitmap,
            frame.rect[0], frame.rect[1], frame.rect[2], frame.rect[3],
            drawX, drawY, frame.rect[2], frame.rect[3],
          );
          drawOverlayItems('over');
        } catch (err) {
          lastError = '绘制失败：' + errorText(err);
          return false;
        }
        framesDrawn += 1;
        currentIndex = index;
        lastDrawKey = current.actionName + '#' + index + '@' + frame.page;
        needsRedraw = false;
        lastDrawMs = Math.max(0, now() - startedAt);
        return true;
      }

      // 无 2D：不能 drawImage；记一次「已定帧」让降级与至少一帧可验收。
      framesDrawn += 1;
      currentIndex = index;
      lastDrawKey = current.actionName + '#' + index + '@' + frame.page;
      needsRedraw = false;
      lastDrawMs = 0;
      return true;
    }

    /**
     * 每个 rAF 都跑（时钟/可见性语义不变），但只有「需要」时才真正 clear+draw：
     * 帧号变化、pose 变化、叠加层变化、尺寸变化、首帧 / 恢复可见 / play 新动作。
     * 后四类由 needsRedraw 表达（activate / setPose / setOverlay / resizeBuffer / onVisibilityChange 置位）；
     * 帧号变化体现为 frameKey 不同。两条都不满足就只记 skippedDraws，不碰 canvas。
     * 24fps 的动作在 60Hz rAF 下因此约每 2.5 拍才真正画一次。
     */
    function tick() {
      rafHandle = 0;
      running = false;
      if (destroyed || mode === 'static' || occluded || isDocumentHidden()) return;

      var at = now();
      if (pending && pagesReady(pending)) activate(pending, true, at);

      if (current) {
        var action = current.action;
        // 帧号 = floor((elapsed * rate) * fps / 1000)；at 仍是动画起点语义，不受 rate 影响。
        var elapsed = (at - current.startAt) * current.rate;
        var index = frameAt(action, elapsed);
        var frame = action.frames[index];
        var lastIndex = action.frames.length - 1;
        var atEnd = action.loop === false && index >= lastIndex;

        if (frame) {
          var squashActive = squashing && (at - squashStart) < SQUASH_MS;
          if (!needsRedraw && !squashActive && frameKey(current.actionName, index, frame) === lastDrawKey) {
            skippedDraws += 1;
            currentIndex = index;
          } else {
            drawFrame(current.actionName, action, index, frame);
          }
        }

        if (atEnd && !current.ended) {
          current.ended = true;
          var callback = current.onEnded;
          if (callback) {
            try {
              callback({ action: current.actionName, at: current.startAt });
            } catch (err) {
              lastError = 'onEnded 异常：' + errorText(err);
            }
          }
        }
      }

      ensureLoop(false);
      if (squashing) {
        if (now() - squashStart < SQUASH_MS) ensureLoop(true);
        else {
          squashing = false;
          needsRedraw = true;
          ensureLoop(true);
        }
      }
    }

    // ── 布局 / 变换 ───────────────────────────────────────────────────────
    function containerSize() {
      var width = Number(container.clientWidth) || 0;
      var height = Number(container.clientHeight) || 0;
      if ((!width || !height) && typeof container.getBoundingClientRect === 'function') {
        var rect = container.getBoundingClientRect();
        width = width || (rect && rect.width) || 0;
        height = height || (rect && rect.height) || 0;
      }
      return { w: width, h: height };
    }

    /** 只改 transform，不重排 DOM；每帧绘制不再触碰布局。 */
    function applyTransform() {
      if (!canvas.style) return;
      var size = containerSize();
      var scale = pose.scale;
      // transform-origin 在锚点；translate 把锚点送到 (pose.x*vw, pose.y*vh)。
      // 注意 px/py 不能乘 scale：translate 应用在 scale 之后（CSS 右到左），
      // 乘了 scale 会让 scale≠1 时锚点漂移 anchor*(1-scale)（P2a 默认 1.1667 实测偏 25px/48px）。
      var px = pose.x * size.w - bounds.anchorX;
      var py = pose.y * size.h - bounds.anchorY;
      canvas.style.transformOrigin = bounds.anchorX + 'px ' + bounds.anchorY + 'px';
      // rot 只在游戏模式（打飞 / 翻滚）使用。0 时保持原 transform 字符串不变，
      // 不影响普通桌宠的回归断言与像素门禁。
      var rot = '';
      if (pose.rot) {
        // 本体画布以脚底为锚；翻滚应绕身体中轴旋转。翻面时保持屏幕上的旋转方向。
        var pivot = pose.spinY || 0;
        rot = ' translateY(' + pivot + 'px) rotate(' + (pose.rot * pose.flip) + 'deg) translateY(' + (-pivot) + 'px)';
      }
      canvas.style.transform = 'translate(' + px + 'px,' + py + 'px) scale(' + (scale * pose.flip) + ',' + scale + ')' + rot;
    }

    function resizeBuffer() {
      dpr = readDpr();
      var bufferW = Math.max(1, Math.ceil(bounds.w * dpr));
      var bufferH = Math.max(1, Math.ceil(bounds.h * dpr));
      if (canvas.width !== bufferW || canvas.height !== bufferH) {
        canvas.width = bufferW;
        canvas.height = bufferH;
        needsRedraw = true;
      }
      canvas.style.width = bounds.w + 'px';
      canvas.style.height = bounds.h + 'px';
      // 无 2D 上下文（static 降级）时没有可设置的变换；尺寸/几何仍写 CSS，hitTest 仍可用。
      if (ctx) {
        if (typeof ctx.setTransform === 'function') ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        else if (typeof ctx.scale === 'function') ctx.scale(dpr, dpr);
        ctx.imageSmoothingEnabled = smoothing;
      }
      applyTransform();
    }

    /**
     * 设置姿态。pose 变化是契约里的「必须补画一次」触发条件之一，但只有值真的变了才置位——
     * 挂载层每份快照都会重推同一个 pose，值相同不能把 10Hz 快照变成 10Hz 重绘。
     * static 档不排 rAF，姿势只影响 CSS transform，保持「只画一帧」的语义不变。
     */
    function setPose(next, opts) {
      if (destroyed) return;
      var data = next || {};
      var transitionMs = 0;
      if (opts && typeof opts === 'object') {
        var wanted = Number(opts.transitionMs);
        if (Number.isFinite(wanted) && wanted > 0) transitionMs = Math.min(POSE_TRANSITION_MAX_MS, Math.round(wanted));
      }
      if (canvas && canvas.style) {
        canvas.style.transition = transitionMs > 0 ? ('transform ' + transitionMs + 'ms linear') : '';
      }
      var changed = false;
      if (isFiniteNumber(data.x)) {
        var nextX = clamp01(data.x);
        if (nextX !== pose.x) { pose.x = nextX; changed = true; }
      }
      if (isFiniteNumber(data.y)) {
        var nextY = clamp01(data.y);
        if (nextY !== pose.y) { pose.y = nextY; changed = true; }
      }
      if (isFiniteNumber(data.scale) && data.scale > 0 && data.scale !== pose.scale) {
        pose.scale = data.scale;
        changed = true;
      }
      if (data.flip === -1 || data.flip === true) {
        if (pose.flip !== -1) { pose.flip = -1; changed = true; }
      } else if (data.flip === 1 || data.flip === false) {
        if (pose.flip !== 1) { pose.flip = 1; changed = true; }
      }
      if (isFiniteNumber(data.rot)) {
        var nextRot = data.rot;
        pose.spinY = isFiniteNumber(data.spinY) ? data.spinY : 0;
        if (nextRot !== pose.rot) { pose.rot = nextRot; changed = true; }
      }
      // 战斗的平移、翻转和旋转只改 CSS，图集按自己的帧率重画。
      if (changed && mode !== 'static' && !isFiniteNumber(data.rot)) {
        needsRedraw = true;
        ensureLoop(true);   // loop:false 已停时也要补画这一次
      }
      applyTransform();
    }

    // ── 命中测试（矩形级；alpha 级留给后续）────────────────────────────────
    function hitTest(clientX, clientY) {
      if (destroyed || !current || currentIndex < 0) return false;
      if (!isFiniteNumber(clientX) || !isFiniteNumber(clientY)) return false;
      if (typeof canvas.getBoundingClientRect !== 'function') return false;
      var rect = canvas.getBoundingClientRect();
      if (!rect || !(rect.width > 0) || !(rect.height > 0)) return false;
      var right = isFiniteNumber(rect.right) ? rect.right : rect.left + rect.width;
      var bottom = isFiniteNumber(rect.bottom) ? rect.bottom : rect.top + rect.height;
      if (clientX < rect.left || clientX > right || clientY < rect.top || clientY > bottom) return false;

      // 先按 canvas 包围盒归一化到本地逻辑坐标（getBoundingClientRect 已含 CSS transform）。
      var localX = ((clientX - rect.left) / rect.width) * bounds.w;
      var localY = ((clientY - rect.top) / rect.height) * bounds.h;
      var frame = current.action.frames[currentIndex];
      if (!frame) return false;
      var x = bounds.anchorX - frame.off[0];
      var y = bounds.anchorY - frame.off[1];
      return localX >= x && localX <= x + frame.rect[2] && localY >= y && localY <= y + frame.rect[3];
    }

    // ── 输入：click / contextmenu / drag ──────────────────────────────────
    function emit(evt) {
      var handler = typeof opts.onInput === 'function' ? opts.onInput : null;
      if (!handler) return;
      try {
        handler(evt);
      } catch (err) {
        lastError = 'onInput 异常：' + errorText(err);
      }
    }

    function hasInputHandler() {
      return typeof opts.onInput === 'function';
    }

    function hasCapture() {
      return typeof canvas.setPointerCapture === 'function';
    }

    function capturePointer(pointerId) {
      if (!hasCapture() || pointerId === undefined || pointerId === null) return;
      try { canvas.setPointerCapture(pointerId); } catch (_) { /* 捕获失败仍可继续 */ }
    }

    function releasePointer(pointerId) {
      if (typeof canvas.releasePointerCapture !== 'function' || pointerId === undefined || pointerId === null) return;
      try { canvas.releasePointerCapture(pointerId); } catch (_) { /* 已释放 */ }
    }

    var press = null;

    function onPointerDown(evt) {
      if (destroyed || !evt) return;
      if (evt.isPrimary === false) return;
      if (typeof evt.button === 'number' && evt.button !== 0) return; // 右键走 contextmenu
      if (press) return; // 已有指针在按：忽略第二根手指
      press = {
        pointerId: evt.pointerId,
        x: evt.clientX,
        y: evt.clientY,
        lastX: evt.clientX,
        lastY: evt.clientY,
        at: now(),
        dragging: false,
      };
      // 按下就捕获：指针移出 canvas 后仍能收到 pointerup，避免 press 悬挂导致后续输入全被忽略。
      // 只影响这一根指针；不 preventDefault，不吞页面其它输入。
      capturePointer(press.pointerId);
    }

    function onPointerMove(evt) {
      if (destroyed || !press || !evt) return;
      if (evt.pointerId !== undefined && press.pointerId !== undefined && evt.pointerId !== press.pointerId) return;

      var totalX = evt.clientX - press.x;
      var totalY = evt.clientY - press.y;
      var distance = Math.sqrt(totalX * totalX + totalY * totalY);

      if (!press.dragging) {
        if (distance < DRAG_START_PX) return; // 阈值内不产生 drag，也不更新 last（首帧 drag 含完整位移）
        press.dragging = true;
      }

      // 拖拽期间只给增量；手势结果由宿主上报，渲染器不碰 LifeState。
      var dx = evt.clientX - press.lastX;
      var dy = evt.clientY - press.lastY;
      press.lastX = evt.clientX;
      press.lastY = evt.clientY;
      if (dx !== 0 || dy !== 0) emit({ type: 'drag', dx: dx, dy: dy });
    }

    function onPointerUp(evt) {
      if (destroyed || !press || !evt) return;
      if (evt.pointerId !== undefined && press.pointerId !== undefined && evt.pointerId !== press.pointerId) return;

      var state = press;
      press = null;
      releasePointer(state.pointerId);

      if (state.dragging) {
        var dx = evt.clientX - state.lastX;
        var dy = evt.clientY - state.lastY;
        if (dx !== 0 || dy !== 0) emit({ type: 'drag', dx: dx, dy: dy });
        emit({ type: 'dragend' });
        return;
      }

      var movedX = evt.clientX - state.x;
      var movedY = evt.clientY - state.y;
      var distance = Math.sqrt(movedX * movedX + movedY * movedY);
      var held = now() - state.at;

      if (distance >= DRAG_START_PX) {
        // 快速甩出：没有 move 事件也补一条 drag，再结束。
        emit({ type: 'drag', dx: movedX, dy: movedY });
        emit({ type: 'dragend' });
        return;
      }
      if (held < CLICK_MAX_MS) {
        emit({ type: 'click', x: evt.clientX, y: evt.clientY });
      }
    }

    function onPointerCancel(evt) {
      if (!press) return;
      if (evt && evt.pointerId !== undefined && press.pointerId !== undefined
        && evt.pointerId !== press.pointerId) return;
      var state = press;
      press = null;
      releasePointer(state.pointerId);
      if (state.dragging) emit({ type: 'dragend' });
    }

    /** 捕获意外丢失（窗口失焦、浏览器打断）时复位，避免 press 悬挂。 */
    function onLostPointerCapture(evt) {
      if (!press) return;
      if (evt && evt.pointerId !== undefined && press.pointerId !== undefined
        && evt.pointerId !== press.pointerId) return;
      var state = press;
      press = null;
      if (state.dragging) emit({ type: 'dragend' });
    }

    /**
     * 悬停光标：只有指针真正落在当前帧（猪身）上才显示 pointer。
     * 用 hitTest 而不是整块 canvas 矩形，是因为 canvas 是「所有帧的并集包围盒」，
     * 透明边很大；整块设 pointer 会让猪身外的空白也像可点区域。
     */
    function onCursorMove(evt) {
      if (destroyed || !evt) return;
      var over = false;
      try { over = hitTest(evt.clientX, evt.clientY); } catch (_) { over = false; }
      var next = over ? 'pointer' : 'default';
      if (canvas.style.cursor !== next) canvas.style.cursor = next;
    }

    function onCursorLeave() {
      if (destroyed) return;
      canvas.style.cursor = 'default';
    }

    function onContextMenu(evt) {
      if (destroyed || !evt || !hasInputHandler()) return;
      // 只有真的点在猪身上才吞浏览器菜单；canvas 包围盒里的透明边不能拦宿主右键。
      // 挂载层还有一层 window capture（P4）：真实的合成事件会先到那里，这里的
      // hitTest 是给「直接 dispatch 到 canvas」的路径兜底，两层不会双开。
      if (!hitTest(evt.clientX, evt.clientY)) return;
      // 只有宿主真的接了输入才吞掉浏览器菜单；没接就放行，不吞页面输入。
      if (typeof evt.preventDefault === 'function') evt.preventDefault();
      emit({ type: 'contextmenu', x: evt.clientX, y: evt.clientY });
    }

    // ── 监听与生命周期 ────────────────────────────────────────────────────
    function onVisibilityChange() {
      // 静态档没有循环可停/可恢复：可见性逻辑无意义，直接跳过。
      if (destroyed || mode === 'static') return;
      if (occluded || isDocumentHidden()) {
        stopLoop();
        return;
      }
      // 恢复时按 now 续上：startAt 不变，帧号自然跳到当前相位，不从头播。
      // 「恢复可见」本身也是必须重画一次的状态变更（后台期间浏览器可能丢弃/冻结画面），
      // 所以强制置 needsRedraw 并排一拍；loop:false 已停也能补上这一次。
      needsRedraw = true;
      ensureLoop(true);
    }

    function onResize() {
      if (destroyed) return;
      var previousDpr = dpr;
      resizeBuffer();   // buffer 尺寸真的变了会置 needsRedraw
      // static：buffer 重设会清空画布，补画那一帧（仍然只画一次，不排 rAF）。
      if (mode === 'static') { presentStatic(); return; }
      // 尺寸变化（buffer 重建 / DPR 变化）必须重画当前帧一次。
      if (needsRedraw || dpr !== previousDpr) ensureLoop(true);
    }

    function installListeners() {
      if (listenersInstalled) return;
      listenersInstalled = true;
      // 主页面覆盖层和 CSS 隐藏使用同一个属性。只暂停绘制，保留动作起点和宿主同步。
      if (opts.suspendAttribute && document.documentElement && typeof MutationObserver === 'function') {
        const root = document.documentElement;
        occluded = root.hasAttribute(opts.suspendAttribute);
        visibilityObserver = new MutationObserver(() => {
          const next = root.hasAttribute(opts.suspendAttribute);
          if (occluded === next) return;
          occluded = next;
          onVisibilityChange();
        });
        visibilityObserver.observe(root, { attributes: true, attributeFilter: [opts.suspendAttribute] });
      }
      canvas.addEventListener('pointerdown', onPointerDown, { passive: true });
      canvas.addEventListener('pointermove', onPointerMove, { passive: true });
      canvas.addEventListener('pointermove', onCursorMove, { passive: true });
      canvas.addEventListener('pointerleave', onCursorLeave, { passive: true });
      canvas.addEventListener('pointerup', onPointerUp, { passive: true });
      canvas.addEventListener('pointercancel', onPointerCancel, { passive: true });
      canvas.addEventListener('lostpointercapture', onLostPointerCapture);
      canvas.addEventListener('contextmenu', onContextMenu, { passive: false });
      if (typeof document !== 'undefined' && document && typeof document.addEventListener === 'function') {
        document.addEventListener('visibilitychange', onVisibilityChange);
      }
      if (typeof window !== 'undefined' && window && typeof window.addEventListener === 'function') {
        window.addEventListener('resize', onResize);
      }
    }

    function removeListeners() {
      if (!listenersInstalled) return;
      listenersInstalled = false;
      if (visibilityObserver) visibilityObserver.disconnect();
      visibilityObserver = null;
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointermove', onCursorMove);
      canvas.removeEventListener('pointerleave', onCursorLeave);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerCancel);
      canvas.removeEventListener('lostpointercapture', onLostPointerCapture);
      canvas.removeEventListener('contextmenu', onContextMenu);
      if (typeof document !== 'undefined' && document && typeof document.removeEventListener === 'function') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
      if (typeof window !== 'undefined' && window && typeof window.removeEventListener === 'function') {
        window.removeEventListener('resize', onResize);
      }
    }

    function mount() {
      if (destroyed) return api;
      if (!mounted) {
        if (canvas.parentNode !== container) container.appendChild(canvas);
        installListeners();
        mounted = true;
      }
      applyTransform();
      if (mode === 'static') {
        // 静态档 mount 只呈现一帧（没 intent 就 idle #0），绝不排 rAF。
        presentStatic();
        return api;
      }
      if (needsRedraw && current) ensureLoop(true);
      else ensureLoop(false);
      return api;
    }

    function play(intent, onEnded, rate) {
      if (destroyed) return false;
      var input = intent || {};
      var actionName = input.action;
      var action = atlas.actions[actionName];
      if (!action) {
        lastError = '未知动作：' + String(actionName);
        return false;
      }

      // rate 兼容四种写法：play(intent, onEnded, rate) / play(intent, rate) /
      // play(intent, { rate }) / intent.rate。缺省 1；夹 0.1..4，at 语义不变。
      var rateValue = normalizeRate(
        rate !== undefined
          ? rate
          : (typeof onEnded === 'number'
            ? onEnded
            : (onEnded && typeof onEnded === 'object' ? onEnded.rate : input.rate)),
      );
      var endedCallback = typeof onEnded === 'function' ? onEnded : null;

      var atProvided = isFiniteNumber(input.at);
      var at = atProvided ? input.at : now();

      // 宿主会以 10Hz 重推同一份 intent（W1 在动作持续期间把 at 固定为 startedAt）。
      // 同动作 + 同 intent.at：只更新 intent（mood/intensity 等），不重建 candidate、
      // 不重新预取页、不重置 rAF，更不重启动画。
      if (current && current.actionName === actionName && atProvided && current.requestedAt === input.at) {
        current.intent = input;
        if (endedCallback) current.onEnded = endedCallback;
        current.rate = rateValue;   // 同动作允许运行时换速率（下一拍按新 rate 算帧号）
        // 最新意图已经回到当前动作：丢弃已过期的排队切换。
        if (pending) pending = null;
        return true;
      }

      var candidate = {
        actionName: actionName,
        action: action,
        intent: input,
        requestedAt: at, // 识别「同一份 intent」用；延迟切页时不一定等于 startAt
        startAt: at,     // 动画起点；延迟到页就绪那一拍激活时会被 activate 改写
        rate: rateValue, // 播放速率：只缩放 elapsed，不改 at
        pageIds: pageIdsOf(action),
        ended: false,
        onEnded: endedCallback,
        staticIndex: null, // static 档首次呈现时定帧，之后冻结（不推进帧号）
      };

      // 先预取目标页；旧动作不停、不淡出、不清画布。
      // static 且无 2D 时不加载位图：几何即可定帧，省掉必然无法绘制的网络请求。
      pending = candidate;
      if (ctx) candidate.pageIds.forEach(ensurePage);

      if (pagesReadyForStatic(candidate)) {
        // 目标页已就绪：canvas 档严格按 intent.at 起算（见文件头时钟契约）；
        // static 档只把这一帧呈现一次，不排循环。
        activate(candidate, false);
        if (mode === 'static') presentStatic();
        else ensureLoop(false);
      }
      // 未就绪：canvas 档旧动作继续演；static 档等页 settle 回调补那一帧。
      return true;
    }

    /**
     * 设置叠加层（R4.1）：items 元素 { image, x, y, w, h, alpha?, layer? }。
     * 坐标是源逻辑坐标（与 frame.off / bounds.anchor 同一坐标系），绘制时由 canvas 的
     * CSS transform 一起缩放；layer='under' 画在底帧之前（会被宠物遮住），
     * 其余按 'over' 画在底帧之后。同层内按数组顺序；alpha 缺省 1。
     * 非法元素跳过；空数组 / null 清空。叠加层不改变 canvas 尺寸、位置与命中测试。
     */
    function setOverlay(items) {
      if (destroyed) return;
      var next = [];
      if (items === null || items === undefined) {
        // 清空：next 保持空数组
      } else if (!Array.isArray(items)) {
        return;   // 非数组：忽略，别把已有叠加层误清掉
      } else {
        for (var i = 0; i < items.length; i += 1) {
          var item = items[i];
          if (!item || typeof item !== 'object' || !item.image) continue;
          if (!isFiniteNumber(item.x) || !isFiniteNumber(item.y)
            || !isFiniteNumber(item.w) || !isFiniteNumber(item.h)
            || item.w <= 0 || item.h <= 0) continue;
          next.push({
            image: item.image,
            x: item.x,
            y: item.y,
            w: item.w,
            h: item.h,
            alpha: isFiniteNumber(item.alpha) ? clamp01(item.alpha) : 1,
            layer: item.layer === 'under' ? 'under' : 'over',
          });
        }
      }
      overlayItems = next;
      needsRedraw = true;
      if (mode === 'static') { presentStatic(); return; } // 静态帧也要把叠加层补画到底帧上
      ensureLoop(true);   // 静态帧（loop:false 已停）也要重画一次
    }

    function destroy() {
      if (destroyed) return;
      destroyed = true;
      stopLoop();
      removeListeners();
      press = null;
      Object.keys(pages).forEach(function (id) { dropPage(id); });
      pages = Object.create(null);
      current = null;
      pending = null;
      currentIndex = -1;
      overlayItems = [];
      if (canvas.parentNode && typeof canvas.parentNode.removeChild === 'function') {
        canvas.parentNode.removeChild(canvas);
      } else if (typeof container.removeChild === 'function') {
        try { container.removeChild(canvas); } catch (_) { /* 已经不在容器里 */ }
      }
    }

    /**
     * 包围盒只读投影（逻辑像素）。挂载层用它算默认尺寸/位置；返回副本，
     * 避免调用方改到内部绘制几何（anchorLocal 由 computeBounds 固定）。
     */
    function boundsInfo() {
      return {
        w: bounds.w,
        h: bounds.h,
        anchorX: bounds.anchorX,
        anchorY: bounds.anchorY,
        // 源帧坐标系：旧桌宠的 size=420 是「视频宽度」，必须按 640 的源宽缩放（420/640），
        // 而不是按包围盒/360 的高度。位置也按源帧的右缘/上缘算，才能和旧桌宠对齐。
        sourceW: atlas.sourceSize[0],
        sourceH: atlas.sourceSize[1],
        sourceAnchorX: atlas.anchor[0],
        sourceAnchorY: atlas.anchor[1],
      };
    }

    function stats() {
      return {
        // R4.3 降级链：渲染档位与能力必须可观测（本版本没有 'webgl' 档）。
        mode: mode,
        degraded: degraded,
        degradedReason: degradedReason,
        capabilities: { canvas2d: capabilities.canvas2d, webgl: capabilities.webgl },
        framesDrawn: framesDrawn,
        skippedDraws: skippedDraws,
        lastDrawMs: lastDrawMs,
        pages: pageList(),
        lastError: lastError,
        action: current ? current.actionName : null,
        frameIndex: currentIndex,
        overlayCount: overlayItems.length,
        bounds: boundsInfo(),
      };
    }

    /**
     * 点击的 squash/stretch（R69）：由挂载层在 click 命中时调用。
     * 不改 CSS transform，只在 drawFrame 里围绕锚点短暂缩放；静态档不排 rAF，返回 false。
     */
    function squash() {
      if (destroyed || mode === 'static') return false;
      squashing = true;
      squashStart = now();
      needsRedraw = true;
      ensureLoop(true);
      return true;
    }

    var api = {
      mount: mount,
      play: play,
      setOverlay: setOverlay,
      setPose: setPose,
      bounds: boundsInfo,
      hitTest: hitTest,
      squash: squash,
      hasAction: function (name) { return typeof name === 'string' && !!atlas.actions[name]; },
      destroy: destroy,
      stats: stats,
    };

    resizeBuffer();

    return api;
  }

  root.SPG_RUNTIME = {
    version: API_VERSION,
    createRenderer: createRenderer,
    frameAt: frameAt,
    validateAtlas: validateAtlas,
  };
})(typeof globalThis !== 'undefined' ? globalThis : typeof self !== 'undefined' ? self : this);
