# 它不在家的时候 · Travel V3

2026-12-14 起，右键「🍀 旅行」进入的不再是选城市/排路线/装行囊，而是 **「它不在家的时候」**。

- 你只留东西：门口小篮子最多两件；食物没被带走不扣库存。
- 它自己决定什么时候走、去哪、带不带；首趟 1–2 分钟后出发、在外 20–40 分钟，之后每趟 6 小时–4 天。
- 没有归期、没有倒计时、没有失败、没有途中选择题；归来物与记忆自动入库，拆包裹只是「看过」。
- 它寄回照片、同行的朋友/客人、小物件、自己的变化和约定；去过的地方会变成下一次的原因。
- 旧的四属性/100 城/路线系统不再出现在旅行主流程里；旧接口保留兼容。

产品与接口契约见 [`docs/TRAVEL-V3-SPEC.md`](../../docs/TRAVEL-V3-SPEC.md)。

## 真机截图

这五张由真实宿主 `/state`、真实构建的 `lib/client.js`、真实 CSS 与真实素材生成，不是手绘 mock：

| 图 | 状态 |
|---|---|
| [home.png](home.png) | 在家：门口篮子与可以留的东西 |
| [away.png](away.png) | 不在家：空房间 + 途中寄来的明信片 |
| [return.png](return.png) | 归来：还没拆的包裹 |
| [story.png](story.png) | 拆开后：照片、它的短句、同行者、物件、变化 |
| [memory.png](memory.png) | 记忆相册 |

重新生成：

```powershell
node design/second-life/shots.mjs
```

脚本会在系统临时目录创建一个独立 DSH_HOME，用 core 状态机推进几趟旅行，然后以无头 Chrome 打开本机预览页。
它不读/写用户存档，不启动/重启 3080，不依赖外网；不修改仓库里的任何其他文件，只重写本目录的 `*.png`。
`node design/second-life/shots.mjs --debug` 会输出当前 DOM 到终端，便于排查预览页。

## 新增素材

- 16 个朋友头像（`assets/travel/v3/friend-*.jpg`，512×512）
- 16 个可带回物件（`assets/travel/v3/object-*.jpg`，512×512）
- 3 张无角色场景：`scene-home.jpg` / `scene-away.jpg` / `scene-return.jpg`（960×600）
- 生成脚本：[`design/scene/gen-second-life.mjs`](../scene/gen-second-life.mjs)
- Seedream 模型：`doubao-seedream-5-0-pro-260628`；素材共 35 张、约 1.65 MB。

故事文字由 `core/second-life-content.js` 提供，可选的明信片口吻由 `adapters/dsh/life-llm.js` 在运行时按已知事实重写；
模型不可用时保留人工模板，不阻塞玩法。

## 相关代码

- 状态机与内容：`core/second-life.js`、`core/second-life-content.js`
- 只读投影：`core/second-life-view.js`
- 宿主接线：`lib/second-life-host.js`、`adapters/dsh/life-routes.js`
- 手账 UI：`lib/client/parts/87-away.js`、`lib/client/parts/31-away-css.js`
- 测试：`test/core/second-life*.test.mjs`、`test/integration/second-life.test.mjs`、`test/client/away-panel.test.mjs`
