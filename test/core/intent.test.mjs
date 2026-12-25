import { test } from 'node:test';
import assert from 'node:assert/strict';

import { ACTIONS, createLife, reduce, tick } from '../../core/life.js';
import { deriveIntent, intentDigest } from '../../core/intent.js';

function intentOf(event, at = 0) {
  return deriveIntent(reduce(createLife({ now: 0 }), event, at));
}

test('Intent 形状固定：rev/action/intensity/mood/at/durationMs', () => {
  const intent = deriveIntent(createLife({ now: 7 }));
  assert.deepEqual(Object.keys(intent).sort(), [
    'action', 'at', 'durationMs', 'intensity', 'mood', 'rev',
  ]);
  assert.equal(intent.rev, 0);
  assert.equal(intent.action, 'idle');
  assert.equal(intent.intensity, 0.3);
  assert.equal(intent.mood, 'ok');
  assert.equal(intent.at, 7);
  assert.equal(Number.isFinite(intent.durationMs), true);
});

test('强度映射：用户 1，work 0.8，ambient 0.6，idle 0.3', () => {
  assert.equal(intentOf({ type: 'user/click' }, 100).intensity, 1);
  assert.equal(intentOf({ type: 'user/feed' }, 100).intensity, 1);
  assert.equal(intentOf({ type: 'work/snapshot', state: 'working' }, 100).intensity, 0.8);
  assert.equal(intentOf({ type: 'work/snapshot', state: 'waiting' }, 100).intensity, 0.8);
  assert.equal(intentOf({ type: 'force/action', kind: 'sleep', ms: 100 }, 100).intensity, 1);
  assert.equal(deriveIntent(createLife({ now: 0 })).intensity, 0.3);

  const ambient = reduce(createLife({ now: 0 }), { type: 'ambient/request' }, 10 * 60 * 1000);
  assert.notEqual(ambient.action.kind, 'idle');
  assert.equal(deriveIntent(ambient).intensity, 0.6);
});

test('mood：working/thinking/result → busy，waiting → waiting，其余 ok', () => {
  for (const state of ['working', 'thinking', 'result']) {
    assert.equal(intentOf({ type: 'work/snapshot', state }, 100).mood, 'busy', state);
  }
  assert.equal(intentOf({ type: 'work/snapshot', state: 'waiting' }, 100).mood, 'waiting');
  for (const state of ['success', 'error', null]) {
    assert.equal(intentOf({ type: 'work/snapshot', state }, 100).mood, 'ok', String(state));
  }
  assert.equal(deriveIntent(createLife({ now: 0 })).mood, 'ok');
});

test('用户动作在 work=working 之上仍然给出用户强度与 mood=busy（各自字段独立）', () => {
  let state = reduce(createLife({ now: 0 }), {
    type: 'work/snapshot', state: 'working', task: 't', sessionId: 's', ts: 0,
  }, 0);
  state = reduce(state, { type: 'user/click' }, 1000);
  const intent = deriveIntent(state);
  assert.equal(intent.action, 'react');
  assert.equal(intent.intensity, 1);
  assert.equal(intent.mood, 'busy');
  assert.equal(intent.rev, state.rev);
  assert.equal(intent.at, 1000);
});

test('durationMs 是该动作从 startedAt 到 until 的总时长；tick 不改变它', () => {
  const state = reduce(createLife({ now: 0 }), { type: 'user/click' }, 1000);
  assert.equal(deriveIntent(state).at, 1000);
  assert.equal(deriveIntent(state).durationMs, 2600);
  const later = tick(state, 1600);
  assert.equal(deriveIntent(later).at, 1000);
  assert.equal(deriveIntent(later).durationMs, 2600);
  const ended = tick(later, 3600);
  assert.equal(deriveIntent(ended).action, 'idle');
  assert.equal(deriveIntent(ended).at, 3600);
  assert.equal(deriveIntent(ended).durationMs, 0);
});

test('同一动作连续 tick 10 次：rev 递增、at 不变、durationMs 是稳定总时长', () => {
  let state = reduce(createLife({ now: 0 }), { type: 'user/click' }, 1000);
  const first = deriveIntent(state);
  assert.equal(first.at, 1000);
  assert.equal(first.durationMs, 2600);
  let lastRev = first.rev;

  for (let i = 0; i < 10; i += 1) {
    state = tick(state, 1100 + i * 100);
    const intent = deriveIntent(state);
    assert.equal(intent.action, 'react');
    assert.ok(intent.rev > lastRev, 'rev 必须每拍递增');
    assert.equal(intent.at, 1000, 'at 在动作持续期间必须稳定');
    assert.equal(intent.durationMs, 2600, 'durationMs 是总时长，不随 tick 变');
    lastRev = intent.rev;
  }
});

test('react 期间再次 click：at 变成新的 startedAt', () => {
  let state = reduce(createLife({ now: 0 }), { type: 'user/click' }, 1000);
  const first = deriveIntent(state);
  assert.equal(first.at, 1000);

  state = reduce(state, { type: 'user/click' }, 1500);
  const restarted = deriveIntent(state);
  assert.equal(restarted.action, 'react');
  assert.equal(restarted.at, 1500);
  assert.ok(restarted.at > first.at);
  assert.equal(restarted.durationMs, 2600);
});

