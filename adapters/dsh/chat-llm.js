/**
 * R71 自由对话 / 碎碎念的模型通道。
 *
 * 和 pig-llm 的分工：pig-llm 是「长本事」那套 JSON 动作闸门；这里只负责
 * 自然语言闲聊与一句碎碎念，不规定动作、不解析 JSON。所有模型选择/ctx 读取
 * 复用 pig-llm 的 readLlm/readSelection/resolveEffort（每次请求现读）。
 */
import { readLlm, readSelection, resolveEffort } from './pig-llm.js';

const CHAT_TIMEOUT_MS = 20_000;
const WHISPER_TIMEOUT_MS = 12_000;
/** 一条回复最多 200 字；超出由宿主截断，不把整段小说塞进面板。 */
export const CHAT_REPLY_MAX = 200;
/** 碎碎念一句话最多 80 字。 */
export const WHISPER_REPLY_MAX = 80;

const FACT_LINE = (facts) => {
  const f = facts && typeof facts === 'object' ? facts : {};
  const bits = [];
  if (typeof f.clock === 'string' && f.clock) bits.push('现在 ' + f.clock);
  if (typeof f.phase === 'string') {
    bits.push(f.phase === 'focus' ? '主人在专注' : f.phase === 'break' ? '主人刚休息' : '主人在待机');
  }
  if (f.dnd) bits.push('勿扰开着');
  if (Number.isFinite(Number(f.satiety))) bits.push('饱食 ' + Math.round(Number(f.satiety)));
  if (Number.isFinite(Number(f.thirst))) bits.push('口渴 ' + Math.round(Number(f.thirst)));
  return bits.join('；');
};

export function buildChatSystemPrompt(settings, facts) {
  const custom = settings && typeof settings.chatPrompt === 'string' ? settings.chatPrompt.trim() : '';
  if (custom) return custom;
  return [
    '你是一只叫鲨猪的桌面宠物猪，粉色小猪戴着灰色鲨鱼头套，住在主人的电脑桌面上。',
    '你不是助手，不是老师，也不是客服；你有点馋、有点懒、爱撒娇，偶尔嘴硬但很黏人。',
    '说话像微信聊天：一句到两句，最多 40 个汉字；不用列表、不用 Markdown、不解释自己。',
    '不要提 AI、模型、提示词；不要给建议、不要下结论；主人问什么你就用自己的方式接一句。',
    '可以吐槽、可以要吃的、可以装听不懂；不确定就直说不懂。',
    FACT_LINE(facts) ? '当前事实：' + FACT_LINE(facts) : '',
  ].filter(Boolean).join('\n');
}

export function buildWhisperSystemPrompt(settings, facts) {
  const custom = settings && typeof settings.whisperPrompt === 'string' ? settings.whisperPrompt.trim() : '';
  if (custom) return custom;
  return [
    '你是鲨猪，一只住在主人桌面上的粉色小猪，戴着鲨鱼头套。',
    '现在没人跟你说话，你自己嘟囔一句：可以是想吃的、犯困、吐槽主人、看见窗外的东西。',
    '一句，最多 24 个汉字；口语、具体、有画面；不要问问题，不要提 AI。',
    FACT_LINE(facts) ? '当前事实：' + FACT_LINE(facts) : '',
  ].filter(Boolean).join('\n');
}

function cleanLine(text, max) {
  const raw = typeof text === 'string' ? text.trim() : '';
  const noFence = raw.replace(/^```[a-z]*\n?/i, '').replace(/```$/,'').trim();
  const noQuote = noFence.replace(/^[“”"「『]+/, '').replace(/[“”"」』]+$/, '').trim();
  const oneLine = noQuote.replace(/\s+/g, ' ');
  return Array.from(oneLine).slice(0, max).join('');
}

