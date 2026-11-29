#!/usr/bin/env node
/**
 * regen-meme.mjs —— 表情包「左脸灰色脏污」的检测 / 重绘 / 合成 / 验收一体工具
 *
 * 背景：2026-11-29 用户反馈"很多插图的猪脸左侧有渲染错误的灰色脏污"。
 * 定性结论是**素材本身脏**：污痕是烘焙进 RGB 的实心灰（核心 167,164,165，A=255，彩度 3），
 * 干净腮红是 217,154,156（彩度 63）—— 调 alpha / 滤镜 / 层叠都无效。
 *
 * 为什么不能一把梭（每一步都是踩出来的）：
 *   · 只按"低彩度灰"抓 → 把整片鲨鱼头套当污渍（头套本来就是灰的）
 *   · 加"周围是粉色"   → 把左鳍白高光、脚部阴影当污渍（正常美术）
 *   · 选"最大的粉色连通域"当脸 → 选成了身体（身体 16240px > 脸 13895px），要按"含腮红最多"选
 *   · 加"脸凸包"       → 眼睛高光在凸包内部，照样误报（委屈.png 会被画一条粉色横条到眼睛上）
 *     → 最终用「局部亮度方差 + 暗像素占比」区分：污痕在平滑粉底上（std 10~33 / 暗 0~0.06），
 *       眼睛高光紧贴深色瞳孔（std 57~59 / 暗 0.16~0.19）
 *   · 整图重绘会**删掉配文**（提示词"不要添加文字"被理解成"去掉文字"）
 *     → 所以只用重绘图里"左脸颊那一小块"与原图合成，区域外一个字节不动
 *   · 图生图的**宽高比是硬约束**：用错比例（把 0.75 的图送进 0.54 的画布）构图会被重排，
 *     漂移 47%、不透明像素少 30%
 *
 * 用法：
 *   node scripts/regen-meme.mjs --check  [文件或目录…]        # 只检测，不联网
 *   node scripts/regen-meme.mjs --models                      # 列出账号可用的图像模型
 *   node scripts/regen-meme.mjs --in <png> [--install]        # 检测 → 重绘 → 合成 → 验收
 *   node scripts/regen-meme.mjs --in <目录> [--install]       # 只处理有检出的文件
 *
 * 选项：
 *   --model <id>     Seedream 模型（默认见 DEFAULT_MODEL；未开通时用 --models 查）
 *   --out <png>      输出路径（单文件时；没给就写在同目录 <名字>.fixed.png）
 *   --install        先写 <文件>.bak-<时间戳>，再覆盖原文件
 *   --grow N         替换区膨胀像素（默认 7，盖住污痕的过渡边）
 *   --feather N      贴片羽化像素（默认 5）
 *   --json           机器可读输出
 *
 * 密钥：环境变量 ARK_API_KEY，或 ~/.ark-key 里一行。**不要写进仓库**。
 *
 * 退出码：0 成功/无检出；1 API 或验收失败；2 用法/密钥问题。
 */
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync, mkdirSync, copyFileSync } from 'node:fs';
import { inflateSync, deflateSync } from 'node:zlib';
import { dirname, join, basename, extname } from 'node:path';
import { homedir } from 'node:os';

const BASE = 'https://ark.cn-beijing.volces.com/api/v3';
const DEFAULT_MODEL = 'doubao-seedream-5-0-pro-260628';

