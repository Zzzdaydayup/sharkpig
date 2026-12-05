/**
 * 锁归属的穷举对抗。
 *
 * 编排器对宠物锁有三种关系，任何一种搞错都会出事：
 *   ① **自己拿的** —— 收尾/dispose 必须释放，否则别的插件（站岗）拿不到锁；
 *   ② **借来的**（站岗先拿了）—— 能用，但绝不能替它释放，否则站岗在下一拍前空转；
 *   ③ **被偷走的**（别人 force 抢）—— 不能释放别人的锁，且下一次投递要能自愈重拿。
 *
 * 这些以前只靠注释约定，没有断言。这里用一个会记录每一步的假宠物把三种关系全部走一遍。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createDirector } from '../../lib/director.js';

const GUARD = '番茄钟-站岗';
const CLICK = '点击回应-挥手';
const flush = () => new Promise((r) => setTimeout(r, 0));

function makePet() {
  const calls = [];
  let handle = null;
  let seq = 0;
  const pet = {
    calls,
    /** 模拟"别人抢走了锁" */
    steal(next = 'stolen-' + (++seq)) { handle = next; return next; },
    async fetch(port, path, opts = {}) {
      calls.push({ path, opts });
      if (path.startsWith('/state')) {
        return { counter: (pet.__c = (pet.__c || 0) + 1), pets: { sharkpig1: { anim: { data: {} } } }, sections: { workStatus: { data: { state: 'idle' } } } };
      }
      if (path.startsWith('/playback/')) return { ok: true };
      if (path === '/anim') {
        if (opts.lock !== true || !handle) return { ok: false, reason: 'lock-required' };
        return { ok: true, playbackId: 'pb-' + (++seq) };
      }
      return { ok: true };
    },
    async lock() {
      calls.push({ path: '/lock' });
      if (handle && pet.__renewOk !== false) return { ok: true, lockId: handle };  // 续租：同一个 handle
      if (handle) return { ok: false, reason: 'locked' };
      handle = 'lk-' + (++seq);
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

const makeLife = () => ({ isActive: () => true });
const makeOpts = (pet, now = () => 0) => ({
  pet, life: makeLife(), port: () => 1, now, setIntervalFn: () => 1, clearIntervalFn: () => {},
});

const count = (pet, path) => pet.calls.filter((c) => c.path === path).length;

test('自己拿的锁：收尾必须释放，且只释放一次', async () => {
  const pet = makePet();
  const d = createDirector(makeOpts(pet));
  d.request({ kind: 'ambient', clips: [{ name: CLICK }], token: 'a' });
  await flush();
  assert.equal(count(pet, '/lock'), 1, '应当拿一次锁');
  assert.equal(count(pet, '/anim'), 1);
  assert.equal(pet.getLockHandle(), 'lk-1');

  d.dispose();
  await flush();
  await flush();
  assert.equal(count(pet, '/lock/release'), 1, 'dispose 应当释放自己拿的锁，且只放一次');
  assert.equal(pet.getLockHandle(), null);
});

test('借来的锁（站岗先拿了）：能用，但绝不替他释放', async () => {
  const pet = makePet();
  pet.setLockHandle('guard-lock');   // 站岗已经持锁
  const d = createDirector(makeOpts(pet));
  d.request({ kind: 'feed', clips: [{ name: CLICK }], token: 'f' });
  await flush();
  assert.equal(count(pet, '/lock'), 0, '有现成的锁就不该再申请');
  assert.equal(count(pet, '/anim'), 1, '借来的锁可以投递');

  d.dispose();
  await flush();
  await flush();
  assert.equal(count(pet, '/lock/release'), 0, '借来的锁不能替别人释放（否则站岗会空转）');
  assert.equal(pet.getLockHandle(), 'guard-lock', '锁应当还在原主人手里');
});

test('锁被偷走：不释放别人的锁，并明确记录"锁已易主"', async () => {
  const pet = makePet();
  const d = createDirector(makeOpts(pet));
  d.request({ kind: 'ambient', clips: [{ name: CLICK }], token: 'a' });
  await flush();
  pet.steal('thief');   // 别人 force 抢走

  d.dispose();
  await flush();
  await flush();
  assert.equal(count(pet, '/lock/release'), 0, '被偷走的锁不是我们的，不能释放');
  assert.equal(pet.getLockHandle(), 'thief', '偷锁的人应当还持有它');
});

test('锁被偷后继续投递：lock-lost → 重建锁 → 重试成功（自愈）', async () => {
  const pet = makePet();
  // 第一次 /anim 报 lock-lost（模拟投递瞬间锁被抢）
  let firstAnim = true;
  const rawFetch = pet.fetch.bind(pet);
  pet.fetch = async (port, path, opts = {}) => {
    if (path === '/anim' && firstAnim && opts.lock === true) {
      firstAnim = false;
      pet.calls.push({ path, opts });
      pet.setLockHandle(null);          // 锁被抢走
      return { ok: false, reason: 'lock-lost' };
    }
    return rawFetch(port, path, opts);
  };

  const d = createDirector(makeOpts(pet));
  d.request({ kind: 'ambient', clips: [{ name: CLICK }], token: 'a' });
  for (let i = 0; i < 6; i += 1) await flush();

  const anims = pet.calls.filter((c) => c.path === '/anim');
  assert.equal(anims.length, 2, 'lock-lost 应当重建锁并重试一次，实际投递 ' + anims.length + ' 次');
  assert.ok(pet.getLockHandle(), '重试后应当重新持有锁（handle=' + pet.getLockHandle() + '）');
});

test('拿不到锁：不投递、不泄漏，1 秒后自动重试并成功', async () => {
  const pet = makePet();
  pet.setLockHandle('someone-else');
  pet.__renewOk = false;
  pet.lock = async () => { pet.calls.push({ path: '/lock' }); return { ok: false, reason: 'locked' }; };
  pet.setLockHandle(null);   // 既没有现成锁，也申请不到

  let t = 0;
  const d = createDirector(makeOpts(pet, () => t));
  d.request({ kind: 'ambient', clips: [{ name: CLICK }], token: 'a' });
  await flush();
  assert.equal(count(pet, '/anim'), 0, '没锁就不许裸投');

  pet.lock = async () => { pet.calls.push({ path: '/lock' }); pet.setLockHandle('lk-9'); return { ok: true, lockId: 'lk-9' }; };
  t += 1100;
  d.tick();
  for (let i = 0; i < 6; i += 1) await flush();
  assert.equal(pet.calls.filter((c) => c.path === '/anim').length, 1, '锁到手后应当补投一次');
});

test('锁续租：持有租约超过 10 秒会重新申请一次（TTL 60s 的续命）', async () => {
  const pet = makePet();
  let t = 0;
  const d = createDirector(makeOpts(pet, () => t));
  d.request({ kind: 'guard', clips: [{ name: GUARD }], token: 'g', loop: true });
  await flush();
  const before = count(pet, '/lock');
  assert.equal(before, 1);

  t += 10_500;
  d.tick();
  for (let i = 0; i < 4; i += 1) await flush();
  assert.equal(count(pet, '/lock'), before + 1, '超过 10 秒应当续租一次');
});

// ── R2/T20：静音门 ──────────────────────────────────────────────────────────
test('muted：request / 观察 / tick 全部空转，0 次 HTTP，snapshot.muted 可断言', async () => {
  const pet = makePet();
  const d = createDirector({ ...makeOpts(pet), muted: () => true });

  assert.equal(d.start(), false, '静音时 start() 不能起长轮询');
  assert.deepEqual(
    d.request({ kind: 'ambient', clips: [{ name: CLICK }], token: 'm' }),
    { accepted: false, reason: 'muted' },
    '静音时 request 必须明确拒绝',
  );
  assert.equal(await d.observeNow(), null, '静音时 refreshScreen 不读 /state');
  assert.equal(await d.pumpObserve(), false, '静音时观察一拍直接空转');
  d.tick();
  for (let i = 0; i < 4; i += 1) await flush();

  assert.equal(pet.calls.length, 0, '静音时不允许任何 HTTP（实际：' + JSON.stringify(pet.calls.map((c) => c.path)) + '）');
  assert.equal(d.snapshot().muted, true);
  assert.equal(d.snapshot().lease, null);
  d.dispose();
});

test('muted 下 stop({ all:true }) 仍会释放自己持有的锁；解除静音后旧引擎能重新上岗', async () => {
  const pet = makePet();
  let mute = false;
  const d = createDirector({ ...makeOpts(pet), muted: () => mute });

  d.request({ kind: 'guard', clips: [{ name: GUARD }], token: 'g', loop: true });
  await flush();
  assert.equal(count(pet, '/lock'), 1);
  assert.equal(pet.getLockHandle(), 'lk-1');

  // 切到运行时：muted 立刻为真，然后 stop({all:true}) 必须把锁放掉（开关切换不留孤儿锁）
  mute = true;
  d.stop({ all: true });
  for (let i = 0; i < 4; i += 1) await flush();
  assert.equal(count(pet, '/lock/release'), 1, '静音下的 stop(all) 必须释放自己那把锁');
  assert.equal(pet.getLockHandle(), null, '锁不能留着');
  assert.equal(d.snapshot().lease, null);
  assert.equal(d.snapshot().muted, true);

  // 静音期间再请求：仍然拒绝，且不新增 /anim
  const animBefore = count(pet, '/anim');
  assert.deepEqual(
    d.request({ kind: 'ambient', clips: [{ name: CLICK }], token: 'x' }),
    { accepted: false, reason: 'muted' },
  );
  for (let i = 0; i < 4; i += 1) await flush();
  assert.equal(count(pet, '/anim'), animBefore, '静音时不许投片');

  // 解除静音后 start() 能重新拉起（同一个实例，不需要重建）
  mute = false;
  assert.equal(d.start(), true);
  for (let i = 0; i < 4; i += 1) await flush();
  assert.ok(pet.calls.some((c) => c.path.startsWith('/state')), '解除静音后应恢复观察');
  d.dispose();
  for (let i = 0; i < 2; i += 1) await flush();
});
