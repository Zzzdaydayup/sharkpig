/**
 * 猪猪委托 · 纯规则层（WP3 / M1）
 *
 * 这里只做三件事：抽签、判定、领取结算。
 *   - 不读文件、不发请求、不起定时器；时间由调用方传 now，随机源可注入 rand
 *   - 所有函数「读入参 → 返回新对象」，不改调用方 list / quest
 *   - 判定分两路：counter / flag 由 applyEvent 增量写 prog；
 *     window / absence / derived 不落盘，读时用 deriveProgress 现算
 *
 * 状态语义（与 docs/QUEST-DESIGN.md §1 一致）：
 *   pending → done(doneAt > 0) → claimed(claimedAt > 0)
 *   跨天未领由 carryOver 自动补领；expired 不在这里留痕（调用方直接丢弃旧 list）
 */

import { DIMS, GROW_QUEST, QUEST_POOL } from './quests-catalog.js';

const DAY_MS = 86400000;
const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MINUTE_MS = 60000;

/** 午饭 / 晚饭的离席窗口，以及“算吃过”的最短离席时长（产品口径） */
const MEAL_RULES = Object.freeze({
  lunch: { from: '11:30', to: '13:30' },
  dinner: { from: '18:00', to: '19:30' },
});
const MEAL_MIN_AWAY_MS = 20 * MINUTE_MS;

/** 从没出现过的纸条：权重 ×3（让新加的、冷门的先登场） */
const NEVER_SEEN_BOOST = 3;
/** 距上次出现 ≥ 这个天数才开始补偿 */
const COLD_START_DAYS = 10;
/** 补偿上限：1 + 3 = 最多 ×4 */
const MAX_BOOST = 3;
/** 补偿斜率：每多 5 天 +1 */
const BOOST_STEP_DAYS = 5;
/** M1 固定三张 */
const DAILY_QUESTS = 3;

/** 按维度预先切好池子（22 条，模块加载时算一次） */
const POOLS = Object.freeze(
  Object.fromEntries(DIMS.map((dim) => [dim, QUEST_POOL.filter((q) => q.dim === dim)])),
);

/**
 * 派生规则依赖的事件种类。
 * 供 WP4 组装 availableKinds、供测试核对，也是 requiredKinds() 的唯一数据源。
 */
export const RULE_KINDS = {
  standup: ['focus.complete', 'app.hide', 'app.open'],
  weekend: ['app.open'],
  nogiveup: ['focus.complete', 'focus.abandon'],
  away3: ['app.hide', 'app.open'],
  not25: ['focus.complete'],
  lunch: ['app.hide', 'app.open'],
  dinner: ['app.hide', 'app.open'],
  nopause: ['focus.start', 'focus.complete', 'focus.pause'],
};

// ---------------------------------------------------------------- 随机源

/**
 * FNV-1a 32 位字符串哈希。
 * 只用于把日期字符串变成稳定种子；不用于安全用途。
 * @param {string} str
 * @returns {number} 0..2^32-1 的整数
 */
export function hash32(str) {
  const s = String(str ?? '');
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/**
 * mulberry32：小而稳的可复现 PRNG。
 * @param {number} seed
 * @returns {() => number} 每次调用返回 [0, 1)
 */
export function mulberry32(seed) {
  let a = Number(seed) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- 日期工具

/**
 * 'YYYY-MM-DD' → 自 1970-01-01 起的天数（按 UTC 整日算）。
 * 用整数天差而不是 Date.parse 相减，跨时区 / 夏令时都不会把 14 天算成 13.96 天。
 */
function dayIndex(day) {
  const m = DAY_RE.exec(String(day ?? ''));
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const date = Number(m[3]);
  if (month < 1 || month > 12 || date < 1 || date > 31) return null;
  const t = Date.UTC(year, month - 1, date);
  return Number.isFinite(t) ? Math.floor(t / DAY_MS) : null;
}

/** 'YYYY-MM-DD' 的星期（0=周日），非法日期返回 -1 */
function weekdayOf(day) {
  const idx = dayIndex(day);
  return idx === null ? -1 : new Date(idx * DAY_MS).getUTCDay();
}

/** 本地时区当天 00:00:00 的毫秒数（用户的“上午”是本地上午，不能用 UTC） */
function localDayStart(day) {
  const m = DAY_RE.exec(String(day ?? ''));
  if (!m) return null;
  const t = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
  return Number.isFinite(t) ? t : null;
}

/** 'HH:MM' → 当天第几分钟；'24:00' 记作 1440；非法返回 null */
function parseClock(value) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(value ?? ''));
  if (!m) return null;
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  if (hour === 24 && minute === 0) return 1440;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return hour * 60 + minute;
}

