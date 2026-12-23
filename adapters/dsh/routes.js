/**
 * DSH 适配层：HTTP 路由
 *
 * 这里只做「读请求 → 调 core / 宿主能力 → 写响应」。业务规则一律在 core/，
 * 可变的运行时状态由 index.js 通过 deps 的 getter/setter 暴露（见 createRouteHandler 的注释）。
 *
 * 从 lib/index.js 里整段搬出来的，逐行保持原行为；不要在这里加规则。
 */
import { readFile } from 'node:fs/promises';
import { createDesktopRoutes } from './desktop-routes.js'; import { handleCanteenArtRoute } from './canteen-art.js';
import { handleBongoRoute } from './bongo-assets.js';
// /backup/restore 用到：路由从 lib/index.js 搬到 adapters/dsh/ 时，这三个 import 没跟着搬过来，
// 导致 restore 一调用就 ReferenceError（被兜底 catch 压成 500），而备份路径恰恰是数据安全的兜底。
import { copyFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { walkPetAlong } from './place-walk.js';
import {
  CATALOG, FEED_VALUE, RARITY_LABEL, RARITY_ORDER, WHEEL, MEAL_TOKEN_MAX,
  pick, maySay, dayKey, activeStreak, ensureDay, hhmmOf, normalizeIssueAt, minutesOf, planMealIssue,
  markUnlocked,
} from '../../core/economy.js';
import { MOOD_LABEL, MOOD_FORCED, resolveMood, reconcileMood, quietHourValue, mutterGate } from '../../core/mood.js';
import {
  clampFocusSec, remainMsOf, startFocusState, pauseFocusState, pausedTooLong, resumeFocusState,
  abandonFocusState, completeFocusState, focusExpired, sleepGapShift, undoAbandonState,
} from '../../core/pomodoro.js';
import { recordRound } from '../../core/progress.js';
import { claim as claimQuest, hash32 } from '../../core/quests.js';
import { allowedMoves, shouldClose, checkLine, normalizeLine } from '../../core/chat.js';
import { askPig } from './pig-llm.js';
import {
  collectFacts, composeTemplateDay, composeDraftDay, validateDiaryDraft,
  chooseFallbackStyle, isDiaryDay, templateIdsForFacts, neighborStyles, STYLES, DIARY_MOOD_IDS,
} from '../../core/diary.js';
import { available as diaryModelAvailable, writeDiary } from './diary-llm.js';
import { applyReward } from '../../core/stock.js';
import { makeBento } from '../../core/canteen.js';
import { MOOD_SAY, planMoodSay, nextMutterClock, planMutter } from '../../core/lines.js';
import { askChat, askWhisper } from './chat-llm.js';
import { MEME_NAMES } from '../../core/memes.js';
import { settingsPatch } from '../../core/settings.js';
import { handleTravelRoutes } from './travel-routes.js'; import { markActivity } from '../../core/travel.js';
import { exchangePlan, wheelPlan } from '../../core/wheel.js';
import { character } from '../../lib/character.js';
import { BACKUP_DIR, BACKUP_KEEP, DIARY_KEEP, STATE_FILE, defaultState, loadState, listBackups, backupNow, isDegraded } from '../../lib/save.js';
import { PET_ROUTE } from '../../lib/pet.js';
/**
 * 收场句（docs/AI-SADDLE.md §4）：v2 里**唯一**允许的固定句。
 *
 * 中间 9 个动作（probe / wonder / relate / tease / drift / dumb / comfort / hungry / refuse）
 * 没有预置句——模型拿不到话就不说中间句，只用 wrap 的收场句包住结局（closeReason=failed）；
 * 念稿比少聊一句更伤。键只剩 wrap / sleepy，别再加回去。
 *
 * 轮换规则（AI-SADDLE.md §4 + §6.6）：
 *   1. 用 `day` 做种子选一个起点，同一天同一动作从同一句开始；
 *   2. 同一动作连续两次不许同一句：记住上次给它选的句子，命中就跳到下一句。
 */
const MOVE_LINES = Object.freeze({
  wrap: ['行，我记住了', '我记下了，今日够了', '收工，我去躺会儿', '好，那我不问了'],
  sleepy: ['…（它把头搁在桌上）', '（打了个哈欠）我听着呢…', '眼皮有点沉…'],
});
/** 每个收场动作上一次真正选中的句子；用来跳过"连续两次同一句" */
const lastLineByMove = Object.create(null);
/**
 * 开场去重：同一道题复访时，别用上一次的开头换个字再说一遍。
 * 每条只存前 12 字（够识别模子，又不至于把整句存进存档），只留最近 3 场。
 */
const OPENER_MAX = 12;
const OPENERS_KEEP = 3;
/**
 * 记住这一场的第一句开场：截断、去重、末 3 条。
 * 只该由 /quests/teach 在"模型真正开过口且不是直接收场"时调用。
 * @param {object} grow state.grow
 * @param {string} line 模型这一场的第一句
 */
function rememberOpener(grow, line) {
  if (!grow || typeof grow !== 'object') return;
  const text = String(line || '').trim().slice(0, OPENER_MAX);
  if (!text) return;
  const prior = (Array.isArray(grow.recentOpeners) ? grow.recentOpeners : [])
    .filter((x) => typeof x === 'string' && x);
  grow.recentOpeners = [...prior.filter((x) => x !== text), text].slice(-OPENERS_KEEP);
}
/**
 * 同一时刻只允许一场对话在跑（桌宠只有一张嘴）。
 * 实测并发第二场会到 1283ms，超过 1.2s 预算（AI-SADDLE.md §7.5）；
 * 所以第二个请求直接拒绝（chat-busy），不排队、也不并发调模型。
 * 模块级：/quests/teach 与 /quests/chat 共用这一道闸。
 */
let convoInflight = false;
/**
 * 为某个收场动作选一句固定句（不含模型）。
 * @param {string} move 已确定的收场动作（wrap / sleepy）
 * @param {number} now 毫秒时间戳（用它的本地日期做种子）
 * @returns {string}
 */
function lineFor(move, now) {
  const lines = MOVE_LINES[move] || MOVE_LINES.wrap;
  const day = dayKey(new Date(now));
  let idx = hash32('spg-chat:' + day + ':' + move) % lines.length;
  if (lines.length > 1 && lines[idx] === lastLineByMove[move]) idx = (idx + 1) % lines.length;
  const line = lines[idx];
  lastLineByMove[move] = line;
  return line;
}
/**
 * /presence 的 body 解析：不假设 content-type。
 * `navigator.sendBeacon` 常见三种形态：JSON 字符串、URL 编码、Blob(text/plain)；
 * 统一按"先 JSON、再 URLSearchParams"的顺序试，失败就当作空对象（宁可不记，不抛异常）。
 */
function parsePresenceBody(raw) {
  const s = String(raw || '').trim();
  if (!s) return {};
  try {
    const j = JSON.parse(s);
    if (j && typeof j === 'object' && !Array.isArray(j)) return j;
  } catch { /* 不是 JSON，继续按 URL 编码试 */ }
  try {
    const params = new URLSearchParams(s);
    const out = {};
    for (const [k, v] of params) out[k] = v;
    return out;
  } catch {
    return {};
  }
}
/** 前端/探针可能传 true/'true'/1/'1'；其余一律 false */
function truthyFlag(v) {
  return v === true || v === 1 || v === '1' || v === 'true';
}
/**
 * @param {object} deps
 *   函数/常量：pet、pose、P、persist、remainMs、syncMenu、syncMealTokens、enterIdle、startFocus、
 *   finishFocus、tick、moodView、snapshot、json、readJsonBody、readBody、handleLabel、
 *   moodSay、openWaiters、startGuardLoop、stopGuardLoop、ROUTE、GOBBLE_ANIM、DIRECT_EAT_ANIM、PLACE_MODE_ENABLED、
 *   FEED_LINES_EAT、FEED_LINES_DRINK、CANTEEN_REFUSE
 *   llmCtx：Cordis ctx，原样交给 pig-llm（由它每次请求现读 ctx.llm / 默认模型）
 *   可变状态（getter/setter）：state、port、openAt、openPanel、pendingFeed、
 *   lastPos、selftest、selftestAt、feedSeq
 */
/**
 * 喂食演出的唯一 token：编排器用它做幂等判定（同一段演出的重复请求会被拒为 duplicate）。
 * 必须放在模块作用域——handler 里的 `let` 每个请求都会重置，token 会退化成常量。
 */
let feedShowSeq = 0;
/** 每次点击一个唯一 token：连点要能各自重放（同 token 会被编排器判 duplicate） */
let clickShowSeq = 0;
/** R71：鲨猪表情包只允许核心名单内的文件。 */
const MEME_SET = new Set(MEME_NAMES);
const CHAT_KEEP = 40;
const CHAT_TEXT_MAX = 300;
export function createRouteHandler(deps) {
  const desktopRoutes = createDesktopRoutes({ deps, json: (...args) => json(...args) });
  const {
    pet, pose, director, P, persist, remainMs, syncMenu, syncMealTokens, enterIdle, startFocus, finishFocus, tick,
    CLICK_ANIMS,
    moodView, snapshot, json, readJsonBody, readBody, handleLabel, moodSay, openWaiters,
    startGuardLoop, stopGuardLoop, nowMs, feedLineFor,
    questEvent, questPresence, questGrant, questAllDone, refreshQuestProgress,
    llmCtx,
    ROUTE, GOBBLE_ANIM, DIRECT_EAT_ANIM, PLACE_MODE_ENABLED, FEED_LINES_EAT, FEED_LINES_DRINK, CANTEEN_REFUSE,
  } = deps;
  // ---------------------------------------------------------------- 委托/聊天辅助
  // 这些辅助只做"读 state → 返回投影/推进对话"，规则仍由 core/chat.js 决定。
  const stateNow = () => deps.state;
  const findQuest = (id) => {
    const list = stateNow().quests && Array.isArray(stateNow().quests.list) ? stateNow().quests.list : [];
    return id ? list.find((q) => q && q.id === id) || null : null;
  };
  /** 组装 core/chat.js 的 ctx：turn 是「已完成的轮数」，从 0 起（0 = 它还没说过话） */
  function buildChatCtx(convo, userText, now) {
    const turns = Array.isArray(convo && convo.turns) ? convo.turns : [];
    const pigTurns = turns.filter((t) => t && t.who === 'pig').length;
    const userTexts = turns.filter((t) => t && t.who === 'user').map((t) => String(t.text || ''));
    const allUser = [...userTexts, String(userText || '')];
    let shortTurns = 0;
    for (let i = allUser.length - 1; i >= 0 && allUser[i].length < 8; i -= 1) shortTurns += 1;
    const st = stateNow();
    const quest = findQuest(convo && convo.questId);
    const mood = (st.canteen && st.canteen.mood && st.canteen.mood.code) || 'ok';
    return {
      turn: pigTurns,
      lastUserChars: String(userText || '').length,
      shortTurns,
      userText: String(userText || ''),
      questText: quest ? String(quest.text || '') : String((convo && convo.topic) || ''),
      history: turns,
      hour: new Date(now).getHours(),
      mood,
      // 宿主按用户原话判断"你说累了"；"被逗过"由模型上一轮返回的 teased 决定，
      // 正则只做兜底（AI-CHAT.md §5 / §8）——解锁后整场有效，refuse 才可能出现。
      userTired: /累|困|烦|疲|没力气|不想聊|算了/.test(String(userText || '')),
      teased: !!convo.teased || /你是不是|该不会|不会吧/.test(String(userText || '')),
      elapsedMs: Math.max(0, now - (Number(convo && convo.startedAt) || now)),
    };
  }
  function appendTurn(convo, who, move, text, now) {
    if (!Array.isArray(convo.turns)) convo.turns = [];
    const turn = { who, text: String(text || ''), at: now };
    if (move) turn.move = move;
    convo.turns.push(turn);
    if (move) {
      if (!convo.moveCounts || typeof convo.moveCounts !== 'object') convo.moveCounts = {};
      convo.moveCounts[move] = (Number(convo.moveCounts[move]) || 0) + 1;
    }
    return turn;
  }
  /**
   * 收下一句模型输出：动作先落回允许集合（越界 → 集合首位，不重试），
   * 句子先规范化（去外层引号 / 客服腔前缀）再上四道闸门。
   * 不写 state；调用方决定是否 appendTurn。
   */
  function acceptPigLine(ctx, reply, allowed) {
    const move = allowed.includes(reply.move) ? reply.move : (allowed[0] || 'wrap');
    const line = normalizeLine(reply.line);
    const gate = checkLine(line, ctx);
    if (!gate.ok) return { ok: false, reason: gate.reason, line, move };
    return { ok: true, move, line, teased: reply.teased === true };
  }
  function commitPigTurn(convo, accepted, now, debug) {
    appendTurn(convo, 'pig', accepted.move, accepted.line, now);
    // 他这一句在逗它 → 整场解锁 refuse（AI-CHAT.md §5「你说回了它一句」）
    if (accepted.teased) convo.teased = true;
    const closeReason = accepted.move === 'wrap' || accepted.move === 'sleepy' || accepted.move === 'refuse'
      ? accepted.move : '';
    return { move: accepted.move, line: accepted.line, closeReason, debug };
  }
  /**
   * 拿不到合格句子：不说任何中间句，只用收场句包住结局（AI-SADDLE.md §3/§4）。
   * closeReason 仍是 `failed`（诊断信号，与"它自己收场"在数据上分得开）。
   * 失败原因同时进 /debug/console 的事件环，事后排障不靠猜。
   */
  function failedPigTurn(convo, now, reason) {
    console.warn('[sharkpig-games] 长本事这一轮没拿到合格句子：' + reason);
    try {
      deps.debugEvents.push({ at: now, kind: 'chat.fail', detail: { reason } });
      if (deps.debugEvents.length > 300) deps.debugEvents.splice(0, deps.debugEvents.length - 300);
    } catch { /* 排障信息丢了也不能影响收场 */ }
    const line = lineFor('wrap', now);
    appendTurn(convo, 'pig', 'wrap', line, now);
    return { move: 'wrap', line, closeReason: 'failed', debug: { source: 'model', reason } };
  }
  /**
   * 这一轮它说什么。
   *   1. 规则先判收场（预算/睡意）：念收场句，不调模型（AI-SADDLE.md §3）；
   *   2. 否则把允许集合交给模型挑动作（越界回落集合首位）；
   *   3. 句子规范化 → 四道闸门；不过就带原因回灌，**只重写一次**；
   *   4. 仍不过 / 超时 / 解析失败 → `failed` 收场，不念任何中间句。
   * @param {{avoidOpeners?: string[]}} [options] 新建对话时传入最近几场的开场，让模型换说法
   * 不落 state；是否收场、写进 convo 由调用方做。
   */
  async function pickPigTurn(convo, ctx, now, options = {}) {
    const allowed = allowedMoves(ctx);
    const sc = shouldClose({ ...ctx, turn: (Number(ctx.turn) || 0) + 1 });
    if (sc.close) {
      // 预算/睡意是"动作"，不是"回应"：固定句只在收场时允许（AI-SADDLE.md §4）
      const move = sc.reason === 'budget' ? 'wrap' : 'sleepy';
      const line = lineFor(move, now);
      appendTurn(convo, 'pig', move, line, now);
      return { move, line, closeReason: sc.reason, debug: { source: 'preset', reason: sc.reason } };
    }
    const ask = {
      questText: ctx.questText,
      userText: ctx.userText,
      history: ctx.history,
      allowed,
      turn: ctx.turn,
      avoidOpeners: Array.isArray(options.avoidOpeners) ? options.avoidOpeners : [],
    };
    const first = await askPig(llmCtx, ask);
    if (!first.ok) return failedPigTurn(convo, now, 'model:' + first.reason);
    const accepted = acceptPigLine(ctx, first, allowed);
    if (accepted.ok) return commitPigTurn(convo, accepted, now, { source: 'model', ...first.debug });
    // 闸门不过：把具体原因回灌重写一次（"你提到了他没说过的数字"比"不合格"有用）
    const second = await askPig(llmCtx, {
      ...ask,
      retry: { reason: accepted.reason, line: accepted.line },
    });
    if (!second.ok) return failedPigTurn(convo, now, 'retry:' + second.reason);
    const retried = acceptPigLine(ctx, second, allowed);
    if (!retried.ok) {
      return failedPigTurn(convo, now, 'gate:' + accepted.reason + '->' + retried.reason);
    }
    return commitPigTurn(convo, retried, now, { source: 'model', retried: true, ...second.debug });
  }
  // ---------------------------------------------------------------- 日记（WP11）
  /**
   * 同一天正在生成的主编稿：day → Promise。
   *
   * SPEC-A5 的精神在日记这里的落法是两条：
   *   1. 在**任何 await 之前**把"这一天已经有人在写了"落定（diaryInflight.set 是同步的），
   *      第二个请求只等同一个 Promise，绝不并发调第二次模型；
   *   2. 模型回来后，state.diary 与落盘在一个同步段里一次做完，之后才回响应——
   *      不存在"响应发出去了、盘上还没有"的窗口，也就不可能重掷骰子（DIARY-DESIGN §6）。
   */
  const diaryInflight = new Map();
  const diaryEntries = (st) => (Array.isArray(st.diary) ? st.diary : []);
  const diaryEntryOf = (st, day) => diaryEntries(st).find((e) => e && e.day === day) || null;
  /** 对外只投影这五个字段（契约冻结；blocks 只留在存档里排障用）。 */
  const diaryEntryView = (e) => ({
    day: e.day,
    style: e.style,
    source: e.source,
    text: typeof e.text === 'string' ? e.text : '',
    at: Number(e.at) || 0,
    ...(DIARY_MOOD_IDS.includes(e.mood) ? { mood: e.mood } : {}),
  });
  /**
   * 主编稿 → 落盘条目：style 必须取**通过闸门的那一稿**，不在这里重新挑。
   *
   * 线上出过「style:'none' 却有正文」：`composeDraftDay` 对不认识的 style 会回落 'none'，
   * 但 blocks/text 照旧保留——core 与 save 的 STYLES 版本错位时就会写出这种脏标签。
   * 这里做最后一道：有正文就必须有真实风格，取不到就返回 null，让调用方走模板降级
   * （降级风格的 `chooseFallbackStyle` 保证当天写得出来，同样不会产出 none 带正文）。
   */
  function entryFromDraft(facts, draft, now) {
    const entry = composeDraftDay(facts, draft, { at: now });
    if (!entry.text) return entry;                      // 真空页：style=none 是对的
    const style = draft && STYLES.includes(draft.style) ? draft.style : '';
    return style ? { ...entry, style } : null;
  }
  /** 前几条日记的第一句（防复读；只取到第一个句末，最多 24 字）。 */
  const recentDiaryOpeners = (st, day, n) => diaryEntries(st)
    .filter((e) => e && typeof e.day === 'string' && e.day < day && typeof e.text === 'string' && e.text.trim())
    .sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0))
    .slice(0, n)
    .map((e) => e.text.split(/[。！？!?\n]/)[0].trim().slice(0, 24))
    .filter(Boolean);
  /**
   * 写一天。调用方保证：day 合法且 < 今天、这一天还没有条目。
   *
   * 流程（DIARY-DESIGN §1 / §5）：
   *   collectFacts → 主编（一次）→ 闸门 → 不过带原因重写一次 → 还不过就模板降级。
   * 永远不会把"生成失败"抛给前端：最差是一条模板（甚至空页），而不是报错。
   *
   * "同一种风格不许连续两天"按**相邻两天**判：用户从后往前翻，补写顺序是倒着的，
   * 所以避开的风格取自 day±2 内**已经存在**的条目（前后都算，见 core 的 neighborStyles）。
   *
   * @returns {Promise<{ok:true, entry:object} | {ok:false, reason:'no-facts'}>}
   */
  async function composeDiary(st, day, now) {
    const facts = collectFacts(st, day);
    // 事实层什么都没有：不写（契约里这是 no-facts，前端按空页显示；不落条目）。
    if (!facts.hasAnyEvent) return { ok: false, reason: 'no-facts' };

    const recentStyles = neighborStyles(diaryEntries(st), day);
    const input = {
      facts,
      recentStyles,
      recentOpeners: recentDiaryOpeners(st, day, 2),
      templateIds: templateIdsForFacts(facts),
    };
    let entry = null;
    let gate = '';
    if (diaryModelAvailable(llmCtx)) {
      const first = await writeDiary(llmCtx, input);
      if (first.ok) {
        const verdict = validateDiaryDraft(first.draft, facts, recentStyles);
        if (verdict.ok) {
          // 落盘 style = 这一稿（通过闸门的那一稿）的 style，不另挑、不回落。
          entry = entryFromDraft(facts, first.draft, now);
          if (!entry) gate = 'bad-style:' + String(first.draft.style || '(empty)');
        } else {
          gate = verdict.reason;
          // 闸门不过：把准确原因回灌给主编，**只重写一次**（AI-SADDLE 同一套纪律）。
          const second = await writeDiary(llmCtx, {
            ...input,
            retry: { reason: verdict.reason, draft: first.draft },
          });
          if (second.ok) {
            const again = validateDiaryDraft(second.draft, facts, recentStyles);
            if (again.ok) {
              // 取第二稿的 style：首稿被拦时，最终落盘的是重写稿，不是首稿。
              entry = entryFromDraft(facts, second.draft, now);
              if (!entry) gate = 'bad-style:' + String(second.draft.style || '(empty)');
            } else gate = again.reason;
          }
        }
      } else {
        gate = first.reason;
      }
    }
    if (!entry) {
      // 降级：挑一个最近没用过、当天事实又写得出的风格，交给模板产线（数字一定准）。
      const style = chooseFallbackStyle(facts, recentStyles);
      entry = { ...composeTemplateDay(facts, { style }), at: now };
      if (gate) {
        // 失败原因进排障事件环（不落盘、不给前端）：事后查"为什么那天是流水账"不用猜。
        try {
          deps.debugEvents.push({ at: now, kind: 'diary.fallback', detail: { day, reason: gate, style } });
          if (deps.debugEvents.length > 300) deps.debugEvents.splice(0, deps.debugEvents.length - 300);
        } catch { /* 排障信息丢了也不能影响落盘 */ }
      }
    }
    // 落定：状态一次改完 + 同步落盘，之后才回响应（SPEC-A5）。
    st.diary = [...diaryEntries(st), entry].slice(-DIARY_KEEP);
    persist();
    return { ok: true, entry: diaryEntryView(entry) };
  }

  /**
   * 长本事接口的统一响应：快照 + 这一轮的话。
   * 失败原因挂在 debug.chat 里（不覆盖 /state 原有的 debug 投影），便于排障。
   */
  function chatPayload(convo, pig, extra) {
    const snap = snapshot();
    return {
      ...snap, ok: true, convo, move: pig.move, line: pig.line,
      close: !!pig.closeReason, closeReason: pig.closeReason || '',
      ...(extra || {}),
      debug: { ...(snap.debug || {}), chat: pig.debug || null },
    };
  }

  /**
   * 收场：六种结束方式（含 `failed`）都算任务完成（docs/AI-CHAT.md §6 铁律）。
   * 只留末一次对话用于复习；state.talks 只给日记用（最多 60 条）。
   */
  function closeConvo(convo, reason, now) {
    if (!convo || convo.closeReason) return false;
    convo.closeReason = reason;
    convo.closedAt = now;
    const st = stateNow();
    const quest = findQuest(convo.questId);
    const texts = (Array.isArray(convo.turns) ? convo.turns : [])
      .filter((t) => t && t.who === 'user')
      .map((t) => String(t.text || ''));
    const text = texts.join('\n');
    if (quest && quest.goal && quest.goal.kind === 'teach' && !(Number(quest.doneAt) > 0)) {
      const meta = { ...(quest.meta || {}), text };
      st.quests.list = st.quests.list.map((q) => (q === quest ? { ...q, doneAt: now || 1, meta } : q));
    }
    const topic = quest ? String(quest.text || '') : String(convo.topic || '');
    st.talks = [...(Array.isArray(st.talks) ? st.talks : []), {
      day: dayKey(new Date(now)),
      topic,
      text,
      gist: text.slice(0, 20),
      chars: text.length,
      at: now || 1,
      reviewed: false,
    }].slice(-60);
    if (st.grow) st.grow.pendingId = '';
    return true;
  }

  return async (req, res) => {
    // 一次请求内用的快照；凡是会被引擎在 await 期间改的，走 deps.xxx 现读
    let state = deps.state;
    let port = deps.port;
    let pendingFeed = deps.pendingFeed;
    let lastPos = deps.lastPos;
    let selftest = deps.selftest;
    let selftestAt = deps.selftestAt;
    let feedSeq = deps.feedSeq;
    const openAt = deps.openAt;
    const openPanel = deps.openPanel;

        const url = new URL(req.url ?? '/', 'http://127.0.0.1');
        const rest = url.pathname.slice(ROUTE.length) || '/';
        try {
          // R71 桌面模式：PiP 独立文档（自己的帧循环，不依赖 DSH 标签页的 rAF）。
          if (rest === '/desktop' && req.method === 'GET') {
            res.statusCode = 200;
            res.setHeader('content-type', 'text/html; charset=utf-8');
            res.setHeader('cache-control', 'no-store');
            return res.end('<!doctype html><html><head><meta charset="utf-8">'
              + '<meta name="viewport" content="width=device-width,initial-scale=1">'
              + '<style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:transparent}'
              + 'body{position:relative}#stage{position:fixed;inset:0}</style></head>'
              + '<body><div id="stage"></div>'
              + '<script src="' + ROUTE + '/runtime/renderer.js"></script>'
              + '<script src="' + ROUTE + '/bongo/controller.js"></script>'
              + '<script src="' + ROUTE + '/desktop.js"></script></body></html>');
          }
          if (rest === '/desktop.js' && req.method === 'GET') {
            try {
              const buf = await readFile(new URL('../../assets/desktop/desktop.js', import.meta.url));
              res.statusCode = 200;
              res.setHeader('content-type', 'text/javascript; charset=utf-8');
              res.setHeader('cache-control', 'no-store');
              return res.end(buf);
            } catch {
              return json(res, 404, { ok: false, error: 'not found' });
            }
          }
          if (await desktopRoutes(req, res, rest)) return;
          if (rest === '/runtime/renderer.js' && req.method === 'GET') {
            try {
              const buf = await readFile(new URL('../../lib/client/parts/84-runtime.js', import.meta.url));
              res.statusCode = 200;
              res.setHeader('content-type', 'text/javascript; charset=utf-8');
              res.setHeader('cache-control', 'no-store');
              return res.end(buf);
            } catch {
              return json(res, 404, { ok: false, error: 'not found' });
            }
          }
          if (rest.startsWith('/pic/') && req.method === 'GET') {
            const name = decodeURIComponent(rest.slice(5)).replace(/[^A-Za-z0-9._-]/g, '');
            try {
              // 本文件在 adapters/dsh/，素材在包根的 assets/food/ —— 要退两层（搬出 lib/index.js 时这里少退了一层，全站图片 404）
        const buf = await readFile(new URL('../../assets/food/' + name, import.meta.url));
              res.statusCode = 200;
              res.setHeader('content-type', 'image/png');
              res.setHeader('cache-control', 'no-cache');
              return res.end(buf);
            } catch {
              return json(res, 404, { ok: false, error: 'not found' });
            }
          }
          if (await handleCanteenArtRoute(req, res, rest, json)) return;
          if (await handleBongoRoute(req, res, rest, json)) return;
          // 点击音效（R69）：从 assets/sound/ 读，只放 wav；客户端按 path 直接 <audio> 播。
          if (rest.startsWith('/sound/') && req.method === 'GET') {
            const name = decodeURIComponent(rest.slice(7)).replace(/[^A-Za-z0-9._-]/g, '');
            if (!/\.wav$/i.test(name)) return json(res, 404, { ok: false, error: 'not found' });
            try {
              const buf = await readFile(new URL('../../assets/sound/' + name, import.meta.url));
              res.statusCode = 200;
              res.setHeader('content-type', 'audio/wav');
              res.setHeader('cache-control', 'public, max-age=86400');
              return res.end(buf);
            } catch {
              return json(res, 404, { ok: false, error: 'not found' });
            }
          }
          // R71 表情包：只接受 MEME_NAMES 名单，路径不带目录。
          if (rest.startsWith('/meme/') && req.method === 'GET') {
            const name = decodeURIComponent(rest.slice(6)).replace(/\.png$/i, '');
            if (!MEME_SET.has(name)) return json(res, 404, { ok: false, error: 'not found' });
            try {
              const buf = await readFile(new URL('../../pet/鲨猪-memes/' + name + '.png', import.meta.url));
              res.statusCode = 200;
              res.setHeader('content-type', 'image/png');
              res.setHeader('cache-control', 'public, max-age=86400');
              return res.end(buf);
            } catch {
              return json(res, 404, { ok: false, error: 'not found' });
            }
          }
          // 调试接口守卫：需要自定义头。浏览器跨站 POST 无法带自定义头（会触发预检且服务端不放行），
          // 所以这既挡 CSRF，也不影响本地 curl / 测试脚本。
          const DEV_PATHS = ['/grant', '/reset', '/clear', '/selftest', '/selftest/run', '/reload', '/mood/eval', '/mood/stop', '/mutter/eval', '/meal/token', '/meal/eval', '/backup/save', '/backup/restore', '/runtime/enable'];
          if (DEV_PATHS.includes(rest) && req.headers['x-dsh-games-dev'] !== '1') {
            return json(res, 403, { ok: false, reason: 'dev-only' });
          }
          // 把磁盘上的存档重新读进内存（测试结束后用，避免内存里的测试数据覆盖真实存档）
          if (rest === '/reload' && req.method === 'POST') {
            state = deps.state = loadState();
            return json(res, 200, { ok: true, inventory: Object.keys(state.inventory || {}).length });
          }
          // 长轮询：菜单点击后立即返回，最迟 20 秒超时（前端会重新挂上）
          if (rest === '/wait-open' && req.method === 'GET') {
            const since = Number((req.url || '').split('since=')[1] || 0) || 0;
            if (openAt && openAt !== since) return json(res, 200, { openAt, openPanel });
            let finished = false;
            let timer = null;
            const finish = (v) => {
              if (finished) return;
              finished = true;
              openWaiters.delete(finish);
              if (timer) clearTimeout(timer);
              json(res, 200, v);
            };
            timer = setTimeout(() => finish({ openAt: 0 }), 20000);
            openWaiters.add(finish);
            req.on('close', () => {
              if (finished) return;
              finished = true;
              openWaiters.delete(finish);
              clearTimeout(timer);
            });
            return;
          }
          // 拖拽这类宠物自身交互会绕过我们的锁、把姿态顶掉；前端在拖拽结束时打这里，
          // 立刻把强制状态姿态重新按上去（最多 1 帧的视觉延迟）
          if (rest === '/mood/resync' && req.method === 'POST') {
            const r = await pose.resync();
            if (r.skipped) return json(res, 200, { ok: true, skipped: true, phase: r.phase });
            return json(res, 200, { ok: true, mood: moodView(nowMs()) });
          }
          // 强制状态下点击/菜单动作的回应：让宠物说一句（6 秒内不重复叨叨）
          if (rest === '/mood/say' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const kind = body && body.kind === 'menu' ? 'menu' : 'click';
            try {
              const r = await moodSay(kind);
              return json(res, 200, r);
            } catch (e) {
              return json(res, 500, { ok: false, reason: 'server-error', detail: String(e && e.stack || e).slice(0, 400) });
            }
          }
          // 前端自建右键菜单（强制状态下宠物本体点不动了）走这里
          if (rest === '/menu/action' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const label = body && typeof body.label === 'string' ? body.label : '';
            const okLabel = ['🍅 番茄钟', '🐷 猪猪食堂', '🍀 旅行', '🔔 勿扰：关', '🔕 勿扰：开', '🍖 猪猪食堂', '💬 对话', '⚙ 设置'].includes(label)
              || label.includes('番茄钟') || label.includes('食堂') || label.includes('旅行') || label.includes('勿扰')
              || label.includes('对话') || label.includes('设置');
            if (!okLabel) return json(res, 400, { ok: false, reason: 'bad-label' });
            await handleLabel(label);
            return json(res, 200, { ok: true, label });
          }
          // 存档版本备份：查看 / 立即备份 / 回滚
          if (rest === '/backup/list' && req.method === 'GET') {
            const list = listBackups().map((b) => ({
              name: b.name,
              at: b.at,
              size: b.size,
              ageMin: Math.round((Date.now() - b.at) / 60000),
            }));
            return json(res, 200, { ok: true, dir: BACKUP_DIR, keep: BACKUP_KEEP, list });
          }
          if (rest === '/backup/save' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const name = backupNow((body && body.reason) || 'manual', true);
            return json(res, 200, name ? { ok: true, name } : { ok: false, reason: 'no-state-file' });
          }
          if (rest === '/backup/restore' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const want = body && typeof body.name === 'string' ? body.name.replace(/[^0-9A-Za-z._-]/g, '') : '';
            if (!want) return json(res, 400, { ok: false, reason: 'bad-request' });
            const src = join(BACKUP_DIR, want);
            if (!existsSync(src)) return json(res, 404, { ok: false, reason: 'not-found' });
            // 回滚前先把当前存档也留一份，避免回滚本身不可逆
            backupNow('before-restore', true);
            copyFileSync(src, STATE_FILE);
            state = deps.state = loadState();
            persist();
            await syncMenu(true);
            return json(res, 200, { ok: true, restored: want, inventory: Object.keys(state.inventory || {}).length });
          }
          // 用户点了宠物身体（由本插件客户端上报）：dsh-pet 的点击动作是纯客户端播放，
          // 宿主 /state 看不到，所以这里开一个「用户动作窗口」，让姿态引擎彻底让路。
          if (rest === '/click' && req.method === 'POST') {
            questEvent('pet.click', null); state.travel = markActivity(state.travel, { now: nowMs(), kind: 'touch' }); persist();
            // dsh-pet 自己的点击回应已关（animations.clicks: []）：改由编排器播一段 user-touch 演出，
            // 这样"点一下猪"仍然有反馈，但换哪段片由我们决定（不再绕过编排器）。
            if (Array.isArray(CLICK_ANIMS) && CLICK_ANIMS.length) {
              const clip = CLICK_ANIMS[Math.floor(Math.random() * CLICK_ANIMS.length)];
              director.request({ kind: 'user-touch', token: 'click:' + (++clickShowSeq), clips: [{ name: clip }], interruptible: 'immediate' });
            }
            return json(res, 200, { ok: true, untilMs: 0 });
          }
          if (rest === '/state' && req.method === 'GET') return json(res, 200, snapshot());

          // ---------- 旅行 / 属性 / 护照（100 城）----------
          // 具体壳在 adapters/dsh/travel-routes.js；规则全在 core/travel.js。
          if (rest.startsWith('/travel/') || rest.startsWith('/life/')) {
            const handled = await handleTravelRoutes(req, res, rest, {
              state, persist, nowMs, snapshot, json, readJsonBody, llmCtx,
            });
            if (handled) return;
          }

          // ---------- 新运行时（P1 / W3a）---------- 宿主算、客户端演：只投影与输入转发（规则在 core）；投影**不**进 /state，关闭回 disabled，打开含 intent/pose/atlas。
          if (rest === '/runtime' && req.method === 'GET') {
            return json(res, 200, deps.runtime.snapshot());
          }
          // 用户输入（click / feed / pose）：非法字段 400；pose 不要求 build（SPEC-C9）、忽略 scale（SPEC-C6），写入 settings.pose 并 persist。
          if (rest === '/runtime/input' && req.method === 'POST') {
            const body = await readJsonBody(req);
            const type = body && typeof body.type === 'string' ? body.type : '';
            if (type === 'pose') {
              // 只认真正的数字：Number(null) === 0、Number('0.5') 也能过，会把脏值静默夹成 0。
              if (typeof body.x !== 'number' || !Number.isFinite(body.x)
                || typeof body.y !== 'number' || !Number.isFinite(body.y)) {
                return json(res, 400, { ok: false, reason: 'bad-input' });
              }
              // flip 允许 boolean 或 ±1（旧客户端/测试常用 ±1），统一成 boolean 再进 core。
              let flip;
              if (body.flip === true || body.flip === 1) flip = true;
              else if (body.flip === false || body.flip === -1) flip = false;
              else if (body.flip !== undefined) return json(res, 400, { ok: false, reason: 'bad-input' });
              // build / scale 都不进 runtime：build 是诊断字段，scale 是配置不是输入。
              const snap = deps.runtime.input({ type: 'pose', x: body.x, y: body.y, flip });
              if (snap && snap.pose) {
                const settings = deps.state && deps.state.pomodoro && deps.state.pomodoro.settings;
                if (settings && typeof settings === 'object') {
                  settings.pose = { x: snap.pose.x, y: snap.pose.y, flip: !!snap.pose.flip, v: 2 };
                  persist();
                }
              }
              return json(res, 200, snap);
            }
            if (type !== 'click' && type !== 'feed') return json(res, 400, { ok: false, reason: 'bad-input' });
            if (type === 'click') {
              if (body.wake === true || !deps.runtime.enabled) return json(res, 200, deps.runtime.input({ type: 'click' }));
              // 正常点击：补 pet.click + travel touch；questEvent 已调 runtime.feature('click')，勿再 input。wake/关态维持旧 runtime.input 语义。
              questEvent('pet.click', null); state.travel = markActivity(state.travel, { now: nowMs(), kind: 'touch' }); persist();
              return json(res, 200, deps.runtime.snapshot());
            }
            return json(res, 200, deps.runtime.input({ type }));
          }
          // 开发开关：改内存开关，并把选择写进存档（只走现有 persist 唯一写盘路径，SPEC-B1）。
          // R2/T23：settings.runtime 缺省（旧档没有字段）= 开启；只有显式 'off' 才回退旧引擎。
          if (rest === '/runtime/enable' && req.method === 'POST') {
            const body = await readJsonBody(req);
            if (!body || typeof body.enabled !== 'boolean') return json(res, 400, { ok: false, reason: 'bad-request' });
            deps.runtime.setEnabled(body.enabled);
            const settings = deps.state && deps.state.pomodoro && deps.state.pomodoro.settings;
            if (settings && typeof settings === 'object') {
              settings.runtime = body.enabled ? 'canvas' : 'off';
              persist();
            }
            return json(res, 200, { ok: true, enabled: deps.runtime.enabled });
          }
          // 图集页图（只读）：文件名只允许 [A-Za-z0-9._-] 且必须字母数字开头（挡 .. 与点文件），
          // 只认 .json / .webp；目录 = runtime.atlasDir（默认包内 assets/pet/atlas）。
          if (rest.startsWith('/runtime/atlas/') && req.method === 'GET') {
            const raw = rest.slice('/runtime/atlas/'.length);
            let name = '';
            try { name = decodeURIComponent(raw); } catch { name = ''; }
            const okName = /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name);
            const ext = okName ? name.slice(name.lastIndexOf('.')).toLowerCase() : '';
            if (!okName || (ext !== '.json' && ext !== '.webp')) return json(res, 404, { ok: false, error: 'not found' });
            try {
              const buf = await readFile(join(deps.runtime.atlasDir, name));
              res.statusCode = 200;
              res.setHeader('content-type', ext === '.json' ? 'application/json; charset=utf-8' : 'image/webp');
              res.setHeader('cache-control', 'no-cache');
              return res.end(buf);
            } catch {
              return json(res, 404, { ok: false, error: 'not found' });
            }
          }

          // ---------- 客户端自检台 ----------
          // POST /debug/report：浏览器心跳（客户端每 5 秒一次）。只存内存，不落盘。
          if (rest === '/debug/report' && req.method === 'POST') {
            const body = await readJsonBody(req);
            if (!body) return json(res, 400, { ok: false, reason: 'bad-request' });
            const at = nowMs();
            const evs = Array.isArray(body.events) ? body.events.slice(-50) : [];
            for (const e of evs) {
              if (!e || !e.kind) continue;
              deps.debugEvents.push({ at: Number(e.at) || at, kind: String(e.kind).slice(0, 40), detail: e.detail ?? null });
            }
            if (deps.debugEvents.length > 300) deps.debugEvents.splice(0, deps.debugEvents.length - 300);
            deps.debugReport = {
              at,
              caps: Array.isArray(body.caps) ? body.caps.slice(0, 40).map((c) => String(c).slice(0, 40)) : [],
              ageSec: Number(body.ageSec) || 0,
              href: String(body.href || '').slice(0, 200),
              ua: String(body.ua || '').slice(0, 200),
              poll: body.poll && typeof body.poll === 'object' ? body.poll : null,
              eventCount: evs.length,
            };
            return json(res, 200, { ok: true, at });
          }

          // GET /debug/console[?format=text]：服务端状态 + 客户端心跳 + 宠物端当前片段，一次看全
          if (rest === '/debug/console' && req.method === 'GET') {
            const snap = snapshot();
            const rep = deps.debugReport;
            const c = deps.state.canteen;
            const view = {
              at: nowMs(),
              server: {
                phase: snap.phase,
                mood: snap.canteen.mood.code,
                satiety: Math.round(Number(c.satiety) || 0),
                thirst: Math.round(Number(c.thirst) || 0),
                pendingFeed: deps.pendingFeed,
                actionBusy: snap.debug ? snap.debug.actionBusy : null,
                feedFx: deps.FEED_FX,
                build: snap.debug && snap.debug.build,
              },
              client: rep
                ? { ageMs: Math.max(0, nowMs() - rep.at), ...rep }
                : null,
              events: deps.debugEvents.slice(-60),
            };
            if (String(req.url || '').includes('format=text')) {
              const lines = [];
              const age = rep ? Math.round((nowMs() - rep.at) / 1000) : -1;
              lines.push('== 服务端 ==');
              lines.push('  相位=' + view.server.phase + ' 心情=' + view.server.mood + ' 饱食=' + view.server.satiety + ' 水分=' + view.server.thirst);
              lines.push('  pendingFeed=' + view.server.pendingFeed + ' actionBusy=' + JSON.stringify(view.server.actionBusy));
              lines.push('  feedFx=' + JSON.stringify(view.server.feedFx));
              lines.push('  构建=' + JSON.stringify(view.server.build));
              lines.push('== 客户端 ==');
              if (!rep) {
                lines.push('  ✗ 没有心跳（客户端从未上报：旧 bundle / 从未加载 / 面板没挂上）');
              } else {
                lines.push((age <= 15 ? '  ✓ ' : '  ✗ ') + '最后心跳 ' + age + ' 秒前（运行 ' + rep.ageSec + ' 秒）');
                lines.push('  能力=' + rep.caps.join(','));
                lines.push('  轮询=' + JSON.stringify(rep.poll));
                lines.push('  href=' + rep.href);
              }
              lines.push('== 最近事件 ==');
              for (const e of view.events.slice(-25)) {
                lines.push('  ' + new Date(e.at).toLocaleTimeString() + '  ' + e.kind + '  ' + JSON.stringify(e.detail));
              }
              res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
              res.end(lines.join('\n') + '\n');
              return true;
            }
            return json(res, 200, view);
          }
          // 纯函数探针：传入数值 + 上一次状态 + now，只返回判定结果，不碰存档
          if (rest === '/mood/eval' && req.method === 'POST') {
            const body = await readJsonBody(req);
            if (!body) return json(res, 400, { ok: false, reason: 'bad-request' });
            const ts = Number.isFinite(Number(body.now)) ? Number(body.now) : nowMs();
            const mood = resolveMood(
              { satiety: body.satiety, thirst: body.thirst },
              body.prev && typeof body.prev === 'object' ? body.prev : null,
              ts,
            );
            return json(res, 200, { ok: true, mood });
          }
          // 纯函数探针：碎碎念门禁（测试与手工排查用，不读写节流状态）
          if (rest === '/mutter/eval' && req.method === 'POST') {
            const body = await readJsonBody(req);
            if (!body) return json(res, 400, { ok: false, reason: 'bad-request' });
            const hour = Number.isFinite(Number(body.hour)) ? Number(body.hour) : new Date(nowMs()).getHours();
            const gate = mutterGate({
              moodCode: String(body.mood ?? ''),
              phase: String(body.phase ?? 'idle'),
              dnd: !!body.dnd,
              panelOpen: !!body.panelOpen,
              quiet: body.quiet !== undefined ? !!body.quiet : quietHourValue(hour),
              recent: Math.max(0, Math.round(Number(body.recent) || 0)),
            });
            return json(res, 200, { ok: true, gate });
          }
          if (rest === '/start' && req.method === 'POST') {
            // 专注/暂停中不重开（避免重置倒计时）；休息只是建议，允许直接开下一轮
            if (P().phase === 'focus' || P().phase === 'paused') {
              return json(res, 200, { ...snapshot(), ok: false, reason: 'busy' });
            }
            const body = await readJsonBody(req);
            if (!body) return json(res, 400, { ok: false, reason: 'bad-request' });
            // 读 body 是异步的：这期间另一个请求可能已经开了新的一轮，必须复查
            if (P().phase === 'focus' || P().phase === 'paused') {
              return json(res, 200, { ...snapshot(), ok: false, reason: 'busy' });
            }
            if (P().phase === 'break') await enterIdle();
            const raw = Number(body.focusSec);
            // 60s ~ 24h；非法值走设置里的值（夹取规则在 core/pomodoro.js）
            const dur = Number.isFinite(raw) ? clampFocusSec(raw) : undefined;
            // 把用户选的时长记进设置，下次打开面板保持
            if (dur) {
              P().settings.focusSec = dur;
              persist();
            }
            await startFocus(dur);
            return json(res, 200, snapshot());
          }
          if (rest === '/pause' && req.method === 'POST') {
            const s = P();
            if (s.phase !== 'focus') return json(res, 200, { ...snapshot(), ok: false, reason: 'wrong-phase' });
            if (s.phase === 'focus') {
              const paused = pauseFocusState(s, { now: nowMs() });
              const { remainMs: pausedLeft, ...pausedPatch } = paused;   // remainMs 只是返回值，别写进存档
              Object.assign(s, pausedPatch);
              if (pausedLeft <= 0) {
                await finishFocus(true);
                return json(res, 200, snapshot());
              }
              // 状态已落定、下一行才是 await：事件写在这里不会丢（SPEC-A5 同一条精神）
              questEvent('focus.pause', { remainMs: pausedLeft });
              stopGuardLoop();
              persist();
              // 暂停就别继续占着宠物（否则它会僵在原地直到锁过期）
              if (port) await pet.unlock(port);
              await syncMenu(true);
              if (port) await pet.say(port, '暂停了？那我等你', 3000);
            }
            return json(res, 200, snapshot());
          }
          if (rest === '/resume' && req.method === 'POST') {
            const s = P();
            if (s.phase !== 'paused') return json(res, 200, { ...snapshot(), ok: false, reason: 'wrong-phase' });
            if (s.phase === 'paused') {
              // A-1：暂停超过 2 小时不再允许继续（否则暂停几天再点继续也算完成一轮、照样发奖）
              if (pausedTooLong(s, { now: nowMs() })) {
                s.phase = 'idle';
                s.endsAt = 0;
                s.pausedAt = 0;
                s.pausedRemainMs = 0;
                s.pausedTotalMs = 0;
                s.lastExpired = { at: nowMs(), reason: 'paused-too-long' };
                persist();
                await syncMenu(true);
                if (port) await pet.say(port, '暂停太久了，这一轮算作废', 4000);
                return json(res, 200, { ...snapshot(), ok: false, reason: 'paused-too-long' });
              }
              Object.assign(s, resumeFocusState(s, { now: nowMs() }));
              questEvent('focus.resume', { remainMs: remainMs() });
              persist();
              await syncMenu(true);
              startGuardLoop();
              if (port) await pet.say(port, '继续吧', 3000);
            }
            return json(res, 200, snapshot());
          }
          if (rest === '/mood/stop' && req.method === 'POST') {
          await pose.stop();   // /mood/stop 走引擎自己的收尾（BUG-52）
          pose.moodAnim.enters = 0;
          pose.moodAnim.loops = 0;
return json(res, 200, { ok: true, phase: pose.moodAnim.phase, stopped: true });
        }
        if (rest === '/abandon' && req.method === 'POST') {
            const s = P();
            if (s.phase === 'focus' || s.phase === 'paused') await finishFocus(false);
            else await enterIdle();
            return json(res, 200, snapshot());
          }
          if (rest === '/feed' && req.method === 'POST') {
            // V5.2：它出门了（secondLife away 或旧旅行 away）→ 立即拒绝；不读 body、不扣库存、不改值、不播动画。
            if ((state.secondLife && state.secondLife.status === 'away') || (state.travel && state.travel.status === 'away')) return json(res, 200, { ...snapshot(), ok: false, reason: 'away' });
            if (pendingFeed) return json(res, 200, { ...snapshot(), ok: false, reason: 'busy-eating', retryInMs: 2200 });
            // 喂食永远演出：2026-11-28 用户决定删除「快速投喂」（只有数值、不播动画）。
            // 专注中也不例外——站岗只是动画，计时/锁/奖励都不受影响（站岗让路见 scheduler 的动作窗口闸）。
            pendingFeed = deps.pendingFeed = true;
            try {
            const body = await readJsonBody(req);
            if (!body) return json(res, 400, { ok: false, reason: 'bad-request' });
            const key = String(body.key ?? '');
            const item = CATALOG[key];
            if (!item) return json(res, 200, { ...snapshot(), ok: false, reason: 'unknown-item' });
            if ((state.inventory[key] ?? 0) <= 0) return json(res, 200, { ...snapshot(), ok: false, reason: 'out-of-stock' });
            if (body.dryRun) {
              // 自测专用：只算"能喂多少"，不扣库存、不改数值、不驱动宠物（浏览器侧自测会用到）
              const dryItem = CATALOG[key];
              return json(res, 200, {
                ...snapshot(),
                ok: true,
                dryRun: true,
                applied: {
                  food: dryItem.kind === 'snack' ? (dryItem.value ?? 30) : 3,
                  drink: dryItem.kind === 'drink' ? (dryItem.value ?? 30) : 2,
                },
              });
            }
            const c = state.canteen;
            // 好饱（full）状态允许喂食：用户已否决「好饱禁止喂食」，旧的 95 阈值不再拦零食
            const fullNow = reconcileMood(c, nowMs(), { userAction: true }).code === 'full';   // N27：喂到很饱时不能被 30s 保持期误判 too-full
            // 用户决定（2026-11-28）：取消「95 以上不许吃喝」的限制，吃到 100 也能继续点。

            // 先扣库存（避免连点重复投喂），数值等它真的开口吃再涨
            state.inventory[key] = (state.inventory[key] ?? 0) - 1;
            if (state.inventory[key] <= 0) delete state.inventory[key]; state.travel = markActivity(state.travel, { now: nowMs(), kind: 'feed' });

            const val = FEED_VALUE[item.rarity] ?? 18;
            const gainFood = item.kind === 'snack' ? val : 3;
            const gainDrink = item.kind === 'drink' ? val : 2;

            const placeMode = PLACE_MODE_ENABLED && body.mode === 'place' && Number.isFinite(Number(body.x)) && Number.isFinite(Number(body.y));
            // 直接喂有自己的片段（正面、猪自己张吃豆人的嘴）；「放桌上」继续用背身猛吃那段
            const eatClip = placeMode ? GOBBLE_ANIM : DIRECT_EAT_ANIM;
            const runtimeOn = !!(deps.runtime && deps.runtime.enabled);

            if (port) {
              // ① 只在小猪空闲时允许（站岗中不差遣它）
              let walkDur = 0;
              let tx = 0;
              let ty = 0;
              let sx = 0.5;
              let sy = 0.5;
              if (placeMode) {
                if (P().phase !== 'idle') {
                  state.inventory[key] = (state.inventory[key] ?? 0) + 1;
                  persist(); // 退回库存
                  return json(res, 200, { ...snapshot(), ok: false, reason: 'pet-busy' });
                }
                tx = Math.max(0, Math.min(1, Number(body.x)));
                // 中心对准食物：食物画在宠物图层下面，猪一站过去就把它挡住（符合"背身偷吃"的镜头）
                ty = Math.max(0.04, Math.min(0.96, Number(body.y)));
                const hint = (body.from && Number.isFinite(Number(body.from.x)) && Number.isFinite(Number(body.from.y)))
                  ? body.from
                  : (lastPos && nowMs() - lastPos.at < 5000 ? lastPos : null);
                if (hint) {
                  sx = Math.max(0, Math.min(1, Number(hint.x)));
                  sy = Math.max(0, Math.min(1, Number(hint.y)));
                }
                const dist = Math.hypot(tx - sx, ty - sy);
                walkDur = Math.round(Math.max(1500, Math.min(3600, 1100 + dist * 2200)));
              }

              // ② 整段演出交给编排器：走路（可选）→ 进食 → 回味。
              //    片尾前 300ms 自动换段（不用手写 8300/11800 的 setTimeout）；演完释放锁；
              //    强制状态由 mood-show 在下一拍接手（≤1s），不会再"吃完投待机把姿态盖掉"。
              const clips = placeMode
                ? [{ name: character().clips.walk, ms: walkDur }, { name: eatClip }, { name: character().clips.aftertaste }]
                : [{ name: eatClip }];
              const started = director.request({ kind: 'feed', token: 'feed:' + (++feedShowSeq), clips, endWith: 'idle' });
              if (!started.accepted) {
                // 演出没起来：把库存还回去，别让玩家白丢一份（白盒 BUG-27）
                state.inventory[key] = (state.inventory[key] ?? 0) + 1;
                persist();
                return json(res, 200, { ...snapshot(), ok: false, reason: started.reason || 'anim-failed' });
              }
              // R6-B/R67：运行时接管时，place 先走「walk/to」再吃；direct 立刻吃。
              // direct 走正面张嘴接食（directMeal）；place 仍走背身 eat（meal）。
              // 旧回退（runtime 关）仍用 dsh-pet 的 /position 采样 + 旧导演片段。
              if (runtimeOn) {
                if (placeMode) {
                  deps.runtime.walkTo({ x: tx, y: ty, ms: walkDur });
                  await new Promise((r) => setTimeout(r, walkDur));
                  // 最后一拍可能还没被 tick 收尾：把终点写实，保证「到食物处再吃」不是差一点停下。
                  deps.runtime.input({ type: 'pose', x: tx, y: ty, flip: tx < sx });
                }
                deps.runtime.input({ type: 'feed', key, mode: placeMode ? 'place' : 'direct' });
                deps.runtime.feature(placeMode ? 'meal' : 'directMeal');
              } else if (placeMode) {
                const aborted = await walkPetAlong(pet, port, { sx, sy, tx, ty, walkDur });
                if (aborted) {
                  // 锁被用户交互抢走：中止这次差遣，不硬拉
                  director.stop({ kind: 'feed' });
                  state.inventory[key] = (state.inventory[key] ?? 0) + 1;
                  return json(res, 200, { ...snapshot(), ok: false, reason: 'preempted' });
                }
              }
              // 等它真的咬下去再让数值上涨：新片段 3.5s 才合嘴（旧片段 2.2s）
              await new Promise((r) => setTimeout(r, runtimeOn ? 3600 : placeMode ? 2200 : 3600));
            }
            state.feedCounts = state.feedCounts || {};
            state.feedCounts[key] = (state.feedCounts[key] || 0) + 1;
            const beforeSat = c.satiety;
            const beforeThi = c.thirst;
            c.satiety = Math.min(100, c.satiety + gainFood);
            c.thirst = Math.min(100, c.thirst + gainDrink);
            const applied = {
              food: Math.round((c.satiety - beforeSat) * 10) / 10,
              drink: Math.round((c.thirst - beforeThi) * 10) / 10,
              overflow: Math.round(Math.max(0, beforeSat + gainFood - 100) * 10) / 10,
            };
            reconcileMood(c, nowMs(), { userAction: true });   // N27：喂食是用户动作，跳过保持期立即生效
            questEvent('feed', { key, mode: placeMode ? 'place' : 'direct' });
            persist();
            void syncMenu(true);
            // 等它真的开始咀嚼再说话（点击后约 3.2 秒）
            if (port) setTimeout(() => void pet.say(port, pick(item.kind === 'snack' ? FEED_LINES_EAT : FEED_LINES_DRINK), 3000), 1000);
            // 专注中：把站岗重播的计时清零，让下一拍 tick 立刻把站岗接回来（不用最多等 9.8 秒）
            if (P().phase === 'focus') deps.lastGuardPost = 0;
            return json(res, 200, { ...snapshot(), ok: true, fed: item.key ?? key, applied });
            } finally {
              pendingFeed = deps.pendingFeed = false;
            }
          }
          // Travel V5.2 寄便当（出门时）：一趟一份、1..3 件、按库存计数；只扣食材、写 canteen.bento。
          // 不发邮票/饭票、不触发 questEvent('feed')、不写 feedCounts、不驱动宠物动画；归来才结算（host）。
          if (rest === '/bento' && req.method === 'POST') {
            const body = await readJsonBody(req);
            if (!body) return json(res, 400, { ok: false, reason: 'bad-request' });
            const sl = state.secondLife && typeof state.secondLife === 'object' ? state.secondLife : null;
            const trip = sl && sl.status === 'away' && sl.trip && typeof sl.trip === 'object' ? sl.trip : null;
            if (!trip) return json(res, 200, { ...snapshot(), ok: false, reason: 'not-away' });
            const c = state.canteen && typeof state.canteen === 'object' ? state.canteen : (state.canteen = {});
            const tripId = String(trip.startedAt || sl.awaySince || '');
            if (c.bento && typeof c.bento === 'object' && String(c.bento.tripId) === tripId) return json(res, 200, { ...snapshot(), ok: false, reason: 'already-sent' });
            const made = makeBento({ keys: body.keys, inventory: state.inventory, tripId, sentAt: nowMs() });
            if (!made.ok) return json(res, 200, { ...snapshot(), ok: false, reason: made.reason });
            state.inventory = made.inventory;
            c.bento = made.bento;
            persist();
            return json(res, 200, { ...snapshot(), ok: true, bento: made.bento });
          }
          // 合成：3 份同种食材 → 1 份同类的更高稀有度
          if (rest === '/exchange' && req.method === 'POST') {
            const body = await readJsonBody(req);
            if (!body) return json(res, 400, { ok: false, reason: 'bad-request' });
            const key = String(body.key ?? '');
            const plan = exchangePlan(state, key, { now: Date.now() });   // 规则在 core/wheel.js
            if (!plan.ok) return json(res, 200, { ...snapshot(), ok: false, reason: plan.reason });
            Object.assign(state, plan.patch);
            questEvent('exchange', { key, to: plan.toKey });
            persist();
            await syncMenu(true);
            if (port) await pet.say(port, '我把 ' + CATALOG[plan.toKey].emoji + ' ' + CATALOG[plan.toKey].name, 4000);
            return json(res, 200, { ...snapshot(), ok: true, got: { key: plan.toKey, item: CATALOG[plan.toKey] } });
          }
          // 撤销放弃：恢复剩余时间，不改默认时长
          if (rest === '/undo' && req.method === 'POST') {
            const body = await readJsonBody(req);
            if (!body) return json(res, 400, { ok: false, reason: 'bad-request' });
            const s = P();
            const plan = undoAbandonState(s, { now: nowMs() });   // 只认服务端记的剩余，死活开不出 24h
            if (!plan.ok) return json(res, 200, { ...snapshot(), ok: false, reason: plan.reason });
            Object.assign(s, plan.patch);
            persist();
            await syncMenu(true);
            if (port) startGuardLoop();
            return json(res, 200, { ...snapshot(), ok: true, undone: true });
          }
          if (rest === '/skip' && req.method === 'POST') {
            if (P().phase !== 'break') return json(res, 200, { ...snapshot(), ok: false, reason: 'wrong-phase' });
            if (P().phase === 'break') await enterIdle();
            return json(res, 200, snapshot());
          }
          // 修改设置：新字段（clickSound/chat/whisper/physics/desktop）由 core/settings.js 白名单校验
          if (rest === '/settings' && req.method === 'POST') {
            const body = await readJsonBody(req);
            if (!body) return json(res, 400, { ok: false, reason: 'bad-request' });
            const s = P();
            const { patch, bad } = settingsPatch(body);
            if (bad.length) return json(res, 200, { ...snapshot(), ok: false, reason: 'bad-settings', fields: bad });
            Object.assign(s.settings, patch);
            persist();
            await syncMealTokens();
            await syncMenu(true);
            return json(res, 200, snapshot());
          }

          // R71 自由对话：用户消息/表情 → 模型 → 回复；落盘末尾 40 条。
          if (rest === '/chat' && req.method === 'POST') {
            const s = P();
            if (!s.settings.chatEnabled) return json(res, 200, { ...snapshot(), ok: false, reason: 'chat-disabled' });
            const body = await readJsonBody(req);
            if (!body) return json(res, 400, { ok: false, reason: 'bad-request' });
            const text = typeof body.text === 'string' ? body.text.trim() : '';
            const meme = typeof body.meme === 'string' ? body.meme.trim() : '';
            if (!text && !meme) return json(res, 200, { ...snapshot(), ok: false, reason: 'empty' });
            if (text && Array.from(text).length > CHAT_TEXT_MAX) {
              return json(res, 200, { ...snapshot(), ok: false, reason: 'too-long' });
            }
            if (meme && !MEME_SET.has(meme)) return json(res, 200, { ...snapshot(), ok: false, reason: 'bad-meme' });
            const st = stateNow();
            if (!st.chat || !Array.isArray(st.chat.messages)) st.chat = { messages: [] };
            const at = nowMs();
            st.chat.messages.push({ who: 'user', text: Array.from(text).slice(0, CHAT_TEXT_MAX).join(''), meme, at });
            st.chat.messages = st.chat.messages.slice(-CHAT_KEEP);
            persist();

            const facts = {
              clock: new Date(at).toTimeString().slice(0, 5),
              phase: s.phase,
              dnd: !!(s.settings && s.settings.dnd),
              satiety: st.canteen && st.canteen.satiety,
              thirst: st.canteen && st.canteen.thirst,
            };
            const history = st.chat.messages.slice(0, -1);
            const reply = await askChat(llmCtx, { settings: s.settings, facts, history, text, meme });
            let line = '';
            if (reply.ok) line = reply.text;
            else {
              const pool = [
                '嗯…我刚刚走神了，你再说一遍？',
                '（歪头）我没太听懂，但我在听。',
                '先别急，我啃两口再说。',
                '你这话有点难，我装没听见。',
              ];
              line = pool[Math.floor(Math.random() * pool.length)];
            }
            st.chat.messages.push({ who: 'pet', text: line, meme: '', at: nowMs() });
            st.chat.messages = st.chat.messages.slice(-CHAT_KEEP);
            persist();
            return json(res, 200, { ...snapshot(), ok: true, reply: line, reason: reply.ok ? '' : reply.reason });
          }
          if (rest === '/chat/reset' && req.method === 'POST') {
            const st = stateNow();
            st.chat = { messages: [] };
            persist();
            return json(res, 200, { ...snapshot(), ok: true });
          }
          // R71 碎碎念：手动触发一句；可选配图（settings.whisperImage）。
          if (rest === '/whisper' && req.method === 'POST') {
            const st = stateNow();
            const s = P();
            const facts = {
              clock: new Date(nowMs()).toTimeString().slice(0, 5),
              phase: s.phase,
              dnd: !!(s.settings && s.settings.dnd),
              satiety: st.canteen && st.canteen.satiety,
              thirst: st.canteen && st.canteen.thirst,
            };
            const reply = await askWhisper(llmCtx, { settings: s.settings, facts });
            const line = reply.ok ? reply.text : '（嘟囔）……今天也没什么大事。';
            const useImage = !!(s.settings && s.settings.whisperImage) && Math.random() < 0.5;
            const image = useImage ? '/sharkpig-games/meme/' + encodeURIComponent(MEME_NAMES[Math.floor(Math.random() * MEME_NAMES.length)]) + '.png' : '';
            if (deps.runtime && deps.runtime.enabled) deps.runtime.say(line, 6000, image);
            else if (typeof deps.pet === 'object' && deps.pet && typeof deps.pet.say === 'function' && deps.port) {
              void deps.pet.say(deps.port, line, 6000);
            }
            return json(res, 200, { ok: true, text: line, image, reason: reply.ok ? '' : reply.reason });
          }
          // 开发用：直接给 n 张饭票（上限 2）。同时把今天已过的发放点记为已处理，避免 tick 又补
          if (rest === '/meal/token' && req.method === 'POST') {
            const body = await readJsonBody(req);
            if (!body) return json(res, 400, { ok: false, reason: 'bad-request' });
            const n = Math.round(Number(body.n));
            if (!Number.isFinite(n) || n < 0) return json(res, 200, { ...snapshot(), ok: false, reason: 'bad-n' });
            const c = state.canteen;
            const now = new Date();
            const nowMin = now.getHours() * 60 + now.getMinutes();
            c.tokens = Math.min(MEAL_TOKEN_MAX, n);
            c.issued = {
              day: dayKey(now),
              slots: normalizeIssueAt(P().settings.mealIssueAt).filter((p) => minutesOf(p) <= nowMin),
            };
            persist();
            await syncMenu(true);
            return json(res, 200, { ...snapshot(), ok: true, tokens: c.tokens });
          }
          // 纯函数探针：饭票发放计划（时间相关逻辑不依赖真实时钟）
          if (rest === '/meal/eval' && req.method === 'POST') {
            const body = await readJsonBody(req);
            if (!body) return json(res, 400, { ok: false, reason: 'bad-request' });
            const now = new Date();
            const at = hhmmOf(body.at);
            if (at) now.setHours(Number(at.slice(0, 2)), Number(at.slice(3)), 0, 0);
            const plan = planMealIssue({
              now,
              settings: { mealIssueAt: body.issueAt },
              tokens: body.tokens,
              issued: body.issued,
            });
            return json(res, 200, { ok: true, plan });
          }
          if (rest === '/pos' && req.method === 'POST') {
            try {
              const b = JSON.parse((await readBody(req)) || '{}');
              if (Number.isFinite(Number(b.x)) && Number.isFinite(Number(b.y))) {
                lastPos = deps.lastPos = { x: Math.max(0, Math.min(1, Number(b.x))), y: Math.max(0, Math.min(1, Number(b.y))), at: nowMs() };
              }
            } catch {
              /* ignore */
            }
            return json(res, 200, { ok: true });
          }
          if (rest === '/selftest/run' && req.method === 'POST') {
            selftestAt = deps.selftestAt = nowMs();
            selftest = deps.selftest = null;
            return json(res, 200, { ok: true, selftestAt });
          }
          if (rest === '/selftest' && req.method === 'POST') {
            try {
              selftest = deps.selftest = JSON.parse((await readBody(req)) || 'null');
            } catch {
              selftest = deps.selftest = { error: 'bad-json' };
            }
            return json(res, 200, { ok: true });
          }
          // 开发用：直接发库存（生产可删）
          // 饭点转盘：每转一次消耗 1 张饭票（devUnlimitedWheel 时不限次数、不扣票）
          if (rest === '/meal' && req.method === 'POST') {
            const c = state.canteen;
            const plan = wheelPlan(state, { now: Date.now(), unlimited: !!P().settings.devUnlimitedWheel });
            if (!plan.ok) return json(res, 200, { ...snapshot(), ok: false, reason: plan.reason });
            const { tokens: nextTokens, ...wheelPatch } = plan.patch;   // 票记在 canteen 上，不在 state 顶层
            Object.assign(state, wheelPatch);
            c.tokens = nextTokens;
            // 领到就是领到：不"饿了就当场吃掉"（用户反馈抽到却被自动吃掉，容易误以为丢东西）
            const { index, key, item, ate, applied } = plan;
            questEvent('wheel', { key, index });
            reconcileMood(c, nowMs());
            persist();
            await syncMenu(true);
            if (port) await pet.say(port, '领到 ' + item.emoji + ' ' + item.name + '，收进仓库啦', 4000);
            return json(res, 200, { ...snapshot(), ok: true, index, got: { key, item }, ate, applied });
          }

          // 开发用：清空库存
          if (rest === '/clear' && req.method === 'POST') {
            backupNow('before-clear', true);   // 清空/重置前强制留一份
            state.inventory = {};
            persist();
            await syncMenu(true);
            return json(res, 200, snapshot());
          }          if (rest === '/grant' && req.method === 'POST') {
            const body = await readJsonBody(req);
            if (!body) return json(res, 400, { ok: false, reason: 'bad-request' });
            const key = String(body.key ?? '');
            const n = Math.max(1, Math.min(20, Math.round(Number(body.n) || 1)));
            if (!CATALOG[key]) return json(res, 200, { ok: false, reason: 'unknown-item' });
            state.inventory[key] = Math.min(99, (state.inventory[key] ?? 0) + n);
            markUnlocked(state, key);
            if (Number.isFinite(Number(body.satiety))) state.canteen.satiety = Math.max(0, Math.min(100, Number(body.satiety)));
            if (Number.isFinite(Number(body.thirst))) state.canteen.thirst = Math.max(0, Math.min(100, Number(body.thirst)));
            // 显式设数值 = 用户级动作：跳过「最短保持」（否则设完还要干等最多 30s 才换姿态，
            // 测试里表现为「设了 96 却没进好饱」，很容易误判成姿态引擎坏了）
            reconcileMood(state.canteen, nowMs(), { userAction: true });
            persist();
            await syncMenu(true);
            return json(res, 200, snapshot());
          }          if (rest === '/reset' && req.method === 'POST') {
            backupNow('before-reset', true);   // 清空/重置前强制留一份
            state = deps.state = defaultState();
            // 开发重置给干净状态：今天已过的发放点先记为已处理，避免 tick 立刻补票（测试才可复现）
            {
              const now = new Date();
              const nowMin = now.getHours() * 60 + now.getMinutes();
              state.canteen.issued = {
                day: dayKey(now),
                slots: normalizeIssueAt(state.pomodoro.settings.mealIssueAt).filter((p) => minutesOf(p) <= nowMin),
              };
            }
            reconcileMood(state.canteen, nowMs());
            persist();
            await syncMenu(true);
            return json(res, 200, snapshot());
          }
          // ---------------------------------------------------------------- 委托（WP4）
          // 领奖：判定 done && !claimed → 先写 claimedAt + 发奖 + persist，再返回快照（SPEC-A5）。
          // 错误码沿用 docs/QUEST-DESIGN.md §8：unknown / claimed / not-done。
          if (rest === '/quests/claim' && req.method === 'POST') {
            // 读档降级（SPEC-B3）：这一进程写不了盘，不能假装领到了（docs/QUEST-DESIGN.md §10 #8）
            if (isDegraded()) return json(res, 200, { ...snapshot(), ok: false, reason: 'readonly' });
            const body = await readJsonBody(req);
            if (!body) return json(res, 400, { ok: false, reason: 'bad-request' });
            const id = String(body.id ?? '');
            if (!id) return json(res, 200, { ...snapshot(), ok: false, reason: 'quest-unknown' });
            const now = nowMs();
            // 派生/窗口型不落 prog：领取前按当前时钟与事件重算一次，
            // 否则「面板显示达成、点领取却说没完成」会差一个事件。
            refreshQuestProgress(now);
            const result = claimQuest(state.quests.list, id, { now });
            if (!result.ok) {
              const reason = result.reason === 'unknown' ? 'quest-unknown'
                : result.reason === 'claimed' ? 'quest-claimed' : 'quest-not-done';
              return json(res, 200, { ...snapshot(), ok: false, reason });
            }
            state.quests.list = result.list;
            const got = questGrant(result.quest, now);
            // 领取本身也是一个事件；写在任何 await 之前
            questEvent('quest.claim', { id, reward: result.quest && result.quest.reward });
            const bonus = questAllDone(now);
            persist();
            // R6-B：领到奖要看得见——复用 celebrate（3s），运行时开启时才发，回退模式仍走旧导演。
            if (deps.runtime && deps.runtime.enabled) deps.runtime.feature('finish', { restart: true });
            return json(res, 200, { ...snapshot(), ok: true, got, ...(bonus ? { bonus } : {}) });
          }

          // 浏览器在线状态（唯一来源是客户端 visibilitychange）：hidden 记 app.hide，
          // 回到前台记 app.open；离席 ≥10 分钟由宿主写进当日 days.awayGaps。
          // 必须收得下 navigator.sendBeacon 的 text/plain body，所以不用 readJsonBody。
          if (rest === '/presence' && req.method === 'POST') {
            const raw = String((await readBody(req)) || '');
            const body = parsePresenceBody(raw);
            const awayMs = Number(body.awayMs);
            const result = questPresence(truthyFlag(body.hidden), Number.isFinite(awayMs) ? awayMs : 0);
            return json(res, 200, result);
          }

          // 长本事：收下讲解 → 问模型第一句（v2 不再念中间预置句，收场句除外）。
          // 先落 convo 与用户轮再 await 模型；模型返回后状态一次定稿（SPEC-A5）。
          // 拿不到合格句子 → closeReason='failed' 收场（AI-CHAT.md §6），任务照样算完成。
          if (rest === '/quests/teach' && req.method === 'POST') {
            if (isDegraded()) return json(res, 200, { ...snapshot(), ok: false, reason: 'readonly' });
            if (convoInflight) return json(res, 200, { ...snapshot(), ok: false, reason: 'chat-busy' });
            convoInflight = true;
            try {
              const body = await readJsonBody(req);
              if (!body) return json(res, 400, { ok: false, reason: 'bad-request' });
              const text = typeof body.text === 'string' ? body.text.trim() : '';
              if (!text) return json(res, 200, { ...snapshot(), ok: false, reason: 'text-empty' });
              if (text.length > 200) return json(res, 200, { ...snapshot(), ok: false, reason: 'text-too-long' });
              const now = nowMs();
              if (Number(state.grow.pausedUntil) > now) {
                return json(res, 200, { ...snapshot(), ok: false, reason: 'paused' });
              }
              const id = typeof body.id === 'string' ? body.id : '';
              let quest = null;
              if (id) {
                quest = findQuest(id);
                if (!quest) return json(res, 200, { ...snapshot(), ok: false, reason: 'quest-unknown' });
                if (!quest.goal || quest.goal.kind !== 'teach') {
                  return json(res, 200, { ...snapshot(), ok: false, reason: 'quest-wrong-kind' });
                }
                if (Number(quest.claimedAt) > 0 || Number(quest.doneAt) > 0) {
                  return json(res, 200, { ...snapshot(), ok: false, reason: 'quest-claimed' });
                }
              }
              // 上一场没聊完就被新讲解顶掉：按"你喊停"收场，保住它的 talk 与完成判定
              if (state.grow.convo && !state.grow.convo.closeReason) closeConvo(state.grow.convo, 'user-stop', now);
              // 收掉的可能正是同一张 teach 纸条：它现在已 done，不能再开第二场
              if (id) {
                const afterClose = findQuest(id);
                if (afterClose && (Number(afterClose.doneAt) > 0 || Number(afterClose.claimedAt) > 0)) {
                  return json(res, 200, { ...snapshot(), ok: false, reason: 'quest-claimed' });
                }
              }
              const convo = {
                questId: id,
                topic: quest ? String(quest.text || '') : String(body.topic || '').slice(0, 200),
                turns: [],
                moveCounts: {},
                closeReason: '',
                startedAt: now,
              };
              state.grow.convo = convo;
              if (id) state.grow.pendingId = id;
              state.grow.skipCount = 0;
              // ctx 要在追加用户轮之前算：turn = 已完成的它说过的话
              const ctx = buildChatCtx(convo, text, now);
              appendTurn(convo, 'user', null, text, now);
              // 新建一场：把最近 3 场的开场交给模型，明确要求换个说法（别复用同一个模子）
              const pig = await pickPigTurn(convo, ctx, now, { avoidOpeners: state.grow.recentOpeners });
              // 等模型期间被 teach/retry 顶掉：这句属于旧的那场，丢弃且不落盘
              if (state.grow.convo !== convo) {
                return json(res, 200, { ...snapshot(), ok: false, reason: 'convo-closed' });
              }
              // 开场说完才记账：只记模型写的、不是直接收场的第一句
              if (!pig.closeReason && pig.debug && pig.debug.source === 'model') {
                rememberOpener(state.grow, pig.line);
              }
              if (pig.closeReason) closeConvo(convo, pig.closeReason, now);
              persist();
              return json(res, 200, chatPayload(convo, pig));
            } finally {
              convoInflight = false;
            }
          }

          // 聊天：回一句。close:true = 用户喊「不聊了」→ 它 wrap 一句再说晚安（user-stop）。
          if (rest === '/quests/chat' && req.method === 'POST') {
            if (isDegraded()) return json(res, 200, { ...snapshot(), ok: false, reason: 'readonly' });
            if (convoInflight) return json(res, 200, { ...snapshot(), ok: false, reason: 'chat-busy' });
            convoInflight = true;
            try {
              const body = await readJsonBody(req);
              if (!body) return json(res, 400, { ok: false, reason: 'bad-request' });
              const convo = state.grow.convo;
              if (!convo || typeof convo !== 'object') {
                return json(res, 200, { ...snapshot(), ok: false, reason: 'no-convo' });
              }
              if (convo.closeReason) {
                return json(res, 200, { ...snapshot(), ok: false, reason: 'convo-closed' });
              }
              const now = nowMs();
              const text = typeof body.text === 'string' ? body.text.trim() : '';
              if (text.length > 200) return json(res, 200, { ...snapshot(), ok: false, reason: 'text-too-long' });
              const closeRequested = truthyFlag(body.close);
              if (closeRequested) {
                const ctx = buildChatCtx(convo, text, now);
                if (text) appendTurn(convo, 'user', null, text, now);
                // 用户主动喊停：它只回一句 wrap，不追问（AI-CHAT §5）
                const line = lineFor('wrap', now);
                appendTurn(convo, 'pig', 'wrap', line, now);
                closeConvo(convo, 'user-stop', now);
                persist();
                return json(res, 200, chatPayload(convo, {
                  move: 'wrap', line, closeReason: 'user-stop', debug: { source: 'preset', reason: 'user-stop' },
                }, { ctxTurn: ctx.turn }));
              }
              if (!text) return json(res, 200, { ...snapshot(), ok: false, reason: 'text-empty' });
              const ctx = buildChatCtx(convo, text, now);
              appendTurn(convo, 'user', null, text, now);
              const pig = await pickPigTurn(convo, ctx, now);
              // 等模型期间对话被换掉/收掉：这句属于旧的那场，丢弃且不落盘
              if (state.grow.convo !== convo || convo.closeReason) {
                return json(res, 200, { ...snapshot(), ok: false, reason: 'convo-closed' });
              }
              if (pig.closeReason) closeConvo(convo, pig.closeReason, now);
              persist();
              return json(res, 200, chatPayload(convo, pig));
            } finally {
              convoInflight = false;
            }
          }

          // 换一题 / 跳过：连跳 3 次停一周（docs/QUEST-GROWTH.md §5）；这版没有题库调度，
          // 只清掉当前挂起与对话，等下一次 teach 重新开始。
          if (rest === '/quests/teach/retry' && req.method === 'POST') {
            if (isDegraded()) return json(res, 200, { ...snapshot(), ok: false, reason: 'readonly' });
            const body = await readJsonBody(req);
            if (!body) return json(res, 400, { ok: false, reason: 'bad-request' });
            const now = nowMs();
            const g = state.grow;
            g.convo = null;
            g.pendingId = '';
            g.skipCount = Math.max(0, Math.floor(Number(g.skipCount) || 0)) + 1;
            let paused = false;
            if (g.skipCount >= 3) {
              g.pausedUntil = now + 7 * 86400000;
              g.skipCount = 0;
              paused = true;
            }
            persist();
            return json(res, 200, {
              ...snapshot(), ok: true, skipped: true,
              skipCount: g.skipCount, paused, pausedUntil: Number(g.pausedUntil) || 0,
            });
          }

          // 复习题回答「对 / 不对」：只改最近一条 talk 的 reviewed 标记，不新增判定框架。
          if (rest === '/quests/teach/review' && req.method === 'POST') {
            if (isDegraded()) return json(res, 200, { ...snapshot(), ok: false, reason: 'readonly' });
            const body = await readJsonBody(req);
            if (!body) return json(res, 400, { ok: false, reason: 'bad-request' });
            const talks = Array.isArray(state.talks) ? state.talks : [];
            if (!talks.length) return json(res, 200, { ...snapshot(), ok: false, reason: 'quest-unknown' });
            let correct = truthyFlag(body.correct) || truthyFlag(body.right) || truthyFlag(body.ok);
            if (typeof body.answer === 'string' && body.answer) {
              // 「不对」里含「对」，必须先判否定
              correct = body.answer.includes('不对')
                ? false
                : /对|是|yes|true/i.test(body.answer);
            }
            const idx = talks.length - 1;
            const talk = { ...talks[idx], reviewed: !!correct };
            state.talks = talks.slice(0, -1).concat(talk);
            persist();
            return json(res, 200, {
              ...snapshot(), ok: true, reviewed: !!correct, talk,
              line: correct ? '那我记对了' : '那我再听一遍，你再讲讲',
            });
          }

          // ---------------------------------------------------------------- 日记（WP11）
          // 日记写的是「已经过完的日子」：今天不写、未来不写（DIARY-DESIGN §0 / §6）。
          // 幂等：这一天已有条目就直接返回原条目，**不重新生成**（重掷骰子 = 假日记）。
          // 业务拒绝只有三种，契约冻结：bad-day / future-day / no-facts；
          // readonly（读档降级，SPEC-B3）与 bad-request 是宿主级错误，不是"这一天不能写"。
          if (rest === '/diary/compose' && req.method === 'POST') {
            // 读档降级（SPEC-B3）：写不了盘就不能假装写好了（否则下次打开又是新的一条）。
            if (isDegraded()) return json(res, 200, { ok: false, reason: 'readonly' });
            const body = await readJsonBody(req);
            if (!body) return json(res, 400, { ok: false, reason: 'bad-request' });
            const day = typeof body.day === 'string' ? body.day.trim() : '';
            if (!isDiaryDay(day)) return json(res, 200, { ok: false, reason: 'bad-day' });
            // 「今天」还没过完：今天写出来只能是假的。今天及以后一律按 future-day 拒。
            if (day >= dayKey(new Date(nowMs()))) return json(res, 200, { ok: false, reason: 'future-day' });

            const st = stateNow();
            const existing = diaryEntryOf(st, day);
            if (existing) return json(res, 200, { ok: true, entry: diaryEntryView(existing) });

            // 同一天已经有人在写：等它的结果（同一个 Promise），不再调一次模型。
            const prior = diaryInflight.get(day);
            if (prior) {
              const r = await prior;
              return json(res, 200, r.ok ? { ok: true, entry: r.entry } : { ok: false, reason: r.reason });
            }
            // 同步占位 → 然后才 await 模型（SPEC-A5：先落定，再等）。
            const job = composeDiary(st, day, nowMs());
            diaryInflight.set(day, job);
            try {
              const r = await job;
              return json(res, 200, r.ok ? { ok: true, entry: r.entry } : { ok: false, reason: r.reason });
            } finally {
              if (diaryInflight.get(day) === job) diaryInflight.delete(day);
            }
          }

          return json(res, 404, { ok: false, error: 'not found' });
        } catch (err) {
          // 请求体坏了属于客户端错误：返回 400，且不回显堆栈
          const msg = String((err && err.message) || err);
          const bad = /JSON|Unexpected|Unexpected end/i.test(msg);
          return json(res, bad ? 400 : 500, { ok: false, reason: bad ? 'bad-request' : 'server-error' });
        }
      
  };
}
