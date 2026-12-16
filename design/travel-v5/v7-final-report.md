# Travel V7 · AI 素材锻造 · 最终交付报告（2026-12-17）

> 交付范围：100 城「随手拍 / 另一面」新场景 + 三叶草小铺 5 件商品主视觉 + 现有 8 只 SSR 旅装异画 + 新系列「旅装小生灵」24 只（8 SSR + 8 SR + 8 R）。
> 写范围：`assets/travel/v7/**`、`design/travel-v5/v7-*`、`design/travel-v5/.raw-v7-scenes/`、`.raw-v7-charms/`、`.raw-v7-shop/`；未改生产代码、测试、客户端、docs、线上存档或旧素材；未 commit/push。
> 模型：`doubao-seedream-5-0-pro-260628`（ARK `https://ark.cn-beijing.volces.com/api/v3`，`watermark:false`）；全部为原创生成，无外部图片；key 未打印/未落盘。

## 1. 最终数量与文件清单

| 交付物 | 数量 | 路径 | 规格 | 体积 | QA |
|---|---|---|---|---|---|
| 100 城新场景 | **100/100** | `assets/travel/v7/photo-<cityId>.jpg` | 1024×768 满幅 JPG | 258,901–339,935 bytes（253–332KiB），总 31,795,914 bytes（30.32MiB） | `--check` 100/100；id 与 `core/cities.js` `CITY_LIST` 100/100 同序 |
| 小铺商品主视觉 | **5/5** | `assets/travel/v7/shop-{bento_short,bento_long,camera,lantern,charm}.png` | 640×640 暖奶油纸底 RGB PNG | 648,639–742,940 bytes（633–726KB），总 3.45MB | `v7-shop-qa.json` 5/5 |
| 现有 8 SSR 旅装异画 | **8/8** | `assets/travel/v7/trip-<id>.png`（cloud / moon_cat / crane / sun_lamp / dew / star_snail / chime_ray / tea_time） | 512×512 RGBA 透明 PNG | 102,847–153,393 bytes（100–150KB），总 1.01MB | `v7-charms-qa.json` 8/8（32/32 含新系列） |
| 新系列「旅装小生灵」 | **24/24**（SSR 8 + SR 8 + R 8） | `assets/travel/v7/charm-<id>.png` | 512×512 RGBA 透明 PNG | 101,405–152,078 bytes（99–149KB），总 3.20MB | `v7-charms-qa.json` 24/24 |
| 最终清单 JSON（给 lead 接扭蛋池） | 24 条 | `design/travel-v5/v7-charms-final.json` | `[{id,rarity,name,quip}]`，SSR→SR→R | — | id/名无重复；与现有 40 只无重 id/重名 |
| 联系表 | 场景 5 张 + 小生灵 4 张 + 旅装 1 张 + 小铺 1 张 | 见下 | 见下 | — | 逐张真看 / 美术监督复核 |

`assets/travel/v7/` 共 **137 个文件、37.65MB**。无预期外文件（文件名前缀仅 `photo-` / `charm-` / `trip-` / `shop-`）。

### 联系表与评审图（均在 `design/travel-v5/`）

- 100 城：`v7-contact-scenes-1.jpg` … `v7-contact-scenes-4.jpg`（每页 25 格，1784×1653；每格含 cityId/中文名/时辰地点/前景类型/体积）；`v7-contact-scenes-all.jpg`（10×10 总览）。
- 新 24 小生灵：`v7-charms-contact-new.png`（6×4）；全部 32 张：`v7-charms-contact-cream.png`、`v7-charms-contact-dark.png`；旅装：`v7-trip-contact.png`、`v7-trip-samples-contact.jpg`。
- 小铺 5 件：`v7-shop-contact.jpg`。
- 复审：`v7-review-old-new.jpg`（旧 24 主卡 vs 新场景并排）、`v7-review-samples.jpg`（8 张复审样张）。
- 构图最近邻：`v7-composition-neighbors.jpg` + `.json`（top-18 相似对 + top-10 并排图）。

## 2. 验收证据与结论

### 2.1 100 城 `photo-*.jpg`

