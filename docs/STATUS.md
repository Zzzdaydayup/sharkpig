# 当前状态（截至 2026-12-17 · 最新快照见 §10）

> 最新进度以本页 §10 为准；R1–R8 的任务板与验收矩阵在 [`ROADMAP.md`](ROADMAP.md)。
> 判断"是不是 bug"看 [`SPEC.md`](SPEC.md) 与 [`ADR-002-pose-authority.md`](ADR-002-pose-authority.md)。
> 下面 §1–§9 是 R6 阶段（2026-12-05 → 12-16）的阶段性记录，其中的模块统计 / 测试数和菜单项数是当时数字；
> **当前口径以 §10 与现行契约（TRAVEL-V6-SPEC.md / TRAVEL-V5.2-SPEC.md / FIGHT-SLICE.md / BONGO-MODE.md）为准。**

## 1. 一句话（2026-12-17）

旅行 V6.0、食堂出门态、打鲨猪金锅 v2、敲键盘模式 / 桌面窗都已上线；当前验证基线见 §10
（`npm test` 891/891、`node --test test/client/*.test.mjs` 193/193、无头 Chrome harness 186 PASS、`build-client --check` 通过）。
新运行时（Canvas2D + 图集）是**唯一写者**且默认开启；只有显式 `runtime:'off'` 才回退旧引擎。
**安装默认不再需要 dsh-pet**：全新 `DSH_HOME` 只装本插件就能跑，`-WithDshPet` 才装旧回退。
第二只角色、WebGL 档、真正的双角色混合仍**冻结**；R6 / V5 / V5.2 / V5.3 / 金锅 v1 的细节保留在 §3–§9 与 `CHANGELOG-optimization.md`。

**2026-12-15 新增：打鲨猪（老七拳 / 乐恩脚）已以「本体游戏态」接入右键菜单**（§9）。
不走 iframe/新窗口/第二只猪。**2026-12-16 凌晨：乐恩脚 BOSS 再重做为 v2「金锅大满贯 · 一锅到底」**：
切配 → 打料 → 掌火 → 上菜四段；1/2/3 段各有失败线（失败整局从切配重来），上菜无落点影子、可无限重试但每空扣 15 分；
成功上菜后按四段总分（满分 400 → 饱食、渴度各 +100）恢复猪猪食堂，每天仅第一次成功发奖。
v1 的 3 锅/三心/弹幕/右键/隐藏分/无奖励已被取代（历史见 §9 后半与 `FIGHT-SLICE.md` §0）。设计/验证单一真相见
[`FIGHT-SLICE.md`](FIGHT-SLICE.md)。

## 2. 结构现状

| 层 | 规模 |
|---|---|
| `core/` | 42 个纯函数模块；`test/core/*` 毫秒级 |
| `adapters/dsh/` | `routes.js` 约 1390 行，加 `life-routes.js` / `travel-routes.js` / `desktop-routes.js` / `canteen-art.js` / `bongo-assets.js`；`snapshot.js`、`scheduler.js`（运行时开启时旧演出整拍早退） |
| `lib/` | `index.js` 约 1280 行、`runtime.js` 新运行时、`director.js` / `director-bridge.js`（旧编排，静音门）、`save.js`、`client.js`（32 个片段拼成，27,730 行；带 `SPG_BUILD`） |
| 素材 | `assets/pet/atlas` 图集（Canvas2D 运行时默认）；`assets/travel` / `assets/canteen` / `assets/bongo` / `assets/desktop`；`pet/` 旧回退 webm 45 段 |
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
| **R6-A 活起来** | 动作 9→17 段；行为时钟 2→7 条（25–75s 空闲可触发，同段不连播）；点击 7 段随机洗牌（R69；2026-12-25 扩为互动14 整组），带 click-duck 音效与 squash；R70 起 45 段原素材全入图集，右键「动作」可逐段预览；吃完接回味 | 完成（2026-12-11） |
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

## 9. 打鲨猪（2026-12-15 接管）

