# 猪猪食堂 V4 —— 内容外显升级（2026-12-14）

> 一句话：把「猪猪食堂」从一张静态像素海报 + 12 块 19px 窄木牌，升级成
> **会呼吸的手绘小店 + 站在柜台后卖东西的奶蛙厨师（4 款样式可换装）+ 全 12 道菜可翻看的菜单 + 完整反馈的转盘**。
> 不新增玩法、不改数值、不改存档、不改不可协商的 [SPEC](SPEC.md)；核心是**外显**。
>
> 2026-12-14 用户指定：**食材主视觉沿用旧 12 张实拍产品抠图**（`assets/food/*.png`，`/pic/`），V4 手绘贴纸降为兜底。
> 2026-12-15 用户指定：**主厨用「奶蛙」形象**（`design/canteen/refs/naiwa.png`，用户提供的 `奶蛙.png`），并纠正
> **「饿晕/好饿/好渴/好饱」是鲨猪的状态，不应该画在厨师身上**——厨师只负责开开心心卖东西，鲨猪状态改为明确的“状态提醒”。
>
> 2026-12-15 V4.3（用户真机反馈）：① 菜单/换装/状态气泡的 `pointer-events` 被场景吞掉——真实点击没反应，已修复并加
> `elementFromPoint` 命中回归；② 有货木牌重做：圆盘裁切 → 圆角小瓷盘 + 30px 大图、数量改清晰的 `×N` 药丸、菜单计数同步；
> ③ **委托/日记全面升级**为 V4 手账风（布告栏纸条 / 对话纸 / 手账纸 / 空态 / 翻页），且 **食堂/委托/日记三页签同宽同高**（340 宽、同高，
> 切页签面板不再横跳或拉长）。
>
> 2026-12-15 V4.4（用户真机反馈）：① **取消「换装」按钮**——每次点开食堂随机固定一套奶蛙样式（本次打开不变，关掉再开重摇并避开上一套），
> 不再写 localStorage；② **菜单只摆拥有过的菜**（有库存或解锁过；从没见过的不显示），空菜单有引导；修掉「未见过/吃完了」角度错位的斜灰框
> （旧 `.spg-slot:after` 扫光几何被复用；现在 `吃完了` 用真实角标、旧扫光在 V4 关闭）；③ **日记去矫情、变有趣**：
> UI 换成「鲨猪的碎碎念」贴纸/胶带/摸鱼贴纸，模板池与 AI 提示词改成吃货/吐槽/自嘲口吻。本文档已同步为 V4.4 口径。
>
> **2026-12-15 V5.2（用户拍板，覆盖上文三页签口径）**：日记搬到 V5 家（床边日记本，见
> [TRAVEL-V5.2-SPEC.md](TRAVEL-V5.2-SPEC.md)）；**食堂页签只留 食堂 / 委托**，仍是独立 340 面板、不进 V5。
> 它出门（`secondLife.status==='away'`）时不能直接 `/feed`：食堂「菜单」正下方多一枚「寄便当」按钮，
> 3 格便当盒（最多 3 件，每趟一份）→ 鸽子邮差；回来先保底 50 再加便当全额（封顶 100），
> 多一张空饭盒回执；**不加邮票/饭票/任务/随机奖励**。在家喂食/转盘/放桌上/委托/奶蛙全部照旧。
> 出门时顶部两条状态与 mood 徽章隐藏，奶蛙改说随机出门台词，委托页只写「鲨猪不在家，暂无委托」；转盘保留（可囤食材）。
> 旧的「日记」页签和日记测试已随 V5.2 移除（日记组件 `DiaryPage` 现用于 V5 日记本）。

![食堂 V4 改造前后](../design/canteen-v4/before-after-rich.png)

## 1. 为什么改：从第一性原理看旧实现

依据 2026-12-14 对线上真实存档（3080）与基线构建（commit `2a506e5` 的 `lib/client.js`）的实测：

| 事实 | 证据 |
|---|---|
| 线上真实档只有 **3/12 种**食材解锁、3 份库存（玉米 1 / 杨枝甘露 1 / 薯片 2），且 `satiety=0 thirst=0 mood=faint`、2 张饭票 | `GET /sharkpig-games/state` 快照；`design/canteen-v4/base-rich.png` |
| 旧界面只把「有货」的食材挂成木牌：真实档 **9/12 道菜在界面上完全不可见**；空店时 **12/12 不可见** | 旧 `owned` 过滤 + `signItems`；基线实测 `.spg-sign=3`、`.spg-slot=0` |
| 所谓「12 格图鉴」是死代码：`showAll` 只能由 `moreCount > 0` 触发，而 `moreCount = owned.length - 12` 恒为 0 | `lib/client/parts/80-canteen.js` 旧逻辑；基线实测 `.spg-allwrap=false`、`.spg-slot=0` |
| 合成按钮不在详情卡里，而是场景外的普通流子节点：实测按钮 rect 的 y=185，正好落在标题栏/场景后面（被盖住） | 基线 CDP 实测 `.spg-exchange=[556,185,..]`，面板顶 y=176；新实现 `.spg-exchange` 在详情卡里 y=537 |
| 主场景是 300+ 行内联像素 SVG：单场景 **857 个 DOM 节点**，木牌宽 **19px** | 基线 CDP 实测：`dom=857`、`signW=[19,19,19]` |
| 5 种心情只在标题栏换一个徽章；主厨表情、动作、场景光线全部不变 | 旧 `moodBadgeNode` 唯一出口 |
| 空店/离线/引导/成就/里程碑在 `.spg-pixel` 里都是普通流节点，实际被绝对定位的场景压在下面 | 旧 CSS 布局；旧 `spg-empty` 是唯一例外 |
| 转盘没有标题、没有当前状态、没有奖品卡信息层级；12 个 30px 图标裸放在盘面上 | 旧 `wheelNode`；`design/canteen-v4/base-wheel.png` |

