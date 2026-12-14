#!/usr/bin/env node
/**
 * design/scene/gen-v4-stickers.mjs —— V4「旅行小院」三张透明 PNG 贴片
 *
 * 产物（assets/travel/v3/，真 RGBA 透明底，带真实 alpha）：
 *   parcel.png   512×512  小纸包 + 麻绳 + 叶子/火漆小印（归来舞台可点包裹）
 *   clover.png   256×256  一小丛三叶草（可含一朵小白花；院子可点玩具）
 *   postbox.png  256×256  奶油/砖红小邮筒（叶子 + 小信封徽记；邮局入口）
 *
 * 为什么另起脚本：这三张是透明贴片，不是 JPEG 场景，不能走 gen-second-life.mjs 的
 * 方图/场景 manifest（旧 38 张保持不动；--check 也不把它们算进 38 张）。
 *
 * 流程：
 *   1) Seedream（doubao-seedream-5-0-pro-260628）出 1024×1024 原图，背景要求「纯品红 #FF00FF」；
 *      暖色主体不会自带品红，便于干净抠图。原图留在 design/scene/generated/v4-stickers/<name>.jpg。
 *   2) design/scene/cutout-v4.py 按品红度做软 alpha + 反预乘去粉边 + 预乘 LANCZOS 缩放，
 *      居中放进透明方形画布（parcel 512，clover/postbox 256），输出 PNG。
 *   3) --check 用 cutout-v4.py --inspect 验收：RGBA、尺寸、四角全透明、alpha 分布、可见区无残留品红。
 *
 * 用法：
 *   node design/scene/gen-v4-stickers.mjs                       # 生成/补齐三张（已有 PNG 跳过）
 *   node design/scene/gen-v4-stickers.mjs --only parcel         # 只做一张（parcel / clover / postbox）
 *   node design/scene/gen-v4-stickers.mjs --force               # 重新生成并抠图
 *   node design/scene/gen-v4-stickers.mjs --raw-only --force    # 只出原图（调试抠图阈值/提示词）
 *   node design/scene/gen-v4-stickers.mjs --cut-only            # 不调 API，用已有原图重抠
 *   node design/scene/gen-v4-stickers.mjs --check               # 只验收三张 PNG
 *   可选：--ref <图片>（给 Seedream 传画风参考图，默认不传）
 *
 * Key：优先环境变量 ARK_IMAGE_KEY，其次 D:/pet/.ark-image-key（再退到仓库上级目录与 ~/.ark-image-key）。
 *      脚本不会打印、写入或提交 key；错误信息里的 key 会被打码。
 * 约束：只写 assets/travel/v3/{parcel,clover,postbox}.png 与 design/scene/ 下本脚本、cutout-v4.py、
 *      generated/v4-stickers/ 原图；不碰旧 38 张、core、客户端、测试、文档；不跑 git。
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');
const outDir = join(root, 'assets/travel/v3');
const rawDir = join(here, 'generated/v4-stickers');
const cutScript = join(here, 'cutout-v4.py');
const PY = process.env.PYTHON || 'python';

const BASE = 'https://ark.cn-beijing.volces.com/api/v3';
const MODEL = 'doubao-seedream-5-0-pro-260628';
const GEN_SIZE = '1024x1024';
const MAX_ATTEMPTS = 4;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const argv = process.argv.slice(2);
const hasFlag = (n) => argv.includes('--' + n);
const optOf = (n, def) => {
  const i = argv.indexOf('--' + n);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : def;
};
const optValue = (n) => {
  const i = argv.indexOf('--' + n);
  if (i < 0) return null;
  const v = argv[i + 1];
  if (!v || v.startsWith('--')) throw new Error(`--${n} 需要一个值`);
  return v;
};

// 共用贴纸画风 + 纯品红底约束（品红不在暖色主体里出现，抠图干净）。
const STYLE = [
  '2D 平涂绘本风手绘贴纸插画，手绘矢量质感，深棕色细描边（粗细均匀、干净利落），扁平色块，只在物件内部用极轻的渐变和柔和明暗。',
  '配色与 assets/travel/yard.jpg、room.jpg 一致：暖奶油、浅绿、赭石、砖红、柔和橘黄，温暖柔和的自然光，低饱和但干净。',
  '背景必须是纯品红色（#FF00FF）的平坦纯色，画面中心到四边、四角完全均匀一致；没有渐变、没有纹理、没有地面、没有投影、没有外发光、没有白色贴纸边、没有白色描边、没有边框、没有水印。',
  '画面里只有主体物件，完整居中，占画面约三分之二，四周留出一圈纯品红背景，主体不贴边、不被裁切；主体外轮廓清晰利落。',
  '画面中没有任何人物、动物或角色（没有猪、猫、狗、鸽子等）；不要出现任何文字、字母、数字、招牌、标签或签名。',
].join('');

const STICKERS = [
  {
    name: 'parcel',
    size: 512,
    pad: 0.065,
    prompt: '一个小纸包：暖赭棕色牛皮纸包裹成圆角小方包，略微鼓起，纸面有轻微折痕与纸纹，边角折起收口；用赭红色细麻绳横竖各绕一圈，在包裹顶部打一个松松的小蝴蝶结；麻绳交叉处压着一枚小小的砖红色火漆印，火漆印面只压着一片小叶子浮雕（没有文字）；包裹一角别着一片浅绿色的小叶子，像一枚叶子小标签（叶子上没有文字）。物件内部有柔和的明暗，但背景上不要投影、不要地面。',
  },
  {
    name: 'clover',
    size: 256,
    pad: 0.075,
    prompt: '一小丛三叶草：五株圆润的三叶草挨在一起，每株三片心形小叶，浅绿与中绿相间，叶脉清晰，细长的浅绿茎从底部一撮聚拢、微微向外弯；叶丛间点缀一朵小小的奶油白色五瓣花（赭黄色花心）和两三片小圆叶。叶片边缘用深棕细描边，色块扁平干净，整体像一丛可以捧在手心的小草。不要花盆、不要泥土、不要地面、不要投影。',
  },
  {
    name: 'postbox',
    size: 256,
    pad: 0.07,
    prompt: '一个小邮筒：圆顶小邮筒，奶油色筒身配砖红色圆顶与底座，正面有一个黄铜色的横向投信口和一枚小小的黄铜锁孔，侧面挂着一面小旗（赭红色小三角旗）；筒身正面有一枚小徽记：一片浅绿叶子衬着一只奶油色小信封（只是图案，没有文字）；筒身圆润，带一点手绘木纹或搪瓷质感，深棕细描边、色块扁平干净。不要地面、不要投影、不要支架或底座以外的杂物。',
  },
];
const BY_NAME = new Map(STICKERS.map((s) => [s.name, s]));

function selectStickers(onlyArg) {
  if (!onlyArg) return STICKERS.slice();
  const tokens = onlyArg.split(',').map((s) => s.trim()).filter(Boolean);
  if (!tokens.length) throw new Error('--only 为空');
  const picked = new Set();
  for (const t of tokens) {
    if (t === 'all' || t === 'stickers' || t === 'v4') { STICKERS.forEach((s) => picked.add(s.name)); continue; }
    if (BY_NAME.has(t)) { picked.add(t); continue; }
    throw new Error(`未知的 --only 项：${t}（可用：parcel / clover / postbox / all）`);
  }
  return STICKERS.filter((s) => picked.has(s.name));
}

async function readKey() {
  if (process.env.ARK_IMAGE_KEY && process.env.ARK_IMAGE_KEY.trim()) return process.env.ARK_IMAGE_KEY.trim();
  const candidates = [
    'D:/pet/.ark-image-key',
    resolve(root, '..', '.ark-image-key'),
    join(process.env.USERPROFILE || '', '.ark-image-key'),
  ];
  for (const p of candidates) {
    try {
      const t = (await readFile(p, 'utf8')).trim();
      if (t) return t;
    } catch (_) { /* 继续找 */ }
  }
  throw new Error('缺少 ARK_IMAGE_KEY（环境变量或 D:/pet/.ark-image-key）');
}

