# ROADMAP —— 桌宠新地基（2026-12-05 起）

> 这份文件是 R1–R8（2026-12-05 起）的任务板与验收矩阵；**2026-12-17 最新落地状态看 [STATUS.md](STATUS.md) §10** 与各自现行 SPEC。
> 状态图例：`待派` / `进行中` / `待验收` / `完成` / `阻塞`。
> 规矩：一个任务只有在**验收命令跑过、证据落盘**后才能从 `待验收` 改成 `完成`。

---

## 0. 目标（用户原话，不可改写）

> "我现在做的东西已经完全可以说是新产品了；还是作为 DSH 插件，但要摆脱 dsh-pet，
> 做一个比它好 10 倍的桌宠插件；现在的目标就是换地基。"
> "打造新的完美架构。"

2026-12-05 用户对 R6 方向的纠正（优先级高于上面三条）：

> "第二只角色是什么？"
> "你连鲨猪都还没做好呢。不考虑第二只。"

拆成三条：
1. **换地基**：表现层不再依赖 dsh-pet 的 webm 视频槽位；单写者、一个时钟、可测、可扩展。（R1–R5 已完成）
2. **把鲨猪做好**：只有一个角色，把它"活、准、应"做出来；不再扩第二条产品线。
3. **好 10 倍**：按 `docs/PET-RUNTIME-DESIGN.md` §1 的十项口径验收，不靠感觉；但十项是上限，不是下一批任务书。

## 1. 不可协商的不变量

| ID | 不变量 |
|---|---|
| SPEC-C1 | 全插件只有一个"当前实例"权威（`lib/lifecycle.js`），不许第二套实例门。 |
| SPEC-C6 | **尺寸只有一个来源**：`display.scale`（由角色档案 + 图集源宽算出）。任何客户端、任何历史页面都不得改变尺寸。 |
| SPEC-C7 | **客户端只报事实，不写决策**：客户端可以上报视口/拖拽/点击，但不能根据"屏幕上现在是什么"反推并写回状态。 |
| SPEC-C8 | **发布必须自证**：产物带 build id；旧 bundle 不得写姿态。 |
| SPEC-C9 | **用户不是测试执行器**：任何"需要用户强刷/开无痕/回我好了"的交付都算未完成。 |

## 2. 里程碑

| 里程碑 | 内容 | 验收 |
|---|---|---|
| **R1 地基收口**（本轮） | 姿态/尺寸宿主单一权威；build id 交付自证；可信验收基线；文档对齐 | 本文件 §3 全部 `完成` + §4 全绿 |
| **R2 旧导演退场**（2026-12-05 完成） | 运行时开启时旧引擎零 /anim、零锁、零观察；默认开启；回退套件显式 `runtime:'off'`；面板/日记/委托改调 L2 仍属 R4 | 旧 director 零写（集成用例计数）+ 169/114 + 561 全绿 |
| **R3 拔掉 dsh-pet**（2026-12-05 完成） | 安装默认只装本插件；dsh-pet 改为 `-WithDshPet` 可选回退；无 dsh-pet 时 Canvas2D 正常渲染 | 全新 `DSH_HOME` 只装本插件 → 宿主起、像素门禁 PASS |
| **R4 好 10 倍** | R4.1 分层/叠加层已完成（食物叠层 + 播放速率）；三档降级、多角色、空闲 CPU、真正的两角色混合待做 | 十项口径逐条有数据 |
| **R6 把鲨猪做好**（2026-12-05 接管） | 不再加新地基/新角色；把唯一的鲨猪的"活、准、应"做出来 | 17 段动作 + 25–75s 行为 + 3 种点击回应 + 喂食锚点 + 功能反应；576/162+114/像素全绿 |

R2–R4 只在这里定方向和验收；开工前必须先把对应任务板补出来。

---

## 3. R1 任务板

| ID | 任务 | 负责人 | 主要文件 | 验收 | 状态 |
|---|---|---|---|---|---|
| T1 | 角色档案加 `display`（源宽/宠物宽），`loadCharacter` 校验并合并 | 工程师 A | `config/character.json`、`lib/character.js` | 单测：缺字段回落默认、非法值被拒 | 完成 |
| T2 | `createLife` 接受 `screen` 初值；`pose/set` 不再接受 `scale` | 工程师 A | `core/life.js`、`test/core/life.test.mjs` | 单测：默认 scale = 传入值；pose/set 带 scale 被忽略 | 完成 |
| T3 | 运行时从图集源宽 + 宠物宽算 `display.scale`，快照新增 `build`/`display`/`pose.settled` | 工程师 A | `lib/runtime.js`、`lib/index.js` | 集成：快照字段与值；关闭时字段不变 | 完成 |
| T4 | 姿态持久化：`settings.pose = {x,y,flip,v}`；启动时决定 `settled` | 工程师 A | `lib/index.js`、`adapters/dsh/routes.js`、`test/integration/runtime.test.mjs` | 集成：拖拽→落盘→重启保持；首次 settled=false | 完成 |
| T5 | `/runtime/input` 姿态写入忽略 `scale`（build 只做诊断，不做门禁） | 工程师 A | `adapters/dsh/routes.js`、`test/integration/runtime.test.mjs` | 无 build/错 build → 200 且 x/y 生效、尺寸不变；旧客户端不可改尺寸 | 完成 |
| T6 | 客户端删除 legacy scale 检测/冷却，只按快照渲染；首次 settled=false 只摆一次 | 工程师 B | `lib/client/parts/86-runtime-mount.js`、`test/client/runtime-mount.test.mjs` | 客户端测试：不写 scale、不重复 POST、旧快照不顶回 | 完成 |
| T7 | build id：构建时算 id 注入 bundle + 写 `lib/client-build.json`；客户端不匹配只 reload 一次 | 工程师 B | `scripts/build-client.mjs`、`lib/client-build.json`、`86-runtime-mount.js`、`lib/client.js` | 构建自洽；模拟 mismatch 只 reload 一次 | 完成 |
| T8 | 像素探针：headless Chromium 打开真实页面，断言渲染比例 = `display.scale`、只有一只宠物、截图 | 工程师 C | `scripts/probe-pixels.mjs` | 连续 3 次冷启动同一结果 + 截图 | 完成 |
| T9 | 图集构建期门禁：页数/文件/尺寸/帧矩形/总体积，接进 precommit | 工程师 C | `scripts/atlas-gate.mjs`、`scripts/precommit.ps1` | 故意删一页 → 门禁红；正常 → 绿 | 完成 |
| T10 | 回归脚本支持 `-Api`，可在 staging 跑完整 169+114 | 工程师 C | `test/run.ps1` | `run.ps1 -Api http://127.0.0.1:3099/sharkpig-games` 全绿 | 完成 |
| T11 | `deploy.ps1` 识别 junction：不假复制，自证改看 build id | 工程师 C | `scripts/deploy.ps1` | junction 下输出"无需复制"+ 自证通过 | 完成 |
| T12 | 文档：ADR-002、STATUS 重写、CHANGELOG、AGENTS 更新 | PM | `docs/ADR-002-pose-authority.md`、`docs/STATUS.md`、`CHANGELOG-optimization.md`、`AGENTS.md` | doc-gate 通过 + 数字与代码一致 | 完成 |
| T13 | 发布：版本 0.3.0、构建、staging 冷启动 3 次、真机一次重启 | PM | `package.json`、`lib/client.js` | 冷启动 3 次尺寸不变；`/state` hash = 仓库 | 完成 |
| T14 | 修三条存量红：atlas.test 旧右键断言、doc-gate 的 `.json` 误报、director 的 `blocked=work` 诊断 | PM | `test/core/atlas.test.mjs`、`scripts/doc-gate.ps1`、`lib/director.js` | 对应门禁/断言转绿 | 完成 |

