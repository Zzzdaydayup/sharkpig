/**
 * 2026-12-23 桌面漫步（需求 1）回归。
 *
 * 旧实现：BEHAVIORS.wander 的 minIdleMs=10min，但 25–45s 的小动作每演一次就把
 * idle.startedAt 归零，连续空闲 1 小时模拟 walk 0 次。现在 roamReadyAt 就绪钟
 * 到点后，ambient/request 只在 roam 行里抽。本文件用与 runtime 同序的 100ms 拍
 * （先 ambient/request，后 tick）验证：够频繁、抽到多种片段、目标有实际距离、
 * flip 正确、时长与速度系数反比、tick 真按这个速度走。
 *
 * P1-1：roam 后的首拍 idleFor=45s，lookup/hop 的 minIdleMs 必须 ≤45s 才进得了
 * 抽签池——下面「P1-1」两条连续模拟断言 5 个 short 都还能抽到（旧值 0 次）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { BEHAVIORS } from '../../core/behaviors.js';
import { deriveIntent } from '../../core/intent.js';
import {
  ACTIONS,
  PRIORITY,
  ROAM_MIN_DISTANCE,
  ROAM_SPEED,
  WALK_SPEED,
  createLife,
  lifeDigest,
  reduce,
  tick,
} from '../../core/life.js';

const MIN = 60 * 1000;
const STEP_MS = 100;
const MOVE_CLIPS = ['walk', '移动-小跑', '移动-摇摆走', '移动-滑行', '移动-蹦跳前进'];
const SPIN_CLIP = '转向-原地转一圈';
const ALL_CLIPS = [...MOVE_CLIPS, SPIN_CLIP];
const ROAM_COOLDOWN_MS = 45 * 1000;
const SHORT_ACTIONS = ['scratch', 'shake', 'pat', 'lookup', 'hop'];

/** 与 lib/runtime.js 同序：每 100ms 先 ambient/request，再 tick。 */
function simulateIdle(minutes, seed, screen = null) {
  const end = minutes * MIN;
  let state = createLife({ now: 0, seed, ...(screen ? { screen } : {}) });
  const events = [];
  for (let t = 0; t <= end; t += STEP_MS) {
    const startX = state.screen.x;
    state = reduce(state, { type: 'ambient/request' }, t);
    state = tick(state, t);
    const a = state.action;
    if (a.source === 'ambient' && a.startedAt === t && a.kind !== 'idle') {
      events.push({
        t,
        kind: a.kind,
        ms: a.until - a.startedAt,
        until: a.until,
        startX,
        targetX: a.targetX,
        flip: state.screen.flip,
        roamReadyAt: state.roamReadyAt,
        state,
      });
    }
  }
  return {
    state,
    events,
    roams: events.filter((e) => e.targetX !== null),
    digest: lifeDigest(state),
  };
}

test('五段移动素材与原地转圈都进 ACTIONS；deriveIntent 原样带出，不吞成 idle', () => {
  for (const kind of ALL_CLIPS) {
    assert.ok(ACTIONS.includes(kind), `ACTIONS 缺 ${kind}`);
    const forced = reduce(createLife({ now: 0 }), { type: 'force/action', kind, ms: 1500 }, 1000);
    assert.equal(forced.action.kind, kind);
    const intent = deriveIntent(forced);
    assert.equal(intent.action, kind, `deriveIntent 把 ${kind} 吞成了 ${intent.action}`);
    assert.equal(intent.durationMs, 1500);
  }

  // ambient 选中的 roam 同样不被吞：intent.action 就是选中片段，强度 0.6。
  for (const r of simulateIdle(15, 1).roams) {
    const intent = deriveIntent(r.state);
    assert.equal(intent.action, r.kind);
    assert.equal(intent.intensity, 0.6);
    assert.equal(intent.at, r.t);
    assert.equal(intent.durationMs, r.ms);
  }
});

test('速度系数对齐 88-world-stage 的 V5W_MOVE_SPEED：walk 1 / 摇摆走 .92 / 滑行 1.24 / 蹦跳 1.4 / 小跑 1.9', () => {
  assert.deepEqual(ROAM_SPEED, {
    walk: 1,
    '移动-摇摆走': 0.92,
    '移动-滑行': 1.24,
    '移动-蹦跳前进': 1.4,
    '移动-小跑': 1.9,
  });
  assert.equal(WALK_SPEED, 0.12);
});

