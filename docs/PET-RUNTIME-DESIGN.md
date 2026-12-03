# 新地基：自己的桌宠运行时（2026-12-03）

> 目标不是"给 dsh-pet 打补丁"，是**重做一个比它好 10 倍的 DSH 桌宠插件**。
> 仍然是 DSH 插件，仍然活在 DSH 页面里——但**渲染、素材、行为、交互全部归我们自己**。

---

## 0. 为什么必须换地基（不是审美问题）

当前我们对 dsh-pet 的依赖面，一共六件事：

| 依赖 | 用它做什么 | 它的问题 |
|---|---|---|
| `POST /anim { clip: url }` | 播一段 webm | **一次只能播一段**：不能混合、不能分层、不能变速、不能按部位动 |
| `POST /lock` | 占住宠物，停掉随机动作 | 用"锁 + 租约"去补渲染器的无能，于是有了编排器/导演/让路三套机制 |
| `GET /state` | 读"屏幕上是什么"、工作状态 | 状态是它算的，我们只能事后补救 |
| `/menu/item` `/menu/events` | 右键菜单 | 菜单归它，我们的入口是"寄人篱下" |
| `/thumb/.../clip.webm` | 素材地址 | 素材是**整段视频**：不能组合、体积大、每次换素材要重录 |
| 它的 DOM（`.dsh-pet-root`） | 位置、拖拽、命中 | 位置和拖拽不归我们，走动、避让、贴边全都做不了 |

**一句话：它是"视频播放器 + 固定位置"，我们要的是"有状态的角色"。**

---

## 1. 十项"好 10 倍"的验收口径（先定标准，再动手）

| # | 维度 | dsh-pet 现状 | 我们的目标 |
|---|---|---|---|
| 1 | 表现力 | 单片段点播 | **分层 + 混合 + 变速 + 参数化**（边吃边困是叠出来的） |
| 2 | 空闲 CPU | 视频常驻解码 | **<1%**（无变化时不重绘） |
| 3 | 素材体积 | 45 个 webm，数十 MB | **一张图集 + 一份 JSON**，目标 <10MB |
| 4 | 加一个行为 | 要录视频 | **加一份配置**，不改代码 |
| 5 | 可测性 | 黑盒（看视频） | 渲染器有**假实现**，行为可单测 |
| 6 | 不干扰宿主 | 全局样式 | **CSS 隔离、焦点不抢、`prefers-reduced-motion` 尊重** |
| 7 | 可扩展 | 单角色 | **多角色 / 换肤 / 场景** 是数据结构，不是改代码 |
| 8 | 生命周期 | 宿主自理 | **单实例权威 + 启停干净 + 热更新** |
| 9 | 素材管线 | 手工放 webm | **一条命令从源生成图集 + 目录**，CI 可校验 |
| 10 | 降级 | 只能播或不能播 | WebGL → Canvas2D → 静态帧，**三档** |

---

## 2. 分层

```
┌─────────────────────────────────────────────────────┐
│ L4 功能（委托 / 日记 / 游乐园 / 番茄钟）              │  ← 只依赖 L2 的意图与事件
├─────────────────────────────────────────────────────┤
│ L3 交互（指针、拖拽、菜单、命中、快捷键）             │
├─────────────────────────────────────────────────────┤
│ L2 行为（状态机 + 行为树 + 意图）                     │  ← 纯逻辑，零 DOM
│     输出：{ action, intensity, mood, duration }      │
├─────────────────────────────────────────────────────┤
│ L1 渲染（Renderer 接口 + Canvas2D/WebGL 实现）        │  ← 只认意图与图集
├─────────────────────────────────────────────────────┤
│ L0 素材（图集 + 动画表 + 角色档案）                    │
└─────────────────────────────────────────────────────┘
```

**核心纪律：L2 不认识"片段"，只认识"意图"。** 这是摆脱视频素材的关键。

---

## 3. L1 渲染器契约（我们定义，dsh-pet 将来只是其中一个实现）

