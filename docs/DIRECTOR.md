# 演出编排器（Director）—— 状态机重构蓝图

> 目标：把「谁在这个画面上、演多久、下一棒交给谁」收进**一个**权威里。
> 本文件是重构的合同：每一阶段都要能单独验收，任何一步不达标就回退（SPEC-C4）。

---

## 1. 现状诊断（2026-12-02 只读审计）

### 1.1 四套驱动器，共用一个宠物，没有 owner

| # | 驱动器 | 入口 | 它以为自己在管画面 |
|---|---|---|---|
| 1 | 强制状态编排 `lib/mood-show.js`（旧引擎已删） | 每秒 tick → `sync` | 强制状态（昏迷/好饱）的进入/循环/退出 |
| 2 | 番茄钟站岗 | `adapters/dsh/scheduler.js` 每 2.5s/9.8s | 专注期间的“站岗”循环 |
| 3 | 喂食演出 `/feed` | `adapters/dsh/routes.js` 里的 3 个 `setTimeout` | 走路 → 进食 → 回味 → 待机 |
| 4 | 宠物本体 / 客户端 | `dsh-pet` 自己 | 随机动作、点击回应、工作状态、拖拽 |

它们共享一个 `lockHandle`（`lib/pet.js`）和一个全局 `actionBusyUntil`（`index.js` 的 `markAction`），
但没有任何一方是“当前画面的 owner”。**窗口只在决策前检查，从不在投递时/await 返回后复查。**

### 1.2 三个结构性漏洞（都能给出可复现时序）

1. **检查与投递之间隔着一次 IO**：`poseLoopInner` 先看窗口，再 `await /state`（超时 4s），然后才 `/anim`；
   这期间用户点一下宠物（开 11s 窗口），循环帧照样落下去把点击回应顶掉。
2. **收尾定时器只认“注册时的世界”**：`/feed` 的 8.3s / 11.8s 回调只校验 `phase === 'idle'`，
   不看动作窗口、不看强制状态，到点就投「待机」，把用户刚触发的动作清屏。
3. **多个真相**：`phase !== 'idle'` 被当成“有人持锁”（paused/break 其实没有锁）、
   `isHoldLocked()` 恒为假（所以 `resync` 是死代码）、姿态让路预算“进入 10.6s / 循环 700ms”两套语义。

### 1.3 白闪：**是我们自己的补丁造成的**（2026-12-02 已修）

- 上游客户端本来就是 A/B 双缓冲，顺序是「先给新层加 `is-front`，再摘旧层」。
- 2026-11-27 的补丁把「加」推迟到 `rAF×2`，却让「摘」同步执行 → **2~3 帧两层都透明**，露出页面底色。
- 旧检查只认 marker，所以补丁器一直报“已就位”，把 bug 藏了 5 天。
- 修法 v2（`tools/patch-client.mjs`）：先加新层（旧层留着垫底、显式 z-index 1/0），
  等新层 `requestVideoFrameCallback` 报出首帧后再撤旧层；`--check` 改为校验**顺序不变式**。
- 实测（`scripts/flash-probe.mjs`，真 Chromium 逐帧采样）：v2 空窗 **0** 次/6 次换片；旧行为 **6 次 × 2 帧（≈16ms）**。

---

## 2. 目标模型

### 2.1 唯一的“屏幕租约”（lease）

任何想让宠物演点什么的模块，都只能**申请租约**，不能直接 `/anim`：

```js
{ kind, priority, token, clip | sequence, durationMs, interruptible, endWith }
```

`lease` 同一时刻最多一个。**没有租约不许投帧**——这条要能在测试里机械断言。

### 2.2 优先级与抢占矩阵