/**
 * 把 {day, from, to} 换算成毫秒区间 [start, end)。
 * from > to 视为跨零点（例如 23:00 → 05:00）；to='24:00' 表示到当天结束。
 */
function windowRange(day, from, to) {
  const dayStart = localDayStart(day);
  const startMin = parseClock(from);
  const endMin = parseClock(to);
  if (dayStart === null || startMin === null || endMin === null) return null;
  const start = dayStart + startMin * MINUTE_MS;
  const end = dayStart + (endMin <= startMin ? endMin + 1440 : endMin) * MINUTE_MS;
  return { start, end };
}

function inRange(t, range) {
  const n = Number(t);
  return Number.isFinite(n) && n >= range.start && n < range.end;
}

// ---------------------------------------------------------------- 可抽窗口

/**
 * 解析数据表里的 `when` 声明。
 *
 * 返回 null 有两种含义，都按“没有可执行约束 / 全天可抽”处理：
 *   · 没写 when（或写了空对象、只写了不认识的键）；
 *   · 形状不合法（days 不是 0..6 的非空数组、before 不是合法 'HH:MM'、when 不是对象）。
 * 后者选择放行而不是丢弃，是产品口径：宁可多抽一张，也不要把某一维静默抽空。
 *
 * @param {*} when
 * @returns {{days: Set<number>|null, before: number|null}|null}
 */
function parseWhen(when) {
  if (when === null || when === undefined) return null;
  if (typeof when !== 'object' || Array.isArray(when)) return null;

  let days = null;
  if (when.days !== undefined) {
    if (!Array.isArray(when.days) || when.days.length === 0) return null;
    if (!when.days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)) return null;
    days = new Set(when.days);
  }

  let before = null;
  if (when.before !== undefined) {
    before = parseClock(when.before);
    if (before === null) return null;
  }

  // 一个可执行约束都没有（{} / 只有未知键）→ 等同于没写 when
  if (!days && before === null) return null;
  return { days, before };
}

/**
 * 把调用方给的时刻收敛成 {weekday, minutes}。
 * 缺失或越界返回 null：判不了就不拦（宁可多抽）。
 */
function normalizeAt(at) {
  if (!at || typeof at !== 'object') return null;
  const weekday = Number(at.weekday);
  const minutes = Number(at.minutes);
  if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) return null;
  if (!Number.isFinite(minutes) || minutes < 0 || minutes > 1439) return null;
  return { weekday, minutes };
}

/**
 * 这张纸条现在还抽得出来吗。
 *
 * 纯函数：只读 `when` 和调用方给的本地时刻，不读 Date.now()、不读时区。
 *   · 没有 when / when 形状不合法 / at 缺失或越界 → true（判不了就放行）
 *   · days    → weekday 必须在列表里
 *   · before  → minutes 必须严格小于边界（左闭右开：11:59 可抽、12:00 不可抽）
 *   · 两者同时存在时是“且”
 *
 * @param {{when?:object}} quest 数据表的一行（或任何带 when 的对象）
 * @param {{weekday:number, minutes:number}} at 本地时刻；weekday 0=周日 … 6=周六
 * @returns {boolean}
 */
export function drawable(quest, at) {
  const when = quest && typeof quest === 'object' ? quest.when : undefined;
  if (when === undefined || when === null) return true;
  const win = parseWhen(when);
  if (!win) return true;
  const point = normalizeAt(at);
  if (!point) return true;
  if (win.days && !win.days.has(point.weekday)) return false;
  if (win.before !== null && !(point.minutes < win.before)) return false;
  return true;
}

