// =====================================================================
// W3b · 客户端挂载接线（86-runtime-mount.js）
//
// 把 W2 的帧图集渲染器（84-runtime.js，globalThis.SPG_RUNTIME.createRenderer）
// 接到 DSH 页面，影子模式：宿主默认关闭，打开后由本组件接管画面。
//
// 契约：
//   GET  API + '/runtime'       关闭 1s 轮询；打开 10Hz（document.hidden 降到 1s；
//                               连续 3s 没有新的 play key 退避到 4Hz，key 一变立刻回 10Hz）
//   GET  <atlas.base>/atlas.json → SPG_RUNTIME.createRenderer({ container: stage, ... })
//   GET  API + '/pic/<key>.png'  → 食物叠层（R4.1，按 key 缓存）
//   快照 overlay + effects        → renderer.setOverlay([食物?, zzz?])（R4.2 合成，zzz 压最上层）
//   快照 speech                   → shadow root 里的一个气泡 div（R5，不进 canvas/不影响 hitTest）
//   GET  API + '/state'（低频）    → snap.travel.trip → 出门木牌 / 归来 💤 / 菜单收敛（S3）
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
//      页面可见且 3s 没有新 play key 时降到 4Hz（空闲退避），动作变化当拍恢复 10Hz。
//
// 纯函数（offset / playKey / URL / 间隔 / 摆位 / 拖拽 / 菜单项 / 出门视图 / 叠层几何）挂在
// globalThis.SPG_RUNTIME_MOUNT，供 test/client/*.test.mjs 在 vm 里直接测；
// 它们不依赖 DOM/React（zzz 精灵是唯一涉及离屏 canvas 的懒创建项，没有 document 时返回 null）。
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

// ── R5 气泡：快照 speech → shadow DOM 里一个 div（不进 canvas）──────────────
/** 气泡底边距宠物顶边的间距 / 贴视口边缘时的最小留白。 */
const SPG_SPEECH_GAP = 6;
const SPG_SPEECH_PAD = 8;

// ── R69 点击反馈：旧 dsh-pet 的点击音效 + squash；2026-12-25 回应池=互动14 整组 ─────
/** 旧 dsh-pet 的内置点击音（assets/sound/click-duck.wav），音量与节流都沿用旧值。 */
const SPG_CLICK_SOUND = '/sound/click-duck.wav';
const SPG_CLICK_SOUND_VOLUME = 0.5;
const SPG_CLICK_SOUND_THROTTLE_MS = 100;
/** 点击音独立开关：旧 dsh-pet 的 clickSoundEnabled 默认开；这里用 localStorage 记，不污染存档。 */
const SPG_CLICK_SOUND_KEY = 'sharkpig-games:click-sound';
/**
 * 点击回应候选：2026-12-25 用户说“都接进来”→ 直接取动作菜单「互动」14 整组：
 * 5 个点击回应 + 6 个小动作 + 3 个玩耍。最长 60 帧/24fps=2.5s（玩耍-左右横跳）；
 * core/life.js 的 REACT_MS 已同步 2s→2.6s（留 100ms 余量），整段不会被点击窗口截断。
 * 池子仍按图集真实存在过滤；洗牌后轮转，不连续重复。
 */
const SPG_REACT_CLIPS = ['react', 'shy', 'tilt', '点击回应-开心跃动', '点击回应-比心', 'stretch', 'scratch', 'pat', 'shake', 'lookup', '小动作-拍脸提神', 'celebrate', 'hop', '玩耍-左右横跳'];
/** 宿主走位是 10Hz 快照：用等长的 CSS transform 过渡把位移补成连续帧（拖拽/抛出不带此 opts）。 */
const SPG_WALK_SMOOTH_MS = 100;
/**
 * 位移动作（桌面漫步）：walk + 4 段移动 clip。这些 intent.action 下位置会随 10Hz 快照变化，
 * 需要 CSS transform 过渡补帧并把轮询保持在 10Hz。与 core/life.js 的 ROAM_SPEED 键一致；
 * 「转向-原地转一圈」不位移，不在表里（不能给它过渡，也不能让它永远不空闲）。
 * 统一判定：syncPose 与 handle 都走 spgMountIsMoveAction，别再各自写 action === 'walk'。
 */
const SPG_MOVE_ACTIONS = ['walk', '移动-小跑', '移动-摇摆走', '移动-滑行', '移动-蹦跳前进'];
function spgMountIsMoveAction(action) {
  return typeof action === 'string' && SPG_MOVE_ACTIONS.indexOf(action) >= 0;
}

/**
 * R70 动作预览时长：至少 4s；长于 4s 的片段按 atlas entry 的 frames / fps 算完整时长并多留 100ms，
 * 避免长片段在 4s 被硬编码截断。fps 缺省按 24；坏数据退回 4s。
* previewUntil 与 setTimeout 必须用同一个返回值。
*/
const SPG_ACTION_PREVIEW_MIN_MS = 4000;
const SPG_ACTION_PREVIEW_TAIL_MS = 100;
function spgMountActionPreviewMs(entry) {
  const fps = entry && Number(entry.fps) > 0 ? Number(entry.fps) : 24;
  const frames = entry && Array.isArray(entry.frames) ? entry.frames.length : 0;
  if (!(frames > 0)) return SPG_ACTION_PREVIEW_MIN_MS;
  const ms = Math.ceil((frames / fps) * 1000) + SPG_ACTION_PREVIEW_TAIL_MS;
  return Math.max(SPG_ACTION_PREVIEW_MIN_MS, ms);
}

/** 直接喂的正面张嘴接食动作键（与 core/life.js DIRECT_EAT_ACTION 一致）。 */
const SPG_DIRECT_EAT_ACTION = '进食-张嘴接食';
/**
 * 直接喂食物下落时间轴（秒），与 lib/index.js 的 FEED_FX 素材实测值同步：
 * 1.55s 出现 → 1.75–3.2s 从头顶落到嘴心 → 3.2–3.4s 缩小淡出 → 3.5s 收尾。
 * 图集里的 directEat 是「大嘴张开等待」的循环窗，这个时间轴负责把食物送进嘴里。
 */
const SPG_DIRECT_FEED_FX = Object.freeze({
  appearSec: 1.55, fallStartSec: 1.75, fallSec: 1.45,
  suckStartSec: 3.2, suckSec: 0.2, endSec: 3.5,
});

/**
 * 快照里的有效气泡（纯函数）。
 * 只认三件事：speech 是对象、text 非空、serverNow < until（到 until 即视为过期）。
 * 返回 { text, at, until } 或 null；不信任客户端本地时钟做这个判定。
 */
