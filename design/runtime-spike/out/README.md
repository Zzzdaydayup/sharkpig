# out/ 为什么是空的

本 spike 的全部二进制产物（图集 PNG/WebP、截图、raw 帧）和 JSON 汇总都**已经生成**，但生成它们的
Node 进程跑在 DSH 的 Windows 沙箱里：沙箱子进程**不能写仓库目录**（`D:\pet\dsh-pet-games\**`
没有 low integrity 标记，写入直接 `EPERM`），只有 `D:\pet` 根和它下面**由 Node 新建**的目录可写。

所以产物暂时落在：

```
D:\pet\runtime-spike-work\out\
```

在普通终端（或把会话切到完全权限）执行一次即可带回（图集+截图+JSON 共约 42MB）：

```powershell
New-Item -ItemType Directory -Force design\runtime-spike\out | Out-Null
robocopy D:\pet\runtime-spike-work\out design\runtime-spike\out /E /XD raw
# raw/（562MB 逐帧 RGBA）需要的话：去掉 /XD raw；也可用 extract.mjs 重新生成
```

复制后本目录应包含：

| 文件 | 内容 |
|---|---|
| `atlas.json` | compact 变体：frames / rects / off / fps / loop / anchor（预览页读它） |
| `atlas-native.json` | native 变体（10 页，24fps 原尺寸） |
| `atlas-perclip.json` | perclip 变体（3 页，12fps 0.77×） |
| `compact/page-00.png` + `.webp` | 单页图集（2048×2037） |
| `native/page-00..09.png` + `.webp` | 原生保真图集（10 页） |
| `perclip/page-00..02.png` + `.webp` | 每动作一页的中间方案（3 页） |
| `shot-a-actions.png` | 三个动作并排 |
| `shot-b-atlas-vs-source.png` | 源帧 vs 图集 1:1 + 6× 放大 |
| `shot-c-preview.png` | 预览页布局的离线合成（**不是浏览器截图**） |
| `_noise.png` | 半透明噪点可视化 |
| `extract.json` / `summary.json` / `variants.json` / `psnr.json` / `loop.json` | 全部实测数字 |
| `raw/*.rgba` | 逐帧 unpremultiplied RGBA（约 562MB，可删；重新生成：`node extract.mjs`） |

> `raw/` 占了绝大部分体积（562MB），只想看图的话按上面命令排除它即可。

也可以直接重跑一遍（需要本机有 ffmpeg，或 `--ffmpeg` 指定路径）：

```powershell
node design/runtime-spike/run-all.mjs --out design/runtime-spike/out
```
