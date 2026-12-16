# 敲键盘模式（bongo）· DSH 页面 + 桌面窗

2026-12-16。把 dsh-pet helper 里的「敲键盘模式」接入鲨猪插件自己的右键菜单。

## 从哪进、怎么退

- 默认鲨猪的右键菜单末项新增 **⌨️ 敲键盘模式**（原 9 项 → 10 项）。
- 选择后默认鲨猪消失，同一个位置变成 612×354 WebGL 网格舞台的 bongo 鲨猪；
  同一时间只有一个画面（互斥）。进入时 `renderer.destroy()`，不是把默认鲨猪留在后台继续渲染。
- bongo 状态下的右键菜单只有 **⌨️ 退出敲键盘模式**，不走宿主 `/menu/action`，不写存档。
  退出后按最新 `/runtime` 快照重建默认鲨猪（`lastPlayKey` 清空以重播当前动作）。
- **旅游互斥**：`travel.trip.status === 'away'` 时菜单本来就只有「猪猪食堂 / 旅行」，没有 bongo 入口；
  若已经在 bongo 里并开始旅游，`syncAway` 会立刻 `stopBongo(false)` 并显示出门木牌。
  `stopBongo(false)` 只销毁 bongo，不把默认鲨猪叫回来，所以旅游期间不会出现两只。
- 打鲨猪与 bongo 也不并存：bongo 菜单没有打鲨猪入口；进入 bongo 前若在打鲨猪，菜单入口本身由 `fightActive` 挡住。
- **桌面窗里同一套菜单**：设置里打开「桌面模式」后，桌面透明窗右键默认鲨猪也有
  「⌨️ 敲键盘模式 / ⌨️ 退出敲键盘模式」和「关闭桌面」；桌面窗与网页同一时间只显示一份。
- **拖动**：在 bongo 身上按住左键拖 → 整个 canvas 跟手（限定在视口内）；松手把位移换成
  x/y 增量并在 1.8s 防回弹窗口内写 `/runtime/input {type:'pose'}`，之后退出 bongo 默认鲨猪也落在新位置。
  命中用场景的 `hitBox`，不是整个透明矩形。
- **固定大小**：不提供运行时缩放；bongo 宽度固定为进入时默认鲨猪 canvas 宽度的 **0.8 倍**
  （`SPG_BONGO_WIDTH_FACTOR`，高度按 16:9 舞台同比例）。独立宿主实测：默认 canvas 宽 293.98 → bongo 235.19。

## 桌面窗（真正脱离 DSH 页面）

- 网页那一份只是 `shell.overlay` 的 `RuntimeMount`。真正的 OS 桌面入口是「设置 → 桌面模式」
  → `POST /sharkpig-games/desktop/launch` → [desktop-shell](../assets/desktop-shell/main.cjs)。
- **鉴权**：DSH Web 现在对未带会话的 `/sharkpig-games/*` 返回 401。`desktop-routes.js` 把
  `/desktop/launch` 请求头上的 Cookie 放进子进程 env `SPG_DESKTOP_COOKIE`；桌面壳在
  `webRequest.onBeforeSendHeaders` 里只给 `http://127.0.0.1/*` / `localhost/*` 的请求注入它，
  然后才 `loadURL('/sharkpig-games/desktop')`。不注入时透明窗加载 401 页、没有
  `__spgDesktopHitAt`，所以永远鼠标穿透、看起来「桌面上什么都没有」。
- **唯一显示**：`/travel/tick` 增加 `desktop: settings.desktop`。主页面 tick 看到 true 时给
  `root` 设 `display:none` 隐藏网页那份；页面刷新后若设置仍为 true，会再调一次 `/desktop/launch`
  （已有实例由 desktop-routes 复用）。设置变 false（托盘关闭 / 设置里关闭）后恢复页面显示。
- **桌面页**：`/desktop` HTML 也加载 `/bongo/controller.js`（即同一份 `89b-bongo.js`，由
  `bongo-assets.js` 从 parts 目录读取），`desktop.js` 自己挂 bongo、接管 `__spgDesktopHitAt`、
  在桌面右键菜单里切 bongo / 退出；退出时销毁 bongo，用缓存的 atlas 重建默认 renderer。
  出门（away）时桌面 bongo 也被关闭并显示木牌。
