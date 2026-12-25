import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  ACTIONS,
  DIRECT_EAT_ACTION,
  FEATURE_PRIORITY,
  FULL_MOOD_ACTION,
  PRIORITY,
  ROAM_MIN_DISTANCE,
  ROAM_SPEED,
  WALK_SPEED,
  canReplace,
  cloneLife,
  createLife,
  lifeDigest,
  reduce,
  tick,
} from '../../core/life.js';
import { deriveIntent } from '../../core/intent.js';

const MIN = 60 * 1000;
const ROAM_MOVE_CLIPS = ['walk', '移动-小跑', '移动-摇摆走', '移动-滑行', '移动-蹦跳前进'];
const ROAM_ACTIONS = [...ROAM_MOVE_CLIPS, '转向-原地转一圈'];

function ambientAt(now, seed = 1) {
  return reduce(createLife({ now: 0, seed }), { type: 'ambient/request' }, now);
}

/** 把漫步就绪钟推到很晚：只观察非 roam 的空闲抽签（stretch / 小动作）。 */
function quietAmbientAt(now, seed = 1) {
  return reduce({ ...createLife({ now: 0, seed }), roamReadyAt: 99 * MIN }, { type: 'ambient/request' }, now);
}

function findAmbient(now, wanted, from = 1, limit = 1000, accept = () => true, at = ambientAt) {
  for (let seed = from; seed <= limit; seed += 1) {
    const state = at(now, seed);
    if (state.action.kind === wanted && accept(state)) return { seed, state };
  }
  throw new Error(`no ambient seed for ${wanted}`);
}

function assertNoShared(original, copy) {
  assert.notEqual(copy, original);
  assert.notEqual(copy.action, original.action);
  assert.notEqual(copy.screen, original.screen);
  assert.notEqual(copy.work, original.work);
}

test('createLife 给出冻结形状、默认值与可直接序列化的 PRNG', () => {
  const state = createLife();
  assert.deepEqual(state, {
    rev: 0,
    t: 0,
    action: {
      kind: 'idle',
      startedAt: 0,
      until: 0,
      priority: PRIORITY.idle,
      source: 'idle',
      targetX: null,
      targetY: null,
      fromX: null,
      fromY: null,
    },
    screen: { x: 0.5, y: 0.92, scale: 1, flip: false },
    work: { state: null, task: null, sessionId: null, ts: 0 },
    features: {},
    userUntil: 0,
    ambientReadyAt: 0,
    roamReadyAt: 30 * 1000,
    lastAmbient: '',
    rng: 1,
  });

  const later = createLife({ now: 5000, seed: 0 });
  assert.equal(later.t, 5000);
  assert.equal(later.action.startedAt, 5000);
  assert.equal(later.action.until, 0);
  assert.equal(later.action.targetX, null);
  assert.equal(later.ambientReadyAt, 0);
  assert.equal(later.roamReadyAt, 5000 + 30 * 1000, 'roamReadyAt = 创建时刻 + 首次漫步等待 30s');
  assert.equal(later.rng, 0);
  assert.equal(Number.isInteger(later.rng), true);
});

test('createLife：可选 screen 初值通过校验后合并，scale 用传入值', () => {
  const state = createLife({ now: 10, seed: 2, screen: { x: 1.4, y: -0.2, scale: 0.65625, flip: true } });
  assert.deepEqual(state.screen, { x: 1, y: 0, scale: 0.65625, flip: true });
  assert.equal(state.t, 10);

  const partial = createLife({ screen: { x: 0.3 } });
  assert.deepEqual(partial.screen, { x: 0.3, y: 0.92, scale: 1, flip: false }, '缺字段回落默认');
  const bad = createLife({ screen: { x: '0.3', y: Number.NaN, scale: Number.NaN, flip: 'yes' } });
  assert.deepEqual(bad.screen, { x: 0.5, y: 0.92, scale: 1, flip: false }, '非数字回落默认，不抛错');

  // scale 夹 0.5..2：宿主算出的 display.scale 落在区间内时原样使用
  assert.equal(createLife({ screen: { scale: 9 } }).screen.scale, 2);
  assert.equal(createLife({ screen: { scale: 0.1 } }).screen.scale, 0.5);
  assert.equal(createLife({ screen: { scale: -2 } }).screen.scale, 0.5, '越界数字夹取而不是回落');
});

test('user/click：2.6s react、user 优先级、8s 用户窗口', () => {
  const before = createLife({ now: 1000 });
  const after = reduce(before, { type: 'user/click', at: 2000 }, 2000);
  assert.equal(after.action.kind, 'react');
  assert.equal(after.action.startedAt, 2000);
  assert.equal(after.action.until, 4600);
  assert.equal(after.action.priority, PRIORITY.user);
  assert.equal(after.action.source, 'user');
  assert.equal(after.userUntil, 10_000);
  assert.equal(after.rev, 1);
  assert.equal(after.t, 2000);
  assert.equal(before.action.kind, 'idle', 'reduce 不改入参');
});

test('user/feed：6s eat 与同一用户窗口', () => {
  const after = reduce(createLife({ now: 0 }), { type: 'user/feed' }, 100);
  assert.equal(after.action.kind, 'eat');
  assert.equal(after.action.until, 6100);
  assert.equal(after.action.priority, PRIORITY.user);
  assert.equal(after.userUntil, 8100);
});

test('user/feed mode direct：正面张嘴接食 5s（不再转身 eat），放桌上仍走 eat', () => {
  const direct = reduce(createLife({ now: 0 }), { type: 'user/feed', mode: 'direct' }, 100);
  assert.equal(direct.action.kind, DIRECT_EAT_ACTION);
  assert.equal(direct.action.until, 5100);

  const placed = reduce(createLife({ now: 0 }), { type: 'user/feed', mode: 'place' }, 100);
  assert.equal(placed.action.kind, 'eat');
  assert.equal(placed.action.until, 6100);
});

test('pose/set：只改 x/y/flip，scale 不是输入（传了也忽略）', () => {
  // 初值 scale 来自宿主传入的 display.scale（SPEC-C6），不是 1 也不是客户端上报值。
  const before = createLife({ now: 1000, screen: { scale: 0.65625 } });
  const after = reduce(before, {
    type: 'pose/set',
    pose: { x: 1.4, y: -0.2, scale: 9, flip: true },
  }, 2000);

  assert.deepEqual(after.screen, { x: 1, y: 0, scale: 0.65625, flip: true }, 'scale=9 被忽略');
  assert.equal(after.rev, 1);
  assert.equal(after.t, 2000);
  assert.deepEqual(after.action, before.action, '位置不是行为，不能打断当前动作');
  assert.deepEqual(after.work, before.work);
  assert.deepEqual(
    before.screen,
    { x: 0.5, y: 0.92, scale: 0.65625, flip: false },
    'reduce 不改入参',
  );

  const low = reduce(before, {
    type: 'pose/set',
    pose: { x: 0.25, y: 0.6, scale: 0.1, flip: -1 },
  }, 3000);
  assert.deepEqual(low.screen, { x: 0.25, y: 0.6, scale: 0.65625, flip: true }, 'scale=0.1 同样被忽略；-1 与 true 同义（镜像）');

  // 也可以直接把字段放在事件上（runtime.input 用 pose 包一层，测试两种入口都成立）
  const direct = reduce(before, { type: 'pose/set', x: 0.3, y: 0.4, scale: 1.5, flip: false }, 4000);
  assert.deepEqual(direct.screen, { x: 0.3, y: 0.4, scale: 0.65625, flip: false });
  assert.equal(low.screen.scale, before.screen.scale);
});