### R2 任务板（旧导演退场 · 进行中）

| ID | 任务 | 负责人 | 文件 | 验收 | 状态 |
|---|---|---|---|---|---|
| T20 | 旧 director 增加 `muted` 门：muted 时 `request` / `ensureLock` / `postClip` 全部空转 | 工程师 D | `lib/director.js` | 单测：muted 时 0 次 `/anim`、0 次 `/lock` | 完成 |
| T21 | 接线：运行时开启时不启动旧 director；开关切换时 start/stop 并释放已持锁 | 工程师 D | `lib/index.js`、`adapters/dsh/scheduler.js` | 集成：开→关→开，旧路径计数符合预期 | 完成 |
| T22 | `runtime.onEnabledChange` 回调（启停旧引擎用） | 工程师 D | `lib/runtime.js` | 单测：`setEnabled` 恰好触发一次 | 完成 |
| T23 | 默认开启：`settings.runtime` 缺省视为 `canvas`；显式 `off` 才回退 | 工程师 D | `lib/index.js` | 集成：无 `runtime` 字段 → `enabled=true` | 完成 |
| T24 | 唯一写者证据：运行时开启时旧路径零写；关闭时旧路径照常 | 工程师 D | `test/integration/runtime.test.mjs`、`test/integration/director-lock.test.mjs` | 计数断言 + 开关往返 | 完成 |
| T25 | 回归 + 文档 + 提交（114 在 runtime=off 下跑；像素在 runtime=on 下跑） | PM | `docs/STATUS.md`、`CHANGELOG-optimization.md` | `npm test`、169+114、像素 PASS | 完成 |
| T26 | 架构棘轮：新桥接层拆出 `lib/director-bridge.js`、`readPetScreen` 拆出 `lib/pet-screen.js` | PM | `lib/director.js`、`lib/index.js` | 棘轮 2/2：director ≤450、index ≤1500 | 完成 |
| T27 | 回退套件显式声明 `runtime:'off'`；工作让路用例改为"测试自持锁"模拟外部控制器 | PM | `test/integration/host.test.mjs`、`test/integration/director-advance.test.mjs`、`scripts/director-timeline.mjs`、`test/run.ps1` | host 78/78、director-advance 1/1、114 全绿 | 完成 |

### R3 任务板（拔掉 dsh-pet · 完成）

| ID | 任务 | 负责人 | 文件 | 验收 | 状态 |
|---|---|---|---|---|---|
| T30 | `install.ps1` 默认只装插件；dsh-pet 改 `-WithDshPet` 可选 | PM | `install.ps1` | 干净 home 安装：无误装 dsh-pet、无素材/补丁步骤 | 完成 |
| T31 | 修 `id: dsh-pet` 正则误命中 `dsh-pet-games` 的安装判断 bug | PM | `install.ps1` | dump 输出下 `$petInstalled=false` | 完成 |
| T32 | 无 dsh-pet 的端到端实证：全新 `DSH_HOME` 只装本插件 → 起机 → 像素 | PM | —（staging 证据） | 宿主 2s 起、`/runtime` enabled、像素 PASS | 完成 |
| T33 | 文档：AGENTS 安装手册 / STATUS / ROADMAP 同步 | PM | `AGENTS.md`、`docs/STATUS.md`、`docs/ROADMAP.md` | doc-gate 通过、安装说明与脚本一致 | 完成 |

### R4.1 任务板（分层/混合 · 进行中）

| ID | 任务 | 负责人 | 文件 | 验收 | 状态 |
|---|---|---|---|---|---|
| T40 | 渲染器支持叠加层 + 播放速率 | 工程师 E | `lib/client/parts/84-runtime.js` | vm 单测：先底图后叠加、`rate` 生效、destroy 清空 | 完成 |
| T41 | 快照新增 `overlay`；喂养在宿主侧注入食物叠层并自动过期 | 工程师 E | `lib/runtime.js`、`adapters/dsh/routes.js` | 集成：feed→overlay 出现/过期；关闭时无字段 | 完成 |
| T42 | 挂载层加载 `/pic/<key>.png`，按 bounds 定位并 `setOverlay` | 工程师 E | `lib/client/parts/86-runtime-mount.js` | 客户端测试：位置/尺寸/清空/缓存 | 完成 |
| T43 | 重新构建客户端 + 视觉证据（真页面截图有食物叠层） | 工程师 E | `lib/client.js`、`lib/client-build.json` | 截图 + 像素探针不回归 | 完成 |
| T44 | 回归 + 文档 + 提交 | PM | `docs/STATUS.md`、`CHANGELOG-optimization.md` | 561+、169+114、像素 PASS | 完成 |
| T45 | 对齐喂食时序：meal 在第一口启动，`questEvent('feed')` 不再 restart（否则 +3.6s 打断吃动画、叠层提前失效） | PM | `adapters/dsh/routes.js`、`lib/index.js` | `/feed` 返回时 action=eat 且叠层可见；ratchet 1500/1550 | 完成 |

### R4.2–R4.5 任务板（好 10 倍 · 进行中）

