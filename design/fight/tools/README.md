# 打鲨猪 · 素材生成管线（`design/fight/tools/`）

把「角色原动画 / 绿幕 AI 动作片」变成网页能直接用的 PNG 帧序列。

```
pet/鲨猪-animation/*.webm ──clip-frames.mjs──> ref/*.png（参考帧）
                                     │
                                     ├──> gen-clip.mjs ──> ref/gen/*.mp4（绿幕动作母片）
                                     │                        │
                                     └────────────────────────┴──clip-frames.mjs──> 帧序列（PNG，带 alpha）
```

本机**没有 ffmpeg**，解码全靠 headless Chrome + CDP（Chrome 158 实测）。三个脚本都是零依赖纯 Node（>= 22，用到全局 `WebSocket`/`fetch`），不装 npm 包。

---

## 1. `clip-frames.mjs` —— 抽帧

```powershell
node clip-frames.mjs --src <video> --out <dir> --fps 24 --from 0 --to 2 --width 480
```

| 参数 | 说明 |
|---|---|
| `--src` | 源视频（webm / mp4 都行），必填 |
| `--out` | 输出目录，不存在自动建，必填 |
| `--fps` | 抽帧帧率，默认 24 |
| `--from` / `--to` | 起止秒，`--to` 默认到片尾 |
| `--width` | 输出宽度，**0 = 原始分辨率**（默认 0，不缩放）；高度按比例 |
| `--at` | 指定秒数列表，如 `--at 0.2,2.5,4.5`（验收抽帧最常用） |
| `--single` | 只抽 `--from` 那一帧，文件名 `--name` 指定的名字（不带帧号） |
| `--name` | 配合 `--single`，如 `idle.png` |
| `--prefix` | 多帧时的文件名前缀，默认 `frame` |
| `--meta` | meta 文件名，默认 `meta.json` |
| `--chrome` | Chrome 路径，默认自动探测 / `CHROME_PATH` |
| `--no-bias` | 关掉 seek 的 1 ms 内偏移（默认**开着**，见坑 8） |
| `--quiet` | 不打印进度 |

产物：`frame-000.png…` + `meta.json`（帧数、尺寸、时长、源路径、**每帧实际时间戳 `frameTimes`**（含 1 ms 偏移）、`uniqueFrames`/`duplicateFrames`（按 PNG 像素哈希算，不是按时间戳）、Chrome 路径、`warnings`）。
`meta.json` 里 `width/height` 是**输出**尺寸，`videoWidth/videoHeight` 是源尺寸，`scale` 是缩放比。

透明度：webm 的 VP9 alpha 会被完整带进 canvas → PNG（RGBA，colorType=6）。实测 `待机.webm` 抽出来 85.7% 像素 alpha=0。

例：从角色原动画抽参考帧（保持原始 640×361）

```powershell
node design\fight\tools\clip-frames.mjs --src "pet\鲨猪-animation\待机.webm" `
  --out design\fight\ref --from 0 --single --name idle.png --meta meta-idle.json
```

> PowerShell 5.1 会把 node 的 stderr 进度当成红色 `NativeCommandError` 打印出来（**不是错误**）。
> 想安静：命令末尾加 `2>$null`。

---

## 2. `gen-clip.mjs` —— 生成绿幕动作母片

```powershell
node gen-clip.mjs --kind block --ref design/fight/ref/idle.png `
  --out design/fight/ref/gen/block.mp4 [--duration 5] [--prompt "..."]
```

内部**写死**前缀（`STYLE_PREFIX`）：角色一致性（鲨鱼头套那圈牙/鳍/腮红/体型）+ 平涂色块 + 深色描边 + 赛璐璐 + 纯 `#00FF00` 绿幕 + 固定机位 + 全身入画居中 + 不许 3D/写实/换色/加物件。
其中两条是 2026-12-13 第二轮加的**硬约束**（模型爱自作主张给鲨鱼头套加眼睛、把平涂画成渐变）：

