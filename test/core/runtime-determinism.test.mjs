import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { ACTIONS, createLife, lifeDigest, reduce, tick } from '../../core/life.js';
import { deriveIntent, intentDigest } from '../../core/intent.js';
import { createFakeRenderer } from '../helpers/fake-renderer.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const BEATS = 100_000;

/** 8-line seeded PRNG used only to schedule test traffic. */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function assertIntent(intent) {
  assert.equal(ACTIONS.includes(intent.action), true, `非法 action: ${intent.action}`);
  for (const value of Object.values(intent)) {
    assert.notEqual(value, undefined, 'intent 含 undefined');
    if (typeof value === 'number') assert.equal(Number.isFinite(value), true, 'intent 含 NaN/Infinity');
  }
}

function runSimulation(seed, beats = BEATS) {
  const traffic = mulberry32(seed ^ 0x9e3779b9);
  const renderer = createFakeRenderer();
  const hash = createHash('sha256');
  const workCycle = ['working', 'thinking', 'result', 'waiting', 'success', 'error'];
  let workIndex = 0;
  let state = createLife({ now: 0, seed });
  let now = 0;
  let lastRev = 0;

  for (let beat = 0; beat < beats; beat += 1) {
    now += 50 + Math.floor(traffic() * 200);

    let injected = null;
    const roll = traffic();
    if (roll < 0.015) {
      injected = { type: 'user/click' };
    } else if (roll < 0.025) {
      injected = { type: 'user/feed' };
    } else if (roll < 0.13) {
      const workState = workCycle[workIndex % workCycle.length];
      workIndex += 1;
      injected = {
        type: 'work/snapshot',
        state: workState,
        task: `任务-${workIndex}`,
        sessionId: `s-${seed}`,
        ts: now,
      };
    } else if (roll < 0.22) {
      injected = { type: 'ambient/request' };
    } else if (roll < 0.225) {
      const kind = ACTIONS[1 + Math.floor(traffic() * (ACTIONS.length - 1))];
      injected = { type: 'force/action', kind, ms: 100 + Math.floor(traffic() * 3000) };
    } else if (roll < 0.235) {
      injected = { type: 'action/end' };
    }

    if (injected) state = reduce(state, injected, now);
    state = tick(state, now);

    assert.equal(Number.isInteger(state.rev), true);
    assert.ok(state.rev > lastRev, `rev 没有前进: ${state.rev} <= ${lastRev}`);
    assert.equal(Number.isFinite(state.t), true);
    assert.equal(Number.isFinite(state.screen.x), true);
    lastRev = state.rev;

    const intent = deriveIntent(state);
    assertIntent(intent);
    hash.update(intentDigest(intent));
    hash.update('\n');
    renderer.draw(intent);

    assert.equal(renderer.frames.length, beat + 1, '每拍必须只增加一帧');
  }

  assert.equal(renderer.frames.length, beats);
  return {
    life: lifeDigest(state),
    frames: hash.digest('hex'),
    count: renderer.frames.length,
  };
}

test('静态契约：核心源码不出现时钟、随机源、定时器、素材/网络字样', () => {
  const files = [
    'core/life.js',
    'core/intent.js',
    'core/behaviors.js',
    'core/session-fold.js',
  ];
  const forbidden = [
    { name: 'Date.now', re: /Date\.now/ },
    { name: 'Math.random', re: /Math\.random/ },
    { name: 'setTimeout', re: /setTimeout/ },
    { name: '.webm', re: /\.webm/i },
    { name: '/anim', re: /\/anim/ },
    { name: 'fetch(', re: /fetch\s*\(/ },
  ];

  for (const file of files) {
    const source = readFileSync(`${ROOT}${file}`, 'utf8');
    for (const item of forbidden) {
      assert.equal(item.re.test(source), false, `${file} 出现 ${item.name}`);
    }
  }
});

test('100,000 拍：单写者、rev 单调、intent 合法、同 seed 双跑完全一致', () => {
  const firstStart = performance.now();
  const first = runSimulation(20261203);
  const firstMs = performance.now() - firstStart;

  const secondStart = performance.now();
  const second = runSimulation(20261203);
  const secondMs = performance.now() - secondStart;

  assert.equal(first.count, BEATS);
  assert.equal(second.count, BEATS);
  assert.equal(first.life, second.life, 'lifeDigest 不一致');
  assert.equal(first.frames, second.frames, 'frames 哈希不一致');
  assert.equal(first.frames.length, 64, 'SHA-256 长度');

  console.log(`[w1] 100k beats: first=${firstMs.toFixed(1)}ms second=${secondMs.toFixed(1)}ms`);
});

test('work=working 时用户 click 在下一拍立即生效，不需要等 700ms', () => {
  let state = reduce(createLife({ now: 0, seed: 11 }), {
    type: 'work/snapshot',
    state: 'working',
    task: '正在工作',
    sessionId: 's1',
    ts: 0,
  }, 0);
  assert.equal(state.action.kind, 'work');

  const renderer = createFakeRenderer();
  state = reduce(state, { type: 'user/click' }, 1000);
  const immediate = deriveIntent(state);
  assert.equal(immediate.action, 'react');
  assert.equal(immediate.intensity, 1);

  renderer.draw(deriveIntent(tick(state, 1100)));
  assert.equal(renderer.frames.length, 1);
  assert.equal(renderer.frames[0].action, 'react');

  const sevenHundred = tick(state, 1700);
  assert.equal(deriveIntent(sevenHundred).action, 'react', '700ms 后仍然应该是 react');

  const blocked = reduce(state, { type: 'work/snapshot', state: 'waiting' }, 1200);
  assert.equal(blocked.action.kind, 'react', 'work 不能在同一用户窗口里压掉 click');
});