| ID | 任务 | 负责人 | 文件 | 验收 | 状态 |
|---|---|---|---|---|---|
| T50 | **R4.2 多层合成**：快照新增 `effects`（睡意 zzz，吃与困同时在场时出现）；客户端把"食物 + zzz"合成一个叠加列表 | 工程师 F | `lib/runtime.js`、`lib/client/parts/86-runtime-mount.js`、`lib/client.js`、`lib/client-build.json`、对应测试 | 吃+困时两项同屏；截图；关时无字段 | 完成 |
| T51 | **R4.4 CPU/绘制探针**：headless Chromium 量 10s 空闲的 TaskDuration 占比、帧数、堆；阈值可配 | 工程师 G | `scripts/perf-probe.mjs` | staging 实测数据 + PASS/FAIL；数字进文档 | 完成 |
| T55 | **R4.4b 空闲成本优化**：帧号/姿态/叠加都没变时**不重绘**（24fps 动作不再按 60fps 画）；`/runtime` 轮询空闲退避（10Hz→4Hz，动作变化立刻回 10Hz）；用 T51 探针复测 | 工程师 I | `lib/client/parts/84-runtime.js`、`lib/client/parts/86-runtime-mount.js`、测试 | 复测 taskPct 明显下降；169+114/像素不回归 | 完成：真画 24/s（原 60）、轮询 4/s；taskPct 中位 **2.647%**（−0.19pp） |
| T52 | **R4.3 降级链**：Canvas2D → 静态帧（无 rAF，只画一帧）；能力字段与降级原因可观测。WebGL 单独立项，不假装实现 | 工程师 H | `lib/client/parts/84-runtime.js`、`test/core/atlas.test.mjs` | 强制静态档：不排 rAF、仍有画面、stats 标降级原因 | 完成 |
| T53 | **R4.5 换肤/多角色**：评估"同一图集 tint/变体"与"每角色一套图集"两条路，给出成本与结论 | PM | 评估记录 | 结论：tint 否掉（像素猪会整体串色、食物也变色）；做 T56 的"角色→图集"配置注册表 | 完成 |
| T56 | **R4.5 多角色地基**：`character.display.atlas`（相对路径，默认 `assets/pet/atlas`）+ 运行时默认用它；非法路径回退 | 工程师 J | `config/character.json`、`lib/character.js`、`lib/runtime.js`、测试 | 改 character.json 的 atlas 指向即换图集；`..`/绝对路径被拒 | 完成 |
| T57 | **过程加固**：受守卫的 `scripts/staging.ps1`（只接受 %TEMP% + `.spg-sandbox`、拒绝真实 home/3080）；纪律里写明禁止手写 staging 启动 | PM | `scripts/staging.ps1`、`AGENTS.md` | 用户 home / 真实 `.dsh` / 3080 三种输入被拒 | 完成 |
| T54 | **R5 功能迁移**：面板/日记/委托改调 L2 意图；气泡迁到新渲染器 | 待定 | — | 下一阶段拆分 | 待派 |

### R5 气泡迁移任务板（进行中）

| ID | 任务 | 负责人 | 文件 | 验收 | 状态 |
|---|---|---|---|---|---|
| T60 | `runtime.say(text, ms)` + 快照 `speech`（过期自动清） | 工程师 K | `lib/runtime.js` | 单测：出现/过期/关闭无字段/文本夹取 | 完成 |
| T61 | `lib/index.js` 用 `say()` 包装替换 7 处 `pet.say`：运行时开启走新气泡，关闭走旧回退 | 工程师 K | `lib/index.js` | 集成：enabled → `speech` 有且 `/broadcast`=0；off → 旧 `pet.say` | 完成 |
| T62 | 客户端气泡：shadow root 里的 DOM 气泡，按 pose/bounds 定位、到时自动隐藏、不挡指针 | 工程师 K | `lib/client/parts/86-runtime-mount.js` | 客户端测试：文本/显隐/清理/不拦截 pointer | 完成 |
| T63 | 构建 + 真页面气泡截图 + 文档/提交 + 发布 | PM | `lib/client.js`、`lib/client-build.json`、docs | 截图；npm test；169+114；像素 | 完成 |

**批处理顺序**（同一文件同一时间只有一个负责人）：
1. 批 1（并行）：T50（runtime+mount）与 T51（scripts，独立）。
2. 批 2：T52（84-runtime，建立在 T50 之后）。
3. 批 3：T53 评估 → 决定 T56；T54 拆任务书。

### R6 任务板（把鲨猪做好 · 2026-12-05 接管）

> 验收口径是**一个工作日的真实体验**，不是功能清单：它要在场、会自己找事、点它有不同反应、
> 吃东西看得出在吃、产品里的日子它知道。任何一项只在单元测试里成立、真机看不见，都不算完成。