- `【头套·硬约束】`：头套是纯灰布料，**没有任何眼睛/鼻孔/圆点/花纹**，只有一圈锯齿牙；整只角色只有中间那张脸有眼睛和鼻子。
- `【画风·硬约束】`：平涂色块 + 粗深色描边 + **低饱和粉灰**；不要渐变、高光、投影、体积感。

`--prompt` **只写动作**，前缀自动拼在前面 —— 避免每次重写整段提示词时漏掉某条约束（漏一次就白花一次钱）。

| 参数 | 说明 |
|---|---|
| `--kind` | 动作预设：`idle` `walk` `block` `hit` `attack` `break` `faint`（见脚本里的 `KINDS`），决定默认动作描述 |
| `--out` | 输出 mp4（必填），同目录写一个同名 `.json` 记录 task id / 参数 / 耗时 / 字节数 |
| `--ref` | 角色参考图，`role: 'reference_image'` |
| `--first-frame` | 首帧锚定，`role: 'first_frame'`（**此模式会自动省略 `ratio`**，见坑 2） |
| `--last-frame` | 末帧锚定，`role: 'last_frame'`（**必须同时给 `--first-frame`**） |
| `--prompt` | 动作描述（覆盖 `--kind` 预设） |
| `--duration` | 默认 5（实测 4/5/6/8/10/12/20 都收，3 拒） |
| `--ratio` | 默认 16:9（first/last frame 模式下不发这个字段） |
| `--resolution` | 默认 720p（480p / 1080p 也收） |
| `--model` | 默认 `doubao-seedance-2-5-260628` |
| `--seed` | 透传，实测被接受（不保证真的可复现） |
| `--key-file` | 默认 `D:\pet\.ark-image-key`，其次 `~/.ark-image-key`，其次 `$env:ARK_API_KEY` |
| `--poll` / `--timeout` / `--retries` | 轮询 5s / 总等待 900s / 提交重试 2 次 |

key **只从文件或环境变量读**，不打印、不写进产物（`.json` 里也没有）。Ctrl+C 会尝试 `DELETE` 取消任务（这条**未实测**，Windows 上 SIGINT 不好脚本化验证）。

---

## 3. `probe-api.mjs` —— 参数字段实测

```powershell
node probe-api.mjs                 # 跑全部用例（接受后立刻 DELETE 取消，成本≈0）
node probe-api.mjs --dry-run       # 只打印请求体
node probe-api.mjs --cases duration-3,role-bogus
```

结果写 `--out` 目录下的 `probe-<时间戳>.json`。**这是本文档「API 实测结论」的来源**，接口变了重跑一遍即可。

---

## 4. API 实测结论（2026-12-13，Chrome 无关，纯 HTTP）

接口：`POST https://ark.cn-beijing.volces.com/api/v3/contents/generations/tasks`，轮询 `GET …/tasks/{id}`，取消 `DELETE …/tasks/{id}`。
模型 `doubao-seedance-2-5-260628`。

### 4.1 字段接受度