- **完整性 / 规格**：`node design/travel-v5/gen-v7-city-scenes.mjs --check` → **100/100 通过**，缺失 0、不合格 0；全部 1024×768；全部 ≤345,000 bytes（最小 258,901 / 最大 339,935）；`cityId` 与 `core/cities.js` 100/100 同序。文件名 `photo-<id>.jpg` 精确对应。
- **文件表 / 提示词 / 验收记录**：`v7-city-scenes.md`（已回填最终计数、配额、体积、抽检 20 城、最近邻、失败/返工、耗时）；提示词 `v7-city-scenes-manifest.mjs` 100 条（每条 837–889 字符，含安全负向/纯场景规则）+ 构图配额 `v7-city-scene-composition.mjs`。
- **实看**：4 页 contact 全看（MISSING=0）；原尺寸 `read_image` 抽检 **20 城**：复审 8（chengdu/lisbon/jaipur/paris/kyoto/xian/helsinki/sydney）+ 非样张 12（bangkok/chiangmai/seoul/losangeles/sanfrancisco/brisbane/marrakech/fez/prague/florence/zanzibar/newyork）；美术监督另抽 4（bangkok/chiangmai/istanbul/santiago）。结论：无文字/水印/签名；无人物/人影；无教堂、寺庙、佛塔、清真寺、十字架、宣礼塔、神像、祭坛、经幡等宗教建筑/符号（含远景轮廓）；无政治符号/旗；无猪/无拟人角色；无猪肉/动物制品；所有图满幅、无边框/纸白边。
- **重点城复核**：lisbon 无教堂十字（橙树/瓷砖/红瓦/河/城堡轮廓）、chengdu 无庙（竹木茶棚+青砖亭+竹林石径）、paris 无宗教建筑（风车/画架/面包房）、kyoto 无寺塔（竹林/木桥/苔石）、jaipur 无路人/神像（粉城花市/三轮车/甜茶）、bangkok/chiangmai/seoul 无旧寺庙/宗教、xian/helsinki/sydney 纯场景；`losangeles` 首轮因「加州罂粟」被审核拦，改「加州野花」后重出成功。
- **构图配额**：12 类前景（≥8）；**前景餐桌+茶点 9/100 ≤25**（chengdu、xian、chiangmai、hanoi、jaipur、lisbon、paris、helsinki、sydney；前 7 张为复审样张，chiangmai/hanoi 为新批桌景）；桥/河岸 12、巷口/石阶 8、窗框 7、店铺窗口 6、晾衣/垂挂 6、屋顶/露台 5、山径 3、海滩/码头 11、铁道/缆车/车站 7、集市摊棚 18、其他 8；时辰/天气：黄昏/夜晚 13、雨后/梅雨 11、雪 3、清晨 87（清晨偏多，director 判为 P2 可留）；无午后暖阳；桌景/机位不再单一。
- **同构图最近邻**：64×48 灰度 → 16×16 分块亮度 + Sobel 边缘密度余弦；top-1 0.881（`busan` 海岸列车 vs `capetown` 海滩）；top-10 均为不同主体/前景（海岸蓝、桥、集市等色块相近，但锚点与前景不同）；**无 ≥5 张同一模板**；director 终审「构图比 8 张复审时多样太多，不再像同一张桌子；不返工」。
- **画风 / 印刷 grade**：Seedream 1280×960 出图 → 自动裁掉 3–4% 纸边 → LANCZOS 1024×768 → 统一 print grade（Color 0.90、gamma 0.89、cream screen 6.5%、contrast 0.95、暖纸 2.5%、细+粗纸纹）→ 自适应 JPEG q86–q92；旧 24 张未改；`v7-review-old-new.jpg` 并排通过美术监督复审（「同一印刷批次、不突兀，不要再更淡」）。
- **两轮返工（如实记录）**：① 旧 prompt 22 张 raw（含 3 张旧样张）因宗教红线 + 猪构图全部弃用，归档 `.raw-v7-scenes/_discarded-old-prompts/`，记录 `v7-city-scenes-discarded.md`；旧 3 成片已删；② 猪彩蛋（新提示仍 10–14% 宽、多正面）按 lead 决定**全部改纯场景**，彩蛋交相册 UI 贴纸；③ 含宗教/猪肉/象牙等枚举词的负向 prompt 触发 Seedream 400 `InputTextSensitiveContentDetected`（8/8），改用不点名等价措辞（3/3 探针过），完整禁用清单留在 `AUDIT_NEGATIVE` 供人工审计；④ v3 批量 84 城 651s（并发 6），83 成功 + losangeles 1 次 400；修正后重出 60.6s；最终 100/100、失败 0。