> **2026-12-16 现行 v2（乐恩脚 BOSS）：金锅大满贯 · 一锅到底** —— 详见 [`FIGHT-SLICE.md`](FIGHT-SLICE.md) §0。
> 四段：①切配（水果忍者式划切，切满 8 份好料；切炸弹/漏 3/超时→整局重来）→ ②打料（乐恩脚踩点，普通料点击、硬料按住蓄力重踩；漏 3/超时→重来）
> → ③掌火（星露谷式拉条，按住抬火、松开降温，稳在金区；进度掉空→烧焦重来）→ ④上菜（猪/锅位置随机、方向箭头与力度条摆动，**点鲨猪锁当前值出脚，无落点影子**；
> 没进可无限试，每次上菜分 −15、最低 0）。
> 四段各 0–100 分，总分 400；**只有上菜成功才结算一次**：`POST /feast/reward` 按 `round(total/400×100)` 同时加饱食、渴度（各封顶 100，按实际回报）；
> **每天仅第一次成功发奖**（`canteen.lastFeastRewardDay`）；失败/重来不发奖；不再有三心/弹幕/右键弹反/本脚待结算/×1.4/B·A·S。
> 实现：`83-fight.js` `FEAST_C/startFeast/feastTick/...` + `adapters/dsh/feast-reward.js`（`lib/index.js` 包装）+ `test/core/feast-reward.test.mjs`（5/5）。
> 以下 **入口与形态** 仍适用；**“玩法现状 / 已验收 / 已知边界”** 中 2026-12-15 v1 的条目为历史，v2 验收见本段与 §0。

**入口与形态**：右键菜单（非 away 的 9 项）第 4 项 `🥊 打鲨猪`。游戏在同一页、同一 shadow root、同一 Canvas2D 渲染器上运行，
只叠加全屏输入/HUD/特效层；游戏期间宿主快照暂停覆盖姿态/动作/叠层/气泡，退出（`✕` / `Esc` / 结算退出）后恢复。
没有 iframe、新窗口、第二个舞台或第二只猪；`fight-*` 动作不进普通动作菜单；away 时菜单仍是 2 项。

**玩法现状（v1 历史；乐恩脚 BOSS 已由上方 v2 取代）**

| | 老七拳 · 纯揍版 | 老七拳 · BOSS版 | 乐恩脚 · 纯揍版 | 乐恩脚 · BOSS版（金锅大满贯） |
|---|---|---|---|---|
| 对手 | 只会走 | 3 心；攻击投食 / 格挡 / 缩壳 / 地鼠 / 瞬移 / 波次事件 | 只会走 | 3 心；投食 1→2→3 连发 + 起手提速（2.4→2.0→1.6s）；**不游走**；无格挡/缩壳/地鼠/瞬移 |
| 胜利 | 伤害 2000 | 伤害 3800 | 3 次踢击落地 | 上菜 3 锅（踢空继续，不限踢数）；心归零判负 |
| 评级 B/A/S | 2000/2150/2250 | 2500/4500/6500 | 450/850/1200 | 2900/5200/7000 |

> 四档全开（`KICK_BOSS_ENABLED=true`）。`KICK_BOSS_ENABLED=false` 的降级入口（BOSS 按钮「制作中」+ `startRound` 强制纯揍）保留为紧急开关。
> 金锅用现有 `snack.hotpot.png` 画在 FX 层，无新增图集/美术资产；详见 `FIGHT-SLICE.md` §6。

- **金锅流程（2026-12-15 晚试玩反馈后）**：首次进入金锅模式先暂停并弹 3 步玩法卡（按住蓄力→瞄准金锅→松手；没进→锅不动、猪马上回原位、再踢一脚、本脚不计分；3 锅胜/3 心败；食物左键/蓄力中右键弹反）；
  右上角 `? 怎么玩` 可暂停再看（当前这脚作废，锅/分/心保留）；同一层 `再来一局` 不再弹卡。Boss 金锅模式全程不游走。
  踢空：横幅「没进」+ HUD「没进!」+ 锅名「金锅·再踢一脚」+ 顶部提示，0.42s 后猪直接 poof 回原位（不滑行），清掉当时弹幕，锅不动，可立刻重踢。
- 规则在 `core/fight.js`（零 IO）；一局初值与 `resetFightState` 清掉地鼠/弹飞/弹道/倒计时/蓄力/锅；引擎再清计时器/特效/结算卡。
- 得分：老七拳 `(伤害 + 格挡×30 + 打断×60 + 胜利波次×100) × 倍率`。
- 乐恩脚纯揍：踢技/撞墙/滞空/追踢/格挡累计 ×1.0，3 脚落地即胜。
- 乐恩脚 BOSS（金锅）：`(本脚踢技 + 进锅奖励 + 防御分) × 1.4`；本脚踢技只在进锅时结算（踢空作废）；进锅 = 上菜 500 + 一杆 300 + 干净 200；
  防御分（格挡 30 / 扔回 60 / 完美 120）立刻入账；比分取整在乘 1.4 之后，无小数。
