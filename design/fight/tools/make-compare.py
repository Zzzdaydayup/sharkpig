#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""make-compare.py —— 生成 anim/compare-<state>.png 人眼验收图。

左边永远是 ref/idle.png 按 build-anim 的同一套映射（266px → 174px、底边中点画布 50%,96%）
渲染到 420×236 的结果；右边是本次 state 的两帧。三格同画布、同猪高，方便看「姿势对不对、
大小有没有跳、头套有没有丢」。

用法：
  python design/fight/tools/make-compare.py --state shell --frames f00.png,f06.png
  python design/fight/tools/make-compare.py --state peek --frames f00.png,f05.png \
      --labels "首帧（静息）","中段（最高）"
"""
import argparse
import os

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
PANEL = (420, 236)
PAD = 14
GAP = 14
LABEL_H = 24


def alpha_bbox(im, thr=8):
    a = np.asarray(im.getchannel('A'))
    ys, xs = np.where(a >= thr)
    if len(xs) == 0:
        return None
    return int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1


def resize_rgba_premul(im, size):
    arr = np.asarray(im).astype(np.float32)
    a = arr[..., 3:4] / 255.0
    pm = np.concatenate([arr[..., :3] * a, arr[..., 3:4]], axis=2)
    pm_im = Image.fromarray(np.clip(np.rint(pm), 0, 255).astype(np.uint8), 'RGBA')
    rs = pm_im.resize(size, Image.LANCZOS)
    out = np.asarray(rs).astype(np.float32)
    ao = out[..., 3:4] / 255.0
    rgb = np.where(ao > 0, out[..., :3] / np.maximum(ao, 1e-6), 0.0)
    return Image.fromarray(np.clip(np.rint(np.concatenate([rgb, out[..., 3:4]], axis=2)), 0, 255).astype(np.uint8), 'RGBA')


def norm_idle(src, anchor=(0.5, 0.96)):
    """复刻 build-anim 的固定相机：idle 身高 266 → 174px，底边中点落在画布 (50%,96%)。"""
    im = Image.open(src).convert('RGBA')
    bb = alpha_bbox(im)
    pig_h = bb[3] - bb[1]
    target_h = round(pig_h * PANEL[1] / im.height)      # 174
    s = target_h / pig_h
    size = (max(1, round(im.width * s)), max(1, round(im.height * s)))
    rs = resize_rgba_premul(im, size)
    px = (bb[0] + (bb[2] - bb[0]) / 2) * s
    py = bb[3] * s
    dx = round(PANEL[0] * anchor[0] - px)
    dy = round(PANEL[1] * anchor[1] - py)
    canvas = Image.new('RGBA', PANEL, (0, 0, 0, 0))
    canvas.alpha_composite(rs, (dx, dy))
    return canvas


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--state', required=True)
    ap.add_argument('--frames', required=True, help='逗号分隔，相对 anim/<state>/')
    ap.add_argument('--out', default=None)
    ap.add_argument('--labels', default=None, help='逗号分隔，给 --frames 每帧一个标签')
    ap.add_argument('--idle', default='design/fight/ref/idle.png')
    ap.add_argument('--title', default=None)
    args = ap.parse_args()

    idle_path = os.path.join(ROOT, args.idle) if not os.path.isabs(args.idle) else args.idle
    state_dir = os.path.join(ROOT, 'design', 'fight', 'anim', args.state)
    files = [f.strip() for f in args.frames.split(',') if f.strip()]
    labels = [x.strip() for x in args.labels.split(',')] if args.labels else []
    out = args.out or os.path.join(ROOT, 'design', 'fight', 'anim', f'compare-{args.state}.png')
    if not os.path.isabs(out):
        out = os.path.join(ROOT, out)

    panels = [(norm_idle(idle_path), f'ref/idle.png（待机首帧，等比缩放到同猪高）')]
    for i, f in enumerate(files):
        p = os.path.join(state_dir, f)
        if not os.path.exists(p):
            raise SystemExit('ERROR 缺帧: ' + p)
        lab = f'anim/{args.state}/{f}（420×236）'
        if i < len(labels) and labels[i]:
            lab += ' · ' + labels[i]
        panels.append((Image.open(p).convert('RGBA'), lab))

    n = len(panels)
    title_h = 30 if args.title else 0
    w = PAD * 2 + n * PANEL[0] + (n - 1) * GAP
    h = PAD * 2 + title_h + PANEL[1] + LABEL_H
    out_im = Image.new('RGB', (w, h), (18, 18, 22))
    dr = ImageDraw.Draw(out_im)
    try:
        font = ImageFont.truetype(r'C:\Windows\Fonts\msyh.ttc', 15)
        title_font = ImageFont.truetype(r'C:\Windows\Fonts\msyh.ttc', 18)
    except Exception:
        font = ImageFont.load_default()
        title_font = font
    if args.title:
        dr.text((PAD, PAD - 2), args.title, font=title_font, fill=(240, 240, 240))

    for i, (im, lab) in enumerate(panels):
        x = PAD + i * (PANEL[0] + GAP)
        y = PAD + title_h
        # 细边框（深灰）方便看画布边界
        dr.rectangle([x - 1, y - 1, x + PANEL[0], y + PANEL[1]], outline=(58, 58, 66))
        out_im.paste(im, (x, y), im)
        dr.text((x + 3, y + PANEL[1] + 2), lab, font=font, fill=(210, 210, 214))

    out_im.save(out)
    print(f'OK {out} {out_im.width}x{out_im.height} panels={n}')


if __name__ == '__main__':
    main()
