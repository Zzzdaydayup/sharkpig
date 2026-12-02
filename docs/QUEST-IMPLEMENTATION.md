# 委托功能 · 实现者上手顺序（2026-11-29）

> 给接手的工程师：**按这份文件的顺序读、按这个顺序做**。
> 五个工作包，前四个可以并行，第五个必须最后做。每包都有明确的文件、契约和验收。

---

## 0. 先读什么（20 分钟）

| 顺序 | 文件 | 读它为了 |
|---|---|---|
| 1 | 本文件 | 知道要做什么、按什么顺序 |
| 2 | [`QUEST-OVERVIEW.md`](QUEST-OVERVIEW.md) | 一页纸：它在一天里的位置、全部数字参数 |
| 3 | `docs/SPEC.md` | **不可协商的不变量**，开工前必读 |
| 4 | `AGENTS.md` | 安装、部署、回归、铁律 |
| 5 | [`QUEST-DESIGN.md`](QUEST-DESIGN.md) | 委托引擎：抽签、判定、领取、边界 |
| 6 | [`QUEST-QUESTION-BANK.md`](QUEST-QUESTION-BANK.md) | 出题：三条产线、五道校验、60 条题库 |
| 7 | [`AI-CHAT.md`](AI-CHAT.md) | 聊天：11 个动作、轮次预算、六种结束 |
| 8 | [`AI-SADDLE.md`](AI-SADDLE.md) | 闸门与重试 |

---

## 1. 五个工作包

```
WP0 事件流 ──┐
WP1 题库   ──┼──→ WP3 委托引擎 ──→ WP4 接线（改现有文件）──→ 验收
WP2 聊天   ──┘
```

| 包 | 内容 | 新/改文件 | 能否并行 |
|---|---|---|---|
| **WP0** | 事件流：22 类事件、每日聚合、离席间隔 | 新建 `core/events.js` | ✅ |
| **WP1** | 题库：60 条 + 校验器 + AI 出题校验 | 新建 `core/question-bank.js` | ✅ |
| **WP2** | 聊天：11 动作、轮次预算、四道闸门 | 新建 `core/chat.js` | ✅ |
| **WP3** | 委托引擎：抽签、进度、领取、跨天 | 新建 `core/quests.js`、`core/quests-catalog.js` | ✅（契约已钉死） |
| **WP4** | 接线：存档、路由、调度、客户端页签 | **改** `lib/save.js`、`lib/index.js`、`adapters/dsh/*`、`lib/client/parts/*` | ❌ 串行 |

**WP0~WP3 全部是新建文件**——不碰任何现有文件，所以可以四个人同时写，不会撞车。
WP4 必须等前四个合并完，它是唯一会改现有代码的一包。

---

## 2. 四条铁律（对每个包都成立）

1. **`core/` 必须是纯函数**：不许 `node:fs`、不许 `fetch`、不许 `setTimeout/setInterval`、不许 `process.env`。
   有测试在盯（`test/core/architecture.test.mjs`），违反直接红。
2. **不碰用户存档**：不许读写 `~/.dsh/dsh-pet/sharkpig-games.json`；测试用夹具。
3. **不部署、不重载**：**禁止**跑 `scripts/deploy.ps1`、`scripts/reload.ps1`、`test/run.ps1`。
   这些会重启线上插件。只跑 `node --test`。
4. **不改现有文件**（WP0~WP3）：只新建模块与测试，集成留给 WP4。

---

## 3. WP0 · 事件流（`core/events.js`）

### 契约（别人的代码要照这个调）

```js
export const EVENT_CAP = 3000;
export const DAYS_KEEP = 365;
export const EVENT_KINDS = [
  'app.open','app.hide','panel.open','panel.close',
  'focus.start','focus.pause','focus.resume','focus.complete','focus.abandon',
  'feed','wheel','exchange','box.open','quest.claim',
  'pet.click','pet.poke','pet.drag','panel.pin','mood.change','dnd.toggle','night.work','arcade.play',
];
```

