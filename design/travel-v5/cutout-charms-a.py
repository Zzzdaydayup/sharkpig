#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
design/travel-v5/cutout-charms-a.py —— V5 小生灵 A 组：品红底抠图 → 真透明 512 PNG

基于 design/scene/cutout-v4.py 的品红度软 alpha + 反预乘去色溢 + 预乘 LANCZOS 缩放；
V5 小生灵的差异（v4 原脚本不改，只在本地复制增强）：
  1) 先清掉画面最外圈 8px 的极淡 JPEG 杂点（crane 原图左上角 1px 的淡粉杂点曾把裁切框
     拉到整张画布，导致主体只有 69% 且不居中）；主体按提示词四周留边，不会碰边。
  2) 裁切 bbox 用 alpha>0.12 再向外扩 10px，把柔和抗锯齿边一起保留，同时不被单点噪点放大。
  3) 其余步骤与 cutout-v4 一致：品红度软 alpha、反预乘、去粉边、预乘缩放、居中 512×512。

用法：
  python design/travel-v5/cutout-charms-a.py <raw.jpg> <out.png> <size> <pad>
  python design/travel-v5/cutout-charms-a.py <raw.jpg> <out.png> <size> <pad> rim
      （第 5 个参数 rim：去掉 RAW 自带的一圈白色贴纸描边；仅给确有白边的图用，如 cactus）
  python design/travel-v5/cutout-charms-a.py --inspect <png>
