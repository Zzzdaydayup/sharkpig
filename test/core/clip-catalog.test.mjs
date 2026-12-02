import { test } from 'node:test';
import assert from 'node:assert/strict';

import { CLIP_MS, CLIP_FRAMES, clipMs, hasClip } from '../../core/clip-catalog.js';
import { readWebmMeta } from '../../scripts/webm-meta.mjs';
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ANIM_DIR = join(ROOT, 'pet', '鲨猪-animation');

/**
 * 目录必须与素材一致。
 *
 * 为什么：编排器的单一时基建立在 CLIP_MS 上。素材重新生成（时长/帧数变了）而目录没重建，
 * 换片就会"早投/晚投"——晚投就是空窗，早投就是切在半截。以前 DURATION_HINTS 是手填的，
 * 这类漂移只能靠肉眼发现；现在素材一动这条就红。
 */
test('clip-catalog 与 pet/ 下的 webm 实测一致（改素材后要重跑 build-clip-catalog）', () => {
  const files = readdirSync(ANIM_DIR).filter((f) => f.endsWith('.webm'));
  assert.ok(files.length > 0, '素材目录是空的');
  const seen = new Set();
  for (const f of files) {
    const name = f.slice(0, -'.webm'.length);
    seen.add(name);
    const meta = readWebmMeta(join(ANIM_DIR, f));
    assert.ok(meta.durationMs, `${name} 读不到时长`);
    assert.equal(CLIP_MS[name], meta.durationMs, `${name} 时长漂移：目录 ${CLIP_MS[name]} vs 实测 ${meta.durationMs}`);
    assert.equal(CLIP_FRAMES[name], meta.frames, `${name} 帧数漂移：目录 ${CLIP_FRAMES[name]} vs 实测 ${meta.frames}`);
  }
  const extra = Object.keys(CLIP_MS).filter((k) => !seen.has(k));
  assert.deepEqual(extra, [], '目录里有素材目录中不存在的片段：' + extra.join(', '));
  assert.equal(Object.keys(CLIP_MS).length, files.length);
});

test('clipMs：未知片段返回 null（编排器必须据此拒绝，不许猜时长）', () => {
  assert.equal(clipMs('待机'), CLIP_MS['待机']);
  assert.equal(clipMs('不存在的片段'), null);
  assert.equal(clipMs(''), null);
  assert.equal(hasClip('待机'), true);
  assert.equal(hasClip('不存在的片段'), false);
});

test('关键片段的时长与 ffprobe 实测一致（回归锚点）', () => {
  assert.equal(CLIP_MS['进食-快吃'], 8334);
  assert.equal(CLIP_MS['吃什么-舔嘴回味-短'], 2834);
  assert.equal(CLIP_MS['番茄钟-站岗'], 10042);
  assert.equal(CLIP_MS['待机'], 10042);
});
