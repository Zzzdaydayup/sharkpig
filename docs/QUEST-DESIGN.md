# 猪猪委托 · 实现设计 v1（2026-11-29）

> 这是「委托」这一件的实现方案，不是再讲一遍玩法。
> 读它的人：实现者。带上 [`BRAINSTORM-2026-11-29-DEEP.md`](BRAINSTORM-2026-11-29-DEEP.md) 第 1 节当背景。
> 设计验证脚本：`design/quests-proto.mjs`（可直接 `node` 跑，已产出 60 天模拟数据，见第 6 节）。

---

## 0. 这一版做什么、不做什么

| 做 | 不做 |
|---|---|
| 每天 3 张纸条，**全自动判定**为主 | 不做需要运营的每日内容（人工出题、人工写任务） |
| 五维池子：身体 / 节奏 / 专注 / 心思 / 托付 | 不做排行榜、不做社交、不联网 |
| 领取与全勤奖励（饭票 / 食材 / 小花） | 不做失败惩罚、不做倒计时催促 |
| 事件流 + 每日聚合（顺带成为日记的地基） | 不做统计面板、不做图表 |
| 输入型（心思/托付）放在 M2，与上面同一套数据 | 不做推送/系统通知 |

一条硬约束：**委托必须能在不打扰专注、不抢强制姿态、勿扰不出声的前提下全部完成。**
它是"贴了三张便条"，不是"弹了三个窗"。

---

## 1. 一张纸条的一生

```
rollDay(当日首次访问)
      │
      ├─ pending ──(事件满足)──→ done ──(用户点领取)──→ claimed
      │                            │
      │                            └─(跨天未领)──→ auto-claimed（下次打开时补发）
      └─(跨天未完成)──→ expired（静默消失，不记失败）
```

四条状态规则：

1. **done 由判定器给出，不由用户点。** 用户只点"领取"。
2. **expired 不留痕。** 没做完就是没做完，不写进任何统计；日记也不会说"你前一日没做完"。
3. **跨天未领 → 自动领取。** 奖已经算出来了，忘了领不该丢（与 SPEC-A5 同一条精神）。
4. **claimed 幂等。** 重复点只回 `ok:false, reason:'claimed'`，不重复发奖。

---

## 2. 存档模型

### 2.1 新增字段（全部可选，旧档缺省即默认）

```js
state.quests = {
  day: '2026-11-29',            // 当前这一批属于哪一天
  list: [{
    id: 'q_round2',
    dim: 'focus',
    // 展示字段不落盘：/state 投影按 id 回查定义表现填，
    // 所以改文案不需要迁档，旧存档里的纸条也会立刻显示新文案
    // text / how / where / doneLine 见 §4.1
    need: 2,                    // 需要多少（由定义表带出，冗余一份便于前端画进度）
    prog: 0,                    // 增量型才有；派生型恒为 0
    doneAt: 0,                  // >0 表示已达成
    claimedAt: 0,               // >0 表示已领取
    meta: {},                   // 自证/文本类的附加数据（如 { text: '...' }）
  }],
  allDoneAt: 0,                 // 三张全领完的时刻；>0 表示全勤奖已发
  streakAll: 0,                 // 连续全勤天数
  carriedAt: 0,                 // 上一次"自动补发"的时刻（用于只提示一次）
  history: [{ day, done, total }],  // 近 14 条，给周记/日记用
  lastSeen: { q_feed: '2026-11-27' } // 每张上次出现的日期，给冷启动补偿用
}

state.events = [{ t, k, v, s }]   // s = 单调序号，用于幂等；环形上限 3000
state.days = { 'YYYY-MM-DD': {...} }   // 365 天聚合（字段见 3.3）
```

### 2.2 读档必须显式合并

`lib/save.js` 的 `loadState` 只对 `pomodoro` / `canteen` / `inventory` / `unlocked` 做了深合并；
新加的嵌套对象要在 `defaultState()` 里给默认值，并在 `loadState` 里补一行：

```js
merged.quests = { ...base.quests, ...(parsed.quests ?? {}) };
merged.days = { ...(parsed.days ?? {}) };
merged.events = Array.isArray(parsed.events) ? parsed.events : [];
```

否则旧档缺字段时，`quests.list` 会是 `undefined`，面板直接崩。

### 2.3 体积预算

| 项 | 上限 | 估算 |
|---|---|---|
| `events` | 3000 条 | 约 90KB |
| `days` | 365 天 × 10 字段 | 约 60KB |
| `quests.history` | 14 条 | < 2KB |
| 合计 | — | **< 160KB**，与现有存档同量级 |

超出按时间淘汰最旧（`events` 从头切，`days` 按 key 排序留最后 365 个）。

---

## 3. 事件总线

### 3.1 发射点（全部挂在已有代码路径上，不新增定时器）

