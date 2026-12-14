/**
 * lib/travel-host.js —— 旅行在宿主侧的粘合
 *
 * 只做“什么时候结算 / 怎么把纯补丁写回 state”；规则全在 core/travel.js。
 * 这样 lib/index.js 不再为旅行长胖，也不新增第二套状态判定。
 */
import { gainOnce } from '../core/attributes.js';
import { due, settleTrip, normalizeTravel, startWander } from '../core/travel.js';
import { midDue, makeMid } from '../core/travel-mid.js';
import { advanceDays } from '../core/travel-days.js';
import { cityById } from '../core/cities.js';

/** 完成专注：体力每日 +1（同一本地日只给一次）。返回是否真的加了。 */
export function applyFocusVitality(state, day) {
  if (!state || !state.attrs) return false;
  if (state.attrs.vitalityDay === day) return false;
  const r = gainOnce(state.attrs, 'vitality', 1, 'focus:' + day);
  if (!r.gained) return false;
  state.attrs = r.attrs;
  state.attrs.vitalityDay = day;
  return true;
}

/**
 * 到点自动结算旅行：tick 每拍调用；只有“离开 ≥45 分钟”才会动。
 * persist 由调用方给，保持 SPEC-A5：状态先写，再 await/动画。
 */
export function tickTravel(state, now, { alive, persist } = {}) {
  if (typeof alive === 'function' && !alive()) return false;
  if (!state) return false;
  // 半路寄明信片：先于结算判定，保证"最后一天"也能收到一张（如果之前错过了）。
  const tr = normalizeTravel(state.travel);
  // Travel V3 接管后的旧系统：只有已经在途的旧行程还继续走完，不再自动排新的旧旅行/旧漫游。
  if (state.secondLife && tr.status !== 'away') return false;
  // 逐日推进（S2）：跨过 24 小时边界就寄一段、给当天一次选择。先于结算，保证最后一天也有信。
  if (tr.status === 'away' && tr.planDays > 0) {
    const adv = advanceDays(tr, now);
    if (adv.advanced) {
      state.travel = adv.travel;
      if (typeof persist === 'function') persist();
      return true;
    }
  }
  if (midDue(tr, now)) {
    const city = cityById(tr.dest);
    if (city) {
      state.travel = { ...tr, mid: makeMid({ travel: tr, city, now }) };
      if (typeof persist === 'function') persist();
      return true;
    }
  }
  // 自发出行（S4）：只在 idle 且条件+骰子都过时才走；走的时候和玩家出发一样落盘。
  if (!state.travel || state.travel.status === 'idle' || state.travel.status === undefined) {
    const w = startWander(state, { now, focusMs: Number(state.focusMs) || 0 });
    if (w && w.ok) {
      state.travel = w.travel;
      if (typeof persist === 'function') persist();
      return true;
    }
  }
  if (!due(state.travel, now)) return false;
  const r = settleTrip(state, { now });
  if (!r.ok) return false;
  state.travel = r.travel;
  state.attrs = r.attrs;
  state.postcards = r.postcards;
  state.destinations = r.destinations;
  state.souvenirs = r.souvenirs;
  // 觅食带回来的吃的：结算补丁里的库存增量（只有自发出行会给）
  if (r.inventory && typeof r.inventory === 'object') {
    const inv = { ...(state.inventory && typeof state.inventory === 'object' ? state.inventory : {}) };
    for (const [k, n] of Object.entries(r.inventory)) inv[k] = Math.max(0, (Number(inv[k]) || 0) + (Number(n) || 0));
    state.inventory = inv;
  }
  if (typeof persist === 'function') persist();
  return true;
}
