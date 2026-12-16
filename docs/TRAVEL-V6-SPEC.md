# 旅行 V6.0：桌宠节奏 + 旧卡退役 + 明信片册 / 旅行手账 / 三叶草小铺 / 长期扭蛋

> **V7.0（2026-12-17 凌晨）已上线**：五页（明信片册/扭蛋机/寄便当/三叶草小铺/旅行手账）+ 小生灵柜重做；扭蛋池由 40 扩为 **64（旅装季 24，SSR16/SR24/R24）**；`album.atlas` 100 城 + 手账拼贴 `collage` 持久化；100 城新增 AI 第二场景、旅装 8 张、小铺 5 张主视觉；世界层/木牌/邮筒/桌宠退场等修复。V6 的节奏 24–84h、邮票规则、小铺/行囊/手账语义继续有效。现行契约见 [TRAVEL-V7-SPEC.md](TRAVEL-V7-SPEC.md) 与 [TRAVEL-V7-DIRECTION.md](TRAVEL-V7-DIRECTION.md)。

> 用户 2026-12-16 晚拍板：旧城/旧物/旧友卡整套退役（素材保留）；明信片与手账分家，手账是独立特性；三叶草成为真正能花的货币（便当/道具/护身符→影响旅行），食堂寄便当保持不变；抽卡长期稀缺（AI-native 可扩充素材）；明信片一次多张、100 城回来、图鉴不重复；节奏 24–84h 出门 / 24–84h 回家。
>
> V6.0 先落系统与可见闭环；AI 新系列小生灵/100 城新增场景插画/复杂拼贴编辑等为后续增量。

## 1. 节奏（V5.4 草案定稿）

`SL_TIMING`：

- `rhythmVersion = 3`（内部字段 `secondLife.rhythmVersion`；缺省旧档 0 → 第一次 tick 迁移）。
- 出门常规：**24–36h 50% / 36–60h 30% / 60–84h 20%**（期望 43.8h；`maxTripMs=84h`）。
- 回家休息：**24–36h 50% / 36–60h 30% / 60–84h 20%**（期望 43.8h；`restMinMs=24h, restMaxMs=84h`）。
- 首趟探路：**10–15 分钟后出发、在外 20–40 分钟**（唯一例外；之后普通轮次）。首趟归来后按新休息分布。
- 明信片在途 35%–55%、每趟最多一张（不变）；`noticeTtlMs=10m`。
- 迁移（一次性，旧档）：
  - home：`nextEligibleAt = now + (trips===0 ? 10–15m : 休息分布)`；本拍不出门。
  - away：补版本后，若已出门 ≥24h → 本拍直接归来；已出门 <24h → 延到 `startedAt+24h`；已出门 >84h → 同样本拍归来；`dueAt` 夹到 `[startedAt+24h, startedAt+84h]`，`postcardAt` 夹到 due 前。旧行程从 `trip.startedAt` 保留原时长记录（不改历史）。
  - 2026-12-16 23:30 的线上实档：Queenstown 行程 startedAt=2026-12-16 00:17:09，到上线时已出门约 23h（<24h）→ 迁移把归期从原 12-18 08:15 收到 **2026-12-17 00:17:09（满 24h）**；归来后进入 24–84h 休息。不是“立即归”，因为要守“出门至少 24h”。（部署若晚于 12-17 00:17，则首拍已 ≥24h → 立即归来。）
  - 不再按旧规则等 12-18 08:15。
- 不改变 away presence/菜单/食堂寄便当（用户明确只改节奏的那部分保留）。期望长期：平均 43.8h 在家 + 43.8h 在外 = 87.6h 一轮；约 1.92 趟/周；在家 50% / 在外 50%。

## 2. 旧卡整套退役（素材保留）

