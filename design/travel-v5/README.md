# Travel V7.0 · 把五页当游戏重做（真机截图与预览）

本目录是 V7 体验层重做的真机截图、独立 `game-director` 审片证据与 AI 素材文档。
契约见 [docs/TRAVEL-V7-SPEC.md](../../docs/TRAVEL-V7-SPEC.md) 与 [docs/TRAVEL-V7-DIRECTION.md](../../docs/TRAVEL-V7-DIRECTION.md)（审计/方向/每页验收清单/§8 终态/§9 变更）。
V5/V5.1/V5.2/V5.3/V6 的实现与旧截图见 git 历史；V6 的节奏、邮票、小铺/行囊/手账语义继续有效。

## 主截图（820×780 与 856×495，真实 build / 真 WorldStage / 真宿主或 shots 夹具）

### 世界 / 壳层
| 文件 | 内容 |
|---|---|
| [home-room.png](home-room.png) | 屋里的 V7 世界：猪自由 roam；旧物/旧卡已撤；**手账从明信片册书签进入**（无独立桌面入口，P1 缺口如实保留） |
| [home-garden.png](home-garden.png) | 小院：V7 小铺仍在；三叶草钱包 chip；猪可站在摊前点雨棚/招牌/柜台（透明命中层 z6） |
| [away.png](away.png) | away 屋内：**窗外无猪**（只有夜城/雨/慢火车/没熄的小灯/慢邮车）；away 整屏 0 猪 canvas |
| [post-office.png](post-office.png) | 小邮局（gate 进入）；`postbox` 不再来这里 |
| [home-night.png](home-night.png) / [garden-night.png](garden-night.png) | 夜景（小铺暖灯/萤火虫） |
| [return.png](return.png) / [parcel-open.png](parcel-open.png) / [parcel-back.png](parcel-back.png) | 归来 / 拆包 / 明信片正反（旧卡无） |

### 明信片册 V7 · 桌上摊开的旅行册 + 世界集邮折页
| 文件 | 内容 |
|---|---|
| [book.png](book.png) | 初始落在有已贴卡的跨页（1 张/页、大图、纸纹书脊/相角/胶带/火漆、手写页码）；右下「去贴新到 2 张」小签；无 KPI 行/教程/分页胶囊 |
| [book-pending.png](book-pending.png) | 点「去贴新到」→ 空相角「等你贴上」+ 硫酸纸封套「刚寄到 · 2 张」+「拆开看看」+「都贴好」 |
| [book-lift.png](book-lift.png) | 拆开→抽出相纸浮层（`data-v7-newlayer`/`data-v7-lift`/「贴进册子」） |
| [book-pasted.png](book-pasted.png) | 贴进册子后：SR 火漆/相角/描述；`book-later.png` 第 5/6 页（开普敦/码头渔夫） |
| [book-card-open.png](book-card-open.png) / [book-card-open-short.png](book-card-open-short.png) | V7 单张明信片（深胡桃木桌板、木牌翻面、无旧系统提示）；`book-card-close.png` 关闭回原页 |
| [book-atlas.png](book-atlas.png) / [book-atlas-short.png](book-atlas-short.png) | 日常态世界集邮折页（2/100）：5 列大票、地图缩略/图例、未到压纹空票、已到彩色城票 |
| [book-atlas-empty.png](book-atlas-empty.png) / [book-atlas-full.png](book-atlas-full.png) / [book-atlas-full-europe.png](book-atlas-full-europe.png) | 0/100 / 100/100 满版（亚洲第1折/欧洲）/ 各洲翻折 9 折（亚 11+11、欧 12+12、南美 8+8…）；100/100 均为新 v7 城图（首尔/曼谷/清迈已无旧寺庙图） |
| [book-full-short.png](book-full-short.png) / [book-seoul-new.png](book-seoul-new.png) / [book-76-bangkok.png](book-76-bangkok.png) | 856 满册；东京老插画+首尔新 v7 对照；76 城主卡=新 v7 场景 + 随手拍示例 |
| [book-empty.png](book-empty.png) | 空册留白（等它带回第一张） |