let SECRET = '';
function scrub(s) {
  let out = String(s == null ? '' : s);
  if (SECRET) out = out.split(SECRET).join('***');
  return out.replace(/Bearer\s+[A-Za-z0-9._\-]+/gi, 'Bearer ***');
}

function imageMagic(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'webp';
  return null;
}

function fmtKB(n) {
  return (n / 1024).toFixed(1) + 'KB';
}

function runPython(args) {
  const r = spawnSync(PY, args, { encoding: 'utf8', timeout: 180000, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  if (r.error) throw new Error('无法运行 python：' + r.error.message);
  if (r.status !== 0) {
    const tail = ((r.stderr || '') + '\n' + (r.stdout || '')).trim().split('\n').slice(-4).join(' | ');
    throw new Error(tail || 'python 退出码 ' + r.status);
  }
  return r.stdout || '';
}

function inspectPng(pngPath) {
  const out = runPython([cutScript, '--inspect', pngPath]).trim().split('\n').filter(Boolean);
  return JSON.parse(out[out.length - 1]);
}

function cutOne(st) {
  const rawPath = join(rawDir, st.name + '.jpg');
  const outPath = join(outDir, st.name + '.png');
  const lines = runPython([cutScript, rawPath, outPath, String(st.size), String(st.pad)]).trim().split('\n').filter(Boolean);
  return JSON.parse(lines[lines.length - 1]);
}

function describe(st, info) {
  const a = info.alpha_pct || {};
  return `${st.name}.png ${info.w}x${info.h} ${info.mode} ${fmtKB(info.bytes)} | alpha 透明 ${a.transparent}% / 半透明 ${a.semi}% / 不透明 ${a.opaque}% | 四角=${(info.corners || []).join(',')} | 残留品红=${info.magenta_left} | 主体占画面 ${info.content_pct ? info.content_pct.w + '%x' + info.content_pct.h + '%' : '?'}`;
}

async function generateRaw(st, key, refDataUri) {
  const body = {
    model: MODEL,
    prompt: STYLE + '\n\n主体：' + st.prompt,
    size: GEN_SIZE,
    response_format: 'url',
    watermark: false,
  };
  if (refDataUri) body.image = refDataUri;
  let lastErr = null;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const r = await fetch(BASE + '/images/generations', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(180000),
      });
      const text = await r.text();
      if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + scrub(text).replace(/\s+/g, ' ').slice(0, 180));
      let j;
      try { j = JSON.parse(text); } catch (_) { throw new Error('返回不是 JSON：' + scrub(text).slice(0, 120)); }
      const url = j && j.data && j.data[0] && j.data[0].url;
      if (!url) throw new Error('没有返回图片 URL');
      const img = await fetch(url, { signal: AbortSignal.timeout(120000) });
      if (!img.ok) throw new Error('下载图片 HTTP ' + img.status);
      const buf = Buffer.from(await img.arrayBuffer());
      const magic = imageMagic(buf);
      if (!magic || buf.length < 8 * 1024) throw new Error('返回的图片无效（' + buf.length + ' bytes）');
      const ext = magic === 'png' ? '.png' : magic === 'webp' ? '.webp' : '.jpg';
      const rawPath = join(rawDir, st.name + ext);
      await writeFile(rawPath, buf);
      console.log(`✓ ${st.name} 原图 ${GEN_SIZE} ${fmtKB(buf.length)} → generated/v4-stickers/${st.name}${ext}`);
      return rawPath;
    } catch (e) {
      lastErr = e;
      const msg = scrub(e && e.message ? e.message : e);
      if (attempt < MAX_ATTEMPTS) {
        const wait = 2000 * attempt;
        console.log(`… ${st.name} 第 ${attempt}/${MAX_ATTEMPTS} 次失败：${msg}；${wait / 1000}s 后重试`);
        await sleep(wait);
      }
    }
  }
  throw new Error(scrub(lastErr && lastErr.message ? lastErr.message : lastErr));
}