test('work 持续 10 分钟：at 稳定，durationMs 为 0（until=0）', () => {
  let state = reduce(createLife({ now: 0 }), {
    type: 'work/snapshot', state: 'working', task: 't', sessionId: 's', ts: 0,
  }, 0);
  const first = deriveIntent(state);
  assert.equal(first.action, 'work');
  assert.equal(first.at, 0);
  assert.equal(first.durationMs, 0);

  for (const minutes of [1, 5, 10]) {
    state = tick(state, minutes * 60 * 1000);
    const intent = deriveIntent(state);
    assert.equal(intent.action, 'work');
    assert.equal(intent.at, 0);
    assert.equal(intent.durationMs, 0);
  }
});

test('idle：at 等于 idle 的 startedAt，durationMs 为 0', () => {
  const fresh = deriveIntent(createLife({ now: 7 }));
  assert.equal(fresh.action, 'idle');
  assert.equal(fresh.at, 7);
  assert.equal(fresh.durationMs, 0);

  let state = reduce(createLife({ now: 0 }), { type: 'user/click' }, 1000);
  state = tick(state, 3600);
  assert.equal(state.action.kind, 'idle');
  assert.equal(state.action.startedAt, 3600);
  const settled = deriveIntent(state);
  assert.equal(settled.at, 3600);
  assert.equal(settled.durationMs, 0);
});

test('每拍一个纯输出：连续 derive 不会排队，也不共享对象', () => {
  const state = reduce(createLife({ now: 0 }), { type: 'user/click' }, 100);
  const first = deriveIntent(state);
  const second = deriveIntent(state);
  assert.notEqual(first, second);
  assert.deepEqual(first, second);
  const changed = deriveIntent(tick(state, 200));
  assert.equal(changed.action, 'react');
  assert.equal(first.durationMs, 2600);
  assert.equal(changed.durationMs, 2600);
});

test('Intent 不含片段名、URL、资源后缀、动画路由或坐标', () => {
  const scenarios = [
    createLife({ now: 0 }),
    reduce(createLife({ now: 0 }), { type: 'user/click' }, 100),
    reduce(createLife({ now: 0 }), { type: 'work/snapshot', state: 'working' }, 100),
    reduce(createLife({ now: 0 }), { type: 'ambient/request' }, 10 * 60 * 1000),
  ];

  for (const state of scenarios) {
    const intent = deriveIntent(state);
    const text = JSON.stringify(intent).toLowerCase();
    assert.equal(text.includes('webm'), false);
    assert.equal(text.includes('/anim'), false);
    assert.equal(text.includes('http'), false);
    assert.equal(text.includes('clip'), false);
    assert.equal(text.includes('screen'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(intent, 'x'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(intent, 'y'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(intent, 'url'), false);
  }
});

test('wander 结束后的 idle 不把内部冷却窗口泄漏成 durationMs', () => {
  let walk = null;
  for (let seed = 1; seed <= 200 && !walk; seed += 1) {
    const state = reduce(createLife({ now: 0, seed }), { type: 'ambient/request' }, 10 * 60 * 1000);
    if (state.action.kind === 'walk') walk = state;
  }
  assert.ok(walk, '应能在种子 1..200 里找到一次走路');
  const idle = tick(walk, walk.action.until);
  assert.equal(idle.action.kind, 'idle');
  assert.equal(idle.action.until, 0);
  assert.ok(idle.ambientReadyAt > idle.t, '冷却窗口确实还在');
  const intent = deriveIntent(idle);
  assert.equal(intent.action, 'idle');
  assert.equal(intent.durationMs, 0);
});

test('action 永远属于 ACTIONS；所有动作都能产出有效 Intent', () => {
  for (const kind of ACTIONS) {
    const state = kind === 'idle'
      ? createLife({ now: 0 })
      : reduce(createLife({ now: 0 }), { type: 'force/action', kind, ms: 100 }, 10);
    const intent = deriveIntent(state);
    assert.equal(intent.action, kind);
    assert.equal(ACTIONS.includes(intent.action), true);
    assert.equal(Number.isFinite(intent.rev), true);
    assert.equal(Number.isFinite(intent.at), true);
    assert.equal(Number.isFinite(intent.durationMs), true);
    assert.equal(intent.durationMs >= 0, true);
    for (const value of Object.values(intent)) assert.notEqual(value, undefined);
  }
});

test('deriveIntent 不改入参', () => {
  const state = reduce(createLife({ now: 0 }), { type: 'user/feed' }, 100);
  const snapshot = JSON.stringify(state);
  deriveIntent(state);
  assert.equal(JSON.stringify(state), snapshot);
});

test('intentDigest 稳定且对每个字段敏感', () => {
  const base = deriveIntent(reduce(createLife({ now: 0 }), { type: 'user/click' }, 10));
  const same = deriveIntent(reduce(createLife({ now: 0 }), { type: 'user/click' }, 10));
  assert.equal(intentDigest(base), intentDigest(same));
  assert.equal(typeof intentDigest(base), 'string');

  for (const patch of [
    { rev: 99 },
    { action: 'sleep' },
    { intensity: 0.8 },
    { mood: 'waiting' },
    { at: 11 },
    { durationMs: 0 },
  ]) {
    assert.notEqual(intentDigest({ ...base, ...patch }), intentDigest(base), JSON.stringify(patch));
  }
});
