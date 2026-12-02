#!/usr/bin/env node
/**
 * 生成 core/clip-catalog.js —— 45 段素材的实测时长/帧数。
 *
 * 为什么要有这一步：
 *   演出编排器需要一个**可信的时基**。以前 `core/pose.js` 的 DURATION_HINTS 是手填的，
 *   站岗片真实 10042ms 却按 9800ms 重播，每次都可能多露 0.76s 待机闪回；改素材后也无人发现。
 *   这里直接从 webm 容器里量，写进 core/（纯常量，零 IO），再用测试反向校验：
 *   素材一变、目录没重建 → 测试红。
 *
 * 用法：
 *   node scripts/build-clip-catalog.mjs           # 生成
 *   node scripts/build-clip-catalog.mjs --check   # 只比对（不一致退出码 1），给门禁用
 */

import { readdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readWebmMeta } from './webm-meta.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CHAR = JSON.parse(readFileSync(join(ROOT, 'config', 'character.json'), 'utf8'));
const ANIM_DIR = join(ROOT, 'pet', `${CHAR.name}-animation`);
const OUT = join(ROOT, 'core', 'clip-catalog.js');

function collect() {
  const files = readdirSync(ANIM_DIR).filter((f) => f.endsWith('.webm')).sort((a, b) => a.localeCompare(b, 'zh'));
  const ms = {};
  const frames = {};
  for (const f of files) {
    const name = f.slice(0, -'.webm'.length);
    const meta = readWebmMeta(join(ANIM_DIR, f));
    if (!meta.durationMs) throw new Error(`读不到时长：${f}`);
    ms[name] = meta.durationMs;
    frames[name] = meta.frames;
  }
  return { ms, frames };
}

function render({ ms, frames }) {
  const rows = Object.keys(ms)
    .map((k) => `  ${JSON.stringify(k)}: ${ms[k]},`)
    .join('\n');
  const frameRows = Object.keys(frames)
    .map((k) => `  ${JSON.stringify(k)}: ${frames[k]},`)
    .join('\n');
  return `/**
 * 片段实测目录 —— **自动生成，勿手改**。
 *
 * 来源：${CHAR.name}-animation/*.webm 的容器实测（scripts/webm-meta.mjs，不解码、不依赖 ffmpeg）。
 * 重新生成：node scripts/build-clip-catalog.mjs
 * 反向校验：test/core/clip-catalog.test.mjs（素材改了但没重建 → 红）
 */

/** 片段名 → 时长（毫秒，容器 Duration × TimecodeScale） */
export const CLIP_MS = Object.freeze({
${rows}
});

/** 片段名 → 帧数（用来发现"时长没变但被重编"的素材） */
export const CLIP_FRAMES = Object.freeze({
${frameRows}
});

/** 查一段片的时长；未知返回 null（编排器必须把 null 当"拒绝投递"，不许猜）。 */
export function clipMs(name) {
  return Object.prototype.hasOwnProperty.call(CLIP_MS, name) ? CLIP_MS[name] : null;
}

/** 反查：这段片名在目录里吗（换角色/换素材后先看这里） */
export function hasClip(name) {
  return clipMs(name) !== null;
}
`;
}

const { ms, frames } = collect();
const text = render({ ms, frames });

if (process.argv.includes('--check')) {
  const current = existsSync(OUT) ? readFileSync(OUT, 'utf8') : '';
  if (current !== text) {
    console.error('[clip-catalog] 目录与素材不一致，请运行 node scripts/build-clip-catalog.mjs');
    process.exitCode = 1;
  } else {
    console.log(`[clip-catalog] OK：${Object.keys(ms).length} 段`);
  }
} else {
  writeFileSync(OUT, text, 'utf8');
  console.log(`[clip-catalog] 已生成 ${Object.keys(ms).length} 段 → core/clip-catalog.js`);
}
