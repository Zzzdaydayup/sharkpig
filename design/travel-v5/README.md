# Travel V5 · 鲨猪的慢日子（真机截图与预览）

本目录是 V5 体验层重构的真机截图、素材生成脚本/提示词与预览工具。
产品契约与这次重构的来龙去脉见 [docs/TRAVEL-V5-SPEC.md](../../docs/TRAVEL-V5-SPEC.md)；旧 V3/V4 文档保留为历史。

## 截图（真实宿主状态 + 真实构建 + 真实图集/素材；820×780 与 856×495，面板 500 高）

播放顺序建议：`home-room` → `home-garden` → `post-office` → `away` → `away-postcard` → `parcel-open` → `parcel-back` → `book` → `book-card` → `book-later` → `book-old-end` → `old-object` → `cabinet` → `gacha` → `gacha-insert` → `gacha-capsules` → `gacha-open` → `gacha-short` → `home-night`。

| 文件 | 内容 |
|---|---|
| [home-room.png](home-room.png) | 白天的暖色阁楼：自主鲨猪站在地毯上，窗边糖霜云、窗台月光猫、书架上的纸鹤/星屑蜗牛/小物；墙上的明信片、书桌、书架、门都是可点物件（无页签/无文字标签）；V5.3 旧物：旧明信片钉在左墙、旧钥匙在门口左下地面 |
| [home-garden.png](home-garden.png) | 小院（白天）：鲨猪走到树/池塘/屋门间，三叶草、落叶、池塘涟漪、小邮筒 |
| [garden-night.png](garden-night.png) | 小院夜景（876×550，用户真机同尺寸）：修复「灰蒙蒙」后的夜院——天空压深蓝、草地保留绿色、窗灯更暖、萤火虫；不再整屏蓝灰罩 |
| [post-office.png](post-office.png) | 小邮局：柜台后的鸽子邮差、明信片架、右侧扭蛋机、柜台边的鲨猪 |
| [away.png](away.png) | 不在家：屋里没有猪；窗里是「远方的窗」——图集小猪、雨、缓行火车、夜城；明信片钉在墙上；小生灵留在家里 |
| [away-postcard.png](away-postcard.png) | 途中明信片正面：原创水彩插画 + 手写题名 + 邮票/邮戳/日期/胶带（这张是突尼斯；霍巴特在 `postcard-hobart.jpg`） |
| [away-postcard-back.png](away-postcard-back.png) | 明信片背面：便条、「在路上」小签、日期、邮戳小涂鸦；可展开「这趟小记」 |
| [return.png](return.png) | 归来：鲨猪回到小屋，地毯上放着包裹（不弹整页文字） |
| [parcel-open.png](parcel-open.png) | 拆开包裹：一张新明信片（这里曼谷用城市图兜底排版）+「这次带回来的」纪念物小票 |
| [parcel-back.png](parcel-back.png) | 翻到背面 + 展开这趟小记：便条、几行字、同行朋友/纪念物/一点变化 |
| [parcel-close.png](parcel-close.png) | 修 bug 回归：拆包明信片后用真实 `mousedown` 点关闭 → 只合上明信片，**旅行面板保持打开**（回到有猪的小屋） |
| [postcard-close.png](postcard-close.png) | 修 bug 回归：away 的墙上明信片翻面后用真实 `mousedown` 关闭 → 回到 away 的远窗小屋，面板不关闭 |
| [book.png](book.png) | **手账 = 摊开的旅行明信片册**：一页 4 张缩略卡（左右页各 2 张；图/手写城名/日期/小邮票/胶带/友·伴·物记号），不是单张明信片；V5.3 起皇后镇这页显示「旧地重游」新卡（旧城重游归来）+ 旧日明信片 |
| [book-card.png](book-card.png) | 从册页点一张缩略卡 → 才「拿起来」看这张单张明信片的正反面（`data-v5-pc-from-book="1"`）；合上回到原册页 |
| [book-card-close.png](book-card-close.png) | 从册页打开单张后关闭 → 回到手账原页（不是回场景，也不关面板） |
| [book-later.png](book-later.png) | **V5.3 旧日明信片页**（第 2 页）：纽约/柏林/布达佩斯/雷克雅未克，每张带「旧日」戳；不是旧邮册格；提示「旧日 · 它以前去过的地方，重游会盖新戳」 |
| [book-old-card.png](book-old-card.png) | 点一张旧日明信片 → 单张旧明信片（`data-v5-pc-source="old"`，正面/背面均可看；不显示「在路上」/「展开这趟小记」）；关闭回原册页 |
| [book-old-card-close.png](book-old-card-close.png) | 关闭旧日明信片 → 回到原旧日册页，不关旅行面板 |
| [book-old-end.png](book-old-end.png) | 旧日页末页：亚松森/珀斯/皇后镇；皇后镇旧卡带「重游 ×1」戳（对应新卡上的「旧地重游」） |
| [book-old-short.png](book-old-short.png) / [book-old-end-short.png](book-old-end-short.png) | 856×495 的旧日明信片页 / 末页：旧日戳、重游 ×1、翻页与提示全在视口内 |
| [old-object.png](old-object.png) | 点屋里旧物（旧钥匙）→ 旧物小卡：旧日标、图、名、旧话、「旧物 · 一直留在屋里」；ESC/遮罩/× 可关 |
| [old-object-short.png](old-object-short.png) | 856×495 的旧物小卡：完整居中 |
| [cabinet.png](cabinet.png) | 木质小生灵柜：8 SSR / 16 SR / 16 R 三层；已拥有彩色、未拥有剪影；右侧大图/怪癖/UP |
| [gacha.png](gacha.png) | **真扭蛋机**：打开的初始页就是一台大机器站在木台上；无右栏空白、无投币药丸按钮；下方小木盘里两枚实物票币（一枚 / 一小卷 10 枚，CSS 画的铜币卷）、右侧黄铜摇柄、挂机 UP 小海报、小纸签规则 |
| [gacha-insert.png](gacha-insert.png) | 把十枚票币投入后：投币口发光、机上小牌「已投 10 枚」、摇柄亮起并提示「转一下」；票币盘渐隐 |
| [gacha-capsules.png](gacha-capsules.png) | 摇完出蛋：油墨胶囊排在木托盘里（一颗颗「点开」/「全部打开」）；机器缩到左边；此时 UP/小票收起 |
| [gacha-open.png](gacha-open.png) | 十颗拧开：SSR 金 / SR 紫 / R 米蓝、NEW、重复→邮票；「再摇一次」重新请求，不本地重放 |
| [gacha-short.png](gacha-short.png) / [gacha-open-short.png](gacha-open-short.png) | 用户真机同尺寸 **856×495** 的扭蛋初始页 / 十连结果：机器、票币、摇柄、托盘、按钮全在视口内，无裁切、无缺字 |
| [book-short.png](book-short.png) / [book-card-short.png](book-card-short.png) | 856×495 的册页 / 从册页拿起的单张明信片：一屏完整 |
| [diary.png](diary.png) | **V5.2 日记归家**：点床边日记本 → 「鲨猪的日记本」overlay（820×780）；一页一天、默认昨天、懒生成/翻页/空页复用 82 DiaryPage；书桌明信片册是另一本 |
| [diary-short.png](diary-short.png) | 856×495 的日记本：标题/关闭/纸页/翻页/「记完啦」全在视口内（无裁切、不关旅行面板） |
| [canteen-bento-away.png](canteen-bento-away.png) | **V5.2 食堂**（独立 340 面板，560×820）：只有「食堂 / 委托」两页签；它出门时顶部「它出门了 · 可以寄一份便当」；不能在家喂 |
| [canteen-bento-open.png](canteen-bento-open.png) | 便当盒（856×780）：3 格 + 背包库存列表；未选时发送禁用、合计 0 |
| [canteen-bento-picked.png](canteen-bento-picked.png) | 装好 3 件（水果玉米 + 酱香饼 + 东方树叶）：合计 饱食 +70 / 水分 +44；每趟一份；点「装好了，交给鸽子」→ `/bento`（不走 `/feed`） |
| [canteen-bento-sent.png](canteen-bento-sent.png) | 已寄出：三格锁住、显示已装食物；「已寄出」不可再寄，一趟一份 |
| [canteen-bento-receipt.png](canteen-bento-receipt.png) | 归来空饭盒回执：城市 + 食物名 + 吃光啦；小纸条不挡按钮（不是货币/收藏） |
| [canteen-bento-short.png](canteen-bento-short.png) | 856×495 短视口下便当盒完整居中（3 件已选）；面板可操作 |
| [home-night.png](home-night.png) | 21 点夜灯：轻量夜色 + 暖灯 + 小生灵；仍在同一间小屋生活（旧物在昼/夜都可见） |

