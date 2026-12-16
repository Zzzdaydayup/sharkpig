#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""生成复审用的「旧主卡 vs 新场景」并排跨页图 + 8 张新样张总览。"""
import os
import sys
from PIL import Image, ImageDraw, ImageFont

try:
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
except Exception:  # noqa
    pass

ROOT = r'D:\pet\dsh-pet-games'
V5 = os.path.join(ROOT, 'assets', 'travel', 'v5')
V7 = os.path.join(ROOT, 'assets', 'travel', 'v7')
OUT = os.path.join(ROOT, 'design', 'travel-v5')


def font(size, bold=False):
    for name in (('msyhbd.ttc', 'msyh.ttc', 'simhei.ttf') if bold else ('msyh.ttc', 'simhei.ttf', 'segoeui.ttf')):
        try:
            return ImageFont.truetype(name, size)
        except Exception:  # noqa
            pass
    return ImageFont.load_default()


BG = (244, 237, 224)
INK = (60, 46, 35)
SUB = (130, 110, 92)
RED = (160, 64, 46)


def make_pair_sheet():
    ids = ['chengdu', 'lisbon', 'paris', 'kyoto']
    names = {'chengdu': '成都 · 青城山雨后茶棚', 'lisbon': '里斯本 · 阿尔法玛黄昏',
             'paris': '巴黎 · 蒙马特清晨坡道', 'kyoto': '京都 · 岚山雨后竹林'}
    cw, ch = 500, 375
    pad = 22
    top = 92
    row_h = ch + 52
    W = pad * 2 + cw * 2 + 26
    H = top + row_h * len(ids) + 14
    sheet = Image.new('RGB', (W, H), BG)
    d = ImageDraw.Draw(sheet)
    d.text((pad, 16), 'Travel V7 复审 · 同城旧 24 主卡（左） vs 新 100 城第二场景（右）', fill=INK, font=font(26, True))
    d.text((pad, 52), '旧 24 不重做；新图统一印刷 grade（略降饱和 / 提亮柔化 / 轻暖纸调 / 细纸纹），满幅 1024×768，无猪·无人物·无文字·无宗教/政治符号。', fill=SUB, font=font(14))
    d.text((pad, 72), '左：assets/travel/v5/postcard-<id>.jpg（带纸白边，保持原样）   右：assets/travel/v7/photo-<id>.jpg（满幅印刷 grade）', fill=SUB, font=font(12))
    for i, cid in enumerate(ids):
        y = top + i * row_h
        old = Image.open(os.path.join(V5, f'postcard-{cid}.jpg')).convert('RGB').resize((cw, ch), Image.LANCZOS)
        new = Image.open(os.path.join(V7, f'photo-{cid}.jpg')).convert('RGB').resize((cw, ch), Image.LANCZOS)
        sheet.paste(old, (pad, y))
        sheet.paste(new, (pad + cw + 26, y))
        d.text((pad + 2, y + ch + 6), f'旧主卡 postcard-{cid}.jpg  ·  {names[cid]}', fill=SUB, font=font(14))
        d.text((pad + cw + 28, y + ch + 6), f'新场景 photo-{cid}.jpg  ·  1024×768 满幅 · 印刷 grade', fill=INK, font=font(14, True))
        d.rectangle((pad - 1, y - 1, pad + cw, y + ch), outline=(214, 200, 180), width=1)
        d.rectangle((pad + cw + 25, y - 1, pad + cw + 26 + cw, y + ch), outline=(214, 200, 180), width=1)
    out = os.path.join(OUT, 'v7-review-old-new.jpg')
    sheet.save(out, 'JPEG', quality=90, optimize=True, progressive=True)
    print('wrote', out, sheet.size, round(os.path.getsize(out) / 1024), 'KB')


def make_sample_sheet():
    ids = ['chengdu', 'lisbon', 'jaipur', 'paris', 'kyoto', 'xian', 'helsinki', 'sydney']
    labels = {
        'chengdu': '成都 · 青城山雨后竹林茶棚（S，回炉）',
        'lisbon': '里斯本 · 阿尔法玛黄昏（S，回炉·无教堂）',
        'jaipur': '斋浦尔 · 清晨花市茶摊（S，回炉·无人物）',
        'paris': '巴黎 · 蒙马特清晨坡道（S，无宗教建筑）',
        'kyoto': '京都 · 岚山雨后竹林（S，回炉·无寺）',
        'xian': '西安 · 洒金桥早市（非 S 标准城，回炉）',
        'helsinki': '赫尔辛基 · 雪岸木屋（雪地，T4，回炉）',
        'sydney': '悉尼 · 邦迪海滩清晨（海滨，T4，回炉）',
    }
    cw, ch = 600, 450
    pad = 20
    top = 78
    cols = 2
    rows = 4
    lab = 34
    W = pad * 3 + cw * cols + 10
    H = top + (ch + lab) * rows + pad
    sheet = Image.new('RGB', (W, H), BG)
    d = ImageDraw.Draw(sheet)
    d.text((pad, 14), 'Travel V7 复审样张（第二批 8 张）· 纯场景 / 无猪 / 无人物 / 无文字 / 无宗教政治符号', fill=INK, font=font(25, True))
    d.text((pad, 48), '全部 1024×768 满幅（自动裁掉 Seedream 纸边）· 统一印刷 grade · 覆盖 S 城 / 非 S 标准城 / 雪地 / 海滨 / 前寺庙类高风险城', fill=SUB, font=font(14))
    for i, cid in enumerate(ids):
        cx = pad + (i % cols) * (cw + 10)
        cy = top + (i // cols) * (ch + lab)
        im = Image.open(os.path.join(V7, f'photo-{cid}.jpg')).convert('RGB').resize((cw, ch), Image.LANCZOS)
        sheet.paste(im, (cx, cy))
        d.text((cx + 2, cy + ch + 6), f'photo-{cid}.jpg  ·  {labels[cid]}', fill=INK, font=font(14, True))
    out = os.path.join(OUT, 'v7-review-samples.jpg')
    sheet.save(out, 'JPEG', quality=90, optimize=True, progressive=True)
    print('wrote', out, sheet.size, round(os.path.getsize(out) / 1024), 'KB')


if __name__ == '__main__':
    make_pair_sheet()
    make_sample_sheet()