| 事件 | 在哪写 | 备注 |
|---|---|---|
| `app.open` / `app.hide` | 客户端 `visibilitychange` → `POST /presence` | 唯一来源；服务端看不到浏览器 |
| `panel.open` / `panel.close` | 客户端面板开关 | 带 `which` |
| `focus.start` / `pause` / `resume` | `adapters/dsh/routes.js` | 已有分支里顺手写 |
| `focus.complete` / `focus.abandon` | `lib/index.js` 的 `finishFocus()` | **在任何 `await` 之前**（SPEC-A5） |
| `feed` / `wheel` / `exchange` | 对应路由的成功分支 | 结算前写 |
| `pet.click` | 客户端点击拦截器（旧 `/click` 回退）/ 运行时 `/runtime/input {type:'click'}` | 已有；拖飞唤醒 `wake:true` 不算 |
| `pet.poke` / `pet.drag` | 客户端（M2 的戳猪/拖拽） | 暂缺则事件不产生，委托自然不抽到 |
| `dnd.toggle` | `handleLabel()` | |
| `box.open` | 宝箱选中 | 与宝箱同期上线 |
| ~~`arcade.play`~~ | ~~游乐园~~ | 2026-12-10 随猜词功能删除 |

> 关键：**所有事件在业务状态落定之后、任何 await 之前写入**。
> 反过来（先 await 再写）在长任务被打断时会丢事件，委托进度就会"少一格"。

### 3.2 幂等

```js
function pushEvent(state, k, v) {
  const seq = (state.__eventSeq || 0) + 1;
  state.__eventSeq = seq;
  state.events.push({ t: Date.now(), k, v: v || null, s: seq });
  if (state.events.length > 3000) state.events.splice(0, state.events.length - 3000);
  return seq;
}
```

- `s` 只用于"同一条事件被重复应用"的防御（例如重连后客户端重发）。
- 委托的 `prog` 更新时记 `list[i].meta.lastSeq`，`s <= lastSeq` 直接跳过。

### 3.3 每日聚合 `days`

在**跨天**时结算前一日（lazy，不跑定时器）：

```js
function settleDay(state, day) {
  const ev = state.events.filter((e) => dayKey(new Date(e.t)) === day);
  if (!ev.length && !state.days[day]) return;
  state.days[day] = {
    // 空日给 null、不给 0：0 会被读成"1970-01-01 有人来过"
    firstAt: ev.length ? Math.min(...ev.map((e) => e.t)) : null,
    lastAt: ev.length ? Math.max(...ev.map((e) => e.t)) : null,
    opens: ev.filter((e) => e.k === 'app.open').length,
    rounds: ev.filter((e) => e.k === 'focus.complete').length,
    // 只累加有限正值，负数和脏值不污染总时长
    focusSec: ev.filter((e) => e.k === 'focus.complete' && Number(e.v?.sec) > 0)
                 .reduce((a, e) => a + Number(e.v.sec), 0),
    abandons: ev.filter((e) => e.k === 'focus.abandon').length,
    feeds: ev.filter((e) => e.k === 'feed').length,
    pokes: ev.filter((e) => e.k === 'pet.click').length,   // 「点了我几下」，不是 M2 的戳猪彩蛋
    night: ev.some((e) => { const h = new Date(e.t).getHours(); return h >= 0 && h < 5; }),
    awayGaps: [],   // 见 3.4
  };
}
```

只跑一次，结果落盘；事件的原始流水保留 3000 条用于日记细节。

> 一个必须写死的细节：`awayGaps` 是**当日实时**写进 `days[今日]` 的（每天最多几次，写盘可接受），
> 所以跨天 `settleDay` 重算其它字段时必须**保留已有的 `awayGaps`**，否则刚记的离席会被覆盖成空数组。
> 派生型读 `days[当日]` 时一律 `|| {}` 兜底，避免旧档缺字段。

### 3.4 离席间隔 `awayGaps`

`/presence` 收 `{ hidden: true|false, awayMs }`：

- `hidden: true` → 记 `app.hide`
- `hidden: false` 且 `awayMs >= 10 分钟` → 往当日 `days[day].awayGaps` 里 push 这个分钟数

这一条同时服务四张纸条：「记得吃午饭」「记得吃晚饭」（11:30–13:30 / 18:00–19:30 里有 ≥20 分钟不在）、
「记得喝口水」（三段 ≥10 分钟）、「十一点前放我睡觉」（23:00–24:00 无 `app.open`）。

吃饭那两条的口径有三层，别写错：

1. **按窗口裁剪**：算的是"离席与饭点窗口的**重叠**"，不是整段离开多久。
   09:00 走、11:35 回 = 只重叠 5 分钟 → 不算。
2. **补隐式离席**：用户可能直接关标签页或合盖，没有 `app.hide`。
   所以还要看相邻事件对：`b.k === 'app.open'`、`a.k` 不是 `focus.*`、间隔 ≥20 分钟、且与窗口重叠 ≥20 分钟 → 算一次离席。
   排除 `focus.*` 是为了不把"长时间专注、中间没事件"误判成离开。
3. **窗口没结束只算到现在**：`min(now, 窗口结束)`，不预支未来时间。

> `days[day].awayGaps` 只服务于「喝口水」那条（要数段数）；
> 吃饭两条走事件流（因为要时间戳才能算重叠），两条路径不要混。

---

## 4. 委托定义表（声明式，不是 22 段代码）

每条委托是一份数据，加一条委托 = 加一行：

