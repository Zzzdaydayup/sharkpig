# 旅行 V5.2：日记归家 + 寄便当（2026-12-15 晚，用户已拍板）

> 一句话：**食堂管吃，旅行管走，家管过日子；日记只有一本。**
> 本文是落地契约。设计讨论见 CHANGELOG §「旅行 V5.2」；用户确认：
> ①日记搬到 V5 家、食堂只留「食堂 / 委托」；②饿/渴/昏倒日记保留，但低权重；
> ③食堂保持独立面板，不并入 V5；④出门时把「喂」改成「寄便当」，3 件/趟，无货币奖励，
> 回来有饱食加成 + 空饭盒回执。
>
> **后续：V5.3→V6.0**：旧卡在 V6 整套退役（旧日/旧物/旧识全撤，素材保留）；现行旅行契约见 [TRAVEL-V6-SPEC.md](TRAVEL-V6-SPEC.md)。V5.2 的食堂寄便当保留独立，不动。本文保留 V5.2 契约。

## 1. 所有权（不再变）

| 层 | 独占 | 不做 |
|---|---|---|
| 食堂（独立面板，340 宽不变） | 吃、食材、饱食/口渴、饭票、转盘、委托、奶蛙、吃饭动画 | 不写日记（`日记`页签移除）；不是第二个家 |
| V5 家（旅行面板） | 小屋/院子/邮局、明信片册、明信片、纪念物、小生灵、**唯一日记本** | 不喂食、不显示饱食数值 |
| 旅行 | 自主出门、途中明信片、归来包裹、纪念物、扭蛋 | 不带食物、不写日记；明信片不是日记 |
| 日记 | 一天一篇；食堂/专注/委托 + V5 在家事实 + 旅行/便当事实；9 种风格不变 | 不改旧条目；不做“每天必须写” |

## 2. 日记归家

- `80-canteen.js`：`spg-tabs` 只剩 **食堂 / 委托**；`canteenTab==='diary'` 视作 `scene`；不再渲染 `DiaryPage`。`80-canteen` / 32 CSS 里旧 diary 样式可留（V5 复用 `DiaryPage`）。
- `88-world-stage.js`：room 新增 hotspot **`diary`**（床边/床头柜上的日记本，位置由 world-smith 定；要有可见的笔记本小道具，不只隐形热区）。
- `89-travel-world.js`：点 `diary` → 打开 **日记本 overlay**（在旅行面板内，不走 portal 到 body；用 `.tw-veil`）；ESC/点遮罩/关闭按钮可关；不关闭旅行面板。
  - 内容复用 `82-diary.js` 的 **`DiaryPage`**（`h(DiaryPage,{st})`；已有 `fetch('/diary/compose')`、懒生成、翻页、空页贴纸）。外壳由 89 加：标题「鲨猪的日记本」+ 关闭；V5 里不要 🐷 emoji 大字，保持慢日子纸本风。
  - 默认页仍是**前一日**；左右可翻到有事实的最早一天；旧 5 篇原样。
  - 日记本与明信片册是两个不同的本子：书桌→明信片册；床边→日记本。
- 委托奖励「记进日记」仍有效（写入这本）。

### 2.1 旧 5 篇与生成

- `state.diary` 存储、`/diary/compose`、幂等、AI 主编 + 模板降级、9 风格、`none` 空页全部不改。
- 现有 `state.diary.entries` 不改写；只改变后续生成的 facts / prompt / 权重。

### 2.2 饿/渴/昏倒：保留，低频

用户明确：**没出去玩时，主人一直没喂，是可以写饿/渴/碗空的；只是比重不用太多。**

