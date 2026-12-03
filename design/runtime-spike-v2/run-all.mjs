#!/usr/bin/env node
/**
 * S1b 一条命令复现：解码 → 短循环窗口 → 图集/编码/PSNR → 预览条。
 *
 * 用法：
 *   node design/runtime-spike-v2/run-all.mjs --out D:\pet\runtime-spike-v2-work\out
 *   node design/runtime-spike-v2/run-all.mjs --out ... --skip-extract --skip-windows  # 只重跑打包
 *
 * 注意：本会话沙箱里 Node 子进程不能写仓库目录（EPERM），所以二进制和 JSON 都落在 --out；
 * atlas.json / actions.json 需要由 agent 用 write 工具复制回 design/runtime-spike-v2/。
 * 在普通终端里 run-all 会尝试自动复制，失败只提示、不中断。
 */

import path from 'node:path';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const has = (k) => argv.includes(k);
const OUT = path.resolve(arg('--out', 'D:\\pet\\runtime-spike-v2-work\\out'));
const PRIMARY = arg('--primary', 'q90');
const DILATE = arg('--dilate', '2');
const NODE = process.execPath;

const steps = [];
if (!has('--skip-extract')) {
  steps.push(['extract', [path.join(HERE, 'extract.mjs'), '--out', OUT]]);
}
if (!has('--skip-windows')) {
  steps.push(['window-search', [path.join(HERE, 'window-search.mjs'), '--out', OUT,
    '--walk-clip', arg('--walk-clip', '移动-赶路')]]);
}
steps.push(['atlas-pack', [path.join(HERE, 'atlas-pack.mjs'), '--out', OUT, '--primary', PRIMARY, '--dilate', DILATE]]);
steps.push(['preview-strip', [path.join(HERE, 'preview-strip.mjs'), '--out', OUT]]);
steps.push(['validate', [path.join(HERE, 'validate.mjs'), '--out', OUT]]);

const t0 = Date.now();
for (const [name, args] of steps) {
  console.log(`\n===== ${name} =====`);
  // stdio 必须是 inherit/ignore：本机沙箱禁止管道 stdio（EPERM）
  const r = spawnSync(NODE, args, { stdio: 'inherit' });
  if (r.status !== 0) {
    console.error(`[run-all] ${name} 失败（status=${r.status}），中止`);
    process.exit(r.status || 1);
  }
}
console.log(`\n[run-all] 完成，用时 ${((Date.now() - t0) / 1000).toFixed(0)}s，产物在 ${OUT}`);

// 普通终端下尝试把两个小 JSON 复制回 design/；沙箱里会 EPERM，只提示。
for (const f of ['atlas.json', 'actions.json']) {
  const src = path.join(OUT, f);
  const dst = path.join(HERE, f);
  try {
    fs.copyFileSync(src, dst);
    console.log(`[run-all] 已复制 ${f} -> ${dst}`);
  } catch (e) {
    console.log(`[run-all] 无法写 ${dst}（${e.code}）。源文件：${src}；请用 write 工具或普通终端复制。`);
  }
}

const metricsFile = path.join(OUT, 'metrics.json');
if (fs.existsSync(metricsFile)) {
  const m = JSON.parse(fs.readFileSync(metricsFile, 'utf8'));
  console.log('\n===== 四个数 =====');
  for (const [name, v] of Object.entries(m.variants)) {
    const worst = Math.min(...Object.values(v.psnr).map((p) => p.psnrAlignedMean ?? 99));
    console.log(`${name.padEnd(9)} total=${(v.totalBytes / 1024 / 1024).toFixed(2)}MiB ` +
      `first=${(v.firstPageBytes / 1024).toFixed(0)}KB worstPSNR=${worst}dB`);
  }
  console.log('primary=' + PRIMARY + '；预算：total<=5MiB, first<=0.8MiB, q90PSNR>=32dB');
}