```js
{
  id: 'q_round2',
  dim: 'focus',                        // body | rhythm | focus | mind | trust | grow
  text: '陪我跑完两轮',                 // 标题：动词开头、说人话、≤14 字
  how: '',                             // 可空：标题已说清就不写（旧版写「今日完成两次」，重复）
  where: 'focus',                      // canteen | focus | desktop | none（去哪做）
  doneLine: '两轮，够了',               // 做完时它说一句、≤16 字
  goal: { kind: 'counter', on: 'focus.complete', need: 2 },   // 见第 5 节
  reward: { kind: 'item', rarity: 'rare' },                   // item | ticket | flower | knowledge
  weight: 1,                           // 抽签权重，默认 1
  needs: 'none',                       // none | confirm | choice | text
  hidden: false,
}
```

**M1 只上 22 条**，全部不需要输入：

| 维度 | 条数 | 说明 |
|---|---:|---|
| body | 8 | 一定会被抽到的那张，保证"今日有事可做" |
| rhythm | 9 | 判定依赖 `days` 与时钟 |
| focus | 5 | 不限开发场景，写论文/看书/剪片都算 |
| grow | 1 | 「长本事」：题面来自题库，`goal.kind = 'teach'`，每天最多 1 张、每周 ≤3 张 |

`mind` / `trust` 两条线在 M2 之后再加（见 [`QUEST-GROWTH.md`](QUEST-GROWTH.md)）。
grow 不是从固定池子里抽——它是**一张模板**（`GROW_QUEST`），由宿主从题库选一道题填进去。

> 数据以 `core/quests-catalog.js` 为准。`design/quests-proto.mjs` 是**推演用的原型**，它比实现慢一步
> （`q_exchange` / `q_greet` / `q_look` 三条的事件名原型里还是旧的），别拿它当数据源。

### 4.1 一张纸条要说清四件事

用户第一版反馈原话是「点进去三个委托一个都看不懂」。根因不是某几条写得差，是**只写了一句氛围**：

| 字段 | 回答 | 长度 | 反例 → 正例 |
|---|---|---|---|
| `text` | 要我做什么？ | ≤14 字，**动词开头** | 「三份一样的，换个好的」→「凑三份同款，换份好的」 |
| `how` | 怎么算过？（**可空**） | ≤22 字 | （原来没有）→「同种食材集齐 3 份，去置换」 |
| `where` | 去哪做？ | 枚举 | （原来没有）→ `canteen`，前端渲染「去食堂 ›」 |
| `doneLine` | 做完它说什么？ | ≤16 字 | （原来没有）→「你居然真凑齐了」 |

**分工是硬的**：纸条负责说清楚，可爱放在 `doneLine` 里。
第一版把"可爱"塞进标题，代价就是没人看得懂要干嘛。

**`how` 是可选的**（第二版修订）：只写"标题看不出来的判定条件"。
标题已经说清就留空——不要换句话重复一遍。

用户第二次反馈：「点我五下」下面写「在桌面上点，点够 5 下 · 在桌面上」——同一件事说了三遍。
23 条里 16 条属于这种重复，已全部清空；只有 6 条保留：

| 保留 `how` 的 | 为什么不能省 |
|---|---|
| `q_exchange` | "三份"是哪三份、去哪换，标题没说 |
| `q_lunch` / `q_dinner` | 时间窗和"离开多久"是判定条件 |
| `q_standup` | "走走"不算数，要完成一轮 + 有一次离席 |
| `q_water` | "三次"按三段 10 分钟以上的离席算 |
| `q_slow` | "换个时长"要跑完一轮才算 |

**长本事那张也不写 `how`**：它没有判定条件（讲完就算），而且纸条上已经有「讲讲看 ›」——
再写一句"讲完，陪它聊几句"是在解释功能，不是在说任务。用户第三次反馈就是这个。

**`where` 不参与文案**：它只决定按钮（去食堂 / 去专注），不许再往副行里追加「· 在桌面上」这类尾巴。

`where` 的四个值：

| 值 | 前端表现 |
|---|---|
| `canteen` | 右下角「去食堂 ›」，点了打开食堂面板 |
| `focus` | 「去专注 ›」，打开番茄钟 |
| `desktop` | 无按钮，**也不写文案**（标题已经说清是点它） |
| `none` | 无按钮——它自己数，你什么都不用做 |

### 4.2 术语表（写文案时按这张表翻译）

内部的词不许出现在 `text` / `how` 里：

| 不许写 | 要写 | 为什么 |
|---|---|---|
| 弃权 | 放弃 | 界面上那个按钮就叫「放弃」 |
| 换一个时长 / 老是二十五 | 改分钟数 / 不是 25 分钟 | 「时长」是设置页的词 |
| 三份一样的 | 同种食材集齐 3 份 | 用户不知道"三份什么" |
| 转个盘 | 饭点转盘 | 「转盘」有三个，得指明 |
| 中途离开 | 离开 ≥N 分钟（写明时间窗） | "中途"指哪一段？ |

另外：`how` 里出现的时间窗必须和 `goal.from/to` 一致，**不许手写两套**。

---

## 5. 判定器：四种类型

### 5.1 增量型（事件到达即算）

`counter`（次数）、`flag`（做过一次）。可选 `match` 把事件负载也纳入判定。

