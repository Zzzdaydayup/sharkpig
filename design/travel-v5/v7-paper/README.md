# V7 纸品 · 旅行手账拼贴 / 三叶草小摊 / 小邮筒

> paper-designer 交付：`lib/client/parts/38-paper-v7.js` + `89e-journal-v7.js` + `89f-shop-v7.js` + `89g-mailbox-v7.js` + `test/client/v7-journal-shop.test.mjs`。
> 未改 89 / 89b / 89a / shots / 旧 CSS / 旧测试；文件都在 `tw7-` 命名空间里。

## 组件入口（lead / gacha-ui-lead 已接 `typeof` 兜底）

| 组件 | 文件 | props |
|---|---|---|
| `TwJournalBookV7` | `89e-journal-v7.js` | `journal, pcs, act, initialPage, onClose, onOpenCard(pc,jpage)`（可选 `st/atlas/compact`） |
| `TwShopBookV7` | `89f-shop-v7.js` | `shop, wallet, act, onClose`（可选 `st`） |
| `TwMailboxV7` | `89g-mailbox-v7.js` | `journal, pcs, act, onClose, onSay`（另读 `st.secondLife.status/away/unseenReturns`；`journalData` 兜底） |

接口：
- 手账：`POST /life/journal-collage {entryId,collage}`（520ms 防抖、乐观、失败回滚）；`POST /life/journal-note {entryId,text}`。
- 小铺：`POST /life/shop {action:'buy',id}` / `{action:'remove',slot}`；以后端 `res.shop` 或 `res.secondLife.shop` 为准；失败不改 UI、不扣款。
- 邮筒：只复用 `POST /life/journal-note {entryId:最新entry.id,text}`；**不切 post、不碰邮局接口/扭蛋/领取**。

## 数据锚点

**新锚点（`data-v7-*`）**
- 手账：`data-v7="journal"`, `data-v7-journal`, `data-v7-journal-compact`, `data-v7-journal-save-state`, `data-v7-journal-save-msg`, `data-v7-journal-stage`, `data-v7-journal-entry`, `data-v7-journal-page`, `data-v7-journal-page-no`, `data-v7-journal-hint`, `data-v7-journal-sound`, `data-v7-journal-reset="all"`, `data-v7-piece`(=id), `data-v7-kind`(ticket/card/copy/note/clue/sticker/reply), `data-v7-journal-drag`, `data-v7-journal-sticker`(postmark/leaf/copy), `data-v7-journal-copy`, `data-v7-note-count`, `data-v7-action="journal-prev|journal-next"`。
- 小铺：`data-v7="shop"`, `data-v7-shop`, `data-v7-shop-selected`, `data-v7-shop-busy`, `data-v7-shop-stall`, `data-v7-shop-lots`, `data-v7-shop-lot` + `data-shop-id`, `data-v7-shop-pick`, `data-v7-shop-tag`, `data-v7-shop-bag-btn`, `data-v7-shop-why`(`no-clover|slot-busy|already`), `data-v7-shop-slot`, `data-v7-shop-over`, `data-v7-shop-remove`, `data-v7-shop-jar`, `data-v7-shop-jarwrap`, `data-v7-shop-wallet-num`, `data-v7-shop-say`, `data-v7-shop-sound`, `data-v7-shop-close`, `data-v7-shop-price-piece`, `data-v5-shop-art`。
- 邮筒：`data-v7="mailbox"`, `data-v7-mailbox`, `data-v7-mail-has-entry`, `data-v7-mail-unseen`, `data-v7-mail-away`, `data-v7-mail-letter`, `data-v7-mail-empty`, `data-v7-mail-input`, `data-v7-mail-draft`, `data-v7-mail-send`, `data-v7-mail-msg`, `data-v7-mail-entry`, `data-v7-mail-count`, `data-v7-mail-reply`, `data-v7-mail-recent`, `data-v7-mail-unseen-hint`, `data-v7-mail-close`, `data-v7-mail-sound`。

