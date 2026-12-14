# 它不在家的时候 · Travel V3 / V3.1 / V3.2 / V4

2026-12-14 起，右键「🍀 旅行」进入的不再是选城市/排路线/装行囊，而是 **「它不在家的时候」**。

- 你只留东西：门口小篮子最多两件；食物没被带走不扣库存。
- 它自己决定什么时候走、去哪、带不带；首趟 1–2 分钟后出发、在外 20–40 分钟，之后每趟 6 小时–4 天。
- 没有归期、没有倒计时、没有失败、没有途中选择题；归来物与记忆自动入库，拆包裹只是「看过」。
- 它寄回照片、同行的朋友/客人、小物件、自己的变化和约定；去过的地方会变成下一次的原因。
- 旧的四属性/100 城/路线系统不再出现在旅行主流程里；旧接口保留兼容。

产品与接口契约见 [`docs/TRAVEL-V3-SPEC.md`](../../docs/TRAVEL-V3-SPEC.md)、V3.1 增补 [`docs/TRAVEL-V3.1-SPEC.md`](../../docs/TRAVEL-V3.1-SPEC.md)、V3.2 邮局 2.0 [`docs/TRAVEL-V3.2-SPEC.md`](../../docs/TRAVEL-V3.2-SPEC.md) 与 V4 小院体验层 [`docs/TRAVEL-V4-SPEC.md`](../../docs/TRAVEL-V4-SPEC.md)。

## V4：把鲨猪和小院还回来（2026-12-15）

用户反馈 V3/V3.1 把可交互场景和鲨猪删成了「静态图 + 清单 + 按钮」的文字游戏。V4 把旅行主界面改回**可玩的舞台**：

- **鲨猪在场**：复用旧旅行 Canvas 舞台（`81f`）与真实图集 `/runtime/atlas`，room/yard/train/city 都有 24fps 的鲨猪；
  点它播 `react/shy/hop/celebrate/lookup` 等动作并说一句 ≤26 字短话。
- **场景可点**：小屋有门（去院子）、照片墙、摊开地图、门口篮子、护照/邮局、摸鲨猪、玄关摆件；
  小院有回屋、院门、池塘、树、三叶草、小邮筒、鲨猪；旅途中点窗外；目的地有明信片。
- **包裹/明信片在场景里**：归来时 room 桌上有包裹，点开才展开 V3.1 紧凑手账浮层（照片+1 句+翻开手账），关闭回场景；
  途中明信片直接贴在目的地/消息里；不再整页换成空房间静态图。
- **篮子/行囊是浮层**：由院门/篮子打开，可放/拿、最多两件；默认不铺长清单。
- **轻文本不变**：故事仍是可选的；规则/清单收起；场景里只有短句与热点小标签。
- **邮局 V3.2 不变**：132 张、拆信/翻牌/全部翻开/再抽/启程保底/邮册 全保留。
- 新增透明贴片：`parcel.png` / `clover.png` / `postbox.png`（`design/scene/gen-v4-stickers.mjs` 可复现）。

## V3.1：轻文本、重手感与旅行邮局（2026-12-15）

- **默认只读一张照片 + 一句**：拆开包裹先看照片、题名和一句便条；其余短句、同行者、物件注脚、变化与约定在「翻开手账」里。首页/相册也减掉重复说明。
- **摆出来**：摆出的物件出现在在家/不在家场景的玄关小架上（最多 3 件）。
- **旅行邮局**：每次归来 +10 邮票；单抽 1 / 十连 10。V3.1 起有 12 深度城 SSR + 16 朋友 SR + 16 物件 R，V3.2 扩为 132 张（见下）。SSR 3% / SR 17% / R 80%，10 抽内必得 SR+，60 抽内必得 SSR；本期远方 SSR 50% 当期，歪了下次必出；重复卡自动换邮票；起始送 10 邮票。
- 抽卡不改变它去哪、带什么、什么时候回来，也不加属性/战力/每日任务。

## V3.2：132 张卡与拆信翻牌（2026-12-15）

- **132 张卡池**：100 城全部入池（SSR 12 深度城 / SR 22 个 tier1–2 标准城 / R 66 个 tier3–4 标准城）+ 16 旅伴（SR）+ 16 纪念（R）。
  旧 44 张 ID 与字段不变；卡种与稀有度分开显示（城市卡/旅伴卡/纪念卡 · SSR/SR/R）。
- **拆信仪式**：点单抽/十连 → 收到一封封信（`envelope-sealed.jpg`，光晕按本次最高稀有度）→ **亲手点火漆拆开** →
  卡背朝上（`card-back.jpg`）→ 逐张点击翻牌，或「全部翻开」→ 翻完出现「本次 +N / 邮票 X / 收下 / 再抽一次」。
  「再抽一次」会重新请求接口，不本地重放；提前关闭不丢卡；`prefers-reduced-motion` 下直接呈现结果。
- **启程保底**：账号累计前 10 抽内必出至少 1 张 SSR；起始 10 张邮票正好让第一次十连见到 SSR。与 60 抽硬保底、50/50 大保底叠加。
- **邮册**：132 张、两级筛选（卡种 全部/城市 100/旅伴 16/纪念 16；稀有度 全部/SSR 12/SR 38/R 82）；lazy 加载；已收集 X / 132。
- 新增 `envelope-sealed.jpg`（960×600）与 `card-back.jpg`（512×512），仍是 16 朋友 / 16 物件 / 4 场景 / 2 邮局，共 38 张。

## 真机截图

这十三张由真实宿主 `/state`、真实构建的 `lib/client.js`、真实 CSS、真实图集与真实素材生成，不是手绘 mock：