| 优先级 | kind | 谁能打断它 | 它被打断后 |
|---:|---|---|---|
| 1 | `user-touch`（点宠物 / 菜单动作） | 只能被新的 user-touch 打断 | 不补演（用户意图已过） |
| 2 | `feed`（走路→吃→回味） | user-touch | 演出中止，数值/库存不回滚（SPEC-A5） |
| 3 | `guard`（站岗） | user-touch、feed | 让位，回到时重新起一段 |
| 4 | `work`（宠物本体的工作状态） | user-touch、feed、guard | 不由我们投：**我们让位**；用户互动后 5 分钟内它也不抢回 |
| 5 | `forced-mood`（昏迷/好饱） | user-touch、feed、guard、work | 走 `进入→循环→退出`，绝不闪切（SPEC-A2）；被更高优先级接管时按切换点 / 显式 `immediate` |
| 6 | `ambient`（小动作/玩耍/吃什么） | 上面任何一类 | 丢弃，不补演 |
| 7 | `idle` | 任何 | — |

规则：
- **同级不抢占**（排队也没有意义：两条随机动作不该叠），直接丢弃新的。
- `forced-mood` 期间 **禁止** `ambient`（SPEC-A1）。
- 切片段只有两个合法切换点：**片尾前 `LEAD_MS`（默认 300ms）**，或租约显式声明 `interruptible: 'immediate'`（只有 user-touch 需要即时反馈，SPEC-A3）。

### 2.3 单一时基

- 一个 `tick`（默认 250ms，可注入时钟）+ 事件驱动（用户动作、宠物状态变化）。
- 所有片段时长来自**实测目录** `core/clip-catalog.js`（由 `scripts/build-clip-catalog.mjs` 从 webm 里量出来），
  不再有 `durationHint()` 猜 + `9.8s` 假假设 10.042s 片长的量化误差。
- 禁止在业务层出现“演出用的 `setTimeout`”。

### 2.4 锁的单一 owner

- `lockHandle` 只归 Director；业务层只能申请租约。
- 续租、释放、被用户 force 踢掉后的恢复，都只有一处代码。
- 启动时不再无条件 `force release`（那是热重载互踢的根源）；改成“认领 + 对账”。

### 2.5 事件校正（2026-12-02 二期）

- 每投一段就拿 /anim 的 playbackId 挂一个 GET /playback/<id>?wait=ended；演完立刻推进/收尾。
- 用「实际演了多久」自校准 durations（EWMA，±25% 夹取）；排期优先用学到的真实时长。
- 该结束却没结束 → stalls++，tick 的时长兜底推进；宿主不支持该接口就自动退化为纯时长。
- 注意 `/playback` 的 `timeout` **上限 10000ms**（超了直接 bad-request）：长片段必须**分段等**
  （每段 ≤10s，截止 = 片长 + 4s），否则回执永远拿不到（2026-12-02 实测踩过）。

### 2.6 事件驱动观察（2026-12-03）

- `/state` 是长轮询（`?since=<counter>&timeout=…`，叶子一变立刻返回），观察层用它替代 1s 轮询；
  工作状态/拖拽抢画面从「最多晚 1 秒」变成「立刻」。
- 宿主不支持长轮询时自动退回每秒轮询；防饿死（每拍至少让出 100ms）与退回时的节流都写在 `observeForever()` 里。

### 2.7 状态机

```
boot ──► live ──► disposed
          │
          ├─ idle       (无租约，画面交给宠物自己的待机)
          ├─ playing    (持有租约，正在播 sequence 的一段)
          └─ yielding   (把画面让给外来占用：work / 用户拖拽 / 我们看不见的片段)
```

对外只暴露三件事：
- `request(intent)` → `{ accepted, reason }`
- `tick(now)` → 内部推进（幂等，可被测试逐毫秒驱动）
- `snapshot()` → 给 `/state.debug.show` 的流水（40 条决策流水：谁、何时、为什么、被谁抢）

---

## 3. 迁移路线（每步可单独验收）