```js
// 纯函数：返回新的 list 与本次完成的 id；不碰外部状态
export function applyEvent(list, event, { seq } = {}) {
  for (const q of list) {
    const g = q.goal;
    if (g.kind !== 'counter' && g.kind !== 'flag') continue;
    if (event.k !== g.on) continue;
    if (g.match && !matchesGoal(g.match, event.v)) continue;   // 例：panel.open 只认 which==='canteen'
    if (seq && q.meta?.lastSeq >= seq) continue;               // 同一事件重放不重复加
    // counter: prog = min(need, prog + n)；flag: prog = 1
  }
}
```

`match` 只是"负载字段全等"，不引入新事件，`requiredKinds` 也不受影响。

### 5.2 派生型（读时按当日流水算）

`window`（时间窗内的事件数，如"上午完成一轮"）、`derived`（复合规则，如"坐满 50 分钟就站起来"）。

```js
export function deriveProgress(quest, ctx) { ... }   // 返回 { prog, need, closable }
```

派生型**不存 prog**，每次 `/state` 时按当日事件算一遍（≤3000 条过滤，微秒级）。
好处：不会因为漏写一次增量就永远差一格。

### 5.3 末日型（窗口结束后才能判，如「十一点前放我睡觉」）

`absence`：窗口内**没有**某类事件。

- 窗口 `00:00–05:00`、`23:00–24:00` 这类，只能在窗口结束后判 → 归到**跨天结算**。
- 结算后写 `doneAt`，此后可领。
- 面板上这类纸条显示一句「等今晚过了才知道」——**说清楚比装神秘重要**，否则用户会以为坏了。

### 5.4 人工型（自证 / 选择 / 文本）

- `confirm`：一个「我做到了」按钮 → 直接 `done`。**不发食材**，只发一朵小花。
- `choice`：三个按钮（晴/阴/雨）→ 记 `meta.choice`。
- `text`：≤200 字，记 `meta.text`；超过截断并提示；空文本拒绝提交。

人工型全部是**诚实制**：不校验、不追问、不留失败记录。

### 5.5 讲述型（`teach`，第五类，长本事专用）

比 `text` 多一件事：**提交之后会开始一场对话**（它的动作、轮次、结束方式见 [`AI-CHAT.md`](AI-CHAT.md)）。

```js
{ kind: 'teach', minChars: 1, hint: '…' }   // minChars 只为防空，不罚短答
```

- 它仍然是 `text` 的超集：`meta.text` 收下你的讲解，之后每轮回一句进 `convo.turns`，**不新增判定框架**；
- 在委托页里就是**第四种纸条**，折叠时和别的一样，点开原地展开成对话纸（详见 [`QUEST-GROWTH.md`](QUEST-GROWTH.md) 第 6 节）；
- 奖励走 `kind: 'knowledge'`（只记 `state.talks` 供日记引用），**不发食材**。

---

## 6. 抽签

### 6.1 种子与可复现

```js
const seed = hash32('sharkpig-quests:' + day);   // FNV-1a 32 位
const rng = mulberry32(seed);
```

同一台机器、同一天、同样的历史 → 永远同一组三张。**刷新页面不会重抽**，这是"公正感"的来源。

### 6.2 维度组合（硬规则）

```
body ×1  +  rhythm ×1  +  third ×1
third = grow 闸门开了 ? 长本事 : (当日已经做过至少一件事 ? (mind ∪ trust) : focus)
```

为什么这样分：做了一天的人有余裕看点文字，刚打开的人只想要一个动作就能完成的小事。

> **grow 是一道独立闸门**：`rollDay` 收到 `grow: { allowed, question }` 就直接出长本事，
> 收不到才落回 focus。`allowed` 由宿主按"本周已出几道长本事"算（见 §6.4），
> 所以它天然不会把三张牌都挤成"要动脑"的。
> M1 里 `mind` / `trust` 还没上，第三张的非 grow 分支恒为 `focus`。
抽完校验：三张 `id` 互不相同、`dim` 至少两个不同。

### 6.3 能力过滤：抽签前先问"这张做得到吗"

`rollDay` 接一个可选参数 `availableKinds`（当前**真正会上报**的事件名数组）。
传了就只从「依赖的事件全在其中」的纸条里抽；不传则不过滤。

```
requiredKinds(quest) ⊆ availableKinds  ?
```

这张闸防的是一类很隐蔽的坑：**抽到一张要靠 `pet.drag` 才能完成的纸条，而客户端还没接拖拽事件**
——用户永远做不完，当天"三张全领完"的全勤奖励也就永远拿不到。

有了它，池子可以先写满（包括 M2 才有的纸条），上线时按能力自然收窄，**不用改数据**。

### 6.3b grow 闸门：长本事不是抽出来的，是"允许出来的"

`rollDay` 另接一个可选参数 `grow`：

```js
grow = { allowed: boolean, question: { id, text, hint } }
```

- `allowed && question` → 第三张直接就是长本事（`text` 用题库里的题面）；
- 否则落回 focus。
- `requiredKinds(growQuest) === []`：它不依赖任何事件，只靠你开口。

`allowed` 由宿主算：`state.grow.weekKey` 换周清零，`weekCount < 3` 才允许。
出过一次就 `weekCount += 1`，并把题目 id 推进 `recentQuestionIds`（30 天不重复）。

### 6.3c 时间闸门：过了点就不许抽它

