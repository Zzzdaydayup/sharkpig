/**
 * 游乐园 · 猜词模型通道（docs/ARCADE-WORD-DESIGN.md §5）
 *
 * 职责只有三件：**调、收字、判失败**（和 adapters/dsh/diary-llm.js 同一套写法）。
 *   · 调：ctx.llm.stream(...)（DSH 只有流式入口，见 docs/AI-SADDLE.md §7.1）；
 *   · 收字：把 text-delta 拼成一段正文，原样交回；
 *   · 判失败：一律返回 { ok:false, reason }，**不抛异常** —— 宿主拿 reason 回答「不好说」。
 *
 * 这里**不判回答合不合格**：归一化与三词闸门在 core/arcade-word.js 的 validateAnswer；
 * 这里只负责"让模型答一个字 + 把字拿回来"。提示词的组装也在这里。
 *
 * 三个不要改的约定（同 diary-llm.js）：
 *   1. 属性访问 ctx.llm，**不要**写 inject: ['llm'] —— standalone 没有 dsh-base，
 *      inject 会让插件整个加载不起来；读不到时退到 ctx.root；
 *   2. ctx.llm / ctx.agentDefaultModel 必须**每次请求现读**：服务可能后挂，模型会被用户切；
 *   3. 超时就是**降级信号**：猜词页只等 1.5 秒，超时直接答「不好说」，不让用户干等。
 */
import { ARCADE_ANSWERS } from '../../core/arcade-word.js';

/** 一次回答的预算：和猜词页「它想了想…」的 1.5 秒上限对齐（超时 → 不好说）。 */
const TIMEOUT_MS = 1500;

/** 只要三个词：给 24 个 token 已经非常宽裕（防止模型先写解释再收口）。 */
const MAX_TOKENS = 24;

/**
 * 系统提示词（人设 + 三条硬规矩，设计 §5）。
 * 纯静态：三个回答词从 core 常量读，避免提示词和闸门各写一份词表。
 * @returns {string}
 */
export function buildWordSystemPrompt() {
  const words = ARCADE_ANSWERS.map((w) => '「' + w + '」').join(' / ');
  return [
    '你是一只叫鲨猪的桌宠猪，现在在玩猜词：你心里藏着一个词，主人来问，你只回答三个词之一。',
    '',
    '硬规矩（违反任何一条，这一轮会被打回重写）：',
    '1. 只输出 ' + words + ' 里的一个，不要标点、不要引号、不要解释、不要换行。',
    '2. 判断只能依据下面给出的「那个词」和「它的属性」，加上这个词本身的常识。',
    '   拿不准、问题太模糊、或者答案取决于怎么理解时，答「不好说」。',
    '3. 你已经回答过的问题，答案不许改。如果新问题和之前某个问题等价（只是换了说法），必须给同样的答案。',
    '4. 不许说出那个词，也不许说出它的别名；不许反问，不许复述主人的问题。',
    '',
    '只输出一个词：是 / 不是 / 不好说。',
  ].join('\n');
}

/** 历史问答的行格式（提示词与测试共用这一份，别在别处再拼一遍）。 */
const historyLine = (n, q, a) => String(n) + '. 问：' + String(q || '') + ' → 答：' + String(a || '');

/**
 * user 消息：那个词 + 属性 + **全部**历史问答 + 这一问；重写时带上被打回的原文。
 *
 * 历史必须全给：一致性不靠模型自觉，靠它每次都能看到自己答过什么（设计 §5）。
 *
 * @param {object} input
 * @param {string} input.word 明文词（只在服务端/模型之间流转，不进 /state）
 * @param {string[]} [input.traits]
 * @param {{q:string,a:string}[]} [input.history]
 * @param {string} input.question 主人这一问
 * @param {{answer?:string, reason?:string}|null} [input.retry] 上一答不合格的原因
 * @returns {string}
 */
export function buildWordUserPrompt(input = {}) {
  const word = String((input && input.word) || '');
  const traits = (Array.isArray(input && input.traits) ? input.traits : [])
    .map((x) => String(x || '').trim())
    .filter(Boolean);
  const history = (Array.isArray(input && input.history) ? input.history : [])
    .filter((h) => h && typeof h === 'object')
    .map((h) => ({ q: String(h.q || ''), a: String(h.a || '') }))
    .filter((h) => h.q);
  const question = String((input && input.question) || '');

  const lines = [];
  lines.push('那个词：' + word);
  lines.push('它的属性：' + (traits.length ? traits.join('、') : '（没有额外属性，只能按这个词的常识判断）'));
  lines.push('');
  if (history.length) {
    lines.push('已经回答过的问题（答案不许改；等价问题必须同答案）：');
    history.forEach((h, i) => lines.push(historyLine(i + 1, h.q, h.a)));
  } else {
    lines.push('已经回答过的问题：（还没有——这是第一问）');
  }
  lines.push('');
  lines.push('主人这次问：' + question);
  lines.push('只输出「是」「不是」「不好说」之一。');

  if (input && input.retry) {
    lines.push('');
    const bad = String(input.retry.answer ?? '').slice(0, 40);
    lines.push('你上一次输出「' + bad + '」不合格：只能输出「是」「不是」「不好说」这三个词之一，不要标点、不要解释。');
    lines.push('重新回答主人这次的问题。');
  }
  return lines.join('\n');
}

