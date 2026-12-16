# 架构：纯业务 / 薄适配 / 两套宿主

目标只有一句：**业务规则能在没有 DSH、没有浏览器、没有真宠物的环境里秒级验证**，而 DSH 插件只是它的一个宿主。

## 1. 现状（2026-12-17 的体量）

| 层 | 规模 | 内容 | 判定 |
|---|---:|---|---|
| `core/` | 42 个模块 / ~14,300 行 | 业务规则：`economy` `mood` `pomodoro` `canteen` `progress` `stock` `settings` `wheel` `lines` `director` `ambient`、`travel*`、`second-life*`（含 V6 `second-life-v6.js` / `second-life-capsules.js`）、`fight.js`、`quests*` 等 | ✅ 纯函数，零 IO |
| `adapters/dsh/` | 15 个文件 / ~4,600 行 | `routes.js` ~1390（主 HTTP 分发）；`travel-routes.js`→`life-routes.js`（`/travel/*`、`/life/*`）、`desktop-routes.js`、`canteen-art.js`、`bongo-assets.js`；`snapshot.js`（`/state` 投影 + HTTP 工具）；`scheduler.js`（tick / 菜单自愈 / 点击长轮询）；`*-llm.js` | ✅ 薄壳 |
| `lib/` 宿主 | ~30,400 行（含 client.js） | `index.js` ~1280（装配 + 引擎函数）、`runtime.js`（Canvas2D 运行时，默认开启）、`director.js`（旧编排，静音门）、`save.js`、`pet.js`、`character.js`、`lifecycle.js`、`second-life-host.js`、`travel-host.js`、`whisper-host.js` 等 | ✅ 只剩装配与 IO |
| 客户端 | 32 个片段 → `lib/client.js` 27,730 行 | `lib/client/parts/*.js` 拼成 `client.js`，带 `SPG_BUILD`；当前 build `a76e23be…` | ⚠️ 无类型、无组件边界 |
| 角色素材 | 图集 + 旧回退 webm | 默认 `assets/pet/atlas` 图集 + `assets/travel` / `assets/canteen` / `assets/bongo` / `assets/desktop`；`pet/` 的 45 个 webm 只在 `-WithDshPet` 旧回退用 | ✅ 单仓库自带 |

`index.js` 从 2614 行压到 ~1280 行：业务规则在 `core/`，路由/投影/调度在 `adapters/`，`index.js` 只剩"读存档 → 建 life/runtime → 接路由 → 起调度 → 收尾"。

客户端两条硬约束（踩过坑，别再改回去）：

- **浮层必须 `createPortal` 到 `document.body`**：DSH 的 overlay 槽位是个低层级层叠上下文，
  在里面写 `z-index` 压不过宠物（40）。食物叠层和 toast 都走 portal。
- **叠层时间轴用墙钟，不用宠物播放进度**：`petApi7340.progress().currentTime` 会随视频换源/缓冲跳变
  （实测 0 → 5.12s，食物直接跳到终态）；素材张口窗口有 0.5–3.4s，墙钟 ±0.3s 足够。

## 2. 目标分层

```
core/            纯函数 + 数据表。零 IO、零定时器、零环境变量。node --test 毫秒级
adapters/        薄壳，每个宿主一份：
  dsh/           Cordis 插件：apply(ctx) → 挂路由、起 tick、转发给 core
  standalone/    最小宿主（已存在）：伪 ctx + 假宠物 + 开发页
ui/              客户端（先维持现状，后续再换真组件）
test/core/       业务单测（已存在）
test/integration/ 经 standalone 的契约测试（已存在）
```

## 3. 依赖规则（可机械检查）

1. `core/` **不许** import `node:fs`/`node:http`、不许 `fetch(`、不许 `setInterval`、不许读 `process.env`。
   → `test/core/architecture.test.mjs` 已经在盯这条，改坏了立刻红。
2. 依赖方向单向：`core ← adapters ← 宿主入口`。`core` 不认识 DSH，也不认识宠物 HTTP。
3. 时间一律由调用方传入（`now`），`core` 里不出现 `Date.now()` 的业务分支（默认值可以）。
4. 随机一律可注入：`rollReward(state, rand = Math.random)`，测试用固定序列，不再靠概率断言。

## 4. 迁移顺序（每步都能单独验收）

