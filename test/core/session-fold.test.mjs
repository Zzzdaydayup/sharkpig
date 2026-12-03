import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  WORK_PRIORITY,
  WORK_STATES,
  createSessionState,
  foldSession,
  workSnapshot,
} from '../../core/session-fold.js';

function event(type, data = {}) {
  return { type, data };
}

function apply(state, sessionId, type, data, seq, now = seq * 100) {
  return foldSession(state, { sessionId, event: event(type, data), seq }, now);
}

const EMPTY_SNAP = { state: null, task: null, sessionId: null, ts: 0 };

test('createSessionState 与 workSnapshot 的初始形状', () => {
  const state = createSessionState();
  assert.deepEqual(state, { sessions: {}, turn: {}, snap: EMPTY_SNAP });
  assert.deepEqual(workSnapshot(state), EMPTY_SNAP);
  assert.notEqual(state.snap, EMPTY_SNAP);
});

test('六档与优先级照冻结表', () => {
  assert.deepEqual(WORK_STATES, ['thinking', 'working', 'result', 'waiting', 'success', 'error']);
  assert.deepEqual(WORK_PRIORITY, {
    waiting: 60,
    error: 50,
    working: 40,
    thinking: 30,
    result: 25,
    success: 20,
  });
});

test('turn/start → thinking', () => {
  const state = apply(createSessionState(), 's1', 'turn/start', {}, 1, 100);
  assert.equal(workSnapshot(state).state, 'thinking');
  assert.equal(workSnapshot(state).sessionId, 's1');
  assert.equal(workSnapshot(state).ts, 100);
  assert.deepEqual(state.snap, workSnapshot(state));
});

test('tool/call → working；ask_user_question → waiting', () => {
  let state = createSessionState();
  state = apply(state, 's1', 'turn/start', {}, 1, 100);
  state = apply(state, 's1', 'tool/call', { name: 'read_file' }, 2, 200);
  assert.equal(workSnapshot(state).state, 'working');

  state = apply(state, 's1', 'tool/call', { name: 'ask_user_question' }, 3, 300);
  assert.equal(workSnapshot(state).state, 'waiting');
});

test('tool/result → result；approval/asked → waiting', () => {
  let state = createSessionState();
  state = apply(state, 's1', 'turn/start', {}, 1, 100);
  state = apply(state, 's1', 'tool/result', {}, 2, 200);
  assert.equal(workSnapshot(state).state, 'result');

  state = apply(state, 's1', 'approval/asked', { id: 'a' }, 3, 300);
  assert.equal(workSnapshot(state).state, 'waiting');
});

test('turn/end：completed/error/max-tokens/timeout/blocked/aborted', () => {
  const completed = apply(
    apply(createSessionState(), 's1', 'turn/start', {}, 1, 100),
    's1', 'turn/end', { reason: { kind: 'completed' } }, 2, 200,
  );
  assert.equal(workSnapshot(completed).state, 'success');

  for (const kind of ['error', 'max-tokens', 'timeout']) {
    const state = apply(
      apply(createSessionState(), 's1', 'turn/start', {}, 1, 100),
      's1', 'turn/end', { reason: { kind } }, 2, 200,
    );
    assert.equal(workSnapshot(state).state, 'error', kind);
  }

  const blocked = apply(
    apply(createSessionState(), 's1', 'turn/start', {}, 1, 100),
    's1', 'turn/end', { reason: { kind: 'blocked' } }, 2, 200,
  );
  assert.equal(workSnapshot(blocked).state, 'waiting');

  for (const kind of ['aborted', 'interrupted', 'forked', 'whatever']) {
    const state = apply(
      apply(createSessionState(), 's1', 'turn/start', {}, 1, 100),
      's1', 'turn/end', { reason: { kind } }, 2, 200,
    );
    assert.deepEqual(workSnapshot(state), EMPTY_SNAP, kind);
    assert.equal(state.sessions.s1, undefined, 'aborted 等收尾要删掉会话条目');
  }
});

