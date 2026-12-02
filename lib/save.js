/**
 * 存档层（SPEC-B1 / SPEC-B3）
 *
 * 从 lib/index.js 抽出的第二块：状态文件的默认值、字段消毒、迁移、读取、备份、落盘。
 * 这里**不碰 HTTP、不碰定时器、不认识实例**：落盘门是参数传进来的 `life`（SPEC-C1）。
 * 目标：存档相关规则只有这一处可改，不会被别处的补丁顺手改掉。
 *
 * 依赖方向（不允许反向 import index.js，否则循环依赖）：
 *   mood.js ← save.js ← index.js
 */

import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

import { MOOD_CODES } from '../core/mood.js';
import { DEFAULT_MEAL_ISSUE_AT, MEAL_TOKEN_MAX, hhmmOf, normalizeIssueAt } from '../core/economy.js';
import { STYLES, isDiaryDay } from '../core/diary.js';
import { ARCADE_ANSWERS, ARCADE_HISTORY_KEEP, ASKS_MAX } from '../core/arcade-word.js';

export const DSH_HOME = process.env.DSH_HOME || join(homedir(), '.dsh');
export const STATE_FILE = join(DSH_HOME, 'dsh-pet', 'sharkpig-games.json');

// ---------------------------------------------------------------- 存档 schema 常量
export const DEFAULT_SETTINGS = {
  focusSec: 1500,
  shortBreakSec: 300,
  longBreakSec: 900,
  longEvery: 4,
  mealIssueAt: DEFAULT_MEAL_ISSUE_AT.slice(),        // 每天自动发饭票的时间点（本地时区）
  quiet: false,
  sound: false,     // 声音默认关
  dnd: false,       // 勿扰模式
  autoOpen: true,   // 完成一轮是否自动弹面板
  devUnlimitedWheel: false,   // 调试：转盘不限次数、不限时间（上线前保持 false）
};

/**
 * 单段离席的物理上限（分钟）：24 小时。
 * 正常人不会离席一天以上；超过的只可能是脏值（见 sanitizeFields 的一次性清洗）。
 */
export const AWAY_GAP_MAX_MIN = 24 * 60;

/** 日记正文只留末尾 30 条（DIARY-DESIGN §6 / §9）。事实层 `days` 才留 365 天。 */
export const DIARY_KEEP = 30;

/** 单条日记正文的垃圾 guard：正文上限是 120 字（闸门在 core/diary.js），这里只防手改档撑爆存档。 */
const DIARY_TEXT_MAX = 200;

/** 单条日记最多留几段（设计上限 4，这里给一倍余量；只防脏数据）。 */
const DIARY_BLOCKS_MAX = 8;

/**
 * 日记落盘形状（DIARY-DESIGN §9）：`[{ day, style, source, blocks, text, at }]`。
 *
 * 为什么读档要重收敛：正文是用户"看过就记住"的东西，字段一旦是 undefined/NaN，
 * 面板就会渲染出 empty / undefined（§10 验收第 4 条）。所以这里逐字段洗：
 *   · day 必须是真实日期（否则整条丢掉）；
 *   · style / source 不合法就落到最保守的值（none / template），不丢条目；
 *     但 **none 只许配空正文**：style 坏了而有正文时落 log（历史脏值修复，见下方）；
 *   · 同一天多条只留最后一条（幂等写坏了也不可能出现两条）；
 *   · 按 day 升序、只留末尾 DIARY_KEEP 条。
 * @param {unknown} raw
 * @returns {object[]}
 */
