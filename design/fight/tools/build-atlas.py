#!/usr/bin/env python3
"""把「打鲨猪」的战斗状态帧追加进主图集（assets/pet/atlas）。

为什么是「追加」而不是换图集：
  · 真实桌宠的游戏态必须复用同一个 SPG_RUNTIME 渲染器、同一份 atlas；
  · 新加的 10 个动作只增加几页，不重新编码已有 44 页；
  · 每个战斗帧裁掉透明边、按 640/420 放大回源坐标系，
    并放在离锚点足够近的位置 —— 图集并集包围盒保持不变，
    普通桌宠的 canvas 尺寸/位置/命中测试一个像素都不会变。

幂等：每次运行会先移除旧的 `fight-*` 动作及只被它们引用的页，再重新打包。
如果主图集被别的脚本重生成，请重跑本脚本。

用法：
  python design/fight/tools/build-atlas.py
  python design/fight/tools/build-atlas.py --assets-dir assets/pet/atlas \
      --design-json design/runtime-spike-v2/atlas.json \
      --art-dir design/fight/anim
"""
from __future__ import annotations

import argparse
import io
import json
import math
from pathlib import Path

from PIL import Image

# 游戏源视角是 420×236；图集源视角是 640×360。1.5238 让战斗帧在 0.65625 的显示缩放下
# 回到和样片一模一样的 CSS 尺寸（420×236）。
GAME_W, GAME_H = 420, 236
SOURCE_W, SOURCE_H = 640, 360
SCALE = SOURCE_W / GAME_W
GAME_ANCHOR = (210.0, 218.6)   # 脚底锚点（略高于 217.56，保证裁剪+取整后仍不越界）
FIGHT_ANCHOR = (318.58, 337.0)
PAGE = 2048
PAD = 2

# 动作名 → (帧目录, 帧数, fps, loop)
# 与 design/fight-demo.html 的 BOSS_ANIM 以及 core/fight.js 的 FIGHT_ACTIONS 对齐。
ACTIONS = {
    'fight-walk': ('walk', 12, 12, 'cycle'),
    'fight-block': ('block', 12, 12, 'cycle'),
    'fight-hurt': ('hit', 10, 26, False),
    'fight-attack': ('throw', 12, 12, False),
    'fight-windup': ('windup', 12, 12, False),
    'fight-stagger': ('break', 12, 10, False),
    'fight-shell': ('shell', 12, 12, 'cycle'),
    'fight-tumble': ('tumble', 12, 14, 'cycle'),
    'fight-getup': ('getup', 12, 12, False),
    'fight-peek': ('peek', 10, 10, 'cycle'),
}


def read_atlas(path: Path) -> dict:
    with path.open('r', encoding='utf-8') as f:
        data = json.load(f)
    if not isinstance(data, dict) or not isinstance(data.get('actions'), dict):
        raise SystemExit(f'{path}: 不是 2.x 图集')
    return data


def base_view(atlas: dict) -> tuple[dict, list[dict], list[str]]:
    """
    分出「原有动作/页」和「上次追加的 fight 动作/页」。
    fight 页 = 只被 fight 动作引用、且不被任何原动作引用的页。
    """
    actions = atlas['actions']
    base_actions = {k: v for k, v in actions.items() if not k.startswith('fight-')}
    fight_actions = {k: v for k, v in actions.items() if k.startswith('fight-')}

    base_pages_used = set()
    for action in base_actions.values():
        for frame in action.get('frames', []):
            base_pages_used.add(frame.get('page'))
    fight_pages_used = set()
    for action in fight_actions.values():
        for frame in action.get('frames', []):
            fight_pages_used.add(frame.get('page'))
    removable_pages = {p for p in fight_pages_used if p not in base_pages_used}
    pages = [p for p in atlas.get('pages', []) if p.get('id') not in removable_pages]
    return base_actions, pages, sorted(removable_pages)