- 纯揍版普通连点收尾约 2110 分 → **B**；蓄力重拳收尾把伤害打过 2050/2150 → A/S；不再出现“赢了 C”或“赢了永远 S”。
- 最高分按 `spg-fight-best-v2-<mode>-<variant>` 四组合隔离；旧 `spg-fight-best-<mode>` 只读回退到 BOSS 版；
  KO 瞬间落盘（不依赖结算卡延迟），所以 KO 期间退出不丢纪录。音效偏好 `spg-fight-sound-v1`。
- 结果卡只留：评级 + 胜负标题 + 新纪录（仅破纪录且获胜）+ 本局得分 + 历史最高 + 再来一局/换一款/退出。
  v1 无奖励、无日记、无掉落、无食材/库存/存档写入、无 `/fight/*` 路由、无独立排行榜；**v2 仅多出“每日首次成功→食堂饱食/渴度奖励”**（`/feast/reward`）。

**已验收（2026-12-15）**

| 项 | 结果 |
|---|---|
| 规则单测 | `node --test test/core/fight.test.mjs` **8/8** |
| 宿主接线单测 | `test/client/runtime-mount.test.mjs` **49/49**（含 P2b：同 renderer、游戏态忽略宿主快照、退出补播） |
| 菜单/away | `test/client/runtime-away.test.mjs` **8/8**；`away-panel + travel-hots` 57/57；当前完整 `test/client/*.test.mjs` **173/173** |
| 构建/图集 | `build-client --check` 通过（当前 build 见 `lib/client-build.json`）；`atlas-gate` PASS（55 动作/46 页/2289 帧/25.04 MiB） |
| staging 真机 | 右键 9 项 → 同页进入（画布 1→2、`/menu/action` 0 请求）；纯揍真点击 2013 伤 → 结算 **B 2113 + 新纪录**；`再来一局` 清场保留最高分；`✕` 退出画布回 1；刷新后纯揍读回 2113；乐恩脚真按住/拖方向/松手进入 `flying`，`Esc` 中途退出恢复；0 未捕获异常 |
| 金锅真机（staging） | 右键 → 乐恩脚 BOSS：真实鼠标按预览落点连进 3 锅（锅位 678/342/585，落点 652/361/567），分数 2719→4983→7302；Boss 起手 1 次被真鼠标弹反、3 心未掉；结算 **S / 金锅大满贯 / 新纪录 / 7302**；`再来一局` 清回 0 锅 3 心新锅位；`✕` 退出层删除、画布 1；无 build 不一致/异常。较早 build 的一次真机被 Boss 打空 3 心 → `你被打倒了/败/3016`，重开/退出正常 |
| 金锅可读性（staging，147f955 → 38bac7c） | 首次进金锅先弹 3 步玩法卡、`aiStarted=false`、650ms 位置不动；点「开踢！」→ AI 启动，2.1s 内 Boss `moved=0`（已进 `attack`）；`? 怎么玩` → 暂停中/恢复；故意 miss（预览 210 vs 锅 934/769）→ 横幅/HUD/锅名/提示引导重踢，0.42s poof 回原位、锅位不变；按预览进 3 锅：**147f955 1555→2968→4943（B/新纪录）**；**撤整屏背景后的 38bac7c 1567→3227→5135（B/新纪录、3 心）**；再来一局不再弹卡、退出画布回 1。**ce2bc92 的整屏深蓝底曾致“像单独页面 + 猪隐身”，已撤回**；38bac7c 全程 page 1 / nav 0 / 透明叠层，猪与宿主页可见，仅横幅加暗底 |
| 脚部素材 | 旧 `boot.png` 抠像在脚背/脚趾有断口和透明黑；`clean-boot.py` 重做轮廓/补色后 434×486、WebP 8KB；游戏里 172px 高、锚点 (0.94,0.50)；真机 kick 帧边缘平滑，无旧锯齿/黑边 |
| 光标反馈 | 悬停猪身/地鼠头/飞行食物 = `pointer`；按住蓄力拖出猪身仍 `pointer`；空区/结束/结算卡背景 = `default`；按钮 = `pointer`；金锅/落点圈非可点目标不显示 `pointer`（联调台真鼠标 + computed style；光标随宿主层归还） |
| 联调台真输入 | 老七拳 BOSS：地鼠/缩壳开缝破壳/格挡三下破防/投掷格挡与完美格挡（+170）/瞬移打断（轻拳与蓄力重拳；冷却 4s、不再卡 teleport）/波次事件（W2 + 双倍）/追打与落地免疫；地鼠或飞行中重开无幽灵目标、无残留飞行；乐恩脚纯揍：真按住/拖方向/松手踢飞、撞墙、追踢、切回纯揍无锅 |
| 金锅联调台 | 自然锅位自动瞄准 3/3（3 锅一杆/干净约 7305）；踢空 `potMisses+1`/本脚作废/锅不动/回原位；左键弹反 +90（deflects=1、3 心不掉）；左键蓄力中右键弹反：`charging` 保持、`kicks=0`、`deflects=1`、左键松手后 `kicks=1`；`pots=2` 时强制起手最多 3 发；3 心归零 → `你被打倒了/败` + 再来一局重置；纯揍/老七拳回归通过 |
| **金锅 v2 联调台（2026-12-16）** | 四段全流程 100/67/99/85（踢空 1 次）→ 总分 351 → `feastShowResult`；①切配失败→整局 gen+1 重来；②打料放空 3 次、③掌火烧焦 → 整局重来；上菜踢空 100→85 且同布局可重试；切回乐恩脚纯揍/老七拳 BOSS 恢复旧 HUD；再进金锅从①开始 |
| **金锅 v2 staging（2026-12-16）** | 失败重来 gen1→2；重开通关（build 83200950）93/67/100/85 → 345，`reward=86`，`applied.food=86, drink=86`，食堂 10/5→95.9/90.9，`lastFeastRewardDay=2026-12-16`（前一跑 100/67/99/85→351→88）；立即再 POST `{win:true,total:400}` → `already:true,reward:0`，数值不变；help 开/关、提示与步骤条正常；无控制台异常 |
| **金锅 v2 奖励单测** | `node --test test/core/feast-reward.test.mjs` **5/5**（线性换算、封顶/溢出、限幅、每日首次/二次 already、失败/away/非目标路径） |
| **金锅原画重做（2026-12-16 用户返图后，build fd4d9220…）** | 旧 `snack.hotpot.png` 有粉色残留且仅约 142px → 独立新素材 `assets/food/fight.goldpot.png`（768×482、256色、103KB；`pot-gen1.jpg`+`key-pot.py` 去除双耳内纯绿孔 4540px）；游戏 `potW=r×3.35`（`potR=96` → 约 322×202，2.3 倍），蒸汽/光晕/目标圈/字随锅放大，力度条移到鲨猪头顶，锅位按宽度夹紧；联调台 95/67/97/85=344（踢空1次）；staging 浅色宿主 100/67/100/100=**367**，reward 92 → `applied.food=90.1, drink=92`，食堂 10/5→100/96.9，二次 already；无粉色/绿边，双耳孔透明；新增 `feast-goldpot` 2 项（含“不再绘制金锅浮字”断言），当前 client 192/192、合计 205/205；build-check/doc-gate 通过 |

