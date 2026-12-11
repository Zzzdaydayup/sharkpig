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
第二只角色、WebGL 档、真正的双角色混合、AI 旅行/季节/护照等扩张项全部**冻结**（见 ROADMAP §3「停派」）。

## 2. 结构现状

| 层 | 规模 |
|---|---|
| `core/` | 20+ 纯函数模块；`test/core/*` 毫秒级 |
| `adapters/dsh/` | `routes.js` 45 个接口、`snapshot.js`、`scheduler.js`（运行时开启时旧演出整拍早退） |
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
| **冻结** | 第二只角色、WebGL 档、双角色分层混合、AI 旅行/季节/护照 | 不派工 |


## 7. 环境

- 版本 `0.4.0`；线上发布由 `_diag/r1-deploy.ps1` 执行（停机约 10 秒 + 迁移姿态 + 像素自检），
  证据在 `_diag/r1-postdeploy.json`。
- staging：独立 `DSH_HOME`（`%TEMP%\spg-staging-*`）+ 3099 端口 + 插件 junction。
  起停只用 `scripts/staging.ps1 -StagingHome <temp> -Port 3099`（只认 `%TEMP%`+`.spg-sandbox`，
  拒绝真实 home/3080；**禁止手写 `$home`**）。
  跑 114 前必须把存档 `settings.runtime` 设为 `'off'`（回退套件），跑像素前设为 `'canvas'`。
- 复跑命令：`test\run.ps1 -Api http://127.0.0.1:3099/sharkpig-games`、
  `node scripts/probe-pixels.mjs --url <token URL>`、`node scripts/atlas-gate.mjs`。