### 2.2 新系列 24 只 + 旅装 8 张

- **QA**：`v7-qa-charms.py` → **32/32 通过，失败 0**；硬性：PNG、RGBA、512×512、四角 α=0、外圈 4px α=0、透明≥18%、半透明≥0.5%、可见品红残留≤20px、留边≥8px、主体最大边≥55%、居中≤6%、24–180KB；体积 99–150KB/张。证据 `v7-charms-qa.json`；文档 `v7-charms.md`（已回填终审、告警、重试、耗时、来源）。
- **联系表**：`v7-charms-contact-new.png` / `-cream.png` / `-dark.png`、`v7-trip-contact.png`、`v7-trip-samples-contact.jpg` 已逐张真看；director 终审：新 24 只 8/8/8 全过；旅装 8/8 过（帽/背包/围巾/邮包识别度高）。
- **清单**：`v7-charms-manifest.mjs`（id/rarity/name/quirk/prompt/pad）；`v7-charms-final.json`（24 条 `{id,rarity,name,quip}`，SSR→SR→R，id/名无重复，与现有 40 只无重 id/重名）。
- **告警（非失败）**：12 张（8 新 charm：postmark_bird、thermos、snow_globe、walking_stick、sleep_mask、film_roll、train_whistle、enamel_mug；4 trip：cloud、moon_cat、star_snail、tea_time）RAW 自带一圈浅奶油贴纸描边 → 深底可见细浅边，奶油底/柜内正常；为避免硬裁伤奶油色主体未剥离（`cutout-charms-a.py` rim 模式会丢小星/雨滴）。`charm-sleep_mask` 另有内部透明洞 11.8%（眼罩带与罩体镂空，真看非抠图误伤）。
- **流程 / 重试**：Seedream 1024×1024 纯品红 → `cutout-charms-a.py` → `optimize-charms-a.py` → `v7-qa-charms.py`；新 24 批量 361s（并发 4）：postmark_bird 第 1 轮 QA 体积 238KB 超 180KB → 自动重出 106.8KB；dew、chime_ray 首次 raw 品红底不纯 → 自动重出后过；其余一次过。旅装分 2 批（2+6；6 张批 167s，含 dew/chime_ray 各 1 次抠图重试）；最终失败 0。
- **旅装来源**：保持原 SSR 全部识别特征，只加旅行装束/行囊（草帽、背包、围巾、邮包、行李箱、地图卷、小铜铃等）；`trip-<id>.png` 512 RGBA，已交 lead 接入。
- **素材**：全部 Seedream 原创（`watermark:false`）；raw 在 `.raw-v7-charms/`。

### 2.3 小铺 5 件 `shop-<id>.png`

- **QA**：`v7-shop-qa.py` → **5/5 通过**：PNG、640×640、RGB 全不透明、四角暖奶油纸底（corner RGB 约 245–248 / 235–242 / 215–227）、非空白、633–726KB；`v7-shop-qa.json`；`v7-shop-contact.jpg` 真看。
- **内容**：`bento_short` 饭团便当（三角饭团/玉子烧/毛豆/腌萝卜+格纹布巾）；`bento_long` 丰盛便当（分隔漆木盒：米饭梅子/玉子烧/照烧三文鱼/盐烤虾/西兰花藕片/星形胡萝卜/葡萄草莓+清茶+酱菜）；`camera` 复古小相机（橄榄绿仿皮+黄铜镜头+星形挂饰+两张白边小相片）；`lantern` 纸提灯（竹骨纸灯+枫叶/云纹+流苏+暖光）；`charm` 四叶护身符（黄铜圆框四叶草+玻璃+小铜铃+红丝带）。无文字/价签/边框/角色/动物。
- **规格说明（重要）**：交付为 **640×640 暖奶油纸底不透明 PNG**（`paper-designer` 已按此规格把 `shop-bento_short` / `shop-camera` 接进卡面，并明确要求其余 3 张「同规格 640×640 水彩」；均已补齐并回执）。director 收尾时提到「≥256px 透明 PNG」与 paper 实际集成规格有出入；本批按实际集成方 paper 的卡面规格交付，未另出透明 cutout 备份（如需可后补，不改现有路径）。尺寸 ≥256px 满足。
- **重试**：5 张均一次成功（2 + 3 两批），无重试；耗时 44s + 43s（API）+ 后处理；`v7-shop.md` 已回填 QA。
- **小铺集成**：`assets/travel/v7/shop-bento_short.png`、`shop-bento_long.png`、`shop-camera.png`、`shop-lantern.png`、`shop-charm.png`（id 与 `core/second-life-v6.js` `SHOP_ITEMS` 一致）；`v7-shop-list.json` 供程序读（id/name/price/desc/palette/path/kb）。