| ID | 任务 | 负责人 | 文件 | 验收 | 状态 |
|---|---|---|---|---|---|
| R60 | **长尾动作进图集**：8 段（挠头/拍肚/抖身/看天/原地蹦/害羞/歪头/回味短） | PM | `design/runtime-spike-v2/`、`assets/pet/atlas/` | atlas-gate PASS；17 动作；总字节 <10 MiB；预览条逐段可视检查 | 完成：17 动作 / 842 帧 / 8.92 MiB |
| R61 | **行为时钟**：自主动作扩到 7 条；`minIdle` 25–75s、`cooldown` 45–120s；`lastAmbient` 不连续同段 | PM | `core/behaviors.js`、`core/life.js`、`test/core/life.test.mjs` | 单测：61s 才可能出手；300 seed 分布 4 种动作；真机采样 | 完成：真机 120s 内 scratch 每约 50s 一次 |
| R62 | **点击变体**：客户端在 react/shy/tilt 间轮换；同一段不连续两次 | PM | `core/life.js`、`lib/client/parts/86-runtime-mount.js`、测试 | 连点至少 2 种；不写尺寸/位置 | 完成：真机连点三次 = 挥手/害羞/歪头 |
| R63 | **喂食锚点**：`eat` 的食物落点改到嘴/脚边（`anchorY-h*0.10`），默认动作保持原落点 | PM | `lib/client/parts/86-runtime-mount.js`、`test/client/runtime-mount.test.mjs` | 真机截图：食物在嘴前；client 用例 | 完成：`design/runtime-preview/r63-food-before/after.png` |
| R64 | **功能反应**：委托领取 → 一次 `celebrate`；番茄钟完成原有。**日记刻意不演**：写好了本身就是反馈，再演一段反而打扰（克制原则） | PM | `adapters/dsh/routes.js`、`test/integration/runtime.test.mjs` | 集成：claim → intent=celebrate | 完成 |
| R66 | **放桌上接新运行时**：运行时开启时不再依赖旧 dsh-pet `/position`；姿态落到食物处 + eat + 叠层 | PM | `adapters/dsh/routes.js` | 真机：pose=0.3/0.8、action=eat、overlay=food | 完成（瞬移版；平滑走路见 R67） |
| R67 | **放桌上平滑走过去**：运行时 `walkTo` + core `walk/to`（from/to + ms smoothstep，二维），到位后再 eat | PM | `lib/runtime.js`、`core/life.js`、`adapters/dsh/routes.js` | 真机：x/y 连续、终点精确、随后 eat + overlay | 完成：截图 `design/runtime-preview/r67-walk.png` |
| R68 | **删除游乐园·猜词**（用户判定没人用）：core / 适配层 / `POST /arcade/word` / `/state.arcade` / 存档字段 / 食堂第四页签 / harness 全链路移除 | PM | `core/`、`adapters/dsh/`、`lib/`、`test/` | 432/162/114 全绿；旧档 arcade 字段丢弃 | 完成（2026-12-10） |
| R69 | **点击手感回归**：恢复 dsh-pet 的 `click-duck` 音效（音量 0.5 / 100ms 节流）+ squash 特效；回应从固定 3 段扩到 7 段（洗牌、不连重） | PM | `86-runtime-mount.js`、`84-runtime.js`、`routes.js`、`assets/sound/` | staging 8 连点出现 7 段不同回应；Audio.play 命中；squash 期间 bbox 变矮 ~6.7%；`/sound/` 200 | 完成（2026-12-10） |
| R70 | **45 段原素材全量入图集 + 右键动作菜单**：不再只留 17 个游戏动作；每段 webm 一个动作（label 用原片段名），右键「🎬 动作」按片段前缀分组，点一个本地预览 4s | PM | `design/runtime-spike-v2/`、`assets/pet/atlas/`、`86-runtime-mount.js`、`atlas-gate.mjs` | 图集 45 动作 / 2173 帧 / 44 页；菜单 45 项 / 13 组；预览「比心」截图；gate 362 条 PASS | 完成（2026-12-11） |
| R71 | **对话 / 表情包 / 碎碎念配图 / 设置 / 物理抛掷 / 桌面模式**：对话面板 + 12 张鲨猪表情包；碎碎念模型句与可选配图；设置面板（点击音、对话、碎碎念、物理、桌面）；拖拽末速度抛飞 + 重力/四壁弹球（恢复 0.78）/身体边界；Electron 透明置顶桌面壳（默认鼠标穿透，Pet 命中才可交互） | PM | `core/{settings,memes}.js`、`adapters/dsh/{chat-llm,routes,snapshot,desktop-routes}.js`、`lib/{save,runtime,index}.js`、`lib/client/parts/{85-chat-settings,86-runtime-mount,50-panels,30-css}.js`、`assets/{desktop,desktop-shell}/` | 48 项客户端单测；真机：地面平甩 4s 内多次四壁反弹、轻拖不触发；原生窗 2048×1112、透明 alpha=0、宠物常驻；全量 162+114 全绿 | 完成（2026-12-11） |
| R65 | **收口**：回归 + 构建 + 视觉自证 + 提交 | PM | `docs/`、`lib/client.js`、`lib/client-build.json` | 592/592、169+114、像素；截图进 `design/runtime-preview/` | 完成：2026-12-05 全部通过 |

### R7 旅行 / 属性 / 护照（2026-12-11 用户解冻）

> 用户明确要求「100 城旅行 + 属性 + 护照」；第一切片已落地，后续已补 AI 导演/记忆/季节/640 Atlas。**多段剧本/长期关系网/事实来源逐条核对**仍属后续。

| ID | 任务 | 负责人 | 文件 | 验收 | 状态 |
|---|---|---|---|---|---|
| T80 | 100 城数据（6 洲 22/24/14/14/16/10；12 深 + 88 标准；160 卡/36 纪念品/12 小吃/12 NPC） | 工程师 | `core/cities.js` | 单测：数量/配比/唯一 id/深度 6 卡 | 完成 |
| T81 | 四属性/五级/旅行层级/称号 | 工程师 | `core/attributes.js` | 单测：阈值/层级/no-dump/称号 | 完成 |
| T82 | 旅行规则：装饭/扣料/45 分钟/结算/读卡/收卡/城市页/纪念品/属性幂等 | 工程师 | `core/travel.js` | 单测：库存/锁城/早结算/重复卡/页满/纪念品 | 完成 |
| T83 | 旅行投影：100 城 Atlas/护照/AI 边注字段 | 工程师 | `core/travel-view.js` | 单测/集成：/state.travel 形状 | 完成 |
| T84 | 路由：pack/settle/read/collect/ps；独立 HTTP 壳 | 工程师 | `adapters/dsh/travel-routes.js`、`routes.js` | 集成：成功/拒绝/自动结算/PS 兜底 | 完成 |
| T85 | 存档：attrs/travel/postcards/destinations/souvenirs/cardPs | 工程师 | `lib/save.js` | 旧档默认、脏值收敛、卡缓存上限 | 完成 |
| T86 | 宿主：45 分钟 tick 自动结算、专注体力每日 +1 | 工程师 | `lib/travel-host.js`、`lib/index.js`、`scheduler.js` | 集成：/reload 后 tick 结算；专注体力只加一次 | 完成 |
| T87 | 客户端：右键菜单「🍀 旅行」460 场景化手账；庭院/小屋/火车/归来；主角为原创矢量鲨猪（非图集原图）；门/地图/行囊/相框/护照/邮箱/信封都是可点物件；无页签 | 工程师 | `lib/client/parts/81d-travel-game.js`、`81e-travel-scenes.js`、`80-canteen.js`、`50-panels-core.js`、`86-runtime-mount.js`、`30-css.js` | staging 场景截图；独立面板；100 城列表 | 完成 |
| T88 | 回归：核心/集成/前端 harness/构建自证/文档 | PM | `test/`、`docs/`、`lib/client.js` | `npm test` 629/629；harness 162/162；构建自证；宿主 114 见 STATUS §7.2（共享 dsh-pet 锁，107/114） | 完成（旅行部分） |
| T89 | AI 导演简报：模型只写前提/选项文案；选项固定 follow→知识、detour→手艺；失败规则兜底 | 工程师 | `core/travel-brief.js`、`adapters/dsh/travel-llm.js`、`travel-routes.js`、UI | 单测收敛/兜底；集成 brief/pack/settle | 完成 |
| T90 | 旅行记忆：每趟一条（城市/卡/前提/选择）；护照展示；AI PS 可引用末尾记忆 | 工程师 | `core/travel.js`、`core/travel-view.js`、`lib/save.js`、UI | 单测记忆/属性幂等；集成 memories | 完成 |
| T91 | 季节卡：本地春季进池（北 3–5 / 南 9–11） | 工程师 | `core/season.js`、`core/travel.js`、`core/travel-view.js` | 单测南北半球/季节池 | 完成 |
| T92 | 640×480 Atlas 覆盖层与 100 图钉聚合 | 工程师 | `lib/client/parts/81-travel.js`、`30-css.js` | staging：100 图钉/6 洲/点击详情；截图 `design/travel-ui-atlas-640.png` | 完成 |
| T93 | 路线引擎：12 deep + 88 standard + 家；Dijkstra/经由（0–2）/体力/休息/野宿/近道/遭遇 | 工程师 | `core/travel-route.js` | 单测 12/12：最短路/via/确定性/照片/体力/坏输入 | 完成 |
| T94 | 路线结算：pack via、settle events/photos/stamina/journal；事件属性加成；照片入库 | 工程师 | `core/travel.js`、`core/travel-view.js`、`adapters/dsh/travel-routes.js`、`lib/save.js` | 核心 9/9；集成 route/pack/settle/album | 完成 |
| T95 | 相册：`postcards.photos` 200 上限；普通/道具/唯一；拍立得网格 + 大图查看 | 工程师 | `core/travel.js`、`travel-view.js`、`lib/save.js`、UI | 旧档清洗；staging 相册/大图截图 | 完成 |
| T96 | 场景化 UI：庭院/小屋/火车/归来；门切换、院门出发、信封结算；地图图钉选城/经由；行囊装饭；结果摊行李；相册/护照/邮箱覆盖层；46px 统一圆形热区 + 幕布过渡 | 工程师 | `lib/client/parts/81d-travel-game.js`、`81e-travel-scenes.js`、`81b-travel-v2.js`、`30-css.js` | 460 无横向溢出；场景交互截图；harness 162 | 完成 |

