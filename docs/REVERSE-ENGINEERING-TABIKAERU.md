# 逆向分析：`lvxingqingwa.apk`

> 只做本地只读静态分析，不重新分发原包、不搬运美术/音频/文本。  
> 分析对象哈希固定为 `c27280a17525e28639815cc1d03e37f743ad5eb166eea17ad58f13af1d2896b6`。  
> 本文把可复用的“设计规律”与不可复用的“原作表达”分开写；代码结论均为我们自己的整理，不是原工程源码。

---

## 0. 结论先行

这不是一个“从零自研”的 Unity 小游戏，静态特征仍然是《旅行青蛙》原包的改包/自定义构建：

- 包名仍是 `jp.co.hit_point.tabikaeru`，版本 `1.0.7 (1056)`；
- 仍是 Unity 5.6.1f1 + Mono（`Assembly-CSharp.dll`，不是 IL2CPP）；
- 仍带原作的 `Tabikaeru.sav`、`Picture`、`#旅かえる`、日文 UI、官方 URL；
- 仍带 AdMob / Unity IAP / WebView；
- 只签了 v1，没有 v2/v3；证书也不是官方发布链。

**所以：可以研究它的结构与交互，但不能把它的代码、美术、音频、文案搬进我们的项目，更不能分发这个改包。**  
下面只提炼“值得学的机制与视觉语言”，并给出我们自己的实现方案。

---

## 1. 包体与运行时事实

| 项 | 观察 |
|---|---|
| 文件 | `lvxingqingwa.apk`，93,064,672 bytes |
| SHA-256 | `c27280a17525e28639815cc1d03e37f743ad5eb166eea17ad58f13af1d2896b6` |
| 签名 | 仅 APK v1；1 个 signer；无 v2/v3/v3.1；无 source stamp |
| 证书 SHA-256 | `a40da80a59d170caa950cf15c18c454d47a39b26989d8b640ecd745ba71bf5dc` |
| 包名/版本 | `jp.co.hit_point.tabikaeru` / `1.0.7` / `1056` |
| SDK | minSdk 16，targetSdk 26 |
| 引擎 | Unity **5.6.1f1**，Mono 运行时；非 IL2CPP |
| ABI | 仅 `armeabi-v7a` + `x86`；无 arm64 |
| 应用组件 | `net.gree.unitywebview.CUnityPlayerActivity`、Google Play Billing、AdMob `AdActivity`、`lock.hacks.WebActivity` |
| 权限 | INTERNET、ACCESS_NETWORK_STATE、VIBRATE、BILLING |
| 托管程序集 | `assets/bin/Data/Managed/Assembly-CSharp.dll`，376,320 bytes；400 个类型、2,482 个方法、1,836 个字段 |
| MVID | `1c2cac9e-e041-4b86-baee-ef9192351e44` |
| Unity 资源 | `assets/bin/Data/` 下 382 个文件；505 张 Texture2D；项目 6,396 个序列化对象 |
| 原生库 | `libunity.so` 约 18.3 MB（v7a）/22.5 MB（x86）、`libmono.so` 约 3.7 MB；没有 libil2cpp |

这套组合的含义：

- 旧 Unity 5.6 + Mono，托管 DLL 可读，**没有 IL2CPP 混淆/加固**；
- 32 位-only，现代 64 位 Android 设备兼容性差；
- targetSdk 26，远低于当前商店要求；
- v1-only 签名，不能防篡改，也不符合现代 Android 的签名要求；
- 资源是 Unity 序列化资产，UI 和贴图可以被静态读取——这也是它容易被改包的原因。

---

## 2. 代码架构

`Assembly-CSharp.dll` 里的高层结构非常“老 Unity 项目”：

```
SuperGameMaster (跨场景单例/静态入口)
├── GameMaster            场景切换、淡入淡出、保存、生命周期
├── ObjectMaster          场景里的 Frog / CloverFarm / CharaTable / Post
└── UIMaster              面板栈、BlockUI、Fade、返回键、冻结输入
    ├── TravelSimulator   地图图结构、路线、事件、体力、照片
    ├── SaveManager       GameData.sav / Tabikaeru.sav / Picture
    ├── ScriptableDataBase  NodeDB / ItemDB / PictureDB / ...
    └── 各 Panel          Map / TravelResult / Picture / Album / Bag / Mail / Shop...
```

