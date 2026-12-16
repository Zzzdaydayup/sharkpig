#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Travel V7 小生灵 QA：新系列 24 只 charm-<id>.png + 8 只 trip-<id>.png 的独立验收与联系表。

用法：
  python design/travel-v5/v7-qa-charms.py --list v7-charms-list.json --out-json v7-charms-qa.json [--contact]
  python design/travel-v5/v7-qa-charms.py --list v7-charms-list.json --one <key>     # 单张：stdout JSON，失败 exit 1

硬性：PNG、RGBA、512×512、四角 alpha=0、外圈 4px alpha=0、透明占比≥18%、半透明≥0.5%、
可见区残留品红≤20px、主体 bbox 留边≥8px、主体最大边≥55%、居中偏移≤6%、24–180KB。
警告：粉边像素、边缘亮度（疑似白贴纸边）、内部透明洞。
"""
import argparse
import json
import os
import sys
from collections import deque

try:
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    sys.stderr.reconfigure(encoding='utf-8', errors='replace')
except Exception:  # noqa
    pass

import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
SIZE = 512
MIN_BYTES = 24 * 1024
MAX_BYTES = 180 * 1024


def interior_holes(alpha):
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
                seen[ny, nx] = True; dq.append((ny, nx))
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


def check_one(entry):
    p = entry['path']
    row = {'key': entry['key'], 'id': entry['id'], 'kind': entry.get('kind', 'charm'), 'rarity': entry.get('rarity', ''),
           'name': entry.get('name', ''), 'quirk': entry.get('quirk', ''),
           'path': os.path.relpath(p, ROOT).replace('\\', '/')}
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
    except Exception as e:  # noqa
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
    ring = np.concatenate([a[:4].ravel(), a[-4:].ravel(), a[:, :4].ravel(), a[:, -4:].ravel()])
    row['outer_ring_max_alpha'] = int(ring.max())
    row['magenta_left_alpha64'] = int(((a > 64) & (keyness > 60)).sum())
    row['pink_fringe_alpha16'] = int(((a > 16) & (keyness > 30)).sum())
    row['hidden_rgb_nonzero'] = int(((a == 0) & (rgb.max(axis=2) > 0)).sum())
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
        row['content_pct'] = {'w': round(100.0 * (x1 - x0) / SIZE, 1), 'h': round(100.0 * (y1 - y0) / SIZE, 1)}
        row['margins_px'] = [x0, y0, SIZE - x1, SIZE - y1]
        row['center_offset_px'] = [round((x0 + x1) / 2 - SIZE / 2, 1), round((y0 + y1) / 2 - SIZE / 2, 1)]
        holes_total, holes_largest = interior_holes(a)
        row['interior_holes'] = {'total_px': holes_total, 'largest_px': holes_largest,
                                 'pct_of_bbox': round(100.0 * holes_total / float((x1 - x0) * (y1 - y0)), 2)}
    else:
        problems.append('无主体像素')

    if row['mode'] != 'RGBA':
        problems.append('mode=%s 不是 RGBA' % row['mode'])
    if (row['w'], row['h']) != (SIZE, SIZE):
        problems.append('尺寸 %sx%s ≠ 512x512' % (row['w'], row['h']))
    if any(row['corners']):
        problems.append('四角 alpha 非 0: %s' % row['corners'])
    if row['outer_ring_max_alpha'] != 0:
        problems.append('外圈 4px 有非透明像素 max=%d' % row['outer_ring_max_alpha'])
    if row['alpha']['transparent_pct'] < 18:
        problems.append('透明区域过少 %.1f%%' % row['alpha']['transparent_pct'])
    if row['alpha']['semi_pct'] < 0.5:
        problems.append('半透明边缘过少 %.1f%%' % row['alpha']['semi_pct'])
    if row['alpha']['opaque_pct'] < 5:
        problems.append('不透明主体过少 %.1f%%' % row['alpha']['opaque_pct'])
    if row['magenta_left_alpha64'] > 20:
        problems.append('可见区残留品红 %d' % row['magenta_left_alpha64'])
    if not (MIN_BYTES <= row['bytes'] <= MAX_BYTES):
        problems.append('体积 %.1fKB 不在 24–180KB' % row['kb'])
    if 'bbox' in row:
        if min(row['margins_px']) < 8:
            problems.append('主体贴边 margins=%s' % row['margins_px'])
        if max(row['content_pct']['w'], row['content_pct']['h']) < 55:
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


def font(size, bold=False):
    names = ('msyhbd.ttc', 'msyh.ttc', 'simhei.ttf', 'segoeui.ttf', 'arial.ttf') if bold else ('msyh.ttc', 'simhei.ttf', 'segoeui.ttf', 'arial.ttf')
    for name in names:
        try:
            return ImageFont.truetype(name, size)
        except Exception:  # noqa
            continue
    return ImageFont.load_default()


def make_sheet(rows, out_path, mode='cream', cols=8, cell=224, img=200):
    n = len(rows)
    rows_n = (n + cols - 1) // cols
    top = 66
    lab = 56
    W = cols * cell + 16
    H = top + rows_n * (img + lab + 10) + 12
    if mode == 'cream':
        bg = (247, 238, 221); label = (92, 63, 41); sub = (148, 116, 88); card = (252, 246, 234)
    else:
        bg = (42, 36, 33); label = (244, 232, 212); sub = (184, 164, 140); card = (58, 49, 43)
    sheet = Image.new('RGB', (W, H), bg)
    d = ImageDraw.Draw(sheet)
    f_t = font(20, True)
    f_s = font(12)
    f_n = font(13, True)
    f_q = font(11)
    d.text((14, 12), 'Travel V7 旅装小生灵 — %d 张 · %s' % (n, '暖奶油底' if mode == 'cream' else '深色底（透明边缘检查）'), fill=label, font=f_t)
    d.text((14, 40), '新系列 24（8 SSR / 8 SR / 8 R）+ 现有 8 SSR 旅装异画 · 512×512 RGBA 透明 · 无文字/无边框', fill=sub, font=f_s)
    for i, r in enumerate(rows):
        cx = 8 + (i % cols) * cell
        cy = top + (i // cols) * (img + lab + 10)
        d.rounded_rectangle((cx + 2, cy + 2, cx + 2 + img + 12, cy + 2 + img + 12), radius=10, fill=card)
        p = os.path.join(ROOT, r['path'])
        if os.path.exists(p):
            try:
                im = Image.open(p).convert('RGBA')
                im.thumbnail((img, img), Image.LANCZOS)
                sheet.paste(im, (cx + 8 + (img - im.width) // 2, cy + 8 + (img - im.height) // 2), im)
            except Exception as e:  # noqa
                d.text((cx + 12, cy + 80), 'ERR ' + str(e)[:20], fill=(180, 70, 50), font=f_q)
        else:
            d.text((cx + 12, cy + 80), 'MISSING', fill=(180, 70, 50), font=f_n)
        tag = ('TRIP' if r.get('kind') == 'trip' else r.get('rarity', '')) + ' · ' + r['name']
        d.text((cx + 6, cy + img + 16), tag, fill=label, font=f_n)
        d.text((cx + 6, cy + img + 33), r['id'], fill=sub, font=f_q)
        q = (r.get('quirk') or '')[:24]
        d.text((cx + 6, cy + img + 48), q, fill=sub, font=f_q)
        if not r.get('ok', True):
            d.rectangle((cx + 4, cy + 4, cx + 14, cy + 14), fill=(190, 66, 48))
    sheet.save(out_path, 'PNG', optimize=True)
    print('  contact:', out_path, '%dx%d' % (W, H), '%.0fKB' % (os.path.getsize(out_path) / 1024))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--list', default=os.path.join(HERE, 'v7-charms-list.json'))
    ap.add_argument('--out-json', default=os.path.join(HERE, 'v7-charms-qa.json'))
    ap.add_argument('--one', default='')
    ap.add_argument('--contact', action='store_true')
    args = ap.parse_args()
    with open(args.list, 'r', encoding='utf-8') as f:
        entries = json.load(f)
    if args.one:
        ent = [e for e in entries if e['key'] == args.one or e['id'] == args.one]
        if not ent:
            print(json.dumps({'ok': False, 'problems': ['未知 key ' + args.one]}, ensure_ascii=False))
            sys.exit(2)
        row = check_one(ent[0])
        print(json.dumps(row, ensure_ascii=False))
        sys.exit(0 if row['ok'] else 1)

    rows = [check_one(e) for e in entries]
    total_bytes = sum(r.get('bytes', 0) for r in rows)
    summary = {
        'total': len(rows),
        'ok': sum(1 for r in rows if r.get('ok')),
        'failed': [r['key'] for r in rows if not r.get('ok')],
        'warnings': {r['key']: r.get('warnings', []) for r in rows if r.get('warnings')},
        'bytes_total': total_bytes,
        'kb_total': round(total_bytes / 1024.0),
        'kb_min': round(min((r.get('bytes', 0) for r in rows), default=0) / 1024.0, 1),
        'kb_max': round(max((r.get('bytes', 0) for r in rows), default=0) / 1024.0, 1),
        'by_kind': {},
    }
    for r in rows:
        k = r.get('kind', 'charm') + ':' + (r.get('rarity') or '')
        summary['by_kind'][k] = summary['by_kind'].get(k, 0) + (1 if r.get('ok') else 0)
    for r in rows:
        print('%s %-20s %-5s %sx%s %6.1fKB  offset=%s  bbox=%s  %s' % (
            'OK ' if r.get('ok') else 'BAD', r['key'], r.get('rarity', ''),
            r.get('w', '?'), r.get('h', '?'), r.get('kb', 0),
            r.get('center_offset_px', '?'), r.get('content_pct', '?'),
            '; '.join(r.get('problems', []) + ['warn:' + w for w in r.get('warnings', [])])))
    print('SUMMARY', json.dumps(summary, ensure_ascii=False))
    with open(args.out_json, 'w', encoding='utf-8') as f:
        json.dump({'summary': summary, 'rows': rows}, f, ensure_ascii=False, indent=2)

    if args.contact:
        make_sheet(rows, os.path.join(HERE, 'v7-charms-contact-cream.png'), mode='cream')
        make_sheet(rows, os.path.join(HERE, 'v7-charms-contact-dark.png'), mode='dark')
        # separate new series and trip sheets
        new_rows = [r for r in rows if r.get('kind') != 'trip']
        trip_rows = [r for r in rows if r.get('kind') == 'trip']
        if new_rows and len(new_rows) != len(rows):
            make_sheet(new_rows, os.path.join(HERE, 'v7-charms-contact-new.png'), mode='cream', cols=6, cell=286, img=260)
        if trip_rows:
            make_sheet(trip_rows, os.path.join(HERE, 'v7-trip-contact.png'), mode='cream', cols=4, cell=286, img=260)
    sys.exit(0 if summary['failed'] == [] else 1)


if __name__ == '__main__':
    main()
