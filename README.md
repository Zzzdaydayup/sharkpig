# sharkpig

给 DSH 桌宠「鲨猪」做的小游戏套件：**番茄钟 + 猪猪食堂 + 饭点转盘 + 心情姿态 + 它不在家的时候**。
专注赚食材，饭点转一次盘，慢慢把 12 种吃的集齐；饿到昏迷、吃到好饱都会躺下。

右键「🍀 旅行」打开 **它不在家的时候**：不是报告页，而是一个**有鲨猪在里面的小院/小屋**。
点一点鲨猪会摸它、逗它；去院子里看看树和池塘、采三叶草、投小邮筒；回屋开篮子装东西，或摊开地图、翻照片墙。
门口篮子最多留两件，它自己决定什么时候出门；没有选城市、没有路线、没有倒计时，也没有失败。
它回来时带回照片、同行的朋友、小物件和一点变化，包裹就在屋里，点开再慢慢看；东西会自动收进记忆与物件架。
产品契约见 [docs/TRAVEL-V3-SPEC.md](docs/TRAVEL-V3-SPEC.md) 与 [docs/TRAVEL-V4-SPEC.md](docs/TRAVEL-V4-SPEC.md)。

每次归来默认只读**一张照片 + 一句便条**，其余内容想读再「翻开手账」；摆出的物件会出现在玄关。
同页的 **旅行邮局** 用归来攒下的邮票抽 **132 张旅行卡**（100 城 + 16 朋友 + 16 物件）：点抽卡先收到一封封信，
亲手点火漆拆开，再逐张翻牌或「全部翻开」；单抽/十连、10 抽内必得 SR+、60 抽内必得 SSR、当期 50/50 大保底、
前 10 抽启程保底、重复卡换邮票；没有充值、没有每日任务，也不改变它去哪。规则与卡池见
[docs/TRAVEL-V3.1-SPEC.md](docs/TRAVEL-V3.1-SPEC.md) 与 [docs/TRAVEL-V3.2-SPEC.md](docs/TRAVEL-V3.2-SPEC.md)。

> 这一个仓库就是完整项目：**插件代码 + 角色素材 + 一键安装脚本**。
> 装完不需要构建、不需要解压、不需要下载 release。

## 安装

前置：`node >= 22`、`dsh` 已安装（`npm i -g @deepseek-ai/dsh`）。

```bash
git clone https://github.com/<owner>/sharkpig.git
cd sharkpig
```

```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1        # Windows
```
```bash
bash scripts/install.sh                                       # macOS / Linux（素材需手动拷，见下）
```

`install.ps1` 依次做四件事（每步都会打印结果）：

1. 检查 `node` / `dsh`；
2. 没装 `dsh-pet` 就装它（桌宠本体，上游 npm 包）；
3. 把 `pet/` 里的角色素材拷进 `%USERPROFILE%\.dsh\dsh-pet\pet\`（旧版本自动备份成 `*.bak-时间戳`）；
4. 跑 `tools/patch-client.mjs` 修 dsh-pet 的两个已知问题（白闪 / 工作状态卡死）；
5. `dsh plugin --profile web add file:<本仓库>` 把插件装进 profile。

只想装插件、不动素材：`-SkipAssets`；已经装过桌宠本体：`-SkipPet`。

### 装完必须做

1. **重启 `dsh web`**（Ctrl+C 后重新运行）
2. 验证接口：
   ```bash
   curl -s http://127.0.0.1:3080/sharkpig-games/state
   ```
   应返回含 `"phase"` 的 JSON
3. 刷新页面 → 右键点小猪 → 看到 `🍅 番茄钟 / 🍖 猪猪食堂 / 🔔 勿扰`

**遇到问题**：见 [AGENTS.md](AGENTS.md)（里面是给 AI agent 的排障手册，人也能照着做）。

## 更新

```powershell
dsh plugin --profile web update dsh-pet-games
# 或重新执行一次 add
# 然后重启 dsh web
```

存档不受影响。

## 卸载

```powershell
dsh plugin --profile web remove dsh-pet-games
# 重启 dsh web
```

## 玩法

| 做什么 | 得到什么 |
|---|---|
| 完成一轮番茄钟 | **必得 1 份食材**（传说 2% / 史诗 12% / 稀有 30% / 普通 56%） |
| 饭点转盘（每天 2 次） | 8 格等概率，用完就等下一顿 |
| 3 份同种食材 | 合成 1 份更高稀有度，优先给还没解锁过的 |
| 连续 9 轮没出史诗+ | 第 10 轮必出史诗以上 |

- **饱食 / 水分**各每 15 分钟 −1，饿了它会在嘴边嘟囔
- 喂零食加饱食、喂饮料加水分（各有小幅交叉加成）
- 食材吃得只剩最后一份也没关系：**图鉴会永久记住你解锁过什么**

## 入口

右键点小猪：

- `🍅 番茄钟` — 选 25–120 分钟（5 分钟一档，默认 25），开始后它会站着陪你
- `🍖 猪猪食堂` — 喂它、看图鉴、领饭
- `🔔/🔕 勿扰` — 一键静音（不出声、不自动弹面板）

面板里还剩：📌 钉住（点外面不关）、🍖 3 合 1 合成、↩ 撤销刚放弃的一轮。番茄钟面板只放计时与开始/暂停/放弃，
统计类信息（本轮奖励卡、最近获得、7 天趋势、保底进度）已按用户要求移除；完成一轮的奖励改用底部 3 秒 toast 提示
（宠物气泡会被勿扰拦掉，客户端必须自己提示）。

喂食一律有演出：**任何相位**（空闲/专注/暂停）点「喂给它」都会播接食动画——食物从头顶落到嘴边被吃掉。

## 饭票

每天 **12:00 / 17:30**（本地时区）自动各发 1 张饭票，最多攒 **2 张**；到上限后多发的自动作废，不会补发。
打开插件时若错过了当天已过的发放点，会按当天已过的点位补发（跨天不补前几天的）。

去「饭点转盘」转一次消耗 1 张饭票，随机得 1 份食材；没有饭票时按钮会显示下一次发放时间。

作息不同？可以改发放时间点：

```bash
curl -X POST http://127.0.0.1:3080/sharkpig-games/settings \
  -H 'content-type: application/json' \
  -d '{"mealIssueAt":["12:00","17:30"]}'