test('pose/set：非法/缺字段忽略，不把已有位置写坏；未知事件仍原样返回', () => {
  const before = reduce(createLife({ now: 0 }), {
    type: 'work/snapshot', state: 'working', task: 't', sessionId: 's', ts: 0,
  }, 0);
  const bad = reduce(before, {
    type: 'pose/set',
    pose: { x: '0.2', y: null, scale: Number.NaN, flip: 'yes' },
  }, 100);
  assert.deepEqual(bad.screen, before.screen, '脏字段一个都不能写进 screen');
  assert.equal(bad.rev, before.rev + 1, '事件本身仍推进 rev');

  const partial = reduce(before, { type: 'pose/set', pose: { scale: 1.8 } }, 200);
  assert.deepEqual(partial.screen, { x: 0.5, y: 0.92, scale: 1, flip: false }, 'scale 不再被接收');
  assert.equal(partial.action.kind, 'work', 'pose/set 不能把 work 动作顶掉');
});

test('work/snapshot：working/thinking/result → work，waiting → wait', () => {
  for (const workState of ['working', 'thinking', 'result']) {
    const state = reduce(createLife({ now: 0 }), {
      type: 'work/snapshot',
      state: workState,
      task: '写单写者核心',
      sessionId: 's1',
      ts: 40,
    }, 100);
    assert.equal(state.action.kind, 'work', workState);
    assert.equal(state.action.priority, PRIORITY.work);
    assert.equal(state.action.source, 'work');
    assert.equal(state.action.until, 0, 'work 是状态驱动，没有硬到期');
    assert.deepEqual(state.work, {
      state: workState,
      task: '写单写者核心',
      sessionId: 's1',
      ts: 40,
    });
  }

  const waiting = reduce(createLife({ now: 0 }), {
    type: 'work/snapshot',
    work: { state: 'waiting', task: '等你回答', sessionId: 's2', ts: 9 },
  }, 200);
  assert.equal(waiting.action.kind, 'wait');
  assert.equal(waiting.action.priority, PRIORITY.work);
  assert.equal(waiting.action.until, 0, 'wait 也是状态驱动，没有硬到期');
  assert.equal(waiting.work.sessionId, 's2');
});

test('canReplace 不把 until=0 的状态驱动动作当成已到期', () => {
  const work = reduce(createLife({ now: 0 }), {
    type: 'work/snapshot', state: 'working', task: 't', sessionId: 's', ts: 0,
  }, 0);
  assert.equal(work.action.until, 0);
  assert.equal(canReplace(work, 50, 10 * MIN), false, 'between ambient and work');
  assert.equal(canReplace(work, PRIORITY.ambient, 1e12), false);
  assert.equal(canReplace(work, PRIORITY.work, 1e12), true, '同级可以刷新');
  assert.equal(canReplace(work, PRIORITY.user, 1e12), true);

  const clicked = reduce(createLife({ now: 0 }), { type: 'user/click' }, 1000);
  assert.equal(clicked.action.until, 3600);
  assert.equal(canReplace(clicked, PRIORITY.idle, 5000), true, '真正到期的限时动作可以替换');
});

test('work/snapshot 的 success/error 释放旧 work 动作，但不碰用户动作', () => {
  let working = reduce(createLife({ now: 0 }), {
    type: 'work/snapshot', state: 'working', task: 't', sessionId: 's', ts: 0,
  }, 0);
  working = reduce(working, { type: 'work/snapshot', state: 'success' }, 100);
  assert.equal(working.action.kind, 'idle');
  assert.equal(working.work.state, 'success');
  assert.equal(working.action.priority, PRIORITY.idle);

  let clicked = reduce(createLife({ now: 0 }), { type: 'user/click' }, 100);
  clicked = reduce(clicked, { type: 'work/snapshot', state: 'error' }, 200);
  assert.equal(clicked.action.kind, 'react');
  assert.equal(clicked.work.state, 'error');
});

test('terminal work（success/error）不再永久挡 ambient', () => {
  let state = reduce(createLife({ now: 0 }), {
    type: 'work/snapshot', state: 'working', task: 't', sessionId: 's', ts: 0,
  }, 0);
  state = reduce(state, { type: 'work/snapshot', state: 'success' }, 0);
  assert.equal(state.action.kind, 'idle');
  assert.equal(state.work.state, 'success');

  state = reduce(state, { type: 'ambient/request' }, 10 * MIN);
  assert.notEqual(state.action.kind, 'idle', 'success 后 idle 满 10 分钟应允许 ambient');
  assert.equal(state.action.source, 'ambient');

  let errored = reduce(createLife({ now: 0 }), {
    type: 'work/snapshot', state: 'working', task: 't', sessionId: 's', ts: 0,
  }, 0);
  errored = reduce(errored, { type: 'work/snapshot', state: 'error' }, 0);
  errored = reduce(errored, { type: 'ambient/request' }, 10 * MIN);
  assert.notEqual(errored.action.kind, 'idle');
});

test('用户动作演完要回到 work；窗口内只更新 work 数据，不抢用户动作', () => {
  let state = reduce(createLife({ now: 0 }), {
    type: 'work/snapshot', state: 'working', task: 't', sessionId: 's', ts: 0,
  }, 0);
  state = reduce(state, { type: 'user/click' }, 1000);
  assert.equal(state.action.kind, 'react');

  state = reduce(state, { type: 'work/snapshot', state: 'waiting' }, 1200);
  assert.equal(state.action.kind, 'react', '用户动作还没演完，work 不能压');
  assert.equal(state.work.state, 'waiting', '但 work 数据要更新');

  state = tick(state, 3700);
  assert.equal(state.action.kind, 'wait', 'react 到期 → 按最新 work 状态回到 wait');
  assert.equal(state.action.until, 0);
  assert.equal(state.userUntil, 9000);

  state = reduce(state, { type: 'work/snapshot', state: 'working' }, 3400);
  assert.equal(state.action.kind, 'work', '用户窗口只挡正在演的用户动作，不挡 work');
});

test('click 2.6s / feed 6s 到期后分别回到 work，而不是 idle', () => {
  let clicked = reduce(createLife({ now: 0 }), {
    type: 'work/snapshot', state: 'working', task: 't', sessionId: 's', ts: 0,
  }, 0);
  clicked = reduce(clicked, { type: 'user/click' }, 1000);
  clicked = tick(clicked, 3700);
  assert.equal(clicked.action.kind, 'work');
  assert.equal(clicked.action.priority, PRIORITY.work);

  let fed = reduce(createLife({ now: 0 }), {
    type: 'work/snapshot', state: 'thinking', task: 't', sessionId: 's', ts: 0,
  }, 0);
  fed = reduce(fed, { type: 'user/feed' }, 1000);
  assert.equal(fed.action.kind, 'eat');
  fed = tick(fed, 7000);
  assert.equal(fed.action.kind, 'work', 'eat 6s 到期回 work');
  assert.equal(fed.action.priority, PRIORITY.work);
});

