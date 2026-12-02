# 角色档案（character profile）

本插件是**通用玩法**（番茄钟 / 食堂 / 饭点转盘 / 心情姿态），驱动的是任意一个符合
`dsh-pet` HTTP 契约的角色包。「这只宠物叫什么、素材版本号、上游路由前缀、用哪些片段名」
全部放在角色档案里，代码不再写死。

## 三层取值（后者覆盖前者）

| 层 | 路径 | 用途 |
|---|---|---|
| 包内默认 | `config/character.json` | 跟随仓库发布 |
| 用户覆盖 | `$DSH_HOME/dsh-pet-games/character.json` | 换角色包时只改这个文件，不碰代码 |
| 环境变量 | `DSH_PET_ROUTE` / `DSH_PET_NAME` | 只改路由前缀 / 角色名，最轻量 |

用户覆盖文件是**深合并**：只写想改的字段，`clips` 里没写的键保留默认值。

## 字段

| 字段 | 含义 | 默认 |
|---|---|---|
| `name` | 角色名：素材目录 `<name>-animation/`、`<name>-config.jsonc`、缩略图路径都用它 | `鲨猪` |
| `petId` | 宠物实例 id；留空则从上游 `/config` 自动发现 | `""` |
| `route` | 上游 dsh-pet 的路由前缀（它源码里的 `ROUTE_SEGMENT`） | `/dsh-pet-7340` |
| `assetVersion` | 素材缓存号，等价于 `?v=`；素材重做后 +1 | `14` |
| `menuOwner` | 注册到宠物右键菜单的 owner 名 | `🐷 鲨猪` |
| `clips.eat` | 进食片段（放桌上：走过去之后背身猛吃） | `进食-快吃` |
| `clips.directEat` | 直接喂的片段（正面、猪自己张吃豆人的大嘴） | `进食-张嘴接食` |
| `clips.aftertaste` | 吃完舔嘴片段 | `吃什么-舔嘴回味-短` |
| `clips.walk` | 放桌上时走过去用的片段 | `移动-赶路` |
| `clips.guard` | 番茄钟站岗片段 | `番茄钟-站岗` |
| `clips.idle` | 待机片段（姿态引擎用它们判断「现在是不是我们的画面」） | `["待机"]` |

## 换角色包示例

`$DSH_HOME/dsh-pet-games/character.json`：

```json
{
  "name": "小黑",
  "route": "/dsh-pet-9931",
  "assetVersion": 1,
  "menuOwner": "🐱 小黑",
  "clips": { "eat": "吃-小黑", "guard": "站岗-小黑", "idle": ["待机", "发呆"] }
}
```

## 仍然必须匹配的两件事

1. `clips.*` 里的片段名必须在角色包的 `<name>-config.jsonc` 里真实存在（否则宠物端会返回
   `unknown-owner` / 404，日志里能看到）。
2. `core/mood.js` 的 `MOOD_ANIM` 里 `enterMs / loopMs / exitMs` 是**时长**（规则），
   要和新角色包对应片段的实际时长对齐，否则每次重投都会切掉尾巴。