```

（最多 4 个时间点，`HH:MM` 格式；旧存档的 `mealSlots` 会自动取每段 `start` 迁移。）

## 数据

存档在 `~/.dsh/dsh-pet/sharkpig-games.json`。

- 每次写盘前会轮转一份 `.lastgood`
- 主档损坏时自动备份成 `.corrupt-<时间戳>` 并**从 `.lastgood` 回滚**
- 升级/重装/卸载插件都不会动这个文件

## 隐私

所有数据都只在本地：不联网、不上报、不需要账号。

## 开发

```bash
# 回归：前端真机 169 项 + 宿主 API 114 项（含 SPEC 不变量断言）
powershell -File test/run.ps1           # 只测前端与现有接口
powershell -File test/run.ps1 -Reload   # 改了 lib/index.js 之后必须带 -Reload
```

- 需要本机有 Chrome（可用环境变量 `CHROME_PATH` 指定）
- `-Reload` 会安全重载插件（原子写 + 备份 + 自愈），约 13 秒
- 测试会备份并恢复你的真实存档

## 开发接口

`/grant` `/reset` `/clear` `/selftest` 仅供本地调试，需要请求头 `x-dsh-games-dev: 1`（浏览器跨站请求无法自定义头，所以不会被网页恶意清档）。

## License

MIT


## 已知限制（设计如此，不是 bug）

| 现象 | 原因 / 位置 |
|---|---|
| 喂饱后最多等 30 秒才退出"好饱"姿态 | `MOOD_HOLD_MS.full = 30_000` 最短保持期（防抖动）；昏迷 90 秒 |
| 数值变化后徽章要等一拍才更新 | mood 重算在 tick 里，且受上面保持期约束 |
| 专注（番茄钟）期间不显示好饱/昏迷姿态 | 站岗优先：姿态 `blocked={by:'lock'}` 让路，放弃后约 10~12 秒恢复 |
| 点一下小猪，动作播 10 秒、姿态 11 秒才回来 | 让路预算 = 该动作片长(10.1s) + 0.6s 余量 |
| 循环片段每轮重投一次 | 宠物端 `/anim` 是一次性播放；重投时刻取"片尾前 60ms"，无闪烁 |
| 强制状态动画不持宠物锁 | 锁历史上造成过"拿不到/放不掉/顶掉站岗"三类事故，改为定时重投 |

## 调试与体检

- `scripts/deploy.ps1` —— 唯一正确的部署方式（语法门禁 + 健康门禁 + 失败自动回滚）
- `scripts/measure-cadence.cjs faint 16` —— 量姿态各段实播与循环重投间隔（自带备份/还原）
- `GET /sharkpig-games/state` → `debug.moodAnim.pose` —— 相位/片段的时间戳、是否被挡、是否 busy
- `POST /sharkpig-games/mood/stop` —— 强停姿态并回待机（卡住时用）