- 事实不删：`feeds`、`feedNames`、`satietyMin/Max`、`thirstMin`、`faintTimes` 继续从 `state.days[day].pig` 进 facts。
- 两道闸（在 `core/diary.js` 的 facts/compose 层实现，不靠 AI 自觉）：
  1. **当天不是旅行日**（`secondLife` 的 return/postcard/bento 日期、或当前 away 覆盖该日）→ 不提交饥饿类事实（它在外面会自己吃/便当）。
  2. **此前 5 篇内已有饥饿篇** → 当天不提交饥饿类事实（`satietyMin/thirstMin/faintTimes`；可留 `satietyMax`/`feeds` 供“吃了什么”）。这样最多约 1/5、不连续。
- 只有低事实才触发：仍按现有模板 `satietyMin < 35`、`thirstMin` 低、`faintTimes > 0`；正常吃饱不写饿。
- 语气：沿用 V4.4「吃货/吐槽/自嘲」；**禁止**“你不管我/抛弃我/好可怜”这类道德绑架；示例：
  - “碗底又照出我的脸了。你忙你的，我先把这页纸啃出一个角，假装是饼干。”
- 新生成的饥饿日记可在 entry 带 `hunger:true`；旧条目无此字段时用文本关键词（饿/渴/晕/碗空/碗底/前胸贴后背/塞牙缝/啃不动/开饭）识别，用于 5 篇窗口。
- 去旅行/便当 days：不写“在家饿着”；可以写当地吃了什么、收到便当。

### 2.3 在家 / 旅行事实（供日记）

`collectFacts(state, day)` 新增（缺省不补 0，保持 undefined 语义）：

- **在家事实**（`homeLife`）：
  - `homeAtHome` boolean：该日不是旅行日（见 2.2）。
  - `homeCharms`: 已拥有小生灵里 SSR/SR 的名字（最多 2 个，文本）；`homeClovers`: 0..3（当前三叶草；仅作家里细节，不要求数值入文）。
  - 这些是“家里现在有什么”，不是“当日采了几次”；AI/模板只在适合时使用。
  - “窗边看云 / 地毯打盹 / 院子转一圈”这类是它自己的口吻，可通过 `self`/`dream` 自由写（DIARY-DESIGN：关于“我”的句子可以自由）；不额外埋点点击流水。
- **旅行**（`travel`）：
  - `travelCity` / `travelTitle` / `travelKeepsake` / `travelFriend`（当天 return 的事实；没有就 undefined）。
  - `travelPostcard`: 当天有明信片到达的 cityName（可选）。
  - `bentoFood`: 当天寄出或收到便当里的食物名（用 `canteen.bentoReceipt`/`bento` 的 keys 对 `CATALOG`）；`bentoReturned` boolean。
  - `travelDay` boolean（当天有 return/postcard/bento/away 起始）。
- 新增少量模板/提示词段落：在家窗边/院子/小生灵 + 当日回来了/寄了便当。不要写成旅行报告；明信片正文不复制进日记。
- AI prompt（`diary-llm.js`）要列出新 facts；饥饿类事实要提示低频/吐槽/不控诉；`validateDiaryDraft` 不因新 facts 误杀；数字（如果有）仍须来自 facts。

## 3. 寄便当（出门时）

### 3.1 状态（`state.canteen`）

```jsonc
// 在途（已寄，未回）：null 或
"bento": {
  "tripId": "number-string",   // 当前 secondLife.trip.startedAt / awaySince 的字符串
  "keys": ["snack.corn", "drink.tea", "snack.jelly"], // 1..3 件
  "sentAt": 179...,
  "gains": { "food": 60, "drink": 28 } // 3 件 feedGain 全额相加（未封顶前）
},
// 上一次回来：null 或
"bentoReceipt": {
  "tripId": "...", "keys": [...], "foodNames": ["水果玉米","..."],
  "sentAt": ..., "returnedAt": ..., "gains": {...},
  "applied": { "food": 42, "drink": 28, "floorFood": 21.6, "floorDrink": 22.6 }, // 实际结算（示例）
  "cityId": "hobart", "cityName": "霍巴特",
  "state": "returned"
}
```

