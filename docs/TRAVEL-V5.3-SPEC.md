# 旅行 V5.3：旧日旅行（把废弃旧卡用进 V5 旅行循环）

> **已被 V6 取代**：2026-12-16 晚用户决定旧城/旧物/旧友卡整套退役（素材保留）、节奏改为 24–84h 出门 / 24–84h 休息、明信片/手账/三叶草小铺/扭蛋重做。本文保留 V5.3 历史实现；现行契约见 [TRAVEL-V6-SPEC.md](TRAVEL-V6-SPEC.md)。

> 用户反馈：V5.2 的「旧邮册」只是把 V3 旧卡摆成一个死格子页——用户不知道这是什么、能干嘛。
> 2026-12-16 00:16 用户拍板：「都行，总而言之要利用起来……按你说的改造」。
>
> 一句话：**旧卡不是收藏，是它的旧日旅行记忆**：
> 旧城卡 = 它记得的旧地方（会被重游）；旧物卡 = 留在屋里的旧物；旧友卡 = 旧识。
> 不再有独立的「旧邮册」格子页。

## 0. 旧卡从哪来（不要再搞错）

- 原始存档：`state.secondLife.gacha.cards = { 'city:newyork': 1, ... }`（旧 132 卡池的已拥有次数）。
- `/state` 视图：`secondLife.gacha.owned` + `gacha.catalog`（132 项：`kind:city|friend|object`, `name`, `sub`, `line`, `image`）。
- 旧卡 id：`city:<cityId>`（cityId 必须在 `cities.js` 中存在）、`friend:<id>`（在 `SL_FRIENDS`）、`object:<id>`（在 `SL_OBJECTS`）；坏 id 忽略。
- 用户当前：7 张旧城卡（`city:newyork, berlin, budapest, queenstown, reykjavik, perth, asuncion`；reykjavik 次数 2）+ 2 张旧物卡（`object:key, object:postcard`），0 张旧友卡；旧卡数 9。
- **当前用户正在 away（queenstown，旧城卡之一）**：部署/归一化不得改坏在途 trip；旧城种子只补 `visited`，不碰 trip。重载后当前 trip 保持，归来时 visited 自然 +1，旧卡即显示重游 1 次。

## 1. 旧城卡 → 旧日记忆 / 旧地重游（核心）

- **种子（`normalizeSecondLife`）**：旧 owned city cards 若 `visited[cityId]` 不存在 → 写入
  `{ id: cityId, visits: 1, lastAt: 0 }`（“以前去过”）。已有 visited 保留真实值，不覆盖；`lastAt:0` 表示旧日到访，无日期。
  - 幂等；`gacha.cards` 为空/缺省时零变化（旧测试不回归）。
  - 在途 trip 不动；`stats.trips/returns` 不因种子增加。
- **重游优先（`chooseTripCity`）**：新增参数 `oldCityIds`（由 `life.gacha.cards` 的 `city:` 派生）。
  - 首趟 starter、promise 路线语义不变。
  - 进入已有的 **revisit 25% 分支**时（`promiseRouteChance + revisitRouteChance` 以内），若 `oldCityIds` 非空：优先从“旧城且 visits<3”里挑；否则从别的已去过（deepen）里挑。**没有旧城卡时行为与现状完全一致**。不新增概率、不新增“选城”入口、不设每日/倒计时。
  - 不新增重游奖励：归来照常 `tripStamps +10`、三叶草补 3；旧卡不消耗。
- **重游记录**：不新增状态字段。客户端由 `returns`（城市匹配）计算旧卡 `重游 ×N` / 最新一次日期；`visited[cityId].visits` 已由现有归来 +1。
- **旧卡戳**：旧城卡在「旧日明信片」上展示 `旧日` 标；如重游过显示 `重游 ×N`（有日期则附日期）；重游归来的新明信片也标 `旧地重游`。

## 2. 旧友卡 → 旧识 / 重游重逢（最小实现）

- 种子（normalize）：旧 owned friend cards 若 `friends[id]` 不存在 → 补 friends 记录（name/role/image 来自 `friendDefOf`；cityId/placeName 来自定义；`metAt:0,lastMetAt:0,times:1`）；不动现有 friends。
- 重游重逢：返回到某城时，若拥有 `friend:<id>` 且 `friendDefOf(id).cityId === city.id`（本地旧友），把这次 return 的 `friend` 换成该旧友（`mat.friendId` 覆盖）；现有 `friends` 记录 times+1；`metBefore:true`；不新增卡、不发奖励。无旧友卡时行为不变。
- 客户端：旧友卡在邮局显示为「旧识」（`data-v5-old-friend`）；点开看旧友小卡（名字/身份/一句旧话/重逢次数）。当前用户无旧友卡，所以屋子/邮局里不会出现旧友；测试用夹具覆盖。
- 注意：旧友卡只做“本地旧友”（有 cityId）；`guest:true` 的旧友暂不强行触发（下一步再说）。