- 移除 V5.3 旧卡机制：不再从 `gacha.cards` seed `visited`/`friends`；`chooseTripCity` 不再有 `oldCityIds` 优先；不再 old friend 重逢；不再 old-day 明信片 / 屋里旧物 / 邮局旧识 / TwOldMemory。
- 旧数据（`gacha.cards`）原样保留在存档，不删；旧资产文件保留（后续做新明信片场景、旅伴、道具、护身符、手账贴纸）。
- 已有 `visited` 里旧城仍保留（过去确实去过），但不带旧卡特权；旧 `friends` 保留。
- 旧 132 抽池接口历史兼容；V5 扭蛋与旧 gacha 共用 `gacha.stamps` 的钱包不变。

## 3. 明信片册（album）——每趟多张、收录不重复、全 100 城

### 3.1 新状态

```js
secondLife.album = {
  cards: Card[],           // 唯一收录；同一 id 只占一格
  copies: { [id]: n },     // 已收录卡的额外复本数（n>=1）；可贴手账
}
```

`Card = { id, kind: 'city'|'photo'|'companion'|'keepsake', cityId?, cityName?, friendId?, objectId?, title, note, rarity: 'R'|'SR'|'SSR', variant?: 'night'|'photo', at, tripAt }`

- **城市卡** `c:<cityId>`：每趟主卡；`city.deep ? 'SR' : 'R'`；title=return.title；note=return.note；cityId/cityName；`at`。全 100 城都可生成（24 城有原创插画，其余用 `/travel/photo/<cityId>.jpg` 兜底；**不再分旧新城**）。
- **随手拍** `p:<cityId>`：带相机时额外一张；kind='photo'、variant='photo'、R；用城市照片；title=`随手拍 · <城>`；note=return.lines[0] 或城市事实。
- **同行卡** `f:<friendId>`：return 有 friend/guest 时生成；kind='companion'；friendId；title=friend.name；note=friend.role / guest.line；SR；用朋友图。
- **纪念物卡** `o:<objectId>`：return 有 keepsake 时生成；kind='keepsake'；objectId；title=name；note=note；R；用物件图。
- **夜色卡** `c:<cityId>:night`：带提灯时额外一张；variant='night'，title=`夜色 · <城>`，R/SR/SSR 为主卡升一档；用同城图（客户端夜色样式）。
- **护身符**：主城市卡稀有度升一档（R→SR，SR→SSR）；若因此生成 `foil` 变体可用独立 id `c:<cityId>:foil`，或直接升级主卡（先按直接升级）。
- 稀有度与邮票（**首次收录**）：R=+1、SR=+2、SSR=+3 张邮票；复本不再给邮票、不返邮票。新卡总数/邮票增量写入 return 的 `foundCards`/`stampsGained`（内部字段，非必须暴露）。
- 复本：`cards` 不含重复；同 id 再次生成 → `copies[id] += 1`；手账/册子可展示复本数；不产生新图鉴格。
- 现有旧 returns 迁移：把已有 returns 生成对应 album 卡（不重复；不给邮票），旧卡不计；旧 `album` 缺失时触发。不生成旧日卡。
- 旧 `postcards`（途中墙上明信片）保留用于途中显示；不是 album 的重复来源。
- 所有卡都可点击看正/背面；不显示 old；无 old-day。

### 3.2 客户端

- 手账册改名 **「明信片册」**；页签/内容来自 `album.cards`（新），显示「明信片 x/y」「城市图鉴 n/100」；每页 4 张；点卡看正反面；复本标 `×n`。
- 卡片图片：city 卡：`twPostcardSrc(cityId) || cityPhoto`；photo 卡：cityPhoto；companion：friend art；keepsake：object art；night：城市图（夜色样式）。
- 新卡首次可标「新」；展示稀有度小标；不显示旧日/旧邮册/旧邮册页。
- 100 城：所有城市都能生成主卡；不再只有 24 城有脸。

## 4. 旅行手账（独立特性；不写第二本日记）

- **不写长篇文字日记**（那归床边「鲨猪的日记本」）。手账 = **拼贴/实物/线索/回信**：每趟一页。
- 新状态：

