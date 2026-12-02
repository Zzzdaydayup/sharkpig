import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MOOD_ANIM } from '../../core/mood.js';
import { scanWebmAlpha } from '../../scripts/webm-alpha.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ANIM_DIR = join(ROOT, 'pet', '鲨猪-animation');

/**
 * 素材清点：代码里会去投的每一个片段名，都必须在 pet/ 里真的存在。
 *
 * 为什么需要这条：`/anim` 只校验 URL 格式，不校验文件存在——片段缺失时
 * 宿主照样返回 ok，客户端 404 后什么都不播。表现就是"这个功能没动画"，
 * 而且日志里只有一句含糊的"站岗动画被拒"。缺素材必须在这里红。
 */
test('代码引用的每个片段在 pet/ 里都有对应 webm', () => {
  const character = JSON.parse(readFileSync(join(ROOT, 'config', 'character.json'), 'utf8'));
  const names = new Set([
    character.clips.eat,
    character.clips.aftertaste,
    character.clips.walk,
    character.clips.guard,
    ...character.clips.idle,
  ]);
  for (const cfg of Object.values(MOOD_ANIM)) {
    names.add(cfg.enter);
    names.add(cfg.loop);
    names.add(cfg.exit);
  }
  const missing = [...names].filter((n) => !existsSync(join(ANIM_DIR, n + '.webm')));
  assert.equal(missing.length, 0, '缺少素材（会导致静默 404，功能看起来"没动画"）：' + missing.join(', '));
});

test('pet/ 目录里确实有素材（防止把 pet/ 加进 .gitignore 或打包时漏掉）', () => {
  assert.ok(existsSync(ANIM_DIR), '找不到 pet/鲨猪-animation 目录');
  const configFile = join(ROOT, 'pet', '鲨猪-config.jsonc');
  assert.ok(existsSync(configFile), '找不到 pet/鲨猪-config.jsonc');
});

/**
 * 每个片段都必须带**真** alpha：透明区不能被编成"整帧不透明的占位平面"。
 *
 * 为什么需要这条：2026-11-28 的「吃什么-舔嘴回味-短」是从成品 webm 裁一段再编码的，
 * 而 ffmpeg 解不出 VP9 的 alpha，编码器就把 alpha 写成了整帧不透明。文件本身仍然
 * `alpha_mode=1`、ffprobe 全绿、播放不报错 —— 只是在桌面上露出一整块绿幕（用户 12-02 报的 bug）。
 * 结构标签骗得过 ffprobe，只能量 alpha 平面的字节量：见 scripts/webm-alpha.mjs。
 */
test('每个片段的 alpha 都有真实透明区（不能是全不透明的占位 alpha）', () => {
  const files = readdirSync(ANIM_DIR).filter((f) => f.endsWith('.webm'));
  assert.ok(files.length > 0, 'pet/鲨猪-animation 里没有 webm');
  const bad = [];
  for (const f of files) {
    const r = scanWebmAlpha(join(ANIM_DIR, f));
    if (r.opaque) {
      bad.push(`${f}（${r.alphaFrames}/${r.frames} 帧有 alpha，最大 alpha 只有 ${r.alphaMax} 字节，均值 ${r.alphaBytesPerFrame}）`);
    }
  }
  assert.equal(
    bad.length,
    0,
    '这些片段没有真 alpha，播放时会露出绿幕（用 scripts/rekey-*-from-kit.ps1 从母片重抠）：\n  ' + bad.join('\n  '),
  );
});
