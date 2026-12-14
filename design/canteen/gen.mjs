#!/usr/bin/env node
/**
 * design/canteen/gen.mjs —— 用 Seedream 生成猪猪食堂 V4 插画素材（设计工具，不随插件运行）
 *
 * 为什么单独一套：食堂与旅行共用「暖色手绘 + 深棕粗描边」的画风，
 * 但食堂需要「正面平视小店」的构图，不能直接复用旅行的野外/房间底图。
 *
 * 用法：
 *   node design/canteen/gen.mjs --name bg-dusk --prompt-file design/canteen/prompts/bg-dusk.txt --size 1024x1280 --ref assets/travel/room.jpg
 *   node design/canteen/gen.mjs --name food-corn --prompt-file design/canteen/prompts/food-corn.txt --size 1024x1024
 *
 * Key：优先 ARK_IMAGE_KEY，其次仓库外 D:/pet/.ark-image-key。
 * 输出：design/canteen/generated/<name>.jpg；验过再拷进 assets/canteen/。
 * 约束：不碰 assets/、不碰 DSH、不碰用户存档；一次调用只出一张图。
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..', '..');
const outDir = join(here, 'generated');

const BASE = 'https://ark.cn-beijing.volces.com/api/v3';
const MODEL = 'doubao-seedream-5-0-pro-260628';

function argOf(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
}

const name = argOf('name', 'scene');
const size = argOf('size', '1024x1024');
const refPath = argOf('ref', '');
const promptFile = argOf('prompt-file', '');
const promptArg = argOf('prompt', '');
// --plain：不套「2D 手绘厚涂」共享前缀，用于 3D/黏土/Q 版等异质画风（提示词自己写全）。
const plain = process.argv.includes('--plain');

async function readKey() {
  if (process.env.ARK_IMAGE_KEY) return process.env.ARK_IMAGE_KEY.trim();
  for (const p of ['D:/pet/.ark-image-key', join(process.env.USERPROFILE || '', '.ark-image-key')]) {
    try {
      const t = (await readFile(p, 'utf8')).trim();
      if (t) return t;
    } catch (_) { /* 继续找 */ }
  }
  throw new Error('缺少 ARK_IMAGE_KEY（环境变量或 D:/pet/.ark-image-key）');
}

/**
 * 共享画风前缀：与旅行场景同源（2D 平涂卡通 + 深棕粗描边 + 暖色黄昏）。
 * 注意这里不写死「草地/天空」等户外元素，避免污染食物图标。
 */
const STYLE = [
  '2D 平涂卡通游戏插画，手绘厚涂纸面质感，统一深棕色粗描边（约 4px，粗细均匀），色块干净、扁平，只在必要处加极轻的柔和渐变。',
  '整体是黄昏暖光、奶油色与胡桃木色为主，低饱和但干净、治愈、有烟火气。',
  '画面里不出现任何文字、字母、数字、招牌、logo、水印、边框。',
].join('');

const body = { model: MODEL, prompt: '', size, response_format: 'url', watermark: false };

if (promptFile) body.prompt = (await readFile(join(repoRoot, promptFile), 'utf8')).trim();
else body.prompt = promptArg;
if (!body.prompt) throw new Error('缺少 --prompt 或 --prompt-file');
body.prompt = (plain ? '' : STYLE + '\n\n') + body.prompt;

if (refPath) {
  const buf = await readFile(join(repoRoot, refPath));
  const ext = refPath.toLowerCase().endsWith('.png') ? 'png' : 'jpeg';
  body.image = 'data:image/' + ext + ';base64,' + buf.toString('base64');
}

const key = await readKey();
const r = await fetch(BASE + '/images/generations', {
  method: 'POST',
  headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
  body: JSON.stringify(body),
});
const text = await r.text();
if (!r.ok) {
  console.error('✗ HTTP ' + r.status + '\n' + text.slice(0, 800));
  process.exit(1);
}
const j = JSON.parse(text);
const url = j && j.data && j.data[0] && j.data[0].url;
if (!url) {
  console.error('✗ 没有返回图片：' + text.slice(0, 500));
  process.exit(1);
}

await mkdir(outDir, { recursive: true });
const img = await fetch(url);
const buf = Buffer.from(await img.arrayBuffer());
const out = join(outDir, name + '.jpg');
await writeFile(out, buf);

console.log('✓ ' + name + '  ' + j.data[0].size + '  ' + Math.round(buf.length / 1024) + 'KB  → ' + out);
console.log('  usage: ' + JSON.stringify(j.usage || {}));
