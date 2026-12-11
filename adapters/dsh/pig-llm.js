/**
 * 长本事·模型通道（WP5）
 *
 * 职责只有三件：**调、解析、判失败**。
 *   · 调：ctx.llm.stream(...)（DSH 只有流式入口，见 docs/AI-SADDLE.md §7.1）；
 *   · 解析：先剥 ```json 围栏，再 JSON.parse；
 *   · 判失败：一律返回 { ok:false, reason }，**不抛异常**——宿主拿 reason 落 debug 并收场。
 *
 * 这里不判定"这句话合不合格"：四道闸门与规范化在 core/chat.js；
 * 这里只负责"让模型写一句 + 把话拿回来"。提示词也在这里组装（人设卡与硬规矩见 AI-SADDLE.md §1/§2）。
 *
 * 两个不要改的约定（踩过，见 AI-SADDLE.md §7）：
 *   1. 属性访问 ctx.llm，**不要**写 inject: ['llm'] —— standalone 没有 dsh-base，inject 会让插件整个加载不起来。
 *      本插件运行时看不到兄弟插件提供的服务，读不到时退到 ctx.root（原因见 ctxCandidates 的注释）；
 *   2. ctx.llm / ctx.agentDefaultModel 必须**每次请求现读**：服务可能后挂，默认模型也会被用户切换。
 */
import { domainOf, LINE_MAX, LINE_MAX_LATE, LINE_LATE_TURN } from '../../core/chat.js';

/** 一轮给模型的总预算（docs/AI-SADDLE.md §7.2：不能靠 adapter 的 300 秒空闲超时） */
const TIMEOUT_MS = 1200;

/** 每个动作给模型一句白话，避免它把 probe / dumb / drift 当成同义词 */
const MOVE_HINT = Object.freeze({
  probe: '想更清楚，追问一句',
  wonder: '惊讶',
  relate: '联系到自己',
  tease: '打趣',
  drift: '顺着他的话跑题（比如吃的）',
  dumb: '装不懂，请他再说',
  comfort: '接住情绪，不追问',
  sleepy: '犯困',
  hungry: '饿了',
  wrap: '收场，认下这句',
  refuse: '耍赖，不想听了',
});

/** 闸门失败原因 → 回灌给模型的"人话"（AI-SADDLE.md §1 的话术） */
const FAIL_HINT = Object.freeze({
  'no-quote': '你没引用他说过的词',
  'has-fact': '你提到了他没说过的数字或名字',
  advice: '你在给答案，不是提问',
  reasoning: '你在讲道理，不是提问',
  'too-long': '太长，或者不像一只猪说的话',
  stiff: '太长，或者不像一只猪说的话',
});

const toTurn = (value) => Math.max(0, Math.floor(Number(value) || 0));
const lineLimit = (turn) => (toTurn(turn) >= LINE_LATE_TURN ? LINE_MAX_LATE : LINE_MAX);

/**
 * 人设卡 + 硬规矩（AI-SADDLE.md §2）。system 是静态骨架 + 本轮字数上限。
 * @param {number} [turn] 已完成的轮数（0 = 它还没说过话）
 * @returns {string}
 */
export function buildSystemPrompt(turn = 0) {
  const limit = lineLimit(turn);
  return [
    '你是一只叫鲨猪的桌宠猪，趴在主人的桌上。你不是助手，不是老师，也不是客服。',
    '你只懂吃、睡、被摸。你笨，但坦白；不懂就说不懂，不装懂。句子短，不解释；比喻只能用吃的和睡。',
    '',
    '这一轮你只做一件事：从「允许的动作」里挑一个，说一句话。',
    '你只能提问，或者只说自己的反应。绝不给答案、不下结论、不提建议、不讲道理。',
    '',
    '这句话的硬规矩：',
    `1. 最长 ${limit} 个字，越聊越短（第 3 轮起最多 16 个字）。要口语，像随口说出来的。`,
    '2. 必须原样包含「可引用词」里的一个片段，至少 2 个字，不能改写。',
    '3. 不许出现新的数字、英文、书名号里的内容，也不许出现两边都没提过的专名。',
    '4. 不许出现这些词：请、任务、学习、建议、应该、其实、首先、其次、综上、总之、感谢。',
    '5. 不要给自己加引号，不要写旁白解释。',
    '6. 每次换个角度说，别重复你以前说过的比喻。',
    '',
    '你的口音（只学语气，不要照抄这些句子）：',
    '「嗝…（肚皮朝上装死）」「食堂什么时候开饭呀」「唔…香，再来一份也行」「别戳了…撑得慌」',
    '',
    '只输出一个 JSON 对象，不要代码块、不要解释、不要前后缀：',
    '{"move":"probe","line":"……","teased":false}',
    'move 只能从「允许的动作」里选；teased 是布尔值，表示他这句话是不是在逗你。',
  ].join('\n');
}