// ─────────────────────────────────────────────────────────────── PNG 读写
const crcTable = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c; }
  return t;
})();
const crc32 = (b) => { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = crcTable[(c ^ b[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
const pngChunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};
function decodePng(path) { return decodePngBuffer(readFileSync(path), path); }
function decodePngBuffer(b, label = '(buffer)') {
  const w = b.readUInt32BE(16), h = b.readUInt32BE(20);
  const depth = b[24], ctype = b[25], interlace = b[28];
  if (depth !== 8 || ctype !== 6 || interlace !== 0) {
    throw new Error(`${label}: 只支持 8bit RGBA 非交错 PNG（实际 depth=${depth} type=${ctype} interlace=${interlace}）`);
  }
  let o = 8; const idat = [];
  while (o < b.length) {
    const len = b.readUInt32BE(o);
    const t = b.toString('ascii', o + 4, o + 8);
    if (t === 'IDAT') idat.push(b.subarray(o + 8, o + 8 + len));
    o += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const bpp = 4, stride = w * bpp;
  const out = Buffer.alloc(stride * h);
  let p = 0;
  for (let y = 0; y < h; y++) {
    const ft = raw[p++];
    const row = raw.subarray(p, p + stride); p += stride;
    const cur = out.subarray(y * stride, (y + 1) * stride);
    const prev = y > 0 ? out.subarray((y - 1) * stride, y * stride) : null;
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? cur[i - bpp] : 0;
      const bU = prev ? prev[i] : 0;
      const c = (prev && i >= bpp) ? prev[i - bpp] : 0;
      let v = row[i];
      if (ft === 1) v += a;
      else if (ft === 2) v += bU;
      else if (ft === 3) v += (a + bU) >> 1;
      else if (ft === 4) {
        const pa = Math.abs(bU - c), pb = Math.abs(a - c), pc = Math.abs(a + bU - 2 * c);
        v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? bU : c);
      }
      cur[i] = v & 0xFF;
    }
  }
  return { w, h, data: out };
}
function encodePng(w, h, data) {
  const stride = w * 4;
  const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (stride + 1)] = 0; data.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride); }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
    pngChunk('IHDR', ihdr), pngChunk('IDAT', deflateSync(raw, { level: 9 })), pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// ─────────────────────────────────────────────────────────────── 检测器
export const DETECT_OPTS = {
  satMax: 26,      // 自身彩度上限（灰）
  blurMin: 26,     // 周围 12px 窗口的彩度均值下限（说明它躺在粉色里）
  blurR: 12,
  lumMin: 120, lumMax: 220,   // 中亮：排除深描边与头套白边(lum≈242)
  edgeMin: 3,      // 离透明轮廓至少 3px：排除描边抗锯齿
  minArea: 60,
  hullMargin: 12,  // 脸凸包容差
  stdMax: 40,      // 局部亮度标准差上限（平滑粉底）
  darkMax: 0.10,   // 窗口里暗像素(lum<100)占比上限（排除紧贴瞳孔的眼睛高光）
};

/**
 * 找「压在粉色上的灰斑」。
 * @returns {{mask:Uint8Array, n:number, bbox:object|null, faceish:Uint8Array, faceCenterX:number}}
 */
