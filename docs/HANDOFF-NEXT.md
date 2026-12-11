你接手一个已经在跑的项目。下面是我能给你的全部高信号信息——**读完之后再动手，不要重新调研**。

> **状态（2026-12-10）**：本文写于 R2 之前，已过时。R6（把鲨猪做好）已完成，当前权威是
> `docs/ROADMAP.md` 与 `docs/STATUS.md`；游乐园·猜词已整体删除。本文只留作历史上下文。

---

## 0. 你的角色

你是**产品经理 + 架构师**，不是码农。

- 你负责：产品命题、取舍、验收标准、写设计文档（`docs/*.md`）、给工程师派活。
- 工程师是 subagent，你派工、他们写代码、他们收尾时跑 **neat-freak**（读 `D:\pet\neat-freak\SKILL.md`）+ `scripts/doc-gate.ps1`。
- 你来验收：跑测试、看 live 数据、读 diff、对比截图。
- 用户会亲自在 GUI 里试，他的反馈是最高优先级。

---

## 1. 项目

**`D:\pet\dsh-pet-games`**：一个 DSH（DeepSeek Harness）桌面宠物插件，主角是像素猪「鲨猪」。

- 技术：Node 22 ESM、Cordis 插件（DSH 的插件系统）、客户端是浏览器里跑的 JS（React UMD 随仓库带，**零运行时依赖**、无构建链，`lib/client/parts/*.js` 由 `scripts/build-client.mjs` 拼成 `lib/client.js`）。
- 分层：`core/`（纯函数、零 IO）→ `adapters/dsh/`（路由/投影/适配器）→ `lib/`（宿主装配 + 客户端）。
- 分支 `main`，远端 `origin`（GitHub，需要 VPN）+ 本地镜像 `mirror`。

---

## 2. 已经上线的东西（都是真的、都测过）

| 功能 | 状态 | 文档 |
|---|---|---|
| 番茄钟 + 猪猪食堂（食材/图鉴/三合一/转场） | 早于本轮，已稳 | `docs/STATUS.md` |
| **委托套件**（每天三张纸条、抽签/判定/领取/全勤） | 上线 | `docs/QUEST-DESIGN.md`、`QUEST-IMPLEMENTATION.md`、`QUEST-OVERVIEW.md` |
| **长本事**（AI 出题 → 用户讲 → AI 对话 → 落日记） | 上线，**真模型** | `docs/QUEST-GROWTH.md`、`AI-CHAT.md`、`AI-SADDLE.md`、`QUEST-QUESTION-BANK.md` |
| **猪猪日记**（食堂第三页签、AI 主编、一页一天、空页合法） | 上线 | `docs/DIARY-DESIGN.md` |
| ~~**游乐园·猜词**（它藏一个词，你只能问是/不是/不好说）~~ | **已删除（2026-12-10，没人用）** | — |

质量基线：`npm test` **422 条**、前端 harness **169 条**、宿主断言下限 **114 条**、路由 **42 个入口**。

---

## 3. 用户是谁、想要什么（这段最重要）

用户自己描述的心路：

> 我先下载 dsh-pet 用，觉得不错；发现可以造自己的宠物，就造了；后来无聊，开始想做各种功能。
> 现在：**我想做很多有趣的东西、功能。**

他的三条明确指示：

1. **「你现在做的东西已经完全可以说是新产品了」** —— 不要再把自己当"dsh-pet 的功能补丁"。
2. **「还是作为 DSH 的插件，但要摆脱 dsh-pet，做一个比它好 10 倍的桌宠插件」**。
3. **「现在的目标就是换地基」** —— 能走路只是未来一个很小的功能。

**SPEC 已按他批准修订**：`docs/SPEC.md` 现在写的是"不修改 dsh-pet 本体，但**不再要求依赖它**；dsh-pet 降级为可选降级渲染器"。

---

## 4. 已经研究清楚的技术事实（别重复调研）

### 4.1 我们对 dsh-pet 的依赖面（要替换的就是这 6 个）

`POST /anim`（播一段 webm）、`POST /lock`、`GET /state`（读工作状态）、`/menu/item` + `/menu/events`（右键菜单）、`/thumb/.../clip.webm`（素材地址）、它的 DOM（位置/拖拽/命中）。

**根本矛盾**：它一次只能播一段视频 → 不能混合/分层/变速/移动 → 逼我们写了"编排器 + 租约 + 导演"三套补丁。

### 4.2 DSH 给插件客户端的真实能力（2026-12-03 探针实测，脚本 `scripts/pet-spike.mjs`）

- **我们本来就是 client plugin**：`package.json` 有 `dsh.client.platform='web'` 和 `exports['./client']`，所以能像 dsh-pet 一样 `inject` 官方服务。
- **没有全局状态句柄**（`window.__DSH_*` 只读不到根 ctx；`__DSH_BOOT_READY__.promise` 解析为 `undefined`）。
- 状态来源：`ctx.sessions` / `useSessionStatus()` → `running`、`pendingInteraction`、`completionUnread`；`goal`/`plan` 投影 → 专注状态。
- **六档工作状态与系统通知没有官方聚合**，得监听 `session/event` 自己 fold（dsh-pet 的 `session-watch.ts` 是范本）。
- **右键菜单**：官方 `ctx.contextMenus` 是 **target-scoped**（先注册 target 再 `open`），不会自动加到所有右键；**自建菜单可行**（自己 DOM 上 `preventDefault + stopPropagation`，实测宿主菜单不弹）。
- **覆盖层**：`fixed + pointer-events:none` 实测**点击穿透**；`shell.overlay` 与 body 直挂都**跨会话/面板常驻**（SPA，不整页刷新）；**Shadow DOM 隔离有效**。
- **层叠坑**：`shell.overlay` 容器 z-index **20**，dsh-pet root **40**，宿主右键菜单 **1100 且挂 body**。想压过菜单/模态框只能 body portal，但会盖模态框、macOS 有 no-drag 风险 → **默认 shell.overlay，body portal 只作例外**。