// ---------------------------------------------------------------- 抽签

function needOfGoal(goal) {
  if (!goal || typeof goal !== 'object') return 1;
  if (goal.kind === 'counter' || goal.kind === 'window') {
    const n = Number(goal.need);
    return Number.isFinite(n) && n > 0 ? Math.max(1, Math.floor(n)) : 1;
  }
  return 1;
}

/** 把定义表的一行变成当日纸条实例（goal 复制一份，避免调用方改到 catalog） */
function makeQuest(def) {
  const goal = { ...(def.goal || {}) };
  return {
    id: def.id,
    dim: def.dim,
    text: def.text,
    reward: def.reward,
    need: needOfGoal(goal),
    prog: 0,
    doneAt: 0,
    claimedAt: 0,
    meta: {},
    goal,
    ...(def.needs ? { needs: def.needs } : {}),
  };
}

/**
 * 由宿主给的长本事题面生成一张 grow 纸条实例。
 * 模板本身在 quests-catalog.js；这里只填 text/meta，不复制题库逻辑。
 */
function makeGrowQuest(question) {
  const q = question && typeof question === 'object' ? question : {};
  return {
    id: GROW_QUEST.id,
    dim: GROW_QUEST.dim,
    text: String(q.text ?? GROW_QUEST.text ?? ''),
    reward: GROW_QUEST.reward,
    need: 1,                     // 人工型：收场即完成，不需要计数
    prog: 0,
    doneAt: 0,
    claimedAt: 0,
    meta: { questionId: String(q.id ?? ''), hint: String(q.hint ?? '') },
    goal: { ...GROW_QUEST.goal },
    needs: GROW_QUEST.needs,
  };
}

/**
 * 冷启动补偿权重。
 *   从没出现过 → ×3
 *   距 day ≥10 天 → ×(1 + min(3, max(0, (gap-10)/5)))：10 天不变、15 天 ×2、25 天起 ×4
 *   其余（含时钟回拨导致 gap<0）→ ×1
 */
function boostFor(id, todayIdx, lastSeen) {
  const prev = lastSeen && typeof lastSeen === 'object' ? lastSeen[id] : undefined;
  if (!prev) return NEVER_SEEN_BOOST;
  const prevIdx = dayIndex(prev);
  if (prevIdx === null || todayIdx === null) return 1;
  const gap = todayIdx - prevIdx;
  if (gap < COLD_START_DAYS) return 1;
  return 1 + Math.min(MAX_BOOST, Math.max(0, (gap - COLD_START_DAYS) / BOOST_STEP_DAYS));
}

function weightedPick(items, rng) {
  const total = items.reduce((sum, item) => sum + item.w, 0);
  if (!(total > 0) || !items.length) return null;
  const r = Number(rng());
  let x = (Number.isFinite(r) ? Math.min(Math.max(r, 0), 0.999999999) : 0) * total;
  for (const item of items) {
    x -= item.w;
    if (x <= 0) return item.q;
  }
  return items[items.length - 1].q;
}

/**
 * 这张纸条要哪些事件才能完成 / 判定。
 *   counter / flag / window → goal.on
 *   absence → goal.of（若该事件根本不采集，“没有发生”和“没上报”无法区分，会误判完成）
 *   derived → RULE_KINDS[goal.rule]
 *   未知类型 → []（不阻塞抽签）
 *
 * @param {{goal?:object}} quest 纸条实例或定义表的一行
 * @returns {string[]} 事件种类列表（可能是空数组）
 */
export function requiredKinds(quest) {
  const goal = (quest && quest.goal) || {};
  // 讲述型不依赖任何事件：它靠对话收场由宿主直接标 done（见 GROW_QUEST）
  if (goal.kind === 'teach') return [];
  if (goal.kind === 'counter' || goal.kind === 'flag' || goal.kind === 'window') {
    return goal.on ? [goal.on] : [];
  }
  if (goal.kind === 'absence') {
    return goal.of ? [goal.of] : [];
  }
  if (goal.kind === 'derived') {
    const kinds = RULE_KINDS[goal.rule];
    return Array.isArray(kinds) ? [...kinds] : [];
  }
  return [];
}

