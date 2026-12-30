/**
 * adapters/dsh/life-routes.js —— Travel V3「它不在家的时候」的 HTTP 壳
 *
 * 只做：body → core/second-life 状态机 → 写回 state → persist → snapshot。
 * 规则全部在 core/second-life.js（旅行邮局在 core/second-life-gacha.js）；这里不决定何时出发、
 * 去哪、带什么、抽到哪张卡，也不做奖励。
 * 没有「出发/选城/路线」入口：玩家只能把东西放到门口，看它回来。
 * V3.1 新增 POST /life/gacha（正式用户操作，不需要 x-dsh-games-dev 头；V5 保留，前端不再调用）。
 * V5 新增 POST /life/capsule {count:1|10}（40 小生灵扭蛋，共享 gacha.stamps）与 POST /life/clover
 * （采一株三叶草 +1 邮票）；/life/art 先服务 assets/travel/v5、回落 v3、再回落 assets/travel 根旧图。
 * /life/tick 仍只回 {ok,serverNow,dnd,status,away,day}，不含 gacha/capsules/catalog/clovers。
 */
import { readFile, stat } from 'node:fs/promises';
import {
  addBasket, removeBasket, clearBasket, markReturnSeen, toggleShelf, applyLifeVoice,
  pullGacha, pullCapsules, harvestClover, normalizeSecondLife,
} from '../../core/second-life.js';
import { secondLifeView } from '../../core/second-life-view.js';
import { shopBuy, shopRemove, setJournalNote, setJournalCollage } from '../../core/second-life-v6.js';
import { cityById } from '../../core/cities.js';
import { composeLifeNote, LIFE_NOTE_TIMEOUT_MS } from './life-llm.js';

// 多窗口同时拆同一趟，只调用一次模型。超时同样收口，即使供应商不响应 AbortSignal。
const voiceRequests = new WeakMap();
function voiceOnce(state, ret, llmCtx, persist) {
  let pending = voiceRequests.get(state);
  if (!pending) voiceRequests.set(state, pending = new Map());
  if (pending.has(ret.id)) return pending.get(ret.id);
  const entry = state.secondLife.journal?.entries?.find(e => e.tripId === ret.id);
  const task = async () => {
    let timer, result;
    try {
      result = await Promise.race([
        composeLifeNote(llmCtx, { city: cityById(ret.cityId), return: ret, letterTheme: entry?.letterTheme }),
        new Promise(resolve => { timer = setTimeout(() => resolve(null), LIFE_NOTE_TIMEOUT_MS); }),
      ]);
    } catch { result = null; }
    finally { clearTimeout(timer); }
    const current = state.secondLife?.returns?.find(r => r.id === ret.id);
    if (!current || current.at !== ret.at || !current.voicePending) return;
    const applied = applyLifeVoice(state, { id: ret.id, note: result?.text, ok: !!result?.ok });
    if (applied.changed && takeResult(state, applied)) persist();
  };
  const promise = task().finally(() => pending.delete(ret.id));
  pending.set(ret.id, promise);
  return promise;
}

function bad(res, json, reason) {
  json(res, 400, { ok: false, reason });
  return true;
}

/** 应用 core 的 immutable 结果；返回是否真的写了状态。 */
function takeResult(state, r) {
  if (!r || !r.secondLife) return false;
  state.secondLife = r.secondLife;
  return r.changed !== false;
}

