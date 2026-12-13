#!/usr/bin/env node
/**
 * design/scene/gen-city-photos.mjs —— 给 100 座城市各生成一张专属旅行照片
 *
 * 为什么：相册/明信片/行程结果里的"照片"现在是 4 个程序化模板（山/水/城/寺）套大洲色板，
 * 100 城共用。这一轮让每座城有自己的画。
 *
 * 产物：assets/travel/photos/<cityId>.jpg（1024×640，横向）
 * 行为：已存在则跳过（可断点续跑）；并发 4；失败重试 2 次；最后打印缺失清单。
 *
 * 用法：
 *   node design/scene/gen-city-photos.mjs                 # 全量补齐
 *   node design/scene/gen-city-photos.mjs --only chengdu,kyoto
 *   node design/scene/gen-city-photos.mjs --force          # 重生成
 */
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');
const outDir = join(root, 'assets/travel/photos');

const BASE = 'https://ark.cn-beijing.volces.com/api/v3';
const MODEL = 'doubao-seedream-5-0-pro-260628';
// Seedream 要求面积 ≥ 921600 像素；1280×800 刚好够，也贴近照片的 1.6 比例
const SIZE = '1280x800';
const CONCURRENCY = 4;

const args = process.argv.slice(2);
const onlyIdx = args.indexOf('--only');
const only = onlyIdx >= 0 ? new Set(args[onlyIdx + 1].split(',').map((s) => s.trim())) : null;
const force = args.includes('--force');

// 画风前缀：和旅行场景/角色同一套（2D 平涂 + 深色描边 + 暖色）
const STYLE = [
  '一张旅行明信片插画，横向构图。',
  '2D 平涂卡通，手绘矢量质感，统一的深棕色细描边，扁平色块，极轻的渐变。',
  '暖色调：奶油色天空、浅绿、赭石与砖红，黄昏前或清晨的柔和光线。',
  '画面主体是这座城市最有辨识度的街区/地标/风景，前景留一点街道或水面。',
  '不要出现人物、动物、文字、招牌、水印、边框。',
].join('');

// 明显是"人"的标签不进画面（会诱导模型画人）
const PERSON_WORDS = ['外婆', '奶奶', '爷爷', '老板', '阿姨', '渔夫', '摊主', '售票员', '咖啡师', '船长', '小贩', '猫'];

function promptOf(city) {
  const tags = (city.tags || []).filter((t) => !PERSON_WORDS.some((w) => String(t).includes(w))).slice(0, 3);
  const sceneNames = Array.from(new Set((city.cards || []).map((c) => c.scene).filter(Boolean)))
    .filter((s) => !PERSON_WORDS.some((w) => String(s).includes(w)))
    .slice(0, 3);
  const motifs = (tags.length ? tags : sceneNames).join('、') || city.name;
  return `${STYLE}\n\n城市：${city.country} ${city.name}。画面元素：${motifs}。`;
}

async function readKey() {
  if (process.env.ARK_IMAGE_KEY) return process.env.ARK_IMAGE_KEY.trim();
  for (const p of ['D:/pet/.ark-image-key', join(process.env.USERPROFILE || '', '.ark-image-key')]) {
    if (existsSync(p)) {
      const t = (await readFile(p, 'utf8')).trim();
      if (t) return t;
    }
  }
  throw new Error('缺少 ARK_IMAGE_KEY');
}

const key = await readKey();
await mkdir(outDir, { recursive: true });

const { CITY_LIST } = await import(pathToFileURL(join(root, 'core/cities.js')).href);
const todo = CITY_LIST.filter((c) => (!only || only.has(c.id)) && (force || !existsSync(join(outDir, c.id + '.jpg'))));

console.log(`待生成 ${todo.length} 张；已存在 ${CITY_LIST.length - todo.length} 张；并发 ${CONCURRENCY}`);

const ok = [];
const failed = [];

async function genOne(city) {
  const body = {
    model: MODEL,
    prompt: promptOf(city),
    size: SIZE,
    response_format: 'url',
    watermark: false,
  };
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await fetch(BASE + '/images/generations', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
        body: JSON.stringify(body),
      });
      const text = await r.text();
      if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + text.slice(0, 120));
      const j = JSON.parse(text);
      const url = j && j.data && j.data[0] && j.data[0].url;
      if (!url) throw new Error('无图');
      const img = await fetch(url);
      const buf = Buffer.from(await img.arrayBuffer());
      await writeFile(join(outDir, city.id + '.jpg'), buf);
      ok.push(city.id);
      console.log(`✓ ${city.id} ${Math.round(buf.length / 1024)}KB (${ok.length}/${todo.length})`);
      return;
    } catch (e) {
      if (attempt === 3) {
        failed.push(city.id + ':' + e.message);
        console.error(`✗ ${city.id} ${e.message}`);
        return;
      }
      await new Promise((r2) => setTimeout(r2, 1500 * attempt));
    }
  }
}

let cursor = 0;
async function worker() {
  while (cursor < todo.length) {
    const i = cursor++;
    await genOne(todo[i]);
  }
}

await Promise.all(Array.from({ length: Math.min(CONCURRENCY, todo.length) }, worker));

const files = (await readdir(outDir)).filter((f) => f.endsWith('.jpg'));
console.log('---');
console.log(`完成 ${ok.length}，失败 ${failed.length}，目录共 ${files.length} 张`);
if (failed.length) console.log('失败：\n' + failed.join('\n'));