/**
 * 当日抽三张：[body, rhythm, third]。
 *
 * third 的池子：
 *   M1 只有 focus 池，activeToday 传什么都给 focus（参数保留给 M2 的 mind / trust）。
 *   需要自定义时传 thirdPool（非空数组），方便以后扩维度而不改这个函数。
 *
 * 能力过滤（M2 前让未上报事件的纸条自然不出现）：
 *   availableKinds 不传 → 不过滤，行为与老版本完全一致；
 *   传数组 → 只从 requiredKinds(q) 全部包含在 availableKinds 里的纸条中抽。
 *   某个维度被滤空时该位缺省，返回数组长度可能 < 3，不抛异常。
 *
 * 时间闸门（“抽到就做不了”的修法）：
 *   at 不传 → 不按 when 过滤，行为与老版本逐日完全一致（向后兼容）；
 *   传 {weekday, minutes}（本地时间）→ 每张纸条再问一次 drawable()。
 *   能力过滤和时间过滤是同一层闸门：两者都过才进池。
 *   某个维度被时间/能力过滤空了时，先兜底到“该维度所有没加 when 的纸条”（仍要过能力闸），
 *   仍空则该位缺省（null 位），不抛异常。
 *
 * @param {object} input
 * @param {string} input.day 'YYYY-MM-DD'
 * @param {boolean} [input.activeToday=false] 当日是否已经做过至少一件事（M1 预留）
 * @param {Record<string,string>} [input.lastSeen] 每张上次出现的日期
 * @param {() => number} [input.rand] 注入随机源；不传就用 hash32('sharkpig-quests:'+day)
 * @param {Array} [input.thirdPool] 第三张的自定义池（默认 focus）
 * @param {string[]} [input.availableKinds] 当前真正会上报的事件种类；不传=不过滤
 * @param {{weekday:number, minutes:number}} [input.at] 本地时刻（分钟=小时*60+分）；不传=不做时间过滤
 * @param {{allowed:boolean, question:{id:string,text:string,hint?:string}}|undefined} [input.grow]
 *   长本事闸：allowed 且 question 存在时，第三张固定是 grow（模板见 GROW_QUEST），
 *   不再从 focus 池抽；否则维持原逻辑。传同一个 grow 参数结果确定。
 * @returns {Array<object>} 纸条实例，顺序固定；被滤空的维度会缺省
 */
export function rollDay({ day, activeToday = false, lastSeen = {}, rand, thirdPool, availableKinds, at, grow } = {}) {
  const dayKey = String(day ?? '');
  const todayIdx = dayIndex(dayKey);
  const rng = typeof rand === 'function'
    ? rand
    : mulberry32(typeof rand === 'number' ? rand : hash32('sharkpig-quests:' + dayKey));

  const filterKinds = Array.isArray(availableKinds) ? new Set(availableKinds.map(String)) : null;
  const kindOk = (def) => !filterKinds || requiredKinds(def).every((k) => filterKinds.has(k));
  const usable = (def) => kindOk(def) && (!at || drawable(def, at));
  /** 没加 when 的纸条：时间闸门兜底池（照旧受能力闸限制） */
  const untimed = (def) => !def.when;

  const used = new Set();
  const take = (defs) => {
    const base = (Array.isArray(defs) ? defs : [])
      .filter((q) => q && q.id && !used.has(q.id));
    let avail = base.filter(usable);
    // 不许把某一维抽空：时间过滤太狠时，退回该维度“本来全天可抽”的纸条。
    // 能力闸不参与兜底——抽到没有上报点的事件比空一位更糟。
    if (!avail.length && at) avail = base.filter((q) => untimed(q) && kindOk(q));
    if (!avail.length) return null;
    const items = avail.map((q) => {
      const w = Number(q.weight);
      return { q, w: (Number.isFinite(w) && w > 0 ? w : 1) * boostFor(q.id, todayIdx, lastSeen) };
    });
    const picked = weightedPick(items, rng);
    if (!picked) return null;
    used.add(picked.id);
    return makeQuest(picked);
  };

  const body = take(POOLS.body);
  const rhythm = take(POOLS.rhythm);
  // 第三张：长本事闸开着就固定给它；否则维持 focus 池（M1/M2 的 activeToday 逻辑不变）。
  const growAllowed = !!(grow && grow.allowed && grow.question);
  const third = growAllowed
    ? makeGrowQuest(grow.question)
    : (take(Array.isArray(thirdPool) && thirdPool.length ? thirdPool : POOLS.focus)
      || take(POOLS.focus) || take(POOLS.body));

  return [body, rhythm, third].filter(Boolean);
}