function spgMountSpeech(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return null;
  const rec = snapshot.speech;
  if (!rec || typeof rec !== 'object' || Array.isArray(rec)) return null;
  const text = typeof rec.text === 'string' ? rec.text : '';
  const until = spgMountNum(rec.until, NaN);
  const serverNow = spgMountNum(snapshot.serverNow, NaN);
  if (!text || !Number.isFinite(until) || !Number.isFinite(serverNow)) return null;
  if (!(serverNow < until)) return null;
  const image = typeof rec.image === 'string' && /^\/sharkpig-games\/meme\/[^"'<>\\]+\.png$/.test(rec.image) ? rec.image : '';
  return image ? { text, at: spgMountNum(rec.at, 0), until, image } : { text, at: spgMountNum(rec.at, 0), until };
}

/**
 * 气泡位置（纯函数，T62）：底边在宠物顶边上方 6px，水平居中对齐宠物中心，夹在视口内。
 *
 * 宠物可见矩形与 84-runtime 的 CSS transform 同公式（transform-origin 在锚点）：
 *   left = pose.x*vw - scale*anchorX
 *   top  = pose.y*vh - scale*anchorY
 *   w    = scale*bounds.w
 * bubble 是气泡实测尺寸（未测到就传 0，下一拍再校正）；缺失/非法输入返回 null。
 */
function spgMountSpeechPlacement(bounds, pose, viewport, bubble) {
  const b = bounds && typeof bounds === 'object' ? bounds : null;
  const p = pose && typeof pose === 'object' ? pose : null;
  const vp = viewport && typeof viewport === 'object' ? viewport : null;
  if (!b || !p || !vp) return null;
  const vw = spgMountNum(vp.w, 0);
  const vh = spgMountNum(vp.h, 0);
  const w = spgMountNum(b.w, 0);
  const h = spgMountNum(b.h, 0);
  const anchorX = spgMountNum(b.anchorX, NaN);
  const anchorY = spgMountNum(b.anchorY, NaN);
  const scale = spgMountNum(p.scale, 0);
  const x = spgMountNum(p.x, NaN);
  const y = spgMountNum(p.y, NaN);
  if (!(vw > 0) || !(vh > 0) || !(w > 0) || !(h > 0) || !(scale > 0)) return null;
  if (!Number.isFinite(anchorX) || !Number.isFinite(anchorY) || !Number.isFinite(x) || !Number.isFinite(y)) return null;

  const petLeft = x * vw - scale * anchorX;
  const petTop = y * vh - scale * anchorY;
  const centerX = petLeft + (scale * w) / 2;
  const bw = Math.max(0, spgMountNum(bubble && bubble.w, 0));
  const bh = Math.max(0, spgMountNum(bubble && bubble.h, 0));

  let left = centerX - bw / 2;
  const maxLeft = Math.max(SPG_SPEECH_PAD, vw - bw - SPG_SPEECH_PAD);
  left = Math.min(Math.max(left, SPG_SPEECH_PAD), maxLeft);

  let top = petTop - SPG_SPEECH_GAP - bh;
  const maxTop = Math.max(SPG_SPEECH_PAD, vh - bh - SPG_SPEECH_PAD);
  top = Math.min(Math.max(top, SPG_SPEECH_PAD), maxTop);
  return { left, top };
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

/**
 * R71 物理边界：用身体真实锚点算脚底可活动范围，而不是 0.02..0.98。
 * 输入非法时返回 null（调用方用保守 fallback）；纯函数，测试直接打表。
 */
function spgMountPetLimits(bounds, viewport, scaleArg) {
  const b = bounds && typeof bounds === 'object' ? bounds : null;
  const vp = viewport && typeof viewport === 'object' ? viewport : null;
  const scale = spgMountNum(scaleArg, 0);
  if (!b || !vp || !(scale > 0)) return null;
  const vw = spgMountNum(vp.w, 0);
  const vh = spgMountNum(vp.h, 0);
  const bw = spgMountNum(b.w, 0);
  const bh = spgMountNum(b.h, 0);
  const ax = spgMountNum(b.anchorX, NaN);
  const ay = spgMountNum(b.anchorY, NaN);
  if (!(vw > 0) || !(vh > 0) || !(bw > 0) || !(bh > 0)) return null;
  if (!Number.isFinite(ax) || !Number.isFinite(ay)) return null;
  const left = Math.max(0.01, (ax * scale) / vw);
  const right = Math.min(0.99, 1 - ((bw - ax) * scale) / vw);
  const top = Math.max(0.01, (ay * scale) / vh);
  const floor = Math.min(0.99, 1 - ((bh - ay) * scale) / vh - 0.012);
  if (!(right > left) || !(floor > top)) return null;
  return { left, right, top, floor };
}

/**
 * 轮询间隔（R4.4b）：
 *   关闭 → 1s；页面隐藏 → 1s（后台一律最慢）；空闲 → 250ms（4Hz）；活跃 → 100ms（10Hz）。
 * hidden 优先于 idle：后台不可能“空闲可见”，隐藏时统一 1s，别让退避把后台轮询加快。
 */
function spgMountInterval(enabled, hidden, idle) {
  if (!enabled) return 1000;
  if (hidden) return 1000;
  return idle ? 250 : 100;
}

/** 空闲判定阈值：连续 3s 没有新的 play key（action|at|mood 不变）才退避到 4Hz。 */
const SPG_IDLE_AFTER_MS = 3000;

/**
 * 空闲判定（纯函数，测试用假时钟直接算，不 sleep 真 3 秒）：
 *   enabled && 页面可见 && 距上次 play key 变化 >= 3s。
 * lastChangeAt 缺失/非正数（还没拿到任何快照基线）不算空闲，保持 10Hz。
 * 隐藏一律不算空闲——由 interval 的 hidden 分支兜底。
 */
function spgMountIdle(enabled, hidden, lastChangeAt, nowMs) {
  if (!enabled || hidden) return false;
  if (typeof lastChangeAt !== 'number' || !Number.isFinite(lastChangeAt) || lastChangeAt <= 0) return false;
  const now = Number(nowMs);
  if (!Number.isFinite(now)) return false;
  return now - lastChangeAt >= SPG_IDLE_AFTER_MS;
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

/**
 * 菜单 label（顺序固定；勿扰项跟随当前 dnd）。与 lib/index.js 的 handleLabel 对齐。
 *
 * away（S3）只保留「猪猪食堂 / 旅行」两项：小猪不在家时，其它入口（番茄钟、对话、
 * 设置、勿扰、碎碎念、动作）都是对着一只不存在的宠物说话；食堂/旅行则是把它叫回来
 * 或喂饱它的两条路。第二个参数默认 false，旧调用（含 84/runtime 单测）行为不变。
 */
function spgMountMenuItems(dnd, away = false, bongo = false) {
  // 出门期间木牌替宠物挨右键：只留能真正照顾到它（或把它带回来）的两项。
  if (away) return ['🐷 猪猪食堂', '🍀 旅行'];
  // 敲键盘模式下默认鲨猪已藏；退出入口是唯一对这只「键盘鲨猪」有意义的菜单项。
  if (bongo) return ['⌨️ 退出敲键盘模式'];
  return [
    '🍅 番茄钟',
    '🐷 猪猪食堂',
    '🍀 旅行',
    '🥊 打鲨猪',
    '💬 对话',
    '⚙ 设置',
    dnd ? '🔕 勿扰：开' : '🔔 勿扰：关',
    '🌀 碎碎念',
    '🎬 动作',
    '⌨️ 敲键盘模式',
  ];
}

/** 菜单项类型由文案推导，别再让第几项/勿扰位置靠硬编码下标。 */
function spgMountMenuItemKind(label) {
  const s = typeof label === 'string' ? label : '';
  if (s.includes('打鲨猪')) return 'fight';
  if (s.includes('勿扰')) return 'dnd';
  if (s.includes('碎碎念')) return 'whisper';
  if (s.includes('动作')) return 'actions';
  if (s.includes('敲键盘')) return 'bongo';
  return '';
}

/**
 * R70 动作菜单隐藏规则：这几类动作只由系统机制触发，不能给用户从「动作」菜单里自由预览。
 *   · 「状态」整组（含 sleep → 状态-昏迷-循环、状态-好饱-* / 状态-昏迷-* 进入·退出）；
 *   · 「进食」整组（含 eat → 进食-快吃、进食-张嘴接食、进食-狼吞虎咽）；
 *   · 「吃什么」组里仅隐藏两段回味（aftertaste → 吃什么-舔嘴回味-短、吃什么-舔嘴回味）。
 * 隐藏判断按 label 的第一个「-」切前缀（只用于隐藏，不再用于菜单展示分组；展示用
 * spgMountActionMenuCluster 的 4 个语义大类），所以「工作状态」「点击回应」
 * 「吃什么-啃玉米 / 捧肚打嗝」等不受影响；fight-* 战斗帧序列本来就不进这个菜单。
 * 88-world-stage 的随机动作池有对应同步（V5W_HIDDEN_ACTS），两边同改。
 */
const SPG_ACTION_MENU_HIDDEN_GROUPS = ['状态', '进食'];
const SPG_ACTION_MENU_HIDDEN_NAMES = ['sleep', 'eat', 'aftertaste'];
const SPG_ACTION_MENU_HIDDEN_LABELS = ['吃什么-舔嘴回味', '吃什么-舔嘴回味-短'];

/**
 * 动作菜单「再聚类」：把原来的 13 个前缀组折叠成 4 个语义大类（只影响展示）。
 * 日常=待机/悬空/移动/转向/碎碎念；互动=点击回应/小动作/玩耍；
 * 工作=工作状态/番茄钟；招牌=老七拳/乐恩脚/吃什么。未知前缀统一归「其他」。
 */
const SPG_ACTION_MENU_CLUSTER_ORDER = ['日常', '互动', '工作', '招牌'];
const SPG_ACTION_MENU_CLUSTER_BY_GROUP = {
  '待机': '日常', '悬空': '日常', '移动': '日常', '转向': '日常', '碎碎念': '日常',
  '点击回应': '互动', '小动作': '互动', '玩耍': '互动',
  '工作状态': '工作', '番茄钟': '工作',
  '老七拳': '招牌', '乐恩脚': '招牌', '吃什么': '招牌',
};

/** 大类内部的展示次序：按原前缀再聚一下，同前缀保持 atlas 原序（避免移动 5 段被别的组打散）。 */
const SPG_ACTION_MENU_CLUSTER_PREFIX_ORDER = {
  '日常': ['待机', '移动', '转向', '悬空', '碎碎念'],
  '互动': ['点击回应', '小动作', '玩耍'],
  '工作': ['工作状态', '番茄钟'],
  '招牌': ['老七拳', '乐恩脚', '吃什么'],
};

/** 把动作 label 的原始前缀映射到菜单展示大类（纯函数；未知→其他）。 */
function spgMountActionMenuCluster(name, label) {
  const text = typeof label === 'string' && label ? label : String(name || '');
  const dash = text.indexOf('-');
  const group = dash > 0 ? text.slice(0, dash) : text;
  return Object.prototype.hasOwnProperty.call(SPG_ACTION_MENU_CLUSTER_BY_GROUP, group)
    ? SPG_ACTION_MENU_CLUSTER_BY_GROUP[group] : '其他';
}

/** 动作菜单里显示的 label：缺失/空串退回 action key。 */
function spgMountActionLabel(name, entry) {
  return entry && typeof entry.label === 'string' && entry.label ? entry.label : String(name || '');
}

/**
 * 动作菜单项是否可见（纯函数，R70 隐藏规则）。
 * 先按 action key 排除机制键（sleep / eat / aftertaste），再按 label 排除整组与两段回味。
 * 输入异常时按不可见处理（宁可不显示，也不把系统动作放出来）。
 */
function spgMountActionMenuVisible(name, label) {
  const key = String(name || '');
  if (!key || key.indexOf('fight-') === 0) return false;
  if (SPG_ACTION_MENU_HIDDEN_NAMES.indexOf(key) >= 0) return false;
  const text = typeof label === 'string' && label ? label : key;
  if (SPG_ACTION_MENU_HIDDEN_LABELS.indexOf(text) >= 0) return false;
  const dash = text.indexOf('-');
  const group = dash > 0 ? text.slice(0, dash) : text;
  return SPG_ACTION_MENU_HIDDEN_GROUPS.indexOf(group) < 0;
}

/** 从 atlas.actions 取动作菜单可见项（纯函数；保持原 key 顺序）。 */
function spgMountActionMenuNames(actions) {
  if (!actions || typeof actions !== 'object' || Array.isArray(actions)) return [];
  return Object.keys(actions).filter((name) => (
    spgMountActionMenuVisible(name, spgMountActionLabel(name, actions[name]))
  ));
}

/**
 * 出门视图（纯函数，S3）：从快照的 travel 投影里读出「木牌要不要出现 / 要不要显示 💤」。
 *
 * 契约（服务端 core/travel-view.js 的 travelView）：
 *   snap.travel.trip = { status: 'idle'|'away'|'home', day, city, resting, restRemainMs }
 * 只认这一个形状：任何一层缺失/类型不对都退化成「在家、不睡」，绝不抛错——
 * 这是 10Hz 轮询路径上的函数，旧服务端（没有 travel 字段）也必须照常渲染宠物。
 *
 * day 只在 away 时有效：出门至少是第 1 天，脏值（0/负数/NaN）退回 1，
 * 避免木牌出现「第 0 天」；cityName 仅用于 title/data 属性，不占木牌版面。
 */
function spgAwayView(snap) {
  const empty = { away: false, sleeping: false, day: 0, cityName: '' };
  if (!snap || typeof snap !== 'object') return empty;
  const travel = snap.travel && typeof snap.travel === 'object' && !Array.isArray(snap.travel)
    ? snap.travel : null;
  const trip = travel && travel.trip && typeof travel.trip === 'object' && !Array.isArray(travel.trip)
    ? travel.trip : null;
  if (!trip) return empty;

  const away = trip.status === 'away';
  // status 不是 away 才轮到「归来休息」：不然出门期间还会飘一个 💤，和木牌打架。
  const sleeping = !away && trip.resting === true;
  let day = 0;
  if (away) {
    const raw = typeof trip.day === 'number' && Number.isFinite(trip.day) ? Math.floor(trip.day) : 0;
    day = raw > 0 ? raw : 1;
  }
  const cityName = away && trip.city && typeof trip.city === 'object'
    && typeof trip.city.name === 'string' ? trip.city.name : '';
  return { away, sleeping, day, cityName };
}

/** 菜单项（纯函数，S3 测试入口）：把当前 away 透传给 spgMountMenuItems。 */
function spgMenuItemsFor(dnd, away, bongo = false) {
  return spgMountMenuItems(dnd, away, bongo);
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
 * 食物叠层几何（纯函数，T42；R6-B 按动作区分落点）。
 * 契约：中心 x = bounds.anchorX；默认 y = bounds.anchorY - bounds.h * 0.55；
 * `eat` 是「背对镜头低头吃」的片段：食物画在 under 层，会被猪身挡住。
 * R6-B 的食物在猪上层时曾落 `anchorY - h*0.10`（脚边）；切 under 后这个位置
 * 会从猪身下缘露出半截杯底，所以改落 `anchorY - h*0.24`（猪身正后方，整张被遮住）。
 * 直接喂的 `进食-张嘴接食` 则按素材实测嘴心 (u,v)=(0.498,0.52) 定位；
 * bounds 有 sourceH/sourceAnchorY 时换算成源逻辑坐标，否则退回 anchorY - h*0.50。
 * 长边 = bounds.w * 0.30，保持图片原始宽高比；alpha 固定 1。
 * 最终矩形必须夹进 canvas 的 bounds，否则会被 canvas 裁掉（`eat` 的脚边落点 +
 * 方形食物图在真实 bounds 448×357 下曾超出底边 11.5px，用户看到的就是半截杯底）。
 * 坐标是渲染器的源逻辑坐标（与 frame.off 同一坐标系），绘制前会经过 CSS transform。
 * bounds / 图片尺寸缺失时返回 null（调用方下一拍重试，不写坏值）。
 * key 只用于调用方/测试标识，不参与几何计算；action 缺省按默认落点。
 */
function spgMountFoodOverlay(bounds, img, key, action) {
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
  // eat 背身吃：食物藏到猪身正后方（under 层整张被遮，不从下缘露）；directEat 的嘴在脸部中央。
  let centerY = anchorY - h * 0.55;
  if (action === 'eat') centerY = anchorY - h * 0.24;
  else if (action === SPG_DIRECT_EAT_ACTION) {
    const sourceH = spgMountNum(b.sourceH, 0);
    const sourceAnchorY = spgMountNum(b.sourceAnchorY, NaN);
    centerY = sourceH > 0 && Number.isFinite(sourceAnchorY)
      ? anchorY + (sourceH * 0.52 - sourceAnchorY)
      : anchorY - h * 0.50;
  }
  // canvas 只画 bounds 这块：食物不能越界，否则会被裁出直边。优先保中心，
  // 放不下时整体平移进 canvas（脚边落点因此会贴底而不是被截断）。
  const rawX = anchorX - ow / 2;
  const rawY = centerY - oh / 2;
  const maxX = Math.max(0, w - ow);
  const maxY = Math.max(0, h - oh);
  return {
    image: img,
    x: Math.max(0, Math.min(maxX, rawX)),
    y: Math.max(0, Math.min(maxY, rawY)),
    w: ow,
    h: oh,
    alpha: 1,
  };
}

/**
 * 直接喂的「食物从头顶落进大嘴」逐帧叠层（纯函数）。
 * tSec = 距 /feed 开始（overlay.at）的秒数；未到出现时间或已收尾返回 null。
 * 起点中心回到 4（与原始时间轴一致：从头顶上方落下来，而不是贴着嘴边才出现）；
 * 出现时上半截在 canvas 上缘之外属正常「从上方进入」；落点用嘴心。
 * 返回 { image, x, y, w, h, alpha }，由挂载层加上 layer:'over' 交给渲染器（落进嘴里，不能被脸挡住）。
 */
function spgMountDirectFoodOverlay(bounds, img, key, tSec) {
  const base = spgMountFoodOverlay(bounds, img, key, SPG_DIRECT_EAT_ACTION);
  if (!base) return null;
  const t = spgMountNum(tSec, NaN);
  const fx = SPG_DIRECT_FEED_FX;
  if (!Number.isFinite(t) || t < fx.appearSec || t >= fx.endSec) return null;
  const cx = base.x + base.w / 2;
  const cy = base.y + base.h / 2;
  const p = Math.max(0, Math.min(1, (t - fx.fallStartSec) / fx.fallSec));
  const ease = p * p * (3 - 2 * p);
  const k = Math.max(0, Math.min(1, (t - fx.suckStartSec) / fx.suckSec));
  // 从头顶上方落进来。不要把起点压到 base.h/2：那样食物会在嘴边才出现，
  // 下落距离只剩一半，用户会觉得「位置太矮、一下就掉下来」。中心 4 是原素材时间轴的起点。
  const startY = Math.min(cy, 4);
  const centerY = startY + (cy - startY) * ease + 6 * k;
  const scale = 1 - 0.7 * k;
  const w = base.w * scale;
  const h = base.h * scale;
  return {
    image: base.image,
    x: cx - w / 2,
    y: centerY - h / 2,
    w,
    h,
    alpha: 1 - k,
  };
}

/**
 * 新运行时 pose → 旧 DOM 飞食（`.spg-fly`）所需的「源帧坐标」屏幕矩形（640×360 基准）。
 *
 * `.spg-fly` 的嘴心用 `rect.left + fx.mouth.u*rect.w`、`rect.top + fx.mouth.v*rect.h` 计算。
 * 新运行时 canvas 的包围盒是 448×357（anchor 176.58/337），直接拿 canvas rect 算会把嘴心
 * 从 176.58 偏到 223（u=.498 是相对 640 源宽，不是 448 包围盒）。这里按 sourceSize/sourceAnchor
 * 还原旧桌宠 rect 的语义：宽=scale*640、高=scale*360，锚点固定在 pose.x*vw / pose.y*vh。
 */
function spgMountPetSourceRect(bounds, pose, viewport) {
  const b = bounds && typeof bounds === 'object' ? bounds : null;
  const p = pose && typeof pose === 'object' ? pose : null;
  const vp = viewport && typeof viewport === 'object' ? viewport : null;
  if (!b || !p || !vp) return null;
  const scale = spgMountNum(p.scale, 0);
  const x = spgMountNum(p.x, NaN);
  const y = spgMountNum(p.y, NaN);
  const vw = spgMountNum(vp.w, 0);
  const vh = spgMountNum(vp.h, 0);
  const sourceW = spgMountNum(b.sourceW, 0);
  const sourceH = spgMountNum(b.sourceH, 0);
  const sourceAnchorX = spgMountNum(b.sourceAnchorX, NaN);
  const sourceAnchorY = spgMountNum(b.sourceAnchorY, NaN);
  if (!(scale > 0) || !(vw > 0) || !(vh > 0) || !(sourceW > 0) || !(sourceH > 0)
    || !Number.isFinite(x) || !Number.isFinite(y)
    || !Number.isFinite(sourceAnchorX) || !Number.isFinite(sourceAnchorY)) return null;
  return {
    left: x * vw - scale * sourceAnchorX,
    top: y * vh - scale * sourceAnchorY,
    w: scale * sourceW,
    h: scale * sourceH,
  };
}

// ── R4.2 多层合成：zzz 精灵 + 叠加列表 ───────────────────────────────────
/** zzz 精灵画布边长：只作叠加层的图片来源，绘制尺寸由 spgMountZzzOverlay 决定。 */
const SPG_ZZZ_SPRITE_SIZE = 96;
/** 懒创建缓存：同一份 bundle 只画一次（失败也记住，不在 10Hz 快照里反复尝试）。 */
let spgZzzSpriteCache = null;
let spgZzzSpriteTried = false;

/**
 * zzz 精灵：离屏 canvas 画 3 个错落的「Z」（白字 + 深色描边，字号约 32，左下大右上小）。
 * 懒创建一次，返回 { width: 96, height: 96 } 的 canvas。
 * 没有 document（纯片段/vm 测试）或 canvas 不可用时返回 null：调用方降级成只画食物。
 */
function spgMountZzzSprite() {
  if (spgZzzSpriteTried) return spgZzzSpriteCache;
  spgZzzSpriteTried = true;
  try {
    if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') return null;
    const canvas = document.createElement('canvas');
    if (!canvas) return null;
    canvas.width = SPG_ZZZ_SPRITE_SIZE;
    canvas.height = SPG_ZZZ_SPRITE_SIZE;
    const ctx = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
    if (!ctx) return null;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(36,28,22,0.94)';
    ctx.fillStyle = '#ffffff';
    // 从下往上错落：越靠上字号越小，读起来像一串飘上去的 zzz。
    const glyphs = [
      { x: 28, y: 70, size: 36 },
      { x: 50, y: 44, size: 28 },
      { x: 70, y: 22, size: 21 },
    ];
    for (const glyph of glyphs) {
      ctx.font = 'bold ' + glyph.size + 'px "Microsoft YaHei UI","PingFang SC",sans-serif';
      ctx.lineWidth = Math.max(3, Math.round(glyph.size * 0.16));
      ctx.strokeText('Z', glyph.x, glyph.y);
      ctx.fillText('Z', glyph.x, glyph.y);
    }
    spgZzzSpriteCache = canvas;
  } catch {
    spgZzzSpriteCache = null;
  }
  return spgZzzSpriteCache;
}

/**
 * zzz 叠层几何（纯函数，R4.2）。
 * 契约：x = anchorX + w*0.18，y = anchorY - h*0.92，边长 w = h = max(12, w*0.28)，alpha 固定 1。
 * 坐标是渲染器的源逻辑坐标（与 frame.off 同一坐标系），绘制前会经过 CSS transform。
 * bounds 缺失/非法返回 null（调用方下一拍重试，不写坏值）。
 */
function spgMountZzzOverlay(bounds) {
  const b = bounds && typeof bounds === 'object' ? bounds : null;
  if (!b) return null;
  const w = spgMountNum(b.w, 0);
  const h = spgMountNum(b.h, 0);
  const anchorX = spgMountNum(b.anchorX, NaN);
  const anchorY = spgMountNum(b.anchorY, NaN);
  if (!(w > 0) || !(h > 0) || !Number.isFinite(anchorX) || !Number.isFinite(anchorY)) return null;
  const side = Math.max(12, w * 0.28);
  return {
    x: anchorX + w * 0.18,
    y: anchorY - h * 0.92,
    w: side,
    h: side,
    alpha: 1,
  };
}

/**
 * 叠加列表（纯函数，R4.2）：元素结构与 84-runtime 的 setOverlay 一致
 * （{ image, x, y, w, h, alpha, layer }，源逻辑坐标）。
 * 食物标 layer:'under'（猪走过去会把它挡住，符合背身偷吃）；zzz 标 layer:'over'
 * 仍压在最上层。数组顺序仍为「食物在前、zzz 在后」；图片缺失跳过，都没有返回 []。
 */
function spgMountOverlayItems(bounds, foodImg, zzzImg, action) {
  const items = [];
  if (!bounds || typeof bounds !== 'object') return items;
  if (foodImg) {
    const food = spgMountFoodOverlay(bounds, foodImg, '', action);
    if (food) items.push({ ...food, layer: 'under' });
  }
  if (zzzImg) {
    const zzz = spgMountZzzOverlay(bounds);
    if (zzz) items.push({ image: zzzImg, x: zzz.x, y: zzz.y, w: zzz.w, h: zzz.h, alpha: zzz.alpha, layer: 'over' });
  }
  return items;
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

/**
 * 点击回应选段（纯函数，R6-A）。
 *
 * available 是图集里真正存在的候选片段（通常 ['react','shy','tilt']），turn 是确定性
 * 轮转计数，last 是上一段。返回 { clip, turn }；available 少于 2 段时 clip=''，
 * 调用方保持原动作（旧图集/缺素材时不至于点一下没反应）。
 */
function spgMountPickReactClip(available, turn, last) {
  const clips = Array.isArray(available)
    ? available.filter((name) => typeof name === 'string' && name)
    : [];
  if (clips.length < 2) return { clip: clips.length === 1 ? clips[0] : '', turn };
  let nextTurn = Number.isFinite(Number(turn)) ? Math.floor(Number(turn)) : 0;
  let pick = clips[((nextTurn % clips.length) + clips.length) % clips.length];
  nextTurn += 1;
  if (pick === last) {
    pick = clips[((nextTurn % clips.length) + clips.length) % clips.length];
    nextTurn += 1;
  }
  return { clip: pick, turn: nextTurn };
}

/** V7 出门木牌拖动：把底边中点夹进视口（整块木牌 184×164*scale 都在屏内）。返回 {x,y}。 */
function spgMountSignClamp(cx, cy, scaleArg, vwArg, vhArg) {
  const scale = spgMountNum(scaleArg, 1) > 0 ? spgMountNum(scaleArg, 1) : 1;
  const vw = spgMountNum(vwArg, 0);
  const vh = spgMountNum(vhArg, 0);
  const bw = 184 * scale;
  const bh = 164 * scale;   // 120 板身 + 约 44 头像
  const minX = bw / 2 + 6;
  const maxX = Math.max(minX, vw - bw / 2 - 6);
  const minY = bh + 6;
  const maxY = Math.max(minY, vh - 6);
  return {
    x: Math.max(minX, Math.min(maxX, spgMountNum(cx, minX))),
    y: Math.max(minY, Math.min(maxY, spgMountNum(cy, minY))),
  };
}

try {
  globalThis.SPG_RUNTIME_MOUNT = {
    version: 'r71-1',
    clockOffset: spgMountClockOffset,
    playKey: spgMountPlayKey,
    atlasUrl: spgMountAtlasUrl,
    imageUrl: spgMountImageUrl,
    petLimits: spgMountPetLimits,
    interval: spgMountInterval,
    idle: spgMountIdle,
    idleAfterMs: SPG_IDLE_AFTER_MS,
    speech: spgMountSpeech,
    speechPlacement: spgMountSpeechPlacement,
    buildId: spgMountBuildId,
    displayScale: spgMountDisplayScale,
    isDefaultPose: spgMountIsDefaultPose,
    placement: spgMountPlacement,
    poseFromDelta: spgMountPoseFromDelta,
    menuItems: spgMountMenuItems,
    menuItemsFor: spgMenuItemsFor,
    menuItemKind: spgMountMenuItemKind,
    actionMenuNames: spgMountActionMenuNames,
    actionMenuVisible: spgMountActionMenuVisible,
    actionMenuLabel: spgMountActionLabel,
    actionMenuCluster: spgMountActionMenuCluster,
    actionMenuClusterOrder: SPG_ACTION_MENU_CLUSTER_ORDER,
    awayView: spgAwayView,
    viewport: spgMountViewport,
    normalizePose: spgMountNormalizePose,
    foodUrl: spgMountFoodUrl,
    foodOverlay: spgMountFoodOverlay,
    zzzOverlay: spgMountZzzOverlay,
    zzzSprite: spgMountZzzSprite,
    overlayItems: spgMountOverlayItems,
    directFoodOverlay: spgMountDirectFoodOverlay,
    petSourceRect: spgMountPetSourceRect,
    directFeedFx: SPG_DIRECT_FEED_FX,
    directEatAction: SPG_DIRECT_EAT_ACTION,
    reactClip: spgMountPickReactClip,
    reactClips: SPG_REACT_CLIPS,
    actionPreviewMs: spgMountActionPreviewMs,
    moveActions: SPG_MOVE_ACTIONS,
    isMoveAction: spgMountIsMoveAction,
    signClamp: spgMountSignClamp,
    signStorageKey: 'sharkpig-games:away-sign-pos-v1',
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
    let lastPlayKey = '';      // 上一次真正 play 的 action|at|mood（rev 不参与）
    let lastObservedKey = '';  // 上一次看到的 play key（即使渲染器没就绪也算；用于空闲退避）
    let lastPlayKeyAt = 0;     // 最近一次 play key 变化（或首个 enabled 快照）的时刻；空闲计时基线
    let latest = null;         // 最近一次 enabled 快照（atlas 异步就绪后补播）
    let wasEnabled = false;
    let atlasBase = '';
    let offset = 0;            // 宿主 epoch 与本地 Date.now() 的差

    // ── R6-A 点击回应轮换：动作语义仍是 react，L1 只决定演哪一段片段 ─────
    // 不写状态、不上报：宿主永远只收到 click → react；换段是表现层自己的事。
    let reactTurn = 0;
    let lastReactClip = '';
    let reactOrder = null;     // R69 洗牌；2026-12-25 池=互动14 段（一次挂载洗一次牌，避免固定循环）

    // ── R70 动作预览：右键选动作后本地 hold 该片段时长（≥4s），期间不让快照抢画面 ──────
    let previewUntil = 0;
    let previewTimer = 0;

    // ── 打鲨猪：本体进入游戏态（见 83-fight.js）────────────────────────
    let fightLayer = null;
    let fightActive = false;

    // ── 敲键盘模式（bongo）：和默认鲨猪互斥的本地视图；旅游时禁用 ─────────
    let bongoActive = false;
    let bongoStarting = false;
    let bongoCtrl = null;
    let bongoEpoch = 0;
    let bongoDragPose = null;          // 拖动开始时的 pose，结束时按位移写回
    let desktopModeOn = false;
    let desktopOpening = null;
    let desktopClosing = null;
    let desktopVersion = 0;

    // ── R69 点击反馈：音效与 squash（旧 dsh-pet 的 click-duck + markSquash）──
    let clickAudio = null;
    let lastClickSoundAt = 0;
    let clickSoundOn = true;
    try {
      clickSoundOn = globalThis.localStorage
        ? globalThis.localStorage.getItem(SPG_CLICK_SOUND_KEY) !== '0'
        : true;
    } catch { /* 隐私模式/无 localStorage：默认开 */ }

    // ── R5 气泡：一个 shadow DOM div，position:fixed、pointer-events:none ──
    let speechEl = null;       // 气泡元素（懒创建；快照 null/teardown 时移除）
    let speechShown = null;    // 当前展示的 { text, at, until }
    let speechTimer = 0;       // 本地到期隐藏定时器（按 clockOffset 换算）

    // ── R4.1/R4.2 叠加层：图片缓存 / 在途加载 / 失败退避 / 已画列表签名 ────
    const foodImages = Object.create(null);   // key -> 已解码图片（不重复下载）
    const foodRetryAt = Object.create(null);  // key -> 失败后的最早重试时刻（5s 退避）
    let foodLoadingKey = '';                  // 正在加载的 key
    let overlayAppliedSig = '';               // 已画到渲染器上的列表签名（食物 key + 是否有 zzz）
    let directFeed = null;                    // 直接喂下落动画 { key, at, foodImg, zzzImg, ended, raf }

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
    // ── R71 物理抛掷：dragend 的末速度 → 重力/弹跳/侧向飞行 ─────────────
    let flight = null;                // { x,y,vx,vy,last,bounces,raf }
    let flightRaf = 0;
    let desktopWin = null;            // R71 桌面模式：原生 Electron / Document PiP / popup
    let buildWarned = false;          // build 不匹配只 warn 一次

    // ── S3 出门木牌 / 归来休息 ───────────────────────────────────────────
    // /runtime 快照只有渲染事实，没有 travel；旅行状态在 /state 的 travel 投影里。
    // 这里单独低频拉 /state（6s 在家 / 3s 外出 / 20s 后台），只取 travel，不写任何接口。
    let travelView = null;            // 最近一份 /state.travel（trip 在其中；旧服务端可能没有）
    let travelTimer = 0;
    let travelTries = 0;
    let awayView = { away: false, sleeping: false, day: 0, cityName: '' }; // 纯函数结果缓存
    let awayStyle = null;             // shadow 内自建的木牌样式
    let signEl = null;                // 木牌根节点（DOM，不进 canvas）
    let signDayEl = null;             // 「第 N 天」那一行
    let sleepEl = null;               // 归来休息的小 💤
    let awayPosKey = '';              // 上次写进木牌的 left/top/scale（同值不重写，避免 10Hz 触发布局）
    let awayTextKey = '';             // 上次写进木牌的天数/城市
    let sleepPosKey = '';
    // V7 木牌可拖动：位置存 localStorage（归一化 0..1 的底边中点）；没有存过就继续跟 pose。
    const SIGN_POS_KEY = 'sharkpig-games:away-sign-pos-v1';
    let signDrag = null;              // 拖动中：{ startX, startY, left, top, moved, pointerId }
    let signSavedPos = null;          // { x, y } 归一化
    try {
      const raw = globalThis.localStorage && globalThis.localStorage.getItem(SIGN_POS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && isFinite(parsed.x) && isFinite(parsed.y)) {
          signSavedPos = { x: Math.max(0, Math.min(1, Number(parsed.x))), y: Math.max(0, Math.min(1, Number(parsed.y))) };
        }
      }
    } catch { /* localStorage 不可用：木牌照旧跟 pose */ }

    const warn = (message, err) => {
      try { console.warn('[sharkpig-games] ' + message, err || ''); } catch { /* ignore */ }
    };

    /**
     * 点击回应轮换（R6-A / R69）：intent.action 仍是 'react'，只把要播的片段换成
     * 候选池里的某一段；同一段不连续播两次。图集缺哪一个就跳过哪一个。
     * 返回值只用于 renderer.play，不进快照、不改任何状态。
     */
    function presentationIntent(intent) {
      if (!intent || intent.action !== 'react' || !renderer) return intent;
      if (typeof renderer.hasAction !== 'function') return intent;
      const available = SPG_REACT_CLIPS.filter((name) => renderer.hasAction(name));
      // 顺序洗一次牌：互动14 段循环一轮，不是固定的 react→shy→tilt。
      if (!reactOrder || reactOrder.some((name) => available.indexOf(name) < 0)) {
        reactOrder = available.slice();
        for (let i = reactOrder.length - 1; i > 0; i -= 1) {
          const j = Math.floor(Math.random() * (i + 1));
          const tmp = reactOrder[i];
          reactOrder[i] = reactOrder[j];
          reactOrder[j] = tmp;
        }
      }
      const picked = spgMountPickReactClip(reactOrder, reactTurn, lastReactClip);
      if (!picked.clip) return intent;
      reactTurn = picked.turn;
      lastReactClip = picked.clip;
      // 调试/验收用：stage 上留最近一次点击选段，不参与渲染、不影响 hitTest。
      try { if (stage) stage.setAttribute('data-spg-react', picked.clip); } catch { /* ignore */ }
      return Object.assign({}, intent, { action: picked.clip });
    }

    /** 点击音效：沿用旧 dsh-pet 的音量 0.5 与 100ms 连点节流；失败静默。 */
    function playClickSound() {
      let enabled = clickSoundOn;
      try {
        if (typeof window !== 'undefined' && typeof window.__spgClickSoundOn === 'boolean') {
          enabled = window.__spgClickSoundOn;
        }
      } catch { /* ignore */ }
      if (!enabled) return;
      const now = Date.now();
      if (now - lastClickSoundAt < SPG_CLICK_SOUND_THROTTLE_MS) return;
      lastClickSoundAt = now;
      try {
        if (typeof Audio !== 'function') return;
        clickAudio = clickAudio || new Audio(API + SPG_CLICK_SOUND);
        clickAudio.volume = SPG_CLICK_SOUND_VOLUME;
        clickAudio.currentTime = 0;
        const p = clickAudio.play();
        if (p && typeof p.catch === 'function') p.catch(() => { /* 自动播放被拒：静默 */ });
      } catch { /* 音频失败不影响点击 */ }
    }

    /** 点击的即时反馈：音效 + 画面 squash（两者都不进快照/不改状态）。 */
    function clickFeedback() {
      stopPreview();   // 点击优先于动作预览
      stopFlight(true); // 飞在空中被点中：停在当前落点并写回，不能下次快照又弹回原位
      try { if (renderer && typeof renderer.squash === 'function') renderer.squash(); } catch { /* ignore */ }
      playClickSound();
    }

    // 原生模式由宿主确认首帧及退出。浏览器降级窗口由打开它的页面监听关闭。
    function syncDesktopVisibility(on) {
      if (on && bongoActive) stopBongo(false);
      const restoring = desktopModeOn && !on;
      desktopModeOn = on;
      if (root) {
        if (root.style) root.style.display = on ? 'none' : '';
        root.hidden = on;
      }
      if (restoring && wasEnabled) scheduleTravel(0);
    }

    async function desktopPost(path, values = {}) {
      const options = { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify(values) };
      if (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) options.signal = AbortSignal.timeout(16000);
      const response = await fetch(API + path, options);
      if (!response.ok) return null;
      return response.json();
    }

    async function openPopup(version) {
      const pip = typeof documentPictureInPicture !== 'undefined' ? documentPictureInPicture : null;
      let win;
      if (pip?.requestWindow) {
        try { win = await pip.requestWindow({width:380,height:340}); } catch { /* 普通弹窗 */ }
      }
      if (win) {
        win.document.open();
        win.document.write('<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;width:100%;height:100%;overflow:hidden}</style></head><body><div id="stage" style="position:fixed;inset:0"></div><script src="' + API + '/runtime/renderer.js"><\/script><script src="' + API + '/bongo/controller.js"><\/script><script src="' + API + '/desktop.js"><\/script></body></html>');
        win.document.close();
      } else win = window.open(API + '/desktop','spg-desktop','width=380,height=340');
      if (!win) return false;
      try {
        const deadline = Date.now() + 8000;
        while (!stopped && version === desktopVersion && !win.closed && Date.now() < deadline) {
          if (win.__spgDesktopReady) {
            const saved = await desktopPost('/settings',{desktop:true});
            if (!saved || saved.ok === false || version !== desktopVersion || stopped || win.closed) break;
            desktopWin = win;
            win.addEventListener('pagehide', () => {
              if (desktopWin === win) void closeDesktop();
            }, {once:true});
            return true;
          }
          await new Promise(resolve => setTimeout(resolve,80));
        }
        return false;
      } finally {
        if (desktopWin !== win) try { win.close(); } catch { /* 已关 */ }
      }
    }

    function openDesktop(manual = true) {
      if (desktopOpening) return desktopOpening;
      if (desktopWin && !desktopWin.closed) return Promise.resolve(true);
      const version = ++desktopVersion;
      desktopOpening = (async () => {
        if (desktopClosing) await desktopClosing;
        if (stopped || version !== desktopVersion) return false;
        const reply = await desktopPost('/desktop/launch');
        if (stopped || version !== desktopVersion) return false;
        const ok = !!reply?.ok || (manual && reply?.reason === 'no-electron' && await openPopup(version));
        if (version !== desktopVersion || stopped) return false;
        syncDesktopVisibility(!!ok);
        return !!ok;
      })().catch(() => false).finally(() => { desktopOpening = null; });
      return desktopOpening;
    }

    function closeDesktop() {
      if (desktopClosing) return desktopClosing;
      ++desktopVersion;
      const win = desktopWin;
      desktopWin = null;
      try { if (win && !win.closed) win.close(); } catch { /* 已关 */ }
      syncDesktopVisibility(false);
      desktopClosing = desktopPost('/desktop/close').then(r => !!r?.ok).catch(() => false)
        .finally(() => { desktopClosing = null; });
      return desktopClosing;
    }

    function syncDesktop(state, first) {
      if (desktopWin?.closed) { void closeDesktop(); return; }
      if (desktopOpening || desktopClosing) return;
      if (desktopWin && !state.enabled) { void closeDesktop(); return; }
      const on = !!(state.active || desktopWin);
      if (desktopModeOn !== on) syncDesktopVisibility(on);
      if (first && state.enabled && !on && !state.popup) void openDesktop(false);
    }

    try {
      window.__spgOpenDesktop = openDesktop;
      window.__spgCloseDesktop = closeDesktop;
    } catch { /* ignore */ }
    function stopPreview() {
      previewUntil = 0;
      try { if (stage) stage.removeAttribute('data-spg-preview'); } catch { /* ignore */ }
      if (previewTimer) {
        try { clearTimeout(previewTimer); } catch { /* ignore */ }
        previewTimer = 0;
      }
    }

    /**
     * R70：右键菜单选动作 → 本地预览。不写存档/不发 intent，仅表现层 hold 到片段播完
     * （≥4s，见 spgMountActionPreviewMs）；期间快照不抢画面，到点自动回到宿主当前 intent。
     * 点击/拖拽/再选动作会打断。
     */
    function playActionPreview(name) {
      if (!renderer || typeof renderer.hasAction !== 'function' || !renderer.hasAction(name)) return false;
      stopPreview();
      // 预览时长按该动作的 frames/fps 算（≥4s），previewUntil 与 setTimeout 用同一个 ms。
      const holdMs = spgMountActionPreviewMs(atlas && atlas.actions && atlas.actions[name]);
      const startedAt = Date.now();
      previewUntil = startedAt + holdMs;
      try {
        renderer.play({ action: name, at: startedAt, rate: 1 });
        if (stage) stage.setAttribute('data-spg-preview', name);
      } catch { /* ignore */ }
      previewTimer = setTimeout(() => {
        previewTimer = 0;
        previewUntil = 0;
        try {
          if (stage) stage.removeAttribute('data-spg-preview');
          if (latest && latest.intent) {
            lastPlayKey = spgMountPlayKey(latest.intent);
            renderer.play(presentationIntent(latest.intent));
          }
        } catch { /* 下一拍快照会兜底 */ }
      }, holdMs);
      return true;
    }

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

    // ── R5 气泡：显示 / 隐藏 / 定位（不进 stage、不碰 canvas/hitTest）──────
    function clearSpeechTimer() {
      if (!speechTimer) return;
      try { clearTimeout(speechTimer); } catch { /* ignore */ }
      speechTimer = 0;
    }

    /** 气泡 div：shadow root 直挂，fixed 定位；默认隐藏，样式全部内联（shadow 内天然隔离）。 */
    function ensureSpeechEl() {
      if (speechEl && speechEl.parentNode) return speechEl;
      try { speechEl = shadow.querySelector('[data-spg-speech]'); } catch { speechEl = null; }
      if (speechEl) return speechEl;
      try {
        const el = document.createElement('div');
        el.setAttribute('data-spg-speech', '');
        el.setAttribute('aria-hidden', 'true');
        const st = el.style;
        st.position = 'fixed';
        st.maxWidth = '220px';
        st.padding = '8px 10px';
        st.borderRadius = '12px';
        st.background = 'rgba(36,28,22,.94)';
        st.color = '#fff';
        st.font = '13px/1.5 "Microsoft YaHei UI","PingFang SC",sans-serif';
        st.whiteSpace = 'pre-wrap';
        st.overflowWrap = 'break-word';
        st.pointerEvents = 'none';
        // 比自建菜单（2147483000）低 10：菜单永远压在气泡上；仍远高于宿主浮层。
        st.zIndex = '2147482990';
        st.boxShadow = '0 6px 18px rgba(0,0,0,.35)';
        st.left = '0px';
        st.top = '0px';
        st.display = 'none';
        shadow.appendChild(el);
        speechEl = el;
      } catch {
        speechEl = null;
      }
      return speechEl;
    }

    /** 气泡实测尺寸：真实浏览器 offsetWidth 同步可得；桩/DOM 未排版时退回包围盒。 */
    function speechSize() {
      if (!speechEl) return { w: 0, h: 0 };
      let w = spgMountNum(speechEl.offsetWidth, 0);
      let h = spgMountNum(speechEl.offsetHeight, 0);
      if ((!w || !h) && typeof speechEl.getBoundingClientRect === 'function') {
        try {
          const rect = speechEl.getBoundingClientRect();
          w = w || spgMountNum(rect && rect.width, 0);
          h = h || spgMountNum(rect && rect.height, 0);
        } catch { /* 没排版就按 0 处理，下一拍再校正 */ }
      }
      return { w, h };
    }

    /** 只隐藏（本地定时器到点）：保留 DOM，等下一份快照决定是否移除。 */
    function hideSpeech() {
      clearSpeechTimer();
      speechShown = null;
      if (!speechEl) return;
      try { speechEl.style.display = 'none'; } catch { /* ignore */ }
    }

    /** 彻底移除：清定时器 + 清文本 + 从 shadow root 摘掉（快照 null / teardown）。 */
    function removeSpeech() {
      clearSpeechTimer();
      speechShown = null;
      const el = speechEl;
      speechEl = null;
      if (!el) return;
      try { el.style.display = 'none'; } catch { /* ignore */ }
      try { el.textContent = ''; } catch { /* ignore */ }
      try { if (el.parentNode) el.parentNode.removeChild(el); } catch { /* ignore */ }
    }

    function placeSpeech() {
      // 木牌/💤 不进渲染器的帧循环，借所有「pose 变了」的调用点（拖拽/抛掷/提交）一起跟手。
      placeSign();
      placeSleep();
      if (!speechEl || speechEl.style.display === 'none') return;
      let b = null;
      try { if (renderer && typeof renderer.bounds === 'function') b = renderer.bounds(); } catch { b = null; }
      const placed = spgMountSpeechPlacement(b, currentPose, spgMountViewport(), speechSize());
      if (!placed) return;
      try {
        speechEl.style.left = placed.left + 'px';
        speechEl.style.top = placed.top + 'px';
      } catch { /* 位置失败下一拍再试 */ }
    }

    /**
     * 每份快照同步气泡：有 speech 且 serverNow < until → 显示；否则移除。
     * 同一句（text+until 都没变）不重设文本、不重置本地定时器；定时器按
     * until - (Date.now()+offset) 换算成本地时间，到点先隐藏，下一份快照再收尾。
     */
    function syncSpeech(snap) {
      const rec = spgMountSpeech(snap);
      if (!rec) {
        if (speechShown || speechEl) removeSpeech();
        return;
      }
      const el = ensureSpeechEl();
      if (!el) return;
      if (!speechShown || speechShown.text !== rec.text || speechShown.until !== rec.until || speechShown.image !== rec.image) {
        try {
          if (!rec.image) {
            // 纯文本走 textContent：保留换行，也让桩 DOM 的 textContent 语义保持一致。
            el.textContent = rec.text;
          } else {
            el.textContent = '';
            const img = document.createElement('img');
            img.src = rec.image;
            img.alt = '';
            img.draggable = false;
            img.style.display = 'block';
            img.style.maxWidth = '160px';
            img.style.maxHeight = '130px';
            img.style.borderRadius = '8px';
            img.style.marginBottom = rec.text ? '5px' : '0';
            el.appendChild(img);
            if (rec.text) {
              const span = document.createElement('span');
              span.textContent = rec.text;
              el.appendChild(span);
            }
          }
          el.style.display = 'block';
        } catch {
          return;
        }
        speechShown = rec;
        clearSpeechTimer();
        const delay = rec.until - (Date.now() + offset);
        if (delay <= 0) {
          hideSpeech();
          return;
        }
        speechTimer = setTimeout(() => {
          speechTimer = 0;
          hideSpeech();
        }, delay);
      } else if (el.style.display === 'none') {
        el.style.display = 'block';
      }
      placeSpeech();
    }

    // ── S3 出门木牌 / 归来休息（DOM，不进 canvas）────────────────────────
    //
    // 为什么是 DOM 而不是画进 canvas：木牌要跟着 pose（拖拽/抛掷/缩放）走，却和帧图集
    // 重绘无关；画进 canvas 就得挤进 84-runtime 的绘制管线，还要为「没有宠物」再发明
    // 一套图集/帧。DOM 只吃 pose 的 x%/y%/scale，宠物回来时把 canvas 恢复即可，
    // 渲染器完全不销毁（回来不重载图集、不失帧）。
    //
    // 出门真相来自 /state 的 travel 投影：/runtime 快照只讲渲染事实，没有 travel 字段。
    // 所以这里低频拉一次 /state（只读，不 POST），把 travel 缓存下来供纯函数 spgAwayView 使用。

    /** 木牌样式：shadow 内自建（30-css 管不到 shadow root），只影响我们自己的节点。 */
    function ensureAwayStyle() {
      if (awayStyle && awayStyle.parentNode) return awayStyle;
      try { awayStyle = shadow.querySelector('[data-spg-away-style]'); } catch { awayStyle = null; }
      if (awayStyle) return awayStyle;
      try {
        awayStyle = document.createElement('style');
        awayStyle.setAttribute('data-spg-away-style', '');
        awayStyle.textContent = [
          // 木牌本体：深棕木纹 + 米色描边 + 两颗钉子；锚点与宠物一致（底边中点 = pose 点）。
          '[data-spg-sign]{position:absolute;z-index:2147482980;width:184px;height:120px;',
          'box-sizing:border-box;pointer-events:auto;cursor:grab;touch-action:none;user-select:none;',
          'transform-origin:50% 100%;display:none;',
          'font-family:"Microsoft YaHei UI","PingFang SC",sans-serif;}',
          '[data-spg-sign].spg-sign-dragging{cursor:grabbing!important;}',
          '[data-spg-sign].spg-sign-dragging .spg-sign-board{animation:none;box-shadow:0 18px 34px rgba(0,0,0,.5),inset 0 0 0 2px rgba(255,236,205,.2),inset 0 0 20px rgba(0,0,0,.42);}',
          '[data-spg-sign] .spg-sign-board{position:absolute;inset:0;border-radius:10px;',
          'background:linear-gradient(180deg,rgba(255,235,205,.16),rgba(0,0,0,.26)),',
          'repeating-linear-gradient(90deg,#5b3a22 0 16px,#543420 16px 22px,#603e26 22px 38px);',
          'border:3px solid #d9c49a;',
          'box-shadow:0 12px 26px rgba(0,0,0,.42),inset 0 0 0 2px rgba(255,236,205,.16),inset 0 0 20px rgba(0,0,0,.42);',
          'transform-origin:50% 8%;animation:spg-sign-sway 5s ease-in-out infinite;}',
          // 头像徽章：生图是圆形米色底的贴纸，直接当圆形头像用（JPEG 没有透明通道，圆底反而正好）。
           '[data-spg-sign] .spg-sign-face{position:absolute;left:50%;top:-48px;width:88px;height:88px;',
          'margin-left:-44px;border-radius:50%;object-fit:cover;background:#f6ecd8;',
          'border:3px solid #f1e3c6;box-shadow:0 4px 10px rgba(0,0,0,.35),inset 0 0 0 1px rgba(90,60,30,.18);',
          'pointer-events:none;user-select:none;-webkit-user-drag:none;filter:drop-shadow(0 3px 6px rgba(0,0,0,.28));}',
          '[data-spg-sign] .spg-sign-nail{position:absolute;top:9px;width:9px;height:9px;border-radius:50%;',
          'background:radial-gradient(circle at 35% 30%,#f2e7cd,#9a8664 55%,#5a4a32);',
          'box-shadow:0 1px 2px rgba(0,0,0,.55);}',
          '[data-spg-sign] .spg-sign-nail-left{left:11px;}',
          '[data-spg-sign] .spg-sign-nail-right{right:11px;}',
          '[data-spg-sign] .spg-sign-text{position:absolute;inset:0;display:flex;flex-direction:column;',
          'align-items:center;justify-content:center;gap:4px;text-align:center;line-height:1.15;padding-top:26px;}',
          '[data-spg-sign] .spg-sign-title{font-size:26px;font-weight:800;letter-spacing:3px;',
          'color:#f7ecd7;text-shadow:0 2px 0 rgba(0,0,0,.5);}',
          '[data-spg-sign] .spg-sign-day{font-size:20px;font-weight:700;letter-spacing:1px;',
          'color:#f0d9ae;text-shadow:0 1px 0 rgba(0,0,0,.45);}',
          // 很轻的钟摆：绕上沿转 ±1.2°，5s 一个来回；系统要求减少动态时直接停。
          '@keyframes spg-sign-sway{0%,100%{transform:rotate(-1.2deg)}50%{transform:rotate(1.2deg)}}',
          // 归来休息的小 💤：同样吃 pose 锚点，但抬到宠物头顶上方（见 placeSleep）。
          '[data-spg-sleep]{position:absolute;z-index:2147482981;pointer-events:none;display:none;',
          'font:700 34px/1 "Microsoft YaHei UI","PingFang SC",sans-serif;color:#fff;',
          'text-shadow:0 2px 5px rgba(0,0,0,.45);transform-origin:50% 100%;}',
          '@media (prefers-reduced-motion:reduce){[data-spg-sign] .spg-sign-board{animation:none;}}',
        ].join('');
        shadow.appendChild(awayStyle);
      } catch {
        awayStyle = null;
      }
      return awayStyle;
    }

    /**
     * 只用于验收截图的开发钩子：URL 带 ?spgAway=1[&spgDay=N] 时伪造「出门第 N 天」。
     *
     * 真旅行要改用户存档（3080 是正在用的实例，只读），所以截图验收只能走这里。
     * 全文件只有这一处读 location.search；没有任何 UI 会生成这些参数，正常页面永远不生效。
     */
    function devAwayTrip() {
      let search = '';
      try {
        search = typeof location !== 'undefined' && location && typeof location.search === 'string'
          ? location.search : '';
      } catch {
        return null;
      }
      // 登录 token 跳转可能清空 search；验收用 hash（#spgAway=1&spgDay=2）同样认。
      if ((!search || search.indexOf('spgAway') < 0)) {
        try {
          if (location && typeof location.hash === 'string' && location.hash.indexOf('spgAway') >= 0) {
            search = '?' + location.hash.replace(/^#/, '');
          }
        } catch { /* ignore */ }
      }
      if (!search || search.indexOf('spgAway') < 0) return null;
      let away = false;
      let day = 1;
      for (const part of search.replace(/^\?/, '').split('&')) {
        const eq = part.indexOf('=');
        const key = eq < 0 ? part : part.slice(0, eq);
        let value = '';
        if (eq >= 0) {
          try { value = decodeURIComponent(part.slice(eq + 1)); } catch { value = ''; }
        }
        if (key === 'spgAway' && (value === '1' || value === 'true')) away = true;
        if (key === 'spgDay') {
          const n = parseInt(value, 10);
          if (Number.isFinite(n) && n > 0) day = n;
        }
      }
      if (!away) return null;
      return {
        status: 'away',
        day,
        resting: false,
        city: { id: 'dev', name: '验收城', country: '', continent: '', deep: false },
      };
    }

    /** 当前 travel 投影：验收钩子 > 本拍 /runtime 快照（将来可能带）> 最近一次 /state。 */
    function currentTravelView(snap) {
      const dev = devAwayTrip();
      if (dev) return { trip: dev };
      if (snap && snap.travel && typeof snap.travel === 'object') return snap.travel;
      if (latest && latest.travel && typeof latest.travel === 'object') return latest.travel;
      return travelView;
    }

    /** 木牌 DOM：懒创建一次；样式/层级见 ensureAwayStyle。 */
    function ensureSignEl() {
      if (signEl && signEl.parentNode) return signEl;
      try { signEl = shadow.querySelector('[data-spg-sign]'); } catch { signEl = null; }
      if (signEl) {
        // StrictMode 重跑 effect 时复用了 shadow/direct stage：把「第 N 天」的引用找回来。
        try { signDayEl = signEl.querySelector('.spg-sign-day'); } catch { signDayEl = null; }
        return signEl;
      }
      ensureAwayStyle();
      try {
        const el = document.createElement('div');
        el.setAttribute('data-spg-sign', '');
        const board = document.createElement('div');
        board.className = 'spg-sign-board';
        const left = document.createElement('span');
        left.className = 'spg-sign-nail spg-sign-nail-left';
        const right = document.createElement('span');
        right.className = 'spg-sign-nail spg-sign-nail-right';
        const face = document.createElement('img');
        face.className = 'spg-sign-face';
        face.alt = '';
        face.draggable = false;
        // 版本号必须跟着素材换：同名文件 + 长缓存会让浏览器一直用旧图（2026-12-13 踩过）。
        face.src = API + '/travel/art/desk-sign-head.jpg?v=4';
        const text = document.createElement('div');
        text.className = 'spg-sign-text';
        const title = document.createElement('span');
        title.className = 'spg-sign-title';
        title.textContent = '出门啦';
        const day = document.createElement('span');
        day.className = 'spg-sign-day';
        text.appendChild(title);
        text.appendChild(day);
        board.appendChild(left);
        board.appendChild(right);
        board.appendChild(face);
        board.appendChild(text);
        el.appendChild(board);
        // 右键落在木牌上时，文档级「点外部关闭」不能先把菜单关掉；pointerdown 先停冒泡，
        // 再让 contextmenu 决定开/关（toggle 语义与宠物身上的右键一致）。
        el.addEventListener('pointerdown', onSignPointerDown);
        el.addEventListener('pointermove', onSignPointerMove);
        el.addEventListener('pointerup', onSignPointerUp);
        el.addEventListener('pointercancel', onSignPointerUp);
        el.addEventListener('dblclick', onSignDoubleClick);
        el.addEventListener('contextmenu', onSignContextMenu);
        stage.appendChild(el);
        signEl = el;
        signDayEl = day;
      } catch {
        signEl = null;
        signDayEl = null;
      }
      return signEl;
    }

    /** 归来休息的 💤：便宜的小 DOM，不占 canvas 叠加层（那个 zzz 是另一套语义）。 */
    function ensureSleepEl() {
      if (sleepEl && sleepEl.parentNode) return sleepEl;
      try { sleepEl = shadow.querySelector('[data-spg-sleep]'); } catch { sleepEl = null; }
      if (sleepEl) return sleepEl;
      ensureAwayStyle();
      try {
        const el = document.createElement('div');
        el.setAttribute('data-spg-sleep', '');
        el.setAttribute('aria-hidden', 'true');
        el.textContent = '💤';
        stage.appendChild(el);
        sleepEl = el;
      } catch {
        sleepEl = null;
      }
      return sleepEl;
    }

    function onSignPointerDown(evt) {
      try { if (evt && typeof evt.stopPropagation === 'function') evt.stopPropagation(); } catch { /* ignore */ }
      // 右键留给 contextmenu 菜单；只用左键拖。
      if (evt && evt.button != null && evt.button !== 0) return;
      if (!signEl || signDrag) return;
      try {
        const scale = spgMountNum(currentPose.scale, 1) > 0 ? currentPose.scale : 1;
        const curLeft = parseFloat(signEl.style.left);
        const curTop = parseFloat(signEl.style.top);
        signDrag = {
          pointerId: evt.pointerId,
          startX: spgMountNum(evt.clientX, 0),
          startY: spgMountNum(evt.clientY, 0),
          left: isFinite(curLeft) ? curLeft : (spgMountNum(currentPose.x, 0.5) * (window.innerWidth || 0)),
          top: isFinite(curTop) ? curTop : (spgMountNum(currentPose.y, 0.92) * (window.innerHeight || 0)),
          moved: false,
          scale,
        };
        try { if (signEl.setPointerCapture && evt.pointerId != null) signEl.setPointerCapture(evt.pointerId); } catch { /* ignore */ }
        try { signEl.classList.add('spg-sign-dragging'); } catch { /* ignore */ }
      } catch { signDrag = null; }
    }

    /** 拖动夹取：整块木牌（含头顶头像 44）留在视口内；返回底边中点。 */
    function signClampPos(cx, cy, scale, vw, vh) {
      return spgMountSignClamp(cx, cy, scale, vw, vh);
    }

    function onSignPointerMove(evt) {
      if (!signDrag || !signEl) return;
      try {
        const dx = spgMountNum(evt.clientX, 0) - signDrag.startX;
        const dy = spgMountNum(evt.clientY, 0) - signDrag.startY;
        if (!signDrag.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
        signDrag.moved = true;
        const vw = window.innerWidth || 0;
        const vh = window.innerHeight || 0;
        const p = signClampPos(signDrag.left + dx, signDrag.top + dy, signDrag.scale, vw, vh);
        signEl.style.left = p.x + 'px';
        signEl.style.top = p.y + 'px';
        awayPosKey = p.x.toFixed(1) + '|' + p.y.toFixed(1) + '|' + signDrag.scale.toFixed(4);
        try { if (evt.cancelable) evt.preventDefault(); } catch { /* ignore */ }
      } catch { /* ignore */ }
    }

    function onSignPointerUp(evt) {
      if (!signDrag || !signEl) return;
      try {
        if (signEl.releasePointerCapture && evt && evt.pointerId != null) signEl.releasePointerCapture(evt.pointerId);
      } catch { /* ignore */ }
      try { signEl.classList.remove('spg-sign-dragging'); } catch { /* ignore */ }
      if (signDrag.moved) {
        try {
          const vw = window.innerWidth || 1;
          const vh = window.innerHeight || 1;
          const r = signEl.getBoundingClientRect();
          signSavedPos = { x: Math.max(0, Math.min(1, (r.left + r.width / 2) / vw)), y: Math.max(0, Math.min(1, r.bottom / vh)) };
          try { window.localStorage.setItem(SIGN_POS_KEY, JSON.stringify(signSavedPos)); } catch { /* ignore */ }
        } catch { /* ignore */ }
      }
      signDrag = null;
    }

    /** 双击木牌：回到“跟着猪走”的默认位置（并忘掉拖动记忆）。 */
    function onSignDoubleClick(evt) {
      try { if (evt && typeof evt.preventDefault === 'function') evt.preventDefault(); } catch { /* ignore */ }
      signSavedPos = null;
      signDrag = null;
      try { window.localStorage.removeItem(SIGN_POS_KEY); } catch { /* ignore */ }
      awayPosKey = '';
      placeSign();
    }

    /** 木牌右键 = 出门期间的菜单入口（宠物 canvas 已隐藏，没有别的可点目标）。 */
    function onSignContextMenu(evt) {
      try { if (evt && typeof evt.preventDefault === 'function') evt.preventDefault(); } catch { /* ignore */ }
      try { if (evt && typeof evt.stopPropagation === 'function') evt.stopPropagation(); } catch { /* ignore */ }
      toggleMenu(spgMountNum(evt && evt.clientX, 0), spgMountNum(evt && evt.clientY, 0));
    }

    /** 木牌文字/属性只在「第几天/在哪」变化时写：10Hz 快照不能反复改 textContent。 */
    function applySignText(el, view) {
      const key = view.day + '|' + view.cityName;
      if (key === awayTextKey) return;
      awayTextKey = key;
      const tip = view.cityName
        ? '小猪在' + view.cityName + '，按住木牌可拖动 · 双击归位；右键：猪猪食堂 / 旅行'
        : '小猪出门啦，按住木牌可拖动 · 双击归位；右键：猪猪食堂 / 旅行';
      try {
        if (signDayEl) signDayEl.textContent = '第 ' + view.day + ' 天';
        el.setAttribute('title', tip);
        el.setAttribute('aria-label', tip);
        el.setAttribute('data-spg-day', String(view.day));
        el.setAttribute('data-spg-city', view.cityName);
      } catch { /* 文本写失败不影响下一拍 */ }
    }

    /** 木牌跟 pose：和宠物同一锚点（x%/y% + translate(-50%,-100%)），尺寸随 pose.scale（= display.scale）。 */
    function placeSign() {
      if (!signEl || signEl.style.display === 'none') return;
      if (signDrag) return;
      const scale = spgMountNum(currentPose.scale, 1) > 0 ? currentPose.scale : 1;
      const x = spgMountNum(currentPose.x, 0.5);
      const y = spgMountNum(currentPose.y, 0.92);
      // 木牌比宠物大（184×120 + 头顶 44），宠物可以贴在屏幕边缘，木牌不能：
      // 放在最上面时整块会被顶出视口，玩家既看不到木牌也拖不回来。
      const vw = window.innerWidth || 0;
      const vh = window.innerHeight || 0;
      const px = signSavedPos ? signSavedPos.x * vw : x * vw;
      const py = signSavedPos ? signSavedPos.y * vh : y * vh;
      const clamped = signClampPos(px, py, scale, vw, vh);
      const cx = clamped.x;
      const cy = clamped.y;
      const key = cx.toFixed(1) + '|' + cy.toFixed(1) + '|' + scale.toFixed(4);
      if (key === awayPosKey) return;
      awayPosKey = key;
      try {
        signEl.style.left = cx + 'px';
        signEl.style.top = cy + 'px';
        // transform-origin 在底边中点：先按中心缩放会飘起来，必须在底边缩放再平移。
        signEl.style.transform = 'translate(-50%,-100%) scale(' + scale + ')';
      } catch { /* 位置写失败下一拍再试 */ }
    }

    /**
     * 💤 跟 pose：锚点同木牌，但「宠物上方」才是对的落点——
     * 用 renderer.bounds().h * scale 把标记抬到宠物头顶，再按需求向上偏 8px。
     * bounds 还没就绪时退回纯 8px（不会把标记写到屏幕外）。
     */
    function placeSleep() {
      if (!sleepEl || sleepEl.style.display === 'none') return;
      const scale = spgMountNum(currentPose.scale, 1) > 0 ? currentPose.scale : 1;
      const x = spgMountNum(currentPose.x, 0.5);
      const y = spgMountNum(currentPose.y, 0.92);
      let petH = 0;
      try {
        const b = renderer && typeof renderer.bounds === 'function' ? renderer.bounds() : null;
        petH = spgMountNum(b && b.h, 0) * scale;
      } catch { petH = 0; }
      const key = x.toFixed(5) + '|' + y.toFixed(5) + '|' + scale.toFixed(4) + '|' + petH.toFixed(2);
      if (key === sleepPosKey) return;
      sleepPosKey = key;
      try {
        sleepEl.style.left = (x * 100) + '%';
        sleepEl.style.top = petH > 0
          ? 'calc(' + (y * 100) + '% - ' + petH.toFixed(2) + 'px)'
          : (y * 100) + '%';
        sleepEl.style.transform = 'translate(-50%,-100%) translateY(-8px) scale(' + scale + ')';
      } catch { /* ignore */ }
    }

    /**
     * 每份 /runtime 快照（以及 /state 回来时）同步木牌：
     *   away → 藏 canvas、显示木牌；
     *   其它 → 藏木牌、恢复 canvas（只切 display，渲染器/图集/姿态都不动，所以位置不跳）；
     *   resting 且非 away → 显示 💤。
     */
    function syncAway(snap) {
      if (!wasEnabled || fightActive) return;
      const view = spgAwayView({ travel: currentTravelView(snap) });
      const changed = view.away !== awayView.away || view.sleeping !== awayView.sleeping;
      awayView = view;
      // 旅游开始：敲键盘模式必须让路（先退出，不恢复默认鲨猪；木牌照常显示）。
      if (view.away && bongoActive) stopBongo(false);

      const canvas = petCanvas();
      try {
        if (canvas && canvas.style) {
          if (view.away) {
            if (canvas.style.display !== 'none') canvas.style.display = 'none';
          } else if (canvas.style.display === 'none') {
            canvas.style.display = '';
          }
        }
      } catch { /* ignore */ }

      if (view.away) {
        const el = ensureSignEl();
        if (el) {
          applySignText(el, view);
          // CSS 默认 display:none（避免先闪一下空木牌），所以显示时显式写 block。
          if (el.style.display !== 'block') el.style.display = 'block';
          // placeSign 自己按 pose 去重：位置没变就不写 style（10Hz 快照不能反复触发布局）。
          placeSign();
        }
      } else if (signEl && signEl.style.display !== 'none') {
        try { signEl.style.display = 'none'; } catch { /* ignore */ }
      }

      if (view.sleeping) {
        const el = ensureSleepEl();
        if (el) {
          if (el.style.display !== 'block') el.style.display = 'block';
          placeSleep();
        }
      } else if (sleepEl && sleepEl.style.display !== 'none') {
        try { sleepEl.style.display = 'none'; } catch { /* ignore */ }
      }

      // 菜单项集合随 away 变化：已经开着的菜单不能留下上一套 label，直接关掉让用户重开。
      if (changed && menu) closeMenu();
    }

    /**
     * 拉一次 /state 只取 travel（+ 顺手刷新勿扰文案）。失败静默、按原节奏重试：
     * 旧服务端没有 travel 时 spgAwayView 会当成「在家」，宠物照常渲染。
     */
    function fetchTravel() {
      if (travelTimer) {
        try { clearTimeout(travelTimer); } catch { /* ignore */ }
        travelTimer = 0;
      }
      // 运行时关闭时没有宠物也没有木牌：不轮询（handle 第一次 enabled 会把它启起来）。
      if (stopped || !wasEnabled) return;
      const gen = generation;
      let request;
      try {
        // 必须带超时：fetch 挂起不返回时，下面的 timer 重排永远不会执行，木牌会永久冻结。
        // 超时是防"fetch 挂起把定时器链断掉"；但 vm/老浏览器可能没有 AbortSignal.timeout，
        // 缺了也不能让整个轮询抛错（否则勿扰状态永远读不到）。
        const opts = { cache: 'no-store' };
        try {
          if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') opts.signal = AbortSignal.timeout(6000);
        } catch { /* 没有就算了 */ }
        request = fetch(API + '/travel/tick', opts);
      } catch {
        scheduleTravel();
        return;
      }
      Promise.resolve(request).then((response) => {
        if (!response || !response.ok) throw new Error('HTTP ' + (response && response.status));
        return response.json();
      }).then((tick) => {
        if (stopped || gen !== generation) return;
        travelTries = 0;
        // /travel/tick 只给 trip：拼成和以前一样的形状，syncAway / spgAwayView 不用改。
        travelView = tick && tick.trip ? { trip: tick.trip } : null;
        menuDnd = !!(tick && tick.dnd);
        // 旧宿主没有桌面进程状态。先证实能启动，再让网页让位。
        if (!latest?.desktop && typeof tick?.desktop === 'boolean') {
          if (tick.desktop && !desktopModeOn) void openDesktop(false);
          if (!tick.desktop && desktopModeOn) syncDesktopVisibility(false);
        }
        try {
          syncAway(latest);
          if (menu) applyMenuDndLabel();
        } catch { /* 下一拍 /runtime 还会再同步 */ }
        scheduleTravel();
      }).catch(() => {
        if (stopped || gen !== generation) return;
        // 读不到就按当前节奏重试，绝不影响宠物渲染；连续失败时只 warn 一次，
        // travelView 保持上一次已知值（否则会被误判成"在家"）。
        travelTries += 1;
        if (travelTries === 3) { try { console.warn('[sharkpig-games] 读不到旅行状态，继续重试'); } catch { /* ignore */ } }
        scheduleTravel();
      });
    }

    /** /state 的轮询节奏：在家 6s、外出 3s（早点看到归来）、后台 20s（省电）。 */
    function scheduleTravel(delay) {
      if (stopped || !wasEnabled) return;
      if (travelTimer) {
        try { clearTimeout(travelTimer); } catch { /* ignore */ }
        travelTimer = 0;
      }
      const wait = typeof delay === 'number'
        ? delay
        : (pageHidden() ? 20000 : (awayView.away || awayView.sleeping ? 3000 : 6000));
      travelTimer = setTimeout(fetchTravel, Math.max(500, wait));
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
          // R70 动作菜单：按 4 个语义大类聚类（系统专属动作已过滤）；面板自身滚动，不撑出视口。
          '[data-spg-menu][data-spg-menu-actions]{min-width:220px;max-width:300px;max-height:72vh;overflow-y:auto;padding:6px 6px 8px;}',
          '[data-spg-menu] .spg-menu-title{position:sticky;top:0;z-index:1;padding:4px 8px 6px;',
          'font-weight:700;color:#ffd98a;background:rgba(43,32,24,.98);}',
          '[data-spg-menu] .spg-menu-group{margin:6px 0 2px;padding:2px 8px;font-size:11px;',
          'font-weight:700;letter-spacing:.5px;color:#b9a58b;}',
          '[data-spg-menu] .spg-menu-action{padding:5px 9px;font-size:12px;white-space:normal;}',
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
      if (bongoActive && bongoCtrl) return bongoCtrl.hitTest(evt);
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
      const label = spgMountMenuItems(menuDnd).find((x) => x.indexOf('勿扰') >= 0) || '';
      let item = null;
      try { item = menu.el.querySelector('[data-spg-menu-item="dnd"]'); } catch { item = null; }
      if (!item || !label) return;
      item.textContent = label;
      item.setAttribute('data-spg-label', label);
    }

    /**
     * 打开菜单时先读当前 /state：既刷新勿扰文案，也顺手刷新 travel（复用同一次请求）。
     * 失败就沿用上一次（label 只影响文案，服务端按「勿扰」关键字切换）。
     */
    function refreshMenuDnd() {
      fetchTravel();
    }

    function positionMenu(el, clientX, clientY, estW, estH) {
      const vp = spgMountViewport();
      const pad = 8;
      // w/h 既是最初粗估（先挡住插入瞬间），也会被 attachMenu 用排版后的实测 rect 再传一次；纯视觉，不参与状态。
      const w = spgMountNum(estW, 190);
      const h = spgMountNum(estH, 140);
      let x = spgMountNum(clientX, pad);
      let y = spgMountNum(clientY, pad);
      if (vp.w > 0) x = Math.max(pad, Math.min(x, vp.w - w - pad));
      if (vp.h > 0) y = Math.max(pad, Math.min(y, vp.h - h - pad));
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
      const actionName = item.getAttribute('data-spg-action') || '';
      if (actionName) {
        // R70：动作菜单只做本地预览，不发宿主请求、不写存档。
        closeMenu();
        playActionPreview(actionName);
        return;
      }
      if (item.getAttribute('data-spg-menu-item') === 'actions') {
        const rect = menu && menu.el ? menu.el.getBoundingClientRect() : null;
        openActionMenu(rect ? rect.left : 0, rect ? rect.top : 0);
        return;
      }
      if (item.getAttribute('data-spg-menu-item') === 'whisper') {
        closeMenu();
        try {
          fetch(API + '/whisper', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: '{}',
          }).catch(() => { /* 弹不出气泡就算了 */ });
        } catch { /* ignore */ }
        return;
      }
      if (item.getAttribute('data-spg-menu-item') === 'fight') {
        // 不进 /menu/action、不打开面板：同一页、同一只猪直接进入游戏态。
        closeMenu();
        startFight();
        return;
      }
      if (item.getAttribute('data-spg-menu-item') === 'bongo') {
        // 本地视图切换，不进 /menu/action：默认鲨猪和敲键盘模式只能存在一个。
        closeMenu();
        if (bongoActive) stopBongo(true);
        else startBongo();
        return;
      }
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

    function attachMenu(el, clientX, clientY, estW, estH) {
      menu = { el };
      positionMenu(el, clientX, clientY, estW, estH);
      // 估算尺寸只挡「刚插入」那一瞬。挂进 shadow 后已有真实排版：动作菜单的
      // max-height:72vh 在大视口（1354 高≈975）远大于 estH=540；只按估算夹 top，
      // 菜单会从光标继续往下伸出屏幕底部（用户 2026-12-25 截图）。用实测 rect 再夹一次。
      try {
        const r = typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : null;
        if (r && spgMountNum(r.width, 0) >= 1 && spgMountNum(r.height, 0) >= 1) {
          positionMenu(el, clientX, clientY, r.width, r.height);
        }
      } catch { /* 取不到真实排版时保留估算夹取 */ }
      try {
        el.addEventListener('pointerdown', stopMenuEvent);
        el.addEventListener('contextmenu', onMenuContextMenu);
        el.addEventListener('click', onMenuClick);
        document.addEventListener('pointerdown', onMenuDocumentPointerDown);
        document.addEventListener('contextmenu', onMenuDocumentContextMenu);
        document.addEventListener('keydown', onMenuDocumentKeyDown);
      } catch { /* 监听失败时菜单仍可见，至少能点 */ }
    }

    function openMenu(clientX, clientY) {
      if (fightActive) return;
      // 右键时先停在当前落点，避免菜单开着、宠物还在背后弹。
      stopFlight(true);
      ensureMenuStyle();
      let el = null;
      try {
        el = document.createElement('div');
        el.setAttribute('data-spg-menu', '');
        el.setAttribute('role', 'menu');
        // 出门期间只留食堂/旅行；类型由文案推导，菜单项顺序变化时不再错位。
        const items = spgMenuItemsFor(menuDnd, awayView.away, bongoActive);
        items.forEach((label, index) => {
          const kind = spgMountMenuItemKind(label);
          const item = document.createElement('button');
          item.setAttribute('type', 'button');
          item.setAttribute('data-spg-menu-item', kind || 'item-' + index);
          item.setAttribute('data-spg-label', label);
          item.setAttribute('role', 'menuitem');
          item.textContent = label;
          el.appendChild(item);
        });
        shadow.appendChild(el);
      } catch {
        return;
      }
      attachMenu(el, clientX, clientY, 190, 170);
      refreshMenuDnd();
    }

    /**
     * R70 动作菜单：列出图集里可预览的素材动作（label 用原 webm 片段名），
     * 按 4 个语义大类聚类（日常/互动/工作/招牌）；系统专属的「状态」「进食」整组与两段回味不给用户自由选（见
     * spgMountActionMenuVisible）。点击只做本地预览，不发宿主请求。
     */
    function openActionMenu(clientX, clientY) {
      // fight-* 是战斗专用帧序列；「状态」「进食」整组与两段回味只由系统机制触发。
      const names = spgMountActionMenuNames(atlas && atlas.actions);
      if (!names.length) return;
      ensureMenuStyle();
      closeMenu();
      let el = null;
      try {
        el = document.createElement('div');
        el.setAttribute('data-spg-menu', '');
        el.setAttribute('data-spg-menu-actions', '');
        el.setAttribute('role', 'menu');
        const title = document.createElement('div');
        title.className = 'spg-menu-title';
        title.textContent = '动作 · ' + names.length + ' 段';
        el.appendChild(title);
        const groups = new Map();
        for (const name of names) {
          const entry = atlas.actions[name] || {};
          const label = spgMountActionLabel(name, entry);
          const dash = label.indexOf('-');
          const group = dash > 0 ? label.slice(0, dash) : label;
          const key = spgMountActionMenuCluster(name, label);
          if (!groups.has(key)) groups.set(key, []);
          groups.get(key).push({ name, label, text: dash > 0 ? label.slice(dash + 1) : label, group });
        }
        const rank = (k) => { const i = SPG_ACTION_MENU_CLUSTER_ORDER.indexOf(k); return i < 0 ? SPG_ACTION_MENU_CLUSTER_ORDER.length : i; };
        for (const key of [...groups.keys()].sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : 1))) {
          const head = document.createElement('div');
          head.className = 'spg-menu-group';
          head.textContent = key;
          el.appendChild(head);
          const prefixOrder = SPG_ACTION_MENU_CLUSTER_PREFIX_ORDER[key] || [];
          const members = groups.get(key).slice().sort((a, b) => {
            const ai = prefixOrder.indexOf(a.group); const bi = prefixOrder.indexOf(b.group);
            return (ai < 0 ? prefixOrder.length : ai) - (bi < 0 ? prefixOrder.length : bi);
          });
          for (const it of members) {
            const btn = document.createElement('button');
            btn.setAttribute('type', 'button');
            btn.setAttribute('role', 'menuitem');
            btn.className = 'spg-menu-action';
            btn.setAttribute('data-spg-action', it.name);
            btn.setAttribute('data-spg-label', it.label);
            btn.textContent = it.text;
            el.appendChild(btn);
          }
        }
        shadow.appendChild(el);
      } catch {
        return;
      }
      attachMenu(el, clientX, clientY, 300, 540);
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
      if (!renderer || dragState || flight) return;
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
      // 5 个移动 clip 都要平滑；转向等不位移动作走 null（setPose 会立刻清掉过渡）。
      const moving = !!(snap && snap.intent && spgMountIsMoveAction(snap.intent.action));
      try {
        renderer.setPose(currentPose, moving ? { transitionMs: SPG_WALK_SMOOTH_MS } : null);
      } catch { /* pose 坏了就沿用上一帧姿态 */ }
    }

    // ── R4.1/R4.2 叠加层：快照 overlay + effects → 一张列表 → renderer.setOverlay ──
    /** 快照里想要的食物 key（R4.1）；没有/不是 food 返回空串。 */
    function overlayFoodKey(snap) {
      const ov = snap && snap.overlay && typeof snap.overlay === 'object' ? snap.overlay : null;
      return ov && ov.kind === 'food' && typeof ov.key === 'string' && ov.key ? ov.key : '';
    }

    /** 快照里是否有睡意 zzz（R4.2）：effects 数组里存在 kind === 'zzz'。 */
    function overlayWantsZzz(snap) {
      const effects = snap && Array.isArray(snap.effects) ? snap.effects : [];
      for (const effect of effects) {
        if (effect && typeof effect === 'object' && effect.kind === 'zzz') return true;
      }
      return false;
    }

    /** 当前渲染器 bounds；没就绪返回 null（下一拍再试，不先清掉已有列表）。 */
    function overlayBounds() {
      let b = null;
      try { if (typeof renderer.bounds === 'function') b = renderer.bounds(); } catch { b = null; }
      return b && spgMountNum(b.w, 0) > 0 && spgMountNum(b.h, 0) > 0 ? b : null;
    }

    /**
     * 列表签名：只由「真的能画出来的部分」决定，同签名的 10Hz 快照不重复 setOverlay。
     * 两项都没有时返回空串（= 需要 setOverlay(null)），不能退化成 '|'。
     */
    function overlaySignature(foodKey, hasZzz) {
      const parts = [];
      if (foodKey) parts.push('food:' + foodKey);
      if (hasZzz) parts.push('zzz');
      return parts.join('|');
    }

    /** 取消直接喂的下落动画（不直接改画布；调用方决定清空或重画）。 */
    function stopDirectFeed() {
      const rec = directFeed;
      if (!rec) return;
      directFeed = null;
      if (!rec.raf) return;
      try {
        if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rec.raf);
        else clearTimeout(rec.raf);
      } catch { /* ignore */ }
    }

    /** 清空渲染器叠加层（快照两项都没有 / teardown / 进入游戏态）。 */
    function clearOverlay() {
      stopDirectFeed();
      overlayAppliedSig = '';
      if (renderer && typeof renderer.setOverlay === 'function') {
        try { renderer.setOverlay(null); } catch { /* 下一拍快照还会再清 */ }
      }
    }

    /**
     * 直接喂逐帧叠层：真实浏览器里由 Panels 的 `.spg-fly`（body z41）从屏幕高处掉落，这里只用
     * canvas 补 zzz；`.spg-fly` 没起来时（旧宿主/测试）才退回 canvas 内食物（layer:'over'）。
     */
    function applyDirectFeedFrame(rec, tSec) {
      const b = overlayBounds();
      if (!b) return;
      let domFly = false;
      try { domFly = typeof window !== 'undefined' && window.__spgDomFly === true; } catch { /* ignore */ }
      const items = [];
      if (!rec.ended && !domFly) {
        const food = spgMountDirectFoodOverlay(b, rec.foodImg, '', tSec);
        if (food) items.push({ ...food, layer: 'over' });
      }
      if (rec.zzzImg) {
        const zzz = spgMountZzzOverlay(b);
        if (zzz) items.push({ image: rec.zzzImg, x: zzz.x, y: zzz.y, w: zzz.w, h: zzz.h, alpha: zzz.alpha, layer: 'over' });
      }
      try { renderer.setOverlay(items); } catch { /* 下一帧/下一拍再试 */ }
    }

    /**
     * 直接喂的逐帧动画。t 以 overlay.at（宿主开始进食的时钟）为 0，用 offset 对齐到本地时钟；
     * rAF 在结束前持续 setOverlay，[食物(over), zzz(over)] 每帧重算。结束后保留 zzz 并由
     * 快照同步继续修正，直到 overlay 过期 / 换 action。
     */
    function startDirectFeed(snap, foodImg, zzzImg) {
      stopDirectFeed();
      const ov = snap.overlay && typeof snap.overlay === 'object' ? snap.overlay : {};
      const rec = {
        key: String(ov.key || ''),
        at: spgMountNum(ov.at, 0),
        foodImg,
        zzzImg,
        ended: false,
        raf: 0,
      };
      const frame = () => {
        if (directFeed !== rec) return;
        rec.raf = 0;
        if (stopped) { directFeed = null; return; }
        const tSec = Math.max(0, (Date.now() + offset - rec.at) / 1000);
        if (tSec >= SPG_DIRECT_FEED_FX.endSec) {
          rec.ended = true;
          applyDirectFeedFrame(rec, tSec);
          return;
        }
        applyDirectFeedFrame(rec, tSec);
        try {
          rec.raf = typeof requestAnimationFrame === 'function'
            ? requestAnimationFrame(frame)
            : setTimeout(frame, 16);
        } catch { directFeed = null; }
      };
      directFeed = rec;
      overlayAppliedSig = '';
      frame();
    }

    /** 加载食物的 /pic/<key>.png：按 key 缓存、失败 5s 退避；成功后按最新快照重画。 */
    function ensureFoodImage(key) {
      if (foodImages[key] || foodLoadingKey === key) return;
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
        // 加载期间快照可能已经切走/过期：只按「当前仍想要」的食物重画，避免过期竞态。
        if (latest && overlayFoodKey(latest) === key) syncOverlay(latest);
      }).catch(() => {
        if (stopped || gen !== generation) return;
        if (foodLoadingKey === key) foodLoadingKey = '';
        foodRetryAt[key] = Date.now() + 5000;   // 静默失败，5s 内不再重试同一张
      });
    }

    /**
     * 快照 overlay + effects → 渲染器叠加列表。
     * - 普通进食/食材图：食物 layer:'under'、zzz layer:'over'；快照没有的那项就移除。
     * - 直接喂（action=进食-张嘴接食）：走 rAF 下落动画（见 startDirectFeed），
     *   不再用「一张静态食物图挂 6 秒」；DND 把 action 顶掉时动画也按 overlay 继续到结束。
     * - 图片按 key 缓存，加载失败静默并按 key 退避 5s（绝不每 100ms 重试）。
     * - 同一份普通列表只 setOverlay 一次（10Hz 快照不能反复重画）；列表清空时 setOverlay(null)。
     */
    function syncOverlay(snap) {
      // 旧 84-runtime 产物没有 setOverlay：直接跳过，不影响其余渲染。
      if (!renderer || typeof renderer.setOverlay !== 'function') return;
      const foodKey = overlayFoodKey(snap);
      if (foodKey) ensureFoodImage(foodKey);
      const zzzImg = overlayWantsZzz(snap) ? spgMountZzzSprite() : null;
      const foodImg = foodKey ? foodImages[foodKey] : null;
      const action = snap && snap.intent && typeof snap.intent.action === 'string' ? snap.intent.action : '';
      const ovAt = snap && snap.overlay && typeof snap.overlay === 'object' ? spgMountNum(snap.overlay.at, 0) : 0;
      const directWanted = !!foodKey && action === SPG_DIRECT_EAT_ACTION;
      const currentDirect = !!(directFeed && foodKey && directFeed.key === foodKey && directFeed.at === ovAt);
      if ((directWanted || currentDirect) && foodImg) {
        if (!currentDirect) {
          startDirectFeed(snap, foodImg, zzzImg);
        } else {
          directFeed.foodImg = foodImg;
          directFeed.zzzImg = zzzImg;
          // 落幕帧已经画完：下落的 rAF 已停，但 DND/mood 的 zzz 仍可能变，随快照补一次。
          if (directFeed.ended) applyDirectFeedFrame(directFeed, SPG_DIRECT_FEED_FX.endSec);
        }
        return;
      }
      if (directFeed) {
        stopDirectFeed();
        clearOverlay();
      }
      // 食物图还没到时先画 zzz；食物到了签名变化，再补一张完整列表。
      const nextSig = overlaySignature(foodImg ? foodKey : '', !!zzzImg);
      if (nextSig === overlayAppliedSig) return;
      const b = overlayBounds();
      if (!b) return;   // bounds 还没就绪：下一拍再试
      if (!nextSig) {
        clearOverlay();
        return;
      }
      const items = spgMountOverlayItems(b, foodImg, zzzImg, action);
      try { renderer.setOverlay(items); } catch { return; }
      overlayAppliedSig = nextSig;
    }

    function handleInput(event) {
      if (stopped || fightActive || !event || typeof event !== 'object') return;
      try {
        if (event.type === 'click') { clickFeedback(); spgMountPostInput('click'); return; }
        if (event.type === 'contextmenu') { toggleMenu(event.x, event.y); return; }
        if (event.type === 'drag') { onDrag(event); return; }
        if (event.type === 'dragend') { onDragEnd(); return; }
      } catch { /* 输入处理异常不能冒到渲染 */ }
    }

    /** 渲染器只发增量 dx/dy：挂载层累积成绝对 client 位移，再换算成归一化 pose。 */
    function onDrag(event) {
      const vp = spgMountViewport();
      if (!(vp.w > 0) || !(vp.h > 0)) return;
      const nowAt = Date.now();
      if (!dragState) {
        // 拖拽开始：从当前本地姿态起算（可能是刚摆好还没回显的位置）。
        stopFlight();
        dragState = { dx: 0, dy: 0, base: { ...currentPose }, lastAt: nowAt, lastMoveAt: nowAt, vx: 0, vy: 0 };
      }
      const dx = spgMountNum(event.dx, 0);
      const dy = spgMountNum(event.dy, 0);
      dragState.dx += dx;
      dragState.dy += dy;
      // 事件可能合并/同毫秒到达：速度用最小 8ms 采样，避免除以 0 得到天文数字。
      const dt = Math.max(0.008, (nowAt - dragState.lastAt) / 1000);
      dragState.lastAt = nowAt;
      dragState.lastMoveAt = nowAt;
      const nvx = Math.max(-3.2, Math.min(3.2, (dx / vp.w) / dt));
      const nvy = Math.max(-3.2, Math.min(3.2, (dy / vp.h) / dt));
      dragState.vx = dragState.vx * 0.55 + nvx * 0.45;
      dragState.vy = dragState.vy * 0.55 + nvy * 0.45;
      const next = spgMountPoseFromDelta(dragState.base, dragState.dx, dragState.dy, vp);
      if (!next) return;
      const clamped = clampPoseToLimits(next);
      currentPose = clamped;
      try { renderer.setPose(clamped); } catch { /* ignore */ }
      placeSpeech();   // 拖动期间气泡跟着宠物走（不重新排定时器）
    }

    function physicsEnabled() {
      try {
        if (typeof window !== 'undefined' && typeof window.__spgPhysicsOn === 'boolean') return window.__spgPhysicsOn;
      } catch { /* ignore */ }
      return true;
    }

    /**
     * 宠物身体的真实可活动边界（不是锚点 0..1）。
     * pose 是脚底锚点：脚可以接近底边，但头顶/左右身体不能被裁掉；边界用
     * renderer.bounds() 的 anchorX/anchorY 与 display.scale 算，避免“飞到屏幕外”。
     */
    function petLimits() {
      const vp = spgMountViewport();
      let b = null;
      try { b = renderer && typeof renderer.bounds === 'function' ? renderer.bounds() : null; } catch { b = null; }
      return spgMountPetLimits(b, vp, currentPose.scale || 1)
        || { left: 0.04, right: 0.96, top: 0.18, floor: 0.96 };
    }

    function clampPoseToLimits(pose) {
      const lim = petLimits();
      if (!lim) return pose;
      return {
        ...pose,
        x: Math.max(lim.left, Math.min(lim.right, pose.x)),
        y: Math.max(lim.top, Math.min(lim.floor, pose.y)),
      };
    }

    function commitPose(finalPose) {
      optimistic = finalPose;
      optimisticUntil = Date.now() + 1800;
      try { if (renderer) renderer.setPose(finalPose); } catch { /* ignore */ }
      placeSpeech();
      spgMountPostInput({
        type: 'pose',
        x: finalPose.x,
        y: finalPose.y,
        flip: finalPose.flip === true,
        build: spgMountBuildId(),
      });
    }

    /** 停止飞行；可选把最后位置写回宿主。 */
    function stopFlight(commit) {
      if (flightRaf) {
        try { cancelAnimationFrame(flightRaf); } catch { /* ignore */ }
        flightRaf = 0;
      }
      const was = flight;
      flight = null;
      try { if (stage) stage.removeAttribute('data-spg-fly'); } catch { /* ignore */ }
      if (commit && was) commitPose({ ...currentPose });
      return was;
    }

    /**
     * R71 物理：dragend 带速度就起飞。模型是纯表现层的短抛物线：
     * 重力 + 空气阻力 + 身体边界反弹，落稳后只写一次 pose。
     * 边界用脚底锚点的真实身体范围，避免飞到屏幕外只剩半只猪。
     */
    function startFlight(vx, vy) {
      if (!renderer) return false;
      const lim = petLimits();
      if (!lim) return false;
      const speed = Math.hypot(vx, vy);
      // 太轻的拖拽只算放位置；真正甩出去才起飞。
      if (!(speed >= 0.42)) return false;
      const cap = 2.6;
      let svx = Math.max(-cap, Math.min(cap, vx));
      let svy = Math.max(-cap, Math.min(cap, vy));
      const x = Math.max(lim.left, Math.min(lim.right, currentPose.x));
      const y = Math.max(lim.top, Math.min(lim.floor, currentPose.y));
      // 站在地面往下/平甩时，先给一个向上的起跳冲量；否则会在第一帧撞地，
      // 看起来像“拖了一下就卡住”，而不是抛出去。
      if (y >= lim.floor - 0.012 && svy > -0.2) {
        svy = -Math.max(1.0, Math.min(1.35, Math.abs(svx) * 0.3));
      }
      flight = {
        vx: svx, vy: svy, left: lim.left, right: lim.right, top: lim.top, floor: lim.floor,
        wallHits: 0, groundHits: 0, restFrames: 0,
        last: performance.now(), start: performance.now(),
      };
      currentPose = { ...currentPose, x, y };
      try {
        if (stage) stage.setAttribute('data-spg-fly', '1');
        renderer.setPose(currentPose);
        // 睡着被甩出去：顺手唤醒（宿主 react），否则整段飞行还是躺着的睡姿，看起来像尸体在飞。
        const action = latest && latest.intent && latest.intent.action;
        // 强制情绪现在分两套片：faint 仍走 sleep，full 走「状态-好饱-循环」；两者被拖飞都唤醒。
        // wake:true → 拖飞唤醒的合成 click，只叫醒睡姿，不算「点我一下」的 pet.click 委托事件。
        if (action === 'sleep' || action === '状态-好饱-循环') void spgMountPostInput({ type: 'click', wake: true });
      } catch { /* ignore */ }

      // 参数对齐 dsh-pet：重力 1400px/s²（按视口高度归一化）、恢复 0.78、
      // 接触面切向摩擦 2.5/s。宠物像弹球一样在四壁之间弹，而不是落地就停。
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
        let nx = currentPose.x + flight.vx * dt;
        let ny = currentPose.y + flight.vy * dt;

        if (nx < flight.left) {
          nx = flight.left;
          flight.vx = Math.abs(flight.vx) * REST;
          flight.wallHits += 1;
        } else if (nx > flight.right) {
          nx = flight.right;
          flight.vx = -Math.abs(flight.vx) * REST;
          flight.wallHits += 1;
        }
        if (ny < flight.top) {
          ny = flight.top;
          flight.vy = Math.abs(flight.vy) * REST;
          flight.wallHits += 1;
        }
        if (ny >= flight.floor) {
          ny = flight.floor;
          const impact = Math.abs(flight.vy);
          const tangent = Math.abs(flight.vx);
          if ((impact < 0.07 && tangent < 0.06) || flight.restFrames >= 3) {
            currentPose = { ...currentPose, x: nx, y: flight.floor, flip: flight.vx < 0 ? true : currentPose.flip };
            try { if (renderer && typeof renderer.squash === 'function') renderer.squash(); } catch { /* ignore */ }
            stopFlight(true);
            return;
          }
          flight.vy = -impact * REST;
          flight.vx *= Math.max(0, 1 - GROUND_FRICTION * dt);
          flight.groundHits += 1;
          flight.restFrames += 1;
          try { if (renderer && typeof renderer.squash === 'function') renderer.squash(); } catch { /* ignore */ }
        } else {
          flight.restFrames = 0;
        }

        const flip = Math.abs(flight.vx) > 0.08
          ? (flight.vx > 0 ? false : true)
          : currentPose.flip;
        currentPose = { ...currentPose, x: nx, y: ny, flip };
        try { renderer.setPose(currentPose); } catch { /* ignore */ }
        placeSpeech();

        const age = (nowT - flight.start) / 1000;
        if (age > 8) {
          // 最多 8 秒；不瞬移，停在当前（通常已接近地面）并写回。
          currentPose = { ...currentPose, x: nx, y: Math.max(flight.top, Math.min(flight.floor, ny)), flip };
          stopFlight(true);
          return;
        }
        flightRaf = requestAnimationFrame(step);
      };
      flightRaf = requestAnimationFrame(step);
      return true;
    }

    /**
     * dragend：唯一允许的“客户端主动写位置”。
     * 提交 {type:'pose', x, y, flip, build}，**不带 scale**：尺寸是服务端配置（ADR-002 §2.1）。
     * 等回显期间不被旧快照顶回。
     */
    function onDragEnd() {
      if (!dragState) return;
      const finalPose = { ...currentPose };
      // 松手前已经停住超过 140ms：这次是“放位置”，不是“甩出去”。
      const stale = Date.now() - (dragState.lastMoveAt || dragState.lastAt || 0) > 140;
      const vx = stale ? 0 : dragState.vx;
      const vy = stale ? 0 : dragState.vy;
      dragState = null;
      // R71：带速度就抛出去；轻放/关闭物理仍走原来的“落点即写”。
      if (physicsEnabled() && startFlight(vx, vy)) return;
      commitPose(clampPoseToLimits(finalPose));
    }

    /** 关闭/卸载共用：销毁渲染器、关菜单、清画面状态、恢复 dsh-pet。 */
    function teardown() {
      ++desktopVersion;
      if (desktopWin) void closeDesktop();
      syncDesktopVisibility(false);
      generation += 1;
      try {
        if (typeof runtimePetRect === 'function' && globalThis.__spgRuntimePetRect === runtimePetRect) {
          delete globalThis.__spgRuntimePetRect;
        }
      } catch { /* ignore */ }
      try { stopFight(false); } catch { /* ignore */ }
      try { stopBongo(false); } catch { /* ignore */ }
      closeMenu();
      stopFlight(false);
      dragState = null;
      optimistic = null;
      optimisticUntil = 0;
      placementDone = false;
      currentPose = { x: 0.5, y: 0.92, scale: 1, flip: false };
      atlasLoading = false;
      latest = null;
      lastPlayKey = '';
      lastObservedKey = '';
      lastPlayKeyAt = 0;
      wasEnabled = false;
      foodLoadingKey = '';
      // 先显式清叠加层（destroy 也会清空，这里保证 teardown 的语义可单独验证）。
      clearOverlay();
      removeSpeech();
      // S3：停掉 /state 轮询并摘掉木牌/💤 的引用（DOM 随 clearStage 一起清）。
      if (travelTimer) { try { clearTimeout(travelTimer); } catch { /* ignore */ } travelTimer = 0; }
      travelView = null;
      awayView = { away: false, sleeping: false, day: 0, cityName: '' };
      try { if (signEl && signEl.parentNode) signEl.parentNode.removeChild(signEl); } catch { /* ignore */ }
      try { if (sleepEl && sleepEl.parentNode) sleepEl.parentNode.removeChild(sleepEl); } catch { /* ignore */ }
      signEl = null;
      signDayEl = null;
      sleepEl = null;
      awayPosKey = '';
      awayTextKey = '';
      sleepPosKey = '';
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
          suspendAttribute: 'data-spg-travel-open',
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
          if (previewUntil > Date.now()) {
            // 动作预览期间：吞掉快照的 play，但记住 key；预览定时器到点后回播最新 intent。
            lastPlayKey = playKey;
            lastObservedKey = playKey;
            lastPlayKeyAt = Date.now();
          } else {
            renderer.play(presentationIntent(snap.intent));
            lastPlayKey = playKey;
            // 渲染器晚就绪时补播也算“新动作”：空闲计时从这一刻重新开始，轮询回 10Hz。
            lastObservedKey = playKey;
            lastPlayKeyAt = Date.now();
          }
        }
        syncOverlay(snap);
        // 图集异步就绪时也立刻补一次木牌状态：否则出门状态下新 canvas 会先露脸最多一拍。
        syncAway(snap);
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

    /* ── 打鲨猪：同一只猪进入游戏态 ────────────────────────────────── */
    function setFightPetVisual(style) {
      const canvas = petCanvas();
      if (!canvas || !canvas.style || !style) return;
      try {
        if (style.opacity !== undefined) canvas.style.opacity = String(style.opacity);
        if (style.filter !== undefined) canvas.style.filter = String(style.filter);
      } catch { /* ignore */ }
    }

    /**
     * 进入游戏态：不新建窗口/iframe，不复制一只猪。
     * 把当前 renderer、当前姿态和同一个 shadow root 交给 83-fight.js；
     * 游戏期间挂载层暂停宿主快照对姿态/动作的覆盖（fightActive 门）。
     */
    function startFight() {
      if (stopped || !renderer || fightActive || !wasEnabled) return false;
      if (!globalThis.SPG_FIGHT_UI || typeof globalThis.SPG_FIGHT_UI.create !== 'function') return false;
      const scale = Number(currentPose.scale) > 0 ? Number(currentPose.scale) : (spgMountDisplayScale(latest) || 1);
      try { stopFlight(false); } catch { /* ignore */ }
      closeMenu();
      try { stopPreview(); } catch { /* ignore */ }
      try { removeSpeech(); } catch { /* ignore */ }
      clearOverlay();
      try {
        const layer = globalThis.SPG_FIGHT_UI.create({
          shadow,
          renderer,
          api: API,
          atlasBase,
          basePose: { x: currentPose.x, y: currentPose.y, scale, flip: currentPose.flip === true },
          getViewport: spgMountViewport,
          clockNow: () => Date.now() + offset,
          onExit: () => stopFight(),
          setPetVisual: setFightPetVisual,
        });
        fightLayer = layer;
        fightActive = true;
        try { stage.setAttribute('data-spg-fight', '1'); } catch { /* ignore */ }
        try {
          globalThis.__spgFight = {
            isActive: () => fightActive,
            debug: () => (fightLayer ? fightLayer.debug() : null),
            stop: () => stopFight(),
          };
        } catch { /* ignore */ }
        return true;
      } catch (err) {
        fightActive = false;
        fightLayer = null;
        warn('打鲨猪启动失败', err);
        return false;
      }
    }

    /**
     * 退出游戏态。restore=false 用于挂载层 teardown（renderer 即将销毁）。
     * 结束时恢复宿主快照的姿态/动作/叠层/气泡，并且把 canvas 的临时滤镜与透明度清掉。
     */
    function stopFight(restore = true) {
      const layer = fightLayer;
      const was = fightActive;
      fightLayer = null;
      fightActive = false;
      if (layer) {
        try { layer.destroy(); } catch { /* ignore */ }
      }
      try { if (stage) stage.removeAttribute('data-spg-fight'); } catch { /* ignore */ }
      try { setFightPetVisual({ opacity: 1, filter: '' }); } catch { /* ignore */ }
      try { delete globalThis.__spgFight; } catch { /* ignore */ }
      if (!restore || (!was && !layer)) return;
      if (!stopped && renderer && latest) {
        try {
          if (latest.intent && typeof latest.intent === 'object') {
            renderer.play(presentationIntent(latest.intent));
            const key = spgMountPlayKey(latest.intent);
            if (key) { lastPlayKey = key; lastObservedKey = key; }
            lastPlayKeyAt = Date.now();
          }
          syncPose(latest);
          syncOverlay(latest);
          syncAway(latest);
          syncSpeech(latest);
        } catch { /* 下一拍宿主快照会再恢复 */ }
      }
    }

    /* ── 敲键盘模式（bongo）：与默认鲨猪互斥，旅游时禁用 ───────────────── */
    function bongoAnchorRect() {
      const vp = spgMountViewport();
      const c = petCanvas();
      let r = null;
      try { if (c && typeof c.getBoundingClientRect === 'function') r = c.getBoundingClientRect(); } catch { r = null; }
      if (r && r.width > 40 && r.height > 20) return r;
      const width = Math.min(420, Math.max(180, (vp.w || 440) - 32));
      return { left: Math.max(8, (vp.w || 0) - 24 - width), top: 100, width, height: width * 236.25 / 420 };
    }

    /**
     * 进入敲键盘模式：先在 shadow root 里挂 bongo；成功后藏起默认鲨猪（同一时间只留一个）。
     * 默认 renderer 在进入后被销毁（不继续在后台排 rAF），退出时用最新快照重建。
     */
    async function startBongo() {
      if (stopped || !wasEnabled || bongoActive || bongoStarting || fightActive || awayView.away || desktopModeOn) return false;
      if (!globalThis.SPG_BONGO || typeof globalThis.SPG_BONGO.create !== 'function') return false;
      closeMenu();
      try { stopFlight(false); } catch { /* ignore */ }
      try { stopPreview(); } catch { /* ignore */ }
      try { removeSpeech(); } catch { /* ignore */ }
      try { clearOverlay(); } catch { /* ignore */ }
      const rect = bongoAnchorRect();
      bongoDragPose = null;
      const epoch = ++bongoEpoch;
      bongoStarting = true;
      let ctrl = null;
      try {
        ctrl = await globalThis.SPG_BONGO.create({
          shadow,
          api: API,
          rect,
          getViewport: spgMountViewport,
          warn,
          onDragStart: () => { bongoDragPose = { ...currentPose }; },
          onDragEnd: (info) => {
            const startPose = bongoDragPose;
            bongoDragPose = null;
            if (!info || !info.moved || !startPose || !bongoActive) return;
            const vp = spgMountViewport();
            const x = Math.max(0, Math.min(1, startPose.x + ((Number(info.dx) || 0) / Math.max(1, vp.w || 0))));
            const y = Math.max(0, Math.min(1, startPose.y + ((Number(info.dy) || 0) / Math.max(1, vp.h || 0))));
            const pose = { ...startPose, x, y };
            currentPose = pose;
            optimistic = pose;
            optimisticUntil = Date.now() + 1800;
            try { commitPose(pose); } catch { /* 下一拍 /runtime 仍保留旧位置；位置写入为尽力而为 */ }
          },
        });
      } catch (err) {
        warn('敲键盘模式挂载失败', err);
      }
      if (epoch !== bongoEpoch || stopped || !wasEnabled || fightActive || awayView.away || desktopModeOn) {
        bongoStarting = false;
        try { if (ctrl) ctrl.close(); } catch { /* ignore */ }
        return false;
      }
      bongoStarting = false;
      if (!ctrl) return false;
      bongoCtrl = ctrl;
      bongoActive = true;
      try { if (stage) stage.style.display = 'none'; } catch { /* ignore */ }
      try { if (root.removeAttribute) root.setAttribute('data-spg-bongo', '1'); } catch { /* ignore */ }
      // 销毁默认鲨猪渲染器：它不再在后台空转；退出时用 latest 重新 createFromAtlas。
      if (renderer) {
        try { renderer.destroy(); } catch { /* ignore */ }
        renderer = null;
      }
      return true;
    }

    /**
     * 退出敲键盘模式。restore=false 用于切旅游/卸载：只删 bongo，不让默认鲨猪回来。
     * restore=true（菜单退出）会用 latest 重新走 handle()，从当前状态恢复默认鲨猪。
     */
    function stopBongo(restore = true) {
      const ctrl = bongoCtrl;
      bongoEpoch += 1;            // 取消在途 startBongo（await 后 epoch 不等于当前就 close）。
      bongoStarting = false;
      bongoCtrl = null;
      bongoDragPose = null;
      const was = bongoActive;
      bongoActive = false;
      try { if (ctrl) ctrl.close(); } catch { /* ignore */ }
      try { if (stage) stage.style.display = ''; } catch { /* ignore */ }
      try { if (root.removeAttribute) root.removeAttribute('data-spg-bongo'); } catch { /* ignore */ }
      if (!restore || stopped || !was) return;
      lastPlayKey = '';
      if (latest && wasEnabled) {
        try { handle(latest); } catch { /* 下一拍 /runtime 会再恢复 */ }
      }
    }

    try {
      globalThis.__spgBongo = {
        active: () => bongoActive,
        starting: () => bongoStarting,
        enter: startBongo,
        exit: () => stopBongo(true),
      };
    } catch { /* ignore */ }

    /** 处理一份 /runtime 快照。任何异常由调用方兜住，绝不进 React。 */
    function handle(snap) {
      if (!snap || typeof snap !== 'object') return;

      if (snap.enabled !== true) {
        if (wasEnabled || renderer) teardown();
        return;
      }

      if (skipForBuild(snap)) return;

      // 首次 enabled：/state 的低频轮询从这一刻开始（关闭期间它完全不发请求）。
      const firstEnabled = !wasEnabled;
      wasEnabled = true;
      latest = snap;
      if (firstEnabled) scheduleTravel(0);
      if (snap.atlas && typeof snap.atlas.base === 'string' && snap.atlas.base) atlasBase = snap.atlas.base;
      offset = spgMountClockOffset(snap, Date.now());
      // 敲键盘模式接管画面期间：/runtime 快照只记 latest 给退出后恢复用；别让默认鲨猪
      // 的 play/pose/overlay 再写进来（travel 仍由独立的 fetchTravel → syncAway 监视）。
      if (bongoActive) return;

      // 空闲退避只认 play key（action|at|mood）：首个 enabled 快照开始计时；
      // key 一变立刻刷新基线 → 下一拍 schedule 用 100ms 档。这里独立于渲染器是否就绪，
      // 因为 atlas 还在加载时也应该按“有新动作”保持 10Hz。
      const observedKey = spgMountPlayKey(snap.intent);
      if (observedKey && observedKey !== lastObservedKey) {
        lastObservedKey = observedKey;
        lastPlayKeyAt = Date.now();
      }
      if (!lastPlayKeyAt) lastPlayKeyAt = Date.now();
      // 移动动作（walk + 4 段移动 clip）可长达 5–7s+：持续刷新活跃基线，避免 3s 后被 250ms 的空闲退避卡成 4Hz。
      if (snap.intent && spgMountIsMoveAction(snap.intent.action)) lastPlayKeyAt = Date.now();

      ensureRenderer(snap);
      // 游戏态期间：宿主仍可更新 latest / atlas，但不能顶掉游戏自己控制的姿态与动作。
      if (fightActive) return;
      // 木牌只看 travel，不依赖渲染器：图集还没加载好也要先把宠物位置让给木牌。
      // 顺序放在 syncPose 之后，木牌才能用上这一拍刚同步好的 currentPose（回来时位置不跳）。
      syncPose(snap);
      syncAway(snap);
      if (!renderer) return;

      try {
        if (snap.intent && typeof snap.intent === 'object') {
          // 只有动作身份（action|at|mood）变了才重启动画；rev 每拍都变，不能当触发器。
          const playKey = spgMountPlayKey(snap.intent);
          if (playKey && playKey !== lastPlayKey) {
            if (previewUntil > Date.now()) {
              lastPlayKey = playKey;
            } else {
              renderer.play(presentationIntent(snap.intent));
              lastPlayKey = playKey;
            }
          }
        }
      } catch { /* play 失败下一拍还会再来 */ }

      syncOverlay(snap);
      syncSpeech(snap);
    }

    function schedule(delay) {
      if (stopped) return;
      if (timer) { clearTimeout(timer); timer = 0; }
      timer = setTimeout(poll, Math.max(16, delay));
    }

    /**
     * 按目标节奏排下一拍：扣掉本轮请求耗时，避免 100ms 叠上网络延迟。
     * 空闲 = 本拍处理完快照后，距最近一次 play key 变化已满 3s；hidden 优先（1s）。
     */
    function delayFor(enabled, startedAt) {
      const nowMs = Date.now();
      const hidden = pageHidden();
      const idle = spgMountIdle(enabled, hidden, lastPlayKeyAt, nowMs);
      const interval = spgMountInterval(enabled, hidden, idle);
      return Math.max(16, interval - (nowMs - startedAt));
    }

    function poll() {
      timer = 0;
      if (stopped) return;
      if (typeof fetch !== 'function') {
        warn('fetch 不可用，运行时轮询已停止');
        return;
      }

      const startedAt = Date.now();
      const requestVersion = desktopVersion;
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
          if (enabled && snap.desktop && requestVersion === desktopVersion) syncDesktop(snap.desktop, !wasEnabled);
          handle(snap);
        } catch { /* 单次快照处理失败按原节奏继续 */ }
        schedule(delayFor(enabled, startedAt));
      }).catch(() => {
        if (stopped) return;
        schedule(delayFor(false, startedAt));
      });
    }

    // 供 Panels 的 `.spg-fly` 定位：新运行时没有旧 `.dsh-pet-root`，按当前 pose 还原 640×360 源帧 rect。
    function runtimePetRect() {
      try {
        if (stopped || !renderer || !latest || latest.enabled !== true) return null;
        const b = overlayBounds();
        if (!b) return null;
        return spgMountPetSourceRect(b, currentPose, spgMountViewport());
      } catch {
        return null;
      }
    }
    try { globalThis.__spgRuntimePetRect = runtimePetRect; } catch { /* ignore */ }

    schedule(0);
    // 旅行状态另走低频 /state（与 10Hz 的 /runtime 分开，别把 45KB 的投影塞进渲染轮询）；
    // 第一个 enabled 快照到达时由 handle() 启动，运行时关闭期间不产生额外请求。

    return () => {
      stopped = true;
      if (window.__spgOpenDesktop === openDesktop) {
        delete window.__spgOpenDesktop;
        delete window.__spgCloseDesktop;
      }
      if (timer) { clearTimeout(timer); timer = 0; }
      teardown();
      removeWindowContext();
      // stage 本身随根 div 由 React 卸载；这里只清内容，StrictMode 重跑时可复用。
    };
  }, []);

  return h('div', {
    ref: rootRef,
    'aria-hidden': 'true',
    'data-spg-runtime-root': '1',
    style: {
      position: 'fixed',
      inset: 0,
      pointerEvents: 'none',
    },
  });
}