关键类型（静态确认）：

- `TravelSimulator`：`Proc`、`StandByTravel`、`GoTravel`、`getDNode`、`MoveCheck`、`Dijkstra`、`getDetour`、`getGoal`、`getStart`、`getItem`、`getEvt`、`restCheck`、`getBagItemEffect`、`get_UndevelopedArea`。
- 嵌套数据：`DNode`（`nodeId/edges_to/edges_cost/nodeType/edges/edges_type/cost/route`）、`Travel`（`cost/route/pathNode/nodeType/edgeRoute/edgeType/edgeCost`）、`Event`（`time/code/val`）。
- `Clover` / `CloverFarm`：三叶草生成、四叶草概率、点击获取、销毁计时。
- `MapPanel`：手动设定 / 半自动散策 / 自动散策；经由点；区域固定/切换；路线结果文本。
- `TravelResultPanel`：路线、事件、HP、照片、特产、印章、三叶草/抽奖券结算。
- `SaveManager`：二进制/序列化双路径，带备份；照片单独存目录。
- `UIMaster`：`blockUI`、`freezeUI`、`freezeAll`、`BackFunc`——典型的面板栈 + 全局冻结。

### 2.1 数据类型与枚举

`Node` 命名空间：

- `NodeType`: `Start(-1)`, `NONE(0)`, `Goal(1)`, `Path(2)`, `Detour(3)`
- `AreaType`: `East(0)`, `West(1)`, `South(2)`, `North(3)`（代码里拼成 `Nouth`）
- `EventType`: `Mountain(0)`, `Sea(1)`, `Cave(2)`, `NORMAL(3)`
- `WayType`: `NONE(0)`, `Mountain(1)`, `Sea(2)`, `Cave(3)`

`Item`：

- `Type`: `LunchBox(0)`, `Amulet(1)`, `Tool(2)`, `Specialty(3)`
- `EffectType`: `HP`, `AREA_DECIDE`, `ITEM_PERCENT`, `WAY_SPEED`, `EVT_WAY`, `FRIENDSHIP`, `TELEPORT`, `FLAG_ITEM`
- `EffectElm`: HP、四区域、道具概率、道路类型、事件类型、旗标等细分

`TravelSimulator.EventCode`：

```
START, GOAL, TimeUp, Arrival, Rest, RestComplete,
Camp, Shortcut, Encount, Picture_Normal, Picture_Tools,
Picture_Unique, Traveler
```

这组事件码就是“旅行日志”的骨架。

---

## 3. 核心玩法：不是计时器，是图 + 事件

### 3.1 地图是图，不是 100 个并列卡片

`DNode` 明确保存：

- `nodeId`
- `edges_to`
- `edges_cost`
- `edges_type`（Mountain/Sea/Cave/None）
- `cost`（从起点到该点的累计）
- `route`（前驱路线）
- `nodeType`（Start/Goal/Path/Detour）

`TravelSimulator` 用 **Dijkstra** 求最短路线，`DetourMax = 3` 允许最多 3 个经由点；`getDetour` / `Permutation_int` 用于绕路组合。  
这解释了为什么它的“目的地”不是一张静态城市卡，而是可以在图上选路、绕路、设置经由点。

### 3.2 三种路线模式

`MapPanel` 的字段和字符串给出三种模式：

| 模式 | 含义 |
|---|---|
| 手动设定 | 玩家选目的地 + 经由点 |
| 半自动散策 | 玩家只选目的地，系统给出路线 |
| 自动散策 | 系统根据当前装备/道具决定目的地 |

“自动散策”是这一套设计的精髓：玩家不必每次做完整规划，背包里的东西会改变“它会去哪”。

### 3.3 旅行过程

高层流程（由 `StandByTravel` / `GoTravel` / `Proc` / `getEvt` / `restCheck` 的调用和字符串推断）：

