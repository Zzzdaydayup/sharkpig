/**
 * adapters/dsh/travel-llm.js —— 旅行明信片的“AI 边注”
 *
 * 只写 PS 一句（≤22 字），不写正文、不决定奖励。
 * 模型不可用/超时/不合格 → {ok:false, reason}；调用方用人工 PS 兜底。
 */
import { readLlm, readSelection, resolveEffort } from './pig-llm.js';
import { normalizeBrief } from '../../core/travel-brief.js';

const TIMEOUT_MS = 2000;
const MAX_CHARS = 22;

function cleanLine(raw, maxChars = MAX_CHARS) {
  let s = String(raw || '').replace(/```[\s\S]*?```/g, ' ').replace(/\s+/g, ' ').trim();
  s = s.replace(/^(PS|ps|附言|又及)\s*[:：]\s*/, '');
  s = s.replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim();
  if (!s || Array.from(s).length > maxChars) return '';
  if (/[\r\n]/.test(s)) return '';
  // 只拦「说教/建议」句式；以前连「因为/所以/其实」都拦，会把正常场景句误杀。
  if (/你应该|建议你|一定要|必须|赶紧/.test(s)) return '';
  // 产品不变量：界面永不显示归期，模型也不许自己造一个。
  if (/回来|回家|还有.{0,3}天|几点|小时后/.test(s)) return '';
  return s;
}

/**
 * @param {object} ctx Cordis ctx（原样传，现读 ctx.llm / 默认模型）
 * @param {object} input { city, card, attrs, style }
 * @returns {Promise<{ok:boolean, ps?:string, reason?:string}>}
 */
export async function composeTravelPs(ctx, input = {}) {
  const llm = readLlm(ctx);
  const selection = readSelection(ctx);
  if (!llm || !selection || !selection.model) return { ok: false, reason: 'no-model' };
  const city = input.city || {};
  const card = input.card || {};
  const attrs = input.attrs || {};
  const { effort, maxTokens } = await resolveEffort(llm, selection);
  const options = {
    provider: selection.provider,
    model: selection.model,
    system: [
      '你是桌宠鲨猪的旅行记忆。只写明信片背面的一句 PS。',
      '规则：只写它看到/做过的一件小事；不写用户；不写新地名/新人名/数字；不说教；不解释。',
      '短句，最多 22 个汉字；像纸片上的铅笔字。只输出这一句，不要引号。',
    ].join('\n'),
    messages: [{
      role: 'user',
      content: [{
        type: 'text',
        text: [
          '城市：' + String(city.name || ''),
          '它这次看到：' + String(card.scene || ''),
          '已知事实：' + String(card.fact || ''),
          '它的属性：见识 ' + (attrs.insight || 0) + '，知识 ' + (attrs.knowledge || 0) + '，手艺 ' + (attrs.craft || 0) + '，体力 ' + (attrs.vitality || 0),
          '风格：' + String(input.style || ''),
          '出发前的前提：' + String(input.premise || ''),
          '它选的是：' + String(input.choiceLabel || ''),
          '最近记忆：' + (Array.isArray(input.memories) ? input.memories.map((m) => String(m.line || '')).filter(Boolean).slice(-3).join('；') : ''),
          '写一句 PS。',
        ].join('\n'),
      }],
    }],
    maxTokens: Math.min(128, Math.max(64, maxTokens || 96)),
    temperature: 0.85,
    signal: AbortSignal.timeout(TIMEOUT_MS),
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
  } catch (err) {
    return { ok: false, reason: err && (err.name === 'TimeoutError' || err.name === 'AbortError') ? 'timeout' : 'stream' };
  }
  if (finish && finish.kind && finish.kind !== 'stop') return { ok: false, reason: 'finish:' + finish.kind };
  const ps = cleanLine(text, MAX_CHARS);
  if (!ps) return { ok: false, reason: 'bad-line' };
  return { ok: true, ps };
}