用户实测抽到「周末也来露个面」（周三抽到，要等三天）。这和「能力过滤」是同一类病：
**抽到一张当日做不了的纸条，等于当天少一格。**

解法不是"留到能做的日子"（三张会变六张、过期怎么算、周末攒一堆），
也不是删题，而是再给抽签加一道闸：**过了可抽窗口就不进池子**。

```js
// core/quests-catalog.js
when: { days: [6, 0] }        // 只在周六/周日（0=周日）
when: { before: '12:00' }     // 12:00 前才抽
```

`drawable(quest, { weekday, minutes })` 是纯函数：不读时钟、不读时区，缺省 `true`，
`when` 形状不合法也 `true`（宁可多抽，不要静默把池子关死）。

| 纸条 | 可抽到最后 |
|---|---|
| `q_weekend` | 仅周六/周日 |
| `q_am` | 11:30（12:00 是判定终点，11:59 抽到只剩 1 分钟，跑不完一轮） |
| `q_lunch` / `q_dinner` | 13:10 / 19:10（窗口结束前留 20 分钟给你出门） |
| `q_sleep_early` | **22:30**（23:00 前跑完一轮番茄钟，留 30 分钟给默认 25 分钟一轮） |
| `q_off_work` | **18:00**（18:30 前跑完一轮番茄钟，同样留 30 分钟） |
| 单轮类 5 条（round1 / nogiveup / nopause / standup / slow） | 22:30（留 30 分钟给一轮番茄钟） |
| `q_round2` | 21:30（两轮默认 50 分钟，还要留出休息余量） |
| 其余身体/节奏题 | 全天 |

> 2026-12-17 修订：`q_sleep_early` / `q_off_work` 原来都是 `absence`（23:00 后别开电脑 / 18:30 后别开新一轮），要等跨夜才判得出来，用户离开工位就领不到。现在改成「到点前跑完一轮番茄钟」的正向 `window`：跑完立刻 `done`，当场可领，不再需要零点补发。标题里时间一律 24 小时制，专注一律写「番茄钟」。

**不许把维度抽空**：过滤后某维空了，先放宽到"该维所有无 `when` 的纸条"，仍空才让该位返回 `null`。

真实的池子（M1，能力过滤之后）：

| 维度 | 总条数 | 无 `when`（全天） |
|---|---:|---:|
| body | 5 | **5** |
| rhythm | 9 | **2**（`q_greet` / `q_water`） |
| focus | 5 | **0** |

所以 **22:30 之后第三张会退回 body**（两张身体 + 一张节奏），因为这时没有任何专注题能在当日跑完。
这不是 bug，是"宁可给一张能做的，也不给一张注定做不完的"。

> 第一次写这段时我把数字记成了"rhythm 4 / focus 4"，是错的——以这张表为准。

### 6.4 冷启动补偿（解决"某张半年不出现"）

给每张记 `lastSeen`，距上次出现 ≥10 天开始提权，最多 ×4：

```js
const boost = (q) => {
  const gapDays = (todayMs - Date.parse(lastSeen[q.id] + 'T00:00:00')) / 86400000;
  return 1 + Math.min(3, Math.max(0, (gapDays - 10) / 5));
};
```

**这是 60 天模拟逼出来的一条**：早期参数（14 天 / ×2.5）跑下来，有一张 60 天只出现 1 次；
调到 10 天 / ×4 之后，最冷门 2 次、最长空窗 33 天（见第 6.6 节数据）。

### 6.5 当日只抽一次

`state.quests.day !== 当日` 才重抽。之后无论用户在一天里做了什么，`list` 都不变。
（第三张牌的"是否有专注"只影响**抽签那一刻**，落盘后不再重算——否则会中途换题。）

### 6.6 60 天模拟结果（来自 `design/quests-proto.mjs`）

```
池子 31 张，60 天用掉 31 张，维度覆盖：body / rhythm / focus / mind / trust
同日重复：0 天（应为 0）
第三张牌分布：focus 25 / mind 18 / trust 17
平均每张出现 5.8 次 / 60 天 ≈ 每 10.3 天一次
最热门：q_feed 11 次
最冷门：q_name 2 次
最长空窗：q_meal 33 天
```

（模拟用户行为也用了固定种子，所以这组数字可复现。）

读法：

- **同日零重复**：三张牌永远不会撞。
- **五维全覆盖**：14 天里一定见过五种维度。
- **热门不等于腻**：最热的一张 11 次/60 天 ≈ 5 天一次，且中间会换文案（第 9.3 节的"变体"）。
- 冷门那几张是**依赖特定作息**的（宵禁、周末），出现少是设计如此。

---

## 7. 结算

### 7.1 领取顺序（照 SPEC-A5 抄）

```
用户点领取
  → 判定 done && !claimed
  → 先写 claimedAt + 发奖（进背包/饭票/小花）+ persist()
  → 再 await 宠物演出（可选）
  → 返回新快照
```

发奖必须经 `core/stock.js` 的 `applyReward` / `grantItem` 单一入口，不允许在委托里手写 `inventory[key]++`。

### 7.2 奖励种类