export function detectSmudge(img, opts = {}) {
  const o = { ...DETECT_OPTS, ...opts };
  const { w, h, data } = img;
  const N = w * h;

  const sat = new Float32Array(N), lum = new Float32Array(N), opaque = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
    sat[i] = Math.max(r, g, b) - Math.min(r, g, b);
    lum[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    opaque[i] = data[i * 4 + 3] >= 250 ? 1 : 0;
  }

  // 积分图：窗口饱和度均值
  const S = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    S[(y + 1) * (w + 1) + (x + 1)] = sat[y * w + x] + S[y * (w + 1) + (x + 1)] + S[(y + 1) * (w + 1) + x] - S[y * (w + 1) + x];
  }
  const winMean = (x, y, R) => {
    const x0 = Math.max(0, x - R), y0 = Math.max(0, y - R);
    const x1 = Math.min(w - 1, x + R), y1 = Math.min(h - 1, y + R);
    const s = S[(y1 + 1) * (w + 1) + (x1 + 1)] - S[y0 * (w + 1) + (x1 + 1)] - S[(y1 + 1) * (w + 1) + x0] + S[y0 * (w + 1) + x0];
    return s / ((x1 - x0 + 1) * (y1 - y0 + 1));
  };

  // 到透明轮廓的距离
  const distEdge = new Int16Array(N).fill(9999);
  const dq = [];
  for (let i = 0; i < N; i++) if (!opaque[i]) { distEdge[i] = 0; dq.push(i); }
  for (let qi = 0; qi < dq.length; qi++) {
    const idx = dq[qi], x = idx % w, y = (idx / w) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const ni = yy * w + xx;
      if (distEdge[ni] > distEdge[idx] + 1) { distEdge[ni] = distEdge[idx] + 1; dq.push(ni); }
    }
  }

  // 脸：皮肤粉连通域里「含腮红最多」的那一块（不能选最大——身体更大）
  const skin = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    if (opaque[i] && data[i * 4] >= 190 && (data[i * 4] - data[i * 4 + 1]) >= 32) skin[i] = 1;
  }
  const sSeen = new Uint8Array(N);
  let bestPts = null, bestBlush = -1;
  for (let s0 = 0; s0 < N; s0++) {
    if (!skin[s0] || sSeen[s0]) continue;
    const st = [s0]; sSeen[s0] = 1; const pts = [];
    let blush = 0;
    while (st.length) {
      const idx = st.pop(); pts.push(idx);
      if (sat[idx] >= 55) blush++;
      const x = idx % w, y = (idx / w) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const ni = yy * w + xx;
        if (skin[ni] && !sSeen[ni]) { sSeen[ni] = 1; st.push(ni); }
      }
    }
    if (blush > bestBlush) { bestBlush = blush; bestPts = pts; }
  }
  const hull = (() => {
    if (!bestPts) return [];
    const pts = bestPts.map((i) => [i % w, (i / w) | 0]);
    pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cross = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
    const lower = [];
    for (const p of pts) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop(); lower.push(p); }
    const upper = [];
    for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop(); upper.push(p); }
    lower.pop(); upper.pop();
    return lower.concat(upper);
  })();
  const nearHull = (qx, qy, margin) => {
    if (hull.length < 3) return false;
    let isIn = false;
    for (let i = 0, j = hull.length - 1; i < hull.length; j = i++) {
      const [xi, yi] = hull[i], [xj, yj] = hull[j];
      if (((yi > qy) !== (yj > qy)) && (qx < ((xj - xi) * (qy - yi)) / (yj - yi) + xi)) isIn = !isIn;
    }
    if (isIn) return true;
    for (let i = 0, j = hull.length - 1; i < hull.length; j = i++) {
      const [ax, ay] = hull[j], [bx, by] = hull[i];
      const vx = bx - ax, vy = by - ay;
      const len2 = vx * vx + vy * vy || 1;
      let t = ((qx - ax) * vx + (qy - ay) * vy) / len2;
      t = Math.max(0, Math.min(1, t));
      const dx = qx - (ax + t * vx), dy = qy - (ay + t * vy);
      if (dx * dx + dy * dy <= margin * margin) return true;
    }
    return false;
  };
  let fx0 = w, fx1 = -1;
  for (const p of (bestPts || [])) { const x = p % w; if (x < fx0) fx0 = x; if (x > fx1) fx1 = x; }
  const faceCenterX = bestPts ? (fx0 + fx1) / 2 : w / 2;

  // 种子
  const seed = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    if (!opaque[i] || distEdge[i] < o.edgeMin) continue;
    if (sat[i] > o.satMax || lum[i] < o.lumMin || lum[i] > o.lumMax) continue;
    const x = i % w, y = (i / w) | 0;
    if (winMean(x, y, o.blurR) < o.blurMin) continue;
    seed[i] = 1;
  }

  // 连通域 + 三重收口（面积 / 在脸附近 / 局部是平滑粉底）
  const keep = new Uint8Array(N);
  const seen = new Uint8Array(N);
  let n = 0, minX = w, minY = h, maxX = -1, maxY = -1;
  for (let s0 = 0; s0 < N; s0++) {
    if (!seed[s0] || seen[s0]) continue;
    const st = [s0]; seen[s0] = 1; const comp = [];
    while (st.length) {
      const idx = st.pop(); comp.push(idx);
      const x = idx % w, y = (idx / w) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const ni = yy * w + xx;
        if (seed[ni] && !seen[ni]) { seen[ni] = 1; st.push(ni); }
      }
    }
    if (comp.length < o.minArea) continue;
    let cx = 0, cy = 0;
    for (const idx of comp) { cx += idx % w; cy += (idx / w) | 0; }
    cx /= comp.length; cy /= comp.length;
    if (!nearHull(cx, cy, o.hullMargin)) continue;
    // 局部平滑度
    const vals = [];
    for (let dy = -o.blurR; dy <= o.blurR; dy++) {
      const yy = Math.round(cy) + dy; if (yy < 0 || yy >= h) continue;
      for (let dx = -o.blurR; dx <= o.blurR; dx++) {
        const xx = Math.round(cx) + dx; if (xx < 0 || xx >= w) continue;
        vals.push(lum[yy * w + xx]);
      }
    }
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    const std = Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length);
    const dark = vals.filter((v) => v < 100).length / vals.length;
    if (std > o.stdMax || dark > o.darkMax) continue;
    for (const idx of comp) {
      keep[idx] = 1; n++;
      const x = idx % w, y = (idx / w) | 0;
      if (x < minX) minX = x; if (y < minY) minY = y; if (x > maxX) maxX = x; if (y > maxY) maxY = y;
    }
  }

  // 合成时允许取色的像素（脸的粉色，不含深描边/白边）
  const faceish = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    if (!opaque[i] || keep[i]) continue;
    if (sat[i] >= 22 && (data[i * 4] - data[i * 4 + 1]) >= 24 && lum[i] >= 150) faceish[i] = 1;
  }
  return { mask: keep, n, bbox: n ? { minX, minY, maxX, maxY } : null, faceish, faceCenterX };
}

