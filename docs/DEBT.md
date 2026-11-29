# DEBT.md —— 已知技术债（已确认但当前不修）

> 与 `KNOWN-GAPS.md` 的区别：
> · **KNOWN-GAPS** = SPEC 要求了、测试能判出来、但还没做到（会被 `run.ps1` 以 `GAP` 行点名）
> · **DEBT** = 已确认存在、但既不影响不变量、也没有断言在盯的事（覆盖空洞、观感、可维护性）
>
> 增删都要写理由。修掉一条就删一条。历史清理记录见 `CHANGELOG-optimization.md`。

## A. 未覆盖的接口（有路由，无断言）

| 路由 | 现状 |
|---|---|
| `POST /backup/save`、`GET /backup/list`、`POST /backup/restore` | `/backup/restore` 的「坏名字必须 404、不许 500」已由 `scripts/probe-http.mjs` 盯住（缺 import 那类事故的回归网），完整往返由 `test/run.ps1` 的「存档备份往返」盯住。**仍无覆盖**：`backupNow` 自身的失败分支（磁盘满 / 权限）、`backups/` 只留 20 份的轮转 |
| `POST /mood/resync` | 前端拖拽结束时调用；没有断言碰它。历史上曾引用未定义的 `playMoodClip`（已修） |
| `POST /mood/say` | 强制状态下点击回应；只在集成测试里被调用一次，没有断言检查"说了什么" |
| `POST /broadcast` | 只在宠物端，插件侧无覆盖 |

建议优先级：`/backup/*` 的往返断言（数据安全路径）> `/mood/resync`、`/mood/say`。

## B. 观感类

（已清空）

> 原 `pet/鲨猪-memes/` 左脸灰污 —— 2026-11-29 已修：逐张复核后确认为 **6 个文件（3 张底图成对复用）**，
> 灰是烘焙进 RGB 的（A=255；核心 167,164,165 对比干净腮红 217,154,156），不是渲染问题。
> 用 Seedream 5.0 pro 图生图重绘后**只取左脸颊与原图合成**（每张 899–1488 像素），配文与其余像素零改动；
> 验收为"污痕 0 检出 + 不透明区漂移 1.4–7.7%"。过程与判据见 `CHANGELOG-optimization.md` 附录 D。

## C. 环境/运行时事实（写下来省得下次再踩）

1. **热重载会留下旧模块的闭包**：`reload.ps1` 让插件重新 import，但旧模块里正在跑的循环不会自动停。
   现由 `pollClicks` 的 `life.isActive()` 每轮检查 + 进程级熔断兜住。
2. **客户端脚本必须页面硬刷新**：`dsh web` 分发的是启动时打包的 bundle，重载插件 / 重启服务都只换了磁盘文件，
   浏览器要 `Ctrl+Shift+R` 才会拿到新的。
3. **构建自证的两种语义**：`debug.build.index` 是"模块加载那一刻的字节"（证明内存里跑的宿主代码），
   `debug.build.client` 是"当前会下发给浏览器的字节"（请求时按 mtime 缓存计算）。
   两者故意不同，不要"统一"成一种。
4. **宠物端 `sleep` 与插件动作面互斥**：睡姿下 `dsh-pet` 会拒绝 `/anim`、`/broadcast`、`/menu/click?pet=…`；
   而持锁又让 `/sleep` 返回 `locked`、`setFrozen(true)` 还会冻结画面。不要把 sleep 当成"压制动作用"的手段，
   详见 `KNOWN-GAPS.md` 附录。
5. **DSH 的 overlay 槽位是低层级层叠上下文**：插件渲染出来的 `position:fixed` 元素，写多大 `z-index`
   都压不过宠物（`.dsh-pet-root` 是 40）。要在宠物上面画东西（食物叠层、toast），必须
   `createPortal(…, document.body)`。2026-11-28 食物"看不见"就是这条：探针显示 `hit=dsh-pet-hit`。
6. **客户端浮层的时间轴不要读 `petApi7340.progress()`**：`currentTime` 会随视频换源/缓冲跳变
   （实测 0 → 5.12s），叠层会直接跳到终态。用点击时刻起算的墙钟。