> 预览为静帧禁用了 CSS 入场动画（headless 的 virtual-time 会停在 0%），并固定了本地小时（15/16/18/21）；
> 真实构建不加载这些预览设置，转场/日夜变化照常。

## 复现截图

```powershell
node scripts/build-client.mjs
$env:SPG_SHOT_CLIENT = "$env:TEMP\spg-v5-client.js"
Copy-Item lib/client.js $env:SPG_SHOT_CLIENT -Force
node design/travel-v5/shots.mjs                 # 全部：V5 基础 + V5.2 diary/bento + V5.3 旧日明信片/旧物
node design/travel-v5/shots.mjs --only=gacha-open,book,away-postcard
node design/travel-v5/shots.mjs --only=gacha-short --size=856,495
node design/travel-v5/shots.mjs --only=book-later,book-old-end,old-object
# V5.2 食堂便当（shot.html 真实 80-canteen + 当前 build；shot.ps1 已支持 -Query）
& ./scripts/shot.ps1 -Panel canteen -Theme rich -W 560 -H 820 -Out design/travel-v5/canteen-bento-picked.png -Query 'secondLife=away&auto=bento-picked'
& ./scripts/shot.ps1 -Panel canteen -Theme rich -W 856 -H 495 -Out design/travel-v5/canteen-bento-short.png -Query 'secondLife=away&auto=bento-picked'
& ./scripts/shot.ps1 -Panel canteen -Theme rich -W 560 -H 820 -Out design/travel-v5/canteen-bento-receipt.png -Query 'receipt=1'
```

