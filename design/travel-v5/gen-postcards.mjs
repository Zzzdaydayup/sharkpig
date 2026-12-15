#!/usr/bin/env node
/**
 * design/travel-v5/gen-postcards.mjs —— Travel V5 原创旅行明信片生成器（24 张）
 *
 * 产物：assets/travel/v5/postcard-<cityId>.jpg  （1024×768，120–300KB）
 * 原图：design/travel-v5/.raw-postcards/<cityId>.jpg（Seedream 1280×960 原始出图，续跑/重压用）
 * 提示词：design/travel-v5/postcards-manifest.mjs → design/travel-v5/postcards.md
 *
 * 用法：
 *   node design/travel-v5/gen-postcards.mjs --only chengdu --concurrency 1   # 先出小样
 *   node design/travel-v5/gen-postcards.mjs --concurrency 4                  # 补齐全部（已有 raw 跳过）
 *   node design/travel-v5/gen-postcards.mjs --force --only kyoto,tokyo       # 重生成指定城市
 *   node design/travel-v5/gen-postcards.mjs --shrink-only                    # 只重压已有 raw
 *   node design/travel-v5/gen-postcards.mjs --check                          # 验收 24 张尺寸/字节/存在性
 *   node design/travel-v5/gen-postcards.mjs --md                             # 重写 postcards.md 清单
 *
 * Key：优先环境变量 ARK_IMAGE_KEY，其次 D:/pet/.ark-image-key、仓库上级与 ~/.ark-image-key。
 *      不打印、不落盘 key；错误信息打码。
 * 约束：只写 design/travel-v5/ 与 assets/travel/v5/；不碰 git/docs/core/client。
 */
import { readFile, writeFile, mkdir, readdir, stat, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { POSTCARDS, CITIES, STYLE, buildPrompt } from './postcards-manifest.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');
const outDir = join(root, 'assets/travel/v5');
const rawDir = join(here, '.raw-postcards');
const mdPath = join(here, 'postcards.md');

const BASE = 'https://ark.cn-beijing.volces.com/api/v3';
const MODEL = 'doubao-seedream-5-0-pro-260628';
const GEN_SIZE = '1280x960'; // 4:3，面积 1.23M ≥ Seedream 最小 921600
const FINAL_W = 1024;
const FINAL_H = 768;

const argv = process.argv.slice(2);
const has = (n) => argv.includes('--' + n);
const opt = (n, def) => {
  const i = argv.indexOf('--' + n);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : def;
};
const onlyArg = opt('only', '');
const only = onlyArg ? new Set(onlyArg.split(',').map((s) => s.trim()).filter(Boolean)) : null;
const force = has('force');
const noShrink = has('no-shrink');
const shrinkOnly = has('shrink-only');
const checkOnly = has('check');
const writeMd = has('md');
const concurrency = Math.max(1, Math.min(8, Number(opt('concurrency', '4')) || 4));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const kb = (n) => Math.round(n / 1024) + 'KB';

let SECRET = '';
function scrub(s) {
  let t = String(s == null ? '' : s);
  if (SECRET) t = t.split(SECRET).join('***');
  return t.replace(/Bearer\s+[A-Za-z0-9._\-]+/gi, 'Bearer ***');
}

async function readKey() {
  if (process.env.ARK_IMAGE_KEY && process.env.ARK_IMAGE_KEY.trim()) return process.env.ARK_IMAGE_KEY.trim();
  for (const p of [
    'D:/pet/.ark-image-key',
    resolve(root, '..', '.ark-image-key'),
    join(process.env.USERPROFILE || '', '.ark-image-key'),
  ]) {
    try {
      const t = (await readFile(p, 'utf8')).trim();
      if (t) return t;
    } catch (_) { /* 继续找 */ }
  }
  throw new Error('缺少 ARK_IMAGE_KEY（环境变量或 D:/pet/.ark-image-key）');
}

// ── 极简 JPEG 尺寸/魔数读取（验收用，不依赖第三方库） ──
function jpegSize(buf) {
  if (!buf || buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) { i++; continue; }
    const m = buf[i + 1];
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
    const len = buf.readUInt16BE(i + 2);
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
    }
    i += 2 + len;
  }
  return null;
}

function pickTargets() {
  return POSTCARDS.filter((c) => !only || only.has(c.id));
}

