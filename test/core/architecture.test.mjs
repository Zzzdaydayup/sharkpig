import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const CORE = fileURLToPath(new URL('../../core/', import.meta.url));
const files = readdirSync(CORE).filter((f) => f.endsWith('.js'));

test('core/ 至少有一个模块', () => {
  assert.ok(files.length >= 1);
});

/**
 * 架构约束（不是风格偏好）：core/ 是纯业务层。
 * 一旦这里能 import fs / http、能发请求、能起定时器，它就不再是"可以脱离宿主秒级验证"的那一层，
 * 测试会退化成集成测试，工装也会重新长回来。
 */
const FORBIDDEN = [
  { re: /from\s+['"]node:(fs|fs\/promises|http|https|net|child_process|worker_threads)['"]/, why: 'IO 依赖' },
  { re: /\bfetch\s*\(/, why: '网络请求' },
  { re: /\bsetInterval\s*\(|\bsetTimeout\s*\(/, why: '定时器（时间应由调用方传入）' },
  { re: /process\.env\./, why: '环境变量（配置应由调用方传入）' },
];

for (const f of files) {
  test(`core/${f} 不碰 IO`, () => {
    const src = readFileSync(join(CORE, f), 'utf8');
    for (const { re, why } of FORBIDDEN) {
      const hit = src.match(re);
      assert.equal(hit, null, `core/${f} 出现${why}：${hit && hit[0]}`);
    }
  });
}
