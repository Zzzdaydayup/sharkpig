#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Travel V7 三叶草小铺 5 件商品主视觉后处理：
design/travel-v5/.raw-v7-shop/<id>.jpg → assets/travel/v7/shop-<id>.png（640×640，暖奶油纸底 PNG）

- 居中裁成正方形（1024→640 LANCZOS），轻微锐化。
- 轻「印刷 grade」：略降饱和 / 轻微提亮 / 轻暖奶油调 / 细纸纹（与城市新场景同一套印刷质感，但更轻，保留奶油纸底）。
- PNG 优化保存；不透明 RGB（奶油纸底）。
"""
import argparse
import os
import sys
import zlib

import numpy as np
from PIL import Image, ImageEnhance, ImageFilter

try:
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    sys.stderr.reconfigure(encoding='utf-8', errors='replace')
except Exception:  # noqa
    pass

SIZE = 640
CREAM = np.array([0.965, 0.925, 0.86], dtype=np.float32)


def light_grade(im, seed_name=''):
    im = ImageEnhance.Color(im).enhance(0.94)
    arr = np.asarray(im).astype(np.float32) / 255.0
    arr = np.power(np.clip(arr, 0.0, 1.0), 0.93)
    arr = 1.0 - (1.0 - arr) * (1.0 - 0.045 * CREAM)
    arr = 0.5 + (arr - 0.5) * 0.97
    arr = arr * 0.98 + CREAM * 0.02
    arr = np.clip(arr, 0.0, 1.0)
    rng = np.random.default_rng(zlib.crc32(seed_name.encode('utf-8')) % (2 ** 32))
    h, w, _ = arr.shape
    fine = rng.normal(0.0, 0.007, (h, w, 1)).astype(np.float32)
    lo = rng.normal(0.0, 1.0, (max(2, h // 10), max(2, w // 10))).astype(np.float32)
    coarse = (np.asarray(Image.fromarray(lo, mode='F').resize((w, h), Image.BICUBIC), dtype=np.float32) * 0.008)[..., None]
    arr = np.clip(arr + fine + coarse * 0.55, 0.0, 1.0)
    return Image.fromarray((arr * 255.0 + 0.5).astype(np.uint8), mode='RGB')


def process(src, dst, name):
    im = Image.open(src).convert('RGB')
    w, h = im.size
    s = min(w, h)
    x0 = (w - s) // 2
    y0 = (h - s) // 2
    im = im.crop((x0, y0, x0 + s, y0 + s)).resize((SIZE, SIZE), Image.LANCZOS)
    im = im.filter(ImageFilter.UnsharpMask(radius=1.0, percent=45, threshold=2))
    im = light_grade(im, seed_name=name)
    im.save(dst, 'PNG', optimize=True, compress_level=9)
    arr = np.asarray(im).astype(np.float32) / 255.0
    k = 12
    corners = np.concatenate([arr[:k, :k].reshape(-1, 3), arr[:k, -k:].reshape(-1, 3), arr[-k:, :k].reshape(-1, 3), arr[-k:, -k:].reshape(-1, 3)])
    cmean = corners.mean(axis=0) * 255
    lum = 0.299 * arr[..., 0] + 0.587 * arr[..., 1] + 0.114 * arr[..., 2]
    return {
        'id': name, 'bytes': os.path.getsize(dst), 'kb': round(os.path.getsize(dst) / 1024, 1),
        'corner_rgb': [round(float(v)) for v in cmean], 'corner_std': round(float(corners.std(axis=0).mean() * 255), 1),
        'L': round(float(lum.mean() * 255), 1), 'Lstd': round(float(lum.std() * 255), 1),
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--raw', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--names', default='')
    args = ap.parse_args()
    names = [n.strip() for n in args.names.split(',') if n.strip()]
    if not names:
        names = [f[:-4] for f in sorted(os.listdir(args.raw)) if f.endswith('.jpg')]
    os.makedirs(args.out, exist_ok=True)
    failed = []
    for name in names:
        src = os.path.join(args.raw, name + '.jpg')
        if not os.path.exists(src):
            failed.append(name + ': 缺 raw')
            continue
        try:
            dst = os.path.join(args.out, f'shop-{name}.png')
            r = process(src, dst, name)
            ok_corner = r['corner_rgb'][0] > 200 and abs(r['corner_rgb'][0] - r['corner_rgb'][2]) < 45
            print(f"  OK shop-{name}.png {SIZE}x{SIZE} {r['kb']}KB L={r['L']} corner={r['corner_rgb']} std={r['corner_std']}{'' if ok_corner else '  <-- 角不够奶油/偏色'}")
            sys.stdout.flush()
        except Exception as e:  # noqa
            failed.append(f'{name}: {e}')
            print(f'  FAIL {name}: {e}', file=sys.stderr)
    if failed:
        print('后处理失败：' + '；'.join(failed), file=sys.stderr)
        sys.exit(1)


if __name__ == '__main__':
    main()
