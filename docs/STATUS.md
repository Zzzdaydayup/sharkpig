# 当前状态（2026-12-05 · R1 地基收口）

> 进度权威在 [`ROADMAP.md`](ROADMAP.md)；这里只写"现在是什么状态、哪些已验证、还差什么"。
> 判断"是不是 bug"看 [`SPEC.md`](SPEC.md) 与 [`ADR-002-pose-authority.md`](ADR-002-pose-authority.md)。

## 1. 一句话

新运行时的地基已经收口：**尺寸/姿态由宿主单一权威**（客户端只报事实、不写决策），客户端产物带
build id 自证；`npm test` **558** 全绿、`test/run.ps1` **169 + 114** 全绿、像素门禁连续 **3 次冷启动**
同一结果。旧 `dsh-pet` 仍是可选降级渲染（R3 才拔）。

## 2. 结构现状

| 层 | 规模 |
|---|---|
| `core/` | 20+ 纯函数模块；`test/core/*` 毫秒级 |
| `adapters/dsh/` | `routes.js` 45 个接口、`snapshot.js`、`scheduler.js` |
| `lib/` | `index.js` 1499 行（棘轮 1500）、`runtime.js` 新运行时宿主、`director.js` 旧编排（R2 退场） |
| 客户端 | `parts/` 15 个片段 → `lib/client.js` 7005 行；构建产物带 `SPG_BUILD` |
| 素材 | `assets/pet/atlas` 9 页 / 457 帧 / 4.95 MiB（q90 WebP） |
| 角色档案 | `config/character.json`：`display.petWidth=420` + 图集 `sourceSize=640` → `scale=0.65625` |

## 3. 已验证（2026-12-05，全部本机自证）

| 项 | 结果 |
|---|---|
| `npm test` | **558 / 558**（core 424 + integration 134），约 208 秒 |
| `test/run.ps1`（staging 3099） | 前端 **169**、宿主 **114**，`===== 全部通过 =====` |
| 构建自证 | `index=53647f62… client=26ec6044…`，`client-build.json` 的 `fileSha256` 一致 |
| 像素门禁 | 画布 319×297 → 屏幕 **209.344 × 194.906 px**，比例 **0.65625**；3 次冷启动一致 |
| 图集门禁 | 81 项 PASS（9 页 / 9 动作 / 457 帧 / < 10 MiB） |
| doc-gate | 通过（含一次门禁误报修复） |
| 单实例权威 | `active id=spg#1#…` 唯一 |

## 4. R1 改了什么（为什么）

1. **尺寸只有一个来源**：`display.scale = petWidth / sourceSize`，`createLife` 用它初始化，
   `pose/set` 不再接受 `scale`。宿主重启、旧页面、任何历史 bundle 都改不了尺寸。
2. **姿态落盘**：`settings.pose = {x, y, flip, v:2}`；启动时有合法存档 → `settled=true`，
   否则 `settled=false` 让客户端**只摆一次**位置（位置是服务端状态，客户端只报事实）。
3. **旧 bundle 不能改尺寸**：`/runtime/input` 的姿态写入忽略 `scale`，但**照常接受** x/y/flip——
   旧页面仍可拖拽，用户不需要刷新页面来"恢复"任何操作。
4. **build id 交付自证**：构建时注入 `SPG_BUILD` 并写 `lib/client-build.json`；客户端与服务端 id
   不一致时只 `reload` 一次，不隐藏宠物（尺寸本来就不会错，隐藏反而更糟）。
5. **门禁补齐**：图集构建期门禁接进 `precommit`；像素门禁（真 Chromium）断言渲染比例；`run.ps1 -Api`
   可在 staging 跑完整 169+114；`deploy.ps1` 识别 junction（不再"自己拷自己"冒充部署自证）。
6. **修掉三条存量红**：`atlas.test` 的 contextmenu 旧断言（P4 真机行为变更后一直没人跑全量）、
   doc-gate 把 `*.json` 误判成 `*.js` 路径、旧 director 的 `blocked` 丢了 `by:'work'` 诊断。

## 5. 已知行为（别当 bug 修）

| 现象 | 原因 |
|---|---|
| 未刷新的旧页面能拖但不能改大小 | 姿态写入忽略 `scale`，这是 SPEC-C6 的要求 |
| 首次启用 / 换存档时宠物会先摆一次位 | `settled=false` 的一次性摆位，之后位置进存档 |
| build 不一致时页面可能刷新一次 | 尽力换新 bundle；刷新后仍不一致就继续渲染，不隐藏 |
| 旧 director 的锁可能残留 60s | 已知；旧编排在 R2 整体退场，测试里已加显式前置释放 |

## 6. 还差什么

| 里程碑 | 内容 |
|---|---|
| R2 | 旧 `director`/`mood-show` 退场；面板/日记/委托改调 L2 意图；锁与双写者的最后尾巴 |
| R3 | 安装不再需要 `dsh-pet`；缺失时自动降级 Canvas2D；文档与门禁更新 |
| R4 | 十项"好 10 倍"口径：分层/混合、三档降级、空闲 CPU、多角色 |

## 7. 环境

- 线上发布：0.3.0 由 `_diag/r1-deploy.ps1` 在 R1 报告后自动执行（停机约 10 秒；先迁移 `settings.pose` 再起机，
  存档有 `.bak-r1-*` 备份），自检证据在 `_diag/r1-postdeploy.json`。
- staging：独立 `DSH_HOME`（`%TEMP%\spg-staging-*`）+ 3099 端口 + 插件 junction，可随时复跑验收。
- 复跑命令：`test\run.ps1 -Api http://127.0.0.1:3099/sharkpig-games`、
  `node scripts/probe-pixels.mjs --url <token URL>`、`node scripts/atlas-gate.mjs`。