**结论**：问题不是「不够花哨」，而是**内容外显带宽太窄**——
大量真实状态没有视觉出口、关键功能藏在画面下面、美术语言是「照片贴纸 + 像素画 + 窄木牌」三套混搭。
因此 V4 的改造顺序是：先补可见性/可读性/可操作性，再谈氛围与动效。

## 2. 交付内容（全部基于真实内容与状态）

### 2.1 场景：一间会呼吸的小店

- 底图：`assets/canteen/bg-dusk.jpg`（800×1000，121KB）——暖色黄昏小食堂：木梁、纸灯笼、木框窗、
  香料架、碗碟、干辣椒/蒜辫、空木柜台。没有人物/文字，人物位留给主厨。
- 主厨：**奶蛙厨师**（`CanteenChef`，`lib/client/parts/32-canteen-v4.js`）——用户 2026-12-15 指定的「奶蛙」：
  黄色圆滚滚身体、浅奶油色大肚皮、两只凸起的大绿眼睛、深棕绿手脚；戴白色高厨师帽、系米白围裙（暖橙滚边），
  一手举木勺打招呼、一手端一小盘热菜，站在柜台后卖东西。**它不是鲨猪，也不是上一版厨师猪**。
- 4 款同角色样式（`assets/canteen/chef/{clay,ink,flat,chibi}.webp`，统一 520×600 画布、底边对齐、带 alpha，33~51KB/张）：
  `clay` 黏土 3D（默认，最接近原图）、`ink` 手绘绘本（对齐小店/旅行画风）、`flat` 扁平贴纸、`chibi` Q 版手绘。
  V4.4 起**没有换装按钮**：每次点开食堂随机固定一套（本次打开期间不变；关掉再开重新摇，并避开上一次），不写 `localStorage`。
  截图/调试可用 `window.__spgChefStyle` 强制；4 款共用旧名别名，旧服务端未 reload 也能正常显示。
- 分层：底图 → 暗角/光点 → 奶蛙厨师 → **同图裁切的前景柜台**（挡住脚，真正「站在柜台后面」）→ 木牌。
  前景不是新图，是同一张底图按 `--spg-counter-y` 二次裁切，所以换底图不用改对齐逻辑。
- 主厨按「顶栏下沿 → 柜台顶」的可用高度定高（`chefH = clamp(counterY - 98, 116, 196)`，画布宽高比 520/600），
  帽顶不会被 92px 顶栏切掉；`340~470` 高度都成立。空店时厨师退场（避免帽尖从空店卡上方露一截）。
- 氛围：5 颗微光粒子 + 3 缕蒸汽 + 两侧灯光呼吸、奶蛙轻呼吸/摇摆、喂食「啊呜」缩放、鲨猪状态驱动场景调色、`prefers-reduced-motion` 全关。
- **厨师不承载鲨猪的心情**：`.spg-chef` 上不再有 `mood-*` 类，也不再画饿晕/流口水/吃撑；这些只通过顶栏徽章、
  明确写「鲨猪…」的状态气泡、场景调色来表达（详见 2.4）。

### 2.2 菜单/图鉴：只摆拥有过的菜（V4.4）

- 墙上常驻「菜单」木牌（`spg-allbtn`），空店卡里也有「先翻翻菜单」。
- 打开是一本奶油纸册（`spg-allwrap` + `.spg-menubook`）：**只渲染「拥有过」的菜**——现在有库存，或解锁过（吃完了也留着）；
  从没见过的不进 DOM、不占格。每格有旧 12 张实拍产品抠图、名称、状态（`在架上` / `解锁了 · 吃完了`）、稀有度色点、`×N` 库存药丸。
- 菜单顶栏仍是 `已解锁 X / 12`；X 是图鉴解锁数，卡片数 = 拥有过的数量（可能少于 X：解锁但没库存的会显示 `吃完了`）。
- 一个都没解锁时显示空菜单引导（🍽️「菜单还是空的」+「去做一轮番茄钟 ›」），不再摆 12 张灰图。
- **错位灰框 bug**：旧 `.spg-slot:after` 是像素版斜向扫光的几何（`left:-30%;top:-60%;width:70%;height:180%;rotate(8deg)`）；
  V4 的「未见过/吃完了」标签曾直接复用这个 `:after`，只改文字没重置几何 → hover 时变成歪斜灰框。V4.4 修法：
  未见过不进菜单；`吃完了` 改成真实的 `.spg-slot-seen` 角标（贴右上角）；V4 菜单里 `.spg-slot:after` 彻底 `content:none`。
- 点任一格 → 关菜单、开详情；点击遮罩/「合上」关闭；切走页签或关面板自动合上（`50-panels-core.js` 的 `which` 副作用）。
- 12 块「有货木牌」仍在柜台正面：**只挂有货**的契约不变（测试与旧行为都保留），宽度 19 → 50px、高 60px，
  两行排字（4 字拆 2+2）、**圆角小瓷盘（28px，不裁切包装）**里的实拍小图、**深色 `×N` 数量药丸**（不再是裸数字白块）、
  NEW 角标、稀有度描边/底纹；12 块正好两排。菜单格的库存角标也统一成 `×N`。
