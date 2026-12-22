/**
 * 猪猪日记 · 事实层 + 模板产线 + 主编闸门（docs/DIARY-DESIGN.md §2 / §4 / §5 / §7）
 *
 * 这一层做三件事：
 *   1. 把存档里「那一天真实发生过什么」抽成 Facts（唯一可信数据源）；
 *   2. 给定风格，用模板池写一条短日记（数字一律走插槽，绝不自己编）；
 *   3. 判定主编稿合不合格（十条闸门，后四条是主语与分段闸门），以及在 AI 失败时挑一个降级风格。
 *
 * 不做什么：
 *   · 不调模型：模型通道在 adapters/dsh/diary-llm.js，这里只给闸门和降级；
 *   · 不读存档、不看真实时钟、不落盘——纯函数，`node --test` 毫秒级验证；
 *   · 不推断（「你心情不好」「你加班了」这类断言永远不该出现在模板里）。
 *
 * 一句话：**日记只能写事实层里有的东西，写不出来就空一页。**
 */

import { eventDay, settleDay } from './events.js';
import { CATALOG, dayKey } from './economy.js';
import { cityById } from './cities.js';
import { SL_CHARMS } from './second-life-capsules.js';

/**
 * 九种风格（DIARY-DESIGN §2）；`none` 是空页，没有模板。
 *
 * `self` / `dream` 是两档**纯主体性**：只写"我"，不依赖任何用户事实，
 * 所以空日也能产出（§2.5 / §4.0）。没有它们，日记就只能写成"关于你的报表"。
 */
export const STYLES = ['log', 'lyric', 'one', 'soft', 'self', 'grumpy', 'sleepy', 'dream', 'none'];

/**
 * 风格配比（DIARY-DESIGN §2，**合计 100**）。只进主编提示词——**不是运行时权重**：
 * 配比是"长期看起来该长什么样"，由模型看着这几天用过的风格自己拿捏，这里只提供数字。
 * `lyric` 刻意压到 8%：它最有杀伤力，也最容易腻。`self`/`dream` 两档合计 20%，
 * 保证"只写自己"的声音稳定出现，而不是偶尔的调味。
 */
export const STYLE_RATIO = Object.freeze({
  log: 20, one: 16, soft: 12, self: 12, grumpy: 8, sleepy: 8, lyric: 8, dream: 8, none: 8,
});

/** 纯主体性风格：没有用户事件也能写（模板的 when 不许要求用户行为）。 */
const SELF_STYLES = new Set(['self', 'dream']);

/** 单段离席上限（分钟）：正常人不会离席 24 小时以上。与 lib/save.js 的清洗规则同源。 */
const MAX_AWAY_MIN = 24 * 60;

