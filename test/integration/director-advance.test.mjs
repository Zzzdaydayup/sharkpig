/**
 * 端到端：多段演出内部推进不许"漏拍"。
 *
 * 「放桌上」是一次三段演出（走过去 → 吃 → 回味）。编排器每段只演 1/3 的时间就该预投下一段，
 * 所以 `lateBy`（比上一段预定结束晚了多少）正常情况下是负的（提前 300ms）。这里钉死：
 *   · 至少要有一次推进（否则剧本没生效，测试等于空转）；
 *   · 任何一次推进都不许晚于 250ms（tick 是 200ms 一拍，超过一拍就是"画面停在上一段"）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createHost } from '../../standalone/create-host.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('放置喂食：三段演出内部推进不迟到（lateBy ≤ 250ms，且至少推进过一次）', async () => {
  const dataHome = mkdtempSync(join(tmpdir(), 'spg-advance-'));
  // 本套件验证旧 dsh-pet director 的回退路径；新默认开启由 runtime.test.mjs 覆盖。
const host = await createHost({ port: 0, dataHome, runtime: 'off' });
  const post = async (p, b) => (await fetch(host.url + p, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-dsh-games-dev': '1' },
    body: JSON.stringify(b ?? {}),
  })).json();
  const get = async (p) => (await fetch(host.url + p)).json();

  const advances = [];
  const seen = new Set();
  try {
    await post('/sharkpig-games/grant', { key: 'snack.corn', n: 3, satiety: 20, thirst: 20 });
    const r = await post('/sharkpig-games/feed', {
      key: 'snack.corn', mode: 'place', x: 0.72, y: 0.62, from: { x: 0.5, y: 0.5 },
    });
    assert.notEqual(r.ok, false, '放置喂食被拒：' + r.reason);

    // 走过去(≈8s) + 吃(≈8s)：最多等 22 秒就能看到至少一次推进
    for (let i = 0; i < 90; i += 1) {
      const s = await get('/sharkpig-games/state');
      for (const e of s.debug?.director?.log || []) {
        if (e.op !== 'advance') continue;
        const key = e.at + '|' + e.clip;
        if (seen.has(key)) continue;
        seen.add(key);
        advances.push({ at: e.at, clip: e.clip, lateBy: Number(e.lateBy) });
      }
      if (advances.length >= 2) break;
      await sleep(250);
    }

    assert.ok(advances.length >= 1, '一次推进都没出现：三段演出没跑起来（剧本失效）');
    for (const a of advances) {
      assert.ok(Number.isFinite(a.lateBy), '推进没有 lateBy：' + JSON.stringify(a));
      assert.ok(a.lateBy <= 250, `推进到「${a.clip}」晚了 ${Math.round(a.lateBy)}ms（>250ms 就是画面停在上一段）`);
    }
    // 正常情况下应当是"提前投递"（负值）；允许 0，避免时钟粒度导致的偶发
    assert.ok(advances.some((a) => a.lateBy <= 0), '所有推进都晚于预定结束，预测投递没生效：' + JSON.stringify(advances));
  } finally {
    await host.close();
    rmSync(dataHome, { recursive: true, force: true });
  }
});