function sanitizeDiary(raw) {
  const list = Array.isArray(raw) ? raw : [];
  const byDay = new Map();
  for (const e of list) {
    if (!e || typeof e !== 'object' || Array.isArray(e)) continue;
    if (!isDiaryDay(e.day)) continue;
    const source = e.source === 'ai' || e.source === 'template' ? e.source : 'template';
    const text = typeof e.text === 'string' ? e.text.slice(0, DIARY_TEXT_MAX) : '';
    // 历史脏值修复（**不是新规则**）：以前 core 与 save 的 STYLES 版本错位时，
    // 新风格（self/dream）会被洗成 'none'，但正文被保留下来，于是「空页」标签配着有内容的正文。
    // 正文是用户看过的东西，不能因为标签坏了就丢；用最中性的 log 兜底。
    // 只有正文真的为空（含纯空白）才保留 none——那是合法的空白页。
    const rawStyle = STYLES.includes(e.style) ? e.style : 'none';
    const style = rawStyle === 'none' && text.trim() ? 'log' : rawStyle;
    const at = Number.isFinite(Number(e.at)) && Number(e.at) > 0 ? Math.floor(Number(e.at)) : 0;
    const blocks = [];
    for (const b of Array.isArray(e.blocks) ? e.blocks.slice(0, DIARY_BLOCKS_MAX) : []) {
      if (!b || typeof b !== 'object') continue;
      if (b.t === 'ai') {
        const body = typeof b.text === 'string' ? b.text.slice(0, DIARY_TEXT_MAX) : '';
        if (body) blocks.push({ t: 'ai', text: body });
        continue;
      }
      if (b.t === 'tpl' && typeof b.id === 'string' && b.id) {
        const slots = b.slots && typeof b.slots === 'object' && !Array.isArray(b.slots) ? b.slots : {};
        blocks.push({ t: 'tpl', id: b.id, slots: { ...slots } });
      }
    }
    // 后来的覆盖先前的：一天只有一条（重复 = 上一版写坏了）。
    byDay.set(e.day, { day: e.day, style, source, blocks, text, at });
  }
  return [...byDay.values()]
    .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
    .slice(-DIARY_KEEP);
}

// ---------------------------------------------------------------- 字段校验
/**
 * 猜词落盘形状（ARCADE-WORD-DESIGN §7）。读档要重收敛的原因和日记一样：
 * 手改档/旧版写坏时，投影会读到 undefined，或者把非法回答混进历史。
 *
 * 规则：
 *   · word 只接受 `{ day, key, solvedAt, asks, reward }`，day 必须是真实日期；
 *   · asks 只留末尾 ASKS_MAX 条，`a` 必须是「是 / 不是 / 不好说」之一（坏条目丢掉）；
 *   · solvedAt 只认正数；reward 只认 rare/common（SPEC-A9：猜词永不产出传说）；
 *   · history 只留末尾 30 天、同一天只留最后一条。
 * @param {unknown} raw
 * @returns {{word:object|null, history:object[]}}
 */
function sanitizeArcade(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const rawWord = src.word && typeof src.word === 'object' && !Array.isArray(src.word) ? src.word : null;
  let word = null;
  if (rawWord) {
    const day = typeof rawWord.day === 'string' && isDiaryDay(rawWord.day) ? rawWord.day : '';
    const key = typeof rawWord.key === 'string' ? rawWord.key.trim().slice(0, 64) : '';
    if (day && key) {
      const asks = (Array.isArray(rawWord.asks) ? rawWord.asks : [])
        .filter((x) => x && typeof x === 'object' && typeof x.q === 'string' && ARCADE_ANSWERS.includes(x.a))
        .map((x) => ({
          q: x.q.slice(0, 200),
          a: x.a,
          at: Number.isFinite(Number(x.at)) && Number(x.at) > 0 ? Math.floor(Number(x.at)) : 0,
        }))
        .slice(-ASKS_MAX);
      const solvedAt = Number.isFinite(Number(rawWord.solvedAt)) && Number(rawWord.solvedAt) > 0
        ? Math.floor(Number(rawWord.solvedAt)) : 0;
      let reward = null;
      const rw = rawWord.reward;
      if (rw && typeof rw === 'object' && typeof rw.key === 'string' && rw.key
        && (rw.rarity === 'rare' || rw.rarity === 'common')) {
        reward = {
          key: rw.key,
          name: typeof rw.name === 'string' ? rw.name.slice(0, 40) : '',
          rarity: rw.rarity,
        };
      }
      word = { day, key, solvedAt, asks, reward };
    }
  }

  const byDay = new Map();
  for (const h of Array.isArray(src.history) ? src.history : []) {
    if (!h || typeof h !== 'object' || !isDiaryDay(h.day)) continue;
    byDay.set(h.day, {
      day: h.day,
      solved: !!h.solved,
      asks: Math.max(0, Math.min(ASKS_MAX, Math.floor(Number(h.asks) || 0))),
    });
  }
  const history = [...byDay.values()]
    .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
    .slice(-ARCADE_HISTORY_KEEP);
  return { word, history };
}