def union_bounds(actions: dict) -> tuple[float, float, float, float]:
    min_x = min_y = float('inf')
    max_x = max_y = float('-inf')
    for action in actions.values():
        for frame in action.get('frames', []):
            left = -frame['off'][0]
            top = -frame['off'][1]
            right = left + frame['rect'][2]
            bottom = top + frame['rect'][3]
            min_x = min(min_x, left)
            min_y = min(min_y, top)
            max_x = max(max_x, right)
            max_y = max(max_y, bottom)
    return min_x, min_y, max_x, max_y


def load_sprites(art_dir: Path) -> list[dict]:
    sprites = []
    for action, (folder, count, fps, loop) in ACTIONS.items():
        files = sorted((art_dir / folder).glob('f*.png'))
        if len(files) != count:
            raise SystemExit(f'{action}: {folder} 里应有 {count} 帧，实际 {len(files)} 帧')
        for index, file in enumerate(files):
            image = Image.open(file).convert('RGBA')
            bbox = image.getchannel('A').getbbox()
            if not bbox:
                raise SystemExit(f'{file}: 空帧')
            left, top, right, bottom = bbox
            crop = image.crop(bbox)
            width = max(1, round((right - left) * SCALE))
            height = max(1, math.floor((bottom - top) * SCALE))
            sprite = crop.resize((width, height), Image.LANCZOS)
            off_x = (GAME_ANCHOR[0] - left) * SCALE
            off_y = (GAME_ANCHOR[1] - top) * SCALE
            sprites.append({
                'action': action,
                'index': index,
                'image': sprite,
                'off': [round(off_x, 3), round(off_y, 3)],
            })
    return sprites


def try_place(page: dict, jobs: list[dict]):
    x, y, line_h = page['x'], page['y'], page['lineH']
    spots = []
    for job in jobs:
        w, h = job['image'].size
        if x + w > PAGE:
            y += line_h + PAD
            x = 0
            line_h = 0
        if y + h > PAGE:
            return None
        spots.append((x, y, job))
        x += w + PAD
        line_h = max(line_h, h)
    return spots, x, y, line_h


def pack(sprites: list[dict]) -> list[dict]:
    by_action = {}
    for sprite in sprites:
        by_action.setdefault(sprite['action'], []).append(sprite)
    pages = []
    orders = [
        lambda s: (-s['image'].height, -s['image'].width),
        lambda s: (-s['image'].width, -s['image'].height),
        lambda s: (-s['image'].width * s['image'].height, -s['image'].height),
    ]
    for action, jobs in by_action.items():
        placed = False
        for order in orders:
            sorted_jobs = sorted(jobs, key=order)
            for page in pages:
                result = try_place(page, sorted_jobs)
                if not result:
                    continue
                spots, x, y, line_h = result
                page['items'].extend(spots)
                page.update({'x': x, 'y': y, 'lineH': line_h})
                placed = True
                break
            if placed:
                break
        if placed:
            continue
        for order in orders:
            sorted_jobs = sorted(jobs, key=order)
            page = {'items': [], 'x': 0, 'y': 0, 'lineH': 0}
            result = try_place(page, sorted_jobs)
            if not result:
                continue
            spots, x, y, line_h = result
            page['items'].extend(spots)
            page.update({'x': x, 'y': y, 'lineH': line_h})
            pages.append(page)
            placed = True
            break
        if not placed:
            raise SystemExit(f'{action}: 一页 2048×2048 放不下整段')
    return pages


