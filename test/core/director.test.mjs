import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  createShow, request, tick, observe, occupy, setForced, stop, snapshot,
  notePlayback, onEnded, onTimeout, effectiveMs,
  dueAt, canPreempt, priorityOf,
  KIND_PRIORITY, LEAD_MS, MIN_SWITCH_GAP_MS,
} from '../../core/director.js';
import { CLIP_MS } from '../../core/clip-catalog.js';

const IDLE = '待机';
const GUARD = '番茄钟-站岗';
const EAT = '进食-快吃';
const SHORT = '吃什么-舔嘴回味-短';
const TOUCH = '点击回应-挥手';

/** 跑一个请求，断言被接受 */
function accept(show, intent, now) {
  const r = request(show, intent, now);
  assert.equal(r.accepted, true, '应当被接受，实际 reason=' + r.reason);
  return r;
}
/** 跑一个请求，断言被拒绝 */
function reject(show, intent, now, reason) {
  const r = request(show, intent, now);
  assert.equal(r.accepted, false, '应当被拒绝');
  assert.equal(r.reason, reason);
  return r;
}
/** 从效果里取出所有 play */
const plays = (effects) => effects.filter((e) => e.type === 'play');

// ────────────────────────────── 基础：租约与拒绝

test('空闲时可以起一段演出：出一条 play，租约的结束时刻 = 实测片长', () => {
  const s0 = createShow({ now: 1000 });
  const r = accept(s0, { kind: 'ambient', clips: [{ name: IDLE }], token: 'a' }, 1000);
  const p = plays(r.effects);
  assert.equal(p.length, 1);
  assert.equal(p[0].clip, IDLE);
  assert.equal(r.show.lease.kind, 'ambient');
  assert.equal(r.show.lease.endsAt, 1000 + CLIP_MS[IDLE]);
  assert.equal(r.show.mode, 'playing');
});

test('未知片段直接拒绝（不许拿 10s 去猜）', () => {
  const s0 = createShow({ now: 0 });
  const r = reject(s0, { kind: 'ambient', clips: [{ name: '没这段' }] }, 0, 'unknown-clip');
  assert.deepEqual(r.effects, []);
});

test('非法 kind 拒绝：work/idle 不是我们能投的', () => {
  const s0 = createShow({ now: 0 });
  reject(s0, { kind: 'work', clips: [{ name: IDLE }] }, 0, 'bad-kind');
  reject(s0, { kind: 'idle', clips: [{ name: IDLE }] }, 0, 'bad-kind');
});

test('没有租约时，别的模块还在冷却里也拒绝（防抖）', () => {
  const s0 = createShow({ now: 0 });
  const a = accept(s0, { kind: 'ambient', clips: [{ name: SHORT }] }, 0);
  const b = stop(a.show, { kind: 'ambient' }, 50);           // 50ms 后终止
  reject(b.show, { kind: 'guard', clips: [{ name: GUARD }] }, 100, 'too-soon');
});

// ────────────────────────────── 优先级矩阵

test('同级不抢占（两条随机动作不该叠）', () => {
  const a = accept(createShow({ now: 0 }), { kind: 'ambient', clips: [{ name: IDLE }] }, 0);
  reject(a.show, { kind: 'ambient', clips: [{ name: SHORT }] }, 500, 'same-priority');
});

test('低优先级不许抢高优先级（busy）', () => {
  const a = accept(createShow({ now: 0 }), { kind: 'guard', clips: [{ name: GUARD }] }, 0);
  reject(a.show, { kind: 'ambient', clips: [{ name: SHORT }] }, 5000, 'busy');
});

test('用户手势可以即时打断任何演出（SPEC-A3：不许等它演完）', () => {
  const a = accept(createShow({ now: 0 }), { kind: 'feed', clips: [{ name: EAT }] }, 0);
  const b = accept(a.show, { kind: 'user-touch', clips: [{ name: TOUCH }], token: 'click' }, 800);
  assert.equal(plays(b.effects).length, 1);
  assert.equal(b.effects[0].type, 'preempt');
  assert.equal(b.effects[0].from, 'feed');
  assert.equal(b.show.lease.kind, 'user-touch');
});