/** 字段消毒：正常载入与 .lastgood 回滚共用（避免回滚绕过校验） */
export function sanitizeFields(merged) {
  const PHASES = ['idle', 'focus', 'break', 'paused'];
  if (!PHASES.includes(merged.pomodoro.phase)) merged.pomodoro.phase = 'idle';
  if (merged.pomodoro.phase === 'focus' && !Number.isFinite(Number(merged.pomodoro.endsAt))) {
    merged.pomodoro.phase = 'idle';
    merged.pomodoro.endsAt = 0;
  }
  const clampNum = (v, lo, hi, dflt) => {
    const x = Number(v);
    return Number.isFinite(x) ? Math.max(lo, Math.min(hi, x)) : dflt;
  };
  merged.canteen.satiety = clampNum(merged.canteen.satiety, 0, 100, 80);
  merged.canteen.thirst = clampNum(merged.canteen.thirst, 0, 100, 80);
  merged.canteen.lastDecayAt = clampNum(merged.canteen.lastDecayAt, 0, Number.MAX_SAFE_INTEGER, 0);
  // 状态戳同样消毒：非法 code / 时间戳直接丢弃，下一次判定重建；时钟回拨到未来的按当前时间算
  {
    const m = merged.canteen.mood;
    const okSince = m && Number.isFinite(Number(m.sinceAt)) && Number(m.sinceAt) > 0;
    if (!m || typeof m !== 'object' || !MOOD_CODES.includes(m.code) || !okSince) {
      merged.canteen.mood = null;
    } else {
      merged.canteen.mood = { code: m.code, sinceAt: Math.min(Number(m.sinceAt), Date.now()) };
    }
  }
  // 饭票：0..2 的整数；发放记录只保留当天形状（旧档没有就空着，首次 sync 会补当天已过的点）
  merged.canteen.tokens = Math.max(0, Math.min(MEAL_TOKEN_MAX, Math.round(Number(merged.canteen.tokens) || 0)));
  {
    const iss = merged.canteen.issued && typeof merged.canteen.issued === 'object' ? merged.canteen.issued : {};
    merged.canteen.issued = {
      day: typeof iss.day === 'string' ? iss.day : '',
      slots: Array.isArray(iss.slots) ? [...new Set(iss.slots.map(hhmmOf).filter(Boolean))] : [],
    };
  }
  delete merged.canteen.gifts;   // 旧版"每天各领一次"的标记，已由 issued 取代
  for (const k of Object.keys(merged.inventory)) {
    const v = Math.floor(Number(merged.inventory[k]));
    if (!Number.isFinite(v) || v <= 0) delete merged.inventory[k];
    else merged.inventory[k] = Math.min(99, v);
  }
  // 旧版落盘令牌（对象身份，写进 JSON 会变成 "{}"）：已由 __spgOwner 字符串取代（SPEC-C1）
  delete merged.__spgSaveToken;

  // 委托 / 事件流 / 日聚合 / 长本事（WP4）：新字段全部可选，旧档缺省即默认。
  // 形状必须在这里收敛，否则 /state.quests 投影会读到 undefined（QUEST-DESIGN §2.2）。
  {
    const q = merged.quests && typeof merged.quests === 'object' && !Array.isArray(merged.quests)
      ? merged.quests
      : (merged.quests = {});
    if (typeof q.day !== 'string') q.day = '';
    if (!Array.isArray(q.list)) q.list = [];
    if (!Array.isArray(q.history)) q.history = [];
    q.allDoneAt = clampNum(q.allDoneAt, 0, Number.MAX_SAFE_INTEGER, 0);
    q.streakAll = clampNum(q.streakAll, 0, Number.MAX_SAFE_INTEGER, 0);
    q.carriedAt = clampNum(q.carriedAt, 0, Number.MAX_SAFE_INTEGER, 0);
    q.lastSeen = q.lastSeen && typeof q.lastSeen === 'object' && !Array.isArray(q.lastSeen) ? q.lastSeen : {};
  }
  merged.events = Array.isArray(merged.events) ? merged.events : [];
  merged.days = merged.days && typeof merged.days === 'object' && !Array.isArray(merged.days) ? merged.days : {};
  // 离席一次性清洗（DIARY-DESIGN §7）：早期版本把「页面首次可见」算成 Date.now()-0，
  // 那串毫秒数又被当成了分钟写进 awayGaps（线上见过 [29936842, 29936853]，
  // 约等于 1.8e12 ms ÷ 60000）。超过 24 小时、非正数、非有限值都不是「离席分钟数」，
  // 读档时直接丢掉，别让它继续污染 away3 判定和日记里的「你离开了多久」。
  for (const rec of Object.values(merged.days)) {
    if (!rec || typeof rec !== 'object' || Array.isArray(rec)) continue;
    // 它自己的事实（DIARY-DESIGN §4.0）：可选字段，缺失就保持缺失（**不补 0**，
    // 否则旧档会写出「我饿到 0」这种假话）。只洗掉越界/非数字的脏值。
    if (rec.pig && typeof rec.pig === 'object' && !Array.isArray(rec.pig)) {
      const pig = {};
      for (const k of ['satietyMin', 'satietyMax', 'thirstMin']) {
        const n = Number(rec.pig[k]);
        if (Number.isFinite(n)) pig[k] = Math.max(0, Math.min(100, Math.round(n)));
      }
      const faint = Number(rec.pig.faintTimes);
      if (Number.isFinite(faint) && faint >= 0) pig.faintTimes = Math.floor(faint);
      if (Object.keys(pig).length) rec.pig = pig;
      else delete rec.pig;
    } else if (Object.prototype.hasOwnProperty.call(rec, 'pig')) {
      delete rec.pig;
    }
    if (!Array.isArray(rec.awayGaps)) continue;
    rec.awayGaps = rec.awayGaps
      .map((m) => Number(m))
      .filter((m) => Number.isFinite(m) && m > 0 && m <= AWAY_GAP_MAX_MIN);
  }
  merged.talks = Array.isArray(merged.talks) ? merged.talks : [];
  // 日记正文（DIARY-DESIGN §6）：只留末尾 30 条、字段合法、一天只有一条、按 day 升序。
  merged.diary = sanitizeDiary(merged.diary);
  // 猜词（ARCADE-WORD-DESIGN §7）：旧档没有就是 { word:null, history:[] }，不等同于坏档。
  merged.arcade = sanitizeArcade(merged.arcade);
  merged.__eventSeq = Math.max(0, Math.floor(Number(merged.__eventSeq) || 0));
  {
    const g = merged.grow && typeof merged.grow === 'object' && !Array.isArray(merged.grow)
      ? merged.grow
      : (merged.grow = {});
    if (!Array.isArray(g.interests)) g.interests = [];
    if (!Array.isArray(g.recentIds)) g.recentIds = [];
    g.skipCount = Math.max(0, Math.floor(Number(g.skipCount) || 0));
    g.pausedUntil = clampNum(g.pausedUntil, 0, Number.MAX_SAFE_INTEGER, 0);
    g.difficulty = ['light', 'mid', 'heavy'].includes(g.difficulty) ? g.difficulty : 'light';
    if (typeof g.pendingId !== 'string') g.pendingId = '';
    g.convo = g.convo && typeof g.convo === 'object' && !Array.isArray(g.convo) ? g.convo : null;
    if (typeof g.weekKey !== 'string') g.weekKey = '';
    g.weekCount = Math.max(0, Math.floor(Number(g.weekCount) || 0));
    g.recentQuestionIds = Array.isArray(g.recentQuestionIds)
      ? [...new Set(g.recentQuestionIds.filter((x) => typeof x === 'string'))].slice(-30)
      : [];
    // 近 3 场的第一句开场（≤12 字）：旧档没有就空着；坏了也不许把宿主带崩。
    g.recentOpeners = Array.isArray(g.recentOpeners)
      ? [...new Set(g.recentOpeners
        .filter((x) => typeof x === 'string')
        .map((x) => x.trim().slice(0, 12))
        .filter(Boolean))].slice(-3)
      : [];
  }
  return merged;
}