| 类型 | 规则 | 溢出处理 |
|---|---|---|
| `item` | 按稀有度从目录里抽一件 | 栈满 99 → 走 `applyReward` 的换货逻辑 |
| `ticket` | 饭票 +1 | 已满 2 张 → 改发稀有食材（与全勤一致） |
| `flower` | 小花 +1（`state.flowers`） | 无上限；纯计数，先不做用途 |
| `knowledge` | **对象形**：`{ kind:'knowledge' }`，只往 `state.talks` 记一条摘要，供日记引用 | **不进背包**，所以没有溢出；`questGrant` 要能认出对象形奖励，别把它当 `common` 食材 |

### 7.3 全勤

三张都 `claimed` 时：

- 发 1 张饭票（满则稀有食材 ×1）
- `allDoneAt = now`（只发一次）
- `streakAll +1`；第 3 / 7 / 30 天换一句更长的台词
- 面板顶部盖「今日全勤」章

### 7.4 跨天补发

下次打开时若发现 `quests.day !== 当日`：

1. 对前一日跑末日型结算（`absence`）
2. **把已 done 未 claimed 的自动领取**（发奖、记 `carriedAt`）
3. 抽当日三张
4. 若补发过，面板顶部一条 toast：「上一天那两张我替你收了」——只说一次

---

## 8. 接口

| 路由 | 方法 | 入参 | 出参 |
|---|---|---|---|
| `/sharkpig-games/quests/claim` | POST | `{ id }` | 快照 + `{ ok, got }` |
| `/sharkpig-games/quests/teach` | POST | `{ id?, text }` | 建一场对话，返回它的第一句 |
| `/sharkpig-games/quests/chat` | POST | `{ text, close? }` | 它的下一句；`close:true` 表示「不聊了」 |
| `/sharkpig-games/quests/teach/retry` | POST | `{}` | 换一题 / 跳过（连跳 3 次停一周） |
| `/sharkpig-games/quests/teach/review` | POST | `{ correct }` | 复习题判对错 |
| `/sharkpig-games/presence` | POST | `{ hidden, awayMs }` | `{ ok }`（也接受 `sendBeacon` 的 text/plain） |

错误码（统一 `{ ok:false, reason }`）：

| reason | 什么时候 |
|---|---|
| `quest-unknown` | id 不在当日三张里 |
| `quest-claimed` | 已领过 |
| `quest-not-done` | 还没达成 |
| `quest-wrong-kind` | 用错了接口（比如对非 `teach` 的纸条调 `/teach`） |
| `text-empty` / `text-too-long` | 空文本 / 超 200 字 |
| `no-convo` / `convo-closed` | 没有进行中的对话 / 这场已经收场 |
| `paused` | 连跳 3 次后的冷静期 |
| `readonly` | 存档降级只读（SPEC-B3），写操作一律拒绝 |

`/state` 增 `quests` 投影：

```js
quests: {
  day, allDone: !!allDoneAt, claimable: 2, streakAll: 3,
  list: [{ id, dim, text, how, where, doneLine, need, prog, done, claimed, needs, foot, reward }],
}
```

- `reward`：`'common'` / `'rare'` / `'ticket'`，或对象 `{ kind:'knowledge' }`——前端靠它显示真实奖励图标。
- `foot` 是一句小字：末日型给「等今晚过了才知道」，长本事给「讲讲看 ›」。

---

## 9. 界面：食堂里的第二个页签

### 9.1 形态（已定：放进食堂，允许扩建）

食堂面板顶部加一排三个木牌页签：**`食堂 | 委托 | 日记`**，默认停在食堂。（日记是后加的第三页，见 [`DIARY-DESIGN.md`](DIARY-DESIGN.md) §8）
选中「委托」时面板**就地扩建**：

| 项 | 食堂页签 | 委托页签 |
|---|---|---|
| 宽 | 280 | **320** |
| 高 | 300~400（随窗口） | **内容自适应，上限 470**（展开对话纸时钉到 470） |
| 内容 | 像素场景（招牌/厨师/出餐台） | 布告栏（三张牛皮纸纸条） |
| 底部 | 饭点转盘 / 喂给它 / 放桌上 | 无动作栏：每张纸条自带「领取」，底部一行「三张全领完，多给一张饭票」 |

纸条内部结构（标题 / 说明 / 去向 / 完成台词）见 §4.1。
布告栏本身是**三段式**：固定头 + 可滚纸条区 + 固定 footer，高度跟内容走，不留空白——
三张纸条在 470px 里放得下，空一大片会让人以为"没加载完"。

为什么不是独立面板：你要放进食堂。
为什么不是把纸条塞在场景下面：像素场景是精心排过位置的，纵向再挤会把厨师压成一条；横向扩 40px 对现有布局没有影响。

### 9.2 落地改动点（全在客户端两处）