test('展示快照按优先级选；清掉最高档后逐级回退', () => {
  let state = createSessionState();
  state = apply(state, 'success', 'turn/start', {}, 1);
  state = apply(state, 'success', 'turn/end', { reason: { kind: 'completed' } }, 2);
  state = apply(state, 'result', 'turn/start', {}, 3);
  state = apply(state, 'result', 'tool/result', {}, 4);
  state = apply(state, 'thinking', 'turn/start', {}, 5);
  state = apply(state, 'working', 'turn/start', {}, 6);
  state = apply(state, 'working', 'tool/call', { name: 'edit' }, 7);
  state = apply(state, 'error', 'turn/start', {}, 8);
  state = apply(state, 'error', 'turn/end', { reason: { kind: 'error' } }, 9);
  state = apply(state, 'waiting', 'turn/start', {}, 10);
  state = apply(state, 'waiting', 'approval/asked', {}, 11);

  assert.equal(workSnapshot(state).state, 'waiting');
  assert.equal(workSnapshot(state).sessionId, 'waiting');

  state = apply(state, 'waiting', 'turn/end', { reason: { kind: 'aborted' } }, 12);
  assert.equal(workSnapshot(state).state, 'error');
  assert.equal(workSnapshot(state).sessionId, 'error');

  state = apply(state, 'error', 'turn/end', { reason: { kind: 'aborted' } }, 13);
  assert.equal(workSnapshot(state).state, 'working');
  assert.equal(workSnapshot(state).sessionId, 'working');

  state = apply(state, 'working', 'turn/end', { reason: { kind: 'aborted' } }, 14);
  assert.equal(workSnapshot(state).state, 'thinking');

  state = apply(state, 'thinking', 'turn/end', { reason: { kind: 'aborted' } }, 15);
  assert.equal(workSnapshot(state).state, 'result');

  state = apply(state, 'result', 'turn/end', { reason: { kind: 'aborted' } }, 16);
  assert.equal(workSnapshot(state).state, 'success');

  state = apply(state, 'success', 'turn/end', { reason: { kind: 'aborted' } }, 17);
  assert.deepEqual(workSnapshot(state), EMPTY_SNAP);
});

test('同档位优先取 seq 更大的会话，state/task/sessionId 同源', () => {
  let state = createSessionState();
  state = apply(state, 'a', 'turn/start', {}, 1);
  state = apply(state, 'a', 'todo/write', { todos: [{ content: 'A 任务', status: 'pending' }] }, 2);
  state = apply(state, 'a', 'tool/call', { name: 'ask_user_question' }, 10);

  state = apply(state, 'b', 'turn/start', {}, 3);
  state = apply(state, 'b', 'todo/write', { todos: [{ content: 'B 任务', status: 'pending' }] }, 4);
  state = apply(state, 'b', 'approval/asked', {}, 20);

  let snap = workSnapshot(state);
  assert.equal(snap.state, 'waiting');
  assert.equal(snap.sessionId, 'b');
  assert.equal(snap.task, 'B 任务');
  assert.equal(snap.ts, 2000);

  state = apply(state, 'a', 'tool/call', { name: 'ask_user_question' }, 30);
  snap = workSnapshot(state);
  assert.equal(snap.sessionId, 'a');
  assert.equal(snap.task, 'A 任务');
  assert.equal(snap.ts, 3000);
  assert.deepEqual(state.snap, snap);
});

test('防刷屏：同档位且 seq 不更新时 state/task/ts 全不变', () => {
  let state = apply(createSessionState(), 's1', 'turn/start', {}, 1, 100);
  state = apply(state, 's1', 'todo/write', { todos: [{ content: '任务', status: 'pending' }] }, 2, 200);
  state = apply(state, 's1', 'tool/call', { name: 'edit' }, 5, 500);
  const before = workSnapshot(state);
  assert.equal(before.ts, 500);
  assert.equal(before.task, '任务');

  const replay = apply(state, 's1', 'tool/call', { name: 'other' }, 5, 900);
  assert.equal(replay, state, '同一事件序号重放直接返回原对象');
  assert.deepEqual(workSnapshot(replay), before);

  const older = apply(state, 's1', 'tool/call', { name: 'older' }, 4, 950);
  assert.equal(older, state, '更旧的 seq 也不能改状态');

  const newer = apply(state, 's1', 'tool/call', { name: 'newer' }, 6, 1000);
  assert.equal(workSnapshot(newer).state, 'working');
  assert.equal(workSnapshot(newer).ts, 1000);
});