**后续（明确未做）**：多段旅行剧本/长期关系网、城市事实逐条来源核对、小窝陈列。

**停派（2026-12-05 冻结，2026-12-11 局部解冻）**：

- 第二只角色 / 换季皮肤 / 多角色切换入口——用户原话"不考虑第二只"。
- WebGL 渲染档——Canvas 已满足当前画面；没有用户可见收益前不投入。
- 真正的双角色分层混合——需要新素材管线，排在"把鲨猪做好"之后。
- **旅行/属性/护照已解冻**（R7）；AI 导演/记忆/季节/640 Atlas 已接第一切片，多段剧本/关系网仍是后续。

### R8 任务板（打鲨猪 · 2026-12-15 接管）

> 2026-12-14 审视结论：上一任只交了独立样片，没有接入本体，规则内联、重开漏状态、奖励/日记是假反馈。
> 2026-12-15 用户拍板：**本体直接进入游戏状态**；**结算奖励/日记不做**；结算文字精简；模块全权接管。
> 同日二次反馈：**乐恩脚 BOSS 版还没做，应该还开放不了**——先关闭旧实验版（3 心 + 投食 AI）入口；用户随后选定
> **方案 B「金锅大满贯」** 并交由工程师全程重做（F8）。F8 已完成：3 锅上菜、随机锅位、落点预览、一杆/干净奖励、Boss 1→2→3 连发；
> 四档（老七拳纯揍/BOSS、乐恩脚纯揍/金锅 BOSS）当前全开。
> 同日晚用户试玩反馈：“没搞懂流程 / 第一脚没踢进怎么办 / 还在瞄准猪就在动 / 脚部图片锯齿”。追加 F9：
> 金锅首次开场 3 步玩法卡 + `? 怎么玩` 暂停帮助；Boss 金锅模式不游走；踢空 0.42s poof 回位 + 三处重踢引导；脚部原画 `clean-boot.py` 重做。
> 当前事实与验证明细见 [`FIGHT-SLICE.md`](FIGHT-SLICE.md)。
>
> **2026-12-16 凌晨：用户反馈“这套玩法还是不好玩”，经多轮设计脑暴后重做为 v2「金锅大满贯 · 一锅到底」**（F10）：
> 切配（水果忍者）→ 打料（乐恩脚踩料）→ 掌火（星露谷拉条）→ 上菜（随机猪/锅位置 + 方向/力度摆动，一键锁定，**无落点影子**）；
> 1/2/3 各有自己的失败线、失败整局从切配重来；上菜不失败，可无限试、每次 −15 分；四段各 100、总分 400；
> **成功上菜按总分恢复猪猪食堂饱食/渴度（满分各 +100，封顶 100），每天仅第一次成功发奖**（`POST /feast/reward`）。
> v1 的三锅/三心/弹幕/右键弹反/落点预览/隐藏分/无奖励被取代；老七拳与乐恩脚纯揍保持原样。

