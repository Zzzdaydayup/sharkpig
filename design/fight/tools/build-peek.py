#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""build-peek.py —— B 方案：从 ref/idle.png 直接裁出「只有一颗脑袋」的探题帧。

为什么不用 A（gen-clip 生成 5s）：
  peek 的硬要求是「只保留脑袋、背景透明、headBox 精确」。生成模型对「脖子以下消失/缩进桌子」
  非常容易画成全身，而且每帧 headBox 都会漂，没法当命中框。裁图是确定性的，比例和 idle 完全一致。

做法：
  1. 量 idle.png 的 alpha 包围盒（与 build-anim 同一张图、同一套身高映射：266px → 174px）
  2. 在「帽子下沿、脖子最窄处」横向切断（裁到猪身高 68% 处，帽子的灰边刚好在上方），
     切口是平口，摆位时压在地鼠洞口/桌沿下即可
  3. 10 帧循环：上下起伏 5px + 轻微挤压（底部中心为轴）；透明背景，420×236
  4. 写 meta.json：headBox（全帧并集）、headBoxPerFrame、headPivot（静息帧切口中点）

用法：
  python design/fight/tools/build-peek.py
  python design/fight/tools/build-peek.py --src design/fight/ref/idle.png --out design/fight/anim/peek

参数：
  --src      源图，默认 design/fight/ref/idle.png
  --out      输出目录，默认 design/fight/anim/peek
  --frames   帧数，默认 10（需求 8–12）
  --fps      meta 里记录的帧率，默认 10
  --canvas   画布，默认 420x236
  --bottom   静息帧「脖子切口」在画布上的 y，默认 212（居中偏下）
  --bob      上下起伏幅度 px，默认 5
  --squash   挤压幅度，默认 0.03（最低点竖向 0.97、最高点 1.00）