export function defaultState() {
  return {
    version: 2,
    pomodoro: {
      phase: 'idle',
      endsAt: 0,
      pausedRemainMs: 0,
      roundStartedAt: 0,
      roundsToday: 0,
      roundsTotal: 0,
      focusSec: DEFAULT_SETTINGS.focusSec,
      lastBeatMin: 0,
      settings: { ...DEFAULT_SETTINGS },
    },
    inventory: {},
    unlocked: {},   // key -> 首次获得的时间戳（图鉴永久记录）
    pity: 0,        // 连续没出史诗+的轮数
    achievedAll: 0, // 集齐 12 种的时间戳
    rewardHistory: [],
    dayStats: {},     // 最近 30 天每天完成轮数
    streak: { days: 0, last: '' },
    milestones: [],
    focusTotalSec: 0,
    lastReward: null,
    canteen: {
      satiety: 80, thirst: 80, lastDecayAt: 0, mood: null,
      tokens: 0,                                   // 当前饭票数（0..MEAL_TOKEN_MAX）
      issued: { day: '', slots: [] },              // 今天已处理过的发放点
    },
    // —— 委托 / 事件流（WP4，全部可选；旧档缺省即默认）——
    quests: {
      day: '',                  // 当前这批纸条属于哪一天
      list: [],                 // 当日三张纸条（结构见 docs/QUEST-DESIGN.md §2.1）
      allDoneAt: 0,             // 三张全领完的时刻；>0 表示全勤奖已发
      streakAll: 0,             // 连续全勤天数
      carriedAt: 0,             // 最近一次跨天自动补发的时刻
      history: [],              // [{ day, done, total }]，只留近 14 条
      lastSeen: {},             // 每张上次出现的日期（冷启动补偿用）
    },
    events: [],                 // [{ t, k, v, s }]，环形上限 EVENT_CAP
    days: {},                   // { 'YYYY-MM-DD': 日聚合 }，只留末 DAYS_KEEP 天
    grow: {
      interests: [],
      skipCount: 0,
      pausedUntil: 0,
      recentIds: [],
      difficulty: 'light',
      pendingId: '',
      convo: null,              // 当前这场「长本事」对话（见 docs/AI-CHAT.md §9）
      weekKey: '',              // ISO 周 'YYYY-Www'（本地时区）
      weekCount: 0,             // 本周抽到长本事的次数（上限 3）
      recentQuestionIds: [],    // 近 30 道出过的题，给 pickQuestion 去重
      recentOpeners: [],        // 近 3 场长本事的第一句开场（≤12 字），用来避免同一开场复读
    },
    talks: [],                  // [{ day, topic, text, gist, chars, at, reviewed }]，只给日记用
    diary: [],                  // [{ day, style, source, blocks, text, at }]，只留末尾 30 条（DIARY-DESIGN §9）
    // 游乐园 · 猜词（ARCADE-WORD-DESIGN §7）：word 只存词库 id，不存明文答案。
    // 旧档没有这一项时由 sanitizeArcade 收敛成同一形状。
    arcade: { word: null, history: [] },
    __eventSeq: 0,              // 事件单调序号：跨天/跨实例都只进不退
  };
}

