# Travel V6 · 鲨猪的慢日子（真机截图与预览）

本目录是 V6 体验层重做的真机截图、素材生成脚本/提示词与预览工具。
产品契约见 [docs/TRAVEL-V6-SPEC.md](../../docs/TRAVEL-V6-SPEC.md)；V5/V5.1/V5.2/V5.3 文档与旧截图留在 git 历史。

## 截图（真实宿主状态 + 真实构建 + 真实图集/素材；820×780 与 856×495，面板 500 高）

播放顺序建议：`home-room` → `home-garden` → `post-office` → `away` → `away-postcard` → `parcel-open` → `book` → `book-card` → `book-later` → `journal` → `shop` → `shop-bought` → `cabinet` → `gacha` → `gacha-capsules` → `gacha-open` → `home-night`。

| 文件 | 内容 |
|---|---|
| [home-room.png](home-room.png) | 白天的暖色阁楼：自主鲨猪、糖霜云、月光猫、书架小物；明信片/书桌/书架/门是可点物件。V6：旧物/旧城卡已整套退役，房间不再有旧卡纸片 |
| [home-garden.png](home-garden.png) | 小院（白天）：树/池塘/屋门/三叶草/邮筒 + 新「**三叶草小铺**」小摊；左下三叶草钱包 chip（`三叶草 23`） |
| [garden-night.png](garden-night.png) | 小院夜景（876×550）：天空压深蓝、草地保绿、窗灯更暖、萤火虫；小铺夜间暖灯 |
| [post-office.png](post-office.png) | 小邮局：鸽子邮差、明信片架、扭蛋机、柜台边的鲨猪（旧识照片已撤） |
| [away.png](away.png) | 不在家：屋里没有猪；窗里是「远方的窗」、雨、缓行火车、夜城；明信片钉墙 |
| [away-postcard.png](away-postcard.png) | 途中明信片正面：水彩插画 + 手写题名 + 邮票/邮戳/日期/胶带 |
| [away-postcard-back.png](away-postcard-back.png) | 途中明信片背面：便条、「在路上」小签、日期、邮戳；不再是「展开这趟小记」 |
| [return.png](return.png) | 归来：鲨猪回到小屋，地毯上放着包裹（不弹整页文字） |
| [parcel-open.png](parcel-open.png) | 拆开包裹：一张新明信片（城市图兜底排版）+「这次带回来的」纪念物小票 |
| [parcel-back.png](parcel-back.png) | 翻到背面：便条、几行字、同行朋友/纪念物/一点变化 |
| [parcel-close.png](parcel-close.png) | 修 bug 回归：拆包后真实 `mousedown` 点关闭 → 只合上明信片，旅行面板保持打开 |
| [postcard-close.png](postcard-close.png) | 修 bug 回归：away 墙上明信片翻面后真实 `mousedown` 关闭 → 回 away 小屋，面板不关 |
| [book.png](book.png) | **V6 明信片册**：唯一收录，一页 4 张（主城市卡/同行/纪念物/随手拍/夜色）；卡面有稀有度（R/SR/SSR）、同行/纪念物小标、日期、城名；计数「已收录 7 张 · 城市图鉴 2/100 · 复本 +3」；顶部有「明信片册 / 旅行手账」两个 tab 与「新明信片首次收录得邮票」提示 |
| [book-card.png](book-card.png) | 从册页拿起的单张明信片正反面（`p.albumCard`，`data-v5-pc-source="album"`）；合上回原册页 |
| [book-card-close.png](book-card-close.png) | 关闭单张 → 回明信片册原页，不关面板 |
| [book-later.png](book-later.png) | 明信片册第 2 页（复本 ×1、纪念物、同行；`cityCount` 2/100） |
| [book-short.png](book-short.png) / [book-card-short.png](book-card-short.png) | 856×495 的明信片册 / 单张明信片：一屏完整 |
| [journal.png](journal.png) | **V6 旅行手账（独立特性，和床边日常日记分开）**：每趟一页——票根 `TKT-…`、地点/第几趟、2 行小记、短签、线索、本趟卡片缩略、复本、玩家便签 textarea +「收好这句」；可翻页。不写第二本长日记 |
| [journal-short.png](journal-short.png) | 856×495 的旅行手账：票根/线索/卡片/便签/翻页全在视口内 |
| [shop.png](shop.png) | **三叶草小铺**（入口：garden 小摊 / `data-v5-hot="shop"`）：三叶草钱包、三格行囊（行粮/随身物/护身符）、5 件商品（饭团便当 5 / 丰盛便当 10 / 小提灯 12 / 小相机 14 / 四叶护身符 16）与效果；买下进对应槽，取下全额退；明确说明和食堂寄便当不是一回事 |
| [shop-short.png](shop-short.png) | 856×495 的小铺：钱包/槽/商品/按钮完整 |
| [shop-bought.png](shop-bought.png) | 买下小相机后：行囊槽显示 `📷 小相机`、钱包扣 14、可取下；`data-v5-shop-slot-item="camera"` |
| [cabinet.png](cabinet.png) | 木质小生灵柜：8 SSR / 16 SR / 16 R 三层；V6 每格带 **3 阶羁绊**（初见/熟悉/旅伴）与下一阶所需份数；已拥有彩色、未拥有剪影 |
| [gacha.png](gacha.png) | **真扭蛋机**：一打开就是一台大机器站在木台上；下方木盘两枚实物票币（单抽 1 / 十连 10）、黄铜摇柄、UP 小海报、小纸签规则（V6：新明信片首次收录得邮票；重复升羁绊，不返邮票） |
| [gacha-insert.png](gacha-insert.png) | 投入十枚票币：投币口发光、机上小牌「已投 10 枚」、摇柄亮起；票币盘渐隐 |
| [gacha-capsules.png](gacha-capsules.png) | 摇完出蛋：油墨胶囊排在木托盘里（一颗颗「点开」/「全部打开」）；机器缩到左边 |
| [gacha-open.png](gacha-open.png) | 十颗拧开：SSR 金 / SR 紫 / R 米蓝、NEW、羁绊标签；重复显示「羁绊 +1 · 熟悉（第 2 份）」或「已满阶」；不再显示返邮票 |
| [gacha-short.png](gacha-short.png) / [gacha-open-short.png](gacha-open-short.png) | 856×495 的扭蛋初始页 / 十连结果：机器、票币、摇柄、托盘、按钮、羁绊标签全在视口内 |
| [diary.png](diary.png) | **V5.2 日记归家（保留）**：点床边日记本 → 「鲨猪的日记本」overlay；一页一天、默认昨天、懒生成/翻页/空页；书桌的明信片册与旅行手账是另外两本 |
| [diary-short.png](diary-short.png) | 856×495 的日记本：标题/关闭/纸页/翻页/「记完啦」全在视口内 |
| [canteen-bento-away.png](canteen-bento-away.png) | **V5.2 食堂**（独立 340 面板，560×820）：只有「食堂 / 委托」两页签；出门时隐藏饱食/水分与心情徽章，奶蛙说随机出门台词，委托页「鲨猪不在家，暂无委托」，转盘保留；「菜单」下多一枚「寄便当」 |
| [canteen-bento-open.png](canteen-bento-open.png) | 便当盒（856×780）：3 格 + 背包库存列表；未选时发送禁用、合计 0 |
| [canteen-bento-picked.png](canteen-bento-picked.png) | 装好 3 件（水果玉米 + 酱香饼 + 东方树叶）：合计 饱食 +70 / 水分 +44；每趟一份；点「装好了，交给鸽子」→ `/bento`（不走 `/feed`） |
| [canteen-bento-sent.png](canteen-bento-sent.png) | 已寄出：三格锁住、显示已装食物；「已寄出」不可再寄，一趟一份 |
| [canteen-bento-receipt.png](canteen-bento-receipt.png) | 归来空饭盒回执：城市 + 食物名 + 吃光啦；小纸条不挡按钮（不是货币/收藏） |
| [canteen-bento-short.png](canteen-bento-short.png) | 856×495 短视口下便当盒完整居中（3 件已选）；面板可操作 |
| [home-night.png](home-night.png) | 21 点夜灯：轻量夜色 + 暖灯 + 小生灵；仍在同一间小屋生活（V6 旧物已撤） |

