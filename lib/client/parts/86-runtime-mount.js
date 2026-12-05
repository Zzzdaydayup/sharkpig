// =====================================================================
// W3b · 客户端挂载接线（86-runtime-mount.js）
//
// 把 W2 的帧图集渲染器（84-runtime.js，globalThis.SPG_RUNTIME.createRenderer）
// 接到 DSH 页面，影子模式：宿主默认关闭，打开后由本组件接管画面。
//
// 契约：
//   GET  API + '/runtime'       关闭 1s 轮询；打开 10Hz（document.hidden 降到 1s）
//   GET  <atlas.base>/atlas.json → SPG_RUNTIME.createRenderer({ container: stage, ... })
//   GET  API + '/pic/<key>.png'  → renderer.setOverlay([foodOverlay])（R4.1，按 key 缓存）
//   POST API + '/runtime/input' { type: 'click' }
//   POST API + '/runtime/input' { type: 'pose', x, y, flip, build }   ← 只用于首次摆位 / dragend
//   POST API + '/menu/action'   { label }（复用旧面板的菜单入口）
//
// 姿态与尺寸权威（ADR-002 / SPEC-C6/C7/C8）：
//   1) 渲染只认快照：setPose({ x, y, scale: snap.pose.scale, flip })；客户端不自己决定 scale。
//   2) 仅当 snap.pose.settled === false 且 renderer.bounds() 就绪时，用 spgMountPlacement
//      算一次右上角 x/y（scale 用 snap.display.scale），POST 一次后本地乐观跟手，等宿主回显；
//      之后不再因为快照摆位。别的时候（除 dragend）客户端不 POST pose。
//   3) drag 只发 dx/dy：在挂载层累积成绝对位移，拖动期间本地 setPose 跟手，
//      dragend 把最终归一化 pose 提交宿主（不带 scale —— 尺寸是服务端配置）。
//   4) build 不匹配（两边都有 id 且不等）：sessionStorage 保证只 location.reload() 一次；
//      已 reload 过仍不等 → console.warn 一次并继续渲染。服务端已保证尺寸单源、姿态写入忽略
//      scale，旧 bundle 也画不错；“不显示”比“显示”更糟（2026-12-05 契约修订）。
//   5) 旧服务端（快照没有 build/display/pose.settled）：按 snap.pose.scale 渲染、跳过 build
//      检查、不做自动摆位（部署顺序不同也不会把宠物藏起来）。
//   6) contextmenu：shadow root 内自建三项菜单，点击复用 POST /menu/action。
//      菜单可被“点外部 / Esc / 再次右键”关闭，不碰 dsh-pet 的 /menu/*。
//
// P4（真实右键/悬停光标）：
//   1) 真实右键走 window capture：composedPath 含我们的 canvas 且 renderer.hitTest
//      命中当前帧时，preventDefault + stopImmediatePropagation 后再 toggleMenu；
//      宿主浮层盖住猪、或 canvas 包围盒的透明边，都不抢宿主右键。
//      为什么必须有这一层：canvas bubble 里打开菜单时注册的 document「点外部关闭」
//      监听会被同一个真实事件冒泡触发，菜单刚开就被关掉（合成事件跨不出 shadow root，
//      所以旧 repro 看不出来）。capture 拦住冒泡后同一次右键只开一次。
//   2) 光标由 84-runtime 的 pointermove + hitTest 切换 pointer/default，移出恢复。
//
// 播放判据：rev 每 100ms 都会变（宿主 tick），所以 play 只认
// `action + '|' + at + '|' + mood`；W1 之后同一个动作的 at 稳定等于 action.startedAt。
// rev 不参与播放，只可能用于调试/去重统计。
//
// 硬边界：
//   1) 不改 dsh-pet 任何文件；只往 document.head 插一条
//      `.dsh-pet-root{display:none!important}`，teardown 时删掉。
//   2) 所有 DOM/网络/渲染异常都在 effect 内吞掉，绝不冒到 React 渲染。
//   3) teardown 幂等：renderer.destroy() / 清 timer / 关菜单 / 删隐藏样式 / 清 stage。
//   4) 页面隐藏时轮询降频到 1s（后台不耗电）；渲染器自己也会停 rAF。
//
// 纯函数（offset / playKey / URL / 间隔 / 摆位 / 拖拽 / 菜单项）挂在
// globalThis.SPG_RUNTIME_MOUNT，供 test/client/runtime-mount.test.mjs 在 vm 里直接测；
// 它们不依赖 DOM/React。
// =====================================================================

/** 宿主 epoch → 本地时钟的偏移：now() = Date.now() + offset。非法值一律 0（等于不桥接）。 */
function spgMountClockOffset(snapshot, localNow) {
  if (!snapshot || typeof snapshot !== 'object') return 0;
  const serverNow = snapshot.serverNow;
  const local = Number(localNow);
  // 只认真正的数字：Number(null) === 0，若放行会把 1970 当成宿主时间。
  if (typeof serverNow !== 'number' || !Number.isFinite(serverNow) || !Number.isFinite(local)) return 0;
  return serverNow - local;
}

/**
 * 播放键：action + '|' + at + '|' + mood。
 *
 * 为什么不能用 rev：宿主每 100ms tick 一次，rev 几乎每拍都变；而 W1 之后同一个
 * 动作的 intent.at 稳定等于 action.startedAt。按 rev 播会把同一段动画 10Hz 重头启动。
 * rev 只在调试/去重统计里有意义，不参与这里。
 *
 * intent 缺失或没有 action 时返回 ''（调用方不播）。
 */
function spgMountPlayKey(intent) {
  if (!intent || typeof intent !== 'object') return '';
  const action = typeof intent.action === 'string' ? intent.action : '';
  if (!action) return '';
  const at = typeof intent.at === 'number' && Number.isFinite(intent.at) ? intent.at : '';
  const mood = typeof intent.mood === 'string' ? intent.mood : '';
  return action + '|' + at + '|' + mood;
}

/** 拼图集 URL：base 去尾部斜杠、name 去头部斜杠，中间补一个 '/'。 */
function spgMountAtlasUrl(base, name) {
  const b = typeof base === 'string' ? base.replace(/\/+$/, '') : '';
  const n = typeof name === 'string' ? name.replace(/^\/+/, '') : '';
  if (!b) return n;
  if (!n) return b;
  return b + '/' + n;
}

/** page.image 可能是相对文件名，也可能是绝对路径/完整 URL：只给相对名补 atlas 前缀。 */
function spgMountImageUrl(base, image) {
  const src = typeof image === 'string' ? image : '';
  if (!src) return src;
  if (src.charAt(0) === '/' || /^[A-Za-z][A-Za-z0-9+.-]*:/.test(src)) return src;
  return spgMountAtlasUrl(base, src);
}

/** 轮询间隔：关闭 1s；打开 10Hz；页面隐藏时一律 1s。 */
function spgMountInterval(enabled, hidden) {
  if (!enabled) return 1000;
  return hidden ? 1000 : 100;
}