| # | 文件 | 改什么 |
|---|---|---|
| 1 | `lib/client/parts/50-panels-core.js` | 新增 `canteenTab` 状态（`'scene' \| 'quests'`，默认 scene） |
| 2 | 同上 811 行 | `PANEL_MAX_W` 按页签取值：番茄 252 / 委托 320 / 食堂 280（左边界钳制跟着变，否则扩建后会溢出右边缘） |
| 3 | 同上 1114–1119 行 | `pxH` 按页签算：食堂 `min(400, max(300, maxH))`，委托 `min(470, max(360, maxH))` |
| 4 | `lib/client/parts/80-canteen.js` | 渲染分支：页签条 + `quests ? 布告栏 : 场景`；转盘与食材详情**只在 scene 页签**生效 |
| 5 | `lib/client/parts/30-css.js` | 新增 `.spg-tabs` / `.spg-qnote` / `.spg-stamp`；**别用 `.spg-note`（已被红色错误提示占用）** |
| 6 | 同上 | 只在 `.spg.spg-quests` 上加 `transition: height .12s, left .12s` 与 `overflow: hidden`。**宽度不做过渡**：无头 Chrome 的虚拟时间会把 `width` 卡在过渡起点，扩建断言永远红；直接跳变更干脆 |

> 这是**改现有面板**，不是加新面板，所以必须补三条 harness 断言：
> 切回食堂页签时 12 格图鉴仍在、转盘仍能开、场景的招牌数量不变。

### 9.3 角标：不再需要第 4 个菜单项

- 页签上直接显示红点 + 可领数（`委托 · 2`）。
- 右键菜单**保持现有 3 项不动**。
- 好处很实在：**不需要重注册 `/menu/item`**，历史上 GAP-1「点击被旧 waiter 吃掉」那片雷区完全避开。原先独立面板方案要动菜单，这条风险现在消失了。

### 9.4 三张纸条（宽 320 后每张可写两行）

- 每张：一个勾选框、一行文案、进度点（`need ≤ 6` 画点，多了画 `3/5`）、奖励小图。
- `done` 未领：勾选框变绿并显示「领取」按钮。
- `claimed`：纸条变灰 + 一枚红色印章（`transform: scale(1.6) → 1`，0.25s，纯 CSS）。
- 底部：一行「全部做完多给一张饭票」+ 今日已盖 N 章。
- 空态（三张全领）：整块换成「今日的三件事都做完了」+ 一只鼓掌的像素猪。
- 窄屏降级：`maxH < 360` 时纸条 pad 从 9px 收到 6px、隐藏奖励小图的文字标签，保证三条仍能同屏。
- **不做**：不做倒计时、不做进度条、不做"还剩几小时"。

### 9.5 输入型（M2）

- `choice`：三个大按钮（☀️ 晴 / ☁️ 阴 / 🌧 雨），点完纸条收起、显示「记住了」。
- `text`：纸条展开成一个输入框 + 「说给它听」；200 字上限、实时字数、`Ctrl+Enter` 提交。
- 树洞类文本**只存本地**，面板里永不回显；提供底部小字「清空我写过的」。
- 文本输入框必须 `stopPropagation`，避免被 DSH 的全局快捷键吃掉；页签切走时自动收起键盘焦点。

### 9.6 宠物演出（可选）

委托完成时**不主动播宠物动画**——它会抢站岗和强制姿态。
只在 `phase === 'idle' && !forced` 时，由宿主决定播一个 `点击回应-开心跃动`；否则只盖章。
这一条写死，别在客户端里直接发 `/anim`。

---

## 10. 边界清单

| # | 情况 | 处理 |
|---|---|---|
| 1 | 跨天（0 点前后打开） | 先结算前一日（末日型 + 补发），再抽当日 |
| 2 | 时钟回拨（`quests.day > 当日`） | 不重抽、不结算；面板显示「时间好像回去了」 |
| 3 | 热重载/多实例 | 只有 `life.isActive()` 的实例写；旧实例的在途事件丢弃 |
| 4 | 勿扰开启 | 不发声、不自动弹面板；红点与角标照常 |
| 5 | 专注进行中完成身体类 | 可以完成；不播宠物动画（姿态让路） |
| 6 | 好饱/昏迷（强制姿态） | 可以完成；不打断躺姿；盖章只在面板 |
| 7 | 浏览器崩溃（没有 `app.hide`） | 两条路：`days.awayGaps` 靠下次 `app.open` 的时间差倒推（≥10 分钟才记）；吃饭两条走事件流的隐式离席（`a → app.open` 间隔 ≥20 分钟） |
| 8 | 存档降级只读（SPEC-B3） | 委托照常显示，不写盘；领取返回 `ok:false, reason:'readonly'` |
| 9 | 旧档无 `quests` | 生成当日三张；`days` 为空时派生型一律判未完成 |
| 10 | 文本超长/空 | 截断并提示 / 拒绝提交 |
| 11 | 同一条事件重复投递 | `s <= lastSeq` 跳过 |
| 12 | 饭票已满 2 张 | 改发稀有食材，文案写明「票满了，换份吃的给你」 |
| 13 | **跨零点的专注**（23:50 开始、00:10 完成） | **已知不可判，不修**：`focus.start` 归前一日，`nopause` 找不到配对，判为「不可判」而不是完成。产品确认这是可以接受的边角——真实用户里极少有人跨零点开新的一轮 |

> 第 13 条是**故意留的**，不是待办。要修的话最小改动是给 `deriveProgress` 的上下文加一个 `pendingStartAt`（前一日最后一个没配对的开始时刻），一个数字就够。

---

## 11. 测试计划

### 11.1 `test/core/quests.test.mjs`（纯函数，秒级）

