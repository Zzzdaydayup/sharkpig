#!/usr/bin/env python3
"""绿幕抠像 + 裁切：raw.jpg → 透明 PNG。

绿度 = G − max(R, B)，软阈值抠像；再去绿边、收边羽化、按 alpha 包围盒裁切。
用法: python key.py raw-fist.jpg fist.png
"""
import sys
import pathlib
from PIL import Image, ImageFilter

LO, HI = 18, 60  # 绿度 <= LO 视为前景，>= HI 视为背景


def key(src, dst):
    im = Image.open(src).convert("RGB")
    w, h = im.size
    px = im.load()
    out = Image.new("RGBA", (w, h))
    op = out.load()
    for y in range(h):
        for x in range(w):
            r, g, b = px[x, y]
            green = g - max(r, b)
            if green <= LO:
                a = 255
            elif green >= HI:
                a = 0
            else:
                a = int(255 * (1 - (green - LO) / (HI - LO)))
            if a:
                m = max(r, b)
                if g > m:
                    g = int(m * 1.06)  # 去绿边
                op[x, y] = (r, g, b, a)
            else:
                op[x, y] = (0, 0, 0, 0)

    alpha = out.getchannel("A").filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.8))
    out.putalpha(alpha)

    bbox = out.getbbox()
    if not bbox:
        sys.exit("抠完是空的，检查源图背景是不是绿幕")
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