## 3. 时间 / 成本摘要

- 2026-12-17 00:20 起（任务开始）→ 约 01:20 左右全部落盘 + QA/contact/文档完成。经历：v1 100 城 manifest/脚本 → 3 样张 → 旧批 22 raw（停批弃用）→ v2 合规 manifest + 纯场景 8 复审样张 → 复审通过 → v3 构图配额改写 84 城 → 84 城批量 651s + losangeles 重出 61s → shrink/check/contact → 5 商品图 → 8 旅装 → 24 新 charm（361s）→ 最终 QA/contact/最近邻/文档。
- 主要 API 失败/重试见上；最终交付失败 0，无缺图。

## 4. 给 lead 的接入要点

- 100 城：`assets/travel/v7/photo-<cityId>.jpg`，`photo-` 前缀，1024×768；可 76 城主卡 + 24 城随手拍（按你方 `twCityMainSrc`）；缺图回落旧照逻辑无需变。
- 扭蛋第二系列：`design/travel-v5/v7-charms-final.json`（24 条 `{id,rarity,name,quip}`，SSR→SR→R）；图 `assets/travel/v7/charm-<id>.png`；总池 64 = 现有 40 + 新 24（SSR 16 / SR 24 / R 24）。新 ids 与现有 40 不重复：`suitcase_sprite, atlas_moth, ticket_grub, postmark_bird, harbor_lighthouse, cloud_cable, raincoat_sprite, stargazer, bento_box, picnic_cloth, ticket_punch, umbrella, thermos, map_fold, snow_globe, walking_stick, luggage_tag, striped_sock, sleep_mask, film_roll, train_whistle, enamel_mug, bus_token, bandaid`。
- 旅装异画：`assets/travel/v7/trip-<id>.png`（现有 8 SSR id：cloud/moon_cat/crane/sun_lamp/dew/star_snail/chime_ray/tea_time）；建议在 SSR 揭示/柜子里替换/叠加展示。
- 小铺：`assets/travel/v7/shop-<id>.png`（5 件，640×640 奶油纸底，直接 `twArt('shop-'+id+'.png')`）；paper 重拍 `design/travel-v5/v7-paper/shop*.png` 用。
- 可复现命令：
  - 100 城：`node design/travel-v5/gen-v7-city-scenes.mjs --check --contact --md`（重跑生成 `--concurrency 6`，单城 `--force --only <id>`）。
  - 小生灵：`node design/travel-v5/gen-v7-charms.mjs --check --contact --md`；重跑 `--new-only --jobs 4` / `--only cloud` 等。
  - 小铺：`node design/travel-v5/gen-v7-shop-art.mjs --check --contact --md`。
  - 最近邻：`python design/travel-v5/v7-composition-neighbors.py`。
- 未动：旧 `assets/travel/v5/postcard-*.jpg`、旧 40 `charm-*.png`、`assets/travel/photos/*`、生产代码/测试/docs/存档；未 commit/push。
- 已知未做/可选：新系列 SSR 之外的第二套异画、小铺透明 cutout 备份、87 张清晨的再平衡（director 判 P2 不阻塞）；`design/travel-v5/v7-album-evidence/` 与 `v7-paper/` 为 lead/paper 的工作目录，本报告未改。