**已知边界/未做**

- **v2 奖励（2026-12-16 用户新决定）**：只有上菜成功才按四段总分结算一次；饱食、渴度按总分同比例（满分各 +100，封顶 100）；**每天只有第一次成功有奖励**（`canteen.lastFeastRewardDay`）；失败/重来不发。不要再按 v1 的“不发奖”执行；也不再写日记/库存等其它奖励。
- v2 的奖励路由是服务端新增（`lib/index.js` + `adapters/dsh/feast-reward.js`），**不是纯静态改动**；部署到已运行的 3080 需要重载插件（按仓库部署/重载流程），否则客户端会显示“奖励结算失败/重试领奖”。
- **金锅不要再用旧 `snack.hotpot.png`**（用户 2026-12-16 返图：粉色残留 + 太小 + 不像金锅）；金锅专用 `assets/food/fight.goldpot.png`，由 `design/fight/pot-gen1.jpg` 经 `key-pot.py` 生成；食堂仍用自己的 `snack.hotpot.png`。放大的锅使 `potR=96`（旧 80）、力度条从底部居中移到鲨猪头顶（否则被锅压住）；不要改回旧锅/底部力度条。
- **金锅层绝不能铺整屏背景**（不透明或深蓝渐变都不行）：猪由宿主 renderer 画在游戏层下面，整屏底会盖住宿主页与猪，
  用户会看到“像单独跳进一个页面 + 猪隐身”（ce2bc92 实测打回，adedcea 撤回）。要提浅色宿主对比度只能局部给横幅/提示/按钮加暗底；
  回归务必用真机截图确认猪还在，并检查 `page target=1`、`frameNavigated=0`。