| ID | 任务 | 负责人 | 文件 | 验收 | 状态 |
|---|---|---|---|---|---|
| F1 | 规则抽离到零 IO 的 `core/fight.js`；一局初值/重置、伤害、得分、评级、Boss 权重池、最高分 key | 工程师（接管） | `core/fight.js`、`test/core/fight.test.mjs` | `node --test test/core/fight.test.mjs` 8/8；重置逐项断言 | 完成 |
| F2 | 战斗动作进主图集（10 段 `fight-*` / 116 帧），旧 45 段与包围盒不变 | 工程师（接管） | `design/fight/tools/build-atlas.py`、`assets/pet/atlas/` | `node scripts/atlas-gate.mjs` PASS（386 条；55 动作/46 页/2289 帧） | 完成 |
| F3 | 本体游戏态：同一 renderer + 同一 shadow root + 全屏输入/HUD/FX；无 iframe/新窗口/第二只猪 | 工程师（接管） | `lib/client/parts/83-fight.js`、`84-runtime.js`、`86-runtime-mount.js` | staging 真右键 → 菜单点击 → 画布 1→2（原 renderer+FX）；`/menu/action` 0 请求 | 完成 |
| F4 | 老七拳纯揍/BOSS、乐恩脚纯揍收口；纯揍可达评级；最高分四组合隔离 | 工程师（接管） | `core/fight.js`、`83-fight.js`、`test/core/fight.test.mjs` | 单测；staging 纯揍 B 2113 + 新纪录；四档最高分 key 隔离 | 完成 |
| F8 | **乐恩脚 BOSS 重做 · 金锅大满贯**：取消旧实验版（投食 AI + 3 心）；按用户选定方案 B 做成“把猪踢进金锅 3 次上菜”，含随机可达锅位、弹道/落点预览、一杆上菜/干净利落、本脚待结算分、Boss 1→2→3 连发、右键弹反、进锅/满贯演出 | 工程师（接管） | `core/fight.js`、`83-fight.js`、`docs/FIGHT-SLICE.md`、`test/core/fight.test.mjs` | 方案确认；core 8/8、当前完整 client 173/173、build/atlas/doc-gate 通过；staging 真机 3 锅命中 S 7302 + 新纪录 + 弹反 + 再来一局/退出；联调台 3/3 自然锅位、踢空、Boss 起手/弹反/连发、纯揍回归 | 完成 |
| F9 | **试玩反馈可读性 & 脚部素材**：首次进金锅先暂停弹 3 步玩法卡；`? 怎么玩` 暂停帮助；踢空 0.42s poof 回位 + 「没进/再踢一脚/锅还在原地」三处引导；金锅 Boss 不游走；脚部原画 clean-boot.py 去锯齿/黑边并缩到 172px 高；**金锅层保持透明叠层**（不得整屏盖住宿主页与猪），只给横幅局部暗底 | 工程师（接管） | `lib/client/parts/83-fight.js`、`design/fight/tools/clean-boot.py`、`design/fight/boot*.png`、`assets/pet/atlas/fight-fx-boot.webp` | staging：开场卡/帮助暂停/位置不动/miss→回位→重踢→3 锅（147f955 B 4943 / 38bac7c B 5135）；整屏背景 bug 修复后 page 1/nav 0/猪全程可见；core 8/8、client 173/173、build/atlas/doc-gate 通过；真机 kick 帧边缘无锯齿 | 完成 |
| F5 | 结算与边界：删奖励/日记/掉落；只留评级/标题/得分/最高分/三个按钮；最高分 KO 瞬间落盘 | 工程师（接管） | `83-fight.js`、`test/client/runtime-mount.test.mjs` | staging 结算卡文本核对；KO 期间退出仍保存；无 `/fight/*`、无存档写入 | 完成 |
| F6 | 重开/退出清洁：地鼠/弹飞/弹道/倒计时/蓄力全清；退出恢复宿主意图/姿态/叠层/气泡/away | 工程师（接管） | `83-fight.js`、`core/fight.js`、`86-runtime-mount.js` | 联调台地鼠/飞行中重开无幽灵；staging `✕`/`Esc` 后画布 1、宿主恢复、菜单可再开 | 完成 |
| F7 | 约束文件与文档：重写 `FIGHT-SLICE.md`，补齐 ROADMAP/STATUS 的交付与验证记录 | 工程师（接管） | `docs/FIGHT-SLICE.md`、`docs/ROADMAP.md`、`docs/STATUS.md` | doc-gate 通过；文档只描述当前运行版本 | 完成 |
| **F10** | **金锅大满贯 v2 · 一锅到底**（用户 2026-12-16 拍板）：四段主流程、1/2/3 各自失败线→整局重来、上菜随机位置+方向/力度摆动一键锁定且**无落点影子**、无限重试每次 −15、四段 0–100、每日首次成功→食堂饱食/渴度奖励（满分各 +100） | 工程师（接管） | `lib/client/parts/83-fight.js`、`adapters/dsh/feast-reward.js`、`lib/index.js`、`test/core/feast-reward.test.mjs`、`docs/FIGHT-SLICE.md` §0 | harness 四段 100/67/99/85→351；staging（build 83200950）：切配失败→整局 gen+1 重来；通关 93/67/100/85→345→reward 86→饱食/渴度各 +86（10/5→95.9/90.9）；第二次 POST already=true 不再发；②/③放空→重来；旧模式回归；奖励单测 5/5、client 套件全绿、build/doc-gate 过 | 完成（2026-12-16） |

**R8 验证记录（2026-12-15，staging 3099 + 独立 DSH_HOME；headless Chrome + CDP 真输入）**

- 自动：core 8/8；`runtime-mount.test.mjs` 49/49；`runtime-away.test.mjs` 8/8；`away-panel + travel-hots` 57/57；`build-client.mjs --check` 通过；`atlas-gate` PASS。
- 真机：右键菜单 9 项 → `🥊 打鲨猪` 同页进入；纯揍真点击 2013 伤害 → 结算 **B / 新纪录 / 2113**，`再来一局` 清回 0 伤 0 分且保留最高分；
  `✕` 退出画布回到 1；刷新后重进纯揍，最高分仍为 2113；乐恩脚真按住/拖方向/松手进入 `flying`，`Esc` 中途退出正常归还；全程 0 未捕获异常、无素材 404。
- 联调台（同一套 83/84 + 真实图集）：老七拳 BOSS 地鼠、缩壳开缝破壳、格挡三下破防、投掷格挡/完美格挡、瞬移打断、波次事件全部实测；
  乐恩脚纯揍真按住/拖方向/松手踢飞、撞墙、追踢、切回纯揍无锅/无 `本脚` chip。
- 金锅大满贯（2026-12-15，build 95acf29）：staging 真机右键进入 → 乐恩脚 BOSS，真实鼠标按预览落点连进 3 锅（锅位 678/342/585，预览 652/361/567），
  分数 2719→4983→7302；Boss 起手 1 次被真鼠标弹反，3 心未掉；结算 **S / 金锅大满贯 / 新纪录 / 7302**；`再来一局` 清空、`✕` 退出画布回 1。
  较早 build 的一次真机被 Boss 打空 3 心 → `你被打倒了/败/3016`，重开/退出正常。
  联调台：自然锅位自动瞄准 3/3（7305、S）；踢空本脚作废/锅不动/回原位；Boss 起手/左键弹反 +90/右键蓄力弹反
  不松手/`pots=2` 时 3 连发；3 心归零 → `你被打倒了/败`，再来一局回 3 心 0 锅。
- 入口：当前四档全开（`KICK_BOSS_ENABLED=true`）；关闭开关的降级路径（禁用「制作中」+ `startRound` 兜底）保留为紧急开关，不再作为当前状态。
- F9 试玩反馈（2026-12-15 晚，build 147f955 → 38bac7c，staging）：首次进金锅先弹 3 步玩法卡（`aiStarted=false`、猪/锅不动）→ 点开踢；
  2.1s 内 Boss 位移 0（`attack`）；`? 怎么玩` 暂停/继续正常；故意 miss（预览 210 vs 锅 934/769）→ 横幅/HUD/锅名/提示引导重踢，
  0.42s 后猪 poof 回原位、锅位不变；随后真鼠标按预览进 3 锅：**147f955 1555→2968→4943（B/新纪录）**；
  **撤掉整屏背景后的 38bac7c：1567→3227→5135（B/新纪录、3 心）**；再来一局不重复弹卡、退出画布回 1。