/** 旧存档迁移：只有 mealSlots 时取每段 start 作为发放时间（用户现有设置不突变） */
function migrateMealSettings(settings, rawSettings) {
  const s = settings && typeof settings === 'object' ? settings : {};
  const raw = rawSettings && typeof rawSettings === 'object' ? rawSettings : {};
  if (!Array.isArray(raw.mealIssueAt) || !raw.mealIssueAt.length) {
    const slots = Array.isArray(raw.mealSlots) ? raw.mealSlots : [];
    const starts = slots.map((x) => hhmmOf(x && x.start)).filter(Boolean);
    if (starts.length) s.mealIssueAt = starts;
  }
  s.mealIssueAt = normalizeIssueAt(s.mealIssueAt);
  delete s.mealSlots;   // 旧字段不再使用
  return s;
}

// 读档降级状态（SPEC-B3）：
// 非解析错误（EACCES/EBUSY/EISDIR…）时，主档**原样保留**，但我们不能用 .lastgood 顶替后
// 继续写盘——那等于把「一次临时读失败」变成「静默回滚用户一个月的收集」。
// 现在降级后整个进程进入只读：saveState 一律拒绝写，直到某次 loadState 成功（重启/重试）才解除。
let degraded = null;
let degradedLogged = false;
function markDegraded(reason) {
  degraded = { reason: String(reason || ''), at: Date.now() };
  if (!degradedLogged) {
    degradedLogged = true;
    console.warn('[sharkpig-games] 存档不可读，进入只读（不覆盖主档）：' + degraded.reason);
  }
}
function clearDegraded(reason) {
  if (!degraded) return;
  degraded = null;
  degradedLogged = false;
  console.warn('[sharkpig-games] 存档恢复可读，解除只读' + (reason ? '：' + reason : ''));
}
/** 当前是否处于「读档失败、禁止写盘」的降级态（排障/测试用） */
export function isDegraded() {
  return degraded;
}