- **金锅 Boss 不要加回游走**（用户 2026-12-15 晚试玩：瞄准时猪不能自己动）；纯揍版仍保留走位（蓄力时停）。
  开场卡只首次弹；`? 怎么玩` 暂停只允许在非飞行/非进锅/非踢空演出时点，避免 `clearTimers` 打断结算/换锅定时器。
- 脚部重做后 `design/fight/boot-raw-keyed.png` 是旧抠像源；不要再用 `key2.py` 直接覆盖 `boot.png`，改 raw 后跑 `clean-boot.py` 再导出 WebP。
- 手感数值（Boss 起手 2.4/2.0/1.6s、连发 1/2/3、锅半径 80、金锅 B/A/S 2900/5200/7000、纯揍 A/S 过伤）尚未经真人多轮试玩；
  调参改 `core/fight.js` 常量并同步单测/`FIGHT-SLICE.md`；金锅的“踢空本脚作废”规则不要改。
- 金锅模式的一杆/干净/追踢/完美都计入分数；联调台 3 锅一杆干净约 7305（S），staging 3 锅约 7302（S）；踢空或沾墙通常 A/B。
  若真人试玩觉得 S 太难/太易，优先调 `FIGHT_RANKS.kick.boss` 或 `FIGHT_SCORE.pot*`。
- 触屏未单独 QA；无键盘战斗输入（仅 `Esc` 退出）；右键弹反面向鼠标/触控板，触屏没有对应手势。
- `design/fight-demo.html`、`design/fight/anim/` 仅作设计/素材参考，不是运行时；旧样片的卡牌、铁头/求饶、按饱食度分难度不进入当前版本。

## 10. 2026-12-17 最新快照（旅行 V6.0 + 食堂出门态 + bongo / 桌面窗）

- **旅行 V6.0 已上线**（`docs/TRAVEL-V6-SPEC.md`）：出门 24–84h（50/30/20）／回家休息 24–84h（50/30/20），首趟 10–15 分钟后出发、20–40 分钟探路；
  旧卡整套退役（数据/素材保留，不展示）；明信片册全 100 城、每趟 1–5 张、首次收录才给邮票、重复记复本、3 阶羁绊；
  旅行手账（票根 / 线索 / 卡片 / 复本 / 便签 / 回信）；三叶草小铺 + 行囊（饭团便当 / 丰盛便当 / 小相机 / 小提灯 / 四叶护身符）。
- **食堂 × 出行状态**：away 时隐藏饱食 / 水分两条和全局 mood 徽章；奶蛙随机出门台词（8 条、页面加载抽一次、不可点）；
  委托页只显示「鲨猪不在家，暂无委托」（隐藏列表 / 角标）；**饭点转盘保留**（可继续囤食材）；「菜单」下「寄便当」（3 件 / 趟、一趟一份，
  归来 floor 50 + gains）；非 away 原样。契约见 `TRAVEL-V5.2-SPEC.md` §3.4 与 `CANTEEN-V4.md`。
- **打鲨猪**：金锅大满贯 v2（切配 / 打料 / 掌火 / 上菜四段，满分 400，每天首次成功按总分恢复食堂饱食 / 水分）+ 纯揍 / 老七拳保留；
  见 `FIGHT-SLICE.md`。
- **菜单 / 模式**：非 away 菜单 10 项（含「🍀 旅行」「🥊 打鲨猪」「⌨️ 敲键盘模式」）；away 只有「🐷 猪猪食堂 / 🍀 旅行」两项；
  「⌨️ 敲键盘模式」可上桌面窗（设置 → 桌面模式），与 away 互斥；见 `BONGO-MODE.md`。
- **体量**：core 42 个模块；客户端 32 个片段 → `lib/client.js` 27,730 行；`lib/index.js` 约 1,280 行；`adapters/dsh/` 已拆出
  life / travel / desktop / canteen-art / bongo-assets 路由；详见 `ARCHITECTURE.md`。