def encode_pages(pages: list[dict]) -> list[bytes]:
    encoded = []
    for page in pages:
        canvas = Image.new('RGBA', (PAGE, PAGE), (0, 0, 0, 0))
        for x, y, sprite in page['items']:
            canvas.alpha_composite(sprite['image'], (x, y))
        buffer = io.BytesIO()
        canvas.save(buffer, 'WEBP', quality=90, method=6)
        encoded.append(buffer.getvalue())
    return encoded


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument('--assets-dir', default='assets/pet/atlas')
    parser.add_argument('--design-json', default='design/runtime-spike-v2/atlas.json')
    parser.add_argument('--art-dir', default='design/fight/anim')
    args = parser.parse_args()

    assets_dir = Path(args.assets_dir).resolve()
    design_json = Path(args.design_json).resolve()
    art_dir = Path(args.art_dir).resolve()
    atlas_path = assets_dir / 'atlas.json'
    atlas = read_atlas(atlas_path)

    base_actions, base_pages, removable = base_view(atlas)
    base_bounds = union_bounds(base_actions)
    sprites = load_sprites(art_dir)

    # 所有新帧都必须落在原图集包围盒里，否则普通桌宠的 canvas 尺寸会被战斗动作撑大。
    min_x, min_y, max_x, max_y = base_bounds
    for sprite in sprites:
        off_x, off_y = sprite['off']
        w, h = sprite['image'].size
        left, top = -off_x, -off_y
        right, bottom = left + w, top + h
        if left < min_x - 1e-6 or top < min_y - 1e-6 or right > max_x + 1e-6 or bottom > max_y + 1e-6:
            raise SystemExit(
                f"{sprite['action']}#{sprite['index']} 越出原图集包围盒："
                f'({left:.2f},{top:.2f},{right:.2f},{bottom:.2f}) vs {base_bounds}'
            )

    pages = pack(sprites)
    images = encode_pages(pages)

    # 页 id 从当前 base 页数继续编号；移除旧扩展页后，编号自然复用。
    start = len(base_pages)
    new_pages = []
    new_page_ids = []
    for index, data in enumerate(images):
        page_id = 'p' + str(start + index)
        name = f'atlas-{start + index}.webp'
        (assets_dir / name).write_bytes(data)
        new_pages.append({'id': page_id, 'image': name, 'w': PAGE, 'h': PAGE})
        new_page_ids.append(page_id)

    actions = dict(base_actions)
    page_by_id = {p['id']: p for p in new_pages}
    for sprite in sprites:
        action = actions.setdefault(sprite['action'], {
            'fps': ACTIONS[sprite['action']][2],
            'loop': ACTIONS[sprite['action']][3],
            'frames': [],
        })
        # 找到它在 pack 后所在的位置
        pos = None
        for page_index, page in enumerate(pages):
            for x, y, item in page['items']:
                if item is sprite:
                    pos = (new_page_ids[page_index], [x, y, item['image'].width, item['image'].height])
                    break
            if pos:
                break
        if not pos:
            raise SystemExit('内部错误：找不到已打包帧')
        page_id, rect = pos
        action['frames'].append({
            'page': page_id,
            'rect': [int(v) for v in rect],
            'off': sprite['off'],
        })

    atlas['pages'] = base_pages + new_pages
    atlas['actions'] = actions
    atlas_path.write_text(json.dumps(atlas, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    if design_json.exists() and design_json.resolve() != atlas_path.resolve():
        design_json.write_text(json.dumps(atlas, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')

    # 战斗特效的拳/脚原画：客户端通过 /runtime/atlas/fight-fx-*.webp 读取。
    # 它们是 FX 贴图，不进 pages/actions，不会被普通动作菜单列出。
    for src, name in [('design/fight/fist.png', 'fight-fx-fist.webp'), ('design/fight/boot.png', 'fight-fx-boot.webp')]:
        im = Image.open(src).convert('RGBA')
        buf = io.BytesIO()
        im.save(buf, 'WEBP', quality=90, method=6)
        (assets_dir / name).write_bytes(buf.getvalue())

    print(f'[fight-atlas] 已追加 {len(sprites)} 帧 / {len(new_pages)} 页；'
          f'动作 {len(ACTIONS)} 个；页 id {new_page_ids}')
    print(f'[fight-atlas] 原图集包围盒保持不变：{base_bounds}')
    print(f'[fight-atlas] 新页字节：{sum(len(x) for x in images)}')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