**兼容旧锚点（`data-v5-*`，尽量保留）**
- 手账：`data-v5-overlay="journal"`, `data-v5-journal-book`, `data-v5-journal-entry/page/total`, `data-v5-journal-city`, `data-v5-journal-ticket`(+`-route`/`-code`), `data-v5-journal-card`, `-card-kind`, `-card-copy`, `data-v5-journal-short`, `data-v5-journal-quote`, `data-v5-journal-line`, `data-v5-journal-clue`, `data-v5-journal-reply`, `data-v5-journal-copy-stamp`, `data-v5-journal-note-piece`, `data-v5-journal-note`, `data-v5-journal-note-entry`, `data-v5-journal-save`, `data-v5-journal-status`, `data-v5-journal-page-indicator`, `data-v5-journal-empty`, `data-v5-action="journal-save|journal-reset|journal-prev|journal-next|close"`。
- 小铺：`data-v5-overlay="shop"`, `data-v5-shop-book`, `data-v5-shop-wallet`, `data-v5-shop-wallet-chip`, `data-v5-shop-pack`, `data-v5-shop-slot`(+`-item`, `-ref`), `data-v5-shop-item`, `data-v5-shop-price`, `data-v5-shop-buy`, `data-v5-shop-remove`, `data-v5-shop-note`, `data-v5-shop-empty`, `data-v5-shop-desc`, `data-v5-action="shop-buy|shop-remove|close"`。
- 邮筒：`data-v5-overlay="mailbox"`, `data-v5-action="close"`, `data-v5-action="mail-send"`。**不出现 `data-v5-hot` / 不调用 switchScene。**

## 交互要点

### 手账（89e）
- 5 类纸片全部 pointer 可拖：`>6px` 才进入拖动（不误触开卡）、跟手、`is-dragging` 抬层/阴影、按纸片实测尺寸夹在页内、松手抬到最上层并 520ms 防抖保存。
- 键盘：纸片 `tabIndex=0`；方向键 ±8（Shift ±24）；`Delete/Backspace` 单张复位到自动槽位；`重摆` 全页复位；卡片 `Enter/Space` 开正反面；`←/→` 翻页（文本框内不翻）；`Esc` 合上（在 root 上 stopPropagation，不连带关旅行面板）。
- 打开即聚焦 overlay 根；自动拼贴两套槽位（tall/compact，由窗口高度 ≤560 切换）；有 `entry.collage` 时优先用存过的坐标（去重、缺件用自动槽补齐、未知 kind 丢弃、≤16 件）。
- 便签：≤60 字，`压好这句→收好这句 / 已压好` 印；字数仅聚焦或 ≥50 字显示；空文本=清除；失败保留草稿。
- 线索=牛皮纸撕条+红章；回信=FangSong 蓝灰信纸+红夹子+红线连到便签；复本=主卡右上角叠印「复本 ×n」+ 其余卡相纸角小印；旧卡不出现。
- 保存失败：纸片回滚到上次确认位置 + 页角短句（如「存档只读，纸片退回原位。」）。
- 小屏：`@media (max-height:560px)` 紧凑槽位；首屏绝无整页滚动/裁切。

### 小铺（89f）
- 两层木架：上层 `bento_short / bento_long / charm`（格子布 + 红绒垫），下层 `lantern / camera`（挂绳）；5 件真图 `assets/travel/v7/shop-<id>.png`（缺图回退，不再用 emoji 为主视觉）；撕裂纸边水彩 + 木价签 + 名字纸条；`雨后开张` 小木签 + 灯 + 招牌 + 玻璃三叶草罐 + 旧行囊三布袋。
- 常态只有图+名+价；选中才弹吊牌（1 行效果 + 价格 + 「装进行囊」）；上排吊牌悬在物品上方，下排（提灯/相机）吊牌挂侧边，不压上排价签；`data-v5-shop-buy` 在 blocked 时 `disabled` 且写明「还差 N 株 / 这格已经装着了 / 已经在行囊里了」。
- 点/拖：点商品→吊牌→装进行囊；或把商品拖到对应袋口（袋口金边高亮）；点已装袋口 = 取下（全额退）。成功：三叶草飞（6 枚，CSS 弧线）+ 罐数字滚动（rAF + 520ms 兜底，无 rAF/red-motion 直接目标值）+ 入袋弹跳 + 气泡；取下反向。失败：不改钱包/槽、不误报已装、场景短气泡；`busy` 防重复。
- 空钱包：空罐 + 点罐提示；空摊：空木台小纸条；`Esc` 先收吊牌再关小铺；`/bento` 绝不碰。
- reduced-motion：关飞行动画与过渡，状态仍直接正确；音效共享 `tw7-sound` 可静音。

### 小邮筒（89g）
- 读 `st.secondLife.status`（无则按 home）：away→「TO·正在路上的它 / 给正在路上的它 / 投进邮筒 / 已投递 / 等它回来会读到」；home→「TO·下一次出门的它 / 给下一次上路的它 / 收进手账 / 记下了 / 下次出门它会读到」。
- 最新手账页（`entries[0]`）的 `userNote` 预填并回写 `/life/journal-note`；空文本=取下便签；无手账页→空信纸（无 textarea / 无发送 / 不发请求）。
- 显示「它上次回你」（最新 entry.reply，或最近一条 reply）与「最近便签」；`unseenReturns` 只在 home 且 >0 时作**不可点**纯信息「屋里还留着 n 个邮包」，away 隐藏。
- 成功：`已投递`/`记下了` 章 + 短句；发送后按钮 disabled（`已寄出`/`已收好`），改字才恢复；失败保留草稿；`Esc` 关信箱回院子；`Ctrl+Enter` 投递。
- 打开即聚焦 overlay 根，Esc 在本层 `stopPropagation`（不把旅行面板一起关掉）。

