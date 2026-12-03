/**
 * P1 / W3a · 宿主侧运行时接线的集成测试（不依赖 HTTP、不碰真实存档）。
 *
 * 只测 `lib/runtime.js` 的契约：
 *   默认关闭 → 打开 → session 事件折叠 → tick → intent；输入；关闭；确定性。
 *
 * 时间全部注入（假时钟），唯一的真实定时器是 runtime 自己的 100ms 拍；
 * 「timer 停没停」用 rev 在关闭期间不前进证明（每一拍 tick 会让 rev +2）。
 */
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createRuntime } from '../../lib/runtime.js';
import { createRouteHandler } from '../../adapters/dsh/routes.js';

// 默认关闭是本模块的第一条契约：测试进程里先确保 env 没有把它打开
const ENV_KEY = 'DSH_GAMES_RUNTIME';
const originalEnv = process.env[ENV_KEY];
delete process.env[ENV_KEY];
after(() => {
  if (originalEnv === undefined) delete process.env[ENV_KEY];
  else process.env[ENV_KEY] = originalEnv;
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** 可控时钟：runtime 的所有时间都从这里来 */
function makeClock(start = 1000) {
  let t = start;
  return {
    now: () => t,
    advance(ms) {
      t += ms;
      return t;
    },
  };
}

const SID = { header: { id: 's1' } };

test('默认关闭：snapshot 只有 ok/enabled/reason，且不排 timer', async () => {
  let reads = 0;
  const rt = createRuntime({ now: () => { reads += 1; return 5000; } });

  assert.equal(rt.enabled, false);
  assert.deepEqual(rt.snapshot(), { ok: true, enabled: false, reason: 'disabled' });
  assert.equal('intent' in rt.snapshot(), false, '关闭时不该泄 intent');
  assert.equal('pose' in rt.snapshot(), false, '关闭时不该泄 pose');

  // 构造时读一次时钟；之后既没有 start() 也没有定时器
  const before = reads;
  assert.equal(rt.start(), false, '关闭时 start() 必须是空操作');
  await sleep(150);
  assert.equal(reads, before, '关闭时存在 timer：时钟被周期读取');
  assert.deepEqual(rt.snapshot(), { ok: true, enabled: false, reason: 'disabled' });
});

test('打开开关：env DSH_GAMES_RUNTIME=1 → 创建即启用（start 仍由宿主决定）', () => {
  process.env[ENV_KEY] = '1';
  try {
    const rt = createRuntime({ now: () => 1 });
    assert.equal(rt.enabled, true);
    const snap = rt.snapshot();
    assert.equal(snap.ok, true);
    assert.equal(snap.enabled, true);
    assert.equal(typeof snap.intent, 'object');
    rt.dispose();
  } finally {
    delete process.env[ENV_KEY];
  }
});

test('turn/start：thinking → intent.action=work、mood=busy', () => {
  const clock = makeClock(10_000);
  const rt = createRuntime({ now: clock.now });

  assert.equal(rt.setEnabled(true), true);
  rt.start();
  assert.equal(rt.onSessionEvent(SID, { type: 'turn/start', seq: 1 }), true);

  const intent = rt.tick(clock.advance(100));
  assert.equal(intent.action, 'work', 'thinking 必须映射成 work');
  assert.equal(intent.mood, 'busy');

  const snap = rt.snapshot();
  assert.equal(snap.ok, true);
  assert.equal(snap.enabled, true);
  assert.deepEqual(snap.intent, intent);
  assert.equal(snap.rev, intent.rev);
  assert.equal(snap.serverNow, 10_100);
  assert.deepEqual(snap.atlas, { base: '/sharkpig-games/runtime/atlas', version: 1 });
  assert.equal(typeof snap.pose, 'object');
  rt.dispose();
});

test('waiting：ask_user_question → wait/mood=waiting；turn/end completed → idle', () => {
  const clock = makeClock(20_000);
  const rt = createRuntime({ now: clock.now });
  rt.setEnabled(true);

  rt.onSessionEvent(SID, { type: 'turn/start', seq: 1 });
  rt.tick(clock.advance(100));
  assert.equal(rt.snapshot().intent.mood, 'busy');

  rt.onSessionEvent(SID, { type: 'tool/call', seq: 2, data: { name: 'ask_user_question' } });
  rt.tick(clock.advance(100));
  assert.equal(rt.snapshot().intent.action, 'wait');
  assert.equal(rt.snapshot().intent.mood, 'waiting');

  rt.onSessionEvent(SID, { type: 'turn/end', seq: 3, data: { reason: { kind: 'completed' } } });
  rt.tick(clock.advance(100));
  assert.equal(rt.snapshot().intent.action, 'idle', 'success 是终态，不应继续占着 work/wait');
  assert.equal(rt.snapshot().intent.mood, 'ok');
  rt.dispose();
});

test('tool/call（非提问）→ working → intent.action=work', () => {
  const clock = makeClock(25_000);
  const rt = createRuntime({ now: clock.now });
  rt.setEnabled(true);

  rt.onSessionEvent(SID, { type: 'turn/start', seq: 1 });
  rt.onSessionEvent(SID, { type: 'tool/call', seq: 2, data: { name: 'bash' } });
  rt.tick(clock.advance(100));
  assert.equal(rt.snapshot().intent.action, 'work');
  assert.equal(rt.snapshot().intent.mood, 'busy');
  rt.dispose();
});

test('input click → react，pose 仍在 0..1；非法 type 拒绝', () => {
  const clock = makeClock(30_000);
  const rt = createRuntime({ now: clock.now });
  rt.setEnabled(true);

  rt.onSessionEvent(SID, { type: 'turn/start', seq: 1 });
  rt.tick(clock.advance(100));

  const snap = rt.input({ type: 'click' });
  assert.equal(snap.intent.action, 'react');
  assert.equal(snap.intent.intensity, 1);
  for (const key of ['x', 'y', 'scale']) {
    assert.ok(Number.isFinite(snap.pose[key]) && snap.pose[key] >= 0 && snap.pose[key] <= 1, 'pose.' + key + ' 越界');
  }
  assert.equal(typeof snap.pose.flip, 'boolean');

  const bad = rt.input({ type: 'nope' });
  assert.equal(bad.ok, false);
  assert.equal(bad.reason, 'bad-input');
  rt.dispose();
});

test('input pose：更新 LifeState.screen（x/y 夹 0..1、scale 夹 0.5..2），rev++ 但不动 intent 身份', () => {
  const clock = makeClock(30_000);
  const rt = createRuntime({ now: clock.now });
  rt.setEnabled(true);

  rt.onSessionEvent(SID, { type: 'turn/start', seq: 1 });
  const intentBefore = rt.tick(clock.advance(100));
  const revBefore = rt.snapshot().rev;
  assert.deepEqual(rt.snapshot().pose, { x: 0.5, y: 0.92, scale: 1, flip: false }, 'pose 前是默认值');

  rt.input({ type: 'pose', x: 1.4, y: -0.3, scale: 9, flip: true });
  const snap = rt.snapshot();
  assert.deepEqual(snap.pose, { x: 1, y: 0, scale: 2, flip: true });
  assert.equal(snap.rev, revBefore + 1, 'pose/set 必须推进 rev');
  // intent 里的 rev 跟着状态走；playKey 只认 action|at|mood，所以动作身份不变。
  assert.equal(snap.intent.rev, intentBefore.rev + 1);
  assert.deepEqual(
    { action: snap.intent.action, at: snap.intent.at, mood: snap.intent.mood, intensity: snap.intent.intensity, durationMs: snap.intent.durationMs },
    { action: intentBefore.action, at: intentBefore.at, mood: intentBefore.mood, intensity: intentBefore.intensity, durationMs: intentBefore.durationMs },
    'pose 不改动作身份（action/at/mood 不变）',
  );

  const low = rt.input({ type: 'pose', x: -1, y: 2, scale: 0.1, flip: -1 });
  assert.deepEqual(low.pose, { x: 0, y: 1, scale: 0.5, flip: true });

  // 只给 x/y/scale 时 flip 保持上一次；不传非法字段
  const keepFlip = rt.input({ type: 'pose', x: 0.25, y: 0.5, scale: 1.25 });
  assert.deepEqual(keepFlip.pose, { x: 0.25, y: 0.5, scale: 1.25, flip: true });

  const bad = rt.input({ type: 'pose', x: '0.2', y: 0.5, scale: 1 });
  assert.equal(bad.ok, false);
  assert.equal(bad.reason, 'bad-input');
  assert.deepEqual(rt.snapshot().pose, { x: 0.25, y: 0.5, scale: 1.25, flip: true }, '坏 pose 不能改状态');
  rt.dispose();
});

test('input pose：关闭时返回 disabled 快照，不推进 rev', () => {
  const clock = makeClock(35_000);
  const rt = createRuntime({ now: clock.now });
  const snap = rt.input({ type: 'pose', x: 0.1, y: 0.2, scale: 1, flip: false });
  assert.deepEqual(snap, { ok: true, enabled: false, reason: 'disabled' });
  rt.dispose();
});

test('initialEnabled：settings.runtime === "canvas" 等效于启动即开（env 优先仍开）', () => {
  const rt = createRuntime({ now: () => 1, initialEnabled: true });
  assert.equal(rt.enabled, true);
  assert.equal(rt.snapshot().enabled, true);
  rt.dispose();

  const off = createRuntime({ now: () => 1, initialEnabled: false });
  assert.equal(off.enabled, false);
  off.dispose();
});

test('setEnabled(false)：回到 disabled，timer 停（rev 不再前进）', async () => {
  const clock = makeClock(40_000);
  const rt = createRuntime({ now: clock.now });
  rt.setEnabled(true);
  rt.start();
  rt.onSessionEvent(SID, { type: 'turn/start', seq: 1 });

  // 等至少一拍（不要假设调度器一定在 200ms 内给了两拍）
  let revBefore = 0;
  for (let i = 0; i < 40 && revBefore === 0; i += 1) {
    await sleep(25);
    revBefore = rt.snapshot().rev;
  }
  assert.ok(revBefore > 0, 'timer 没有跑起来');

  rt.setEnabled(false);
  assert.deepEqual(rt.snapshot(), { ok: true, enabled: false, reason: 'disabled' });
  assert.equal(rt.start(), false, '关闭后 start() 不应重新排队');

  await sleep(200);                       // timer 若没停，这里会推进 rev
  rt.setEnabled(true);
  assert.equal(rt.snapshot().rev, revBefore, 'disabled 期间 timer 仍在跑');
  rt.dispose();
});

test('关闭时仍折叠事件：打开即有当前工作态（不耗 timer）', () => {
  const clock = makeClock(60_000);
  const rt = createRuntime({ now: clock.now });

  rt.onSessionEvent({ header: { id: 's-off' } }, { type: 'turn/start', seq: 1 });
  assert.deepEqual(rt.snapshot(), { ok: true, enabled: false, reason: 'disabled' });

  rt.setEnabled(true);
  const snap = rt.snapshot();
  assert.equal(snap.intent.action, 'work');
  rt.setEnabled(false);
  rt.dispose();
});

test('无 session id 的事件被忽略；session.id 可以兜底', () => {
  const clock = makeClock(65_000);
  const rt = createRuntime({ now: clock.now });

  assert.equal(rt.onSessionEvent({}, { type: 'turn/start', seq: 1 }), false);
  assert.equal(rt.onSessionEvent({ header: {} }, { type: 'turn/start', seq: 1 }), false);
  assert.equal(rt.onSessionEvent({ header: { id: 'h' } }, { type: 'turn/start', seq: 1 }), true);
  assert.equal(rt.onSessionEvent({ id: 'plain' }, { type: 'tool/call', seq: 2, data: { name: 'bash' } }), true);
  rt.dispose();
});

test('atlasDir 覆盖：version 从 atlas.json 读，缺失时回落 1', () => {
  const dir = mkdtempSync(join(tmpdir(), 'spg-runtime-atlas-'));
  try {
    writeFileSync(join(dir, 'atlas.json'), JSON.stringify({ version: 7, pages: [] }), 'utf8');
    const rt = createRuntime({ now: () => 1, atlasDir: dir });
    assert.equal(rt.atlasDir, dir);
    rt.setEnabled(true);
    assert.equal(rt.snapshot().atlas.version, 7);
    rt.dispose();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  const missing = createRuntime({ now: () => 1, atlasDir: join(tmpdir(), 'spg-runtime-atlas-definitely-missing') });
  missing.setEnabled(true);
  assert.equal(missing.snapshot().atlas.version, 1);
  missing.dispose();
});

test('dispose：清 timer，之后 start/setEnabled/事件都变成空操作', async () => {
  const clock = makeClock(80_000);
  const rt = createRuntime({ now: clock.now });
  rt.setEnabled(true);
  rt.start();

  assert.equal(rt.dispose(), true);
  assert.equal(rt.dispose(), false, 'dispose 必须可重入');
  assert.equal(rt.start(), false);
  assert.equal(rt.setEnabled(true), false, 'dispose 之后开关也不该再打开');
  assert.equal(rt.onSessionEvent(SID, { type: 'turn/start', seq: 1 }), false);
  assert.deepEqual(rt.snapshot(), { ok: true, enabled: false, reason: 'disabled' });

  await sleep(200);                                   // 若 dispose 没清 timer，这里会继续拍
  assert.deepEqual(rt.snapshot(), { ok: true, enabled: false, reason: 'disabled' });
  assert.equal(rt.tick(81_000).rev, 0, 'dispose 之后 tick 不该推进 rev');
});

test('确定性：同事件 + 同 now 序列，两次的 intent / snapshot 完全一致', () => {
  const simulate = () => {
    const clock = makeClock(90_000);
    const rt = createRuntime({ now: clock.now });
    rt.setEnabled(true);
    const session = { header: { id: 'det-1' } };
    const beats = [];

    rt.onSessionEvent(session, { type: 'turn/start', seq: 1 });
    beats.push(rt.tick(clock.advance(100)));

    rt.onSessionEvent(session, { type: 'tool/call', seq: 2, data: { name: 'bash' } });
    beats.push(rt.tick(clock.advance(250)));

    rt.onSessionEvent(session, { type: 'tool/result', seq: 3, data: {} });
    beats.push(rt.tick(clock.advance(700)));

    rt.onSessionEvent(session, { type: 'tool/call', seq: 4, data: { name: 'ask_user_question' } });
    beats.push(rt.tick(clock.advance(1300)));

    rt.onSessionEvent(session, { type: 'turn/end', seq: 5, data: { reason: { kind: 'completed' } } });
    beats.push(rt.tick(clock.advance(100)));

    const snap = rt.snapshot();
    rt.dispose();
    return { beats, snap };
  };

  const first = simulate();
  const second = simulate();
  assert.deepEqual(first.beats, second.beats);
  assert.deepEqual(first.snap.intent, second.snap.intent);
  assert.deepEqual(first.snap, second.snap);
  // intent 自身必须是合法、无 undefined 的纯数据
  for (const value of Object.values(first.snap.intent)) {
    assert.notEqual(value, undefined);
    if (typeof value === 'number') assert.equal(Number.isFinite(value), true);
  }
});

test('routes：/runtime/input 只收数字 pose；/runtime/enable 写 settings.runtime 并走 persist()', async () => {
  let currentBody = null;
  let settle = null;
  let persists = 0;
  const state = { pomodoro: { settings: {} } };
  const runtime = {
    enabled: false,
    atlasDir: '',
    setEnabled(value) { this.enabled = value; return value; },
    input(payload) { return { ok: true, got: payload }; },
    snapshot() { return { ok: true, enabled: this.enabled }; },
  };
  const deps = {
    runtime,
    state,
    persist: () => { persists += 1; },
    P: () => state.pomodoro,
    json: (res, status, obj) => {
      res.statusCode = status;
      res.body = obj;
      res.end();
      if (settle) settle(res);
    },
    readJsonBody: async () => currentBody,
    readBody: async () => JSON.stringify(currentBody || {}),
    ROUTE: '/sharkpig-games',
    pet: {}, pose: {}, director: {},
  };
  const handler = createRouteHandler(deps);

  function post(path, body, headers = { 'x-dsh-games-dev': '1' }) {
    currentBody = body;
    return new Promise((resolve, reject) => {
      const res = {
        statusCode: 0,
        headers: {},
        body: null,
        setHeader(name, value) { this.headers[name] = value; },
        end() {},
      };
      let done = false;
      const timer = setTimeout(() => {
        if (done) return;
        done = true;
        resolve(res);
      }, 500);
      settle = (r) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(r);
      };
      Promise.resolve(handler({ url: path, method: 'POST', headers }, res)).catch((err) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        reject(err);
      });
    });
  }

  let res = await post('/sharkpig-games/runtime/input', { type: 'pose', x: 1.4, y: -0.2, scale: 9, flip: true });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.got, { type: 'pose', x: 1.4, y: -0.2, scale: 9, flip: true }, '夹取在 core/life，路由只做类型校验');

  res = await post('/sharkpig-games/runtime/input', { type: 'pose', x: '0.2', y: 0.3, scale: 1 });
  assert.equal(res.statusCode, 400, '字符串 x 不能静默变成 0');
  res = await post('/sharkpig-games/runtime/input', { type: 'pose', x: 0.2, y: 0.3, scale: 1, flip: 'yes' });
  assert.equal(res.statusCode, 400, 'flip 只收 boolean / ±1');

  res = await post('/sharkpig-games/runtime/enable', { enabled: true });
  assert.equal(res.statusCode, 200);
  assert.equal(state.pomodoro.settings.runtime, 'canvas');
  assert.equal(persists, 1, '打开必须走现有持久化路径');
  res = await post('/sharkpig-games/runtime/enable', { enabled: false });
  assert.equal(res.statusCode, 200);
  assert.equal(state.pomodoro.settings.runtime, 'off');
  assert.equal(persists, 2);

  res = await post('/sharkpig-games/runtime/enable', { enabled: true }, {});
  assert.equal(res.statusCode, 403, '没有 dev 头不能写开关');
  assert.equal(state.pomodoro.settings.runtime, 'off');
  assert.equal(persists, 2, '403 不能写盘');
});