1. 同日同历史 → `rollDay` 两次结果完全一致。
2. 任意日期：三张 `id` 不重复、至少两个维度。
3. `availableKinds` 过滤：M1 事件集下 200 天，抽到的每张 `requiredKinds` 都被包含；`q_triple`/`q_drag`/`q_pin` 零出现。
3b. 时间闸门：`drawable` 单元（无 when / days / before 左闭右开 / 非法形状放行）；周三 200 天 `q_weekend` 零出现；11:45 / 15:00 `q_am` 零出现；23:30 睡眠与跑一轮类全零、三张仍抽满；08:00 各窗纸条都可能出现；不传 `at` 时与改动前逐日 deepEqual。
4. 冷启动补偿：某张 30 天未出现时，被抽中的概率显著高于基准（固定种子跑 200 天断言 ≥ 基准 ×1.5）。
5. `applyEvent` 幂等：同一 `seq` 的事件应用两次，`prog` 只 +1；`goal.match` 不匹配时既不完成也不消耗序号。
6. `deriveProgress` 对空事件、跨零点事件、乱序事件都返回稳定值，且带 `closable`。
7. `absence` 在窗口未结束时 `closable:false`，结束后可领。
8. 领取幂等（`claimed`/`not-done`/成功三态）；全勤奖只发一次。
9. 午饭/晚饭：按窗口重叠裁剪 + 无 `app.hide` 时的隐式离席。
10. 饭票满时委托奖励改发食材。

### 11.2 `test/integration/host.test.mjs`（经 standalone 宿主）

1. 完成一轮 → `/state.quests.list` 里 `focus.complete` 类委托 `prog` +1。
2. `/quests/claim` 连点 3 次，背包只 +1。
3. 模拟跨天（注入时钟）→ 旧三张消失、前一日已 done 的自动入账、新三张生成。
4. 旧档（无 `quests`/`days`/`events`）启动后 `/state` 不出现 `undefined`。
5. `/presence` 连续 `hidden:true/false` 三次 → `days.awayGaps` 恰好 2 段。

### 11.3 `test/harness/test.js`（真机前端）

1. 委托面板渲染三张纸条与进度点。
2. 点「领取」→ 印章出现 + toast 文案。
3. 空态文案（三张全领）不出现「暂无」。
4. 输入框 200 字上限、空文本按钮禁用。
5. 菜单角标数字与 `/state.quests.claimable` 一致。

---

## 12. 分期

| 阶段 | 内容 | 人日 | 可独立验收 |
|---|---|---:|---|
| **M0** | 事件流 + `days` 聚合 + `/presence` + `/state.debug.events` | 2 | 跑一周，`/debug` 里能看到 22 类事件 |
| **M1** | 22 张全自动委托（body/rhythm/focus）+ 抽签 + 判定 + 领取 + **食堂页签扩建** | 3.5 | 每天三张能做完、能领、能盖章，食堂页签原功能不退化 |
| **M2** | mind/trust（输入型）+ 小花 + 树洞 | 1.5 | 输入、提交、清空 |
| **M3** | 隐藏委托 + 全勤台词 + 周记联动 | 1 | 彩蛋能触发且只触发一次 |

M1 比独立面板方案多 1 人日：改现有面板（宽度、高度、渲染分支、CSS）比新建一个面板贵，
而且必须补 harness 断言证明食堂没被改坏。

M1 结束就可以给用户用；M2/M3 是加深，不是补漏。

---

## 13. 风险与取舍

| 风险 | 为什么会有 | 怎么压 |
|---|---|---|
| 委托变成打卡 KPI | 三条清单天然有"完成压力" | 零惩罚 + 不做倒计时 + 领不领都行 |
| 判定不准（用户没吃午饭却判了） | 只能用"饭点里有 20 分钟不在"猜 | 按窗口重叠裁剪 + 隐式离席补齐；仍判不准就不发这一张（能力过滤兜底） |
| 改食堂面板把场景/转盘弄坏 | 页签要改宽度、高度、渲染分支 | 转盘与详情只挂 scene 页签 + 三条 harness 断言 |
| 输入型被当成"问卷" | 文字框看起来像表单 | 纸条口吻 + 提交后立刻收起 + 只回一句 |
| 事件流撑大存档 | 3000 条 × 每天 | 环形淘汰 + 365 天聚合上限 |

---

## 14. 决定记录

| # | 问题 | 结论 | 影响 |
|---|---|---|---|
| 1 | 面板：独立面板 vs 食堂加页签 | **食堂加页签，允许扩建**（280→320 宽，高度跟内容走、上限 470） | 改现有面板；M1 +1 人日；菜单保持 3 项不动 |
| 2 | M1 是否含输入型 | **先不做**，全自动 22 张先跑一周 | 少 1.5 人日，也避开"像问卷"的风险 |
| 3 | 跨天未领是否自动补发 | **补发**（按建议执行，未收到反对） | 不丢奖；少一点领取仪式 |
| 4 | 每天固定 3 张 vs 可配置 3~5 | **固定 3 张** | 三条刚好一屏；多了像任务清单 |
| 5 | 小花要不要有用途 | **先只计数** | 有用途就要再设计一套兑换，容易被做成数值游戏 |

> 第 3~5 条按建议默认执行；如果要改，改这三行即可，不影响架构。