```js
secondLife.journal = {
  entries: JournalEntry[],   // 按 at 倒序；每趟最多一页
}
JournalEntry = {
  id: 'j:<tripId>', tripId, at, cityId, cityName, title,
  lines: string[],           // 取 return.lines 前 2 条（不是新写长文）
  note?: string,             // 它的一句短签（≤60）
  clue?: string,             // 一条线索，指向真实机制（便当/相机/提灯/护身符/夜色/随手拍）
  ticket: { code, route },   // 车票票根（如 'KTX-001' / '成都 → 路上'）
  cardIds: string[],         // 本趟获得的明信片 id（可贴）
  copies: string[],          // 本趟复本 id
  userNote?: string,         // 玩家便签（≤60）
  reply?: string,            // 上次便签被它回应（本趟生成时带）
}
```

- 生成：每趟归来由 return/trip 生成一页；`clue` 用确定性池（例如带相机/提灯/护身符的真实提示），不要编不存在的机制；`ticket` 用 trip id 生成；`cardIds` = 本趟新卡；`copies` = 本趟复本。
- 玩家便签/回信：`POST /life/journal-note { entryId, text }` → 存 `userNote`（≤60，空可清除）。下一次归来生成的 entry 带 `reply`（如“你上回写的「…」，我看到了。”）；不改日记。
- 旧 returns 迁移：为旧 returns 生成 journal entries（无 userNote）。
- 客户端：
  - 明信片册旁/内提供「旅行手账」独立入口（书页 tab 或单独 overlay；不混入明信片格）。
  - 每页有票根/日期/城市、短签、线索、本趟卡片缩略、复本、`textarea` 便签 + 保存、上一条回复；可翻页；不显示长日记。
  - 不修改 82 日常日记本；旅行手账与日常日记明确分开。

## 5. 三叶草钱包 + 小铺 + 行囊

### 5.1 状态与产出

```js
secondLife.cloverWallet = number;   // 可花；0..9999
secondLife.clovers = 0..3;          // 庭院待采（保持现状：归来补 3）
secondLife.pack = { bento: id|null, tool: id|null, charm: id|null };
secondLife.trip.pack = { ... }      // 出发时快照，归来时用于生成卡；出发时清空 pack
```

- 三叶草变真货币：`harvestClover` 改为 `clovers-1, cloverWallet+1`（不再 +邮票）；每次归来 `cloverWallet += 6..10`（seed 决定，上限 9999）；庭院仍补到 3。
- 旧 `cloverStamps` 不再给邮票；旧 `clovers` 数据保留；`cloverWallet` 旧档缺省 0（首次可把旧 clovers 保留为庭院株数）。

### 5.2 小铺（`core/second-life-v6.js` 的 `SHOP_ITEMS`）

| id | 槽 | 名称 | 价 | 效果 |
|---|---|---|---:|---|
| `bento_short` | bento | 饭团便当 | 5 | 本趟出门走短档：24–36h 均匀 |
| `bento_long` | bento | 丰盛便当 | 10 | 本趟出门走长档：60–84h 均匀 |
| `camera` | tool | 小相机 | 14 | 本趟额外一张 `p:<cityId>` 随手拍 |
| `lantern` | tool | 小提灯 | 12 | 本趟额外一张 `c:<cityId>:night` 夜色卡（主卡同城） |
| `charm` | charm | 四叶护身符 | 16 | 本趟主城市卡稀有度 +1 档 |

- 买：`POST /life/shop { action:'buy', id }` → 校验 cloverWallet、槽是否空；扣款、`pack[slot]=id`；`cloverWallet` 不足/槽占用/未知 id 返回 ok:false+reason（`no-clover` / `slot-busy` / `bad-item`）。
- 取下：`POST /life/shop { action:'remove', slot }` → 清空槽并**全额退** cloverWallet（不堆积、不亏损）。
- 出发：把 `pack` 复制进 `trip.pack` 并清空；无物品也可出发（默认加权时长）。首趟探路 20–40m 不受便当影响（但道具/护身符仍可为归来的卡生效；便当被消耗无效也可接受，不阻塞）。
- 便当只作用于常规（非首趟）时长；相机/提灯/护身符作用于归来生成。
- `clovers` 采集与商店都在庭院/小铺 UI；**食堂寄便当保持独立、不动**（不要改 /feed、/bento、80-canteen、second-life-host bento 结算）。
- 客户端：新增「三叶草小铺」overlay（入口：庭院 `data-v5-hot="shop"` 或 89 面板按钮；最终由世界/UI 两方对齐）：
  - 显示 cloverWallet、3 个行囊槽（当前物品+取下）、商品列表（价/效果/买下；不足禁用）；
  - 买下→槽位显示；取下退款；栏位满时买下禁用/提示先取下；不出现“寄便当”混淆（新便当叫行粮/旅行便当）。
  - state/view 暴露 `shop`：`{ items: SHOP_ITEMS, pack, wallet: cloverWallet }`。