// ---------------------------------------------------------------- 增量判定

function needOf(quest) {
  const n = Number(quest && quest.need);
  if (Number.isFinite(n) && n > 0) return Math.max(1, Math.floor(n));
  return needOfGoal(quest && quest.goal);
}

/** goal.match 的每个字段都要与事件负载严格相等；match 不存在时恒为真 */
function matchesGoal(match, value) {
  if (!match || typeof match !== 'object') return true;
  const v = value && typeof value === 'object' ? value : {};
  return Object.keys(match).every((key) => v[key] === match[key]);
}

/**
 * 事件到达：只处理 counter / flag。
 *
 * 匹配条件：事件种类 e.k === goal.on；若 goal.match 存在，还要求事件负载 v
 * 的每个 match 字段严格相等（缺字段按不匹配处理）。match 不存在时与老行为完全一致。
 *
 * 幂等：seq 是全局单调序号（state.__eventSeq）。同一 seq 重复投递时，
 * 该纸条 meta.lastSeq 已 ≥ seq，直接跳过；只有事件真正匹配时才写 lastSeq。
 *
 * doneAt 取事件自带的 t；事件没带 t 时退回 1（表示“已完成但时刻未知”），
 * 保证 doneAt > 0 这条判定语义不被破坏。
 *
 * @param {Array} list 当日纸条
 * @param {{k:string,t?:number,v?:object,s?:number}} event
 * @param {{seq?:number}} [opts]
 * @returns {{list:Array, completed:string[]}} completed 是本次新达成的 id
 */
export function applyEvent(list, event, { seq } = {}) {
  const src = Array.isArray(list) ? list : [];
  const kindOfEvent = event && event.k;
  const eventSeq = Number(seq ?? event?.s ?? 0);
  const seqOk = Number.isFinite(eventSeq) && eventSeq > 0;
  const completed = [];

  const out = src.map((quest) => {
    if (!quest) return quest;
    const goal = quest.goal || {};
    if (goal.kind !== 'counter' && goal.kind !== 'flag') return quest;
    if (!kindOfEvent || goal.on !== kindOfEvent) return quest;
    if (!matchesGoal(goal.match, event?.v)) return quest;
    if (seqOk && (Number(quest.meta && quest.meta.lastSeq) || 0) >= eventSeq) return quest;

    const need = needOf(quest);
    const prev = Math.max(0, Number(quest.prog) || 0);
    let prog = prev;
    if (goal.kind === 'flag') {
      prog = 1;
    } else {
      const raw = Number(event?.v?.n);
      const inc = Number.isFinite(raw) && raw > 0 ? Math.max(1, Math.floor(raw)) : 1;
      prog = Math.min(need, prev + inc);
    }

    let doneAt = Number(quest.doneAt) || 0;
    let justDone = false;
    if (prog >= need && doneAt === 0) {
      doneAt = Number(event?.t) || 1;
      justDone = true;
    }

    const meta = { ...(quest.meta || {}) };
    if (seqOk) meta.lastSeq = eventSeq;

    const updated = { ...quest, prog, doneAt, meta };
    if (justDone) completed.push(updated.id);
    return updated;
  });

  return { list: out, completed };
}

// ---------------------------------------------------------------- 读时判定

