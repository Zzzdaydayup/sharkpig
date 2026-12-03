#!/usr/bin/env node
/**
 * 零依赖 PNG 编码器（node:zlib 即可）+ 画布合成小工具。
 *
 * 为什么自己写：本机沙箱下 Chrome 起不来（拿不到 canvas.toBlob），
 * 而 ffmpeg 虽然能编码 PNG，但做「棋盘底 + 并排对比 + 放大」这类合成很别扭。
 * 这里直接对 unpremultiplied RGBA8 做 source-over 合成，再用 zlib 打 CRC/IDAT。
 */

import zlib from 'node:zlib';

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf, start = 0, end = buf.length) {
  let c = 0xffffffff;
  for (let i = start; i < end; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

/** 逐行自适应滤波（0 None / 1 Sub / 2 Up / 4 Paeth），取绝对值和最小者。 */
function filterRows(rgba, w, h, bpp = 4) {
  const stride = w * bpp;
  const out = Buffer.alloc((stride + 1) * h);
  const prev = Buffer.alloc(stride);
  const cur = Buffer.alloc(stride);
  const cand = [Buffer.alloc(stride), Buffer.alloc(stride), Buffer.alloc(stride), Buffer.alloc(stride)];
  for (let y = 0; y < h; y++) {
    rgba.copy(cur, 0, y * stride, y * stride + stride);
    let best = 0, bestScore = Infinity;
    for (let f = 0; f < 4; f++) {
      const type = f === 3 ? 4 : f;
      const dst = cand[f];
      let score = 0;
      for (let i = 0; i < stride; i++) {
        const a = i >= bpp ? cur[i - bpp] : 0;
        const b = prev[i];
        const c = i >= bpp ? prev[i - bpp] : 0;
        let v;
        if (type === 0) v = cur[i];
        else if (type === 1) v = cur[i] - a;
        else if (type === 2) v = cur[i] - b;
        else {
          const p = a + b - c;
          const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
          const pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
          v = cur[i] - pr;
        }
        dst[i] = v & 0xff;
        score += v < 128 ? v : 256 - v;
      }
      if (score < bestScore) { bestScore = score; best = f; }
    }
    out[y * (stride + 1)] = best === 3 ? 4 : best;
    cand[best].copy(out, y * (stride + 1) + 1);
    cur.copy(prev, 0);
  }
  return out;
}

/** RGBA8 → PNG Buffer。level 9 + 自适应滤波。 */
export function encodePng(rgba, w, h) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;    // bit depth
  ihdr[9] = 6;    // color type: RGBA
  ihdr[10] = 0;   // compression
  ihdr[11] = 0;   // filter
  ihdr[12] = 0;   // interlace
  const raw = filterRows(rgba, w, h);
  const idat = zlib.deflateSync(raw, { level: 9, memLevel: 9 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** 新建一块 RGBA 画布。 */
export function createCanvas(w, h, fill = [0, 0, 0, 0]) {
  const data = Buffer.alloc(w * h * 4);
  if (fill[3]) {
    for (let i = 0; i < w * h; i++) {
      data[i * 4] = fill[0]; data[i * 4 + 1] = fill[1]; data[i * 4 + 2] = fill[2]; data[i * 4 + 3] = fill[3];
    }
  }
  return { w, h, data };
}

/** 画棋盘底（看 alpha 用）。 */
export function checkerboard(c, cell = 8, a = [232, 233, 235, 255], b = [255, 255, 255, 255]) {
  for (let y = 0; y < c.h; y++) {
    for (let x = 0; x < c.w; x++) {
      const col = (((x / cell) | 0) + ((y / cell) | 0)) % 2 ? a : b;
      const o = (y * c.w + x) * 4;
      c.data[o] = col[0]; c.data[o + 1] = col[1]; c.data[o + 2] = col[2]; c.data[o + 3] = col[3];
    }
  }
}

/** source-over：把 src 的 (sx,sy,sw,sh) 贴到 dst 的 (dx,dy)，可缩放（最近邻）。 */
export function blitRGBA(dst, src, sx, sy, sw, sh, dx, dy, dw = sw, dh = sh) {
  for (let y = 0; y < dh; y++) {
    const srcY = sy + Math.min(sh - 1, Math.floor((y * sh) / dh));
    const dstY = dy + y;
    if (dstY < 0 || dstY >= dst.h) continue;
    for (let x = 0; x < dw; x++) {
      const srcX = sx + Math.min(sw - 1, Math.floor((x * sw) / dw));
      const dstX = dx + x;
      if (dstX < 0 || dstX >= dst.w) continue;
      const so = (srcY * src.w + srcX) * 4;
      const dofs = (dstY * dst.w + dstX) * 4;
      const a = src.data[so + 3];
      if (a === 0) continue;
      if (a === 255) {
        dst.data[dofs] = src.data[so];
        dst.data[dofs + 1] = src.data[so + 1];
        dst.data[dofs + 2] = src.data[so + 2];
        dst.data[dofs + 3] = 255;
        continue;
      }
      const sa = a / 255;
      const da = dst.data[dofs + 3] / 255;
      const outA = sa + da * (1 - sa);
      if (outA === 0) continue;
      for (let k = 0; k < 3; k++) {
        dst.data[dofs + k] = Math.round((src.data[so + k] * sa + dst.data[dofs + k] * da * (1 - sa)) / outA);
      }
      dst.data[dofs + 3] = Math.round(outA * 255);
    }
  }
}

/**
 * 把一整帧 RGBA 贴到画布上（整帧，用给定透明度），用于「三层合成」的可视化。
 */
export function blitFrame(dst, srcFrame, dx, dy, opacity = 1) {
  const W = srcFrame.w, H = srcFrame.h;
  for (let y = 0; y < H; y++) {
    const dstY = dy + y;
    if (dstY < 0 || dstY >= dst.h) continue;
    for (let x = 0; x < W; x++) {
      const dstX = dx + x;
      if (dstX < 0 || dstX >= dst.w) continue;
      const so = (y * W + x) * 4;
      const dofs = (dstY * dst.w + dstX) * 4;
      const a = (srcFrame.data[so + 3] / 255) * opacity;
      if (a === 0) continue;
      const da = dst.data[dofs + 3] / 255;
      const outA = a + da * (1 - a);
      if (outA === 0) continue;
      for (let k = 0; k < 3; k++) {
        dst.data[dofs + k] = Math.round((srcFrame.data[so + k] * a + dst.data[dofs + k] * da * (1 - a)) / outA);
      }
      dst.data[dofs + 3] = Math.round(outA * 255);
    }
  }
}

/** 5×7 点阵字体（只含大写字母/数字/几个符号），用于给截图打标签。 */
const FONT = {
  A: [0x0e, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11], B: [0x1e, 0x11, 0x11, 0x1e, 0x11, 0x11, 0x1e],
  C: [0x0e, 0x11, 0x10, 0x10, 0x10, 0x11, 0x0e], D: [0x1e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x1e],
  E: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x1f], F: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x10],
  G: [0x0e, 0x11, 0x10, 0x17, 0x11, 0x11, 0x0f], H: [0x11, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  I: [0x0e, 0x04, 0x04, 0x04, 0x04, 0x04, 0x0e], J: [0x07, 0x02, 0x02, 0x02, 0x02, 0x12, 0x0c],
  K: [0x11, 0x12, 0x14, 0x18, 0x14, 0x12, 0x11], L: [0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1f],
  M: [0x11, 0x1b, 0x15, 0x15, 0x11, 0x11, 0x11], N: [0x11, 0x19, 0x15, 0x13, 0x11, 0x11, 0x11],
  O: [0x0e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e], P: [0x1e, 0x11, 0x11, 0x1e, 0x10, 0x10, 0x10],
  Q: [0x0e, 0x11, 0x11, 0x11, 0x15, 0x12, 0x0d], R: [0x1e, 0x11, 0x11, 0x1e, 0x14, 0x12, 0x11],
  S: [0x0f, 0x10, 0x10, 0x0e, 0x01, 0x01, 0x1e], T: [0x1f, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04],
  U: [0x11, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e], V: [0x11, 0x11, 0x11, 0x11, 0x11, 0x0a, 0x04],
  W: [0x11, 0x11, 0x11, 0x15, 0x15, 0x1b, 0x11], X: [0x11, 0x11, 0x0a, 0x04, 0x0a, 0x11, 0x11],
  Y: [0x11, 0x11, 0x0a, 0x04, 0x04, 0x04, 0x04], Z: [0x1f, 0x01, 0x02, 0x04, 0x08, 0x10, 0x1f],
  0: [0x0e, 0x11, 0x13, 0x15, 0x19, 0x11, 0x0e], 1: [0x04, 0x0c, 0x04, 0x04, 0x04, 0x04, 0x0e],
  2: [0x0e, 0x11, 0x01, 0x02, 0x04, 0x08, 0x1f], 3: [0x1f, 0x02, 0x04, 0x02, 0x01, 0x11, 0x0e],
  4: [0x02, 0x06, 0x0a, 0x12, 0x1f, 0x02, 0x02], 5: [0x1f, 0x10, 0x1e, 0x01, 0x01, 0x11, 0x0e],
  6: [0x06, 0x08, 0x10, 0x1e, 0x11, 0x11, 0x0e], 7: [0x1f, 0x01, 0x02, 0x04, 0x08, 0x08, 0x08],
  8: [0x0e, 0x11, 0x11, 0x0e, 0x11, 0x11, 0x0e], 9: [0x0e, 0x11, 0x11, 0x0f, 0x01, 0x02, 0x0c],
  ' ': [0, 0, 0, 0, 0, 0, 0], ':': [0, 0x04, 0, 0, 0x04, 0, 0], '.': [0, 0, 0, 0, 0, 0x0c, 0x0c],
  '-': [0, 0, 0, 0x1f, 0, 0, 0], '/': [0x01, 0x01, 0x02, 0x04, 0x08, 0x10, 0x10],
  '(': [0x02, 0x04, 0x08, 0x08, 0x08, 0x04, 0x02], ')': [0x08, 0x04, 0x02, 0x02, 0x02, 0x04, 0x08],
  '+': [0, 0x04, 0x04, 0x1f, 0x04, 0x04, 0], '%': [0x11, 0x12, 0x02, 0x04, 0x08, 0x09, 0x11],
  'x': [0, 0x11, 0x0a, 0x04, 0x0a, 0x11, 0], '=': [0, 0, 0x1f, 0, 0x1f, 0, 0],
  '#': [0x0a, 0x1f, 0x0a, 0x0a, 0x1f, 0x0a, 0], '_': [0, 0, 0, 0, 0, 0, 0x1f],
};

/** 在画布上写一行 ASCII 标签（黑字白底不易读时，可指定颜色）。 */
export function drawText(c, text, x, y, { scale = 2, color = [17, 17, 17, 255] } = {}) {
  let cx = x;
  for (const ch of String(text)) {
    const g = FONT[ch] || FONT[ch.toUpperCase()] || FONT[' '];
    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 5; col++) {
        if (!(g[row] & (1 << (4 - col)))) continue;
        for (let sy = 0; sy < scale; sy++) {
          for (let sx = 0; sx < scale; sx++) {
            const px = cx + col * scale + sx, py = y + row * scale + sy;
            if (px < 0 || px >= c.w || py < 0 || py >= c.h) continue;
            const o = (py * c.w + px) * 4;
            c.data[o] = color[0]; c.data[o + 1] = color[1]; c.data[o + 2] = color[2]; c.data[o + 3] = color[3];
          }
        }
      }
    }
    cx += 6 * scale;
  }
  return cx;
}

/** 读一帧 raw RGBA（按帧号偏移），返回 { w, h, data: Buffer }。 */
export function frameView(rawBuffer, w, h, index) {
  const size = w * h * 4;
  const off = index * size;
  return { w, h, data: rawBuffer.subarray(off, off + size) };
}
