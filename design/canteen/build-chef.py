"""design/canteen/build-chef.py —— 把「奶蛙厨师」候选图（品红底 JPG）抠成透明 WebP。

用法：
  python design/canteen/build-chef.py

输入：design/canteen/generated/naiwa-{clay,ink,flat,chibi}.jpg
输出：assets/canteen/chef/{clay,ink,flat,chibi}.webp（520×600，带 alpha）

为什么是 4 款而不是 5 种心情：
  - 厨师是奶蛙（用户 2026-12-15 指定），它有自己的人格；「饿晕/好饿/好渴/好饱」是鲨猪的状态，
    不再画在厨师脸上，只作为鲨猪的状态提醒（徽章 + 气泡 + 场景调色）。
  - 厨师做 4 款不同画风/造型（黏土 3D / 手绘绘本 / 扁平贴纸 / Q 版手绘），默认最接近原图的
    「黏土 3D」；可在食堂里点「换装」切换，满足「多做几版不同样式」。
  - 每款独立抠图后，缩放到统一高度 590、底边对齐、水平居中放进 520×600 画布：
    换装时脚底/高度不跳位，脚被前景柜台自然挡住。
  - 额外复制 4 个旧名别名（V4.1 白名单只认 ok/faint/hungry/thirsty）：
    ok=clay、faint=ink、hungry=flat、thirsty=chibi；旧服务端进程未 reload 时由客户端 404 回退使用。
"""
from __future__ import annotations

import shutil
import sys
from pathlib import Path

sys.stdout.reconfigure(errors="replace")

import numpy as np
from PIL import Image
from scipy import ndimage

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
GEN = HERE / "generated"
OUT = ROOT / "assets" / "canteen" / "chef"

# 源图名 → 样式 id
JOBS = [
    ("clay", "naiwa-clay"),    # 黏土 3D（默认，最接近用户提供的奶蛙原图）
    ("ink", "naiwa-ink"),      # 手绘绘本（对齐小店/旅行画风）
    ("flat", "naiwa-flat"),    # 扁平贴纸
    ("chibi", "naiwa-chibi"),  # Q 版手绘
]

CANVAS = (520, 600)
TARGET_H = 590
BOTTOM_PAD = 4
MAX_W = 500


def is_magenta(rgb: np.ndarray, loose: bool = True) -> np.ndarray:
    r, g, b = rgb[..., 0].astype(np.int16), rgb[..., 1].astype(np.int16), rgb[..., 2].astype(np.int16)
    if loose:
        return (r > 120) & (b > 120) & (g < np.minimum(r, b) - 40)
    return (r > 180) & (b > 180) & (g < 90)


def edge_extend(rgb: np.ndarray, alpha: np.ndarray, iters: int = 8) -> np.ndarray:
    """把实体颜色向透明区外扩，避免品红/深色描边在边缘形成彩边或黑边。"""
    solid = alpha > 8
    if not solid.any() or solid.all():
        return rgb
    lum = 0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]
    seed = solid & (lum > 60)
    if not seed.any():
        seed = solid
    img = rgb.astype(np.float32)
    known = seed.copy()
    fill = img.copy()
    for _ in range(max(0, iters)):
        if known.all():
            break
        acc = np.zeros_like(fill)
        cnt = np.zeros(fill.shape[:2], np.float32)
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            k = np.roll(known, (dy, dx), (0, 1))
            v = np.roll(fill, (dy, dx), (0, 1))
            acc += np.where(k[..., None], v, 0.0)
            cnt += k
        fresh = (~known) & (cnt > 0)
        if not fresh.any():
            break
        fill[fresh] = acc[fresh] / cnt[fresh][:, None]
        known |= fresh
    keep = alpha >= 250
    return np.where(keep[..., None], rgb, np.clip(fill, 0, 255).astype(np.uint8))