```
在家 + 有便当
  → 创建旅行事件
在家 + 无便当
  → 创建“放浪”事件（也会出门，但更随机）
已在外
  → 创建“归来”事件

GoTravel:
  起点 → 终点（Dijkstra，可带 detour）
  按边 cost 推进时间
  每段路/节点触发事件：
    Start / Rest / Camp / Shortcut / Encount
    Picture_Normal / Picture_Tools / Picture_Unique
    Traveler / TimeUp / Arrival
  体力耗尽 → Rest(180s) / Camp
  到终点 → Arrival
```

字符串里还有：

- `[TravelSimulator] 在宅中であるため、旅行イベントの再生成を行ないました`
- `「べんとう」がないため、旅行イベントを作成できません`
- `「べんとう」がないため、放浪イベントを作成しました`
- `旅の途中で力尽きました（休憩中）`
- `旅の途中で力尽きました`

这些是“没有便当也能出门，但会变成放浪”的机制证据。

### 3.4 关键平衡常量

从 `Define` 的常量表直接读到：

| 常量 | 值 | 解读 |
|---|---:|---|
| `BASE_HP` | 100 | 初始体力 |
| `REST_TIME` | 180 | 一次休息（秒） |
| `TRAVEL_TIME_MIN` | 60 | 最短旅行时长（秒） |
| `DetourMax` | 3 | 最多经由点 |
| `BASE_PICTURE_PER` | 70 | 基础拍照率（%） |
| `PICTURE_GETMAX` | 4 | 一次旅行最多照片 |
| `FROG_STANDBY_WAIT_MIN` | 300 | 无便当时等待/放浪阈值（秒） |
| `FROG_DRIFTRETURNTIME` | 300 | 放浪最短归来（秒） |
| `FROG_DRIFTRETURNTIME_MAX` | 1800 | 放浪最长归来（秒） |
| `FROG_RESTTIME` | 21600 | 归来后休息（秒，6h） |
| `FROG_RESTTIME_MAX` | 43200 | 最长休息（秒，12h） |
| `CloverGetTime` | 0.4 | 三叶草获取动画（秒） |
| `CloverDestroyTime` | 0.6 | 三叶草销毁动画（秒） |
| `ALBUM_MAX` | 60 | 相册上限 |
| `SPECIALTY_MAX` | 100 | 特产图鉴上限 |
| `MAIL_MAX` | 100 | 邮件上限 |
| `TRAVEL_ITEM_GETMAX` | 10 | 单次旅行道具上限 |
| `FRIEND_VISIT_RNDSEC` | 1800 | 朋友来访检查（秒） |
| `FRIEND_VISIT_RNDPER` | 10 | 来访概率（%） |
| `FRIEND_VISIT_COOL` | 21600 | 来访冷却（秒） |

> 这些是静态常量；个别单位可能被调用方按分钟/秒解释，本文以“秒”为主，具体以实际运行为准。

### 3.5 道具不是“加数值”，是改规则

`Item.EffectType` 的八类效果说明设计意图：

| 效果 | 作用 |
|---|---|
| `HP` | 直接恢复/提高体力 |
| `AREA_DECIDE` | 固定/改变区域 |
| `ITEM_PERCENT` | 提高道具/特产获取率 |
| `WAY_SPEED` | 改变某类道路移动速度 |
| `EVT_WAY` | 改变事件/道路类型 |
| `FRIENDSHIP` | 朋友关系/回礼 |
| `TELEPORT` | 瞬移/捷径 |
| `FLAG_ITEM` | 推进旗标/解锁 |

`EffectElm` 还细分到四区域、三叶草、抽奖券、山/海/洞/普通路、旗标等。  
这就是“便当/护身符/道具”不是纯数值，而是**改路线、改概率、改事件池**。

### 3.6 照片与相册

`EventCode` 里的三种照片：

- `Picture_Normal`：普通
- `Picture_Tools`：道具/工具
- `Picture_Unique`：稀有/唯一

`Define` 里：

