/**
 * 转盘与合成（纯函数）
 *
 * 两条"发东西"的路径：
 *   · 饭点转盘 `/meal`：抽一格、扣一张饭票、进背包；
 *   · 合成 `/exchange`：3 份低档 → 1 份同类别的高一档，优先给没解锁过的。
 *
 * 都不读盘、不发请求；随机源可注入，测试不再靠概率。
 * 进背包（封顶、图鉴、奖励历史）复用 core/stock.js 的 grantItem，避免两套规则走偏。
 */

import { CATALOG, WHEEL, RARITY_ORDER, MEAL_TOKEN_MAX } from './economy.js';
import { grantItem, STACK_CAP } from './stock.js';

/**
 * 合成：3 份同种 → 1 份同类高一档。
 * @returns {{ok:boolean, reason?:string, toKey?:string, patch?:object}}
 */
export function exchangePlan(state, key, { now = 0, rand = Math.random } = {}) {
  const s = state || {};
  const item = CATALOG[key];
  if (!item) return { ok: false, reason: 'unknown-item' };
  if ((Number(s.inventory?.[key]) || 0) < 3) return { ok: false, reason: 'not-enough' };

  const idx = RARITY_ORDER.indexOf(item.rarity);
  const nextRarity = RARITY_ORDER[idx + 1];
  if (!nextRarity) return { ok: false, reason: 'max-rarity' };

  let next = Object.keys(CATALOG).filter(
    (k) => CATALOG[k].kind === item.kind && CATALOG[k].rarity === nextRarity && (Number(s.inventory?.[k]) || 0) < STACK_CAP,
  );
  if (!next.length) return { ok: false, reason: 'no-target' };

  // 优先给还没解锁过的：提高"集齐图鉴"的确定性
  const unowned = next.filter((k) => !(s.unlocked || {})[k]);
  if (unowned.length) next = unowned;

  const toKey = next[Math.floor(rand() * next.length)];
  const inventory = { ...(s.inventory || {}) };
  inventory[key] = (Number(inventory[key]) || 0) - 3;
  if (inventory[key] <= 0) delete inventory[key];

  const patch = grantItem({ ...s, inventory }, toKey, { now });
  return { ok: true, from: key, toKey, spent: 3, patch };
}

/**
 * 饭点转盘：抽一格进背包；成功拿到才扣票（全满时也照扣，和线上一致）。
 * @returns {{ok:boolean, reason?:string, index?:number, key?:string, item?:object, patch?:object}}
 */
export function wheelPlan(state, { now = 0, rand = Math.random, unlimited = false } = {}) {
  const s = state || {};
  const c = s.canteen || {};
  const tokens = Math.max(0, Math.min(MEAL_TOKEN_MAX, Math.round(Number(c.tokens) || 0)));
  if (!unlimited && tokens < 1) return { ok: false, reason: 'no-token' };

  const index = Math.floor(rand() * WHEEL.length);
  let key = WHEEL[index];
  const inv = s.inventory || {};
  if ((Number(inv[key]) || 0) >= STACK_CAP) {
    const alt = WHEEL.find((k) => (Number(inv[k]) || 0) < STACK_CAP);
    if (alt) key = alt;
  }
  const item = CATALOG[key];
  if (!item) return { ok: false, reason: 'empty-pool' };

  const patch = grantItem(s, key, { now });
  patch.tokens = unlimited ? tokens : Math.max(0, tokens - 1);
  // 领到就是领到：不"饿了就当场吃掉"（用户反馈过抽到却被自动吃掉，像丢了东西）
  return { ok: true, index, key, item, patch, ate: false, applied: null };
}
