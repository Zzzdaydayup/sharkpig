/**
 * core/attributes.js —— 四条属性、五级、旅行层级与称号
 *
 * 纯函数：不读时钟、不读文件、不调模型。
 * 属性点是“猪的”，不是用户的统计；界面只显示章/名字/下一级提示，点数是内部值。
 */

export const ATTR_KEYS = Object.freeze(['insight', 'knowledge', 'craft', 'vitality']);

export const ATTR_LABEL = Object.freeze({
  insight: '见识',
  knowledge: '知识',
  craft: '手艺',
  vitality: '体力',
});

/** 五级阈值：L1..L5。0 点 = 没有级。 */
export const ATTR_THRESHOLDS = Object.freeze({
  insight: Object.freeze([6, 18, 38, 65, 90]),
  knowledge: Object.freeze([8, 24, 55, 100, 160]),
  craft: Object.freeze([5, 14, 28, 42, 55]),
  vitality: Object.freeze([10, 30, 65, 100, 125]),
});

export const LEVEL_NAMES = Object.freeze({
  insight: Object.freeze(['', '认得路', '看得远', '见过世面', '走南闯北', '行万里路']),
  knowledge: Object.freeze(['', '记名字', '记见闻', '半个先生', '有学问', '活字典']),
  craft: Object.freeze(['', '会热饭', '能炒两个菜', '食堂主厨', '私房菜', '食神']),
  vitality: Object.freeze(['', '能逛半天', '走不累', '翻山越岭', '铁打的身体', '不知疲倦']),
});

/** 旅行层级：T1 近处 / T2 区域 / T3 跨洲 / T4 远行 */
export const TRAVEL_TIERS = Object.freeze([
  { n: 1, name: '近处', gate: null },
  // 章数门槛曾经是 10/40/70 —— 但 T1+T2+T3 一共只有 60 座城，70 章永远达不到，
  // 40 座远行城市因此永久锁死。改成 8/28/50，并给「顺路打卡」留出缓冲。
  { n: 2, name: '区域', gate: { insight: 2, vitality: 2, stamps: 8 } },
  { n: 3, name: '跨洲', gate: { insight: 3, vitality: 3, stamps: 28 } },
  { n: 4, name: '远行', gate: { insight: 4, vitality: 4, stamps: 50 } },
]);

const MAX_POINTS = 9999;

export function emptyAttrs() {
  return {
    insight: 0, knowledge: 0, craft: 0, vitality: 0,
    lastEventSeq: 0, vitalityDay: '', claimed: {},
  };
}

