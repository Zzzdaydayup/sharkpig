#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
design/travel-v5/cutout-charms-b.py — V5 小生灵 B（4 SR + 16 R）品红底抠图 → 真透明 PNG

与 design/scene/cutout-v4.py 同一套思路（暖色主体 + 纯品红 #FF00FF 底，keyness = min(R,B)-G）：
  1) 四边环带取样，强制确认背景是足够纯的品红（不纯就报错，交给生图脚本重试）；
  2) 品红度软 alpha → 反预乘去品红溢色（去粉边）→ 压残余品红；
  3) 去掉极小的孤立噪点（保留星星/小装饰这类成块元素）；
  4) 裁到主体包围盒（留 4px 余量），预乘 alpha 后 LANCZOS 缩到目标画布内并居中；
  5) 若 PNG > max_bytes，则在不改变 alpha 的前提下逐级做 RGB 调色板量化（保透明、保半透明边）；
  6) --inspect 输出 RGBA/尺寸/字节/alpha 分布/四角/可见区残余品红/bbox/占比。

用法：
  python design/travel-v5/cutout-charms-b.py <raw> <out.png> <size> <pad> [--max-bytes 118000]
  python design/travel-v5/cutout-charms-b.py --inspect <png>
"""
import json
import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage


def inspect_png(path):
    im = Image.open(path)
    arr = np.asarray(im)
    h, w = arr.shape[:2]
    mode = im.mode
    out = {
        'path': path.replace('\\', '/'),
        'w': w,
        'h': h,
        'mode': mode,
        'bytes': int(os.path.getsize(path)),
    }
    if mode != 'RGBA' or arr.ndim != 3 or arr.shape[2] != 4:
        out['rgba'] = False
        return out
    out['rgba'] = True
    a = arr[..., 3].astype(np.int32)
    rgb = arr[..., :3].astype(np.int32)
    keyness = np.minimum(rgb[..., 0], rgb[..., 2]) - rgb[..., 1]
    total = int(a.size)
    out['alpha'] = {
        'transparent': int((a == 0).sum()),
        'semi': int(((a > 0) & (a < 255)).sum()),
        'opaque': int((a == 255).sum()),
    }
    out['alpha_pct'] = {k: round(100.0 * v / total, 1) for k, v in out['alpha'].items()}
    out['corners'] = [int(a[0, 0]), int(a[0, -1]), int(a[-1, 0]), int(a[-1, -1])]
    out['magenta_left'] = int(((a > 64) & (keyness > 60)).sum())
    yy, xx = np.where(a > 8)
    if len(xx):
        out['bbox'] = [int(xx.min()), int(yy.min()), int(xx.max()) + 1, int(yy.max()) + 1]
        out['content_pct'] = {
            'w': round(100.0 * (xx.max() - xx.min() + 1) / w, 1),
            'h': round(100.0 * (yy.max() - yy.min() + 1) / h, 1),
        }
        out['center_offset'] = [
            round((float(xx.min()) + float(xx.max()) + 1) / 2 - w / 2.0, 1),
            round((float(yy.min()) + float(yy.max()) + 1) / 2 - h / 2.0, 1),
        ]
        # 可见像素的 RGB 概览（用于确认不是空图/黑图）
        vis = rgb[a > 64]
        if len(vis):
            out['rgb_mean'] = [int(round(float(vis[:, i].mean()))) for i in range(3)]
    else:
        out['bbox'] = None
    return out


def _remove_specks(alpha, min_area):
    """丢掉极小的孤立 alpha 岛；保留所有成块元素。"""
    mask = alpha > 0.04
    lab, n = ndimage.label(mask, structure=np.ones((3, 3), dtype=int))
    if n <= 1:
        return alpha
    areas = ndimage.sum(mask, lab, index=np.arange(1, n + 1))
    keep_ids = [i + 1 for i, ar in enumerate(areas) if ar >= min_area]
    if not keep_ids:
        return alpha
    keep = np.isin(lab, keep_ids)
    # 保留最大块周围 1px 的软边（避免切掉抗锯齿）
    grow = ndimage.binary_dilation(keep, structure=np.ones((3, 3), dtype=bool), iterations=1)
    out = alpha.copy()
    out[~grow] = 0.0
    return out


def _quantize_rgb(rgba, colors):
    """只量化 RGB，alpha 原样保留（straight alpha 不变）。透明像素填邻近色以免浪费调色板。"""
    arr = np.asarray(rgba).copy()
    a = arr[..., 3]
    rgb = arr[..., :3].copy()
    # 透明像素用最近可见像素的模糊色填充，仅用于量化；写回后 alpha=0 不受影响
    visible = a > 8
    if visible.any():
        fill = rgb.copy()
        # 用可见像素的均值填充透明区；并按最近可见像素粗略补色（对小图足够快）
        idx = ndimage.distance_transform_edt(~visible, return_distances=False, return_indices=True)
        fill = rgb[tuple(idx)]
        rgb = fill
    im = Image.fromarray(rgb, 'RGB')
    q = im.quantize(colors=colors, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE).convert('RGB')
    qa = np.asarray(q, dtype=np.uint8)
    out = np.dstack([qa, a]).astype(np.uint8)
    out[a == 0] = 0
    return Image.fromarray(out, 'RGBA')


def cut(raw_path, out_path, size, pad, max_bytes=118000):
    im = Image.open(raw_path).convert('RGB')
    arr = np.asarray(im).astype(np.float32)
    h, w, _ = arr.shape

    # 1) 四边环带估计背景色与品红纯度；不纯就明确失败
    rw = max(8, int(min(h, w) * 0.015))
    ring = np.concatenate([
        arr[:rw].reshape(-1, 3),
        arr[-rw:].reshape(-1, 3),
        arr[:, :rw].reshape(-1, 3),
        arr[:, -rw:].reshape(-1, 3),
    ], axis=0)
    bg = np.median(ring, axis=0).astype(np.float32)
    ring_key = np.minimum(ring[:, 0], ring[:, 2]) - ring[:, 1]
    bg_key = float(np.median(ring_key))
    pure = float((ring_key > 120).mean())
    if bg_key < 90 or pure < 0.55:
        raise SystemExit(
            '背景不是足够纯的品红（bg=%s, keyness=%.0f, pure=%.2f）：重新生成，不硬抠'
            % ([round(float(x)) for x in bg], bg_key, pure)
        )

    # 2) 品红度软 alpha
    r, g, b = arr[..., 0], arr[..., 1], arr[..., 2]
    keyness = np.minimum(r, b) - g
    lo = 55.0
    hi = max(130.0, bg_key - 25.0)
    alpha = np.clip((hi - keyness) / (hi - lo), 0.0, 1.0)
    alpha[alpha < 0.04] = 0.0

    # 3) 反预乘去品红溢色（去粉边）
    a3 = alpha[..., None]
    rgb = (arr - (1.0 - a3) * bg[None, None, :]) / np.maximum(a3, 1e-3)
    rgb = np.clip(rgb, 0.0, 255.0)
    ex = np.minimum(rgb[..., 0], rgb[..., 2]) - rgb[..., 1]
    excess = np.maximum(ex, 0.0)
    rgb[..., 0] = np.clip(rgb[..., 0] - excess * 0.85, 0.0, 255.0)
    rgb[..., 2] = np.clip(rgb[..., 2] - excess * 0.85, 0.0, 255.0)
    ex2 = np.minimum(rgb[..., 0], rgb[..., 2]) - rgb[..., 1]
    excess2 = np.maximum(ex2 - 6.0, 0.0)
    rgb[..., 0] = np.clip(rgb[..., 0] - excess2, 0.0, 255.0)
    rgb[..., 2] = np.clip(rgb[..., 2] - excess2, 0.0, 255.0)

    # 3b) 去掉极小孤立噪点
    alpha = _remove_specks(alpha, min_area=28.0)

    # 4) 裁到主体包围盒（留 4px 余量，保住软边/小星星）
    yy, xx = np.where(alpha > 0.08)
    if len(xx) == 0:
        raise SystemExit('抠图后没有主体像素')
    m = 4
    x0 = max(0, int(xx.min()) - m)
    x1 = min(w, int(xx.max()) + 1 + m)
    y0 = max(0, int(yy.min()) - m)
    y1 = min(h, int(yy.max()) + 1 + m)
    crop_a = alpha[y0:y1, x0:x1]
    crop_rgb = rgb[y0:y1, x0:x1]
    ch, cw = crop_a.shape

    # 5) 预乘 alpha + LANCZOS 缩放到画布内，再居中
    box = size * (1.0 - 2.0 * pad)
    scale = min(box / cw, box / ch)
    nw = max(1, int(round(cw * scale)))
    nh = max(1, int(round(ch * scale)))
    prem = crop_rgb * crop_a[..., None]
    rres = []
    for ci in range(3):
        imc = Image.fromarray(prem[..., ci].astype(np.float32), mode='F').resize((nw, nh), Image.LANCZOS)
        rres.append(np.asarray(imc, dtype=np.float32))
    img_a = Image.fromarray((crop_a * 255.0).astype(np.float32), mode='F').resize((nw, nh), Image.LANCZOS)
    ra = np.clip(np.asarray(img_a, dtype=np.float32), 0.0, 255.0)
    rrgb = np.stack(rres, axis=-1) / np.maximum(ra[..., None] / 255.0, 1e-3)
    rrgb = np.clip(rrgb, 0.0, 255.0)
    ra8 = np.clip(np.round(ra), 0, 255).astype(np.uint8)
    rrgb8 = np.clip(np.round(rrgb), 0, 255).astype(np.uint8)
    rrgb8[ra8 == 0] = 0

    canvas = np.zeros((size, size, 4), dtype=np.uint8)
    ox = (size - nw) // 2
    oy = (size - nh) // 2
    canvas[oy:oy + nh, ox:ox + nw, :3] = rrgb8
    canvas[oy:oy + nh, ox:ox + nw, 3] = ra8
    out_im = Image.fromarray(canvas, 'RGBA')
    out_im.save(out_path, 'PNG', optimize=True)

    # 6) 超体积则量化 RGB（保留 alpha），逐级降到 max_bytes 以内
    quant_used = None
    if os.path.getsize(out_path) > max_bytes:
        for colors in (192, 160, 128, 112, 96, 80, 64, 56, 48, 40, 32, 28, 24, 20, 16, 12, 8):
            q_im = _quantize_rgb(out_im, colors)
            q_im.save(out_path, 'PNG', optimize=True)
            if os.path.getsize(out_path) <= max_bytes:
                quant_used = colors
                break
            quant_used = colors

    st = inspect_png(out_path)
    st['raw_bg'] = [round(float(x)) for x in bg]
    st['raw_bg_key'] = round(bg_key)
    st['raw_ring_pure'] = round(pure, 3)
    st['raw_bbox'] = [x0, y0, x1, y1]
    st['quant_colors'] = quant_used
    print(json.dumps(st, ensure_ascii=True))


def main(argv):
    if len(argv) >= 2 and argv[0] == '--inspect':
        print(json.dumps(inspect_png(argv[1]), ensure_ascii=True))
        return
    if len(argv) < 4:
        print(__doc__, file=sys.stderr)
        sys.exit(2)
    raw, out, size, pad = argv[0], argv[1], int(argv[2]), float(argv[3])
    max_bytes = 118000
    if '--max-bytes' in argv:
        max_bytes = int(argv[argv.index('--max-bytes') + 1])
    cut(raw, out, size, pad, max_bytes=max_bytes)


if __name__ == '__main__':
    main(sys.argv[1:])
