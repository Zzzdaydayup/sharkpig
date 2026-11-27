/**
 * 库存与发奖落账（纯函数）
 *
 * 完成一轮抽到什么、怎么进背包、满了怎么办、图鉴什么时候算集齐。
 * 只读入参、返回补丁，不改 state。
 */

import { CATALOG } from './economy.js';

/** 同一种食材最多囤这么多 */
export const STACK_CAP = 99;
/** 奖励历史只留最近这么多条 */
export const REWARD_HISTORY_KEEP = 12;
/** 背包全满时折算成一口吃的：饱食 +15 */
export const FULL_BONUS_SATIETY = 15;

/**
 * 把一份奖励落进背包。
 *
 * 规则（原样保留）：
 *   · 该食材满了 → 换成同类里还有空位的 → 再不行换任意有空位的 → 全满就折算饱食 +15；
 *   · 进背包时写 rewardHistory（只留 12 条）并标记图鉴解锁；
 *   · 无论如何都写 lastReward（前端拿它显示"刚拿到什么"）。
 *
 * @param {object} state 当前存档（只读）
 * @param {{type:string, key?:string, item?:object, text?:string}} reward
 * @param {{now:number}} opts
 * @returns {{patch: object, reward: object, swapped: boolean}}
 */
export function applyReward(state, reward, { now } = {}) {
  const src = state || {};
  const inventory = { ...(src.inventory && typeof src.inventory === 'object' ? src.inventory : {}) };
  const rewardHistory = Array.isArray(src.rewardHistory) ? [...src.rewardHistory] : [];
  const unlocked = { ...(src.unlocked && typeof src.unlocked === 'object' ? src.unlocked : {}) };
  const patch = {};
  let out = reward && typeof reward === 'object' ? { ...reward } : { type: 'none' };
  let swapped = false;

  if (out.type === 'item') {
    // 满了就换一个：先同类，再任意，都不行就给饱食
    if ((Number(inventory[out.key]) || 0) >= STACK_CAP) {
      const sameKind = Object.keys(CATALOG).find(
        (k) => CATALOG[k].kind === CATALOG[out.item?.kind] && (Number(inventory[k]) || 0) < STACK_CAP,
      );
      const anyKind = Object.keys(CATALOG).find((k) => (Number(inventory[k]) || 0) < STACK_CAP);
      const alt = sameKind || anyKind;
      if (alt) {
        out = { ...out, key: alt, item: CATALOG[alt] };
        swapped = true;
      } else {
        const satiety = Math.min(100, (Number(src.canteen?.satiety) || 0) + FULL_BONUS_SATIETY);
        patch.canteen = { ...(src.canteen || {}), satiety };
        out = { type: 'bonus', text: '塞不下了，这份直接进肚子（饱食 +15）' };
      }
    }
    if (out.type === 'item') {
      inventory[out.key] = Math.min(STACK_CAP, (Number(inventory[out.key]) || 0) + 1);
      rewardHistory.push({ key: out.key, at: Number(now) || 0 });
      if (!unlocked[out.key]) unlocked[out.key] = Number(now) || 0;
    }
  }

  patch.inventory = inventory;
  patch.rewardHistory = rewardHistory.slice(-REWARD_HISTORY_KEEP);
  patch.unlocked = unlocked;
  // 集齐 12 种写成就时间
  const achievedAll = Number(src.achievedAll) || 0;
  patch.achievedAll = achievedAll || (Object.keys(unlocked).length >= Object.keys(CATALOG).length ? Number(now) || 0 : 0);
  patch.lastReward = { ...out, at: Number(now) || 0 };

  return { patch, reward: out, swapped };
}