test('todo/write 的 task 更新不能被同档位防刷屏吞掉', () => {
  let state = apply(createSessionState(), 's1', 'turn/start', {}, 1, 100);
  state = apply(state, 's1', 'tool/call', { name: 'edit' }, 5, 500);
  assert.equal(workSnapshot(state).state, 'working');

  state = apply(state, 's1', 'todo/write', {
    todos: [{ content: '任务 A', status: 'pending' }],
  }, 5, 550);
  assert.equal(workSnapshot(state).state, 'working');
  assert.equal(workSnapshot(state).task, '任务 A', 'seq 没前进但 task 变了，必须写');

  const replay = apply(state, 's1', 'todo/write', {
    todos: [{ content: '任务 A', status: 'pending' }],
  }, 5, 600);
  assert.equal(replay, state, 'state 与 task 都没变且 seq 不前进，才原对象返回');

  const newer = apply(replay, 's1', 'todo/write', {
    todos: [{ content: '任务 B', status: 'pending' }],
  }, 6, 700);
  assert.equal(workSnapshot(newer).task, '任务 B');
  assert.equal(workSnapshot(newer).ts, 700);
});

test('aborted 删除会话条目，后续 todo/write 不会把它重建出来', () => {
  let state = apply(createSessionState(), 's1', 'turn/start', {}, 1, 100);
  state = apply(state, 's1', 'tool/call', { name: 'edit' }, 2, 200);
  assert.equal(workSnapshot(state).state, 'working');

  state = apply(state, 's1', 'turn/end', { reason: { kind: 'aborted' } }, 3, 300);
  assert.equal(state.sessions.s1, undefined);
  assert.deepEqual(workSnapshot(state), EMPTY_SNAP);

  const ignored = apply(state, 's1', 'todo/write', {
    todos: [{ content: '不该复活', status: 'pending' }],
  }, 4, 400);
  assert.equal(ignored, state);
  assert.equal(ignored.sessions.s1, undefined);
  assert.deepEqual(workSnapshot(ignored), EMPTY_SNAP);
});

test('todo/write：最后一个 in_progress 优先，否则第一个 pending', () => {
  let state = apply(createSessionState(), 's1', 'turn/start', {}, 1);
  state = apply(state, 's1', 'todo/write', {
    todos: [
      { content: 'pending-1', status: 'pending' },
      { content: 'progress-1', status: 'in_progress' },
      { content: 'progress-2', status: 'in_progress' },
      { content: 'pending-2', status: 'pending' },
    ],
  }, 2);
  assert.equal(workSnapshot(state).task, 'progress-2');

  state = apply(state, 's1', 'todo/write', {
    todos: [
      { content: 'pending-1', status: 'pending' },
      { content: 'done', status: 'completed' },
      { content: 'pending-2', status: 'pending' },
    ],
  }, 3);
  assert.equal(workSnapshot(state).task, 'pending-1');

  state = apply(state, 's1', 'todo/write', {
    todos: [{ content: 'done', status: 'completed' }],
  }, 4);
  assert.equal(workSnapshot(state).task, null);
});

test('todo/write：无会话条目时忽略；turn/start 清 task', () => {
  const empty = createSessionState();
  const ignored = foldSession(empty, {
    sessionId: 'missing',
    event: event('todo/write', { todos: [{ content: 'x', status: 'pending' }] }),
    seq: 1,
  }, 100);
  assert.equal(ignored, empty);
  assert.deepEqual(ignored.sessions, {});

  let state = apply(createSessionState(), 's1', 'turn/start', {}, 1);
  state = apply(state, 's1', 'todo/write', { todos: [{ content: '任务', status: 'pending' }] }, 2);
  assert.equal(workSnapshot(state).task, '任务');
  state = apply(state, 's1', 'turn/start', {}, 3);
  assert.equal(workSnapshot(state).task, null);
});

test('todo 文案超过 40 个码点截断并加省略号（按码点，不按 UTF-16）', () => {
  const long = '🐷'.repeat(45);
  let state = apply(createSessionState(), 's1', 'turn/start', {}, 1);
  state = apply(state, 's1', 'todo/write', {
    todos: [{ content: long, status: 'in_progress' }],
  }, 2);
  const task = workSnapshot(state).task;
  assert.equal(Array.from(task).length, 41);
  assert.equal(task.endsWith('…'), true);
  assert.equal(Array.from(task).slice(0, 40).join(''), '🐷'.repeat(40));
  assert.equal(task.includes('🐷'.repeat(41)), false);
});