- 真实点击修复：`.spg-scene` 为 `pointer-events:none`，菜单（`.spg-allbtn`）、状态气泡（`.spg-chefsay`）等必须各自
  `pointer-events:auto` 才能被真实鼠标命中；V4.3 补上并加 `document.elementFromPoint` 命中回归（V4.4 随换装按钮移除，
  命中清单只剩菜单/木牌/气泡）。

### 2.3 详情卡：把一道菜讲清楚

- 大图 78px（稀有度描边/光晕）+ 名称 + 品类/库存 + 效果胶囊 + **风味描述**（`CATALOG.desc`，旧档/夹具缺字段时前端 `CANTEEN_FLAVOR` 兜底）+ 图鉴进度。
- **合成入口回到详情卡内**：3 份同类可换时显示 `3 份换 1 份 → 稀有/史诗/传说` 与目标预览（优先未解锁，与 `core/wheel.js` 一致）；
  不再是被场景盖住的隐形按钮。`core/wheel.js` 的规则、请求体、toast 文案未改。
- 唯一传说确认、喂食/放桌上、禁用态、失败提示全部保留；`.spg-note` 改为贴在操作栏上方的可见浮层。

### 2.4 鲨猪状态 ≠ 厨师状态：厨师只负责卖东西

**2026-12-15 纠正**：饿晕/好饿/好渴/好饱是**鲨猪**的状态，不是厨师的。厨师奶蛙不再有 `mood-*` 表情，
始终正常、开心地站在柜台后卖东西；鲨猪状态只通过「顶栏徽章 + 明确写鲨猪的气泡 + 场景调色」表达：

| 鲨猪状态 | 顶栏徽章 | 状态气泡（`spg-chefsay`） | 可点行为 | 厨师奶蛙 |
|---|---|---|---|---|
| `faint` | 昏迷 | 「鲨猪饿晕了…」+「点一份吃的 ›」；场景略降饱和 | 选中一份有货零食（没有则饮料） | 不受影响，继续营业 |
| `hungry` | 好饿 | 「鲨猪肚子咕咕叫…」+「点一份吃的 ›」 | 同上 | 同上 |
| `thirsty` | 好渴 | 「鲨猪好渴呀…」+「点一份喝的 ›」 | 优先选有货饮料 | 同上 |
| `full` | 好饱 | 「鲨猪吃不下啦」（不催、不拦，喂食照常） | — | 同上 |
| `ok` | 无 | 不冒泡（保持画面安静） | — | 同上 |

- `mood` 仍由服务端 `moodNow` 决定（客户端只读）；`.spg-mood` 徽章与 `.spg-scene.mood-*` 场景调色保留。
- 气泡 `aria-label` 为「状态提醒：鲨猪…」；点气泡仍只是调用既有的 `setSelected(key)`，不新增任何服务端动作。
- `.spg-chef` 上不再有 `mood-faint/hungry/thirsty/full`；测试显式断言 `!one('.spg-chef.mood-faint')` / `!one('.spg-chef.mood-full')`。
- 喂食飞行时 `.spg-chef.bite` 触发一次 0.42s 的「啊呜」缩放/前倾；这是喂食反馈，不是心情。
- 厨师样式（`clay/ink/flat/chibi`）在每次点开食堂时随机固定一套，只改 `data-chef-style` 与图片，不影响鲨猪状态与任何业务数据。

### 2.5 转盘与中奖

- 保留 190px 盘面、65px 图标半径、指针/中心钮/分隔线几何（`wheelFaceSvg` 一行未改，几何断言全过）。
- 新增：木牌抬头「今日吃点什么？/ 转盘正在转…/ 抽到啦」+ 副标题；转盘舞台暗场；木纹/四角铜钉/高光；中奖卡独立结构。
- 中奖卡（`.spg-prize`）：放射光、抽到啦、86px 实拍产品图、名称、稀有度+效果胶囊、风味描述、**唯一**「收下」按钮；
  收下只关弹窗、转盘留着、饭票数即时更新（`饭票 ×0` 断言保留）。
- 12 道菜图标全部使用旧 12 张实拍产品抠图；`foodImg` 三级降级：旧 `/pic/<key>.png` → V4 手绘贴纸（`/canteen/art/food/`）→ emoji。

### 2.6 空店与浮层

- 空店不再是一块黑底遮罩：保留小店场景，在柜台前放奶油纸卡（🥣 空碗）：
  「食堂空空的」+「去赚第一份 →」（原有行为：切番茄钟）+「先翻翻菜单」（新）。
- 离线/首次引导/成就/里程碑统一抬成顶栏下的奶油浮层（`z-index:32`），不再被场景压住；关闭/领取逻辑原样。

### 2.7 委托 / 日记：V4 手账风 + 与食堂同宽同高（V5.2：日记已搬到 V5 家，此处保留历史）

**2026-12-15 用户要求**：委托和日记全面升级；两个页签的面板长度不要变来变去，和食堂首页一致。

- **同宽同高**：`50-panels-core.js` 里食堂三页签统一 `340` 宽、同一个 `canteenH`（可用空间内 `340~500`，实测 344×470 含阴影边）；
  委托/日记不再 380 宽、不再按内容 `auto` 高度。切「食堂 / 委托 / 日记」时面板尺寸完全不动，像同一间店的三块木牌。
  三页共用同一条 V4 木梁（标题 + 饱食/水分 + 三枚页签），只换下方内容。
- **委托**（`80-canteen.js` + 32 CSS）：木框布告栏 + 奶油纸条（和纸胶带、勾选框、进度/奖励/领取/去食堂/去专注、要动脑缎带、
  已收下红章、doneLine 板底提示）+ 展开对话纸（`鲨猪想听你讲`、题面、左右气泡、思考态、`讲讲看` 输入、`戳醒/收下`、自动滚到最新）。
  空态 / 全领完态有完整插画与「回食堂看看 ›」。`/quests/*` 请求、文案、完成/领取/对话状态机一行未改。
