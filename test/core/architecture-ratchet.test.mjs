/**
 * 架构适能测试（fitness functions）：把"结构会长歪"变成门禁。
 *
 * 为什么不是"现在就重写"：30 天提交数据显示 `routes.js` 只改了 18 次（且多是加接口），
 * 而 `lib/index.js`/客户端才是高频区。对稳定但大的文件做整体重写是低收益高风险。
 *
 * 所以这里用**棘轮**：文件不许比现在更大；一旦超过阈值，门禁变红，逼着下一次改动先拆分。
 * 阈值只许往下调，不许往上抬——抬阈值等于承认"又长歪了"。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const LIMITS = {
  // 单体路由表：超过就说明该按域拆了（adapters/dsh/routes/<domain>.js）
  'adapters/dsh/routes.js': 1550,
  // 宿主装配：超过就说明该把引擎函数搬出去
  'lib/index.js': 1500,
  // 编排器适配层：锁/回执/投递都在这，允许稍大，但不能变胖
  'lib/director.js': 450,
  // 强制状态编排
  'lib/mood-show.js': 260,
};

const lineCount = (p) => readFileSync(new URL('../../' + p, import.meta.url), 'utf8').split('\n').length;

test('架构棘轮：核心模块不许比现在更大（涨了就先拆分，别抬阈值）', () => {
  const over = [];
  for (const [file, limit] of Object.entries(LIMITS)) {
    const n = lineCount(file);
    if (n > limit) over.push(`${file} ${n} 行 > 上限 ${limit} 行`);
  }
  assert.deepEqual(over, [], '模块变胖了：\n' + over.join('\n'));
});

test('依赖方向：core/ 不许反向依赖宿主层（lib/、adapters/、node:http 等 IO）', () => {
  const files = ['core/director.js', 'core/ambient.js', 'core/clip-catalog.js'];
  const bad = [];
  for (const f of files) {
    const src = readFileSync(new URL('../../' + f, import.meta.url), 'utf8');
    for (const m of src.matchAll(/from '([^']+)'/g)) {
      const from = m[1];
      if (from.startsWith('../lib') || from.startsWith('../adapters')) bad.push(`${f} → ${from}`);
      if (/^node:(http|fs|child_process|net|dgram)$/.test(from)) bad.push(`${f} → ${from}`);
    }
  }
  assert.deepEqual(bad, [], 'core 出现了反向/IO 依赖：\n' + bad.join('\n'));
});
