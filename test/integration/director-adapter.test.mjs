import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createDirector, readPetScreen } from '../../lib/director.js';

const IDLE = '待机';
const GUARD = '番茄钟-站岗';

/** 桩宠物：记录每一次 HTTP，模拟锁与 /anim 的拒绝理由 */
function makePet({ lockBusy = false, animRejectOnce = null, state = {}, screenRef = null } = {}) {
  const calls = [];
  let handle = null;
  let rejectNext = animRejectOnce;
  let busy = lockBusy;
  const pet = {
    calls,
    port: 1,
    setLockBusy(v) { busy = !!v; },
    async fetch(port, path, opts = {}) {
      calls.push({ path, opts });
      if (path.startsWith('/state')) {
        const st = screenRef
          ? { url: screenRef.clip ? 'http://x/' + encodeURIComponent(screenRef.clip) + '.webm' : '', work: screenRef.work || 'idle' }
          : state;
        return {
          counter: (pet.__c = (pet.__c || 0) + 1),
          pets: { sharkpig1: { anim: { data: st.url ? { url: st.url } : {} } } },
          sections: { workStatus: { data: { state: st.work || 'idle' } } },
        };
      }
      if (path.startsWith('/playback/')) {
        return pet.playbackStatus ? { status: pet.playbackStatus, matched: true } : { ok: true };
      }
      if (path === '/anim') {
        if (rejectNext) {
          const r = { ok: false, reason: rejectNext };
          rejectNext = null;
          if (r.reason === 'lock-lost') handle = null;
          return r;
        }
        return { ok: true, playbackId: 'pb-1' };
      }
      return { ok: true };
    },
    async lock() {
      calls.push({ path: '/lock' });
      if (busy) return { ok: false, reason: 'locked' };
      handle = 'lk-1';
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

const makeLife = (active = true) => ({ isActive: () => active });
const flush = () => new Promise((r) => setTimeout(r, 0));

test('request：先拿锁、再带锁投 /anim（业务层不再直接发 /anim）', async () => {
  const pet = makePet();
  const d = createDirector({ pet, life: makeLife(), port: () => 1, now: () => 1000, setIntervalFn: () => 1, clearIntervalFn: () => {} });
  const r = d.request({ kind: 'ambient', clips: [{ name: IDLE }], token: 'a' });
  assert.equal(r.accepted, true);
  await flush();
  const paths = pet.calls.map((c) => c.path);
  // 前两条必须是「先拿锁、再投片」；之后可能还有一条 /playback 回执探针（假宠物不支持，会自行关闭）
  assert.deepEqual(paths.slice(0, 2), ['/lock', '/anim']);
  const anim = pet.calls[1];
  assert.equal(anim.opts.body.url.includes(encodeURIComponent(IDLE)), true);
  assert.equal(anim.opts.lock, true);
  assert.equal(d.lease.kind, 'ambient');
});

test('lock-lost：自动重建锁并重试一次，不把失败留给调用方', async () => {
  const pet = makePet({ animRejectOnce: 'lock-lost' });
  const d = createDirector({ pet, life: makeLife(), port: () => 1, now: () => 0, setIntervalFn: () => 1, clearIntervalFn: () => {} });
  d.request({ kind: 'guard', clips: [{ name: GUARD }], token: 'g' });
  await flush();
  const anims = pet.calls.filter((c) => c.path === '/anim');
  assert.equal(anims.length, 2, '应当重试一次');
  assert.equal(pet.calls.filter((c) => c.path === '/lock').length, 2, '重试前要重建锁');
});

test('锁被别人占着：不投帧、租约保留，下一秒 tick 拿到锁后补投', async () => {
  const pet = makePet({ lockBusy: true });
  let t = 0;
  const d = createDirector({ pet, life: makeLife(), port: () => 1, now: () => t, setIntervalFn: () => 1, clearIntervalFn: () => {} });
  d.request({ kind: 'guard', clips: [{ name: GUARD }], token: 'g' });
  await flush();
  assert.equal(pet.calls.some((c) => c.path === '/anim'), false, '没有锁就不许投帧');
  assert.equal(d.lease.kind, 'guard', '租约要保留，等锁');

  pet.calls.length = 0;
  pet.setLockBusy(false);
  t = 1200;              // 越过 1s 的重试节流
  d.tick();
  await flush();
  assert.equal(pet.calls.some((c) => c.path === '/anim'), true, '拿到锁后应当补投');
});

test('租约结束：释放宠物锁（不再有"投完待机还不解锁"）', async () => {
  const pet = makePet();
  let t = 0;
  const d = createDirector({ pet, life: makeLife(), port: () => 1, now: () => t, setIntervalFn: () => 1, clearIntervalFn: () => {} });
  d.request({ kind: 'ambient', clips: [{ name: IDLE }], token: 'a' });
  await flush();
  t = 20000;             // 远超片长
  d.tick();
  await flush();
  assert.equal(pet.calls.some((c) => c.path === '/lock/release'), true);
  assert.equal(d.lease, null);
  assert.equal(pet.getLockHandle(), null);
});

test('宠物本体进入工作状态：让位（取消租约并放锁）', async () => {
  // 真实工作 = 屏幕上真的在播工作动画（契约：只让位给'看得见的工作'）
  const pet = makePet({ state: { work: 'working', url: 'http://x/' + encodeURIComponent('工作状态-打字') + '.webm' } });
  const d = createDirector({ pet, life: makeLife(), port: () => 1, now: () => 0, setIntervalFn: () => 1, clearIntervalFn: () => {} });
  d.request({ kind: 'forced-mood', clips: [{ name: '状态-昏迷-循环' }], loop: true }, );
  await flush();
  assert.ok(d.lease);
  await d.observeNow();
  await flush();
  assert.equal(d.lease, null);
  assert.equal(pet.calls.some((c) => c.path === '/lock/release'), true);
});

test('用户手势不被工作状态掐掉（优先级 1）', async () => {
  // 真实工作 = 屏幕上真的在播工作动画（契约：只让位给'看得见的工作'）
  const pet = makePet({ state: { work: 'working', url: 'http://x/' + encodeURIComponent('工作状态-打字') + '.webm' } });
  const d = createDirector({ pet, life: makeLife(), port: () => 1, now: () => 0, setIntervalFn: () => 1, clearIntervalFn: () => {} });
  d.request({ kind: 'user-touch', clips: [{ name: '点击回应-挥手' }] });
  await flush();
  await d.observeNow();
  assert.equal(d.lease.kind, 'user-touch');
});

test('dispose：清 tick 定时器、停掉观察循环、释放锁（锁泄漏门禁）', async () => {
  const cleared = [];
  const pet = makePet();
  const d = createDirector({
    pet, life: makeLife(), port: () => 1, now: () => 0,
    setIntervalFn: () => 42, clearIntervalFn: (id) => cleared.push(id),
  });
  d.start();
  d.request({ kind: 'guard', clips: [{ name: GUARD }], token: 'g' });
  await flush();
  const pollsBefore = pet.calls.filter((c) => c.path.startsWith('/state')).length;
  d.dispose();
  await new Promise((r) => setTimeout(r, 400));
  const pollsAfter = pet.calls.filter((c) => c.path.startsWith('/state')).length;
  assert.equal(cleared.length, 1, 'tick 定时器要被清掉（观察已改成长轮询循环，不是定时器）');
  assert.equal(pollsAfter, pollsBefore, 'dispose 后观察循环必须停下来');
  assert.equal(pet.calls.some((c) => c.path === '/lock/release'), true);
});

test('life 已失效时一个请求都不发', async () => {
  const pet = makePet();
  const d = createDirector({ pet, life: makeLife(false), port: () => 1, now: () => 0, setIntervalFn: () => 1, clearIntervalFn: () => {} });
  d.request({ kind: 'ambient', clips: [{ name: IDLE }] });
  await flush();
  assert.deepEqual(pet.calls, []);
});

test('readPetScreen：从 /state 形状里解出片段名与工作状态', () => {
  const j = {
    pets: { p1: { anim: { data: { url: 'http://127.0.0.1:1/thumb/%E8%88%94%E5%98%B4.webm?v=3&n=9' } } } },
    sections: { workStatus: { data: { state: 'working' } } },
  };
  assert.deepEqual(readPetScreen(j, 'p1'), { clip: '舔嘴', working: true });
  assert.deepEqual(readPetScreen({}, 'p1'), { clip: null, working: false });
});

test('宠物在「工作状态」时，强制状态请求被拒（working）——不许先投昏迷再让位', async () => {
  const pet = makePet({ state: { work: 'working', url: 'http://x/' + encodeURIComponent('工作状态-打字') + '.webm' } });
  const d = createDirector({ pet, life: makeLife(), port: () => 1, now: () => 0, setIntervalFn: () => 1, clearIntervalFn: () => {} });
  await d.refreshScreen();
  const r = d.request({ kind: 'forced-mood', clips: [{ name: '状态-昏迷-循环' }] });
  assert.equal(r.accepted, false);
  assert.equal(r.reason, 'working');
  assert.equal(pet.calls.some((c) => c.path === '/anim'), false);
});

test('画面被外来片段顶掉：宽限 700ms 后把租约里的片段补回去', async () => {
  const screenRef = { clip: '状态-昏迷-循环', work: 'idle' };
  const pet = makePet({ screenRef });
  let t = 0;
  const d = createDirector({ pet, life: makeLife(), port: () => 1, now: () => t, setIntervalFn: () => 1, clearIntervalFn: () => {} });
  d.request({ kind: 'forced-mood', clips: [{ name: '状态-昏迷-循环' }], loop: true });
  await flush();
  await d.refreshScreen();
  assert.equal(pet.calls.filter((c) => c.path === '/anim').length, 1, '画面是我们的，不该重投');

  // 被宠物自己的随机动作顶掉
  screenRef.clip = '小动作-挠头';
  t = 1200;
  await d.refreshScreen();
  await flush();
  const anims = pet.calls.filter((c) => c.path === '/anim');
  assert.equal(anims.length, 2, '应当补投一次');
  assert.equal(String(anims[1].opts.body.url).includes(encodeURIComponent('状态-昏迷-循环')), true);
});
test('播放回执 ended：收到回执立刻推下一段，不等 endsAt', async () => {
  const pet = makePet();
  pet.playbackStatus = 'ended';
  const d = createDirector({ pet, life: makeLife(), port: () => 1, now: () => 0, setIntervalFn: () => 1, clearIntervalFn: () => {} });
  d.request({ kind: 'feed', token: 'f1', clips: [{ name: '移动-赶路' }, { name: '进食-快吃' }] });
  for (let i = 0; i < 10; i++) await flush();
  const anims = pet.calls.filter((c) => c.path === '/anim');
  assert.equal(anims.length, 2, '应当由回执推进到第二段，实际投了 ' + anims.length + ' 段');
  assert.ok(String(anims[1].opts.body.url).includes(encodeURIComponent('进食-快吃')));
});

test('宿主不支持 /playback：自动退回纯时长，不产生 stall', async () => {
  const pet = makePet();   // playbackStatus 为空 → /playback 返回 {ok:true}（没有 status）
  const d = createDirector({ pet, life: makeLife(), port: () => 1, now: () => 0, setIntervalFn: () => 1, clearIntervalFn: () => {} });
  d.request({ kind: 'guard', token: 'g1', clips: [{ name: '番茄钟-站岗' }], loop: true });
  for (let i = 0; i < 8; i++) await flush();
  assert.equal(d.snapshot().stalls, 0, '不支持回执的宿主不该被记 stall');
});
test('长轮询观察：屏幕出现工作动画就立刻让位（不等 1 秒轮询）', async () => {
  const screenRef = { clip: '状态-昏迷-循环', work: 'idle' };
  const pet = makePet({ screenRef });
  const d = createDirector({ pet, life: makeLife(), port: () => 1, now: () => 0, setIntervalFn: () => 1, clearIntervalFn: () => {} });
  d.request({ kind: 'forced-mood', clips: [{ name: '状态-昏迷-循环' }], loop: true });
  await flush();
  assert.ok(d.lease, '前置：应当有强制状态租约');

  // 真实工作：workStatus=working 且屏幕上真的在播工作动画
  screenRef.work = 'working';
  screenRef.clip = '工作状态-打字';
  const usedLongPoll = await d.pumpObserve();   // 手动驱动一拍（不依赖定时器）
  await flush();
  assert.equal(usedLongPoll, true, '应当走长轮询（宿主返回了 counter）');
  assert.equal(d.lease, null, '屏幕出现工作动画就该让位');
  assert.equal(d.snapshot().screen.working, true);
});

test('幽灵工作状态：flag=working 但屏幕没工作动画 → 不让位，宠物照常演出', async () => {
  const screenRef = { clip: '状态-昏迷-循环', work: 'idle' };
  const pet = makePet({ screenRef });
  const d = createDirector({ pet, life: makeLife(), port: () => 1, now: () => 0, setIntervalFn: () => 1, clearIntervalFn: () => {} });
  d.request({ kind: 'forced-mood', clips: [{ name: '状态-昏迷-循环' }], loop: true });
  await flush();
  assert.ok(d.lease, '前置：应当有强制状态租约');

  // 幽灵：flag 停在 working，但屏幕上还是「待机」——2026-12-03 猪冻住的形态
  screenRef.work = 'working';
  screenRef.clip = '待机';
  await d.pumpObserve();
  await flush();
  assert.ok(d.lease, '幽灵工作状态不该让位（否则宠物会一直冻着）');
  assert.equal(d.snapshot().screen.workGhost, true, '幽灵状态要可观测');
});