- `BASE_PICTURE_PER=70`：基础出图率
- `PICTURE_GETMAX=4`：一次最多 4 张
- `PICTURE_TOOLS_PLUSPER`：道具加成（预置字段）

`PictureCreator` 把角色、背景、相框、日期合成图片；`SaveManager` 保存 `Picture` 目录、`index.sav`、`album_*`、`tmp_*`；`ALBUM_MAX=60`。  
这比“旅行结束给一张静态明信片”更有记忆点，因为照片是**可浏览、可替换、可分享的实物**。

### 3.7 三叶草与朋友

`CloverFarm` / `Clover`：

- 三叶草按正态分布生成（`clover_mu`/`clover_sigma`/`span`）；
- 四叶草有独立概率（`fourLeaf_percent`），ID 固定 `1000`；
- 点击获取 `0.4s`、销毁 `0.6s`；
- 上限极大（`999999`），但实际由田里位置/生成列表控制。

朋友：

- 每 `1800s` 检查一次，`10%` 概率来访；
- 冷却 `21600s`；
- 来访会做 6–8 个动作，留下特产/回礼；
- 回礼可给三叶草（`20`）和抽奖券（`1`，上限 `3`）。

这是“低频、非强制、可错过”的社交，不是每日打卡。

---

## 4. UI / 美术：场景就是界面

### 4.1 两个空间，而不是一堆列表

原作的骨架是：

- **庭院 / 房间**：三叶草、邮件、便当、书桌、背包、相册；
- **旅行地图**：节点、路线、事件、结果。

这个版本把旅行扩成了完整地图/结果/相册面板，但视觉上仍然坚持：

- 场景背景（庭院/室内）本身就是主界面；
- 面板像“放在场景上的纸片/木牌”，不是全屏后台表格；
- 640×960 竖屏，UI 元素集中在屏幕中下部；
- 大量的环境留白，文字很少，靠图标和物品说话。

从 Unity 资源里能直接看到：

- `haikei_niwa` 庭院（石头、池塘、三叶草、木桩、邮箱）
- `back_mainIn` 室内（木柱、阁楼、床、书架、工作台）
- `collection` 一张 2048×1434 的**统一线稿物品表**（食物、水果、工艺品、点心）
- `frog` 五只不同配色的青蛙，同一轮廓/同一表情
- `photo_frame` 相框、`album_dodai` / `zukan_dodai` 相册/图鉴底座

### 4.2 可复用的色彩与线条

从资源主色采样（近似）：

- 庭院：`#e0d1ae`（沙土）、`#8ac161` / `#6dac66`（叶）、`#b5c2ab`（雾石）、`#9b8261`（木）
- 室内：`#bac1c4`（岩壁）、`#e2d5b4`（草/纸）、`#a48971`（木）、`#d5c191`（草席）
- 物品：`#545d4c`（深线）、`#cebe96` / `#8a765f`（纸/木）

规律：

1. **低饱和、低对比**，大面积灰绿/米色；
2. **统一深色描边**（不是无描边扁平插画）；
3. 所有物品共用同一套线宽、同一套高光/阴影语言；
4. 环境色沉、交互物（三叶草、按钮、邮箱）略亮；
5. 角色只用少量配色区分，不改变轮廓。

### 4.3 微反馈

- 三叶草 `0.4s` 获取、`0.6s` 销毁；
- 点击/购买/抽奖/拍照都有独立 SE；
- 面板有 `Fade`、`BlockUI`、`BackFunc`；
- 邮件/照片/抽奖用“盖章/翻页/滚轮”这类实物隐喻。

这些“小时间”比大动画更能制造“它在生活”的感觉。

---

## 5. 哪些是糟粕（不要照抄）

### 5.1 商业化打断

- AdMob Banner/Interstitial + WebView 广告 + `CLOVER_ADD_1..4` IAP + BILLING 权限；
- 广告有独立的 `AdMobManager`、`adLoader`、`waitConnect_Banner/Interstitial`；
- 邮件里会出现“青蛙带回来的传单（广告）”。