- **验证基线（2026-12-17）**：`npm test` 891/891（core 672 + integration 219）；`node --test test/client/*.test.mjs` 193/193；
  无头 Chrome harness 186 PASS / 0 FAIL；`build-client --check` 通过（build `a76e23be…` / fileSha `a72d2a76…`）。
  `test/run.ps1` 的宿主断言下限 114（V6 后未整套跑，避免碰真实宿主）。
- **线上 3080（2026-12-17 00:08 左右）**：用户仍在 Queenstown 行程（startedAt 2026-12-16 00:17:09，dueAt 2026-12-17 00:17:09），
  `rhythmVersion=3`；到点由 `tickSecondLifeHost` 自然归来。


## 11. 2026-12-23 中午：老七拳 / 乐恩脚返工（用户打回后）

- 下午：右键「动作」菜单从 13 个前缀组折叠为 4 个语义大类（日常 11 / 互动 14 / 工作 7 / 招牌 4），可见 36 段与隐藏规则不变；测试/构建随之更新。

- 老七拳改为用原 GIF 当 `reference_video` 的 Seedance 视频编辑复刻（65 帧 / 24fps / 2.708s / p46），不再用手写七拳脚本；旧 105 帧版本已删。
- 乐恩脚从新的正确首帧重做（121 帧 / 24fps / 5.042s / p47–p48）：全程只有两条腿两只脚，旧 95 帧三脚版本已删。
- atlas：57 actions / 49 pages / 2475 帧 / 27.26 MiB；旧 55 actions + p0–p45 不变，union 不变，孤儿 atlas-49.webp 已清。
- 门禁：atlas-gate 409 PASS、core 710、client 294、integration 225、load-plugin PASS；build-client build `694f5888…` / fileSha `3e59f506…`；线上 reload 后由登录态核验 state/runtime/atlas 一致。
- 详情：`design/new-actions-20261223/REWORK-REPORT.md`；独立复验：`_diag/rework_20261223/verifier/REVIEW-REWORK.md`。
- 傍晚：修复「点我一下，打个招呼」委托点击不完成——新运行时 `/runtime/input` 的 click 补写 `pet.click` 事件 + travel touch；拖飞唤醒 `wake:true` 不算点击；回归 integration 225 / core 710 / client 295。

## 12. 2026-12-25 晚上：直接投喂修复（食物不掉 + 接食动画截断）

- **用户反馈**：直接喂一直张着大嘴、没有任何东西掉下来，也没有吃/嚼/舔嘴的完整动画，几秒后硬切到别的动作。
- **根因 A（没食物）**：新运行时没有旧 `.dsh-pet-root`，`petRef.current=null`；点喂先 `setWhich(null)`，Panels 在 `!pet && !which && idle` 时早退 `return null`，把刚 `setFly` 的 `flyNode` 吞掉。`window.__spgDomFly` 已置 true → runtime 不再画 canvas 兜底，两边都空。staging 复现：`fly.start` 有记录但 `.spg-fly` 计数 0、`fly.end hadNode:false`。
- **根因 B（动画截断）**：图集 `进食-张嘴接食` 是 12-11 的 min-seam 窗口（源帧 28..71，44 帧 / 1.83s / cycle），源片 121 帧/5.04s 的合嘴（~3.5s）、咀嚼（~3.9–4.2s）、舔嘴（~4.4–5.0s）全被裁掉。
- **修法 A**：`50-panels-core.js` 的 idle 早退豁免 `fly/placing/food`，加 `virtualPet` 标记不在虚拟锚点时露 idle chip；focus/break/paused 收起态补 `foodNode/flyNode`（任何相位喂食都有演出）。
- **修法 B**：`scripts/repair-direct-eat-atlas.mjs` 复用 p42 的 44 帧 + 补 p49(63 帧)/p50(14 帧)，121 帧 one-shot `loop:false`；union `[-119.58,-281,117.42,-3]` 不变。atlas 51 页 / 57 actions / 2552 帧 / 28.18 MiB；`design/runtime-spike-v2/actions.json` 记全片手工覆盖。
- **回归**：新增 `test/core/direct-eat-atlas.test.mjs`、`test/client/v7-shell-fixes.test.mjs` 的 Panels 早退契约、`test/harness/test.js` 的「隐藏 `.dsh-pet-root` + 假 `__spgRuntimePetRect`」真 React no-pet 用例。core **712** / client **296** / harness **191 PASS** / integration **225** / atlas-gate **423**；build `b54d4bb7…` / fileSha `ab6a177c…` / 39,580 行。
- **staging 真机**：`.spg-fly` 1.55s 出现 → 2.0s 在头顶 → 3.42s 张嘴 → 3.89s 合嘴 → 5.09s 吐舌 → 5.5s 回 idle；截图 `_diag/rework_20261223/shots_contact_direct_crop.png`。
- **线上（deploy 后）**：`state.debug.build.client` = `ab6a177c…`（== 仓库 `lib/client.js`）、runtime `build.id` = `b54d4bb7…`、instance epoch 2；served atlas 410,901 B == 本地（51 页 / 121 帧，p49/p50 字节一致）。deploy 返回 1 为既有 probe-http 未带登录态 401 与既有 `/bento` 探针缺口，reload 已由 hash 自证。
- **独立复验**：verifier **PASS**（无 P0/P1）——自写 CDP 复现 fly 轨迹与 121 帧 atlas、旧 44 帧/49 页不变、live hash 匹配；报告 `_diag/rework_20261223/verifier/REVIEW-FEEDFIX.md`。P2：`DIRECT_EAT_MS=5000` 比 121/24=5041.7ms 差约 1 帧，staging 5.09s 仍见尾帧，未动。
- **用户澄清（21:05）**：之前语音识别的「叽叽叽」其实是进食时旁边的「ZZZ」浮层；全仓没有「叽叽叽」文案。ZZZ 是 R4.2 的「吃 + 困/勿扰同屏」：当时 mood=faint（水分约 2）所以喂食仍叠 zzz，不是乱码。