/**
 * 能读到模型的上下文：先是自己的 ctx，再退到 root ctx（原因同 pig-llm.js / diary-llm.js）。
 */
function ctxCandidates(ctx) {
  const list = [];
  if (ctx && typeof ctx === 'object') {
    list.push(ctx);
    try {
      const root = ctx.root;
      if (root && root !== ctx) list.push(root);
    } catch { /* 拿不到 root 就只用自己的 ctx */ }
  }
  return list;
}

/** 属性访问 ctx.llm；连读取本身都不许把宿主带崩（拿不到就是没模型） */
function readLlm(ctx) {
  for (const candidate of ctxCandidates(ctx)) {
    try {
      const llm = candidate.llm;
      if (llm && typeof llm.stream === 'function') return llm;
    } catch { /* 这个上下文看不到 llm，试下一个 */ }
  }
  return null;
}

/** 默认模型选择：读的是 profile 的当前值，不是本模块缓存 */
function readSelection(ctx) {
  for (const candidate of ctxCandidates(ctx)) {
    let api = null;
    try {
      api = candidate.agentDefaultModel;
    } catch {
      continue;
    }
    if (!api || typeof api.currentSelection !== 'function') continue;
    let selection = null;
    try {
      selection = api.currentSelection();
    } catch {
      continue;
    }
    const provider = selection && typeof selection.provider === 'string' ? selection.provider : '';
    const model = selection && typeof selection.model === 'string' ? selection.model : '';
    if (provider && model) return { provider, model };
  }
  return null;
}

/**
 * 有没有可用模型：ctx.llm 存在 **且** 有默认模型选择（与 pig-llm / diary-llm 同一判据）。
 * 路由用它决定"调模型"还是直接答「不好说」。
 * @param {object} [ctx] Cordis ctx
 * @returns {boolean}
 */
export function available(ctx) {
  return !!(readLlm(ctx) && readSelection(ctx));
}

/**
 * reasoningEffort：优先 off，不支持退 low，都不支持才省略（AI-SADDLE.md §7.2 坑 1）。
 * 猜词只要一个词，不需要任何推理预算。
 * @returns {Promise<{effort?: string}>}
 */
async function resolveEffort(llm, selection) {
  let info = null;
  if (llm && typeof llm.resolveModelInfo === 'function') {
    try {
      info = await llm.resolveModelInfo(selection.provider, selection.model);
    } catch {
      info = null;
    }
  }
  const efforts = info && info.reasoning && Array.isArray(info.reasoning.efforts)
    ? info.reasoning.efforts.map((e) => String((e && e.id) || '')).filter(Boolean)
    : [];
  if (efforts.includes('off')) return { effort: 'off' };
  if (efforts.includes('low')) return { effort: 'low' };
  return { effort: undefined };
}

const isAbortError = (error) => !!error && (error.name === 'TimeoutError' || error.name === 'AbortError');
const errorCode = (error) => String((error && (error.code || error.name)) || 'unknown');

/**
 * 让模型答一次「是 / 不是 / 不好说」。
 *
 * 只做"把字拿回来"：不合格由 core 的 validateAnswer 判，路由负责重写一次 / 兜底「不好说」。
 *
 * @param {object} ctx Cordis ctx（必须每次现传，不许缓存 ctx.llm）
 * @param {object} input 见 buildWordUserPrompt
 * @returns {Promise<{ok:true, text:string, debug:object} | {ok:false, reason:string}>}
 */
export async function askWord(ctx, input = {}) {
  const llm = readLlm(ctx);
  if (!llm) return { ok: false, reason: 'no-llm' };
  const selection = readSelection(ctx);
  if (!selection) return { ok: false, reason: 'no-model' };

  const { effort } = await resolveEffort(llm, selection);
  const options = {
    provider: selection.provider,
    model: selection.model,
    system: buildWordSystemPrompt(),
    messages: [{ role: 'user', content: [{ type: 'text', text: buildWordUserPrompt(input) }] }],
    maxTokens: MAX_TOKENS,
    // 只要一个词，温度压低压稳；重写一致性靠提示词，不靠采样。
    temperature: 0.2,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  };
  if (effort) options.reasoningEffort = effort;

  let text = '';
  let finish = null;
  try {
    const stream = llm.stream(options);
    for await (const chunk of stream) {
      if (!chunk || typeof chunk !== 'object') continue;
      if (chunk.type === 'text-delta') text += String(chunk.text || '');
      else if (chunk.type === 'finish') finish = chunk.reason || null;
    }
  } catch (error) {
    if (isAbortError(error)) return { ok: false, reason: 'timeout' };
    return { ok: false, reason: 'llm-error:' + errorCode(error) };
  }

  if (!finish) return { ok: false, reason: 'no-finish' };
  if (finish.kind !== 'stop') {
    // 我方唯一的 abort 来源是 1.5s 超时；其余按终止形态原样记，便于排障
    if (finish.kind === 'aborted') return { ok: false, reason: 'timeout' };
    const code = finish.failure && finish.failure.code ? ':' + String(finish.failure.code) : '';
    return { ok: false, reason: 'finish:' + String(finish.kind) + code };
  }

  return {
    ok: true,
    text: text.trim(),
    debug: {
      provider: selection.provider,
      model: selection.model,
      effort: effort || '(omitted)',
      maxTokens: MAX_TOKENS,
      finish: finish.kind,
      chars: text.length,
    },
  };
}
