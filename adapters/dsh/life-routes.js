/**
 * adapters/dsh/life-routes.js —— Travel V3「它不在家的时候」的 HTTP 壳
 *
 * 只做：body → core/second-life 状态机 → 写回 state → persist → snapshot。
 * 规则全部在 core/second-life.js（旅行邮局在 core/second-life-gacha.js）；这里不决定何时出发、
 * 去哪、带什么、抽到哪张卡，也不做奖励。
 * 没有「出发/选城/路线」入口：玩家只能把东西放到门口，看它回来。
 * V3.1 新增 POST /life/gacha（正式用户操作，不需要 x-dsh-games-dev 头）。
 */
import { readFile, stat } from 'node:fs/promises';
import {
  addBasket, removeBasket, clearBasket, markReturnSeen, toggleShelf, applyLifeVoice, pullGacha,
} from '../../core/second-life.js';
import { secondLifeView } from '../../core/second-life-view.js';
import { cityById } from '../../core/cities.js';
import { composeLifeNote } from './life-llm.js';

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
  // 只服务 assets/travel/v3 下的安全文件名：小写字母/数字/连字符/下划线 + 图片后缀。
  // 注意：v3 素材里大量文件名带下划线（friend-tram_cat.jpg / object-toy_cat.jpg /
  // object-bus_ticket.jpg…），白名单必须允许 `_`，否则这些图 404、UI 只能退回 emoji。
  // 仍然禁止 `/`、`\`、`..`、大写/空格/其它字符：基名里不允许出现点，路径穿越一律 404。
  if (!/^[a-z0-9][a-z0-9_-]*\.(jpg|jpeg|png)$/.test(name)) {
    res.statusCode = 404;
    res.end();
    return;
  }
  try {
    const file = new URL('../../assets/travel/v3/' + name, import.meta.url);
    const st = await stat(file);
    const etag = '"v3-' + st.size.toString(16) + '-' + Math.floor(st.mtimeMs).toString(16) + '"';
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
  } catch {
    res.statusCode = 404;
    res.end();
  }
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
      dnd: !!(state.settings && state.settings.dnd),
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
    let r = null;
    try {
      r = await composeLifeNote(llmCtx, { city: cityById(ret.cityId) || null, return: ret });
    } catch {
      r = { ok: false, reason: 'llm-error' };
    }
    const applied = applyLifeVoice(state, {
      id: body.id,
      note: r && r.ok ? r.text : '',
      ok: !!(r && r.ok),
    });
    if (applied && applied.ok !== undefined) {
      const changed = takeResult(state, applied);
      if (changed) persist();
    }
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

  return false;
}
