#!/usr/bin/env node
/**
 * build-client.mjs —— 由 lib/client/parts/*.js 拼出 lib/client.js（并注入 build id）
 *
 * 为什么要有这一步：
 *   DSH 运行时只加载 lib/client.js 一个文件（宿主只认 package.json 的 exports["./client"]），
 *   而且本仓库没有构建工具链（package.json 无 scripts、无 bundler）。
 *   所以「把 3.2k 行的 client.js 按职责拆开」只能做成“源码在 parts/、产物在 client.js”：
 *   parts 是**片段**（不是 ESM 模块，不能被 import），按文件名序**逐字节**拼接，
 *   拼出来的 client.js 必须是可运行的那一份。
 *
 * build id（SPEC-C8 / ADR-002 §2.3）：
 *   id = sha256(parts 拼接结果)；在产物最前面注入一行 `var SPG_BUILD = '<id>';`，
 *   客户端拿它和快照里的 build.id 比对。注入行**不参与** id 计算（否则 id 自指），
 *   所以 id 只由 parts 决定；产物 = 注入行 + parts，用同一个纯函数 withBuildId 生成。
 *   lib/client-build.json 记录 id / fileSha256(最终产物) / bytes / lines / builtAt，
 *   宿主启动时用 fileSha256 校验产物是否过期。
 *
 * 用法：
 *   node scripts/build-client.mjs            # 生成 lib/client.js + lib/client-build.json
 *   node scripts/build-client.mjs --check    # 校验「产物 == 注入后的 parts」+ fileSha256 自洽
 *                                            # precommit / deploy 用它防止手改产物造成漂移
 *
 * 硬约束：
 *   1) parts 的顺序 = 文件名字典序，必须用两位数字前缀（00-、10-、20-…）。
 *   2) 拼接是纯文本相加，不加分隔符、不加生成头 —— 唯一额外内容是那一行 build 常量。
 *   3) 产物必须能被当作**脚本**解析（不是 ESM：client.js 是 IIFE，没有 import/export），
 *      用 vm.Script 编译一遍，语法错在这里就拦住，不留给 deploy。
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const partsDir = join(root, 'lib', 'client', 'parts');
const outFile = join(root, 'lib', 'client.js');
const buildFile = join(root, 'lib', 'client-build.json');
const checkOnly = process.argv.includes('--check');

function fail(msg) {
  console.error('[build-client] ✗ ' + msg);
  process.exit(1);
}

/** sha256 → 小写 hex（id 与 fileSha256 同口径）。 */
function sha256(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/**
 * 把 build id 注入拼接结果（build 与 --check 共用的纯函数）。
 * 常量放在产物最顶部、10-boot 的 IIFE 之前：`var` 在脚本作用域里，IIFE 内的客户端可直接读。
 * 只依赖入参，不碰文件系统，保证 --check 能逐字节复算。
 */
function withBuildId(src, id) {
  return 'var SPG_BUILD = ' + JSON.stringify(id) + ';\n' + src;
}

let names;
try {
  names = readdirSync(partsDir).filter((n) => n.endsWith('.js')).sort();
} catch (err) {
  fail('读不到 parts 目录：' + partsDir + '（' + err.message + '）');
}
if (!names.length) fail('parts 目录里没有任何 .js');

const parts = names.map((name) => {
  const file = join(partsDir, name);
  const text = readFileSync(file, 'utf8');
  if (text.charCodeAt(0) === 0xfeff) fail(name + ' 带 UTF-8 BOM；parts 一律不要 BOM（会拼进产物里）');
  return { name, text, lines: text.split('\n').length - 1 };
});

/**
 * 把 core/fight.js（ESM 纯规则）转成 classic script 片段，注入客户端。
 *
 * 这些规则同时被 node --test 直接 import（test/core/fight.test.mjs），
 * 这里只做一件事：把行首 `export function|const` 改成普通声明，再挂到
 * globalThis.SPG_FIGHT。这样只有一份规则实现，浏览器/Node 不会漂移。
 *
 * 约定：core/fight.js 不 import、不 export default / export { ... }。
 */
function fightModuleSource() {
  const file = join(root, 'core', 'fight.js');
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch (err) {
    fail('读不到 core/fight.js：' + file + '（' + err.message + '）');
  }
  const names = [];
  text.replace(
    /^export\s+(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z_$][\w$]*)/gm,
    (whole, name) => { names.push(name); return whole; },
  );
  const code = text.replace(/^export\s+/gm, '');
  if (/^\s*(?:import|export)\b/m.test(code)) {
    fail('core/fight.js 只能使用行首 export function/const（构建器无法转换 import、export default 或 export { ... }）');
  }
  if (!names.length) fail('core/fight.js 没有任何导出');
  const unique = [...new Set(names)];
  return '\n;(function () {\n' + code
    + '\n;globalThis.SPG_FIGHT = Object.freeze({ ' + unique.map((n) => n + ': ' + n).join(', ') + ' });\n'
    + '})();\n';
}

