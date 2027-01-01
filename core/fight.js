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

export const FIGHT_VERSION = 'fight-2';

/** Boss 状态 → 图集动作名。图集里的动作都是普通帧序列，由 84-runtime 播放。 */
export const FIGHT_ACTIONS = Object.freeze({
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
export const FIGHT_CONFIG = Object.freeze({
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
export const FIGHT_RANKS = Object.freeze({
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

export const FIGHT_SCORE = Object.freeze({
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
export function potBonus(firstTry, clean) {
  return FIGHT_SCORE.pot
    + (firstTry ? FIGHT_SCORE.potFirstTry : 0)
    + (clean ? FIGHT_SCORE.potClean : 0);
}

/** 数值归一：战斗按真实时间推进，非法 dt 一律当 0。 */
export function fightClamp(value, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

export function fightConfig(mode, variant) {
  const m = mode === 'kick' ? 'kick' : 'fist';
  const v = variant === 'pure' ? 'pure' : 'boss';
  return FIGHT_CONFIG[m][v];
}

export function comboMultiplier(combo) {
  const c = Number.isFinite(Number(combo)) ? Math.max(0, Number(combo)) : 0;
  return 1 + Math.min(0.6, c * 0.06);
}

/** 老七拳一拳的伤害（combo 是“这一拳落下后”的连击数）。 */
export function punchDamage(combo, rng = Math.random, options = {}) {
  const roll = typeof rng === 'function' ? Number(rng()) : 0;
  const base = 10 + Math.max(0, Math.min(1, Number.isFinite(roll) ? roll : 0)) * 4;
  const boost = options.dmgBoost ? 2 : 1;
  const stagger = options.stagger ? 2 : 1;
  const rawMul = Number(options.damageMul);
  const mul = Number.isFinite(rawMul) && rawMul > 0 ? rawMul : 1;
  return Math.max(1, Math.round(base * comboMultiplier(combo) * boost * stagger * mul));
}

/** 蓄力重拳伤害。charge 单位是秒；完美区 0.60–0.90 秒。 */
export function chargeDamage(charge, perfect, options = {}) {
  const c = fightClamp(charge, 0, 1.25);
  const bonus = perfect ? 70 : 0;
  const boost = options.dmgBoost ? 2 : 1;
  const rawMul = Number(options.damageMul);
  const mul = Number.isFinite(rawMul) && rawMul > 0 ? rawMul : 1;
  return Math.max(1, Math.round((48 + c * 90 + bonus) * boost * mul));
}

export function isPerfectCharge(charge) {
  return Number(charge) >= 0.6 && Number(charge) <= 0.9;
}

// 三次命中攒满，松早或松晚不清空。完美格挡也可蓄满一整排。
export const STAR_POWER = 3;
export function starPunch(stars, charge) {
  return stars === STAR_POWER && isPerfectCharge(charge) ? 160 : 0;
}

// 上菜的出脚和落地在同一水平面。布局、摆动、锁定与落地使用同一套单位。
export const SERVE = Object.freeze({ gravity: 2300, minSpeed: 620, maxSpeed: 1880, radius: 96 });

export function serveShot(angle, power) {
  const v = SERVE.minSpeed + fightClamp(power, 0, 1) * (SERVE.maxSpeed - SERVE.minSpeed);
  const vx = v * Math.cos(angle), vy = -v * Math.sin(angle);
  const duration = -2 * vy / SERVE.gravity;
  return { vx, vy, duration, range: vx * duration };
}

export function servePlan(view, geometry, seed) {
  const { w, h } = view;
  // 用可见身体的宽度作边距。图集两侧的透明留白可在窄窗外。
  const margin = Math.min(180, w * .245);
  const start = Math.min(w * .36, Math.max(Math.min(geometry.W / 2 + 8, w * .25), w * (.14 + .22 * seed.start)));
  const headroom = Math.max(80, h - geometry.H - 58);
  const maxDistance = Math.min(1190, headroom * 4.6, w - margin - start);
  const distance = Math.min(maxDistance, Math.max(230, Math.min(940 + 250 * seed.pot, w * (.58 + .30 * seed.pot) - start)));
  const potX = start + distance;
  // 留出力度摆动空间。短距离用较平的出脚角度，长距离限制最高点。
  const lowSpeed = SERVE.minSpeed + 60;
  const flat = Math.asin(Math.min(1, distance * SERVE.gravity / (lowSpeed * lowSpeed))) / 2;
  const targetAngle = Math.min(.56 + .29 * seed.angle, Math.atan(4 * headroom / distance), distance < 202 ? flat : 1);
  const speed = Math.sqrt(distance * SERVE.gravity / Math.sin(2 * targetAngle));
  const targetPower = (speed - SERVE.minSpeed) / (SERVE.maxSpeed - SERVE.minSpeed);
  const swing = Math.min(.23, targetAngle * .52);
  return {
    potX, floor: h - 26, targetAngle, targetPower,
    pigHome: { x:start - geometry.W / 2, y:h - 26 - geometry.H },
    angMin:targetAngle - swing, angMax:targetAngle + swing,
    powMin:Math.max(0, targetPower - .21), powMax:Math.min(1, targetPower + .21)
  };
}

// 每 1.8 秒两根指针同时经过解。中段放缓，低帧率和宽屏也有连续可点击的窗口。
export function serveAim(plan, seconds) {
  const t = seconds * Math.PI / 1.8;
  const a = Math.sin(t), p = Math.sin(2 * t);
  const swing = (x, min, mid, max) => mid + (x < 0 ? mid - min : max - mid) * x * (.32 + .68 * x * x);
  return {
    angle:swing(a, plan.angMin, plan.targetAngle, plan.angMax),
    power:swing(p, plan.powMin, plan.targetPower, plan.powMax)
  };
}

export function servePosition(plan, shot, elapsed) {
  const t = fightClamp(elapsed, 0, shot.duration);
  const done = t >= shot.duration;
  return {
    x: plan.pigHome.x + shot.vx * t,
    y: plan.pigHome.y + (done ? 0 : (shot.vy + .5 * SERVE.gravity * t) * t),
    done
  };
}

// 只标出当前角度下能进锅的力度范围，不预测或展示落点。
export function serveBand(angle, distance) {
  const toPower = d => (Math.sqrt(Math.max(0,d) * SERVE.gravity / Math.sin(2 * angle)) - SERVE.minSpeed)
    / (SERVE.maxSpeed - SERVE.minSpeed);
  const lo = toPower(distance - SERVE.radius), hi = toPower(distance + SERVE.radius);
  return lo > 1 || hi < 0 ? null : { min:Math.max(0,lo), max:Math.min(1,hi) };
}

// 每脚一枚星环，往较空的一边布置。宽高均按实际可移动区域计算。
export function kickRing(home, geometry, viewport, bottom, shot) {
  const { W, H } = geometry;
  const dx = viewport.w - W;
  const dy = Math.max(0, viewport.h - H - bottom);
  if (dx < 120) return null;
  const right = home.x <= dx / 2;
  const n = Math.max(0, Math.min(2, shot));
  const distance = Math.min(560, (right ? dx - home.x : home.x) * [0.54, 0.73, 0.88][n]);
  const r = Math.min(58, Math.max(22, dy * 0.12), distance * 0.52);
  const y = fightClamp(home.y + [-42, -150, 72][n], 0, dy);
  return {
    x: W / 2 + home.x + (right ? distance : -distance),
    y: H / 2 + y, r, points: 100 + 50 * n,
  };
}

// 按每帧中心点走过的线段判定，完美踢高速掠过也能命中。
export function crossesRing(ring, a, b) {
  if (!ring) return false;
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = fightClamp(((ring.x - a.x) * dx + (ring.y - a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  return Math.hypot(a.x + t * dx - ring.x, a.y + t * dy - ring.y) <= ring.r;
}

/** 地鼠敲头伤害：连击越高越疼，封顶 50。 */
export function moleHitDamage(combo) {
  const c = Number.isFinite(Number(combo)) ? Math.max(0, Number(combo)) : 0;
  return 26 + Math.min(24, c);
}

/** 打飞后的追打伤害：越追越疼。 */
export function chaseDamage(chaseHits) {
  const n = Number.isFinite(Number(chaseHits)) ? Math.max(0, Number(chaseHits)) : 0;
  return 10 + Math.min(20, n * 2);
}

/** 完美格挡：在投掷物最后 32% 行程内点中。 */
export function isPerfectParry(remain, distance) {
  const r = Number(remain);
  const d = Number(distance);
  if (!Number.isFinite(r) || !Number.isFinite(d) || r < 0 || d <= 0) return false;
  return r < d * 0.32;
}

export function bestKey(mode, variant) {
  const m = mode === 'kick' ? 'kick' : 'fist';
  const v = variant === 'pure' ? 'pure' : 'boss';
  return 'spg-fight-best-v2-' + m + '-' + v;
}

export function runScore(state) {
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

export function rankFor(mode, variant, score) {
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
export function bossActionPool(input = {}) {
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
export function pickBossAction(pool, roll = Math.random()) {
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

export function chooseBossAction(input = {}, roll = Math.random()) {
  return pickBossAction(bossActionPool(input), roll);
}

/**
 * 一局的全量初值。新增运行期字段时，必须**同时**加到这里并在 resetFightState 的测试里点名。
 * 表现层专用的状态（timeout、通知）由引擎自己清，不放进 core。
 */
export function initialFightState(options = {}) {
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
    stars: 0,
    starHits: 0,
    ring: null,
    ringsHit: 0,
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
export function resetFightState(state, options = {}) {
  if (!state || typeof state !== 'object') return initialFightState(options);
  const mode = options.mode || state.mode;
  const variant = options.variant || state.variant;
  const fresh = initialFightState({ mode, variant });
  for (const key of Object.keys(state)) delete state[key];
  Object.assign(state, fresh);
  return state;
}

/** 事件表的“是否触发”门槛保留在引擎里；这里只提供固定概率，单测不用猜常数。 */
export const FIGHT_EVENTS = Object.freeze({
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
export const FIGHT_NUMBERS = Object.freeze({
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