- **日记**（`82-diary.js` + 32 CSS + `core/diary.js` + `adapters/dsh/diary-llm.js`）：V4.4 按用户「太矫情了，改得有趣一点」整体换风格——
  「鲨猪的碎碎念」：🐷 页眉 + 星期/风格贴纸/已记 N 笔；手账纸换成点阵纸 + 彩色和纸胶带 + 猪猪贴纸 + 撕页日历日期贴纸 +
  `▸` 碎碎念列表 + `🐷 记完啦` 小贴纸 + 橙色圆钮翻页；空页在纸外贴一张摸鱼贴纸（没写，可能去摸鱼了 🐟）；生成中写「鲨猪正在咬笔头…」。
  纸面 textContent 仍保持「空页只有日期 + 箭头」（贴纸/胶带/今日都是伪元素或纸外节点），`已记 N 笔` 只数有正文的条目。
  内容侧：40 条模板全部改成吃货/吐槽/自嘲口吻（`lyric` 也自己拆台），AI 系统提示词同步（禁止深情独白、要求让人嘴角上扬）；
  九种风格、配比、同风格不连续、十条闸门、翻页/惰性生成/延迟显示契约不变。
- **V4.5 修正**：V4.4 曾给正文第一段加「荧光笔」高亮；用户翻看时以为选中/坏了一行，已移除 `.spg-diary-p:first-child` 背景，所有段落统一。
- **测试**：旧行为断言保留，更新尺寸/贴底/空页契约（空页新增「纸外摸鱼贴纸」断言、正文仍为空），新增「委托/日记与食堂同宽同高」
  「真实点击可达」「×N 药丸 / 大图不裁切」「菜单只摆拥有过的」「吃完了角标贴正 + 旧扫光关闭」等断言。

### 2.8 真实点击审计（合成 click 测不出来的坑）

- `.spg-scene` 整层 `pointer-events:none`（让木牌以外的场景不挡宠物/桌面），因此所有需要真实点击的场景内控件必须显式
  `pointer-events:auto`：木牌、菜单、状态气泡。V4.2 漏了后三者 → 用户真机点菜单/换装没反应；V4.3 修复，V4.4 移除换装按钮。
- harness 用 `document.elementFromPoint(中心点)` 断言「命中自身或子元素」：菜单、木牌、状态气泡；并检查木牌 `×N`
  与图片 `object-fit:contain`，避免「合成 click 全绿、真机点不动」再次发生。

## 3. 外显带宽：100× 口径

把「外显能力」定义成可数的**外显带宽**：

```
外显带宽 = 内容项 × 每个内容项可区分的状态 × 承载触点 × 鲨猪状态提醒 × 厨师样式
```

| 口径 | 改造前 | V4.2 | 说明 |
|---|---|---|---|
| 食材 × 状态 × 触点 | 12 × 2（有货/选中）× 2（木牌/详情）≈ 48 | 12 × 6（未见过/已解锁/在架上/选中/NEW/可合成）× 6（木牌/菜单/详情/转盘/中奖/飞食）≈ 432 | 9× |
| 鲨猪状态提醒（徽章 × 气泡 × 场景调色；不画在厨师脸上） | 1（只有标题徽章，5 档共用） | 5 × 3 通道 = 15 | 15× |
| 厨师样式（每次打开随机一套） | 1（固定像素主厨） | 4（黏土 3D / 手绘绘本 / 扁平贴纸 / Q 版手绘） | 4× |
| **合成外显带宽** | **≈ 53** | **≈ 432 × 15 = 6,480（不计厨师样式）；计入 4 款 ≈ 25,920** | **按最保守口径（不计厨师样式）也 >100×** |
| 线上真实档能看见的食材 | 3/12 | 12/12 | 4×；空店 0 → 12 |
| 设计过的外显场景（27 项清单：木牌/详情/空店/转盘/中奖/合成/图鉴/未见过/吃完了/5 鲨猪状态提醒/4 厨师样式/委托布告栏/日记手账/饭票 0·有/喂食/传说确认/离线/引导/成就/里程碑/坏档/NEW） | 8/27（其余复用或不可见） | 27/27 | 3.4× |

> 口径说明：6,480+ 是**设计可承载的组合数**，不是「用户看到了 6480 个界面」；它的意义是
> 任何一道菜、任何一种状态、任何一种鲨猪状态/厨师样式组合都已有对应视觉，不再靠临时贴样式。
> 真实用户收益用另外四项硬指标衡量：可见内容 3→12、空店 0→12、合成按钮从不可见→可见、
> 主场景 DOM 857→112、木牌点击宽 19→50px。

## 4. 素材与可维护性：换美术不改逻辑

### 4.1 资产管线（全部可复现）

