/**
 * 插件模块加载自检（快速门禁，秒级、不碰网络、不碰真实存档）
 *
 * 为什么需要它：`node --check` 只验语法，验不出"import 写错 / 引用了未定义的标识符"。
 * 2026-11-27 就踩过：一次批量改 import 的正则跨到了别的 import 块，把 node:fs、fileURLToPath、
 * Lifecycle 一起吞了 —— `node --check` 全绿，但插件在 DSH 里根本激活不了（/state 404）。
 * 这个脚本用桩 ctx 真的调一次 `apply()`，把这类错误在部署前打出来。
 *
 * 存档安全（2026-11-27 修）：`apply()` 会真的载入并**写**存档（新手礼包、饭票补发都是同步落盘），
 * 所以只"跑一次 apply"而不隔离 DSH_HOME，等于每次 commit / 每次回归都去改真实存档（违反 SPEC-B2）。
 * 唯一可靠的做法是在 **import 之前** 把 `DSH_HOME` 指向临时沙箱——`lib/save.js` 在模块求值时
 * 就读取了它，import 之后改已经晚了。跑完（含 process.exit）同步删除沙箱。
 *
 * 用法：node test/load-plugin.mjs [入口文件]
 * 退出码：0 通过；1 失败（会打印异常栈或失败的断言）
 */

import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';

const customEntry = process.argv[2];
const entry = customEntry || new URL('../lib/index.js', import.meta.url).pathname;
const target = String(entry).replace(/^\/+/, '').replace(/^([A-Za-z]:)/, '$1');
const url = new URL('file:///' + target.replace(/\\/g, '/'));

// ── 存档沙箱：必须在 import 之前设置 DSH_HOME ──────────────────────────
// 2026-11-27 事故后加固：删除前必须能证明 sandbox 是「本进程在 %TEMP% 下自建的目录」。
// 当天一个探针把 DSH_HOME 算成了用户主目录，清理时把真实 ~/.dsh 整目录删了。
const realHome = process.env.DSH_HOME || join(homedir(), '.dsh');
const SANDBOX_MARK = '.spg-sandbox';
const norm = (p) => resolve(p).replace(/[\\/]+$/, '').toLowerCase();
if (norm(realHome) === norm(homedir())) {
  throw new Error(`DSH_HOME 指向用户主目录（${realHome}），少了一层 .dsh，拒绝继续：见 docs/INCIDENT-2026-11-27.md`);
}
const sandbox = mkdtempSync(join(tmpdir(), 'spg-load-plugin-'));
writeFileSync(join(sandbox, SANDBOX_MARK), 'sandbox; safe to delete');
const sbState = join(sandbox, 'dsh-pet', 'sharkpig-games.json');
process.env.DSH_HOME = sandbox;

let cleaned = false;
function cleanup() {
  if (cleaned) return;
  cleaned = true;
  process.env.DSH_HOME = realHome;
  try {
    const underTemp = norm(sandbox).startsWith(norm(tmpdir()) + sep);
    const marked = existsSync(join(sandbox, SANDBOX_MARK));
    const notRealHome = norm(sandbox) !== norm(realHome);
    if (underTemp && marked && notRealHome) rmSync(sandbox, { recursive: true, force: true });
    else console.error('[spg] 拒绝删除非沙箱目录（缺标记或不在 %TEMP%）：' + sandbox);
  } catch { /* 文件被占用就留给系统 temp 清理 */ }
}
// 'exit' 在 process.exit() 时也会触发，且只允许同步操作（rmSync 正好是同步的）
process.once('exit', cleanup);

const failures = [];
const check = (cond, msg) => { if (!cond) failures.push(msg); };

const registered = [];
const ctx = {
  webServer: {
    port: 0,
    register(opts) {
      registered.push(opts);
      return { dispose() {} };
    },
  },
  on() {},
  effect(fn) { try { return fn(); } catch { return () => {}; } },
};

let mod;
let saveMod = null;
try {
  mod = await import(url.href);
  if (!customEntry) {
    // 默认入口：确认 save.js 里的 STATE_FILE 真的落在沙箱里（隔离生效的直接证据）
    saveMod = await import(new URL('../lib/save.js', import.meta.url).href);
  }
} catch (e) {
  console.error('✗ 模块导入失败：' + (e && e.message ? e.message : e));
  console.error(String(e && e.stack || '').split('\n').slice(0, 6).join('\n'));
  cleanup();
  process.exit(1);
}

check(typeof mod.apply === 'function', '模块没有导出 apply()');
check(typeof mod.name === 'string' && mod.name.length > 0, '模块没有导出 name');
check(Array.isArray(mod.inject) && mod.inject.includes('webServer'), 'inject 里没有 webServer');
if (!customEntry) {
  check(saveMod && typeof saveMod.STATE_FILE === 'string' && saveMod.STATE_FILE.startsWith(sandbox),
    '存档未隔离：STATE_FILE=' + (saveMod && saveMod.STATE_FILE) + '（应在 ' + sandbox + ' 下）');
}

if (!failures.length) {
  try {
    const out = mod.apply(ctx);
    if (out && typeof out.then === 'function') await out;
  } catch (e) {
    console.error('✗ apply() 抛异常：' + (e && e.message ? e.message : e));
    console.error(String(e && e.stack || '').split('\n').slice(0, 8).join('\n'));
    cleanup();
    process.exit(1);
  }
  check(registered.length >= 1, 'apply() 没有调用 ctx.webServer.register');
  const paths = registered.map((r) => r && r.path).filter(Boolean);
  check(paths.includes('/sharkpig-games'), '注册的路由前缀不是 /sharkpig-games（实际：' + paths.join(',') + '）');
  // apply() 真的写档（新手礼包 / 饭票）：写到了沙箱才算隔离成立
  if (!customEntry) {
    check(existsSync(sbState), 'apply() 没有在沙箱里落盘（无法证明写路径被重定向）');
  }
}

cleanup();
if (failures.length) {
  for (const f of failures) console.error('✗ ' + f);
  process.exit(1);
}

console.log('✓ 模块加载自检通过（apply 可执行，路由前缀 /sharkpig-games，存档已隔离到临时目录）');
// apply() 会起定时器（tick/menu/长轮询），这里直接退出，不要等它们
process.exit(0);