- **F9 二次修复（必须记住）**：中间 build ce2bc92 曾为浅色宿主对比度给 `.fg-root.fg-kickboss` 铺整屏深蓝渐变；
  用户当场报“乐恩脚 BOSS 像单独跳进一个页面 + 猪隐身”。根因：猪由宿主 renderer 画在游戏层下方，整屏底把它和宿主页一起盖住（并没有真实导航）。
  已撤回整屏背景（`adedcea`），恢复透明叠层；只给 `.fg-banner` 加局部暗底。staging build 38bac7c：**page target 1 / `frameNavigated` 0 / URL 不变 / `.fg-root` 背景透明**，
  开场/开始/踢空回位/进锅截图里猪与宿主页全程可见，横幅暗底清晰。
  脚部真机 kick 帧已用新 434×486 清理图，无锯齿/黑洞。
  期间 staging 存档的 `secondLife.status` 是唯一一次仅 staging 的临时 `away` 状态；改回 `home` 后验证，未触真实存档。

**R8 明确不做**：结算奖励、日记/食材/库存、宿主存档字段、`/fight/*` 路由、独立排行榜、iframe/新窗口/第二只猪、键盘战斗输入；
**也不得用整屏背景把宿主页/宿主 renderer 的猪盖住**（会像单独页面且猪隐身，用户 2026-12-15 晚实测打回）。
旧样片里的卡牌、铁头/求饶、按饱食度分难度不进入当前版本；`design/fight-demo.html` 仅作设计参考，不再加规则。
> **2026-12-16 v2 例外**：用户明确改为“金锅成功结算 → 每天首次恢复食堂饱食/渴度”，因此 v2 新增 `/feast/reward` 与 `canteen.lastFeastRewardDay`；
> 仍不做日记/库存/食材/独立排行榜/iframe/新窗口/第二只猪。v1 的“无奖励/三心/三锅”不再适用于乐恩脚 BOSS。

**R8 后续可调**：金锅模式的起手冷却（2.4/2.0/1.6s）、连发（1/2/3）、锅半径（80）与 B/A/S 门槛（2900/5200/7000）
需真人多轮试玩调参；投掷/踢飞/过伤阈值同样待试玩；触屏未单独 QA；无键盘战斗输入（仅 `Esc`）。
**不要给金锅 Boss 加回游走**（用户明确反馈瞄准时猪不能动）；纯揍版仍保留走位。

**R8 v2 验证（2026-12-16，staging 3099 + 联调台）**

- 切配 → 打料 → 掌火 → 上菜 全流程真输入：切配 93 / 打料 67 / 掌火 100 / 上菜 85（踢空 1 次）→ **总分 345**（前一版逻辑跑 100/67/99/85 → 351）；
  上菜 100 起每踢空 −15，保留同布局重试，落点偏左/右反馈；**无落点影子**。
- staging（build 83200950）：①切配放空 3 份 → 翻车「好料漏太多了！整锅重来」，gen 1→2，从切配重开，食堂未变；
  完整通关 345 → `reward=86`，`applied.food=86, drink=86`；食堂 10/5 → 95.9/90.9；`lastFeastRewardDay=2026-12-16`；
  立即再 `POST /feast/reward {win:true,total:400}` → `already:true, reward:0`，数值不变（每天仅首次成功）。
- 联调台：②打料放空 3 次 → 整局重来；③掌火烧焦 → 整局重来；切回乐恩脚纯揍/老七拳 BOSS 旧 HUD 正常；再进金锅从①开始；无未捕获异常。
- **金锅原画重做（2026-12-16 用户返图：旧锅粉色脏污 + 太小）**：不再复用 `snack.hotpot.png`，新做独立素材 `assets/food/fight.goldpot.png`（768×482、256色、约 103KB；`design/fight/pot-gen1.jpg` 原创生成 + `key-pot.py` 去绿幕/去双耳孔 4540px/量化）；游戏 `potW = r×3.35`、`potR=96` → 约 322×202（旧 142 的 2.3 倍）；光晕/蒸汽/目标圈/“金 锅”随锅放大；上菜力度条改挂鲨猪头顶；锅位按宽度夹紧；缺图兜底不复用旧 hotpot。
  - 联调台 95/67/97/85（踢空 1 次）→ 344；staging 浅色宿主 100/67/100/100 → **367**，reward 92，`applied.food=90.1, drink=92`，食堂 10/5→100/96.9，二次 already；无粉色/绿边；新 `test/client/feast-goldpot.test.mjs` 2 项，当前 client **192/192**、合计 **205/205**；build-check / doc-gate 通过（build `fd4d9220…`）。锅上「金 锅」浮字已按用户 2026-12-16 要求删除（`feastDrawPot` 不再接收 label）。
- 奖励单测 `test/core/feast-reward.test.mjs` **5/5**；`core/fight.test.mjs` 8/8；`test/client/*.test.mjs` 192/192；`build-client --check` / `doc-gate` 通过。
- 已知边界：上菜踢空后保留同一组随机位置/目标（便于练习）；新一局重新随机。奖励路由是服务端新增，已运行的 3080 需要重载插件后生效（纯静态刷新不够）。金锅专用新素材不是食堂图；旧 `snack.hotpot.png` 保留给食堂。

## 4. 验收矩阵（全部由本机自证，不需要用户参与）

| 层 | 命令 | 期望 |
|---|---|---|
| 单元 | `npm test` | 全绿，条数不低于上一次（614） |
| 宿主 API | `test/run.ps1 -Api <staging>` | 前端 162 + 宿主 114，`===== 全部通过 =====` |
| 客户端 | `node --test test/client/runtime-mount.test.mjs` | 全绿，含 build 不匹配/只摆一次用例 |
| 构建 | `node scripts/build-client.mjs --check` | 产物与片段一致 |
| 图集 | `node scripts/atlas-gate.mjs` | PASS（页数/尺寸/帧矩形/体积） |
| 像素 | `node scripts/probe-pixels.mjs --url <staging token url>` | 渲染比例 = display.scale ±0.001；宠物数 = 1 |
| 冷启动 | 重启 staging → 再跑像素探针 | 三次结果一致 |

