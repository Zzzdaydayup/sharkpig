# Travel V3：它不在家的时候（secondLife）

> 状态：已落地（2026-12-14）。本文是产品与接口契约；实现以 `core/second-life.js` 与 §5 投影为准。
> V3.1 增补（轻文本手账、摆件与「旅行邮局」抽卡）见 [TRAVEL-V3.1-SPEC.md](TRAVEL-V3.1-SPEC.md)；V3.2 的 132 张卡池与拆信翻牌仪式见 [TRAVEL-V3.2-SPEC.md](TRAVEL-V3.2-SPEC.md)；体验层修正（鲨猪入场景、可交互小院/火车/目的地/归来）见 [TRAVEL-V4-SPEC.md](TRAVEL-V4-SPEC.md)。不改变本文的「不选城 / 无倒计时 / 无失败」。
> 旧旅行（100 城路线、行囊、失败率、逐日选择、属性）保留为兼容路径，不再作为默认入口。
> 新入口：右键「🍀 旅行」→ `secondLife` 面板。内部字段 `state.secondLife`，接口前缀 `/life/*`。

## 1. 一句话

**它不归你管，但它会回来。** 玩家不是旅行者，也不是调度员，是「家」。

玩家只有三个动词：**留、看、摆**。它只有三个动词：**自己走、带回来、记着**。

## 2. 不做（硬约束）

- 不选城市、不排路线、没有「出发」按钮；`/life/*` 不接受目的地。
- 没有失败、饥饿惩罚、体力门槛、站岗要求；没带吃的也能好好回来。
- 不显示倒计时、归期、剩余时间；也不在途中要求玩家做选择。
- 不因为「饿了 / 没理它 / 工作太累」触发离家；它想走才走。
- 没有每日任务、签到、连签、限时绝版、排行榜。
- 不设「读卡才能收卡 / 领取」门槛。归来物品和记忆自动入库，玩家只是慢慢看。
- 旅行不奖属性点、不刷等级、不以「新城市 +3」奖励新鲜感。旧四属性与旅行解耦。
- AI 只能取用提供的城市/人物/物件/记忆事实来写它自己的口吻；不编新地名、新人名、数字，不写鸡汤，不替玩家做决定。
- 一百城不再是目的地菜单：它是隐藏的世界资料库。地图只展示「它去过的地方」。

## 3. 体验状态

```
在家  →  你留了东西（可选）
      →  它注意到；可能带走（它的选择）
      →  它不在了（没有倒计时）
      →  途中偶尔寄来一张照片/明信片
      →  它回来（可能趁你不在）
      →  你发现包、照片、它带回来的东西、它自己的一点变化
      →  东西被摆进家；旧物与旧地方成为下一次的起因
```

- 首次：玩家留东西后，合理时间内必须能看到它注意到；第一次出行要有可见结果，避免被误判成「坏了」。
- 之后：出行与归期不固定；最长不超过 4 天。它总会回来。
- 实现节奏（2026-12-14 落地值）：首趟在首次排期后 1–2 分钟自己走、在外 20–40 分钟；之后归来休息 45 分钟–3 小时，再出门 6 小时–4 天。途中明信片在行程 35%–55% 处寄到，每趟至多一张。首趟会带走门口能带的食物与至多一件旧物，之后才出现「只挑一件 / 什么都不带」。
- 离线不是收益：不会积累资源或待领取任务。最多一趟未完成，回来后有一段「在家休息」时间。
- 没有「它为了让你愧疚才走」的剧情。它走了，恰恰因为它有自己的好奇心。

## 4. 存档

`state.secondLife`（旧档缺省即默认；所有字段按 `core/second-life.js` 的 `normalizeSecondLife` 清洗）。

最少包含这些实体（具体字段名可由 core 实现确定，但必须能投影出 §5）：