- 常量：`BENTO_MAX_ITEMS=3`；`BENTO_RETURN_FLOOR=50`；每趟 1 份；1..3 件，不重复限制（同 key 可多件，按库存）。
- **无额外奖励**：不加 `gacha.stamps`、饭票、食材、扭蛋币、好感/图鉴；不触发喂食 quest/feedCounts（`questEvent('feed')` 不调用）。只有饱食/口渴结算 + 回执 + 日记。

### 3.2 路由

- `POST /bento`（`adapters/dsh/routes.js`；`act('/bento', {keys})`）：
  - 必须 `secondLife.status === 'away'`（且 `trip` 存在）；否则 `{ok:false, reason:'not-away'}`。
  - `keys` 数组 1..3；全部在 `CATALOG`；按库存计数；不足 → `out-of-stock`；格式错 → `bad-bento`。
  - 已有一份在途（`canteen.bento` 匹配当前 tripId）→ `{ok:false, reason:'already-sent'}`。
  - 扣库存；写 `canteen.bento`（gains 由 `feedGain` 逐项相加）；`persist()`；返回 `{...snapshot(), ok:true, bento: ...}`；**不驱动宠物动画、不扣饭票、不发邮票**。
- `POST /feed`：当 `secondLife.status === 'away'`（或 legacy travel away）→ 立即 `{ok:false, reason:'away'}`，**不扣库存、不改数值、不播动画**。在家行为完全不变。
- 饭票/转盘/委托/食物图鉴/食堂独立面板不变。

### 3.3 归来结算（`lib/second-life-host.js`）

- 在 `tickSecondLifeHost` 里，调用 `tickSecondLife` 前记 `wasAway = state.secondLife.status === 'away'`；tick 后 `home` 且 `wasAway` → 调 `core/canteen.js` 的 `settleBentoReturn`（或等价纯函数）：
  - **无便当**：`satiety = max(satiety, 50)`、`thirst = max(thirst, 50)`（路上自己吃过了）；`lastDecayAt = now`；`bento=null`。
  - **有便当**：先保底 50，再加 3 件 `bento.gains`（`food`→satiety、`drink`→thirst，夹到 100）；写 `bentoReceipt`（cityName 取自刚返回的 return / trip；`foodNames`）、清 `bento`；`lastDecayAt=now`。
  - 旧 `secondLife.basket` 语义退役：V5 UI 不展示；不再新增；旧 data 保留/清空均可。
- `scheduler.js` 已有 `awayNow` 暂停 `decayCanteen` 的逻辑（`secondLife.status==='away'`），**保留**；只补“归来保底 50 + 便当”。
- 不要在 `snapshot()` 另造视图；`canteen` 是 spread，`bento/bentoReceipt` 自动可见。`secondLifeView` 不含这些字段也不影响。

### 3.4 食堂客户端（`80-canteen.js`）

- 当 `st.secondLife && st.secondLife.status === 'away'`：
  - 食堂 main 场景仍显示；**不能走 `/feed`**。away 时只在「菜单」正下方多一枚小按钮「寄便当」（复用 `.spg-allbtn` 样式，`.spg-tiffin-entry` 定在 `top:130px`；`data-v5-bento-open` / `data-v5-bento-away`）；不再显示会挡住场景的整条横幅。不在旅行时不渲染这枚按钮（`secondLife.status==='away'` 是唯一条件）。
  - away 展示（2026-12-17 用户拍板）：顶部**隐藏**饱食/水分两条状态条与全局 mood 徽章（仅隐藏，不改存档值，归来照常显示）；奶蛙气泡改用 `CANTEEN_AWAY_SAY` 随机出门台词（8 条，`Math.random`，页面加载时 `useState` 抽一次、轮询不换句；`data-v5-chef-away="1"`，不可点、不选食材）；委托页只显示「鲨猪不在家，暂无委托」（`data-v5-quests-away="1"`，隐藏列表/角标/条数）；**饭点转盘保留**（可继续转、囤食材）；`awayNow` 统一在 50-panels-core 派生，出门切换清理选中/投放/临时对话，轮盘不关。
  - 提供 **便当打包 UI**（可复用食物列表/详情）：3 格便当盒；从库存选 1..3 件（可加减），显示合计 `饱食 +X / 水分 +Y`；按钮「装好了，交给鸽子」→ `act('/bento',{keys})`；成功后显示「已寄出」+ 已装食物；每趟已寄后按钮不可再寄；不做倒计时。
  - 不显示“再来一份/奖励”诱导；文案强调“它在外面会自己吃；寄便当是加餐/心意”。
  - 若 `st.canteen.bentoReceipt` 存在：在食堂展示一张小 **「空饭盒回执」**（城市 + 食物名 + “吃光啦”），不占收藏图鉴/不换钱；可在主场景或底部小纸条展示，不能挡按钮。
  - 空/失败态：未选任何食材→按钮禁用；库存不足→提示；`away`/`already-sent`→提示。
  - 数据属性（供测试/预览）：`data-v5-bento-open`（打开便当盒）、`data-v5-bento-slot`（0..2 槽）、`data-v5-bento-item`（add/remove 用 `data-key`）、`data-v5-bento-send`、`data-v5-bento-away`、`data-v5-bento-receipt`、`data-v5-bento-empty`（无库存）。