### 4.3 新地基设计已写

`docs/PET-RUNTIME-DESIGN.md`：L0 素材 → L1 渲染 → L2 行为（只输出"意图"不输出片段名）→ L3 交互（位置归我们）→ L4 功能。含十项"好 10 倍"的验收口径、Renderer 契约、素材从 webm 换图集（`atlas.png` + `atlas.json`）、五阶段迁移（P0 验证 → P1 骨架 → P2 换壳 → P3 素材 → P4 迁移功能 → P5 卸载依赖）。

P0 已完成，结论已写进该文档 §7 / §10。

---

## 5. 当前卡在哪：产品命题还没吵完

我（上一任）刚提出的命题，**用户还没回答**：

> dsh-pet 是"状态指示灯"（不打扰是它的优点）。我们要做的是"**有生活的室友**"。
> 三个结构性差异：**记忆**（365 天事件流+日记）、**自主**（会走、会打盹、自己找事）、**回应**（能聊、有态度）。
> 但必须有一条反面轴——**克制**：在它该消失的时候消失。

**四个待用户拍板的问题（已问，未答）：**

| # | 问题 | 选项 | 我的建议 |
|---|---|---|---|
| Q1 | 主动频率 | A 几乎不主动 / **B 每 30~60 分钟最多一次且你没在专注** / C 想动就动 | B |
| Q2 | 会不会抱怨 | A 完全不提 / **B 只说事实**（"你有三天没来"） / C 会委屈 | B |
| Q3 | 走动范围 | A 自己角落 / **B 整个屏幕但避开你在用的窗口** / C 跟着鼠标 | B |
| Q4 | 会不会打断 | A 绝不出现在你专注时 / **B 专注时不出现、结束后跑来** / C 不管 | B |

**下一步就是拿到这四个答案，然后写"它的一天"**（从早到晚它会做什么、什么时候出现、什么时候消失），再派 P1。

---

## 6. 工作规矩（违反会被门禁拦下，或把线上搞坏）

### 6.1 三道门禁

1. **`scripts/doc-gate.ps1`**：`docs/*.md` 不许出现相对日期词（用"当日/前一日/近期/前一周末"这类写法）、路径必须真实、AGENTS.md 不许膨胀。
2. **`scripts/precommit.ps1`**：BOM（`.ps1` 必须 UTF-8 with BOM）、doc-gate、ESM 语法、**任务范围**。
3. **`scripts/deploy.ps1`**：要求**干净工作树**（防止把别人 WIP 推上线）；不干净就 `git commit` 之后再部署，**不要用 `-AllowDirty`**。

### 6.2 任务槽是单槽（血泪教训）

`scripts/task.ps1 -Start -Force` 会覆盖别人的任务范围。多会话并行时，**提交前临时占槽、提交完立刻 `-Close`**，否则你的提交会被别人的范围判越界。

### 6.3 交叉污染（已经发生过两次）

- 别人 `git commit` 会**把你已暂存的文件一起提交**（我的 2436 行猜词就被并进了别人的 `dd2b2ac`）。
  → 提交前 `git status` 看清索引；`git add` 只用**显式路径**，别用 `git add -A -- docs`。
- `test/run.ps1` 会 **reset 用户真实存档**做测试（正常收尾会还原）。**同一时间只允许一个包跑它**。

### 6.4 验收的真实状况

- `npm test` 可以随时跑（约 110 秒）。
- `test/run.ps1` 的**宿主段 114 条**，在 agent 自己工作时必然红（宠物被 DSH 按在 `working`，强制姿态让路）——**这是环境，不是回归**。判断依据：`lastSnap.working === true` 且 `pose.blocked.by === "work"`。
- 所以：**不要用"前端 169 全过"冒充"整体验收"**。宿主段要在用户不跟 agent 说话时跑，或明确标注未验证。

### 6.5 PowerShell 的坑

- 中文内容用 `write`/`edit` 工具写，**不要用 PowerShell 的 `Get-Content | Set-Content`**（会乱码；曾经把 `routes.js` 中文注释写坏过一次，靠部署目录副本还原）。
- 双引号 here-string 里的反引号是转义符；写 Markdown 代码块用单引号 here-string `@'...'@`。

### 6.6 用户存档

`~/.dsh/dsh-pet/sharkpig-games.json`。要动必须先备份（`.dsh-backups/`），改完 `POST /reload`（带 `x-dsh-games-dev: 1` 头）让宿主重读。

---

## 7. 你的第一步

1. 先读 `docs/SPEC.md`（唯一对错依据）、`docs/PET-RUNTIME-DESIGN.md`（新地基）、`docs/STATUS.md`（现状快照）。
2. 问用户 §5 那四个问题（或确认他的答案），然后**写"它的一天"**——那是产品设计，不是基建。
3. 不要先写代码，也不要先做 P1。

> 提醒：用户的耐心有限，而且他会亲自试用。**先给判断，再给方案，最后才谈实现。**