"""
import argparse
import json
import os
from datetime import datetime, timezone

import numpy as np
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))


def rel(p):
    try:
        return os.path.relpath(p, ROOT).replace('\\', '/')
    except ValueError:
        return p


def alpha_bbox(im, thr=8):
    """返回 alpha>=thr 的 (x0,y0,x1,y1)（x1/y1 为开区间）。"""
    a = np.asarray(im.getchannel('A'))
    ys, xs = np.where(a >= thr)
    if len(xs) == 0:
        return None
    return int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1


def resize_rgba_premul(im, size):
    """预乘 alpha 后再缩放，避免透明像素 (0,0,0,0) 的黑边渗到边缘。"""
    arr = np.asarray(im).astype(np.float32)
    a = arr[..., 3:4] / 255.0
    pm = np.concatenate([arr[..., :3] * a, arr[..., 3:4]], axis=2)
    pm_im = Image.fromarray(np.clip(np.rint(pm), 0, 255).astype(np.uint8), 'RGBA')
    rs = pm_im.resize(size, Image.LANCZOS)
    out = np.asarray(rs).astype(np.float32)
    ao = out[..., 3:4] / 255.0
    rgb = np.where(ao > 0, out[..., :3] / np.maximum(ao, 1e-6), 0.0)
    return Image.fromarray(np.clip(np.rint(np.concatenate([rgb, out[..., 3:4]], axis=2)), 0, 255).astype(np.uint8), 'RGBA')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--src', default='design/fight/ref/idle.png')
    ap.add_argument('--out', default='design/fight/anim/peek')
    ap.add_argument('--frames', type=int, default=10)
    ap.add_argument('--fps', type=float, default=10)
    ap.add_argument('--canvas', default='420x236')
    ap.add_argument('--bottom', type=int, default=212)
    ap.add_argument('--bob', type=float, default=5.0)
    ap.add_argument('--squash', type=float, default=0.03)
    ap.add_argument('--sway', type=float, default=1.5)
    args = ap.parse_args()

    src = os.path.abspath(args.src)
    out = os.path.abspath(args.out)
    cw, ch = (int(v) for v in args.canvas.lower().split('x'))
    n = max(1, args.frames)

    im = Image.open(src).convert('RGBA')
    bb = alpha_bbox(im)
    if not bb:
        raise SystemExit('ERROR 源图没有 alpha 像素: ' + src)
    bx0, by0, bx1, by1 = bb
    pig_h = by1 - by0

    # 与 build-anim 一致：idle 的猪高 266px → 画布 174px（236/361）
    target_h = round(pig_h * ch / im.height)
    s = target_h / pig_h

    # 头部裁切：左右各留一点边，上留 8px；下沿切在猪身高 68%（帽子灰边最下约 65%，
    # 再往下 3% 是脖子最窄处，切口落在这里，下面不会带出肩膀/手臂）
    hx0 = max(0, bx0 - 5)
    hy0 = max(0, by0 - 8)
    hx1 = min(im.width, bx1 + 4)
    hy1 = min(im.height, by0 + round(0.68 * pig_h))
    head = im.crop((hx0, hy0, hx1, hy1))
    hw, hh = head.size

    os.makedirs(out, exist_ok=True)
    for f in os.listdir(out):
        if f.lower().endswith('.png') and (f.startswith('f') and f[1:3].isdigit()):
            os.remove(os.path.join(out, f))

    cx = cw // 2
    frames = []
    union = None
    for i in range(n):
        # 一整圈正弦（不是 i/(n-1) 的半圈）：10 帧都不同、f09→f00 循环处只有亚像素级台阶。
        # 1.5px 的横向摆动只是为了打破纯上下对称造成的重复帧，肉眼基本看不出。
        phase = 2.0 * np.pi * i / n
        wave = (1.0 - float(np.cos(phase))) / 2.0
        sy = 1.0 - args.squash + args.squash * wave
        sx = 1.0 + args.squash * 0.5 * (1.0 - wave)
        dy = int(round(args.bob * wave))          # 向上冒
        dx = args.sway * float(np.sin(phase))     # 极轻微左右摆
        tw = max(1, int(round(hw * s * sx)))
        th = max(1, int(round(hh * s * sy)))
        wig = resize_rgba_premul(head, (tw, th))
        canvas = Image.new('RGBA', (cw, ch), (0, 0, 0, 0))
        px = cx + int(round(dx)) - tw // 2
        py = args.bottom - dy - th
        canvas.alpha_composite(wig, (px, py))
        name = f'f{i:02d}.png'
        canvas.save(os.path.join(out, name))
        box = alpha_bbox(canvas)
        b = {'x': box[0], 'y': box[1], 'w': box[2] - box[0], 'h': box[3] - box[1]} if box else None
        if b:
            union = b if union is None else {
                'x': min(union['x'], b['x']), 'y': min(union['y'], b['y']),
                'w': max(union['x'] + union['w'], b['x'] + b['w']) - min(union['x'], b['x']),
                'h': max(union['y'] + union['h'], b['y'] + b['h']) - min(union['y'], b['y']),
            }
        frames.append({'file': name, 'bbox': b, 'bytes': os.path.getsize(os.path.join(out, name)),
                       'dx': round(dx, 2), 'dy': -dy, 'sx': round(sx, 4), 'sy': round(sy, 4)})

    rest = frames[0]['bbox']
    meta = {
        'state': 'peek',
        'variant': 'B',
        'variantNote': '从 ref/idle.png 裁头 + 程序化上下起伏/挤压；未用 gen-clip（A 方案会保留身体、headBox 会漂）',
        'fps': args.fps,
        'frames': n,
        'w': cw,
        'h': ch,
        'src': rel(src),
        'sourceSize': [im.width, im.height],
        'sourcePigBBox': {'x': bx0, 'y': by0, 'w': bx1 - bx0, 'h': pig_h},
        'scale': round(s, 5),
        'targetPigHeight': target_h,
        'headCrop': {'x': hx0, 'y': hy0, 'w': hw, 'h': hh, 'cutAtPigHeight': 0.68},
        # 全帧并集：拿去当点击/命中框都安全
        'headBox': union,
        # 静息帧（f00，最低、被挤一下）的盒子；headPivot 也按这一帧给
        'headBoxRest': rest,
        'headBoxFirstFrame': rest,
        'headBoxPerFrame': frames,
        'headPivot': {
            'x': cx, 'y': args.bottom, 'nx': round(cx / cw, 4), 'ny': round(args.bottom / ch, 4),
            'note': '静息帧脖子切口的中点；把这里对准地鼠洞口，头就是「从洞里冒出来」的',
        },
        'neckCut': {'y': args.bottom, 'note': '平口脖子切口，摆位时压在洞口/桌沿下'},
        'background': 'transparent',
        'canvas': {'w': cw, 'h': ch},
        'generatedAt': datetime.now(timezone.utc).isoformat(),
    }
    with open(os.path.join(out, 'meta.json'), 'w', encoding='utf-8') as f:
        json.dump(meta, f, ensure_ascii=False, indent=2)
        f.write('\n')

    total = sum(f['bytes'] for f in frames)
    print(json.dumps({'ok': True, 'out': out, 'frames': n, 'bytes': total,
                      'headBox': union, 'headPivot': meta['headPivot'], 'scale': meta['scale']},
                     ensure_ascii=False))


if __name__ == '__main__':
    main()