| 实体 | 作用 |
|---|---|
| `status: 'home'|'away'` | 唯一可以改变宠物「在家/不在家」的新权威（旧 `state.travel` 只对自己兼容） |
| `basket[]` | 门口最多 2 件东西；元素由 `key` 标识（`food:<catalogKey>` / `keepsake:<objectId>`） |
| `trip` | 当前这一趟的内部记录：城市、开始/预计归来时刻、拿到的东西、阶段、种子。**对外投影不提供倒计时与归期** |
| `postcards[]` | 途中寄回的明信片；不要求玩家领取 |
| `returns[]` | 已完成的归来故事（含照片、人物、物件、变化、约定、是否看过），按时间倒序 |
| `keepsakes{}` | 它带回来 / 你拥有的小东西；`placed` 表示是否摆出来 |
| `visited{}` | 去过的城市、到访次数、末次时刻；地图只投影它 |
| `friends{}` | 认识的人/猫/鸽子；不是好感度数值，只记录相遇次数与地点 |
| `habits[]` | 它回来后多出的小习惯；用行为与一句话表达，不做数值 |
| `promises[]` | 它自己许下的小约定；没有截止时间，只作未来起因 |
| `stats` | 仅内部诊断：出行次数等；不展示成进度 |

不变量：

- 同一个 `(state, now)` 调用 `tickSecondLife` 必须幂等：不会重复出发、重复结算、重复发物件。
- 纯函数：不改传入对象；时间、种子、库存由调用方传入。
- 旧档/坏值不抛错，最多退化成安全默认。
- 食物只有它真的带走才扣库存；没带走原样留着。
- 小物件可以借给它带走，但不会永久消失——它会回来，最多被用旧/弄湿/贴上标签。

## 5. 对外投影（`/state.secondLife`）

面向 UI 只读投影。所有 URL 都以 `/sharkpig-games` 开头。

```js
{
  exists: true,
  version: 3,
  status: 'home' | 'away',
  away: boolean,
  awaySince: 0,          // away 时有效
  day: 0,                // away 时第几天（1 起），没有归期
  offerings: [           // 可以放到门口的东西（UI 用来做篮子选择）
    { key, kind: 'food'|'keepsake', name, image?, emoji?, inBasket, fromCity? }
  ],
  basket: [              // 当前门口真的放着的（最多 2）
    { key, kind, name, image?, emoji?, fromCity?, at }
  ],
  basketFull: boolean,
  notice: null | { at, text },   // 它注意到了篮子的短反馈，不承诺出发
  awayInfo: null | {
    startedAt, day,
    postcard: null | { id, at, cityId, cityName, image, text, caption }
  },
  latestReturn: null | Return,
  returns: [Return],     // 末尾 20 条，按时间倒序
  unseenReturns: number,
  keepsakes: [           // 已拥有；include placed
    { id, name, image, fromCity, note, placed, firstAt, usedCount }
  ],
  shelf: [ { id, name, image, fromCity, note } ],  // 已摆出来的
  friends: [ { id, name, role, image, placeName, metAt, times } ],
  visited: [ { id, name, country, visits, lastAt, x, y } ],  // 地图用 x/y（0..1）
  habits: [ { id, text } ],
  promises: [ { id, text, cityId?, at } ],
  meta: { trips, firstTime? }
}
```

`Return`：

```js
{
  id, at, cityId, cityName, stage,           // stage 1/2/3+ 到访深度
  seen: boolean,
  title,
  lines: [string, ...],                      // 它的短句，2~3 条
  note: string, noteSource: 'template'|'model', // 明信片背面/便条
  photo: {
    src,                                     // 城市底图：/sharkpig-games/travel/photo/<cityId>.jpg
    alt,
    filter: 'none'|'warm'|'rain'|'dusk'|'faded',
    tilt: number,                            // 轻微歪斜，像它拍的
    caption,
  },
  friend: null | { id, name, role, image, metBefore },
  guest: null | { id, name, role, image, line },
  keepsake: null | { id, name, image, note, fromCity, isNew },
  change: null | { id, text },              // 它自己的一点变化
  promise: null | { id, text },
  voicePending: boolean,                    // 可尝试 /life/voice；失败保持模板
}
```

