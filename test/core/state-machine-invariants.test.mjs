/**
 * 2026-12-25 全量状态机审视：确定性随机序列不变量（纯 core，无 IO）。
 * 盯住：功能层最高优先级必须生效、feature-source action 必须有活跃记录、
 * work 活跃时不能被 mood(50) 睡掉或落 idle、tick 后不得残留过期动作/feature。
 * 用户报告过：工作 → 点击 → 做完昏倒 → 又工作；canReplace 在到期未 tick 窗口会越过 dnd；
 * walk/to 会越过活跃 click。这个 fuzz 在 500k 步探索下通过这些不变量。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTIONS, FEATURE_KINDS, FEATURE_PRIORITY, createLife, reduce, tick,
} from '../../core/life.js';

const SPEC = {
  focus: { action: 'work', priority: FEATURE_PRIORITY.guard, preempt: false },
  break: { action: 'sleep', priority: FEATURE_PRIORITY.guard, preempt: false },
  pause: { action: 'wait', priority: FEATURE_PRIORITY.guard, preempt: false },
  finish: { action: 'celebrate', priority: FEATURE_PRIORITY.userTouch, preempt: true },
  meal: { action: 'eat', priority: FEATURE_PRIORITY.userTouch, preempt: true },
  directMeal: { action: '进食-张嘴接食', priority: FEATURE_PRIORITY.userTouch, preempt: true },
  dnd: { action: 'sleep', priority: FEATURE_PRIORITY.userTouch, preempt: true },
  click: { action: 'react', priority: FEATURE_PRIORITY.userTouch, preempt: true },
  mood: { action: 'sleep', priority: FEATURE_PRIORITY.forcedMood, preempt: false },
  moodFull: { action: '状态-好饱-循环', priority: FEATURE_PRIORITY.forcedMood, preempt: false },
};
const WORK_ACTIVE = new Set(['thinking', 'working', 'result', 'waiting']);

function activeFeatures(s) {
  const out = [];
  for (const [kind, rec] of Object.entries(s.features || {})) {
    const sp = SPEC[kind];
    if (!sp || !rec) continue;
    if (rec.until > 0 && s.t >= rec.until) continue;
    out.push({ kind, rec, spec: sp });
  }
  return out;
}
function bestFeature(s) {
  let best = null;
  for (const it of activeFeatures(s)) {
    if (!best) { best = it; continue; }
    if (it.spec.priority > best.spec.priority) best = it;
    else if (it.spec.priority === best.spec.priority && it.spec.preempt && it.rec.at >= best.rec.at) best = it;
  }
  return best;
}
function checkInvariants(s, label) {
  assert.ok(ACTIONS.includes(s.action.kind), label + ': unknown action ' + s.action.kind);
  const af = activeFeatures(s);
  const bf = bestFeature(s);
  // 到期但还没 tick 的限时 feature 动作可暂时留到 tick 收尾（afterMeal 也靠 tick 接回味）；
  // 其它情况 feature-source 必须有活跃记录。
  const expiredAction = s.action.until > 0 && s.action.until <= s.t;
  if (s.action.source === 'feature' && !expiredAction) {
    const matched = af.some((it) => it.spec.action === s.action.kind
      && it.spec.priority === s.action.priority && it.rec.at === s.action.startedAt);
    assert.ok(matched, label + ': feature action has no active record ' + JSON.stringify(s.action));
  }
  if (bf) {
    assert.ok(bf.spec.priority <= s.action.priority,
      label + ': active ' + bf.kind + '(' + bf.spec.priority + ') skipped by ' + s.action.kind + '(' + s.action.priority + ')');
  }
  if (WORK_ACTIVE.has(s.work.state)) {
    assert.notEqual(s.action.kind, 'idle', label + ': work active but action idle');
    assert.ok(!(s.action.kind === 'sleep' && s.action.source === 'feature' && s.action.priority < 60),
      label + ': work active but mood sleep won');
  }
  if (label === 'tick') {
    for (const [kind, r] of Object.entries(s.features)) {
      assert.ok(!(r.until > 0 && s.t >= r.until), label + ': expired feature ' + kind + ' survived');
    }
    assert.ok(!(s.action.until > 0 && s.action.until <= s.t),
      label + ': expired action survived ' + s.action.kind + ' until=' + s.action.until + ' t=' + s.t);
  }
}

test('状态机全量不变量 fuzz：30,000 随机事件序列（含到期未 tick / 多 feature / work）', () => {
  let seed = 20261225;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const STATES = ['thinking', 'working', 'result', 'waiting', 'success', 'error', null];
  const EXTRA = ['scratch', 'pat', 'lookup', 'hop', 'stretch', 'walk', '移动-小跑', '转向-原地转一圈'];
  let s = createLife({ now: 0, seed: 42 });
  for (let step = 0; step < 30000; step += 1) {
    const r = rnd();
    let ev = null;
    if (r < 0.15) ev = { type: 'work/snapshot', state: pick(STATES), task: 't', sessionId: 's', ts: 0 };
    else if (r < 0.22) ev = { type: 'user/click' };
    else if (r < 0.29) ev = { type: 'user/feed', ...(rnd() < 0.5 ? { mode: 'direct' } : {}) };
    else if (r < 0.57) {
      const kind = pick(FEATURE_KINDS);
      ev = { type: 'feature/set', kind, restart: rnd() < 0.35 };
      if (['click', 'meal', 'directMeal', 'finish'].includes(kind) && rnd() < 0.2) {
        ev.ms = Math.floor(rnd() * 4000);
      }
    } else if (r < 0.65) ev = { type: 'feature/clear', kind: pick([...FEATURE_KINDS, '*', 'nope']) };
    else if (r < 0.74) ev = { type: 'ambient/request' };
    else if (r < 0.77) ev = { type: 'force/action', kind: pick(EXTRA), ms: 500 + Math.floor(rnd() * 2500) };
    else if (r < 0.79) ev = { type: 'action/end' };
    else if (r < 0.82) ev = { type: 'walk/to', x: rnd(), y: rnd(), ms: 500 + Math.floor(rnd() * 1500) };
    else if (r < 0.84) ev = { type: 'pose/set', pose: { x: rnd(), y: rnd(), flip: rnd() < 0.5 } };
    if (!ev) {
      s = tick(s, s.t + Math.floor(rnd() * 2500));
      checkInvariants(s, 'tick');
      continue;
    }
    s = reduce(s, ev, s.t + Math.floor(rnd() * 3));
    checkInvariants(s, ev.type);
    if (rnd() < 0.15) {
      s = tick(s, s.t + Math.floor(rnd() * 500));
      checkInvariants(s, 'tick');
    }
  }
});