test('BEHAVIORS 的 roam 行覆盖 5 段移动素材 + 原地转圈，walk 保留、权重 & 冷却都为正', () => {
  const roamRows = BEHAVIORS.filter((b) => b.roam === true);
  assert.deepEqual(roamRows.map((b) => b.action), ALL_CLIPS);
  for (const row of roamRows) {
    assert.ok(row.weight > 0, `${row.id} weight`);
    assert.ok(row.cooldownMs > 0, `${row.id} cooldownMs`);
    assert.equal(row.minIdleMs, undefined, 'roam 行不再靠会归零的 idleFor / minIdleMs');
  }
  const byAction = Object.fromEntries(roamRows.map((b) => [b.action, b]));
  assert.equal(byAction.walk.id, 'wander', '旧的 wander 行保留为 walk 的 roam 行');
  assert.ok(byAction['移动-小跑'].weight >= byAction['移动-摇摆走'].weight);
});

test('P1-1 结构约束：5 个 short 的 minIdleMs 都 ≤ roam 冷却 45s，roam 后首拍才都能进池', () => {
  for (const action of SHORT_ACTIONS) {
    const row = BEHAVIORS.find((b) => b.action === action);
    assert.ok(row, `BEHAVIORS 缺 ${action}`);
    assert.ok(row.minIdleMs <= ROAM_COOLDOWN_MS,
      `${action} 的 minIdleMs=${row.minIdleMs} 超过 roam 冷却 ${ROAM_COOLDOWN_MS}，永远赶不上首拍`);
  }
  // lookup/hop 原来的 55/75s 正是在这里被饿死的（REVIEW §A.2）；别改回去。
  const byAction = Object.fromEntries(BEHAVIORS.map((b) => [b.action, b]));
  assert.equal(byAction.lookup.minIdleMs, 45 * 1000);
  assert.equal(byAction.hop.minIdleMs, 45 * 1000);
});

test('15 分钟纯空闲模拟：每个 seed 多次 roam（旧实现 0 次）、每 seed 多种 clip、5 seed 用全 5 段素材', () => {
  const union = new Set();
  const report = [];
  for (let seed = 1; seed <= 5; seed += 1) {
    const sim = simulateIdle(15, seed);
    const kinds = sim.roams.map((r) => r.kind);
    const distinct = [...new Set(kinds)];
    for (const k of kinds) union.add(k);
    report.push(`seed${seed}:${sim.roams.length}次/${distinct.length}种`);
    assert.ok(sim.roams.length >= 5, `seed ${seed} 15 分钟只 roam 了 ${sim.roams.length} 次`);
    assert.ok(distinct.length >= 3, `seed ${seed} 只抽到 ${distinct.length} 种 clip`);
  }
  assert.deepEqual([...union].sort(), [...MOVE_CLIPS].sort(), '15 分钟 ×5 seed 必须用全 5 段移动素材');
  console.log(`[roam] 15min x5 seeds: ${report.join(' ')}`);
});

