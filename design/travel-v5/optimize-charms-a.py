#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
design/travel-v5/optimize-charms-a.py —— V5 小生灵 A 组 PNG 体积优化（保留 RGBA 与 alpha）

背景：512×512 水彩/彩铅贴片无损编码约 200–270KB，超过 30–150KB 的目标。
做法：alpha 通道原样保留（不改抗锯齿边缘），只对 RGB 做「无损 zopfli → 6bit → 5bit →
中值去噪+调色板量化」逐级尝试，选第一个 ≤ 目标体积的高质量候选；输出仍是真彩 RGBA PNG。
- 不改变尺寸、不改 alpha、不改四角透明、不产生调色板 PNG。
- 每次写入后回读校验：mode=RGBA、尺寸一致、alpha 逐像素不变、四角 alpha=0。

用法：
  python design/travel-v5/optimize-charms-a.py <png> [<png> ...]
  python design/travel-v5/optimize-charms-a.py --target-kb 150 --json <png> ...
  python design/travel-v5/optimize-charms-a.py --noop <png> ...   # 只测体积不改文件
"""
import io
import json
import os
import sys

try:
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    sys.stderr.reconfigure(encoding='utf-8', errors='replace')
except Exception:  # noqa: BLE001
    pass

import numpy as np
import zopfli.png
from PIL import Image, ImageFilter

TARGET_KB = 150.0
MIN_KB = 30.0
# 候选项顺序 = 画质从高到低；alpha 始终用原图。
CANDIDATE_NAMES = ['lossless', 'poster7', 'poster6', 'poster5', 'median3_q160',
                   'median3_q128', 'median3_q96', 'median3_q64', 'poster4']


def pillow_png(img):
    b = io.BytesIO()
    img.save(b, 'PNG', optimize=True, compress_level=9)
    return b.getvalue()


def zopfli_png(data, iters=8):
    return zopfli.png.optimize(data, lossy_transparent=True,
                               num_iterations=iters, num_iterations_large=4)


def make_candidate(name, rgb, alpha):
    if name == 'lossless':
        return Image.merge('RGBA', (*rgb.split(), alpha))
    if name.startswith('poster'):
        bits = int(name[len('poster'):])
        mask = (0xFF << (8 - bits)) & 0xFF
        q = rgb.point(lambda v, m=mask: v & m)
        return Image.merge('RGBA', (*q.split(), alpha))
    if name.startswith('median3_q'):
        n = int(name[len('median3_q'):])
        med = rgb.filter(ImageFilter.MedianFilter(3))
        q = med.quantize(colors=n, method=Image.Quantize.MEDIANCUT,
                         dither=Image.Dither.NONE).convert('RGB')
        return Image.merge('RGBA', (*q.split(), alpha))
    raise ValueError('unknown candidate ' + name)


def optimize_one(path, target_kb, min_kb, noop=False):
    im = Image.open(path).convert('RGBA')
    a_arr = np.asarray(im.getchannel('A')).copy()
    rgb = im.convert('RGB')
    alpha = im.getchannel('A')
    before = os.path.getsize(path)

    chosen = None
    prev = None
    tried = []
    for name in CANDIDATE_NAMES:
        cand = make_candidate(name, rgb, alpha)
        data = zopfli_png(pillow_png(cand))
        sz = len(data)
        tried.append({'name': name, 'bytes': sz, 'kb': round(sz / 1024.0, 1)})
        if sz <= target_kb * 1024:
            chosen = {'name': name, 'data': data, 'bytes': sz, 'kb': sz / 1024.0}
            if sz < min_kb * 1024 and prev is not None and prev['bytes'] <= target_kb * 1024:
                chosen = prev  # 太小就退一级，优先画质
            break
        prev = {'name': name, 'data': data, 'bytes': sz, 'kb': sz / 1024.0}
    if chosen is None:
        chosen = prev  # 所有候选都超目标：取最小（最后一级）并报告
    if chosen is None:
        raise SystemExit('没有可用候选：' + path)

    chosen['data'] = zopfli_png(chosen['data']) if False else chosen['data']

    tmp = path + '.opt.tmp'
    with open(tmp, 'wb') as f:
        f.write(chosen['data'])
    # 回读校验（在替换前）：RGBA、尺寸、alpha 逐像素一致、四角透明
    chk = Image.open(tmp)
    chk_arr = np.asarray(chk.convert('RGBA'))
    assert chk.mode == 'RGBA', '优化后不是 RGBA：' + chk.mode
    assert chk.size == im.size, '优化后尺寸变化'
    assert np.array_equal(chk_arr[..., 3], a_arr), '优化后 alpha 变化'
    assert all(int(chk_arr[y, x, 3]) == 0 for y, x in ((0, 0), (0, -1), (-1, 0), (-1, -1))), '优化后四角不透明'
    if noop:
        os.remove(tmp)
        chosen['written'] = False
    else:
        os.replace(tmp, path)
        chosen['written'] = True

    out = {
        'path': path,
        'before': before,
        'before_kb': round(before / 1024.0, 1),
        'after': chosen['bytes'],
        'after_kb': round(chosen['bytes'] / 1024.0, 1),
        'method': chosen['name'],
        'mode': 'RGBA',
        'alpha_preserved': True,
        'written': chosen['written'],
        'within_target': chosen['bytes'] <= target_kb * 1024 and chosen['bytes'] >= min_kb * 1024,
        'tried': tried,
    }
    return out


def main(argv):
    target_kb = TARGET_KB
    min_kb = MIN_KB
    as_json = False
    noop = False
    paths = []
    i = 0
    while i < len(argv):
        a = argv[i]
        if a == '--target-kb':
            target_kb = float(argv[i + 1]); i += 2; continue
        if a == '--min-kb':
            min_kb = float(argv[i + 1]); i += 2; continue
        if a == '--json':
            as_json = True; i += 1; continue
        if a == '--noop':
            noop = True; i += 1; continue
        paths.append(a); i += 1
    if not paths:
        print(__doc__, file=sys.stderr)
        return 2
    rows = []
    for p in paths:
        try:
            r = optimize_one(p, target_kb, min_kb, noop)
            rows.append(r)
            if not as_json:
                print('%-30s %7.1fKB → %6.1fKB  [%s]  alpha✓  %s' % (
                    os.path.basename(p), r['before_kb'], r['after_kb'], r['method'],
                    'OK' if r['within_target'] else 'OUT-OF-RANGE'))
        except Exception as e:  # noqa: BLE001
            rows.append({'path': p, 'error': str(e)})
            if not as_json:
                print('✗ %s: %s' % (p, e))
    if as_json:
        print(json.dumps(rows, ensure_ascii=False, indent=2))
    return 0 if all('error' not in r for r in rows) else 1


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