| 产物 | 源 | 工具 | 约束 |
|---|---|---|---|
| **主视觉** `assets/food/<key>.png` ×12 | 旧实拍/参考（`dsh-pet-kit/refs/food` 10 张 + 玉米/火锅 prompt） | 2026-11-14 旧脚本 `food_art.py`/`food_gen.py`（已产出，本轮不重跑） | 256×256 RGBA 透明 PNG、99~179KB、带品牌包装；`/pic/` 路由 |
| 底图 `assets/canteen/bg-dusk.jpg` | `design/canteen/prompts/bg-dusk.txt` | `design/canteen/gen.mjs`（Seedream 5 Pro，参考 `assets/travel/room.jpg` 锁画风） | 800×1000、≤400KB |
| 奶蛙厨师 `assets/canteen/chef/{clay,ink,flat,chibi}.webp` ×4 | 用户 `奶蛙.png` → `design/canteen/refs/naiwa.png`；`design/canteen/prompts/chef-naiwa-*.txt` → `design/canteen/generated/naiwa-*.jpg` | `design/canteen/gen.mjs --plain --ref design/canteen/refs/naiwa.png` → `design/canteen/build-chef.py`（品红抠图 + 统一 520×600 画布 + WebP） | 520×600、带 alpha、33~51KB/张；4 款底边对齐、水平居中；换装不跳位 |
| 兜底贴纸 `assets/canteen/food/<key>.jpg` ×12 | `design/canteen/foods.json` | `design/canteen/gen-foods.mjs` → `design/canteen/build-assets.py` | 256×256、单张 ≤60KB；仅旧 `/pic/` 404 时用 |
| 设计稿 | — | `design/canteen/mock.html`、`design/canteen/generated/contact-sheet.jpg` | 仅供评审，不进运行时 |

- Key 只从环境变量 `ARK_IMAGE_KEY` 或仓库外 `D:/pet/.ark-image-key` 读取，不进版本库。
- 新增一道菜：`core/economy.js` 加一行（含 `desc`）+ 放一张 256×256 透明 PNG 到 `assets/food/<key>.png`（旧链路 `/pic/` 直接可用）；
  想再加手绘兜底才需要 `design/canteen/foods.json` + 生成；**不用改** 木牌、菜单、详情、转盘、奖品卡、飞食叠层渲染。
- 新增/更换厨师样式：写 `design/canteen/prompts/chef-naiwa-<style>.txt` → `gen.mjs --plain --ref design/canteen/refs/naiwa.png` → `build-chef.py`，
  在 `JOBS`、`CANTEEN_CHEF_STYLES`、路由白名单里登记；随机池自动多一档。**厨师不再按鲨猪心情出图**。
- 鲨猪状态文案：只改 `CANTEEN_MOOD_SAY`（5 状态 → 气泡/可点行为）；状态来源仍是 `core/mood.js`，不碰业务。
- 换底图：替换 `assets/canteen/bg-dusk.jpg`，柜台线比例在 `80-canteen.js` 的 `0.617` 一处；前景自动跟同图裁切；奶蛙高度由 `counterY` 自适应。

### 4.2 路由与降级

- 主视觉走既有 `GET /sharkpig-games/pic/<key>.png`（`assets/food/`，无新路由、不改旧链路）。
- `GET /sharkpig-games/canteen/art/*` 只认三段白名单（`adapters/dsh/canteen-art.js`）：
  `bg-dusk.jpg`、`chef/{clay,ink,flat,chibi,ok,faint,hungry,thirsty}.webp`、`food/<key>.jpg`（兜底贴纸）；
  非法名/穿越/扩展名一律 404；MIME 按扩展名（`image/jpeg` / `image/webp`）、`cache-control: public, max-age=86400`。
  其中 `ok/faint/hungry/thirsty` 是 4 款样式的**旧名兼容别名**（字节一致：ok=clay、faint=ink、hungry=flat、thirsty=chibi）。
- 降级链：`foodImg` 先取旧 `/pic/<key>.png` → 404 时取 `.../canteen/art/food/<key>.jpg` → 再失败才 emoji；
  奶蛙厨师先取当前样式 `<style>.webp` → 404 时退到对应旧名别名（V4.1 旧进程白名单只认旧名；随机样式也能显示）→ 再失败回 `clay.webp`；
  底图失败时 `.spg-scene` 仍有暖木渐变兜底，木牌/详情/转盘照常可用。
- 无换装按钮、不写 `localStorage`：每次点开食堂随机固定一套（关掉再开重摇、避开上一次）；截图夹具用 `?chef=ink` / `window.__spgChefStyle` 强制。
- 不引入任何运行时依赖；生成工具不随插件发布（`package.json` 的 `files` 不含 `design/`）。

### 4.3 素材盘点与最终取舍（2026-12-14 用户指定：主视觉用旧 12 张）

仓库里确实早就有 12 张食材图，而且它们**没有被删、也没有被覆盖**；V4.1 按用户决定把主视觉切回旧 12 张：

| 素材 | 位置 | 来历 | 形态 | 现在的用途 |
|---|---|---|---|---|
| **旧 12 张（主视觉）** | `assets/food/*.png`（99~179KB/张） | 2026-11-14 生成，commit `98666df`（0.2.0）；由 `dsh-pet-kit/scripts/food_art.py`、`food_gen.py` 从 `dsh-pet-kit/refs/food`（10 张参考照片，缺玉米/火锅）生成 | 实拍产品抠图：256×256 透明 PNG、带真实包装/品牌（乐事、老坛酸菜、怡宝、霸王茶姬、瑞幸、东方树叶……） | **木牌、12 格菜单、详情、转盘、中奖卡、飞食叠层的主图**（`/pic/`） |
| 新 12 张（兜底） | `assets/canteen/food/*.jpg`（8.9~15.8KB/张） | 2026-12-14 生成，commit `2a506e5`；源图 `design/canteen/generated/` | 暖色手绘贴纸：去品牌、统一笔触、奶油纸底 | 仅旧 `/pic/` 加载失败时作第二级兜底；保留但不主用 |
| 旧中间产物 | `dsh-pet-kit/out/food-src/`、`out/food-magenta/` | 旧脚本的绿幕/品红原图目录 | 已不存在（只剩最终 `assets/food` 与脚本） | — |
| 旧快照 | `deploy-clean2/assets/food/` | 2026-12-03 部署副本 | 与 `assets/food` 相同的 12 张 | — |
| 奶蛙厨师 4 样式 | `assets/canteen/chef/{clay,ink,flat,chibi}.webp` | 2026-12-15 生成：用户 `奶蛙.png` → `refs/naiwa.png` → `prompts/chef-naiwa-*.txt` → Seedream（`--plain --ref`）→ `build-chef.py` 品红抠图/统一画布 | 520×600 透明 WebP，33~51KB/张 | 场景主厨：**奶蛙**戴厨师帽/围裙、举木勺/端小盘菜站柜台后卖东西；4 款可换装 |