test('eat 演完后用户窗口仍在，waiting 快照必须立刻切成 wait', () => {
  let state = reduce(createLife({ now: 0 }), {
    type: 'work/snapshot', state: 'working', task: 't', sessionId: 's', ts: 0,
  }, 0);
  state = reduce(state, { type: 'user/feed' }, 0);
  assert.equal(state.userUntil, 8000);
  assert.equal(state.action.kind, 'eat');

  state = tick(state, 6000);
  assert.equal(state.action.kind, 'work', 'eat 6s 结束，settle 回 work');

  state = reduce(state, { type: 'work/snapshot', state: 'waiting' }, 6500);
  assert.equal(state.action.kind, 'wait', '6.5s 仍在用户窗口，但 action 不是 user，应允许 work');
  assert.equal(state.userUntil, 8000);
});

test('forced 动作不会被低优先级 work 压掉；结束后按 work 状态 settle', () => {
  let state = reduce(createLife({ now: 0 }), {
    type: 'force/action', kind: 'sleep', ms: 500,
  }, 100);
  assert.equal(state.action.kind, 'sleep');
  assert.equal(state.action.priority, PRIORITY.forced);
  assert.equal(state.action.source, 'forced');
  assert.equal(state.action.until, 600);

  state = reduce(state, { type: 'work/snapshot', state: 'waiting' }, 200);
  assert.equal(state.action.kind, 'sleep');
  assert.equal(state.work.state, 'waiting');

  state = tick(state, 600);
  assert.equal(state.action.kind, 'wait', 'forced 结束后回到 active work');
  assert.equal(state.action.priority, PRIORITY.work);
});

test('限时动作到期回 idle；work/wait 不设硬到期，只能由 terminal 或用户动作离开', () => {
  const timed = [
    { event: { type: 'user/click' }, start: 0 },
    { event: { type: 'user/feed' }, start: 0 },
    { event: { type: 'force/action', kind: 'stretch', ms: 500 }, start: 0 },
  ];

  for (const item of timed) {
    let state = reduce(createLife({ now: item.start }), item.event, item.start);
    assert.notEqual(state.action.kind, 'idle', item.event.type);
    const until = state.action.until;
    state = tick(state, until);
    assert.equal(state.action.kind, 'idle', item.event.type);
    assert.equal(state.action.priority, PRIORITY.idle);
    assert.equal(state.action.source, 'idle');
    assert.equal(state.action.startedAt, until);
    assert.equal(state.action.until, 0);
    assert.equal(state.action.targetX, null);
  }

  let work = reduce(createLife({ now: 0 }), {
    type: 'work/snapshot', state: 'working', task: 't', sessionId: 's', ts: 0,
  }, 0);
  assert.equal(work.action.until, 0);
  const afterTenMinutes = tick(work, 10 * MIN);
  assert.equal(afterTenMinutes.action.kind, 'work', '60s 无事件的长任务不能掉回 idle');
  assert.equal(afterTenMinutes.action.until, 0);
  assert.equal(afterTenMinutes.work.state, 'working');

  const ended = reduce(afterTenMinutes, { type: 'work/snapshot', state: 'success' }, 10 * MIN + 1);
  assert.equal(ended.action.kind, 'idle', 'terminal 才释放 work');
  assert.equal(ended.work.state, 'success');

  let wait = reduce(createLife({ now: 0 }), {
    type: 'work/snapshot', state: 'waiting', task: '等答案', sessionId: 's', ts: 0,
  }, 0);
  assert.equal(wait.action.until, 0);
  wait = tick(wait, 10 * MIN);
  assert.equal(wait.action.kind, 'wait', 'waiting 十分钟仍然是 wait');
  assert.equal(wait.action.until, 0);
});

test('ambient/request 只在 idle、无用户窗口、work 非 active、冷却结束时出手', () => {
  // 10s：最短小动作门槛 25s 未到，roam 也还没到点（roamReadyAt=30s）→ 不该出手。
  const early = reduce(createLife({ now: 0 }), { type: 'ambient/request' }, 10 * 1000);
  assert.equal(early.action.kind, 'idle');
  assert.equal(early.rev, 1, '不满足条件也推进 rev，但不改动作');

  // 25s：scratch(25s) 刚好满足 minIdle，roamReadyAt(30s) 还没到 → 只能抽小动作。
  const small = reduce(createLife({ now: 0, seed: 1 }), { type: 'ambient/request' }, 25 * 1000);
  assert.equal(small.action.kind, 'scratch', '25s 时只有 scratch 满足 minIdle');
  assert.equal(small.action.source, 'ambient');
  assert.equal(small.action.until - 25 * 1000, 3000, '小动作仍是 3s 通用时长');

  // 61s：roamReadyAt(30s) 已到，idleFor(61s) ≥ 15s → ambient 只在 roam 族里按 weight 抽。
  const first = reduce(createLife({ now: 0, seed: 1 }), { type: 'ambient/request' }, 61 * 1000);
  assert.notEqual(first.action.kind, 'idle', '61s 应能自主找事');
  assert.equal(first.action.source, 'ambient');
  assert.ok(ROAM_ACTIONS.includes(first.action.kind), '61s 已进入 roam 就绪钟的回合');

  const busy = reduce(createLife({ now: 0 }), {
    type: 'work/snapshot', state: 'working', task: 't', sessionId: 's', ts: 0,
  }, 10 * MIN);
  const blocked = reduce(busy, { type: 'ambient/request' }, 10 * MIN);
  assert.equal(blocked.action.kind, 'work');

  const clicked = reduce(createLife({ now: 0 }), { type: 'user/click' }, 10 * MIN);
  const afterClick = reduce(clicked, { type: 'ambient/request' }, 10 * MIN + 10);
  assert.equal(afterClick.action.kind, 'react');

  // 用户窗口（userUntil）内即使 roamReadyAt 早就到点，也不能 roam。
  let gated = reduce(createLife({ now: 0, seed: 1 }), { type: 'user/click' }, 40 * 1000);
  gated = tick(gated, 42.6 * 1000);   // react 2.6s 结束 → idle（userUntil=48s）
  assert.equal(gated.action.kind, 'idle');
  assert.equal(reduce(gated, { type: 'ambient/request' }, 47 * 1000).action.kind, 'idle', 'userUntil 内不 ambient');
  // 48s 用户窗口放开时 idleFor 才 5.4s（< ROAM_MIN_IDLE 15s）→ 仍然 idle；
  // 58s idleFor=15.4s → roam 就绪钟放行，马上 roam。
  assert.equal(reduce(gated, { type: 'ambient/request' }, 48 * 1000).action.kind, 'idle');
  const roamAfterUser = reduce(gated, { type: 'ambient/request' }, 58 * 1000);
  assert.ok(ROAM_ACTIONS.includes(roamAfterUser.action.kind), '安静 15s 后 roam 就绪');
});