## 测试

```powershell
node --test test/client/v7-journal-shop.test.mjs        # 13 tests，全绿
node --test test/client/*.test.mjs                      # 264 tests，pass 264 / fail 0
```

覆盖：89 接线源码守卫（postbox→mailbox / gate→post、锚点、旧 alert 文案清退、tw7 前缀）、自动拼贴确定性与合并、手账渲染/长短文案/空态、便签保存+失败、键盘挪纸→防抖存/失败回滚/重开读回/Delete/重摆、真实 pointer 拖拽（>6px 不误触开卡、边界、抬层、保存 body）、翻页 flush/草稿不串页、小铺 5 图/常态无效果/选中吊牌/买/装袋/取下/退全款、余额不足/槽满/失败回滚/空钱包、邮筒 away/home/空/发送/失败/Ctrl+Enter/unseen、集成契约（无切场景、collage 与 note 互不覆盖）。

## 预览器与截图

- `preview.mjs`：**独立组件 harness**（只加载 38/89e/89f/89g + mock act；`--only=journal,shop,...`；`--dump=<scene>` 出布局 JSON）。产物 `journal*.png / shop*.png / mailbox*.png`（26 张，含 `journal-real*` 真实长度文案、`shop-*` 全状态、`mailbox-home*` / `mailbox-sent*`）。
- `integration.mjs`：**真实 89 集成**（shifts 的私有副本；真实 build 的 `lib/client.js` + 真 WorldStage + 真 portal + 真宿主写盘；只写本目录）。产物 `v7-*.png`：
  - `v7-mailbox-home(-short)`（home 文案 + 屋里邮包）、`v7-mailbox-away(-short)`（away 文案）、`v7-mailbox-empty`、`v7-mailbox-sent-inline`（记下了章 + 已收好 + 最近便签）、`v7-mailbox-sent-reopen`（**写一句 → 真 POST → 真实 mousedown 关闭 → 再点邮筒 → 文字仍在**）、`v7-mailbox-esc`（**Esc 只关信箱，回院子，旅行面板仍在**）。
  - `v7-shop-empty(-short)` → `v7-shop-selected` → `v7-shop-bought(-short)`（钱包 23→18、行粮袋出现饭团便当+取出、已取走）→ `v7-shop-remove`（退回 5、钱包回 23）→ `v7-shop-full`（同槽第二件：吊牌+这格已经装着了+气泡）→ `v7-shop-poor`（差 5 株）。
- `boxes.mjs`：把 `preview.mjs --dump` 的 JSON 读成纸片边界表（查重叠用，非产品代码）。

## 已知缺口 / 交给别人

1. **独立桌面手账入口**：`89` / `88` 当前只有册内 `onOpenJournal → journal overlay` 与 `initialPage / closeJournal`，没有独立桌面 hotspot（我未改 89/88；属 gacha-ui-lead/album-designer/lead 接线）。
2. **shots.mjs 正式场景**：`shop.png` 与 `shop-bought.png` 同字节是 `shots` 的 `withV5()` 预置 `pack:{tool:'camera',charm:'charm'}` 所致（非组件问题）；要拍「空袋→选中→买→取」需用空包 fixture（可照 `integration.mjs` 的 `shopEmpty/shopPoor` 复制）。`shots` 页面还 mock 了 `/life/*`；我的集成副本只把三条真实写接口代理到宿主。
3. **飞行中帧**：`shots`/无头 virtual-time 下动画会被冻结/禁用，三叶草飞行的中间帧截不到（代码与真实浏览器可用；集成图抓的是「落地后 / 气泡 / 已取走」与失败态）。`shop-flying.png` 是独立 preview 在 1070ms 的尝试帧，rAF 不推进时数字滚动要 520ms 兜底。
4. `v7-mailbox-*` 截图是**集成副本**（非 lead 的 `shots.mjs`）；如果 lead 要正式 `design/travel-v5/mailbox*.png`，把 `integration.mjs` 里 5 个 `v7-*` 场景/夹具/token 搬进 `shots.mjs` 即可（或直接引用本目录 `v7-*.png`）。
5. 手账 clue/reply 极端长度（clue >3 行、reply >75 字）会自动换行变高，可能压到邻片（auto 槽位按常见长度 50/30/25/75 预留）；可拖开或复位。`entry.collage` 不记录被删纸片（本轮无删除，只有复位）。