function hasActivity(dayRecord, events) {
  if (events.length > 0) return true;
  const d = dayRecord;
  if (!d || typeof d !== 'object') return false;
  if (['opens', 'rounds', 'feeds', 'pokes', 'abandons'].some((k) => Number(d[k]) > 0)) return true;
  return Array.isArray(d.awayGaps) && d.awayGaps.length > 0;
}

/**
 * 派生规则（lunch / dinner 需要离席窗口，单独在 deriveProgress 里处理）。
 * 返回 true=达成 / false=未达成 / null=无法判定（保持未完成）。
 * 数据来自 ctx.days[ctx.day] 与 ctx.events，缺字段一律按 0 / 空数组兜底（旧档兼容）。
 */
function checkDerived(rule, ctx) {
  const d = (ctx.days && ctx.days[ctx.day]) || {};
  const events = Array.isArray(ctx.events) ? ctx.events : [];

  switch (rule) {
    case 'standup':
      // “坐满五十分钟就站起来”：M1 用 当日完成过一轮 && 有过一次离席 近似
      return (Number(d.rounds) || 0) >= 1 && Array.isArray(d.awayGaps) && d.awayGaps.length > 0;

    case 'weekend': {
      const wd = weekdayOf(ctx.day);
      return (wd === 0 || wd === 6) && hasActivity(d, events);
    }

    case 'nogiveup':
      return (Number(d.rounds) || 0) >= 1 && (Number(d.abandons) || 0) === 0;

    case 'away3':
      return Array.isArray(d.awayGaps) && d.awayGaps.length >= 3;

    case 'not25':
      // 精确版：当日任意一轮 focus.complete 的实际时长 v.sec !== 1500（25 分钟）
      return events.some((e) => e && e.k === 'focus.complete' && Number(e.v?.sec) !== 1500);

    case 'nopause': {
      // 当日存在 focus.complete，且它之前最近的 focus.start 到它之间没有 focus.pause。
      // 多轮取“任意一轮干净”即可；找不到配对 focus.start 时返回 null（不可判）。
      const completes = events
        .filter((e) => e && e.k === 'focus.complete' && Number.isFinite(Number(e.t)))
        .map((e) => Number(e.t));
      let paired = false;
      let clean = false;
      for (const endT of completes) {
        let startT = null;
        for (const e of events) {
          if (!e || e.k !== 'focus.start') continue;
          const st = Number(e.t);
          if (Number.isFinite(st) && st <= endT && (startT === null || st > startT)) startT = st;
        }
        if (startT === null) continue;   // 这一轮没有配对 start，不可判
        paired = true;
        const paused = events.some((e) => {
          if (!e || e.k !== 'focus.pause') return false;
          const pt = Number(e.t);
          return Number.isFinite(pt) && pt >= startT && pt <= endT;
        });
        if (!paused) clean = true;
      }
      if (clean) return true;
      return paired ? false : null;
    }

    default:
      return null;
  }
}

/** 一段区间与窗口的重叠时长（毫秒，可能为负） */
function overlapMs(start, end, range) {
  return Math.min(end, range.end) - Math.max(start, range.start);
}

/**
 * 午饭 / 晚饭：与窗口重叠 ≥20 分钟的离席。
 * 两种来源：
 *   1) 显式离席：app.hide → 下一次 app.open（没有 open 则算到 min(now, 窗口结束)）；
 *   2) 隐式离席：相邻事件 a → b 且 b 是 app.open、a 不是 focus.*、间隔 ≥20 分钟
 *      （覆盖直接关标签页 / 合盖 / 崩溃，没有 app.hide 的情况）。
 * 一律按“与窗口的重叠时长”算，不按整段：09:00 离开、11:35 回来只算 5 分钟。
 */