// ─────────────────────────────────────────────────────────────── 缩放（Catmull-Rom）
function resizeBicubic(src, dw, dh) {
  const out = Buffer.alloc(dw * dh * 4);
  const sx = src.w / dw, sy = src.h / dh;
  const catmull = (t) => {
    const a = -0.5;
    if (t < 0) t = -t;
    if (t < 1) return ((a + 2) * t - (a + 3)) * t * t + 1;
    if (t < 2) return (((t - 5) * t + 8) * t - 4) * a;
    return 0;
  };
  const sample = (ch, fx, fy) => {
    const x0 = Math.floor(fx), y0 = Math.floor(fy);
    let sum = 0, wsum = 0;
    for (let j = -1; j <= 2; j++) {
      const yy = Math.min(src.h - 1, Math.max(0, y0 + j));
      const wy = catmull(fy - (y0 + j));
      for (let i = -1; i <= 2; i++) {
        const xx = Math.min(src.w - 1, Math.max(0, x0 + i));
        const wgt = wy * catmull(fx - (x0 + i));
        sum += src.data[(yy * src.w + xx) * 4 + ch] * wgt;
        wsum += wgt;
      }
    }
    return wsum ? sum / wsum : 0;
  };
  for (let y = 0; y < dh; y++) {
    const fy = Math.min(src.h - 1, Math.max(0, (y + 0.5) * sy - 0.5));
    for (let x = 0; x < dw; x++) {
      const fx = Math.min(src.w - 1, Math.max(0, (x + 0.5) * sx - 0.5));
      const di = (y * dw + x) * 4;
      for (let ch = 0; ch < 4; ch++) {
        out[di + ch] = Math.max(0, Math.min(255, Math.round(sample(ch, fx, fy))));
      }
    }
  }
  return { w: dw, h: dh, data: out };
}