## 13. 2026-12-25 晚上：右键动作菜单靠下被裁修复

- **用户反馈（附图）**：动作菜单 36 段已展示，但猪偏下时右键，菜单底部伸出屏幕展示不全。
- **根因**：`openActionMenu` 按 estW=300 / estH=540 估算夹取，实际菜单 CSS max-height:72vh 在 1354 高视口 border-box≈991；估算偏小使 top 仍为 400 → bottom 1177.6（1080 视口）。
- **修法**：`86-runtime-mount` `attachMenu` 挂载后读 `getBoundingClientRect()` 真实宽高，再调 `positionMenu` 二次夹取（主菜单/动作菜单都生效；无真实 rect 时保留估算兜底）。
- **验证**：`test/client/runtime-mount.test.mjs` 新增 777.6 高菜单回归 → 修前 400/1177.6，修后 top 294.4/bottom 1072；client **297**、core **712**、harness **191**。build `eb6f726d…` / fileSha `77fb2b66…` / 39,589 行。live 1280×1354 真机：动作菜单 top 355.125、bottom 1346（8px 边距），可滚动，最后一项 bottom 1337.5；截图 `_diag/rework_20261223/menu-fixed-1354.png`。live state client hash `77fb2b66…` == repo、runtime build.id `eb6f726d…`、instance epoch 3。
- **独立复验**：verifier **PASS**（无 P0/P1）——旧 86 重放新回归 1 fail、当前 client 297 pass；live 1280×1354 菜单 top 355.125 / bottom 1346，36 按钮，滚动到最后一项可命中；报告 `_diag/rework_20261223/verifier/REVIEW-MENUCLIP.md`。

## 14. 2026-12-25 晚上：点击回应池 7→9 段（补回 R70 新素材）

- **用户反馈**：点击鲨猪只有几个动作轮换，记得很多素材可以作为点击回应。
- **根因**：`SPG_REACT_CLIPS` 仍是 R69 的 7 段；R70 新入图集且 `config/character.json` 的 clicks 5 段之一 `点击回应-开心跃动` 和 `点击回应-比心` 没同步进池（5 个点击回应只用了 3 个）。
- **修法**：补两段→9 段（全部 5 个 label=点击回应-* 都在池里）；加断言锁「所有点击回应 label 都进池」与「9 段轮转可达不连播」。其余互动长段未进池（2s 点击窗口约束，要全 14 需另调窗口）。
- **验证**：client **297** pass、build `3e0dcc75…` / fileSha `35f987d0…` / 2,320,299 B / 39,590 行；live state client hash == repo、runtime build `3e0dcc75…`、instance epoch 4。
- **独立复验**：verifier **PASS**（无 P0/P1）——全部 5 个点击回应入池、旧7原样；18步轮转9段完整×2无连重 / 1000次随机洗牌9/9可达；报告 `_diag/rework_20261223/verifier/REVIEW-CLICKPOOL.md`。