function hasMealAway(events, range, nowMs) {
  const list = (Array.isArray(events) ? events : [])
    .filter((e) => e && Number.isFinite(Number(e.t)))
    .map((e) => ({ k: e.k, t: Number(e.t) }))
    .sort((a, b) => a.t - b.t);
  if (!list.length) return false;

  const now = Number(nowMs);
  const nowOrEnd = Math.min(range.end, Number.isFinite(now) ? now : range.end);
  const opens = list.filter((e) => e.k === 'app.open');

  // 1) 显式离席
  for (const hide of list) {
    if (hide.k !== 'app.hide' || hide.t >= range.end) continue;
    let nextOpen = Infinity;
    for (const open of opens) if (open.t > hide.t && open.t < nextOpen) nextOpen = open.t;
    const awayEnd = nextOpen === Infinity ? nowOrEnd : nextOpen;
    if (overlapMs(hide.t, awayEnd, range) >= MEAL_MIN_AWAY_MS) return true;
  }

  // 2) 隐式离席：相邻事件对，b 是 app.open，a 不是 focus.*
  for (let i = 1; i < list.length; i += 1) {
    const a = list[i - 1];
    const b = list[i];
    if (b.k !== 'app.open') continue;
    if (String(a.k || '').startsWith('focus.')) continue;
    if (b.t - a.t < MEAL_MIN_AWAY_MS) continue;
    if (overlapMs(a.t, b.t, range) >= MEAL_MIN_AWAY_MS) return true;
  }

  return false;
}

/**
 * 派生型 / 窗口型 / 末日型的进度（读时算，不落盘）。
 *
 * @param {object} quest 纸条实例（要有 goal；need 缺省按 goal 推）
 * @param {object} ctx
 * @param {Record<string,object>} [ctx.days] 每日聚合，读 ctx.days[ctx.day]
 * @param {string} ctx.day 'YYYY-MM-DD'
 * @param {number} [ctx.now] 当前毫秒时间戳（判断窗口是否结束）
 * @param {Array<{t:number,k:string,v?:object}>} [ctx.events] 当日事件流水
 * @returns {{prog:number, need:number, closable:boolean}}
 *          closable=false 表示“现在还不能判完成”（窗口没结束 / 规则不可判定）
 */
export function deriveProgress(quest, ctx) {
  const q = quest || {};
  const goal = q.goal || {};
  const c = ctx || {};
  const need = needOf(q);
  const kind = goal.kind;

  // 增量型：prog 已经由 applyEvent 落盘，这里只做投影
  if (kind === 'counter' || kind === 'flag') {
    const prog = Math.max(0, Math.min(need, Number(q.prog) || 0));
    return { prog, need, closable: Number(q.doneAt) > 0 || prog >= need };
  }

  // 窗口型：时间窗内的事件数
  if (kind === 'window') {
    let hits = 0;
    const range = windowRange(c.day, goal.from, goal.to);
    const dayRecord = c.days && c.day ? c.days[c.day] : null;
    if (range) {
      if (dayRecord && Array.isArray(dayRecord.focusAt)) {
        // 有逐轮时刻就按每个时刻算（更准）
        hits = dayRecord.focusAt.filter((t) => inRange(t, range)).length;
      } else if (dayRecord && Number.isFinite(Number(dayRecord.focusAt)) && Number(dayRecord.focusAt) > 0) {
        hits = inRange(dayRecord.focusAt, range) ? 1 : 0;
      } else {
        // 没有 focusAt 字段：退回事件流，用 focus.complete 的 t 的小时判断
        const events = Array.isArray(c.events) ? c.events : [];
        hits = events.filter((e) => e && e.k === goal.on && inRange(e.t, range)).length;
      }
    }
    const prog = Math.min(need, hits);
    return { prog, need, closable: prog >= need };
  }

  // 末日型：窗口结束后才能判
  if (kind === 'absence') {
    const range = windowRange(c.day, goal.from, goal.to);
    const nowMs = Number(c.now);
    if (!range || !Number.isFinite(nowMs) || nowMs < range.end) {
      return { prog: 0, need, closable: false };
    }
    const events = Array.isArray(c.events) ? c.events : [];
    const violated = events.some((e) => e && e.k === goal.of && inRange(e.t, range));
    return { prog: violated ? 0 : need, need, closable: true };
  }

  // 派生型
  if (kind === 'derived') {
    // 午饭 / 晚饭：窗口内 ≥20 分钟离席；窗口结束后才能把“没吃到”判死
    if (goal.rule === 'lunch' || goal.rule === 'dinner') {
      const meal = MEAL_RULES[goal.rule];
      const range = meal ? windowRange(c.day, meal.from, meal.to) : null;
      if (!range) return { prog: 0, need, closable: false };
      const events = Array.isArray(c.events) ? c.events : [];
      const hit = hasMealAway(events, range, c.now);
      const nowMs = Number(c.now);
      const closed = Number.isFinite(nowMs) && nowMs >= range.end;
      return { prog: hit ? need : 0, need, closable: hit || closed };
    }

    const hit = checkDerived(goal.rule, c);
    if (hit === null || hit === undefined) return { prog: 0, need, closable: false };
    return { prog: hit ? need : 0, need, closable: !!hit };
  }

  return { prog: 0, need, closable: false };
}

