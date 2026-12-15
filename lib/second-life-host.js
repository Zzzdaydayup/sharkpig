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
import { settleBentoReturn } from '../core/canteen.js';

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
  const tickNow = Number.isFinite(at) && at > 0 ? at : Date.now();
  // Travel V5.2：away→home 的这一拍要在 tick 前记下 wasAway / 当前 tripId，tick 后按 tripId 匹配便当。
  const wasAway = state.secondLife.status === 'away';
  const beforeTrip = wasAway && state.secondLife.trip && typeof state.secondLife.trip === 'object' ? state.secondLife.trip : null;
  const tripId = String((beforeTrip && beforeTrip.startedAt) || state.secondLife.awaySince || '');
  const r = tickSecondLife(state, {
    now: tickNow,
    inventory: state.inventory,
  });
  if (!r || !r.secondLife || !r.changed) return false;

  state.secondLife = r.secondLife;
  if (r.inventory && typeof r.inventory === 'object') state.inventory = r.inventory;

  // Travel V5.2 归来结算：无便当保底 50；有便当先保底 50 再加便当全额（封顶 100），写空饭盒回执。
  // 只改 state.canteen；不额外发邮票/饭票/任务奖励（secondLife 原有的归来 +10 邮票照旧）。
  // 与 secondLife 写回共用下面同一次 persist，不重复落盘。
  if (wasAway && r.secondLife.status === 'home') {
    const roundAt = Math.floor(tickNow);
    const returned = r.secondLife.returns.find((x) => x && x.at === roundAt) || r.secondLife.returns[0] || null;
    const settled = settleBentoReturn(state.canteen, { tripId, returnInfo: returned, now: tickNow });
    state.canteen = settled.canteen;
  }

  if (typeof persist === 'function') persist();
  return true;
}
