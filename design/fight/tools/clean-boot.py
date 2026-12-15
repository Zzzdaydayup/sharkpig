#!/usr/bin/env python3
"""清掉脚部原画的抠像锯齿 / 黑边 / 白边（boot-raw-keyed.png → boot.png）。

旧 boot.png 是绿幕 key2.py 直接抠出来的：脚背/脚趾交界有小洞和断口，
透明区域里还留着 (0,0,0) 的 RGB；放到游戏里就是“脚边一圈锯齿 + 黑块”。
这个脚本做三件事：
  1. 用 alpha 形状闭合缺口 + 开运算去毛刺，再做高斯柔化，得到平滑的抗锯齿轮廓；
  2. 从左缘保留一点原图的柔化（腿从画外伸进来，不需要硬切），其余边缘干净收口；
  3. 用最近的“有效前景色”给边缘和空洞补色（去掉透明黑/绿幕残色），再裁掉透明留白。

用法（在仓库根目录）：
    python design/fight/tools/clean-boot.py
    # 默认读取 design/fight/boot-raw-keyed.png，写 design/fight/boot.png
"""
from __future__ import annotations

import pathlib
import sys

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

ROOT = pathlib.Path(__file__).resolve().parents[3]
SRC = ROOT / "design" / "fight" / "boot-raw-keyed.png"
DST = ROOT / "design" / "fight" / "boot.png"


def clean_boot(src: pathlib.Path, dst: pathlib.Path) -> None:
    im = Image.open(src).convert("RGBA")
    arr = np.asarray(im).astype(np.float32) / 255.0
    rgb, a = arr[..., :3], arr[..., 3]
    h, w = a.shape

    # 1) 实心前景：保留最大连通块，闭运算补缺口，填洞，开运算去毛刺。
    solid = a > 0.58
    labels, n = ndi.label(solid)
    if n > 1:
        sizes = ndi.sum(solid, labels, range(1, n + 1))
        solid = labels == (1 + int(np.argmax(sizes)))
    st = ndi.generate_binary_structure(2, 2)
    solid = ndi.binary_closing(solid, structure=st, iterations=18)
    solid = ndi.binary_fill_holes(solid)
    solid = ndi.binary_opening(solid, structure=st, iterations=5)

    # 2) 平滑轮廓（比旧 key2 的边缘羽化更宽，避免 255px 高时出现锯齿）。
    soft = ndi.gaussian_filter(solid.astype(np.float32), 5.0)
    na = np.clip((soft - 0.42) / 0.16, 0.0, 1.0)
    x = np.arange(w, dtype=np.float32)[None, :]
    left = np.clip((70.0 - x) / 55.0, 0, 1)
    fade = np.clip(a / 0.7, 0, 1)
    na = na * (1 - left * (1 - fade))

    # 3) 边缘/空洞颜色：从最近的有效前景色外扩（透明黑、白边、绿幕残色都不带进来）。
    valid = (a > 0.9) & (rgb.max(axis=2) > 0.09)
    core = valid & (na > 0.96)
    if core.sum() < 100:
        core = valid
    ind = ndi.distance_transform_edt(~core, return_distances=False, return_indices=True)
    bleed = rgb[ind[0], ind[1]]
    wcore = np.clip((na - 0.97) / 0.03, 0, 1)[..., None] * valid[..., None]
    rgb_out = bleed * (1 - wcore) + rgb * wcore
    out8 = np.clip(np.dstack([rgb_out, na]) * 255 + 0.5, 0, 255).astype(np.uint8)

    # 4) 裁掉透明留白，留 8px 边。
    ys, xs = np.where(out8[..., 3] > 5)
    y0, y1 = max(0, ys.min() - 8), min(h, ys.max() + 9)
    x0, x1 = max(0, xs.min() - 8), min(w, xs.max() + 9)
    crop = Image.fromarray(out8[y0:y1, x0:x1], "RGBA")
    crop.save(dst)
    print(f"[clean-boot] {src.name} → {dst.name}: {crop.width}×{crop.height} (crop {x1 - x0}×{y1 - y0})")


if __name__ == "__main__":
    src = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else SRC
    dst = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else DST
    clean_boot(src, dst)
