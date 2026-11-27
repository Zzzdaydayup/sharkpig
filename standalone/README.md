# 独立运行（不启动 DSH）

把插件的**宿主半边**跑在一个最小宿主上，不需要 DSH、不需要浏览器插件机制、不需要真宠物。

```
node standalone/host.mjs          # http://127.0.0.1:8788
```

打开 <http://127.0.0.1:8788> 就是开发页：左边按钮（番茄钟 / 喂食 / 心情 / 菜单），
中间是宠物舞台（**播的是角色包里真的 webm**），右边是 `/state` 实时快照。

## 为什么要有它

以前改任何一行业务逻辑，验证链路是：`deploy.ps1` 覆盖真机 `node_modules` → 重启 `dsh web` →
刷新页面 → 用眼睛看。反馈环里有两件不该存在的东西：**真宿主**和**真数据目录**。
为了让这个链路"自动一点"，才长出了 harness、probe、selftest、watchdog——工装就是这么膨胀起来的。

独立运行把这两件拿掉了：

| 以前 | 现在 |
|---|---|
| 改数值要重启 DSH | `node standalone/host.mjs`，秒级 |
| 存档在 `~/.dsh`，测试会写脏 | 存档在 `standalone/.data/`，随便删 |
| 只能靠肉眼看白闪 | 宠物收到的每条 `/anim`、`/broadcast` 都可在 `/_events` 里查 |
| 菜单点击只能真点 | `POST /dsh-pet-7340/_click {label}` 注入 |

## 它做了什么（三个文件）

| 文件 | 职责 |
|---|---|
| `standalone/host.mjs` | 最小宿主：伪 `ctx`（只实现 `webServer.register` / `effect`）+ HTTP 服务 + 静态开发页 |
| `standalone/pet.mjs` | 假宠物：实现 dsh-pet 的公开 HTTP 面（`/config` `/state` `/anim` `/broadcast` `/lock` `/menu/item` `/menu/events` `/thumb`），并从角色包读真素材 |
| `standalone/ui.html` | 开发页：纯 HTML/JS，不依赖 DSH 客户端运行时 |

`lib/index.js` 一行没改。它只要求宿主提供 `ctx.webServer.register({kind:'prefix',path,handler})`、
`ctx.webServer.port`、`ctx.effect(fn)`——独立宿主实现的就是这三样。

## 隔离边界

- **DSH_HOME**：`standalone/.data`（在 `import` 插件之前设好，因为 `lib/save.js` 在模块求值时就读它）。
  想换目录：`SHARKPIG_HOME=D:/tmp/spg node standalone/host.mjs`
- **角色包**：默认读本机 `~/.dsh/dsh-pet/pet`（只读）。指定别的：`PET_PACK_DIR=...`
- **端口**：默认 8788，可 `PORT=9000`

不会碰 `~/.dsh` 里的任何会话、存档、profile。

## 它现在**还**不能做的

- 真实面板 UI（`lib/client/parts`）跑不起来：它依赖 DSH 的客户端运行时（React + slot + connection）。
  独立页是另一套最小 UI。下一步给客户端加一个 `adapters/web/` 薄壳后，两边就能共用同一份面板。
- 碎碎念/配图这类要模型的路径：没有 `ctx.llm`，会走兜底文案。

## 下一步（架构整改的落点）

1. 把 `lib/` 里的纯逻辑抽到 `core/`（番茄钟状态机、食堂数值、奖励抽取、心情阈值）——零 IO；
2. `adapters/dsh/` 与 `adapters/standalone/` 各 ~100 行，都只做「HTTP/事件 ↔ core」；
3. 测试分三层：`node --test core/`（毫秒级，CI 可跑）→ `standalone` 冒烟（不用 DSH）→ 发布前一次真机人眼。