```js
interface Renderer {
  capabilities: {
    blend: boolean;        // 能否同时播两个动作
    layers: number;        // 可叠加层数
    transform: boolean;    // 能否改位置/缩放/翻转
    speed: boolean;        // 能否变速
  };
  mount(container, character): Promise<void>;
  play(intent, { fadeMs, loop }): void;   // intent = { action, intensity, mood }
  setTransform({ x, y, scale, flip }): void;
  hitTest(clientX, clientY): boolean;     // 像素级（alpha）或包围盒
  destroy(): void;
}
```

- `capabilities` 决定降级策略：dsh-pet 适配器声明 `blend:false, transform:false`，退化到"挑最接近的片段"；
- 我们的 Canvas 渲染器 `blend:true, layers:3, transform:true, speed:true`；
- **L4 功能只调 L2**，永远不 import 渲染器。

---

## 4. L0 素材：从"视频"换成"图集 + 动画表"

```
assets/pet/
  atlas.png            # 所有帧拼一张，按行分动作、按列分帧
  atlas.json           # { action: { frames:[[x,y,w,h]...], fps, loop, blends:[...] } }
  character.json       # 角色档案：尺寸、锚点、动作别名、语调
```

- 构建：`scripts/build-atlas.mjs` 从**源帧**（现在可从 45 个 webm 抽帧）生成图集与 JSON；`--check` 给门禁用；
- 运行：一次解码，按帧绘制；**无视频解码器**；
- 混合：同一骨骼的不同层（身体 / 表情 / 道具）分别绘制，`intensity` 直接映射到帧区间或插值；
- 迁移期：保留 `renderer-dshpet`，把"意图"翻译成最接近的片段名——**旧素材不浪费**。

---

## 5. L2 行为：状态机只做三件事

1. **决策**：这一刻它想干什么（优先级：强制 > 交互 > 任务 > 自发）
2. **调度**：什么时候能被打断、打断了怎么回来
3. **输出意图**：`{ action, intensity, mood }`，交给渲染器

对比现有的"编排器 + 租约 + 让路"：那套东西存在的唯一理由是**渲染器不会排队**。渲染器会排队之后，L2 只剩"决定做什么"。

行为用**数据**描述（加一个行为 = 加一份 JSON）：

```json
{ "id": "stretch", "when": { "idleMin": 30, "mood": ["ok","full"] },
  "intent": { "action": "stretch", "intensity": 1 }, "weight": 3, "cooldown": 600 }
```

---

## 6. L3 交互：位置归我们

- 透明的全屏覆盖层（`position:fixed; inset:0; pointer-events:none`），**只有宠物包围盒接收事件**；
- 拖拽：指针捕获 + 惯性 + 贴边吸附；
- 走动：`setTransform` 每帧推进，走到目标点；
- 右键菜单：**我们自己的**（不再寄居 dsh-pet）；
- 命中测试：优先 alpha 检测，退化到包围盒。

---

## 7. DSH 集成（未知项已标出，先验证再动手）

**我们本来就是 client plugin**（`package.json` 有 `dsh.client.platform: 'web'`、`exports['./client']`），
所以能像 dsh-pet 一样 `inject` 官方服务。以下是 2026-12-03 探针实测后的结论：

| 要接的东西 | 原来的来源 | 换地基后的来源 | 证据 |
|---|---|---|---|
| 挂载到页面 | dsh-pet 的 root | **`ctx.slots.inject('shell.overlay')`**（root 级、跨会话/面板常驻，实测同一 DOM 节点不被重挂） | `scripts/pet-spike.mjs` |
| "在工作" | `/state` 的 sections | `ctx.sessions` / `useSessionStatus()` → `running`（**布尔**，不是六档） | 同上 |
| "在等用户" | 同上 | `pendingInteraction` / `completionUnread` | 同上 |
| "专注中" | 同上 | `goal` / `plan` 投影（`phase`） | 同上 |
| 六档工作状态 | 它算好的 | **没有官方聚合**：监听 `session/event` 自己 fold | 同上（dsh-pet 的 `session-watch.ts` 是范本） |
| 系统通知 | 它的 notify 帧 | **没有全局 feed**：自己从 `session/event` 生成 | 同上 |
| 右键菜单 | `/menu/*` | 官方 `ctx.contextMenus`（**target-scoped**，要先注册一种 target）；或自建菜单（`preventDefault + stopPropagation`，实测宿主菜单不弹） | 同上 |
| 配置/角色档案 | `character.json` | 沿用，扩展字段 | 明确 |
| 生命周期/单实例 | `lifecycle.js` | 沿用 | 明确 |

