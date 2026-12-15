from PIL import Image, ImageFilter
from collections import deque
import sys

def is_bg(r,g,b):
    mx=max(r,g,b); mn=min(r,g,b); green=g-max(r,b); sat=0 if mx==0 else (mx-mn)/mx
    if green>10: return True
    if sat<.16 and g>70 and abs(r-b)<26: return True
    return False

def key(src,dst):
    im=Image.open(src).convert('RGB'); w,h=im.size; px=im.load(); bg=bytearray(w*h); q=deque()
    def push(x,y):
        i=y*w+x
        if bg[i]: return
        r,g,b=px[x,y]
        if is_bg(r,g,b): bg[i]=1; q.append((x,y))
    for x in range(w): push(x,0); push(x,h-1)
    for y in range(h): push(0,y); push(w-1,y)
    while q:
        x,y=q.popleft()
        if x>0: push(x-1,y)
        if x<w-1: push(x+1,y)
        if y>0: push(x,y-1)
        if y<h-1: push(x,y+1)
    # enclosed pure-green screen islands: the inner holes of the two loop handles.
    holes=0
    for i in range(w*h):
        if bg[i]: continue
        r,g,b=px[i%w,i//w]
        if g - max(r,b) > 80 and g > 170:
            bg[i]=1; holes+=1
    out=Image.new('RGBA',(w,h)); op=out.load()
    for y in range(h):
        for x in range(w):
            r,g,b=px[x,y]
            if bg[y*w+x]: op[x,y]=(0,0,0,0)
            else:
                m=max(r,b)
                if g>m: g=int(m*1.06)
                op[x,y]=(r,g,b,255)
    a=out.getchannel('A').filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(0.9))
    out.putalpha(a)
    bbox=out.getbbox(); out=out.crop(bbox)
    pad=Image.new('RGBA',(out.width+8,out.height),(0,0,0,0)); pad.paste(out,(0,0)); out=pad
    # 游戏最终素材：768 宽 + 256 色量化（约 104 KB；原 900 宽未量化约 700 KB）。
    # 注意：一定要用 FASTOCTREE（RGBA 支持）；结果保留透明通道。
    if out.width != 768:
        k=768/out.width; out=out.resize((768,int(round(out.height*k))),Image.LANCZOS)
    out=out.quantize(colors=256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.FLOYDSTEINBERG)
    out.save(dst, optimize=True); print('OK',dst,out.size,'holes',holes,'bbox',bbox)

if __name__=='__main__': key(sys.argv[1],sys.argv[2])
