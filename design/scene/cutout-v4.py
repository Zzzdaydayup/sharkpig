#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
design/scene/cutout-v4.py —— V4 旅行小院贴片：品红底抠图 → 真透明 PNG

为什么：Seedream 只出不透明位图，不能直接给 alpha；V4 的包裹/三叶草/邮筒要贴在小院/小屋
场景上，必须是真实透明底。做法：生成时用纯品红 #FF00FF 做底（暖色主体里不会出现品红），
再按「品红度 = min(R,B) - G」做软 alpha + 反预乘去色溢（去粉边），最后预乘 alpha 做 LANCZOS
缩放并居中放进方形透明画布。

用法：
  python design/scene/cutout-v4.py <raw.jpg> <out.png> <size> <pad>
  python design/scene/cutout-v4.py --inspect <png>
  （一般由 design/scene/gen-v4-stickers.mjs 调用；--inspect 输出 RGBA/alpha/残留品红等 JSON）
"""
import json
import sys

import numpy as np
from PIL import Image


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
        'bytes': int(__import__('os').path.getsize(path)),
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
    # 可见区域（alpha>64）里是否还残留品红色像素（暖色主体不该有）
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


def cut(raw_path, out_path, size, pad):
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

    # 5) 裁到主体包围盒
    yy, xx = np.where(alpha > 0.08)
    if len(xx) == 0:
        raise SystemExit('抠图后没有主体像素')
    x0, x1 = int(xx.min()), int(xx.max()) + 1
    y0, y1 = int(yy.min()), int(yy.max()) + 1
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
    st['raw_bbox'] = [x0, y0, x1, y1]
    print(json.dumps(st, ensure_ascii=True))


def main(argv):
    if len(argv) >= 2 and argv[0] == '--inspect':
        print(json.dumps(inspect_png(argv[1]), ensure_ascii=True))
        return
    if len(argv) != 4:
        print(__doc__, file=sys.stderr)
        sys.exit(2)
    raw, out, size, pad = argv[0], argv[1], int(argv[2]), float(argv[3])
    cut(raw, out, size, pad)


if __name__ == '__main__':
    main(sys.argv[1:])