> `EVENT_KINDS` 是**对外契约名单，不做运行时校验**。它的真正用途在 WP3：
> 抽签时拿"当前真正会上报的事件"去过滤委托（见第 6 节 `availableKinds`）。
> `pet.drag` / `panel.pin` 现在只是"允许上报"，客户端要到 M2 才会发。

```js
/** 本地日期键 'YYYY-MM-DD' */
export function eventDay(ts) -> string

/** 追加一条事件，返回补丁片段（不修改入参） */
export function appendEvent({ events = [], seq = 0 }, kind, value, now)
  -> { events, seq, event }   // event = { t, k, v, s }

/** 把某一天的事件聚合成一条日记录（保留 prev.awayGaps，见下） */
export function settleDay(events, day, prev = {})
  -> { firstAt, lastAt, opens, panels, rounds, focusSec, abandons,
       feeds, pokes, wheels, boxes, night, awayGaps }

/** 往日记录里加一段离席（纯函数，返回新对象） */
export function addAwayGap(record, minutes, { minMinutes = 10 } = {}) -> record

/** 只保留末 N 天 */
export function pruneDays(days, keep = DAYS_KEEP) -> days
```

### 必须成立的行为

- 环形淘汰：超过 `EVENT_CAP` 从最旧切。
- `settleDay` **必须保留** `prev.awayGaps`——离席是当日实时写的，跨天结算不能抹掉。
- `night`：00:00–05:00 之间有任意事件即为 true。
- 时间一律由调用方传入（`now`），模块内不取 `Date.now()` 做业务判断。

### 验收

`node --test test/core/events.test.mjs` 全绿，至少覆盖：环形淘汰、`settleDay` 保留 awayGaps、
跨零点事件归属、`pruneDays` 只留末 N 天、`addAwayGap` 小于阈值不记。

---

## 4. WP1 · 题库（`core/question-bank.js`）

### 契约

```js
export const ACTIONS = ['观察','记忆','表达','理解','创造','身体'];
export const FIELDS  = ['自然','人文','语言','数字','生活'];
export const QUESTIONS = [ /* 60 条，字段见下 */ ];

export function byCell(action, field) -> Question[]
export function pickQuestion({ action, field, recentIds = [], rand = Math.random }) -> Question | null
export function validateQuestion(q) -> { ok, reason? }
export function checkBank(bank = QUESTIONS) -> { ok, problems: [] }
/** AI 产线的五道校验（不含事实的那五格用） */
export function validateAiQuestion(text) -> { ok, reason? }
```

题目字段：

```js
{ id, action, field, text, hint, difficulty: 'light'|'mid'|'heavy',
  safety: 'normal'|'no-probe'|'no-record', source: 'bank'|'ai', verified?: string }
```

### 60 条从哪来

全部写在 [`QUEST-QUESTION-BANK.md`](QUEST-QUESTION-BANK.md) 第 6 节，**逐条抄进去**，不要改文案、不要自己加题。

### 必须成立的规则

- 六个动作 × 五个领域，**每格恰好 2 条**。
- `action === '理解'` 的每一条都必须有非空 `verified`；其它行不要求。
- `text` ≤28 字；**字符集：中文 + 常用标点 + 阿拉伯数字（含小数点、紧跟的数字单位如 `1TB`）**；
  引号一律中文引号 `“”`，**半角 `"` 判 `bad-chars`**。
- 每条都有非空 `hint`。
- `id` 唯一。

### `validateAiQuestion` 的五道校验

1. 含「你」
2. 含动作词：看/听/闻/数/摸/估/说/编/试/写/想
3. 无年份（`\d{3,4}\s*年`）、无 >2 位数字事实
4. 无书名号、无英文单词
5. 长度 ≤28 字

返回 `{ ok:false, reason:'no-you'|'no-action'|'has-fact'|'has-external'|'too-long' }`。

### 验收

`node --test test/core/question-bank.test.mjs`：`checkBank().ok === true`、每格 2 条、理解行全有出处、
AI 校验的正反例各 5 个。

---

## 5. WP2 · 聊天（`core/chat.js`）

### 契约

