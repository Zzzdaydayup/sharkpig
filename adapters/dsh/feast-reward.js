/**
 * 打鲨猪 · 金锅大满贯 v2 —— 结算奖励路由（独立小路由，避免动主 routes.js 的并发改动）
 *
 * POST /sharkpig-games/feast/reward
 *   body: { win: true, total: 0..400 }
 *
 * 规则（2026-12-16 用户拍板）：
 *   · 只有成功上菜、走完四段后才由客户端调用；失败/重来不调用。
 *   · 奖励按四段总分统一换算：满分 400 → 饱食 +100、渴度 +100（线性）；
 *     两项都不按环节拆分。
 *   · 每天只有第一次成功有奖励：canteen.lastFeastRewardDay 记录本地日期键；
 *     后续成功返回 already=true、实际 +0，不重复写。
 *   · 食堂两项上限 100：按实际增加量回报；已满则如实返回 0。
 *   · 每次请求只结算一次；重复请求（同一局重试）由当天标记挡住。
 */

import { dayKey } from '../../core/economy.js';
import { reconcileMood } from '../../core/mood.js';

function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
function round1(v) { return Math.round(v * 10) / 10; }

/** 纯函数：由四段总分与当前食堂数值算这一顿的奖励（不读写 IO）。 */
export function computeFeastReward(total, currentSatiety, currentThirst) {
  const t = clamp(Math.round(Number(total) || 0), 0, 400);
  const desired = Math.round((t / 400) * 100);
  const beforeSat = clamp(Number(currentSatiety) || 0, 0, 100);
  const beforeThi = clamp(Number(currentThirst) || 0, 0, 100);
  const afterSat = clamp(beforeSat + desired, 0, 100);
  const afterThi = clamp(beforeThi + desired, 0, 100);
  return {
    total: t,
    reward: desired,
    satiety: round1(afterSat),
    thirst: round1(afterThi),
    before: { satiety: round1(beforeSat), thirst: round1(beforeThi) },
    applied: {
      food: round1(afterSat - beforeSat),
      drink: round1(afterThi - beforeThi),
      overflow: round1(Math.max(0, beforeSat + desired - 100) + Math.max(0, beforeThi + desired - 100)),
    },
  };
}

/**
 * 返回一个与 routes.js 同形的 handler：处理了返回 true，不是自己的路由返回 false。
 */
export function createFeastRewardHandler(deps) {
  const ROUTE = typeof deps.ROUTE === 'string' ? deps.ROUTE : '/sharkpig-games';
  return async function handleFeastReward(req, res) {
    try {
      const url = new URL(req.url ?? '/', 'http://127.0.0.1');
      const rest = url.pathname.slice(ROUTE.length) || '/';
      if (rest !== '/feast/reward' || req.method !== 'POST') return false;

      const state = deps.state;
      const c = state && state.canteen;
      if (!c || typeof c !== 'object') {
        deps.json(res, 500, { ok: false, reason: 'no-canteen' });
        return true;
      }
      // 出门期间没有打鲨猪入口；即使直接请求也不改食堂/不写奖励日。
      if ((state.secondLife && state.secondLife.status === 'away')
        || (state.travel && state.travel.status === 'away')) {
        deps.json(res, 200, { ok: false, reason: 'away' });
        return true;
      }
      const body = await deps.readJsonBody(req);
      if (!body || typeof body !== 'object') {
        deps.json(res, 400, { ok: false, reason: 'bad-request' });
        return true;
      }
      const now = typeof deps.nowMs === 'function' ? deps.nowMs() : Date.now();
      const day = dayKey(new Date(now));
      if (body.win !== true) {
        deps.json(res, 200, { ok: true, win: false, already: false, day, total: 0, reward: 0,
          applied: { food: 0, drink: 0, overflow: 0 }, satiety: round1(Number(c.satiety) || 0), thirst: round1(Number(c.thirst) || 0) });
        return true;
      }
      if (c.lastFeastRewardDay === day) {
        deps.json(res, 200, {
          ok: true, win: true, already: true, day,
          total: clamp(Math.round(Number(body.total) || 0), 0, 400),
          reward: 0, applied: { food: 0, drink: 0, overflow: 0 },
          satiety: round1(Number(c.satiety) || 0), thirst: round1(Number(c.thirst) || 0),
          reason: 'daily-claimed',
        });
        return true;
      }
      const calc = computeFeastReward(body.total, c.satiety, c.thirst);
      // 只落真正改变的值；记录今天已领（即使食堂已满，今天首次成功也算已用，后续不重复发）。
      c.satiety = clamp(calc.satiety, 0, 100);
      c.thirst = clamp(calc.thirst, 0, 100);
      c.lastFeastRewardDay = day;
      try { reconcileMood(c, now, { userAction: true }); } catch (_) { /* mood 失败不能挡住发奖 */ }
      try { deps.persist(); } catch (err) {
        deps.json(res, 500, { ok: false, reason: 'persist-failed' });
        return true;
      }
      try { if (typeof deps.syncMenu === 'function') await deps.syncMenu(true); } catch (_) { /* 菜单非关键 */ }
      deps.json(res, 200, {
        ok: true, win: true, already: false, day,
        total: calc.total, reward: calc.reward,
        applied: calc.applied, satiety: calc.satiety, thirst: calc.thirst,
      });
      return true;
    } catch (err) {
      try { deps.json(res, 500, { ok: false, reason: 'server-error' }); } catch (_) { /* ignore */ }
      return true;
    }
  };
}