## 6. 扭蛋：长期稀缺（V6.0：40 只 × 3 阶羁绊；系列扩充后续）

- 汇率/概率/保底/50-50/启程/十连 SR+ 等规则保持不变（`drawCapsules` 的现有概率/保底逻辑）。
- 新增 **3 阶羁绊**（由 `capsules.owned[id]` 份数派生，不改存储形状）：
  - 1 份 = 阶 1「初见」；2–3 份 = 阶 2「熟悉」；≥4 份 = 阶 3「旅伴」。
  - view `capsules.bonds = {id:1|2|3}`、`capsules.bondNames = {...}` 或每只 catalog `bond`；UI 展示当前阶与下一阶所需份数。
- **取消重复返邮票**：抽到重复不再增加 `gacha.stamps`；`pull.results[].dupStamps=0`，新增 `bond`/`copies` 信息；`pull.gained=0`；客户端重复文案改「羁绊 +1」或「已满阶」。
- **取消每趟 +10 邮票**：归来不再 `addGachaStamps(tripStamps)`；邮票唯一来源改为**明信片首次收录**（R+1/SR+2/SSR+3），以及新档 welcome 10（不变）；旧 `GACHA_RULES.tripStamps` 不再发；view rules/tripStamps 设 0 或移除；客户端相关“归来+10”文案改掉。
- 现有 16 邮票、8 只小生灵保留；重复份数已有（如某只 ×2→阶2）按 owned 计。
- 新系列小生灵/旅装（AI-native）与 100 城新增场景图作为后续增量；V6.0 先把 40×3 阶深度、稀缺邮票、封顶复本规则跑通。
- 旧 gacha（132 卡）数据/接口保留，不展示不参与。

## 7. API / 视图摘要

- `secondLifeView` 增：`album`（cards/copies/城市图鉴计数），`journal`（entries），`cloverWallet`，`shop`（items/pack），`capsules.bonds`；`capsules.rules.tripStamps=0`、`cloverStamps=0`；`clovers` 仍 0..3。
- 新 endpoints：`POST /life/shop`（buy/remove），`POST /life/journal-note`；`POST /life/clover` 复用（返 wallet）。
- 既有 `/life/see`、`/life/basket`、`/bento`、`/feed`、`/travel/tick`、presence 行为不变（除 timing 迁移）。

## 8. 验收

- Timing：首趟 10–15m 后 20–40m；later 24–84h 50/30/20；rest 24–84h 50/30/20；旧在途 ≥24h 当拍归来 / <24h 延到 startedAt+24h（当前 23h → 12-17 00:17）；旧 home 重排；幂等；旧档迁移后 home/away 正确；更新后当前用户：最新返回 Queenstown、stamps 不再 +10（仅新卡）、旧卡重游不再有、home 且 nextEligibleAt 在 24–84h。
- 旧卡：全部旧日/旧物/旧识/旧城优先断言移除；旧素材仍在仓库；无旧日 UI；无 V5.3 seed。
- Album：每趟 1（+相机/提灯/护身符/同伴/纪念物）张；100 城都能出主卡；album 唯一 + copies；首次才给邮票；复本不给；旧 returns 迁移无重复无邮票；空/坏档安全。
- Journal：每趟一页；线索真实（相机/提灯/护身符/短/长便当）；便签保存→下一趟 reply；不改日常日记；独立 UI。
- Shop：三叶草钱包/买/槽满/不足/取下退款；离开扣 pack 快照并清空；便当改时长；相机/提灯/护身符改卡；食堂 /bento 与寄便当测试不变。
- Gacha：3 阶羁绊；重复不返邮票；无每趟 +10；概率/保底旧测试；UI 阶/重复文案。
- `npm test`、`node --test test/client/*.test.mjs`、`precommit`/doc-gate、`build-client --check` 全绿；预览图更新（明信片册/手账/小铺/扭蛋羁绊等）；线上 3080 热重载后当前用户安全迁移。

