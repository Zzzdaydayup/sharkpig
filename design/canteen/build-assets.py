#!/usr/bin/env python3
"""design/canteen/build-assets.py —— 把生成的插画裁切/压缩进 assets/canteen/

用法：
  python design/canteen/build-assets.py
  python design/canteen/build-assets.py --contact-sheet

产物：
  assets/canteen/bg-dusk.jpg          800x1000（面板 340x500 @2x 的 cover 底板）
  assets/canteen/food/<catalogKey>.jpg 256x256（12 张食材贴纸，奶油底）
  design/canteen/generated/contact-sheet.jpg（设计验收用）

不改生成源；可重复跑。素材体积目标：底图 <= 400KB，单张食物 <= 60KB。
"""
from PIL import Image
import glob
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
GEN = os.path.join(HERE, 'generated')
OUT = os.path.join(ROOT, 'assets', 'canteen')
FOOD_OUT = os.path.join(OUT, 'food')

FOOD_MAP = [
    ('food-corn', 'snack.corn'),
    ('food-jianbing', 'snack.jianbing'),
    ('food-noodle', 'snack.noodle'),
    ('food-chips', 'snack.chips'),
    ('food-rice', 'snack.rice'),
    ('food-chicken', 'snack.chicken'),
    ('food-hotpot', 'snack.hotpot'),
    ('drink-water', 'drink.water'),
    ('drink-tea', 'drink.tea'),
    ('drink-mangopomelo', 'drink.mangopomelo'),
    ('drink-chagee', 'drink.chagee'),
    ('drink-luckin', 'drink.luckin'),
]


def ensure_dir(path):
    os.makedirs(path, exist_ok=True)


def build_background():
    src = os.path.join(GEN, 'bg-dusk.jpg')
    if not os.path.exists(src):
        raise SystemExit('缺背景：' + src)
    im = Image.open(src).convert('RGB')
    # 统一到 4:5（800x1000）；面板 340x500 cover 后只裁左右，不裁上下，柜台高度比例保持 0.617。
    im = im.resize((800, 1000), Image.LANCZOS)
    out = os.path.join(OUT, 'bg-dusk.jpg')
    im.save(out, 'JPEG', quality=84, optimize=True, progressive=True)
    print('bg  %s  %dKB' % (out, os.path.getsize(out) // 1024))


def build_foods():
    ensure_dir(FOOD_OUT)
    for src_name, key in FOOD_MAP:
        src = os.path.join(GEN, src_name + '.jpg')
        if not os.path.exists(src):
            raise SystemExit('缺食材图：' + src)
        im = Image.open(src).convert('RGB').resize((256, 256), Image.LANCZOS)
        out = os.path.join(FOOD_OUT, key + '.jpg')
        im.save(out, 'JPEG', quality=86, optimize=True, progressive=True)
        print('food %-22s %dKB' % (key, os.path.getsize(out) // 1024))


def build_contact_sheet():
    cell = 320
    cols = 4
    rows = 3
    sheet = Image.new('RGB', (cols * cell, rows * cell), (246, 236, 220))
    for i, (src_name, _) in enumerate(FOOD_MAP):
        im = Image.open(os.path.join(GEN, src_name + '.jpg')).convert('RGB').resize((cell, cell), Image.LANCZOS)
        sheet.paste(im, ((i % cols) * cell, (i // cols) * cell))
    out = os.path.join(GEN, 'contact-sheet.jpg')
    sheet.save(out, 'JPEG', quality=86)
    print('sheet %s' % out)


if __name__ == '__main__':
    ensure_dir(OUT)
    build_background()
    build_foods()
    if '--contact-sheet' in sys.argv:
        build_contact_sheet()
