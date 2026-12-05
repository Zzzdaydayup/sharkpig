#!/usr/bin/env node
/**
 * 时间线采样：在独立宿主（standalone，无需 DSH）里跑一段剧本，每 200ms 采一次
 * `/state` 与假宠物事件，用不变量检查「编排器到底有没有在掌控画面」。
 *
 * 为什么不用 /state 轮询 + 肉眼看：编排器的 bug 大多是**时序**问题（漏投、重复投、锁没放），
 * 只有把「时间 × 片段 × 租约」摊平成一条线才看得见。这条脚本是 docs/DIRECTOR.md 第 4 节
 * 验收指标的可执行版本，也是 pet-gate 的补充（pet-gate 跑回归，这里跑行为）。
 *
 * 用法：
 *   node scripts/director-timeline.mjs            # 跑默认剧本（约 20 秒）
 *   node scripts/director-timeline.mjs --quick    # 缩短等待（约 12 秒，适合本地反复跑）
 */

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHost } from '../standalone/create-host.mjs';
import { CLIP_MS } from '../core/clip-catalog.js';

const QUICK = process.argv.includes('--quick');
const T = (ms) => Math.round(ms * (QUICK ? 0.6 : 1));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const dataHome = mkdtempSync(join(tmpdir(), 'spg-timeline-'));
// 时间线采样必须显式走旧回退路径（新默认开启后旧导演会静音，采样会是空的）。
const host = await createHost({ port: 0, dataHome, runtime: 'off' });
const post = async (p, body) => (await fetch(host.url + p, {
  method: 'POST',
  headers: { 'content-type': 'application/json', 'x-dsh-games-dev': '1' },
  body: JSON.stringify(body ?? {}),
})).json();
const get = async (p) => (await fetch(host.url + p)).json();

const timeline = [];
const starts = [];        // 编排器日志里所有 'start'（片段, 时刻），比 200ms 采样密得多
let sampling = true;
const sampler = (async () => {
  while (sampling) {
    const s = await get('/sharkpig-games/state').catch(() => null);
    if (s) {
      timeline.push({
        at: Date.now(),
        phase: s.phase,
        mode: s.debug?.director?.mode ?? null,
        lease: s.debug?.director?.lease?.kind ?? null,
        clip: s.debug?.director?.lease?.clip ?? null,
        busy: s.debug?.moodAnim?.actionBusy?.forMs ?? 0,
        stalls: s.debug?.director?.stalls ?? 0,
        durations: s.debug?.director?.durations || {},
      });
      for (const e of (s.debug?.director?.log || [])) {
        if (e.op === 'start' && e.clip) {
          const key = e.at + '|' + e.clip;
          if (!starts.some((x) => x.key === key)) starts.push({ key, at: Number(e.at) || 0, clip: e.clip, endsAt: Number(e.endsAt) || 0 });
        }
      }
    }
    await sleep(200);
  }
})();

// 剧本：站岗 → 喂食（打断站岗）→ 点击（打断）→ 强制昏迷 → 停止 → 排空
// 注意：点击回应是 10.1s 的 user-touch 租约，优先级高于强制状态，所以要等它演完强制状态才进得来。
const waitLease = async (kind, timeoutMs) => {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const s = await get('/sharkpig-games/state').catch(() => null);
    if (s?.debug?.director?.lease?.kind === kind) return true;
    await sleep(200);
  }
  return false;
};

/** 等编排器把画面还回来（租约为空） */
const waitLeaseGone = async (timeoutMs) => {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const s = await get('/sharkpig-games/state').catch(() => null);
    if (!s?.debug?.director?.lease) return true;
    await sleep(200);
  }
  return false;
};

await post('/sharkpig-games/start', { focusSec: 600 });
await sleep(T(2500));
await post('/sharkpig-games/grant', { key: 'snack.corn', n: 3, satiety: 20, thirst: 20 });
await post('/sharkpig-games/feed', { key: 'snack.corn' });
await sleep(T(3000));
await post('/sharkpig-games/click');
await sleep(T(1500));
await post('/sharkpig-games/grant', { key: 'snack.corn', n: 2, satiety: 5, thirst: 5 });
await waitLease('forced-mood', T(16000));
await sleep(T(1200));
// 解除昏迷（喂饱）→ 走「退出」片 → 排空；/mood/stop 只是停动画，状态还在的话下一拍会重新进来
await post('/sharkpig-games/grant', { key: 'snack.corn', n: 1, satiety: 80, thirst: 80 });
await waitLeaseGone(T(14000));
await post('/sharkpig-games/abandon');
await waitLeaseGone(T(6000));   // 站岗是 1s tick 才停的，等它真的还回来
await sleep(400);

