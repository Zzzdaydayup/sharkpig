#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Travel V7 三叶草小铺商品主视觉独立验收 + 联系表。
读 v7-shop-list.json（gen-v7-shop-art.mjs 生成），写 v7-shop-qa.json + v7-shop-contact.jpg。
硬性：PNG、640×640、RGB/RGBA 全不透明、四角为暖奶油浅色、非空白、100KB–1500KB。
"""
import argparse
import json
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont

try:
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    sys.stderr.reconfigure(encoding='utf-8', errors='replace')
except Exception:  # noqa
    pass

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
SIZE = 640
MIN_BYTES = 100 * 1024
MAX_BYTES = 1500 * 1024


def font(size, bold=False):
    for name in (('msyhbd.ttc', 'msyh.ttc', 'simhei.ttf') if bold else ('msyh.ttc', 'simhei.ttf', 'segoeui.ttf')):
        try:
            return ImageFont.truetype(name, size)
        except Exception:  # noqa
            pass
    return ImageFont.load_default()


def check_one(e):
    p = e['path']
    row = {'id': e['id'], 'name': e['name'], 'price': e.get('price', 0), 'desc': e.get('desc', ''),
           'palette': e.get('palette', ''), 'path': os.path.relpath(p, ROOT).replace('\\', '/')}
    probs = []
    if not os.path.exists(p):
        row['ok'] = False; row['problems'] = ['缺失']; return row
    raw = open(p, 'rb').read()
    row['bytes'] = len(raw); row['kb'] = round(len(raw) / 1024.0, 1)
    row['png_magic'] = raw[:8] == b'\x89PNG\r\n\x1a\n'
    if not row['png_magic']:
        probs.append('不是 PNG')
    try:
        im = Image.open(p)
        row['mode'] = im.mode; row['w'], row['h'] = im.size
        arr = np.asarray(im.convert('RGBA')).astype(np.float32)
    except Exception as ex:  # noqa
        row['ok'] = False; row['problems'] = ['无法读取: %s' % ex]; return row
    a = arr[..., 3]
    row['alpha_min'] = int(a.min()); row['alpha_mean'] = round(float(a.mean()), 1)
    rgb = arr[..., :3] / 255.0
    k = 16
    corners = np.concatenate([rgb[:k, :k].reshape(-1, 3), rgb[:k, -k:].reshape(-1, 3), rgb[-k:, :k].reshape(-1, 3), rgb[-k:, -k:].reshape(-1, 3)])
    cm = corners.mean(axis=0) * 255
    row['corner_rgb'] = [round(float(v)) for v in cm]
    row['corner_std'] = round(float(corners.std(axis=0).mean() * 255), 1)
    lum = 0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]
    row['L'] = round(float(lum.mean() * 255), 1)
    row['Lstd'] = round(float(lum.std() * 255), 1)
    mx = rgb.max(axis=2); mn = rgb.min(axis=2)
    row['sat'] = round(float(np.where(mx > 1e-6, (mx - mn) / np.maximum(mx, 1e-6), 0).mean()), 3)
    if row['mode'] not in ('RGB', 'RGBA'):
        probs.append('mode=%s' % row['mode'])
    if (row['w'], row['h']) != (SIZE, SIZE):
        probs.append('尺寸 %sx%s ≠ 640x640' % (row['w'], row['h']))
    if row['alpha_min'] < 250:
        probs.append('存在透明像素 alpha_min=%d（商品图为奶油纸底不透明 PNG）' % row['alpha_min'])
    if cm.mean() < 205:
        probs.append('四角偏暗/不是奶油纸底 mean=%.0f' % cm.mean())
    if not (cm[0] >= cm[2] - 5):
        probs.append('四角不偏暖 R=%.0f B=%.0f' % (cm[0], cm[2]))
    if row['corner_std'] > 30:
        probs.append('四角不均匀 std=%.1f' % row['corner_std'])
    if row['Lstd'] < 12:
        probs.append('画面近乎空白 Lstd=%.1f' % row['Lstd'])
    if not (MIN_BYTES <= len(raw) <= MAX_BYTES):
        probs.append('体积 %.1fKB 不在 100–1500KB' % row['kb'])
    row['problems'] = probs
    row['ok'] = not probs
    return row


def make_contact(rows, out_path):
    cols, cw, ch = 3, 420, 420
    pad = 22
    top = 92
    lab = 86
    rn = (len(rows) + cols - 1) // cols
    W = cols * cw + (cols + 1) * pad
    H = top + rn * (ch + lab) + pad
    bg = (248, 243, 233); ink = (58, 46, 36); sub = (128, 110, 92)
    sheet = Image.new('RGB', (W, H), bg)
    d = ImageDraw.Draw(sheet)
    d.text((pad, 16), '三叶草小铺 · Travel V7 商品主视觉（5 件 · 640×640 奶油纸底 PNG）', fill=ink, font=font(28, True))
    d.text((pad, 56), '饭团便当 / 丰盛便当 / 小相机 / 小提灯 / 四叶护身符 · 物件大特写居中 · 无文字 / 无价签 / 无边框 / 无角色', fill=sub, font=font(15))
    for i, r in enumerate(rows):
        cx = pad + (i % cols) * (cw + pad)
        cy = top + (i // cols) * (ch + lab)
        p = os.path.join(ROOT, r['path'])
        if os.path.exists(p):
            im = Image.open(p).convert('RGB').resize((cw, ch), Image.LANCZOS)
            sheet.paste(im, (cx, cy))
        else:
            d.rectangle((cx, cy, cx + cw, cy + ch), fill=(230, 215, 196))
            d.text((cx + 20, cy + 180), 'MISSING', fill=(170, 60, 40), font=font(22, True))
        d.text((cx + 2, cy + ch + 8), f"shop-{r['id']}.png  ·  {r['name']}  ·  {r['price']} 三叶草", fill=ink, font=font(17, True))
        d.text((cx + 2, cy + ch + 34), r['desc'], fill=sub, font=font(13))
        d.text((cx + 2, cy + ch + 56), f"{r.get('w','?')}×{r.get('h','?')} · {r.get('kb','?')}KB · {r.get('mode','?')} · 角 {r.get('corner_rgb','?')}", fill=sub, font=font(12))
    sheet.save(out_path, 'JPEG', quality=91, optimize=True, progressive=True)
    print('  contact:', out_path, '%dx%d' % (W, H), '%.0fKB' % (os.path.getsize(out_path) / 1024))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--list', default=os.path.join(HERE, 'v7-shop-list.json'))
    ap.add_argument('--out-json', default=os.path.join(HERE, 'v7-shop-qa.json'))
    ap.add_argument('--contact', action='store_true')
    args = ap.parse_args()
    with open(args.list, 'r', encoding='utf-8') as f:
        entries = json.load(f)
    rows = [check_one(e) for e in entries]
    summary = {'total': len(rows), 'ok': sum(1 for r in rows if r.get('ok')),
               'failed': [r['id'] for r in rows if not r.get('ok')],
               'kb_total': round(sum(r.get('bytes', 0) for r in rows) / 1024)}
    for r in rows:
        print('%s shop-%-12s %sx%s %6.1fKB %s L=%s corner=%s %s' % (
            'OK ' if r.get('ok') else 'BAD', r['id'], r.get('w', '?'), r.get('h', '?'), r.get('kb', 0),
            r.get('mode', '?'), r.get('L', '?'), r.get('corner_rgb', '?'),
            '; '.join(r.get('problems', []))))
    print('SUMMARY', json.dumps(summary, ensure_ascii=False))
    with open(args.out_json, 'w', encoding='utf-8') as f:
        json.dump({'summary': summary, 'rows': rows}, f, ensure_ascii=False, indent=2)
    if args.contact:
        make_contact(rows, os.path.join(HERE, 'v7-shop-contact.jpg'))
    sys.exit(0 if not summary['failed'] else 1)


if __name__ == '__main__':
    main()