**层叠事实（别踩）**：`shell.overlay` 容器 `z-index:20`，dsh-pet root `z-index:40`，
宿主右键菜单 `z-index:1100` 且挂在 `body`。**不要指望用 z-index 压过宿主菜单/模态框**——
要压就必须 body portal，代价是会盖住模态框、且 macOS 上有 no-drag 风险。
所以默认走 `shell.overlay`，body portal 只作显式例外。

**这三条 ⚠️ 决定架构细节，必须先做可行性验证（见 §10 第 0 步）。**

---

## 8. 性能预算（写成测试，不靠感觉）

| 指标 | 预算 | 怎么测 |
|---|---|---|
| 空闲 CPU | <1% | rAF 空转不重绘；`performance.measure` 采样 |
| 每帧耗时 | <4ms（1080p 覆盖层） | 帧内计时，超预算自动降频 |
| 内存 | <60MB | 图集解码后常驻，无视频 |
| 首次可见 | <300ms | 图集分块加载，先出 idle 首帧 |
| 页面隐藏 | 0% | `visibilitychange` 停 rAF |

---

## 9. 迁移路径（旧的不白做）

| 阶段 | 内容 | 前置 |
|---|---|---|
| **P0 验证** | 三条未知的可行性（见 §10） | 无 |
| **P1 骨架** | Renderer 契约 + 假渲染器 + Canvas2D 渲染器（只跑 idle/走/吃） | P0 |
| **P2 换壳** | 我们的 root/菜单/拖拽/位置接管；dsh-pet 并存但不再驱动 | P1 |
| **P3 素材** | 从 webm 抽帧 → 图集 → 行为表；`renderer-dshpet` 退居降级 | P2 |
| **P4 迁移功能** | 番茄钟/食堂/委托/日记/游乐园改调 L2 意图 | P3 |
| **P5 收尾** | 卸载 dsh-pet 依赖；文档与门禁更新 | P4 |

---

## 10. 第 0 步：三个可行性验证（先做这个，别先写代码）

1. **DSH 给插件客户端暴露了什么？**
   有没有办法读到"当前会话在工作 / 有通知 / 专注中"，而不经过 dsh-pet？
2. **右键菜单归谁？**
   DSH 是否有插件菜单 API；没有的话，自建菜单会不会与 DSH 的全局右键冲突。
3. **覆盖层的能力边界**
   我们的 `position:fixed` 层能否常驻在 DSH 页面最上层、且不挡交互；页面路由切换时会不会被清掉。

**结论必须是"有证据的能/不能"，不是"应该可以"。**

> **已验证（2026-12-03）**：`node scripts/pet-spike.mjs --token <token>`。
> - Q1：没有全局状态句柄（`__DSH_BOOT_READY__.promise` 解析成 `undefined`）；
>   必须作为 client plugin 注入 `sessions` / `goal` / `plan`，六档状态自己 fold。
> - Q2：官方菜单是 target-scoped；自建菜单实测不触发宿主菜单、空白处宿主也不拦。
> - Q3：`fixed + pointer-events:none` 可点击穿透；body 直挂与 `shell.overlay` 都跨会话常驻；
>   Shadow DOM 隔离有效；`shell.overlay` 的 z-index 压不过宿主菜单（1100）。

---

## 11. 不做

| 不做 | 原因 |
|---|---|
| 另开原生窗口（Tauri/Electron） | 用户明确要"还是 DSH 插件" |
| 保留视频作为主素材 | 不可组合，是这次要摆脱的根本 |
| 兼容 dsh-pet 的全部行为 | 我们是替代品，不是复刻品 |
| 一次换完 | 分五阶段，每阶段可回滚 |
