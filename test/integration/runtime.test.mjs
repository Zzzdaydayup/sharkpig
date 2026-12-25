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
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { DEFAULT_ATLAS_DIR, createRuntime } from '../../lib/runtime.js';
import { loadCharacter, resetCharacterCache } from '../../lib/character.js';
import { DIRECT_EAT_ACTION, FULL_MOOD_ACTION } from '../../core/life.js';
// createRouteHandler 在最后一个用例里动态 import：它会把 lib/save.js 的 STATE_FILE 固定到
// 当时的 DSH_HOME。宿主接线用例必须先建立临时 DSH_HOME，再加载路由/插件，否则会读到真实存档。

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

/** 包根与真实图集（只读；测试绝不改动仓库素材） */
const PACKAGE_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const REPO_ATLAS_DIR = join(PACKAGE_ROOT, 'assets', 'pet', 'atlas');
const DEFAULT_ATLAS_VERSION = JSON.parse(readFileSync(join(REPO_ATLAS_DIR, 'atlas.json'), 'utf8')).version;
/** 临时目录/文件名后缀：同一进程内多次用例也不撞名 */
const tag = (name) => name + '-' + process.pid + '-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);

/**
 * 在临时 DSH_HOME 写一份角色档案，并让 character() 读到它（清进程内缓存）。
 * 返回 restore()：恢复 env 与缓存、删临时 home；用例必须放在 finally 里调用。
 */