const fightPart = fightModuleSource();
const src = fightPart + parts.map((p) => p.text).join('');
const id = sha256(src);
const bundle = withBuildId(src, id);

// 产物必须是合法**脚本**（IIFE，非 ESM）。语法错在这里爆，别等到 deploy 的 node --check。
try {
  new vm.Script(bundle, { filename: 'lib/client.js' });
} catch (err) {
  const where = err.stack ? String(err.stack).split('\n').slice(0, 6).join('\n') : String(err);
  fail('拼出来的产物语法不合法：\n' + where);
}

if (checkOnly) {
  let cur = '';
  try {
    cur = readFileSync(outFile, 'utf8');
  } catch {
    fail('产物不存在：' + outFile);
  }
  if (cur !== bundle) {
    const a = cur.split('\n');
    const b = bundle.split('\n');
    let i = 0;
    while (i < a.length && i < b.length && a[i] === b[i]) i += 1;
    fail(
      'lib/client.js 与 parts 生成的结果不一致（第 ' + (i + 1) + ' 行起不同）。\n' +
        '        产物该由 parts 生成（含顶部 SPG_BUILD 注入），别手改产物：跑 node scripts/build-client.mjs',
    );
  }

  let meta = null;
  try {
    meta = JSON.parse(readFileSync(buildFile, 'utf8'));
  } catch (err) {
    fail(
      '读不到或解析不了 lib/client-build.json（' + err.message + '）。\n' +
        '        跑 node scripts/build-client.mjs 重新生成',
    );
  }
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) {
    fail('lib/client-build.json 不是对象；跑 node scripts/build-client.mjs 重新生成');
  }

  const actualSha = sha256(cur);
  if (meta.fileSha256 !== actualSha) {
    fail(
      'lib/client-build.json 的 fileSha256 与 lib/client.js 不一致：\n' +
        '        json = ' + String(meta.fileSha256) + '\n' +
        '        实际 = ' + actualSha + '\n' +
        '        产物或元数据过期（部署会拒绝旧 bundle），跑 node scripts/build-client.mjs',
    );
  }
  if (meta.id !== id) {
    fail(
      'lib/client-build.json 的 id 与 parts 计算值不一致：\n' +
        '        json = ' + String(meta.id) + '\n' +
        '        实际 = ' + id + '\n' +
        '        跑 node scripts/build-client.mjs 重新生成',
    );
  }
  const actualBytes = Buffer.byteLength(cur, 'utf8');
  if (meta.bytes !== actualBytes) {
    fail('lib/client-build.json 的 bytes 过期：json = ' + String(meta.bytes) + '，实际 = ' + actualBytes);
  }
  const actualLines = cur.split('\n').length;
  if (meta.lines !== actualLines) {
    fail('lib/client-build.json 的 lines 过期：json = ' + String(meta.lines) + '，实际 = ' + actualLines);
  }

  console.log(
    '[build-client] ✓ 产物与 parts + fight 规则一致（' + parts.length + ' 个片段，' + actualLines + ' 行，build ' + id + '）',
  );
  console.log('[build-client] ✓ client-build.json.fileSha256 == sha256(lib/client.js)');
  process.exit(0);
}

writeFileSync(outFile, bundle);
// 无头 harness 读的是 test/harness/client.js 这份副本；不跟着更新就会出现“源码绿、harness 还是旧面板”。
try {
  writeFileSync(join(root, 'test', 'harness', 'client.js'), bundle);
} catch (err) {
  console.warn('[build-client] harness client 同步失败：' + String(err && err.message || err));
}
const meta = {
  id,
  fileSha256: sha256(bundle),
  bytes: Buffer.byteLength(bundle, 'utf8'),
  lines: bundle.split('\n').length,
  builtAt: new Date().toISOString(),
};
writeFileSync(buildFile, JSON.stringify(meta, null, 2) + '\n');

console.log('[build-client] ✓ 已生成 lib/client.js ← ' + parts.length + ' 个片段 + core/fight.js');
for (const p of parts) console.log('    ' + p.name.padEnd(24) + String(p.lines).padStart(6) + ' 行');
console.log('    ' + '合计'.padEnd(22) + String(src.split('\n').length).padStart(6) + ' 行');
console.log('[build-client] ✓ 已写 lib/client-build.json（build ' + id + '，' + meta.bytes + ' bytes）');
