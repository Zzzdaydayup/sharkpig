# Travel V7.0：把五页当游戏重做 + 世界层修复 + AI-native 内容补齐

> 日期：2026-12-17 凌晨。用户要求（00:20）：明信片册 / 扭蛋机 / 寄便当 / 三叶草小铺 / 旅行手账「跟报表似的，不配叫游戏」，要从第一性原理重做；扭蛋/抽卡要有比手游更精美的渲染与特效；并指定**专门 agent 监督美术/游戏方向**。同时修：出门木牌可拖动、进旅行世界隐藏页面桌宠、away 屋内窗外不再出现猪、旅行世界里的猪自由走动/跑动、小邮筒不再与邮局同义；补完 AI-native 100 城多场景、新系列小生灵/旅装、手账拖拽拼贴。
> 监督文档：[TRAVEL-V7-DIRECTION.md](TRAVEL-V7-DIRECTION.md)（`game-director` 独立审计/定方向/逐波审片/终审；P0+P1 均过）。旧契约 [TRAVEL-V6-SPEC.md](TRAVEL-V6-SPEC.md) 的节奏/邮票/小铺/手账语义仍有效；本文只写 V7 变更与验收。

## 0. 结论

- **五页 + 木柜全部重做**：不再是「标题+副标题+KPI+均质卡片/行+页脚说明」的后台弹窗；改为场景/物件/一屏一个动词，带物理动效与 WebAudio 合成音效，双尺寸 820×780 / 856×495 不裁切、不内部滚动。
- **抽卡电影级演出**：夜场「慢吞吞扭蛋剧场」；投币→棘轮→落蛋→开壳→稀有度揭示→十连总览；R/SR/SSR 分层时长 + 8 母题（旧 8 SSR）+ 旅装季新 8 SSR 母题；Canvas2D 粒子/光柱/金粒/震屏 + WebAudio（含 SSR 90→38Hz 下潜+钟声）；跳过/逐开/全部打开/reduced-motion 直达结果、静音持久、结果不丢。
- **收藏与内容**：扭蛋 **64 只** = 旧 40 + **旅装季 24**（SSR 16 / SR 24 / R 24）；不变的是费率/保底/50-50、3 阶羁绊、重复不返邮票、无每趟 +10；**旧 8 SSR 满阶（旅伴）换旅装异画**；全 100 城新增 AI 第二场景；100 城世界集邮折页；小铺 5 件真插画；手账拼贴持久化。
- **世界/壳层**：木牌可拖动并记忆（主页面 + 桌面浮窗）；旅行面板打开时页面运行时桌宠退场（只剩世界内那只）；away 远窗无猪；自由 roam + 小跑/滑行/蹦跳/转圈 + 空地召唤；`postbox` 开原地「小邮筒」不再进邮局；顺手修了真实鼠标点猪不触发 poke 的 pointer-events bug；摊前透明命中层保证猪站摊前也能点开小铺。

## 1. 五页 + 小生灵柜

