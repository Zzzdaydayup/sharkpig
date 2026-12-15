#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
design/travel-v5/qa-charms-b.py — V5 小物贴片 B 独立验收 + 拼图预览

独立于生图脚本，直接读 assets/travel/v5/charm-<id>.png 做硬验收：
  - 20 张齐全（SR 4：shell_radio/star_jar/ink/travel_pillow；R 16：stamp/paper_boat/keyring/badge/
    shell/button/feather/pebble/candy_wrap/dried_flower/ticket/map_scrap/bell/cap/clothespin/sticker）
  - 512×512、RGBA、四角 alpha=0、外圈 8px 全透明（不碰边）、透明区≥20%、半透明边存在
  - 20KB ≤ bytes ≤ 120KB、可见区残余品红=0、半透明边彩边（keyness>30）为 0、bbox 居中
输出：
  - design/travel-v5/charms-b-qa.json
  - design/travel-v5/charms-b-contact.png（奶油底拼图，便于总览）
  - design/travel-v5/charms-b-fringe-dark.png（深棕底拼图，检查透明边/粉边）
用法：python design/travel-v5/qa-charms-b.py
"""
import json
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
OUT = os.path.join(ROOT, 'assets', 'travel', 'v5')
QA_JSON = os.path.join(HERE, 'charms-b-qa.json')
SHEET = os.path.join(HERE, 'charms-b-contact.png')
SHEET_DARK = os.path.join(HERE, 'charms-b-fringe-dark.png')

SR = ['shell_radio', 'star_jar', 'ink', 'travel_pillow']
R = ['stamp', 'paper_boat', 'keyring', 'badge', 'shell', 'button', 'feather', 'pebble',
     'candy_wrap', 'dried_flower', 'ticket', 'map_scrap', 'bell', 'cap', 'clothespin', 'sticker']
ALL = SR + R
SIZE = 512
MIN_BYTES = 20 * 1024
MAX_BYTES = 120 * 1024  # 122880；实际目标校验用十进制 120000


def inspect(path):
    im = Image.open(path)
    arr = np.asarray(im)
    h, w = arr.shape[:2]
    rec = {'path': os.path.relpath(path, ROOT).replace('\\', '/'), 'w': w, 'h': h,
           'mode': im.mode, 'bytes': os.path.getsize(path)}
    if im.mode != 'RGBA':
        rec['ok'] = False
        rec['problems'] = ['not RGBA']
        return rec, None
    a = arr[..., 3].astype(np.int32)
    rgb = arr[..., :3].astype(np.int32)
    key = np.minimum(rgb[..., 0], rgb[..., 2]) - rgb[..., 1]
    yy, xx = np.where(a > 8)
    rec['alpha_pct'] = {
        'transparent': round(100.0 * float((a == 0).mean()), 1),
        'semi': round(100.0 * float(((a > 0) & (a < 255)).mean()), 1),
        'opaque': round(100.0 * float((a == 255).mean()), 1),
    }
    rec['corners'] = [int(a[0, 0]), int(a[0, -1]), int(a[-1, 0]), int(a[-1, -1])]
    rec['corner16_max'] = int(max(a[:16, :16].max(), a[:16, -16:].max(), a[-16:, :16].max(), a[-16:, -16:].max()))
    rec['border8_max'] = int(max(a[:8, :].max(), a[-8:, :].max(), a[:, :8].max(), a[:, -8:].max()))
    rec['magenta_left'] = int(((a > 64) & (key > 60)).sum())
    rec['fringe_semi'] = int(((a > 8) & (a < 245) & (key > 30)).sum())
    rec['fringe_all'] = int(((a > 8) & (key > 45)).sum())
    if len(xx):
        rec['bbox'] = [int(xx.min()), int(yy.min()), int(xx.max()) + 1, int(yy.max()) + 1]
        rec['margins'] = [int(xx.min()), int(yy.min()), int(SIZE - 1 - xx.max()), int(SIZE - 1 - yy.max())]
        rec['content_pct'] = [round(100.0 * (xx.max() - xx.min() + 1) / w, 1),
                              round(100.0 * (yy.max() - yy.min() + 1) / h, 1)]
        rec['center_offset'] = [round(float(xx.min() + xx.max() + 1) / 2 - w / 2, 1),
                                round(float(yy.min() + yy.max() + 1) / 2 - h / 2, 1)]
        vis = rgb[a > 128]
        rec['rgb_mean'] = [int(v) for v in vis.mean(axis=0)] if len(vis) else None
    rec['unique_rgb'] = int(len(np.unique(arr[a > 0][:, :3], axis=0))) if (a > 0).any() else 0
    probs = []
    if rec['w'] != SIZE or rec['h'] != SIZE:
        probs.append('size')
    if any(c != 0 for c in rec['corners']):
        probs.append('corners')
    if rec['corner16_max'] != 0:
        probs.append('corner16')
    if rec['border8_max'] != 0:
        probs.append('touches-border')
    if rec['alpha_pct']['transparent'] < 20:
        probs.append('too-little-transparent')
    if rec['alpha_pct']['semi'] < 0.5:
        probs.append('no-soft-edge')
    if rec['alpha_pct']['opaque'] < 12:
        probs.append('too-little-opaque')
    if not (MIN_BYTES <= rec['bytes'] <= 120000):
        probs.append('bytes')
    if rec['magenta_left'] != 0:
        probs.append('magenta-left')
    if rec['fringe_semi'] > 0:
        probs.append('pink-fringe-semi')
    if rec['fringe_all'] > 0:
        probs.append('pink-fringe-all')
    if 'bbox' not in rec:
        probs.append('empty')
    else:
        if min(rec['margins']) < 6:
            probs.append('margin-too-small')
        if max(abs(rec['center_offset'][0]), abs(rec['center_offset'][1])) > 8:
            probs.append('off-center')
        if rec['content_pct'][0] < 35 or rec['content_pct'][1] < 35:
            probs.append('content-too-small')
    rec['problems'] = probs
    rec['ok'] = len(probs) == 0
    return rec, im


def load_font(size, bold=False):
    cands = [
        'C:/Windows/Fonts/msyhbd.ttc' if bold else 'C:/Windows/Fonts/msyh.ttc',
        'C:/Windows/Fonts/simhei.ttf',
        'C:/Windows/Fonts/segoeui.ttf',
    ]
    for c in cands:
        if os.path.exists(c):
            try:
                return ImageFont.truetype(c, size)
            except Exception:
                pass
    return ImageFont.load_default()


def make_sheet(ims, bg, out, title, sub):
    cols, rows = 5, 4
    cell_w, cell_h = 268, 292
    pad_x, pad_y = 24, 24
    head_h = 84
    W = pad_x * 2 + cols * cell_w
    H = head_h + pad_y + rows * cell_h + pad_y
    sheet = Image.new('RGB', (W, H), bg)
    d = ImageDraw.Draw(sheet)
    f_title = load_font(28, bold=True)
    f_sub = load_font(15)
    f_name = load_font(17, bold=True)
    f_rar = load_font(13)
    fg = (68, 48, 33) if sum(bg) > 380 else (250, 238, 218)
    subfg = (122, 96, 72) if sum(bg) > 380 else (208, 188, 162)
    d.text((pad_x, 20), title, font=f_title, fill=fg)
    d.text((pad_x, 57), sub, font=f_sub, fill=subfg)
    for i, cid in enumerate(ALL):
        cx = pad_x + (i % cols) * cell_w
        cy = head_h + (i // cols) * cell_h
        im = ims[cid]
        # 预乘 alpha 缩放后与背景合成（避免透明边出现黑/白边）
        a = np.asarray(im).astype(np.float32)
        prem = np.clip(a[..., :3] * (a[..., 3:4] / 255.0), 0, 255).astype(np.uint8)
        rr = Image.fromarray(prem, 'RGB').resize((236, 236), Image.LANCZOS)
        aa = Image.fromarray(a[..., 3].astype(np.uint8), 'L').resize((236, 236), Image.LANCZOS)
        comp = np.asarray(rr).astype(np.float32) + np.asarray(bg, dtype=np.float32)[None, None, :] * (1.0 - np.asarray(aa).astype(np.float32)[..., None] / 255.0)
        tile = Image.fromarray(np.clip(comp, 0, 255).astype(np.uint8), 'RGB')
        # 细卡片底（比背景略亮/略暗）
        card = Image.new('RGB', (250, 250), tuple(int(c + (8 if sum(bg) > 380 else 14)) for c in bg))
        sheet.paste(card, (cx + 9, cy), None)
        sheet.paste(tile, (cx + 16, cy + 7))
        rarity = 'SR' if cid in SR else 'R'
        d.text((cx + 16, cy + 252), cid, font=f_name, fill=fg)
        d.text((cx + 16, cy + 272), rarity, font=f_rar, fill=subfg)
    sheet.save(out, 'PNG', optimize=True)
    return out


def main():
    rows = []
    ims = {}
    for cid in ALL:
        p = os.path.join(OUT, 'charm-' + cid + '.png')
        if not os.path.exists(p):
            rows.append({'id': cid, 'ok': False, 'problems': ['missing']})
            print('MISSING', cid)
            continue
        rec, im = inspect(p)
        rec['id'] = cid
        rec['rarity'] = 'SR' if cid in SR else 'R'
        rows.append(rec)
        ims[cid] = im
        flag = 'OK ' if rec['ok'] else 'BAD'
        print('%s %-13s %s %dKB alpha=%s%% semi=%s%% corners=%s margin=%s fringe=%s probs=%s' % (
            flag, cid, rec['mode'], round(rec['bytes'] / 1024, 1), rec['alpha_pct']['transparent'],
            rec['alpha_pct']['semi'], rec['corners'], rec.get('margins'), rec.get('fringe_semi'),
            ','.join(rec['problems']) or '-'))
    ok = all(r.get('ok') for r in rows) and len(rows) == 20 and len(ims) == 20
    total = sum(r['bytes'] for r in rows if 'bytes' in r)
    print('-' * 78)
    print('TOTAL %d/20 ok=%s total=%.1fKB (%.0f bytes) avg=%.1fKB' % (
        sum(1 for r in rows if r.get('ok')), ok, total / 1024, total, total / 1024 / max(1, len(rows))))
    if len(ims) == 20:
        make_sheet(ims, (246, 237, 220), SHEET,
                   '鲨猪的慢日子 · V5 小物贴片 B', '4 SR + 16 R · 512×512 RGBA 透明底 · charmbox / artifacts · 奶油底预览')
        make_sheet(ims, (58, 48, 39), SHEET_DARK,
                   'V5 小物贴片 B · 深底透明边检查', '深棕底预览：确认无白边/粉边、alpha 边缘干净、四角透明')
        print('sheet:', os.path.relpath(SHEET, ROOT), os.path.getsize(SHEET))
        print('sheet:', os.path.relpath(SHEET_DARK, ROOT), os.path.getsize(SHEET_DARK))
    with open(QA_JSON, 'w', encoding='utf-8') as f:
        json.dump({'ok': ok, 'count': len(rows), 'total_bytes': total, 'total_kb': round(total / 1024, 1),
                   'rows': rows}, f, ensure_ascii=False, indent=2)
    print('qa json:', os.path.relpath(QA_JSON, ROOT))
    if not ok:
        sys.exit(1)


if __name__ == '__main__':
    main()