test('P1-1：连续空闲下 5 个 short 小动作都还被抽到（15min×10 seeds），roam 仍活跃', () => {
  const total = {};
  const afterRoam = {};
  const roamsPerSeed = [];
  for (let seed = 1; seed <= 10; seed += 1) {
    const sim = simulateIdle(15, seed);
    for (const e of sim.events) total[e.kind] = (total[e.kind] || 0) + 1;
    const roamsAll = sim.events.filter((e) => ALL_CLIPS.includes(e.kind));
    roamsPerSeed.push(roamsAll.length);
    assert.ok(roamsAll.length >= 5, `seed ${seed} 15min 只有 ${roamsAll.length} 次 roam`);
    assert.ok(new Set(sim.roams.map((e) => e.kind)).size >= 3, `seed ${seed} 抽到的 move clip 不到 3 种`);

    for (let i = 0; i < sim.events.length - 1; i += 1) {
      const e = sim.events[i];
      const next = sim.events[i + 1];
      if (ALL_CLIPS.includes(e.kind)) {
        // roam 演完 → 45s 冷却后的首拍（idleFor=45s）只能从 5 个 short 里抽；
        // P1-1 前这里只可能抽到 scratch/shake/pat，lookup/hop 永远轮不到。
        assert.ok(SHORT_ACTIONS.includes(next.kind), `roam 后首拍不是 short：${e.kind} → ${next.kind}`);
        const wait = next.t - e.until;
        assert.ok(wait >= ROAM_COOLDOWN_MS && wait < ROAM_COOLDOWN_MS + 2 * STEP_MS,
          `roam→short 不是 45s 冷却首拍：${wait}ms`);
        afterRoam[next.kind] = (afterRoam[next.kind] || 0) + 1;
      } else if (SHORT_ACTIONS.includes(e.kind)) {
        assert.ok(ALL_CLIPS.includes(next.kind), `short 之后应回到 roam：${e.kind} → ${next.kind}`);
      }
    }
  }
  for (const kind of SHORT_ACTIONS) {
    assert.ok(total[kind] > 0, `15min×10 连续模拟里 ${kind} 被饿死（0 次）`);
    assert.ok(afterRoam[kind] > 0, `roam 后首拍池里从没抽到过 ${kind}`);
  }
  for (const clip of MOVE_CLIPS) assert.ok(total[clip] > 0, `move clip 缺 ${clip}`);
  console.log(`[roam-p1] 15min×10 roams=${JSON.stringify(roamsPerSeed)} afterRoam=${JSON.stringify(afterRoam)} shorts=${JSON.stringify(Object.fromEntries(SHORT_ACTIONS.map((k) => [k, total[k]])))}`);
});

test('P1-1：30 分钟×5 seeds 连续空闲，五个 short 仍全部 >0，roam 仍充足', () => {
  const total = {};
  let minRoams = Infinity;
  for (let seed = 1; seed <= 5; seed += 1) {
    const sim = simulateIdle(30, seed);
    for (const e of sim.events) total[e.kind] = (total[e.kind] || 0) + 1;
    const roamsAll = sim.events.filter((e) => ALL_CLIPS.includes(e.kind)).length;
    minRoams = Math.min(minRoams, roamsAll);
  }
  for (const kind of SHORT_ACTIONS) assert.ok(total[kind] > 0, `30min×5 连续模拟里 ${kind} 被饿死`);
  for (const clip of MOVE_CLIPS) assert.ok(total[clip] > 0, `30min×5 move clip 缺 ${clip}`);
  assert.ok(minRoams >= 10, `30min 最少 seed 只有 ${minRoams} 次 roam`);
  console.log(`[roam-p1] 30min×5 minRoams=${minRoams} shorts=${JSON.stringify(Object.fromEntries(SHORT_ACTIONS.map((k) => [k, total[k]])))}`);
});

test('每次 roam：目标有实际距离、flip 与方向一致、时长 = 距离 / (0.12 × 速度系数)', () => {
  const counts = {};
  const perUnit = {};
  for (let seed = 1; seed <= 5; seed += 1) {
    for (const r of simulateIdle(15, seed).roams) {
      const distance = Math.abs(r.targetX - r.startX);
      assert.ok(distance >= ROAM_MIN_DISTANCE - 1e-9, `${r.kind} 距离 ${distance} < ${ROAM_MIN_DISTANCE}`);
      assert.ok(r.targetX >= 0.08 && r.targetX <= 0.92, `target ${r.targetX} 出界`);
      assert.equal(r.flip, r.targetX < r.startX, 'flip=true 才朝左走');
      assert.equal(r.ms, Math.round((distance / (WALK_SPEED * ROAM_SPEED[r.kind])) * 1000));
      counts[r.kind] = (counts[r.kind] || 0) + 1;
      (perUnit[r.kind] = perUnit[r.kind] || []).push(r.ms / distance);
    }
  }
  for (const clip of MOVE_CLIPS) assert.ok(counts[clip] > 0, `没抽到 ${clip}`);
  const avg = Object.fromEntries(MOVE_CLIPS.map((clip) => [
    clip, perUnit[clip].reduce((a, b) => a + b, 0) / perUnit[clip].length,
  ]));
  assert.ok(avg['移动-小跑'] < avg['移动-蹦跳前进'], '小跑比蹦跳快');
  assert.ok(avg['移动-蹦跳前进'] < avg['移动-滑行'], '蹦跳比滑行快');
  assert.ok(avg['移动-滑行'] < avg.walk, '滑行比 walk 快');
  assert.ok(avg.walk < avg['移动-摇摆走'], 'walk 比摇摆走快');
  assert.ok(Math.abs(avg.walk - (1000 / WALK_SPEED)) < 5, 'walk 的 ms/距离 = 1000 / 0.12');
});