function withTempCharacter(profile) {
  const home = mkdtempSync(join(tmpdir(), 'spg-r45-char-'));
  mkdirSync(join(home, 'dsh-pet-games'), { recursive: true });
  writeFileSync(join(home, 'dsh-pet-games', 'character.json'), JSON.stringify(profile), 'utf8');
  const originalHome = process.env.DSH_HOME;
  process.env.DSH_HOME = home;
  resetCharacterCache();
  return () => {
    if (originalHome === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = originalHome;
    resetCharacterCache();
    rmSync(home, { recursive: true, force: true });
  };
}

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

test('快照：enabled 时新增 build/display/pose 三字段；关闭时形状逐字节不变', () => {
  const rt = createRuntime({
    now: () => 1,
    initialEnabled: true,
    buildInfo: { id: 'build-test', ok: true },
  });
  const snap = rt.snapshot();
  assert.deepEqual(snap.build, { id: 'build-test', ok: true });
  assert.deepEqual(snap.display, {
    sourceWidth: 640,
    sourceHeight: 360,
    petWidth: 420,
    scale: 0.65625,
  });
  assert.deepEqual(snap.pose, {
    x: 0.5, y: 0.92, scale: 0.65625, flip: false, settled: false,
  });
  assert.equal(snap.pose.scale, snap.display.scale, 'pose.scale 永远 = display.scale');
  rt.setEnabled(false);
  assert.deepEqual(rt.snapshot(), { ok: true, enabled: false, reason: 'disabled' });
  assert.equal('build' in rt.snapshot(), false);
  assert.equal('display' in rt.snapshot(), false);
  assert.equal('pose' in rt.snapshot(), false);
  rt.dispose();
});

test('启动姿态：settings.pose v===2 且合法 → settled=true 用存档值；否则默认位置 settled=false', () => {
  const rt = createRuntime({
    now: () => 1,
    initialEnabled: true,
    buildInfo: { id: 'b', ok: true },
    pose: { x: 0.31, y: 0.44, flip: true, v: 2 },
  });
  assert.deepEqual(rt.snapshot().pose, {
    x: 0.31, y: 0.44, scale: 0.65625, flip: true, settled: true,
  });
  rt.dispose();

  // 旧版 v / 脏字段 / 缺 v 都不算"用户摆过"：回默认位置，客户端会重新摆一次
  for (const pose of [
    { x: 0.31, y: 0.44, flip: true, v: 1 },
    { x: '0.31', y: 0.44, flip: true, v: 2 },
    { x: 0.31, y: 0.44, flip: 'yes', v: 2 },
    { x: 0.31, y: 0.44, v: 2 },
  ]) {
    const bad = createRuntime({ now: () => 1, initialEnabled: true, buildInfo: { id: 'b', ok: true }, pose });
    assert.deepEqual(
      bad.snapshot().pose,
      { x: 0.5, y: 0.92, scale: 0.65625, flip: false, settled: false },
      JSON.stringify(pose),
    );
    bad.dispose();
  }
});

test('角色档案 display.petWidth：缺省/非法回落 420，合法值生效（SPEC-C6 的配置来源）', () => {
  const base = loadCharacter({ dshHome: '', env: {} });
  assert.equal(base.display.petWidth, 420, '包内默认 420');
  const missing = join(tmpdir(), 'spg-char-missing-' + process.pid + '-' + Date.now());
  assert.equal(loadCharacter({ dshHome: missing, env: {} }).display.petWidth, 420, '没有用户覆盖仍是 420');

  const home = mkdtempSync(join(tmpdir(), 'spg-char-display-'));
  try {
    mkdirSync(join(home, 'dsh-pet-games'), { recursive: true });
    const file = join(home, 'dsh-pet-games', 'character.json');
    for (const bad of [-1, 0, '420px', null, Number.NaN]) {
      writeFileSync(file, JSON.stringify({ display: { petWidth: bad } }));
      assert.equal(loadCharacter({ dshHome: home, env: {} }).display.petWidth, 420, String(bad));
    }
    writeFileSync(file, JSON.stringify({ display: { petWidth: 512 } }));
    assert.equal(loadCharacter({ dshHome: home, env: {} }).display.petWidth, 512, '合法值生效');
  } finally {
    rmSync(home, { recursive: true, force: true });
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

test('runtime.walkTo：二维走位 → walk → 终点精确；非法输入拒绝', () => {
  const clock = makeClock(50_000);
  const rt = createRuntime({ now: clock.now });
  rt.setEnabled(true);

  const start = rt.walkTo({ x: 0.2, y: 0.3, ms: 1000 });
  assert.equal(start.intent.action, 'walk');
  assert.equal(start.pose.x, 0.5, '起点不变');
  rt.tick(clock.advance(500));
  const mid = rt.snapshot();
  assert.ok(mid.pose.x < 0.5 && mid.pose.x > 0.2, '中途 x 连续');
  rt.tick(clock.advance(600));
  const done = rt.snapshot();
  assert.equal(done.intent.action, 'idle');
  assert.ok(Math.abs(done.pose.x - 0.2) < 1e-9, '终点 x 精确');
  assert.ok(Math.abs(done.pose.y - 0.3) < 1e-9, '终点 y 精确');

  const bad = rt.walkTo({ x: 'a', y: 0.3 });
  assert.equal(bad.ok, false);
  assert.equal(bad.reason, 'bad-input');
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

  // 渲染器点击也走功能层：DND 开着时新的点击仍能 react
  rt.tick(clock.advance(2800));   // 让上一段 click（2.6s）到期
  rt.feature('dnd');
  assert.equal(rt.snapshot().intent.action, 'sleep');
  const wake = rt.input({ type: 'click' });
  assert.equal(wake.intent.action, 'react', '渲染器点击应打断 DND');
  assert.equal(wake.intent.intensity, 1);
  rt.dispose();
});

test('R4.1 overlay：input feed → snapshot.overlay=食物；click 不清空；tick/snapshot 过 until 后为 null', () => {
  const clock = makeClock(400_000);
  const rt = createRuntime({ now: clock.now, initialEnabled: true, buildInfo: { id: 'ov', ok: true } });
  assert.equal(rt.snapshot().overlay, null, '默认没有叠加层');

  const fed = rt.input({ type: 'feed', key: 'snack.corn' });
  assert.deepEqual(fed.overlay, { kind: 'food', key: 'snack.corn', at: 400_000, until: 406_000 });
  assert.equal(fed.intent.action, 'eat', 'feed 仍走原有 eat 语义');

  // click 只改动作，不能把食物叠层清掉（契约：不改 click/pose 的语义）。
  const clicked = rt.input({ type: 'click' });
  assert.deepEqual(clicked.overlay, fed.overlay);

  // 刚到 until 就算过期：snapshot 不惰性发出过期值。
  clock.advance(6000);
  assert.equal(rt.snapshot().overlay, null, '到 until 后 overlay 必须为 null');

  // tick 同样负责清：设置后跨过 until，即使先 tick 再 snapshot 也不会有值。
  rt.input({ type: 'feed', key: 'drink.water' });
  clock.advance(6001);
  rt.tick(clock.now());
  assert.equal(rt.snapshot().overlay, null, 'tick 过 until 后 overlay 必须为 null');
  rt.dispose();
});

test('R4.1 direct feed：mode=direct → 正面张嘴接食 + overlay；不放 mode 默认仍是背身 eat', () => {
  const clock = makeClock(410_000);
  const rt = createRuntime({ now: clock.now, initialEnabled: true, buildInfo: { id: 'direct', ok: true } });

  const direct = rt.input({ type: 'feed', key: 'snack.corn', mode: 'direct' });
  assert.equal(direct.intent.action, DIRECT_EAT_ACTION, '直接喂必须播正面张嘴接食');
  assert.equal(direct.overlay && direct.overlay.key, 'snack.corn');
  clock.advance(1000);
  assert.equal(rt.snapshot().intent.action, DIRECT_EAT_ACTION);
  clock.advance(4100);   // 5s 到期
  rt.tick(clock.now());
  assert.equal(rt.snapshot().intent.action, 'idle', '直接喂 5s 后收尾，不接背身 eat 也不接回味');

  const byDefault = rt.input({ type: 'feed', key: 'drink.water' });
  assert.equal(byDefault.intent.action, 'eat', '旧调用方不传 mode 仍走背身 eat');
  rt.dispose();
});

test('R4.1 directMeal 功能层：DND 关后仍恢复正面接食，不是背身 eat', () => {
  const clock = makeClock(420_000);
  const rt = createRuntime({ now: clock.now, initialEnabled: true, buildInfo: { id: 'direct-dnd', ok: true } });
  rt.feature('dnd');
  rt.input({ type: 'feed', key: 'snack.corn', mode: 'direct' });
  rt.feature('directMeal');
  assert.equal(rt.snapshot().intent.action, DIRECT_EAT_ACTION);
  rt.featureClear('dnd');
  assert.equal(rt.snapshot().intent.action, DIRECT_EAT_ACTION, 'DND 关后仍回正面接食');
  rt.feature('dnd');
  assert.equal(rt.snapshot().intent.action, 'sleep', 'DND 同层后发生的优先');
  rt.featureClear('dnd');
  assert.equal(rt.snapshot().intent.action, DIRECT_EAT_ACTION, 'DND 关后仍回正面接食');
  rt.dispose();
});

test('R4.1 overlay：runtime.overlay 显式设置/清除；非法 kind 与空 key 不产生叠加层', () => {
  const clock = makeClock(500_000);
  const rt = createRuntime({ now: clock.now });

  // 关闭时：仍然只有三个字段，overlay() 不能偷偷打开状态。
  assert.deepEqual(rt.overlay({ kind: 'food', key: 'snack.corn' }), { ok: true, enabled: false, reason: 'disabled' });
  assert.deepEqual(rt.snapshot(), { ok: true, enabled: false, reason: 'disabled' });

  rt.setEnabled(true);
  let snap = rt.overlay({ kind: 'food', key: 'drink.water', ms: 2500 });
  assert.deepEqual(snap.overlay, { kind: 'food', key: 'drink.water', at: 500_000, until: 502_500 });
  assert.deepEqual(rt.snapshot().overlay, snap.overlay, '快照里能看到显式设置的叠加层');

  rt.overlay(null);
  assert.equal(rt.snapshot().overlay, null, 'null 必须清除');

  for (const bad of [
    { kind: 'star', key: 'snack.corn' },
    { kind: 'food', key: '' },
    { kind: 'food' },
    { kind: 'food', key: 42 },
    'nope',
  ]) {
    const result = rt.overlay(bad);
    assert.equal(result.ok, false, '非法记录应返回 bad-input：' + JSON.stringify(bad));
    assert.equal(result.reason, 'bad-input');
    assert.equal(rt.snapshot().overlay, null, '非法记录不能产生叠加层：' + JSON.stringify(bad));
  }

  // feed 的空 key / 缺失 key 同样不产生叠加层（但 feed 动作本身照常）。
  rt.input({ type: 'feed', key: '' });
  assert.equal(rt.snapshot().overlay, null, '空 key 不产生叠加层');
  rt.input({ type: 'feed' });
  assert.equal(rt.snapshot().overlay, null, '缺 key 不产生叠加层');
  rt.dispose();
});

test('R4.1 overlay：disabled 时快照没有 overlay 字段', () => {
  const rt = createRuntime({ now: () => 1 });
  const snap = rt.snapshot();
  assert.deepEqual(snap, { ok: true, enabled: false, reason: 'disabled' });
  assert.equal('overlay' in snap, false, '关闭时不得多出 overlay 字段');
  rt.overlay({ kind: 'food', key: 'snack.corn' });
  assert.equal('overlay' in rt.snapshot(), false);
  rt.dispose();
});

test('R4.2 effects：吃 + mood（faint）→ 快照含 zzz；不困了立刻变空', () => {
  const clock = makeClock(450_000);
  const rt = createRuntime({ now: clock.now, initialEnabled: true, buildInfo: { id: 'fx', ok: true } });

  // 宿主侧 faint 由 /mood/resync 落成 feature('mood')（与 syncFeatures 同一层），这里直写功能层同语义。
  rt.feature('mood');
  const fed = rt.input({ type: 'feed', key: 'snack.corn' });
  assert.equal(fed.intent.action, 'eat', '吃的时候还困着：当前动作必须是 eat');
  assert.equal(fed.features.some((f) => f.kind === 'mood'), true, 'mood 功能层仍在场');
  assert.deepEqual(fed.effects, [{ kind: 'zzz', at: 450_000 }], '吃 + 困必须叠 zzz（at 用宿主时钟）');

  // 每个快照实时算：mood 清掉后仍在吃，下一个快照就不能再有 zzz。
  const cleared = rt.featureClear('mood');
  assert.equal(cleared.intent.action, 'eat', '清 mood 不影响吃');
  assert.deepEqual(cleared.effects, [], '不困了不能再叠 zzz');

  // 吃结束回 idle：effects 仍存在但为空。
  rt.tick(clock.advance(6000));
  assert.equal(rt.snapshot().intent.action, 'idle');
  assert.deepEqual(rt.snapshot().effects, []);
  rt.dispose();
});

test('R4.2 effects：吃 + dnd 同样叠 zzz（勿扰中进食）', () => {
  const clock = makeClock(460_000);
  const rt = createRuntime({ now: clock.now, initialEnabled: true, buildInfo: { id: 'fx-dnd', ok: true } });

  rt.feature('dnd');
  const meal = rt.feature('meal');   // 与 /feed 的 runtime.feature('meal') 同层：新 user-touch 可以演 eat
  assert.equal(meal.intent.action, 'eat', '勿扰中进食：当前动作是 eat');
  assert.equal(meal.features.some((f) => f.kind === 'dnd'), true, 'dnd 功能层仍在场');
  assert.deepEqual(meal.effects, [{ kind: 'zzz', at: 460_000 }]);

  // dnd 清掉后（仍在吃）zzz 立刻消失。
  assert.deepEqual(rt.featureClear('dnd').effects, []);
  rt.dispose();
});

test('R4.2 effects：吃但既没有 mood 也没有 dnd → 空数组', () => {
  const clock = makeClock(470_000);
  const rt = createRuntime({ now: clock.now, initialEnabled: true, buildInfo: { id: 'fx-plain', ok: true } });

  const fed = rt.input({ type: 'feed', key: 'snack.corn' });
  assert.equal(fed.intent.action, 'eat');
  assert.deepEqual(fed.effects, [], '普通进食不叠 zzz');
  assert.equal(Array.isArray(rt.snapshot().effects), true, 'enabled 时 effects 字段始终存在');
  rt.dispose();
});

test('R4.2 effects：非吃（idle）→ 空数组；即使 mood 在场也不叠', () => {
  const clock = makeClock(480_000);
  const rt = createRuntime({ now: clock.now, initialEnabled: true, buildInfo: { id: 'fx-idle', ok: true } });

  assert.deepEqual(rt.snapshot().effects, [], 'idle 没有 zzz');
  const mood = rt.feature('mood');
  assert.equal(mood.intent.action, 'sleep', '只有 mood 时是 sleep，不是吃');
  assert.deepEqual(mood.effects, [], '没在吃就不能叠 zzz');
  rt.dispose();
});

test('R4.2 effects：关闭时快照仍只有 {ok,enabled:false,reason}，没有 effects 字段', () => {
  const rt = createRuntime({ now: () => 1 });
  const snap = rt.snapshot();
  assert.deepEqual(snap, { ok: true, enabled: false, reason: 'disabled' });
  assert.equal('effects' in snap, false, '关闭时不得多出 effects 字段');
  rt.dispose();
});

test('R5 speech：say 写入快照；文本 trim/120 字、ms 夹取 500..15000', () => {
  const clock = makeClock(600_000);
  const rt = createRuntime({ now: clock.now, initialEnabled: true, buildInfo: { id: 'speech', ok: true } });
  assert.equal(rt.snapshot().speech, null, '默认没有气泡');

  // 缺省 ms=4000；text 先 trim。
  let snap = rt.say('  早上好，开工  ');
  assert.deepEqual(snap.speech, { text: '早上好，开工', at: 600_000, until: 604_000 });

  // ms 下限 500：传 10 也按 500。
  clock.advance(100);
  snap = rt.say('x', 10);
  assert.deepEqual(snap.speech, { text: 'x', at: 600_100, until: 600_600 }, 'ms 夹到 500');

  // 空文本 / 非字符串 → bad-input，不能清掉上一句，也不能改气泡。
  for (const bad of ['   ', '', 42, null, undefined]) {
    const result = rt.say(bad, 3000);
    assert.equal(result.ok, false, '非法文本应 bad-input：' + String(bad));
    assert.equal(result.reason, 'bad-input');
    assert.deepEqual(rt.snapshot().speech, { text: 'x', at: 600_100, until: 600_600 });
  }

  // ms 上限 15000；非数字回默认 4000。
  snap = rt.say('上限', 999_999);
  assert.equal(snap.speech.until - snap.speech.at, 15_000, 'ms 夹到 15000');
  snap = rt.say('默认', 'abc');
  assert.equal(snap.speech.until - snap.speech.at, 4_000, '非法 ms 回默认 4000');

  // 超过 120 字按码点截断（中文场景 1 字 = 1 个码点）。
  snap = rt.say('字'.repeat(200), 1000);
  assert.equal(Array.from(snap.speech.text).length, 120, '最多 120 字');
  assert.equal(snap.speech.text, '字'.repeat(120));

  // 连续 say 覆盖上一句（同一时刻新的 at/until）。
  snap = rt.say('第二句', 2000);
  assert.equal(snap.speech.text, '第二句');
  rt.dispose();
});

test('R5 speech：tick/snapshot 到 until 即清空；关闭/卸载清气泡；关闭时快照无 speech', () => {
  const clock = makeClock(610_000);
  const rt = createRuntime({ now: clock.now, initialEnabled: true, buildInfo: { id: 'speech-ttl', ok: true } });

  rt.say('到点消失', 1000);
  clock.advance(999);
  assert.equal(rt.snapshot().speech.text, '到点消失', '差 1ms 仍然有效');
  clock.advance(1);
  assert.equal(rt.snapshot().speech, null, '到 until 即过期（serverNow < until 才是有效）');

  // tick 也负责清：跨过 until 后先 tick，再 snapshot 也不能复活。
  rt.say('tick 清理', 1000);
  clock.advance(1000);
  rt.tick(clock.now());
  assert.equal(rt.snapshot().speech, null, 'tick 过 until 后必须清空');

  // 关闭时快照只有三个字段；重开不能补发上一句。
  rt.say('关闭前', 5000);
  rt.setEnabled(false);
  const off = rt.snapshot();
  assert.deepEqual(off, { ok: true, enabled: false, reason: 'disabled' });
  assert.equal('speech' in off, false, '关闭时不得多出 speech 字段');
  assert.deepEqual(rt.say('关闭时说话', 1000), { ok: true, enabled: false, reason: 'disabled' });
  rt.setEnabled(true);
  assert.equal(rt.snapshot().speech, null, '关闭必须清空气泡，重开不能复活');

  // dispose 同样清；之后 say 是空操作。
  rt.say('卸载前', 5000);
  assert.equal(rt.dispose(), true);
  assert.deepEqual(rt.snapshot(), { ok: true, enabled: false, reason: 'disabled' });
  assert.deepEqual(rt.say('卸载后', 1000), { ok: true, enabled: false, reason: 'disabled' });
});

test('input pose：改 x/y/flip 并置 settled；scale 字段被忽略，快照 scale 永远 = display.scale', () => {
  const clock = makeClock(30_000);
  const rt = createRuntime({ now: clock.now, buildInfo: { id: 'b-pose', ok: true } });
  rt.setEnabled(true);

  rt.onSessionEvent(SID, { type: 'turn/start', seq: 1 });
  const intentBefore = rt.tick(clock.advance(100));
  const revBefore = rt.snapshot().rev;
  const scale = rt.snapshot().display.scale;
  assert.deepEqual(
    rt.snapshot().pose,
    { x: 0.5, y: 0.92, scale, flip: false, settled: false },
    'pose 前是默认值',
  );

  rt.input({ type: 'pose', x: 1.4, y: -0.3, scale: 9, flip: true });
  const snap = rt.snapshot();
  assert.deepEqual(snap.pose, { x: 1, y: 0, scale, flip: true, settled: true }, 'scale=9 不生效');
  assert.equal(snap.rev, revBefore + 1, 'pose/set 必须推进 rev');
  // intent 里的 rev 跟着状态走；playKey 只认 action|at|mood，所以动作身份不变。
  assert.equal(snap.intent.rev, intentBefore.rev + 1);
  assert.deepEqual(
    { action: snap.intent.action, at: snap.intent.at, mood: snap.intent.mood, intensity: snap.intent.intensity, durationMs: snap.intent.durationMs },
    { action: intentBefore.action, at: intentBefore.at, mood: intentBefore.mood, intensity: intentBefore.intensity, durationMs: intentBefore.durationMs },
    'pose 不改动作身份（action/at/mood 不变）',
  );

  const low = rt.input({ type: 'pose', x: -1, y: 2, scale: 0.1, flip: -1 });
  assert.deepEqual(low.pose, { x: 0, y: 1, scale, flip: true, settled: true }, '旧客户端 scale=0.1 同样不生效');

  // 只给 x/y 时 flip 保持上一次；不传非法字段
  const keepFlip = rt.input({ type: 'pose', x: 0.25, y: 0.5, scale: 1.25 });
  assert.deepEqual(keepFlip.pose, { x: 0.25, y: 0.5, scale, flip: true, settled: true });

  // 最关键的回归：0.2.2 旧客户端发 scale=1，尺寸不许回到 1×
  const legacy = rt.input({ type: 'pose', x: 0.2, y: 0.3, scale: 1, build: '0.2.2', flip: false });
  assert.equal(legacy.pose.scale, scale, '旧客户端 scale=1 不改尺寸');
  assert.deepEqual(
    { x: legacy.pose.x, y: legacy.pose.y, flip: legacy.pose.flip, settled: legacy.pose.settled },
    { x: 0.2, y: 0.3, flip: false, settled: true },
  );

  const bad = rt.input({ type: 'pose', x: '0.2', y: 0.5, scale: 1 });
  assert.equal(bad.ok, false);
  assert.equal(bad.reason, 'bad-input');
  assert.deepEqual(rt.snapshot().pose, { x: 0.2, y: 0.3, scale, flip: false, settled: true }, '坏 pose 不能改状态');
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

test('onEnabledChange：真正变化才回调一次；同值不回调；回调异常不影响开关', () => {
  const seen = [];
  const rt = createRuntime({
    now: () => 1,
    onEnabledChange: (on) => { seen.push(on); throw new Error('callback-boom'); },
  });
  const unsub = rt.onEnabledChange((on) => seen.push('sub:' + on));

  assert.equal(rt.enabled, false);
  assert.equal(rt.setEnabled(true), true);
  assert.deepEqual(seen, [true, 'sub:true'], '打开应恰好各回调一次');
  rt.setEnabled(true);
  assert.deepEqual(seen, [true, 'sub:true'], '同值不能重复回调');

  assert.equal(rt.setEnabled(false), false);
  assert.deepEqual(seen, [true, 'sub:true', false, 'sub:false']);
  assert.equal(rt.enabled, false, '回调抛异常不能把开关带坏');

  unsub();
  rt.setEnabled(true);
  assert.deepEqual(seen.slice(-1), [true], '退订后不再收到');
  rt.dispose();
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

test('atlasDir 覆盖：version 从 atlas.json 读；显式目录不存在时回退默认并记日志', () => {
  const dir = mkdtempSync(join(tmpdir(), 'spg-runtime-atlas-'));
  try {
    writeFileSync(join(dir, 'atlas.json'), JSON.stringify({ version: 7, pages: [] }), 'utf8');
    const rt = createRuntime({ now: () => 1, atlasDir: dir });
    assert.equal(rt.atlasDir, dir, '显式 atlasDir 优先');
    rt.setEnabled(true);
    assert.equal(rt.snapshot().atlas.version, 7);
    rt.dispose();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  const missingDir = join(tmpdir(), tag('spg-runtime-atlas-missing'));
  const logs = [];
  const missing = createRuntime({
    now: () => 1,
    initialEnabled: true,
    atlasDir: missingDir,
    log: (message) => logs.push(message),
  });
  assert.equal(missing.atlasDir, DEFAULT_ATLAS_DIR, '显式目录不可用必须回退默认图集');
  assert.equal(missing.snapshot().atlas.version, DEFAULT_ATLAS_VERSION);
  assert.equal(logs.length, 1, '回退只记一条日志');
  assert.match(logs[0], /回退默认/);
  missing.dispose();
});

test('R4.5 display.atlas：合法相对路径 → 运行时从该目录读 version', () => {
  // 包根下的临时图集目录（test/out/ 已被 .gitignore 忽略）；只复制 atlas.json，改 version 后证明来源。
  const rel = 'test/out/' + tag('spg-r45-atlas');
  const atlasDir = join(PACKAGE_ROOT, rel);
  mkdirSync(atlasDir, { recursive: true });
  try {
    copyFileSync(join(REPO_ATLAS_DIR, 'atlas.json'), join(atlasDir, 'atlas.json'));
    const meta = JSON.parse(readFileSync(join(atlasDir, 'atlas.json'), 'utf8'));
    meta.version = 42;
    writeFileSync(join(atlasDir, 'atlas.json'), JSON.stringify(meta), 'utf8');

    const restore = withTempCharacter({ display: { atlas: rel } });
    try {
      const logs = [];
      const rt = createRuntime({
        now: () => 1,
        initialEnabled: true,
        buildInfo: { id: 'r45-atlas', ok: true },
        log: (message) => logs.push(message),
      });
      assert.equal(rt.atlasDir, atlasDir, '运行时必须用 character.display.atlas 解析出的目录');
      assert.equal(rt.snapshot().atlas.version, 42, 'version 来自配置目录的 atlas.json');
      assert.equal(rt.snapshot().display.sourceWidth, 640, '尺寸仍来自该目录的 sourceSize');
      assert.deepEqual(logs, [], '可用目录不应触发回退日志');
      rt.dispose();
    } finally {
      restore();
    }
  } finally {
    rmSync(atlasDir, { recursive: true, force: true });
  }
});

test('R4.5 display.atlas：非法值（.. / 绝对路径 / 非字符串）→ 回退默认图集', () => {
  const variants = [
    '../outside', 'assets/pet/../atlas', 'assets\\..\\outside',   // 穿越
    'C:\\pet\\atlas', 'D:/pet/atlas', '/tmp/atlas', '\\\\server\\share\\atlas',   // 绝对路径
    '', '   ', 42, null, true, ['assets/pet/atlas'], {},   // 空/非字符串
  ];
  for (const atlas of variants) {
    const restore = withTempCharacter({ display: { atlas } });
    try {
      const logs = [];
      const rt = createRuntime({
        now: () => 1,
        initialEnabled: true,
        buildInfo: { id: 'r45-bad', ok: true },
        log: (message) => logs.push(message),
      });
      assert.equal(rt.atlasDir, DEFAULT_ATLAS_DIR, '非法值回退默认：' + JSON.stringify(atlas));
      assert.equal(rt.snapshot().atlas.version, DEFAULT_ATLAS_VERSION, JSON.stringify(atlas));
      // character.js 已在归一化时回退默认，运行时看到的是合法默认路径，不应再记回退日志。
      assert.deepEqual(logs, [], '非法值由档案层归一，不应在运行时重复报错：' + JSON.stringify(atlas));
      rt.dispose();
    } finally {
      restore();
    }
  }
});

test('R4.5 display.atlas：指向不存在目录 → 回退默认、记日志、不抛', () => {
  const rel = 'assets/pet/' + tag('atlas-missing');
  const restore = withTempCharacter({ display: { atlas: rel } });
  try {
    const logs = [];
    let rt = null;
    assert.doesNotThrow(() => {
      rt = createRuntime({
        now: () => 1,
        initialEnabled: true,
        buildInfo: { id: 'r45-missing', ok: true },
        log: (message) => logs.push(message),
      });
    }, '图集目录不存在不能让宿主创建失败');
    assert.equal(rt.atlasDir, DEFAULT_ATLAS_DIR, '目录不存在必须回退默认图集');
    assert.equal(rt.snapshot().atlas.version, DEFAULT_ATLAS_VERSION);
    assert.equal(logs.length, 1, '回退只记一条日志');
    assert.match(logs[0], /character\.display\.atlas/);
    assert.match(logs[0], /回退默认/);
    rt.dispose();
  } finally {
    restore();
  }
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
    const rt = createRuntime({ now: clock.now, buildInfo: { id: 'det', ok: true } });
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

test('runtime.feature：focus → work，at 稳定；featureClear → idle；关闭时是空操作', () => {
  const clock = makeClock(100_000);
  const rt = createRuntime({ now: clock.now });

  assert.deepEqual(rt.feature('focus'), { ok: true, enabled: false, reason: 'disabled' }, '关闭时 feature 不能改状态');
  assert.deepEqual(rt.featureClear('focus'), { ok: true, enabled: false, reason: 'disabled' });

  rt.setEnabled(true);
  let snap = rt.feature('focus');
  assert.equal(snap.intent.action, 'work');
  assert.equal(snap.intent.intensity, 0.8);
  assert.equal(snap.intent.at, 100_000);
  assert.deepEqual(snap.features, [{ kind: 'focus', at: 100_000, until: 0 }]);

  for (let i = 1; i <= 10; i += 1) {
    rt.tick(clock.advance(100));
    const intent = rt.snapshot().intent;
    assert.equal(intent.action, 'work');
    assert.equal(intent.at, 100_000, '功能动作期间 at 必须稳定');
    assert.equal(intent.durationMs, 0);
  }

  // 重复 feature(focus) 不重启（每秒同步不会把动画打回第一帧）
  snap = rt.feature('focus');
  assert.equal(snap.intent.at, 100_000);

  snap = rt.featureClear('focus');
  assert.equal(snap.intent.action, 'idle');
  assert.equal(snap.features.length, 0);
  rt.dispose();
});

test('syncFeatures：关闭再打开按当前事实重建，不保留旧相位', () => {
  let phase = 'focus';
  const rt = createRuntime({
    now: () => 300_000,
    facts: () => ({ phase, dnd: false, moodCode: 'ok', moodForced: false }),
  });
  rt.setEnabled(true);
  assert.equal(rt.snapshot().intent.action, 'work', '打开即按 focus 站岗');

  rt.setEnabled(false);
  phase = 'idle';
  rt.setEnabled(true);
  assert.equal(rt.snapshot().intent.action, 'idle', '重开时旧 focus 必须被清掉');
  rt.dispose();
});

test('syncFeatures：forced full → 好饱循环（不是昏迷 sleep），faint 仍 sleep；切换/清掉/勿扰/100ms 拍同步', () => {
  const clock = makeClock(310_000);
  let facts = { phase: 'idle', dnd: false, moodCode: 'ok', moodForced: false };
  const rt = createRuntime({ now: clock.now, initialEnabled: true, facts: () => facts });
  rt.setEnabled(true);
  assert.equal(rt.snapshot().intent.action, 'idle');
  assert.deepEqual(rt.snapshot().features, []);

  // 用户现场：饱食/水分都 80 多（86–89 仍在 full 回滞区）或刚喂到 ≥90 → moodForced + full。
  // 旧实现一律落成 feature('mood') → action 'sleep'，而图集 sleep 的 label 是「状态-昏迷-循环」，
  // 于是「好饱」被播成了「晕倒」。
  assert.equal(FULL_MOOD_ACTION, '状态-好饱-循环');
  facts = { phase: 'idle', dnd: false, moodCode: 'full', moodForced: true };
  let snap = rt.syncFeatures();
  assert.equal(snap.intent.action, FULL_MOOD_ACTION, 'full 必须播图集里的好饱循环');
  assert.notEqual(snap.intent.action, 'sleep', 'full 不能复用 sleep/昏迷片');
  assert.deepEqual(snap.features, [{ kind: 'moodFull', at: 310_000, until: 0 }]);
  assert.equal(snap.intent.at, 310_000);
  assert.equal(snap.intent.durationMs, 0);
  assert.equal(snap.intent.intensity, 1);

  // 每秒/每拍重复同步不重启：at 不变。
  clock.advance(1000);
  snap = rt.syncFeatures();
  assert.equal(snap.intent.action, FULL_MOOD_ACTION);
  assert.equal(snap.intent.at, 310_000, '签名不变不能重启好饱循环');
  assert.deepEqual(snap.features, [{ kind: 'moodFull', at: 310_000, until: 0 }]);

  // full → faint：旧的 moodFull 必须清掉（不能两个 feature 并存），faint 仍走 sleep。
  clock.advance(1000);
  facts = { phase: 'idle', dnd: false, moodCode: 'faint', moodForced: true };
  snap = rt.syncFeatures();
  assert.equal(snap.intent.action, 'sleep', 'faint 仍沿用 sleep（图集 sleep = 状态-昏迷-循环）');
  assert.deepEqual(snap.features, [{ kind: 'mood', at: 312_000, until: 0 }]);

  // faint → full：反向切换同样立刻换片，旧 mood 清掉。
  clock.advance(1000);
  facts = { phase: 'idle', dnd: false, moodCode: 'full', moodForced: true };
  snap = rt.syncFeatures();
  assert.equal(snap.intent.action, FULL_MOOD_ACTION);
  assert.deepEqual(snap.features, [{ kind: 'moodFull', at: 313_000, until: 0 }]);

  // DND 仍是 userTouch(90) 压过 forcedMood(50)；关掉勿扰后好饱循环按自己的 at 回来。
  clock.advance(1000);
  facts = { phase: 'idle', dnd: true, moodCode: 'full', moodForced: true };
  snap = rt.syncFeatures();
  assert.equal(snap.intent.action, 'sleep', 'DND 既有语义不变：仍由 dnd 接管 sleep');
  assert.deepEqual(
    snap.features.map((f) => f.kind).sort(),
    ['dnd', 'moodFull'],
    'DND 与好饱循环各记一层，互不清掉',
  );
  clock.advance(1000);
  facts = { phase: 'idle', dnd: false, moodCode: 'full', moodForced: true };
  snap = rt.syncFeatures();
  assert.equal(snap.intent.action, FULL_MOOD_ACTION, '关 DND 后好饱循环回来');
  assert.deepEqual(snap.features, [{ kind: 'moodFull', at: 313_000, until: 0 }]);
  assert.equal(snap.intent.at, 313_000, '好饱 at 没被 DND 改写');

  // mood 清掉 → idle，且两套 mood feature 都不能残留。
  clock.advance(1000);
  facts = { phase: 'idle', dnd: false, moodCode: 'ok', moodForced: false };
  snap = rt.syncFeatures();
  assert.equal(snap.intent.action, 'idle');
  assert.deepEqual(snap.features, []);

  // 直接 feature('moodFull') 也合法（FEATURE_KINDS 已登记）；旧 feature('mood') 仍是 sleep。
  let manual = rt.feature('moodFull');
  assert.equal(manual.intent.action, FULL_MOOD_ACTION);
  manual = rt.featureClear('moodFull');
  assert.equal(manual.intent.action, 'idle');
  manual = rt.feature('mood');
  assert.equal(manual.intent.action, 'sleep', '旧 feature(mood) 契约不回归');
  rt.featureClear('mood');

  // 宿主事实在两次 1s 调度之间才变（/feed、/feast/reward 里 reconcileMood 改 mood，
  // 或衰减跨过阈值）：100ms tick 自己会同步，不用等下一次 1s 调度 / 显式 syncFeatures。
  clock.advance(100);   // 317_100
  facts = { phase: 'idle', dnd: false, moodCode: 'full', moodForced: true };
  rt.tick(clock.now());
  assert.equal(rt.snapshot().intent.action, FULL_MOOD_ACTION, '下一拍 100ms tick 就同步 full');
  clock.advance(100);   // 317_200
  facts = { phase: 'idle', dnd: false, moodCode: 'faint', moodForced: true };
  rt.tick(clock.now());
  assert.equal(rt.snapshot().intent.action, 'sleep', 'tick 内 full → faint 切换');
  clock.advance(100);   // 317_300
  facts = { phase: 'idle', dnd: false, moodCode: 'ok', moodForced: false };
  rt.tick(clock.now());
  assert.equal(rt.snapshot().intent.action, 'idle', 'tick 内 mood 清掉后回 idle');
  assert.deepEqual(rt.snapshot().features, []);

  // R4.2 zzz 约定不回归：吃 + 强制情绪（好饱 moodFull）仍叠 zzz（旧实现里 full 也是 mood）。
  rt.feature('moodFull');
  const eating = rt.input({ type: 'feed', key: 'snack.corn' });
  assert.equal(eating.intent.action, 'eat', '进食(userTouch 80)压过 forced mood(50)');
  assert.deepEqual(eating.effects.map((e) => e.kind), ['zzz'], '吃 + 好饱仍叠 zzz');
  rt.dispose();
});

test('runtime.feature：优先级（work > mood、userTouch 同层后发生的赢）、限时到期、非法 kind 拒绝', () => {
  const clock = makeClock(200_000);
  const rt = createRuntime({ now: clock.now });
  rt.setEnabled(true);

  rt.onSessionEvent(SID, { type: 'turn/start', seq: 1 });
  rt.tick(clock.advance(100));
  assert.equal(rt.snapshot().intent.action, 'work');

  // DSH work(60) 高于 forced-mood(50)：mood 先记下，但不抢画面
  let snap = rt.feature('mood');
  assert.equal(snap.intent.action, 'work');
  assert.deepEqual(snap.features, [{ kind: 'mood', at: 200_100, until: 0 }]);

  rt.onSessionEvent(SID, { type: 'turn/end', seq: 2, data: { reason: { kind: 'completed' } } });
  rt.tick(clock.advance(100));
  assert.equal(rt.snapshot().intent.action, 'sleep', 'work 结束后 mood 自动浮现');
  assert.equal(rt.snapshot().intent.at, 200_100);

  // 清掉 mood，单独观察 dnd；click 与 dnd 同层，新的 click 可以打断 dnd
  rt.featureClear('mood');
  assert.equal(rt.snapshot().intent.action, 'idle');
  snap = rt.feature('dnd');
  assert.equal(snap.intent.action, 'sleep');
  snap = rt.feature('click');
  assert.equal(snap.intent.action, 'react');
  assert.equal(snap.intent.intensity, 1);

  // click 2.6s 到期 → 回到 dnd sleep
  rt.tick(clock.advance(2800));
  assert.equal(rt.snapshot().intent.action, 'sleep');

  // 关 dnd → idle；单独测限时 meal 6s
  rt.featureClear('dnd');
  assert.equal(rt.snapshot().intent.action, 'idle');
  snap = rt.feature('meal');
  assert.equal(snap.intent.action, 'eat');
  assert.equal(snap.intent.durationMs, 6000);
  rt.tick(clock.advance(6000));
  assert.equal(rt.snapshot().intent.action, 'aftertaste', 'eat 到期先接 2.8s 回味');
  rt.tick(clock.advance(2800));
  assert.equal(rt.snapshot().intent.action, 'idle', '回味结束回 idle');

  // 同层后发生的赢：DND 中 meal 可以演 eat；再开 DND 立即 sleep；清 DND 后 meal 回来
  snap = rt.feature('meal');
  assert.equal(snap.intent.action, 'eat');
  snap = rt.feature('dnd');
  assert.equal(snap.intent.action, 'sleep', '较新的 DND 压过 meal');
  snap = rt.featureClear('dnd');
  assert.equal(snap.intent.action, 'eat', 'DND 清掉后仍在时限内的 meal 回来');
  snap = rt.featureClear('meal');
  assert.equal(snap.intent.action, 'idle');

  const bad = rt.feature('nope');
  assert.equal(bad.ok, false);
  assert.equal(bad.reason, 'bad-input');
  assert.equal(rt.snapshot().intent.action, 'idle', '非法 kind 不改动作');
  rt.dispose();
});

test('宿主接线：runtime 开启时 /start /pause /resume /click /meal /dnd /mood 都写进 intent', async () => {
  // 这段必须真跑 lib/index.js 的 apply()：先建临时 DSH_HOME，再让 createHost 动态加载插件。
  // 前面的用例只 import 了 lib/runtime.js，不会提前固定 lib/save.js 的 STATE_FILE。
  const dataHome = mkdtempSync(join(tmpdir(), 'spg-runtime-host-'));
  const originalHome = process.env.DSH_HOME;
  process.env[ENV_KEY] = '1';
  let host = null;
  const post = async (path, body) => {
    const r = await fetch(host.url + '/sharkpig-games' + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-dsh-games-dev': '1' },
      body: JSON.stringify(body ?? {}),
    });
    return r.json();
  };
  const intent = async () => (await (await fetch(host.url + '/sharkpig-games/runtime')).json()).intent;
  /**
   * Travel V5.2：它出门时 /feed 会被拒绝（away）。本用例是旧的「在家喂食 + runtime 接线」场景；
   * 整套件跑得久，调度可能已让它自己出门。喂之前确保 state.secondLife 是 home（静默收尾在途 trip，
   * 不产生归来奖励），并把下一次可自己出门推到 6 小时后，避免中途又出门导致 away 拒绝。
   */
  const ensureLifeHome = async () => {
    const savePath = join(dataHome, 'dsh-pet', 'sharkpig-games.json');
    const saved = JSON.parse(readFileSync(savePath, 'utf8'));
    const sl = saved.secondLife;
    if (!sl) return;
    let changed = false;
    if (sl.status === 'away') {
      sl.status = 'home';
      sl.trip = null;
      sl.awaySince = 0;
      changed = true;
    }
    if (!(Number(sl.nextEligibleAt) > Date.now() + 60 * 60 * 1000)) {
      sl.nextEligibleAt = Date.now() + 6 * 60 * 60 * 1000;
      changed = true;
    }
    if (!changed) return;
    writeFileSync(savePath, JSON.stringify(saved, null, 2), 'utf8');
    await post('/reload');
  };
  try {
    const { createHost } = await import('../../standalone/create-host.mjs');
    host = await createHost({ port: 0, dataHome });

    // R2/T24：唯一写者证据的探针。挂在宿主返回的假宠物上，统计旧路径真正打到宠物的次数。
    // /anim、/lock 是"抢画面/抢锁"；/playback 只可能在投片之后发生，同样算旧路径的尾巴。
    const hits = { anim: 0, lock: 0, playback: 0, broadcast: 0 };
    const realPetHandle = host.pet.handle.bind(host.pet);
    host.pet.handle = async (req, res) => {
      const path = new URL(req.url || '/', 'http://127.0.0.1').pathname;
      if (path === '/dsh-pet-7340/anim' && req.method === 'POST') hits.anim += 1;
      else if (path === '/dsh-pet-7340/lock' && req.method === 'POST') hits.lock += 1;
      else if (path.startsWith('/dsh-pet-7340/playback/')) hits.playback += 1;
      else if (path === '/dsh-pet-7340/broadcast' && req.method === 'POST') hits.broadcast += 1;
      return realPetHandle(req, res);
    };
    const petNow = async () => (await fetch(host.url + '/dsh-pet-7340/_now')).json();
    const directorDebug = async () => (await (await fetch(host.url + '/sharkpig-games/state')).json()).debug.director;

    // R2/T23：存档里没有 settings.runtime 字段 → 缺省视为开启（不是只有 'canvas' 才开）
    const bootRuntime = await (await fetch(host.url + '/sharkpig-games/runtime')).json();
    assert.equal(bootRuntime.enabled, true, '没有 settings.runtime 的旧档必须默认开启运行时');

    assert.equal((await intent()).action, 'idle', '启动态应是 idle');

    const startSnap = await post('/start', { focusSec: 60 });
    assert.equal(startSnap.ok !== false, true, '/start 前置失败：' + startSnap.reason);
    assert.equal((await intent()).action, 'work', '/start → 站岗 work');
    // R5/T61：运行时开启时 startLine 走新气泡，旧 /broadcast 一次都不能有。
    assert.equal(hits.broadcast, 0, '运行时开启时 /start 气泡不得走旧 /broadcast');
    const speechSnap = await (await fetch(host.url + '/sharkpig-games/runtime')).json();
    assert.ok(speechSnap.speech, '运行时开启时 /start 必须写入快照 speech');
    assert.equal(typeof speechSnap.speech.text, 'string');
    assert.ok(speechSnap.speech.text.length > 0, 'speech.text 不能为空');
    assert.equal(speechSnap.speech.until - speechSnap.speech.at, 5000, 'startLine 的 ms=5000 必须进快照');
    assert.ok(speechSnap.speech.at <= speechSnap.serverNow, 'speech.at 用宿主时钟（不晚于本次快照）');
    assert.ok(speechSnap.serverNow < speechSnap.speech.until, 'serverNow < until 才是有效气泡');

    // R2/T24：运行时开启时旧路径零写。等两拍 scheduler（1s/拍），旧路径若还在跑这里必然 > 0。
    await sleep(1600);
    assert.deepEqual(
      hits,
      { anim: 0, lock: 0, playback: 0, broadcast: 0 },
      '运行时开启时旧路径必须零写（实际：' + JSON.stringify(hits) + '）',
    );
    assert.equal((await directorDebug()).muted, true, '运行时开启时旧导演必须 muted');
    assert.equal((await petNow()).lockId, null, '运行时开启时旧导演不能持有宠物锁');

    await post('/pause');
    assert.equal((await intent()).action, 'wait', '/pause → wait');

    await post('/resume');
    assert.equal((await intent()).action, 'work', '/resume → 回到 work');

    // 勿扰是用户显式指令（userTouch 90）：focus guard(70) 进行中也必须 sleep。
    await post('/menu/action', { label: '🔔 勿扰：开' });
    assert.equal((await intent()).action, 'sleep', '/start + dnd 开 → sleep（压过 guard）');
    await post('/abandon');   // 放弃专注后 DND 仍开着
    assert.equal((await intent()).action, 'sleep', 'DND 期间放弃专注仍是 sleep');
    await post('/menu/action', { label: '🔕 勿扰：关' });
    assert.equal((await intent()).action, 'idle', 'dnd 关 → idle');

    // ── click / DND 双向：后发生的 user-touch 赢，演完回仍在时限内的另一个 ──
    await post('/menu/action', { label: '🔔 勿扰：开' });
    await post('/click');
    assert.equal((await intent()).action, 'react', '/click → react（打断 dnd）');
    await sleep(2700);   // click 窗口 2.6s，等它过期
    assert.equal((await intent()).action, 'sleep', '点击演完回 dnd sleep');
    await post('/menu/action', { label: '🔕 勿扰：关' });
    assert.equal((await intent()).action, 'idle', 'dnd 关 → idle');

    await post('/click');
    assert.equal((await intent()).action, 'react', '前置：click 正在演');
    await post('/menu/action', { label: '🔔 勿扰：开' });
    assert.equal((await intent()).action, 'sleep', 'DND 开立即打断正在进行的 click');
    await post('/menu/action', { label: '🔕 勿扰：关' });
    await sleep(2700);   // click 时限 2.6s，等它过期
    assert.equal((await intent()).action, 'idle', 'DND 关后 click 已过期 → idle');

    // finishFocus 真实路径：把 now 拨过 endsAt，再 /pause → routes.js 走 finishFocus(true)。
    // 不真等 60 秒；celebrate 3s 后应回到 break 的 sleep。
    const realDateNow = Date.now;
    let fakeNow = realDateNow();
    try {
      Date.now = () => fakeNow;
      await post('/start', { focusSec: 60 });
      assert.equal((await intent()).action, 'work', 'finish 前置：重新进入 focus');
      fakeNow += 61_000;
      await post('/pause');   // remain <= 0 → finishFocus(true)
      assert.equal((await intent()).action, 'celebrate', 'finishFocus → celebrate');
      fakeNow += 3_100;
      await sleep(350);       // 让 runtime 的 100ms tick 按假时钟过期 celebrate
      assert.equal((await intent()).action, 'sleep', 'celebrate 3s 后回 break 的 sleep');
    } finally {
      Date.now = realDateNow;
    }
    await post('/abandon');   // break → idle
    assert.equal((await intent()).action, 'idle', 'finish 后 abandon 收尾');

    // /mood/resync：昏迷 → sleep；/mood/stop → idle；
    // 之后 mood code 从 faint 变 full：full 应播好饱循环（不是昏迷 sleep），
    // stop 的压制只针对旧 code，新 code 要重新出现。
    await post('/grant', { key: 'snack.corn', n: 1, satiety: 5, thirst: 5 });
    await post('/mood/resync');
    assert.equal((await intent()).action, 'sleep', '/mood/resync → 昏迷 sleep');
    await post('/mood/stop');
    assert.equal((await intent()).action, 'idle', '/mood/stop → idle');
    await post('/grant', { key: 'snack.corn', n: 1, satiety: 96, thirst: 60 });
    await post('/mood/resync');
    assert.equal((await intent()).action, FULL_MOOD_ACTION, 'mood code 变化后重新出现好饱循环（不是晕倒 sleep）');
    await post('/mood/stop');
    assert.equal((await intent()).action, 'idle', '/mood/stop → idle（full）');

    // ── feed / DND 双向：先 feed 再开勿扰（DND 打断 feed），
    //    再在勿扰中 feed（feed 打断 DND），6s 后回 DND sleep。 ──
    await ensureLifeHome();
    await post('/grant', { key: 'snack.corn', n: 2, satiety: 20, thirst: 20 });
    const feed1 = await post('/feed', { key: 'snack.corn' });
    assert.notEqual(feed1.ok, false, '/feed 前置失败：' + feed1.reason);
    assert.equal((await intent()).action, DIRECT_EAT_ACTION, '/feed 直接喂 → 正面张嘴接食，不再转身 eat');
    // R4.1：direct 喂食在进食开始时（await 之前）注入食物叠层，6s 内快照可见。
    const feedSnap = await (await fetch(host.url + '/sharkpig-games/runtime')).json();
    assert.equal(feedSnap.overlay && feedSnap.overlay.kind, 'food', '/feed 必须在进食开始注入食物叠层');
    assert.equal(feedSnap.overlay.key, 'snack.corn');

    await post('/menu/action', { label: '🔔 勿扰：开' });
    assert.equal((await intent()).action, 'sleep', 'DND 开立即打断正在进行的 feed');
    await post('/menu/action', { label: '🔕 勿扰：关' });
    assert.equal((await intent()).action, DIRECT_EAT_ACTION, 'DND 关后仍在时限内的直接喂接食恢复');
    await post('/menu/action', { label: '🔔 勿扰：开' });
    assert.equal((await intent()).action, 'sleep', '再次开 DND');

    const feed2 = await post('/feed', { key: 'snack.corn' });
    assert.notEqual(feed2.ok, false, 'DND 中 /feed 前置失败：' + feed2.reason);
    assert.equal((await intent()).action, DIRECT_EAT_ACTION, 'DND 开 + /feed → 正面张嘴接食（feed 是新动作）');
    // R4.2：真实路由（/feed → runtime.input + feature('directMeal')）下，"吃 + 勿扰"也要带睡意 zzz。
    const eatDndSnap = await (await fetch(host.url + '/sharkpig-games/runtime')).json();
    assert.deepEqual(
      (eatDndSnap.effects || []).map((effect) => effect.kind),
      ['zzz'],
      '勿扰中进食：/runtime 快照必须带 zzz',
    );
    assert.equal(typeof eatDndSnap.effects[0].at, 'number', 'zzz.at 用宿主时钟（数字）');
    await sleep(6100);
    assert.equal((await intent()).action, 'sleep', 'feed 6s 后回 DND sleep');
    await post('/menu/action', { label: '🔕 勿扰：关' });
    assert.equal((await intent()).action, 'idle', 'dnd 关 → idle');

    // ── /meal 只抽奖：不播 eat、不叠食物、不改动作；DND 中也不该打断 sleep。 ──
    await post('/menu/action', { label: '🔔 勿扰：开' });
    assert.equal((await intent()).action, 'sleep', 'DND 开 → sleep');
    await post('/meal/token', { n: 1 });
    const meal = await post('/meal');
    assert.notEqual(meal.ok, false, '/meal 前置失败：' + meal.reason);
    assert.equal((await intent()).action, 'sleep', 'DND 开 + /meal：抽奖不播进食，不该打断 sleep');
    await sleep(500);
    assert.equal((await intent()).action, 'sleep', '/meal 后也不会延迟启动进食片');
    await post('/menu/action', { label: '🔕 勿扰：关' });
    assert.equal((await intent()).action, 'idle', 'dnd 关 → idle');

    // 普通 /meal：同样只转动盘，不进入 eat/接食，也不产生 overlay。
    await post('/meal/token', { n: 1 });
    const plainMeal = await post('/meal');
    assert.notEqual(plainMeal.ok, false, '普通 /meal 前置失败：' + plainMeal.reason);
    assert.equal((await intent()).action, 'idle', '普通 /meal 只转动盘，不播进食');
    const mealSnap = await (await fetch(host.url + '/sharkpig-games/runtime')).json();
    assert.equal(mealSnap.overlay, null, '/meal 不应注入食物叠层');
    await post('/click');
    assert.equal((await intent()).action, 'react', '/click → react');
    await sleep(2700);   // click 窗口 2.6s，等它过期
    assert.equal((await intent()).action, 'idle', '点击演完回 idle');

    // ── R1 姿态契约：旧页面（无 build / 错 build）也能拖；scale 永远 = display.scale ──
    const runtimeSnap = await (await fetch(host.url + '/sharkpig-games/runtime')).json();
    const displayScale = runtimeSnap.display.scale;
    assert.ok(Number.isFinite(displayScale) && displayScale > 0, 'display.scale 必须是正数');
    assert.equal(runtimeSnap.pose.scale, displayScale);

    const noBuild = await post('/runtime/input', { type: 'pose', x: 0.31, y: 0.47, flip: true, scale: 1 });
    assert.equal(noBuild.ok, true);
    assert.deepEqual(
      { x: noBuild.pose.x, y: noBuild.pose.y, scale: noBuild.pose.scale, flip: noBuild.pose.flip, settled: noBuild.pose.settled },
      { x: 0.31, y: 0.47, scale: displayScale, flip: true, settled: true },
      '无 build 的旧页面也能写姿态，scale 不生效',
    );

    const wrongBuild = await post('/runtime/input', { type: 'pose', x: 0.22, y: 0.61, flip: false, build: '0.2.2', scale: 1 });
    assert.equal(wrongBuild.ok, true);
    assert.equal(wrongBuild.pose.scale, displayScale, '错 build 也不能改尺寸');
    assert.equal(wrongBuild.pose.settled, true);

    const savedFile = JSON.parse(readFileSync(join(dataHome, 'dsh-pet', 'sharkpig-games.json'), 'utf8'));
    assert.deepEqual(
      savedFile.pomodoro.settings.pose,
      { x: 0.22, y: 0.61, flip: false, v: 2 },
      '姿态写入后 settings.pose 已落盘',
    );

    // ── R2/T24：开关往返（on→off→on→off）。旧引擎要能停能起，锁最终不能漏。 ──
    const beforeOff = { ...hits };
    const toggleOff = await post('/runtime/enable', { enabled: false });
    assert.equal(toggleOff.enabled, false);
    await sleep(200);
    assert.equal((await directorDebug()).muted, false, '关闭运行时后旧导演必须解除静音');

    // 关闭后旧引擎照常上岗：/start 会重新抢锁并投站岗片（证明回退还在）
    const broadcastBeforeOffStart = hits.broadcast;
    await post('/start', { focusSec: 60 });
    await sleep(2200);
    assert.ok(hits.broadcast > broadcastBeforeOffStart, '关闭运行时后 /start 必须回退旧 /broadcast');
    assert.ok(hits.lock > beforeOff.lock, '关闭运行时后旧路径应重新抢 /lock');
    assert.ok(hits.anim > beforeOff.anim, '关闭运行时后旧路径应重新投 /anim');
    assert.ok((await petNow()).lockId, '关闭运行时后旧导演应持有锁');

    // 切回运行时：旧导演必须立刻停演并放锁，之后不再有任何旧写
    const beforeOn = { ...hits };
    const toggleOn = await post('/runtime/enable', { enabled: true });
    assert.equal(toggleOn.enabled, true);
    await sleep(500);
    assert.equal((await directorDebug()).muted, true, '切回运行时后旧导演必须 muted');
    assert.equal((await petNow()).lockId, null, '切回运行时后不能留孤儿锁（stop({all:true})）');
    await sleep(1800);
    assert.deepEqual(
      { anim: hits.anim, lock: hits.lock },
      { anim: beforeOn.anim, lock: beforeOn.lock },
      '切回运行时后旧路径必须停写',
    );
    // 专注还在：新运行时继续站岗（intent=work），旧导演不再发片
    assert.equal((await intent()).action, 'work', '切回运行时后新运行时接管站岗');

    // 再关一次：旧引擎能重新起来（完整往返 on→off→on→off）
    await post('/runtime/enable', { enabled: false });
    await sleep(200);
    await post('/start', { focusSec: 60 });   // 已在 focus：重置本轮，让旧导演重新抢锁
    await sleep(2200);
    assert.ok(hits.anim > beforeOn.anim, '再次关闭后旧引擎应能重新上岗');

    // 收尾：放弃专注（旧引擎可能会补一段碎碎念），最后切回运行时把锁清干净
    await post('/abandon');
    await sleep(900);
    await post('/runtime/enable', { enabled: true });
    await sleep(600);
    assert.equal((await petNow()).lockId, null, '开关往返后锁最终必须为空');
    assert.equal((await directorDebug()).muted, true);

    // ── R6-B：委托领取 → 可见回应（celebrate）。不是只有番茄钟完成才庆祝。 ──
    await post('/reset');
    // 2026-12-23 用户反馈「点我一下，点了没算完成」：新运行时的点击走 POST /runtime/input {type:'click'}，
    // 不再走旧 /click。这里固定写 q_touch + q_greet 两张委托并 reload：
    //   · 一次 /runtime/input click 必须让 q_greet 立刻完成、q_touch.prog=1（不能漏、也不能重复记）
    //   · 余下 4 次走旧 /click，q_touch 也要能补满 → 领取 → celebrate。
    {
      const savePath = join(dataHome, 'dsh-pet', 'sharkpig-games.json');
      const saved = JSON.parse(readFileSync(savePath, 'utf8'));
      const d = new Date();
      const today = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-'
        + String(d.getDate()).padStart(2, '0');
      saved.quests = {
        day: today,
        list: [
          {
            id: 'q_touch', dim: 'body', text: '点我五下', reward: 'common', need: 5, prog: 0,
            doneAt: 0, claimedAt: 0, meta: {}, goal: { kind: 'counter', on: 'pet.click', need: 5 },
          },
          {
            id: 'q_greet', dim: 'rhythm', text: '点我一下，打个招呼', reward: 'common', need: 1, prog: 0,
            doneAt: 0, claimedAt: 0, meta: {}, goal: { kind: 'counter', on: 'pet.click', need: 1 },
          },
        ],
        allDoneAt: 0, streakAll: 0, carriedAt: 0, history: [], lastSeen: {},
      };
      writeFileSync(savePath, JSON.stringify(saved, null, 2), 'utf8');
      await post('/reload');
    }
    const qAfterRuntimeClick = (await (await fetch(host.url + '/sharkpig-games/state')).json()).quests.list || [];
    assert.equal(qAfterRuntimeClick.find((q) => q.id === 'q_greet').prog, 0, '点击前 q_greet 应为 0');
    // 拖飞唤醒的合成 click（wake:true）不吃点击委托事件。
    const wakeClick = await post('/runtime/input', { type: 'click', wake: true });
    assert.equal(wakeClick.ok, true, 'wake click 应仍能唤醒 runtime');
    const qAfterWake = (await (await fetch(host.url + '/sharkpig-games/state')).json()).quests.list || [];
    assert.equal(qAfterWake.find((q) => q.id === 'q_greet').prog, 0, '拖飞唤醒不应算「点我一下」');
    const runtimeClick = await post('/runtime/input', { type: 'click' });
    assert.equal(runtimeClick.ok, true, '/runtime/input click 应返回快照');
    const qAfterOneClick = (await (await fetch(host.url + '/sharkpig-games/state')).json()).quests.list || [];
    const greetNow = qAfterOneClick.find((q) => q.id === 'q_greet');
    assert.equal(greetNow.prog, 1, '一次 /runtime/input click 必须记 pet.click（q_greet.prog=1）');
    assert.equal(greetNow.done, true, '一次 /runtime/input click 必须让 q_greet 完成');
    assert.equal(qAfterOneClick.find((q) => q.id === 'q_touch').prog, 1, '一次新运行时点击只能记一次（不能重复计数）');
    const greetClaim = await post('/quests/claim', { id: 'q_greet' });
    assert.equal(greetClaim.ok, true, 'q_greet 点一下后应可领取（实际：' + greetClaim.reason + '）');
    for (let i = 0; i < 4; i += 1) await post('/click');
    const claim = await post('/quests/claim', { id: 'q_touch' });
    assert.equal(claim.ok, true, 'q_touch 应可领取（实际：' + claim.reason + '）');
    assert.equal((await intent()).action, 'celebrate', '领委托 → celebrate');

    // ── R67：放桌上 → 走到 (0.3,0.8) 再吃；动作/姿态/叠层三样都要对。 ──
    await post('/reset');
    await ensureLifeHome();
    await post('/grant', { key: 'snack.noodle', n: 2, satiety: 80, thirst: 80 });
    const place = await post('/feed', { key: 'snack.noodle', mode: 'place', x: 0.3, y: 0.8 });
    assert.equal(place.ok, true, 'place 喂食失败：' + place.reason);
    const afterPlace = await (await fetch(host.url + '/sharkpig-games/runtime')).json();
    assert.equal(afterPlace.intent.action, 'eat', '走到后应开始吃');
    assert.ok(Math.abs(afterPlace.pose.x - 0.3) < 0.02, '终点 x 应为 0.3，实际 ' + afterPlace.pose.x);
    assert.equal(afterPlace.overlay && afterPlace.overlay.kind, 'food', 'place 也要有食物叠层');
  } finally {
    if (host) await host.close();
    if (originalHome === undefined) delete process.env.DSH_HOME;
    else process.env.DSH_HOME = originalHome;
    if (originalEnv === undefined) delete process.env[ENV_KEY];
    else process.env[ENV_KEY] = originalEnv;
    rmSync(dataHome, { recursive: true, force: true });
  }
});

test('routes：pose 不要求 build、忽略 scale、落盘 settings.pose；用同一份 settings 重建 → settled=true', async () => {
  const { createRouteHandler } = await import('../../adapters/dsh/routes.js');
  let currentBody = null;
  let settle = null;
  let persists = 0;
  const calls = [];
  const state = { pomodoro: { settings: {} } };
  const runtime = {
    enabled: false,
    atlasDir: '',
    setEnabled(value) { this.enabled = value; return value; },
    input(payload) {
      calls.push(payload);
      if (payload.type !== 'pose') return { ok: true, enabled: this.enabled };
      const x = Math.max(0, Math.min(1, payload.x));
      const y = Math.max(0, Math.min(1, payload.y));
      return {
        ok: true,
        enabled: true,
        pose: { x, y, scale: 0.65625, flip: payload.flip === true, settled: true },
      };
    },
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

  // 无 build（旧页面）：照收，x/y 生效，build/scale 都不进 runtime
  let res = await post('/sharkpig-games/runtime/input', { type: 'pose', x: 0.4, y: 0.5, flip: true });
  assert.equal(res.statusCode, 200, '没有 build 也要能拖（SPEC-C9）');
  assert.deepEqual(calls[0], { type: 'pose', x: 0.4, y: 0.5, flip: true }, 'build/scale 均不转发');
  assert.deepEqual(state.pomodoro.settings.pose, { x: 0.4, y: 0.5, flip: true, v: 2 });
  assert.equal(persists, 1, '姿态写入后必须走现有 persist()');

  // 错 build + 旧客户端 scale=1：照收，尺寸不变
  res = await post('/sharkpig-games/runtime/input', { type: 'pose', x: 0.2, y: 0.3, flip: -1, build: '0.2.2', scale: 1 });
  assert.equal(res.statusCode, 200, 'build 不匹配也不拒绝（build 只做诊断）');
  assert.deepEqual(calls[1], { type: 'pose', x: 0.2, y: 0.3, flip: false }, 'scale 被忽略、-1 归一成 false');
  assert.equal(res.body.pose.scale, 0.65625, '旧客户端 scale=1 不生效');
  assert.deepEqual(state.pomodoro.settings.pose, { x: 0.2, y: 0.3, flip: false, v: 2 });
  assert.equal(persists, 2);

  // 类型校验不变
  res = await post('/sharkpig-games/runtime/input', { type: 'pose', x: '0.2', y: 0.3, scale: 1 });
  assert.equal(res.statusCode, 400, '字符串 x 不能静默变成 0');
  res = await post('/sharkpig-games/runtime/input', { type: 'pose', x: 0.2, y: 0.3, scale: 1, flip: 'yes' });
  assert.equal(res.statusCode, 400, 'flip 只收 boolean / ±1');
  assert.equal(calls.length, 2, '非法 pose 不进 runtime');
  assert.equal(persists, 2, '非法 pose 不写盘');
  // runtime 关态下的 /runtime/input click 保持改前的 no-op 语义：只转 runtime.input，不写委托事件、不落盘。
  res = await post('/sharkpig-games/runtime/input', { type: 'click' });
  assert.equal(res.statusCode, 200, '关态 click 仍返回 disabled 快照');
  assert.deepEqual(calls.at(-1), { type: 'click' }, '关态 click 仍转给 runtime.input（原 no-op 路径）');
  assert.equal(persists, 2, '关态 click 不落盘');

  // 用同一份 settings 重建 runtime：settled=true、x/y 保持、scale 仍 = display.scale
  const savedSettings = JSON.parse(JSON.stringify(state.pomodoro.settings));
  const revived = createRuntime({
    now: () => 1,
    initialEnabled: true,
    buildInfo: { id: 'route-test', ok: true },
    pose: savedSettings.pose,
  });
  const revivedSnap = revived.snapshot();
  assert.deepEqual(revivedSnap.pose, { x: 0.2, y: 0.3, scale: 0.65625, flip: false, settled: true });
  assert.equal(revivedSnap.pose.scale, revivedSnap.display.scale);
  revived.dispose();

  res = await post('/sharkpig-games/runtime/enable', { enabled: true });
  assert.equal(res.statusCode, 200);
  assert.equal(state.pomodoro.settings.runtime, 'canvas');
  assert.equal(persists, 3, '打开必须走现有持久化路径');
  res = await post('/sharkpig-games/runtime/enable', { enabled: false });
  assert.equal(res.statusCode, 200);
  assert.equal(state.pomodoro.settings.runtime, 'off');
  assert.equal(persists, 4);

  res = await post('/sharkpig-games/runtime/enable', { enabled: true }, {});
  assert.equal(res.statusCode, 403, '没有 dev 头不能写开关');
  assert.equal(state.pomodoro.settings.runtime, 'off');
  assert.equal(persists, 4, '403 不能写盘');
});

test('工作(60)+mood(50)：feature click 到期恢复 work，不再工作↔昏迷乱跳（2026-12-25 用户）', () => {
  const clock = makeClock(700_000);
  const rt = createRuntime({ now: clock.now });
  rt.setEnabled(true);
  rt.onSessionEvent(SID, { type: 'turn/start', seq: 1 });
  rt.tick(clock.advance(100));
  assert.equal(rt.snapshot().intent.action, 'work', '前置：DSH 工作态 work');
  assert.equal(rt.feature('mood').intent.action, 'work', 'work(60) 压过 mood(50)');
  const clicked = rt.feature('click');
  assert.equal(clicked.intent.action, 'react', '点击回应暂压 work');
  assert.equal(clicked.intent.durationMs, 2600);
  rt.tick(clock.advance(2600));
  assert.equal(rt.snapshot().intent.action, 'work', 'click 到期应恢复底层 work，不能被 mood 抢成 sleep');
  rt.tick(clock.advance(100));
  assert.equal(rt.snapshot().intent.action, 'work', '下一拍仍是 work，不会立刻又昏倒');
  rt.dispose();
});
