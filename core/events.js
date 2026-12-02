/**
 * 事件流（WP0）—— 纯函数
 *
 * 先记「发生了什么」，再按天汇总成日记录。这样做的理由：跨零点归属、事后补结算、
 * 改统计口径都只需要重跑聚合，不用在落盘那一刻把结论写死（写死的结论改起来要迁档）。
 *
 * 约定：
 * - 不读存档、不碰 HTTP、不起定时器；「现在几点」由调用方通过 now 传入，
 *   所以本模块可以脱离宿主秒级验证，测试也不依赖真实时钟。
 * - 一律返回补丁片段/新对象，不原地改入参：中途抛异常也不会留下半个状态。
 * - 所有入口对 null / undefined / 空数组兜底，聚合类函数不因脏数据抛异常。
 */

import { dayKey } from './economy.js';

/** 事件环上限：只留最近这么多条。更早的事件已经被日记录吸收，留着只是让存档变胖。 */
export const EVENT_CAP = 3000;

/** 日记录保留天数：一年，够看同比又不至于无限增长。 */
export const DAYS_KEEP = 365;

/**
 * 允许的事件种类（对外契约名单）。
 *
 * 这里只声明「客户端被允许上报什么」，**不做运行时校验**：appendEvent 不按它过滤 kind，
 * settleDay 也不靠它判断计数（那是下面的 COUNTED）。所以往名单里加名字不会改变任何运行时行为。
 * 真正的消费者是 WP3 的委托抽签（拿"当前真正会上报的事件"过滤委托）和 WP4 的能力过滤。
 * `pet.drag` / `panel.pin` 目前只是"允许上报"（客户端到 M2 才会发），不代表已经会上报。
 */
export const EVENT_KINDS = [
  'app.open', 'app.hide', 'panel.open', 'panel.close',
  'focus.start', 'focus.pause', 'focus.resume', 'focus.complete', 'focus.abandon',
  'feed', 'wheel', 'exchange', 'box.open', 'quest.claim',
  'pet.click', 'pet.poke', 'pet.drag', 'panel.pin', 'mood.change', 'dnd.toggle', 'night.work', 'arcade.play',
];

/** 会计入日记录的字段映射：只有这里列出的种类才动计数器，其余种类原样躺在事件流里 */
const COUNTED = {
  'app.open': 'opens',
  'panel.open': 'panels',
  'focus.complete': 'rounds',
  'focus.abandon': 'abandons',
  'feed': 'feeds',
  'wheel': 'wheels',
  'box.open': 'boxes',
  // pokes = 「今天点了我几下」（q_count 读它）：数的是点击 pet.click，
  // 不是 M2 的戳猪彩蛋 pet.poke——后者现在只进事件流、不进任何计数器，
  // 等它真上线再决定要不要单开 pokesHard，别让一个字段混进两种语义。
  'pet.click': 'pokes',
};

/** 夜里 5 点前算熬夜（00:00–04:59，05:00 整起不算） */
const NIGHT_END_HOUR = 5;

/**
 * 把入参收敛成一个合法 Date。
 * 缺 t 的脏事件固定落到纪元日，而不是「现在」——纯函数不能因为少传一个参数就依赖真实时钟。
 */
function asDate(ts) {
  const d = ts instanceof Date ? ts : new Date(Number(ts));
  return Number.isNaN(d.getTime()) ? new Date(0) : d;
}