硬要求：

- **没有** `dest`、`remainingMs`、`dueAt`、`failChance`、`foodNeed`、`stamina`、`attrs`、`progress` 分母。
- `status==='away'` 时 `awayInfo` 不得带目的地，除非 `postcard` 已经寄到（照片会暴露它）。
- `latestReturn` 是真实归来；`seen` 只表示玩家是否打开看过，不代表是否「领取」。
- 归来故事即使从未打开，也已写入 `keepsakes` / `visited` / `returns`。不会丢。

## 6. 内容契约

`core/second-life-content.js` 只放数据与纯选择函数，**不碰 IO，不读时钟**。

必须导出（名称与结构固定，供 engine / view / LLM / 测试共用）：

- `SL_OBJECTS`: `{ [id]: { id, name, image, note, kind } }`
- `SL_FRIENDS`: `{ [id]: { id, name, role, image, cityId?, guest? } }`
- `SL_HABITS`: `[ { id, text } ]`
- `SL_TASTES`: `{ [foodKey]: string }`（例如 `'sweet'` / `'savory'` / `'warm'`）
- `SL_STARTER_CITIES`: 首趟优先的深度城市 id
- `SL_CITY_MOMENTS`: 至少覆盖 12 个深度城市的 3 个 stage；标准城市可走派生模板
- `friendForCity(cityId)`: 返回该城的本地朋友（没有就 null）
- `buildMidMaterial({ cityId, stage, seed })` → `{ text, caption }`
- `buildReturnMaterial({ cityId, stage, seed, takenKeepsakeId })` →：
  ```js
  {
    title, lines: string[], note: string,
    photo: { filter, tilt, caption, friendId?, guestId? },
    objectId,           // 新带回来的物件
    friendId, guestId?, habitId?, promise?,
    usedKeepsakeId?     // 如果它带走了玩家的旧物，这里呼应
  }
  ```
  必须保证返回的 id 在对应表里存在；`usedKeepsakeId` 若给，原样回传。
- 另外提供一个纯函数 `buildCityPhotoFallback(cityId)`? 不必须；照片 URL 由 view 拼。

素材路径约定（`assets/travel/v3/`，由 `GET /life/art/<name>` 提供）：

- 朋友：`friend-<id>.jpg`
- 物件：`object-<id>.jpg`
- 三张场景：`scene-home.jpg` / `scene-away.jpg` / `scene-return.jpg`
- 可选：`photo-<cityId>-b.jpg`（同城第二视角）

固定 id 集合（第一批）：

- 朋友（16）：`grandma`, `tea_owner`, `tram_cat`, `ferry_clerk`, `dock_fisher`, `spice_seller`,
  `market_auntie`, `bookstore_owner`, `lima_fisher`, `beach_vendor`, `barista`, `ferry_captain`,
  `station_cat`, `pigeon`, `little_dog`, `old_traveler`
- 物件（16）：`ticket`, `key`, `pressed_leaf`, `shell`, `button`, `ribbon`, `postcard`,
  `bus_ticket`, `receipt`, `paper_bag`, `chipped_cup`, `toy_cat`, `feather`, `coin`, `map_scrap`, `lunchbox`

## 7. HTTP

所有接口返回后续快照（沿用 `snapshot()` 形状）。测试可带 `x-dsh-games-dev`，但正式用户操作不要求。

- `GET /life/tick`：极轻量，`{ ok, status, away, day, dnd }`。**不提供归期**。
  同时，`/travel/tick` 在旧旅行不在途而新 `secondLife` 在途时，必须返回 V3 的在途形状给桌面浮窗（兼容旧消费者）。
- `POST /life/basket`：`{ action: 'add'|'remove'|'clear', key? }`
  - 最多 2 件；只允许真实可用的食物和已拥有的物件；away 时拒绝写篮子（`reason:'away'`）。
  - 放/拿都不是出发按钮；没有 `leave` 接口。