| 字段 / 取值 | 结果 | 实测依据 |
|---|---|---|
| `role: 'reference_image'` | ✅ 接受 | task `cgt-20261213130102-4fa0c` 正常出片 |
| `role: 'first_frame'` | ✅ 接受，**但必须省略 `ratio`** | 带 `ratio` → 400 `InvalidParameter.TaskTypeConstraint`：`For first-frame or first-last-frame generation, the output ratio follows the first-frame image` |
| `role: 'last_frame'` 单独用 | ❌ 400 `InvalidParameter` | `last frame image content cannot be mixed with first frame or reference image content` |
| `first_frame` + `last_frame`（无 `ratio`） | ✅ 接受 | task `cgt-20261213130540-1bs1d` |
| `reference_image` + `first_frame` 混用 | ❌ 400 `InvalidParameter` | `first/last frame content cannot be mixed with reference media content` |
| 非法 `role`（如 `foo`） | ❌ 400 `InvalidParameter` | `invalid role specified for image content; received: "foo"` |
| `duration: 4 / 5 / 6 / 8 / 10 / 12 / 20` | ✅ 全部接受 | 逐个建单成功 |
| `duration: 3` | ❌ 400 `InvalidParameter` | `the parameter duration specified in the request is not valid for model doubao-seedance-2-5 in t2v; received: "3"` |
| `ratio: 16:9 / 4:3 / 1:1 / 9:16 / 21:9` | ✅ 全部接受 | 建单成功 |
| `resolution: 480p / 720p / 1080p` | ✅ 全部接受 | 建单成功 |
| `seed` | ✅ 接受（无报错，不保证复现） | 建单成功 |
| `watermark:false` / `generate_audio:false` | ✅ 接受 | 出片无音轨、无水印 |
| 纯文生（不带任何图） | ✅ 接受（本次建单后即取消，没出片） | 建单成功；但按需求角色一致性必须靠参考图，不要用它做正式素材 |
| `DELETE /tasks/{id}` | ✅ 200，状态变 `cancelled` | 排队期可取消 |
| 任务已在跑时 `DELETE` | ❌ 409 `InvalidAction.RunningTaskDeletion` | `Cannot delete task … because it is currently running` |
| `POST /tasks/{id}/cancel` | ❌ 400（路由不存在） | 取消只有 `DELETE` |

### 4.2 单条实测成本（`--kind block`，5s / 720p）

| 项 | A：`--ref`（reference_image） | B：`--first-frame`（first_frame） |
|---|---|---|
| task id | `cgt-20261213130102-4fa0c` | `cgt-20261213130620-ryycs` |
| 建单 → 出片 | **153.8 s**（轮询 29 次 × 5s，建单 5.8 s） | **265.8 s**（轮询 51 次 × 5s，建单 5.7 s） |
| 文件 | `ref/gen/block.mp4` **3.34 MB**，1280×720，5.04 s | `ref/gen/block-firstframe.mp4` **4.84 MB**，1278×720，5.04 s |
| 失败重试 | 0（建单 1 次成功；轮询 0 次网络错误） | 0 |
| 音轨 | 无（容器里只有 `avc1`，没有 `mp4a`） | 无 |
| 计费 token（响应里的 `usage`） | `completion_tokens: 108900` | `completion_tokens: 108729` |

> 结论：**5 秒 720p 一条约 2.5–4.5 分钟、3–5 MB、约 10.9 万 completion tokens**，`first_frame` 模式明显更慢更胖（多了首帧对齐）。
> 规划批量时按 **平均 200–270 s/条** 估，5 条串行 ≈ 17–22 min。
> 另外：`GET /tasks/{id}` 返回的 `content.video_url` 是**带签名和 24h 过期的临时地址**，脚本落盘时只保留 `origin+path`，不把签名写进仓库。

---

## 5. 参考图方式对比（本次实测，同一动作同一提示词）

两边都是 `--kind block`（`双臂交叉护在胸前、缩脖子防守`）、`--duration 5`、`--resolution 720p`、参考图同为 `ref/idle.png`。
拼好的对照图：**`ref/gen/compare.png`**（上排 = A，下排 = B，最上面是 idle.png）。

| 维度 | A：`--ref`（reference_image） | B：`--first-frame`（first_frame） |
|---|---|---|
| 首帧与 `idle.png` 的重合度 | 中：整体放大 **约 11%**（归一化包围盒宽 0.343 vs 0.309） | **高：几乎逐像素重合**（归一化宽 0.311 vs 0.309，高 0.739 vs 0.737，位置一致） |
| 全程尺寸稳定 | 包围盒宽 438→440 px，中心位移 ≤19 px（角色自己在动） | 包围盒宽 396→399 px，中心位移 ≤19 px |
| 动作到位度 | 双手在胸前**交叠**（更像"抱手"） | 双臂**明确交叉**在胸前，且压低下蹲（更符合"护胸防守"） |
| 表情漂移 | 保持中性可爱脸，和 idle 接近 | 后段变**委屈脸 + 脸上多 4 滴汗**（多出来的 VFX，提示词里写了"不要光效"也没完全压住） |
| 头套细节 | 头套上**多出 2 只眼睛** | 同样多出 2 只眼睛（两边都有这个偏差） |
| 绿幕底色 | `rgb(108,228,100)` 亮绿 | `rgb(28,156,28)` 深绿 |
| 输出尺寸 | 1280×720（`ratio:16:9` 生效） | 1278×720（按首帧比例，`ratio` 必须省略） |
| 耗时 / 体积 | 153.8 s / 3.34 MB | 265.8 s / 4.84 MB |
| 抽帧 | `ref/gen/frames/block/block-00{0,1,2}.png` | `ref/gen/frames/block-firstframe/blockff-00{0,1,2}.png` |

