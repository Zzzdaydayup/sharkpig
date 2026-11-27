/**
 * 食堂数值（纯函数）
 *
 * 饱食/水分的时间衰减、能不能喂、喂一口涨多少。
 * 不读文件、不看真实时钟（`now` 由调用方传）、不碰宠物。
 *
 * 两条踩过的坑写在这里，别再散回 tick：
 *   · 离线/睡眠最多按 8 小时结算，否则一觉醒来直接见底；
 *   · 系统时间被回拨（变成负数）时不能永久冻结衰减，要把基准时间往前推。
 */

import { FEED_VALUE } from './economy.js';

/** 每掉 1 点要多少分钟 */
export const DECAY_MIN_PER_POINT = { satiety: 15, thirst: 15 };
/** 一次最多结算多久（分钟） */
export const MAX_DECAY_MINUTES = 8 * 60;
/** 低于这个间隔不动手（避免每秒写盘） */
export const DECAY_EPSILON_MIN = 0.05;
/** 好饱阈值：到这儿就拒食（`fullNow` 例外见 canFeed） */
export const FULL_GUARD = 95;

/**
 * 时间衰减。
 * @returns {{patch: {satiety?:number, thirst?:number, lastDecayAt:number}, minutes:number, decayed:boolean}}
 */
export function decayCanteen(canteen, { now, maxMinutes = MAX_DECAY_MINUTES } = {}) {
  const c = canteen || {};
  const t = Number(now);
  const last = Number(c.lastDecayAt) || t;
  const rawMin = (t - last) / 60_000;
  const minutes = Math.min(rawMin, maxMinutes);

  // 时间回拨 / 非有限值：只把基准推到现在，不衰减
  if (!Number.isFinite(minutes) || minutes < 0) {
    return { patch: { lastDecayAt: t }, minutes: 0, decayed: false };
  }
  if (minutes <= DECAY_EPSILON_MIN) {
    return { patch: { lastDecayAt: last }, minutes, decayed: false };
  }
  const satietyNow = Number(c.satiety) || 0;
  const thirstNow = Number(c.thirst) || 0;
  return {
    patch: {
      satiety: Math.max(0, satietyNow - minutes / DECAY_MIN_PER_POINT.satiety),
      thirst: Math.max(0, thirstNow - minutes / DECAY_MIN_PER_POINT.thirst),
      lastDecayAt: t,
    },
    minutes,
    decayed: true,
  };
}

/** 一口食物涨多少：零食主涨饱食、饮料主涨水分，另一边只涨一点 */
export function feedGain(item) {
  const v = FEED_VALUE[item?.rarity] ?? 22;
  return item?.kind === 'snack' ? { food: v, water: 3 } : { food: 2, water: v };
}

/**
 * 能不能喂。
 * 好饱（full）状态允许继续喂零食——用户否决过「好饱禁止喂食」，95 阈值不再拦。
 */
export function canFeed(canteen, item, { fullNow = false } = {}) {
  const c = canteen || {};
  if (item?.kind === 'snack' && (Number(c.satiety) || 0) >= FULL_GUARD && !fullNow) {
    return { ok: false, reason: 'too-full' };
  }
  if (item?.kind === 'drink' && (Number(c.thirst) || 0) >= FULL_GUARD) {
    return { ok: false, reason: 'too-full' };
  }
  return { ok: true, reason: 'ok' };
}

/**
 * 实际喂一口：返回新的数值与"真正涨了多少 / 溢出多少"（前端展示用，保留一位小数）。
 * 不扣库存——库存是另一层（core/stock.js）。
 */
export function applyFeed(canteen, item) {
  const c = canteen || {};
  const gain = feedGain(item);
  const beforeSat = Number(c.satiety) || 0;
  const beforeThi = Number(c.thirst) || 0;
  const satiety = Math.min(100, beforeSat + gain.food);
  const thirst = Math.min(100, beforeThi + gain.water);
  return {
    patch: { satiety, thirst },
    gain,
    applied: {
      food: Math.round((satiety - beforeSat) * 10) / 10,
      drink: Math.round((thirst - beforeThi) * 10) / 10,
      overflow: Math.round(Math.max(0, beforeSat + gain.food - 100) * 10) / 10,
    },
  };
}
