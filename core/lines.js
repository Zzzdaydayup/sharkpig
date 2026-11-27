/**
 * 台词与说话节流（纯函数）
 *
 * 宠物"什么时候能说、说哪句"是产品规则，不是 IO：
 *   · 强制状态被点/点菜单时的回应（6 秒节流、不重复上一句）；
 *   · 好饿/好渴时的碎碎念（12~25 分钟一次、每小时 ≤3 次、23–07 静默、面板开着不说、不连说同一句）。
 *
 * 这里只算「能不能说 + 说哪句 + 记账后下一次什么时候」，`pet.say` 留在调用方。
 */

import { MUTTER_LINES, MUTTER_ANIM, MUTTER_MIN_MS, MUTTER_MAX_MS, MUTTER_HOURLY_MAX, mutterGate } from './mood.js';

/** 强制状态下的回应台词：点击被拦、或从菜单选动作时，让它说一句 */
export const MOOD_SAY = {
  full: {
    click: [
      '别戳了…撑得慌，动不了',
      '吃太饱了，让我躺会儿',
      '嗝…（肚皮朝上装死）',
      '肚子好胀，起不来',
      '再点我就赖着不动了',
      '刚吃完，消化中…',
    ],
    menu: [
      '菜单我看见了，但我懒得动',
      '你要干嘛…我起不来',
      '等我消化完再说吧',
      '这时候开番茄钟？那我躺着陪你',
      '别安排事了，先让我躺平',
    ],
  },
  faint: {
    click: [
      '……（没反应）',
      '（眼冒金星）别晃了…头晕',
      '水…给我口水…',
      '（舌头耷拉着，说不出话）',
      '（听见了，可身体不听使唤）',
      '……唔……',
    ],
    menu: [
      '（昏迷中，无法回应）',
      '菜单…看不清…',
      '（只有微弱的呼吸声）',
      '（动了动耳朵，没有更多反应）',
      '……',
    ],
  },
};

/** 同一句回应至少隔这么久 */
export const MOOD_SAY_THROTTLE_MS = 6000;
/** 碎碎念记满上限时退避多久 */
export const MUTTER_RETRY_MS = 5 * 60_000;
/** 每小时上限的统计窗口 */
export const MUTTER_WINDOW_MS = 3_600_000;

/**
 * 强制状态下说一句的决策（节流 + 不重复上一句）。
 * @returns {{ok:true, text:string} | {ok:false, reason:string, text?:string}}
 */
export function planMoodSay({ code, kind = 'click', last = { text: '', at: 0 }, now = 0, rand = Math.random } = {}) {
  const pool = (MOOD_SAY[code] || {})[kind === 'menu' ? 'menu' : 'click'];
  if (!pool || !pool.length) return { ok: false, reason: 'no-lines' };
  const t = Number(now);
  if (t - Number(last.at || 0) < MOOD_SAY_THROTTLE_MS) return { ok: false, reason: 'throttled', text: last.text };
  const cand = pool.filter((x) => x !== last.text);
  const text = cand[Math.floor(rand() * cand.length)] || pool[0];
  return { ok: true, text };
}

/** 下一次碎碎念的间隔：12~25 分钟随机 */
export function randMutterGap(rand = Math.random) {
  return MUTTER_MIN_MS + Math.round(rand() * (MUTTER_MAX_MS - MUTTER_MIN_MS));
}

/** 启动时按「上次说过的时间」推算下一次（时钟回拨/未来时间一律当作没说过） */
export function nextMutterClock({ lastAt, now, rand = Math.random } = {}) {
  const t = Number(now);
  let last = Number(lastAt) || 0;
  if (!Number.isFinite(last) || last < 0 || last > t) last = 0;
  let at = (last > 0 ? last : t) + randMutterGap(rand);
  if (at <= t) at = t + randMutterGap(rand);
  return at;
}

/** 只留最近一小时内的碎碎念时间戳 */
export function pruneMutterLog(log, now) {
  const t = Number(now);
  return (Array.isArray(log) ? log : []).filter((x) => Number.isFinite(Number(x)) && t - Number(x) < MUTTER_WINDOW_MS);
}

/** 选一句，尽量不重复上一句 */
export function pickMutterText({ code, lastText, rand = Math.random } = {}) {
  const pool = MUTTER_LINES[code] || [];
  if (!pool.length) return '';
  const fresh = pool.filter((t) => t !== lastText);
  const from = fresh.length ? fresh : pool;
  return from[Math.floor(rand() * from.length)];
}

/**
 * 一次碎碎念的完整决策：到点了吗 → 门禁（心情/相位/勿扰/面板/静默/小时上限）→ 选句 → 记账。
 * @returns {{ok:boolean, reason?:string, text?:string, anim?:string, at?:number, nextAt?:number, log?:number[]}}
 */
export function planMutter({
  moodCode, phase, dnd = false, panelOpen = false, quiet = false,
  now, nextAt = 0, recentLog = [], lastText = '', rand = Math.random,
} = {}) {
  const t = Number(now);
  if (moodCode !== 'hungry' && moodCode !== 'thirsty') return { ok: false, reason: 'not-hungry' };
  if (t < Number(nextAt)) return { ok: false, reason: 'not-due' };

  const log = pruneMutterLog(recentLog, t);
  const gate = mutterGate({ moodCode, phase, dnd, panelOpen, quiet, recent: log.length });
  if (!gate.ok) {
    return gate.reason === 'hourly-limit'
      ? { ok: false, reason: gate.reason, nextAt: t + MUTTER_RETRY_MS }
      : { ok: false, reason: gate.reason };
  }

  const text = pickMutterText({ code: moodCode, lastText, rand });
  if (!text) return { ok: false, reason: 'no-lines' };

  return {
    ok: true,
    text,
    anim: MUTTER_ANIM[moodCode],
    at: t,
    nextAt: t + randMutterGap(rand),
    log: [...log, t].slice(-MUTTER_HOURLY_MAX * 2),
  };
}