test('非用户手势必须在合法切换点才能抢（片尾前 LEAD）', () => {
  // 用「站岗抢强制状态」当例子：站岗不是用户触发，所以只能等片尾前 LEAD。
  const a = accept(createShow({ now: 0 }), { kind: 'forced-mood', clips: [{ name: '状态-昏迷-循环' }], loop: true }, 0);
  const due = dueAt(a.show.lease);
  reject(a.show, { kind: 'guard', clips: [{ name: GUARD }] }, 1000, 'switch-point');
  const b = accept(a.show, { kind: 'guard', clips: [{ name: GUARD }] }, due);
  assert.equal(b.show.lease.kind, 'guard');
});

test('用户喂食可以立刻打断强制状态（哪怕正在播"进入"片，SPEC-A3/A7）', () => {
  const a = accept(createShow({ now: 0 }), {
    kind: 'forced-mood', token: 'mood:faint',
    clips: [{ name: '状态-昏迷-进入' }, { name: '状态-昏迷-循环' }], loop: true, loopFrom: 1,
  }, 0);
  const b = accept(a.show, { kind: 'feed', token: 'feed:1', clips: [{ name: EAT }] }, 500);
  assert.equal(b.show.lease.kind, 'feed');
  assert.deepEqual(b.effects.map((e) => e.type), ['preempt', 'play']);
});

test('interruptible=immediate 的租约可以被更高优先级随时接走', () => {
  const a = accept(createShow({ now: 0 }), { kind: 'ambient', clips: [{ name: IDLE }], interruptible: 'immediate' }, 0);
  const b = accept(a.show, { kind: 'guard', clips: [{ name: GUARD }] }, 1000);
  assert.equal(b.show.lease.kind, 'guard');
});

test('同 token 的重复请求幂等（站岗每拍确认自己在播）', () => {
  const a = accept(createShow({ now: 0 }), { kind: 'guard', clips: [{ name: GUARD }], token: 'g1' }, 0);
  reject(a.show, { kind: 'guard', clips: [{ name: GUARD }], token: 'g1' }, 3000, 'duplicate');
});

// ────────────────────────────── 序列推进 / 收尾 / 循环

test('多段序列在片尾前 LEAD_MS 推进，最后一段播完给出 end', () => {
  const walk = '移动-赶路';
  const a = accept(createShow({ now: 0 }), {
    kind: 'feed',
    token: 'f1',
    clips: [{ name: walk }, { name: EAT }],
  }, 0);
  assert.equal(plays(a.effects)[0].clip, walk);

  const switchAt = CLIP_MS[walk] - LEAD_MS;
  // 差 1ms 不切
  const before = tick(a.show, switchAt - 1);
  assert.equal(plays(before.effects).length, 0);
  // 到点切到第二段
  const b = tick(a.show, switchAt);
  assert.equal(plays(b.effects).length, 1);
  assert.equal(plays(b.effects)[0].clip, EAT);
  assert.equal(b.show.lease.idx, 1);

  // 第二段播完 → end（endWith 默认 idle）
  const done = tick(b.show, b.show.lease.endsAt);
  assert.equal(done.effects.at(-1).type, 'end');
  assert.equal(done.show.lease, null);
  assert.equal(done.show.mode, 'idle');
});

test('循环租约播完自动回到 loopFrom，且不给 end（站岗/强制状态循环）', () => {
  const enter = '状态-好饱-进入';
  const loop = '状态-好饱-循环';
  const a = accept(createShow({ now: 0 }), {
    kind: 'forced-mood', token: 'm1', clips: [{ name: enter }, { name: loop }], loop: true, loopFrom: 1,
  }, 0);
  const b = tick(a.show, CLIP_MS[enter] - LEAD_MS);
  assert.equal(plays(b.effects)[0].clip, loop);

  const c = tick(b.show, b.show.lease.endsAt);
  assert.equal(plays(c.effects).length, 1);
  assert.equal(plays(c.effects)[0].clip, loop);
  assert.equal(c.effects.some((e) => e.type === 'end'), false);
  assert.equal(c.show.lease.idx, 1);
});

test('tick 幂等：同一个 now 连调两次只出一帧', () => {
  const a = accept(createShow({ now: 0 }), { kind: 'ambient', clips: [{ name: IDLE }], loop: true }, 0);
  const t = CLIP_MS[IDLE] + 10;
  const once = tick(a.show, t);
  assert.equal(plays(once.effects).length, 1);
  const twice = tick(once.show, t);
  assert.equal(plays(twice.effects).length, 0, '同一时刻不能重复投帧');
});