/** 非负整数（seq 这类计数值用）：非法值回落到 fallback */
function toCount(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

/**
 * 本地日期键 'YYYY-MM-DD'。
 * 直接复用 economy.dayKey：全仓只保留一套「本地日」定义，跨模块比较日期键才不会错位。
 */
export function eventDay(ts) {
  return dayKey(asDate(ts));
}

/**
 * 追加一条事件，返回补丁片段。
 *
 * @param {{events?: object[], seq?: number}} [patch] 当前事件流（只读）
 * @param {string} kind 事件种类（不在这里白名单过滤：未知种类留着比静默丢事件更好查）
 * @param {any} value 事件负载（如 focus.complete 的 { sec }）
 * @param {number|Date} now 事件时间戳，由调用方给出
 * @returns {{events: object[], seq: number, event: {t:number,k:string,v:any,s:number}}}
 */
export function appendEvent(patch, kind, value, now) {
  const src = patch && typeof patch === 'object' ? patch : {};
  const prev = Array.isArray(src.events) ? src.events : [];
  // seq 只进不退：存档丢失/脏值就从 0 重新开始。回退会让「按 s 去重」的消费方
  // （委托进度记 lastSeq，s <= lastSeq 直接跳过）把新事件当成旧的丢掉。
  const seq = toCount(src.seq, 0);
  const t = now instanceof Date ? now.getTime() : Number(now);

  const event = {
    t: Number.isFinite(t) ? t : 0,
    k: String(kind ?? ''),
    v: value === undefined ? null : value,
    s: seq + 1,
  };

  // 环形淘汰：从最旧的一端切。旧事件已经被 settleDay 吸收，没必要留在流里。
  const events = prev.length >= EVENT_CAP
    ? [...prev.slice(prev.length - EVENT_CAP + 1), event]
    : [...prev, event];

  return { events, seq: event.s, event };
}

/**
 * 把某一天的事件聚合成一条日记录。
 *
 * @param {object[]} events 事件流（只读）
 * @param {string} day 'YYYY-MM-DD'
 * @param {object} [prev] 已有日记录：awayGaps 与未知字段必须原样带过去
 * @returns {{firstAt:number|null, lastAt:number|null, opens:number, panels:number,
 *   rounds:number, focusSec:number, abandons:number, feeds:number, pokes:number,
 *   wheels:number, boxes:number, night:boolean, awayGaps:number[]}}
 */
export function settleDay(events, day, prev) {
  const list = Array.isArray(events) ? events : [];
  const base = prev && typeof prev === 'object' ? prev : {};
  const key = typeof day === 'string' ? day : null;

  // 首末时刻取当天事件的 min/max，而不是数组首尾：事件流可能乱序到达或被裁剪过。
  // 空日没有首末时刻，用 null 而不是 0——0 会被消费方当成 1970 年的真实时间。
  const out = {
    firstAt: null,
    lastAt: null,
    opens: 0,
    panels: 0,
    rounds: 0,
    focusSec: 0,
    abandons: 0,
    feeds: 0,
    pokes: 0,
    wheels: 0,
    boxes: 0,
    night: false,
  };

  // day 不是字符串时没有「哪一天」可言：直接给零值，不抛异常
  for (const e of key === null ? [] : list) {
    if (!e || typeof e !== 'object') continue;
    const t = Number(e.t);
    if (!Number.isFinite(t)) continue;
    const d = new Date(t);
    if (Number.isNaN(d.getTime())) continue;
    if (dayKey(d) !== key) continue;

    const kind = String(e.k ?? '');
    const field = COUNTED[kind];
    if (field) out[field] += 1;

    // 只有 focus.complete 贡献时长：其它种类即使带了 v.sec 也不该算进专注
    if (kind === 'focus.complete') {
      const sec = Number(e.v && e.v.sec);
      if (Number.isFinite(sec) && sec > 0) out.focusSec += sec;
    }

    if (out.firstAt === null || t < out.firstAt) out.firstAt = t;
    if (out.lastAt === null || t > out.lastAt) out.lastAt = t;
    if (d.getHours() < NIGHT_END_HOUR) out.night = true;
  }

  // 离席是「实时」写进当日记录的（人离开时结算还没发生），跨天结算必须原样带过去；
  // 否则用户刚被记下的离席会在 0 点结算时凭空消失，这是本函数最容易写错的一条。
  // 顺带把 prev 里不认识的字段也铺回去：老存档/新字段互不覆盖，加字段不用迁档。
  return {
    ...base,
    ...out,
    awayGaps: Array.isArray(base.awayGaps) ? [...base.awayGaps] : [],
  };
}

/**
 * 往日记录里加一段离席（纯函数）。
 * 太短的离开不记：接杯水、伸个懒腰不该算「离席」，否则日记录全是噪声。
 *
 * @param {object} record 日记录（只读）
 * @param {number} minutes 离开时长（分钟）
 * @param {{minMinutes?: number}} [options] 记账门槛
 * @returns {object} 新的日记录
 */
export function addAwayGap(record, minutes, { minMinutes = 10 } = {}) {
  const rec = record && typeof record === 'object' ? record : {};
  const gaps = Array.isArray(rec.awayGaps) ? [...rec.awayGaps] : [];
  const m = Number(minutes);
  const floor = Number(minMinutes);

  // 非有限值（NaN / undefined）一律当「没离开」：宁可少记，也别往数组里塞 NaN
  if (!Number.isFinite(m)) return { ...rec, awayGaps: gaps };
  if (Number.isFinite(floor) && m < floor) return { ...rec, awayGaps: gaps };

  gaps.push(m);
  return { ...rec, awayGaps: gaps };
}

/**
 * 只保留末 N 天。
 * 键是 'YYYY-MM-DD'，字典序即时间序，所以不用解析成日期再比。
 *
 * @param {Record<string, object>} days 日记录表（只读）
 * @param {number} [keep] 保留天数
 * @returns {Record<string, object>}
 */
export function pruneDays(days, keep = DAYS_KEEP) {
  // 数组不是「按日期键的表」；当成空表处理，绝不把数字下标当日期键留着
  const src = days && typeof days === 'object' && !Array.isArray(days) ? days : {};
  // keep 允许 0（「全裁掉」是一个合法请求），所以这里不能复用 toCount 的「>0 才算数」
  const rawKeep = Number(keep);
  const n = Number.isFinite(rawKeep) ? Math.max(0, Math.floor(rawKeep)) : DAYS_KEEP;
  const keys = Object.keys(src).sort();
  if (keys.length <= n) return { ...src };

  const out = {};
  for (const k of keys.slice(keys.length - n)) out[k] = src[k];
  return out;
}