async function cmdCheck(selected) {
  let ok = true;
  let total = 0;
  for (const st of selected) {
    const p = join(outDir, st.name + '.png');
    if (!existsSync(p)) {
      console.log(`  ✗ ${st.name}.png 缺失`);
      ok = false;
      continue;
    }
    const info = inspectPng(p);
    total += info.bytes;
    const problems = [];
    if (!info.rgba) problems.push('不是 RGBA');
    if (info.w !== st.size || info.h !== st.size) problems.push(`尺寸 ${info.w}x${info.h} ≠ ${st.size}x${st.size}`);
    if ((info.corners || []).some((c) => c !== 0)) problems.push('四角不是全透明');
    if ((info.alpha_pct?.transparent ?? 0) < 15) problems.push('透明区域过少（alpha 可能不是真透明）');
    if ((info.magenta_left ?? 999) > 20) problems.push(`可见区残留品红 ${info.magenta_left}`);
    console.log(`  ${problems.length ? '✗' : '✓'} ${describe(st, info)}${problems.length ? '  ← ' + problems.join('；') : ''}`);
    if (problems.length) ok = false;
  }
  console.log('─'.repeat(56));
  console.log(`贴片 ${selected.length} 张：${ok ? '全部通过' : '存在问题'}｜总大小 ${fmtKB(total)}`);
  return ok;
}