| 页面 | V7 形态 | 新文件 / 主要锚点 |
|---|---|---|
| 明信片册 | 桌上摊开的实体旅行册：1 张/页大图（≥240px）、纸纹书脊/相角/胶带/火漆/手写页码；初始落在有已贴卡的跨页；新到一组在硫酸纸封套里→拆开→拖/点贴进相册（localStorage `tw-album-mounted:v1`）；**世界集邮折页**：6 洲 100 城 / 9 折（亚 11+11、欧 12+12、非 14、北美 14、南美 8+8、大洋 10）、已到=彩色城票+红圈印、未到=压纹空票、点已到跳卡；翻页纸声/贴卡啪/盖章声、静音；单张明信片 V7 化 | `89c-album-v7.js` + `37-album-v7.js`；`data-v7-action=goto-new|envelope-open|stick-all|stick-one|new-close|atlas-prev|atlas-next|tab-album|tab-atlas|mute`；保留 `data-v5-book-*`、`data-v5-action=book-next|book-prev|close|open-journal` |
| 扭蛋机 | 「夜场慢吞吞扭蛋剧场」全屏舞台：灯串/黄铜/玻璃球；投币（飞币入槽+已投 n+摇柄亮）→摇柄（点击/拖）→`POST /life/capsule`→落蛋（单 760ms，十连 1000+122×9ms）→逐颗开/全部打开/跳过→总览（5×2 大卡、最亮一颗、NEW/羁绊、去柜子看看/再摇一次/收下）；SSR 暗场金缝→光爆/光柱/46 金粒/2–3px 震屏→按母题展开→大图≥196px→UP/NEW/三铜印；升阶再炸；Esc 演出=跳过；reduced-motion 直接总览；WebAudio 全合成、静音写 `tw-sfx=off`、卸载关 AudioContext | `89d-gacha-v7.js` + `37b-gacha-v7.js`；`data-v5-action=coin-1|coin-10|crank|open-all|skip-reveal|crank-again|close|ticket`、`data-v5-capsule/opened`、`data-v5-phase/count/stamps/opened-count/gacha-stage` 等 |
| 小生灵柜 | 暖灯木柜展台：三层 SSR/SR/R；默认选已拥有（有 UP 优先）大图 ≥140px+羁绊铜印+怪癖；未拥有=剪影+？？？；每层 >8 出「共 N 只 · 左右滑动」+箭头+渐隐（16/24/24 全可达）；旅装（旧 8 SSR bond≥3 用 `trip-<id>.png`）+ 旅装季（s2）「季」标；新住客高亮；键盘←→↑↓；点选不发请求 | `89h-cabinet-v7.js` + `37c-cabinet-v7.js`；`data-v5-charm/rarity/owned/bond/bond-name/bond-badge/shelf`、`data-v5-series=s2`、`data-v5-trip`、`data-v5-cab-new` |
| 寄便当 | 后厨木桌小仪式：暖木桌/夜窗/鸽邮差；3 格漆盒+盖沿+红格布、藤篮 12 食材（54px 真图、库存角标）；点/拖装格（同 key 可多件、可替换）、点盒内取出、满格短句抖盒；两枚小票「饱足/水分」随装随变；3 圆点进度替代 KPI；合盖→拉丝带（可点/Enter/Space，2.6s 自动）→鸽衔包袱飞出夜窗→邮戳「已寄出」→锁态（一趟一份、重开仍锁）；失败回滚不误标、可重试；回执=食堂左角 94×76 纸袋夹→实体空盒回执（吃光痕迹+食物名+城+吃光啦+日期，不挡奶蛙/按钮） | `39-bento-v7.js`（`BentoV7`）+ `80-canteen.js` 仅挂载处切换；`data-v5-bento-*` 保留 + `tie/postmark/progress/mute/receipt-open/receipt-view`；后端 `/bento`、`/feed` 零改 |
| 三叶草小铺 | 院子条纹棚小摊：两层木架+格子布+藤蔓+暖灯；5 件**真插画**（`shop-{bento_short,bento_long,camera,lantern,charm}.png`）；常态图+名+价签，选中才弹手写吊牌+「装进行囊」；旧行囊三布袋格（行粮/随身物/护身符）缩略+取出；买=三叶草硬币飞行+数字滚动+入袋；取下=回摊+全额返；槽满/不足用气泡/抖动反馈；玻璃三叶草罐；无页脚规则文 | `89f-shop-v7.js` + `38-paper-v7.js`；`data-v5-shop-*` 保留 + `data-v7-shop-lot/pick/bag-btn/slot/remove/tag/say/jarwrap`；后端 `/life/shop` 零改 |
| 旅行手账 | 它带回来的一页拼贴手账：装订环/纸纹/胶带/图钉/手写页码；票根、卡片/照片（点击开正反，拖>6px 不误触）、短句纸条、牛皮纸撕边线索、便签（≤60，压好/收好这句）→ 回信纸（红线/夹子关联）；**5 类元素 pointer 拖拽**（跟手/抬阴影/边界/键盘方向键/Delete/重摆/双击复位），坐标 0..1000、rot/z；520ms 防抖 `POST /life/journal-collage` 落 `entry.collage`（≤16 件、白名单），失败回滚；旧 entry 无 collage 自动拼贴；翻页卷角/纸声；空/最简/真实长文案/第 2 页；独立 overlay 焦点+Esc 只关手账不关旅行面板 | `89e-journal-v7.js` + `38-paper-v7.js`；`data-v7-journal-*`/`data-v7-collage-*`；`POST /life/journal-collage`（新） |
| 小邮筒 | 点击 `postbox` 不再进邮局：原地「院里的旧信箱」——TO·下一次出门的它（home）/ TO·正在路上的它（away）、手写信纸、投进邮筒→记下章→已收好（`/life/journal-note` 对最新手账页）；上次回信 + 刚写的便签；home 且 unseen>0 显示「屋里还留着 n 个邮包」纯信息（不抢包裹）；empty/无手账页优雅；Esc 只关信箱；`gate` 才去邮局 scene `post` | `89g-mailbox-v7.js`；`data-v7-mail-*`、`data-v5-overlay=mailbox` |

