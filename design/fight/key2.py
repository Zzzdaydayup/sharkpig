#!/usr/bin/env python3
"""绿幕抠像 v2：从边缘泛洪，去掉连通的背景（含灰白投影），保住角色内部的深灰。

用法: python key2.py raw.jpg out.png
"""
import sys
from collections import deque
from PIL import Image, ImageFilter


def is_bg(r, g, b):
    mx = max(r, g, b)
    mn = min(r, g, b)
    green = g - max(r, b)
    sat = 0 if mx == 0 else (mx - mn) / mx
    # 绿幕本体，或被绿幕照亮的灰白投影
    if green > 10:
        return True
    if sat < 0.16 and g > 70 and abs(r - b) < 26:
        return True
    return False


def key(src, dst):
    im = Image.open(src).convert("RGB")
    w, h = im.size
    px = im.load()
    bg = bytearray(w * h)
    q = deque()

    def push(x, y):
        i = y * w + x
        if bg[i]:
            return
        r, g, b = px[x, y]
        if is_bg(r, g, b):
            bg[i] = 1
            q.append((x, y))

    for x in range(w):
        push(x, 0); push(x, h - 1)
    for y in range(h):
        push(0, y); push(w - 1, y)

    while q:
        x, y = q.popleft()
        if x > 0: push(x - 1, y)
        if x < w - 1: push(x + 1, y)
        if y > 0: push(x, y - 1)
        if y < h - 1: push(x, y + 1)

    out = Image.new("RGBA", (w, h))
    op = out.load()
    for y in range(h):
        for x in range(w):
            r, g, b = px[x, y]
            if bg[y * w + x]:
                op[x, y] = (0, 0, 0, 0)
            else:
                m = max(r, b)
                if g > m:
                    g = int(m * 1.06)   # 去绿边
                op[x, y] = (r, g, b, 255)

    # 收缩 + 羽化边缘
    a = out.getchannel("A").filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.9))
    out.putalpha(a)

    bbox = out.getbbox()
    if not bbox:
        sys.exit("抠完是空的")
    out = out.crop(bbox)
    pad = Image.new("RGBA", (out.width + 8, out.height), (0, 0, 0, 0))
    pad.paste(out, (0, 0))
    out = pad
    if out.width > 900:
        k = 900 / out.width
        out = out.resize((900, int(out.height * k)), Image.LANCZOS)
    out.save(dst)
    print("OK", dst, out.size)


if __name__ == "__main__":
    key(sys.argv[1], sys.argv[2])