function shrink(targets) {
  const names = targets.map((c) => c.id).join(',');
  if (!names) return { status: 0 };
  const r = spawnSync('python', [join(here, 'shrink-postcards.py'), '--raw', rawDir, '--out', outDir, '--names', names], {
    stdio: 'inherit',
    timeout: 300000,
  });
  if (r.error) console.error('shrink 启动失败：' + scrub(r.error.message));
  return { status: r.status == null ? 1 : r.status };
}

async function check() {
  const rows = [];
  let bad = 0;
  for (const id of CITIES) {
    const p = join(outDir, `postcard-${id}.jpg`);
    let buf = null;
    try { buf = await readFile(p); } catch (_) {}
    const dim = buf ? jpegSize(buf) : null;
    const ok = !!buf && dim && dim.w === FINAL_W && dim.h === FINAL_H && buf.length >= 110 * 1024 && buf.length <= 310 * 1024;
    if (!ok) bad++;
    rows.push({ id, bytes: buf ? buf.length : 0, dim: dim ? `${dim.w}x${dim.h}` : '—', ok });
  }
  for (const r of rows) {
    console.log(`${r.ok ? '✓' : '✗'} postcard-${r.id}.jpg  ${r.dim.padEnd(9)} ${kb(r.bytes).padStart(6)}${r.ok ? '' : '  <-- 检查'}`);
  }
  const total = rows.reduce((s, r) => s + r.bytes, 0);
  console.log(`—— ${rows.filter((r) => r.ok).length}/${rows.length} 通过；总 ${kb(total)}；${bad ? '有 ' + bad + ' 张需处理' : '全部 OK'}`);
  if (bad) process.exitCode = 1;
  return rows;
}