![旧 12 张实拍抠图 vs 新 12 张手绘贴纸](../design/canteen-v4/food-old-vs-new.png)

![奶蛙厨师 4 款样式：黏土 3D / 手绘绘本 / 扁平贴纸 / Q 版手绘](../design/canteen-v4/naiwa-chef-styles.png)

**取舍变化**：
- V4 初版为了统一绘本语言曾用新 12 张手绘贴纸作主视觉；用户明确要求“我要用旧的”，V4.1 把主视觉切回旧 12 张实拍产品抠图
  （更真实、品牌辨识度高，和“猪猪食堂”的日常感一致）；新 12 张只保留为加载失败时的兜底，不删除、不浪费。
- V4 初版的主厨是矢量鲨猪，V4.1 是粉色小猪厨师；用户 2026-12-15 明确“要一只厨师猪，不是鲨猪”，随后提供 `奶蛙.png` 指定用奶蛙；
  V4.2 因此把主厨整体换成**奶蛙**，并做 4 款样式（默认黏土 3D，最接近原图；另有手绘绘本/扁平贴纸/Q 版），点「换装」可切换。
- 同时纠正状态归属：**饿晕/好饿/好渴/好饱是鲨猪的**，不再画在厨师脸上；厨师保持正常营业，鲨猪状态只走徽章 + 写「鲨猪…」的气泡 + 场景调色。
- V4.3（2026-12-15 真机反馈）：修好菜单/换装/状态气泡的真实点击；有货木牌改 28px 圆角小瓷盘 + `×N` 药丸（不再裁切/白块）；
  委托/日记升级成 V4 手账风，并与食堂统一 340 宽、同高。
- V4.4（2026-12-15 真机反馈）：取消换装、每次点开随机固定一套；菜单只摆拥有过的菜（空菜单有引导），修掉错位斜灰框（旧扫光 `:after` 复用）；
  日记彻底去矫情——UI 改「鲨猪的碎碎念」贴纸/胶带/摸鱼贴纸，模板池与 AI 提示词改吃货/吐槽/自嘲口吻。

> 检索范围：`D:\pet` 全树、git 全历史（含删除记录）与 reflog、DSH profile、`refs/food`、`food-src`/`food-magenta` 输出目录、
> 用户目录与 `%TEMP%`；除上述旧 12 张、新 12 张、10 张参考照及 `deploy-clean2` 副本外，没有发现另一组“以前生成的 12 张食堂插画”。
> 旧脚本里 `food_art.py` 的绿幕卡通中间产物未落盘/未入库；仓库里落地的旧素材是 `food_gen.py` 的实拍产品抠图。

## 5. 代码地图

| 文件 | 职责 |
|---|---|
| `lib/client/parts/32-canteen-v4.js` | V4 独立样式（`<style id="sharkpig-games-canteen-v4-css">`，晚于 `PANEL_CSS` 注入）+ `CanteenChef`（奶蛙 4 样式位图 + 预加载）+ `CANTEEN_CHEF_STYLES` + `CANTEEN_MOOD_SAY`（鲨猪状态文案）+ 木牌/菜单 `×N` 药丸 + **委托布告栏/对话纸 + 日记 V4.4 贴纸风样式** + 菜单空态/`吃完了` 角标 + 兜底表 + 名称折行 |
| `lib/client/parts/80-canteen.js` | 场景/奶蛙厨师/木牌/菜单（**只摆拥有过的菜** + 空菜单态）/详情/鲨猪状态气泡/空店/转盘节点；**委托布告栏、纸条、对话纸、空态/全领完态**；`chefH` 按柜台高度自适应；空店隐藏厨师；厨师不挂 `mood-*` |
| `lib/client/parts/82-diary.js` | 日记页：一页一天 + 翻页/惰性生成契约；V4.4「鲨猪的碎碎念」页眉（星期/风格贴纸/已记 N 笔，放在纸外）、日期贴纸、`记完啦` 贴纸、纸外摸鱼空页贴纸；纸面保持空页只有日期+箭头 |
| `lib/client/parts/20-build-core.js` | `foodPic` 主视觉走旧 `/pic/<key>.png`（夹具可 `__spgPicBase` 覆盖）；`foodFallbackPic` 走 V4 手绘贴纸；`foodImg` 三级降级 |
| `lib/client/parts/50-panels-core.js` | 注入 V4 样式；**每次点开食堂随机固定一套 `chefStyle`**（无换装/无 localStorage；`__spgChefStyle` 强制；关掉再开重摇并避开上一套）；离开食堂/切页签合上菜单与转盘；**食堂/委托/日记统一 340 宽 + 同一 `canteenH`**；对话自动滚到最新；`__wantMenu` / `__wantCanteenTab` 夹具钩子 |
| `core/diary.js` | 九风格模板池（V4.4 全部改写为吃货/吐槽/自嘲口吻，含 `lyric` 自己拆台）；事实/插槽/`when`/优先级/闸门不变 |
| `adapters/dsh/diary-llm.js` | 主编系统提示词：V4.4 加入「别矫情、有趣、吃货/吐槽/自嘲、禁止深情独白」；硬规矩与示例同步 |
| `adapters/dsh/canteen-art.js` | 白名单静态图路由（从 `routes.js` 拆出）：底图 / 奶蛙 4 样式 WebP / 兜底贴纸 |
| `core/economy.js` | 12 道菜补 `desc`（随 `catalogView()` 自动投影到 `/state.catalog`，无需改 snapshot） |
| `test/integration/canteen-assets.test.mjs` | 6 项：旧 12 张主视觉、兜底贴纸、奶蛙 4 样式、底图预算、路由白名单/穿越/MIME、catalog 描述 |
| `test/harness/test.js` | 184 条：基线 162 + 新增 22（奶蛙位图非鲨猪、**每次点开随机固定一套/无换装/无 localStorage**、厨师不跟着鲨猪饿晕/吃撑、**菜单只摆拥有过的**、空菜单引导、`吃完了` 角标贴正 + 旧扫光关闭、木牌尺寸、详情风味/图鉴、合成在详情内、转盘抬头、中奖卡信息、喂食主厨张嘴、**真实点击命中**、`×N` 药丸/大图不裁切、**委托/日记与食堂同宽同高**、固定高度 footer 贴底、**空页纸外摸鱼贴纸**） |
| `design/canteen/refs/naiwa.png`、`generated/naiwa-*.jpg`、`prompts/chef-naiwa-*.txt`、`build-chef.py` | 奶蛙参考图 / 4 样式源图 / 提示词 / 可复现构建脚本 |
| `design/canteen-v4/` | 基线/V4 真机截图（660×920 @2x；短屏 500×640）+ `before-after-rich.png`、`food-old-vs-new.png`、`naiwa-chef-styles.png`、`v4-signs-detail.png`、`v4-chef-{ink,flat,chibi}.png`、`v4-menu{,-seen,-empty,-rich}.png`、`v4-quests{,-grow,-talk,-empty,-done}.png`、`v4-diary{,-empty}.png`、`v4-short-quests.png`、`v4-short-diary.png` |