test('goal 轮：complete → success，blocked → error，无 closing → result', () => {
  const base = () => apply(createSessionState(), 's1', 'turn/start', {}, 1, 100);

  let complete = apply(base(), 's1', 'user/message', { source: { kind: 'goal' } }, 2, 200);
  complete = apply(complete, 's1', 'tool/call', {
    name: 'update_goal',
    arguments: JSON.stringify({ action: 'complete' }),
  }, 3, 300);
  assert.equal(complete.turn.goalRound, true);
  assert.equal(complete.turn.closing, 'complete');
  complete = apply(complete, 's1', 'turn/end', { reason: { kind: 'completed' } }, 4, 400);
  assert.equal(workSnapshot(complete).state, 'success');

  let blocked = apply(base(), 's1', 'user/message', { source: { kind: 'goal' } }, 2, 200);
  blocked = apply(blocked, 's1', 'tool/call', {
    name: 'update_goal',
    arguments: JSON.stringify({ action: 'blocked' }),
  }, 3, 300);
  blocked = apply(blocked, 's1', 'turn/end', { reason: { kind: 'completed' } }, 4, 400);
  assert.equal(workSnapshot(blocked).state, 'error');

  let result = apply(base(), 's1', 'user/message', { source: { kind: 'goal' } }, 2, 200);
  result = apply(result, 's1', 'tool/call', { name: 'read_file' }, 3, 300);
  result = apply(result, 's1', 'turn/end', { reason: { kind: 'completed' } }, 4, 400);
  assert.equal(workSnapshot(result).state, 'result');
});

test('goal 轮：非 goal 的 completed 仍是 success；update_goal 支持对象参数', () => {
  let state = apply(createSessionState(), 's1', 'turn/start', {}, 1, 100);
  state = apply(state, 's1', 'tool/call', {
    name: 'update_goal',
    arguments: { action: 'complete' },
  }, 2, 200);
  state = apply(state, 's1', 'turn/end', { reason: { kind: 'completed' } }, 3, 300);
  assert.equal(workSnapshot(state).state, 'success', '非 goal 轮按第一条规则走 success');
});

test('goal 标志按会话独立，不会把另一个会话的 completed 变成 result', () => {
  let state = createSessionState();
  state = apply(state, 'goal', 'turn/start', {}, 1);
  state = apply(state, 'goal', 'user/message', { source: { kind: 'goal' } }, 2);
  state = apply(state, 'goal', 'tool/result', {}, 3);

  state = apply(state, 'plain', 'turn/start', {}, 4);
  state = apply(state, 'plain', 'turn/end', { reason: { kind: 'completed' } }, 5);
  assert.equal(state.sessions.plain.state, 'success');

  state = apply(state, 'goal', 'turn/end', { reason: { kind: 'completed' } }, 6);
  assert.equal(state.sessions.goal.state, 'result');
});

test('未知事件、缺 sessionId、缺 event 都原样返回', () => {
  const state = createSessionState();
  assert.equal(foldSession(state, { sessionId: 's', event: event('nope'), seq: 1 }, 1), state);
  assert.equal(foldSession(state, { sessionId: '', event: event('turn/start'), seq: 1 }, 1), state);
  assert.equal(foldSession(state, { sessionId: 's', event: null, seq: 1 }, 1), state);
  assert.equal(foldSession(state, null, 1), state);
});

test('foldSession 不改入参；每次新状态与原状态隔离', () => {
  const before = createSessionState();
  const after = apply(before, 's1', 'turn/start', {}, 1, 100);
  assert.deepEqual(before, createSessionState());
  assert.notEqual(after, before);
  assert.notEqual(after.sessions, before.sessions);
  assert.notEqual(after.snap, before.snap);

  after.sessions.s1.task = 'mutated';
  assert.equal(before.sessions.s1, undefined);
});

test('snap.ts 跟随事件时间；workSnapshot 始终与 state.snap 一致', () => {
  let state = apply(createSessionState(), 's1', 'turn/start', {}, 1, 111);
  assert.equal(state.snap.ts, 111);
  state = apply(state, 's1', 'tool/call', { name: 'a' }, 2, 222);
  assert.equal(state.snap.ts, 222);
  assert.deepEqual(workSnapshot(state), state.snap);
});
