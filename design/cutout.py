from PIL import Image, ImageFilter
from collections import deque

im = Image.open('design/ai-char-test.jpg').convert('RGB')
im = im.crop((0, 0, im.width, im.height - 34))
w, h = im.size
pix = im.load()
mask = Image.new('L', (w, h), 0)
mp = mask.load()
q = deque()
for x in range(w):
    q.append((x, 0)); q.append((x, h - 1))
for y in range(h):
    q.append((0, y)); q.append((w - 1, y))
seen = set()
while q:
    x, y = q.popleft()
    if (x, y) in seen or x < 0 or y < 0 or x >= w or y >= h:
        continue
    seen.add((x, y))
    r, g, b = pix[x, y]
    if r > 205 and g > 195 and b > 180 and (max(r, g, b) - min(r, g, b)) < 45:
        mp[x, y] = 255
        q.extend(((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)))
mask = mask.filter(ImageFilter.GaussianBlur(1.0))
alpha = Image.eval(mask, lambda a: 255 - a)
# Keep only the largest opaque component (removes detached background specks)
a = alpha.load()
seen2 = set()
components = []
for yy in range(h):
    for xx in range(w):
        if (xx, yy) in seen2 or a[xx, yy] < 32:
            continue
        comp = []
        dq = deque([(xx, yy)])
        seen2.add((xx, yy))
        while dq:
            cx, cy = dq.popleft()
            comp.append((cx, cy))
            for nx, ny in ((cx+1,cy),(cx-1,cy),(cx,cy+1),(cx,cy-1)):
                if 0 <= nx < w and 0 <= ny < h and (nx, ny) not in seen2 and a[nx, ny] >= 32:
                    seen2.add((nx, ny)); dq.append((nx, ny))
        components.append(comp)
if components:
    keep = max(components, key=len)
    clean = Image.new('L', (w, h), 0)
    cp = clean.load()
    for cx, cy in keep:
        cp[cx, cy] = a[cx, cy]
    alpha = clean
out = im.convert('RGBA')
out.putalpha(alpha)
# remove the leftover background branch on the far left
ap = out.load()
for yy in range(h):
    for xx in range(min(90, w)):
        if yy > 130:
            r, g, b, a0 = ap[xx, yy]
            if a0 and max(r, g, b) - min(r, g, b) < 28 and max(r, g, b) < 215:
                ap[xx, yy] = (r, g, b, 0)
bbox = out.getbbox()
out = out.crop(bbox)
out = out.resize((int(out.width * 300 / out.height), 300), Image.LANCZOS)
out.save('assets/travel/char.png')
print(out.size, out.getbbox())