def cutout(src: Path) -> Image.Image:
    img = Image.open(src).convert("RGB")
    rgb = np.asarray(img)
    loose = is_magenta(rgb, loose=True)
    strict = is_magenta(rgb, loose=False)

    seed = np.zeros_like(loose)
    seed[0, :] = loose[0, :]
    seed[-1, :] = loose[-1, :]
    seed[:, 0] = loose[:, 0]
    seed[:, -1] = loose[:, -1]
    bg = ndimage.binary_propagation(seed, mask=loose)

    # 被前景包住的品红小块（手臂/身体之间漏出的背景）也吃掉
    lbl, n = ndimage.label((strict | loose) & ~bg)
    total = strict.size
    for idx in range(1, n + 1):
        region = lbl == idx
        area = int(region.sum())
        if area == 0:
            continue
        ys, xs = np.nonzero(region)
        touches_border = ys.min() <= 1 or xs.min() <= 1 or ys.max() >= rgb.shape[0] - 2 or xs.max() >= rgb.shape[1] - 2
        if touches_border:
            continue
        strong = int((strict & region).sum())
        if strong > area * 0.35 or area < total * 0.02:
            bg |= region

    fg = ~ndimage.binary_dilation(bg, iterations=1)
    alpha = np.where(fg, 255, 0).astype(np.uint8)
    alpha = ndimage.gaussian_filter(alpha.astype(np.float32), 0.8)
    alpha[fg] = np.maximum(alpha[fg], 200)
    alpha[bg] = np.minimum(alpha[bg], 25)

    # 边缘去溢色：把 R/B 压回 G 附近
    edge = ndimage.binary_dilation(bg, iterations=3) & ~bg
    out = rgb.astype(np.float32)
    for ch in (0, 2):
        limit = out[..., 1] + 40
        over = edge & (out[..., ch] > limit)
        out[..., ch] = np.where(over, limit, out[..., ch])

    bleed = edge_extend(np.clip(out, 0, 255).astype(np.uint8), alpha.astype(np.uint8))
    rgba = np.dstack([bleed, alpha]).astype(np.uint8)
    return Image.fromarray(rgba, "RGBA")


def normalize(cut: Image.Image) -> Image.Image:
    """按 alpha bbox 裁紧 → 等比缩到统一高度 → 底边对齐、水平居中放进 520×600 画布。"""
    bbox = cut.getbbox()
    if not bbox:
        raise RuntimeError("抠图后没有有效像素")
    cropped = cut.crop(bbox)
    scale = min(TARGET_H / cropped.height, MAX_W / cropped.width)
    w = max(1, round(cropped.width * scale))
    h = max(1, round(cropped.height * scale))
    im = cropped.resize((w, h), Image.LANCZOS)
    canvas = Image.new("RGBA", CANVAS, (0, 0, 0, 0))
    x = (CANVAS[0] - w) // 2
    y = CANVAS[1] - BOTTOM_PAD - h
    canvas.paste(im, (x, y), im)
    return canvas


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    missing = [name for _, name in JOBS if not (GEN / (name + ".jpg")).exists()]
    if missing:
        print("缺源图（先跑 gen.mjs）：" + ", ".join(missing))
        return 1
    for style, name in JOBS:
        cut = cutout(GEN / (name + ".jpg"))
        im = normalize(cut)
        dst = OUT / (style + ".webp")
        im.save(dst, "WEBP", quality=90, method=6)
        print(f"{style:6s} bbox={cut.getbbox()} → {im.size}  {dst.stat().st_size // 1024}KB  {dst}")
    # 旧服务端白名单兼容别名（字节一致，不额外占空间）
    for alias, style in (("ok", "clay"), ("faint", "ink"), ("hungry", "flat"), ("thirsty", "chibi")):
        shutil.copyfile(OUT / (style + ".webp"), OUT / (alias + ".webp"))
        print(f"{alias:6s} = {style}.webp（旧服务端兼容别名）")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