function int(v, min = 0, max = MAX_POINTS) {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

/** 存档/请求输入的收敛：点数为非负整数，claimed 只保留短 key。 */
export function normalizeAttrs(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const out = emptyAttrs();
  for (const k of ATTR_KEYS) out[k] = int(src[k]);
  out.lastEventSeq = int(src.lastEventSeq);
  out.vitalityDay = typeof src.vitalityDay === 'string' ? src.vitalityDay.slice(0, 10) : '';
  const claimed = src.claimed && typeof src.claimed === 'object' && !Array.isArray(src.claimed) ? src.claimed : {};
  const keys = Object.keys(claimed).filter((k) => typeof k === 'string' && k.length <= 80).slice(-500);
  for (const k of keys) out.claimed[k] = 1;
  return out;
}

export function levelOf(points, key) {
  const th = ATTR_THRESHOLDS[key] || [];
  const n = int(points);
  let lv = 0;
  for (let i = 0; i < th.length; i++) if (n >= th[i]) lv = i + 1;
  return lv;
}

export function levelName(points, key) {
  const lv = levelOf(points, key);
  return lv ? LEVEL_NAMES[key][lv] : '还没开始';
}

/** 下一级阈值；满级返回 0。 */
export function nextThreshold(points, key) {
  const th = ATTR_THRESHOLDS[key] || [];
  const lv = levelOf(points, key);
  return lv >= th.length ? 0 : th[lv];
}

/** 距离下一级还差多少点；满级返回 0。 */
export function toNext(points, key) {
  const n = nextThreshold(points, key);
  return n ? Math.max(0, n - int(points)) : 0;
}

/** 加点的纯补丁；不改入参。 */
export function gain(attrs, key, n) {
  const out = normalizeAttrs(attrs);
  if (!ATTR_KEYS.includes(key)) return { attrs: out, gained: 0 };
  const add = int(n, 0, 999);
  out[key] = int(out[key] + add);
  return { attrs: out, gained: add };
}

/**
 * 一次性加点：同一个 sourceId 只加一次。
 * sourceId 由调用方拼好，例：'card:lisbon-1'、'dest:chengdu'、'page:chengdu'。
 */
export function gainOnce(attrs, key, n, sourceId) {
  const out = normalizeAttrs(attrs);
  const id = typeof sourceId === 'string' ? sourceId.slice(0, 80) : '';
  if (!id || !ATTR_KEYS.includes(key)) return { attrs: out, gained: 0, duplicate: true };
  if (out.claimed[id]) return { attrs: out, gained: 0, duplicate: true };
  out.claimed[id] = 1;
  const add = int(n, 0, 999);
  out[key] = int(out[key] + add);
  return { attrs: out, gained: add, duplicate: false };
}

/** 当前可用的旅行层级（0..4；只有 T1 时返回 1）。 */
export function travelTier(attrs, stamps) {
  const a = normalizeAttrs(attrs);
  const s = int(stamps);
  let tier = 1;
  for (const t of TRAVEL_TIERS) {
    if (!t.gate) continue;
    const ok = ATTR_KEYS.every((k) => !t.gate[k] || levelOf(a[k], k) >= t.gate[k]) && s >= (t.gate.stamps || 0);
    if (ok) tier = t.n;
  }
  return tier;
}

export function tierInfo(attrs, stamps) {
  const cur = travelTier(attrs, stamps);
  const next = TRAVEL_TIERS.find((t) => t.n === cur + 1) || null;
  return { tier: cur, name: (TRAVEL_TIERS.find((t) => t.n === cur) || TRAVEL_TIERS[0]).name, next };
}

/**
 * 称号：只展示，不加数值。
 * @param {object} attrs
 * @param {object} p { stamps, continents, pages, cards }
 * @returns {{id:string,name:string,line:string}[]}
 */
export function titlesFor(attrs, p = {}) {
  const a = normalizeAttrs(attrs);
  const stamps = int(p.stamps);
  const continents = int(p.continents);
  const pages = int(p.pages);
  const cards = int(p.cards);
  const rows = [
    { id: 'traveler', name: '见习旅行家', line: '盖到 10 枚城市章', ok: stamps >= 10 },
    { id: 'scholar', name: '半个先生', line: '知识到 L3', ok: levelOf(a.knowledge, 'knowledge') >= 3 },
    { id: 'worldly', name: '见过世面的猪', line: '见识 L3 + 知识 L3', ok: levelOf(a.insight, 'insight') >= 3 && levelOf(a.knowledge, 'knowledge') >= 3 },
    { id: 'chef', name: '食堂主厨', line: '手艺到 L3', ok: levelOf(a.craft, 'craft') >= 3 },
    { id: 'walker', name: '走不累', line: '体力到 L3', ok: levelOf(a.vitality, 'vitality') >= 3 },
    { id: 'winner', name: '猪生赢家', line: '四条属性都到 L4', ok: ATTR_KEYS.every((k) => levelOf(a[k], k) >= 4) },
    { id: 'world', name: '环球旅行家', line: '盖满 100 枚城市章', ok: stamps >= 100 },
    { id: 'six', name: '六大洲', line: '六个大洲各至少 1 枚章', ok: continents >= 6 },
    { id: 'twelve', name: '十二章节', line: '12 个深度城市页全满', ok: pages >= 12 },
    { id: 'album', name: '卡册管理员', line: '160 张卡全收齐', ok: cards >= 160 },
  ];
  return rows.filter((r) => r.ok).map(({ ok, ...r }) => r);
}
