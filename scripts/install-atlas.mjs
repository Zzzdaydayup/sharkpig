#!/usr/bin/env node
/**
 * S1b 页图安装器：把工作目录里已经产出的图集装进仓库 assets/pet/atlas/。
 *
 * 用法（在普通终端里跑——沙箱里的子进程可能写不了仓库）：
 *   node scripts/install-atlas.mjs --from D:\pet\runtime-spike-v2-work\out --to assets/pet/atlas
 *
 * 装什么：atlas.json + atlas-0.webp … atlas-(N-1).webp（页数以 atlas.json 的 pages 为准；
 * 2026-12-05 的 R6-A 图集是 17 页，旧版是 9 页）。
 * 纪律：
 *   · 先校验、后写盘：页图缺一个、atlas.json 的 pages 与文件名对不上、页图是空文件，
 *     一律 exit 1，目标目录一个字节都不动；
 *   · 写盘走「临时文件 → rename」，复制/改名中途失败会回滚，不留下半套；
 *   · 不联网、不跑 npm、不删任何目录。
 *
 * 退出码：0 成功；1 校验或复制失败。
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs';
import { basename, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
/** 页数不再写死：以 atlas.json 的 pages 为准（R6-A 起 17 页；旧版是 9 页）。 */
const pageName = (index) => `atlas-${index}.webp`;
/** 临时/备份文件名带 pid，避免并发安装互相踩 */
const suffix = () => `${process.pid}-${Date.now().toString(36)}`;

function usage(stream = process.stdout) {
  stream.write(
    [
      '用法：node scripts/install-atlas.mjs --from <产出目录> [--to <目标目录>]',
      '',
      '  --from   atlas.json + atlas-0.webp..atlas-8.webp 所在目录（S1b 的 out/）',
      '  --to     目标目录，默认 <仓库>/assets/pet/atlas',
      '',
      `校验全部通过才复制；9 个文件缺一个就 exit 1，不写半套。`,
    ].join('\n') + '\n',
  );
}

function fail(message) {
  process.stderr.write('✗ ' + message + '\n');
  process.exit(1);
}

function parseArgs(argv) {
  const out = { from: '', to: join(ROOT, 'assets', 'pet', 'atlas'), help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      out.help = true;
      continue;
    }
    if (arg === '--from' || arg === '--to') {
      const value = argv[i + 1];
      if (!value || value.startsWith('--')) fail(arg + ' 缺少值（--help 看用法）');
      out[arg.slice(2)] = value;
      i += 1;
      continue;
    }
    if (arg.startsWith('--from=')) {
      out.from = arg.slice('--from='.length);
      continue;
    }
    if (arg.startsWith('--to=')) {
      out.to = arg.slice('--to='.length);
      continue;
    }
    fail('无法识别的参数：' + arg + '（--help 看用法）');
  }
  return out;
}

/** 读 atlas.json；任何形状问题都直接失败（不猜、不兜底） */
function readAtlas(fromDir) {
  const file = join(fromDir, 'atlas.json');
  if (!existsSync(file)) fail('源目录缺少 atlas.json：' + file);
  let atlas = null;
  try {
    atlas = JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    fail('atlas.json 不是合法 JSON：' + file + '（' + (e && e.message) + '）');
  }
  if (!atlas || typeof atlas !== 'object' || Array.isArray(atlas)) {
    fail('atlas.json 顶层必须是对象：' + file);
  }
  return atlas;
}

/**
 * 校验页图与 atlas.json 一一对应，返回待复制清单。
 * 顺序固定：先 atlas.json，再 atlas-0..N-1；任何一项不合格都不会碰目标目录。
 */
function validate(fromDir, atlas) {
  const pages = atlas.pages;
  if (!Array.isArray(pages)) fail('atlas.json 缺少 pages 数组');
  if (pages.length < 1) fail('atlas.json 的 pages 不能为空');

  const files = [];
  const atlasFile = join(fromDir, 'atlas.json');
  files.push({ name: 'atlas.json', from: atlasFile, size: statSync(atlasFile).size });

  const seen = new Set();
  pages.forEach((page, index) => {
    if (!page || typeof page !== 'object') fail(`pages[${index}] 不是对象`);
    const name = typeof page.image === 'string' ? page.image : '';
    const want = pageName(index);
    if (name !== want) {
      fail(`pages[${index}].image = ${JSON.stringify(name)}，应为 ${want}（页序必须与文件名一致）`);
    }
    if (seen.has(name)) fail('pages 出现重复文件：' + name);
    seen.add(name);
    const file = join(fromDir, name);
    if (!existsSync(file)) fail('缺少页图：' + file);
    const size = statSync(file).size;
    if (!(size > 0)) fail('页图是空文件：' + file);
    files.push({ name, from: file, size });
  });

  for (let index = 0; index < pages.length; index += 1) {
    if (!seen.has(pageName(index))) fail('atlas.json 没有引用 ' + pageName(index));
  }
  return files;
}

/**
 * 临时文件 → rename；失败时把已改名的恢复、临时文件清掉。
 * 这样即使复制到一半磁盘满，最多留下「旧图集」或「完全没有」，不会有半套页图。
 */
function install(files, toDir) {
  mkdirSync(toDir, { recursive: true });
  const tag = suffix();
  const staged = [];

  try {
    for (const file of files) {
      const tmp = join(toDir, '.' + file.name + '.tmp-' + tag);
      copyFileSync(file.from, tmp);
      staged.push({ tmp, dest: join(toDir, file.name), backup: '', renamed: false });
    }
    for (const item of staged) {
      if (existsSync(item.dest)) {
        const backup = join(toDir, '.' + basename(item.dest) + '.bak-' + tag);
        renameSync(item.dest, backup);
        item.backup = backup;
      }
      renameSync(item.tmp, item.dest);
      item.renamed = true;
    }
    for (const item of staged) {
      if (item.backup) {
        try { rmSync(item.backup, { force: true }); } catch { /* 备份删不掉不影响新文件 */ }
      }
    }
    return staged.length;
  } catch (e) {
    for (const item of staged.reverse()) {
      try {
        if (item.renamed) {
          if (item.backup && existsSync(item.backup)) {
            rmSync(item.dest, { force: true });
            renameSync(item.backup, item.dest);
          } else {
            rmSync(item.dest, { force: true });
          }
        } else if (item.backup && existsSync(item.backup)) {
          renameSync(item.backup, item.dest);
        }
      } catch { /* 回滚失败时把临时文件留着，人工能看出来 */ }
      try { rmSync(item.tmp, { force: true }); } catch { /* ignore */ }
    }
    fail('复制失败，已回滚（目标目录保持原样）：' + (e && e.message ? e.message : String(e)));
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) return usage();

  if (!args.from) {
    usage(process.stderr);
    fail('缺少 --from（S1b 产出目录）');
  }
  const fromDir = isAbsolute(args.from) ? args.from : resolve(process.cwd(), args.from);
  const toDir = isAbsolute(args.to) ? args.to : resolve(process.cwd(), args.to);

  if (!existsSync(fromDir)) fail('源目录不存在：' + fromDir);
  const atlas = readAtlas(fromDir);
  const files = validate(fromDir, atlas);

  const count = install(files, toDir);
  const total = files.reduce((sum, file) => sum + file.size, 0);
  process.stdout.write(`✓ 安装完成：${count} 个文件 → ${toDir}\n`);
  process.stdout.write(`  atlas.json + ${atlas.pages.length} 页图，共 ${total} 字节（${(total / 1024 / 1024).toFixed(2)} MiB）\n`);
}

main();
