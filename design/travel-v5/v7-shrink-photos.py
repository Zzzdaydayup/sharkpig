#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Travel V7 城市新场景压缩：design/travel-v5/.raw-v7-scenes/<id>.jpg -> assets/travel/v7/photo-<id>.jpg

- 1024x768（4:3，LANCZOS 缩放），轻微锐化。
- Seedream 常在四周留一圈暖白水彩纸边；V7「随手拍」要求满幅无边框，所以默认自动裁掉纸边：
  从四角估计纸色，沿四边向内找「纸→画」的明显分界（RGB 距离均值跳变），裁到画芯，
  再居中修成精确 4:3（只裁不补），最后缩到 1024×768。检测不到明显纸边时整张不裁。
- JPEG 质量自适应，目标 120–350KB（尽量落在 150–330KB）。
"""
import argparse
import io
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


def detect_art_box(im):
    """从四角估计纸色，找四边纸→画分界，返回 (x0, y0, x1, y1) 或 None。"""
    arr = np.asarray(im.convert('RGB')).astype(np.float32)
    h, w, _ = arr.shape
    k = max(8, int(min(h, w) * 0.02))
    corners = np.concatenate([
        arr[:k, :k].reshape(-1, 3), arr[:k, -k:].reshape(-1, 3),
        arr[-k:, :k].reshape(-1, 3), arr[-k:, -k:].reshape(-1, 3),
    ])
    paper = np.median(corners, axis=0)
    dist = np.sqrt(((arr - paper) ** 2).sum(axis=2))
    # 仅当四角确实是浅暖纸色时才启用
    if float(paper.mean()) < 205 or float(corners.std(axis=0).mean()) > 22:
        return None

    def edge(profile, from_start):
        n = len(profile)
        max_scan = int(round(n * 0.115))
        run = 0
        for i in range(max_scan):
            idx = i if from_start else n - 1 - i
            # 用该线均值判断；连续 3 条 > 26 才认为是画芯
            if profile[idx] > 26.0:
                run += 1
                if run >= 3:
                    return idx - 2 if from_start else idx + 2
            else:
                run = 0
        return None

    row_prof = dist.mean(axis=1)
    col_prof = dist.mean(axis=0)
    top = edge(row_prof, True)
    bottom = edge(row_prof, False)
    left = edge(col_prof, True)
    right = edge(col_prof, False)
    found = [v for v in (top, bottom, left, right) if v is not None]
    if len(found) < 2:
        return None
    # 没检测到的一边：保守取 0（不裁）；随后仍会修 4:3
    y0 = max(0, top if top is not None else 0)
    y1 = min(h, bottom if bottom is not None else h)
    x0 = max(0, left if left is not None else 0)
    x1 = min(w, right if right is not None else w)
    if x1 - x0 < w * 0.5 or y1 - y0 < h * 0.5:
        return None
    return (x0, y0, x1, y1)


def print_grade(im, seed_name='', enabled=True):
    """「印刷 grade」：向旧 24 张明信片的淡彩暖调靠拢——略降饱和、提亮柔化、轻暖纸调、细纸纹。
    确定性（同图同结果），不改变 1024×768 与满幅构图。"""
    if not enabled:
        return im
    im = ImageEnhance.Color(im).enhance(0.90)
    arr = np.asarray(im).astype(np.float32) / 255.0
    # 1) 提亮中间调（gamma lift），再轻微 screen 暖奶油色 → 整体更亮更柔
    arr = np.power(np.clip(arr, 0.0, 1.0), 0.89)
    cream = np.array([0.965, 0.925, 0.86], dtype=np.float32)
    arr = 1.0 - (1.0 - arr) * (1.0 - 0.065 * cream)
    # 2) 略收对比度，避免暗部死黑/高光过硬
    arr = 0.5 + (arr - 0.5) * 0.95
    # 3) 暖纸薄罩 (2.5%)，贴近旧明信片的奶油纸感
    arr = arr * 0.975 + cream * 0.025
    arr = np.clip(arr, 0.0, 1.0)
    # 4) 细纸纹：逐像素细颗粒 + 低频纸纤维斑驳，乘性叠加（很轻）
    rng = np.random.default_rng(zlib.crc32(seed_name.encode('utf-8')) % (2 ** 32))
    h, w, _ = arr.shape
    fine = rng.normal(0.0, 0.0085, (h, w, 1)).astype(np.float32)
    coarse_lo = rng.normal(0.0, 1.0, (max(2, h // 10), max(2, w // 10))).astype(np.float32)
    coarse_img = Image.fromarray(coarse_lo, mode='F').resize((w, h), Image.BICUBIC)
    coarse = (np.asarray(coarse_img, dtype=np.float32) * 0.011)[..., None]
    arr = np.clip(arr + fine + coarse * 0.55, 0.0, 1.0)
    # 轻微的去饱和/亮度统计（便于打印）
    out = Image.fromarray((arr * 255.0 + 0.5).astype(np.uint8), mode='RGB')
    return out


def crop_resize(im, w, h, autocrop=True, grade=True, seed_name=''):
    im = im.convert('RGB')
    iw, ih = im.size
    ar = w / h
    box = detect_art_box(im) if autocrop else None
    if box:
        x0, y0, x1, y1 = box
        cw, ch = x1 - x0, y1 - y0
        # 修成精确 4:3（只裁不补），以原检测框中心为准
        if cw / ch > ar:
            nw = round(ch * ar)
            x0 += (cw - nw) // 2
            x1 = x0 + nw
        elif cw / ch < ar:
            nh = round(cw / ar)
            y0 += (ch - nh) // 2
            y1 = y0 + nh
        im = im.crop((max(0, x0), max(0, y0), min(iw, x1), min(ih, y1)))
    # 统一再按 4:3 中心裁切（autocrop=False 或框未生效时）
    iw, ih = im.size
    if iw / ih > ar:
        nw = round(ih * ar)
        x0 = (iw - nw) // 2
        im = im.crop((x0, 0, x0 + nw, ih))
    elif iw / ih < ar:
        nh = round(iw / ar)
        y0 = (ih - nh) // 2
        im = im.crop((0, y0, iw, y0 + nh))
    im = im.resize((w, h), Image.LANCZOS)
    im = im.filter(ImageFilter.UnsharpMask(radius=1.05, percent=52, threshold=2))
    im = print_grade(im, seed_name=seed_name, enabled=grade)
    return im


def encode_adaptive(im, lo=120 * 1024, hi=350 * 1024, q0=92):
    """在 [lo, hi] 内选尽量高质量，返回 (bytes, quality)。"""
    q = q0
    best = None
    for _ in range(16):
        buf = io.BytesIO()
        im.save(buf, 'JPEG', quality=q, optimize=True, progressive=True, subsampling=1)
        b = buf.getvalue()
        best = (b, q)
        if len(b) > hi and q > 55:
            q -= 3
            continue
        if len(b) < lo and q < 97:
            q += 2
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
    ap.add_argument('--lo', type=int, default=120 * 1024)
    ap.add_argument('--hi', type=int, default=340000)  # ≤345,000 bytes（director 要求 ≤345KB；按 bytes/1000 计）
    ap.add_argument('--no-autocrop', action='store_true')
    ap.add_argument('--no-grade', action='store_true')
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
            box = None if args.no_autocrop else detect_art_box(im)
            out_im = crop_resize(im, args.w, args.h, autocrop=not args.no_autocrop,
                                 grade=not args.no_grade, seed_name=name)
            data, q = encode_adaptive(out_im, lo=args.lo, hi=args.hi)
            dst = os.path.join(args.out, f'photo-{name}.jpg')
            with open(dst, 'wb') as f:
                f.write(data)
            ok = args.lo <= len(data) <= args.hi
            crop_txt = f'crop {box}' if box else 'no-crop'
            st = np.asarray(out_im.resize((256, 192))).astype(np.float32) / 255.0
            lum = (0.299 * st[..., 0] + 0.587 * st[..., 1] + 0.114 * st[..., 2])
            mx = st.max(axis=2); mn = st.min(axis=2)
            satv = float(np.where(mx > 1e-6, (mx - mn) / np.maximum(mx, 1e-6), 0).mean())
            print(f'  OK photo-{name}.jpg  {args.w}x{args.h}  {len(data)/1024:.0f}KB (q={q}, {crop_txt})  L={lum.mean()*255:.0f} sat={satv:.2f}{"  <-- 体积超界" if not ok else ""}')
            sys.stdout.flush()
        except Exception as e:  # noqa
            failed.append(f'{name}: {e}')
            print(f'  FAIL {name}: {e}', file=sys.stderr)
    if failed:
        print('压缩失败：' + '；'.join(failed), file=sys.stderr)
        sys.exit(1)


if __name__ == '__main__':
    main()