/**
 * 把磁盘上的 JSON 合并成运行时 state（正常读档 / .lastgood / backups 三条恢复路径共用）。
 *
 * 只合并一层：`quests` / `grow` 是对象，`days` 是日期键表，`events` / `talks` 是集合。
 * 深浅必须显式写：`{...base, ...parsed}` 在旧档缺 `quests` 时会让整个嵌套对象丢失，
 * 面板读 `quests.list` 直接崩（docs/QUEST-DESIGN.md §2.2）。
 */
function mergeParsed(parsed) {
  const base = defaultState();
  const p = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  const merged = { ...base, ...p, version: base.version, pomodoro: { ...base.pomodoro, ...(p.pomodoro ?? {}) } };
  merged.pomodoro.settings = { ...DEFAULT_SETTINGS, ...(merged.pomodoro.settings ?? {}) };
  migrateMealSettings(merged.pomodoro.settings, p.pomodoro && p.pomodoro.settings);
  merged.inventory = { ...(p.inventory ?? {}) };
  merged.canteen = { ...base.canteen, ...(p.canteen ?? {}) };
  merged.unlocked = { ...(p.unlocked ?? {}) };
  merged.quests = {
    ...base.quests,
    ...(p.quests && typeof p.quests === 'object' && !Array.isArray(p.quests) ? p.quests : {}),
  };
  merged.grow = {
    ...base.grow,
    ...(p.grow && typeof p.grow === 'object' && !Array.isArray(p.grow) ? p.grow : {}),
  };
  merged.days = p.days && typeof p.days === 'object' && !Array.isArray(p.days) ? { ...p.days } : {};
  // events 必须用 Array.isArray 校验：旧档/手改档里出现对象时，随后的 push/filter 会全崩
  merged.events = Array.isArray(p.events) ? [...p.events] : [];
  merged.talks = Array.isArray(p.talks) ? [...p.talks] : [];
  return sanitizeFields(merged);
}