test('tick 按各自速度推 x：同一段距离小跑最短；到点精确落位、回 idle 并排下一拍', () => {
  const samples = new Map();
  for (let seed = 1; seed <= 5 && samples.size < MOVE_CLIPS.length; seed += 1) {
    for (const r of simulateIdle(15, seed).roams) {
      if (!samples.has(r.kind)) samples.set(r.kind, r);
    }
  }
  for (const clip of MOVE_CLIPS) {
    const r = samples.get(clip);
    assert.ok(r, `没找到 ${clip} 的样本`);
    const dir = r.flip ? -1 : 1;
    const halfAt = r.t + Math.floor(r.ms / 2);
    const mid = tick(r.state, halfAt);
    const expected = r.startX + dir * WALK_SPEED * ROAM_SPEED[clip] * ((halfAt - r.t) / 1000);
    assert.ok(Math.abs(mid.screen.x - expected) < 1e-9, `${clip} 半程 x 速度不符`);
    assert.equal(mid.action.kind, clip);

    const done = tick(r.state, r.until);
    assert.equal(done.action.kind, 'idle');
    assert.ok(Math.abs(done.screen.x - r.targetX) < 1e-6, `${clip} 到点必须精确落位`);
    assert.equal(done.ambientReadyAt, r.until + ROAM_COOLDOWN_MS, 'roam 结束记 45s 冷却');
    assert.ok(done.roamReadyAt >= r.t + 60 * 1000 && done.roamReadyAt <= r.t + 90 * 1000,
      '下一次 roam 就绪在 60–90s 后');
  }
});

test('小动作不会重置 roam 就绪钟：25s scratch 演完，45s 冷却到点这一拍直接 roam（不用等 10 分钟）', () => {
  let state = reduce(createLife({ now: 0, seed: 1 }), { type: 'ambient/request' }, 25 * 1000);
  assert.equal(state.action.kind, 'scratch');
  const ready = state.roamReadyAt;
  assert.equal(ready, 30 * 1000, 'roamReadyAt = 创建后 30s（旧 wander 是 10 分钟）');

  state = tick(state, state.action.until);
  assert.equal(state.action.kind, 'idle');
  assert.equal(state.roamReadyAt, ready, '小动作不改写 roamReadyAt');
  assert.equal(state.ambientReadyAt, state.action.startedAt + ROAM_COOLDOWN_MS, 'scratch 冷却 45s');

  const next = reduce(state, { type: 'ambient/request' }, state.ambientReadyAt);
  assert.equal(next.action.startedAt, 73 * 1000);
  assert.ok(MOVE_CLIPS.includes(next.action.kind), `冷却到点直接 roam，实际 ${next.action.kind}`);
  assert.equal(next.action.source, 'ambient');
  assert.equal(next.action.priority, PRIORITY.ambient);
});

test('roam 节奏：首次 roam ≤ 90s；相邻两次间隔 60–300s（不会一整天只走一次）', () => {
  for (let seed = 1; seed <= 5; seed += 1) {
    const sim = simulateIdle(15, seed);
    assert.ok(sim.roams[0].t <= 90 * 1000, `seed ${seed} 首次 roam 太晚：${sim.roams[0].t}ms`);
    for (let i = 1; i < sim.roams.length; i += 1) {
      const gap = sim.roams[i].t - sim.roams[i - 1].t;
      assert.ok(gap >= 60 * 1000, `seed ${seed} roam 间隔过短：${gap}ms`);
      assert.ok(gap <= 300 * 1000, `seed ${seed} roam 间隔过长（饿死）：${gap}ms`);
    }
  }
});