| 步 | 做什么 | 验收 |
|---|---|---|
| 0 ✅ | 白闪 v2 + `flash-probe`（空窗帧=0） | `node scripts/flash-probe.mjs` PASS |
| 1 ✅ | `build-clip-catalog` 脚本（scripts/ 下，.mjs）+ `webm-meta` → `core/clip-catalog.js`：45 段实测时长/帧数（进食-快吃 8334ms、回味-短 2834ms、站岗 10042ms，与 ffprobe 一致），测试反向校验「素材变了目录没重建就红」 | `node --test test/core/clip-catalog.test.mjs` 3 项 |
| 2 ✅ | `director.js`（core/ 下）：租约 / 优先级 / 合法切换点 / 序列与循环 / 让位 / 终止，零 IO、时间由调用方传入 | 22 项单测，含 2000 步随机事件的不变量测试 |
| 3 ✅ | `director.js`（lib/ 下）：唯一持锁 / 唯一发 `/anim` / `/state` 对账 / 锁挡住时每秒补投 / `dispose` 放锁 | 9 项适配层测试（桩宠物：lock-lost 重试、锁被占、让位、dispose 不泄漏） |
| 4 ✅ | 强制状态迁入 Director：`lib/mood-show.js` 取代旧姿态引擎（594 行删除）；新增「外部占地（用户动作窗口）」与「工作状态优先级」两个 first-class 事实 | 全量 323 项全过（含 SPEC-A1/A2 的 51 项宿主断言） |
| 5 | 喂食演出迁入 Director（删掉 `routes.js` 的 3 个 `setTimeout`） | SPEC-A7；「吃完不呆站」；被点击打断时数值不回滚 |
| 6 ◐ | 站岗（循环租约，片尾前 300ms 自动重播）/ 庆祝 / 碎碎念 / 放弃演出已迁入；锁续租归编排器。**待办**：宠物本体的随机动作与点击回应（`animations.categories` / `clicks`）还没关，需要先有 ambient 驱动器 | 全量 324 项全过 |
| 7 ◐ | 旧引擎已删；发布门禁 `scripts/pet-gate.ps1`（补丁顺序不变式 + 时基一致 + 白闪像素 + 全量回归）已落地；`merged` 分支（main + director）390 项全绿。时间线采样 `scripts/director-timeline.mjs` 已进 pet-gate；`/state.debug.director` 暴露真实租约。**待办**：把 main 快进到 merged（等并行会话收尾）+ 真机验收 | pet-gate 全过 |

---

## 4. 验收指标（都要可测）

1. **空窗帧 = 0**（flash-probe；每帧至少一层有画面）
2. **无抢占**：点宠物后的 11s 内，画面不被姿态/喂食/站岗顶掉（时间线断言）
3. **无呆站**：非强制状态下，一段演出结束后 ≤ 8s 必有下一段（或明确待机）
4. **切换纪律**：两次换片间隔 ≥ 150ms；`forced-mood` 只走 enter→loop→exit
5. **无锁泄漏**：dispose 后宠物端 `lock.locked === false`
6. **单一时基**：业务层 `setTimeout` 里不再出现 `/anim`（static 检查 + 代码评审）

---

## 5. 明确不做

- 不改 `dsh-pet` 的包/协议（只通过它的 HTTP 接口 + 已登记的客户端结构型补丁）。
- 不引入框架/状态库；`core/` 仍是纯函数，`node --test` 毫秒级。
- 不重写客户端 `parts`（另案）。
- 不为了“看起来干净”删掉现有防御性逻辑，除非有对应断言替代它。

### 已知例外（唯一的"绕过编排器"）

- **客户端自检台的动画探针**（`lib/client/parts/50-panels-core.js` 的 C 段）会直接点播
  「移动-滑行」与「待机」各抓两帧做像素取样。它是诊断工具、只在用户主动跑自检时触发，
  不在正常演出路径上；冒烟后会把画面还给「待机」。除此之外，`/anim` 只有一个出口：
  `lib/director.js`。
