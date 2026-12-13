# 当前状态（2026-12-05 · R6「把鲨猪做好」接管）

> 进度权威在 [`ROADMAP.md`](ROADMAP.md)；这里只写"现在是什么状态、哪些已验证、还差什么"。
> 判断"是不是 bug"看 [`SPEC.md`](SPEC.md) 与 [`ADR-002-pose-authority.md`](ADR-002-pose-authority.md)。

## 1. 一句话

新运行时已经是**唯一写者**：默认开启；开启时旧 `director` 零 `/anim`、零锁、零观察（集成用例有计数断言）；
只有显式 `runtime:'off'` 才回退旧引擎。`npm test` **576** 全绿、`test/run.ps1` **162 + 114** 全绿、
像素门禁仍是 **209.344 × 194.906 px @0.65625**。
**安装默认不再需要 dsh-pet**（R3）：
全新 `DSH_HOME` 只装本插件就能跑，`-WithDshPet` 才装旧回退。R4.1 起渲染器有**叠加层**（喂食食物图）
和播放速率，R4.2 起**吃 + 困**两层同屏（zzz），R5 起**气泡**由新渲染器的 shadow DOM 渲染
（运行时开启时旧 `/broadcast` 归零），截图见 `design/runtime-preview/`。

**R6 的命题已按用户 2026-12-05 的纠正重写：不再扩第二条产品线，先把唯一的鲨猪做好。**
第二只角色、WebGL 档、真正的双角色混合仍**冻结**；旅行/属性/护照已于 2026-12-11 解冻（§7）。

## 2. 结构现状

| 层 | 规模 |
|---|---|
| `core/` | 20+ 纯函数模块；`test/core/*` 毫秒级 |
| `adapters/dsh/` | `routes.js` 52 个接口、`snapshot.js`、`scheduler.js`（运行时开启时旧演出整拍早退） |
| `lib/` | `index.js` 1500（棘轮 1500）、`runtime.js` 新运行时、`director.js` 443（旧编排，静音门）、`director-bridge.js` 37（路由壳/开关接线）、`pet-screen.js` 16 |
| 客户端 | `parts/` 15 个片段 → `lib/client.js` 7900 行；带 `SPG_BUILD` |
| 素材 | `assets/pet/atlas` 44 页 / 2173 帧 / 23.63 MiB（含 `atlas.json` 23.94 MiB）；45 段原素材全部入图集（R70） |
| 角色档案 | `config/character.json`：`display.petWidth=420` + 图集 `sourceSize=640` → `scale=0.65625` |

## 3. 已验证（2026-12-05，全部本机自证）

