# Travel V2 规格（路线 / 事件 / 照片 / UI）

> 目标：把旅行从「装饭 → 等 45 分钟 → 一张卡」升级为「准备 → 图上路线 → 路上事件 → 照片/相册 → 护照」。
> 约束：不复制《旅行青蛙》的代码/美术/音频/文本；只使用我们自己现有的 100 城、四属性、护照、AI 简报。
> 纯业务层 `core/` 不碰 IO、不读时钟；时间/随机种子由调用方传入。

## 1. 数据模型（向后兼容）

`travel` 新增字段（旧档缺省即空）：

```js
{
  via: [],                 // 0..2 个 deep city id，路线经由
  route: {                 // pack 时规划；settle 时使用/刷新
    nodeIds: [],           // ['__home', 'chengdu', 'xian', 'roma']
    names: [],             // 对应中文名
    legs: [{ from, to, way, cost }],
    distance: 0,           // 抽象里程
  },
  stamina: 100,
  events: [],              // [{t, code, cityId, label, detail, val}]
  photos: [],              // [{id, cityId, sceneKey, rarity, title, line}]
  weather: 'clear',        // clear/rain/sunset/season
  totalMin: 0,
  journal: '',             // 一段本地生成的行程摘要
}
```

`postcards` 新增：

```js
photos: [] // 全局照片库，最多 200；{ id, at, cityId, cardId, sceneKey, rarity, title, line }
```

`memories` 保留，但新增 `routeNames: string[]`、`photoCount: number`、`photoRarity: string`、`journal: string`；旧的 `line` 仍然保留。

`emptyTravel()` 必须返回全部新字段；`normalizeTravel()` 必须清洗旧档/坏值，保证 `status=away/home` 时 `dest` 合法。

## 2. 路线图

`core/travel-route.js` 纯函数，导出：

```js
export const ROUTE_HOME = '__home';
export function buildGraph() // 12 deep cities + 88 leaf cities + home
export function dijkstra(graph, start, goal) // { cost, path }
export function planRoute({ dest, via = [] }) // 0..2 via；返回 route 或 {ok:false,reason}
export function simulateRoute({ dest, via, style, choice, slots, attrs, now, seed })
// { ok, route, events, stamina, photos, weather, totalMin, journal }
```

图规则：

- `__home` 连到所有 deep city，cost 4。
- deep 之间两两相连，cost 6 + tier 差；跨洲可用，但比同洲贵。
- 每个 standard city 连到同洲末尾的 deep city，cost 3；standard 不连 home。
- `via` 是 deep city 列表；路线按 `home → via[0] → via[1] → dest` 顺序拼接；无 via 走最短路。
- `dest` 不能等于 via；via 必须存在且未锁（锁由调用方校验）。

路线事件（确定性，种子字符串哈希）：

| code | 触发 | 说明 |
|---|---|---|
| `depart` | 起点 | 出发 |
| `leg` | 每条边 | 路上；含 way |
| `shortcut` | `choice=detour` 且概率 | 近道，省时但 craft+1 |
| `encounter` | 概率 | 遭遇本地人/旅人 |
| `rest` | stamina<=0 | 休息；恢复 35，耗时 20 |
| `camp` | 第二次耗尽 | 野宿；恢复 50，耗时 45 |
| `photo` | 每段概率 | 照片，rarity normal/tools/unique |
| `arrive` | 终点 | 到达 |

- 基础体力 100；每段消耗 6–14，雨/季节 +2。
- 照片基础概率 **0.70**，每份便当 +0.03，工具/经由 +0.04，单次最多 4 张；稀有度约 70/25/5，但以代码常量集中管理。
- `totalMin` 是抽象行程分钟（实际等待仍由 `MIN_AWAY_MS` 控制）；事件时间 `t` 从 0 递增。
- 随机只依赖 seed，可复现；同 seed 同输入输出一致。
- 不允许 `Date.now()`；`now` 只用于生成事件时间戳/照片 id 的调用方，不是核心必需。

## 3. API

- `POST /travel/pack` body 增加 `via: string[]`；响应 snapshot。
- 新增 `POST /travel/route` body `{dest, via}`；只返回 `{ok, route}`，不落盘，用于出发页预览。
- `POST /travel/settle` 不变，返回 snapshot；settle 时写 events/photos。
- `/state.travel` 增加 `via/route/events/photos/stamina/weather/totalMin/journal/album` 投影。

## 4. UI（2026-12-12 场景化重做）

独立旅行面板是 **一个可交互场景**，不是页签表单：

- **庭院（idle）**：房子/门、院门、邮箱、三叶草、猪；门进小屋，院门出发。
- **小屋（idle）**：书架/窗/书桌/相框/护照/行囊/猪；点地图桌选城、点行囊装饭、点相框看照片、点护照盖章；点门回院子。
- **地图**：点大陆 → 点城市图钉 → 图钉卡片「去这里 / 经由」；最多 2 个经由；合上地图回到场景。
- **行囊**：打开行李箱，3 个格子；点食物放进去，点格子拿出来；「扎好行囊」回到场景。
- **院门**：目的地选好后点院门 → `pack` → 场景切到火车；没选地图则提示先回屋。
- **火车（away）**：车窗/长椅/桌子/行李/信；猪在窗边；倒计时；到点后信封热点发光，点信封结算。
- **归来**：小屋里行李摊开；点行囊 → 事件时间线 + 照片 + 明信片；点明信片读卡，点护照盖章。
- **相框**：照片墙；点照片看大图；照片缩略图按大洲生成山/海/城/寺。
- **护照**：四属性、100 城章、末尾记忆。
- **邮箱**：这一趟的行程纸。
- **选择**：目的地确定后，HUD 出现「跟着走 / 绕路」两枚小章；不选也能出发。
- **主角**：直接用真实「鲨猪」图集 idle 帧（`/runtime/atlas/atlas-0.webp` 裁切、透明、4 帧呼吸），不是手绘通用猪；庭院/小屋/火车三处同一角色资产。
- **热区**：所有可点物件统一 **46×46px 圆形热区**，以物件中心定位，`preserveAspectRatio="none"` 与百分比坐标一一对应；不按物件大小画不同矩形。
- **切换**：庭院↔小屋、院子→火车、火车→归来都用奶油纸幕布 + 场景入场动画；不是瞬间换 DOM。
- **视觉**：奶油纸、浅绿、细描边、手账/车票/拍立得；场景物件带常驻小标签、hover 环与轻微动效；没有页签、没有下拉框、没有整页表单。

状态：`idle` 庭院/小屋；`away` 火车；`home` 归来小屋。所有覆盖层都是场景里的纸片/地图/行李箱，不是后台表格。


## 5. 验收

- `npm test` 629/629；`test/client` 48/48；harness 162/162。
- 截图：庭院 / 小屋 / 地图世界 / 地图区域 / 行囊 / 火车 / 归来 / 结果 / 相册 / 护照；staging 实际 460 宽。
- 存档旧档加载不崩；新增照片/事件可清洗、限长。
- 不引入广告/IAP/外部素材；场景/物件全部原创 SVG/CSS。