test('wander：目标在 0.08..0.92 且有实际距离，0.12/s 走完，flip 表示方向', () => {
  const found = findAmbient(10 * MIN, 'walk', 1, 1000, (s) => s.action.until - 10 * MIN > 2000);
  let state = found.state;
  assert.equal(state.action.source, 'ambient');
  assert.equal(state.action.priority, PRIORITY.ambient);
  const startX = state.screen.x;
  const until = state.action.until;
  const targetX = state.action.targetX;
  assert.ok(Number.isFinite(targetX));
  assert.ok(targetX >= 0.08 && targetX <= 0.92);
  const distance = Math.abs(targetX - startX);
  assert.ok(distance >= ROAM_MIN_DISTANCE - 1e-9, `目标必须走出实际距离（>= ${ROAM_MIN_DISTANCE}），实际 ${distance}`);
  assert.ok(until - 10 * MIN > 2000, '选一个距离足够长的种子，方便观察中途位移');
  const direction = state.screen.flip ? -1 : 1;
  assert.equal(state.screen.flip, targetX < startX, 'flip=true 朝左走，false 朝右走');
  assert.ok(
    Math.abs((until - 10 * MIN) - (distance / (WALK_SPEED * ROAM_SPEED.walk)) * 1000) <= 1,
    '时长 = 距离 / (WALK_SPEED × walk 系数)',
  );

  state = tick(state, 10 * MIN + 500);
  assert.equal(state.action.kind, 'walk');
  assert.ok(Math.abs(state.screen.x - (startX + direction * WALK_SPEED * 0.5)) < 1e-9);

  state = tick(state, until);
  assert.equal(state.action.kind, 'idle');
  assert.equal(state.action.startedAt, until);
  assert.equal(state.action.until, 0, '冷却不再塞进 idle.until');
  assert.ok(Math.abs(state.screen.x - targetX) < 1e-6, '最终 x 必须落到 targetX');
  assert.ok(state.screen.x >= 0.08 && state.screen.x <= 0.92);
  assert.equal(state.screen.flip, direction < 0, '到达后保留朝向');
  assert.equal(state.ambientReadyAt, until + 45 * 1000, 'walk 演完记 45s ambient 冷却');
  assert.ok(state.roamReadyAt >= 10 * MIN + 60 * 1000 && state.roamReadyAt <= 10 * MIN + 90 * 1000,
    '下一次 roam 在 60–90s 后就绪');
});

test('click 打断 walk 时也要记 ambient 冷却', () => {
  const walk = findAmbient(10 * MIN, 'walk').state;
  const clicked = reduce(walk, { type: 'user/click' }, 10 * MIN + 1000);
  assert.equal(clicked.action.kind, 'react');
  assert.ok(
    clicked.ambientReadyAt >= 10 * MIN + 1000 + 45 * 1000,
    'walk 被 click 顶掉也要从打断时刻开始冷却',
  );

  const afterClick = tick(clicked, clicked.action.until);
  assert.equal(afterClick.action.kind, 'idle');
  const blocked = reduce(afterClick, { type: 'ambient/request' }, afterClick.t + 1);
  assert.equal(blocked.action.kind, 'idle', '冷却没结束不能再走');
});

test('walk 冷却结束前不会再出手，结束后回到小动作抽签', () => {
  const found = findAmbient(10 * MIN, 'walk');
  const state = tick(found.state, found.state.action.until);
  const idleAt = state.action.startedAt;
  const cooldownEnd = state.ambientReadyAt;
  assert.equal(state.action.until, 0);
  assert.equal(cooldownEnd, idleAt + 45 * 1000, 'walk 冷却 45s 从演完那一刻起算');

  const blocked = reduce(state, { type: 'ambient/request' }, cooldownEnd - 1);
  assert.equal(blocked.action.kind, 'idle');

  const again = reduce(state, { type: 'ambient/request' }, cooldownEnd);
  assert.notEqual(again.action.kind, 'idle', '冷却结束，空闲抽签重新打开');
  assert.notEqual(again.action.kind, 'walk', '刚演完的 walk 不能马上连播');
});

test('stretch 冷却写在 ambientReadyAt，冷却后只有满足 minIdle 的行为可选', () => {
  // 把 roam 就绪钟推到 99 分钟：这里只观察非 roam 的空闲抽签。
  const found = findAmbient(30 * MIN, 'stretch', 1, 1000, () => true, quietAmbientAt);
  let state = tick(found.state, found.state.action.until);
  assert.equal(state.action.kind, 'idle');
  const coolUntil = state.ambientReadyAt;
  assert.equal(state.action.until, 0);
  assert.ok(coolUntil >= state.action.startedAt + 10 * MIN);

  const blocked = reduce(state, { type: 'ambient/request' }, coolUntil - 1);
  assert.equal(blocked.action.kind, 'idle');

  const next = reduce(state, { type: 'ambient/request' }, coolUntil);
  assert.notEqual(next.action.kind, 'idle', '冷却结束后应能再挑一个行为');
  assert.notEqual(next.action.kind, 'stretch', 'stretch 的 30 分钟 minIdle 还不够');
});

test('ambient 到期晚 tick：冷却从实际 tick 时刻起算，不提前结束', () => {
  const found = findAmbient(30 * MIN, 'stretch', 1, 1000, () => true, quietAmbientAt);
  const until = found.state.action.until;
  const late = until + 10 * MIN;
  const state = tick(found.state, late);
  assert.equal(state.action.kind, 'idle');
  assert.equal(state.ambientReadyAt, late + 10 * MIN);

  const blocked = reduce(state, { type: 'ambient/request' }, state.ambientReadyAt - 1);
  assert.equal(blocked.action.kind, 'idle');
  const allowed = reduce(state, { type: 'ambient/request' }, state.ambientReadyAt);
  assert.notEqual(allowed.action.kind, 'idle');
});

test('roam 按 weight 抽：400 个种子里五段移动片 + 原地转圈都出现，walk/小跑最多', () => {
  const count = {};
  for (let seed = 1; seed <= 400; seed += 1) {
    const state = ambientAt(10 * MIN, seed);
    assert.ok(ROAM_ACTIONS.includes(state.action.kind), '10 分钟时 roam 已就绪，只在 roam 族里抽');
    count[state.action.kind] = (count[state.action.kind] || 0) + 1;
  }
  for (const clip of ROAM_ACTIONS) assert.ok(count[clip] > 0, '没抽到：' + clip);
  assert.ok(count.walk > count['移动-摇摆走'] && count.walk > count['移动-滑行'], 'weight 3 > 2');
  assert.ok(count['移动-小跑'] > count['移动-蹦跳前进'], 'weight 3 > 2');
});

