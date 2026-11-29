# DEBUG.md —— 排障工具箱（从历史 bug 反推出来的）

> 这份文档不是"调试技巧合集"，而是**按 bug 类型查表**：这类现象要什么信号、用哪个工具。
> 每一条都对应仓库里真实发生过的修复（提交号在表里），不是凭空设计的。

## 0. 一条原则：诊断工具长在产品外面

产品代码里**不放**调试逻辑（`lib/client/parts/85-debug.js` 的常驻心跳默认关闭，
只有 `?spgdebug=1` 才上报）。排障走 `scripts/` 下的独立工具：

| 工具 | 形态 | 能回答什么 | 需要登录态 |
|---|---|---|---|
| `scripts/debug.ps1` | HTTP | 服务端状态 + 客户端心跳 + 能力清单比对 | 否 |
| `scripts/timeline.mjs` | HTTP 采样 | 谁在什么时刻投了什么片（姿态时序问题） | 否 |
| `scripts/probe-http.mjs` | HTTP | 每个路由/每张静态图是否 200、形状对不对 | 否 |
| `scripts/inspect.mjs` | CDP | 页面里到底有什么（DOM/命中测试/控制台/截图） | 是（`--attach`） |
| `tools/patch-client.mjs --list` | 文件 | dsh-pet 补丁命中了几条 | 否 |
| `test/guard-save.ps1` | 文件 | 存档有没有被测试污染 | 否 |

## 1. 历史 bug → 需要的信号 → 工具

| 类 | 真实例子（提交） | 定位需要的信号 | 工具 |
|---|---|---|---|
| **姿态时序** | 躺 2 秒起 2 秒（`cd41b97`）、循环该重投没投（`02b53b9`）、外来片段只该给 700ms（`3f04d17`）、放桌上吃完呆站着（`765bc63`） | **时间线**：宠物片段序列 + 插件 `lastClip` + `actionBusy` + `blocked`，按时间对齐 | `timeline.mjs` |
| **姿态仲裁** | 面板把猪按在站姿（`52c4e94`）、昏迷时喂食演 12 秒（`722244a`） | `debug.moodAnim.pose` + `actionBusy` + 两侧片段是否一致 | `timeline.mjs` + `debug.ps1` |
| **静态资源 404** | `/pic` 全 404（`dc766d5`）、缺两个片段（`a080bf6`） | 每个入口逐个 200 检查 | `probe-http.mjs` |
| **补丁失效** | dsh-pet 0.4.9 白闪补丁失配（`645cded`） | 补丁命中明细 + 目标版本 | `patch-client.mjs --list` |
| **缓存/版本不一致** | 2026-11-28 食物叠层"看不见"（实为旧 bundle） | 浏览器端能力清单 vs 仓库 | `debug.ps1`（`CLIENT_CAPS` 比对） |
| **层叠/可见性** | 2026-11-28 浮层被宠物盖住（`hit=dsh-pet-hit`） | 元素几何 + `elementFromPoint` + z-index 链 | `inspect.mjs --probe x,y` |
| **素材本身脏** | 2026-11-29 表情包左脸灰污（灰被烘焙进 RGB、`A=255`，调透明度/滤镜无效） | 像素判据：低彩度 + 处在粉色里 + 局部平滑 | `regen-meme.mjs --check` |
| **运行时异常** | `playMoodClip`/`lastPetError` 未定义（`1198165`）、面板渲染崩 | 页面异常栈、`PanelBoundary` 红色小块 | `inspect.mjs`（控制台段） |
| **实例/孤儿** | 菜单点击被旧实例 waiter 吃掉（`2d741cf`）、长轮询实例门误判（`42ebb55`） | 实例计数、delivered 标记、`life` 计数 | `/state.debug.clicks.life` |
| **业务规则回归** | 95 上限取消后又回来、打断计数 +0（`289eed1`） | 纯函数断言 + 数值快照 | `node --test test/core` |
| **存档污染/损坏** | 测试写脏存档、解析失败回滚 | 存档指纹 | `test/guard-save.ps1` |
| **环境/路径事故** | `DSH_HOME` 被整目录删除（`869efca`） | 路径断言 + 备份 | `dsh-home-guard.ps1` / `backup-dsh-home.ps1` |

## 2. 三个典型流程

### A. "动画闪切 / 卡住 / 该躺没躺"

```powershell
node scripts/timeline.mjs --sec 20 --ms 200
```

判读：

| 看到 | 含义 |
|---|---|
| 宠物片段变、插件 `lastClip` 没变 | 有东西绕过姿态引擎在投（dsh-pet 自己的随机动作） |
| 插件 `lastClip` 变、宠物片段没变 | 投递失败：看 `lastPetError` / 锁 |
| 10 秒内变 > 6 次 | 闪切（时序预算或让路窗口错） |
| `blocked` 一直挂着 | 被锁挡住（专注站岗期间正常） |

### B. "界面上看不见 / 被盖住 / 点了没反应"

```powershell
node scripts/inspect.mjs --attach                  # 用已登录的 Chrome（--remote-debugging-port=9222）
node scripts/inspect.mjs --attach --probe 1010,300 # 那个点上最上层是谁
node scripts/inspect.mjs --attach --shot _diag/x.png
```

判读：`probe` 返回 `dsh-pet-*` = 浮层被宠物盖住（层叠上下文）；返回 `spg-fly` = 在顶层，看看是不是时间轴/图片问题；控制台有 `exception` = 渲染崩了。

### C. "接口/图片 404 或者形状不对"

```powershell
node scripts/probe-http.mjs
```

逐项 200 + `/state` 字段完整性 + 12 张图 + dryRun 喂食。改过路由/静态资源路径后必跑。

## 3. 什么时候还是得开 `?spgdebug=1`

`inspect.mjs --attach` 能读页面，但**读不到"用户此刻那台浏览器跑了哪版客户端"**——那需要客户端自己上报。
所以：

```powershell
powershell -File scripts\debug.ps1
```

它输出的 `客户端 能力=…` 一行，就是把 `CLIENT_CAPS`（浏览器上报）和 `lib/client/parts/10-boot.js`（仓库）逐条比。
没有心跳时会直接提示"加 `?spgdebug=1` 刷新"或"用 `inspect.mjs --attach`"。

## 4. 工具自己的约束

- 全部零依赖（Node 22+ 自带 `fetch` / `WebSocket`），不引 npm 包。
- `inspect.mjs` 退出前会 `chrome.kill()` + 清临时 profile；`--attach` 模式不动用户的 Chrome。
- `probe-http.mjs` 的写接口只打 `dryRun`（不扣库存、不改数值、不驱动宠物）。
- 工具失败时**不修改任何存档/配置**。