对一个以“治愈/陪伴”为核心的游戏，这是最伤气质的部分。**我们的版本不做广告、不做抽卡/体力付费。**

### 5.2 旧技术栈

- Unity 5.6.1f1（2017）；
- targetSdk 26、minSdk 16；
- 仅 32 位 ABI；
- 仅 v1 签名；
- `net.gree.unitywebview` + `lock.hacks.WebActivity`；
- 大量 `Debug.Log` 日文字符串留在发布包。

这不是“复古”，是维护/安全/兼容性债务。

### 5.3 单体架构

- `SuperGameMaster` / `GameMaster` / `ObjectMaster` / `UIMaster` 全局单例；
- 面板之间靠全局状态、`BackFunc`、`BlockUI` 互相知道；
- 业务逻辑和 MonoBehaviour 生命周期绑死；
- 没有可独立测试的纯函数层。

结果：改一个面板容易牵动全局；我们不应复刻。

### 5.4 存档与数据

- `GameData.sav` / `Tabikaeru.sav` 二进制 + 备份 + 手工版本修复；
- 照片直接存本地目录，卸载即丢；
- 没有跨设备同步/导出（至少静态看没有）；
- 数据结构靠 `SaveDataFormat` 大对象 + `versionFix` 手写迁移。

### 5.5 概率黑箱

- 四叶草概率、照片稀有率、事件遭遇率都写在预制体/常量里；
- 玩家看不到“多少抽/多少概率”；
- 没有保底/公示，容易产生挫败。

### 5.6 过度面板化

- MailWindow、BagPanel、CloverPanel、MapPanel、TravelResultPanel、PicturePanel、PictureViewPanel、AlbumPagePanel、Shop/Present/Raffle、Warning/Help/WebView……
- 功能全，但“点开—返回—再点开”的层级很多；
- 我们的独立旅行面板应该保持“一个场景 + 一层抽屉”，不要复刻面板迷宫。

---

## 6. 哪些是精华（可以直接转化为我们的设计）

### 6.1 场景即界面

不是“打开旅行功能 → 看表单”，而是“在庭院里准备 → 出门 → 回来在桌上看到照片”。  
我们的旅行页已经有原创庭院插画；下一步应把**出发/归来**做成两个场景状态，而不是同一张表单换文案。

### 6.2 图 + 事件，而不是计时器

我们现在的 `pack → away 45min → settle` 只有时间，没有“路上发生了什么”。  
建议在 `settle` 时跑一次**纯函数路线模拟**：

```
route = dijkstra(start, goal, detour)
events = []
for edge in route:
  time += edge.cost
  stamina -= drain(edge, weather, bag)
  if stamina <= 0: events += Rest/Camp; stamina = ...
  roll event(area, way, bag)
  roll photo(base=70%, tools bonus, cap=4)
events += Arrival
```

这样“45 分钟”只是现实等待，旅行结果本身有**可读的过程**。

### 6.3 准备影响规则，不是加数值

把“便当/护身符/工具”从 `+10 体力` 改成：

- 便当：决定 `HP` 上限/恢复；
- 护身符：改 `AREA_DECIDE` 或 `EVT_WAY`；
- 工具：改 `WAY_SPEED` / 照片概率；
- 特产：改 `FRIENDSHIP` / 回礼。

玩家会开始“为这趟路配东西”，而不是“带最高数值”。

### 6.4 照片是实物

把我们的明信片从“文本卡”升级为：

- 背景（城市/路线/天气）
- 角色（猪猪/同伴）
- 相框/日期/邮戳
- 稀有度：普通 / 工具 / 唯一
- 相册可翻、可替换、可导出

我们已经做了 `TravelScene` 原创 SVG；可以复用它生成“照片底图”，而不是再画一套。

### 6.5 低频朋友/低频事件

- 不是每日任务；是“偶尔来一个朋友/偶尔遇到旅人”；
- 错过也不惩罚；
- 回礼是三叶草/券，不是强制付费。

这比“每日签到”更符合“旅行手账”的气质。

### 6.6 低饱和线稿 + 统一物品表