/** 连续天数扫描上限：脏日期键不许把纯函数拖进死循环。 */
const MAX_DAY_SCAN = 3650;

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** 非负整数；NaN / 负值 / 字符串垃圾一律回落到 0。 */
function toCount(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** 正时间戳；0 / null / NaN 一律回落到 0（0 表示「那天没有这一刻」）。 */
function toTs(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** 'YYYY-MM-DD' 加减天数（按 UTC 算日期，不受本地夏令时影响）。 */
function shiftDay(day, delta) {
  const m = DAY_RE.exec(String(day ?? ''));
  if (!m) return '';
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  d.setUTCDate(d.getUTCDate() + delta);
  const p = (n) => String(n).padStart(2, '0');
  return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate());
}

/** 本地时刻 'HH:MM'；没有时间戳时返回空串（模板据此判断能不能选）。 */
function clockOf(ts) {
  const n = toTs(ts);
  if (!n) return '';
  const d = new Date(n);
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

/* ── Travel V5.2：饿/渴/昏倒的低频闸 + 在家/旅行/便当事实 ───────────────────── */

/** 低频窗口：最近几篇日记里出现饥饿篇 → 当天不再写饿（最多约 1/5、不连续）。 */
export const HUNGER_WINDOW = 5;
/** 旧条目的饥饿关键词（spec §2.2）；新条目可带 hunger:true。 */
const HUNGER_RE = /饿|渴|晕|碗空|碗底|前胸贴后背|塞牙缝|啃不动|开饭/;

function isPlain(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** 本地日期 'YYYY-MM-DD'（与 days / events / diary.day 同一套本地口径）。 */
function dayOfTs(ts) {
  const n = toTs(ts);
  return n ? dayKey(new Date(n)) : '';
}

function textHasHunger(text) {
  return typeof text === 'string' && HUNGER_RE.test(text);
}

/**
 * 一条日记算不算「饥饿篇」：新条目带显式 `hunger:true/false`（以 flag 为准）；
 * 旧条目（无该字段）用文本关键词识别：饿/渴/晕/碗空/碗底/前胸贴后背/塞牙缝/啃不动/开饭。
 * @param {object} entry state.diary 里的一条（或任何 {text, hunger?}）
 * @returns {boolean}
 */
export function entryHasHunger(entry) {
  if (!isPlain(entry)) return false;
  if (typeof entry.hunger === 'boolean') return entry.hunger;
  return textHasHunger(entry.text);
}

/**
 * 最近 `window`（默认 5）篇里已有饥饿篇吗？——用于第二道闸。
 * 口径：所有已有条目里按 day 倒序取最近 5 篇（排除目标日自己）。用户从后往前补写时，
 * 「最近 5 篇」就是已写好的最新 5 篇（可能包含目标日之后的条目）；按时间顺序写时等于目标日前 5 篇。
 * 纯函数；坏条目跳过；同 day 重复只按 day 排序（不会死循环）。
 * @param {object[]} entries state.diary
 * @param {string} day 目标日
 * @param {number} [window=5]
 * @returns {boolean}
 */
export function recentHungerBlocked(entries, day, window = HUNGER_WINDOW) {
  const w = Number.isFinite(Number(window)) && Number(window) > 0 ? Math.floor(Number(window)) : HUNGER_WINDOW;
  const recent = (Array.isArray(entries) ? entries : [])
    .filter((e) => isPlain(e) && typeof e.day === 'string' && e.day !== day)
    .sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0))
    .slice(0, w);
  return recent.some(entryHasHunger);
}

/** 已拥有小生灵里 SSR/SR 的名字（按 catalog 顺序，最多 2 个）。没有 → undefined。 */
function ownedCharmText(life) {
  const caps = life && isPlain(life.capsules) ? life.capsules : null;
  const owned = caps && isPlain(caps.owned) ? caps.owned : null;
  if (!owned) return undefined;
  const names = [];
  for (const c of SL_CHARMS) {
    if (c.rarity !== 'SSR' && c.rarity !== 'SR') continue;
    if (Number(owned[c.id]) > 0) names.push(c.name);
    if (names.length >= 2) break;
  }
  return names.length ? names.join('、') : undefined;
}

/** 三叶草：当前值 0..3（仅作家里细节；state 没有该字段 → 默认 3；旧档/无 secondLife → undefined）。 */
function cloversFact(life) {
  if (!life) return undefined;
  const n = Number(life.clovers);
  if (!Number.isFinite(n)) return 3;
  return Math.max(0, Math.min(3, Math.floor(n)));
}

/**
 * 在家 / 旅行 / 便当事实（spec §2.3；缺省不补 0、undefined 语义）：
 *   - 当天是旅行日 = 有 return / postcard / bento（寄出或收到）/ away 覆盖该日 / trip 起始日；
 *   - travel* 只取当天最新一条 return / 明信片；没有就 undefined；
 *   - bentoFood 是「当天寄出或收到」的便当食物名（对 CATALOG），无 → undefined；bentoReturned = 当天有回执；
 *   - homeAtHome = 当天不是旅行日；homeCharms/homeClovers 是「家里现在有什么」（不要求数值入文）。
 * 同时提供扁平字段（模板 slot 用）和 homeLife / travel / bento 命名空间（prompt/测试可读）。
 */
function lifeFactsFor(s, d) {
  const life = isPlain(s.secondLife) ? s.secondLife : null;
  const canteen = isPlain(s.canteen) ? s.canteen : {};
  const returns = life && Array.isArray(life.returns) ? life.returns : [];
  const postcards = life && Array.isArray(life.postcards) ? life.postcards : [];
  const trip = life && isPlain(life.trip) ? life.trip : null;

  const ret = returns
    .filter((r) => isPlain(r) && dayOfTs(r.at) === d)
    .sort((a, b) => toTs(b.at) - toTs(a.at))[0] || null;

  const cardList = [...postcards];
  if (trip && isPlain(trip.postcard)) cardList.push(trip.postcard);
  const card = cardList
    .filter((p) => isPlain(p) && dayOfTs(p.at) === d)
    .sort((a, b) => toTs(b.at) - toTs(a.at))[0] || null;

  const bentoActive = isPlain(canteen.bento) ? canteen.bento : null;
  const receipt = isPlain(canteen.bentoReceipt) ? canteen.bentoReceipt : null;
  const bentoKeys = [];
  if (bentoActive && dayOfTs(bentoActive.sentAt) === d && Array.isArray(bentoActive.keys)) bentoKeys.push(...bentoActive.keys);
  if (receipt && (dayOfTs(receipt.sentAt) === d || dayOfTs(receipt.returnedAt) === d) && Array.isArray(receipt.keys)) bentoKeys.push(...receipt.keys);
  const foodNames = [...new Set(bentoKeys.map((k) => (CATALOG[k] && CATALOG[k].name) || '').filter(Boolean))];
  const bentoFood = foodNames.length ? foodNames.join('、') : undefined;
  const bentoReturned = !!(receipt && dayOfTs(receipt.returnedAt) === d);
  const bentoSent = !!(bentoActive && dayOfTs(bentoActive.sentAt) === d) || !!(receipt && dayOfTs(receipt.sentAt) === d);

  let awayCovers = false;
  if (life && life.status === 'away' && trip) {
    const startDay = dayOfTs(trip.startedAt || life.awaySince);
    const endDay = dayOfTs(trip.dueAt);
    if (startDay && d >= startDay && (!endDay || d <= endDay)) awayCovers = true;
  }
  const tripStartDay = !!(trip && dayOfTs(trip.startedAt) === d);
  const travelDay = !!(ret || card || bentoSent || bentoReturned || awayCovers || tripStartDay);

  const cityNameOf = (o) => {
    if (!isPlain(o)) return undefined;
    if (typeof o.cityName === 'string' && o.cityName) return o.cityName;
    const c = typeof o.cityId === 'string' && o.cityId ? cityById(o.cityId) : null;
    return c ? c.name : undefined;
  };
  const travelCity = ret ? cityNameOf(ret) : undefined;
  const travelTitle = ret && typeof ret.title === 'string' && ret.title ? ret.title : undefined;
  const travelKeepsake = ret && isPlain(ret.keepsake) && typeof ret.keepsake.name === 'string' && ret.keepsake.name ? ret.keepsake.name : undefined;
  const travelFriend = ret
    ? ((isPlain(ret.friend) && typeof ret.friend.name === 'string' && ret.friend.name)
      || (isPlain(ret.guest) && typeof ret.guest.name === 'string' && ret.guest.name) || undefined)
    : undefined;
  const travelPostcard = card ? cityNameOf(card) : undefined;

  const homeCharms = ownedCharmText(life);
  const homeClovers = cloversFact(life);
  const homeAtHome = !travelDay;

  const homeLife = {
    homeAtHome,
    ...(homeCharms !== undefined ? { homeCharms } : {}),
    ...(homeClovers !== undefined ? { homeClovers } : {}),
  };
  const travel = {
    travelDay,
    ...(travelCity !== undefined ? { travelCity } : {}),
    ...(travelTitle !== undefined ? { travelTitle } : {}),
    ...(travelKeepsake !== undefined ? { travelKeepsake } : {}),
    ...(travelFriend !== undefined ? { travelFriend } : {}),
    ...(travelPostcard !== undefined ? { travelPostcard } : {}),
  };
  const bento = {
    bentoReturned,
    ...(bentoFood !== undefined ? { bentoFood } : {}),
  };
  return {
    homeAtHome, homeCharms, homeClovers, homeLife,
    travelDay, travelCity, travelTitle, travelKeepsake, travelFriend, travelPostcard, travel,
    bentoFood, bentoReturned, bento,
  };
}

/** 一条日记录算不算「那天来过」：只看有据可查的计数/时刻，不看故事。 */
function recordHasActivity(rec) {
  if (!rec || typeof rec !== 'object' || Array.isArray(rec)) return false;
  if (['opens', 'panels', 'rounds', 'focusSec', 'abandons', 'feeds', 'pokes', 'wheels', 'boxes']
    .some((k) => toCount(rec[k]) > 0)) return true;
  if (Array.isArray(rec.awayGaps) && rec.awayGaps.length > 0) return true;
  return !!rec.night || toTs(rec.firstAt) > 0;
}

/**
 * 合并「已落盘的日记录」和「从事件流现算的同一日」。
 * 计数取两者较大值：事件流会被环形裁剪，老日子不能因为事件没了就清零；
 * 当天又还没落盘时，事件流才是唯一来源。首末时刻取 min/max，熬夜取或。
 */
function mergeDayRecord(prev, fromEvents) {
  const p = prev && typeof prev === 'object' && !Array.isArray(prev) ? prev : {};
  const e = fromEvents && typeof fromEvents === 'object' && !Array.isArray(fromEvents) ? fromEvents : {};
  const num = (k) => Math.max(toCount(p[k]), toCount(e[k]));
  const first = [toTs(p.firstAt), toTs(e.firstAt)].filter(Boolean);
  const last = [toTs(p.lastAt), toTs(e.lastAt)].filter(Boolean);
  return {
    firstAt: first.length ? Math.min(...first) : 0,
    lastAt: last.length ? Math.max(...last) : 0,
    opens: num('opens'),
    panels: num('panels'),
    rounds: num('rounds'),
    focusSec: num('focusSec'),
    abandons: num('abandons'),
    feeds: num('feeds'),
    pokes: num('pokes'),
    wheels: num('wheels'),
    boxes: num('boxes'),
    night: !!p.night || !!e.night,
    awayGaps: Array.isArray(p.awayGaps) ? p.awayGaps : (Array.isArray(e.awayGaps) ? e.awayGaps : []),
  };
}

/**
 * 从 state 里抽出某一天的事实（DIARY-DESIGN §4 的表）。
 *
 * @param {object} state 宿主存档（只读；缺字段/脏数据都不抛异常）
 * @param {string} day 'YYYY-MM-DD'
 * @returns {{
 *   day:string, rounds:number, focusSec:number, focusMin:number, abandons:number,
 *   feeds:number, feedKinds:string[], feedNames:string[], feedText:string,
 *   pokes:number, panels:number, opens:number,
 *   awayGaps:number[], awayMin:number, awayMax:number, awayCount:number,
 *   night:boolean, questsDone:number, questsClaimed:number,
 *   talks:number, talkChars:number, talkTopic:string,
 *   streakDays:number, absentDays:number,
 *   firstAt:number, lastAt:number, firstClock:string, lastClock:string,
 *   satietyMin?:number, satietyMax?:number, thirstMin?:number, faintTimes?:number,
 *   hasAnyEvent:boolean
 * }}
 */
export function collectFacts(state, day) {
  const s = state && typeof state === 'object' && !Array.isArray(state) ? state : {};
  const d = typeof day === 'string' && DAY_RE.test(day) ? day : '';
  const days = s.days && typeof s.days === 'object' && !Array.isArray(s.days) ? s.days : {};
  const prev = d && days[d] && typeof days[d] === 'object' && !Array.isArray(days[d]) ? days[d] : null;
  const events = Array.isArray(s.events) ? s.events : [];
  const fromEvents = d ? settleDay(events, d, null) : {};
  const rec = mergeDayRecord(prev, fromEvents);

  // 喂了什么只能从事件流里找：日记录只存「喂了几口」，不存食物 key。
  const dayEvents = [];
  const feedKinds = [];
  for (const e of events) {
    if (!e || typeof e !== 'object') continue;
    if (!d || eventDay(e.t) !== d) continue;
    dayEvents.push(e);
    if (e.k === 'feed') {
      const key = e.v && typeof e.v === 'object' ? e.v.key : '';
      if (typeof key === 'string' && key) feedKinds.push(key);
    }
  }
  const feedNames = feedKinds.map((k) => (CATALOG[k] && CATALOG[k].name) || '').filter(Boolean);
  const feedText = [...new Set(feedNames)].join('、');

  // 委托：完成数在 quests.history（跨天结算时写）；领取数优先读 history 的 claimed（若将来补上），
  // 现在 history 只有 { day, done, total }，所以退回数 quest.claim 事件。
  const history = s.quests && Array.isArray(s.quests.history) ? s.quests.history : [];
  const hist = d ? history.find((h) => h && h.day === d) : null;
  let questsDone = hist ? toCount(hist.done) : 0;
  if (!hist && d && s.quests && s.quests.day === d && Array.isArray(s.quests.list)) {
    questsDone = s.quests.list.filter((q) => q && toCount(q.doneAt) > 0).length;
  }
  const questsClaimed = hist && Number.isFinite(Number(hist.claimed))
    ? toCount(hist.claimed)
    : dayEvents.filter((e) => e.k === 'quest.claim').length;

  // 长本事：state.talks 是唯一来源（只留末 60 条，所以老日子可能只剩日记录）。
  const allTalks = Array.isArray(s.talks) ? s.talks : [];
  const dayTalks = d ? allTalks.filter((t) => t && t.day === d) : [];
  const talkChars = dayTalks.reduce((n, t) => n + toCount(t.chars), 0);
  const lastTalk = dayTalks.length ? dayTalks[dayTalks.length - 1] : null;
  const talkTopic = lastTalk ? String(lastTalk.topic || '').slice(0, 20) : '';

  // 离席：单位是分钟。>1440 的脏值（旧 bug 把毫秒时长直接当分钟写进来，如 29936842）
  // 在抽事实时也拦一道，日记永远不写「三千万分钟」。
  const awayGaps = (Array.isArray(rec.awayGaps) ? rec.awayGaps : [])
    .map((m) => Number(m))
    .filter((m) => Number.isFinite(m) && m > 0 && m <= MAX_AWAY_MIN);
  const awayMin = awayGaps.reduce((a, b) => a + b, 0);
  const awayMax = awayGaps.length ? Math.max(...awayGaps) : 0;

  // 连续/中断：先把「哪些天有活动」做成集合，再沿日历往回数。
  const activeDays = new Set();
  for (const e of events) {
    if (!e || typeof e !== 'object') continue;
    const k = eventDay(e.t);
    if (k) activeDays.add(k);
  }
  for (const [k, r] of Object.entries(days)) {
    if (recordHasActivity(r)) activeDays.add(k);
  }
  const known = new Set([...Object.keys(days), ...activeDays]);
  const earliest = [...known].sort()[0] || '';
  let streakDays = 0;
  let absentDays = 0;
  if (d && activeDays.has(d)) {
    let cur = d;
    while (activeDays.has(cur) && streakDays < MAX_DAY_SCAN) {
      streakDays += 1;
      cur = shiftDay(cur, -1);
    }
    // 「断了几天才回来」只在回来那天有意义：往前数连续的空白天，数到已知最早一天为止。
    let gap = shiftDay(d, -1);
    while (gap && (!earliest || gap >= earliest) && !activeDays.has(gap) && absentDays < MAX_DAY_SCAN) {
      absentDays += 1;
      gap = shiftDay(gap, -1);
    }
  }

  // —— 它自己的事实（DIARY-DESIGN §4.0）——
  // 旧档没有 days[day].pig 是正常的：缺哪项就留 undefined，**绝不补 0**。
  // 补 0 会让模板写出「我饿到 0」这种假话；undefined 只是"没有这项事实"，
  // JSON 给模型时整个键会消失，`when` 也会自然不匹配。
  const pigRaw = prev && prev.pig && typeof prev.pig === 'object' && !Array.isArray(prev.pig) ? prev.pig : null;
  const pigNum = (v) => {
    if (v === null || v === undefined || v === '') return undefined;
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : undefined;
  };
  const satietyLo = pigNum(pigRaw && pigRaw.satietyMin);
  const satietyHi = pigNum(pigRaw && pigRaw.satietyMax);
  const thirstLo = pigNum(pigRaw && pigRaw.thirstMin);
  const faintRaw = pigRaw && pigRaw.faintTimes;
  const faintNum = faintRaw === null || faintRaw === undefined || faintRaw === '' ? NaN : Number(faintRaw);
  const faintTimes = Number.isFinite(faintNum) ? Math.max(0, Math.floor(faintNum)) : undefined;

  // —— Travel V5.2：在家 / 旅行 / 便当事实 + 饥饿低频闸 ——
  // 两道闸：① 当天是旅行日（return/postcard/bento/away）→ 不提交饥饿类事实；
  //         ② 最近 5 篇已有饥饿篇（新条目 hunger:true，旧条目关键词）→ 当天不提交饥饿类事实。
  // 只扣 satietyMin / thirstMin / faintTimes；satietyMax（若猪记录里有）与 feeds 保留。
  // 低事实触发仍沿用模板条件（satietyMin < 35 / faintTimes > 0），正常吃饱不写饿。
  const lifeFacts = lifeFactsFor(s, d);
  const diaryEntries = Array.isArray(s.diary) ? s.diary : [];
  const recentHunger = recentHungerBlocked(diaryEntries, d);
  const hungerAllowed = !lifeFacts.travelDay && !recentHunger;
  const outSatietyMin = hungerAllowed ? (satietyLo !== undefined ? satietyLo : satietyHi) : undefined;
  const outSatietyMax = hungerAllowed ? (satietyHi !== undefined ? satietyHi : satietyLo) : satietyHi;
  const outThirstMin = hungerAllowed ? thirstLo : undefined;
  const outFaintTimes = hungerAllowed ? faintTimes : undefined;
  const hasPigFactsOut = outSatietyMin !== undefined || outSatietyMax !== undefined
    || outThirstMin !== undefined || outFaintTimes !== undefined;
  const hasTravelFacts = !!(lifeFacts.travelDay || lifeFacts.travelCity !== undefined
    || lifeFacts.travelPostcard !== undefined || lifeFacts.bentoFood !== undefined || lifeFacts.bentoReturned);

  const hasAnyEvent = !!(rec.firstAt || rec.lastAt || rec.rounds || rec.focusSec
    || rec.abandons || rec.feeds || rec.pokes || rec.panels || rec.opens
    || rec.wheels || rec.boxes || rec.night || awayGaps.length
    || questsDone || questsClaimed || dayTalks.length || hasPigFactsOut || hasTravelFacts);

  return {
    day: d,
    rounds: rec.rounds,
    focusSec: rec.focusSec,
    focusMin: Math.round(rec.focusSec / 60),
    abandons: rec.abandons,
    feeds: rec.feeds,
    feedKinds,
    feedNames,
    feedText,
    pokes: rec.pokes,
    panels: rec.panels,
    opens: rec.opens,
    awayGaps,
    awayMin,
    awayMax,
    awayCount: awayGaps.length,
    night: rec.night,
    questsDone,
    questsClaimed,
    talks: dayTalks.length,
    talkChars,
    talkTopic,
    streakDays,
    absentDays,
    firstAt: rec.firstAt,
    lastAt: rec.lastAt,
    firstClock: clockOf(rec.firstAt),
    lastClock: clockOf(rec.lastAt),
    // 缺失保持 undefined：'我把碗挪了挪' 这类模板不依赖它们也能写。
    // 饥饿低频闸关闭时：satietyMin/thirstMin/faintTimes 为 undefined；satietyMax（仅当猪记录里真有）保留。
    satietyMin: outSatietyMin,
    satietyMax: outSatietyMax,
    thirstMin: outThirstMin,
    faintTimes: outFaintTimes,
    hasAnyEvent,
    // Travel V5.2 新事实：扁平字段（模板 slot / AI prompt 直接读）+ homeLife / travel / bento 命名空间。
    homeAtHome: lifeFacts.homeAtHome,
    homeCharms: lifeFacts.homeCharms,
    homeClovers: lifeFacts.homeClovers,
    travelDay: lifeFacts.travelDay,
    travelCity: lifeFacts.travelCity,
    travelTitle: lifeFacts.travelTitle,
    travelKeepsake: lifeFacts.travelKeepsake,
    travelFriend: lifeFacts.travelFriend,
    travelPostcard: lifeFacts.travelPostcard,
    bentoFood: lifeFacts.bentoFood,
    bentoReturned: lifeFacts.bentoReturned,
    homeLife: lifeFacts.homeLife,
    travel: lifeFacts.travel,
    bento: lifeFacts.bento,
  };
}

// ---------------------------------------------------------------- 模板池
/**
 * 模板池：id -> { text, slots, when?, priority }
 *
 * · `text` 只用 `{slot}` 占位，**不许写死数字、不许推断**（心情/加班/焦虑这类断言一律不写）；
 * · `slots` 是这条模板要的 Facts 字段名（块里存的是当天的值）；
 * · `when(facts)` 决定这条模板配不配当天的事实；`priority` 大者优先：
 *   熬夜 > 放弃 > 喂食/讲题 > 委托/离席/戳 > 连续/中断 > 专注 > 打开。
 *   同一优先级之间交给调用方传入的 `rand` 选，保证「同 facts + 同 style + 同 rand」可复现。
 *
 * 每条风格 5 条、每条 1~4 句。`none` 风格没有模板（空页就是空页）。
 */
export const TEMPLATES = {
  // ---- log：流水账（有数字、有钟点，但主语是"我"）
  log_rounds: {
    text: '我陪你跑了 {rounds} 轮，{focusMin} 分钟。从 {firstClock} 到 {lastClock}，我偷瞄了三次碗，它一直是空的。',
    slots: ['rounds', 'focusMin', 'firstClock', 'lastClock'],
    when: (f) => f.rounds > 0,
    priority: 35,
  },
  log_abandon: {
    text: '我数着你放弃了 {abandons} 轮。最后一次是 {lastClock}，我瓜子都准备好了，结果没看成戏。',
    slots: ['abandons', 'lastClock'],
    when: (f) => f.abandons > 0,
    priority: 40,
  },
  log_night: {
    text: '你熬到 {lastClock}，我也没睡。说真的，我只是在等你把碗底最后一口留给我。',
    slots: ['lastClock'],
    when: (f) => f.night && !!f.lastClock,
    priority: 50,
  },
  log_feed: {
    text: '我吃了 {feeds} 口，评价是：还行，就是还没尝出味儿。',
    slots: ['feeds'],
    when: (f) => f.feeds > 0,
    priority: 30,
  },
  log_open: {
    text: '我数着你来了 {opens} 次。我趴着没动，其实一直在偷看你翻面板。',
    slots: ['opens'],
    when: (f) => f.opens > 0 && f.rounds === 0 && f.abandons === 0,
    priority: 5,
  },

  // ---- lyric：精确 + 留白（压到最低配比）
  lyric_rounds: {
    text: '我数过你跑完的 {rounds} 轮，{focusMin} 分钟。月亮没说话，我也没说话——主要是我在偷吃夜宵。',
    slots: ['rounds', 'focusMin', 'lastClock'],
    when: (f) => f.rounds > 0,
    priority: 35,
  },
  lyric_abandon: {
    text: '我数过你放弃的次数，{abandons} 轮。最后一次是 {lastClock}，我没问，只是默默把碗挪近了一点。',
    slots: ['abandons', 'lastClock'],
    when: (f) => f.abandons > 0,
    priority: 40,
  },
  lyric_night: {
    text: '我在 {lastClock} 还醒着。不是因为等你，是因为我听见冰箱在叫我。',
    slots: ['lastClock'],
    when: (f) => f.night && !!f.lastClock,
    priority: 50,
  },
  lyric_streak: {
    text: '我攒了 {streakDays} 天的连续。这个数字我背得滚瓜烂熟，比我自己的体重还熟。',
    slots: ['streakDays'],
    when: (f) => f.streakDays >= 2,
    priority: 20,
  },
  lyric_absent: {
    text: '你走了 {absentDays} 天。我数了数门口的光斑，顺便把碗擦了三遍。',
    slots: ['absentDays'],
    when: (f) => f.absentDays > 0,
    priority: 20,
  },

  // ---- one：一句话（仍然要有"我"）
  one_rounds: {
    text: '我陪你跑完了 {rounds} 轮，腿都坐麻了。',
    slots: ['rounds'],
    when: (f) => f.rounds > 0,
    priority: 35,
  },
  one_abandon: {
    text: '我数着你放弃了 {abandons} 轮，小本本记下了。',
    slots: ['abandons'],
    when: (f) => f.abandons > 0,
    priority: 40,
  },
  one_night: {
    text: '我在 {lastClock} 还没睡，饿的。',
    slots: ['lastClock'],
    when: (f) => f.night && !!f.lastClock,
    priority: 50,
  },
  one_open: {
    text: '我数着你来了 {opens} 次，一次都没带零食。',
    slots: ['opens'],
    when: (f) => f.opens > 0,
    priority: 5,
  },
  one_feed: {
    text: '我吃到了 {feeds} 口，勉强垫垫肚子。',
    slots: ['feeds'],
    when: (f) => f.feeds > 0,
    priority: 30,
  },

  // ---- soft：温柔（不劝、不夸，只陪着）
  soft_rounds: {
    text: '你陪我跑了 {rounds} 轮，{focusMin} 分钟。我全程没打瞌睡，真的，只眯了一小会儿。',
    slots: ['rounds', 'focusMin'],
    when: (f) => f.rounds > 0,
    priority: 35,
  },
  soft_abandon: {
    text: '放弃的那 {abandons} 轮，我也有点小失落。不过没关系，碗还在，我也在。',
    slots: ['abandons'],
    when: (f) => f.abandons > 0,
    priority: 40,
  },
  soft_night: {
    text: '我陪到 {lastClock}。夜宵我偷偷留了一半，等你回来吃。',
    slots: ['lastClock'],
    when: (f) => f.night && !!f.lastClock,
    priority: 50,
  },
  soft_talk: {
    text: '我听你讲了 {talks} 道题，一共 {talkChars} 个字。讲得不错，但我最记住的还是那句「饭好了没」。',
    slots: ['talks', 'talkChars'],
    when: (f) => f.talks > 0,
    priority: 30,
  },
  soft_away: {
    text: '我看着你走开 {awayMin} 分钟。碗我没动，但我把椅子挪到门口了，方便第一时间开饭。',
    slots: ['awayMin'],
    when: (f) => f.awayCount > 0 && f.awayMin > 0,
    priority: 25,
  },

  // ---- self：只写自己（不依赖任何用户事实，空日也能写）
  self_bowl: {
    text: '今日没什么大事。我把碗挪到左边，觉得风水好；过了两分钟，又挪回去了。',
    slots: [],
    when: () => true,
    priority: 10,
  },
  self_wait: {
    text: '我趴在门口听了会儿墙角。外面没动静，我就跟自己的尾巴玩了一会儿，输了。',
    slots: [],
    when: () => true,
    priority: 8,
  },
  self_light: {
    text: '我数了数地板上的光斑，数到一半忘了数到几。算了，就当是今天的数学作业。',
    slots: [],
    when: () => true,
    priority: 6,
  },
  self_hungry: {
    // 只借 satietyMin 当"饿过"的开关；不把 0-100 的内部数值写进日记。
    text: '我今天饿得前胸贴后背，差点把自己的碗啃了。后来发现碗是瓷的，啃不动。',
    slots: [],
    when: (f) => typeof f.satietyMin === 'number' && f.satietyMin < 35,
    priority: 20,
  },
  self_faint: {
    text: '我饿晕过去 {faintTimes} 次。醒来第一件事是确认碗还在，第二件事是继续饿。',
    slots: ['faintTimes'],
    when: (f) => Number(f.faintTimes) > 0,
    priority: 30,
  },

  // ---- grumpy：吐槽（只说事实，不编罪名）
  grumpy_rounds: {
    text: '我陪你跑了 {rounds} 轮，{focusMin} 分钟。行吧，看在碗的份上。',
    slots: ['rounds', 'focusMin'],
    when: (f) => f.rounds > 0,
    priority: 35,
  },
  grumpy_abandon: {
    text: '我数着你放弃了 {abandons} 轮。我记着呢，小本本上画了三道杠。',
    slots: ['abandons'],
    when: (f) => f.abandons > 0,
    priority: 40,
  },
  grumpy_night: {
    text: '我陪你熬到 {lastClock}。行吧，明天要是起不来，可别赖我。',
    slots: ['lastClock'],
    when: (f) => f.night && !!f.lastClock,
    priority: 50,
  },
  grumpy_feed: {
    text: '我就吃了 {feeds} 口，塞牙缝都不够。',
    slots: ['feeds'],
    when: (f) => f.feeds > 0,
    priority: 30,
  },
  grumpy_poke: {
    text: '我被你点了 {pokes} 下，一下都没换来一口吃的。我记仇了。',
    slots: ['pokes'],
    when: (f) => f.pokes > 0 && f.feeds === 0,
    priority: 25,
  },

  // ---- sleepy：敷衍/困
  sleepy_rounds: {
    text: '我陪你跑了 {rounds} 轮。眼皮打架，我申请中场休息。',
    slots: ['rounds'],
    when: (f) => f.rounds > 0,
    priority: 35,
  },
  sleepy_abandon: {
    text: '我数着你放弃了 {abandons} 轮。困，懒得数落你。',
    slots: ['abandons'],
    when: (f) => f.abandons > 0,
    priority: 40,
  },
  sleepy_night: {
    text: '我熬到 {lastClock}。不写了，再写我就要趴在纸上睡着了。',
    slots: ['lastClock'],
    when: (f) => f.night && !!f.lastClock,
    priority: 50,
  },
  sleepy_quest: {
    text: '我陪你做了 {questsDone} 条委托。别的……算了，先睡。',
    slots: ['questsDone'],
    when: (f) => f.questsDone > 0,
    priority: 25,
  },
  sleepy_open: {
    text: '我数着你来了 {opens} 次。困，但你来我就睁眼看一下。',
    slots: ['opens'],
    when: (f) => f.opens > 0,
    priority: 5,
  },

  // ---- dream：做梦（同样不依赖用户事实）
  dream_sky: {
    text: '我梦见食堂开在云上，取餐得先蹦三下。我蹦到第四下才想起来，自己好像不会飞。',
    slots: [],
    when: () => true,
    priority: 10,
  },
  dream_bowl: {
    text: '我梦见一只会走路的碗，它自己走到我面前，还问我加不加辣。我吓醒了，碗还在桌上。',
    slots: [],
    when: () => true,
    priority: 8,
  },
  dream_fish: {
    text: '我梦见自己变成一条鱼，游着游着就饿了。醒来我发现，当鱼也逃不过开饭这件事。',
    slots: [],
    when: () => true,
    priority: 6,
  },
  dream_door: {
    text: '我梦见门开着，外面有光。我探出头看了一眼，又缩回来——外面没有饭。',
    slots: [],
    when: () => true,
    priority: 4,
  },
  dream_faint: {
    text: '我梦见自己一直往下沉，沉到一半被饭香拽了回来。醒来发现我晕过 {faintTimes} 次。',
    slots: ['faintTimes'],
    when: (f) => Number(f.faintTimes) > 0,
    priority: 30,
  },

  // ---- Travel V5.2：在家 / 旅行 / 便当（少量新模板；只匹配当天真实的新事实）----
  log_travel: {
    text: '今天我从{travelCity}回来了。带回来的{travelKeepsake}被我摆在最显眼的地方，谁来都得看两眼。',
    slots: ['travelCity', 'travelKeepsake'],
    when: (f) => typeof f.travelCity === 'string' && !!f.travelCity
      && typeof f.travelKeepsake === 'string' && !!f.travelKeepsake,
    priority: 45,
  },
  grumpy_bento: {
    text: '今天收到了便当：{bentoFood}。我吃得连空饭盒都反光了，居然没人夸我一句。',
    slots: ['bentoFood'],
    when: (f) => f.bentoReturned === true && typeof f.bentoFood === 'string' && !!f.bentoFood,
    priority: 42,
  },
  one_postcard: {
    text: '今天有一张{travelPostcard}的明信片到了，我盯着上面的邮戳看了好一会儿。',
    slots: ['travelPostcard'],
    when: (f) => typeof f.travelPostcard === 'string' && !!f.travelPostcard,
    priority: 28,
  },
  one_bento: {
    text: '今天的便当是{bentoFood}，我连空饭盒都惦记上了。',
    slots: ['bentoFood'],
    when: (f) => typeof f.bentoFood === 'string' && !!f.bentoFood,
    priority: 29,
  },
  soft_home: {
    text: '{homeCharms}在我旁边待了一下午，我们谁也没吵谁。',
    slots: ['homeCharms'],
    when: (f) => f.homeAtHome === true && typeof f.homeCharms === 'string' && !!f.homeCharms,
    priority: 18,
  },
  self_home: {
    text: '今天没出门。我在窗边看了一会儿云，又去院子里转了一圈，三叶草比我起得还早。',
    slots: [],
    when: (f) => f.homeAtHome === true && (typeof f.homeClovers === 'number' || typeof f.homeCharms === 'string'),
    priority: 11,
  },
};

/**
 * 每种风格可用的模板 id（顺序只影响同优先级时 rand 的落点，不影响正确性）。
 *
 * **主编提示词必须把这份名单原样发给模型**（DIARY-DESIGN §5 硬约定 1）：
 * 模型只能从这里挑 `tpl.id`；名单不准，`renderBlocks` 就会整段跳过——那句会凭空消失。
 * 所以它是一份导出常量，提示词与渲染共用一个权威，不许各写一份。
 */
export const TEMPLATE_IDS_BY_STYLE = Object.freeze({
  log: ['log_rounds', 'log_abandon', 'log_night', 'log_feed', 'log_open', 'log_travel'],
  lyric: ['lyric_rounds', 'lyric_abandon', 'lyric_night', 'lyric_streak', 'lyric_absent'],
  one: ['one_rounds', 'one_abandon', 'one_night', 'one_open', 'one_feed', 'one_postcard', 'one_bento'],
  soft: ['soft_rounds', 'soft_abandon', 'soft_night', 'soft_talk', 'soft_away', 'soft_home'],
  self: ['self_faint', 'self_hungry', 'self_bowl', 'self_wait', 'self_light', 'self_home'],
  grumpy: ['grumpy_rounds', 'grumpy_abandon', 'grumpy_night', 'grumpy_feed', 'grumpy_poke', 'grumpy_bento'],
  sleepy: ['sleepy_rounds', 'sleepy_abandon', 'sleepy_night', 'sleepy_quest', 'sleepy_open'],
  dream: ['dream_faint', 'dream_sky', 'dream_bowl', 'dream_fish', 'dream_door'],
  none: [],
});

/**
 * 日记心情（鲨猪自己标的，不是用户点选的）：随条目落盘 / 随 /state 返回。
 * 模板按模板 id 给心情（正式模板全量覆盖）；AI 稿按它选的 style 兜底；
 * 旧条目没有 mood 时，前端也只按 style 映射，不猜字面（避免「面板/外面/天气」误伤）。
 */
export const DIARY_MOOD_IDS = Object.freeze(['sunny', 'snack', 'sleepy', 'grumpy', 'calm']);
export const STYLE_MOOD_DEFAULT = Object.freeze({
  log: 'sunny', lyric: 'calm', one: 'calm', soft: 'sleepy',
  self: 'sunny', grumpy: 'grumpy', sleepy: 'sleepy', dream: 'calm', none: '',
});
export const TEMPLATE_MOODS = Object.freeze({
  log_rounds: 'snack', log_abandon: 'snack', log_night: 'sleepy', log_feed: 'snack', log_open: 'sunny', log_travel: 'sunny',
  lyric_rounds: 'snack', lyric_abandon: 'calm', lyric_night: 'snack', lyric_streak: 'sunny', lyric_absent: 'calm',
  one_rounds: 'calm', one_abandon: 'grumpy', one_night: 'snack', one_open: 'snack', one_feed: 'snack', one_postcard: 'calm', one_bento: 'snack',
  soft_rounds: 'sleepy', soft_abandon: 'calm', soft_night: 'snack', soft_talk: 'snack', soft_away: 'snack', soft_home: 'calm',
  self_faint: 'snack', self_hungry: 'snack', self_bowl: 'calm', self_wait: 'sunny', self_light: 'calm', self_home: 'calm',
  grumpy_rounds: 'grumpy', grumpy_abandon: 'grumpy', grumpy_night: 'grumpy', grumpy_feed: 'grumpy', grumpy_poke: 'grumpy', grumpy_bento: 'grumpy',
  sleepy_rounds: 'sleepy', sleepy_abandon: 'sleepy', sleepy_night: 'sleepy', sleepy_quest: 'sleepy', sleepy_open: 'sleepy',
  dream_faint: 'calm', dream_sky: 'calm', dream_bowl: 'calm', dream_fish: 'calm', dream_door: 'calm',
});

/** 判断「这一天到底有没有值得写的事」；显式的 hasAnyEvent 优先，缺省时从事实本身推。 */
function factsHaveSignal(f) {
  if (typeof f.hasAnyEvent === 'boolean') return f.hasAnyEvent;
  return !!(toCount(f.rounds) || toCount(f.focusSec) || toCount(f.abandons) || toCount(f.feeds)
    || toCount(f.pokes) || toCount(f.panels) || toCount(f.opens) || toCount(f.questsDone)
    || toCount(f.questsClaimed) || toCount(f.talks) || toCount(f.streakDays)
    || toCount(f.absentDays) || f.night || f.firstClock || f.lastClock
    || (Array.isArray(f.awayGaps) && f.awayGaps.length > 0)
    || typeof f.satietyMin === 'number' || typeof f.satietyMax === 'number'
    || typeof f.thirstMin === 'number' || typeof f.faintTimes === 'number'
    || f.travelDay === true || typeof f.travelCity === 'string' || typeof f.travelPostcard === 'string'
    || typeof f.bentoFood === 'string' || f.bentoReturned === true || typeof f.homeCharms === 'string');
}

/**
 * 主编可挑的模板 id：按风格分组，**且只留当天 `when(facts)` 为真的那几条**。
 *
 * 为什么不是把整张表发给模型：`when` 是模板自己声明的"我配不配当天的事实"。
 * 一份"存在但配不上"的名单会诱导模型写出正确但荒唐的句子（实测：当天 0 条委托，
 * 主编挑了 sleepy_quest，渲染成"委托做了 0 条"）。名单只给配得上的，
 * 数字仍然由渲染层从事实现填，所以"数字一定准"不变。
 *
 * 某风格一条都不剩 = 今天它没有可写的模板段；主编仍可选它，但只能自己写 `ai` 段。
 *
 * @param {object} facts collectFacts 的返回值
 * @returns {Record<string, string[]>} style → 可用模板 id（none 恒为 []）
 */
export function templateIdsForFacts(facts) {
  const f = facts && typeof facts === 'object' && !Array.isArray(facts) ? facts : {};
  const out = {};
  for (const style of STYLES) {
    out[style] = (TEMPLATE_IDS_BY_STYLE[style] || []).filter((id) => {
      const tpl = TEMPLATES[id];
      if (!tpl) return false;
      return typeof tpl.when !== 'function' || !!tpl.when(f);
    });
  }
  return out;
}

/** 把任意 slot 值变成可读文本：数组用顿号、布尔用是/否、空值绝不落成 'undefined'。 */
function fmtValue(v) {
  if (Array.isArray(v)) return v.map(fmtValue).filter((x) => x !== '').join('、');
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '';
  if (typeof v === 'boolean') return v ? '是' : '否';
  if (v === null || v === undefined) return '';
  return String(v).trim();
}

/** 调用方给的随机源只取一次；越界/缺失都回落到 0（同事实同 rand 必然同结果）。 */
function pickRand(rand) {
  const n = typeof rand === 'function' ? Number(rand()) : 0;
  if (!Number.isFinite(n)) return 0;
  return Math.min(0.999999999, Math.max(0, n));
}

/** 空页：没有正文、没有块，只有日期（DIARY-DESIGN §8）。 */
function noneEntry(day) {
  return { day, style: 'none', source: 'template', blocks: [], text: '', at: 0 };
}

/** 真正写「饿/渴/晕」的模板（模板 id 本身即可判定为饥饿篇，不依赖关键词误伤其它模板）。 */
const HUNGER_TEMPLATE_IDS = new Set(['self_hungry', 'self_faint', 'dream_faint']);

/** 低饥饿事实：沿用模板条件（satietyMin < 35 / thirstMin 低 / faintTimes > 0）。 */
function factsLowHunger(f) {
  if (!isPlain(f)) return false;
  return (typeof f.satietyMin === 'number' && f.satietyMin < 35)
    || (typeof f.thirstMin === 'number' && f.thirstMin < 35)
    || Number(f.faintTimes) > 0;
}

/**
 * Travel V5.2：给新生成的 entry 打 `hunger` 布尔标记（空页/无正文不加字段）。
 * 判定：① 当天提交了低饥饿事实；② 选了饥饿模板（self_hungry/self_faint/dream_faint）；
 *       ③ ai 段正文里直接写了饥饿关键词。
 * 旧条目（历史 5 篇）没有这个字段 → entryHasHunger 用关键词识别；
 * 新条目一律以 flag 为准，避免旧模板（如 grumpy_feed 的「塞牙缝」）把普通吐槽误记成饥饿篇。
 */
function withHungerEntry(entry, facts, templateId) {
  if (!entry || !entry.text) return entry;
  const aiHasHunger = Array.isArray(entry.blocks) && entry.blocks.some((b) => b && b.t === 'ai' && textHasHunger(b.text));
  const hungry = factsLowHunger(facts) || HUNGER_TEMPLATE_IDS.has(templateId || '') || aiHasHunger;
  return { ...entry, hunger: !!hungry };
}

/**
 * 纯函数：按 seed 生成一条模板日记。
 *
 * 规则：
 *   · 风格由外部传入（主编下一包做选择）；本函数只负责「给定风格，写出一条」；
 *   · `none` 风格、空日（self/dream 除外）、或该风格没有匹配当天事实的模板 → 空页（§5 降级链的最后一级）；
 *   · 不读时钟：`at` 固定为 0，由调用方落盘时补生成时刻。
 *
 * @param {object} facts collectFacts 的返回值
 * @param {{style?:string, rand?:() => number}} [options]
 * @returns {{day:string, style:string, source:'template', blocks:object[], text:string, at:number}}
 */
export function composeTemplateDay(facts, { style, rand } = {}) {
  const f = facts && typeof facts === 'object' && !Array.isArray(facts) ? facts : {};
  const day = typeof f.day === 'string' ? f.day : '';
  const styleId = STYLES.includes(style) ? style : 'none';
  if (styleId === 'none') return noneEntry(day);
  // self / dream 是纯主体性：事实层全空也能写（DIARY-DESIGN §2.5 / §10 验收 9）。
  // 其它风格仍然要有用户事实，否则宁可空页。
  if (!SELF_STYLES.has(styleId) && !factsHaveSignal(f)) return noneEntry(day);

  const ids = TEMPLATE_IDS_BY_STYLE[styleId] || [];
  const matched = [];
  for (const id of ids) {
    const tpl = TEMPLATES[id];
    if (!tpl) continue;
    if (typeof tpl.when === 'function' && !tpl.when(f)) continue;
    matched.push({ id, tpl });
  }
  // 这个风格没有能写当天事实的模板：宁可空一页，也不硬套一条会写出假话的句子。
  if (!matched.length) return noneEntry(day);

  const top = matched.reduce((n, x) => Math.max(n, Number(x.tpl.priority) || 0), -Infinity);
  const finals = matched.filter((x) => (Number(x.tpl.priority) || 0) === top);
  const r = pickRand(rand);
  const chosen = finals[Math.min(finals.length - 1, Math.floor(r * finals.length))];

  const slots = {};
  for (const name of chosen.tpl.slots || []) slots[name] = f[name];
  const blocks = [{ t: 'tpl', id: chosen.id, slots }];
  return withHungerEntry({
    day,
    style: styleId,
    source: 'template',
    blocks,
    text: renderBlocks(blocks, f),
    at: 0,
    mood: TEMPLATE_MOODS[chosen.id] || STYLE_MOOD_DEFAULT[styleId],
  }, f, chosen.id);
}

/**
 * 把 blocks 渲染成最终文本：`ai` 段直接用 text，`tpl` 段查模板表、填 slots。
 * **一个 block 一段**，段间用空行（`\n\n`）分开——落盘的 `text` 就带这个换行，
 * 前端按 `\n\n` / `\n` 切成段落渲染（DIARY-DESIGN §5 / §8）。
 *
 * slots 里没有的占位再回落到 facts 同名字段——这保证了「事实是唯一数据源」，
 * 也保证未知模板 id / 缺 slot 时最多少一句，绝不渲染出 undefined / NaN。
 *
 * @param {object[]} blocks
 * @param {object} facts
 * @returns {string}
 */
export function renderBlocks(blocks, facts) {
  const f = facts && typeof facts === 'object' && !Array.isArray(facts) ? facts : {};
  const list = Array.isArray(blocks) ? blocks : [];
  const parts = [];
  for (const b of list) {
    if (!b || typeof b !== 'object') continue;
    if (b.t === 'ai') {
      const text = String(b.text ?? '').trim();
      if (text) parts.push(text);
      continue;
    }
    if (b.t !== 'tpl') continue;
    const tpl = TEMPLATES[b.id];
    if (!tpl) continue;   // 未知模板 id：跳过这一段，不让整条日记崩掉
    const slots = b.slots && typeof b.slots === 'object' && !Array.isArray(b.slots) ? b.slots : {};
    const text = String(tpl.text).replace(/\{([a-zA-Z0-9_]+)\}/g, (_m, name) => (
      Object.prototype.hasOwnProperty.call(slots, name) ? fmtValue(slots[name]) : fmtValue(f[name])
    ));
    const trimmed = text.trim();
    if (trimmed) parts.push(trimmed);
  }
  // 一个 block 就是一段（DIARY-DESIGN §5 硬约定 3）：空行分段，不拼成一坨。
  // 每段自己已经 trim 过，所以单段不会带出开头/结尾的空行；段序与 blocks 顺序一致。
  return parts.join('\n\n');
}

// ---------------------------------------------------------------- 主编稿：日期 / 闸门 / 降级
/**
 * 'YYYY-MM-DD' 且是真实存在的日期。
 * 只判格式不够：2026-02-30 能过正则，`new Date` 会把它悄悄进位成 3 月 2 日。
 * 校验、读档清洗、路由入参共用这一个口径（别各自写一份正则）。
 * @param {unknown} day
 * @returns {boolean}
 */
export function isDiaryDay(day) {
  const m = DAY_RE.exec(String(day ?? ''));
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

/** 'YYYY-MM-DD' → 自 1970-01-01 起的天数（只对 isDiaryDay 为真的日期调用）。 */
function dayNumber(day) {
  const m = DAY_RE.exec(String(day));
  return Math.round(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86400000);
}

/**
 * 写第 `day` 天时要避开的风格：取 **day-2 … day+2** 里**已经存在**的日记条目风格
 * （最多 4 条），去重、排除当天自己，按日期升序返回。
 *
 * 为什么前后都要看（用户是**从后往前翻**的）：日记页默认停在昨天，用户再往前翻，
 * 补写顺序天生是倒着的。只看"前两页"时，写 11-30 还看不到 12-01，
 * 于是线上真的撞出连续两天 `sleepy`。"同一种不许连续两天"必须按相邻两天判，前后都算。
 *
 * 纯函数、无时钟：同 entries + 同 day 永远同一个答案。
 *
 * @param {object[]} entries state.diary（或任何 `[{day, style}]` 数组）
 * @param {string} day 'YYYY-MM-DD'
 * @returns {string[]} 要避开的风格（STYLES 里的 id），最多 4 个不同值
 */
export function neighborStyles(entries, day) {
  if (!isDiaryDay(day)) return [];
  const base = dayNumber(day);
  const near = [];
  for (const e of Array.isArray(entries) ? entries : []) {
    if (!e || typeof e !== 'object' || Array.isArray(e)) continue;
    if (!isDiaryDay(e.day) || e.day === day) continue;
    if (!STYLES.includes(e.style)) continue;
    const delta = dayNumber(e.day) - base;
    if (Math.abs(delta) > 2) continue;
    near.push({ day: e.day, style: e.style });
  }
  near.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
  const out = [];
  const seen = new Set();
  for (const x of near) {
    if (seen.has(x.style)) continue;   // 两天都是 sleepy 时只报一次
    seen.add(x.style);
    out.push(x.style);
  }
  return out;
}

/** 汉字数字（只用于闸门比对，不参与渲染） */
const CN_DIGITS = Object.freeze({
  零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
});

/**
 * 汉字数字后面必须跟这些**计数单位**才当成数字：
 * 「四轮」「三道题」「五口」要拦；「一共」「一点」「十分」在中文里常是副词/量词，
 * 抓了会误伤一大片正常句子（宁可漏抓「三点」这种少见的钟点写法，也不误杀日常话）。
 */
const CN_COUNT_UNITS = new Set(['轮', '分钟', '道', '口', '次', '天', '条', '个', '下', '小时']);

/** 汉字数字 → 数值：支持 十/百 与逐位写法（二〇二六）。认不出返回 NaN。 */
function cnValue(text) {
  let section = 0;
  let num = 0;
  for (const ch of String(text)) {
    if (ch === '百') {
      section += (num || 1) * 100;
      num = 0;
    } else if (ch === '十') {
      section += (num || 1) * 10;
      num = 0;
    } else {
      const d = CN_DIGITS[ch];
      if (d === undefined) return NaN;
      num = num * 10 + d;
    }
  }
  return section + num;
}

/**
 * 抽出一段 `ai` 文本里所有「像数字」的片段：阿拉伯数字 + 汉字数字。
 * 多字汉字数字（含十/百）一律算数（「十一点四十」「三十五」）；单字只在带计数单位时算。
 * @param {string} text
 * @returns {{raw:string, value:number}[]}
 */
function numbersInText(text) {
  const s = String(text ?? '');
  const out = [];
  for (const m of s.matchAll(/\d+(?:\.\d+)?/g)) {
    const value = Number(m[0]);
    if (Number.isFinite(value)) out.push({ raw: m[0], value });
  }
  for (const m of s.matchAll(/[零〇一二两三四五六七八九十百]+/g)) {
    const raw = m[0];
    if (raw.length === 1) {
      const after = s.slice((m.index ?? 0) + raw.length).replace(/^\s+/, '');
      if (!CN_COUNT_UNITS.has(after.slice(0, 2)) && !CN_COUNT_UNITS.has(after.slice(0, 1))) continue;
    }
    const value = cnValue(raw);
    if (Number.isFinite(value)) out.push({ raw, value });
  }
  return out;
}

/** 事实里的数字摊平成集合（数组/嵌套对象都走一遍）：闸门只认这一份集合。 */
function factNumbers(facts) {
  const set = new Set();
  const walk = (v) => {
    if (typeof v === 'number') {
      if (Number.isFinite(v)) set.add(v);
      return;
    }
    if (Array.isArray(v)) {
      for (const x of v) walk(x);
      return;
    }
    if (v && typeof v === 'object') {
      for (const x of Object.values(v)) walk(x);
    }
  };
  walk(facts);
  return set;
}

/** 一条 block 算不算「真会渲染出一段」：空 ai 段、非对象都不算（免得拿空段凑数）。 */
function blockHasText(b) {
  if (!b || typeof b !== 'object') return false;
  if (b.t === 'ai') return String(b.text ?? '').trim().length > 0;
  return b.t === 'tpl' && Object.prototype.hasOwnProperty.call(TEMPLATES, b.id);
}

/** 说教/鼓励词（DIARY-DESIGN §5 闸门 4）：日记不是教练。 */
const BANNED_WORDS = ['加油', '建议', '应该', '下次', '心疼', '理解你'];
/** Travel V5.2：吐槽可以，道德绑架/控诉不行（spec §2.2：「你不管我/抛弃我/好可怜」这类）。 */
const GUILT_WORDS = ['你不管我', '不管我', '抛弃', '好可怜'];

/** 推断词（§5 闸门 2）：可以暗示，不许断言。 */
const INFERRED_WORDS = ['心情', '加班', '焦虑', '压力'];

/**
 * 主语闸门的计数单位（DIARY-DESIGN §2.5）：一句里只有这些词、又没有"我"，
 * 就是"报表句"（「来了 8 次」「喂了 3 口」），不是日记。
 */
const RECORD_UNITS = ['次', '个', '轮', '口', '下', '分钟'];

/** 按句末标点切句：闸门 7/8/9 共用这一份口径，别各切各的。 */
function diarySentences(text) {
  return String(text ?? '')
    .split(/[。！？!?\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** 裸数据句：不含「我」，却含数字或计数单位（够用即可，不做 NLP）。 */
function isBareRecordSentence(sentence) {
  const s = String(sentence ?? '');
  if (s.includes('我')) return false;
  if (/\d/.test(s)) return true;
  return RECORD_UNITS.some((u) => s.includes(u));
}

/**
 * 主编稿闸门（DIARY-DESIGN §5；纯函数，可单测）。
 *
 * 十条，按这个顺序判（先判最"根本"的，回灌给模型时它才知道先改哪儿）：
 *   1. `write === false` → 直接通过（空页是合法结局，不是失败）；
 *   2. `style` ∈ STYLES，且不等于相邻两天已存在的任一风格；
 *   3. 所有 `tpl.id` 都在 TEMPLATES 里；
 *   4. `ai` 段里的**所有**数字都能在 facts 里找到同值（汉字数字也抓，见 numbersInText）；
 *   5. `ai` 段不含说教词，也不含推断词；
 *   6. 整条 ≤120 字、`ai` 段 ≤3、总段 ≤4；
 *   7. 主语：全文至少出现一次「我」（`none` 除外，空页在第 1/2 步已放行）；
 *   8. 不许连续两句都以「你」开头（主语默认"我"）；
 *   9. 不许裸数据句：整句只有"你/来了/次/个/轮"，没有"我"的感知；
 *   10. 分段：渲染后只有一个段落且总字数 >40 → `one-block`（40 字以内不拦，`one`/`sleepy` 本来就短）。
 *
 * reason 词表（路由会原样回灌给模型重写，也可以直接当排障信号）：
 *   bad-draft | bad-style:<style> | style-repeat:<style> | none-with-text |
 *   unknown-template:<id> | number-not-in-facts:<值> | banned-word:<词> |
 *   inferred:<词> | empty-draft | too-many-blocks:<n> | too-many-ai:<n> | too-long:<n> |
 *   no-self | you-twice | bare-record | one-block
 *
 * @param {object} draft 模型输出的 JSON 对象
 * @param {object} facts collectFacts 的返回值（数字闸门的唯一比对源）
 * @param {string[]} [recentStyles] 要避开的风格（调用方给 `neighborStyles(state.diary, day)`，
 *   即 day±2 内已存在的风格，最多 4 条；**数组里每一条都要避开**，不在这里截断）
 * @returns {{ok:boolean, reason?:string}}
 */
export function validateDiaryDraft(draft, facts, recentStyles) {
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) return { ok: false, reason: 'bad-draft' };
  // 1. 空页：主编说今天不写，就是合法结局。
  if (draft.write === false) return { ok: true };

  const f = facts && typeof facts === 'object' && !Array.isArray(facts) ? facts : {};
  // 2. 风格：必须在池子里，且不能和相邻两天已存在的风格撞（前后都算）。
  const style = typeof draft.style === 'string' ? draft.style.trim() : '';
  if (!STYLES.includes(style)) return { ok: false, reason: 'bad-style:' + (style || '(empty)') };
  const recent = (Array.isArray(recentStyles) ? recentStyles : [])
    .filter((s) => typeof s === 'string' && STYLES.includes(s));
  if (recent.includes(style)) return { ok: false, reason: 'style-repeat:' + style };

  const blocks = Array.isArray(draft.blocks) ? draft.blocks : [];
  // style=none 也是空页：带了正文就自相矛盾（想写就换个风格）。
  if (style === 'none') {
    return blocks.some(blockHasText) ? { ok: false, reason: 'none-with-text' } : { ok: true };
  }

  // 3. 模板 id：必须在模板池里（不在的话 renderBlocks 会整段跳过，那句会凭空消失）。
  for (const b of blocks) {
    if (!b || typeof b !== 'object' || b.t !== 'tpl') continue;
    const id = typeof b.id === 'string' ? b.id : '';
    if (!Object.prototype.hasOwnProperty.call(TEMPLATES, id)) {
      return { ok: false, reason: 'unknown-template:' + (id || '(empty)') };
    }
  }

  const aiTexts = [];
  let segments = 0;
  for (const b of blocks) {
    if (!blockHasText(b)) continue;
    segments += 1;
    if (b.t === 'ai') aiTexts.push(String(b.text).trim());
  }
  if (!segments) return { ok: false, reason: 'empty-draft' };

  // 4. 数字：`ai` 段里出现的每个数字，都必须在事实里找得到同值。
  const known = factNumbers(f);
  for (const text of aiTexts) {
    for (const n of numbersInText(text)) {
      if (!known.has(n.value)) return { ok: false, reason: 'number-not-in-facts:' + String(n.value) };
    }
  }

  // 5. 不许推断、不许说教、不许控诉（只查 ai 段：模板段是事实插槽，没这个问题）。
  for (const text of aiTexts) {
    const banned = BANNED_WORDS.find((w) => text.includes(w));
    if (banned) return { ok: false, reason: 'banned-word:' + banned };
    const guilt = GUILT_WORDS.find((w) => text.includes(w));
    if (guilt) return { ok: false, reason: 'banned-word:' + guilt };
    const inferred = INFERRED_WORDS.find((w) => text.includes(w));
    if (inferred) return { ok: false, reason: 'inferred:' + inferred };
  }

  // 6. 长度与段数：整条按「渲染后」的字数算，不是模型原文的字数。
  if (segments > 4) return { ok: false, reason: 'too-many-blocks:' + segments };
  if (aiTexts.length > 3) return { ok: false, reason: 'too-many-ai:' + aiTexts.length };
  const text = renderBlocks(blocks, f);
  const total = text.length;
  if (total > 120) return { ok: false, reason: 'too-long:' + total };

  // 7. 主语默认"我"：一条日记里一次"我"都没有，就还是"关于你的报表"。
  if (!text.includes('我')) return { ok: false, reason: 'no-self' };

  // 8. "你"不许连续两句当主语（模板段 + ai 段拼起来的全文一起判）。
  const sentences = diarySentences(text);
  for (let i = 0; i + 1 < sentences.length; i += 1) {
    if (sentences[i].startsWith('你') && sentences[i + 1].startsWith('你')) {
      return { ok: false, reason: 'you-twice' };
    }
  }

  // 9. 裸数据句：没有"我"的感知，只有数字/计数单位。
  if (sentences.some(isBareRecordSentence)) return { ok: false, reason: 'bare-record' };

  // 10. 分段：渲染后只有一个段落且总字数 >40 → 它还是把 2~3 个 block 挤成了一坨
  //     （DIARY-DESIGN §5 硬约定 3：一个 block 就是一段，每段 1~2 句）。
  //     40 字以内不拦：`one` / `sleepy` 本来就允许只有 1 段。
  const paragraphs = text.split(/\n+/).map((s) => s.trim()).filter(Boolean);
  const chars = text.replace(/\s+/g, '').length;
  if (paragraphs.length <= 1 && chars > 40) return { ok: false, reason: 'one-block' };

  return { ok: true };
}

/**
 * 模板降级时用哪个风格（DIARY-DESIGN §5 降级链：AI 失败 → 纯模板一条）。
 *
 * 两条硬要求：
 *   · **避开相邻两天已存在的风格**（同一个 `neighborStyles` 口径，前后都算，数组里每一条都避开）；
 *   · 挑一个**当天事实能渲染出来**的风格（否则模板也只能给空页，等于白降级）。
 * 在满足这两条的前提下，按配比从多到少挑：log > one > soft > grumpy/sleepy > lyric；
 * 事实形状会小幅改顺序（讲了题偏 soft、熬夜偏 sleepy、只打开了面板偏 one）。
 * `self`/`dream` 排在最后：只有当用户事实一条都写不出（例如整天只有它自己的饱食/昏迷记录）
 * 时才轮到它们——那正是"只写自己"最该出现的时候。
 *
 * 纯函数、确定性：同 facts + 同 recentStyles 永远同一个答案（日记不许重掷骰子）。
 *
 * @param {object} facts collectFacts 的返回值
 * @param {string[]} [recentStyles] 要避开的风格（`neighborStyles` 的结果，最多 4 条）
 * @returns {string} STYLES 里的一个 id；事实全空时返回 'none'
 */
export function chooseFallbackStyle(facts, recentStyles) {
  const f = facts && typeof facts === 'object' && !Array.isArray(facts) ? facts : {};
  if (!factsHaveSignal(f)) return 'none';

  const banned = new Set((Array.isArray(recentStyles) ? recentStyles : [])
    .filter((s) => typeof s === 'string' && STYLES.includes(s)));

  const weak = toCount(f.opens) > 0 && !toCount(f.rounds) && !toCount(f.abandons)
    && !toCount(f.feeds) && !f.night && !toCount(f.questsDone) && !toCount(f.talks);
  const order = toCount(f.talks) > 0
    ? ['soft', 'log', 'one', 'grumpy', 'sleepy', 'lyric', 'self', 'dream']
    : f.night
      ? ['sleepy', 'log', 'one', 'grumpy', 'soft', 'lyric', 'self', 'dream']
      : weak
        ? ['one', 'log', 'soft', 'sleepy', 'grumpy', 'lyric', 'self', 'dream']
        : ['log', 'one', 'soft', 'grumpy', 'sleepy', 'lyric', 'self', 'dream'];

  const canRender = (style) => (TEMPLATE_IDS_BY_STYLE[style] || []).some((id) => {
    const tpl = TEMPLATES[id];
    if (!tpl) return false;
    return typeof tpl.when !== 'function' || !!tpl.when(f);
  });

  for (const style of order) {
    if (!banned.has(style) && canRender(style)) return style;
  }
  // 当天事实没有任何风格写得了（例如只开了面板、连不上签）：空页是设计里的合法结局，
  // 交回 none，由 composeTemplateDay 统一判空（它和 canRender 用的是同一份 when）。
  return 'none';
}

/**
 * 主编稿 → 落盘条目（纯函数）。`ai` 段原样留字；`tpl` 段按模板声明的 slots 从事实现填
 * （模型只挑 id，不碰插槽——DIARY-DESIGN §5 硬约定 2）。
 *
 * `source` 固定是 `'ai'`：走到这里的稿子都是主编产出的（含 write:false 的空页——
 * "决定不写"也是主编的决定）；模板降级那条走 composeTemplateDay，source 由它给。
 *
 * 只该在 `validateDiaryDraft` 通过之后调用；不过它本身也不再判规则：
 * `write:false` / `style:'none'` → 空页，不读 blocks。
 *
 * @param {object} facts
 * @param {object} draft 已过闸门的主编稿
 * @param {{at?:number}} [options]
 * @returns {{day:string, style:string, source:'ai', blocks:object[], text:string, at:number}}
 */
export function composeDraftDay(facts, draft, { at = 0 } = {}) {
  const f = facts && typeof facts === 'object' && !Array.isArray(facts) ? facts : {};
  const day = typeof f.day === 'string' ? f.day : '';
  const d = draft && typeof draft === 'object' && !Array.isArray(draft) ? draft : {};
  if (d.write === false || d.style === 'none') {
    return { day, style: 'none', source: 'ai', blocks: [], text: '', at };
  }
  const styleId = STYLES.includes(d.style) ? d.style : 'none';
  const mood = DIARY_MOOD_IDS.includes(d.mood) ? d.mood : (STYLE_MOOD_DEFAULT[styleId] || 'sunny');
  const blocks = [];
  for (const b of Array.isArray(d.blocks) ? d.blocks : []) {
    if (!b || typeof b !== 'object') continue;
    if (b.t === 'ai') {
      const text = String(b.text ?? '').trim();
      if (text) blocks.push({ t: 'ai', text });
      continue;
    }
    if (b.t !== 'tpl') continue;
    const tpl = TEMPLATES[b.id];
    if (!tpl) continue;
    const slots = {};
    for (const name of tpl.slots || []) slots[name] = f[name];
    blocks.push({ t: 'tpl', id: b.id, slots });
  }
  return withHungerEntry({
    day,
    style: styleId,
    source: 'ai',
    blocks,
    text: renderBlocks(blocks, f),
    at,
    mood,
  }, f);
}