// ────────────────────────────── 强制状态 / 外部占用 / 终止

test('强制状态期间随机动作被拒（SPEC-A1），用户手势仍然可以', () => {
  const f = setForced(createShow({ now: 0 }), 'faint', 0);
  reject(f.show, { kind: 'ambient', clips: [{ name: IDLE }] }, 1000, 'forced-state');
  accept(f.show, { kind: 'user-touch', clips: [{ name: TOUCH }] }, 1000);
  accept(f.show, { kind: 'forced-mood', clips: [{ name: '状态-昏迷-循环' }] }, 1000);
});

test('宠物本体在「工作状态」时让位：取消租约，但不掐用户手势/喂食', () => {
  const a = accept(createShow({ now: 0 }), { kind: 'forced-mood', clips: [{ name: '状态-昏迷-循环' }], loop: true }, 0);
  const b = observe(a.show, { working: true, clip: '工作状态-忙碌' }, 1000);
  assert.equal(b.effects[0].type, 'yield');
  assert.equal(b.show.lease, null);
  assert.equal(b.show.mode, 'yielding');

  // 用户手势不被工作状态掐掉
  const c = accept(createShow({ now: 0 }), { kind: 'user-touch', clips: [{ name: TOUCH }] }, 0);
  const d = observe(c.show, { working: true, clip: '工作状态-忙碌' }, 500);
  assert.equal(d.show.lease.kind, 'user-touch');
  assert.deepEqual(d.effects, []);
});

test('stop 只结束匹配的租约（防误杀别人的画面）', () => {
  const a = accept(createShow({ now: 0 }), { kind: 'feed', clips: [{ name: EAT }], token: 'f1' }, 0);
  assert.equal(stop(a.show, { kind: 'guard' }, 100).stopped, false);
  assert.equal(stop(a.show, { token: 'other' }, 100).stopped, false);
  const s = stop(a.show, { kind: 'feed' }, 100);
  assert.equal(s.stopped, true);
  assert.equal(s.effects[0].type, 'end');
  assert.equal(s.show.lease, null);
});

test('canPreempt / dueAt 的边界', () => {
  const a = accept(createShow({ now: 0 }), { kind: 'guard', clips: [{ name: GUARD }] }, 0);
  const lease = a.show.lease;
  // 非用户触发（站岗/环境演出）要等片尾前 LEAD
  assert.equal(canPreempt(lease, 'ambient', CLIP_MS[GUARD] - LEAD_MS - 1), false);
  assert.equal(canPreempt(lease, 'ambient', CLIP_MS[GUARD] - LEAD_MS), true);
  // 用户触发（点/喂）随时可以
  assert.equal(canPreempt(lease, 'user-touch', 0), true);
  assert.equal(canPreempt(lease, 'feed', 0), true);
  assert.equal(priorityOf('user-touch') < priorityOf('feed'), true);
  assert.equal(KIND_PRIORITY['user-touch'], 1);
});

test('snapshot 只读、不泄漏内部结构（给 /state.debug）', () => {
  const a = accept(createShow({ now: 0 }), { kind: 'feed', clips: [{ name: EAT }], token: 'f1' }, 0);
  const snap = snapshot(a.show);
  assert.equal(snap.lease.kind, 'feed');
  assert.equal(snap.lease.of, 1);
  assert.equal(snap.lease.clip, EAT);
  assert.equal(Array.isArray(snap.log), true);
  assert.equal(snap.lastPlayAt, 0);
});