## 5. 协作纪律

1. **不派用户**：任何验证由 PM 或工程师用 headless Chromium / staging host 完成。
2. **一条写者**：子代理只改自己任务书里列出的文件；越界由 `task.ps1 -Check` 判红。
3. **不重启用户的宿主**：所有冷启动实验在 staging（独立 `DSH_HOME` + 3099 端口）做；真机只在最后发布时重启一次。
   **staging 只能用 `scripts/staging.ps1 -StagingHome <temp> -Port 3099` 起停**；禁止手写 `$home`/`Join-Path` 拼路径（2026-12-05 踩过两次）。
4. **先红后绿**：修 bug 必须先写出会失败的断言，再改代码。
5. **提交纪律**：显式路径 `git add`，提交前 `precommit.ps1`，提交信息写清"为什么"。
6. **文档不并行**：`docs/` 只由 PM 改；工程师把发现写进报告，不直接改文档。
7. **并发**：同一文件同一时间只有一个负责人；旧会话不得再派工。

## 6. 当前基线（2026-12-10，猜词删除后）

- 分支 `main`；R2 提交包含本文件、`docs/STATUS.md`、`CHANGELOG-optimization.md` 与全部代码改动。
- `npm test` **568/568**；`test/run.ps1 -Api <staging>`（存档 `runtime:'off'`）前端 **169** + 宿主 **114**，`===== 全部通过 =====`。
- R4.1：快照新增 `overlay`（food，6s 自动过期）；渲染器支持叠加层 + `rate`（0.1..4）；真页面喂食截图
  `design/runtime-preview/overlay-proof.png`（玉米叠层可见）。
- R4.2：快照新增 `effects`（zzz）；吃 + 困同时在场时食物与 zzz 两层同屏，
  截图 `design/runtime-preview/multilayer-proof.png`。
- R4.4 基线：staging 10s 空闲 `taskPct=2.86% / 2.82%`（3% 阈值临界）、60fps、堆 32.7MB；
  设计目标 `<1%` **未达标**，且这是整个渲染进程主线程的上界（含宿主 UI 与轮询）。
  探针：`scripts/perf-probe.mjs`。
- R4.4b 优化后：真画 60→**24/s**、轮询 10→**4/s**（空闲）、`taskPct` 中位 **2.647%**（3 次 2.589–2.716）。
- R4.5：`character.display.atlas` 注册表（env > 显式 > 角色档案 > 默认），非法路径拒绝/回退。
- `npm test` **576/576**（core 432 + integration 144）；162+114 全绿；像素 PASS；构建 `2f4f2a0d…`（R70 全素材 + 动作菜单）。
- 唯一写者证据：运行时开启时旧路径 `/anim`=0、`/lock`=0、`/playback`=0，`snapshot().muted=true`（`runtime.test.mjs`）。
- 回退证据：显式 `runtime:'off'` 时旧路径照常（`/anim`=1、`/lock`=2、`/playback`=1，`host.test` 78/78）。
- 像素门禁：319×297 → **209.344 × 194.906 px**，比例 **0.65625**（R2 未改渲染，数值不变）。
- 版本 `0.5.0`；线上发布仍由 `D:\pet\_diag\r1-deploy.ps1` 执行（停机约 10 秒 + 像素自检）。
- 架构棘轮：`lib/index.js` 1500、`lib/director.js` 443（新桥接拆到 `lib/director-bridge.js`、`readPetScreen` 拆到 `lib/pet-screen.js`）。
- **R3 无 dsh-pet 实证**：全新 `DSH_HOME`（`%TEMP%\spg-clean-*`）只 `dsh plugin add file:<repo>`，
  不装 dsh-pet → 宿主 2 秒起来、`/runtime` 默认开启、像素门禁 PASS（209.344 × 194.906 @0.65625）。
- **R6-A（2026-12-05）**：图集 9→**17 段动作 / 842 帧 / 17 页**；页图 **8.92 MiB**（含 atlas.json 9.04 MiB，gate <10 MiB）；
  新增 `scratch/pat/shake/lookup/hop/shy/tilt/aftertaste`；自主动作 2→**7 条**（25–75s 空闲可触发，45–120s 冷却）；
  点击回应在 `react/shy/tilt` 之间轮换（`intent.action` 仍是 `react`）；吃完接 2.8s `aftertaste`。

## 7. 风险登记

| 风险 | 处置 |
|---|---|
| 旧会话仍可能被唤醒继续提交 | 用户不再回到旧会话；本文件 §6 记录基线，出现新 commit 先对齐再继续 |
| junction 让 deploy 的"线上=仓库"退化为同义反复 | T11 改成 build id 自证 + 明确 junction 语义 |
| 重启真机宿主会杀掉当前会话 | 冷启动只在 staging 做；真机重启放到发布最后一步，先出报告 |
| `test/run.ps1` 会重置存档 | 只在 staging home 跑；真机存档不参与 |
| 旧 director 的锁可能残留（TTL 60s），期间 `/anim` 返回 lock-required | 已在 `run.ps1` 的工作让路用例加前置强制释放；根因（旧 director 锁泄漏）随 R2 退场删除 |

## 8. 与 `PET-RUNTIME-DESIGN.md` 的 P0–P5 对照（验收口径）

| 设计阶段 | 现状 | 验收（做完的标准） |
|---|---|---|
| **P0 可行性** | 已完成（S1 / S1b spike，4 个数有实测） | 抽帧/图集/alpha/体积四项有可复现数据 |
| **P1 骨架** | 已完成（`9533e20`；R1 补齐尺寸权威与交付自证） | 单写者 core + 图集渲染器 + 影子接线；构建自证绿 |
| **P2 换壳** | P2a 已完成（`d3dc9c0`）；R1 修掉尺寸回退与真实右键 | 位置/尺寸/拖拽/自建菜单可用；任何重启/旧页面下 `scale` 恒为 `display.scale` |
| **P3 素材** | 45 段原素材全部入图集（R70）：2173 帧 / 44 页 / 23.63 MiB；gate 上限 32 MiB，页仍按需懒加载 | 构建期门禁（`precommit` 第 ⑤ 步） |
| **P4 功能迁移** | P4a 已完成（番茄钟/食堂/勿扰/点击/情绪）；P4b 旧 director 退场未做 | **R2**：旧 `director` 不再写屏幕，功能只走 L2 意图 |
| **P5 收尾** | 已完成（R3，2026-12-05）：默认只装本插件 | 干净机器只装本插件即可运行；缺失 `dsh-pet` 时降级 Canvas2D |