## 6. 验证记录（2026-12-14 / V4.5 更新于 2026-12-15）

- 前端真机 harness：**184/184** 通过（基线 162 + 新增 22；含「奶蛙位图非鲨猪」「每次点开随机固定一套 / 无换装 / 无 localStorage」、
  「厨师不跟着鲨猪饿晕/吃撑」「菜单只摆拥有过的」「吃完了角标贴正 + 旧扫光关闭」「空页纸外摸鱼贴纸」「真实点击可达」
  「×N 药丸/大图不裁切」「委托/日记与食堂同宽同高」「固定高度 footer 贴底」；无头 Chrome + 真 React，`test/harness/index.html`）。
- 核心单测：**618/618** 通过（含日记模板池 51/51；旅行 V3.1 与打鲨猪）。
- 素材/路由：**6/6** 通过（`node --test --test-isolation=none test/integration/canteen-assets.test.mjs`）。
- `test/client`：**114/114** 通过（含旅行面板源码守卫与 `/pic/` 飞食 URL 断言）。
- 全量 `npm test`：**813/813** 通过（V4.5 分支；含旅行 V3.1/V3.2、打鲨猪、素材/路由 6 项）。
- 路由实测（旧进程，V4.4 未改服务端）：旧主视觉 `/pic/snack.corn.png` 200 `image/png`；`chef/{ok,faint,hungry,thirsty}.webp` 200 `image/webp`（旧名别名）；
  `clay/ink/flat/chibi.webp` 仍 404，客户端按样式回退；`/state.catalog['snack.corn'].desc` 已带风味。
- 线上 3080（V4.5 客户端上线）：live client `d1ba5b31…`（980268B，与仓库一致）；V4.5 只删一段 CSS + 文档/截图
  （V4.4 的客户端与日记模板改动在同一构建里），服务端无需 reload；用户存档未动（faint / 1 票 / 4 解锁 4 库存）。
  浏览器需 `Ctrl+Shift+R` 强刷一次以换新客户端脚本。
  待并行旅行/打鲨猪 WIP 提交后跑 `deploy.ps1` 即切到新白名单直连 `<style>.webp`（别名保留作兼容）。
- 真机截图（`design/canteen-v4/`）：
  `before-after-rich.png`、`food-old-vs-new.png`、`naiwa-chef-styles.png`、`v4-signs-detail.png`、`v4-chef-{ink,flat,chibi}.png`（随机样式，`?chef=` 强制）、
  `v4-menu / v4-menu-seen / v4-menu-empty / v4-menu-rich`（只摆拥有过的；吃完了角标；空菜单；全量菜单）、
  `v4-quests{,-grow,-talk,-empty,-done}.png`、`v4-diary{,-empty}.png`（V4.4 贴纸风 + 摸鱼空页）、`v4-short-quests / v4-short-diary`；
  `base-rich / base-empty / base-wheel / base-sel`（改造前）对比
  `v4-rich / v4-empty / v4-sel / v4-exchange / v4-wheel / v4-prize / v4-live-faint / v4-full / v4-hungry / v4-thirsty / v4-short / v4-short-menu / v4-short-empty`。