| 项 | 结果 |
|---|---|
| `npm test` | **576 / 576**（core 432 + integration 144），逐文件隔离跑约 6 分钟 |
| `test/run.ps1`（staging 3099，`$env:DSH_HOME` 指向 staging） | 前端 **162**、宿主 **114**，`===== 全部通过 =====`（2026-12-10 复跑） |
| 唯一写者（运行时开启） | `/anim`=0、`/lock`=0、`/playback`=0，`snapshot().muted=true` |
| 旧回退（显式 off） | `/anim`=1、`/lock`=2、`/playback`=1；`host.test` 71/71 |
| 构建自证 | client build `2f4f2a0d…`；`build.ok=true`、`index` hash 与仓库一致 |
| 像素门禁 | 319×297 → **209.344 × 194.906 px**，比例 **0.65625** |
| 架构棘轮 | `index` 1500、`director` 443、`routes` ≤1550 |
| 无 dsh-pet（R3） | 全新 `DSH_HOME` 只装本插件 → 宿主 2s 起、`/runtime` enabled、像素 PASS |
| 叠加层（R4.1） | 快照 `overlay.kind='food'`；渲染器先底帧后叠加、每帧画；`rate` 0.1..4；真页面喂食截图有玉米 |
| 多层合成（R4.2） | 吃 + 困时快照 `effects=[{kind:'zzz'}]`；食物与 zzz 同屏；截图 `multilayer-proof.png` |
| 空闲 CPU（R4.4） | staging 10s 基线 `taskPct=2.86% / 2.82%`、60fps、堆 32.7MB；设计目标 <1% 未达标（整进程上界） |
| 空闲优化（R4.4b） | 真画 60→**24/s**、轮询 10→**4/s**；taskPct 中位 **2.647%**（−0.19pp） |
| 降级链（R4.3） | `mode:'auto'` 无 2D → static：`rafCalls=0`、只画一帧、`degradedReason='no-2d'`；能力字段可观测 |
| 图集注册表（R4.5） | `character.display.atlas`；env > 显式 > 角色 > 默认；非法/缺失回退 |
| 气泡（R5） | 快照 `speech`；shadow DOM 气泡（不挡指针、按 pose 定位）；enabled 时 `/broadcast`=0、off 时回退旧 `pet.say`；截图 `speech-proof.png` |
| 长尾动作（R6-A / R70） | 图集 45 动作 / 2173 帧 / 44 页；页图 23.63 MiB；`atlas-gate` 362 条 PASS；右键「动作」菜单列出全部 45 段 |
| 自主动作（R6-A） | 行为表 2→7 条（scratch/shake/pat/lookup/hop + stretch/wander）；staging 真机采样到 `scratch`，截图 `design/runtime-preview/r6a-ambient-scratch.png` |
| 点击轮换（R6-A） | 同一页面连点三次：挥手 → 害羞 → 歪头；`design/runtime-preview/r6a-click-wave/shy/tilt.png`；`intent.action` 仍是 `react` |
| 回味（R6-A） | meal 6s 到期 → `aftertaste` 2.8s → idle；core 与 integration 都有断言 |
| 喂食锚点（R6-B） | `eat` 的食物改落 `anchorY-h*0.10`（嘴/脚边）；真机对比 `design/runtime-preview/r63-food-before/after.png`；client 47/47 |
| 放桌上（R6-B） | 运行时开启时姿态落到食物处（x=0.3/y=0.8 实测）、`eat` + 食物叠层都出现；截图 `design/runtime-preview/r63-place-eat.png`；平滑走过去仍待做 |
| 平滑走过去（R67） | 新增 core `walk/to`（from/to + ms smoothstep，二维）与 `runtime.walkTo`；实测 x/y 连续、终点 0.25/0.75 精确、随后 eat + overlay；截图 `design/runtime-preview/r67-walk.png` |
| 功能反应（R6-B） | 委托领取 → `celebrate`（runtime 集成断言；番茄钟完成原有）；游乐园猜词已于 2026-12-10 整体删除 |

## 4. R2 改了什么（为什么）

1. **默认开启**：`initialEnabled = settings.runtime !== 'off'`。旧档没有字段、新装都直接进入新运行时；
   只有显式 `'off'` 才回退。`/reset` 重置存档后同样按默认开启处理。
2. **旧导演静音门**：`createDirector({ muted: () => runtime.enabled })`。静音时 `request` / `ensureLock` /
   `postClip` / `/state` 观察 / `/playback` 回执 / `tick` / `setForced` / `start` 全部空转；
   `runEffects` 只放行"收尾放锁"，投片一律丢弃。业务层即使漏了早退也到不了 dsh-pet。
3. **开关联动**：`runtime.onEnabledChange`。开启 → `stop({ all: true })` 结束所有租约并释放自己那把锁；
   关闭 → 旧导演重新 `start()`。`stop({all})` 幂等，不碰借来的锁。
4. **业务许可与演出解耦**：`director-bridge.js` 的路由壳在运行时接管时只回 `accepted:true`，
   让 `/feed`、`/click` 的库存/奖励逻辑照常走，但不产生旧动画（R4 再把这两条迁到新渲染器）。
5. **回退套件显式声明**：`host.test`、`director-advance`、`director-timeline` 都写死 `runtime:'off'`；
   断言/用例数一条没动。默认开启由 `runtime.test` 的计数断言证明。
6. **棘轮拆分**：新逻辑拆到 `lib/director-bridge.js` 与 `lib/pet-screen.js`，没有抬任何阈值。

