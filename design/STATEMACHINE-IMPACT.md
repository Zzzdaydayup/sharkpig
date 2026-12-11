# 状态机重构：影响评估与接口契约

> 立场：我是 **L2（状态机 / 行为层）** 的重构负责人；另一个 agent 负责**整体架构重整**。
> 本文只回答一个问题：**他的重构，会怎样影响我的工作，以及我需要他先钉死什么。**
> 依据：`docs/SPEC.md`、`docs/ADR-001-runtime-stack.md`、`docs/PET-RUNTIME-DESIGN.md` §5、P1 代码与测试现状。

---

## 0. 我的交付物边界（先钉死，否则后面全是扯皮）

| 归属 | 文件 | 规模 | 现有测试 |
|---|---|---|---|
| **我的** | `core/life.js` | 395 行 | `test/core/life.test.mjs` |
| **我的** | `core/intent.js` | 69 行 | `test/core/intent.test.mjs` |
| **我的** | `core/behaviors.js` | 28 行 | 并入 life |
| **我的** | `core/session-fold.js` | 267 行（与工作态有关的一半） | `test/core/session-fold.test.mjs` |
| **他的** | `lib/runtime.js`、`adapters/dsh/*`、`lib/client/parts/84*`、`86*` | — | `runtime-determinism` 等 |
| **待判决** | `core/director.js`(456) + `lib/director.js`(363) + `lib/pet.js` | ~1000 行 | 5 个 director 测试文件 |

**L2 只做三件事**（PET-RUNTIME-DESIGN §5）：读世界 → 决定这一刻做什么 → 输出意图。
不认识片段名、不认识坐标之外的渲染细节、不做 IO、不读墙钟。

---

## 1. 结论：技术上接触面只有 3 处，组织上有 1 个致命风险

| # | 接触面 | 变更可能 | 对我的影响 |
|---|---|---|---|
| 1 | `LifeState` 形状 | 中 | 高：400+ 断言与 golden 序列要重算 |
| 2 | `Intent` 形状 | 中 | 高：渲染器契约，改字段等于改验收口径 |
| 3 | 时间与事件来源（谁 tick、now 从哪来） | 中高 | 致命：一旦变成"客户端自己走钟"，确定性 fuzz 作废 |

**致命风险不是接口，是"两个写者"**：这次重构的全部理由是消灭"单槽多写者"，
而现在有**两个 agent 同时改同一个屏槽的上下游**。如果边界不钉死，就会在**组织层**复现同一个病：
他为了接线顺手写一份"当前该播什么"，我在 `life.js` 里再写一份，最后靠优先级兜底共存——
那就是 700ms 宽限机制的复活，只是从代码里搬到了协作里。

**纪律一条**：「这一刻演什么」全局只能有一个函数 `deriveIntent`。谁要加行为，
只能加**事件 + 行为表一行**，不许加第二个决策点。

---

## 2. 影响逐条拆解

### 2.1 `LifeState` 形状变更（影响：高）

当前形状（`createLife`）：

```
{ rev, t, action{kind,startedAt,until,priority,source,targetX},
  screen{x,y,scale,flip}, work{state,task,sessionId,ts},
  userUntil, ambientReadyAt, rng }
```

只要他做下面任何一件，我都得改 reducer + 重算 golden：

- 把 `action` 单值改成**队列 / 层**（身体 + 表情 + 道具三层）→ 这是 P3 后最可能的演进；
- 把 `until`（绝对时刻）改成 `durationMs`（相对时长）→ 序列化与回放全变；
- 把 `priority` 数字换成 `tier` 枚举 → `canReplace` 与全部优先级断言重写；
- 给 `screen` 加 `z` / `anchor` / 多显示器字段。

**我要的**：形状由我出 v1 contract，冻结期内的字段增删走 ADR；他若必须先改，
**只许加字段、不许改语义**（加 `rev` 之外的新字段允许，改 `until` 语义不允许）。

### 2.2 `Intent` 形状变更（影响：高）