- 实测对比（同 3080 状态夹具、同视口 1262×704、CDP 读取）：
  - 面板：286×406 → 344×470；木牌宽 19 → 50（高 60）；主场景 DOM 857 → 112（-87%）。
  - 真实档可见：木牌 3 块；菜单只摆 3 张拥有过的卡（此前 12 张里 9 张灰图）；空菜单显示引导；旧主视觉加载 3/3（木牌）。
  - 真实点击：`elementFromPoint` 命中菜单 `SPAN.`/木牌 `IMG.`/状态气泡 `SPAN.spg-chefsay-t` 全为自身或子元素（`true`）；
    木牌数量 `×1`、瓷盘 28px；紧凑 46×38（瓷盘 16px）；极小 44×33 只留文字。
  - 主厨：`img.spg-chef-img`（520×600 WebP，无 SVG）；首次打开随机一套（4 款之一）；关掉重开换一套且避开上一套；同一次打开内不换；
    无 `.spg-chefstyle` / 无 `sharkpig-games:chef-style`；`__spgChefStyle` 可强制。
  - 鲨猪状态：`faint` 时厨师仍 `spg-chef`（无 `mood-faint`），气泡「鲨猪饿晕了… / 点一份吃的 ›」；`full` 时气泡「鲨猪吃不下啦」。
  - 菜单角标：`吃完了` 用真实 `.spg-slot-seen`（贴卡片右上角，落在卡片矩形内）；`.spg-slot:after` 计算值为 `none`；无 `.spg-slot.unseen`。
  - 三页同尺寸：食堂/委托/日记均 344×470；委托三张纸条在 470 高下完整可见、footer 贴板底；短屏日记正文区与翻页/贴纸不再叠字。
  - 合成：基线按钮 y=185（视觉上在标题/场景后面）→ 新 y=537（详情卡内）。
- 待跑/未在本轮执行：`test/run.ps1` 宿主段 114（需要 staging 宿主与存档隔离，避免干扰并行的旅行/打鲨猪工作）；
  本改动不碰宿主业务逻辑。

## 7. 明确不做 / 保持不变

- 不改 `core/canteen.js` 数值、`core/wheel.js` 规则、`/feed` `/meal` `/exchange` 请求与响应、存档结构。
- 不改 `SPEC-A1~A7`：喂食任何相位都有演出、发奖先落状态、面板 ≤800ms 打开等。
- 不改 `SPEC-C6`：`display.scale` 仍是唯一尺寸来源；食堂面板宽是 UI 容器，不是宠物尺寸。
- 不引新依赖、不改 `dsh-pet` 本体、不碰用户存档；`/pic/` 旧路由保留兼容，并恢复为食材主视觉。
- 木牌只挂有货（`owned` 契约）；菜单只摆拥有过的菜（有库存或解锁过），未解锁的不露图（V4.4 用户要求）；不再要求 12 道全挤出场景。
- 主厨是用户指定的**奶蛙**（黄色圆身/大绿眼/奶油肚皮 + 厨师帽/围裙/木勺/小盘菜）；不是旅行鲨猪，也不是之前的小猪厨师；
  4 款样式，**每次点开食堂随机固定一套**（V4.4 起无换装按钮、不写 localStorage；默认不再固定 clay）。
- 菜单**只摆拥有过的菜**（有库存或解锁过）；未见过的不进 DOM；解锁但吃完了显示 `吃完了` 角标；空菜单有引导。
- 日记 V4.4 走「鲨猪的碎碎念」有趣路线：贴纸/胶带/摸鱼空页；模板池与 AI 提示词同步去矫情（吃货/吐槽/自嘲）；
  九风格/配比/闸门、`/diary/compose` 契约、空页「纸上只有日期+箭头」契约不变。
- **厨师不承载鲨猪状态**：`饿晕/好饿/好渴/好饱` 只通过顶栏徽章、写「鲨猪…」的状态气泡、场景调色表达；厨师的 `mood-*` 类已移除。
- 历史像素函数（`canteenArtSvg` / `canteenCounterSvg` / `bentoBoxSvg` 等）暂留作回退素材，后续可单独清理；
  本轮的 DOM 已不再引用它们。

## 8. 回滚

- 纯前端外显：`lib/client/parts/32-canteen-v4.js`、`80-canteen.js`、`20-build-core.js`、`50-panels-core.js`、`test/harness/test.js`、`test/harness/shot.html`、`test/integration/canteen-assets.test.mjs`、`lib/client.js`、`lib/client-build.json`。
- 新素材/路由：`assets/canteen/`（含 `chef/`、`food/`、`bg-dusk.jpg`）、`design/canteen/`（refs/prompts/生成源图/build 脚本）、`adapters/dsh/canteen-art.js`。
- 回滚后 `node scripts/build-client.mjs` 重建；`/pic/` 旧素材与旧木牌逻辑仍在，不会丢功能。
- 若只想改回手绘贴纸主视觉：`20-build-core.js` 里把 `foodPic` 指向 `/canteen/art/food/`、`foodFallbackPic` 指向 `/pic/`，重建即可（两套素材都在）。
- 若想恢复「厨师随鲨猪心情变表情」的旧交互：需要重新生成 `chef` 的 mood 图，并把 `CANTEEN_MOOD_SAY` 文案里的「鲨猪」改回第一人称；**V4.2 起默认不做**（用户明确要求状态归鲨猪）。
- 若想恢复「换装按钮」：`50-panels-core.js` 的随机 effect 换回 localStorage 偏好 + `80-canteen.js` 的 `.spg-chefstyle` 按钮 + 32 CSS 即可（4 款素材与别名都在）；
  **V4.4 起默认不做**（用户明确要求取消）。
- 若想回退日记语气：`git` 里 V4.3 及以前的 `core/diary.js` 模板与 `adapters/dsh/diary-llm.js` 提示词仍在；但注意旧模板偏文艺、用户已明确嫌矫情。
