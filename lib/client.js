var SPG_BUILD = "95acf29f316c51d14e93ca8180225f10213be51a38f81c2b0cb0ee6dd863c6c8";

;(function () {
/**
 * core/fight.js —— 「打鲨猪」的纯规则层
 *
 * 契约：
 *   · 零 IO、零 DOM、零定时器；输入相同 → 输出相同（随机只从参数传入）。
 *   · 客户端（lib/client/parts/83-fight.js）负责表现/输入；
 *     这个文件负责“一局是什么、重开清什么、分数怎么算、Boss 怎么选招”。
 *   · 浏览器构建脚本会把这个文件转成 classic script（globalThis.SPG_FIGHT），
 *     所以这里不要 import 任何东西，也不要使用 export default / export { ... }；
 *     只用行首 `export function|const`，构建脚本能把它们摘出来。
 *
 * 为什么一局的状态也放在 core：
 *   2026-12-14 的样片里，重开没有清掉 mole / bouncing / 倒计时，旧地鼠会留在新一局。
 *   把“完整的一局初值”变成纯函数，引擎每局只调用 resetFightState，
 *   就不会再出现“新加一个字段忘了清”的漏项（测试逐项断言）。
 */

const FIGHT_VERSION = 'fight-2';

/** Boss 状态 → 图集动作名。图集里的动作都是普通帧序列，由 84-runtime 播放。 */
const FIGHT_ACTIONS = Object.freeze({
  idle: 'idle',
  walk: 'fight-walk',
  block: 'fight-block',
  hurt: 'fight-hurt',
  attack: 'fight-attack',
  windup: 'fight-windup',
  stagger: 'fight-stagger',
  shell: 'fight-shell',
  tumble: 'fight-tumble',
  getup: 'fight-getup',
  peek: 'fight-peek',
  sigh: '工作状态-摇头叹气',
  smug: '工作状态-挺胸得意',
  air: '悬空',
  ko: '状态-昏迷-循环',
});

/**
 * 一局的配置。经验值（kicks/target/potGoal）是规则数据，不是表现层状态。
 * 乐恩脚 BOSS 版 =「金锅大满贯」：不拼踢击次数，而是把猪踢进金锅 3 次上菜；
 * 每进一锅 Boss 更急（投食变多/更快），3 心归零判负；纯揍版仍是 3 次踢击落地获胜。
 */
const FIGHT_CONFIG = Object.freeze({
  fist: {
    pure: Object.freeze({
      mode: 'fist', variant: 'pure', ai: false, threat: false,
      target: 2000, scoreMul: 1, hearts: 0, kickMax: 0, waves: false,
      label: '纯揍版',
    }),
    boss: Object.freeze({
      mode: 'fist', variant: 'boss', ai: true, threat: true,
      target: 3800, scoreMul: 1.4, hearts: 3, kickMax: 0, waves: true,
      label: 'BOSS版',
    }),
  },
  kick: {
    pure: Object.freeze({
      mode: 'kick', variant: 'pure', ai: false, threat: false,
      target: 0, scoreMul: 1, hearts: 0, kickMax: 3, potGoal: 0, waves: false,
      label: '纯揍版',
    }),
    boss: Object.freeze({
      mode: 'kick', variant: 'boss', ai: true, threat: true,
      target: 0, scoreMul: 1.4, hearts: 3, kickMax: 0, potGoal: 3, waves: false,
      label: 'BOSS版',
    }),
  },
});

/**
 * 评级门槛。纯揍版没有格挡/打断分，胜局得分就是「伤害 + 100 通关奖励」：
 *   最低 2100（B），普通连点约 2100–2130（B），
 *   用蓄力重拳收尾把伤害打过 2050 → A（2150+）、打过 2150 → S（2250+）。
 * 这样纯揍版不是“赢了永远 C”，也不是“赢了永远 S”，而是靠最后一击的过伤拿高评级。
 */
const FIGHT_RANKS = Object.freeze({
  fist: Object.freeze({
    pure: Object.freeze({ S: 2250, A: 2150, B: 2000 }),
    boss: Object.freeze({ S: 6500, A: 4500, B: 2500 }),
  }),
  kick: Object.freeze({
    pure: Object.freeze({ S: 1200, A: 850, B: 450 }),
    // 金锅大满贯：进锅 + 踢技 + 一杆上菜/干净利落/完美/追踢/弹反累计，再乘 1.4。
    // 三锅都“一杆+干净”且带一点飞行/完美/追踢才上 S；中途踢空或沾墙通常落在 A/B。
    boss: Object.freeze({ S: 7000, A: 5200, B: 2900 }),
  }),
});

const FIGHT_SCORE = Object.freeze({
  parry: 30,
  perfectParry: 0,
  interrupt: 60,
  waveClear: 100,
  kickBase: 40,
  kickPerfect: 80,
  chaseKick: 90,
  wall: 120,
  airPerSecond: 26,
  // 金锅大满贯（只用于乐恩脚 BOSS 版；进锅那一刻结算本次踢技 + 以下奖励）
  pot: 500,
  potFirstTry: 300,
  potClean: 200,
});

/** 进锅奖励：上菜底分 + 一杆上菜（本锅第一次踢就进）+ 不沾墙（本次踢没撞墙）。 */
function potBonus(firstTry, clean) {
  return FIGHT_SCORE.pot
    + (firstTry ? FIGHT_SCORE.potFirstTry : 0)
    + (clean ? FIGHT_SCORE.potClean : 0);
}

/** 数值归一：战斗按真实时间推进，非法 dt 一律当 0。 */
function fightClamp(value, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function fightConfig(mode, variant) {
  const m = mode === 'kick' ? 'kick' : 'fist';
  const v = variant === 'pure' ? 'pure' : 'boss';
  return FIGHT_CONFIG[m][v];
}

function comboMultiplier(combo) {
  const c = Number.isFinite(Number(combo)) ? Math.max(0, Number(combo)) : 0;
  return 1 + Math.min(0.6, c * 0.06);
}

/** 老七拳一拳的伤害（combo 是“这一拳落下后”的连击数）。 */
function punchDamage(combo, rng = Math.random, options = {}) {
  const roll = typeof rng === 'function' ? Number(rng()) : 0;
  const base = 10 + Math.max(0, Math.min(1, Number.isFinite(roll) ? roll : 0)) * 4;
  const boost = options.dmgBoost ? 2 : 1;
  const stagger = options.stagger ? 2 : 1;
  const rawMul = Number(options.damageMul);
  const mul = Number.isFinite(rawMul) && rawMul > 0 ? rawMul : 1;
  return Math.max(1, Math.round(base * comboMultiplier(combo) * boost * stagger * mul));
}

/** 蓄力重拳伤害。charge 单位是秒；完美区 0.60–0.90 秒。 */
function chargeDamage(charge, perfect, options = {}) {
  const c = fightClamp(charge, 0, 1.25);
  const bonus = perfect ? 70 : 0;
  const boost = options.dmgBoost ? 2 : 1;
  const rawMul = Number(options.damageMul);
  const mul = Number.isFinite(rawMul) && rawMul > 0 ? rawMul : 1;
  return Math.max(1, Math.round((48 + c * 90 + bonus) * boost * mul));
}

function isPerfectCharge(charge) {
  return Number(charge) >= 0.6 && Number(charge) <= 0.9;
}

/** 地鼠敲头伤害：连击越高越疼，封顶 50。 */
function moleHitDamage(combo) {
  const c = Number.isFinite(Number(combo)) ? Math.max(0, Number(combo)) : 0;
  return 26 + Math.min(24, c);
}

/** 打飞后的追打伤害：越追越疼。 */
function chaseDamage(chaseHits) {
  const n = Number.isFinite(Number(chaseHits)) ? Math.max(0, Number(chaseHits)) : 0;
  return 10 + Math.min(20, n * 2);
}

/** 完美格挡：在投掷物最后 32% 行程内点中。 */
function isPerfectParry(remain, distance) {
  const r = Number(remain);
  const d = Number(distance);
  if (!Number.isFinite(r) || !Number.isFinite(d) || r < 0 || d <= 0) return false;
  return r < d * 0.32;
}

function bestKey(mode, variant) {
  const m = mode === 'kick' ? 'kick' : 'fist';
  const v = variant === 'pure' ? 'pure' : 'boss';
  return 'spg-fight-best-v2-' + m + '-' + v;
}

function runScore(state) {
  if (!state || typeof state !== 'object') return 0;
  const cfg = fightConfig(state.mode, state.variant);
  if (state.mode === 'kick') {
    // 踢技里滞空/撞墙会带小数；乘倍率后再取整，结算/HUD 不出现 6840.4 这种写法。
    return Math.round(Math.max(0, Number(state.score) || 0) * cfg.scoreMul);
  }
  const damage = Math.max(0, Number(state.dmg) || 0);
  const deflects = Math.max(0, Number(state.deflects) || 0);
  const breaks = Math.max(0, Number(state.breaks) || 0);
  const wave = Math.max(1, Number(state.wave) || 1);
  const base = damage + deflects * FIGHT_SCORE.parry + breaks * FIGHT_SCORE.interrupt
    + (state.won ? wave * FIGHT_SCORE.waveClear : 0);
  return Math.max(0, Math.round(base * cfg.scoreMul));
}

function rankFor(mode, variant, score) {
  const cfg = fightConfig(mode, variant);
  const thresholds = FIGHT_RANKS[cfg.mode][cfg.variant];
  const n = Number(score) || 0;
  if (n >= thresholds.S) return 'S';
  if (n >= thresholds.A) return 'A';
  if (n >= thresholds.B) return 'B';
  return 'C';
}

/**
 * Boss 的可用动作池（纯函数）。权重规则来自 2026-12-14 的权重池：
 *   - 玩家连击高 → 更想格挡/瞬移；
 *   - 玩家蓄力 → 更想瞬移，不太想出手；
 *   - 玩家停手 2.5s → 更想出手；
 *   - 同一动作不连做（走位折半小一点）。
 * 乐恩脚没有格挡/缩壳/地鼠，所以它的 BOSS 版只走 / 出手 / 瞬移。
 */
function bossActionPool(input = {}) {
  const cfg = fightConfig(input.mode, input.variant);
  if (!cfg.ai) return [{ kind: 'walk', weight: 1 }];

  const combo = Math.max(0, Number(input.combo) || 0);
  const charging = !!input.charging;
  const idlePlayer = !!input.idlePlayer;
  const angry = !!input.angry;
  const mash = combo >= 8;
  const atkCd = Number(input.atkCd) || 0;
  const blkCd = Number(input.blkCd) || 0;
  const tpCd = Number(input.tpCd) || 0;

  const pool = [];
  if (atkCd <= 0) {
    pool.push({
      kind: 'attack',
      weight: 3.0
        * (angry ? 1.6 : 1)
        * (idlePlayer ? 1.5 : 1)
        * (charging ? 0.55 : 1),
    });
  }
  if (cfg.mode === 'fist' && blkCd <= 0 && combo >= 2) {
    pool.push({ kind: 'block', weight: (mash ? 2.6 : 0.8) * (charging ? 1.4 : 1) });
  }
  if (tpCd <= 0) {
    pool.push({ kind: 'teleport', weight: charging ? 2.6 : (mash ? 1.4 : 1.0) });
  }
  pool.push({ kind: 'walk', weight: idlePlayer ? 0.7 : 1.5 });

  const last = input.lastAct;
  for (let i = 0; i < pool.length; i += 1) {
    if (pool[i].kind === last) pool[i].weight *= pool[i].kind === 'walk' ? 0.55 : 0.5;
  }
  return pool;
}

/** 按权重选一个动作。roll ∈ [0,1)，由调用方传入随机数，保证可单测。 */
function pickBossAction(pool, roll = Math.random()) {
  if (!Array.isArray(pool) || pool.length === 0) return 'walk';
  let total = 0;
  for (let i = 0; i < pool.length; i += 1) {
    total += Math.max(0, Number(pool[i] && pool[i].weight) || 0);
  }
  if (!(total > 0)) return pool[pool.length - 1].kind;
  const r = Math.min(0.999999, Math.max(0, Number(roll) || 0)) * total;
  let acc = 0;
  for (let i = 0; i < pool.length; i += 1) {
    acc += Math.max(0, Number(pool[i] && pool[i].weight) || 0);
    if (r < acc) return pool[i].kind;
  }
  return pool[pool.length - 1].kind;
}

function chooseBossAction(input = {}, roll = Math.random()) {
  return pickBossAction(bossActionPool(input), roll);
}

/**
 * 一局的全量初值。新增运行期字段时，必须**同时**加到这里并在 resetFightState 的测试里点名。
 * 表现层专用的状态（timeout、通知）由引擎自己清，不放进 core。
 */
function initialFightState(options = {}) {
  const cfg = fightConfig(options.mode, options.variant);
  const hearts = cfg.hearts;
  return {
    mode: cfg.mode,
    variant: cfg.variant,
    playing: true,
    ended: false,
    won: false,
    paused: false,
    freeze: 0,
    shake: 0,
    combo: 0,
    lastHit: 0,
    maxCombo: 0,
    dmg: 0,
    hits: 0,
    score: 0,
    kicks: 0,
    kickMax: cfg.kickMax,
    // 金锅大满贯：pot 是当前锅的目标（逻辑层只约定 null / {x, r}），
    // pots 已上菜数，potGoal 目标数，potMisses 本锅已踢空次数（一杆上菜用），
    // kickPending 是本次踢击待结算的踢技分（进锅才入账，踢空作废）。
    pot: null,
    pots: 0,
    potGoal: cfg.potGoal || 0,
    potMisses: 0,
    kickPending: 0,
    bounces: 0,
    airTotal: 0,
    settleT: 0,
    posture: 0,
    staggering: false,
    staggerT: 0,
    staggerDmg: 0,
    breaks: 0,
    staggerCount: 0,
    deflects: 0,
    parryStreak: 0,
    heartMax: hearts,
    hearts,
    wave: 1,
    waveT: 0,
    nextMole: cfg.ai ? 20 : Infinity,
    nextShell: cfg.ai ? 13 : Infinity,
    winDmg: cfg.target,
    scoreMul: cfg.scoreMul,
    dmgBoostT: 0,
    frenzyT: 0,
    tpWind: 0,
    invuln: 0,
    aiStarted: false,
    charging: false,
    meterPos: 0,
    meterDir: 1,
    aimX: 0.85,
    aimY: -0.5,
    flurry: false,
    holdCharging: false,
    holdStart: 0,
    charge: 0,
    nextPunch: 0,
    comboWindow: 950,
    mole: null,
    bouncing: null,
    proj: [],
    reticle: null,
    best: 0,
    newRecord: false,
    sound: true,
    pos: { x: 0, y: 0, vx: 0, vy: 0, rot: 0, flying: false, returning: false },
    home: { x: 0, y: 0 },
    bs: {
      state: 'idle',
      t: 0.35,
      atkCd: 1.0,
      blkCd: 4,
      tpCd: 6,
      guard: 0,
      lastAct: '',
      immune: 0,
      hurtCd: 0,
      walkT: 0,
      tx: 0,
      dir: 1,
      shellPhase: 'closed',
      shellT: 0,
      shellCycles: 0,
    },
  };
}

/** 原地重置一局，并返回同一个对象。重点：mole / bouncing / 所有倒计时必须清掉。 */
function resetFightState(state, options = {}) {
  if (!state || typeof state !== 'object') return initialFightState(options);
  const mode = options.mode || state.mode;
  const variant = options.variant || state.variant;
  const fresh = initialFightState({ mode, variant });
  for (const key of Object.keys(state)) delete state[key];
  Object.assign(state, fresh);
  return state;
}

/** 事件表的“是否触发”门槛保留在引擎里；这里只提供固定概率，单测不用猜常数。 */
const FIGHT_EVENTS = Object.freeze({
  waveEventChance: 0.45,
  wavesMax: 9,
  waveMs: 16000,
  moleSlot: [20, 26],
  shellSlot: [13, 17],
  teleportMs: 6500,
  teleportFirstMs: 5000,
  teleportWind: 0.32,
  teleportInvuln: 0.95,
  shellClosed: 0.85,
  shellOpen: 0.8,
  maxShellCycles: 3,
  launchThreshold: 450,
  launchBounceMax: 6,
  launchTimeMax: 5.5,
  chaseMax: 8,
});

/** 伤害/分数常量的汇总导出，避免表现层再用魔法数字。 */
const FIGHT_NUMBERS = Object.freeze({
  punchCd: 84,
  chargeStartMs: 120,
  chargePerfect: [0.6, 0.9],
  chargeMax: 1.25,
  comboWindow: 950,
  postureOnLight: 8,
  postureOnHeavy: 12,
  postureDecayPerSec: 6,
  postureMax: 100,
  staggerDuration: 2.2,
  staggerDamageMul: 2,
  staggerLaunchDmg: 450,
  waveScorePerWave: 100,
  perfectChargeDamage: 70,
  perfectParryRatio: 0.32,
  // 金锅落点判定半径（屏幕像素，猪中心到锅中心的水平距离）；引擎按它画锅。
  potRadius: 80,
});

;globalThis.SPG_FIGHT = Object.freeze({ FIGHT_VERSION: FIGHT_VERSION, FIGHT_ACTIONS: FIGHT_ACTIONS, FIGHT_CONFIG: FIGHT_CONFIG, FIGHT_RANKS: FIGHT_RANKS, FIGHT_SCORE: FIGHT_SCORE, potBonus: potBonus, fightClamp: fightClamp, fightConfig: fightConfig, comboMultiplier: comboMultiplier, punchDamage: punchDamage, chargeDamage: chargeDamage, isPerfectCharge: isPerfectCharge, moleHitDamage: moleHitDamage, chaseDamage: chaseDamage, isPerfectParry: isPerfectParry, bestKey: bestKey, runScore: runScore, rankFor: rankFor, bossActionPool: bossActionPool, pickBossAction: pickBossAction, chooseBossAction: chooseBossAction, initialFightState: initialFightState, resetFightState: resetFightState, FIGHT_EVENTS: FIGHT_EVENTS, FIGHT_NUMBERS: FIGHT_NUMBERS });
})();
/**
 * dsh-pet-games · 客户端：番茄钟 + 猪猪食堂（两个面板互斥，同一时间只显示一个）
 *
 * 入口：右键小猪 → 🍅 番茄钟 / 🐷 猪猪食堂（宿主设置 openPanel + openAt 一次性信号）
 * 面板位置：跟随小猪上侧居中；拖动小猪时隐藏
 * 食堂：选中物品 → 直接喂 / 放到桌面（此时面板关闭，点桌面投放，猪走过去吃）
 *
 * 契约：window.__ModuleLoader__.load({ id, factory })；require 是 factory 入参。
 * 任何异常都兜底成空插件，绝不影响 DSH 启动。
 */
;(() => {
  const API = '/sharkpig-games';
  let PET_NAME = '鲨猪';   // 首次渲染用默认值；拿到 /state.character 后按角色档案覆盖
  const PANEL_W = 208;
  const PANEL_H_EST = 190;

  // 客户端能力清单：变了就当版本横幅。
  // 用途只有一个——`/debug/console` 能一眼看出"浏览器里跑的是哪一代客户端"，
  // 不用再去猜是不是缓存（2026-11-28 喂食看不到，就卡在这个问题上）。
  // 改了客户端行为，在这里加/改一条；`scripts/debug.ps1` 会拿它和仓库里的比对。
  const CLIENT_CAPS = [
    'caps-1',
    'fly-overlay',        // 直接喂的食物叠层
    'fly-portal',         // 叠层用 createPortal 挂 body（否则被宠物盖住）
    'fly-wallclock',      // 叠层时间轴用墙钟（不用 petApi7340）
    'no-quickfeed',       // 快速投喂已删除：任何相位喂食都演
    'reward-toast',       // 完成一轮用 toast 报奖励
    'panel-lean',         // 番茄钟面板只留标题/计时/操作
    'minutes-25-120',     // 步进器 25~120
  ];

  // 多宠物：记住最后交互的那只，面板跟着它走（而不是永远第一只）
  let lastPetRoot = null;
  let petElCache = null;
  // 用户点了宠物身体：dsh-pet 的点击动作是**纯客户端**播放的，宿主侧 /state 看不到，
  // 所以姿态引擎无从让路（会被下一段昏迷 cue 顶掉）。这里由我们自己的客户端上报一次。
  // 只认宠物本体（.dsh-pet-hit / video）：菜单项也在 .dsh-pet-root 里，点「猪猪食堂」不算点宠物，
  // 否则每次开面板都会开一个 11 秒的用户动作窗口，小猪就站着不动了。
  let lastPetClickAt = 0;
  const reportPetClick = () => {
    const now = Date.now();
    if (now - lastPetClickAt < 250) return;   // 极快连点去抖（250ms 足够区分两次点击，又不挡双击反馈）
    lastPetClickAt = now;
    fetch(API + '/click', { method: 'POST' }).catch(() => { /* 上报失败不影响宠物 */ });
  };
  // 按下时不立刻上报：等 pointerup 再报（点击反馈不用再等 700ms 防抖），
  // 并且拖拽（移动 >8px）、长按（>900ms）、右键都不算点击。
  let petPress = null;
  try {
    document.addEventListener('pointerdown', (e) => {
      // 只认左键（触摸/笔也是 0）：右键是打开菜单，不该产生"点击回应"——
      // 否则每次开右键菜单都会播一段点击动作，把正在演的动作顶掉。
      if (typeof e.button === 'number' && e.button !== 0) return;
      const raw = e.target;
      const t = raw && raw.closest ? raw.closest('.dsh-pet-root') : null;
      if (t) { lastPetRoot = t; petElCache = t; }
      const onBody = raw && raw.closest ? raw.closest('.dsh-pet-hit, .dsh-pet-video') : null;
      petPress = onBody ? { x: e.clientX, y: e.clientY, at: Date.now(), moved: false } : null;
    }, true);
    document.addEventListener('pointermove', (e) => {
      if (!petPress || petPress.moved) return;
      if (Math.hypot(e.clientX - petPress.x, e.clientY - petPress.y) > 8) petPress.moved = true;
    }, true);
    document.addEventListener('pointerup', () => {
      const press = petPress;
      petPress = null;
      if (!press || press.moved) return;
      if (Date.now() - press.at > 900) return;
      reportPetClick();
    }, true);
    document.addEventListener('pointercancel', () => { petPress = null; }, true);
  } catch { /* ignore */ }

  function build(require) {
    const React = require('react');
    const { useState, useEffect, useRef } = React;
    const h = React.createElement;
    // 浮层要挂到 document.body：DSH 的 shell.overlay 槽位是个层叠上下文，且层级低于宠物(40)，
    // 在里面怎么写 z-index 都压不过宠物。dsh-pet 自己的设置面板也是 createPortal 到 body 的。
    let createPortal = null;
    try {
      const rd = require('react-dom');
      if (rd && typeof rd.createPortal === 'function') createPortal = rd.createPortal;
    } catch {
      createPortal = null;   // 老宿主没有 react-dom：退回原地渲染（只是压不住宠物）
    }

    const fmt = (ms) => {
      const t = Math.max(0, Math.round(ms / 1000));
      return String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0');
    };
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

    // 食材插图主视觉：沿用旧 12 张实拍产品抠图（assets/food/<key>.png，256×256 透明 PNG，/pic/ 路由）。
    // 这是用户明确指定的主素材；V4 手绘贴纸（/canteen/art/food/<key>.jpg）降为第二级兜底，最后才是 emoji。
    // 截图夹具可用 window.__spgPicBase 指向本地 assets/food/（file://）。
    const foodPic = (key) => {
      if (typeof window !== 'undefined' && window.__spgPicBase) {
        return String(window.__spgPicBase).replace(/\/+$/, '') + '/' + encodeURIComponent(key) + '.png';
      }
      return API + '/pic/' + key + '.png';
    };
    const foodFallbackPic = (key) => {
      const artBase = (typeof window !== 'undefined' && window.__spgCanteenArtBase)
        ? String(window.__spgCanteenArtBase).replace(/\/+$/, '')
        : API + '/canteen/art';
      return artBase + '/food/' + encodeURIComponent(key) + '.jpg?v=4';
    };
    const foodImg = (key, size, emoji) =>
      h(
        'span',
        { style: { position: 'relative', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: size, height: size } },
        h('img', {
          key: key,            // 换食材时强制重建节点，避免上一次 onError 留下的 display:none 被复用
          src: foodPic(key),
          alt: '',
          draggable: false,
          onError: (e) => {
            const img = e.currentTarget;
            if (img.getAttribute('data-fb') !== '1') {
              img.setAttribute('data-fb', '1');
              img.src = foodFallbackPic(key);
              return;
            }
            img.style.display = 'none';
            const sib = img.nextSibling;
            if (sib) sib.style.display = 'inline';
          },
          style: { width: '100%', height: '100%', objectFit: 'contain', display: 'block' },
        }),
        h('span', { style: { display: 'none', fontSize: size * 0.8, lineHeight: 1 } }, emoji),
      );

    function findPetRect() {
      // 缓存的节点还活着且可见，就继续用它：两只同名宠物之间不会来回跳
      if (petElCache && petElCache.isConnected) {
        const r0 = petElCache.getBoundingClientRect();
        if (r0 && r0.width >= 8 && r0.height >= 8) {
          return { top: r0.top, left: r0.left, w: r0.width, h: r0.height };
        }
      }
      if (lastPetRoot && lastPetRoot.isConnected) {
        const r1 = lastPetRoot.getBoundingClientRect();
        if (r1 && r1.width >= 8 && r1.height >= 8) {
          petElCache = lastPetRoot;
          return { top: r1.top, left: r1.left, w: r1.width, h: r1.height };
        }
      }
      const toRect = (el) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        if (!r || r.width < 8 || r.height < 8) return null;
        return { top: r.top, left: r.left, w: r.width, h: r.height };
      };
      // aria-label 挂在 .dsh-pet-hit 上，不在 .dsh-pet-root 上
      try {
        const hit = document.querySelector('.dsh-pet-hit[aria-label="' + PET_NAME + '"]');
        const got = toRect(hit && hit.closest ? hit.closest('.dsh-pet-root') : null);
        if (got) { petElCache = hit.closest('.dsh-pet-root'); return got; }
      } catch {
        /* ignore */
      }
      // 兜底：有多只宠物时优先挑标着名字的那只，而不是要求全局只有一只
      let all = [];
      try {
        all = Array.from(document.querySelectorAll('.dsh-pet-root'));
      } catch {
        all = [];
      }
      const named = all.filter((el) => el.querySelector('[aria-label="' + PET_NAME + '"]'));
      for (const el of named.length ? named : all) {
        const got = toRect(el);
        if (got) return got;
      }
      return null;
    }

    function createChime() {
      let ctx = null;
      const ensure = () => {
        if (ctx) return ctx;
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        ctx = new AC();
        return ctx;
      };
      const note = (freq, when, dur, gain) => {
        const ac = ensure();
        if (!ac) return;
        const osc = ac.createOscillator();
        const g = ac.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        const t0 = ac.currentTime + when;
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(gain, t0 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        osc.connect(g).connect(ac.destination);
        osc.start(t0);
        osc.stop(t0 + dur + 0.02);
      };
      return {
        unlock() {
          const ac = ensure();
          if (ac && ac.state === 'suspended') void ac.resume();
        },
        play() {
          const ac = ensure();
          if (!ac) return;
          if (ac.state === 'suspended') void ac.resume();
          note(880, 0, 0.55, 0.22);
          note(1318.5, 0.16, 0.7, 0.18);
        },
      };
    }

    let PANEL_CSS = `
/* ================= 面板皮肤 v7 ================= */
.spg{position:fixed;z-index:2147483000;font-family:"Microsoft YaHei UI","Segoe UI",sans-serif;color:#3b2f28;
  pointer-events:auto;border-radius:18px;padding:0 0 13px;
  background:radial-gradient(130% 90% at 50% -10%,#fffdf8 0%,#fdf3e3 46%,#f4e2ca 100%);
  border:1px solid rgba(120,85,55,.24);
  box-shadow:0 20px 46px rgba(40,25,15,.32),inset 0 0 0 3px rgba(255,255,255,.45);
  animation:spgIn .18s cubic-bezier(.2,.9,.3,1.2);user-select:none;overflow:hidden}
@keyframes spgIn{from{opacity:0;transform:translate3d(0,4px,0)}to{opacity:1;transform:none}}

@media (prefers-reduced-motion: reduce){
  .spg,.spg *{animation-duration:.001ms!important;animation-iteration-count:1!important;transition-duration:.001ms!important}
  .spg-idlechip,.spg-fill.low{animation:none!important}
}

/* —— 非饭点文字行 / 图标微调 —— */
.spg-mealtext{padding:8px 0;text-align:center;font-size:11px;font-weight:700;color:rgba(59,47,40,.7)}
.spg-mealeta{margin-top:2px;font-size:11px;color:rgba(59,47,40,.72);text-align:center}
.spg-qf-ico{display:inline-flex;align-items:center}
.spg-sv-ico{display:inline-flex;align-items:center;margin-right:2px}
.spg-idlechip.still{animation:none!important}
.spg-eta{font-style:normal}

/* —— 宠物不在时的悬浮胶囊 —— */
.spg-mini-fixed{left:auto!important;top:auto!important;transform:none!important;right:18px;bottom:18px}

/* —— 矮视口紧凑模式 —— */
.spg.compact{padding-bottom:9px}
.spg.compact .spg-head{padding:7px 13px 12px;margin-bottom:8px}
.spg.compact .spg-legend{display:none}
.spg.compact .spg-gridwrap{margin:8px 13px;padding:4px}
.spg.compact .spg-grid{gap:6px}
.spg.compact .spg-mealhint{display:none}
.spg.compact .spg-hint{display:none}
.spg.compact .spg-detail{margin-bottom:6px}
.spg.compact .spg-actions{display:flex;gap:8px;margin:10px 13px 0;padding-top:9px;border-top:1px solid rgba(120,85,55,.12)}

/* —— 离开提示 —— */
.spg-away{display:flex;align-items:center;gap:7px;margin:0 13px 9px;padding:6px 10px;border-radius:11px;
  font-size:10.5px;font-weight:700;color:#8a5a10;background:rgba(255,214,140,.28);border:1px solid rgba(200,150,40,.35)}
.spg-away-x{margin-left:auto;padding:2px 9px;border-radius:999px;border:1px solid rgba(200,150,40,.45);background:#fff;color:#7a5410;font-family:inherit;font-size:10px;font-weight:800;cursor:pointer}

/* —— 离线提示 —— */
.spg-offline{margin:0 13px 8px;padding:6px 10px;border-radius:10px;font-size:11px;font-weight:700;
  color:#8a4a12;background:rgba(255,196,120,.28);border:1px solid rgba(200,130,40,.35);text-align:center}

/* —— 里程碑 —— */
.spg-milestone{display:flex;align-items:center;justify-content:center;gap:8px;margin:0 13px 9px;
  padding:7px 10px;border-radius:11px;font-size:11px;font-weight:800;color:#7a5410;
  background:linear-gradient(180deg,#fff6dc,#fbe9bd);border:1px solid rgba(200,160,60,.45)}
.spg-milestone-ok{padding:2px 10px;border-radius:999px;border:1px solid rgba(200,160,60,.6);
  background:#fff;color:#7a5410;font-family:inherit;font-size:10px;font-weight:800;cursor:pointer}

/* —— 环形上方标签 / 免费说明 / 紧凑留白 —— */
.spg-diallabel{text-align:center;font-size:11px;font-weight:700;color:rgba(59,47,40,.55);margin:2px 0 6px}
.spg-freenote{margin:-4px 13px 8px;text-align:center;font-size:10.5px;color:rgba(59,47,40,.6)}
.spg.compact .spg-gridwrap{padding-bottom:4px;overflow:visible}
.spg.tiny .spg-gridwrap{overflow:visible}
.spg.compact .spg-freenote{display:none}
.spg.tiny .spg-freenote,.spg.tiny .spg-mealhint,.spg.tiny .spg-legend,.spg.tiny .spg-pity,.spg.tiny .spg-supervise{display:none}
.spg.tiny .spg-actions{padding-top:6px}
.spg.tiny{padding-bottom:8px}
.spg.tiny .spg-mealeta{display:none}
.spg.tiny .spg-gridwrap{margin:6px 13px;padding:4px}
.spg.tiny .spg-grid{gap:6px}

/* —— 面板纵向布局：网格滚动，操作栏常驻底部 —— */
.spg > *{flex:0 0 auto}
.spg-gridwrap{flex:1 1 auto;min-height:56px;overflow-y:auto}

/* —— 图例里的收集度 —— */
.spg-collect{padding:0 6px;border-radius:999px;background:rgba(120,85,55,.10);color:rgba(59,47,40,.72);font-weight:800}

/* —— 最近 7 天趋势 —— */
.spg-spark{display:flex;align-items:flex-end;justify-content:center;gap:5px;margin:9px 13px 0;min-height:50px}
.spg-spark-col{display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:2px;width:16px}
.spg-spark-n{font-style:normal;font-size:10.5px;line-height:1;color:rgba(59,47,40,.55)}
.spg-spark-bar{display:block;width:16px;border-radius:3px 3px 1px 1px;background:#f0c9a3}
.spg-spark-bar.zero{background:#e6dccf}
.spg-spark-bar.today{background:linear-gradient(180deg,#ffa04e,#e8590c)}
.spg-spark-d{font-style:normal;text-decoration:none;font-size:10.5px;line-height:1;color:rgba(59,47,40,.72)}
.spg.tiny .spg-spark{display:none}

/* ══════════ 像素小店（手绘 SVG 场景 + DOM 木牌） ══════════ */
.spg-scene{position:relative;margin:6px 10px 0;height:196px;border-radius:12px;overflow:hidden;
  border:2px solid #2b1c12;box-shadow:inset 0 0 0 2px #6b4a2f,0 3px 0 rgba(60,35,15,.35);
  background:#1a1108;image-rendering:pixelated;flex:0 0 auto}
/* 背景整图 / 前景出餐台：两张内联 SVG，各自一层，厨师夹在中间 */
.spg-art{position:absolute;left:0;top:0;display:block;width:100%;height:100%;z-index:0;pointer-events:none}
.spg-frontart{position:absolute;left:0;bottom:0;display:block;width:100%;height:150px;z-index:6;pointer-events:none}
/* —— 竖木牌（参照店铺挂牌：两根绳 + 图案 + 竖排数量） —— */
.spg-signs{position:absolute;left:0;right:0;top:96px;z-index:8;display:flex;justify-content:flex-start;
  align-items:flex-start;gap:2px;pointer-events:none;padding:0 0 0 6px}
.spg-sign{position:relative;width:18px;padding:0;border:0;background:none;cursor:pointer;font-family:inherit;
  display:flex;flex-direction:column;align-items:center;pointer-events:auto;
  transition:filter .1s,transform .1s;transform-origin:50% 0}
.spg-sign:hover{filter:brightness(1.08)}
.spg-sign:active{transform:translateY(1px)}
.spg-sign-ropes{position:relative;display:flex;justify-content:space-between;width:12px;height:10px}
.spg-sign-ropes i{width:1px;height:10px;background:repeating-linear-gradient(180deg,#d8c39a 0 2px,#9d8963 2px 4px);
  box-shadow:1px 0 0 rgba(0,0,0,.2)}
.spg-sign-board{position:relative;width:18px;height:100%;border:1px solid #4a2f18;border-radius:1px;
  background:
    repeating-linear-gradient(180deg,rgba(96,58,26,.14) 0 1px,transparent 1px 8px),
    linear-gradient(180deg,#d9a865,#c08f52 62%,#ad7c42);
  box-shadow:inset 0 1px 0 #f2d2a0,inset 0 -3px 0 rgba(74,47,24,.25),0 2px 0 rgba(20,10,4,.4);
  display:flex;flex-direction:column;align-items:center;padding-top:3px;gap:0}
.spg-sign-board:before,.spg-sign-board:after{content:"";position:absolute;top:3px;width:3px;height:3px;
  border-radius:50%;background:#6b4526;box-shadow:inset 0 1px 0 rgba(255,220,170,.5)}
.spg-sign-board:before{left:3px}.spg-sign-board:after{right:3px}
.spg-sign-pic{display:flex;align-items:center;justify-content:center;height:30px;
  filter:drop-shadow(0 1px 0 rgba(60,30,10,.35))}
.spg-sign-stack{display:flex;flex-direction:column;align-items:center;line-height:11px;margin-top:2px}
.spg-sign-stack i{font-style:normal;font-size:11px;font-weight:900;color:#3a2410;
  text-shadow:0 1px 0 rgba(255,236,200,.75)}
.spg-sign-ch{display:block;font-family:'SimSun','宋体',serif;font-size:12px;line-height:13px;font-weight:400;letter-spacing:0;color:#3a2410;-webkit-font-smoothing:antialiased;text-rendering:optimizeSpeed;-webkit-text-stroke:.35px #3a2410;
  text-shadow:0 1px 0 rgba(255,236,200,.7)}\n/* 覆盖旧「长条菜单」遗留的宽度规则，保证 12 块窄牌能一排放下 */
.spg-signs .spg-sign{width:19px!important;min-width:0!important}
.spg-signs .spg-sign-board{width:19px!important;min-width:0!important;height:100%!important;padding:0!important;gap:0!important}
.spg-signs .spg-sign-name,.spg-signs .spg-sign-n,.spg-signs .spg-sign-pic{display:none!important}/* 领饭入口 / 转盘：像素面板里所有内容都是绝对定位，这两个也必须显式定位，否则被场景盖住 */
.spg.spg-pixel .spg-mealrow{position:absolute;left:0;right:0;bottom:96px;z-index:14;
  display:flex;justify-content:center;margin:0;padding:0 10px}
.spg.spg-pixel .spg-mealrow .spg-btn{box-shadow:inset 0 2px 0 rgba(255,240,210,.5),0 3px 0 #3a2113}
.spg.spg-pixel .spg-wheelclose{border-radius:2px}
.spg.spg-pixel .spg-wheelmsg{color:#ffe9b8}/* 桌上的布包便当盒（领饭入口） */
.spg-bento{position:absolute;left:50%;transform:translateX(-50%);bottom:62px;z-index:18;padding:0;border:0;background:none;
  cursor:pointer;line-height:0;pointer-events:auto;transition:transform .12s,filter .12s;
  filter:drop-shadow(0 2px 0 rgba(20,10,4,.35))}
.spg-bento:hover{transform:translateX(-50%) translateY(-2px) scale(1.05);filter:drop-shadow(0 4px 0 rgba(20,10,4,.3)) brightness(1.06)}
.spg-bento:active{transform:translateX(-50%) translateY(0) scale(.98)}
.spg-bento:focus-visible{outline:2px solid #ffe9a8;outline-offset:2px}
.spg-bento svg{display:block;image-rendering:pixelated}
/* 台面上的营业时间木牌 */
.spg-meal-sign{position:absolute;left:50%;transform:translateX(-50%);bottom:9px;z-index:20;
  display:flex;flex-direction:column;align-items:center;gap:1px;padding:4px 10px 5px;
  background:repeating-linear-gradient(180deg,rgba(96,58,26,.12) 0 1px,transparent 1px 6px),
             linear-gradient(180deg,#d9a865,#c08f52 62%,#ad7c42);
  border:1px solid #4a2f18;border-radius:1px;
  box-shadow:inset 0 1px 0 #f2d2a0,inset 0 -3px 0 rgba(74,47,24,.25),0 2px 0 rgba(20,10,4,.45)}
.spg-meal-sign:before,.spg-meal-sign:after{content:"";position:absolute;top:3px;width:3px;height:3px;border-radius:50%;
  background:#6b4526}
.spg-meal-sign:before{left:3px}.spg-meal-sign:after{right:3px}
.spg-meal-line{font-family:'SimSun','宋体',serif;font-size:9px;line-height:11px;color:#3a2410;
  -webkit-text-stroke:.3px #3a2410;white-space:nowrap}

.spg-sign.rare .spg-sign-board{box-shadow:inset 0 -3px 0 #6fb8e0,inset 0 1px 0 #f2d2a0,0 2px 0 rgba(20,10,4,.4)}
.spg-sign.epic .spg-sign-board{box-shadow:inset 0 -3px 0 #b98ce6,inset 0 1px 0 #f2d2a0,0 2px 0 rgba(20,10,4,.4)}
.spg-sign.legendary .spg-sign-board{box-shadow:inset 0 -3px 0 #ff8a1f,inset 0 -6px 0 rgba(255,138,31,.35),inset 0 1px 0 #f2d2a0,0 2px 0 rgba(20,10,4,.4)}
.spg-sign.sel .spg-sign-board{outline:2px solid #ffe9a8;outline-offset:1px}
.spg-sign{position:relative;width:50px;padding:0;border:0;background:none;cursor:pointer;font-family:inherit;
  display:flex;flex-direction:column;align-items:center;pointer-events:auto;transition:filter .1s,transform .1s}
.spg-sign:hover{filter:brightness(1.06)}
.spg-sign:active{transform:translateY(1px)}
.spg-sign-rope{position:relative;width:3px;margin:0 auto;flex:0 0 auto;
  background:repeating-linear-gradient(180deg,#d8c39a 0 2px,#9d8963 2px 4px);
  box-shadow:1px 0 0 rgba(0,0,0,.22)}
.spg-sign-rope:before{content:"";position:absolute;left:-3px;top:-1px;width:7px;height:5px;
  border:1px solid #57503f;border-bottom:0;border-radius:3px 3px 0 0;background:#8b8474;
  box-shadow:inset 0 1px 0 #c9c2ae}
.spg-sign-board{position:relative;width:46px;border:1px solid #4a2f18;border-radius:0;flex:0 0 auto;
  background:
    radial-gradient(circle at 5px 5px,#6b4526 1.5px,transparent 1.8px),
    radial-gradient(circle at 41px 5px,#6b4526 1.5px,transparent 1.8px),
    repeating-linear-gradient(180deg,rgba(96,58,26,.16) 0 1px,transparent 1px 7px),
    linear-gradient(180deg,#d8a662,#c08f52 60%,#b07f44);
  box-shadow:inset 0 1px 0 #f2d2a0,inset 0 -4px 0 rgba(74,47,24,.22),0 2px 0 rgba(20,10,4,.38);
  display:flex;align-items:center;justify-content:center}
.spg-sign-ch{display:block;font-family:'SimSun','宋体',serif;font-size:12px;line-height:13px;font-weight:400;letter-spacing:0;color:#3a2410;-webkit-font-smoothing:antialiased;text-rendering:optimizeSpeed;-webkit-text-stroke:.35px #3a2410;
  text-shadow:0 1px 0 rgba(255,236,200,.7)}\n/* 覆盖旧「长条菜单」遗留的宽度规则，保证 12 块窄牌能一排放下 */
.spg-signs .spg-sign{width:19px!important;min-width:0!important}
.spg-signs .spg-sign-board{width:19px!important;min-width:0!important;height:100%!important;padding:0!important;gap:0!important}
.spg-signs .spg-sign-name,.spg-signs .spg-sign-n,.spg-signs .spg-sign-pic{display:none!important}/* 领饭入口 / 转盘：像素面板里所有内容都是绝对定位，这两个也必须显式定位，否则被场景盖住 */
.spg.spg-pixel .spg-mealrow{position:absolute;left:0;right:0;bottom:96px;z-index:14;
  display:flex;justify-content:center;margin:0;padding:0 10px}
.spg.spg-pixel .spg-mealrow .spg-btn{box-shadow:inset 0 2px 0 rgba(255,240,210,.5),0 3px 0 #3a2113}
.spg.spg-pixel .spg-wheelclose{border-radius:2px}
.spg.spg-pixel .spg-wheelmsg{color:#ffe9b8}/* 桌上的布包便当盒（领饭入口） */

.spg-bento:hover{transform:translateX(-50%) translateY(-2px) scale(1.05);filter:drop-shadow(0 4px 0 rgba(20,10,4,.3)) brightness(1.06)}
.spg-bento:active{transform:translateX(-50%) translateY(0) scale(.98)}
.spg-bento:focus-visible{outline:2px solid #ffe9a8;outline-offset:2px}
.spg-bento svg{display:block;image-rendering:pixelated}
/* 台面上的营业时间木牌 */

.spg-meal-sign:before,.spg-meal-sign:after{content:"";position:absolute;top:3px;width:3px;height:3px;border-radius:50%;
  background:#6b4526}
.spg-meal-sign:before{left:3px}.spg-meal-sign:after{right:3px}


.spg-sign.rare .spg-sign-board{box-shadow:inset 0 -3px 0 #6fb8e0,inset 0 1px 0 #f2d2a0,0 2px 0 rgba(20,10,4,.38)}
.spg-sign.epic .spg-sign-board{box-shadow:inset 0 -3px 0 #b98ce6,inset 0 1px 0 #f2d2a0,0 2px 0 rgba(20,10,4,.38)}
.spg-sign.legendary .spg-sign-board{box-shadow:inset 0 -3px 0 #ff8a1f,inset 0 -6px 0 rgba(255,138,31,.35),inset 0 1px 0 #f2d2a0,0 2px 0 rgba(20,10,4,.38)}
.spg-sign.sel .spg-sign-board{outline:2px solid #ffe9a8;outline-offset:1px}
.spg-sign-pic{display:flex;align-items:center;justify-content:center;height:30px;
  filter:drop-shadow(0 1px 0 rgba(60,30,10,.4))}
.spg-sign-n{position:absolute;right:3px;bottom:1px;font-size:10px;font-weight:900;line-height:10px;
  color:#3a2410;text-shadow:0 1px 0 rgba(255,232,190,.7),1px 0 0 rgba(255,232,190,.4)}
.spg-sign-more{position:static;flex:0 0 auto;align-self:center;margin-top:19px;width:40px;height:28px;padding:0;
  border:1px solid #4a2f18;border-radius:0;background:linear-gradient(180deg,#3a2414,#241509);
  color:#ffecc8;font-family:inherit;font-size:12px;font-weight:900;cursor:pointer;pointer-events:auto;
  display:flex;align-items:center;justify-content:center;
  box-shadow:inset 0 1px 0 #7a5a34,inset 0 -2px 0 rgba(0,0,0,.4),0 2px 0 rgba(20,10,4,.4)}
.spg-sign-more:before{content:"";position:absolute;left:50%;top:-20px;margin-left:-1px;width:3px;height:20px;
  background:repeating-linear-gradient(180deg,#d8c39a 0 2px,#9d8963 2px 4px);
  box-shadow:1px 0 0 rgba(0,0,0,.22)}
.spg-sign-more:hover{filter:brightness(1.12)}
/* 无场景时（选中/空店）也保留店铺背景，别露出大块空白 */
.spg-detailbg{position:absolute;inset:0;z-index:0;overflow:hidden;pointer-events:none}
.spg-scene:after{content:"";position:absolute;inset:0;z-index:7;pointer-events:none;
  box-shadow:inset 0 0 22px 4px rgba(0,0,0,.42)}
.spg-chef{position:absolute;left:118px;bottom:58px;transform:translateX(-50%);z-index:4;pointer-events:none;
  filter:drop-shadow(0 2px 0 rgba(0,0,0,.35))}
.spg-allwrap{position:absolute;inset:0;z-index:9;background:rgba(20,14,8,.95);padding:8px 6px;
  display:flex;flex-direction:column;gap:6px;border-radius:10px;overflow-y:auto}
.spg-all-head{display:flex;align-items:center;justify-content:space-between;color:#f0dcc0;font-size:11px;font-weight:800}
.spg-all-x{padding:2px 8px;border-radius:3px;border:1px solid #8d7a55;background:#4a2f18;color:#f0dcc0;
  font-family:inherit;font-size:10px;font-weight:800;cursor:pointer}
.spg-px{display:block;image-rendering:pixelated}
/* ══════════ 整屏像素：食堂面板 = 那家店本身 ══════════ */
.spg.spg-pixel{
  height:392px;
  background:#241710;border:3px solid #4a2f18;border-radius:10px;
  box-shadow:inset 0 0 0 3px #6b4526,0 6px 0 rgba(30,18,8,.55),0 10px 22px rgba(0,0,0,.35);
  padding:0;overflow:hidden;position:fixed}
.spg.spg-pixel .spg-scene{
  position:absolute;inset:0;margin:0;height:auto;border:0;border-radius:0;box-shadow:none;z-index:0}
/* 顶部：木牌招牌 + 三个木质按钮 */
.spg.spg-pixel .spg-head{
  position:absolute;left:0;right:0;top:0;z-index:20;margin:0;padding:5px 9px 6px;
  background:
    repeating-linear-gradient(180deg,rgba(0,0,0,.10) 0 1px,transparent 1px 7px),
    linear-gradient(180deg,#7a4f2c,#5a3520 62%,#4a2b18);
  border-bottom:2px solid #2b1c12;box-shadow:inset 0 1px 0 #a8713e,0 3px 0 rgba(0,0,0,.4)}
.spg.spg-pixel .spg-title{color:#ffecc8;text-shadow:2px 2px 0 #3a2113;letter-spacing:1px}
.spg.spg-pixel .spg-head .spg-chip{
  background:#f0dcc0;border:2px solid #3f2712;color:#3a2410;border-radius:3px;
  text-shadow:none;box-shadow:inset 0 -2px 0 rgba(120,80,40,.35)}
.spg.spg-pixel .spg-pin,.spg.spg-pixel .spg-dnd,.spg.spg-pixel .spg-close{
  width:24px;height:24px;border-radius:3px;border:2px solid #2b1c12;
  background:linear-gradient(180deg,#d9b57e,#b78d55);
  box-shadow:inset 0 2px 0 rgba(255,240,210,.6),0 2px 0 #3a2113;color:#3a2113}
.spg.spg-pixel .spg-pin.on,.spg.spg-pixel .spg-dnd.on{background:linear-gradient(180deg,#ffd98a,#e8a63c)}
/* 状态条：两块小木牌并排挂在横梁下 */
.spg.spg-pixel .spg-gauges{
  position:absolute;left:40px;right:40px;top:55px;z-index:15;display:flex;flex-direction:row;gap:6px}
.spg.spg-pixel .spg-stat{
  flex:1 1 0;min-width:0;margin:0;padding:3px 6px 4px;border:2px solid #1c0f07;border-radius:0;
  background:linear-gradient(180deg,#3f2817,#2a170c);
  box-shadow:inset 0 1px 0 #8a5a34,inset 0 -2px 0 rgba(0,0,0,.5),0 2px 0 rgba(0,0,0,.45)}
.spg.spg-pixel .spg-stat-top{color:#f4dcb4;font-size:10px;line-height:12px;text-shadow:1px 1px 0 #1e120a;
  margin-bottom:4px;white-space:nowrap}
.spg.spg-pixel .spg-stat-top span{gap:3px}
.spg.spg-pixel .spg-stat-top b{color:#fff6e2;font-size:11px}
.spg.spg-pixel .spg-eta{display:none}
.spg.spg-pixel .spg-track{
  height:5px;background:#130b06;border:1px solid #5a3a1e;border-radius:0;margin-top:1px;
  box-shadow:inset 0 1px 0 rgba(0,0,0,.8),inset 0 -1px 0 rgba(255,220,170,.08);overflow:hidden}
.spg.spg-pixel .spg-fill{border-radius:0;box-shadow:none}
.spg.spg-pixel .spg-fill.food{background:repeating-linear-gradient(90deg,#e8792b 0 6px,#f09340 6px 12px)}
.spg.spg-pixel .spg-fill.drink{background:repeating-linear-gradient(90deg,#3d8fbf 0 6px,#5aa8d0 6px 12px)}
/* 底部：柜台前的两块木按钮（不再是奶油卡片） */
.spg.spg-pixel .spg-actions{
  position:absolute;left:0;right:0;bottom:0;z-index:20;margin:0;padding:7px 10px 8px;
  background:
    repeating-linear-gradient(90deg,rgba(0,0,0,.16) 0 1px,transparent 1px 22px),
    linear-gradient(180deg,#4a2f18,#2b1c12 70%,#22140b);
  border-top:2px solid #6b4526;box-shadow:inset 0 1px 0 rgba(255,200,140,.22),0 -2px 0 rgba(0,0,0,.4);gap:8px}
.spg.spg-pixel .spg-btn{
  height:32px;border-radius:2px;border:2px solid #2b1c12;background:linear-gradient(180deg,#4a2f18,#33200f);
  color:#ffecc8;text-shadow:1px 1px 0 #1e120a;box-shadow:inset 0 2px 0 rgba(255,220,170,.18),0 3px 0 #170e07}
.spg.spg-pixel .spg-btn.pri{
  background:linear-gradient(180deg,#f0a03d,#d9761f);color:#3a1c06;text-shadow:1px 1px 0 rgba(255,236,200,.5)}
.spg.spg-pixel .spg-detailwrap{
  position:absolute;left:8px;right:8px;bottom:58px;z-index:18;margin:0}
.spg.spg-pixel .spg-detail{
  background:linear-gradient(180deg,#f3e3c6,#e0c9a4);border:2px solid #3f2712;border-radius:3px;
  box-shadow:0 3px 0 #2b1c12}
.spg.spg-pixel .spg-empty{
  position:absolute;inset:94px 8px 58px;z-index:15;margin:0;
  background:rgba(20,14,8,.9);border:2px solid #4a2f18;border-radius:3px;justify-content:center}
.spg.spg-pixel .spg-empty-t,.spg.spg-pixel .spg-empty-d{color:#ffecc8}

/* —— 详情浮层：点招牌时原地展开，场景不消失 —— */
.spg-detailwrap-float{position:absolute;left:8px;right:8px;bottom:74px;z-index:19}
.spg-detailwrap-float .spg-detail{box-shadow:0 4px 0 rgba(20,10,4,.5),0 0 0 2px #4a2f18}

/* —— 可访问性：焦点环 / 触摸目标 / 降动效 —— */
.spg-idlechip,.spg-undo,.spg-mini,.spg-away-x,.spg-exchange,.spg-milestone-ok{min-height:24px;min-width:24px}
.spg-quickfeed button{min-height:30px}
.spg button:focus-visible{outline:2px solid #c74f0d;outline-offset:2px;border-radius:8px}
.spg-slot:focus-visible,.spg-step:focus-visible{outline:2px solid #c74f0d;outline-offset:2px}
.spg-close:focus-visible,.spg-pin:focus-visible,.spg-dnd:focus-visible{outline:2px solid #7a3f10;outline-offset:2px}
@media (prefers-reduced-motion: reduce){
  .spg-fill,.spg-fill.low,.spg-idlechip,.spg-spark-bar,
  .spg-toastfixed,.spg-toast,.spg-undo,.spg-mini,.spg-slot,.spg-note{animation:none!important;transition:none!important;animation-delay:0s!important}
}

/* —— 头部缎带 —— */
.spg-head{position:relative;margin:0 0 11px;padding:9px 13px 15px;
  background:linear-gradient(180deg,#f9b169,#e8792b);
  clip-path:polygon(0 0,100% 0,100% 100%,50% 84%,0 100%);
  display:flex;align-items:center;justify-content:space-between;
  box-shadow:0 2px 6px rgba(180,90,20,.22)}
.spg-title{display:flex;align-items:center;gap:8px;font-size:13.5px;font-weight:800;letter-spacing:.7px;
  color:#fff;text-shadow:0 1px 2px rgba(150,60,0,.35)}
.spg-dot{width:21px;height:21px;border-radius:7px;display:flex;align-items:center;justify-content:center;font-size:12px;
  background:rgba(255,255,255,.26);box-shadow:inset 0 1px 0 rgba(255,255,255,.55)}
.spg-headright{display:flex;align-items:center;gap:6px}
.spg-badge{display:inline-flex;align-items:center;height:18px;padding:0 8px;border-radius:999px;
  font-size:10px;font-weight:800;letter-spacing:.4px;color:#a9571a;
  background:linear-gradient(180deg,#fffaf0,#ffeccd);border:1px solid rgba(255,255,255,.75);
  box-shadow:0 1px 2px rgba(120,60,10,.18)}
/* 状态徽章（P4）：好饱=橙 / 好饿=黄 / 好渴=蓝 / 昏迷=灰紫；ok 不渲染 */
.spg-badge.spg-mood{border:1px solid rgba(255,255,255,.85);color:#fff;text-shadow:0 1px 1px rgba(60,30,0,.35);
  box-shadow:0 1px 2px rgba(80,40,0,.22),inset 0 1px 0 rgba(255,255,255,.35)}
.spg-mood-full{background:linear-gradient(180deg,#f2a24a,#cf6a1c)}
.spg-mood-hungry{background:linear-gradient(180deg,#ffe07c,#e0ad25);color:#4a3208;text-shadow:0 1px 0 rgba(255,255,255,.45)}
.spg-mood-thirsty{background:linear-gradient(180deg,#82c9ef,#3888bd)}
.spg-mood-faint{background:linear-gradient(180deg,#c0b0da,#7b6899)}
/* 像素食堂标题栏窄：徽章缩一号，别把 10/12 和三个按钮挤出去 */
.spg.spg-pixel .spg-head .spg-badge{height:16px;padding:0 5px;font-size:9px;letter-spacing:.2px}
.spg.spg-pixel .spg-headright{gap:4px}
.spg-close{width:24px;height:24px;border-radius:999px;border:1.5px solid #fff;background:#fff;color:#8a4a12;display:flex;align-items:center;justify-content:center;cursor:pointer;transition:transform .1s}
.spg-close:hover{background:rgba(255,255,255,.38)}
.spg-close:active{transform:scale(.92)}


/* —— 状态条 —— */
.spg-stat{margin:0 13px 8px}
.spg-stat-top{display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;
  font-size:11px;font-weight:700;color:rgba(59,47,40,.68);letter-spacing:.3px}
.spg-stat-top span{display:inline-flex;align-items:center;gap:5px}
/* —— 饭点转盘 —— */
.spg-mealrow{margin:0 13px 9px}
.spg-mealtip{margin:0 13px 9px;padding:7px 10px;border-radius:11px;text-align:center;
  font-size:10.5px;font-weight:700;color:rgba(59,47,40,.72);
  background:rgba(120,85,55,.06);border:1px dashed rgba(120,85,55,.18)}
.spg-wheelwrap{display:flex;flex-direction:column;align-items:center;gap:5px;margin:0 13px 10px}
/* 中奖气泡：图 + 名字 + 稀有度 + 两个按钮 */
.spg-prize.on-wheel{position:relative;z-index:20;width:186px;min-height:186px;margin:0;padding:14px 10px 12px;
  display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px}
  background:linear-gradient(180deg,#fff8e8,#f2e3c6);
  border:2px solid #8a5a2b;border-radius:10px;
  box-shadow:0 6px 0 rgba(20,10,4,.45),inset 0 1px 0 #fff;
  display:flex;flex-direction:column;align-items:center;gap:6px}
.spg-prize-tail{position:absolute;left:50%;top:-9px;transform:translateX(-50%);
  width:16px;height:9px;background:#fff8e8;border-left:2px solid #8a5a2b;border-top:2px solid #8a5a2b;
  transform:translateX(-50%) rotate(45deg);border-radius:2px 0 0 0}
.spg-prize-pic{width:70px;height:70px;border-radius:8px;background:#fff;border:2px solid #d9b57e;
  display:flex;align-items:center;justify-content:center;overflow:hidden}
.spg-prize-pic img{width:100%;height:100%;object-fit:contain;padding:6px}
.spg-prize-info{text-align:center;line-height:1.3}
.spg-prize-name{font-size:14px;font-weight:900;color:#3a2410}
.spg-prize-meta{font-size:10px;font-weight:700;color:#8a5a2b;margin-top:1px}
.spg-prize-btns{display:flex;gap:6px;margin-top:2px}
.spg-prize-eat,.spg-prize-x{font-family:inherit;font-size:11px;font-weight:900;cursor:pointer;
  padding:4px 12px;border-radius:6px;border:2px solid #8a5a2b}
.spg-prize-eat{background:linear-gradient(180deg,#f0a03d,#d9761f);color:#3a1c06;
  box-shadow:inset 0 1px 0 rgba(255,244,220,.7),0 2px 0 #7a4210}
.spg-prize-x{background:#f2e3c6;color:#6b4526;box-shadow:0 2px 0 rgba(20,10,4,.2)}
.spg-prize-eat:active,.spg-prize-x:active{transform:translateY(1px)}

/* 转盘悬浮层：透明，不遮店 */
.spg.spg-pixel .spg-wheelwrap{position:absolute;left:0;right:0;top:54px;bottom:84px;z-index:16;margin:0;
  background:none;border:0;box-shadow:none;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px}.spg-wheelring.won{filter:brightness(.55) saturate(.85)}\n/* 转盘背板：一块钉在墙上的木板，转盘像被钉在板上 */
.spg-wheelboard{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;
  box-sizing:content-box;width:190px;padding:14px 13px;
  background:
    radial-gradient(circle at 0 0,rgba(46,25,10,.34),transparent 22px),
    radial-gradient(circle at 100% 0,rgba(46,25,10,.28),transparent 22px),
    radial-gradient(circle at 0 100%,rgba(46,25,10,.3),transparent 22px),
    radial-gradient(circle at 100% 100%,rgba(46,25,10,.34),transparent 22px),
    radial-gradient(circle at 9px 9px,#fff4d2 0 1.1px,#d8ae66 1.6px,#7c5327 2.8px,rgba(30,16,6,.6) 3.4px,transparent 3.8px),
    radial-gradient(circle at calc(100% - 9px) 9px,#fff4d2 0 1.1px,#d8ae66 1.6px,#7c5327 2.8px,rgba(30,16,6,.6) 3.4px,transparent 3.8px),
    radial-gradient(circle at 9px calc(100% - 9px),#fff4d2 0 1.1px,#d8ae66 1.6px,#7c5327 2.8px,rgba(30,16,6,.6) 3.4px,transparent 3.8px),
    radial-gradient(circle at calc(100% - 9px) calc(100% - 9px),#fff4d2 0 1.1px,#d8ae66 1.6px,#7c5327 2.8px,rgba(30,16,6,.6) 3.4px,transparent 3.8px),
    radial-gradient(ellipse 120px 30px at 24% 20%,rgba(122,76,36,.18),transparent 72%),
    radial-gradient(ellipse 90px 26px at 76% 78%,rgba(110,66,28,.16),transparent 72%),
    radial-gradient(ellipse 2.4px 1.8px at 88% 30%,rgba(66,38,14,.55) 0 60%,transparent 72%),
    linear-gradient(90deg,transparent calc(33.4% - .5px),rgba(58,34,14,.38) calc(33.4% - .5px) calc(33.4% + .5px),transparent calc(33.4% + .5px),transparent calc(66.6% - .5px),rgba(58,34,14,.38) calc(66.6% - .5px) calc(66.6% + .5px),transparent calc(66.6% + .5px)),
    repeating-linear-gradient(179deg,rgba(70,42,18,.16) 0 1px,transparent 1px 4px),
    repeating-linear-gradient(178.2deg,rgba(60,35,14,.08) 0 2px,transparent 2px 9px),
    repeating-linear-gradient(180.7deg,rgba(255,236,200,.1) 0 1px,transparent 1px 7px),
    linear-gradient(125deg,rgba(255,242,214,.22),rgba(255,242,214,0) 42%,rgba(50,28,10,.2)),
    linear-gradient(180deg,#bb8b52,#a97640 55%,#8f5d2d);
  border:2px solid #3a2412;border-radius:5px;
  box-shadow:inset 0 0 0 1px rgba(255,230,190,.35),inset 2px 0 0 rgba(255,235,200,.22),
    inset 0 -3px 5px rgba(50,28,10,.35),0 7px 13px rgba(10,6,2,.5),0 1px 0 rgba(0,0,0,.4)}
.spg-wheelboard:before{content:"";position:absolute;inset:3px;border-radius:3px;pointer-events:none;
  border:1px solid rgba(255,238,206,.3);
  box-shadow:0 0 0 1px rgba(58,34,14,.42),inset 0 0 12px rgba(40,22,8,.16)}

.spg-wheelring{position:relative;width:190px;height:190px;flex:0 0 auto;background:none;border:0;border-radius:0;box-shadow:none;
  filter:drop-shadow(0 4px 4px rgba(28,15,6,.38))}
.spg-wheeldisc{position:absolute;inset:0;background:none;border:0}
.spg-wheeldisc.spinning{transition:transform 1.8s cubic-bezier(.16,1,.3,1)}
/* 图标跟盘面一起转，但每个图标反向自转同样角度：静止时严格正向，旋转中不滞后 */
.spg-wheeldisc.spinning .spg-segpos{transition:transform 1.8s cubic-bezier(.16,1,.3,1)}
.spg-wheelfan{position:absolute;inset:0;border-radius:50%}
.spg-segwrap{position:absolute;inset:0;pointer-events:none}
.spg-segpos{position:absolute;left:50%;top:50%;
  width:28px;height:28px;display:flex;align-items:center;justify-content:center;
  background:radial-gradient(circle at 42% 30%,#fffdf7,#f8ead1 56%,#e7cfa8);
  border:1px solid #b28a58;border-radius:50%;
  box-shadow:0 2px 3px rgba(20,10,4,.3),inset 0 1px 1px rgba(255,255,255,.95),
    inset 0 -2px 3px rgba(150,105,60,.22),0 0 0 1px rgba(255,250,238,.35)}
.spg-segpos img{width:20px;height:20px;object-fit:contain}
.spg-pointer{position:absolute;left:50%;top:-15px;transform:translateX(-50%);width:18px;height:28px;
  z-index:6;clip-path:polygon(50% 100%,0 26%,17% 0,83% 0,100% 26%);
  background:
    linear-gradient(90deg,rgba(255,244,214,0) 36%,rgba(255,246,220,.45) 50%,rgba(255,244,214,0) 64%),
    linear-gradient(180deg,#d8b273 0 13%,#b98a4c 26%,#8f5f2f 64%,#5f3a1c 100%);
  box-shadow:inset 0 1px 0 rgba(255,240,206,.7),inset 1px 0 0 rgba(255,240,206,.24),
    inset -1px 0 0 rgba(50,26,8,.45),inset 0 -8px 10px rgba(50,26,8,.45);
  filter:drop-shadow(0 0 1px rgba(30,16,6,.95)) drop-shadow(0 3px 4px rgba(20,10,4,.5))}
.spg-pointer:before{content:"";position:absolute;left:50%;top:5px;width:6px;height:6px;
  transform:translateX(-50%) rotate(45deg);
  background:linear-gradient(135deg,#fff0c0,#d8ae63 45%,#9a6d29);
  box-shadow:0 1px 1px rgba(40,20,5,.55)}
.spg-hub{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);
  width:58px;height:58px;border-radius:50%;border:0;cursor:pointer;z-index:4;
  background:
    repeating-radial-gradient(circle at 50% 50%,rgba(112,68,30,.10) 0 1px,transparent 1px 4px),
    radial-gradient(circle at 37% 27%,#fdf0d0 0%,#f0d3a1 32%,#d4a56b 62%,#a9763c 100%);
  color:#2f1a0a;font-family:inherit;font-size:18px;font-weight:900;letter-spacing:1px;
  text-shadow:0 1px 0 rgba(255,246,222,.72),0 -1px 0 rgba(58,30,10,.35);
  box-shadow:
    inset 0 2px 2px rgba(255,248,230,.6),
    inset 0 -5px 8px rgba(80,45,15,.42),
    0 0 0 1.5px #4a2c14,
    0 0 0 3.5px #ecd08e,
    0 0 0 4.5px #3a2110,
    0 3px 7px rgba(10,6,2,.45);
  transition:transform .1s,filter .12s,box-shadow .1s}
.spg-hub:hover{filter:brightness(1.06)}
.spg-hub:active{transform:translate(-50%,-50%) translateY(1px) scale(.97);
  box-shadow:
    inset 0 4px 5px rgba(80,45,15,.5),
    inset 0 -2px 2px rgba(255,248,230,.35),
    0 0 0 1.5px #4a2c14,
    0 0 0 3.5px #ecd08e,
    0 0 0 4.5px #3a2110,
    0 1px 2px rgba(10,6,2,.4)}
.spg-hub.busy{filter:saturate(.9) brightness(.97)}
.spg-hub:disabled{cursor:default}
.spg-wheelfoot{position:relative;display:flex;align-items:center;justify-content:center;gap:9px;
  max-width:100%;padding:3px 17px;border-radius:4px;
  background:linear-gradient(180deg,#58391d,#37200f 62%,#241407);
  border:1px solid #150c05;
  box-shadow:inset 0 1px 0 rgba(255,228,184,.28),inset 0 -2px 3px rgba(0,0,0,.45),0 2px 6px rgba(0,0,0,.45)}
.spg-wheelfoot:before,.spg-wheelfoot:after{content:"";position:absolute;top:50%;width:4px;height:4px;
  transform:translateY(-50%) rotate(45deg);
  background:linear-gradient(135deg,#ffe9b4,#c39a52 55%,#8a6025);
  box-shadow:0 1px 1px rgba(0,0,0,.55)}
.spg-wheelfoot:before{left:6px}.spg-wheelfoot:after{right:6px}
.spg-wheelmsg{display:flex;flex-direction:column;align-items:center;gap:1px;line-height:1.25;font-size:11px;font-weight:800;color:#ffecc8;min-height:13px;line-height:13px;
  text-shadow:0 1px 1px rgba(8,4,1,.85);letter-spacing:.4px;white-space:nowrap}
.spg-wheelmsg.dim{color:rgba(255,236,200,.66);font-weight:600}
.spg-wheelclose{font-family:inherit;font-size:10px;font-weight:900;color:#3a2410;
  padding:1px 8px;border:1px solid #6b4526;border-radius:2px;
  background:linear-gradient(180deg,#f2d79f,#d6ac69 55%,#b8893f);cursor:pointer;letter-spacing:.5px;
  box-shadow:inset 0 1px 0 rgba(255,248,226,.7),0 1px 0 #3a2113;
  transition:filter .14s}
.spg-wheelclose:hover{filter:brightness(1.08)}
.spg-wheelclose:active{transform:translateY(1px);box-shadow:inset 0 1px 2px rgba(60,30,10,.4)}
.spg-stat-top b{font-weight:800;font-size:13px;color:#7a5a3c;font-variant-numeric:tabular-nums;
  text-shadow:0 1px 0 rgba(255,255,255,.7)}
.spg-track{height:10px;border-radius:999px;background:#ebdcc6;
  box-shadow:inset 0 2px 3px rgba(120,90,60,.35),0 1px 0 rgba(255,255,255,.7);overflow:hidden;position:relative}
.spg-fill{height:100%;border-radius:999px;position:relative;transition:width .32s cubic-bezier(.22,.9,.3,1)}
.spg-fill:after{content:"";position:absolute;left:2px;right:2px;top:1px;height:42%;border-radius:999px;
  background:linear-gradient(180deg,rgba(255,255,255,.6),rgba(255,255,255,0))}
.spg-fill.food{background:linear-gradient(180deg,#ffb470,#ef7e1e)}
.spg-fill.drink{background:linear-gradient(180deg,#7cc8f2,#2f7fc4)}
.spg-fill.low{background:linear-gradient(180deg,#ff8a72,#d62f2f);animation:spgPulse 1.1s ease-in-out infinite}
@keyframes spgPulse{0%,100%{filter:brightness(1)}50%{filter:brightness(1.18)}}

/* —— 道具格 —— */
.spg-gridwrap{margin:10px 13px;padding:5px;border-radius:14px;background:linear-gradient(180deg,rgba(255,255,255,.42),rgba(255,255,255,.16));box-shadow:inset 0 2px 6px rgba(120,90,60,.14)}
.spg-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}
.spg-slot{position:relative;aspect-ratio:1/1;border-radius:13px;cursor:pointer;padding:0;
  display:grid;place-items:center;overflow:visible;
  background:#fbf7ef;border:1px solid #e7dccb;
  box-shadow:inset 0 -3px 6px rgba(120,90,60,.10);
  transition:transform .13s cubic-bezier(.2,.9,.3,1.5),box-shadow .13s,background .15s,border-color .15s}
.spg-slot img{width:84%;height:84%;object-fit:contain;filter:drop-shadow(0 2px 3px rgba(60,40,25,.22));pointer-events:none}
.spg-slot:after{content:"";position:absolute;left:-30%;top:-60%;width:70%;height:180%;pointer-events:none;
  background:linear-gradient(105deg,rgba(255,255,255,0) 38%,rgba(255,255,255,.5) 50%,rgba(255,255,255,0) 62%);
  transform:rotate(8deg);opacity:0;transition:opacity .18s}
.spg-slot:hover{transform:translateY(-2px);box-shadow:inset 0 -3px 6px rgba(120,90,60,.10),0 8px 16px rgba(60,40,25,.20)}
.spg-slot:hover:after{opacity:1}
.spg-slot:active{transform:translateY(-1px) scale(.96)}
.spg-slot.rare{border-color:#8ec1ea;background:linear-gradient(180deg,#fbfdff,#eef6fd)}
.spg-slot.epic{border-color:#c4a6e8;background:linear-gradient(180deg,#fdfbff,#f4eefc)}
.spg-slot.legendary{border-color:#e3ae36;background:linear-gradient(180deg,#fffdf3,#fdf4dc)}
.spg-slot.legendary .spg-count{background:#fffdf6;border-color:rgba(200,160,60,.55);color:#8a5a10}
.spg-slot.sel{outline:2px solid #ee8a3c;outline-offset:3px;transform:translateY(-2px) scale(1.04)}
.spg-slot.sel:hover{transform:translateY(-3px) scale(1.04)}
.spg-slot.empty{cursor:default;border:2px solid #eadfcf;box-shadow:none;
  background:repeating-linear-gradient(45deg,#faf5ec 0 6px,#f5ecdc 6px 12px)}
.spg-slot.empty:before{content:'+';position:absolute;inset:0;display:grid;place-items:center;
  font-size:16px;font-weight:700;color:rgba(150,120,90,.22)}
.spg-slot.empty:after{display:none}
.spg-count{position:absolute;right:-3px;bottom:-3px;padding:1px 5px;font-weight:800;font-size:11px;line-height:1.3;color:#7a5410;background:#fffdf6;border:1px solid rgba(160,120,60,.35);border-radius:999px;box-shadow:0 1px 3px rgba(90,60,30,.2)}

.spg-slot.pop{animation:spgPop .18s cubic-bezier(.2,.8,.4,1) both}
@keyframes spgPop{from{opacity:0;transform:translateY(6px) scale(.92)}to{opacity:1;transform:none}}

/* —— 详情卡 —— */
/* —— 轻提示 / 引导 / 投放遮罩 —— */
.spg-toast{margin:9px 13px 0;padding:6px 10px;border-radius:10px;text-align:center;
  font-size:11px;font-weight:700;color:#2f7e3d;background:rgba(47,158,68,.10);
  border:1px solid rgba(47,158,68,.22);animation:spgIn .16s ease-out}
.spg-guide{margin:0 13px 10px;padding:9px 11px;border-radius:12px;line-height:1.6;
  font-size:10.5px;color:#6b5747;background:linear-gradient(180deg,#fffdf5,#fbf3e3);
  border:1px solid rgba(200,160,60,.30);box-shadow:inset 0 1px 0 #fff}
.spg-guide-t{font-size:11.5px;font-weight:800;color:#8a4b12;margin-bottom:4px}
.spg-guide-ok{margin-top:7px;width:100%;height:26px;border-radius:9px;cursor:pointer;
  border:1px solid rgba(200,160,60,.45);background:linear-gradient(180deg,#ffe6b0,#f7cf6b);
  color:#6b4708;font-family:inherit;font-size:11px;font-weight:800}
.spg-guide-ok:hover{filter:brightness(1.04)}
.spg-place{position:fixed;inset:0;z-index:2147483000;cursor:crosshair;background:rgba(0,0,0,.02)}
/* 注意：投放提示只有「桌面浮层」这一份样式（见文件后段 .spg-placehint）。
   这里曾经还留着一份 position:absolute;top:18px 的旧定义：两条规则叠加后
   元素同时有 top 和 bottom，被拉成整屏高的「巨大气泡」——别再重复定义。 */
.spg-placecancel{padding:2px 10px;border-radius:999px;border:1px solid rgba(255,255,255,.5);
  background:rgba(255,255,255,.16);color:#fff;font-family:inherit;font-size:12px;cursor:pointer}
.spg-placecancel:hover{background:rgba(255,255,255,.3)}
.spg-mealeta{margin-top:5px;font-size:10px;color:rgba(59,47,40,.72);text-align:center;line-height:1.4}

/* —— 空闲入口角标 / 奖励卡 —— */
.spg-idlechip.meal{background:linear-gradient(180deg,#8fd07a,#4fa83c);box-shadow:0 3px 9px rgba(79,168,60,.35),inset 0 1px 0 rgba(255,255,255,.45)}
.spg-idlechip{position:fixed;z-index:2147483000;pointer-events:auto;cursor:pointer;border:none;
  display:inline-flex;align-items:center;gap:4px;padding:3px 9px;border-radius:999px;
  font-family:inherit;font-size:11px;font-weight:800;color:#fff;
  background:linear-gradient(180deg,#ffa04e,#e8792b);
  box-shadow:0 3px 9px rgba(232,89,12,.35),inset 0 1px 0 rgba(255,255,255,.45);
  animation:spgNudge 2.4s ease-in-out infinite}
.spg-idlechip:hover{filter:brightness(1.05)}
.spg-idlechip-ico{font-size:12px;line-height:1}
@keyframes spgNudge{0%,100%{transform:translate(-50%,-100%) translateY(0)}50%{transform:translate(-50%,-100%) translateY(-3px)}}

/* —— 弱化按钮 / 快捷喂食 —— */
.spg-linkbtn{flex:0 0 auto;min-width:56px;height:36px;border-radius:12px;cursor:pointer;
  border:1px dashed rgba(120,85,55,.28);background:transparent;color:rgba(90,70,54,.72);
  font-family:inherit;font-size:11.5px;font-weight:700;padding:0 8px;
  transition:background .12s,color .12s,border-color .12s}
.spg-linkbtn:hover{background:rgba(120,85,55,.07);color:#8a5a30}
.spg-linkbtn.danger{border-style:solid;border-color:#d64545;color:#fff;background:linear-gradient(180deg,#e9605c,#d64545)}
.spg-quickfeed{display:flex;align-items:center;gap:6px;margin:8px 13px 0;padding:5px 10px;
  border-radius:10px;cursor:pointer;font-family:inherit;font-size:11px;font-weight:700;
  color:#6b5747;border:1px solid rgba(120,85,55,.18);background:rgba(255,255,255,.5)}
.spg-quickfeed:hover{background:#fff;border-color:rgba(120,85,55,.32)}
.spg-quickfeed-n{color:rgba(59,47,40,.72);font-weight:600}

/* —— 空食堂引导 —— */
.spg-empty{margin:0 13px 10px;padding:16px 12px;border-radius:14px;text-align:center;
  background:linear-gradient(180deg,#fffdf7,#f9f0e1);border:1px dashed rgba(150,120,90,.35)}
.spg-empty-emoji{font-size:26px;line-height:1;margin-bottom:6px;opacity:.85}
.spg-empty-t{font-size:12.5px;font-weight:800;color:#6b5747;margin-bottom:3px}
.spg-empty-d{font-size:10.5px;color:rgba(59,47,40,.74);line-height:1.5}
.spg-empty-btn{margin-top:9px;height:28px;padding:0 14px;border-radius:999px;cursor:pointer;
  border:1px solid #c74f0d;color:#fff;font-family:inherit;font-size:11px;font-weight:800;
  background:linear-gradient(180deg,#ffa04e,#e8792b);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.45),0 2px 6px rgba(232,89,12,.3)}
.spg-empty-btn:hover{filter:brightness(1.05)}

/* —— 图鉴：剪影 / NEW / 图例 —— */
.spg-slot.locked{background:rgba(255,255,255,.35);border:1px dashed rgba(150,120,90,.35);box-shadow:none;cursor:pointer}
.spg-slot.locked .spg-slot-emoji{font-size:22px;line-height:1;filter:grayscale(1);opacity:.28}
.spg-slot.locked.seen .spg-slot-emoji{opacity:.45}
.spg-slot.locked.sel{outline:2px solid #ee8a3c;outline-offset:3px}
.spg-slot-q{position:absolute;right:5px;bottom:4px;font-size:10.5px;font-weight:800;color:rgba(150,120,90,.6)}
.spg-new{position:absolute;left:-4px;top:-5px;padding:1px 4px;border-radius:5px;font-size:9.5px;font-weight:800;
  color:#fff;background:linear-gradient(180deg,#ff6b6b,#e03131);box-shadow:0 1px 3px rgba(200,40,40,.4);letter-spacing:.4px}
.spg-legend{display:flex;gap:9px;justify-content:center;margin:5px 13px 0;padding-top:7px;border-top:1px solid rgba(120,85,55,.14);font-size:11px;color:rgba(59,47,40,.7)}
.spg-legend-i{display:inline-flex;align-items:center;gap:3px;font-weight:700}
.spg-legend-dot{width:7px;height:7px;border-radius:50%;display:inline-block}
.spg-legend-dot.common{background:#b0a79c}
.spg-legend-dot.rare{background:#5ba3e0}
.spg-legend-dot.epic{background:#a678d8}
.spg-legend-dot.legendary{background:#e3ae36}

/* —— 全局浮动提示（两个面板都能看到） —— */
.spg-toastfixed{position:fixed;left:50%;bottom:26px;transform:translateX(-50%);z-index:2147483001;
  max-width:280px;padding:7px 14px;border-radius:999px;text-align:center;
  font-family:"Microsoft YaHei UI","Segoe UI",sans-serif;font-size:11.5px;font-weight:700;
  color:#2f7e3d;background:rgba(255,255,255,.96);border:1px solid rgba(47,158,68,.30);
  box-shadow:0 6px 18px rgba(40,25,15,.18);animation:spgToastIn .18s ease-out}
@keyframes spgToastIn{from{opacity:0;transform:translateX(-50%) translateY(6px)}to{opacity:1;transform:translateX(-50%) translateY(0)}}
/* 投放态提示：面板已收起，提示要独立浮在桌面上（否则跟着面板一起消失） */
.spg-placehint{position:fixed;left:50%;bottom:26px;top:auto;right:auto;width:auto;height:auto;transform:translateX(-50%);z-index:2147483002;
  max-width:300px;padding:7px 14px;border-radius:999px;text-align:center;pointer-events:none;
  font-family:"Microsoft YaHei UI","Segoe UI",sans-serif;font-size:11.5px;font-weight:800;
  color:#7a3d06;background:rgba(255,247,231,.97);border:1px solid rgba(200,150,80,.55);
  box-shadow:0 6px 18px rgba(40,25,15,.20)}
.spg-chip.legendary{background:linear-gradient(180deg,#f7cf6b,#d19712);color:#4a3200}

.spg-quickfeed-row{display:flex;gap:6px;margin:8px 13px 0}
.spg-quickfeed-row .spg-quickfeed{margin:0;flex:1;justify-content:center;padding:5px 8px;gap:7px;min-width:0}
.spg-quickfeed-n{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
/* —— 监督语状态条 —— */
.spg-supervise{display:flex;align-items:center;gap:6px;margin:9px 13px 0;padding:5px 8px;border-radius:9px;
  background:rgba(120,85,55,.06);font-size:10px;color:rgba(59,47,40,.55)}
.spg-supervise-t{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.spg-supervise-btn{flex:0 0 auto;padding:2px 8px;border-radius:999px;cursor:pointer;font-family:inherit;
  font-size:11px;font-weight:800;color:#8a5a30;background:rgba(255,255,255,.7);
  border:1px solid rgba(120,85,55,.22)}
.spg-supervise-btn.on{color:#5a6b8a;border-color:rgba(90,107,138,.35);background:rgba(90,107,138,.10)}

/* —— 钉住 / 撤销条 —— */
.spg-pin,.spg-dnd,.spg-close{width:24px;height:24px;border-radius:999px;border:1.5px solid #fff;background:rgba(255,255,255,.92);color:#8a4a12;cursor:pointer;display:flex;align-items:center;justify-content:center;margin:0;padding:0;box-shadow:0 1px 3px rgba(120,60,10,.22)}
.spg-pin.on,.spg-dnd.on{background:#fff;border-color:#fff;box-shadow:0 0 0 2px rgba(255,255,255,.5)}
.spg-undo{position:fixed;left:50%;bottom:26px;transform:translateX(-50%);z-index:2147483002;
  display:flex;align-items:center;gap:10px;padding:7px 12px;border-radius:999px;
  font-family:"Microsoft YaHei UI","Segoe UI",sans-serif;font-size:11.5px;font-weight:700;
  color:#6b5747;background:rgba(255,255,255,.97);border:1px solid rgba(120,85,55,.22);
  box-shadow:0 6px 18px rgba(40,25,15,.18);animation:spgToastIn .18s ease-out}
.spg-undo-btn{padding:3px 10px;border-radius:999px;cursor:pointer;font-family:inherit;
  font-size:11px;font-weight:800;color:#fff;border:none;
  background:linear-gradient(180deg,#ffa04e,#e8792b);box-shadow:0 2px 6px rgba(232,89,12,.3)}
.spg-undo-btn:hover{filter:brightness(1.05)}

/* —— 最近获得 —— */
.spg-hist{display:flex;align-items:center;gap:5px;margin:6px 13px 0;font-size:11px;color:rgba(59,47,40,.72)}
.spg-hist-t{font-weight:700}
.spg-hist-i{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;
  border-radius:5px;background:rgba(255,255,255,.6);border:1px solid rgba(120,85,55,.14)}

/* —— 暂停横幅 —— */
.spg-resume{display:flex;align-items:center;justify-content:center;gap:8px;margin:0 13px 9px;
  padding:6px 10px;border-radius:11px;font-size:11px;font-weight:700;color:#6b5747;
  background:linear-gradient(180deg,#f4f1ee,#ece7e1);border:1px solid rgba(120,85,55,.18)}
.spg-resume-btn{padding:3px 12px;border-radius:999px;border:none;cursor:pointer;font-family:inherit;
  font-size:11px;font-weight:800;color:#fff;background:linear-gradient(180deg,#ffa04e,#e8792b);
  box-shadow:0 2px 6px rgba(232,89,12,.3)}

/* —— 合成 / 成就 —— */
.spg-exchange{margin-top:6px;padding:3px 9px;border-radius:9px;cursor:pointer;font-family:inherit;
  font-size:10px;font-weight:800;color:#7a5410;background:linear-gradient(180deg,#fdf3d5,#f7e2b3);
  border:1px solid rgba(200,160,60,.45)}
.spg-exchange:hover{filter:brightness(1.04)}
.spg-achieve{margin:0 13px 10px;padding:10px 12px;border-radius:13px;text-align:center;
  background:linear-gradient(180deg,#fff8e6,#fdeecb);border:1px solid rgba(217,160,33,.45);
  box-shadow:0 4px 12px rgba(217,160,33,.18)}
.spg-achieve-t{font-size:12.5px;font-weight:800;color:#8a5a10;margin-bottom:4px}
.spg-achieve-d{font-size:10.5px;color:rgba(90,70,30,.7);line-height:1.5}
.spg-achieve-ok{margin-top:8px;padding:3px 14px;border-radius:999px;cursor:pointer;font-family:inherit;
  font-size:11px;font-weight:800;color:#4a3200;border:1px solid rgba(200,160,60,.5);
  background:linear-gradient(180deg,#f7cf6b,#e0b23c)}

/* —— 合成行 / 保底 —— */
.spg-exrow{display:flex;align-items:center;gap:8px;margin:0 13px 9px}
.spg-exnote{font-size:11px;color:rgba(59,47,40,.72)}
.spg-pity{margin:6px 13px 0;font-size:11px;color:rgba(200,120,20,.75);font-weight:700}

.spg-detailback{position:absolute;left:-4px;top:-6px;width:22px;height:22px;border-radius:999px;
  border:1px solid rgba(140,90,40,.28);background:#fff;color:#8a5a10;font-family:inherit;font-size:14px;font-weight:800;
  line-height:1;cursor:pointer;display:flex;align-items:center;justify-content:center;z-index:2}
.spg-detailwrap{margin:8px 8px 0;flex:0 0 auto}
.spg-detail{position:relative;display:flex;gap:11px;align-items:center;margin:0 13px;padding:10px;
  border-radius:14px;background:linear-gradient(180deg,#fffdf7,#f8eee0);
  border:1px solid rgba(120,85,55,.18);
  box-shadow:inset 0 1px 0 #fff,0 2px 6px rgba(60,40,25,.09)}
.spg-ribbon{position:absolute;top:-1px;left:10px;padding:2px 9px;border-radius:0 0 8px 8px;
  font-size:10.5px;font-weight:800;letter-spacing:.6px;color:#fff;
  background:linear-gradient(180deg,#bcb3a8,#8f857b);box-shadow:0 2px 4px rgba(0,0,0,.16)}
.spg-ribbon.rare{background:linear-gradient(180deg,#7cbdf0,#3b82c4)}
.spg-ribbon.epic{background:linear-gradient(180deg,#b98ce6,#8b56c9)}
.spg-ribbon.legendary{background:linear-gradient(180deg,#f7cf6b,#d19712);color:#4a3200}
.spg-frame{width:56px;height:56px;border-radius:13px;flex:0 0 auto;
  display:grid;place-items:center;background:radial-gradient(120% 120% at 50% 0%,#fff,#f7efe4);
  border:1px solid #dbcfc0;box-shadow:inset 0 2px 6px rgba(60,40,25,.14)}
.spg-frame img{width:46px;height:46px;object-fit:contain;filter:drop-shadow(0 2px 3px rgba(60,40,25,.18))}
.spg-name{font-size:15.5px;font-weight:800;color:#33291f;line-height:1.15;letter-spacing:.3px;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:5px}
.spg-chips{display:flex;gap:6px;margin-top:5px;flex-wrap:wrap;align-items:center}
.spg-chip{font-size:10px;font-weight:800;padding:2px 8px;border-radius:999px;color:#fff;letter-spacing:.4px;
  box-shadow:inset 0 1px 0 rgba(255,255,255,.35)}
.spg-chip.ghost{background:rgba(120,85,55,.12);color:#6b5747;box-shadow:none}
.spg-effect{font-size:11px;color:#6b5747}
.spg-effpill{display:inline-flex;align-items:center;gap:5px;padding:2px 8px;border-radius:999px;
  font-size:11px;font-weight:800;color:#fff;background:linear-gradient(180deg,#ffa054,#e8590c);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.35)}
.spg-effpill.drink{background:linear-gradient(180deg,#6fc0f0,#2f7fc4)}

.spg-hint{margin:0 13px;padding:18px 6px;text-align:center;font-size:11.5px;color:rgba(59,47,40,.46);line-height:1.6}

/* —— 按钮托盘 —— */
.spg-actions{display:flex;gap:8px;margin:10px 13px 0;padding-top:9px;border-top:1px solid rgba(120,85,55,.12)}
.spg-btn{position:relative;flex:1;height:36px;border-radius:12px;border:1px solid rgba(120,85,55,.26);cursor:pointer;
  background:linear-gradient(180deg,#fffdf9,#f2e6d6);color:#5a4636;font-family:inherit;font-size:12.5px;font-weight:800;
  letter-spacing:.3px;box-shadow:inset 0 1px 0 rgba(255,255,255,.9),0 2px 5px rgba(60,40,25,.12);
  display:flex;align-items:center;justify-content:center;gap:6px;overflow:hidden;
  transition:transform .09s,box-shadow .13s,filter .13s}
.spg-btn.primary{flex:1.55;border-color:#c74f0d;color:#fff;background:linear-gradient(180deg,#ffa04e,#e8792b);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.5),0 3px 9px rgba(232,89,12,.36)}
.spg-btn:before{content:"";position:absolute;left:0;right:0;top:0;height:50%;pointer-events:none;
  background:linear-gradient(180deg,rgba(255,255,255,.5),rgba(255,255,255,0))}
.spg-btn:hover{filter:brightness(1.04)}
.spg-btn.primary:active{transform:translateY(2px);box-shadow:0 1px 0 #b85a12}
.spg-btn:disabled{opacity:.42;cursor:default;transform:none;filter:none;box-shadow:none}
.spg-note{margin:8px 13px 0;font-size:11px;color:#d62f2f;text-align:center;line-height:1.4}
.spg-foot{margin:9px 13px 0;font-size:11px;color:rgba(59,47,40,.66);text-align:center}

/* —— 番茄钟 —— */
.spg-big{text-align:center;font-variant-numeric:tabular-nums;font-weight:800;letter-spacing:2px;
  font-size:36px;line-height:1.08;margin:2px 0 10px;text-shadow:0 1px 0 rgba(255,255,255,.8)}
.spg-big.idle{color:#a2520f}
.spg-big.focus{color:#c2450a}
.spg-big.break{color:#2f9e44}
.spg-big.pausd{color:#7d7168}
.spg-stepper{display:flex;align-items:center;justify-content:center;gap:12px;margin:10px 0 12px}
.spg-step{width:32px;height:32px;border-radius:11px;border:1px solid rgba(120,85,55,.26);cursor:pointer;
  background:linear-gradient(180deg,#fffdf9,#f2e6d6);font-size:16px;font-weight:800;color:#5a4636;font-family:inherit;
  box-shadow:inset 0 1px 0 rgba(255,255,255,.9),0 2px 5px rgba(60,40,25,.12)}
.spg-step:active{transform:translateY(1px)}
.spg-stepval{font-size:24px;font-weight:800;color:#33291f;min-width:84px;text-align:center;font-variant-numeric:tabular-nums}
.spg-dial{width:118px;height:118px;border-radius:50%;margin:4px auto 12px;padding:7px;position:relative;
  background:conic-gradient(var(--dial,#e8590c) calc(var(--p,0)*1%),rgba(120,85,55,.13) 0);
  box-shadow:0 3px 10px rgba(60,40,25,.14),inset 0 1px 0 rgba(255,255,255,.7)}
.spg-dial-in{width:100%;height:100%;border-radius:50%;display:flex;align-items:center;justify-content:center;
  background:radial-gradient(120% 120% at 50% 0%,#fffdf8,#f7ecdc);
  box-shadow:inset 0 3px 8px rgba(60,40,25,.14)}
.spg-dial .spg-big{margin:0;font-size:27px;letter-spacing:1px}
.spg-dial.break{--dial:#2f9e44}
.spg-dial.pausd{--dial:#9c8f86}

/* —— 收起态胶囊 —— */
.spg-mini{position:fixed;z-index:2147483000;pointer-events:auto;cursor:pointer;border:none;border-radius:999px;
  padding:2px 10px;display:inline-flex;align-items:center;gap:3px;font-family:inherit;font-size:12px;font-weight:800;
  font-variant-numeric:tabular-nums;color:#fff;
  box-shadow:0 3px 10px rgba(0,0,0,.24),inset 0 1px 0 rgba(255,255,255,.40);transition:transform .1s}
.spg-mini:hover{transform:translateY(-1px)}
.spg-mini.focus{background:linear-gradient(180deg,#ffa054,#e8590c)}
.spg-mini.break{background:linear-gradient(180deg,#63cd79,#2f9e44)}
.spg-mini.pausd{background:linear-gradient(180deg,#aea197,#7d7168)}

/* ══════════ 食堂页签 + 委托布告栏 + 对话纸 ══════════ */
/* 委托 / 日记页签共用同一套木框面板（320 宽，高度由 root() 的内联样式决定）。 */
/* 日记只是把中间的木牌布告栏换成一整页牛皮纸：壳子同源，内容更素（DIARY-DESIGN §8）。 */
.spg.spg-quests,.spg.spg-diary{
  padding:0;overflow:hidden;border:2px solid #2c1a0e;border-radius:10px;
  background:linear-gradient(180deg,#5b3721,#432614 40%,#3a2113);
  box-shadow:0 18px 30px rgba(0,0,0,.5),inset 0 1px 0 rgba(255,220,170,.25);
  /* 只过渡高度/left：宽度若也做 .12s，无头 Chrome 在虚拟时间下会把 getBoundingClientRect
     卡在过渡起点（280），「扩建到 320」的断言就永远红。宽度直接跳变，视觉上反而更干脆。 */
  transition:height .12s,left .12s}
.spg.spg-quests .spg-head,.spg.spg-diary .spg-head{
  position:relative;margin:0;padding:9px 11px 10px;clip-path:none;
  background:linear-gradient(180deg,#7a4f2c,#5a3520 62%,#4a2b18);
  border-bottom:2px solid #2c1a0e;
  box-shadow:inset 0 1px 0 #a8713e,0 3px 0 rgba(0,0,0,.4)}
.spg.spg-quests .spg-title,.spg.spg-diary .spg-title{color:#ffeccb;text-shadow:1px 1px 0 #2c1a0e;font-size:13px;letter-spacing:.6px}
.spg.spg-quests .spg-head .spg-badge,.spg.spg-diary .spg-head .spg-badge{
  height:16px;padding:0 6px;font-size:9px;letter-spacing:.2px;
  background:#f0dcc0;border:2px solid #3f2712;color:#3a2410;border-radius:3px;
  text-shadow:none;box-shadow:inset 0 -2px 0 rgba(120,80,40,.35)}
.spg.spg-quests .spg-pin,.spg.spg-quests .spg-dnd,.spg.spg-quests .spg-close,
.spg.spg-diary .spg-pin,.spg.spg-diary .spg-dnd,.spg.spg-diary .spg-close{
  width:24px;height:24px;border-radius:3px;border:2px solid #2b1c12;
  background:linear-gradient(180deg,#d9b57e,#b78d55);
  box-shadow:inset 0 2px 0 rgba(255,240,210,.6),0 2px 0 #3a2113;color:#3a2113}
.spg.spg-quests .spg-pin.on,.spg.spg-quests .spg-dnd.on,
.spg.spg-diary .spg-pin.on,.spg.spg-diary .spg-dnd.on{background:linear-gradient(180deg,#ffd98a,#e8a63c)}
.spg.spg-quests .spg-offline,.spg.spg-diary .spg-offline{
  margin:7px 10px 0;color:#ffe2a8;background:rgba(255,196,120,.16);
  border:1px solid rgba(240,190,120,.35)}

/* 页签条：三枚木牌等宽。食堂页签里绝对定位挂在标题栏下沿，不占场景坐标。 */
.spg-tabs{display:flex;gap:4px;position:relative;z-index:22;flex:0 0 auto}
.spg.spg-pixel .spg-tabs{position:absolute;left:10px;right:10px;top:33px;margin:0;justify-content:center;pointer-events:none}
.spg.spg-quests .spg-tabs,.spg.spg-diary .spg-tabs{margin:8px 10px 0}
.spg-tab{
  /* 三块均分整条页签栏（flex:1 1 0）：320 面板内容宽 300px，每块约 96px。
     等宽比「按字数取宽」更稳。box-sizing 必须显式给，因为 .spg 没有全局 border-box。 */
  box-sizing:border-box;flex:1 1 0;width:auto;min-width:0;justify-content:center;
  white-space:nowrap;
  pointer-events:auto;height:20px;padding:0 6px;border:1px solid #2c1a0e;border-bottom:0;
  border-radius:4px 4px 0 0;cursor:pointer;font-family:inherit;font-size:10px;font-weight:900;letter-spacing:1px;
  color:#c9a875;background:linear-gradient(180deg,#4c2d18,#3a2113);
  box-shadow:inset 0 1px 0 rgba(255,220,170,.18);
  display:inline-flex;align-items:center;gap:5px;transition:filter .12s,transform .08s}
.spg-tab:hover{filter:brightness(1.1)}
.spg-tab:active{transform:translateY(1px)}
.spg-tab.on{
  color:#3a2410;background:linear-gradient(180deg,#f6e2b8,#e3c692);border-color:#8d6a3a;
  box-shadow:inset 0 1px 0 #fff8e8,0 -1px 0 rgba(0,0,0,.18)}
.spg-tab-badge{
  min-width:13px;height:13px;padding:0 3px;border-radius:7px;background:#c0392b;color:#fff;
  border:1px solid #7a1f16;font-size:8px;line-height:11px;text-align:center;letter-spacing:0;
  box-shadow:0 1px 0 rgba(0,0,0,.35)}

/* 布告栏：只有纸条区滚动；标题与 footer 固定在板内，三张永远完整可见。 */
.spg.spg-quests .spg-board{flex:0 1 auto;min-height:0}
.spg-board{
  display:flex;flex-direction:column;flex:0 1 auto;min-height:0;max-height:100%;overflow:hidden;
  background:
    radial-gradient(90% 60% at 50% 0%,rgba(255,220,160,.10),transparent 70%),
    repeating-linear-gradient(180deg,rgba(0,0,0,.14) 0 1px,transparent 1px 9px),
    repeating-linear-gradient(90deg,rgba(0,0,0,.10) 0 1px,transparent 1px 34px),
    linear-gradient(180deg,#6b4226,#4d2c18 55%,#3f2313)}
/* 有展开的对话纸时才把板撑满；普通三张纸条按内容高度收，footer 紧跟最后一张。 */
.spg.spg-quests-expanded .spg-board{flex:1 1 auto}
.spg-board-scroll{
  flex:0 1 auto;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:7px;
  padding:4px 10px 8px;overscroll-behavior:contain}
.spg.spg-quests-expanded .spg-board-scroll{flex:1 1 auto}
.spg-board-scroll-empty{justify-content:center}
/* 布告栏底部的窄木边条：和食堂底部操作栏同一套木纹，避免纸板直接切到面板边缘 */
.spg-questbar{
  flex:0 0 10px;height:10px;border-top:2px solid #2c1a0e;
  background:repeating-linear-gradient(90deg,rgba(0,0,0,.16) 0 1px,transparent 1px 22px),
    linear-gradient(180deg,#4a2b18,#38200f);
  box-shadow:inset 0 1px 0 rgba(255,220,170,.18);pointer-events:none}
.spg-board-head{display:flex;align-items:center;gap:6px;flex:0 0 auto;padding:8px 10px 2px}
.spg-board-lbl{font-size:9.5px;font-weight:900;letter-spacing:3px;color:#e8cfa4;text-shadow:0 1px 0 rgba(0,0,0,.6)}
.spg-board-cnt{
  margin-left:auto;font-size:9px;font-weight:800;color:#c9a875;
  border:1px solid #7a5636;border-radius:2px;padding:1px 6px;background:rgba(0,0,0,.18)}
.spg-board-foot{
  flex:0 0 auto;padding:5px 10px 7px;text-align:center;font-size:8.5px;color:#a9927a;letter-spacing:.4px;
  border-top:1px solid rgba(0,0,0,.18);background:rgba(0,0,0,.05)}
.spg-board-empty{
  flex:1 1 auto;display:flex;flex-direction:column;align-items:center;justify-content:center;
  gap:5px;padding:14px 8px;text-align:center}
.spg-board-emoji{font-size:34px;line-height:1;filter:drop-shadow(0 3px 3px rgba(0,0,0,.35))}
.spg-board-t{font-size:12.5px;font-weight:900;color:#ffecc8;text-shadow:1px 1px 0 #2c1a0e;letter-spacing:.4px}
.spg-board-d{font-size:10px;line-height:1.6;color:#c9b295}

/* 日记：一页一天。没有布告栏、没有奖励、没有按钮栏——只有一张纸（DIARY-DESIGN §8）。
   日期刻度极小、铅笔灰；正文按段渲染（.spg-diary-p，一个 block 一段），
   段间靠 0.6em 的 margin 撑开，不用空行；空页就真的什么都不写。 */
.spg-diary-page{flex:1 1 auto;min-height:0;display:flex;padding:0 10px 10px}
.spg-diary-paper{
  position:relative;flex:1 1 auto;min-height:0;display:flex;flex-direction:column;
  padding:9px 24px 26px;border:1px solid #b99b62;border-radius:2px;
  background:linear-gradient(160deg,#fdf6e6,#f3e4c3 70%,#ecd9b2);
  box-shadow:0 3px 6px rgba(20,10,2,.45),inset 0 1px 0 #fff,inset 0 0 22px rgba(150,110,60,.10);
  overflow:hidden}
.spg-diary-date{flex:0 0 auto;text-align:center;font-size:9px;font-weight:700;letter-spacing:1.5px;
  color:#9a8f80;font-variant-numeric:tabular-nums;user-select:none}
.spg-diary-writing{flex:0 0 auto;margin-top:8px;font-size:10.5px;color:#9a9188;letter-spacing:.4px}
.spg-diary-body{flex:1 1 auto;min-height:0;margin-top:12px;overflow-y:auto;scrollbar-width:none;
  word-break:break-word;
  font-family:"KaiTi","STKaiti","Microsoft YaHei UI",serif;font-size:13px;line-height:2;color:#5b5349}
.spg-diary-body::-webkit-scrollbar{width:0;height:0}
/* 写好的正文淡入（DIARY-DESIGN §8）：只在"本次打开期间刚生成"时挂 .spg-diary-fresh，
   200ms 透明度过渡，别让字"啪"地跳出来；服务端预生成好的页打开即见，不重演。 */
@keyframes spg-diary-fadein{from{opacity:0}to{opacity:1}}
.spg-diary-body.spg-diary-fresh{animation:spg-diary-fadein .2s ease-out both}
/* 一段一行：首行不缩进，段间 0.6em；行高沿用纸面的 line-height:2，不另起一套。 */
.spg-diary-p{margin:0 0 0.6em;text-indent:0}
.spg-diary-p:last-child{margin-bottom:0}
.spg-diary-arrow{position:absolute;bottom:3px;width:22px;height:20px;padding:0;border:0;border-radius:3px;
  background:transparent;color:#9a8f80;font:900 14px/18px "Microsoft YaHei UI",sans-serif;
  cursor:pointer;z-index:2;transition:background .12s,color .12s}
.spg-diary-arrow.prev{left:5px}
.spg-diary-arrow.next{right:5px}
.spg-diary-arrow:hover:not(:disabled){background:rgba(150,110,60,.10);color:#6b5c49}
.spg-diary-arrow:disabled{opacity:.22;cursor:default}
/* 纸的左右边缘也能翻页：比箭头更“隐形”，和箭头等价 */
.spg-diary-edge{position:absolute;top:0;bottom:0;width:22px;padding:0;border:0;background:transparent;
  cursor:pointer;z-index:1}
.spg-diary-edge.prev{left:0}
.spg-diary-edge.next{right:0}
.spg-diary-edge.prev:hover:not(:disabled){background:linear-gradient(90deg,rgba(150,110,60,.07),transparent)}
.spg-diary-edge.next:hover:not(:disabled){background:linear-gradient(270deg,rgba(150,110,60,.07),transparent)}
.spg-diary-edge:disabled{cursor:default}


/* 纸条：牛皮纸 + 图钉；标题 / 进度 / 奖励一行；how 非空时才多一行（没有就按内容收成单行）。 */
.spg-qnote{
  position:relative;display:flex;flex-wrap:wrap;align-items:flex-start;gap:6px;flex:0 0 auto;
  padding:8px 9px 7px 11px;border-radius:2px;border:1px solid #b99b62;
  background:linear-gradient(160deg,#fdf6e6,#f3e4c3 70%,#ecd9b2);
  box-shadow:0 3px 6px rgba(20,10,2,.45),inset 0 1px 0 #fff;
  color:#4a2c14;cursor:pointer;transition:transform .12s,filter .12s,opacity .2s}
.spg-qnote:before{
  content:"";position:absolute;left:50%;top:-5px;width:9px;height:9px;margin-left:-4px;border-radius:50%;
  background:radial-gradient(circle at 35% 30%,#e8705f,#a82c22 70%);
  box-shadow:0 1px 2px rgba(0,0,0,.5)}
.spg-qnote:hover{filter:brightness(1.03);transform:translateY(-1px)}
.spg-qnote:active{transform:translateY(0)}
.spg-qnote:not(.grow){cursor:default}
.spg-qnote:not(.grow):hover{filter:none;transform:none}
.spg-qnote.grow{margin-top:7px;background:linear-gradient(160deg,#fffaf0,#f6e8cb 68%,#efdcb8);border-color:#c09050}
.spg-qnote.done{box-shadow:inset 0 0 0 1px rgba(63,122,58,.35),0 3px 6px rgba(20,10,2,.45)}
.spg-qnote.claimed{filter:grayscale(.85) brightness(.92);opacity:.82;cursor:default;transform:none}
.spg-qnote.claimed:hover{filter:grayscale(.85) brightness(.92);transform:none}
.spg-note-box{
  flex:0 0 13px;width:13px;height:13px;margin-top:2px;border-radius:2px;
  border:1.5px solid #8a5a2b;background:#fffdf6;display:inline-flex;align-items:center;justify-content:center;
  font-size:10px;font-weight:900;line-height:1;color:#fff;box-shadow:inset 0 1px 1px rgba(120,80,40,.12)}
.spg-note-box.done{background:#3f7a3a;border-color:#2c5a28}
.spg-note-main{flex:1 1 auto;min-width:0}
.spg-note-top{display:flex;align-items:center;gap:5px;min-width:0}
.spg-note-q{flex:1 1 auto;min-width:0;font-size:14px;font-weight:900;line-height:1.35;word-break:break-word}
.spg-qnote.grow .spg-note-q{font-family:"KaiTi","STKaiti",serif;font-size:14px}
.spg-prog-num{flex:0 0 auto;font-size:10px;font-weight:900;color:#8a5a2b;font-variant-numeric:tabular-nums;
  background:rgba(138,90,43,.08);border:1px solid rgba(138,90,43,.22);border-radius:2px;padding:0 4px;line-height:13px}
.spg-note-howrow{display:flex;align-items:center;gap:6px;margin-top:3px;min-width:0}
.spg-note-how{flex:1 1 auto;min-width:0;font-size:11px;line-height:1.35;color:#8a6a3c;word-break:break-word}
.spg-note-where{
  flex:0 0 auto;padding:2px 7px;border-radius:3px;border:1px solid #c9a96b;cursor:pointer;
  font-family:inherit;font-size:9px;font-weight:900;color:#6b4a24;white-space:nowrap;
  background:linear-gradient(180deg,#fff6dc,#f0dfbc);box-shadow:0 1px 0 rgba(120,90,50,.18)}
.spg-note-where:hover{filter:brightness(1.06)}
.spg-note-talkgo{flex:0 0 auto;font-size:9.5px;font-weight:900;color:#a82c22;letter-spacing:.3px;white-space:nowrap}
/* 奖励：稀有度色标签 + 食物小图 / 饭票 / 记进日记（数据来自 quests.list[i].reward） */
.spg-reward{display:inline-flex;align-items:center;gap:3px;margin-left:auto;min-width:0;white-space:nowrap}
.spg-reward img{width:15px;height:15px;object-fit:contain;display:block;filter:drop-shadow(0 1px 0 rgba(255,255,255,.6))}
.spg-reward-swatch{width:10px;height:10px;border-radius:2px;border:1px solid rgba(60,40,20,.28);box-shadow:inset 0 1px 0 rgba(255,255,255,.25)}
.spg-reward-swatch.common{background:#9b8c7c}
.spg-reward-swatch.rare{background:#5ba3e0}
.spg-reward-swatch.epic{background:#a678d8}
.spg-reward-swatch.legendary{background:#e3ae36}
.spg-reward-rar{display:inline-block;padding:0 3px;border-radius:2px;font-size:8px;font-weight:900;line-height:12px;
  letter-spacing:.2px;color:#fff;background:#8a6a3c}
.spg-reward-rar.common{background:#9b8c7c}
.spg-reward-rar.rare{background:#5ba3e0}
.spg-reward-rar.epic{background:#a678d8}
.spg-reward-rar.legendary{background:#e3ae36;color:#4a3200}
.spg-reward-rar.ticket{background:#b5651d}
.spg-reward-rar.knowledge{background:#5b6fa8}
.spg-reward-rar.flower{background:#c26a8a}
.spg-reward-txt{font-size:8.5px;font-weight:700;color:#8a6a3c}
.spg-note-claimed{font-size:8.5px;font-weight:800;color:#8a6a3c;border:1px solid #c9a96b;border-radius:2px;padding:0 4px}
.spg-note-claim{
  padding:2px 8px;border-radius:3px;border:1px solid #2c5a28;cursor:pointer;font-family:inherit;
  font-size:9px;font-weight:900;color:#f4ffe9;background:linear-gradient(180deg,#5a9e50,#3f7a3a);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.35),0 1px 0 #24401f}
.spg-note-claim:hover{filter:brightness(1.08)}
.spg-note-flag{
  position:absolute;right:7px;top:-6px;padding:1px 6px;border-radius:2px;border:1px solid #8d6a3a;
  background:linear-gradient(180deg,#e8cf9c,#cdae74);color:#5b3a1e;
  font-size:8px;font-weight:900;letter-spacing:.5px;box-shadow:0 2px 3px rgba(0,0,0,.32)}
.spg-qnote.claimed .spg-note-main{padding-right:44px}
.spg-stamp{
  position:absolute;right:9px;top:50%;width:42px;height:42px;margin-top:-21px;border-radius:50%;
  border:2px dashed rgba(179,52,42,.62);color:rgba(179,52,42,.72);
  display:flex;align-items:center;justify-content:center;text-align:center;
  font-size:8.5px;font-weight:900;letter-spacing:.5px;line-height:1.1;
  transform:rotate(-12deg);pointer-events:none;animation:spgStamp .25s cubic-bezier(.2,1.4,.4,1)}
@keyframes spgStamp{from{transform:rotate(-12deg) scale(1.6);opacity:0}to{transform:rotate(-12deg) scale(1);opacity:1}}

/* 展开时另外两张收成 32px 标题条 */
.spg-strip{
  display:flex;align-items:center;gap:6px;flex:0 0 32px;height:32px;padding:0 9px;border-radius:2px;
  border:1px dashed #a88554;background:linear-gradient(160deg,#f7ecd6,#e9d7b4);
  box-shadow:0 2px 4px rgba(20,10,2,.28);color:#6b4a24;font-size:9.5px;font-weight:800}
.spg-strip .spg-note-box{width:11px;height:11px;flex:0 0 11px;margin:0}
.spg-strip-t{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.spg-strip-tag{font-size:8px;font-weight:800;color:#8a6a3c;border:1px solid #c9a96b;border-radius:2px;padding:0 4px}
.spg-strip.claimed{filter:grayscale(.85);opacity:.8}
.spg-strip-claim{
  padding:1px 7px;border-radius:3px;border:1px solid #2c5a28;cursor:pointer;font-family:inherit;
  font-size:8.5px;font-weight:900;color:#f4ffe9;background:linear-gradient(180deg,#5a9e50,#3f7a3a)}

/* 对话纸：题面 + 交替对话行 + 输入框；两种笔迹（你的黑墨、它的铅笔楷体）。 */
.spg-sheet{
  position:relative;flex:1 1 auto;min-height:0;display:flex;flex-direction:column;padding:9px 9px 8px;
  border-radius:3px;border:1px solid #b99b62;color:#3a2410;overflow:hidden;
  background:
    repeating-linear-gradient(180deg,transparent 0 23px,rgba(120,90,50,.11) 23px 24px),
    linear-gradient(160deg,#fffdf6,#f7edd6);
  box-shadow:inset 0 2px 8px rgba(120,90,50,.12),0 3px 6px rgba(20,10,2,.4)}
.spg-sheet-q{
  flex:0 0 auto;padding-bottom:6px;margin-bottom:6px;border-bottom:1px dashed rgba(120,90,50,.35);
  font-family:"KaiTi","STKaiti",serif;font-size:12px;font-weight:700;line-height:1.5}
.spg-sheet-turns{flex:1 1 auto;min-height:0;overflow-y:auto;padding-right:2px}
.spg-turn{display:flex;gap:6px;margin-bottom:5px}
.spg-who{flex:0 0 14px;padding-top:2px;font-size:8px;font-weight:900;color:#a88554;letter-spacing:0}
.spg-turn-me .spg-who{color:#7a5a2e}
.spg-turn-txt{flex:1 1 auto;min-width:0;font-size:11px;line-height:1.62;word-break:break-word}
.spg-turn-pig .spg-turn-txt{font-family:"KaiTi","STKaiti",serif;color:#6b5a42}
.spg-turn-me .spg-turn-txt{color:#2f2114;font-weight:700}
.spg-thinking .spg-turn-txt{color:#a08a6a;letter-spacing:2px;animation:spgThink 1s ease-in-out infinite}
@keyframes spgThink{0%,100%{opacity:.35}50%{opacity:1}}
.spg-sleepy{margin:-1px 0 4px 20px;font-family:"KaiTi","STKaiti",serif;font-size:9.5px;color:#8a6a3c;letter-spacing:2px}
.spg-sheet-err{flex:0 0 auto;margin-top:4px;font-size:9px;font-weight:800;color:#b3342a}
/* 短答软提示：不拦发送，用纸面上的铅笔灰小字（和 .spg-sleepy 同一套灰） */
.spg-sheet-hint{flex:0 0 auto;margin-top:4px;font-size:9px;line-height:1.4;color:#8a6a3c}
.spg-say{display:flex;align-items:center;gap:5px;flex:0 0 auto;margin-top:7px}
.spg-inp{
  flex:1 1 auto;min-width:0;height:26px;padding:0 7px;border-radius:3px;border:1px solid #c9a96b;
  background:#fffdf6;box-shadow:inset 0 2px 5px rgba(120,90,50,.12);
  font-family:"KaiTi","STKaiti",serif;font-size:10.5px;color:#3a2410;outline:none}
.spg-inp:focus{border-color:#a8763a;box-shadow:inset 0 2px 5px rgba(120,90,50,.12),0 0 0 2px rgba(200,150,70,.18)}
.spg-inp::placeholder{color:#a9927a}
.spg-send{
  flex:0 0 30px;width:30px;height:26px;border-radius:3px;border:1px solid #2c1a0e;cursor:pointer;
  font-family:inherit;font-size:12px;font-weight:900;color:#3a2410;
  background:linear-gradient(180deg,#f2d79f,#cfa662 60%,#ab7f3c);box-shadow:0 2px 0 #2c1a0e}
.spg-send:disabled{opacity:.42;cursor:default;filter:grayscale(.4);box-shadow:none}
.spg-closelink{
  flex:0 0 auto;height:26px;padding:0 2px;border:0;background:none;cursor:pointer;
  font-family:inherit;font-size:9px;font-weight:800;color:#8a5a2b;text-decoration:underline;text-underline-offset:2px}
.spg-sheet-end{display:flex;align-items:center;gap:7px;flex:0 0 auto;margin-top:7px;min-height:42px}
.spg-seal{
  flex:0 0 40px;width:40px;height:40px;border-radius:50%;border:2px dashed rgba(179,52,42,.62);
  color:rgba(179,52,42,.72);display:flex;align-items:center;justify-content:center;text-align:center;
  font-size:8px;font-weight:900;line-height:1.1;transform:rotate(-12deg)}
.spg-wake{
  margin-left:auto;padding:4px 8px;border-radius:3px;border:1px solid #c9a96b;cursor:pointer;
  font-family:inherit;font-size:9px;font-weight:900;color:#6b4a24;background:linear-gradient(180deg,#fff6dc,#f0dfbc)}
.spg-wake:hover{filter:brightness(1.05)}
.spg-accept{
  margin-left:auto;padding:5px 14px;border-radius:3px;border:1px solid #2c1a0e;cursor:pointer;
  font-family:inherit;font-size:10.5px;font-weight:900;color:#3a2410;
  background:linear-gradient(180deg,#f2d79f,#d6ac69 55%,#b8893f);
  box-shadow:inset 0 1px 0 rgba(255,248,226,.7),0 2px 0 #2c1a0e}
.spg-accept:hover{filter:brightness(1.05)}
.spg-wake + .spg-accept{margin-left:0}
.spg.compact .spg-qnote{padding:6px 8px 5px 10px}
.spg.tiny .spg-qnote{padding:5px 7px 4px 9px}
.spg.tiny .spg-board-scroll{gap:5px;padding:3px 8px 5px}
.spg.tiny .spg-reward-txt{display:none}

/* ── R71 对话 ─────────────────────────────────────────────────────── */
.spg.spg-chatpanel,.spg.spg-setpanel{padding:0}
.spg-chat{display:flex;flex:1 1 auto;min-height:0;flex-direction:column;gap:6px;padding:2px 10px 10px}
.spg-chat-list{flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain;display:flex;flex-direction:column;gap:6px;padding:2px 0}
.spg-chat-empty{display:flex;flex-direction:column;align-items:center;gap:8px;padding:26px 12px;color:#8a6a3c;font-size:11px;text-align:center}
.spg-chat-empty-emoji{font-size:30px;filter:grayscale(.15)}
.spg-chat-row{display:flex;justify-content:flex-start}
.spg-chat-row.mine{justify-content:flex-end}
.spg-chat-bubble{max-width:82%;padding:7px 10px;border-radius:10px;background:#fff8e8;color:#3a2410;font-size:12px;line-height:1.45;border:1px solid #d9c39a;box-shadow:0 1px 2px rgba(60,35,10,.08);word-break:break-word}
.spg-chat-row.mine .spg-chat-bubble{background:#e4f0ff;border-color:#b9cfe8}
.spg-chat-text{white-space:pre-wrap}
.spg-chat-meme{display:block;max-width:180px;max-height:150px;border-radius:8px;margin-bottom:4px}
.spg-chat-thinking{color:#8a6a3c;font-style:italic}
.spg-chat-composer{display:flex;align-items:center;gap:6px;flex:0 0 auto}
.spg-chat-sticker{flex:0 0 auto;width:30px;height:30px;border-radius:8px;border:1px solid #c9ab78;background:#fff8e8;cursor:pointer;font-size:16px;line-height:1}
.spg-chat-sticker.on{background:#ffe7b0}
.spg-chat-input{flex:1 1 auto;min-width:0;height:30px;padding:0 9px;border-radius:8px;border:1px solid #c9ab78;background:#fffdf6;color:#3a2410;font:12px/1.2 inherit;outline:none}
.spg-chat-input:focus{border-color:#b5651d;box-shadow:0 0 0 2px rgba(181,101,29,.14)}
.spg-chat-send{flex:0 0 auto;height:30px;padding:0 11px;border-radius:8px;border:1px solid #2c1a0e;background:linear-gradient(180deg,#f2d79f,#d6ac69);color:#3a2410;font:900 11px/1 inherit;cursor:pointer}
.spg-chat-send:disabled{opacity:.45;cursor:default}
.spg-chat-memes{display:grid;grid-template-columns:repeat(4,1fr);gap:5px;max-height:132px;overflow-y:auto;padding:4px;border:1px solid #d9c39a;border-radius:8px;background:#fff8e8}
.spg-chat-meme-btn{padding:0;border:0;background:transparent;cursor:pointer;border-radius:6px;overflow:hidden}
.spg-chat-meme-btn img{display:block;width:100%;height:58px;object-fit:cover}
.spg-chat-meme-btn:hover{outline:2px solid #b5651d}

/* ── R71 设置 ─────────────────────────────────────────────────────── */
.spg-settings{flex:1 1 auto;min-height:0;overflow-y:auto;padding:2px 12px 12px;font-size:11.5px;color:#3a2410}
.spg-set-section{margin:10px 0 5px;font-size:10px;font-weight:900;letter-spacing:.8px;color:#8a6a3c;border-top:1px dashed #d9c39a;padding-top:8px}
.spg-set-section:first-child{border-top:0;margin-top:2px;padding-top:0}
.spg-set-row{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:5px 0}
.spg-set-label{display:flex;flex-direction:column;gap:2px;min-width:0}
.spg-set-label small,.spg-set-line small{color:#9a8468;font-size:9.5px;font-weight:400}
.spg-switch{flex:0 0 auto;min-width:38px;height:22px;padding:0 7px;border-radius:11px;border:1px solid #b99b62;background:#efe2c8;color:#8a6a3c;font:900 9px/1 inherit;cursor:pointer}
.spg-switch.on{background:#7fc08a;border-color:#4c8a58;color:#fff}
.spg-set-line{display:flex;align-items:center;gap:8px;padding:5px 0}
.spg-set-num{width:54px;height:24px;border-radius:6px;border:1px solid #c9ab78;background:#fffdf6;color:#3a2410;font:11px/1 inherit;padding:0 6px}
.spg-set-field{display:flex;flex-direction:column;gap:4px;padding:5px 0}
.spg-set-textarea{width:100%;box-sizing:border-box;resize:vertical;border-radius:8px;border:1px solid #c9ab78;background:#fffdf6;color:#3a2410;font:11px/1.45 inherit;padding:6px 8px}
.spg-set-saved{position:sticky;bottom:0;margin-top:8px;padding:5px 8px;border-radius:6px;background:#e8f4e4;color:#3f6b3f;font-size:10px;text-align:center}

/* ── 100 城旅行 / 属性 / 护照 ───────────────────────────────────── */
.spg.spg-travel{background:linear-gradient(180deg,#4a2f1c,#3a2113 42%,#2f1a0e);color:#f0dcc0}
.spg-travel .spg-head{background:linear-gradient(180deg,#7a4f2c,#5a3520 62%,#4a2b18)}
.spg-tr{display:flex;flex-direction:column;flex:1 1 auto;min-height:0;padding:0 10px 8px}
.spg-tr-head{display:flex;align-items:baseline;gap:6px;padding:7px 1px 5px;border-bottom:1px solid #6b4526}
.spg-tr-title{font:900 13px/1 "Microsoft YaHei UI",sans-serif;color:#ffeccb;letter-spacing:1px}
.spg-tr-meta{margin-left:auto;font-size:9px;color:#c9a96b;font-weight:900}
.spg-tr-subnav{display:flex;gap:4px;padding:6px 0 5px;flex:0 0 auto}
.spg-tr-sub{flex:1;padding:4px 0;border-radius:3px;border:1px solid #6b4526;background:#3a2113;color:#d8b98a;font:900 9px/1 inherit;cursor:pointer}
.spg-tr-sub.on{background:linear-gradient(180deg,#f2d79f,#d6ac69);color:#3a2410;border-color:#2c1a0e}
.spg-tr-body{flex:1 1 auto;min-height:0;overflow-y:auto;scrollbar-width:thin;scrollbar-color:#6b4526 transparent}
.spg-tr-body::-webkit-scrollbar{width:5px}.spg-tr-body::-webkit-scrollbar-thumb{background:#6b4526;border-radius:3px}
.spg-tr-panel{display:flex;flex-direction:column;gap:6px;padding-top:4px}
.spg-tr-big{font:900 14px/1.3 "SimSun","宋体",serif;color:#ffe9b8;letter-spacing:1px}
.spg-tr-muted{font-size:9px;color:#b9a184;line-height:1.5}
.spg-tr-note{font-size:8.5px;color:#a9927a;line-height:1.5;border-left:2px solid #8a5a2b;padding-left:6px}
.spg-tr-row{display:flex;align-items:center;gap:6px}
.spg-tr-label{font-size:9px;color:#d8b98a;font-weight:900;flex:0 0 auto}
.spg-tr-select{flex:1;min-width:0;height:26px;border-radius:4px;border:1px solid #8a5a2b;background:#fff6dc;color:#3a2410;font:11px/1 inherit;padding:0 5px}
.spg-tr-slots{gap:5px}
.spg-tr-slot{flex:1;min-width:0;height:52px;border-radius:3px;border:1px dashed #8a5a2b;background:rgba(20,10,4,.25);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;color:#b9a184}
.spg-tr-slot.filled{border-style:solid;background:linear-gradient(160deg,#fff6dc,#e9d7b4);color:#3a2410}
.spg-tr-emoji{font-size:18px;line-height:1}
.spg-tr-plus{font-size:16px;line-height:1}
.spg-tr-slot small{font-size:7.5px;font-weight:800}
.spg-tr-inv{display:grid;grid-template-columns:repeat(6,1fr);gap:4px;padding:2px 0}
.spg-tr-item{position:relative;border:1px solid #6b4526;border-radius:3px;background:#3a2113;color:#f0dcc0;padding:4px 0 3px;display:flex;flex-direction:column;align-items:center;gap:1px;font-size:15px;cursor:pointer}
.spg-tr-item small{font-size:7px;color:#c9a96b}
.spg-tr-item.on{background:linear-gradient(160deg,#fff6dc,#e9d7b4);color:#3a2410;border-color:#c9a24a}
.spg-tr-item.on small{color:#6b4a24}
.spg-tr-style{font-size:9px;color:#f0d48a;line-height:1.55;padding:5px 6px;border-radius:3px;background:rgba(214,172,105,.1);border:1px solid rgba(214,172,105,.25)}
.spg-tr-primary{width:100%;padding:8px 0;border-radius:4px;border:1px solid #2c1a0e;background:linear-gradient(180deg,#f2d79f,#d6ac69 55%,#b8893f);color:#3a2410;font:900 11px/1 inherit;cursor:pointer}
.spg-tr-primary:disabled{opacity:.55;cursor:default}
.spg-tr-second{width:100%;padding:7px 0;border-radius:4px;border:1px solid #6b4526;background:#4a2b18;color:#e8c98a;font:900 10px/1 inherit;cursor:pointer}
.spg-tr-second:disabled{opacity:.55;cursor:default}
.spg-tr-actions{display:flex;gap:6px}
.spg-tr-card{border:1px solid #c9a96b;border-radius:3px;background:linear-gradient(160deg,#fffaf0,#f3e2c4 60%,#e8d2aa);color:#4a2c14;padding:8px 9px;box-shadow:0 4px 8px rgba(0,0,0,.35)}
.spg-tr-card-top{display:flex;align-items:baseline;gap:6px;border-bottom:1px dashed rgba(138,106,60,.45);padding-bottom:4px}
.spg-tr-card-top b{font:900 12px/1.3 "SimSun","宋体",serif;color:#3a2410}
.spg-tr-card-top span{margin-left:auto;font-size:7px;color:#a88554;font-weight:900}
.spg-tr-lines p{margin:4px 0 0;font:9px/1.55 "SimSun","宋体",serif}
.spg-tr-extras p{margin:3px 0 0;font:8px/1.5 "SimSun","宋体",serif;color:#6b4a24}
.spg-tr-ps{margin-top:5px;padding-top:4px;border-top:1px dashed rgba(138,106,60,.45);font:8.5px/1.5 "SimSun","宋体",serif;color:#6b4a24}
.spg-tr-card-foot{margin-top:4px;font-size:7px;color:#a88554;text-align:right}
.spg-tr-conts{display:grid;grid-template-columns:repeat(3,1fr);gap:3px}
.spg-tr-cont{padding:4px 0;border-radius:3px;border:1px solid #6b4526;background:#3a2113;color:#d8b98a;font:800 8px/1.2 inherit;cursor:pointer}
.spg-tr-cont.on{background:#f2d79f;color:#3a2410;border-color:#c9a24a}
.spg-tr-citylist{display:grid;grid-template-columns:repeat(2,1fr);gap:3px;margin-top:4px}
.spg-tr-city{display:flex;flex-direction:column;align-items:flex-start;gap:1px;padding:4px 5px;border-radius:3px;border:1px solid #6b4526;background:#3a2113;color:#f0dcc0;cursor:pointer;text-align:left}
.spg-tr-city b{font-size:10px;font-weight:900}
.spg-tr-city small{font-size:7px;color:#b9a184}
.spg-tr-city.deep b{color:#ffd98a}
.spg-tr-city.on{border-color:#f0d48a;background:#5a3520}
.spg-tr-city.locked{opacity:.48}
.spg-tr-citydetail{border-top:1px solid #6b4526;margin-top:5px;padding-top:5px}
.spg-tr-citydetail p{margin:3px 0;font-size:8.5px;line-height:1.5;color:#d8c3a0}
.spg-tr-passport .spg-tr-attr{border:1px solid #6b4526;border-radius:3px;background:rgba(20,10,4,.22);padding:5px 6px}
.spg-tr-attr-top{display:flex;align-items:baseline;gap:6px}
.spg-tr-attr-top b{font:900 10px/1 "SimSun","宋体",serif;color:#ffe9b8}
.spg-tr-attr-top span{margin-left:auto;font-size:7.5px;color:#c9a96b;font-weight:900}
.spg-tr-stamps{display:flex;gap:3px;margin-top:3px}
.spg-tr-stamps i{width:15px;height:15px;border-radius:50%;border:1px solid rgba(214,172,105,.3);font-style:normal;font-size:7px;display:flex;align-items:center;justify-content:center;color:rgba(214,172,105,.35)}
.spg-tr-stamps i.on{border-color:#c9745a;color:#ffe9c8;background:radial-gradient(circle at 38% 32%,#c9584a,#8a2a22)}
.spg-tr-attr small{display:block;margin-top:2px;font-size:7px;color:#a9927a}
.spg-tr-stampgrid{display:grid;grid-template-columns:repeat(10,1fr);gap:2px;margin-top:5px}
.spg-tr-stampgrid i{display:block;height:10px;border-radius:1px;border:1px solid rgba(214,172,105,.22);background:rgba(20,10,4,.25)}
.spg-tr-stampgrid i.on{background:#c9584a;border-color:#e8a04a}
.spg-tr-titles{display:flex;flex-wrap:wrap;gap:3px;margin-top:4px}
.spg-tr-titles span{font-size:7.5px;padding:2px 5px;border-radius:8px;border:1px solid #8a5a2b;color:#f0d48a;background:rgba(214,172,105,.1)}
.spg-tr-brief{margin-top:6px;padding:6px 7px;border:1px solid rgba(214,172,105,.35);border-radius:4px;background:rgba(20,12,7,.55)}
.spg-tr-brief-top{display:flex;justify-content:space-between;gap:6px;align-items:baseline}
.spg-tr-brief-top b{font-size:10px;color:#ffd98a}
.spg-tr-brief-top small{font-size:7px;color:#b9a184}
.spg-tr-brief-premise{margin:4px 0 5px;font:10px/1.6 "SimSun","宋体",serif;color:#f0dcc0}
.spg-tr-choices{display:grid;grid-template-columns:1fr 1fr;gap:4px}
.spg-tr-choice{display:flex;flex-direction:column;gap:2px;padding:5px 6px;border-radius:4px;border:1px solid #6b4526;background:#3a2113;color:#f0dcc0;text-align:left;cursor:pointer}
.spg-tr-choice b{font-size:9px;color:#f0d48a}
.spg-tr-choice small{font-size:7px;color:#b9a184;line-height:1.3}
.spg-tr-choice.on{background:linear-gradient(180deg,#f2d79f,#d6ac69);border-color:#c9a24a}
.spg-tr-choice.on b,.spg-tr-choice.on small{color:#3a2410}
.spg-tr-briefline{margin-top:3px;font-size:8px;line-height:1.5;color:#d8b98a}
.spg-tr-memlist{margin-top:7px;border-top:1px dashed rgba(214,172,105,.3);padding-top:5px}
.spg-tr-memtitle{font-size:9px;font-weight:900;color:#ffd98a;margin-bottom:3px}
.spg-tr-mem{display:flex;gap:4px;align-items:baseline;padding:2px 0;font-size:8px;line-height:1.45;color:#d8c4a4}
.spg-tr-mem b{flex:0 0 auto;color:#f0d48a;font-size:8px}
.spg-tr-mem span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.spg-tr-mapbtn{width:100%;margin-top:5px;padding:6px 0;border-radius:4px;border:1px solid #6b4526;background:#3a2113;color:#f0d48a;font:900 9px/1 inherit;cursor:pointer}
.spg-atlas-mask{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;background:rgba(6,4,2,.72);backdrop-filter:blur(2px)}
.spg-atlas-640{position:relative;width:640px;max-width:94vw;height:480px;max-height:90vh;border:2px solid #c9a96b;border-radius:6px;background:radial-gradient(ellipse at 40% 35%,#f6e6c8,#e7cfa6 55%,#d8b987);box-shadow:0 18px 50px rgba(0,0,0,.6);overflow:hidden;color:#3a2410}
.spg-atlas-head{display:flex;align-items:baseline;gap:8px;padding:10px 12px 6px;border-bottom:1px dashed rgba(90,60,30,.35)}
.spg-atlas-head b{font:900 14px/1.2 "SimSun","宋体",serif}
.spg-atlas-head span{font-size:8px;color:#7b5a35}
.spg-atlas-close{margin-left:auto;width:22px;height:22px;border-radius:50%;border:1px solid #8a5a2b;background:#3a2113;color:#f0d48a;font:900 14px/1 inherit;cursor:pointer}
.spg-atlas-canvas{position:relative;width:640px;height:360px;background:radial-gradient(ellipse at 30% 40%,rgba(255,255,255,.35),transparent 60%)}
.spg-atlas-zone{position:absolute;border:1px dashed rgba(90,60,30,.35);border-radius:40% 30% 45% 35%;background:rgba(214,172,105,.12)}
.spg-atlas-zone>span{position:absolute;left:6px;top:3px;font-size:7px;color:rgba(90,60,30,.6);font-weight:900}
.spg-atlas-pin{position:absolute;transform:translate(-50%,-50%);display:flex;flex-direction:column;align-items:center;gap:0;padding:0;border:0;background:transparent;cursor:pointer;z-index:2}
.spg-atlas-pin i{width:7px;height:7px;border-radius:50%;background:#8a7354;border:1px solid #5a3a1e;box-shadow:0 0 0 1px rgba(255,255,255,.4)}
.spg-atlas-pin.on i{background:#d23b2f;border-color:#7a1b12;box-shadow:0 0 0 2px rgba(210,59,47,.22)}
.spg-atlas-pin.locked i{opacity:.45}
.spg-atlas-pin.sel i{width:10px;height:10px;background:#f2c14e;border-color:#8a5a2b;box-shadow:0 0 0 3px rgba(242,193,78,.35)}
.spg-atlas-pin span{font-size:5.5px;line-height:1;color:#5a3a1e;white-space:nowrap;opacity:0;transition:opacity .12s}
.spg-atlas-pin:hover span,.spg-atlas-pin.sel span{opacity:1}
.spg-atlas-hint{position:absolute;right:10px;bottom:8px;font-size:7px;color:rgba(90,60,30,.6)}
.spg-atlas-detail{position:relative;margin:0 12px;height:58px;overflow:hidden;border-top:1px dashed rgba(90,60,30,.35);padding-top:5px;font-size:8px;line-height:1.45}
.spg-atlas-detail b{font-size:10px;margin-right:5px}
.spg-atlas-detail span{color:#6b4a28}
.spg-atlas-detail p{margin:2px 0 0;color:#5a3a1e;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.spg-travelpanel{background:#0d1712;border:1px solid #2d473a;color:#f2e8d4;padding:0;overflow:hidden;box-shadow:0 18px 40px rgba(0,0,0,.45),inset 0 1px 0 rgba(255,255,255,.06)}
.spg-travelpanel .spg-head{background:linear-gradient(180deg,#17261e,#101b15);border-bottom:1px solid #2d473a;padding:9px 12px}
.spg-travelpanel .spg-title{color:#f4ead2}
.spg-travelpanel .spg-dot{background:#e07a5f;box-shadow:0 0 0 3px rgba(224,122,95,.14)}
.spg-travelpanel .spg-badge{background:#223a2d;border-color:#3d5b49;color:#b9d8c2}
.spg-tv{display:flex;flex-direction:column;height:100%;min-height:0;background:linear-gradient(180deg,#101b15,#0b1410);font-family:"Segoe UI","Microsoft YaHei",sans-serif}
.spg-tv-hero{position:relative;flex:0 0 auto;padding:12px 16px 10px;background:radial-gradient(ellipse at 82% 10%,rgba(224,122,95,.18),transparent 55%),linear-gradient(135deg,#1b3025,#122019)}
.spg-tv-hero:after{content:"";position:absolute;left:16px;right:16px;bottom:0;height:1px;background:linear-gradient(90deg,transparent,#3d5b49,transparent)}
.spg-tv-hero-top{display:flex;align-items:center;justify-content:space-between;gap:8px}
.spg-tv-kicker{font-size:7px;letter-spacing:.18em;font-weight:900;color:#7fae92}
.spg-tv-stamp{display:flex;align-items:baseline;gap:2px;color:#f2c14e}
.spg-tv-stamp b{font:900 18px/1 "Georgia",serif}
.spg-tv-stamp small{font-size:7px;color:#9bb7a4}
.spg-tv-hero-city{margin-top:3px;font:900 24px/1.15 "Georgia","SimSun",serif;color:#f6edd9;letter-spacing:.02em;text-shadow:0 2px 0 rgba(0,0,0,.25)}
.spg-tv-hero-sub{margin-top:3px;font-size:8px;color:#a9c4b2;letter-spacing:.04em}
.spg-tv-hero-away{background:radial-gradient(ellipse at 82% 10%,rgba(126,178,255,.16),transparent 55%),linear-gradient(135deg,#1b2e3a,#12201a)}
.spg-tv-hero-home{background:radial-gradient(ellipse at 82% 10%,rgba(242,193,78,.2),transparent 55%),linear-gradient(135deg,#33291a,#1b2018)}
.spg-tv-tabs{display:flex;gap:5px;padding:7px 10px;background:#0a120e;border-bottom:1px solid #23382b}
.spg-tv-tab{flex:1;display:flex;align-items:center;justify-content:center;gap:4px;padding:6px 0;border-radius:5px;border:1px solid transparent;background:transparent;color:#8fae9b;cursor:pointer;font:800 9px/1 inherit}
.spg-tv-tab-ico{font-size:11px;filter:grayscale(.4);opacity:.8}
.spg-tv-tab.on{background:#21382b;border-color:#3d5b49;color:#f4ead2;box-shadow:inset 0 0 0 1px rgba(244,234,210,.04)}
.spg-tv-tab.on .spg-tv-tab-ico{filter:none;opacity:1}
.spg-tv-body{flex:1 1 auto;min-height:0;overflow-y:auto;padding:10px 12px 14px;scrollbar-width:thin}
.spg-tv .spg-tr-panel{display:flex;flex-direction:column;gap:6px}
.spg-tv .spg-tr-row{gap:7px}
.spg-tv .spg-tr-label{color:#9bb7a4;font-size:8px}
.spg-tv .spg-tr-select{background:#17261e;border:1px solid #3d5b49;color:#f2e8d4;border-radius:5px;padding:6px 7px;font-size:9px}
.spg-tv .spg-tr-muted{color:#8fae9b;font-size:8px;line-height:1.5}
.spg-tv .spg-tr-brief{background:linear-gradient(160deg,#f6eedb,#e9d9b8);color:#24352b;border:1px solid #c9b78d;border-left:4px solid #e07a5f;border-radius:5px;padding:8px 9px;box-shadow:0 4px 10px rgba(0,0,0,.18)}
.spg-tv .spg-tr-brief-top b{color:#1f3a2a;font:900 10px/1.2 "Georgia","SimSun",serif}
.spg-tv .spg-tr-brief-top small{color:#8a6b45;font-size:7px}
.spg-tv .spg-tr-brief-premise{color:#33463a;font:10px/1.55 "SimSun",serif;margin:4px 0 6px}
.spg-tv .spg-tr-choice{background:#fffaf0;border:1px solid #cdbb95;color:#33463a;border-radius:4px;padding:6px}
.spg-tv .spg-tr-choice b{color:#1f3a2a;font-size:9px}
.spg-tv .spg-tr-choice small{color:#8a6b45;font-size:7px}
.spg-tv .spg-tr-choice.on{background:#1f3a2a;border-color:#1f3a2a}
.spg-tv .spg-tr-choice.on b,.spg-tv .spg-tr-choice.on small{color:#f6eedb}
.spg-tv .spg-tr-slots{gap:5px}
.spg-tv .spg-tr-slot{background:#13221a;border:1px dashed #3d5b49;border-radius:6px;min-height:45px}
.spg-tv .spg-tr-slot.filled{background:#1b3025;border-style:solid;border-color:#6f9a7f}
.spg-tv .spg-tr-plus{color:#6f9a7f}
.spg-tv .spg-tr-slot small{color:#9bb7a4}
.spg-tv .spg-tr-inv{display:flex;gap:4px;overflow-x:auto;padding-bottom:2px;scrollbar-width:thin}
.spg-tv .spg-tr-item{flex:0 0 auto;background:#17261e;border:1px solid #2d473a;border-radius:5px;color:#d9e8dd}
.spg-tv .spg-tr-item.on{background:#e07a5f;border-color:#f0a48f;color:#fff8ee}
.spg-tv .spg-tr-style{background:#101b15;border:1px solid #2d473a;color:#b9d8c2;border-radius:5px;font-size:8px;padding:6px 7px}
.spg-tv .spg-tr-primary{background:linear-gradient(180deg,#f08a6e,#d85f43);border:1px solid #b34a32;color:#fff8ee;border-radius:5px;font-weight:900;letter-spacing:.04em;box-shadow:0 4px 0 #7e2e1d,0 8px 16px rgba(0,0,0,.25)}
.spg-tv .spg-tr-primary:active{transform:translateY(2px);box-shadow:0 2px 0 #7e2e1d}
.spg-tv .spg-tr-second{background:#1b3025;border:1px solid #3d5b49;color:#cfe6d6;border-radius:5px}
.spg-tv .spg-tr-big{font:900 18px/1.2 "Georgia","SimSun",serif;color:#f6edd9;margin:2px 0}
.spg-tv .spg-tr-note{color:#8fae9b;font-size:8px;line-height:1.5}
.spg-tv .spg-tr-briefline{background:#13221a;border-left:2px solid #e07a5f;color:#cfe6d6;font-size:8px;padding:4px 6px;border-radius:0 4px 4px 0}
.spg-tv .spg-tr-card{background:linear-gradient(160deg,#fffaf0,#f1e2c4);border:1px solid #c9a96b;border-radius:5px;color:#3a2a1a;box-shadow:0 6px 14px rgba(0,0,0,.28)}
.spg-tv .spg-tr-card-top{border-bottom-color:rgba(120,90,50,.3)}
.spg-tv .spg-tr-card-foot{color:#8a6b45}
.spg-tv .spg-tr-ps{color:#6b4a2c;border-top:1px dashed rgba(120,90,50,.3)}
.spg-tv .spg-tr-extras p{color:#6b4a2c}
.spg-tv .spg-tr-conts{gap:4px}
.spg-tv .spg-tr-cont{background:#13221a;border:1px solid #2d473a;color:#9bb7a4;border-radius:5px;padding:5px 0}
.spg-tv .spg-tr-cont.on{background:#e07a5f;border-color:#f0a48f;color:#fff8ee}
.spg-tv .spg-tr-mapbtn{background:#1b3025;border:1px solid #6f9a7f;color:#d9e8dd;border-radius:5px;padding:7px 0;margin-top:2px}
.spg-tv .spg-tr-citylist{gap:4px}
.spg-tv .spg-tr-city{background:#13221a;border:1px solid #2d473a;color:#d9e8dd;border-radius:5px;padding:5px 6px}
.spg-tv .spg-tr-city.deep b{color:#f2c14e}
.spg-tv .spg-tr-city.on{border-color:#e07a5f;background:#20362a}
.spg-tv .spg-tr-city.locked{opacity:.55}
.spg-tv .spg-tr-city small{color:#8fae9b}
.spg-tv .spg-tr-citydetail{background:#13221a;border:1px solid #2d473a;border-radius:5px;padding:7px}
.spg-tv .spg-tr-citydetail b{color:#f6edd9}
.spg-tv .spg-tr-citydetail p{color:#b9d8c2}
.spg-tv .spg-tr-attr{background:#13221a;border:1px solid #2d473a;border-radius:6px;padding:7px 8px;margin-bottom:5px}
.spg-tv .spg-tr-attr-top b{color:#f6edd9}
.spg-tv .spg-tr-attr-top span{color:#f2c14e;font-size:7px;font-weight:800}
.spg-tv .spg-tr-stamps i{border-color:#3d5b49;color:#7fae92;background:#0d1712}
.spg-tv .spg-tr-stamps i.on{background:#f2c14e;border-color:#f2c14e;color:#2a2110}
.spg-tv .spg-tr-attr small{color:#8fae9b}
.spg-tv .spg-tr-stampgrid i{background:#13221a;border:1px solid #2d473a;border-radius:2px}
.spg-tv .spg-tr-stampgrid i.on{background:#e07a5f;border-color:#e07a5f;box-shadow:0 0 0 1px rgba(255,255,255,.15) inset}
.spg-tv .spg-tr-titles span{background:#1b3025;border-color:#3d5b49;color:#f2c14e;border-radius:9px}
.spg-tv .spg-tr-memlist{border-top-color:#2d473a}
.spg-tv .spg-tr-memtitle{color:#f2c14e;font:900 9px/1.2 "Georgia","SimSun",serif}
.spg-tv .spg-tr-mem{border-bottom:1px solid rgba(61,91,73,.35);padding:4px 0;font-size:8px;color:#cfe6d6}
.spg-tv .spg-tr-mem b{color:#e07a5f}
.spg-tv .spg-tr-mem span{white-space:normal;line-height:1.4}
.spg-tv .spg-tr-empty{color:#8fae9b}
.spg-tv .spg-tr-card-foot{font-size:7px}
.spg-travel .spg-tab{font-size:9px;padding:4px 0}

/* ── R7.4 旅行青蛙式清新主题（覆盖上面的深绿实验皮肤） ───────────────── */
.spg-travelpanel{background:#f8f6ec;border:1px solid #d9ddcb;border-radius:16px;box-shadow:0 14px 34px rgba(78,92,66,.18),0 2px 0 rgba(255,255,255,.7) inset;color:#4e5b49;padding:0;overflow:hidden}
.spg-travelpanel .spg-head{background:rgba(255,253,246,.9);border-bottom:1px solid #e4e5d6;padding:10px 14px}
.spg-travelpanel .spg-title{color:#52654d;font-weight:800;letter-spacing:.02em}
.spg-travelpanel .spg-dot{background:#edf3e4;box-shadow:0 0 0 3px rgba(167,190,146,.12);color:#5b7354}
.spg-travelpanel .spg-badge{background:#f0f4e7;border-color:#d7dfc9;color:#72856a}
.spg-tv{background:linear-gradient(180deg,#fbfaf3,#f3f6ea);color:#4e5b49;font-family:"Segoe UI","Microsoft YaHei",sans-serif}
.spg-tv-hero{background:radial-gradient(ellipse at 86% 14%,rgba(178,205,158,.4),transparent 48%),radial-gradient(ellipse at 10% 100%,rgba(244,216,180,.28),transparent 45%),linear-gradient(135deg,#f2f7e9,#eaf2df 70%,#f7f4e6);padding:12px 18px 10px;overflow:hidden;min-height:144px}
.spg-tv-hero .spg-scene{position:absolute;inset:0;opacity:.94}
.spg-tv-hero-top,.spg-tv-hero-city,.spg-tv-hero-sub{position:relative;z-index:2}
.spg-scene{position:absolute;inset:0;overflow:hidden;pointer-events:none}
.spg-scene svg{display:block;width:100%;height:100%}
.spg-scene-card{position:relative;height:104px;border-radius:7px 7px 0 0;overflow:hidden;margin:-8px -9px 7px}
.spg-tv .spg-tr-card .spg-scene-card{margin:-8px -9px 7px}
.spg-tv .spg-tr-card .spg-scene-card svg{opacity:.95}
.spg-tv-hero:after{background:linear-gradient(90deg,transparent,#dfe6d3,transparent)}
.spg-tv-kicker{color:#8b9c82;font-size:7px;letter-spacing:.22em}
.spg-tv-stamp b{color:#d99867;font-family:"Georgia",serif;font-size:19px}
.spg-tv-stamp small{color:#9aa993}
.spg-tv-hero-city{color:#4d6249;font-family:"Songti SC","SimSun",serif;font-weight:800;font-size:25px;text-shadow:0 1px 0 rgba(255,255,255,.65);letter-spacing:.04em}
.spg-tv-hero-sub{color:#84937d;font-size:8px;letter-spacing:.03em}
.spg-tv-hero-away{background:radial-gradient(ellipse at 86% 14%,rgba(172,199,203,.38),transparent 48%),linear-gradient(135deg,#f0f6f4,#e8f0e7 70%,#f8f4e8)}
.spg-tv-hero-home{background:radial-gradient(ellipse at 86% 14%,rgba(244,213,165,.4),transparent 48%),linear-gradient(135deg,#fbf4e4,#f1f0df 70%,#f8f4e8)}
.spg-tv-leaves{position:absolute;right:16px;bottom:8px;width:52px;height:30px;opacity:.8;pointer-events:none}
.spg-tv-leaves i{position:absolute;display:block;width:15px;height:22px;border-radius:0 100% 0 100%;background:linear-gradient(135deg,#b8cfa5,#8eac7d);transform-origin:bottom right;box-shadow:inset 0 0 0 1px rgba(255,255,255,.3)}
.spg-tv-leaves i:nth-child(1){left:2px;bottom:2px;transform:rotate(-32deg) scale(.8)}
.spg-tv-leaves i:nth-child(2){left:15px;bottom:0;transform:rotate(-8deg)}
.spg-tv-leaves i:nth-child(3){left:29px;bottom:3px;transform:rotate(20deg) scale(.85)}
.spg-tv-tabs{background:#f7f5ea;border-bottom:1px solid #e4e6d7;padding:8px 12px;gap:6px}
.spg-tv-tab{background:#fdfcf7;border:1px solid #e4e7d8;color:#8c9b84;border-radius:999px;padding:7px 0;box-shadow:0 1px 2px rgba(100,110,90,.04)}
.spg-tv-tab-ico{filter:grayscale(.25);opacity:.85}
.spg-tv-tab.on{background:#e6f0dc;border-color:#c4d6b6;color:#526b4c;box-shadow:0 2px 6px rgba(110,130,90,.12)}
.spg-tv-body{background:#faf9f1;padding:8px 13px 10px;scrollbar-width:thin;scrollbar-color:#cbd7bf transparent}
.spg-tv-body::-webkit-scrollbar{width:4px;height:4px}
.spg-tv-body::-webkit-scrollbar-thumb{background:#cbd7bf;border-radius:99px}
.spg-tv-body::-webkit-scrollbar-track{background:transparent}
.spg-tv .spg-tr-big{color:#56684f;font-family:"Songti SC","SimSun",serif;font-size:18px}
.spg-tv .spg-tr-note,.spg-tv .spg-tr-muted{color:#95a08e;font-size:8px;line-height:1.55}
.spg-tv .spg-tr-label{color:#8b9b84}
.spg-tv .spg-tr-select{background:#fffdf6;border:1px solid #dfe2d2;color:#55654f;border-radius:8px;padding:7px 8px;font-size:9px;box-shadow:0 1px 2px rgba(120,130,100,.05)}
.spg-tv .spg-tr-brief{background:#fffdf6;border:1px solid #e5e2cf;border-left:3px solid #b9cda8;border-radius:10px;box-shadow:0 3px 10px rgba(110,120,90,.08);padding:9px 10px}
.spg-tv .spg-tr-brief-top b{color:#5f7356;font:800 10px/1.2 "Segoe UI","Microsoft YaHei",sans-serif}
.spg-tv .spg-tr-brief-top small{color:#a3ab97;font-size:7px}
.spg-tv .spg-tr-brief-premise{color:#5f6d58;font:10px/1.65 "Songti SC","SimSun",serif;margin:5px 0 7px}
.spg-tv .spg-tr-choice{background:#fbfaf3;border:1px solid #e1e2d2;border-radius:8px;padding:7px;box-shadow:none}
.spg-tv .spg-tr-choice b{color:#5f7356;font-size:9px;font-weight:800}
.spg-tv .spg-tr-choice small{color:#a0aa95;font-size:7px}
.spg-tv .spg-tr-choice.on{background:#e7f1dd;border-color:#b9cda8;box-shadow:0 2px 6px rgba(120,140,100,.1)}
.spg-tv .spg-tr-choice.on b{color:#4f6849}.spg-tv .spg-tr-choice.on small{color:#78906e}
.spg-tv .spg-tr-slots{gap:6px}
.spg-tv .spg-tr-slot{background:#fdfcf6;border:1px dashed #d6ddc8;border-radius:10px;min-height:46px;box-shadow:none}
.spg-tv .spg-tr-slot.filled{background:#f1f7ea;border:1px solid #bfd2b0}
.spg-tv .spg-tr-plus{color:#a9b9a0}
.spg-tv .spg-tr-slot small{color:#9aa792}
.spg-tv .spg-tr-inv{gap:5px}
.spg-tv .spg-tr-item{background:#fffdf6;border:1px solid #e2e3d3;color:#6f7d67;border-radius:8px;box-shadow:0 1px 2px rgba(120,130,100,.05)}
.spg-tv .spg-tr-item.on{background:#e7f1dd;border-color:#b9cda8;color:#536b4d;box-shadow:0 2px 5px rgba(120,140,100,.12)}
.spg-tv .spg-tr-style{background:#f2f5e9;border:1px solid #e0e5d4;color:#718568;border-radius:8px;font-size:8px;padding:6px 8px}
.spg-tv .spg-tr-primary{background:linear-gradient(180deg,#a8c397,#91af81);border:1px solid #85a374;color:#2c3d2a;border-radius:999px;font-weight:800;letter-spacing:.06em;box-shadow:0 4px 10px rgba(120,145,105,.22);padding:9px 0}
.spg-tv .spg-tr-primary:active{transform:translateY(1px);box-shadow:0 2px 5px rgba(120,145,105,.2)}
.spg-tv .spg-tr-second{background:#fffdf6;border:1px solid #d7dfca;color:#6f8366;border-radius:999px}
.spg-tv .spg-tr-briefline{background:#f2f6ea;border-left:2px solid #b9cda8;color:#718568;border-radius:0 7px 7px 0}
.spg-tv .spg-tr-card{background:#fffdf7;border:1px solid #e6dfcb;border-radius:10px;box-shadow:0 5px 16px rgba(105,115,85,.12);color:#545044}
.spg-tv .spg-tr-card-top{border-bottom:1px dashed #e2dcc9}
.spg-tv .spg-tr-card-top b{color:#5b5a4a;font-family:"Songti SC","SimSun",serif}
.spg-tv .spg-tr-card-foot{color:#a49b83}
.spg-tv .spg-tr-ps{color:#7c6a51;border-top:1px dashed #e4dcc9}
.spg-tv .spg-tr-extras p{color:#7c6a51}
.spg-tv .spg-tr-conts{gap:5px}
.spg-tv .spg-tr-cont{background:#fffdf6;border:1px solid #e2e3d3;color:#8a9982;border-radius:999px;padding:6px 0}
.spg-tv .spg-tr-cont.on{background:#e6f0dc;border-color:#c0d3b2;color:#536b4d;box-shadow:0 2px 5px rgba(120,140,100,.1)}
.spg-tv .spg-tr-mapbtn{background:#fffdf6;border:1px solid #cfdcc3;color:#6f8366;border-radius:999px;padding:8px 0;box-shadow:0 2px 6px rgba(120,140,100,.08)}
.spg-tv .spg-tr-citylist{gap:5px}
.spg-tv .spg-tr-city{background:#fffdf6;border:1px solid #e2e3d3;color:#687660;border-radius:9px;padding:6px;box-shadow:0 1px 2px rgba(120,130,100,.04)}
.spg-tv .spg-tr-city b{color:#5f7058;font-weight:800}
.spg-tv .spg-tr-city.deep b{color:#7f9a6c}
.spg-tv .spg-tr-city.on{background:#eef6e7;border-color:#b9cda8;box-shadow:0 2px 6px rgba(120,140,100,.1)}
.spg-tv .spg-tr-city.locked{opacity:.5}
.spg-tv .spg-tr-city small{color:#a3ad9b}
.spg-tv .spg-tr-citydetail{background:#fffdf6;border:1px solid #e4e1cf;border-radius:10px;padding:8px;box-shadow:0 3px 9px rgba(110,120,90,.07)}
.spg-tv .spg-tr-citydetail b{color:#5c6e55}
.spg-tv .spg-tr-citydetail p{color:#7f8d78}
.spg-tv .spg-tr-attr{background:#fffdf6;border:1px solid #e3e2d1;border-radius:10px;padding:8px;margin-bottom:6px;box-shadow:0 2px 6px rgba(110,120,90,.05)}
.spg-tv .spg-tr-attr-top b{color:#5e7057}
.spg-tv .spg-tr-attr-top span{color:#93a487;font-size:7px;font-weight:700}
.spg-tv .spg-tr-stamps i{border-color:#d7dfca;color:#9fac96;background:#f8f7ef}
.spg-tv .spg-tr-stamps i.on{background:#dceccf;border-color:#b4cba4;color:#536b4d}
.spg-tv .spg-tr-attr small{color:#9aa792}
.spg-tv .spg-tr-stampgrid i{background:#f5f3e8;border:1px solid #e2e3d3;border-radius:3px}
.spg-tv .spg-tr-stampgrid i.on{background:#cfe2c0;border-color:#b4cba4;box-shadow:none}
.spg-tv .spg-tr-titles span{background:#f0f5e8;border-color:#d7dfca;color:#7f9a6c;border-radius:999px}
.spg-tv .spg-tr-memlist{border-top:1px dashed #e1e3d5;margin-top:8px;padding-top:6px}
.spg-tv .spg-tr-memtitle{color:#7f9a6c;font:800 9px/1.2 "Segoe UI","Microsoft YaHei",sans-serif}
.spg-tv .spg-tr-mem{border-bottom:1px solid #eeeee2;padding:5px 0;color:#7c8a74}
.spg-tv .spg-tr-mem b{color:#93a487}
.spg-atlas-mask{background:rgba(80,92,72,.3);backdrop-filter:blur(4px)}
.spg-atlas-640{background:linear-gradient(180deg,#fdfbf3,#f3f6ea);border:1px solid #d8ddc9;border-radius:16px;box-shadow:0 20px 50px rgba(70,80,60,.22);color:#4e5b49}
.spg-atlas-head{border-bottom:1px solid #e4e6d7;padding:11px 14px 7px}
.spg-atlas-head b{color:#53664d;font:800 14px/1.2 "Songti SC","SimSun",serif}
.spg-atlas-head span{color:#9aa792}
.spg-atlas-close{background:#f6f4e8;border:1px solid #d9ddcb;color:#72856a}
.spg-atlas-canvas{background:radial-gradient(ellipse at 30% 40%,rgba(255,255,255,.5),transparent 60%)}
.spg-atlas-zone{background:#eef4e6;border:1px dashed #cfdcc3;border-radius:40% 30% 45% 35%}
.spg-atlas-zone>span{color:#9aa792}
.spg-atlas-pin i{background:#c6d3bb;border:1px solid #aebe9f;box-shadow:0 0 0 1px rgba(255,255,255,.5)}
.spg-atlas-pin.on i{background:#d99867;border-color:#bd7f50;box-shadow:0 0 0 2px rgba(217,152,103,.18)}
.spg-atlas-pin.locked i{opacity:.35}
.spg-atlas-pin.sel i{background:#a8c397;border-color:#7f9a6c;box-shadow:0 0 0 3px rgba(168,195,151,.22)}
.spg-atlas-pin span{color:#7c8a74}
.spg-atlas-hint{color:#a3ad9b}
.spg-atlas-detail{border-top:1px dashed #e1e3d5;padding-top:6px;color:#7c8a74}
.spg-atlas-detail b{color:#5c6e55}
.spg-atlas-detail span{color:#93a487}
.spg-atlas-detail p{color:#7c8a74}

/* ── Travel V2：路线 / 事件 / 相册 ─────────────────────────────── */
.spg-v2-route{display:flex;align-items:center;gap:2px;overflow-x:auto;padding:7px 8px;background:#fffdf6;border:1px dashed #d8dfc9;border-radius:10px;scrollbar-width:none}
.spg-v2-route::-webkit-scrollbar{display:none}
.spg-v2-route.empty{color:#9aa792;font-size:8px;justify-content:center}
.spg-v2-route.compact{padding:5px 7px}
.spg-v2-route-node{font-size:9px;font-weight:800;color:#65775d;white-space:nowrap;padding:2px 3px;border-radius:4px}
.spg-v2-route-node.home{color:#9aa792;font-weight:600}
.spg-v2-route-node.dest{color:#4f6849;background:#e7f1dd;padding:2px 6px}
.spg-v2-route-arrow{font-style:normal;color:#a9b9a0;font-size:11px;padding:0 1px}
.spg-v2-route-distance{margin-left:auto;font-style:normal;color:#a0ac97;font-size:7px;white-space:nowrap;padding-left:5px}
.spg-v2-via{margin-top:6px;background:#fffdf6;border:1px solid #e4e3d2;border-radius:9px;padding:6px 7px}
.spg-v2-via-head{display:flex;align-items:baseline;justify-content:space-between;gap:6px}
.spg-v2-via-head b{font-size:8px;color:#6c7d64}
.spg-v2-via-head small{font-size:7px;color:#a2ad99}
.spg-v2-via-row{display:flex;gap:4px;overflow-x:auto;padding-top:5px;scrollbar-width:none}
.spg-v2-via-row::-webkit-scrollbar{display:none}
.spg-v2-via-chip{flex:0 0 auto;border:1px solid #e0e4d3;background:#fbfaf3;color:#7d8c74;border-radius:99px;padding:4px 7px;font-size:7px;font-weight:700;cursor:pointer}
.spg-v2-via-chip.on{background:#e7f1dd;border-color:#b9cda8;color:#4f6849}
.spg-v2-timeline{position:relative;padding:1px 0 2px 3px;margin:2px 0 7px}
.spg-v2-ev{position:relative;display:flex;gap:7px;padding:4px 0 6px 0;border-left:1px solid #dfe7d4;margin-left:5px}
.spg-v2-ev:before{content:"";position:absolute;left:-4px;top:10px;width:7px;height:7px;border-radius:50%;background:#b9cda8;border:1px solid #fffdf6;box-shadow:0 0 0 1px #b9cda8}
.spg-v2-ev.depart:before{background:#9fbb8e}.spg-v2-ev.arrive:before{background:#d99867}.spg-v2-ev.photo:before{background:#e5b76f}.spg-v2-ev.rest:before,.spg-v2-ev.camp:before{background:#a9c3c6}
.spg-v2-ev-mark{position:absolute;left:-14px;top:7px;width:12px;text-align:center;font-size:7px;color:#8b9b84;background:#faf9f1}
.spg-v2-ev-body{flex:1;min-width:0;padding-left:6px}
.spg-v2-ev-head{display:flex;align-items:baseline;justify-content:space-between;gap:5px}
.spg-v2-ev-head b{font-size:8px;color:#5f7356}
.spg-v2-ev-head small{font-size:6px;color:#a7b19c;white-space:nowrap}
.spg-v2-ev-body p{margin:2px 0 0;color:#93a08a;font-size:7px;line-height:1.45;word-break:break-word}
.spg-v2-rarity{display:inline-block;margin-top:3px;border-radius:3px;padding:1px 4px;font-size:6px;font-weight:800}
.spg-v2-rarity.normal{background:#f2f0e4;color:#9d947c}
.spg-v2-rarity.tools{background:#e8f1de;color:#6d8a5d}
.spg-v2-rarity.unique{background:#f5e8ca;color:#a97934}
.spg-v2-photo-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;padding:2px 1px 5px}
.spg-v2-photo{position:relative;display:block;width:100%;text-align:left;border:1px solid #e3ddca;background:#fffdf7;border-radius:4px;padding:4px 4px 5px;cursor:pointer;box-shadow:0 3px 7px rgba(110,120,90,.1);transform:rotate(-.6deg)}
.spg-v2-photo:nth-child(2n){transform:rotate(.7deg)}
.spg-v2-photo:hover{box-shadow:0 5px 12px rgba(110,120,90,.16);transform:rotate(0)}
.spg-v2-photo-art{display:block;position:relative;height:78px;border-radius:2px;overflow:hidden;background:#eef4e6;contain:layout}
.spg-v2-photo-art .spg-scene{position:absolute;top:0;left:0;width:100%;height:100%;right:auto;bottom:auto}
.spg-v2-photo-art .spg-scene svg{display:block;width:100%;height:100%}
.spg-v2-photo-tape{position:absolute;left:50%;top:-4px;width:32px;height:9px;margin-left:-16px;background:rgba(221,226,202,.75);border:1px solid rgba(255,255,255,.5);transform:rotate(-2deg)}
.spg-v2-photo-meta{display:flex;flex-direction:column;gap:1px;padding:4px 1px 0}
.spg-v2-photo-meta b{font-size:8px;color:#5f6d58;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.spg-v2-photo-meta small{font-size:6px;color:#a3ad9b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.spg-v2-photo.unique{background:#fffaf0;border-color:#d9c28f}
.spg-v2-photo.tools{background:#fbfdf6;border-color:#cbdcc0}
.spg-v2-album-empty{background:#fffdf6;border:1px dashed #d9dfcd;border-radius:9px;padding:16px 12px;text-align:center}
.spg-v2-album-empty b{font-size:9px;color:#72856a}
.spg-v2-album-empty p{margin:4px 0 0;font-size:7px;color:#a3ad9b}
.spg-v2-empty{color:#9aa792;font-size:8px;padding:8px 2px}
.spg-v2-mem-route{display:block;color:#a3ad9b;font-size:6px;line-height:1.4;margin-top:1px}

/* ── Travel Game：场景即界面 ───────────────────────────────────── */
.spg-tg{flex:1 1 auto;min-height:0;height:auto;display:flex;flex-direction:column;background:#faf9f1;position:relative;overflow:hidden;color:#4f634c;font-family:"Segoe UI","Microsoft YaHei",sans-serif}
.tg-top{flex:0 0 26px;display:flex;align-items:center;gap:6px;padding:5px 12px;background:#f5f3e6;border-bottom:1px solid #e6e4d4;font-size:7px;color:#8b9b84;letter-spacing:.05em}
.tg-seal{display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:3px;background:#d99867;color:#fff8ee;font:800 8px/1 "Songti SC","SimSun",serif;box-shadow:inset 0 0 0 1px rgba(255,255,255,.3)}
.tg-top-right{margin-left:auto;color:#9aa792;font-size:6px}
.tg-scene{position:relative;flex:1;min-height:0;overflow:hidden;background:#eaf3e0;animation:tg-scene-in .42s ease-out}
.tg-scene:before{content:"";position:absolute;inset:0;z-index:2;pointer-events:none;background:radial-gradient(ellipse at 32% 16%,rgba(255,247,205,.14),transparent 40%),radial-gradient(ellipse at 65% 45%,rgba(255,255,255,.08),transparent 52%)}
.tg-scene:after{content:"";position:absolute;inset:0;z-index:3;pointer-events:none;box-shadow:inset 0 0 38px rgba(70,86,58,.1)}
.tg-art{position:absolute;inset:0;display:block;width:100%;height:100%}
/* 舞台：canvas 铺满，热区层与「画面矩形」严丝合缝（contain 适配，两边留奶油色纸边） */
.tg-stagewrap{position:absolute;inset:0;overflow:hidden;background:#f6e7c8}
.tg-stage-canvas{position:absolute;inset:0;width:100%;height:100%}
.tg-hots{position:absolute;pointer-events:none}
.tg-hots .tg-hot{width:56px;height:56px;margin:-28px 0 0 -28px}
.tg-cloud-a{animation:tg-drift 18s linear infinite}
.tg-cloud-b{animation:tg-drift 26s linear infinite reverse}
.tg-road-line{animation:tg-dash 1.6s linear infinite}
.tg-birds{animation:tg-birds 5s ease-in-out infinite}
@keyframes tg-drift{0%{transform:translateX(-8px)}50%{transform:translateX(12px)}100%{transform:translateX(-8px)}}
@keyframes tg-bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-3px)}}
@keyframes tg-dash{to{stroke-dashoffset:-44}}
@keyframes tg-birds{0%,100%{transform:translateY(0)}50%{transform:translateY(-6px)}}
.tg-hot{position:absolute;left:var(--tg-x);top:var(--tg-y);width:46px;height:46px;margin:-23px 0 0 -23px;z-index:5;border:0;background:transparent;border-radius:50%;cursor:pointer;padding:0}
.tg-hot:hover,.tg-hot:focus-visible{background:transparent;border:0;outline:none;box-shadow:none;transform:none}
.tg-hot:focus-visible{outline:1px dashed rgba(111,131,102,.55);outline-offset:3px}
.tg-hot-tag{position:absolute;left:50%;bottom:-9px;transform:translateX(-50%);white-space:nowrap;background:#fffdf6;border:1px solid #d9dfcd;border-radius:99px;color:#66785e;font-size:6px;padding:2px 6px;opacity:0;transition:opacity .14s;pointer-events:none;box-shadow:0 2px 5px rgba(90,100,70,.1)}

.tg-hot-shark .tg-hot-tag{opacity:0}
.tg-hot-envelope.on{background:transparent;border:0;animation:none}
.tg-hot-envelope.on:after{content:"";position:absolute;left:50%;top:50%;width:8px;height:8px;margin:-4px;border-radius:50%;background:#e5b76f;box-shadow:0 0 0 4px rgba(229,183,111,.16);animation:tg-pulse 1.5s ease-in-out infinite}
.tg-hot-envelope.on .tg-hot-tag{opacity:1}
@keyframes tg-scene-in{0%{opacity:.2;transform:scale(1.015)}100%{opacity:1;transform:scale(1)}}
.tg-curtain{position:absolute;inset:0;z-index:60;pointer-events:none;background:linear-gradient(100deg,#fbf8ef,#f4efdf 55%,#fbf8ef);box-shadow:inset 0 0 60px rgba(120,130,100,.06)}
.tg-curtain-out{animation:tg-curtain-out .18s ease-in both}
.tg-curtain-in{animation:tg-curtain-in .28s ease-out both}
.tg-curtain-travel{animation:tg-curtain-out .34s ease-in both;background:linear-gradient(100deg,#f8f2df,#e9efd8)}
@keyframes tg-curtain-out{0%{opacity:0;clip-path:inset(0 0 100% 0)}100%{opacity:1;clip-path:inset(0 0 0 0)}}
@keyframes tg-curtain-in{0%{opacity:1;clip-path:inset(0 0 0 0)}100%{opacity:0;clip-path:inset(100% 0 0 0)}}
.tg-smoke{animation:tg-smoke 4s ease-in-out infinite;transform-box:fill-box;transform-origin:50% 100%}
.tg-train-scroll{animation:tg-scroll 18s linear infinite}
.tg-train-poles{animation:tg-poles 4s linear infinite}
.tg-canopy{animation:tg-sway 4.5s ease-in-out infinite;transform-box:fill-box;transform-origin:50% 100%}
@keyframes tg-smoke{0%,100%{transform:translateY(0);opacity:.5}50%{transform:translateY(-6px);opacity:.75}}
@keyframes tg-scroll{0%{transform:translateX(0)}100%{transform:translateX(-120px)}}
@keyframes tg-poles{0%{transform:translateX(0);opacity:.45}100%{transform:translateX(-150px);opacity:.2}}
@keyframes tg-sway{0%,100%{transform:rotate(-1deg)}50%{transform:rotate(1deg)}}
.tg-home-stamp{position:absolute;pointer-events:none;right:18%;top:21%;z-index:5;color:#d99867;border:1px solid #d99867;border-radius:50%;width:38px;height:38px;display:flex;align-items:center;justify-content:center;font:800 8px/1 "Songti SC","SimSun",serif;transform:rotate(13deg);opacity:.75;animation:tg-stamp-in .5s ease-out both}
@keyframes tg-pulse{0%,100%{box-shadow:0 0 0 0 rgba(217,152,103,.25)}50%{box-shadow:0 0 0 8px rgba(217,152,103,0)}}
@keyframes tg-stamp-in{0%{transform:rotate(13deg) scale(1.8);opacity:0}100%{transform:rotate(13deg) scale(1);opacity:.75}}
.tg-hud{flex:0 0 auto;min-height:60px;display:flex;flex-wrap:wrap;align-items:center;gap:5px 8px;padding:8px 12px 9px;background:#fbf8ef;border-top:1px solid #e6e4d4}
.tg-speech{flex:1 1 250px;min-width:0;font:9px/1.35 "Songti SC","SimSun",serif;color:#66785e;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tg-speech-dot{display:inline-block;width:5px;height:5px;border-radius:50%;background:#a8c397;margin-right:5px;vertical-align:1px}
.tg-choice{display:flex;gap:4px;flex:0 0 auto}
.tg-choice-tag{border:1px solid #dfe4d2;background:#fffdf6;color:#8b9b84;border-radius:99px;padding:3px 7px;font-size:7px;cursor:pointer}
.tg-choice-tag.on{background:#e6f0dc;border-color:#b9cda8;color:#4f6849}
.tg-count{flex:0 0 auto;font-size:7px;color:#a0ab97;background:#f1f5e9;border:1px solid #dfe7d3;border-radius:99px;padding:3px 7px}
.tg-overlay{position:absolute;inset:0;z-index:40;background:rgba(70,80,60,.32);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;padding:7px}
.tg-sheet{position:relative;width:100%;max-height:calc(100% - 4px);overflow-y:auto;background:linear-gradient(180deg,#fffdf6,#f7f5e8);border:1px solid #d9dfcd;border-radius:14px;padding:10px 12px 12px;box-shadow:0 18px 44px rgba(70,80,60,.25);scrollbar-width:thin;scrollbar-color:#cbd7bf transparent}
.tg-sheet::-webkit-scrollbar{width:4px}.tg-sheet::-webkit-scrollbar-thumb{background:#cbd7bf;border-radius:9px}
.tg-close{position:absolute;right:6px;top:6px;z-index:2;width:20px;height:20px;border:1px solid #e1e3d4;background:#f8f7ef;color:#7c8a74;border-radius:50%;padding:0;line-height:17px;cursor:pointer}
.tg-sheet-title{display:flex;align-items:baseline;justify-content:space-between;gap:6px;margin:1px 20px 8px 1px}
.tg-sheet-title b{font:800 13px/1.2 "Songti SC","SimSun",serif;color:#56684f}
.tg-sheet-title small{font-size:6px;color:#a3ad9b}
.tg-tag{border:1px solid #d9dfcd;background:#fffdf6;color:#6f8366;border-radius:99px;padding:5px 9px;font-size:7px;cursor:pointer;white-space:nowrap}
.tg-tag.primary{background:#e6f0dc;border-color:#b9cda8;color:#4f6849;font-weight:800}
.tg-tag.done{background:#f2f0e4;color:#9d947c}
.tg-tag.wide{width:100%;margin-top:8px;padding:8px}
.tg-empty{color:#9aa792;font-size:8px;text-align:center;padding:12px}
.tg-world{position:relative;height:330px;margin-top:4px;background:radial-gradient(ellipse at 45% 40%,#f4f8ec,#e8f0de);border:1px dashed #d7dfc9;border-radius:12px;overflow:hidden}
.tg-blob{position:absolute;border:1px solid rgba(159,187,142,.45);background:rgba(220,235,207,.75);border-radius:46% 34% 42% 38%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;cursor:pointer;color:#698060;box-shadow:inset 0 0 12px rgba(255,255,255,.4)}
.tg-blob:hover{border-color:#8faf7e;background:#dcebd0}
.tg-blob b{font:800 8px/1 "Songti SC","SimSun",serif}.tg-blob small{font-size:6px;color:#9aa792}
.tg-world-home{position:absolute;left:12px;bottom:10px;border:1px solid #d99867;background:#fffdf6;color:#b37a4e;border-radius:99px;font-size:7px;padding:3px 7px}
.tg-map-back{position:absolute;left:2px;top:24px;border:0;background:none;color:#8b9b84;font-size:8px;cursor:pointer}
.tg-region{position:relative;height:330px;margin-top:20px;background:radial-gradient(ellipse at 50% 50%,#f4f8ec,#e8f0de);border:1px dashed #d7dfc9;border-radius:12px;overflow:hidden}
.tg-region-land{position:absolute;left:4%;top:8%;width:92%;height:84%;background:rgba(183,208,164,.35);border:1px solid rgba(159,187,142,.45);border-radius:48% 32% 44% 36% / 38% 44% 34% 48%;box-shadow:inset 0 0 30px rgba(255,255,255,.3)}
.tg-compass{position:absolute;right:9px;top:8px;width:24px;height:24px;border:1px solid #b9cda8;border-radius:50%;color:#8b9b84;font-size:7px;display:flex;align-items:center;justify-content:center;background:#fbf8ef}
.tg-compass:after{content:"";position:absolute;left:50%;top:2px;width:1px;height:7px;background:#d99867;transform:translateX(-50%) rotate(18deg)}
.tg-scale{position:absolute;left:9px;bottom:7px;color:#a3ad9b;font-size:8px;letter-spacing:2px}
.tg-pin{position:absolute;width:18%;min-height:30px;border:1px solid transparent;background:transparent;border-radius:7px;display:flex;flex-direction:column;align-items:flex-start;gap:2px;padding:3px 2px;cursor:pointer;text-align:left}
.tg-pin:hover{background:rgba(255,253,246,.65);border-color:#d7dfc9}
.tg-pin i{position:relative;width:7px;height:7px;border-radius:50%;background:#b9cda8;border:1px solid #fffdf6;box-shadow:0 0 0 1px #b9cda8}
.tg-pin.deep i{background:#d99867;box-shadow:0 0 0 1px #d99867}
.tg-pin span{font:7px/1.1 "Segoe UI","Microsoft YaHei",sans-serif;color:#6f8366;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
.tg-pin.locked{opacity:.38;cursor:not-allowed}.tg-pin.locked i{background:#b9b9a7;box-shadow:none}
.tg-pin.dest i{background:#8faf7e;box-shadow:0 0 0 3px rgba(143,175,126,.2)}
.tg-pin.via i{background:#e5b76f;box-shadow:0 0 0 3px rgba(229,183,111,.18)}
.tg-pin.picked{background:#fffdf6;border-color:#b9cda8}
.tg-map-route{display:flex;align-items:center;gap:3px;overflow-x:auto;margin:7px 0 5px;padding:5px 6px;background:#fffdf6;border:1px dashed #d7dfc9;border-radius:8px;color:#708269;font-size:8px;scrollbar-width:none}
.tg-map-route em{font-style:normal;color:#b6c3ac}.tg-map-route span.dest{color:#4f6849;background:#e6f0dc;border-radius:4px;padding:1px 4px}.tg-map-route small{margin-left:auto;color:#a3ad9b;font-size:6px}
.tg-map-via{display:flex;gap:4px;flex-wrap:wrap;margin-bottom:5px}.tg-map-via .tg-tag{padding:3px 6px;font-size:6px}
.tg-pin-card{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:6px 7px;background:#f7f5e8;border:1px solid #e5e1cf;border-radius:8px;margin:3px 0}
.tg-pin-card b{display:block;font-size:9px;color:#56684f}.tg-pin-card small{font-size:6px;color:#9aa792}.tg-pin-actions{display:flex;gap:4px}
.tg-map-foot{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:6px}.tg-map-foot span{font-size:7px;color:#9aa792}
.tg-bag-open{position:relative;background:linear-gradient(160deg,#b58a70,#9d735b);border:1px solid #8d6c56;border-radius:18px 18px 12px 12px;padding:14px 12px 12px;margin:4px 0 10px;box-shadow:inset 0 0 0 2px rgba(255,255,255,.12)}
.tg-bag-open:before{content:"";position:absolute;left:50%;top:-9px;width:48px;height:18px;margin-left:-24px;border:3px solid #8d6c56;border-bottom:0;border-radius:12px 12px 0 0}
.tg-bag-slots{display:flex;gap:7px;justify-content:center;position:relative;z-index:2}
.tg-bag-slot{width:84px;height:62px;border:1px dashed rgba(255,253,246,.6);background:rgba(255,253,246,.14);border-radius:9px;color:#fffdf6;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;cursor:pointer}
.tg-bag-slot.filled{background:rgba(255,253,246,.8);border-style:solid;color:#5f6d58}
.tg-bag-slot span{font-size:19px}.tg-bag-slot small{font-size:6px;color:inherit;opacity:.8}
.tg-plus{font-size:16px!important;opacity:.6}
.tg-bag-strap{position:absolute;left:24px;right:24px;bottom:6px;height:1px;background:rgba(255,253,246,.25)}
.tg-food{display:flex;flex-wrap:wrap;gap:5px;padding:1px 1px 3px}
.tg-food-item{width:47px;height:44px;border:1px solid #e2e3d3;background:#fffdf6;border-radius:8px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;cursor:pointer;color:#6f7d67}
.tg-food-item span{font-size:16px}.tg-food-item small{font-size:6px;color:#a3ad9b}.tg-food-item.on{background:#e6f0dc;border-color:#b9cda8}
.tg-city-photo{display:block;width:100%;height:100%;object-fit:cover}
.tg-album .spg-v2-photo-grid{grid-template-columns:repeat(3,minmax(0,1fr))}
.tg-album .spg-v2-photo-art{height:70px}.tg-album .spg-v2-photo-meta b{font-size:7px}
.tg-passport{font-size:8px}
.tg-attr-row{display:grid;grid-template-columns:1fr 1fr;gap:5px;margin-bottom:7px}
.tg-attr{border:1px solid #e4e2d1;background:#fffdf6;border-radius:8px;padding:6px}
.tg-attr b{display:block;font-size:8px;color:#5f7356}.tg-attr span{font-size:6px;color:#a3ad9b}.tg-attr i{display:flex;gap:2px;margin-top:4px}
.tg-attr em{width:9px;height:9px;border:1px solid #d7dfca;border-radius:50%;background:#f8f7ef}.tg-attr em.on{background:#dceccf;border-color:#b4cba4}
.tg-seal-grid{display:grid;grid-template-columns:repeat(20,1fr);gap:2px;padding:5px;background:#fffdf6;border:1px solid #e4e2d1;border-radius:7px;margin-bottom:7px}
.tg-seal-grid i{aspect-ratio:1;border:1px solid #e2e3d3;border-radius:2px;background:#f8f7ef}.tg-seal-grid i.on{background:#cfe2c0;border-color:#b4cba4}
.tg-mem{max-height:120px;overflow:auto}.tg-mem>div{padding:4px 0;border-bottom:1px dashed #e6e6d8}.tg-mem b{font-size:8px;color:#66785e}.tg-mem span{display:block;font-size:7px;color:#8b9b84}.tg-mem small{font-size:6px;color:#a3ad9b}
.tg-letter{font-size:8px;color:#66785e}.tg-letter-head{display:flex;justify-content:space-between;border-bottom:1px dashed #e5e4d3;padding-bottom:5px;margin-bottom:5px}.tg-letter-head b{font:800 13px/1.2 "Songti SC","SimSun",serif;color:#56684f}.tg-letter-head small{font-size:7px;color:#9aa792}.tg-letter-note{margin:7px 0 0;padding:6px;background:#f5f7ea;border-left:2px solid #b9cda8;font-size:7px;line-height:1.5;color:#7c8a74}
.tg-result .spg-v2-timeline{max-height:170px;overflow:auto;margin-bottom:6px}
.tg-result-photos{display:flex;gap:5px;overflow-x:auto;padding:2px 0 6px;scrollbar-width:none}.tg-result-photos .spg-v2-photo{flex:0 0 94px}.tg-result-photos .spg-v2-photo-art{height:58px}
.tg-postcard{display:block;width:100%;border:1px solid #e3dcc8;background:#fffdf7;border-radius:9px;padding:4px;text-align:left;cursor:pointer;margin:5px 0}
.tg-postcard-art{display:block;position:relative;height:78px;overflow:hidden;border-radius:5px;background:#eef4e6;contain:layout}.tg-postcard-art .spg-scene{position:absolute;top:0;left:0;width:100%;height:100%}
.tg-postcard b{display:block;font-size:9px;color:#5f6d58;padding:4px 2px 0}.tg-postcard small{display:block;font-size:6px;color:#a3ad9b;padding:1px 2px 2px}
.tg-postcard.read{opacity:.7}
.tg-result-actions{display:flex;gap:5px;margin-top:5px}.tg-result-actions .tg-tag{flex:1;text-align:center}
@media (prefers-reduced-motion: reduce){.tg-pig,.tg-cloud-a,.tg-cloud-b,.tg-road-line,.tg-birds,.tg-hot-envelope.on{animation:none}}
/* ── 空相册：三张空拍立得，别做成"报错页" ── */
.tg-album-empty{position:relative;display:block;border:0;background:transparent;padding:0;overflow:hidden;border-radius:14px;aspect-ratio:8/5;box-shadow:0 8px 22px rgba(90,70,35,.12)}
.tg-empty-art{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}
.tg-empty-body{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);display:flex;flex-direction:column;align-items:center;gap:8px;text-align:center;padding:24px 40px;background:radial-gradient(closest-side,rgba(255,252,244,.95) 0%,rgba(255,252,244,.78) 55%,rgba(255,252,244,0) 100%)}
.tg-empty-body b{font:800 15px/1.3 "Songti SC","SimSun",serif;color:#5a6a4f}
.tg-empty-body p{margin:0;font-size:11.5px;color:#8b9b84}
.tg-mid{display:flex;flex-direction:column;gap:12px;align-items:center}
.tg-mid-card{width:100%;max-width:420px;background:#fffdf6;border:1px solid #ded0b0;border-radius:12px;padding:10px;box-shadow:0 8px 22px rgba(80,60,30,.14);transform:rotate(-.6deg)}
.tg-mid-art{width:100%;aspect-ratio:8/5;overflow:hidden;border-radius:8px;background:#eef4e6}
.tg-mid-art img{width:100%;height:100%;object-fit:cover;display:block}
.tg-mid-body{padding:8px 4px 2px}
.tg-mid-body b{display:block;font:800 15px/1.3 "Songti SC","SimSun",serif;color:#4f5f47}
.tg-mid-body small{display:block;margin-top:2px;font-size:10.5px;color:#9aa78f}
.tg-mid-body p{margin:8px 0 0;font-size:12.5px;line-height:1.65;color:#5d6b52}
.tg-mid-foot small{font-size:11px;color:#a5a08c}
.tg-mid-empty{display:flex;flex-direction:column;align-items:center;gap:4px;padding:28px 0;color:#8b9b84}
/* ── 旅行地图：真经纬度 + 洲级缩放 ── */
.tg-sheet-map{width:min(700px,100%)}
.tg-count.tg-self{background:#f6ead3;border-color:#dcc49a;color:#8a6a3c}
.tgm{display:flex;flex-direction:column;gap:10px}
.tgm-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.tgm-title{font:800 18px/1.2 "Songti SC","SimSun",serif;color:#4f5f47}
.tgm-chips{display:flex;gap:6px;flex-wrap:wrap;margin-left:auto}
.tgm-chip{border:1px solid #e0d2b3;background:#fffdf6;border-radius:999px;padding:4px 10px;font-size:11px;color:#6b7a5f;cursor:pointer;transition:background .14s,border-color .14s,transform .14s}
.tgm-chip:hover{background:#f4f8ec;transform:translateY(-1px)}
.tgm-chip.on{background:#e6f0dc;border-color:#b9cda8;color:#47603f;font-weight:700}
.tgm-stage{position:relative;width:100%;aspect-ratio:2/1;overflow:hidden;border-radius:14px;border:1px solid #d9c9a6;background:#dfe9e2;box-shadow:inset 0 0 26px rgba(90,80,50,.14)}
.tgm-inner{position:absolute;inset:0;transform-origin:0 0;transition:transform .42s cubic-bezier(.2,.8,.2,1)}
.tgm-img{position:absolute;inset:0;width:100%;height:100%;object-fit:fill;user-select:none;-webkit-user-drag:none}
.tgm-route{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.tgm-route-line{fill:none;stroke:#c9793f;stroke-width:.55;stroke-dasharray:2 1.6;stroke-linecap:round;opacity:.9}
/* 针脚：印刷地图风格的小圆点——细深色描边 + 实心，不用白圈（白圈会变成"气泡"） */
.tgm-cluster{position:absolute;width:17px;height:17px;margin:-8.5px 0 0 -8.5px;padding:0;border-radius:50%;border:1.2px solid #8a6132;background:rgba(255,250,238,.96);color:#7a5a35;font:700 9px/15px "Microsoft YaHei UI",sans-serif;text-align:center;cursor:pointer;box-shadow:0 1px 4px rgba(60,44,20,.3);transform:scale(var(--tgm-inv,1));transform-origin:center;transition:transform .14s}
.tgm-cluster:hover{border-color:#b8663a;box-shadow:0 2px 8px rgba(60,44,20,.35)}
.tgm-pin{position:absolute;width:7px;height:7px;margin:-3.5px 0 0 -3.5px;padding:0;border-radius:50%;border:1.1px solid #4e6a3a;background:#a6c885;box-shadow:0 1px 1.5px rgba(40,32,16,.28);cursor:pointer;transform:scale(var(--tgm-inv,1));transform-origin:center;transition:box-shadow .16s,background .16s}
.tgm-pin.deep{background:#d9843f;border-color:#8a4f33}
.tgm-pin.locked{background:#cfcfbe;border-color:#a8a894;opacity:.6}
.tgm-pin.stamp{background:#6f9350;border-color:#3c5628}
.tgm-pin.dest{background:#43702f;border-color:#2f4d21;box-shadow:0 0 0 3px rgba(67,112,47,.22),0 1px 1.5px rgba(40,32,16,.28)}
.tgm-pin.via{background:#e0ab5e;border-color:#8a6132;box-shadow:0 0 0 3px rgba(224,171,94,.22),0 1px 1.5px rgba(40,32,16,.28)}
.tgm-pin.sel{box-shadow:0 0 0 4px rgba(201,121,63,.3),0 0 0 1.4px #b8663a,0 1px 2px rgba(40,32,16,.3);z-index:3}
.tgm-pin:hover{box-shadow:0 0 0 3px rgba(255,255,255,.55),0 0 0 1.4px #4e6a3a;z-index:4}
.tgm-pin-name{position:absolute;left:50%;bottom:190%;transform:translateX(-50%);white-space:nowrap;background:rgba(255,253,246,.98);border:1px solid #dcc9a4;border-radius:999px;padding:2px 8px;font-size:11px;color:#4f5f47;box-shadow:0 3px 10px rgba(70,50,25,.2);pointer-events:none;z-index:5}
.tgm-legend{position:absolute;left:10px;bottom:8px;display:flex;align-items:center;gap:5px;padding:4px 8px;border-radius:999px;background:rgba(255,253,246,.9);border:1px solid #ddd0b2;font-size:10px;color:#6b7a5f;box-shadow:0 2px 8px rgba(70,50,25,.12)}
.tgm-dot{width:7px;height:7px;border-radius:50%;background:#a6c885;border:1.1px solid #4e6a3a;display:inline-block;margin-left:4px}
.tgm-dot.deep{background:#d9843f;border-color:#8a4f33}
.tgm-dot.stamp{background:#6f9350;border-color:#3c5628}
.tgm-dot.locked{background:#cfcfbe;border-color:#a8a894;opacity:.7}
.tgm-compass{position:absolute;right:10px;top:8px;width:26px;height:26px;border:1px solid #b9a982;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:10px;color:#8a7a55;background:rgba(255,253,246,.92)}
.tgm-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;min-height:46px}
.tgm-info b{display:block;font-size:15px;color:#4f5f47}
.tgm-info small{display:block;font-size:11px;color:#8b9b84;margin-top:2px}
.tgm-actions{display:flex;gap:8px;flex-wrap:wrap}
/* ── 旅行面板 R9：可交互提示 + 纸面排版（只在 .spg-tg 内生效） ── */
/* 热区不可见：可见的是画在物件上的高亮（81f tgDrawGlow）。这里只放大命中范围。 */
.tg-hots .tg-hot{margin:0;padding:0;border:0;background:transparent;border-radius:0;display:block;pointer-events:none;cursor:inherit;transform:translate(-50%,-50%)}
.tg-hot:focus-visible{background:transparent;border:0;box-shadow:none;transform:none;outline:1px dashed rgba(255,244,208,.85);outline-offset:2px}
.tg-hot:focus-visible{outline:1px dashed rgba(255,244,208,.8);outline-offset:2px}
.tg-hot-tag{left:50%;right:auto;top:auto;bottom:100%;transform:translate(-50%,0);white-space:nowrap;background:rgba(255,253,246,.97);border:1px solid #dcc9a4;border-radius:999px;color:#5a6a4f;font-size:12px;padding:5px 12px;box-shadow:0 8px 22px rgba(70,50,25,.24);opacity:0;transition:opacity .16s ease,transform .16s ease;pointer-events:none}
.tg-hot.on .tg-hot-tag,.tg-hot:focus-visible .tg-hot-tag{opacity:1;transform:translate(-50%,-6px)}
.spg-tg{--tg-ink:#5f6f53;--tg-paper:#fffdf7;--tg-line:#e3d3b2;--tg-accent:#c9793f}
.tg-hud{flex:0 0 auto;display:flex;flex-direction:column;gap:6px;padding:10px 14px 12px;background:linear-gradient(180deg,#fdf8ec,#f6efdd);border-top:1px solid #e6d8bd}
.tg-line{display:flex;align-items:center;gap:10px;min-height:22px}
.tg-speech{flex:1 1 auto;min-width:0;font:12.5px/1.4 "Songti SC","SimSun",serif;color:var(--tg-ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tg-tools{display:flex;gap:6px;flex-wrap:wrap;flex:1 1 auto}
.tg-tool{border:1px solid #e0d2b3;background:var(--tg-paper);border-radius:999px;padding:5px 11px;font-size:11px;color:#6b7a5f;cursor:pointer;transition:transform .14s,background .14s,border-color .14s}
.tg-tool:hover{background:#f2f7e8;border-color:#bfd3a8;transform:translateY(-1px)}
.tg-tool:active{transform:translateY(0) scale(.97)}
.tg-count{flex:0 0 auto;font-size:11px;color:#8b9b7f;background:#f1f5e9;border:1px solid #dfe7d3;border-radius:999px;padding:3px 10px}
.tg-choice{gap:6px}.tg-choice-tag{font-size:11px;padding:5px 11px}







.tg-hot:hover .tg-hot-tag,.tg-hot:focus-visible .tg-hot-tag{opacity:1}

.tg-top{flex:0 0 34px;font-size:11px;letter-spacing:.06em;padding:0 14px}
.tg-seal{width:20px;height:20px;font-size:10px;border-radius:4px}
.tg-overlay{background:rgba(52,44,32,.44);backdrop-filter:blur(7px);padding:22px;animation:tg-fade-in .18s ease-out}
.tg-sheet{width:min(580px,100%);max-height:calc(100% - 6px);padding:20px 22px 22px;border-radius:20px;background:linear-gradient(180deg,#fffdf7,#fbf5e6);border:1px solid var(--tg-line);box-shadow:0 26px 64px rgba(60,44,24,.34),inset 0 0 0 1px rgba(255,255,255,.65);animation:tg-sheet-in .26s cubic-bezier(.2,.9,.3,1.08)}
@keyframes tg-sheet-in{0%{opacity:0;transform:translateY(16px) scale(.965)}100%{opacity:1;transform:none}}
@keyframes tg-fade-in{0%{opacity:0}100%{opacity:1}}
.tg-sheet-title{margin:2px 30px 14px 2px;align-items:flex-end}
.tg-sheet-title b{font:800 20px/1.2 "Songti SC","SimSun",serif;color:#4f5f47}
.tg-sheet-title small{font-size:11px;color:#a09a86}
.tg-close{width:30px;height:30px;font-size:17px;line-height:26px;right:10px;top:10px;border-color:#e6dcc6;background:#faf6ea}
.tg-close:hover{background:#f1ead9;color:#5f6f53}
.tg-sheet .tg-tag{font-size:11.5px;padding:7px 13px;border-radius:999px}
.tg-sheet .tg-tag.primary{padding:7px 15px}
.tg-sheet .tg-tag.wide{padding:11px}
.tg-sheet .tg-empty{font-size:12px;padding:22px}
.tg-sheet .tg-food{display:grid;grid-template-columns:repeat(auto-fill,minmax(76px,1fr));gap:8px}
.tg-sheet .tg-food-item{width:auto;height:64px;border-radius:10px}
.tg-sheet .tg-food-item span{font-size:22px}.tg-sheet .tg-food-item small{font-size:9px}
.tg-sheet .tg-bag-open{padding:18px 16px 16px}
.tg-sheet .tg-bag-slot{width:112px;height:82px;border-radius:12px}
.tg-sheet .tg-bag-slot span{font-size:26px}.tg-sheet .tg-bag-slot small{font-size:9px}
.tg-sheet .tg-world,.tg-sheet .tg-region{height:320px;border-radius:14px}
.tg-sheet .tg-blob b{font-size:11px}.tg-sheet .tg-blob small{font-size:9px}
.tg-sheet .tg-world-home{font-size:10px;padding:4px 10px}
.tg-sheet .tg-map-back{font-size:11px;top:26px}
.tg-sheet .tg-pin{width:17%;min-height:38px}.tg-sheet .tg-pin i{width:9px;height:9px}
.tg-sheet .tg-pin span{font-size:10px}
.tg-sheet .tg-map-route{font-size:11px;padding:8px 10px}
.tg-sheet .tg-map-via .tg-tag{padding:4px 9px;font-size:10px}
.tg-sheet .tg-pin-card{padding:10px 12px;border-radius:10px}
.tg-sheet .tg-pin-card b{font-size:13px}.tg-sheet .tg-pin-card small{font-size:10px}
.tg-sheet .tg-map-foot span{font-size:10px}
.tg-sheet .tg-compass{width:30px;height:30px;font-size:9px}
.tg-sheet .tg-scale{font-size:10px}
.tg-sheet .tg-letter{font-size:12.5px;line-height:1.65}
.tg-sheet .tg-letter-head b{font-size:18px}.tg-sheet .tg-letter-head small{font-size:11px}
.tg-sheet .tg-letter-note{font-size:11.5px;padding:10px 12px;border-left-width:3px}
.tg-sheet .tg-attr-row{gap:10px}.tg-sheet .tg-attr{padding:10px;border-radius:10px}
.tg-sheet .tg-attr b{font-size:12px}.tg-sheet .tg-attr span{font-size:10px}.tg-sheet .tg-attr em{width:13px;height:13px}
.tg-sheet .tg-seal-grid{grid-template-columns:repeat(20,1fr);gap:3px;padding:10px;border-radius:12px;background:#fdfaf1}
.tg-sheet .tg-seal-grid i{aspect-ratio:1;border:1px dashed #e6dcc6;border-radius:4px;background:#fbf7ec;position:relative}
.tg-sheet .tg-seal-grid i.on{border:1px solid #a9c48e;background:radial-gradient(circle at 50% 45%,#dceccb 0 46%,#cbe0b6 47% 100%)}
.tg-sheet .tg-seal-grid i.on:after{content:"";position:absolute;inset:28%;border:1.4px solid rgba(79,104,73,.55);border-radius:50%}
.tg-sheet .tg-mem{max-height:200px;padding-right:2px}.tg-sheet .tg-mem>div{padding:10px 2px;border-bottom:1px dashed #ece3cf}.tg-sheet .tg-mem b{font-size:12.5px}.tg-sheet .tg-mem span{font-size:11px}.tg-sheet .tg-mem small{font-size:10px}
.tg-sheet .tg-result .spg-v2-timeline{max-height:220px}
.tg-sheet .tg-postcard-art{height:96px}
.tg-sheet .tg-postcard b{font-size:14px}.tg-sheet .tg-postcard small{font-size:11px}
.tg-sheet .tg-result-photos .spg-v2-photo{flex:0 0 128px}.tg-sheet .tg-result-photos .spg-v2-photo-art{height:84px}
.tg-sheet .tg-album .spg-v2-photo-grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
.tg-sheet .tg-album .spg-v2-photo-art{height:104px}
.tg-sheet .tg-album .spg-v2-photo-meta b{font-size:11px}
.tg-sheet .tg-album .spg-v2-photo-meta small{font-size:9px}
.spg-v2-photo-mask{position:fixed;inset:0;z-index:2147483002;background:rgba(70,80,60,.38);backdrop-filter:blur(3px);display:flex;align-items:center;justify-content:center}
.spg-v2-photo-view{position:relative;width:300px;background:#fffdf7;border:1px solid #e0dcc9;border-radius:14px;padding:8px;box-shadow:0 18px 50px rgba(60,70,50,.28)}
.spg-v2-photo-close{position:absolute;right:7px;top:6px;z-index:2;border:1px solid #e1e3d4;background:#f8f7ef;color:#7c8a74;border-radius:50%;width:19px;height:19px;line-height:15px;padding:0;cursor:pointer}
.spg-v2-photo-view-art{position:relative;height:190px;overflow:hidden;border-radius:9px;background:#eef4e6;contain:layout}
.spg-v2-photo-view-art .spg-scene{position:absolute;top:0;left:0;width:100%;height:100%;right:auto;bottom:auto}
.spg-v2-photo-view-art .spg-scene svg{display:block;width:100%;height:100%}
.spg-v2-photo-view-info{padding:8px 4px 2px;display:flex;flex-direction:column;gap:2px}
.spg-v2-photo-view-info b{font:800 12px/1.3 "Songti SC","SimSun",serif;color:#56684f}
.spg-v2-photo-view-info small{font-size:7px;color:#a0ab97}
.spg-v2-photo-view-info p{margin:4px 0 0;font-size:8px;line-height:1.5;color:#7c8a74}
.spg-v2-route-line{display:flex;align-items:center;gap:5px;min-width:0}
.spg-v2-route-line>span{font-size:7px;color:#9aa792;white-space:nowrap}
.spg-v2-route-line .spg-v2-route{flex:1;min-width:0;border-style:solid;background:#f8f7ef}
.spg-v2-route-line .spg-v2-route-distance{display:none}
.spg-v2-routebox{background:#fffdf6;border:1px solid #e3e3d2;border-radius:10px;padding:7px}
.spg-v2-routebox-top{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:5px}
.spg-v2-routebox-top b{font-size:8px;color:#6d7e64}
.spg-v2-weather{font-size:7px;color:#8b9b84;background:#f1f5e9;border:1px solid #dfe7d3;border-radius:99px;padding:2px 6px}
.spg-v2-stamina{margin-top:6px;display:flex;align-items:center;gap:6px}
.spg-v2-stamina span{font-size:6px;color:#9aa792;white-space:nowrap}
.spg-v2-stamina i{flex:1;height:5px;border-radius:99px;background:#edf0e4;overflow:hidden}
.spg-v2-stamina i b{display:block;height:100%;border-radius:99px;background:linear-gradient(90deg,#b9cda8,#9fbb8e)}
.spg-v2-journal{background:#f5f7ea;border-left:2px solid #b9cda8;border-radius:0 7px 7px 0;padding:6px 7px;color:#74836b;font-size:8px;line-height:1.55;margin-top:6px}
.spg-v2-result-head{display:flex;align-items:baseline;justify-content:space-between;gap:6px;margin:1px 0 4px}
.spg-v2-result-head b{font:800 14px/1.2 "Songti SC","SimSun",serif;color:#56684f}
.spg-v2-result-head small{font-size:7px;color:#a0ab97}
.spg-v2-photo-strip{display:flex;gap:5px;overflow-x:auto;padding:3px 1px 4px;scrollbar-width:none}
.spg-v2-photo-strip::-webkit-scrollbar{display:none}
.spg-v2-photo-strip .spg-v2-photo{flex:0 0 112px}
.spg-v2-photo-strip .spg-v2-photo-art{height:62px}
.spg-v2-photo-strip .spg-v2-photo-meta b{font-size:7px}
.spg-v2-photo-strip .spg-v2-photo-meta small{font-size:6px}
.spg-v2-album-head{display:flex;align-items:baseline;justify-content:space-between;gap:6px;margin-bottom:5px}
.spg-v2-album-head b{font:800 13px/1.2 "Songti SC","SimSun",serif;color:#56684f}
.spg-v2-album-head small{font-size:7px;color:#a0ab97}
.spg-v2-album-note{font-size:7px;color:#9aa792;margin:0 0 5px;line-height:1.5}
.spg-v2-foot{flex:0 0 auto;display:flex;gap:6px;padding:8px 12px 10px;background:#faf9f1;border-top:1px solid #e4e6d7;box-shadow:0 -4px 10px rgba(110,120,90,.04)}
.spg-v2-foot .spg-tr-primary,.spg-v2-foot .spg-tr-second{flex:1;padding:9px 6px}
.spg-v2-foot .spg-tr-second{flex:0 0 96px}
.spg-v2-foot-note{flex:1;text-align:center;color:#9aa792;font-size:8px;padding:9px 0}
.spg-v2-ticket{position:relative;background:#fffdf6;border:1px dashed #d6ddc8;border-radius:8px;padding:7px 9px 6px;margin:1px 0}
.spg-v2-ticket:before,.spg-v2-ticket:after{content:"";position:absolute;top:50%;width:8px;height:14px;margin-top:-7px;border-radius:50%;background:#faf9f1}
.spg-v2-ticket:before{left:-5px;border-right:1px dashed #d6ddc8}
.spg-v2-ticket:after{right:-5px;border-left:1px dashed #d6ddc8}
.spg-v2-ticket-top{display:flex;justify-content:space-between;gap:6px;color:#a3ad9b;font-size:6px;letter-spacing:.16em}
.spg-v2-ticket-top small{color:#b0b8a6;font-size:6px;letter-spacing:.04em}
.spg-v2-ticket-route{display:flex;align-items:center;gap:2px;overflow-x:auto;padding:6px 0 5px;scrollbar-width:none}
.spg-v2-ticket-route::-webkit-scrollbar{display:none}
.spg-v2-ticket-stop{display:flex;align-items:center;gap:3px;flex:0 0 auto}
.spg-v2-ticket-stop i{width:5px;height:5px;border-radius:50%;background:#b9cda8;border:1px solid #fffdf6;box-shadow:0 0 0 1px #b9cda8}
.spg-v2-ticket-stop b{font-size:8px;color:#6d7e64;font-weight:700}
.spg-v2-ticket-stop.home b{color:#9aa792;font-weight:500}
.spg-v2-ticket-stop.dest b{color:#4f6849;background:#e7f1dd;border-radius:4px;padding:1px 4px}
.spg-v2-ticket-stop+.spg-v2-ticket-stop:before{content:"›";color:#b6c3ac;font-size:9px;margin-right:1px}
.spg-v2-ticket-foot{display:flex;justify-content:space-between;gap:6px;border-top:1px dashed #e5e4d3;padding-top:4px;color:#a3ad9b;font-size:6px}


`;


    /** 注入面板皮肤（页面只注入一次） */
    function ensurePanelCss() {
      try {
        if (document.getElementById('sharkpig-games-css')) return;
        const el = document.createElement('style');
        el.id = 'sharkpig-games-css';
        el.textContent = PANEL_CSS;
        document.head.appendChild(el);
      } catch {
        /* ignore */
      }
    }

    /* ── 第二生活手账（AwayPanel）皮肤：暖纸张 + 胶带 + 邮票 + 手写便条 ──
     * 由 30-css.js 的 let PANEL_CSS 追加；类名一律 sl- 前缀，避免影响旧面板。
     * 只做静态纸感与轻微过渡，不做常驻动画，保证面板打开/滚动不卡。 */
    PANEL_CSS += `
/* ================= 第二生活 · 手账（sl-） ================= */
.sl-root{position:relative;flex:1 1 auto;min-height:0;display:flex;flex-direction:column;overflow:hidden;
  background:linear-gradient(180deg,#fbf7ee 0%,#f7f1e3 54%,#f4ecda 100%);color:#43382d;
  font-family:"Microsoft YaHei UI","Segoe UI","PingFang SC",sans-serif;font-size:12px;line-height:1.5;
  -webkit-font-smoothing:antialiased}
.sl-root *{box-sizing:border-box}
.sl-root button{font-family:inherit}
.sl-root button:focus-visible{outline:2px solid rgba(201,130,76,.65);outline-offset:2px}
.sl-root ::-webkit-scrollbar{width:6px;height:6px}
.sl-root ::-webkit-scrollbar-thumb{background:#dccbb0;border-radius:99px}
.sl-root ::-webkit-scrollbar-track{background:transparent}

/* —— 顶部轻提示 + 页签 —— */
.sl-hint{flex:0 0 auto;display:flex;align-items:center;gap:7px;margin:8px 14px 0;padding:6px 12px 6px 9px;
  background:linear-gradient(180deg,rgba(255,252,244,.95),rgba(253,247,233,.9));border:1px dashed rgba(176,146,102,.5);
  border-radius:8px;color:#7c6749;font-size:11.5px;letter-spacing:.01em;
  box-shadow:0 1px 0 rgba(255,255,255,.7) inset}
.sl-hint-mark{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;
  border-radius:50%;background:#f0e2c8;border:1px solid #dcc7a2;color:#9a7443;font-size:11px;line-height:1;transform:rotate(-8deg)}
.sl-hint > span:last-child{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sl-tabs{flex:0 0 auto;display:flex;align-items:center;gap:6px;padding:8px 14px 7px;border-bottom:1px solid rgba(178,152,112,.28)}
.sl-tab{display:inline-flex;align-items:center;gap:5px;height:28px;padding:0 12px;border-radius:99px;cursor:pointer;
  border:1px solid transparent;background:transparent;color:#8a7a65;font-size:12px;font-weight:600;letter-spacing:.02em;
  transition:background .15s ease,color .15s ease,border-color .15s ease}
.sl-tab:hover{background:rgba(255,252,243,.8);color:#5f5040}
.sl-tab.sl-on{background:linear-gradient(180deg,#fffdf7,#f7ecd7);border-color:#d9c29b;color:#5b4630;
  box-shadow:0 2px 6px rgba(120,90,50,.12),0 1px 0 rgba(255,255,255,.8) inset}
.sl-tab-ico{font-size:13px;line-height:1;filter:saturate(.85)}
.sl-body{flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;padding:11px 14px 14px;position:relative;
  scrollbar-width:thin;scrollbar-color:#d9c7a8 transparent}
.sl-body-scene{padding:0;display:flex;flex-direction:column}
.sl-subpage .sl-body{background:linear-gradient(180deg,#fbf7ee 0%,#f6f0e2 60%,#f3ebda 100%)}

/* —— 场景通用 —— */
.sl-scene{position:relative;flex:1 0 auto;min-height:100%;display:flex;flex-direction:column;overflow:hidden;
  background:radial-gradient(120% 90% at 50% 0%,#f6ecd8 0%,#eedfc3 55%,#e8d7b8 100%)}
.sl-scene-img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:0;pointer-events:none;user-select:none}
.sl-scene-veil{position:absolute;inset:0;z-index:1;pointer-events:none;
  background:linear-gradient(180deg,rgba(255,250,238,.16) 0%,rgba(255,250,238,0) 26%,rgba(252,246,233,.34) 55%,rgba(250,243,229,.9) 86%,rgba(249,241,226,.98) 100%)}
.sl-scene-home{background:radial-gradient(120% 90% at 50% 0%,#f7eedb 0%,#f1e3c9 55%,#ead9ba 100%)}
.sl-scene-home .sl-scene-veil{background:linear-gradient(180deg,rgba(255,250,238,.14) 0%,rgba(255,250,238,0) 24%,rgba(252,246,233,.36) 54%,rgba(250,243,229,.9) 84%,rgba(249,241,226,.98) 100%)}
.sl-scene-away .sl-scene-veil{background:linear-gradient(180deg,rgba(244,247,240,.2) 0%,rgba(244,247,240,0) 26%,rgba(248,245,234,.38) 55%,rgba(249,243,230,.9) 86%,rgba(247,240,226,.98) 100%)}
.sl-scene-return .sl-scene-veil{background:linear-gradient(180deg,rgba(255,248,234,.18) 0%,rgba(255,248,234,0) 26%,rgba(252,243,228,.42) 55%,rgba(250,241,226,.92) 86%,rgba(248,238,222,.98) 100%)}
.sl-scene-inner{position:relative;z-index:2;flex:1 1 auto;display:flex;flex-direction:column;gap:10px;padding:13px 18px 14px;min-height:0}
.sl-scene-head{flex:0 0 auto;display:flex;align-items:flex-start;justify-content:space-between;gap:10px}
.sl-scene-mid{flex:1 1 auto;display:flex;flex-direction:column;justify-content:flex-start;gap:10px;min-height:0}
/* 内容比可视区矮时用 auto margin 垂直居中；内容更高时 auto margin 归零，从顶部顺排、由 .sl-body 滚动 */
.sl-scene-mid > *{margin-top:auto;margin-bottom:auto}
.sl-scene-foot{flex:0 0 auto;display:flex;flex-direction:column;gap:8px}
.sl-titlecard{align-self:flex-start;max-width:min(76%,450px);padding:9px 15px 10px;border-radius:5px 14px 14px 14px;
  background:linear-gradient(180deg,rgba(255,253,247,.96),rgba(253,248,237,.9));border:1px solid rgba(170,140,96,.32);
  box-shadow:0 7px 20px rgba(92,66,32,.16),0 1px 0 rgba(255,255,255,.8) inset;transform:rotate(-.35deg)}
.sl-kicker{font-size:10px;font-weight:700;letter-spacing:.22em;color:#a58a63;text-transform:uppercase}
.sl-title{margin:1px 0 0;font-family:"Songti SC","STSong","SimSun",serif;font-size:24px;line-height:1.22;font-weight:800;
  color:#3f3428;letter-spacing:.04em}
.sl-sub{margin:3px 0 0;font-size:11.5px;line-height:1.6;color:#75634c}
.sl-daytag{display:inline-flex;align-items:center;margin-top:6px;padding:2px 9px;border-radius:99px;
  background:rgba(238,226,204,.9);border:1px solid rgba(176,146,102,.42);color:#806846;font-size:10.5px;font-weight:700;letter-spacing:.04em}
.sl-seal{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:40px;height:40px;margin-top:2px;
  border-radius:50%;border:2px solid rgba(196,122,68,.72);color:#b46f3e;background:rgba(255,250,240,.74);
  font-family:"Songti SC","STSong","SimSun",serif;font-size:17px;font-weight:800;transform:rotate(9deg);
  box-shadow:0 2px 6px rgba(120,80,40,.14);opacity:.9;user-select:none}
.sl-seal-home{border-color:rgba(196,122,68,.72);color:#b46f3e}
.sl-seal-away{border-color:rgba(112,134,150,.68);color:#5f7b8c;transform:rotate(-7deg)}
.sl-seal-return{border-color:rgba(196,122,68,.76);color:#b46f3e;transform:rotate(10deg)}

/* —— 胶带 / 便条 / 手写 —— */
.sl-tape{position:absolute;display:block;width:58px;height:16px;background:linear-gradient(180deg,rgba(236,222,190,.92),rgba(224,205,166,.88));
  border-left:1px dashed rgba(150,120,78,.35);border-right:1px dashed rgba(150,120,78,.35);
  box-shadow:0 1px 2px rgba(90,65,30,.14);opacity:.92;pointer-events:none;z-index:3;transform:rotate(-2deg)}
.sl-tape-top{left:50%;top:-8px;margin-left:-29px;transform:rotate(-2.5deg)}
.sl-tape-mini{left:50%;top:-7px;width:40px;height:12px;margin-left:-20px;transform:rotate(-3deg)}
.sl-note{position:relative;align-self:flex-end;max-width:min(64%,360px);padding:9px 13px 10px;border-radius:3px;
  background:linear-gradient(180deg,#fff7df,#f8eccd);border:1px solid #e3cf9f;box-shadow:0 6px 14px rgba(100,72,32,.16);transform:rotate(-1.2deg)}
.sl-note b{display:block;font-size:10px;letter-spacing:.14em;color:#a1814f;font-weight:700}
.sl-note p{margin:3px 0 0;font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC","SimSun",serif;font-size:13.5px;line-height:1.55;color:#5d4a31}
.sl-note:before{content:"";position:absolute;left:50%;top:-8px;width:34px;height:14px;margin-left:-17px;transform:rotate(-3deg);
  background:rgba(236,224,196,.9);border-left:1px dashed rgba(150,120,78,.3);border-right:1px dashed rgba(150,120,78,.3)}

/* —— 在家：门口小篮子 —— */
.sl-door{position:relative;padding:11px 13px 12px;border-radius:14px;border:1px solid rgba(170,140,96,.34);
  background:linear-gradient(180deg,rgba(255,253,247,.97),rgba(252,246,233,.95));
  box-shadow:0 10px 26px rgba(92,66,32,.16),0 1px 0 rgba(255,255,255,.8) inset}
.sl-door.sl-door-full{border-color:rgba(205,168,116,.62);box-shadow:0 10px 26px rgba(92,66,32,.2),0 1px 0 rgba(255,255,255,.8) inset}
.sl-door-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin-bottom:7px}
.sl-door-title{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}
.sl-door-title b{font-family:"Songti SC","STSong","SimSun",serif;font-size:15px;color:#4a3b2a;letter-spacing:.03em}
.sl-door-title small{font-size:10.5px;color:#9a8668}
.sl-door-badge{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;min-width:24px;height:22px;padding:0 8px;
  border-radius:99px;background:#f4e3c8;border:1px solid #dcc29a;color:#8a6638;font-size:10.5px;font-weight:700;transform:rotate(3deg)}
.sl-slots{display:flex;gap:8px}
.sl-slot{position:relative;flex:1 1 0;min-width:0;min-height:58px;display:flex;align-items:center;gap:8px;padding:7px 9px;
  border-radius:11px;text-align:left;font-family:inherit}
.sl-slot.sl-slot-empty{border:1.5px dashed #d5c3a3;background:rgba(255,253,247,.55);color:#b3a184;justify-content:center;flex-direction:column;gap:1px;min-height:58px}
.sl-slot.sl-slot-filled{cursor:pointer;border:1px solid #d9c29b;background:linear-gradient(180deg,#fffdf7,#f9f0dd);
  box-shadow:0 3px 8px rgba(120,90,50,.1),0 1px 0 rgba(255,255,255,.8) inset;color:#4d3d2b;transition:transform .12s ease,box-shadow .12s ease}
.sl-slot.sl-slot-filled:hover{transform:translateY(-1px);box-shadow:0 5px 12px rgba(120,90,50,.16),0 1px 0 rgba(255,255,255,.8) inset}
.sl-slot.sl-slot-filled:active{transform:translateY(0)}
.sl-slot.sl-slot-busy{opacity:.6;cursor:progress}
.sl-slot-plus{font-size:16px;line-height:1;color:#c3b08e}
.sl-slot-empty-text{font-size:11px;color:#a79577;letter-spacing:.08em}
.sl-slot-pic{flex:0 0 auto;width:36px;height:36px;border-radius:8px;object-fit:cover;display:block;background:#f3e9d4}
.sl-slot-emoji{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:36px;height:36px;border-radius:8px;
  background:#f6ecd9;font-size:20px;line-height:1}
.sl-slot-info{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:1px}
.sl-slot-name{font-size:12px;font-weight:700;color:#4a3b2a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sl-slot-from{font-size:9.5px;color:#a08a68;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sl-slot-x{flex:0 0 auto;width:18px;height:18px;display:inline-flex;align-items:center;justify-content:center;border-radius:50%;
  background:#f3e7d3;color:#a58c67;font-size:12px;line-height:1}
.sl-door-tip{margin:7px 1px 2px;font-size:10.5px;color:#9a8668;line-height:1.5}
.sl-offer-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin:6px 1px 5px;padding-top:7px;border-top:1px dashed rgba(176,146,102,.38)}
.sl-offer-head b{font-size:11px;color:#77624a;font-weight:700;letter-spacing:.04em}
.sl-offer-head small{font-size:9.5px;color:#ab987b}
.sl-offers{display:flex;flex-wrap:wrap;gap:6px;max-height:128px;overflow-y:auto;padding:2px 2px 3px;scrollbar-width:thin}
.sl-offer{flex:0 0 auto;display:inline-flex;align-items:center;gap:6px;height:36px;padding:3px 9px 3px 4px;border-radius:99px;
  border:1px solid #e2d2b5;background:#fffdf8;color:#5b4832;cursor:pointer;text-align:left;transition:background .12s ease,border-color .12s ease,transform .12s ease}
.sl-offer:hover{background:#fff8ea;border-color:#d6bd92;transform:translateY(-1px)}
.sl-offer:active{transform:translateY(0)}
.sl-offer.sl-offer-in{background:#f6edda;border-color:#d3b98d;box-shadow:0 1px 0 rgba(255,255,255,.7) inset}
.sl-offer.sl-offer-full{opacity:.62;cursor:not-allowed}
.sl-offer.sl-offer-full:hover{transform:none;background:#fffdf8;border-color:#e2d2b5}
.sl-offer.sl-offer-busy{opacity:.55;cursor:progress}
.sl-offer-pic{width:26px;height:26px;border-radius:50%;object-fit:cover;display:block;background:#f5ebd8;flex:0 0 auto}
.sl-offer-emoji{display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:50%;background:#f7eedc;font-size:15px;line-height:1;flex:0 0 auto}
.sl-offer-info{display:flex;flex-direction:column;gap:0;min-width:0}
.sl-offer-name{font-size:11.5px;font-weight:700;line-height:1.25;white-space:nowrap;max-width:96px;overflow:hidden;text-overflow:ellipsis}
.sl-offer-from{font-size:9px;color:#a08a68;line-height:1.2;white-space:nowrap}
.sl-offer-mark{font-size:9.5px;color:#a08863;white-space:nowrap;margin-left:1px}
.sl-offer.sl-offer-in .sl-offer-mark{color:#7c8c5b;font-weight:700}
.sl-home-links{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;padding:0 2px 2px}
.sl-link{display:inline-flex;align-items:center;height:26px;padding:0 11px;border-radius:99px;border:1px solid rgba(170,140,96,.36);
  background:rgba(255,252,245,.86);color:#7a6448;font-size:10.5px;font-weight:600;cursor:pointer;letter-spacing:.02em;
  transition:background .12s ease,border-color .12s ease}
.sl-link:hover{background:#fffdf8;border-color:#d3b98d;color:#5b4832}
.sl-see-all{display:flex;justify-content:center;margin-top:8px}

/* —— 不在家：空家 + 信封 —— */
.sl-env-wrap{display:flex;flex-direction:column;align-items:center;gap:8px;padding:4px 0}
.sl-envelope{position:relative;display:block;width:min(370px,100%);padding:36px 22px 18px;border:1px solid #d9c5a0;border-radius:7px;
  background:linear-gradient(165deg,#fffaf0 0%,#fbf1dc 58%,#f6ead2 100%);color:#4c3a27;text-align:left;cursor:pointer;
  box-shadow:0 12px 28px rgba(94,68,32,.2),0 1px 0 rgba(255,255,255,.8) inset;transform:rotate(-.7deg);font-family:inherit;
  transition:transform .16s ease,box-shadow .16s ease}
.sl-envelope:hover{transform:rotate(-.7deg) translateY(-2px);box-shadow:0 16px 32px rgba(94,68,32,.24),0 1px 0 rgba(255,255,255,.8) inset}
.sl-envelope:active{transform:rotate(-.7deg) translateY(0)}
.sl-env-flap{position:absolute;left:0;right:0;top:0;height:58px;border-radius:7px 7px 0 0;
  background:linear-gradient(180deg,rgba(226,206,168,.9),rgba(238,222,190,.72));
  clip-path:polygon(0 0,100% 0,50% 100%);border-bottom:1px solid rgba(170,140,96,.28);pointer-events:none}
.sl-env-flap:after{content:"";position:absolute;left:50%;top:46px;width:9px;height:9px;margin-left:-5px;border-radius:50%;
  background:#c98a55;box-shadow:0 1px 2px rgba(90,60,25,.35)}
.sl-env-stamp{position:absolute;right:15px;top:13px;width:42px;height:50px;display:flex;align-items:center;justify-content:center;
  background:linear-gradient(160deg,#f3d6bd,#eabf9c);border:1px solid #d9a982;color:#8c4f32;
  font-family:"Songti SC","STSong","SimSun",serif;font-size:19px;font-weight:800;transform:rotate(4deg);
  box-shadow:0 2px 0 rgba(150,100,60,.18);z-index:2}
.sl-env-stamp:before{content:"";position:absolute;inset:3px;border:1px dashed rgba(140,79,50,.55);pointer-events:none}
.sl-env-postmark{position:absolute;right:66px;top:20px;width:40px;height:40px;border-radius:50%;border:1.5px solid rgba(122,100,74,.5);
  display:flex;align-items:center;justify-content:center;color:rgba(112,90,64,.72);font-size:8px;letter-spacing:.06em;
  transform:rotate(-12deg);z-index:2;font-family:"Songti SC","STSong","SimSun",serif}
.sl-env-postmark:before{content:"";position:absolute;inset:3px;border-radius:50%;border:1px dashed rgba(122,100,74,.42)}
.sl-env-city{display:block;font-size:11px;font-weight:700;letter-spacing:.12em;color:#a07f54;margin-bottom:3px}
.sl-env-title{display:block;font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC","SimSun",serif;font-size:19px;font-weight:700;
  color:#4b3826;line-height:1.35;letter-spacing:.03em;margin-bottom:7px}
.sl-env-hint{display:inline-flex;align-items:center;gap:3px;font-size:11px;color:#9a7c54;border-bottom:1px dashed rgba(154,124,84,.55);padding-bottom:1px}
.sl-quiet{margin:8px 1px 0;padding:9px 10px;border:1px dashed rgba(176,146,102,.45);border-radius:9px;
  background:rgba(255,253,247,.6);font-size:10.5px;line-height:1.6;color:#9a8668;text-align:center}
.sl-quiet-card{position:relative;align-self:center;width:min(360px,100%);display:flex;flex-direction:column;align-items:center;gap:4px;
  padding:20px 22px 18px;border-radius:13px;border:1px dashed rgba(170,140,96,.5);
  background:linear-gradient(180deg,rgba(255,253,247,.92),rgba(250,245,233,.88));box-shadow:0 8px 20px rgba(92,66,32,.1);text-align:center}
.sl-env-ghost{font-size:30px;line-height:1;opacity:.55;transform:rotate(-5deg);filter:grayscale(.3)}
.sl-quiet-card b{font-family:"Songti SC","STSong","SimSun",serif;font-size:14.5px;color:#5a4832;letter-spacing:.03em}
.sl-quiet-card p{margin:0;font-size:11px;line-height:1.65;color:#9a8668}
.sl-away-left{display:flex;align-items:center;flex-wrap:wrap;gap:5px;justify-content:center;padding:2px 0 1px;font-size:10.5px;color:#8a765b}
.sl-away-chip{display:inline-flex;align-items:center;gap:3px;height:23px;padding:0 8px;border-radius:99px;
  background:rgba(255,252,245,.9);border:1px solid rgba(170,140,96,.36);color:#6f5b42;font-size:10.5px}

/* —— 明信片弹层 —— */
.sl-veil{position:absolute;inset:0;z-index:40;display:flex;align-items:center;justify-content:center;padding:16px;
  background:rgba(58,43,26,.44);animation:sl-fade-in .16s ease-out both}
@keyframes sl-fade-in{from{opacity:0}to{opacity:1}}
.sl-postcard{position:relative;width:min(520px,100%);max-height:100%;overflow-y:auto;display:flex;flex-direction:column;
  background:linear-gradient(180deg,#fffdf7 0%,#fbf5e7 100%);border:1px solid #d9c6a2;border-radius:5px 5px 12px 12px;
  box-shadow:0 20px 46px rgba(45,32,16,.34),0 1px 0 rgba(255,255,255,.8) inset;padding:11px 12px 13px;
  animation:sl-rise .2s cubic-bezier(.2,.9,.3,1.1) both}
@keyframes sl-rise{from{opacity:0;transform:translateY(8px) rotate(-.8deg)}to{opacity:1;transform:translateY(0) rotate(-.5deg)}}
.sl-postcard .sl-tape-top{top:6px}
.sl-veil-close{position:absolute;right:9px;top:9px;z-index:4;width:24px;height:24px;border-radius:50%;border:1px solid #dcc9a6;
  background:#fffdf7;color:#8a7454;font-size:14px;line-height:1;cursor:pointer;display:inline-flex;align-items:center;justify-content:center}
.sl-veil-close:hover{background:#f7eedb;color:#5b4832}
.sl-postcard-photo{position:relative;border-radius:4px;overflow:hidden;background:#efe3c9;border:1px solid #e2d2b2;box-shadow:0 6px 16px rgba(90,65,30,.16);aspect-ratio:16/9}
.sl-postcard-img{width:100%;height:100%;object-fit:cover;display:block}
.sl-postcard-noimg{width:100%;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;
  background:radial-gradient(80% 80% at 40% 30%,#f6ead2,#e9d7b6);color:#8f7857}
.sl-postcard-noimg span{font-size:28px;line-height:1;opacity:.7}
.sl-postcard-noimg b{font-family:"Songti SC","STSong","SimSun",serif;font-size:14px;letter-spacing:.08em}
.sl-postcard-stamp{position:absolute;right:10px;bottom:10px;padding:2px 8px;border-radius:3px;background:rgba(255,250,240,.88);
  border:1px solid rgba(180,140,90,.5);color:#9a7443;font-size:9.5px;letter-spacing:.14em;transform:rotate(-4deg);backdrop-filter:blur(1px)}
.sl-postcard-body{padding:11px 8px 2px}
.sl-postcard-kicker{font-size:9.5px;font-weight:700;letter-spacing:.2em;color:#a58a63;text-transform:uppercase}
.sl-postcard-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin-top:2px}
.sl-postcard-city{font-family:"Songti SC","STSong","SimSun",serif;font-size:19px;font-weight:800;color:#43362a;letter-spacing:.04em}
.sl-postcard-head small{font-size:10px;color:#a89474}
.sl-postcard-text{margin:8px 0 0;font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC","SimSun",serif;font-size:14px;line-height:1.8;color:#574634}
.sl-postcard-cap{margin:7px 0 0;font-size:10.5px;color:#9a8668;border-top:1px dashed rgba(176,146,102,.4);padding-top:6px}
.sl-postcard-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:11px}
.sl-postcard-sign{font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC","SimSun",serif;font-size:12px;color:#8f7a5c}

/* —— 归来：包裹 + 拆开后的手账页 —— */
.sl-parcel{display:flex;align-items:center;gap:20px;flex-wrap:wrap;padding:16px 18px;border-radius:14px;
  border:1px solid rgba(170,140,96,.36);background:linear-gradient(180deg,rgba(255,253,247,.96),rgba(252,245,232,.94));
  box-shadow:0 12px 30px rgba(92,66,32,.18),0 1px 0 rgba(255,255,255,.8) inset}
.sl-parcel-box{position:relative;flex:0 0 142px;height:108px;margin:10px 8px 10px 4px;border-radius:9px;border:1px solid #a98158;
  background:linear-gradient(160deg,#dcbd90 0%,#caa476 56%,#b98f62 100%);
  box-shadow:inset 0 1px 0 rgba(255,240,210,.6),inset 0 -8px 14px rgba(90,58,28,.16),0 7px 16px rgba(80,55,30,.2);transform:rotate(-1.6deg)}
.sl-parcel-box:before{content:"";position:absolute;left:0;right:0;top:50%;height:8px;margin-top:-4px;
  background:repeating-linear-gradient(90deg,#8b5a3a 0 8px,#a06b45 8px 12px);opacity:.86;box-shadow:0 1px 0 rgba(255,230,200,.25)}
.sl-parcel-box:after{content:"";position:absolute;top:0;bottom:0;left:50%;width:8px;margin-left:-4px;
  background:repeating-linear-gradient(180deg,#8b5a3a 0 8px,#a06b45 8px 12px);opacity:.86;box-shadow:0 1px 0 rgba(255,230,200,.25)}
.sl-parcel-box-mark{position:absolute;left:50%;top:50%;width:30px;height:30px;margin:-15px 0 0 -15px;border-radius:50%;
  background:radial-gradient(circle at 35% 30%,#f0d6ae,#d9b07d);border:1px solid rgba(122,80,44,.55);z-index:2;
  display:flex;align-items:center;justify-content:center;font-size:14px;box-shadow:0 2px 4px rgba(70,45,20,.24)}
.sl-parcel-tag{position:absolute;right:-13px;bottom:-9px;z-index:3;padding:3px 9px;border-radius:2px;background:#fffaf0;
  border:1px solid #d9c39d;color:#806846;font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC","SimSun",serif;font-size:11px;
  letter-spacing:.08em;transform:rotate(5deg);box-shadow:0 2px 5px rgba(90,65,30,.18)}
.sl-parcel-tag:before{content:"";position:absolute;left:6px;top:-1px;width:1px;height:5px;background:#b99a6d;transform:translateY(-5px) rotate(12deg)}
.sl-parcel-info{flex:1 1 240px;min-width:0}
.sl-parcel-kicker{font-size:9.5px;font-weight:700;letter-spacing:.2em;color:#a58a63}
.sl-parcel-city{margin-top:2px;font-family:"Songti SC","STSong","SimSun",serif;font-size:18px;font-weight:800;color:#43362a;letter-spacing:.03em;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sl-parcel-text{margin:6px 0 10px;font-size:11.5px;line-height:1.7;color:#7c6a52}
.sl-parcel-actions{display:flex;align-items:center;gap:9px;flex-wrap:wrap}
.sl-parcel-more{display:block;margin-top:8px;font-size:10px;color:#a08a68}

/* —— 按钮 —— */
.sl-btn{display:inline-flex;align-items:center;justify-content:center;gap:4px;height:32px;padding:0 16px;border-radius:99px;
  font-size:12px;font-weight:700;letter-spacing:.03em;cursor:pointer;white-space:nowrap;
  transition:transform .12s ease,box-shadow .12s ease,background .12s ease,border-color .12s ease}
.sl-btn:active{transform:translateY(1px)}
.sl-btn:disabled{opacity:.55;cursor:progress;transform:none}
.sl-btn-main{color:#fff9ef;border:1px solid #bf7a45;background:linear-gradient(180deg,#e3a36b 0%,#d58d54 60%,#c97f47 100%);
  box-shadow:0 4px 10px rgba(160,100,50,.26),0 1px 0 rgba(255,255,255,.34) inset;text-shadow:0 1px 0 rgba(120,70,30,.28)}
.sl-btn-main:hover{background:linear-gradient(180deg,#e8ad77 0%,#da9560 60%,#cd854e 100%);box-shadow:0 6px 13px rgba(160,100,50,.3),0 1px 0 rgba(255,255,255,.34) inset}
.sl-btn-unpack{height:36px;padding:0 22px;font-size:13px;letter-spacing:.08em;animation:sl-nudge 2.8s ease-in-out infinite}
@keyframes sl-nudge{0%,88%,100%{transform:translateY(0)}92%{transform:translateY(-2px)}96%{transform:translateY(0)}}
.sl-btn-soft{height:29px;padding:0 12px;border:1px solid #d9c5a2;background:linear-gradient(180deg,#fffdf7,#f9f1e0);color:#6f5a3f;
  font-weight:600;font-size:11px;box-shadow:0 2px 5px rgba(110,80,40,.08),0 1px 0 rgba(255,255,255,.8) inset}
.sl-btn-soft:hover{background:linear-gradient(180deg,#fffefb,#fbf5e8);border-color:#cfb68c;color:#54422d}
.sl-btn-soft.sl-on{background:linear-gradient(180deg,#f6ecd8,#efe1c7);border-color:#cdb48a;color:#7a5f3c}
.sl-back{display:inline-flex;align-items:center;height:26px;padding:0 10px;border-radius:99px;border:1px solid rgba(170,140,96,.36);
  background:rgba(255,252,245,.88);color:#7a6448;font-size:10.5px;font-weight:600;cursor:pointer}
.sl-back:hover{background:#fffdf8;border-color:#d3b98d;color:#5b4832}

/* —— 拆开后的故事 —— */
.sl-story{display:flex;flex-direction:column;gap:10px;padding:14px 15px 13px;border-radius:14px;
  border:1px solid rgba(170,140,96,.36);background:linear-gradient(180deg,rgba(255,253,247,.97),rgba(252,246,234,.95));
  box-shadow:0 12px 30px rgba(92,66,32,.17),0 1px 0 rgba(255,255,255,.8) inset}
.sl-story-top{display:flex;align-items:flex-start;gap:16px;flex-wrap:wrap}
.sl-photo-wrap{position:relative;flex:0 0 250px;max-width:100%;padding-top:5px}
.sl-photo{position:relative;background:#fffdf8;padding:7px 7px 8px;border:1px solid #e5d8bd;border-radius:2px;
  box-shadow:0 9px 20px rgba(80,58,28,.2),0 1px 0 rgba(255,255,255,.8) inset;transform-origin:50% 40%}
.sl-photo-img{width:100%;height:172px;object-fit:cover;display:block;border-radius:1px;background:#eee2c9}
.sl-photo-fallback{width:100%;height:172px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;
  background:radial-gradient(80% 80% at 40% 30%,#f4e8d0,#e6d3b0);color:#8f7857;border-radius:1px}
.sl-photo-fallback span{font-size:28px;line-height:1;opacity:.7}
.sl-photo-fallback b{font-family:"Songti SC","STSong","SimSun",serif;font-size:13px;letter-spacing:.1em}
.sl-photo-cap{display:flex;align-items:baseline;justify-content:space-between;gap:8px;padding:7px 3px 0}
.sl-photo-cap span{font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC","SimSun",serif;font-size:11.5px;color:#7d6a50;min-width:0;
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sl-photo-cap em{flex:0 0 auto;font-style:normal;font-size:9.5px;color:#a89474;letter-spacing:.04em}
.sl-story-main{flex:1 1 260px;min-width:0;display:flex;flex-direction:column;gap:6px}
.sl-story-title{margin:0;font-family:"Songti SC","STSong","SimSun",serif;font-size:21px;line-height:1.3;font-weight:800;color:#3f3428;letter-spacing:.03em}
.sl-lines{display:flex;flex-direction:column;gap:2px;margin-top:1px}
.sl-line{margin:0;font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC","SimSun",serif;font-size:13.5px;line-height:1.7;color:#574634}
.sl-line:before{content:"·";margin-right:5px;color:#c98a55;font-weight:700}
.sl-story-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:8px;margin-top:1px}
.sl-card{position:relative;padding:8px 10px 9px;border-radius:10px;border:1px solid #e6d8be;
  background:linear-gradient(180deg,#fffdf8,#fbf4e6);box-shadow:0 3px 8px rgba(100,72,32,.08)}
.sl-card-friend{background:linear-gradient(180deg,#fffdf8,#fbf5e9)}
.sl-card-guest{background:linear-gradient(180deg,#fffdf8,#fbf4ee)}
.sl-card-change{background:linear-gradient(180deg,#fffdf7,#faf4e4)}
.sl-card-promise{background:linear-gradient(180deg,#fffdf7,#faf5ea)}
.sl-card-kicker{font-size:9px;font-weight:700;letter-spacing:.16em;color:#a58a63;margin-bottom:4px}
.sl-card-row{display:flex;align-items:center;gap:8px;min-width:0}
.sl-avatar{flex:0 0 auto;width:38px;height:38px;border-radius:9px;object-fit:cover;display:block;background:#f3e8d3;
  border:1px solid #e2d2b5;box-shadow:0 2px 5px rgba(100,72,32,.12)}
.sl-avatar-fallback{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:38px;height:38px;border-radius:9px;
  background:#f5ebd8;border:1px solid #e2d2b5;font-size:21px;line-height:1}
.sl-card-body{min-width:0;display:flex;flex-direction:column;gap:1px}
.sl-card-name{font-size:12px;font-weight:700;color:#4a3b2a;display:flex;align-items:center;gap:5px;flex-wrap:wrap;min-width:0}
.sl-card-sub{font-size:9.5px;color:#9a8668;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sl-card-note{margin:6px 0 0;font-size:10.5px;line-height:1.6;color:#7c6a52}
.sl-card-text{margin:3px 0 0;font-size:11.5px;line-height:1.65;color:#5d4a33}
.sl-card-quote{margin:6px 0 0;font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC","SimSun",serif;font-size:12px;line-height:1.65;color:#6d5942}
.sl-card-keep .sl-keep-pic{flex:0 0 auto;width:38px;height:38px;border-radius:9px;object-fit:cover;display:block;background:#f3e8d3;border:1px solid #e2d2b5}
.sl-keep-emoji{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:38px;height:38px;border-radius:9px;
  background:#f5ebd8;border:1px solid #e2d2b5;font-size:20px;line-height:1}
.sl-badge{display:inline-flex;align-items:center;height:16px;padding:0 6px;border-radius:99px;background:#f3e2c4;border:1px solid #dcc096;
  color:#8a6638;font-style:normal;font-size:9px;font-weight:700;letter-spacing:.04em}
.sl-badge-soft{background:#f5efe1;border-color:#e3d6bd;color:#937d5c;font-weight:600}
.sl-story-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding-top:8px;border-top:1px dashed rgba(176,146,102,.4)}
.sl-story-more{font-size:10.5px;color:#a08a68}
.sl-story-actions{display:flex;align-items:center;gap:8px;margin-left:auto;flex-wrap:wrap}

/* —— 记忆相册 —— */
.sl-page{display:flex;flex-direction:column;gap:10px;padding-bottom:2px}
.sl-album-page .sl-story{margin-top:1px}
.sl-page-head{display:flex;flex-direction:column;gap:2px;padding:1px 2px 0}
.sl-page-head h3{margin:0;font-family:"Songti SC","STSong","SimSun",serif;font-size:19px;font-weight:800;color:#3f3428;letter-spacing:.05em}
.sl-page-head p{margin:0;font-size:11px;line-height:1.6;color:#94805f}
.sl-page-head-row{flex-direction:row;align-items:center;gap:10px;flex-wrap:wrap}
.sl-page-titles{display:flex;flex-direction:column;gap:2px;min-width:0}
.sl-album{display:grid;grid-template-columns:repeat(auto-fill,minmax(178px,1fr));gap:11px;padding:4px 2px 2px}
.sl-album-card{position:relative;display:flex;flex-direction:column;gap:0;padding:8px 8px 9px;border-radius:4px 4px 9px 9px;
  border:1px solid #e3d4b8;background:linear-gradient(180deg,#fffdf8 0%,#fbf5e8 100%);text-align:left;cursor:pointer;font-family:inherit;
  box-shadow:0 6px 14px rgba(92,66,32,.13),0 1px 0 rgba(255,255,255,.8) inset;transition:transform .15s ease,box-shadow .15s ease;transform:rotate(-.5deg)}
.sl-album-card:nth-child(even){transform:rotate(.6deg)}
.sl-album-card:hover{transform:translateY(-2px) rotate(0);box-shadow:0 10px 20px rgba(92,66,32,.2),0 1px 0 rgba(255,255,255,.8) inset}
.sl-album-card.sl-album-unseen{border-color:#d8b98a}
.sl-album-photo{position:relative;display:block;width:100%;aspect-ratio:4/3;border-radius:2px;overflow:hidden;background:#eee2c9;
  border:1px solid #e8dcc4;box-shadow:inset 0 0 0 3px rgba(255,253,247,.7)}
.sl-album-img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}
.sl-album-fallback{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:28px;opacity:.55}
.sl-album-new{position:absolute;left:6px;top:6px;z-index:2;padding:2px 7px;border-radius:99px;background:rgba(255,250,240,.94);
  border:1px solid #d9b98c;color:#9a6a3c;font-size:9px;font-weight:700;letter-spacing:.05em;box-shadow:0 2px 5px rgba(90,60,30,.14)}
.sl-album-info{display:flex;flex-direction:column;gap:1px;padding:7px 2px 0;min-width:0}
.sl-album-title{font-family:"Songti SC","STSong","SimSun",serif;font-size:13px;font-weight:800;color:#4a3b2a;letter-spacing:.02em;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sl-album-sub{font-size:9.5px;color:#a08a68;letter-spacing:.03em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sl-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;text-align:center;padding:26px 18px;
  border:1px dashed rgba(170,140,96,.48);border-radius:13px;background:linear-gradient(180deg,rgba(255,253,247,.85),rgba(250,245,233,.8))}
.sl-empty-art{font-size:30px;line-height:1;opacity:.65;margin-bottom:2px;filter:grayscale(.25)}
.sl-empty b{font-family:"Songti SC","STSong","SimSun",serif;font-size:14.5px;color:#5a4832;letter-spacing:.03em}
.sl-empty p{margin:0;max-width:320px;font-size:11px;line-height:1.7;color:#9a8668}
.sl-root-empty .sl-empty{flex:1 1 auto;margin:10px 14px 14px}

/* —— 它去过的地方（地图） —— */
.sl-map-wrap{display:flex;flex-direction:column;gap:9px}
.sl-map{position:relative;width:100%;max-width:640px;margin:0 auto;aspect-ratio:2/1;border-radius:11px;overflow:hidden;
  border:1px solid #dcc8a2;background:radial-gradient(90% 90% at 42% 36%,#f7efdc,#eadcbf 70%,#e2d0ad 100%);
  box-shadow:0 8px 20px rgba(92,66,32,.16),inset 0 0 0 4px rgba(255,252,244,.5)}
.sl-map-bg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;z-index:0;opacity:.94}
.sl-map-veil{position:absolute;inset:0;z-index:1;pointer-events:none;
  background:radial-gradient(90% 90% at 50% 50%,rgba(255,250,238,0) 40%,rgba(250,241,224,.24) 100%),linear-gradient(180deg,rgba(255,250,240,.16),rgba(255,250,240,0) 35%)}
.sl-pin{position:absolute;z-index:3;transform:translate(-50%,-50%);display:flex;flex-direction:column;align-items:center;gap:2px;
  border:0;background:transparent;padding:2px;cursor:pointer;font-family:inherit;color:#5b4630}
.sl-pin-dot{position:relative;display:block;width:11px;height:11px;border-radius:50% 50% 50% 0;background:#d58d54;border:1.5px solid #fffaf0;
  transform:rotate(-45deg);box-shadow:0 2px 4px rgba(80,50,20,.35),0 0 0 1px rgba(180,110,60,.55);transition:transform .14s ease}
.sl-pin-name{display:inline-flex;align-items:center;height:20px;padding:0 7px;border-radius:99px;background:rgba(255,252,245,.94);
  border:1px solid rgba(170,140,96,.42);font-size:9.5px;font-weight:700;letter-spacing:.02em;white-space:nowrap;
  box-shadow:0 2px 5px rgba(90,65,30,.14);opacity:0;transform:translateY(-1px);transition:opacity .14s ease;pointer-events:none}
.sl-pin:hover .sl-pin-name,.sl-pin:focus-visible .sl-pin-name,.sl-pin.sl-on .sl-pin-name{opacity:1}
.sl-pin:hover .sl-pin-dot,.sl-pin.sl-on .sl-pin-dot{transform:rotate(-45deg) scale(1.22)}
.sl-pin.sl-on .sl-pin-dot{background:#c47a44;box-shadow:0 2px 5px rgba(80,50,20,.4),0 0 0 3px rgba(213,141,84,.22)}
.sl-map-empty{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);z-index:3;display:flex;flex-direction:column;align-items:center;gap:4px;
  padding:12px 18px;border-radius:11px;background:rgba(255,252,245,.92);border:1px dashed rgba(170,140,96,.5);text-align:center;
  box-shadow:0 6px 16px rgba(92,66,32,.12);max-width:78%}
.sl-map-empty b{font-family:"Songti SC","STSong","SimSun",serif;font-size:13px;color:#5a4832}
.sl-map-empty small{font-size:10px;color:#9a8668;line-height:1.5}
.sl-visit-card{display:flex;flex-direction:column;gap:7px;padding:9px 11px;border-radius:11px;border:1px solid #e3d4b8;
  background:linear-gradient(180deg,#fffdf8,#fbf5e8);box-shadow:0 4px 10px rgba(92,66,32,.1)}
.sl-visit-main{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}
.sl-visit-name{font-family:"Songti SC","STSong","SimSun",serif;font-size:15px;font-weight:800;color:#4a3b2a;letter-spacing:.03em}
.sl-visit-sub{font-size:10px;color:#9a8668}
.sl-visit-list{display:flex;flex-wrap:wrap;gap:5px}
.sl-visit-chip{display:inline-flex;align-items:center;height:24px;padding:0 9px;border-radius:99px;border:1px solid #e2d2b5;
  background:#fffdf8;color:#7c6a52;font-size:10px;font-weight:600;cursor:pointer;transition:background .12s ease,border-color .12s ease,color .12s ease}
.sl-visit-chip:hover{background:#fbf3e4;border-color:#d3b98d}
.sl-visit-chip.sl-on{background:#f6ecd8;border-color:#cdb48a;color:#6f552f}

/* —— 物件架 —— */
.sl-shelf{position:relative;padding:14px 14px 0;border-radius:13px 13px 6px 6px;border:1px solid #e0cfb2;
  background:linear-gradient(180deg,#fbf4e4 0%,#f6ecd8 62%,#f0e3ca 100%);box-shadow:0 8px 18px rgba(92,66,32,.12),0 1px 0 rgba(255,255,255,.7) inset;
  overflow:hidden}
.sl-shelf-board{min-height:86px;display:flex;align-items:flex-end;justify-content:flex-start;gap:14px;flex-wrap:wrap;padding:0 6px 9px}
.sl-shelf-item{display:flex;flex-direction:column;align-items:center;gap:4px;width:64px}
.sl-shelf-pic{width:50px;height:50px;border-radius:9px;object-fit:cover;display:block;background:#fffdf8;border:1px solid #e2d2b5;
  box-shadow:0 4px 9px rgba(92,66,32,.16),0 1px 0 rgba(255,255,255,.8) inset}
.sl-shelf-emoji{display:inline-flex;align-items:center;justify-content:center;width:50px;height:50px;border-radius:9px;background:#fffdf8;
  border:1px solid #e2d2b5;font-size:25px;line-height:1;box-shadow:0 4px 9px rgba(92,66,32,.16)}
.sl-shelf-name{font-size:9.5px;color:#6f5b42;font-weight:600;max-width:64px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sl-shelf-empty{display:flex;align-items:center;justify-content:center;width:100%;min-height:70px;font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC","SimSun",serif;
  font-size:12px;color:#a08a68;letter-spacing:.04em}
.sl-shelf-ledge{height:11px;margin:0 -14px;background:linear-gradient(180deg,#c9a375 0%,#b98f62 55%,#a67e54 100%);
  border-top:1px solid #d9b98c;box-shadow:0 3px 6px rgba(70,45,20,.22),0 1px 0 rgba(255,240,215,.35) inset}
.sl-shelf-count{display:flex;align-items:baseline;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:0 2px;font-size:10.5px;color:#8a765b}
.sl-shelf-count small{font-size:9.5px;color:#a89474}
.sl-keeps{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:8px;padding:1px 0 2px}
.sl-keep{display:flex;align-items:center;gap:9px;padding:7px 8px;border-radius:11px;border:1px solid #e6d8be;
  background:linear-gradient(180deg,#fffdf8,#fbf4e6);box-shadow:0 3px 8px rgba(100,72,32,.08);transition:border-color .12s ease,box-shadow .12s ease}
.sl-keep.sl-on{border-color:#d3b98d;box-shadow:0 4px 10px rgba(110,80,40,.12),0 1px 0 rgba(255,255,255,.8) inset}
.sl-keep-pic{flex:0 0 auto;width:46px;height:46px;border-radius:9px;background:#f5ebd8;border:1px solid #e6d8be;overflow:hidden;
  display:flex;align-items:center;justify-content:center}
.sl-keep-img{width:100%;height:100%;object-fit:cover;display:block}
.sl-keep-info{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:1px}
.sl-keep-name{display:flex;align-items:center;gap:5px;flex-wrap:wrap;font-size:12px;font-weight:700;color:#4a3b2a;min-width:0}
.sl-keep-note{font-size:9.5px;color:#9a8668;line-height:1.45;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.sl-keep .sl-btn{flex:0 0 auto;height:28px;padding:0 10px;font-size:10.5px}

/* —— 轻提示条（面板内） —— */
.sl-flash{position:absolute;left:50%;bottom:12px;z-index:50;transform:translateX(-50%);max-width:calc(100% - 40px);
  padding:6px 14px;border-radius:99px;background:rgba(64,48,30,.9);color:#fff8ea;font-size:11px;font-weight:600;letter-spacing:.02em;
  box-shadow:0 8px 20px rgba(40,28,12,.3);pointer-events:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
  animation:sl-flash-in .18s ease-out both}
@keyframes sl-flash-in{from{opacity:0;transform:translate(-50%,5px)}to{opacity:1;transform:translate(-50%,0)}}
.sl-img{display:block}

/* ================= V3.1：轻文本手账 · 摆件 · 旅行邮局 ================= */

/* —— 页签：5 项时允许换行；窄屏更紧凑 —— */
.sl-tabs{flex-wrap:wrap;gap:4px 6px;padding:7px 12px 6px}
.sl-tab{height:27px;padding:0 10px}

/* —— 玄关小架：只摆真摆出来的物件（最多 3 件），在场景底部的纸面/木沿上 —— */
.sl-decor{align-self:flex-end;display:flex;flex-direction:column;gap:0;width:max-content;max-width:100%;margin:0 2px 0 auto;
  padding:4px 9px 0;border-radius:10px 10px 4px 4px;border:1px solid rgba(170,140,96,.36);
  background:linear-gradient(180deg,rgba(255,252,245,.9),rgba(247,238,220,.92));
  box-shadow:0 5px 14px rgba(92,66,32,.14),0 1px 0 rgba(255,255,255,.75) inset;animation:sl-fade-in .22s ease-out both}
.sl-scene-away .sl-decor{align-self:center;margin:0 auto}
.sl-decor-board{display:flex;align-items:flex-end;gap:7px;padding:2px 3px 5px}
.sl-decor-item{display:inline-flex;align-items:center;justify-content:center;width:40px;height:40px;border-radius:9px;
  background:#fffdf8;border:1px solid #e2d2b5;box-shadow:0 3px 7px rgba(92,66,32,.16),0 1px 0 rgba(255,255,255,.8) inset;overflow:hidden}
.sl-decor-img{width:100%;height:100%;object-fit:cover;display:block}
.sl-decor-emoji{display:inline-flex;align-items:center;justify-content:center;width:100%;height:100%;font-size:21px;line-height:1;background:#f7eedc}
.sl-decor-ledge{height:6px;margin:0 -9px;border-radius:0 0 4px 4px;background:linear-gradient(180deg,#c9a375,#a67e54);
  box-shadow:0 2px 4px rgba(70,45,20,.22),0 1px 0 rgba(255,240,215,.35) inset}

/* —— 拆包 / 翻页轻反馈（不阻塞；reduced-motion 下直接显示结果） —— */
.sl-parcel.sl-parcel-opening .sl-parcel-box{animation:sl-box-lift .3s cubic-bezier(.2,.9,.3,1.2) both}
.sl-parcel.sl-parcel-opening .sl-parcel-tag{animation:sl-tag-swing .32s ease-out both}
.sl-parcel.sl-parcel-opening .sl-parcel-box-mark{animation:sl-mark-pop .3s ease-out both}
@keyframes sl-box-lift{0%{transform:rotate(-1.6deg) scale(1)}55%{transform:rotate(1.8deg) scale(1.04) translateY(-3px)}100%{transform:rotate(-1.6deg) scale(1.05) translateY(-4px)}}
@keyframes sl-tag-swing{0%{transform:rotate(5deg)}50%{transform:rotate(-8deg)}100%{transform:rotate(2deg)}}
@keyframes sl-mark-pop{0%{transform:scale(1)}50%{transform:scale(1.14)}100%{transform:scale(1)}}
.sl-story{animation:sl-paper-in .3s cubic-bezier(.2,.9,.3,1.05) both}
@keyframes sl-paper-in{0%{opacity:0;transform:translateY(9px) scale(.988)}100%{opacity:1;transform:none}}
.sl-story-open{display:flex;flex-direction:column;gap:8px;margin-top:2px;padding-top:9px;border-top:1px dashed rgba(176,146,102,.42);
  animation:sl-open-in .24s ease-out both}
@keyframes sl-open-in{0%{opacity:0;transform:translateY(-4px)}100%{opacity:1;transform:none}}
.sl-story-open .sl-lines{margin-top:1px}

/* —— 紧凑手账：题名 + 1 句（优先便条）+ 同伴/物件小图 —— */
.sl-story-main{gap:0}
.sl-story-title{margin:0 0 6px}
.sl-lead{display:flex;align-items:flex-start;flex-wrap:wrap;gap:6px;padding:1px 0 1px 11px;border-left:3px solid rgba(213,141,84,.55)}
.sl-lead-text{margin:0;font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC","SimSun",serif;font-size:14.5px;line-height:1.72;color:#4c3c2b;
  letter-spacing:.01em;word-break:break-word}
.sl-lead-tag{flex:0 0 auto;display:inline-flex;align-items:center;height:17px;padding:0 7px;border-radius:99px;margin-top:4px;
  background:rgba(255,253,247,.8);border:1px solid rgba(176,146,102,.45);color:#9a8768;font-style:normal;font-size:9px;letter-spacing:.04em}
.sl-peeks{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}
.sl-peek{display:inline-flex;align-items:center;gap:5px;height:32px;max-width:150px;padding:2px 9px 2px 3px;border-radius:99px;
  background:linear-gradient(180deg,#fffdf8,#fbf4e6);border:1px solid #e6d8be;box-shadow:0 2px 5px rgba(100,72,32,.08);color:#5d4a33}
.sl-peek-pic{flex:0 0 auto;width:26px;height:26px;border-radius:50%;object-fit:cover;display:block;background:#f3e8d3;border:1px solid #e6d8be}
.sl-peek-emoji{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:50%;
  background:#f7eedc;border:1px solid #e6d8be;font-size:15px;line-height:1}
.sl-peek-name{font-size:10.5px;font-weight:600;color:#6a5741;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.sl-story-toggle{flex:0 0 auto}
.sl-story-expanded .sl-story-foot{border-top-color:rgba(176,146,102,.5)}

/* —— 邮局首页 —— */
.sl-post{display:flex;flex-direction:column;gap:9px;padding-bottom:2px}
.sl-post-head{display:flex;align-items:center;justify-content:space-between;gap:6px 8px;flex-wrap:wrap;padding:1px 2px 0}
.sl-post-head-right{display:flex;align-items:center;justify-content:flex-end;gap:6px;flex-wrap:wrap;margin-left:auto}
.sl-post-progress{display:inline-flex;align-items:center;height:27px;padding:0 10px;border-radius:99px;background:#fffdf8;border:1px solid #e6d8be;
  color:#7a664c;font-size:10.5px;font-weight:700;letter-spacing:.02em;font-variant-numeric:tabular-nums;white-space:nowrap}
.sl-post-heading{display:flex;align-items:center;gap:7px;min-width:0}
.sl-post-ico{font-size:17px;line-height:1;filter:saturate(.85)}
.sl-post-title{margin:0;font-family:"Songti SC","STSong","SimSun",serif;font-size:20px;line-height:1.2;font-weight:800;color:#3f3428;letter-spacing:.05em}
.sl-post-stamps{flex:0 0 auto;display:inline-flex;align-items:center;gap:6px;height:29px;padding:0 11px 0 8px;border-radius:99px;
  background:linear-gradient(180deg,#fffdf7,#f6ecd8);border:1px solid #dcc9a6;color:#6f552f;font-size:11.5px;font-weight:800;letter-spacing:.02em;
  box-shadow:0 2px 5px rgba(110,80,40,.1),0 1px 0 rgba(255,255,255,.8) inset}
.sl-post-stamps:before{content:"邮";display:inline-flex;align-items:center;justify-content:center;width:17px;height:19px;border-radius:2px;
  border:1px dashed rgba(180,120,70,.75);background:#fbf1df;color:#b46f3e;font-family:"Songti SC","STSong","SimSun",serif;font-size:10px;
  font-weight:800;line-height:1;transform:rotate(-4deg)}
.sl-post-hero{position:relative;flex:0 0 auto;min-height:168px;border-radius:13px;overflow:hidden;border:1px solid rgba(170,140,96,.4);
  background:radial-gradient(90% 90% at 35% 35%,#f7eedb,#ead9ba 75%,#e4d0ac 100%);
  box-shadow:0 9px 22px rgba(92,66,32,.16),0 1px 0 rgba(255,255,255,.7) inset}
.sl-post-hero-img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;z-index:0}
.sl-post-hero-veil{position:absolute;inset:0;z-index:1;pointer-events:none;
  background:linear-gradient(90deg,rgba(255,250,238,.94) 0%,rgba(255,250,238,.82) 40%,rgba(255,250,238,.3) 76%,rgba(255,250,238,.06) 100%)}
.sl-post-hero-body{position:relative;z-index:2;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;
  min-height:168px;padding:12px 15px}
.sl-post-hero-main{flex:1 1 190px;min-width:0;display:flex;flex-direction:column;gap:3px}
.sl-post-badge{align-self:flex-start;display:inline-flex;align-items:center;gap:4px;padding:2px 9px;border-radius:99px;
  background:linear-gradient(180deg,#fbe9c9,#f6dfb6);border:1px solid #d9b35c;color:#8a5a1c;font-size:9.5px;font-weight:800;letter-spacing:.1em;
  box-shadow:0 2px 4px rgba(160,110,40,.14);transform:rotate(-1.5deg)}
.sl-post-badge:before{content:"✦";font-size:8px;line-height:1}
.sl-post-feature-name{font-family:"Songti SC","STSong","SimSun",serif;font-size:24px;line-height:1.22;font-weight:800;color:#3a3024;letter-spacing:.04em;
  text-shadow:0 1px 0 rgba(255,255,255,.6)}
.sl-post-feature-sub{font-size:10.5px;color:#8a7659;letter-spacing:.06em}
.sl-post-feature-line{margin:3px 0 0;max-width:330px;font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC","SimSun",serif;font-size:12.5px;line-height:1.65;color:#5d4a33}
.sl-post-feature-card{position:relative;flex:0 0 116px;padding:5px 5px 6px;border-radius:3px;background:#fffdf8;border:1px solid #e2d2b5;
  box-shadow:0 7px 16px rgba(80,55,30,.22),0 1px 0 rgba(255,255,255,.8) inset;transform:rotate(2deg)}
.sl-post-feature-card:before{content:"";position:absolute;left:50%;top:-6px;width:36px;height:11px;margin-left:-18px;transform:rotate(-3deg);
  background:rgba(236,222,190,.92);border-left:1px dashed rgba(150,120,78,.35);border-right:1px dashed rgba(150,120,78,.35);box-shadow:0 1px 2px rgba(90,65,30,.14)}
.sl-post-feature-img{width:100%;height:82px;object-fit:cover;display:block;border-radius:1px;background:#eee2c9}
.sl-post-feature-emoji{display:flex;align-items:center;justify-content:center;width:100%;height:82px;background:#f4ead4;font-size:32px;line-height:1}
.sl-post-feature-rar{position:absolute;left:9px;top:9px;padding:1px 6px;border-radius:99px;background:rgba(255,250,240,.94);border:1px solid #d9b35c;
  color:#8a5a1c;font-size:8px;font-weight:800;letter-spacing:.06em}
.sl-post-actions{display:flex;gap:8px}
.sl-post-btn{flex:1 1 0;height:38px;font-size:12.5px;letter-spacing:.04em}
.sl-post-short{padding:5px 9px;border-radius:9px;border:1px dashed rgba(200,130,80,.45);background:rgba(255,238,222,.72);color:#9a5a34;
  font-size:10.5px;text-align:center;letter-spacing:.02em}
.sl-post-beginner{padding:5px 10px;border-radius:9px;border:1px solid rgba(190,155,100,.4);background:linear-gradient(180deg,#fffdf7,#faf3e3);
  color:#7f6339;font-size:10.5px;text-align:center;letter-spacing:.02em;font-variant-numeric:tabular-nums}
.sl-pity{display:flex;flex-direction:column;gap:7px;padding:9px 11px;border-radius:11px;border:1px solid #e6d8be;
  background:linear-gradient(180deg,#fffdf8,#fbf4e6);box-shadow:0 3px 8px rgba(100,72,32,.07)}
.sl-pity-item{display:flex;flex-direction:column;gap:4px}
.sl-pity-top{display:flex;align-items:baseline;gap:7px;flex-wrap:wrap}
.sl-pity-label{font-size:10.5px;font-weight:800;color:#5f4c36;letter-spacing:.03em}
.sl-pity-num{font-size:11px;font-weight:800;color:#4a3b2a;font-variant-numeric:tabular-nums}
.sl-pity-hint{margin-left:auto;font-size:9.5px;color:#a08a68;letter-spacing:.02em}
.sl-pity-bar{display:block;height:5px;border-radius:99px;background:#f0e6d3;overflow:hidden;box-shadow:inset 0 1px 1px rgba(120,90,50,.1)}
.sl-pity-bar i{display:block;height:100%;border-radius:99px;background:linear-gradient(90deg,#e5b76f,#d58d54);transition:width .25s ease}
.sl-pity-item[data-sl-pity-row="ssr"] .sl-pity-bar i{background:linear-gradient(90deg,#e7c16f,#d9a84e)}
.sl-guarantee{align-self:flex-start;display:inline-flex;align-items:center;gap:4px;height:21px;padding:0 9px;border-radius:99px;
  background:#f5edda;border:1px solid #e2d2b5;color:#8a6d45;font-size:9.5px;font-weight:700;letter-spacing:.03em}
.sl-guarantee:before{content:"✦";font-size:8px;line-height:1;color:#c9a35a}
.sl-guarantee.sl-on{background:#fbe9c9;border-color:#d9b35c;color:#8a5a1c;box-shadow:0 2px 5px rgba(160,110,40,.14)}
.sl-post-links{display:flex;align-items:center;gap:8px;padding:0 1px}
.sl-post-links .sl-btn{flex:0 0 auto;height:29px;padding:0 15px;font-size:11.5px}
.sl-post-rules{animation:sl-open-in .22s ease-out both}
.sl-rules-card{display:flex;flex-direction:column;gap:5px;padding:10px 12px;border-radius:11px;border:1px dashed #dcc9a6;
  background:linear-gradient(180deg,#fffdf7,#faf4e5);box-shadow:0 3px 8px rgba(100,72,32,.06)}
.sl-rules-row{display:flex;align-items:flex-start;gap:8px;font-size:10.5px;line-height:1.6}
.sl-rules-k{flex:0 0 58px;color:#9a8668;font-weight:700;letter-spacing:.02em}
.sl-rules-v{flex:1 1 auto;min-width:0;color:#5d4a33}
.sl-rules-row-beginner{padding:4px 7px;border-radius:7px;background:rgba(251,238,214,.75);border:1px dashed rgba(190,155,100,.45)}
.sl-rules-row-beginner .sl-rules-v{font-weight:700;color:#7f5a24}

/* —— 卡种 / 稀有度 / 光晕共用变量（V3.2：稀有度不再当卡种） —— */
.sl-rar-ssr{--rar:#d9b35c;--rar-soft:rgba(217,179,92,.32);--rar-ink:#8a5a1c;--rar-bg:#fbf3dc}
.sl-rar-sr{--rar:#b07fca;--rar-soft:rgba(176,127,202,.30);--rar-ink:#6c4a86;--rar-bg:#fbf1f8}
.sl-rar-r{--rar:#7fa9c4;--rar-soft:rgba(127,169,196,.28);--rar-ink:#3f6b86;--rar-bg:#f3f8fb}
.sl-kind-city{--kind-ink:#3f6b5a;--kind-bg:#eaf3ed;--kind-bd:#b9d2c5}
.sl-kind-friend{--kind-ink:#7a4f70;--kind-bg:#f8edf4;--kind-bd:#dcc0d0}
.sl-kind-object{--kind-ink:#7a5a2e;--kind-bg:#f8f0e0;--kind-bd:#e0cda8}
.sl-kind-other{--kind-ink:#6f5b42;--kind-bg:#f5edda;--kind-bd:#e2d2b5}
.sl-aura-ssr{--aura:#d9b35c;--aura-soft:rgba(217,179,92,.38);--aura-ink:#8a5a1c}
.sl-aura-sr{--aura:#a97bc4;--aura-soft:rgba(169,123,196,.36);--aura-ink:#6c4a86}
.sl-aura-r{--aura:#7fa9c4;--aura-soft:rgba(127,169,196,.34);--aura-ink:#3f6b86}

/* —— 拆信 / 翻牌仪式 overlay（V3.2） —— */
.sl-gacha-veil{padding:16px}
.sl-gacha-sheet{position:relative;width:min(660px,100%);max-height:100%;overflow-y:auto;padding:12px 13px 13px;
  border-radius:8px 8px 14px 14px;border:1px solid #d9c6a2;background:linear-gradient(180deg,#fffdf7,#fbf5e7);
  box-shadow:0 22px 48px rgba(45,32,16,.34),0 1px 0 rgba(255,255,255,.8) inset;
  animation:sl-rise .22s cubic-bezier(.2,.9,.3,1.1) both;scrollbar-width:thin;scrollbar-color:#d9c7a8 transparent}
.sl-ritual-sheet{width:min(660px,100%);border-color:var(--aura,#d9c6a2);
  box-shadow:0 0 0 1px var(--aura-soft,rgba(176,146,102,.22)),0 0 30px var(--aura-soft,rgba(176,146,102,.18)),0 22px 48px rgba(45,32,16,.34),0 1px 0 rgba(255,255,255,.8) inset}
.sl-ritual-sheet.sl-ten{width:min(660px,100%)}
.sl-ritual-sheet.sl-single{width:min(480px,100%)}
.sl-ritual-sheet.sl-aura-ssr{border-color:rgba(217,179,92,.8)}
.sl-ritual-sheet.sl-aura-sr{border-color:rgba(176,127,202,.8)}
.sl-ritual-sheet.sl-aura-r{border-color:rgba(127,169,196,.8)}
.sl-ritual-sheet.sl-done{padding-bottom:13px}
.sl-ritual-sheet.sl-done .sl-flip-grid{padding-bottom:0}

/* 封信阶段：暖色封信 + 火漆 + 按最高稀有度着色的光晕；必须点 pull-seal 才进翻牌 */
.sl-seal-stage{position:relative;display:flex;flex-direction:column;align-items:center;gap:8px;padding:10px 6px 5px}
.sl-seal-glow{position:absolute;left:50%;top:45%;width:calc(100% + 26px);height:calc(100% + 18px);transform:translate(-50%,-50%);border-radius:22px;pointer-events:none;
  background:radial-gradient(ellipse at 50% 50%,var(--aura-soft,rgba(217,179,92,.38)) 0%,var(--aura-soft,rgba(217,179,92,.38)) 42%,transparent 74%);
  filter:blur(3px);opacity:.94;animation:sl-glow-pulse 2.8s ease-in-out infinite}
@keyframes sl-glow-pulse{0%,100%{opacity:.6;transform:translate(-50%,-50%) scale(.96)}50%{opacity:1;transform:translate(-50%,-50%) scale(1.05)}}
.sl-seal-btn{position:relative;z-index:2;display:flex;flex-direction:column;align-items:center;gap:8px;width:100%;padding:0;border:0;background:none;cursor:pointer;font-family:inherit}
.sl-seal-img{display:block;width:100%;aspect-ratio:16/10;object-fit:cover;border-radius:13px;border:1px solid rgba(170,140,96,.45);
  background:#f6ead2;box-shadow:0 14px 30px rgba(80,55,30,.26),0 1px 0 rgba(255,255,255,.7) inset;transition:transform .2s ease,box-shadow .2s ease}
.sl-seal-btn:hover .sl-seal-img{transform:translateY(-2px) scale(1.006);box-shadow:0 18px 36px rgba(80,55,30,.3),0 0 0 3px var(--aura-soft,rgba(217,179,92,.38))}
.sl-seal-fallback{position:relative;display:block;width:100%;aspect-ratio:16/10;border-radius:13px;overflow:hidden;
  border:1px solid rgba(170,140,96,.45);background:linear-gradient(160deg,#fdf6e6 0%,#f6e8cc 55%,#efdcb8 100%);
  box-shadow:0 14px 30px rgba(80,55,30,.26),0 1px 0 rgba(255,255,255,.7) inset}
.sl-seal-fallback::before{content:"";position:absolute;inset:6% 7%;border-radius:7px;border:1px dashed rgba(170,130,80,.5);
  background:repeating-linear-gradient(45deg,rgba(210,185,140,.16) 0 6px,transparent 6px 12px)}
.sl-seal-flap{position:absolute;left:9%;right:9%;top:9%;height:44%;border-radius:6px 6px 50% 50%/6px 6px 22% 22%;
  background:linear-gradient(180deg,#f8edda,#efdcb8);border:1px solid rgba(170,140,96,.45);box-shadow:0 4px 10px rgba(110,80,40,.16)}
.sl-seal-wax{position:absolute;left:50%;top:48%;width:54px;height:54px;margin:-27px 0 0 -27px;border-radius:50%;
  background:radial-gradient(circle at 36% 30%,#d9735f,#b4453a 62%,#8d2f28 100%);border:2px solid rgba(120,45,35,.7);
  box-shadow:0 5px 12px rgba(90,30,20,.35),0 0 0 5px var(--aura-soft,rgba(217,179,92,.38))}
.sl-seal-wax::after{content:"邮";position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#fbe9d2;
  font-family:"Songti SC","STSong","SimSun",serif;font-size:21px;font-weight:800;transform:rotate(-6deg);text-shadow:0 1px 1px rgba(80,20,15,.4)}
.sl-seal-hint{font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC","SimSun",serif;font-size:13px;color:#7f6339;letter-spacing:.08em;
  padding:3px 12px;border-radius:99px;background:rgba(255,253,247,.86);border:1px dashed rgba(176,146,102,.5)}

/* 卡背 / 翻牌：先背面，data-sl-revealed=1 时 3D 翻到正面 */
.sl-ritual-body{position:relative;display:flex;flex-direction:column;gap:8px}
.sl-seal-burst{position:absolute;inset:0;z-index:6;pointer-events:none;border-radius:12px;
  background:radial-gradient(circle at 50% 36%,var(--aura-soft,rgba(217,179,92,.38)) 0%,rgba(255,250,235,.42) 40%,transparent 72%);
  animation:sl-seal-burst .42s ease-out both}
@keyframes sl-seal-burst{0%{opacity:0}30%{opacity:1}100%{opacity:0}}
.sl-gacha-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;padding:1px 34px 4px 3px}
.sl-gacha-head b{font-family:"Songti SC","STSong","SimSun",serif;font-size:17px;font-weight:800;color:#3f3428;letter-spacing:.08em}
.sl-gacha-head-sub{font-size:9.5px;color:#a08a68;letter-spacing:.02em;font-variant-numeric:tabular-nums}
.sl-flip-grid{display:grid;gap:8px;padding:1px 2px}
.sl-flip-grid-single{grid-template-columns:minmax(0,300px);justify-content:center;gap:0}
.sl-flip-grid-ten{grid-template-columns:repeat(5,minmax(0,1fr))}
.sl-flip-card{position:relative;display:block;width:100%;aspect-ratio:4/5;padding:0;border:0;background:none;font-family:inherit;cursor:pointer;
  perspective:900px;-webkit-tap-highlight-color:transparent;outline:none}
.sl-flip-card.sl-flip-single{width:min(300px,100%);aspect-ratio:8/9}
.sl-flip-card:focus-visible .sl-flip-inner{box-shadow:0 0 0 2px var(--aura,#c9a35a)}
.sl-flip-inner{position:absolute;inset:0;display:block;transform-style:preserve-3d;-webkit-transform-style:preserve-3d;
  transition:transform .4s cubic-bezier(.22,.8,.28,1);border-radius:10px}
.sl-flip-card.sl-revealed .sl-flip-inner{transform:rotateY(180deg)}
.sl-flip-card.sl-face-down .sl-flip-inner{transform:rotateY(0deg)}
.sl-flip-card.sl-face-down:hover .sl-flip-inner{transform:rotateY(-5deg) translateY(-2px)}
.sl-flip-face{position:absolute;inset:0;display:flex;flex-direction:column;border-radius:10px;overflow:hidden;
  backface-visibility:hidden;-webkit-backface-visibility:hidden;border:1px solid #e0d2b8;background:linear-gradient(180deg,#fffdf8,#faf3e3);
  box-shadow:0 5px 12px rgba(92,66,32,.13),0 1px 0 rgba(255,255,255,.8) inset}
.sl-flip-back{background:#f4ead6;align-items:stretch;justify-content:center}
.sl-flip-front{transform:rotateY(180deg);padding:5px 5px 6px;gap:4px}
.sl-flip-card.sl-flip-single .sl-flip-front{padding:8px 8px 10px;gap:6px}
.sl-flip-card.sl-rar-ssr.sl-revealed .sl-flip-front{border-color:#d9b35c;background:linear-gradient(180deg,#fffdf7,#fbf3dc);
  box-shadow:0 0 0 1px rgba(217,179,92,.55),0 0 20px rgba(217,179,92,.32),0 7px 16px rgba(160,120,40,.2),0 1px 0 rgba(255,255,255,.85) inset}
.sl-flip-card.sl-rar-sr.sl-revealed .sl-flip-front{border-color:#c9a0d8;background:linear-gradient(180deg,#fffdfc,#fbf2fa);
  box-shadow:0 0 0 1px rgba(176,127,202,.45),0 0 18px rgba(176,127,202,.26),0 6px 14px rgba(130,90,160,.18),0 1px 0 rgba(255,255,255,.8) inset}
.sl-flip-card.sl-rar-r.sl-revealed .sl-flip-front{border-color:#b9d0dd;background:linear-gradient(180deg,#fffdfb,#f4f9fc);
  box-shadow:0 0 0 1px rgba(127,169,196,.4),0 6px 14px rgba(90,130,160,.14),0 1px 0 rgba(255,255,255,.8) inset}
.sl-cardback-img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}
.sl-cardback-fallback{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;
  background:radial-gradient(circle at 50% 42%,rgba(255,250,238,.9) 0 26%,transparent 27%),
    repeating-linear-gradient(45deg,rgba(196,160,104,.23) 0 7px,transparent 7px 14px),
    repeating-linear-gradient(-45deg,rgba(196,160,104,.16) 0 7px,transparent 7px 14px),
    linear-gradient(160deg,#f6e8cb,#e9d4ad 70%,#e2c99c)}
.sl-cardback-fallback::before{content:"";position:absolute;inset:6%;border-radius:7px;border:1px dashed rgba(160,120,70,.55);box-shadow:inset 0 0 0 3px rgba(255,250,238,.5)}
.sl-cardback-fallback::after{content:"邮";position:relative;z-index:1;display:flex;align-items:center;justify-content:center;width:44%;aspect-ratio:1;border-radius:50%;
  background:radial-gradient(circle at 38% 30%,#d9735f,#b4453a 64%,#8d2f28 100%);border:2px solid rgba(120,45,35,.7);color:#fbe9d2;
  font-family:"Songti SC","STSong","SimSun",serif;font-size:24px;font-weight:800;transform:rotate(-5deg);box-shadow:0 5px 12px rgba(90,30,20,.3)}
.sl-gacha-art{position:relative;display:block;width:100%;aspect-ratio:4/3;border-radius:6px;overflow:hidden;background:#eee2c9;
  border:1px solid rgba(220,200,165,.7);box-shadow:inset 0 0 0 2px rgba(255,253,247,.55);flex:0 0 auto}
.sl-gacha-img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}
.sl-gacha-emoji{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:30px;line-height:1;
  background:radial-gradient(80% 80% at 40% 30%,#f6ead2,#e7d4b2);color:#8f7857}
.sl-gacha-rar{position:absolute;left:5px;top:5px;z-index:2;display:inline-flex;align-items:center;height:19px;padding:0 7px;border-radius:99px;
  font-size:9px;font-weight:800;letter-spacing:.05em;background:var(--rar-bg,#fffdf7);border:1px solid var(--rar,#dcc9a6);color:var(--rar-ink,#7a6448);
  box-shadow:0 2px 4px rgba(80,55,30,.14)}
.sl-gacha-kind{position:absolute;left:5px;bottom:5px;z-index:2;display:inline-flex;align-items:center;height:18px;padding:0 6px;border-radius:99px;
  font-size:8.5px;font-weight:800;letter-spacing:.03em;background:var(--kind-bg,#f5edda);border:1px solid var(--kind-bd,#e2d2b5);color:var(--kind-ink,#6f5b42);
  box-shadow:0 2px 4px rgba(80,55,30,.14)}
.sl-gacha-feat{position:absolute;right:5px;top:5px;z-index:2;display:inline-flex;align-items:center;height:19px;padding:0 7px;border-radius:99px;
  font-size:8.5px;font-weight:800;letter-spacing:.06em;background:linear-gradient(180deg,#fbe9c9,#f4d9a8);border:1px solid #d9b35c;color:#8a5a1c;
  box-shadow:0 2px 4px rgba(140,95,35,.18)}
.sl-gacha-info{display:flex;flex-direction:column;text-align:left;gap:2px;min-width:0;padding:0 1px;flex:1 1 auto}
.sl-gacha-name{font-size:11px;font-weight:700;color:#4a3b2a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.35}
.sl-flip-card.sl-flip-single .sl-gacha-name{font-family:"Songti SC","STSong","SimSun",serif;font-size:17px;font-weight:800;letter-spacing:.03em}
.sl-gacha-sub{font-size:9.5px;color:#9a8668;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sl-gacha-line{display:block;margin:2px 0 0;font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC","SimSun",serif;font-size:12.5px;line-height:1.62;color:#5d4a33}
.sl-gacha-tags{display:flex;align-items:center;flex-wrap:wrap;gap:4px;margin-top:2px}
.sl-gacha-tag{display:inline-flex;align-items:center;height:18px;padding:0 7px;border-radius:99px;
  font-size:8.5px;font-weight:800;letter-spacing:.03em;white-space:nowrap}
.sl-gacha-tag.sl-new{background:linear-gradient(180deg,#e9f0dc,#dbe7c8);border:1px solid #b9cda8;color:#4f6849}
.sl-gacha-tag.sl-dup{background:#f5edda;border:1px solid #e2d2b5;color:#8a6d45}
.sl-flip-card.sl-flip-single .sl-gacha-tag{height:21px;padding:0 9px;font-size:9.5px}
.sl-ritual-tools{display:flex;align-items:center;justify-content:center;margin-top:2px;padding:1px 0}
.sl-flip-all{height:31px;padding:0 22px;font-size:11.5px;letter-spacing:.04em}
.sl-gacha-sum{display:flex;flex-direction:column;gap:8px;margin-top:8px;padding-top:9px;border-top:1px dashed rgba(176,146,102,.42)}
.sl-summary{animation:sl-fade-in .22s ease-out both}
.sl-gacha-sum-line{display:flex;align-items:center;flex-wrap:wrap;gap:7px}
.sl-gacha-gain{display:inline-flex;align-items:center;height:25px;padding:0 10px;border-radius:99px;background:#f6edda;border:1px solid #e2d2b5;
  color:#7a5f3c;font-size:10.5px;font-weight:700;letter-spacing:.02em}
.sl-gacha-balance{display:inline-flex;align-items:center;height:25px;padding:0 10px;border-radius:99px;background:#fffdf7;border:1px solid #e6d8be;
  color:#6f5b42;font-size:10.5px;font-weight:700}
.sl-gacha-sum-actions{display:flex;align-items:center;justify-content:flex-end;gap:8px;flex-wrap:wrap}
.sl-gacha-sum-actions .sl-btn{height:34px;padding:0 18px;font-size:12px}
.sl-gacha-sum-actions .sl-btn-main{min-width:128px}
.sl-gacha-again-short{font-size:10px;color:#9a5a34;text-align:right;letter-spacing:.02em}

/* —— 邮册 overlay（V3.2：132 张 + 卡种/稀有度双筛选） —— */
.sl-album-sheet{position:relative;width:min(660px,100%);max-height:100%;overflow-y:auto;padding:13px 13px 13px;
  border-radius:8px 8px 14px 14px;border:1px solid #d9c6a2;background:linear-gradient(180deg,#fffdf7,#fbf5e7);
  box-shadow:0 22px 48px rgba(45,32,16,.34),0 1px 0 rgba(255,255,255,.8) inset;
  animation:sl-rise .22s cubic-bezier(.2,.9,.3,1.1) both;scrollbar-width:thin;scrollbar-color:#d9c7a8 transparent}
.sl-album-head{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;padding:1px 30px 9px 3px}
.sl-album-sheet-title{font-family:"Songti SC","STSong","SimSun",serif;font-size:17px;font-weight:800;color:#3f3428;letter-spacing:.07em}
.sl-album-collected{font-size:10.5px;color:#8a7659;letter-spacing:.03em;font-variant-numeric:tabular-nums}
.sl-album-filters{display:flex;flex-wrap:wrap;align-items:center;gap:5px;padding:0 2px 6px}
.sl-filter-label{font-size:9.5px;color:#9a8668;font-weight:800;letter-spacing:.08em;margin-right:1px;min-width:34px}
.sl-filter{display:inline-flex;align-items:center;height:26px;padding:0 10px;border-radius:99px;border:1px solid #e2d2b5;
  background:#fffdf8;color:#7c6a52;font-size:10.5px;font-weight:600;cursor:pointer;letter-spacing:.02em;font-variant-numeric:tabular-nums;
  transition:background .12s ease,border-color .12s ease,color .12s ease}
.sl-filter:hover{background:#fbf3e4;border-color:#d3b98d}
.sl-filter.sl-on{background:linear-gradient(180deg,#fbeed6,#f5e4c4);border-color:#cdb48a;color:#6f552f;box-shadow:0 2px 5px rgba(120,90,50,.1)}
.sl-album-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(104px,1fr));gap:8px;padding:1px 2px 2px}
.sl-album-empty{margin:2px 2px 4px}
.sl-acard{position:relative;display:flex;flex-direction:column;gap:3px;padding:5px 5px 6px;border-radius:9px;border:1px solid #e4d6bd;
  background:linear-gradient(180deg,#fffdf8,#faf3e4);text-align:left;cursor:pointer;font-family:inherit;
  box-shadow:0 3px 8px rgba(92,66,32,.09);transition:transform .12s ease,box-shadow .12s ease,border-color .12s ease}
.sl-acard:hover{transform:translateY(-2px);box-shadow:0 7px 14px rgba(92,66,32,.16);border-color:#d3b98d}
.sl-acard.sl-rar-sr{border-color:#dcc0cc}
.sl-acard.sl-rar-ssr{border-color:#d9b35c;background:linear-gradient(180deg,#fffdf7,#fbf3dd);box-shadow:0 3px 9px rgba(160,120,40,.16)}
.sl-acard-art{position:relative;display:block;width:100%;aspect-ratio:4/3;border-radius:6px;overflow:hidden;background:#efe3c9;border:1px solid #e8dcc4}
.sl-acard-img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}
.sl-acard-emoji{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:26px;line-height:1;
  background:radial-gradient(80% 80% at 40% 30%,#f6ead2,#e7d4b2);color:#8f7857}
.sl-acard-rar{position:absolute;left:4px;top:4px;z-index:2;display:inline-flex;align-items:center;height:17px;padding:0 6px;border-radius:99px;
  font-size:8px;font-weight:800;letter-spacing:.04em;background:var(--rar-bg,#fffdf7);border:1px solid var(--rar,#dcc9a6);color:var(--rar-ink,#7a6448)}
.sl-acard-kind{position:absolute;right:4px;top:4px;z-index:2;display:inline-flex;align-items:center;height:17px;padding:0 5px;border-radius:99px;
  font-size:8px;font-weight:800;letter-spacing:.02em;background:var(--kind-bg,#f5edda);border:1px solid var(--kind-bd,#e2d2b5);color:var(--kind-ink,#6f5b42);
  box-shadow:0 1px 3px rgba(80,55,30,.12)}
.sl-acard-name{font-size:10.5px;font-weight:700;color:#4a3b2a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:0 1px}
.sl-acard-times{font-size:8.5px;color:#a08a68;letter-spacing:.02em;padding:0 1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sl-acard.sl-owned .sl-acard-times{color:#7c8c5b;font-weight:700}
.sl-acard.sl-locked{border-style:dashed;background:linear-gradient(180deg,#fbf8f0,#f5efe2);box-shadow:none}
.sl-acard.sl-locked .sl-acard-art{filter:grayscale(1) brightness(.62) contrast(.85);opacity:.55}
.sl-acard.sl-locked .sl-acard-name{color:#9a8b74}
.sl-acard.sl-locked .sl-acard-rar,
.sl-acard.sl-locked .sl-acard-kind{opacity:.6}
.sl-card-focus{display:flex;align-items:flex-start;gap:16px;flex-wrap:wrap;padding:2px 2px 3px;animation:sl-fade-in .18s ease-out both}
.sl-card-focus-art{position:relative;flex:0 0 250px;max-width:100%;border-radius:8px;overflow:hidden;background:#efe3c9;
  border:1px solid #e2d2b5;box-shadow:0 9px 20px rgba(80,55,30,.2);aspect-ratio:4/3}
.sl-card-focus-img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}
.sl-card-focus-emoji{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:44px;line-height:1;
  background:radial-gradient(80% 80% at 40% 30%,#f6ead2,#e7d4b2);color:#8f7857}
.sl-card-focus-art.sl-locked{filter:grayscale(1) brightness(.64) contrast(.86);opacity:.7}
.sl-card-focus-info{flex:1 1 220px;min-width:0;display:flex;flex-direction:column;gap:3px;padding-top:2px}
.sl-card-focus-tags{display:flex;align-items:center;flex-wrap:wrap;gap:5px;margin-bottom:1px}
.sl-card-focus-rar{display:inline-flex;align-items:center;height:20px;padding:0 8px;border-radius:99px;
  font-size:9px;font-weight:800;letter-spacing:.05em;background:var(--rar-bg,#f5edda);border:1px solid var(--rar,#e2d2b5);color:var(--rar-ink,#8a6d45)}
.sl-card-focus-kind{display:inline-flex;align-items:center;height:20px;padding:0 8px;border-radius:99px;
  font-size:9px;font-weight:800;letter-spacing:.04em;background:var(--kind-bg,#f5edda);border:1px solid var(--kind-bd,#e2d2b5);color:var(--kind-ink,#6f5b42)}
.sl-card-focus-name{font-family:"Songti SC","STSong","SimSun",serif;font-size:22px;font-weight:800;color:#3f3428;letter-spacing:.04em;line-height:1.3}
.sl-card-focus-sub{font-size:10.5px;color:#8a7659;letter-spacing:.04em}
.sl-card-focus-line{margin:4px 0 0;font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC","SimSun",serif;font-size:14px;line-height:1.75;color:#5a472f}
.sl-card-focus-line.sl-muted{color:#a08a68;font-family:"Microsoft YaHei UI","Segoe UI",sans-serif;font-size:11px}
.sl-card-focus-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-top:10px;padding-top:8px;
  border-top:1px dashed rgba(176,146,102,.42)}
.sl-card-focus-times{font-size:10.5px;color:#7c6c54;font-weight:700;letter-spacing:.02em}

/* ───────────── V4：旅行小院世界 ───────────── */
.sl-world{display:flex;flex-direction:column;align-items:stretch;gap:6px;width:100%;max-width:600px;margin:0 auto;padding:0 0 2px}
.sl-world-top{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:26px;padding:0 2px}
.sl-world-say{display:flex;align-items:center;gap:6px;min-width:0;flex:1 1 auto;background:rgba(255,253,246,.94);border:1px solid rgba(176,146,102,.36);border-radius:999px;padding:5px 12px;font-size:12px;line-height:1.5;color:#5a472f;box-shadow:0 2px 6px rgba(90,70,40,.06)}
.sl-world-say > span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sl-world-dot{flex:0 0 auto;width:6px;height:6px;border-radius:50%;background:#e3a55a;box-shadow:0 0 0 3px rgba(227,165,90,.16);animation:sl-world-pulse 2.2s ease-in-out infinite}
@keyframes sl-world-pulse{0%,100%{transform:scale(1);opacity:.85}50%{transform:scale(1.25);opacity:1}}
.sl-world-chip{flex:0 0 auto;font-size:11px;font-weight:700;letter-spacing:.06em;color:#7a6240;background:rgba(255,250,238,.88);border:1px solid rgba(176,146,102,.34);border-radius:999px;padding:4px 10px;white-space:nowrap}
.sl-world-stage{position:relative;width:100%;max-width:560px;margin:0 auto;aspect-ratio:760/560;border-radius:16px;overflow:hidden;background:#f6e7c8;border:1px solid rgba(176,146,102,.5);box-shadow:0 10px 26px rgba(70,52,24,.16),0 1px 0 rgba(255,255,255,.6) inset}
.sl-world-stage .tg-stagewrap{position:absolute;inset:0}
.sl-stage-fallback{position:absolute;inset:0;overflow:hidden;background:#f6e7c8}
.sl-stage-bg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}
.sl-stage-bg-fallback{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:64px;background:linear-gradient(160deg,#f8efd9,#e8dcc0)}
.sl-pig-fallback{position:absolute;left:50%;bottom:8%;transform:translateX(-50%);font-size:58px;line-height:1;filter:drop-shadow(0 6px 6px rgba(80,60,30,.18));pointer-events:none}
.sl-world-hots{position:absolute;inset:0;z-index:6;pointer-events:none}
.sl-world .sl-hot-fallback,.sl-world .tg-hots .sl-hot-fallback{margin:0;padding:0;border:0;background:transparent;border-radius:10px;cursor:pointer;pointer-events:auto;z-index:7}
.sl-world .sl-hot-fallback:focus-visible{outline:2px dashed rgba(255,244,208,.95);outline-offset:2px}
/* V4 发现性：标准热点标签常显成小药丸（不再只能靠猜）；摸猪仍以短句/悬停提示。 */
.sl-world .tg-hot:not(.sl-hot-shark) .tg-hot-tag,
.sl-world .sl-hot-fallback:not(.sl-hot-shark) .tg-hot-tag{opacity:.94;transform:translate(-50%,-6px);background:rgba(255,253,246,.92);border:1px solid rgba(176,146,102,.36);color:#6b5335;font-size:10.5px;font-weight:700;padding:3px 8px;box-shadow:0 2px 6px rgba(90,70,40,.12);transition:opacity .14s,background .14s,border-color .14s}
.sl-world .tg-hot:hover .tg-hot-tag,.sl-world .tg-hot:focus-visible .tg-hot-tag,.sl-world .tg-hot.on .tg-hot-tag,
.sl-world .sl-hot-fallback:hover .tg-hot-tag,.sl-world .sl-hot-fallback:focus-visible .tg-hot-tag,.sl-world .sl-hot-fallback.sl-on .tg-hot-tag{opacity:1;background:rgba(255,253,246,.99);border-color:rgba(176,146,102,.62)}
.sl-world .sl-hot-fallback.sl-hot-shark .tg-hot-tag{opacity:0}
.sl-world .sl-hot-fallback.sl-hot-shark:hover .tg-hot-tag,.sl-world .sl-hot-fallback.sl-hot-shark:focus-visible .tg-hot-tag,.sl-world .sl-hot-fallback.sl-hot-shark.sl-on .tg-hot-tag{opacity:1}
/* 玄关小架子：标一个「玄关」小签 + 木质搁板 + 最多 3 件摆出的物件；不挡热点。 */
.sl-world-decor{position:absolute;left:3%;top:3%;z-index:4;display:flex;align-items:flex-start;gap:4px;width:max-content;max-width:48%;pointer-events:none}
.sl-world-decor-label{flex:0 0 auto;margin-top:2px;font-size:9px;font-weight:700;letter-spacing:.1em;color:#8a7659;background:rgba(255,250,238,.92);border:1px solid rgba(176,146,102,.34);border-radius:6px;padding:2px 5px;box-shadow:0 2px 5px rgba(90,70,40,.08)}
.sl-world-decor .sl-decor{align-self:auto;display:flex;flex-direction:column;gap:0;width:auto;max-width:none;margin:0;padding:5px 6px 3px;border-radius:10px;border:1px solid rgba(170,140,96,.44);background:linear-gradient(180deg,rgba(255,252,245,.94),rgba(247,238,220,.96));box-shadow:0 5px 14px rgba(92,66,32,.18),0 1px 0 rgba(255,255,255,.75) inset;animation:none}
.sl-world-decor .sl-decor-board{display:flex;align-items:flex-end;flex-wrap:nowrap;gap:5px;max-width:none;padding:0 1px 4px;background:transparent;border:0;box-shadow:none;border-radius:0}
.sl-world-decor .sl-decor-item{flex:0 0 auto;width:30px;height:30px;border-radius:7px;box-shadow:0 2px 4px rgba(70,52,24,.16)}
.sl-world-decor .sl-decor-img{width:100%;height:100%;object-fit:contain}
.sl-world-decor .sl-decor-emoji{font-size:16px}
.sl-world-decor .sl-decor-ledge{display:block;height:4px;margin:0 -5px;border-radius:0 0 3px 3px;background:linear-gradient(180deg,#c9a375,#a67e54);box-shadow:0 2px 4px rgba(70,45,20,.22),0 1px 0 rgba(255,240,215,.35) inset}
.sl-world-objs{position:absolute;inset:0;z-index:7;pointer-events:none}
.sl-obj-hot{position:absolute;display:flex;align-items:center;justify-content:center;border:0;background:transparent;padding:0;cursor:pointer;pointer-events:auto;border-radius:14px;transition:filter .15s}
.sl-obj-hot:hover{filter:brightness(1.05)}
.sl-obj-hot:focus-visible{outline:2px dashed rgba(255,244,208,.95);outline-offset:3px}
.sl-obj-hot:disabled{cursor:default;opacity:.78}
.sl-obj-art{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;display:block;filter:drop-shadow(0 5px 5px rgba(70,50,25,.24));pointer-events:none}
.sl-obj-emoji{display:flex;align-items:center;justify-content:center;width:100%;height:100%;font-size:30px;line-height:1;filter:drop-shadow(0 4px 4px rgba(70,50,25,.2))}
.sl-obj-tag{position:absolute;left:50%;bottom:100%;transform:translate(-50%,-2px);white-space:nowrap;background:rgba(255,253,246,.97);border:1px solid rgba(176,146,102,.45);border-radius:999px;color:#5a472f;font-size:10.5px;font-weight:700;padding:2px 8px;opacity:0;transition:opacity .14s;pointer-events:none;box-shadow:0 2px 6px rgba(90,70,40,.12)}
.sl-obj-hot:hover .sl-obj-tag,.sl-obj-hot:focus-visible .sl-obj-tag,.sl-obj-hot.sl-obj-labelled .sl-obj-tag{opacity:1}
.sl-obj-hot.sl-obj-ghost{border-radius:12px}
.sl-obj-hot.sl-obj-ghost .sl-obj-tag{opacity:0}
.sl-obj-hot.sl-obj-ghost:hover .sl-obj-tag,.sl-obj-hot.sl-obj-ghost:focus-visible .sl-obj-tag{opacity:1}
.sl-obj-hot.sl-obj-busy{animation:sl-obj-pulse 1s ease-in-out infinite}
@keyframes sl-obj-pulse{0%,100%{transform:translate(-50%,-50%) scale(1)}50%{transform:translate(-50%,-50%) scale(1.06)}}
/* 状态/热点类：让世界根与热点的状态类都有明确规则，也方便自动截图定位。 */
.sl-world-home .sl-world-chip{color:#7a6240}
.sl-world-return .sl-world-chip{color:#a35d3d;border-color:rgba(200,130,80,.42);background:rgba(255,246,236,.92)}
.sl-world-away .sl-world-chip{color:#5f7890;border-color:rgba(120,150,180,.42);background:rgba(246,250,255,.9)}
.sl-place-room .sl-world-stage,.sl-place-yard .sl-world-stage,.sl-place-train .sl-world-stage,.sl-place-city .sl-world-stage{background-color:#f6e7c8}
.sl-world-away .sl-world-stage{border-color:rgba(127,169,196,.58)}
.sl-world-return .sl-world-stage{border-color:rgba(217,179,92,.68)}
.sl-hot{cursor:pointer}
.sl-hot-door,.sl-hot-map,.sl-hot-photo,.sl-hot-bag,.sl-hot-passport,.sl-hot-gate,.sl-hot-pond,.sl-hot-tree,.sl-hot-window,.sl-hot-postbox,.sl-hot-clover,.sl-hot-parcel,.sl-hot-postcard,.sl-hot-view,.sl-hot-shark{cursor:pointer;border-radius:10px}
.sl-hot-gate,.sl-hot-bag{border-radius:14px}
.sl-world-tools{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:24px;padding:0 4px}
.sl-world-tool{display:inline-flex;align-items:center;gap:4px;border:1px solid rgba(176,146,102,.42);background:rgba(255,252,244,.92);color:#6b5335;border-radius:999px;padding:4px 11px;font-size:11px;font-weight:700;cursor:pointer;box-shadow:0 2px 5px rgba(90,70,40,.06);transition:background .14s,border-color .14s,transform .14s}
.sl-world-tool:hover{background:#fffdf6;border-color:rgba(176,146,102,.72);transform:translateY(-1px)}
.sl-world-tool:focus-visible{outline:2px dashed rgba(111,131,102,.6);outline-offset:2px}
.sl-world-tip{font-size:10.5px;color:#9a8768;letter-spacing:.02em;margin-left:auto}
.sl-basket-veil{z-index:44}
.sl-basket-sheet{position:relative;width:min(600px,100%);max-height:100%;overflow-y:auto;padding:12px 12px 10px;border-radius:16px;background:linear-gradient(180deg,rgba(255,253,246,.99),rgba(250,244,230,.99));border:1px solid rgba(176,146,102,.55);box-shadow:0 20px 46px rgba(45,32,16,.36);animation:sl-paper-in .26s cubic-bezier(.2,.9,.3,1.05) both}
.sl-basket-sheet .sl-veil-close{position:absolute;top:8px;right:8px;z-index:3}
.sl-basket-sheet .sl-door{margin:0;border:0;background:transparent;box-shadow:none;padding:6px 2px 2px}
.sl-basket-foot{display:flex;justify-content:flex-end;margin-top:8px;padding-top:8px;border-top:1px dashed rgba(176,146,102,.36)}
.sl-story-veil{z-index:45}
.sl-story-sheet{position:relative;width:min(640px,100%);max-height:100%;overflow-y:auto;padding:10px;border-radius:16px;background:linear-gradient(180deg,rgba(255,253,246,.99),rgba(250,244,230,.99));border:1px solid rgba(176,146,102,.55);box-shadow:0 20px 46px rgba(45,32,16,.36);animation:sl-paper-in .26s cubic-bezier(.2,.9,.3,1.05) both}
.sl-story-sheet .sl-veil-close{position:absolute;top:9px;right:9px;z-index:5}
.sl-story-sheet .sl-story{background:transparent;border:0;box-shadow:none;padding:6px 8px 6px;animation:none}
.sl-postcard-veil{z-index:46}
.sl-postcard{position:relative}

@media (max-width: 520px){
  .sl-world-top{flex-wrap:wrap;gap:4px}
  .sl-world-say{font-size:11px;padding:4px 9px;flex-basis:100%}
  .sl-world-chip{font-size:10px;padding:3px 8px}
  .sl-world-decor{left:2%;top:3%;max-width:58%;gap:2px}
  .sl-world-decor-label{font-size:8px;padding:1px 4px;margin-top:1px}
  .sl-world-decor .sl-decor{padding:4px 4px 2px}
  .sl-world-decor .sl-decor-board{gap:3px;padding:0 0 3px}
  .sl-world-decor .sl-decor-item{width:24px;height:24px}
  .sl-world-tip{display:none}
  .sl-world-tool{padding:3px 9px;font-size:10px}
  .sl-story-sheet,.sl-basket-sheet{padding:8px}
  .sl-obj-tag{font-size:9.5px;padding:1px 6px}
  .sl-titlecard{max-width:100%}
  .sl-photo-wrap{flex-basis:100%}
  .sl-story-main{flex-basis:100%}
  .sl-parcel{justify-content:center;text-align:center}
  .sl-parcel-info{flex-basis:100%}
  .sl-parcel-actions{justify-content:center}
  .sl-env-postmark{display:none}
  .sl-hint > span:last-child{white-space:normal}
  .sl-tab{padding:0 9px}
  .sl-post-feature-name{font-size:21px}
  .sl-post-feature-card{flex-basis:100px}
  .sl-ritual-sheet{width:100%}
  .sl-flip-grid-ten{grid-template-columns:repeat(2,minmax(0,1fr))}
  .sl-flip-grid-single{grid-template-columns:minmax(0,260px)}
  .sl-flip-card.sl-flip-single{width:min(260px,100%)}
  .sl-seal-wax{width:44px;height:44px;margin:-22px 0 0 -22px}
  .sl-seal-wax::after{font-size:17px}
  .sl-album-grid{grid-template-columns:repeat(auto-fill,minmax(96px,1fr))}
  .sl-card-focus-art{flex-basis:100%}
  .sl-card-focus-info{flex-basis:100%}
  .sl-filter-label{flex-basis:100%;margin-bottom:1px}
  .sl-decor{align-self:flex-end}
}
@media (prefers-reduced-motion: reduce){
  .sl-root *{animation-duration:.001ms!important;animation-iteration-count:1!important;animation-delay:0s!important;transition-duration:.001ms!important;transition-delay:0s!important}
}
`;

    // ═══════════════════════════════════════════════════════════════════════
    // 猪猪食堂 V4 · 外显层
    //   · 手绘小店底图 + 前景柜台分层（同一张图二次裁切，角色真的站在柜台后面）
    //   · 站在柜台后卖东西的「奶蛙厨师」：4 款样式（黏土 3D / 手绘绘本 / 扁平贴纸 / Q 版手绘），可换装
    //   · 「饿晕/好饿/好渴/好饱」是鲨猪的状态，只做状态提醒（徽章 + 气泡 + 场景调色），不画在厨师脸上
    //   · 12 道菜全部可翻看（图鉴/菜单），木牌只挂「当前有货」的
    //   · 食材主视觉沿用旧 12 张实拍产品抠图（/pic/<key>.png，用户指定）；V4 手绘贴纸作兜底
    //   · 详情卡、转盘、空店、升级/离线提示统一到同一套暖木+奶油纸语言
    //   · 独立 <style>（晚于 PANEL_CSS 注入），旧像素皮肤规则一律被覆盖
    // ═══════════════════════════════════════════════════════════════════════

    // 截图/本地夹具可注入 window.__spgCanteenArtBase 指向 assets/canteen（生产走宿主路由）。
    const CANTEEN_ART_BASE = (typeof window !== 'undefined' && window.__spgCanteenArtBase)
      ? String(window.__spgCanteenArtBase).replace(/\/+$/, '')
      : API + '/canteen/art';
    const CANTEEN_BG_URL = CANTEEN_ART_BASE + '/bg-dusk.jpg?v=4';

    // 奶蛙厨师：用户 2026-12-15 指定用「奶蛙」形象做厨师（不是鲨猪，也不是上一版厨师猪）。
    // 4 款样式都来自同一张奶蛙参考图（design/canteen/refs/naiwa.png）；build-chef.py 抠图后
    // 统一对齐到 520×600 画布（底边对齐），换装时不会跳位。默认 clay（最接近原图的黏土 3D）。
    const CANTEEN_CHEF_STYLES = Object.freeze([
      { id: 'clay', label: '黏土 3D' },
      { id: 'ink', label: '手绘绘本' },
      { id: 'flat', label: '扁平贴纸' },
      { id: 'chibi', label: 'Q 版手绘' },
    ]);
    const canteenChefUrl = (style) => CANTEEN_ART_BASE + '/chef/'
      + (CANTEEN_CHEF_STYLES.some((s) => s.id === style) ? style : 'clay') + '.webp?v=2';
    // V4.1 旧进程的白名单只认 ok|faint|hungry|thirsty|full；为 4 款样式各留一个旧名别名，
    // 这样「服务端还没 reload、页面先刷新」时连换装也能完整工作（见 build-chef.py 的 LEGACY）。
    const LEGACY_CHEF_ALIAS = Object.freeze({ clay: 'ok', ink: 'faint', flat: 'hungry', chibi: 'thirsty' });
    const legacyChefUrl = (style) => CANTEEN_ART_BASE + '/chef/' + (LEGACY_CHEF_ALIAS[style] || 'ok') + '.webp?v=2';

    // 旧存档 / 测试夹具的 catalog 没有 desc：前端兜底一份，与 core/economy.js 的 desc 同文。
    const CANTEEN_FLAVOR = Object.freeze({
      'snack.corn': '烤得焦香，咬下去会爆汁。',
      'snack.jianbing': '刷了两遍酱，芝麻掉了一桌。',
      'snack.noodle': '深夜的坏主意，但真的香。',
      'snack.chips': '咔嚓一声，烦恼少一半。',
      'snack.rice': '外婆灶台上的味道，油亮亮一碗。',
      'snack.chicken': '麻到舌头跳舞，还是停不下筷子。',
      'snack.hotpot': '咕嘟咕嘟，什么都能往里涮。',
      'drink.water': '最不起眼，却最解渴。',
      'drink.tea': '不甜，但回甘很长。',
      'drink.mangopomelo': '芒果和西柚，夏天装在杯子里。',
      'drink.chagee': '奶香很轻，茶味很稳。',
      'drink.luckin': '今天的续命水，冰块还没化。',
    });

    // 鲨猪的状态 → 气泡文案（不是厨师自己的状态；厨师奶蛙始终开开心心卖东西）。
    // 文案明确写「鲨猪」，避免把饿晕/吃撑画到厨师身上；ok 不冒泡；full 不催喂（仍允许喂）。
    const CANTEEN_MOOD_SAY = Object.freeze({
      faint: { text: '鲨猪饿晕了…', action: '点一份吃的 ›', pick: 'snack' },
      hungry: { text: '鲨猪肚子咕咕叫…', action: '点一份吃的 ›', pick: 'snack' },
      thirsty: { text: '鲨猪好渴呀…', action: '点一份喝的 ›', pick: 'drink' },
      full: { text: '鲨猪吃不下啦', action: '', pick: '' },
    });

    /** 木牌两行排字：2 字一行；3 字 2+1；4 字 2+2；更长的按 2 字折行。 */
    function canteenNameLines(name) {
      const chars = Array.from(String(name || ''));
      if (chars.length <= 2) return [chars.join('')];
      const out = [];
      for (let i = 0; i < chars.length; i += 2) out.push(chars.slice(i, i + 2).join(''));
      return out.slice(0, 2);
    }

    /**
     * 奶蛙厨师（手绘/3D 位图，4 款样式）：
     *   style = clay | ink | flat | chibi —— 换 assets/canteen/chef/<style>.webp，用户可点「换装」切换
     *   bite = true 时（食物飞行叠层正在演）做一下「啊呜」的缩放/前倾；图仍是当前样式。
     * 它是用户指定的「奶蛙」：黄色圆身、大绿眼、奶油肚皮，戴厨师帽/围裙、举木勺/端小盘菜，站柜台后卖东西。
     * 它不承载鲨猪的饿晕/吃撑状态；4 款共用 520×600 画布、底边对齐，换装不跳位；挂载时预加载。
     * 兼容旧进程：V4.1 服务端的白名单只认 `ok|faint|hungry|thirsty|full`；客户端先请求当前样式，
     * 404 时退到对应的旧名别名（clay→ok / ink→faint / flat→hungry / chibi→thirsty），
     * 所以「服务端还没 reload、页面先刷新」时不仅不丢厨师，连换装也能完整工作。
     */
    function CanteenChef(props) {
      const style = (props && props.style) || 'clay';
      // 0=当前样式；1=旧服务端兼容别名 ok.webp；2=都失败（保持 clay，避免反复重建）
      const [fb, setFb] = React.useState(0);
      React.useEffect(() => {
        setFb(0);
      }, [style]);
      React.useEffect(() => {
        CANTEEN_CHEF_STYLES.forEach((s) => {
          const im = new Image();
          im.src = canteenChefUrl(s.id);
        });
      }, []);
      const src = fb === 0
        ? canteenChefUrl(style)
        : (fb === 1 ? legacyChefUrl(style) : canteenChefUrl('clay'));
      return h('img', {
        className: 'spg-chef-img',
        src,
        alt: '',
        draggable: false,
        onError: () => setFb((v) => (v < 2 ? v + 1 : 2)),
      });
    }

    const CANTEEN_V4_CSS = `
/* ══════════════ 猪猪食堂 V4：暖木小店 + 手绘主厨 ══════════════ */
.spg.spg-pixel{
  height:500px;border:2px solid #2b1a0e;border-radius:14px;background:#2a1b10;
  box-shadow:0 22px 44px rgba(0,0,0,.55),0 4px 0 rgba(22,12,6,.5),inset 0 0 0 2px rgba(255,224,180,.2);
  padding:0;overflow:hidden;position:fixed;color:#3a2410}

/* —— 顶部木梁（标题 / 两条状态 / 三枚页签）—— */
.spg.spg-pixel .spg-top{
  position:absolute;left:0;right:0;top:0;height:92px;z-index:20;padding:4px 10px 0;
  display:flex;flex-direction:column;gap:3px;box-sizing:border-box;pointer-events:auto;
  background:
    radial-gradient(120% 140% at 50% -40%,rgba(255,214,150,.25),transparent 55%),
    repeating-linear-gradient(180deg,rgba(0,0,0,.10) 0 1px,transparent 1px 7px),
    linear-gradient(180deg,#7a4f2c,#5c3820 58%,#452714);
  border-bottom:2px solid #24150b;
  box-shadow:inset 0 1px 0 #a8713e,0 4px 14px rgba(0,0,0,.4)}
.spg.spg-pixel .spg-top .spg-head{
  position:relative;left:auto;right:auto;top:auto;margin:0;padding:0;height:31px;flex:0 0 31px;
  background:none;clip-path:none;box-shadow:none;border:0;display:flex;align-items:center;justify-content:space-between;
  border-bottom:0}
.spg.spg-pixel .spg-top .spg-title{
  color:#ffecc8;font-size:14px;letter-spacing:1.4px;gap:7px;text-shadow:1px 1px 0 #2a160a;font-weight:900}
.spg.spg-pixel .spg-top .spg-title .spg-dot{
  width:23px;height:23px;border-radius:8px;font-size:12px;
  background:linear-gradient(180deg,#f9b66d,#e8792b);border:1.5px solid #2a160a;
  box-shadow:inset 0 1px 0 rgba(255,255,255,.55),0 1px 0 rgba(0,0,0,.35)}
.spg.spg-pixel .spg-top .spg-headright{gap:4px}
.spg.spg-pixel .spg-top .spg-badge{
  height:19px;padding:0 6px;border-radius:4px;font-size:9.5px;letter-spacing:.2px;
  background:linear-gradient(180deg,#fff6e4,#efdcbd);border:1.5px solid #3f2712;color:#4a2c14;
  text-shadow:none;box-shadow:inset 0 -2px 0 rgba(120,80,40,.22),0 1px 0 rgba(0,0,0,.35);
  display:inline-flex;align-items:center;gap:3px;font-weight:900}
.spg.spg-pixel .spg-top .spg-badge.spg-mood{color:#fff;border-color:#2b1a0e;text-shadow:0 1px 1px rgba(40,20,0,.45)}
.spg.spg-pixel .spg-top .spg-mood-full{background:linear-gradient(180deg,#f3a64f,#cf6a1c)}
.spg.spg-pixel .spg-top .spg-mood-hungry{background:linear-gradient(180deg,#ffe07c,#e0ad25);color:#4a3208;text-shadow:0 1px 0 rgba(255,255,255,.45)}
.spg.spg-pixel .spg-top .spg-mood-thirsty{background:linear-gradient(180deg,#82c9ef,#3888bd)}
.spg.spg-pixel .spg-top .spg-mood-faint{background:linear-gradient(180deg,#c0b0da,#7b6899)}
.spg.spg-pixel .spg-top .spg-pin,
.spg.spg-pixel .spg-top .spg-dnd,
.spg.spg-pixel .spg-top .spg-close{
  width:23px;height:23px;border-radius:5px;border:1.5px solid #24150b;margin:0;padding:0;
  background:linear-gradient(180deg,#d9b57e,#b78d55);
  box-shadow:inset 0 1px 0 rgba(255,240,210,.6),0 1.5px 0 #2a160a;color:#3a2113}
.spg.spg-pixel .spg-top .spg-pin.on,
.spg.spg-pixel .spg-top .spg-dnd.on{background:linear-gradient(180deg,#ffd98a,#e8a63c)}
.spg.spg-pixel .spg-top .spg-close:hover,
.spg.spg-pixel .spg-top .spg-pin:hover,
.spg.spg-pixel .spg-top .spg-dnd:hover{filter:brightness(1.07)}

/* 两条状态：挂在木梁下的深色小木牌 */
.spg.spg-pixel .spg-top .spg-gauges{
  position:relative;left:auto;right:auto;top:auto;display:flex;flex-direction:row;gap:7px;
  height:27px;flex:0 0 27px;z-index:auto;padding:0 1px}
.spg.spg-pixel .spg-top .spg-stat{
  flex:1 1 0;min-width:0;margin:0;padding:2px 6px 3px;border:1.5px solid #1a0e07;border-radius:6px;
  background:linear-gradient(180deg,rgba(34,20,11,.95),rgba(22,12,6,.95));
  box-shadow:inset 0 1px 0 rgba(255,214,170,.22),0 1px 0 rgba(0,0,0,.35);box-sizing:border-box}
.spg.spg-pixel .spg-top .spg-stat-top{
  color:#f4dcb4;font-size:10px;line-height:12px;margin-bottom:2px;text-shadow:1px 1px 0 #1e120a;font-weight:800}
.spg.spg-pixel .spg-top .spg-stat-top span{gap:3px}
.spg.spg-pixel .spg-top .spg-stat-top b{color:#fff6e2;font-size:11px;font-variant-numeric:tabular-nums}
.spg.spg-pixel .spg-top .spg-track{
  height:5px;border-radius:99px;background:#120a05;border:1px solid #5a3a1e;margin-top:1px;
  box-shadow:inset 0 1px 0 rgba(0,0,0,.75);overflow:hidden}
.spg.spg-pixel .spg-top .spg-fill{border-radius:99px;box-shadow:none}
.spg.spg-pixel .spg-top .spg-fill.food{background:linear-gradient(90deg,#ffb35f,#e8792b)}
.spg.spg-pixel .spg-top .spg-fill.drink{background:linear-gradient(90deg,#7cc8f2,#2f7fc4)}
.spg.spg-pixel .spg-top .spg-eta{display:none}

/* 三枚木牌页签 */
.spg.spg-pixel .spg-top .spg-tabs{
  position:relative;left:auto;right:auto;top:auto;margin:0;height:23px;flex:0 0 23px;
  display:flex;gap:5px;justify-content:stretch;pointer-events:auto;z-index:auto}
.spg.spg-pixel .spg-top .spg-tab{
  flex:1 1 0;width:auto;min-width:0;height:23px;padding:0 6px;border-radius:6px 6px 0 0;
  border:1.5px solid #24150b;border-bottom:0;justify-content:center;gap:4px;
  font-size:10px;font-weight:900;letter-spacing:1.2px;color:#d8b987;
  background:linear-gradient(180deg,#4c2d18,#3a2113);
  box-shadow:inset 0 1px 0 rgba(255,220,170,.18);box-sizing:border-box}
.spg.spg-pixel .spg-top .spg-tab.on{
  color:#3a2410;background:linear-gradient(180deg,#fbecc8,#e7cc98);border-color:#8d6a3a;
  box-shadow:inset 0 1px 0 #fff8e8,0 -1px 0 rgba(0,0,0,.18)}
.spg.spg-pixel .spg-top .spg-tab:hover{filter:brightness(1.08)}
.spg.spg-pixel .spg-top .spg-tab-badge{background:#c0392b;border-color:#7a1f16;color:#fff}

/* —— 场景底板 —— */
.spg.spg-pixel .spg-scene{
  position:absolute;inset:0;z-index:0;margin:0;height:auto;border:0;border-radius:0;box-shadow:none;
  overflow:hidden;background:
    radial-gradient(120% 80% at 50% 0%,#6b4428,#3a2416 58%,#24150c);
  image-rendering:auto;isolation:isolate}
.spg.spg-pixel .spg-scene .spg-bg,
.spg.spg-pixel .spg-scene .spg-counterfg{
  position:absolute;inset:0;background-size:100% 100%;background-position:center center;background-repeat:no-repeat;pointer-events:none}
.spg.spg-pixel .spg-scene .spg-bg{z-index:0;transition:filter .5s ease}
.spg.spg-pixel .spg-scene.mood-faint .spg-bg{filter:saturate(.82) brightness(.93)}
.spg.spg-pixel .spg-scene.mood-hungry .spg-bg{filter:saturate(.94) brightness(.98)}
.spg.spg-pixel .spg-scene.mood-thirsty .spg-bg{filter:saturate(.9) brightness(.97)}
.spg.spg-pixel .spg-scene:after{display:none}
.spg.spg-pixel .spg-scene .spg-counterfg{
  z-index:6;clip-path:inset(var(--spg-counter-y,309px) 0 0 0);-webkit-clip-path:inset(var(--spg-counter-y,309px) 0 0 0)}
.spg.spg-pixel .spg-scene .spg-counterfg:after{
  content:"";position:absolute;left:0;right:0;top:var(--spg-counter-y,309px);height:3px;
  background:linear-gradient(180deg,rgba(255,236,200,.62),rgba(80,48,22,.6));
  box-shadow:0 2px 6px rgba(20,10,4,.35)}
.spg.spg-pixel .spg-scene .spg-vignette{
  position:absolute;inset:0;z-index:3;pointer-events:none;
  background:
    radial-gradient(118% 74% at 50% 42%,transparent 48%,rgba(18,10,5,.34) 100%),
    linear-gradient(180deg,rgba(24,13,6,.42) 0,rgba(24,13,6,0) 16%),
    linear-gradient(0deg,rgba(12,7,3,.62) 0,rgba(12,7,3,0) 24%)}
.spg.spg-pixel .spg-scene .spg-ambient{position:absolute;inset:0;z-index:5;pointer-events:none;overflow:hidden}
.spg.spg-pixel .spg-scene .spg-ambient:before,
.spg.spg-pixel .spg-scene .spg-ambient:after{
  content:"";position:absolute;top:84px;width:130px;height:150px;pointer-events:none;filter:blur(3px);
  background:radial-gradient(ellipse at 50% 22%,rgba(255,208,136,.34),rgba(255,190,100,.1) 44%,transparent 72%);
  animation:spgLamp 5.6s ease-in-out infinite}
.spg.spg-pixel .spg-scene .spg-ambient:before{left:-44px}
.spg.spg-pixel .spg-scene .spg-ambient:after{right:-44px;animation-delay:1.8s}
@keyframes spgLamp{0%,100%{opacity:.5}50%{opacity:1}}
.spg.spg-pixel .spg-scene .spg-ambient i{
  position:absolute;width:4px;height:4px;border-radius:50%;background:#ffe6ae;
  box-shadow:0 0 9px 3px rgba(255,204,128,.6);opacity:.3;animation:spgTwinkle 4.6s ease-in-out infinite}
.spg.spg-pixel .spg-scene .spg-ambient i.stm{
  left:calc(50% - 10px);top:calc(var(--spg-counter-y,309px) - 20px);width:10px;height:10px;border-radius:50%;
  background:radial-gradient(circle,rgba(255,246,225,.55),rgba(255,246,225,0) 70%);
  box-shadow:none;opacity:0;filter:blur(1.5px);animation:spgSteam 5.2s ease-out infinite}
.spg.spg-pixel .spg-scene .spg-ambient i.stm:nth-child(6){left:calc(50% + 4px);animation-delay:1.2s}
.spg.spg-pixel .spg-scene .spg-ambient i.stm:nth-child(7){left:calc(50% + 20px);animation-delay:2.5s}
@keyframes spgSteam{0%{opacity:0;transform:translateY(0) scale(.6)}20%{opacity:.72}100%{opacity:0;transform:translateY(-38px) scale(1.9)}}
.spg.spg-pixel .spg-scene .spg-ambient i:nth-child(1){left:16%;top:25%;animation-delay:.2s}
.spg.spg-pixel .spg-scene .spg-ambient i:nth-child(2){left:83%;top:34%;animation-delay:1.4s}
.spg.spg-pixel .spg-scene .spg-ambient i:nth-child(3){left:72%;top:20%;animation-delay:2.3s;width:3px;height:3px}
.spg.spg-pixel .spg-scene .spg-ambient i:nth-child(4){left:28%;top:44%;animation-delay:3.1s;width:3px;height:3px}
.spg.spg-pixel .spg-scene .spg-ambient i:nth-child(5){left:50%;top:18%;animation-delay:.8s;width:3px;height:3px}
@keyframes spgTwinkle{0%,100%{opacity:.18;transform:scale(.8)}50%{opacity:.92;transform:scale(1.25)}}

/* 奶蛙厨师（4 款样式共用 520×600 画布、底边对齐；换装不跳位） */
.spg.spg-pixel .spg-chef{
  position:absolute;left:50%;bottom:calc(100% - var(--spg-counter-y,309px) - 14px);
  transform:translateX(-50%);z-index:4;pointer-events:none;
  transition:transform .35s ease,filter .35s ease}
.spg.spg-pixel .spg-chef:before{
  content:"";position:absolute;left:50%;top:44%;width:128%;height:74%;transform:translate(-50%,-50%);
  border-radius:50%;pointer-events:none;z-index:-1;filter:blur(2px);
  background:radial-gradient(ellipse at 50% 50%,rgba(255,222,164,.34),rgba(255,200,120,.08) 55%,transparent 74%)}
.spg.spg-pixel .spg-chef .spg-chef-img{
  display:block;width:100%;height:100%;object-fit:contain;object-position:50% 100%;
  transform-origin:50% 100%;animation:spgChefBob 4.8s ease-in-out infinite;
  filter:drop-shadow(0 5px 6px rgba(20,10,4,.34))}
@keyframes spgChefBob{0%,100%{transform:translateY(0) rotate(0)}50%{transform:translateY(-2.2px) rotate(.35deg)}}
/* 厨师只负责卖东西；「饿晕/好饿/好渴/好饱」是鲨猪的状态，不画在厨师脸上 */
.spg.spg-pixel .spg-chef.bite .spg-chef-img{animation:spgChefBite .42s cubic-bezier(.2,.9,.3,1.4) both}
@keyframes spgChefBite{0%{transform:translateY(0) scale(1)}32%{transform:translateY(5px) scale(1.035,.97)}100%{transform:translateY(0) scale(1)}}

/* 鲨猪状态提醒气泡（不是厨师的心情；能点就直接选中对应食物） */
.spg.spg-pixel .spg-chefsay{
  position:absolute;left:calc(50% + 42px);top:132px;z-index:9;max-width:122px;
  padding:7px 9px 6px;border:1.5px solid #4a2c14;border-radius:9px;background:linear-gradient(180deg,#fffaf0,#f6e8cd);
  color:#3a2410;text-align:left;box-shadow:0 4px 10px rgba(20,10,4,.38),inset 0 1px 0 #fff;
  font-family:inherit;cursor:default;display:flex;flex-direction:column;gap:2px;align-items:flex-start;
  pointer-events:auto;animation:spgSayIn .28s cubic-bezier(.2,.9,.3,1.2) both}
.spg.spg-pixel .spg-chefsay:before{
  content:"";position:absolute;left:-7px;top:20px;width:11px;height:11px;background:#f8ecd6;
  border-left:1.5px solid #4a2c14;border-bottom:1.5px solid #4a2c14;transform:rotate(45deg);border-radius:0 0 0 2px}
.spg.spg-pixel .spg-chefsay.act{cursor:pointer;border-color:#8a5a2b}
.spg.spg-pixel .spg-chefsay.act:hover{filter:brightness(1.04);transform:translateY(-1px)}
.spg.spg-pixel .spg-chefsay-t{font-size:11px;font-weight:900;line-height:1.3;letter-spacing:.2px}
.spg.spg-pixel .spg-chefsay-a{font-size:9.5px;font-weight:900;color:#b0541a;line-height:1.2;letter-spacing:.2px}
@keyframes spgSayIn{from{opacity:0;transform:translateY(4px) scale(.94)}to{opacity:1;transform:none}}

/* 墙上的菜单入口 + 发饭票时间牌 */
.spg.spg-pixel .spg-allbtn{
  position:absolute;left:10px;top:96px;z-index:14;height:28px;padding:0 9px;border-radius:5px;
  border:1.5px solid #3a2414;background:linear-gradient(180deg,#fbf0d8,#e6cfa5);color:#3a2410;
  font-family:inherit;font-size:10px;font-weight:900;letter-spacing:.3px;cursor:pointer;pointer-events:auto;
  display:inline-flex;align-items:center;gap:4px;box-shadow:inset 0 1px 0 #fff,0 2px 0 rgba(20,10,4,.42);
  transition:filter .12s,transform .1s}
.spg.spg-pixel .spg-allbtn:hover{filter:brightness(1.05);transform:translateY(-1px)}
.spg.spg-pixel .spg-allbtn:active{transform:translateY(1px)}
.spg.spg-pixel .spg-allbtn b{font-weight:900;color:#a2531a;font-variant-numeric:tabular-nums}
.spg.spg-pixel .spg-allbtn .spg-allbtn-ico{display:inline-flex;color:#7a4a20}
.spg.spg-pixel .spg-meal-sign{
  position:absolute;right:10px;top:96px;bottom:auto;left:auto;transform:none;z-index:14;
  height:28px;padding:0 9px;display:inline-flex;align-items:center;gap:4px;border-radius:5px;
  background:linear-gradient(180deg,#e7c48c,#c9985a 64%,#ad7c42);border:1.5px solid #3a2414;
  box-shadow:inset 0 1px 0 #fff0d0,inset 0 -2px 0 rgba(74,47,24,.22),0 2px 0 rgba(20,10,4,.42);
  color:#3a2410;font-size:9.5px;font-weight:800;letter-spacing:.2px;white-space:nowrap}
.spg.spg-pixel .spg-meal-sign:before,
.spg.spg-pixel .spg-meal-sign:after{display:none}
.spg.spg-pixel .spg-meal-sign .spg-meal-ico{display:inline-flex;color:#7a3f1a}
.spg.spg-pixel .spg-meal-line{font-family:inherit;font-size:9.5px;line-height:1;color:#3a2410;white-space:nowrap;text-shadow:0 1px 0 rgba(255,236,200,.45)}

/* 墙面挂的「有货」木牌：贴在柜台正面，2 排；竖版大图 + 清晰 ×N 数量药丸 */
.spg.spg-pixel .spg-signs{
  position:absolute;left:0;right:0;top:var(--spg-counter-y,309px);bottom:50px;z-index:12;
  display:flex;flex-wrap:wrap;align-content:center;justify-content:center;gap:4px 4px;
  padding:2px 8px;margin:0;pointer-events:none;box-sizing:border-box}
.spg.spg-pixel .spg-sign{
  position:relative;width:50px;height:58px;flex:0 0 auto;padding:0;border:0;background:none;
  cursor:pointer;font-family:inherit;pointer-events:auto;border-radius:6px;
  transition:transform .13s cubic-bezier(.2,.9,.3,1.4),filter .12s;transform-origin:50% 100%}
.spg.spg-pixel .spg-sign:hover{transform:translateY(-2px);filter:brightness(1.05)}
.spg.spg-pixel .spg-sign:active{transform:translateY(0) scale(.97)}
.spg.spg-pixel .spg-sign .spg-sign-board{
  position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;
  width:100%;height:100%;box-sizing:border-box;padding:3px 2px 2px;border:1.5px solid #3a2414;border-radius:6px;
  background:
    radial-gradient(120% 80% at 50% 0%,rgba(255,238,200,.55),transparent 62%),
    linear-gradient(180deg,#efcf98,#cf9f60 58%,#b17e43);
  box-shadow:inset 0 1px 0 #ffedc8,inset 0 -2px 0 rgba(74,47,24,.22),0 2px 0 rgba(15,6,2,.58);
  overflow:visible}
.spg.spg-pixel .spg-sign .spg-sign-board:before{
  content:"";position:absolute;left:3px;bottom:2px;width:3px;height:3px;border-radius:50%;
  background:#5a3a1e;box-shadow:inset 0 1px 0 rgba(255,225,180,.45)}
.spg.spg-pixel .spg-sign .spg-sign-board:after{
  content:"";position:absolute;right:3px;bottom:2px;width:3px;height:3px;border-radius:50%;
  background:#5a3a1e;box-shadow:inset 0 1px 0 rgba(255,225,180,.45)}
/* 旧 12 张是透明底产品抠图：用「小瓷盘」（圆角方形、不裁切）承托，contain 完整保留包装 */
.spg.spg-pixel .spg-sign .spg-sign-pic{
  flex:0 0 auto;width:28px;height:28px;border-radius:8px;overflow:visible;box-sizing:border-box;padding:2px;
  background:radial-gradient(120% 100% at 50% 20%,#fffdf7,#f8ecd7 62%,#efdfc2);
  border:1px solid #7a5028;box-shadow:0 1px 2px rgba(20,10,4,.28),inset 0 1px 1px rgba(255,255,255,.85);
  display:flex;align-items:center;justify-content:center}
.spg.spg-pixel .spg-sign .spg-sign-pic > span{display:flex!important;align-items:center;justify-content:center;width:100%!important;height:100%!important}
.spg.spg-pixel .spg-sign .spg-sign-pic img{
  width:100%;height:100%;object-fit:contain;display:block;padding:0;box-sizing:border-box;
  filter:drop-shadow(0 1px 1px rgba(40,20,8,.22))}
.spg.spg-pixel .spg-sign .spg-sign-stack{
  flex:0 0 auto;min-width:0;display:flex;flex-direction:column;align-items:center;justify-content:center;
  gap:0;margin:0;line-height:0}
.spg.spg-pixel .spg-sign .spg-sign-ch{
  display:block;font-family:'Microsoft YaHei UI','SimSun',serif;font-size:9.5px;line-height:10.5px;
  font-weight:900;letter-spacing:0;color:#33200f;white-space:nowrap;
  text-shadow:0 1px 0 rgba(255,240,210,.55);-webkit-text-stroke:0}
/* 数量：深色药丸「×2」，带奶油描边，压在木牌右上角；一眼能懂，不挡食物图 */
.spg.spg-pixel .spg-sign .spg-sign-n{
  position:absolute;right:-4px;top:-5px;bottom:auto;min-width:20px;height:15px;padding:0 4px;border-radius:8px;
  background:linear-gradient(180deg,#4a2d18,#2e1a0c);border:1px solid #f4d9a8;color:#fff2d4;
  font-size:8px;font-weight:900;line-height:13px;text-align:center;letter-spacing:.1px;
  box-shadow:0 1px 2px rgba(10,5,2,.45),inset 0 1px 0 rgba(255,235,200,.28);
  font-variant-numeric:tabular-nums;white-space:nowrap;z-index:3;pointer-events:none}
.spg.spg-pixel .spg-sign.rare .spg-sign-board{
  border-color:#8a5a22;box-shadow:inset 0 0 0 1px rgba(111,184,224,.78),inset 0 1px 0 #ffe9bd,0 2px 0 rgba(15,6,2,.58)}
.spg.spg-pixel .spg-sign.epic .spg-sign-board{
  background:linear-gradient(180deg,#edcb9a,#c99e68 58%,#aa7c4a);
  box-shadow:inset 0 0 0 1px rgba(185,140,230,.9),inset 0 1px 0 #ffe9bd,0 2px 0 rgba(15,6,2,.58)}
.spg.spg-pixel .spg-sign.legendary .spg-sign-board{
  background:linear-gradient(180deg,#f6d393,#dca75f 58%,#b58040);
  box-shadow:inset 0 0 0 1px rgba(255,172,64,.98),inset 0 0 12px rgba(255,192,96,.38),0 2px 0 rgba(15,6,2,.58)}
.spg.spg-pixel .spg-sign.sel{transform:translateY(-3px)}
.spg.spg-pixel .spg-sign.sel .spg-sign-board{
  outline:2px solid #ffe9a8;outline-offset:1px;
  box-shadow:inset 0 0 0 1px rgba(255,232,170,.9),0 0 14px rgba(255,216,140,.65),0 3px 0 rgba(15,6,2,.55)}
.spg.spg-pixel .spg-sign .spg-new{
  left:-4px;top:-5px;padding:0 3px;border-radius:4px;font-size:7.5px;line-height:11px;
  background:linear-gradient(180deg,#ff7a6e,#d9362b);border:1px solid #7a1f16;box-shadow:0 1px 0 rgba(0,0,0,.35);z-index:3}
.spg.spg-pixel .spg-sign:focus-visible{outline:2px solid #ffe9a8;outline-offset:2px;border-radius:5px}
/* 30-css.js 里旧「窄木牌」有 !important 宽度/隐藏规则：V4 木牌必须用同等优先级覆盖回来 */
.spg.spg-pixel .spg-signs .spg-sign{width:50px!important;height:60px!important;min-width:0!important}
.spg.spg-pixel .spg-signs .spg-sign .spg-sign-board{
  display:flex!important;flex-direction:column!important;width:100%!important;height:100%!important;min-width:0!important;
  padding:3px 2px 2px!important;gap:1px!important;box-sizing:border-box!important}
.spg.spg-pixel .spg-signs .spg-sign .spg-sign-pic{display:flex!important}
.spg.spg-pixel .spg-signs .spg-sign .spg-sign-n{display:block!important}

/* 紧凑高度：木牌变矮，仍保持两排完整可见 */
.spg.compact.spg-pixel .spg-chefsay{top:116px;max-width:112px;padding:5px 8px 4px}
.spg.compact.spg-pixel .spg-signs .spg-sign{width:46px!important;height:38px!important}
.spg.compact.spg-pixel .spg-signs .spg-sign .spg-sign-board{padding:2px 2px 1px!important;gap:0!important;border-radius:5px}
.spg.compact.spg-pixel .spg-sign .spg-sign-pic{width:16px;height:16px;border-radius:5px;padding:1px}
.spg.compact.spg-pixel .spg-sign .spg-sign-pic img{width:100%;height:100%}
.spg.compact.spg-pixel .spg-sign .spg-sign-ch{font-size:7.6px;line-height:8px}
.spg.compact.spg-pixel .spg-sign .spg-sign-n{min-width:17px;height:13px;font-size:7px;line-height:11px;padding:0 3px;right:-3px;top:-4px}
.spg.compact.spg-pixel .spg-signs{gap:4px 3px;padding:1px 8px}
/* 紧凑高度下的委托：头/脚/纸条略收紧，三张纸条尽量一屏放完（放不下就内部滚动） */
.spg.compact.spg-pixel .spg-board-head{padding:7px 9px 5px}
.spg.compact.spg-pixel .spg-board-foot{padding:6px 9px 7px}
.spg.compact.spg-pixel .spg-board-scroll{padding:4px 8px 6px;gap:6px}
.spg.compact.spg-pixel .spg-qnote{padding:8px 9px 7px;gap:7px}
.spg.compact.spg-pixel .spg-note-q{font-size:12.5px}
.spg.compact.spg-pixel .spg-note-how{font-size:10px}
.spg.compact.spg-pixel .spg-board-lbl{font-size:14px}
.spg.compact.spg-pixel .spg-diary-page{top:96px}
.spg.compact.spg-pixel .spg-board{top:96px}
.spg.compact.spg-pixel .spg-diary-kicker{font-size:15px}
.spg.compact.spg-pixel .spg-diary-paper{padding:13px 12px 8px 13px}
.spg.compact.spg-pixel .spg-diary-date{font-size:20px;padding:3px 9px 5px}
.spg.compact.spg-pixel .spg-diary-p{font-size:13px;line-height:1.75}
.spg.compact.spg-pixel .spg-diary-p:before{line-height:23px}
.spg.compact.spg-pixel .spg-diary-arrow{width:26px;height:26px;font-size:16px;bottom:7px}
.spg.compact.spg-pixel .spg-diary-body{margin-bottom:34px}
.spg.compact.spg-pixel .spg-diary-sign{bottom:9px;font-size:8.5px;padding:1px 7px}
.spg.compact.spg-pixel .spg-empty{top:110px;bottom:58px;padding:8px 12px}
.spg.compact.spg-pixel .spg-empty-emoji{font-size:22px;margin-bottom:3px}
.spg.compact.spg-pixel .spg-empty-t{font-size:15px;margin-bottom:3px}
.spg.compact.spg-pixel .spg-empty-d{font-size:10px;line-height:1.45}
.spg.compact.spg-pixel .spg-empty-btn{height:28px;margin-top:8px;font-size:11px}
.spg.compact.spg-pixel .spg-empty-menu{margin-top:4px;padding:2px 9px;font-size:9.5px}
.spg.spg-pixel.tiny .spg-chefsay{display:none}
.spg.spg-pixel.tiny .spg-signs .spg-sign{height:33px!important;width:44px!important}
.spg.spg-pixel.tiny .spg-sign .spg-sign-pic{display:none!important}
.spg.spg-pixel.tiny .spg-sign .spg-sign-ch{font-size:8.5px;line-height:9px}
.spg.spg-pixel.tiny .spg-signs{gap:3px 2px}

/* —— 详情卡：奶油纸 + 木框，盖在柜台上，不挡主厨的脸 —— */
.spg.spg-pixel .spg-detailwrap-float{
  position:absolute;left:10px;right:10px;bottom:56px;z-index:24;margin:0}
.spg.spg-pixel .spg-detail{
  position:relative;display:flex;gap:10px;align-items:flex-start;margin:0;padding:11px 11px 10px;
  border-radius:9px;border:2px solid #3a2414;
  background:
    radial-gradient(120% 90% at 20% 0%,rgba(255,255,255,.6),transparent 55%),
    linear-gradient(180deg,#fffaf0,#f5e8d1 72%,#eeddc0);
  box-shadow:0 6px 16px rgba(12,6,2,.5),inset 0 1px 0 #fff,inset 0 -2px 0 rgba(150,110,60,.16);
  animation:spgDetailIn .22s cubic-bezier(.2,.9,.3,1.2) both}
@keyframes spgDetailIn{from{opacity:0;transform:translateY(8px) scale(.98)}to{opacity:1;transform:none}}
.spg.spg-pixel .spg-detail.rarity-rare{border-color:#6b4a24;box-shadow:0 6px 16px rgba(12,6,2,.5),inset 0 1px 0 #fff,0 0 0 1px rgba(111,184,224,.55)}
.spg.spg-pixel .spg-detail.rarity-epic{border-color:#6b4a24;box-shadow:0 6px 16px rgba(12,6,2,.5),inset 0 1px 0 #fff,0 0 0 1px rgba(185,140,230,.62)}
.spg.spg-pixel .spg-detail.rarity-legendary{border-color:#a46a1c;box-shadow:0 6px 16px rgba(12,6,2,.5),inset 0 1px 0 #fff,0 0 0 1px rgba(245,190,80,.85),0 0 18px rgba(255,190,90,.25)}
.spg.spg-pixel .spg-detailback{
  position:absolute;left:-7px;top:-8px;width:24px;height:24px;border-radius:50%;z-index:3;
  border:1.5px solid #3a2414;background:linear-gradient(180deg,#fffaf0,#efdcbb);color:#6b3f16;
  font-family:inherit;font-size:15px;font-weight:900;line-height:1;cursor:pointer;
  display:flex;align-items:center;justify-content:center;box-shadow:0 2px 0 rgba(20,10,4,.38),inset 0 1px 0 #fff}
.spg.spg-pixel .spg-detailback:hover{filter:brightness(1.04)}
.spg.spg-pixel .spg-detail .spg-ribbon{
  position:absolute;top:-2px;left:12px;padding:2px 9px 3px;border-radius:0 0 7px 7px;
  font-size:9.5px;font-weight:900;letter-spacing:.7px;color:#fff;
  background:linear-gradient(180deg,#bcb3a8,#8f857b);box-shadow:0 2px 4px rgba(0,0,0,.22)}
.spg.spg-pixel .spg-detail .spg-ribbon.rare{background:linear-gradient(180deg,#7cbdf0,#3b82c4)}
.spg.spg-pixel .spg-detail .spg-ribbon.epic{background:linear-gradient(180deg,#c09ae8,#8b56c9)}
.spg.spg-pixel .spg-detail .spg-ribbon.legendary{background:linear-gradient(180deg,#f9d574,#d19712);color:#4a3200}
.spg.spg-pixel .spg-detail .spg-frame{
  width:78px;height:78px;flex:0 0 78px;border-radius:16px;display:grid;place-items:center;margin-top:7px;
  background:radial-gradient(120% 120% at 50% 0%,#fffdf7,#f4e9d8 60%,#e8d5b6);
  border:2px solid #d9c39c;box-shadow:inset 0 2px 6px rgba(90,60,30,.18),0 2px 0 rgba(255,255,255,.6);
  overflow:hidden;position:relative}
.spg.spg-pixel .spg-detail .spg-frame:after{
  content:"";position:absolute;inset:4px;border-radius:12px;border:1px dashed rgba(150,110,60,.32);pointer-events:none}
.spg.spg-pixel .spg-detail .spg-frame img{width:72px;height:72px;object-fit:contain;display:block;filter:drop-shadow(0 3px 3px rgba(60,40,20,.18))}
.spg.spg-pixel .spg-detail.rarity-rare .spg-frame{border-color:#9cc4e6;box-shadow:inset 0 2px 6px rgba(90,60,30,.14),0 0 0 2px rgba(111,184,224,.25),0 2px 0 rgba(255,255,255,.6)}
.spg.spg-pixel .spg-detail.rarity-epic .spg-frame{border-color:#c8aee8;box-shadow:inset 0 2px 6px rgba(90,60,30,.14),0 0 0 2px rgba(185,140,230,.28),0 2px 0 rgba(255,255,255,.6)}
.spg.spg-pixel .spg-detail.rarity-legendary .spg-frame{border-color:#f0c26a;box-shadow:inset 0 2px 6px rgba(90,60,30,.14),0 0 0 2px rgba(245,190,80,.4),0 0 16px rgba(255,190,90,.35),0 2px 0 rgba(255,255,255,.6)}
.spg.spg-pixel .spg-detail .spg-name{
  font-size:17px;font-weight:900;color:#33261b;line-height:1.15;letter-spacing:.3px;margin:6px 0 0;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.spg.spg-pixel .spg-detail .spg-chips{display:flex;gap:5px;margin-top:5px;flex-wrap:wrap;align-items:center}
.spg.spg-pixel .spg-detail .spg-chip{font-size:9.5px;font-weight:800;padding:2px 7px;border-radius:999px;color:#fff;letter-spacing:.2px}
.spg.spg-pixel .spg-detail .spg-chip.ghost{background:rgba(120,85,55,.11);color:#6b5747;box-shadow:none;border:1px solid rgba(120,85,55,.14)}
.spg.spg-pixel .spg-detail .spg-effpill{
  display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:999px;
  font-size:10px;font-weight:900;color:#fff;background:linear-gradient(180deg,#ffa054,#e8590c);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.35),0 1px 0 rgba(120,50,10,.35)}
.spg.spg-pixel .spg-detail .spg-effpill.drink{background:linear-gradient(180deg,#6fc0f0,#2f7fc4);box-shadow:inset 0 1px 0 rgba(255,255,255,.35),0 1px 0 rgba(20,70,120,.35)}
.spg.spg-pixel .spg-detail .spg-desc{
  margin:6px 0 0;font-family:'KaiTi','STKaiti','Microsoft YaHei UI',serif;font-size:11px;line-height:1.45;
  color:#6b5747;letter-spacing:.1px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.spg.spg-pixel .spg-detail .spg-detail-foot{
  margin-top:5px;font-size:9px;font-weight:800;color:#9a7a50;letter-spacing:.3px;display:flex;align-items:center;gap:5px}
.spg.spg-pixel .spg-detail .spg-detail-foot b{color:#a2531a;font-variant-numeric:tabular-nums}
.spg.spg-pixel .spg-detail .spg-exrow{
  display:flex;align-items:center;gap:7px;margin:8px 0 0;padding-top:7px;
  border-top:1px dashed rgba(150,110,60,.32);flex-wrap:wrap}
.spg.spg-pixel .spg-detail .spg-exchange{
  margin:0;padding:4px 10px;border-radius:6px;cursor:pointer;font-family:inherit;
  font-size:10px;font-weight:900;color:#5a3410;letter-spacing:.2px;
  background:linear-gradient(180deg,#fde9b9,#efcf83);border:1.5px solid #b8893f;
  box-shadow:inset 0 1px 0 #fff8e2,0 2px 0 #7a4a20;transition:filter .12s,transform .08s}
.spg.spg-pixel .spg-detail .spg-exchange:hover{filter:brightness(1.04)}
.spg.spg-pixel .spg-detail .spg-exchange:active{transform:translateY(1px)}
.spg.spg-pixel .spg-detail .spg-exchange:disabled{opacity:.55;cursor:default}
.spg.spg-pixel .spg-detail .spg-exnote{font-size:9px;font-weight:700;color:#8a6a3c;line-height:1.3;flex:1 1 auto;min-width:0}
.spg.spg-pixel .spg-detail .spg-exnote b{color:#a2531a}

/* —— 空店：一张放在柜台上的奶油纸卡 —— */
.spg.spg-pixel .spg-empty{
  position:absolute;left:22px;right:22px;top:124px;bottom:66px;z-index:26;margin:0;padding:16px 14px;
  display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;
  background:
    radial-gradient(120% 90% at 50% 0%,rgba(255,255,255,.55),transparent 55%),
    linear-gradient(180deg,#fffaf0,#f4e6cd 72%,#ead8b8);
  border:2px solid #3a2414;border-radius:10px;
  box-shadow:0 8px 20px rgba(12,6,2,.5),inset 0 1px 0 #fff;
  animation:spgDetailIn .24s cubic-bezier(.2,.9,.3,1.2) both}
.spg.spg-pixel .spg-empty-emoji{font-size:30px;line-height:1;margin-bottom:7px;filter:drop-shadow(0 2px 2px rgba(80,50,20,.25));opacity:.95}
.spg.spg-pixel .spg-empty-t{font-family:'KaiTi','STKaiti','Microsoft YaHei UI',serif;font-size:17px;font-weight:900;color:#4a321c;margin-bottom:5px;letter-spacing:.6px}
.spg.spg-pixel .spg-empty-d{font-size:11px;color:#7a6248;line-height:1.6;max-width:220px}
.spg.spg-pixel .spg-empty-btn{
  margin-top:11px;height:32px;padding:0 16px;border-radius:7px;cursor:pointer;
  border:1.5px solid #6b3a12;color:#3a1c06;font-family:inherit;font-size:11.5px;font-weight:900;
  background:linear-gradient(180deg,#f6b565,#e07f26);
  box-shadow:inset 0 1px 0 rgba(255,244,220,.7),0 2px 0 #6b3a12}
.spg.spg-pixel .spg-empty-btn:hover{filter:brightness(1.05)}
.spg.spg-pixel .spg-empty-btn:active{transform:translateY(1px)}
.spg.spg-pixel .spg-empty-menu{
  margin-top:7px;padding:3px 10px;border-radius:6px;cursor:pointer;font-family:inherit;
  font-size:10px;font-weight:900;color:#7a4a20;background:transparent;border:1px dashed rgba(120,85,55,.4)}
.spg.spg-pixel .spg-empty-menu:hover{background:rgba(120,85,55,.07)}

/* —— 食材图鉴 / 菜单：翻开的一本奶油纸册 —— */
.spg.spg-pixel .spg-allwrap{
  position:absolute;left:0;right:0;top:92px;bottom:0;z-index:30;margin:0;padding:8px 10px 10px;
  display:flex;align-items:stretch;justify-content:center;
  background:linear-gradient(180deg,rgba(20,12,6,.72),rgba(12,7,3,.86));
  border-radius:0;overflow:hidden;animation:spgFadeIn .18s ease-out both}
@keyframes spgFadeIn{from{opacity:0}to{opacity:1}}
.spg.spg-pixel .spg-menubook{
  position:relative;flex:1 1 auto;min-height:0;display:flex;flex-direction:column;box-sizing:border-box;
  padding:8px 10px 9px;border:2px solid #3a2414;border-radius:9px;
  background:
    radial-gradient(110% 70% at 50% 0%,rgba(255,255,255,.55),transparent 60%),
    linear-gradient(180deg,#fffaf0,#f6e9d2 70%,#efdfc3);
  box-shadow:0 10px 24px rgba(0,0,0,.55),inset 0 1px 0 #fff;
  overflow-y:auto;scrollbar-width:thin;scrollbar-color:#c9a875 transparent;animation:spgMenuIn .24s cubic-bezier(.2,.9,.3,1.2) both}
@keyframes spgMenuIn{from{opacity:0;transform:translateY(10px) scale(.985)}to{opacity:1;transform:none}}
.spg.spg-pixel .spg-menubook::-webkit-scrollbar{width:5px}
.spg.spg-pixel .spg-menubook::-webkit-scrollbar-thumb{background:#c9a875;border-radius:9px}
.spg.spg-pixel .spg-all-head{
  display:flex;align-items:center;gap:6px;color:#3a2410;font-size:11px;font-weight:900;flex:0 0 auto;
  padding-bottom:5px;border-bottom:1px dashed rgba(150,110,60,.32)}
.spg.spg-pixel .spg-all-kicker{
  display:inline-flex;align-items:center;gap:4px;font-family:'KaiTi','STKaiti',serif;font-size:15px;
  font-weight:900;letter-spacing:1px;color:#4a2c14}
.spg.spg-pixel .spg-all-cnt{
  margin-left:2px;padding:1px 6px;border-radius:5px;background:#f3e2c0;border:1px solid #c9a96b;
  font-size:9px;font-weight:900;color:#7a5410;font-variant-numeric:tabular-nums;letter-spacing:.3px}
.spg.spg-pixel .spg-all-x{
  margin-left:auto;padding:3px 10px;border-radius:5px;border:1.5px solid #6b4526;background:linear-gradient(180deg,#fff2d6,#e8cfa0);
  color:#5a3410;font-family:inherit;font-size:9.5px;font-weight:900;cursor:pointer;
  box-shadow:0 1px 0 rgba(80,50,20,.3),inset 0 1px 0 #fff}
.spg.spg-pixel .spg-all-x:hover{filter:brightness(1.04)}
.spg.spg-pixel .spg-all-sub{
  flex:0 0 auto;display:flex;align-items:center;gap:7px;flex-wrap:wrap;
  padding:5px 0 6px;font-size:9px;color:#8a6a3c;font-weight:700;line-height:1.3}
.spg.spg-pixel .spg-all-sub .spg-legend-i{display:inline-flex;align-items:center;gap:3px}
.spg.spg-pixel .spg-all-sub .spg-legend-dot{width:6px;height:6px;border-radius:50%;display:inline-block}
.spg.spg-pixel .spg-all-sub .spg-legend-dot.common{background:#b0a79c}
.spg.spg-pixel .spg-all-sub .spg-legend-dot.rare{background:#5ba3e0}
.spg.spg-pixel .spg-all-sub .spg-legend-dot.epic{background:#a678d8}
.spg.spg-pixel .spg-all-sub .spg-legend-dot.legendary{background:#e3ae36}
.spg.spg-pixel .spg-all-sub .spg-all-tip{margin-left:auto;color:#a08a6a;font-weight:600}
.spg.spg-pixel .spg-grid{
  display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;flex:0 0 auto;margin:0;padding:0}
.spg.spg-pixel .spg-allwrap .spg-slot{
  position:relative;aspect-ratio:auto;height:84px;min-width:0;padding:5px 3px 4px;border-radius:7px;
  display:flex;flex-direction:column;align-items:center;justify-content:flex-start;gap:2px;
  background:linear-gradient(180deg,#fffdf8,#f6edda);border:1.5px solid #e2d3b8;
  box-shadow:inset 0 1px 0 #fff,0 1px 0 rgba(120,80,40,.12);
  transition:transform .12s cubic-bezier(.2,.9,.3,1.4),box-shadow .13s,border-color .13s;cursor:pointer;overflow:visible}
.spg.spg-pixel .spg-allwrap .spg-slot:hover{transform:translateY(-2px);box-shadow:0 5px 10px rgba(80,50,20,.18),inset 0 1px 0 #fff}
.spg.spg-pixel .spg-allwrap .spg-slot:active{transform:translateY(0) scale(.97)}
.spg.spg-pixel .spg-allwrap .spg-slot-art{
  width:48px;height:48px;flex:0 0 auto;display:flex;align-items:center;justify-content:center}
.spg.spg-pixel .spg-allwrap .spg-slot-art > span{width:100%!important;height:100%!important}
.spg.spg-pixel .spg-allwrap .spg-slot-art img{
  width:100%!important;height:100%!important;object-fit:contain;display:block;pointer-events:none;filter:drop-shadow(0 2px 2px rgba(80,50,20,.18))}
.spg.spg-pixel .spg-allwrap .spg-slot .spg-slot-name{
  font-size:10px;font-weight:900;color:#3a2410;line-height:1.15;white-space:nowrap;letter-spacing:.1px;max-width:100%;overflow:hidden;text-overflow:ellipsis}
.spg.spg-pixel .spg-allwrap .spg-slot .spg-slot-meta{
  font-size:8.5px;font-weight:800;line-height:1.1;color:#a08a6a;white-space:nowrap;letter-spacing:.1px}
.spg.spg-pixel .spg-allwrap .spg-slot .spg-slot-meta b{color:#b0561a;font-weight:900;font-variant-numeric:tabular-nums}
.spg.spg-pixel .spg-allwrap .spg-slot .spg-slot-rar{
  position:absolute;left:4px;top:4px;width:7px;height:7px;border-radius:50%;border:1px solid rgba(60,40,20,.25);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.5)}
.spg.spg-pixel .spg-allwrap .spg-slot .spg-slot-rar.common{background:#b0a79c}
.spg.spg-pixel .spg-allwrap .spg-slot .spg-slot-rar.rare{background:#5ba3e0}
.spg.spg-pixel .spg-allwrap .spg-slot .spg-slot-rar.epic{background:#a678d8}
.spg.spg-pixel .spg-allwrap .spg-slot .spg-slot-rar.legendary{background:#e3ae36}
.spg.spg-pixel .spg-allwrap .spg-slot.rare{border-color:#b9d6ee;background:linear-gradient(180deg,#fdfeff,#f0f6fc)}
.spg.spg-pixel .spg-allwrap .spg-slot.epic{border-color:#d4c2ee;background:linear-gradient(180deg,#fefcff,#f6f1fc)}
.spg.spg-pixel .spg-allwrap .spg-slot.legendary{border-color:#edd08d;background:linear-gradient(180deg,#fffdf5,#fdf5e3);box-shadow:inset 0 1px 0 #fff,0 0 10px rgba(245,190,80,.22)}
/* 旧的 .spg-slot:after 是像素版「斜向扫光」（left:-30%;top:-60%;宽70%高180%;rotate(8deg)）；
   V4 的「未见过 / 吃完了」标签曾直接复用这个 :after，只改了文字没重置几何 → 变成一个错位的斜灰框。
   现在：未见过不进菜单；吃完了用真实的 .spg-slot-seen 元素；旧扫光在 V4 菜单里彻底关掉。 */
.spg.spg-pixel .spg-allwrap .spg-slot:after{content:none!important;display:none!important}
.spg.spg-pixel .spg-allwrap .spg-slot .spg-slot-seen{
  position:absolute;right:3px;top:3px;z-index:2;padding:0 4px;border-radius:4px;
  background:rgba(160,110,60,.82);color:#fff7e6;font-size:7.5px;font-weight:800;line-height:12px;letter-spacing:.2px;
  pointer-events:none;box-shadow:0 1px 0 rgba(0,0,0,.18)}
.spg.spg-pixel .spg-menu-empty{
  flex:1 1 auto;min-height:0;display:flex;flex-direction:column;align-items:center;justify-content:center;
  text-align:center;gap:5px;padding:16px 14px}
.spg.spg-pixel .spg-menu-empty-emoji{font-size:40px;line-height:1;margin-bottom:2px;filter:drop-shadow(0 3px 4px rgba(60,40,20,.22))}
.spg.spg-pixel .spg-menu-empty-t{font-family:'KaiTi','STKaiti',serif;font-size:18px;font-weight:900;color:#4a321c;letter-spacing:.6px}
.spg.spg-pixel .spg-menu-empty-d{font-size:10.5px;line-height:1.65;color:#8a6a3c;max-width:220px}
.spg.spg-pixel .spg-menu-empty .spg-empty-btn{margin-top:6px}
.spg.spg-pixel .spg-allwrap .spg-slot .spg-count{
  position:absolute;right:-4px;top:-5px;bottom:auto;min-width:20px;height:15px;padding:0 4px;border-radius:8px;
  background:linear-gradient(180deg,#4a2d18,#2e1a0c);border:1px solid #f4d9a8;color:#fff2d4;font-size:8px;font-weight:900;
  line-height:13px;text-align:center;box-shadow:0 1px 2px rgba(10,5,2,.45);font-variant-numeric:tabular-nums;white-space:nowrap;z-index:2}
.spg.spg-pixel .spg-allwrap .spg-slot .spg-new{
  left:-3px;top:-4px;padding:0 3px;border-radius:4px;font-size:7.5px;line-height:11px;
  background:linear-gradient(180deg,#ff7a6e,#d9362b);border:1px solid #7a1f16}
.spg.spg-pixel .spg-all-foot{
  flex:0 0 auto;display:flex;align-items:center;justify-content:center;gap:5px;padding-top:6px;
  font-size:9px;font-weight:700;color:#a08a6a;letter-spacing:.2px}
.spg.compact.spg-pixel .spg-allwrap{padding:5px 7px 6px}
.spg.compact.spg-pixel .spg-allwrap .spg-slot{height:62px;padding:3px 2px 2px;gap:0}
.spg.compact.spg-pixel .spg-allwrap .spg-slot-art{width:30px;height:30px}
.spg.compact.spg-pixel .spg-allwrap .spg-slot-name{font-size:9px}
.spg.compact.spg-pixel .spg-allwrap .spg-slot-meta{font-size:7.5px}
.spg.compact.spg-pixel .spg-allwrap .spg-slot .spg-slot-rar{width:6px;height:6px;left:3px;top:3px}
.spg.compact.spg-pixel .spg-all-sub{padding:2px 0 3px;font-size:8.5px}
.spg.compact.spg-pixel .spg-all-foot{padding-top:3px;font-size:8px}
.spg.compact.spg-pixel .spg-menubook{padding:6px 8px 7px}

/* —— 底部操作栏 —— */
.spg.spg-pixel .spg-actions{
  position:absolute;left:0;right:0;bottom:0;z-index:22;height:50px;margin:0;padding:8px 12px;
  display:flex;gap:8px;align-items:center;box-sizing:border-box;
  background:
    repeating-linear-gradient(90deg,rgba(0,0,0,.14) 0 1px,transparent 1px 22px),
    linear-gradient(180deg,#4a2e18,#2c1a0d 68%,#21130a);
  border-top:2px solid #6b4526;
  box-shadow:inset 0 1px 0 rgba(255,200,140,.22),0 -3px 8px rgba(0,0,0,.3);gap:8px}
.spg.spg-pixel .spg-actions .spg-btn{
  flex:1;height:34px;border-radius:6px;border:1.5px solid #24150b;
  background:linear-gradient(180deg,#5a3a20,#33200f);color:#ffecc8;
  font-family:inherit;font-size:12px;font-weight:900;letter-spacing:.3px;
  text-shadow:1px 1px 0 #1e120a;box-shadow:inset 0 1px 0 rgba(255,220,170,.2),0 2px 0 #150c05;
  display:flex;align-items:center;justify-content:center;gap:6px;overflow:hidden;
  transition:transform .09s,filter .12s}
.spg.spg-pixel .spg-actions .spg-btn:before{display:none}
.spg.spg-pixel .spg-actions .spg-btn.primary{
  flex:1.55;border-color:#5a2e10;
  background:linear-gradient(180deg,#f7b764,#e88528 58%,#d9761f);color:#3a1a05;
  text-shadow:0 1px 0 rgba(255,240,210,.5);
  box-shadow:inset 0 1px 0 rgba(255,246,226,.7),0 2px 0 #6b3a12,0 4px 10px rgba(120,50,10,.3)}
.spg.spg-pixel .spg-actions .spg-btn:hover{filter:brightness(1.05)}
.spg.spg-pixel .spg-actions .spg-btn.primary:active{transform:translateY(2px);box-shadow:0 1px 0 #6b3a12}
.spg.spg-pixel .spg-actions .spg-btn:disabled{opacity:.55;filter:saturate(.55);cursor:default;box-shadow:inset 0 1px 0 rgba(255,220,170,.12)}

/* 喂食失败/投放提示：贴底浮在操作栏上方，不再被场景吞掉 */
.spg.spg-pixel .spg-note{
  position:absolute;left:16px;right:16px;bottom:58px;z-index:31;margin:0;padding:7px 10px;border-radius:8px;
  text-align:center;font-size:11px;font-weight:800;line-height:1.4;color:#7a2f12;
  background:linear-gradient(180deg,#fff6e4,#fbe7c8);border:1.5px solid #c98a4b;
  box-shadow:0 4px 12px rgba(20,10,4,.42),inset 0 1px 0 #fff;pointer-events:none}
/* 成就 / 里程碑 / 离线 / 首次引导：全部抬成可读的顶部浮层 */
.spg.spg-pixel .spg-achieve,
.spg.spg-pixel .spg-milestone,
.spg.spg-pixel .spg-offline,
.spg.spg-pixel .spg-guide{
  position:absolute;left:12px;right:12px;top:98px;z-index:32;margin:0;
  border:1.5px solid #3a2414;border-radius:8px;
  background:linear-gradient(180deg,#fffaf0,#f5e7cd);color:#4a321c;
  box-shadow:0 6px 16px rgba(12,6,2,.45),inset 0 1px 0 #fff;
  animation:spgDetailIn .22s cubic-bezier(.2,.9,.3,1.2) both}
.spg.spg-pixel .spg-achieve{padding:10px 12px;text-align:center}
.spg.spg-pixel .spg-achieve-t{font-family:'KaiTi','STKaiti',serif;font-size:16px;font-weight:900;color:#8a5a10;margin-bottom:3px}
.spg.spg-pixel .spg-achieve-d{font-size:10.5px;color:#7a6248;line-height:1.55}
.spg.spg-pixel .spg-achieve-ok{margin-top:7px;padding:4px 14px;border-radius:6px;border:1.5px solid #b8893f;background:linear-gradient(180deg,#fbe3a8,#edc96f);color:#4a3200;font-family:inherit;font-size:10.5px;font-weight:900;cursor:pointer;box-shadow:inset 0 1px 0 #fff8e2,0 2px 0 #7a4a20}
.spg.spg-pixel .spg-milestone{padding:8px 10px;display:flex;align-items:center;justify-content:center;gap:8px;font-size:11px;font-weight:900;color:#7a5410}
.spg.spg-pixel .spg-milestone-ok{padding:3px 10px;border-radius:6px;border:1.5px solid #b8893f;background:linear-gradient(180deg,#fbe3a8,#edc96f);color:#4a3200;font-family:inherit;font-size:10px;font-weight:900;cursor:pointer}
.spg.spg-pixel .spg-offline{padding:8px 10px;text-align:center;font-size:11px;font-weight:800;color:#8a4a12;background:linear-gradient(180deg,#fff4dc,#fbe3bd);border-color:#c98a4b}
.spg.spg-pixel .spg-guide{padding:10px 12px;line-height:1.65;font-size:10.5px;color:#6b5747}
.spg.spg-pixel .spg-guide-t{font-size:12px;font-weight:900;color:#8a4b12;margin-bottom:3px}
.spg.spg-pixel .spg-guide-ok{margin-top:7px;width:100%;height:28px;border-radius:6px;cursor:pointer;border:1.5px solid #b8893f;background:linear-gradient(180deg,#fbe3a8,#edc96f);color:#4a3200;font-family:inherit;font-size:11px;font-weight:900}
.spg.spg-pixel .spg-guide-ok:hover{filter:brightness(1.04)}

/* —— 饭点转盘：保留 190px 盘面几何，只升级舞台与奖品卡 —— */
.spg.spg-pixel .spg-wheelwrap{
  position:absolute;left:0;right:0;top:92px;bottom:50px;z-index:18;margin:0;
  display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;
  background:radial-gradient(circle at 50% 44%,rgba(30,18,9,.42),rgba(10,6,3,.78) 78%);
  animation:spgFadeIn .2s ease-out both}
.spg.spg-pixel .spg-wheelboard{
  position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;
  box-sizing:content-box;width:190px;padding:10px 13px 13px;
  background:
    radial-gradient(circle at 0 0,rgba(46,25,10,.34),transparent 22px),
    radial-gradient(circle at 100% 0,rgba(46,25,10,.28),transparent 22px),
    radial-gradient(circle at 0 100%,rgba(46,25,10,.3),transparent 22px),
    radial-gradient(circle at 100% 100%,rgba(46,25,10,.34),transparent 22px),
    radial-gradient(circle at 9px 9px,#fff4d2 0 1.1px,#d8ae66 1.6px,#7c5327 2.8px,rgba(30,16,6,.6) 3.4px,transparent 3.8px),
    radial-gradient(circle at calc(100% - 9px) 9px,#fff4d2 0 1.1px,#d8ae66 1.6px,#7c5327 2.8px,rgba(30,16,6,.6) 3.4px,transparent 3.8px),
    radial-gradient(circle at 9px calc(100% - 9px),#fff4d2 0 1.1px,#d8ae66 1.6px,#7c5327 2.8px,rgba(30,16,6,.6) 3.4px,transparent 3.8px),
    radial-gradient(circle at calc(100% - 9px) calc(100% - 9px),#fff4d2 0 1.1px,#d8ae66 1.6px,#7c5327 2.8px,rgba(30,16,6,.6) 3.4px,transparent 3.8px),
    radial-gradient(ellipse 120px 30px at 24% 20%,rgba(122,76,36,.18),transparent 72%),
    radial-gradient(ellipse 90px 26px at 76% 78%,rgba(110,66,28,.16),transparent 72%),
    radial-gradient(ellipse 2.4px 1.8px at 88% 30%,rgba(66,38,14,.55) 0 60%,transparent 72%),
    linear-gradient(90deg,transparent calc(33.4% - .5px),rgba(58,34,14,.38) calc(33.4% - .5px) calc(33.4% + .5px),transparent calc(33.4% + .5px),transparent calc(66.6% - .5px),rgba(58,34,14,.38) calc(66.6% - .5px) calc(66.6% + .5px),transparent calc(66.6% + .5px)),
    repeating-linear-gradient(179deg,rgba(70,42,18,.16) 0 1px,transparent 1px 4px),
    repeating-linear-gradient(178.2deg,rgba(60,35,14,.08) 0 2px,transparent 2px 9px),
    repeating-linear-gradient(180.7deg,rgba(255,236,200,.1) 0 1px,transparent 1px 7px),
    linear-gradient(125deg,rgba(255,242,214,.22),rgba(255,242,214,0) 42%,rgba(50,28,10,.2)),
    linear-gradient(180deg,#bb8b52,#a97640 55%,#8f5d2d);
  border:2px solid #3a2412;border-radius:7px;
  box-shadow:inset 0 0 0 1px rgba(255,230,190,.35),inset 2px 0 0 rgba(255,235,200,.22),
    inset 0 -3px 5px rgba(50,28,10,.35),0 9px 18px rgba(10,6,2,.55),0 1px 0 rgba(0,0,0,.4)}
.spg.spg-pixel .spg-wheelboard:before{content:"";position:absolute;inset:3px;border-radius:5px;pointer-events:none;border:1px solid rgba(255,238,206,.3);box-shadow:0 0 0 1px rgba(58,34,14,.42),inset 0 0 12px rgba(40,22,8,.16)}
.spg.spg-pixel .spg-wheelhead{
  position:relative;z-index:2;display:flex;flex-direction:column;align-items:center;gap:1px;margin-bottom:5px;text-align:center;pointer-events:none}
.spg.spg-pixel .spg-wheelhead-t{
  font-family:'KaiTi','STKaiti','Microsoft YaHei UI',serif;font-size:14px;font-weight:900;color:#3a2410;letter-spacing:1.6px;
  text-shadow:0 1px 0 rgba(255,240,210,.6)}
.spg.spg-pixel .spg-wheelhead-s{font-size:8.5px;font-weight:800;color:#7a4a20;letter-spacing:.5px;opacity:.9}
.spg.spg-pixel .spg-wheelboard .spg-prize{
  position:relative;z-index:6;box-sizing:border-box;width:216px;padding:12px 12px 11px;margin:0;
  display:flex;flex-direction:column;align-items:center;gap:5px;text-align:center;
  background:
    radial-gradient(120% 90% at 50% 0%,rgba(255,255,255,.9),transparent 60%),
    linear-gradient(180deg,#fffdf7,#fbf0d9 58%,#f0dfc0);
  border:2px solid #4a2c14;border-radius:10px;
  box-shadow:0 0 0 1px #d8b170,0 10px 20px rgba(10,6,2,.5),inset 0 1px 0 #fff;
  animation:spgPrizeIn .36s cubic-bezier(.18,.9,.28,1.25) both}
@keyframes spgPrizeIn{0%{opacity:0;transform:translateY(10px) scale(.86) rotate(-1.4deg)}100%{opacity:1;transform:none}}
.spg.spg-pixel .spg-wheelboard .spg-prize:before{
  content:"";position:absolute;inset:-22px;z-index:-1;pointer-events:none;border-radius:50%;
  background:repeating-conic-gradient(from 0deg,rgba(255,220,140,.34) 0 7deg,transparent 7deg 19deg);
  -webkit-mask:radial-gradient(circle,transparent 38%,#000 60%,transparent 82%);
  mask:radial-gradient(circle,transparent 38%,#000 60%,transparent 82%);
  animation:spgRays 14s linear infinite}
@keyframes spgRays{to{transform:rotate(360deg)}}
.spg.spg-pixel .spg-prize-kicker{font-size:9px;font-weight:900;letter-spacing:3.4px;color:#9a6428;margin-top:-1px}
.spg.spg-pixel .spg-prize-pic{
  width:86px;height:86px;border-radius:18px;overflow:hidden;display:flex;align-items:center;justify-content:center;
  background:radial-gradient(circle at 42% 30%,#fffefb,#fdf6e8 56%,#f1e2c4);
  border:2px solid #c09a5c;box-shadow:inset 0 1px 1px rgba(255,255,255,.95),inset 0 -2px 3px rgba(150,105,60,.14),0 2px 4px rgba(120,80,40,.14)}
.spg.spg-pixel .spg-prize-pic img{width:82px;height:82px;object-fit:contain;display:block}
.spg.spg-pixel .spg-prize-name{font-size:19px;font-weight:900;color:#3a2410;text-shadow:0 1px 0 rgba(255,255,255,.65);line-height:1.15;letter-spacing:.3px}
.spg.spg-pixel .spg-prize-meta{
  display:inline-flex;align-items:center;gap:4px;padding:2px 9px;border-radius:999px;
  font-size:9.5px;font-weight:900;color:#fff;letter-spacing:.3px;
  background:linear-gradient(180deg,#c9b39a,#9a8672);box-shadow:inset 0 1px 0 rgba(255,255,255,.35)}
.spg.spg-pixel .spg-prize-meta.rare{background:linear-gradient(180deg,#7cbdf0,#3b82c4)}
.spg.spg-pixel .spg-prize-meta.epic{background:linear-gradient(180deg,#c09ae8,#8b56c9)}
.spg.spg-pixel .spg-prize-meta.legendary{background:linear-gradient(180deg,#f9d574,#d19712);color:#4a3200}
.spg.spg-pixel .spg-prize-desc{font-family:'KaiTi','STKaiti',serif;font-size:10.5px;color:#7a6248;line-height:1.35;max-width:190px}
.spg.spg-pixel .spg-prize-btn{
  margin-top:3px;padding:5px 22px;font-family:inherit;font-size:11.5px;font-weight:900;cursor:pointer;border-radius:5px;
  border:1.5px solid #6b4526;background:linear-gradient(180deg,#f6d79f,#d6ac69 55%,#b8893f);color:#3a2410;
  box-shadow:inset 0 1px 0 rgba(255,248,226,.7),0 2px 0 #3a2113;transition:filter .12s,transform .08s}
.spg.spg-pixel .spg-prize-btn:hover{filter:brightness(1.05)}
.spg.spg-pixel .spg-prize-btn:active{transform:translateY(2px);box-shadow:0 0 0 #3a2113}

/* 转盘原有几何（190 / 65 / 指针 / 中心钮）不动，只调表面 */
.spg.spg-pixel .spg-wheelring{width:190px;height:190px;flex:0 0 auto}
.spg.spg-pixel .spg-wheeldisc{position:absolute;inset:0}
.spg.spg-pixel .spg-wheeldisc.spinning{transition:transform 1.8s cubic-bezier(.16,1,.3,1)}
.spg.spg-pixel .spg-wheeldisc.spinning .spg-segpos{transition:transform 1.8s cubic-bezier(.16,1,.3,1)}
.spg.spg-pixel .spg-segpos{
  background:radial-gradient(circle at 42% 30%,#fffdf7,#f8ead1 56%,#e7cfa8);
  border:1px solid #b28a58;box-shadow:0 2px 3px rgba(20,10,4,.3),inset 0 1px 1px rgba(255,255,255,.95),inset 0 -2px 3px rgba(150,105,60,.22),0 0 0 1px rgba(255,250,238,.35)}
.spg.spg-pixel .spg-segpos img{width:24px;height:24px;object-fit:contain;border-radius:50%}
.spg.spg-pixel .spg-wheelfoot{
  position:relative;display:flex;align-items:center;justify-content:center;gap:9px;max-width:100%;padding:4px 17px;border-radius:5px;
  background:linear-gradient(180deg,#58391d,#37200f 62%,#241407);border:1px solid #150c05;
  box-shadow:inset 0 1px 0 rgba(255,228,184,.28),inset 0 -2px 3px rgba(0,0,0,.45),0 2px 6px rgba(0,0,0,.45)}
.spg.spg-pixel .spg-wheelmsg{color:#ffecc8;font-size:11px;font-weight:800;line-height:13px;letter-spacing:.4px;white-space:nowrap}
.spg.spg-pixel .spg-wheelmsg.dim{color:rgba(255,236,200,.68);font-weight:600}
.spg.spg-pixel .spg-wheelmsg-l1{font-variant-numeric:tabular-nums}
.spg.spg-pixel .spg-wheelclose{
  font-family:inherit;font-size:10px;font-weight:900;color:#3a2410;padding:2px 9px;border:1px solid #6b4526;border-radius:3px;
  background:linear-gradient(180deg,#f2d79f,#d6ac69 55%,#b8893f);cursor:pointer;letter-spacing:.5px;
  box-shadow:inset 0 1px 0 rgba(255,248,226,.7),0 1px 0 #3a2113}
.spg.spg-pixel .spg-wheelclose:hover{filter:brightness(1.08)}

/* 小屏 / 降动效 */
/* ══════════════ 子页：委托 / 日记（V4.3：与食堂同宽同高、同一套木梁/纸感） ══════════════ */
/* 三页签共用 .spg-top（标题/两条状态/三枚木牌），内容区从木梁下沿开始 */
.spg.spg-pixel.spg-quests,
.spg.spg-pixel.spg-diary{background:linear-gradient(180deg,#5f3c22,#412716 58%,#2c190d)}

/* —— 委托：木框布告栏 + 奶油纸条 + 手账对话纸 —— */
.spg.spg-pixel .spg-board{
  position:absolute;left:10px;right:10px;top:100px;bottom:10px;z-index:12;
  display:flex;flex-direction:column;margin:0;padding:0;border:2px solid #2e1c0e;border-radius:10px;overflow:hidden;
  background:
    radial-gradient(120% 70% at 50% 0%,rgba(255,236,200,.20),transparent 60%),
    repeating-linear-gradient(90deg,rgba(0,0,0,.045) 0 1px,transparent 1px 26px),
    linear-gradient(180deg,#7c5330,#5f3d22 52%,#4a2d18);
  box-shadow:0 8px 20px rgba(10,6,2,.5),inset 0 1px 0 rgba(255,224,180,.28),inset 0 0 0 2px rgba(255,224,180,.06)}
.spg.spg-pixel .spg-board-head{
  flex:0 0 auto;display:flex;align-items:center;gap:6px;padding:9px 10px 7px;position:relative;z-index:2}
.spg.spg-pixel .spg-board-pin{
  flex:0 0 8px;width:8px;height:8px;border-radius:50%;
  background:radial-gradient(circle at 35% 30%,#ff9a8a,#c0392b 60%,#7a1f16);
  box-shadow:0 1px 0 rgba(0,0,0,.4),inset 0 1px 0 rgba(255,255,255,.5)}
.spg.spg-pixel .spg-board-lbl{
  font-family:'KaiTi','STKaiti',serif;font-size:15px;font-weight:900;letter-spacing:1.6px;color:#ffecc8;
  text-shadow:1px 1px 0 #2a160a}
.spg.spg-pixel .spg-board-cnt{
  margin-left:auto;font-size:9px;font-weight:800;color:#f6dfb8;background:rgba(30,18,10,.55);
  border:1px solid rgba(255,220,170,.28);padding:2px 7px;border-radius:999px;letter-spacing:.3px;
  font-variant-numeric:tabular-nums;white-space:nowrap}
.spg.spg-pixel .spg-board-bar{
  flex:0 0 44px;height:5px;border-radius:99px;background:rgba(24,14,8,.6);
  border:1px solid rgba(255,220,170,.22);overflow:hidden}
.spg.spg-pixel .spg-board-bar i{display:block;height:100%;background:linear-gradient(90deg,#ffb35f,#f08a2b);border-radius:99px;transition:width .25s ease}
.spg.spg-pixel .spg-board-scroll{
  flex:1 1 auto;min-height:0;overflow-y:auto;padding:5px 9px 8px;display:flex;flex-direction:column;gap:8px;
  scrollbar-width:thin;scrollbar-color:#c9a875 transparent}
.spg.spg-pixel .spg-board-scroll::-webkit-scrollbar{width:5px}
.spg.spg-pixel .spg-board-scroll::-webkit-scrollbar-thumb{background:#c9a875;border-radius:9px}
.spg.spg-pixel .spg-board-scroll-empty{justify-content:center;padding:6px 14px}
.spg.spg-pixel .spg-board-foot{
  flex:0 0 auto;display:flex;align-items:center;justify-content:center;gap:5px;padding:8px 10px 9px;
  font-size:9.5px;font-weight:800;color:#f6dfb8;line-height:1.35;text-align:center;
  background:rgba(30,18,10,.4);border-top:1px dashed rgba(255,225,180,.2);letter-spacing:.2px}
.spg.spg-pixel .spg-board-foot-star{color:#ffcf7a;font-size:9px;line-height:1}
.spg.spg-pixel .spg-board-empty{
  display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:4px;
  padding:14px 8px;position:relative}
.spg.spg-pixel .spg-board-empty:before{
  content:"";position:absolute;inset:8px 2px;border:1.5px dashed rgba(255,228,184,.24);border-radius:12px;pointer-events:none}
.spg.spg-pixel .spg-board-emoji{font-size:36px;line-height:1;margin-bottom:2px;filter:drop-shadow(0 3px 4px rgba(0,0,0,.35))}
.spg.spg-pixel .spg-board-t{
  font-family:'KaiTi','STKaiti',serif;font-size:17px;font-weight:900;color:#ffecc8;
  text-shadow:1px 1px 0 #2a160a;letter-spacing:.6px}
.spg.spg-pixel .spg-board-d{font-size:10.5px;line-height:1.6;color:#e3cba6;max-width:204px}
.spg.spg-pixel .spg-board-go{
  margin-top:8px;height:28px;padding:0 14px;border-radius:7px;cursor:pointer;
  border:1.5px solid #6b3a12;color:#3a1c06;font-family:inherit;font-size:10.5px;font-weight:900;
  background:linear-gradient(180deg,#f6b565,#e07f26);
  box-shadow:inset 0 1px 0 rgba(255,244,220,.7),0 2px 0 #6b3a12}
.spg.spg-pixel .spg-board-go:hover{filter:brightness(1.05)}
.spg.spg-pixel .spg-board-go:active{transform:translateY(1px)}

/* 纸条：奶油纸 + 顶部和纸胶带；勾选框/进度/奖励/按钮保持原语义 */
.spg.spg-pixel .spg-qnote{
  position:relative;display:flex;align-items:flex-start;gap:8px;flex:0 0 auto;
  padding:10px 10px 9px;border:1.5px solid #dcc59c;border-radius:9px;
  background:
    radial-gradient(120% 90% at 20% 0%,rgba(255,255,255,.7),transparent 55%),
    linear-gradient(180deg,#fffdf6,#f9eed8 70%,#f2e2c4);
  box-shadow:0 2px 0 rgba(60,38,16,.28),0 5px 12px rgba(20,10,4,.22),inset 0 1px 0 #fff;
  color:#3a2410;cursor:default;
  transition:transform .12s,box-shadow .12s,filter .12s}
.spg.spg-pixel .spg-qnote:before{
  content:"";position:absolute;left:50%;top:-5px;width:36px;height:9px;margin-left:-18px;border-radius:2px;
  background:linear-gradient(180deg,rgba(244,206,148,.94),rgba(230,185,120,.88));
  box-shadow:0 1px 2px rgba(60,38,16,.25);transform:rotate(-1.6deg);pointer-events:none}
.spg.spg-pixel .spg-qnote:hover{filter:brightness(1.02);transform:translateY(-1px)}
.spg.spg-pixel .spg-qnote:active{transform:translateY(0)}
.spg.spg-pixel .spg-qnote:not(.grow){cursor:default}
.spg.spg-pixel .spg-qnote:not(.grow):hover{filter:none;transform:none}
.spg.spg-pixel .spg-qnote.grow{cursor:pointer;background:
  radial-gradient(120% 90% at 20% 0%,rgba(255,255,255,.72),transparent 55%),
  linear-gradient(170deg,#fffaf0,#f7e8c9 68%,#f0dcb4)}
.spg.spg-pixel .spg-qnote.done{box-shadow:0 2px 0 rgba(60,38,16,.24),0 4px 10px rgba(20,10,4,.18),inset 0 0 0 1px rgba(63,122,58,.26),inset 0 1px 0 #fff}
.spg.spg-pixel .spg-qnote.claimed{filter:saturate(.55) brightness(.96);opacity:.86;cursor:default;transform:none}
.spg.spg-pixel .spg-qnote.claimed:hover{filter:saturate(.55) brightness(.96);transform:none}
.spg.spg-pixel .spg-note-box{
  flex:0 0 18px;width:18px;height:18px;margin-top:1px;border-radius:6px;border:1.5px solid #b28a58;
  background:radial-gradient(circle at 40% 30%,#fffdf7,#f2e5cc);
  box-shadow:inset 0 1px 2px rgba(90,60,30,.18);display:flex;align-items:center;justify-content:center;
  font-size:11px;font-weight:900;color:#fff;line-height:1;box-sizing:border-box}
.spg.spg-pixel .spg-note-box.done{
  background:linear-gradient(180deg,#6fb35f,#3f7a3a);border-color:#2c5a28;
  box-shadow:inset 0 1px 0 rgba(255,255,255,.35),0 1px 0 rgba(30,60,25,.35)}
.spg.spg-pixel .spg-note-main{flex:1 1 auto;min-width:0}
.spg.spg-pixel .spg-note-top{display:flex;align-items:center;gap:5px;min-width:0}
.spg.spg-pixel .spg-note-q{
  flex:1 1 auto;min-width:0;font-family:'Microsoft YaHei UI','SimSun',serif;font-size:13px;font-weight:900;
  line-height:1.35;color:#33210f;word-break:break-word;letter-spacing:.1px}
.spg.spg-pixel .spg-qnote.grow .spg-note-q{font-family:'KaiTi','STKaiti',serif;font-size:14.5px}
.spg.spg-pixel .spg-prog-num{
  flex:0 0 auto;font-size:9px;font-weight:900;color:#8a5a2b;font-variant-numeric:tabular-nums;
  padding:1px 5px;border-radius:999px;background:rgba(160,120,70,.12);border:1px solid rgba(160,120,70,.22);line-height:1.3}
.spg.spg-pixel .spg-note-howrow{display:flex;align-items:center;gap:6px;margin-top:4px;min-width:0}
.spg.spg-pixel .spg-note-how{
  flex:1 1 auto;min-width:0;font-size:10.5px;line-height:1.4;color:#8a6a3c;word-break:break-word;letter-spacing:.1px}
.spg.spg-pixel .spg-qnote .spg-reward{display:inline-flex;align-items:center;gap:2px;flex:0 0 auto;margin-left:0;min-width:0;white-space:nowrap}
.spg.spg-pixel .spg-qnote .spg-reward img{width:15px;height:15px;object-fit:contain;display:block}
.spg.spg-pixel .spg-qnote .spg-reward-rar{
  display:inline-block;padding:0 4px;border-radius:4px;font-size:8px;font-weight:900;line-height:13px;
  color:#fff;letter-spacing:.1px}
.spg.spg-pixel .spg-qnote .spg-reward-rar.common{background:#9b8c7c}
.spg.spg-pixel .spg-qnote .spg-reward-rar.rare{background:#5ba3e0}
.spg.spg-pixel .spg-qnote .spg-reward-rar.epic{background:#a678d8}
.spg.spg-pixel .spg-qnote .spg-reward-rar.legendary{background:#e3ae36;color:#4a3200}
.spg.spg-pixel .spg-qnote .spg-reward-rar.ticket{background:#b5651d}
.spg.spg-pixel .spg-qnote .spg-reward-rar.knowledge{background:#5b6fa8}
.spg.spg-pixel .spg-qnote .spg-reward-rar.flower{background:#c26a8a}
.spg.spg-pixel .spg-qnote .spg-reward-txt{font-size:8.5px;font-weight:700;color:#8a6a3c}
.spg.spg-pixel .spg-note-where,
.spg.spg-pixel .spg-note-claim{
  flex:0 0 auto;height:22px;padding:0 8px;border-radius:6px;cursor:pointer;font-family:inherit;
  font-size:9.5px;font-weight:900;color:#5a3410;letter-spacing:.2px;white-space:nowrap;
  background:linear-gradient(180deg,#ffe6ae,#f0c46c);border:1.5px solid #a8763a;
  box-shadow:inset 0 1px 0 #fff6dc,0 1px 0 rgba(80,50,20,.35);display:inline-flex;align-items:center;justify-content:center}
.spg.spg-pixel .spg-note-where:hover,
.spg.spg-pixel .spg-note-claim:hover{filter:brightness(1.05)}
.spg.spg-pixel .spg-note-where:active,
.spg.spg-pixel .spg-note-claim:active{transform:translateY(1px)}
.spg.spg-pixel .spg-note-where.focus{background:linear-gradient(180deg,#ffd9c2,#f3b083);border-color:#b5651d;color:#4a2208}
.spg.spg-pixel .spg-note-where.canteen{background:linear-gradient(180deg,#f8e7a8,#e7c064);border-color:#a8763a}
.spg.spg-pixel .spg-note-talkgo{
  flex:0 0 auto;font-size:9.5px;font-weight:900;color:#a2531a;letter-spacing:.2px;white-space:nowrap;
  padding:2px 3px;line-height:1.2}
.spg.spg-pixel .spg-note-claimed{
  flex:0 0 auto;font-size:8.5px;font-weight:800;color:#8a6a3c;border:1px solid #c9a96b;border-radius:999px;padding:0 5px;line-height:14px}
.spg.spg-pixel .spg-note-flag{
  position:absolute;right:8px;top:-8px;z-index:2;padding:1px 6px;border-radius:999px;
  font-size:8px;font-weight:900;color:#7a1f16;letter-spacing:.2px;white-space:nowrap;
  background:linear-gradient(180deg,#ffe0a8,#f6bd62);border:1px solid #b8893f;
  box-shadow:0 1px 0 rgba(0,0,0,.25)}
.spg.spg-pixel .spg-stamp{
  position:absolute;right:8px;bottom:6px;transform:rotate(-8deg);padding:1px 5px;border-radius:4px;
  border:1.5px solid #b3342a;color:#b3342a;background:rgba(255,242,226,.72);
  font-size:8.5px;font-weight:900;letter-spacing:1px;line-height:1.25;opacity:.9;pointer-events:none}
.spg.spg-pixel .spg-qnote.claimed .spg-note-main{padding-right:42px}

/* 展开对话：另外两张收成一行标题条，对话纸填满余下高度 */
.spg.spg-pixel .spg-board-open .spg-board-scroll{gap:6px}
.spg.spg-pixel .spg-strip{
  flex:0 0 auto;display:flex;align-items:center;gap:6px;min-height:32px;padding:4px 8px;
  border:1.5px solid #dcc59c;border-radius:8px;color:#4a321c;font-size:10.5px;
  background:linear-gradient(180deg,#fffdf6,#f6ecd8);box-shadow:0 2px 0 rgba(60,38,16,.16)}
.spg.spg-pixel .spg-strip .spg-note-box{width:13px;height:13px;flex:0 0 13px;margin:0;border-radius:5px;font-size:8px}
.spg.spg-pixel .spg-strip-t{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:800}
.spg.spg-pixel .spg-strip-tag{flex:0 0 auto;font-size:8px;font-weight:800;color:#8a6a3c;border:1px solid #c9a96b;border-radius:4px;padding:1px 4px;line-height:1.2}
.spg.spg-pixel .spg-strip.claimed{filter:saturate(.6);opacity:.82}
.spg.spg-pixel .spg-strip-claim{
  flex:0 0 auto;height:22px;padding:0 8px;border-radius:6px;border:1.5px solid #a8763a;cursor:pointer;
  font-family:inherit;font-size:9.5px;font-weight:900;color:#5a3410;
  background:linear-gradient(180deg,#ffe6ae,#f0c46c);box-shadow:0 1px 0 rgba(80,50,20,.35)}
.spg.spg-pixel .spg-sheet{
  flex:1 1 auto;min-height:0;display:flex;flex-direction:column;position:relative;
  padding:10px 10px 9px;border:1.5px solid #dcc59c;border-radius:10px;color:#3a2410;
  background:
    radial-gradient(120% 90% at 20% 0%,rgba(255,255,255,.72),transparent 55%),
    linear-gradient(180deg,#fffdf6,#f8eed9 72%,#f1e2c6);
  box-shadow:0 3px 0 rgba(60,38,16,.22),0 8px 18px rgba(20,10,4,.24),inset 0 1px 0 #fff}
.spg.spg-pixel .spg-sheet-head{flex:0 0 auto;display:flex;align-items:center;gap:5px;margin-bottom:2px}
.spg.spg-pixel .spg-sheet-kicker{font-family:'KaiTi','STKaiti',serif;font-size:11px;font-weight:900;color:#a2531a;letter-spacing:.7px}
.spg.spg-pixel .spg-sheet-dot{color:#c0392b;font-size:7px;line-height:1}
.spg.spg-pixel .spg-sheet-q{
  flex:0 0 auto;font-family:'KaiTi','STKaiti',serif;font-size:17px;font-weight:900;line-height:1.35;
  color:#33210f;padding-bottom:7px;border-bottom:1px dashed rgba(150,110,60,.35);margin-bottom:7px;letter-spacing:.2px}
.spg.spg-pixel .spg-sheet-turns{
  flex:1 1 auto;min-height:0;overflow-y:auto;padding:2px 3px 2px 0;display:flex;flex-direction:column;gap:7px;
  scrollbar-width:thin;scrollbar-color:#d9b98a transparent}
.spg.spg-pixel .spg-sheet-turns::-webkit-scrollbar{width:5px}
.spg.spg-pixel .spg-sheet-turns::-webkit-scrollbar-thumb{background:#d9b98a;border-radius:9px}
.spg.spg-pixel .spg-turn{display:flex;align-items:flex-start;gap:5px;max-width:95%;margin:0}
.spg.spg-pixel .spg-turn-pig{align-self:flex-start}
.spg.spg-pixel .spg-turn-me{align-self:flex-end;flex-direction:row-reverse}
.spg.spg-pixel .spg-who{
  flex:0 0 auto;font-size:8px;font-weight:900;color:#7a3f1a;line-height:1.4;margin-top:2px;
  padding:1px 5px;border-radius:999px;background:rgba(160,120,70,.14);border:1px solid rgba(160,120,70,.24);white-space:nowrap}
.spg.spg-pixel .spg-turn-me .spg-who{color:#fff8ec;background:#b5651d;border-color:#8a4a12}
.spg.spg-pixel .spg-turn-txt{
  flex:0 1 auto;min-width:0;font-size:11.5px;line-height:1.55;color:#3a2817;word-break:break-word;
  padding:6px 8px;border-radius:9px 9px 9px 3px;background:#fffaf0;border:1px solid #e2cda6;
  box-shadow:0 1px 2px rgba(80,50,20,.12)}
.spg.spg-pixel .spg-turn-pig .spg-turn-txt{font-family:'KaiTi','STKaiti','Microsoft YaHei UI',serif;font-size:12px;color:#4a3520}
.spg.spg-pixel .spg-turn-me .spg-turn-txt{
  background:linear-gradient(180deg,#ffe9c2,#f8d59a);border-color:#d9b37a;border-radius:9px 9px 3px 9px;
  color:#3a2410;font-weight:700;box-shadow:0 1px 2px rgba(80,50,20,.14)}
.spg.spg-pixel .spg-thinking .spg-turn-txt{color:#a08a6a;letter-spacing:2px}
.spg.spg-pixel .spg-sleepy{align-self:center;font-size:11px;color:#8a6a3c;font-weight:900;letter-spacing:3px;padding:1px 0}
.spg.spg-pixel .spg-sheet-err{flex:0 0 auto;margin-top:4px;font-size:9.5px;font-weight:800;color:#b3342a;line-height:1.35}
.spg.spg-pixel .spg-sheet-hint{flex:0 0 auto;margin-top:4px;font-size:9px;line-height:1.4;color:#8a6a3c}
.spg.spg-pixel .spg-say{display:flex;align-items:center;gap:5px;flex:0 0 auto;margin-top:7px}
.spg.spg-pixel .spg-inp{
  flex:1 1 auto;min-width:0;height:32px;padding:0 9px;border-radius:8px;border:1.5px solid #c9a96b;
  background:#fffdf7;color:#3a2410;font-family:inherit;font-size:11px;outline:none;
  box-shadow:inset 0 1px 3px rgba(90,60,30,.12);box-sizing:border-box}
.spg.spg-pixel .spg-inp:focus{border-color:#b5651d;box-shadow:0 0 0 2px rgba(232,150,70,.2),inset 0 1px 3px rgba(90,60,30,.1)}
.spg.spg-pixel .spg-inp::placeholder{color:#b09a80}
.spg.spg-pixel .spg-send{
  flex:0 0 32px;width:32px;height:32px;border-radius:50%;border:1.5px solid #6b3a12;cursor:pointer;
  background:linear-gradient(180deg,#f6b565,#e07f26);color:#3a1c06;font-family:inherit;font-size:15px;font-weight:900;
  line-height:1;padding:0;box-shadow:inset 0 1px 0 rgba(255,244,220,.7),0 2px 0 #6b3a12}
.spg.spg-pixel .spg-send:hover:not(:disabled){filter:brightness(1.05)}
.spg.spg-pixel .spg-send:active:not(:disabled){transform:translateY(1px)}
.spg.spg-pixel .spg-send:disabled{opacity:.42;cursor:default;filter:saturate(.45);box-shadow:inset 0 1px 0 rgba(255,244,220,.3)}
.spg.spg-pixel .spg-closelink{
  flex:0 0 auto;background:none;border:0;padding:2px 3px;font-family:inherit;font-size:9px;font-weight:800;
  color:#8a6a3c;cursor:pointer;text-decoration:underline;white-space:nowrap}
.spg.spg-pixel .spg-closelink:hover{color:#a2531a}
.spg.spg-pixel .spg-sheet-end{display:flex;align-items:center;gap:7px;flex:0 0 auto;margin-top:7px;min-height:34px}
.spg.spg-pixel .spg-seal{
  display:inline-flex;align-items:center;justify-content:center;padding:2px 8px;border-radius:5px;
  border:1.5px solid #b3342a;color:#b3342a;font-family:'KaiTi','STKaiti',serif;font-size:11px;font-weight:900;
  letter-spacing:2px;transform:rotate(-4deg);background:rgba(255,244,228,.7);box-shadow:0 1px 0 rgba(0,0,0,.12)}
.spg.spg-pixel .spg-accept,
.spg.spg-pixel .spg-wake{
  height:28px;padding:0 12px;border-radius:7px;cursor:pointer;font-family:inherit;font-size:10.5px;font-weight:900;
  border:1.5px solid #6b3a12;color:#3a1c06;background:linear-gradient(180deg,#f6b565,#e07f26);
  box-shadow:inset 0 1px 0 rgba(255,244,220,.7),0 2px 0 #6b3a12}
.spg.spg-pixel .spg-accept{margin-left:auto}
.spg.spg-pixel .spg-wake{background:linear-gradient(180deg,#dfe9f2,#b9cfe0);border-color:#5a7186;color:#26394a;box-shadow:inset 0 1px 0 #fff,0 2px 0 #455a6b}
.spg.spg-pixel .spg-accept:hover,
.spg.spg-pixel .spg-wake:hover{filter:brightness(1.05)}

/* —— 日记：鲨猪的碎碎念（贴纸/胶带/涂鸦风；用户 2026-12-15：别矫情，有趣一点） —— */
.spg.spg-pixel .spg-diary-page{
  position:absolute;left:10px;right:10px;top:100px;bottom:10px;z-index:12;margin:0;padding:0;
  display:flex;flex-direction:column;min-height:0}
.spg.spg-pixel .spg-diary-top{
  flex:0 0 auto;display:flex;align-items:center;justify-content:space-between;gap:6px;padding:0 2px 7px;color:#ffecc8}
.spg.spg-pixel .spg-diary-kicker{
  display:inline-flex;align-items:center;gap:4px;font-family:'Microsoft YaHei UI','YouYuan','幼圆',sans-serif;
  font-size:16px;font-weight:900;letter-spacing:.8px;color:#fff2cc;text-shadow:1px 1px 0 #2a160a;white-space:nowrap}
.spg.spg-pixel .spg-diary-kicker-ico{font-size:17px;line-height:1;transform:rotate(-8deg);filter:drop-shadow(0 1px 1px rgba(0,0,0,.35))}
.spg.spg-pixel .spg-diary-meta{display:inline-flex;align-items:center;gap:4px;font-size:9px;font-weight:900;min-width:0;flex-wrap:nowrap}
.spg.spg-pixel .spg-diary-week{
  padding:2px 6px;border-radius:999px;background:#ffe08a;color:#5a3410;border:1px solid #8a5a22;
  line-height:1.2;box-shadow:0 1px 0 rgba(0,0,0,.25);white-space:nowrap}
.spg.spg-pixel .spg-diary-style{
  padding:2px 6px;border-radius:999px;background:#ffd3c2;color:#7a2f1a;border:1px solid #b56545;
  line-height:1.2;box-shadow:0 1px 0 rgba(0,0,0,.2);white-space:nowrap}
.spg.spg-pixel .spg-diary-count{
  padding:2px 6px;border-radius:999px;background:rgba(30,18,10,.5);border:1px solid rgba(255,220,170,.28);color:#ffefd2;
  line-height:1.2;letter-spacing:.1px;white-space:nowrap;font-variant-numeric:tabular-nums}
.spg.spg-pixel .spg-diary-paper{
  position:relative;flex:1 1 auto;min-height:0;display:flex;flex-direction:column;margin:0;
  padding:17px 16px 10px 18px;border:2px solid #5a3a1e;border-radius:14px;
  background:
    radial-gradient(rgba(205,160,90,.20) 1px,transparent 1.4px) 0 0/13px 13px,
    linear-gradient(180deg,#fffdf4,#fff7df 58%,#ffefc4);
  box-shadow:0 5px 0 rgba(60,38,16,.32),0 10px 22px rgba(10,6,2,.46),inset 0 1px 0 #fff;
  overflow:hidden;color:#3a2b1c}
/* 顶端彩色和纸胶带 + 右上角猪猪贴纸（伪元素不进入 textContent，空页契约仍是「纸上只有日期+箭头」） */
.spg.spg-pixel .spg-diary-paper:before{
  content:"";position:absolute;left:50%;top:-6px;width:64px;height:14px;margin-left:-32px;border-radius:2px;
  background:repeating-linear-gradient(90deg,#ffb35f 0 8px,#fff3d0 8px 12px,#7cc8f2 12px 20px,#fff3d0 20px 24px);
  box-shadow:0 1px 2px rgba(60,38,16,.25);transform:rotate(-2.4deg);pointer-events:none;z-index:3;opacity:.95}
.spg.spg-pixel .spg-diary-paper:after{
  content:"🐷";position:absolute;right:10px;top:7px;font-size:21px;line-height:1;transform:rotate(10deg);
  filter:drop-shadow(0 1px 1px rgba(0,0,0,.22));pointer-events:none;z-index:2;opacity:.95}
/* 日期做成撕页日历贴纸：真文字只有 12/01，『今日』是伪元素 */
.spg.spg-pixel .spg-diary-date{
  flex:0 0 auto;align-self:flex-start;display:inline-flex;flex-direction:column;align-items:flex-start;gap:0;
  margin:2px 0 2px 2px;padding:4px 11px 6px;border:2px solid #5a3a1e;border-radius:10px;
  background:linear-gradient(180deg,#ffe08a,#ffb84d);color:#4a2208;
  font-family:'Arial Rounded MT Bold','Microsoft YaHei UI','YouYuan',sans-serif;font-size:23px;font-weight:900;line-height:.98;letter-spacing:1.2px;
  box-shadow:0 2px 0 #5a3a1e,inset 0 1px 0 #fff3c4;transform:rotate(-2deg)}
.spg.spg-pixel .spg-diary-date:before{
  content:"今日";font-family:'Microsoft YaHei UI',sans-serif;font-size:8px;font-weight:900;letter-spacing:2.5px;line-height:1;color:#7a3f1a;margin-bottom:2px}
.spg.spg-pixel .spg-diary-writing{
  flex:0 0 auto;align-self:flex-start;display:inline-flex;align-items:center;gap:4px;margin-top:7px;padding:3px 9px;border-radius:999px;
  border:1.5px dashed #d9a44a;background:#fff3c4;color:#8a4a12;
  font-family:'Microsoft YaHei UI','YouYuan',sans-serif;font-size:11px;font-weight:900;letter-spacing:.4px}
.spg.spg-pixel .spg-diary-writing:before{content:"✏️";font-size:12px;line-height:1;animation:spgPenNib 1.1s ease-in-out infinite}
@keyframes spgPenNib{0%,100%{transform:translateY(0) rotate(0)}50%{transform:translateY(-1px) rotate(-10deg)}}
.spg.spg-pixel .spg-diary-body{
  flex:1 1 auto;min-height:0;margin:8px 0 38px;padding:0 4px 0 0;overflow-y:auto;
  scrollbar-width:thin;scrollbar-color:#e0b864 transparent}
.spg.spg-pixel .spg-diary-body::-webkit-scrollbar{width:5px}
.spg.spg-pixel .spg-diary-body::-webkit-scrollbar-thumb{background:#e0b864;border-radius:9px}
.spg.spg-pixel .spg-diary-p{
  position:relative;margin:0 0 .78em;padding:0 2px 0 15px;
  font-family:'Microsoft YaHei UI','YouYuan','幼圆','SimSun',sans-serif;font-size:14px;line-height:1.82;color:#3a2b1c;
  letter-spacing:.1px;word-break:break-word}
.spg.spg-pixel .spg-diary-p:before{
  content:"▸";position:absolute;left:1px;top:0;color:#e8792b;font-size:11px;line-height:25.5px;font-weight:900}
.spg.spg-pixel .spg-diary-p:last-child{margin-bottom:0}
.spg.spg-pixel .spg-diary-body.spg-diary-fresh{animation:spgDiaryFade .2s ease-out both}
@keyframes spgDiaryFade{from{opacity:0;transform:translateY(3px)}to{opacity:1;transform:none}}
/* 写完了的贴纸；空页不渲染（空页只有日期 + 箭头） */
.spg.spg-pixel .spg-diary-sign{
  position:absolute;left:50%;bottom:11px;transform:translateX(-50%) rotate(-3deg);z-index:2;
  padding:2px 9px;border-radius:8px;background:#fff3c4;border:1.5px dashed #d9a44a;color:#8a4a12;
  font-size:9px;font-weight:900;letter-spacing:.5px;white-space:nowrap;
  box-shadow:0 1px 0 rgba(60,38,16,.18);pointer-events:none}
/* 空页的摸鱼贴纸（纸外；不破坏纸上 textContent 的空页契约） */
.spg.spg-pixel .spg-diary-blanknote{
  position:absolute;left:50%;top:50%;transform:translate(-50%,-50%) rotate(-2.5deg);z-index:4;
  padding:10px 15px;border-radius:10px;background:linear-gradient(180deg,#fff7c9,#ffe9a1);border:2px dashed #b8893f;
  color:#5a3410;font-family:'Microsoft YaHei UI','YouYuan','幼圆',sans-serif;font-size:13px;font-weight:900;
  letter-spacing:.3px;white-space:nowrap;box-shadow:0 4px 10px rgba(60,38,16,.22);pointer-events:none}
.spg.spg-pixel .spg-diary-blanknote:before{
  content:"";position:absolute;left:50%;top:-7px;width:34px;height:10px;margin-left:-17px;border-radius:2px;
  background:repeating-linear-gradient(90deg,#ffb35f 0 6px,#fff3d0 6px 9px,#7cc8f2 9px 15px,#fff3d0 15px 18px);
  transform:rotate(-2deg);box-shadow:0 1px 2px rgba(60,38,16,.2)}
.spg.spg-pixel .spg-diary-arrow{
  position:absolute;bottom:8px;width:30px;height:30px;padding:0;z-index:3;display:flex;align-items:center;justify-content:center;
  border:2px solid #5a3a1e;border-radius:50%;background:linear-gradient(180deg,#ffe08a,#ffb84d);color:#4a2208;
  font-family:'Arial Rounded MT Bold',Georgia,serif;font-size:18px;font-weight:900;line-height:1;cursor:pointer;
  box-shadow:0 2px 0 #5a3a1e,inset 0 1px 0 #fff3c4;transition:filter .12s,transform .1s}
.spg.spg-pixel .spg-diary-arrow.prev{left:9px}
.spg.spg-pixel .spg-diary-arrow.next{right:9px}
.spg.spg-pixel .spg-diary-arrow:hover:not(:disabled){filter:brightness(1.05);transform:translateY(-1px)}
.spg.spg-pixel .spg-diary-arrow:active:not(:disabled){transform:translateY(0) scale(.96)}
.spg.spg-pixel .spg-diary-arrow:disabled{opacity:.32;cursor:default;box-shadow:0 1px 0 rgba(60,38,16,.25);filter:saturate(.5)}
.spg.spg-pixel .spg-diary-edge{
  position:absolute;top:0;bottom:0;width:22px;padding:0;border:0;z-index:1;background:transparent;cursor:pointer}
.spg.spg-pixel .spg-diary-edge.prev{left:0}
.spg.spg-pixel .spg-diary-edge.next{right:0}
.spg.spg-pixel .spg-diary-edge.prev:hover:not(:disabled){background:linear-gradient(90deg,rgba(150,110,60,.08),transparent)}
.spg.spg-pixel .spg-diary-edge.next:hover:not(:disabled){background:linear-gradient(270deg,rgba(150,110,60,.08),transparent)}
.spg.spg-pixel .spg-diary-edge:disabled{cursor:default}

@media (prefers-reduced-motion: reduce){
  .spg.spg-pixel .spg-chef .spg-chef-img,
  .spg.spg-pixel .spg-ambient i,
  .spg.spg-pixel .spg-scene .spg-ambient:before,
  .spg.spg-pixel .spg-scene .spg-ambient:after,
  .spg.spg-pixel .spg-wheelboard .spg-prize:before{animation:none!important}
  .spg.spg-pixel .spg-scene .spg-ambient i.stm{opacity:.35;transform:translateY(-10px) scale(1.15)}
  .spg.spg-pixel .spg-chef,.spg.spg-pixel .spg-chef .spg-chef-img{transition:none!important}
  .spg.spg-pixel .spg-diary-writing:before{animation:none!important}
  .spg.spg-pixel .spg-qnote,.spg.spg-pixel .spg-board-bar i{transition:none!important}
}
`;

    /** 注入食堂 V4 皮肤（页面只注入一次；必须晚于 PANEL_CSS 才能覆盖旧像素规则） */
    function ensureCanteenV4Css() {
      try {
        if (typeof document === 'undefined' || !document.head) return;
        if (document.getElementById('sharkpig-games-canteen-v4-css')) return;
        const el = document.createElement('style');
        el.id = 'sharkpig-games-canteen-v4-css';
        el.textContent = CANTEEN_V4_CSS;
        document.head.appendChild(el);
      } catch {
        /* ignore */
      }
    }

    /** 内联 SVG 图标（不用 mask/data URI，避免被页面 CSP 拦掉） */
    const ICON_PATHS = {
      play: ['M8 5v14l11-7z'],
      pause: ['M6 5h4v14H6zM14 5h4v14h-4z'],
      close: ['M6.4 5 5 6.4 10.6 12 5 17.6 6.4 19 12 13.4 17.6 19 19 17.6 13.4 12 19 6.4 17.6 5 12 10.6z'],
      skip: ['M6 5l10 7-10 7zM18 5h2.5v14H18z'],
      pin: ['M12 2a7 7 0 0 0-7 7c0 5.1 7 13 7 13s7-7.9 7-13a7 7 0 0 0-7-7zm0 9.6A2.6 2.6 0 1 1 12 6.4a2.6 2.6 0 0 1 0 5.2z'],
  gift: ['M3 9.5h18V12H3zM4.5 12h15v9h-15zM10 9.5h4v11.5h-4zM12 9.5C10 9.5 7 9 7 6.8 7 5.5 8 4.5 9.3 4.5c2.2 0 2.7 3 2.7 5zm0 0c2 0 5-.5 5-2.7 0-1.3-1-2.3-2.3-2.3-2.2 0-2.7 3-2.7 5z'],
      ticket: ['M3 7h18v3.2a1.8 1.8 0 0 0 0 3.6V17H3v-3.2a1.8 1.8 0 0 0 0-3.6z', 'M15 7v10'],
      book: ['M5 4h9a4 4 0 0 1 4 4v12H9a4 4 0 0 0-4 4V4z', 'M9 4v16'],
      bell: ['M12 3a5 5 0 0 0-5 5v3.6l-1.6 2.6a1 1 0 0 0 .85 1.5h11.5a1 1 0 0 0 .85-1.5L17 11.6V8a5 5 0 0 0-5-5Zm0 17a2.6 2.6 0 0 0 2.55-2h-5.1A2.6 2.6 0 0 0 12 20Z'],
      bellOff: ['M4 4l16 16', 'M9.5 8a2.5 2.5 0 0 1 5 0v2', 'M6.8 15.5 8 13.6V11', 'M9.5 18h5a2.6 2.6 0 0 1-5 0Z'],
      bowl: ['M3 11h18a9 9 0 0 1-18 0z', 'M8 6.2h2.2v3.4H8zM12.9 5.2h2.2v4.4h-2.2zM17 6.2h2v3.4h-2z'],
      drop: ['M12 2.6c3.5 4.3 6 7.4 6 10.4a6 6 0 0 1-12 0c0-3 2.5-6.1 6-10.4z'],
    };

    const Ico = (name, opts) => {
      const o = opts || {};
      const size = o.size || 14;
      const paths = ICON_PATHS[name] || [];
      return h(
        'svg',
        {
          key: o.key,
          viewBox: '0 0 24 24',
          width: size,
          height: size,
          fill: 'currentColor',
          style: { flex: '0 0 auto', display: 'block', color: o.color || 'inherit' },
          'aria-hidden': 'true',
        },
        ...paths.map((d, i) => h('path', { key: i, d })),
      );
    };

    function Panels() {
      const [st, setSt] = useState(null);
      const [which, setWhich] = useState(null);
      const [minutes, setMinutes] = useState(25);
      const [busy, setBusy] = useState(false);
      const [dragging, setDragging] = useState(false);
      const [selected, setSelected] = useState(null);
      const [showAll, setShowAll] = useState(false);
      // 奶蛙厨师样式（clay/ink/flat/chibi）：不设换装按钮、不写 localStorage。
      // 每次点开食堂随机固定一套，本次打开期间不变；关掉再开重新摇一次（避开上一次，免得连开两次都一样）。
      // 截图夹具可用 window.__spgChefStyle 强制。
      const [chefStyle, setChefStyle] = useState(() => {
        try {
          const forced = typeof window !== 'undefined' && window.__spgChefStyle;
          if (forced && CANTEEN_CHEF_STYLES.some((s) => s.id === forced)) return forced;
        } catch { /* ignore */ }
        return CANTEEN_CHEF_STYLES[Math.floor(Math.random() * CANTEEN_CHEF_STYLES.length)].id;
      });
      const chefFirstOpen = useRef(true);
      const chefLastStyle = useRef('');
      // 食堂内的页签：'scene'（默认，像素场景）/ 'quests'（委托布告栏）。
      // 只在食堂面板里生效；打开面板永远回到 scene，不能因为上次停在委托就改变默认形态。
      const [canteenTab, setCanteenTab] = useState('scene');
      // 长本事那张纸条（dim === 'grow'）：展开的对话纸 + 本地对话状态。
      // 对话内容不落客户端存档，刷新后从 /state.quests 重建（只保留服务端的 done/claimed）。
      const [questOpen, setQuestOpen] = useState('');
      const [talk, setTalk] = useState(null);   // { id, turns:[{who,text}], thinking, closeReason, error, started }
      const [talkInput, setTalkInput] = useState('');
      const [talkDone, setTalkDone] = useState({});   // 本地已「收下」的 id：收起后立刻变已完成纸条
      const thinkTimer = useRef(0);
      // 截图辅助：?sel=xxx 时自动选中（仅调试用）
      useEffect(() => {
        try {
          const ww = window.__wantWheel;
          if (ww) { window.setTimeout(() => { try { setWheelOpen(true); } catch (e) {} }, 500); }
          if (window.__wantMenu) { window.setTimeout(() => { try { setShowAll(true); } catch (e) {} }, 500); }
          if (window.__forcePrize) { window.setTimeout(() => { try { window.__lastMeal = { ok: true, got: { key: window.__forcePrize, item: {} } }; setWheelOpen(true); setWheelMsg('领到 '); } catch (e) {} }, 600); }
          const w = window.__wantSel;
          if (w) { window.setTimeout(() => setSelected(w), 400); }
          // 截图夹具：?tab=quests|diary 直接落到子页（只调试用；正常打开仍默认食堂）
          if (window.__wantCanteenTab === 'quests' || window.__wantCanteenTab === 'diary') {
            const wt = window.__wantCanteenTab;
            window.setTimeout(() => { try { setCanteenTab(wt); } catch (e) {} }, 500);
          }
        } catch { /* ignore */ }
      }, []);
      const [placing, setPlacing] = useState(false);

      // 换选中项时退出投放态（否则上次残留的 placing 会让"点牌子=直接投放"）
      // 注意：不能依赖 which——点「放桌上」会先把面板关掉（which=null），依赖 which 会让投放态被自己取消
      useEffect(() => { setPlacing(false); }, [selected]);

      // ---------- 投放模式：不加任何覆盖层，只等下一次点击 ----------
      // （不新建全屏 div：用户明确不要遮罩；直接挂 window 捕获监听，点哪儿放哪儿）
      useEffect(() => {
        if (!placing || !selected) return;
        const item = st.catalog[selected];
        const prevCursor = document.body.style.cursor;
        document.body.style.cursor = 'crosshair';

        const doPlace = async (x0, y0) => {
          const x = Math.max(0.02, Math.min(0.98, x0 / window.innerWidth));
          const y = Math.max(0.02, Math.min(0.98, y0 / window.innerHeight));
          setPlacing(false);
          setWhich(null);
          let halfH = 0.12;
          let from = null;
          try {
            const el = (petElCache && petElCache.isConnected) ? petElCache : document.querySelector('.dsh-pet-root');
            if (el) {
              const rr = el.getBoundingClientRect();
              halfH = rr.height / 2 / window.innerHeight;
              from = {
                x: Math.max(0, Math.min(1, (rr.left + rr.width / 2) / window.innerWidth)),
                y: Math.max(0, Math.min(1, (rr.top + rr.height / 2) / window.innerHeight)),
              };
            }
          } catch { /* ignore */ }
          setFood({ emoji: item ? item.emoji : '🍽', pic: item ? foodPic(selected) : null, x: x0, y: y0, fading: false });
          const res = await act('/feed', { key: selected, mode: 'place', x, y, from, halfH });
          if (res && res.ok === false) {
            setFood(null);
            setToast(res.reason === 'pet-busy' ? '它正忙着专注，先暂停再喂吧' : res.reason === 'too-full' ? '它已经吃不下了' : '没喂成，等它闲下来再试');
            window.setTimeout(() => setToast(''), 3200);
            return;
          }
          setFood((f) => (f ? { ...f, fading: true } : null));
          window.setTimeout(() => setFood(null), 450);
        };

        const onDown = (e) => {
          // 点面板自己不投（否则取消/关闭按钮也被当成投放点）
          if (e.target && e.target.closest && e.target.closest('.spg')) return;
          e.preventDefault();
          e.stopPropagation();
          void doPlace(e.clientX, e.clientY);
        };
        const onKey = (e) => { if (e.key === 'Escape') setPlacing(false); };

        window.addEventListener('pointerdown', onDown, true);
        window.addEventListener('keydown', onKey, true);
        return () => {
          document.body.style.cursor = prevCursor;
          window.removeEventListener('pointerdown', onDown, true);
          window.removeEventListener('keydown', onKey, true);
        };
      }, [placing, selected]);

      const [food, setFood] = useState(null);
      // 直接喂的飞行食物：{ key, pic, t0, rect, fx }；null = 没有叠层
      const [fly, setFly] = useState(null);
      const flyRef = useRef(null);
      const [notice, setNotice] = useState('');
      const [wheelOpen, setWheelOpen] = useState(false);
      const [wheelRot, setWheelRot] = useState(0);
      const [wheelSpin, setWheelSpin] = useState(false);
      const [wheelMsg, setWheelMsg] = useState('');
      const [confirmAbandon, setConfirmAbandon] = useState(false);
      const [toast, setToast] = useState('');
      const [showGuide, setShowGuide] = useState(false);
      const [lastClaimKey, setLastClaimKey] = useState('');
      const [confirmLegend, setConfirmLegend] = useState(false);
      const [offline, setOffline] = useState(false);
      const [awayMin, setAwayMin] = useState(0);   // 离开超过 3 分钟后回来，给一条可操作的提示
      const [pinned, setPinned] = useState(() => {
        try { return window.localStorage.getItem('sharkpig-games:pinned') === '1'; } catch { return false; }
      });
      const [undoMs, setUndoMs] = useState(0);
      const [undoShow, setUndoShow] = useState(false);
      const [, setTick] = useState(0);
      const petRef = useRef(null);
      const closedAt = useRef(0);
      const lastOpenAt = useRef((() => {
        try {
          return Number(window.localStorage.getItem('sharkpig-games:last-open') || 0) || 0;
        } catch {
          return 0;
        }
      })());
      const prevPhase = useRef('');
      const lastSelfAt = useRef(0);
      const chimeRef = useRef(null);
      const minutesTouched = useRef(false);
      const whichRef = useRef(null);   // interval 里读最新面板状态
      const draggingRef = useRef(false);
      const pinnedRef = useRef(false);
      const stRef = useRef(null);
      const hiddenAtRef = useRef(0);
      const pollSkip = useRef(0);
      const offlineRef = useRef(false);
      const pollFail = useRef(0);
      const inflightRef = useRef({});
      const firstSync = useRef(false);
      const pageLoadedAt = useRef(Date.now()).current;
      const tickSkip = useRef(0);
      const lastLocalAt = useRef(0);
      const lastPullAt = useRef(0);
      const pokePull = useRef(null);
      const forcePull = useRef(null);   // 面板打开瞬间强刷（跳过 250ms 硬地板）
      const pokeUntil = useRef(0);   // 交互后 5 秒内保持 1s 轮询   // 点宠物时立刻拉一次，抵消降频带来的延迟
      const lastPosSent = useRef({ x: 0, y: 0, at: 0 });
      const mealTimer = useRef(null);
      const wheelInitN = useRef(0);
      useEffect(() => {
        ensurePanelCss();
        ensureCanteenV4Css();   // 食堂 V4 皮肤：独立 <style>，晚于 PANEL_CSS 注入，覆盖旧像素皮肤
        try {
          if (!window.localStorage.getItem('sharkpig-games:seen-guide')) setShowGuide(true);
        } catch {
          /* ignore */
        }
      }, []);

      // 离开食堂（切番茄钟/旅行/关面板）时合上图鉴，避免下次打开仍停在菜单上。
      useEffect(() => {
        if (which !== 'canteen') setShowAll(false);
      }, [which]);

      // 切到委托/日记时收起场景上的浮层（菜单/转盘），否则切回食堂会「自己又弹开」。
      useEffect(() => {
        if (canteenTab !== 'scene') {
          setShowAll(false);
          setWheelOpen(false);
          setWheelSpin(false);
          setWheelMsg('');
        }
      }, [canteenTab]);

      // 对话纸里新增一句 / 出现思考态时，自动滚到最新一条；否则最新气泡会被输入栏挡在下面。
      useEffect(() => {
        if (!questOpen || !talk) return;
        const el = document.querySelector('.spg-sheet-turns');
        if (el) el.scrollTop = el.scrollHeight;
      }, [talk, questOpen]);

      // 每次点开食堂：随机固定一套奶蛙样式（本次打开不变；关掉再开重新摇，避开上一次）。
      // 截图夹具 window.__spgChefStyle 可强制；不再有换装按钮 / localStorage。
      useEffect(() => {
        if (which !== 'canteen') return;
        try {
          const forced = window.__spgChefStyle;
          if (forced && CANTEEN_CHEF_STYLES.some((s) => s.id === forced)) {
            chefLastStyle.current = forced;
            setChefStyle(forced);
            return;
          }
        } catch { /* ignore */ }
        if (chefFirstOpen.current) {
          chefFirstOpen.current = false;
          chefLastStyle.current = chefStyle;
          return;
        }
        const pool = CANTEEN_CHEF_STYLES.filter((s) => s.id !== chefLastStyle.current);
        const next = pool[Math.floor(Math.random() * pool.length)] || CANTEEN_CHEF_STYLES[0];
        chefLastStyle.current = next.id;
        setChefStyle(next.id);
        // 只随「是否在食堂」变化；chefStyle 用闭包读取当前套即可，不重复摇。
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [which]);

      useEffect(() => {
          // 只报"在不在"：visibilitychange 一次发一条，绝不每秒轮询。
          // /presence 是委托事件流唯一的 app.hide / app.open 来源（离席 ≥10 分钟由宿主记 awayGaps）。
          const postPresence = (payload) => {
            const body = JSON.stringify(payload);
            try {
              if (navigator.sendBeacon) {
                if (navigator.sendBeacon(API + '/presence', body)) return;
              }
            } catch { /* sendBeacon 不可用：退回 fetch */ }
            try {
              fetch(API + '/presence', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body,
                keepalive: true,
              }).catch(() => { /* 断网时静默 */ });
            } catch { /* ignore */ }
          };
          const onVis = () => {
            if (document.hidden) {
              hiddenAtRef.current = Date.now();
              postPresence({ hidden: true });
              return;
            }
            // hiddenAt 为 0（首屏可见 / 刷新后没经历过 hidden）时绝不能算 away：
            // Date.now() - 0 是 1.7e12 毫秒，写进 awayGaps 就是「三千万分钟」的脏数据。
            const hiddenAt = Number(hiddenAtRef.current) || 0;
            hiddenAtRef.current = 0;
            const away = hiddenAt > 0 ? Date.now() - hiddenAt : 0;
            // 只在真的从 hidden 回来时才报 awayMs，其余只报「我还在」
            postPresence(hiddenAt > 0 ? { hidden: false, awayMs: away } : { hidden: false });
            // 离开超过 3 分钟且正在专注：不擅自暂停（切标签查资料很常见），
            // 只在面板里给一条提示 + 一键暂停，把决定权交回用户
            if (hiddenAt > 0 && away > 180000 && stRef.current && stRef.current.phase === 'focus') {
              setAwayMin(Math.round(away / 60000));
            }
          };
          document.addEventListener('visibilitychange', onVis);
          return () => document.removeEventListener('visibilitychange', onVis);
        }, []);

      // 面板关掉/离开食堂时回到默认页签，并清掉展开的对话与思考定时器。
      // 依赖只看 which：切页签（canteenTab）时不能把正在聊的对话清掉。
      useEffect(() => {
        if (which === 'canteen') return;
        setCanteenTab('scene');
        setQuestOpen('');
        setTalk(null);
        setTalkInput('');
        if (thinkTimer.current) { window.clearTimeout(thinkTimer.current); thinkTimer.current = 0; }
      }, [which]);

      useEffect(() => () => {
        if (thinkTimer.current) window.clearTimeout(thinkTimer.current);
      }, []);

      useEffect(() => {
          if (!which) return undefined;
          const panelOutside = (e) => {
            const tgt = e.target;
            if (!tgt || !tgt.closest) return;
            if (tgt.closest('.spg') || tgt.closest('.dsh-pet-root')) return;
            if (pinnedRef.current) return;   // 钉住时点外面不关
            close();
          };
          document.addEventListener('mousedown', panelOutside, true);
          return () => document.removeEventListener('mousedown', panelOutside, true);
        }, [which]);

      useEffect(() => {
        let alive = true;
        const pull = async () => {
          // 分档降频：面板开着 1s；关着 800ms（菜单点击后最多 1 拍就能开面板，SPEC-A3）；页面在后台 10s
          const nowQ = Date.now();
          const hot = Date.now() < pokeUntil.current;
          const gap = document.hidden ? 10000 : (whichRef.current || hot ? 1000 : 800);
          if (nowQ - lastPullAt.current < gap - 60) return;
          lastPullAt.current = nowQ;
          try {
            const r = await fetch(API + '/state', { cache: 'no-store', signal: AbortSignal.timeout ? AbortSignal.timeout(4000) : undefined });
            if (!r.ok) throw new Error('http ' + r.status);   // 交给 catch 计数；原来直接 return，失败被静默吞掉
            const j = await r.json();
            if (!alive) return;
            pollFail.current = 0;
            if (offlineRef.current) { offlineRef.current = false; setOffline(false); }
            // 本地操作后的 1.2s 内忽略轮询快照，避免旧数据把面板打回去
            stRef.current = j;                                 // 面板关着也更新：点击拦截依赖它判断强制状态
            try { window.__spgPhysicsOn = !(j && j.settings && j.settings.physics === false); } catch { /* ignore */ }
            try { window.__spgClickSoundOn = !(j && j.settings && j.settings.clickSound === false); } catch { /* ignore */ }
          // 角色档案来自宿主（换角色包时这里自动跟着变，前端不再写死名字）
          if (j && j.character && j.character.name) PET_NAME = String(j.character.name);
          if (j && j.character) window.__spgChar = j.character;
        try {
          const mf = j && j.canteen && j.canteen.mood;
          window.__spgForcedMemo = mf && mf.forced ? { at: Date.now(), code: mf.code } : null;
        } catch { /* ignore */ }
        if (Date.now() - lastLocalAt.current > 1200) setSt(j);
            // 首次同步：如果接管到一轮"进行中"的专注，明确告诉用户已恢复
            if (!firstSync.current) {
              firstSync.current = true;
              if (j.phase === 'focus' || j.phase === 'paused') {
                setToast('接上了刚才那轮，还剩 ' + Math.max(1, Math.ceil((j.phase === 'paused' ? j.remainMs : Math.max(0, j.endsAt - Date.now())) / 60000)) + ' 分钟');
                window.setTimeout(() => setToast(''), 4200);
              }
              if (j.lastExpired && j.lastExpired.at > pageLoadedAt) {
                setToast('刚才那轮隔太久了，这次不算奖励');
                window.setTimeout(() => setToast(''), 5000);
              }
            }
            // 只在用户没动过步进器时用服务端值初始化，否则 1s 轮询会把用户的选择打回去。
            // 下限钉死 25 分：settings.focusSec 可能被一次短测试轮（比如 60s）写脏，
            // 直接 round 会显示成「1 分」——2026-11-28 用户报的就是这个。
            if (!minutesTouched.current && j.settings && j.settings.focusSec) {
              setMinutes(Math.max(25, Math.min(120, Math.round(Number(j.settings.focusSec) / 60) || 25)));
            }
            if (prevPhase.current === 'focus' && j.phase === 'break') {
              try {
                if (!chimeRef.current) chimeRef.current = createChime();
                if (stRef.current && stRef.current.settings && stRef.current.settings.sound) chimeRef.current.play();
              } catch {
              // 休息结束也响一声，去接水的人不会错过下一轮
                /* ignore */
              }
              // 本轮奖励：面板里的「奖励卡」已删（2026-11-28 面板瘦身），这里用一次性 toast 兜底。
              // 必须在客户端提示：宠物的那句气泡会被勿扰(dnd)整个拦掉，那时就完全看不到拿到了什么。
              const lr = j.lastReward;
              if (lr && lr.item && lr.at && Date.now() - lr.at < 8000) {
                setToast('本轮奖励：' + (lr.item.emoji || '🍽') + ' ' + (lr.item.name || lr.key || ''));
                dbgEvent('toast', { kind: 'reward', text: (lr.item.name || lr.key || '') });
                window.setTimeout(() => setToast(''), 5000);
              }
            }
              if (prevPhase.current === 'break' && j.phase === 'idle') {
                try {
                  if (!chimeRef.current) chimeRef.current = createChime();
                  if (stRef.current && stRef.current.settings && stRef.current.settings.sound) chimeRef.current.play();
                } catch { /* ignore */ }
              }
            prevPhase.current = j.phase;
            // 每秒把宠物的真实位置报给宿主（它自己走动会偏离内部坐标，只有页面知道真实值）
            try {
              // 与面板一致：优先缓存/最后交互的那只，再按名字，最后才第一个
              const hitEl = document.querySelector('.dsh-pet-hit[aria-label="' + PET_NAME + '"]');
              const el = (petElCache && petElCache.isConnected) ? petElCache : (hitEl ? hitEl.closest('.dsh-pet-root') : (lastPetRoot && lastPetRoot.isConnected ? lastPetRoot : document.querySelector('.dsh-pet-root')));
            } catch {
              /* ignore */
            }
            if (j.selftestAt && j.selftestAt !== lastSelfAt.current) {
              lastSelfAt.current = j.selftestAt;
              void runSelfTest();
            }
            if (j.openAt && j.openAt !== lastOpenAt.current) {
            try { window.localStorage.setItem('sharkpig-games:lastseen', String(Date.now())); } catch { /* ignore */ }
              lastOpenAt.current = j.openAt;
              try {
                window.localStorage.setItem('sharkpig-games:last-open', String(j.openAt));
              } catch {
                /* ignore */
              }
            if (j.openPanel !== 'canteen' && j.openPanel !== 'travel') { try { window.localStorage.setItem('sharkpig-games:used-pomo', '1'); } catch { /* ignore */ } }
              if (j.openAt > closedAt.current) {
                const open = j.openPanel === 'canteen' || j.openPanel === 'chat' || j.openPanel === 'settings' || j.openPanel === 'travel'
                  ? j.openPanel : 'pomodoro';
                setWhich(open);
              }
            }
          } catch {
            pollFail.current = (pollFail.current || 0) + 1;
            // 连续 3 次拉不到状态：多半是宿主/宠物端断了，给用户一个明确说法
            if (pollFail.current >= 3 && !offlineRef.current) { offlineRef.current = true; setOffline(true); }
            /* 宿主未就绪 */
          }
        };
        void pull();
        const id = window.setInterval(pull, 1000);
        // 点宠物/面板时立刻拉一次：降频后点开右键菜单最多等 2.5 秒，这里补上即时性
        pokePull.current = () => {
          if (Date.now() - lastPullAt.current < 250) return;   // 硬地板：再密也不超过 4 次/秒
          lastPullAt.current = 0;
          void pull();
        };
        // 面板刚打开时强刷一次：新面板不能拿上一拍的旧快照（否则按钮 disabled 判成不可点）
        forcePull.current = () => { lastPullAt.current = 0; void pull(); };
        const onPoke = (e) => {
          const root = e.target && e.target.closest ? e.target.closest('.dsh-pet-root') : null;
          const el = e.target && e.target.closest ? e.target.closest('.dsh-pet-root, .spg') : null;
          if (el && pokePull.current) pokePull.current();
        };
        // 挂 window 捕获阶段：比 document/元素上的监听更早，确保抢在 dsh-pet 前面
        // 只要"按下/右键"这两个时刻的即时刷新；pointermove(60Hz) 之类会打爆请求量。
        // 原来 window 和 document 各挂一遍 = 每次单击 ×2，这里只挂 window。
        const POKE_EVENTS = ['pointerdown', 'contextmenu'];
        for (const ev of POKE_EVENTS) window.addEventListener(ev, onPoke, true);
        // 长轮询：菜单里点「猪猪食堂 / 番茄钟」时立刻打开面板，不再等 1 秒轮询
    const waitOpen = async () => {
      let backoff = 400;
      while (alive) {
        try {
          const r = await fetch(API + '/wait-open?since=' + (lastOpenAt.current || 0), { cache: 'no-store' });
          if (!r.ok) throw new Error('wait-open ' + r.status);
          const j = await r.json();
          backoff = 400;
          if (j && j.openAt && j.openAt !== lastOpenAt.current && pokePull.current) pokePull.current();
        } catch {
          // 旧版宿主没有这个接口 / 网络抖动：退避，靠 1 秒轮询兜底
          backoff = Math.min(1500, backoff + 300);
        }
        await new Promise((res) => setTimeout(res, backoff));
      }
    };
    void waitOpen();
    // 拖拽（dsh-pet 自己的"悬空"动画）会绕过锁把姿态顶掉：松手后立刻让宿主把姿态重新按上
    // 拖拽（dsh-pet 自己的「悬空」动画）会绕过锁顶掉姿态：只有真的拖动过，松手后才让宿主重新按上
    // 只有按下后移动超过阈值才算「拖拽」（单击不触发 resync；白盒 BUG-13）
    let dragMoved = false;
    let dragFrom = null;
    const onDragDown = (e) => {
      const el = e.target && e.target.closest ? e.target.closest('.dsh-pet-root') : null;
      if (!el) return;
      dragMoved = false;
      dragFrom = { x: e.clientX, y: e.clientY };
      window.addEventListener('pointermove', onDragMove, true);
    };
    const onDragMove = (e) => {
      if (!dragFrom) return;
      if (Math.abs(e.clientX - dragFrom.x) + Math.abs(e.clientY - dragFrom.y) > 6) dragMoved = true;
    };
    const onDrop = () => {
      window.removeEventListener('pointermove', onDragMove, true);
      dragFrom = null;
      if (!dragMoved) return;   // 单击不算拖拽
      dragMoved = false;
      window.setTimeout(() => {
        fetch(API + '/mood/resync', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
          .catch(() => {});
      }, 260);
    };
    document.addEventListener('pointerdown', onDragDown, true);
    document.addEventListener('pointerup', onDrop, true);
        return () => {
          document.removeEventListener('pointerup', onDrop, true);
          window.removeEventListener('pointermove', onDragMove, true);
          document.removeEventListener('pointerdown', onDragDown, true);
          document.removeEventListener('pointerup', onDrop, true);
          window.removeEventListener('pointermove', onDragMove, true);
          alive = false;
          for (const ev of POKE_EVENTS) {
        window.removeEventListener(ev, onPoke, true);
        document.removeEventListener(ev, onPoke, true);
      }
          window.clearInterval(id);
        };
      }, []);

      useEffect(() => {
        const id = window.setInterval(() => {
          // 页面在后台、或面板关着且没有倒计时时，不必 4 次/秒重算位置（省大量强制布局）
          const st0 = stRef.current;
          const needFast = !document.hidden && (whichRef.current || (st0 && st0.phase !== 'idle'));
          if (!needFast) {
            tickSkip.current = (tickSkip.current + 1) % 4;
            if (tickSkip.current !== 0) return;
          }
          petRef.current = findPetRect();
          setTick((n) => n + 1);
        }, 250);
        return () => window.clearInterval(id);
      }, []);

      useEffect(() => {
        let start = null;
        const petRoot = () => {
          try {
            // aria-label 在 .dsh-pet-hit 上：先按名字找，再退回缓存/第一个
            const hit2 = document.querySelector('.dsh-pet-hit[aria-label="' + PET_NAME + '"]');
            if (hit2 && hit2.closest) return hit2.closest('.dsh-pet-root');
            if (petElCache && petElCache.isConnected) return petElCache;
            return document.querySelector('.dsh-pet-root');
          } catch {
            return null;
          }
        };
        const down = (e) => {
          const root = petRoot();
          if (!root || !root.contains(e.target)) return;
          start = { x: e.clientX, y: e.clientY };
        };
        const move = (e) => {
          if (!start) return;
          if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 6) setDragging(true);
        };
        const up = () => {
          start = null;
          setDragging(false);
        };
        window.addEventListener('pointerdown', down, true);
        window.addEventListener('pointermove', move, true);
        window.addEventListener('pointerup', up, true);
        window.addEventListener('pointercancel', up, true);
        return () => {
          window.removeEventListener('pointerdown', down, true);
          window.removeEventListener('pointermove', move, true);
          window.removeEventListener('pointerup', up, true);
          window.removeEventListener('pointercancel', up, true);
        };
      }, []);

      useEffect(() => {
        // 输入框有焦点时，面板自己的快捷键统统让路：Esc 只清输入框的候选/不关面板，
        // Ctrl+Alt+P 也不该在打字时把面板切成番茄钟。输入框本身还会 stopPropagation，
        // 这里再按 activeElement 兜一层，防止别的路径漏事件。
        const typingInPanel = () => {
          try {
            const a = document.activeElement;
            return !!(a && a.closest && a.closest('.spg input, .spg textarea'));
          } catch {
            return false;
          }
        };
        const onKey = (e) => {
          if (typingInPanel()) return;
          if (e.key === 'Escape') {
          if (placing) setPlacing(false);
          else if (whichRef.current) close();   // Esc 关面板（键盘用户唯一的退出路径）
        }
        };
        // Ctrl+Alt+P：键盘用户的唯一入口。没开面板就开面板；开着就按相位 开始/暂停/继续
        const onHotkey = (e) => {
          if (!(e.ctrlKey && e.altKey && (e.key === 'p' || e.key === 'P'))) return;
          if (typingInPanel()) return;
          e.preventDefault();
          const cur = stRef.current;
          if (!whichRef.current) {
            setWhich('pomodoro');
            return;
          }
          const phase = cur && cur.phase;
          if (phase === 'focus') void act('/pause');
          else if (phase === 'paused') void act('/resume');
          else if (phase === 'idle') void act('/start', { focusSec: (parseInt(String(minutes), 10) || 25) * 60 });
          else if (phase === 'break') setToast('休息中，等这轮结束再开');
        };
        window.addEventListener('keydown', onKey);
        window.addEventListener('keydown', onHotkey);
        return () => {
          window.removeEventListener('keydown', onKey);
          window.removeEventListener('keydown', onHotkey);
        };
      }, [placing, minutes]);

      const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

      /** 自测 v2：每 100ms 抓"用户看到的画面"（视频缩略图 + 矩形 + 视频源切换） */
      const runSelfTest = async () => {
        const out = { at: Date.now(), samples: [], events: [], feed: null };
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        const petRoot = () => {
          try {
            return document.querySelector('.dsh-pet-root');
          } catch {
            return null;
          }
        };
        const frontVideo = () => {
          const root = petRoot();
          if (!root) return null;
          const vids = root.querySelectorAll('video.dsh-pet-video');
          for (const v of vids) if (v.classList.contains('is-front')) return v;
          return vids[0] ?? null;
        };
        const canvas = document.createElement('canvas');
        canvas.width = 320;
        canvas.height = 180;
        const ctx = canvas.getContext('2d');
        const snap = (t0) => {
          const n = Date.now();
          const root = petRoot();
          const v = frontVideo();
          const r = root ? root.getBoundingClientRect() : null;
          let thumb = '';
          const wantThumb = (window.__selfSample = (window.__selfSample || 0) + 1) % 5 === 1;
          try {
            if (wantThumb && v && v.readyState >= 2 && v.videoWidth > 0) {
              ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
              thumb = canvas.toDataURL('image/jpeg', 0.7);
            }
          } catch {
            /* 跨域/未就绪 */
          }
          return {
            t: n - t0,
            x: r ? Math.round(r.left) : -1,
            y: r ? Math.round(r.top) : -1,
            src: v ? String(v.currentSrc || v.src || '').slice(-24) : '',
            vtime: v ? Math.round((v.currentTime || 0) * 1000) : -1,
            thumb,
          };
        };

        const root = petRoot();
        if (!root) {
          out.error = 'no-pet-root';
        } else {
          const t0 = Date.now();
          const before = root.getBoundingClientRect();
          const TX = before.left < window.innerWidth / 2 ? 0.85 : 0.15;
          const TY = before.top < window.innerHeight / 2 ? 0.8 : 0.2;
          out.target = { TX, TY, from: [Math.round(before.left), Math.round(before.top)], vw: window.innerWidth, vh: window.innerHeight };

          // 采样跑 9 秒；第 400ms 时才真正触发投喂，观察"投放前 / 移动中 / 到达后"三段
          for (let i = 0; i < 90; i++) {
            if (i === 4) {
              // 记录食物图标出现（我们自己的 DOM 节点）
              try {
                fetch(API + '/feed', {
                  method: 'POST',
                  headers: { 'content-type': 'application/json', 'x-dsh-games-dev': '1' },
                  // 自测绝不能吃用户的库存：dryRun 让宿主只做数学校验
                  body: JSON.stringify({ key: 'snack.chips', mode: 'place', x: TX, y: TY, dryRun: true }),
                })
                  .then((x) => x.json())
                  .then((j) => {
                    out.feed = { ok: j.ok, reason: j.reason ?? null, at: Date.now() - t0 };
                  })
                  .catch((e) => {
                    out.feed = { ok: false, reason: String(e) };
                  });
              } catch (err) {
                out.feed = { ok: false, reason: String(err) };
              }
            }
            const s = snap(t0);
            const prev = out.samples[out.samples.length - 1];
            if (prev && s.src !== prev.src) out.events.push({ t: s.t, kind: 'src-change', from: prev.src, to: s.src });
            out.samples.push(s);
            await sleep(100);
          }
          // ---------- C. 动画探针：直接播滑行/待机，各抓 2 帧 ----------
          try {
            const grab = async () => {
              await sleep(2200); // 跳过两段动画共同的"正面站着"开头
              const v = frontVideo();
              if (!v || v.readyState < 2) return '';
              ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
              return canvas.toDataURL('image/jpeg', 0.7);
            };
            out.animProbe = {};
            // 自检探针：路由/角色名/宠物 id 全部来自宿主下发的角色档案，别写死
            const CHAR = window.__spgChar || { route: '/dsh-pet-7340', name: '鲨猪' };
            const probePet = (window.__spgChar && window.__spgChar.petId) || 'sharkpig1';
            const petApi = CHAR.route + '/anim?pet=' + encodeURIComponent(probePet) + '&surface=web';
            const slideUrl = new URL(CHAR.route + '/thumb/' + encodeURIComponent(CHAR.name) + '/' + encodeURIComponent('移动-滑行') + '.webm', location.origin).href;
            await fetch(petApi, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ url: slideUrl }),
            });
            out.animProbe.slide = [await grab(), (await sleep(500), await grab())];
            await fetch(petApi, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ name: '待机' }),
            });
            out.animProbe.idle = [await grab(), (await sleep(500), await grab())];
          } catch (err) {
            out.animProbe = { error: String(err) };
          }

          // 位置汇总
          let maxJump = 0;
          let moved = 0;
          for (let i = 1; i < out.samples.length; i++) {
            const dx = out.samples[i].x - out.samples[i - 1].x;
            const dy = out.samples[i].y - out.samples[i - 1].y;
            const d = Math.hypot(dx, dy);
            if (d > maxJump) maxJump = d;
            moved += d;
          }
          out.summary = { moved: Math.round(moved), maxJump: Math.round(maxJump), count: out.samples.length };
        }

        // ---------- D. 面板探针（食堂开着时统计 DOM） ----------
        try {
          await sleep(300);
          const panel = document.querySelector('.spg');
          if (panel) {
            const slots = panel.querySelectorAll('.spg-slot');
            const emptySlots = panel.querySelectorAll('.spg-slot.empty');
            const btns = panel.querySelectorAll('.spg-btn');
            const nameEl = panel.querySelector('.spg-name');
            const dial = panel.querySelector('.spg-dial');
            const rect = panel.getBoundingClientRect();
            out.panel = {
              width: Math.round(rect.width),
              height: Math.round(rect.height),
              slots: slots.length,
              emptySlots: emptySlots.length,
              buttons: btns.length,
              name: nameEl ? nameEl.textContent : null,
              dial: !!dial,
              imgs: panel.querySelectorAll('img').length,
              brokenImgs: [...panel.querySelectorAll('img')].filter((i) => i.complete && i.naturalWidth === 0).length,
            };
          } else {
            out.panel = { present: false };
          }
        } catch (err) {
          out.panel = { error: String(err) };
        }

        try {
          await fetch(API + '/selftest', {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-dsh-games-dev': '1' },   // 缺这个头会 403，样本全丢
            body: JSON.stringify(out),
          });
        } catch {
          /* ignore */
        }
      };

      const act = async (path, body) => {
        // 同一路径在飞行中就不再发第二次：连点/两个面板同时点都不会打架
        if (inflightRef.current[path]) return { ok: false, reason: 'inflight' };   // 明确失败，调用方不会误判成功
        inflightRef.current[path] = true;
        try {
          if (!chimeRef.current) chimeRef.current = createChime();
          chimeRef.current.unlock();
        } catch {
          /* ignore */
        }
        setBusy(true);
        try {
          const r = await fetch(API + path, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body || {}),
          });
          const j = await r.json();
          // 错误响应只有 { ok:false, reason }；不能拿它替换整个 st（会让面板读不到 phase 直接崩）。
          if (j && j.phase) {
            lastLocalAt.current = Date.now();
            setSt(j);
          }
          return j;
        } catch {
          return null;
        } finally {
          inflightRef.current[path] = false;
          setBusy(false);
        }
      };

      // ---------- 直接喂：食物落进嘴里（叠层，只碰 DOM，不碰视频） ----------
      // 时间轴来自宿主 /state 的 feedFx（素材时间，秒）；t 优先取宠物的真实播放进度
      // （dsh-pet 的客户端服务 petApi7340.progress），拿不到才退回墙钟。
      const paintFly = (node, t, rect, fx) => {
        if (!node || !rect || !rect.w || !rect.h) return;
        const mx = rect.left + fx.mouth.u * rect.w;
        const my = rect.top + fx.mouth.v * rect.h;
        // 宠物贴屏幕顶边时不许从视口外飞进来
        const dist = Math.min(240, Math.max(120, my - 10));
        const p = Math.max(0, Math.min(1, (t - fx.fallStartSec) / Math.max(0.001, fx.fallSec)));
        const ease = p * p * (3 - 2 * p);
        const k = Math.max(0, Math.min(1, (t - fx.suckStartSec) / Math.max(0.001, fx.suckSec)));
        const size = Math.max(32, Math.min(64, rect.w * 0.105));
        node.style.width = size + 'px';
        node.style.height = size + 'px';
        node.style.opacity = t < fx.appearSec ? '0' : String(1 - k);
        node.style.transform =
          'translate(' + mx + 'px,' + (my - dist * (1 - ease) + 6 * k) + 'px)' +
          ' translate(-50%,-50%) scale(' + (1 - 0.7 * k) + ')';
      };

      const startFly = (key) => {
        const fx = st && st.feedFx;
        const rect = findPetRect();
        if (!fx || !fx.clip || !rect || !key) {
          dbgEvent('fly.skip', { key: key || null, hasFx: !!(fx && fx.clip), hasRect: !!rect });
          return;
        }
        dbgEvent('fly.start', { key, x: Math.round(rect.left), y: Math.round(rect.top), w: rect.w, h: rect.h });
        setFly({ key, pic: foodPic(key), t0: performance.now(), rect, fx });
      };

      useEffect(() => {
        if (!fly) return;
        const fx = fly.fx;
        let raf = 0;
        const step = () => {
          // 纯墙钟驱动：从点击那一刻算起。
          // 不用 petApi7340.progress().currentTime —— 实测它会随视频换源/缓冲跳变（5.12s 直接跳终态），
          // 而素材的张口窗口有 0.5~3.4s 这么宽，墙钟的 ±0.3s 完全够用。
          const t = (performance.now() - fly.t0) / 1000;
          paintFly(flyRef.current, t, findPetRect() || fly.rect, fx);
          if (t < fx.endSec) raf = requestAnimationFrame(step);
          else {
            dbgEvent('fly.end', { key: fly.key, t: Math.round(t * 100) / 100, hadNode: !!flyRef.current });
            setFly(null);
          }
        };
        raf = requestAnimationFrame(step);
        // 兜底：标签页切到后台时 Chrome 会暂停 rAF，1.5 秒的叠层会一直挂在桌面上。
        // 到点无论 rAF 有没有跑完都收掉（正常路径在 endSec 就 setFly(null)，这个 timer 会被 cleanup 清掉）。
        const failSafeMs = Math.max(1200, Math.round((Number(fx.endSec) || 3.5) * 1000) + 600);
        const failSafe = window.setTimeout(() => {
          dbgEvent('fly.failsafe', { key: fly.key, ms: failSafeMs });
          setFly(null);
        }, failSafeMs);
        return () => {
          cancelAnimationFrame(raf);
          window.clearTimeout(failSafe);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- 只在一次飞行开始时起循环
      }, [fly]);

      const spinWheel = async () => {
        if (wheelSpin) return;
        setWheelMsg('');
        setWheelSpin(true);
      // 先空转一圈：慢网时盘也不会僵住
      setWheelRot((r) => r + 360);
        try {
          const r = await fetch(API + '/meal', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({}),
          });
          const data = await r.json();
          if (!data.ok) {
            setWheelSpin(false);
            setWheelMsg(
              data.reason === 'no-token'
                ? '饭票用完了，等下一次发放'
                : data.reason === 'empty-pool'
                  ? '奖池空了'
                  : '等一会儿再来',
            );
            return;
          }
          window.__lastMeal = data;   // 调试用：记录最近一次 /meal 响应
        const items = (data.canteen && data.canteen.meal && data.canteen.meal.wheel) || [];
          const seg = 360 / Math.max(1, items.length);
          const idx = Number(data.index) || 0;
          // 终点（对 360 取模）严格等于 -(idx*seg + seg/2)，从当前角度加 5 圈以上，逐轮不累积误差
          const mid = idx * seg + seg / 2;
          const target = ((360 - mid) % 360 + 360) % 360;
          const curMod = ((wheelRot % 360) + 360) % 360;
          const delta = 360 * 5 + (((target - curMod) % 360) + 360) % 360;
          setWheelRot(wheelRot + delta);
          if (mealTimer.current) clearTimeout(mealTimer.current);
          mealTimer.current = setTimeout(() => {
            mealTimer.current = null;
            setWheelSpin(false);
            lastLocalAt.current = Date.now();
            setSt(data);
            __lastPrizeKey = data.got.key;
        setLastClaimKey(data.got.key);
            setWheelMsg((data.ate ? '领到并吃掉了 ' : '领到 ') + data.got.item.emoji + ' ' + data.got.item.name);
          }, 2600);   // 1.8s 动画 + 0.8s 停留：让人看清中奖扇区停在上方
        } catch {
          setWheelSpin(false);
          setWheelMsg('没转成，再来一次');
        }
      };

      // 首次拿到转盘食材时，把盘面转到“扇区中线朝上”的静止姿态（指针不压分隔线）
      useEffect(() => {
        const items = st && st.canteen && st.canteen.meal ? st.canteen.meal.wheel : null;
        const nn = items && items.length ? items.length : 0;
        if (!nn || wheelInitN.current === nn) return;
        wheelInitN.current = nn;
        setWheelRot(360 - 360 / nn / 2);
      }, [st]);

      useEffect(() => {
        whichRef.current = which;
      }, [which]);

      // 面板一打开立刻强刷一次 /state：否则新面板要等下一拍，拿着旧快照把按钮判成不可点
      useEffect(() => {
        if (!which) return;
        if (forcePull.current) forcePull.current();
      }, [which]);

      useEffect(() => {
        draggingRef.current = dragging;
      }, [dragging]);

      // 打开后把焦点移进面板：否则 Tab 要穿过整个 DSH 界面才能到按钮
      useEffect(() => {
        if (!which) return;
        const id = window.setTimeout(() => {
          const el = document.querySelector('.spg .spg-primary, .spg button');
          if (el && el.focus) el.focus();
        }, 60);
        return () => window.clearTimeout(id);
      }, [which]);

      const close = () => {
      if (mealTimer.current) { clearTimeout(mealTimer.current); mealTimer.current = null; }   // 别让过期的"领到…"留到下次打开
        closedAt.current = Date.now();
        setWhich(null);
        setWheelOpen(false);
        setWheelSpin(false);
        setWheelMsg('');
        setNotice('');
        setSelected(null);
        // 下次打开必须回到像素食堂；对话纸/思考定时器也一并收掉
        setCanteenTab('scene');
        setQuestOpen('');
        setTalk(null);
        setTalkInput('');
        if (thinkTimer.current) { window.clearTimeout(thinkTimer.current); thinkTimer.current = 0; }
      };

      if (dragging) return null;
      if (!st) return null;
      // 宠物不在画面上时，用右下角的"虚拟锚点"继续渲染完整面板：
      // 否则点胶囊只会 setWhich，仍落回 !pet 分支，暂停/放弃永远打不开
      let pet = petRef.current;
      if (!pet) {
        if (!which && st.phase === 'idle') return null;
        pet = { top: window.innerHeight - 290, left: window.innerWidth - 140, w: 120, h: 120 };
      }
      // 宠物节点消失（被关掉/重挂载）时不要把计时一起弄丢：降级成右下角悬浮胶囊
      if (!pet) {
        if (st.phase === 'idle' && !which) return null;
        const msx = st.phase === 'paused' ? st.remainMs : Math.max(0, st.endsAt - Date.now());
        return h('div', { className: 'spg-mini-fixed' },
          h('button', {
            className: 'spg-mini spg-mini-inline',
            title: '宠物不在画面里，计时仍在进行',
            onClick: () => setWhich('pomodoro'),
          }, Ico(st.phase === 'paused' ? 'pause' : 'play', { size: 10 }), ' ' + fmt(msx)),
        );
      }

      // 面板宽度随内容变化（食堂/委托/日记 340、番茄钟 252、旅行按视口），定位按最宽的算，避免贴边溢出。
      // V4.3 起食堂三个页签（食堂/委托/日记）同宽同高：切页签不再横跳/拉长，像同一间店里的三块木牌。
      // 旅行的场景画布是 760×560 的横向画面：给足宽度才「像一扇窗」，窄窗口下按视口收。
      const travelW = Math.min(720, Math.max(360, window.innerWidth - 24));
      const PANEL_MAX_W = which === 'pomodoro' ? 252
        : (which === 'travel' ? travelW : ((which === 'chat' || which === 'settings') ? 340 : 340));
      const left = clamp(pet.left + pet.w / 2 - PANEL_MAX_W / 2, 12, window.innerWidth - PANEL_MAX_W - 12);
      // 上下两侧都算一遍，哪边空间大就放哪边（原来"上方优先"在矮屏上会把面板压成一条缝）
      const petTop = pet.top + pet.h * 0.1;
      const petBottom = pet.top + pet.h * 0.9;
      const spaceAbove = Math.max(0, petTop - 10);
      const spaceBelow = Math.max(0, window.innerHeight - petBottom - 10);
      const flipDown = spaceBelow > spaceAbove;
      const avail = flipDown ? spaceBelow : spaceAbove;
      const aboveBottom = clamp(window.innerHeight - petTop + 6, 8, window.innerHeight - 8);
      const anchorTop = flipDown ? Math.min(petBottom + 8, Math.max(8, window.innerHeight - 60)) : 0;
      // 下限 240：再低吸底操作栏就会吃掉大半内容；宁可两侧取大的一边
      // 高度：先按"贴着宠物那一侧"算；那一侧实在放不下（矮窗口/宠物贴边），
      // 就退回"贴视口边"——宁可盖住宠物，也不能把操作栏裁出可视区。
      const sideCap = flipDown ? window.innerHeight - anchorTop - 22 : window.innerHeight - aboveBottom - 22;
      const fitViewport = window.innerHeight - 26;
      const tight = sideCap < 300;
      const maxH = Math.max(200, Math.min(tight ? fitViewport : sideCap, 470));
      const anchorBottom = tight ? 13 : aboveBottom;
      const anchorTopFinal = tight ? 13 : anchorTop;

      const dnd = !!(st.settings && st.settings.dnd);
      stRef.current = st;   // 供 interval / visibility 读最新状态
      const stInv = st.inventory || {};
      const stCat = st.catalog || {};
      const phase = st.phase;
      const ms = phase === 'paused' ? st.remainMs : Math.max(0, st.endsAt - Date.now());
      const color = phase === 'break' ? '#2f9e44' : phase === 'paused' ? '#9c8f86' : '#e8590c';

      const btn = (label, onClick, opts = {}) =>
        h(
          'button',
          {
            onClick,
            disabled: busy || opts.disabled,
            style: {
              flex: 1,
              padding: '6px 0',
              fontSize: 12,
              borderRadius: 8,
              border: '1px solid ' + (opts.primary ? (opts.color || color) : 'rgba(120,100,90,0.2)'),
              background: opts.primary ? opts.color || color : '#fff',
              color: opts.primary ? '#fff' : '#3a322e',
              cursor: 'pointer',
              opacity: busy || opts.disabled ? 0.5 : 1,
              fontWeight: opts.primary ? 600 : 400,
            },
          },
          label,
        );

      const header = (title, tint) =>
        h(
          'div',
          { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 } },
          h('div', { style: { fontSize: 12, fontWeight: 700, color: tint } }, title),
          h(
            'button',
            {
              onClick: close,
              style: { border: 'none', background: 'transparent', cursor: 'pointer', fontSize: 15, color: 'rgba(58,50,46,0.5)', padding: 0 },
            },
            '×',
          ),
        );

      const shell = (children, width = PANEL_W) =>
        h(
          'div',
          {
            style: {
              position: 'fixed',
              left,
              top,
              width,
              padding: 12,
              borderRadius: 14,
              background: 'rgba(252,250,247,0.97)',
              border: '1px solid rgba(120,100,90,0.18)',
              boxShadow: '0 10px 30px rgba(60,40,30,0.18)',
              pointerEvents: 'auto',
              color: '#3a322e',
              fontFamily: 'inherit',
              zIndex: 2147483000,
              userSelect: 'none',
            },
          },
          children,
        );


      // ---------- 桌上的食物 ----------
      const foodNode = food
        ? h(
            'div',
            {
              style: {
                position: 'fixed',
                left: food.x,
                top: food.y,
                transform: 'translate(-50%, -60%) scale(' + (food.fading ? 0.7 : 1) + ')',
                opacity: food.fading ? 0 : 1,
                transition: 'opacity .35s ease, transform .35s ease',
                fontSize: 30,
                zIndex: 39, // 低于宠物（宠物是 40）：站过去就能把它挡住
                pointerEvents: 'none',
                filter: 'drop-shadow(0 4px 6px rgba(0,0,0,0.25))',
              },
            },
            food.pic
              ? h('img', {
                  src: food.pic,
                  alt: '',
                  draggable: false,
                  style: { width: 44, height: 44, objectFit: 'contain', display: 'block' },
                })
              : food.emoji,
          )
        : null;

      // 投放态提示：点「放桌上」会立刻关掉面板（which=null），所以提示必须独立浮在桌面上
      const placingNode = placing
        ? h('div', { className: 'spg-placehint', role: 'status', 'aria-live': 'polite' }, '点桌面任意位置放下食物（Esc 取消）')
        : null;

      // 浮层挂到 body：槽位容器是个低层级上下文，写多大 z-index 都压不过宠物(40)。
      // 有 createPortal 就用它，没有就原地渲染（退化：会被宠物盖住）。
      const portal = (node) =>
        node && createPortal && typeof document !== 'undefined' && document.body
          ? createPortal(node, document.body)
          : node;

      // 直接喂的飞行食物：挂在 body 上，z-index 41 = 宠物(40) 之上、面板(2147483000) 之下
      const flyNode = fly
        ? portal(h('img', {
            ref: flyRef,
            className: 'spg-fly',
            src: fly.pic,
            // 图片取不到就留个痕迹：叠层是 1.5 秒的东西，静默失败最难查
            onError: () => console.warn('[sharkpig-games] 食物叠层图片加载失败：' + fly.pic),
            alt: '',
            draggable: false,
            style: {
              position: 'fixed',
              left: 0,
              top: 0,
              width: 44,
              height: 44,
              zIndex: 41,
              pointerEvents: 'none',
              willChange: 'transform, opacity',
              opacity: 0,
              filter: 'drop-shadow(0 4px 6px rgba(0,0,0,0.25))',
            },
          }))
        : null;

      // ---------- 收起态小胶囊 ----------
      if (!which) {
        if (phase === 'idle') {
          let used = false;
          try { used = !!window.localStorage.getItem('sharkpig-games:used-pomo'); } catch { /* ignore */ }
          // 还没用过番茄钟时，在它头顶挂一个小角标，否则用户根本不知道入口在哪
          const mealState = (st.canteen && st.canteen.meal) || {};
          const mealReady = !!(st.settings && st.settings.devUnlimitedWheel) || Number(mealState.tokens) > 0;
          return h(React.Fragment, null,
            foodNode,
            flyNode,
            placingNode,
            mealReady
              ? h('button', {
                  className: 'spg-idlechip meal' + (dnd ? ' still' : ''),
                  title: '有饭票，去转一次',
                  onClick: () => setWhich('canteen'),
                  style: { left: pet.left + pet.w / 2, top: pet.top + pet.h * 0.08, transform: 'translate(-50%, -100%)' },
                }, h('span', { className: 'spg-idlechip-ico' }, '🍚'), h('span', null, '领饭'))
              : (used ? null : h('button', {
                  className: 'spg-idlechip' + (dnd ? ' still' : ''),
                  onClick: () => { try { window.localStorage.setItem('sharkpig-games:used-pomo', '1'); } catch { /* ignore */ } setWhich('pomodoro'); },
                  style: { left: pet.left + pet.w / 2, top: pet.top + pet.h * 0.08, transform: 'translate(-50%, -100%)' },
                }, h('span', { className: 'spg-idlechip-ico' }, '🍅'), h('span', null, '开始专注'))),
          );
        }
        const chipCls = phase === 'break' ? 'break' : phase === 'paused' ? 'pausd' : 'focus';
        return h(React.Fragment, null,
          h(
            'button',
            {
              className: 'spg-mini ' + chipCls,
              onClick: () => setWhich('pomodoro'),
              style: {
                left: pet.left + pet.w / 2,
                top: pet.top + pet.h * 0.08,
                transform: 'translate(-50%, -100%)',
              },
            },
            phase === 'paused'
              ? h(React.Fragment, null, Ico('pause', { size: 10 }), ' 已暂停 ' + fmt(ms))
              : h(React.Fragment, null, Ico(phase === 'break' ? 'pause' : 'play', { size: 10 }), ' ' + fmt(ms)),
          ),
          placingNode,
        );
      }

      // ---------- 通用小部件 ----------
      const offlineBar = offline
        ? h('div', { className: 'spg-offline' }, '⚠ 小猪没应声，我再喊两声…')
        : null;

      // ---- P4 状态徽章：只显示异常状态（ok 不显示）----
      const MOOD_UI = {
        full: { label: '好饱', cls: 'full' },
        hungry: { label: '好饿', cls: 'hungry' },
        thirsty: { label: '好渴', cls: 'thirsty' },
        faint: { label: '昏迷', cls: 'faint' },
      };
      const moodNow = (st && st.canteen && st.canteen.mood) || null;
      const moodUi = moodNow && MOOD_UI[moodNow.code] ? MOOD_UI[moodNow.code] : null;
      const moodBadgeNode = moodUi
        ? h('span', {
            className: 'spg-badge spg-mood spg-mood-' + moodUi.cls,
            'data-mood': moodNow.code,
            title: '当前状态：' + (moodNow.label || moodUi.label),
            'aria-label': '当前状态：' + (moodNow.label || moodUi.label),
          }, moodUi.label)
        : null;

      const head = (emoji, title, badge, moodNode) =>
        h('div', { className: 'spg-head' },
          h('div', { className: 'spg-title' }, h('span', { className: 'spg-dot' }, emoji), title),
          h('div', { className: 'spg-headright' },
            moodNode || null,
            badge ? h('span', { className: 'spg-badge' }, badge) : null,
            h('button', {
              className: 'spg-dnd' + (dnd ? ' on' : ''),
              type: 'button',
              'aria-label': dnd ? '勿扰已开启，点击恢复提醒' : '开启勿扰',
              'aria-pressed': dnd,
              title: dnd ? '勿扰已开：不出声、不弹面板' : '开启勿扰（不出声、不自动弹面板）',
              onClick: () => act('/settings', { dnd: !dnd }),
            }, Ico(dnd ? 'bellOff' : 'bell', { size: 12, color: '#8a4a12' })),
            h('button', {
              className: 'spg-pin' + (pinned ? ' on' : ''),
              type: 'button',
              'aria-label': pinned ? '已钉住面板，点击取消' : '钉住面板',
              'aria-pressed': pinned,
              title: pinned ? '已钉住：点别处不会关' : '钉住面板（点别处不关）',
              onClick: () => {
                const v = !pinned;
                pinnedRef.current = v;   // 立刻生效，别等 effect
                setPinned(v);
                try { window.localStorage.setItem('sharkpig-games:pinned', v ? '1' : '0'); } catch { /* ignore */ }
              },
            }, Ico('pin', { size: 12, color: '#8a4a12' })),
            h('button', { className: 'spg-close', type: 'button', 'aria-label': '关闭面板', onClick: close, onPointerDown: (e) => e.stopPropagation() }, Ico('close', { size: 12, color: '#8a4a12' })),
          ),
        );

      const fmtEta = (minutes) => {
        if (!Number.isFinite(minutes) || minutes <= 0) return '已空';
        if (minutes < 60) return '≈' + Math.round(minutes) + ' 分钟';
        const hh = Math.floor(minutes / 60);
        const mm = Math.round(minutes % 60);
        return '≈' + hh + ' 个' + (mm >= 30 ? '半' : '') + '小时后见底';
      };

      const statRow = (label, value, kind) => {
        const fillCls = kind === 'bowl' ? 'food' : 'drink';
        const dm = (c.decayMin || {})[kind === 'bowl' ? 'satiety' : 'thirst'] || 22;
        return h(
          'div',
          { className: 'spg-stat' },
          h('div', { className: 'spg-stat-top' },
            h('span', null, Ico(kind, { size: 12, color: kind === 'drop' ? '#2f7fc4' : '#b5651d' }), label),
            h('span', { style: { display: 'inline-flex', alignItems: 'baseline', gap: 4 } },
              h('b', null, Math.round(value)),
            ),
          ),
          h('div', { className: 'spg-track', role: 'progressbar', 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(value), 'aria-valuetext': Math.round(value) + '%' },
            h('div', { className: 'spg-fill ' + fillCls + (value < 30 ? ' low' : ''), style: { width: clamp(value, 0, 100) + '%' } }),
          ),
        );
      };

      const actionBtn = (icon, label, onClick, opts) =>
        h('button', {
          className: 'spg-btn' + (opts && opts.primary ? ' primary' : ''),
          onClick,
          disabled: !!(opts && opts.disabled),
        },
          Ico(icon, { size: 14 }),
          h('span', null, label),
        );

      // 食物要放在面板外层：.spg 有 z-index 会建层叠上下文，写在内层压不住宠物
      const root = (children, width) =>
        h(React.Fragment, null,
          h('div', {
            className: 'spg' + (which === 'canteen'
              ? (' spg-pixel' + (canteenTab === 'quests'
                ? ' spg-quests' + (questOpen ? ' spg-quests-expanded' : '')
                : canteenTab === 'diary' ? ' spg-diary' : ''))
              : which === 'travel' ? ' spg-travelpanel'
                : which === 'chat' ? ' spg-chatpanel'
                  : which === 'settings' ? ' spg-setpanel' : '') + (dnd ? ' dnd' : '') + ((window.innerHeight < 680 || maxH < 430) ? ' compact' : '') + (maxH < 360 ? ' tiny' : ''),
            role: 'dialog',
            'aria-label': which === 'canteen'
              ? (canteenTab === 'quests' ? '猪猪食堂 · 委托' : canteenTab === 'diary' ? '猪猪食堂 · 日记' : '猪猪食堂')
              : which === 'travel' ? '它不在家的时候'
                : which === 'chat' ? '和鲨猪说话' : which === 'settings' ? '鲨猪设置' : '番茄钟',
            'aria-modal': false,
            style: (() => {
              // 食堂 V4.3：食堂/委托/日记三页签统一 340 宽、同一高度（取可用空间，最少 340、最多 500，
              // 空间不够时由 maxH 兜底）。切页签不再变宽/变矮；三页像同一间店里的三块木牌。
              const pxH = Math.min(500, Math.max(340, maxH));
              const canteenH = Math.min(pxH, maxH);
              const base = flipDown
                ? { left, top: anchorTop, width, maxHeight: canteenH, overflowY: 'auto' }
                : { left, bottom: anchorBottom, width, maxHeight: canteenH, overflowY: which === 'pomodoro' ? 'auto' : 'hidden', display: 'flex', flexDirection: 'column' };
              if (which === 'travel') {
                const th = Math.min(660, Math.max(480, window.innerHeight - 16));
                base.top = 8;
                base.bottom = 'auto';
                base.height = th;
                base.minHeight = th;
                base.maxHeight = th;
                base.display = 'flex';
                base.flexDirection = 'column';
                base.overflowY = 'hidden';
                base.width = travelW;
              } else if (which === 'canteen') {
                base.height = canteenH;
                base.minHeight = canteenH;
                base.maxHeight = canteenH;
                base.display = 'flex';
                base.flexDirection = 'column';
                base.overflowY = 'hidden';
              }
              return base;
            })(),
          }, children),
          foodNode,
          toast
            ? portal(h('div', { className: 'spg-toastfixed', role: 'status', 'aria-live': 'polite' }, toast))
            : null,
          undoShow
            ? h('div', { className: 'spg-undo' },
                h('span', null, '已放弃 · 已专注 ' + Math.max(1, Math.round(Math.max(0, ((st.focusSec || 0) * 1000 - undoMs)) / 60000)) + ' 分钟'),
                h('button', {
                  className: 'spg-undo-btn',
                  onClick: async () => {
                    setUndoShow(false);
                    await act('/undo', { remainMs: undoMs });
                    setToast('已恢复这一轮');
                    window.setTimeout(() => setToast(''), 3000);
                  },
                }, '撤销'),
              )
            : null,
        );

      // ---------- 番茄钟面板 ----------
      if (which === 'pomodoro') {
        const cls = phase === 'break' ? 'break' : phase === 'paused' ? 'pausd' : phase === 'focus' ? 'focus' : 'idle';

      return root([
          head('🍅', '番茄钟', null, moodBadgeNode),
          offlineBar,
          phase === 'paused'
            ? h('div', { className: 'spg-resume' },
                h('span', null, '已暂停 · 还剩 ' + fmt(ms)),
                h('button', { className: 'spg-resume-btn', onClick: () => act('/resume') }, '继续'),
              )
            : null,
          phase === 'idle'
            ? h('div', { className: 'spg-stepper' },
                h('button', { className: 'spg-step', onClick: () => { minutesTouched.current = true; setMinutes((m) => Math.max(25, m - 5)); } }, '−'),
                h('div', { className: 'spg-stepval' }, minutes + ' 分'),
                h('button', { className: 'spg-step', onClick: () => { minutesTouched.current = true; setMinutes((m) => Math.min(120, m + 5)); } }, '+'),
              )
            : (() => {
                const total = Math.max(1, Number(st.totalMs) || (Number(st.focusSec) || 1500) * 1000);
                const pct = Math.max(0, Math.min(100, Math.round((1 - Math.max(0, ms) / total) * 1000) / 10));
                // 标签放在圆环外面，否则会压在弧线上
                return h(React.Fragment, null,
                  h('div', { className: 'spg-diallabel' },
                    phase === 'break' ? '休息中 · 还剩' : phase === 'paused' ? '已暂停 · 还剩' : '专注中 · 还剩'),
                  h('div', { className: 'spg-dial ' + cls, style: { '--p': pct } },
                    h('div', { className: 'spg-dial-in' }, h('div', { className: 'spg-big ' + cls }, fmt(ms))),
                  ),
                );
              })(),
          h('div', { className: 'spg-actions' },
            phase === 'idle'
              ? actionBtn('play', busy ? '…' : '开始专注', async () => {
                  const res = await act('/start', { focusSec: minutes * 60 });
                  if (res && res.ok === false) {
                    setToast(res.reason === 'busy' ? '已经在专注啦' : '现在开不了新的');
                  } else {
                    minutesTouched.current = false;
                    setToast('已开始 ' + minutes + ' 分钟，它会站着陪你');
                  }
                  window.setTimeout(() => setToast(''), 3200);
                }, { primary: true, disabled: busy })
              : null,
            phase === 'focus' ? actionBtn('pause', '暂停', () => act('/pause')) : null,
            phase === 'paused' ? actionBtn('play', busy ? '…' : '继续', () => act('/resume'), { primary: true, disabled: busy }) : null,
            phase === 'break'
              ? actionBtn('play', st.breakLong ? '长休息 · 开始下一轮' : '开始下一轮', () => act('/start', { focusSec: minutes * 60 }), { primary: true })
              : null,
            phase === 'break' ? actionBtn('skip', '跳过休息', () => act('/skip')) : null,
            phase === 'focus' || phase === 'paused'
              ? h('button', {
                  className: 'spg-linkbtn' + (confirmAbandon ? ' danger' : ''),
                  onClick: () => {
                    if (!confirmAbandon) {
                      setConfirmAbandon(true);
                      window.setTimeout(() => setConfirmAbandon(false), 4000);
                      setNotice('放弃这一轮没有奖励，确定吗？再点一次确认');
                      return;
                    }
                    setConfirmAbandon(false);
                    void act('/abandon').then((r) => {
                      const left = (r && r.undoAbandon && r.undoAbandon.remainMs) || 0;
                      setUndoMs(left);
                      setUndoShow(true);
                      window.setTimeout(() => setUndoShow(false), 6000);
                    });
                  },
                }, confirmAbandon ? '真的放弃' : '放弃本轮')
                : null,
          ),
        ], 252);
      }


// ══════════ 像素店：精灵生成（纯 SVG 方块，无外部图片） ══════════
const PIXEL_PALETTE = {
  corn: ['#f3c44e', '#d99a2b'], jianbing: ['#d98c3f', '#8a4a1a'], noodle: ['#e8552d', '#f7d9a0'],
  chips: ['#f0b429', '#c97a10'], rice: ['#f7ecd5', '#c09a5a'], chicken: ['#c0392b', '#e8a33d'],
  hotpot: ['#d63b2f', '#f0a03d'], water: ['#8fd0ef', '#3d8fbf'], tea: ['#8fbf6a', '#3f6a28'],
  mangopomelo: ['#f2a03d', '#e8542d'], chagee: ['#c9a06a', '#7a4f22'], luckin: ['#3a5fa0', '#efe6d2'],
};



/* 转盘几何：SVG 盘面与 HTML 图标层共用同一个圆心、同一套半径，禁止各自写死 */
const WHEEL_BOX = 190;          // .spg-wheelring / .spg-wheeldisc 的 CSS 边长
const WHEEL_VIEW = 200;         // wheelFaceSvg 的 viewBox 边长（渲染时等比填满 WHEEL_BOX）
const WHEEL_R_FACE = 86;        // 扇区分隔线外端（viewBox 单位）= 81.7px
const WHEEL_R_ICON = 65;        // 图标中心到圆心（CSS px），与盘面同一圆心

/** 木转盘盘面（纯 SVG）：车木外圈 + 黄铜内环 + 木刻扇区。整块只有一个 SVG，不会有第二层圆 */
function wheelFaceSvg(n) {
  const N = Math.max(1, n || 12);
  const seg = 360 / N;
  const C = WHEEL_VIEW / 2;
  const RF = WHEEL_R_FACE;
  const RRO = 96;
  const rad = (d) => (d * Math.PI) / 180;
  const pt = (r, d) => [(C + r * Math.cos(rad(d))).toFixed(2), (C + r * Math.sin(rad(d))).toFixed(2)];
  const arcPath = (r, a0, a1) => {
    const p0 = pt(r, a0), p1 = pt(r, a1);
    const large = Math.abs(a1 - a0) > 180 ? 1 : 0;
    const sweep = a1 > a0 ? 1 : 0;
    return 'M' + p0[0] + ',' + p0[1] + ' A' + r + ',' + r + ' 0 ' + large + ' ' + sweep + ' ' + p1[0] + ',' + p1[1];
  };
  const noise = (i) => {
    const x = Math.sin(i * 12.9898 + 4.1414) * 43758.5453;
    return x - Math.floor(x);
  };
  let s = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + WHEEL_VIEW + ' ' + WHEEL_VIEW + '" width="100%" height="100%" preserveAspectRatio="xMidYMid meet">';
  s += '<defs>';
  s += '<radialGradient id="wfFace" cx="38%" cy="28%" r="82%">';
  s += '<stop offset="0%" stop-color="#fffaf0"/><stop offset="52%" stop-color="#f8ecd3"/><stop offset="100%" stop-color="#ecd8b2"/>';
  s += '</radialGradient>';
  s += '<radialGradient id="wfSheen" cx="34%" cy="22%" r="86%">';
  s += '<stop offset="0%" stop-color="#fffdf7" stop-opacity=".55"/><stop offset="46%" stop-color="#fff6e4" stop-opacity=".10"/>';
  s += '<stop offset="78%" stop-color="#d9b57e" stop-opacity="0"/><stop offset="100%" stop-color="#8a5a2b" stop-opacity=".16"/>';
  s += '</radialGradient>';
  s += '<linearGradient id="wfRim" x1="0" y1="0" x2=".28" y2="1">';
  s += '<stop offset="0%" stop-color="#c99a5c"/><stop offset="42%" stop-color="#a9763c"/><stop offset="100%" stop-color="#7c4a20"/>';
  s += '</linearGradient>';
  s += '<linearGradient id="wfBrass" x1="0" y1="0" x2="1" y2="1">';
  s += '<stop offset="0%" stop-color="#f8e6b0"/><stop offset="32%" stop-color="#dcb877"/><stop offset="68%" stop-color="#a4762f"/><stop offset="100%" stop-color="#e8cc8a"/>';
  s += '</linearGradient>';
  s += '<radialGradient id="wfHubBase" cx="50%" cy="42%" r="52%">';
  s += '<stop offset="0%" stop-color="#5a3a1e" stop-opacity=".34"/><stop offset="70%" stop-color="#5a3a1e" stop-opacity=".16"/><stop offset="100%" stop-color="#5a3a1e" stop-opacity="0"/>';
  s += '</radialGradient>';
  s += '</defs>';
  // 最外暗边 + 外倒角
  s += '<circle cx="100" cy="100" r="99" fill="#3a2110"/>';
  s += '<circle cx="100" cy="100" r="98" fill="#8a5a2b"/>';
  s += '<circle cx="100" cy="100" r="' + RRO + '" fill="url(#wfRim)"/>';
  // 车木年轮（同心细线，明暗交替）
  const rings = [[97.2, '#e7c28c', .35, 1], [95.4, '#5f3c1c', .22, .8], [93.6, '#e7c28c', .18, .7], [91.8, '#5f3c1c', .2, .8], [90.2, '#e7c28c', .16, .7], [88.4, '#5f3c1c', .26, 1]];
  for (const rg of rings) s += '<circle cx="100" cy="100" r="' + rg[0] + '" fill="none" stroke="' + rg[1] + '" stroke-opacity="' + rg[2] + '" stroke-width="' + rg[3] + '"/>';
  // 木圈纹理：细密放射木丝
  for (let i = 0; i < 72; i++) {
    const g0 = noise(i + 1), g1 = noise(i + 31), g2 = noise(i + 67);
    const a = i * 5 + g0 * 2.6;
    const r0 = 87.4 + g1 * 2.2;
    const r1 = 94.6 + g2 * 1.2;
    const p0 = pt(r0, a), p1 = pt(r1, a);
    s += '<line x1="' + p0[0] + '" y1="' + p0[1] + '" x2="' + p1[0] + '" y2="' + p1[1] + '" stroke="#4d2d12" stroke-opacity="' + (0.07 + g2 * 0.1).toFixed(3) + '" stroke-width="' + (0.45 + g1 * 0.35).toFixed(2) + '"/>';
  }
  // 木圈上的两个小结疤
  for (const kn of [[38, 2.6, 1.5], [214, 2.0, 1.2]]) {
    const p = pt(91.6, kn[0]);
    s += '<g transform="rotate(' + (kn[0] + 90) + ' ' + p[0] + ' ' + p[1] + ')">';
    s += '<ellipse cx="' + p[0] + '" cy="' + p[1] + '" rx="' + kn[1] + '" ry="' + kn[2] + '" fill="#5a3517" fill-opacity=".55"/>';
    s += '<ellipse cx="' + p[0] + '" cy="' + p[1] + '" rx="' + (kn[1] * .52) + '" ry="' + (kn[2] * .52) + '" fill="#3a2110" fill-opacity=".5"/>';
    s += '</g>';
  }
  // 盘面底 + 交替扇区（两档暖白漆面）
  s += '<circle cx="100" cy="100" r="' + RF + '" fill="url(#wfFace)"/>';
  for (let i = 1; i < N; i += 2) {
    const a0 = i * seg - 90, a1 = (i + 1) * seg - 90;
    const p0 = pt(RF, a0), p1 = pt(RF, a1);
    s += '<path d="M100,100 L' + p0[0] + ',' + p0[1] + ' A' + RF + ',' + RF + ' 0 0 1 ' + p1[0] + ',' + p1[1] + ' Z" fill="#e7cb9c"/>';
  }
  // 贴边一道细漆线，起收边作用
  s += '<circle cx="100" cy="100" r="79.5" fill="none" stroke="#b98a52" stroke-opacity=".3" stroke-width=".9"/>';
  // 盘面中央的暖光／边缘压暗
  s += '<circle cx="100" cy="100" r="' + RF + '" fill="url(#wfSheen)"/>';
  // 木刻分隔槽：软影 + 暗槽 + 上侧高光
  for (let i = 0; i < N; i++) {
    const a = i * seg - 90;
    const end = pt(RF - 0.6, a);
    const ex = Number(end[0]), ey = Number(end[1]);
    s += '<line x1="100" y1="100" x2="' + end[0] + '" y2="' + end[1] + '" stroke="#5a3a1a" stroke-opacity=".22" stroke-width="4"/>';
    s += '<line x1="100" y1="100" x2="' + end[0] + '" y2="' + end[1] + '" stroke="#3d230d" stroke-opacity=".74" stroke-width="1.45"/>';
    const dx = Math.cos(rad(a)), dy = Math.sin(rad(a));
    let nx = -dy, ny = dx;
    if (ny > 0) { nx = -nx; ny = -ny; }
    const ox = nx * 1.15, oy = ny * 1.15;
    s += '<line x1="' + (100 + ox).toFixed(2) + '" y1="' + (100 + oy).toFixed(2) + '" x2="' + (ex + ox).toFixed(2) + '" y2="' + (ey + oy).toFixed(2) + '" stroke="#fff8e8" stroke-opacity=".66" stroke-width=".9"/>';
  }
  // 盘面边缘：内投影 + 内高光 + 黄铜细环
  s += '<circle cx="100" cy="100" r="' + RF + '" fill="none" stroke="#3f2412" stroke-width="1.6"/>';
  s += '<circle cx="100" cy="100" r="85" fill="none" stroke="#4a2c14" stroke-opacity=".32" stroke-width="2.4"/>';
  s += '<path d="' + arcPath(84.2, 195, 330) + '" fill="none" stroke="#fff8e8" stroke-opacity=".5" stroke-width="1.1"/>';
  s += '<circle cx="100" cy="100" r="86" fill="none" stroke="url(#wfBrass)" stroke-width="1.5"/>';
  // 木圈外沿倒角高光 / 暗边
  s += '<path d="' + arcPath(97.8, 185, 320) + '" fill="none" stroke="#f6dba9" stroke-opacity=".42" stroke-width="1.3"/>';
  s += '<path d="' + arcPath(97.8, 20, 150) + '" fill="none" stroke="#3a2110" stroke-opacity=".38" stroke-width="1.4"/>';
  // 每个分隔槽外端一颗黄铜钉
  for (let i = 0; i < N; i++) {
    const p = pt(91, i * seg - 90);
    s += '<circle cx="' + p[0] + '" cy="' + p[1] + '" r="1.7" fill="url(#wfBrass)" stroke="#5b3a16" stroke-width=".6"/>';
    s += '<circle cx="' + (Number(p[0]) - 0.45).toFixed(2) + '" cy="' + (Number(p[1]) - 0.55).toFixed(2) + '" r=".55" fill="#fff6d8" fill-opacity=".8"/>';
  }
  // 中心承台阴影（按钮盖在上面）
  s += '<circle cx="100" cy="100" r="31.5" fill="url(#wfHubBase)"/>';
  s += '<circle cx="100" cy="100" r="33.2" fill="none" stroke="#7a4f28" stroke-opacity=".3" stroke-width="1.1"/>';
  s += '<circle cx="100" cy="100" r="34.2" fill="none" stroke="#fff8e8" stroke-opacity=".22" stroke-width=".8"/>';
  s += '<circle cx="100" cy="100" r="36" fill="none" stroke="#7a4f28" stroke-opacity=".16" stroke-width=".9"/>';
  s += '</svg>';
  return s;
}

/** 日式布包便当盒（像素风）：漆盒 + 包住四角的靛蓝布 + 小红绳结 */
function bentoBoxSvg(scale) {
  const sc = scale || 3;
  const W = 34;
  const H = 26;
  const g = Array.from({ length: H }, () => new Array(W).fill(null));
  const put = (y, x0, x1, c) => { for (let x = x0; x <= x1; x++) if (y >= 0 && y < H && x >= 0 && x < W) g[y][x] = c; };
  const BOX = '#e8d6b0', BOX_HI = '#f6ead0', BOX_SH = '#c2a67c', SEAM = '#a88554';
  const CLOTH = '#33507f', CLOTH_HI = '#4a6ba0', CLOTH_LO = '#20355a', STITCH = '#ece4d2';
  const KNOT = '#c9403a', KNOT_HI = '#e8705f';

  // ── 漆盒：底 + 身 + 盖沿
  for (let y = 15; y <= 21; y++) put(y, 5, 28, y === 15 ? BOX_HI : BOX);
  put(18, 5, 28, SEAM);                      // 盖缝
  put(22, 5, 28, BOX_SH);
  put(23, 7, 26, BOX_SH);
  for (let y = 15; y <= 22; y++) { put(y, 5, 5, BOX_SH); put(y, 28, 28, BOX_SH); }

  // ── 布：盖住顶部，两侧垂下来包住盒角
  put(8, 11, 22, CLOTH);
  for (let y = 9; y <= 12; y++) put(y, 7, 26, CLOTH);
  put(13, 6, 27, CLOTH_LO);
  put(14, 6, 27, CLOTH);
  // 左右垂布（包住盒子两侧，一直垂到盒底附近）
  for (let y = 11; y <= 20; y++) {
    put(y, 4, 7, CLOTH);
    put(y, 26, 29, CLOTH);
  }
  put(21, 4, 7, CLOTH_LO);
  put(21, 26, 29, CLOTH_LO);
  // 垂布褶皱
  put(15, 5, 5, CLOTH_LO); put(18, 5, 5, CLOTH_LO); put(15, 28, 28, CLOTH_LO); put(18, 28, 28, CLOTH_LO);
  // 布纹缝线
  for (let x = 10; x <= 23; x += 5) { put(9, x, x, STITCH); put(12, x, x, STITCH); }
  put(8, 14, 19, CLOTH_HI);

  // ── 小红绳结 + 两条带子
  put(4, 16, 17, KNOT);
  put(5, 15, 18, KNOT);
  put(6, 16, 17, KNOT_HI);
  put(7, 16, 17, KNOT);
  put(8, 15, 16, KNOT); put(9, 15, 16, KNOT);
  put(8, 18, 19, KNOT); put(9, 19, 20, KNOT);

  // ── 桌面阴影
  put(24, 7, 26, 'rgba(20,10,4,.28)');
  put(25, 10, 23, 'rgba(20,10,4,.16)');

  let body = '';
  g.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const c = row[x];
      if (!c) { x++; continue; }
      let w = 1;
      while (x + w < row.length && row[x + w] === c) w++;
      body += '<rect x="' + x + '" y="' + y + '" width="' + w + '" height="1" fill="' + c + '"/>';
      x += w;
    }
  });
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '" width="' + (W * sc) + '" height="' + (H * sc) + '" shape-rendering="crispEdges">' + body + '</svg>';
}

/** 12×12 像素食物：按品类与名字散列到 4 种轮廓（碗/盘/瓶/罐） */
function foodSprite(key, kind) {
  const tail = String(key || '').split('.').pop();
  const pal = PIXEL_PALETTE[tail] || ['#e8a33d', '#a06020'];
  const h = tail.split('').reduce((a, c) => a + c.charCodeAt(0), 0);
  const shape = kind === 'drink' ? (h % 2 ? 'bottle' : 'can') : ['bowl', 'plate', 'bag'][h % 3];
  const W = 12;
  const H = 12;
  const g = [];
  for (let y = 0; y < H; y++) g.push(new Array(W).fill(null));
  const put = (y, x0, x1, c) => { for (let x = x0; x <= x1; x++) if (y >= 0 && y < H && x >= 0 && x < W) g[y][x] = c; };

  if (shape === 'bowl') {
    put(3, 3, 8, pal[0]);              // 冒尖的食物
    put(4, 2, 9, pal[0]);
    put(5, 2, 9, pal[1]);
    put(6, 3, 8, pal[1]);
    g[4][4] = pal[1]; g[4][7] = pal[1];
  } else if (shape === 'plate') {
    put(4, 3, 8, pal[0]);
    put(5, 2, 9, pal[0]);
    put(6, 1, 10, pal[1]);             // 盘子边
    put(7, 2, 9, pal[1]);
    g[4][5] = pal[1]; g[5][6] = pal[1];
  } else if (shape === 'bag') {
    put(2, 4, 7, pal[1]);              // 封口
    put(3, 3, 8, pal[0]);
    put(4, 3, 8, pal[0]);
    put(5, 3, 8, pal[0]);
    put(6, 3, 8, pal[0]);
    put(7, 3, 8, pal[1]);
    put(8, 3, 8, pal[1]);
    put(5, 4, 7, pal[1]);
  } else if (shape === 'bottle') {
    put(0, 5, 6, pal[1]);             // 瓶盖
    put(1, 4, 7, pal[1]);
    put(2, 4, 7, pal[1]);
    put(3, 3, 8, pal[0]);
    put(4, 3, 8, pal[0]);
    put(5, 3, 8, pal[0]);
    put(6, 3, 8, pal[0]);
    put(7, 3, 8, pal[0]);
    put(8, 3, 8, pal[0]);
    put(9, 3, 8, pal[1]);
    put(5, 4, 7, pal[1]);             // 标签
  } else {                             // can
    put(2, 3, 8, pal[1]);             // 罐口
    put(3, 3, 8, pal[1]);
    put(4, 3, 8, pal[0]);
    put(5, 3, 8, pal[0]);
    put(6, 3, 8, pal[0]);
    put(7, 3, 8, pal[0]);
    put(8, 3, 8, pal[1]);
    put(9, 4, 7, pal[1]);
  }
  return g;
}

/** 把二维色块数组画成 SVG（crispEdges，保证像素边缘） */
function pixelSvg(grid, size) {
  const rows = grid.length;
  const cols = grid[0].length;
  const rects = [];
  grid.forEach((row, y) => row.forEach((c, x) => {
    if (c) rects.push({ x, y, c });
  }));
  return {
    rects,
    viewBox: '0 0 ' + cols + ' ' + rows,
    width: size,
    height: size,
    cols,
    rows,
  };
}

/** 厨师猪：18×26 手绘像素（帽檐阴影 / 耳朵 / 眼睛 / 猪鼻 / 围裙 / 双臂 / 鞋） */
let __lastPrizeKey = '';   // 最近一次抽中的食材 key（气泡用；模块级避免跨组件 state 不一致）
const CHEF_GRID = (() => {
  const W = 18;
  const H = 26;
  const g = [];
  const put = (y, x0, x1, c) => { for (let x = x0; x <= x1; x++) g[y][x] = c; };
  for (let y = 0; y < H; y++) g.push(new Array(W).fill(null));
  const HAT = '#fff4de', HAT_SH = '#e6d7bd', BRIM = '#c9b79a';
  const SKIN = '#f7b6bb', SKIN_SH = '#e59aa2', EAR = '#ec8f9b', EAR_SH = '#cd7482';
  const EYE = '#332722', SNOUT = '#f09aa5', NOSE = '#b0636f';
  const SHIRT = '#2f5f66', SHIRT_SH = '#254c52', APRON = '#f2e6d0', APRON_SH = '#dcc9a8';
  const PANTS = '#4a3626', SHOE = '#33241a', SHOE_SH = '#241a12';

  // —— 帽子：窄顶 → 蓬开 → 收口帽箍 → 箍下阴影 ——
  put(0, 6, 11, HAT);
  put(1, 5, 12, HAT);
  put(2, 3, 14, HAT);
  put(3, 2, 15, HAT);
  put(4, 2, 15, HAT);
  g[4][2] = HAT_SH; g[4][15] = HAT_SH;
  g[1][12] = HAT_SH; g[2][14] = HAT_SH; g[3][15] = HAT_SH;   // 右侧体积阴影
  put(5, 3, 14, HAT);                       // 帽箍（比帽身窄，形成外沿）
  put(6, 3, 14, BRIM);                      // 箍下阴影（压在额头上）

  // —— 耳朵（2 格宽，紧贴帽箍/脸侧，下端收尖） ——
  put(6, 1, 2, EAR); put(6, 15, 16, EAR);
  put(7, 1, 2, EAR); put(7, 15, 16, EAR);
  put(8, 1, 2, EAR_SH); put(8, 15, 16, EAR_SH);
  put(9, 2, 2, EAR_SH); put(9, 15, 15, EAR_SH);
  g[7][2] = EAR_SH; g[7][15] = EAR_SH;      // 耳窝

  // —— 脸 ——
  put(7, 3, 14, SKIN);
  put(8, 3, 14, SKIN);
  put(9, 3, 14, SKIN);
  put(10, 3, 14, SKIN);
  put(11, 3, 14, SKIN);
  g[8][5] = EYE; g[8][12] = EYE;            // 眼睛
  g[9][3] = SKIN_SH; g[9][14] = SKIN_SH;    // 腮
  put(9, 7, 10, SNOUT);                     // 猪鼻
  put(10, 7, 10, SNOUT);
  g[10][8] = NOSE; g[10][9] = NOSE;         // 鼻孔
  g[11][8] = SKIN_SH; g[11][9] = SKIN_SH;   // 嘴

  // —— 脖子 + 衬衫 + 围裙（领巾 / 围裙带） ——
  put(12, 5, 12, SKIN_SH);
  put(13, 4, 13, SHIRT); put(13, 7, 10, APRON);
  put(14, 3, 14, SHIRT); put(14, 5, 12, APRON); put(14, 1, 2, SHIRT_SH); put(14, 15, 16, SHIRT_SH);
  put(15, 3, 14, SHIRT); put(15, 4, 13, APRON); put(15, 1, 2, SHIRT_SH); put(15, 15, 16, SHIRT_SH);
  put(16, 3, 14, SHIRT); put(16, 4, 13, APRON); put(16, 1, 2, SHIRT); put(16, 15, 16, SHIRT);
  put(17, 3, 14, SHIRT); put(17, 4, 13, APRON); put(17, 1, 2, SHIRT); put(17, 15, 16, SHIRT);
  put(18, 3, 14, SHIRT_SH); put(18, 4, 13, APRON); put(18, 1, 2, SKIN); put(18, 15, 16, SKIN);
  put(19, 3, 14, SHIRT_SH); put(19, 4, 13, APRON); put(19, 1, 2, SKIN_SH); put(19, 15, 16, SKIN_SH);
  put(20, 4, 13, APRON); g[20][4] = APRON_SH; g[20][13] = APRON_SH;
  put(21, 4, 13, APRON_SH);                 // 围裙下摆
  g[15][4] = APRON_SH; g[15][13] = APRON_SH;  // 围裙两侧压暗
  // —— 裤腿 + 鞋 ——
  put(22, 4, 6, PANTS); put(22, 11, 13, PANTS);
  put(23, 4, 6, PANTS); put(23, 11, 13, PANTS);
  put(24, 3, 7, SHOE); put(24, 10, 14, SHOE);
  put(25, 3, 7, SHOE_SH); put(25, 10, 14, SHOE_SH);
  return g;
})();

/** 渲染一个精灵 */
function renderSprite(grid, size, cls) {
  let body = '';
  grid.forEach((row, y) => row.forEach((c, x) => {
    if (c) body += '<rect x="' + x + '" y="' + y + '" width="1" height="1" fill="' + c + '"/>';
  }));
  return h('svg', {
    className: 'spg-px ' + (cls || ''),
    viewBox: '0 0 ' + grid[0].length + ' ' + grid.length,
    width: size,
    height: Math.round(size * grid.length / grid[0].length),
    shapeRendering: 'crispEdges',
    dangerouslySetInnerHTML: { __html: body },
  });
}

/** 食堂背景整图：木梁 + 纸灯笼暖光锥 + 竖木板墙 + 两层酒架
 *  纯 SVG 大色块（不逐像素），整图约 12KB，画面比例按面板实际高度生成 */
function canteenArtSvg(H) {
  const W = 280;
  const cTop = H - 100;
  const o = [];
  const R = (x, y, w, h, f, op) => {
    o.push('<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" fill="' + f + '"' +
      (op == null ? '' : ' opacity="' + op + '"') + '/>');
  };
  const C = (cx, cy, r, f) => o.push('<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="' + f + '" shape-rendering="auto"/>');

  // —— 后墙：一块块竖木板（明暗交替 + 接缝 + 木纹） ——
  const planks = ['#3f2c1e', '#45311f', '#39271a', '#483421', '#3d2a1c', '#422e1e'];
  for (let x = 0; x < W; x += 14) {
    R(x, 0, 14, H, planks[(x / 14) % planks.length]);
    R(x + 13, 0, 1, H, '#241509');
    if ((x / 14) % 3 === 1) R(x + 5, 50, 1, Math.max(0, H - 170), 'rgba(160,112,68,.10)');
  }
  o.push('<rect x="0" y="0" width="' + W + '" height="' + H + '" fill="url(#spgb-wall)"/>');

  // —— 顶部木梁 + 两侧立柱（梁身被招牌压住上半，露出的下沿带受光面） ——
  R(0, 30, W, 24, '#3a2113');
  R(0, 30, W, 2, '#5a3520');
  R(0, 38, W, 3, '#4a2c18');
  R(0, 41, W, 5, '#6b4526');
  R(0, 41, W, 1, '#8a5a34');
  R(0, 46, W, 2, '#2a170c');
  R(0, 48, W, 6, '#1c0f07');
  for (let x = 24; x < W; x += 56) R(x, 43, 2, 2, '#2a170c');
  R(0, 30, 6, H - 30, '#3a2113'); R(0, 30, 1, H - 30, '#5a3520');
  R(274, 30, 6, H - 30, '#3a2113'); R(279, 30, 1, H - 30, '#5a3520');

  // —— 两盏纸灯笼：吊绳 / 顶盖 / 纸面 / 灯芯 / 底盖 / 流苏 + 阶梯暖光锥 ——
  const cone = (cx) => {
    // 阶梯光锥：越往下越宽、越淡，保留像素台阶而不是一条硬边斜线
    const y0 = 84;
    const steps = 20;
    const stepH = Math.ceil((cTop - y0) / steps);
    for (let i = 0; i < steps; i++) {
      const y = y0 + i * stepH;
      const t = i / (steps - 1);
      const half = 6 + t * 62;
      const a = 0.16 * (1 - t * 0.86);
      R(Math.round(cx - half), y, Math.round(half * 2), stepH, '#ffd090', a.toFixed(3));
    }
  };
  const lantern = (cx) => {
    C(cx, 65, 28, 'url(#spgb-glow)');
    R(cx - 1, 49, 2, 7, '#6b4a2a');            // 吊绳
    R(cx - 6, 56, 12, 2, '#4a2c18');           // 顶盖
    R(cx - 7, 58, 14, 2, '#f7d79a');
    R(cx - 7, 60, 14, 2, '#ffdfa4');           // 纸面（上下收口）
    R(cx - 9, 62, 18, 8, '#ffdfa4');
    R(cx - 7, 70, 14, 2, '#ffdfa4');
    R(cx - 7, 60, 2, 2, '#f0b86a'); R(cx + 5, 60, 2, 2, '#f0b86a');
    R(cx - 9, 62, 2, 8, '#f0b86a');
    R(cx + 7, 62, 2, 8, '#f0b86a');
    R(cx - 7, 70, 2, 2, '#f0b86a'); R(cx + 5, 70, 2, 2, '#f0b86a');
    R(cx - 4, 62, 8, 6, '#fff3cc');            // 灯芯
    R(cx - 4, 60, 1, 12, '#e8b46a');           // 竹篾
    R(cx + 3, 60, 1, 12, '#e8b46a');
    R(cx - 7, 72, 14, 2, '#f0b86a');
    R(cx - 6, 74, 12, 2, '#4a2c18');           // 底盖
    R(cx - 1, 76, 2, 6, '#c9a24a');            // 流苏
    R(cx - 2, 82, 4, 2, '#b88a34');
  };
  cone(26); cone(254);
  lantern(26); lantern(254);

  // —— 挂木牌的横杆（铁木混搭，两端有墙座） ——
  R(2, 94, 276, 3, '#6b5a48');
  R(2, 94, 276, 1, '#a89578');
  R(2, 97, 276, 1, '#2a1d10');
  R(6, 91, 4, 8, '#8b8474'); R(270, 91, 4, 8, '#8b8474');
  R(6, 91, 4, 1, '#c9c2ae'); R(270, 91, 4, 1, '#c9c2ae');

  // —— 两层酒架 + 瓶形酒瓶（瓶身 / 肩 / 瓶口 / 软木塞 / 高光 / 标签） ——
  if (cTop >= 264) {
    const s1 = cTop - 96;
    const s2 = cTop - 54;
    const shelf = (y) => {
      R(4, y, 272, 9, '#5a3a20');
      R(4, y, 272, 2, '#8a5a34');
      R(4, y + 9, 272, 2, 'rgba(0,0,0,.4)');
      R(4, y + 11, 6, 10, '#2a170c');
      R(270, y + 11, 6, 10, '#2a170c');
    };
    R(4, s1 - 34, 272, 38, 'rgba(0,0,0,.16)');
    shelf(s1); shelf(s2);
    const bottle = (x, gy, bh, c, d, hi, lb) => {
      const t = gy - bh;
      R(x + 2, t - 6, 4, 2, '#c9a06a');        // 软木塞
      R(x + 2, t - 4, 4, 2, d);                // 瓶口
      R(x + 1, t - 2, 6, 2, c);                // 瓶肩
      R(x, t, 8, bh, c);                       // 瓶身
      R(x, t, 2, bh, d);                       // 左侧暗面
      R(x + 6, t, 2, bh, d);                   // 右侧暗面
      R(x + 2, t + 2, 1, bh - 6, hi);          // 高光
      R(x + 2, gy - 8, 4, 3, lb);              // 酒标
      R(x, gy - 1, 8, 1, 'rgba(0,0,0,.35)');   // 接触影
    };
    [
      [12, 22, '#4f8f5f', '#356a44', '#84c08c', '#e8dcb8'],
      [30, 18, '#b98a3e', '#8f6528', '#e8c07a', '#4a3524'],
      [48, 26, '#a84a4a', '#7f3333', '#d07a6a', '#f0e2c4'],
      [66, 20, '#7a4f9a', '#5a3672', '#a97fc4', '#e8dcb8'],
      [186, 24, '#4f7fa8', '#365d7f', '#8fb8d8', '#f0e2c4'],
      [204, 18, '#4f8f5f', '#356a44', '#84c08c', '#4a3524'],
      [222, 22, '#b98a3e', '#8f6528', '#e8c07a', '#e8dcb8'],
      [240, 26, '#a84a4a', '#7f3333', '#d07a6a', '#4a3524'],
      [258, 20, '#7a4f9a', '#5a3672', '#a97fc4', '#f0e2c4'],
    ].forEach((b) => bottle(b[0], s1 + 1, b[1], b[2], b[3], b[4], b[5]));
    [
      [16, 20, '#4f7fa8', '#365d7f', '#8fb8d8', '#e8dcb8'],
      [34, 16, '#b98a3e', '#8f6528', '#e8c07a', '#e8dcb8'],
      [52, 22, '#4f8f5f', '#356a44', '#84c08c', '#4a3524'],
      [70, 18, '#a84a4a', '#7f3333', '#d07a6a', '#f0e2c4'],
      [190, 20, '#7a4f9a', '#5a3672', '#a97fc4', '#e8dcb8'],
      [208, 16, '#c9b48a', '#9a8564', '#e8d8b8', '#4a3524'],
      [226, 22, '#4f7fa8', '#365d7f', '#8fb8d8', '#f0e2c4'],
      [244, 18, '#4f8f5f', '#356a44', '#84c08c', '#e8dcb8'],
      [262, 20, '#b98a3e', '#8f6528', '#e8c07a', '#4a3524'],
    ].forEach((b) => bottle(b[0], s2 + 1, b[1], b[2], b[3], b[4], b[5]));
  }

  return '<svg class="spg-art" viewBox="0 0 280 ' + H + '" width="280" height="' + H +
    '" preserveAspectRatio="none" shape-rendering="crispEdges" aria-hidden="true"><defs>' +
    '<linearGradient id="spgb-wall" x1="0" y1="0" x2="0" y2="1">' +
    '<stop offset="0" stop-color="#080e10" stop-opacity=".62"/><stop offset=".3" stop-color="#0a0f11" stop-opacity="0"/>' +
    '<stop offset="1" stop-color="#0e0804" stop-opacity=".5"/></linearGradient>' +
    '<radialGradient id="spgb-glow"><stop offset="0" stop-color="#ffe1a8" stop-opacity=".8"/>' +
    '<stop offset=".55" stop-color="#ffc070" stop-opacity=".28"/><stop offset="1" stop-color="#ffb060" stop-opacity="0"/></radialGradient>' +
    '</defs>' + o.join('') + '</svg>';
}

/** 前景出餐台：台面高光 / 台沿 / 台身暗部 + 2 个出餐盘 + 1 个蒸笼
 *  独立一层（z-index 6）压在厨师前面，厨师只露出上半身 */
function canteenCounterSvg(empty) {
  const W = 280;
  const gy = 50;             // 台面高度（上方 50px 留给盘子/蒸笼/热气）
  const o = [];
  const R = (x, y, w, h, f) => o.push('<rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" fill="' + f + '"/>');

  // —— 台面：亮顶 + 台沿 + 台身 ——
  R(0, gy, W, 8, '#c28a52');
  R(0, gy, W, 1, '#f2c58c');
  R(0, gy + 1, W, 1, '#e0aa6e');
  R(0, gy + 6, W, 2, '#8a5a30');
  R(0, gy + 8, W, 4, '#6b4426');
  R(0, gy + 8, W, 1, '#d9a86a');
  R(0, gy + 11, W, 1, '#2a170c');
  R(0, gy + 12, W, 150 - gy - 12, '#4e321d');
  for (let i = 0; i * 22 < W; i++) {
    const x = i * 22;
    R(x, gy + 12, 20, 138 - gy, i % 2 ? '#5a3a22' : '#54351f');
    R(x + 20, gy + 12, 2, 138 - gy, '#33200f');
    R(x, gy + 12, 1, 138 - gy, 'rgba(255,200,140,.05)');
  }
  R(0, gy + 12, W, 7, 'rgba(0,0,0,.42)');
  R(0, gy + 19, W, 1, 'rgba(0,0,0,.18)');
  // 黄铜脚踏杆 + 支架
  R(0, gy + 36, W, 1, '#7a5a1e');
  R(0, gy + 37, W, 3, '#c9a24a');
  R(0, gy + 37, W, 1, '#f0d48a');
  for (let x = 18; x < W; x += 58) { R(x, gy + 40, 5, 9, '#8a6a2e'); R(x, gy + 40, 5, 1, '#c9a24a'); }
  // 台面暖光（两盏灯笼落下来的光斑）+ 底部压暗
  R(8, gy, 84, 8, 'rgba(255,206,140,.15)');
  R(190, gy, 90, 8, 'rgba(255,206,140,.15)');
  R(18, gy, 58, 4, 'rgba(255,226,170,.2)');
  R(214, gy, 62, 4, 'rgba(255,226,170,.2)');
  R(0, 128, W, 22, 'rgba(10,6,3,.55)');

  // —— 出餐盘 ——
  const plate = (cx, kind) => {
    const x = cx - 16;
    R(x + 1, gy, 30, 2, 'rgba(24,12,4,.35)');
    R(x, gy - 4, 32, 4, '#efe4d0');
    R(x, gy - 4, 32, 1, '#fffaf0');
    R(x + 2, gy - 3, 28, 2, '#dccdb4');
    R(x + 1, gy - 1, 30, 1, '#c3b296');
    if (kind === 'bun') {
      // 三个小笼包：中间高、两边低
      R(x + 4, gy - 9, 9, 5, '#f2d9ae');
      R(x + 4, gy - 9, 9, 1, '#fdf0d6');
      R(x + 4, gy - 5, 9, 1, '#d9b884');
      R(x + 12, gy - 11, 9, 7, '#f2d9ae');
      R(x + 12, gy - 11, 9, 1, '#fdf0d6');
      R(x + 12, gy - 5, 9, 1, '#d9b884');
      R(x + 15, gy - 13, 3, 2, '#f2d9ae');
      R(x + 15, gy - 13, 3, 1, '#fdf0d6');
      R(x + 20, gy - 9, 9, 5, '#f2d9ae');
      R(x + 20, gy - 9, 9, 1, '#fdf0d6');
      R(x + 20, gy - 5, 9, 1, '#d9b884');
      R(x + 3, gy - 8, 3, 2, '#7fb069');
    } else {
      R(x + 6, gy - 11, 20, 6, '#d97a52');
      R(x + 6, gy - 11, 20, 1, '#f0a074');
      R(x + 8, gy - 9, 16, 1, '#b85c3c');
      R(x + 10, gy - 13, 12, 2, '#e88a5c');
      R(x + 4, gy - 6, 4, 2, '#7fb069');
      R(x + 24, gy - 8, 3, 2, '#7fb069');
    }
  };
  if (!empty) {
    plate(38, 'bun');
    plate(206, 'fish');

    // —— 蒸笼：竹篾圈 + 盖 + 热气 ——
    const sx = 232;
    R(sx + 4, gy - 27, 24, 2, '#e8cfa4');
    R(sx + 12, gy - 30, 8, 3, '#c49a5e');
    R(sx + 13, gy - 31, 6, 1, '#e8cfa4');
    R(sx + 5, gy - 25, 22, 2, '#f4dcae');
    R(sx, gy - 23, 32, 3, '#d9b57e');
    R(sx, gy - 23, 32, 1, '#f4dcae');
    R(sx, gy - 20, 32, 6, '#cfa86e');
    R(sx, gy - 20, 32, 1, '#e8cfa4');
    R(sx, gy - 14, 32, 1, '#8a6236');
    R(sx, gy - 13, 32, 6, '#d9b57e');
    R(sx, gy - 13, 32, 1, '#f0d8ac');
    R(sx, gy - 7, 32, 1, '#8a6236');
    R(sx, gy - 6, 32, 6, '#c49a5e');
    R(sx, gy - 6, 32, 1, '#e0bd88');
    R(sx, gy, 32, 1, 'rgba(0,0,0,.3)');
    for (let i = 4; i < 30; i += 8) {
      R(sx + i, gy - 23, 1, 17, 'rgba(120,80,40,.25)');
      R(sx + i + 3, gy - 23, 1, 17, 'rgba(255,235,200,.18)');
    }
    R(sx + 8, gy - 38, 3, 7, 'rgba(255,255,255,.20)');   // 热气（静态，截图可见）
    R(sx + 15, gy - 42, 3, 6, 'rgba(255,255,255,.16)');
    R(sx + 22, gy - 39, 3, 8, 'rgba(255,255,255,.14)');
    R(sx + 11, gy - 33, 2, 4, 'rgba(255,255,255,.22)');
    R(sx + 19, gy - 34, 2, 5, 'rgba(255,255,255,.18)');
  }

  return '<svg viewBox="0 0 280 150" width="280" height="150" preserveAspectRatio="none" ' +
    'shape-rendering="crispEdges" aria-hidden="true">' + o.join('') + '</svg>';
}

      // ---------- 独立手账：它不在家的时候（菜单「🍀 旅行」）----------
      if (which === 'travel') {
        return h(React.Fragment, null, root([
          head('🏠', '它不在家的时候', '', moodBadgeNode),
          h(AwayPanel, { key: 'travel', st: st, act: act, setToast: setToast }),
        ], 720), flyNode);
      }

      // ---------- R71 对话 / 设置 ----------
      if (which === 'chat') {
        return h(React.Fragment, null, root([
          head('🐷', '和鲨猪说话', '', moodBadgeNode),
          h(SpgChatPage, { st: st, act: act, busy: busy }),
        ], 340), flyNode);
      }
      if (which === 'settings') {
        return h(React.Fragment, null, root([
          head('⚙️', '鲨猪设置', '', moodBadgeNode),
          h(SpgSettingsPage, { st: st, act: act, busy: busy }),
        ], 340), flyNode);
      }

      // ---------- 猪猪食堂 ----------
      const c = st.canteen || {};
      // 状态可能缺字段（旧档/损坏），统一兜底，避免面板显示 NaN
      const sat = Number.isFinite(Number(c.satiety)) ? Number(c.satiety) : 80;
      const thi = Number.isFinite(Number(c.thirst)) ? Number(c.thirst) : 80;
      const fullGuard = Number.isFinite(Number(c.fullGuard)) ? Number(c.fullGuard) : 95;
      const allKeys = Object.keys(stCat || {});
      // 按目录顺序排列（不是存档 JSON 的键序）：木牌 / 图鉴 / 合成目标的位置永远稳定。
      const owned = allKeys.map((k) => [k, Number(stInv[k]) || 0]).filter(([k, n]) => n > 0 && stCat[k]);
      // 选中的食材可能已经喂完了：只有库存里还有才算（否则详情卡残留、按钮可点但会 out-of-stock）
      const sel = selected ? stCat[selected] : null;   // 未拥有也能看详情
      const mealNow = c.meal || {};
      const unlimitedWheel = !!(st.settings && st.settings.devUnlimitedWheel);
      const mealTokens = Math.max(0, Math.round(Number(mealNow.tokens) || 0));
      const canSpinNow = unlimitedWheel || mealTokens > 0;   // 只看饭票（dev 开关不限次数）
      // 无票时按钮上的倒计时：用服务端给的 nextAt，跟随现有 tick 刷新，不额外起定时器
      // 只报"几点发"，不写"还有多久"——原来那行太长会被面板裁掉
      const nextMealText = () => {
        const at = Number(mealNow.nextAt) || 0;
        if (!at) return '饭票已发完';
        const d = new Date(at);
        const atLabel = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
        return '饭点 ' + atLabel + ' 发饭票';
      };
      const selOwned = selected ? (stInv[selected] || 0) : 0;
      const RAR = {
        common: { cls: 'common', label: '普通' },
        rare: { cls: 'rare', label: '稀有' },
        epic: { cls: 'epic', label: '史诗' },
        legendary: { cls: 'legendary', label: '传说' },
      };
      const rarOf = (it) => RAR[(it && it.rarity) || 'common'] || RAR.common;

      // 12 格图鉴（V4：不再是死代码。菜单按钮 / 空店都能翻开；所有食材都有名有图有状态）
      let lastSeen = 0;
      try { lastSeen = Number(window.localStorage.getItem('sharkpig-games:lastseen') || 0) || 0; } catch { /* ignore */ }
      const unlockedMap = st.unlocked || {};
      const unlockedCount = allKeys.filter((k) => !!unlockedMap[k]).length;
      // 菜单只摆「拥有过」的菜：现在有库存，或解锁过（吃完了也留着）；从没见过的不显示。
      const menuKeys = allKeys.filter((k) => (Number(stInv[k]) || 0) > 0 || Number(unlockedMap[k] || 0) > 0);
      const slots = menuKeys.map((k) => {
        const it2 = stCat[k] || {};
        const n = Number(stInv[k]) || 0;
        const r2 = rarOf(it2);
        const unlockedAt = Number(unlockedMap[k] || 0);
        const isNew = unlockedAt > lastSeen && Date.now() - unlockedAt < 7 * 24 * 3600 * 1000;
        // 菜单不渲染未见过的卡：只有 owned / seen 两态
        const stateCls = n > 0 ? ' owned' : ' seen';
        const meta = n > 0 ? '在架上' : '解锁了 · 吃完了';
        return h('button', {
          key: k,
          type: 'button',
          className: 'spg-slot ' + r2.cls + stateCls + (selected === k ? ' sel' : ''),
          title: it2.name + (n > 0 ? ' × ' + n : '（已解锁，现在没有）'),
          'aria-label': it2.name + '，' + r2.label + '，' + (n > 0 ? '有 ' + n + ' 份' : '解锁了但吃完了'),
          onClick: () => {
            setNotice('');
            setSelected(k);
            setShowAll(false);
          },
        },
          h('span', { className: 'spg-slot-rar ' + r2.cls, 'aria-hidden': 'true' }),
          h('span', { className: 'spg-slot-art' }, foodImg(k, 48, it2.emoji)),
          h('span', { className: 'spg-slot-name' }, it2.name),
          h('span', { className: 'spg-slot-meta' }, meta),
          n > 0 ? h('span', { className: 'spg-count', 'aria-hidden': 'true' }, '×' + n) : null,
          n <= 0 ? h('span', { className: 'spg-slot-seen', 'aria-hidden': 'true' }, '吃完了') : null,
          !dnd && isNew ? h('span', { className: 'spg-new' }, 'NEW') : null,
        );
      });

      // 合成：3 份同类 → 1 份同类更高一档（与 core/wheel.js 的 exchangePlan 同一规则；只做展示与触发）
      const exchangeInfo = (() => {
        if (!sel) return null;
        const order = ['common', 'rare', 'epic', 'legendary'];
        const ri = order.indexOf(sel.rarity);
        const ownedN = Number(stInv[selected]) || 0;
        if (ownedN < 3 || ri < 0 || ri >= order.length - 1) return null;
        const nextRarity = order[ri + 1];
        const targets = allKeys.filter((k) => stCat[k] && stCat[k].kind === sel.kind
          && stCat[k].rarity === nextRarity && (Number(stInv[k]) || 0) < 99);
        if (!targets.length) return null;
        return {
          ownedN,
          nextRarity,
          nextLabel: RAR[nextRarity].label,
          targetNames: targets.slice(0, 2).map((k) => stCat[k].name),
          targetCount: targets.length,
        };
      })();
      const doExchange = async () => {
        if (!exchangeInfo) return;
        const res = await act('/exchange', { key: selected });
        setToast(res && res.ok ? '合成成功：' + res.got.item.name : '合不了');
        window.setTimeout(() => setToast(''), 3000);
      };

      // —— 详情卡：大图 + 风味 + 图鉴进度 + 合成入口（合成不再是藏在流程里的死按钮）——
      const detail = sel
        ? h('div', { className: 'spg-detail pop rarity-' + rarOf(sel).cls },
            h('button', {
              className: 'spg-detailback',
              type: 'button',
              'aria-label': '返回食材列表',
              onClick: () => setSelected(null),
            }, '‹'),
            h('span', { className: 'spg-ribbon ' + rarOf(sel).cls }, rarOf(sel).label),
            h('div', { className: 'spg-frame' }, foodImg(selected, 72, sel.emoji)),
            h('div', { style: { minWidth: 0, flex: 1 } },
              h('div', { className: 'spg-name' }, sel.name),
              h('div', { className: 'spg-chips' },
                h('span', { className: 'spg-chip ghost' },
                  (sel.kind === 'snack' ? '零食' : '饮料') + ' · ' +
                  ((Number(stInv[selected]) || 0) > 0 ? '有 ' + (Number(stInv[selected]) || 0) + ' 份' : ((st.unlocked || {})[selected] ? '解锁了但吃完了' : '还没见过'))),
                h('span', { className: 'spg-effpill' + (sel.kind === 'drink' ? ' drink' : '') },
                  Ico(sel.kind === 'drink' ? 'drop' : 'bowl', { size: 11, color: '#fff' }),
                  (sel.kind === 'snack' ? '饱食' : '水分') + ' +' + (sel.value != null ? sel.value : 18),
                ),
              ),
              h('div', { className: 'spg-desc' }, sel.desc || CANTEEN_FLAVOR[selected] || '热乎乎的一份，刚好垫垫肚子。'),
              h('div', { className: 'spg-detail-foot' },
                h('span', null, '食材图鉴 '),
                h('b', null, unlockedCount + ' / ' + allKeys.length),
                h('span', null, ' · ' + ((st.unlocked || {})[selected] ? '已解锁' : '还没见过')),
              ),
              exchangeInfo
                ? h('div', { className: 'spg-exrow' },
                    h('button', {
                      className: 'spg-exchange',
                      type: 'button',
                      disabled: !!inflightRef.current['/exchange'],
                      title: '消耗 3 份同类，合成 1 份更高稀有度',
                      onClick: () => { void doExchange(); },
                    }, '3 份换 1 份 → ' + exchangeInfo.nextLabel),
                    h('span', { className: 'spg-exnote' },
                      '有 ' + exchangeInfo.ownedN + ' 份 · 可换 ',
                      h('b', null, exchangeInfo.nextLabel),
                      '（' + exchangeInfo.targetNames.join(' / ') + (exchangeInfo.targetCount > exchangeInfo.targetNames.length ? ' 等' : '') + '）',
                    ),
                  )
                : null,
            ),
          )
        : null;

      // ---------- 手绘小店 V4：整幅底图 + 前景柜台分层 + 主厨 + 贴在柜台上的有货木牌 ----------
      // 面板高度由 root() 的内联样式决定（340~500）；场景坐标/柜台线用同一公式算，底图 cover 后不跑位。
      const sceneH = Math.min(500, Math.max(340, maxH));
      // 底图 800x1000：按面板实际尺寸铺满（100% 100%），柜台线在图高 ≈61.7% 处，
      // 这样无论面板 340~470 高，柜台/木牌/操作栏的相对关系都成立，不会在矮屏上只剩 24px 柜台。
      const counterY = Math.round(sceneH * 0.617);
      const sceneVars = { '--spg-counter-y': counterY + 'px' };
      // 奶蛙厨师 4 款样式统一 520×600 画布（宽高比 0.867）：按「顶栏下沿 → 柜台顶」可用高度定高，
      // 高屏约 170×196，矮屏收小，帽顶永远不被顶栏切掉，脚被前景柜台自然挡住；换装不跳位。
      const chefH = Math.max(116, Math.min(196, Math.round(counterY - 98)));
      const chefW = Math.round(chefH * 520 / 600);

      const moodCodeRaw = (moodNow && moodNow.code) || 'ok';
      const moodCode = (moodCodeRaw === 'faint' || moodCodeRaw === 'hungry' || moodCodeRaw === 'thirsty'
        || moodCodeRaw === 'full' || moodCodeRaw === 'ok') ? moodCodeRaw : 'ok';
      const moodSay = CANTEEN_MOOD_SAY[moodCode] || null;
      // 点鲨猪状态气泡：按它想吃的类型挑一份有货的（渴了先拿饮料，饿了先拿零食）
      const moodFood = (() => {
        if (!owned.length || !moodSay || !moodSay.pick) return null;
        const hit = owned.find(([k]) => stCat[k] && stCat[k].kind === moodSay.pick);
        return (hit || owned[0])[0];
      })();
      const openMoodFood = () => {
        if (!moodFood) return;
        setNotice('');
        setSelected(moodFood);
        setShowAll(false);
      };
      const sayClickable = !!(moodSay && moodSay.action && moodFood);

      const signBoard = (k, it2, cnt) => {
        const r = rarOf(it2);
        const lines = canteenNameLines(it2.name);
        const unlockedAt = Number(unlockedMap[k] || 0);
        const isNew = unlockedAt > lastSeen && Date.now() - unlockedAt < 7 * 24 * 3600 * 1000;
        return h('button', {
          key: k,
          type: 'button',
          className: 'spg-sign' + (selected === k ? ' sel' : '') + (r.cls !== 'common' ? ' ' + r.cls : ''),
          title: it2.name + ' × ' + cnt + '（' + r.label + '）',
          'aria-label': it2.name + '，' + r.label + '，有 ' + cnt + ' 份',
          'aria-pressed': selected === k,
          onClick: () => {
            setNotice('');
            setSelected(selected === k ? null : k);
          },
        },
          h('span', { className: 'spg-sign-board' },
            h('span', { className: 'spg-sign-pic' }, foodImg(k, 30, it2.emoji)),
            h('span', { className: 'spg-sign-stack' },
              ...lines.map((line, j) => h('span', { key: j, className: 'spg-sign-ch' }, line)),
            ),
            // 数量用明确的 ×N 药丸：比裸数字一眼能懂，也不遮食物图
            h('span', { className: 'spg-sign-n', 'aria-hidden': 'true' }, '×' + cnt),
          ),
          !dnd && isNew ? h('span', { className: 'spg-new' }, 'NEW') : null,
        );
      };

      // 发饭票时间：只写发放时间点（不再有"可领窗口"）
      const mealIssueText = (() => {
        const list = (c.meal && Array.isArray(c.meal.issueAt) && c.meal.issueAt.length)
          ? c.meal.issueAt
          : ((st.settings && Array.isArray(st.settings.mealIssueAt)) ? st.settings.mealIssueAt : []);
        const clean = list.map((x) => String(x || '')).filter(Boolean);
        return clean.length ? clean.join(' / ') : '12:00 / 17:30';
      })();
      const mealSignNode = h('div', { className: 'spg-meal-sign', title: '每天的发饭票时间' },
        h('span', { className: 'spg-meal-ico' }, Ico('ticket', { size: 11 })),
        h('span', { className: 'spg-meal-line' }, '发饭票：' + mealIssueText),
      );

      const menuBtnNode = h('button', {
        className: 'spg-allbtn',
        type: 'button',
        onClick: () => { setSelected(null); setNotice(''); setShowAll(true); },
        'aria-label': '翻开食材图鉴，已解锁 ' + unlockedCount + ' / ' + allKeys.length,
        'aria-haspopup': 'dialog',
        title: '翻开食材图鉴：12 道菜都在里面',
      },
        h('span', { className: 'spg-allbtn-ico' }, Ico('book', { size: 12 })),
        h('span', null, '菜单'),
      );

      // 背景整图 → 暗角/光点 → 主厨 → 前景柜台（同图裁切，盖住主厨下半身）→ 木牌
      const sceneView = h('div', {
        className: 'spg-scene mood-' + moodCode + (fly ? ' spg-biting' : ''),
        style: sceneVars,
      },
        h('div', { className: 'spg-bg', style: { backgroundImage: 'url("' + CANTEEN_BG_URL + '")' }, 'aria-hidden': 'true' }),
        h('div', { className: 'spg-vignette', 'aria-hidden': 'true' }),
        h('div', { className: 'spg-ambient', 'aria-hidden': 'true' },
          h('i'), h('i'), h('i'), h('i'), h('i'),
          h('i', { className: 'stm' }), h('i', { className: 'stm' }), h('i', { className: 'stm' }),
        ),
        // 空店时厨师退场（否则帽尖会从空店卡上方露一截）；有货才站柜台
        // 厨师是奶蛙（4 款样式），不承载 mood-*：饿晕/吃撑是鲨猪的状态，不画在厨师脸上
        owned.length
          ? h('div', {
              className: 'spg-chef' + (fly ? ' bite' : ''),
              'data-chef-style': chefStyle,
              style: { width: chefW + 'px', height: chefH + 'px' },
            },
              h(CanteenChef, { style: chefStyle, bite: !!fly }),
            )
          : null,
        h('div', { className: 'spg-counterfg', style: { backgroundImage: 'url("' + CANTEEN_BG_URL + '")' }, 'aria-hidden': 'true' }),
        // 空店时这两块让位给空店卡（卡里已有「先翻翻菜单」入口），避免半截按钮从卡片后露出来
        owned.length ? menuBtnNode : null,
        owned.length ? mealSignNode : null,
        // 鲨猪状态提醒：明确写“鲨猪”，不是厨师自己的心情；可点的照旧直接选中对应食物
        moodSay
          ? h(sayClickable ? 'button' : 'div', {
              className: 'spg-chefsay' + (sayClickable ? ' act' : ''),
              type: sayClickable ? 'button' : undefined,
              onClick: sayClickable ? openMoodFood : undefined,
              'aria-label': sayClickable ? ('状态提醒：' + moodSay.text + '，' + moodSay.action) : ('状态提醒：' + moodSay.text),
              title: sayClickable ? '点一下，给鲨猪挑一份' : undefined,
            },
              h('span', { className: 'spg-chefsay-t' }, moodSay.text),
              sayClickable ? h('span', { className: 'spg-chefsay-a' }, moodSay.action) : null,
            )
          : null,
        owned.length
          ? h('div', { className: 'spg-signs' }, ...owned.map(([k, cnt]) => signBoard(k, stCat[k], cnt)))
          : null,
      );

      const detailNode = sel
        ? h('div', { className: 'spg-detailwrap spg-detailwrap-float' }, detail)
        : null;

      // 空店：不换掉场景，只在柜台前放一张奶油纸卡；主角仍是同一间店
      const emptyNode = (!owned.length && !sel && !showAll)
        ? h('div', { className: 'spg-empty', role: 'region', 'aria-label': '食堂空空的' },
            h('div', { className: 'spg-empty-emoji', 'aria-hidden': 'true' }, '🥣'),
            h('div', { className: 'spg-empty-t' }, '食堂空空的'),
            h('div', { className: 'spg-empty-d' }, '做一轮番茄钟就能换来第一份食材；也可以先翻翻菜单，看看以后能吃到什么。'),
            h('button', {
              className: 'spg-empty-btn',
              type: 'button',
              onClick: () => setWhich('pomodoro'),
            }, '去赚第一份 →'),
            h('button', {
              className: 'spg-empty-menu',
              type: 'button',
              onClick: () => setShowAll(true),
            }, '先翻翻菜单'),
          )
        : null;

      // 食材图鉴 / 今日菜单：12 道菜全部可翻看（含没见过的）。没解锁也能看，不再靠"挂满木牌"才见得到。
      const menuNode = showAll
        ? h('div', {
            className: 'spg-allwrap',
            role: 'dialog',
            'aria-label': '食材图鉴',
            'aria-modal': 'false',
            onClick: (e) => { if (e.target === e.currentTarget) setShowAll(false); },
          },
            h('div', { className: 'spg-menubook' },
              h('div', { className: 'spg-all-head' },
                h('span', { className: 'spg-all-kicker' }, '今日菜单'),
                h('span', { className: 'spg-all-cnt' }, '已解锁 ' + unlockedCount + ' / ' + allKeys.length),
                h('button', {
                  className: 'spg-all-x',
                  type: 'button',
                  onClick: () => setShowAll(false),
                  'aria-label': '合上菜单',
                }, '合上'),
              ),
              slots.length
                ? h(React.Fragment, null,
                    h('div', { className: 'spg-all-sub' },
                      h('span', null, '点一道看看'),
                      ...['common', 'rare', 'epic', 'legendary'].map((r) => h('span', { key: r, className: 'spg-legend-i' },
                        h('i', { className: 'spg-legend-dot ' + r, 'aria-hidden': 'true' }),
                        RAR[r].label,
                      )),
                      h('span', { className: 'spg-all-tip' }, '只摆解锁过的菜'),
                    ),
                    h('div', { className: 'spg-grid' }, ...slots),
                    h('div', { className: 'spg-all-foot' }, '吃过的、见过的都在这儿；没解锁的，等端上来再算'),
                  )
                : h('div', { className: 'spg-menu-empty' },
                    h('div', { className: 'spg-menu-empty-emoji', 'aria-hidden': 'true' }, '🍽️'),
                    h('div', { className: 'spg-menu-empty-t' }, '菜单还是空的'),
                    h('div', { className: 'spg-menu-empty-d' }, '还没解锁任何菜。去做一轮番茄钟，或等它端上第一道菜。'),
                    h('button', {
                      className: 'spg-empty-btn',
                      type: 'button',
                      onClick: () => { setShowAll(false); setSelected(null); setWhich('pomodoro'); },
                    }, '去做一轮番茄钟 ›'),
                  ),
            ),
          )
        : null;

      // ---------- 委托：/state.quests 投影（缺失/旧档时安全降级，绝不渲染 undefined/NaN） ----------
      const questsData = st.quests && typeof st.quests === 'object' ? st.quests : {};
      const questList = (Array.isArray(questsData.list) ? questsData.list : [])
        .filter((q) => q && typeof q === 'object' && q.id);
      const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
      const questClaimed = questList.filter((q) => !!q.claimed).length;
      const questAllClaimed = questList.length > 0 && questClaimed === questList.length;
      const questBadge = num(questsData.claimable, questList.filter((q) => q.done && !q.claimed).length);
      const questIsDone = (q) => !!q.done || !!(talkDone && talkDone[q.id]);
      // 奖励用 /state.quests.list[i].reward 的真实字段，不再按 dim 猜图标。
      // 普通纸条：'common'|'rare'|'epic'|'legendary'|'ticket'；grow：{ kind:'knowledge' }。
      const RARITY_UI = {
        common: { label: '普通', color: '#9b8c7c' },
        rare: { label: '稀有', color: '#5ba3e0' },
        epic: { label: '史诗', color: '#a678d8' },
        legendary: { label: '传说', color: '#e3ae36' },
      };
      const rewardNode = (reward) => {
        const obj = reward && typeof reward === 'object' && !Array.isArray(reward) ? reward : null;
        const raw = obj ? (obj.kind || obj.rarity || '') : String(reward || '');
        let rarity = '';
        if (obj) {
          if (RARITY_UI[obj.rarity]) rarity = obj.rarity;
          else if (RARITY_UI[obj.kind]) rarity = obj.kind;
          else if (obj.kind === 'item') rarity = 'common';
        } else if (RARITY_UI[raw]) {
          rarity = raw;
        }
        const key = obj && typeof obj.key === 'string' ? obj.key : '';
        if (rarity) {
          const ui = RARITY_UI[rarity];
          const item = key ? stCat[key] : null;
          return h('span', { className: 'spg-reward', title: '奖励：' + ui.label + '食材' },
            key
              ? foodImg(key, 15, (item && item.emoji) || '🍽')
              : h('i', { className: 'spg-reward-swatch ' + rarity, 'aria-hidden': 'true' }),
            h('b', { className: 'spg-reward-rar ' + rarity }, ui.label),
            key ? null : h('span', { className: 'spg-reward-txt' }, '食材'),
          );
        }
        if (raw === 'ticket') {
          return h('span', { className: 'spg-reward', title: '奖励：饭票' },
            Ico('ticket', { size: 12, color: '#b5651d' }),
            h('b', { className: 'spg-reward-rar ticket' }, '饭票'));
        }
        if (raw === 'knowledge') {
          return h('span', { className: 'spg-reward', title: '奖励：记进日记' },
            Ico('book', { size: 12, color: '#5b6fa8' }),
            h('b', { className: 'spg-reward-rar knowledge' }, '记进日记'));
        }
        if (raw === 'flower') {
          return h('span', { className: 'spg-reward', title: '奖励：小花' },
            Ico('gift', { size: 12, color: '#c26a8a' }),
            h('b', { className: 'spg-reward-rar flower' }, '小花'));
        }
        return h('span', { className: 'spg-reward', title: '奖励' },
          Ico('gift', { size: 12, color: '#8a6a3c' }),
          h('b', { className: 'spg-reward-rar' }, '奖励'));
      };

      const resetTalk = () => {
        if (thinkTimer.current) { window.clearTimeout(thinkTimer.current); thinkTimer.current = 0; }
        setQuestOpen('');
        setTalk(null);
        setTalkInput('');
      };

      const tabBtn = (key, label, badge) => h('button', {
        key,
        type: 'button',
        role: 'tab',
        className: 'spg-tab' + (canteenTab === key ? ' on' : ''),
        'aria-selected': canteenTab === key,
        onClick: () => {
          if (canteenTab === key) return;
          if (key === 'scene') resetTalk();   // 切回食堂：收掉对话纸，避免下次打开残留
          setCanteenTab(key);
        },
      },
        h('span', { className: 'spg-tab-t' }, label),
        badge ? h('span', { className: 'spg-tab-badge' }, String(badge)) : null,
      );

      // 页签条紧贴标题栏下方：食堂页签里绝对定位挂上去，不改像素场景的任何坐标。
      // 三枚木牌（食堂 / 委托 / 日记）在 320 宽里等宽、不收缩（30-css.js 里 flex:1 均分）。
      const canteenTabs = h('div', { className: 'spg-tabs', role: 'tablist', 'aria-label': '食堂页签' },
        tabBtn('scene', '食堂'),
        tabBtn('quests', '委托', questBadge > 0 ? questBadge : ''),
        tabBtn('diary', '日记'),   // 不加红点/角标：日记不提醒，用户自己翻到才看（DIARY-DESIGN §8）
      );

      const questProg = (q) => {
        const need = Math.max(1, Math.floor(num(q.need, 1)));
        const prog = Math.max(0, Math.min(need, Math.floor(num(q.prog, 0))));
        // need === 1 时勾选框已经说明一切，不再显示 0/1；多步委托用数字，比一排点好读。
        if (need <= 1) return null;
        return h('span', { className: 'spg-prog-num', 'aria-label': '进度 ' + prog + '/' + need }, prog + '/' + need);
      };

      const claimQuest = async (q) => {
        const res = await act('/quests/claim', { id: q.id });
        if (res && res.ok === false) {
          setToast(res.reason === 'quest-claimed' ? '这张已经领过了'
            : res.reason === 'quest-not-done' ? '还没做完呢'
              : res.reason === 'readonly' ? '存档只读，先领不了' : '没领成，再试一次');
        } else {
          const got = res && res.got;
          const label = got && got.type === 'ticket' ? '饭票 +1'
            : got && got.item && got.item.name ? got.item.name : '奖励';
          setToast('领到了：' + label);
        }
        window.setTimeout(() => setToast(''), 3200);
      };

      const openTalk = (q) => {
        if (!q || q.claimed || questIsDone(q) || questOpen === q.id) return;
        if (thinkTimer.current) { window.clearTimeout(thinkTimer.current); thinkTimer.current = 0; }
        setQuestOpen(q.id);
        setTalk({ id: q.id, turns: [], thinking: false, closeReason: '', error: '', started: false });
        setTalkInput('');
      };

      /** 纸条的 where 按钮：canteen 切食堂页签，focus 打开番茄钟；text 型不走这里。 */
      const goWhere = (where) => {
        if (where === 'canteen') {
          resetTalk();
          setCanteenTab('scene');
          setWhich('canteen');
        } else if (where === 'focus') {
          resetTalk();
          setWhich('pomodoro');
        }
      };

      const chatErr = (res) => {
        if (!res) return '没连上，再试一次';
        const r = res.reason;
        return r === 'text-empty' ? '先写两句再发'
          : r === 'text-too-long' ? '太长了，精简一点'
            : r === 'readonly' ? '存档只读，先发不出去'
              : r === 'no-convo' ? '这场对话已经结束了'
                : r === 'convo-closed' ? '已经收场了' : '没发出去，再试一次';
      };

      const sendTalk = async (q) => {
        const cur = talk && talk.id === q.id ? talk : null;
        const txt = String(talkInput || '').trim();
        if (!txt || (cur && cur.thinking)) return;
        const first = !cur || !cur.started;
        // 门槛只拦「空」，不拦「短」：题库里大量「起个名字 / 形容一下 / 说一个词」的题，
        // 「蓝天炒白云」5 个字就是最好的答案形态；这道题奖励只有 knowledge（不发食材），
        // 没人有动机灌水。短答由 dumb（装不懂）和 probe（追问）接，连续两轮 <8 字会自己收场，
        // 规则层早就有这条——前端不再用"至少 10 个字"把最好的答案挡在门外。
        setTalkInput('');
        setTalk(Object.assign({ id: q.id, turns: [], started: false, closeReason: '', thinking: false }, cur || {}, {
          started: true,
          thinking: true,
          error: '',
          turns: ((cur && cur.turns) || []).concat([{ who: 'user', text: txt }]),
        }));
        if (thinkTimer.current) window.clearTimeout(thinkTimer.current);
        // 设计稿写的是 2 秒；后端现在要等模型（约 0.6~1.2 秒），这里仍等 700ms：思考态看得见，又不白等两秒。
        // 这里等 700ms（300~800ms 区间）：思考态看得见，又不让界面闪。
        thinkTimer.current = window.setTimeout(async () => {
          thinkTimer.current = 0;
          const res = await act(first ? '/quests/teach' : '/quests/chat', first ? { id: q.id, text: txt } : { text: txt });
          if (!res || res.ok === false) {
            // 第一段失败（没连上/只读）时把 started 退回 false：下次重试仍走 /quests/teach，
            // 而不是对一个根本没建起来的 convo 发 /quests/chat。
            setTalk((t) => (t && t.id === q.id
              ? Object.assign({}, t, { thinking: false, error: chatErr(res), started: first ? false : t.started })
              : t));
            return;
          }
          const line = String(res.line || '').trim();
          setTalk((t) => {
            if (!t || t.id !== q.id) return t;
            return Object.assign({}, t, {
              thinking: false,
              turns: line ? t.turns.concat([{ who: 'pig', text: line }]) : t.turns,
              closeReason: res.close ? String(res.closeReason || 'wrap') : '',
            });
          });
        }, 700);
      };

      const stopTalk = async () => {
        const cur = talk;
        if (!cur || cur.thinking) return;
        if (!cur.started) {
          // 还没开口（没建 convo）就点「不聊了」：直接收起，不能白送一个已完成。
          resetTalk();
          return;
        }
        setTalk(Object.assign({}, cur, { thinking: true, error: '' }));
        const res = await act('/quests/chat', { close: true });
        if (!res || res.ok === false) {
          setTalk((t) => (t ? Object.assign({}, t, { thinking: false, closeReason: 'user-stop' }) : t));
          return;
        }
        const line = String(res.line || '').trim();
        setTalk((t) => (t ? Object.assign({}, t, {
          thinking: false,
          turns: line ? t.turns.concat([{ who: 'pig', text: line }]) : t.turns,
          closeReason: String(res.closeReason || 'user-stop'),
        }) : t));
      };

      const wakeTalk = async () => {
        const cur = talk;
        if (!cur || cur.thinking) return;
        setTalk(Object.assign({}, cur, { thinking: true, error: '' }));
        const res = await act('/quests/chat', { text: '' });
        if (res && res.ok && res.line) {
          setTalk((t) => (t ? Object.assign({}, t, {
            thinking: false,
            turns: t.turns.concat([{ who: 'pig', text: String(res.line) }]),
            closeReason: res.close ? String(res.closeReason || 'wrap') : 'wrap',
          }) : t));
          return;
        }
        // 当前后端把空文本判 text-empty（没有单独的唤醒动作）。戳一下至少要有反应：
        // 本地翻个身收场，让「收下」可点，而不是按钮点下去毫无变化。
        setTalk((t) => (t ? Object.assign({}, t, {
          thinking: false,
          closeReason: 'wrap',
          turns: t.turns.concat([{ who: 'pig', text: '…（它翻了个身，哼哼两声）' }]),
        }) : t));
      };

      const acceptTalk = (q) => {
        // 只有真的开口讲过才算完成；没 started 的收下不写本地 done，避免白送。
        if (talk && talk.started) setTalkDone((prev) => Object.assign({}, prev, { [q.id]: true }));
        setQuestOpen('');
        setTalk(null);
        setTalkInput('');
        if (thinkTimer.current) { window.clearTimeout(thinkTimer.current); thinkTimer.current = 0; }
      };

      const questNote = (q) => {
        const done = questIsDone(q);
        const claimed = !!q.claimed;
        const grow = q.dim === 'grow';
        // 以后 mind / trust 也会用 needs:'text' 区分输入型；两种判定都认，别只认 dim。
        const textKind = q.needs === 'text' || grow;
        const openable = textKind && !done && !claimed;
        const where = ['canteen', 'focus', 'desktop', 'none'].includes(String(q.where || 'none'))
          ? String(q.where || 'none') : 'none';
        const how = String(q.how || '').trim();
        // how 是可选补充：只有标题看不出来的判定条件才写。空串就整个省掉第二行，
        // 卡片按内容高度收成单行；where 只决定按钮，不再往文案里拼「在桌面上」。
        const action = claimed
          ? h('span', { className: 'spg-note-claimed' }, '已收下')
          : done
            ? h('button', {
                className: 'spg-note-claim',
                type: 'button',
                onClick: (e) => { e.stopPropagation(); void claimQuest(q); },
              }, '领取')
            : textKind
              ? h('span', { className: 'spg-note-talkgo' }, '讲讲看 ›')
              : (where === 'canteen' || where === 'focus')
                ? h('button', {
                    className: 'spg-note-where ' + where,
                    type: 'button',
                    onClick: (e) => { e.stopPropagation(); goWhere(where); },
                  }, where === 'canteen' ? '去食堂 ›' : '去专注 ›')
                : null;
        const cls = 'spg-qnote' + (grow ? ' grow' : '') + (done && !claimed ? ' done' : '') + (claimed ? ' claimed' : '');
        return h('div', {
          key: q.id,
          className: cls,
          role: openable ? 'button' : undefined,
          tabIndex: openable ? 0 : undefined,
          title: openable ? '点开，讲讲看' : undefined,
          onClick: openable ? () => openTalk(q) : undefined,
          onKeyDown: openable ? (e) => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openTalk(q); }
          } : undefined,
        },
          h('span', { className: 'spg-note-box' + (done ? ' done' : '') }, done ? '✓' : null),
          h('div', { className: 'spg-note-main' },
            h('div', { className: 'spg-note-top' },
              h('span', { className: 'spg-note-q' }, String(q.text || '今天的一件小事')),
              questProg(q),
              rewardNode(q.reward),
              // 没有 how 时按钮并进标题行，卡片仍是单行；进度/奖励的水平位置不变。
              how ? null : action,
            ),
            how
              ? h('div', { className: 'spg-note-howrow' },
                  h('span', { className: 'spg-note-how', title: how }, how),
                  action,
                )
              : null,
          ),
          grow && !claimed ? h('span', { className: 'spg-note-flag' }, '要动脑 · 3 分钟') : null,
          claimed ? h('span', { className: 'spg-stamp', 'aria-hidden': 'true' }, '已收下') : null,
        );
      };

      const questStrip = (q) => {
        const done = questIsDone(q);
        const claimed = !!q.claimed;
        return h('div', {
          key: q.id,
          className: 'spg-strip' + (done ? ' done' : '') + (claimed ? ' claimed' : ''),
        },
          h('span', { className: 'spg-note-box' + (done ? ' done' : '') }, done ? '✓' : null),
          h('span', { className: 'spg-strip-t' }, String(q.text || '')),
          claimed ? h('span', { className: 'spg-strip-tag' }, '已收下')
            : done ? h('span', { className: 'spg-strip-tag' }, '待领取') : null,
          done && !claimed
            ? h('button', {
                className: 'spg-strip-claim',
                type: 'button',
                onClick: (e) => { e.stopPropagation(); void claimQuest(q); },
              }, '领取')
            : null,
        );
      };

      const talkSheet = (q) => {
        const t = talk && talk.id === q.id
          ? talk
          : { id: q.id, turns: [], thinking: false, closeReason: '', error: '', started: false };
        const turns = (Array.isArray(t.turns) ? t.turns : []).slice(-6);
        const closed = !!t.closeReason;
        const sleepy = t.closeReason === 'sleepy';
        // 1~4 个字的软提示：只提示，不拦发送；开聊后（started）不再管长短。
        const typed = String(talkInput || '').trim();
        const shortHint = !t.started && typed.length > 0 && typed.length < 5;
        return h('div', { className: 'spg-sheet', key: 'sheet-' + q.id },
          h('div', { className: 'spg-sheet-head' },
            h('span', { className: 'spg-sheet-kicker' }, '鲨猪想听你讲'),
            h('span', { className: 'spg-sheet-dot', 'aria-hidden': 'true' }, '●'),
          ),
          h('div', { className: 'spg-sheet-q' }, String(q.text || '讲给我听')),
          h('div', { className: 'spg-sheet-turns' },
            turns.map((turn, i) => h('div', {
              key: i,
              className: 'spg-turn ' + (turn && turn.who === 'user' ? 'spg-turn-me' : 'spg-turn-pig'),
            },
              h('span', { className: 'spg-who' }, turn && turn.who === 'user' ? '你' : '鲨猪'),
              h('span', { className: 'spg-turn-txt' }, String((turn && turn.text) || '')),
            )),
            t.thinking
              ? h('div', { className: 'spg-turn spg-turn-pig spg-thinking' },
                  h('span', { className: 'spg-who' }, '鲨猪'),
                  h('span', { className: 'spg-turn-txt' }, '…'))
              : null,
            sleepy ? h('div', { className: 'spg-sleepy' }, 'Zzz') : null,
          ),
          t.error ? h('div', { className: 'spg-sheet-err' }, t.error) : null,
          closed
            ? h('div', { className: 'spg-sheet-end' },
                h('span', { className: 'spg-seal', 'aria-label': '已收下' }, '已收下'),
                sleepy
                  ? h('button', { className: 'spg-wake', type: 'button', onClick: () => void wakeTalk() }, '戳醒它')
                  : null,
                h('button', { className: 'spg-accept', type: 'button', onClick: () => acceptTalk(q) }, '收下'),
              )
            : h(React.Fragment, null,
              h('div', { className: 'spg-say' },
                h('input', {
                  className: 'spg-inp',
                  value: talkInput,
                  placeholder: t.started ? '说点什么…' : '讲讲看',
                  maxLength: 200,
                  // DSH 有全局快捷键：输入框必须自己吃掉事件，别让打字变成开关面板
                  onPointerDown: (e) => e.stopPropagation(),
                  onMouseDown: (e) => e.stopPropagation(),
                  onClick: (e) => e.stopPropagation(),
                  onKeyDown: (e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter') { e.preventDefault(); void sendTalk(q); }
                  },
                  onChange: (e) => setTalkInput(e.target.value),
                }),
                h('button', {
                  className: 'spg-send',
                  type: 'button',
                  disabled: !String(talkInput || '').trim() || !!t.thinking,
                  onClick: (e) => { e.stopPropagation(); void sendTalk(q); },
                }, '↑'),
                h('button', {
                  className: 'spg-closelink',
                  type: 'button',
                  onClick: (e) => { e.stopPropagation(); void stopTalk(); },
                }, '不聊了'),
              ),
              shortHint
                ? h('div', { className: 'spg-sheet-hint' }, '就几个字也行，它自己会问')
                : null,
            ),
        );
      };

      const questBoard = () => {
        // footer 固定、不随纸条滚走。done && !claimed 时显示它的 doneLine，
        // 领完（claimed）立即回到常规文案；这符合「或直到下次操作」的口径。
        const doneHit = questList.filter((q) => q && q.done && !q.claimed && q.doneLine).slice(-1)[0] || null;
        const footText = doneHit ? String(doneHit.doneLine) : (questList.length ? '三张全领完，多给一张饭票' : '等它写完就贴上来');
        const boardHead = (label, cnt, pct) => h('div', { className: 'spg-board-head' },
          h('span', { className: 'spg-board-pin', 'aria-hidden': 'true' }),
          h('span', { className: 'spg-board-lbl' }, label),
          h('span', { className: 'spg-board-cnt' }, cnt),
          typeof pct === 'number'
            ? h('span', { className: 'spg-board-bar', 'aria-hidden': 'true' },
                h('i', { style: { width: Math.max(0, Math.min(100, pct)) + '%' } }))
            : null,
        );
        const boardFoot = (text) => h('div', { className: 'spg-board-foot', 'aria-live': 'polite' },
          h('span', { className: 'spg-board-foot-star', 'aria-hidden': 'true' }, '✦'),
          h('span', null, text),
        );
        if (!questList.length) {
          return h('div', { className: 'spg-board spg-board-blank', role: 'region', 'aria-label': '委托布告栏' },
            boardHead('今日委托', '0 张', 0),
            h('div', { className: 'spg-board-scroll spg-board-scroll-empty' },
              h('div', { className: 'spg-board-empty' },
                h('div', { className: 'spg-board-emoji' }, '📌'),
                h('div', { className: 'spg-board-t' }, '布告栏还空着'),
                h('div', { className: 'spg-board-d' }, '过一会儿再来看看，猪还在写。'),
                h('button', {
                  className: 'spg-board-go', type: 'button',
                  onClick: () => { resetTalk(); setCanteenTab('scene'); },
                }, '回食堂看看 ›'))),
            boardFoot(footText));
        }
        if (questAllClaimed || (questsData.allDone && !questList.some((q) => !q.claimed))) {
          return h('div', { className: 'spg-board spg-board-blank', role: 'region', 'aria-label': '委托布告栏' },
            boardHead('今日委托', questClaimed + '/' + questList.length + ' 已盖章', 100),
            h('div', { className: 'spg-board-scroll spg-board-scroll-empty' },
              h('div', { className: 'spg-board-empty spg-board-empty-done' },
                h('div', { className: 'spg-board-emoji' }, '🐷'),
                h('div', { className: 'spg-board-t' }, '今日的三件事都做完了'),
                h('div', { className: 'spg-board-d' }, '去喝口水吧，剩下的时间随你。'),
                h('button', {
                  className: 'spg-board-go', type: 'button',
                  onClick: () => { resetTalk(); setCanteenTab('scene'); },
                }, '回食堂看看 ›'))),
            boardFoot(footText));
        }
        const expandedQuest = questOpen ? questList.filter((q) => q.id === questOpen)[0] : null;
        const expanded = !!(expandedQuest && talk && talk.id === questOpen);
        const nodes = expanded
          ? questList.filter((q) => q.id !== questOpen).map(questStrip).concat([talkSheet(expandedQuest)])
          : questList.map(questNote);
        const pct = questList.length ? Math.round((questList.filter((q) => questIsDone(q)).length / questList.length) * 100) : 0;
        return h('div', { className: 'spg-board' + (expanded ? ' spg-board-open' : ''), role: 'region', 'aria-label': '委托布告栏' },
          boardHead('今日委托', questClaimed + '/' + questList.length + ' 已盖章', pct),
          h('div', { className: 'spg-board-scroll' }, ...nodes),
          boardFoot(footText),
        );
      };

      const headNode = head('🐷', '猪猪食堂', '图鉴 ' + unlockedCount + '/' + allKeys.length, moodBadgeNode);
      // 三页共用同一条 V4 木梁：标题 / 两条状态 / 三枚页签；尺寸完全一致，只换下方内容。
      const gaugesNode = h('div', { className: 'spg-gauges' },
        statRow('饱食', sat, 'bowl'),
        statRow('水分', thi, 'drop'),
      );
      const questHeadNode = head('🐷', '猪猪食堂', questList.length ? ('委托 ' + questClaimed + '/' + questList.length) : '委托', moodBadgeNode);
      const diaryHeadNode = head('🐷', '猪猪食堂', '日记', moodBadgeNode);

      // 日记页签（第三枚木牌）：场景、转盘、食材、委托纸条全部不渲染；同一条木梁 + 顶部页签 + 一页手账。
      // 页面本身在 82-diary.js；这里只做「切到哪个页签」的分支，不掺任何委托逻辑。
      if (canteenTab === 'diary') {
        return h(React.Fragment, null, root([
          offlineBar,
          h('div', { className: 'spg-top' }, diaryHeadNode, gaugesNode, canteenTabs),
          h(DiaryPage, { key: 'diary', st: st }),
        ], 340), flyNode);
      }

      // 委托页签：场景、转盘、食材详情全部不渲染；同一条木梁 + 顶部页签 + 布告栏。
      if (canteenTab === 'quests') {
        return h(React.Fragment, null, root([
          offlineBar,
          h('div', { className: 'spg-top' }, questHeadNode, gaugesNode, canteenTabs),
          questBoard(),
        ], 340), flyNode);
      }

      return h(React.Fragment, null, root([
              (() => {
                if (!st.achievedAll) return null;
                let seen = 0;
                try { seen = Number(window.localStorage.getItem('sharkpig-games:achieved-seen') || 0) || 0; } catch { /* ignore */ }
                if (seen >= st.achievedAll) return null;
                return h('div', { className: 'spg-achieve' },
                  h('div', { className: 'spg-achieve-t' }, '🎉 图鉴集齐 12/12'),
                  h('div', { className: 'spg-achieve-d' }, '所有食材都见过啦，它现在是只见过世面的猪。'),
                  h('button', {
                    className: 'spg-achieve-ok',
                    onClick: () => {
                      try { window.localStorage.setItem('sharkpig-games:achieved-seen', String(st.achievedAll)); } catch { /* ignore */ }
                      setTick((v) => v + 1);
                    },
                  }, '知道了'),
                );
              })(),
              (() => {
                const ms = Array.isArray(st.milestones) ? st.milestones : [];
                if (!ms.length) return null;
                const top = ms[ms.length - 1];
                let seenM = 0;
                try { seenM = Number(window.localStorage.getItem('sharkpig-games:milestone-seen') || 0) || 0; } catch { /* ignore */ }
                if (seenM >= top) return null;
                return h('div', { className: 'spg-milestone' },
                  h('span', null, '🏅 累计完成 ' + top + ' 轮'),
                  h('button', {
                    className: 'spg-milestone-ok',
                    onClick: () => {
                      try { window.localStorage.setItem('sharkpig-games:milestone-seen', String(top)); } catch { /* ignore */ }
                      setTick((v) => v + 1);
                    },
                  }, '收下'),
                );
              })(),
        offlineBar,
        showGuide && window.innerHeight >= 680
          ? h('div', { className: 'spg-guide' },
              h('div', { className: 'spg-guide-t' }, '第一次用？'),
              h('div', null, '🍅 做番茄钟赚食材 · 🐷 饭点转盘 · 📖 菜单翻 12 道菜'),
              h(
                'button',
                {
                  className: 'spg-guide-ok',
                  onClick: () => {
                    try { window.localStorage.setItem('sharkpig-games:seen-guide', '1'); } catch { /* ignore */ }
                    setShowGuide(false);
                  },
                },
                '知道啦',
              ),
            )
          : null,
        h('div', { className: 'spg-top' },
          headNode,
          gaugesNode,
          canteenTabs,
        ),
        (() => {
          const items = (c.meal && c.meal.wheel) || [];
          const canSpin = canSpinNow;
          const seg = 360 / Math.max(1, items.length);
          const ICON_COLORS = ['#fdf1df', '#fbe3c4', '#fdf1df', '#fbe3c4', '#fdf1df', '#fbe3c4', '#fdf1df', '#fbe3c4'];
          const disc = h('div', {
            className: 'spg-wheeldisc' + (wheelSpin ? ' spinning' : ''),
            style: { transform: 'rotate(' + wheelRot + 'deg)' },
          },
            h('div', { style: { width: '100%', height: '100%' }, dangerouslySetInnerHTML: { __html: wheelFaceSvg(items.length) } }),
            ...items.map((k, i) =>
              h('div', { key: k, className: 'spg-segwrap', style: { transform: 'rotate(' + (i * seg + seg / 2) + 'deg)' } },
                h('div', { className: 'spg-segpos', style: { transform: 'translate(-50%,-50%) translateY(-' + WHEEL_R_ICON + 'px) rotate(' + (-(wheelRot + i * seg + seg / 2)) + 'deg)' } }, foodImg(k, 30, (stCat[k] || {}).emoji)),
              ),
            ),
          );

          if (!wheelOpen) return null;   // 领饭入口在底部按钮栏，不画在桌上

          // 面板矮时整体缩小木牌，避免上下被裁（V4：顶栏 92 + 操作栏 50 + 底部标签约 30）
          const availH = Math.max(120, sceneH - 92 - 50 - 30);
          const boardScale = Math.min(1, availH / 246);
          const prizeKey = (window.__lastMeal && window.__lastMeal.got ? window.__lastMeal.got.key : '');
          const winNow = wheelMsg.indexOf('领到') === 0 && !!prizeKey;
          const wheelHeadText = wheelSpin ? '转盘正在转…'
            : winNow ? '抽到啦'
              : (canSpin ? '今日吃点什么？' : nextMealText());
          const wheelHeadSub = wheelSpin ? '转到哪道，就带走哪道'
            : winNow ? '已经放进背包，慢慢吃'
              : (canSpin ? '点中间开转 · 12 道拿手菜' : '饭票发下来就能转');
          return h('div', { className: 'spg-wheelwrap' },
            h('div', { className: 'spg-wheelboard', style: boardScale < 0.999 ? { transform: 'scale(' + boardScale.toFixed(3) + ')', transformOrigin: 'center center' } : null },
              winNow ? null : h('div', { className: 'spg-wheelhead' },
                h('div', { className: 'spg-wheelhead-t' }, wheelHeadText),
                h('div', { className: 'spg-wheelhead-s' }, wheelHeadSub),
              ),
              (!winNow) ? h('div', { className: 'spg-wheelring' + (wheelSpin ? ' busy' : ''), style: { width: WHEEL_BOX + 'px', height: WHEEL_BOX + 'px' } },
                disc,
                h('div', { className: 'spg-pointer' }),
                h('button', {
                  className: 'spg-hub' + (wheelSpin ? ' busy' : ''),
                  onClick: spinWheel,
                  disabled: wheelSpin || !canSpin,
                }, wheelSpin ? '…' : canSpin ? '转' : '×'),
              ) : null,
              // 中奖卡片：只留下这一张卡（转盘隐藏），卡片在木板内、只有一个「收下」
              winNow
                ? (() => {
                    const pk = prizeKey;
                    const it = (st && st.catalog && st.catalog[pk]) || {};
                    const col = { common: '普通', rare: '稀有', epic: '史诗', legendary: '传说' }[it.rarity] || '普通';
                    return h('div', { className: 'spg-prize' },
                      h('div', { className: 'spg-prize-kicker' }, '抽到啦'),
                      h('div', { className: 'spg-prize-pic' }, foodImg(pk, 82, it.emoji)),
                      h('div', { className: 'spg-prize-name' }, it.name),
                      h('div', { className: 'spg-prize-meta ' + (it.rarity || 'common') },
                        col + ' · ' + (it.kind === 'snack' ? '饱食' : '水分') + ' +' + (it.value || 0)),
                      h('div', { className: 'spg-prize-desc' }, it.desc || CANTEEN_FLAVOR[pk] || '已经放进背包，慢慢吃。'),
                      h('button', {
                        className: 'spg-prize-btn',
                        type: 'button',
                        onClick: () => { window.__lastMeal = null; setWheelMsg(''); },   // 只关弹窗，转盘留着
                      }, '收下'),
                    );
                  })()
                : null,
            ),
            // 底部标签条：提示文字 + 收起（挂在木牌下方）
              winNow
                ? null
                : h('div', { className: 'spg-wheelfoot' },
                    wheelMsg
                      ? h('div', { className: 'spg-wheelmsg' }, wheelMsg)
                      : h('div', { className: 'spg-wheelmsg dim' },
                          h('span', { className: 'spg-wheelmsg-l1' },
                            unlimitedWheel ? '不限次数（调试）' : '饭票 ×' + mealTokens),
                          h('span', { className: 'spg-wheelmsg-l2' },
                            canSpin ? '点中间转一次' : nextMealText())),
                    h('button', {
                      className: 'spg-wheelclose',
                      onClick: () => { setWheelOpen(false); setWheelMsg(''); },
                    }, '收起'),
                  ),
          );
        })(),
        sceneView,
        emptyNode,
        detailNode,
        menuNode,
        h('div', { className: 'spg-actions' },
          actionBtn('bowl',
            !sel ? (canSpinNow
              ? ('饭点转盘' + (unlimitedWheel ? '' : ' ×' + mealTokens))
              : nextMealText())
              : (moodNow && moodNow.code === 'faint' ? '喂它醒过来'
                : (sel.rarity === 'legendary' && !confirmLegend ? '喂给它（传说）' : '喂给它')),
            async () => {
              if (!sel) { if (!canSpinNow) return; setWheelMsg(''); setWheelOpen(true); return; }   // 未选中时这个按钮是转盘入口
              if (!sel) return;
              // 传说只有一份时先确认，避免点错把收藏喂掉
              if (sel.rarity === 'legendary' && (st.inventory[selected] || 0) <= 1 && !confirmLegend) {
                setConfirmLegend(true);
                window.setTimeout(() => setConfirmLegend(false), 4000);
                setToast('这是传说食材，只有一份，确定喂掉？再点一次确认');
                window.setTimeout(() => setToast(''), 4000);
                return;
              }
              setConfirmLegend(false);
              const it = sel;
              // 用户决定（2026-11-28）：取消「95 以上不许吃喝」的限制。
              // 吃到 100 也能继续点；数值由服务端夹在 100，前端不再拦。
              setNotice('');
              // 先起叠层再发请求（SPEC-A3：点下去立刻有反馈）。快速投喂已删除：
              // 任何相位下喂食都会播动画，所以叠层无条件起。
              startFly(selected);
              const tFeed = performance.now();
              const res = await act('/feed', { key: selected, mode: 'direct' });
              dbgEvent('feed.result', {
                key: selected,
                ok: !!(res && res.ok !== false),
                reason: (res && res.reason) || null,
                applied: (res && res.applied) || null,
                ms: Math.round(performance.now() - tFeed),
              });
              if (res && res.ok === false) {
                setFly(null);
                setNotice(
                  res.reason === 'too-full' ? '它已经吃不下了，等会儿再喂'
                    : res.reason === 'busy-eating' ? '它还在嚼上一口，等一下'
                      : res.reason === 'out-of-stock' ? '这份已经吃完了'
                        : '现在喂不了，等它闲下来',
                );
                return;
              }
              // 成功才关详情回列表（SPEC-A3：用户点了「喂给它」界面立刻响应）；失败保持详情并显示原因
              setSelected(null);
              const ap = (res && res.applied) || {};
              setToast(
                '饱食 +' + (ap.food || 0) + (ap.drink ? ' · 水分 +' + ap.drink : '') +
                (ap.overflow > 0 ? '（溢出 ' + ap.overflow + '）' : ''),
              );
              window.setTimeout(() => setToast(''), 3200);
            },
            { primary: true, disabled: sel ? selOwned <= 0 : !canSpinNow }),   // 未选中时是转盘入口，没票就禁用
          sel ? actionBtn('pin', placing ? '点桌面放下 →' : '放桌上', () => {
            if (!sel) return;
            const it = sel;
              // 同上：放桌上也不再按 95 拦（用户决定 2026-11-28）
            setNotice('');
            // 唯一一份传说：放桌上也是喂掉，必须再确认一次
            if (it.rarity === 'legendary' && (stInv[selected] || 0) <= 1 && !confirmLegend) {
              setConfirmLegend(true);
              window.setTimeout(() => setConfirmLegend(false), 4000);
              setNotice('这是唯一一份传说，真要放桌上喂掉？再点一次确认');
              return;
            }
            // 同一拍就关面板并进入投放态：用户点了就得立刻看到界面响应（SPEC-A3）
            setWhich(null);
            setPlacing(true);
          }, { disabled: !sel || selOwned <= 0 }) : null,
        ),
        notice ? h('div', { className: 'spg-note' }, notice) : null,
          placing ? h('div', { className: 'spg-note' }, '现在点桌面任意位置放下食物（按 Esc 取消）') : null,
      ], 340), flyNode);
    }


    /* ───────────────────────── Travel V2 小部件（路线/事件/照片/经由） ───────────────────────── */
    // 这些函数只读快照，不写状态；TravelPage 负责 act()。

    const V2_EVENT_META = {
      depart: { mark: '●', label: '出发' },
      leg: { mark: '·', label: '在路上' },
      shortcut: { mark: '↗', label: '近道' },
      encounter: { mark: '✦', label: '遇见' },
      rest: { mark: '○', label: '休息' },
      camp: { mark: '△', label: '野宿' },
      photo: { mark: '▣', label: '照片' },
      arrive: { mark: '◎', label: '到达' },
    };

    const V2_RARITY = {
      normal: { label: '普通', cls: 'normal' },
      tools: { label: '道具', cls: 'tools' },
      unique: { label: '唯一', cls: 'unique' },
    };
    const V2_RARITY_BY_VAL = { 1: 'normal', 2: 'tools', 3: 'unique' };

    function v2City(cities, id) {
      return (Array.isArray(cities) ? cities : []).find((c) => c && c.id === id) || null;
    }

    function TravelRouteStrip(props) {
      const route = props && props.route;
      const names = route && Array.isArray(route.names) ? route.names : [];
      const compact = !!(props && props.compact);
      if (!names.length) {
        return h('div', { className: 'spg-v2-route empty' }, h('span', null, '路线正在铺开'));
      }
      return h('div', { className: 'spg-v2-route' + (compact ? ' compact' : '') },
        names.map((name, i) => h(React.Fragment, { key: i },
          i ? h('i', { className: 'spg-v2-route-arrow' }, '›') : null,
          h('span', { className: 'spg-v2-route-node' + (i === 0 ? ' home' : '') + (i === names.length - 1 ? ' dest' : '') }, name),
        )),
        route && route.distance ? h('em', { className: 'spg-v2-route-distance' }, route.distance + ' 里') : null,
      );
    }

    function TravelEventLog(props) {
      const events = (props && Array.isArray(props.events)) ? props.events : [];
      if (!events.length) {
        return h('div', { className: 'spg-v2-empty' }, '这一趟还没留下脚印。');
      }
      return h('div', { className: 'spg-v2-timeline' }, events.map((ev, i) => {
        const meta = V2_EVENT_META[ev.code] || { mark: '·', label: ev.code || '路上' };
        const rare = ev.code === 'photo' && ev.val ? (V2_RARITY[V2_RARITY_BY_VAL[ev.val]] || V2_RARITY.normal) : null;
        return h('div', { key: (ev.t || 0) + '-' + i, className: 'spg-v2-ev ' + (ev.code || '') },
          h('span', { className: 'spg-v2-ev-mark' }, meta.mark),
          h('div', { className: 'spg-v2-ev-body' },
            h('div', { className: 'spg-v2-ev-head' },
              h('b', null, ev.label || meta.label),
              h('small', null, '+' + Math.max(0, Math.round(Number(ev.t) || 0)) + ' 分'),
            ),
            ev.detail ? h('p', null, ev.detail) : null,
            rare ? h('span', { className: 'spg-v2-rarity ' + rare.cls }, rare.label + '照片') : null,
          ),
        );
      }));
    }

    function TravelPhotoCard(props) {
      const { photo, city, onClick } = props || {};
      if (!photo) return null;
      const rare = V2_RARITY[photo.rarity] || V2_RARITY.normal;
      return h('button', {
        type: 'button',
        className: 'spg-v2-photo ' + rare.cls,
        onClick: onClick || undefined,
        title: (photo.title || '旅行照片') + ' · ' + rare.label,
      },
        h('span', { className: 'spg-v2-photo-art' }, h(TgCityPhoto, { city, photo })),
        h('span', { className: 'spg-v2-photo-tape' }),
        h('span', { className: 'spg-v2-photo-meta' },
          h('b', null, photo.title || (city && city.name) || '旅行照片'),
          h('small', null, (city && city.name ? city.name : '') + ' · ' + rare.label),
        ),
      );
    }

    function TravelPhotoGrid(props) {
      const { photos, cities, onOpen } = props || {};
      const list = Array.isArray(photos) ? photos : [];
      if (!list.length) {
        // 空相册用一张「贴纸感空白相册页」做底，中间留白正好放字；不再用 CSS 拼假相框。
        return h('div', { className: 'spg-v2-album-empty tg-album-empty' },
          h('img', { className: 'tg-empty-art', src: API + '/travel/art/album-empty.jpg?v=1', alt: '', draggable: false }),
          h('div', { className: 'tg-empty-body' },
            h('b', null, '照片墙还是空的'),
            h('p', null, '出门回来，照片会落在这一页。'),
            props && typeof props.onPlan === 'function'
              ? h('button', { type: 'button', className: 'tg-tag primary', onClick: props.onPlan }, '去看看地图')
              : null,
          ),
        );
      }
      return h('div', { className: 'spg-v2-photo-grid' },
        list.map((p, i) => h(TravelPhotoCard, {
          key: p.id || i,
          photo: p,
          city: v2City(cities, p.cityId),
          onClick: () => { if (onOpen) onOpen(p); },
        })),
      );
    }

    function TravelViaPicker(props) {
      const { cities, via, dest, onChange } = props || {};
      const deep = (Array.isArray(cities) ? cities : []).filter((c) => c && c.deep && !c.locked && c.id !== dest);
      const selected = Array.isArray(via) ? via : [];
      return h('div', { className: 'spg-v2-via' },
        h('div', { className: 'spg-v2-via-head' },
          h('b', null, '经由'),
          h('small', null, selected.length + ' / 2 · 可选深度城市绕路'),
        ),
        h('div', { className: 'spg-v2-via-row' }, deep.map((c) => {
          const on = selected.includes(c.id);
          return h('button', {
            key: c.id,
            type: 'button',
            className: 'spg-v2-via-chip' + (on ? ' on' : ''),
            onClick: () => {
              if (!on && selected.length >= 2) return;
              const next = on ? selected.filter((x) => x !== c.id) : [...selected, c.id];
              if (onChange) onChange(next);
            },
          }, c.name);
        })),
      );
    }

    function TravelPhotoViewer(props) {
      const { photo, city, onClose } = props || {};
      if (!photo) return null;
      const rare = V2_RARITY[photo.rarity] || V2_RARITY.normal;
      return h('div', { className: 'spg-v2-photo-mask', onClick: (e) => { if (e.target === e.currentTarget && onClose) onClose(); } },
        h('div', { className: 'spg-v2-photo-view' },
          h('button', { type: 'button', className: 'spg-v2-photo-close', onClick: onClose }, '×'),
          h('div', { className: 'spg-v2-photo-view-art' }, h(TgCityPhoto, { city, photo })),
          h('div', { className: 'spg-v2-photo-view-info' },
            h('span', { className: 'spg-v2-rarity ' + rare.cls }, rare.label),
            h('b', null, photo.title || (city && city.name) || '旅行照片'),
            h('small', null, (city && city.name ? city.name : '') + (photo.at ? ' · ' + new Date(photo.at).toLocaleDateString('zh-CN') : '')),
            photo.line ? h('p', null, photo.line) : null,
          ),
        ),
      );
    }

    /* ───────────────────────── Travel Game：可交互庭院 / 旅途 / 归来 ───────────────────────── */
    // 场景本身就是导航：门=出发，地图=选目的地，行囊=装饭，相框=相册，
    // 护照=盖章，邮箱=行程，猪=说话。没有页签、没有下拉框。

    function TgHot(props) {
      // 指针事件全部交给 canvas（81f 的 tgHitTest）——DOM 热区只保留两个职责：
      // 1) 给标签一个挂点；2) 让键盘 Tab 能聚焦并显示名字。
      // pointer-events:none 是关键：它再也不会挡住 canvas 的点击，也不会因为
      // 标签在光标下方反复进出而产生「气泡一直闪」。
      return h('button', {
        type: 'button',
        className: 'tg-hot ' + (props.cls || '') + (props.on ? ' on' : ''),
        'data-tg-hot': props.id || '',
        'aria-label': props.label,
        tabIndex: 0,
        style: { '--tg-x': props.x + '%', '--tg-y': props.y + '%', width: props.w + '%', height: props.h + '%' },
        onClick: (ev) => { ev.preventDefault(); if (props.onClick) props.onClick(ev); },
        onKeyDown: (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); if (props.onClick) props.onClick(ev); } },
        onFocus: () => { if (props.onHot) props.onHot(props.id || ''); },
        onBlur: () => { if (props.onHot) props.onHot(''); },
      }, h('span', { className: 'tg-hot-tag' }, props.label));
    }

    function TravelGame(props) {
      const { st, act, setToast } = props;
      const tr = st && st.travel && typeof st.travel === 'object' ? st.travel : null;
      const trip = tr && tr.trip ? tr.trip : {};
      const cities = tr && tr.atlas && Array.isArray(tr.atlas.cities) ? tr.atlas.cities : [];
      const catalog = st && st.catalog ? st.catalog : {};
      const inv = st && st.inventory ? st.inventory : {};
      const mode = trip.status === 'away' ? 'away' : trip.status === 'home' && !trip.collectedAt ? 'home' : 'idle';
      // 多日旅程分两段：前 35% 在路上（火车），之后算到达（用该城照片当底图在玩）。
      // 整趟都显示火车会让玩家以为它一直在路上没到。
      const planMs = Number(trip.planMs) || 0;
      const elapsedMs = Math.max(0, planMs - (Number(trip.remainMs) || 0));
      const awayPhase = mode !== 'away' ? '' : (planMs > 0 && elapsedMs >= planMs * 0.35 ? 'staying' : 'traveling');
      const cityPhoto = awayPhase === 'staying' && trip.city && trip.city.id ? API + '/travel/photo/' + trip.city.id + '.jpg' : '';
      const [overlay, setOverlay] = React.useState(null);
      const [place, setPlace] = React.useState(mode === 'home' ? 'room' : 'yard');
      const [curtain, setCurtain] = React.useState('');
      const [dest, setDest] = React.useState(trip.dest || '');
      const [via, setVia] = React.useState(Array.isArray(trip.via) ? trip.via : []);
      const [slots, setSlots] = React.useState(Array.isArray(trip.slots) ? trip.slots : []);
      const [choice, setChoice] = React.useState(trip.choice || 'follow');
      const [brief, setBrief] = React.useState(null);
      const [speech, setSpeech] = React.useState('点一点院子里的东西。');
      const [picked, setPicked] = React.useState('');
      const [photoOpen, setPhotoOpen] = React.useState(null);
      const [busy, setBusy] = React.useState(false);
      const [hover, setHover] = React.useState('');
      // 场景里所有热区都通过这里上报悬停，舞台据此把对应物件点亮
      const Hot = (p) => h(TgHot, Object.assign({ onHot: setHover }, p));

      const selectedCity = cities.find((c) => c.id === dest) || null;
      const available = cities.filter((c) => !c.locked);
      const stamps = (tr && tr.passport && tr.passport.stamps) || 0;
      const album = (tr && tr.album) || { photos: [], total: 0, byRarity: {} };

      const say = (text) => {
        setSpeech(text);
        // 面板内的对话只显示在 HUD 里。原来的 setToast 会把它弹到屏幕底部（离面板很远，
        // 玩家正在看面板时根本注意不到），所以这里不再往外转发。
      };

      React.useEffect(() => {
        if (mode === 'home') setPlace('room');
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [mode]);

      React.useEffect(() => {
        if (mode === 'away') {
          const segs = Array.isArray(trip.segments) ? trip.segments : [];
          const last = segs.length ? segs[segs.length - 1] : null;
          const staying = awayPhase === 'staying';
          setSpeech(staying
            ? (last && last.text ? last.text : '它在' + ((trip.city && trip.city.name) || '那边') + '玩，还没想回来。')
            : '它出门了，正在路上。');
        }
        else if (mode === 'home') setSpeech('它回来了。行李还摊在地上。');
        else if (place === 'room' && !dest) setSpeech('地图在桌上，行囊在床边。');
        else if (place === 'yard' && !dest) setSpeech('先回屋，地图在桌上。');
        else setSpeech('去' + (selectedCity ? selectedCity.name : '那里') + '？到院门口出发。');
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [mode, dest, place]);

      React.useEffect(() => {
        if (!dest) { setBrief(null); return undefined; }
        let live = true;
        fetch(API + '/travel/brief', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ cityId: dest }),
        }).then((r) => r.json()).then((j) => {
          if (live && j && j.ok && j.brief) setBrief(j.brief);
        }).catch(() => { /* 规则兜底 */ });
        return () => { live = false; };
      }, [dest]);

      if (!tr) return h('div', { className: 'spg-travel-empty' }, '旅行数据还没准备好，等它把地图铺开。');

      const doPack = async () => {
        if (!dest) { say('地图还没看。先回屋。'); return; }
        if (mode !== 'idle') { say(mode === 'away' ? '它还在路上。' : '先把行李里的东西收好。'); return; }
        setBusy(true);
        setCurtain('travel');
        const r = await act('/travel/pack', {
          dest, slots, via, choice,
          premise: (brief && brief.premise) || '今天出门，看看会遇见什么。',
        });
        setBusy(false);
        if (!r || r.ok === false) {
          setCurtain('');
          const why = r && r.reason;
          say(why === 'no-stock' ? '背包里不够了。'
            : why === 'locked' ? '这座城还没开。'
              : why === 'resting' ? '它还在休息，别急着赶它出门。'
                : why === 'card-pending' ? '上一趟的卡还没收。'
                  : why === 'bad-via' ? '经由里有一座去不了。'
                    : why === 'too-many-slots' ? '行囊塞不下了。'
                      : '门没开，再试一次。');
          return;
        }
        setOverlay(null);
        window.setTimeout(() => setCurtain(''), 260);
        say('门一关，它上路了。');
      };
      const doWater = async () => {
        const r = await act('/travel/water', {});
        if (!r || r.ok === false) { say(r && r.reason === 'full' ? '水瓶已经满着了。' : '水没打上来。'); return; }
        say('灌满了。出门时能带上。');
      };
      const doPick = async () => {
        const r = await act('/travel/apple', {});
        if (!r || r.ok === false) { say(r && r.reason === 'not-ripe' ? '还没熟。' : '摘不下来。'); return; }
        say('摘了 ' + (r.picked || 1) + ' 个苹果。');
      };
      const doSettle = async () => {
        const r = await act('/travel/settle', {});
        if (!r || r.ok === false) { say(r && r.reason === 'too-early' ? '信还没到，它还在路上。' : '再等等。'); return; }
        setOverlay('result');
        say('它回来了。');
      };
      const doRead = async () => {
        const r = await act('/travel/read', {});
        if (!r || r.ok === false) { say(r && r.reason === 'already-read' ? '这张已经读过了。' : '现在读不了。'); return; }
        say('它把路上的事讲给你听。');
      };
      const doCollect = async () => {
        const r = await act('/travel/collect', {});
        if (!r || r.ok === false) {
          const why = r && r.reason;
          say(why === 'already-collected' ? '已经收进护照了。' : why === 'not-read' ? '先读一读这张卡，再盖章。' : '现在收不了。');
          return;
        }
        setOverlay(null);
        say('照片和章都收进护照了。');
      };

      const switchPlace = (next) => {
        if (curtain) return;
        setCurtain('out');
        window.setTimeout(() => {
          setPlace(next);
          setCurtain('in');
          window.setTimeout(() => setCurtain(''), 280);
        }, 170);
      };
      const openMap = () => {
        setPicked('');
        setOverlay('map');
        say('地图摊开了。');
      };
      const openBag = () => {
        setOverlay('bag');
        say('看看行囊里还有什么。');
      };
      const openAlbum = () => {
        setOverlay('album');
        say(album.total ? '照片都在这面墙上。' : '还没有照片，先出门。');
      };
      const openPassport = () => {
        setOverlay('passport');
        say('护照翻到这一页。');
      };
      // 模型文案：只在玩家真的打开时才调；服务端自己判断"已经换过/不需要"，重复调用是空转。
      React.useEffect(() => {
        if (mode !== 'away') return;
        if (trip.origin !== 'self' || !trip.note || trip.noteSource === 'model') return;
        Promise.resolve(act('/travel/note', { kind: 'wander' })).catch(() => { /* 模板兜底 */ });
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [mode, trip.origin, trip.noteSource]);
      const doDayChoice = async (kind) => {
        const r = await act('/travel/choice', { kind });
        if (r && r.ok === false && r.reason === 'no-food') { say('背包里没有能寄的东西。'); return; }
        say(kind === 'stay' ? '那就再多待一天。' : kind === 'shortcut' ? '抄近道，早点回来。' : '给它寄点吃的。');
      };
      const doAckFail = async () => {
        await act('/travel/ack', {});
        setOverlay(null);
        say('下次多带点吃的。');
      };
      const enrichNote = (kind) => {
        // act 会自己刷新快照；失败就算了——模板文案已经在界面上，不能因为模型挂了空着。
        Promise.resolve(act('/travel/note', { kind })).catch(() => { /* 模板兜底 */ });
      };
      const openMail = () => {
        setOverlay('journal');
        say(trip.events && trip.events.length ? '邮箱里有一张行程纸。' : '邮箱空着。');
      };
      const handleDoor = () => {
        if (mode === 'away') { say('它在路上，门先别关。'); return; }
        switchPlace(place === 'room' ? 'yard' : 'room');
        say(place === 'room' ? '到院子里透透气。' : '回屋看看地图。');
      };
      const handleGate = () => {
        if (mode === 'home') { setOverlay('result'); return; }
        if (mode === 'away') { say('它在路上。'); return; }
        if (!dest) { say('地图还没看。先回屋。'); return; }
        void doPack();
      };
      // 槽位上限跟旅行层级走（T1=3 / T2=4 / T3=4 / T4=5），且**同一种食物可以带多份**——
      // core 是按"份数"算 hungry 的，之前 UI 做成"同种 toggle + 固定 3 格"，
      // 高难度玩家永远少带 1–2 份，白白提高失败率。
      const travelTier = Number(
        (tr && tr.passport && tr.passport.tier && (tr.passport.tier.tier || tr.passport.tier)) || 1,
      );
      const slotCap = travelTier >= 4 ? 5 : travelTier >= 2 ? 4 : 3;
      const addSlot = (key) => {
        setSlots((old) => {
          if (old.length >= slotCap) { say('行囊只有 ' + slotCap + ' 格。'); return old; }
          return [...old, key];
        });
      };
      const removeSlotAt = (i) => setSlots((old) => old.filter((_, idx) => idx !== i));
      // 地图组件自己维护选中态，点「去这里/经由」时把城市对象传进来。
      // 以前这里读的是 picked（地图重构后再没有人写它），所以选城永远无效、也出不了门。
      const chooseDest = (city) => {
        const c = city && city.id ? city : cities.find((x) => x.id === picked);
        if (!c) { say('先在地图上点一座城。'); return; }
        if (c.locked) { say('这座城还没解锁。'); return; }
        setDest(c.id);
        setVia((old) => old.filter((x) => x !== c.id));
        setOverlay(null);
        setPicked('');
        say('去' + c.name + '。点门出发。');
      };
      const addVia = (city) => {
        const c = city && city.id ? city : cities.find((x) => x.id === picked);
        if (!c) { say('先在地图上点一座城。'); return; }
        if (!c.deep) { say('只有深度城市能当经由。'); return; }
        if (c.locked) { say('这座城还没解锁。'); return; }
        if (via.length >= 2) { say('最多两个经由。'); return; }
        if (c.id === dest) { say('目的地和经由不能是同一座城。'); return; }
        setVia((old) => old.includes(c.id) ? old : [...old, c.id]);
        setPicked('');
        say('把它加进路线。');
      };

      const activeRoute = (trip.route && Array.isArray(trip.route.names) && trip.route.names.length)
        ? trip.route
        : { names: ['家'].concat(via.map((id) => (cities.find((c) => c.id === id) || {}).name).filter(Boolean)).concat(selectedCity ? [selectedCity.name] : []), distance: 0 };
      const briefView = brief || {
        premise: (selectedCity && selectedCity.premise) || '它背上包，准备出门。',
        choices: [
          { id: 'follow', label: '跟着本地人走', note: '多听一句 · 知识 +1' },
          { id: 'detour', label: '自己绕远路', note: '多走一段 · 手艺 +1' },
        ],
      };

      const homeScene = mode !== 'away';

      // 热区：位置由 81f 的物件包围盒推出（tgHotCenter），这里只声明「有什么、点了做什么」。
      // 之前坐标在两个文件里各写一份，改底图时必然对不上——这也是「点了没反应」的来源之一。
      const gardenView = (tr && tr.trip && tr.trip.garden) || { water: 0, apples: 0, ripe: 0 };
      const gardenWater = Number(gardenView.water) || 0;
      const gardenRipe = Number(gardenView.ripe) || 0;
      const hotList = [];
      if (homeScene) hotList.push({ id: 'door', label: place === 'room' ? '出门' : '进屋', onClick: handleDoor });
      if (homeScene && place === 'yard') {
        hotList.push({ id: 'gate', label: '出发', onClick: handleGate });
        hotList.push({ id: 'pond', label: gardenWater >= 1 ? '水瓶满了' : '打水', onClick: doWater });
        if (gardenRipe > 0) hotList.push({ id: 'tree', label: '摘苹果 ×' + gardenRipe, onClick: doPick });
      }
      if (homeScene && place === 'room') {
        hotList.push({ id: 'map', label: '摊开地图', onClick: openMap });
        hotList.push({ id: 'passport', label: '护照', onClick: openPassport });
        hotList.push({ id: 'bag', label: '行囊', onClick: mode === 'home' ? () => setOverlay('result') : openBag });
        hotList.push({ id: 'photo', label: '照片墙', onClick: openAlbum });
      }
      if (!homeScene) {
        // 没到点就没有这枚热区：可点的东西必须真的能改变状态，不能只弹一句'还没到'。
        // 信封是「状态指示器」，不是装饰物：它一直可点。
        // 没到点时点它，只解释「为什么现在还不能拆」；到点就直接打开结算。
        // 提示走面板内气泡（say），不会再弹到屏幕底部。
        // 信封是火车桌上的那封：只有"在路上"才有它。
        // 到达之后（城市场景）用 HUD 的「拆信」按钮，不去凭空画一个不存在的物件。
        if (awayPhase !== 'staying') {
          hotList.push({
            id: 'envelope',
            label: trip.due ? '拆开信' : '还在路上',
            onClick: () => { if (trip.due) void doSettle(); else say('它还在路上，信还没到。'); },
          });
        }
      }
      hotList.push({ id: 'shark', label: '鲨猪', onClick: () => say(mode === 'home' ? '它累了，但还想出门。' : mode === 'away' ? (awayPhase === 'staying' ? '它说这里比家里热闹。' : '它看着窗外。') : '它等着你安排这一趟。') });

      const scenePlace = !homeScene ? (awayPhase === 'staying' ? 'city' : 'train') : place;
      const activate = (id) => {
        const it = hotList.find((x) => x.id === id);
        if (it) it.onClick();
      };
      const hotspots = h(React.Fragment, null, hotList.map((it) => {
        const box = tgHotBox(scenePlace, it.id);
        return h(Hot, {
          key: it.id, id: it.id, cls: 'tg-hot-' + it.id, label: it.label,
          x: box.cx, y: box.cy, w: box.w, h: box.h, on: hover === it.id, onClick: it.onClick,
        });
      }));

      // HUD = 第一行「它在想什么」+ 第二行「现在能做什么」。
      // 场景里靠「物件自己发光 + 悬停给名字」，HUD 负责「这一屏有哪几件事可做」，两条腿都站稳。
      const hud = h('div', { className: 'tg-hud' },
        h('div', { className: 'tg-line' },
          h('div', { className: 'tg-speech' }, h('i', { className: 'tg-speech-dot' }), (mode === 'away' && trip.origin === 'self' && trip.note) ? '便条：' + trip.note : speech),
          // 出门期间**不显示归期**：只给"第几天"。等它自己回来才是惊喜。
          mode === 'away' ? h('div', { className: 'tg-count' }, '出门第 ' + (Number(trip.day) || 1) + ' 天') : null,
          mode === 'home' ? h('div', { className: 'tg-count' }, (trip.photos && trip.photos.length) || 0, ' 张照片') : null,
        ),
        mode === 'away' && trip.pending ? h('div', { className: 'tg-line tg-day-row' },
          h('div', { className: 'tg-day-q' }, '第 ' + (trip.pending.day || 1) + ' 天，它停下来问你：'),
          h('div', { className: 'tg-choice' },
            h('button', { type: 'button', className: 'tg-choice-tag', onClick: () => doDayChoice('stay') }, '多留一天'),
            h('button', { type: 'button', className: 'tg-choice-tag', onClick: () => doDayChoice('shortcut') }, '抄近道'),
            h('button', { type: 'button', className: 'tg-choice-tag', onClick: () => doDayChoice('feed') }, '寄点吃的'),
          ),
        ) : null,
        h('div', { className: 'tg-line' },
          h('div', { className: 'tg-tools' },
            h('button', { type: 'button', className: 'tg-tool', onClick: openMail }, '📜 行程'),
            mode === 'away' && trip.mid ? h('button', { type: 'button', className: 'tg-tool', onClick: () => { setOverlay('mid'); enrichNote('mid'); say('它寄回来一张。'); } }, '💌 明信片') : null,
            mode === 'away' && awayPhase === 'staying' && trip.due
              ? h('button', { type: 'button', className: 'tg-tool tg-tool-mail', onClick: () => { void doSettle(); } }, '📮 拆信')
              : null,
            mode !== 'away' && trip.failed ? h('button', { type: 'button', className: 'tg-tool tg-tool-fail', onClick: () => { setOverlay('result'); enrichNote('fail'); } }, '💌 它没走完') : null,
            mode === 'away' && trip.origin === 'self' ? h('div', { className: 'tg-count tg-self' }, '它自己走的') : null,
            mode !== 'away' ? h('button', { type: 'button', className: 'tg-tool', onClick: openMap }, '🗺️ 地图') : null,
            mode !== 'away' ? h('button', { type: 'button', className: 'tg-tool', onClick: openAlbum }, '🖼️ 照片墙') : null,
            mode !== 'away' ? h('button', { type: 'button', className: 'tg-tool', onClick: openPassport }, '📕 护照') : null,
          ),
          mode === 'idle' && dest ? h('div', { className: 'tg-choice' },
            h('button', { type: 'button', className: 'tg-choice-tag' + (choice === 'follow' ? ' on' : ''), onClick: () => { setChoice('follow'); say('跟着本地人的脚步。'); } }, '跟着走'),
            h('button', { type: 'button', className: 'tg-choice-tag' + (choice === 'detour' ? ' on' : ''), onClick: () => { setChoice('detour'); say('自己绕一段路。'); } }, '绕路'),
          ) : null,
        ),
      );

      /* ---------- 覆盖层：地图（真经纬度 + 洲级缩放） ---------- */
      const mapNode = h(TravelMap, {
        cities,
        continents: (tr && tr.atlas && tr.atlas.continents) || [],
        dest,
        via,
        onPick: chooseDest,
        onVia: addVia,
        onClose: () => setOverlay(null),
      });

      /* ---------- 行囊 ---------- */
      // 院子储备（水/苹果）不属于食堂图鉴，但可以塞进行囊；这里给它们一份本地元数据。
      const GARDEN_META = { 'garden.water': { name: '一瓶水', emoji: '💧' }, 'garden.apple': { name: '一个苹果', emoji: '🍎' } };
      const garden = (tr && tr.trip && tr.trip.garden) || { water: 0, apples: 0, ripe: 0 };
      const metaOf = (k) => GARDEN_META[k] || catalog[k] || {};
      const bagItems = [];
      Object.keys(catalog).forEach((k) => { if (Number(inv[k]) > 0) bagItems.push({ key: k, n: Number(inv[k]) }); });
      if (garden.water > 0) bagItems.push({ key: 'garden.water', n: garden.water });
      if (garden.apples > 0) bagItems.push({ key: 'garden.apple', n: garden.apples });

      const bagNode = h('div', { className: 'tg-bag' },
        h('div', { className: 'tg-sheet-title' }, h('b', null, '行囊'), h('small', null, '点食物放进去，点格子拿出来')),
        h('div', { className: 'tg-bag-open' },
          h('div', { className: 'tg-bag-slots' }, Array.from({ length: slotCap }).map((_, i) => {
            const k = slots[i];
            return h('button', { key: i, type: 'button', className: 'tg-bag-slot' + (k ? ' filled' : ''), onClick: () => k && removeSlotAt(i) },
              k ? h('span', null, metaOf(k).emoji || '🍱') : h('span', { className: 'tg-plus' }, '+'),
              h('small', null, k ? metaOf(k).name || k : '空'),
            );
          })),
          h('div', { className: 'tg-bag-strap' }),
        ),
        h('div', { className: 'tg-food' }, bagItems.map((it) => {
          const on = slots.indexOf(it.key) >= 0;
          // 同种可以带多份：显示已装几份
          return h('button', { key: it.key, type: 'button', className: 'tg-food-item' + (on ? ' on' : ''), onClick: () => addSlot(it.key), title: metaOf(it.key).name || it.key },
            h('span', null, metaOf(it.key).emoji || '🍱'),
            h('small', null, '×' + it.n),
          );
        })),
        !bagItems.length ? h('div', { className: 'tg-empty' }, '行囊空空的。池塘里能打水，树上会结苹果。') : null,
        h('button', { type: 'button', className: 'tg-tag primary wide', onClick: () => setOverlay(null) }, '扎好行囊'),
      );

      /* ---------- 相册 ---------- */
      const albumNode = h('div', { className: 'tg-album' },
        h('div', { className: 'tg-sheet-title' }, h('b', null, '照片墙'), h('small', null, album.total + ' 张 · 普通 ' + (album.byRarity.normal || 0) + ' / 道具 ' + (album.byRarity.tools || 0) + ' / 唯一 ' + (album.byRarity.unique || 0))),
        h(TravelPhotoGrid, { photos: album.photos || [], cities, onOpen: (p) => setPhotoOpen(p), onPlan: () => setOverlay('map') }),
      );

      /* ---------- 护照 ---------- */
      const passportNode = (() => {
        const p = tr.passport || {};
        const attrs = (p.attrs && p.attrs.list) || [];
        return h('div', { className: 'tg-passport' },
          h('div', { className: 'tg-sheet-title' }, h('b', null, '鲨猪的护照'), h('small', null, (p.stamps || 0) + ' / 100 城 · ' + (p.photoCount || 0) + ' 张照片')),
          h('div', { className: 'tg-attr-row' }, attrs.map((a) => h('div', { className: 'tg-attr', key: a.key },
            h('b', null, a.label), h('span', null, a.levelName || ''),
            h('i', null, [1, 2, 3, 4, 5].map((n) => h('em', { key: n, className: n <= a.stamps ? 'on' : '' }))),
          ))),
          h('div', { className: 'tg-seal-grid' }, cities.map((c) => h('i', { key: c.id, className: c.stamp ? 'on' : '', title: c.name }))),
          h('div', { className: 'tg-mem' }, (p.memories || []).slice().reverse().slice(0, 4).map((m, i) => h('div', { key: i },
            h('b', null, m.cityName || ''), h('span', null, m.journal || m.line || ''),
            m.routeNames && m.routeNames.length ? h('small', null, m.routeNames.join(' → ')) : null,
          ))),
        );
      })();

      /* ---------- 行程纸 ---------- */
      const journalNode = h('div', { className: 'tg-letter' },
        h('div', { className: 'tg-letter-head' }, h('b', null, '这一趟'), h('small', null, selectedCity ? selectedCity.name : '')),
        h(TravelEventLog, { events: trip.events || [] }),
        trip.journal ? h('p', { className: 'tg-letter-note' }, trip.journal) : null,
      );

      /* ---------- 归来：摊开的行李 ---------- */
      const resultNode = (() => {
        const card = trip.card;
        // 失败归来：没有卡，也没有照片，只有一段"为什么没走完"。以前这里会渲染成空面板。
        if (!card && trip.failed) {
          const cityName = (trip.city && trip.city.name) || '那边';
          return h('div', { className: 'tg-result tg-result-fail' },
            h('div', { className: 'tg-sheet-title' }, h('b', null, '它半路回来了'), h('small', null, cityName)),
            h('div', { className: 'tg-fail-note' }, trip.journal || '它在半路上把干粮吃完了。'),
            h('div', { className: 'tg-result-actions' },
              h('button', { type: 'button', className: 'tg-tag primary', onClick: doAckFail }, '知道了'),
            ),
          );
        }
        return h('div', { className: 'tg-result' },
          h('div', { className: 'tg-sheet-title' }, h('b', null, '行李摊开了'), h('small', null, (trip.photos || []).length + ' 张照片 · ' + (trip.totalMin || 0) + ' 分钟')),
          h(TravelEventLog, { events: trip.events || [] }),
          (trip.photos || []).length ? h('div', { className: 'tg-result-photos' }, trip.photos.map((p, i) => h(TravelPhotoCard, {
            key: p.id || i, photo: p, city: cities.find((c) => c.id === p.cityId),
            onClick: () => setPhotoOpen(p),
          }))) : null,
          card ? h('button', { type: 'button', className: 'tg-postcard' + (trip.readAt ? ' read' : ''), onClick: doRead },
            h('span', { className: 'tg-postcard-art' }, h(TgCityPhoto, { city: selectedCity || trip.city, photo: { sceneKey: 'photo' } })),
            h('b', null, card.title),
            h('small', null, trip.readAt ? '读过了' : '点这张卡，读一读'),
          ) : null,
          h('div', { className: 'tg-result-actions' },
            h('button', { type: 'button', className: 'tg-tag' + (trip.readAt ? ' done' : ''), onClick: doRead }, trip.readAt ? '✓ 读过' : '读卡'),
            h('button', { type: 'button', className: 'tg-tag primary', disabled: !trip.readAt && !trip.collectedAt, onClick: doCollect }, trip.collectedAt ? '✓ 已盖章' : trip.readAt ? '盖进护照' : '先读卡'),
          ),
        );
      })();

      const segList = Array.isArray(trip.segments) && trip.segments.length ? trip.segments : (trip.mid ? [trip.mid] : []);
      const midNode = segList.length ? h('div', { className: 'tg-mid' },
        h('div', { className: 'tg-sheet-title' }, h('b', null, '它寄回来的'), h('small', null, '一天一张，不写归期')),
        h('div', { className: 'tg-mid-stack' }, segList.map((seg, i) => h('div', { key: i, className: 'tg-mid-card' },
          h('div', { className: 'tg-mid-body' },
            h('small', null, '第 ' + (Number(seg.day) || i + 1) + ' 天'),
            h('p', null, seg.text),
          ),
        ))),
        h('div', { className: 'tg-mid-foot' }, h('small', null, '它没写什么时候回来。')),
      ) : h('div', { className: 'tg-mid' }, h('div', { className: 'tg-mid-empty' }, h('b', null, '还没有信'), h('small', null, '它走到一半才会寄。')));
      const overlayNode = !overlay ? null : h('div', { className: 'tg-overlay', onClick: (e) => { if (e.target === e.currentTarget) setOverlay(null); } },
        h('div', { className: 'tg-sheet tg-sheet-' + overlay },
          h('button', { type: 'button', className: 'tg-close', onClick: () => setOverlay(null) }, '×'),
          overlay === 'map' ? mapNode
            : overlay === 'bag' ? bagNode
              : overlay === 'album' ? albumNode
                : overlay === 'passport' ? passportNode
                  : overlay === 'journal' ? journalNode
                    : overlay === 'result' ? resultNode
                      : overlay === 'mid' ? midNode : null,
        ));

      return h('div', { className: 'spg-tg tg-mode-' + mode + ' tg-place-' + place },
        h('div', { className: 'tg-top' },
          h('span', { className: 'tg-seal' }, '旅'),
          h('span', null, mode === 'away'
            ? (awayPhase === 'staying' ? ('在' + ((trip.city && trip.city.name) || '外面')) : '在路上')
            : mode === 'home' ? '回来了' : place === 'room' ? '小屋里' : '院子里'),
          h('span', { className: 'tg-top-right' }, stamps + ' / 100 · ' + (trip.weather === 'rain' ? '雨' : trip.weather === 'sunset' ? '傍晚' : '晴')),
        ),
        h('div', { className: 'tg-scene', key: mode === 'away' ? 'away' : place },
          h(TgStage, { place: scenePlace, cityPhoto, hover, apples: gardenRipe, active: hotList.map((x) => x.id), onHot: setHover, onActivate: activate }, hotspots),
          mode === 'home' ? h('div', { className: 'tg-home-stamp' }, '到家') : null,
        ),
        hud,
        overlayNode,
        curtain ? h('div', { className: 'tg-curtain tg-curtain-' + curtain }) : null,
        h(TravelPhotoViewer, {
          photo: photoOpen,
          city: photoOpen ? (cities.find((c) => c.id === photoOpen.cityId) || null) : null,
          onClose: () => setPhotoOpen(null),
        }),
      );
    }
/* ══════════════════ Travel 照片：100 城各自的插画 / 程序化兜底 ══════════════════ */
// 场景本身已改由 81f 的 Canvas 舞台渲染（预渲染底图 + 分层 + 粒子）。
// 这里只保留「照片」这一种产物：相册缩略图、明信片、大图查看都用它。
/**
 * 城市照片：优先加载 assets/travel/photos/<cityId>.jpg（每城一张专属插画）。
 * 加载失败（老存档、新城市、离线）回退到下面那套按大洲调色的程序化小图——
 * 照片墙永远不会有破图。
 */
function TgCityPhoto(props) {
  const city = (props && props.city) || {};
  const [broken, setBroken] = React.useState(false);
  const id = typeof city.id === 'string' ? city.id : '';
  if (id && !broken) {
    return h('img', {
      className: 'tg-city-photo',
      src: API + '/travel/photo/' + id + '.jpg?v=1',
      alt: '',
      loading: 'lazy',
      draggable: false,
      onError: () => setBroken(true),
    });
  }
  return h(TgCityPhotoSvg, props);
}

function TgCityPhotoSvg(props) {
      const city = props && props.city ? props.city : {};
      const photo = props && props.photo ? props.photo : {};
      const continent = city.continent || 'asia';
      const palettes = {
        asia: { sky: '#f6efd9', hill: '#c7dca9', deep: '#8fb175', water: '#b8dcd4', accent: '#d99867', dark: '#5f7356' },
        europe: { sky: '#edf4ee', hill: '#bdd4bd', deep: '#89a98e', water: '#b7d6d8', accent: '#c98f6a', dark: '#5b6d63' },
        africa: { sky: '#f7edd7', hill: '#dbc38d', deep: '#b99a61', water: '#c9d6b2', accent: '#c97d4e', dark: '#756044' },
        'north-america': { sky: '#eef5ed', hill: '#b9d0b1', deep: '#829d78', water: '#b4d0d0', accent: '#b3774e', dark: '#52634f' },
        'south-america': { sky: '#eef7ea', hill: '#a9c98c', deep: '#789b68', water: '#a9d0c9', accent: '#d99867', dark: '#4f6650' },
        oceania: { sky: '#eff8f2', hill: '#b7d7c0', deep: '#83ab8f', water: '#a9d6d9', accent: '#d99867', dark: '#4f6a5d' },
      };
      const p = palettes[continent] || palettes.asia;
      const variant = (photo.sceneKey || '').indexOf('water') >= 0 ? 'water'
        : (photo.sceneKey || '').indexOf('mountain') >= 0 ? 'mountain'
          : (photo.sceneKey || '').indexOf('temple') >= 0 ? 'temple'
            : (String(city.id || '').length % 3 === 0 ? 'water' : String(city.id || '').length % 3 === 1 ? 'mountain' : 'street');
      return h('svg', { className: 'tg-city-photo', viewBox: '0 0 240 150', preserveAspectRatio: 'xMidYMid slice', 'aria-hidden': 'true' },
        h('rect', { width: '240', height: '150', fill: p.sky }),
        h('circle', { cx: '190', cy: '34', r: '18', fill: '#f3d79a', opacity: '.8' }),
        h('ellipse', { cx: '68', cy: '34', rx: '24', ry: '7', fill: '#fffdf6', opacity: '.8' }),
        h('ellipse', { cx: '82', cy: '31', rx: '14', ry: '9', fill: '#fffdf6', opacity: '.8' }),
        h('path', { d: 'M0 92 Q62 58 122 84 T240 76 V150 H0Z', fill: p.hill }),
        h('path', { d: 'M0 112 Q80 88 152 106 T240 98 V150 H0Z', fill: p.deep, opacity: '.85' }),
        variant === 'water' ? h('g', null,
          h('path', { d: 'M0 118 H240 V150 H0Z', fill: p.water }),
          h('path', { d: 'M0 122 q30 3 60 0 t60 0 t60 0 t60 0', fill: 'none', stroke: '#f4fbf6', strokeWidth: '1.2', opacity: '.8' }),
          h('path', { d: 'M0 136 q34 4 68 0 t68 0 t68 0', fill: 'none', stroke: '#f4fbf6', strokeWidth: '1', opacity: '.55' }),
          h('path', { d: 'M174 104 l22 0 l8 18 l-38 0Z', fill: p.accent, stroke: p.dark, strokeWidth: '1' }),
          h('path', { d: 'M196 104 v-12 l14 10Z', fill: '#fffdf6', stroke: p.dark, strokeWidth: '1' }),
        ) : variant === 'mountain' ? h('g', null,
          h('path', { d: 'M0 110 L44 58 L82 94 L120 48 L166 102 L206 70 L240 104 V150 H0Z', fill: p.deep, opacity: '.8' }),
          h('path', { d: 'M44 58 L52 82 L36 82Z M120 48 L130 78 L108 78Z M206 70 L214 90 L196 90Z', fill: '#fffdf6', opacity: '.75' }),
          h('path', { d: 'M0 124 Q60 112 118 126 T240 120 V150 H0Z', fill: p.hill }),
          h('path', { d: 'M102 150 Q106 128 120 126 Q134 128 138 150Z', fill: '#d8c8a4' }),
        ) : variant === 'temple' ? h('g', null,
          h('path', { d: 'M0 112 H240 V150 H0Z', fill: p.hill }),
          h('path', { d: 'M78 112 L120 70 L162 112Z', fill: p.accent, stroke: p.dark, strokeWidth: '1' }),
          h('path', { d: 'M92 112 L120 82 L148 112Z', fill: '#f8ead6', stroke: p.dark, strokeWidth: '1' }),
          h('rect', { x: '108', y: '104', width: '24', height: '34', fill: '#a97e5a', stroke: p.dark, strokeWidth: '1' }),
          h('path', { d: 'M0 126 Q60 118 120 128 T240 122 V150 H0Z', fill: p.deep, opacity: '.75' }),
          h('circle', { cx: '54', cy: '108', r: '10', fill: p.hill }),
          h('path', { d: 'M54 118 v14', stroke: p.dark, strokeWidth: '2' }),
        ) : h('g', null,
          h('path', { d: 'M0 116 H240 V150 H0Z', fill: p.hill }),
          [24, 46, 68, 92, 118, 146, 172, 198].map((x, i) => h('g', { key: x },
            h('rect', { x: x, y: 98 - (i % 3) * 10, width: '12', height: 40, fill: i % 2 ? p.accent : p.water, stroke: p.dark, strokeWidth: '.8', opacity: '.9' }),
            h('path', { d: 'M' + (x + 2) + ' ' + (108 - (i % 3) * 10) + ' h8 M' + (x + 2) + ' ' + (116 - (i % 3) * 10) + ' h8', stroke: '#fffdf6', strokeWidth: '.8', opacity: '.65' }),
          )),
          h('path', { d: 'M0 128 Q60 118 120 128 T240 124 V150 H0Z', fill: p.deep }),
          h('path', { d: 'M110 150 q10 -26 30 -26 q20 0 30 26Z', fill: '#e3d6b7' }),
        ),
        // 前景草/树
        variant !== 'water' ? h('g', { fill: p.dark, opacity: '.65' },
          h('path', { d: 'M14 150 q4 -24 -2 -34 M22 150 q8 -18 2 -28 M32 150 q-2 -16 8 -24' }),
          h('path', { d: 'M214 150 q4 -22 -2 -32 M222 150 q8 -16 2 -26' }),
        ) : null,
        h('path', { d: 'M0 146 H240', stroke: '#fffdf6', strokeWidth: '2', opacity: '.4' }),
      );
    }
/* ═══════════════════ Travel Stage：Canvas2D 分层场景渲染器 ═══════════════════ */
// 为什么要有这一层：
//   之前的旅行场景是「用 JSX 手画 SVG」——美术死在代码里，改一版要改 path，100 座城只能套模板。
//   这里把场景拆成「预渲染资产 + 分层 + 镜头 + 粒子 + 精灵」，美术只换 assets/travel/*.png，
//   逻辑一行不用动；角色用真实图集帧（默认循环 idle，24fps），可切 react/hop 等动作，不再是手绘单帧。
// 分层顺序（下 → 上）：窗外层 → 背景板 → 角色影 → 角色 → 氛围粒子 → 压角。
// 坐标系：场景画布固定 760×560（2x 资产 1520×1120）；运行时按 contain 适配，热区与画面同一坐标系。
const TG_STAGE_W = 760;
const TG_STAGE_H = 560;

// 每个场景用哪几张资产；view 是「窗外的世界」，画在背景板下面，透过挖空露出来。
const TG_SCENE_ART = Object.freeze({
  yard: { bg: 'yard.jpg' },
  room: { bg: 'room.jpg' },
  train: { bg: 'train.jpg' },
});

// 角色站位数（场景坐标 + 缩放）。缩放按「猪约 140px 高」反推：源高 265 → s≈0.53。
// 角色站位（场景坐标 + 缩放）。坐标按 design/scene/grid-*.png 的标定网格量的，
// 换底图就要重新标一次——这是「美术与代码解耦」唯一还必须人工对齐的地方。
// 「在目的地玩」没有专门的插画：直接用这座城的照片当底图（100 城各一张，已经在仓库里），
// 猪站在照片中间偏下。这样多日旅程的"在路上 / 到了"是两个画面，而不是整趟都在火车上。
const TG_CITY_STAND = Object.freeze({ x: 380, y: 474, s: 0.46 });
const TG_STAND = Object.freeze({
  yard: { x: 395, y: 459, s: 0.5 },
  room: { x: 319, y: 521, s: 0.5 },
  train: { x: 380, y: 532, s: 0.42 },
});

const tgArtCache = {
  scenes: Object.create(null),       // place:url → { bg } 底图（换动作/重播动作不重载）
  meta: null,                        // atlas.json 只拉一次
  metaPending: null,
  atlases: Object.create(null),      // action 名 → 该动作的图集（frames/pages/fps/anchor/loop）
  atlasPending: Object.create(null), // action 名 → 加载中的 Promise（并发复用）
  images: Object.create(null),       // 页图 URL → Image（跨动作复用；浏览器已缓存也不重复建 Image）
  imagePending: Object.create(null),
};

function tgLoadImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/**
 * 载入一个场景需要的资产：底图 + 当前动作图集（action 缺省 idle，所以旧调用
 * tgLoadScene(place) 仍拿到 { bg, atlas: idle 图集 }，设计预览台不用改）。
 * 失败不抛错：缺图时仍然渲染角色与粒子，只是背景是纯色——宁可「朴素」也不让整个面板白屏。
 * 底图按场景缓存（换动作/重播动作不重载）；图集按 action 缓存，由 tgLoadActionAtlas 负责。
 */
async function tgLoadScene(place, cityPhotoUrl, action) {
  const isCity = place === 'city' && typeof cityPhotoUrl === 'string' && cityPhotoUrl;
  const spec = isCity ? null : (TG_SCENE_ART[place] || TG_SCENE_ART.yard);
  const url = isCity ? cityPhotoUrl : (API + '/travel/art/' + spec.bg + '?v=3');
  const key = place + ':' + url;
  const cached = tgArtCache.scenes[key];
  const bgTask = cached ? Promise.resolve(cached.bg) : tgLoadImage(url).then((bg) => {
    tgArtCache.scenes[key] = { bg };
    return bg;
  });
  const [bg, atlas] = await Promise.all([
    bgTask,
    tgLoadActionAtlas(action || 'idle'),
  ]);
  return { bg, atlas: atlas || null };
}

/** atlas.json 只取一次；失败不缓存，下次换动作还能重试。 */
async function tgLoadAtlasMeta() {
  if (tgArtCache.meta) return tgArtCache.meta;
  if (tgArtCache.metaPending) return tgArtCache.metaPending;
  const task = (async () => {
    try {
      const r = await fetch(API + '/runtime/atlas/atlas.json');
      if (r && r.ok === false) return null;
      const meta = await r.json();
      if (meta && typeof meta === 'object') {
        tgArtCache.meta = meta;
        return meta;
      }
      return null;
    } catch (_) {
      return null;
    }
  })().finally(() => {
    if (tgArtCache.metaPending === task) tgArtCache.metaPending = null;
  });
  tgArtCache.metaPending = task;
  return task;
}

/** 图集页图：按 URL 复用同一张 Image（不同动作引用同一页时不重复加载）。 */
function tgLoadAtlasPage(pageMeta) {
  const url = API + '/runtime/atlas/' + pageMeta.image;
  if (tgArtCache.images[url]) return Promise.resolve(tgArtCache.images[url]);
  if (tgArtCache.imagePending[url]) return tgArtCache.imagePending[url];
  const task = tgLoadImage(url).then((img) => {
    if (img) tgArtCache.images[url] = img;
    return img;
  }).finally(() => {
    if (tgArtCache.imagePending[url] === task) delete tgArtCache.imagePending[url];
  });
  tgArtCache.imagePending[url] = task;
  return task;
}

/**
 * 按动作加载图集：从 atlas.json 的 actions[action] 取 frames/fps/loop，
 * 只加载这些帧引用的页图（frames[].page → meta.pages[].image）；
 * anchor 优先用动作自带的，实际图集里 anchor 在顶层（meta.anchor），没有就沿用顶层。
 * 缺这个动作回退 idle；每个动作只加载一次（按动作缓存），失败返回 null（不缓存失败，可重试）。
 */
async function tgLoadActionAtlas(name) {
  const requested = typeof name === 'string' && name ? name : 'idle';
  const meta = await tgLoadAtlasMeta();
  if (!meta) return null;
  const actions = meta.actions && typeof meta.actions === 'object' && !Array.isArray(meta.actions) ? meta.actions : {};
  const usable = (n) => {
    const a = actions[n];
    return a && Array.isArray(a.frames) && a.frames.length ? a : null;
  };
  const resolved = usable(requested) ? requested : (usable('idle') ? 'idle' : '');
  if (!resolved) return null;
  if (tgArtCache.atlases[resolved]) return tgArtCache.atlases[resolved];
  if (tgArtCache.atlasPending[resolved]) return tgArtCache.atlasPending[resolved];
  const action = actions[resolved];
  const pageList = Array.isArray(meta.pages) ? meta.pages : [];
  const task = (async () => {
    try {
      const pageIds = [];
      for (const f of action.frames) {
        if (f && f.page && pageIds.indexOf(f.page) < 0) pageIds.push(f.page);
      }
      const pages = {};
      for (const id of pageIds) {
        const pageMeta = pageList.find((p) => p && p.id === id);
        if (!pageMeta || !pageMeta.image) continue;
        pages[id] = await tgLoadAtlasPage(pageMeta);
      }
      const anchor = Array.isArray(action.anchor) && action.anchor.length >= 2
        ? action.anchor
        : (Array.isArray(meta.anchor) ? meta.anchor : [0, 0]);
      const atlas = {
        action: resolved,
        requested,
        frames: action.frames,
        pages,
        anchor,
        fps: Number(action.fps) > 0 ? Number(action.fps) : 24,
        loop: action.loop === 'pingpong' || action.loop === false ? action.loop : 'cycle',
      };
      tgArtCache.atlases[resolved] = atlas;
      return atlas;
    } catch (_) {
      return null;
    }
  })().finally(() => {
    if (tgArtCache.atlasPending[resolved] === task) delete tgArtCache.atlasPending[resolved];
  });
  tgArtCache.atlasPending[resolved] = task;
  return task;
}

/** contain 适配：把 760×560 场景放进容器，返回画布内的场景矩形（CSS px）。 */
function tgFitRect(w, h) {
  const s = Math.min(w / TG_STAGE_W, h / TG_STAGE_H);
  const dw = TG_STAGE_W * s;
  const dh = TG_STAGE_H * s;
  return { left: (w - dw) / 2, top: (h - dh) / 2, w: dw, h: dh, scale: s };
}

function tgRoundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** 确定性伪随机：同一个种子每帧一致，粒子不会跳。 */
function tgRand(seed) {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}


// 可交互物件的包围盒（场景坐标 760×560），用来从底图上裁出「那件东西」。
// 注意这里只是裁剪框，不是高亮形状：真正发光的是裁出来的像素本身（见 tgMakeGlow）。
const TG_GLOW = Object.freeze({
  yard: [
    { id: 'door', x: 528, y: 286, w: 62, h: 114, i: 0 },
    { id: 'gate', x: 228, y: 466, w: 124, h: 54, i: 1 },
    { id: 'pond', x: 78, y: 396, w: 180, h: 86, i: 2 },
    { id: 'tree', x: 16, y: 132, w: 168, h: 232, i: 3 },
  ],
  room: [
    { id: 'door', x: 26, y: 146, w: 70, h: 226, i: 0 },
    { id: 'map', x: 378, y: 316, w: 94, h: 40, i: 1 },
    { id: 'passport', x: 477, y: 313, w: 34, h: 26, i: 2 },
    { id: 'bag', x: 74, y: 404, w: 130, h: 106, i: 3 },
    { id: 'photo', x: 268, y: 176, w: 208, h: 76, i: 4 },
  ],
  train: [
    { id: 'envelope', x: 232, y: 340, w: 88, h: 54, i: 1 },
  ],
});

/**
 * 为每个可交互物件预烘一张「发光贴片」：裁下那块像素，用椭圆渐变把边缘羽化掉。
 * 之后每帧只要 drawImage + globalAlpha，开销可以忽略；换美术也不用改形状。
 */
function tgMakeGlow(art, place) {
  if (art.glowReady || !art.bg) return;
  const bg = art.bg;
  const sx = bg.naturalWidth / TG_STAGE_W;
  const sy = bg.naturalHeight / TG_STAGE_H;
  art.glow = (TG_GLOW[place] || []).map((g) => {
    const pad = 16;
    const x = Math.max(0, g.x - pad);
    const y = Math.max(0, g.y - pad);
    const w = Math.max(8, Math.min(TG_STAGE_W - x, g.w + pad * 2));
    const h = Math.max(8, Math.min(TG_STAGE_H - y, g.h + pad * 2));
    const c = document.createElement('canvas');
    c.width = Math.round(w);
    c.height = Math.round(h);
    const cx = c.getContext('2d');
    if (!cx) return null;
    cx.drawImage(bg, x * sx, y * sy, w * sx, h * sy, 0, 0, w, h);
    // 羽化：destination-in 一个椭圆渐变，边缘自然消失，不会出现硬框
    cx.globalCompositeOperation = 'destination-in';
    cx.save();
    // 把单位圆映射到整块贴片：椭圆渐变恰好贴住四条边，边缘才不会有直边
    cx.translate(c.width / 2, c.height / 2);
    cx.scale(c.width / 2, c.height / 2);
    const grad = cx.createRadialGradient(0, 0, 0, 0, 0, 1);
    grad.addColorStop(0, 'rgba(0,0,0,1)');
    grad.addColorStop(0.62, 'rgba(0,0,0,0.92)');
    grad.addColorStop(0.86, 'rgba(0,0,0,0.35)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    cx.fillStyle = grad;
    cx.fillRect(-1, -1, 2, 2);
    cx.restore();
    return { id: g.id, i: g.i, canvas: c, x, y, w: c.width, h: c.height };
  }).filter(Boolean);
  art.glowReady = true;
}

/**
 * 物件高亮：把发光贴片以 lighter 叠回原位——亮起来的是物件本身。
 * 静止时极轻的呼吸（像有光在它身上流动）；hover 时明显加亮并冒星点。
 * 进场 2.6 秒做一次错峰点亮，告诉玩家「这几件东西能点」。
 */
function tgDrawGlow(ctx, place, art, t, hoverId, reduced, intro, active) {
  const allow = Array.isArray(active) ? active : null;
  // 只给「当前真的可点」的物件发光：以前按固定表画，没到点的信封也在发光，点了却没反应。
  const list = (art.glow || []).filter((g) => !allow || allow.indexOf(g.id) >= 0);
  for (const s of list) {
    const hot = s.id === hoverId;
    const wave = intro > 0 ? Math.max(0, 1 - Math.abs(intro - s.i * 0.16) * 2.4) : 0;
    const breath = reduced ? 0 : (Math.sin(t / 1600 + s.i * 0.9) * 0.5 + 0.5);
    const a = (hot ? 0.62 : 0.17 + breath * 0.08) + wave * 0.34;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = Math.min(0.85, a);
    ctx.drawImage(s.canvas, s.x, s.y, s.w, s.h);
    ctx.restore();

    if (reduced) continue;
    const n = hot ? 5 : 2;
    for (let k = 0; k < n; k++) {
      const seed = s.i * 7 + k * 3 + 1;
      const cyc = 2600 + tgRand(seed) * 2200;
      const ph = ((t / cyc) + tgRand(seed * 3)) % 1;
      const x = s.x + s.w * (0.25 + tgRand(seed * 5) * 0.5) + Math.sin(ph * 6 + seed) * 3;
      const y = s.y + s.h * (0.25 + tgRand(seed * 7) * 0.5) - ph * 16;
      const alpha = (hot ? 0.9 : 0.45) * Math.sin(ph * Math.PI);
      if (alpha <= 0.02) continue;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = '#fff6d8';
      ctx.beginPath();
      ctx.arc(x, y, hot ? 1.8 : 1.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
}

/** 屏幕坐标 → 场景坐标（tgPaint 的镜头变换的逆：zoom + 呼吸漂移都反算掉）。 */
function tgScreenToScene(cssX, cssY, cssW, cssH, t, reduced) {
  const fit = tgFitRect(cssW, cssH);
  const drift = reduced ? 0 : 1;
  const camX = Math.sin(t / 9000) * 6 * drift;
  const camY = Math.sin(t / 12000) * 3.5 * drift;
  const zoom = 1.035 + (reduced ? 0 : Math.sin(t / 15000) * 0.008);
  const sx = (cssX - fit.left) / fit.scale;
  const sy = (cssY - fit.top) / fit.scale;
  return {
    x: TG_STAGE_W / 2 + (sx - TG_STAGE_W / 2) / zoom - camX,
    y: TG_STAGE_H / 2 + (sy - TG_STAGE_H / 2) / zoom - camY,
  };
}

/**
 * 命中测试：直接用物件的包围盒（就是发光贴片那块），留 8px 宽容。
 * 同一条判定同时服务「悬停高亮」和「点击」——看到发光的地方一定点得中。
 */
function tgHitTest(place, sx, sy, active) {
  const allow = Array.isArray(active) ? active : null;
  const list = (TG_GLOW[place] || []).concat([{ id: 'shark', ...tgPigBox(place) }])
    .filter((g) => !allow || allow.indexOf(g.id) >= 0);
  let best = '';
  let bestScore = Infinity;
  for (const g of list) {
    const pad = Math.max(6, Math.min(14, Math.min(g.w, g.h) * 0.34));
    const dx = Math.abs(sx - (g.x + g.w / 2));
    const dy = Math.abs(sy - (g.y + g.h / 2));
    if (dx > g.w / 2 + pad || dy > g.h / 2 + pad) continue;
    // 椭圆归一化距离：越靠近物件中心越优先，重叠区域不会打架
    const score = (dx / (g.w / 2 + pad)) ** 2 + (dy / (g.h / 2 + pad)) ** 2;
    if (score < bestScore) { bestScore = score; best = g.id; }
  }
  if (best) return best;
  const st = place === 'city' ? TG_CITY_STAND : (TG_STAND[place] || TG_STAND.yard);
  if (Math.hypot((sx - st.x) / 1.15, sy - (st.y - 56)) < 66) return 'shark';
  return '';
}

/**
 * 物件在场景里的中心与尺寸（百分比）。DOM 标签就挂在物件上沿，
 * 尺寸跟着物件走——护照这种小东西的标签才不会飘到半空中。
 */
/** 猪的命中框（场景坐标）。它不在发光表里：猪本来就一直在那儿，不需要发光来提示。 */
function tgPigBox(place) {
  const st = place === 'city' ? TG_CITY_STAND : (TG_STAND[place] || TG_STAND.yard);
  const w = 120;
  const h = 150;
  return { x: st.x - w / 2, y: st.y - h + 6, w, h };
}

function tgHotBox(place, id) {
  if (id === 'shark') {
    const st = place === 'city' ? TG_CITY_STAND : (TG_STAND[place] || TG_STAND.yard);
    const w = 120;
    const h = 150;
    return {
      cx: (st.x / TG_STAGE_W) * 100,
      cy: ((st.y - h / 2 + 6) / TG_STAGE_H) * 100,
      w: (w / TG_STAGE_W) * 100,
      h: (h / TG_STAGE_H) * 100,
    };
  }
  const g = (TG_GLOW[place] || []).find((x) => x.id === id);
  if (!g) return { cx: 50, cy: 50, w: 10, h: 10 };
  return {
    cx: ((g.x + g.w / 2) / TG_STAGE_W) * 100,
    cy: ((g.y + g.h / 2) / TG_STAGE_H) * 100,
    w: (g.w / TG_STAGE_W) * 100,
    h: (g.h / TG_STAGE_H) * 100,
  };
}

// 树冠上三个苹果位（场景坐标）。熟了才画，所以"长出来"是真的长出来。
const TG_FRUIT = Object.freeze([
  { x: 108, y: 214 }, { x: 186, y: 162 }, { x: 224, y: 210 },
]);

function tgDrawApples(ctx, place, count, t, reduced) {
  if (place !== 'yard' || !count) return;
  for (let i = 0; i < Math.min(count, TG_FRUIT.length); i++) {
    const f = TG_FRUIT[i];
    const sway = reduced ? 0 : Math.sin(t / 1400 + i * 1.3) * 1.6;
    ctx.save();
    ctx.translate(f.x + sway, f.y);
    ctx.fillStyle = 'rgba(90,60,40,.22)';
    ctx.beginPath();
    ctx.ellipse(1, 3, 6.5, 6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#e2564a';
    ctx.strokeStyle = '#8a3b2f';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(0, 0, 5.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = '#6b4a2f';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(0, -5);
    ctx.lineTo(1.8, -9);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.75)';
    ctx.beginPath();
    ctx.arc(-1.8, -1.6, 1.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

/**
 * 动作帧下标：默认循环（cycle），也尊重图集里的 loop（pingpong / false 停末帧）。
 * elapsed 是「这个动作开播以来」的毫秒数——换动作/重播时从 0 起算。
 */
function tgAtlasFrameIndex(atlas, elapsed) {
  const frames = atlas && Array.isArray(atlas.frames) ? atlas.frames : [];
  const n = frames.length;
  if (!n) return -1;
  const fps = Number(atlas.fps) > 0 ? Number(atlas.fps) : 24;
  const t = Math.max(0, Number(elapsed) || 0);
  const step = Math.floor((t / 1000) * fps);
  if (atlas.loop === 'pingpong' && n > 1) {
    const period = 2 * n - 2;
    const p = ((step % period) + period) % period;
    return p < n ? p : period - p;
  }
  if (atlas.loop === false) return Math.min(step, n - 1);
  return ((step % n) + n) % n;
}

/** 角色：真实图集当前动作帧（idle / react / hop …），按 anchor 落地。 */
function tgDrawPig(ctx, art, stand, t, actionElapsed) {
  const atlas = art.atlas;
  if (!atlas || !atlas.frames.length) return;
  const i = tgAtlasFrameIndex(atlas, typeof actionElapsed === 'number' ? actionElapsed : t);
  if (i < 0) return;
  const f = atlas.frames[i];
  const page = atlas.pages[f.page];
  if (!page) return;
  const s = stand.s;
  const rect = f.rect;
  const off = f.off;
  // 图集约定（见 84-runtime computeBounds）：off 是「锚点 - 源帧左上角」，
  // 所以帧左上角相对锚点 = -off。把锚点对到场景里的落地点即可。
  const dx = stand.x - off[0] * s;
  const dy = stand.y - off[1] * s;
  ctx.save();
  // 落地影：跟着 idle 的呼吸轻微缩放，让角色感觉「压在地上」
  const breathe = 1 + Math.sin(t / 900) * 0.03;
  ctx.globalAlpha = 0.24;
  ctx.fillStyle = '#4a5f33';
  ctx.beginPath();
  ctx.ellipse(stand.x, stand.y - 2, 44 * s * 1.9 * breathe, 9 * s * 1.9, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.drawImage(page, rect[0], rect[1], rect[2], rect[3], dx, dy, rect[2] * s, rect[3] * s);
  ctx.restore();
}

/** 氛围粒子：按场景给不同的「活气」，全部确定性生成 + 时间驱动。 */
function tgDrawParticles(ctx, place, t, reduced) {
  if (reduced) return;
  if (place === 'yard') {
    // 炊烟
    ctx.save();
    for (let i = 0; i < 5; i++) {
      const p = ((t / 2600) + i * 0.2) % 1;
      ctx.globalAlpha = (1 - p) * 0.34;
      ctx.fillStyle = '#fffaf0';
      ctx.beginPath();
      ctx.ellipse(702 + Math.sin(p * 6 + i) * 8, 96 - p * 62, 7 + p * 7, 6 + p * 5, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // 落叶
    for (let i = 0; i < 7; i++) {
      const seed = i + 1;
      const speed = 2600 + tgRand(seed) * 2200;
      const p = ((t / speed) + tgRand(seed * 3)) % 1;
      const x = 40 + tgRand(seed * 5) * 520 + Math.sin(p * 8 + i) * 22;
      const y = -20 + p * 520;
      ctx.globalAlpha = 0.75 * (1 - Math.abs(p - 0.5) * 1.2);
      ctx.fillStyle = i % 2 ? '#b6c46a' : '#d7a463';
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(p * 7 + i);
      ctx.beginPath();
      ctx.ellipse(0, 0, 6, 3, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  } else if (place === 'room') {
    // 光柱里的浮尘
    ctx.save();
    for (let i = 0; i < 16; i++) {
      const seed = i + 11;
      const p = ((t / (5200 + tgRand(seed) * 3800)) + tgRand(seed * 7)) % 1;
      const x = 486 + tgRand(seed * 3) * 232 + Math.sin(t / 2400 + i) * 10;
      const y = 110 + p * 330;
      ctx.globalAlpha = 0.34 * (1 - Math.abs(p - 0.5) * 1.5);
      ctx.fillStyle = '#fff6d2';
      ctx.beginPath();
      ctx.arc(x, y, 1.6 + tgRand(seed) * 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  } else if (place === 'train') {
    // 掠过车厢的光带：火车跑的「速度感」
    ctx.save();
    for (let i = 0; i < 3; i++) {
      const p = ((t / 3400) + i * 0.33) % 1;
      ctx.globalAlpha = 0.12 * Math.sin(p * Math.PI);
      ctx.fillStyle = '#fff3c8';
      ctx.beginPath();
      ctx.moveTo(-60 + p * 900, 70);
      ctx.lineTo(-10 + p * 900, 70);
      ctx.lineTo(-70 + p * 900, 300);
      ctx.lineTo(-120 + p * 900, 300);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }
}

/** 画一帧。t 是毫秒（从组件挂载起算）。 */
function tgPaint(ctx, cssW, cssH, place, art, t, reduced, hoverId, intro, apples, active) {
  const dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
  const bw = Math.max(1, Math.round(cssW * dpr));
  const bh = Math.max(1, Math.round(cssH * dpr));
  if (ctx.canvas.width !== bw || ctx.canvas.height !== bh) {
    ctx.canvas.width = bw;
    ctx.canvas.height = bh;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);
  // 画布外的留边用场景底色，避免黑边
  ctx.fillStyle = '#f6e7c8';
  ctx.fillRect(0, 0, cssW, cssH);

  const fit = tgFitRect(cssW, cssH);
  ctx.save();
  ctx.translate(fit.left, fit.top);
  ctx.scale(fit.scale, fit.scale);

  // 镜头：极慢的呼吸式推拉，画面不会「死」
  const drift = reduced ? 0 : 1;
  const camX = Math.sin(t / 9000) * 6 * drift;
  const camY = Math.sin(t / 12000) * 3.5 * drift;
  const zoom = 1.035 + (reduced ? 0 : Math.sin(t / 15000) * 0.008);
  ctx.translate(TG_STAGE_W / 2, TG_STAGE_H / 2);
  ctx.scale(zoom, zoom);
  ctx.translate(-TG_STAGE_W / 2 + camX, -TG_STAGE_H / 2 + camY);

  // 1) 窗外层（火车专属）：先画风景，再让背景板挖空处透出来
  if (place === 'train' && art.view) {
    ctx.save();
    tgRoundRect(ctx, 92, 70, 576, 226, 18);
    ctx.clip();
    ctx.fillStyle = '#ffe3b0';
    ctx.fillRect(92, 70, 576, 226);
    const scroll = reduced ? 0 : ((t / 1000) * TG_VIEW_SPEED) % TG_STAGE_W;
    tgDrawView(ctx, art.view, scroll, 80, 70, 600, 226);
    ctx.restore();
  }

  // 2) 背景板
  if (art.bg) ctx.drawImage(art.bg, 0, 0, TG_STAGE_W, TG_STAGE_H);
  else {
    ctx.fillStyle = '#e9d9b8';
    ctx.fillRect(0, 0, TG_STAGE_W, TG_STAGE_H);
  }

  // 3) 物件高亮（画在角色之前：角色会挡在发光物件前面，层次才对）
  tgMakeGlow(art, place);
  tgDrawGlow(ctx, place, art, t, hoverId || '', reduced, intro || 0, active);

  // 4) 树上的苹果（熟了才有）
  tgDrawApples(ctx, place, apples || 0, t, reduced);

  // 5) 角色：动作帧从「这个动作开播」的时刻起算（换动作/actionKey 重播时归零）；
  //    镜头/粒子仍按挂载以来的 t 走，所以重播动作不会重置背景、粒子与热点。
  const actionOffset = Number(art && art.actionOffset) || 0;
  const actionElapsed = Math.max(0, t - actionOffset);
  tgDrawPig(ctx, art, place === 'city' ? TG_CITY_STAND : (TG_STAND[place] || TG_STAND.yard), t, actionElapsed);

  // 6) 粒子
  tgDrawParticles(ctx, place, t, reduced);

  // 7) 压角：把注意力收回画面中心
  const g = ctx.createRadialGradient(TG_STAGE_W / 2, TG_STAGE_H * 0.44, TG_STAGE_H * 0.42, TG_STAGE_W / 2, TG_STAGE_H * 0.5, TG_STAGE_H * 0.95);
  g.addColorStop(0, 'rgba(63,74,44,0)');
  g.addColorStop(1, 'rgba(63,74,44,0.22)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, TG_STAGE_W, TG_STAGE_H);

  ctx.restore();
}

/**
 * 旅行舞台组件：canvas 铺满场景区，按 contain 适配；子节点（热区）放在与画面完全重合的层里，
 * 所以热区用 0–100 的场景百分比定位即可，不会因为面板尺寸变化而错位。
 *
 * 可选 props（都不传时与旧行为一致：循环 idle 图集）：
 *   action    'idle'（默认）| 'react' | 'hop' | 'shy' | 'celebrate' | 'lookup' | 'wait' | 'eat' …
 *             缺这个动作时自动回退 idle；对 room/yard/train/city 都生效。
 *   actionKey 数字/字符串；变化时同一动作从第 0 帧重播（父组件重复摸猪时递增即可）。
 */
function TgStage(props) {
  const place = props.place || 'yard';
  const actionName = typeof props.action === 'string' && props.action.trim() ? props.action.trim() : 'idle';
  const actionKey = props.actionKey == null ? '' : String(props.actionKey);
  const hostRef = React.useRef(null);
  const canvasRef = React.useRef(null);
  const [box, setBox] = React.useState(null);
  const artRef = React.useRef(null);
  const atlasRef = React.useRef(null);          // 最近一次加载成功的动作图集
  const actionStartRef = React.useRef(Date.now()); // 当前动作开播时刻（epoch ms）
  const actionSeqRef = React.useRef(0);         // 丢弃过期的异步加载结果
  const wantedActionRef = React.useRef(actionName); // 最新请求的动作（场景/动作加载竞态时挑对齐的图集）
  wantedActionRef.current = actionName;
  const mountT0Ref = React.useRef(0);           // 渲染循环的 t0（art.actionOffset 基准）
  const drawOnceRef = React.useRef(null);       // 静态档/动作就绪时的单帧重绘
  const hoverRef = React.useRef('');
  const applesRef = React.useRef(0);
  applesRef.current = Number(props.apples) || 0;
  const cityPhotoRef = React.useRef('');
  cityPhotoRef.current = typeof props.cityPhoto === 'string' ? props.cityPhoto : '';
  const activeRef = React.useRef([]);
  // 传进来的必须是 id 数组；传错（元素/函数/undefined）时退回「不过滤」，宁可发光略多也不能整块面板崩掉。
  activeRef.current = Array.isArray(props.active) ? props.active : null;
  const cbRef = React.useRef({});
  cbRef.current = { onHot: props.onHot, onActivate: props.onActivate };

  // 尺寸观察：容器变化 → 重新算 contain 矩形
  React.useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return undefined;
    const measure = () => {
      const w = host.clientWidth || 0;
      const h = host.clientHeight || 0;
      if (!w || !h) return;
      const fit = tgFitRect(w, h);
      setBox((old) => {
        if (old && Math.abs(old.left - fit.left) < 0.5 && Math.abs(old.top - fit.top) < 0.5
          && Math.abs(old.w - fit.w) < 0.5 && Math.abs(old.h - fit.h) < 0.5) return old;
        return fit;
      });
    };
    measure();
    let ro = null;
    if (typeof ResizeObserver === 'function') {
      ro = new ResizeObserver(measure);
      ro.observe(host);
    }
    if (typeof window !== 'undefined') window.addEventListener('resize', measure);
    return () => {
      if (ro) ro.disconnect();
      if (typeof window !== 'undefined') window.removeEventListener('resize', measure);
    };
  }, []);

  // 动作图集：action / actionKey 变化时按动作加载（按动作缓存），加载完成后
  // 让该动作从第 0 帧开始循环；actionKey 变化即重播同一动作。
  React.useEffect(() => {
    const seq = ++actionSeqRef.current;
    let live = true;
    tgLoadActionAtlas(actionName).then((atlas) => {
      if (!live || seq !== actionSeqRef.current || !atlas) return;
      atlasRef.current = atlas;
      actionStartRef.current = Date.now();
      const art = artRef.current;
      if (!art) return; // 场景底图还在加载：场景就绪时会取用最新 atlasRef 并从第 0 帧开播
      art.atlas = atlas;
      art.actionOffset = Math.max(0, actionStartRef.current - mountT0Ref.current);
      if (drawOnceRef.current) drawOnceRef.current();
    });
    return () => { live = false; };
  }, [actionName, actionKey]);

  // 渲染循环：资产载入后启动；页面不可见时暂停，回来接着跑（不重置时间轴）
  React.useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas || typeof canvas.getContext !== 'function') return undefined;
    let ctx = null;
    try { ctx = canvas.getContext('2d'); } catch (_) { ctx = null; }
    if (!ctx) return undefined;

    const reduced = typeof window !== 'undefined' && window.matchMedia
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const loop = { raf: 0, stop: false, t0: Date.now() };
    mountT0Ref.current = loop.t0;
    artRef.current = null;

    const paintNow = () => {
      const w = host.clientWidth || 0;
      const h = host.clientHeight || 0;
      if (w && h && artRef.current) {
        const elapsed = Date.now() - loop.t0;
        // 进场 3.6 秒内做一次错峰点亮（intro 用秒表示），之后归零
        const intro = elapsed < 3600 ? elapsed / 1000 : 0;
        tgPaint(ctx, w, h, place, artRef.current, elapsed, reduced, hoverRef.current, intro, applesRef.current, activeRef.current);
      }
    };
    drawOnceRef.current = paintNow;
    const step = () => {
      if (loop.stop) return;
      paintNow();
      if (reduced) return; // 静态档：只画一帧
      loop.raf = window.requestAnimationFrame(step);
    };

    tgLoadScene(place, cityPhotoRef.current, actionName).then((scene) => {
      if (loop.stop) return;
      const art = { bg: scene && scene.bg ? scene.bg : null };
      // 场景加载期间 action 可能又变了：优先选「最新请求的动作」对应的图集；
      // 都没对上时先用现有图集兜底，等最新动作加载完成再替换（角色不会消失）。
      const wanted = wantedActionRef.current;
      const loaded = scene && scene.atlas ? scene.atlas : null;
      let atlas = null;
      if (loaded && loaded.requested === wanted) atlas = loaded;
      else if (atlasRef.current && atlasRef.current.requested === wanted) atlas = atlasRef.current;
      else atlas = atlasRef.current || loaded;
      if (atlas) art.atlas = atlas;
      // 场景就绪这一刻算当前动作的开播起点：新场景/新动作都从第 0 帧开始
      actionStartRef.current = Date.now();
      art.actionOffset = Math.max(0, actionStartRef.current - loop.t0);
      artRef.current = art;
      step();
    });

    const onVis = () => {
      if (loop.stop || reduced) return;
      if (document.hidden) {
        if (loop.raf) { window.cancelAnimationFrame(loop.raf); loop.raf = 0; }
      } else if (!loop.raf) {
        loop.raf = window.requestAnimationFrame(step);
      }
    };
    document.addEventListener('visibilitychange', onVis);

    // 指针：命中测试在场景坐标里做（和发光贴片同一套包围盒），不依赖 DOM 热区。
    const atScene = (ev) => {
      const r = canvas.getBoundingClientRect();
      return tgScreenToScene(ev.clientX - r.left, ev.clientY - r.top, r.width, r.height, Date.now() - loop.t0, reduced);
    };
    const setHover = (id) => {
      if (id === hoverRef.current) return;
      hoverRef.current = id;
      canvas.style.cursor = id ? 'pointer' : 'default';
      if (cbRef.current.onHot) cbRef.current.onHot(id);
    };
    const onPointerMove = (ev) => {
      const p = atScene(ev);
      setHover(tgHitTest(place, p.x, p.y, activeRef.current));
    };
    const onPointerDown = (ev) => {
      const p = atScene(ev);
      const id = tgHitTest(place, p.x, p.y, activeRef.current);
      if (id) {
        // 按下就锁住指针，避免在物件边缘按下、移出后抬起导致 click 丢掉
        try { host.setPointerCapture(ev.pointerId); } catch (_) { /* 捕获失败仍可继续 */ }
      }
    };
    const onPointerUp = (ev) => {
      const p = atScene(ev);
      const id = tgHitTest(place, p.x, p.y, activeRef.current);
      try { host.releasePointerCapture(ev.pointerId); } catch (_) { /* 已释放 */ }
      setHover(id); // 松开时若已移出物件，顺手把悬停清掉
      if (id && cbRef.current.onActivate) cbRef.current.onActivate(id);
    };
    const onPointerLeave = () => { setHover(''); };
    // 监听挂在 wrap 上：命中测试在场景坐标里做，不依赖"事件恰好落在 canvas 上"。
    host.addEventListener('pointermove', onPointerMove);
    host.addEventListener('pointerdown', onPointerDown);
    host.addEventListener('pointerup', onPointerUp);
    host.addEventListener('pointerleave', onPointerLeave);

    return () => {
      loop.stop = true;
      if (loop.raf) window.cancelAnimationFrame(loop.raf);
      if (drawOnceRef.current === paintNow) drawOnceRef.current = null;
      artRef.current = null;
      document.removeEventListener('visibilitychange', onVis);
      host.removeEventListener('pointermove', onPointerMove);
      host.removeEventListener('pointerdown', onPointerDown);
      host.removeEventListener('pointerup', onPointerUp);
      host.removeEventListener('pointerleave', onPointerLeave);
    };
  }, [place]);

  return h('div', { ref: hostRef, className: 'tg-stagewrap' },
    h('canvas', { ref: canvasRef, className: 'tg-art tg-stage-canvas', 'aria-hidden': 'true' }),
    box ? h('div', {
      className: 'tg-hots',
      style: { left: box.left + 'px', top: box.top + 'px', width: box.w + 'px', height: box.h + 'px' },
    }, props.children) : null,
  );
}
/* ══════════════════ Travel Map：真经纬度世界地图 + 洲级缩放 ══════════════════ */
// 为什么是组件：地图有缩放、选中、路线三层状态，塞在 TravelGame 里会继续膨胀。
// 坐标来自服务端（travel.atlas.cities[].x/y），和烘焙好的底图共用同一套投影，
// 所以针脚永远落在海岸线的正确位置——客户端不复制任何经纬度数据。
function TravelMap(props) {
  const cities = Array.isArray(props.cities) ? props.cities : [];
  const continents = Array.isArray(props.continents) ? props.continents : [];
  const dest = props.dest || '';
  const via = Array.isArray(props.via) ? props.via : [];
  const [zoomKey, setZoomKey] = React.useState(props.defaultZoom || '');
  const [sel, setSel] = React.useState(dest || '');
  const [peek, setPeek] = React.useState('');

  const selCity = cities.find((c) => c.id === sel) || null;
  const shown = zoomKey ? cities.filter((c) => c.continent === zoomKey) : cities;

  // 世界视图按格子聚合：一个格子里超过 3 座城就折叠成一个带数字的点。
  // 不然欧洲/东亚那一片会糊成一团——这是地图类 UI 的标准做法。
  const clusters = React.useMemo(() => {
    if (zoomKey) return null;
    const cellX = 0.045;
    const cellY = 0.06;
    const groups = new Map();
    for (const c of cities) {
      const key = Math.floor(c.x / cellX) + ':' + Math.floor(c.y / cellY);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(c);
    }
    const out = [];
    for (const [key, list] of groups) {
      if (list.length > 3) {
        const x = list.reduce((s, c) => s + c.x, 0) / list.length;
        const y = list.reduce((s, c) => s + c.y, 0) / list.length;
        const tally = {};
        for (const c of list) tally[c.continent] = (tally[c.continent] || 0) + 1;
        const top = Object.keys(tally).sort((a, b) => tally[b] - tally[a])[0];
        out.push({ id: 'cluster-' + key, x, y, n: list.length, continent: top, cities: list });
      } else {
        for (const c of list) out.push({ id: c.id, x: c.x, y: c.y, city: c });
      }
    }
    return out;
  }, [cities, zoomKey]);

  // 缩放：把该洲的城市包围盒放到画面中心（transform-origin 0 0，用百分比位移）
  const view = (() => {
    if (!zoomKey || !shown.length) return { s: 1, tx: 0, ty: 0 };
    let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
    for (const c of shown) {
      x0 = Math.min(x0, c.x); x1 = Math.max(x1, c.x);
      y0 = Math.min(y0, c.y); y1 = Math.max(y1, c.y);
    }
    const w = Math.max(0.04, x1 - x0);
    const h = Math.max(0.04, y1 - y0);
    const s = Math.max(1, Math.min(3.4, 0.86 / Math.max(w, h)));
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    return { s, tx: (0.5 - cx * s) * 100, ty: (0.5 - cy * s) * 100 };
  })();

  const pinClass = (c) => {
    let cls = 'tgm-pin';
    if (c.locked) cls += ' locked';
    if (c.deep) cls += ' deep';
    if (c.id === dest) cls += ' dest';
    if (via.indexOf(c.id) >= 0) cls += ' via';
    if (c.id === sel) cls += ' sel';
    if (c.stamp) cls += ' stamp';
    return cls;
  };

  return h('div', { className: 'tgm' },
    h('div', { className: 'tgm-head' },
      h('b', { className: 'tgm-title' }, '🗺️ 世界地图'),
      h('div', { className: 'tgm-chips' },
        h('button', {
          type: 'button',
          className: 'tgm-chip' + (zoomKey ? '' : ' on'),
          onClick: () => setZoomKey(''),
        }, '全世界'),
        continents.map((c) => h('button', {
          key: c.key,
          type: 'button',
          className: 'tgm-chip' + (zoomKey === c.key ? ' on' : ''),
          onClick: () => setZoomKey(zoomKey === c.key ? '' : c.key),
        }, c.label + ' ' + c.stamps + '/' + c.total)),
      ),
    ),
    h('div', { className: 'tgm-stage' },
      h('div', {
        className: 'tgm-inner',
        style: { transform: 'translate(' + view.tx + '%,' + view.ty + '%) scale(' + view.s + ')', '--tgm-inv': Math.max(0.6, 1 / view.s).toFixed(3) },
      },
        h('img', { className: 'tgm-img', src: API + '/travel/art/map-world.jpg?v=2', alt: '', draggable: false }),
        // 路线：经由 → 目的地，虚线
        h('svg', { className: 'tgm-route', viewBox: '0 0 100 100', preserveAspectRatio: 'none', 'aria-hidden': 'true' },
          (() => {
            const pts = (via.length ? via : []).map((id) => cities.find((c) => c.id === id)).filter(Boolean);
            const last = cities.find((c) => c.id === (dest || sel));
            if (!last) return null;
            const seq = pts.concat([last]);
            if (seq.length < 2) return null;
            const d = seq.map((c, i) => (i ? 'L' : 'M') + (c.x * 100).toFixed(2) + ' ' + (c.y * 100).toFixed(2)).join(' ');
            return h('path', { d, className: 'tgm-route-line' });
          })(),
        ),
        clusters
          ? clusters.map((k) => (k.city
            ? h('button', {
                key: k.id,
                type: 'button',
                className: pinClass(k.city),
                style: { left: (k.x * 100) + '%', top: (k.y * 100) + '%' },
                title: k.city.name,
                onMouseEnter: () => setPeek(k.city.id),
                onMouseLeave: () => setPeek(''),
                onClick: () => setSel(k.city.id),
              }, peek === k.city.id || k.city.id === sel ? h('span', { className: 'tgm-pin-name' }, k.city.name) : null)
            : h('button', {
                key: k.id,
                type: 'button',
                className: 'tgm-cluster',
                style: { left: (k.x * 100) + '%', top: (k.y * 100) + '%' },
                title: k.n + ' 座城市（点一下放大）',
                onClick: () => setZoomKey(k.continent || ''),
              }, String(k.n))))
          : cities.map((c) => h('button', {
              key: c.id,
              type: 'button',
              className: pinClass(c),
              style: { left: (c.x * 100) + '%', top: (c.y * 100) + '%' },
              title: c.name + (c.locked ? '（未解锁）' : ''),
              onMouseEnter: () => setPeek(c.id),
              onMouseLeave: () => setPeek(''),
              onClick: () => setSel(c.id),
            },
              peek === c.id || c.id === sel ? h('span', { className: 'tgm-pin-name' }, c.name) : null,
            )),
      ),
      h('div', { className: 'tgm-compass', 'aria-hidden': 'true' }, 'N'),
      h('div', { className: 'tgm-legend', 'aria-hidden': 'true' },
        h('i', { className: 'tgm-dot' }), '城市',
        h('i', { className: 'tgm-dot deep' }), '深度',
        h('i', { className: 'tgm-dot stamp' }), '去过',
        h('i', { className: 'tgm-dot locked' }), '未解锁',
      ),
    ),
    h('div', { className: 'tgm-foot' },
      selCity
        ? h(React.Fragment, null,
            h('div', { className: 'tgm-info' },
              h('b', null, selCity.name),
              h('small', null, (selCity.country || '') + ' · ' + (selCity.deep ? '深度城市' : '标准城市') + (selCity.locked ? ' · 还没解锁' : '') + ' · ' + selCity.cards + '/' + selCity.total + ' 张卡'),
            ),
            h('div', { className: 'tgm-actions' },
              h('button', {
                type: 'button',
                className: 'tg-tag primary',
                disabled: !!selCity.locked,
                onClick: () => props.onPick && props.onPick(selCity),
              }, selCity.locked ? '还没解锁' : '去这里'),
              selCity.deep ? h('button', {
                type: 'button',
                className: 'tg-tag',
                onClick: () => props.onVia && props.onVia(selCity),
              }, via.indexOf(selCity.id) >= 0 ? '取消经由' : '经由') : null,
              h('button', { type: 'button', className: 'tg-tag', onClick: () => props.onClose && props.onClose() }, '合上地图'),
            ))
        : h('div', { className: 'tgm-info' },
            h('b', null, '点亮的地方都去过了'),
            h('small', null, '点一座城看详情；点上面的洲可以放大。'),
          ),
      !selCity ? h('button', { type: 'button', className: 'tg-tag', onClick: () => props.onClose && props.onClose() }, '合上地图') : null,
    ),
  );
}
// =====================================================================
// 猪猪日记（82-diary.js）：食堂第三个页签，一页一天（docs/DIARY-DESIGN.md §8）
//
// 契约（2026-12-02 冻结，后端按此实现；2026-12-03 增加 firstDay）：
//   /state.diary = { entries: [{ day:'YYYY-MM-DD', style, source, text, at }], today:'YYYY-MM-DD', firstDay:'YYYY-MM-DD' }
//   POST /diary/compose { day } → { ok:true, entry } | { ok:false, reason:'bad-day'|'future-day'|'no-facts' }
//
// 三条硬规矩：
//   1) 打开只停在昨天（今天还没过完，不写）；右翻最多到昨天，左翻最多到 firstDay
//      （最早有事实数据的那天；firstDay 缺失时退回旧的"365 天前"）；
//   2) 一页一天，正文按 text 里的空行/换行分段渲染（一个 block 一段）；text 为空就是空页
//      ——不渲染任何段落节点，也不写任何占位字；
//   3) 翻到没有条目的日子才惰性生成，生成中最多等 1.5 秒；失败也只显示空页，不报错。
//
// 不闪（DIARY-DESIGN §8）：「它正在写…」延迟 400ms 才出现（400ms 内交稿就完全不显示），
// 正文出现时 200ms 淡入；到左边界箭头置灰，且不再发生成请求。
//
// 为什么不走 Panels 里的 act()：act() 会把响应当成整份 /state 覆盖进 st，
// 而 /diary/compose 只返回 { ok, entry }。这里直接 fetch，成功后把 entry 记进本地缓存，
// 下一次 /state 轮询若带上同一天，自然对齐；即使后端还没接上，也不会把面板打空。
// =====================================================================
const DIARY_DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DIARY_MAX_BACK = 365;   // 存档只留 365 天事实，再往前翻也不会写出内容
const DIARY_WRITING_DELAY = 400;   // 请求发出后 400ms 还没回来才显示「它正在写…」

/** 'YYYY-MM-DD' → UTC 零点毫秒；非法（含 2 月 31 日这种被 Date 归一化的）返回 NaN。 */
function diaryDayMs(day) {
  const m = DIARY_DAY_RE.exec(String(day || ''));
  if (!m) return NaN;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return NaN;
  const ms = Date.UTC(y, mo - 1, d);
  // 回环比对：库里若出现 2026-02-31，Date.UTC 会悄悄归一成 3 月 3 日，翻页刻度就会跳。
  return diaryDayFromMs(ms) === m[1] + '-' + m[2] + '-' + m[3] ? ms : NaN;
}

/** UTC 毫秒 → 'YYYY-MM-DD'（按 UTC 取回，和 diaryDayMs 同一套口径）。 */
function diaryDayFromMs(ms) {
  const d = new Date(ms);
  return d.getUTCFullYear() + '-' +
    String(d.getUTCMonth() + 1).padStart(2, '0') + '-' +
    String(d.getUTCDate()).padStart(2, '0');
}

/** 日期前后平移 N 天。day 非法时原样返回，调用方不会拿到 NaN/undefined。 */
function diaryShift(day, delta) {
  const ms = diaryDayMs(day);
  if (!Number.isFinite(ms)) return String(day || '');
  return diaryDayFromMs(ms + Number(delta || 0) * 86400000);
}

/** 状态里的 today；缺失/损坏时退回本机日期，保证页签永远能打开。 */
function diaryTodayOf(diary) {
  const t = diary && typeof diary === 'object' ? String(diary.today || '') : '';
  if (DIARY_DAY_RE.test(t)) return t;
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

/**
 * 左翻边界（DIARY-DESIGN §8）：`Math.max(diary.firstDay, latest - 365)`。
 *   · firstDay 是后端投影的「最早有事实数据的那一天」；
 *   · 缺失/损坏时退回旧行为（固定 365 天前），不会因为后端没升级就翻不动；
 *   · 再兜一层：边界不许晚于昨天（脏存档塞了未来日期时，最多只能看昨天）。
 */
function diaryEarliestOf(diary, latest) {
  const floor = diaryShift(latest, -DIARY_MAX_BACK);
  const raw = diary && typeof diary === 'object' ? String(diary.firstDay || '').trim() : '';
  if (!DIARY_DAY_RE.test(raw) || !Number.isFinite(diaryDayMs(raw))) return floor;
  const first = diaryShift(raw, 0);                       // 原样回环，保证和 latest 同一套字符串口径
  const earliest = first > floor ? first : floor;         // Math.max：ISO 日期串可直接比大小
  return earliest > latest ? latest : earliest;
}

/** 顶部刻度：只有「月/日」，不写年份（12/01）。 */
function diaryTick(day) {
  const m = DIARY_DAY_RE.exec(String(day || ''));
  return m ? m[2] + '/' + m[3] : '';
}

/** /state.diary.entries → { 'YYYY-MM-DD': entry }；坏条目直接跳过，绝不渲染 undefined。 */
function diaryEntryMap(diary) {
  const out = {};
  const list = diary && Array.isArray(diary.entries) ? diary.entries : [];
  for (const e of list) {
    if (!e || typeof e !== 'object') continue;
    const day = String(e.day || '');
    if (!DIARY_DAY_RE.test(day) || !Number.isFinite(diaryDayMs(day))) continue;
    out[day] = e;
  }
  return out;
}

/**
 * 日记页：一页一天。
 * props.st —— /state 快照（只读；本组件不写回父级状态）。
 * 组件自己的 day 只在挂载时取「昨天」：切走再回来是新的挂载，自然回到昨天。
 */
function DiaryPage(props) {
  const st = (props && props.st) || {};
  const diary = st.diary && typeof st.diary === 'object' ? st.diary : {};
  const today = diaryTodayOf(diary);
  const latest = diaryShift(today, -1);                       // 只能翻到昨天
  const earliest = diaryEarliestOf(diary, latest);            // 最早有事实的那一天（缺则 365 天）
  const serverMap = diaryEntryMap(diary);

  const [day, setDay] = useState(latest);
  const [extra, setExtra] = useState({});                     // 本次打开期间生成出来的条目
  const [writing, setWriting] = useState(false);
  const [busy, setBusy] = useState(false);                   // 正在生成（防「空页摸鱼贴纸」闪一下）
  const tried = useRef({});                                   // 生成失败也别每秒重试
  const reqSeq = useRef(0);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  const entryOf = (d) => extra[d] || serverMap[d] || null;

  // 翻到没写过的日子才生成；已有条目直接渲染。最多等 1.5 秒，之后先把「它正在写…」收掉。
  // 到左边界（day < earliest）连请求都不发：tried/本 effect 的守卫已经覆盖，go() 也会先拦一次。
  useEffect(() => {
    reqSeq.current += 1;                                      // 翻页即作废上一天还在等的请求
    const seq = reqSeq.current;
    setWriting(false);                                        // 翻页先收起上一页的提示
    setBusy(false);
    if (entryOf(day) || tried.current[day] || day > latest || day < earliest) {
      return undefined;
    }
    tried.current[day] = true;
    setBusy(true);
    let timer = 0;
    // 防闪：请求发出后先什么都不显示；400ms 内回来就完全不出现「它正在写…」。
    let writingTimer = window.setTimeout(() => {
      if (alive.current && seq === reqSeq.current) setWriting(true);
    }, DIARY_WRITING_DELAY);
    const finish = (entry) => {
      window.clearTimeout(timer);
      window.clearTimeout(writingTimer);
      if (!alive.current) return;
      if (entry && typeof entry === 'object' && DIARY_DAY_RE.test(String(entry.day || ''))) {
        setExtra((prev) => (prev[entry.day] ? prev : Object.assign({}, prev, { [entry.day]: entry })));
        // 服务端未接 diary 时（404/坏 JSON）也走这里：entry 为空，页面上什么都不留。
      }
      if (seq === reqSeq.current) { setWriting(false); setBusy(false); }
    };
    timer = window.setTimeout(() => finish(null), 1500);
    fetch(API + '/diary/compose', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ day }),
    })
      .then((r) => r.json())
      .then((j) => finish(j && j.ok && j.entry ? j.entry : null))
      .catch(() => finish(null));
    return () => { window.clearTimeout(timer); window.clearTimeout(writingTimer); };
    // 只按「翻到哪一天」触发：轮询换 st 不重发生成请求；tried 兜住失败后的重复调用。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day, latest, earliest]);

  const entry = entryOf(day);
  const body = entry && typeof entry.text === 'string' ? entry.text : '';
  // 页眉：把「星期 / 风格贴纸 / 已记笔数」放在纸外，纸面保持干净（空页契约：纸上只有日期 + 翻页箭头）。
  const DAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  const STYLE_LABELS = {
    log: '流水账', lyric: '突然文艺', one: '就一句', soft: '软乎乎',
    self: '自说自话', grumpy: '小脾气', sleepy: '困到模糊', dream: '做了个怪梦',
  };
  const dayMs = diaryDayMs(day);
  const weekday = Number.isFinite(dayMs) ? DAY_NAMES[new Date(dayMs).getUTCDay()] : '';
  const styleId = entry && entry.style ? String(entry.style) : 'none';
  const styleLabel = styleId !== 'none' ? (STYLE_LABELS[styleId] || '碎碎念') : '';
  const writtenCount = Object.values(serverMap).filter((e) => e && String(e.text || '').trim()).length
    + Object.keys(extra).filter((k) => !serverMap[k] && String((extra[k] || {}).text || '').trim()).length;
  // 本次打开期间生成出来的那一页带淡入：服务端已经写好的页打开即见，不做入场动画。
  const fresh = !!extra[day];
  // 分段：core 的 renderBlocks 用 '\n\n' 落盘，旧条目里也有单个 '\n'——两种都算段边界。
  // 每段一个 .spg-diary-p，段距由 CSS 给，不靠空行撑。
  const paragraphs = body ? body.split(/\n+/).map((s) => s.trim()).filter(Boolean) : [];
  // 摸鱼贴纸只在「确实没写」时出现：正在生成（busy/writing）不闪它。
  const blank = !paragraphs.length && !writing && !busy;
  const canPrev = day > earliest;
  const canNext = day < latest;
  const go = (delta) => {
    if (delta < 0 && !canPrev) return;
    if (delta > 0 && !canNext) return;
    setDay(diaryShift(day, delta));
  };

  return h('div', { className: 'spg-diary-page' },
    h('div', { className: 'spg-diary-top' },
      h('div', { className: 'spg-diary-kicker' },
        h('span', { className: 'spg-diary-kicker-ico', 'aria-hidden': 'true' }, '🐷'),
        h('span', null, '鲨猪的碎碎念'),
      ),
      h('div', { className: 'spg-diary-meta' },
        weekday ? h('span', { className: 'spg-diary-week' }, weekday) : null,
        styleLabel ? h('span', { className: 'spg-diary-style' }, styleLabel) : null,
        h('span', { className: 'spg-diary-count' }, '已记 ' + writtenCount + ' 笔'),
      ),
    ),
    h('div', { className: 'spg-diary-paper' },
      h('div', { className: 'spg-diary-date' }, diaryTick(day)),
      writing ? h('div', { className: 'spg-diary-writing', role: 'status' }, '鲨猪正在咬笔头…') : null,
      // 一段一行；空 text 时 paragraphs 为空数组，这里真的什么都不渲染。
      h('div', { className: 'spg-diary-body' + (fresh ? ' spg-diary-fresh' : '') },
        paragraphs.map((p, i) => h('div', { className: 'spg-diary-p', key: 'p' + i }, p))),
      // 写完了盖个小贴纸；空页不盖（空页契约：纸上只有日期 + 翻页箭头）
      paragraphs.length ? h('div', { className: 'spg-diary-sign', 'aria-hidden': 'true' }, '🐷 记完啦') : null,
      h('button', {
        className: 'spg-diary-arrow prev',
        type: 'button',
        'aria-label': '前一天',
        disabled: !canPrev,
        onClick: () => go(-1),
      }, '‹'),
      h('button', {
        className: 'spg-diary-arrow next',
        type: 'button',
        'aria-label': '后一天',
        disabled: !canNext,
        onClick: () => go(1),
      }, '›'),
      // 纸的左右边缘也能翻：没按钮那么显眼，但点和箭头等价。
      h('button', {
        className: 'spg-diary-edge prev',
        type: 'button',
        tabIndex: -1,
        'aria-label': '前一天',
        disabled: !canPrev,
        onClick: () => go(-1),
      }),
      h('button', {
        className: 'spg-diary-edge next',
        type: 'button',
        tabIndex: -1,
        'aria-label': '后一天',
        disabled: !canNext,
        onClick: () => go(1),
      }),
    ),
    // 空页贴纸放在纸外（纸面 textContent 仍只有日期 + 箭头，空页契约不破）
    blank
      ? h('div', { className: 'spg-diary-blanknote', role: 'note' }, '今天没写，可能去摸鱼了 🐟')
      : null,
  );
}
// =====================================================================
// 打鲨猪（老七拳 / 乐恩脚）—— 本体游戏态
//
// 目标：右键菜单进入后，仍然是 DSH 页面里的同一只鲨猪。
//   · 桌宠本体继续由 84-runtime 的同一个 renderer / 同一份 atlas 绘制；
//   · 本文件只负责游戏状态机、输入、HUD 和一层 Canvas2D 特效（不是第二只猪）；
//   · 没有 iframe，没有新窗口，没有保存奖励/日记，也没有“独立样片桌面”。
//
// 与宿主的契约（由 86-runtime-mount 调用 SPG_FIGHT_UI.create）：
//   { shadow, renderer, shadowRoot, api, atlasBase, basePose, getViewport,
//     clockNow, onExit, setPetVisual }
//   · basePose 是进入游戏那一刻的 { x, y, scale, flip }（归一化锚点）；
//   · 退出时由挂载层重新同步宿主快照，本层只负责移除自己和清掉视觉残留。
// =====================================================================

;(function (root) {
  'use strict';

  var VERSION = 'fight-ui-2';
  // 乐恩脚 BOSS =「金锅大满贯」；保留开关，关闭时入口会显示「制作中」并强制回纯揍版。
  var KICK_BOSS_ENABLED = true;
  var FXS = 0.7;
  var GRAV = 2300;
  var KICK_GRAV = 2300;
  var FLOOR_GAP = 12;
  var BOTTOM_LIMIT = 16;

  var stateLabels = {
    idle: '待机', walk: '游走', tel: '起手', attack: '出招', block: '格挡',
    shell: '铁壁', hurt: '受击', stagger: '破防', teleport: '瞬移',
    launched: '打飞', downed: '倒地', morph: '变身', mole: '地鼠', ko: '倒地',
  };
  var stateColors = {
    idle: '#3a4354', walk: '#2f5b8f', tel: '#8a2b1e', attack: '#8a2b1e',
    block: '#1f5f66', shell: '#6b5416', hurt: '#7a4a1e', stagger: '#4f2f7a',
    teleport: '#3b2f7a', launched: '#6b5416', downed: '#3a3f48',
    morph: '#4a4a4a', mole: '#1f6b3a', ko: '#5a1b14',
  };

  /* 这些 CSS 只在运行时 shadow root 里出现，名字全部带 fg- 前缀。 */
  var CSS = [
    '.fg-root{position:fixed;inset:0;z-index:2147482000;overflow:hidden;pointer-events:auto;background:transparent;',
    'font-family:"Microsoft YaHei","PingFang SC","Noto Sans SC",system-ui,sans-serif;font-size:13px;line-height:1.25;',
    'color:#f4f6fb;user-select:none;-webkit-user-select:none;touch-action:none;cursor:default;text-align:left}',
    '.fg-root *{box-sizing:border-box}',
    '.fg-root button:focus-visible{outline:2px solid #fff;outline-offset:2px}',
    '.fg-fx{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:1}',
    '.fg-fxdom{position:absolute;inset:0;pointer-events:none;z-index:4;overflow:hidden}',
    '.fg-hud{position:absolute;inset:0;z-index:5;pointer-events:none}',
    '.fg-panel{position:absolute;left:18px;top:18px;display:flex;flex-direction:column;gap:8px;pointer-events:none}',
    '.fg-brand{display:inline-flex;align-self:flex-start;align-items:center;padding:5px 11px;border-radius:999px;background:rgba(12,15,24,.78);border:2px solid rgba(255,255,255,.14);backdrop-filter:blur(8px);font-weight:900;letter-spacing:.18em;font-size:12px;color:#ffd76a;text-shadow:0 2px 4px rgba(0,0,0,.55)}',
    '.fg-controls{display:flex;flex-wrap:wrap;gap:6px;align-items:center;pointer-events:none}',
    '.fg-controls button{pointer-events:auto}',
    '.fg-seg{display:inline-flex;gap:2px;padding:2px;border-radius:999px;background:rgba(12,15,24,.78);border:2px solid rgba(255,255,255,.14);backdrop-filter:blur(8px)}',
    '.fg-seg button{border:0;border-radius:999px;background:transparent;color:#cfd8ea;font:inherit;font-size:12px;font-weight:800;padding:6px 10px;cursor:pointer;white-space:nowrap}',
    '.fg-seg button:disabled{opacity:.4;cursor:not-allowed}',
    '.fg-seg button.on{background:#ffd76a;color:#241a06}',
    '.fg-icon{width:34px;height:34px;border-radius:50%;border:2px solid rgba(255,255,255,.14);background:rgba(12,15,24,.78);color:#eef3ff;font:inherit;font-size:14px;font-weight:800;cursor:pointer;backdrop-filter:blur(8px)}',
    '.fg-icon:hover{background:rgba(40,48,68,.92)}',
    '.fg-icon:active{transform:translateY(1px)}',
    '.fg-exit{color:#ffb2a8}',
    '.fg-stats{display:flex;flex-wrap:wrap;gap:6px;pointer-events:none}',
    '.fg-chip{display:inline-flex;align-items:center;gap:6px;background:rgba(12,15,24,.76);border:2px solid rgba(255,255,255,.14);border-radius:999px;padding:6px 10px;font-size:12px;font-weight:800;color:#eef3ff;backdrop-filter:blur(8px);font-variant-numeric:tabular-nums;text-shadow:0 1px 2px rgba(0,0,0,.35)}',
    '.fg-chip small{opacity:.6;font-size:10px;margin-left:2px}',
    '.fg-chip[data-fg-hearts]{color:#ffc9bc;letter-spacing:1px}',
    '.fg-chip[data-fg-pending]{color:#ffe2a0}',
    '.fg-chip[data-fg-pending] b{color:#ffd76a;font-variant-numeric:tabular-nums}',
    '.fg-boss{position:absolute;left:50%;top:16px;transform:translateX(-50%);width:300px;padding:8px 12px;background:rgba(12,15,24,.78);border:2px solid rgba(255,255,255,.14);border-radius:16px;backdrop-filter:blur(8px);box-shadow:0 8px 24px rgba(0,0,0,.25);font-size:12px}',
    '.fg-boss-top{display:flex;align-items:center;gap:8px}',
    '.fg-boss-name{font-weight:900;font-size:14px;letter-spacing:.04em}',
    '.fg-boss-wave{font-size:11px;opacity:.55;font-weight:700}',
    '.fg-boss-tag{margin-left:auto;font-size:11px;font-weight:800;padding:2px 9px;border-radius:999px;background:#3a4354;color:#dfe8ff}',
    '.fg-root.fg-kickboss .fg-boss-tag{background:#7a5410}',
    '.fg-root.fg-kickboss .fg-bar i{background:linear-gradient(90deg,#ffd76a,#ff9a3d)}',
    '.fg-bar{position:relative;height:9px;border-radius:99px;background:rgba(255,255,255,.14);overflow:hidden;margin-top:6px}',
    '.fg-bar i{position:absolute;left:0;top:0;bottom:0;width:0;border-radius:99px;background:linear-gradient(90deg,#ff7a5a,#ff4b2b)}',
    '.fg-posture{height:6px;margin-top:4px}',
    '.fg-posture i{background:linear-gradient(90deg,#9ad7ff,#5aa8ff)}',
    '.fg-barnum{position:absolute;right:7px;top:-1px;font-size:9px;opacity:.7;font-variant-numeric:tabular-nums}',
    '.fg-hint{position:absolute;left:50%;bottom:26px;transform:translateX(-50%);max-width:min(780px,90vw);white-space:normal;text-align:center;background:rgba(12,15,24,.78);border:2px solid rgba(255,255,255,.16);color:#e9eefb;padding:9px 16px;border-radius:18px;font-size:12px;font-weight:700;line-height:1.45;backdrop-filter:blur(8px)}',
    '.fg-root.fg-kickboss .fg-hint{top:96px;bottom:auto}',
    '.fg-hint b{color:#ffd76a}',
    '.fg-power{position:fixed;z-index:9;width:168px;height:18px;border-radius:99px;background:rgba(10,12,20,.72);border:2px solid rgba(255,255,255,.3);display:none;overflow:visible;box-shadow:0 3px 10px rgba(0,0,0,.35);pointer-events:none}',
    '.fg-power > i{position:absolute;inset:0;width:0%;border-radius:99px;overflow:hidden;background:linear-gradient(90deg,#ffd76a,#ff8a3d,#e8503a)}',
    '.fg-power .fg-sweet{position:absolute;left:78%;width:14%;top:0;bottom:0;z-index:2;background:linear-gradient(rgba(255,230,150,.55),rgba(255,180,80,.35));border-left:1px solid rgba(255,246,214,.95);border-right:1px solid rgba(255,246,214,.95);box-shadow:0 0 10px rgba(255,220,140,.55) inset}',
    '.fg-power em{position:absolute;left:0;top:-4px;bottom:-4px;width:3px;margin-left:-1.5px;z-index:3;background:#fff;border-radius:2px;box-shadow:0 0 8px rgba(255,240,200,.9)}',
    '.fg-banner{position:fixed;left:50%;top:32%;transform:translate(-50%,-50%) scale(.7);z-index:12;font-family:KaiTi,STKaiti,serif;font-weight:900;font-size:74px;letter-spacing:12px;color:#ffe9b0;-webkit-text-stroke:5px #1b1b1b;paint-order:stroke fill;opacity:0;pointer-events:none;white-space:nowrap;text-shadow:0 10px 30px rgba(255,120,40,.5)}',
    '.fg-banner.on{animation:fgBannerIn .9s ease-out both}',
    '@keyframes fgBannerIn{0%{opacity:0;transform:translate(-50%,-50%) scale(.55)}18%{opacity:1;transform:translate(-50%,-50%) scale(1.08)}30%{transform:translate(-50%,-50%) scale(1)}70%{opacity:1}100%{opacity:0;transform:translate(-50%,-50%) scale(1.04)}}',
    '.fg-combo{position:fixed;z-index:9;pointer-events:none;display:none;text-align:center;transform:translate(-50%,-50%);left:0;top:0}',
    '.fg-combo b{display:block;font-family:KaiTi,STKaiti,"Kaiti SC",serif;font-weight:900;font-size:60px;line-height:.9;color:#fff;-webkit-text-stroke:3px #1b1b1b;paint-order:stroke fill;text-shadow:0 6px 0 rgba(0,0,0,.25)}',
    '.fg-combo small{display:block;font-weight:900;font-size:15px;letter-spacing:3px;color:#ffd76a;-webkit-text-stroke:1px #1b1b1b}',
    '.fg-flash{position:absolute;inset:0;pointer-events:none;z-index:8;opacity:0;background:radial-gradient(circle at 50% 45%,rgba(232,80,58,0) 35%,rgba(232,80,58,.55) 100%);transition:opacity .12s}',
    '.fg-dmg{position:absolute;font-family:KaiTi,STKaiti,"Kaiti SC",serif;font-weight:900;font-size:34px;color:#fff;-webkit-text-stroke:3px #1b1b1b;paint-order:stroke fill;text-shadow:0 3px 0 rgba(0,0,0,.35),0 0 12px rgba(0,0,0,.45);transform:translate(-50%,-50%);will-change:transform,opacity;white-space:nowrap;pointer-events:none}',
    '.fg-comic{position:absolute;font-weight:900;font-size:56px;letter-spacing:1px;color:#ffd76a;-webkit-text-stroke:4px #1b1b1b;paint-order:stroke fill;text-shadow:0 8px 0 rgba(0,0,0,.28);transform:translate(-50%,-50%);will-change:transform,opacity;white-space:nowrap;pointer-events:none}',
    '.fg-result{position:absolute;inset:0;z-index:20;display:none;place-items:center;background:rgba(6,8,14,.62);backdrop-filter:blur(6px);pointer-events:auto}',
    '.fg-result.on{display:grid}',
    '.fg-card{width:min(380px,92vw);max-height:92vh;overflow:auto;background:#f8f1e2;border:4px solid #171a21;border-radius:22px;box-shadow:0 30px 80px rgba(0,0,0,.6);padding:22px 24px 18px;color:#2a2114;animation:fgCardIn .28s cubic-bezier(.2,1.4,.4,1) both;text-align:center}',
    '@keyframes fgCardIn{from{transform:translateY(18px) scale(.94);opacity:0}to{transform:none;opacity:1}}',
    '.fg-rank{font-weight:900;font-size:84px;line-height:.8;letter-spacing:-4px;-webkit-text-stroke:2px #2a2114;color:#e8503a}',
    '.fg-rank.s{color:#e8a21c}.fg-rank.a{color:#e8503a}.fg-rank.b{color:#3f6fd8}.fg-rank.c{color:#8a7f6d}',
    '.fg-rank.lose{font-size:52px;color:#8a7f6d;letter-spacing:0}',
    '.fg-rtitle{font-weight:900;font-size:18px;margin-top:10px}',
    '.fg-record{display:none;margin-top:6px;font-size:11px;font-weight:800;color:#b97912;letter-spacing:.12em}',
    '.fg-record.on{display:block}',
    '.fg-score{display:flex;justify-content:space-between;gap:12px;font-size:14px;font-weight:700;color:#4b3d28;margin-top:10px}',
    '.fg-score b{color:#2a2114;font-variant-numeric:tabular-nums}',
    '.fg-rbtns{display:flex;gap:8px;margin-top:16px}',
    '.fg-rbtns button{flex:1;font:inherit;font-weight:900;font-size:13px;cursor:pointer;border-radius:12px;padding:11px 6px;border:3px solid #171a21;background:#fff;color:#2a2114}',
    '.fg-rbtns .fg-primary{background:#ffd76a}',
    '.fg-rbtns button:active{transform:translateY(2px)}',
  ].join('');

  var MARKUP = [
    '<canvas class="fg-fx"></canvas>',
    '<div class="fg-fxdom" data-fg-fxdom></div>',
    '<div class="fg-hud">',
    '  <div class="fg-panel">',
    '    <div class="fg-brand">打 鲨 猪</div>',
    '    <div class="fg-controls">',
    '      <div class="fg-seg" data-fg-seg="mode">',
    '        <button type="button" data-fg-act="mode" data-fg-value="fist">🥊 老七拳</button>',
    '        <button type="button" data-fg-act="mode" data-fg-value="kick">🦵 乐恩脚</button>',
    '      </div>',
    '      <div class="fg-seg" data-fg-seg="variant">',
    '        <button type="button" data-fg-act="variant" data-fg-value="pure">纯揍版</button>',
    '        <button type="button" data-fg-act="variant" data-fg-value="boss">BOSS版</button>',
    '      </div>',
    '      <button type="button" class="fg-icon" data-fg-act="sound" title="音效" aria-label="音效开关">🔊</button>',
    '      <button type="button" class="fg-icon fg-exit" data-fg-act="exit" title="退出游戏" aria-label="退出游戏">✕</button>',
    '    </div>',
    '    <div class="fg-stats">',
    '      <span class="fg-chip" data-fg-hearts></span>',
    '      <span class="fg-chip" data-fg-wave></span>',
    '      <span class="fg-chip" data-fg-pending></span>',
    '      <span class="fg-chip"><span data-fg-score>0</span><small>分</small></span>',
    '      <span class="fg-chip">🏆 <span data-fg-best>0</span></span>',
    '    </div>',
    '  </div>',
    '  <div class="fg-boss">',
    '    <div class="fg-boss-top">',
    '      <span class="fg-boss-name">鲨猪</span>',
    '      <span class="fg-boss-wave" data-fg-bosswave></span>',
    '      <span class="fg-boss-tag" data-fg-bosstag>待机</span>',
    '    </div>',
    '    <div class="fg-bar"><i data-fg-bossbar></i><span class="fg-barnum" data-fg-bossnum></span></div>',
    '    <div class="fg-bar fg-posture" data-fg-posture><i data-fg-posturebar></i></div>',
    '  </div>',
    '  <div class="fg-hint" data-fg-hint></div>',
    '  <div class="fg-power" data-fg-power><i data-fg-powerbar></i><span class="fg-sweet"></span><em data-fg-powerneedle></em></div>',
    '  <div class="fg-banner" data-fg-banner></div>',
    '  <div class="fg-combo" data-fg-combo><b data-fg-combonum>0</b><small>COMBO</small></div>',
    '</div>',
    '<div class="fg-result" data-fg-result>',
    '  <div class="fg-card">',
    '    <div class="fg-rank" data-fg-rank>C</div>',
    '    <div class="fg-rtitle" data-fg-title></div>',
    '    <div class="fg-record" data-fg-record>新纪录</div>',
    '    <div class="fg-score"><span>本局得分</span><b data-fg-rscore>0</b></div>',
    '    <div class="fg-score"><span>历史最高</span><b data-fg-rbest>0</b></div>',
    '    <div class="fg-rbtns">',
    '      <button type="button" class="fg-primary" data-fg-act="again">再来一局</button>',
    '      <button type="button" data-fg-act="switch">换一款</button>',
    '      <button type="button" data-fg-act="quit">退出</button>',
    '    </div>',
    '  </div>',
    '</div>',
    '<div class="fg-flash" data-fg-flash></div>',
  ].join('');

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function pick(arr) { return arr[(Math.random() * arr.length) | 0]; }
  function h1(n) { var x = Math.sin(n * 12.9898 + 4.1414) * 43758.5453; return x - Math.floor(x); }
  function eo(p) { return 1 - Math.pow(1 - clamp(p, 0, 1), 3); }
  function eio(p) { var v = clamp(p, 0, 1); return v < .5 ? 2 * v * v : 1 - Math.pow(-2 * v + 2, 2) / 2; }
  function isThenable(value) { return !!value && typeof value.then === 'function'; }

  /**
   * 一局游戏的全部运行期。
   * 注意：所有 DOM/event/network 都发生在 create() 之后——顶层只定义函数，方便 node --test 用 vm 加载。
   */
  function createFightLayer(options) {
    var opts = options || {};
    var shadow = opts.shadow;
    var renderer = opts.renderer;
    var API = typeof opts.api === 'string' ? opts.api : '/sharkpig-games';
    var atlasBase = typeof opts.atlasBase === 'string' ? opts.atlasBase : '';
    var base = opts.basePose || { x: 0.5, y: 0.9, scale: 1, flip: false };
    var getViewport = typeof opts.getViewport === 'function'
      ? opts.getViewport : function () { return { w: window.innerWidth, h: window.innerHeight }; };
    var clockNow = typeof opts.clockNow === 'function' ? opts.clockNow : function () { return Date.now(); };
    var hostExit = typeof opts.onExit === 'function' ? opts.onExit : function () {};
    var setPetVisual = typeof opts.setPetVisual === 'function' ? opts.setPetVisual : function () {};
    var F = root.SPG_FIGHT;
    if (!F) throw new Error('SPG_FIGHT 缺失');
    if (!shadow || !renderer) throw new Error('fight layer 需要 shadow 与运行中 renderer');
    if (typeof renderer.play !== 'function' || typeof renderer.setPose !== 'function') {
      throw new Error('renderer 不满足 fight 契约');
    }

    var doc = shadow.ownerDocument || document;
    var active = false;
    var destroyed = false;
    var layerEl = null;
    var styleEl = null;
    var rafId = 0;
    var lastTs = 0;
    var timers = new Set();
    var roundSeq = 0;
    var pointer = null;
    var hover = { x: 0, y: 0, inside: false };
    var heldHudAt = 0;
    var lastHudKey = '';
    var S = F.initialFightState({ mode: 'fist', variant: 'boss' });
    var soundOn = true;
    var side = 1;
    var baseGeometry = null;
    var baseNorm = { x: Number(base.x), y: Number(base.y), flip: !!base.flip };
    var baseScale = Number(base.scale) > 0 ? Number(base.scale) : 1;
    if (!Number.isFinite(baseNorm.x)) baseNorm.x = 0.5;
    if (!Number.isFinite(baseNorm.y)) baseNorm.y = 0.9;
    var baseDir = baseNorm.flip ? -1 : 1;
    var chaseHits = 0;
    var aimPreview = null;
    var potResolve = ''; // '' | 'hit' | 'miss'（金锅判定的短暂演出阶段）
    var potHitAt = 0;
    var potMissAt = 0;
    var audioCtx = null;
    var lastClickSoundAt = 0;
    var images = { fist: null, boot: null, food: {} };
    var refs = {};
    var shakeX = 0;
    var shakeY = 0;

    /* 把视图元数据放到闭包里；窗口变化时刷新。 */
    function refreshGeometry() {
      var b = renderer.bounds ? renderer.bounds() : null;
      if (!b) throw new Error('renderer.bounds 不可用');
      var sw = Number(b.sourceW) > 0 ? Number(b.sourceW) : 640;
      var sh = Number(b.sourceH) > 0 ? Number(b.sourceH) : 360;
      var ax = Number.isFinite(Number(b.sourceAnchorX)) ? Number(b.sourceAnchorX) : 0;
      var ay = Number.isFinite(Number(b.sourceAnchorY)) ? Number(b.sourceAnchorY) : 0;
      var vp = getViewport() || { w: window.innerWidth, h: window.innerHeight };
      baseGeometry = {
        W: sw * baseScale, H: sh * baseScale,
        anchorX: ax * baseScale, anchorY: ay * baseScale,
        vpW: vp.w, vpH: vp.h,
      };
      return baseGeometry;
    }

    function viewport() {
      var vp = getViewport() || { w: window.innerWidth, h: window.innerHeight };
      // 某些 Jest/vm 桩没有 innerWidth；至少保证正数。
      return { w: Math.max(320, Number(vp.w) || 1024), h: Math.max(320, Number(vp.h) || 768) };
    }

    function homeTopLeft() {
      var vp = viewport();
      return {
        x: clamp(baseNorm.x * vp.w - baseGeometry.anchorX, 0, Math.max(0, vp.w - baseGeometry.W)),
        y: clamp(baseNorm.y * vp.h - baseGeometry.anchorY, 0, Math.max(0, vp.h - baseGeometry.H - BOTTOM_LIMIT)),
      };
    }

    function clampPos() {
      var vp = viewport();
      S.pos.x = clamp(S.pos.x, 0, Math.max(0, vp.w - baseGeometry.W));
      S.pos.y = clamp(S.pos.y, 0, Math.max(0, vp.h - baseGeometry.H - BOTTOM_LIMIT));
    }

    function petCenter() {
      return { x: S.pos.x + baseGeometry.W * 0.5, y: S.pos.y + baseGeometry.H * 0.5 };
    }

    function petBox() { return { x: S.pos.x, y: S.pos.y, w: baseGeometry.W, h: baseGeometry.H }; }

    function hitPet(clientX, clientY) {
      // 本体命中用椭圆，不依赖 canvas 的实时翻转/旋转；点透明边也不算。
      var cx = S.pos.x + baseGeometry.W * 0.5;
      var cy = S.pos.y + baseGeometry.H * 0.5;
      var rx = baseGeometry.W * 0.27;
      var ry = baseGeometry.H * 0.46;
      var dx = (clientX - cx) / rx;
      var dy = (clientY - cy) / ry;
      return dx * dx + dy * dy <= 1;
    }

    function applyPetPose() {
      var vp = viewport();
      shakeX = S.shake > 0.2 ? rnd(-S.shake, S.shake) : 0;
      shakeY = S.shake > 0.2 ? rnd(-S.shake, S.shake) : 0;
      var ax = S.pos.x + baseGeometry.anchorX + shakeX;
      var ay = S.pos.y + baseGeometry.anchorY + shakeY;
      try {
        renderer.setPose({
          x: clamp(ax / vp.w, 0, 1),
          y: clamp(ay / vp.h, 0, 1),
          scale: baseScale,
          flip: S.bs.dir < 0 ? -1 : 1,
          rot: S.pos.rot,
        });
      } catch (_) { /* 渲染失败不能打断游戏逻辑 */ }
      if (refs.canvas) {
        refs.canvas.style.transform = (S.shake > 0.2)
          ? 'translate(' + (-shakeX).toFixed(1) + 'px,' + (-shakeY).toFixed(1) + 'px)' : '';
      }
    }

    function playAction(name, rate) {
      var action = name;
      if (typeof renderer.hasAction === 'function' && !renderer.hasAction(action)) action = 'idle';
      try {
        renderer.play({ action: action, at: clockNow() }, undefined, rate);
        return true;
      } catch (_) { return false; }
    }

    function ensureStyle() {
      if (styleEl && styleEl.parentNode) return;
      try {
        styleEl = shadow.querySelector('[data-spg-fight-style]');
        if (!styleEl) {
          styleEl = doc.createElement('style');
          styleEl.setAttribute('data-spg-fight-style', '');
          styleEl.textContent = CSS;
          shadow.appendChild(styleEl);
        }
      } catch (_) { styleEl = null; }
    }

    function q(sel) { return layerEl ? layerEl.querySelector(sel) : null; }
    function qa(sel) { return layerEl ? Array.prototype.slice.call(layerEl.querySelectorAll(sel)) : []; }

    function buildLayer() {
      ensureStyle();
      layerEl = doc.createElement('div');
      layerEl.className = 'fg-root';
      layerEl.setAttribute('data-spg-fight-layer', '');
      layerEl.innerHTML = MARKUP;
      shadow.appendChild(layerEl);
      refs.layer = layerEl;
      refs.canvas = q('.fg-fx');
      refs.ctx = refs.canvas ? refs.canvas.getContext('2d') : null;
      refs.fxdom = q('[data-fg-fxdom]');
      refs.hud = q('.fg-hud');
      refs.hearts = q('[data-fg-hearts]');
      refs.wave = q('[data-fg-wave]');
      refs.pending = q('[data-fg-pending]');
      refs.score = q('[data-fg-score]');
      refs.best = q('[data-fg-best]');
      refs.bosswave = q('[data-fg-bosswave]');
      refs.bosstag = q('[data-fg-bosstag]');
      refs.bossbar = q('[data-fg-bossbar]');
      refs.bossnum = q('[data-fg-bossnum]');
      refs.posture = q('[data-fg-posture]');
      refs.posturebar = q('[data-fg-posturebar]');
      refs.hint = q('[data-fg-hint]');
      refs.power = q('[data-fg-power]');
      refs.powerbar = q('[data-fg-powerbar]');
      refs.powerneedle = q('[data-fg-powerneedle]');
      refs.banner = q('[data-fg-banner]');
      refs.combo = q('[data-fg-combo]');
      refs.combonum = q('[data-fg-combonum]');
      refs.result = q('[data-fg-result]');
      refs.rank = q('[data-fg-rank]');
      refs.title = q('[data-fg-title]');
      refs.record = q('[data-fg-record]');
      refs.rscore = q('[data-fg-rscore]');
      refs.rbest = q('[data-fg-rbest]');
      refs.flash = q('[data-fg-flash]');
      refs.modeButtons = qa('[data-fg-seg="mode"] button');
      refs.variantButtons = qa('[data-fg-seg="variant"] button');
      refs.soundButton = q('[data-fg-act="sound"]');
      resizeCanvas();
    }

    function resizeCanvas() {
      if (!refs.canvas || !refs.ctx) return;
      var vp = viewport();
      var dpr = Math.min(2, Math.max(1, Number(root.devicePixelRatio) || 1));
      refs.canvas.width = Math.max(1, Math.floor(vp.w * dpr));
      refs.canvas.height = Math.max(1, Math.floor(vp.h * dpr));
      refs.canvas.style.width = vp.w + 'px';
      refs.canvas.style.height = vp.h + 'px';
      refs.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    /* ---------- 小工具 ---------- */

    function setPetOpacity(value) {
      try { setPetVisual({ opacity: value }); } catch (_) { /* ignore */ }
    }

    function setPetFilter(value) {
      try { setPetVisual({ filter: value }); } catch (_) { /* ignore */ }
    }

    function flashRed() {
      if (!refs.flash) return;
      try { refs.flash.style.opacity = '1'; } catch (_) { /* ignore */ }
      later(220, function () { try { if (refs.flash) refs.flash.style.opacity = '0'; } catch (_) { /* ignore */ } });
    }

    function later(ms, fn) {
      var r = roundSeq;
      var id = setTimeout(function () {
        timers.delete(id);
        if (!destroyed && active && r === roundSeq) {
          try { fn(); } catch (err) { warn('fight timer', err); }
        }
      }, ms);
      timers.add(id);
      return id;
    }

    function clearTimers() {
      timers.forEach(function (id) { try { clearTimeout(id); } catch (_) { /* ignore */ } });
      timers.clear();
    }

    function warn(message, err) {
      try { console.warn('[sharkpig-fight] ' + message, err || ''); } catch (_) { /* ignore */ }
    }

    /* ---------- 音效（合成；不依赖外部音频文件） ---------- */
    function audio() {
      if (!soundOn) return null;
      try {
        if (!audioCtx) {
          var Ctor = root.AudioContext || root.webkitAudioContext;
          if (!Ctor) return null;
          audioCtx = new Ctor();
        }
        if (audioCtx.state === 'suspended') audioCtx.resume();
        return audioCtx;
      } catch (_) { return null; }
    }

    function noiseBurst(dur, freq, gain, type) {
      var c = audio(); if (!c) return;
      var n = Math.floor(c.sampleRate * dur);
      if (n <= 0) return;
      try {
        var buf = c.createBuffer(1, n, c.sampleRate);
        var d = buf.getChannelData(0);
        for (var i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
        var src = c.createBufferSource(); src.buffer = buf;
        var f = c.createBiquadFilter(); f.type = type || 'lowpass'; f.frequency.value = freq;
        var g = c.createGain(); g.gain.value = gain;
        g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + dur);
        src.connect(f); f.connect(g); g.connect(c.destination); src.start();
      } catch (_) { /* ignore */ }
    }

    function tone(freq, dur, gain, type, slideTo) {
      var c = audio(); if (!c) return;
      try {
        var o = c.createOscillator(); o.type = type || 'sine'; o.frequency.value = freq;
        if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, c.currentTime + dur);
        var g = c.createGain(); g.gain.value = gain;
        g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + dur);
        o.connect(g); g.connect(c.destination); o.start(); o.stop(c.currentTime + dur + 0.02);
      } catch (_) { /* ignore */ }
    }

    function sfx(kind) {
      if (!soundOn) return;
      if (kind === 'punch') { noiseBurst(.09, 1400, .3); tone(150, .09, .22, 'sine', 60); }
      else if (kind === 'heavy') { noiseBurst(.16, 900, .4); tone(110, .18, .3, 'sine', 45); }
      else if (kind === 'clang') { tone(880, .18, .18, 'square', 520); noiseBurst(.08, 3000, .16, 'highpass'); }
      else if (kind === 'whoosh') { noiseBurst(.22, 1200, .16, 'bandpass'); }
      else if (kind === 'wall') { noiseBurst(.13, 700, .35); tone(90, .16, .26, 'sine', 40); }
      else if (kind === 'ding') { tone(1046, .12, .16, 'triangle'); setTimeout(function () { tone(1568, .16, .14, 'triangle'); }, 90); }
      else if (kind === 'pot') {
        // 上菜：短促的三连音 + 锅底闷响，和击打/格挡音区分开。
        tone(784, .1, .17, 'triangle');
        setTimeout(function () { tone(1046, .11, .16, 'triangle'); }, 85);
        setTimeout(function () { tone(1318, .18, .16, 'triangle'); }, 170);
        noiseBurst(.1, 2400, .12, 'highpass');
        tone(150, .18, .18, 'sine', 70);
      }
      else if (kind === 'miss') { tone(300, .15, .16, 'triangle', 180); setTimeout(function () { tone(220, .18, .12, 'triangle', 150); }, 90); }
      else if (kind === 'ko') { tone(220, .5, .26, 'sawtooth', 60); noiseBurst(.5, 500, .26); }
    }

    /* ---------- 图片（FX 精灵/食材） ---------- */
    function loadImg(url, onload) {
      if (!url) return null;
      try {
        var im = new Image();
        im.onload = function () { try { onload(im); } catch (_) { /* ignore */ } };
        im.onerror = function () { /* 缺图不阻断游戏 */ };
        im.src = url;
        if (im.complete && im.naturalWidth) onload(im);
        return im;
      } catch (_) { return null; }
    }

    function loadAssets() {
      if (!atlasBase) return;
      var baseUrl = String(atlasBase).replace(/\/+$/, '');
      loadImg(baseUrl + '/fight-fx-fist.webp', function (im) { images.fist = im; });
      loadImg(baseUrl + '/fight-fx-boot.webp', function (im) { images.boot = im; });
      ['corn', 'jianbing', 'hotpot'].forEach(function (k) {
        loadImg(API + '/pic/snack.' + k + '.png', function (im) { images.food[k] = im; });
      });
    }

    /* ---------- 最高分 / 偏好 ---------- */
    function readSoundPref() {
      try { return root.localStorage.getItem('spg-fight-sound-v1') !== '0'; } catch (_) { return true; }
    }
    function writeSoundPref(value) {
      try { root.localStorage.setItem('spg-fight-sound-v1', value ? '1' : '0'); } catch (_) { /* ignore */ }
    }
    function loadBest(mode, variant) {
      try {
        var v = parseInt(root.localStorage.getItem(F.bestKey(mode, variant)) || '0', 10) || 0;
        if (v > 0) return v;
        // 老样片的最高分只有按 mode 分的 key；只迁移到 BOSS 版，避免纯揍/BOSS 混在一起。
        if (variant === 'boss') {
          var legacy = parseInt(root.localStorage.getItem('spg-fight-best-' + mode) || '0', 10) || 0;
          if (legacy > 0) return legacy;
        }
        return 0;
      } catch (_) { return 0; }
    }
    function saveBest(mode, variant, value) {
      try { root.localStorage.setItem(F.bestKey(mode, variant), String(Math.max(0, Math.round(value)))); }
      catch (_) { /* 隐私模式：只丢记录 */ }
    }

    function setText(el, text) {
      if (!el) return;
      var s = String(text);
      if (el._fgText === s) return;
      el._fgText = s;
      el.textContent = s;
    }
    function setHtml(el, html) {
      if (!el) return;
      var s = String(html);
      if (el._fgHtml === s) return;
      el._fgHtml = s;
      el.innerHTML = s;
    }
    function setShown(el, shown) {
      if (!el) return;
      var display = shown ? '' : 'none';
      if (el.style.display !== display) el.style.display = display;
    }
    function nowMs() {
      try { if (root.performance && typeof root.performance.now === 'function') return root.performance.now(); } catch (_) { /* ignore */ }
      return Date.now();
    }

    function cancelPointer() {
      if (pointer && layerEl) {
        try { layerEl.releasePointerCapture(pointer.id); } catch (_) { /* ignore */ }
      }
      pointer = null;
      S.charging = false;
      S.holdCharging = false;
      S.charge = 0;
      S.meterPos = 0;
      if (refs.power) refs.power.style.display = 'none';
    }

    /* ---------- 生命周期 ---------- */
    function bindEvents() {
      layerEl.addEventListener('pointerdown', onPointerDown, { passive: false });
      layerEl.addEventListener('mousedown', onMouseDown, { passive: false });
      layerEl.addEventListener('pointermove', onPointerMove, { passive: false });
      layerEl.addEventListener('pointerup', onPointerUp, { passive: false });
      layerEl.addEventListener('pointercancel', onPointerCancel);
      layerEl.addEventListener('pointerenter', onPointerEnter);
      layerEl.addEventListener('pointerleave', onPointerLeave);
      layerEl.addEventListener('click', onClick);
      layerEl.addEventListener('wheel', onWheel, { passive: false });
      layerEl.addEventListener('contextmenu', onContextMenu, true);
      root.addEventListener('keydown', onKeyDown);
      root.addEventListener('resize', onResize);
      root.addEventListener('blur', onBlur);
      root.addEventListener('contextmenu', onWinContextMenu, true);
    }

    function unbindEvents() {
      if (layerEl) {
        layerEl.removeEventListener('pointerdown', onPointerDown);
        layerEl.removeEventListener('mousedown', onMouseDown);
        layerEl.removeEventListener('pointermove', onPointerMove);
        layerEl.removeEventListener('pointerup', onPointerUp);
        layerEl.removeEventListener('pointercancel', onPointerCancel);
        layerEl.removeEventListener('pointerenter', onPointerEnter);
        layerEl.removeEventListener('pointerleave', onPointerLeave);
        layerEl.removeEventListener('click', onClick);
        layerEl.removeEventListener('wheel', onWheel);
        layerEl.removeEventListener('contextmenu', onContextMenu, true);
      }
      root.removeEventListener('keydown', onKeyDown);
      root.removeEventListener('resize', onResize);
      root.removeEventListener('blur', onBlur);
      root.removeEventListener('contextmenu', onWinContextMenu, true);
    }

    function destroy() {
      if (destroyed) return;
      destroyed = true;
      active = false;
      roundSeq++;
      clearTimers();
      if (rafId) {
        try { root.cancelAnimationFrame(rafId); } catch (_) { /* ignore */ }
        rafId = 0;
      }
      try { cancelPointer(); } catch (_) { /* ignore */ }
      try { unbindEvents(); } catch (_) { /* ignore */ }
      try { setPetOpacity(1); setPetFilter(''); } catch (_) { /* ignore */ }
      if (layerEl && layerEl.parentNode) {
        try { layerEl.parentNode.removeChild(layerEl); } catch (_) { /* ignore */ }
      }
      layerEl = null;
      refs = {};
      FX.length = 0;
      cracks.length = 0;
    }

    function startLoop() {
      if (rafId || destroyed) return;
      lastTs = 0;
      var step = function (ts) {
        rafId = 0;
        if (destroyed || !active) return;
        if (!lastTs) lastTs = ts;
        var dt = Math.min(0.05, Math.max(0, (ts - lastTs) / 1000));
        lastTs = ts;
        try { tick(dt, ts); } catch (err) { warn('tick', err); }
        if (!destroyed && active) rafId = root.requestAnimationFrame(step);
      };
      rafId = root.requestAnimationFrame(step);
    }

    /* ---------- 一局的渲染清场 ---------- */
    function resetRoundVisuals() {
      if (refs.fxdom) refs.fxdom.innerHTML = '';
      if (refs.power) refs.power.style.display = 'none';
      if (refs.banner) refs.banner.classList.remove('on');
      if (refs.combo) refs.combo.style.display = 'none';
      if (refs.result) refs.result.classList.remove('on');
      if (refs.flash) refs.flash.style.opacity = '0';
      if (refs.ctx) {
        try {
          refs.ctx.setTransform(1, 0, 0, 1, 0, 0);
          refs.ctx.clearRect(0, 0, refs.canvas.width, refs.canvas.height);
          refs.ctx.setTransform(Math.min(2, Math.max(1, Number(root.devicePixelRatio) || 1)), 0, 0,
            Math.min(2, Math.max(1, Number(root.devicePixelRatio) || 1)), 0, 0);
        } catch (_) { /* ignore */ }
      }
      FX.length = 0;
      cracks.length = 0;
      aimPreview = null;
      potResolve = '';
      potHitAt = 0;
      potMissAt = 0;
      setPetOpacity(1);
      setPetFilter('');
    }

    function startRound(mode, variant) {
      mode = mode === 'kick' ? 'kick' : 'fist';
      variant = variant === 'pure' ? 'pure' : 'boss';
      if (mode === 'kick' && variant === 'boss' && !KICK_BOSS_ENABLED) variant = 'pure';
      roundSeq++;
      clearTimers();
      cancelPointer();
      resetRoundVisuals();
      F.resetFightState(S, { mode: mode, variant: variant });
      refreshGeometry();
      var home = homeTopLeft();
      S.home.x = home.x; S.home.y = home.y;
      S.pos.x = home.x; S.pos.y = home.y;
      S.bs.dir = baseDir;
      S.bs.tpCd = mode === 'kick' ? 999 : 6;
      var kickBoss = mode === 'kick' && variant === 'boss';
      if (layerEl) layerEl.classList.toggle('fg-kickboss', kickBoss);
      if (kickBoss) {
        // 金锅大满贯：Boss 从一开始就在场施压；先给一小段布锅/瞄准的缓冲。
        S.aiStarted = true;
        S.bs.t = 0.55;
        S.bs.atkCd = 1.4;
        placePot();
        if (S.pot) {
          fxPush({ type: 'ring', x: S.pot.x, y: S.pot.y - 78, r1: 230, w: 9, life: .8 });
          for (var pi = 0; pi < 8; pi++) {
            fxPush({ type: 'ink', x: S.pot.x, y: S.pot.y - 84, ang: rnd(0, 6.28), spd: rnd(90, 210),
              r0: rnd(3, 8), r1: 1, life: rnd(.35, .65), seed: rnd(0, 999), dark: false, a: .6 });
          }
        }
      } else if (layerEl) {
        layerEl.classList.remove('fg-kickboss');
      }
      S.best = loadBest(mode, variant);
      S.sound = soundOn;
      S.newRecord = false;
      S.holdCharging = false;
      S.charge = 0;
      side = 1;
      chaseHits = 0;
      lastChaseAt = 0;
      lastTs = 0;
      setPetOpacity(1);
      setPetFilter('');
      applyPetPose();
      playAction(F.FIGHT_ACTIONS.idle, 1);
      updateModeButtons();
      updateHud();
      updateHint();
      updateCursor();
    }

    /* ---------- 模式按钮 / 提示 ---------- */
    function updateModeButtons() {
      if (refs.modeButtons) {
        refs.modeButtons.forEach(function (btn) {
          btn.classList.toggle('on', btn.getAttribute('data-fg-value') === S.mode);
        });
      }
      if (refs.variantButtons) {
        refs.variantButtons.forEach(function (btn) {
          var isBoss = btn.getAttribute('data-fg-value') === 'boss';
          var locked = isBoss && S.mode === 'kick' && !KICK_BOSS_ENABLED;
          if (isBoss) {
            var label = locked ? '制作中' : 'BOSS版';
            if (btn.textContent !== label) btn.textContent = label;
            btn.disabled = locked;
            if (locked) {
              btn.title = '乐恩脚 BOSS 版制作中，暂未开放；先玩纯揍版';
              btn.setAttribute('aria-label', '乐恩脚 BOSS 版制作中，暂未开放');
            } else {
              btn.removeAttribute('title');
              btn.removeAttribute('aria-label');
            }
          } else {
            btn.disabled = false;
          }
          btn.classList.toggle('on', !locked && btn.getAttribute('data-fg-value') === S.variant);
        });
      }
      if (refs.soundButton) setText(refs.soundButton, soundOn ? '🔊' : '🔇');
    }

    function updateHint() {
      if (!refs.hint) return;
      if (!active || S.ended) {
        refs.hint.style.opacity = '0';
        return;
      }
      refs.hint.style.opacity = '1';
      var cfg = F.fightConfig(S.mode, S.variant);
      var html;
      if (S.mode === 'kick' && S.variant === 'boss') {
        // 金锅大满贯：提示围绕“瞄准锅 + 一杆/干净 + 点食物”；演出期间收起，不挡锅。
        if (potResolve === 'hit') { refs.hint.style.opacity = '0'; return; }
        if (potResolve === 'miss') html = '没进…<b>本脚不计分</b>，再瞄准金锅来一脚';
        else if (S.flurry && !S.pos.flying) { refs.hint.style.opacity = '0'; return; }
        else if (S.charging) html = '瞄准金锅 · 拖指针拉方向 · <b>松手踢飞</b>（右键/松手后点食物弹反）';
        else if (S.pos.flying) html = '还在飞：<b>点它追踢</b>可加速/修正落点';
        else if (S.bs.state === 'tel' || S.bs.state === 'attack') html = '它要出手了：<b>点掉红圈食物</b>，或直接松手抢踢';
        else html = '按住蓄力，<b>把猪踢进金锅</b>；<b>一杆上菜</b>（首踢进锅）或<b>干净利落</b>（零反弹）有奖励，红圈食物点掉';
      } else if (S.bs.state === 'mole') html = '地鼠模式：<b>快速点头</b>';
      else if (S.bs.state === 'shell') {
        html = S.bs.shellPhase === 'open'
          ? '开缝了！<b>现在松手</b>（按住蓄力打出重拳）'
          : '它缩壳了，<b>等光缝张开再松手</b>';
      } else if (S.bs.state === 'stagger') {
        html = '破防了！<b>继续打</b>（打飞后还能追打）';
      } else if (S.bs.state === 'downed') {
        html = '它倒地了，<b>等它爬起来</b>';
      } else if (S.bs.state === 'tel') {
        html = '它要出手了！<b>准备点掉飞来的食物</b>';
      } else if (S.bs.state === 'block') {
        html = '它在格挡，<b>连打三下破防</b>';
      } else if (S.bs.state === 'teleport') {
        html = '它要瞬移了，<b>打中可打断</b>';
      } else if (S.bs.state === 'launched' || S.bs.state === 'blurred') {
        html = S.mode === 'fist' ? '追着点！<b>越打越快</b>' : '还在飞：<b>继续点它追踢</b>';
      } else if (S.mode === 'kick' && S.charging) {
        html = '按住蓄力 · 拉方向瞄准 · <b>松手踢飞</b>';
      } else if (S.mode === 'fist' && S.holdCharging) {
        html = '重拳蓄力中 · <b>松手打出</b>';
      } else if (S.mode === 'kick') {
        html = cfg.ai
          ? '按住它蓄力，拉方向瞄准，松手踢飞；<b>飞来的食物点掉</b>'
          : '按住它蓄力，拉方向瞄准，松手踢飞';
      } else {
        html = cfg.ai
          ? '点它出拳；<b>红圈</b>出现后点掉飞来的食物；缩壳时按住蓄力，<b>开缝再松手</b>'
          : '点它出拳；<b>按住蓄力</b>，松手打重拳';
      }
      setHtml(refs.hint, html);
    }

    /* ---------- HUD ---------- */
    function updateHud() {
      if (!layerEl) return;
      var cfg = F.fightConfig(S.mode, S.variant);
      var score = F.runScore(S);
      var isKickBoss = S.mode === 'kick' && S.variant === 'boss';

      if (refs.hearts) {
        var showHearts = cfg.threat;
        setShown(refs.hearts, showHearts);
        if (showHearts) {
          var h = '';
          for (var i = 0; i < Math.max(1, S.heartMax); i++) h += i < S.hearts ? '♥' : '♡';
          setText(refs.hearts, h);
        }
      }
      if (refs.wave) {
        setShown(refs.wave, !!cfg.waves || isKickBoss);
        if (cfg.waves) setText(refs.wave, 'W' + S.wave);
        else if (isKickBoss) setText(refs.wave, '上菜 ' + S.pots + '/' + S.potGoal);
      }
      if (refs.pending) {
        var pending = isKickBoss && !S.ended ? Math.round(S.kickPending || 0) : 0;
        setShown(refs.pending, pending > 0);
        if (pending > 0) setText(refs.pending, '本脚 +' + pending);
      }
      setText(refs.score, score);
      setText(refs.best, Math.max(S.best || 0, score));

      // Boss 条：老七拳=血量，乐恩脚纯揍=踢飞进度，金锅=上菜进度。
      if (refs.bosswave) {
        setText(refs.bosswave, isKickBoss
          ? ('上菜 ' + S.pots + '/' + S.potGoal)
          : (S.mode === 'kick' ? ('踢飞 ' + S.kicks + '/' + S.kickMax) : ('W' + S.wave)));
      }
      if (refs.bossbar) {
        var ratio;
        if (isKickBoss) ratio = S.potGoal > 0 ? S.pots / S.potGoal : 0;
        else if (S.mode === 'kick') ratio = S.kickMax > 0 ? S.kicks / S.kickMax : 0;
        else ratio = S.winDmg > 0 ? S.dmg / S.winDmg : 0;
        refs.bossbar.style.width = (clamp(ratio, 0, 1) * 100).toFixed(1) + '%';
      }
      if (refs.bossnum) {
        if (S.mode === 'kick') {
          setShown(refs.bossnum, false);
        } else {
          setShown(refs.bossnum, true);
          setText(refs.bossnum, Math.round(clamp(S.dmg / (S.winDmg || 1), 0, 1) * 100) + '%');
        }
      }
      if (refs.posture) {
        setShown(refs.posture, S.mode === 'fist');
        if (refs.posturebar) {
          refs.posturebar.style.width = (S.staggering ? 100 : clamp(S.posture || 0, 0, 100)).toFixed(0) + '%';
        }
      }
      if (refs.bosstag) {
        var st = S.bs.state || 'idle';
        var label = stateLabels[st] || st;
        if (st === 'shell') label = S.bs.shellPhase === 'open' ? '开缝!' : '铁壁';
        if (S.bs.immune > 0.4 && (st === 'idle' || st === 'walk')) label = '免疫';
        if (isKickBoss && st === 'launched') label = '飞行';
        if (isKickBoss && potResolve === 'hit') label = '上菜!';
        else if (isKickBoss && potResolve === 'miss') label = '得意';
        setText(refs.bosstag, label);
        refs.bosstag.style.background = stateColors[st] || '#3a4354';
      }

      // 连击数
      if (refs.combo) {
        var showCombo = S.mode === 'fist' && S.combo > 1 && !S.ended;
        refs.combo.style.display = showCombo ? 'block' : 'none';
        if (showCombo) {
          refs.combo.style.left = (S.pos.x + baseGeometry.W * 0.5) + 'px';
          refs.combo.style.top = (S.pos.y + 4) + 'px';
          setText(refs.combonum, S.combo);
        }
      }

      // 乐恩脚力度表
      if (refs.power) {
        var showPower = S.mode === 'kick' && S.charging && !S.ended;
        refs.power.style.display = showPower ? 'block' : 'none';
        if (showPower) {
          var vp = viewport();
          var cx = S.pos.x + baseGeometry.W * 0.5;
          refs.power.style.left = clamp(cx - 84, 8, Math.max(8, vp.w - 176)) + 'px';
          refs.power.style.top = clamp(S.pos.y + baseGeometry.H + 6, 8, Math.max(8, vp.h - 28)) + 'px';
          if (refs.powerbar) refs.powerbar.style.width = (clamp(S.meterPos, 0, 1) * 100).toFixed(1) + '%';
          if (refs.powerneedle) refs.powerneedle.style.left = (clamp(S.meterPos, 0, 1) * 100).toFixed(1) + '%';
        }
      }

      updateHint();
    }

    /* ---------- 结算 ---------- */
    /**
     * 结算一瞬间就落盘：KO 演出还有 1.5s，玩家如果直接点 ✕ 或按 Esc 退出，
     * 不能因此丢掉刚打出来的最高分。showResult 只消费结果，不再改记录。
     */
    function commitBest() {
      var score = F.runScore(S);
      var record = score > (S.best || 0);
      if (record) {
        S.best = score;
        saveBest(S.mode, S.variant, score);
      }
      S.newRecord = record;
      return score;
    }

    function showResult(win) {
      if (!refs.result) return;
      var score = F.runScore(S);
      var record = !!S.newRecord;
      var rank = win ? F.rankFor(S.mode, S.variant, score) : '';
      if (refs.rank) {
        refs.rank.textContent = win ? rank : '败';
        refs.rank.className = 'fg-rank ' + (win ? rank.toLowerCase() : 'lose');
      }
      setText(refs.title, win
        ? (S.mode === 'kick' ? (S.variant === 'boss' ? '金锅大满贯' : '踢飞了') : '打倒它了')
        : '你被打倒了');
      if (refs.record) refs.record.classList.toggle('on', !!(win && record));
      setText(refs.rscore, score);
      setText(refs.rbest, Math.max(S.best || 0, score));
      refs.result.classList.add('on');
      updateHud();
      updateHint();
    }

    function finishRound(win) {
      if (S.ended) return;
      S.won = !!win;
      S.ended = true;
      S.playing = false;
      cancelPointer();
      S.proj = [];
      S.reticle = null;
      S.bouncing = null;
      S.mole = null;
      S.pos.flying = false;
      S.pos.returning = false;
      S.pos.rot = 0;
      S.staggering = false;
      S.staggerT = 0;
      S.tpWind = 0;
      S.flurry = false;
      S.bs.state = 'ko';
      S.bs.t = 0;
      S.bs.guard = 0;
      commitBest();
      setPetOpacity(1);
      setPetFilter('');
      clampPos();
      if (refs.power) refs.power.style.display = 'none';
      if (refs.combo) refs.combo.style.display = 'none';
      var kickBossWin = win && S.mode === 'kick' && S.variant === 'boss' && S.potGoal > 0;
      if (win) {
        playAction(F.FIGHT_ACTIONS.ko, S.mode === 'kick' ? 0.7 : 0.55);
        sfx('ko'); addShake(24);
        if (S.mode === 'fist') {
          fxPush({ type: 'flash', life: .4, a: .25 });
          fxPush({ type: 'ring', x: S.pos.x + baseGeometry.W * 0.5, y: S.pos.y + baseGeometry.H * 0.4, r1: 300, w: 14, life: .9 });
          fxPush({ type: 'char', ch: '倒', x: S.pos.x + baseGeometry.W * 0.5 + 70, y: S.pos.y + baseGeometry.H * 0.05, size: 130, life: 1.6, rot: -.1 });
          comic(S.pos.x + baseGeometry.W * 0.5, S.pos.y + baseGeometry.H * 0.3, 'K.O.', '#ffd76a');
        } else if (kickBossWin) {
          // 金锅大满贯：最后一口锅端上来，满屏金雨 + 大满贯。
          banner('大 满 贯');
          sfx('pot');
          var px = S.pot ? S.pot.x : S.pos.x + baseGeometry.W * 0.5;
          var py = S.pot ? S.pot.y - 80 : viewport().h - 90;
          fxPush({ type: 'flash', life: .38, a: .22 });
          fxPush({ type: 'ring', x: px, y: py, r1: 340, w: 15, life: 1.0 });
          fxPush({ type: 'ring', x: px, y: py, r1: 230, w: 8, life: .7 });
          fxPush({ type: 'char', ch: '满', x: Math.min(viewport().w - 110, px + 150), y: Math.max(110, py - 120), size: 120, life: 1.5, rot: .1 });
          for (var fi = 0; fi < 26; fi++) {
            fxPush({ type: 'ink', x: px + rnd(-80, 80), y: py - rnd(20, 150), ang: rnd(0, 6.28), spd: rnd(130, 420),
              r0: rnd(5, 14), r1: 1.5, life: rnd(.45, .95), seed: rnd(0, 999), dark: false, a: .85 });
          }
          for (var fj = 0; fj < 8; fj++) {
            fxPush({ type: 'streak', x: px + rnd(-80, 80), y: py - rnd(20, 120), ang: rnd(0, 6.28),
              len: rnd(110, 260), w: rnd(2, 5), life: rnd(.25, .55) });
          }
          later(1700, function () { showResult(true); });
        } else {
          banner('踢 飞');
          fxPush({ type: 'flash', life: .3, a: .2 });
        }
        if (!kickBossWin) later(S.mode === 'kick' ? 1200 : 1500, function () { showResult(true); });
      } else {
        playAction(F.FIGHT_ACTIONS.smug, 1);
        sfx('ding'); addShake(20);
        banner('倒 下');
        later(1200, function () { showResult(false); });
      }
      updateHud();
      updateHint();
      updateCursor();
    }

    function tick(dt, ts) {
      if (!active) return;
      S.shake = Math.max(0, S.shake - dt * 90);

      if (!S.ended) {
        if (S.mode === 'fist' && S.holdCharging) {
          if (nowMs() - S.holdStart > 120) S.charge = Math.min(1.25, S.charge + dt);
        }
        if (S.mode === 'kick' && S.charging) {
          S.meterPos += S.meterDir * dt / 0.8;
          if (S.meterPos >= 1) { S.meterPos = 1; S.meterDir = -1; }
          else if (S.meterPos <= 0) { S.meterPos = 0; S.meterDir = 1; }
        }

        var cfg = F.fightConfig(S.mode, S.variant);
        var aiOn = !cfg.ai || S.aiStarted;
        if (S.dmgBoostT > 0) S.dmgBoostT = Math.max(0, S.dmgBoostT - dt);
        if (S.frenzyT > 0) S.frenzyT = Math.max(0, S.frenzyT - dt);
        if (S.invuln > 0) S.invuln = Math.max(0, S.invuln - dt);
        if (S.tpWind > 0) {
          S.tpWind -= dt;
          if (S.tpWind <= 0) { S.tpWind = 0; teleport(); }
        }
        if (S.mode === 'fist' && S.combo > 0 && nowMs() - S.lastHit > S.comboWindow) S.combo = 0;

        if (S.staggering) {
          S.staggerT -= dt;
          if (S.staggerT <= 0 || S.staggerDmg >= F.FIGHT_EVENTS.launchThreshold) launchBoss();
        } else if (S.posture > 0) {
          S.posture = Math.max(0, S.posture - dt * 6);
        }

        if (aiOn && !S.flurry && !S.pos.flying && !S.pos.returning) updateBoss(dt);

        if (S.mode === 'fist' && S.bouncing) updateFistFlight(dt);
        if (S.mode === 'kick' && S.pos.flying) updateKickFlight(dt);
        if (!S.ended) updateProjectiles(dt);

        if (!S.ended && cfg.ai && S.mode === 'fist') {
          S.nextMole -= dt;
          S.nextShell -= dt;
          if (S.nextMole <= 0 && (S.bs.state === 'idle' || S.bs.state === 'walk') && hasAtlasAction(F.FIGHT_ACTIONS.peek)) {
            S.nextMole = rnd(F.FIGHT_EVENTS.moleSlot[0], F.FIGHT_EVENTS.moleSlot[1]);
            bossMole();
          }
          if (S.nextShell <= 0 && (S.bs.state === 'idle' || S.bs.state === 'walk')) {
            S.nextShell = rnd(F.FIGHT_EVENTS.shellSlot[0], F.FIGHT_EVENTS.shellSlot[1]);
            bossShell();
          }
        }

        if (!S.ended && cfg.waves && aiOn) {
          S.waveT += dt;
          if (S.waveT >= F.FIGHT_EVENTS.waveMs / 1000 && S.wave < F.FIGHT_EVENTS.wavesMax) {
            S.wave++;
            S.waveT = 0;
            banner('第 ' + S.wave + ' 波');
            if (Math.random() < F.FIGHT_EVENTS.waveEventChance) rollEvent();
          }
        }

        if (S.mode === 'kick' && S.pos.returning && !S.pos.flying) updateKickReturn(dt);
      }

      applyPetPose();
      fxStep(ts);
      updateHud();
      updateCursor();
    }

    /* ============================================================
     * 输入
     * ============================================================ */
    function onPointerDown(evt) {
      if (!active || destroyed || S.ended) return;
      var target = evt.target;
      if (target && target.closest && target.closest('button[data-fg-act], .fg-result, .fg-panel')) return;
      if (typeof evt.button === 'number' && evt.button !== 0) return;
      hover.x = evt.clientX;
      hover.y = evt.clientY;
      hover.inside = true;
      updateCursor();
      try { evt.preventDefault(); } catch (_) { /* ignore */ }
      audio();
      if (S.proj.length && parryAt(evt.clientX, evt.clientY)) return;
      if (S.mole) {
        moleHit(evt.clientX, evt.clientY);
        return;
      }
      if (S.mode === 'kick') {
        if (S.pos.flying) {
          if (hitPet(evt.clientX, evt.clientY)) chaseKick(evt.clientX, evt.clientY);
          return;
        }
        if (S.pos.returning || S.flurry || S.charging) return;
        if (S.bs.state !== 'morph' && hitPet(evt.clientX, evt.clientY)) kickStart(evt);
        return;
      }
      if (S.bs.state !== 'morph' && hitPet(evt.clientX, evt.clientY)) {
        punch();
        if (!S.ended && S.bs.state !== 'launched' && S.bs.state !== 'blurred' && S.bs.state !== 'downed') {
          S.holdCharging = true;
          S.holdStart = nowMs();
          S.charge = 0;
          pointer = { id: evt.pointerId };
          try { layerEl.setPointerCapture(evt.pointerId); } catch (_) { /* ignore */ }
        }
      }
    }

    /**
     * 右键弹反（含左键按住蓄力时的第二键）。
     * 浏览器在左键已按下时不会再派发第二次 pointerdown（只发 mousedown），
     * 所以右键必须走 mousedown；否则“一边瞄准一边弹反”会完全收不到事件。
     */
    function onMouseDown(evt) {
      if (!active || destroyed || S.ended) return;
      if (typeof evt.button === 'number' && evt.button === 2) {
        var target = evt.target;
        if (target && target.closest && target.closest('button[data-fg-act], .fg-result, .fg-panel')) return;
        hover.x = evt.clientX;
        hover.y = evt.clientY;
        hover.inside = true;
        audio();
        if (S.proj.length && parryAt(evt.clientX, evt.clientY)) {
          try { evt.preventDefault(); } catch (_) { /* ignore */ }
        }
        updateCursor();
      }
    }

    function onPointerMove(evt) {
      if (!active || destroyed) return;
      if (pointer && pointer.id !== undefined && evt.pointerId !== undefined && pointer.id !== evt.pointerId) return;
      hover.x = evt.clientX;
      hover.y = evt.clientY;
      hover.inside = true;
      if (S.mode === 'kick' && S.charging) {
        var c = petCenter();
        var dx = evt.clientX - c.x;
        var dy = evt.clientY - c.y;
        var len = Math.hypot(dx, dy);
        if (len > 14) { S.aimX = dx / len; S.aimY = dy / len; }
      }
      updateCursor();
    }

    /**
     * 游戏层盖住宿主 canvas 后，宿主的 pointer 光标逻辑收不到事件，必须由本层接管。
     * 光标与真正可点的判定保持同一套规则：能点击猪身/地鼠头/飞行食物时是 pointer，
     * 正在按住蓄力/瞄准时保持 pointer（拖出猪身也不掉），其余区域 default。
     * 结果卡/按钮仍由各自 CSS 决定（按钮本来就是 pointer）。
     */
    function isClickableAt(x, y) {
      if (!active || destroyed || S.ended || !S.playing) return false;
      for (var i = S.proj.length - 1; i >= 0; i--) {
        var p = S.proj[i];
        if (p.mode === 'throw' && Math.hypot(x - p.x, y - p.y) <= p.r + 30) return true;
      }
      if (S.mole) {
        if (S.mole.pending) return false;
        return Math.hypot(x - S.mole.x, y - S.mole.y) <= 52;
      }
      if (S.bs.state === 'mole' || S.bs.state === 'morph') return false;
      if (S.mode === 'kick') {
        if (S.pos.flying) return hitPet(x, y);
        if (S.pos.returning || S.flurry) return false;
        if (S.kickMax > 0 && S.kicks >= S.kickMax) return false;
        return hitPet(x, y);
      }
      if (S.bs.state === 'blurred' || S.bs.state === 'downed') return false;
      return hitPet(x, y);
    }

    function updateCursor() {
      if (!layerEl || !layerEl.style) return;
      var cursor = 'default';
      if (!S.ended && hover.inside) {
        if (S.charging || S.holdCharging || pointer || isClickableAt(hover.x, hover.y)) {
          cursor = 'pointer';
        }
      }
      if (layerEl.style.cursor !== cursor) layerEl.style.cursor = cursor;
    }

    function onPointerEnter(evt) {
      if (!active || destroyed) return;
      hover.x = evt.clientX;
      hover.y = evt.clientY;
      hover.inside = true;
      updateCursor();
    }

    function onPointerLeave() {
      hover.inside = false;
      updateCursor();
    }

    function onPointerUp(evt) {
      if (!active || destroyed) return;
      // 右键弹反的 pointerup 不能误触发左键松手（否则瞄准中右键会被当成“踢出去”）。
      if (typeof evt.button === 'number' && evt.button !== 0) return;
      if (pointer && pointer.id !== undefined && evt.pointerId !== undefined && pointer.id !== evt.pointerId) return;
      if (S.mode === 'kick' && S.charging) {
        kickRelease();
      } else if (S.mode === 'fist' && S.holdCharging) {
        var c = S.charge;
        S.holdCharging = false;
        S.charge = 0;
        if (c >= 0.15 && !S.ended) releaseCharge(c);
      }
      finishPointer();
      updateCursor();
    }

    function onPointerCancel() {
      if (!active || destroyed) return;
      S.charging = false;
      S.holdCharging = false;
      S.charge = 0;
      S.meterPos = 0;
      if (refs.power) refs.power.style.display = 'none';
      finishPointer();
      updateCursor();
    }

    function finishPointer() {
      if (pointer && layerEl) {
        try { layerEl.releasePointerCapture(pointer.id); } catch (_) { /* ignore */ }
      }
      pointer = null;
    }

    function onContextMenu(evt) {
      try { evt.preventDefault(); evt.stopPropagation(); } catch (_) { /* ignore */ }
    }
    function onWinContextMenu(evt) {
      if (!active || destroyed) return;
      var path = null;
      try { path = evt.composedPath ? evt.composedPath() : null; } catch (_) { path = null; }
      if (path && path.indexOf(layerEl) < 0) return;
      try { evt.preventDefault(); evt.stopImmediatePropagation(); } catch (_) { /* ignore */ }
    }

    function onKeyDown(evt) {
      if (!active || destroyed) return;
      if (evt && (evt.key === 'Escape' || evt.key === 'Esc')) {
        try { evt.preventDefault(); } catch (_) { /* ignore */ }
        hostExit();
      }
    }

    /** 游戏是整页接管态：滚轮不要穿透去滚下面的宿主页面。 */
    function onWheel(evt) {
      if (!active || destroyed) return;
      try { evt.preventDefault(); } catch (_) { /* ignore */ }
    }

    /** 切走窗口/失焦时指针不会再 up：取消蓄力，避免回来后一直“按住”。 */
    function onBlur() {
      if (!active || destroyed) return;
      hover.inside = false;
      if (S.charging || S.holdCharging) onPointerCancel();
      updateCursor();
    }

    function onResize() {
      if (!active || destroyed) return;
      try { refreshGeometry(); } catch (_) { /* ignore */ }
      resizeCanvas();
      if (!S.pos.flying) clampPos();
      S.home.x = homeTopLeft().x;
      S.home.y = homeTopLeft().y;
      if (S.pot) {
        var range = potXRange();
        S.pot.r = F.FIGHT_NUMBERS.potRadius;
        S.pot.x = clamp(S.pot.x, range.min, range.max);
        S.pot.y = potFloorY();
      }
      aimPreview = null;
      updateHud();
    }

    function onClick(evt) {
      var btn = evt.target && evt.target.closest ? evt.target.closest('[data-fg-act]') : null;
      if (!btn) return;
      try { evt.preventDefault(); evt.stopPropagation(); } catch (_) { /* ignore */ }
      var act = btn.getAttribute('data-fg-act');
      if (act === 'mode' || act === 'variant') {
        var value = btn.getAttribute('data-fg-value');
        if (act === 'mode') {
          if (value !== S.mode) startRound(value, S.variant);
        } else if (value !== S.variant) {
          startRound(S.mode, value);
        }
        return;
      }
      if (act === 'sound') {
        soundOn = !soundOn;
        writeSoundPref(soundOn);
        updateModeButtons();
        return;
      }
      if (act === 'exit' || act === 'quit') {
        hostExit();
        return;
      }
      if (act === 'again') {
        startRound(S.mode, S.variant);
        return;
      }
      if (act === 'switch') {
        startRound(S.mode === 'fist' ? 'kick' : 'fist', S.variant);
      }
    }

    function hasAtlasAction(name) {
      try { return !!(renderer && typeof renderer.hasAction === 'function' && renderer.hasAction(name)); }
      catch (_) { return false; }
    }

    function addShake(n) {
      S.shake = Math.min(26, S.shake + n);
    }

    function hitFeedback(dir) {
      try { renderer.squash(); } catch (_) { /* ignore */ }
      // 尽量让每一拳都有“白光一下”的反馈。filter 不参与 canvas transform。
      setPetFilter('brightness(1.75) saturate(.8)');
      later(90, function () { if (!S.ended) setPetFilter(''); });
      S.bs.lastHitDir = dir;
    }

    /* ============================================================
     * 老七拳
     * ============================================================ */
    function punch() {
      if (!active || !S.playing || S.mode !== 'fist' || S.ended) return;
      var t = nowMs();
      if (t < S.nextPunch) return;
      S.nextPunch = t + 84;

      var W = baseGeometry.W, H = baseGeometry.H;
      var px = S.pos.x + W * 0.52 + rnd(-26, 26);
      var py = S.pos.y + H * 0.34 + rnd(-18, 18);
      side = -side;
      var st = S.bs.state;

      if (st === 'tel' || st === 'attack') return;
      if (st === 'blurred') { comic(px, py, '追不上！', '#9aa4b2'); return; }
      if (st === 'downed') return;
      if (st === 'launched') { chaseHit(px, py); return; }
      if (S.invuln > 0 || S.bs.immune > 0) {
        comic(px, py, '扑空', '#9aa4b2');
        sfx('whoosh');
        return;
      }
      if (st === 'shell') {
        fxPunch(px, py, side, false, function () {
          sfx('clang'); addShake(5); spark(px, py, false);
          spawnDmg(px, py, '叮', '#9fd0ff', 24);
          renderer.squash();
        });
        S.combo = 0;
        return;
      }
      if (st === 'block') {
        fxPunch(px, py, side, false, function () {
          sfx('clang'); addShake(8); spark(px, py, false);
          spawnDmg(px, py, '被挡', '#9fd0ff', 26);
          renderer.squash();
        });
        S.bs.guard = (S.bs.guard || 0) + 1;
        S.combo = 0;
        if (S.bs.guard >= 3) {
          comic(px, py - 70, '破防！', '#ffd76a');
          startStagger();
        }
        return;
      }

      if (t - S.lastHit > S.comboWindow) S.combo = 0;
      S.lastHit = t;
      S.combo++;
      S.maxCombo = Math.max(S.maxCombo, S.combo);
      S.hits++;
      var heavy = S.combo % 7 === 0;
      var stag = S.staggering;
      var dmg = F.punchDamage(S.combo, Math.random, {
        dmgBoost: S.dmgBoostT > 0,
        stagger: stag,
      });
      S.dmg += dmg;
      if (!stag && heavy) addPosture(8);
      if (stag) S.staggerDmg = (S.staggerDmg || 0) + dmg;

      if (S.tpWind > 0) {
        S.tpWind = 0;
        S.bs.tpCd = 4;
        S.breaks = (S.breaks || 0) + 1;
        comic(px, py - 88, '打断瞬移！', '#ffd76a');
        addShake(12);
        sfx('heavy');
        // 必须先把状态从 teleport 拉出来：否则轻拳撞上 hurtCd 时，它会永久停在 teleport。
        if (!S.staggering && st !== 'ko') {
          S.bs.lastAct = 'hurt';
          bossSet('hurt', 0.4, true);
        }
      }

      if (!S.staggering && st !== 'ko') {
        if (heavy) {
          S.bs.lastAct = 'hurt';
          bossSet('hurt', 0.4, true);
        } else if (!(S.bs.hurtCd > 0)) {
          S.bs.hurtCd = 0.9;
          S.bs.lastAct = 'hurt';
          bossSet('hurt', 0.32, true);
        }
      }
      hitFeedback(side > 0 ? 1 : -1);

      fxPunch(px, py, side, heavy, function () {
        sfx(heavy ? 'heavy' : 'punch');
        spawnDmg(px - 86, py - 46 + (S.combo % 3) * 11,
          (stag ? '×2 ' : '') + '+' + dmg,
          stag ? '#ff9a4a' : (heavy ? '#ffd76a' : '#ffffff'),
          heavy ? 44 : 32);
        if (heavy) comic(px, py - 52, pick(['啪！', '咚！', '砰！']), '#ffd76a');
      });

      S.aiStarted = S.aiStarted || F.fightConfig(S.mode, S.variant).ai;
      if (S.dmg >= S.winDmg) { finishRound(true); return; }
      updateHud();
    }

    function releaseCharge(c) {
      if (!active || !S.playing || S.mode !== 'fist' || S.ended) return;
      var perfect = F.isPerfectCharge(c);
      var W = baseGeometry.W, H = baseGeometry.H;
      var px = S.pos.x + W * 0.52 + rnd(-14, 14);
      var py = S.pos.y + H * 0.34 + rnd(-10, 10);
      var st = S.bs.state;
      if (st === 'tel' || st === 'attack') {
        comic(S.pos.x + W * 0.5, S.pos.y + H * 0.1, '打空了', '#9aa4b2');
        return;
      }
      if (st === 'mole' || st === 'morph') return;
      if (S.bs.immune > 0) {
        comic(S.pos.x + W * 0.5, S.pos.y + H * 0.1, '扑空', '#9aa4b2');
        return;
      }
      side = -side;

      if (st === 'shell') {
        if (S.bs.shellPhase !== 'open' || c < 0.15) {
          spawnDmg(px, py, '叮', '#9fd0ff', 30);
          comic(px, py - 40, S.bs.shellPhase === 'open' ? '不够重' : '缝没开', '#9fd0ff');
          sfx('clang'); addShake(6);
          return;
        }
        fxPunch(px, py, side, true, function () {
          breakShell();
        });
        return;
      }

      var dmg = F.chargeDamage(c, perfect, { dmgBoost: S.dmgBoostT > 0 });
      if (st === 'downed' || st === 'launched' || st === 'blurred') return;
      S.combo++;
      S.maxCombo = Math.max(S.maxCombo, S.combo);
      S.hits++;
      S.dmg += dmg;
      S.lastHit = nowMs();
      addPosture(10);
      if (S.tpWind > 0) {
        S.tpWind = 0;
        S.bs.tpCd = 4;
        S.breaks = (S.breaks || 0) + 1;
        comic(px, py - 88, '打断瞬移！', '#ffd76a');
        if (!S.staggering && st !== 'ko') {
          S.bs.lastAct = 'hurt';
          bossSet('hurt', 0.45, true);
        }
      }
      if (S.staggering) S.staggerDmg = (S.staggerDmg || 0) + dmg;
      hitFeedback(side > 0 ? 1 : -1);
      fxPunch(px, py, side, true, function () {
        sfx(perfect ? 'heavy' : 'punch');
        spawnDmg(px - 92, py - 46,
          (perfect ? '完美 ' : '') + '+' + dmg,
          perfect ? '#ffe08a' : '#ffd76a', perfect ? 46 : 38);
        comic(px, py - 60, perfect ? '寸劲！' : '重拳！', '#ffd76a');
      });
      S.aiStarted = S.aiStarted || F.fightConfig(S.mode, S.variant).ai;
      if (S.dmg >= S.winDmg) { finishRound(true); return; }
      updateHud();
    }

    function addPosture(n) {
      if (S.mode !== 'fist' || S.ended || S.staggering || S.bs.immune > 0) return;
      if (!Number.isFinite(n) || n <= 0) return;
      S.posture = Math.min(100, (S.posture || 0) + n);
      if (S.posture >= 100) startStagger();
    }

    function startStagger() {
      if (S.ended || S.staggering || S.mode !== 'fist') return;
      S.bs.state = 'stagger';
      S.bs.t = 0;
      S.bs.guard = 0;
      S.bs.lastAct = 'stagger';
      S.staggering = true;
      S.staggerT = F.FIGHT_NUMBERS.staggerDuration;
      S.staggerDmg = 0;
      S.posture = 0;
      S.staggerCount = (S.staggerCount || 0) + 1;
      S.reticle = null;
      bossSet('stagger', 0, true);
      banner('破 防');
      sfx('ko');
      addShake(18);
      fxPush({ type: 'flash', life: .22, a: .16 });
      fxPush({ type: 'ring', x: S.pos.x + baseGeometry.W * .5, y: S.pos.y + baseGeometry.H * .5, r1: 240, w: 12, life: .7 });
      fxPush({ type: 'dust', x: S.pos.x + baseGeometry.W * .5, y: S.pos.y + baseGeometry.H * .85, life: .7, seed: rnd(0, 99) });
    }

    function launchBoss() {
      if (S.mode !== 'fist' || S.ended) return;
      S.staggering = false;
      S.staggerT = 0;
      S.staggerDmg = 0;
      S.bs.lastAct = 'launched';
      bossSet('launched', 0, true);
      var vp = viewport();
      var dir = S.pos.x + baseGeometry.W * .5 > vp.w * .5 ? -1 : 1;
      S.bouncing = { vx: dir * rnd(620, 820), vy: -rnd(380, 560), bounces: 0, t: 0 };
      S.reticle = null;
      chaseHits = 0;
      lastChaseAt = 0;
      banner('打 飞 了');
      sfx('heavy');
      addShake(26);
      fxPush({ type: 'flash', life: .2, a: .2 });
      spawnDmg(S.pos.x + baseGeometry.W * .5, S.pos.y, '飞了！', '#ffd76a', 46);
    }

    function chaseHit(px, py) {
      if (S.ended) return;
      var t = nowMs();
      if (t - lastChaseAt < 110) return;
      lastChaseAt = t;
      chaseHits++;
      var dmg = F.chaseDamage(chaseHits);
      S.dmg += dmg;
      S.combo++;
      S.maxCombo = Math.max(S.maxCombo, S.combo);
      S.hits++;
      S.lastHit = t;
      if (S.staggering) S.staggerDmg = (S.staggerDmg || 0) + dmg;
      var sideC = (px > viewport().w * .5) ? 1 : -1;
      fxPunch(px, py, sideC, false, null);
      spawnDmg(px, py - 40, '+' + dmg, '#ffd76a', 28);
      comic(px, py - 74, '连打 ×' + chaseHits, '#ffd76a');
      spark(px, py, false);
      addShake(6);
      sfx('punch');
      renderer.squash();
      if (S.bouncing) { S.bouncing.vx *= 1.20; S.bouncing.vy *= 1.14; }
      if (S.dmg >= S.winDmg) { finishRound(true); return; }
      if (chaseHits >= F.FIGHT_EVENTS.chaseMax
        || (S.bouncing && Math.hypot(S.bouncing.vx, S.bouncing.vy) > 3000)) {
        S.bs.state = 'blurred';
        S.bs.t = 0.9;
        if (S.bouncing) { S.bouncing.vx *= 1.9; S.bouncing.vy *= 1.9; }
        comic(S.pos.x + baseGeometry.W * .5, S.pos.y + baseGeometry.H * .2, '追不上了！', '#ff8a5a');
        addShake(16);
        sfx('whoosh');
      }
      updateHud();
    }

    function updateFistFlight(dt) {
      if (!S.bouncing || S.ended) return;
      var bo = S.bouncing;
      var vp = viewport();
      bo.t += dt;
      S.pos.x += bo.vx * dt;
      S.pos.y += bo.vy * dt;
      bo.vy += 1900 * dt;
      S.pos.rot += bo.vx * dt * 0.03;
      var bd = {
        left: 0, right: Math.max(0, vp.w - baseGeometry.W),
        top: 0, floor: Math.max(0, vp.h - baseGeometry.H - BOTTOM_LIMIT),
      };
      if (S.pos.x < bd.left) { S.pos.x = bd.left; bo.vx = Math.abs(bo.vx) * 0.92; bumpLaunch(); }
      if (S.pos.x > bd.right) { S.pos.x = bd.right; bo.vx = -Math.abs(bo.vx) * 0.92; bumpLaunch(); }
      if (S.pos.y < bd.top) { S.pos.y = bd.top; bo.vy = Math.abs(bo.vy) * 0.9; bumpLaunch(); }
      if (S.pos.y > bd.floor) { S.pos.y = bd.floor; bo.vy = -Math.abs(bo.vy) * 0.72; bumpLaunch(); }
      if (Math.abs(bo.vx) < 420) bo.vx = (bo.vx < 0 ? -1 : 1) * 420;
      if (bo.bounces >= F.FIGHT_EVENTS.launchBounceMax || bo.t > F.FIGHT_EVENTS.launchTimeMax) {
        landBoss();
      }
    }

    function bumpLaunch() {
      S.bouncing.bounces++;
      addShake(12);
      sfx('clang');
      fxPush({ type: 'dust', x: S.pos.x + baseGeometry.W * .5, y: S.pos.y + baseGeometry.H * .85, life: .5, seed: rnd(0, 99) });
    }

    function landBoss() {
      S.bouncing = null;
      S.pos.rot = 0;
      clampPos();
      S.bs.state = 'downed';
      S.bs.t = 1.2;
      S.bs.lastAct = 'downed';
      S.chaseHits = 0;
      chaseHits = 0;
      playAction(F.FIGHT_ACTIONS.getup, 1);
    }

    function startAI() {
      if (F.fightConfig(S.mode, S.variant).ai && !S.aiStarted) S.aiStarted = true;
    }

    /* ============================================================
     * 乐恩脚
     * ============================================================ */
    function isKickBoss() {
      return S.mode === 'kick' && S.variant === 'boss';
    }

    /** 纯揍/老七拳即时入账；金锅模式先记在“本脚”，进锅才结算，踢空作废。 */
    function earnKick(points) {
      if (isKickBoss()) S.kickPending += points;
      else S.score += points;
    }

    function potFloorY() {
      return viewport().h - 14;
    }

    /**
     * 金锅可落点范围：猪的落地中心只能在 [W/2, 屏宽-W/2] 内，
     * 所以锅心必须落在这个范围外扩 r 之内，否则会出现“踢到天边也进不了锅”的死位。
     * 同时让锅身在屏幕内、且不正好压在猪的出生点上（出生时不在锅里）。
     */
    function potXRange() {
      var vp = viewport();
      var W = baseGeometry.W;
      var r = F.FIGHT_NUMBERS.potRadius;
      var cMin = W * 0.5;
      var cMax = Math.max(cMin, vp.w - W * 0.5);
      var minX = Math.max(cMin - r + 36, r + 18);
      var maxX = Math.min(cMax + r - 36, vp.w - r - 18);
      if (maxX < minX) { minX = cMin; maxX = Math.max(cMin, cMax); }
      return { min: minX, max: maxX };
    }

    /** 在可达范围随机摆一口金锅：避开猪的出生位和上一口锅，保证每道菜都得重新瞄。 */
    function placePot() {
      var vp = viewport();
      var W = baseGeometry.W;
      var r = F.FIGHT_NUMBERS.potRadius;
      var range = potXRange();
      var prevX = S.pot ? S.pot.x : null;
      var homeX = S.home.x + W * 0.5;
      var minHome = Math.min(100, vp.w * 0.12);
      var prevGap = Math.min(240, vp.w * 0.32);
      var chosen = null;
      for (var i = 0; i < 40; i++) {
        var x = rnd(range.min, range.max);
        var prevOk = prevX === null || Math.abs(x - prevX) >= prevGap;
        var homeOk = Math.abs(x - homeX) >= minHome;
        if (prevOk && homeOk) { chosen = x; break; }
        if (chosen === null) chosen = x;
      }
      if (chosen === null) chosen = rnd(range.min, range.max);
      S.pot = { x: chosen, y: potFloorY(), r: r };
      potHitAt = 0;
      potMissAt = 0;
      aimPreview = null;
      return S.pot;
    }

    function kickStart(evt) {
      if (!active || !S.playing || S.mode !== 'kick' || S.ended || S.flurry || S.charging) return;
      if (S.pos.flying) return;
      if (S.pos.returning || (S.kickMax > 0 && S.kicks >= S.kickMax)) return;
      S.charging = true;
      S.meterPos = 0;
      S.meterDir = 1;
      S.aimX = 0.85;
      S.aimY = -0.5;
      pointer = { id: evt && evt.pointerId };
      if (evt && layerEl) {
        try { layerEl.setPointerCapture(evt.pointerId); } catch (_) { /* ignore */ }
      }
    }

    function kickRelease() {
      if (!active || !S.charging || S.mode !== 'kick' || S.ended) return;
      S.charging = false;
      if (refs.power) refs.power.style.display = 'none';
      var power = clamp(S.meterPos, 0.18, 1);
      var perfect = power >= 0.78 && power <= 0.92;
      var ax = S.aimX, ay = S.aimY;
      if (Math.abs(ax) < 0.01 && Math.abs(ay) < 0.01) { ax = 1; ay = -0.35; }
      var ang = Math.atan2(ay, ax);
      var c = petCenter();
      S.flurry = true;
      S.kicks++;
      if (S.kickMax > 0) S.kicks = Math.min(S.kicks, S.kickMax);
      S.bounces = 0;
      S.settleT = 0;
      S.kickPending = 0;
      earnKick(F.FIGHT_SCORE.kickBase);
      S.lastHit = nowMs();
      if (perfect) {
        earnKick(F.FIGHT_SCORE.kickPerfect);
        spawnDmg(c.x, c.y - 74, '完美 +80', '#ffd76a', 30);
        fxPush({ type: 'ring', x: c.x, y: c.y, r1: 190, w: 10, life: .5 });
        addShake(8);
        sfx('ding');
      }
      S.reticle = null;
      S.tpWind = 0;
      updateHud();
      fxKickFlurry(c.x, c.y, ang);
      later(440, function () {
        if (S.ended) return;
        S.flurry = false;
        var speed = (620 + power * 1520) * (perfect ? 1.28 : 1);
        S.pos.flying = true;
        S.pos.vx = ax * speed;
        S.pos.vy = Math.min(ay, -0.15) * speed * 0.85;
        S.pos.rot = 0;
        S.bs.state = 'launched';
        S.bs.t = 0;
        S.reticle = null;
        S.bs.lastAct = 'launched';
        if (F.fightConfig(S.mode, S.variant).ai) S.aiStarted = true;
        playAction(F.FIGHT_ACTIONS.air, 1);
        sfx('whoosh');
        addShake(10);
        updateHud();
      });
    }

    function chaseKick(x, y) {
      if (!S.pos.flying || S.ended) return;
      S.pos.vx *= 1.12;
      S.pos.vy = Math.min(S.pos.vy, 0) - 620;
      earnKick(F.FIGHT_SCORE.chaseKick);
      S.lastHit = nowMs();
      sfx('heavy');
      addShake(10);
      var tx = S.pos.x + baseGeometry.W * .5;
      var ty = S.pos.y + baseGeometry.H * .35;
      spawnDmg(tx, ty, '追踢 +90', '#9fe0ff', 26);
      fxPush({ type: 'foot', x: tx, y: ty, rot: Math.atan2(S.pos.vy, S.pos.vx), life: .2, sc: .95 });
      fxPush({ type: 'ring', x: tx, y: ty, r1: 120, w: 7, life: .4 });
      for (var q = 0; q < 8; q++) {
        fxPush({ type: 'ink', x: tx, y: ty, ang: rnd(0, 6.28), spd: rnd(120, 320),
          r0: rnd(5, 12), r1: 2, life: rnd(.25, .45), seed: rnd(0, 999), dark: Math.random() < .4 });
      }
      renderer.squash();
      updateHud();
    }

    function updateKickFlight(dt) {
      if (!S.pos.flying || S.ended) return;
      var vp = viewport();
      var p = S.pos;
      p.vy += KICK_GRAV * dt;
      p.vx *= (1 - 0.28 * dt);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vx * dt * 0.03;
      S.airTotal += dt;
      earnKick(dt * F.FIGHT_SCORE.airPerSecond);
      var bd = {
        left: 0, right: Math.max(0, vp.w - baseGeometry.W),
        top: 0, floor: Math.max(0, vp.h - baseGeometry.H - BOTTOM_LIMIT),
      };
      if (p.x < bd.left) { p.x = bd.left; p.vx = Math.abs(p.vx) * 0.78; kickWallHit(8, p.y + baseGeometry.H * .5, Math.abs(p.vx)); }
      if (p.x > bd.right) { p.x = bd.right; p.vx = -Math.abs(p.vx) * 0.78; kickWallHit(vp.w - 8, p.y + baseGeometry.H * .5, Math.abs(p.vx)); }
      if (p.y < bd.top) { p.y = bd.top; p.vy = Math.abs(p.vy) * 0.78; kickWallHit(p.x + baseGeometry.W * .5, 8, Math.abs(p.vy)); }
      if (p.y > bd.floor) {
        p.y = bd.floor;
        if (Math.abs(p.vy) > 160) {
          p.vy = -Math.abs(p.vy) * 0.78;
          kickWallHit(p.x + baseGeometry.W * .5, vp.h - 12, Math.abs(p.vy));
        } else {
          p.vy = 0;
        }
        p.vx *= 0.86;
      }
      var speed = Math.hypot(p.vx, p.vy);
      if (p.y >= bd.floor - 1 && speed < 70) {
        S.settleT += dt;
        if (S.settleT > 0.22) settleKick();
      } else {
        S.settleT = 0;
      }
    }

    function kickWallHit(x, y, impact) {
      S.bounces++;
      var gain = Math.round(F.FIGHT_SCORE.wall * Math.max(0.35, 1 - S.bounces * 0.12));
      earnKick(gain);
      sfx('wall');
      addShake(clamp(impact / 40, 6, 20));
      addCrack(x, y);
      comic(x, y - 30, pick(['咚！', '哐！', '砰！']), '#ffd76a');
      spawnDmg(x, y, '+' + gain, '#ffd76a', 26);
      fxPush({ type: 'ring', x: x, y: y, r1: 90, w: 6, life: .4 });
      for (var i = 0; i < 6; i++) {
        fxPush({ type: 'ink', x: x, y: y, ang: rnd(0, 6.28), spd: rnd(60, 180),
          r0: rnd(6, 14), r1: 2, life: rnd(.25, .5), seed: rnd(0, 999), dark: true });
      }
      fxPush({ type: 'dust', x: x, y: y, life: .4, seed: rnd(0, 99) });
      updateHud();
    }

    function settleKick() {
      S.pos.flying = false;
      S.pos.vx = 0;
      S.pos.vy = 0;
      S.pos.rot = 0;
      S.settleT = 0;
      S.bs.t = 0;
      if (isKickBoss()) {
        resolveKickLanding();
        return;
      }
      if (S.kicks >= S.kickMax) {
        finishRound(true);
        return;
      }
      S.bs.state = 'idle';
      S.bs.t = 3;
      S.bs.lastAct = '';
      S.pos.returning = true;
      S.reticle = null;
      playAction(F.FIGHT_ACTIONS.sigh, 1);
      clampPos();
    }

    /**
     * 金锅大满贯的落点判定：
     *   · 进锅：本脚待结算踢技分 + 上菜/一杆/干净奖励一并入账；3 锅即 KO；
     *   · 没进：本脚分数作废（不惩罚爱心，但食物还在飞），猪得意一下再回原位，锅不动，可再踢。
     */
    function resolveKickLanding() {
      var pot = S.pot;
      var pigX = S.pos.x + baseGeometry.W * 0.5;
      var hit = !!pot && Math.abs(pigX - pot.x) <= pot.r;
      S.reticle = null;
      S.flurry = true;
      S.bs.t = 3;
      S.bs.lastAct = '';
      S.bs.state = 'idle';

      if (!hit) {
        S.potMisses++;
        S.kickPending = 0;
        potResolve = 'miss';
        potMissAt = nowMs();
        playAction(F.FIGHT_ACTIONS.smug, 1);
        sfx('miss');
        addShake(4);
        comic(pigX, S.pos.y - 14, pick(['没进！', '差一点', '手滑了']), '#c9d3e6');
        spawnDmg(pigX, S.pos.y - 42, '本脚不计分', '#aeb9cc', 24);
        if (pot) fxPush({ type: 'ring', x: pot.x, y: pot.y - 72, r1: 150, w: 5, life: .42 });
        updateHud();
        later(650, function () {
          if (S.ended || !active || destroyed) return;
          potResolve = '';
          S.flurry = false;
          S.pos.returning = true;
          S.bs.state = 'idle';
          S.bs.t = 3;
          S.reticle = null;
          playAction(F.FIGHT_ACTIONS.sigh, 1);
          clampPos();
          updateHud();
        });
        return;
      }

      var firstTry = S.potMisses === 0;
      var clean = S.bounces === 0;
      var pending = Math.max(0, Math.round(S.kickPending || 0));
      var bonus = F.potBonus(firstTry, clean);
      S.kickPending = 0;
      S.potMisses = 0;
      S.pots++;
      S.score += pending + bonus;
      potResolve = 'hit';
      potHitAt = nowMs();
      S.proj = [];
      S.reticle = null;
      S.bs.t = 3;
      S.bs.lastAct = '';
      S.bs.state = 'idle';
      playAction(F.FIGHT_ACTIONS.sigh, 1);

      var px = pot.x, py = pot.y;
      var finalPot = S.pots >= S.potGoal;
      sfx('pot');
      sfx('ding');
      addShake(finalPot ? 22 : 16);
      fxPush({ type: 'flash', life: .24, a: .16 });
      fxPush({ type: 'ring', x: px, y: py - 74, r1: 250, w: 11, life: .7 });
      fxPush({ type: 'ring', x: px, y: py - 74, r1: 160, w: 6, life: .45 });
      fxPush({ type: 'burst', x: px, y: py - 86, r: 120, life: .22 });
      for (var i = 0; i < 18; i++) {
        fxPush({ type: 'ink', x: px + rnd(-48, 48), y: py - 84, ang: rnd(-2.6, -0.5), spd: rnd(130, 380),
          r0: rnd(5, 13), r1: 1.5, life: rnd(.4, .85), seed: rnd(0, 999), dark: false, a: .8 });
      }
      for (var j = 0; j < 6; j++) {
        fxPush({ type: 'streak', x: px + rnd(-30, 30), y: py - 92, ang: rnd(-2.6, -0.5), len: rnd(100, 220),
          w: rnd(2, 5), life: rnd(.22, .42) });
      }
      // 分数拆开飘在锅口上方：上菜底分 / 本脚踢技 / 一杆上菜 · 干净利落（零反弹）
      spawnDmg(px, py - 252, '上菜 +' + F.FIGHT_SCORE.pot, '#ffd76a', 38);
      if (pending > 0) spawnDmg(px, py - 216, '本脚 +' + pending, '#9fe0ff', 25);
      var bonusBits = [];
      if (firstTry) bonusBits.push('一杆上菜 +' + F.FIGHT_SCORE.potFirstTry);
      if (clean) bonusBits.push('干净利落 +' + F.FIGHT_SCORE.potClean);
      if (bonusBits.length) spawnDmg(px, py - 180, bonusBits.join(' · '), '#b8ffb6', 24);
      if (!finalPot) banner(firstTry ? '一 杆 上 菜' : '上 菜');
      updateHud();

      if (finalPot) {
        finishRound(true);
        return;
      }

      var oldPot = { x: px, y: py };
      later(1250, function () {
        if (S.ended || !active || destroyed) return;
        potResolve = '';
        S.potMisses = 0;
        S.pos.returning = false;
        S.pos.flying = false;
        S.pos.vx = 0; S.pos.vy = 0; S.pos.rot = 0;
        S.pos.x = S.home.x; S.pos.y = S.home.y;
        S.flurry = false;
        S.bs.state = 'idle';
        S.bs.t = rnd(0.55, 0.95);
        S.bs.atkCd = Math.max(S.bs.atkCd || 0, 1.2);
        S.reticle = null;
        S.proj = [];
        playAction(F.FIGHT_ACTIONS.idle, 1);
        setPetOpacity(1);
        setPetFilter('');
        poof(oldPot.x, oldPot.y - 80, false);
        placePot();
        if (S.pot) {
          poof(S.pot.x, S.pot.y - 80, false);
          fxPush({ type: 'ring', x: S.pot.x, y: S.pot.y - 78, r1: 220, w: 8, life: .7 });
          comic(S.pot.x, S.pot.y - 196, '下一道！', '#ffd76a');
        }
        sfx('ding');
        updateHud();
        updateHint();
        updateCursor();
      });
    }

    function updateKickReturn(dt) {
      var k = Math.min(1, dt * 6);
      S.pos.x += (S.home.x - S.pos.x) * k;
      S.pos.y += (S.home.y - S.pos.y) * k;
      S.pos.rot *= (1 - k);
      if (Math.abs(S.pos.x - S.home.x) < 1 && Math.abs(S.pos.y - S.home.y) < 1) {
        S.pos.x = S.home.x;
        S.pos.y = S.home.y;
        S.pos.rot = 0;
        S.pos.returning = false;
        S.bs.state = 'idle';
        S.bs.t = rnd(0.35, 0.8);
        bossSet('idle', S.bs.t, true);
      }
    }

    /* ============================================================
     * Boss 状态机
     * ============================================================ */
    function bossCenter() {
      return { x: S.pos.x + baseGeometry.W * 0.5, y: S.pos.y + baseGeometry.H * 0.42 };
    }

    function foodKind(wave) {
      if (S.mode === 'kick' && S.variant === 'boss') {
        // 金锅模式：金锅本身用 hotpot 图，飞来的食材只用玉米/煎饼，避免和锅看混。
        var kb = ['corn', 'jianbing', 'corn'];
        return kb[Math.min(kb.length - 1, S.pots)] || 'corn';
      }
      var kinds = ['corn', 'jianbing', 'hotpot'];
      return kinds[Math.min(kinds.length - 1, Math.floor((wave - 1) / 2))] || 'corn';
    }

    function pickReticle() {
      var vp = viewport();
      return {
        x: vp.w * (0.20 + Math.random() * 0.26),
        y: vp.h * (0.38 + Math.random() * 0.24),
        r: 62, t: 0, life: 0.62, hit: false,
      };
    }

    function bossSet(state, t, restart) {
      if (S.ended && state !== 'ko') return;
      if (S.bs.state === state && !restart) {
        S.bs.t = t || 0;
        return;
      }
      S.bs.state = state;
      S.bs.t = t || 0;
      var action = null;
      if (state === 'idle') action = F.FIGHT_ACTIONS.idle;
      else if (state === 'walk') action = F.FIGHT_ACTIONS.walk;
      else if (state === 'block') action = F.FIGHT_ACTIONS.block;
      else if (state === 'hurt') action = F.FIGHT_ACTIONS.hurt;
      else if (state === 'tel') action = F.FIGHT_ACTIONS.windup;
      else if (state === 'attack') action = F.FIGHT_ACTIONS.attack;
      else if (state === 'stagger') action = F.FIGHT_ACTIONS.stagger;
      else if (state === 'shell') action = F.FIGHT_ACTIONS.shell;
      else if (state === 'tumble') action = F.FIGHT_ACTIONS.tumble;
      else if (state === 'launched') action = F.FIGHT_ACTIONS.tumble;
      else if (state === 'downed') action = F.FIGHT_ACTIONS.getup;
      else if (state === 'mole') action = F.FIGHT_ACTIONS.peek;
      else if (state === 'ko') action = F.FIGHT_ACTIONS.ko;
      if (state === 'idle') setPetOpacity(1);
      if (state === 'ko') setPetFilter('');
      if (action) playAction(action, state === 'tel' ? 0.75 : (state === 'ko' ? 0.55 : 1));
    }

    function bossWalkTo() {
      var vp = viewport();
      var W = baseGeometry.W;
      var center = S.pos.x + W * 0.5;
      var tx;
      if (center > vp.w * 0.5) tx = vp.w * (0.02 + Math.random() * 0.16);
      else tx = vp.w * (0.60 + Math.random() * 0.34);
      tx = clamp(tx, 0, Math.max(0, vp.w - W));
      S.bs.tx = tx;
      S.bs.dir = tx >= S.pos.x ? 1 : -1;
      S.bs.walkT = 0;
      S.bs.lastAct = 'walk';
      bossSet('walk', 0);
      later(120, function () {
        if (S.ended || S.bs.state !== 'walk') return;
        fxPush({ type: 'dust', x: S.pos.x + baseGeometry.W * .5, y: S.pos.y + baseGeometry.H * .92, life: .45, seed: rnd(0, 99) });
      });
    }

    function bossDecide() {
      if (S.ended) return;
      var cfg = F.fightConfig(S.mode, S.variant);
      if (!cfg.ai) { bossWalkTo(); return; }
      var t = nowMs();
      var charging = S.mode === 'kick' ? S.charging : (S.holdCharging && S.charge > 0.3);
      var idlePlayer = t - (S.lastHit || 0) > 2500;
      var pool = F.bossActionPool({
        mode: S.mode,
        variant: S.variant,
        combo: S.combo,
        charging: charging,
        idlePlayer: idlePlayer,
        angry: (S.parryStreak || 0) >= 2,
        atkCd: S.bs.atkCd,
        blkCd: S.bs.blkCd,
        tpCd: S.mode === 'kick' ? 999 : S.bs.tpCd,
        lastAct: S.bs.lastAct,
      });
      var chosen = F.pickBossAction(pool, Math.random());
      S.bs.lastAct = chosen;
      if (chosen === 'attack') { bossTelegraph(); return; }
      if (chosen === 'block') { bossBlock(); return; }
      if (chosen === 'teleport') { startTeleport(); return; }
      // 乐恩脚蓄力时 Boss 不游走：预览/瞄准依赖当前位置，不能一边蓄力一边被带走。
      if (S.mode === 'kick' && S.charging) { bossSet('idle', 0.25, true); return; }
      bossWalkTo();
    }

    function bossBlock() {
      S.bs.lastAct = 'block';
      S.bs.guard = 0;
      S.bs.lastAct = 'block';
      S.bs.blkCd = 6.5;
      bossSet('block', 1.25, true);
      fxPush({ type: 'ring', x: S.pos.x + baseGeometry.W * .5, y: S.pos.y + baseGeometry.H * .45, r1: 150, w: 5, life: .3 });
    }

    function bossTelegraph() {
      var W = baseGeometry.W, H = baseGeometry.H;
      S.bs.lastAct = 'attack';
      S.reticle = pickReticle();
      // 金锅模式：每进一锅 Boss 更急（cd 2.4 → 2.0 → 1.6，留出瞄准/弹反窗口）；老七拳仍按波次。
      S.bs.atkCd = (S.mode === 'kick' && S.variant === 'boss')
        ? Math.max(1.0, 2.4 - S.pots * 0.4) * (S.frenzyT > 0 ? 0.55 : 1)
        : Math.max(1.2, 2.2 - S.wave * 0.1) * (S.frenzyT > 0 ? 0.55 : 1);
      bossSet('tel', 0.62, true);
      sfx('whoosh');
      comic(S.pos.x + W * 0.5, S.pos.y + H * 0.02, '!', '#ff5a3c');
      addShake(4);
    }

    function throwFood(target, speed, kind) {
      var c = bossCenter();
      var ang = Math.atan2(target.y - c.y, target.x - c.x);
      S.proj.push({
        mode: 'throw', kind: kind || foodKind(S.wave),
        x: c.x, y: c.y, vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed,
        r: 32, t: 0, life: 2.2,
        d0: Math.max(1, Math.hypot(target.x - c.x, target.y - c.y)),
        target: { x: target.x, y: target.y },
        rot: rnd(-.3, .3), spin: rnd(-8, 8),
      });
    }

    function bossFire() {
      if (S.ended) return;
      var r = S.reticle;
      if (!r) { bossSet('idle', 0.35, true); return; }
      var kickBoss = S.mode === 'kick' && S.variant === 'boss';
      var speed = kickBoss ? (1000 + S.pots * 60) : (1050 + S.wave * 45);
      throwFood(r, speed);
      S.bs.lastAct = 'attack';
      bossSet('attack', 1.0, true);
      sfx('whoosh');
      try { renderer.squash(); } catch (_) { /* ignore */ }
      // 金锅：0/1/2 锅 → 1/2/3 连发；老七拳按波次 1/2/3 连发。
      var extra = S.mode === 'fist' ? (S.wave >= 5 ? 2 : (S.wave >= 3 ? 1 : 0)) : (kickBoss ? S.pots : 0);
      for (var i = 0; i < extra; i++) {
        (function (k) {
          later(200 + k * 190, function () {
            if (S.ended || S.bs.state === 'ko') return;
            if (S.mode === 'kick' && (S.flurry || S.pos.flying || S.pos.returning || potResolve)) return;
            var r2 = pickReticle();
            throwFood(r2, kickBoss ? (1000 + S.pots * 60) : (1000 + S.wave * 45));
            if (!S.reticle) S.reticle = r2;
            sfx('whoosh');
          });
        })(i);
      }
    }

    function startTeleport() {
      if (S.ended || S.tpWind > 0 || S.invuln > 0) return;
      S.bs.lastAct = 'teleport';
      S.tpWind = F.FIGHT_EVENTS.teleportWind;
      S.bs.state = 'teleport';
      S.bs.t = F.FIGHT_EVENTS.teleportWind;
      S.reticle = null;
      playAction(F.FIGHT_ACTIONS.idle, 1);
      sfx('clang');
      fxPush({ type: 'ring', x: S.pos.x + baseGeometry.W * .5, y: S.pos.y + baseGeometry.H * .5, r1: 170, w: 5, life: .34 });
      for (var k = 0; k < 5; k++) {
        fxPush({ type: 'ink', x: S.pos.x + baseGeometry.W * .5, y: S.pos.y + baseGeometry.H * .5,
          ang: rnd(0, 6.28), spd: rnd(40, 120), r0: rnd(5, 10), r1: 2,
          life: rnd(.2, .35), seed: rnd(0, 999), dark: true, a: .5 });
      }
    }

    function teleport() {
      if (S.ended) return;
      S.invuln = F.FIGHT_EVENTS.teleportInvuln;
      S.bs.tpCd = 5;
      S.bs.state = 'idle';
      S.bs.t = 0.5;
      S.bs.lastAct = '';
      S.tpWind = 0;
      var vp = viewport();
      S.pos.x = clamp(rnd(vp.w * 0.06, vp.w * 0.62), 0, Math.max(0, vp.w - baseGeometry.W));
      S.pos.y = clamp(rnd(vp.h * 0.03, vp.h * 0.24), 0, Math.max(0, vp.h - baseGeometry.H - BOTTOM_LIMIT));
      clampPos();
      S.home.x = S.pos.x;
      S.home.y = S.pos.y;
      bossSet('idle', 0.5, true);
      sfx('whoosh');
      var nx = S.pos.x + baseGeometry.W * .5, ny = S.pos.y + baseGeometry.H * .5;
      for (var j = 0; j < 8; j++) {
        fxPush({ type: 'ink', x: nx, y: ny, ang: rnd(0, 6.28), spd: rnd(60, 190),
          r0: rnd(6, 14), r1: 2, life: rnd(.3, .5), seed: rnd(0, 999), dark: true, a: .6 });
      }
      fxPush({ type: 'ring', x: nx, y: ny, r1: 210, w: 8, life: .42 });
      fxPush({ type: 'flash', life: .18, a: .16 });
    }

    function parryAt(x, y) {
      for (var i = S.proj.length - 1; i >= 0; i--) {
        var p = S.proj[i];
        if (p.mode !== 'throw') continue;
        if (Math.hypot(x - p.x, y - p.y) > p.r + 30) continue;
        S.proj.splice(i, 1);
        S.deflects++;
        S.parryStreak = (S.parryStreak || 0) + 1;
        if (S.mode === 'kick') S.score += F.FIGHT_SCORE.parry;
        var remain = Math.hypot(p.target.x - p.x, p.target.y - p.y);
        var perfect = F.isPerfectParry(remain, p.d0);
        if (S.mode === 'fist') addPosture(perfect ? 34 : 20);
        var c = bossCenter();
        var ang = Math.atan2(c.y - p.y, c.x - p.x);
        var sp = 1500;
        S.proj.push({
          mode: 'back', perfect: perfect, kind: p.kind,
          x: p.x, y: p.y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp,
          r: 30, t: 0, life: 1.2, rot: 0, spin: 16,
        });
        if (!S.proj.some(function (q) { return q.mode === 'throw'; })) S.reticle = null;
        spark(p.x, p.y, perfect);
        sfx(perfect ? 'clang' : 'punch');
        addShake(perfect ? 12 : 6);
        comic(p.x, p.y - 46, perfect ? '完美格挡' : '格挡', perfect ? '#ffd76a' : '#9fe0ff');
        updateHud();
        return true;
      }
      return false;
    }

    function updateProjectiles(dt) {
      if (S.ended) return;
      for (var i = S.proj.length - 1; i >= 0; i--) {
        var p = S.proj[i];
        p.t += dt;
        p.rot += p.spin * dt;
        if (p.t > p.life) { S.proj.splice(i, 1); continue; }
        if (p.mode === 'throw') {
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          var d = Math.hypot(p.target.x - p.x, p.target.y - p.y);
          if (d < 30 + Math.hypot(p.vx, p.vy) * dt) {
            S.proj.splice(i, 1);
            S.reticle = null;
            impactAt(p.target.x, p.target.y);
            hurtPlayer();
            if (S.ended) return;
          }
        } else {
          var cc = bossCenter();
          var ang2 = Math.atan2(cc.y - p.y, cc.x - p.x);
          var spd2 = Math.hypot(p.vx, p.vy) || 1400;
          p.vx = Math.cos(ang2) * spd2;
          p.vy = Math.sin(ang2) * spd2;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          var d2 = Math.hypot(cc.x - p.x, cc.y - p.y);
          if (d2 < 54 + spd2 * dt) {
            S.proj.splice(i, 1);
            bossTakeThrow(p);
          }
        }
      }
    }

    function bossTakeThrow(p) {
      if (S.ended) return;
      // 已经扔回的食物也算“打中”：瞬移前摇被打断，不能带着受击状态瞬走。
      if (S.tpWind > 0) {
        S.tpWind = 0;
        S.bs.tpCd = 4;
      }
      var dmg = p.perfect ? 170 : 90;
      var c = S.pos.x + baseGeometry.W * 0.5;
      var cy = S.pos.y + baseGeometry.H * 0.15;
      if (S.mode === 'fist') {
        S.dmg = Math.min(S.winDmg, S.dmg + dmg);
        addPosture(p.perfect ? 26 : 14);
        spawnDmg(c, cy, (p.perfect ? '完美反击 +' : '扔回 +') + dmg, '#ffd76a', p.perfect ? 34 : 26);
        if (!S.staggering && S.bs.state !== 'launched' && S.bs.state !== 'blurred'
          && S.bs.state !== 'downed' && S.bs.state !== 'mole' && S.bs.state !== 'morph') {
          bossSet('hurt', 0.45, true);
        }
        if (S.dmg >= S.winDmg) { finishRound(true); return; }
      } else {
        S.score += p.perfect ? 120 : 60;
        spawnDmg(c, cy, (p.perfect ? '完美反击 +' : '扔回 +') + (p.perfect ? 120 : 60), '#ffd76a', p.perfect ? 34 : 26);
        if (!S.staggering && S.bs.state !== 'launched' && S.bs.state !== 'downed'
          && S.bs.state !== 'mole' && S.bs.state !== 'morph' && !S.pos.flying && !S.pos.returning) {
          bossSet('hurt', 0.45, true);
        }
      }
      addShake(p.perfect ? 18 : 10);
      sfx(p.perfect ? 'heavy' : 'punch');
      try { renderer.squash(); } catch (_) { /* ignore */ }
      updateHud();
    }

    function impactAt(x, y) {
      addCrack(x, y);
      addShake(30);
      flashRed();
      comic(x, y - 40, '砸中！', '#ff6b6b');
      fxPush({ type: 'burst', x: x, y: y, r: 90, life: .22 });
      fxPush({ type: 'flash', life: .16, a: .18 });
      for (var i = 0; i < 12; i++) {
        fxPush({ type: 'ink', x: x, y: y, ang: rnd(0, 6.28), spd: rnd(120, 340),
          r0: rnd(8, 18), r1: 2, life: rnd(.35, .7), seed: rnd(0, 999), dark: Math.random() < .5 });
      }
    }

    function hurtPlayer() {
      if (S.ended) return;
      var cfg = F.fightConfig(S.mode, S.variant);
      if (!cfg.threat) return;
      S.hearts--;
      S.combo = 0;
      S.parryStreak = 0;
      var vp = viewport();
      spawnDmg(vp.w * 0.34, vp.h * 0.52, '-1 ♥', '#ff6b6b', 40);
      if (S.hearts <= 0) {
        finishRound(false);
        return;
      }
      updateHud();
    }

    function updateBoss(dt) {
      if (S.ended) return;
      var b = S.bs;
      b.atkCd = Math.max(0, (b.atkCd || 0) - dt);
      b.blkCd = Math.max(0, (b.blkCd || 0) - dt);
      b.tpCd = Math.max(0, (b.tpCd || 0) - dt);
      b.immune = Math.max(0, (b.immune || 0) - dt);
      b.hurtCd = Math.max(0, (b.hurtCd || 0) - dt);
      var vp = viewport();

      if (b.state === 'idle') {
        b.t -= dt;
        if (b.t <= 0) bossDecide();
        return;
      }
      if (b.state === 'walk') {
        if (S.mode === 'kick' && S.charging) { bossSet('idle', 0.25, true); return; }
        var dx = b.tx - S.pos.x;
        var step = 360 * dt;
        b.walkT = (b.walkT || 0) + dt;
        if (Math.abs(dx) <= step || b.walkT > 4.2) {
          if (Math.abs(dx) <= step) S.pos.x = b.tx;
          bossSet('idle', rnd(0.35, 0.95));
        } else {
          S.pos.x += Math.sign(dx) * step;
          b.dustT = (b.dustT || 0) - dt;
          if (b.dustT <= 0) {
            b.dustT = 0.26;
            fxPush({ type: 'dust', x: S.pos.x + baseGeometry.W * .5, y: S.pos.y + baseGeometry.H * .93, life: .45, seed: rnd(0, 99) });
          }
        }
        return;
      }
      if (b.state === 'tel') {
        if (S.reticle) S.reticle.t += dt;
        b.t -= dt;
        if (b.t <= 0) bossFire();
        return;
      }
      if (b.state === 'attack') {
        b.t -= dt;
        if (b.t <= 0) bossSet('idle', rnd(0.3, 0.7));
        return;
      }
      if (b.state === 'block') {
        b.t -= dt;
        if (b.t <= 0) bossSet('idle', rnd(0.3, 0.7));
        return;
      }
      if (b.state === 'hurt') {
        b.t -= dt;
        if (b.t <= 0) bossSet('idle', rnd(0.2, 0.5));
        return;
      }
      if (b.state === 'shell') {
        b.t -= dt;
        b.shellT -= dt;
        if (b.shellT <= 0) {
          if (b.shellPhase === 'closed') {
            b.shellPhase = 'open';
            b.shellT = F.FIGHT_EVENTS.shellOpen;
            sfx('ding');
            fxPush({ type: 'ring', x: S.pos.x + baseGeometry.W * .5, y: S.pos.y + baseGeometry.H * .45, r1: 150, w: 6, life: .3 });
          } else {
            b.shellPhase = 'closed';
            b.shellT = F.FIGHT_EVENTS.shellClosed;
            b.shellCycles++;
            if (b.shellCycles >= F.FIGHT_EVENTS.maxShellCycles) {
              bossSet('idle', 0.5, true);
              b.immune = 0;
              comic(S.pos.x + baseGeometry.W * .5, S.pos.y + baseGeometry.H * .1, '没破开…', '#9aa4b2');
              fxPush({ type: 'ring', x: S.pos.x + baseGeometry.W * .5, y: S.pos.y + baseGeometry.H * .45, r1: 150, w: 4, life: .3 });
              return;
            }
          }
        }
        if (b.t <= 0) bossSet('idle', 0.5);
        return;
      }
      if (b.state === 'mole') {
        var m = S.mole;
        if (!m) { bossSet('idle', 0.3, true); return; }
        m.t += dt;
        m.until -= dt;
        if (m.until <= 0 || m.hits >= 8) {
          endMole();
          return;
        }
        if (!m.pending && m.t > 1.05) molePop();
        return;
      }
      if (b.state === 'blurred') {
        b.t -= dt;
        if (b.t <= 0) landBoss();
        return;
      }
      if (b.state === 'downed') {
        b.t -= dt;
        if (b.t <= 0) {
          b.immune = 1.5;
          bossSet('idle', 0.25, true);
        }
        return;
      }
      if (b.state === 'stagger' || b.state === 'launched' || b.state === 'teleport' || b.state === 'morph' || b.state === 'ko') {
        return;
      }
      // 未知状态：回待机，避免永久卡死
      bossSet('idle', 0.35, true);
    }

    function bossMole() {
      if (S.mode !== 'fist' || S.ended) return;
      cancelPointer();
      S.bs.lastAct = 'mole';
      S.mole = null;
      S.reticle = null;
      S.bs.state = 'morph';
      S.bs.t = 0.5;
      S.bs.tpCd = 6;
      var cx = S.pos.x + baseGeometry.W * .5, cy = S.pos.y + baseGeometry.H * .45;
      poof(cx, cy, true);
      later(90, function () { setPetOpacity(0); });
      later(240, function () {
        if (S.ended) return;
        var vp = viewport();
        S.bs.state = 'mole';
        S.bs.t = 0;
        S.mole = { x: 0, y: 0, t: 0, hits: 0, until: 6.5, pending: false };
        setPetOpacity(1);
        molePop();
        playAction(F.FIGHT_ACTIONS.peek, 1);
        banner('打 地 鼠');
        sfx('ding');
        updateHud();
      });
    }

    function molePop() {
      var m = S.mole;
      if (!m) return;
      var vp = viewport();
      m.x = rnd(vp.w * 0.12, vp.w * 0.88);
      m.y = rnd(vp.h * 0.18, vp.h * 0.82);
      m.t = 0;
      // 只露头：把“头”的中心放到随机的洞口位置（和独立样片一致）。
      S.pos.x = m.x - baseGeometry.W * 0.5;
      S.pos.y = m.y - baseGeometry.H * 0.64;
      fxPush({ type: 'dust', x: m.x, y: m.y + 30, life: .45, seed: rnd(0, 99) });
      fxPush({ type: 'dust', x: m.x + rnd(-20, 20), y: m.y + 26, life: .4, seed: rnd(0, 99) });
      sfx('whoosh');
    }

    function endMole() {
      var hx = S.mole ? S.mole.x : S.pos.x + baseGeometry.W * .5;
      var hy = S.mole ? S.mole.y : S.pos.y + baseGeometry.H * .5;
      S.mole = null;
      S.bs.state = 'morph';
      S.bs.t = 0.6;
      S.bs.lastAct = '';
      poof(hx, hy, false);
      setPetOpacity(0);
      later(220, function () {
        if (S.ended) return;
        var vp = viewport();
        S.pos.x = clamp(rnd(vp.w * 0.12, Math.max(vp.w * 0.12, vp.w - baseGeometry.W - 12)), 0, Math.max(0, vp.w - baseGeometry.W));
        S.pos.y = clamp(rnd(vp.h * 0.08, Math.max(vp.h * 0.08, vp.h - baseGeometry.H - 24)), 0, Math.max(0, vp.h - baseGeometry.H - BOTTOM_LIMIT));
        setPetOpacity(1);
        bossSet('idle', 0.6, true);
        poof(S.pos.x + baseGeometry.W * .5, S.pos.y + baseGeometry.H * .45, true);
        updateHud();
      });
    }

    function moleHit(x, y) {
      var m = S.mole;
      if (!m || m.pending) return false;
      if (Math.hypot(x - m.x, y - m.y) > 52) return false;
      m.pending = true;
      m.hits++;
      var dmg = F.moleHitDamage(S.combo);
      var sideM = (m.x > viewport().w * 0.5) ? 1 : -1;
      fxPunch(m.x, m.y, sideM, false, function () {
        if (S.ended) return;
        S.dmg += dmg;
        S.combo++;
        S.maxCombo = Math.max(S.maxCombo, S.combo);
        S.hits++;
        S.lastHit = nowMs();
        spawnDmg(m.x, m.y - 96, '+' + dmg, '#ffd76a', 30);
        comic(m.x, m.y - 130, pick(['咚！', '啪！', 'bop']), '#ffd76a');
        spark(m.x, m.y, false);
        addShake(7);
        sfx('punch');
        try { renderer.squash(); } catch (_) { /* ignore */ }
        if (S.dmg >= S.winDmg) { finishRound(true); return; }
        if (S.mole === m) {
          m.pending = false;
          molePop();
        }
        updateHud();
      });
      return true;
    }

    function bossShell() {
      if (S.mode !== 'fist' || S.ended) return;
      S.bs.lastAct = 'shell';
      S.bs.reticle = null;
      S.bs.tpCd = 6;
      S.bs.state = 'shell';
      S.bs.t = 6.5;
      S.bs.shellPhase = 'closed';
      S.bs.shellT = F.FIGHT_EVENTS.shellClosed;
      S.bs.shellCycles = 0;
      playAction(F.FIGHT_ACTIONS.shell, 1);
      banner('缩 壳');
      sfx('clang');
      fxPush({ type: 'ring', x: S.pos.x + baseGeometry.W * .5, y: S.pos.y + baseGeometry.H * .45, r1: 190, w: 6, life: .4 });
      updateHud();
    }

    function breakShell() {
      if (S.ended) return;
      S.dmg += 360;
      spawnDmg(S.pos.x + baseGeometry.W * .5, S.pos.y + baseGeometry.H * .05, '破壳 +360', '#ffd76a', 40);
      comic(S.pos.x + baseGeometry.W * .5, S.pos.y + baseGeometry.H * .2, '破 壳', '#ffd76a');
      addShake(26);
      sfx('heavy');
      fxPush({ type: 'flash', life: .25, a: .22 });
      for (var i = 0; i < 18; i++) {
        fxPush({ type: 'ink', x: S.pos.x + baseGeometry.W * .5, y: S.pos.y + baseGeometry.H * .4,
          ang: rnd(0, 6.28), spd: rnd(120, 380), r0: rnd(6, 16), r1: 2,
          life: rnd(.3, .7), seed: rnd(0, 999), dark: Math.random() < .5 });
      }
      if (S.dmg >= S.winDmg) { finishRound(true); return; }
      startStagger();
    }

    function rollEvent() {
      if (S.ended) return;
      var r = Math.random();
      if (r < 0.30) {
        S.hearts = Math.min(S.heartMax, S.hearts + 1);
        banner('加 餐');
        spawnDmg(S.pos.x + baseGeometry.W * .5, S.pos.y + baseGeometry.H * .1, '+1 ♥', '#9fe0a0', 34);
        sfx('ding');
      } else if (r < 0.58) {
        S.dmgBoostT = 8;
        banner('双 倍');
        sfx('ding');
      } else if (r < 0.78) {
        S.frenzyT = 6;
        banner('暴 走');
        sfx('clang');
      } else {
        banner('食 材 雨');
        for (var i = 0; i < 3; i++) {
          (function (k) {
            later(k * 260, function () {
              if (S.ended) return;
              throwFood(pickReticle(), 1100);
            });
          })(i);
        }
      }
      updateHud();
    }

    /* ============================================================
     * 特效 / 绘制
     * ============================================================ */
    var FX = [];
    var cracks = [];
    var lastChaseAt = 0;

    function inkBlob(g, x, y, r, seed) {
      var n = 12;
      g.beginPath();
      for (var i = 0; i <= n; i++) {
        var a = i / n * Math.PI * 2;
        var rr = r * (0.34 + 0.8 * h1(seed + i * 3.1));
        var px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr;
        if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
      }
      g.closePath();
    }

    function R(g, x, y, w, h, r) {
      g.beginPath();
      if (g.roundRect) { g.roundRect(x, y, w, h, r); return; }
      g.moveTo(x + r, y);
      g.arcTo(x + w, y, x + w, y + h, r);
      g.arcTo(x + w, y + h, x, y + h, r);
      g.arcTo(x, y + h, x, y, r);
      g.arcTo(x, y, x + w, y, r);
      g.closePath();
    }

    function drawArt(g, img, x, y, rot, alpha, h, ax, comp, ay) {
      if (!img || alpha <= 0.002) return;
      var w = h * img.width / img.height;
      g.save();
      g.globalAlpha = Math.min(1, alpha);
      g.globalCompositeOperation = comp || 'source-over';
      g.translate(x, y);
      g.rotate(rot);
      g.drawImage(img, -w * (ax || 0.5), -h * (ay == null ? 0.5 : ay), w, h);
      g.restore();
    }

    function fallbackFist(g, x, y, rot, alpha, size) {
      g.save();
      g.globalAlpha = alpha * 0.95;
      g.translate(x, y); g.rotate(rot);
      var grd = g.createRadialGradient(0, 0, 4, 0, 0, size * .5);
      grd.addColorStop(0, '#fff4cf');
      grd.addColorStop(.55, '#f2c14e');
      grd.addColorStop(1, 'rgba(242,193,78,.1)');
      g.fillStyle = grd;
      g.beginPath(); g.ellipse(0, 0, size * .5, size * .34, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#d99a34';
      g.strokeStyle = '#fff0c4'; g.lineWidth = 3;
      R(g, -size * .28, -size * .18, size * .55, size * .36, size * .12); g.fill(); g.stroke();
      g.restore();
    }

    function fallbackBoot(g, x, y, rot, alpha, size) {
      g.save();
      g.globalAlpha = alpha;
      g.translate(x, y); g.rotate(rot);
      g.fillStyle = '#d99a34';
      g.strokeStyle = '#fff0c4'; g.lineWidth = 3;
      R(g, -size * .22, -size * .55, size * .34, size * .72, size * .12); g.fill(); g.stroke();
      R(g, -size * .16, -size * .04, size * .55, size * .30, size * .13); g.fill(); g.stroke();
      g.restore();
    }

    function addCrack(x, y) {
      if (cracks.length >= 16) cracks.shift();
      var lines = [];
      for (var i = 0; i < 8; i++) {
        lines.push({ a: rnd(0, Math.PI * 2), r0: rnd(8, 22), r1: rnd(40, 110), w: rnd(1, 2.4) });
      }
      cracks.push({ x: x, y: y, lines: lines });
    }

    function drawCracks(g) {
      for (var i = 0; i < cracks.length; i++) {
        var c = cracks[i];
        g.save();
        g.globalAlpha = 0.36;
        g.strokeStyle = '#f5e7c4';
        g.lineWidth = 1.4;
        for (var j = 0; j < c.lines.length; j++) {
          var l = c.lines[j];
          g.beginPath();
          g.moveTo(c.x + Math.cos(l.a) * l.r0, c.y + Math.sin(l.a) * l.r0);
          g.lineTo(c.x + Math.cos(l.a) * l.r1, c.y + Math.sin(l.a) * l.r1);
          g.stroke();
        }
        g.restore();
      }
    }

    function drawStateTag(g) {
      var st = S.bs && S.bs.state;
      if (!st || st === 'idle' || st === 'walk' || st === 'ko') return;
      var lab = stateLabels[st] || st;
      if (st === 'shell') lab = (S.bs.shellPhase === 'open') ? '开缝！' : '铁壁';
      if (st === 'tel') lab = '起手';
      if (st === 'attack') lab = '出招';
      if (st === 'launched') lab = '打飞';
      if (st === 'blurred') lab = '追不上';
      var cx = S.pos.x + baseGeometry.W * 0.5;
      var cy = S.pos.y + baseGeometry.H + 22;
      var col = stateColors[st] || '#3a4354';
      g.save();
      g.font = '800 13px "PingFang SC","Microsoft YaHei",sans-serif';
      var w = g.measureText(lab).width + 20;
      g.globalAlpha = .92;
      g.fillStyle = 'rgba(10,12,20,.82)';
      var rr = 10;
      g.beginPath();
      g.moveTo(cx - w / 2 + rr, cy - 26);
      g.lineTo(cx + w / 2 - rr, cy - 26);
      g.quadraticCurveTo(cx + w / 2, cy - 26, cx + w / 2, cy - 26 + rr);
      g.lineTo(cx + w / 2, cy - 4 - rr);
      g.quadraticCurveTo(cx + w / 2, cy - 4, cx + w / 2 - rr, cy - 4);
      g.lineTo(cx - w / 2 + rr, cy - 4);
      g.quadraticCurveTo(cx - w / 2, cy - 4, cx - w / 2, cy - 4 - rr);
      g.lineTo(cx - w / 2, cy - 26 + rr);
      g.quadraticCurveTo(cx - w / 2, cy - 26, cx - w / 2 + rr, cy - 26);
      g.closePath();
      g.fill();
      g.strokeStyle = col; g.lineWidth = 2; g.stroke();
      g.fillStyle = '#fff3d6';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(lab, cx, cy - 15);
      g.restore();
    }

    function drawTelGlow(g) {
      var st = S.bs.state;
      if (st !== 'tel' && st !== 'teleport') return;
      var cx = S.pos.x + baseGeometry.W * .5, cy = S.pos.y + baseGeometry.H * .5;
      var t = nowMs() / 1000;
      g.save();
      g.translate(cx, cy);
      g.globalAlpha = .45 + .35 * Math.sin(t * 22);
      g.strokeStyle = st === 'tel' ? '#ff5a3c' : '#9b7cff';
      g.lineWidth = 5;
      g.beginPath(); g.arc(0, 0, baseGeometry.W * .42, 0, Math.PI * 2); g.stroke();
      g.restore();
    }

    function drawGuard(g) {
      if (S.bs.state !== 'block') return;
      var cx = S.pos.x + baseGeometry.W * .5, cy = S.pos.y + baseGeometry.H * .48;
      var t = nowMs() / 1000;
      g.save();
      g.translate(cx, cy);
      g.globalAlpha = .30 + .10 * Math.sin(t * 9);
      var grd = g.createRadialGradient(0, 0, baseGeometry.W * .22, 0, 0, baseGeometry.W * .38);
      grd.addColorStop(0, 'rgba(110,180,255,0)');
      grd.addColorStop(.75, 'rgba(120,190,255,.55)');
      grd.addColorStop(1, 'rgba(80,130,255,0)');
      g.fillStyle = grd;
      g.beginPath(); g.arc(0, 0, baseGeometry.W * .38, 0, Math.PI * 2); g.fill();
      g.globalAlpha = .55 + .15 * Math.sin(t * 9);
      g.strokeStyle = 'rgba(160,215,255,.9)';
      g.lineWidth = 3;
      g.beginPath(); g.arc(0, 0, baseGeometry.W * .30, -2.3, 0.9); g.stroke();
      g.restore();
    }

    function drawShellAura(g) {
      if (S.bs.state !== 'shell') return;
      var open = S.bs.shellPhase === 'open';
      var cx = S.pos.x + baseGeometry.W * .5, cy = S.pos.y + baseGeometry.H * .48;
      var t = nowMs() / 1000;
      g.save();
      g.translate(cx, cy);
      g.globalAlpha = .35 + .12 * Math.sin(t * 7);
      var grd = g.createRadialGradient(0, 0, baseGeometry.W * .18, 0, 0, baseGeometry.W * .40);
      grd.addColorStop(0, 'rgba(255,214,120,0)');
      grd.addColorStop(.8, 'rgba(255,206,90,.65)');
      grd.addColorStop(1, 'rgba(255,180,40,0)');
      g.fillStyle = grd;
      g.beginPath(); g.arc(0, 0, baseGeometry.W * .40, 0, Math.PI * 2); g.fill();
      g.globalAlpha = open ? .95 : .7;
      g.strokeStyle = open ? 'rgba(255,255,255,.98)' : 'rgba(255,226,140,.95)';
      g.lineWidth = open ? 8 : 4;
      g.beginPath(); g.arc(0, 0, baseGeometry.W * .34, t * 1.2, t * 1.2 + 4.4); g.stroke();
      if (open) {
        g.globalAlpha = .45 + .2 * Math.sin(t * 26);
        var gd3 = g.createRadialGradient(0, 0, 10, 0, 0, baseGeometry.W * .34);
        gd3.addColorStop(0, 'rgba(255,255,255,.85)');
        gd3.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gd3;
        g.beginPath(); g.arc(0, 0, baseGeometry.W * .34, 0, Math.PI * 2); g.fill();
        g.globalAlpha = .9 + .1 * Math.sin(t * 30);
        var grd2 = g.createLinearGradient(-30, 0, 30, 0);
        grd2.addColorStop(0, 'rgba(255,255,255,0)');
        grd2.addColorStop(.35, 'rgba(255,255,255,.35)');
        grd2.addColorStop(.5, 'rgba(255,255,255,1)');
        grd2.addColorStop(.65, 'rgba(255,255,255,.35)');
        grd2.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = grd2;
        g.fillRect(-34, -baseGeometry.W * .34, 68, baseGeometry.W * .68);
        g.globalAlpha = .95;
        g.strokeStyle = 'rgba(255,255,255,.95)';
        g.lineWidth = 3;
        g.beginPath(); g.moveTo(-22, -baseGeometry.W * .26); g.lineTo(-22, baseGeometry.W * .26); g.stroke();
        g.beginPath(); g.moveTo(22, -baseGeometry.W * .26); g.lineTo(22, baseGeometry.W * .26); g.stroke();
      }
      g.restore();
    }

    function drawBruises(g) {
      if (S.mode !== 'fist') return;
      var stage = S.dmg >= 2000 ? 3 : S.dmg >= 1300 ? 2 : S.dmg >= 700 ? 1 : 0;
      if (!stage) return;
      var W = baseGeometry.W, H = baseGeometry.H;
      g.save();
      g.translate(S.pos.x, S.pos.y);
      g.rotate((S.pos.rot * 0.35) * Math.PI / 180);
      function bruise(nx, ny, rw, rh, rot, alpha, color) {
        var gx = W * nx, gy = H * ny;
        var grd = g.createRadialGradient(gx, gy, 1, gx, gy, rw);
        grd.addColorStop(0, 'rgba(' + color + ',' + alpha + ')');
        grd.addColorStop(.7, 'rgba(' + color + ',' + (alpha * 0.55) + ')');
        grd.addColorStop(1, 'rgba(' + color + ',0)');
        g.save();
        g.translate(gx, gy); g.rotate(rot);
        g.scale(1, rh / rw);
        g.fillStyle = grd;
        g.beginPath(); g.arc(0, 0, rw, 0, Math.PI * 2); g.fill();
        g.restore();
      }
      if (stage >= 1) bruise(0.355, 0.615, 24, 15, -0.4, .6, '92,58,96');
      if (stage >= 2) {
        bruise(0.545, 0.520, 22, 17, 0.2, .85, '58,40,72');
        g.save();
        g.translate(W * 0.475, H * 0.405); g.rotate(-0.35);
        g.fillStyle = '#e8c9a0'; g.strokeStyle = 'rgba(90,60,40,.55)'; g.lineWidth = 1.4;
        R(g, -16, -6, 32, 12, 4); g.fill(); g.stroke();
        g.fillStyle = '#c79a6b';
        R(g, -6, -6, 12, 12, 2); g.fill();
        g.restore();
      }
      if (stage >= 3) {
        bruise(0.402, 0.515, 22, 17, -0.2, .85, '58,40,72');
        for (var i = 0; i < 3; i++) {
          var a = nowMs() / 520 + i * 2.1;
          var sx = W * 0.47 + Math.cos(a) * 52, sy = H * 0.38 + Math.sin(a) * 13;
          g.save();
          g.globalAlpha = .85;
          g.fillStyle = '#ffe08a';
          g.translate(sx, sy); g.rotate(a);
          g.beginPath();
          for (var k = 0; k < 5; k++) {
            var ang = -Math.PI / 2 + k * Math.PI * 2 / 5;
            var ang2 = ang + Math.PI / 5;
            g.lineTo(Math.cos(ang) * 7, Math.sin(ang) * 7);
            g.lineTo(Math.cos(ang2) * 3, Math.sin(ang2) * 3);
          }
          g.closePath(); g.fill();
          g.restore();
        }
      }
      g.restore();
    }

    function drawCharge(g) {
      if (S.mode !== 'fist' || !S.holdCharging || S.charge <= 0.02 || S.ended) return;
      var cx = S.pos.x + baseGeometry.W * .5, cy = S.pos.y + baseGeometry.H * .5;
      var p = Math.min(1, S.charge / 1.25);
      var sweet = S.charge >= 0.6 && S.charge <= 0.9;
      var r = baseGeometry.W * 0.46;
      g.save();
      g.translate(cx, cy);
      g.globalAlpha = .35;
      g.strokeStyle = '#2a2118';
      g.lineWidth = 10;
      g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.stroke();
      g.globalAlpha = 1;
      g.strokeStyle = sweet ? '#ffd76a' : 'rgba(160,200,255,.9)';
      g.lineWidth = 8;
      g.lineCap = 'round';
      g.beginPath(); g.arc(0, 0, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p); g.stroke();
      if (sweet) {
        g.globalAlpha = .55 + .3 * Math.sin(nowMs() / 60);
        g.lineWidth = 16;
        g.strokeStyle = 'rgba(255,215,106,.5)';
        g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.stroke();
      }
      g.restore();
    }

    /**
     * 乐恩脚 · 金锅模式的瞄准预览：用与真实飞行同一套物理（重力/减速/四壁反弹/落地摩擦）
     * 模拟到停稳，给出虚线轨迹与落点圈；落点压进锅口时变绿并提示“进锅!”。
     * 追踢会改变飞行，因此预览只是“不追踢的落点”，给玩家一个可靠的基准。
     */
    function computeKickPreview() {
      if (!isKickBoss() || !S.charging || S.ended) return null;
      var vp = viewport();
      var W = baseGeometry.W, H = baseGeometry.H;
      var power = clamp(S.meterPos, 0.18, 1);
      var perfect = power >= 0.78 && power <= 0.92;
      var ax = S.aimX, ay = S.aimY;
      if (Math.abs(ax) < 0.01 && Math.abs(ay) < 0.01) { ax = 1; ay = -0.35; }
      var speed = (620 + power * 1520) * (perfect ? 1.28 : 1);
      var x = S.pos.x, y = S.pos.y;
      var vx = ax * speed, vy = Math.min(ay, -0.15) * speed * 0.85;
      var bd = {
        left: 0, right: Math.max(0, vp.w - W),
        top: 0, floor: Math.max(0, vp.h - H - BOTTOM_LIMIT),
      };
      var dt = 1 / 60, settleT = 0;
      var pts = [];
      for (var i = 0; i < 540; i++) {
        vy += KICK_GRAV * dt;
        vx *= (1 - 0.28 * dt);
        x += vx * dt;
        y += vy * dt;
        if (x < bd.left) { x = bd.left; vx = Math.abs(vx) * 0.78; }
        else if (x > bd.right) { x = bd.right; vx = -Math.abs(vx) * 0.78; }
        if (y < bd.top) { y = bd.top; vy = Math.abs(vy) * 0.78; }
        if (y > bd.floor) {
          y = bd.floor;
          if (Math.abs(vy) > 160) vy = -Math.abs(vy) * 0.78;
          else vy = 0;
          vx *= 0.86;
        }
        var sp = Math.hypot(vx, vy);
        if (y >= bd.floor - 1 && sp < 70) {
          settleT += dt;
          if (settleT > 0.22) break;
        } else {
          settleT = 0;
        }
        if (i % 2 === 0) pts.push({ x: x + W * 0.5, y: y + H * 0.5 });
      }
      var landingX = x + W * 0.5;
      var aligned = !!(S.pot && Math.abs(landingX - S.pot.x) <= S.pot.r);
      pts.push({ x: landingX, y: bd.floor + H * 0.5 });
      return { pts: pts, x: landingX, y: vp.h - 24, aligned: aligned };
    }

    function updateAimPreview() {
      aimPreview = computeKickPreview();
    }

    function drawPot(g) {
      if (S.mode !== 'kick' || S.variant !== 'boss' || !S.pot) return;
      var p = S.pot;
      var now = nowMs();
      var t = now / 1000;
      var size = p.r * 1.75;
      var baseY = p.y;
      var hitAge = potHitAt ? (now - potHitAt) / 1000 : 99;
      var missAge = potMissAt ? (now - potMissAt) / 1000 : 99;
      var bounce = 0;
      if (hitAge >= 0 && hitAge < 0.75) bounce = Math.sin(clamp(hitAge / 0.75, 0, 1) * Math.PI) * 16;
      var wobble = (missAge >= 0 && missAge < 0.38) ? Math.sin(missAge / 0.38 * Math.PI * 3) * 5 * (1 - missAge / 0.38) : 0;
      var aligned = !!(aimPreview && aimPreview.aligned);
      var glowCol = aligned ? '160,255,180' : '255,215,106';

      g.save();
      // 锅底光圈
      var gy = baseY - 80;
      var grd = g.createRadialGradient(p.x, gy, 8, p.x, gy, 150);
      grd.addColorStop(0, 'rgba(' + glowCol + ',' + (aligned ? .42 : .32) + ')');
      grd.addColorStop(1, 'rgba(' + glowCol + ',0)');
      g.fillStyle = grd;
      g.beginPath(); g.arc(p.x, gy, 150, 0, Math.PI * 2); g.fill();

      // 落点圈：与真实判定同一个 r（外圈略大，提示“锅口范围”）
      g.save();
      g.translate(p.x, baseY - 4);
      g.strokeStyle = aligned ? 'rgba(160,255,180,.95)' : 'rgba(255,215,106,.82)';
      g.lineWidth = aligned ? 5 : 3.5;
      g.setLineDash([11, 9]);
      g.lineDashOffset = -((t * 26) % 20);
      g.beginPath(); g.ellipse(0, 0, p.r + 10, 20, 0, 0, Math.PI * 2); g.stroke();
      g.setLineDash([]);
      g.restore();

      // 蒸汽（锅热着等猪来）
      g.save();
      g.globalCompositeOperation = 'lighter';
      for (var s = 0; s < 4; s++) {
        var ph = (t * 0.6 + s * 0.27) % 1;
        var sx = p.x + Math.sin(t * 1.7 + s * 2.1) * 26 + (s - 1.5) * 17;
        var sy = baseY - size - 6 - ph * 62;
        g.globalAlpha = (1 - ph) * 0.22;
        g.fillStyle = '#fff0c8';
        g.beginPath(); g.ellipse(sx, sy, 12 + ph * 14, 7 + ph * 11, 0, 0, Math.PI * 2); g.fill();
      }
      g.restore();

      // 金锅本体（吃现有食材图；锅在 FX 层上，猪落进去时被锅挡住，像被“端进锅”）
      var im = images.food && images.food.hotpot;
      g.save();
      g.translate(p.x + wobble, baseY - 6 - bounce);
      var sc = 1 + (hitAge >= 0 && hitAge < 0.75 ? Math.sin(clamp(hitAge / 0.75, 0, 1) * Math.PI) * 0.08 : 0);
      g.scale(sc, sc);
      if (im) {
        g.shadowColor = 'rgba(0,0,0,.55)';
        g.shadowBlur = 20;
        g.shadowOffsetY = 9;
        g.drawImage(im, -size / 2, -size, size, size);
      } else {
        g.fillStyle = '#6e2c20';
        g.beginPath(); g.ellipse(0, -size * 0.42, size * 0.48, size * 0.4, 0, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#ffd76a';
        g.beginPath(); g.ellipse(0, -size * 0.78, size * 0.5, size * 0.13, 0, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#b83a28';
        g.beginPath(); g.ellipse(0, -size * 0.76, size * 0.42, size * 0.09, 0, 0, Math.PI * 2); g.fill();
      }
      g.restore();

      // 锅名：进锅瞬间收起，给分数飘字让位
      if (potResolve !== 'hit') {
        g.save();
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.font = '900 14px "Microsoft YaHei","PingFang SC",sans-serif';
        g.lineWidth = 5;
        g.strokeStyle = 'rgba(10,10,14,.88)';
        var ty = baseY - size - 28;
        g.strokeText('金 锅', p.x, ty);
        g.fillStyle = aligned ? '#b8ffb0' : '#ffe2a0';
        g.fillText('金 锅', p.x, ty);
        g.restore();
      }

      // 金光小点
      g.save();
      g.globalCompositeOperation = 'lighter';
      for (var k = 0; k < 5; k++) {
        var a2 = t * 1.3 + k * 1.257;
        var rx = p.x + Math.cos(a2) * (p.r + 22);
        var ry = baseY - 78 + Math.sin(a2 * 1.4) * 62;
        g.globalAlpha = .35 + .3 * Math.sin(t * 5 + k);
        g.fillStyle = '#ffe9b0';
        g.beginPath(); g.arc(rx, ry, 2.6, 0, Math.PI * 2); g.fill();
      }
      g.restore();
      g.restore();
    }

    function drawAim(g) {
      if (S.mode !== 'kick' || !S.charging || S.ended) return;
      var c = petCenter();
      var ang = Math.atan2(S.aimY, S.aimX);
      var len = 70 + S.meterPos * 110;
      var x2 = c.x + Math.cos(ang) * len, y2 = c.y + Math.sin(ang) * len;
      g.save();
      // 金锅模式：只画虚线弹道 + 落点圈（方向由弹道本身表达，避免箭头和反弹轨迹互相打架）。
      if (isKickBoss() && aimPreview) {
        var pts = aimPreview.pts;
        if (pts && pts.length > 1) {
          g.save();
          g.globalAlpha = .62;
          g.strokeStyle = aimPreview.aligned ? 'rgba(160,255,180,.9)' : 'rgba(255,232,170,.62)';
          g.lineWidth = 3;
          g.lineCap = 'round';
          g.setLineDash([3, 10]);
          g.beginPath();
          g.moveTo(pts[0].x, pts[0].y);
          for (var pi = 1; pi < pts.length; pi++) g.lineTo(pts[pi].x, pts[pi].y);
          g.stroke();
          g.setLineDash([]);
          g.restore();
        }
        var mk = aimPreview;
        var pulse = 1 + .12 * Math.sin(nowMs() / 120);
        g.save();
        g.translate(mk.x, mk.y);
        g.strokeStyle = mk.aligned ? '#9fe0a0' : '#ffe2a0';
        g.lineWidth = 4;
        g.beginPath(); g.ellipse(0, 0, 30 * pulse, 13 * pulse, 0, 0, Math.PI * 2); g.stroke();
        g.lineWidth = 2.5;
        g.beginPath();
        g.moveTo(-40, 0); g.lineTo(-20, 0);
        g.moveTo(20, 0); g.lineTo(40, 0);
        g.moveTo(0, -18); g.lineTo(0, -7);
        g.stroke();
        g.font = '900 14px "Microsoft YaHei","PingFang SC",sans-serif';
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.lineWidth = 5;
        g.strokeStyle = 'rgba(10,10,14,.88)';
        g.strokeText(mk.aligned ? '进锅!' : '落点', 0, -24);
        g.fillStyle = mk.aligned ? '#b8ffb0' : '#ffe2a0';
        g.fillText(mk.aligned ? '进锅!' : '落点', 0, -24);
        g.restore();
        g.restore();
        return;
      }
      g.globalAlpha = .85;
      var grd = g.createLinearGradient(c.x, c.y, x2, y2);
      grd.addColorStop(0, 'rgba(255,215,106,.15)');
      grd.addColorStop(1, 'rgba(255,215,106,.95)');
      g.strokeStyle = grd;
      g.lineWidth = isKickBoss() ? 4 : 6;
      g.lineCap = 'round';
      g.beginPath(); g.moveTo(c.x, c.y); g.lineTo(x2, y2); g.stroke();
      g.fillStyle = 'rgba(255,230,160,.95)';
      g.beginPath();
      g.moveTo(x2 + Math.cos(ang) * 13, y2 + Math.sin(ang) * 13);
      g.lineTo(x2 + Math.cos(ang + 2.2) * 12, y2 + Math.sin(ang + 2.2) * 12);
      g.lineTo(x2 + Math.cos(ang - 2.2) * 12, y2 + Math.sin(ang - 2.2) * 12);
      g.closePath(); g.fill();
      g.restore();
    }

    function drawReticle(g) {
      var r = S.reticle;
      if (!r) return;
      var p = Math.min(1, r.t / r.life);
      g.save();
      g.translate(r.x, r.y);
      g.globalAlpha = .9;
      g.strokeStyle = 'rgba(255,86,64,.95)';
      g.lineWidth = 3;
      g.beginPath(); g.arc(0, 0, r.r, 0, Math.PI * 2); g.stroke();
      g.globalAlpha = .55 + .35 * Math.sin(r.t * 30);
      g.strokeStyle = '#ff5a3c';
      g.lineWidth = 5;
      g.beginPath(); g.arc(0, 0, r.r * (1 - p * 0.55), 0, Math.PI * 2); g.stroke();
      g.globalAlpha = .85;
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(-r.r - 10, 0); g.lineTo(-r.r + 6, 0);
      g.moveTo(r.r - 6, 0); g.lineTo(r.r + 10, 0);
      g.moveTo(0, -r.r - 10); g.lineTo(0, -r.r + 6);
      g.moveTo(0, r.r - 6); g.lineTo(0, r.r + 10);
      g.stroke();
      g.restore();
    }

    function drawProjectiles(g) {
      for (var i = 0; i < S.proj.length; i++) {
        var p = S.proj[i];
        if (p.mode === 'throw' && p.target) {
          var tt = nowMs() / 1000;
          g.save();
          g.globalAlpha = .55 + .3 * Math.sin(tt * 18);
          g.strokeStyle = '#ff5a3c';
          g.lineWidth = 2;
          g.beginPath(); g.arc(p.target.x, p.target.y, 26, 0, Math.PI * 2); g.stroke();
          g.restore();
        }
        var img = images.food[p.kind];
        for (var ghost = 2; ghost >= 1; ghost--) {
          var tx = p.x - p.vx * 0.012 * ghost, ty = p.y - p.vy * 0.012 * ghost;
          g.save();
          g.globalAlpha = 0.18 * (3 - ghost);
          g.translate(tx, ty); g.rotate(p.rot);
          if (img) g.drawImage(img, -30, -30, 60, 60);
          else { g.fillStyle = '#f2c14e'; g.beginPath(); g.arc(0, 0, 24, 0, Math.PI * 2); g.fill(); }
          g.restore();
        }
        g.save();
        g.translate(p.x, p.y); g.rotate(p.rot);
        if (img) {
          var sz = p.mode === 'back' ? 60 : 66;
          g.shadowColor = 'rgba(0,0,0,.4)'; g.shadowBlur = 12; g.shadowOffsetY = 5;
          g.drawImage(img, -sz / 2, -sz / 2, sz, sz);
        } else {
          g.fillStyle = '#f7c94c'; g.strokeStyle = '#8a6a1f'; g.lineWidth = 2;
          g.beginPath(); g.arc(0, 0, p.r * .6, 0, Math.PI * 2); g.fill(); g.stroke();
        }
        g.restore();
      }
    }

    function drawFx(g, o, p) {
      p = clamp(p, 0, 1);
      var a = 1 - p;
      var W = baseGeometry.W;
      if (o.type === 'fist') {
        var k = p < .4 ? eo(p / .4) : (p < .56 ? 1 : 1 - eio((p - .56) / .44) * 0.9);
        var x = o.x0 + (o.x1 - o.x0) * k;
        var alpha = p < .08 ? p / .08 : (p < .62 ? 1 : 1 - (p - .62) / .38);
        var rot = o.side > 0 ? 0 : Math.PI;
        if (images.fist) drawArt(g, images.fist, x, o.y, rot, alpha, (o.heavy ? 215 : 196) * FXS, 0.90);
        else fallbackFist(g, x, o.y, rot, alpha, (o.heavy ? 140 : 125) * FXS);
        return;
      }
      if (o.type === 'foot') {
        var fk = o.x0 === undefined ? 1 : eo(Math.min(1, p / 0.62));
        var px0 = o.x0 === undefined ? o.x : o.x0 + (o.x1 - o.x0) * fk;
        var py0 = o.y0 === undefined ? o.y : o.y0 + (o.y1 - o.y0) * fk;
        if (o.x0 !== undefined) {
          var fkk = Math.max(0, fk - 0.14);
          var gx = o.x0 + (o.x1 - o.x0) * fkk, gy = o.y0 + (o.y1 - o.y0) * fkk;
          if (images.boot) drawArt(g, images.boot, gx, gy, o.rot, a * 0.06, (o.sc || 1) * 245, 0.92, null, 0.70);
        }
        if (images.boot) drawArt(g, images.boot, px0, py0, o.rot, a * (o.ghost ? 0.45 : 1.15), (o.sc || 1) * 255, 0.92, null, 0.70);
        else fallbackBoot(g, px0, py0, o.rot, a * (o.ghost ? 0.5 : 1.15), (o.sc || 1) * 160);
        return;
      }
      if (o.type === 'echo') {
        var es = (1 + 0.22 * eo(p)) * FXS;
        if (images.fist) drawArt(g, images.fist, o.x, o.y, o.rot, (1 - p) * (o.heavy ? 0.42 : 0.3), (o.heavy ? 215 : 196) * es, 0.90, 'lighter');
        else fallbackFist(g, o.x, o.y, o.rot, (1 - p) * 0.3, 140 * es);
        return;
      }
      if (o.type === 'burst') {
        var rb = o.r * (0.35 + eo(p));
        var gd0 = g.createRadialGradient(o.x, o.y, 0, o.x, o.y, rb);
        gd0.addColorStop(0, 'rgba(255,255,255,' + (a * 0.95).toFixed(3) + ')');
        gd0.addColorStop(0.45, 'rgba(255,233,176,' + (a * 0.55).toFixed(3) + ')');
        gd0.addColorStop(1, 'rgba(255,233,176,0)');
        g.fillStyle = gd0;
        g.beginPath(); g.arc(o.x, o.y, rb, 0, Math.PI * 2); g.fill();
        return;
      }
      if (o.type === 'ink') {
        var pr = eo(p);
        var r = o.r0 + (o.r1 - o.r0) * pr;
        var x2 = o.x + Math.cos(o.ang) * o.spd * pr * o.life;
        var y2 = o.y + Math.sin(o.ang) * o.spd * pr * o.life + 120 * pr * pr * o.life;
        g.save();
        g.globalAlpha = a * (o.a || 0.7) * 0.32;
        g.fillStyle = o.dark ? '#000000' : '#ffe9b0';
        inkBlob(g, x2, y2, r * 1.55, o.seed);
        g.fill();
        g.globalAlpha = a * (o.a || 0.55);
        g.fillStyle = o.dark ? '#0b0b10' : '#f6eeda';
        inkBlob(g, x2, y2, r, o.seed);
        g.fill();
        g.globalAlpha = a * 0.45;
        g.strokeStyle = '#f2c14e';
        g.lineWidth = 1.2;
        g.stroke();
        g.restore();
        return;
      }
      if (o.type === 'ring') {
        var rr = Math.max(1, 18 + (o.r1 - 18) * eo(p));
        g.save();
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = a * 0.9;
        g.strokeStyle = '#ffe9b0';
        g.lineWidth = o.w * a;
        g.beginPath(); g.arc(o.x, o.y, rr, 0, Math.PI * 2); g.stroke();
        g.globalAlpha = a * 0.55;
        g.strokeStyle = '#ffffff';
        g.lineWidth = o.w * 0.4 * a;
        g.beginPath(); g.arc(o.x, o.y, rr * 0.82, 0, Math.PI * 2); g.stroke();
        g.setLineDash([5, 10]);
        g.globalAlpha = a * 0.5;
        g.strokeStyle = '#f2c14e';
        g.lineWidth = 1.6;
        g.beginPath(); g.arc(o.x, o.y, rr * 1.18, 0, Math.PI * 2); g.stroke();
        g.setLineDash([]);
        g.restore();
        return;
      }
      if (o.type === 'streak') {
        var len = o.len * (0.35 + 0.65 * eo(p));
        var x3 = o.x + Math.cos(o.ang) * 12, y3 = o.y + Math.sin(o.ang) * 12;
        g.save();
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = a * 0.95;
        var gd = g.createLinearGradient(x3, y3, x3 + Math.cos(o.ang) * len, y3 + Math.sin(o.ang) * len);
        gd.addColorStop(0, 'rgba(255,240,200,.95)');
        gd.addColorStop(1, 'rgba(242,193,78,0)');
        g.strokeStyle = gd;
        g.lineWidth = o.w * a;
        g.lineCap = 'round';
        g.beginPath(); g.moveTo(x3, y3); g.lineTo(x3 + Math.cos(o.ang) * len, y3 + Math.sin(o.ang) * len); g.stroke();
        g.restore();
        return;
      }
      if (o.type === 'arc') {
        for (var j = 0; j < 2; j++) {
          g.save();
          g.globalCompositeOperation = 'lighter';
          g.globalAlpha = a * (0.9 - j * 0.28);
          g.strokeStyle = j === 0 ? '#fff3d0' : '#f2c14e';
          g.lineWidth = o.w * (1 - j * 0.3) * a;
          g.lineCap = 'round';
          g.beginPath();
          g.arc(o.x, o.y, o.r + j * 7, o.a0 + j * 0.05, o.a1 - j * 0.05);
          g.stroke();
          g.restore();
        }
        return;
      }
      if (o.type === 'char') {
        var sc = 1.35 - 0.35 * eo(Math.min(1, p / 0.3));
        var al = p < 0.12 ? p / 0.12 : a;
        g.save();
        g.translate(o.x, o.y);
        g.rotate(o.rot || -0.06);
        g.scale(sc, sc);
        g.globalAlpha = al;
        g.font = '900 ' + o.size + 'px KaiTi, STKaiti, "Kaiti SC", serif';
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.lineWidth = 6; g.strokeStyle = 'rgba(10,10,14,.9)';
        g.strokeText(o.ch, 0, 0);
        g.shadowColor = 'rgba(242,193,78,.8)'; g.shadowBlur = 22;
        g.fillStyle = '#ffe9b0';
        g.fillText(o.ch, 0, 0);
        g.restore();
        return;
      }
      if (o.type === 'seal') {
        var al2 = p < 0.1 ? p / 0.1 : (p < 0.72 ? 1 : 1 - (p - 0.72) / 0.28);
        g.save();
        g.translate(o.x, o.y); g.rotate(o.rot);
        g.globalAlpha = al2 * 0.95;
        g.fillStyle = '#c8342b';
        R(g, -23, -15, 46, 30, 4); g.fill();
        g.strokeStyle = 'rgba(255,240,200,.7)'; g.lineWidth = 1.6; g.stroke();
        g.fillStyle = '#fff4e2';
        g.font = '700 13px KaiTi, STKaiti, serif';
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(o.ch, 0, 1);
        g.restore();
        return;
      }
      if (o.type === 'flash') {
        g.save();
        g.globalAlpha = a * (o.a || 0.16);
        g.fillStyle = o.color || '#ffe9b0';
        g.fillRect(0, 0, viewport().w, viewport().h);
        g.restore();
        return;
      }
      if (o.type === 'dust') {
        for (var d = 0; d < 9; d++) {
          var ang = d / 9 * Math.PI * 2 + h1(o.seed + d) * 0.5;
          var dist = 30 + 120 * eo(p) * (0.6 + h1(o.seed + d * 2) * 0.6);
          var pr2 = 8 + 26 * eo(p);
          g.save();
          g.globalAlpha = a * 0.35;
          g.fillStyle = '#d9cdb6';
          g.beginPath(); g.arc(o.x + Math.cos(ang) * dist, o.y + Math.sin(ang) * dist * 0.45, pr2, 0, Math.PI * 2); g.fill();
          g.restore();
        }
        return;
      }
    }

    function fxPush(o) {
      o.t0 = nowMs();
      FX.push(o);
      return o;
    }

    function fxStep(ts) {
      var g = refs.ctx;
      if (!g) return;
      var vp = viewport();
      g.clearRect(0, 0, vp.w, vp.h);
      updateAimPreview();
      drawStateTag(g);
      drawTelGlow(g);
      drawBruises(g);
      drawGuard(g);
      drawShellAura(g);
      drawCharge(g);
      drawPot(g);
      drawAim(g);
      drawReticle(g);
      drawProjectiles(g);
      drawCracks(g);
      var tnow = typeof ts === 'number' && Number.isFinite(ts) ? ts : nowMs();
      for (var i = FX.length - 1; i >= 0; i--) {
        var o = FX[i];
        var p = (tnow - o.t0) / (o.life * 1000);
        if (p >= 1) { FX.splice(i, 1); continue; }
        drawFx(g, o, p);
      }
    }

    function spawnDmg(x, y, text, color, size) {
      if (!refs.fxdom) return;
      var d = doc.createElement('div');
      d.className = 'fg-dmg';
      d.textContent = text;
      d.style.left = x + 'px';
      d.style.top = y + 'px';
      if (color) d.style.color = color;
      if (size) d.style.fontSize = size + 'px';
      refs.fxdom.appendChild(d);
      if (typeof d.animate === 'function') {
        var anim = d.animate([
          { transform: 'translate(-50%,-50%) scale(.55)', opacity: 0 },
          { transform: 'translate(-50%,-95%) scale(1.18)', opacity: 1, offset: .22 },
          { transform: 'translate(-50%,-190%) scale(1)', opacity: 0 },
        ], { duration: 760, easing: 'cubic-bezier(.2,.75,.3,1)' });
        anim.onfinish = function () { try { d.remove(); } catch (_) { /* ignore */ } };
      } else {
        setTimeout(function () { try { d.remove(); } catch (_) { /* ignore */ } }, 760);
      }
    }

    function comic(x, y, text, color) {
      if (!refs.fxdom) return;
      var c = doc.createElement('div');
      c.className = 'fg-comic';
      c.textContent = text;
      var rot = Math.round(rnd(-14, 14));
      c.style.left = x + 'px';
      c.style.top = y + 'px';
      if (color) c.style.color = color;
      refs.fxdom.appendChild(c);
      if (typeof c.animate === 'function') {
        var anim = c.animate([
          { transform: 'translate(-50%,-50%) rotate(' + rot + 'deg) scale(.3)', opacity: 0 },
          { transform: 'translate(-50%,-50%) rotate(' + rot + 'deg) scale(1.12)', opacity: 1, offset: .3 },
          { transform: 'translate(-50%,-50%) rotate(' + rot + 'deg) scale(1)', opacity: 1, offset: .55 },
          { transform: 'translate(-50%,-50%) rotate(' + rot + 'deg) scale(1.02)', opacity: 0 },
        ], { duration: 780, easing: 'ease-out' });
        anim.onfinish = function () { try { c.remove(); } catch (_) { /* ignore */ } };
      } else {
        setTimeout(function () { try { c.remove(); } catch (_) { /* ignore */ } }, 780);
      }
    }

    function banner(text) {
      if (!refs.banner) return;
      refs.banner.textContent = text;
      refs.banner.classList.remove('on');
      void refs.banner.offsetWidth;
      refs.banner.classList.add('on');
    }

    function fxImpact(x, y, power, heavy) {
      fxPush({ type: 'flash', life: .15, a: heavy ? .22 : .12 });
      fxPush({ type: 'burst', x: x, y: y, r: (40 + 40 * power) * FXS, life: .16 });
      fxPush({ type: 'ring', x: x, y: y, r1: (120 + 110 * power) * FXS, w: 11 * FXS, life: .55 });
      var n = Math.round(8 + 7 * power);
      for (var i = 0; i < n; i++) {
        fxPush({ type: 'ink', x: x, y: y, ang: rnd(0, Math.PI * 2), spd: rnd(80, 380) * power,
          r0: rnd(14, 34) * power * FXS, r1: rnd(4, 10) * FXS, life: rnd(.45, .9),
          seed: rnd(0, 999), dark: Math.random() < .22 });
      }
      for (var j = 0; j < 9; j++) {
        fxPush({ type: 'streak', x: x, y: y, ang: rnd(0, Math.PI * 2),
          len: rnd(90, 240) * power * FXS, w: rnd(2, 6) * FXS, life: rnd(.15, .32) });
      }
      fxPush({ type: 'arc', x: x, y: y, r: 70 * power, a0: rnd(0, 6.28), a1: rnd(0, 6.28) + 2.2, w: 8, life: .28 });
      addShake(heavy ? 18 : 9);
      if (heavy) {
        fxPush({ type: 'char', ch: pick(['崩', '破', '震', '裂']), x: x + 52, y: y - 82, size: 106, life: .95, rot: -.08 });
        fxPush({ type: 'seal', ch: '老七', x: x + 118, y: y - 58, life: 1.15, rot: -.14 });
      }
    }

    function fxPunch(x, y, sideArg, heavy, onHit) {
      fxPush({ type: 'fist', x0: x - sideArg * 620, x1: x, y: y, side: sideArg,
        life: heavy ? 0.44 : 0.36, heavy: heavy });
      fxPush({ type: 'streak', x: x, y: y, ang: sideArg > 0 ? Math.PI : 0, len: 340 * FXS, w: 7 * FXS, life: .24 });
      fxPush({ type: 'streak', x: x, y: y, ang: sideArg > 0 ? Math.PI - 0.12 : 0.12, len: 260 * FXS, w: 3 * FXS, life: .2 });
      var delay = heavy ? 176 : 144;
      later(delay, function () {
        fxImpact(x, y, heavy ? 1.65 : 1, heavy);
        fxPush({ type: 'echo', x: x, y: y, rot: sideArg > 0 ? 0 : Math.PI, life: .32, heavy: heavy });
        if (typeof onHit === 'function') onHit();
      });
    }

    function fxKickThump(cx, cy, ang, index) {
      var a = ang + (index - 1.5) * 0.08;
      var ax = Math.cos(a), ay = Math.sin(a);
      fxPush({ type: 'foot', x0: cx - ax * 340, y0: cy - ay * 340, x1: cx + ax * 10, y1: cy + ay * 10,
        rot: a, life: .13, sc: .96 });
      fxPush({ type: 'streak', x: cx - ax * 300, y: cy - ay * 300, ang: a, len: 340, w: 6, life: .16 });
      later(78, function () {
        if (S.ended || !active || destroyed) return;
        fxPush({ type: 'burst', x: cx, y: cy, r: 52, life: .13 });
        fxPush({ type: 'arc', x: cx - ax * 20, y: cy - ay * 10, r: 86, a0: a - 0.9, a1: a + 0.35, w: 8, life: .2 });
        for (var k = 0; k < 5; k++) {
          fxPush({ type: 'ink', x: cx, y: cy, ang: a + rnd(-.7, .7), spd: rnd(140, 340),
            r0: rnd(5, 10), r1: 2, life: rnd(.2, .38), seed: rnd(0, 999),
            dark: Math.random() < .5, a: .55 });
        }
        try { renderer.squash(); } catch (_) { /* ignore */ }
        addShake(7);
        sfx('punch');
        if (S.mode === 'kick') { earnKick(12); updateHud(); }
      });
    }

    function fxKickFlurry(cx, cy, ang) {
      for (var i = 0; i < 4; i++) {
        (function (index) {
          later(index * 92, function () {
            fxKickThump(cx, cy, ang + (index - 1.5) * 0.06, index);
          });
        })(i);
      }
      later(380, function () {
        if (S.ended || !active || destroyed) return;
        fxPush({ type: 'ring', x: cx, y: cy, r1: 150, w: 8, life: .5 });
        fxPush({ type: 'seal', ch: '乐恩', x: cx + 48, y: cy + 46, life: 1.0, rot: -.1 });
        addShake(10);
        sfx('heavy');
      });
    }

    function spark(x, y, perfect) {
      fxPush({ type: 'burst', x: x, y: y, r: perfect ? 70 : 46, life: .16 });
      fxPush({ type: 'ring', x: x, y: y, r1: perfect ? 130 : 90, w: perfect ? 8 : 6, life: .35 });
      var n = perfect ? 12 : 7;
      for (var i = 0; i < n; i++) {
        fxPush({ type: 'ink', x: x, y: y, ang: rnd(0, 6.28), spd: rnd(100, 280),
          r0: rnd(3, 8), r1: 1.5, life: rnd(.18, .36), seed: rnd(0, 999), dark: false, a: .7 });
      }
    }

    function poof(x, y, big) {
      fxPush({ type: 'flash', life: .18, a: big ? .22 : .14 });
      fxPush({ type: 'ring', x: x, y: y, r1: big ? 230 : 150, w: big ? 9 : 6, life: .38 });
      var n = big ? 16 : 9;
      for (var i = 0; i < n; i++) {
        fxPush({ type: 'dust', x: x + rnd(-40, 40), y: y + rnd(-26, 26), life: rnd(.35, .65), seed: rnd(0, 99) });
      }
      for (var j = 0; j < (big ? 10 : 6); j++) {
        fxPush({ type: 'ink', x: x, y: y, ang: rnd(0, 6.28), spd: rnd(90, 260),
          r0: rnd(6, 15), r1: 2, life: rnd(.3, .6), seed: rnd(0, 999), dark: Math.random() < .5 });
      }
      sfx('whoosh');
    }

    function debugSnapshot() {
      return {
        active: active,
        mode: S.mode,
        variant: S.variant,
        ended: S.ended,
        won: S.won,
        dmg: S.dmg,
        score: F.runScore(S),
        hearts: S.hearts,
        state: S.bs.state,
        kicks: S.kicks,
        pots: S.pots,
        potGoal: S.potGoal,
        potMisses: S.potMisses,
        potPending: Math.round(S.kickPending || 0),
        potResolve: potResolve,
        pot: S.pot ? { x: Math.round(S.pot.x), y: Math.round(S.pot.y), r: S.pot.r } : null,
        shotPreview: aimPreview ? { x: Math.round(aimPreview.x), aligned: !!aimPreview.aligned } : null,
        projPos: S.proj.map(function (pp) { return { mode: pp.mode, x: Math.round(pp.x), y: Math.round(pp.y) }; }),
        reticle: S.reticle ? { x: Math.round(S.reticle.x), y: Math.round(S.reticle.y), r: S.reticle.r } : null,
        aiStarted: S.aiStarted,
        flying: S.pos.flying,
        returning: S.pos.returning,
        mole: S.mole ? { x: Math.round(S.mole.x), y: Math.round(S.mole.y), hits: S.mole.hits } : null,
        charging: S.charging,
        holdCharging: S.holdCharging,
        proj: S.proj.length,
        best: S.best,
        geometry: { W: baseGeometry.W, H: baseGeometry.H },
        hit: { x: S.pos.x + baseGeometry.W / 2, y: S.pos.y + baseGeometry.H / 2 },
        pos: { x: S.pos.x, y: S.pos.y },
        aim: { x: S.aimX, y: S.aimY, meter: S.meterPos },
      };
    }

    var api = {


      destroy: function () { destroy(); },
      stop: function () { hostExit(); },
      restart: function (mode, variant) { startRound(mode || S.mode, variant || S.variant); },
      state: function () { return S; },
      isActive: function () { return active; },
      refresh: function () { onResize(); },
      debug: function () { return debugSnapshot(); },
    };

    // Start only after every function above is defined (function declarations are hoisted).
    soundOn = readSoundPref();
    loadAssets();
    refreshGeometry();
    buildLayer();
    bindEvents();
    active = true;
    startRound('fist', 'boss');
    startLoop();
    return api;
  }

  root.SPG_FIGHT_UI = {
    version: VERSION,
    create: createFightLayer,
  };
})(typeof globalThis !== 'undefined' ? globalThis : typeof self !== 'undefined' ? self : this);
/**
 * SPG_RUNTIME · W2 —— 帧图集 Canvas2D 渲染器（自包含 classic script）
 *
 * 定位：新地基 L1 的唯一渲染实现。只认两样东西：
 *   - 宿主发来的 intent：{ rev, action, intensity, mood, at, durationMs }
 *   - 冻结 schema 的 atlas：{ version, character, sourceSize, anchor, pages, actions }
 *
 * 硬约束：
 *   1) 这个文件不 import/export，也不依赖 lib/client/parts/* 的其它变量；
 *      浏览器可以直接 <script src="84-runtime.js"> 加载，挂到 globalThis.SPG_RUNTIME。
 *   2) 顶层只做函数定义，不碰 DOM —— 所有 document/window 访问都在 createRenderer 之后。
 *   3) 一个 canvas、一个时钟、没有 <video>，不读 /state、不读 DOM 反推动作。
 *
 * ── 时钟契约（写死，W2 不解决宿主/客户端时钟桥）────────────────────────────
 *   intent.at 与 options.now() **必须使用同一时基**。W2 不做时基换算，也不猜。
 *   预览页两边都用 performance.now()；将来宿主接入时，桥接由 W3 负责。
 *   帧号 = frameAt(action, max(0, now() - 动画起点))。
 *   正常切换（目标页已就绪）严格以 intent.at 为动画起点；
 *   若切换因目标页未就绪而排队，则把动画起点对齐到真正切过去的那一拍
 *   （见 activate(..., deferred)），避免加载延迟把动作开头整段吃掉。
 *   为此 current 同时记 requestedAt（= 最近一次 intent.at）与 startAt（= 动画
 *   实际起点）。宿主 10Hz 重推同一份 intent 时，用 requestedAt 判等，避免每次
 *   调用都把动画从头开始（见 play 的幂等分支）。
 *
 * ── 页管理（硬要求）────────────────────────────────────────────────────────
 *   9 页 × 2048² × 4B ≈ 151MB，绝不能全部常驻。默认最多 maxPages=3 张；
 *   LRU 淘汰时 bitmap.close()。当前动作所在页与正在等待的切换页受保护，
 *   因此极限情况下（maxPages 很小且正在切页）允许短暂多驻留一张在途页。
 *   页没就绪时继续画当前动作的下一帧，绝不清空 canvas；页就绪后在下一个 rAF 切换。
 *
 * ── 对外 API ──────────────────────────────────────────────────────────────
 *   SPG_RUNTIME.createRenderer({
 *     container, atlas, loadImage, now, raf, cancelRaf,
 *     maxPages = 3, smoothing = true, onInput,
 *     mode = 'auto' | 'canvas' | 'static',
 *   }) -> { mount, play, setOverlay, setPose, bounds, hitTest, destroy, stats }
 *   SPG_RUNTIME.frameAt(action, elapsedMs) -> frameIndex
 *   SPG_RUNTIME.validateAtlas(atlas) -> { ok, errors }
 *
 *   mode（R4.3 降级链）：
 *     auto（缺省）：canvas.getContext('2d') 可用 → canvas；不可用/抛错 → static。
 *     canvas：与降级链引入前完全一致（2D 不可用 = 配置错误，直接抛错）。
 *     static：只呈现一帧（当前 intent 的当前帧；没有 intent 就 idle 第 0 帧），
 *             永不排 rAF、不推进帧号；setPose/bounds/hitTest 仍按图集几何可用。
 *             无 2D 上下文时像素无法落屏（浏览器能力缺失），但帧号/几何/降级原因仍可观测。
 *             WebGL 不在本档范围内（只探测能力，不实现）。
 *
 *   play(intent, onEnded?, rate?)：onEnded 只在 loop:false 到末帧时触发一次；
 *     rate 默认 1、夹 0.1..4，帧号 = floor(elapsed * rate * fps / 1000)，intent.at 语义不变。
 *     static 下只呈现一帧，rate 只影响这一帧的取帧相位。
 *   setOverlay(items)：食物/道具叠加层 { image, x, y, w, h, alpha? }，源逻辑坐标；
 *     按数组顺序画在底帧之后，每次真实绘制都重画，不参与页缓存。static 下重画那一帧。
 *   onInput({ type, ... })：click / contextmenu / drag / dragend（见文件末尾）。
 *   bounds()：{ w, h, anchorX, anchorY }——所有帧相对锚点的并集包围盒（逻辑像素，
 *             CSS transform 未缩放之前的尺寸）。挂载层用它把旧桌宠的 size/位置换算成 pose。
 *   stats()：{ mode, degraded, degradedReason, capabilities, framesDrawn, skippedDraws,
 *             lastDrawMs, pages:[{id,state,used,error}], lastError, action, frameIndex,
 *             overlayCount, bounds }
 *     framesDrawn: 真实 clearRect+drawImage 的次数；skippedDraws: rAF 跑了但判定无需重绘的次数
 *                  （R4.4b：帧号/pose/叠加层/尺寸都没变就不碰 canvas，24fps 动作不再按 60fps 画）。
 *     mode: 'canvas' | 'static'（本版本没有 'webgl'）；
 *     degraded: mode === 'static'；
 *     degradedReason: 'no-2d'（2D 上下文缺失）或 null；
 *     capabilities: { canvas2d, webgl }（webgl 只用临时 canvas 探测）。
 */
;(function (root) {
  'use strict';

  var API_VERSION = 'w2-1';

  // 冻结 schema 要求至少这 9 个动作；额外动作允许存在（将来加长尾动作不用改运行时）。
  var REQUIRED_ACTIONS = ['idle', 'walk', 'eat', 'react', 'work', 'wait', 'sleep', 'stretch', 'celebrate'];

  var DRAG_START_PX = 8;   // 位移 >= 8px 才算拖拽
  var CLICK_MAX_MS = 900;  // 按下到松开 < 900ms 才算点击
  var RATE_MIN = 0.1;      // 播放速率下限（0 会让动画静止）
  var RATE_MAX = 4;        // 播放速率上限（避免一帧跳过整段动作）

  function isFiniteNumber(value) {
    return typeof value === 'number' && Number.isFinite(value);
  }

  function errorText(err) {
    if (!err) return 'unknown';
    if (typeof err === 'string') return err;
    return String(err.message || err);
  }

  function closeBitmap(bitmap) {
    if (!bitmap || typeof bitmap.close !== 'function') return;
    try { bitmap.close(); } catch (_) { /* 关不掉也不能影响渲染 */ }
  }

  /**
   * 校验冻结 atlas schema。只做结构/边界检查，不碰文件系统。
   * 返回 { ok, errors }；createRenderer 对 !ok 直接抛错（配置错误，不静默）。
   */
  function validateAtlas(atlas) {
    var errors = [];

    function fail(message) { errors.push(message); }

    if (!atlas || typeof atlas !== 'object' || Array.isArray(atlas)) {
      return { ok: false, errors: ['atlas 必须是对象'] };
    }
    if (atlas.version !== 1) fail('version 必须是 1');
    if (typeof atlas.character !== 'string' || !atlas.character) fail('character 必须是非空字符串');
    if (!Array.isArray(atlas.sourceSize) || atlas.sourceSize.length !== 2
      || !isFiniteNumber(atlas.sourceSize[0]) || !isFiniteNumber(atlas.sourceSize[1])
      || atlas.sourceSize[0] <= 0 || atlas.sourceSize[1] <= 0) {
      fail('sourceSize 必须是 [正整数宽, 正整数高]');
    }
    if (!Array.isArray(atlas.anchor) || atlas.anchor.length !== 2
      || !isFiniteNumber(atlas.anchor[0]) || !isFiniteNumber(atlas.anchor[1])) {
      fail('anchor 必须是 [x, y]');
    }
    if (!Array.isArray(atlas.pages) || atlas.pages.length === 0) fail('pages 不能为空');

    var pageById = Object.create(null);
    var seenPageIds = Object.create(null);
    (atlas.pages || []).forEach(function (page, index) {
      if (!page || typeof page !== 'object') { fail('pages[' + index + '] 必须是对象'); return; }
      if (typeof page.id !== 'string' || !page.id) {
        fail('pages[' + index + '].id 必须是非空字符串');
      } else if (seenPageIds[page.id]) {
        fail('page id 重复：' + page.id);
      } else {
        seenPageIds[page.id] = true;
        pageById[page.id] = page;
      }
      if (typeof page.image !== 'string' || !page.image) fail('page ' + page.id + '.image 必须是非空字符串');
      if (!Number.isInteger(page.w) || page.w <= 0) fail('page ' + page.id + '.w 必须是正整数');
      if (!Number.isInteger(page.h) || page.h <= 0) fail('page ' + page.id + '.h 必须是正整数');
    });

    if (!atlas.actions || typeof atlas.actions !== 'object' || Array.isArray(atlas.actions)) {
      fail('actions 必须是对象');
    } else {
      REQUIRED_ACTIONS.forEach(function (name) {
        if (!atlas.actions[name]) fail('缺少动作：' + name);
      });
      Object.keys(atlas.actions).forEach(function (name) {
        var action = atlas.actions[name];
        if (!action || typeof action !== 'object' || Array.isArray(action)) {
          fail(name + ' 必须是对象');
          return;
        }
        if (!isFiniteNumber(action.fps) || action.fps <= 0) fail(name + '.fps 必须是 > 0 的数字');
        if (!(action.loop === 'cycle' || action.loop === 'pingpong' || action.loop === false)) {
          fail(name + '.loop 必须是 cycle | pingpong | false');
        }
        if (!Array.isArray(action.frames) || action.frames.length === 0) {
          fail(name + '.frames 不能为空');
          return;
        }
        action.frames.forEach(function (frame, index) {
          if (!frame || typeof frame !== 'object') { fail(name + '#' + index + ' 必须是对象'); return; }
          var page = pageById[frame.page];
          if (!page) { fail(name + '#' + index + ' 引用了不存在的 page：' + frame.page); return; }
          if (!Array.isArray(frame.rect) || frame.rect.length !== 4
            || !frame.rect.every(function (v) { return Number.isInteger(v); })) {
            fail(name + '#' + index + ' rect 必须是 [x,y,w,h] 整数');
            return;
          }
          var x = frame.rect[0];
          var y = frame.rect[1];
          var w = frame.rect[2];
          var h = frame.rect[3];
          if (w <= 0 || h <= 0 || x < 0 || y < 0 || x + w > page.w || y + h > page.h) {
            fail(name + '#' + index + ' rect 越界');
          }
          if (!Array.isArray(frame.off) || frame.off.length !== 2
            || !isFiniteNumber(frame.off[0]) || !isFiniteNumber(frame.off[1])) {
            fail(name + '#' + index + ' off 必须是 [dx,dy]');
          }
        });
      });
    }

    return { ok: errors.length === 0, errors: errors };
  }

  /**
   * 纯帧调度：给定动作与 elapsed(ms)，返回帧下标。
   *   cycle:    idx = floor(elapsed*fps/1000) % n
   *   pingpong: period = 2n-2; p = floor(...) % period; idx = p < n ? p : period - p
   *   false:    idx = min(floor(...), n-1)
   * elapsed < 0 / NaN 一律夹到 0；n <= 1 恒为 0（避免 pingpong 的 period=0）。
   */
  function frameAt(action, elapsedMs) {
    var frames = action && Array.isArray(action.frames) ? action.frames : [];
    var n = frames.length;
    if (n <= 1) return 0;

    var fps = Number(action.fps);
    var elapsed = Number(elapsedMs);
    if (!Number.isFinite(elapsed) || elapsed < 0) elapsed = 0;
    if (!Number.isFinite(fps) || fps <= 0) return 0;

    var step = Math.floor((elapsed * fps) / 1000);
    if (!Number.isFinite(step) || step < 0) step = 0;

    if (action.loop === 'cycle') return step % n;
    if (action.loop === 'pingpong') {
      var period = 2 * n - 2;
      var p = step % period;
      return p < n ? p : period - p;
    }
    // loop:false（以及未知 loop，validation 会拦住未知值）：到末帧后静止。
    return step < n ? step : n - 1;
  }

  function defaultNow() {
    if (typeof performance !== 'undefined' && performance && typeof performance.now === 'function') {
      return performance.now();
    }
    return Date.now();
  }

  function defaultRaf(callback) {
    if (typeof requestAnimationFrame === 'function') return requestAnimationFrame(callback);
    return setTimeout(function () { callback(defaultNow()); }, 16);
  }

  function defaultCancelRaf(id) {
    if (typeof cancelAnimationFrame === 'function') { cancelAnimationFrame(id); return; }
    if (typeof clearTimeout === 'function') clearTimeout(id);
  }

  function readDpr() {
    if (typeof window !== 'undefined' && window && isFiniteNumber(window.devicePixelRatio) && window.devicePixelRatio > 0) {
      return window.devicePixelRatio;
    }
    if (root && isFiniteNumber(root.devicePixelRatio) && root.devicePixelRatio > 0) return root.devicePixelRatio;
    return 1;
  }

  function isDocumentHidden() {
    return typeof document !== 'undefined' && document && document.visibilityState === 'hidden';
  }

  function clamp01(value) {
    if (value < 0) return 0;
    if (value > 1) return 1;
    return value;
  }

  /** 播放速率：缺省 1，夹在 0.1..4；非数字回落 1（NaN 不该把动画停住）。 */
  function normalizeRate(value) {
    if (value === undefined || value === null) return 1;
    var n = Number(value);
    if (!Number.isFinite(n)) return 1;
    if (n < RATE_MIN) return RATE_MIN;
    if (n > RATE_MAX) return RATE_MAX;
    return n;
  }

  /**
   * 渲染模式归一化（R4.3）：只认 canvas / static；缺省或未知值一律按 auto。
   * 未知值不猜成 canvas —— auto 会按真实 2D 能力决定，避免拼错 mode 时静默锁定错误路径。
   */
  function normalizeMode(value) {
    if (value === 'canvas' || value === 'static') return value;
    return 'auto';
  }

  // WebGL 能力探测缓存：-1 未探测，0 不支持，1 支持。每次 createRenderer 都探测一次代价高，
  // 同一页面能力不会变，缓存即可（探测本身也不产生渲染上下文）。
  var webglSupportState = -1;

  /**
   * 只探测 WebGL 能力，不实现 WebGL 渲染。
   * 关键约束：**绝不在渲染 canvas 上要第二个上下文**——已拿过 2d 的 canvas 再要 webgl
   * 会失败/告警，还可能影响主渲染。这里用一个临时 canvas，用完尝试 loseContext 释放。
   */
  function probeWebglSupport() {
    if (webglSupportState !== -1) return webglSupportState === 1;
    webglSupportState = 0;
    if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') {
      return false;
    }
    var probe = null;
    try { probe = document.createElement('canvas'); } catch (_) { return false; }
    if (!probe || typeof probe.getContext !== 'function') return false;
    var gl = null;
    try { gl = probe.getContext('webgl2') || probe.getContext('webgl'); } catch (_) { gl = null; }
    if (!gl) return false;
    try {
      var lose = typeof gl.getExtension === 'function' ? gl.getExtension('WEBGL_lose_context') : null;
      if (lose && typeof lose.loseContext === 'function') lose.loseContext();
    } catch (_) { /* 释放失败不影响能力判定 */ }
    webglSupportState = 1;
    return true;
  }

  /** 默认图片加载：fetch -> blob -> createImageBitmap；没有 createImageBitmap 时退回 <img>。 */
  function defaultLoadImage(url) {
    if (typeof fetch !== 'function') return Promise.reject(new Error('fetch 不可用，无法加载 ' + url));
    return fetch(url).then(function (response) {
      if (!response.ok) throw new Error('HTTP ' + response.status + '：' + url);
      return response.blob();
    }).then(function (blob) {
      if (typeof createImageBitmap === 'function') return createImageBitmap(blob);
      return new Promise(function (resolve, reject) {
        var image = new Image();
        image.onload = function () { resolve(image); };
        image.onerror = function () { reject(new Error('图片解码失败：' + url)); };
        image.src = URL.createObjectURL(blob);
      });
    });
  }

  /**
   * 所有动作帧相对锚点的并集包围盒（源像素坐标）。
   * off 已经是「锚点 - 源帧左上角」，所以相对锚点左上角 = -off。
   * canvas 本地锚点 anchorLocal = -min，绘制目标 = anchorLocal - off。
   */
  function computeBounds(atlas) {
    var minX = Infinity;
    var minY = Infinity;
    var maxX = -Infinity;
    var maxY = -Infinity;

    Object.keys(atlas.actions).forEach(function (name) {
      atlas.actions[name].frames.forEach(function (frame) {
        var left = -frame.off[0];
        var top = -frame.off[1];
        var right = left + frame.rect[2];
        var bottom = top + frame.rect[3];
        if (left < minX) minX = left;
        if (top < minY) minY = top;
        if (right > maxX) maxX = right;
        if (bottom > maxY) maxY = bottom;
      });
    });

    if (!Number.isFinite(minX) || !Number.isFinite(minY) || !Number.isFinite(maxX) || !Number.isFinite(maxY)) {
      minX = 0; minY = 0; maxX = 1; maxY = 1;
    }

    return {
      minX: minX,
      minY: minY,
      maxX: maxX,
      maxY: maxY,
      w: Math.max(1, maxX - minX),
      h: Math.max(1, maxY - minY),
      anchorX: -minX,
      anchorY: -minY,
    };
  }

  function createRenderer(options) {
    var opts = options || {};
    var container = opts.container;
    if (!container || typeof container.appendChild !== 'function') {
      throw new Error('createRenderer：container 必须是可 appendChild 的 DOM 容器');
    }
    if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') {
      throw new Error('createRenderer：需要浏览器 document');
    }

    var atlas = opts.atlas;
    var check = validateAtlas(atlas);
    if (!check.ok) {
      var atlasError = new Error('atlas 非法：' + check.errors.slice(0, 5).join('；'));
      atlasError.errors = check.errors;
      throw atlasError;
    }

    var loadImage = typeof opts.loadImage === 'function' ? opts.loadImage : defaultLoadImage;
    var now = typeof opts.now === 'function' ? opts.now : defaultNow;
    var raf = typeof opts.raf === 'function' ? opts.raf : defaultRaf;
    var cancelRaf = typeof opts.cancelRaf === 'function' ? opts.cancelRaf : defaultCancelRaf;

    var maxPages = 3;
    if (opts.maxPages !== undefined && opts.maxPages !== null) {
      var wanted = Number(opts.maxPages);
      if (Number.isFinite(wanted)) maxPages = Math.max(1, Math.floor(wanted));
    }
    var smoothing = opts.smoothing !== false;

    var pageById = Object.create(null);
    atlas.pages.forEach(function (page) { pageById[page.id] = page; });
    var bounds = computeBounds(atlas);

    var canvas = document.createElement('canvas');
    var requestedMode = normalizeMode(opts.mode);
    var ctx = null;
    var contextError = null;
    if (canvas && typeof canvas.getContext === 'function') {
      try { ctx = canvas.getContext('2d') || null; } catch (err) { ctx = null; contextError = err; }
    }
    if (requestedMode === 'canvas' && !ctx) {
      throw new Error(
        'createRenderer：canvas 2d context 不可用'
        + (contextError ? '（' + errorText(contextError) + '）' : ''),
      );
    }
    // auto：2D 可用走 canvas，不可用/抛错降级 static；static：不管 2D 是否可用都只画一帧。
    var mode = requestedMode === 'canvas'
      ? 'canvas'
      : (requestedMode === 'static' ? 'static' : (ctx ? 'canvas' : 'static'));
    var degraded = mode === 'static';
    var degradedReason = mode === 'static' && !ctx ? 'no-2d' : null;
    var capabilities = { canvas2d: !!ctx, webgl: probeWebglSupport() };
    canvas.style.position = 'absolute';
    canvas.style.left = '0';
    canvas.style.top = '0';
    canvas.style.pointerEvents = 'auto';
    canvas.style.userSelect = 'none';
    canvas.style.touchAction = 'none';
    // 默认光标：命中猪身（hitTest）时才切成 pointer，移出/离开画布恢复。
    // 不能只靠 CSS 把整块包围盒都设成 pointer——包围盒含透明边，右键/光标都会误判。
    canvas.style.cursor = 'default';

    // ── 生命周期 / 绘制状态 ────────────────────────────────────────────────
    var destroyed = false;
    var mounted = false;
    var listenersInstalled = false;
    var running = false;
    var rafHandle = 0;
    var dpr = 0;
    var needsRedraw = true;
    var framesDrawn = 0;
    var skippedDraws = 0;
    var lastDrawMs = 0;
    var lastError = null;
    var currentIndex = -1;
    var lastDrawKey = null;
    // R69 点击手感：180ms 的 squash/stretch（旧 dsh-pet 的 markSquash 等价物）。
    // 画在 canvas 里而不是改 CSS transform，避免覆盖 translate/scale 的定位。
    var SQUASH_MS = 180;
    var squashStart = 0;
    var squashing = false;
    // 叠加层（R4.1）：源逻辑坐标，按数组顺序画在底帧之上；不参与页缓存/LRU。
    var overlayItems = [];

    // 当前在演的动作。startAt 是动画起点（通常就是 intent.at；延迟切页时是切换那一拍）。
    var current = null;
    // 因目标页未就绪而排队的切换；就绪前 current 继续演。
    var pending = null;

    var pose = { x: 0.5, y: 1, scale: 1, flip: 1, rot: 0 };

    // ── 页缓存（LRU）──────────────────────────────────────────────────────
    var pages = Object.create(null);
    var useClock = 0;

    function touchPage(entry) {
      useClock += 1;
      entry.used = useClock;
    }

    function pageList() {
      return Object.keys(pages).map(function (id) {
        var entry = pages[id];
        return {
          id: id,
          state: entry.state,
          used: entry.used,
          error: entry.error || null,
        };
      });
    }

    function protectedPages() {
      var set = Object.create(null);
      if (current) current.pageIds.forEach(function (id) { set[id] = true; });
      if (pending) pending.pageIds.forEach(function (id) { set[id] = true; });
      return set;
    }

    function pickVictim(prot) {
      var victim = null;
      Object.keys(pages).forEach(function (id) {
        var entry = pages[id];
        if (!entry || prot[id] || entry.state === 'loading') return;
        if (!victim) { victim = entry; return; }
        var errorRank = entry.state === 'error' ? 0 : 1;
        var victimRank = victim.state === 'error' ? 0 : 1;
        if (errorRank < victimRank || (errorRank === victimRank && entry.used < victim.used)) {
          victim = entry;
        }
      });
      return victim;
    }

    function dropPage(id) {
      var entry = pages[id];
      if (!entry) return;
      closeBitmap(entry.bitmap);
      entry.bitmap = null;
      delete pages[id];
    }

    function makeRoom() {
      var prot = protectedPages();
      while (Object.keys(pages).length >= maxPages) {
        var victim = pickVictim(prot);
        if (!victim) return; // 只剩受保护页/在途页：允许短暂超一张
        dropPage(victim.id);
      }
    }

    function enforceCap() {
      var prot = protectedPages();
      while (Object.keys(pages).length > maxPages) {
        var victim = pickVictim(prot);
        if (!victim) return;
        dropPage(victim.id);
      }
    }

    function pageIdsOf(action) {
      var ids = [];
      var seen = Object.create(null);
      action.frames.forEach(function (frame) {
        if (!seen[frame.page]) {
          seen[frame.page] = true;
          ids.push(frame.page);
        }
      });
      return ids;
    }

    function pagesReady(candidate) {
      for (var i = 0; i < candidate.pageIds.length; i += 1) {
        var entry = pages[candidate.pageIds[i]];
        if (!entry || entry.state !== 'ready' || !entry.bitmap) return false;
      }
      return true;
    }

    function onPageSettled() {
      if (destroyed) return;
      // 静态档没有 rAF 可排：页就绪就在事件里把那一帧补上（只画一次）。
      if (mode === 'static') { presentStatic(); return; }
      // 页就绪后不在事件里直接画：交给下一个 rAF，统一走 tick。
      if (pending && pagesReady(pending)) ensureLoop(true);
      else ensureLoop(false);
    }

    function loadPage(entry) {
      var loading;
      try {
        loading = Promise.resolve(loadImage(entry.image));
      } catch (err) {
        loading = Promise.reject(err);
      }
      entry.promise = loading;

      loading.then(function (bitmap) {
        if (destroyed) { closeBitmap(bitmap); return; }
        if (pages[entry.id] !== entry) { closeBitmap(bitmap); return; } // 已被淘汰/替换
        if (!bitmap) {
          entry.state = 'error';
          entry.error = 'loadImage 返回空';
          lastError = '页 ' + entry.id + '（' + entry.image + '）加载失败：返回空';
          if (pending && pending.pageIds.indexOf(entry.id) >= 0) pending = null;
          onPageSettled();
          return;
        }
        entry.bitmap = bitmap;
        entry.state = 'ready';
        entry.error = null;
        touchPage(entry);
        enforceCap();
        onPageSettled();
      }, function (err) {
        if (destroyed || pages[entry.id] !== entry) return;
        entry.state = 'error';
        entry.error = errorText(err);
        entry.bitmap = null;
        lastError = '页 ' + entry.id + '（' + entry.image + '）加载失败：' + entry.error;
        // 目标页失败：放弃这次切换，保留当前画面；不向宿主抛异常。
        if (pending && pending.pageIds.indexOf(entry.id) >= 0) pending = null;
        enforceCap();
        onPageSettled();
      });
    }

    function ensurePage(id) {
      var entry = pages[id];
      if (entry && entry.state === 'error') {
        dropPage(id); // 下一次 play 允许重试
        entry = null;
      }
      if (entry) {
        touchPage(entry);
        return entry;
      }
      makeRoom();
      entry = {
        id: id,
        image: pageById[id].image,
        state: 'loading',
        bitmap: null,
        error: null,
        used: 0,
        promise: null,
      };
      touchPage(entry);
      pages[id] = entry;
      loadPage(entry);
      return entry;
    }

    // ── 帧与绘制 ──────────────────────────────────────────────────────────
    function ensureLoop(force) {
      // 静态档永不排 rAF（mount / play / setOverlay / resize / 页就绪都走这里）。
      if (destroyed || mode === 'static') return;
      if (running || isDocumentHidden()) return;
      if (!force && !needsAnimation()) return;
      running = true;
      rafHandle = raf(tick);
    }

    function stopLoop() {
      if (rafHandle && cancelRaf) {
        try { cancelRaf(rafHandle); } catch (_) { /* 取消失败也不影响状态复位 */ }
      }
      rafHandle = 0;
      running = false;
    }

    function needsAnimation() {
      if (!current) return false;
      if (current.action.loop !== false) return true;
      return !current.ended;
    }

    function activate(candidate, deferred, at) {
      current = candidate;
      if (deferred && isFiniteNumber(at)) current.startAt = at;
      pending = null;
      currentIndex = -1;
      lastDrawKey = null;
      needsRedraw = true;
      // 切换完成：旧动作页不再受保护；maxPages 很小时在这里立即回收。
      enforceCap();
    }

    /**
     * 叠加层绘制：底帧之后按数组顺序画。坐标与 frame.off 同一坐标系（源逻辑像素），
     * canvas 的 CSS transform 会统一缩放/镜像。单张失败只记 lastError，不影响底帧与其它叠加。
     * 不参与页缓存/LRU —— 每次真实绘制都重画，页淘汰与它无关。
     */
    function drawOverlayItems() {
      for (var i = 0; i < overlayItems.length; i += 1) {
        var item = overlayItems[i];
        try {
          ctx.globalAlpha = item.alpha;
          ctx.drawImage(item.image, item.x, item.y, item.w, item.h);
        } catch (err) {
          lastError = '叠加层绘制失败：' + errorText(err);
        }
      }
      ctx.globalAlpha = 1;
    }

    /** 真实绘制的身份：动作 + 帧号 + 页。帧号不变且没有其它触发条件时，这一拍就可以整拍跳过。 */
    function frameKey(actionName, index, frame) {
      return actionName + '#' + index + '@' + frame.page;
    }

    function drawFrame(actionName, action, index, frame) {
      var entry = pages[frame.page];
      if (!entry || entry.state !== 'ready' || !entry.bitmap) return false;

      var squashT = squashing ? (now() - squashStart) / SQUASH_MS : 1;
      var active = squashing && squashT >= 0 && squashT < 1;
      var key = frameKey(actionName, index, frame);
      if (!needsRedraw && !active && key === lastDrawKey) {
        currentIndex = index;
        return true;
      }

      var drawX = bounds.anchorX - frame.off[0];
      var drawY = bounds.anchorY - frame.off[1];
      var startedAt = now();
      try {
        if (active) {
          var ease = Math.sin(Math.PI * squashT);
          ctx.save();
          ctx.translate(bounds.anchorX, bounds.anchorY);
          ctx.scale(1 + 0.06 * ease, 1 - 0.10 * ease);
          ctx.translate(-bounds.anchorX, -bounds.anchorY);
        }
        ctx.clearRect(0, 0, bounds.w, bounds.h);
        ctx.drawImage(
          entry.bitmap,
          frame.rect[0], frame.rect[1], frame.rect[2], frame.rect[3],
          drawX, drawY, frame.rect[2], frame.rect[3],
        );
        drawOverlayItems();
        if (active) ctx.restore();
      } catch (err) {
        if (active) { try { ctx.restore(); } catch (_) { /* ignore */ } }
        lastError = '绘制失败：' + errorText(err);
        return false;
      }
      framesDrawn += 1;
      currentIndex = index;
      lastDrawKey = key;
      needsRedraw = false;
      lastDrawMs = Math.max(0, now() - startedAt);
      return true;
    }

    /** 静态档就绪判定：没有 2D 时不加载页位图，几何就足以定帧。 */
    function pagesReadyForStatic(candidate) {
      if (!ctx) return true;
      return pagesReady(candidate);
    }

    /**
     * 静态档定帧：只在「首次呈现」时按当前相位算一次，之后冻结（不推进帧号）。
     * 没有 intent 的兜底 idle 固定第 0 帧（契约：没有 intent 就 idle 第 0 帧）。
     */
    function staticFrameIndex(candidate) {
      if (candidate.staticIndex !== null && candidate.staticIndex !== undefined) {
        return candidate.staticIndex;
      }
      var index;
      if (!candidate.intent && candidate.actionName === 'idle') {
        index = 0;
      } else {
        var elapsed = (now() - candidate.startAt) * candidate.rate;
        index = frameAt(candidate.action, elapsed);
      }
      candidate.staticIndex = index;
      return index;
    }

    /**
     * 静态档唯一入口：不排 rAF、不算动画，只把「当前 intent 的当前帧」呈现一次。
     *   有 2D：clearRect + drawImage + 叠加层各一次；
     *   无 2D：canvas 拿不到上下文，像素无法落屏（degradedReason='no-2d'），
     *          但仍锁定帧号并计入 framesDrawn —— 降级行为必须可观测，且几何能力保留。
     * 页没就绪时直接返回；loadPage 的 settle 回调会再进一次（不经过 rAF）。
     */
    function presentStatic() {
      if (destroyed || mode !== 'static') return false;

      // 排队的切换页就绪：现在切过去，并把这一拍算成它的定格相位。
      if (pending && pagesReadyForStatic(pending)) {
        var nextIndex = staticFrameIndex(pending);
        activate(pending, true, now());
        current.staticIndex = nextIndex;
      }

      // 没有 intent（或还没 play 过）：按契约用 idle 第 0 帧兜底。
      if (!current) {
        var idleAction = atlas.actions.idle;
        current = {
          actionName: 'idle',
          action: idleAction,
          intent: null,
          requestedAt: null,
          startAt: now(),
          rate: 1,
          pageIds: pageIdsOf(idleAction),
          ended: true, // 静态帧没有「播完」事件
          onEnded: null,
          staticIndex: 0,
        };
        currentIndex = 0;
        needsRedraw = true;
        lastDrawKey = null;
        if (ctx) current.pageIds.forEach(ensurePage);
      }

      var index = staticFrameIndex(current);
      currentIndex = index;
      var frame = current.action.frames[index];
      if (!frame) return false;

      // 同一帧且没有新内容（例如无关页 settle）：静态档不重复画/重复计数。
      var staticKey = current.actionName + '#' + index + '@' + frame.page;
      if (!needsRedraw && staticKey === lastDrawKey) return true;

      if (ctx) {
        var entry = pages[frame.page];
        // 加载中/失败：等下一次 play / setOverlay / 页 settle，绝不在这里重试成死循环。
        if (!entry || entry.state !== 'ready' || !entry.bitmap) return false;
        var drawX = bounds.anchorX - frame.off[0];
        var drawY = bounds.anchorY - frame.off[1];
        var startedAt = now();
        try {
          ctx.clearRect(0, 0, bounds.w, bounds.h);
          ctx.drawImage(
            entry.bitmap,
            frame.rect[0], frame.rect[1], frame.rect[2], frame.rect[3],
            drawX, drawY, frame.rect[2], frame.rect[3],
          );
        } catch (err) {
          lastError = '绘制失败：' + errorText(err);
          return false;
        }
        drawOverlayItems();
        framesDrawn += 1;
        currentIndex = index;
        lastDrawKey = current.actionName + '#' + index + '@' + frame.page;
        needsRedraw = false;
        lastDrawMs = Math.max(0, now() - startedAt);
        return true;
      }

      // 无 2D：不能 drawImage；记一次「已定帧」让降级与至少一帧可验收。
      framesDrawn += 1;
      currentIndex = index;
      lastDrawKey = current.actionName + '#' + index + '@' + frame.page;
      needsRedraw = false;
      lastDrawMs = 0;
      return true;
    }

    /**
     * 每个 rAF 都跑（时钟/可见性语义不变），但只有「需要」时才真正 clear+draw：
     * 帧号变化、pose 变化、叠加层变化、尺寸变化、首帧 / 恢复可见 / play 新动作。
     * 后四类由 needsRedraw 表达（activate / setPose / setOverlay / resizeBuffer / onVisibilityChange 置位）；
     * 帧号变化体现为 frameKey 不同。两条都不满足就只记 skippedDraws，不碰 canvas。
     * 24fps 的动作在 60Hz rAF 下因此约每 2.5 拍才真正画一次。
     */
    function tick() {
      rafHandle = 0;
      running = false;
      if (destroyed || mode === 'static' || isDocumentHidden()) return;

      var at = now();
      if (pending && pagesReady(pending)) activate(pending, true, at);

      if (current) {
        var action = current.action;
        // 帧号 = floor((elapsed * rate) * fps / 1000)；at 仍是动画起点语义，不受 rate 影响。
        var elapsed = (at - current.startAt) * current.rate;
        var index = frameAt(action, elapsed);
        var frame = action.frames[index];
        var lastIndex = action.frames.length - 1;
        var atEnd = action.loop === false && index >= lastIndex;

        if (frame) {
          var squashActive = squashing && (at - squashStart) < SQUASH_MS;
          if (!needsRedraw && !squashActive && frameKey(current.actionName, index, frame) === lastDrawKey) {
            skippedDraws += 1;
            currentIndex = index;
          } else {
            drawFrame(current.actionName, action, index, frame);
          }
        }

        if (atEnd && !current.ended) {
          current.ended = true;
          var callback = current.onEnded;
          if (callback) {
            try {
              callback({ action: current.actionName, at: current.startAt });
            } catch (err) {
              lastError = 'onEnded 异常：' + errorText(err);
            }
          }
        }
      }

      ensureLoop(false);
      if (squashing) {
        if (now() - squashStart < SQUASH_MS) ensureLoop(true);
        else {
          squashing = false;
          needsRedraw = true;
          ensureLoop(true);
        }
      }
    }

    // ── 布局 / 变换 ───────────────────────────────────────────────────────
    function containerSize() {
      var width = Number(container.clientWidth) || 0;
      var height = Number(container.clientHeight) || 0;
      if ((!width || !height) && typeof container.getBoundingClientRect === 'function') {
        var rect = container.getBoundingClientRect();
        width = width || (rect && rect.width) || 0;
        height = height || (rect && rect.height) || 0;
      }
      return { w: width, h: height };
    }

    /** 只改 transform，不重排 DOM；每帧绘制不再触碰布局。 */
    function applyTransform() {
      if (!canvas.style) return;
      var size = containerSize();
      var scale = pose.scale;
      // transform-origin 在锚点；translate 把锚点送到 (pose.x*vw, pose.y*vh)。
      // 注意 px/py 不能乘 scale：translate 应用在 scale 之后（CSS 右到左），
      // 乘了 scale 会让 scale≠1 时锚点漂移 anchor*(1-scale)（P2a 默认 1.1667 实测偏 25px/48px）。
      var px = pose.x * size.w - bounds.anchorX;
      var py = pose.y * size.h - bounds.anchorY;
      canvas.style.transformOrigin = bounds.anchorX + 'px ' + bounds.anchorY + 'px';
      // rot 只在游戏模式（打飞 / 翻滚）使用。0 时保持原 transform 字符串不变，
      // 不影响普通桌宠的回归断言与像素门禁。
      var rot = Number.isFinite(pose.rot) && pose.rot !== 0 ? (' rotate(' + pose.rot + 'deg)') : '';
      canvas.style.transform = 'translate(' + px + 'px,' + py + 'px) scale(' + (scale * pose.flip) + ',' + scale + ')' + rot;
    }

    function resizeBuffer() {
      dpr = readDpr();
      var bufferW = Math.max(1, Math.ceil(bounds.w * dpr));
      var bufferH = Math.max(1, Math.ceil(bounds.h * dpr));
      if (canvas.width !== bufferW || canvas.height !== bufferH) {
        canvas.width = bufferW;
        canvas.height = bufferH;
        needsRedraw = true;
      }
      canvas.style.width = bounds.w + 'px';
      canvas.style.height = bounds.h + 'px';
      // 无 2D 上下文（static 降级）时没有可设置的变换；尺寸/几何仍写 CSS，hitTest 仍可用。
      if (ctx) {
        if (typeof ctx.setTransform === 'function') ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        else if (typeof ctx.scale === 'function') ctx.scale(dpr, dpr);
        ctx.imageSmoothingEnabled = smoothing;
      }
      applyTransform();
    }

    /**
     * 设置姿态。pose 变化是契约里的「必须补画一次」触发条件之一，但只有值真的变了才置位——
     * 挂载层每份快照都会重推同一个 pose，值相同不能把 10Hz 快照变成 10Hz 重绘。
     * static 档不排 rAF，姿势只影响 CSS transform，保持「只画一帧」的语义不变。
     */
    function setPose(next) {
      if (destroyed) return;
      var data = next || {};
      var changed = false;
      if (isFiniteNumber(data.x)) {
        var nextX = clamp01(data.x);
        if (nextX !== pose.x) { pose.x = nextX; changed = true; }
      }
      if (isFiniteNumber(data.y)) {
        var nextY = clamp01(data.y);
        if (nextY !== pose.y) { pose.y = nextY; changed = true; }
      }
      if (isFiniteNumber(data.scale) && data.scale > 0 && data.scale !== pose.scale) {
        pose.scale = data.scale;
        changed = true;
      }
      if (data.flip === -1 || data.flip === true) {
        if (pose.flip !== -1) { pose.flip = -1; changed = true; }
      } else if (data.flip === 1 || data.flip === false) {
        if (pose.flip !== 1) { pose.flip = 1; changed = true; }
      }
      if (isFiniteNumber(data.rot)) {
        var nextRot = data.rot;
        if (nextRot !== pose.rot) { pose.rot = nextRot; changed = true; }
      }
      if (changed && mode !== 'static') {
        needsRedraw = true;
        ensureLoop(true);   // loop:false 已停时也要补画这一次
      }
      applyTransform();
    }

    // ── 命中测试（矩形级；alpha 级留给后续）────────────────────────────────
    function hitTest(clientX, clientY) {
      if (destroyed || !current || currentIndex < 0) return false;
      if (!isFiniteNumber(clientX) || !isFiniteNumber(clientY)) return false;
      if (typeof canvas.getBoundingClientRect !== 'function') return false;
      var rect = canvas.getBoundingClientRect();
      if (!rect || !(rect.width > 0) || !(rect.height > 0)) return false;
      var right = isFiniteNumber(rect.right) ? rect.right : rect.left + rect.width;
      var bottom = isFiniteNumber(rect.bottom) ? rect.bottom : rect.top + rect.height;
      if (clientX < rect.left || clientX > right || clientY < rect.top || clientY > bottom) return false;

      // 先按 canvas 包围盒归一化到本地逻辑坐标（getBoundingClientRect 已含 CSS transform）。
      var localX = ((clientX - rect.left) / rect.width) * bounds.w;
      var localY = ((clientY - rect.top) / rect.height) * bounds.h;
      var frame = current.action.frames[currentIndex];
      if (!frame) return false;
      var x = bounds.anchorX - frame.off[0];
      var y = bounds.anchorY - frame.off[1];
      return localX >= x && localX <= x + frame.rect[2] && localY >= y && localY <= y + frame.rect[3];
    }

    // ── 输入：click / contextmenu / drag ──────────────────────────────────
    function emit(evt) {
      var handler = typeof opts.onInput === 'function' ? opts.onInput : null;
      if (!handler) return;
      try {
        handler(evt);
      } catch (err) {
        lastError = 'onInput 异常：' + errorText(err);
      }
    }

    function hasInputHandler() {
      return typeof opts.onInput === 'function';
    }

    function hasCapture() {
      return typeof canvas.setPointerCapture === 'function';
    }

    function capturePointer(pointerId) {
      if (!hasCapture() || pointerId === undefined || pointerId === null) return;
      try { canvas.setPointerCapture(pointerId); } catch (_) { /* 捕获失败仍可继续 */ }
    }

    function releasePointer(pointerId) {
      if (typeof canvas.releasePointerCapture !== 'function' || pointerId === undefined || pointerId === null) return;
      try { canvas.releasePointerCapture(pointerId); } catch (_) { /* 已释放 */ }
    }

    var press = null;

    function onPointerDown(evt) {
      if (destroyed || !evt) return;
      if (evt.isPrimary === false) return;
      if (typeof evt.button === 'number' && evt.button !== 0) return; // 右键走 contextmenu
      if (press) return; // 已有指针在按：忽略第二根手指
      press = {
        pointerId: evt.pointerId,
        x: evt.clientX,
        y: evt.clientY,
        lastX: evt.clientX,
        lastY: evt.clientY,
        at: now(),
        dragging: false,
      };
      // 按下就捕获：指针移出 canvas 后仍能收到 pointerup，避免 press 悬挂导致后续输入全被忽略。
      // 只影响这一根指针；不 preventDefault，不吞页面其它输入。
      capturePointer(press.pointerId);
    }

    function onPointerMove(evt) {
      if (destroyed || !press || !evt) return;
      if (evt.pointerId !== undefined && press.pointerId !== undefined && evt.pointerId !== press.pointerId) return;

      var totalX = evt.clientX - press.x;
      var totalY = evt.clientY - press.y;
      var distance = Math.sqrt(totalX * totalX + totalY * totalY);

      if (!press.dragging) {
        if (distance < DRAG_START_PX) return; // 阈值内不产生 drag，也不更新 last（首帧 drag 含完整位移）
        press.dragging = true;
      }

      // 拖拽期间只给增量；手势结果由宿主上报，渲染器不碰 LifeState。
      var dx = evt.clientX - press.lastX;
      var dy = evt.clientY - press.lastY;
      press.lastX = evt.clientX;
      press.lastY = evt.clientY;
      if (dx !== 0 || dy !== 0) emit({ type: 'drag', dx: dx, dy: dy });
    }

    function onPointerUp(evt) {
      if (destroyed || !press || !evt) return;
      if (evt.pointerId !== undefined && press.pointerId !== undefined && evt.pointerId !== press.pointerId) return;

      var state = press;
      press = null;
      releasePointer(state.pointerId);

      if (state.dragging) {
        var dx = evt.clientX - state.lastX;
        var dy = evt.clientY - state.lastY;
        if (dx !== 0 || dy !== 0) emit({ type: 'drag', dx: dx, dy: dy });
        emit({ type: 'dragend' });
        return;
      }

      var movedX = evt.clientX - state.x;
      var movedY = evt.clientY - state.y;
      var distance = Math.sqrt(movedX * movedX + movedY * movedY);
      var held = now() - state.at;

      if (distance >= DRAG_START_PX) {
        // 快速甩出：没有 move 事件也补一条 drag，再结束。
        emit({ type: 'drag', dx: movedX, dy: movedY });
        emit({ type: 'dragend' });
        return;
      }
      if (held < CLICK_MAX_MS) {
        emit({ type: 'click', x: evt.clientX, y: evt.clientY });
      }
    }

    function onPointerCancel(evt) {
      if (!press) return;
      if (evt && evt.pointerId !== undefined && press.pointerId !== undefined
        && evt.pointerId !== press.pointerId) return;
      var state = press;
      press = null;
      releasePointer(state.pointerId);
      if (state.dragging) emit({ type: 'dragend' });
    }

    /** 捕获意外丢失（窗口失焦、浏览器打断）时复位，避免 press 悬挂。 */
    function onLostPointerCapture(evt) {
      if (!press) return;
      if (evt && evt.pointerId !== undefined && press.pointerId !== undefined
        && evt.pointerId !== press.pointerId) return;
      var state = press;
      press = null;
      if (state.dragging) emit({ type: 'dragend' });
    }

    /**
     * 悬停光标：只有指针真正落在当前帧（猪身）上才显示 pointer。
     * 用 hitTest 而不是整块 canvas 矩形，是因为 canvas 是「所有帧的并集包围盒」，
     * 透明边很大；整块设 pointer 会让猪身外的空白也像可点区域。
     */
    function onCursorMove(evt) {
      if (destroyed || !evt) return;
      var over = false;
      try { over = hitTest(evt.clientX, evt.clientY); } catch (_) { over = false; }
      var next = over ? 'pointer' : 'default';
      if (canvas.style.cursor !== next) canvas.style.cursor = next;
    }

    function onCursorLeave() {
      if (destroyed) return;
      canvas.style.cursor = 'default';
    }

    function onContextMenu(evt) {
      if (destroyed || !evt || !hasInputHandler()) return;
      // 只有真的点在猪身上才吞浏览器菜单；canvas 包围盒里的透明边不能拦宿主右键。
      // 挂载层还有一层 window capture（P4）：真实的合成事件会先到那里，这里的
      // hitTest 是给「直接 dispatch 到 canvas」的路径兜底，两层不会双开。
      if (!hitTest(evt.clientX, evt.clientY)) return;
      // 只有宿主真的接了输入才吞掉浏览器菜单；没接就放行，不吞页面输入。
      if (typeof evt.preventDefault === 'function') evt.preventDefault();
      emit({ type: 'contextmenu', x: evt.clientX, y: evt.clientY });
    }

    // ── 监听与生命周期 ────────────────────────────────────────────────────
    function onVisibilityChange() {
      // 静态档没有循环可停/可恢复：可见性逻辑无意义，直接跳过。
      if (destroyed || mode === 'static') return;
      if (isDocumentHidden()) {
        stopLoop();
        return;
      }
      // 恢复时按 now 续上：startAt 不变，帧号自然跳到当前相位，不从头播。
      // 「恢复可见」本身也是必须重画一次的状态变更（后台期间浏览器可能丢弃/冻结画面），
      // 所以强制置 needsRedraw 并排一拍；loop:false 已停也能补上这一次。
      needsRedraw = true;
      ensureLoop(true);
    }

    function onResize() {
      if (destroyed) return;
      var previousDpr = dpr;
      resizeBuffer();   // buffer 尺寸真的变了会置 needsRedraw
      // static：buffer 重设会清空画布，补画那一帧（仍然只画一次，不排 rAF）。
      if (mode === 'static') { presentStatic(); return; }
      // 尺寸变化（buffer 重建 / DPR 变化）必须重画当前帧一次。
      if (needsRedraw || dpr !== previousDpr) ensureLoop(true);
    }

    function installListeners() {
      if (listenersInstalled) return;
      listenersInstalled = true;
      canvas.addEventListener('pointerdown', onPointerDown, { passive: true });
      canvas.addEventListener('pointermove', onPointerMove, { passive: true });
      canvas.addEventListener('pointermove', onCursorMove, { passive: true });
      canvas.addEventListener('pointerleave', onCursorLeave, { passive: true });
      canvas.addEventListener('pointerup', onPointerUp, { passive: true });
      canvas.addEventListener('pointercancel', onPointerCancel, { passive: true });
      canvas.addEventListener('lostpointercapture', onLostPointerCapture);
      canvas.addEventListener('contextmenu', onContextMenu, { passive: false });
      if (typeof document !== 'undefined' && document && typeof document.addEventListener === 'function') {
        document.addEventListener('visibilitychange', onVisibilityChange);
      }
      if (typeof window !== 'undefined' && window && typeof window.addEventListener === 'function') {
        window.addEventListener('resize', onResize);
      }
    }

    function removeListeners() {
      if (!listenersInstalled) return;
      listenersInstalled = false;
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointermove', onCursorMove);
      canvas.removeEventListener('pointerleave', onCursorLeave);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerCancel);
      canvas.removeEventListener('lostpointercapture', onLostPointerCapture);
      canvas.removeEventListener('contextmenu', onContextMenu);
      if (typeof document !== 'undefined' && document && typeof document.removeEventListener === 'function') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
      if (typeof window !== 'undefined' && window && typeof window.removeEventListener === 'function') {
        window.removeEventListener('resize', onResize);
      }
    }

    function mount() {
      if (destroyed) return api;
      if (!mounted) {
        if (canvas.parentNode !== container) container.appendChild(canvas);
        installListeners();
        mounted = true;
      }
      applyTransform();
      if (mode === 'static') {
        // 静态档 mount 只呈现一帧（没 intent 就 idle #0），绝不排 rAF。
        presentStatic();
        return api;
      }
      if (needsRedraw && current) ensureLoop(true);
      else ensureLoop(false);
      return api;
    }

    function play(intent, onEnded, rate) {
      if (destroyed) return false;
      var input = intent || {};
      var actionName = input.action;
      var action = atlas.actions[actionName];
      if (!action) {
        lastError = '未知动作：' + String(actionName);
        return false;
      }

      // rate 兼容四种写法：play(intent, onEnded, rate) / play(intent, rate) /
      // play(intent, { rate }) / intent.rate。缺省 1；夹 0.1..4，at 语义不变。
      var rateValue = normalizeRate(
        rate !== undefined
          ? rate
          : (typeof onEnded === 'number'
            ? onEnded
            : (onEnded && typeof onEnded === 'object' ? onEnded.rate : input.rate)),
      );
      var endedCallback = typeof onEnded === 'function' ? onEnded : null;

      var atProvided = isFiniteNumber(input.at);
      var at = atProvided ? input.at : now();

      // 宿主会以 10Hz 重推同一份 intent（W1 在动作持续期间把 at 固定为 startedAt）。
      // 同动作 + 同 intent.at：只更新 intent（mood/intensity 等），不重建 candidate、
      // 不重新预取页、不重置 rAF，更不重启动画。
      if (current && current.actionName === actionName && atProvided && current.requestedAt === input.at) {
        current.intent = input;
        if (endedCallback) current.onEnded = endedCallback;
        current.rate = rateValue;   // 同动作允许运行时换速率（下一拍按新 rate 算帧号）
        // 最新意图已经回到当前动作：丢弃已过期的排队切换。
        if (pending) pending = null;
        return true;
      }

      var candidate = {
        actionName: actionName,
        action: action,
        intent: input,
        requestedAt: at, // 识别「同一份 intent」用；延迟切页时不一定等于 startAt
        startAt: at,     // 动画起点；延迟到页就绪那一拍激活时会被 activate 改写
        rate: rateValue, // 播放速率：只缩放 elapsed，不改 at
        pageIds: pageIdsOf(action),
        ended: false,
        onEnded: endedCallback,
        staticIndex: null, // static 档首次呈现时定帧，之后冻结（不推进帧号）
      };

      // 先预取目标页；旧动作不停、不淡出、不清画布。
      // static 且无 2D 时不加载位图：几何即可定帧，省掉必然无法绘制的网络请求。
      pending = candidate;
      if (ctx) candidate.pageIds.forEach(ensurePage);

      if (pagesReadyForStatic(candidate)) {
        // 目标页已就绪：canvas 档严格按 intent.at 起算（见文件头时钟契约）；
        // static 档只把这一帧呈现一次，不排循环。
        activate(candidate, false);
        if (mode === 'static') presentStatic();
        else ensureLoop(false);
      }
      // 未就绪：canvas 档旧动作继续演；static 档等页 settle 回调补那一帧。
      return true;
    }

    /**
     * 设置叠加层（R4.1）：items 元素 { image, x, y, w, h, alpha? }。
     * 坐标是源逻辑坐标（与 frame.off / bounds.anchor 同一坐标系），绘制时由 canvas 的
     * CSS transform 一起缩放；按数组顺序画在底帧之后，alpha 缺省 1。
     * 非法元素跳过；空数组 / null 清空。叠加层不改变 canvas 尺寸、位置与命中测试。
     */
    function setOverlay(items) {
      if (destroyed) return;
      var next = [];
      if (items === null || items === undefined) {
        // 清空：next 保持空数组
      } else if (!Array.isArray(items)) {
        return;   // 非数组：忽略，别把已有叠加层误清掉
      } else {
        for (var i = 0; i < items.length; i += 1) {
          var item = items[i];
          if (!item || typeof item !== 'object' || !item.image) continue;
          if (!isFiniteNumber(item.x) || !isFiniteNumber(item.y)
            || !isFiniteNumber(item.w) || !isFiniteNumber(item.h)
            || item.w <= 0 || item.h <= 0) continue;
          next.push({
            image: item.image,
            x: item.x,
            y: item.y,
            w: item.w,
            h: item.h,
            alpha: isFiniteNumber(item.alpha) ? clamp01(item.alpha) : 1,
          });
        }
      }
      overlayItems = next;
      needsRedraw = true;
      if (mode === 'static') { presentStatic(); return; } // 静态帧也要把叠加层补画到底帧上
      ensureLoop(true);   // 静态帧（loop:false 已停）也要重画一次
    }

    function destroy() {
      if (destroyed) return;
      destroyed = true;
      stopLoop();
      removeListeners();
      press = null;
      Object.keys(pages).forEach(function (id) { dropPage(id); });
      pages = Object.create(null);
      current = null;
      pending = null;
      currentIndex = -1;
      overlayItems = [];
      if (canvas.parentNode && typeof canvas.parentNode.removeChild === 'function') {
        canvas.parentNode.removeChild(canvas);
      } else if (typeof container.removeChild === 'function') {
        try { container.removeChild(canvas); } catch (_) { /* 已经不在容器里 */ }
      }
    }

    /**
     * 包围盒只读投影（逻辑像素）。挂载层用它算默认尺寸/位置；返回副本，
     * 避免调用方改到内部绘制几何（anchorLocal 由 computeBounds 固定）。
     */
    function boundsInfo() {
      return {
        w: bounds.w,
        h: bounds.h,
        anchorX: bounds.anchorX,
        anchorY: bounds.anchorY,
        // 源帧坐标系：旧桌宠的 size=420 是「视频宽度」，必须按 640 的源宽缩放（420/640），
        // 而不是按包围盒/360 的高度。位置也按源帧的右缘/上缘算，才能和旧桌宠对齐。
        sourceW: atlas.sourceSize[0],
        sourceH: atlas.sourceSize[1],
        sourceAnchorX: atlas.anchor[0],
        sourceAnchorY: atlas.anchor[1],
      };
    }

    function stats() {
      return {
        // R4.3 降级链：渲染档位与能力必须可观测（本版本没有 'webgl' 档）。
        mode: mode,
        degraded: degraded,
        degradedReason: degradedReason,
        capabilities: { canvas2d: capabilities.canvas2d, webgl: capabilities.webgl },
        framesDrawn: framesDrawn,
        skippedDraws: skippedDraws,
        lastDrawMs: lastDrawMs,
        pages: pageList(),
        lastError: lastError,
        action: current ? current.actionName : null,
        frameIndex: currentIndex,
        overlayCount: overlayItems.length,
        bounds: boundsInfo(),
      };
    }

    /**
     * 点击的 squash/stretch（R69）：由挂载层在 click 命中时调用。
     * 不改 CSS transform，只在 drawFrame 里围绕锚点短暂缩放；静态档不排 rAF，返回 false。
     */
    function squash() {
      if (destroyed || mode === 'static') return false;
      squashing = true;
      squashStart = now();
      needsRedraw = true;
      ensureLoop(true);
      return true;
    }

    var api = {
      mount: mount,
      play: play,
      setOverlay: setOverlay,
      setPose: setPose,
      bounds: boundsInfo,
      hitTest: hitTest,
      squash: squash,
      hasAction: function (name) { return typeof name === 'string' && !!atlas.actions[name]; },
      destroy: destroy,
      stats: stats,
    };

    resizeBuffer();

    return api;
  }

  root.SPG_RUNTIME = {
    version: API_VERSION,
    createRenderer: createRenderer,
    frameAt: frameAt,
    validateAtlas: validateAtlas,
  };
})(typeof globalThis !== 'undefined' ? globalThis : typeof self !== 'undefined' ? self : this);
// =====================================================================
// R71 对话 + 设置（85-chat-settings.js）
//
// 为什么是面板而不是气泡：对话要历史、输入、表情包；设置要一组开关和提示词。
// 两者都复用 Panels 的 panel 壳（root/head/act/busy），不新增第二套浮层。
// =====================================================================

function SpgChatPage(props) {
  const st = props.st || {};
  const act = props.act;
  const busy = !!props.busy;
  const chat = st.chat || {};
  const messages = Array.isArray(chat.messages) ? chat.messages : [];
  const memes = Array.isArray(st.memes) ? st.memes : [];
  const [input, setInput] = React.useState('');
  const [memeOpen, setMemeOpen] = React.useState(false);
  const [sending, setSending] = React.useState(false);
  const listRef = React.useRef(null);

  React.useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    try { el.scrollTop = el.scrollHeight; } catch { /* ignore */ }
  }, [messages.length, sending]);

  const memeUrl = (name) => {
    const hit = memes.find((m) => m && m.name === name);
    return hit ? hit.url : '/sharkpig-games/meme/' + encodeURIComponent(name) + '.png';
  };

  const send = async (meme) => {
    if (sending || busy) return;
    const text = String(input || '').trim();
    if (!text && !meme) return;
    setSending(true);
    setMemeOpen(false);
    setInput('');
    try { await act('/chat', meme ? { meme } : { text }); } finally { setSending(false); }
  };

  return h('div', { className: 'spg-chat' },
    h('div', { className: 'spg-chat-list', ref: listRef, 'aria-live': 'polite' },
      messages.length === 0
        ? h('div', { className: 'spg-chat-empty' },
            h('div', { className: 'spg-chat-empty-emoji' }, '🐷'),
            h('div', null, '我在这儿。想说什么都行，或者发张表情。'))
        : messages.map((m, i) => {
            const mine = m.who === 'user';
            return h('div', { key: i, className: 'spg-chat-row' + (mine ? ' mine' : '') },
              h('div', { className: 'spg-chat-bubble' },
                m.meme ? h('img', {
                  className: 'spg-chat-meme',
                  src: memeUrl(m.meme),
                  alt: m.meme,
                  draggable: false,
                  onError: (e) => { try { e.currentTarget.style.display = 'none'; } catch { /* ignore */ } },
                }) : null,
                m.text ? h('span', { className: 'spg-chat-text' }, m.text) : null,
              ),
            );
          }),
      sending
        ? h('div', { className: 'spg-chat-row' },
            h('div', { className: 'spg-chat-bubble spg-chat-thinking' }, '它想了想…'))
        : null,
    ),
    memeOpen
      ? h('div', { className: 'spg-chat-memes' },
          memes.map((m) => h('button', {
            key: m.name,
            type: 'button',
            className: 'spg-chat-meme-btn',
            title: m.name,
            onClick: () => { void send(m.name); },
          }, h('img', { src: m.url, alt: m.name, draggable: false }))),
        )
      : null,
    h('div', { className: 'spg-chat-composer' },
      h('button', {
        type: 'button',
        className: 'spg-chat-sticker' + (memeOpen ? ' on' : ''),
        title: '发表情',
        'aria-label': '发表情',
        onClick: () => setMemeOpen((v) => !v),
      }, '😀'),
      h('input', {
        className: 'spg-chat-input',
        type: 'text',
        maxLength: 300,
        placeholder: '跟它说点什么…',
        value: input,
        disabled: sending,
        onChange: (e) => setInput(e.target.value),
        onKeyDown: (e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            void send('');
          }
        },
      }),
      h('button', {
        type: 'button',
        className: 'spg-chat-send',
        disabled: sending || (!String(input || '').trim()),
        onClick: () => { void send(''); },
      }, '发送'),
    ),
  );
}

function SpgSettingsPage(props) {
  const st = props.st || {};
  const act = props.act;
  const busy = !!props.busy;
  const s = st.settings || {};
  const [chatPrompt, setChatPrompt] = React.useState(String(s.chatPrompt || ''));
  const [whisperPrompt, setWhisperPrompt] = React.useState(String(s.whisperPrompt || ''));
  const [saved, setSaved] = React.useState('');

  React.useEffect(() => {
    setChatPrompt(String(s.chatPrompt || ''));
    setWhisperPrompt(String(s.whisperPrompt || ''));
  }, [s.chatPrompt, s.whisperPrompt]);

  const toggle = (key) => {
    if (busy) return;
    if (key === 'desktop') {
      if (s.desktop) {
        try { window.__spgCloseDesktop && window.__spgCloseDesktop(); } catch { /* ignore */ }
        void act('/settings', { desktop: false });
        return;
      }
      void (async () => {
        let ok = false;
        try { ok = !!(window.__spgOpenDesktop && await window.__spgOpenDesktop()); } catch { ok = false; }
        if (ok) await act('/settings', { desktop: true });
        else {
          setSaved('当前浏览器不支持置顶桌面窗，试试 Chrome/Edge');
          window.setTimeout(() => setSaved(''), 2200);
        }
      })();
      return;
    }
    void act('/settings', { [key]: !s[key] });
  };
  const savePrompt = async (key, value) => {
    if (busy) return;
    const res = await act('/settings', { [key]: String(value || '') });
    setSaved(res && res.ok === false ? '没保存成功：' + (res.reason || '') : '已保存');
    window.setTimeout(() => setSaved(''), 1600);
  };
  const num = (key, lo, hi) => h('input', {
    className: 'spg-set-num',
    type: 'number',
    min: lo,
    max: hi,
    value: Number(s[key]) || lo,
    disabled: busy,
    onChange: (e) => {
      const v = Math.max(lo, Math.min(hi, Math.floor(Number(e.target.value) || lo)));
      if (v !== Number(s[key])) void act('/settings', { [key]: v });
    },
  });

  const row = (key, title, hint) => h('label', { className: 'spg-set-row' },
    h('span', { className: 'spg-set-label' },
      h('b', null, title),
      hint ? h('small', null, hint) : null,
    ),
    h('button', {
      type: 'button',
      className: 'spg-switch' + (s[key] ? ' on' : ''),
      role: 'switch',
      'aria-checked': !!s[key],
      'aria-label': title,
      disabled: busy,
      onClick: () => toggle(key),
    }, s[key] ? '开' : '关'),
  );

  return h('div', { className: 'spg-settings' },
    h('div', { className: 'spg-set-section' }, '声音与动作'),
    row('clickSound', '点击音效', '点它时播 click-duck（独立于提示音）'),
    row('physics', '物理抛掷', '拖起来甩出去会飞、会弹'),
    row('desktop', '桌面模式', '独立置顶浮窗（Chrome/Edge）'),
    h('div', { className: 'spg-set-section' }, '对话'),
    row('chatEnabled', '允许对话', '右键「💬 对话」可聊天'),
    h('div', { className: 'spg-set-line' },
      h('span', null, '记忆轮数'),
      num('chatMemoryRounds', 0, 30),
      h('small', null, '每次带给模型最近几轮'),
    ),
    h('div', { className: 'spg-set-field' },
      h('span', null, '对话人设（留空用默认鲨猪）'),
      h('textarea', {
        className: 'spg-set-textarea',
        rows: 3,
        maxLength: 600,
        value: chatPrompt,
        disabled: busy,
        onChange: (e) => setChatPrompt(e.target.value),
        onBlur: () => savePrompt('chatPrompt', chatPrompt),
      }),
    ),
    h('div', { className: 'spg-set-section' }, '碎碎念与配图'),
    row('whisperEnabled', '自动碎碎念', '饿了/渴了/闲着时自己嘟囔'),
    row('whisperImage', '碎碎念配图', '偶尔带一张表情包'),
    h('div', { className: 'spg-set-line' },
      h('span', null, '间隔（分钟）'),
      num('whisperEveryMin', 5, 180),
      h('small', null, '到点才可能说，不保证每次都说'),
    ),
    h('div', { className: 'spg-set-field' },
      h('span', null, '碎碎念人设（留空用默认）'),
      h('textarea', {
        className: 'spg-set-textarea',
        rows: 2,
        maxLength: 300,
        value: whisperPrompt,
        disabled: busy,
        onChange: (e) => setWhisperPrompt(e.target.value),
        onBlur: () => savePrompt('whisperPrompt', whisperPrompt),
      }),
    ),
    saved ? h('div', { className: 'spg-set-saved', role: 'status' }, saved) : null,
  );
}
// =====================================================================
// 客户端自检台（85-debug.js）
//
// 为什么存在：2026-11-28 查"喂食后食物看不见"，三轮都卡在
//   "浏览器里跑的是哪一版客户端 / 叠层到底走到哪一步 / 被谁盖住"，
// 每次都要让用户开 F12 贴日志。这份心跳把这些事实直接送给宿主，
// 用 `scripts/debug.ps1`（或 GET /sharkpig-games/debug/console?format=text）一条命令看完。
//
// 约束：
//   · 只读取，不改业务；任何异常吞掉，绝不影响面板。
//   · 环形缓冲 100 条事件，心跳每 5 秒一次，只送增量。
//   · 手查：控制台里 `__spgDbg.events` / `__spgDbg.caps`。
// =====================================================================
const SPG_DBG = {
  bootAt: Date.now(),
  caps: CLIENT_CAPS,
  events: [],
  poll: { ok: 0, err: 0, lastAt: 0, lastMs: 0 },
  sentAt: 0,
  lastReportAt: 0,
};

/** 记一条事件（环形缓冲 100）。detail 只放能 JSON 化的小对象。 */
function dbgEvent(kind, detail) {
  try {
    SPG_DBG.events.push({ at: Date.now(), kind: String(kind), detail: detail === undefined ? null : detail });
    if (SPG_DBG.events.length > 100) SPG_DBG.events.splice(0, SPG_DBG.events.length - 100);
  } catch { /* ignore */ }
}

/** 心跳：把新增事件 + 连接健康报给宿主。失败静默（断网时不该再刷屏）。 */
function dbgReport() {
  const now = Date.now();
  const fresh = SPG_DBG.events.filter((e) => e.at > SPG_DBG.sentAt);
  SPG_DBG.sentAt = now;
  SPG_DBG.lastReportAt = now;
  const body = {
    caps: SPG_DBG.caps,
    at: now,
    ageSec: Math.round((now - SPG_DBG.bootAt) / 1000),
    href: (() => { try { return String(location.href).slice(0, 160); } catch { return ''; } })(),
    ua: (() => { try { return String(navigator.userAgent).slice(0, 160); } catch { return ''; } })(),
    poll: SPG_DBG.poll,
    events: fresh.slice(-50),
  };
  try {
    fetch(API + '/debug/report', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }).catch(() => { /* ignore */ });
  } catch { /* ignore */ }
}

/** 探一次 /state：证明浏览器到宿主这条路还活着，顺带量个延迟。 */
function dbgPing() {
  const t0 = Date.now();
  try {
    fetch(API + '/state', { cache: 'no-store' })
      .then((r) => r.json())
      .then(() => { SPG_DBG.poll.ok += 1; SPG_DBG.poll.lastAt = Date.now(); SPG_DBG.poll.lastMs = Date.now() - t0; })
      .catch(() => { SPG_DBG.poll.err += 1; SPG_DBG.poll.lastAt = Date.now(); });
  } catch {
    SPG_DBG.poll.err += 1;
  }
}

function installDebug() {
  try {
    // 默认**不上报**：诊断是工具的事，不该让产品常驻发心跳。
    // 只有地址带 ?spgdebug=1（或 localStorage.spgDebug='1'）才开——scripts/inspect.mjs 会自动带上。
    // 但 window.__spgDbg 始终挂着，控制台/CDP 随时能读事件环，不需要开开关。
    window.__spgDbg = SPG_DBG;
    let beacon = false;
    try {
      const q = new URLSearchParams(location.search);
      beacon = q.get('spgdebug') === '1' || (() => { try { return localStorage.getItem('spgDebug') === '1'; } catch { return false; } })();
    } catch { beacon = false; }
    SPG_DBG.beacon = beacon;
    window.addEventListener('error', (e) => dbgEvent('js-error', { msg: String((e && e.message) || '').slice(0, 200) }));
    window.addEventListener('unhandledrejection', (e) => {
      const r = e && e.reason;
      dbgEvent('js-rejection', { msg: String((r && r.message) || r || '').slice(0, 200) });
    });
    dbgEvent('boot', { caps: SPG_DBG.caps, beacon });
    if (!beacon) return;
    dbgReport();
    setInterval(() => { dbgPing(); dbgReport(); }, 5000);
  } catch { /* ignore */ }
}
// =====================================================================
// W3b · 客户端挂载接线（86-runtime-mount.js）
//
// 把 W2 的帧图集渲染器（84-runtime.js，globalThis.SPG_RUNTIME.createRenderer）
// 接到 DSH 页面，影子模式：宿主默认关闭，打开后由本组件接管画面。
//
// 契约：
//   GET  API + '/runtime'       关闭 1s 轮询；打开 10Hz（document.hidden 降到 1s；
//                               连续 3s 没有新的 play key 退避到 4Hz，key 一变立刻回 10Hz）
//   GET  <atlas.base>/atlas.json → SPG_RUNTIME.createRenderer({ container: stage, ... })
//   GET  API + '/pic/<key>.png'  → 食物叠层（R4.1，按 key 缓存）
//   快照 overlay + effects        → renderer.setOverlay([食物?, zzz?])（R4.2 合成，zzz 压最上层）
//   快照 speech                   → shadow root 里的一个气泡 div（R5，不进 canvas/不影响 hitTest）
//   GET  API + '/state'（低频）    → snap.travel.trip → 出门木牌 / 归来 💤 / 菜单收敛（S3）
//   POST API + '/runtime/input' { type: 'click' }
//   POST API + '/runtime/input' { type: 'pose', x, y, flip, build }   ← 只用于首次摆位 / dragend
//   POST API + '/menu/action'   { label }（复用旧面板的菜单入口）
//
// 姿态与尺寸权威（ADR-002 / SPEC-C6/C7/C8）：
//   1) 渲染只认快照：setPose({ x, y, scale: snap.pose.scale, flip })；客户端不自己决定 scale。
//   2) 仅当 snap.pose.settled === false 且 renderer.bounds() 就绪时，用 spgMountPlacement
//      算一次右上角 x/y（scale 用 snap.display.scale），POST 一次后本地乐观跟手，等宿主回显；
//      之后不再因为快照摆位。别的时候（除 dragend）客户端不 POST pose。
//   3) drag 只发 dx/dy：在挂载层累积成绝对位移，拖动期间本地 setPose 跟手，
//      dragend 把最终归一化 pose 提交宿主（不带 scale —— 尺寸是服务端配置）。
//   4) build 不匹配（两边都有 id 且不等）：sessionStorage 保证只 location.reload() 一次；
//      已 reload 过仍不等 → console.warn 一次并继续渲染。服务端已保证尺寸单源、姿态写入忽略
//      scale，旧 bundle 也画不错；“不显示”比“显示”更糟（2026-12-05 契约修订）。
//   5) 旧服务端（快照没有 build/display/pose.settled）：按 snap.pose.scale 渲染、跳过 build
//      检查、不做自动摆位（部署顺序不同也不会把宠物藏起来）。
//   6) contextmenu：shadow root 内自建三项菜单，点击复用 POST /menu/action。
//      菜单可被“点外部 / Esc / 再次右键”关闭，不碰 dsh-pet 的 /menu/*。
//
// P4（真实右键/悬停光标）：
//   1) 真实右键走 window capture：composedPath 含我们的 canvas 且 renderer.hitTest
//      命中当前帧时，preventDefault + stopImmediatePropagation 后再 toggleMenu；
//      宿主浮层盖住猪、或 canvas 包围盒的透明边，都不抢宿主右键。
//      为什么必须有这一层：canvas bubble 里打开菜单时注册的 document「点外部关闭」
//      监听会被同一个真实事件冒泡触发，菜单刚开就被关掉（合成事件跨不出 shadow root，
//      所以旧 repro 看不出来）。capture 拦住冒泡后同一次右键只开一次。
//   2) 光标由 84-runtime 的 pointermove + hitTest 切换 pointer/default，移出恢复。
//
// 播放判据：rev 每 100ms 都会变（宿主 tick），所以 play 只认
// `action + '|' + at + '|' + mood`；W1 之后同一个动作的 at 稳定等于 action.startedAt。
// rev 不参与播放，只可能用于调试/去重统计。
//
// 硬边界：
//   1) 不改 dsh-pet 任何文件；只往 document.head 插一条
//      `.dsh-pet-root{display:none!important}`，teardown 时删掉。
//   2) 所有 DOM/网络/渲染异常都在 effect 内吞掉，绝不冒到 React 渲染。
//   3) teardown 幂等：renderer.destroy() / 清 timer / 关菜单 / 删隐藏样式 / 清 stage。
//   4) 页面隐藏时轮询降频到 1s（后台不耗电）；渲染器自己也会停 rAF。
//      页面可见且 3s 没有新 play key 时降到 4Hz（空闲退避），动作变化当拍恢复 10Hz。
//
// 纯函数（offset / playKey / URL / 间隔 / 摆位 / 拖拽 / 菜单项 / 出门视图 / 叠层几何）挂在
// globalThis.SPG_RUNTIME_MOUNT，供 test/client/*.test.mjs 在 vm 里直接测；
// 它们不依赖 DOM/React（zzz 精灵是唯一涉及离屏 canvas 的懒创建项，没有 document 时返回 null）。
// =====================================================================

/** 宿主 epoch → 本地时钟的偏移：now() = Date.now() + offset。非法值一律 0（等于不桥接）。 */
function spgMountClockOffset(snapshot, localNow) {
  if (!snapshot || typeof snapshot !== 'object') return 0;
  const serverNow = snapshot.serverNow;
  const local = Number(localNow);
  // 只认真正的数字：Number(null) === 0，若放行会把 1970 当成宿主时间。
  if (typeof serverNow !== 'number' || !Number.isFinite(serverNow) || !Number.isFinite(local)) return 0;
  return serverNow - local;
}

// ── R5 气泡：快照 speech → shadow DOM 里一个 div（不进 canvas）──────────────
/** 气泡底边距宠物顶边的间距 / 贴视口边缘时的最小留白。 */
const SPG_SPEECH_GAP = 6;
const SPG_SPEECH_PAD = 8;

// ── R69 点击反馈：旧 dsh-pet 的点击音效 + squash，与 7 段回应 ─────────────
/** 旧 dsh-pet 的内置点击音（assets/sound/click-duck.wav），音量与节流都沿用旧值。 */
const SPG_CLICK_SOUND = '/sound/click-duck.wav';
const SPG_CLICK_SOUND_VOLUME = 0.5;
const SPG_CLICK_SOUND_THROTTLE_MS = 100;
/** 点击音独立开关：旧 dsh-pet 的 clickSoundEnabled 默认开；这里用 localStorage 记，不污染存档。 */
const SPG_CLICK_SOUND_KEY = 'sharkpig-games:click-sound';
/**
 * 点击回应候选（R69）：从固定 3 段扩到 7 段（图集里真实存在才用）。
 * 只选短段（≤48 帧≈2s），避免 2s 点击窗口把动作切掉；shake(59)/shy(58) 仍可留，但优先短段。
 */
const SPG_REACT_CLIPS = ['react', 'tilt', 'pat', 'hop', 'lookup', 'scratch', 'shy'];

/**
 * 快照里的有效气泡（纯函数）。
 * 只认三件事：speech 是对象、text 非空、serverNow < until（到 until 即视为过期）。
 * 返回 { text, at, until } 或 null；不信任客户端本地时钟做这个判定。
 */
function spgMountSpeech(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return null;
  const rec = snapshot.speech;
  if (!rec || typeof rec !== 'object' || Array.isArray(rec)) return null;
  const text = typeof rec.text === 'string' ? rec.text : '';
  const until = spgMountNum(rec.until, NaN);
  const serverNow = spgMountNum(snapshot.serverNow, NaN);
  if (!text || !Number.isFinite(until) || !Number.isFinite(serverNow)) return null;
  if (!(serverNow < until)) return null;
  const image = typeof rec.image === 'string' && /^\/sharkpig-games\/meme\/[^"'<>\\]+\.png$/.test(rec.image) ? rec.image : '';
  return image ? { text, at: spgMountNum(rec.at, 0), until, image } : { text, at: spgMountNum(rec.at, 0), until };
}

/**
 * 气泡位置（纯函数，T62）：底边在宠物顶边上方 6px，水平居中对齐宠物中心，夹在视口内。
 *
 * 宠物可见矩形与 84-runtime 的 CSS transform 同公式（transform-origin 在锚点）：
 *   left = pose.x*vw - scale*anchorX
 *   top  = pose.y*vh - scale*anchorY
 *   w    = scale*bounds.w
 * bubble 是气泡实测尺寸（未测到就传 0，下一拍再校正）；缺失/非法输入返回 null。
 */
function spgMountSpeechPlacement(bounds, pose, viewport, bubble) {
  const b = bounds && typeof bounds === 'object' ? bounds : null;
  const p = pose && typeof pose === 'object' ? pose : null;
  const vp = viewport && typeof viewport === 'object' ? viewport : null;
  if (!b || !p || !vp) return null;
  const vw = spgMountNum(vp.w, 0);
  const vh = spgMountNum(vp.h, 0);
  const w = spgMountNum(b.w, 0);
  const h = spgMountNum(b.h, 0);
  const anchorX = spgMountNum(b.anchorX, NaN);
  const anchorY = spgMountNum(b.anchorY, NaN);
  const scale = spgMountNum(p.scale, 0);
  const x = spgMountNum(p.x, NaN);
  const y = spgMountNum(p.y, NaN);
  if (!(vw > 0) || !(vh > 0) || !(w > 0) || !(h > 0) || !(scale > 0)) return null;
  if (!Number.isFinite(anchorX) || !Number.isFinite(anchorY) || !Number.isFinite(x) || !Number.isFinite(y)) return null;

  const petLeft = x * vw - scale * anchorX;
  const petTop = y * vh - scale * anchorY;
  const centerX = petLeft + (scale * w) / 2;
  const bw = Math.max(0, spgMountNum(bubble && bubble.w, 0));
  const bh = Math.max(0, spgMountNum(bubble && bubble.h, 0));

  let left = centerX - bw / 2;
  const maxLeft = Math.max(SPG_SPEECH_PAD, vw - bw - SPG_SPEECH_PAD);
  left = Math.min(Math.max(left, SPG_SPEECH_PAD), maxLeft);

  let top = petTop - SPG_SPEECH_GAP - bh;
  const maxTop = Math.max(SPG_SPEECH_PAD, vh - bh - SPG_SPEECH_PAD);
  top = Math.min(Math.max(top, SPG_SPEECH_PAD), maxTop);
  return { left, top };
}

/**
 * 播放键：action + '|' + at + '|' + mood。
 *
 * 为什么不能用 rev：宿主每 100ms tick 一次，rev 几乎每拍都变；而 W1 之后同一个
 * 动作的 intent.at 稳定等于 action.startedAt。按 rev 播会把同一段动画 10Hz 重头启动。
 * rev 只在调试/去重统计里有意义，不参与这里。
 *
 * intent 缺失或没有 action 时返回 ''（调用方不播）。
 */
function spgMountPlayKey(intent) {
  if (!intent || typeof intent !== 'object') return '';
  const action = typeof intent.action === 'string' ? intent.action : '';
  if (!action) return '';
  const at = typeof intent.at === 'number' && Number.isFinite(intent.at) ? intent.at : '';
  const mood = typeof intent.mood === 'string' ? intent.mood : '';
  return action + '|' + at + '|' + mood;
}

/** 拼图集 URL：base 去尾部斜杠、name 去头部斜杠，中间补一个 '/'。 */
function spgMountAtlasUrl(base, name) {
  const b = typeof base === 'string' ? base.replace(/\/+$/, '') : '';
  const n = typeof name === 'string' ? name.replace(/^\/+/, '') : '';
  if (!b) return n;
  if (!n) return b;
  return b + '/' + n;
}

/** page.image 可能是相对文件名，也可能是绝对路径/完整 URL：只给相对名补 atlas 前缀。 */
function spgMountImageUrl(base, image) {
  const src = typeof image === 'string' ? image : '';
  if (!src) return src;
  if (src.charAt(0) === '/' || /^[A-Za-z][A-Za-z0-9+.-]*:/.test(src)) return src;
  return spgMountAtlasUrl(base, src);
}

/**
 * R71 物理边界：用身体真实锚点算脚底可活动范围，而不是 0.02..0.98。
 * 输入非法时返回 null（调用方用保守 fallback）；纯函数，测试直接打表。
 */
function spgMountPetLimits(bounds, viewport, scaleArg) {
  const b = bounds && typeof bounds === 'object' ? bounds : null;
  const vp = viewport && typeof viewport === 'object' ? viewport : null;
  const scale = spgMountNum(scaleArg, 0);
  if (!b || !vp || !(scale > 0)) return null;
  const vw = spgMountNum(vp.w, 0);
  const vh = spgMountNum(vp.h, 0);
  const bw = spgMountNum(b.w, 0);
  const bh = spgMountNum(b.h, 0);
  const ax = spgMountNum(b.anchorX, NaN);
  const ay = spgMountNum(b.anchorY, NaN);
  if (!(vw > 0) || !(vh > 0) || !(bw > 0) || !(bh > 0)) return null;
  if (!Number.isFinite(ax) || !Number.isFinite(ay)) return null;
  const left = Math.max(0.01, (ax * scale) / vw);
  const right = Math.min(0.99, 1 - ((bw - ax) * scale) / vw);
  const top = Math.max(0.01, (ay * scale) / vh);
  const floor = Math.min(0.99, 1 - ((bh - ay) * scale) / vh - 0.012);
  if (!(right > left) || !(floor > top)) return null;
  return { left, right, top, floor };
}

/**
 * 轮询间隔（R4.4b）：
 *   关闭 → 1s；页面隐藏 → 1s（后台一律最慢）；空闲 → 250ms（4Hz）；活跃 → 100ms（10Hz）。
 * hidden 优先于 idle：后台不可能“空闲可见”，隐藏时统一 1s，别让退避把后台轮询加快。
 */
function spgMountInterval(enabled, hidden, idle) {
  if (!enabled) return 1000;
  if (hidden) return 1000;
  return idle ? 250 : 100;
}

/** 空闲判定阈值：连续 3s 没有新的 play key（action|at|mood 不变）才退避到 4Hz。 */
const SPG_IDLE_AFTER_MS = 3000;

/**
 * 空闲判定（纯函数，测试用假时钟直接算，不 sleep 真 3 秒）：
 *   enabled && 页面可见 && 距上次 play key 变化 >= 3s。
 * lastChangeAt 缺失/非正数（还没拿到任何快照基线）不算空闲，保持 10Hz。
 * 隐藏一律不算空闲——由 interval 的 hidden 分支兜底。
 */
function spgMountIdle(enabled, hidden, lastChangeAt, nowMs) {
  if (!enabled || hidden) return false;
  if (typeof lastChangeAt !== 'number' || !Number.isFinite(lastChangeAt) || lastChangeAt <= 0) return false;
  const now = Number(nowMs);
  if (!Number.isFinite(now)) return false;
  return now - lastChangeAt >= SPG_IDLE_AFTER_MS;
}

// ── build id（T7，SPEC-C8）────────────────────────────────────────────────
/** 同一次页面生命里只允许 reload 一次：sessionStorage 记下自己的 build id。 */
const SPG_BUILD_RELOAD_KEY = 'sharkpig-games.build-reload';

/**
 * 读取构建脚本在 bundle 顶部注入的 `var SPG_BUILD = '<id>'`。
 * parts 单测里没有这份注入（也没必要模拟整包），读不到就返回 ''：
 * 空串表示“本客户端没有自带 build”，build 检查自动跳过（旧产物/旧服务端都能跑）。
 */
function spgMountBuildId() {
  try {
    if (typeof SPG_BUILD === 'string') return SPG_BUILD;
  } catch { /* ignore */ }
  try {
    const injected = globalThis.SPG_BUILD;
    return typeof injected === 'string' ? injected : '';
  } catch {
    return '';
  }
}

/** 新服务端快照里的 display.scale；缺失/非法返回 null（= 旧服务端，不自动摆位）。 */
function spgMountDisplayScale(snap) {
  const display = snap && typeof snap === 'object' ? snap.display : null;
  const scale = display && typeof display === 'object' ? display.scale : null;
  return typeof scale === 'number' && Number.isFinite(scale) && scale > 0 ? scale : null;
}

/** 上次 build 不匹配时记下的客户端 id；sessionStorage 不可用/没记过返回 null。 */
function spgMountReadReloadMark() {
  try {
    if (typeof sessionStorage === 'undefined' || !sessionStorage) return null;
    return sessionStorage.getItem(SPG_BUILD_RELOAD_KEY);
  } catch {
    return null;
  }
}

/** 记下“这个客户端 id 已经尝试过 reload”。写不进去返回 false（不能再刷，防循环）。 */
function spgMountWriteReloadMark(id) {
  try {
    if (typeof sessionStorage === 'undefined' || !sessionStorage) return false;
    sessionStorage.setItem(SPG_BUILD_RELOAD_KEY, id);
    return true;
  } catch {
    return false;
  }
}

/** 尽力刷新页面；不可用时返回 false（调用方降级成 warn + 继续渲染）。 */
function spgMountReloadPage() {
  try {
    if (typeof location !== 'undefined' && location && typeof location.reload === 'function') {
      location.reload();
      return true;
    }
  } catch { /* ignore */ }
  return false;
}

// ── 摆位 / 拖拽 / 菜单（纯函数，测试直接调）──────────────────────────────
/** 旧桌宠的显示尺寸与位置（pet/鲨猪-config.jsonc：size=420，corner=top-right，marginX=24，marginY=100） */
// 旧桌宠的 420 是「视频宽度」：640×360 以 420 宽显示，角色实际约 143×184（不是 328 高）。
// 之前按 420/360 当高度缩放，放大了 1.78 倍，用户看到「巨大一只」。
const SPG_PET_SIZE = 420;
const SPG_SOURCE_WIDTH = 640;
const SPG_SOURCE_HEIGHT = 360;
const SPG_MARGIN_X = 24;
const SPG_MARGIN_Y = 100;
/** 浮点比较容差：宿主默认 pose 是 0.5 / 0.92 / 1，JSON 往返后仍精确，这里只防手写脏值。 */
const SPG_POSE_EPSILON = 0.001;

function spgMountNum(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function spgMountClamp01(value) {
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

/**
 * 宿主 pose 是否仍是 LifeState 默认值 {x:0.5, y:0.92, scale:1}。
 * flip 不参与判定：默认 false，但用户只翻个面不应阻止 P2a 的初始摆位。
 * 非默认（之前拖过/提交过）一律不覆盖。
 *
 * 仅保留为纯函数（测试/诊断用）：运行时已改由快照 `pose.settled` 决定是否摆位，
 * 不再根据“屏幕上的值像不像默认 pose”反推意图（ADR-002 §2.2）。
 */
function spgMountIsDefaultPose(pose) {
  if (!pose || typeof pose !== 'object') return false;
  return Math.abs(spgMountNum(pose.x, NaN) - 0.5) <= SPG_POSE_EPSILON
    && Math.abs(spgMountNum(pose.y, NaN) - 0.92) <= SPG_POSE_EPSILON
    && Math.abs(spgMountNum(pose.scale, NaN) - 1) <= SPG_POSE_EPSILON;
}

/**
 * 旧桌宠右上角摆位 → 归一化 pose。
 *   scale = 420 / 640 = 0.65625（旧桌宠 size=420 是视频宽度）；x 让源帧右缘离右边 24px、上缘离顶部 100px。
 * 锚点用 atlas 的源坐标 anchor（318.58/337）和源帧 640×360；不拿包围盒中心/底边当边缘。
 * 第三个参数 scale 可选：挂载层传快照的 display.scale，保证换了宠物宽度后 x/y 仍按同一比例对齐
 * （旧调用不传时退回 420/640，纯函数行为不变）。
 * viewport / bounds 缺失或非正数时返回 null（调用方下一拍重试，不写坏值）。
 */
function spgMountPlacement(bounds, viewport, displayScale) {
  const b = bounds && typeof bounds === 'object' ? bounds : null;
  const vp = viewport && typeof viewport === 'object' ? viewport : null;
  if (!b || !vp) return null;
  const vw = spgMountNum(vp.w, 0);
  const vh = spgMountNum(vp.h, 0);
  const w = spgMountNum(b.w, 0);
  const h = spgMountNum(b.h, 0);
  if (!(vw > 0) || !(vh > 0) || !(w > 0) || !(h > 0)) return null;
  const srcW = spgMountNum(b.sourceW, SPG_SOURCE_WIDTH);
  const srcH = spgMountNum(b.sourceH, SPG_SOURCE_HEIGHT);
  const srcAnchorX = spgMountNum(b.sourceAnchorX, b.anchorX);
  const srcAnchorY = spgMountNum(b.sourceAnchorY, b.anchorY);
  const fallbackScale = SPG_PET_SIZE / (srcW > 0 ? srcW : SPG_SOURCE_WIDTH);
  const scale = typeof displayScale === 'number' && Number.isFinite(displayScale) && displayScale > 0
    ? displayScale
    : fallbackScale;
  // 旧桌宠按源帧（640×360）摆放：视频右缘 vw-24、上缘 100；锚点在源帧里的位置决定角色落点。
  const x = (vw - SPG_MARGIN_X - (srcW - srcAnchorX) * scale) / vw;
  const y = (SPG_MARGIN_Y + srcAnchorY * scale) / vh;
  return {
    x: spgMountClamp01(x),
    y: spgMountClamp01(y),
    scale,
    flip: false,
  };
}

/**
 * 拖拽：basePose 是按下时的归一化 pose，dx/dy 是相对按下点的累计 client 位移。
 * 锚点的绝对位置 = (x*vw, y*vh)，加位移后再归一化并夹到 0..1。
 * viewport 缺失/非正数时返回 null（这一帧不跟手，不写坏值）。
 */
function spgMountPoseFromDelta(basePose, dx, dy, viewport) {
  const base = basePose && typeof basePose === 'object' ? basePose : {};
  const vp = viewport && typeof viewport === 'object' ? viewport : null;
  if (!vp) return null;
  const vw = spgMountNum(vp.w, 0);
  const vh = spgMountNum(vp.h, 0);
  if (!(vw > 0) || !(vh > 0)) return null;
  return {
    x: spgMountClamp01(spgMountNum(base.x, 0.5) + spgMountNum(dx, 0) / vw),
    y: spgMountClamp01(spgMountNum(base.y, 0.92) + spgMountNum(dy, 0) / vh),
    scale: spgMountNum(base.scale, 1),
    flip: base.flip === true || base.flip === -1,
  };
}

/**
 * 菜单 label（顺序固定；勿扰项跟随当前 dnd）。与 lib/index.js 的 handleLabel 对齐。
 *
 * away（S3）只保留「猪猪食堂 / 旅行」两项：小猪不在家时，其它入口（番茄钟、对话、
 * 设置、勿扰、碎碎念、动作）都是对着一只不存在的宠物说话；食堂/旅行则是把它叫回来
 * 或喂饱它的两条路。第二个参数默认 false，旧调用（含 84/runtime 单测）行为不变。
 */
function spgMountMenuItems(dnd, away = false) {
  // 出门期间木牌替宠物挨右键：只留能真正照顾到它（或把它带回来）的两项。
  if (away) return ['🐷 猪猪食堂', '🍀 旅行'];
  return [
    '🍅 番茄钟',
    '🐷 猪猪食堂',
    '🍀 旅行',
    '🥊 打鲨猪',
    '💬 对话',
    '⚙ 设置',
    dnd ? '🔕 勿扰：开' : '🔔 勿扰：关',
    '🌀 碎碎念',
    '🎬 动作',
  ];
}

/** 菜单项类型由文案推导，别再让第几项/勿扰位置靠硬编码下标。 */
function spgMountMenuItemKind(label) {
  const s = typeof label === 'string' ? label : '';
  if (s.includes('打鲨猪')) return 'fight';
  if (s.includes('勿扰')) return 'dnd';
  if (s.includes('碎碎念')) return 'whisper';
  if (s.includes('动作')) return 'actions';
  return '';
}

/**
 * 出门视图（纯函数，S3）：从快照的 travel 投影里读出「木牌要不要出现 / 要不要显示 💤」。
 *
 * 契约（服务端 core/travel-view.js 的 travelView）：
 *   snap.travel.trip = { status: 'idle'|'away'|'home', day, city, resting, restRemainMs }
 * 只认这一个形状：任何一层缺失/类型不对都退化成「在家、不睡」，绝不抛错——
 * 这是 10Hz 轮询路径上的函数，旧服务端（没有 travel 字段）也必须照常渲染宠物。
 *
 * day 只在 away 时有效：出门至少是第 1 天，脏值（0/负数/NaN）退回 1，
 * 避免木牌出现「第 0 天」；cityName 仅用于 title/data 属性，不占木牌版面。
 */
function spgAwayView(snap) {
  const empty = { away: false, sleeping: false, day: 0, cityName: '' };
  if (!snap || typeof snap !== 'object') return empty;
  const travel = snap.travel && typeof snap.travel === 'object' && !Array.isArray(snap.travel)
    ? snap.travel : null;
  const trip = travel && travel.trip && typeof travel.trip === 'object' && !Array.isArray(travel.trip)
    ? travel.trip : null;
  if (!trip) return empty;

  const away = trip.status === 'away';
  // status 不是 away 才轮到「归来休息」：不然出门期间还会飘一个 💤，和木牌打架。
  const sleeping = !away && trip.resting === true;
  let day = 0;
  if (away) {
    const raw = typeof trip.day === 'number' && Number.isFinite(trip.day) ? Math.floor(trip.day) : 0;
    day = raw > 0 ? raw : 1;
  }
  const cityName = away && trip.city && typeof trip.city === 'object'
    && typeof trip.city.name === 'string' ? trip.city.name : '';
  return { away, sleeping, day, cityName };
}

/** 菜单项（纯函数，S3 测试入口）：把当前 away 透传给 spgMountMenuItems。 */
function spgMenuItemsFor(dnd, away) {
  return spgMountMenuItems(dnd, away);
}

/**
 * 视口尺寸：优先 documentElement 的 client 尺寸（= 布局视口，和渲染器 stage 的
 * clientWidth/Height 同口径，不含滚动条），退回 window.inner 尺寸。
 * 混用两者会让有滚动条的页面在 pose 换算时偏 ~15px。
 */
function spgMountViewport() {
  let w = 0;
  let h = 0;
  try {
    if (typeof document !== 'undefined' && document && document.documentElement) {
      w = Number(document.documentElement.clientWidth) || 0;
      h = Number(document.documentElement.clientHeight) || 0;
    }
  } catch { /* ignore */ }
  try {
    if ((!w || !h) && typeof window !== 'undefined' && window) {
      w = w || Number(window.innerWidth) || 0;
      h = h || Number(window.innerHeight) || 0;
    }
  } catch { /* ignore */ }
  return { w, h };
}

/** 宿主 pose → 挂载层内部形状（boolean flip）；非法返回 null（沿用上一帧姿态）。 */
function spgMountNormalizePose(pose) {
  if (!pose || typeof pose !== 'object') return null;
  if (typeof pose.x !== 'number' || !Number.isFinite(pose.x)) return null;
  if (typeof pose.y !== 'number' || !Number.isFinite(pose.y)) return null;
  if (typeof pose.scale !== 'number' || !Number.isFinite(pose.scale) || pose.scale <= 0) return null;
  return {
    x: spgMountClamp01(pose.x),
    y: spgMountClamp01(pose.y),
    scale: pose.scale,
    flip: pose.flip === true || pose.flip === -1,
  };
}

/** 两个 pose 是否几乎相同（用于判断宿主是否已经回显我们提交的位置）。 */
function spgMountSamePose(a, b) {
  if (!a || !b) return false;
  return Math.abs(a.x - b.x) <= SPG_POSE_EPSILON
    && Math.abs(a.y - b.y) <= SPG_POSE_EPSILON
    && Math.abs(a.scale - b.scale) <= SPG_POSE_EPSILON
    && a.flip === b.flip;
}

/**
 * 页图加载：fetch → blob → createImageBitmap。
 * 与 84-runtime.js 的默认实现保持一致；这里显式传入，是为了先把相对文件名
 * 解析成 `<atlas.base>/<page.image>`（渲染器只拿到 page.image，不知道 base）。
 */
function spgMountLoadImage(url) {
  if (typeof fetch !== 'function') {
    return Promise.reject(new Error('fetch 不可用，无法加载 ' + url));
  }
  return fetch(url).then((response) => {
    if (!response || !response.ok) throw new Error('HTTP ' + (response && response.status) + '：' + url);
    return response.blob();
  }).then((blob) => {
    if (typeof createImageBitmap === 'function') return createImageBitmap(blob);
    return new Promise((resolve, reject) => {
      try {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error('图片解码失败：' + url));
        image.src = URL.createObjectURL(blob);
      } catch (err) {
        reject(err);
      }
    });
  });
}

// ── R4.1 食物叠层 ─────────────────────────────────────────────────────────
/**
 * 食物图 URL：与 routes 的 `/pic/<key>.png` 对齐；key 为空返回空串。
 * base 缺省取 bundle 注入的 API 常量（纯片段单测里没有它，可显式传）。
 */
function spgMountFoodUrl(key, base) {
  const k = typeof key === 'string' ? key : '';
  if (!k) return '';
  const root = typeof base === 'string' ? base : (typeof API === 'string' ? API : '');
  return root + '/pic/' + encodeURIComponent(k) + '.png';
}

/**
 * 食物叠层几何（纯函数，T42；R6-B 按动作区分落点）。
 * 契约：中心 x = bounds.anchorX；默认 y = bounds.anchorY - bounds.h * 0.55；
 * 但 `eat` 是「背对镜头低头吃」的片段，嘴在贴地的前下方，食物必须落到
 * anchorY - h * 0.10（脚边），否则会顶在背上/头上。
 * 长边 = bounds.w * 0.30，保持图片原始宽高比；alpha 固定 1。
 * 坐标是渲染器的源逻辑坐标（与 frame.off 同一坐标系），绘制前会经过 CSS transform。
 * bounds / 图片尺寸缺失时返回 null（调用方下一拍重试，不写坏值）。
 * key 只用于调用方/测试标识，不参与几何计算；action 缺省按默认落点。
 */
function spgMountFoodOverlay(bounds, img, key, action) {
  const b = bounds && typeof bounds === 'object' ? bounds : null;
  if (!b) return null;
  const w = spgMountNum(b.w, 0);
  const h = spgMountNum(b.h, 0);
  const anchorX = spgMountNum(b.anchorX, NaN);
  const anchorY = spgMountNum(b.anchorY, NaN);
  if (!(w > 0) || !(h > 0) || !Number.isFinite(anchorX) || !Number.isFinite(anchorY)) return null;

  // ImageBitmap 用 width/height；未解码的 <img> 可能只有 naturalWidth/naturalHeight。
  let iw = spgMountNum(img && img.width, 0);
  let ih = spgMountNum(img && img.height, 0);
  if (!(iw > 0) || !(ih > 0)) {
    iw = spgMountNum(img && img.naturalWidth, 0);
    ih = spgMountNum(img && img.naturalHeight, 0);
  }
  if (!(iw > 0) || !(ih > 0)) return null;

  const side = w * 0.30;
  let ow;
  let oh;
  if (iw >= ih) {
    ow = side;
    oh = side * (ih / iw);
  } else {
    oh = side;
    ow = side * (iw / ih);
  }
  // R6-B：eat 的嘴在脚边，其余动作仍按胸口/脸前的默认位。
  const centerY = action === 'eat' ? anchorY - h * 0.10 : anchorY - h * 0.55;
  return {
    image: img,
    x: anchorX - ow / 2,
    y: centerY - oh / 2,
    w: ow,
    h: oh,
    alpha: 1,
  };
}

// ── R4.2 多层合成：zzz 精灵 + 叠加列表 ───────────────────────────────────
/** zzz 精灵画布边长：只作叠加层的图片来源，绘制尺寸由 spgMountZzzOverlay 决定。 */
const SPG_ZZZ_SPRITE_SIZE = 96;
/** 懒创建缓存：同一份 bundle 只画一次（失败也记住，不在 10Hz 快照里反复尝试）。 */
let spgZzzSpriteCache = null;
let spgZzzSpriteTried = false;

/**
 * zzz 精灵：离屏 canvas 画 3 个错落的「Z」（白字 + 深色描边，字号约 32，左下大右上小）。
 * 懒创建一次，返回 { width: 96, height: 96 } 的 canvas。
 * 没有 document（纯片段/vm 测试）或 canvas 不可用时返回 null：调用方降级成只画食物。
 */
function spgMountZzzSprite() {
  if (spgZzzSpriteTried) return spgZzzSpriteCache;
  spgZzzSpriteTried = true;
  try {
    if (typeof document === 'undefined' || !document || typeof document.createElement !== 'function') return null;
    const canvas = document.createElement('canvas');
    if (!canvas) return null;
    canvas.width = SPG_ZZZ_SPRITE_SIZE;
    canvas.height = SPG_ZZZ_SPRITE_SIZE;
    const ctx = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
    if (!ctx) return null;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(36,28,22,0.94)';
    ctx.fillStyle = '#ffffff';
    // 从下往上错落：越靠上字号越小，读起来像一串飘上去的 zzz。
    const glyphs = [
      { x: 28, y: 70, size: 36 },
      { x: 50, y: 44, size: 28 },
      { x: 70, y: 22, size: 21 },
    ];
    for (const glyph of glyphs) {
      ctx.font = 'bold ' + glyph.size + 'px "Microsoft YaHei UI","PingFang SC",sans-serif';
      ctx.lineWidth = Math.max(3, Math.round(glyph.size * 0.16));
      ctx.strokeText('Z', glyph.x, glyph.y);
      ctx.fillText('Z', glyph.x, glyph.y);
    }
    spgZzzSpriteCache = canvas;
  } catch {
    spgZzzSpriteCache = null;
  }
  return spgZzzSpriteCache;
}

/**
 * zzz 叠层几何（纯函数，R4.2）。
 * 契约：x = anchorX + w*0.18，y = anchorY - h*0.92，边长 w = h = max(12, w*0.28)，alpha 固定 1。
 * 坐标是渲染器的源逻辑坐标（与 frame.off 同一坐标系），绘制前会经过 CSS transform。
 * bounds 缺失/非法返回 null（调用方下一拍重试，不写坏值）。
 */
function spgMountZzzOverlay(bounds) {
  const b = bounds && typeof bounds === 'object' ? bounds : null;
  if (!b) return null;
  const w = spgMountNum(b.w, 0);
  const h = spgMountNum(b.h, 0);
  const anchorX = spgMountNum(b.anchorX, NaN);
  const anchorY = spgMountNum(b.anchorY, NaN);
  if (!(w > 0) || !(h > 0) || !Number.isFinite(anchorX) || !Number.isFinite(anchorY)) return null;
  const side = Math.max(12, w * 0.28);
  return {
    x: anchorX + w * 0.18,
    y: anchorY - h * 0.92,
    w: side,
    h: side,
    alpha: 1,
  };
}

/**
 * 叠加列表（纯函数，R4.2）：按绘制顺序返回元素，元素结构与 84-runtime 的 setOverlay 一致
 * （{ image, x, y, w, h, alpha }，源逻辑坐标）。
 * 顺序固定「食物在前、zzz 在后」——zzz 压在最上层；对应图片缺失就跳过，两个都没有返回 []。
 */
function spgMountOverlayItems(bounds, foodImg, zzzImg, action) {
  const items = [];
  if (!bounds || typeof bounds !== 'object') return items;
  if (foodImg) {
    const food = spgMountFoodOverlay(bounds, foodImg, '', action);
    if (food) items.push(food);
  }
  if (zzzImg) {
    const zzz = spgMountZzzOverlay(bounds);
    if (zzz) items.push({ image: zzzImg, x: zzz.x, y: zzz.y, w: zzz.w, h: zzz.h, alpha: zzz.alpha });
  }
  return items;
}

/** 输入上报：type 字符串或完整 payload（pose 带 x/y/flip/build，不带 scale）。失败静默。 */
function spgMountPostInput(payload) {
  const body = typeof payload === 'string' ? { type: payload } : payload;
  if (!body || typeof body.type !== 'string') return;
  try {
    fetch(API + '/runtime/input', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }).catch(() => { /* 输入上报失败不影响画面 */ });
  } catch { /* fetch 同步抛错也不能影响渲染 */ }
}

/** 菜单点击：复用旧面板的 /menu/action；不调用 dsh-pet 的 /menu/*。失败静默。 */
function spgMountPostMenu(label) {
  if (typeof label !== 'string' || !label) return;
  try {
    fetch(API + '/menu/action', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ label }),
    }).catch(() => { /* 菜单动作失败不影响画面 */ });
  } catch { /* ignore */ }
}

/**
 * 点击回应选段（纯函数，R6-A）。
 *
 * available 是图集里真正存在的候选片段（通常 ['react','shy','tilt']），turn 是确定性
 * 轮转计数，last 是上一段。返回 { clip, turn }；available 少于 2 段时 clip=''，
 * 调用方保持原动作（旧图集/缺素材时不至于点一下没反应）。
 */
function spgMountPickReactClip(available, turn, last) {
  const clips = Array.isArray(available)
    ? available.filter((name) => typeof name === 'string' && name)
    : [];
  if (clips.length < 2) return { clip: clips.length === 1 ? clips[0] : '', turn };
  let nextTurn = Number.isFinite(Number(turn)) ? Math.floor(Number(turn)) : 0;
  let pick = clips[((nextTurn % clips.length) + clips.length) % clips.length];
  nextTurn += 1;
  if (pick === last) {
    pick = clips[((nextTurn % clips.length) + clips.length) % clips.length];
    nextTurn += 1;
  }
  return { clip: pick, turn: nextTurn };
}

try {
  globalThis.SPG_RUNTIME_MOUNT = {
    version: 'r71-1',
    clockOffset: spgMountClockOffset,
    playKey: spgMountPlayKey,
    atlasUrl: spgMountAtlasUrl,
    imageUrl: spgMountImageUrl,
    petLimits: spgMountPetLimits,
    interval: spgMountInterval,
    idle: spgMountIdle,
    idleAfterMs: SPG_IDLE_AFTER_MS,
    speech: spgMountSpeech,
    speechPlacement: spgMountSpeechPlacement,
    buildId: spgMountBuildId,
    displayScale: spgMountDisplayScale,
    isDefaultPose: spgMountIsDefaultPose,
    placement: spgMountPlacement,
    poseFromDelta: spgMountPoseFromDelta,
    menuItems: spgMountMenuItems,
    menuItemsFor: spgMenuItemsFor,
    menuItemKind: spgMountMenuItemKind,
    awayView: spgAwayView,
    viewport: spgMountViewport,
    normalizePose: spgMountNormalizePose,
    foodUrl: spgMountFoodUrl,
    foodOverlay: spgMountFoodOverlay,
    zzzOverlay: spgMountZzzOverlay,
    zzzSprite: spgMountZzzSprite,
    overlayItems: spgMountOverlayItems,
    reactClip: spgMountPickReactClip,
    reactClips: SPG_REACT_CLIPS,
  };
} catch { /* ignore */ }

/** 旧产物缺失 SPG_RUNTIME 时只 warn 一次（StrictMode 会重跑 effect）。 */
let spgRuntimeMissingWarned = false;

/**
 * 运行时挂载组件。
 *
 * 根 div：position:fixed; inset:0; pointer-events:none; aria-hidden=true。
 * 影子 DOM：attachShadow({mode:'open'})+ 一个 absolute inset:0 的 stage，
 * 渲染器把 canvas 追加到 stage；Canvas 自己 pointer-events:auto（由 84-runtime 负责），
 * 所以根 div 不拦截页面点击，但宠物身体可点。
 * 右键菜单也挂在 shadow root（stage 之后、z-index 极高、pointer-events:auto），
 * 因此不会被 canvas 的 pointer-events:auto 挡住。
 */
function RuntimeMount() {
  const rootRef = React.useRef(null);

  React.useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof document === 'undefined') return undefined;

    let stopped = false;       // effect 已卸载
    let timer = 0;             // 下一次轮询
    let generation = 0;        // teardown 后让在途 atlas 请求失效
    let renderer = null;       // SPG_RUNTIME 渲染器句柄
    let stage = null;          // 影子 DOM 里的舞台
    let atlas = null;          // 缓存图集（关闭后重开不用重新下载）
    let atlasVersion;          // 缓存对应的 snapshot.atlas.version
    let atlasLoading = false;
    let nextAtlasAt = 0;       // 图集失败后的 5s 退避
    let nextCreateAt = 0;      // createRenderer 失败后的 5s 退避
    let atlasWarned = false;
    let createWarned = false;
    let lastPlayKey = '';      // 上一次真正 play 的 action|at|mood（rev 不参与）
    let lastObservedKey = '';  // 上一次看到的 play key（即使渲染器没就绪也算；用于空闲退避）
    let lastPlayKeyAt = 0;     // 最近一次 play key 变化（或首个 enabled 快照）的时刻；空闲计时基线
    let latest = null;         // 最近一次 enabled 快照（atlas 异步就绪后补播）
    let wasEnabled = false;
    let atlasBase = '';
    let offset = 0;            // 宿主 epoch 与本地 Date.now() 的差

    // ── R6-A 点击回应轮换：动作语义仍是 react，L1 只决定演哪一段片段 ─────
    // 不写状态、不上报：宿主永远只收到 click → react；换段是表现层自己的事。
    let reactTurn = 0;
    let lastReactClip = '';
    let reactOrder = null;     // R69：7 段候选的随机顺序（一次挂载洗一次牌，避免固定循环）

    // ── R70 动作预览：右键选动作后本地 hold 4s，期间不让快照抢画面 ──────
    let previewUntil = 0;
    let previewTimer = 0;

    // ── 打鲨猪：本体进入游戏态（见 83-fight.js）────────────────────────
    let fightLayer = null;
    let fightActive = false;

    // ── R69 点击反馈：音效与 squash（旧 dsh-pet 的 click-duck + markSquash）──
    let clickAudio = null;
    let lastClickSoundAt = 0;
    let clickSoundOn = true;
    try {
      clickSoundOn = globalThis.localStorage
        ? globalThis.localStorage.getItem(SPG_CLICK_SOUND_KEY) !== '0'
        : true;
    } catch { /* 隐私模式/无 localStorage：默认开 */ }

    // ── R5 气泡：一个 shadow DOM div，position:fixed、pointer-events:none ──
    let speechEl = null;       // 气泡元素（懒创建；快照 null/teardown 时移除）
    let speechShown = null;    // 当前展示的 { text, at, until }
    let speechTimer = 0;       // 本地到期隐藏定时器（按 clockOffset 换算）

    // ── R4.1/R4.2 叠加层：图片缓存 / 在途加载 / 失败退避 / 已画列表签名 ────
    const foodImages = Object.create(null);   // key -> 已解码图片（不重复下载）
    const foodRetryAt = Object.create(null);  // key -> 失败后的最早重试时刻（5s 退避）
    let foodLoadingKey = '';                  // 正在加载的 key
    let overlayAppliedSig = '';               // 已画到渲染器上的列表签名（食物 key + 是否有 zzz）

    // ── 本地姿态 / 拖拽 / 菜单状态 ───────────────────────────────────────
    let currentPose = { x: 0.5, y: 0.92, scale: 1, flip: false };
    let placementDone = false;        // settled=false 的一次性摆位已经提交过了
    let optimistic = null;            // 已提交但宿主还没回显的 pose；期间不被旧快照顶回去
    let optimisticUntil = 0;
    let dragState = null;             // { dx, dy, base }
    let menu = null;                  // { el }
    let menuStyle = null;
    let menuDnd = false;
    let windowContextInstalled = false; // window capture 右键是否已装
    let buildReloadTried = false;     // 本 effect 内已尝试过 reload（防同一页面反复刷）
    // ── R71 物理抛掷：dragend 的末速度 → 重力/弹跳/侧向飞行 ─────────────
    let flight = null;                // { x,y,vx,vy,last,bounces,raf }
    let flightRaf = 0;
    let desktopWin = null;            // R71 桌面模式：原生 Electron / Document PiP / popup
    let desktopNative = false;
    let buildWarned = false;          // build 不匹配只 warn 一次

    // ── S3 出门木牌 / 归来休息 ───────────────────────────────────────────
    // /runtime 快照只有渲染事实，没有 travel；旅行状态在 /state 的 travel 投影里。
    // 这里单独低频拉 /state（6s 在家 / 3s 外出 / 20s 后台），只取 travel，不写任何接口。
    let travelView = null;            // 最近一份 /state.travel（trip 在其中；旧服务端可能没有）
    let travelTimer = 0;
    let travelTries = 0;
    let awayView = { away: false, sleeping: false, day: 0, cityName: '' }; // 纯函数结果缓存
    let awayStyle = null;             // shadow 内自建的木牌样式
    let signEl = null;                // 木牌根节点（DOM，不进 canvas）
    let signDayEl = null;             // 「第 N 天」那一行
    let sleepEl = null;               // 归来休息的小 💤
    let awayPosKey = '';              // 上次写进木牌的 left/top/scale（同值不重写，避免 10Hz 触发布局）
    let awayTextKey = '';             // 上次写进木牌的天数/城市
    let sleepPosKey = '';

    const warn = (message, err) => {
      try { console.warn('[sharkpig-games] ' + message, err || ''); } catch { /* ignore */ }
    };

    /**
     * 点击回应轮换（R6-A / R69）：intent.action 仍是 'react'，只把要播的片段换成
     * 候选池里的某一段；同一段不连续播两次。图集缺哪一个就跳过哪一个。
     * 返回值只用于 renderer.play，不进快照、不改任何状态。
     */
    function presentationIntent(intent) {
      if (!intent || intent.action !== 'react' || !renderer) return intent;
      if (typeof renderer.hasAction !== 'function') return intent;
      const available = SPG_REACT_CLIPS.filter((name) => renderer.hasAction(name));
      // 顺序洗一次牌：7 段循环一轮，不是固定的 react→shy→tilt。
      if (!reactOrder || reactOrder.some((name) => available.indexOf(name) < 0)) {
        reactOrder = available.slice();
        for (let i = reactOrder.length - 1; i > 0; i -= 1) {
          const j = Math.floor(Math.random() * (i + 1));
          const tmp = reactOrder[i];
          reactOrder[i] = reactOrder[j];
          reactOrder[j] = tmp;
        }
      }
      const picked = spgMountPickReactClip(reactOrder, reactTurn, lastReactClip);
      if (!picked.clip) return intent;
      reactTurn = picked.turn;
      lastReactClip = picked.clip;
      // 调试/验收用：stage 上留最近一次点击选段，不参与渲染、不影响 hitTest。
      try { if (stage) stage.setAttribute('data-spg-react', picked.clip); } catch { /* ignore */ }
      return Object.assign({}, intent, { action: picked.clip });
    }

    /** 点击音效：沿用旧 dsh-pet 的音量 0.5 与 100ms 连点节流；失败静默。 */
    function playClickSound() {
      let enabled = clickSoundOn;
      try {
        if (typeof window !== 'undefined' && typeof window.__spgClickSoundOn === 'boolean') {
          enabled = window.__spgClickSoundOn;
        }
      } catch { /* ignore */ }
      if (!enabled) return;
      const now = Date.now();
      if (now - lastClickSoundAt < SPG_CLICK_SOUND_THROTTLE_MS) return;
      lastClickSoundAt = now;
      try {
        if (typeof Audio !== 'function') return;
        clickAudio = clickAudio || new Audio(API + SPG_CLICK_SOUND);
        clickAudio.volume = SPG_CLICK_SOUND_VOLUME;
        clickAudio.currentTime = 0;
        const p = clickAudio.play();
        if (p && typeof p.catch === 'function') p.catch(() => { /* 自动播放被拒：静默 */ });
      } catch { /* 音频失败不影响点击 */ }
    }

    /** 点击的即时反馈：音效 + 画面 squash（两者都不进快照/不改状态）。 */
    function clickFeedback() {
      stopPreview();   // 点击优先于动作预览
      stopFlight(true); // 飞在空中被点中：停在当前落点并写回，不能下次快照又弹回原位
      try { if (renderer && typeof renderer.squash === 'function') renderer.squash(); } catch { /* ignore */ }
      playClickSound();
    }

    /**
     * R71 桌面模式：优先 Document Picture-in-Picture（Chrome 的置顶浮窗，自带独立文档），
     * 不支持就退普通 popup（不置顶，但至少离开 DSH 标签页）。
     * PiP 里跑 /desktop 的独立渲染器与帧循环，不搬 DSH 页面里的 canvas（后台 rAF 会冻）。
     */
    async function openDesktop() {
      // 原生透明置顶壳优先：DSH 宿主有 electron 就直接拉起来；没有才退 PiP。
      if (desktopNative) return true;
      try {
        const r = await fetch(API + '/desktop/launch', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
        const j = await r.json();
        if (j && j.ok) { desktopNative = true; return true; }
      } catch { /* fall through to PiP */ }
      if (desktopWin && !desktopWin.closed) {
        try { desktopWin.focus(); } catch { /* ignore */ }
        return true;
      }
      try {
        const dpip = typeof documentPictureInPicture !== 'undefined' ? documentPictureInPicture : null;
        if (dpip && typeof dpip.requestWindow === 'function') {
          const win = await dpip.requestWindow({ width: 380, height: 340 });
          desktopWin = win;
          // 不导航：直接给 about:blank 写一个最小页面，脚本沿用 opener 的源，避免 PiP 导航被浏览器拦。
          try {
            win.document.open();
            win.document.write('<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:transparent}</style></head><body><div id="stage" style="position:fixed;inset:0"></div><script src="' + API + '/runtime/renderer.js"><\/script><script src="' + API + '/desktop.js"><\/script></body></html>');
            win.document.close();
          } catch {
            try { win.location.replace(API + '/desktop'); } catch { /* ignore */ }
          }
          // 兜底：2s 后还没有 canvas（脚本被 CSP/扩展拦），直接导航到静态桌面页。
          try {
            window.setTimeout(() => {
              try {
                if (desktopWin === win && !win.closed && !win.document.querySelector('canvas')) {
                  win.location.replace(API + '/desktop');
                }
              } catch { /* ignore */ }
            }, 2000);
          } catch { /* ignore */ }
          try {
            win.addEventListener('pagehide', () => {
              desktopWin = null;
              try { fetch(API + '/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ desktop: false }) }).catch(() => {}); } catch { /* ignore */ }
            });
          } catch { /* ignore */ }
          return true;
        }
        const pop = window.open(API + '/desktop', 'spg-desktop', 'width=380,height=340');
        if (!pop) return false;
        desktopWin = pop;
        return true;
      } catch {
        return false;
      }
    }

    function closeDesktop() {
      // 页面刷新后 desktopNative 会重置成 false：无论本地记不记得，都先让宿主杀一次原生壳。
      try {
        fetch(API + '/desktop/close', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).catch(() => {});
      } catch { /* ignore */ }
      if (desktopNative) {
        desktopNative = false;
        return;
      }
      const win = desktopWin;
      desktopWin = null;
      try { if (win && !win.closed) win.close(); } catch { /* ignore */ }
    }
    try {
      window.__spgOpenDesktop = openDesktop;
      window.__spgCloseDesktop = closeDesktop;
    } catch { /* ignore */ }

    function stopPreview() {
      previewUntil = 0;
      try { if (stage) stage.removeAttribute('data-spg-preview'); } catch { /* ignore */ }
      if (previewTimer) {
        try { clearTimeout(previewTimer); } catch { /* ignore */ }
        previewTimer = 0;
      }
    }

    /**
     * R70：右键菜单选动作 → 本地预览。不写存档/不发 intent，仅表现层 hold 4s；
     * 期间快照不抢画面，4s 后自动回到宿主当前 intent。点击/拖拽/再选动作会打断。
     */
    function playActionPreview(name) {
      if (!renderer || typeof renderer.hasAction !== 'function' || !renderer.hasAction(name)) return false;
      stopPreview();
      previewUntil = Date.now() + 4000;
      try {
        renderer.play({ action: name, at: Date.now(), rate: 1 });
        if (stage) stage.setAttribute('data-spg-preview', name);
      } catch { /* ignore */ }
      previewTimer = setTimeout(() => {
        previewTimer = 0;
        previewUntil = 0;
        try {
          if (stage) stage.removeAttribute('data-spg-preview');
          if (latest && latest.intent) {
            lastPlayKey = spgMountPlayKey(latest.intent);
            renderer.play(presentationIntent(latest.intent));
          }
        } catch { /* 下一拍快照会兜底 */ }
      }, 4000);
      return true;
    }

    // 旧客户端产物（没有 84-runtime.js）不可能渲染：warn 一次后不再轮询。
    const RT = (() => { try { return globalThis.SPG_RUNTIME; } catch { return null; } })();
    if (!RT || typeof RT.createRenderer !== 'function') {
      if (!spgRuntimeMissingWarned) {
        spgRuntimeMissingWarned = true;
        warn('SPG_RUNTIME 不存在（旧客户端产物？），运行时挂载已跳过');
      }
      return undefined;
    }

    // StrictMode 会先 cleanup 再重跑 effect：复用已有 shadow/stage，避免二次 attachShadow 抛错。
    let shadow = null;
    try { shadow = root.shadowRoot; } catch { shadow = null; }
    if (!shadow) {
      try { shadow = root.attachShadow({ mode: 'open' }); } catch (err) {
        warn('attachShadow 失败，运行时挂载已跳过', err);
        return undefined;
      }
    }
    if (!shadow) return undefined;

    try { stage = shadow.querySelector('[data-spg-stage]'); } catch { stage = null; }
    if (!stage) {
      try {
        stage = document.createElement('div');
        stage.setAttribute('data-spg-stage', '');
        stage.style.position = 'absolute';
        stage.style.inset = '0';
        shadow.appendChild(stage);
      } catch (err) {
        warn('创建 stage 失败，运行时挂载已跳过', err);
        return undefined;
      }
    }

    // window capture 只装一次；handler 在 renderer 就绪前是空操作。
    installWindowContext();

    /** 页面是否隐藏：document.hidden 优先，旧浏览器退回 visibilityState。 */
    function pageHidden() {
      try {
        return !!(document && (document.hidden === true || document.visibilityState === 'hidden'));
      } catch { return false; }
    }

    /** 隐藏 dsh-pet：只加一条 style，不碰它的任何文件。 */
    function installHiddenStyle() {
      try {
        const head = document.head || document.documentElement;
        if (!head) return;
        if (document.getElementById && document.getElementById('spg-runtime-hidden')) return;
        const el = document.createElement('style');
        el.id = 'spg-runtime-hidden';
        el.textContent = '.dsh-pet-root{display:none!important}';
        head.appendChild(el);
      } catch { /* 隐藏失败也不影响画面 */ }
    }

    function removeHiddenStyle() {
      try {
        const el = document.getElementById ? document.getElementById('spg-runtime-hidden') : null;
        if (el && el.parentNode) el.parentNode.removeChild(el);
      } catch { /* ignore */ }
    }

    function clearStage() {
      try {
        while (stage.firstChild) stage.removeChild(stage.firstChild);
      } catch {
        try { stage.textContent = ''; } catch { /* ignore */ }
      }
    }

    // ── R5 气泡：显示 / 隐藏 / 定位（不进 stage、不碰 canvas/hitTest）──────
    function clearSpeechTimer() {
      if (!speechTimer) return;
      try { clearTimeout(speechTimer); } catch { /* ignore */ }
      speechTimer = 0;
    }

    /** 气泡 div：shadow root 直挂，fixed 定位；默认隐藏，样式全部内联（shadow 内天然隔离）。 */
    function ensureSpeechEl() {
      if (speechEl && speechEl.parentNode) return speechEl;
      try { speechEl = shadow.querySelector('[data-spg-speech]'); } catch { speechEl = null; }
      if (speechEl) return speechEl;
      try {
        const el = document.createElement('div');
        el.setAttribute('data-spg-speech', '');
        el.setAttribute('aria-hidden', 'true');
        const st = el.style;
        st.position = 'fixed';
        st.maxWidth = '220px';
        st.padding = '8px 10px';
        st.borderRadius = '12px';
        st.background = 'rgba(36,28,22,.94)';
        st.color = '#fff';
        st.font = '13px/1.5 "Microsoft YaHei UI","PingFang SC",sans-serif';
        st.whiteSpace = 'pre-wrap';
        st.overflowWrap = 'break-word';
        st.pointerEvents = 'none';
        // 比自建菜单（2147483000）低 10：菜单永远压在气泡上；仍远高于宿主浮层。
        st.zIndex = '2147482990';
        st.boxShadow = '0 6px 18px rgba(0,0,0,.35)';
        st.left = '0px';
        st.top = '0px';
        st.display = 'none';
        shadow.appendChild(el);
        speechEl = el;
      } catch {
        speechEl = null;
      }
      return speechEl;
    }

    /** 气泡实测尺寸：真实浏览器 offsetWidth 同步可得；桩/DOM 未排版时退回包围盒。 */
    function speechSize() {
      if (!speechEl) return { w: 0, h: 0 };
      let w = spgMountNum(speechEl.offsetWidth, 0);
      let h = spgMountNum(speechEl.offsetHeight, 0);
      if ((!w || !h) && typeof speechEl.getBoundingClientRect === 'function') {
        try {
          const rect = speechEl.getBoundingClientRect();
          w = w || spgMountNum(rect && rect.width, 0);
          h = h || spgMountNum(rect && rect.height, 0);
        } catch { /* 没排版就按 0 处理，下一拍再校正 */ }
      }
      return { w, h };
    }

    /** 只隐藏（本地定时器到点）：保留 DOM，等下一份快照决定是否移除。 */
    function hideSpeech() {
      clearSpeechTimer();
      speechShown = null;
      if (!speechEl) return;
      try { speechEl.style.display = 'none'; } catch { /* ignore */ }
    }

    /** 彻底移除：清定时器 + 清文本 + 从 shadow root 摘掉（快照 null / teardown）。 */
    function removeSpeech() {
      clearSpeechTimer();
      speechShown = null;
      const el = speechEl;
      speechEl = null;
      if (!el) return;
      try { el.style.display = 'none'; } catch { /* ignore */ }
      try { el.textContent = ''; } catch { /* ignore */ }
      try { if (el.parentNode) el.parentNode.removeChild(el); } catch { /* ignore */ }
    }

    function placeSpeech() {
      // 木牌/💤 不进渲染器的帧循环，借所有「pose 变了」的调用点（拖拽/抛掷/提交）一起跟手。
      placeSign();
      placeSleep();
      if (!speechEl || speechEl.style.display === 'none') return;
      let b = null;
      try { if (renderer && typeof renderer.bounds === 'function') b = renderer.bounds(); } catch { b = null; }
      const placed = spgMountSpeechPlacement(b, currentPose, spgMountViewport(), speechSize());
      if (!placed) return;
      try {
        speechEl.style.left = placed.left + 'px';
        speechEl.style.top = placed.top + 'px';
      } catch { /* 位置失败下一拍再试 */ }
    }

    /**
     * 每份快照同步气泡：有 speech 且 serverNow < until → 显示；否则移除。
     * 同一句（text+until 都没变）不重设文本、不重置本地定时器；定时器按
     * until - (Date.now()+offset) 换算成本地时间，到点先隐藏，下一份快照再收尾。
     */
    function syncSpeech(snap) {
      const rec = spgMountSpeech(snap);
      if (!rec) {
        if (speechShown || speechEl) removeSpeech();
        return;
      }
      const el = ensureSpeechEl();
      if (!el) return;
      if (!speechShown || speechShown.text !== rec.text || speechShown.until !== rec.until || speechShown.image !== rec.image) {
        try {
          if (!rec.image) {
            // 纯文本走 textContent：保留换行，也让桩 DOM 的 textContent 语义保持一致。
            el.textContent = rec.text;
          } else {
            el.textContent = '';
            const img = document.createElement('img');
            img.src = rec.image;
            img.alt = '';
            img.draggable = false;
            img.style.display = 'block';
            img.style.maxWidth = '160px';
            img.style.maxHeight = '130px';
            img.style.borderRadius = '8px';
            img.style.marginBottom = rec.text ? '5px' : '0';
            el.appendChild(img);
            if (rec.text) {
              const span = document.createElement('span');
              span.textContent = rec.text;
              el.appendChild(span);
            }
          }
          el.style.display = 'block';
        } catch {
          return;
        }
        speechShown = rec;
        clearSpeechTimer();
        const delay = rec.until - (Date.now() + offset);
        if (delay <= 0) {
          hideSpeech();
          return;
        }
        speechTimer = setTimeout(() => {
          speechTimer = 0;
          hideSpeech();
        }, delay);
      } else if (el.style.display === 'none') {
        el.style.display = 'block';
      }
      placeSpeech();
    }

    // ── S3 出门木牌 / 归来休息（DOM，不进 canvas）────────────────────────
    //
    // 为什么是 DOM 而不是画进 canvas：木牌要跟着 pose（拖拽/抛掷/缩放）走，却和帧图集
    // 重绘无关；画进 canvas 就得挤进 84-runtime 的绘制管线，还要为「没有宠物」再发明
    // 一套图集/帧。DOM 只吃 pose 的 x%/y%/scale，宠物回来时把 canvas 恢复即可，
    // 渲染器完全不销毁（回来不重载图集、不失帧）。
    //
    // 出门真相来自 /state 的 travel 投影：/runtime 快照只讲渲染事实，没有 travel 字段。
    // 所以这里低频拉一次 /state（只读，不 POST），把 travel 缓存下来供纯函数 spgAwayView 使用。

    /** 木牌样式：shadow 内自建（30-css 管不到 shadow root），只影响我们自己的节点。 */
    function ensureAwayStyle() {
      if (awayStyle && awayStyle.parentNode) return awayStyle;
      try { awayStyle = shadow.querySelector('[data-spg-away-style]'); } catch { awayStyle = null; }
      if (awayStyle) return awayStyle;
      try {
        awayStyle = document.createElement('style');
        awayStyle.setAttribute('data-spg-away-style', '');
        awayStyle.textContent = [
          // 木牌本体：深棕木纹 + 米色描边 + 两颗钉子；锚点与宠物一致（底边中点 = pose 点）。
          '[data-spg-sign]{position:absolute;z-index:2147482980;width:184px;height:120px;',
          'box-sizing:border-box;pointer-events:auto;cursor:context-menu;user-select:none;',
          'transform-origin:50% 100%;display:none;',
          'font-family:"Microsoft YaHei UI","PingFang SC",sans-serif;}',
          '[data-spg-sign] .spg-sign-board{position:absolute;inset:0;border-radius:10px;',
          'background:linear-gradient(180deg,rgba(255,235,205,.16),rgba(0,0,0,.26)),',
          'repeating-linear-gradient(90deg,#5b3a22 0 16px,#543420 16px 22px,#603e26 22px 38px);',
          'border:3px solid #d9c49a;',
          'box-shadow:0 12px 26px rgba(0,0,0,.42),inset 0 0 0 2px rgba(255,236,205,.16),inset 0 0 20px rgba(0,0,0,.42);',
          'transform-origin:50% 8%;animation:spg-sign-sway 5s ease-in-out infinite;}',
          // 头像徽章：生图是圆形米色底的贴纸，直接当圆形头像用（JPEG 没有透明通道，圆底反而正好）。
           '[data-spg-sign] .spg-sign-face{position:absolute;left:50%;top:-48px;width:88px;height:88px;',
          'margin-left:-44px;border-radius:50%;object-fit:cover;background:#f6ecd8;',
          'border:3px solid #f1e3c6;box-shadow:0 4px 10px rgba(0,0,0,.35),inset 0 0 0 1px rgba(90,60,30,.18);',
          'pointer-events:none;user-select:none;-webkit-user-drag:none;filter:drop-shadow(0 3px 6px rgba(0,0,0,.28));}',
          '[data-spg-sign] .spg-sign-nail{position:absolute;top:9px;width:9px;height:9px;border-radius:50%;',
          'background:radial-gradient(circle at 35% 30%,#f2e7cd,#9a8664 55%,#5a4a32);',
          'box-shadow:0 1px 2px rgba(0,0,0,.55);}',
          '[data-spg-sign] .spg-sign-nail-left{left:11px;}',
          '[data-spg-sign] .spg-sign-nail-right{right:11px;}',
          '[data-spg-sign] .spg-sign-text{position:absolute;inset:0;display:flex;flex-direction:column;',
          'align-items:center;justify-content:center;gap:4px;text-align:center;line-height:1.15;padding-top:26px;}',
          '[data-spg-sign] .spg-sign-title{font-size:26px;font-weight:800;letter-spacing:3px;',
          'color:#f7ecd7;text-shadow:0 2px 0 rgba(0,0,0,.5);}',
          '[data-spg-sign] .spg-sign-day{font-size:20px;font-weight:700;letter-spacing:1px;',
          'color:#f0d9ae;text-shadow:0 1px 0 rgba(0,0,0,.45);}',
          // 很轻的钟摆：绕上沿转 ±1.2°，5s 一个来回；系统要求减少动态时直接停。
          '@keyframes spg-sign-sway{0%,100%{transform:rotate(-1.2deg)}50%{transform:rotate(1.2deg)}}',
          // 归来休息的小 💤：同样吃 pose 锚点，但抬到宠物头顶上方（见 placeSleep）。
          '[data-spg-sleep]{position:absolute;z-index:2147482981;pointer-events:none;display:none;',
          'font:700 34px/1 "Microsoft YaHei UI","PingFang SC",sans-serif;color:#fff;',
          'text-shadow:0 2px 5px rgba(0,0,0,.45);transform-origin:50% 100%;}',
          '@media (prefers-reduced-motion:reduce){[data-spg-sign] .spg-sign-board{animation:none;}}',
        ].join('');
        shadow.appendChild(awayStyle);
      } catch {
        awayStyle = null;
      }
      return awayStyle;
    }

    /**
     * 只用于验收截图的开发钩子：URL 带 ?spgAway=1[&spgDay=N] 时伪造「出门第 N 天」。
     *
     * 真旅行要改用户存档（3080 是正在用的实例，只读），所以截图验收只能走这里。
     * 全文件只有这一处读 location.search；没有任何 UI 会生成这些参数，正常页面永远不生效。
     */
    function devAwayTrip() {
      let search = '';
      try {
        search = typeof location !== 'undefined' && location && typeof location.search === 'string'
          ? location.search : '';
      } catch {
        return null;
      }
      if (!search || search.indexOf('spgAway') < 0) return null;
      let away = false;
      let day = 1;
      for (const part of search.replace(/^\?/, '').split('&')) {
        const eq = part.indexOf('=');
        const key = eq < 0 ? part : part.slice(0, eq);
        let value = '';
        if (eq >= 0) {
          try { value = decodeURIComponent(part.slice(eq + 1)); } catch { value = ''; }
        }
        if (key === 'spgAway' && (value === '1' || value === 'true')) away = true;
        if (key === 'spgDay') {
          const n = parseInt(value, 10);
          if (Number.isFinite(n) && n > 0) day = n;
        }
      }
      if (!away) return null;
      return {
        status: 'away',
        day,
        resting: false,
        city: { id: 'dev', name: '验收城', country: '', continent: '', deep: false },
      };
    }

    /** 当前 travel 投影：验收钩子 > 本拍 /runtime 快照（将来可能带）> 最近一次 /state。 */
    function currentTravelView(snap) {
      const dev = devAwayTrip();
      if (dev) return { trip: dev };
      if (snap && snap.travel && typeof snap.travel === 'object') return snap.travel;
      if (latest && latest.travel && typeof latest.travel === 'object') return latest.travel;
      return travelView;
    }

    /** 木牌 DOM：懒创建一次；样式/层级见 ensureAwayStyle。 */
    function ensureSignEl() {
      if (signEl && signEl.parentNode) return signEl;
      try { signEl = shadow.querySelector('[data-spg-sign]'); } catch { signEl = null; }
      if (signEl) {
        // StrictMode 重跑 effect 时复用了 shadow/direct stage：把「第 N 天」的引用找回来。
        try { signDayEl = signEl.querySelector('.spg-sign-day'); } catch { signDayEl = null; }
        return signEl;
      }
      ensureAwayStyle();
      try {
        const el = document.createElement('div');
        el.setAttribute('data-spg-sign', '');
        const board = document.createElement('div');
        board.className = 'spg-sign-board';
        const left = document.createElement('span');
        left.className = 'spg-sign-nail spg-sign-nail-left';
        const right = document.createElement('span');
        right.className = 'spg-sign-nail spg-sign-nail-right';
        const face = document.createElement('img');
        face.className = 'spg-sign-face';
        face.alt = '';
        face.draggable = false;
        // 版本号必须跟着素材换：同名文件 + 长缓存会让浏览器一直用旧图（2026-12-13 踩过）。
        face.src = API + '/travel/art/desk-sign-head.jpg?v=4';
        const text = document.createElement('div');
        text.className = 'spg-sign-text';
        const title = document.createElement('span');
        title.className = 'spg-sign-title';
        title.textContent = '出门啦';
        const day = document.createElement('span');
        day.className = 'spg-sign-day';
        text.appendChild(title);
        text.appendChild(day);
        board.appendChild(left);
        board.appendChild(right);
        board.appendChild(face);
        board.appendChild(text);
        el.appendChild(board);
        // 右键落在木牌上时，文档级「点外部关闭」不能先把菜单关掉；pointerdown 先停冒泡，
        // 再让 contextmenu 决定开/关（toggle 语义与宠物身上的右键一致）。
        el.addEventListener('pointerdown', onSignPointerDown);
        el.addEventListener('contextmenu', onSignContextMenu);
        stage.appendChild(el);
        signEl = el;
        signDayEl = day;
      } catch {
        signEl = null;
        signDayEl = null;
      }
      return signEl;
    }

    /** 归来休息的 💤：便宜的小 DOM，不占 canvas 叠加层（那个 zzz 是另一套语义）。 */
    function ensureSleepEl() {
      if (sleepEl && sleepEl.parentNode) return sleepEl;
      try { sleepEl = shadow.querySelector('[data-spg-sleep]'); } catch { sleepEl = null; }
      if (sleepEl) return sleepEl;
      ensureAwayStyle();
      try {
        const el = document.createElement('div');
        el.setAttribute('data-spg-sleep', '');
        el.setAttribute('aria-hidden', 'true');
        el.textContent = '💤';
        stage.appendChild(el);
        sleepEl = el;
      } catch {
        sleepEl = null;
      }
      return sleepEl;
    }

    function onSignPointerDown(evt) {
      try { if (evt && typeof evt.stopPropagation === 'function') evt.stopPropagation(); } catch { /* ignore */ }
    }

    /** 木牌右键 = 出门期间的菜单入口（宠物 canvas 已隐藏，没有别的可点目标）。 */
    function onSignContextMenu(evt) {
      try { if (evt && typeof evt.preventDefault === 'function') evt.preventDefault(); } catch { /* ignore */ }
      try { if (evt && typeof evt.stopPropagation === 'function') evt.stopPropagation(); } catch { /* ignore */ }
      toggleMenu(spgMountNum(evt && evt.clientX, 0), spgMountNum(evt && evt.clientY, 0));
    }

    /** 木牌文字/属性只在「第几天/在哪」变化时写：10Hz 快照不能反复改 textContent。 */
    function applySignText(el, view) {
      const key = view.day + '|' + view.cityName;
      if (key === awayTextKey) return;
      awayTextKey = key;
      const tip = view.cityName
        ? '小猪在' + view.cityName + '，右键：猪猪食堂 / 旅行'
        : '小猪出门啦，右键：猪猪食堂 / 旅行';
      try {
        if (signDayEl) signDayEl.textContent = '第 ' + view.day + ' 天';
        el.setAttribute('title', tip);
        el.setAttribute('aria-label', tip);
        el.setAttribute('data-spg-day', String(view.day));
        el.setAttribute('data-spg-city', view.cityName);
      } catch { /* 文本写失败不影响下一拍 */ }
    }

    /** 木牌跟 pose：和宠物同一锚点（x%/y% + translate(-50%,-100%)），尺寸随 pose.scale（= display.scale）。 */
    function placeSign() {
      if (!signEl || signEl.style.display === 'none') return;
      const scale = spgMountNum(currentPose.scale, 1) > 0 ? currentPose.scale : 1;
      const x = spgMountNum(currentPose.x, 0.5);
      const y = spgMountNum(currentPose.y, 0.92);
      // 木牌比宠物大（184×120 + 头顶 44），宠物可以贴在屏幕边缘，木牌不能：
      // 放在最上面时整块会被顶出视口，玩家既看不到木牌也拖不回来。
      const vw = window.innerWidth || 0;
      const vh = window.innerHeight || 0;
      const bw = 184 * scale;
      const bh = 164 * scale;   // 120 板身 + 约 44 头像
      const px = x * vw;
      const py = y * vh;
      const minX = bw / 2 + 6;
      const maxX = Math.max(minX, vw - bw / 2 - 6);
      const minY = bh + 6;
      const maxY = Math.max(minY, vh - 6);
      const cx = Math.max(minX, Math.min(maxX, px));
      const cy = Math.max(minY, Math.min(maxY, py));
      const key = cx.toFixed(1) + '|' + cy.toFixed(1) + '|' + scale.toFixed(4);
      if (key === awayPosKey) return;
      awayPosKey = key;
      try {
        signEl.style.left = cx + 'px';
        signEl.style.top = cy + 'px';
        // transform-origin 在底边中点：先按中心缩放会飘起来，必须在底边缩放再平移。
        signEl.style.transform = 'translate(-50%,-100%) scale(' + scale + ')';
      } catch { /* 位置写失败下一拍再试 */ }
    }

    /**
     * 💤 跟 pose：锚点同木牌，但「宠物上方」才是对的落点——
     * 用 renderer.bounds().h * scale 把标记抬到宠物头顶，再按需求向上偏 8px。
     * bounds 还没就绪时退回纯 8px（不会把标记写到屏幕外）。
     */
    function placeSleep() {
      if (!sleepEl || sleepEl.style.display === 'none') return;
      const scale = spgMountNum(currentPose.scale, 1) > 0 ? currentPose.scale : 1;
      const x = spgMountNum(currentPose.x, 0.5);
      const y = spgMountNum(currentPose.y, 0.92);
      let petH = 0;
      try {
        const b = renderer && typeof renderer.bounds === 'function' ? renderer.bounds() : null;
        petH = spgMountNum(b && b.h, 0) * scale;
      } catch { petH = 0; }
      const key = x.toFixed(5) + '|' + y.toFixed(5) + '|' + scale.toFixed(4) + '|' + petH.toFixed(2);
      if (key === sleepPosKey) return;
      sleepPosKey = key;
      try {
        sleepEl.style.left = (x * 100) + '%';
        sleepEl.style.top = petH > 0
          ? 'calc(' + (y * 100) + '% - ' + petH.toFixed(2) + 'px)'
          : (y * 100) + '%';
        sleepEl.style.transform = 'translate(-50%,-100%) translateY(-8px) scale(' + scale + ')';
      } catch { /* ignore */ }
    }

    /**
     * 每份 /runtime 快照（以及 /state 回来时）同步木牌：
     *   away → 藏 canvas、显示木牌；
     *   其它 → 藏木牌、恢复 canvas（只切 display，渲染器/图集/姿态都不动，所以位置不跳）；
     *   resting 且非 away → 显示 💤。
     */
    function syncAway(snap) {
      if (!wasEnabled || fightActive) return;
      const view = spgAwayView({ travel: currentTravelView(snap) });
      const changed = view.away !== awayView.away || view.sleeping !== awayView.sleeping;
      awayView = view;

      const canvas = petCanvas();
      try {
        if (canvas && canvas.style) {
          if (view.away) {
            if (canvas.style.display !== 'none') canvas.style.display = 'none';
          } else if (canvas.style.display === 'none') {
            canvas.style.display = '';
          }
        }
      } catch { /* ignore */ }

      if (view.away) {
        const el = ensureSignEl();
        if (el) {
          applySignText(el, view);
          // CSS 默认 display:none（避免先闪一下空木牌），所以显示时显式写 block。
          if (el.style.display !== 'block') el.style.display = 'block';
          // placeSign 自己按 pose 去重：位置没变就不写 style（10Hz 快照不能反复触发布局）。
          placeSign();
        }
      } else if (signEl && signEl.style.display !== 'none') {
        try { signEl.style.display = 'none'; } catch { /* ignore */ }
      }

      if (view.sleeping) {
        const el = ensureSleepEl();
        if (el) {
          if (el.style.display !== 'block') el.style.display = 'block';
          placeSleep();
        }
      } else if (sleepEl && sleepEl.style.display !== 'none') {
        try { sleepEl.style.display = 'none'; } catch { /* ignore */ }
      }

      // 菜单项集合随 away 变化：已经开着的菜单不能留下上一套 label，直接关掉让用户重开。
      if (changed && menu) closeMenu();
    }

    /**
     * 拉一次 /state 只取 travel（+ 顺手刷新勿扰文案）。失败静默、按原节奏重试：
     * 旧服务端没有 travel 时 spgAwayView 会当成「在家」，宠物照常渲染。
     */
    function fetchTravel() {
      if (travelTimer) {
        try { clearTimeout(travelTimer); } catch { /* ignore */ }
        travelTimer = 0;
      }
      // 运行时关闭时没有宠物也没有木牌：不轮询（handle 第一次 enabled 会把它启起来）。
      if (stopped || !wasEnabled) return;
      const gen = generation;
      let request;
      try {
        // 必须带超时：fetch 挂起不返回时，下面的 timer 重排永远不会执行，木牌会永久冻结。
        // 超时是防"fetch 挂起把定时器链断掉"；但 vm/老浏览器可能没有 AbortSignal.timeout，
        // 缺了也不能让整个轮询抛错（否则勿扰状态永远读不到）。
        const opts = { cache: 'no-store' };
        try {
          if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') opts.signal = AbortSignal.timeout(6000);
        } catch { /* 没有就算了 */ }
        request = fetch(API + '/travel/tick', opts);
      } catch {
        scheduleTravel();
        return;
      }
      Promise.resolve(request).then((response) => {
        if (!response || !response.ok) throw new Error('HTTP ' + (response && response.status));
        return response.json();
      }).then((tick) => {
        if (stopped || gen !== generation) return;
        travelTries = 0;
        // /travel/tick 只给 trip：拼成和以前一样的形状，syncAway / spgAwayView 不用改。
        travelView = tick && tick.trip ? { trip: tick.trip } : null;
        menuDnd = !!(tick && tick.dnd);
        try {
          syncAway(latest);
          if (menu) applyMenuDndLabel();
        } catch { /* 下一拍 /runtime 还会再同步 */ }
        scheduleTravel();
      }).catch(() => {
        if (stopped || gen !== generation) return;
        // 读不到就按当前节奏重试，绝不影响宠物渲染；连续失败时只 warn 一次，
        // travelView 保持上一次已知值（否则会被误判成"在家"）。
        travelTries += 1;
        if (travelTries === 3) { try { console.warn('[sharkpig-games] 读不到旅行状态，继续重试'); } catch { /* ignore */ } }
        scheduleTravel();
      });
    }

    /** /state 的轮询节奏：在家 6s、外出 3s（早点看到归来）、后台 20s（省电）。 */
    function scheduleTravel(delay) {
      if (stopped || !wasEnabled) return;
      if (travelTimer) {
        try { clearTimeout(travelTimer); } catch { /* ignore */ }
        travelTimer = 0;
      }
      const wait = typeof delay === 'number'
        ? delay
        : (pageHidden() ? 20000 : (awayView.away || awayView.sleeping ? 3000 : 6000));
      travelTimer = setTimeout(fetchTravel, Math.max(500, wait));
    }

    // ── 右键菜单（shadow root 内自建，DOM 只用原生 API）──────────────────
    function ensureMenuStyle() {
      if (menuStyle && menuStyle.parentNode) return menuStyle;
      try { menuStyle = shadow.querySelector('[data-spg-menu-style]'); } catch { menuStyle = null; }
      if (menuStyle) return menuStyle;
      try {
        menuStyle = document.createElement('style');
        menuStyle.setAttribute('data-spg-menu-style', '');
        // shadow 内样式天然隔离；不用 :host，避免影响挂载根以外的东西。
        menuStyle.textContent = [
          '[data-spg-menu]{position:fixed;z-index:2147483000;pointer-events:auto;',
          'min-width:168px;padding:6px;border-radius:12px;',
          'background:rgba(43,32,24,.96);border:1px solid rgba(255,255,255,.18);',
          'box-shadow:0 10px 28px rgba(0,0,0,.38);color:#fff;',
          'font:13px/1.2 "Microsoft YaHei UI","PingFang SC",sans-serif;user-select:none;}',
          '[data-spg-menu] button{display:block;width:100%;margin:0;padding:8px 10px;',
          'border:0;border-radius:8px;background:transparent;color:inherit;',
          'font:inherit;text-align:left;cursor:pointer;white-space:nowrap;}',
          '[data-spg-menu] button:hover{background:rgba(255,255,255,.14);}',
          // R70 动作菜单：45 段素材，按原片段前缀分组；面板自身滚动，不撑出视口。
          '[data-spg-menu][data-spg-menu-actions]{min-width:220px;max-width:300px;max-height:72vh;overflow-y:auto;padding:6px 6px 8px;}',
          '[data-spg-menu] .spg-menu-title{position:sticky;top:0;z-index:1;padding:4px 8px 6px;',
          'font-weight:700;color:#ffd98a;background:rgba(43,32,24,.98);}',
          '[data-spg-menu] .spg-menu-group{margin:6px 0 2px;padding:2px 8px;font-size:11px;',
          'font-weight:700;letter-spacing:.5px;color:#b9a58b;}',
          '[data-spg-menu] .spg-menu-action{padding:5px 9px;font-size:12px;white-space:normal;}',
        ].join('');
        shadow.appendChild(menuStyle);
      } catch {
        menuStyle = null;
      }
      return menuStyle;
    }

    function nodeInside(node, ancestor) {
      while (node) {
        if (node === ancestor) return true;
        node = node.parentNode;
      }
      return false;
    }

    /** stage 里的 canvas（渲染器创建后才有；用于确认右键真的落在宠物画布上）。 */
    function petCanvas() {
      try {
        if (stage && typeof stage.querySelector === 'function') return stage.querySelector('canvas');
      } catch { /* ignore */ }
      return null;
    }

    /**
     * 右键是否真的落在猪身上。
     *
     * 两道门：
     *   1) composedPath 必须包含我们的 canvas —— 防止 DSH 面板/浮层压在猪身上时，
     *      坐标虽然落在猪的矩形里、但事件目标是宿主元素，却被我们抢走右键。
     *      拿不到 composedPath 时退回纯坐标判定（老浏览器/测试桩）。
     *   2) renderer.hitTest 命中当前帧 —— canvas 是并集包围盒，透明边不算猪身。
     */
    function eventInPet(evt) {
      if (!renderer || typeof renderer.hitTest !== 'function' || !evt) return false;
      const canvas = petCanvas();
      if (canvas) {
        let path = null;
        try { path = typeof evt.composedPath === 'function' ? evt.composedPath() : null; } catch { path = null; }
        if (path && path.length) {
          let onCanvas = false;
          for (let i = 0; i < path.length; i += 1) {
            if (path[i] === canvas) { onCanvas = true; break; }
          }
          if (!onCanvas) return false;
        }
      }
      try {
        return renderer.hitTest(evt.clientX, evt.clientY) === true;
      } catch {
        return false;
      }
    }

    function eventInsideMenu(evt) {
      if (!menu || !evt) return false;
      try {
        if (typeof evt.composedPath === 'function') {
          const path = evt.composedPath();
          for (let i = 0; i < path.length; i += 1) {
            if (path[i] === menu.el) return true;
          }
        }
      } catch { /* composedPath 不可用就退回 target */ }
      return nodeInside(evt.target, menu.el);
    }

    function applyMenuDndLabel() {
      if (!menu) return;
      const label = spgMountMenuItems(menuDnd).find((x) => x.indexOf('勿扰') >= 0) || '';
      let item = null;
      try { item = menu.el.querySelector('[data-spg-menu-item="dnd"]'); } catch { item = null; }
      if (!item || !label) return;
      item.textContent = label;
      item.setAttribute('data-spg-label', label);
    }

    /**
     * 打开菜单时先读当前 /state：既刷新勿扰文案，也顺手刷新 travel（复用同一次请求）。
     * 失败就沿用上一次（label 只影响文案，服务端按「勿扰」关键字切换）。
     */
    function refreshMenuDnd() {
      fetchTravel();
    }

    function positionMenu(el, clientX, clientY, estW, estH) {
      const vp = spgMountViewport();
      const pad = 8;
      // 粗估菜单尺寸，避免贴边时出屏；真实尺寸由浏览器排版决定（纯视觉，不参与状态）。
      const w = spgMountNum(estW, 190);
      const h = spgMountNum(estH, 140);
      let x = spgMountNum(clientX, pad);
      let y = spgMountNum(clientY, pad);
      if (vp.w > 0) x = Math.max(pad, Math.min(x, vp.w - w - pad));
      if (vp.h > 0) y = Math.max(pad, Math.min(y, vp.h - h - pad));
      el.style.left = x + 'px';
      el.style.top = y + 'px';
    }

    function stopMenuEvent(evt) {
      if (!evt) return;
      try { evt.stopPropagation(); } catch { /* ignore */ }
    }

    function findMenuItem(node) {
      if (!menu) return null;
      let cur = node;
      while (cur && cur !== menu.el) {
        if (cur.getAttribute && cur.getAttribute('data-spg-label')) return cur;
        cur = cur.parentNode;
      }
      return null;
    }

    function onMenuClick(evt) {
      const item = findMenuItem(evt && evt.target);
      if (!item) return;
      try { evt.preventDefault(); } catch { /* ignore */ }
      try { evt.stopPropagation(); } catch { /* ignore */ }
      const actionName = item.getAttribute('data-spg-action') || '';
      if (actionName) {
        // R70：动作菜单只做本地预览，不发宿主请求、不写存档。
        closeMenu();
        playActionPreview(actionName);
        return;
      }
      if (item.getAttribute('data-spg-menu-item') === 'actions') {
        const rect = menu && menu.el ? menu.el.getBoundingClientRect() : null;
        openActionMenu(rect ? rect.left : 0, rect ? rect.top : 0);
        return;
      }
      if (item.getAttribute('data-spg-menu-item') === 'whisper') {
        closeMenu();
        try {
          fetch(API + '/whisper', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: '{}',
          }).catch(() => { /* 弹不出气泡就算了 */ });
        } catch { /* ignore */ }
        return;
      }
      if (item.getAttribute('data-spg-menu-item') === 'fight') {
        // 不进 /menu/action、不打开面板：同一页、同一只猪直接进入游戏态。
        closeMenu();
        startFight();
        return;
      }
      const label = item.getAttribute('data-spg-label') || '';
      if (!label) { closeMenu(); return; }
      // 先关菜单再发请求：面板由现有客户端逻辑（/state.openPanel）打开，这里不复制。
      if (label.indexOf('勿扰') >= 0) menuDnd = !menuDnd;
      closeMenu();
      spgMountPostMenu(label);
    }

    function onMenuDocumentPointerDown(evt) {
      if (!eventInsideMenu(evt)) closeMenu();
    }

    function onMenuDocumentContextMenu(evt) {
      if (!eventInsideMenu(evt)) closeMenu();
    }

    /**
     * 菜单自己收到右键 = 「再次右键」。
     * 菜单就开在右键落点上，第二次右键的 target 往往是菜单按钮而不是 canvas；
     * 这一层必须主动关，否则“再次右键关闭”只在合成事件里成立。
     */
    function onMenuContextMenu(evt) {
      try { if (evt && typeof evt.preventDefault === 'function') evt.preventDefault(); } catch { /* ignore */ }
      try { if (evt && typeof evt.stopPropagation === 'function') evt.stopPropagation(); } catch { /* ignore */ }
      closeMenu();
    }

    function onMenuDocumentKeyDown(evt) {
      if (evt && (evt.key === 'Escape' || evt.key === 'Esc')) closeMenu();
    }

    function closeMenu() {
      if (!menu) return;
      const el = menu.el;
      menu = null;
      try {
        if (document && typeof document.removeEventListener === 'function') {
          document.removeEventListener('pointerdown', onMenuDocumentPointerDown);
          document.removeEventListener('contextmenu', onMenuDocumentContextMenu);
          document.removeEventListener('keydown', onMenuDocumentKeyDown);
        }
      } catch { /* ignore */ }
      try {
        if (el && el.parentNode) el.parentNode.removeChild(el);
      } catch { /* ignore */ }
    }

    function attachMenu(el, clientX, clientY, estW, estH) {
      menu = { el };
      positionMenu(el, clientX, clientY, estW, estH);
      try {
        el.addEventListener('pointerdown', stopMenuEvent);
        el.addEventListener('contextmenu', onMenuContextMenu);
        el.addEventListener('click', onMenuClick);
        document.addEventListener('pointerdown', onMenuDocumentPointerDown);
        document.addEventListener('contextmenu', onMenuDocumentContextMenu);
        document.addEventListener('keydown', onMenuDocumentKeyDown);
      } catch { /* 监听失败时菜单仍可见，至少能点 */ }
    }

    function openMenu(clientX, clientY) {
      if (fightActive) return;
      // 右键时先停在当前落点，避免菜单开着、宠物还在背后弹。
      stopFlight(true);
      ensureMenuStyle();
      let el = null;
      try {
        el = document.createElement('div');
        el.setAttribute('data-spg-menu', '');
        el.setAttribute('role', 'menu');
        // 出门期间只留食堂/旅行；类型由文案推导，菜单项顺序变化时不再错位。
        const items = spgMenuItemsFor(menuDnd, awayView.away);
        items.forEach((label, index) => {
          const kind = spgMountMenuItemKind(label);
          const item = document.createElement('button');
          item.setAttribute('type', 'button');
          item.setAttribute('data-spg-menu-item', kind || 'item-' + index);
          item.setAttribute('data-spg-label', label);
          item.setAttribute('role', 'menuitem');
          item.textContent = label;
          el.appendChild(item);
        });
        shadow.appendChild(el);
      } catch {
        return;
      }
      attachMenu(el, clientX, clientY, 190, 170);
      refreshMenuDnd();
    }

    /**
     * R70 动作菜单：列出图集里的全部素材动作（label 用原 webm 片段名），
     * 按片段前缀分组；点击只做本地预览，不发宿主请求。
     */
    function openActionMenu(clientX, clientY) {
      // fight-* 是战斗专用帧序列，不是用户可预览的普通动作。
      const names = atlas && atlas.actions && typeof atlas.actions === 'object'
        ? Object.keys(atlas.actions).filter((name) => !String(name).startsWith('fight-')) : [];
      if (!names.length) return;
      ensureMenuStyle();
      closeMenu();
      let el = null;
      try {
        el = document.createElement('div');
        el.setAttribute('data-spg-menu', '');
        el.setAttribute('data-spg-menu-actions', '');
        el.setAttribute('role', 'menu');
        const title = document.createElement('div');
        title.className = 'spg-menu-title';
        title.textContent = '动作 · ' + names.length + ' 段';
        el.appendChild(title);
        const groups = new Map();
        for (const name of names) {
          const entry = atlas.actions[name] || {};
          const label = typeof entry.label === 'string' && entry.label ? entry.label : name;
          const dash = label.indexOf('-');
          const key = dash > 0 ? label.slice(0, dash) : label;
          if (!groups.has(key)) groups.set(key, []);
          groups.get(key).push({ name, label, text: dash > 0 ? label.slice(dash + 1) : label });
        }
        const preferred = ['待机', '小动作', '工作状态', '点击回应', '状态', '玩耍', '移动', '进食', '吃什么', '碎碎念', '转向', '悬空', '番茄钟'];
        const rank = (k) => { const i = preferred.indexOf(k); return i < 0 ? preferred.length : i; };
        for (const key of [...groups.keys()].sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : 1))) {
          const head = document.createElement('div');
          head.className = 'spg-menu-group';
          head.textContent = key;
          el.appendChild(head);
          for (const it of groups.get(key)) {
            const btn = document.createElement('button');
            btn.setAttribute('type', 'button');
            btn.setAttribute('role', 'menuitem');
            btn.className = 'spg-menu-action';
            btn.setAttribute('data-spg-action', it.name);
            btn.setAttribute('data-spg-label', it.label);
            btn.textContent = it.text;
            el.appendChild(btn);
          }
        }
        shadow.appendChild(el);
      } catch {
        return;
      }
      attachMenu(el, clientX, clientY, 300, 540);
    }

    /** 再次右键关闭；已开着时不在新位置重开（PM 要求「再次右键」= 关闭）。 */
    function toggleMenu(clientX, clientY) {
      if (menu) { closeMenu(); return; }
      openMenu(clientX, clientY);
    }

    // ── window capture 右键（P4）：真实 contextmenu 的入口 ────────────────
    //
    // 背景（真 Chromium 实测）：canvas 自己的 bubble contextmenu 能拿到真实右键，
    // 但 openMenu 在 canvas 处理期间往 document 注册的「点外部关闭」监听，
    // 会在同一个事件冒泡到 document 时立刻把刚开的菜单关掉 —— 合成事件
    // （composed:false，跨不出 shadow root）不会走这条路径，所以老 repro 看起来是好的。
    // 修法：在 window capture 阶段先判定「右键确实在猪身上」，然后
    // preventDefault + stopImmediatePropagation，再打开菜单。事件不会再冒泡到
    // 刚注册的 document 关闭监听，也不会到 canvas 的 bubble 监听（同一次右键只开一次）。
    //
    // 为什么是 window capture 而不是 document：DSH 的全局菜单关闭逻辑挂在 document
    // bubble（`document.addEventListener('contextmenu', ...)`），window capture 比它早；
    // 即使宿主以后改成 document capture，window 也仍在它前面。实测没有更早的
    // window capture 拦截者，所以不需要再往 host 元素上补一层。
    function onWindowContextMenu(evt) {
      if (stopped || !eventInPet(evt)) return;
      try { evt.preventDefault(); } catch { /* ignore */ }
      try {
        evt.stopImmediatePropagation();
      } catch {
        try { evt.stopPropagation(); } catch { /* ignore */ }
      }
      toggleMenu(spgMountNum(evt.clientX, 0), spgMountNum(evt.clientY, 0));
    }

    function installWindowContext() {
      if (windowContextInstalled) return;
      try {
        if (typeof window !== 'undefined' && window && typeof window.addEventListener === 'function') {
          window.addEventListener('contextmenu', onWindowContextMenu, true);
          windowContextInstalled = true;
        }
      } catch { /* 监听装不上时 canvas bubble 仍可兜底 */ }
    }

    function removeWindowContext() {
      if (!windowContextInstalled) return;
      windowContextInstalled = false;
      try {
        if (typeof window !== 'undefined' && window && typeof window.removeEventListener === 'function') {
          window.removeEventListener('contextmenu', onWindowContextMenu, true);
        }
      } catch { /* ignore */ }
    }

    // ── 姿态：一次性摆位 / 拖拽 / 宿主回显 ───────────────────────────────
    /**
     * settled === false 时的唯一一次右上角摆位。
     * x/y 仍用 spgMountPlacement（旧桌宠 size=420 / margin 24,100 的对齐），
     * scale 必须用快照的 display.scale —— 尺寸只有服务端一个来源，客户端不重算。
     * bounds/视口没就绪时返回 false，调用方下一拍再试（不写脏值，也不提前置位）。
     */
    function applyPlacement(hostPose, displayScale) {
      if (!renderer || placementDone || dragState) return false;
      let b = null;
      try { if (typeof renderer.bounds === 'function') b = renderer.bounds(); } catch { b = null; }
      const placed = spgMountPlacement(b, spgMountViewport(), displayScale);
      if (!placed) return false;
      placementDone = true;
      const target = { x: placed.x, y: placed.y, scale: displayScale, flip: hostPose.flip };
      currentPose = target;
      // 宿主是唯一写者：本地只做乐观跟手，位置 POST 过去；等它回显后清掉。
      optimistic = target;
      optimisticUntil = Date.now() + 1500;
      try { renderer.setPose(target); } catch { /* 下一拍快照还会再同步 */ }
      spgMountPostInput({
        type: 'pose', x: target.x, y: target.y, flip: target.flip, build: spgMountBuildId(),
      });
      return true;
    }

    /**
     * 把一份快照的 pose 同步到渲染器（客户端只按快照渲染）。
     * - scale 一律取 snap.pose.scale，客户端不自己决定尺寸。
     * - 只有新服务端声明 settled === false 时才摆一次；旧快照（undefined）永远不摆。
     * - 拖拽中：本地跟手优先，忽略宿主旧快照（ADR-001 §4 输入模式）。
     * - 刚提交 pose 未回显：不要被 100ms 前的旧快照顶回去；1.5s 后放弃等待。
     */
    function syncPose(snap) {
      if (!renderer || dragState || flight) return;
      const hostPose = spgMountNormalizePose(snap && snap.pose);
      if (!hostPose) return;   // 快照坏了：保持上一帧，不写坏值

      const settled = snap && snap.pose ? snap.pose.settled : undefined;
      if (!placementDone && settled === false) {
        const displayScale = spgMountDisplayScale(snap);
        if (displayScale != null) {
          // 新服务端：只摆一次；bounds 未就绪就等下一拍，期间不渲染旧的 1× 位置。
          applyPlacement(hostPose, displayScale);
          return;
        }
        // 有 settled 但没有 display（半新半旧）：按旧快照处理，不摆位。
      }

      if (optimistic) {
        if (spgMountSamePose(hostPose, optimistic)) optimistic = null;
        else if (Date.now() >= optimisticUntil) optimistic = null;
      }
      if (optimistic) return;

      currentPose = {
        x: hostPose.x,
        y: hostPose.y,
        scale: hostPose.scale,
        flip: hostPose.flip,
      };
      try { renderer.setPose(currentPose); } catch { /* pose 坏了就沿用上一帧姿态 */ }
    }

    // ── R4.1/R4.2 叠加层：快照 overlay + effects → 一张列表 → renderer.setOverlay ──
    /** 快照里想要的食物 key（R4.1）；没有/不是 food 返回空串。 */
    function overlayFoodKey(snap) {
      const ov = snap && snap.overlay && typeof snap.overlay === 'object' ? snap.overlay : null;
      return ov && ov.kind === 'food' && typeof ov.key === 'string' && ov.key ? ov.key : '';
    }

    /** 快照里是否有睡意 zzz（R4.2）：effects 数组里存在 kind === 'zzz'。 */
    function overlayWantsZzz(snap) {
      const effects = snap && Array.isArray(snap.effects) ? snap.effects : [];
      for (const effect of effects) {
        if (effect && typeof effect === 'object' && effect.kind === 'zzz') return true;
      }
      return false;
    }

    /** 当前渲染器 bounds；没就绪返回 null（下一拍再试，不先清掉已有列表）。 */
    function overlayBounds() {
      let b = null;
      try { if (typeof renderer.bounds === 'function') b = renderer.bounds(); } catch { b = null; }
      return b && spgMountNum(b.w, 0) > 0 && spgMountNum(b.h, 0) > 0 ? b : null;
    }

    /**
     * 列表签名：只由「真的能画出来的部分」决定，同签名的 10Hz 快照不重复 setOverlay。
     * 两项都没有时返回空串（= 需要 setOverlay(null)），不能退化成 '|'。
     */
    function overlaySignature(foodKey, hasZzz) {
      const parts = [];
      if (foodKey) parts.push('food:' + foodKey);
      if (hasZzz) parts.push('zzz');
      return parts.join('|');
    }

    /** 清空渲染器叠加层（快照两项都没有 / teardown）。 */
    function clearOverlay() {
      overlayAppliedSig = '';
      if (renderer && typeof renderer.setOverlay === 'function') {
        try { renderer.setOverlay(null); } catch { /* 下一拍快照还会再清 */ }
      }
    }

    /** 加载食物的 /pic/<key>.png：按 key 缓存、失败 5s 退避；成功后按最新快照重画。 */
    function ensureFoodImage(key) {
      if (foodImages[key] || foodLoadingKey === key) return;
      const nowMs = Date.now();
      if ((foodRetryAt[key] || 0) > nowMs) return;   // 失败退避期内不重试
      const url = spgMountFoodUrl(key, API);
      if (!url) return;
      const gen = generation;
      foodLoadingKey = key;
      spgMountLoadImage(url).then((img) => {
        if (stopped || gen !== generation) return;
        if (foodLoadingKey === key) foodLoadingKey = '';
        if (!img) {
          foodRetryAt[key] = Date.now() + 5000;
          return;
        }
        foodImages[key] = img;
        // 加载期间快照可能已经切走/过期：只按「当前仍想要」的食物重画，避免过期竞态。
        if (latest && overlayFoodKey(latest) === key) syncOverlay(latest);
      }).catch(() => {
        if (stopped || gen !== generation) return;
        if (foodLoadingKey === key) foodLoadingKey = '';
        foodRetryAt[key] = Date.now() + 5000;   // 静默失败，5s 内不再重试同一张
      });
    }

    /**
     * 快照 overlay + effects → 渲染器叠加列表。
     * - 顺序固定：食物在前、zzz 在后（zzz 压在最上层）；快照没有的那项就移除。
     * - 图片按 key 缓存，加载失败静默并按 key 退避 5s（绝不每 100ms 重试）。
     * - 同一份列表只 setOverlay 一次（10Hz 快照不能反复重画）；列表清空时 setOverlay(null)。
     */
    function syncOverlay(snap) {
      // 旧 84-runtime 产物没有 setOverlay：直接跳过，不影响其余渲染。
      if (!renderer || typeof renderer.setOverlay !== 'function') return;
      const foodKey = overlayFoodKey(snap);
      if (foodKey) ensureFoodImage(foodKey);
      const zzzImg = overlayWantsZzz(snap) ? spgMountZzzSprite() : null;
      const foodImg = foodKey ? foodImages[foodKey] : null;
      // 食物图还没到时先画 zzz；食物到了签名变化，再补一张完整列表。
      const nextSig = overlaySignature(foodImg ? foodKey : '', !!zzzImg);
      if (nextSig === overlayAppliedSig) return;
      const b = overlayBounds();
      if (!b) return;   // bounds 还没就绪：下一拍再试
      if (!nextSig) {
        clearOverlay();
        return;
      }
      const items = spgMountOverlayItems(b, foodImg, zzzImg,
        snap && snap.intent && typeof snap.intent.action === 'string' ? snap.intent.action : '');
      try { renderer.setOverlay(items); } catch { return; }
      overlayAppliedSig = nextSig;
    }

    function handleInput(event) {
      if (stopped || fightActive || !event || typeof event !== 'object') return;
      try {
        if (event.type === 'click') { clickFeedback(); spgMountPostInput('click'); return; }
        if (event.type === 'contextmenu') { toggleMenu(event.x, event.y); return; }
        if (event.type === 'drag') { onDrag(event); return; }
        if (event.type === 'dragend') { onDragEnd(); return; }
      } catch { /* 输入处理异常不能冒到渲染 */ }
    }

    /** 渲染器只发增量 dx/dy：挂载层累积成绝对 client 位移，再换算成归一化 pose。 */
    function onDrag(event) {
      const vp = spgMountViewport();
      if (!(vp.w > 0) || !(vp.h > 0)) return;
      const nowAt = Date.now();
      if (!dragState) {
        // 拖拽开始：从当前本地姿态起算（可能是刚摆好还没回显的位置）。
        stopFlight();
        dragState = { dx: 0, dy: 0, base: { ...currentPose }, lastAt: nowAt, lastMoveAt: nowAt, vx: 0, vy: 0 };
      }
      const dx = spgMountNum(event.dx, 0);
      const dy = spgMountNum(event.dy, 0);
      dragState.dx += dx;
      dragState.dy += dy;
      // 事件可能合并/同毫秒到达：速度用最小 8ms 采样，避免除以 0 得到天文数字。
      const dt = Math.max(0.008, (nowAt - dragState.lastAt) / 1000);
      dragState.lastAt = nowAt;
      dragState.lastMoveAt = nowAt;
      const nvx = Math.max(-3.2, Math.min(3.2, (dx / vp.w) / dt));
      const nvy = Math.max(-3.2, Math.min(3.2, (dy / vp.h) / dt));
      dragState.vx = dragState.vx * 0.55 + nvx * 0.45;
      dragState.vy = dragState.vy * 0.55 + nvy * 0.45;
      const next = spgMountPoseFromDelta(dragState.base, dragState.dx, dragState.dy, vp);
      if (!next) return;
      const clamped = clampPoseToLimits(next);
      currentPose = clamped;
      try { renderer.setPose(clamped); } catch { /* ignore */ }
      placeSpeech();   // 拖动期间气泡跟着宠物走（不重新排定时器）
    }

    function physicsEnabled() {
      try {
        if (typeof window !== 'undefined' && typeof window.__spgPhysicsOn === 'boolean') return window.__spgPhysicsOn;
      } catch { /* ignore */ }
      return true;
    }

    /**
     * 宠物身体的真实可活动边界（不是锚点 0..1）。
     * pose 是脚底锚点：脚可以接近底边，但头顶/左右身体不能被裁掉；边界用
     * renderer.bounds() 的 anchorX/anchorY 与 display.scale 算，避免“飞到屏幕外”。
     */
    function petLimits() {
      const vp = spgMountViewport();
      let b = null;
      try { b = renderer && typeof renderer.bounds === 'function' ? renderer.bounds() : null; } catch { b = null; }
      return spgMountPetLimits(b, vp, currentPose.scale || 1)
        || { left: 0.04, right: 0.96, top: 0.18, floor: 0.96 };
    }

    function clampPoseToLimits(pose) {
      const lim = petLimits();
      if (!lim) return pose;
      return {
        ...pose,
        x: Math.max(lim.left, Math.min(lim.right, pose.x)),
        y: Math.max(lim.top, Math.min(lim.floor, pose.y)),
      };
    }

    function commitPose(finalPose) {
      optimistic = finalPose;
      optimisticUntil = Date.now() + 1800;
      try { if (renderer) renderer.setPose(finalPose); } catch { /* ignore */ }
      placeSpeech();
      spgMountPostInput({
        type: 'pose',
        x: finalPose.x,
        y: finalPose.y,
        flip: finalPose.flip === true,
        build: spgMountBuildId(),
      });
    }

    /** 停止飞行；可选把最后位置写回宿主。 */
    function stopFlight(commit) {
      if (flightRaf) {
        try { cancelAnimationFrame(flightRaf); } catch { /* ignore */ }
        flightRaf = 0;
      }
      const was = flight;
      flight = null;
      try { if (stage) stage.removeAttribute('data-spg-fly'); } catch { /* ignore */ }
      if (commit && was) commitPose({ ...currentPose });
      return was;
    }

    /**
     * R71 物理：dragend 带速度就起飞。模型是纯表现层的短抛物线：
     * 重力 + 空气阻力 + 身体边界反弹，落稳后只写一次 pose。
     * 边界用脚底锚点的真实身体范围，避免飞到屏幕外只剩半只猪。
     */
    function startFlight(vx, vy) {
      if (!renderer) return false;
      const lim = petLimits();
      if (!lim) return false;
      const speed = Math.hypot(vx, vy);
      // 太轻的拖拽只算放位置；真正甩出去才起飞。
      if (!(speed >= 0.42)) return false;
      const cap = 2.6;
      let svx = Math.max(-cap, Math.min(cap, vx));
      let svy = Math.max(-cap, Math.min(cap, vy));
      const x = Math.max(lim.left, Math.min(lim.right, currentPose.x));
      const y = Math.max(lim.top, Math.min(lim.floor, currentPose.y));
      // 站在地面往下/平甩时，先给一个向上的起跳冲量；否则会在第一帧撞地，
      // 看起来像“拖了一下就卡住”，而不是抛出去。
      if (y >= lim.floor - 0.012 && svy > -0.2) {
        svy = -Math.max(1.0, Math.min(1.35, Math.abs(svx) * 0.3));
      }
      flight = {
        vx: svx, vy: svy, left: lim.left, right: lim.right, top: lim.top, floor: lim.floor,
        wallHits: 0, groundHits: 0, restFrames: 0,
        last: performance.now(), start: performance.now(),
      };
      currentPose = { ...currentPose, x, y };
      try {
        if (stage) stage.setAttribute('data-spg-fly', '1');
        renderer.setPose(currentPose);
        // 睡着被甩出去：顺手唤醒（宿主 react），否则整段飞行还是躺着的睡姿，看起来像尸体在飞。
        const action = latest && latest.intent && latest.intent.action;
        if (action === 'sleep') void spgMountPostInput('click');
      } catch { /* ignore */ }

      // 参数对齐 dsh-pet：重力 1400px/s²（按视口高度归一化）、恢复 0.78、
      // 接触面切向摩擦 2.5/s。宠物像弹球一样在四壁之间弹，而不是落地就停。
      const G = 1.3;
      const REST = 0.78;
      const GROUND_FRICTION = 2.5;
      const AIR_DRAG = 0.05;
      const step = (t) => {
        if (!flight || !renderer) return;
        const nowT = typeof t === 'number' ? t : performance.now();
        const dt = Math.min(0.032, Math.max(0.008, (nowT - flight.last) / 1000));
        flight.last = nowT;
        flight.vy += G * dt;
        flight.vx *= Math.max(0, 1 - AIR_DRAG * dt);
        let nx = currentPose.x + flight.vx * dt;
        let ny = currentPose.y + flight.vy * dt;

        if (nx < flight.left) {
          nx = flight.left;
          flight.vx = Math.abs(flight.vx) * REST;
          flight.wallHits += 1;
        } else if (nx > flight.right) {
          nx = flight.right;
          flight.vx = -Math.abs(flight.vx) * REST;
          flight.wallHits += 1;
        }
        if (ny < flight.top) {
          ny = flight.top;
          flight.vy = Math.abs(flight.vy) * REST;
          flight.wallHits += 1;
        }
        if (ny >= flight.floor) {
          ny = flight.floor;
          const impact = Math.abs(flight.vy);
          const tangent = Math.abs(flight.vx);
          if ((impact < 0.07 && tangent < 0.06) || flight.restFrames >= 3) {
            currentPose = { ...currentPose, x: nx, y: flight.floor, flip: flight.vx < 0 ? true : currentPose.flip };
            try { if (renderer && typeof renderer.squash === 'function') renderer.squash(); } catch { /* ignore */ }
            stopFlight(true);
            return;
          }
          flight.vy = -impact * REST;
          flight.vx *= Math.max(0, 1 - GROUND_FRICTION * dt);
          flight.groundHits += 1;
          flight.restFrames += 1;
          try { if (renderer && typeof renderer.squash === 'function') renderer.squash(); } catch { /* ignore */ }
        } else {
          flight.restFrames = 0;
        }

        const flip = Math.abs(flight.vx) > 0.08
          ? (flight.vx > 0 ? false : true)
          : currentPose.flip;
        currentPose = { ...currentPose, x: nx, y: ny, flip };
        try { renderer.setPose(currentPose); } catch { /* ignore */ }
        placeSpeech();

        const age = (nowT - flight.start) / 1000;
        if (age > 8) {
          // 最多 8 秒；不瞬移，停在当前（通常已接近地面）并写回。
          currentPose = { ...currentPose, x: nx, y: Math.max(flight.top, Math.min(flight.floor, ny)), flip };
          stopFlight(true);
          return;
        }
        flightRaf = requestAnimationFrame(step);
      };
      flightRaf = requestAnimationFrame(step);
      return true;
    }

    /**
     * dragend：唯一允许的“客户端主动写位置”。
     * 提交 {type:'pose', x, y, flip, build}，**不带 scale**：尺寸是服务端配置（ADR-002 §2.1）。
     * 等回显期间不被旧快照顶回。
     */
    function onDragEnd() {
      if (!dragState) return;
      const finalPose = { ...currentPose };
      // 松手前已经停住超过 140ms：这次是“放位置”，不是“甩出去”。
      const stale = Date.now() - (dragState.lastMoveAt || dragState.lastAt || 0) > 140;
      const vx = stale ? 0 : dragState.vx;
      const vy = stale ? 0 : dragState.vy;
      dragState = null;
      // R71：带速度就抛出去；轻放/关闭物理仍走原来的“落点即写”。
      if (physicsEnabled() && startFlight(vx, vy)) return;
      commitPose(clampPoseToLimits(finalPose));
    }

    /** 关闭/卸载共用：销毁渲染器、关菜单、清画面状态、恢复 dsh-pet。 */
    function teardown() {
      generation += 1;
      try { stopFight(false); } catch { /* ignore */ }
      closeMenu();
      stopFlight(false);
      dragState = null;
      optimistic = null;
      optimisticUntil = 0;
      placementDone = false;
      currentPose = { x: 0.5, y: 0.92, scale: 1, flip: false };
      atlasLoading = false;
      latest = null;
      lastPlayKey = '';
      lastObservedKey = '';
      lastPlayKeyAt = 0;
      wasEnabled = false;
      foodLoadingKey = '';
      // 先显式清叠加层（destroy 也会清空，这里保证 teardown 的语义可单独验证）。
      clearOverlay();
      removeSpeech();
      // S3：停掉 /state 轮询并摘掉木牌/💤 的引用（DOM 随 clearStage 一起清）。
      if (travelTimer) { try { clearTimeout(travelTimer); } catch { /* ignore */ } travelTimer = 0; }
      travelView = null;
      awayView = { away: false, sleeping: false, day: 0, cityName: '' };
      try { if (signEl && signEl.parentNode) signEl.parentNode.removeChild(signEl); } catch { /* ignore */ }
      try { if (sleepEl && sleepEl.parentNode) sleepEl.parentNode.removeChild(sleepEl); } catch { /* ignore */ }
      signEl = null;
      signDayEl = null;
      sleepEl = null;
      awayPosKey = '';
      awayTextKey = '';
      sleepPosKey = '';
      if (renderer) {
        try { renderer.destroy(); } catch { /* destroy 自己幂等 */ }
        renderer = null;
      }
      clearStage();
      removeHiddenStyle();
    }

    /** atlas 就绪（或缓存命中）后建渲染器；失败退避 5s，只 warn 一次。 */
    function createFromAtlas() {
      if (stopped || !wasEnabled || renderer) return;
      const snap = latest;
      if (!snap) return;
      let made = null;
      try {
        made = RT.createRenderer({
          container: stage,
          atlas,
          loadImage: (url) => spgMountLoadImage(spgMountImageUrl(atlasBase, url)),
          now: () => Date.now() + offset,
          maxPages: 3,
          smoothing: true,
          onInput: (event) => handleInput(event),
        });
        made.mount();
        renderer = made;
        installHiddenStyle();
        syncPose(snap);
        const playKey = spgMountPlayKey(snap.intent);
        if (playKey && playKey !== lastPlayKey) {
          if (previewUntil > Date.now()) {
            // 动作预览期间：吞掉快照的 play，但记住 key；4s 后由预览定时器回播最新 intent。
            lastPlayKey = playKey;
            lastObservedKey = playKey;
            lastPlayKeyAt = Date.now();
          } else {
            renderer.play(presentationIntent(snap.intent));
            lastPlayKey = playKey;
            // 渲染器晚就绪时补播也算“新动作”：空闲计时从这一刻重新开始，轮询回 10Hz。
            lastObservedKey = playKey;
            lastPlayKeyAt = Date.now();
          }
        }
        syncOverlay(snap);
        // 图集异步就绪时也立刻补一次木牌状态：否则出门状态下新 canvas 会先露脸最多一拍。
        syncAway(snap);
      } catch (err) {
        if (made) { try { made.destroy(); } catch { /* ignore */ } }
        renderer = null;
        nextCreateAt = Date.now() + 5000;
        if (!createWarned) {
          createWarned = true;
          warn('createRenderer 失败，5s 后重试', err);
        }
      }
    }

    /** 确保图集/渲染器已就绪（异步；不阻塞轮询）。 */
    function ensureRenderer(snap) {
      if (stopped || renderer || atlasLoading) return;
      const nowMs = Date.now();
      if (nowMs < nextCreateAt) return;

      const info = snap && snap.atlas && typeof snap.atlas === 'object' ? snap.atlas : null;
      if (!info || typeof info.base !== 'string' || !info.base) return;

      if (atlas && atlasVersion === info.version) {
        createFromAtlas();
        return;
      }
      if (nowMs < nextAtlasAt) return;

      const gen = generation;
      const url = spgMountAtlasUrl(info.base, 'atlas.json');
      let request;
      atlasLoading = true;
      try {
        request = fetch(url, { cache: 'no-store' });
      } catch (err) {
        atlasLoading = false;
        nextAtlasAt = Date.now() + 5000;
        if (!atlasWarned) { atlasWarned = true; warn('图集加载失败，5s 后重试：' + url, err); }
        return;
      }

      Promise.resolve(request).then((response) => {
        if (!response || !response.ok) throw new Error('HTTP ' + (response && response.status) + '：' + url);
        return response.json();
      }).then((data) => {
        if (stopped || gen !== generation) return;
        atlasLoading = false;
        if (!data || typeof data !== 'object' || Array.isArray(data)) {
          nextAtlasAt = Date.now() + 5000;
          if (!atlasWarned) { atlasWarned = true; warn('atlas.json 不是对象，5s 后重试：' + url); }
          return;
        }
        atlas = data;
        atlasVersion = info.version;
        createFromAtlas();
      }).catch((err) => {
        if (stopped || gen !== generation) return;
        atlasLoading = false;
        nextAtlasAt = Date.now() + 5000;
        if (!atlasWarned) { atlasWarned = true; warn('图集加载失败，5s 后重试：' + url, err); }
      });
    }

    /**
     * build 自证（SPEC-C8）：只负责“换一次新 bundle”，不隐藏宠物。
     * 返回 true = 本拍正在刷新，先不处理快照；false = 继续正常渲染。
     *
     * 2026-12-05 契约修订：服务端接受姿态写入但**忽略 scale**（尺寸只有 display.scale 一个来源），
     * 所以旧 bundle 也画不错；“不显示”比“显示”更糟。已 reload 过仍不匹配 →
     * warn 一次后照常渲染/轮询，不再卸载 canvas。
     */
    function skipForBuild(snap) {
      const serverId = snap && snap.build && typeof snap.build.id === 'string' ? snap.build.id : '';
      const clientId = spgMountBuildId();
      if (!serverId || !clientId || serverId === clientId) return false;

      if (spgMountReadReloadMark() === clientId) {
        if (!buildWarned) {
          buildWarned = true;
          warn('客户端 build 与服务端不一致（' + clientId + ' ≠ ' + serverId + '），已 reload 过，继续渲染');
        }
        return false;
      }
      if (buildReloadTried) {
        if (!buildWarned) {
          buildWarned = true;
          warn('客户端 build 与服务端不一致（' + clientId + ' ≠ ' + serverId + '），reload 未生效，继续渲染');
        }
        return false;
      }

      buildReloadTried = true;
      if (!spgMountWriteReloadMark(clientId)) {
        if (!buildWarned) {
          buildWarned = true;
          warn('客户端 build 不一致，但 sessionStorage 不可用；为避免循环刷新，继续渲染旧 bundle');
        }
        return false;
      }
      spgMountReloadPage();
      return true;
    }

    /* ── 打鲨猪：同一只猪进入游戏态 ────────────────────────────────── */
    function setFightPetVisual(style) {
      const canvas = petCanvas();
      if (!canvas || !canvas.style || !style) return;
      try {
        if (style.opacity !== undefined) canvas.style.opacity = String(style.opacity);
        if (style.filter !== undefined) canvas.style.filter = String(style.filter);
      } catch { /* ignore */ }
    }

    /**
     * 进入游戏态：不新建窗口/iframe，不复制一只猪。
     * 把当前 renderer、当前姿态和同一个 shadow root 交给 83-fight.js；
     * 游戏期间挂载层暂停宿主快照对姿态/动作的覆盖（fightActive 门）。
     */
    function startFight() {
      if (stopped || !renderer || fightActive || !wasEnabled) return false;
      if (!globalThis.SPG_FIGHT_UI || typeof globalThis.SPG_FIGHT_UI.create !== 'function') return false;
      const scale = Number(currentPose.scale) > 0 ? Number(currentPose.scale) : (spgMountDisplayScale(latest) || 1);
      try { stopFlight(false); } catch { /* ignore */ }
      closeMenu();
      try { stopPreview(); } catch { /* ignore */ }
      try { removeSpeech(); } catch { /* ignore */ }
      clearOverlay();
      try {
        const layer = globalThis.SPG_FIGHT_UI.create({
          shadow,
          renderer,
          api: API,
          atlasBase,
          basePose: { x: currentPose.x, y: currentPose.y, scale, flip: currentPose.flip === true },
          getViewport: spgMountViewport,
          clockNow: () => Date.now() + offset,
          onExit: () => stopFight(),
          setPetVisual: setFightPetVisual,
        });
        fightLayer = layer;
        fightActive = true;
        try { stage.setAttribute('data-spg-fight', '1'); } catch { /* ignore */ }
        try {
          globalThis.__spgFight = {
            isActive: () => fightActive,
            debug: () => (fightLayer ? fightLayer.debug() : null),
            stop: () => stopFight(),
          };
        } catch { /* ignore */ }
        return true;
      } catch (err) {
        fightActive = false;
        fightLayer = null;
        warn('打鲨猪启动失败', err);
        return false;
      }
    }

    /**
     * 退出游戏态。restore=false 用于挂载层 teardown（renderer 即将销毁）。
     * 结束时恢复宿主快照的姿态/动作/叠层/气泡，并且把 canvas 的临时滤镜与透明度清掉。
     */
    function stopFight(restore = true) {
      const layer = fightLayer;
      const was = fightActive;
      fightLayer = null;
      fightActive = false;
      if (layer) {
        try { layer.destroy(); } catch { /* ignore */ }
      }
      try { if (stage) stage.removeAttribute('data-spg-fight'); } catch { /* ignore */ }
      try { setFightPetVisual({ opacity: 1, filter: '' }); } catch { /* ignore */ }
      try { delete globalThis.__spgFight; } catch { /* ignore */ }
      if (!restore || (!was && !layer)) return;
      if (!stopped && renderer && latest) {
        try {
          if (latest.intent && typeof latest.intent === 'object') {
            renderer.play(presentationIntent(latest.intent));
            const key = spgMountPlayKey(latest.intent);
            if (key) { lastPlayKey = key; lastObservedKey = key; }
            lastPlayKeyAt = Date.now();
          }
          syncPose(latest);
          syncOverlay(latest);
          syncAway(latest);
          syncSpeech(latest);
        } catch { /* 下一拍宿主快照会再恢复 */ }
      }
    }

    /** 处理一份 /runtime 快照。任何异常由调用方兜住，绝不进 React。 */
    function handle(snap) {
      if (!snap || typeof snap !== 'object') return;

      if (snap.enabled !== true) {
        if (wasEnabled || renderer) teardown();
        return;
      }

      if (skipForBuild(snap)) return;

      // 首次 enabled：/state 的低频轮询从这一刻开始（关闭期间它完全不发请求）。
      const firstEnabled = !wasEnabled;
      wasEnabled = true;
      latest = snap;
      if (firstEnabled) scheduleTravel(0);
      if (snap.atlas && typeof snap.atlas.base === 'string' && snap.atlas.base) atlasBase = snap.atlas.base;
      offset = spgMountClockOffset(snap, Date.now());

      // 空闲退避只认 play key（action|at|mood）：首个 enabled 快照开始计时；
      // key 一变立刻刷新基线 → 下一拍 schedule 用 100ms 档。这里独立于渲染器是否就绪，
      // 因为 atlas 还在加载时也应该按“有新动作”保持 10Hz。
      const observedKey = spgMountPlayKey(snap.intent);
      if (observedKey && observedKey !== lastObservedKey) {
        lastObservedKey = observedKey;
        lastPlayKeyAt = Date.now();
      }
      if (!lastPlayKeyAt) lastPlayKeyAt = Date.now();

      ensureRenderer(snap);
      // 游戏态期间：宿主仍可更新 latest / atlas，但不能顶掉游戏自己控制的姿态与动作。
      if (fightActive) return;
      // 木牌只看 travel，不依赖渲染器：图集还没加载好也要先把宠物位置让给木牌。
      // 顺序放在 syncPose 之后，木牌才能用上这一拍刚同步好的 currentPose（回来时位置不跳）。
      syncPose(snap);
      syncAway(snap);
      if (!renderer) return;

      try {
        if (snap.intent && typeof snap.intent === 'object') {
          // 只有动作身份（action|at|mood）变了才重启动画；rev 每拍都变，不能当触发器。
          const playKey = spgMountPlayKey(snap.intent);
          if (playKey && playKey !== lastPlayKey) {
            if (previewUntil > Date.now()) {
              lastPlayKey = playKey;
            } else {
              renderer.play(presentationIntent(snap.intent));
              lastPlayKey = playKey;
            }
          }
        }
      } catch { /* play 失败下一拍还会再来 */ }

      syncOverlay(snap);
      syncSpeech(snap);
    }

    function schedule(delay) {
      if (stopped) return;
      if (timer) { clearTimeout(timer); timer = 0; }
      timer = setTimeout(poll, Math.max(16, delay));
    }

    /**
     * 按目标节奏排下一拍：扣掉本轮请求耗时，避免 100ms 叠上网络延迟。
     * 空闲 = 本拍处理完快照后，距最近一次 play key 变化已满 3s；hidden 优先（1s）。
     */
    function delayFor(enabled, startedAt) {
      const nowMs = Date.now();
      const hidden = pageHidden();
      const idle = spgMountIdle(enabled, hidden, lastPlayKeyAt, nowMs);
      const interval = spgMountInterval(enabled, hidden, idle);
      return Math.max(16, interval - (nowMs - startedAt));
    }

    function poll() {
      timer = 0;
      if (stopped) return;
      if (typeof fetch !== 'function') {
        warn('fetch 不可用，运行时轮询已停止');
        return;
      }

      const startedAt = Date.now();
      let request;
      try {
        request = fetch(API + '/runtime', { cache: 'no-store' });
      } catch {
        schedule(1000);
        return;
      }

      Promise.resolve(request).then((response) => {
        if (!response || !response.ok) throw new Error('HTTP ' + (response && response.status));
        return response.json();
      }).then((snap) => {
        if (stopped) return;
        let enabled = false;
        try {
          enabled = !!(snap && snap.enabled === true);
          handle(snap);
        } catch { /* 单次快照处理失败按原节奏继续 */ }
        schedule(delayFor(enabled, startedAt));
      }).catch(() => {
        if (stopped) return;
        schedule(delayFor(false, startedAt));
      });
    }

    schedule(0);
    // 旅行状态另走低频 /state（与 10Hz 的 /runtime 分开，别把 45KB 的投影塞进渲染轮询）；
    // 第一个 enabled 快照到达时由 handle() 启动，运行时关闭期间不产生额外请求。

    return () => {
      stopped = true;
      if (timer) { clearTimeout(timer); timer = 0; }
      teardown();
      removeWindowContext();
      // stage 本身随根 div 由 React 卸载；这里只清内容，StrictMode 重跑时可复用。
    };
  }, []);

  return h('div', {
    ref: rootRef,
    'aria-hidden': 'true',
    style: {
      position: 'fixed',
      inset: 0,
      pointerEvents: 'none',
    },
  });
}

    /* ───────────────────────── 第二生活 · 手账面板（87-away.js） ─────────────────────────
     * 挂载：AwayPanel({ st, act, setToast })，由 80-canteen 的 which === 'travel' 分支渲染。
     * 读：只读 st.secondLife（缺失/字段不全时安全降级）；不碰旧旅行字段。
     * 写：全部走 act(path, body)；不自己发请求、不改 st；出错或断网时保留旧状态。
     * 三幕：home（门口 / 小篮子）、away（空家 / 途中明信片）、return（包裹 / 拆开看看）。
     * 另有：记忆相册、它去过的地方（地图）、物件架。
     * 纯函数挂在 globalThis.SPG_AWAY，供 test/client/away-panel.test.mjs 直接测。
     * ─────────────────────────────────────────────────────────────────────────────────── */

    const SL_BASKET_LIMIT = 2;
    const SL_SHELF_LIMIT = 6;
    const SL_DECOR_LIMIT = 3;
    const SL_HINT = '把想让它带上的东西放在门口。它什么时候走，由它决定。';
    // 稀有度与卡种是两套标签：稀有度只有 SSR/SR/R；卡种看卡自身 kind（city/friend/object）。
    const SL_RARITY = {
      SSR: { cls: 'sl-rar-ssr' },
      SR: { cls: 'sl-rar-sr' },
      R: { cls: 'sl-rar-r' },
    };
    const SL_KIND = {
      city: { label: '城市卡', cls: 'sl-kind-city' },
      friend: { label: '旅伴卡', cls: 'sl-kind-friend' },
      object: { label: '纪念卡', cls: 'sl-kind-object' },
      other: { label: '旅行卡', cls: 'sl-kind-other' },
    };

    // 物件 id → emoji 兜底（图片缺失或加载不出来时用；尽量用各平台都有的常见 emoji，避免旧系统豆腐块）
    const SL_OBJECT_EMOJI = {
      ticket: '🎫', key: '🔑', pressed_leaf: '🍃', shell: '🐚', button: '🔘', ribbon: '🎀',
      postcard: '💌', bus_ticket: '🎟️', receipt: '📄', paper_bag: '🛍️', chipped_cup: '☕', toy_cat: '🐈',
      feather: '🐦', coin: '💰', map_scrap: '🗺️', lunchbox: '🍱',
    };
    // 朋友 id → emoji 兜底（图片缺失时用）
    const SL_FRIEND_EMOJI = {
      grandma: '👵', tea_owner: '🍵', tram_cat: '🐈', ferry_clerk: '⛴️', dock_fisher: '🎣', spice_seller: '🌶️',
      market_auntie: '🛒', bookstore_owner: '📚', lima_fisher: '🐟', beach_vendor: '🏖️', barista: '☕',
      ferry_captain: '⚓', station_cat: '🐱', pigeon: '🕊️', little_dog: '🐕', old_traveler: '🎒',
    };
    // 照片滤镜白名单；未知值一律退回 none，避免把任意字符串塞进 style。
    const SL_PHOTO_FILTERS = {
      none: 'none',
      warm: 'sepia(.22) saturate(1.12) brightness(1.03)',
      rain: 'saturate(.82) brightness(.94) contrast(1.02)',
      dusk: 'sepia(.32) saturate(1.08) brightness(.9) hue-rotate(-8deg)',
      faded: 'saturate(.72) brightness(1.06) contrast(.94)',
    };

    /* ───────────── 纯辅助函数 ───────────── */

    function slStr(v) {
      return typeof v === 'string' ? v : '';
    }

    function slNum(v, fallback) {
      const n = Number(v);
      return Number.isFinite(n) ? n : fallback;
    }

    function slList(v) {
      return Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : [];
    }

    function slClamp01(v) {
      const n = Number(v);
      if (!Number.isFinite(n)) return 0;
      return Math.max(0, Math.min(1, n));
    }

    /** 0..1 → 百分比字符串；用 1e2 而不是字面量，和旧旅行那套数字文案彻底分开。 */
    function slPct(v) {
      return (slClamp01(v) * 1e2).toFixed(2) + '%';
    }

    function slArtUrl(name) {
      const clean = slStr(name).trim().replace(/^\/+/, '');
      return API + '/life/art/' + clean;
    }

    function slSceneUrl(key) {
      if (key === 'away') return API + '/life/art/scene-away.jpg';
      if (key === 'return') return API + '/life/art/scene-return.jpg';
      if (key === 'post') return API + '/life/art/scene-post.jpg';
      return API + '/life/art/scene-home.jpg';
    }

    /** 把接口/素材字段里的图片值收成可用 src；裸文件名拼到 /life/art/ 下。 */
    function slImageSrc(raw, fallbackName) {
      const s = slStr(raw).trim();
      if (s) {
        if (/^(?:https?:)?\/\//i.test(s) || s.charAt(0) === '/' || /^data:image\//i.test(s)) return s;
        if (/^(?:life|travel|pic)\//.test(s)) return API + '/' + s;
        if (/^[a-zA-Z0-9._-]+\.(?:jpe?g|png|webp|gif)$/i.test(s)) return slArtUrl(s);
      }
      const fb = slStr(fallbackName).trim();
      return fb ? slArtUrl(fb) : '';
    }

    function slCityPhoto(cityId) {
      const id = slStr(cityId).trim();
      return /^[a-z0-9][a-z0-9-]*$/i.test(id) ? API + '/travel/photo/' + id + '.jpg' : '';
    }

    /** 归来照片：优先服务端投影的 photo.src；缺了才回退城市底图。 */
    function slReturnPhoto(ret) {
      const r = ret && typeof ret === 'object' ? ret : {};
      const photo = r.photo && typeof r.photo === 'object' ? r.photo : {};
      return slImageSrc(photo.src, '') || slCityPhoto(r.cityId);
    }

    /** 途中明信片：优先 postcard.image，缺了回退城市底图。 */
    function slPostcardPhoto(pc) {
      const p = pc && typeof pc === 'object' ? pc : {};
      return slImageSrc(p.image, '') || slCityPhoto(p.cityId);
    }

    function slObjectEmoji(id) {
      return SL_OBJECT_EMOJI[slStr(id)] || '🎁';
    }

    function slFriendEmoji(id) {
      return SL_FRIEND_EMOJI[slStr(id)] || '🧑';
    }

    /** 小物件图按 object-ID.jpg 约定拼到 /life/art/ 下；也接受服务端直接给的 image。 */
    function slKeepsakeSrc(keepsake) {
      const k = keepsake && typeof keepsake === 'object' ? keepsake : {};
      const id = slStr(k.id).trim();
      return slImageSrc(k.image, /^[a-z0-9][a-z0-9_-]*$/i.test(id) ? 'object-' + id + '.jpg' : '');
    }

    /** 朋友/客人图按 friend-ID.jpg 约定拼到 /life/art/ 下；也接受服务端直接给的 image。 */
    function slFriendSrc(friend) {
      const f = friend && typeof friend === 'object' ? friend : {};
      const id = slStr(f.id).trim();
      return slImageSrc(f.image, /^[a-z0-9][a-z0-9_-]*$/i.test(id) ? 'friend-' + id + '.jpg' : '');
    }

    /** 篮子/门口物品图（食物图或物件图由投影给 image；没有就退回 emoji）。 */
    function slItemSrc(item) {
      const it = item && typeof item === 'object' ? item : {};
      return slImageSrc(it.image, '');
    }

    function slItemEmoji(item) {
      const it = item && typeof item === 'object' ? item : {};
      const em = slStr(it.emoji).trim();
      if (em) return em;
      if (it.kind === 'food') return '🍎';
      const key = slStr(it.key);
      const objId = key.indexOf('keepsake:') === 0 ? key.slice('keepsake:'.length) : (it.id != null ? String(it.id) : '');
      return SL_OBJECT_EMOJI[objId] || '🎁';
    }

    function slPhotoTilt(photo) {
      const p = photo && typeof photo === 'object' ? photo : {};
      const raw = Number(p.tilt);
      if (!Number.isFinite(raw)) return 0;
      return Math.max(-8, Math.min(8, raw));
    }

    function slPhotoStyle(photo) {
      const p = photo && typeof photo === 'object' ? photo : {};
      const filter = SL_PHOTO_FILTERS[slStr(p.filter)] || SL_PHOTO_FILTERS.none;
      const tilt = slPhotoTilt(p);
      return { filter, transform: 'rotate(' + tilt.toFixed(2) + 'deg)' };
    }

    /** 时间戳 → 「9月12日」；非法值返回空串，不显示 1970 这种脏日期。 */
    function slDate(at) {
      const n = Number(at);
      if (!Number.isFinite(n) || n <= 0) return '';
      try {
        const d = new Date(n);
        if (Number.isNaN(d.getTime())) return '';
        return (d.getMonth() + 1) + '月' + d.getDate() + '日';
      } catch (err) {
        return '';
      }
    }

    /* ───────────── V3.1：轻文本 / 摆件 / 邮局辅助 ───────────── */

    function slPostSceneUrl() {
      return slSceneUrl('post');
    }

    /** V3.2 拆信：封信与卡背素材；缺失/破图时由组件回退到 CSS 纸面。 */
    function slSealImgSrc() {
      return API + '/life/art/envelope-sealed.jpg';
    }

    function slCardBackSrc() {
      return API + '/life/art/card-back.jpg';
    }

    /* ───────────── V4：旅行小院世界辅助 ───────────── */

    /** V4 舞台贴片素材：新增透明 PNG 走 /life/art/ 白名单；缺图由组件回退 emoji/CSS。 */
    function slParcelSrc() {
      return API + '/life/art/parcel.png';
    }

    function slCloverSrc() {
      return API + '/life/art/clover.png';
    }

    function slPostboxSrc() {
      return API + '/life/art/postbox.png';
    }

    /** 世界三态：away（在旅途）/ return（有未读归来）/ home。 */
    function slWorldMode(sl) {
      const s = sl && typeof sl === 'object' ? sl : {};
      if (s.status === 'away' || s.away === true) return 'away';
      return slPendingReturn(s) ? 'return' : 'home';
    }

    /** 鲨猪动作轮换：在家 react/hop/shy；火车 lookup；到达城市 celebrate/lookup。短句均 ≤26 字。 */
    const SL_PIG_HOME = Object.freeze([
      Object.freeze({ action: 'react', say: '嗯？摸我做什么。' }),
      Object.freeze({ action: 'hop', say: '今天也想多走两步。' }),
      Object.freeze({ action: 'shy', say: '别一直看啦，会害羞。' }),
    ]);
    const SL_PIG_TRAIN = Object.freeze([
      Object.freeze({ action: 'lookup', say: '窗外的树，一排排往后跑。' }),
      Object.freeze({ action: 'react', say: '嗯？你也想来看看吗。' }),
      Object.freeze({ action: 'shy', say: '别一直看啦，会害羞。' }),
    ]);
    const SL_PIG_CITY = Object.freeze([
      Object.freeze({ action: 'celebrate', say: '这里的风，和家里不一样。' }),
      Object.freeze({ action: 'lookup', say: '这里的风景，想给你看看。' }),
      Object.freeze({ action: 'react', say: '嗯？你也一起来啦。' }),
    ]);

    function slPigCycle(mode, place) {
      if (mode === 'away') return place === 'city' ? SL_PIG_CITY : SL_PIG_TRAIN;
      return SL_PIG_HOME;
    }

    /** 鲨猪默认短句（≤26 字）。不在家时不写与行程冲突的话。 */
    function slWorldDefaultSay(mode, place, pending) {
      if (mode === 'away') {
        return place === 'city' ? '这里的风景，想给你看看。' : '它看着窗外，车慢慢开着。';
      }
      if (pending) return '门口有个包裹，拆开看看吧。';
      if (place === 'yard') return '院子里风很轻，随便看看。';
      return '摸摸我，或者去院子里看看。';
    }

    /** 舞台角标/HUD 的地点短标签；city 只在明信片到了之后才显示城市名，不泄露还没到的城市。 */
    function slWorldPlaceLabel(mode, place, postcard) {
      if (mode === 'away') {
        if (place !== 'city') return '在路上';
        const name = slStr(postcard && postcard.cityName);
        return name ? '在' + name : '到了';
      }
      return place === 'yard' ? '小院' : '小屋';
    }

    // 无 81f 时（单测/缺省）的热区中心百分比；有 81f 时以 tgHotBox 为准，保证与 Canvas 发光贴片对齐。
    const SL_HOT_FALLBACK = Object.freeze({
      room: {
        door: { cx: 8.0, cy: 46.3, w: 9.2, h: 40.4 },
        map: { cx: 55.9, cy: 60.0, w: 12.4, h: 7.1 },
        passport: { cx: 65.0, cy: 58.2, w: 4.8, h: 5.0 },
        bag: { cx: 18.3, cy: 81.6, w: 17.1, h: 18.9 },
        photo: { cx: 48.9, cy: 38.2, w: 27.4, h: 13.6 },
        shark: { cx: 42.0, cy: 80.7, w: 15.8, h: 26.8 },
      },
      yard: {
        door: { cx: 73.6, cy: 61.3, w: 8.2, h: 20.4 },
        gate: { cx: 38.2, cy: 88.0, w: 16.3, h: 9.6 },
        pond: { cx: 22.1, cy: 78.4, w: 23.7, h: 15.4 },
        tree: { cx: 13.2, cy: 44.3, w: 22.1, h: 41.4 },
        shark: { cx: 52.0, cy: 82.7, w: 15.8, h: 26.8 },
      },
      train: {
        window: { cx: 36.3, cy: 65.5, w: 11.6, h: 9.6 },
        shark: { cx: 50.0, cy: 82.7, w: 15.8, h: 26.8 },
      },
      city: {
        shark: { cx: 50.0, cy: 72.3, w: 15.8, h: 26.8 },
      },
    });

    // 新贴片/背景热区（不在 81f 的 TG_GLOW 里，由本文件的 DOM 按钮承载；不挡鲨猪）。
    const SL_HOT_CUSTOM = Object.freeze({
      room: { parcel: { cx: 72.0, cy: 78.0, w: 12.0, h: 15.0 } },
      yard: {
        clover: { cx: 16.0, cy: 92.0, w: 8.0, h: 9.0 },
        postbox: { cx: 86.0, cy: 72.0, w: 8.5, h: 14.0 },
      },
      city: {
        view: { cx: 48.0, cy: 28.0, w: 44.0, h: 20.0 },
        postcard: { cx: 78.0, cy: 44.0, w: 14.0, h: 18.0 },
      },
    });

    function slHotBox(place, id) {
      const custom = SL_HOT_CUSTOM[place] && SL_HOT_CUSTOM[place][id];
      if (custom) return custom;
      if (typeof tgHotBox === 'function') {
        const key = place === 'train' && id === 'window' ? 'envelope' : id;
        try {
          const box = tgHotBox(place, key);
          if (box && box.cx != null) return box;
        } catch (err) { /* 落到本文件兜底 */ }
      }
      const fallback = SL_HOT_FALLBACK[place] || {};
      return fallback[id] || { cx: 50, cy: 50, w: 10, h: 10 };
    }

    /** 无 81f 兜底舞台的背景图：room/yard/train 用旧舞台图，city 用明信片/城市照片。 */
    function slStageBgSrc(place, cityPhoto) {
      if (place === 'city') return slStr(cityPhoto) || API + '/travel/art/room.jpg';
      const name = place === 'room' ? 'room.jpg' : place === 'yard' ? 'yard.jpg' : 'train.jpg';
      return API + '/travel/art/' + name;
    }

    /** 摆出来的物件最多取前 3 件；没有真摆出时返回空数组，场景里不出现空架子。 */
    function slDecorItems(sl) {
      return slShelfItems(sl).slice(0, SL_DECOR_LIMIT);
    }

    /** 手账默认的「同伴/物件小图」：朋友、客人、带回的小东西。 */
    function slStoryPeeks(story) {
      const v = story && typeof story === 'object' ? story : {};
      const out = [];
      if (v.friend) out.push({ key: 'friend', name: v.friend.name, src: slFriendSrc(v.friend), emoji: slFriendEmoji(v.friend.id) });
      if (v.guest) out.push({ key: 'guest', name: v.guest.name, src: slFriendSrc(v.guest), emoji: slFriendEmoji(v.guest.id) });
      if (v.keepsake) out.push({ key: 'keepsake', name: v.keepsake.name, src: slKeepsakeSrc(v.keepsake), emoji: slObjectEmoji(v.keepsake.id) });
      return out;
    }

    /** 邮局规则兜底：优先用投影里的 gacha.rules，缺字段才补默认值。 */
    function slDefaultGachaRules() {
      return {
        rates: { SSR: 3, SR: 17, R: 80 },
        costs: { single: 1, ten: 10 },
        srPity: 10,
        ssrPity: 60,
        beginnerSSR: 10,
        dupStamps: { R: 1, SR: 3, SSR: 10 },
        tripStamps: 10,
        welcomeStamps: 10,
      };
    }

    function slMergeGachaRules(raw) {
      const d = slDefaultGachaRules();
      const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
      const rates = r.rates && typeof r.rates === 'object' ? r.rates : {};
      const costs = r.costs && typeof r.costs === 'object' ? r.costs : {};
      const dup = r.dupStamps && typeof r.dupStamps === 'object' ? r.dupStamps : {};
      const nonNeg = (v, fb) => {
        const n = Math.floor(slNum(v, fb));
        return n >= 0 ? n : fb;
      };
      const positive = (v, fb) => {
        const n = Math.floor(slNum(v, fb));
        return n >= 1 ? n : fb;
      };
      return {
        rates: { SSR: nonNeg(rates.SSR, d.rates.SSR), SR: nonNeg(rates.SR, d.rates.SR), R: nonNeg(rates.R, d.rates.R) },
        costs: { single: positive(costs.single, d.costs.single), ten: positive(costs.ten, d.costs.ten) },
        srPity: positive(r.srPity, d.srPity),
        ssrPity: positive(r.ssrPity, d.ssrPity),
        beginnerSSR: nonNeg(r.beginnerSSR, d.beginnerSSR),
        dupStamps: {
          R: nonNeg(dup.R, d.dupStamps.R),
          SR: nonNeg(dup.SR, d.dupStamps.SR),
          SSR: nonNeg(dup.SSR, d.dupStamps.SSR),
        },
        tripStamps: nonNeg(r.tripStamps, d.tripStamps),
        welcomeStamps: nonNeg(r.welcomeStamps, d.welcomeStamps),
      };
    }

    function slCardKind(id) {
      const s = slStr(id);
      const i = s.indexOf(':');
      return i > 0 ? s.slice(0, i) : '';
    }

    function slRarityKey(rarity) {
      const r = slStr(rarity).trim().toUpperCase();
      return r === 'SSR' || r === 'SR' ? r : 'R';
    }

    /** 稀有度标签只写 SSR / SR / R；卡种另由 slKindLabel 按 kind 给出。 */
    function slRarityLabel(rarity) {
      return slRarityKey(rarity);
    }

    function slRarityClass(rarity) {
      return SL_RARITY[slRarityKey(rarity)].cls;
    }

    /** 卡种归一：优先卡自身 kind，缺了才按 cardId 前缀猜，未知归 other（旅行卡）。 */
    function slKindKey(kind, id) {
      const k = slStr(kind).trim().toLowerCase();
      if (k === 'city' || k === 'friend' || k === 'object') return k;
      const from = slCardKind(id);
      return from === 'city' || from === 'friend' || from === 'object' ? from : 'other';
    }

    function slKindLabel(kind, id) {
      return SL_KIND[slKindKey(kind, id)].label;
    }

    function slKindClass(kind, id) {
      return SL_KIND[slKindKey(kind, id)].cls;
    }

    /** 卡面统一形状：id / kind / rarity / name / sub / line / image。 */
    function slNormalizeCard(raw) {
      const c = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
      const id = slStr(c.id != null ? c.id : c.cardId).trim();
      const kindRaw = slStr(c.kind).trim();
      const kind = slKindKey(kindRaw, id);
      const rarity = slRarityKey(c.rarity);
      return {
        id,
        kind,
        rarity,
        name: slStr(c.name).trim() || id || '旅行卡',
        sub: slStr(c.sub).trim(),
        line: slStr(c.line).trim(),
        image: slStr(c.image).trim(),
      };
    }

    /** 卡面主视觉：优先投影给的 image；缺了按卡 ID 回退城市/朋友/物件素材。 */
    function slCardImgSrc(card) {
      const c = card && typeof card === 'object' ? card : {};
      const id = slStr(c.id).trim();
      const own = slImageSrc(c.image, '');
      if (own) return own;
      if (id.indexOf('city:') === 0) return slCityPhoto(id.slice(5));
      if (id.indexOf('friend:') === 0) {
        const fid = id.slice(7);
        return /^[a-z0-9][a-z0-9_-]*$/i.test(fid) ? slArtUrl('friend-' + fid + '.jpg') : '';
      }
      if (id.indexOf('object:') === 0) {
        const oid = id.slice(7);
        return /^[a-z0-9][a-z0-9_-]*$/i.test(oid) ? slArtUrl('object-' + oid + '.jpg') : '';
      }
      return '';
    }

    function slCardEmoji(card) {
      const c = card && typeof card === 'object' ? card : {};
      const id = slStr(c.id).trim();
      const kind = slStr(c.kind) || slCardKind(id);
      if (kind === 'city' || id.indexOf('city:') === 0) return '🌍';
      if (kind === 'friend' || id.indexOf('friend:') === 0) return slFriendEmoji(id.slice(7));
      if (kind === 'object' || id.indexOf('object:') === 0) return slObjectEmoji(id.slice(7));
      return '🎴';
    }

    /**
     * 把 st.secondLife.gacha 洗成安全形状；缺失时 exists=false 走空态。
     * 只读投影给的字段：不自己抽卡、不自己算保底，也不推导任何隐藏状态。
     */
    function normalizeGacha(raw) {
      const rules = slMergeGachaRules(raw && typeof raw === 'object' ? raw.rules : null);
      const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : null;
      if (!src) {
        return {
          exists: false, stamps: 0, pulls: 0, srPity: 0, ssrPity: 0, guaranteed: false,
          featuredId: '', owned: {}, ownedCount: 0, featured: null, catalog: [], rules,
        };
      }
      const owned = {};
      const ownedRaw = src.owned && typeof src.owned === 'object' && !Array.isArray(src.owned)
        ? src.owned
        : (src.cards && typeof src.cards === 'object' && !Array.isArray(src.cards) ? src.cards : {});
      Object.keys(ownedRaw).forEach((key) => {
        const n = Math.floor(slNum(ownedRaw[key], 0));
        if (key && n > 0) owned[String(key)] = n;
      });
      const catalog = slList(src.catalog).map(slNormalizeCard).filter((c) => c.id);
      const featuredRaw = src.featured && typeof src.featured === 'object' && !Array.isArray(src.featured)
        ? slNormalizeCard(src.featured) : null;
      const featuredId = slStr(src.featuredId).trim() || (featuredRaw ? featuredRaw.id : '');
      const featured = featuredRaw || catalog.find((c) => c.id === featuredId) || (featuredId ? slNormalizeCard({ id: featuredId }) : null);
      const actualOwned = catalog.filter((c) => owned[c.id] > 0).length;
      return {
        exists: true,
        stamps: Math.max(0, Math.min(9999, Math.floor(slNum(src.stamps, 0)))),
        pulls: Math.max(0, Math.floor(slNum(src.pulls, 0))),
        srPity: Math.max(0, Math.floor(slNum(src.srPity, 0))),
        ssrPity: Math.max(0, Math.floor(slNum(src.ssrPity, 0))),
        guaranteed: src.guaranteed === true,
        featuredId,
        owned,
        ownedCount: Math.max(0, Math.floor(slNum(src.ownedCount, actualOwned))),
        featured,
        catalog,
        rules,
      };
    }

    function slGachaCardView(card, owned) {
      const c = card && typeof card === 'object' ? card : {};
      const id = slStr(c.id).trim();
      const times = Math.max(0, Math.floor(slNum(owned && owned[id], 0)));
      const rarity = slRarityKey(c.rarity);
      const kind = slKindKey(c.kind, id);
      return {
        id,
        kind,
        kindLabel: slKindLabel(kind, id),
        kindClass: slKindClass(kind, id),
        rarity,
        rarityLabel: slRarityLabel(rarity),
        rarityClass: slRarityClass(rarity),
        name: slStr(c.name).trim() || id || '旅行卡',
        sub: slStr(c.sub).trim(),
        line: slStr(c.line).trim(),
        image: slCardImgSrc(c),
        emoji: slCardEmoji(c),
        times,
        owned: times > 0,
      };
    }

    /** 邮册卡片视图：卡种（ALL / city / friend / object）与稀有度（ALL / SSR / SR / R）两级筛选。 */
    function slGachaCards(gacha, filter, kindFilter) {
      const g = gacha && typeof gacha === 'object' ? gacha : {};
      const f = slStr(filter).trim().toUpperCase();
      const k = slStr(kindFilter).trim().toLowerCase();
      const owned = g.owned && typeof g.owned === 'object' ? g.owned : {};
      return (Array.isArray(g.catalog) ? g.catalog : [])
        .filter((c) => {
          if (!c || !c.id) return false;
          if (f && f !== 'ALL' && slRarityKey(c.rarity) !== f) return false;
          if (k && k !== 'all' && slKindKey(c.kind, c.id) !== k) return false;
          return true;
        })
        .map((c) => slGachaCardView(c, owned));
    }

    function slGachaFilterCounts(gacha) {
      const g = gacha && typeof gacha === 'object' ? gacha : {};
      const list = Array.isArray(g.catalog) ? g.catalog : [];
      const counts = { all: list.length, SSR: 0, SR: 0, R: 0 };
      list.forEach((c) => {
        if (!c || !c.id) return;
        counts[slRarityKey(c.rarity)] += 1;
      });
      return counts;
    }

    /** 卡种计数：全部 / 城市 / 旅伴 / 纪念，数量全部由 catalog 动态算。 */
    function slGachaKindCounts(gacha) {
      const g = gacha && typeof gacha === 'object' ? gacha : {};
      const list = Array.isArray(g.catalog) ? g.catalog : [];
      const counts = { all: list.length, city: 0, friend: 0, object: 0, other: 0 };
      list.forEach((c) => {
        if (!c || !c.id) return;
        const k = slKindKey(c.kind, c.id);
        counts[k === 'city' || k === 'friend' || k === 'object' ? k : 'other'] += 1;
      });
      return counts;
    }

    /** 两条保底条 + 当期状态，全部由投影计数换算成短句；不碰内部隐藏状态。 */
    function slGachaPity(gacha) {
      const g = gacha && typeof gacha === 'object' ? gacha : {};
      const rules = slMergeGachaRules(g.rules);
      const srLimit = Math.max(1, Math.floor(slNum(rules.srPity, 10)));
      const ssrLimit = Math.max(1, Math.floor(slNum(rules.ssrPity, 60)));
      const srRaw = Math.max(0, Math.min(srLimit, Math.floor(slNum(g.srPity, 0))));
      const ssrRaw = Math.max(0, Math.min(ssrLimit, Math.floor(slNum(g.ssrPity, 0))));
      return {
        sr: {
          value: srRaw + ' / ' + srLimit,
          hint: '再抽 ' + Math.max(1, srLimit - srRaw) + ' 次必得',
          pct: slPct(srRaw / srLimit),
        },
        ssr: {
          value: ssrRaw + ' / ' + ssrLimit,
          hint: '再抽 ' + Math.max(1, ssrLimit - ssrRaw) + ' 次必得',
          pct: slPct(ssrRaw / ssrLimit),
        },
        guarantee: g.guaranteed === true,
        guaranteeText: g.guaranteed === true ? '下张 SSR 必为当期' : '当期 50%',
      };
    }

    /** 规则折页的短行：默认不展示，点开「规则」才读。 */
    function slGachaRulesView(rules) {
      const r = slMergeGachaRules(rules);
      return {
        rates: 'SSR ' + r.rates.SSR + '% · SR ' + r.rates.SR + '% · R ' + r.rates.R + '%',
        costs: '单抽 ' + r.costs.single + ' 张 · 十连 ' + r.costs.ten + ' 张',
        sr: '连续 ' + r.srPity + ' 抽没有 SR 或以上，第 ' + r.srPity + ' 抽必为 SR+',
        ssr: '连续 ' + r.ssrPity + ' 抽没有 SSR，第 ' + r.ssrPity + ' 抽必为 SSR',
        beginner: r.beginnerSSR > 0 ? '启程保底：前 ' + r.beginnerSSR + ' 抽内必得 SSR' : '',
        featured: '当期 SSR 占 50%；抽到非当期 SSR 后，下一张 SSR 必为当期',
        dup: '重复卡换成邮票：R +' + r.dupStamps.R + ' · SR +' + r.dupStamps.SR + ' · SSR +' + r.dupStamps.SSR,
        trip: '它每次回来会带 ' + r.tripStamps + ' 张邮票；十连至少有一张 SR+',
      };
    }

    function slPostShortText(rules) {
      return '邮票不够，它回来会带 ' + slMergeGachaRules(rules).tripStamps + ' 张';
    }

    /** 启程保底短句：pulls < beginnerSSR 时显示；达到后返回空串，不在邮局页占位。 */
    function slBeginnerHint(gacha) {
      const g = gacha && typeof gacha === 'object' ? gacha : {};
      const rules = slMergeGachaRules(g.rules);
      const limit = Math.max(0, Math.floor(slNum(rules.beginnerSSR, 0)));
      if (!limit) return '';
      const pulls = Math.max(0, Math.floor(slNum(g.pulls, 0)));
      if (pulls >= limit) return '';
      return '启程保底：前 ' + limit + ' 抽内必得 SSR · 还差 ' + Math.max(0, limit - pulls) + ' 抽';
    }

    /** 本次最高稀有度 → 封信光晕：SSR 金 / SR 紫 / R 蓝。 */
    function slGachaAura(cards) {
      const list = Array.isArray(cards) ? cards : [];
      let aura = 'r';
      list.forEach((c) => {
        const r = slRarityKey(c && c.rarity);
        if (r === 'SSR') aura = 'ssr';
        else if (r === 'SR' && aura !== 'ssr') aura = 'sr';
      });
      return aura;
    }

    /** 抽卡结果 → 卡面列表：按 pull.results 顺序，用返回快照里的 catalog 补齐名字/短句/图。 */
    function slGachaResultCards(pull, catalog) {
      const p = pull && typeof pull === 'object' ? pull : {};
      const list = Array.isArray(p.results) ? p.results : [];
      const map = {};
      (Array.isArray(catalog) ? catalog : []).forEach((raw) => {
        const card = slNormalizeCard(raw);
        if (card.id) map[card.id] = card;
      });
      const out = [];
      list.forEach((raw, i) => {
        if (!raw || typeof raw !== 'object') return;
        const cardId = slStr(raw.cardId != null ? raw.cardId : raw.id).trim();
        const base = map[cardId] || {
          id: cardId, kind: slKindKey('', cardId), rarity: slRarityKey(raw.rarity),
          name: cardId || '旅行卡', sub: '', line: '', image: '',
        };
        const rarity = slRarityKey(raw.rarity || base.rarity);
        const kind = slKindKey(base.kind || raw.kind, cardId);
        out.push({
          key: (cardId || 'card') + '-' + i,
          cardId,
          kind,
          kindLabel: slKindLabel(kind, cardId),
          kindClass: slKindClass(kind, cardId),
          rarity,
          rarityLabel: slRarityLabel(rarity),
          rarityClass: slRarityClass(rarity),
          isNew: raw.isNew === true,
          dupStamps: Math.max(0, Math.floor(slNum(raw.dupStamps, 0))),
          featured: raw.featured === true,
          name: slStr(base.name) || cardId || '旅行卡',
          sub: slStr(base.sub),
          line: slStr(base.line),
          image: slCardImgSrc(base),
          emoji: slCardEmoji(base),
        });
      });
      return out;
    }

    /** 结果汇总：本次 +邮票 与抽后余额；缺字段时用 results / 快照余额兜底。 */
    function slGachaPullSummary(pull, stampsFallback) {
      const p = pull && typeof pull === 'object' ? pull : {};
      const results = Array.isArray(p.results) ? p.results : [];
      let dupSum = 0;
      results.forEach((r) => { dupSum += Math.max(0, Math.floor(slNum(r && r.dupStamps, 0))); });
      const gained = Math.max(0, Math.floor(slNum(p.gained, dupSum)));
      const stampsAfter = Math.max(0, Math.floor(slNum(p.stampsAfter, slNum(stampsFallback, 0))));
      const count = Math.max(0, Math.floor(slNum(p.count, results.length)));
      return { count, single: count === 1 || (count === 0 && results.length <= 1), gained, stampsAfter };
    }

    /**
     * 把 st.secondLife 洗成组件可用的安全形状。任何脏值/缺字段都不抛错。
     * 只保留手账要用的字段；不读旧旅行数据，也不保留任何时间承诺类字段。
     */
    function normalizeAway(raw) {
      const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
      const returns = slList(src.returns).filter((r) => r.id != null);
      const latest = src.latestReturn && typeof src.latestReturn === 'object' && !Array.isArray(src.latestReturn) ? src.latestReturn : null;
      const away = src.status === 'away' || (src.status !== 'home' && src.away === true);
      const basket = slList(src.basket).filter((b) => typeof b.key === 'string' && b.key);
      const offerings = slList(src.offerings).filter((o) => typeof o.key === 'string' && o.key);
      const keepsakes = slList(src.keepsakes).filter((k) => k.id != null);
      const shelf = slList(src.shelf).filter((k) => k.id != null);
      const visited = slList(src.visited).filter((c) => c.id != null);
      const friends = slList(src.friends);
      const habits = slList(src.habits);
      const promises = slList(src.promises);
      const awayInfoRaw = src.awayInfo && typeof src.awayInfo === 'object' && !Array.isArray(src.awayInfo) ? src.awayInfo : {};
      const postcard = awayInfoRaw.postcard && typeof awayInfoRaw.postcard === 'object' && !Array.isArray(awayInfoRaw.postcard)
        ? awayInfoRaw.postcard : null;
      const notice = src.notice && typeof src.notice === 'object' && slStr(src.notice.text).trim()
        ? { at: slNum(src.notice.at, 0), text: slStr(src.notice.text).trim() }
        : null;
      const actualUnseen = returns.filter((r) => r.seen === false).length;
      return {
        exists: src.exists === true || typeof src.status === 'string',
        status: away ? 'away' : 'home',
        away,
        awaySince: slNum(src.awaySince, 0),
        day: Math.max(0, Math.floor(slNum(src.day, 0))),
        offerings,
        basket,
        basketFull: src.basketFull === true || basket.length >= SL_BASKET_LIMIT,
        notice,
        awayInfo: {
          startedAt: slNum(awayInfoRaw.startedAt, 0),
          day: Math.max(0, Math.floor(slNum(awayInfoRaw.day, 0))),
          postcard,
        },
        latestReturn: latest,
        returns,
        unseenReturns: Math.max(0, Math.floor(slNum(src.unseenReturns, actualUnseen))),
        keepsakes,
        shelf,
        friends,
        visited,
        habits,
        promises,
        gacha: normalizeGacha(src.gacha),
      };
    }

    /** 门口篮子视图：固定两格 + 每件可放物品是否已在篮子里。 */
    function slBasketView(sl) {
      const s = sl && typeof sl === 'object' ? sl : {};
      const rawBasket = slList(s.basket).filter((b) => typeof b.key === 'string' && b.key);
      const basket = rawBasket.slice(0, SL_BASKET_LIMIT);
      const keys = {};
      basket.forEach((b) => { keys[b.key] = true; });
      const rawOfferings = slList(s.offerings).filter((o) => typeof o.key === 'string' && o.key);
      const offerings = rawOfferings.map((item) => ({
        item,
        inBasket: !!(keys[item.key] || item.inBasket === true),
      }));
      return {
        basket,
        slots: [basket[0] || null, basket[1] || null],
        keys,
        full: basket.length >= SL_BASKET_LIMIT || s.basketFull === true,
        offerings,
      };
    }

    function slFindReturn(sl, id) {
      if (id == null) return null;
      const key = String(id);
      const s = sl && typeof sl === 'object' ? sl : {};
      for (const r of slList(s.returns)) {
        if (r && r.id != null && String(r.id) === key) return r;
      }
      if (s.latestReturn && s.latestReturn.id != null && String(s.latestReturn.id) === key) return s.latestReturn;
      return null;
    }

    /** 第一份还没拆的归来；没有就 null。 */
    function slPendingReturn(sl) {
      const s = sl && typeof sl === 'object' ? sl : {};
      for (const r of slList(s.returns)) {
        if (r && r.seen === false) return r;
      }
      if (s.latestReturn && s.latestReturn.seen === false) return s.latestReturn;
      return null;
    }

    /** 相册列表：returns 原序（新→旧），并把漏在 returns 外的 latestReturn 补上，去重。 */
    function slAlbumReturns(sl) {
      const s = sl && typeof sl === 'object' ? sl : {};
      const out = [];
      const seen = {};
      const push = (r) => {
        if (!r || typeof r !== 'object' || r.id == null) return;
        const key = String(r.id);
        if (seen[key]) return;
        seen[key] = true;
        out.push(r);
      };
      slList(s.returns).forEach(push);
      if (s.latestReturn && typeof s.latestReturn === 'object') push(s.latestReturn);
      return out;
    }

    function slPendingCount(sl) {
      const s = sl && typeof sl === 'object' ? sl : {};
      let actual = 0;
      for (const r of slAlbumReturns(s)) if (r && r.seen === false) actual += 1;
      return Math.max(actual, Math.max(0, Math.floor(slNum(s.unseenReturns, 0))));
    }

    /**
     * 当前主场景：away 永远优先；刚拆开的 openedId 优先于其它待拆包裹；
     * 其次第一份待拆包裹；都没有就是 home。
     */
    function slSceneOf(sl, openId) {
      const s = sl && typeof sl === 'object' ? sl : {};
      if (s.status === 'away' || s.away === true) return { key: 'away', ret: null, opened: false };
      const openRet = slFindReturn(s, openId);
      if (openRet && openRet.seen) return { key: 'return', ret: openRet, opened: true };
      const pending = slPendingReturn(s);
      if (pending) return { key: 'return', ret: pending, opened: false };
      if (openRet) return { key: 'return', ret: openRet, opened: false };
      return { key: 'home', ret: null, opened: false };
    }

    /**
     * 归来故事的可展示形状：所有字段兜底；照片优先 photo.src；日期转成手账式短日期。
     * 不引入任何旧旅行字段，只保留这一页手账真正要展示的事实。
     */
    function slStoryParts(ret) {
      const r = ret && typeof ret === 'object' ? ret : {};
      const photoRaw = r.photo && typeof r.photo === 'object' ? r.photo : {};
      const cityName = slStr(r.cityName);
      const friendRaw = r.friend && typeof r.friend === 'object' ? r.friend : null;
      const guestRaw = r.guest && typeof r.guest === 'object' ? r.guest : null;
      const keepRaw = r.keepsake && typeof r.keepsake === 'object' ? r.keepsake : null;
      const changeRaw = r.change && typeof r.change === 'object' && slStr(r.change.text).trim() ? r.change : null;
      const promiseRaw = r.promise && typeof r.promise === 'object' && slStr(r.promise.text).trim() ? r.promise : null;
      const lines = Array.isArray(r.lines) ? r.lines.map((x) => slStr(x).trim()).filter(Boolean) : [];
      const note = slStr(r.note).trim();
      // 默认那句：优先便条 note，缺省取 lines[0]；其余短句折叠到「翻开手账」里。
      const lead = note || lines[0] || '';
      const leadFrom = note ? 'note' : (lines[0] ? 'line' : '');
      const moreLines = note ? lines : lines.slice(1);
      return {
        id: r.id != null ? String(r.id) : '',
        at: slNum(r.at, 0),
        cityId: slStr(r.cityId),
        cityName,
        title: slStr(r.title).trim() || '这一趟',
        lines,
        lead,
        leadFrom,
        moreLines,
        note,
        noteSource: slStr(r.noteSource),
        photo: {
          src: slReturnPhoto(r),
          alt: slStr(photoRaw.alt).trim() || (cityName ? cityName + '的风景' : '它带回来的照片'),
          caption: slStr(photoRaw.caption).trim(),
          filter: slStr(photoRaw.filter) || 'none',
          tilt: slPhotoTilt(photoRaw),
        },
        friend: friendRaw ? {
          id: slStr(friendRaw.id),
          name: slStr(friendRaw.name).trim() || '路上认识的朋友',
          role: slStr(friendRaw.role).trim(),
          image: slStr(friendRaw.image),
          metBefore: friendRaw.metBefore === true,
        } : null,
        guest: guestRaw ? {
          id: slStr(guestRaw.id),
          name: slStr(guestRaw.name).trim() || '同行的伙伴',
          role: slStr(guestRaw.role).trim(),
          image: slStr(guestRaw.image),
          line: slStr(guestRaw.line),
        } : null,
        keepsake: keepRaw ? {
          id: slStr(keepRaw.id),
          name: slStr(keepRaw.name).trim() || '小东西',
          image: slStr(keepRaw.image),
          fromCity: slStr(keepRaw.fromCity),
          note: slStr(keepRaw.note),
          isNew: keepRaw.isNew === true,
        } : null,
        change: changeRaw ? { id: slStr(changeRaw.id), text: slStr(changeRaw.text).trim() } : null,
        promise: promiseRaw ? { id: slStr(promiseRaw.id), text: slStr(promiseRaw.text).trim() } : null,
        unseen: r.seen === false,
        dateText: slDate(r.at),
      };
    }

    /**
     * 包裹标题：内容库标题多数已带城市前缀（「曼谷 · …」「里约 · …」）。
     * 只有标题里完全没有地名/分隔时，才补上城市名，避免出现「曼谷 · 曼谷 · …」。
     */
    function slPlaceTitle(cityName, title) {
      const c = slStr(cityName).trim();
      const t = slStr(title).trim();
      if (!t) return c || '一个小包裹';
      if (!c || t.indexOf(c) >= 0 || t.indexOf(' · ') >= 0) return t;
      return c + ' · ' + t;
    }

    /** 摆出来的物件：优先 shelf 投影的顺序，再补 keepsakes 里 placed=true 的；最多 6 件。 */
    function slShelfItems(sl) {
      const s = sl && typeof sl === 'object' ? sl : {};
      const out = [];
      const marked = {};
      const push = (k) => {
        if (!k || typeof k !== 'object' || k.id == null) return;
        const key = String(k.id);
        if (marked[key]) return;
        marked[key] = true;
        out.push(k);
      };
      slList(s.shelf).forEach(push);
      slList(s.keepsakes).forEach((k) => { if (k.placed === true) push(k); });
      return out.slice(0, SL_SHELF_LIMIT);
    }

    /** 摆出/收回前的本地判定：已摆出来 → 收回；未摆且满 6 件 → 先收回一件。 */
    function slShelfPlan(sl, id) {
      const key = id == null ? '' : String(id);
      const placed = slShelfItems(sl);
      const on = placed.some((k) => String(k.id) === key);
      const full = placed.length >= SL_SHELF_LIMIT;
      return { id: key, removing: on, full, allowed: on || !full };
    }

    /** 归来便条是否值得静默试一次 /life/voice；voicePending=false 或已经是 model 便条就不试。 */
    function slShouldVoice(ret) {
      if (!ret || typeof ret !== 'object' || ret.id == null) return false;
      if (ret.voicePending === false) return false;
      if (ret.noteSource === 'model') return false;
      return ret.voicePending === true || ret.noteSource === 'template' || !ret.noteSource;
    }

    /** 每份归来本次挂载只试一次 voice；已试过/不该试返回 null。 */
    function slVoicePlan(ret, tried) {
      if (!slShouldVoice(ret)) return null;
      const id = String(ret.id);
      if (tried && tried[id]) return null;
      return { path: '/life/voice', body: { id } };
    }

    /** 去过的城市 → 地图图钉；x/y 缺失或非数字的不上图钉（仍会出现在下方清单里）。 */
    function slVisitedPins(visited) {
      const list = Array.isArray(visited) ? visited : [];
      const out = [];
      for (const c of list) {
        if (!c || typeof c !== 'object' || c.id == null) continue;
        const x = Number(c.x);
        const y = Number(c.y);
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        out.push({ item: c, left: slPct(x), top: slPct(y) });
      }
      return out;
    }

    /**
     * 写接口的唯一出口：所有请求都用 act(path, body) 发出，这里只生成 path/body。
     * 只有门口放/拿、拆开、摆出/收回、试写便条几类；没有离门远行类动作。
     */
    function slRequest(kind, arg) {
      const key = arg == null ? '' : String(arg);
      switch (kind) {
        case 'basket-add': return { path: '/life/basket', body: { action: 'add', key } };
        case 'basket-remove': return { path: '/life/basket', body: { action: 'remove', key } };
        case 'see': return { path: '/life/see', body: { id: key } };
        case 'shelf': return { path: '/life/shelf', body: { id: key } };
        case 'voice': return { path: '/life/voice', body: { id: key } };
        case 'gacha': return { path: '/life/gacha', body: { count: Number(arg) === 10 ? 10 : 1 } };
        default: return null;
      }
    }

    if (typeof globalThis !== 'undefined') {
      globalThis.SPG_AWAY = {
        SL_HINT,
        SL_BASKET_LIMIT,
        SL_SHELF_LIMIT,
        SL_PHOTO_FILTERS,
        SL_OBJECT_EMOJI,
        SL_FRIEND_EMOJI,
        slStr,
        slNum,
        slPct,
        slArtUrl,
        slSceneUrl,
        slImageSrc,
        slCityPhoto,
        slReturnPhoto,
        slPostcardPhoto,
        slObjectEmoji,
        slFriendEmoji,
        slKeepsakeSrc,
        slFriendSrc,
        slItemSrc,
        slItemEmoji,
        slPhotoTilt,
        slPhotoStyle,
        slDate,
        normalizeAway,
        slBasketView,
        slFindReturn,
        slPendingReturn,
        slAlbumReturns,
        slPendingCount,
        slSceneOf,
        slStoryParts,
        slPlaceTitle,
        slStoryPeeks,
        slShelfItems,
        slShelfPlan,
        slDecorItems,
        slShouldVoice,
        slVoicePlan,
        slVisitedPins,
        slRequest,
        slPostSceneUrl,
        slSealImgSrc,
        slCardBackSrc,
        slParcelSrc,
        slCloverSrc,
        slPostboxSrc,
        slWorldMode,
        slPigCycle,
        slWorldDefaultSay,
        slWorldPlaceLabel,
        slHotBox,
        slStageBgSrc,
        SL_PIG_HOME,
        SL_PIG_TRAIN,
        SL_PIG_CITY,
        slDefaultGachaRules,
        slMergeGachaRules,
        slCardKind,
        slKindKey,
        slKindLabel,
        slKindClass,
        slRarityKey,
        slRarityLabel,
        slRarityClass,
        slNormalizeCard,
        slCardImgSrc,
        slCardEmoji,
        normalizeGacha,
        slGachaCardView,
        slGachaCards,
        slGachaFilterCounts,
        slGachaKindCounts,
        slGachaPity,
        slGachaRulesView,
        slPostShortText,
        slBeginnerHint,
        slGachaAura,
        slGachaResultCards,
        slGachaPullSummary,
      };
    }

    /* ───────────── 小组件 ───────────── */

    /**
     * 带兜底的图：破图/无 src 时渲染 fallback（emoji 或纸面占位），不显示裂图。
     * 传了 fallbackSrc 时先退到它（如 scene-post.jpg → scene-return.jpg），再退到 fallback。
     */
    function SlImg(props) {
      const p = props || {};
      const list = [slStr(p.src).trim(), slStr(p.fallbackSrc).trim()].filter(Boolean);
      const [failed, setFailed] = React.useState({});
      const cur = list.find((s) => !failed[s]) || '';
      if (!cur) return p.fallback != null ? p.fallback : null;
      return h('img', {
        className: 'sl-img' + (p.className ? ' ' + p.className : ''),
        src: cur,
        alt: slStr(p.alt),
        draggable: false,
        loading: p.eager ? 'eager' : 'lazy',
        onError: () => setFailed((old) => Object.assign({}, old, { [cur]: true })),
        style: p.style || undefined,
      });
    }

    /** 摆出来的物件（最多 3 件）以玄关小架形式出现在在家/不在家场景；没摆出就不渲染。 */
    function SlDecor(props) {
      const p = props || {};
      const items = slDecorItems(p.sl);
      if (!items.length) return null;
      return h('div', { className: 'sl-decor', 'data-sl-decor': '1', 'aria-label': '门口摆着的小东西' },
        h('div', { className: 'sl-decor-board' }, items.map((k) => {
          const name = slStr(k.name) || '小东西';
          return h('span', {
            key: 'decor-' + String(k.id),
            className: 'sl-decor-item',
            'data-sl-decor-item': String(k.id),
            title: name,
            'aria-label': name,
          },
            h(SlImg, {
              className: 'sl-decor-img', src: slKeepsakeSrc(k), alt: name,
              fallback: h('span', { className: 'sl-decor-emoji', 'aria-hidden': 'true' }, slObjectEmoji(k.id)),
            }),
          );
        })),
        h('div', { className: 'sl-decor-ledge', 'aria-hidden': 'true' }),
      );
    }

    /* ───────────── 在家：门口 + 小篮子 ───────────── */

    function SlHomeScene(props) {
      const p = props || {};
      const sl = p.sl || {};
      const bv = p.basketView || slBasketView(sl);
      const busy = !!p.busyKey;

      const slotNodes = bv.slots.map((b, i) => {
        if (!b) {
          return h('div', { key: 'empty-' + i, className: 'sl-slot sl-slot-empty', 'data-sl-slot': String(i) },
            h('span', { className: 'sl-slot-plus', 'aria-hidden': 'true' }, '＋'),
            h('span', { className: 'sl-slot-empty-text' }, '空着'),
          );
        }
        const name = slStr(b.name) || '小东西';
        return h('button', {
          key: 'slot-' + (b.key || i),
          type: 'button',
          className: 'sl-slot sl-slot-filled' + (p.busyKey === b.key ? ' sl-slot-busy' : ''),
          'data-sl-slot': String(i),
          'data-sl-key': slStr(b.key),
          disabled: busy,
          'aria-label': '把' + name + '从门口拿回来',
          title: '点一下拿回屋里',
          onClick: () => p.onBasketItem && p.onBasketItem(b),
        },
          h(SlImg, {
            className: 'sl-slot-pic',
            src: slItemSrc(b),
            alt: '',
            fallback: h('span', { className: 'sl-slot-emoji', 'aria-hidden': 'true' }, slItemEmoji(b)),
          }),
          h('span', { className: 'sl-slot-info' },
            h('b', { className: 'sl-slot-name' }, name),
            h('small', { className: 'sl-slot-from' }, b.fromCity ? '从' + slStr(b.fromCity) + '带回' : '点一下拿回来'),
          ),
          h('span', { className: 'sl-slot-x', 'aria-hidden': 'true' }, '×'),
        );
      });

      const offerNodes = bv.offerings.map(({ item, inBasket }) => {
        const key = slStr(item.key);
        const name = slStr(item.name) || '小东西';
        const fullBlock = bv.full && !inBasket;
        return h('button', {
          key: 'offer-' + key,
          type: 'button',
          className: 'sl-offer' + (inBasket ? ' sl-offer-in' : '') + (fullBlock ? ' sl-offer-full' : '') + (p.busyKey === key ? ' sl-offer-busy' : ''),
          'data-sl-key': key,
          'data-sl-in': inBasket ? '1' : '0',
          disabled: busy,
          'aria-pressed': inBasket ? 'true' : 'false',
          'aria-disabled': fullBlock ? 'true' : undefined,
          'aria-label': inBasket ? '把' + name + '拿回屋里' : '把' + name + '放到门口',
          title: inBasket ? '点一下拿回屋里' : (fullBlock ? '篮子满了，最多放两件' : '点一下放到门口'),
          onClick: () => p.onOffering && p.onOffering(item, inBasket),
        },
          h(SlImg, {
            className: 'sl-offer-pic',
            src: slItemSrc(item),
            alt: '',
            fallback: h('span', { className: 'sl-offer-emoji', 'aria-hidden': 'true' }, slItemEmoji(item)),
          }),
          h('span', { className: 'sl-offer-info' },
            h('b', { className: 'sl-offer-name' }, name),
            item.fromCity ? h('small', { className: 'sl-offer-from' }, '从' + slStr(item.fromCity) + '带回') : null,
          ),
          h('span', { className: 'sl-offer-mark' }, inBasket ? '✓ 在门口' : (fullBlock ? '满了' : '放门口')),
        );
      });

      const links = [];
      if (sl.returns && sl.returns.length) {
        links.push(h('button', {
          key: 'memory', type: 'button', className: 'sl-link', 'data-sl-link': 'memory',
          onClick: () => p.onTab && p.onTab('memory'),
        }, '翻翻记忆相册 →'));
      }
      if (sl.keepsakes && sl.keepsakes.length) {
        links.push(h('button', {
          key: 'shelf', type: 'button', className: 'sl-link', 'data-sl-link': 'shelf',
          onClick: () => p.onTab && p.onTab('shelf'),
        }, '看看物件架 →'));
      }

      const notice = sl.notice
        ? h('div', { className: 'sl-note', 'data-sl-notice': '1' },
            h('b', null, '它注意到了'),
            h('p', null, sl.notice.text),
          )
        : null;

      const door = h('div', { className: 'sl-door' + (bv.full ? ' sl-door-full' : ''), 'data-sl-door': '1' },
        h('div', { className: 'sl-door-head' },
          h('div', { className: 'sl-door-title' },
            h('b', null, '门口的小篮子'),
            h('small', null, '最多两件 · 点一下放，点一下拿'),
          ),
          bv.full ? h('span', { className: 'sl-door-badge' }, '满') : null,
        ),
        h('div', { className: 'sl-slots' }, slotNodes),
        bv.full ? h('div', { className: 'sl-door-tip' }, '篮子满了，点篮子里的东西可以拿回来。') : null,
        h('div', { className: 'sl-offer-head' }, h('b', null, '可以放到门口的')),
        offerNodes.length
          ? h('div', { className: 'sl-offers' }, offerNodes)
          : h('div', { className: 'sl-quiet' }, '门口还没有能放的东西。'),
      );

      return h('div', { className: 'sl-scene sl-scene-home' },
        h(SlImg, { className: 'sl-scene-img', src: slSceneUrl('home'), alt: '', eager: true }),
        h('div', { className: 'sl-scene-veil', 'aria-hidden': 'true' }),
        h('div', { className: 'sl-scene-inner' },
          h('div', { className: 'sl-scene-head' },
            h('div', { className: 'sl-titlecard' },
              h('div', { className: 'sl-kicker' }, '今天在家'),
              h('h2', { className: 'sl-title' }, '它在家'),
            ),
            h('span', { className: 'sl-seal sl-seal-home', 'aria-hidden': 'true' }, '家'),
          ),
          h('div', { className: 'sl-scene-mid' }, notice),
          h('div', { className: 'sl-scene-foot' },
            h(SlDecor, { sl }),
            door,
            links.length ? h('div', { className: 'sl-home-links' }, links) : null,
          ),
        ),
      );
    }

    /* ───────────── 不在家：空家 + 信封 ───────────── */

    function SlAwayScene(props) {
      const p = props || {};
      const sl = p.sl || {};
      const pc = p.postcard || null;
      const dayN = sl.awayInfo && sl.awayInfo.day > 0 ? sl.awayInfo.day : sl.day;
      const left = Array.isArray(sl.basket) ? sl.basket.slice(0, SL_BASKET_LIMIT) : [];

      const mid = pc
        ? h('div', { className: 'sl-env-wrap' },
            h('button', {
              type: 'button', className: 'sl-envelope', 'data-sl-postcard': '1',
              'aria-label': '拆开途中寄来的明信片',
              onClick: () => p.onOpenPostcard && p.onOpenPostcard(),
            },
              h('span', { className: 'sl-env-flap', 'aria-hidden': 'true' }),
              h('span', { className: 'sl-env-stamp', 'aria-hidden': 'true' }, '寄'),
              h('span', { className: 'sl-env-postmark', 'aria-hidden': 'true' }, '途中'),
              h('span', { className: 'sl-env-city' }, pc.cityName ? '从 ' + slStr(pc.cityName) + ' 寄来' : '从路上寄来'),
              h('span', { className: 'sl-env-title' }, '途中寄来的明信片'),
              h('span', { className: 'sl-env-hint' }, '点开看看 →'),
            ),
          )
        : h('div', { className: 'sl-quiet-card', 'data-sl-postcard-empty': '1' },
            h('div', { className: 'sl-env-ghost', 'aria-hidden': 'true' }, '✉'),
            h('b', null, '路上还没有信'),
            h('p', null, '它大概正忙着看别的。'),
          );

      const leftNode = left.length
        ? h('div', { className: 'sl-away-left' },
            h('span', null, '门口还留着：'),
            left.map((b) => h('span', { key: slStr(b.key), className: 'sl-away-chip' }, slItemEmoji(b) + ' ' + (slStr(b.name) || '小东西'))),
          )
        : null;

      return h('div', { className: 'sl-scene sl-scene-away' },
        h(SlImg, { className: 'sl-scene-img', src: slSceneUrl('away'), alt: '', eager: true }),
        h('div', { className: 'sl-scene-veil', 'aria-hidden': 'true' }),
        h('div', { className: 'sl-scene-inner' },
          h('div', { className: 'sl-scene-head' },
            h('div', { className: 'sl-titlecard' },
              h('div', { className: 'sl-kicker' }, '它出门了'),
              h('h2', { className: 'sl-title' }, '它不在家'),
              dayN > 0 ? h('span', { className: 'sl-daytag' }, '出门第 ' + dayN + ' 天') : null,
            ),
            h('span', { className: 'sl-seal sl-seal-away', 'aria-hidden': 'true' }, '信'),
          ),
          h('div', { className: 'sl-scene-mid' }, mid),
          h('div', { className: 'sl-scene-foot' },
            h(SlDecor, { sl }),
            leftNode,
          ),
        ),
      );
    }

    /* ───────────── 归来：包裹 / 拆开后的故事 ───────────── */

    function SlReturnStory(props) {
      const p = props || {};
      const v = slStoryParts(p.ret);
      const ps = slPhotoStyle(v.photo);
      const peeks = slStoryPeeks(v);
      const expanded = p.expanded === true;
      const cards = [];

      if (v.friend) {
        cards.push(h('div', { key: 'friend', className: 'sl-card sl-card-friend', 'data-sl-friend': v.friend.id || '1' },
          h('div', { className: 'sl-card-kicker' }, '路上认识的'),
          h('div', { className: 'sl-card-row' },
            h(SlImg, {
              className: 'sl-avatar', src: slFriendSrc(v.friend), alt: v.friend.name,
              fallback: h('span', { className: 'sl-avatar-fallback', 'aria-hidden': 'true' }, slFriendEmoji(v.friend.id)),
            }),
            h('div', { className: 'sl-card-body' },
              h('b', { className: 'sl-card-name' }, v.friend.name),
              h('small', { className: 'sl-card-sub' }, [v.friend.role, v.friend.metBefore ? '之前见过' : '第一次见'].filter(Boolean).join(' · ')),
            ),
          ),
        ));
      }
      if (v.guest) {
        cards.push(h('div', { key: 'guest', className: 'sl-card sl-card-guest', 'data-sl-guest': v.guest.id || '1' },
          h('div', { className: 'sl-card-kicker' }, '同行的'),
          h('div', { className: 'sl-card-row' },
            h(SlImg, {
              className: 'sl-avatar', src: slFriendSrc(v.guest), alt: v.guest.name,
              fallback: h('span', { className: 'sl-avatar-fallback', 'aria-hidden': 'true' }, slFriendEmoji(v.guest.id)),
            }),
            h('div', { className: 'sl-card-body' },
              h('b', { className: 'sl-card-name' }, v.guest.name),
              v.guest.role ? h('small', { className: 'sl-card-sub' }, v.guest.role) : null,
            ),
          ),
          v.guest.line ? h('p', { className: 'sl-card-quote' }, '“' + v.guest.line + '”') : null,
        ));
      }
      if (v.keepsake) {
        cards.push(h('div', { key: 'keepsake', className: 'sl-card sl-card-keep', 'data-sl-keepsake': v.keepsake.id || '1' },
          h('div', { className: 'sl-card-kicker' }, '带回来的小东西'),
          h('div', { className: 'sl-card-row' },
            h(SlImg, {
              className: 'sl-keep-pic', src: slKeepsakeSrc(v.keepsake), alt: v.keepsake.name,
              fallback: h('span', { className: 'sl-keep-emoji', 'aria-hidden': 'true' }, slObjectEmoji(v.keepsake.id)),
            }),
            h('div', { className: 'sl-card-body' },
              h('b', { className: 'sl-card-name' }, v.keepsake.name, v.keepsake.isNew ? h('em', { className: 'sl-badge' }, '新') : null),
              v.keepsake.fromCity ? h('small', { className: 'sl-card-sub' }, '来自' + v.keepsake.fromCity) : null,
            ),
          ),
          v.keepsake.note ? h('p', { className: 'sl-card-note' }, v.keepsake.note) : null,
        ));
      }
      if (v.change) {
        cards.push(h('div', { key: 'change', className: 'sl-card sl-card-change', 'data-sl-change': '1' },
          h('div', { className: 'sl-card-kicker' }, '它的一点变化'),
          h('p', { className: 'sl-card-text' }, v.change.text),
        ));
      }
      if (v.promise) {
        cards.push(h('div', { key: 'promise', className: 'sl-card sl-card-promise', 'data-sl-promise': '1' },
          h('div', { className: 'sl-card-kicker' }, '它自己的小约定'),
          h('p', { className: 'sl-card-text' }, v.promise.text),
        ));
      }

      const photoNode = h('div', { className: 'sl-photo-wrap' },
        h('span', { className: 'sl-tape sl-tape-top', 'aria-hidden': 'true' }),
        h('div', { className: 'sl-photo', style: { transform: ps.transform } },
          h(SlImg, {
            className: 'sl-photo-img',
            src: v.photo.src,
            alt: v.photo.alt,
            eager: true,
            style: { filter: ps.filter },
            fallback: h('div', { className: 'sl-photo-fallback' },
              h('span', { 'aria-hidden': 'true' }, '🖼'),
              h('b', null, v.cityName || '路上'),
            ),
          }),
        ),
        h('div', { className: 'sl-photo-cap' },
          h('span', null, v.photo.caption || (v.cityName ? v.cityName + '的一眼' : '路上的一眼')),
          v.dateText ? h('em', null, v.dateText) : null,
        ),
      );

      // 默认只读：照片 + 完整题名 + 1 句（优先 note，缺省 lines[0]）+ 同伴/物件小图。
      // 其余短句、同行者台词、物件注脚、变化、约定都折叠到「翻开手账」之后。
      const title = slPlaceTitle(v.cityName, v.title);
      const leadNode = v.lead
        ? h('div', { className: 'sl-lead', 'data-sl-lead': v.leadFrom || 'line' },
            h('p', { className: 'sl-lead-text' }, v.lead),
            v.leadFrom === 'note' && v.noteSource === 'model'
              ? h('em', { className: 'sl-lead-tag' }, '它自己写的')
              : null,
          )
        : null;
      const peekNode = peeks.length
        ? h('div', { className: 'sl-peeks', 'data-sl-peeks': '1' }, peeks.map((peek) => h('span', {
            key: 'peek-' + peek.key, className: 'sl-peek', 'data-sl-peek': peek.key, title: peek.name,
          },
            h(SlImg, {
              className: 'sl-peek-pic', src: peek.src, alt: '',
              fallback: h('span', { className: 'sl-peek-emoji', 'aria-hidden': 'true' }, peek.emoji),
            }),
            h('span', { className: 'sl-peek-name' }, peek.name),
          )))
        : null;

      const mainNode = h('div', { className: 'sl-story-main' },
        h('h3', { className: 'sl-story-title' }, title),
        leadNode,
        peekNode,
      );

      const moreNode = expanded
        ? h('div', { className: 'sl-story-open', 'data-sl-story-open': '1' },
            v.moreLines.length
              ? h('div', { className: 'sl-lines' }, v.moreLines.map((line, i) => h('p', { key: 'line-' + i, className: 'sl-line' }, line)))
              : null,
            cards.length ? h('div', { className: 'sl-story-grid' }, cards) : null,
          )
        : null;

      const hasFoot = (p.moreCount || 0) > 0 || !!p.onHome || !!p.onToggle;
      return h('div', {
        className: 'sl-story' + (expanded ? ' sl-story-expanded' : ''),
        'data-sl-story': v.id || '1',
        'data-sl-expanded': expanded ? '1' : '0',
      },
        h('div', { className: 'sl-story-top' }, photoNode, mainNode),
        moreNode,
        hasFoot
          ? h('div', { className: 'sl-story-foot' },
              p.moreCount > 0 ? h('span', { className: 'sl-story-more' }, '还有 ' + p.moreCount + ' 份没拆。') : null,
              h('div', { className: 'sl-story-actions' },
                p.onToggle
                  ? h('button', {
                      type: 'button',
                      className: 'sl-btn sl-btn-soft sl-story-toggle',
                      'data-sl-action': 'story-more',
                      'aria-expanded': expanded ? 'true' : 'false',
                      onClick: () => p.onToggle(),
                    }, expanded ? '合上手账' : '翻开手账')
                  : null,
                p.onHome ? h('button', { type: 'button', className: 'sl-btn sl-btn-main', 'data-sl-action': 'home', onClick: () => p.onHome() }, slStr(p.homeLabel) || '回门口看看') : null,
              ),
            )
          : null,
      );
    }

    function SlReturnScene(props) {
      const p = props || {};
      const ret = p.ret || {};
      const v = slStoryParts(ret);
      const inner = p.opened
        ? h(SlReturnStory, {
            ret,
            expanded: p.expanded === true,
            onToggle: p.onToggle,
            onHome: p.onHome,
            moreCount: p.moreCount || 0,
          })
        : h('div', {
            className: 'sl-parcel' + (p.openingId ? ' sl-parcel-opening' : ''),
            'data-sl-parcel': '1',
            'data-sl-opening': p.openingId ? '1' : undefined,
          },
            h('div', { className: 'sl-parcel-box', 'aria-hidden': 'true' },
              h('span', { className: 'sl-parcel-box-mark' }, '回'),
              h('span', { className: 'sl-parcel-tag' }, '带回来'),
            ),
            h('div', { className: 'sl-parcel-info' },
              h('div', { className: 'sl-parcel-kicker' }, '它带回来的'),
              h('div', { className: 'sl-parcel-city' }, slPlaceTitle(v.cityName, v.title)),
              h('p', { className: 'sl-parcel-text' }, '东西已经替你收好了。'),
              h('div', { className: 'sl-parcel-actions' },
                h('button', {
                  type: 'button',
                  className: 'sl-btn sl-btn-main sl-btn-unpack',
                  'data-sl-action': 'unpack',
                  disabled: !!p.openingId,
                  onClick: () => p.onUnpack && p.onUnpack(ret),
                }, p.openingId ? '正在拆…' : '拆开看看'),
              ),
              p.moreCount > 0 ? h('small', { className: 'sl-parcel-more' }, '还有 ' + p.moreCount + ' 份没拆，一件一件慢慢看。') : null,
            ),
          );

      return h('div', { className: 'sl-scene sl-scene-return' },
        h(SlImg, { className: 'sl-scene-img', src: slSceneUrl('return'), alt: '', eager: true }),
        h('div', { className: 'sl-scene-veil', 'aria-hidden': 'true' }),
        h('div', { className: 'sl-scene-inner' },
          // 打开手账后隐藏重复的大标题卡；背景保留，「回门口看看」在故事页底部。
          p.opened
            ? null
            : h('div', { className: 'sl-scene-head' },
                h('div', { className: 'sl-titlecard' },
                  h('div', { className: 'sl-kicker' }, '到家了'),
                  h('h2', { className: 'sl-title' }, '它回来了'),
                ),
                h('span', { className: 'sl-seal sl-seal-return', 'aria-hidden': 'true' }, '回'),
              ),
          h('div', { className: 'sl-scene-mid' }, inner),
          h('div', { className: 'sl-scene-foot' }),
        ),
      );
    }

    /* ───────────── V4：旅行小院世界（舞台 + 鲨猪 + 热点 + 包裹/明信片 + 篮子浮层） ───────────── */

    function SlStageFallback(props) {
      const p = props || {};
      const bg = slStageBgSrc(p.place, p.cityPhoto);
      return h('div', { className: 'sl-stage-fallback', 'data-sl-stage-fallback': '1' },
        h(SlImg, {
          className: 'sl-stage-bg', src: bg, alt: '', eager: true,
          fallback: h('div', { className: 'sl-stage-bg-fallback', 'aria-hidden': 'true' }, '🏡'),
        }),
        h('canvas', { className: 'tg-art tg-stage-canvas', 'data-sl-stage-canvas': '1', 'aria-hidden': 'true' }),
        h('div', { className: 'sl-pig-fallback', 'data-sl-pig-fallback': '1', 'aria-hidden': 'true' }, '🐷'),
        h('div', { className: 'sl-world-hots', 'data-sl-world-hots': '1' }, p.children),
      );
    }

    /** 无 81d 时（单测/缺省）的 DOM 热点兜底：同时带 data-tg-hot 与 data-sl-hot。 */
    function SlHotFallback(props) {
      const p = props || {};
      return h('button', {
        type: 'button',
        className: 'tg-hot sl-hot-fallback ' + (p.cls || '') + (p.on ? ' sl-on' : ''),
        'data-tg-hot': p.id || '',
        'data-sl-hot': p.id || '',
        'aria-label': p.label,
        tabIndex: 0,
        style: { left: p.x + '%', top: p.y + '%', width: p.w + '%', height: p.h + '%', transform: 'translate(-50%, -50%)' },
        onClick: (ev) => { ev.preventDefault(); if (p.onClick) return p.onClick(ev); return undefined; },
      }, h('span', { className: 'tg-hot-tag' }, p.label));
    }

    /** 新贴片/背景热区：始终是真正的 DOM 按钮（可点、可聚焦、可自动截图），不是 Canvas 命中。 */
    function SlObjHot(props) {
      const p = props || {};
      const attrs = Object.assign({}, p.attrs || {});
      return h('button', Object.assign({
        type: 'button',
        className: 'sl-obj-hot sl-hot-' + p.id + (p.transparent ? ' sl-obj-ghost' : '') + (p.busy ? ' sl-obj-busy' : '') + (p.labelOn ? ' sl-obj-labelled' : ''),
        'data-tg-hot': p.id,
        'data-sl-hot': p.id,
        'data-sl-obj': p.id,
        'aria-label': p.label,
        title: p.label,
        disabled: !!p.disabled,
        style: { left: p.cx + '%', top: p.cy + '%', width: p.w + '%', height: p.h + '%', transform: 'translate(-50%, -50%)' },
        onClick: (ev) => { if (ev && ev.preventDefault) ev.preventDefault(); if (p.onClick) return p.onClick(ev); return undefined; },
      }, attrs),
        p.transparent ? null : h(SlImg, {
          className: 'sl-obj-art', src: p.src, alt: '',
          fallback: h('span', { className: 'sl-obj-emoji', 'aria-hidden': 'true' }, p.emoji || '📦'),
        }),
        h('span', { className: 'sl-obj-tag' }, p.tag || p.label),
      );
    }

    /** 门口篮子浮层：由 room 的 bag、yard 的 gate 或 HUD 小按钮打开；默认不铺在主页。 */
    function SlBasketSheet(props) {
      const p = props || {};
      const sl = p.sl || {};
      const bv = p.basketView || slBasketView(sl);
      const busy = !!p.busyKey;
      const close = () => { if (p.onClose) p.onClose(); };

      const slotNodes = bv.slots.map((b, i) => {
        if (!b) {
          return h('div', { key: 'empty-' + i, className: 'sl-slot sl-slot-empty', 'data-sl-slot': String(i) },
            h('span', { className: 'sl-slot-plus', 'aria-hidden': 'true' }, '＋'),
            h('span', { className: 'sl-slot-empty-text' }, '空着'),
          );
        }
        const name = slStr(b.name) || '小东西';
        return h('button', {
          key: 'slot-' + (b.key || i),
          type: 'button',
          className: 'sl-slot sl-slot-filled' + (p.busyKey === b.key ? ' sl-slot-busy' : ''),
          'data-sl-slot': String(i),
          'data-sl-key': slStr(b.key),
          disabled: busy,
          'aria-label': '把' + name + '从门口拿回来',
          title: '点一下拿回屋里',
          onClick: () => p.onBasketItem && p.onBasketItem(b),
        },
          h(SlImg, {
            className: 'sl-slot-pic', src: slItemSrc(b), alt: '',
            fallback: h('span', { className: 'sl-slot-emoji', 'aria-hidden': 'true' }, slItemEmoji(b)),
          }),
          h('span', { className: 'sl-slot-info' },
            h('b', { className: 'sl-slot-name' }, name),
            h('small', { className: 'sl-slot-from' }, b.fromCity ? '从' + slStr(b.fromCity) + '带回' : '点一下拿回来'),
          ),
          h('span', { className: 'sl-slot-x', 'aria-hidden': 'true' }, '×'),
        );
      });

      const offerNodes = bv.offerings.map(({ item, inBasket }) => {
        const key = slStr(item.key);
        const name = slStr(item.name) || '小东西';
        const fullBlock = bv.full && !inBasket;
        return h('button', {
          key: 'offer-' + key,
          type: 'button',
          className: 'sl-offer' + (inBasket ? ' sl-offer-in' : '') + (fullBlock ? ' sl-offer-full' : '') + (p.busyKey === key ? ' sl-offer-busy' : ''),
          'data-sl-key': key,
          'data-sl-in': inBasket ? '1' : '0',
          disabled: busy,
          'aria-pressed': inBasket ? 'true' : 'false',
          'aria-disabled': fullBlock ? 'true' : undefined,
          'aria-label': inBasket ? '把' + name + '拿回屋里' : '把' + name + '放到门口',
          title: inBasket ? '点一下拿回屋里' : (fullBlock ? '篮子满了，最多放两件' : '点一下放到门口'),
          onClick: () => p.onOffering && p.onOffering(item, inBasket),
        },
          h(SlImg, {
            className: 'sl-offer-pic', src: slItemSrc(item), alt: '',
            fallback: h('span', { className: 'sl-offer-emoji', 'aria-hidden': 'true' }, slItemEmoji(item)),
          }),
          h('span', { className: 'sl-offer-info' },
            h('b', { className: 'sl-offer-name' }, name),
            item.fromCity ? h('small', { className: 'sl-offer-from' }, '从' + slStr(item.fromCity) + '带回') : null,
          ),
          h('span', { className: 'sl-offer-mark' }, inBasket ? '✓ 在门口' : (fullBlock ? '满了' : '放门口')),
        );
      });

      const door = h('div', { className: 'sl-door' + (bv.full ? ' sl-door-full' : ''), 'data-sl-door': '1' },
        h('div', { className: 'sl-door-head' },
          h('div', { className: 'sl-door-title' },
            h('b', null, '门口的小篮子'),
            h('small', null, '最多两件 · 点一下放，点一下拿'),
          ),
          bv.full ? h('span', { className: 'sl-door-badge' }, '满') : null,
        ),
        h('div', { className: 'sl-slots' }, slotNodes),
        bv.full ? h('div', { className: 'sl-door-tip' }, '篮子满了，点篮子里的东西可以拿回来。') : null,
        h('div', { className: 'sl-offer-head' }, h('b', null, '可以放到门口的')),
        offerNodes.length
          ? h('div', { className: 'sl-offers' }, offerNodes)
          : h('div', { className: 'sl-quiet' }, '门口还没有能放的东西。'),
      );

      return h('div', {
        className: 'sl-veil sl-basket-veil',
        'data-sl-overlay': 'basket',
        'data-sl-basket': '1',
        role: 'dialog',
        'aria-label': '门口的小篮子',
        onClick: (ev) => { if (ev.target === ev.currentTarget) close(); },
      },
        h('div', { className: 'sl-basket-sheet' },
          h('button', { type: 'button', className: 'sl-veil-close', 'data-sl-action': 'basket-close', 'aria-label': '合上篮子', onClick: close }, '×'),
          door,
          h('div', { className: 'sl-basket-foot' },
            h('button', { type: 'button', className: 'sl-btn sl-btn-soft', onClick: close }, '合上篮子'),
          ),
        ),
      );
    }

    function SlWorld(props) {
      const p = props || {};
      const sl = p.sl || {};
      const worldMode = p.worldMode || 'home';
      const place = p.place || 'room';
      const pending = p.pendingRet || null;
      const postcard = p.postcard || null;
      const away = worldMode === 'away';
      const pendingId = pending && pending.id != null ? String(pending.id) : '';
      const cityPhoto = slPostcardPhoto(postcard);

      const [hover, setHover] = React.useState('');
      const [pigAction, setPigAction] = React.useState('idle');
      const [pigSay, setPigSay] = React.useState(() => slWorldDefaultSay(worldMode, place, pending));
      const [pigSeq, setPigSeq] = React.useState(0);
      const pigTimer = React.useRef(0);
      const pigIdx = React.useRef(0);

      const clearPigTimer = () => {
        if (pigTimer.current) {
          try { window.clearTimeout(pigTimer.current); } catch (err) { /* ignore */ }
          pigTimer.current = 0;
        }
      };

      // 场景/未读状态变化：回到 idle，短句换成对应场景的默认句。
      React.useEffect(() => {
        clearPigTimer();
        pigIdx.current = 0;
        setPigAction('idle');
        setPigSay(slWorldDefaultSay(worldMode, place, pending));
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [worldMode, place, pendingId]);

      React.useEffect(() => () => { clearPigTimer(); }, []);

      const playPig = (action, text) => {
        clearPigTimer();
        const act = slStr(action) || 'react';
        const line = slStr(text).slice(0, 26) || slWorldDefaultSay(worldMode, place, pending);
        setPigAction(act);
        setPigSay(line);
        setPigSeq((n) => n + 1);
        pigTimer.current = window.setTimeout(() => {
          pigTimer.current = 0;
          setPigAction('idle');
        }, 1600);
      };

      const touchPig = () => {
        const list = slPigCycle(worldMode, place);
        const it = list[pigIdx.current % list.length] || list[0];
        pigIdx.current += 1;
        playPig(it.action, it.say);
      };

      const handleHot = (id) => {
        const key = slStr(id);
        if (!key) return;
        if (key === 'shark') { touchPig(); return; }
        if (key === 'door') {
          if (!away) { const next = place === 'room' ? 'yard' : 'room'; if (p.onPlace) p.onPlace(next); }
          return;
        }
        if (key === 'map') { if (p.onMap) p.onMap(); return; }
        if (key === 'photo') { if (p.onMemory) p.onMemory(); return; }
        if (key === 'bag' || key === 'gate') { if (p.onBasket) p.onBasket(); return; }
        if (key === 'passport' || key === 'postbox') { if (p.onPost) p.onPost(); return; }
        if (key === 'pond') { playPig('lookup', '池塘里有一条慢吞吞的鱼。'); return; }
        if (key === 'tree') { playPig('hop', '叶子沙沙响，像在打招呼。'); return; }
        if (key === 'clover') { playPig('hop', '采了一把三叶草，放进口袋。'); return; }
        if (key === 'window') { playPig('lookup', '窗外的树，一排排往后跑。'); return; }
        if (key === 'view') { playPig('celebrate', '这里的风，和家里不一样。'); return; }
        if (key === 'postcard') { if (p.onPostcard) p.onPostcard(); return; }
        if (key === 'parcel') { if (p.onParcel && pending) return p.onParcel(pending); return; }
      };

      // 画布命中（标准物件/鲨猪/火车信窗）与 DOM TgHot 按钮走同一个处理函数。
      const handleStageActivate = (id) => {
        if (!id) return;
        if (id === 'envelope') { handleHot('window'); return; }
        handleHot(id);
      };

      const defs = [];
      if (worldMode === 'home' || worldMode === 'return') {
        if (place === 'room') {
          defs.push({ id: 'door', label: '去院子' });
          defs.push({ id: 'map', label: '摊开地图' });
          defs.push({ id: 'photo', label: '照片墙' });
          defs.push({ id: 'bag', label: '篮子' });
          defs.push({ id: 'passport', label: '去邮局' });
        } else {
          defs.push({ id: 'door', label: '回屋' });
          defs.push({ id: 'gate', label: '院门' });
          defs.push({ id: 'pond', label: '看看池塘' });
          defs.push({ id: 'tree', label: '看看树' });
          defs.push({ id: 'postbox', label: '小邮筒，去邮局', tag: '小邮筒', obj: true, kind: 'postbox' });
          defs.push({ id: 'clover', label: '三叶草，采一把', tag: '三叶草', obj: true, kind: 'clover' });
        }
      } else if (place === 'train') {
        defs.push({ id: 'window', label: '看看窗外' });
      } else if (place === 'city') {
        defs.push({ id: 'view', label: '看看风景', obj: true, kind: 'view' });
        defs.push({ id: 'postcard', label: '看明信片', obj: true, kind: 'postcard' });
      }
      defs.push({ id: 'shark', label: '摸摸鲨猪' });
      if (pending && place === 'room') defs.push({ id: 'parcel', label: '拆开包裹', obj: true, kind: 'parcel' });

      const standard = defs.filter((d) => !d.obj);
      const custom = defs.filter((d) => d.obj);
      const stageActive = standard.filter((d) => d.id !== 'window').map((d) => d.id).concat(
        place === 'train' ? ['envelope'] : [],
        ['shark'],
      );

      const hasTgHot = typeof TgHot === 'function';
      const hotNodes = standard.map((d) => {
        const box = slHotBox(place, d.id);
        const hotProps = {
          key: d.id,
          id: d.id,
          label: d.label,
          cls: 'sl-hot sl-hot-' + d.id + (d.id === 'shark' ? ' sl-hot-shark' : ''),
          x: box.cx,
          y: box.cy,
          w: Math.max(5, box.w),
          h: Math.max(5, box.h),
          on: hover === d.id,
          onHot: (id) => setHover(slStr(id)),
          onClick: () => handleHot(d.id),
        };
        return hasTgHot ? h(TgHot, hotProps) : h(SlHotFallback, hotProps);
      });

      const objNodes = custom.map((d) => {
        const box = slHotBox(place, d.id);
        if (d.kind === 'parcel') {
          return h(SlObjHot, {
            key: d.id, id: d.id, label: '拆开包裹', tag: '包裹', labelOn: true,
            cx: box.cx, cy: box.cy, w: box.w, h: box.h,
            src: slParcelSrc(), emoji: '📦',
            busy: !!p.parcelBusy, disabled: !!p.parcelBusy,
            attrs: { 'data-sl-parcel': '1', 'data-sl-return': pendingId, 'aria-busy': p.parcelBusy ? 'true' : undefined },
            onClick: () => handleHot('parcel'),
          });
        }
        if (d.kind === 'clover') {
          return h(SlObjHot, {
            key: d.id, id: d.id, label: '三叶草，采一把', tag: '三叶草', labelOn: true,
            cx: box.cx, cy: box.cy, w: box.w, h: box.h,
            src: slCloverSrc(), emoji: '🍀',
            attrs: { 'data-sl-clover': '1' },
            onClick: () => handleHot('clover'),
          });
        }
        if (d.kind === 'postbox') {
          return h(SlObjHot, {
            key: d.id, id: d.id, label: '小邮筒，去邮局', tag: '小邮筒', labelOn: true,
            cx: box.cx, cy: box.cy, w: box.w, h: box.h,
            src: slPostboxSrc(), emoji: '📮',
            attrs: { 'data-sl-postbox': '1' },
            onClick: () => handleHot('postbox'),
          });
        }
        if (d.kind === 'postcard') {
          return h(SlObjHot, {
            key: d.id, id: d.id, label: '看明信片', tag: '明信片', labelOn: true,
            cx: box.cx, cy: box.cy, w: box.w, h: box.h,
            src: cityPhoto, emoji: '✉',
            attrs: { 'data-sl-postcard': '1' },
            onClick: () => handleHot('postcard'),
          });
        }
        return h(SlObjHot, {
          key: d.id, id: d.id, label: '看看风景', tag: '看风景', transparent: true,
          cx: box.cx, cy: box.cy, w: box.w, h: box.h,
          onClick: () => handleHot('view'),
        });
      });

      const placeLabel = slWorldPlaceLabel(worldMode, place, postcard);
      // 玄关小架子只在家（小屋/小院）；火车与城市舞台不搬玄关。
      const decorNodes = worldMode === 'away' ? [] : slDecorItems(sl);
      const stageChildren = hotNodes;
      const stageNode = typeof TgStage === 'function'
        ? h(TgStage, {
            place,
            cityPhoto: place === 'city' ? cityPhoto : '',
            apples: 0,
            active: stageActive,
            action: pigAction,
            actionKey: pigSeq,
            onHot: (id) => setHover(slStr(id)),
            onActivate: handleStageActivate,
          }, stageChildren)
        : h(SlStageFallback, { place, cityPhoto: place === 'city' ? cityPhoto : '' }, stageChildren);

      const stateKey = worldMode === 'return'
        ? (pending && place === 'room' ? 'return-parcel' : 'return-' + place)
        : worldMode + '-' + place;

      return h('div', {
        className: 'sl-world sl-world-' + worldMode + ' sl-place-' + place,
        'data-sl-world': worldMode,
        'data-sl-place': place,
        'data-sl-state': stateKey,
        'data-sl-pig': '1',
        'data-sl-pig-action': pigAction,
      },
        h('div', { className: 'sl-world-top' },
          h('div', { className: 'sl-world-say', 'data-sl-world-say': '1', 'aria-live': 'polite' },
            h('i', { className: 'sl-world-dot', 'aria-hidden': 'true' }),
            h('span', null, pigSay),
          ),
          h('span', { className: 'sl-world-chip', 'data-sl-world-place': '1' }, placeLabel),
        ),
        h('div', { className: 'sl-world-stage', 'data-sl-stage': '1' },
          stageNode,
          decorNodes.length
            ? h('div', { className: 'sl-world-decor' },
                h('span', { className: 'sl-world-decor-label' }, '玄关'),
                h(SlDecor, { sl }),
              )
            : null,
          h('div', { className: 'sl-world-objs' }, objNodes),
        ),
        h('div', { className: 'sl-world-tools' },
          (!away)
            ? h('button', {
                type: 'button', className: 'sl-world-tool', 'data-sl-action': 'open-basket', 'aria-label': '打开门口的小篮子',
                onClick: () => { if (p.onBasket) p.onBasket(); },
              }, h('span', { 'aria-hidden': 'true' }, '🧺'), h('span', null, '篮子'))
            : null,
          h('span', { className: 'sl-world-tip' }, away
            ? (place === 'train' ? '点一点它，或看看窗外。' : '点一点它，或看看明信片。')
            : '点一点场景里的东西。'),
        ),
      );
    }

    /* ───────────── 途中明信片（弹层） ───────────── */

    function SlPostcard(props) {
      const p = props || {};
      const pc = p.postcard || {};
      const cityName = slStr(pc.cityName);
      const src = slPostcardPhoto(pc);
      const dateText = slDate(pc.at);
      const close = () => p.onClose && p.onClose();
      return h('div', {
        className: 'sl-veil sl-postcard-veil', 'data-sl-overlay': 'postcard', role: 'dialog', 'aria-label': '途中寄来的明信片',
        onClick: (ev) => { if (ev.target === ev.currentTarget) close(); },
      },
        h('div', { className: 'sl-postcard' },
          h('span', { className: 'sl-tape sl-tape-top', 'aria-hidden': 'true' }),
          h('button', { type: 'button', className: 'sl-veil-close', 'aria-label': '合上明信片', onClick: close }, '×'),
          h('div', { className: 'sl-postcard-photo' },
            h(SlImg, {
              className: 'sl-postcard-img', src, alt: (cityName || '路上') + '的风景', eager: true,
              fallback: h('div', { className: 'sl-postcard-noimg' },
                h('span', { 'aria-hidden': 'true' }, '🖼'),
                h('b', null, cityName || '路上'),
              ),
            }),
            h('span', { className: 'sl-postcard-stamp', 'aria-hidden': 'true' }, '途中'),
          ),
          h('div', { className: 'sl-postcard-body' },
            h('div', { className: 'sl-postcard-kicker' }, '途中寄来的明信片'),
            h('div', { className: 'sl-postcard-head' },
              h('b', { className: 'sl-postcard-city' }, cityName || '路上'),
              dateText ? h('small', null, dateText) : null,
            ),
            h('p', { className: 'sl-postcard-text' }, slStr(pc.text) || '它没写什么，只寄来一张照片。'),
            slStr(pc.caption) ? h('p', { className: 'sl-postcard-cap' }, slStr(pc.caption)) : null,
            h('div', { className: 'sl-postcard-foot' },
              h('span', { className: 'sl-postcard-sign' }, '—— 它'),
              h('button', { type: 'button', className: 'sl-btn sl-btn-soft', 'data-sl-postcard-close': '1', onClick: close }, '合上明信片'),
            ),
          ),
        ),
      );
    }

    /* ───────────── 记忆相册 ───────────── */

    function SlAlbum(props) {
      const p = props || {};
      const sl = p.sl || {};
      const list = slAlbumReturns(sl);
      const memRet = p.memId ? slFindReturn(sl, p.memId) : null;

      if (memRet) {
        return h('div', { className: 'sl-page sl-album-page' },
          h('div', { className: 'sl-page-head sl-page-head-row' },
            h('button', { type: 'button', className: 'sl-back', onClick: () => p.onBack && p.onBack() }, '← 回到相册'),
            h('div', { className: 'sl-page-titles' }, h('h3', null, '记忆相册')),
          ),
          h(SlReturnStory, { ret: memRet, expanded: p.storyOpen === true, onToggle: p.onToggleStory, moreCount: 0 }),
        );
      }

      return h('div', { className: 'sl-page' },
        h('div', { className: 'sl-page-head' }, h('h3', null, '记忆相册')),
        list.length
          ? h('div', { className: 'sl-album' }, list.map((r) => {
              const v = slStoryParts(r);
              const unseen = r && r.seen === false;
              const title = slPlaceTitle(v.cityName, v.title);
              return h('button', {
                key: v.id || 'return',
                type: 'button',
                className: 'sl-album-card' + (unseen ? ' sl-album-unseen' : ''),
                'data-sl-return': v.id,
                'aria-label': '翻开' + title,
                title: '翻开这一页',
                onClick: () => p.onOpen && p.onOpen(r),
              },
                h('span', { className: 'sl-tape sl-tape-mini', 'aria-hidden': 'true' }),
                h('span', { className: 'sl-album-photo' },
                  h(SlImg, {
                    className: 'sl-album-img', src: v.photo.src, alt: v.photo.alt,
                    fallback: h('span', { className: 'sl-album-fallback', 'aria-hidden': 'true' }, '🖼'),
                  }),
                  unseen ? h('span', { className: 'sl-album-new' }, '还没拆') : null,
                ),
                h('span', { className: 'sl-album-info' },
                  h('b', { className: 'sl-album-title' }, title),
                  v.dateText ? h('small', { className: 'sl-album-sub' }, v.dateText) : null,
                ),
              );
            }))
          : h('div', { className: 'sl-empty' },
              h('div', { className: 'sl-empty-art', 'aria-hidden': 'true' }, '📷'),
              h('b', null, '相册还是空的'),
              h('p', null, '等它回来，第一张照片就会贴上来。'),
            ),
      );
    }

    /* ───────────── 它去过的地方（地图） ───────────── */

    function SlMap(props) {
      const p = props || {};
      const sl = p.sl || {};
      const visited = Array.isArray(sl.visited) ? sl.visited.filter((c) => c && c.id != null) : [];
      const pins = slVisitedPins(visited);
      const active = visited.find((c) => String(c.id) === String(p.mapSel || '')) || visited[0] || null;
      const activeId = active ? String(active.id) : '';

      const pinNodes = pins.map((pin) => {
        const c = pin.item;
        const on = String(c.id) === activeId;
        return h('button', {
          key: 'pin-' + String(c.id),
          type: 'button',
          className: 'sl-pin' + (on ? ' sl-on' : ''),
          style: { left: pin.left, top: pin.top },
          'data-sl-visit': String(c.id),
          'aria-label': '它去过的' + (slStr(c.name) || '地方'),
          title: slStr(c.name) || '它去过的地方',
          onClick: () => p.onSelect && p.onSelect(String(c.id)),
        },
          h('span', { className: 'sl-pin-dot', 'aria-hidden': 'true' }),
          h('span', { className: 'sl-pin-name' }, slStr(c.name) || '地方'),
        );
      });

      const activeNode = active
        ? h('div', { className: 'sl-visit-card', 'data-sl-visit-card': activeId },
            h('div', { className: 'sl-visit-main' },
              h('b', { className: 'sl-visit-name' }, slStr(active.name) || '一个地方'),
              h('small', { className: 'sl-visit-sub' }, [
                slStr(active.country),
                slNum(active.visits, 0) > 0 ? '去过 ' + Math.floor(slNum(active.visits, 0)) + ' 次' : '',
                slDate(active.lastAt) ? '上次去 ' + slDate(active.lastAt) : '',
              ].filter(Boolean).join(' · ')),
            ),
            visited.length > 1
              ? h('div', { className: 'sl-visit-list' }, visited.map((c) => h('button', {
                  key: 'chip-' + String(c.id),
                  type: 'button',
                  className: 'sl-visit-chip' + (String(c.id) === activeId ? ' sl-on' : ''),
                  'data-sl-visit': String(c.id),
                  onClick: () => p.onSelect && p.onSelect(String(c.id)),
                }, slStr(c.name) || '地方')))
              : null,
          )
        : null;

      return h('div', { className: 'sl-page' },
        h('div', { className: 'sl-page-head' }, h('h3', null, '它去过的地方')),
        h('div', { className: 'sl-map-wrap' },
          h('div', { className: 'sl-map' },
            h(SlImg, { className: 'sl-map-bg', src: API + '/travel/art/map-world.jpg', alt: '它走过的世界地图', eager: true }),
            h('div', { className: 'sl-map-veil', 'aria-hidden': 'true' }),
            pinNodes,
            !visited.length
              ? h('div', { className: 'sl-map-empty' },
                  h('b', null, '地图还空着'),
                  h('small', null, '它去过的地方，会在这里插上小图钉。'),
                )
              : null,
          ),
          activeNode,
        ),
      );
    }

    /* ───────────── 物件架 ───────────── */

    function SlShelf(props) {
      const p = props || {};
      const sl = p.sl || {};
      const keepsakes = Array.isArray(sl.keepsakes) ? sl.keepsakes.filter((k) => k && k.id != null) : [];
      const placed = Array.isArray(p.shelfItems) ? p.shelfItems : slShelfItems(sl);
      const placedIds = {};
      placed.forEach((k) => { placedIds[String(k.id)] = true; });
      const busy = !!p.shelfBusy;

      const board = placed.length
        ? placed.map((k) => {
            const name = slStr(k.name) || '小东西';
            return h('div', { key: 'shelf-' + String(k.id), className: 'sl-shelf-item', title: name },
              h(SlImg, {
                className: 'sl-shelf-pic', src: slKeepsakeSrc(k), alt: name,
                fallback: h('span', { className: 'sl-shelf-emoji', 'aria-hidden': 'true' }, slObjectEmoji(k.id)),
              }),
              h('span', { className: 'sl-shelf-name' }, name),
            );
          })
        : h('span', { className: 'sl-shelf-empty' }, '架子还空着。');

      const keepNodes = keepsakes.map((k) => {
        const id = String(k.id);
        const on = !!placedIds[id];
        const name = slStr(k.name) || '小东西';
        const sub = [slStr(k.fromCity), slStr(k.note)].filter(Boolean).join(' · ');
        return h('div', { key: 'keep-' + id, className: 'sl-keep' + (on ? ' sl-on' : ''), 'data-sl-keep': id },
          h('div', { className: 'sl-keep-pic' },
            h(SlImg, {
              className: 'sl-keep-img', src: slKeepsakeSrc(k), alt: name,
              fallback: h('span', { className: 'sl-keep-emoji', 'aria-hidden': 'true' }, slObjectEmoji(k.id)),
            }),
          ),
          h('div', { className: 'sl-keep-info' },
            h('b', { className: 'sl-keep-name' }, name, on ? h('em', { className: 'sl-badge sl-badge-soft' }, '在架上') : null),
            sub ? h('small', { className: 'sl-keep-note' }, sub) : null,
          ),
          h('button', {
            type: 'button',
            className: 'sl-btn sl-btn-soft' + (on ? ' sl-on' : ''),
            'data-sl-shelf': id,
            disabled: busy,
            'aria-label': on ? '把' + name + '收回' : '把' + name + '摆出来',
            onClick: () => p.onShelf && p.onShelf(k),
          }, p.shelfBusy === id ? '…' : (on ? '收回' : '摆出来')),
        );
      });

      return h('div', { className: 'sl-page' },
        h('div', { className: 'sl-page-head' }, h('h3', null, '物件架')),
        h('div', { className: 'sl-shelf', 'data-sl-shelf-board': '1' },
          h('div', { className: 'sl-shelf-board' }, board),
          h('div', { className: 'sl-shelf-ledge', 'aria-hidden': 'true' }),
        ),
        h('div', { className: 'sl-shelf-count' },
          h('span', null, '已经摆出来 ' + placed.length + ' 件'),
          h('small', null, '最多六件'),
        ),
        keepsakes.length
          ? h('div', { className: 'sl-keeps' }, keepNodes)
          : h('div', { className: 'sl-empty' },
              h('div', { className: 'sl-empty-art', 'aria-hidden': 'true' }, '🧸'),
              h('b', null, '还没有带回来的小东西'),
              h('p', null, '等它回来，架子上就会有第一件。'),
            ),
      );
    }

    /* ───────────── 旅行邮局（抽卡 / 邮册 / 规则） ───────────── */

    function SlPost(props) {
      const p = props || {};
      const g = p.gacha || normalizeGacha(null);
      const busy = slStr(p.busy);
      const rules = g.rules || slDefaultGachaRules();
      const empty = !g.exists || !Array.isArray(g.catalog) || !g.catalog.length;
      const stamps = Math.max(0, Math.floor(slNum(g.stamps, 0)));
      const canOne = stamps >= rules.costs.single;
      const canTen = stamps >= rules.costs.ten;
      const short = !canOne || !canTen;
      const pity = slGachaPity(g);
      const featured = g.featured || null;
      const rv = slGachaRulesView(rules);
      const total = Array.isArray(g.catalog) ? g.catalog.length : 0;
      const ownedCount = Math.min(total, Math.max(0, Math.floor(slNum(g.ownedCount, 0))));
      const beginnerText = slBeginnerHint(g);
      const head = h('div', { className: 'sl-post-head' },
        h('div', { className: 'sl-post-heading' },
          h('span', { className: 'sl-post-ico', 'aria-hidden': 'true' }, '📮'),
          h('h3', { className: 'sl-post-title' }, '旅行邮局'),
        ),
        empty ? null : h('div', { className: 'sl-post-head-right' },
          h('span', { className: 'sl-post-progress', 'data-sl-post-progress': '1' }, '邮册 ' + ownedCount + ' / ' + total),
          h('span', { className: 'sl-post-stamps', 'data-sl-stamps': String(stamps) }, '邮票 ' + stamps),
        ),
      );

      if (empty) {
        return h('div', { className: 'sl-page sl-post', 'data-sl-post': 'empty' },
          head,
          h('div', { className: 'sl-empty', 'data-sl-post-empty': '1' },
            h('div', { className: 'sl-empty-art', 'aria-hidden': 'true' }, '📮'),
            h('b', null, '邮局还没开门'),
            h('p', null, '等它回来，这里会有新的远方。'),
          ),
        );
      }

      const featureSub = featured ? slStr(featured.sub) : '';
      const featureLine = featured ? slStr(featured.line) : '';
      const hero = h('div', { className: 'sl-post-hero', 'data-sl-featured': featured ? featured.id : '' },
        h(SlImg, {
          className: 'sl-post-hero-img',
          src: slPostSceneUrl(),
          fallbackSrc: slSceneUrl('return'),
          alt: '',
          eager: true,
        }),
        h('div', { className: 'sl-post-hero-veil', 'aria-hidden': 'true' }),
        h('div', { className: 'sl-post-hero-body' },
          h('div', { className: 'sl-post-hero-main' },
            h('span', { className: 'sl-post-badge' }, '本期远方'),
            h('b', { className: 'sl-post-feature-name' }, featured ? featured.name : '远方'),
            featureSub ? h('small', { className: 'sl-post-feature-sub' }, featureSub) : null,
            featureLine ? h('p', { className: 'sl-post-feature-line' }, featureLine) : null,
          ),
          h('div', { className: 'sl-post-feature-card' },
            h(SlImg, {
              className: 'sl-post-feature-img',
              src: featured ? slCardImgSrc(featured) : '',
              alt: featured ? featured.name : '',
              eager: true,
              fallback: h('span', { className: 'sl-post-feature-emoji', 'aria-hidden': 'true' }, featured ? slCardEmoji(featured) : '🌍'),
            }),
            h('span', { className: 'sl-post-feature-rar' }, featured ? slRarityKey(featured.rarity) : 'SSR'),
          ),
        ),
      );

      const actions = h('div', { className: 'sl-post-actions' },
        h('button', {
          type: 'button',
          className: 'sl-btn sl-btn-soft sl-post-btn',
          'data-sl-action': 'gacha-one',
          disabled: !!busy || !canOne,
          onClick: () => p.onDraw && p.onDraw(1),
        }, busy ? '正在投递…' : '单抽 · ' + rules.costs.single + ' 邮票'),
        h('button', {
          type: 'button',
          className: 'sl-btn sl-btn-main sl-post-btn',
          'data-sl-action': 'gacha-ten',
          disabled: !!busy || !canTen,
          onClick: () => p.onDraw && p.onDraw(10),
        }, busy ? '正在投递…' : '十连 · ' + rules.costs.ten + ' 邮票'),
      );

      const shortNode = short
        ? h('div', { className: 'sl-post-short', 'data-sl-post-short': '1' }, slPostShortText(rules))
        : null;
      const beginnerNode = beginnerText
        ? h('div', { className: 'sl-post-beginner', 'data-sl-beginner': '1' }, beginnerText)
        : null;

      const pityNode = h('div', { className: 'sl-pity', 'data-sl-pity': '1' },
        h('div', { className: 'sl-pity-item', 'data-sl-pity-row': 'sr' },
          h('div', { className: 'sl-pity-top' },
            h('span', { className: 'sl-pity-label' }, 'SR+ 保底'),
            h('span', { className: 'sl-pity-num' }, pity.sr.value),
            h('span', { className: 'sl-pity-hint' }, pity.sr.hint),
          ),
          h('div', { className: 'sl-pity-bar', 'aria-hidden': 'true' }, h('i', { style: { width: pity.sr.pct } })),
        ),
        h('div', { className: 'sl-pity-item', 'data-sl-pity-row': 'ssr' },
          h('div', { className: 'sl-pity-top' },
            h('span', { className: 'sl-pity-label' }, 'SSR 保底'),
            h('span', { className: 'sl-pity-num' }, pity.ssr.value),
            h('span', { className: 'sl-pity-hint' }, pity.ssr.hint),
          ),
          h('div', { className: 'sl-pity-bar', 'aria-hidden': 'true' }, h('i', { style: { width: pity.ssr.pct } })),
        ),
        h('span', {
          className: 'sl-guarantee' + (pity.guarantee ? ' sl-on' : ''),
          'data-sl-guarantee': pity.guarantee ? 'on' : 'off',
        }, pity.guaranteeText),
      );

      const links = h('div', { className: 'sl-post-links' },
        h('button', {
          type: 'button', className: 'sl-btn sl-btn-soft',
          'data-sl-action': 'post-album',
          onClick: () => p.onAlbum && p.onAlbum(),
        }, '邮册'),
        h('button', {
          type: 'button',
          className: 'sl-btn sl-btn-soft' + (p.rulesOpen ? ' sl-on' : ''),
          'data-sl-action': 'post-rules',
          'aria-expanded': p.rulesOpen ? 'true' : 'false',
          onClick: () => p.onRules && p.onRules(),
        }, p.rulesOpen ? '收起规则' : '规则'),
      );

      const rulesNode = p.rulesOpen
        ? h('div', { className: 'sl-post-rules', 'data-sl-rules': '1' },
            h('div', { className: 'sl-rules-card' },
              h('div', { className: 'sl-rules-row' }, h('span', { className: 'sl-rules-k' }, '概率'), h('span', { className: 'sl-rules-v' }, rv.rates)),
              h('div', { className: 'sl-rules-row' }, h('span', { className: 'sl-rules-k' }, '邮票'), h('span', { className: 'sl-rules-v' }, rv.costs)),
              h('div', { className: 'sl-rules-row' }, h('span', { className: 'sl-rules-k' }, 'SR+ 保底'), h('span', { className: 'sl-rules-v' }, rv.sr)),
              h('div', { className: 'sl-rules-row' }, h('span', { className: 'sl-rules-k' }, 'SSR 保底'), h('span', { className: 'sl-rules-v' }, rv.ssr)),
              rv.beginner ? h('div', { className: 'sl-rules-row sl-rules-row-beginner' }, h('span', { className: 'sl-rules-v' }, rv.beginner)) : null,
              h('div', { className: 'sl-rules-row' }, h('span', { className: 'sl-rules-k' }, '当期'), h('span', { className: 'sl-rules-v' }, rv.featured)),
              h('div', { className: 'sl-rules-row' }, h('span', { className: 'sl-rules-k' }, '重复卡'), h('span', { className: 'sl-rules-v' }, rv.dup)),
              h('div', { className: 'sl-rules-row' }, h('span', { className: 'sl-rules-k' }, '邮票来源'), h('span', { className: 'sl-rules-v' }, rv.trip)),
            ),
          )
        : null;

      return h('div', { className: 'sl-page sl-post', 'data-sl-post': 'ready' },
        head,
        hero,
        actions,
        shortNode,
        beginnerNode,
        pityNode,
        links,
        rulesNode,
      );
    }

    /* ───────────── 拆信翻牌（V3.2） ───────────── */

    function SlGachaResult(props) {
      const p = props || {};
      const result = p.result || {};
      const cards = Array.isArray(result.cards) ? result.cards : [];
      const sum = slGachaPullSummary(result.pull, result.stamps);
      const single = sum.single || cards.length === 1;
      const aura = slGachaAura(cards);
      const rules = p.rules || slDefaultGachaRules();
      const balance = Math.max(0, Math.floor(slNum(p.balance, sum.stampsAfter)));
      const againCount = Number(result.count) === 10 ? 10 : 1;
      const againCost = againCount === 10 ? rules.costs.ten : rules.costs.single;
      const canAgain = balance >= againCost;
      const againBusy = !!p.againBusy;
      // 仪式阶段：seal（封信，必须手动拆）→ cards（卡背逐张翻）；全部翻开后仍留在 cards，并加 done。
      const [phase, setPhase] = React.useState('seal');
      const [revealed, setRevealed] = React.useState({});
      // 结果对象变化（再抽/新一次）时重置；父组件同时用 key 重挂载，首帧即 seal。
      React.useEffect(() => {
        setPhase('seal');
        setRevealed({});
      }, [p.result]);
      const close = () => p.onClose && p.onClose();
      const openSeal = () => {
        setRevealed({});
        setPhase('cards');
      };
      const flip = (index) => {
        setRevealed((old) => {
          if (old && old[index]) return old;
          return Object.assign({}, old, { [index]: true });
        });
      };
      const flipAll = () => {
        const next = {};
        cards.forEach((_, i) => { next[i] = true; });
        setRevealed(next);
      };
      const revealedCount = cards.reduce((n, _, i) => n + (revealed && revealed[i] ? 1 : 0), 0);
      const done = cards.length > 0 && revealedCount >= cards.length;
      const again = () => {
        if (againBusy || !canAgain) return;
        if (p.onAgain) return p.onAgain(againCount);
      };

      const closeButton = h('button', {
        type: 'button', className: 'sl-veil-close', 'data-sl-action': 'pull-close', 'aria-label': '收下', onClick: close,
      }, '×');

      const overlayProps = {
        className: 'sl-veil sl-gacha-veil sl-aura-' + aura + (done ? ' sl-done' : ''),
        'data-sl-overlay': 'gacha',
        'data-sl-phase': phase,
        'data-sl-aura': aura,
        'data-sl-done': done ? '1' : '0',
        role: 'dialog',
        'aria-label': '旅行邮局抽卡结果',
        onClick: (ev) => { if (ev.target === ev.currentTarget) close(); },
      };
      const sheetClass = 'sl-gacha-sheet sl-ritual-sheet ' + (single ? 'sl-single' : 'sl-ten')
        + ' sl-aura-' + aura + (done ? ' sl-done' : '');

      if (phase === 'seal') {
        return h('div', overlayProps,
          h('div', { className: sheetClass, 'data-sl-gacha-sheet': single ? 'single' : 'ten' },
            closeButton,
            h('div', { className: 'sl-seal-stage' },
              h('div', { className: 'sl-seal-glow', 'aria-hidden': 'true' }),
              h('button', {
                type: 'button',
                className: 'sl-seal-btn',
                'data-sl-action': 'pull-seal',
                'aria-label': '拆开这封信',
                onClick: openSeal,
              },
                h(SlImg, {
                  className: 'sl-seal-img',
                  src: slSealImgSrc(),
                  alt: '',
                  fallback: h('span', { className: 'sl-seal-fallback', 'aria-hidden': 'true' },
                    h('span', { className: 'sl-seal-flap' }),
                    h('span', { className: 'sl-seal-wax' }),
                  ),
                }),
                h('span', { className: 'sl-seal-hint' }, '轻点，拆开这封信'),
              ),
            ),
          ),
        );
      }

      const cardsNode = h('div', { className: 'sl-ritual-body' },
        h('div', { className: 'sl-seal-burst', 'aria-hidden': 'true' }),
        h('div', { className: 'sl-gacha-head' },
          h('b', null, single ? '单抽' : '十连'),
          h('small', { className: 'sl-gacha-head-sub' }, done ? '全翻开了' : ('翻开 ' + revealedCount + ' / ' + cards.length)),
        ),
        h('div', { className: 'sl-flip-grid' + (single ? ' sl-flip-grid-single' : ' sl-flip-grid-ten') }, cards.map((card, i) => {
          const shown = !!(revealed && revealed[i]);
          const label = shown
            ? (card.name + '，' + card.kindLabel + '，' + card.rarity)
            : ('翻开第 ' + (i + 1) + ' 张卡');
          return h('button', {
            key: card.key,
            type: 'button',
            className: 'sl-flip-card ' + card.rarityClass + ' ' + card.kindClass
              + (shown ? ' sl-revealed' : ' sl-face-down') + (card.isNew ? ' sl-new' : ' sl-dup')
              + (single ? ' sl-flip-single' : ''),
            'data-sl-flip': String(i),
            'data-sl-revealed': shown ? '1' : '0',
            'data-sl-result': card.cardId,
            'data-sl-rarity': card.rarity,
            'data-sl-kind': card.kind,
            'aria-label': label,
            onClick: () => flip(i),
          },
            h('span', { className: 'sl-flip-inner' },
              h('span', { className: 'sl-flip-face sl-flip-back', 'aria-hidden': 'true' },
                h(SlImg, {
                  className: 'sl-cardback-img',
                  src: slCardBackSrc(),
                  alt: '',
                  fallback: h('span', { className: 'sl-cardback-fallback', 'aria-hidden': 'true' }),
                }),
              ),
              shown ? h('span', { className: 'sl-flip-face sl-flip-front' },
                h('span', { className: 'sl-gacha-art' },
                  h(SlImg, {
                    className: 'sl-gacha-img', src: card.image, alt: card.name,
                    fallback: h('span', { className: 'sl-gacha-emoji', 'aria-hidden': 'true' }, card.emoji),
                  }),
                  h('span', { className: 'sl-gacha-rar' }, card.rarity),
                  h('span', { className: 'sl-gacha-kind ' + card.kindClass }, card.kindLabel),
                  card.featured ? h('span', { className: 'sl-gacha-feat' }, '当期') : null,
                ),
                h('span', { className: 'sl-gacha-info' },
                  h('b', { className: 'sl-gacha-name' }, card.name),
                  single && card.sub ? h('small', { className: 'sl-gacha-sub' }, card.sub) : null,
                  single && card.line ? h('span', { className: 'sl-gacha-line' }, card.line) : null,
                  h('span', { className: 'sl-gacha-tags' },
                    h('span', { className: 'sl-gacha-tag ' + (card.isNew ? 'sl-new' : 'sl-dup') }, card.isNew ? 'NEW' : ('重复 → +' + card.dupStamps + ' 邮票')),
                  ),
                ),
              ) : null,
            ),
          );
        })),
        done ? null : h('div', { className: 'sl-ritual-tools' },
          h('button', {
            type: 'button',
            className: 'sl-btn sl-btn-soft sl-flip-all',
            'data-sl-action': 'pull-flip-all',
            onClick: flipAll,
          }, '全部翻开'),
        ),
        done ? h('div', { className: 'sl-gacha-sum sl-summary', 'data-sl-summary': '1' },
          h('div', { className: 'sl-gacha-sum-line' },
            h('span', { className: 'sl-gacha-gain', 'data-sl-gain': '1' }, '本次 +' + sum.gained + ' 邮票'),
            h('span', { className: 'sl-gacha-balance', 'data-sl-balance': '1' }, '邮票 ' + balance),
          ),
          h('div', { className: 'sl-gacha-sum-actions' },
            h('button', {
              type: 'button', className: 'sl-btn sl-btn-soft', 'data-sl-action': 'gacha-close', onClick: close,
            }, '收下'),
            h('button', {
              type: 'button',
              className: 'sl-btn sl-btn-main',
              'data-sl-action': 'pull-again',
              disabled: againBusy || !canAgain,
              onClick: again,
            }, againBusy ? '正在投递…' : '再抽一次'),
          ),
          !canAgain
            ? h('div', { className: 'sl-gacha-again-short', 'data-sl-again-short': '1' }, slPostShortText(rules))
            : null,
        ) : null,
      );

      return h('div', overlayProps,
        h('div', { className: sheetClass, 'data-sl-gacha-sheet': single ? 'single' : 'ten' },
          closeButton,
          cardsNode,
        ),
      );
    }

    function SlPostAlbum(props) {
      const p = props || {};
      const g = p.gacha || normalizeGacha(null);
      const rawFilter = slStr(p.filter).toUpperCase();
      const f = rawFilter === 'SSR' || rawFilter === 'SR' || rawFilter === 'R' ? rawFilter : 'ALL';
      const rawKind = slStr(p.kindFilter).toLowerCase();
      const k = rawKind === 'city' || rawKind === 'friend' || rawKind === 'object' ? rawKind : 'ALL';
      const cards = slGachaCards(g, f === 'ALL' ? '' : f, k === 'ALL' ? '' : k);
      const rarityCounts = slGachaFilterCounts(g);
      const kindCounts = slGachaKindCounts(g);
      const total = Array.isArray(g.catalog) ? g.catalog.length : 0;
      const ownedCount = Math.min(total, Math.max(0, Math.floor(slNum(g.ownedCount, 0))));
      const focusRaw = p.cardId ? g.catalog.find((c) => c && String(c.id) === String(p.cardId)) : null;
      const focus = focusRaw ? slGachaCardView(focusRaw, g.owned) : null;
      const close = () => p.onClose && p.onClose();
      const kindDefs = [['ALL', '全部'], ['city', '城市'], ['friend', '旅伴'], ['object', '纪念']];
      const rarityDefs = [['ALL', '全部'], ['SSR', 'SSR'], ['SR', 'SR'], ['R', 'R']];
      const kindCount = (key) => (key === 'ALL' ? kindCounts.all : kindCounts[key]);
      const rarityCount = (key) => (key === 'ALL' ? rarityCounts.all : rarityCounts[key]);
      return h('div', {
        className: 'sl-veil', 'data-sl-overlay': 'album', role: 'dialog', 'aria-label': '旅行邮册',
        onClick: (ev) => { if (ev.target === ev.currentTarget) close(); },
      },
        h('div', { className: 'sl-album-sheet' },
          h('button', { type: 'button', className: 'sl-veil-close', 'data-sl-action': 'post-album-close', 'aria-label': '合上邮册', onClick: close }, '×'),
          h('div', { className: 'sl-album-head' },
            h('b', { className: 'sl-album-sheet-title' }, '旅行邮册'),
            h('small', { className: 'sl-album-collected', 'data-sl-collected': '1' }, '已收集 ' + ownedCount + ' / ' + total),
          ),
          focus
            ? h('div', { className: 'sl-card-focus', 'data-sl-card-focus': focus.id, 'data-sl-kind': focus.kind },
                h('div', { className: 'sl-card-focus-art' + (focus.owned ? ' sl-owned' : ' sl-locked') },
                  h(SlImg, {
                    className: 'sl-card-focus-img', src: focus.image, alt: focus.name,
                    fallback: h('span', { className: 'sl-card-focus-emoji', 'aria-hidden': 'true' }, focus.emoji),
                  }),
                ),
                h('div', { className: 'sl-card-focus-info' },
                  h('div', { className: 'sl-card-focus-tags' },
                    h('span', { className: 'sl-card-focus-kind ' + focus.kindClass }, focus.kindLabel),
                    h('span', { className: 'sl-card-focus-rar ' + focus.rarityClass }, focus.rarity),
                  ),
                  h('b', { className: 'sl-card-focus-name' }, focus.name),
                  focus.sub ? h('small', { className: 'sl-card-focus-sub' }, focus.sub) : null,
                  h('p', { className: 'sl-card-focus-line' + (focus.owned ? '' : ' sl-muted') }, focus.owned ? (focus.line || '它把这一张留在了邮册里。') : '还没遇见'),
                  h('div', { className: 'sl-card-focus-foot' },
                    h('span', { className: 'sl-card-focus-times' }, focus.owned ? '获得 ×' + focus.times : '未获得'),
                    h('button', { type: 'button', className: 'sl-btn sl-btn-soft', 'data-sl-action': 'post-album-back', onClick: () => p.onBack && p.onBack() }, '← 回邮册'),
                  ),
                ),
              )
            : h(React.Fragment, null,
                h('div', { className: 'sl-album-filters', role: 'group', 'aria-label': '卡种筛选' },
                  h('span', { className: 'sl-filter-label' }, '卡种'),
                  kindDefs.map(([key, label]) => h('button', {
                    key,
                    type: 'button',
                    className: 'sl-filter' + (k === key ? ' sl-on' : ''),
                    'data-sl-kind-filter': key,
                    'aria-pressed': k === key ? 'true' : 'false',
                    onClick: () => p.onKindFilter && p.onKindFilter(key),
                  }, label + ' ' + kindCount(key))),
                ),
                h('div', { className: 'sl-album-filters', role: 'group', 'aria-label': '稀有度筛选' },
                  h('span', { className: 'sl-filter-label' }, '稀有度'),
                  rarityDefs.map(([key, label]) => h('button', {
                    key,
                    type: 'button',
                    className: 'sl-filter' + (f === key ? ' sl-on' : ''),
                    'data-sl-filter': key,
                    'aria-pressed': f === key ? 'true' : 'false',
                    onClick: () => p.onFilter && p.onFilter(key),
                  }, label + ' ' + rarityCount(key))),
                ),
                cards.length
                  ? h('div', { className: 'sl-album-grid', 'data-sl-album-grid': '1' }, cards.map((card) => h('button', {
                      key: card.id,
                      type: 'button',
                      className: 'sl-acard ' + card.rarityClass + ' ' + card.kindClass + (card.owned ? ' sl-owned' : ' sl-locked'),
                      'data-sl-card': card.id,
                      'data-sl-kind': card.kind,
                      'aria-label': card.name,
                      onClick: () => p.onCard && p.onCard(card.id),
                    },
                      h('span', { className: 'sl-acard-art' },
                        h(SlImg, {
                          className: 'sl-acard-img', src: card.image, alt: card.name,
                          fallback: h('span', { className: 'sl-acard-emoji', 'aria-hidden': 'true' }, card.emoji),
                        }),
                        h('span', { className: 'sl-acard-rar' }, card.rarity),
                        h('span', { className: 'sl-acard-kind ' + card.kindClass }, card.kindLabel),
                      ),
                      h('span', { className: 'sl-acard-name' }, card.name),
                      h('span', { className: 'sl-acard-times' }, card.owned ? '获得 ×' + card.times : '未获得'),
                    )))
                  : h('div', { className: 'sl-empty sl-album-empty', 'data-sl-album-empty': '1' },
                      h('div', { className: 'sl-empty-art', 'aria-hidden': 'true' }, '🔎'),
                      h('b', null, '这一格还没有卡'),
                      h('p', null, '换个筛选看看。'),
                    ),
              ),
        ),
      );
    }

    /* ───────────── 主组件 ───────────── */

    function AwayPanel({ st, act, setToast } = {}) {
      const stObj = st && typeof st === 'object' ? st : {};
      const actFn = typeof act === 'function' ? act : null;
      const toastFn = typeof setToast === 'function' ? setToast : null;
      const raw = stObj.secondLife && typeof stObj.secondLife === 'object' && !Array.isArray(stObj.secondLife) ? stObj.secondLife : null;

      const [tab, setTab] = React.useState('door');
      const [memId, setMemId] = React.useState('');
      const [postcardOpen, setPostcardOpen] = React.useState(false);
      const [mapSel, setMapSel] = React.useState('');
      const [flash, setFlash] = React.useState('');
      const [busyKey, setBusyKey] = React.useState('');
      const [shelfBusy, setShelfBusy] = React.useState('');
      // V4：小院世界（room/yard/train/city）、篮子浮层、舞台手账浮层、未读包裹
      const [worldPlace, setWorldPlace] = React.useState('room');
      const [basketOpen, setBasketOpen] = React.useState(false);
      const [overlayStoryId, setOverlayStoryId] = React.useState('');
      const [overlayStoryRet, setOverlayStoryRet] = React.useState(null);
      const [parcelBusy, setParcelBusy] = React.useState('');
      // V3.1：手账折叠 / 邮局规则折页 / 邮册筛选与单卡 / 抽卡结果与在途状态
      // V3.2：邮册卡种筛选、扩容卡池、拆信翻牌仪式（结果 nonce 重挂载）
      const [storyOpen, setStoryOpen] = React.useState(false);
      const [postRulesOpen, setPostRulesOpen] = React.useState(false);
      const [postAlbumOpen, setPostAlbumOpen] = React.useState(false);
      const [postAlbumFilter, setPostAlbumFilter] = React.useState('ALL');
      const [postAlbumKind, setPostAlbumKind] = React.useState('ALL');
      const [postCardId, setPostCardId] = React.useState('');
      const [gachaResult, setGachaResult] = React.useState(null);
      const [gachaBusy, setGachaBusy] = React.useState('');
      const flashTimer = React.useRef(0);
      const parcelBusyRef = React.useRef('');
      const voiceTried = React.useRef({});
      const gachaBusyRef = React.useRef('');
      const gachaSeq = React.useRef(0);

      React.useEffect(() => () => {
        if (flashTimer.current) {
          try { window.clearTimeout(flashTimer.current); } catch (err) { /* ignore */ }
          flashTimer.current = 0;
        }
      }, []);

      const sl = normalizeAway(raw);
      const basketView = slBasketView(sl);
      const postcard = sl.awayInfo && sl.awayInfo.postcard ? sl.awayInfo.postcard : null;
      const pendingRet = slPendingReturn(sl);
      const pendingCount = slPendingCount(sl);
      const worldMode = slWorldMode(sl);
      const worldPlaceEffective = worldMode === 'away'
        ? (postcard ? 'city' : 'train')
        : (worldPlace === 'yard' ? 'yard' : 'room');

      // 回到家/归来时默认回小屋；门热点只改 room/yard，不刷新数据。
      React.useEffect(() => {
        if (worldMode !== 'away') setWorldPlace('room');
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [worldMode]);

      const say = (text, opts) => {
        const msg = slStr(text).slice(0, 96);
        if (!msg) return;
        setFlash(msg);
        if (flashTimer.current) {
          try { window.clearTimeout(flashTimer.current); } catch (err) { /* ignore */ }
        }
        flashTimer.current = window.setTimeout(() => {
          flashTimer.current = 0;
          setFlash('');
        }, 2600);
        if (opts && opts.toast && toastFn) {
          try {
            toastFn(msg);
            window.setTimeout(() => { try { toastFn(''); } catch (err) { /* ignore */ } }, 2600);
          } catch (err) { /* ignore */ }
        }
      };

      const call = async (req) => {
        if (!req || !req.path || !actFn) return null;
        try {
          return await actFn(req.path, req.body);
        } catch (err) {
          return null;
        }
      };

      /** 每份归来本次挂载只静默试一次 voice；不计较结果，旧便条原样留着。 */
      const tryVoice = async (ret) => {
        const plan = slVoicePlan(ret, voiceTried.current);
        if (!plan) return;
        voiceTried.current[plan.body.id] = true;
        await call(plan);
      };

      const closePostOverlays = () => {
        setPostRulesOpen(false);
        setPostAlbumOpen(false);
        setPostAlbumFilter('ALL');
        setPostAlbumKind('ALL');
        setPostCardId('');
        setGachaResult(null);
      };

      const switchTab = (next) => {
        const id = slStr(next) || 'door';
        if (id === 'door') {
          setMemId('');
          setStoryOpen(false);
        } else if (id === 'memory') {
          setMemId('');
          setStoryOpen(false);
        }
        setPostcardOpen(false);
        setBasketOpen(false);
        setOverlayStoryId('');
        setOverlayStoryRet(null);
        closePostOverlays();
        setTab(id);
      };

      const closeStoryOverlay = () => {
        setOverlayStoryId('');
        setOverlayStoryRet(null);
        setStoryOpen(false);
      };

      const openBasket = () => {
        if (worldMode !== 'away') setBasketOpen(true);
      };

      const closeMemory = () => {
        setMemId('');
        setStoryOpen(false);
      };

      const toggleStory = () => setStoryOpen((v) => !v);

      const onOffering = async (item, inBasket) => {
        if (!item || item.key == null || busyKey) return;
        const key = String(item.key);
        if (!inBasket && basketView.full) {
          say('篮子满了，先拿一件下来吧。');
          return;
        }
        setBusyKey(key);
        const r = await call(slRequest(inBasket ? 'basket-remove' : 'basket-add', key));
        setBusyKey('');
        if (r && r.ok === false && r.reason === 'inflight') return;
        if (!r || r.ok === false) {
          const why = r && r.reason;
          say(why === 'away' ? '它不在家，门口先不放了。' : why === 'full' ? '篮子满了，先拿一件下来吧。' : '没连上，门口还是原来的样子。', { toast: true });
          return;
        }
        say(inBasket ? '拿回屋里了。' : '放到门口了。');
      };

      const onBasketItem = async (b) => {
        if (!b || b.key == null || busyKey) return;
        const key = String(b.key);
        setBusyKey(key);
        const r = await call(slRequest('basket-remove', key));
        setBusyKey('');
        if (r && r.ok === false && r.reason === 'inflight') return;
        if (!r || r.ok === false) {
          const why = r && r.reason;
          say(why === 'away' ? '它不在家，门口先不放了。' : '没连上，门口还是原来的样子。', { toast: true });
          return;
        }
        say('拿回屋里了。');
      };

      /**
       * V4 归来的包裹：点包裹 → 标 seen（/life/see，沿用旧逻辑）→ 在舞台上打开紧凑手账浮层。
       * 关闭浮层回场景；若还有未读，下一份包裹继续留在小屋门口。
       */
      const onOpenParcel = async (ret) => {
        if (!ret || ret.id == null || parcelBusyRef.current) return;
        const id = String(ret.id);
        parcelBusyRef.current = id;
        setParcelBusy(id);
        setStoryOpen(false); // 每次拆包先回到默认的紧凑手账
        const r = await call(slRequest('see', id));
        parcelBusyRef.current = '';
        setParcelBusy('');
        if (r && r.ok === false && r.reason === 'inflight') return;
        if (!r || r.ok === false) {
          say('没连上，这条先记着还没拆。', { toast: true });
          return;
        }
        const freshSl = r && r.secondLife && typeof r.secondLife === 'object' ? normalizeAway(r.secondLife) : null;
        const fresh = (freshSl && slFindReturn(freshSl, id)) || ret;
        setOverlayStoryId(id);
        setOverlayStoryRet(fresh);
        say('拆开了。东西都在这儿，慢慢看。');
        void tryVoice(fresh);
      };

      const onOpenMemory = (ret) => {
        if (!ret || ret.id == null) return;
        const id = String(ret.id);
        setMemId(id);
        setStoryOpen(false);
        const run = async () => {
          if (ret.seen !== false) return; // 已经看过的不重复 see；voice 只跟在 see 之后
          const r = await call(slRequest('see', id));
          if (!r || r.ok === false) {
            if (!(r && r.reason === 'inflight')) say('没连上，这条先记着还没拆。');
            return;
          }
          const freshSl = r && r.secondLife && typeof r.secondLife === 'object' ? normalizeAway(r.secondLife) : null;
          void tryVoice((freshSl && slFindReturn(freshSl, id)) || ret);
        };
        void run();
      };

      /** 邮局单抽 / 十连：只发 /life/gacha { count }；结果直接从返回快照 + pull 读。 */
      const onGacha = async (count) => {
        if (gachaBusy || gachaBusyRef.current) return;
        const n = Number(count) === 10 ? 10 : 1;
        const g = sl.gacha && sl.gacha.exists ? sl.gacha : normalizeGacha(null);
        const cost = n === 10 ? g.rules.costs.ten : g.rules.costs.single;
        if (g.stamps < cost) {
          say(slPostShortText(g.rules));
          return;
        }
        const req = slRequest('gacha', n);
        if (!req) return;
        gachaBusyRef.current = String(n);
        setGachaBusy(String(n));
        const r = await call(req);
        gachaBusyRef.current = '';
        setGachaBusy('');
        if (r && r.ok === false) {
          if (r.reason === 'inflight') return;
          if (r.reason === 'no-stamps') say(slPostShortText(g.rules), { toast: true });
          else say('邮局没开门，再试一次。', { toast: true });
          return;
        }
        if (!r) {
          say('没连上，邮票还在。', { toast: true });
          return;
        }
        if (!r.pull || !Array.isArray(r.pull.results) || !r.pull.results.length) {
          say('邮局这会儿没动静，邮票还在。', { toast: true });
          return;
        }
        const after = normalizeGacha(r.secondLife && typeof r.secondLife === 'object' ? r.secondLife.gacha : null);
        const catalog = after.catalog && after.catalog.length ? after.catalog : g.catalog;
        const cards = slGachaResultCards(r.pull, catalog);
        const stampsAfter = slNum(r.pull.stampsAfter, slNum(after.stamps, g.stamps));
        gachaSeq.current += 1;
        setPostAlbumOpen(false);
        setPostCardId('');
        setPostAlbumKind('ALL');
        setGachaResult({ nonce: gachaSeq.current, count: n, pull: r.pull, cards, stamps: stampsAfter });
      };

      const openPostAlbum = () => {
        setPostAlbumFilter('ALL');
        setPostAlbumKind('ALL');
        setPostCardId('');
        setPostAlbumOpen(true);
      };

      const closePostAlbum = () => {
        setPostAlbumOpen(false);
        setPostCardId('');
        setPostAlbumFilter('ALL');
        setPostAlbumKind('ALL');
      };

      const onShelf = async (k) => {
        if (!k || k.id == null || shelfBusy) return;
        const plan = slShelfPlan(sl, k.id);
        if (!plan.allowed) {
          say('架子最多摆六件，先收回一件吧。');
          return;
        }
        const id = String(k.id);
        setShelfBusy(id);
        const r = await call(slRequest('shelf', id));
        setShelfBusy('');
        if (r && r.ok === false && r.reason === 'inflight') return;
        if (!r || r.ok === false) {
          const why = r && r.reason;
          say(why === 'full' ? '架子最多摆六件，先收回一件吧。' : '没摆成，架子上还是原来的样子。', { toast: true });
          return;
        }
        say(plan.removing ? '收回抽屉里了。' : '摆到架子上了。');
      };

      const hintNode = h('div', { className: 'sl-hint' },
        h('span', { className: 'sl-hint-mark', 'aria-hidden': 'true' }, '✎'),
        h('span', null, SL_HINT),
      );

      if (!raw) {
        return h('div', { className: 'sl-root sl-root-empty', 'data-sl-scene': 'empty' },
          hintNode,
          h('div', { className: 'sl-empty' },
            h('div', { className: 'sl-empty-art', 'aria-hidden': 'true' }, '📖'),
            h('b', null, '手账还没翻开'),
            h('p', null, '等它把第一页写上来。'),
          ),
        );
      }

      const tabs = [
        { id: 'door', label: '门口', icon: '🏠' },
        { id: 'post', label: '邮局', icon: '📮' },
        { id: 'memory', label: '记忆', icon: '📷' },
        { id: 'map', label: '地图', icon: '🗺️' },
        { id: 'shelf', label: '物件架', icon: '🧸' },
      ];

      let bodyNode = null;
      if (tab === 'post') {
        bodyNode = h(SlPost, {
          gacha: sl.gacha,
          busy: gachaBusy,
          rulesOpen: postRulesOpen,
          onDraw: onGacha,
          onRules: () => setPostRulesOpen((v) => !v),
          onAlbum: openPostAlbum,
        });
      } else if (tab === 'memory') {
        bodyNode = h(SlAlbum, {
          sl,
          memId,
          storyOpen,
          onToggleStory: toggleStory,
          onOpen: onOpenMemory,
          onBack: closeMemory,
        });
      } else if (tab === 'map') {
        bodyNode = h(SlMap, { sl, mapSel, onSelect: (id) => setMapSel(String(id || '')) });
      } else if (tab === 'shelf') {
        bodyNode = h(SlShelf, { sl, shelfItems: slShelfItems(sl), shelfBusy, onShelf });
      } else {
        bodyNode = h(SlWorld, {
          sl,
          worldMode,
          place: worldPlaceEffective,
          pendingRet,
          postcard,
          parcelBusy: !!parcelBusy,
          onPlace: (next) => setWorldPlace(next === 'yard' ? 'yard' : 'room'),
          onMap: () => switchTab('map'),
          onMemory: () => switchTab('memory'),
          onPost: () => switchTab('post'),
          onBasket: openBasket,
          onPostcard: () => { if (postcard) setPostcardOpen(true); },
          onParcel: onOpenParcel,
        });
      }

      const worldStoryRet = overlayStoryId ? (slFindReturn(sl, overlayStoryId) || overlayStoryRet) : null;
      const storyVeil = worldStoryRet && tab === 'door'
        ? h('div', {
            className: 'sl-veil sl-story-veil',
            'data-sl-overlay': 'story',
            'data-sl-story-view': '1',
            role: 'dialog',
            'aria-label': '拆开的手账',
            onClick: (ev) => { if (ev.target === ev.currentTarget) closeStoryOverlay(); },
          },
            h('div', { className: 'sl-story-sheet' },
              h('button', {
                type: 'button', className: 'sl-veil-close', 'data-sl-action': 'story-close', 'aria-label': '合上手账',
                onClick: closeStoryOverlay,
              }, '×'),
              h(SlReturnStory, {
                ret: worldStoryRet,
                expanded: storyOpen,
                onToggle: toggleStory,
                onHome: closeStoryOverlay,
                homeLabel: '回小院',
                moreCount: Math.max(0, pendingCount - (worldStoryRet.seen === false ? 1 : 0)),
              }),
            ),
          )
        : null;
      const basketVeil = basketOpen && tab === 'door'
        ? h(SlBasketSheet, {
            sl,
            basketView,
            busyKey,
            onOffering,
            onBasketItem,
            onClose: () => setBasketOpen(false),
          })
        : null;

      const postcardVeil = postcardOpen && postcard && tab === 'door'
        ? h(SlPostcard, { postcard, onClose: () => setPostcardOpen(false) })
        : null;
      const gachaVeil = gachaResult
        ? h(SlGachaResult, {
            key: 'gacha-' + (gachaResult.nonce || 0),
            result: gachaResult,
            balance: sl.gacha && sl.gacha.exists ? sl.gacha.stamps : gachaResult.stamps,
            rules: sl.gacha && sl.gacha.rules ? sl.gacha.rules : slDefaultGachaRules(),
            againBusy: !!gachaBusy,
            onAgain: (count) => onGacha(count),
            onClose: () => setGachaResult(null),
          })
        : null;
      const albumVeil = postAlbumOpen && tab === 'post'
        ? h(SlPostAlbum, {
            gacha: sl.gacha,
            filter: postAlbumFilter,
            kindFilter: postAlbumKind,
            cardId: postCardId,
            onFilter: (key) => { setPostAlbumFilter(key); setPostCardId(''); },
            onKindFilter: (key) => { setPostAlbumKind(key); setPostCardId(''); },
            onCard: (id) => setPostCardId(id),
            onBack: () => setPostCardId(''),
            onClose: closePostAlbum,
          })
        : null;

      return h('div', {
        className: 'sl-root' + (tab === 'door' ? '' : ' sl-subpage'),
        'data-sl-scene': worldMode,
        'data-sl-page': tab,
      },
        // V4：门口就是世界舞台，不再放长提示横幅（提示交给鲨猪短句与场景标签）；
        // 记忆 / 地图 / 物件架 / 邮局各有自己的短标题。
        h('div', { className: 'sl-tabs', role: 'tablist', 'aria-label': '手账页' },
          tabs.map((t) => h('button', {
            key: t.id,
            type: 'button',
            role: 'tab',
            'aria-selected': tab === t.id ? 'true' : 'false',
            className: 'sl-tab' + (tab === t.id ? ' sl-on' : ''),
            'data-sl-tab': t.id,
            onClick: () => switchTab(t.id),
          },
            h('span', { className: 'sl-tab-ico', 'aria-hidden': 'true' }, t.icon),
            h('span', null, t.label),
          )),
        ),
        h('div', { className: 'sl-body' + (tab === 'door' ? ' sl-body-scene' : '') }, bodyNode),
        flash ? h('div', { className: 'sl-flash', role: 'status', 'aria-live': 'polite', 'data-sl-flash': '1' }, flash) : null,
        postcardVeil,
        storyVeil,
        basketVeil,
        gachaVeil,
        albumVeil,
      );
    }
    /** 渲染出错时兜底：不要再让整个面板直接消失（之前 img 带子节点就整块挂了） */
    const BoundaryBase = React.Component || class {};
    class PanelBoundary extends BoundaryBase {
      constructor(props) {
        super(props);
        this.state = { error: '' };
      }
      static getDerivedStateFromError(err) {
        return { error: String((err && err.message) || err) };
      }
      componentDidCatch(err) {
        console.error('[sharkpig-games] 面板渲染出错：', err);
      }
      render() {
        if (this.state.error) {
          return h(
            'div',
            {
              style: {
                position: 'fixed',
                right: 16,
                bottom: 16,
                zIndex: 2147483000,
                padding: '6px 10px',
                borderRadius: 10,
                background: 'rgba(224,49,49,0.92)',
                color: '#fff',
                fontSize: 12,
                fontFamily: 'inherit',
                pointerEvents: 'auto',
              },
            },
            '面板出错了：' + this.state.error.slice(0, 60),
          );
        }
        return this.props.children;
      }
    }

    function apply(ctx) {
      installDebug();   // 自检台心跳：把"浏览器在跑哪版客户端"送给宿主（失败静默）
      try {
        ctx.slots.inject('shell.overlay', function* () {
          yield ctx.slots.register({ name: 'shell.overlay', id: 'sharkpig-games', order: 40 }, () =>
            h(PanelBoundary, null, h(Panels, null)),
          );
        });
      } catch (err) {
        console.error('[sharkpig-games] 槽位注册失败：', err);
      }
      // 运行时悬置层（P1 / W3b，影子模式）：独立 try/catch，注册失败不影响面板。
      // order 39 在面板（40）之下；根 div 是 pointer-events:none 的全屏层，只有 canvas 可点。
      try {
        ctx.slots.inject('shell.overlay', function* () {
          yield ctx.slots.register({ name: 'shell.overlay', id: 'sharkpig-runtime', order: 39 }, () =>
            h(RuntimeMount, null),
          );
        });
      } catch (err) {
        console.error('[sharkpig-games] 运行时槽位注册失败：', err);
      }
    }

    return { apply, inject: ['slots'], name: 'sharkpig-games' };
  }

  window.__ModuleLoader__.load({
    id: 'dsh-pet-games',
    factory: (require) => {
      try {
        return build(require);
      } catch (err) {
        console.error('[sharkpig-games] 客户端初始化失败，已降级：', err);
        return { name: 'sharkpig-games', inject: [], apply() {} };
      }
    },
  });
})();