function parseJson(raw) {
  let s = String(raw || '').trim();
  s = s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  try { return JSON.parse(s); } catch { /* 继续找花括号 */ }
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  if (a >= 0 && b > a) {
    try { return JSON.parse(s.slice(a, b + 1)); } catch { /* ignore */ }
  }
  return null;
}

/**
 * 出门前的 AI 导演简报：只写 premise + 两个选项文案，不写属性/奖励。
 * @returns {Promise<{ok:boolean, brief?:object, reason?:string}>}
 */
export async function composeTravelBrief(ctx, input = {}) {
  const llm = readLlm(ctx);
  const selection = readSelection(ctx);
  if (!llm || !selection || !selection.model) return { ok: false, reason: 'no-model' };
  const city = input.city || {};
  const { effort, maxTokens } = await resolveEffort(llm, selection);
  const options = {
    provider: selection.provider,
    model: selection.model,
    system: [
      '你在写桌宠鲨猪出门前的旅行导演简报。',
      '只输出一个 JSON：{"premise":"一句前提","choices":{"follow":"选项A","detour":"选项B"}}。',
      '前提只能用给出的城市/标签/事实，不发明新地名、人物、数字；不超过 40 个汉字。',
      '两个选项各不超过 14 个汉字；follow 偏“跟着本地人/多听”，detour 偏“自己走/多动手”。',
      '不要写奖励、属性、建议或解释。',
    ].join('\n'),
    messages: [{
      role: 'user',
      content: [{
        type: 'text',
        text: [
          '城市：' + String(city.name || ''),
          '国家：' + String(city.country || ''),
          '标签：' + (Array.isArray(city.tags) ? city.tags.join('、') : ''),
          '已知事实：' + String((city.facts && city.facts[0]) || ''),
          '已有前提：' + String((city.premises && city.premises[0]) || ''),
          '写 JSON。',
        ].join('\n'),
      }],
    }],
    maxTokens: 200,
    temperature: 0.9,
    signal: AbortSignal.timeout(2500),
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
  } catch (err) {
    return { ok: false, reason: err && (err.name === 'TimeoutError' || err.name === 'AbortError') ? 'timeout' : 'stream' };
  }
  if (finish && finish.kind && finish.kind !== 'stop') return { ok: false, reason: 'finish:' + finish.kind };
  const parsed = parseJson(text);
  if (!parsed) return { ok: false, reason: 'bad-json' };
  return { ok: true, brief: normalizeBrief(parsed, city) };
}

/**
 * 旅途过半那句"此刻"（代替模板）。
 * 只写一句、不提归期、不写新地名/人物/数字；不合格就回退模板（调用方保留 template 文案）。
 * @returns {Promise<{ok:boolean, text?:string, reason?:string}>}
 */
export async function composeMidLine(ctx, input = {}) {
  const llm = readLlm(ctx);
  const selection = readSelection(ctx);
  if (!llm || !selection || !selection.model) return { ok: false, reason: 'no-model' };
  const city = input.city || {};
  const { effort, maxTokens } = await resolveEffort(llm, selection);
  const options = {
    provider: selection.provider,
    model: selection.model,
    system: [
      '你在写桌宠鲨猪旅途中寄回的明信片背面。',
      '只写它此刻看到/正在做的一件小事；不提什么时候回来，不承诺结果。',
      '只用给到的城市与场景；不发明新地名、人物、数字；不说教、不解释。',
      '一句话，最多 28 个汉字，像铅笔写在纸上。只输出这一句。',
    ].join('\n'),
    messages: [{
      role: 'user',
      content: [{
        type: 'text',
        text: [
          '城市：' + String(city.name || ''),
          '它到第几天：' + String(input.day || 1),
          '场景：' + String(input.scene || '街'),
          '写一句。',
        ].join('\n'),
      }],
    }],
    maxTokens: Math.min(128, Math.max(64, maxTokens || 96)),
    temperature: 0.9,
    signal: AbortSignal.timeout(TIMEOUT_MS),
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
  } catch (err) {
    return { ok: false, reason: err && (err.name === 'TimeoutError' || err.name === 'AbortError') ? 'timeout' : 'stream' };
  }
  if (finish && finish.kind && finish.kind !== 'stop') return { ok: false, reason: 'finish:' + finish.kind };
  const line = cleanLine(text, 28);
  if (!line) return { ok: false, reason: 'bad-line' };
  return { ok: true, text: line };
}