// ── build id（T7，SPEC-C8）────────────────────────────────────────────────
/** 同一次页面生命里只允许 reload 一次：sessionStorage 记下自己的 build id。 */
const SPG_BUILD_RELOAD_KEY = 'sharkpig-games.build-reload';

/**
 * 读取构建脚本在 bundle 顶部注入的 `var SPG_BUILD = '<id>'`。
 * parts 单测里没有这份注入（也没必要模拟整包），读不到就返回 ''：
 * 空串表示“本客户端没有自带 build”，build 检查自动跳过（旧产物/旧服务端都能跑）。
 */
function spgMountBuildId() {
  try {
    if (typeof SPG_BUILD === 'string') return SPG_BUILD;
  } catch { /* ignore */ }
  try {
    const injected = globalThis.SPG_BUILD;
    return typeof injected === 'string' ? injected : '';
  } catch {
    return '';
  }
}

/** 新服务端快照里的 display.scale；缺失/非法返回 null（= 旧服务端，不自动摆位）。 */
function spgMountDisplayScale(snap) {
  const display = snap && typeof snap === 'object' ? snap.display : null;
  const scale = display && typeof display === 'object' ? display.scale : null;
  return typeof scale === 'number' && Number.isFinite(scale) && scale > 0 ? scale : null;
}

/** 上次 build 不匹配时记下的客户端 id；sessionStorage 不可用/没记过返回 null。 */
function spgMountReadReloadMark() {
  try {
    if (typeof sessionStorage === 'undefined' || !sessionStorage) return null;
    return sessionStorage.getItem(SPG_BUILD_RELOAD_KEY);
  } catch {
    return null;
  }
}

/** 记下“这个客户端 id 已经尝试过 reload”。写不进去返回 false（不能再刷，防循环）。 */
function spgMountWriteReloadMark(id) {
  try {
    if (typeof sessionStorage === 'undefined' || !sessionStorage) return false;
    sessionStorage.setItem(SPG_BUILD_RELOAD_KEY, id);
    return true;
  } catch {
    return false;
  }
}

/** 尽力刷新页面；不可用时返回 false（调用方降级成 warn + 继续渲染）。 */
function spgMountReloadPage() {
  try {
    if (typeof location !== 'undefined' && location && typeof location.reload === 'function') {
      location.reload();
      return true;
    }
  } catch { /* ignore */ }
  return false;
}

// ── 摆位 / 拖拽 / 菜单（纯函数，测试直接调）──────────────────────────────
/** 旧桌宠的显示尺寸与位置（pet/鲨猪-config.jsonc：size=420，corner=top-right，marginX=24，marginY=100） */
// 旧桌宠的 420 是「视频宽度」：640×360 以 420 宽显示，角色实际约 143×184（不是 328 高）。
// 之前按 420/360 当高度缩放，放大了 1.78 倍，用户看到「巨大一只」。
const SPG_PET_SIZE = 420;
const SPG_SOURCE_WIDTH = 640;
const SPG_SOURCE_HEIGHT = 360;
const SPG_MARGIN_X = 24;
const SPG_MARGIN_Y = 100;
/** 浮点比较容差：宿主默认 pose 是 0.5 / 0.92 / 1，JSON 往返后仍精确，这里只防手写脏值。 */
const SPG_POSE_EPSILON = 0.001;

