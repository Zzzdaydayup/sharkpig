#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Travel V7 · 「同构图最近邻」抽查（美术监督 diversity QA）。

把 100 张 photo-*.jpg 缩到 64×48 灰度，取 12×9 分块的亮度均值 + Sobel 边缘密度作为构图指纹，
做余弦相似度，列出最相似的 15 对，并输出 top-10 对的并排图供真看。
若 top 对中出现「5 张以上同一模板」→ 返工（本脚本只给证据，判定看人）。
"""
import json
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont

try:
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
except Exception:  # noqa
    pass

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))


def font(size, bold=False):
    for name in (('msyhbd.ttc', 'msyh.ttc', 'simhei.ttf') if bold else ('msyh.ttc', 'simhei.ttf', 'segoeui.ttf')):
        try:
            return ImageFont.truetype(name, size)
        except Exception:  # noqa
            pass
    return ImageFont.load_default()


def fingerprint(path):
    im = Image.open(path).convert('L').resize((64, 48), Image.LANCZOS)
    a = np.asarray(im).astype(np.float32) / 255.0
    # Sobel edges
    gx = np.zeros_like(a); gy = np.zeros_like(a)
    gx[:, 1:-1] = a[:, 2:] - a[:, :-2]
    gy[1:-1, :] = a[2:, :] - a[:-2, :]
    edge = np.sqrt(gx * gx + gy * gy)
    # 16x12 blocks
    def blocks(x, bh=3, bw=4):
        h, w = x.shape
        return x[:h // bh * bh, :w // bw * bw].reshape(h // bh, bh, w // bw, bw).mean(axis=(1, 3))
    lum_b = blocks(a)  # 16x16
    edge_b = blocks(edge)  # 16x16
    feat = np.concatenate([lum_b.ravel(), edge_b.ravel() * 4.0])
    feat = feat - feat.mean()
    n = np.linalg.norm(feat) + 1e-8
    return feat / n


def main():
    with open(os.path.join(HERE, 'v7-contact-scenes.json'), 'r', encoding='utf-8') as f:
        data = json.load(f)
    items = data['items']
    feats = []
    for it in items:
        p = it.get('path') or os.path.join(ROOT, 'assets', 'travel', 'v7', f"photo-{it['id']}.jpg")
        feats.append(fingerprint(p))
    F = np.stack(feats)
    S = F @ F.T
    n = len(items)
    pairs = []
    for i in range(n):
        for j in range(i + 1, n):
            pairs.append((float(S[i, j]), i, j))
    pairs.sort(reverse=True)
    top = pairs[:18]
    out = []
    for sim, i, j in top:
        a, b = items[i], items[j]
        out.append({'similarity': round(sim, 3), 'a': a['id'], 'a_comp': a.get('comp', ''),
                    'b': b['id'], 'b_comp': b.get('comp', '')})
    with open(os.path.join(HERE, 'v7-composition-neighbors.json'), 'w', encoding='utf-8') as f:
        json.dump({'method': '64x48 gray, 16x16 block luminance + Sobel edge density, cosine', 'top': out}, f, ensure_ascii=False, indent=2)
    print('top 18 nearest composition pairs (cosine):')
    for r in out:
        print('  %.3f  %-14s[%s]  <->  %-14s[%s]' % (r['similarity'], r['a'], r['a_comp'], r['b'], r['b_comp']))

    # sheet for top 10 pairs
    k = 10
    cw, ch = 430, 322
    pad, top_h, lab = 16, 68, 40
    cols = 2
    rows = (k + cols - 1) // cols
    W = pad * (cols * 2 + 1) + cw * cols * 2
    H = top_h + rows * (ch + lab + 10) + pad
    sheet = Image.new('RGB', (W, H), (244, 238, 226))
    d = ImageDraw.Draw(sheet)
    d.text((pad, 14), 'Travel V7 · 同构图最近邻抽查（top 10 对，余弦相似度；左/右两张并排）', fill=(58, 46, 36), font=font(26, True))
    d.text((pad, 46), '指纹：64×48 灰度 → 16×16 分块亮度均值 + Sobel 边缘密度；用于发现「同一模板换背景」，阈值看人。', fill=(128, 110, 92), font=font(13))
    for idx, r in enumerate(out[:k]):
        row, col = idx // cols, idx % cols
        y = top_h + row * (ch + lab + 10)
        for j, (cid, cc) in enumerate(((r['a'], r['a_comp']), (r['b'], r['b_comp']))):
            x = pad + col * (cw * 2 + pad * 2) + j * (cw + 6)
            im = Image.open(os.path.join(ROOT, 'assets', 'travel', 'v7', f'photo-{cid}.jpg')).convert('RGB').resize((cw, ch), Image.LANCZOS)
            sheet.paste(im, (x, y))
            d.text((x + 2, y + ch + 3), f'{cid}  [{cc}]', fill=(70, 55, 42), font=font(14, True))
        d.text((pad + col * (cw * 2 + pad * 2), y + ch + 22), f"#{idx + 1}  similarity {r['similarity']:.3f}", fill=(150, 80, 50), font=font(13))
    out_path = os.path.join(HERE, 'v7-composition-neighbors.jpg')
    sheet.save(out_path, 'JPEG', quality=87, optimize=True, progressive=True)
    print('wrote', out_path, sheet.size, round(os.path.getsize(out_path) / 1024), 'KB')


if __name__ == '__main__':
    main()
