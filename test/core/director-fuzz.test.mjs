/**
 * 编排器 core 的随机模糊测试（seeded，可复现）。
 *
 * 目的：单测只覆盖"想得到"的路径；这里用几千步随机操作（请求/推进/观察/强制状态/回执/超时/终止）
 * 去撞不变量。任何一条破了都说明状态机有洞——比手写用例更接近真实使用里的乱序。
 *
 * 失败时会打印 seed，可以用 `DSH_DIRECTOR_SEED=xxxx node --test ...` 复现。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  createShow, request, tick, observe, setForced, stop, snapshot,
  notePlayback, onEnded, onTimeout, effectiveMs, dueAt,
  KIND_PRIORITY, LEAD_MS, MIN_SWITCH_GAP_MS,
} from '../../core/director.js';
import { CLIP_MS, hasClip } from '../../core/clip-catalog.js';

const CLIPS = Object.keys(CLIP_MS);
const KINDS = ['user-touch', 'feed', 'guard', 'work', 'forced-mood', 'ambient'];

/** mulberry32：小而稳的种子随机数 */
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = (rnd, arr) => arr[Math.floor(rnd() * arr.length) % arr.length];

function makeClips(rnd, n) {
  const out = [];
  for (let i = 0; i < n; i += 1) {
    const name = pick(rnd, CLIPS);
    if (!out.some((c) => c.name === name)) out.push({ name });
  }
  return out.length ? out : [{ name: pick(rnd, CLIPS) }];
}

function checkInvariants(show, step, ops) {
  const where = `step=${step} ops=${JSON.stringify(ops.slice(-6))}`;
  assert.ok(Array.isArray(show.log), where);
  assert.ok(show.mode === 'idle' || show.mode === 'playing' || show.mode === 'yielding', 'mode 非法：' + show.mode + ' ' + where);

  const l = show.lease;
  if (!l) {
    assert.notEqual(show.mode, 'playing', '没有租约却在 playing ' + where);
  } else {
    assert.ok(l.kind in KIND_PRIORITY, '租约 kind 非法：' + l.kind + ' ' + where);
    assert.ok(l.clips.length >= 1, '租约没有片段 ' + where);
    assert.ok(l.idx >= 0 && l.idx < l.clips.length, 'idx 越界：' + l.idx + '/' + l.clips.length + ' ' + where);
    assert.equal(l.clip, l.clips[l.idx].name, 'clip 与 clips[idx] 不一致 ' + where);
    for (const c of l.clips) {
      assert.ok(hasClip(c.name), '未知片段进了租约：' + c.name + ' ' + where);
      assert.ok(Number(c.ms) > 0, '片段时长非正：' + JSON.stringify(c) + ' ' + where);
    }
    assert.ok(Number(l.endsAt) >= Number(l.startedAt), 'endsAt < startedAt ' + where);
    assert.equal(show.mode, 'playing', '有租约却不在 playing ' + where);
    // 切换点必须落在"片尾前 LEAD"附近（学到的时长也在这个范围内）
    const due = dueAt(l);
    assert.ok(due <= l.endsAt, 'dueAt 超过 endsAt ' + where);
    assert.ok(due >= l.startedAt, 'dueAt 早于 startedAt ' + where);
  }

  // 学到的时长必须夹在素材实测 ±25% 内
  for (const [name, ms] of Object.entries(show.durations || {})) {
    const base = CLIP_MS[name];
    assert.ok(Number.isFinite(base), '校准了未知片段：' + name + ' ' + where);
    assert.ok(Number(ms) >= base * 0.75 - 1 && Number(ms) <= base * 1.25 + 1,
      `学到的时长越界：${name}=${ms}（素材 ${base}）` + ' ' + where);
    assert.equal(effectiveMs(show, { name, ms: base }), Math.round(ms), 'effectiveMs 与 durations 不一致 ' + where);
  }
  assert.ok(Number(show.stalls || 0) >= 0, 'stalls 非法 ' + where);
  for (const e of show.log) {
    assert.ok(Number(e.at) <= show.now, '日志时间戳超前于 now ' + where);
  }
}