- 先定 5–6 个环境色 + 1 个深线色；
- 所有新图标都加同一线宽描边；
- 物品/食物用一张“合集表”统一比例，避免每个图标各画各的；
- 交互物比环境亮 10–15%，但不使用高饱和荧光色。

---

## 7. 落到我们项目：建议的最小改造

### 7.1 数据模型

在现有 `travel` 上增加（保持向后兼容）：

```js
trip.events = [
  { t: 0,   code: 'depart',  nodeId: 1,  val: 0 },
  { t: 12,  code: 'shortcut', nodeId: 7, val: 0 },
  { t: 30,  code: 'rest',     nodeId: 7, val: 180 },
  { t: 60,  code: 'photo',    nodeId: 9, val: 3 }, // 1 normal / 2 tools / 3 unique
  { t: 75,  code: 'arrive',   nodeId: 12, val: 0 },
]
trip.stamina = 100
trip.route = [1, 4, 7, 9, 12]
trip.photoRarity = 1
```

### 7.2 纯函数核心

新增 `core/travel-route.js`（不碰 IO、不碰 React）：

```js
export function dijkstra(nodes, start, goal, detours = []) { ... }
export function simulateTravel({ nodes, edges, start, goal, stamina, bag, rng }) {
  // 返回 { route, events, stamina, photos, ended }
}
```

测试：

- 最短路 / 经由点 / 不可达；
- 体力耗尽 → 休息 → 继续；
- `TimeUp` 截断；
- 照片 70% 基线 + 工具加成，最多 4 张；
- 同 seed 结果可复现。

### 7.3 UI

- 出发页：庭院场景 + 三个便当槽 + “路线预览”小地图；
- 归来页：一条**事件时间线**（出发 → 近道 → 野宿 → 到达），下方一张照片；
- 护照页：照片按稀有度排，而不是只有章。

### 7.4 明确不做

- 广告、IAP、WebView、抽奖券付费；
- 旧 Unity / 32 位 / v1 签名；
- 全局单例 + 面板栈；
- 二进制大对象存档；
- 黑箱概率（至少展示基础概率/保底）。

---

## 8. 证据与复核

本次分析使用 REA 的静态 Evidence：

- APK 清单：`ev_bdb6c940afad4e41a3060beab65fa42b34959d2453cae026fecbae56f4ba0683`
- APK 签名：`ev_4ea641b938269a4b97e83b3927349dd4ec01202a5af1d7e3dc99077ba1da5e38`
- 托管程序集：`ev_0738a6d2abfb4443b4d60eb99e86831612855d1b554588f61c2dc8f928ad3163`
- 成员/类型：`ev_40cfb7cc653fdaecc2f86be350dfa24122142a1d50fe8980c808fefdb2abe0f5`
- `Define`/`EventCode`/`TestMode`：`ev_405224aa359869faae21b8a5e52352721b9a6e5412eeaf449d4d09f80964fae3`
- `TravelSimulator/Frog/CloverFarm/Clover`：`ev_9f731e609e7342cd3f147725c82ec9eaf63efd0dc4122efdb9d65f6093a9577f`
- `DNode/Travel/ItemEffect`：`ev_4423e2ec6dbf2194451cd5e962a0c05b56fc6fd43b9959da31010d7400539fe2`
- `MapPanel/TravelResultPanel/SaveDataFormat/...`：`ev_a0e96cb78e23abafe64c47b2f49a6ded7a0a7b07289d461854cb23ed7137e00b`
- 枚举成员：`ev_0899a17bb65aefc743693032f1c11336ce0226a399fb6916e93b629d27b396a9`

静态分析只能证明“结构/常量/字符串/调用关系”，不能证明每一局的实际数值体验；若要验证手感，需要真机运行与行为采样（本次未做）。

---

## 9. 最后一句

**学它的“箱庭感、路线事件、照片实物、低频陪伴”，不要学它的“广告、IAP、旧 Unity、全局单例、黑箱概率”。**  
我们的 100 城/四属性/护照已经比它的旅行骨架更大；现在最值得补的是**路线事件时间线**和**照片稀有度**，而不是继续堆面板。