### 扭蛋机 V7 · 夜场「慢吞吞扭蛋剧场」+ 64 只小生灵柜
| 文件 | 内容 |
|---|---|
| [gacha.png](gacha.png) / [gacha-short.png](gacha-short.png) | 夜场初始：灯串/机台/本期 UP=邮戳鸟（旅装季新 SSR）/单抽/十连/规则小票/「先投币」；删步骤条与说明堆 |
| [gacha-insert.png](gacha-insert.png) | 投币后：飞币入槽/已投/摇柄亮起 |
| [gacha-capsules.png](gacha-capsules.png) / [gacha-tray.png](gacha-tray.png) | 十连落蛋：10 颗胶囊进木托盘，可逐颗/全部打开/跳过 |
| [gacha-ssr.png](gacha-ssr.png) / [gacha-ssr-short.png](gacha-ssr-short.png) | SSR 揭示定格（旅装季·邮戳鸟）：暗场→金缝→光爆/光柱/金粒/震屏→母题装饰（信封/邮戳/羽毛）+ 大图 + UP + NEW·初遇 + 三铜印 + 收下 |
| [gacha-ssr-motifs.png](gacha-ssr-motifs.png) | 旧 8 SSR 母题拼图（太阳灯/糖霜云/月光猫/纸鹤/露水/星屑蜗牛/风铃鳐/时间茶壶，各有配色/装饰/粒子/母题词） |
| [gacha-sr.png](gacha-sr.png) / [gacha-r.png](gacha-r.png) | SR 紫光旋转 / R 轻 pop 定格 |
| [gacha-overview.png](gacha-overview.png) / [gacha-overview-short.png](gacha-overview-short.png) | 十连总览（5×2 大卡、最亮一颗、NEW/羁绊、去柜子看看/再摇一次/收下；64 池含旅装季） |
| [gacha-reduced.png](gacha-reduced.png) | reduced-motion：摇完直接总览（无演出定时器） |
| [cabinet.png](cabinet.png) / [cabinet-short.png](cabinet-short.png) | 暖灯木柜展台：默认选已拥有的糖霜云（旅伴/旅装大图）；三层 SSR16/SR24/R24 动态可滑；新住客/三铜印/名字两行 |
| [cabinet-scrolled.png](cabinet-scrolled.png) / [cabinet-new-series.png](cabinet-new-series.png) | SR/R 横滑到尾；SSR 行尾部旅装季新 8 只（「季」标）+ 选中邮戳鸟（SSR/UP/新住客/旅装季四签） |
| [cabinet.png](cabinet.png) 相关证据 | `preview/v7-cabinet-{full,new,locked,empty}.png`（满柜 64/新住客/未拥有/空柜） |

### 寄便当 V7 · 后厨木桌小仪式
| 文件 | 内容 |
|---|---|
| [canteen-bento-open.png](canteen-bento-open.png) | 木桌夜窗+鸽邮差+3 格漆盒+藤篮 12 食材（54px 真图）+两枚「饱足/水分」小票；无旧说明/KPI |
| [canteen-bento-picked.png](canteen-bento-picked.png) | 装好 3 格（水果玉米/酱香饼/东方树叶）；满格提示；「合上盖·交给鸽子」 |
| [canteen-bento-tie.png](canteen-bento-tie.png) | 合盖后拉丝带（可点/Enter/Space；2.6s 自动系好） |
| [canteen-bento-flying.png](canteen-bento-flying.png) | 鸽邮差衔着包袱飞出夜窗（不剧透目的地） |
| [canteen-bento-sent.png](canteen-bento-sent.png) | 邮戳「已寄出」+ 锁态「这一趟锁好了」（重开仍锁、一趟一份） |
| [canteen-bento-receipt-home.png](canteen-bento-receipt-home.png) / [canteen-bento-receipt.png](canteen-bento-receipt.png) | 食堂左角回执小纸袋（不挡奶蛙/按钮）→ 实体空盒回执（吃光痕迹/食物名/城/吃光啦/日期） |
| [canteen-bento-empty.png](canteen-bento-empty.png) | 未装空篮/空盒态；失败回滚/重试/各尺寸见 `D:\pet\_bento-shots`（本地证据） |
| [canteen-bento-away.png](canteen-bento-away.png) | 出门态食堂（独立 340 面板；「菜单」正下方小「寄便当」入口，不挡场景） |

