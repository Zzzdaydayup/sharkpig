/**
 * WebM(EBML) 里的 VP9 alpha 体检：量每帧 alpha 平面的字节量。
 *
 * 为什么需要它：
 *   2026-11-28 生成「吃什么-舔嘴回味-短」时，是从已有成品 webm 裁一段再编码的。
 *   ffmpeg 解不出 VP9 的 alpha 平面（解码器只输出 yuv420p），于是编码器把 alpha 写成了
 *   **整帧不透明的占位平面**：文件结构上依然 alpha_mode=1，浏览器却看到一整块绿幕。
 *   ffprobe 只报标签、不报 alpha 有没有内容，所以只能看字节量：
 *   真抠像的 alpha 每帧几百~几千字节且随动作变化；占位 alpha 每帧只有二十几字节且几乎恒定。
 *
 * 不做解码：只按 EBML 结构走 BlockGroup → BlockAdditions → BlockMore → BlockAddID=1。
 */

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const IDS = {
  '1A45DFA3': 'EBML', '18538067': 'Segment', '114D9B74': 'SeekHead', '1549A966': 'Info',
  '1654AE6B': 'Tracks', '1F43B675': 'Cluster', 'A0': 'BlockGroup', 'A1': 'Block',
  'A3': 'SimpleBlock', '75A1': 'BlockAdditions', 'A6': 'BlockMore', 'EE': 'BlockAddID',
  'A5': 'BlockAdditional', 'E7': 'Timestamp', 'AE': 'TrackEntry', 'E0': 'Video',
  '53C0': 'AlphaMode', '1254C367': 'Tags', '1C53BB6B': 'Cues',
};
const MASTERS = new Set(['EBML', 'Segment', 'SeekHead', 'Info', 'Tracks', 'Cluster', 'BlockGroup',
  'BlockAdditions', 'BlockMore', 'TrackEntry', 'Video', 'Tags', 'Cues']);

/** 读一个 EBML 变长整数；id 保留 marker 位，size 去掉 marker 位并识别「未知长度」（全 1）。 */
function readVint(buf, pos, keepMarker = false) {
  const first = buf[pos];
  if (first === undefined) return null;
  let len = 1;
  for (let i = 0; i < 8; i++) if (first & (0x80 >> i)) { len = i + 1; break; }
  if (pos + len > buf.length) return null;
  let value = keepMarker ? first : first & (0xff >> len);
  for (let i = 1; i < len; i++) value = value * 256 + buf[pos + i];
  const unknownSize = !keepMarker && value === 2 ** (7 * len) - 1;
  return { len, value, unknownSize };
}

function readUint(buf, from, to) {
  let v = 0;
  for (let i = from; i < to; i++) v = v * 256 + buf[i];
  return v;
}

/** 枚举 [start,end) 内的直接子元素。 */
function children(buf, start, end) {
  const out = [];
  let pos = start;
  while (pos < end) {
    const id = readVint(buf, pos, true);
    if (!id) break;
    const size = readVint(buf, pos + id.len);
    if (!size) break;
    const bodyStart = pos + id.len + size.len;
    if (bodyStart > end) break;
    const bodyEnd = size.unknownSize ? end : Math.min(end, bodyStart + size.value);
    if (bodyEnd <= pos) break;
    const idHex = id.value.toString(16).toUpperCase();
    out.push({ name: IDS[idHex] || idHex, bodyStart, bodyEnd });
    pos = bodyEnd;
  }
  return out;
}

/**
 * @param {string} file
 * @returns {{frames:number, alphaFrames:number, alphaBytes:number, alphaMin:number|null,
 *            alphaMax:number|null, alphaBytesPerFrame:number, opaque:boolean}}
 */
export function scanWebmAlpha(file) {
  const buf = readFileSync(file);
  const sizes = [];
  let frames = 0;

  for (const top of children(buf, 0, buf.length)) {
    if (top.name !== 'Segment') continue;
    for (const seg of children(buf, top.bodyStart, top.bodyEnd)) {
      if (seg.name !== 'Cluster') continue;
      for (const block of children(buf, seg.bodyStart, seg.bodyEnd)) {
        if (block.name !== 'BlockGroup') continue;
        frames++;
        const additions = children(buf, block.bodyStart, block.bodyEnd)
          .find((c) => c.name === 'BlockAdditions');
        if (!additions) continue;
        for (const more of children(buf, additions.bodyStart, additions.bodyEnd)) {
          if (more.name !== 'BlockMore') continue;
          const kids = children(buf, more.bodyStart, more.bodyEnd);
          const addId = kids.find((c) => c.name === 'BlockAddID');
          const add = kids.find((c) => c.name === 'BlockAdditional');
          if (!addId || !add) continue;
          if (readUint(buf, addId.bodyStart, addId.bodyEnd) !== 1) continue;
          sizes.push(add.bodyEnd - add.bodyStart);
        }
      }
    }
  }

  sizes.sort((a, b) => a - b);
  const alphaBytes = sizes.reduce((s, x) => s + x, 0);
  const alphaFrames = sizes.length;
  const alphaBytesPerFrame = alphaFrames ? +(alphaBytes / alphaFrames).toFixed(1) : 0;
  const alphaMax = sizes.length ? sizes[sizes.length - 1] : null;
  // 判据取「最大一帧」而不是均值：占位 alpha 每帧都只有二十几字节；
  // 而只要真有一块透明区域，压缩后的 mask 最少也要几百字节。
  const opaque = frames > 0 && (alphaFrames < frames || (alphaMax ?? 0) < 200);
  return { frames, alphaFrames, alphaBytes, alphaMin: sizes[0] ?? null, alphaMax, alphaBytesPerFrame, opaque };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.argv[2];
  if (!file) {
    console.error('用法: node scripts/webm-alpha.mjs <file.webm>');
    process.exit(2);
  }
  const r = scanWebmAlpha(file);
  console.log(JSON.stringify({ file, ...r }, null, 2));
  process.exit(r.opaque ? 1 : 0);
}