async function main() {
  if (hasFlag('help') || hasFlag('h')) {
    console.log('用法：node design/scene/gen-v4-stickers.mjs [--only parcel,clover,postbox] [--force] [--raw-only] [--cut-only] [--check] [--ref <img>]');
    return;
  }
  const selected = selectStickers(optValue('only'));

  if (hasFlag('check')) {
    const ok = await cmdCheck(selected);
    if (!ok) process.exitCode = 1;
    return;
  }

  await mkdir(outDir, { recursive: true });
  await mkdir(rawDir, { recursive: true });
  const force = hasFlag('force');
  const rawOnly = hasFlag('raw-only');
  const cutOnly = hasFlag('cut-only');
  const refPath = optOf('ref', '');

  const failed = [];
  let done = 0;
  for (const st of selected) {
    const pngPath = join(outDir, st.name + '.png');
    let rawPath = null;
    for (const ext of ['.jpg', '.png', '.webp']) {
      if (existsSync(join(rawDir, st.name + ext))) { rawPath = join(rawDir, st.name + ext); break; }
    }
    const needGen = !cutOnly && (!rawPath || force);
    const needCut = !rawOnly && (!existsSync(pngPath) || force || cutOnly);
    try {
      if (needGen) {
        let key;
        try {
          key = await readKey();
          SECRET = key;
        } catch (e) {
          console.error('✗ ' + scrub(e.message));
          console.error('  API 不可用：未生成任何贴片（不会伪造素材）。');
          process.exitCode = 1;
          return;
        }
        let refDataUri = '';
        if (refPath) {
          const buf = await readFile(refPath);
          const ext = refPath.toLowerCase().endsWith('.png') ? 'png' : 'jpeg';
          refDataUri = 'data:image/' + ext + ';base64,' + buf.toString('base64');
        }
        rawPath = await generateRaw(st, key, refDataUri);
      }
      if (rawOnly) {
        done++;
        console.log(`  · ${st.name} 仅出原图，未抠图`);
        continue;
      }
      if (!rawPath || !existsSync(rawPath)) {
        if (!cutOnly) throw new Error('没有原图且未生成');
        throw new Error('缺少原图 design/scene/generated/v4-stickers/' + st.name + '.jpg');
      }
      if (needCut) {
        const info = cutOne(st);
        if (info.w !== st.size || info.h !== st.size || !info.rgba) throw new Error('抠图结果不是目标 RGBA 尺寸');
        if ((info.corners || []).some((c) => c !== 0)) throw new Error('四角不是透明（背景可能不纯）');
        console.log(`  → ${describe(st, info)}`);
        if ((info.magenta_left ?? 0) > 20) throw new Error(`可见区残留品红 ${info.magenta_left}（需重抠/重生成）`);
      } else {
        console.log(`  · ${st.name}.png 已存在，跳过（--force 重做）`);
      }
      done++;
    } catch (e) {
      const msg = scrub(e && e.message ? e.message : e);
      failed.push(st.name + ': ' + msg);
      console.error(`✗ ${st.name} 失败：${msg}`);
    }
  }

  console.log('─'.repeat(56));
  console.log(`本次完成 ${done}/${selected.length}，失败 ${failed.length}`);
  if (failed.length) {
    console.log('失败项：\n  ' + failed.join('\n  '));
    process.exitCode = 1;
  }
  if (rawOnly) {
    console.log('仅出原图模式：未抠图；随后可跑 --cut-only 或默认模式生成 PNG。');
    return;
  }
  // 收尾验收（只验收本次范围）
  const ok = await cmdCheck(selected);
  if (!ok) process.exitCode = 1;
}

try {
  await main();
} catch (e) {
  console.error('✗ ' + scrub(e && e.stack ? e.stack : e));
  process.exitCode = 1;
}