test('ambient 不连续演同一段：上一段还在可选池里时也必须换一段', () => {
  // 61s 时 roam 已就绪，抽签池是 6 个 roam 动作；把 lastAmbient 设成 walk，
  // 抽签必须把 walk 排除（否则会连播同一段）。
  const seeded = { ...createLife({ now: 0, seed: 1 }), lastAmbient: 'walk' };
  const next = reduce(seeded, { type: 'ambient/request' }, 61 * 1000);
  assert.ok(ROAM_ACTIONS.includes(next.action.kind));
  assert.notEqual(next.action.kind, 'walk', '上一段 walk 还在池里也必须换一段');
  assert.equal(next.lastAmbient, next.action.kind, '选中后要记住这一段');

  // 真实序列：61s 的 roam 演完 + 45s ambient 冷却 → 下一段不是 idle，也不能同名。
  let state = reduce(createLife({ now: 0, seed: 3 }), { type: 'ambient/request' }, 61 * 1000);
  const first = state.action.kind;
  state = tick(state, state.action.until);
  assert.equal(state.action.kind, 'idle');
  state = reduce(state, { type: 'ambient/request' }, state.ambientReadyAt);
  assert.notEqual(state.action.kind, 'idle');
  assert.notEqual(state.action.kind, first, '连续两段自主动作不能同名');
});

test('walk/to：按 ms smoothstep 走到二维目标，终点精确，meal 能中途接管', () => {
  const start = createLife({ now: 0, screen: { x: 0.5, y: 0.8 } });
  let state = reduce(start, { type: 'walk/to', x: 0.3, y: 0.2, ms: 2000 }, 1000);
  assert.equal(state.action.kind, 'walk');
  assert.equal(state.action.source, 'host-walk');
  assert.equal(state.action.priority, PRIORITY.user);
  assert.equal(state.action.fromX, 0.5);
  assert.equal(state.action.fromY, 0.8);
  assert.equal(state.action.targetX, 0.3);
  assert.equal(state.action.targetY, 0.2);

  // u=0.25 → smoothstep p=0.15625
  const mid = tick(state, 1500);
  assert.ok(Math.abs(mid.screen.x - (0.5 + (0.3 - 0.5) * 0.15625)) < 1e-9, 'x 按 smoothstep 走');
  assert.ok(Math.abs(mid.screen.y - (0.8 + (0.2 - 0.8) * 0.15625)) < 1e-9, 'y 按 smoothstep 走');

  const fed = reduce(mid, { type: 'feature/set', kind: 'meal' }, 1600);
  assert.equal(fed.action.kind, 'eat', '到点后的喂食要能接管走路');

  const done = tick(state, 3000);
  assert.equal(done.action.kind, 'idle');
  assert.ok(Math.abs(done.screen.x - 0.3) < 1e-9, '终点 x 精确');
  assert.ok(Math.abs(done.screen.y - 0.2) < 1e-9, '终点 y 精确');
});

test('action/end 走 settle：无 work 回 idle，有 work 回 work；ambient 冷却照样记', () => {
  let idle = reduce(createLife({ now: 0 }), { type: 'user/click' }, 100);
  idle = reduce(idle, { type: 'action/end' }, 200);
  assert.equal(idle.action.kind, 'idle');
  assert.equal(idle.action.startedAt, 200);
  assert.equal(idle.action.until, 0);

  let working = reduce(createLife({ now: 0 }), {
    type: 'work/snapshot', state: 'working', task: 't', sessionId: 's', ts: 0,
  }, 0);
  working = reduce(working, { type: 'user/click' }, 100);
  working = reduce(working, { type: 'action/end' }, 200);
  assert.equal(working.action.kind, 'work', 'action/end 不能把 active work 结束掉');

  const walk = findAmbient(10 * MIN, 'walk').state;
  const ended = reduce(walk, { type: 'action/end' }, 10 * MIN + 1000);
  assert.equal(ended.action.kind, 'idle');
  assert.ok(ended.ambientReadyAt >= 10 * MIN + 1000 + 45 * 1000);
  assert.equal(ended.action.until, 0);
});

test('未知事件原样返回、不 throw、不动 rev', () => {
  const state = createLife({ now: 10 });
  assert.equal(reduce(state, { type: 'nope', at: 999 }, 20), state);
  assert.equal(reduce(state, null, 20), state);
  assert.equal(reduce(state, {}, 20), state);
  assert.equal(state.rev, 0);
  assert.equal(state.t, 10);
});

test('cloneLife 深拷贝；改副本不会影响原件，digest 保持不变', () => {
  let state = reduce(createLife({ now: 0, seed: 7 }), {
    type: 'work/snapshot', state: 'working', task: 't', sessionId: 's', ts: 1,
  }, 100);
  state = tick(state, 200);
  const copy = cloneLife(state);
  const digest = lifeDigest(state);
  const originalUntil = state.action.until;
  assertNoShared(state, copy);
  assert.equal(lifeDigest(copy), digest);

  copy.action.kind = 'sleep';
  copy.action.until = 99;
  copy.action.targetX = 0.2;
  copy.screen.x = 0.1;
  copy.work.state = 'error';
  copy.work.task = 'changed';
  copy.ambientReadyAt = 123;
  copy.roamReadyAt = 456;
  copy.rng = 0;
  copy.rev = 999;
  assert.equal(state.action.kind, 'work');
  assert.equal(state.action.until, originalUntil);
  assert.equal(state.action.targetX, null);
  assert.equal(state.screen.x, 0.5);
  assert.equal(state.work.state, 'working');
  assert.equal(state.ambientReadyAt, 0);
  assert.equal(state.roamReadyAt, 30 * 1000, '改副本的 roamReadyAt 不影响原件');
  assert.equal(state.rng, 7);
  assert.equal(state.rev, 2);
  assert.notEqual(lifeDigest(state), lifeDigest(copy));
});

test('lifeDigest 对同状态稳定，对 rev/t/动作/rng 敏感', () => {
  const a = createLife({ now: 5, seed: 3 });
  const b = createLife({ now: 5, seed: 3 });
  assert.equal(lifeDigest(a), lifeDigest(b));
  assert.notEqual(lifeDigest(a), lifeDigest({ ...a, rev: 1 }));
  assert.notEqual(lifeDigest(a), lifeDigest({ ...a, t: 6 }));
  assert.notEqual(lifeDigest(a), lifeDigest({ ...a, rng: 4 }));
  assert.notEqual(lifeDigest(a), lifeDigest({ ...a, ambientReadyAt: 1 }));
  assert.notEqual(lifeDigest(a), lifeDigest({ ...a, roamReadyAt: 1 }));
  assert.notEqual(lifeDigest(a), lifeDigest({
    ...a,
    action: { ...a.action, targetX: 0.7 },
  }));

  const clicked = reduce(a, { type: 'user/click' }, 10);
  assert.notEqual(lifeDigest(a), lifeDigest(clicked));
});

test('同一个 seed 的 ambient 完全一致；不同 seed 的 PRNG 状态推进不同', () => {
  const a = ambientAt(30 * MIN, 42);
  const b = ambientAt(30 * MIN, 42);
  const c = ambientAt(30 * MIN, 43);
  assert.equal(lifeDigest(a), lifeDigest(b));
  assert.notEqual(lifeDigest(a), lifeDigest(c));
});

