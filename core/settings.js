/**
 * 设置的校验与夹取（纯函数）
 *
 * 原来长在 `/settings` 路由里：先算 patch、全部校验通过才写回（避免"报错了但已经改了"）。
 * 这条"要么全改、要么全不改"的性质值得单独测，所以搬出来。
 */

import { hhmmOf } from './economy.js';

/** 数值型设置的合法区间（含端点） */
export const SETTINGS_RANGE = {
  focusSec: [60, 86_400],
  shortBreakSec: [30, 3_600],
  longBreakSec: [30, 7_200],
  longEvery: [1, 12],
  // R71 对话/碎碎念
  chatMemoryRounds: [0, 30],
  whisperEveryMin: [5, 180],
};

/** 文本设置：最大字符数（按 Unicode 码点；超长整份拒绝，不静默截断） */
export const SETTINGS_TEXT = {
  chatPrompt: 600,
  whisperPrompt: 300,
};

/** 布尔开关：只认真正的 boolean，字符串 / 数字一律忽略 */
export const SETTINGS_BOOLEANS = [
  'quiet', 'dnd', 'sound', 'autoOpen', 'devUnlimitedWheel',
  // R71：点击音独立开关；对话/碎碎念/配图/物理/桌面
  'clickSound', 'chatEnabled', 'whisperEnabled', 'whisperImage', 'physics', 'desktop',
];

/** 发放时间点最多几个 */
export const MEAL_ISSUE_AT_MAX = 4;

/**
 * 把请求体校验成一份可以安全写进 settings 的补丁。
 * @returns {{patch: object, bad: string[]}} bad 非空表示整份拒绝（调用方不要写回）
 */
export function settingsPatch(body) {
  const b = body && typeof body === 'object' ? body : {};
  const patch = {};
  const bad = [];

  for (const k of SETTINGS_BOOLEANS) {
    if (typeof b[k] === 'boolean') patch[k] = b[k];
  }

  if (Array.isArray(b.mealIssueAt)) {
    const clean = [...new Set(b.mealIssueAt.map(hhmmOf).filter(Boolean))].sort().slice(0, MEAL_ISSUE_AT_MAX);
    if (clean.length) patch.mealIssueAt = clean;
    else bad.push('mealIssueAt');
  }

  for (const k of Object.keys(SETTINGS_TEXT)) {
    if (!(k in b)) continue;
    if (typeof b[k] !== 'string') { bad.push(k); continue; }
    const text = b[k].trim();
    if (Array.from(text).length > SETTINGS_TEXT[k]) { bad.push(k); continue; }
    patch[k] = text;
  }

  for (const k of Object.keys(SETTINGS_RANGE)) {
    if (!(k in b)) continue;
    const v = Math.round(Number(b[k]));
    const [lo, hi] = SETTINGS_RANGE[k];
    if (Number.isFinite(v) && v >= lo && v <= hi) patch[k] = v;
    else bad.push(k);
  }

  return { patch, bad };
}