**禁用/删掉**：顶部 KPI 行、副标题教程、常驻说明文（“点一下装进盒子…”“取下全额退回”“点一张，拿起来看”“行粮改这趟的远近…”）、把主图缩成 30–44px 图标、emoji 当商品主视觉、8–10px 可读小字、`复本 +3` 报告行、`第 1–4 张 / 共 7 张` 分页胶囊、旧日/旧物/旧识/旧卡。保留旧 `data-v5-*` 锚点做兼容，新 `data-v7-*` 为 V7 验收主锚点。

## 2. 世界层与壳层修复

| 用户原话 | V7 做法 |
|---|---|
| 出门啦木牌可拖动 | 86：木牌 pointer 拖动（`signDrag`/pointer capture）、整块含头像 184×164×scale 夹在视口、localStorage `sharkpig-games:away-sign-pos-v1`（归一化底边中点）、拖动中不让 10Hz pose 抢位、右键菜单仍在、**双击归位**、title「按住拖动 · 双击归位」；`SPG_RUNTIME_MOUNT.signClamp` 单测。桌面浮窗 `assets/desktop/desktop.js` 同样可拖 + `sharkpig-games:desk-sign-pos-v1` + 双击归中。 |
| 进旅行世界页面站着的猪应消失 | 86 根加 `data-spg-runtime-root`；50 的 `which==='travel'` 写 `<html data-spg-travel-open="1">`（关闭/切页/卸载清理）；36 CSS 隐藏 runtime root（旧 `.dsh-pet-root` 仍由 86 隐藏）。**live 实测**：面板开时 runtime `display:none; visibility:hidden`、世界内 `[data-v5-pig]`=1；关闭后 runtime `display:block`。验收钩子 `#spgPanel=travel` 仅本地面板（不写宿主 openAt）。 |
| away 屋内窗外看到猪诡异 | 88 删除远窗迷你猪（`V5W_FAR_BOX/SCALE/farCanvasRef/drawFar`/远窗 canvas），away 时整屏 0 个猪 canvas；保留夜城/雨/慢火车/没熄的小灯/慢邮车；窗台是月光猫（小生灵）。 |
| 旅行里的猪要自由走来跑去 | 88：加载 4 个移动 clip（小跑/摇摆走/滑行/蹦跳前进）+ 转圈；场景 walkable 带 + avoid（池塘/包裹/邮筒/小铺前）；0.42 漫游/0.58 锚点（刚 roam 后 0.62 续逛；刚去过的 2 个锚点不复用）；1–5s 漫游停；11% playful burst（小跑/蹦跳/滑行/原地转圈，burst 后冷却 2 站）；树锚点挪出池塘并绕北岸；**空地点击召唤**（`callPoint` 夹可行走带→`移动-小跑` 跑向该点）；真点猪 poke（修 `.v5w-pighit` 继承 pointer-events:none 真 bug）；小铺前透明命中层 z6（视觉摊 z4 让猪头在前）；`data-v5-pig-pos` 新增 `roam`。 |
| 小邮筒与邮局同反应 | 89 `onHotspot`：`gate`→post scene；`postbox`→`overlay.type='mailbox'`；见 §1 小邮筒。 |
| 摊前点击被猪 hit 截走（审片发现） | 真 CDP 实测：雨棚/招牌/柜台中心→`shop`；猪身→`pig`→react；`data-v5-hot=shop` 唯一；A/B 复现旧 bug 已修。 |

**未改**：presence/菜单/食堂主场景/喂食/转盘/委托/寄便当后端；`/bento` 仍一次 `{keys}`、不 `/feed`；旧 CanteenBento/旧 CSS 留作 fallback 未删（清理列 P2）。

## 3. AI-native 内容（`assets/travel/v7/`，137 文件 / 37.65MB）