> 预览为静帧禁用了 CSS 入场动画（headless 的 virtual-time 会停在 0%），并固定了本地小时（15/16/18/21）；
> 真实构建不加载这些预览设置，转场/日夜变化照常。

## 复现截图

```powershell
node scripts/build-client.mjs
$env:SPG_SHOT_CLIENT = "$env:TEMP\spg-v6-client.js"
Copy-Item lib/client.js $env:SPG_SHOT_CLIENT -Force
node design/travel-v5/shots.mjs                 # 全部：V6 明信片册/手账/小铺/扭蛋羁绊 + 基础 + diary/bento
node design/travel-v5/shots.mjs --only=book,journal,shop,shop-bought,gacha-open
node design/travel-v5/shots.mjs --only=journal-short,shop-short --size=856,495
# V5.2 食堂便当（未改；shot.html 真实 80-canteen + 当前 build；shot.ps1 支持 -Query）
& ./scripts/shot.ps1 -Panel canteen -Theme rich -W 560 -H 820 -Out design/travel-v5/canteen-bento-picked.png -Query 'secondLife=away&auto=bento-picked'
& ./scripts/shot.ps1 -Panel canteen -Theme rich -W 560 -H 820 -Out design/travel-v5/canteen-bento-receipt.png -Query 'receipt=1'
```

