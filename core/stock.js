/**
 * 库存与发奖落账（纯函数）
 *
 * 完成一轮抽到什么、怎么进背包、满了怎么办、图鉴什么时候算集齐。
 * 只读入参、返回补丁，不改 state。
 *
 * `grantItem` 是"把一件东西放进背包"的唯一实现——完成奖励、饭点转盘、合成都用它，
 * 免得三处各写一遍「封顶 99 / 写历史 / 标图鉴 / 集齐成就」然后慢慢走偏。
 */

import { CATALOG } from './economy.js';

/** 同一种食材最多囤这么多 */
export const STACK_CAP = 99;
/** 奖励历史只留最近这么多条 */
export const REWARD_HISTORY_KEEP = 12;
/** 背包全满时折算成一口吃的：饱食 +15 */
export const FULL_BONUS_SATIETY = 15;

/**
 * 把一件食材放进背包：+1（封顶 99）、写奖励历史（只留 12 条）、标图鉴、必要时记"集齐"时间。
 * @returns {{inventory:object, rewardHistory:Array, unlocked:object, achievedAll:number}}
 */
export function grantItem(state, key, { now = 0 } = {}) {
  const s = state || {};
  const t = Number(now) || 0;
  const inventory = { ...(s.inventory && typeof s.inventory === 'object' ? s.inventory : {}) };
  inventory[key] = Math.min(STACK_CAP, (Number(inventory[key]) || 0) + 1);

  const rewardHistory = [...(Array.isArray(s.rewardHistory) ? s.rewardHistory : []), { key, at: t }]
    .slice(-REWARD_HISTORY_KEEP);

  const unlocked = { ...(s.unlocked && typeof s.unlocked === 'object' ? s.unlocked : {}) };
  if (!unlocked[key]) unlocked[key] = t;

  const achievedAll = Number(s.achievedAll) || 0;
  const all = achievedAll || (Object.keys(unlocked).length >= Object.keys(CATALOG).length ? t : 0);

  return { inventory, rewardHistory, unlocked, achievedAll: all };
}

/**
 * 把一份奖励落进背包。
 *
 * 规则（原样保留）：
 *   · 该食材满了 → 换成同类里还有空位的 → 再不行换任意有空位的 → 全满就折算饱食 +15；
 *   · 进背包时写 rewardHistory（只留 12 条）并标记图鉴解锁；
 *   · 无论如何都写 lastReward（前端拿它显示"刚拿到什么"）。
 */
export function applyReward(state, reward, { now = 0 } = {}) {
  const src = state || {};
  const t = Number(now) || 0;
  let out = reward && typeof reward === 'object' ? { ...reward } : { type: 'none' };
  let swapped = false;
  const patch = {};

  if (out.type === 'item') {
    if ((Number(src.inventory?.[out.key]) || 0) >= STACK_CAP) {
      const sameKind = Object.keys(CATALOG).find(
        (k) => CATALOG[k].kind === CATALOG[out.item?.kind] && (Number(src.inventory?.[k]) || 0) < STACK_CAP,
      );
      const anyKind = Object.keys(CATALOG).find((k) => (Number(src.inventory?.[k]) || 0) < STACK_CAP);
      const alt = sameKind || anyKind;
      if (alt) {
        out = { ...out, key: alt, item: CATALOG[alt] };
        swapped = true;
      } else {
        patch.canteen = { ...(src.canteen || {}), satiety: Math.min(100, (Number(src.canteen?.satiety) || 0) + FULL_BONUS_SATIETY) };
        out = { type: 'bonus', text: '塞不下了，这份直接进肚子（饱食 +15）' };
      }
    }
    if (out.type === 'item') Object.assign(patch, grantItem(src, out.key, { now: t }));
  }

  // 非物品分支也要给前端一份完整快照字段（保持 patch 形状稳定）
  if (!patch.inventory) {
    patch.inventory = { ...(src.inventory || {}) };
    patch.rewardHistory = [...(Array.isArray(src.rewardHistory) ? src.rewardHistory : [])];
    patch.unlocked = { ...(src.unlocked || {}) };
    patch.achievedAll = Number(src.achievedAll) || 0;
  }
  patch.lastReward = { ...out, at: t };

  return { patch, reward: out, swapped };
}
