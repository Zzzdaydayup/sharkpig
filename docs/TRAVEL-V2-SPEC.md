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

## 4. UI（Canvas 舞台：插画底图 + 物件高亮）

旅行面板是 **一个可交互场景**（720 宽，窄屏按视口收），不是页签表单。

**渲染分层**（`lib/client/parts/81f-travel-stage.js`）：场景坐标固定 760×560，
底图按 `contain` 适配、热区层投影到与画面完全重合的矩形；画布自下而上依次是
底图 → 物件高亮 → 树上苹果 → 角色 → 氛围粒子 → 压角。镜头只有极慢推拉与呼吸漂移。

- **底图**：预渲染插画 `assets/travel/{yard,room,train}.jpg`（1520×1120）。
  设计源在 `design/scene/*.html`，改美术只换图，不动逻辑。
- **主角**：真实图集 `idle` 60 帧 @24fps，按 `off`/`anchor` 落地并带呼吸投影。
- **可交互**：热区**不可见**。命中测试在画布内做（`tgHitTest`），和发光贴片共用同一份包围盒；
  屏幕坐标按镜头逆变换回场景坐标。物件「自己发光」——从底图裁出该物件像素、椭圆羽化后以
  `lighter` 叠回；静止轻呼吸、hover 加亮并冒星点、进场 3.6 秒错峰点亮。标签贴在物件上沿。
- **庭院（idle）**：门（进屋）、院门（出发）、池塘（打水）、大树（结了苹果才可点）、猪。
- **小屋（idle）**：门（回院子）、地图桌（世界地图）、护照、行囊、照片墙、猪。
- **火车（away）**：车窗/桌/信封（到点后结算）/猪。
- **地图**：真实经纬度（`core/city-geo.js`）投影到烘焙底图
  （`assets/travel/map-world.jpg`，Natural Earth 50m）；六个洲按钮做**洲级缩放**；
  点城市出「去这里 / 经由 / 合上地图」，经由→目的地画虚线航线。
- **行囊**：3 格；食堂食材与院子储备（水/苹果）都能放；「扎好行囊」回场景。
- **照片**：每城一张 `assets/travel/photos/<cityId>.jpg`（640×400）；加载失败回退到程序化小图。
- **院子储备**：池塘打水（1 瓶为满）、苹果树（每 3 小时结 1 个，最多 3 个）。
  出门装行囊时从院子扣，**与食堂库存完全隔离**。
- **选择**：目的地确定后 HUD 出现「跟着走 / 绕路」两枚小章；不选也能出发。
- **切换**：庭院↔小屋、院子→火车、火车→归来都用奶油纸幕布 + 场景入场动画。

状态：`idle` 庭院/小屋；`away` 火车；`home` 归来小屋。所有覆盖层都是场景里的纸片/地图/行李箱。


## 5. 验收

- `npm test` 641/641；`test/client` 48/48；harness 162/162；`deploy.ps1` 54 入口 / 38 探针。
- 截图（`design/scene/`）：`mount-{yard,room,train}.png`（真 CSS + 真热区）、
  `map-preview{,-europe}.png`、`album-preview.png`、`sheet-passport.png`。
- 存档旧档加载不崩；新增照片/事件/院子储备可清洗、限长。
- 素材来源：场景与城市照片由 Seedream 生成（脚本可复现），地图数据是 Natural Earth（公共领域）；
  不引入第三方美术/音频素材，不接入广告/IAP。
