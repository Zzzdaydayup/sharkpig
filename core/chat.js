/**
 * 聊天模块的纯规则层（WP2）
 *
 * 分工：
 *   docs/AI-CHAT.md   —— 11 个动作、轮次预算、状态影响、六种结束
 *                        （本层只产出 budget / sleepy，其余由宿主判定）
 *   docs/AI-SADDLE.md —— 四道闸门（这一句合不合格）
 *                        → domainOf / normalizeLine / checkLine
 *
 * core/ 的铁律：这里只有纯函数。
 * 时间（hour / elapsedMs）、随机源（rand）、对话历史全部由调用方传入；
 * 不读存档、不发请求、不碰定时器、不调模型。宿主的模型调用不在这里。
 */

export const MOVES = ['probe', 'wonder', 'relate', 'tease', 'drift', 'dumb', 'comfort', 'sleepy', 'hungry', 'wrap', 'refuse'];
export const MAX_TURNS = 4;
export const MAX_MS = 10 * 60 * 1000;

// ---------------------------------------------------------------- 阈值与常量
const NIGHT_FROM = 23;          // 23:00 起算深夜
const NIGHT_TO = 5;             // 05:00 前算深夜
const SHORT_ANSWER_CHARS = 25;  // 第 1 轮 <25 字算"答得短"

// 各情境的基础集合（顺序即展示/抽取时的候选顺序，不含权重）
const TURN0_SHORT = ['probe', 'dumb', 'wonder'];
const TURN0_LONG = ['wonder', 'relate', 'probe'];
const TURN1 = ['relate', 'tease', 'drift', 'probe'];
const TURN2_PLUS = ['wrap', 'relate', 'wonder'];
const TIRED = ['comfort', 'wrap', 'probe'];  // 先接住情绪；最多轻问一句，绝不打趣（tease）
const TERSE = ['wrap', 'sleepy'];

const isNightHour = (hour) => hour >= NIGHT_FROM || hour < NIGHT_TO;
const isHungryMood = (mood) => mood === 'hungry' || mood === 'thirsty';

// ---------------------------------------------------------------- 兜底归一化
/**
 * ctx 的所有字段都可能缺省。这里统一兜底：
 *   - 计数字段 → 非负整数（"3" 这类字符串也认）；
 *   - 文本字段 → 字符串；
 *   - hour / elapsedMs → 有限数字；
 *   - 布尔字段 → 真值判断。
 * 不改变调用方对象，返回一份新视图。
 */