test('模糊测试：随机 4000 步操作，状态机不变量始终成立', () => {
  const seed = Number(process.env.DSH_DIRECTOR_SEED || 20261203) >>> 0;
  const rnd = rng(seed);
  let show = createShow({ now: 0 });
  let now = 0;
  const ops = [];
  const live = new Map();          // playbackId → clip
  let pbSeq = 0;
  let lastPlayAt = new Map();      // clip → at（同片段重投间隔不变量）

  for (let step = 1; step <= 4000; step += 1) {
    now += Math.floor(rnd() * 400);
    const r = rnd();
    let op = '';
    let res = null;

    if (r < 0.42) {
      const kind = pick(rnd, KINDS);
      const n = 1 + Math.floor(rnd() * 3);
      const loop = rnd() < 0.25;
      const interruptible = rnd() < 0.2 ? 'immediate' : 'at-end';
      const clips = makeClips(rnd, n);
      const token = rnd() < 0.7 ? `${kind}:${Math.floor(rnd() * 6)}` : '';
      res = request(show, { kind, clips, loop, loopFrom: loop ? Math.floor(rnd() * n) : 0, interruptible, token, endWith: rnd() < 0.5 ? 'idle' : null }, now);
      op = `request(${kind},${clips.map((c) => c.name).join('+')}${loop ? ',loop' : ''})`;
    } else if (r < 0.55) {
      res = tick(show, now);
      op = 'tick';
    } else if (r < 0.63) {
      res = observe(show, { working: rnd() < 0.5, clip: pick(rnd, CLIPS) }, now);
      op = 'observe';
    } else if (r < 0.69) {
      res = setForced(show, rnd() < 0.5 ? null : (rnd() < 0.5 ? 'faint' : 'full'), now);
      op = 'setForced';
    } else if (r < 0.78) {
      // 回执：拿到刚投出去的那段的 playbackId
      const lease = show.lease;
      if (lease && !lease.playbackId) {
        const id = 'pb' + (++pbSeq);
        res = notePlayback(show, { playbackId: id }, now);
        live.set(id, lease.clip);
        op = `notePlayback(${lease.clip})`;
      } else {
        res = { show, effects: [] };
        op = 'notePlayback(skip)';
      }
    } else if (r < 0.9) {
      // ended：优先当前段的 id，其次一个随机的旧 id（乱序回执）
      const ids = [...live.keys()];
      const cur = show.lease && show.lease.playbackId;
      const id = cur || (ids.length ? pick(rnd, ids) : '');
      res = onEnded(show, { playbackId: id }, now);
      op = `onEnded(${id || '-'})`;
    } else if (r < 0.95) {
      const ids = [...live.keys()];
      const id = ids.length ? pick(rnd, ids) : 'pb-x';
      res = onTimeout(show, { playbackId: id }, now);
      op = `onTimeout(${id})`;
    } else {
      res = stop(show, rnd() < 0.5 ? 'dispose' : 'test', now, rnd() < 0.5);
      op = 'stop';
    }

    show = res.show;
    ops.push(op);

    // 模拟真实运行时：tick 每 200ms 一拍，不会让租约"过期还挂着"。
    // 随机步进可能一次跨好几秒，所以这里把它补到"追平 now"为止（每拍推进一段）。
    for (let guard = 0; show.lease && now > show.lease.endsAt && guard < 8; guard += 1) {
      const t = tick(show, now);
      for (const e of t.effects) {
        assert.ok(['play', 'preempt', 'end', 'yield'].includes(e.type), 'tick 产出未知效果：' + JSON.stringify(e));
      }
      show = t.show;
    }

    // 效果合法性
    for (const e of res.effects || []) {
      assert.ok(['play', 'preempt', 'end', 'yield'].includes(e.type), '未知效果：' + JSON.stringify(e));
      if (e.type === 'play') {
        assert.ok(hasClip(e.clip), '投了未知片段：' + e.clip);
        const prev = lastPlayAt.get(e.clip);
        if (prev !== undefined) {
          assert.ok(e.at - prev >= MIN_SWITCH_GAP_MS - 1,
            `同一片段重投间隔过短：${e.clip} ${prev} → ${e.at}（${e.at - prev}ms < ${MIN_SWITCH_GAP_MS}） ops=${JSON.stringify(ops.slice(-8))}`);
        }
        lastPlayAt.set(e.clip, e.at);
      }
      if (e.type === 'end') assert.equal(show.lease, null, 'end 效果之后不该还有租约');
    }

    // 推进到"片尾之后"时，必须已经换段或收尾（否则时间线漏拍）
    if (show.lease) assert.ok(show.now <= show.lease.endsAt + 1, 'now 超过 endsAt 却没有推进：' + JSON.stringify(snapshot(show).lease));

    checkInvariants(show, step, ops);
  }
});
