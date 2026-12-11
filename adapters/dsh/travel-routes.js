/**
 * adapters/dsh/travel-routes.js —— 旅行/属性/护照的 HTTP 壳
 *
 * 只做 body → core 纯函数 → 写回 deps.state → persist → 返回投影。
 * 拆出来是为了让 routes.js 不再继续变胖（架构棘轮 1550）。
 */
import { packTrip, settleTrip, readCard, collectCard } from '../../core/travel.js';
import { CITY_BY_CARD } from '../../core/cities.js';
import { composeTravelPs } from './travel-llm.js';

/**
 * @returns {Promise<boolean>} 是否已处理（false = 不是旅行路由）
 */
export async function handleTravelRoutes(req, res, rest, ctx) {
  const { state, persist, nowMs, snapshot, json, readJsonBody, llmCtx } = ctx;
  if (rest === '/travel/pack' && req.method === 'POST') {
    const body = await readJsonBody(req);
    if (!body) return json(res, 400, { ok: false, reason: 'bad-request' }), true;
    const r = packTrip(state, { dest: body.dest, slots: body.slots, now: nowMs() });
    if (!r.ok) return json(res, 400, { ok: false, reason: r.reason, key: r.key || '' }), true;
    state.inventory = r.inventory;
    state.travel = r.travel;
    persist();
    return json(res, 200, snapshot()), true;
  }
  if (rest === '/travel/settle' && req.method === 'POST') {
    const r = settleTrip(state, { now: nowMs() });
    if (!r.ok) return json(res, 400, { ok: false, reason: r.reason }), true;
    state.travel = r.travel;
    state.attrs = r.attrs;
    state.postcards = r.postcards;
    state.destinations = r.destinations;
    state.souvenirs = r.souvenirs;
    persist();
    return json(res, 200, snapshot()), true;
  }
  if (rest === '/travel/read' && req.method === 'POST') {
    const r = readCard(state, { now: nowMs() });
    if (!r.ok) return json(res, 400, { ok: false, reason: r.reason }), true;
    state.travel = r.travel;
    if (r.attrs) state.attrs = r.attrs;
    if (r.postcards) state.postcards = r.postcards;
    persist();
    return json(res, 200, snapshot()), true;
  }
  if (rest === '/travel/collect' && req.method === 'POST') {
    const r = collectCard(state, { now: nowMs() });
    if (!r.ok) return json(res, 400, { ok: false, reason: r.reason }), true;
    state.travel = r.travel;
    if (r.postcards) state.postcards = r.postcards;
    persist();
    return json(res, 200, snapshot()), true;
  }
  if (rest === '/travel/ps' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const cardId = body && typeof body.cardId === 'string' ? body.cardId : '';
    const city = CITY_BY_CARD[cardId];
    const card = city ? city.cards.find((x) => x.id === cardId) : null;
    const owned = state.postcards && state.postcards.owned && state.postcards.owned[cardId];
    if (!card || (!owned && state.travel.cardId !== cardId)) {
      return json(res, 200, { ok: false, reason: 'no-card', ps: '下次带你去。' }), true;
    }
    state.cardPs = state.cardPs && typeof state.cardPs === 'object' ? state.cardPs : {};
    if (state.cardPs[cardId] && typeof state.cardPs[cardId].text === 'string') {
      return json(res, 200, { ok: true, ps: state.cardPs[cardId].text, cached: true }), true;
    }
    const r = await composeTravelPs(llmCtx, { city, card, attrs: state.attrs, style: state.travel.style });
    if (r.ok) {
      state.cardPs[cardId] = { text: r.ps, at: nowMs() };
      // 只留最近 200 条，避免 100 城把存档撑大
      const keys = Object.keys(state.cardPs);
      if (keys.length > 200) for (const k of keys.slice(0, keys.length - 200)) delete state.cardPs[k];
      persist();
      return json(res, 200, { ok: true, ps: r.ps, ai: true }), true;
    }
    return json(res, 200, { ok: true, ps: '下次带你去。', ai: false, reason: r.reason }), true;
  }
  return false;
}