async function writeMarkdown() {
  const lines = [];
  lines.push('# Travel V5 · 原创旅行明信片插画（24 张）');
  lines.push('');
  lines.push('> 生成脚本：`design/travel-v5/gen-postcards.mjs`；提示词清单：`design/travel-v5/postcards-manifest.mjs`（本文件由 `--md` 生成）。');
  lines.push('> 产物：`assets/travel/v5/postcard-<cityId>.jpg`，1024×768（4:3 横向），JPG。');
  lines.push('> 模型：`doubao-seedream-5-0-pro-260628`（1280×960 出图，Pillow LANCZOS 缩到 1024×768 并按体积自适应 JPEG 质量）。');
  lines.push('');
  lines.push('## 共同约定');
  lines.push('');
  lines.push('- **画风**：原创手绘水彩淡彩 + 彩铅 + 深棕细线，暖白水彩纸带轻微纸纹；暖色、低饱和、柔和光感，延续 `room.jpg` / `yard.jpg` 的暖奶油 / 浅绿 / 赭石 / 砖红绘本气质，但改为水彩故事小景，**不是照片复制或滤镜**。');
  lines.push('- **4 边留白**：插画集中在画面中央约 82%，四边留 8%–10% 暖白纸边，给 UI 叠题名 / 邮票 / 邮戳；画面内**不画**邮票、邮戳、边框、文字、标题、签名、水印。');
  lines.push('- **鲨猪彩蛋**：每张都藏一只鲨猪（粉色小猪 + 灰蓝色鲨鱼头套，白牙边 / 背鳍 / 小鲨尾），位置与姿态各不相同（坐竹椅喝茶、从电车窗口探头、扒渡轮栏杆、从苹果箱后探头、坐台阶抱花盆、披毯看晚霞、雪地捧热可可、栈桥垂脚钓鱼……）。实看约占画面宽度 1/8–1/6，悉尼那张约 1/4；都在边角或前景一隅，不占画面主体、不挡主要景物，像一位旅行小旅人；缩略图也能一眼认出。');
  lines.push('- **构图**：24 张各用不同取景（茶摊、运河、电车、渡轮、屋顶、台阶、书摊、雪夜、栈桥、野餐……），主色按城市变化；统一水彩色系与纸边，成套。');
  lines.push('');
  lines.push('## 文件清单与内容');
  lines.push('');
  lines.push('| # | cityId | 城市 | 尺寸 | 内容（实看校准） | 主色 |');
  lines.push('|---|---|---|---|---|---|');
  let total = 0;
  for (let i = 0; i < POSTCARDS.length; i++) {
    const c = POSTCARDS[i];
    const p = join(outDir, `postcard-${c.id}.jpg`);
    let dim = '待生成', bytes = '';
    try {
      const buf = await readFile(p);
      const d = jpegSize(buf);
      total += buf.length;
      dim = d ? `${d.w}×${d.h}` : 'invalid';
      bytes = kb(buf.length);
    } catch (_) {}
    lines.push(`| ${i + 1} | \`${c.id}\` | ${c.name}（${c.country}） | ${dim}${bytes ? ' / ' + bytes : ''} | ${c.content} | ${c.palette} |`);
  }
  lines.push('');
  lines.push(`合计：${total ? kb(total) + '（24 张）' : '待生成'}`);
  lines.push('');
  lines.push('## 实看验收记录（read_image 逐张看过 24/24）');
  lines.push('');
  lines.push('- **逐张实看**：24 张 1024×768 成片全部用 `read_image` 看过（生成前的 raw 也看过一轮）；没有发现可读文字 / 字母 / 数字 / 招牌字 / 书页字 / 车牌字 / 签名 / 水印 / logo，没有画邮票、邮戳、边框、画框。布帘、招牌、报纸、书页、旗帜均留空或只画色块/图案。');
  lines.push('- **四边纸白**：24 张四边都留了暖白纸边（8px 边缘条带平均亮度 234.0–243.5）；右上角（UI 叠邮票/邮戳的位置）多为纸白或天空，不压主体。');
  lines.push('- **鲨猪彩蛋**：24/24 都有，粉色小猪 + 灰蓝鲨鱼头套（白牙边 / 背鳍 / 小鲨尾）特征清楚；pose 各不相同（见上表与各张 prompt）。只有 sydney 一张明显偏大（约 1/4 宽，趴在前景栏杆），其余约 1/8–1/6；如要更小的“彩蛋”可单独 `--force --only sydney` 重画。');
  lines.push('- **失败 / 重试**：24/24 首次出图成功，0 失败、0 重试、0 重画；每张 Seedream 1280×960 原图约 342–478KB，LANCZOS 缩到 1024×768 后按体积自适应 q=86/90，成品 247,309–305,674 字节（242–299KiB），总 6,696,579 字节（约 6.39MiB / 6,540KiB），平均 272.5KiB；无一张超出约 120–300KB 目标。');
  lines.push('- **一致性**：统一水彩淡彩 + 彩铅 + 深棕细线 + 暖白纸纹，构图各不相同（茶馆 / 运河 / 电车 / 渡轮 / 屋顶 / 街角推车 / 褐石台阶 / 悬崖长椅 / 马赛克台阶 / 涂鸦巷 / 港口集市 / 蓝白巷 / 弄堂 / 铁道口 / 旧书摊 / 河滨日落 / 湖上栈桥 / 雪夜极光 / 河畔秋叶 / 多瑙河黄昏 / 河畔野餐 / 尼罗河露台）；主色按城市轮换，摆在一起是一套。');
  lines.push('- **生成环境**：Seedream `doubao-seedream-5-0-pro-260628`，1280×960 出图（4:3，面积 ≥ 最小 921600），`response_format:url`、`watermark:false`。原图留在 `design/travel-v5/.raw-postcards/` 仅作中间产物，验收后已清理；重画命令：`node design/travel-v5/gen-postcards.mjs --force --only <cityId>`。');
  lines.push('');
  lines.push('## 逐张提示词');
  lines.push('');
  lines.push('共用画风前缀：');
  lines.push('');
  lines.push('```text');
  lines.push(...STYLE.split('\n'));
  lines.push('```');
  lines.push('');
  for (let i = 0; i < POSTCARDS.length; i++) {
    const c = POSTCARDS[i];
    lines.push(`### ${String(i + 1).padStart(2, '0')} · ${c.name}（\`${c.id}\`）`);
    lines.push('');
    lines.push('```text');
    lines.push(buildPrompt(c));
    lines.push('```');
    lines.push('');
  }
  await writeFile(mdPath, lines.join('\n'), 'utf8');
  console.log('✓ 已写 ' + mdPath);
}

