# DEBT.md —— 已知技术债（已确认但当前不修）

> 与 `KNOWN-GAPS.md` 的区别：
> · **KNOWN-GAPS** = SPEC 要求了、测试能判出来、但还没做到（会被 `run.ps1` 以 `GAP` 行点名）
> · **DEBT** = 已确认存在、但既不影响不变量、也没有断言在盯的事（覆盖空洞、观感、可维护性）
>
> 增删都要写理由。修掉一条就删一条。历史清理记录见 `CHANGELOG-optimization.md`。

## A. 未覆盖的接口（有路由，无断言）

| 路由 | 现状 |
|---|---|
| `POST /backup/save`、`GET /backup/list`、`POST /backup/restore` | 存在且可用，但回归不验证"备份能还原" |
| `POST /mood/resync` | 前端拖拽结束时调用；没有断言碰它。历史上曾引用未定义的 `playMoodClip`（已修） |
| `POST /mood/say` | 强制状态下点击回应；只在集成测试里被调用一次，没有断言检查"说了什么" |
| `POST /broadcast` | 只在宠物端，插件侧无覆盖 |

建议优先级：`/backup/*` 的往返断言（数据安全路径）> `/mood/resync`、`/mood/say`。

## B. 观感类

| 项 | 说明 |
|---|---|
| `pet/鲨猪-memes/` 12 张表情包里疑似有灰块脏污 | 历史上记为"10 张有灰块"，未逐张复核，也未修。纯观感，不影响玩法；要修需先备份原图再逐像素 diff |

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
