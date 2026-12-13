/**
 * core/travel-wander.js —— 它自己决定出门（自发出行）
 *
 * 用户要的不是"每天到点弹窗"，而是**它有自己的生活**：
 * 饿了、被晾太久、陪你上班太久，它会自己背起行囊走掉，留一张便条。
 *
 * 三条触发线互不干扰，各自独立掷骰，概率都压得很低（20%），并且：
 *   - 只在 `idle` 判定；出门 / 归来休息中绝不触发
 *   - 玩家安排的旅程结束后 24 小时内不触发（别抢玩家的决定）
 *   - 7 天最多 2 次（防止变成骚扰）
 *   - 没有"挽留"：条件成立、骰子过了，它就走了
 *
 * 纯函数：时间与随机都来自入参，同一 state + now 永远同一结果。
 * 真正的"出发"在 `core/travel.js` 的 `startWander`（要写存档），这里只判定。
 */

/** 一天的毫秒数。 */
const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

export const WANDER = Object.freeze({
  /** 每条触发线各自的通过概率。20% = 一周里大约 1 次，符合"少而突然"。 */
  chance: 0.2,
  /** 玩家旅程/归来休息结束后的静默期。 */
  quietAfterTripMs: DAY,
  /** 7 天窗口内最多几次。 */
  maxPer7d: 2,
  /** 自发出行走 1 天。 */
  durationMs: DAY,
  /** 觅食：饱食度归零 + 48 小时没喂。 */
  forageSatiety: 0,
  forageNoFeedMs: 48 * HOUR,
  /** 上班太累：连续专注 ≥ 120 分钟且期间没有互动。 */
  tiredFocusMs: 120 * 60 * 1000,
  /** 无聊：48 小时没点过它。 */
  boredMs: 48 * HOUR,
});

export const WANDER_REASON = Object.freeze({
  forage: '觅食',
  tired: '上班太累',
  bored: '无聊',
});

function hash32(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/** 0..1 的确定性随机（同 seed 同值）。 */
export function wanderRoll(seed) {
  return hash32(String(seed) + ':wander') / 4294967296;
}

/**
 * 三条触发线各自是否"条件成立"（不管骰子）。
 * @returns {{forage:boolean, tired:boolean, bored:boolean}}
 */
export function wanderConditions({ travel, canteen, focusMs, now } = {}) {
  const t = travel && typeof travel === 'object' ? travel : {};
  const c = canteen && typeof canteen === 'object' ? canteen : {};
  const at = Number(now) || 0;
  const satiety = Number(c.satiety) || 0;
  const lastFed = Number(t.lastFedAt) || 0;
  const lastTouch = Number(t.lastTouchAt) || 0;
  const fedLongAgo = lastFed > 0 ? at - lastFed >= WANDER.forageNoFeedMs : true;
  const untouchedLong = lastTouch > 0 ? at - lastTouch >= WANDER.boredMs : true;
  return {
    // 觅食：真的饿到 0，而且 48 小时没喂过（用户明确要求不要频繁）
    forage: satiety <= WANDER.forageSatiety && fedLongAgo,
    // 上班太累：连续专注够久，且这段时间里没被摸过
    tired: (Number(focusMs) || 0) >= WANDER.tiredFocusMs && (lastTouch === 0 || at - lastTouch >= WANDER.tiredFocusMs),
    // 无聊：48 小时没人点它
    bored: untouchedLong,
  };
}

/** 7 天窗口里已经自发走了几次。 */
export function wanderCount7d(travel, now) {
  const t = travel && typeof travel === 'object' ? travel : {};
  const log = Array.isArray(t.wanderLog) ? t.wanderLog : [];
  const at = Number(now) || 0;
  return log.filter((ts) => Number(ts) > 0 && at - Number(ts) <= 7 * DAY).length;
}

/**
 * 判定这一刻要不要自己出门。
 * @returns {{ok:true, reason:'forage'|'tired'|'bored'}|{ok:false, reason:string}}
 */
export function wanderDue({ travel, canteen, focusMs, now, seed } = {}) {
  const t = travel && typeof travel === 'object' ? travel : {};
  const at = Number(now) || 0;
  if (t.status !== 'idle' && t.status !== undefined) {
    if (t.status !== 'idle') return { ok: false, reason: 'not-idle' };
  }
  if ((Number(t.restUntil) || 0) > at) return { ok: false, reason: 'resting' };
  // 玩家刚安排过一趟：给一天静默期，别让玩家觉得"我让它去，它又自己跑"
  const lastLeft = Number(t.settledAt) || 0;
  if (lastLeft && at - lastLeft < WANDER.quietAfterTripMs) return { ok: false, reason: 'quiet' };
  if (wanderCount7d(t, at) >= WANDER.maxPer7d) return { ok: false, reason: 'too-many' };

  const cond = wanderConditions({ travel: t, canteen, focusMs, now: at });
  const order = ['forage', 'tired', 'bored'];
  const eligible = order.filter((r) => cond[r]);
  if (!eligible.length) return { ok: false, reason: 'no-trigger' };
  // 一天只掷一次骰子：多条触发线同时成立时，用**同一个** 20% 决定走不走，
  // 否则三线独立掷骰会把"每天大约 20%"变成 50%（实测 37%），变成骚扰。
  const day = Math.floor(at / DAY);
  // 关键：seed 里**只允许出现"天"**。以前调用方会把毫秒级的 now 传进来，
  // 于是调度器每秒一拍就重掷一次 20%，全新存档平均 4 秒就自己走了。
  // 这里把 seed 统一压成"天"，即使调用方传了 now 也不会变成每秒一掷。
  const seedKey = String(seed || '').replace(/\d{13,}/g, (m) => 'd' + Math.floor(Number(m) / DAY));
  const roll = wanderRoll(seedKey + ':' + day);
  if (roll >= WANDER.chance) return { ok: false, reason: 'no-trigger' };
  return { ok: true, reason: eligible[0] };
}

/** 便条上写什么（模板；S5 换成模型生成，这里做兜底）。 */
export function wanderNote(reason, city, now) {
  const name = city && city.name ? city.name : '附近';
  const salt = hash32(String(reason) + ':' + String(now));
  const lines = {
    forage: [
      '冰箱空了三天。我自己出去找点吃的，去' + name + '。',
      '你老是不喂我，我先出门觅食了，去' + name + '。',
    ],
    tired: [
      '陪你上班太累了。我背着包去' + name + '待一天。',
      '今天不想在屏幕边上坐着了，去' + name + '走走。',
    ],
    bored: [
      '我觉得自己在家发霉了，去' + name + '。',
      '没人理我，我出去转转，去' + name + '。',
    ],
  };
  const pool = lines[reason] || lines.bored;
  return pool[salt % pool.length];
}