function spgMountNum(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function spgMountClamp01(value) {
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

/**
 * 宿主 pose 是否仍是 LifeState 默认值 {x:0.5, y:0.92, scale:1}。
 * flip 不参与判定：默认 false，但用户只翻个面不应阻止 P2a 的初始摆位。
 * 非默认（之前拖过/提交过）一律不覆盖。
 *
 * 仅保留为纯函数（测试/诊断用）：运行时已改由快照 `pose.settled` 决定是否摆位，
 * 不再根据“屏幕上的值像不像默认 pose”反推意图（ADR-002 §2.2）。
 */
function spgMountIsDefaultPose(pose) {
  if (!pose || typeof pose !== 'object') return false;
  return Math.abs(spgMountNum(pose.x, NaN) - 0.5) <= SPG_POSE_EPSILON
    && Math.abs(spgMountNum(pose.y, NaN) - 0.92) <= SPG_POSE_EPSILON
    && Math.abs(spgMountNum(pose.scale, NaN) - 1) <= SPG_POSE_EPSILON;
}

/**
 * 旧桌宠右上角摆位 → 归一化 pose。
 *   scale = 420 / 640 = 0.65625（旧桌宠 size=420 是视频宽度）；x 让源帧右缘离右边 24px、上缘离顶部 100px。
 * 锚点用 atlas 的源坐标 anchor（318.58/337）和源帧 640×360；不拿包围盒中心/底边当边缘。
 * 第三个参数 scale 可选：挂载层传快照的 display.scale，保证换了宠物宽度后 x/y 仍按同一比例对齐
 * （旧调用不传时退回 420/640，纯函数行为不变）。
 * viewport / bounds 缺失或非正数时返回 null（调用方下一拍重试，不写坏值）。
 */
function spgMountPlacement(bounds, viewport, displayScale) {
  const b = bounds && typeof bounds === 'object' ? bounds : null;
  const vp = viewport && typeof viewport === 'object' ? viewport : null;
  if (!b || !vp) return null;
  const vw = spgMountNum(vp.w, 0);
  const vh = spgMountNum(vp.h, 0);
  const w = spgMountNum(b.w, 0);
  const h = spgMountNum(b.h, 0);
  if (!(vw > 0) || !(vh > 0) || !(w > 0) || !(h > 0)) return null;
  const srcW = spgMountNum(b.sourceW, SPG_SOURCE_WIDTH);
  const srcH = spgMountNum(b.sourceH, SPG_SOURCE_HEIGHT);
  const srcAnchorX = spgMountNum(b.sourceAnchorX, b.anchorX);
  const srcAnchorY = spgMountNum(b.sourceAnchorY, b.anchorY);
  const fallbackScale = SPG_PET_SIZE / (srcW > 0 ? srcW : SPG_SOURCE_WIDTH);
  const scale = typeof displayScale === 'number' && Number.isFinite(displayScale) && displayScale > 0
    ? displayScale
    : fallbackScale;
  // 旧桌宠按源帧（640×360）摆放：视频右缘 vw-24、上缘 100；锚点在源帧里的位置决定角色落点。
  const x = (vw - SPG_MARGIN_X - (srcW - srcAnchorX) * scale) / vw;
  const y = (SPG_MARGIN_Y + srcAnchorY * scale) / vh;
  return {
    x: spgMountClamp01(x),
    y: spgMountClamp01(y),
    scale,
    flip: false,
  };
}

/**
 * 拖拽：basePose 是按下时的归一化 pose，dx/dy 是相对按下点的累计 client 位移。
 * 锚点的绝对位置 = (x*vw, y*vh)，加位移后再归一化并夹到 0..1。
 * viewport 缺失/非正数时返回 null（这一帧不跟手，不写坏值）。
 */
function spgMountPoseFromDelta(basePose, dx, dy, viewport) {
  const base = basePose && typeof basePose === 'object' ? basePose : {};
  const vp = viewport && typeof viewport === 'object' ? viewport : null;
  if (!vp) return null;
  const vw = spgMountNum(vp.w, 0);
  const vh = spgMountNum(vp.h, 0);
  if (!(vw > 0) || !(vh > 0)) return null;
  return {
    x: spgMountClamp01(spgMountNum(base.x, 0.5) + spgMountNum(dx, 0) / vw),
    y: spgMountClamp01(spgMountNum(base.y, 0.92) + spgMountNum(dy, 0) / vh),
    scale: spgMountNum(base.scale, 1),
    flip: base.flip === true || base.flip === -1,
  };
}

/** 三项菜单的 label（顺序固定；勿扰项跟随当前 dnd）。与 lib/index.js 的 handleLabel 对齐。 */
function spgMountMenuItems(dnd) {
  return [
    '🍅 番茄钟',
    '🐷 猪猪食堂',
    dnd ? '🔕 勿扰：开' : '🔔 勿扰：关',
  ];
}

/**
 * 视口尺寸：优先 documentElement 的 client 尺寸（= 布局视口，和渲染器 stage 的
 * clientWidth/Height 同口径，不含滚动条），退回 window.inner 尺寸。
 * 混用两者会让有滚动条的页面在 pose 换算时偏 ~15px。
 */
function spgMountViewport() {
  let w = 0;
  let h = 0;
  try {
    if (typeof document !== 'undefined' && document && document.documentElement) {
      w = Number(document.documentElement.clientWidth) || 0;
      h = Number(document.documentElement.clientHeight) || 0;
    }
  } catch { /* ignore */ }
  try {
    if ((!w || !h) && typeof window !== 'undefined' && window) {
      w = w || Number(window.innerWidth) || 0;
      h = h || Number(window.innerHeight) || 0;
    }
  } catch { /* ignore */ }
  return { w, h };
}

/** 宿主 pose → 挂载层内部形状（boolean flip）；非法返回 null（沿用上一帧姿态）。 */
function spgMountNormalizePose(pose) {
  if (!pose || typeof pose !== 'object') return null;
  if (typeof pose.x !== 'number' || !Number.isFinite(pose.x)) return null;
  if (typeof pose.y !== 'number' || !Number.isFinite(pose.y)) return null;
  if (typeof pose.scale !== 'number' || !Number.isFinite(pose.scale) || pose.scale <= 0) return null;
  return {
    x: spgMountClamp01(pose.x),
    y: spgMountClamp01(pose.y),
    scale: pose.scale,
    flip: pose.flip === true || pose.flip === -1,
  };
}

/** 两个 pose 是否几乎相同（用于判断宿主是否已经回显我们提交的位置）。 */
function spgMountSamePose(a, b) {
  if (!a || !b) return false;
  return Math.abs(a.x - b.x) <= SPG_POSE_EPSILON
    && Math.abs(a.y - b.y) <= SPG_POSE_EPSILON
    && Math.abs(a.scale - b.scale) <= SPG_POSE_EPSILON
    && a.flip === b.flip;
}

/**
 * 页图加载：fetch → blob → createImageBitmap。
 * 与 84-runtime.js 的默认实现保持一致；这里显式传入，是为了先把相对文件名
 * 解析成 `<atlas.base>/<page.image>`（渲染器只拿到 page.image，不知道 base）。
 */
function spgMountLoadImage(url) {
  if (typeof fetch !== 'function') {
    return Promise.reject(new Error('fetch 不可用，无法加载 ' + url));
  }
  return fetch(url).then((response) => {
    if (!response || !response.ok) throw new Error('HTTP ' + (response && response.status) + '：' + url);
    return response.blob();
  }).then((blob) => {
    if (typeof createImageBitmap === 'function') return createImageBitmap(blob);
    return new Promise((resolve, reject) => {
      try {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('图片解码失败：' + url));
        image.src = URL.createObjectURL(blob);
      } catch (err) {
        reject(err);
      }
    });
  });
}

// ── R4.1 食物叠层 ─────────────────────────────────────────────────────────
/**
 * 食物图 URL：与 routes 的 `/pic/<key>.png` 对齐；key 为空返回空串。
 * base 缺省取 bundle 注入的 API 常量（纯片段单测里没有它，可显式传）。
 */
function spgMountFoodUrl(key, base) {
  const k = typeof key === 'string' ? key : '';
  if (!k) return '';
  const root = typeof base === 'string' ? base : (typeof API === 'string' ? API : '');
  return root + '/pic/' + encodeURIComponent(k) + '.png';
}

/**
 * 食物叠层几何（纯函数，T42）。
 * 契约：中心 x = bounds.anchorX，y = bounds.anchorY - bounds.h * 0.55；
 * 长边 = bounds.w * 0.30，保持图片原始宽高比（短边按比例缩）；alpha 固定 1。
 * 坐标是渲染器的源逻辑坐标（与 frame.off 同一坐标系），绘制前会经过 CSS transform。
 * bounds / 图片尺寸缺失时返回 null（调用方下一拍重试，不写坏值）。
 * key 只用于调用方/测试标识，不参与几何计算。
 */
function spgMountFoodOverlay(bounds, img, key) {
  const b = bounds && typeof bounds === 'object' ? bounds : null;
  if (!b) return null;
  const w = spgMountNum(b.w, 0);
  const h = spgMountNum(b.h, 0);
  const anchorX = spgMountNum(b.anchorX, NaN);
  const anchorY = spgMountNum(b.anchorY, NaN);
  if (!(w > 0) || !(h > 0) || !Number.isFinite(anchorX) || !Number.isFinite(anchorY)) return null;

  // ImageBitmap 用 width/height；未解码的 <img> 可能只有 naturalWidth/naturalHeight。
  let iw = spgMountNum(img && img.width, 0);
  let ih = spgMountNum(img && img.height, 0);
  if (!(iw > 0) || !(ih > 0)) {
    iw = spgMountNum(img && img.naturalWidth, 0);
    ih = spgMountNum(img && img.naturalHeight, 0);
  }
  if (!(iw > 0) || !(ih > 0)) return null;

  const side = w * 0.30;
  let ow;
  let oh;
  if (iw >= ih) {
    ow = side;
    oh = side * (ih / iw);
  } else {
    oh = side;
    ow = side * (iw / ih);
  }
  return {
    image: img,
    x: anchorX - ow / 2,
    y: (anchorY - h * 0.55) - oh / 2,
    w: ow,
    h: oh,
    alpha: 1,
  };
}

/** 输入上报：type 字符串或完整 payload（pose 带 x/y/flip/build，不带 scale）。失败静默。 */
function spgMountPostInput(payload) {
  const body = typeof payload === 'string' ? { type: payload } : payload;
  if (!body || typeof body.type !== 'string') return;
  try {
    fetch(API + '/runtime/input', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }).catch(() => { /* 输入上报失败不影响画面 */ });
  } catch { /* fetch 同步抛错也不能影响渲染 */ }
}