- `POST /life/see`：`{ id }` → 标记某条归来已看。没有奖励变化（物品早已入库）。
- `POST /life/shelf`：`{ id }` → 摆出/收回一件 keepsake（最多 6 件摆放）。
- `POST /life/voice`：`{ id }` → 仅对已存在的返回调用模型，写 `note` + `noteSource:'model'`；无模型/超时/不合格返回 200 原样快照。每趟最多一次。
- `GET /life/art/<name>.jpg`：只服务 `assets/travel/v3` 下的安全文件名。
- 旧 `/travel/*` 保留，兼容测试；默认 UI 不再调用。

## 8. UI（`lib/client/parts/87-away.js`）

面板入口仍是右键「🍀 旅行」。主组件 `AwayPanel({ st, act, setToast })`。

- 不出现选城、行囊槽、失败率、倒计时、属性、100/100、领取按钮。
- 三个主场景：-home（门口/篮子）、-away（空家/来信）、-return（归来包裹）。
- 首屏始终有一句轻提示：「把想让它带上的东西放在门口。它什么时候走，由它决定。」
- 篮子：最多两格；点击可放/拿。物品图可选；无图回退 emoji。
- away：显示「它不在家」；没有归期；有途中明信片时显示信封，可点开看。
- return：显示「它回来了」与包裹；点击「拆开看看」调用 `/life/see`，展示照片/句子/朋友/物件/变化。
- 记忆：可看所有归来（照片/故事）与它去过的地方（复用 `/travel/photo/...` 与 map-world）。
- 物件架：已带回的物件，可摆出/收回。
- 文件：`lib/client/parts/31-away-css.js`（`PANEL_CSS += ...`）与 `87-away.js`。
- 现有 `80-canteen.js` 的 `which==='travel'` 最后切换为 `AwayPanel`；旧 `TravelGame` 文件保留不删。
- 交互必须有可见反馈且无阻塞；失败/断网时保留上一次状态。

## 9. 验证

- 新增 `test/core/second-life.test.mjs`：纯状态机、幂等、无失败、无倒计时泄露、篮子、库存、故事、到访、物件、坏档清洗。
- 新增 `test/core/second-life-content.test.mjs`：100 城覆盖、id 合法、素材路径可解析（若素材未生成时跳过）。
- 新增 `test/integration/second-life.test.mjs`：接口、快照、无出发/无目的地入口、没有模型时的安全降级。
- 新增 `test/client/away-panel.test.mjs`：源码守卫（文件存在、无「出发/目的地/失败率/倒计时/领取」等禁用文案/调用）。
- `npm test`、`test/client`、`build-client --check` 全绿；至少 3 张真机截图放 `design/second-life/`。
- 提交按任务拆开，不夹带其他 agent 的 `出拳.gif` / `讨厌工作.jpg`。

## 10. 落地位置（2026-12-14）

- 纯状态机与内容：`core/second-life.js`、`core/second-life-content.js`（100 城覆盖、12 深度城 × 3 stage、16 朋友/16 物件）
- 只读投影：`core/second-life-view.js`；宿主桥接：`lib/second-life-host.js`；HTTP：`adapters/dsh/life-routes.js`
- 口吻模型：`adapters/dsh/life-llm.js`（无模型/超时/不合规时回退模板；每趟只试一次）
- 手账 UI：`lib/client/parts/87-away.js` + `31-away-css.js`；入口为 `80-canteen.js` 的「🍀 旅行」
- 素材：`assets/travel/v3/` 35 张；生成脚本 `design/scene/gen-second-life.mjs`
- 真机截图与复现脚本：[`design/second-life/README.md`](../design/second-life/README.md)
- 兼容：旧 `/travel/*` 与旧字段仍在；旧旅行空闲时不再自动发新行程；桌面浮窗经 `/travel/tick` 也能认识 V3 的在途状态。
