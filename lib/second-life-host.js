/**
 * lib/second-life-host.js —— 「它不在家的时候」在宿主侧的唯一粘合
 *
 * 只做：什么时候推进 / 把 core 的 immutable 结果写回 state / persist。
 * 规则、状态机、时间上限都在 core/second-life.js；这里不加第二套判断。
 *
 * 兼容策略：旧旅行还在途（state.travel.status === 'away'）时先让旧行程结算回家，
 * 避免同一只猪同时有两套「不在家」。旧旅行 idle/home 时不再自动外出；旧接口保留给历史测试。
 */
import { tickSecondLife, normalizeSecondLife } from '../core/second-life.js';

/**
 * @param {object} state 当前存档
 * @param {number} now 当前毫秒时刻（调用方给，便于测试）
 * @param {{alive?: () => boolean, persist?: () => void}} [deps]
 * @returns {boolean} 是否改了状态并需要落盘
 */
export function tickSecondLifeHost(state, now, { alive, persist } = {}) {
  if (typeof alive === 'function' && !alive()) return false;
  if (!state || typeof state !== 'object') return false;

  const legacy = state.travel && typeof state.travel === 'object' ? state.travel : null;
  if (legacy && legacy.status === 'away') return false;

  if (!state.secondLife || typeof state.secondLife !== 'object') {
    state.secondLife = normalizeSecondLife(null);
  }

  const at = Number(now);
  const r = tickSecondLife(state, {
    now: Number.isFinite(at) && at > 0 ? at : Date.now(),
    inventory: state.inventory,
  });
  if (!r || !r.secondLife || !r.changed) return false;

  state.secondLife = r.secondLife;
  if (r.inventory && typeof r.inventory === 'object') state.inventory = r.inventory;
  if (typeof persist === 'function') persist();
  return true;
}