// ─────────────────────────────────────────────────────────────── Seedream
function apiKey() {
  const env = process.env.ARK_API_KEY;
  if (env && env.trim()) return env.trim();
  for (const p of [join(homedir(), '.ark-key')]) {
    try { const v = readFileSync(p, 'utf8').trim(); if (v) return v; } catch { /* ignore */ }
  }
  return '';
}
async function ark(path, init = {}) {
  const key = apiKey();
  const r = await fetch(BASE + path, {
    ...init,
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', ...(init.headers || {}) },
  });
  const text = await r.text();
  let body = null;
  try { body = JSON.parse(text); } catch { body = { raw: text.slice(0, 400) }; }
  return { ok: r.ok, status: r.status, body };
}

/** 由输入尺寸推一个合法目标尺寸：长边 2048，总像素与宽高比都落在接口允许区间 */
function legalSize(w, h) {
  const LONG = 2048;
  let W, H;
  if (w >= h) { W = LONG; H = Math.round((h / w) * LONG / 2) * 2; }
  else { H = LONG; W = Math.round((w / h) * LONG / 2) * 2; }
  // 总像素夹到 [921600, 4624220]
  let px = W * H;
  if (px < 921600 || px > 4624220) {
    const k = Math.sqrt((px < 921600 ? 921600 : 4624220) / px);
    W = Math.round((W * k) / 2) * 2;
    H = Math.round((H * k) / 2) * 2;
  }
  return `${W}x${H}`;
}

const PROMPT = [
  '保持这张图的人物造型、表情、姿势、构图、线条粗细和配色完全不变；',
  '只把画面左侧脸颊上的灰色脏污去掉，恢复成与右侧对称的干净粉色腮红；',
  '不要添加文字、水印、阴影或任何新元素；背景保持透明。',
].join('');

async function regen(pngPath, { model, size }) {
  const mime = extname(pngPath).toLowerCase() === '.jpg' ? 'jpeg' : 'png';
  const dataUri = `data:image/${mime};base64,` + readFileSync(pngPath).toString('base64');
  const r = await ark('/images/generations', {
    method: 'POST',
    body: JSON.stringify({
      model, prompt: PROMPT, image: [dataUri], size,
      background: 'transparent', output_format: 'png', response_format: 'b64_json', watermark: false,
    }),
  });
  if (!r.ok) {
    const code = (r.body && r.body.error && r.body.error.code) || '';
    const msg = (r.body && r.body.error && r.body.error.message) || JSON.stringify(r.body).slice(0, 300);
    const err = new Error(`HTTP ${r.status} ${code} ${msg}`);
    err.code = code;
    throw err;
  }
  const d = (r.body.data || [])[0];
  if (!d || !d.b64_json) throw new Error('响应里没有 b64_json：' + JSON.stringify(r.body).slice(0, 300));
  return { buf: Buffer.from(d.b64_json, 'base64'), usage: r.body.usage || null, size: d.size, background: d.background };
}

// ─────────────────────────────────────────────────────────────── 合成 + 验收
function composite(A, B, det, { grow, feather }) {
  const { w, h } = A;
  const N = w * h;
  let m = det.mask;
  for (let k = 0; k < grow; k++) {
    const nx = new Uint8Array(N);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (!m[y * w + x]) continue;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        nx[yy * w + xx] = 1;
      }
    }
    m = nx;
  }
  const depth = new Int16Array(N).fill(9999);
  const q = [];
  for (let i = 0; i < N; i++) if (!m[i]) { depth[i] = 0; q.push(i); }
  for (let qi = 0; qi < q.length; qi++) {
    const idx = q[qi], x = idx % w, y = (idx / w) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const ni = yy * w + xx;
      if (depth[ni] > depth[idx] + 1) { depth[ni] = depth[idx] + 1; q.push(ni); }
    }
  }
  const out = Buffer.from(A.data);
  let touched = 0, skipped = 0;
  for (let i = 0; i < N; i++) {
    if (!m[i]) continue;
    if (B.data[i * 4 + 3] < 250) { skipped++; continue; }
    const a = Math.min(1, depth[i] / (feather + 1));
    for (let k = 0; k < 4; k++) out[i * 4 + k] = Math.round(A.data[i * 4 + k] * (1 - a) + B.data[i * 4 + k] * a);
    touched++;
  }
  return { img: { w, h, data: out }, touched, skipped, region: m };
}