- `shots.mjs` 起临时 `createHost`（临时 DSH home，不碰用户存档），用真实 `core` 预计算扭蛋十连；V5.2 的 diary 夹具是 3 篇示例 + 1 空页（不写真实存档）；
  页面 mock 只回「抽完后的快照 + pull」，不重新掷骰；外部接口/静态资源走真实路由实现。
- 夹具：12 只已拥有小生灵（4 SSR + 5 SR + 3 R）、30 邮票、**用户同形 9 张旧卡（7 旧城 + 2 旧物，无旧友）**、3 次归来 + 一张旧地重游（皇后镇）合成归来 + 1 张途中明信片；`return` 另含一个未读归来包裹。旧日页的「重游 ×1」由这条合成归来计算，不是真实用户档。
- 真实 88/33 在 720 宽 16:10 舞台上运行；`shots.mjs` 也验证了 `/runtime/atlas` 与 `/life/art` v5 素材可达。

## 素材（`assets/travel/v5/`，69 张，12.76 MB）

| 组 | 文件 | 数量 | 说明 |
|---|---|---|---|
| 场景 | `room-v5.jpg`、`post-v5.jpg`（1536×960）；`room-v5-fg.png`、`post-v5-fg.png`（真 RGBA 前景）；`capsule-machine.png`（640×800 RGBA） | 5 | 暖色手绘风；前景层叠在猪前做遮挡；扭蛋机在邮局右侧 |
| 明信片 | `postcard-<cityId>.jpg`（1024×768） | 24 | 12 深度城 + 12 精选城（含霍巴特/突尼斯/开普敦）；每张藏一只小鲨猪；无文字/邮戳/边框 |
| 小生灵 | `charm-<id>.png`（512×512 RGBA） | 40 | 8 SSR 小生灵 + 16 SR 小物 + 16 R 贴纸；四角透明、无文字/边框 |