test('reduce/tick 每次推进 rev 与 t；idle 拍不改变动作', () => {
  const state = createLife({ now: 100, seed: 9 });
  const reduced = reduce(state, { type: 'ambient/request' }, 200);
  assert.equal(reduced.rev, 1);
  assert.equal(reduced.t, 200);

  const ticked = tick(reduced, 300);
  assert.equal(ticked.rev, 2);
  assert.equal(ticked.t, 300);
  assert.deepEqual(ticked.action, reduced.action);
  assert.deepEqual(ticked.screen, reduced.screen);

  const idleTick = tick(state, 150);
  assert.equal(idleTick.rev, 1);
  assert.deepEqual(idleTick.action, state.action);

  assert.deepEqual(ACTIONS, [
    'idle', 'walk', 'eat', DIRECT_EAT_ACTION, 'stretch', 'sleep', 'react', 'work', 'wait', 'celebrate',
    'scratch', 'pat', 'shake', 'lookup', 'hop', 'aftertaste',
    FULL_MOOD_ACTION,
    '移动-小跑', '移动-摇摆走', '移动-滑行', '移动-蹦跳前进', '转向-原地转一圈',
  ]);
});

// ───────────────────────── P4a：功能覆盖层 ─────────────────────────
test('feature/set：focus → work，记录 {kind,at,until}；clear 回 idle', () => {
  const before = createLife({ now: 0 });
  const focused = reduce(before, { type: 'feature/set', kind: 'focus' }, 1000);

  assert.equal(focused.action.kind, 'work');
  assert.equal(focused.action.priority, FEATURE_PRIORITY.guard);
  assert.equal(focused.action.source, 'feature');
  assert.equal(focused.action.startedAt, 1000);
  assert.equal(focused.action.until, 0);
  assert.deepEqual(focused.features, { focus: { kind: 'focus', at: 1000, until: 0 } });
  assert.equal(before.action.kind, 'idle', 'reduce 不改入参');

  const idle = reduce(focused, { type: 'feature/clear', kind: 'focus' }, 2000);
  assert.equal(idle.action.kind, 'idle');
  assert.equal(idle.action.startedAt, 2000);
  assert.equal(idle.action.priority, PRIORITY.idle);
  assert.deepEqual(idle.features, {});
});

test('功能映射固定：break=sleep、pause=wait、finish=celebrate、meal=eat、directMeal=张嘴接食、dnd/mood=sleep、moodFull=好饱循环、click=react', () => {
  const cases = [
    ['break', 'sleep', FEATURE_PRIORITY.guard, 0],
    ['pause', 'wait', FEATURE_PRIORITY.guard, 0],
    ['finish', 'celebrate', FEATURE_PRIORITY.userTouch, 3000],
    ['meal', 'eat', FEATURE_PRIORITY.userTouch, 6000],
    ['directMeal', DIRECT_EAT_ACTION, FEATURE_PRIORITY.userTouch, 5000],
    ['dnd', 'sleep', FEATURE_PRIORITY.userTouch, 0],
    ['mood', 'sleep', FEATURE_PRIORITY.forcedMood, 0],
    ['moodFull', FULL_MOOD_ACTION, FEATURE_PRIORITY.forcedMood, 0],
    ['click', 'react', FEATURE_PRIORITY.userTouch, 2600],
  ];
  for (const [kind, action, priority, ms] of cases) {
    const state = reduce(createLife({ now: 0 }), { type: 'feature/set', kind }, 1000);
    const rec = state.features[kind];
    assert.equal(state.action.kind, action, kind);
    assert.equal(state.action.priority, priority, kind);
    assert.equal(state.action.source, 'feature', kind);
    assert.equal(state.action.startedAt, 1000, kind);
    assert.equal(state.action.until, ms > 0 ? 1000 + ms : 0, kind);
    assert.deepEqual(rec, { kind, at: 1000, until: ms > 0 ? 1000 + ms : 0 }, kind);
  }
});

test('好饱强制情绪 moodFull：循环好饱片（不是 sleep），at 稳定；DND 仍压过它并在关闭后回到好饱', () => {
  assert.equal(FULL_MOOD_ACTION, '状态-好饱-循环');
  let state = reduce(createLife({ now: 0 }), { type: 'feature/set', kind: 'moodFull' }, 1000);
  assert.equal(state.action.kind, FULL_MOOD_ACTION);
  assert.notEqual(state.action.kind, 'sleep', '好饱不能复用 sleep（图集 sleep = 状态-昏迷-循环）');
  assert.equal(state.action.priority, FEATURE_PRIORITY.forcedMood);
  assert.equal(state.action.source, 'feature');
  assert.equal(deriveIntent(state).action, FULL_MOOD_ACTION);

  // 同一段好饱循环连续 tick：at 不变，不会被当成重启。
  for (let i = 1; i <= 5; i += 1) {
    state = tick(state, 1000 + i * 100);
    assert.equal(deriveIntent(state).action, FULL_MOOD_ACTION);
    assert.equal(deriveIntent(state).at, 1000);
    assert.equal(deriveIntent(state).durationMs, 0);
  }

  // 勿扰（userTouch 90）压过好饱（forcedMood 50）；清掉勿扰后好饱按自己的 at 回来。
  state = reduce(state, { type: 'feature/set', kind: 'dnd' }, 2000);
  assert.equal(state.action.kind, 'sleep', 'DND 既有语义不变');
  assert.equal(state.action.priority, FEATURE_PRIORITY.userTouch);
  assert.equal(state.features.moodFull.at, 1000);
  state = reduce(state, { type: 'feature/clear', kind: 'dnd' }, 3000);
  assert.equal(state.action.kind, FULL_MOOD_ACTION);
  assert.equal(state.action.startedAt, 1000);

  // 清掉好饱 → idle；好饱与昏迷可以按 kind 分别清理，不误伤对方。
  state = reduce(state, { type: 'feature/set', kind: 'mood' }, 3100);
  assert.equal(state.action.kind, FULL_MOOD_ACTION, '同为 forcedMood：先写的仍占画面');
  state = reduce(state, { type: 'feature/clear', kind: 'moodFull' }, 3200);
  assert.equal(state.action.kind, 'sleep', '清掉好饱后昏迷（mood）才浮现');
  state = reduce(state, { type: 'feature/clear', kind: 'mood' }, 3300);
  assert.equal(state.action.kind, 'idle');
});

test('feature at 稳定：同一段功能动作连续 tick 10 次，at 不变、durationMs=until-startedAt', () => {
  let state = reduce(createLife({ now: 0 }), { type: 'feature/set', kind: 'focus' }, 1000);
  const first = deriveIntent(state);
  assert.equal(first.action, 'work');
  assert.equal(first.at, 1000);
  assert.equal(first.durationMs, 0);

  let lastRev = first.rev;
  for (let i = 1; i <= 10; i += 1) {
    state = tick(state, 1000 + i * 100);
    const intent = deriveIntent(state);
    assert.equal(intent.action, 'work');
    assert.ok(intent.rev > lastRev, 'rev 必须每拍递增');
    assert.equal(intent.at, 1000, 'at 在功能动作持续期间必须稳定');
    assert.equal(intent.durationMs, 0);
    lastRev = intent.rev;
  }

  // 同一 kind 重复 set（每秒同步那种）也不重启
  state = reduce(state, { type: 'feature/set', kind: 'focus' }, 2500);
  assert.equal(state.features.focus.at, 1000);
  assert.equal(deriveIntent(state).at, 1000);
});