当前 6 个字段：`rev / action / intensity / mood / at / durationMs`。

两条不能动的语义：

1. **`at` 在同一段动作内稳定**——客户端 10Hz 比对 `at` 判断"是续播还是重开"；
2. **同 `at` 幂等**——重复收到同一意图不得回第 0 帧。

如果他要加 `layers` / `blendMs` / `progressHint`：**只加字段**。
如果他要改成"客户端按进度自己算"——那是把时钟从宿主搬到客户端，等于毁掉单写者的可测性。

### 2.3 时间与事件来源（影响：致命）

P1 的链是：宿主 100ms `setInterval` → `reduce(ambient/request)` → `tick(now)` → `deriveIntent`。

`core/` 的全部价值建立在「**外部给时间**」上：`life.js` 没有 `Date.now`、没有 `Math.random`，
所以 10 万拍 fuzz 可以在毫秒内跑完，且可复现。

**不论他怎么改传输（HTTP 快照 / WS 推送 / 进程内直连），必须保住两条**：

- `tick(state, now)` 仍然是纯函数，`now` 仍由调用方传入；
- 客户端仍然**只上报输入、不推进状态**（ADR §4 唯一例外是拖拽手势期间的 `transform`）。

否则 `runtime-determinism` 与 10 万拍 fuzz 全部作废，我会退回"人眼看"的水平——
那正是这次重构要离开的地方。

### 2.4 旧导演的删除时点（影响：中高，最容易被排错）

**关键事实：SPEC-A1 / A2 / A7 的产品语义，今天只活在旧导演里，不在 `life.js` 里。**

| 产品规则 | 现宿主 | `life.js` 是否具备 |
|---|---|---|
| 强制状态（昏迷/好饱）默认循环、不随机动作（A1） | `core/director.js` 租约 | ❌ `ACTIONS` 里没有 faint/full |
| 进入 → 循环 → 退出 → 待机的连贯过渡（A2） | `core/director.js` 片尾 LEAD | ❌ 没有 phase 概念 |
| 喂食任何相位都有演出（A7） | `lib/director.js` + 客户端叠层 | ⚠️ 只有 `user/feed → eat 6s` |

所以顺序只能是：**我先把语义搬进 `life.js` 并用 golden 锁住 → 才允许删 director**。
反过来（先删后补）中间必然出现"昏迷不躺了 / 喂食只加数值"的产品真空，
而 SPEC 写明：改这些必须同时改 SPEC + 断言 + CHANGELOG，三者缺一视为未完成。

### 2.5 测试基线与门禁（影响：中）

- 基线钉死：`npm test` 531 / harness 169 / host 114；少一条判红。
- director 相关测试 5 个文件：`director`(42 处引用)、`director-fuzz`(14)、`director-lock`(11)、
  `director-chaos`(7)、`director-adapter`(29)。
- 删掉"锁穷举 / 时间线"类测试是**正确**的（它们测的是要死的东西），
  **但必须由我出等价断言补上**，否则 SPEC-A4（一次操作一次副作用）失去保护。
- 门禁阈值改动必须单独提交并写理由（SPEC-C5），不能顺手放宽。

### 2.6 迁移期"隐藏 ≠ 停写"（影响：中，但是现存缺陷）

P1 的做法是：运行时打开 → CSS 隐藏 `.dsh-pet-root`；但 `lib/director.js` **仍在跑**，
仍拿宠物锁、仍发 `/anim`、仍读 `/state`。

对我是直接影响：我的 `user/click` 与它的 `user-touch` 可能**各执行一次**，
违反 SPEC-A4。P2 必须真的 `director.stop()`，不是 CSS 隐藏。

---

## 3. 我这一层已经发现的 3 个缺陷（这次重构的正当范围）

这三条不依赖他的设计，也不该由他"顺手"改——它们在 `core/life.js` 里。

### D1 拖拽落点没有事件入口（缺契约）