生成可复现：
- 场景/前景/扭蛋机：`gen-v5-art.mjs` + `cutout-v5.py` + `compose-v5.py`；提示词 `prompt-*.txt`；坐标 `coords-v5.md`、`coord-room-v5.jpg`、`coord-post-v5.jpg`。
- 明信片：`gen-postcards.mjs` + `postcards-manifest.mjs` + `shrink-postcards.py`；`postcards.md` 有 24 条 prompt/验收。
- 小生灵：A 组 `gen-charms-a.mjs` + `charms-a.md` + `cutout-charms-a.py` / `optimize-charms-a.py` / `qa-charms-a.py`；B 组 `gen-charms-b.mjs` + `charms-b.md` + `cutout-charms-b.py` / `qa-charms-b.py`；QA 报告 `charms-a-report.json` / `charms-b-report.json`；暗底证据 `charms-b-fringe-dark.png`、`charms-b-contact.png`。

## 验证（2026-12-16，V5.3 旧日旅行 + V5.2 收口）

- **V5.3 旧日旅行**：`npm test` **882/882**（新增 `second-life-old-memory` 9 条：旧城/旧友种子、保留真实值、幂等、不动 trip/stats、旧城重游优先、旧友重逢、无额外奖励）；`node --test test/client/*.test.mjs` **185/185**（新增旧日明信片/旧邮册页移除/旧物/旧识等守卫）；`build-client --check`：30 片段、26,890 行、1,445,953 B、build `55398eec…`、fileSha `a7c4170a…`。
- **旧日旅行语义**：旧城卡 → normalize 补 `visited` 旧日记忆 + revisit 25% 分支优先旧城；旧城重游回来 `visited+1`、新卡标「旧地重游」、旧卡变「旧日明信片」并带「重游 ×N」；旧物卡（当前旧钥匙/旧明信片）在 room 变成可点旧物；旧友卡 seed friends + 本地旧友重逢；**「旧邮册」旧格子页彻底删除**（无 `data-v5-old-album`/`data-v5-old-card`）。无新货币/奖励/抽池/选城。
- **预览夹具**：用户同形 9 张旧卡（7 城 + 2 旧物，无旧友）+ 一条合成的皇后镇旧地重游（仅预览快照，不写真实档）；所以 `book.png` 皇后镇新卡「旧地重游」、`book-later.png` 旧日页、`book-old-end.png` 皇后镇旧卡「重游 ×1」。当前用户线上 Queenstown 在途（旧城卡之一），归来后同理自然出现，不需强改 trip。
- **遗留**：`book-old-short.png`/`book-old-end-short.png`/`old-object-short.png` 为 856×495；旧物 4 槽与旧识 3 槽由 world-smith 零重叠核算；旧友当前用户无卡，仅测试夹具覆盖。

