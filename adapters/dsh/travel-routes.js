/**
 * adapters/dsh/travel-routes.js —— 旅行/属性/护照的 HTTP 壳
 *
 * 只做 body → core 纯函数 → 写回 deps.state → persist → 返回投影。
 * 拆出来是为了让 routes.js 不再继续变胖（架构棘轮 1550）。
 */
import { readFile, stat } from 'node:fs/promises';
import { packTrip, settleTrip, readCard, collectCard, unlockedCity, uniqueStamps, fillWater, pickApples, normalizeTravel } from '../../core/travel.js';
import { applyDayChoice } from '../../core/travel-days.js';
import { CITY_BY_CARD, cityById } from '../../core/cities.js';
import { fallbackBrief } from '../../core/travel-brief.js';
import { planRoute } from '../../core/travel-route.js';
import { composeTravelPs, composeTravelBrief, composeMidLine, composeFailLine, composeWanderNote } from './travel-llm.js';

/**
 * @returns {Promise<boolean>} 是否已处理（false = 不是旅行路由）
 */
export async function handleTravelRoutes(req, res, rest, ctx) {
  const { state, persist, nowMs, snapshot, json, readJsonBody, llmCtx } = ctx;
  if (rest.startsWith('/travel/art/') && req.method === 'GET') {
    const name = decodeURIComponent(rest.slice('/travel/art/'.length)).replace(/[^A-Za-z0-9._-]/g, '');
    try {
      const file = new URL('../../assets/travel/' + name, import.meta.url);
      const st = await stat(file);
      // 素材会被替换（改了图但文件名不变）：只靠长缓存会让浏览器一直用旧图。
      // 用「大小 + mtime」当 ETag：没变就 304，换了图下次请求立刻生效。
      const etag = '"' + st.size.toString(16) + '-' + Math.floor(st.mtimeMs).toString(16) + '"';
      if (req.headers['if-none-match'] === etag) {
        res.statusCode = 304;
        res.setHeader('etag', etag);
        res.setHeader('cache-control', 'no-cache');
        return res.end(), true;
      }
      const buf = await readFile(file);
      res.statusCode = 200;
      res.setHeader('content-type', name.endsWith('.png') ? 'image/png' : 'image/jpeg');
      res.setHeader('cache-control', 'no-cache');
      res.setHeader('etag', etag);
      return res.end(buf), true;
    } catch {
      return json(res, 404, { ok: false, reason: 'not-found' }), true;
    }
  }
  // 城市照片（100 城各自一张）：只认 assets/travel/photos/<id>.jpg，文件名必须是安全字符。
  if (rest.startsWith('/travel/photo/') && req.method === 'GET') {
    const raw = rest.slice('/travel/photo/'.length);
    let name = '';
    try { name = decodeURIComponent(raw); } catch { name = ''; }
    if (!/^[a-z0-9][a-z0-9-]*\.jpg$/.test(name)) return json(res, 404, { ok: false, reason: 'not-found' }), true;
    try {
      const file = new URL('../../assets/travel/photos/' + name, import.meta.url);
      const st = await stat(file);
      const etag = '"p' + st.size.toString(16) + '-' + Math.floor(st.mtimeMs).toString(16) + '"';
      if (req.headers['if-none-match'] === etag) {
        res.statusCode = 304;
        res.setHeader('etag', etag);
        res.setHeader('cache-control', 'no-cache');
        return res.end(), true;
      }
      const buf = await readFile(file);
      res.statusCode = 200;
      res.setHeader('content-type', 'image/jpeg');
      res.setHeader('cache-control', 'no-cache');
      res.setHeader('etag', etag);
      return res.end(buf), true;
    } catch {
      return json(res, 404, { ok: false, reason: 'not-found' }), true;
    }
  }
  // 院子：池塘打水 / 树上摘苹果。两者都只动 travel.garden，和食堂库存完全隔离。
  if (rest === '/travel/water' && req.method === 'POST') {
    const r = fillWater(state, { now: nowMs() });
    if (!r.ok) return json(res, 400, { ok: false, reason: r.reason }), true;
    state.travel.garden = r.garden;
    persist();
    return json(res, 200, snapshot()), true;
  }
  if (rest === '/travel/apple' && req.method === 'POST') {
    const r = pickApples(state, { now: nowMs() });
    if (!r.ok) return json(res, 400, { ok: false, reason: r.reason }), true;
    state.travel.garden = r.garden;
    persist();
    return json(res, 200, { ...snapshot(), picked: r.ripe }), true;
  }
  if (rest === '/travel/route' && req.method === 'POST') {
    const body = await readJsonBody(req);
    if (!body) return json(res, 400, { ok: false, reason: 'bad-request' }), true;
    const city = cityById(typeof body.dest === 'string' ? body.dest : '');
    if (!city) return json(res, 400, { ok: false, reason: 'bad-dest' }), true;
    const stamps = uniqueStamps(state.destinations);
    if (!unlockedCity(city, state.attrs, stamps)) return json(res, 400, { ok: false, reason: 'locked' }), true;
    const via = (Array.isArray(body.via) ? body.via : [])
      .filter((x) => typeof x === 'string' && x !== city.id && cityById(x))
      .filter((x, i, a) => a.indexOf(x) === i)
      .slice(0, 2);
    const r = planRoute({ dest: city.id, via });
    if (!r || r.ok === false) return json(res, 400, { ok: false, reason: (r && r.reason) || 'bad-route' }), true;
    return json(res, 200, { ok: true, route: r.route }), true;
  }
  if (rest === '/travel/pack' && req.method === 'POST') {
    const body = await readJsonBody(req);
    if (!body) return json(res, 400, { ok: false, reason: 'bad-request' }), true;
    const r = packTrip(state, {
      dest: body.dest, slots: body.slots, now: nowMs(),
      premise: body.premise, choice: body.choice, via: body.via,
    });
    if (!r.ok) return json(res, 400, { ok: false, reason: r.reason, key: r.key || '' }), true;
    state.inventory = r.inventory;
    state.travel = r.travel;
    persist();
    return json(res, 200, snapshot()), true;
  }
  // 模型文案（S5）：明信片"此刻" / 失败自述。只在玩家真的打开时才调，每趟最多两次。
  // 模型不可用、超时、写得不合格 → 原样返回（模板文本保持 textSource: template），绝不空转。
  // 逐日选择（S2）：多留一天 / 抄近道 / 寄点吃的。不选也有默认（继续走）。
  if (rest === '/travel/choice' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const r = applyDayChoice(normalizeTravel(state.travel), { kind: body && body.kind, now: nowMs() });
    if (r.applied) {
      const merged = { ...r.travel };
      // 寄吃的：真的从库存扣一份（没有就退回选择，不让玩家白点）
      if (r.effect && r.effect.food) {
        const key = Object.keys(state.inventory || {}).find((k) => (Number(state.inventory[k]) || 0) > 0);
        if (!key) return json(res, 200, { ...snapshot(), ok: false, reason: 'no-food' }), true;
        state.inventory[key] = (Number(state.inventory[key]) || 0) - 1;
        if (state.inventory[key] <= 0) delete state.inventory[key];
      }
      state.travel = merged;
      persist();
    }
    return json(res, 200, snapshot()), true;
  }
  if (rest === '/travel/note' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const kind = body && (body.kind === 'fail' || body.kind === 'wander') ? body.kind : 'mid';
    const t = normalizeTravel(state.travel);
    const city = cityById(t.dest);
    if (!city) return json(res, 200, snapshot()), true;   // 闲时调用是空操作，不该 400
    if (kind === 'wander') {
      if (t.origin !== 'self' || !t.note || t.noteSource === 'model') return json(res, 200, snapshot()), true;
      const r = await composeWanderNote(llmCtx, { city, reason: t.wanderReason });
      if (r.ok && r.text) { state.travel = { ...t, note: r.text, noteSource: 'model' }; persist(); }
      return json(res, 200, snapshot()), true;
    }
    if (kind === 'mid') {
      if (!t.mid || t.mid.textSource === 'model') return json(res, 200, snapshot()), true;
      const r = await composeMidLine(llmCtx, { city, scene: t.mid.scene, day: t.mid.day });
      if (r.ok && r.text) {
        state.travel = { ...t, mid: { ...t.mid, text: r.text, textSource: 'model' } };
        persist();
      }
      return json(res, 200, snapshot()), true;
    }
    // fail：只有失败归来才有"为什么没走完"
    if (!t.failed || t.journalSource === 'model') return json(res, 200, snapshot()), true;
    const r = await composeFailLine(llmCtx, { city, hungry: t.hungry });
    if (r.ok && r.text) {
      state.travel = { ...t, journal: r.text, journalSource: 'model' };
      persist();
    }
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
  if (rest === '/travel/brief' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const cityId = body && typeof body.cityId === 'string' ? body.cityId : '';
    const city = cityById(cityId);
    if (!city) return json(res, 400, { ok: false, reason: 'bad-city' }), true;
    state.briefs = state.briefs && typeof state.briefs === 'object' ? state.briefs : {};
    if (state.briefs[cityId] && state.briefs[cityId].choices) {
      return json(res, 200, { ok: true, brief: state.briefs[cityId], cached: true }), true;
    }
    const r = await composeTravelBrief(llmCtx, { city });
    const brief = r.ok ? r.brief : fallbackBrief(city);
    if (r.ok) {
      state.briefs[cityId] = { ...brief, at: nowMs() };
      const keys = Object.keys(state.briefs);
      if (keys.length > 100) for (const k of keys.slice(0, keys.length - 100)) delete state.briefs[k];
      persist();
    }
    return json(res, 200, { ok: true, brief, ai: !!r.ok, reason: r.ok ? undefined : r.reason }), true;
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
    const r = await composeTravelPs(llmCtx, {
      city, card, attrs: state.attrs, style: state.travel.style,
      premise: state.travel.premise, choiceLabel: state.travel.choiceLabel,
      memories: state.postcards && state.postcards.memories,
    });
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
