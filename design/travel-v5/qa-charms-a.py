#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""
design/travel-v5/qa-charms-a.py —— V5 小生灵 A 组 20 张 PNG 的独立验收 + 预览拼图

只读 assets/travel/v5/charm-<id>.png（A 组 20 个 id），输出：
  - design/travel-v5/charms-a-qa.json     逐张/汇总 QA 数据
  - design/travel-v5/preview-charms-a-cream.png   5×4 拼图（暖奶油底 + 标签，看实际观感）
  - design/travel-v5/preview-charms-a-dark.png    5×4 拼图（深棕/棋盘格底，看透明边缘/色边）
  - design/travel-v5/preview-charms-a-small.png   小尺寸（96px/128px）观感检查

检查：文件存在、PNG 魔数、RGBA、512×512、四角 alpha=0、alpha 分布（真透明/半透明/不透明）、
可见区残留品红、α=0 像素 RGB 为 0、主体 bbox 留边与居中、主体大小、文件 30–150KB、
可见区粉边（keyness>30）、内部透明洞（是否是抠图误伤）。
"""
import json
import os
import sys
from collections import deque

try:
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
except Exception:  # noqa: BLE001
    pass

import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
OUT_DIR = os.path.join(ROOT, 'assets', 'travel', 'v5')

SSR = ['cloud', 'moon_cat', 'crane', 'sun_lamp', 'dew', 'star_snail', 'chime_ray', 'tea_time']
SR = ['snore_pot', 'salt', 'postmark', 'snowball', 'music_box', 'cactus', 'candle',
      'magnifier', 'compass', 'pudding', 'wind_chime', 'knit_spider']
NAMES = {
    'cloud': '糖霜云', 'moon_cat': '月光猫', 'crane': '纸鹤邮差', 'sun_lamp': '小太阳灯',
    'dew': '露水精灵', 'star_snail': '星屑蜗牛', 'chime_ray': '风铃鳐', 'tea_time': '时间茶壶',
    'snore_pot': '打鼾茶壶', 'salt': '海盐瓶', 'postmark': '邮戳印章', 'snowball': '雪球',
    'music_box': '音乐盒', 'cactus': '小盆栽', 'candle': '烛台', 'magnifier': '放大镜',
    'compass': '小罗盘', 'pudding': '布丁', 'wind_chime': '风铃', 'knit_spider': '织毛线的小蜘蛛',
}
IDS = SSR + SR
SIZE = 512
MIN_BYTES = 30 * 1024
MAX_BYTES = 150 * 1024


def interior_holes(alpha):
    """返回 (洞像素总数, 最大洞像素数)：alpha<16 且不连通图像边界的区域。"""
    h, w = alpha.shape
    trans = alpha < 16
    seen = np.zeros((h, w), dtype=bool)
    dq = deque()
    for x in range(w):
        if trans[0, x] and not seen[0, x]:
            seen[0, x] = True; dq.append((0, x))
        if trans[h - 1, x] and not seen[h - 1, x]:
            seen[h - 1, x] = True; dq.append((h - 1, x))
    for y in range(h):
        if trans[y, 0] and not seen[y, 0]:
            seen[y, 0] = True; dq.append((y, 0))
        if trans[y, w - 1] and not seen[y, w - 1]:
            seen[y, w - 1] = True; dq.append((y, w - 1))
    while dq:
        y, x = dq.popleft()
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            ny, nx = y + dy, x + dx
            if 0 <= ny < h and 0 <= nx < w and trans[ny, nx] and not seen[ny, nx]:
                seen[ny, nx] = True
                dq.append((ny, nx))
    holes = trans & ~seen
    total = int(holes.sum())
    largest = 0
    visited = np.zeros((h, w), dtype=bool)
    ys, xs = np.where(holes)
    for y0, x0 in zip(ys.tolist(), xs.tolist()):
        if visited[y0, x0]:
            continue
        stack = [(y0, x0)]
        visited[y0, x0] = True
        cnt = 0
        while stack:
            y, x = stack.pop()
            cnt += 1
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                ny, nx = y + dy, x + dx
                if 0 <= ny < h and 0 <= nx < w and holes[ny, nx] and not visited[ny, nx]:
                    visited[ny, nx] = True
                    stack.append((ny, nx))
        largest = max(largest, cnt)
    return total, largest


def check_one(cid, rarity):
    p = os.path.join(OUT_DIR, 'charm-%s.png' % cid)
    row = {'id': cid, 'rarity': rarity, 'name': NAMES[cid], 'path': os.path.relpath(p, ROOT).replace('\\', '/')}
    problems = []
    warnings = []
    if not os.path.exists(p):
        row['ok'] = False
        row['problems'] = ['文件缺失']
        return row
    raw = open(p, 'rb').read()
    row['bytes'] = len(raw)
    row['kb'] = round(len(raw) / 1024.0, 1)
    row['png_magic'] = raw[:8] == b'\x89PNG\r\n\x1a\n'
    if not row['png_magic']:
        problems.append('不是 PNG')
    try:
        im = Image.open(p)
        row['mode'] = im.mode
        row['w'], row['h'] = im.size
        arr = np.asarray(im.convert('RGBA')).astype(np.int32)
    except Exception as e:  # noqa: BLE001
        row['ok'] = False
        row['problems'] = ['无法读取: %s' % e]
        return row
    a = arr[..., 3]
    rgb = arr[..., :3]
    keyness = np.minimum(rgb[..., 0], rgb[..., 2]) - rgb[..., 1]
    total = a.size
    row['alpha'] = {
        'transparent_pct': round(100.0 * float((a == 0).sum()) / total, 1),
        'semi_pct': round(100.0 * float(((a > 0) & (a < 255)).sum()) / total, 1),
        'opaque_pct': round(100.0 * float((a == 255).sum()) / total, 1),
        'levels': int(len(np.unique(a))),
    }
    row['corners'] = [int(a[0, 0]), int(a[0, -1]), int(a[-1, 0]), int(a[-1, -1])]
    row['magenta_left_alpha64'] = int(((a > 64) & (keyness > 60)).sum())
    row['pink_fringe_alpha16'] = int(((a > 16) & (keyness > 30)).sum())
    # zopfli 会在 alpha=0 的像素下填充隐藏 RGB（不可见；PNG 规范允许），仅记录不判失败
    row['hidden_rgb_nonzero'] = int(((a == 0) & (rgb.max(axis=2) > 0)).sum())
    row['hidden_magenta_px'] = int(((a == 0) & (keyness > 60)).sum())
    # 边界亮度（alpha>=250 且紧邻 alpha<64 的像素）：用于发现 RAW 自带的白色贴纸描边
    op = a >= 250
    bd = op & (
        np.pad(a[1:, :] < 64, ((0, 1), (0, 0))) | np.pad(a[:-1, :] < 64, ((1, 0), (0, 0)))
        | np.pad(a[:, 1:] < 64, ((0, 0), (0, 1))) | np.pad(a[:, :-1] < 64, ((0, 0), (1, 0)))
    )
    if bd.any():
        lum = rgb[..., 0] * 0.299 + rgb[..., 1] * 0.587 + rgb[..., 2] * 0.114
        row['edge_lum'] = round(float(lum[bd].mean()), 1)
    else:
        row['edge_lum'] = None
    yy, xx = np.where(a > 8)
    if len(xx):
        x0, x1, y0, y1 = int(xx.min()), int(xx.max()) + 1, int(yy.min()), int(yy.max()) + 1
        row['bbox'] = [x0, y0, x1, y1]
        row['content_pct'] = {
            'w': round(100.0 * (x1 - x0) / SIZE, 1),
            'h': round(100.0 * (y1 - y0) / SIZE, 1),
        }
        row['margins_px'] = [x0, y0, SIZE - x1, SIZE - y1]
        row['center_offset_px'] = [round((x0 + x1) / 2 - SIZE / 2, 1), round((y0 + y1) / 2 - SIZE / 2, 1)]
        holes_total, holes_largest = interior_holes(a)
        row['interior_holes'] = {'total_px': holes_total, 'largest_px': holes_largest,
                                 'pct_of_bbox': round(100.0 * holes_total / float((x1 - x0) * (y1 - y0)), 2)}
    else:
        problems.append('无主体像素')
    # ---- 硬性验收 ----
    if not row['png_magic']:
        pass
    if row['mode'] != 'RGBA':
        problems.append('mode=%s 不是 RGBA' % row['mode'])
    if (row['w'], row['h']) != (SIZE, SIZE):
        problems.append('尺寸 %sx%s ≠ 512x512' % (row['w'], row['h']))
    if any(row['corners']):
        problems.append('四角 alpha 非 0: %s' % row['corners'])
    if row['alpha']['transparent_pct'] < 18:
        problems.append('透明区域过少 %.1f%%' % row['alpha']['transparent_pct'])
    if row['alpha']['semi_pct'] < 0.5:
        problems.append('半透明边缘过少 %.1f%%' % row['alpha']['semi_pct'])
    if row['alpha']['opaque_pct'] < 5:
        problems.append('不透明主体过少 %.1f%%' % row['alpha']['opaque_pct'])
    if row['magenta_left_alpha64'] > 20:
        problems.append('可见区残留品红 %d' % row['magenta_left_alpha64'])
    if not (MIN_BYTES <= row['bytes'] <= MAX_BYTES):
        problems.append('体积 %.1fKB 不在 30–150KB' % row['kb'])
    if 'bbox' in row:
        if min(row['margins_px']) < 8:
            problems.append('主体贴边 margins=%s' % row['margins_px'])
        if max(row['content_pct']['w'], row['content_pct']['h']) < 58:
            problems.append('主体偏小 %sx%s%%' % (row['content_pct']['w'], row['content_pct']['h']))
        if abs(row['center_offset_px'][0]) > SIZE * 0.06 or abs(row['center_offset_px'][1]) > SIZE * 0.06:
            problems.append('主体不居中 offset=%s' % row['center_offset_px'])
        if row['interior_holes']['pct_of_bbox'] > 4.0:
            warnings.append('内部透明洞占 bbox %.1f%%（确认不是抠图误伤）' % row['interior_holes']['pct_of_bbox'])
    if row['pink_fringe_alpha16'] > 50:
        warnings.append('半透明边缘粉边像素 %d' % row['pink_fringe_alpha16'])
    if row.get('edge_lum') is not None and row['edge_lum'] > 200:
        warnings.append('边界平均亮度 %.0f（疑似 RAW 自带的白色贴纸边）' % row['edge_lum'])
    row['problems'] = problems
    row['warnings'] = warnings
    row['ok'] = not problems
    return row


def font(size):
    for name in ('msyh.ttc', 'msjh.ttc', 'simhei.ttf', 'segoeui.ttf', 'arial.ttf'):
        try:
            return ImageFont.truetype(name, size)
        except Exception:  # noqa: BLE001
            continue
    return ImageFont.load_default()


def make_sheet(rows, out_path, mode='cream', cell=280, img_size=256, cols=5):
    n = len(rows)
    rows_n = (n + cols - 1) // cols
    top = 46
    W = cols * cell
    H = top + rows_n * (cell + 26)
    if mode == 'cream':
        bg = (247, 238, 221)
        label = (92, 63, 41)
        card = (252, 246, 234)
    else:
        bg = (46, 39, 35)
        label = (240, 228, 208)
        card = (58, 49, 43)
    sheet = Image.new('RGB', (W, H), bg)
    d = ImageDraw.Draw(sheet)
    f_title = font(18)
    f = font(13)
    d.text((14, 12), 'V5 charms A — %d charms · %s' % (n, 'cream background' if mode == 'cream' else 'dark background (edge check)'), fill=label, font=f_title)
    for i, r in enumerate(rows):
        cx = (i % cols) * cell
        cy = top + (i // cols) * (cell + 26)
        if mode == 'dark':
            # 深浅棋盘，便于看 alpha 边缘
            for by in range(0, cell, 28):
                for bx in range(0, cell, 28):
                    col = (72, 62, 54) if ((bx // 28 + by // 28) % 2 == 0) else (58, 49, 43)
                    d.rectangle([cx + bx, cy + by, cx + bx + 27, cy + by + 27], fill=col)
        else:
            d.rectangle([cx + 6, cy + 4, cx + cell - 6, cy + cell + 20], fill=card)
        p = os.path.join(ROOT, r['path'])
        try:
            im = Image.open(p).convert('RGBA').resize((img_size, img_size), Image.LANCZOS)
            x = cx + (cell - img_size) // 2
            y = cy + 6
            sheet.paste(im, (x, y), im)
        except Exception:  # noqa: BLE001
            d.text((cx + 20, cy + 100), 'MISSING', fill=(200, 40, 40), font=f)
        tag = '%s  %s' % (r['id'], r['rarity'])
        name = r.get('name', '')
        try:
            name.encode('gbk')
        except Exception:  # noqa: BLE001
            name = ''
        d.text((cx + 12, cy + cell + 2), tag + (' · ' + name if name else ''), fill=label, font=f)
    sheet.save(out_path, 'PNG', optimize=True)
    return out_path


def make_small_sheet(rows, out_path, bg=(247, 238, 221), sizes=(96, 144), cell=270):
    cols = 7
    n = len(rows)
    rows_n = (n + cols - 1) // cols
    W = cols * cell
    row_h = 214
    H = 40 + rows_n * row_h
    sheet = Image.new('RGB', (W, H), bg)
    d = ImageDraw.Draw(sheet)
    f = font(12)
    d.text((12, 10), 'V5 charms A — in-room sizes (96px / 144px)', fill=(92, 63, 41), font=font(16))
    for i, r in enumerate(rows):
        cx = (i % cols) * cell
        cy = 40 + (i // cols) * row_h
        p = os.path.join(ROOT, r['path'])
        if not os.path.exists(p):
            continue
        im = Image.open(p).convert('RGBA')
        x1 = cx + 14
        y1 = cy + 78
        im1 = im.resize((sizes[0], sizes[0]), Image.LANCZOS)
        sheet.paste(im1, (x1, y1), im1)
        x2 = cx + 14 + sizes[0] + 12
        im2 = im.resize((sizes[1], sizes[1]), Image.LANCZOS)
        sheet.paste(im2, (x2, cy + 18), im2)
        d.text((cx + 14, cy + 188), r['id'], fill=(92, 63, 41), font=f)
    sheet.save(out_path, 'PNG', optimize=True)
    return out_path


def main():
    rows = [check_one(cid, 'SSR' if cid in SSR else 'SR') for cid in IDS]
    total_bytes = sum(r.get('bytes', 0) for r in rows)
    ok_n = sum(1 for r in rows if r.get('ok'))
    out = {
        'generatedAt': __import__('datetime').datetime.now().astimezone().isoformat(timespec='seconds'),
        'target': {'size': SIZE, 'mode': 'RGBA', 'bytes': [MIN_BYTES, MAX_BYTES], 'transparent_pct_min': 18},
        'summary': {'total': len(rows), 'ok': ok_n, 'failed': len(rows) - ok_n,
                    'ssr': len(SSR), 'sr': len(SR), 'total_bytes': total_bytes,
                    'total_kb': round(total_bytes / 1024.0, 1),
                    'min_kb': min((r.get('kb', 0) for r in rows), default=0),
                    'max_kb': max((r.get('kb', 0) for r in rows), default=0)},
        'rows': rows,
    }
    qa_path = os.path.join(HERE, 'charms-a-qa.json')
    with open(qa_path, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, indent=2)
    print('%-15s %-3s %5s %7s %6s %5s %5s %5s %6s %5s %5s %6s  %s' % (
        'id', 'rar', 'mode', 'KB', 'trans%', 'semi%', 'opaq%', 'marg', 'magent', 'fring', 'hole', 'edgLum', 'status'))
    for r in rows:
        if 'bytes' not in r:
            print('%-15s MISSING' % r['id'])
            continue
        a = r['alpha']
        print('%-15s %-3s %5s %6.1f %6.1f %5.1f %5.1f %5d %6d %5d %5d %6s  %s%s' % (
            r['id'], r['rarity'], r['mode'], r['kb'], a['transparent_pct'], a['semi_pct'], a['opaque_pct'],
            min(r.get('margins_px', [-1])), r['magenta_left_alpha64'], r['pink_fringe_alpha16'],
            r.get('interior_holes', {}).get('largest_px', -1),
            ('%.0f' % r['edge_lum']) if r.get('edge_lum') is not None else '-',
            'OK' if r['ok'] else 'FAIL: ' + '；'.join(r['problems']),
            (' | WARN: ' + '；'.join(r['warnings'])) if r.get('warnings') else ''))
    print('─' * 96)
    print('合计 %d 张：通过 %d，失败 %d；总大小 %.1fKB（%.1f–%.1fKB）' % (
        len(rows), ok_n, len(rows) - ok_n, total_bytes / 1024.0, out['summary']['min_kb'], out['summary']['max_kb']))
    # 预览拼图（只对存在的图）
    cream = make_sheet(rows, os.path.join(HERE, 'preview-charms-a-cream.png'), 'cream')
    dark = make_sheet(rows, os.path.join(HERE, 'preview-charms-a-dark.png'), 'dark')
    small = make_small_sheet(rows, os.path.join(HERE, 'preview-charms-a-small.png'))
    print('QA JSON:', os.path.relpath(qa_path, ROOT))
    for p in (cream, dark, small):
        print('preview:', os.path.relpath(p, ROOT), os.path.getsize(p), 'bytes')
    return 0 if ok_n == len(rows) else 1


if __name__ == '__main__':
    sys.exit(main())