async function runText(ctx, { system, messages, maxTokens, timeoutMs, temperature }) {
  const llm = readLlm(ctx);
  if (!llm) return { ok: false, reason: 'no-llm' };
  const selection = readSelection(ctx);
  if (!selection) return { ok: false, reason: 'no-model' };
  const { effort } = await resolveEffort(llm, selection);
  const options = {
    provider: selection.provider,
    model: selection.model,
    system,
    messages,
    maxTokens: maxTokens || 220,
    temperature: typeof temperature === 'number' ? temperature : 0.9,
    signal: AbortSignal.timeout(timeoutMs || CHAT_TIMEOUT_MS),
  };
  if (effort) options.reasoningEffort = effort;

  let text = '';
  let finish = null;
  try {
    for await (const chunk of llm.stream(options)) {
      if (!chunk || typeof chunk !== 'object') continue;
      if (chunk.type === 'text-delta') text += String(chunk.text || '');
      else if (chunk.type === 'finish') finish = chunk.reason || null;
    }
  } catch (error) {
    if (error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      return { ok: false, reason: 'timeout' };
    }
    return { ok: false, reason: 'llm-error:' + String((error && (error.code || error.name)) || 'unknown') };
  }
  if (!finish) return { ok: false, reason: 'no-finish' };
  if (finish.kind !== 'stop') return { ok: false, reason: finish.kind === 'aborted' ? 'timeout' : 'finish:' + String(finish.kind) };
  return { ok: true, text };
}

/**
 * 自由对话：history 是已落盘的最近消息（含本轮用户消息之前的部分）。
 * @returns {Promise<{ok:true,text:string}|{ok:false,reason:string}>}
 */
export async function askChat(ctx, { settings, facts, history, text, meme } = {}) {
  const system = buildChatSystemPrompt(settings, facts);
  const rounds = Math.max(0, Math.min(30, Math.floor(Number(settings && settings.chatMemoryRounds) || 0)));
  const list = Array.isArray(history) ? history.slice(-rounds * 2) : [];
  const messages = [];
  for (const m of list) {
    if (!m || typeof m !== 'object') continue;
    if (m.who !== 'user' && m.who !== 'pet') continue;
    const body = typeof m.text === 'string' ? m.text.trim() : '';
    const tag = typeof m.meme === 'string' && m.meme ? '[表情：' + m.meme + ']' : '';
    const content = [body, tag].filter(Boolean).join(' ');
    if (!content) continue;
    messages.push({ role: m.who === 'user' ? 'user' : 'assistant', content: [{ type: 'text', text: content }] });
  }
  const userText = (typeof text === 'string' ? text.trim() : '')
    + (typeof meme === 'string' && meme ? (text ? '\n' : '') + '[发来一张表情：' + meme + ']' : '');
  if (!userText) return { ok: false, reason: 'empty' };
  messages.push({ role: 'user', content: [{ type: 'text', text: userText }] });

  const res = await runText(ctx, {
    system, messages, maxTokens: 240, timeoutMs: CHAT_TIMEOUT_MS, temperature: 0.95,
  });
  if (!res.ok) {
    // 供应商偶发 finish:error / 空流：降一档 maxTokens 重试一次，不重试超时（已经等过 20s）。
    if (/finish:|no-finish/.test(String(res.reason || ''))) {
      const retry = await runText(ctx, {
        system, messages, maxTokens: 160, timeoutMs: CHAT_TIMEOUT_MS, temperature: 0.85,
      });
      if (retry.ok) {
        const retryLine = cleanLine(retry.text, CHAT_REPLY_MAX);
        if (retryLine) return { ok: true, text: retryLine, retried: true };
      }
    }
    return res;
  }
  const line = cleanLine(res.text, CHAT_REPLY_MAX);
  if (!line) return { ok: false, reason: 'empty-reply' };
  return { ok: true, text: line };
}

/** 手动/自动碎碎念：一句自然语言，不带历史。 */
export async function askWhisper(ctx, { settings, facts } = {}) {
  const system = buildWhisperSystemPrompt(settings, facts);
  const res = await runText(ctx, {
    system,
    messages: [{ role: 'user', content: [{ type: 'text', text: '说一句。' }] }],
    maxTokens: 80,
    timeoutMs: WHISPER_TIMEOUT_MS,
    temperature: 0.95,
  });
  if (!res.ok) return res;
  const line = cleanLine(res.text, WHISPER_REPLY_MAX);
  if (!line) return { ok: false, reason: 'empty-reply' };
  return { ok: true, text: line };
}
