"""design/canteen/build-chef.py —— 把 Seedream 生成的厨师猪（品红底 JPG）抠成透明 WebP。

用法：
  python design/canteen/build-chef.py

输入：design/canteen/generated/chef-pig{,-faint,-hungry,-thirsty,-full}.jpg
输出：assets/canteen/chef/{ok,faint,hungry,thirsty,full}.webp

为什么单独一套：
  - 厨师猪是“站在柜台后面卖东西”的常驻角色，需要 5 种心情表情；用参考图让 Seedream
    只改表情、不改造型/姿势/构图，保证同一只猪。
  - 品红底抠图 + 共享裁切框（各表情的 bbox 实测一致：x≈153..862，y≈66..962），
    这样换表情时猪不会跳位。
  - 输出 WebP（带 alpha）单张约 40~70KB，避免 5 张 1024 PNG 把包撑大。
"""
from __future__ import annotations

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

# 源图名 → 心情
JOBS = [
    ("ok", "chef-pig"),
    ("faint", "chef-pig-faint"),
    ("hungry", "chef-pig-hungry"),
    ("thirsty", "chef-pig-thirsty"),
    ("full", "chef-pig-full"),
]

# 所有表情共用的裁切框（原图 1024 坐标）：包含帽顶/星星/脚底，留 10px 边。
CROP = (140, 56, 880, 972)
OUT_H = 600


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
    full = Image.fromarray(rgba, "RGBA")
    return full.crop(CROP)


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    missing = [name for _, name in JOBS if not (GEN / (name + ".jpg")).exists()]
    if missing:
        print("缺源图（先跑 gen.mjs）：" + ", ".join(missing))
        return 1
    for mood, name in JOBS:
        cut = cutout(GEN / (name + ".jpg"))
        w = round(cut.width * OUT_H / cut.height)
        im = cut.resize((w, OUT_H), Image.LANCZOS)
        dst = OUT / (mood + ".webp")
        im.save(dst, "WEBP", quality=90, method=6)
        print(f"{mood:8s} {cut.width}x{cut.height} → {w}x{OUT_H}  {dst.stat().st_size // 1024}KB  {dst}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
