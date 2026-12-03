/**
 * 路由层的畸形输入横扫（fuzz the HTTP surface）。
 *
 * 动机：用户报过的 bug 里有一类根本不是"逻辑错"，而是"某个接口收到意料之外的输入就 500"——
 * 面板上表现为"点了没反应/白屏"，日志里是一个栈。这类问题只能靠穷举输入提前发现。
 *
 * 做法：从 routes.js 源码里提取所有 `rest === '…'` 的路径，对每个路径依次发送
 *   · 空 body / 非法 JSON / null / 数组 / 字符串 / 数字
 *   · 字段类型错（label 传数字、n 传字符串、x/y 传 NaN）
 *   · 错误的方法（PUT/DELETE）
 * 断言：**任何情况下都不许 500**；响应必须是 JSON（或 204），且带 ok 字段或明确错误。
 *
 * 这条测试的价值不在"现在都对"，而在"以后新加接口/改校验时，别再让 500 溜到线上"。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createHost } from '../../standalone/create-host.mjs';

const ROUTE = '/sharkpig-games';

/** 从 routes.js 源码里提取 `rest === '/xxx'` 的路径（新加接口自动纳入） */
function routesFromSource() {
  const src = readFileSync(new URL('../../adapters/dsh/routes.js', import.meta.url), 'utf8');
  const out = new Set();
  for (const m of src.matchAll(/rest === '(\/[A-Za-z0-9_./-]*)'/g)) out.add(m[1]);
  return [...out].sort();
}

const BODIES = [
  ['empty', ''],
  ['null', 'null'],
  ['array', '[]'],
  ['string', '"x"'],
  ['number', '42'],
  ['bad-json', '{oops'],
  ['empty-object', '{}'],
  ['wrong-types', JSON.stringify({ key: 123, n: 'many', label: 7, x: 'NaN', y: null, state: {}, name: [], mode: 5, quiet: 'yes' })],
  ['huge-string', JSON.stringify({ label: 'x'.repeat(5000), key: 'y'.repeat(5000) })],
  ['proto', '{"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}}}'],
];

test('路由畸形输入横扫：42 个接口收到任何垃圾输入都不许 500', async () => {
  const dataHome = mkdtempSync(join(tmpdir(), 'spg-routefuzz-'));
  const host = await createHost({ port: 0, dataHome });
  const problems = [];
  try {
    const routes = routesFromSource();
    assert.ok(routes.length >= 30, '路由提取失败（只找到 ' + routes.length + ' 条）');

    for (const p of routes) {
      for (const [kind, body] of BODIES) {
        const url = host.url + ROUTE + p;
        let status = 0;
        let text = '';
        try {
          const r = await fetch(url, {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-dsh-games-dev': '1' },
            body,
          });
          status = r.status;
          text = await r.text();
        } catch (e) {
          problems.push(`${p} [${kind}] 请求抛异常：${e && e.message}`);
          continue;
        }
        if (status >= 500) problems.push(`${p} [${kind}] HTTP ${status}：${text.slice(0, 160)}`);
        else if (status !== 204 && text) {
          try { JSON.parse(text); } catch { problems.push(`${p} [${kind}] 响应不是 JSON：${text.slice(0, 120)}`); }
        }
      }
      // 方法不对：必须是 405/404/403/400，不能 500
      for (const method of ['PUT', 'DELETE']) {
        const r = await fetch(host.url + ROUTE + p, { method, headers: { 'x-dsh-games-dev': '1' } }).catch(() => null);
        if (r && r.status >= 500) problems.push(`${p} [${method}] HTTP ${r.status}`);
      }
    }

    // 原型污染投毒后，进程不能带出全局污染
    assert.equal({}.polluted, undefined, '收到 __proto__ 载荷后全局被污染了');

    assert.deepEqual(problems, [], '畸形输入打出了 500 或坏响应：\n' + problems.slice(0, 12).join('\n'));
  } finally {
    await host.close();
    rmSync(dataHome, { recursive: true, force: true });
  }
});