/** 菜单点击：复用旧面板的 /menu/action；不调用 dsh-pet 的 /menu/*。失败静默。 */
function spgMountPostMenu(label) {
  if (typeof label !== 'string' || !label) return;
  try {
    fetch(API + '/menu/action', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ label }),
    }).catch(() => { /* 菜单动作失败不影响画面 */ });
  } catch { /* ignore */ }
}

try {
  globalThis.SPG_RUNTIME_MOUNT = {
    version: 'r1-1',
    clockOffset: spgMountClockOffset,
    playKey: spgMountPlayKey,
    atlasUrl: spgMountAtlasUrl,
    imageUrl: spgMountImageUrl,
    interval: spgMountInterval,
    buildId: spgMountBuildId,
    displayScale: spgMountDisplayScale,
    isDefaultPose: spgMountIsDefaultPose,
    placement: spgMountPlacement,
    poseFromDelta: spgMountPoseFromDelta,
    menuItems: spgMountMenuItems,
    viewport: spgMountViewport,
    normalizePose: spgMountNormalizePose,
    foodUrl: spgMountFoodUrl,
    foodOverlay: spgMountFoodOverlay,
  };
} catch { /* ignore */ }

/** 旧产物缺失 SPG_RUNTIME 时只 warn 一次（StrictMode 会重跑 effect）。 */
let spgRuntimeMissingWarned = false;

/**
 * 运行时挂载组件。
 *
 * 根 div：position:fixed; inset:0; pointer-events:none; aria-hidden=true。
 * 影子 DOM：attachShadow({mode:'open'})+ 一个 absolute inset:0 的 stage，
 * 渲染器把 canvas 追加到 stage；Canvas 自己 pointer-events:auto（由 84-runtime 负责），
 * 所以根 div 不拦截页面点击，但宠物身体可点。
 * 右键菜单也挂在 shadow root（stage 之后、z-index 极高、pointer-events:auto），
 * 因此不会被 canvas 的 pointer-events:auto 挡住。
 */
