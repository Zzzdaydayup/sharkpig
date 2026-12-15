# 敲键盘模式（bongo）· DSH 页面内集成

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

## 输入

- `89b-bongo.js` 在 bongo 活跃时用 `window.addEventListener(..., true)` 监听：
  `keydown/keyup`（`KeyboardEvent.code` → 场景 52 键）、`mousemove` → `pointer(x,y)`、
  `mousedown/mouseup` 左/右键 → 鼠标高亮；`blur` / `visibilitychange(hidden)` → reset。
- 这是**页面内**输入：DSH 标签页/窗口聚焦时有效，不改键、不 preventDefault，所以一边打字一边让鲨猪敲。
  它不是系统级 uiohook；dsh-pet helper 的 Electron 版仍然保留原来的系统级输入。
- `blur` 重置是为了避免切走时丢掉 keyup 卡键；页面重新聚焦后第一下按键就恢复。

## 文件

- `lib/client/parts/89b-bongo.js`：动态加载同源脚本、建 canvas、页面输入转接、关闭时清监听。
- `lib/client/parts/86-runtime-mount.js`：菜单项/标签、进入退出、hide stage、`renderer.destroy` 与恢复、
  `bongoCtrl.hitTest` 接管右键命中、`syncAway` 出门强制退出、`teardown` 清理。
- `assets/bongo/{bongo.js,bongo-scene.js,states/*.webp}`：来自 `_wt-bongo` 的 v6 场景（`0.16.1-arm-root`），
  10 层共 247,650 B + 两个脚本。
- `adapters/dsh/bongo-assets.js`：只读静态路由 `/sharkpig-games/bongo/...`，
  白名单 = 两个脚本 + 10 张 `states/*.webp`；`routes.js` 只加一行 import 与一行调用。

## 验证

- `node scripts/build-client.mjs --check`（`lib/client.js`、build json、harness 副本一致）。
- `node --test test/client/*.test.mjs`：192 项通过（含本分支新增的菜单/状态/旅游退出/按键纯函数断言）。
- `node --test test/integration/host.test.mjs`：71 项通过（新增静态路由没有破坏宿主契约）。
- 独立宿主 8788：`/sharkpig-games/bongo/{bongo.js,bongo-scene.js,states/base-idle.webp}` 200，未知名字 404。
- 无头 Chrome 真实 WebGL 冒烟：`SPG_BONGO.create` 后 `__bongoLast.__state()` 为
  `ready:true, renderer:'webgl-mesh-rig', version:'0.16.1-arm-root'`；`KeyQ` → `pressed:['Q']` 且 `base-press-left`；
  `mousemove` → pointerTarget、`mousedown` → mouse:['left']，`close()` 后 canvas 被移除。
  截图见 `_bongo-r2/review/games-bongo-smoke.png`。