ADR §4 写「松手时把最终位置作为一个事件提交」，但 `EVENT_TYPES` 只有 6 个，
没有 `user/drop`。`screen.x` 只能被 walk 改 → **用户把猪拖到哪，宿主永远不知道**。
下一次 walk 会从旧位置开始算，表现为"被拖走后自己跳回去"。

### D2 reducer 不幂等：work 动画会反复回第 0 帧

`canReplace` 用的是 `priority >= state.action.priority`——**同优先级放行**。
于是 `work/snapshot` 在 `WORK_ACTIVE` 分支里对已在播的 `work` 再次 `putAction`，
`startedAt` 被刷成当前时刻 → `intent.at` 变 → 客户端判定"动作重启" → 回第 0 帧。

触发条件很常见：DSH 每个 `tool/call` 都会推进 fold → 一次长任务里几十次工具调用 →
**工作动画每几秒抖一次**。这正是用户说的"状态间抢占打断"在 L2 内部的小号版本。

### D3 没有 phase，也没有强制状态

`ACTIONS` = idle/walk/eat/stretch/sleep/react/work/wait。没有 `faint` / `full`，
也没有 `enter/loop/exit`。`durationMs` 是唯一的时间表达，撑不起 SPEC-A2 的"三段过渡"。

**修法**（重构主体）：把动作从「一个 kind + until」升级为
「**一段有相位的演出**」：`{ kind, phase: enter|loop|exit, enteredAt, loopUntil }`，
相位推进仍由 `tick` 纯函数完成。这样 A2 变成可断言的状态机，而不是客户端 CSS 淡入淡出。

---

## 4. 我需要他先钉死的契约（v1，可冻结的最小面）

```js
// 输入：所有世界变化都是事件，时间由调用方给
reduce(state, event, now) -> state          // 纯函数；同参同返
event = { type }                            // 白名单见下
tick(state, now) -> state                   // 纯函数；只推进到期与相位

// 输出：一拍一个意图，渲染器只认这个
deriveIntent(state) -> {
  rev, action, intensity, mood,
  at,          // 同一段演出内稳定；变 = 重启
  durationMs,  // 0 表示无限（idle/loop 态）
}
```

**事件白名单（现状 6 + 我提议新增 4）**

| 事件 | 来源 | 状态 |
|---|---|---|
| `user/click` / `user/feed` | 客户端输入 | 已有 |
| `work/snapshot` | `session-fold` 六档 | 已有 |
| `ambient/request` | 宿主 10Hz | 已有 |
| `action/end` / `force/action` | 内部/调试 | 已有 |
| **`user/drop`**（x,y） | 拖拽松手 | 新增（修 D1） |
| **`mood/set`**（faint/full/clear） | 数值层（好饱/昏迷判定） | 新增（修 D3 输入侧） |
| **`view/visibility`**（visible/hidden） | 页面可见性 | 新增（降频用） |
| **`clock/skew`**（可选） | 系统休眠唤醒后校正 | 待定 |

**三条不变量（写进我的测试，不写进口号）**

1. 单写者：任何时刻只有 `deriveIntent` 能决定 `action`；
2. 确定性：同 `(state, event, now)` 必得同 `state`；10 万拍无状态回退；
3. 幂等：同一段演出重复投递不得改变 `at`（修 D2）。

---

## 5. 用户已拍板（2026-12-03）

| 决策 | 内容 | 对我的含义 |
|---|---|---|
| 代码所有权 | **L2 只由我写**；他只提需求 | 变更点集中在一个入口，不存在第二份决策代码 |
| 契约冻结 | **不冻结**，随架构需要改 | 但每次变更必须经我的手，且我出迁移 |
| 迁移顺序 | **我先不动，等架构重整完** | 我现在处于待命：不写 `core/life.js`，只准备"回来就能开工"的东西 |

**"不冻结 + 唯一作者"其实是自洽的**：不冻结的是**形状**，唯一作者保证了**变更点集中**。
代价是形状会变，所以我的策略必须是——**锁行为，不锁形状**：