### 三叶草小铺 V7 · 院子条纹棚小摊 + 旧行囊
| 文件 | 内容 |
|---|---|
| [shop.png](shop.png) / [shop-short.png](shop-short.png) | 空行囊：两层木架+格子布+藤蔓+暖灯；5 件真插画（饭团/丰盛便当、小提灯、小相机、四叶护身符）；行囊三布袋格+玻璃三叶草罐（23） |
| [shop-selected.png](shop-selected.png) | 选中商品→手写吊牌+效果 1 行+「装进行囊」 |
| [shop-bought.png](shop-bought.png) / [shop-short-bought.png](shop-short-bought.png) | 买下：三叶草 23→18、行粮袋出现饭团便当+「取出」、商品挂「已取走」、气泡 |
| [shop-remove.png](shop-remove.png) | 取下：回摊、三叶草退回 23、袋空 |
| [shop-full.png](shop-full.png) / [shop-poor.png](shop-poor.png) / [shop-empty-wallet.png](shop-empty-wallet.png) | 槽满「这格已经装着了」/三叶草不够 / 空罐；不常驻规则文 |

### 旅行手账 V7 · 它带回来的一页拼贴手账
| 文件 | 内容 |
|---|---|
| [journal.png](journal.png) / [journal-short.png](journal-short.png) | 装订环/纸纹/胶带/图钉；票根、卡片/照片、短句纸条、牛皮纸撕边线索、便签+回信纸；可拖 5 类元素（边界/抬层/键盘/删除/重摆），520ms 防抖保存 `entry.collage`；无旧表单/绿条公告/复本报告行 |
| [journal-short.png](journal-short.png) | 856×495 全可读、无重叠；顶部提示首次拖动后淡出；便签字数仅聚焦/近上限显示 |
| 更多 | `design/travel-v5/v7-paper/journal-{real,page2,minimal,empty}{,-short}.png`（真实长文案/第 2 页/最简/空态，本地证据）；拖拽/持久化/回滚/翻页测试见 `v7-journal-shop.test.mjs` 13/13 |

### 小邮筒 V7 · 原地信箱（不再等于邮局）
| 文件 | 内容 |
|---|---|
| [mailbox.png](mailbox.png) / [mailbox-short.png](mailbox-short.png) | home：院里的旧信箱 / TO·下一次出门的它 / 收进手账 / 屋里还留着 n 个邮包（纯信息）/ 手写信纸 / 投进邮筒 |
| [mailbox-away.png](mailbox-away.png) | away：TO·正在路上的它；投信写 `/life/journal-note` 最新页 |
| [mailbox-sent.png](mailbox-sent.png) / [mailbox-sent-reopen.png](mailbox-sent-reopen.png) | 投递后「记下了」+ 已收好禁用 + 最近便签；真实 mousedown 关闭重开仍在（已落盘） |
| [mailbox-empty.png](mailbox-empty.png) | 无手账页的优雅空信纸 |

### 日常保留（V5.2，未改）
[diary.png](diary.png) / [diary-short.png](diary-short.png)（床边日记本，独立于旅行手账与册子）；[canteen-bento-away.png](canteen-bento-away.png)（出门态食堂入口）；旧 `book` 的 4 张/页报表、旧 `old-object`/`book-old-*` 与旧 gacha 图已删除/替换。

## 证据（本地未入库目录，文件较大，不入 git）

