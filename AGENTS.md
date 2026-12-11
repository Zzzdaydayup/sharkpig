# AGENTS.md —— 给 AI agent 的安装手册

> 你在一台新电脑上，要把 `sharkpig`（鲨猪桌宠的番茄钟/食堂套件）装进 DSH。
> 一个仓库包含三样东西：**插件代码 + 角色素材(`pet/`) + 一键安装脚本**。
> 按本文件从上往下做，**不要跳步**，每步都有验证命令。

## 0. 铁律（读之前先记住）

0. **永远不要递归删除 `~/.dsh` 或它下面任何东西**。2026-11-27 有个探针把 `DSH_HOME` 算成了
   `%USERPROFILE%`（少一层 `.dsh`），清理时把真实 home 整目录删了：367 轮会话、插件安装、角色包全没，
   而且**无法恢复**。要清理只能在 `%TEMP%` 下用 `scripts/dsh-home-guard.ps1` 的 `New-SandboxDshHome`
   建目录、用 `Remove-SandboxDshHome` 删；取 home 一律 `Assert-DshHomeSafe (Get-DshHomePath)`。
   动 `~/.dsh` 之前先跑 `scripts/backup-dsh-home.ps1`。复盘见 [`docs/INCIDENT-2026-11-27.md`](docs/INCIDENT-2026-11-27.md)。
1. **绝对不要手改** `~/.dsh/profiles/<name>/cordis.patch.yml`（Windows 是 `%USERPROFILE%\.dsh\profiles\<name>\cordis.patch.yml`）。
   曾有人在这里加了一行 `disabled: true` 又被打断，导致整个 DSH Web 起不来。
   任何时候只通过 `dsh plugin` 命令改 profile；唯一例外是 `scripts/reload.ps1` 的 disable/enable 窗口，它必须 `finally` 还原。
2. **不要碰用户存档**：`~/.dsh/dsh-pet/sharkpig-games.json`。卸载/重装插件都不会动它。
   测试/审计/自测一律走 `test/run.ps1`（自带备份+还原+指纹复核）或 `dryRun`；万一怀疑被污染，跑 `test/guard-save.ps1`。
3. 装完必须**重启 `dsh web`** 才会生效（这是 Cordis 插件的加载时机）。
4. 如果 DSH 起不来，先看第 5 节「故障处理」，不要乱删目录。
5. **开工先读 [`docs/SPEC.md`](docs/SPEC.md)**。那页写的是不可协商的不变量（什么算"对"）。
   对话历史会被压缩、会被忘；文件不会。压缩摘要只会留下"代码长什么样"，不会留下"用户要什么"。
6. **`.ps1` 必须是 UTF-8 with BOM**。没有 BOM 时 PowerShell 5.1 按 ANSI 读中文，直接语法错误——
   而且编辑工具保存时会悄悄丢掉 BOM，所以改完任何 `.ps1` 都要补回 BOM（`deploy.ps1` 会检查）。
7. **一个"当前实例"只有一个权威**：`lib/lifecycle.js`。不要新增 `disposed` / 实例门 / 落盘令牌之类的第二套判定。


## 1. 环境探测（先做这个）

```powershell
node -v                 # 需要 >= 22
dsh --version           # 需要能跑
echo $env:DSH_HOME      # 留空则默认 %USERPROFILE%\.dsh
dsh --profile web --dump-config | Select-String "dsh-pet"   # 看已装了什么
```

判定：
- 没有 `dsh` → 先装 DSH（询问用户），不要继续。
- `dsh-pet` **不需要装**（R3 起默认走自带的 Canvas2D 渲染）；只有想用旧回退渲染才加 `-WithDshPet`。

## 2. 安装

```bash
git clone https://github.com/Zzzdaydayup/sharkpig.git
cd sharkpig
```