> 把 L2 的正确性写成「**行为语料**」：`一串带时间戳的事件 → 期望的 intent 序列`。
> 语料只断言"什么时候演什么、`at` 何时该变、优先级谁赢"，**不写任何字段名**。
> 形状怎么变，只要语料仍绿，行为就没退化。这是不冻结节里的唯一可行解。

我现有的 L2 断言：`life` 25 + `intent` 15 + `session-fold` 20 + `runtime-determinism` 3 = **63 条**，
旧 director 族 **52 条**（`director` 28 / `adapter` 15 / `lock` 6 / fuzz·chaos·advance 各 1，后三条内部是万拍级循环）。

---

## 5.1 待命期间我交给他的三样东西

1. **契约 v1（本文 §4）**：作为他改架构时的**输入约束**，不是不可改的教条；
2. **待命清单**：下面这份 intake，缺一条我就无法开工；
3. **行为语料**：不依赖字段名的 golden，等他落地后我直接拿它验收。

### 架构重整交给我时，必须给的五样东西

| # | 交付物 | 缺了会怎样 |
|---|---|---|
| 1 | **最终 `LifeState` 形状**（含序列化格式与版本号） | 我无法写 reducer，也无法做存档回放 |
| 2 | **最终 `Intent` 形状 + 语义**（`at` 是否仍稳定、是否仍幂等） | 渲染器契约失效，客户端会重启动画 |
| 3 | **时钟归属**：谁调 `tick`、`now` 从哪来、频率多少 | 确定性 fuzz 直接作废 |
| 4 | **事件清单**：世界变化如何变成事件（尤其拖拽落点、可见性、强制状态） | 我缺输入侧，`screen.x` 永远回不来 |
| 5 | **旧 director 的停写方式**（`stop()` 还是进程级关闭） | 迁移期两边都写屏幕，违反 SPEC-A4 |

### 待命期间我不做的事

- 不改 `core/life.js` / `core/intent.js`（会和他的接线相互踩）；
- 不"顺手"修 D1/D2/D3——它们和形状绑定，等形状定了再改；
- 不碰渲染器、路由、素材、`dsh-pet`；
- 不为了兼容旧行为把 `LEAD_MS` / `700ms` 宽限搬进新状态机（那是把病带过来）。

---

## 6. 风险登记

| # | 风险 | 概率 | 影响 | 缓解 |
|---|---|---|---|---|
| R1 | 两套状态机并存，靠优先级兜底 | 中 | 高（重构目的落空） | 本条纪律 + 文件所有权 |
| R2 | `LifeState`/`Intent` 中途改语义 | 中 | 高（400+ 断言重算） | v1 冻结 + ADR |
| R3 | 客户端接管时钟 | 低中 | 致命（fuzz 作废） | 契约里写明 `now` 注入 |
| R4 | 先删 director 再补语义 | 中 | 产品真空（A1/A2/A7） | 先补后删，golden 作为闸门 |
| R5 | 断言数下降被判红 | 中 | 中 | 删测试与补断言同一提交，写理由 |
| R6 | 迁移期两边都写屏幕 | 高（现状） | 中（A4） | P2 真 `stop()`，不是 CSS |

---

## 7. 一句话

技术影响可控：**接触面只有 3 处**，而且"L2 只由我写"把变更点收敛成了一个入口。
真正的风险在等待期——我停手、他改地基，**地基会在我脚下移动**：
他若改了 `Intent` 语义或把时钟推到客户端，我回来面对的是一个"看起来还是 5 个字段、
但你不能再信它"的契约。

所以待命期的正确姿势不是"什么都不做"，而是把**行为**先固定成语料：
- 形状随他改，行为不许退化；
- 他落地后我第一件事是跑语料，而不是读文档；
- 语料绿了，我才开始搬 A1/A2/A7、修 D1/D2/D3、删 director。

**我不需要更多设计，我需要的是那份 intake 五件套 + 一个先补后删的顺序。**