- `npm test` **868/868**（新增 bento core 9 + diary 扩展 + /bento、/feed away、away→home 结算、日记低频闸/旅行·便当·在家 facts 集成；旧测试不回归）。
- `node --test test/client/*.test.mjs` **175/175**（旧 118 + `travel-world` 17 + `world-stage` 33 + `travel-hots` 8 + `canteen-bento` 5 等；含日记本 overlay/不 portal body/两页签/3 格便当/一次一份/回执守卫）。
- `test/harness/test.js` 无头 Chrome 本地 harness **183/183**（旧 184 中 170 条原样保留；删 13 条旧 canteen 日记页签 + 1 条三枚木牌改写为两枚；新增 13 条：两页签、canteen 无日记守卫 ×3、便当 ×9）；未跑 `test/run.ps1`（会碰宿主/API），但 harness 用本地 file:// 桩独立跑通 2 次。
- `node scripts/build-client.mjs --check`：30 片段、25082 行、1,347,037 B、`build 37ba231f…`、fileSha `cbeb2b91…`（V5.2 日记归家 + 寄便当；含 V5.1 手账册页 + 真扭蛋机 + 票币标签修复 + 夜院去灰）。
- **V5.2 日记归家 + 寄便当**：见 `docs/TRAVEL-V5.2-SPEC.md`。日记本搬到 V5 家（`data-v5-hot="diary"` → `data-v5-overlay="diary"`，复用 82 DiaryPage；不 portal body），食堂只留 食堂/委托 两页签且保持独立 340 面板；away 时 `/feed` 拒绝、3 格便当 `POST /bento`（一趟一份、无额外奖励）、归来保底 50 + 3 件全额（封顶 100）+ 空饭盒回执；日记保留低频饿/渴/昏倒（非旅行日 + 最近 5 篇无饥饿篇）。旧 5 篇与旧 canteen 数据不写不改。
- **V5.2 夜院去灰**：用户 22:49 截图院子「灰蒙蒙」。根因：`night` 全局叠蓝灰（`brightness(.8) saturate(.9)` + 蓝灰 tint），院子没有室内暖灯 → 暖绿草地/晚霞被压灰。现给 `garden` 独立夜景：只把天空压深蓝、草地保绿（`saturate(1.12)`）、窗灯 glow 加强、加萤火虫粒子；`room`/`post` 夜景不变。见 `garden-night.png`（876×550）与 `home-garden.png` 对照。
- **关闭浮层 bug 回归**：修复前用真实 `mousedown` 点关闭会触发 DSH `panelOutside` 把整块旅行面板关掉（`parcel-close.png` 曾是「开始专注」主界面）；修复后 `parcel-close.png` / `postcard-close.png` 回到相应小屋且面板保持打开，`parcel-open.png` / `book.png` 等浮层依旧全屏完整。根因：portal 到 `document.body` 的浮层不在 `.spg` 内；现改为 portal 到旅行面板 `.spg.spg-travelpanel`（`.tw-veil` 仍 `position:fixed` 全屏居中，不受 500px 面板裁剪）。
- **V5.1 票币标签修复**：`tw-tender-roll` 同时用在按钮和内层币卷 span 上，按钮被压成 32px 高的 block，第二枚标签溢出托盘/面板底边（856×495 裁切）。按钮移除该后缀类后，两枚标签均完整落在票币盘内；短视口复拍无裁切。
- **真实 3080（V5.3）**：`/state.debug.build.client.hash = d6db12633dce2da7` 与仓库一致（1,447,466 B）；HMR 后端已加载 V5.3：用户仍 **away → queenstown**（awaySince=1797351429765、day=1、stamps=16、clovers=2、pulls=10/8、diary=6、old=9）；`visited` 已补 7 个旧城（asuncion/berlin/budapest/newyork/perth/queenstown/reykjavik）；原始 trip（queenstown，start=1797351429765，due=1797552933956，stage=1）保持未动；等当前行程自然归来后旧卡显示「重游 ×1」、新卡「旧地重游」。V5.2 的 `home`/21 邮票状态为当时快照，已被用户后续操作更新（抽 10 次、三叶草 2、旧卡 9）。
- 真实 3080 部署与用户存档迁移见 [docs/TRAVEL-V5-SPEC.md](../../docs/TRAVEL-V5-SPEC.md) 的「落地验证」；V5.2 见 [docs/TRAVEL-V5.2-SPEC.md](../../docs/TRAVEL-V5.2-SPEC.md)。真机截图全部来自真实 `lib/client.js`、真实宿主与真实素材（食堂便当 4 张用 `shot.html` 真实 80-canteen 面板图；日记 2 张来自 `shots.mjs` 真实 createHost）。
