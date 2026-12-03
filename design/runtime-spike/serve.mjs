#!/usr/bin/env node
/**
 * 起一个本地静态服务，给 PM 直接打开预览页 / 看图集用。
 *
 *   node design/runtime-spike/serve.mjs               # 默认服务 design/runtime-spike/out
 *   node design/runtime-spike/serve.mjs --out D:/pet/runtime-spike-work/out
 *
 * 打开：
 *   http://127.0.0.1:<port>/design/runtime-spike/preview.html?atlas=/out/atlas.json
 *   （终端会把完整 URL 打出来；Ctrl+C 结束）
 */

import path from 'node:path';
import { startServer, HERE } from './lib.mjs';

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const OUT = path.resolve(arg('--out', path.join(HERE, 'out')));
const PORT = Number(arg('--port', '0'));

const server = await startServer({ outDir: OUT, port: PORT });
const base = server.url;
console.log('静态服务已启动（Ctrl+C 结束）');
console.log('  预览页   ' + base + '/design/runtime-spike/preview.html?atlas=/out/atlas.json');
console.log('  图集 PNG ' + base + '/out/compact/page-00.png');
console.log('  截图 a/b ' + base + '/out/shot-a-actions.png  ' + base + '/out/shot-b-atlas-vs-source.png');
console.log('  输出目录 ' + OUT);