| 图 | 状态 |
|---|---|
| [home-room.png](home-room.png) | 在家·小屋：真实图集鲨猪、门/照片墙/地图/篮子/邮局/玄关摆件 |
| [home-yard.png](home-yard.png) | 在家·小院：鲨猪、树/池塘/三叶草/小邮筒/回屋/院门 |
| [away-train.png](away-train.png) | 不在家·火车：鲨猪在车厢里看窗外（无倒计时） |
| [away-city.png](away-city.png) | 不在家·目的地：鲨猪在突尼斯，明信片贴在场景里 |
| [return-parcel.png](return-parcel.png) | 归来：小屋里的鲨猪 + 桌上可点的包裹 |
| [story.png](story.png) | 点包裹后的手账浮层：照片 + 题名 + 1 句 + 同伴/物件小图 + 翻开手账 |
| [story-open.png](story-open.png) | 翻开手账：短句、同行者、纪念物、变化与约定 |
| [memory.png](memory.png) | 记忆相册（卡片只剩照片/标题/日期） |
| [post.png](post.png) | 旅行邮局（新号视角）：邮册 0/132、10 邮票、启程保底、单抽/十连、SR+ 与 SSR 保底 |
| [gacha-seal.png](gacha-seal.png) | 拆信第一步：封信 + 火漆 + SSR 金 aura，等玩家「轻点，拆开这封信」 |
| [gacha-flip.png](gacha-flip.png) | 翻牌中：3/10 已翻，其余卡背；每张显示卡种/稀有度/NEW |
| [gacha-ten.png](gacha-ten.png) | 十连全开 + 总结：SSR 当期/重复换邮票、本次 +13、邮票 33、收下/再抽一次 |
| [post-album.png](post-album.png) | 旅行邮册：132 张、卡种/稀有度双筛选、9/132、已收集/未获得态 |

重新生成：

```powershell
node design/second-life/shots.mjs                    # 全部
node design/second-life/shots.mjs --only=home-room,home-yard,away-train,away-city,return-parcel
node design/second-life/shots.mjs --only=story,story-open,post,gacha-seal,gacha-flip,gacha-ten,post-album
```

脚本会在系统临时目录创建一个独立 DSH_HOME，用 core 状态机推进几趟旅行，然后以无头 Chrome 打开本机预览页。
它不读/写用户存档，不启动/重启 3080，不依赖外网；不修改仓库里的任何其他文件，只重写本目录的 `*.png`。
`node design/second-life/shots.mjs --debug --scene=post` 会输出当前 DOM 到终端，便于排查预览页。
V4 舞台预览需要真实 `/runtime/atlas`（鲨猪图集）与 `/travel/art`（room/yard/train）；预览服务器已提供，并且 `window.fetch` 只 mock 宿主 API、放行图集静态资源。
十连预览由真实 `core/second-life-gacha.js` 的 `drawGacha` 预计算（固定 seed），页面只回放「抽完后的快照 + pull」。
并发开发时可用 `SPG_SHOT_CLIENT` 指向一份私有 `client.js` 构建，避免被别处重构建覆盖。

## 新增素材

- 16 个朋友头像（`assets/travel/v3/friend-*.jpg`，512×512）
- 16 个可带回物件（`assets/travel/v3/object-*.jpg`，512×512）
- 4 张无角色场景：`scene-home.jpg` / `scene-away.jpg` / `scene-return.jpg` / `scene-post.jpg`（960×600）
- 2 张邮局素材：`envelope-sealed.jpg`（960×600，封信/火漆）、`card-back.jpg`（512×512，卡背）
- 3 张 V4 透明贴片：`parcel.png`（512×512 包裹）、`clover.png`（256×256 三叶草）、`postbox.png`（256×256 小邮筒）；真实 RGBA 透明底
- 生成脚本：[`design/scene/gen-second-life.mjs`](../scene/gen-second-life.mjs)（38 张 JPG）；V4 贴片：[`design/scene/gen-v4-stickers.mjs`](../scene/gen-v4-stickers.mjs) + `cutout-v4.py`
- Seedream 模型：`doubao-seedream-5-0-pro-260628`；素材共 **41 个文件 = 38 JPG + 3 PNG**，约 2.27 MB（旧 38 张不变）。
- `/life/art/*` 允许素材名中的下划线（`friend-tram_cat.jpg`、`object-toy_cat.jpg` 等），仍拒绝路径穿越。

故事文字由 `core/second-life-content.js` 提供，可选的明信片口吻由 `adapters/dsh/life-llm.js` 在运行时按已知事实重写；
模型不可用时保留人工模板，不阻塞玩法。

## 相关代码

- 状态机与内容：`core/second-life.js`、`core/second-life-content.js`
- 抽卡与保底：`core/second-life-gacha.js`
- 只读投影：`core/second-life-view.js`
- 宿主接线：`lib/second-life-host.js`、`adapters/dsh/life-routes.js`
- 手账 UI：`lib/client/parts/87-away.js`、`lib/client/parts/31-away-css.js`
- V4 舞台：`lib/client/parts/81f-travel-stage.js`（真实图集 idle/动作、room/yard/train/city）、`lib/client/parts/81d-travel-game.js`（TgHot）、`assets/travel/room.jpg|yard.jpg|train.jpg`、`assets/pet/atlas`
- 测试：`test/core/second-life*.test.mjs`、`test/integration/second-life.test.mjs`、`test/integration/life-gacha.test.mjs`、`test/client/away-panel.test.mjs`
- V3.2 契约：[`docs/TRAVEL-V3.2-SPEC.md`](../../docs/TRAVEL-V3.2-SPEC.md)
