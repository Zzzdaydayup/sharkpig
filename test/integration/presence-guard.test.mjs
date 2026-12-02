import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createHost } from '../../standalone/create-host.mjs';

/**
 * /presence 的 awayGaps 防御（DIARY-DESIGN §7）
 *
 * 真实事故：页面首次可见时 hiddenAt=0，客户端算出 Date.now()-0（毫秒时间戳），
 * 于是存档里出现 "awayGaps": [29936842, 29936853]。这里的断言分三层：
 *   1. 读档时清洗掉历史脏值（lib/save.js）；
 *   2. 宿主对 awayMs >24h / <=0 一律丢弃，不写 awayGaps（lib/index.js）；
 *   3. 正常离席（8 小时 = 480 分钟）仍然记 480，不是三千万。
 */

const dataHome = mkdtempSync(join(tmpdir(), 'spg-presence-'));
const localDay = (d = new Date()) => {
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
};
const SAVE_PATH = join(dataHome, 'dsh-pet', 'sharkpig-games.json');

// 预置一份「已经被线上 bug 写脏」的存档：宿主启动时就应该在内存里清掉。
const TODAY = localDay();
mkdirSync(join(dataHome, 'dsh-pet'), { recursive: true });
writeFileSync(SAVE_PATH, JSON.stringify({
  days: {
    [TODAY]: { awayGaps: [29936842, 29936853, 15] },
  },
  events: [],
}), 'utf8');

const host = await createHost({ port: 0, dataHome });
after(async () => {
  await host.close();
  rmSync(dataHome, { recursive: true, force: true });
});

const send = (body, contentType = 'text/plain') => fetch(host.url + '/sharkpig-games/presence', {
  method: 'POST',
  headers: { 'content-type': contentType },
  body,
});
const savedGaps = () => {
  const saved = JSON.parse(readFileSync(SAVE_PATH, 'utf8'));
  const rec = saved.days && saved.days[TODAY];
  return rec && Array.isArray(rec.awayGaps) ? rec.awayGaps : [];
};

test('读档清洗：历史毫秒脏值在宿主启动时被丢掉', async () => {
  // 先触发一次落盘（11 分钟离席是合法值）：落盘内容必须是清洗后的
  const r = await send('hidden=false&awayMs=660000');
  assert.equal(r.status, 200);
  const body = await r.json();
  assert.equal(body.awayGapMin, 11);
  const gaps = savedGaps();
  assert.deepEqual(gaps, [15, 11], '29936842 / 29936853 应该在读档时就被清掉：' + JSON.stringify(gaps));
});

test('宿主防御：awayMs 是 Date.now()-0（毫秒时间戳）→ 丢弃，不写 awayGaps', async () => {
  const before = savedGaps();
  // 首屏可见 bug 实际发出去的就是 Date.now() - 0（~1.7e12 毫秒），远超 24 小时。
  const r = await send('hidden=false&awayMs=' + Date.now());
  assert.equal(r.status, 200);
  const body = await r.json();
  assert.equal(body.awayGapMin, 0, '超过 24 小时的 awayMs 必须当脏值');
  assert.deepEqual(savedGaps(), before, '脏值不许写进存档');
});

test('宿主防御：awayMs <= 0 / 无 awayMs → 丢弃（首屏可见只报「我还在」）', async () => {
  const before = savedGaps();
  for (const body of ['hidden=false', 'hidden=false&awayMs=0', 'hidden=false&awayMs=-1', '{"hidden":false}']) {
    const r = await send(body, body.startsWith('{') ? 'application/json' : 'text/plain');
    assert.equal(r.status, 200);
    const out = await r.json();
    assert.equal(out.awayGapMin, 0, body + ' 不该记账');
  }
  assert.deepEqual(savedGaps(), before, '非正数/缺省的 awayMs 不许写进存档');
});

test('正常离席 8 小时 → 记 480 分钟，不是三千万；24 小时边界仍然收', async () => {
  const before = savedGaps();
  const eight = await send('hidden=true');
  assert.equal(eight.status, 200);
  const back = await send('hidden=false&awayMs=' + (8 * 60 * 60 * 1000));
  assert.equal((await back.json()).awayGapMin, 480);
  assert.deepEqual(savedGaps(), [...before, 480], '8 小时应该记 480');

  // 24 小时整是合法边界；多 1 毫秒就越界
  const edge = await send('hidden=false&awayMs=' + (24 * 60 * 60 * 1000));
  assert.equal((await edge.json()).awayGapMin, 1440);
  const over = await send('hidden=false&awayMs=' + (24 * 60 * 60 * 1000 + 1));
  assert.equal((await over.json()).awayGapMin, 0);
});