- 在家状态：完全照旧（一口一口喂、转盘、放桌上、换装等）；只删日记 tab。
- 856×495 & 820×780 两尺寸都要检查便当盒/回执不裁切、可操作（travel-v5 的规格；canteen 自身仍 340 宽独立面板）。

## 4. 验证清单

- `node --test test/client/*.test.mjs`（现有 165+；新增/更新 diary hotspot、V5 日记 overlay、canteen 两页签、bento UI 守卫）。
- `node --test test/core/*.test.mjs test/integration/*.test.mjs`（含新增 bento/diary 权重/路由/归来结算）。
- `npm test` 全绿；`scripts/doc-gate.ps1`、`scripts/precommit.ps1`（含 atlas-gate）通过。
- 真机预览（`design/travel-v5/shots.mjs` 扩展）：V5 家日记本、日记 overlay、在家 tab（2 枚）、出门便当、已寄出、空饭盒回执；856×495 短视口。截图存 `design/travel-v5/`。
- 线上 3080：build hash 与 repo 一致；用户状态不变（home、stamps=21、霍巴特已看、旧 9 卡、capsules 0、clovers=3）；不重启宿主（纯客户端+热载后端？路由改动可能需要重启——需确认；若需重启，遵守不杀宿主/用现有机制）。
- 旧 5 篇日记不丢；老存档 `canteen` 无 `bento` 字段时安全。

## 5. 文件所有权（本轮到人）

- **core-smith**：`core/canteen.js`、`core/diary.js`、`adapters/dsh/diary-llm.js`、`adapters/dsh/routes.js`、`lib/second-life-host.js`、`adapters/dsh/scheduler.js`（如需）、相关 `test/core`/`test/integration`（新建 `test/core/bento.test.mjs` 等）。
- **panel-maker**：`lib/client/parts/80-canteen.js`、`82-diary.js`（仅如复用需要）、`89-travel-world.js`、新建 `89a-travel-diary.js`、`34-travel-css.js`/`35-*.js`、`test/client/travel-world.test.mjs`（及新 client 测试）；**不要**改 `88`/`33` 的 hotspot 定义（world-smith 负责），如需其 props 先约定。
- **world-smith**：`88-world-stage.js`、`33-world-stage-css.js`：room `diary` hotspot + 可见笔记本小道具；更新 `test/client/travel-hots.test.mjs`/`world-stage.test.mjs` 的 hotspot 断言。
- **lead**：契约/文档、整合、preview/screenshots、build、live 验证、commit。
- **test/harness/test.js**：先由 lead/QA 在功能稳定后更新；不阻塞前三条。

## 6. 落地结果（2026-12-15 23:5x）