**结论（建议）**

- **要拼进现有 45 段 webm 的同一套坐标系（尺寸/站位必须严格对齐）→ 用 B `--first-frame`。** 它的首帧和 `idle.png` 的归一化包围盒误差 <0.5%，
  等于「从待机帧原地起势」，后面接回待机不会跳；A 方案角色大 11%，接回待机时会明显缩一下。
- **要求表情稳定、不要多余 VFX → 用 A `--ref`。** A 全程中性脸；B 后段会自己加汗滴、变委屈脸。
  如果要批量用 B，把动作描述里的"轻微发抖"删掉（发抖是它加汗滴的直接诱因），并补一句"表情保持平静，不要汗滴、不要汗珠"。
- 两个方案都会给鲨鱼头套**加两只眼睛**（原动画头套上没有）—— 这是提示词层面很难压住的"鲨鱼刻板印象"，
  如果美术不能接受，正确做法是**在参考图上把这两个位置涂掉/或在提示词里逐个点名"头套上没有眼睛"**，不要靠抽卡。
- 不要用 `reference_image` + `first_frame` 混用（400），也不要 `last_frame` 单独用（400）。

---

## 6. 坑（都是实测踩出来的）

1. **不带参考图 = 换了个角色。** 纯文生也能跑通，但鲨鱼头套那圈白牙、灰色鳍、腮红、体型全都会漂。必须带参考图（`--ref` 或 `--first-frame`）。
2. **`first_frame` / `last_frame` 模式下不能发 `ratio`。** 服务端直接 400：输出比例跟随首帧图。脚本里已自动省略。
3. **`last_frame` 不能单独用**，必须配 `first_frame`；**`reference_image` 不能和 first/last frame 混用**。脚本已在本地拦截，省一次提交。
4. **绿幕不是纯 `#00FF00`。** 实测 `block.mp4` 的背景主色是 **`rgb(108,228,100)` ≈ `#6CE464`**，`#00FF00` 像素占比 **0%**（编码 + 模型把绿幕画成柔和的草绿）。所以下一步抠像**不要**硬编码 `#00FF00`，要「取四角/边缘像素当底色 + 距离阈值 + 边缘洪水填充」。同一批帧里，与主色距离 ≤40 的像素占 83%，剩下 17% 是角色本体 —— 直接按颜色阈值抠会留下抗锯齿绿边。
5. **角色在画面里不大。** 1280×720 里角色包围盒只有约 440×590 px（占画面 16.5%）。要网页用必须**先按包围盒裁切 + 加 padding**，再缩放；直接把 1280×720 缩到 480 宽，角色只剩约 164 px 宽 / 219 px 高。
6. **`duration` 只收 4 起步。** 3 秒直接 400。想要更短只能生成 4–5 秒再裁帧。
7. **取消任务只有 `DELETE`。** 任务一旦 `running` 就删不掉（409）。所以「试参数」要在建单后立刻取消，别等。
8. **seek 目标压在源帧边界上会抖出重复帧**（这条是本次最隐蔽的坑）。实测 `移动-摇摆走` 1.00→2.00 @24fps = 24 张里只有 **16 张不同**；起点挪 10 ms（`--from 1.01`）就 24/24 全不同；`--fps 48` 采 1 秒得到 24 张不同 → 源内容确实是 24 fps，重复帧是**解码边界抖动**，不是内容本身"停帧"。**脚本默认已经给每次 seek 加了 1 ms 内偏移**（`--no-bias` 可复现旧行为），加完 24fps 抽取稳定 24/24。自检：看 `meta.json` 的 `duplicateFrames`（>0 会同时写进 `warnings`）。`--no-bias` 跑一遍 `移动-摇摆走` 1.00→2.00 @24fps 能稳定复现 24/16。
9. **`待机.webm` 与 `工作状态-挺胸得意.webm` 尺寸不一样**（640×361 vs 641×360），拼图集前要统一。
10. **PowerShell 5.1 + `2>&1`** 会把 node 的 stderr 进度打印成红色 `NativeCommandError`，退出码还会被记成 1。不是脚本失败；判断成败看 stdout 最后那行 JSON 的 `"ok":true`。
11. 参考图大小：640×361 / 72 KB 的 PNG 完全够用（base64 后 97 KB），再大只会拖慢上传，对一致性没帮助。**但参考图的背景要干净** —— 透明 PNG 直接发是可以的（本次就是这么发的）。
12. **生成片的首帧可能是白闪/淡入帧。** `hit2.mp4` 的 t=0 整帧不是绿幕（绿幕占比 **0%**），抠像会把整幅留下、包围盒暴涨；拿它当"固定相机"基准，整套帧的缩放和位置就全错了（实测猪只有 129 px 高、还偏到一边）。`build-anim.mjs` 现在会检查首帧绿幕占比（正常 60–95%），**低于 40% 直接报错**，让你把 `--from` 往后挪 0.2–0.5 s。起始帧决定了整套的对齐，别随手填 0。