## 5. 已知行为（别当 bug 修）

| 现象 | 原因 |
|---|---|
| 新装/旧档没有 `settings.runtime` → 新宠物 | R2 默认开启；想回退旧引擎要显式 `'off'` |
| 运行时开启时 dsh-pet 的碎碎念/气泡不再出现 | 旧气泡通道没有迁移；新渲染器还没有说话通道（R4） |
| 未刷新的旧页面能拖但不能改大小 | 姿态写入忽略 `scale`（SPEC-C6） |
| 首次启用 / 换存档时宠物会先摆一次位 | `settled=false` 的一次性摆位，之后位置进存档 |
| 旧引擎的锁在回退模式下可能残留 60s | 只在显式 `off` 的回退路径出现；测试用"自持锁"模拟外部控制器 |

## 6. 还差什么

R6 只有一条主线：**把唯一的鲨猪做好**。验收按"一个工作日"的真实体验，不按功能清单。

| 阶段 | 内容 | 状态 |
|---|---|---|
| **R6-A 活起来** | 动作 9→17 段；行为时钟 2→7 条（25–75s 空闲可触发，同段不连播）；点击 7 段随机洗牌（R69），带 click-duck 音效与 squash；R70 起 45 段原素材全入图集，右键「动作」可逐段预览；吃完接回味 | 完成（2026-12-11） |
| **R6-B 手感** | 喂食锚点已对准嘴/脚边；「放桌上」走 `walk/to` 平滑过去再吃；气泡降到菜单之下 | 完成（2026-12-05） |
| **R6-C 有反应** | 委托领取已接 `celebrate`；日记刻意保持安静（写好了本身就是反馈，演一段反而打扰）；猜词已删除 | 完成（2026-12-05） |
| **冻结** | 第二只角色、WebGL 档、双角色分层混合 | 不派工 |
| **2026-12-11 解冻** | 用户明确要求「100 城旅行 + 属性 + 护照」；第一切片已完成，见 §7 | 完成（第一切片） |

## 7. 旅行 / 属性 / 护照（2026-12-11 解冻）

### 7.1 已实现

