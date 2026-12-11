#!/usr/bin/env node
/**
 * atlas-gate.mjs —— 图集构建期门禁（assets/pet/atlas/atlas.json）。
 *
 * 为什么需要它：图集是运行期唯一的美术输入，坏一页/坏一个矩形不会让 node --check
 * 或单元测试变红，只会在用户屏幕上变成空白或错位。这个门禁在提交/部署前把
 * "页文件、头、尺寸、帧矩形、总体积"逐条量出来。
 *
 * 用法：
 *   node scripts/atlas-gate.mjs                    # 校验仓库内 assets/pet/atlas
 *   node scripts/atlas-gate.mjs --dir <dir>        # 负向测试/其它图集目录
 *   node scripts/atlas-gate.mjs --json             # 机器可读
 *
 * 校验项：
 *   · version 是正整数；
 *   · sourceSize 是 [正数宽, 正数高]；
 *   · pages 非空、id 唯一、宽高为正；
 *   · 每页 image 文件存在、非空、RIFF/WEBP 头合法（RIFF size 与文件长度一致）；
 *   · 所有页文件总字节 < 32 MiB（R70：45 段素材全量入图集；页仍按需懒加载，首屏预算单独看）；
 *   · actions 非空；每个 action 帧数 > 0；frame.page 有定义；
 *   · 每个 frame.rect 是 [x,y,w,h]，且在所属页尺寸内。
 *
 * 退出码：0 全过；1 任一失败。
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const argv = (name, dflt) => {
  const i = args.indexOf('--' + name);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : dflt;
};
const JSON_OUT = args.includes('--json');
const MAX_TOTAL_BYTES = 32 * 1024 * 1024;
const DEFAULT_DIR = fileURLToPath(new URL('../assets/pet/atlas/', import.meta.url));

let dir = resolve(argv('dir', DEFAULT_DIR));
if (existsSync(dir) && statSync(dir).isFile()) dir = dirname(dir);

const checks = [];
function check(name, ok, actual, expected) {
  checks.push({ name, ok: !!ok, actual: String(actual), expected: String(expected) });
  return !!ok;
}
const isFiniteNumber = (value) => typeof value === 'number' && Number.isFinite(value);
const isPositiveInt = (value) => Number.isInteger(value) && value > 0;
const fmtMiB = (bytes) => (bytes / 1024 / 1024).toFixed(2) + ' MiB';

function readWebpHeader(file) {
  const bytes = readFileSync(file);
  if (bytes.length < 12) return { ok: false, detail: '文件过短（' + bytes.length + ' B）' };
  const riff = bytes.toString('ascii', 0, 4);
  const webp = bytes.toString('ascii', 8, 12);
  const riffSize = bytes.readUInt32LE(4);
  if (riff !== 'RIFF') return { ok: false, detail: '缺少 RIFF 头（实际 ' + JSON.stringify(riff) + '）' };
  if (webp !== 'WEBP') return { ok: false, detail: '缺少 WEBP 头（实际 ' + JSON.stringify(webp) + '）' };
  if (riffSize + 8 !== bytes.length) {
    return { ok: false, detail: 'RIFF size=' + riffSize + ' 与文件长度 ' + bytes.length + ' 不一致' };
  }
  return { ok: true, detail: 'RIFF/WEBP OK，' + bytes.length + ' B' };
}

function main() {
  check('atlas.json 存在', existsSync(join(dir, 'atlas.json')), join(dir, 'atlas.json'), '存在');
  if (!existsSync(join(dir, 'atlas.json'))) {
    finish();
    return;
  }

  let atlas = null;
  let parseError = null;
  try {
    atlas = JSON.parse(readFileSync(join(dir, 'atlas.json'), 'utf8'));
  } catch (error) {
    parseError = String((error && error.message) || error);
  }
  if (!check('atlas.json 可解析', !parseError, parseError || 'JSON OK', '合法 JSON')) {
    finish();
    return;
  }
  if (!check('atlas.json 是对象', atlas && typeof atlas === 'object' && !Array.isArray(atlas),
    atlas === null ? 'null' : Array.isArray(atlas) ? 'array' : typeof atlas, 'object')) {
    finish();
    return;
  }

  check('version', isPositiveInt(atlas.version), atlas.version, '正整数');
  check('sourceSize', Array.isArray(atlas.sourceSize) && atlas.sourceSize.length === 2
    && isFiniteNumber(atlas.sourceSize[0]) && atlas.sourceSize[0] > 0
    && isFiniteNumber(atlas.sourceSize[1]) && atlas.sourceSize[1] > 0,
  Array.isArray(atlas.sourceSize) ? '[' + atlas.sourceSize.join('×') + ']' : String(atlas.sourceSize),
  '[正数宽, 正数高]');

  const pages = Array.isArray(atlas.pages) ? atlas.pages : [];
  check('pages 非空', pages.length > 0, pages.length + ' 页', '> 0 页');

  const pageMap = new Map();
  const pageIds = new Set();
  let totalBytes = 0;
  for (let i = 0; i < pages.length; i += 1) {
    const page = pages[i];
    const label = 'pages[' + i + ']';
    if (!page || typeof page !== 'object') {
      check(label, false, String(page), '对象');
      continue;
    }
    const id = page.id;
    const idOk = typeof id === 'string' && id.length > 0;
    check(label + '.id', idOk, JSON.stringify(id), '非空字符串');
    if (idOk) {
      check(label + '.id 唯一', !pageIds.has(id), id, '不与前面的页重复');
      pageIds.add(id);
      pageMap.set(id, page);
    }
    check(label + '.w/h', isPositiveInt(page.w) && isPositiveInt(page.h), page.w + '×' + page.h, '正整数×正整数');

    if (typeof page.image !== 'string' || !page.image) {
      check(label + '.image', false, String(page.image), '非空文件名');
      continue;
    }
    const imagePath = resolve(dir, page.image);
    const insideDir = imagePath === dir || imagePath.startsWith(dir + sep);
    check(label + '.image 在目录内', insideDir, page.image, '图集目录内');
    if (!insideDir) continue;
    if (!existsSync(imagePath)) {
      check(label + '.image 存在', false, page.image, '文件存在');
      continue;
    }
    const stat = statSync(imagePath);
    check(label + '.image 存在', stat.isFile(), page.image, '是文件');
    check(label + '.image 非空', stat.size > 0, stat.size + ' B', '> 0 B');
    const header = readWebpHeader(imagePath);
    check(label + '.image 头', header.ok, header.detail, 'RIFF/WEBP 且 RIFF size 一致');
    if (stat.isFile()) totalBytes += stat.size;
  }

  check('总体积 < 32 MiB', totalBytes < MAX_TOTAL_BYTES, fmtMiB(totalBytes), '< 32.00 MiB');

  const actions = atlas.actions && typeof atlas.actions === 'object' && !Array.isArray(atlas.actions)
    ? atlas.actions : null;
  const actionNames = actions ? Object.keys(actions) : [];
  check('actions 非空', actionNames.length > 0, actionNames.length + ' 个动作', '> 0');

  let frameCount = 0;
  const actionSummary = [];
  let rectErrors = 0;
  for (const name of actionNames) {
    const action = actions[name];
    const frames = action && Array.isArray(action.frames) ? action.frames : [];
    check('action ' + name + ' 帧数', frames.length > 0, frames.length + ' 帧', '> 0 帧');
    actionSummary.push(name + '=' + frames.length);
    for (let i = 0; i < frames.length; i += 1) {
      const frame = frames[i];
      const label = name + '.frames[' + i + ']';
      frameCount += 1;
      if (!frame || typeof frame !== 'object') {
        check(label, false, String(frame), '对象');
        continue;
      }
      const page = pageMap.get(frame.page);
      if (!page) {
        check(label + '.page', false, JSON.stringify(frame.page), '已定义的 page id（可用：' + [...pageIds].join(',') + '）');
        continue;
      }
      const rect = frame.rect;
      if (!Array.isArray(rect) || rect.length !== 4 || !rect.every(isFiniteNumber)) {
        check(label + '.rect', false, JSON.stringify(rect), '[x, y, w, h] 四个数字');
        continue;
      }
      const [x, y, w, h] = rect;
      const rectOk = x >= 0 && y >= 0 && w > 0 && h > 0
        && x + w <= page.w && y + h <= page.h;
      if (!rectOk) {
        rectErrors += 1;
        if (rectErrors <= 5) {
          check(label + '.rect 在页内', false,
            'rect=[' + rect.join(',') + '] page=' + page.id + ' ' + page.w + '×' + page.h,
            '0 ≤ x,y；w,h > 0；x+w ≤ ' + page.w + '；y+h ≤ ' + page.h);
        }
      }
    }
  }
  if (rectErrors > 5) {
    check('其余帧矩形', false, rectErrors + ' 个越界（只列前 5 条）', '0 个越界');
  } else if (rectErrors > 0) {
    check('帧矩形汇总', false, rectErrors + ' 个越界', '0 个越界');
  } else {
    check('帧矩形全部在页内', true, frameCount + ' 帧', '0 个越界');
  }

  if (!JSON_OUT) {
    console.log('[atlas-gate] dir=' + dir);
    for (const entry of checks) {
      console.log('  ' + (entry.ok ? '✓' : '✗') + ' ' + entry.name
        + '：实测 ' + entry.actual + '，期望 ' + entry.expected);
    }
    console.log('[atlas-gate] 动作帧数：' + actionSummary.join(', '));
  }
  finish();
}

function finish() {
  const failed = checks.filter((entry) => !entry.ok);
  if (JSON_OUT) {
    console.log(JSON.stringify({ ok: failed.length === 0, dir, checks, failed: failed.length }, null, 2));
  } else if (failed.length === 0) {
    console.log('[atlas-gate] ✓ PASS（' + checks.length + ' 条检查）');
  } else {
    console.log('[atlas-gate] ✗ FAIL：' + failed.length + ' 条失败 / ' + checks.length + ' 条检查');
  }
  process.exitCode = failed.length === 0 ? 0 : 1;
}

try {
  main();
} catch (error) {
  check('执行', false, String((error && error.stack) || error), '无异常');
  finish();
}