```js
export const MOVES = ['probe','wonder','relate','tease','drift','dumb','comfort','sleepy','hungry','wrap','refuse'];
export const MAX_TURNS = 4;
export const MAX_MS = 10 * 60 * 1000;

/** 当轮允许的动作（顺序即优先级） */
export function allowedMoves(ctx) -> string[]
/** 从允许集合里按权重抽一个 */
export function pickMove(ctx, rand = Math.random) -> string
/** 该不该结束这一场；reason 只出 'budget' | 'sleepy'（wrap/refuse/user-stop 由宿主决定） */
export function shouldClose(ctx) -> { close: boolean, reason }
/** 这一句合不合格（四道闸门） */
export function checkLine(line, ctx) -> { ok: boolean, reason? }
/** 可引用词域：题面 ∪ 用户全部回答（它自己说过的话不算） */
export function domainOf(ctx) -> string
```

两条接入约定（写错会整体偏一轮）：

- **`ctx.turn` 是「已完成的轮数」，从 0 起**：0 = 它还没说过话。所有"第 N 轮"规则都按这个口径。
- **落盘 `closeReason` 用五个词**：`wrap`（自己收）/ `sleepy`（犯困或敷衍）/ `refuse`（耍赖）/ `user-stop`（你喊停）/ `budget`（预算耗尽）。
  纯规则层只产出 `budget` 与 `sleepy`，其它由宿主按当轮 `move` 与用户动作映射。
```

`ctx` 约定：

```js
{ turn, lastUserChars, userText, questText, history: [], hour,
  mood: 'ok'|'hungry'|'thirsty'|'full'|'faint', userTired, teased, rand }
```

### 规则（照 [`AI-CHAT.md`](AI-CHAT.md) 执行）

| 情况 | 效果 |
|---|---|
| `turn >= MAX_TURNS` | 只允许 `wrap` |
| 深夜（hour ≥ 23 或 < 5） | `sleepy` 权重 ×3 |
| 饿了/渴了 | `hungry` / `drift` 权重 ×3 |
| `userTired` | 禁 `tease`，允许并优先 `comfort` |
| `lastUserChars < 8` 连续两轮 | 只允许 `wrap` / `sleepy` |
| `teased` 为真 | 解锁 `refuse`（权重低） |
| 其它 | 第 1 轮短答 → `probe`/`dumb`；长答 → `wonder`/`relate`；第 2 轮 → `relate`/`tease`/`drift` |

`checkLine` 四道闸门：

1. **贴得住**：含 `domainOf(ctx)` 里 ≥2 字的片段
2. **不添东西**：无新的数字 / 英文 / 书名号内容
3. **不越位**：无「其实」「应该」「建议」；无「因为…所以…」式的结论
4. **像它**：≤22 字（`turn >= 3` 时 ≤16）；无「首先」「其次」「综上」

### 验收

`node --test test/core/chat.test.mjs`：深夜 sleepy 权重更高（固定随机源跑 1000 次比较）、
`turn=4` 只出 wrap、`userTired` 时集合里没有 tease、`checkLine` 对"那唐朝的时候…"返回 false、
对含引语的正常句返回 true。

---

## 6. WP3 · 委托引擎（`core/quests.js` + `core/quests-catalog.js`）

### 契约

```js
// quests-catalog.js
export const QUEST_POOL = [ /* 22 条全自动：body 8 / rhythm 9 / focus 5 */ ];
export const DIMS   = ['body', 'rhythm', 'focus', 'grow'];  // mind / trust 到 M2 再加
export const GOAL_KINDS = ['counter','flag','absence','derived','window','teach'];
export const DERIVED_RULES = ['standup','weekend','nogiveup','away3','not25','lunch','dinner','nopause'];

// quests.js
export const RULE_KINDS = { /* 每条派生规则依赖哪些事件，见下表 */ };