async function serveArt(req, res, name) {
  // 只服务安全文件名：小写字母/数字/连字符/下划线 + 图片后缀。
  // 注意：素材里大量文件名带下划线（friend-tram_cat.jpg / object-toy_cat.jpg /
  // object-bus_ticket.jpg…），白名单必须允许 `_`，否则这些图 404、UI 只能退回 emoji。
  // 仍然禁止 `/`、`\`、`..`、大写/空格/其它字符：基名里不允许出现点，路径穿越一律 404。
  if (!/^[a-z0-9][a-z0-9_-]*\.(jpg|jpeg|png)$/.test(name)) {
    res.statusCode = 404;
    res.end();
    return;
  }
  // Travel V5：同一 URL /life/art/<name> 先找 assets/travel/v5（新素材：room-v5/post-v5/
  // capsule-machine/charm-*/postcard-* 等），找不到回落 assets/travel/v3（旧 132 卡与旧场景），
  // 最后回落 assets/travel 根目录的旧图（room.jpg/yard.jpg/train.jpg/map-world.jpg…，给 V5 舞台
  // 直接走 /life/art/ 取旧场景用）。先命中的目录优先；都不存在 → 404。
  const dirs = [
    ['v7', '../../assets/travel/v7/'],
    ['v5', '../../assets/travel/v5/'],
    ['v3', '../../assets/travel/v3/'],
    ['travel', '../../assets/travel/'],
  ];
  for (const [tag, base] of dirs) {
    try {
      const file = new URL(base + name, import.meta.url);
      const st = await stat(file);
      if (!st.isFile()) continue;
      const etag = '"' + tag + '-' + st.size.toString(16) + '-' + Math.floor(st.mtimeMs).toString(16) + '"';
      if (req.headers['if-none-match'] === etag) {
        res.statusCode = 304;
        res.setHeader('etag', etag);
        res.setHeader('cache-control', 'no-cache');
        res.end();
        return;
      }
      const buf = await readFile(file);
      res.statusCode = 200;
      res.setHeader('content-type', name.endsWith('.png') ? 'image/png' : 'image/jpeg');
      res.setHeader('cache-control', 'no-cache');
      res.setHeader('etag', etag);
      res.end(buf);
      return;
    } catch {
      /* 这个目录没有/不可读 → 试下一个 */
    }
  }
  res.statusCode = 404;
  res.end();
}

/**
 * @param {import('node:http').IncomingMessage} req
 * @param {import('node:http').ServerResponse} res
 * @param {string} rest 去掉 /sharkpig-games 之后的路径
 * @param {object} ctx
 * @returns {Promise<boolean>} 是否已处理（false = 不是 /life 路由）
 */
