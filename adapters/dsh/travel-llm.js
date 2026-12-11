/**
 * adapters/dsh/travel-llm.js —— 旅行明信片的“AI 边注”
 *
 * 只写 PS 一句（≤22 字），不写正文、不决定奖励。
 * 模型不可用/超时/不合格 → {ok:false, reason}；调用方用人工 PS 兜底。
 */
import { readLlm, readSelection, resolveEffort } from './pig-llm.js';

const TIMEOUT_MS = 2000;
const MAX_CHARS = 22;

function cleanLine(raw) {
  let s = String(raw || '').replace(/```[\s\S]*?```/g, ' ').replace(/\s+/g, ' ').trim();
  s = s.replace(/^(PS|ps|附言|又及)\s*[:：]\s*/, '');
  s = s.replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim();
  if (!s || Array.from(s).length > MAX_CHARS) return '';
  if (/[\r\n]/.test(s)) return '';
  if (/你应该|建议|一定要|必须|其实|因为|所以/.test(s)) return '';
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
  const ps = cleanLine(text);
  if (!ps) return { ok: false, reason: 'bad-line' };
  return { ok: true, ps };
}