- **桌面全局键鼠**：原生壳在 bongo 活跃时才启动 `assets/desktop-shell/global-keys.ps1`
  （Windows `GetAsyncKeyState` 轮询，不新增 npm 依赖），经 preload 的 `onGlobalInput` 送进
  `bongoCtrl.instance.press/release/mouse`。退出 bongo / away / 退出应用都会 stop 这个 helper；
  普通页面（非桌面窗）仍是页面聚焦时有效。

## 输入

- `89b-bongo.js` 在 bongo 活跃时用 `window.addEventListener(..., true)` 监听：
  `keydown/keyup`（`KeyboardEvent.code` → 场景 52 键）、`mousemove` → `pointer(x,y)`、
  `mousedown/mouseup` 左/右键 → 鼠标高亮；`blur` / `visibilitychange(hidden)` → reset。
- 这是**页面内**输入：DSH 标签页/窗口聚焦时有效，不改键、不 preventDefault，所以一边打字一边让鲨猪敲。
  它不是系统级 uiohook；dsh-pet helper 的 Electron 版仍然保留原来的系统级输入。
- `blur` 重置是为了避免切走时丢掉 keyup 卡键；页面重新聚焦后第一下按键就恢复。

## 文件

- `lib/client/parts/89b-bongo.js`：动态加载同源脚本、建 canvas、固定 0.8 倍宽度、页面输入转接、
  hitBox 命中、拖拽回调、关闭时清监听。
- `lib/client/parts/86-runtime-mount.js`：菜单项/标签、进入退出、hide stage、`renderer.destroy` 与恢复、
  `bongoCtrl.hitTest` 接管右键命中、`syncAway` 出门强制退出、`teardown` 清理。
- `assets/bongo/{bongo.js,bongo-scene.js,states/*.webp}`：来自 `_wt-bongo` 的 v6 场景（`0.16.1-arm-root`），
  10 层共 247,650 B + 两个脚本。
- `adapters/dsh/bongo-assets.js`：只读静态路由 `/sharkpig-games/bongo/...`，
  白名单 = 两个脚本 + 10 张 `states/*.webp` + `controller.js`；`routes.js` 只加一行 import 与一行调用。
- `assets/desktop/desktop.js`：桌面页默认渲染 + bongo 互斥、桌面右键菜单、拖拽写回、away。
- `assets/desktop-shell/{main.cjs,preload.cjs,global-keys.ps1}`：Cookie 注入、桌面全局键鼠桥。
- `adapters/dsh/desktop-routes.js`、`adapters/dsh/travel-routes.js`：Cookie 传入 / `desktop` tick 字段。

## 验证

- `node scripts/build-client.mjs --check`（`lib/client.js`、build json、harness 副本一致）。
- `node --test test/client/*.test.mjs`：194 项通过（含菜单/状态/旅游退出/拖动写回/桌面隐藏/按键纯函数断言）。
- `node --test test/integration/host.test.mjs`：71 项通过（新增静态路由没有破坏宿主契约）。
- 独立宿主 8788：`/sharkpig-games/bongo/{bongo.js,bongo-scene.js,states/base-idle.webp}` 200，未知名字 404。
- 无头 Chrome 真实 WebGL 冒烟：`SPG_BONGO.create` 后 `__bongoLast.__state()` 为
  `ready:true, renderer:'webgl-mesh-rig', version:'0.16.1-arm-root'`；`KeyQ` → `pressed:['Q']` 且 `base-press-left`；
  `mousemove` → pointerTarget、`mousedown` → mouse:['left']，`close()` 后 canvas 被移除。
  截图见 `_bongo-r2/review/games-bongo-smoke.png`。
- 独立宿主 `http://127.0.0.1:8788/sharkpig-games/desktop` 无头 Chrome 冒烟：默认 renderer 就绪 →
  右键菜单「⌨️ 敲键盘模式」→ bongo canvas 宽 235.19（0.8×293.98）、默认 renderer 销毁 →
  拖 60px/-30px 后 `/runtime` pose 变 `x≈0.5787, y≈0.8499` → 右键「⌨️ 退出敲键盘模式」→
  默认 renderer 重建、bongo canvas 移除；桌面页到了出门状态时 bongo 被自动关闭并显示木牌。