## 9. V6.0 落地结果（2026-12-16 23:50）

- `npm test` **891/891**（core 672 + integration 219；新增 `second-life-v6.test.mjs` 9 条 + `life-v6.test.mjs` 4 条；旧节奏/旧卡/邮票/三叶草测试按 V6 更新）；`node --test test/client/*.test.mjs` **193/193**（travel-world 20 / world-stage 36 / travel-hots 11 / canteen-bento 5 等）；`precommit`/doc-gate 通过；最终 `build-client --check` 32 片段 / 27,730 行 / 1,498,582 B / build `a76e23be…` / fileSha `a72d2a76…`（V6 提交时为 8381559a/0550e121；之后并行 canteen 提交 c622efb/c030fa3 重建含 V6，live hash 与最终仓库一致）。
- 新模块：`core/second-life-v6.js`（小铺/行囊、album 生成与合并、journal 生成/便签/种子）；`core/second-life.js`（SL_TIMING/rhythmVersion 迁移/旧卡退役/归来 album+journal+wallet+stamps/trip.pack/bento 时长）；`core/second-life-capsules.js`（3 阶羁绊、无重复返票）；`core/second-life-view.js`（album/journal/shop/cloverWallet/bonds）；`adapters/dsh/life-routes.js`（`/life/shop`、`/life/journal-note`、`/life/clover` 改钱包）。
- 客户端：`89-travel-world.js` + 新 `89b-travel-v6.js`（TwJournalBook/TwShopBook）——明信片册、旅行手账、小铺/行囊、扭蛋羁绊、钱包、旧卡全撤；`88/33` 撤旧物旧识 + garden 小铺；`80-canteen`/`82-diary` 未改；`design/travel-v5` README 39 张截图全更新（旧 V5.3 `book-old-*`/`old-object*` 7 张已删）。
- 线上 23:50 HMR 后（归期前）：`rhythmVersion=3`；用户仍 away→Queenstown（start 12-16 00:17:09），`dueAt` 已从 12-18 08:15 收到 **12-17 00:17:09**（已出门 23.2h<24h → 补满 24h）；`album` 6 卡（旧 2 returns seed：`c:hobart,f:little_dog,o:feather,c:capetown,f:dock_fisher,o:shell`）/城市图鉴 2/100、`journal` 2 页、`cloverWallet=0`、`clovers=2`、stamps16、capsules 8/10 抽、bonds 已派生、旧 gacha.cards=9（保留但不展示）、shop 5 件；presence/菜单/食堂寄便当不变。
- **12-17 00:17:19 自动归来验证（live）**：`status=home, trip=null`；`latestReturn=queenstown`（未见 seen=false、unseenReturns=1）；stamps **16→19**（新卡 `c:queenstown` R1 + `f:old_traveler` SR2；无 +10）；album **6→8**（`c:queenstown,f:old_traveler` 新增；`o:feather` 为复本 copies1）；journal **2→3**（新页 `j:r-1797351429765-queenstown`：ticket `TKT-CDT2I4`、短签、线索、cardIds、copies）；`cloverWallet=6`、`clovers=3`；raw `nextEligibleAt-now=59.97h`（24–84h 内）；旧 gacha.cards=9、visited=9、diary=6 保留；`build=a72d2a760cd947b0 / 1,498,582 B` 与仓库一致。旧城无重游优先/旧友重逢，presence/菜单/食堂寄便当不变（并行 canteen 后续改动只动 away 入口样式，见 c622efb）。
- 下一增量（不阻塞 V6.0）：AI-native 100 城多场景新插画、新小生灵系列/旅装；旅行手账自由拖拽拼贴；旧素材复用于新内容。