- `preview/v7-*.png`（32 张扭蛋/柜子定调图）+ `preview/v7-EVIDENCE.md`（演出时间线/测试覆盖/shots token）。
- `v7-paper/v7-*.png`（真实 89 集成：邮筒 home/away/sent-reopen/esc、小铺空袋→买→取→槽满→不足、手账持久化）+ `v7-paper/README.md`（锚点全表）。
- `v7-album-evidence/`（38 张：9 折全亮/0-100/100-100/跳卡/空满册/76 城主卡示例/24 城随手拍；`shoot-evidence.mjs` 可复现）。
- `v7-*.md/json`：`v7-final-report.md`、`v7-city-scenes.md`、`v7-charms.md`、`v7-shop.md`、`v7-charms-final.json`、`v7-*-qa.json`、`v7-contact-scenes-{1..4,all}.jpg`、`v7-ssr-motifs-contact.png` 等。
- 便当 48 张（856/560/820 状态矩阵）在 `D:\pet\_bento-shots`；`REPORT.md` 有复跑说明。
- 现场 live 证据（1262×704 headless Chrome 真 3080）：`live-v7-travel-open.png`（旅行开→runtime `display:none`，世界内 1 只猪）、`live-v7-travel-closed.png`（关→runtime `block`、猪恢复）、`live-v7-sign-dragged.png`（木牌 (1013,136)→(753,161)，saved localStorage，title 提示）。
- 生成复现：`gen-v7-city-scenes.mjs`、`gen-v7-charms.mjs`、`gen-v7-shop-art.mjs` + `v7-*.py`；raw 在 `.raw-v7-*`（不入库）；`assets/travel/v7/` 137 文件 / 37.65MB 为入库素材。

## 截图复现

```powershell
node scripts/build-client.mjs
node design/travel-v5/shots.mjs                       # 全部主截图（V7 新场景 + 旧保留）
node design/travel-v5/shots.mjs --only=book,book-atlas,book-pending,book-lifted
node design/travel-v5/shots.mjs --only=journal,journal-short,shop,shop-short,shop-selected
node design/travel-v5/shots.mjs --only=gacha,gacha-short,gacha-tray,gacha-ssr,gacha-overview,cabinet
node design/travel-v5/shots.mjs --only=mailbox,mailbox-short,mailbox-away,mailbox-empty,mailbox-sent
```
- `shots.mjs` 的 auto token 支持 `wait:<ms>`、`click:<cssSelector>`；V7 扭蛋总览需 `open-all` 后 `click:[data-v5-action="skip-reveal"]` 才直达；album 待贴流程：`desk,click:[data-v7-action="goto-new"],wait:400,click:[data-v7-action="stick-all"],wait:800`；旧 gacha auto 已更新。
- 便当/手账/信箱集成图与 100 城满册证据由 `v7-paper/integration.mjs`、`v7-album-evidence/shoot-evidence.mjs`、`_bento-shots/gen-preview.mjs` 等生成（见各自 README/REPORT）。
- 真实预览 `shots.mjs` 使用临时 `createHost`（临时 DSH home，不碰用户存档）；V7 夹具：30 邮票、空/已买行囊（`fixtures.shop` 空袋）、12 只已拥有小生灵、21 张 album 卡、3 篇手账、100 城 atlas、全 100 城 v7 图、64 池；扭蛋十连用真实 `core` 预计算；不写真实档。

## 验证（2026-12-17 01:10 终态）

- `npm test` **903/903**（core 680 + integration 223；含 V7 第二系列 64 目录/16 桶 featured、collage API、album.atlas）。
- `node --test test/client/*.test.mjs` **264/264**（v7-album 13、v7-gacha 21、v7-journal-shop 13、v7-shell-fixes 4、travel-world 21、world-stage 44、canteen-bento 14、runtime-away/runtime-mount 等）。
- `build-client --check`：**44 片段 / 37,129 行 / 2,143,097 B / build `888368d31421a7c4` / fileSha `7319139fa3307a1a`**（V7 终态；线上 hash 一致）。
- `precommit` / `doc-gate` / atlas-gate 通过；无头 Chrome 便当 harness 188 PASS/0 FAIL；`test/run.ps1` 整套未对真实 3080 跑（避免碰在线存档），已跑上述 + live CDP。
- 线上 3080：home，album 8/atlas 100/journal 3/wallet 6/clovers 3/stamps 19、catalog 64（SSR16/SR24/R24）、featured `postmark_bird`；v7 图 `/life/art` 200。
- 遗留：独立手账桌面入口未接（从册内书签进，P1）；新旅装季 SSR 尚未进房间小屋装饰布局（柜/扭蛋/收藏有）；其余 P2 见 `docs/TRAVEL-V7-SPEC.md` §6。
- 素材：100 城新图 100/100（30.32MB，1024×768，≤345KB，纯场景无宗教/人/字，餐桌 9/100、12 类前景）；旅装季 24/24；旅装 8/8；小铺 5/5；旧 24 插画/旧 40 charm/旧照片保留。
