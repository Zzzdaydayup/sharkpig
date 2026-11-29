#!/usr/bin/env node
/**
 * timeline.mjs —— 姿态/动画时间线采样器（纯 HTTP，不碰插件代码）
 *
 * 为什么需要它：历史修复里一半是"动画时序"类——
 *   躺 2 秒起来 2 秒、循环该重投没投、工作状态下硬躺、面板把猪按在站姿、
 *   外来片段顶掉躺姿、放桌上吃完呆站着……这些**都不是单点快照能看出来的**，
 *   要的是"谁在什么时刻投了什么片"。
 *
 * 做法：按固定间隔同时读两侧，只在"变化"时打一行：
 *   插件侧  GET /sharkpig-games/state        → debug.moodAnim + actionBusy
 *   宠物侧  GET /dsh-pet-7340/state          → 每只 pet 的 anim 叶子（url + playbackId）
 *
 * 用法：
 *   node scripts/timeline.mjs                  # 采 12 秒，200ms 一次
 *   node scripts/timeline.mjs --sec 30 --ms 100
 *   node scripts/timeline.mjs --json           # 机器可读（每行一个变化事件）
 *
 * 判读：
 *   ① 宠物片段变了但插件 lastClip 没变 → 有人绕过姿态引擎在投（dsh-pet 自己的随机动作）
 *   ② 插件 lastClip 变了但宠物片段没变 → 投了没生效（锁/404/被拒，看 lastPetError）
 *   ③ 10 秒内片段变化 > 6 次 → 闪切；同一片段 5 秒内重投 > 2 次 → 抖动
 *   ④ pose.blocked 一直挂着 → 被别人的锁挡住（番茄钟站岗期间属正常）
 */

const args = process.argv.slice(2);
const num = (name, dflt) => {
  const i = args.indexOf('--' + name);
  if (i < 0) return dflt;
  const v = Number(args[i + 1]);
  return Number.isFinite(v) && v > 0 ? v : dflt;
};
const BASE = (() => {
  const i = args.indexOf('--url');
  return i >= 0 ? args[i + 1] : 'http://127.0.0.1:3080';
})();
const SEC = num('sec', 12);
const MS = num('ms', 200);
const JSON_OUT = args.includes('--json');

const clipOf = (leaf) => {
  const d = (leaf && leaf.data) || {};
  if (d.url) {
    const file = decodeURIComponent(String(d.url).split('/').pop() || '');
    return file.split('.webm')[0];
  }
  return d.name || '';
};

const getJson = async (path) => {
  const r = await fetch(BASE + path, { signal: AbortSignal.timeout(4000) });
  if (!r.ok) throw new Error(path + ' → HTTP ' + r.status);
  return r.json();
};

const pickPets = (petState) => {
  const out = {};
  const pets = (petState && petState.pets) || {};
  for (const [id, leaf] of Object.entries(pets)) {
    out[id] = { clip: clipOf(leaf.anim), pb: ((leaf.anim || {}).data || {}).playbackId || '' };
  }
  return out;
};

const t0 = Date.now();
const rel = (at) => ((at - t0) / 1000).toFixed(1).padStart(5) + 's';

let prev = null;
const events = [];
let errors = 0;

const emit = (line, obj) => {
  events.push({ t: Date.now() - t0, ...obj });
  if (!JSON_OUT) console.log(line);
};

if (!JSON_OUT) {
  console.log(`采样 ${SEC}s / 每 ${MS}ms → ${BASE}`);
  console.log('时刻    插件: 相位 状态 片段 | actionBusy | blocked            宠物: 片段');
}

const loop = async () => {
  const at = Date.now();
  let s;
  let p;
  try {
    [s, p] = await Promise.all([getJson('/sharkpig-games/state'), getJson('/dsh-pet-7340/state')]);
  } catch (err) {
    errors += 1;
    if (errors === 1) emit('  ! 读取失败：' + err.message, { kind: 'error', msg: err.message });
    return;
  }
  const ma = (s.debug && s.debug.moodAnim) || {};
  const now = {
    phase: ma.phase || '',
    code: ma.code || '',
    clip: ma.lastClip || '',
    busy: (ma.actionBusy && ma.actionBusy.name) || '',
    blocked: ma.pose && ma.pose.blocked ? (ma.pose.blocked.by || '?') : '',
    petErr: s.debug && s.debug.lastPetError ? String(s.debug.lastPetError).slice(0, 40) : '',
    pets: pickPets(p),
  };

  if (!prev) {
    emit(rel(at) + '  ' + [now.phase, now.code, now.clip].join(' ') + ' | ' + (now.busy || '-') + ' | ' + (now.blocked || '-') + '   ' + JSON.stringify(Object.fromEntries(Object.entries(now.pets).map(([k, v]) => [k, v.clip]))), { kind: 'init', ...now });
  } else {
    const changed = ['phase', 'code', 'clip', 'busy', 'blocked', 'petErr'].filter((k) => now[k] !== prev[k]);
    const petChanged = Object.keys(now.pets).filter((k) => !prev.pets[k] || prev.pets[k].clip !== now.pets[k].clip || prev.pets[k].pb !== now.pets[k].pb);
    if (changed.length || petChanged.length) {
      const bits = changed.map((k) => k + '=' + (now[k] || '-'));
      const petBits = petChanged.map((k) => k + '→' + now.pets[k].clip + '#' + String(now.pets[k].pb).slice(-4));
      emit(rel(at) + '  ' + bits.join(' ') + '   ' + petBits.join(' '), { kind: 'change', changed, ...now });
      // 判读②：插件认领了新片段，但宠物实际没换 → 投递失败
      if (now.clip !== prev.clip && petChanged.length === 0) {
        emit(rel(at) + '     ⚠ 插件切到「' + now.clip + '」但宠物片段没变（投递失败？lastPetError=' + (now.petErr || '-') + '）', { kind: 'warn', why: 'claimed-but-not-on-pet' });
      }
      // 判读①：宠物自己换了片段，插件没认领 → 有人绕过姿态引擎
      if (now.clip === prev.clip && petChanged.length && !now.busy) {
        emit(rel(at) + '     ⚠ 宠物片段自己变了（插件未认领、无动作窗口）：可能 dsh-pet 随机动作', { kind: 'warn', why: 'unclaimed-pet-change' });
      }
    }
  }
  prev = now;
};

const started = Date.now();
while (Date.now() - started < SEC * 1000) {
  // eslint-disable-next-line no-await-in-loop
  await loop();
  // eslint-disable-next-line no-await-in-loop
  await new Promise((r) => setTimeout(r, MS));
}

if (JSON_OUT) {
  for (const e of events) console.log(JSON.stringify(e));
} else {
  const changes = events.filter((e) => e.kind === 'change');
  console.log('— 共 ' + changes.length + ' 次变化，' + errors + ' 次读取失败 —');
  const warn = events.filter((e) => e.kind === 'warn');
  if (warn.length) console.log('⚠ ' + warn.length + ' 条可疑（见上方）');
}
