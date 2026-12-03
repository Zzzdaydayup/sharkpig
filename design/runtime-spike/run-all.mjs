#!/usr/bin/env node
/**
 * 一条命令复现四个数（在没有沙箱限制的终端里跑）：
 *
 *   node design/runtime-spike/run-all.mjs
 *
 * 依次执行：
 *   extract.mjs    ffmpeg/libvpx-vp9 抽帧 + alpha 分析（本机已验证可用）
 *   atlas-build.mjs 生成 native / compact 两个图集 + PSNR
 *   shots.mjs      三张截图
 *   summary.mjs    汇总 summary.json
 *   perf.mjs       Chrome 性能采样 + 预览页截图（需要 Chrome；失败不影响前面产物）
 *   probe.mjs      Chrome 侧 VP9 alpha 探针（可选，--with-chrome）
 *
 * 参数：--out <目录>（默认 design/runtime-spike/out）、--with-chrome
 */

import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { HERE } from './lib.mjs';

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const OUT = path.resolve(arg('--out', path.join(HERE, 'out')));
const WITH_CHROME = argv.includes('--with-chrome');

function run(script, extra = [], { optional = false } = {}) {
  console.log(`\n=== ${script} ===`);
  const r = spawnSync(process.execPath, [path.join(HERE, script), '--out', OUT, ...extra], { stdio: 'inherit' });
  if (r.status !== 0) {
    if (optional) {
      console.warn(`[run-all] ${script} 失败（可选步骤，继续）`);
      return false;
    }
    console.error(`[run-all] ${script} 失败，终止`);
    process.exit(r.status ?? 1);
  }
  return true;
}

run('extract.mjs');
run('atlas-build.mjs', ['--variants', 'native,perclip,compact']);
run('psnr.mjs');
run('shots.mjs');
run('summary.mjs');
run('loop.mjs');

if (WITH_CHROME) run('probe.mjs', [], { optional: true });
run('perf.mjs', [], { optional: true });

console.log('\n全部产物在 ' + OUT);