sampling = false;
await sampler;

const events = (await get('/dsh-pet-7340/_events')).events.filter((e) => e.kind === 'anim');
const pet = await get('/dsh-pet-7340/_now');
await host.close();
rmSync(dataHome, { recursive: true, force: true });

// ---------------------------------------------------------------- 不变量
const problems = [];
const clipOf = (e) => String(e.detail || '').replace(/^.*\//, '').replace(/\.webm.*/, '');

// ① 每一段被投出去的片子都必须在素材目录里（拼错名字/旧名字会在这里现形）
for (const e of events) {
  const name = clipOf(e);
  if (name && !(name in CLIP_MS)) problems.push(`投了目录里没有的片段：${name}`);
}

// ② 同一片段不允许在 500ms 内被重复投递（疯转/重复 cue 的典型症状）
const lastByName = new Map();
for (const e of events) {
  const name = clipOf(e);
  const at = Number(e.at) || 0;
  const prev = lastByName.get(name);
  if (prev !== undefined && at - prev < 500) problems.push(`「${name}」在 ${at - prev}ms 内被重复投递`);
  lastByName.set(name, at);
}

// ③ 时间线里必须真的出现过「喂食/点击/强制状态」的租约（否则剧本没生效，测试是假的）
const kinds = new Set(timeline.map((x) => x.lease).filter(Boolean));
for (const k of ['guard', 'feed', 'user-touch', 'forced-mood']) {
  if (!kinds.has(k)) problems.push(`时间线里没出现 ${k} 租约（剧本没生效？）`);
}

// ⑤ 没有「幽灵投递」：每一段投出去的片子，之前 600ms 内必须有一个声称在演它的租约
//    （有人绕过编排器直接 /anim，或者租约记的和实际投的不是同一段，都会在这里现形）
for (const e of events) {
  const name = clipOf(e);
  const at = Number(e.at) || 0;
  const hit = starts.some((x) => x.clip === name && x.at <= at + 800 && x.at >= at - 1500);
  if (!hit) problems.push(`幽灵投递：「${name}」在 ${at} 被投出，但时间线里没有对应的租约`);
}

// ⑥ 回执真的在流：stalls 必须为 0，且至少有一段被校准过（durations 非空）
const lastSnap = timeline[timeline.length - 1];
if (lastSnap && lastSnap.stalls !== 0) problems.push('不该累计 stall，实际=' + lastSnap.stalls);
if (lastSnap && Object.keys(lastSnap.durations || {}).length === 0) {
  problems.push('一段都没有被校准（durations 为空）：播放回执没有生效');
}

// ④ 收尾：回到 idle 后编排器不该还占着租约/锁
const tail = timeline.slice(-3);
if (tail.length && tail[tail.length - 1].lease) problems.push('收尾阶段编排器仍持有租约：' + JSON.stringify(tail));
if (pet.lockId) problems.push('收尾后宠物锁没释放：' + pet.lockId);

// ---------------------------------------------------------------- 报告
const fmt = (v) => (v === null || v === undefined || v === '' ? '-' : String(v));
console.log('[timeline] 采样点：' + timeline.length + '，动画事件：' + events.length);
for (const x of timeline) {
  console.log(`  ${new Date(x.at).toISOString().slice(11, 19)}  phase=${fmt(x.phase)}  lease=${fmt(x.lease)}  clip=${fmt(x.clip)}  busy=${x.busy}`);
}
console.log('\n[timeline] 事件序列：' + events.map((e) => clipOf(e)).join(' → '));

if (problems.length) {
  console.error('\n✗ 时间线不变量失败：');
  for (const p of problems) console.error('  · ' + p);
  process.exitCode = 1;
} else {
  console.log('\n✓ 时间线不变量全过（目录一致 / 无重复投递 / 四类租约都出现 / 无幽灵投递 / 无 stall / 回执已校准 / 收尾无锁）');
}