## 3. 旧物卡 → 旧物进屋

- 不新增状态：旧物卡由 `gacha.owned/catalog` 派生（`object:` 前缀，valid `objectDefOf`）。
- `WorldStage` 接收 `oldObjects: [{id,name,image,line}]`（最多 3 件显示；当前用户 `key` / `postcard` 两件）；在 room 里以可见小物件呈现（如旧钥匙在桌角、旧明信片钉在墙边），按钮 `data-v5-old-object="<id>"`；点击 → 89 打开旧物小卡 overlay（图/名字/旧话/「旧物 · 一直留在屋里」/「旧日」标）；不挡已有热点/猪/日记本。
- 旧物**不出现在旧邮册/明信片页**；也不新增强制携带/数值。重游时可以带上（下一阶段可选）。
- 旧物 id 与 V5 keepsakes 同 id 时不改 keepsakes；旧物只是旧日回忆的展示。

## 4. 删掉「旧邮册」死页；旧城卡变成「旧日明信片」页

- 删除 `TwBook` 的 `oldCards` 格状「旧邮册 · 留在手账里的小卡」页（`data-v5-old-album` 不再有）、旧 title/hint/`oldIndex` 逻辑；不再保留“旧邮册”独立页。
- 旧城卡（有 city 的旧卡）转成 **旧日明信片**对象，加入明信片册（旧日明信片与 V5 新明信片同一本册子里，排在新的后面/旧日后几页；不分池、不另开页签）：
  - 字段：`source:'old'`, `oldCardId`, `cityId`, `cityName`, `title:'旧日 · <cityName>'`, `sentence`/`note` 来自旧卡 `line`（无则用城市事实兜底；不要编造新事实/日期）；`dateText:'旧日'`；插画 `postcard-<cityId>` 缺失回退 city photo；`revisitCount`（来自 returns 同城计数）、`revisitDateText`。
  - 旧日明信片用普通明信片册的 4 张/页 spread 显示；卡面带 `旧日` 标 / `重游 ×N`；点击 → 复用单张明信片 overlay（`source:'old'`），正反面可看；关闭回原册页。
  - `TwPostcard` 对 `source==='old'`：不要显示“在路上”；背面日期显示「旧日」；不出现「展开这趟小记」相关的新手账逻辑（可按普通背面）。
  - `twAllPostcards` 需把旧日明信片加入册子（新明信片在前、旧日在后）；`data-v5-book-total/page` 等随总页数变化；旧的 `data-v5-old-album`/`data-v5-old-card` 移除或不再渲染。
- 旧物/旧友不加入册子；旧物在 room，旧友在 post office。
- 书桌/明信片册入口不变；书册仍可翻页；如无旧城卡则册子无旧日页；旧日页与新页使用同一 spread 布局。
- 册子提示文案可保留“点一张，拿起来看；合上回……”；旧日页内可给一行「旧日 · 它以前去过的地方，重游会盖新戳」类轻提示（不写死数字/不承诺频率）。

## 5. 验收

- 单测：normalize 旧城/旧友种子（幂等、保留真实 visited/friends、不碰 trip/stats）；chooseTripCity 旧城优先（有/无旧卡、promise/first 不变）；旧友重逢；旧城归来后重游计数；旧物不动；无新增奖励（只 +10 既有 tripStamps）。
- 客户端：旧日明信片页出现、旧邮册格子页不存在、旧卡可点开/关闭回原页、重游标；world old objects 出现可点、overlay 可关、不挡热点；旧友（fixture）显示与 overlay；无 BANNED 新词。
- `node --test test/client/*.test.mjs`、`npm test`、`precommit`、`build-client --check`。
- 预览：旧日明信片册页（820×780/856×495）；小屋旧物（旧钥匙/旧明信片）；`old`/`away` 场景；截图存 design/travel-v5。
- 线上 3080：hot reload 后 **用户当前 away 到 Queenstown 的 trip 必须保持**；visited 种子可见（加 7 城；queenstown 在途，不改 trip）；state / stamps / capsules / diary 不变；旧城卡在当前行程归来后自然显示 `重游 ×1`（无需强改）；build 与 repo 一致。

## 6. 边界 / 不做

- 不新增货币/奖励、旧卡不换票、不消耗、不新增抽池；不新增“选城/路线”；不设每日/倒计时。
- 不把旧物卡塞进 V5 keepsakes（避免合并语义）；不修改旧 gacha 数据；旧卡次数原样。
- 不改明信片册的新明信片行为、不回归手账册页/扭蛋/食堂/日记。
- 现不在旧邮册里的其他 123 张旧卡不补发；只利用已拥有的。
