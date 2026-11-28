import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MOOD_ANIM } from '../../core/mood.js';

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