```powershell
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

根目录 `install.ps1` 默认做：检查 `node>=22`/`dsh` → `dsh plugin --profile web add file:<本仓库>`。
**不装 `dsh-pet`、不拷 `pet/`、不打补丁**。只有显式 `-WithDshPet` 才会：装 dsh-pet → 把
`pet/` 拷进 `%USERPROFILE%\.dsh\dsh-pet\pet\`（旧版本备份成 `*.bak-时间戳`）→ 跑
`tools/patch-client.mjs` 修白闪/工作状态问题。

| 参数 | 用途 |
|---|---|
| `-WithDshPet` | 额外装旧回退渲染（dsh-pet + 素材 + 补丁）；默认不装 |
| `-SkipPet` | 兼容旧习惯：强制不装 dsh-pet（等价于默认） |
| `-SkipAssets` | 只装插件，不动 `~/.dsh/dsh-pet/pet/` 里的素材 |
| `-SkipPatch` | 不打 dsh-pet 的两个补丁 |
| `-SkipPlugin` | 只装素材/补丁，不装插件 |

> 默认安装**不需要** `pet/` 里的 webm 素材，也不需要 dsh-pet：新运行时用仓库内
> `assets/pet/atlas`（图集）。`pet/` 只在 `-WithDshPet` 的回退路径使用。
>
> 只装插件也可以直接：
> `dsh plugin --profile web add file:<clone 的绝对路径>`，例 `file:D:/pet/dsh-pet-games`。

macOS / Linux：`bash scripts/install.sh` 装插件；需要旧回退时才手动拷素材
（`cp -r pet/* ~/.dsh/dsh-pet/pet/`）并跑 `node tools/patch-client.mjs`。

## 3. 重启并验证（三条硬指标）

```powershell
# 3.1 配置里能看到插件
dsh --profile web --dump-config | Select-String "dsh-pet-games"

# 3.2 重启 dsh web（由用户在前面那个终端 Ctrl+C 后重新运行，或另开终端）
dsh web

# 3.3 接口活着
curl.exe -s http://127.0.0.1:3080/sharkpig-games/state
# 期望：一段 JSON，包含 "phase":"idle" 和 "catalog"
```

三条都过 = 装好了。

**3.4 界面验证**：刷新页面右键点小猪，应出现七项：
`🍅 番茄钟 / 🐖 猪猪食堂 / 💬 对话 / ⚙ 设置 / 🔔 勿扰：关 / 🌀 碎碎念 / 🎬 动作`；
点「对话」/「设置」开面板，「动作」列 45 段。

## 4. 改代码后怎么验证（三层，缺一层等于没测）

```powershell
# ① 开任务：声明这一轮做什么、只许动哪些文件（越界会判红）
powershell -File scripts/task.ps1 -Start -Objective "修 N38 点击被吞" -Files lib/index.js -Spec SPEC-A4

# ② 部署：语法门禁 → 覆盖前快照（lib + core + adapters）→ 重载 → 校验线上 self-report 的源码 hash == 仓库 hash
#     最后跑一遍路由契约探针（probe-http）；任何一步失败自动回滚，线上不会留坏版本
powershell -File scripts/deploy.ps1

# ③ 回归
powershell -File test\run.ps1
```

- **别再只靠 `run.ps1 -Reload`**：它只能证明"某个版本"通过。现在 `run.ps1` 会读回
  `/state.debug.build` 与仓库文件 hash 比对，不一致直接判红（`构建不自证`）。
  历史事故的根源就是"改了代码，测的是内存里旧的那份，报绿"——这条断言把它堵死。
- 期望输出：`断言通过 162 项` + `宿主断言通过 114 项` + `===== 全部通过 =====`，
  并且开头有 `PASS 构建自证通过：index=… client=…` 和 `PASS 单实例权威：active id=…`。
- **少测就是红**：断言数下限钉死 162/114（不是"至少 100 条"）；`GAP` 必须能在
  `docs/KNOWN-GAPS.md` 的「当前缺口」里对上号，否则判红——新增缺口等于回归。
- 需要本机有 Chrome；可用 `CHROME_PATH` 指定。
- 改的是"某个 bug"时走 `scripts/fix.ps1`：强制「一个假设 + 一个文件」，验证失败**自动回退**，
  并把文件还原到开修前的字节。细则见 [`docs/BUGFIX.md`](docs/BUGFIX.md)。
- 收尾：`scripts/task.ps1 -Check`（确认都在范围内）→ `scripts/task.ps1 -Close`。
- **收尾还要做一次 neat-freak 自查**（agent skill：知识库洁癖）。三件事：注释还准不准、
  有没有和设计文档对不上的契约（函数名/参数/事件名/阈值）、有没有留下永远走不到的死代码。
  发现文档不一致**写进报告，不要自己改 `docs/`**——文档归一个人管，多人同时改必打架。
- 提交前会自动跑 `scripts/precommit.ps1`（BOM / doc-gate / ESM 语法 / 任务范围 / 图集门禁）；
  `.git/hooks/pre-commit` 会拦下不达标的提交，别用 `--no-verify` 绕过。
- **改了客户端片段就必须重新构建**：`node scripts/build-client.mjs` 会重写 `lib/client.js` 并生成
  `lib/client-build.json`（build id + fileSha256）。`--check` 三样都要绿；build id 不一致时客户端只
  `reload` 一次，不隐藏宠物。**尺寸只有一个来源**（`display.scale`），客户端不得上报/反推 `scale`。
- **冷启动与像素验收在 staging 做**（独立 `DSH_HOME` + `--port 3099` + 插件 junction），
  不要在用户正在用的 3080 上重启/重置：`test\run.ps1 -Api http://127.0.0.1:3099/sharkpig-games`、
  `node scripts/probe-pixels.mjs --url <token URL>`。
  跑 114 时还必须把 `$env:DSH_HOME` 指到同一个 staging home：脚本的存档一致性断言直接读
  `$DSH_HOME` 下的存档，不设会读真实用户存档并误报 113/114（2026-12-05 实测）。
- **起停 staging 只用 `scripts/staging.ps1 -StagingHome <temp> -Port 3099`**：它只接受
  `%TEMP%` 下带 `.spg-sandbox` 标记的目录，拒绝真实 home 和 3080。**禁止手写 `$home`/`Join-Path`**
  （PowerShell 的 `$Home` 是只读自动变量，赋值失败会静默落到 `%USERPROFILE%`，2026-12-05 踩过两次）。


## 5. 故障处理

| 症状 | 处理 |
|---|---|
| `dsh web` 起不来 | 先看 `~/.dsh/profiles/web/cordis.patch.yml` 是否被改坏；若有 `.bak`，直接覆盖回去：`Copy-Item cordis.patch.yml.bak cordis.patch.yml -Force` |
| 插件菜单不出现 | `dsh --profile web --dump-config` 里没有 `dsh-pet-games` → 重跑第 2 步 |
| `/sharkpig-games/state` 404 | 插件没加载：确认 profile 的 `dsh.profile.bundles` 含 `dsh-pet-games`，然后重启 |
| 405 / 接口报错 | 插件刚重载还没注册完，等 5–10 秒再试（`run.ps1` 已内置 30 秒轮询） |
| 面板打不开但接口正常 | 浏览器缓存：刷新页面（客户端脚本由 DSH 动态提供） |
| 存档疑似损坏 | 插件会自己备份成 `*.corrupt-<时间戳>` 并从 `.lastgood` 回滚；不要手工删存档 |

## 6. 卸载

```powershell
dsh plugin --profile web remove dsh-pet-games
# 重启 dsh web
```

存档保留，重新装回来数据还在。

## 7. 仓库里各目录的作用

| 路径 | 作用 |
|---|---|
| `docs/SPEC.md` | **不可协商的不变量**（什么算"对"）——开工先读这页 |
| `docs/BUGFIX.md` | 修 bug 的纪律：一个假设、一个文件、失败回退 |
| `core/` | **纯业务层**：规则/数值/状态转移；零 IO，`node --test test/core/*.test.mjs` 毫秒级（全量 `npm test` 约 110 秒） |
| `adapters/dsh/routes.js` | HTTP 分发（52 个接口），只做「读请求 → 调 core/宿主 → 写响应」 |
| `adapters/dsh/snapshot.js` | `/state` 投影（前端唯一状态出口）+ `json`/`readBody` 等 HTTP 工具 |
| `adapters/dsh/scheduler.js` | 每秒 tick、菜单自愈定时器、菜单点击长轮询 |
| `lib/index.js` | 宿主装配：读存档 → life/pet/pose → 接路由 → 起调度 → 收尾（~800 行） |
| `lib/character.js` | 角色档案加载（包内默认 → `$DSH_HOME/dsh-pet-games/character.json` → 环境变量） |
| `lib/lifecycle.js` | 唯一的「当前实例」权威（所有门都问它） |
| `lib/client.js` | 浏览器半侧（面板 UI、样式、交互）——由 `parts/` 生成，别手改 |
| `assets/food/*.png` | 12 种食材插图（由宿主 `/pic/` 提供） |
| `pet/` | **旧回退渲染的角色素材**：`鲨猪-animation/`(webm) + `鲨猪-config.jsonc` + `鲨猪-memes/`；只有 `-WithDshPet` 时才拷进 `~/.dsh/dsh-pet/pet/` |
| `tools/patch-client.mjs` | 修 dsh-pet 两个已知问题（切换动画白闪 / 工作状态卡死），幂等；`--list` 看逐条命中，`--check` 验“先加后撤”的顺序不变式，dsh-pet 升级后重跑 |
| `scripts/flash-probe.mjs` | 白闪门禁：CDP 驱动真 Chromium 逐帧采样两个 `<video>` 的 opacity，报“空窗/叠影”（`--switches N`） |
| `scripts/build-clip-catalog.mjs` | 从 `pet/` 的 webm 实测生成 `core/clip-catalog.js`（时长/帧数）；`--check` 给门禁用 |
| `scripts/pet-gate.ps1` | 发布门禁：客户端补丁顺序不变式 + 时基一致 + 白闪像素（真 Chromium）+ 时间线不变量 + 全量回归；`-SkipChrome` 可离线跑 |
| `scripts/director-timeline.mjs` | 时间线采样：独立宿主跑一段剧本，每 200ms 采一次租约，校验「片段都在目录里 / 无重复投递 / 四类租约都出现 / 收尾无锁」 |
| `install.ps1` | **一键安装**：默认只装本插件（R3 起不需要 dsh-pet）；`-WithDshPet` 才装旧回退 |
| `config/character.json` | **角色档案**：角色名/路由前缀/素材版本/片段名——换角色只改这里（见 [`docs/CHARACTER.md`](docs/CHARACTER.md)） |
| `cordis.patch.yml` | bundle patch：把插件挂进配置树 |
| `test/run.ps1` | 回归：前端真机 harness + 宿主 API + 构建自证 |
| `test/load-plugin.mjs` | 模块加载自检：桩 ctx 真跑一次 `apply()`（`node --check` 验不出的引用错误） |
| `test/guard-save.ps1` | 存档守卫：判定/修复被测试污染的存档 |
| `standalone/` | **独立运行**：最小宿主 + 假宠物 + 开发页，不启动 DSH 就能跑业务逻辑（见其 README） |
| `test/harness/` | 无头 Chrome 跑的测试页（含 React UMD） |
| `scripts/task.ps1` | 任务闸门：目标 + 允许改动的文件清单 |
| `scripts/fix.ps1` | 修 bug：单假设 + 单文件 + 失败自动回退 |
| `scripts/deploy.ps1` | 部署：语法门禁 + 快照（lib/core/adapters）+ 重载 + 构建 hash 自证 + 路由契约探针 + 失败回滚 |
| `scripts/debug.ps1` | 客户端自检台：服务端状态 + 浏览器心跳 + 能力清单比对（查前端问题先跑它） |
| `scripts/timeline.mjs` | 姿态时间线采样：谁在什么时刻投了什么片（闪切/卡住/该躺没躺） |
| `scripts/inspect.mjs` | CDP 页面探针：DOM/命中测试/控制台/截图（`--attach` 连已登录的 Chrome） |
| `scripts/probe-http.mjs` | 路由与静态资源契约探针（改过路由/图片路径后必跑） |
| `scripts/regen-meme.mjs` | 表情包灰污：检测 / 重绘 / 合成 / 验收一体（`--check` 不联网，可当素材验收标准） |
| `docs/DEBUG.md` | 排障工具箱：按 bug 类型查表（从历史修复反推） |
| `scripts/install.ps1` | 转发到根目录 `install.ps1`（兼容旧命令；参数透传） |
| `scripts/install-hooks.ps1` | 安装 `.git/hooks/pre-commit`（钩子不进版本库，clone 后必跑一次） |
| `scripts/precommit.ps1` | 提交前门禁：BOM / doc-gate / ESM 语法 / 任务范围 |
| `scripts/doc-gate.ps1` | neat-freak 机械子集：文档尺寸、相对时间词、路径真实性、反膨胀、脱敏 |
| `scripts/atlas-gate.mjs` | 图集构建期门禁：页数/文件/尺寸/帧矩形/体积（precommit 第 ⑤ 步） |
| `scripts/probe-pixels.mjs` | 像素门禁：真 Chromium 断言渲染比例 = `display.scale`、只有一只宠物 |
| `scripts/perf-probe.mjs` | 空闲成本探针：10s 的 TaskDuration 占比、rAF 帧数、堆 |
| `scripts/staging.ps1` | 受守卫的 staging 起停：只认 `%TEMP%` + `.spg-sandbox`，拒绝真实 home/3080 |
| `docs/ROADMAP.md` | 进度权威：里程碑、任务板、验收矩阵、协作纪律 |
| `docs/ADR-002-pose-authority.md` | 姿态/尺寸单一权威：客户端只报事实、build id、快照契约 |
| `scripts/dsh-home-guard.ps1` | DSH_HOME 守卫：拒绝把用户主目录当 home；沙箱删除只认 `.spg-sandbox` 标记 |
| `scripts/backup-dsh-home.ps1` | 备份 `~/.dsh` 的会话/存档/profile 清单（保留 10 份，在 `.dsh-backups/`） |
| `docs/INCIDENT-2026-11-27.md` | 事故复盘：`~/.dsh` 被整目录删除的根因、时间线与三条铁律 |
| `scripts/hooks/pre-commit` | 钩子权威副本（进版本库，由 install-hooks 安装到 `.git/hooks/`） |
| `CHANGELOG-optimization.md` | 逐轮改动记录 |
