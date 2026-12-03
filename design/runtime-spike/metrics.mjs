#!/usr/bin/env node
/**
 * 帧分析：alpha 直方图、半透明噪点、绿边、包围盒、哈希。
 *
 * 浏览器侧（harness.html）和 Node 侧（ffmpeg 抽帧）用**同一套定义**，
 * 这样两条抽帧路径的四个数可以直接对比：
 *   · semi   —— 0 < a < 255 的像素（抗锯齿边 + 半透明区域）
 *   · noise  —— semi 里 8 邻域内没有实心像素（a≥250）的「孤立雾点」
 *   · green  —— semi 里绿通道明显压过 r/b（g - max(r,b) > 20）的像素
 *
 * 输入一律是 unpremultiplied RGBA8（Chrome getImageData 与 ffmpeg -pix_fmt rgba 都是这个）。
 */

/** 直方图分桶：0 / 1-15 / 16-63 / 64-127 / 128-191 / 192-254 / 255 */
export const HIST_LABELS = ['a=0', '1-15', '16-63', '64-127', '128-191', '192-254', 'a=255'];

export const MODE_HASH_GREEN = 20;   // 绿边判定阈值：g 比 max(r,b) 高 20 以上
export const SOLID_ALPHA = 250;     // 「实心」阈值

export function analyzeFrame(buf, w, h, { noise = true } = {}) {
  const px = w * h;
  const u32 = new Uint32Array(buf.buffer, buf.byteOffset, px);

  // 1) 哈希 + alpha 直方图 + 透明度总和
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  let alphaSum = 0;
  const hist = [0, 0, 0, 0, 0, 0, 0];
  for (let i = 0; i < px; i++) {
    const v = u32[i];
    const a = v >>> 24;
    alphaSum += a;
    hist[a === 0 ? 0 : a === 255 ? 6 : a < 16 ? 1 : a < 64 ? 2 : a < 128 ? 3 : a < 192 ? 4 : 5]++;
    h1 = Math.imul(h1 ^ v, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ v, 0x85ebca6b) >>> 0;
  }

  // 2) bbox
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      if (u32[row + x] >>> 24) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  const empty = x1 < 0;
  const bbox = empty ? null : [x0, y0, x1 - x0 + 1, y1 - y0 + 1];

  // 3) 绿边 / 孤立雾点（只在 bbox 外扩 1px 内扫）
  let green = 0, greenMax = 0, greenSum = 0, greenTransparent = 0, greenVisible = 0;
  let semiAlphaSum = 0, semiAdj = 0, noiseCnt = 0, noise2Cnt = 0;
  if (!empty) {
    const sx = Math.max(0, x0 - 1), ex = Math.min(w - 1, x1 + 1);
    const sy = Math.max(0, y0 - 1), ey = Math.min(h - 1, y1 + 1);
    for (let y = sy; y <= ey; y++) {
      for (let x = sx; x <= ex; x++) {
        const v = u32[y * w + x];
        const a = v >>> 24;
        if (a === 0) {
          const g = (v >>> 8) & 255, r = v & 255, b = (v >>> 16) & 255;
          if (g > 24 && g > r + 12 && g > b + 12) greenTransparent++;
          continue;
        }
        if (a === 255) continue;
        semiAlphaSum += a;
        const g = (v >>> 8) & 255, r = v & 255, b = (v >>> 16) & 255;
        const excess = g - Math.max(r, b);
        if (excess > MODE_HASH_GREEN) {
          green++;
          greenSum += excess;
          if (excess > greenMax) greenMax = excess;
          // 「看得见的绿边」：a≥16 才计入；a=1 的像素肉眼不可见
          if (a >= 16) greenVisible++;
        }
        if (!noise) continue;
        let solid = false, solid2 = false;
        for (let dy = -1; dy <= 1 && !solid; dy++) {
          const yy = y + dy;
          if (yy < 0 || yy >= h) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx;
            if (xx < 0 || xx >= w) continue;
            if ((u32[yy * w + xx] >>> 24) >= SOLID_ALPHA) { solid = true; break; }
          }
        }
        if (!solid) {
          // 再放大到半径 2：把 2px 宽的正常抗锯齿过渡排除掉，剩下的才是真雾点
          for (let dy = -2; dy <= 2 && !solid2; dy++) {
            const yy = y + dy;
            if (yy < 0 || yy >= h) continue;
            for (let dx = -2; dx <= 2; dx++) {
              const xx = x + dx;
              if (xx < 0 || xx >= w) continue;
              if ((u32[yy * w + xx] >>> 24) >= SOLID_ALPHA) { solid2 = true; break; }
            }
          }
        } else solid2 = true;
        if (solid) semiAdj++; else noiseCnt++;
        if (!solid2) noise2Cnt++;
      }
    }
  }

  const semi = hist[1] + hist[2] + hist[3] + hist[4] + hist[5];
  return {
    hash: h1,
    hash2: h2,
    sum: alphaSum,
    bbox,
    hist,
    semi,
    semiAdj,
    noise: noiseCnt,
    noise2: noise2Cnt,
    green,
    greenVisible,
    greenMax,
    greenSum,
    greenTransparent,
    meanSemiAlpha: semi ? +(semiAlphaSum / semi).toFixed(2) : 0,
    opaque: hist[6],
    transparent: hist[0],
  };
}

/** 连续相同帧去重 → 唯一帧 + holds（每帧重复几次）。hash 相同即视为相同帧。 */
export function dedupe(frames) {
  const uniq = [];
  const holds = [];
  let last = null;
  for (let i = 0; i < frames.length; i++) {
    const h = frames[i].hash + ':' + frames[i].hash2;
    if (last !== null && h === last) {
      holds[holds.length - 1]++;
    } else {
      uniq.push(i);
      holds.push(1);
      last = h;
    }
  }
  // holds 与 uniq 一一对应
  return { uniq, holds };
}

/**
 * 循环周期：找最小 p 使 ≥90% 的帧满足 hash[i] === hash[i+p]。
 * 片段可能内含多个循环，所以返回所有合格周期里最小的那个 + 匹配率；
 * 同时给出「最像循环的那几个周期」，用来判断素材到底是不是一次性的。
 */
export function findLoop(frames, minRatio = 0.9) {
  const n = frames.length;
  const hashes = frames.map((f) => f.hash + ':' + f.hash2);
  const cands = [];
  for (let p = 1; p <= Math.floor(n / 2); p++) {
    let ok = 0, total = 0;
    for (let i = 0; i + p < n; i++) { total++; if (hashes[i] === hashes[i + p]) ok++; }
    const ratio = total ? ok / total : 0;
    if (ratio > 0.05) cands.push({ periodFrames: p, matchRatio: +ratio.toFixed(4), loops: +(n / p).toFixed(2) });
  }
  cands.sort((a, b) => b.matchRatio - a.matchRatio || a.periodFrames - b.periodFrames);
  const best = cands.find((c) => c.matchRatio >= minRatio) || null;
  return { loop: best, bestCandidate: cands[0] || null, top: cands.slice(0, 5) };
}