test('限时功能动作：meal 6s，到期自动回 idle；restart 才换新 at', () => {
  let state = reduce(createLife({ now: 0 }), { type: 'feature/set', kind: 'meal' }, 1000);
  assert.equal(state.action.kind, 'eat');
  assert.equal(state.action.until, 7000);
  assert.equal(deriveIntent(state).durationMs, 6000);

  state = tick(state, 4000);
  assert.equal(state.action.kind, 'eat');
  assert.equal(deriveIntent(state).at, 1000);
  assert.equal(deriveIntent(state).durationMs, 6000);

  state = tick(state, 7000);
  assert.equal(state.action.kind, 'aftertaste', 'eat 到期先接 2.8s 回味');
  assert.deepEqual(state.features, {});
  assert.equal(state.action.startedAt, 7000);
  state = tick(state, 9800);
  assert.equal(state.action.kind, 'idle', '回味结束回 idle');

  let clicked = reduce(createLife({ now: 0 }), { type: 'feature/set', kind: 'click' }, 1000);
  clicked = reduce(clicked, { type: 'feature/set', kind: 'click' }, 1500);
  assert.equal(clicked.features.click.at, 1000, '默认幂等：不 restart 不换 at');
  clicked = reduce(clicked, { type: 'feature/set', kind: 'click', restart: true }, 2000);
  assert.equal(clicked.features.click.at, 2000, 'restart 才重新起一段');
  assert.equal(clicked.action.until, 4600);
});

test('功能压 ambient：mood 的 sleep 顶掉 walk；clear 后回 idle（不补演 walk）', () => {
  const walk = findAmbient(10 * MIN, 'walk').state;
  const slept = reduce(walk, { type: 'feature/set', kind: 'mood' }, 10 * MIN + 1000);
  assert.equal(slept.action.kind, 'sleep');
  assert.equal(slept.action.source, 'feature');
  assert.equal(slept.action.priority, FEATURE_PRIORITY.forcedMood);

  const idle = reduce(slept, { type: 'feature/clear', kind: 'mood' }, 10 * MIN + 2000);
  assert.equal(idle.action.kind, 'idle');
  assert.equal(idle.action.source, 'idle');
});

test('低优先级功能不抢用户动作；用户动作演完再落到功能层', () => {
  let state = reduce(createLife({ now: 0 }), { type: 'user/click' }, 1000);
  state = reduce(state, { type: 'feature/set', kind: 'mood' }, 1100);
  assert.equal(state.action.kind, 'react', 'mood(50) 不能压 user(80)');
  assert.equal(state.action.priority, PRIORITY.user);
  assert.equal(state.features.mood.at, 1100, '被压住的功能仍要记下来');

  state = tick(state, 3700);
  assert.equal(state.action.kind, 'sleep', 'react 2.6s 结束后落到 mood');
  assert.equal(state.action.source, 'feature');
  assert.equal(state.action.startedAt, 1100);
});

test('focus(guard) 压 DSH work；clear 后回到 work 基础层', () => {
  let state = reduce(createLife({ now: 0 }), {
    type: 'work/snapshot', state: 'working', task: 't', sessionId: 's', ts: 0,
  }, 0);
  state = reduce(state, { type: 'feature/set', kind: 'focus' }, 1000);
  assert.equal(state.action.kind, 'work');
  assert.equal(state.action.priority, FEATURE_PRIORITY.guard);
  assert.equal(state.action.source, 'feature');
  assert.equal(state.action.startedAt, 1000);

  state = reduce(state, { type: 'feature/clear', kind: 'focus' }, 2000);
  assert.equal(state.action.kind, 'work');
  assert.equal(state.action.priority, PRIORITY.work);
  assert.equal(state.action.source, 'work');
  assert.equal(state.action.startedAt, 2000, '基础层从 clear 时刻重新起一段');
});

test('DSH work(60) 压 mood(50)；work 结束后被压住的 mood 自动浮现', () => {
  let state = reduce(createLife({ now: 0 }), {
    type: 'work/snapshot', state: 'working', task: 't', sessionId: 's', ts: 0,
  }, 0);
  state = reduce(state, { type: 'feature/set', kind: 'mood' }, 1000);
  assert.equal(state.action.kind, 'work', 'work(60) > forced-mood(50)');
  assert.equal(state.action.source, 'work');

  state = reduce(state, { type: 'work/snapshot', state: 'success' }, 2000);
  assert.equal(state.action.kind, 'sleep', 'terminal work 释放后回到 mood');
  assert.equal(state.action.source, 'feature');
  assert.equal(state.action.priority, FEATURE_PRIORITY.forcedMood);
  assert.equal(state.action.startedAt, 1000);
});

test('DND 是用户指令：userTouch(90) 压过 mood(50)；关掉后 mood 回来', () => {
  let state = reduce(createLife({ now: 0 }), { type: 'feature/set', kind: 'mood' }, 1000);
  state = reduce(state, { type: 'feature/set', kind: 'dnd' }, 2000);
  assert.equal(state.action.kind, 'sleep');
  assert.equal(state.action.priority, FEATURE_PRIORITY.userTouch, 'dnd 是用户显式指令');
  assert.equal(state.action.startedAt, 2000, 'dnd 压过 mood');
  assert.equal(state.features.mood.at, 1000, 'mood 仍保留原 at');

  state = reduce(state, { type: 'feature/clear', kind: 'dnd' }, 3000);
  assert.equal(state.action.kind, 'sleep');
  assert.equal(state.action.priority, FEATURE_PRIORITY.forcedMood);
  assert.equal(state.action.startedAt, 1000, 'dnd 清掉后 mood 按自己的 at 回来');
});

test('同一 userTouch 层：新的 click/finish 可以打断旧同层动作（preemptSame）', () => {
  let state = reduce(createLife({ now: 0 }), { type: 'feature/set', kind: 'dnd' }, 1000);
  state = reduce(state, { type: 'feature/set', kind: 'click' }, 2000);
  assert.equal(state.action.kind, 'react', '新点击压过 dnd');
  assert.equal(state.action.startedAt, 2000);

  state = reduce(state, { type: 'feature/clear', kind: 'dnd' }, 2100);
  assert.equal(state.action.kind, 'react', 'dnd 关掉不影响正在演的点击');

  state = reduce(state, { type: 'feature/set', kind: 'finish' }, 2200);
  assert.equal(state.action.kind, 'celebrate', '完成庆祝压过点击');
  assert.equal(state.action.startedAt, 2200);

  state = reduce(state, { type: 'feature/clear', kind: 'finish' }, 2300);
  assert.equal(state.action.kind, 'react', 'finish 清掉后回到仍有效的 click');
  assert.equal(state.action.startedAt, 2000);

  // meal 也是 userTouch + preemptSame：较新的 meal 打断旧 click；较新的 dnd 再打断 meal
  state = reduce(state, { type: 'feature/set', kind: 'meal' }, 2400);
  assert.equal(state.action.kind, 'eat', 'meal 压过旧 click');
  assert.equal(state.action.startedAt, 2400);
  state = reduce(state, { type: 'feature/set', kind: 'dnd' }, 2500);
  assert.equal(state.action.kind, 'sleep', 'DND 开立即打断 meal');
  state = reduce(state, { type: 'feature/clear', kind: 'dnd' }, 2600);
  assert.equal(state.action.kind, 'eat', 'DND 关后 meal 仍在时限内');
  assert.equal(state.action.startedAt, 2400);
});