- `shots.mjs` 起临时 `createHost`（临时 DSH home，不碰用户存档），用真实 `core` 预计算扭蛋十连；V6 预览夹具：30 邮票、12 只已拥有小生灵（`cloud`×4=旅伴、`moon_cat`×2=熟悉…）、`cloverWallet=23`、行囊预置小相机+护身符、3 次归来（album 7 卡 / 2 城 / 复本 3）、2+1 篇旅行手账；不写真实档。
- 页面 mock 只回「抽完后的快照 + pull」，不重新掷骰；外部接口/静态资源走真实路由实现。
- V6 截图裁剪/样例由 `shots.mjs` 真实 `lib/client.js` + 真实 88 舞台 + 真实素材生成；`journal/shop` 弹层通过 `data-v5-action="open-journal"` 与 `data-v5-hot="shop"` 自动打开。

## 素材（`assets/travel/v5/`，69 张，12.76 MB）

| 组 | 文件 | 数量 | 说明 |
|---|---|---|---|
| 场景 | `room-v5.jpg`、`post-v5.jpg`（1536×960）；`room-v5-fg.png`、`post-v5-fg.png`（真 RGBA 前景）；`capsule-machine.png`（640×800 RGBA） | 5 | 暖色手绘风；前景层叠在猪前做遮挡；扭蛋机在邮局右侧 |
| 明信片 | `postcard-<cityId>.jpg`（1024×768） | 24 | 12 深度城 + 12 精选城（含霍巴特/突尼斯/开普敦）；每张藏一只小鲨猪；无文字/邮戳/边框；其余 76 城用 `assets/travel/photos/` 城市照片兜底（100 城全可出主卡） |
| 小生灵 | `charm-<id>.png`（512×512 RGBA） | 40 | 8 SSR 小生灵 + 16 SR 小物 + 16 R 贴纸；四角透明、无文字/边框 |