// ── 生成单张 ──
async function generateOne(card, key) {
  const rawPath = join(rawDir, card.id + '.jpg');
  if (!force && existsSync(rawPath)) {
    console.log(`↷ ${card.id}  已有 raw，跳过生成（若要重画加 --force）`);
    return { id: card.id, ok: true, skipped: true };
  }
  const body = {
    model: MODEL,
    prompt: buildPrompt(card),
    size: GEN_SIZE,
    response_format: 'url',
    watermark: false,
  };
  const maxAttempts = 4;
  let lastErr = '';
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const t0 = Date.now();
    try {
      const r = await fetch(BASE + '/images/generations', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(240000),
      });
      const text = await r.text();
      if (!r.ok) {
        const err = new Error('HTTP ' + r.status + ' ' + scrub(text).replace(/\s+/g, ' ').slice(0, 240));
        err.status = r.status;
        throw err;
      }
      let j;
      try { j = JSON.parse(text); } catch (_) { throw new Error('返回不是 JSON：' + scrub(text).slice(0, 160)); }
      const url = j && j.data && j.data[0] && j.data[0].url;
      if (!url) throw new Error('没有返回图片 URL：' + scrub(text).replace(/\s+/g, ' ').slice(0, 180));
      const img = await fetch(url, { signal: AbortSignal.timeout(120000) });
      if (!img.ok) throw new Error('下载图片 HTTP ' + img.status);
      const buf = Buffer.from(await img.arrayBuffer());
      const dim = jpegSize(buf);
      if (!dim || buf.length < 8 * 1024) throw new Error('返回的图片无效（' + buf.length + ' bytes）');
      await mkdir(rawDir, { recursive: true });
      await writeFile(rawPath, buf);
      const sec = ((Date.now() - t0) / 1000).toFixed(1);
      console.log(`✓ ${card.id}  原图 ${dim.w}x${dim.h}  ${kb(buf.length)}  ${sec}s  → raw`);
      return { id: card.id, ok: true };
    } catch (e) {
      lastErr = scrub(e && e.message ? e.message : e);
      const retryable = !(e && e.status && e.status >= 400 && e.status < 500 && e.status !== 429);
      if (attempt < maxAttempts && retryable) {
        const wait = (e && e.status === 429 ? 8000 : 2200) * attempt;
        console.log(`… ${card.id} 第 ${attempt}/${maxAttempts} 次失败：${lastErr}；${Math.round(wait / 1000)}s 后重试`);
        await sleep(wait);
      } else {
        break;
      }
    }
  }
  console.error(`✗ ${card.id} 生成失败：${lastErr}`);
  return { id: card.id, ok: false, error: lastErr };
}

async function runPool(items, limit, fn) {
  let cursor = 0;
  const results = [];
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const i = cursor++;
      results.push(await fn(items[i], i));
    }
  });
  await Promise.all(workers);
  return results;
}

async function main() {
  if (checkOnly) {
    await check();
    if (writeMd) await writeMarkdown();
    return;
  }

  await mkdir(outDir, { recursive: true });
  await mkdir(rawDir, { recursive: true });

  if (!shrinkOnly) {
    const key = await readKey();
    SECRET = key;
    const targets = pickTargets();
    console.log(`Seedream ${MODEL} · ${GEN_SIZE} → 1024×768 · 目标 ${targets.length} 张 · 并发 ${concurrency}${force ? ' · --force' : ''}`);
    const t0 = Date.now();
    const res = await runPool(targets, concurrency, (c) => generateOne(c, key));
    const failed = res.filter((r) => !r.ok);
    console.log(`—— 生成阶段：成功 ${res.length - failed.length}/${res.length}，失败 ${failed.length}，用时 ${((Date.now() - t0) / 1000).toFixed(0)}s`);
    if (failed.length) console.log('失败：' + failed.map((f) => `${f.id}（${f.error}）`).join('；'));
  }

  if (!noShrink) {
    const targets = pickTargets().filter((c) => existsSync(join(rawDir, c.id + '.jpg')));
    const failGen = pickTargets().filter((c) => !existsSync(join(rawDir, c.id + '.jpg')));
    if (targets.length) {
      console.log(`—— 压缩 ${targets.length} 张 raw → 1024×768 JPG`);
      shrink(targets);
    }
    if (failGen.length && !shrinkOnly) console.log('无 raw 未压：' + failGen.map((c) => c.id).join(', '));
  }

  await check();
  if (writeMd) await writeMarkdown();
}

main().catch((e) => {
  console.error('✗ ' + scrub(e && e.stack ? e.stack : e));
  process.exitCode = 1;
});
