// =====================================================================
// W3b · 客户端挂载接线（86-runtime-mount.js）
//
// 把 W2 的帧图集渲染器（84-runtime.js，globalThis.SPG_RUNTIME.createRenderer）
// 接到 DSH 页面，影子模式：宿主默认关闭，打开后由本组件接管画面。
//
// 契约：
//   GET  API + '/runtime'       关闭 1s 轮询；打开 10Hz（document.hidden 降到 1s）
//   GET  <atlas.base>/atlas.json → SPG_RUNTIME.createRenderer({ container: stage, ... })
//   POST API + '/runtime/input' { type: 'click' }
//
// 播放判据：rev 每 100ms 都会变（宿主 tick），所以 play 只认
// `action + '|' + at + '|' + mood`；W1 之后同一个动作的 at 稳定等于 action.startedAt。
// rev 不参与播放，只可能用于调试/去重统计。
//
// 硬边界：
//   1) 不改 dsh-pet 任何文件；只往 document.head 插一条
//      `.dsh-pet-root{display:none!important}`，teardown 时删掉。
//   2) 所有 DOM/网络/渲染异常都在 effect 内吞掉，绝不冒到 React 渲染。
//   3) teardown 幂等：renderer.destroy() / 清 timer / 删隐藏样式 / 清 stage。
//   4) 页面隐藏时轮询降频到 1s（后台不耗电）；渲染器自己也会停 rAF。
//
// 纯函数（offset / playKey / URL / 间隔）挂在 globalThis.SPG_RUNTIME_MOUNT，
// 供 test/client/runtime-mount.test.mjs 在 vm 里直接测；它们不依赖 DOM/React。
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

/** 输入上报：只转发 click（feed 由面板/宿主走旧路径）。失败静默。 */
function spgMountPostInput(type) {
  try {
    fetch(API + '/runtime/input', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type }),
    }).catch(() => { /* 输入上报失败不影响画面 */ });
  } catch { /* fetch 同步抛错也不能影响渲染 */ }
}

/** 渲染器输入回调：click 上报；右键只打 debug（P1 不自建菜单）；drag/dragend 忽略。 */
function spgMountHandleInput(event) {
  try {
    if (!event || typeof event !== 'object') return;
    if (event.type === 'click') { spgMountPostInput('click'); return; }
    if (event.type === 'contextmenu') {
      try { console.debug('[sharkpig-games] 右键：P1 暂不自建菜单', event.x, event.y); } catch { /* ignore */ }
      return;
    }
    // drag / dragend：P1 不处理（姿态与位置都由宿主 intent/pose 驱动）
  } catch { /* 输入处理异常不能冒到渲染 */ }
}

try {
  globalThis.SPG_RUNTIME_MOUNT = {
    version: 'w3b-1',
    clockOffset: spgMountClockOffset,
    playKey: spgMountPlayKey,
    atlasUrl: spgMountAtlasUrl,
    imageUrl: spgMountImageUrl,
    interval: spgMountInterval,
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

    /** 关闭/卸载共用：销毁渲染器、清 timer 之外的画面状态、恢复 dsh-pet。 */
    function teardown() {
      generation += 1;
      atlasLoading = false;
      latest = null;
      lastPlayKey = '';
      wasEnabled = false;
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
          onInput: spgMountHandleInput,
        });
        made.mount();
        renderer = made;
        installHiddenStyle();
        if (snap.pose && typeof snap.pose === 'object') renderer.setPose(snap.pose);
        const playKey = spgMountPlayKey(snap.intent);
        if (playKey && playKey !== lastPlayKey) {
          renderer.play(snap.intent);
          lastPlayKey = playKey;
        }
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

    /** 处理一份 /runtime 快照。任何异常由调用方兜住，绝不进 React。 */
    function handle(snap) {
      if (!snap || typeof snap !== 'object') return;

      if (snap.enabled !== true) {
        if (wasEnabled || renderer) teardown();
        return;
      }

      wasEnabled = true;
      latest = snap;
      if (snap.atlas && typeof snap.atlas.base === 'string' && snap.atlas.base) atlasBase = snap.atlas.base;
      offset = spgMountClockOffset(snap, Date.now());

      ensureRenderer(snap);
      if (!renderer) return;

      try {
        if (snap.pose && typeof snap.pose === 'object') renderer.setPose(snap.pose);
      } catch { /* pose 坏了就沿用上一帧姿态 */ }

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