- **100 城第二场景**：`photo-<cityId>.jpg` 100/100，1024×768 满幅、253–332KiB（≤345KB）；统一 print grade（降饱和/提亮/暖纸调/细纸纹）接近旧 24；纯场景（无猪/无人物/无文字/无宗教·政治符号）；12 类前景，前景餐桌+茶点 9/100，黄昏/夜 13、雨 11、雪 3；4 页 25 格 contact（MISSING=0）+ 20 城原尺寸抽检；旧 24 插画未改；旧 prompt 22 张 raw 归档作废，losangeles 重出。**图源规则**：24 老插画城 → 主卡旧插画，随手拍=新 v7 第二场景；76 城 → 主卡=新 v7 场景，随手拍=旧库存照；同城至少 2 张不同图（24 城 3 张）。缺图回落旧照片。
- **旅装季 24 只新小生灵/小物/贴纸**：8 SSR + 8 SR + 8 R，512 透明 PNG；ids：`suitcase_sprite, atlas_moth, ticket_grub, postmark_bird, harbor_lighthouse, cloud_cable, raincoat_sprite, stargazer`（SSR）；`bento_box, picnic_cloth, ticket_punch, umbrella, thermos, map_fold, snow_globe, walking_stick`（SR）；`luggage_tag, striped_sock, sleep_mask, film_roll, train_whistle, enamel_mug, bus_token, bandaid`（R）。名字/quip 在 `v7-charms-final.json` / manifest。
- **旅装异画 8 张**：`trip-{cloud,moon_cat,crane,sun_lamp,dew,star_snail,chime_ray,tea_time}.png`；旧 8 SSR 在 bond≥3（旅伴）时柜格/大图用旅装图 +「旅装」标（缺图回落 charm）；新系列 SSR 不挂空旅装标。
- **小铺 5 件主视觉**：`shop-*.png` 640×640 奶油纸底（paper 卡面规格）。
- **接触表 / QA / 复现**：`v7-contact-scenes-{1..4,all}.jpg`、`v7-charms-contact-*`、`v7-trip-contact.png`、`v7-shop-contact.jpg`、`v7-final-report.md`、`v7-city-scenes.md`、`v7-charms.md`、`v7-shop.md`、`gen-v7-*.mjs`、`.raw-v7-*`。

## 4. 后端/数据变更（纯增量，旧语义不变）

- `secondLifeView`：`album.atlas` = 100 城 `{id,name,country,continent,tier,deep}`（只读公开，无故事正文）；`journal.entries[].collage` 深拷贝投影；`shop`/`bonds` 同前。
- `POST /life/journal-collage {entryId, collage:[{id,kind,ref,x,y,rot,z}]}` → 200 `{...snapshot, ok:true, entry}`；白名单 kind = `ticket|card|copy|note|clue|sticker|reply`，x/y 0..1000、rot ±45、z 0..999、≤16 件、去重/坏项丢弃、空数组清除、坏 entry/bad-collage 400；纯布局，不改奖励/便签/reply。
- `/life/art/<name>`：优先 `assets/travel/v7/` → v5 → v3 → travel 根（`photo-*`, `charm-<新>`, `trip-*`, `shop-*`）。
- 扭蛋目录：**64 只**（顺序 SSR 16 → SR 24 → R 24；旧 40 在前、旅装季 24 在后）；`featuredCharmId` 在 16 只 SSR 中 7 天轮换（当前 2026-12-17 为 `postmark_bird`）；`CHARM_CATALOG`/`CHARM_BY_ID`/`CHARM_IDS_BY_RARITY`/`SL_CHARMS` 自动派生；抽卡/保底/50-50/启程/3 阶羁绊/重复不返邮票等规则数值不变；`bonds` 对 64 只自动派生；`TW_CHARM_ROWS` 客户端 40 只仅为后端无 catalog 时兜底。
- 客户端 `twAlbumPostcard`：24/76 城图源规则（见 §3）；`at`/`tripAt` 保留；night 仍同城主图；相机 `p:<city>` 为随手拍。
- 新文件：`core` 无新 V7 模块（用 `second-life-v6.js` 增加 collage 函数）；`lib/client/parts/{36-v7-shell,37-album-v7,37b-gacha-v7,37c-cabinet-v7,38-paper-v7,39-bento-v7,89c-album-v7,89d-gacha-v7,89e-journal-v7,89f-shop-v7,89g-mailbox-v7,89h-cabinet-v7}.js`；旧 `89b-travel-v6.js` 保留兜底但新组件优先。

## 5. 验收结果（2026-12-17 01:10）

