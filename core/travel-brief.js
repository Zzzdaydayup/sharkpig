/**
 * core/travel-brief.js —— 旅行导演的“规则骨架”
 *
 * AI 只写前提和两个选项的文案；选项 id、属性收益、结算规则都在这里。
 * 这样模型可以胡写，但不会改坏属性/奖励/存档。
 */

export const BRIEF_CHOICES = [
  {
    id: 'follow',
    attr: 'knowledge',
    label: '跟着本地人走',
    note: '多听一句，知识 +1',
  },
  {
    id: 'detour',
    attr: 'craft',
    label: '自己绕远路',
    note: '多走一段，手艺 +1',
  },
];

const MAX_PREMISE = 40;
const MAX_LABEL = 14;

export function choiceDef(id) {
  return BRIEF_CHOICES.find((c) => c.id === id) || null;
}

function cleanText(raw, max) {
  const s = String(raw == null ? '' : raw)
    .replace(/\s+/g, ' ')
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
    .trim();
  if (!s) return '';
  return Array.from(s).slice(0, max).join('');
}

export function fallbackBrief(city) {
  const name = city && city.name ? city.name : '这里';
  const premise = cleanText((city && city.premises && city.premises[0]) || (name + '今天有点不一样。'), MAX_PREMISE);
  return {
    premise: premise || (name + '今天有点不一样。'),
    choices: BRIEF_CHOICES.map((c) => ({ ...c })),
  };
}

/**
 * 把模型输出收敛成安全 brief；任何不合格字段用规则兜底。
 * @param {any} raw 模型 JSON（premise + choices: {follow,detour} 或数组）
 * @param {object} city
 */
export function normalizeBrief(raw, city) {
  const base = fallbackBrief(city);
  const src = raw && typeof raw === 'object' ? raw : {};
  const premise = cleanText(src.premise, MAX_PREMISE) || base.premise;
  const labels = {};
  if (Array.isArray(src.choices)) {
    for (const c of src.choices) {
      if (!c || typeof c !== 'object') continue;
      const id = String(c.id || '');
      if (id === 'follow' || id === 'detour') labels[id] = cleanText(c.label, MAX_LABEL);
    }
  } else if (src.choices && typeof src.choices === 'object') {
    labels.follow = cleanText(src.choices.follow, MAX_LABEL);
    labels.detour = cleanText(src.choices.detour, MAX_LABEL);
  }
  return {
    premise,
    choices: BRIEF_CHOICES.map((c) => ({
      ...c,
      label: labels[c.id] || c.label,
    })),
  };
}