// ---------------------------------------------------------------- 领取 / 结算

function stampNow(now) {
  const n = Number(now);
  return Number.isFinite(n) && n > 0 ? n : 1;   // claimedAt 必须 > 0，0 代表“未领取”
}

/**
 * 领取：幂等。已领 / 未达成都返回 ok:false，不改 list。
 * 成功时返回更新后的 quest（含 reward），供调用方发奖。
 *
 * @param {Array} list
 * @param {string} id
 * @param {{now:number}} opts
 * @returns {{list:Array, ok:boolean, reason:string, quest:object|null}}
 */
export function claim(list, id, { now } = {}) {
  const src = Array.isArray(list) ? list : [];
  const idx = src.findIndex((q) => q && q.id === id);
  if (idx < 0) return { list: src.slice(), ok: false, reason: 'unknown', quest: null };

  const quest = src[idx];
  if (Number(quest.claimedAt) > 0) {
    return { list: src.slice(), ok: false, reason: 'claimed', quest };
  }
  if (!(Number(quest.doneAt) > 0)) {
    return { list: src.slice(), ok: false, reason: 'not-done', quest };
  }

  const updated = { ...quest, claimedAt: stampNow(now) };
  const out = src.slice();
  out[idx] = updated;
  return { list: out, ok: true, reason: 'ok', quest: updated };
}

/**
 * 跨天结算：把「已达成但没领」的标记为自动领取，返回要补发的 id。
 * 只改 claimedAt，不重复发奖（发奖由调用方按 carried 列表做）。
 */
export function carryOver(list, { now } = {}) {
  const src = Array.isArray(list) ? list : [];
  const at = stampNow(now);
  const carried = [];
  const out = src.map((quest) => {
    if (!quest) return quest;
    if (Number(quest.doneAt) > 0 && !(Number(quest.claimedAt) > 0)) {
      carried.push(quest.id);
      return { ...quest, claimedAt: at };
    }
    return quest;
  });
  return { list: out, carried };
}

/**
 * 三张都领完 → 全勤。allDoneAt 只写一次。
 * @param {Array} list
 * @param {number} allDoneAt 已写入的全勤时刻（0 表示还没发）
 * @param {{now:number}} opts
 * @returns {{allDoneAt:number, justDone:boolean}}
 */
export function allDoneState(list, allDoneAt, { now } = {}) {
  const prev = Number(allDoneAt) > 0 ? Number(allDoneAt) : 0;
  if (prev > 0) return { allDoneAt: prev, justDone: false };

  const src = Array.isArray(list) ? list : [];
  if (src.length !== DAILY_QUESTS) return { allDoneAt: 0, justDone: false };
  if (!src.every((q) => q && Number(q.claimedAt) > 0)) return { allDoneAt: 0, justDone: false };

  return { allDoneAt: stampNow(now), justDone: true };
}

/**
 * 当日是否该重抽。
 *   questsDay 为空 → 抽
 *   同一天 → 不抽
 *   时间回拨（questsDay 比 day 晚）→ 不抽、不结算（docs/QUEST-DESIGN.md §10 #2）
 */
export function nextDayNeeded(questsDay, day) {
  const cur = String(questsDay ?? '');
  const today = String(day ?? '');
  if (!today) return false;
  if (!cur) return true;
  if (cur === today) return false;
  return cur < today;   // 'YYYY-MM-DD' 零填充，字符串比较即日期比较
}