test('优先级 / userUntil 不变量：click 打断 roam，work(60)/mood(50) 压过 ambient(40)，冷却从打断时刻记', () => {
  const r = simulateIdle(15, 1).roams[0];
  assert.equal(r.kind, 'walk');
  const at = r.t + 300;
  const clicked = reduce(r.state, { type: 'user/click' }, at);
  assert.equal(clicked.action.kind, 'react');
  assert.equal(clicked.action.priority, PRIORITY.user);
  assert.ok(clicked.ambientReadyAt >= at + ROAM_COOLDOWN_MS, 'click 打断 roam 也从打断时刻记 45s 冷却');
  assert.equal(clicked.userUntil, at + 8000);

  const working = reduce(r.state, { type: 'work/snapshot', state: 'working', task: 't', sessionId: 's', ts: 0 }, at);
  assert.equal(working.action.kind, 'work', 'work(60) 压过 ambient(40)');
  const mood = reduce(r.state, { type: 'feature/set', kind: 'mood' }, at);
  assert.equal(mood.action.kind, 'sleep', 'mood(50) 压过 ambient(40)');
  assert.equal(mood.action.source, 'feature');

  // 让 roam 提前到期：点击 → react 2.6s → idle；8s 用户窗口 + 45s 打断冷却结束前都不出手。
  const due = { ...r.state, roamReadyAt: r.t };
  const clickedDue = reduce(due, { type: 'user/click' }, at);
  const after = tick(clickedDue, clickedDue.action.until);
  assert.equal(after.action.kind, 'idle');
  assert.equal(after.ambientReadyAt, at + ROAM_COOLDOWN_MS);
  assert.equal(reduce(after, { type: 'ambient/request' }, at + 7999).action.kind, 'idle', 'userUntil 内不 ambient');
  assert.equal(reduce(after, { type: 'ambient/request' }, at + 8000).action.kind, 'idle', '刚放行但 45s 冷却还在');
  assert.equal(reduce(after, { type: 'ambient/request' }, after.ambientReadyAt - 1).action.kind, 'idle');
  const roamAgain = reduce(after, { type: 'ambient/request' }, after.ambientReadyAt);
  assert.ok(ALL_CLIPS.includes(roamAgain.action.kind), '45s 冷却结束后 roam 就绪');
});

test('确定性：同 seed 两次 15 分钟模拟逐拍一致；不同 seed 不同', () => {
  const a = simulateIdle(15, 7);
  const b = simulateIdle(15, 7);
  const c = simulateIdle(15, 8);
  assert.equal(a.digest, b.digest);
  assert.deepEqual(
    a.events.map((e) => [e.t, e.kind, e.targetX, e.flip]),
    b.events.map((e) => [e.t, e.kind, e.targetX, e.flip]),
  );
  assert.notEqual(a.digest, c.digest);
  assert.notEqual(
    JSON.stringify(a.events.map((e) => [e.t, e.kind])),
    JSON.stringify(c.events.map((e) => [e.t, e.kind])),
  );
});

test('转向-原地转一圈：roam 族里偶尔的原地插曲——不位移、targetX=null，演完回 idle 并排下一拍', () => {
  const state = reduce(createLife({ now: 0, seed: 4 }), { type: 'ambient/request' }, 61 * 1000);
  assert.equal(state.action.kind, SPIN_CLIP);
  assert.equal(state.action.targetX, null);
  const x = state.screen.x;
  const mid = tick(state, 61 * 1000 + 1000);
  assert.equal(mid.screen.x, x, '原地转圈不移动');
  const done = tick(state, state.action.until);
  assert.equal(done.action.kind, 'idle');
  assert.equal(done.screen.x, x);
  assert.ok(done.roamReadyAt >= 61 * 1000 + 60 * 1000, '原地转圈也消耗 roam 就绪钟');
});

test('贴边起始（x=0.08 / 0.92 / 0 / 1）也选得到有实际距离的目标点，且仍落在 0.08..0.92', () => {
  for (const x of [0.08, 0.92, 0, 1]) {
    const sim = simulateIdle(15, 1, { x });
    assert.ok(sim.roams.length >= 5, `起点 x=${x} 只 roam 了 ${sim.roams.length} 次`);
    for (const r of sim.roams) {
      assert.ok(Math.abs(r.targetX - r.startX) >= ROAM_MIN_DISTANCE - 1e-9, `x=${x} → target=${r.targetX}`);
      assert.ok(r.targetX >= 0.08 && r.targetX <= 0.92, `x=${x} → target=${r.targetX} 出界`);
      assert.equal(r.flip, r.targetX < r.startX);
    }
  }
});