export async function handleLifeRoutes(req, res, rest, ctx) {
  const { state, persist, nowMs, snapshot, json, readJsonBody, llmCtx } = ctx;
  if (!rest.startsWith('/life/')) return false;

  const now = nowMs();

  // 极轻量存在感：桌面浮窗/菜单只问「在不在、第几天」，不拿目的地，也不拿归期。
  if (rest === '/life/tick' && req.method === 'GET') {
    const v = secondLifeView(state, now);
    return json(res, 200, {
      ok: true,
      serverNow: now,
      dnd: !!state.pomodoro?.settings?.dnd,
      status: v.status,
      away: v.away,
      day: v.day,
    }), true;
  }

  if (rest.startsWith('/life/art/') && req.method === 'GET') {
    let name = '';
    try { name = decodeURIComponent(rest.slice('/life/art/'.length)); } catch { name = ''; }
    await serveArt(req, res, name);
    return true;
  }

  if (rest === '/life/basket' && req.method === 'POST') {
    const body = await readJsonBody(req);
    if (!body) return bad(res, json, 'bad-request');
    const action = typeof body.action === 'string' ? body.action : '';
    const key = typeof body.key === 'string' ? body.key : '';
    let r;
    if (action === 'add') {
      if (!key) return bad(res, json, 'bad-key');
      r = addBasket(state, { key, now, inventory: state.inventory });
    } else if (action === 'remove') {
      if (!key) return bad(res, json, 'bad-key');
      r = removeBasket(state, { key });
    } else if (action === 'clear') {
      r = clearBasket(state, { now });
    } else {
      return bad(res, json, 'bad-action');
    }
    if (!r || !r.ok) return bad(res, json, (r && r.reason) || 'basket-failed');
    state.secondLife = r.secondLife;
    if (r.changed) persist();
    return json(res, 200, snapshot()), true;
  }

  // 「看过了」不是领取：归来物和记忆早在归来时已入库；这里只消掉未看的标记。
  if (rest === '/life/see' && req.method === 'POST') {
    const body = await readJsonBody(req);
    if (!body) return bad(res, json, 'bad-request');
    if (typeof body.id !== 'string' || !body.id) return bad(res, json, 'bad-id');
    const r = markReturnSeen(state, { id: body.id });
    if (!r || !r.ok) return bad(res, json, (r && r.reason) || 'see-failed');
    if (takeResult(state, r)) persist();
    return json(res, 200, snapshot()), true;
  }

  if (rest === '/life/shelf' && req.method === 'POST') {
    const body = await readJsonBody(req);
    if (!body) return bad(res, json, 'bad-request');
    if (typeof body.id !== 'string' || !body.id) return bad(res, json, 'bad-id');
    const r = toggleShelf(state, { id: body.id });
    if (!r || !r.ok) return bad(res, json, (r && r.reason) || 'shelf-failed');
    if (takeResult(state, r)) persist();
    return json(res, 200, snapshot()), true;
  }

  // 模型便条：只给「还没试过」的归来写一次；失败也消耗这一趟，模板不动，绝不让 UI 反复重试。
  // 没有模型/超时/答非所问都返回 200 原样快照（或仅把 voicePending 置 false）。
  if (rest === '/life/voice' && req.method === 'POST') {
    const body = await readJsonBody(req);
    if (!body) return bad(res, json, 'bad-request');
    if (typeof body.id !== 'string' || !body.id) return bad(res, json, 'bad-id');
    const life = state.secondLife && typeof state.secondLife === 'object' ? state.secondLife : null;
    const list = life && Array.isArray(life.returns) ? life.returns : [];
    const ret = list.find((x) => x && x.id === body.id);
    if (!ret) return json(res, 200, snapshot()), true;
    if (!ret.voicePending || ret.noteSource === 'model') return json(res, 200, snapshot()), true;
    await voiceOnce(state, ret, llmCtx, persist);
    return json(res, 200, snapshot()), true;
  }

  // Travel V3.1 旅行邮局：抽卡。正式用户操作，不需要 x-dsh-games-dev 头。
  // 规则/保底/随机序列全在 core/second-life-gacha.js；这里只做三件事：
  //   1) 生成随机 seed（宿主负责随机源，core 保持纯函数可重放）；
  //   2) 调 pullGacha（只改 secondLife.gacha；余额不足/非法 count 不扣不改）；
  //   3) 成功写回 state 并 persist 一次，回「完整快照 + 顶层 pull」。
  // 失败：400 { ok:false, reason:'no-stamps' | 'bad-count' }；不会重复扣邮票。
  if (rest === '/life/gacha' && req.method === 'POST') {
    const body = await readJsonBody(req);
    if (!body) return bad(res, json, 'bad-request');
    const count = body.count;
    // 宿主随机源：每抽一次都换新 seed；不做可预测的按时间种子（避免连点同结果）。
    const seed = 'gacha:' + now + ':' + Math.random().toString(36).slice(2) + ':' + Math.random().toString(36).slice(2);
    const r = pullGacha(state, { count, now, seed });
    if (!r || !r.ok) return bad(res, json, (r && r.reason) || 'gacha-failed');
    state.secondLife = r.secondLife;
    persist();
    return json(res, 200, { ...snapshot(), pull: r.pull }), true;
  }

  // Travel V5 扭蛋机：POST /life/capsule { count: 1 | 10 }（正式用户，不需要 dev 头）。
  // 规则/保底/50-50/启程全在 core/second-life-capsules.js；邮票与旧 gacha 共享同一罐 gacha.stamps。
  // 只做：宿主随机 seed → pullCapsules（只改 capsules + gacha.stamps）→ 写回 → persist 一次 → 快照 + pull。
  // 失败：400 { ok:false, reason:'no-stamps' | 'bad-count' }（不扣不改不落盘）；非对象 body → bad-request。
  if (rest === '/life/capsule' && req.method === 'POST') {
    const body = await readJsonBody(req);
    if (!body) return bad(res, json, 'bad-request');
    const count = body.count;
    const seed = 'capsule:' + now + ':' + Math.random().toString(36).slice(2) + ':' + Math.random().toString(36).slice(2);
    const r = pullCapsules(state, { count, now, seed });
    if (!r || !r.ok) return bad(res, json, (r && r.reason) || 'capsule-failed');
    state.secondLife = r.secondLife;
    persist();
    return json(res, 200, { ...snapshot(), pull: r.pull }), true;
  }

  // Travel V5 三叶草：POST /life/clover（无 body；采一株 → clovers-1）。
  // Travel V6：采一株改加 cloverWallet+1（不再 +邮票）；成功 {...snapshot(), clover:{harvested:1,left}}；
  // 0 株 → 400 { ok:false, reason:'no-clover' }。不设每日/冷却/倒计时；归来补到 3 由 tick 归来结算完成。
  if (rest === '/life/clover' && req.method === 'POST') {
    const r = harvestClover(state);
    if (!r || !r.ok) return bad(res, json, (r && r.reason) || 'clover-failed');
    state.secondLife = r.secondLife;
    persist();
    return json(res, 200, { ...snapshot(), clover: r.clover }), true;
  }

  // Travel V6 三叶草小铺：POST /life/shop { action:'buy', id } | { action:'remove', slot }。
  // 成功 {...snapshot(), ok:true, shop}；失败 400 { ok:false, reason }（no-clover/slot-busy/bad-item/bad-slot）。
  // 买：扣 cloverWallet、pack[slot]=id；取下：清空槽并全额退款。规则全部在 core/second-life-v6.js。
  if (rest === '/life/shop' && req.method === 'POST') {
    const body = await readJsonBody(req);
    if (!body) return bad(res, json, 'bad-request');
    const life = normalizeSecondLife(state.secondLife);
    const action = typeof body.action === 'string' ? body.action : '';
    let r;
    if (action === 'buy') {
      const id = typeof body.id === 'string' ? body.id : '';
      r = shopBuy({ cloverWallet: life.cloverWallet, pack: life.pack }, id);
    } else if (action === 'remove') {
      const slot = typeof body.slot === 'string' ? body.slot : '';
      r = shopRemove({ cloverWallet: life.cloverWallet, pack: life.pack }, slot);
    } else {
      return bad(res, json, 'bad-action');
    }
    if (!r || !r.ok) return bad(res, json, (r && r.reason) || 'shop-failed');
    state.secondLife = { ...life, cloverWallet: r.cloverWallet, pack: r.pack };
    persist();
    const view = secondLifeView(state, nowMs());
    return json(res, 200, { ...snapshot(), ok: true, shop: view.shop }), true;
  }

  // Travel V6 旅行手账便签：POST /life/journal-note { entryId, text }。
  // 存/清除 userNote（≤60；空文本清除）；下一次归来生成 entry 时带 reply；不改日常日记。
  // 成功 {...snapshot(), ok:true, entry}；未知 entry → 400 { ok:false, reason:'bad-entry' }。
  if (rest === '/life/journal-note' && req.method === 'POST') {
    const body = await readJsonBody(req);
    if (!body) return bad(res, json, 'bad-request');
    const entryId = typeof body.entryId === 'string' ? body.entryId : '';
    if (typeof body.text !== 'string') return bad(res, json, 'bad-text');
    const text = body.text;
    const life = normalizeSecondLife(state.secondLife);
    const r = setJournalNote(life.journal, { entryId, text });
    if (!r || !r.ok) return bad(res, json, (r && r.reason) || 'bad-entry');
    if (r.changed) {
      state.secondLife = { ...life, journal: r.journal };
      persist();
    }
    const view = secondLifeView(state, nowMs());
    const entry = view.journal.entries.find((e) => e && e.id === entryId) || null;
    return json(res, 200, { ...snapshot(), ok: true, entry }), true;
  }

  // Travel V7 手账拼贴：POST /life/journal-collage { entryId, collage:[{id,kind,ref,x,y,rot,z}] }。
  // 纯布局（≤16 件、白名单），不改奖励/便签；空数组=清回自动拼贴；坏 entry→400 bad-entry。
  if (rest === '/life/journal-collage' && req.method === 'POST') {
    const body = await readJsonBody(req);
    if (!body) return bad(res, json, 'bad-request');
    const entryId = typeof body.entryId === 'string' ? body.entryId : '';
    const life = normalizeSecondLife(state.secondLife);
    const r = setJournalCollage(life.journal, { entryId, collage: body.collage });
    if (!r || !r.ok) return bad(res, json, (r && r.reason) || 'bad-entry');
    state.secondLife = { ...life, journal: r.journal || life.journal };
    persist();
    const view = secondLifeView(state, nowMs());
    const entry = view.journal.entries.find((e) => e && e.id === entryId) || null;
    return json(res, 200, { ...snapshot(), ok: true, entry }), true;
  }

  return false;
}