---

## 7. 最后一步：绿幕 → alpha（已用仓库现成的 `key2.py` 验证）

`design/fight/key2.py`（边缘泛洪 + 去绿边 + 收边羽化 + 按 alpha 包围盒裁切）**可以直接吃本管线的输出帧**，不用改一行：

```powershell
python design\fight\key2.py "design\fight\ref\gen\frames\block\block-002.png" `
                            "design\fight\ref\gen\frames\block-keyed\block-002.png"
# OK … (448, 563)
```

实测结果（`ref/gen/frames/block-keyed/`）：1280×720 的绿幕帧 → **448×563 的 RGBA 精灵帧**，
alpha 分布 40.3% 全透明 / 55.7% 不透明 / 4.0% 半透明（羽化边），肉眼无绿边、无残留底。

为什么它能直接工作：`key2.py` 判背景的条件是 `g - max(r,b) > 10`，而本管线绿幕是 `rgb(108,228,100)`
→ `228 - 108 = 120`，远超阈值；角色身上的粉色/灰色都满足 `g ≤ max(r,b)`，不会误伤。
**但注意**：它同时会把「低饱和 + 偏亮 + r≈b」的灰白也判成背景（原本是为了吃掉地面投影），
如果以后角色加了白色道具/高光，这条要复查。

---

## 8. 建议的「5 个动作」生成清单

全部 `--first-frame design/fight/ref/idle.png` + `--duration 5` + `--resolution 720p`（理由见 §5），
**实测单条 154 s（A）/ 266 s（B），3.34 / 4.84 MB** —— 波动基本在服务端排队，不随动作变。
按 **平均 200–270 s、3–5 MB/条** 估，5 条串行约 **17–22 min**。

| # | `--kind` | 一句话动作提示词（`--prompt`） | 预估耗时（同参数量级） |
|---|---|---|---|
| 1 | `walk` | 原地踏步式走路循环：左右脚交替抬起落下，身体微微左右摇摆，两只短手自然前后摆动，头套几乎不晃。 | 200–270 s |
| 2 | `block` | 双臂交叉护在胸前，缩起脖子，身体微微前倾下蹲、重心压低的防守姿态，保持这个姿势不动。 | **已实测**：154 s（A）/ 266 s（B） |
| 3 | `hit` | 被正面打中：身体猛地向后仰、脑袋后甩，双臂向后张开，然后迅速回弹站稳，表情吃痛。 | 200–270 s |
| 4 | `attack` | 正面出拳：先向后收拳蓄力，再一口气把右前肢向前打出直拳，身体随之前倾，打完收回原位。 | 200–270 s |
| 5 | `break` | 防御被破防：交叉的双臂被从中间撞开、整个人向后踉跄退半步，帽子被震得晃一下，随后喘气恢复。 | 200–270 s |

> `block` 的预设描述里原本有"轻微发抖"，实测会让模型自己加 4 滴汗（见 §5），这里已去掉。
> 出片后按 §6 坑 4/5 的顺序处理：**取边缘底色 → 容差抠像 → 按包围盒裁切 → 缩放**，再抽帧。

跑法：

```powershell
foreach ($k in 'walk','block','hit','attack','break') {
  node design\fight\tools\gen-clip.mjs --kind $k --first-frame design\fight\ref\idle.png `
    --out "design\fight\ref\gen\$k.mp4" --duration 5 2>$null
}
# 抽帧（先按包围盒裁掉绿幕留白，再 480 宽）
node design\fight\tools\clip-frames.mjs --src "design\fight\ref\gen\block.mp4" `
  --out "design\fight\ref\gen\frames\block" --fps 15 --width 480 2>$null
```

---

## 9. 实测：5 条动作片

全部 `--first-frame ref/idle.png`、5 s / 720p。第一批 `walk`+`block` 用第一版提示词；
`hit`/`break`/`attack` 在第二轮用更"钉住脚"的动作描述重生成（源片带 `2` 后缀），第一版的分镜保留在 `ref/gen/`。

| state | 源片 | 取段 | 帧数 | 体积 | 动作到位度（诚实版） |
|---|---|---|---|---|---|
| `walk` | `walk.mp4` 4.61 MB | 1.0–2.0 s | 12 | 486 KB | ✅ 上下起伏 + 左右摇 + 短手摆；脚太小看不出交替 |
| `block` | `block-v2.mp4` 3.37 MB | 1.4–2.4 s | 12 | 491 KB | ✅ 双臂交叉抱胸 + 缩脖下蹲，到位 |
| `hit` | `hit2.mp4` 3.28 MB | 0.15–0.98 s | 10 | 407 KB | ⚠️ 「头后仰 + 双臂张开」有了，**倒地/翻滚也没了**（这轮重跑的目的达到）；但「回弹站稳」在后半段（1.0 s 之后），窗口只有 0.83 s，且回弹那一帧已经开始歪，没敢收进来 |
| `break` | `break2.mp4` 5.17 MB | 0.4–1.4 s | 12 | 490 KB | ✅ 交叉的双臂被撞开、双手向两侧弹开、张嘴；「后退半步」没有（机位固定，位移会破坏对齐） |
| `attack` | `attack2.mp4` 3.66 MB | 1.1–2.1 s | 12 | 502 KB | ✅ 举拳蓄力 → 直拳前冲 → 身体前倾，拳头明确在前；「收回原位」在窗口外（2.2 s 之后才收） |

**重跑前后的差别**（`compare-<state>2.png` 四联图里能直接看出来：idle / 上一版首帧 / 本轮首帧 / 本轮中段）

- `hit`：上一版 1.45 s 就横倒侧躺，整段不可用；这一版全程直立（包围盒 130→145 px，只是手臂张开的正常变化）。
- `break`：上一版几乎只有表情变化；这一版 f06 双臂完全张开，「被撞开」读得出来。
- `attack`：上一版首帧是中性站姿；这一版首帧就举着拳头、脸已经进入"用力"表情，f06 拳锋在前。

**仍然没做到的**（模型层面的极限，提示词已经点名了）

- `hit` 的「回弹站稳」：`hit2` 在 1.0 s 之后仍然倒下去了，只是这次我把倒地前的 0.83 s 切出来用，所以**不倒地**这条满足了，代价是没有"站稳"那一拍。
- `break` 的「后退半步」：固定机位下模型基本不做整体位移；强行要有位移就得放弃"和 idle 同坐标系"。
- `attack` 的「收回原位」：2.2 s 之后才收，1 秒窗口装不下"蓄力+打出+收回"三拍，只能取前两拍。

---

## 10. `build-anim.mjs` —— 归一化成游戏能直接用的帧

```powershell
node build-anim.mjs --state block --mp4 design/fight/ref/gen/block-v2.mp4 --from 1.4 --to 2.4 --fps 12
```

一条龙：抽帧 → 抠绿 → （可选）清掉头套上的深色圆点 → 缩放对齐到固定画布。全在 Chrome 里做，不依赖 PIL/ffmpeg。

| 参数 | 说明 |
|---|---|
| `--state` | 状态名，输出到 `anim/<state>/`（必填） |
| `--mp4` | 源片（必填） |
| `--from` / `--to` | 取哪一段（默认整条） |
| `--fps` | 抽帧帧率，默认 24（**1 秒 12 帧≈0.5MB/套，24 帧≈1MB/套**） |
| `--out` | 输出目录，默认 `design/fight/anim/<state>` |
| `--canvas` | 默认 `420x236` |
| `--anchor` | 猪「底边中点」在画布的位置，默认 `0.5,0.96` |
| `--camera-ref <s>` | 用另一时刻的包围盒定缩放/站位（取段本身不变）。**缩壳球必须用**：否则球会被按站立身高 174px 放大，比站着还大 |
| `--scale <n>` | 直接指定缩放，站位仍按取段首帧（用于「这一坨东西按原样放到地上」） |
| `--idle` | 量猪身高的参照图，默认 `ref/idle.png` |
| `--deye` / `--no-deye` | 清头套上的深色圆点，默认**开** |
| `--key-shadow` | 额外把低饱和灰白也当绿幕（`key2.py` 那套，**会吃掉灰色头套**，默认关） |

**归一化规则（和游戏对齐的关键）**

1. 量 `ref/idle.png` 的 alpha 包围盒 → 猪身高 266 px（图 640×361）。
2. 目标猪高 = 266 × (236/361) = **174 px**。
3. 用**第一帧**的抠像包围盒反推缩放 `s = 174 / bbox0.h`，并据此算出一个**固定窗口**：
   让第一帧的「底边中点」正好落在画布 (210, 226.56) = (50%, 96%)。
4. **整套帧共用这一个窗口**（同一个 `s`、同一个 `x0/y0`）——所以猪自己在片子里的起伏、
   摇摆、蹲下都会保留，只是"相机"钉死了。**不要**逐帧按自己的包围盒重新居中，那样会把动作抹平。
5. 逐帧 `drawImage(窗口)` 直接缩到 420×236（Chrome 高质量重采样顺手把 alpha 边缘羽化）。

输出 `f00.png … fNN.png` + `meta.json`。**重复跑同一条 state 会先清掉目录里旧的 `fNN.png`** —— 否则换了
`--from/--to` 帧数变少时，上一版的尾帧会留在目录里被读进去（踩过一次：10 帧的结果里混着 2 张旧帧）。

```json
{ "state":"block","fps":12,"frames":12,"w":420,"h":236,
  "src":"…block-v2.mp4","from":1.4,"to":2.4,
  "pigBBox":[141,53,135,174],          // 全片并集，画布坐标，算命中框用
  "firstFramePigBBox":{"x":145,"y":53,"w":131,"h":174},
  "frameList":[{"file":"f00.png","bbox":{…},"bytes":41018}, …],
  "camera":{"scale":0.33333,"window":{…}},
  "greenScreen":"rgb(24,152,24)",
  "deye":{"enabled":true,"removedPerFrame":[1,4,…],"totalRemoved":41} }
```

**抠像的两个坑**

- `key2.py` 的 RGB 判据是「绿占优 **或** 低饱和偏亮的灰白」。第二条是为了吃地面投影，
  但对本角色**是灾难**：鲨鱼头套本身就是中性灰（r≈g≈b、彩度<10），会被整块当背景吃掉
  （实测：头套变白 + 满身透明小洞）。`build-anim.mjs` 默认**只保留「绿占优」**这一条，
  需要旧行为时加 `--key-shadow`。
- 去绿边用 `g = min(g, max(r,b)×1.06)`；再配合 3 倍下采样的重采样，成品**绿偏像素 0.00%**，
  半透明边缘约 0.7%（羽化），不需要再手工修边。

**`--deye` 是怎么认"假眼睛"的**：在非绿幕像素里找暗块（亮度<108）连通域，筛
`面积 25–1500px`、`bbox 5–46px`、`宽高比 0.45–2.2`，再看它外圈 2–6px 的环是不是
「低彩度（chroma<22）+ 中高亮度」的灰布；是就用环的均值色填掉。猪脸/腮红（chroma≥40）
和鼻孔不会命中。

### 10.1 `build-peek.py` —— 地鼠头（`peek`）B 方案

`peek` 要求「只有一颗脑袋、背景透明、`headBox` 精确」，生成模型对「脖子以下消失/缩进桌子」
很容易画成全身，`headBox` 也会逐帧漂，所以直接裁 `ref/idle.png`（确定性、零成本）：

```powershell
python design/fight/tools/build-peek.py
# → design/fight/anim/peek/f00..f09.png + meta.json
```

- 用和 `build-anim` 同一套映射（idle 身高 266px → 画布 174px），**头部尺寸和 idle 里的头一致**；
- 裁到猪身高 **68%** 处（帽子灰边下沿、脖子最窄处），切口是平口 —— 摆位时压在地鼠洞口/桌沿下；
- 10 帧 @10fps：上下 5px + ±3% 挤压（底部中心为轴），另加 1.5px 横向摆动，只是为了打破
  纯上下对称造成的重复帧；
- `meta.json`：`headBox` 是**全帧并集**（当命中框安全），`headBoxRest` 是 f00，`headPivot`
  是静息帧脖子切口的中点（把这里对准冒出来的洞）。

验收图（三格同画布、同猪高）：

```powershell
python design/fight/tools/make-compare.py --state peek --frames f00.png,f05.png `
  --labels "首帧（静息/最低）","中段（冒到最高）"
```

---

## 11. 目录

```
design/fight/tools/
  clip-frames.mjs     抽帧（headless Chrome + CDP，零依赖）
  gen-clip.mjs        Seedance 视频生成（固定风格前缀 + 单一动作）
  build-anim.mjs      归一化：抠绿 + deye + 固定相机对齐 420×236
  build-peek.py       peek 的 B 方案：裁 idle 的头 + 程序化起伏/挤压（PIL）
  make-compare.py     生成 compare-<state>.png（idle / 首帧 / 中段，同画布同猪高）
  probe-api.mjs       参数字段实测（接受后自动 DELETE 取消，成本≈0）
  README.md           本文件
design/fight/anim/                     ← 游戏直接吃的帧
  <state>/f00.png…fNN.png + meta.json  7 套：walk / block / hit / attack / break / shell / peek
  compare-<state>.png                  idle 与首帧/中段并排（人眼验收）
design/fight/ref/
  idle.png            待机首帧（640×361，RGBA，t=0）
  walk.png            移动-摇摆走 第 3 s（640×361，RGBA）
  proud.png           工作状态-挺胸得意 第 4 s（641×360，RGBA）
  meta-idle.json / meta-walk.json / meta-proud.json   三张图的抽取记录（含每帧时间戳）
  gen/*.mp4           动作母片（walk/block-v2/hit/attack/break/shell/shell2）
  gen/*.json          每次的 task id / 参数 / 耗时 / 字节数（签名 URL 已剥掉）
  gen/frames/…        绿幕原帧 + 经 key2.py 抠好的样张
  gen/api-probe/      probe-api.mjs 的原始结果
```


## 仓库约定

- **不提交 mp4 母片**（每条 3–5 MB，8 条 ~40 MB）。ef/gen/*.json 里有 task id、提示词、耗时，可用 gen-clip.mjs 复现；nim/ 里的帧序列才是游戏真正加载的产物。
- ef/gen/frames/（抽帧中间产物）同样不入库。