- **实现落盘**：后端 `core/canteen.js`（`bentoGain` / `validateBento` / `makeBento` / `settleBentoReturn`，`BENTO_MAX_ITEMS=3`、`BENTO_RETURN_FLOOR=50`）、`core/diary.js`（饥饿两道闸 + `homeLife`/`travel`/`bento` facts + 新模板）、`adapters/dsh/diary-llm.js`（新事实 + 低频/不控诉口径）、`adapters/dsh/routes.js`（`POST /bento`；`/feed` away 拒绝）、`lib/second-life-host.js`（away→home 结算，同一次 persist）；客户端 `80-canteen.js`（两页签 + away 守卫 + CanteenBento 挂载）、`89-travel-world.js`（diary handler）、`89a-travel-diary.js`（TwDiaryBook / CanteenBento）、`35-travel-diary-css.js`、`88`/`33`（床边日记本 hotspot + 可点小道具）、`34`（补齐漏掉的 media 大括号）、`82`（仅去掉 🐷/🐟 图标文案）；`design/travel-v5/shots.mjs` 加 diary 夹具与场景；`scripts/shot.ps1` 加 `-Query`、`shot.html` 加 away/sent/receipt/bento 预览夹具；harness 由 QA 更新。
- **测试**：`npm test` **868/868**；`node --test test/client/*.test.mjs` **175/175**；`test/harness/test.js` 本地 file:// 无头 Chrome **183/183**（旧 184 中 170 条原样保留；旧 13 条食堂日记页签移除，新增两页签/无日记守卫/便当 9 条）；`doc-gate`、`precommit`（含 atlas 386 条）通过。
- **构建**：30 片段、25,082 行、1,347,037 B、`build 37ba231f…`、fileSha `cbeb2b91…`；`build-client --check` 绿。
- **在线（3080）**：通过 `plugin_manager set_plugin(include:dsh-pet-games, enabled:true)`（no-op）触发 HMR 重新组合**热重载后端**，未重启宿主；`POST /bento {keys:[]}` 探针已返回 `{ok:false, reason:'not-away'}`（新路由在线，旧路由 404 已消失）；`/state.debug.build.client.hash = cbeb2b917e8259f1` 与仓库 `lib/client.js` 前 16 位、bytes 1,347,037 一致；用户档保持 home、stamps=21、旧 9 卡、capsules 0、clovers=3、diary 5 篇不变（热重载前备份在 `%TEMP%/sharkpig-games.pre-v52-*.json`）。
- **截图**：新增 8 张 `diary.png` / `diary-short.png`（820×780 / 856×495，真实 createHost + 真实 build + 真实 88 舞台）与 `canteen-bento-away/open/picked/sent/receipt/short.png`（真实 80-canteen 340 面板 + 当前 build；`shot.html` 桩；不是用户线上真实存档）；README 共 34 张（另 2 张 charms-b 对比）。
- **已知取舍**：① 便当盒盖在食堂上方，away 时遮住「菜单」按钮与发饭票小牌（两页签/库存/回执/装盒都可用；如要保留菜单入口可下一步把 banner 收进 action 行）；② 空饭盒回执放在灶台/围裙前（`top:210px`），不盖食材格、不挡点击；③ 没有实现可选的「首次鸽邮便当邮戳」——按用户确认的「无额外货币/随机奖励」只保留饱和加成 + 回执 + 日记；④ homeLife 的窗边/打盹等用「它自己的口吻」与现有 V5 状态/小生灵/三叶草事实，未新增点击流水埋点；⑤ 旧日记条目不改，新 hunger 标记仅新条目带；旧条目靠关键词窗口识别。
- **验证缺口 / 后续**：`test/run.ps1` 未整体跑（会碰真实宿主/API；harness 已单独本地跑通）；真实用户「出门→寄便当→回来」需要等它下一次离家或在 staging/临时宿主实测（集成测试已用真路由 → 档 → 调度覆盖）；线上 3080 目前 home，无法不打扰地演示完整一趟。新后端已热载，新客户端需**刷新页面**。
