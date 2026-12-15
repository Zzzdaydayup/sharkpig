#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
design/travel-v5/compose-v5.py —— V5 场景合成预览 & 坐标网格（仅设计/核对用，不发布）

用法：
  python design/travel-v5/compose-v5.py preview <assets_v5_dir> <design_v5_dir> <machine x,y,w 百分比>
      → design/travel-v5/preview/room-composite.jpg   room-v5 + room-v5-fg
      → design/travel-v5/preview/post-composite.jpg   post-v5 + capsule-machine + post-v5-fg
      → design/travel-v5/coord-room-v5.jpg / coord-post-v5.jpg   10% 坐标网格（含前景层/机器）
  python design/travel-v5/compose-v5.py points <bg.jpg> <out.jpg> "name:x,y;name:x,y;..." [fg.png]
      → 在图上画站位点核对用
  python design/travel-v5/compose-v5.py grid <in> <out>
"""
import os
import sys

from PIL import Image, ImageDraw, ImageFont

W, H = 1536, 960


def load_rgba(path, size=None):
    im = Image.open(path).convert('RGBA')
    if size and im.size != size:
        im = im.resize(size, Image.LANCZOS)
    return im


def font(sz=20):
    for p in ('C:/Windows/Fonts/arialbd.ttf', 'C:/Windows/Fonts/arial.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'):
        try:
            return ImageFont.truetype(p, sz)
        except Exception:
            pass
    return ImageFont.load_default()


def composite(bg_path, layers):
    """layers: [(rgba_path_or_image, (x, y, w, h) or None)]"""
    bg = Image.open(bg_path).convert('RGBA')
    if bg.size != (W, H):
        bg = bg.resize((W, H), Image.LANCZOS)
    for layer in layers:
        limg = layer[0]
        if isinstance(limg, str):
            limg = Image.open(limg).convert('RGBA')
        rect = layer[1] if len(layer) > 1 else None
        if rect is not None:
            x, y, w, h = rect
            limg = limg.resize((int(w), int(h)), Image.LANCZOS)
            bg.alpha_composite(limg, (int(x), int(y)))
        else:
            if limg.size != bg.size:
                limg = limg.resize(bg.size, Image.LANCZOS)
            bg.alpha_composite(limg)
    return bg.convert('RGB')


def draw_grid(im):
    im = im.convert('RGBA')
    ov = Image.new('RGBA', im.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    f = font(19)
    for i in range(0, 11):
        x = min(W - 1, int(W * i / 10))
        y = min(H - 1, int(H * i / 10))
        d.line([(x, 0), (x, H)], fill=(45, 30, 18, 105), width=2)
        d.line([(0, y), (W, y)], fill=(45, 30, 18, 105), width=2)
        txt = str(i * 10)
        # top labels
        tw = d.textlength(txt, font=f)
        tx = min(max(2, x - tw / 2), W - tw - 2)
        d.rectangle([tx - 3, 2, tx + tw + 3, 25], fill=(252, 246, 232, 225))
        d.text((tx, 3), txt, font=f, fill=(70, 45, 25, 255))
        # left labels
        ty = min(max(2, y - 11), H - 25)
        d.rectangle([2, ty - 1, 36, ty + 22], fill=(252, 246, 232, 225))
        d.text((6, ty), txt, font=f, fill=(70, 45, 25, 255))
    return Image.alpha_composite(im, ov).convert('RGB')


def cmd_preview(out_dir, here, machine_spec):
    prev = os.path.join(here, 'preview')
    os.makedirs(prev, exist_ok=True)
    room = os.path.join(out_dir, 'room-v5.jpg')
    post = os.path.join(out_dir, 'post-v5.jpg')
    room_fg = os.path.join(out_dir, 'room-v5-fg.png')
    post_fg = os.path.join(out_dir, 'post-v5-fg.png')
    machine = os.path.join(out_dir, 'capsule-machine.png')
    mx, my, mw = [float(v) for v in machine_spec.split(',')]
    mrect = (mx / 100 * W, my / 100 * H, mw / 100 * W, (mw / 100 * W) * 800 / 640)

    room_c = composite(room, [(room_fg, None)])
    post_c = composite(post, [(machine, mrect), (post_fg, None)])
    outs = []
    for name, im in (('room-composite.jpg', room_c), ('post-composite.jpg', post_c)):
        p = os.path.join(prev, name)
        im.save(p, 'JPEG', quality=88, optimize=True)
        outs.append(p)
    for name, im in (('coord-room-v5.jpg', room_c), ('coord-post-v5.jpg', post_c)):
        p = os.path.join(here, name)
        draw_grid(im).save(p, 'JPEG', quality=88, optimize=True)
        outs.append(p)
    print('preview -> ' + ', '.join(os.path.relpath(p, here) for p in outs))
    print('machine rect: x=%.1f%% y=%.1f%% w=%.1f%% h=%.1f%% (px %d,%d %dx%d)' % (
        mx, my, mw, mrect[3] / H * 100, mrect[0], mrect[1], mrect[2], mrect[3]))


def cmd_points(bg_path, out, spec, fg=None):
    layers = []
    if fg:
        layers.append((fg, None))
    im = composite(bg_path, layers).convert('RGBA')
    ov = Image.new('RGBA', im.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    f = font(20)
    for i, token in enumerate([t.strip() for t in spec.split(';') if t.strip()]):
        name, xy = token.split(':')
        x, y = [float(v) for v in xy.split(',')]
        px, py = int(x / 100 * W), int(y / 100 * H)
        d.ellipse([px - 14, py - 14, px + 14, py + 14], fill=(192, 65, 45, 230), outline=(255, 248, 232, 255), width=3)
        label = '%s (%g,%g)' % (name, x, y)
        tw = d.textlength(label, font=f)
        lx, ly = px + 18, py - 24
        if lx + tw + 10 > W:
            lx = px - 18 - tw - 10
        d.rectangle([lx - 4, ly - 3, lx + tw + 4, ly + 24], fill=(252, 246, 232, 235))
        d.text((lx, ly), label, font=f, fill=(70, 45, 25, 255))
    Image.alpha_composite(im, ov).convert('RGB').save(out, 'JPEG', quality=88, optimize=True)
    print('points -> ' + out)


def main(argv):
    if not argv:
        print(__doc__, file=sys.stderr)
        sys.exit(2)
    if argv[0] == 'preview':
        cmd_preview(argv[1], argv[2], argv[3] if len(argv) > 3 else '78.5,47,19.5')
    elif argv[0] == 'points':
        cmd_points(argv[1], argv[2], argv[3], argv[4] if len(argv) > 4 else None)
    elif argv[0] == 'grid':
        im = Image.open(argv[1])
        if im.size != (W, H):
            im = im.resize((W, H), Image.LANCZOS)
        draw_grid(im).save(argv[2], 'JPEG', quality=88, optimize=True)
        print('grid -> ' + argv[2])
    else:
        print('unknown mode: ' + argv[0], file=sys.stderr)
        sys.exit(2)


if __name__ == '__main__':
    main(sys.argv[1:])
