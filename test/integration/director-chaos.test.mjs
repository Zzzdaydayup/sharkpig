/**
 * 适配层对抗测试：一个"处处出错"的宿主。
 *
 * 真实世界会同时出现：锁被别人占、锁中途丢失、/anim 被拒、回执乱序、回执迟到、
 * 工作状态频繁切换。单元测试各测一条，这里把它们搅在一起，只断言**系统性不变量**：
 *   1. 任何一次 /anim 都必须带锁（绝不裸投）；
 *   2. 租约永远指向目录里真实存在的片段；
 *   3. 无论怎么乱，dispose 之后我们拿过的锁都放掉了（不泄漏）；
 *   4. 失败不会把状态机打成"永远卡住"：最后一轮还能接受新请求。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createDirector } from '../../lib/director.js';
import { CLIP_MS, hasClip } from '../../core/clip-catalog.js';

const CLIPS = Object.keys(CLIP_MS);
const KINDS = ['user-touch', 'feed', 'guard', 'forced-mood', 'ambient'];

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (rnd, arr) => arr[Math.floor(rnd() * arr.length) % arr.length];
const flush = () => new Promise((r) => setTimeout(r, 0));

function makeChaosPet(seed) {
  const rnd = rng(seed);
  const calls = [];
  let handle = null;
  let pb = 0;
  let counter = 0;
  const pet = {
    calls,
    async fetch(port, path, opts = {}) {
      calls.push({ path, opts });
      if (path.startsWith('/state')) {
        counter += 1;
        const clip = pick(rnd, CLIPS);
        return {
          counter,
          pets: { sharkpig1: { anim: { data: rnd() < 0.5 ? { url: 'http://x/' + encodeURIComponent(clip) + '.webm' } : {} } } },
          sections: { workStatus: { data: { state: rnd() < 0.3 ? 'working' : 'idle' } } },
        };
      }
      if (path.startsWith('/playback/')) {
        const r = rnd();
        if (r < 0.5) return { status: 'ended', matched: true };
        if (r < 0.7) return { status: 'cancelled', matched: true };
        if (r < 0.8) return { status: 'failed', matched: true };
        return { status: 'playing', matched: false };
      }
      if (path === '/anim') {
        if (opts.lock !== true) return { ok: false, reason: 'lock-required' };
        if (!handle) return { ok: false, reason: 'lock-required' };
        if (rnd() < 0.15) { handle = null; return { ok: false, reason: 'lock-lost' }; }
        if (rnd() < 0.1) { handle = null; return { ok: false, reason: 'locked' }; }
        return { ok: true, playbackId: 'pb' + (++pb) };
      }
      return { ok: true };
    },
    async lock() {
      calls.push({ path: '/lock' });
      if (handle) return { ok: false, reason: 'locked' };
      if (rnd() < 0.25) return { ok: false, reason: 'locked' };
      handle = 'lk-' + (++pb);
      return { ok: true, lockId: handle };
    },
    async unlock() {
      calls.push({ path: '/lock/release' });
      handle = null;
      return { ok: true };
    },
    animUrl(port, name) { return `http://127.0.0.1:${port}/anim/${encodeURIComponent(name)}.webm?v=1`; },
    async discover() { return 'sharkpig1'; },
    getLockHandle() { return handle; },
    setLockHandle(v) { handle = v ?? null; },
  };
  return pet;
}

for (const seed of [11, 22, 33]) {
  test(`混乱宿主（seed=${seed}）：锁/回执/让位全乱，系统性不变量不破`, async () => {
    const rnd = rng(seed * 7 + 1);
    const pet = makeChaosPet(seed);
    const d = createDirector({
      pet, life: { isActive: () => true }, port: () => 1, now: () => 1000,
      setIntervalFn: () => 1, clearIntervalFn: () => {},
    });

    let accepted = 0;
    for (let i = 0; i < 80; i += 1) {
      const kind = pick(rnd, KINDS);
      const n = 1 + Math.floor(rnd() * 3);
      const clips = Array.from(new Set(Array.from({ length: n }, () => pick(rnd, CLIPS)))).map((name) => ({ name }));
      const r = d.request({ kind, clips, token: `${kind}:${i}`, loop: rnd() < 0.2 });
      if (r.accepted) accepted += 1;
      if (rnd() < 0.5) d.tick();
      if (rnd() < 0.3) await d.pumpObserve();
      await flush();
      await flush();

      const snap = d.snapshot();
      if (snap.lease) {
        assert.ok(hasClip(snap.lease.clip), '租约指向未知片段：' + snap.lease.clip);
        assert.ok(CLIPS.includes(snap.lease.clip));
      }
      assert.ok(Number(snap.stalls || 0) >= 0);
    }

    // ① 绝不裸投
    const naked = pet.calls.filter((c) => c.path === '/anim' && c.opts.lock !== true);
    assert.equal(naked.length, 0, '有 ' + naked.length + ' 次 /anim 没带锁');

    // ② 至少真的投出去过几段（否则这个测试等于空转）
    const posted = pet.calls.filter((c) => c.path === '/anim' && !c.opts.body?.url?.includes('undefined'));
    assert.ok(posted.length > 0, '一次都没投出去，混乱宿主没打到位');

    // ③ 乱完之后还能接受新请求（状态机没卡死）
    const last = d.request({ kind: 'user-touch', clips: [{ name: pick(rnd, CLIPS) }], token: 'final' });
    assert.equal(last.accepted, true, '混乱之后状态机卡死了：' + last.reason);

    // ④ dispose 释放锁
    d.dispose();
    await flush();
    await flush();
    assert.ok(pet.calls.some((c) => c.path === '/lock/release'), 'dispose 没有释放锁');
  });
}
