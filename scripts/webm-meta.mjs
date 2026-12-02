/**
 * 纯 Node 读 WebM(EBML) 元信息：时长 + 帧数。
 *
 * 为什么要它：演出编排器的单一时基必须建立在**素材实测**上。
 * 历史上 `core/pose.js` 的 DURATION_HINTS 是手填的，站岗片真实 10042ms 却按 9800ms 重播，
 * 每晚一拍就多露最多 0.76s 的待机闪回。这里只读容器头（Info/Duration + 每个 Block 计数），
 * 不解码、不依赖 ffmpeg，45 段素材毫秒级跑完。
 */

import { readFileSync } from 'node:fs';

const IDS = {
  '1A45DFA3': 'EBML', '18538067': 'Segment', '114D9B74': 'SeekHead', '1549A966': 'Info',
  '1654AE6B': 'Tracks', '1F43B675': 'Cluster', 'A0': 'BlockGroup', 'A1': 'Block',
  'A3': 'SimpleBlock', 'E7': 'Timestamp', '2AD7B1': 'TimecodeScale', '4489': 'Duration',
  '1254C367': 'Tags', '1C53BB6B': 'Cues', 'EC': 'Void',
};

/** 读 EBML 变长整数；id 保留 marker 位，size 去掉 marker 位并识别「未知长度」。 */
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
    out.push({ name: IDS[id.value.toString(16).toUpperCase()] || '', bodyStart, bodyEnd });
    pos = bodyEnd;
  }
  return out;
}

function readUint(buf, from, to) {
  let v = 0;
  for (let i = from; i < to; i++) v = v * 256 + buf[i];
  return v;
}

function readFloat(buf, from, to) {
  if (to - from === 4) return buf.readFloatBE(from);
  if (to - from === 8) return buf.readDoubleBE(from);
  return null;
}

/**
 * @param {string} file
 * @returns {{durationMs: number|null, frames: number, timecodeScaleNs: number}}
 */
export function readWebmMeta(file) {
  const buf = readFileSync(file);
  let timecodeScaleNs = 1_000_000;   // Matroska 默认 1ms
  let durationTicks = null;
  let frames = 0;

  for (const top of children(buf, 0, buf.length)) {
    if (top.name !== 'Segment') continue;
    for (const seg of children(buf, top.bodyStart, top.bodyEnd)) {
      if (seg.name === 'Info') {
        for (const info of children(buf, seg.bodyStart, seg.bodyEnd)) {
          if (info.name === 'TimecodeScale') timecodeScaleNs = readUint(buf, info.bodyStart, info.bodyEnd);
          if (info.name === 'Duration') durationTicks = readFloat(buf, info.bodyStart, info.bodyEnd);
        }
      }
      if (seg.name === 'Cluster') {
        for (const c of children(buf, seg.bodyStart, seg.bodyEnd)) {
          if (c.name === 'BlockGroup' || c.name === 'SimpleBlock') frames++;
        }
      }
    }
  }

  const durationMs = Number.isFinite(durationTicks)
    ? Math.round((durationTicks * timecodeScaleNs) / 1e6)
    : null;
  return { durationMs, frames, timecodeScaleNs };
}

if (process.argv[1] && import.meta.url === (await import('node:url')).pathToFileURL(process.argv[1]).href) {
  const files = process.argv.slice(2);
  for (const f of files) {
    try {
      const m = readWebmMeta(f);
      console.log(JSON.stringify({ file: f, ...m }));
    } catch (e) {
      console.error(JSON.stringify({ file: f, error: String(e && e.message) }));
      process.exitCode = 1;
    }
  }
}