- **测试**：`npm test` **903/903**（core 680 + integration 223；含新 `v7-collage` core 3 + integration 2、capsules 64 系列更新）；`node --test test/client/*.test.mjs` **264/264**（`v7-album` 13、`v7-gacha` 21、`v7-journal-shop` 13、`v7-shell-fixes` 4、`travel-world` 21、`world-stage` 44、`canteen-bento` 14 等）；无头 harness 便当段 **188 PASS/0 FAIL**（bento 交付实跑；整套 `test/run.ps1` 未对真实宿主运行，避免碰在线存档）；`precommit`/doc-gate 通过；`build-client --check` **44 片段 / 37,129 行 / 2,143,097 B / build `888368d31421a7c4` / fileSha `7319139fa3307a1a`**。
- **预览**：`design/travel-v5/` 主截图集（book*/journal*/shop*/gacha*/cabinet*/mailbox*/canteen-bento* 等）+ `preview/v7-*`（32 张）+ `v7-paper/` 集成图 + `v7-album-evidence/`（100/100 等 38 张，未入库）已更新；`design/travel-v5/README.md` 全表重写。
- **live 3080（01:08 热重载后）**：build `7319139fa3307a1a` / 2,143,097 B 与仓库一致；用户 **home**（上一趟 Queenstown 已归）；album 8、atlas 100、journal 3、wallet 6、clovers 3、capsules catalog **64**（SSR16/SR24/R24）、featured `postmark_bird`、stamps 19；`/life/art/photo-chengdu.jpg` 200 (314,602 B)、`/life/art/charm-postmark_bird.png` 200 (109,370 B)；`/bento`、`/feed`、presence、菜单未改。
- **live 全页证据（headless Chrome 1262×704，真 3080 页面）**：`?token=…#spgPanel=travel` → `open:true, htmlAttr=1, runtimeRoots display:none/visibility:hidden, [data-v5-pig]=1`，截图 `design/travel-v5/live-travel-open.png`；无 hash 正常页 → `open:false, htmlAttr=null, runtimeRoots display:block`，截图 `live-travel-closed.png`；`#spgAway=1&spgDay=2` 木牌拖动 before `(1013,136,121×79)` → after `(753,161)` moved 261px、400ms 未回弹、saved `{"x":0.6445,"y":0.3402}`、title 含「按住木牌可拖动 · 双击归位」、右键菜单仍开，截图 `live-sign-dragged.png`；**刷新持久化**：位置已写 localStorage，挂载读取同 key 由单测/源码覆盖（未另跑 live reload）；**双击归位/贴边 clamp/右键**由 `signClamp` 单测与源码契约覆盖。
- **审片**：`game-director` 最终判定 **GO**；每页验收清单、报表感禁止项、bug 根因、问题单与复核快照见 [TRAVEL-V7-DIRECTION.md](TRAVEL-V7-DIRECTION.md) §5/§8/§9。

## 6. 遗留（如实，不阻塞 V7.0 发布）

1. **无独立桌面手账入口**：手账从明信片册的「旅行手账」书签进入（`open-journal`/`initialPage`/`closeJournal` 完整）；曾试加屋里角落书签，因破坏「room 无页签/只留声音开关」守卫（多处测试失败）而**回退**；维持「从册子入」，列为 P1 体验缺口。
2. **`test/run.ps1` 整套未跑**（默认打 3080，会碰真实宿主/存档）；已跑 `npm test` 903 + client 264 + 便当 harness 188 + live 3080 CDP。
3. P2：away 室内阳光块未压暗；低 z 热点（shelf/desk/gate）被猪身正中挡住时点中=摸猪（周围可点；可接受）；`cloud` SSR 母题仍最淡；旧 `CanteenBento`/旧 `spg-tiffin-*`/旧 `TwBook` 等 fallback 代码未清；新旅装季 SSR 无专属旅装异画；gacha SSR 揭示未切旅装图（柜子已切）；手账最末两页 `第 3 趟 / 第 03 趟 / 第 1 次` 表述层轻微不一致；100 城新图有 12 张 charm/trip 浅奶油贴纸边 warning（柜内/奶油底正常）。
4. `assets/travel/v7` 含 30MB 新场景 + 8MB 小生灵/旅装/商品图；`design/travel-v5/.raw-v7-*` 与 `v7-album-evidence/`、`v7-paper/` 等证据目录体积大，提交时按需精简（原始 raw 不入库）。