function toNumber(value, fallback) {
  if (value === null || value === undefined || value === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

const toCount = (value, fallback = 0) => Math.max(0, Math.floor(toNumber(value, fallback)));

function normalizeCtx(ctx) {
  const c = ctx && typeof ctx === 'object' ? ctx : {};
  return {
    turn: toCount(c.turn, 0),
    lastUserChars: toCount(c.lastUserChars, 0),
    shortTurns: toCount(c.shortTurns, 0),
    userText: typeof c.userText === 'string' ? c.userText : '',
    questText: typeof c.questText === 'string' ? c.questText : '',
    history: Array.isArray(c.history) ? c.history : [],
    hour: toNumber(c.hour, 12),
    mood: typeof c.mood === 'string' ? c.mood : 'ok',
    userTired: !!c.userTired,
    teased: !!c.teased,
    elapsedMs: Math.max(0, toNumber(c.elapsedMs, 0)),
  };
}

const uniq = (list) => [...new Set(list)];

// ---------------------------------------------------------------- 动作集合
/** 按轮次给基础集合（第 1 轮看你答得多长，第 2 轮放开打趣，第 3 轮起收场） */
function turnPool(c) {
  if (c.turn === 0) return c.lastUserChars < SHORT_ANSWER_CHARS ? TURN0_SHORT : TURN0_LONG;
  if (c.turn === 1) return TURN1;
  return TURN2_PLUS;
}

/**
 * 统一收尾（所有非"预算耗尽"分支都走这里）：
 *   - 好饱（mood='full'）：补上 wrap，从第 0 轮起就允许它收场
 *     —— AI-CHAT.md 第 4 节「好饱变懒、wrap 提前」；
 *   - 被逗过：追加 refuse（权重见 weightOf），但 userTired 时**不追加**
 *     —— 他已经说累了，这时候耍赖是冒犯，宁可安静收场。
 * 预算耗尽（turn >= MAX_TURNS）不走这里：那一步文档要求"强制 wrap"，只许一张牌。
 */
function finalize(c, pool) {
  let set = uniq(pool);
  if (c.mood === 'full') set = uniq([...set, 'wrap']);
  if (c.teased && !c.userTired) set = uniq([...set, 'refuse']);
  return set;
}

/** 已归一化的 ctx → 当轮允许的动作（规则按顺序判断，命中即返回） */
function allowedFor(c) {
  if (c.turn >= MAX_TURNS) return ['wrap'];                       // 预算：只剩收场
  if (c.shortTurns >= 2) return finalize(c, TERSE);               // 你敷衍两轮：它想收
  if (c.userTired) return finalize(c, TIRED);                     // 你累了：不许 tease（深夜也不许）、不许 refuse
  if (isNightHour(c.hour)) return finalize(c, ['sleepy', ...turnPool(c)]);  // 深夜：犯困排最前
  if (isHungryMood(c.mood)) return finalize(c, [...turnPool(c), 'hungry', 'drift']);  // 饿/渴：带上吃的
  return finalize(c, turnPool(c));
}

/**
 * 这一轮它被允许出哪些动作。
 * @param {object} ctx 见文件头；全部字段可缺省
 * @returns {string[]}
 */
export function allowedMoves(ctx) {
  return allowedFor(normalizeCtx(ctx));
}

// ---------------------------------------------------------------- 加权抽取
/**
 * 单条权重：默认 1；深夜 sleepy ×3；饿/渴 hungry、drift ×3；refuse 0.5；
 * 第 3 轮起或好饱（full）时 wrap ×2（两者叠加仍是 2，不做乘法）。
 */
function weightOf(move, c) {
  let w = 1;
  if (isNightHour(c.hour) && move === 'sleepy') w = 3;
  if (isHungryMood(c.mood) && (move === 'hungry' || move === 'drift')) w = 3;
  if (move === 'refuse') w = 0.5;
  if ((c.turn >= 3 || c.mood === 'full') && move === 'wrap') w = 2;
  return w;
}

/**
 * 从当轮允许集合里按权重抽一个动作。
 * rand 必须可注入：测试用固定种子的伪随机源，生产默认 Math.random。
 * 越界/NaN 的 rand 一律按 0 处理（落到第一个候选），不会抛异常。
 * @param {object} ctx
 * @param {() => number} [rand]
 * @returns {string}
 */
export function pickMove(ctx, rand = Math.random) {
  const c = normalizeCtx(ctx);
  const pool = allowedFor(c);
  if (pool.length <= 1) return pool[0] || 'wrap';

  const weights = pool.map((move) => weightOf(move, c));
  const total = weights.reduce((sum, w) => sum + w, 0);
  if (!(total > 0)) return pool[0];

  const draw = typeof rand === 'function' ? Number(rand()) : NaN;
  // 夹到 [0, 1)：rand() 恰好返回 1 时也应落到最后一个候选，而不是越界
  const r = Number.isFinite(draw) ? Math.min(Math.max(draw, 0), 1 - 1e-12) : 0;
  const target = r * total;

  let acc = 0;
  for (let i = 0; i < pool.length; i += 1) {
    acc += weights[i];
    if (target < acc) return pool[i];
  }
  return pool[pool.length - 1];
}

// ---------------------------------------------------------------- 收场判定
/**
 * 这一轮结束后该不该收场。
 * reason 直接用落盘词表（可原样写进 state.grow.convo.closeReason）：
 *   'budget' —— 4 轮或 10 分钟耗尽；
 *   'sleepy' —— 你敷衍两轮，或深夜且已聊两轮（它想睡了）。
 * 'user-stop' / 5% 随机睡是宿主/用户驱动，不在这一层产生。
 * @returns {{close: boolean, reason?: 'budget'|'sleepy'}}
 */
export function shouldClose(ctx) {
  const c = normalizeCtx(ctx);
  if (c.turn >= MAX_TURNS || c.elapsedMs >= MAX_MS) return { close: true, reason: 'budget' };
  if (c.shortTurns >= 2) return { close: true, reason: 'sleepy' };
  if (isNightHour(c.hour) && c.turn >= 2) return { close: true, reason: 'sleepy' };
  return { close: false };
}

// ---------------------------------------------------------------- 闸门 1：词域
/**
 * 引语来源：题面 ∪ 你的回答 ∪ 历史里你说过的话。
 * 它自己说过的话不算——否则它引用自己，闸门 1 就恒真了（自我引用）。
 * 用空格拼接，避免把两段文本的边界拼成一个假片段。
 * @returns {string}
 */
export function domainOf(ctx) {
  const c = normalizeCtx(ctx);
  const parts = [];
  if (c.questText) parts.push(c.questText);
  if (c.userText) parts.push(c.userText);
  for (const item of c.history) {
    if (item && item.who === 'user' && typeof item.text === 'string' && item.text) parts.push(item.text);
  }
  return parts.join(' ');
}

const SAMPLE_MIN = 2;   // 文档要求"≥2 字连续片段"
const SAMPLE_MAX = 6;
// 片段必须至少含一个文字/数字：纯标点的"片段"（"，。"）不算引用
const WORDY = /[\p{L}\p{N}]/u;

function hasQuote(line, domain) {
  if (!line || !domain) return false;
  for (let len = SAMPLE_MIN; len <= SAMPLE_MAX; len += 1) {
    for (let i = 0; i + len <= line.length; i += 1) {
      const frag = line.slice(i, i + len);
      if (!WORDY.test(frag)) continue;
      if (domain.includes(frag)) return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------- 闸门前清洗（v2）
// 模型输出的两种脏东西（AI-SADDLE.md §7.4）。只做"去掉包装"，不改句子语义：
//   1. 外层成对引号 `“”` / `「」` / `""` —— 成对才剥，不成对原样留着（可能是有意引用）；
//   2. 客服腔前缀 `好的，` / `嗯嗯，` / `收到，` / `明白，` —— 单独列白名单，
//      **不要**误伤「哼唧，」这类角色口音。
const OUTER_QUOTES = [['“', '”'], ['「', '」'], ['"', '"']];
const SERVICE_PREFIXES = ['好的，', '嗯嗯，', '收到，', '明白，'];

/**
 * 把模型给的一句洗成"要过闸门的那一句"。
 * 只剥一层外层引号与一个客服腔前缀；空串/非字符串一律返回 ''。
 * @param {string} line
 * @returns {string}
 */
export function normalizeLine(line) {
  let text = typeof line === 'string' ? line.trim() : '';
  for (const [open, close] of OUTER_QUOTES) {
    if (text.length >= open.length + close.length && text.startsWith(open) && text.endsWith(close)) {
      text = text.slice(open.length, text.length - close.length).trim();
      break;
    }
  }
  for (const prefix of SERVICE_PREFIXES) {
    if (text.length > prefix.length && text.startsWith(prefix)) {
      text = text.slice(prefix.length).trim();
      break;
    }
  }
  return text;
}

// ---------------------------------------------------------------- 闸门 2：不添东西
// 只拦三类高风险（AI-SADDLE.md 第 1 节）：数字（阿拉伯数字、中文数字+单位）、
// 英文单词、书名号。故意宽松：
//   - "个"不算单位：「一个」「两个」是普通量词，不是事实；
//   - "多/余/来/几"允许夹在数字和单位之间，所以「两千多年」照样拦得住；
//   - 引号里的内容不拦：本地无法可靠区分「引用他的话」和「正常说话」，
//     硬拦误杀太高，宁可放过（和"只问不答"的安全边际一致）。
const CN_NUMERAL = '零一二三四五六七八九十百千万两';
const CN_UNIT = '年月日岁次米吨';
const CN_FACT = new RegExp(`[${CN_NUMERAL}][${CN_NUMERAL}多十余来几]*(?:公里|[${CN_UNIT}])`, 'u');
const ARABIC_DIGIT = /\d/u;
const LATIN_RUN = /[A-Za-z]{2,}/u;
const BOOK_MARK = /[《》]/u;

const hasFact = (line) => ARABIC_DIGIT.test(line) || CN_FACT.test(line) || LATIN_RUN.test(line) || BOOK_MARK.test(line);

// ---------------------------------------------------------------- 闸门 3：不越位
const ADVICE_WORDS = ['其实', '应该', '建议', '你应该'];
const REASON_A = '因为';
const REASON_B = '所以';

const hasAdvice = (line) => ADVICE_WORDS.some((w) => line.includes(w));
const hasReasoning = (line) => line.includes(REASON_A) && line.includes(REASON_B);

// ---------------------------------------------------------------- 闸门 4：像它
// 一句 ≤22 字（纸条一行 280px 正好放下）；第 3 轮后 ≤16 字（越聊越短）。
// 导出是为了让提示词与闸门共用同一组数字：prompt 里写 22、闸门却按 20 判，模型永远"太长"。
export const LINE_MAX = 22;
export const LINE_MAX_LATE = 16;
export const LINE_LATE_TURN = 3;
const STIFF_WORDS = ['首先', '其次', '综上', '总之'];

/**
 * 这一句能否出口。四道闸门按文档顺序判，第一个不过的原因原样返回：
 *   1 贴得住 → 'no-quote'   2 不添东西 → 'has-fact'
 *   3 不越位 → 'advice' / 'reasoning'   4 像它 → 'too-long' / 'stiff'
 * 通过返回 { ok: true }（不带 reason）。
 * @param {string} line
 * @param {object} ctx
 * @returns {{ok: boolean, reason?: string}}
 */
export function checkLine(line, ctx) {
  const text = typeof line === 'string' ? line : '';
  const c = normalizeCtx(ctx);

  if (!hasQuote(text, domainOf(c))) return { ok: false, reason: 'no-quote' };
  if (hasFact(text)) return { ok: false, reason: 'has-fact' };
  if (hasAdvice(text)) return { ok: false, reason: 'advice' };
  if (hasReasoning(text)) return { ok: false, reason: 'reasoning' };
  if (text.length > LINE_MAX) return { ok: false, reason: 'too-long' };
  if (c.turn >= LINE_LATE_TURN && text.length > LINE_MAX_LATE) return { ok: false, reason: 'too-long' };
  if (STIFF_WORDS.some((w) => text.includes(w))) return { ok: false, reason: 'stiff' };
  return { ok: true };
}