## 15. 2026-12-25 21:24：点击池扩到「互动14」整组 + 点击窗口 2s→2.6s

- 用户确认「都接进来吧」：`SPG_REACT_CLIPS` 改为动作菜单「互动」14 整组（5 点击回应 + 6 小动作 + 3 玩耍；包含上一轮补的开心跃动/比心，再补 stretch/shake/拍脸提神/celebrate/左右横跳）。测试锁池 == 互动14 且全池轮转可达。
- `core/life.js` 的 `REACT_MS` 2000→2600（最长 60 帧/24=2.5s +100ms 余量），避免点击动作被窗口截断；8s 用户窗口不变。core 712 / client 297 / integration 225 全过；build `4522c79d…` / fileSha `c1b644a5…` / 2,320,441 B / 39,591 行。
- 线上：state client hash == repo `c1b644a5…`、runtime build `4522c79d…`、instance epoch 6。
- **独立复验**：verifier **PASS**（无 P0/P1）——池=互动14 精确、1000次洗牌全14可达；用户点击/功能点击 3600 到期、8s 窗口不变；报告 `_diag/rework_20261223/verifier/REVIEW-CLICK14.md`。

## 16. 2026-12-25 21:40：状态机修复——工作 + 昏迷时点击结束不再乱跳

- **用户反馈**：工作状态 → 点一下做动作 → 做完又昏倒 → 又工作，很乱。
- **根因**：`resolveFeature` 在 `fromFeature && !current`（click 到期 / featureClear 删除）时直接 put best feature，没先恢复底层 work(60)，残余 mood(50) 就把动作写成 sleep；下一拍 work/snapshot 又顶回 work。旧 user-source click 走 settle 所以正常，新运行时点击走 `runtime.feature(click)` 才暴露。
- **修法**：该分支先 `settleBase(state,at)` 恢复 work/wait/idle，再按优先级让残余 feature 接位。新增 core 断言（click 到期、dnd clear、无 work 仍 sleep）+ integration runtime 用例；core **713**、integration **226**、client **297**。
- **线上**：deploy reload instance epoch 7；client hash `c1b644a5…`、runtime build `4522c79d…` 未变（只改 core/life）。state.debug.build.modules 不含 core/life.js（既有），不能以它自证。
- **独立复验**：verifier **PASS**（无 P0/P1）——旧 core 重放新用例 1 fail、新代码过；click 到期→work / waiting→wait60 / dnd clear→work / 无 work→sleep50；40000步随机序列异常0；报告 `_diag/rework_20261223/verifier/REVIEW-STATE-FIX.md`。

## 17. 2026-12-25 22:05：全量状态机审计——canReplace 到期窗口 / walk/to 优先级倒挂

- **审计**：通读 core/life；新增 `test/core/state-machine-invariants.test.mjs`（30k 步 LCG fuzz 不变量）+ 2 条定向：到期未 tick 的 click + work/snapshot 不能越过活跃 dnd90；walk/to 不能越过 click90（mood50 可让路）。外部 500k 步全事件 fuzz 0 违例（修前有 highest-feature 被跳过）。
- **发现**：canReplace 在 until<=now 时无条件放行，随后 putAction 不 resolveFeature → 到期瞬间的 work/snapshot（或 walk/to）可用低优先级动作压过仍活跃的 dnd90/click90/meal90。修法：在这四处放行动作后调用 resolveFeature；不在 reduce 末尾无条件 resolve（会抢在 tickLife 前 settle 掉到期 eat，aftertaste 丢）。
- **验证**：core **716**、integration **226**、client **297** 全过；build 不变 `4522c79d…`/`c1b644a5…`；deploy 后 instance epoch 8。

- **独立复验**：verifier **PASS**（无 P0/P1）——旧 core 3 条新测失败、新代码全过；500k 事件 588,457 checks bad0（aftertaste 3263）；报告 `_diag/rework_20261223/verifier/REVIEW-STATE-AUDIT.md`。P2：walk/to 被90压回仍改 flip、user click/feed resolve 缺定向（fuzz 过）。
