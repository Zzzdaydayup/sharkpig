#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
design/travel-v5/cutout-v5.py —— V5 场景美术后处理：场景 JPEG 重编码 / 品红底前景层 & 扭蛋机抠图 / 验收

模式（由 design/travel-v5/gen-v5-art.mjs 调用）：
  scene   <raw> <out.jpg> <W> <H> [q]      cover 裁到 W×H，重编码 JPEG（q 默认 86）
  fg      <raw> <out.png> <W> <H>          品红底 → RGBA 整幅前景层（不裁切、保持构图；中间应是透明）
  sticker <raw> <out.png> <W> <H> <pad>    品红底 → 裁到主体包围盒，按 pad 留透明边，居中放进 W×H RGBA
  inspect <png|jpg>                        输出 JSON 统计（尺寸/字节/mode/alpha/中心覆盖/残留品红/四角）

品红底约定与 V4 贴片一致（design/scene/cutout-v4.py）：背景纯 #FF00FF；品红度 = min(R,B)-G；
软 alpha + 反预乘去色溢 + 预乘 alpha 的 LANCZOS 缩放，避免透明边缘发黑/粉边。
"""
import json
import os
import sys

import numpy as np
from PIL import Image

MAGENTA_LO = 55.0


def _ring_pixels(arr, frac=0.015):
    h, w, _ = arr.shape
    rw = max(8, int(min(h, w) * frac))
    return np.concatenate([
        arr[:rw].reshape(-1, 3), arr[-rw:].reshape(-1, 3),
        arr[:, :rw].reshape(-1, 3), arr[:, -rw:].reshape(-1, 3),
    ], axis=0)


def key_magenta(arr):
    """RGB float array -> (rgb float, alpha float 0..1, info dict). 背景不纯则抛错。"""
    h, w, _ = arr.shape
    ring = _ring_pixels(arr)
    bg = np.median(ring, axis=0).astype(np.float32)
    ring_key = np.minimum(ring[:, 0], ring[:, 2]) - ring[:, 1]
    bg_key = float(np.median(ring_key))
    pure = float((ring_key > 120).mean())
    if bg_key < 80 or pure < 0.50:
        raise SystemExit(
            '背景不是足够的纯品红（bg=%s keyness=%.0f pure=%.2f）：请重新生成，不硬抠'
            % ([round(float(x)) for x in bg], bg_key, pure)
        )
    r, g, b = arr[..., 0], arr[..., 1], arr[..., 2]
    keyness = np.minimum(r, b) - g
    lo = MAGENTA_LO
    hi = max(130.0, bg_key - 25.0)
    alpha = np.clip((hi - keyness) / (hi - lo), 0.0, 1.0)
    alpha[alpha < 0.04] = 0.0
    # 反预乘：observed = a*subject + (1-a)*magenta
    a3 = alpha[..., None]
    rgb = (arr - (1.0 - a3) * bg[None, None, :]) / np.maximum(a3, 1e-3)
    rgb = np.clip(rgb, 0.0, 255.0)
    # 去粉边（暖色/绿色主体的 keyness 本身为负，不受影响）
    for _ in range(2):
        ex = np.maximum(np.minimum(rgb[..., 0], rgb[..., 2]) - rgb[..., 1], 0.0)
        rgb[..., 0] = np.clip(rgb[..., 0] - ex * 0.85, 0.0, 255.0)
        rgb[..., 2] = np.clip(rgb[..., 2] - ex * 0.85, 0.0, 255.0)
    info = {'raw_bg': [round(float(x)) for x in bg], 'raw_bg_key': round(bg_key), 'raw_ring_pure': round(pure, 3)}
    return rgb, alpha, info


def resample_premul(rgb, alpha, nw, nh, crop=None):
    """对 (float rgb, float alpha 0..1) 可选裁剪后做预乘 LANCZOS 缩放，返回 (uint8 rgb, uint8 a)。"""
    if crop is not None:
        x0, y0, x1, y1 = crop
        rgb = rgb[y0:y1, x0:x1]
        alpha = alpha[y0:y1, x0:x1]
    if rgb.shape[1] != nw or rgb.shape[0] != nh:
        prem = rgb * alpha[..., None]
        rr = []
        for ci in range(3):
            img = Image.fromarray(prem[..., ci].astype(np.float32), mode='F').resize((nw, nh), Image.LANCZOS)
            rr.append(np.asarray(img, dtype=np.float32))
        ia = Image.fromarray((alpha * 255.0).astype(np.float32), mode='F').resize((nw, nh), Image.LANCZOS)
        a = np.clip(np.asarray(ia, dtype=np.float32), 0.0, 255.0)
        rgb = np.stack(rr, axis=-1) / np.maximum(a[..., None] / 255.0, 1e-3)
        rgb = np.clip(rgb, 0.0, 255.0)
        alpha = a / 255.0
    a8 = np.clip(np.round(alpha * 255.0), 0, 255).astype(np.uint8)
    rgb8 = np.clip(np.round(rgb), 0, 255).astype(np.uint8)
    rgb8[a8 == 0] = 0
    return rgb8, a8


def inspect(path):
    im = Image.open(path)
    out = {'path': path, 'format': im.format, 'w': im.width, 'h': im.height, 'mode': im.mode,
           'bytes': int(os.path.getsize(path))}
    if im.mode != 'RGBA':
        out['rgba'] = False
        return out
    out['rgba'] = True
    arr = np.asarray(im)
    a = arr[..., 3].astype(np.int32)
    rgb = arr[..., :3].astype(np.int32)
    keyness = np.minimum(rgb[..., 0], rgb[..., 2]) - rgb[..., 1]
    tot = int(a.size)
    out['alpha'] = {
        'transparent': int((a == 0).sum()), 'semi': int(((a > 0) & (a < 255)).sum()), 'opaque': int((a == 255).sum()),
    }
    out['alpha_pct'] = {k: round(100.0 * v / tot, 1) for k, v in out['alpha'].items()}
    out['corners'] = [int(a[0, 0]), int(a[0, -1]), int(a[-1, 0]), int(a[-1, -1])]
    out['magenta_left'] = int(((a > 64) & (keyness > 60)).sum())
    # 中心区域（不挡猪的走道）不透明占比：x 20–80% / y 15–95%
    x0, x1 = int(a.shape[1] * 0.20), int(a.shape[1] * 0.80)
    y0, y1 = int(a.shape[0] * 0.15), int(a.shape[0] * 0.95)
    cen = a[y0:y1, x0:x1]
    out['center_visible_pct'] = round(100.0 * float((cen > 8).mean()), 2)
    out['center_opaque_pct'] = round(100.0 * float((cen > 200).mean()), 2)
    yy, xx = np.where(a > 8)
    if len(xx):
        out['bbox'] = [int(xx.min()), int(yy.min()), int(xx.max()) + 1, int(yy.max()) + 1]
        out['bbox_pct'] = [round(100.0 * v / a.shape[1], 1) for v in (xx.min(), xx.max() + 1)] + \
                          [round(100.0 * v / a.shape[0], 1) for v in (yy.min(), yy.max() + 1)]
        out['content_pct'] = {'w': round(100.0 * (xx.max() - xx.min() + 1) / a.shape[1], 1),
                              'h': round(100.0 * (yy.max() - yy.min() + 1) / a.shape[0], 1)}
    else:
        out['bbox'] = None
    # 四角区域可见度（前景层应只有角落有内容）
    q = []
    for (qx0, qy0) in ((0, 0), (0.75, 0), (0, 0.72), (0.75, 0.72)):
        qq = a[int(a.shape[0] * qy0):int(a.shape[0] * (qy0 + 0.28)), int(a.shape[1] * qx0):int(a.shape[1] * (qx0 + 0.25))]
        q.append(round(100.0 * float((qq > 8).mean()), 1))
    out['quadrant_visible_pct'] = {'TL': q[0], 'TR': q[1], 'BL': q[2], 'BR': q[3]}
    return out


def mode_scene(raw, out, W, H, q=86):
    im = Image.open(raw).convert('RGB')
    w, h = im.size
    s = max(W / w, H / h)
    if abs(w - W) > 1 or abs(h - H) > 1:
        nw, nh = int(round(w * s)), int(round(h * s))
        im = im.resize((nw, nh), Image.LANCZOS)
        x = (nw - W) // 2
        y = (nh - H) // 2
        im = im.crop((x, y, x + W, y + H))
    im.save(out, 'JPEG', quality=int(q), optimize=True, progressive=True)
    print(json.dumps({'path': out, 'format': 'JPEG', 'w': im.width, 'h': im.height,
                      'bytes': int(os.path.getsize(out)), 'raw': [w, h]}))
    return


def mode_fg(raw, out, W, H):
    arr = np.asarray(Image.open(raw).convert('RGB')).astype(np.float32)
    h, w, _ = arr.shape
    rgb, alpha, info = key_magenta(arr)
    a8 = np.clip(np.round(alpha * 255.0), 0, 255).astype(np.uint8)
    rgb8 = np.clip(np.round(rgb), 0, 255).astype(np.uint8)
    rgb8[a8 == 0] = 0
    # 整幅前景层：保持构图；若原图比例与目标不同，居中裁到目标比例
    tr = W / H
    if abs(w / h - tr) > 0.002:
        if w / h > tr:
            nw = int(round(h * tr)); x0 = (w - nw) // 2
            rgb8 = rgb8[:, x0:x0 + nw]; a8 = a8[:, x0:x0 + nw]
        else:
            nh = int(round(w / tr)); y0 = (h - nh) // 2
            rgb8 = rgb8[y0:y0 + nh]; a8 = a8[y0:y0 + nh]
    # 预乘缩放（通常就是 1:1）
    al = a8.astype(np.float32) / 255.0
    rgbf = rgb8.astype(np.float32)
    rgb_o, a_o = resample_premul(rgbf, al, W, H)
    canvas = np.zeros((H, W, 4), dtype=np.uint8)
    canvas[..., :3] = rgb_o
    canvas[..., 3] = a_o
    Image.fromarray(canvas, mode='RGBA').save(out, 'PNG', optimize=True)
    st = inspect(out)
    st.update(info)
    print(json.dumps(st, ensure_ascii=True))


def mode_sticker(raw, out, W, H, pad):
    arr = np.asarray(Image.open(raw).convert('RGB')).astype(np.float32)
    rgb, alpha, info = key_magenta(arr)
    yy, xx = np.where(alpha > 0.08)
    if len(xx) == 0:
        raise SystemExit('抠图后没有主体像素')
    x0, x1 = int(xx.min()), int(xx.max()) + 1
    y0, y1 = int(yy.min()), int(yy.max()) + 1
    cw, ch = x1 - x0, y1 - y0
    box_w, box_h = W * (1.0 - 2.0 * pad), H * (1.0 - 2.0 * pad)
    scale = min(box_w / cw, box_h / ch)
    nw, nh = max(1, int(round(cw * scale))), max(1, int(round(ch * scale)))
    rgb_o, a_o = resample_premul(rgb, alpha, nw, nh, crop=(x0, y0, x1, y1))
    canvas = np.zeros((H, W, 4), dtype=np.uint8)
    ox, oy = (W - nw) // 2, (H - nh) // 2
    canvas[oy:oy + nh, ox:ox + nw, :3] = rgb_o
    canvas[oy:oy + nh, ox:ox + nw, 3] = a_o
    Image.fromarray(canvas, mode='RGBA').save(out, 'PNG', optimize=True)
    st = inspect(out)
    st.update(info)
    st['raw_bbox'] = [x0, y0, x1, y1]
    print(json.dumps(st, ensure_ascii=True))


def main(argv):
    if len(argv) < 1:
        print(__doc__, file=sys.stderr)
        sys.exit(2)
    m = argv[0]
    if m == 'inspect':
        print(json.dumps(inspect(argv[1]), ensure_ascii=True))
    elif m == 'scene':
        mode_scene(argv[1], argv[2], int(argv[3]), int(argv[4]), int(argv[5]) if len(argv) > 5 else 86)
    elif m == 'fg':
        mode_fg(argv[1], argv[2], int(argv[3]), int(argv[4]))
    elif m == 'sticker':
        mode_sticker(argv[1], argv[2], int(argv[3]), int(argv[4]), float(argv[5]))
    else:
        print('unknown mode: ' + m, file=sys.stderr)
        sys.exit(2)


if __name__ == '__main__':
    main(sys.argv[1:])