// ────────────────────────────── 不变量：随机事件序列

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test('随机事件序列下不变量恒成立（2000 步）', () => {
  const rand = mulberry32(20261202);
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const kinds = ['user-touch', 'feed', 'guard', 'forced-mood', 'ambient'];
  const clips = [IDLE, GUARD, EAT, SHORT, TOUCH, '状态-好饱-进入', '状态-好饱-循环'];

  let show = createShow({ now: 0 });
  let now = 0;
  const allPlays = [];
  let prevLastPlay = -Infinity;

  for (let step = 0; step < 2000; step++) {
    now += Math.floor(rand() * 700);
    const roll = rand();
    let effects = [];

    if (roll < 0.45) {
      const kind = pick(kinds);
      const n = 1 + Math.floor(rand() * 2);
      const seq = Array.from({ length: n }, () => ({ name: pick(clips) }));
      const r = request(show, { kind, token: 't' + step, clips: seq, loop: rand() < 0.25 }, now);
      show = r.show;
      effects = r.effects;
    } else if (roll < 0.75) {
      const r = tick(show, now);
      show = r.show;
      effects = r.effects;
    } else if (roll < 0.88) {
      const r = observe(show, { working: rand() < 0.5, clip: '工作状态-忙碌' }, now);
      show = r.show;
      effects = r.effects;
    } else if (roll < 0.95) {
      const r = stop(show, { kind: pick(kinds) }, now);
      show = r.show;
      effects = r.effects;
    } else {
      const r = setForced(show, rand() < 0.5 ? 'faint' : null, now);
      show = r.show;
      effects = r.effects;
    }

    // 不变量 1：有租约时，租约内部必须自洽
    if (show.lease) {
      const l = show.lease;
      assert.ok(l.idx >= 0 && l.idx < l.clips.length, 'idx 越界');
      assert.equal(l.clip, l.clips[l.idx].name, 'clip 与 idx 不一致');
      assert.ok(l.endsAt >= l.startedAt, 'endsAt 早于 startedAt');
      assert.ok(l.clips.every((c) => c.ms > 0), '片段时长必须为正');
    }
    // 不变量 2：play 效果一定对应一个活着的租约
    for (const e of effects) {
      if (e.type === 'play') {
        assert.ok(show.lease, '没有租约却投帧了');
        assert.equal(e.kind, show.lease.kind);
        allPlays.push(e);
      }
    }
    // 不变量 3：lastPlayAt 单调不减
    assert.ok(show.lastPlayAt >= prevLastPlay, 'lastPlayAt 回退');
    prevLastPlay = show.lastPlayAt;
    // 不变量 4：流水不超上限
    assert.ok(show.log.length <= 40, '流水超上限');
  }

  // 不变量 5：同一段演出内部的连续投帧至少隔 MIN_SWITCH_GAP_MS
  // （用户手势/喂食允许即时打断，不受防抖限制，所以只在同 kind + 同 token 内断言）
  for (let i = 1; i < allPlays.length; i++) {
    const a = allPlays[i - 1];
    const b = allPlays[i];
    assert.ok(b.at >= a.at, '投帧时间必须单调');
    if (a.kind === b.kind && a.token && a.token === b.token) {
      assert.ok(b.at - a.at >= MIN_SWITCH_GAP_MS, `同一段演出投帧过近：${a.at} → ${b.at}`);
    }
  }
  assert.ok(allPlays.length > 100, '随机序列应当产生足够多的投帧，实际 ' + allPlays.length);
});

// ────────────────────────────── 外部占地（用户动作窗口）

test('用户动作窗口占用期间：低优先级被拒（occupied），用户手势仍可投，过期自动解除', () => {
  const s0 = createShow({ now: 0 });
  const o = occupy(s0, { kind: 'user-touch', until: 5000 }, 0);
  reject(o.show, { kind: 'forced-mood', clips: [{ name: '状态-昏迷-循环' }] }, 1000, 'occupied');
  accept(o.show, { kind: 'user-touch', clips: [{ name: TOUCH }] }, 1000);

  // 窗口过期：占地清掉，强制状态可以进来
  const later = occupy(o.show, { kind: 'user-touch', until: 5000 }, 5000);
  assert.equal(later.show.blockedUntil, null);
  accept(later.show, { kind: 'forced-mood', clips: [{ name: '状态-昏迷-循环' }] }, 5000);
});

test('占用期间已经在播的租约会被让出（yield），不是"等它自己演完"', () => {
  const a = accept(createShow({ now: 0 }), { kind: 'forced-mood', clips: [{ name: '状态-昏迷-循环' }], loop: true }, 0);
  const o = occupy(a.show, { kind: 'user-touch', until: 4000 }, 1200);
  assert.equal(o.effects[0].type, 'yield');
  assert.equal(o.show.lease, null);
});
test('用户连点/连喂：同类演出替换尾巴（不是并发两段，也不是 same-priority 拒绝）', () => {
  const a = accept(createShow({ now: 0 }), { kind: 'feed', token: 'f1', clips: [{ name: EAT }] }, 0);
  const b = request(a.show, { kind: 'feed', token: 'f2', clips: [{ name: EAT }] }, 500);
  assert.equal(b.accepted, true);
  assert.equal(b.show.lease.token, 'f2');
  assert.deepEqual(b.effects.map((e) => e.type), ['play']);
});
// ────────────────────────────── 播放回执：自校准 + 事件推进

