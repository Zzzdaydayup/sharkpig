#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Travel V7 城市新场景 contact sheet（供 read_image 真看验收）。

读取 gen-v7-city-scenes.mjs --contact 生成的 JSON（含顺序/名称/文件路径），
输出 4 张 5×5 拼图（25 城/张）+ 1 张 10×10 总览，暖奶油底 + 城名/场景标签。
"""
import argparse
import json
import os
import sys

from PIL import Image, ImageDraw, ImageFont

try:
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    sys.stderr.reconfigure(encoding='utf-8', errors='replace')
except Exception:  # noqa
    pass

HERE = os.path.dirname(os.path.abspath(__file__))


def load_font(size, bold=False):
    cands = [
        r'C:\Windows\Fonts\msyhbd.ttc' if bold else r'C:\Windows\Fonts\msyh.ttc',
        r'C:\Windows\Fonts\simhei.ttf',
        r'C:\Windows\Fonts\segoeui.ttf',
        r'C:\Windows\Fonts\arial.ttf',
    ]
    for fp in cands:
        if os.path.exists(fp):
            try:
                return ImageFont.truetype(fp, size)
            except Exception:  # noqa
                pass
    return ImageFont.load_default()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--json', required=True)
    ap.add_argument('--out-prefix', required=True)
    ap.add_argument('--cols', type=int, default=5)
    ap.add_argument('--rows', type=int, default=5)
    ap.add_argument('--cell', type=int, default=340)
    ap.add_argument('--title', default='Travel V7 · 100 城「随手拍 / 另一面」新场景')
    ap.add_argument('--only-sheets', default='')
    args = ap.parse_args()

    with open(args.json, 'r', encoding='utf-8') as f:
        data = json.load(f)
    items = data['items']
    cols, rows, cell = args.cols, args.rows, args.cell
    gap = 14
    img_h = round(cell * 3 / 4)
    label_h = 46
    header_h = 64
    per = cols * rows
    n_sheets = (len(items) + per - 1) // per
    bg = (246, 240, 229)
    ink = (58, 46, 36)
    sub = (128, 110, 92)
    red = (168, 66, 48)

    f_title = load_font(30, bold=True)
    f_sub = load_font(15)
    f_id = load_font(17, bold=True)
    f_mood = load_font(13)

    def draw_sheet(chunk, idx, c, r, title, filename, small=False):
        W = cols * (cell + gap) + gap
        H = header_h + rows * (img_h + label_h + gap) + gap
        sheet = Image.new('RGB', (W, H), bg)
        d = ImageDraw.Draw(sheet)
        d.text((gap + 2, 14), title, fill=ink, font=f_title if not small else load_font(22, True))
        d.text((gap + 2, 42 if not small else 38), f'共 {len(items)} 城 · 每城 1 张 1024×768 满幅水彩 · 暖色绘本风 · 无文字/无边框', fill=sub, font=f_sub)
        for i, it in enumerate(chunk):
            cx = gap + (i % cols) * (cell + gap)
            cy = header_h + (i // cols) * (img_h + label_h + gap)
            d.rounded_rectangle((cx, cy, cx + cell, cy + img_h), radius=8, fill=(255, 253, 248))
            p = it['path']
            if os.path.exists(p):
                try:
                    im = Image.open(p).convert('RGB')
                    im = im.resize((cell, img_h), Image.LANCZOS)
                    sheet.paste(im, (cx, cy))
                except Exception as e:  # noqa
                    d.rectangle((cx, cy, cx + cell, cy + img_h), fill=(230, 210, 200))
                    d.text((cx + 12, cy + img_h // 2), 'READ ERROR ' + str(e)[:24], fill=red, font=f_mood)
            else:
                d.rectangle((cx, cy, cx + cell, cy + img_h), fill=(230, 210, 200))
                d.text((cx + 12, cy + img_h // 2), 'MISSING', fill=red, font=f_id)
            num = (idx * per + i + 1)
            d.text((cx + 2, cy + img_h + 5), f'{num:03d}  {it["id"]} · {it["name"]}', fill=ink, font=f_id)
            d.text((cx + 2, cy + img_h + 26), it.get('mood', '') + (' · ' + it.get('compLabel', '') if it.get('compLabel') else '') + (f'   {it.get("kb", "")}' if it.get('kb') else ''), fill=sub, font=f_mood)
        sheet.save(filename, 'JPEG', quality=88, optimize=True, progressive=True)
        print(f'  ✓ {filename}  {W}x{H}  {os.path.getsize(filename)/1024:.0f}KB')

    out_files = []
    for s in range(n_sheets):
        chunk = items[s * per:(s + 1) * per]
        fn = f'{args.out_prefix}-{s + 1}.jpg'
        draw_sheet(chunk, s, cols, rows, f'{args.title}（{s * per + 1:03d}–{min((s + 1) * per, len(items)):03d}）', fn)
        out_files.append(fn)

    # 10×10 overview (1 image, small cells)
    ov_cell = 150
    ov_gap = 8
    ov_img_h = round(ov_cell * 3 / 4)
    ov_label_h = 20
    ov_cols, ov_rows = 10, 10
    W = ov_cols * (ov_cell + ov_gap) + ov_gap
    H = 70 + ov_rows * (ov_img_h + ov_label_h + ov_gap) + ov_gap
    ov = Image.new('RGB', (W, H), bg)
    d = ImageDraw.Draw(ov)
    d.text((ov_gap + 4, 12), 'Travel V7 · 100 城新场景总览（10×10）', fill=ink, font=load_font(24, True))
    d.text((ov_gap + 4, 43), '每格 = 一城 1 张新场景 1024×768 · 详见 v7-contact-scenes-1..4.jpg', fill=sub, font=load_font(13))
    f_small = load_font(12)
    for i, it in enumerate(items[:100]):
        cx = ov_gap + (i % ov_cols) * (ov_cell + ov_gap)
        cy = 70 + (i // ov_cols) * (ov_img_h + ov_label_h + ov_gap)
        p = it['path']
        if os.path.exists(p):
            try:
                im = Image.open(p).convert('RGB').resize((ov_cell, ov_img_h), Image.LANCZOS)
                ov.paste(im, (cx, cy))
            except Exception:  # noqa
                d.rectangle((cx, cy, cx + ov_cell, cy + ov_img_h), fill=(230, 210, 200))
        else:
            d.rectangle((cx, cy, cx + ov_cell, cy + ov_img_h), fill=(230, 210, 200))
        d.text((cx + 2, cy + ov_img_h + 3), it['id'], fill=ink, font=f_small)
    fn = f'{args.out_prefix}-all.jpg'
    ov.save(fn, 'JPEG', quality=86, optimize=True, progressive=True)
    print(f'  ✓ {fn}  {W}x{H}  {os.path.getsize(fn)/1024:.0f}KB')
    out_files.append(fn)


if __name__ == '__main__':
    main()