export function loadState() {
  try {
    if (!existsSync(STATE_FILE)) {
      clearDegraded('主档不存在（新装/已归档）');
      return defaultState();
    }
    const parsed = JSON.parse(readFileSync(STATE_FILE, 'utf8'));
    const merged = mergeParsed(parsed);

    // 载入成功就补一份 .lastgood：保证任何时候都有可回滚的版本
    try {
      if (!existsSync(STATE_FILE + '.lastgood')) copyFileSync(STATE_FILE, STATE_FILE + '.lastgood');
    } catch { /* ignore */ }
    clearDegraded('主档读取成功');
    return merged;
  } catch (err) {
    // 只有"内容解析失败"才算损坏；ENOENT/EACCES/EBUSY 之类不该把好档改名（白盒 BUG-17）
    const isParseError = err instanceof SyntaxError || /JSON/i.test(String(err && err.message));
    if (!isParseError) {
      // 读不到（但不是坏档）：原文件保持不动，同时禁止本进程再写盘，避免用 .lastgood 覆盖真档
      markDegraded(err);
      console.warn('[sharkpig-games] 读存档失败（非解析错误，保留原文件、进入只读）：' + String(err));
      try {
        const good = STATE_FILE + '.lastgood';
        if (existsSync(good)) {
          const parsed = JSON.parse(readFileSync(good, 'utf8'));
          const m = mergeParsed(parsed);
          console.warn('[sharkpig-games] 主存档读取失败，已改用 .lastgood');
          return m;
        }
      } catch { /* ignore */ }
      return defaultState();
    }
    // 存档坏了先留证据，再尝试用 .lastgood 回滚
    try {
      renameSync(STATE_FILE, STATE_FILE + '.corrupt-' + Date.now());
      console.warn('[sharkpig-games] 存档解析失败，已备份为 .corrupt-*：' + String(err));
      // 优先用 backups/ 里最新的那份（比 .lastgood 新，且可能有用户真实数据）
      try {
        const list = listBackups();
        const newest = list[list.length - 1];
        if (newest) {
          copyFileSync(join(BACKUP_DIR, newest.name), STATE_FILE);
          const recovered = JSON.parse(readFileSync(STATE_FILE, 'utf8'));
          const merged2 = mergeParsed(recovered);
          console.warn('[sharkpig-games] 已从备份恢复：' + newest.name);
          return merged2;
        }
      } catch { /* 继续走 .lastgood */ }
    } catch { /* ignore */ }
    try {
      const good = STATE_FILE + '.lastgood';
      if (existsSync(good)) {
        const parsed = JSON.parse(readFileSync(good, 'utf8'));
        console.warn('[sharkpig-games] 已从 .lastgood 回滚');
        return mergeParsed(parsed);
      }
    } catch { /* ignore */ }
    return defaultState();
  }
}

let lastSaveHash = '';
let lastSaveAt = 0;

// ---------------------------------------------------------------- 存档版本备份
// 每次落盘前把「上一版」快照进 backups/：最多 20 份、最快 5 分钟一份。
// 目的：测试误 reset、手滑、插件写坏数据时永远能回退到几分钟前。
export const BACKUP_DIR = join(dirname(STATE_FILE), 'backups');
export const BACKUP_KEEP = 20;
const BACKUP_MIN_GAP = 5 * 60_000;

export function listBackups() {
  try {
    return readdirSync(BACKUP_DIR)
      .filter((f) => f.endsWith('.json'))
      .sort()
      .map((f) => {
        const p = join(BACKUP_DIR, f);
        let at = 0;
        let size = 0;
        try { at = statSync(p).mtimeMs; size = statSync(p).size; } catch { /* ignore */ }
        return { name: f, at, size };
      });
  } catch { return []; }
}