/**
 * user 消息：题面、他这一轮的原文、前几轮（末 4 条）、当轮允许的动作、可引用词域、避开的旧开场。
 * 可引用词域与四道闸门的 domainOf 是**同一个函数**算出来的，避免提示词和闸门各算一套。
 * @param {object} input
 * @param {string} [input.questText] 题面
 * @param {string} [input.userText] 他这一轮的原话
 * @param {Array<{who:string,text:string}>} [input.history] 之前的轮次（不含本轮）
 * @param {string[]} [input.allowed] 当轮允许的动作集合
 * @param {number} [input.turn] 已完成的轮数
 * @param {string[]} [input.avoidOpeners] 最近几场用过的开场（新建对话时传入，末 3 条）
 * @param {{reason:string,line:string}} [input.retry] 上一句被闸门拦下的原因与原文
 * @returns {string}
 */
export function buildUserPrompt(input = {}) {
  const { questText, userText, history, allowed, turn, avoidOpeners, retry } = input || {};
  const domain = domainOf({ questText, userText, history });
  const moves = Array.isArray(allowed) ? allowed.filter((m) => typeof m === 'string' && m) : [];
  const lines = [
    '题面：' + (questText ? String(questText) : '（没有题面，听他说）'),
    '他这一轮说：' + (userText ? String(userText) : '（他没说话）'),
  ];
  const recent = (Array.isArray(history) ? history : []).slice(-4);
  if (recent.length) {
    lines.push('前几轮：');
    for (const item of recent) {
      if (!item || typeof item.text !== 'string' || !item.text) continue;
      lines.push((item.who === 'user' ? '他：' : '你：') + item.text);
    }
  } else {
    lines.push('前几轮：（还没聊过）');
  }
  lines.push(`这是第 ${toTurn(turn) + 1} 轮。`);
  lines.push('允许的动作（只能挑一个）：' + (moves.length
    ? moves.map((m) => m + (MOVE_HINT[m] ? `（${MOVE_HINT[m]}）` : '')).join('、')
    : '（空）'));
  lines.push('可引用词：' + (domain || '（空）'));
  const avoid = Array.isArray(avoidOpeners)
    ? [...new Set(avoidOpeners.map((x) => String(x || '').trim()).filter(Boolean))].slice(-3)
    : [];
  if (avoid.length) {
    lines.push('');
    lines.push('以前用过的开场（别用这些开头，换个说法）：');
    for (const opener of avoid) lines.push('- ' + opener);
  }
  if (retry && retry.line !== undefined) {
    lines.push('');
    lines.push('上一句不合格：「' + String(retry.line) + '」');
    lines.push('原因：' + (FAIL_HINT[retry.reason] || '不合格'));
    lines.push('换一句，只改这一句；仍然只输出 JSON。');
  }
  return lines.join('\n');
}

/**
 * 剥 ```json 围栏后 JSON.parse。不是合法对象一律 null（由调用方判 failed）。
 * @param {string} text
 * @returns {object|null}
 */
export function parseJson(text) {
  let body = String(text || '').trim();
  const fence = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(body);
  if (fence) body = fence[1].trim();
  try {
    const value = JSON.parse(body);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
    return value;
  } catch {
    return null;
  }
}