function RuntimeMount() {
  const rootRef = React.useRef(null);

  React.useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof document === 'undefined') return undefined;

    let stopped = false;       // effect 已卸载
    let timer = 0;             // 下一次轮询
    let generation = 0;        // teardown 后让在途 atlas 请求失效
    let renderer = null;       // SPG_RUNTIME 渲染器句柄
    let stage = null;          // 影子 DOM 里的舞台
    let atlas = null;          // 缓存图集（关闭后重开不用重新下载）
    let atlasVersion;          // 缓存对应的 snapshot.atlas.version
    let atlasLoading = false;
    let nextAtlasAt = 0;       // 图集失败后的 5s 退避
    let nextCreateAt = 0;      // createRenderer 失败后的 5s 退避
    let atlasWarned = false;
    let createWarned = false;
    let lastPlayKey = '';      // 上一次 play 的 action|at|mood（rev 不参与）
    let latest = null;         // 最近一次 enabled 快照（atlas 异步就绪后补播）
    let wasEnabled = false;
    let atlasBase = '';
    let offset = 0;            // 宿主 epoch 与本地 Date.now() 的差

    // ── R4.1 食物叠层：图片缓存 / 在途加载 / 失败退避 ─────────────────────
    const foodImages = Object.create(null);   // key -> 已解码图片（不重复下载）
    const foodRetryAt = Object.create(null);  // key -> 失败后的最早重试时刻（5s 退避）
    let foodOverlayKey = '';                  // 当前已经画到渲染器上的 key
    let foodLoadingKey = '';                  // 正在加载的 key

    // ── 本地姿态 / 拖拽 / 菜单状态 ───────────────────────────────────────
    let currentPose = { x: 0.5, y: 0.92, scale: 1, flip: false };
    let placementDone = false;        // settled=false 的一次性摆位已经提交过了
    let optimistic = null;            // 已提交但宿主还没回显的 pose；期间不被旧快照顶回去
    let optimisticUntil = 0;
    let dragState = null;             // { dx, dy, base }
    let menu = null;                  // { el }
    let menuStyle = null;
    let menuDnd = false;
    let windowContextInstalled = false; // window capture 右键是否已装
    let buildReloadTried = false;     // 本 effect 内已尝试过 reload（防同一页面反复刷）
    let buildWarned = false;          // build 不匹配只 warn 一次

    const warn = (message, err) => {
      try { console.warn('[sharkpig-games] ' + message, err || ''); } catch { /* ignore */ }
    };

    // 旧客户端产物（没有 84-runtime.js）不可能渲染：warn 一次后不再轮询。
    const RT = (() => { try { return globalThis.SPG_RUNTIME; } catch { return null; } })();
    if (!RT || typeof RT.createRenderer !== 'function') {
      if (!spgRuntimeMissingWarned) {
        spgRuntimeMissingWarned = true;
        warn('SPG_RUNTIME 不存在（旧客户端产物？），运行时挂载已跳过');
      }
      return undefined;
    }

    // StrictMode 会先 cleanup 再重跑 effect：复用已有 shadow/stage，避免二次 attachShadow 抛错。
    let shadow = null;
    try { shadow = root.shadowRoot; } catch { shadow = null; }
    if (!shadow) {
      try { shadow = root.attachShadow({ mode: 'open' }); } catch (err) {
        warn('attachShadow 失败，运行时挂载已跳过', err);
        return undefined;
      }
    }
    if (!shadow) return undefined;

    try { stage = shadow.querySelector('[data-spg-stage]'); } catch { stage = null; }
    if (!stage) {
      try {
        stage = document.createElement('div');
        stage.setAttribute('data-spg-stage', '');
        stage.style.position = 'absolute';
        stage.style.inset = '0';
        shadow.appendChild(stage);
      } catch (err) {
        warn('创建 stage 失败，运行时挂载已跳过', err);
        return undefined;
      }
    }

    // window capture 只装一次；handler 在 renderer 就绪前是空操作。
    installWindowContext();

    /** 页面是否隐藏：document.hidden 优先，旧浏览器退回 visibilityState。 */
    function pageHidden() {
      try {
        return !!(document && (document.hidden === true || document.visibilityState === 'hidden'));
      } catch { return false; }
    }

    /** 隐藏 dsh-pet：只加一条 style，不碰它的任何文件。 */
    function installHiddenStyle() {
      try {
        const head = document.head || document.documentElement;
        if (!head) return;
        if (document.getElementById && document.getElementById('spg-runtime-hidden')) return;
        const el = document.createElement('style');
        el.id = 'spg-runtime-hidden';
        el.textContent = '.dsh-pet-root{display:none!important}';
        head.appendChild(el);
      } catch { /* 隐藏失败也不影响画面 */ }
    }

    function removeHiddenStyle() {
      try {
        const el = document.getElementById ? document.getElementById('spg-runtime-hidden') : null;
        if (el && el.parentNode) el.parentNode.removeChild(el);
      } catch { /* ignore */ }
    }

    function clearStage() {
      try {
        while (stage.firstChild) stage.removeChild(stage.firstChild);
      } catch {
        try { stage.textContent = ''; } catch { /* ignore */ }
      }
    }

    // ── 右键菜单（shadow root 内自建，DOM 只用原生 API）──────────────────
    function ensureMenuStyle() {
      if (menuStyle && menuStyle.parentNode) return menuStyle;
      try { menuStyle = shadow.querySelector('[data-spg-menu-style]'); } catch { menuStyle = null; }
      if (menuStyle) return menuStyle;
      try {
        menuStyle = document.createElement('style');
        menuStyle.setAttribute('data-spg-menu-style', '');
        // shadow 内样式天然隔离；不用 :host，避免影响挂载根以外的东西。
        menuStyle.textContent = [
          '[data-spg-menu]{position:fixed;z-index:2147483000;pointer-events:auto;',
          'min-width:168px;padding:6px;border-radius:12px;',
          'background:rgba(43,32,24,.96);border:1px solid rgba(255,255,255,.18);',
          'box-shadow:0 10px 28px rgba(0,0,0,.38);color:#fff;',
          'font:13px/1.2 "Microsoft YaHei UI","PingFang SC",sans-serif;user-select:none;}',
          '[data-spg-menu] button{display:block;width:100%;margin:0;padding:8px 10px;',
          'border:0;border-radius:8px;background:transparent;color:inherit;',
          'font:inherit;text-align:left;cursor:pointer;white-space:nowrap;}',
          '[data-spg-menu] button:hover{background:rgba(255,255,255,.14);}',
        ].join('');
        shadow.appendChild(menuStyle);
      } catch {
        menuStyle = null;
      }
      return menuStyle;
    }

    function nodeInside(node, ancestor) {
      while (node) {
        if (node === ancestor) return true;
        node = node.parentNode;
      }
      return false;
    }

    /** stage 里的 canvas（渲染器创建后才有；用于确认右键真的落在宠物画布上）。 */
    function petCanvas() {
      try {
        if (stage && typeof stage.querySelector === 'function') return stage.querySelector('canvas');
      } catch { /* ignore */ }
      return null;
    }

    /**
     * 右键是否真的落在猪身上。
     *
     * 两道门：
     *   1) composedPath 必须包含我们的 canvas —— 防止 DSH 面板/浮层压在猪身上时，
     *      坐标虽然落在猪的矩形里、但事件目标是宿主元素，却被我们抢走右键。
     *      拿不到 composedPath 时退回纯坐标判定（老浏览器/测试桩）。
     *   2) renderer.hitTest 命中当前帧 —— canvas 是并集包围盒，透明边不算猪身。
     */
    function eventInPet(evt) {
      if (!renderer || typeof renderer.hitTest !== 'function' || !evt) return false;
      const canvas = petCanvas();
      if (canvas) {
        let path = null;
        try { path = typeof evt.composedPath === 'function' ? evt.composedPath() : null; } catch { path = null; }
        if (path && path.length) {
          let onCanvas = false;
          for (let i = 0; i < path.length; i += 1) {
            if (path[i] === canvas) { onCanvas = true; break; }
          }
          if (!onCanvas) return false;
        }
      }
      try {
        return renderer.hitTest(evt.clientX, evt.clientY) === true;
      } catch {
        return false;
      }
    }

    function eventInsideMenu(evt) {
      if (!menu || !evt) return false;
      try {
        if (typeof evt.composedPath === 'function') {
          const path = evt.composedPath();
          for (let i = 0; i < path.length; i += 1) {
            if (path[i] === menu.el) return true;
          }
        }
      } catch { /* composedPath 不可用就退回 target */ }
      return nodeInside(evt.target, menu.el);
    }

    function applyMenuDndLabel() {
      if (!menu) return;
      const label = spgMountMenuItems(menuDnd)[2];
      let item = null;
      try { item = menu.el.querySelector('[data-spg-menu-item="dnd"]'); } catch { item = null; }
      if (!item) return;
      item.textContent = label;
      item.setAttribute('data-spg-label', label);
    }

    /** 打开菜单时先读当前 dnd；失败就沿用上一次（label 只影响文案，服务端按「勿扰」关键字切换）。 */
    function refreshMenuDnd() {
      try {
        fetch(API + '/state', { cache: 'no-store' }).then((response) => {
          if (!response || !response.ok) throw new Error('HTTP ' + (response && response.status));
          return response.json();
        }).then((snap) => {
          if (stopped || !menu) return;
          menuDnd = !!(snap && snap.settings && snap.settings.dnd);
          applyMenuDndLabel();
        }).catch(() => { /* 读不到就沿用旧文案 */ });
      } catch { /* ignore */ }
    }

    function positionMenu(el, clientX, clientY) {
      const vp = spgMountViewport();
      const pad = 8;
      // 粗估菜单尺寸，避免贴边时出屏；真实尺寸由浏览器排版决定（纯视觉，不参与状态）。
      const estW = 190;
      const estH = 140;
      let x = spgMountNum(clientX, pad);
      let y = spgMountNum(clientY, pad);
      if (vp.w > 0) x = Math.max(pad, Math.min(x, vp.w - estW - pad));
      if (vp.h > 0) y = Math.max(pad, Math.min(y, vp.h - estH - pad));
      el.style.left = x + 'px';
      el.style.top = y + 'px';
    }

    function stopMenuEvent(evt) {
      if (!evt) return;
      try { evt.stopPropagation(); } catch { /* ignore */ }
    }

    function findMenuItem(node) {
      if (!menu) return null;
      let cur = node;
      while (cur && cur !== menu.el) {
        if (cur.getAttribute && cur.getAttribute('data-spg-label')) return cur;
        cur = cur.parentNode;
      }
      return null;
    }

    function onMenuClick(evt) {
      const item = findMenuItem(evt && evt.target);
      if (!item) return;
      try { evt.preventDefault(); } catch { /* ignore */ }
      try { evt.stopPropagation(); } catch { /* ignore */ }
      const label = item.getAttribute('data-spg-label') || '';
      if (!label) { closeMenu(); return; }
      // 先关菜单再发请求：面板由现有客户端逻辑（/state.openPanel）打开，这里不复制。
      if (label.indexOf('勿扰') >= 0) menuDnd = !menuDnd;
      closeMenu();
      spgMountPostMenu(label);
    }

    function onMenuDocumentPointerDown(evt) {
      if (!eventInsideMenu(evt)) closeMenu();
    }

    function onMenuDocumentContextMenu(evt) {
      if (!eventInsideMenu(evt)) closeMenu();
    }

    /**
     * 菜单自己收到右键 = 「再次右键」。
     * 菜单就开在右键落点上，第二次右键的 target 往往是菜单按钮而不是 canvas；
     * 这一层必须主动关，否则“再次右键关闭”只在合成事件里成立。
     */
    function onMenuContextMenu(evt) {
      try { if (evt && typeof evt.preventDefault === 'function') evt.preventDefault(); } catch { /* ignore */ }
      try { if (evt && typeof evt.stopPropagation === 'function') evt.stopPropagation(); } catch { /* ignore */ }
      closeMenu();
    }

    function onMenuDocumentKeyDown(evt) {
      if (evt && (evt.key === 'Escape' || evt.key === 'Esc')) closeMenu();
    }

    function closeMenu() {
      if (!menu) return;
      const el = menu.el;
      menu = null;
      try {
        if (document && typeof document.removeEventListener === 'function') {
          document.removeEventListener('pointerdown', onMenuDocumentPointerDown);
          document.removeEventListener('contextmenu', onMenuDocumentContextMenu);
          document.removeEventListener('keydown', onMenuDocumentKeyDown);
        }
      } catch { /* ignore */ }
      try {
        if (el && el.parentNode) el.parentNode.removeChild(el);
      } catch { /* ignore */ }
    }

    function openMenu(clientX, clientY) {
      ensureMenuStyle();
      let el = null;
      try {
        el = document.createElement('div');
        el.setAttribute('data-spg-menu', '');
        el.setAttribute('role', 'menu');
        const labels = spgMountMenuItems(menuDnd);
        labels.forEach((label, index) => {
          const item = document.createElement('button');
          item.setAttribute('type', 'button');
          item.setAttribute('data-spg-menu-item', index === 2 ? 'dnd' : 'item-' + index);
          item.setAttribute('data-spg-label', label);
          item.setAttribute('role', 'menuitem');
          item.textContent = label;
          el.appendChild(item);
        });
        shadow.appendChild(el);
      } catch {
        return;
      }
      menu = { el };
      positionMenu(el, clientX, clientY);
      try {
        el.addEventListener('pointerdown', stopMenuEvent);
        el.addEventListener('contextmenu', onMenuContextMenu);
        el.addEventListener('click', onMenuClick);
        document.addEventListener('pointerdown', onMenuDocumentPointerDown);
        document.addEventListener('contextmenu', onMenuDocumentContextMenu);
        document.addEventListener('keydown', onMenuDocumentKeyDown);
      } catch { /* 监听失败时菜单仍可见，至少能点 */ }
      refreshMenuDnd();
    }

    /** 再次右键关闭；已开着时不在新位置重开（PM 要求「再次右键」= 关闭）。 */
    function toggleMenu(clientX, clientY) {
      if (menu) { closeMenu(); return; }
      openMenu(clientX, clientY);
    }

    // ── window capture 右键（P4）：真实 contextmenu 的入口 ────────────────
    //
    // 背景（真 Chromium 实测）：canvas 自己的 bubble contextmenu 能拿到真实右键，
    // 但 openMenu 在 canvas 处理期间往 document 注册的「点外部关闭」监听，
    // 会在同一个事件冒泡到 document 时立刻把刚开的菜单关掉 —— 合成事件
    // （composed:false，跨不出 shadow root）不会走这条路径，所以老 repro 看起来是好的。
    // 修法：在 window capture 阶段先判定「右键确实在猪身上」，然后
    // preventDefault + stopImmediatePropagation，再打开菜单。事件不会再冒泡到
    // 刚注册的 document 关闭监听，也不会到 canvas 的 bubble 监听（同一次右键只开一次）。
    //
    // 为什么是 window capture 而不是 document：DSH 的全局菜单关闭逻辑挂在 document
    // bubble（`document.addEventListener('contextmenu', ...)`），window capture 比它早；
    // 即使宿主以后改成 document capture，window 也仍在它前面。实测没有更早的
    // window capture 拦截者，所以不需要再往 host 元素上补一层。
    function onWindowContextMenu(evt) {
      if (stopped || !eventInPet(evt)) return;
      try { evt.preventDefault(); } catch { /* ignore */ }
      try {
        evt.stopImmediatePropagation();
      } catch {
        try { evt.stopPropagation(); } catch { /* ignore */ }
      }
      toggleMenu(spgMountNum(evt.clientX, 0), spgMountNum(evt.clientY, 0));
    }

    function installWindowContext() {
      if (windowContextInstalled) return;
      try {
        if (typeof window !== 'undefined' && window && typeof window.addEventListener === 'function') {
          window.addEventListener('contextmenu', onWindowContextMenu, true);
          windowContextInstalled = true;
        }
      } catch { /* 监听装不上时 canvas bubble 仍可兜底 */ }
    }

    function removeWindowContext() {
      if (!windowContextInstalled) return;
      windowContextInstalled = false;
      try {
        if (typeof window !== 'undefined' && window && typeof window.removeEventListener === 'function') {
          window.removeEventListener('contextmenu', onWindowContextMenu, true);
        }
      } catch { /* ignore */ }
    }

    // ── 姿态：一次性摆位 / 拖拽 / 宿主回显 ───────────────────────────────
    /**
     * settled === false 时的唯一一次右上角摆位。
     * x/y 仍用 spgMountPlacement（旧桌宠 size=420 / margin 24,100 的对齐），
     * scale 必须用快照的 display.scale —— 尺寸只有服务端一个来源，客户端不重算。
     * bounds/视口没就绪时返回 false，调用方下一拍再试（不写脏值，也不提前置位）。
     */
    function applyPlacement(hostPose, displayScale) {
      if (!renderer || placementDone || dragState) return false;
      let b = null;
      try { if (typeof renderer.bounds === 'function') b = renderer.bounds(); } catch { b = null; }
      const placed = spgMountPlacement(b, spgMountViewport(), displayScale);
      if (!placed) return false;
      placementDone = true;
      const target = { x: placed.x, y: placed.y, scale: displayScale, flip: hostPose.flip };
      currentPose = target;
      // 宿主是唯一写者：本地只做乐观跟手，位置 POST 过去；等它回显后清掉。
      optimistic = target;
      optimisticUntil = Date.now() + 1500;
      try { renderer.setPose(target); } catch { /* 下一拍快照还会再同步 */ }
      spgMountPostInput({
        type: 'pose', x: target.x, y: target.y, flip: target.flip, build: spgMountBuildId(),
      });
      return true;
    }

    /**
     * 把一份快照的 pose 同步到渲染器（客户端只按快照渲染）。
     * - scale 一律取 snap.pose.scale，客户端不自己决定尺寸。
     * - 只有新服务端声明 settled === false 时才摆一次；旧快照（undefined）永远不摆。
     * - 拖拽中：本地跟手优先，忽略宿主旧快照（ADR-001 §4 输入模式）。
     * - 刚提交 pose 未回显：不要被 100ms 前的旧快照顶回去；1.5s 后放弃等待。
     */
    function syncPose(snap) {
      if (!renderer || dragState) return;
      const hostPose = spgMountNormalizePose(snap && snap.pose);
      if (!hostPose) return;   // 快照坏了：保持上一帧，不写坏值

      const settled = snap && snap.pose ? snap.pose.settled : undefined;
      if (!placementDone && settled === false) {
        const displayScale = spgMountDisplayScale(snap);
        if (displayScale != null) {
          // 新服务端：只摆一次；bounds 未就绪就等下一拍，期间不渲染旧的 1× 位置。
          applyPlacement(hostPose, displayScale);
          return;
        }
        // 有 settled 但没有 display（半新半旧）：按旧快照处理，不摆位。
      }

      if (optimistic) {
        if (spgMountSamePose(hostPose, optimistic)) optimistic = null;
        else if (Date.now() >= optimisticUntil) optimistic = null;
      }
      if (optimistic) return;

      currentPose = {
        x: hostPose.x,
        y: hostPose.y,
        scale: hostPose.scale,
        flip: hostPose.flip,
      };
      try { renderer.setPose(currentPose); } catch { /* pose 坏了就沿用上一帧姿态 */ }
    }

    // ── R4.1 食物叠层：快照 → /pic/<key>.png → renderer.setOverlay ─────────
    /** 把已解码的食物图按当前 bounds 画上去；key 只用于去重/诊断。 */
    function applyFoodOverlay(key, img) {
      if (!renderer || typeof renderer.setOverlay !== 'function') return false;
      let b = null;
      try { if (typeof renderer.bounds === 'function') b = renderer.bounds(); } catch { b = null; }
      const item = spgMountFoodOverlay(b, img, key);
      if (!item) return false;   // bounds 还没就绪：下一拍再试
      try { renderer.setOverlay([item]); } catch { return false; }
      foodOverlayKey = key;
      return true;
    }

    /** 清空渲染器叠加层（快照 overlay=null / teardown）。 */
    function clearFoodOverlay() {
      foodOverlayKey = '';
      if (renderer && typeof renderer.setOverlay === 'function') {
        try { renderer.setOverlay(null); } catch { /* 下一拍快照还会再清 */ }
      }
    }

    /**
     * 快照 overlay → 渲染器叠加层。
     * - 同一 key 的 10Hz 快照只 setOverlay 一次；图片按 key 缓存，不重复下载。
     * - 加载失败静默，按 key 退避 5s（绝不每 100ms 重试）。
     * - 快照 overlay 变 null 立刻清空，不等在途图片。
     */
    function syncFoodOverlay(snap) {
      // 旧 84-runtime 产物没有 setOverlay：直接跳过，不影响其余渲染。
      if (!renderer || typeof renderer.setOverlay !== 'function') return;
      const ov = snap && snap.overlay && typeof snap.overlay === 'object' ? snap.overlay : null;
      if (!ov || ov.kind !== 'food' || typeof ov.key !== 'string' || !ov.key) {
        if (foodOverlayKey) clearFoodOverlay();
        return;
      }
      const key = ov.key;
      if (foodOverlayKey === key) return;   // 已画上：重复快照不再 setOverlay
      const cached = foodImages[key];
      if (cached) {
        applyFoodOverlay(key, cached);
        return;
      }
      if (foodLoadingKey === key) return;
      const nowMs = Date.now();
      if ((foodRetryAt[key] || 0) > nowMs) return;   // 失败退避期内不重试

      const url = spgMountFoodUrl(key, API);
      if (!url) return;
      const gen = generation;
      foodLoadingKey = key;
      spgMountLoadImage(url).then((img) => {
        if (stopped || gen !== generation) return;
        if (foodLoadingKey === key) foodLoadingKey = '';
        if (!img) {
          foodRetryAt[key] = Date.now() + 5000;
          return;
        }
        foodImages[key] = img;
        // 加载期间快照可能已经切走/过期：只画「当前仍想要」的那张，避免过期竞态。
        if (latest && latest.overlay && latest.overlay.key === key) applyFoodOverlay(key, img);
      }).catch(() => {
        if (stopped || gen !== generation) return;
        if (foodLoadingKey === key) foodLoadingKey = '';
        foodRetryAt[key] = Date.now() + 5000;   // 静默失败，5s 内不再重试同一张
      });
    }

    function handleInput(event) {
      if (stopped || !event || typeof event !== 'object') return;
      try {
        if (event.type === 'click') { spgMountPostInput('click'); return; }
        if (event.type === 'contextmenu') { toggleMenu(event.x, event.y); return; }
        if (event.type === 'drag') { onDrag(event); return; }
        if (event.type === 'dragend') { onDragEnd(); return; }
      } catch { /* 输入处理异常不能冒到渲染 */ }
    }

    /** 渲染器只发增量 dx/dy：挂载层累积成绝对 client 位移，再换算成归一化 pose。 */
    function onDrag(event) {
      const vp = spgMountViewport();
      if (!(vp.w > 0) || !(vp.h > 0)) return;
      if (!dragState) {
        // 拖拽开始：从当前本地姿态起算（可能是刚摆好还没回显的位置）。
        dragState = { dx: 0, dy: 0, base: { ...currentPose } };
      }
      dragState.dx += spgMountNum(event.dx, 0);
      dragState.dy += spgMountNum(event.dy, 0);
      const next = spgMountPoseFromDelta(dragState.base, dragState.dx, dragState.dy, vp);
      if (!next) return;
      currentPose = next;
      try { renderer.setPose(next); } catch { /* ignore */ }
    }

    /**
     * dragend：唯一允许的“客户端主动写位置”。
     * 提交 {type:'pose', x, y, flip, build}，**不带 scale**：尺寸是服务端配置（ADR-002 §2.1）。
     * 等回显期间不被旧快照顶回。
     */
    function onDragEnd() {
      if (!dragState) return;
      const finalPose = { ...currentPose };
      dragState = null;
      optimistic = finalPose;
      optimisticUntil = Date.now() + 1500;
      try { if (renderer) renderer.setPose(finalPose); } catch { /* ignore */ }
      spgMountPostInput({
        type: 'pose',
        x: finalPose.x,
        y: finalPose.y,
        flip: finalPose.flip === true,
        build: spgMountBuildId(),
      });
    }

    /** 关闭/卸载共用：销毁渲染器、关菜单、清画面状态、恢复 dsh-pet。 */
    function teardown() {
      generation += 1;
      closeMenu();
      dragState = null;
      optimistic = null;
      optimisticUntil = 0;
      placementDone = false;
      currentPose = { x: 0.5, y: 0.92, scale: 1, flip: false };
      atlasLoading = false;
      latest = null;
      lastPlayKey = '';
      wasEnabled = false;
      foodLoadingKey = '';
      // 先显式清叠加层（destroy 也会清空，这里保证 teardown 的语义可单独验证）。
      clearFoodOverlay();
      if (renderer) {
        try { renderer.destroy(); } catch { /* destroy 自己幂等 */ }
        renderer = null;
      }
      clearStage();
      removeHiddenStyle();
    }

    /** atlas 就绪（或缓存命中）后建渲染器；失败退避 5s，只 warn 一次。 */
    function createFromAtlas() {
      if (stopped || !wasEnabled || renderer) return;
      const snap = latest;
      if (!snap) return;
      let made = null;
      try {
        made = RT.createRenderer({
          container: stage,
          atlas,
          loadImage: (url) => spgMountLoadImage(spgMountImageUrl(atlasBase, url)),
          now: () => Date.now() + offset,
          maxPages: 3,
          smoothing: true,
          onInput: (event) => handleInput(event),
        });
        made.mount();
        renderer = made;
        installHiddenStyle();
        syncPose(snap);
        const playKey = spgMountPlayKey(snap.intent);
        if (playKey && playKey !== lastPlayKey) {
          renderer.play(snap.intent);
          lastPlayKey = playKey;
        }
        syncFoodOverlay(snap);
      } catch (err) {
        if (made) { try { made.destroy(); } catch { /* ignore */ } }
        renderer = null;
        nextCreateAt = Date.now() + 5000;
        if (!createWarned) {
          createWarned = true;
          warn('createRenderer 失败，5s 后重试', err);
        }
      }
    }

    /** 确保图集/渲染器已就绪（异步；不阻塞轮询）。 */
    function ensureRenderer(snap) {
      if (stopped || renderer || atlasLoading) return;
      const nowMs = Date.now();
      if (nowMs < nextCreateAt) return;

      const info = snap && snap.atlas && typeof snap.atlas === 'object' ? snap.atlas : null;
      if (!info || typeof info.base !== 'string' || !info.base) return;

      if (atlas && atlasVersion === info.version) {
        createFromAtlas();
        return;
      }
      if (nowMs < nextAtlasAt) return;

      const gen = generation;
      const url = spgMountAtlasUrl(info.base, 'atlas.json');
      let request;
      atlasLoading = true;
      try {
        request = fetch(url, { cache: 'no-store' });
      } catch (err) {
        atlasLoading = false;
        nextAtlasAt = Date.now() + 5000;
        if (!atlasWarned) { atlasWarned = true; warn('图集加载失败，5s 后重试：' + url, err); }
        return;
      }

      Promise.resolve(request).then((response) => {
        if (!response || !response.ok) throw new Error('HTTP ' + (response && response.status) + '：' + url);
        return response.json();
      }).then((data) => {
        if (stopped || gen !== generation) return;
        atlasLoading = false;
        if (!data || typeof data !== 'object' || Array.isArray(data)) {
          nextAtlasAt = Date.now() + 5000;
          if (!atlasWarned) { atlasWarned = true; warn('atlas.json 不是对象，5s 后重试：' + url); }
          return;
        }
        atlas = data;
        atlasVersion = info.version;
        createFromAtlas();
      }).catch((err) => {
        if (stopped || gen !== generation) return;
        atlasLoading = false;
        nextAtlasAt = Date.now() + 5000;
        if (!atlasWarned) { atlasWarned = true; warn('图集加载失败，5s 后重试：' + url, err); }
      });
    }

    /**
     * build 自证（SPEC-C8）：只负责“换一次新 bundle”，不隐藏宠物。
     * 返回 true = 本拍正在刷新，先不处理快照；false = 继续正常渲染。
     *
     * 2026-12-05 契约修订：服务端接受姿态写入但**忽略 scale**（尺寸只有 display.scale 一个来源），
     * 所以旧 bundle 也画不错；“不显示”比“显示”更糟。已 reload 过仍不匹配 →
     * warn 一次后照常渲染/轮询，不再卸载 canvas。
     */
    function skipForBuild(snap) {
      const serverId = snap && snap.build && typeof snap.build.id === 'string' ? snap.build.id : '';
      const clientId = spgMountBuildId();
      if (!serverId || !clientId || serverId === clientId) return false;

      if (spgMountReadReloadMark() === clientId) {
        if (!buildWarned) {
          buildWarned = true;
          warn('客户端 build 与服务端不一致（' + clientId + ' ≠ ' + serverId + '），已 reload 过，继续渲染');
        }
        return false;
      }
      if (buildReloadTried) {
        if (!buildWarned) {
          buildWarned = true;
          warn('客户端 build 与服务端不一致（' + clientId + ' ≠ ' + serverId + '），reload 未生效，继续渲染');
        }
        return false;
      }

      buildReloadTried = true;
      if (!spgMountWriteReloadMark(clientId)) {
        if (!buildWarned) {
          buildWarned = true;
          warn('客户端 build 不一致，但 sessionStorage 不可用；为避免循环刷新，继续渲染旧 bundle');
        }
        return false;
      }
      spgMountReloadPage();
      return true;
    }

    /** 处理一份 /runtime 快照。任何异常由调用方兜住，绝不进 React。 */
    function handle(snap) {
      if (!snap || typeof snap !== 'object') return;

      if (snap.enabled !== true) {
        if (wasEnabled || renderer) teardown();
        return;
      }

      if (skipForBuild(snap)) return;

      wasEnabled = true;
      latest = snap;
      if (snap.atlas && typeof snap.atlas.base === 'string' && snap.atlas.base) atlasBase = snap.atlas.base;
      offset = spgMountClockOffset(snap, Date.now());

      ensureRenderer(snap);
      if (!renderer) return;

      syncPose(snap);

      try {
        if (snap.intent && typeof snap.intent === 'object') {
          // 只有动作身份（action|at|mood）变了才重启动画；rev 每拍都变，不能当触发器。
          const playKey = spgMountPlayKey(snap.intent);
          if (playKey && playKey !== lastPlayKey) {
            renderer.play(snap.intent);
            lastPlayKey = playKey;
          }
        }
      } catch { /* play 失败下一拍还会再来 */ }

      syncFoodOverlay(snap);
    }

    function schedule(delay) {
      if (stopped) return;
      if (timer) { clearTimeout(timer); timer = 0; }
      timer = setTimeout(poll, Math.max(16, delay));
    }

    /** 按目标节奏排下一拍：扣掉本轮请求耗时，避免 100ms 叠上网络延迟。 */
    function delayFor(enabled, startedAt) {
      const interval = spgMountInterval(enabled, pageHidden());
      return Math.max(16, interval - (Date.now() - startedAt));
    }

    function poll() {
      timer = 0;
      if (stopped) return;
      if (typeof fetch !== 'function') {
        warn('fetch 不可用，运行时轮询已停止');
        return;
      }

      const startedAt = Date.now();
      let request;
      try {
        request = fetch(API + '/runtime', { cache: 'no-store' });
      } catch {
        schedule(1000);
        return;
      }

      Promise.resolve(request).then((response) => {
        if (!response || !response.ok) throw new Error('HTTP ' + (response && response.status));
        return response.json();
      }).then((snap) => {
        if (stopped) return;
        let enabled = false;
        try {
          enabled = !!(snap && snap.enabled === true);
          handle(snap);
        } catch { /* 单次快照处理失败按原节奏继续 */ }
        schedule(delayFor(enabled, startedAt));
      }).catch(() => {
        if (stopped) return;
        schedule(delayFor(false, startedAt));
      });
    }

    schedule(0);

    return () => {
      stopped = true;
      if (timer) { clearTimeout(timer); timer = 0; }
      teardown();
      removeWindowContext();
      // stage 本身随根 div 由 React 卸载；这里只清内容，StrictMode 重跑时可复用。
    };
  }, []);

  return h('div', {
    ref: rootRef,
    'aria-hidden': 'true',
    style: {
      position: 'fixed',
      inset: 0,
      pointerEvents: 'none',
    },
  });
}