/** 把当前磁盘上的存档复制一份到 backups/；返回备份文件名或 null */
export function backupNow(reason, force = false) {
  try {
    if (!existsSync(STATE_FILE)) return null;
    const files = listBackups();
    const newest = files[files.length - 1];
    if (!force && newest && Date.now() - newest.at < BACKUP_MIN_GAP) return null;
    mkdirSync(BACKUP_DIR, { recursive: true });
    const d = new Date();
    const pad = (x) => String(x).padStart(2, '0');
    const stamp = d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate())
      + '-' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds());
    const tag = String(reason || 'auto').replace(/[^a-z0-9_-]/gi, '').slice(0, 18) || 'auto';
    let name = stamp + '-' + tag + '.json';
    let i = 1;
    while (existsSync(join(BACKUP_DIR, name))) { name = stamp + '-' + tag + '-' + (i++) + '.json'; }
    copyFileSync(STATE_FILE, join(BACKUP_DIR, name));
    // 只留最近 BACKUP_KEEP 份
    const all = listBackups();
    for (const f of all.slice(0, Math.max(0, all.length - BACKUP_KEEP))) {
      try { unlinkSync(join(BACKUP_DIR, f.name)); } catch { /* ignore */ }
    }
    return name;
  } catch (err) {
    console.warn('[sharkpig-games] 备份失败：' + String(err));
    return null;
  }
}

/**
 * 落盘（SPEC-B1 / SPEC-C1）。
 * 只有一道门：life。旧实例、被取代的实例、别人的 state 对象，全部在这里一次性拦掉——
 * 原来这里是两层（__spgSaveToken + __spgInst/__spgSelfId），两层各自被改过，谁也不完整。
 * @param {object} state
 * @param {import('./lifecycle.js').Lifecycle} life
 * @param {{force?: boolean}} [opts] force 仅供"仍在位"的实例做收尾落盘
 * @returns {boolean} 是否真的写了盘
 */
export function saveState(state, life, opts = {}) {
  try {
    if (!life || !state || typeof state !== 'object') return false;
    if (degraded) return false;   // 读档降级（EACCES/EBUSY…）：宁可不存，也不覆盖用户主档（SPEC-B3）
    if (!opts.force && !life.isActive()) return false;   // 被取代 / 已卸载：闭嘴
    if (state.__spgOwner !== life.id) return false;      // 不是本实例的 state 对象：闭嘴
    // 去抖：整份 JSON 完全一致且 5 分钟内刚写过才跳过。
// 注意（白盒 A-2）：state 里有 lastTickAt/lastDecayAt 这类每拍必变的字段，所以这条跳过条件
// 实际上几乎不会命中——真实写入频率约 30 秒一次。这里不做优化：writeFileSync+rename 是原子的，
// 30 秒一次全量写（~4KB）开销可忽略，而去掉「每拍必变」的指纹反而容易漏写。
    const body = JSON.stringify(state, null, 2);
    if (body === lastSaveHash && Date.now() - lastSaveAt < 300000) return false;

    // .lastgood 每 5 分钟才轮转一次（原来每次落盘都 copy，写 IO 翻倍）
    try {
      const lg = STATE_FILE + '.lastgood';
      const stale = !existsSync(lg) || Date.now() - statSync(lg).mtimeMs > 300000;
      if (stale && existsSync(STATE_FILE)) copyFileSync(STATE_FILE, lg);
    } catch { /* ignore */ }

    mkdirSync(dirname(STATE_FILE), { recursive: true });
    backupNow('auto');   // 备份「上一版」，任何一次写坏都能回退
    const tmp = STATE_FILE + '.tmp';
    writeFileSync(tmp, body, 'utf8');
    renameSync(tmp, STATE_FILE);
    lastSaveHash = body;   // 只有真的写成功才推进去抖指纹（白盒 BUG-16）
    lastSaveAt = Date.now();
    return true;
  } catch (err) {
    console.warn('[sharkpig-games] 写状态失败：' + String(err));
    return false;
  }
}