生成可复现：
- 场景/前景/扭蛋机：`gen-v5-art.mjs` + `cutout-v5.py` + `compose-v5.py`；提示词 `prompt-*.txt`；坐标 `coords-v5.md`、`coord-room-v5.jpg`、`coord-post-v5.jpg`。
- 明信片：`gen-postcards.mjs` + `postcards-manifest.mjs` + `shrink-postcards.py`；`postcards.md` 有 24 条 prompt/验收。
- 小生灵：A 组 `gen-charms-a.mjs` + `charms-a.md` + `cutout-charms-a.py` / `optimize-charms-a.py` / `qa-charms-a.py`；B 组 `gen-charms-b.mjs` + `charms-b.md` + `cutout-charms-b.py` / `qa-charms-b.py`；QA 报告 `charms-a-report.json` / `charms-b-report.json`；暗底证据 `charms-b-fringe-dark.png`、`charms-b-contact.png`。
- V6.0 **未新增 AI 插画**：先复用现有 24 张插画 + 100 城照片 + 旧素材（旅伴/纪念物/道具/护手）；AI-native 的 100 城多场景新插画、新系列小生灵/旅装、手账贴纸素材为下一增量批次。

## 验证（2026-12-16，V6.0 收口）

- **V6.0**：`npm test` **891/891**（core 672 + integration 219；含新 `second-life-v6.test.mjs` 9 条：节奏/迁移/100 城卡/bento·相机·提灯·护身符/album 唯一+复本+邮票/journal 便签回信/gacha 羁绊/无 +10 邮票；新 `life-v6.test.mjs` 4 条：/state 新形状、/life/shop、行囊→出发→归来、当前用户场景）；`node --test test/client/*.test.mjs` **193/193**（travel-world 20 条含 album/journal/shop/bonds 全流程；world-stage 36；travel-hots 11；canteen-bento 5 等）。
- `node scripts/build-client.mjs --check`：32 片段、27,730 行、1,498,582 B、build `a76e23be…`、fileSha `a72d2a76…`（含并行 canteen 后续提交 c622efb/c030fa3；线上 hash 一致）。
- **V6 语义**：旧城/旧物/旧友卡整套退役（旧日/旧物/旧识/旧城优先重游/旧友重逢全撤，旧 `gacha.cards` 与素材保留）；所有旧 DOM/旧文案守卫通过。节奏出门/休息 24–84h 同分布 50/30/20（期望 43.8h；约 1.92 趟/周，在家/在外各 50%）；首趟 10–15m 后 20–40m。旧在途 <24h 延到 24h（当前 Queenstown 00:17 出发 → 12-17 00:17 归来）；≥24h 当拍归；旧 home 重排；幂等。
- **album/手账/小铺/扭蛋**：新卡 R1/SR2/SSR3 邮票、复本不给、首次才给；旧 returns seed 不给邮票；不再每趟 +10 邮票；重复不返邮票、3 阶羁绊（1/2–3/4+）；5 件小铺商品（饭团/丰盛便当、小相机、小提灯、四叶护身符）影响时长/随手拍/夜色/主卡稀有度；`cloverWallet` 归来 +6–10、采一株 +1 钱包（不再 +邮票）；食堂 `/bento` 寄便当保持独立。
- **预览**：39 张（`book`/`book-later`/`book-card`/`journal`/`shop`/`shop-bought`/`gacha-open` 等）；旧 V5.3 `book-old-*`/`old-object*` 截图已删（git 历史保留）。`home-garden` 可见 garden 小摊；`home-room` 旧物已消失。
- **遗留（下一增量，非 V6.0 缺陷）**：AI 100 城多场景新插画/新小生灵系列与旅装；旅行手账的自由拼贴编辑（V6.0 已有点击卡片/复本/票根/线索/便签回信，未做拖拽排版）；旧素材复用仅用于新 album 的同伴/纪念物/道具/护身符图；`design/travel-v5` 目录名保留历史。
- V5.2 饭盒/日记、V5.1 手账册/扭蛋等历史验证见 git 历史与本文件旧版；本版未重跑 `test/run.ps1`（会碰真实宿主）与 harness（canteen 未改，client 193 覆盖）；线上部署见最终回复。
