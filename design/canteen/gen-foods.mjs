#!/usr/bin/env node
/**
 * design/canteen/gen-foods.mjs —— 批量生成 12 张食堂食材插画（Seedream，设计期工具）
 *
 * 用法：
 *   node design/canteen/gen-foods.mjs                 # 只补缺（generated/food-*.jpg 不存在才生成）
 *   node design/canteen/gen-foods.mjs --force         # 全部重出
 *   node design/canteen/gen-foods.mjs --only food-corn,drink-tea
 *
 * 与 gen.mjs 共用同一套画风前缀；并发 4，失败重试 2 次。生成后由
 * design/canteen/build-assets.mjs 统一裁切/压缩到 assets/canteen/food/。
 */
import { readFile, writeFile, mkdir, access } from 'node:fs/promises';
import { constants as FS } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, '..', '..');
const outDir = join(here, 'generated');
const args = process.argv.slice(2);
const onlyIdx = args.indexOf('--only');
const only = onlyIdx >= 0 ? new Set(String(args[onlyIdx + 1] || '').split(',').filter(Boolean)) : null;
const force = args.includes('--force');
const CONCURRENCY = 4;
const RETRIES = 2;

const BASE = 'https://ark.cn-beijing.volces.com/api/v3';
const MODEL = 'doubao-seedream-5-0-pro-260628';
const STYLE = [
  '2D 平涂卡通游戏插画，手绘厚涂纸面质感，统一深棕色粗描边（约 4px，粗细均匀），色块干净、扁平，只在必要处加极轻的柔和渐变。',
  '整体是黄昏暖光、奶油色与胡桃木色为主，低饱和但干净、治愈、有烟火气。',
  '画面里不出现任何文字、字母、数字、招牌、logo、水印、边框。',
].join('');

async function readKey() {
  if (process.env.ARK_IMAGE_KEY) return process.env.ARK_IMAGE_KEY.trim();
  for (const p of ['D:/pet/.ark-image-key', join(process.env.USERPROFILE || '', '.ark-image-key')]) {
    try { const t = (await readFile(p, 'utf8')).trim(); if (t) return t; } catch { /* next */ }
  }
  throw new Error('缺少 ARK_IMAGE_KEY');
}

async function exists(p) { try { await access(p, FS.F_OK); return true; } catch { return false; } }

async function genOne(key, job, attempt = 0) {
  const out = join(outDir, job.name + '.jpg');
  if (!force && await exists(out)) { console.log('skip ' + job.name + '（已存在）'); return; }
  const body = { model: MODEL, prompt: STYLE + '\n\n' + job.prompt, size: '1024x1024', response_format: 'url', watermark: false };
  try {
    const r = await fetch(BASE + '/images/generations', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
      body: JSON.stringify(body),
    });
    const text = await r.text();
    if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + text.slice(0, 300));
    const j = JSON.parse(text);
    const url = j && j.data && j.data[0] && j.data[0].url;
    if (!url) throw new Error('没有返回图片');
    const img = await fetch(url);
    const buf = Buffer.from(await img.arrayBuffer());
    await writeFile(out, buf);
    console.log('✓ ' + job.name + '  ' + Math.round(buf.length / 1024) + 'KB');
  } catch (err) {
    if (attempt < RETRIES) {
      console.warn('… ' + job.name + ' 重试 ' + (attempt + 2) + '/' + (RETRIES + 2) + '：' + String(err.message || err).slice(0, 160));
      await new Promise((r) => setTimeout(r, 2500 * (attempt + 1)));
      return genOne(key, job, attempt + 1);
    }
    console.error('✗ ' + job.name + ' 失败：' + String(err.message || err).slice(0, 300));
    throw err;
  }
}

const jobs = JSON.parse(await readFile(join(here, 'foods.json'), 'utf8')).filter((j) => !only || only.has(j.name));
const key = await readKey();
await mkdir(outDir, { recursive: true });
let next = 0;
async function worker() {
  while (next < jobs.length) {
    const job = jobs[next++];
    try { await genOne(key, job); } catch { /* 记下失败，继续其余；最后统一看缺图 */ }
  }
}
await Promise.all(Array.from({ length: Math.min(CONCURRENCY, jobs.length) }, () => worker()));
const missing = [];
for (const j of jobs) if (!await exists(join(outDir, j.name + '.jpg'))) missing.push(j.name);
if (missing.length) { console.error('缺图：' + missing.join(', ')); process.exit(1); }
console.log('全部完成：' + jobs.length + ' 张');