function drift(A, B, region) {
  let inSum = 0, inN = 0, outMax = 0, outN = 0;
  for (let i = 0; i < A.w * A.h; i++) {
    if (A.data[i * 4 + 3] < 250 || B.data[i * 4 + 3] < 250) continue;
    const d = (Math.abs(A.data[i * 4] - B.data[i * 4]) + Math.abs(A.data[i * 4 + 1] - B.data[i * 4 + 1]) + Math.abs(A.data[i * 4 + 2] - B.data[i * 4 + 2])) / 3;
    if (region[i]) { inSum += d; inN++; } else { if (d > outMax) outMax = d; outN++; }
  }
  return { inMean: inN ? inSum / inN : 0, outMax };
}

// ─────────────────────────────────────────────────────────────── CLI
const argv = process.argv.slice(2);
const has = (f) => argv.includes(f);
const val = (f, d) => { const i = argv.indexOf(f); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const JSON_OUT = has('--json');
const opts = {
  model: val('--model', process.env.ARK_IMAGE_MODEL || DEFAULT_MODEL),
  out: val('--out', ''),
  install: has('--install'),
  grow: Number(val('--grow', 7)),
  feather: Number(val('--feather', 5)),
  size: val('--size', ''),
};

function expandInputs(list) {
  const out = [];
  for (const p of list) {
    if (!existsSync(p)) continue;
    if (statSync(p).isDirectory()) {
      // 跳过自己产出的东西，避免"批量跑一遍之后又把 .fixed 当输入再跑一遍"
      for (const f of readdirSync(p)) {
        if (!/\.png$/i.test(f)) continue;
        if (/\.(fixed|bak)/i.test(f) || /\.bak-/i.test(f)) continue;
        out.push(join(p, f));
      }
    } else out.push(p);
  }
  return out;
}

const restArgs = argv.filter((a, i) => !a.startsWith('--') && !(i > 0 && argv[i - 1].startsWith('--') && ['--model', '--out', '--grow', '--feather', '--size'].includes(argv[i - 1])));

if (has('--models')) {
  const r = await ark('/models');
  if (!r.ok) { console.error(`[x] 拉模型列表失败：HTTP ${r.status}`); process.exit(1); }
  const rows = (r.body.data || []).filter((m) => /image/i.test(String(m.domain)) || (m.modalities && (m.modalities.output_modalities || []).includes('image')));
  console.log('账号可用的图像生成模型：');
  for (const m of rows) console.log(`  ${m.id.padEnd(34)} status=${m.status}  domain=${m.domain}`);
  console.log('\n注意：status=Published 只表示模型在目录里上线，**不代表你的账号已开通**；');
  console.log('      真正调用若报 ModelNotOpen，去 Ark 控制台开通，或换一个。');
  process.exit(0);
}

const inputs = expandInputs(restArgs);
if (!inputs.length) {
  console.error('用法：');
  console.error('  node scripts/regen-meme.mjs --check <文件或目录…>        # 只检测，不联网');
  console.error('  node scripts/regen-meme.mjs --models                    # 看账号开通了哪些图像模型');
  console.error('  node scripts/regen-meme.mjs --in <png> [--install]      # 检测→重绘→合成→验收');
  console.error('  node scripts/regen-meme.mjs --in <目录> [--install]     # 只处理有检出的');
  console.error('');
  console.error('密钥：环境变量 ARK_API_KEY，或 ' + join(homedir(), '.ark-key') + ' 里一行。不要写进仓库。');
  process.exit(2);
}

if (!apiKey() && !has('--check')) {
  console.error('[x] 没有 ARK_API_KEY。任选一种（不要把 key 写进仓库）：');
  console.error("      [Environment]::SetEnvironmentVariable('ARK_API_KEY','<key>','User')");
  console.error('      或写入 ' + join(homedir(), '.ark-key'));
  process.exit(2);
}

if (has('--check')) {
  const rows = [];
  let bad = 0;
  for (const f of inputs) {
    let det;
    try { det = detectSmudge(decodePng(f)); } catch (e) { rows.push({ file: f, error: e.message }); bad++; continue; }
    rows.push({ file: basename(f), n: det.n, bbox: det.bbox });
    if (det.n) bad++;
  }
  if (JSON_OUT) console.log(JSON.stringify({ rows, flagged: bad }, null, 2));
  else {
    for (const r of rows) {
      if (r.error) { console.log(`  ? ${String(r.file).padEnd(20)} ${r.error}`); continue; }
      const tag = r.n ? '✗' : '✓';
      const detail = r.n ? `${r.n}px @ ${r.bbox.minX},${r.bbox.minY}-${r.bbox.maxX},${r.bbox.maxY}` : '干净';
      console.log(`  ${tag} ${r.file.padEnd(20)} ${detail}`);
    }
    console.log(`\n检出 ${bad} / ${rows.length} 个文件有污痕`);
  }
  process.exit(bad ? 1 : 0);
}

let failed = 0;
for (const f of inputs) {
  const A = decodePng(f);
  const det = detectSmudge(A);
  if (!det.n) { console.log(`— ${basename(f)}：无检出，跳过`); continue; }
  const size = opts.size || legalSize(A.w, A.h);
  console.log(`■ ${basename(f)}  ${A.w}x${A.h}  污痕 ${det.n}px @ ${det.bbox.minX},${det.bbox.minY}-${det.bbox.maxX},${det.bbox.maxY}`);
  console.log(`  模型 ${opts.model}  目标尺寸 ${size}`);

  let gen;
  try {
    gen = await regen(f, { model: opts.model, size });
  } catch (e) {
    console.error(`  ✗ 生成失败：${e.message}`);
    if (e.code === 'ModelNotOpen') console.error('    该模型未在该账号开通；用 --models 看可用的，或去 Ark 控制台开通。');
    failed++;
    continue;
  }
  const G = decodePngBuffer(gen.buf, '(生成结果)');
  const B = resizeBicubic(G, A.w, A.h);
  const comp = composite(A, B, det, opts);
  const dr = drift(A, comp.img, comp.region);

  const outPath = opts.out && inputs.length === 1
    ? opts.out
    : (opts.install ? f : join(dirname(f), basename(f, '.png') + '.fixed.png'));

  const after = detectSmudge(comp.img);
  const okResidual = after.n === 0;
  const okOutside = dr.outMax <= 1;
  console.log(`  合成：替换 ${comp.touched}px（跳过 ${comp.skipped}）  区域外最大差异 ${dr.outMax}`);
  console.log(`  验收：污痕残余 ${after.n}px ${okResidual ? '✓' : '✗'}   区域外零改动 ${okOutside ? '✓' : '✗'}   区内平均差异 ${dr.inMean.toFixed(1)}`);

  if (!okResidual || !okOutside) {
    console.error('  ✗ 验收未过，不写文件');
    failed++;
    continue;
  }
  if (opts.install) {
    const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 15);
    copyFileSync(f, `${f}.bak-${stamp}`);
    console.log(`  备份 ${basename(f)}.bak-${stamp}`);
  }
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, encodePng(comp.img.w, comp.img.h, comp.img.data));
  console.log(`  ✓ 写出 ${outPath}  (${(statSync(outPath).size / 1024).toFixed(1)} KB)`);
}

process.exitCode = failed ? 1 : 0;
