#!/usr/bin/env node
/**
 * design/travel-v5/gen-v5-art.mjs —— V5「鲨猪的慢日子」场景美术 5 张
 *
 * 产物（assets/travel/v5/）：
 *   room-v5.jpg        1536×960  暖色阁楼起居室（大窗/窗边软垫/书桌/书架/圆地毯/木门/吊灯/盆栽/唱片机）
 *   post-v5.jpg        1536×960  小邮局/杂货铺（木柜台+鸽子邮差+明信片架+暖灯+木门+右侧扭蛋机空位）
 *   room-v5-fg.png     1536×960  RGBA 透明前景层（角落藤叶/椅背/窗帘边/大叶，中间透明）
 *   post-v5-fg.png     1536×960  RGBA 透明前景层（左下柜台角+信封/右下包裹与叶/右侧藤蔓，中间透明）
 *   capsule-machine.png 640×800  RGBA 扭蛋机贴片（玻璃球仓/彩胶囊/摇柄/投币口/出蛋口/小托盘）
 *
 * 提示词存 design/travel-v5/prompt-<name>.txt（每个文件即完整 prompt，含画风与禁令）。
 * 生成：Seedream doubao-seedream-5-0-pro-260628；场景 1536×960，前景层同尺寸，扭蛋机 1024×1280。
 * 后处理：design/travel-v5/cutout-v5.py —— 场景重编码 JPEG；前景层/扭蛋机用纯品红 #FF00FF 底
 *        做软 alpha + 反预乘去粉边 + 预乘 LANCZOS，产出真实 RGBA PNG。原图保留在 design/travel-v5/raw/。
 *
 * 用法：
 *   node design/travel-v5/gen-v5-art.mjs                  # 补齐 5 张（已有跳过；有 raw 会续做）
 *   node design/travel-v5/gen-v5-art.mjs --only room-v5,post-v5
 *   node design/travel-v5/gen-v5-art.mjs --only scenes|fg|capsule|all
 *   node design/travel-v5/gen-v5-art.mjs --force          # 重新生成并后处理
 *   node design/travel-v5/gen-v5-art.mjs --raw-only       # 只出原图
 *   node design/travel-v5/gen-v5-art.mjs --cut-only       # 不调 API，用 raw/ 里原图重做成品
 *   node design/travel-v5/gen-v5-art.mjs --check          # 验收 5 张（尺寸/JPEG/PNG RGBA/alpha/中心透明）
 *   node design/travel-v5/gen-v5-art.mjs --preview [--machine 78.5,47,19.5]   # 合成预览 + 坐标网格
 *
 * Key：优先 ARK_IMAGE_KEY，其次 D:/pet/.ark-image-key（再退到仓库上级目录与 ~/.ark-image-key）；不打印/写入 key。
 * 约束：只写 assets/travel/v5/（这 5 张）与 design/travel-v5/；不碰旧素材、core、客户端、测试、文档；不跑 git。
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');
const outDir = join(root, 'assets/travel/v5');
const rawDir = join(here, 'raw');
const cutScript = join(here, 'cutout-v5.py');
const composeScript = join(here, 'compose-v5.py');
const PY = process.env.PYTHON || 'python';

const BASE = 'https://ark.cn-beijing.volces.com/api/v3';
const MODEL = 'doubao-seedream-5-0-pro-260628';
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

const TASKS = [
  { name: 'room-v5', kind: 'scene', out: 'room-v5.jpg', w: 1536, h: 960, gen: '1536x960', q: 86, prompt: 'prompt-room-v5.txt' },
  { name: 'post-v5', kind: 'scene', out: 'post-v5.jpg', w: 1536, h: 960, gen: '1536x960', q: 86, prompt: 'prompt-post-v5.txt' },
  { name: 'room-v5-fg', kind: 'fg', out: 'room-v5-fg.png', w: 1536, h: 960, gen: '1536x960', prompt: 'prompt-room-v5-fg.txt' },
  { name: 'post-v5-fg', kind: 'fg', out: 'post-v5-fg.png', w: 1536, h: 960, gen: '1536x960', prompt: 'prompt-post-v5-fg.txt' },
  { name: 'capsule-machine', kind: 'sticker', out: 'capsule-machine.png', w: 640, h: 800, gen: '1024x1280', pad: 0.055, prompt: 'prompt-capsule-machine.txt' },
];
const BY_NAME = new Map(TASKS.map((t) => [t.name, t]));

function selectTasks(onlyArg) {
  if (!onlyArg) return TASKS.slice();
  const tokens = onlyArg.split(',').map((s) => s.trim()).filter(Boolean);
  if (!tokens.length) throw new Error('--only 为空');
  const picked = new Set();
  for (const t of tokens) {
    if (t === 'all' || t === 'v5') { TASKS.forEach((x) => picked.add(x.name)); continue; }
    if (t === 'scenes') { ['room-v5', 'post-v5'].forEach((n) => picked.add(n)); continue; }
    if (t === 'fg') { ['room-v5-fg', 'post-v5-fg'].forEach((n) => picked.add(n)); continue; }
    if (t === 'capsule') { picked.add('capsule-machine'); continue; }
    if (BY_NAME.has(t)) { picked.add(t); continue; }
    throw new Error(`未知的 --only 项：${t}（可用：room-v5 / post-v5 / room-v5-fg / post-v5-fg / capsule-machine / scenes / fg / capsule / all）`);
  }
  return TASKS.filter((t) => picked.has(t.name));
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
const fmtKB = (n) => (n / 1024).toFixed(1) + 'KB';

function runPython(args) {
  const r = spawnSync(PY, args, { encoding: 'utf8', timeout: 240000, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  if (r.error) throw new Error('无法运行 python：' + r.error.message);
  if (r.status !== 0) {
    const tail = ((r.stderr || '') + '\n' + (r.stdout || '')).trim().split('\n').slice(-4).join(' | ');
    throw new Error(tail || 'python 退出码 ' + r.status);
  }
  return r.stdout || '';
}
function lastJson(stdout) {
  const lines = String(stdout || '').trim().split('\n').filter(Boolean);
  return JSON.parse(lines[lines.length - 1]);
}
function inspect(path) {
  return lastJson(runPython([cutScript, 'inspect', path]));
}
function findRaw(t) {
  for (const ext of ['.jpg', '.png', '.webp']) {
    const p = join(rawDir, t.name + ext);
    if (existsSync(p)) return p;
  }
  return null;
}

async function generateRaw(t, key, prompt) {
  const body = { model: MODEL, prompt, size: t.gen, response_format: 'url', watermark: false };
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
      if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + scrub(text).replace(/\s+/g, ' ').slice(0, 200));
      let j;
      try { j = JSON.parse(text); } catch (_) { throw new Error('返回不是 JSON：' + scrub(text).slice(0, 140)); }
      const url = j && j.data && j.data[0] && j.data[0].url;
      if (!url) throw new Error('没有返回图片 URL');
      const img = await fetch(url, { signal: AbortSignal.timeout(120000) });
      if (!img.ok) throw new Error('下载图片 HTTP ' + img.status);
      const buf = Buffer.from(await img.arrayBuffer());
      const magic = imageMagic(buf);
      if (!magic || buf.length < 8 * 1024) throw new Error('返回的图片无效（' + buf.length + ' bytes）');
      const ext = magic === 'png' ? '.png' : magic === 'webp' ? '.webp' : '.jpg';
      await writeFile(join(rawDir, t.name + ext), buf);
      return { path: join(rawDir, t.name + ext), bytes: buf.length, ext, usage: j.usage || null };
    } catch (e) {
      lastErr = e;
      const msg = scrub(e && e.message ? e.message : e);
      if (attempt < MAX_ATTEMPTS) {
        const wait = 2000 * attempt;
        console.log(`… ${t.name} 第 ${attempt}/${MAX_ATTEMPTS} 次失败：${msg}；${wait / 1000}s 后重试`);
        await sleep(wait);
      }
    }
  }
  throw new Error(scrub(lastErr && lastErr.message ? lastErr.message : lastErr));
}

function postprocess(t, rawPath) {
  const out = join(outDir, t.out);
  let res;
  if (t.kind === 'scene') res = lastJson(runPython([cutScript, 'scene', rawPath, out, String(t.w), String(t.h), String(t.q || 86)]));
  else if (t.kind === 'fg') res = lastJson(runPython([cutScript, 'fg', rawPath, out, String(t.w), String(t.h)]));
  else res = lastJson(runPython([cutScript, 'sticker', rawPath, out, String(t.w), String(t.h), String(t.pad || 0.05)]));
  return res;
}

function summarize(t, st) {
  if (t.kind === 'scene') return `${t.out} ${st.w}x${st.h} JPEG ${fmtKB(st.bytes)}`;
  const a = st.alpha_pct || {};
  const extra = t.kind === 'fg'
    ? ` | 透明 ${a.transparent}% / 半透明 ${a.semi}% / 不透明 ${a.opaque}% | 四角=${(st.corners || []).join(',')} | 中心可见 ${st.center_visible_pct}% | 残留品红=${st.magenta_left}`
    : ` | 透明 ${a.transparent}% / 半透明 ${a.semi}% / 不透明 ${a.opaque}% | 四角=${(st.corners || []).join(',')} | 残留品红=${st.magenta_left} | 主体 ${st.content_pct?.w}%x${st.content_pct?.h}%`;
  return `${t.out} ${st.w}x${st.h} ${st.mode} ${fmtKB(st.bytes)}${extra}`;
}

async function runPool(items, limit, fn) {
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const i = cursor++;
      await fn(items[i], i);
    }
  });
  await Promise.all(workers);
}

function checkTask(t, st) {
  const probs = [];
  if (!st) return ['缺失'];
  if (t.kind === 'scene') {
    if (st.format !== 'JPEG') probs.push('不是 JPEG');
    if (st.w !== t.w || st.h !== t.h) probs.push(`尺寸 ${st.w}x${st.h} ≠ ${t.w}x${t.h}`);
  } else {
    if (st.mode !== 'RGBA') probs.push('不是 RGBA');
    if (st.w !== t.w || st.h !== t.h) probs.push(`尺寸 ${st.w}x${st.h} ≠ ${t.w}x${t.h}`);
    // 前景层是四角/边缘的物件自然延伸出画面，四角有内容是正常的；只有扭蛋机贴片要求四角全透明。
    if (t.kind === 'sticker' && (st.corners || []).some((c) => c !== 0)) probs.push('四角不是全透明');
    if ((st.alpha_pct?.transparent ?? 0) < (t.kind === 'fg' ? 45 : 25)) probs.push('透明区域过少');
    if ((st.magenta_left ?? 9999) > 30) probs.push(`可见区残留品红 ${st.magenta_left}`);
    if (t.kind === 'fg' && (st.center_visible_pct ?? 100) > 2.0) probs.push(`中间不透明过多 ${st.center_visible_pct}%`);
  }
  return probs;
}

async function cmdCheck(selected) {
  let ok = true;
  let total = 0;
  for (const t of selected) {
    const p = join(outDir, t.out);
    if (!existsSync(p)) {
      console.log(`  ✗ ${t.out} 缺失`);
      ok = false;
      continue;
    }
    const st = inspect(p);
    total += st.bytes;
    const probs = checkTask(t, st);
    console.log(`  ${probs.length ? '✗' : '✓'} ${summarize(t, st)}${probs.length ? '  ← ' + probs.join('；') : ''}`);
    if (probs.length) ok = false;
  }
  console.log('─'.repeat(56));
  console.log(`V5 场景美术 ${selected.length} 张：${ok ? '全部通过' : '存在问题'}｜总大小 ${fmtKB(total)}`);
  return ok;
}

async function main() {
  if (hasFlag('help') || hasFlag('h')) {
    console.log('用法：node design/travel-v5/gen-v5-art.mjs [--only room-v5,post-v5,room-v5-fg,post-v5-fg,capsule-machine|scenes|fg|capsule|all] [--force] [--raw-only] [--cut-only] [--check] [--preview]');
    return;
  }
  const selected = selectTasks(optValue('only'));

  if (hasFlag('check')) {
    const ok = await cmdCheck(selected);
    if (!ok) process.exitCode = 1;
    return;
  }

  if (hasFlag('preview')) {
    const machine = optOf('machine', '78.5,47,19.5');
    const out = runPython([composeScript, 'preview', outDir, here, machine]);
    process.stdout.write(out);
    return;
  }

  await mkdir(outDir, { recursive: true });
  await mkdir(rawDir, { recursive: true });
  const force = hasFlag('force');
  const rawOnly = hasFlag('raw-only');
  const cutOnly = hasFlag('cut-only');

  const failed = [];
  let done = 0;

  // 1) 生成（需要 key 时才读；并发 4）
  const needGen = [];
  for (const t of selected) {
    const raw = findRaw(t);
    if (!cutOnly && (!raw || force)) needGen.push(t);
  }
  let genKey = null;
  const genErrors = new Map();
  if (needGen.length) {
    try {
      genKey = await readKey();
      SECRET = genKey;
    } catch (e) {
      console.error('✗ ' + scrub(e.message));
      console.error('  API 不可用：未生成任何新图（不会伪造素材）。');
      process.exitCode = 1;
      return;
    }
    await runPool(needGen, 4, async (t) => {
      try {
        const prompt = (await readFile(join(here, t.prompt), 'utf8')).trim();
        if (!prompt) throw new Error('prompt 文件为空：' + t.prompt);
        const g = await generateRaw(t, genKey, prompt);
        console.log(`✓ ${t.name} 原图 ${t.gen} ${fmtKB(g.bytes)} → raw/${t.name}${g.ext}`);
      } catch (e) {
        const msg = scrub(e && e.message ? e.message : e);
        genErrors.set(t.name, msg);
        failed.push(t.name + ': ' + msg);
        console.error(`✗ ${t.name} 生成失败：${msg}`);
      }
    });
  }

  // 2) 后处理 + 汇总
  for (const t of selected) {
    if (genErrors.has(t.name)) continue;
    const raw = findRaw(t);
    if (!raw) {
      if (!rawOnly) {
        failed.push(t.name + ': 没有原图');
        console.error(`✗ ${t.name} 没有原图`);
      }
      continue;
    }
    if (rawOnly) {
      done++;
      console.log(`  · ${t.name} 仅出原图，未做成品`);
      continue;
    }
    try {
      const st = postprocess(t, raw);
      const probs = checkTask(t, st);
      console.log(`  → ${summarize(t, st)}${probs.length ? '  ← ' + probs.join('；') : ''}`);
      if (probs.length) throw new Error('成品验收不通过：' + probs.join('；'));
      done++;
    } catch (e) {
      const msg = scrub(e && e.message ? e.message : e);
      failed.push(t.name + ' 后处理: ' + msg);
      console.error(`✗ ${t.name} 后处理失败：${msg}`);
    }
  }

  console.log('─'.repeat(56));
  console.log(`本次完成 ${done}/${selected.length}，失败 ${failed.length}`);
  if (failed.length) {
    console.log('失败项：\n  ' + failed.join('\n  '));
    process.exitCode = 1;
  }
  if (rawOnly) {
    console.log('仅出原图模式：未做成品；随后可跑 --cut-only 或默认模式。');
    return;
  }
  const ok = await cmdCheck(selected);
  if (!ok) process.exitCode = 1;
}

try {
  await main();
} catch (e) {
  console.error('✗ ' + scrub(e && e.stack ? e.stack : e));
  process.exitCode = 1;
}