test('高优先级功能可以顶掉低优先级功能；清掉后低优先级回来', () => {
  let state = reduce(createLife({ now: 0 }), { type: 'feature/set', kind: 'mood' }, 1000);
  state = reduce(state, { type: 'feature/set', kind: 'focus' }, 2000);
  assert.equal(state.action.kind, 'work');
  assert.equal(state.action.priority, FEATURE_PRIORITY.guard);
  assert.equal(state.action.startedAt, 2000);

  state = reduce(state, { type: 'feature/clear', kind: 'focus' }, 3000);
  assert.equal(state.action.kind, 'sleep');
  assert.equal(state.action.startedAt, 1000, 'mood 的 at 从未被改写');
});

test('feature/clear 不传 kind 清全部；未知 kind 忽略且不污染 features', () => {
  let state = reduce(createLife({ now: 0 }), { type: 'feature/set', kind: 'focus' }, 1000);
  state = reduce(state, { type: 'feature/set', kind: 'mood' }, 1100);
  state = reduce(state, { type: 'feature/set', kind: 'nope' }, 1200);
  assert.deepEqual(Object.keys(state.features).sort(), ['focus', 'mood']);
  assert.equal(state.action.kind, 'work', '未知 kind 不改变当前动作');

  state = reduce(state, { type: 'feature/clear' }, 1300);
  assert.deepEqual(state.features, {});
  assert.equal(state.action.kind, 'idle');
});

test('cloneLife 深拷贝 features；lifeDigest 对功能层敏感', () => {
  const state = reduce(createLife({ now: 0 }), { type: 'feature/set', kind: 'focus' }, 1000);
  const copy = cloneLife(state);
  assert.notEqual(copy.features, state.features);
  assert.notEqual(copy.features.focus, state.features.focus);
  assert.equal(lifeDigest(copy), lifeDigest(state));

  copy.features.focus.at = 999;
  copy.features.focus.until = 123;
  assert.equal(state.features.focus.at, 1000);
  assert.equal(state.features.focus.until, 0);
  assert.notEqual(lifeDigest(state), lifeDigest(copy));
});

test('工作(60)+faint：feature click 到期 / featureClear 后回到 work，不被较低 mood(50) 抢成 sleep', () => {
  // 2026-12-25 用户：工作状态 → 点一下做动作 → 做完又昏倒 → 又工作，很乱。
  // 根因：feature 动作的 until 到期时 tick 只 resolveFeature；底层 work(60) 没有先恢复，
  // 仍在的 mood(50) 就直接把动作写成 sleep。feature/clear 同样。
  let state = reduce(createLife({ now: 0 }), {
    type: 'work/snapshot', state: 'working', task: 't', sessionId: 's', ts: 0,
  }, 0);
  state = reduce(state, { type: 'feature/set', kind: 'mood' }, 1000);
  assert.equal(state.action.kind, 'work', 'work(60) 应压过 mood(50)');
  state = reduce(state, { type: 'feature/set', kind: 'click', restart: true }, 2000);
  assert.equal(state.action.kind, 'react');
  assert.equal(state.action.until, 4600);
  state = tick(state, 4600);
  assert.equal(state.action.kind, 'work', 'click 到期应恢复底层 work，不能被 mood 抢成 sleep');
  assert.equal(state.action.priority, PRIORITY.work);

  // featureClear 同理：工作+faint 时关勿扰，应回 work 而不是立刻昏倒。
  let cleared = reduce(createLife({ now: 0 }), {
    type: 'work/snapshot', state: 'working', task: 't', sessionId: 's', ts: 0,
  }, 0);
  cleared = reduce(cleared, { type: 'feature/set', kind: 'mood' }, 1000);
  cleared = reduce(cleared, { type: 'feature/set', kind: 'dnd' }, 2000);
  assert.equal(cleared.action.kind, 'sleep');
  cleared = reduce(cleared, { type: 'feature/clear', kind: 'dnd' }, 3000);
  assert.equal(cleared.action.kind, 'work', 'dnd 清掉后应回 work(60)，不是 mood(50) sleep');

  // 没有底层 work 时才应落回 mood sleep（不能把原本正确的睡姿覆盖逻辑改坏）。
  let idle = reduce(createLife({ now: 0 }), { type: 'feature/set', kind: 'mood' }, 1000);
  idle = reduce(idle, { type: 'feature/set', kind: 'click', restart: true }, 2000);
  idle = tick(idle, 4600);
  assert.equal(idle.action.kind, 'sleep', '无 work 时 click 到期仍回 mood sleep');
});
test('状态机边界：已到期未 tick 的 click 遇到 work/snapshot，不能越过仍活跃的 dnd90 变成 work', () => {
  let s = createLife({ now: 0 });
  s = reduce(s, { type: 'feature/set', kind: 'dnd' }, 1000);
  s = reduce(s, { type: 'feature/set', kind: 'click', restart: true }, 1500);
  assert.equal(s.action.kind, 'react');
  assert.equal(s.action.until, 4100);
  // 4100 = click.until，故意不 tick：以前 canReplace 因 until<=now 放行 work60，dnd90 仍在。
  s = reduce(s, { type: 'work/snapshot', state: 'working', task: 't', sessionId: 's', ts: 0 }, 4100);
  assert.equal(s.action.kind, 'sleep', '仍活跃的 dnd(90) 必须压过刚被 work/snapshot 放入的 work(60)');
  assert.equal(s.action.priority, FEATURE_PRIORITY.userTouch);
  assert.equal(s.action.source, 'feature');
});

test('状态机优先级：walk/to 不能把仍活跃的 click(90) 抢成 walk(80)；较低 mood(50) 仍可让路步行', () => {
  let clicked = reduce(createLife({ now: 0 }), { type: 'feature/set', kind: 'click', restart: true }, 1000);
  clicked = reduce(clicked, { type: 'walk/to', x: 0.7, y: 0.5, ms: 1500 }, 1200);
  assert.equal(clicked.action.kind, 'react', 'walk/to 不能越过仍活跃的 click90');
  assert.equal(clicked.action.priority, FEATURE_PRIORITY.userTouch);
  assert.equal(clicked.action.source, 'feature');

  let sleepy = reduce(createLife({ now: 0 }), { type: 'feature/set', kind: 'mood' }, 1000);
  sleepy = reduce(sleepy, { type: 'walk/to', x: 0.7, y: 0.5, ms: 1500 }, 1200);
  assert.equal(sleepy.action.kind, 'walk', 'mood(50) 低于 walk(80)，落桌走路仍应开始');
  assert.equal(sleepy.action.source, 'host-walk');
});
