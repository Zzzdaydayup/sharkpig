# 奶娃 · 拳/脚原画（Seedream 5.0 Pro）

角色参考：根目录 `出拳.gif`、`讨厌工作.jpg`。

奶娃的手脚特征（这版就是照这个做的）：

- **颜色是渐变的**：四肢亮黄，越靠末端越偏暖棕，过渡柔和、没有硬分界
- **手**：胖胖的棕色连指手套式的手，三根圆手指并在一起、没有指节，拇指扣在侧面
- **脚**：胖胖的棕色光脚，脚背厚、脚踝粗、三根圆脚趾，没穿鞋

产物：`fist.png`（**897×394**）、`boot-raw-keyed.png`（**504×743**，key2 出来的原始绿幕抠像）、
`boot.png`（**434×486**，经 `clean-boot.py` 清掉锯齿/黑边后的最终脚部原画，见下）。

> 关键约束：**画面里只有肢体，不许有任何特效/光效/文字**。
> 命中时的气环、白爆、墨点、书法字、印章全部由 `fight-demo.html` 的 Canvas 引擎实时绘制。

## 提示词（定稿）

**手**
> 原创3D卡通角色的一条手臂：圆润肥厚的明黄色手臂，从肩到手腕颜色由亮黄自然过渡到深灰褐色（棕中带灰、接近炭灰）（渐变要柔和，不要硬分界），末端是一只胖胖的棕色连指手套式的手——三根圆润的手指并在一起、没有指节、拇指扣在侧面，握成圆拳头朝右，正侧视图，手臂从左边缘伸入并被画面裁切，柔和棚拍光，纯绿幕背景，只有手臂，无特效无文字

**脚**
> 原创3D卡通角色的一条腿：圆润肥厚的明黄色腿，从大腿到脚踝颜色由亮黄自然过渡到深灰褐色（棕中带灰、接近炭灰）（渐变柔和，不要硬分界），末端是一只胖胖的棕色光脚——脚背厚、脚踝粗、三根圆脚趾、没有鞋，脚尖朝右，正侧视图，腿从左边缘伸入并被画面裁切，柔和棚拍光，纯绿幕背景，只有腿，无特效无文字

## 处理链

1. `gen2.py` 出图（1024×1024 JPEG，绿幕）
2. `key2.py` 边缘泛洪抠像（绿幕 + 被绿幕照亮的低饱和灰白投影一起判成背景）+ 去绿边 + 收边羽化 + 按 alpha 包围盒裁切 + 限宽 900
3. **脚额外裁掉大腿**：只留脚+小腿，否则整条腿在 420px 的舞台上像一堆黄色。这一步是**手工**做的（在预览里截），`key*.py` 只做 bbox 裁切 + 8px padding，脚本复现不了；`boot-raw-keyed.png` 宽 504 ≈ 原图 1024 的 49%
4. **脚部二次清理（2026-12-15 修“脚边全是锯齿”）**：`key2.py` 的直接抠像在脚背/脚趾交界留了断口、
   透明留白里还有 `(0,0,0)` 的 RGB，放到 255px 高时是明显锯齿/黑边。`tools/clean-boot.py` 读取
   `boot-raw-keyed.png`：闭运算补缺口 → 开运算去毛刺 → 高斯柔化轮廓 → 用最近的有效前景色给边缘/空洞补色
   → 裁掉透明留白，输出 `boot.png`（434×486）。保留 `boot-raw-keyed.png` 以便重跑，不再直接改 key2 产物。
   导出 WebP 仍由 `build-atlas.py` 读取 `boot.png` 生成 `assets/pet/atlas/fight-fx-boot.webp`。
5. 左端断面**不靠 alpha 渐变**：靠「从画面外起手」把裁切边留在视口外（`fxPunch` 的 x0 = 命中点 − 方向×620、`fxKickThump` 的 340）。清理后的脚只保留 55px 的左缘柔化，其余边界收干净
6. 按画布高度缩放：拳 196（重击 215）；脚 **172**（残影 164，`clean-boot.py` 收紧裁切后按可见脚身缩，锚点贴脚尖/脚背）
   锚点：拳（0.90, 0.50）；脚（0.94, 0.50）

## 复现

```powershell
$env:ARK_API_KEY = (Get-Content D:\pet\.ark-image-key -Raw).Trim()
python gen2.py --prompt "<上面的提示词>" --seed 401 --out raw-fist.jpg
python key2.py raw-fist.jpg fist.png
# 脚：先 key2 出 raw，再清掉锯齿/黑边（脚本默认读 boot-raw-keyed.png 写 boot.png）
python key2.py raw-boot.jpg boot-raw-keyed.png
python design/fight/tools/clean-boot.py
# 再把 design/fight/boot.png 导出为 assets/pet/atlas/fight-fx-boot.webp（build-atlas.py 会做）
```

> key 只在**出图**脚本 `gen2.py` 里读（环境变量 `ARK_API_KEY`，或本机 `~/.ark-image-key`），不进仓库；
> `key.py` / `key2.py` 是纯本地抠像，不联网、不读 key。
>
> 用 `讨厌工作.jpg` 做图生图参考会被版权策略拒（`OutputImageSensitiveContentDetected`），
> 所以改成只描述造型的原创生成；配色、手型、渐变都按参考写进了提示词。