"""
import json
import os
import sys

import numpy as np
from PIL import Image

try:
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
except Exception:  # noqa: BLE001
    pass


def inspect_png(path):
    im = Image.open(path)
    arr = np.asarray(im)
    h, w = arr.shape[:2]
    mode = im.mode
    out = {
        'path': path,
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
    out['alpha_pct'] = {
        'transparent': round(100.0 * out['alpha']['transparent'] / total, 1),
        'semi': round(100.0 * out['alpha']['semi'] / total, 1),
        'opaque': round(100.0 * out['alpha']['opaque'] / total, 1),
    }
    out['corners'] = [int(a[0, 0]), int(a[0, -1]), int(a[-1, 0]), int(a[-1, -1])]
    out['magenta_left'] = int(((a > 64) & (keyness > 60)).sum())
    yy, xx = np.where(a > 8)
    if len(xx):
        out['bbox'] = [int(xx.min()), int(yy.min()), int(xx.max()) + 1, int(yy.max()) + 1]
        out['content_pct'] = {
            'w': round(100.0 * (xx.max() - xx.min() + 1) / w, 1),
            'h': round(100.0 * (yy.max() - yy.min() + 1) / h, 1),
        }
    else:
        out['bbox'] = None
    return out


def cut(raw_path, out_path, size, pad, strip_rim=False):
    im = Image.open(raw_path).convert('RGB')
    arr = np.asarray(im).astype(np.float32)
    h, w, _ = arr.shape

    # 1) 从四边估算背景色与「品红度」；不纯就明确失败，不硬抠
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
            '背景不是足够的纯品红（bg=%s, keyness=%.0f, pure=%.2f）：重新生成，不硬抠'
            % ([round(float(x)) for x in bg], bg_key, pure)
        )

    # 2) 品红度软 alpha：主体（暖色）keyness 很低 → alpha=1；品红底 keyness 高 → alpha=0
    r, g, b = arr[..., 0], arr[..., 1], arr[..., 2]
    keyness = np.minimum(r, b) - g
    lo = 55.0
    hi = max(130.0, bg_key - 25.0)
    alpha = np.clip((hi - keyness) / (hi - lo), 0.0, 1.0)
    alpha[alpha < 0.04] = 0.0

    # 2b) 清掉最外圈的极淡 JPEG 杂点（主体按提示词不碰边，确认过原始主体 bbox 远在圈内才清）
    border = max(8, int(round(min(h, w) * 0.008)))
    border_cleared = int((alpha[:border] > 0).sum() + (alpha[-border:] > 0).sum()
                         + (alpha[:, :border] > 0).sum() + (alpha[:, -border:] > 0).sum())
    alpha[:border] = 0.0
    alpha[-border:] = 0.0
    alpha[:, :border] = 0.0
    alpha[:, -border:] = 0.0

    # 2c) 可选：从外轮廓向内的「白色贴纸描边」剥掉（只在深棕描边处停住）。
    #     只对 RAW 确有白边的图用（cactus）：从边界出发沿高亮、低彩度像素泛洪，
    #     剥掉白边后外轮廓正好落在深棕描线上，避免在深色背景上出现白色光圈。
    rim_px = 0
    if strip_rim:
        lum = 0.299 * r + 0.587 * g + 0.114 * b
        chroma = np.maximum(np.maximum(r, g), b) - np.minimum(np.minimum(r, g), b)
        whiteish = (alpha > 0.5) & (lum > 170) & (chroma < 55)
        lowalpha = np.zeros_like(whiteish)
        lowalpha[1:] |= alpha[:-1] < 0.9
        lowalpha[:-1] |= alpha[1:] < 0.9
        lowalpha[:, 1:] |= alpha[:, :-1] < 0.9
        lowalpha[:, :-1] |= alpha[:, 1:] < 0.9
        seed = whiteish & lowalpha
        rim = np.zeros_like(whiteish)
        from collections import deque
        dq = deque()
        for sy, sx in zip(*np.where(seed)):
            rim[sy, sx] = True
            dq.append((int(sy), int(sx)))
        while dq:
            y, x = dq.popleft()
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                ny, nx = y + dy, x + dx
                if 0 <= ny < h and 0 <= nx < w and not rim[ny, nx] and whiteish[ny, nx]:
                    rim[ny, nx] = True
                    dq.append((ny, nx))
        rim_px = int(rim.sum())
        alpha[rim] = 0.0
        # 白边外侧还残留一圈属于「品红→白边」过渡的半透明细环（被白边隔开），
        # 只保留最大连通域，把残影细环和碎点清掉（cactus 无独立小星，安全）。
        fg = alpha > 0.08
        seen = np.zeros_like(fg)
        largest = []
        for sy, sx in zip(*np.where(fg)):
            if seen[sy, sx]:
                continue
            comp = []
            stack = [(int(sy), int(sx))]
            seen[sy, sx] = True
            while stack:
                cy, cx = stack.pop()
                comp.append((cy, cx))
                for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    ny, nx = cy + dy, cx + dx
                    if 0 <= ny < h and 0 <= nx < w and fg[ny, nx] and not seen[ny, nx]:
                        seen[ny, nx] = True
                        stack.append((ny, nx))
            if len(comp) > len(largest):
                largest = comp
        keep = np.zeros_like(fg)
        if largest:
            ys_k, xs_k = zip(*largest)
            keep[np.array(ys_k), np.array(xs_k)] = True
        outside = fg & ~keep
        rim_px += int(outside.sum())
        alpha[outside] = 0.0

    # 3) 反预乘：observed = a*subject + (1-a)*magenta → subject = (obs - (1-a)*bg) / a
    a3 = alpha[..., None]
    rgb = (arr - (1.0 - a3) * bg[None, None, :]) / np.maximum(a3, 1e-3)
    rgb = np.clip(rgb, 0.0, 255.0)
    # 4) 去粉边：半透明边缘与所有可见像素上，把残余的 (min(R,B)-G) 压掉（暖色/绿色主体本身为负，不受影响）
    ex = np.minimum(rgb[..., 0], rgb[..., 2]) - rgb[..., 1]
    excess = np.maximum(ex, 0.0)
    rgb[..., 0] = np.clip(rgb[..., 0] - excess * 0.85, 0.0, 255.0)
    rgb[..., 2] = np.clip(rgb[..., 2] - excess * 0.85, 0.0, 255.0)
    # 再压一次（去 0.85 后可能还剩一点）
    ex2 = np.minimum(rgb[..., 0], rgb[..., 2]) - rgb[..., 1]
    excess2 = np.maximum(ex2 - 6.0, 0.0)
    rgb[..., 0] = np.clip(rgb[..., 0] - excess2, 0.0, 255.0)
    rgb[..., 2] = np.clip(rgb[..., 2] - excess2, 0.0, 255.0)

    # 5) 裁到主体包围盒：alpha>0.12 定芯，再外扩 10px 保住柔和边缘
    yy, xx = np.where(alpha > 0.12)
    if len(xx) == 0:
        raise SystemExit('抠图后没有主体像素')
    padpx = 10
    x0 = max(border, int(xx.min()) - padpx)
    x1 = min(w - border, int(xx.max()) + 1 + padpx)
    y0 = max(border, int(yy.min()) - padpx)
    y1 = min(h - border, int(yy.max()) + 1 + padpx)
    crop_a = alpha[y0:y1, x0:x1]
    crop_rgb = rgb[y0:y1, x0:x1]
    ch, cw = crop_a.shape

    # 6) 预乘 alpha 后 LANCZOS 缩放（避免透明/半透明边缘发黑发脏）
    box = size * (1.0 - 2.0 * pad)
    scale = min(box / cw, box / ch)
    nw = max(1, int(round(cw * scale)))
    nh = max(1, int(round(ch * scale)))
    prem = crop_rgb * crop_a[..., None]
    rres = []
    for ci in range(3):
        img = Image.fromarray(prem[..., ci].astype(np.float32), mode='F').resize((nw, nh), Image.LANCZOS)
        rres.append(np.asarray(img, dtype=np.float32))
    img_a = Image.fromarray((crop_a * 255.0).astype(np.float32), mode='F').resize((nw, nh), Image.LANCZOS)
    ra = np.clip(np.asarray(img_a, dtype=np.float32), 0.0, 255.0)
    rrgb = np.stack(rres, axis=-1) / np.maximum(ra[..., None] / 255.0, 1e-3)
    rrgb = np.clip(rrgb, 0.0, 255.0)
    ra8 = np.clip(np.round(ra), 0, 255).astype(np.uint8)
    rrgb8 = np.clip(np.round(rrgb), 0, 255).astype(np.uint8)
    rrgb8[ra8 == 0] = 0

    # 7) 居中放进 size×size 透明画布
    canvas = np.zeros((size, size, 4), dtype=np.uint8)
    ox = (size - nw) // 2
    oy = (size - nh) // 2
    canvas[oy:oy + nh, ox:ox + nw, :3] = rrgb8
    canvas[oy:oy + nh, ox:ox + nw, 3] = ra8
    Image.fromarray(canvas, mode='RGBA').save(out_path, 'PNG', optimize=True)

    st = inspect_png(out_path)
    st['raw_bg'] = [round(float(x)) for x in bg]
    st['raw_bg_key'] = round(bg_key)
    st['raw_ring_pure'] = round(pure, 3)
    st['raw_bbox'] = [int(xx.min()), int(yy.min()), int(xx.max()) + 1, int(yy.max()) + 1]
    st['raw_crop'] = [x0, y0, x1, y1]
    st['raw_border_cleared'] = border_cleared
    st['raw_size'] = [w, h]
    st['raw_rim_stripped'] = rim_px
    print(json.dumps(st, ensure_ascii=True))


def main(argv):
    if len(argv) >= 2 and argv[0] == '--inspect':
        print(json.dumps(inspect_png(argv[1]), ensure_ascii=True))
        return
    if len(argv) not in (4, 5):
        print(__doc__, file=sys.stderr)
        sys.exit(2)
    raw, out, size, pad = argv[0], argv[1], int(argv[2]), float(argv[3])
    strip_rim = len(argv) >= 5 and argv[4].lower() in ('1', 'rim', 'strip')
    cut(raw, out, size, pad, strip_rim=strip_rim)


if __name__ == '__main__':
    main(sys.argv[1:])
