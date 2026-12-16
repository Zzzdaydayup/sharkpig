#!/usr/bin/env node
/** 小工具：把 preview.mjs --dump 的 JSON 读成纸片边界表，便于查重叠。用法：node boxes.mjs dump.txt */
import { readFileSync } from 'node:fs';
const buf = readFileSync(process.argv[2]);
const raw = (buf[0] === 0xff && buf[1] === 0xfe ? buf.toString('utf16le') : buf.toString('utf8')).replace(/^\uFEFF/, '');
const line = raw.split('\n').find((l) => l.trim().startsWith('{')) || '{}';
const j = JSON.parse(line);
const st = j.stage || { x: 0, y: 0, w: 1, h: 1 };
console.log(`stage ${Math.round(st.w)}x${Math.round(st.h)} @ ${Math.round(st.x)},${Math.round(st.y)}  (vw ${j.vw} vh ${j.vh})`);
if (j.thread) console.log('thread', JSON.stringify(j.thread));
for (const p of j.pieces || []) {
  if (!/card|note|reply|ticket|copy|clue|postmark|leaf/.test(p.id)) continue;
  console.log(p.id.padEnd(18), `x=${String(p.x).padStart(4)} y=${String(p.y).padStart(4)} w=${String(p.w).padStart(3)} h=${String(p.h).padStart(3)}`,
    ` [${Math.round((p.x - st.x) / st.w * 1000)},${Math.round((p.y - st.y) / st.h * 1000)} → ${Math.round((p.x + p.w - st.x) / st.w * 1000)},${Math.round((p.y + p.h - st.y) / st.h * 1000)}]`);
}
