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

## 4. UI

独立旅行面板保持 460 宽，但改成 **四页签**：

1. **出发**：目的地；经由 chips（最多 2 个 deep city）；AI 简报/选择；便当盒；路线预览（home → … → dest）；CTA。
2. **地图**：640 大图 + 路线摘要（经由/目的地）+ 城市卡。
3. **相册**：照片网格（稀有度/城市/时间）；空态；点击看大图/说明。
4. **护照**：四属性、100 城章、称号、末尾记忆 + 照片数。

状态：

- `idle`：出发页；
- `away`：顶部 hero 显示在路上、倒计时、路线条、体力；
- `home`：结果卡 + **事件时间线**（出发→近道→野宿→到达）+ 照片条 + 读/收。

视觉：奶油纸、浅绿、细描边、手账/车票/拍立得；不要深色渐变；不要 emoji 图标堆叠；用原创 SVG 场景和 CSS 形状。

## 5. 验收

- `npm test` 至少 614 + 新增路线单测/集成；核心全绿。
- `test/client` 48+ 全绿；harness 162 全绿。
- 截图：idle / away / home / album / passport 五张；staging 实际 460 宽。
- 存档旧档加载不崩；新增照片/事件可清洗、限长。
- 不引入广告/IAP/外部素材。