export function rollDay({ day, activeToday, lastSeen, rand, availableKinds, at, grow }) -> Quest[]
export function drawable(quest, at) -> boolean            // at = { weekday, minutes }；时间闸门
//   grow = { allowed, question:{ id, text, hint } }：给了就出长本事，不给落回 focus
export function requiredKinds(quest) -> string[]                    // 这张纸条要靠哪些事件
export function applyEvent(list, event, { seq } = {}) -> { list, completed }   // counter/flag，含 goal.match
export function deriveProgress(quest, ctx) -> { prog, need, closable }         // derived/window/absence
export function claim(list, id, { now }) -> { list, ok, reason, quest }        // reward 在 quest.reward
export function carryOver(list, { now }) -> { list, carried: string[] }        // 跨天补发
export function allDoneState(list, allDoneAt, { now }) -> { allDoneAt, justDone }
export function nextDayNeeded(questsDay, day) -> boolean
```

**`goal.match`**：`counter` / `flag` 可选带一个 `match`，把事件负载也纳入判定
（例如 `{ kind:'flag', on:'panel.open', match:{ which:'canteen' } }`）。
它不引入新事件，`requiredKinds` 不变。

**`RULE_KINDS`**：派生规则 → 依赖事件，抽签和测试都读它。

| 规则 | 依赖 |
|---|---|
| `standup` | `focus.complete` `app.hide` `app.open` |
| `weekend` | `app.open` |
| `nogiveup` | `focus.complete` `focus.abandon` |
| `away3` | `app.hide` `app.open` |
| `not25` | `focus.complete` |
| `lunch` / `dinner` | `app.hide` `app.open` |
| `nopause` | `focus.start` `focus.complete` `focus.pause` |

> **`availableKinds` 是防"全勤永远达不成"的那道闸**：
> 传进来"当前真正会上报的事件"，抽签就只从**依赖全部满足**的纸条里抽。
> 不传则不过滤（向后兼容）。M2 才有的事件（`pet.drag`/`panel.pin`/`pet.poke`）
> 在此之前对应的纸条根本不会被抽到，而不是抽到了却做不完。
>
> M1 的真实数字：池子 22 条，**能抽到的只有 19 条**（`q_triple`/`q_drag`/`q_pin` 三条要等 M2）。

### 必须成立的规则（详见 [`QUEST-DESIGN.md`](QUEST-DESIGN.md)）

- 同日同历史 → 同一组三张（`hash32(day)` + `mulberry32`）。
- 三张 id 不重复；维度组合 = body + rhythm + 第三张。
- 冷启动补偿：某张 ≥10 天没出现则提权，最多 ×4（1 + min(3, max(0, (gap-10)/5))）。
- `prog = min(need, prog + n)`；同一事件重放不重复加。
- 领取幂等；全勤奖只发一次。
- 跨天未领 → 下次 `settle` 自动补发。

### 验收

`node --test test/core/quests.test.mjs`：确定性、维度组合、去重、补偿提权、幂等、跨天补发。

---

## 7. WP4 · 接线（必须最后做，且一次只改一处）

按这个顺序，每步都能单独回滚：

| 步 | 改哪 | 做什么 | 验收 |
|---|---|---|---|
| 1 | `lib/save.js` | `defaultState()` 加 `quests/events/days/grow/talks`；`loadState` 加显式深合并 | `npm test` 不红；旧档能起 |
| 2 | `lib/index.js` | 起 tick 时记录事件、跨天结算、`questEvent()` 单一入口 | `/state` 里能看到 `quests` |
| 3 | `adapters/dsh/snapshot.js` | `/state.quests` 投影 + `debug.events` | 前端能读到 |
| 4 | `adapters/dsh/routes.js` | 6 条新路由：`/quests/claim`、`/quests/teach`、`/quests/chat`、`/quests/teach/retry`、`/quests/teach/review`、`/presence` | `scripts/probe-http.mjs` 通过 |
| 4b | `scripts/probe-http.mjs` | **把 6 条新路由登记进探针**（能探错误分支的实探，需要活状态的标 skip 并写明原因） | `deploy.ps1` 的探针门禁绿 |
| 5 | `lib/client/parts/80-canteen.js` + `30-css.js` | 委托页签、纸条、对话纸（**默认三张，点开才展开**） | `test/run.ps1` 前端断言不退化 |
| 6 | `test/harness/test.js` | 补断言：页签切换、收起态、对话展开、睡着态 | 断言数只增不减 |

**每一步之后**：`npm test`（109 秒）→ 改动大的跑 `scripts/deploy.ps1` → 最后 `test/run.ps1`。

### 7.1 第 5~6 步的验收清单（前端包）

界面设计见 [`AI-CHAT.md`](AI-CHAT.md) §6 与 [`QUEST-GROWTH.md`](QUEST-GROWTH.md) §6。下面是**可机械断言**的部分，
第 6 步就照这张表往 `test/harness/test.js` 里加断言：

| # | 断言 | 为什么 |
|---|---|---|
| 1 | 食堂面板顶部有「食堂」「委托」「日记」三个页签，默认停在食堂 | 默认形态不能被改变 |
| 2 | 切到委托页签：像素场景消失、三张纸条出现 | 页签是真切换，不是叠着 |
| 3 | 切到委托页签后面板**变宽**（`getBoundingClientRect().width > 食堂态`） | 280→320 的扩建真的发生了 |
| 4 | 三张纸条里最多一张带「要动脑」缎带 | 每天只允许一张费脑子的 |
| 5 | 点那张纸条：另外两张收成一行（高度显著变小或类名变化） | "同时只展开一张" |
| 6 | 展开后有题面 + 输入框；**输入非空**（哪怕 5 个字）提交后，出现它的一句 | 对话真的开始了；别让门槛挡住短答 |
| 7 | 「它说话前」有思考态（`…` 占位），不是空白等 | 那一秒的礼节 |
| 8 | 结束态出现印章与「收下」；点「收下」后纸条回到已完成样式 | 收场闭环 |
| 9 | 模拟 `convo.closeReason = 'sleepy'` 时，出现「戳醒它」按钮 | 睡着是能测的状态 |
| 10 | 切回食堂页签：12 格图鉴仍在、饭点转盘仍能打开 | 不许把老功能改坏 |
| 11 | 空态（三张全领完）不出现「暂无」「undefined」「NaN」 | 老问题别复发 |

> 断言数**只增不减**。加完把 `test/run.ps1` 里的下限数字同步提高（现在 **127 / 110**）。

---

## 8. 交付前自检（每包都问一遍）

- [ ] 有没有改到清单外的文件？
- [ ] `core/` 里有没有混进 IO / 定时器 / 环境变量？
- [ ] 有没有碰用户存档？
- [ ] 有没有跑部署或重载脚本？
- [ ] 新增的断言是不是真的会红（把实现改坏一次，看它红不红）？
- [ ] **收尾跑一次 neat-freak**（见下）

### 8.1 收尾规矩：改完必须过一遍 neat-freak

**每个包改完，交付前都要做一次 neat-freak 自查**，不是可选项：
读 `D:\pet\neat-freak\SKILL.md`，按它的检查项过一遍**这次动到的东西**，重点是三件：

1. **注释还准不准**——函数行为改了、注释还写着旧规则，比没注释更坏；
2. **有没有和设计文档对不上的契约**——函数名、参数、事件名、阈值；
3. **有没有留下"反正没人看"的死代码**——留着兜底但永远不会走到的分支，要么删，要么写清为什么留。

再跑一次只读门禁：`powershell -ExecutionPolicy Bypass -File scripts\doc-gate.ps1`。

**发现文档不一致，不要自己改 docs/**——写进交付报告，由产品侧统一改。
理由：三个人同时改文档必然打架，而文档的措辞本来就归一个人管。

---

## 9. 现在的状态

| 包 | 状态 | 交付物 |
|---|---|---|
| WP0 事件流 | 交给工程师 | `core/events.js` + `test/core/events.test.mjs` |
| WP1 题库 | 交给工程师 | `core/question-bank.js` + 测试 |
| WP2 聊天 | 交给工程师 | `core/chat.js` + 测试 |
| WP3 委托引擎 | 交给工程师 | `core/quests.js`、`core/quests-catalog.js` + 测试 |
| WP4 接线 | 等前四包合并 | 见第 7 节 |