| 步 | 做什么 | 验收 |
|---|---|---|
| 1 ✅ | `meal.js`/`mood.js` → `core/`，加 `node --test`、`standalone` 集成测试、架构约束测试 | `npm test` 全绿；`node standalone/host.mjs` 行为不变 |
| 2 ✅ | 番茄钟状态机抽成 `core/pomodoro.js`：`clampFocusSec`/`remainMsOf`/`start`/`pause`/`resume`/`abandon`/`complete`/`focusExpired`/`sleepGapShift`。纯函数只返回状态增量，`index.js` 负责落盘与宠物指令 | 14 条单测 + 集成测试新增「暂停不倒数、继续接着走」；52 条全绿 |
| 3 ✅ | 食堂与记账抽成 `core/canteen.js`（8 小时封顶衰减、时间回拨、95 拒食、喂食涨幅）、`core/progress.js`（日统计 30 天、连签/断签、里程碑、累计专注）、`core/stock.js`（99 封顶换货、奖励历史 12 条、图鉴成就）。顺带修掉第 2 步引入的一个回归：`interruptsTotal` 在 `completeFocusState` 清零之后才取值，导致永远 +0 | 26 条新单测；集成测试新增「打断计数进总账」「专注中快速投喂带实际涨幅」；83 条全绿 |
| 4 ✅ | 姿态时序抽成 `core/pose.js`：片段时长猜测、`poseIsOursClip`（待机集与强制状态表由调用方传入）、`yieldBudget`（让路预算）、`guardAction`（兜底 guard 的判定）、`dueAfterEnter`/`dueAfterLoop`/`isLoopDue`/`nextLoopTimerMs`（片尾前 60ms 投递、失败 1s 重试、巡检夹 60~400ms）。`pose.js` 只留 HTTP、定时器、锁与状态字段 | 9 条单测（含 guard 在 entering 段会接手的既有张力）；集成测试新增「好饱时真的播状态-好饱」，跑通姿态引擎；94 条全绿 |
| 5 ✅ | 剩下的路由内规则：`core/settings.js`（布尔/数值区间/发放时间点，要么全改要么全不改）、`core/wheel.js`（转盘抽格与扣票、3 合 1 且优先补未解锁）、`pomodoro.undoAbandonState`（只认服务端记录的剩余、封顶 24h）、`stock.grantItem`（背包唯一入口，完成/转盘/合成共用） | 18 条新单测；集成新增设置/转盘/合成/撤销 4 条；122 条全绿 |
| 6 ✅ | 台词与说话节流抽成 `core/lines.js`：强制状态回应（6 秒节流、不重复上一句）、碎碎念（12~25 分钟随机、每小时 ≤3 次、23–07 静默、面板开着不说、小时上限退避 5 分钟、日志只留一小时）。`MOOD_SAY` 台词表一并搬走 | 13 条新单测；136 条全绿 |
| 7 ✅ | `pose.sync` 的仲裁拆成两层纯判定：`syncAction`（等动作演完 / 退姿态 / 需要读片段 / 什么都不做，含 120ms 最小等待与 80ms 余量）、`forcedAction`（工作状态优先取消 / code 变化或 idle、exit 重进 / 锁租约 ≥10s 续租）。读当前片段这一步仍留在 `pose.js` | 7 条新单测；143 条全绿（含好饱真的开播那条端到端） |
| 8a ✅ | 路由处理器整段搬到 `adapters/dsh/routes.js`（~690 行，42 个接口）。`index.js` 用 `routeDeps` 提供依赖：函数/常量直接给引用，可变运行时状态（state/port/openAt/openPanel/pendingFeed/actionBusyUntil/lastPos/selftest/selftestAt/feedSeq）走 getter/setter；`deploy.ps1` 与 `package.json.files` 同步 `adapters/`，构建自证加入 `routes.js` | 143 条全绿 + 42 个接口冒烟（无 500）；`deploy -NoReload` 显示 `adapters/dsh/routes.js OK` |
| 8b ✅ | `/state` 投影与 HTTP 工具 → `adapters/dsh/snapshot.js`；tick / 菜单自愈 / 点击长轮询 → `adapters/dsh/scheduler.js`。`index.js` 1089 → 678 行 | 162 条全绿 + 31 接口冒烟 |
| 9 | 客户端 `lib/client/parts` 换真组件、`standalone` 复用同一份 UI | 独立页与 DSH 页行为一致 |

每步结束都跑：`npm test`（约 110 秒，core 部分毫秒级）→ `node standalone/host.mjs`（肉眼）→ 需要时 `run.ps1`（真机）；改过路由或静态资源路径再加跑 `node scripts/probe-http.mjs`（deploy 已内置这道门禁）。

## 5. 明确不做

- 不引框架、不引状态库：`core` 是纯函数，不需要。
- 不重写客户端：`parts` 拼接的问题单独排期，先把宿主业务解耦。
- 不拆包：仍是单个 npm 包，只是目录分层。
- 补丁链只做"结构型"：`tools/patch-client.mjs` 不再堆整段锚点，白闪的两条补丁按"样式/调用形状"匹配（`--list` 可看逐条命中），换 dsh-pet 版本不用重写。