const A = '移动-赶路';   // 8292ms
const B = '进食-快吃';   // 8334ms

test('播放回执校准片长：用「实际演了多久」的 EWMA，且只在 ±25% 内采信', () => {
  const s = createShow({ now: 0 });
  const r = request(s, { kind: 'feed', token: 'f1', clips: [{ name: A }, { name: B }] }, 0);
  const lp = notePlayback(r.show, { playbackId: 'pb-1' }, 0);
  const done = onEnded(lp.show, { playbackId: 'pb-1' }, 5000);   // 实际 5s（素材 8.3s，超出下界）
  assert.equal(done.actualMs, 5000);
  // 8.292s 的下界 75% = 6219ms；所以样本被夹到 6219，而不是 5000
  assert.equal(done.show.durations[A], 6219);
  assert.equal(effectiveMs(done.show, { name: A, ms: 8292 }), 6219);
});

test('结束事件推进下一段：片段真演完就立刻换，而不是等时长兜底', () => {
  const s = createShow({ now: 0 });
  const r = request(s, { kind: 'feed', token: 'f1', clips: [{ name: A }, { name: B }] }, 0);
  const lp = notePlayback(r.show, { playbackId: 'pb-1' }, 0);
  const done = onEnded(lp.show, { playbackId: 'pb-1' }, 8100);
  assert.equal(done.effects.length, 1);
  assert.equal(done.effects[0].type, 'play');
  assert.equal(done.effects[0].clip, B);
  assert.equal(done.show.lease.clip, B);
});

test('迟到的旧回执只校准、不推进（预测已经提前换过段了）', () => {
  const s = createShow({ now: 0 });
  const r = request(s, { kind: 'feed', token: 'f1', clips: [{ name: A }, { name: B }] }, 0);
  const lp = notePlayback(r.show, { playbackId: 'pb-1' }, 0);
  // 预测提前换段（dueAt = 8292-300）
  const advanced = tick(lp.show, 7992);
  assert.equal(advanced.show.lease.clip, B);
  const late = onEnded(advanced.show, { playbackId: 'pb-1' }, 8300);
  assert.deepEqual(late.effects, [], '旧回执不该把已经播到 B 的演出再推一次');
  assert.ok(late.show.durations[A] > 0, '但时长仍然要校准');
});

test('最后一段的结束回执 = 收尾（不再空等 endsAt）', () => {
  const s = createShow({ now: 0 });
  const r = request(s, { kind: 'feed', token: 'f1', clips: [{ name: A }] }, 0);
  const lp = notePlayback(r.show, { playbackId: 'pb-1' }, 0);
  const done = onEnded(lp.show, { playbackId: 'pb-1' }, 8200);
  assert.equal(done.effects.at(-1).type, 'end');
  assert.equal(done.show.lease, null);
});

test('回执超时：记一次 stall，不打断时间线（tick 仍按学到的时长兜底）', () => {
  const s = createShow({ now: 0 });
  const r = request(s, { kind: 'guard', token: 'g1', clips: [{ name: A }], loop: true }, 0);
  const lp = notePlayback(r.show, { playbackId: 'pb-1' }, 0);
  const t = onTimeout(lp.show, { playbackId: 'pb-1' }, 12000);
  assert.equal(t.show.stalls, 1);
  assert.deepEqual(t.effects, []);
  assert.equal(t.show.lease.clip, A);
});

test('学到的时长会真正用于下一次排期（effectiveMs 夹在 ±25%）', () => {
  const s = createShow({ now: 0 });
  const r = request(s, { kind: 'ambient', clips: [{ name: A }] }, 0);
  const lp = notePlayback(r.show, { playbackId: 'p' }, 0);
  const done = onEnded(lp.show, { playbackId: 'p' }, 8200);
  assert.equal(done.show.lease, null);
  const again = request(done.show, { kind: 'ambient', clips: [{ name: A }] }, 9000);
  const endsAt = again.show.lease.endsAt;
  assert.equal(endsAt - 9000, done.show.durations[A], '新的 endsAt 应当等于学到的时长');
});