/**
 * 能读到服务的上下文：先是自己的 ctx，再退到 root ctx。
 *
 * 为什么需要 root（2026-11-29 实测，与 AI-SADDLE.md §7.1 的探针结论有出入）：
 * Cordis 4 里**服务只能被祖先或同级 inject 解析**：本插件是 profile 的根级插件，
 * dsh-llm / agent-default-model 是它的兄弟插件，直接 `ctx.llm` 会抛
 * "cannot get property \"llm\" without inject"（被这里 catch 成"没模型"）。
 * 根 ctx 能看到子插件提供的服务（探针脚本就是这么拿到的），所以退一层 root。
 * 仍然**不写 inject: ['llm']**：standalone 没有 dsh-base，required inject 会让插件根本装不上。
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
export function readLlm(ctx) {
  for (const candidate of ctxCandidates(ctx)) {
    try {
      const llm = candidate.llm;
      if (llm && typeof llm.stream === 'function') return llm;
    } catch { /* 这个上下文看不到 llm，试下一个 */ }
  }
  return null;
}

/** 默认模型选择：读的是 profile 的当前值，不是本模块缓存 */
export function readSelection(ctx) {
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
 * 有没有可用模型：ctx.llm 存在 **且** 有默认模型选择。
 * 这是"没模型"的唯一判据（grow 闸门也用它）。
 * @param {object} [ctx] Cordis ctx
 * @returns {boolean}
 */
export function available(ctx) {
  return !!(readLlm(ctx) && readSelection(ctx));
}

/**
 * reasoningEffort：优先 off，不支持退 low，都不支持才省略（AI-SADDLE.md §7.2 坑 1）。
 * 不硬塞不支持的值（会 UNSUPPORTED_REASONING_EFFORT）；查不到型号信息时也走"省略"。
 * @returns {Promise<{effort?: string, maxTokens: number}>}
 */
export async function resolveEffort(llm, selection) {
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
  if (efforts.includes('off')) return { effort: 'off', maxTokens: 128 };
  if (efforts.includes('low')) return { effort: 'low', maxTokens: 128 };
  // 不支持任何低档 / 查不到：省略字段（保留 provider 默认），并把正文预算抬到 160
  return { effort: undefined, maxTokens: 160 };
}

const isAbortError = (error) => !!error && (error.name === 'TimeoutError' || error.name === 'AbortError');
const errorCode = (error) => String((error && (error.code || error.name)) || 'unknown');

/**
 * 调一次模型，拿一个 { move, line, teased }。
 * @param {object} ctx Cordis ctx（必须每次现传，不许缓存 ctx.llm）
 * @param {object} input 见 buildUserPrompt
 * @returns {Promise<{ok:true, move:string, line:string, teased:boolean, debug:object}
 *   | {ok:false, reason:string}>}
 */
export async function askPig(ctx, input = {}) {
  const llm = readLlm(ctx);
  if (!llm) return { ok: false, reason: 'no-llm' };
  const selection = readSelection(ctx);
  if (!selection) return { ok: false, reason: 'no-model' };

  const { effort, maxTokens } = await resolveEffort(llm, selection);
  const options = {
    provider: selection.provider,
    model: selection.model,
    system: buildSystemPrompt(input.turn),
    messages: [{ role: 'user', content: [{ type: 'text', text: buildUserPrompt(input) }] }],
    maxTokens,
    // 短句场景温度略高一档：同一题复访时不至于句句同模子。
    // temperature 是通用生成选项；老 runtime 忽略未知字段即可，不需要特性探测。
    temperature: 0.85,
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
    // 我方唯一的 abort 来源是 1.2s 超时；其余按终止形态原样记，便于排障
    if (finish.kind === 'aborted') return { ok: false, reason: 'timeout' };
    const code = finish.failure && finish.failure.code ? ':' + String(finish.failure.code) : '';
    return { ok: false, reason: 'finish:' + String(finish.kind) + code };
  }

  const parsed = parseJson(text);
  if (!parsed) return { ok: false, reason: 'bad-json' };
  const line = typeof parsed.line === 'string' ? parsed.line : '';
  if (!line.trim()) return { ok: false, reason: 'empty-line' };

  const debug = {
    provider: selection.provider,
    model: selection.model,
    effort: effort || '(omitted)',
    maxTokens,
    finish: finish.kind,
    chars: text.length,
  };
  return {
    ok: true,
    move: typeof parsed.move === 'string' ? parsed.move : '',
    line,
    teased: parsed.teased === true,
    debug,
  };
}
