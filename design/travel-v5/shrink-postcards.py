#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Travel V5 明信片压缩：design/travel-v5/.raw-postcards/<id>.jpg -> assets/travel/v5/postcard-<id>.jpg

- 1024x768（4:3，居中裁切后 LANCZOS 缩放），轻度锐化。
- JPEG 质量自适应，目标 120–300KB（尽量落在 150–280KB）。
- 可选 --paper：若模型没有留出足够纸白，则把插画柔和地嵌到暖白水彩纸上
  （详见 add_paper_margin），四边留约 9% 纸白给 UI。
"""
import argparse
import io
import os
import sys

from PIL import Image, ImageFilter, ImageDraw, ImageChops
import numpy as np


def crop_resize(im, w, h):
    im = im.convert('RGB')
    iw, ih = im.size
    ar = w / h
    if iw / ih > ar:
        nw = round(ih * ar)
        x0 = (iw - nw) // 2
        im = im.crop((x0, 0, x0 + nw, ih))
    elif iw / ih < ar:
        nh = round(iw / ar)
        y0 = (ih - nh) // 2
        im = im.crop((0, y0, iw, y0 + nh))
    im = im.resize((w, h), Image.LANCZOS)
    # 轻微锐化，让水彩线稿在 1024 尺寸仍清楚（不要过锐）
    im = im.filter(ImageFilter.UnsharpMask(radius=1.1, percent=55, threshold=2))
    return im


def encode_adaptive(im, lo=120 * 1024, hi=300 * 1024, q0=90):
    """返回 (bytes, quality)：在 [lo, hi] 内选尽量高质量。"""
    q = q0
    best = None
    for _ in range(8):
        buf = io.BytesIO()
        im.save(buf, 'JPEG', quality=q, optimize=True, progressive=True, subsampling=1)
        b = buf.getvalue()
        best = (b, q)
        if b.__len__() > hi:
            q -= 4
            continue
        if b.__len__() < lo and q < 96:
            q += 3
            continue
        break
    return best


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--raw', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--names', default='')
    ap.add_argument('--w', type=int, default=1024)
    ap.add_argument('--h', type=int, default=768)
    ap.add_argument('--quality', type=int, default=90)
    ap.add_argument('--paper', action='store_true')
    args = ap.parse_args()

    names = [n.strip() for n in args.names.split(',') if n.strip()]
    if not names:
        names = [f[:-4] for f in sorted(os.listdir(args.raw)) if f.endswith('.jpg')]
    os.makedirs(args.out, exist_ok=True)
    failed = []
    for name in names:
        src = os.path.join(args.raw, name + '.jpg')
        if not os.path.exists(src):
            failed.append(f'{name}: 缺 raw')
            continue
        try:
            im = Image.open(src)
            im = crop_resize(im, args.w, args.h)
            data, q = encode_adaptive(im, q0=args.quality)
            dst = os.path.join(args.out, f'postcard-{name}.jpg')
            with open(dst, 'wb') as f:
                f.write(data)
            print(f'  ↓ postcard-{name}.jpg  {args.w}x{args.h}  {len(data)/1024:.0f}KB (q={q})')
        except Exception as e:  # noqa
            failed.append(f'{name}: {e}')
            print(f'  ✗ {name}: {e}', file=sys.stderr)
    if failed:
        print('压缩失败：' + '；'.join(failed), file=sys.stderr)
        sys.exit(1)


if __name__ == '__main__':
    main()