| 项 | 内容 |
|---|---|
| 100 城 | 6 洲 22/24/14/14/16/10；12 个深度城市（6 卡/3 纪念品/1 NPC/1 小吃）+ 88 个标准城市（1 卡/1 章） |
| 卡片/纪念品 | 160 张卡、36 件纪念品、12 种世界小吃（只收藏不喂食） |
| 四属性 | 见识/知识/手艺/体力；L1–L5；只升不降、不花费、无加点 |
| 旅行层级 | T1 近处 / T2 区域 / T3 跨洲 / T4 远行；属性 + 城市章数共同解锁 |
| 旅行循环 | 装行囊（3 槽：食堂食材 + 院子水/苹果）+ 经由（0–2 深度城）→ 图上路线（12 深度 + 88 标准）→ 离屏 ≥45 分钟 → 路线事件/体力/照片结算 → 读卡 → 收进护照 |
| 旅行 V2 | 路线事件引擎：Dijkstra、经由、体力/休息/野宿、近道/遭遇/照片；事件时间线 + 照片相册；`core/travel-route.js` 纯函数 |
| 照片 | 每趟 0–4 张；普通/道具/唯一；`postcards.photos` 最多 200；相册可按城市/时间看大图；照片事件 `val=1/2/3`；**每城一张专属插画**（`assets/travel/photos/<cityId>.jpg`，640×400，加载失败回退程序化小图） |
| 事件 | `depart/leg/shortcut/encounter/rest/camp/photo/arrive`；每趟最多 24 条；`trip.events` 投影给 UI |
| 经由 | 0–2 个深度城市；服务端 `POST /travel/route` 预览，`pack` 带 `via` 落 route；`bad-via` 明确拒绝 |
| 属性来源 | 新城市 +3 / 新卡 +1 / 城市页 +2 / 纪念品 +1；读卡知识 +1；专注每日体力 +1 |
| 护照 | 四属性章、100 城市章、160 卡、称号、六洲/十二章节/环球旅行家 |
| 客户端 | 右键菜单「🍀 旅行」独立 **720 宽 Canvas 舞台**：庭院 / 小屋 / 火车 三套预渲染插画底图 + 归来态；主角用真实图集 idle 60 帧 @24fps；门=进屋/出门，院门=出发，池塘=打水，大树=摘苹果（熟了才可点），地图桌=世界地图选城/经由，行囊=装饭，照片墙=相册，护照=盖章，信封=结算；**热区不可见**——命中在画布内做，物件自身发光（裁像素 + 椭圆羽化 + lighter） |
| AI 边注 | 明信片 PS 走 `POST /travel/ps`；模型只写 ≤22 字 PS；失败/无卡/超时用人工 `下次带你去。` |
| AI 导演 | `POST /travel/brief`：模型只写前提 + 两个选项文案；选项 id/属性/奖励固定（follow→知识，detour→手艺），失败回退城市前提 |
| 旅行记忆 | `postcards.memories` 每趟一条（城市/卡/前提/选择）；护照显示末尾 8 条；AI PS 可读到末尾记忆，但不改规则 |
| 季节卡 | 深度城市季节卡只在本地春季进池（北 3–5 月 / 南 9–11 月）；`core/season.js` 纯规则 |
| 地图 | 真实经纬度（`core/city-geo.js`）投影到烘焙底图（`assets/travel/map-world.jpg`，Natural Earth 50m，含经纬网/大洲大洋标注/比例尺）；六个洲按钮做洲级缩放；100 个城市针脚按真实位置落点，深度/未解锁/目的地/经由/已盖章各有样式；选中出「去这里 / 经由 / 合上地图」，经由→目的地画虚线航线 |
| 插画 | 院/屋/车三张 Seedream 生成的平涂插画（`design/scene/*.html` 是设计源，`assets/travel/*.jpg` 是产物）；树上苹果、氛围粒子、物件高亮由画布实时画；不下载、不反编译、不复用《旅行青蛙》素材 |
| 路由 | `/travel/route` `/travel/pack` `/travel/settle` `/travel/read` `/travel/collect` `/travel/ps` `/travel/brief` `/travel/water` `/travel/apple`，静态 `/travel/art/<name>` `/travel/photo/<cityId>.jpg` |
| 存档 | `attrs` / `travel`（via/route/events/photos/stamina/weather/journal/**garden**）/ `postcards`（含 photos）/ `destinations` / `souvenirs` / `cardPs`，全部旧档缺省即默认 |

### 7.2 验证

| 项 | 结果 |
|---|---|
| `npm test` | **641 / 641**（含旅行路线、院子储备、城市照片路由与城市经纬度覆盖） |
| `test/harness` | 食堂 3 页签；前端 **162 / 162** |
| 客户端 | `test/client` **48 / 48** |
| 独立入口 | 右键菜单「🍀 旅行」→ `.spg-travelpanel` 460 场景；无页签；staging 截图 `design/scene/mount-{yard,room,train}.png`、`map-preview{,-europe}.png`、`album-preview.png`、`sheet-passport.png` |
| `test/run.ps1` 宿主 114 | 本次 staging **107 / 114**：失败集中在旧 director 的站岗锁/循环（与用户 3080 共用 dsh-pet 锁）和 3 条 405/404 级联；旅行链路不经过这些用例，另由 4 条集成测试覆盖。 |
| staging UI | 场景化交互真实渲染；截图见 `design/scene/`（`mount-*.png` 为真 CSS + 真热区） |
| Travel V2 规格 | [TRAVEL-V2-SPEC.md](TRAVEL-V2-SPEC.md)；逆向依据 [REVERSE-ENGINEERING-TABIKAERU.md](REVERSE-ENGINEERING-TABIKAERU.md) |
| 640 Atlas | staging 实测：**100 个图钉 / 6 个洲分区 / 覆盖层 640×480**；截图 `design/travel-ui-atlas-640.png` |
| 结算链路 | 集成测试把 `leftAt` 拨到 46 分钟 → `/reload` → tick 自动结算 → 读卡/收卡 → `idle` |
| AI 兜底 | 无模型/模型失败返回人工 PS，不 500；UI 先显示人工句，AI 成功后再替换 |
| 架构棘轮 | `lib/index.js` 1500、`routes.js` 1550（上限 1500/1550）；旅行 HTTP 壳拆到 `adapters/dsh/travel-routes.js`；路线引擎独立 `core/travel-route.js` |

### 7.3 还没做（明确边界）

- **城市事实来源**：100 城见闻/前提是内容底稿，上线前要按 `WORLD-ATLAS-100` 的来源表逐条核对。
- **世界小吃/纪念品陈列**：数据与收集已有，小窝陈列未接。
- **AI 导演的更大剧本**：目前只有“前提 + 两个固定收益选项”；多段选择/长期关系网未接。

### 7.4 R71 对话/表情包/碎碎念/设置/物理/桌面（2026-12-11）

| 项 | 状态 |
|---|---|
| 对话 | 右键「💬 对话」→ 面板；末尾 40 条落盘；最多 30 轮记忆；模型失败给兜底句 |
| 表情包 | `pet/鲨猪-memes` 12 张，`/meme/<name>.png` 只服务名单；聊天可发图；碎碎念 50% 配图 |
| 碎碎念 | 自动：模型句优先、模板兜底，`whisperEnabled`/`whisperEveryMin`/`whisperImage`；手动：右键「🌀 碎碎念」 |
| 设置 | 右键「⚙ 设置」：点击音、物理、桌面、对话、记忆轮数、人设、碎碎念开关/间隔/配图/人设 |
| 物理 | dragend 末速度 >0.42 起飞；重力 1.3（视口/s²）、恢复 0.78、四壁反弹、接触摩擦 2.5/s；身体边界防裁切；地面平甩先起跳；睡着被甩会唤醒；轻拖不触发；最多 8s 后停在当前落点 |
| 桌面 | 原生 Electron 透明置顶壳覆盖整屏，默认鼠标穿透；主进程按屏幕坐标轮询 `__spgDesktopHitAt`，宠物/菜单命中才恢复交互；无 Electron 退 Document PiP；桌面页同样跑弹球物理 |
| 验证 | `npm test` **629/629**；客户端 **48/48**；harness **162/162**；probe **38 项 / 54 入口**；`test/run.ps1` 前端 **162 + 宿主 114** 全绿；原生窗 **2048×1112 / alpha=0 / 宠物常驻**；PiP 回退真点击 71 帧 |
| 边界 | 原生壳依赖 `~/.dsh/electron`（本机已备；缺失自动退 PiP）；透明窗命中靠 90ms 轮询，不是像素级 OS 命中。已 reload 3080，页面刷新后生效 |

## 8. 环境

- 版本 `0.6.0`；线上发布由 `_diag/r1-deploy.ps1` 执行（停机约 10 秒 + 迁移姿态 + 像素自检），
  证据在 `_diag/r1-postdeploy.json`。
- **2026-12-12 已部署 3080**：`deploy.ps1` 全绿（build `58e98fb1…`；54 入口对账/38 项探针；三场景 + 原创矢量鲨猪）；
  浏览器需 Ctrl+Shift+R 强刷客户端缓存。
- staging：独立 `DSH_HOME`（`%TEMP%\spg-staging-*`）+ 3099 端口 + 插件 junction。
  起停只用 `scripts/staging.ps1 -StagingHome <temp> -Port 3099`（只认 `%TEMP%`+`.spg-sandbox`，
  拒绝真实 home/3080；**禁止手写 `$home`**）。
  跑 114 前必须把存档 `settings.runtime` 设为 `'off'`（回退套件），跑像素前设为 `'canvas'`。
- 复跑命令：`test\run.ps1 -Api http://127.0.0.1:3099/sharkpig-games`、
  `node scripts/probe-pixels.mjs --url <token URL>`、`node scripts/atlas-gate.mjs`。
