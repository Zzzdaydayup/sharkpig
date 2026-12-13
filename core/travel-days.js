/**
 * core/travel-days.js —— 多日旅程的"逐日推进"
 *
 * 一趟 2–5 天的旅行，不能只在出发和归来各有一个瞬间。这个模块把旅程切成"天"：
 * 每跨过一个 24 小时边界，就推进一段（寄一张明信片），并给玩家一次**轻量选择**：
 *
 *   多留一天   → 多 1 天、多照片，但更累（可能饿）
 *   抄近道     → 少 1 天、少照片、涨手艺
 *   寄点吃的   → 消耗 1 份库存，降低这趟的饥饿风险
 *
 * 三条规则：
 *   1. **不给归期**：界面只显示"第 N 天"，不显示"还有多久"。
 *   2. **不选也有默认**：过了当天就按"继续走"处理，绝不卡住旅程。
 *   3. **纯函数**：时间与随机都来自入参，同一个 (travel, now) 永远同一结果。
 */

const DAY = 24 * 60 * 60 * 1000;

export const MAX_EXTRA_DAYS = 3;
export const MIN_TOTAL_DAYS = 1;
export const MAX_TOTAL_DAYS = 6;   // 与 core/travel.js 的 MAX_AWAY_MS(6 天) 对齐

export const DAY_CHOICES = Object.freeze({
  stay: { label: '多留一天', days: 1, photos: 1, stamina: -10 },
  shortcut: { label: '抄近道', days: -1, photos: -1, craft: 1 },
  feed: { label: '寄点吃的', days: 0, photos: 0, food: 1, risk: -0.1 },
});

/** 这一趟总共几天（含多留/抄近道的调整）。 */
export function totalDays(travel) {
  const t = travel && typeof travel === 'object' ? travel : {};
  const base = Math.max(1, Math.floor(Number(t.planDays) || 1));
  const extra = Math.floor(Number(t.extraDays) || 0);
  return Math.max(MIN_TOTAL_DAYS, Math.min(MAX_TOTAL_DAYS, base + extra));
}

/** 现在走到第几天（1 起）。没出发返回 0。 */
export function dayIndexOf(travel, now) {
  const t = travel && typeof travel === 'object' ? travel : {};
  if (t.status !== 'away') return 0;
  const left = Number(t.leftAt) || 0;
  if (!left) return 0;
  const days = Math.floor((Number(now) - left) / DAY) + 1;
  return Math.max(1, Math.min(totalDays(t), days));
}

/** 到点时刻（出发 + 总天数）。`due()` 用它，而不是固定的 planMs。 */
export function dueAt(travel) {
  const t = travel && typeof travel === 'object' ? travel : {};
  const left = Number(t.leftAt) || 0;
  if (!left) return 0;
  return left + totalDays(t) * DAY;
}

/** 距离下一次"天的边界"还有多久（用于决定多久推进一次）。 */
export function msToNextDay(travel, now) {
  const t = travel && typeof travel === 'object' ? travel : {};
  const left = Number(t.leftAt) || 0;
  if (!left) return 0;
  const elapsed = Number(now) - left;
  const next = (Math.floor(elapsed / DAY) + 1) * DAY;
  return Math.max(0, left + next - Number(now));
}

function hash32(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

const DAY_LINES = Object.freeze([
  '它在路边坐了一会儿，说这里的风比家里软。',
  '它把包放下来歇了歇，顺手捡了一片叶子。',
  '今天走得不快，它说不想把路走成任务。',
  '它在一家小店门口停住，闻了很久。',
  '它说昨天梦见了家里的天花板。',
  '它拍了张照片，说光刚好，但没拍好。',
]);

/**
 * 推进到"今天"：补齐错过的天，生成每段的明信片，并给出当天的选择。
 * 不选就默认继续（`pending` 只保留最新一天）。
 * @returns {{travel:object, mailed:object[], advanced:boolean}}
 */
export function advanceDays(travel, now) {
  const t = travel && typeof travel === 'object' ? travel : {};
  if (t.status !== 'away') return { travel: t, mailed: [], advanced: false };
  const at = Number(now) || 0;
  const total = totalDays(t);
  const day = dayIndexOf(t, at);
  const last = Math.max(0, Math.floor(Number(t.lastDay) || 0));
  if (day <= last) return { travel: t, mailed: [], advanced: false };

  const segments = (Array.isArray(t.segments) ? t.segments : []).slice(-12);
  const mailed = [];
  for (let d = last + 1; d <= day; d++) {
    const seed = String(t.dest || '') + ':' + String(t.leftAt || 0) + ':' + d;
    const line = DAY_LINES[hash32(seed) % DAY_LINES.length];
    const seg = { day: d, at: (Number(t.leftAt) || 0) + (d - 1) * DAY, text: line, textSource: 'template' };
    segments.push(seg);
    mailed.push(seg);
  }
  const next = { ...t, lastDay: day, segments };
  // 出发当天不提问（玩家刚决定过）；过完一天、进入第 2 天及以后才给选择。
  // 最后一天也给：这正是"多留一天 / 抄近道"能生效的地方（到点才结算）。
  if (day >= 2 && day <= total) {
    next.pending = { day, at, expiresAt: at + DAY, options: ['stay', 'shortcut', 'feed'] };
  } else {
    next.pending = null;
  }
  return { travel: next, mailed, advanced: true };
}

/**
 * 玩家对当天做的选择。`kind` 不合法 / 没有 pending / 已经选过 → 原样返回。
 * @returns {{travel:object, applied:boolean, effect?:object}}
 */
export function applyDayChoice(travel, { kind, now } = {}) {
  const t = travel && typeof travel === 'object' ? travel : {};
  const def = DAY_CHOICES[kind];
  if (!def) return { travel: t, applied: false };
  const at = Number(now) || 0;
  // 守卫：只有在路上、选择属于当天、没过期、并且在给出的选项里才生效。
  // 以前 home 上的残留 pending 也能选，会在归来后扣库存。
  if (t.status !== 'away') return { travel: t, applied: false };
  const pending = t.pending && typeof t.pending === 'object' ? t.pending : null;
  if (!pending) return { travel: t, applied: false };
  if (at && Number(pending.expiresAt) > 0 && at > Number(pending.expiresAt)) return { travel: t, applied: false };
  const opts = Array.isArray(pending.options) && pending.options.length ? pending.options : ['stay', 'shortcut', 'feed'];
  if (opts.indexOf(kind) < 0) return { travel: t, applied: false };
  const log = (Array.isArray(t.choiceLog) ? t.choiceLog : []).slice(-12);
  const extra = Math.floor(Number(t.extraDays) || 0) + (def.days || 0);
  const next = {
    ...t,
    extraDays: Math.max(-MAX_EXTRA_DAYS, Math.min(MAX_EXTRA_DAYS, extra)),
    pending: null,
    choiceLog: [...log, { day: pending.day, kind, at: Number(now) || 0 }],
  };
  if (kind === 'feed') {
    next.dropFood = Math.max(0, Math.floor(Number(t.dropFood) || 0)) + 1;
    next.failChance = Math.max(0, (Number(t.failChance) || 0) + def.risk);
  }
  return { travel: next, applied: true, effect: def };
}
