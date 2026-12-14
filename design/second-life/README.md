# 它不在家的时候 · Travel V3 / V3.1

2026-12-14 起，右键「🍀 旅行」进入的不再是选城市/排路线/装行囊，而是 **「它不在家的时候」**。

- 你只留东西：门口小篮子最多两件；食物没被带走不扣库存。
- 它自己决定什么时候走、去哪、带不带；首趟 1–2 分钟后出发、在外 20–40 分钟，之后每趟 6 小时–4 天。
- 没有归期、没有倒计时、没有失败、没有途中选择题；归来物与记忆自动入库，拆包裹只是「看过」。
- 它寄回照片、同行的朋友/客人、小物件、自己的变化和约定；去过的地方会变成下一次的原因。
- 旧的四属性/100 城/路线系统不再出现在旅行主流程里；旧接口保留兼容。

产品与接口契约见 [`docs/TRAVEL-V3-SPEC.md`](../../docs/TRAVEL-V3-SPEC.md) 与 V3.1 增补 [`docs/TRAVEL-V3.1-SPEC.md`](../../docs/TRAVEL-V3.1-SPEC.md)。

## V3.1：轻文本、重手感与旅行邮局（2026-12-15）

- **默认只读一张照片 + 一句**：拆开包裹先看照片、题名和一句便条；其余短句、同行者、物件注脚、变化与约定在「翻开手账」里。首页/相册也减掉重复说明。
- **摆出来**：摆出的物件出现在在家/不在家场景的玄关小架上（最多 3 件）。
- **旅行邮局**：每次归来 +10 邮票；单抽 1 / 十连 10。44 张旅行卡：12 深度城 SSR「远方卡」/ 16 朋友 SR「旅伴卡」/ 16 物件 R「纪念卡」。SSR 3% / SR 17% / R 80%，10 抽内必得 SR+，60 抽内必得 SSR；本期远方 SSR 50% 当期，歪了下次必出；重复卡自动换邮票；起始送 10 邮票。
- 抽卡不改变它去哪、带什么、什么时候回来，也不加属性/战力/每日任务。

## 真机截图

这九张由真实宿主 `/state`、真实构建的 `lib/client.js`、真实 CSS 与真实素材生成，不是手绘 mock：

| 图 | 状态 |
|---|---|
| [home.png](home.png) | 在家：门口篮子、可留的东西与玄关摆件 |
| [away.png](away.png) | 不在家：空房间 + 途中寄来的明信片 |
| [return.png](return.png) | 归来：还没拆的包裹 |
| [story.png](story.png) | 默认手账：照片 + 题名 + 1 句 + 同伴/物件小图 + 翻开手账 |
| [story-open.png](story-open.png) | 翻开手账：短句、同行者、纪念物、变化与约定 |
| [memory.png](memory.png) | 记忆相册（卡片只剩照片/标题/日期） |
| [post.png](post.png) | 旅行邮局：本期远方、邮票、单抽/十连、SR+ 与 SSR 保底 |
| [gacha-ten.png](gacha-ten.png) | 十连结果：稀有度、NEW、重复换邮票、本次获得/余额 |
| [post-album.png](post-album.png) | 旅行邮册：44 张、筛选、已收集/未获得态 |

重新生成：

```powershell
node design/second-life/shots.mjs                    # 全部
node design/second-life/shots.mjs --only=post,gacha-ten
```

脚本会在系统临时目录创建一个独立 DSH_HOME，用 core 状态机推进几趟旅行，然后以无头 Chrome 打开本机预览页。
它不读/写用户存档，不启动/重启 3080，不依赖外网；不修改仓库里的任何其他文件，只重写本目录的 `*.png`。
`node design/second-life/shots.mjs --debug --scene=post` 会输出当前 DOM 到终端，便于排查预览页。
十连预览由真实 `core/second-life-gacha.js` 的 `drawGacha` 预计算（固定 seed），页面只回放「抽完后的快照 + pull」。
并发开发时可用 `SPG_SHOT_CLIENT` 指向一份私有 `client.js` 构建，避免被别处重构建覆盖。

## 新增素材

- 16 个朋友头像（`assets/travel/v3/friend-*.jpg`，512×512）
- 16 个可带回物件（`assets/travel/v3/object-*.jpg`，512×512）
- 4 张无角色场景：`scene-home.jpg` / `scene-away.jpg` / `scene-return.jpg` / `scene-post.jpg`（960×600）
- 生成脚本：[`design/scene/gen-second-life.mjs`](../scene/gen-second-life.mjs)
- Seedream 模型：`doubao-seedream-5-0-pro-260628`；素材共 36 张、约 1.72 MB。
- `/life/art/*` 允许素材名中的下划线（`friend-tram_cat.jpg`、`object-toy_cat.jpg` 等），仍拒绝路径穿越。

故事文字由 `core/second-life-content.js` 提供，可选的明信片口吻由 `adapters/dsh/life-llm.js` 在运行时按已知事实重写；
模型不可用时保留人工模板，不阻塞玩法。

## 相关代码

- 状态机与内容：`core/second-life.js`、`core/second-life-content.js`
- 抽卡与保底：`core/second-life-gacha.js`
- 只读投影：`core/second-life-view.js`
- 宿主接线：`lib/second-life-host.js`、`adapters/dsh/life-routes.js`
- 手账 UI：`lib/client/parts/87-away.js`、`lib/client/parts/31-away-css.js`
- 测试：`test/core/second-life*.test.mjs`、`test/integration/second-life.test.mjs`、`test/integration/life-gacha.test.mjs`、`test/client/away-panel.test.mjs`
