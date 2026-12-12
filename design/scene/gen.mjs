#!/usr/bin/env node
/**
 * design/scene/gen.mjs —— 用 Seedream 生成旅行场景底图（设计工具，不随插件发布）
 *
 * 为什么：手写 SVG 的美术天花板就是「矢量剪贴画」。这张纸要画到游戏水准，
 * 得让画师或模型来画；代码只负责把画放进分层舞台。
 *
 * 用法：
 *   node design/scene/gen.mjs --name yard --prompt-file design/scene/prompt-yard.txt
 *   node design/scene/gen.mjs --name yard2 --prompt "..." --size 2048x1536
 *
 * Key：优先读环境变量 ARK_IMAGE_KEY，其次读仓库外的 D:/pet/.ark-image-key。
 * 输出：design/scene/generated/<name>.jpg（先落在设计目录，验收过再拷进 assets/travel/）
 *
 * 约束：不写 assets/、不碰 DSH、不碰用户存档；一次调用只出一张图。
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
const size = argOf('size', '2048x1536');
const refPath = argOf('ref', '');
const promptFile = argOf('prompt-file', '');
const promptArg = argOf('prompt', '');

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
 * 共享画风前缀：这一段是把「模型自由发挥」钉到项目画风上的关键。
 * docs/ART.md 定的全项目风格是 2D 平涂卡通 + 深色描边，角色是有粗描边的鲨猪。
 */
const STYLE = [
  '2D 平涂卡通游戏场景，手绘矢量质感，白色纸面感。',
  '统一使用深棕色粗描边（描边粗细一致，约 4px），色块扁平，只在必要处用极轻的渐变。',
  '配色：暖奶油色天空、浅绿草地、赭石与砖红屋顶，整体是黄昏前暖光，低饱和但干净。',
  '画面里不要出现任何人物、动物、文字、招牌、水印、边框。',
  '构图要留白，中下方留出一片干净的地面（之后会在这里放角色）。',
].join('');

const body = { model: MODEL, prompt: '', size, response_format: 'url', watermark: false };

if (promptFile) body.prompt = (await readFile(promptFile, 'utf8')).trim();
else body.prompt = promptArg;
if (!body.prompt) throw new Error('缺少 --prompt 或 --prompt-file');
body.prompt = STYLE + '\n\n' + body.prompt;

if (refPath) {
  // 参考图走 base64（本机文件给不了公网 URL）。用于锁画风/锁角色。
  const buf = await readFile(refPath);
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