/**
 * 半路折返的那段"为什么没走完"（代替模板）。
 * 允许一点自嘲，但不许说教、不许写数字、不许提具体时间。
 */
/**
 * 自发出行的便条（代替模板）：只写"为什么自己走了"，不抱怨用户、不提归期。
 */
export async function composeWanderNote(ctx, input = {}) {
  const llm = readLlm(ctx);
  const selection = readSelection(ctx);
  if (!llm || !selection || !selection.model) return { ok: false, reason: 'no-model' };
  const city = input.city || {};
  const { effort, maxTokens } = await resolveEffort(llm, selection);
  const reasonText = input.reason === 'forage' ? '饿了，出去找吃的' : input.reason === 'tired' ? '陪人上班太久，累了' : '在家待太久，闷了';
  const options = {
    provider: selection.provider,
    model: selection.model,
    system: [
      '你在写桌宠鲨猪自己出门前留的一张便条。',
      '只写它为什么走、去了哪；不抱怨用户、不提什么时候回来、不说教。',
      '只用给到的城市；不发明新地名、人物、数字。',
      '一句话，最多 30 个汉字，像随手写在纸上。只输出这一句。',
    ].join('\n'),
    messages: [{ role: 'user', content: [{ type: 'text', text: ['它去了：' + String(city.name || ''), '原因：' + reasonText, '写一句。'].join('\n') }] }],
    maxTokens: Math.min(128, Math.max(64, maxTokens || 96)),
    temperature: 0.9,
    signal: AbortSignal.timeout(TIMEOUT_MS),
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
  } catch (err) {
    return { ok: false, reason: err && (err.name === 'TimeoutError' || err.name === 'AbortError') ? 'timeout' : 'stream' };
  }
  if (finish && finish.kind && finish.kind !== 'stop') return { ok: false, reason: 'finish:' + finish.kind };
  const line = cleanLine(text, 30);
  if (!line) return { ok: false, reason: 'bad-line' };
  return { ok: true, text: line };
}

export async function composeFailLine(ctx, input = {}) {
  const llm = readLlm(ctx);
  const selection = readSelection(ctx);
  if (!llm || !selection || !selection.model) return { ok: false, reason: 'no-model' };
  const city = input.city || {};
  const { effort, maxTokens } = await resolveEffort(llm, selection);
  const options = {
    provider: selection.provider,
    model: selection.model,
    system: [
      '你在写桌宠鲨猪半路折返后的一句自述。',
      '只写它为什么没走完：饿了、让出了吃的、累了，任选一个合理原因。',
      '只用给到的城市；不发明新地名、人物、数字；不说教、不解释、不抱怨用户。',
      '一句话，最多 34 个汉字。只输出这一句。',
    ].join('\n'),
    messages: [{
      role: 'user',
      content: [{
        type: 'text',
        text: [
          '城市：' + String(city.name || ''),
          '它饿了几份干粮：' + String(input.hungry || 0),
          '写一句。',
        ].join('\n'),
      }],
    }],
    maxTokens: Math.min(128, Math.max(64, maxTokens || 96)),
    temperature: 0.85,
    signal: AbortSignal.timeout(TIMEOUT_MS),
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
  } catch (err) {
    return { ok: false, reason: err && (err.name === 'TimeoutError' || err.name === 'AbortError') ? 'timeout' : 'stream' };
  }
  if (finish && finish.kind && finish.kind !== 'stop') return { ok: false, reason: 'finish:' + finish.kind };
  const line = cleanLine(text, 34);
  if (!line) return { ok: false, reason: 'bad-line' };
  return { ok: true, text: line };
}
