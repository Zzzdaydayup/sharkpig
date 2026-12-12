/**
 * core/travel-route.js —— 旅行 V2 路线引擎（纯函数）
 *
 * 三件事：建图（12 深度 + 88 标准 + 家）→ 最短路/路线规划 → 路线模拟（事件/体力/照片）。
 * 不读时钟、不读文件、不联网、不用全局随机：随机只来自 seed 的字符串哈希（FNV-1a + mulberry32）。
 * 不 import travel.js（避免循环依赖）；锁城、时间戳、落盘都由调用方负责。
 * 图权是「抽象里程」，不是公里；每次 buildGraph() 都新建一份，调用方可以自由改。
 */
import { CITY_LIST, DEEP_CITIES, cityById } from './cities.js';

/** 家节点。它不是城市，不能作为 dest/via。 */
export const ROUTE_HOME = '__home';

/** via 最多两个深度城市。 */
export const MAX_VIA = 2;

/** 边权（抽象里程）。 */
export const ROUTE_COST = Object.freeze({
  homeToDeep: 4, // __home ↔ 每个 deep
  deepToDeep: 6, // deep ↔ deep 基础价
  crossContinent: 4, // 跨洲加价：保证「跨洲比同洲贵」
  standardToDeep: 3, // standard ↔ 同洲最近的 deep
});

/** 体力规则。 */
export const STAMINA_RULES = Object.freeze({
  base: 100,
  legCost: Object.freeze([6, 14]),
  badWeatherCost: 2, // 雨/季节每段 +2
  restRecover: 35,
  restMinutes: 20,
  campRecover: 50,
  campMinutes: 45,
});

/** 照片规则。 */
export const PHOTO_RULES = Object.freeze({
  max: 4,
  baseChance: 0.7,
  perBento: 0.03, // 每份便当 +0.03
  toolBonus: 0.04, // 带工具 +0.04（当前库存没有 tool.*，留给以后）
  viaBonus: 0.04, // 有经由 +0.04
  rarityNormal: 0.7, // normal 70%
  rarityTools: 0.95, // tools 25%（累计 0.95）
  rarities: Object.freeze(['normal', 'tools', 'unique']),
});

/** 抽象行程分钟范围。 */
export const ROUTE_TOTAL_MIN = Object.freeze({ min: 60, max: 300 });

const WAY_LABEL = Object.freeze({ train: '火车', plane: '飞机', bus: '巴士' });

/** 每段的抽象分钟区间（按交通方式）。 */
const WAY_MINUTES = Object.freeze({
  train: Object.freeze([40, 60]),
  plane: Object.freeze([50, 75]),
  bus: Object.freeze([16, 26]),
});

const WEATHER_LABEL = Object.freeze({
  clear: '晴天',
  rain: '下雨',
  sunset: '傍晚',
  season: '换季',
});

/** 遇到人的概率按风格微调；每趟最多 2 次。 */
const ENCOUNTER_CHANCE = Object.freeze({
  rush: 0.15,
  wander: 0.35,
  visit: 0.35,
  fair: 0.25,
});
const ENCOUNTER_MAX = 2;

/** 抄近道：仅 choice=detour 时可能发生，每趟最多 1 次。 */
const SHORTCUT_CHANCE = 0.35;
const SHORTCUT_SAVE = Object.freeze([8, 15]);

const PHOTO_LINE = Object.freeze({
  normal: '随手一拍，光刚好。',
  tools: '把路上带的小工具也收进了画面。',
  unique: '这张大概再也拍不到了。',
});

/** 照片事件的 val：UI 用它区分稀有度（1 normal / 2 tools / 3 unique）。 */
const RARITY_INDEX = Object.freeze({ normal: 1, tools: 2, unique: 3 });

/** 节点：{ id, name, kind: 'home'|'deep'|'standard', cityId, continent, tier, deep } */
function nodeOf(city) {
  return {
    id: city.id,
    name: city.name,
    kind: city.deep ? 'deep' : 'standard',
    cityId: city.id,
    continent: city.continent,
    tier: city.tier,
    deep: !!city.deep,
  };
}

/** 同洲最近的 deep：先比 tier 差，再比城市表顺序（数据里没有坐标，这是稳定代理）。 */
function nearestDeep(city) {
  let best = null;
  for (const d of DEEP_CITIES) {
    if (d.continent !== city.continent) continue;
    const score = Math.abs(d.tier - city.tier);
    if (!best || score < best.score || (score === best.score && d.order < best.city.order)) {
      best = { city: d, score };
    }
  }
  return best ? best.city : null;
}

/**
 * 建图：12 deep + 88 standard + __home。
 * 结构：{ home, nodes: Map<id,node>, edges: Map<id, Map<toId, { from, to, cost, way }>> }
 * 边是双向的（两个方向各存一条，cost/way 相同）。
 */
export function buildGraph() {
  const nodes = new Map();
  const edges = new Map();
  const addNode = (node) => {
    nodes.set(node.id, node);
    edges.set(node.id, new Map());
  };
  const link = (a, b, cost, way) => {
    edges.get(a).set(b, { from: a, to: b, cost, way });
    edges.get(b).set(a, { from: b, to: a, cost, way });
  };

  // terminal：家只能当起点/终点，不能当中转站（否则 4+4 会比跨洲直达还便宜）。
  addNode({ id: ROUTE_HOME, name: '家', kind: 'home', cityId: '', continent: '', tier: 0, deep: false, terminal: true });
  for (const city of DEEP_CITIES) addNode(nodeOf(city));
  for (const city of CITY_LIST) if (!city.deep) addNode(nodeOf(city));

  // home ↔ 所有 deep，cost 4
  for (const city of DEEP_CITIES) link(ROUTE_HOME, city.id, ROUTE_COST.homeToDeep, 'train');

  // deep 两两相连：6 + tier 差（+ 跨洲加价）
  for (let i = 0; i < DEEP_CITIES.length; i++) {
    for (let j = i + 1; j < DEEP_CITIES.length; j++) {
      const a = DEEP_CITIES[i];
      const b = DEEP_CITIES[j];
      const same = a.continent === b.continent;
      const cost = ROUTE_COST.deepToDeep + Math.abs(a.tier - b.tier) + (same ? 0 : ROUTE_COST.crossContinent);
      link(a.id, b.id, cost, same ? 'train' : 'plane');
    }
  }

  // standard 连到同洲最近的 deep，cost 3；standard 不连 home，所以是叶子。
  for (const city of CITY_LIST) {
    if (city.deep) continue;
    const anchor = nearestDeep(city) || DEEP_CITIES[0];
    link(city.id, anchor.id, ROUTE_COST.standardToDeep, 'bus');
  }

  return { home: ROUTE_HOME, nodes, edges };
}

/** 数组版二叉堆（惰性删除）：[[cost, id], ...] */
function heapPush(heap, item) {
  heap.push(item);
  let i = heap.length - 1;
  while (i > 0) {
    const p = (i - 1) >> 1;
    if (heap[p][0] <= heap[i][0]) break;
    const tmp = heap[p];
    heap[p] = heap[i];
    heap[i] = tmp;
    i = p;
  }
}

function heapPop(heap) {
  const top = heap[0];
  const last = heap.pop();
  if (heap.length) {
    heap[0] = last;
    let i = 0;
    for (;;) {
      const l = i * 2 + 1;
      const r = l + 1;
      let m = i;
      if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
      if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
      if (m === i) break;
      const tmp = heap[m];
      heap[m] = heap[i];
      heap[i] = tmp;
      i = m;
    }
  }
  return top;
}

/**
 * 最短路。返回 { cost, path }；不可达/节点不存在返回 { cost: Infinity, path: [] }。
 * 同样的图和同样的起终点，结果永远一样（邻接表按 Map 插入顺序遍历，等代价不覆盖）。
 */
export function dijkstra(graph, start, goal) {
  const fail = { cost: Infinity, path: [] };
  if (!graph || !(graph.nodes instanceof Map) || !(graph.edges instanceof Map)) return fail;
  const s = String(start == null ? '' : start);
  const g = String(goal == null ? '' : goal);
  if (!graph.nodes.has(s) || !graph.nodes.has(g)) return fail;
  if (s === g) return { cost: 0, path: [s] };

  const dist = new Map([[s, 0]]);
  const prev = new Map();
  const done = new Set();
  const heap = [[0, s]];

  while (heap.length) {
    const [d, id] = heapPop(heap);
    if (done.has(id)) continue;
    done.add(id);
    if (id === g) break;
    // 家是终端节点：只能当起点/终点，不能当中转站（否则 4+4 会比跨洲直达便宜）。
    const node = graph.nodes.get(id);
    if (node && node.terminal && id !== s) continue;
    const adj = graph.edges.get(id);
    if (!adj) continue;
    for (const [next, edge] of adj) {
      if (done.has(next)) continue;
      const cost = Number(edge && edge.cost);
      if (!Number.isFinite(cost) || cost < 0) continue;
      const nd = d + cost;
      const old = dist.has(next) ? dist.get(next) : Infinity;
      if (nd < old) {
        dist.set(next, nd);
        prev.set(next, id);
        heapPush(heap, [nd, next]);
      }
    }
  }

  if (!done.has(g)) return fail;
  const path = [];
  let cur = g;
  for (let guard = 0; guard <= graph.nodes.size; guard++) {
    path.push(cur);
    if (cur === s) break;
    const p = prev.get(cur);
    if (p === undefined) return fail;
    cur = p;
  }
  if (path[path.length - 1] !== s) return fail;
  path.reverse();
  return { cost: dist.get(g), path };
}

/** via 收敛：null/undefined → []；非数组或含非字符串 → 失败。 */
function normalizeVia(via) {
  if (via == null) return { ok: true, list: [] };
  if (!Array.isArray(via)) return { ok: false, list: [] };
  const list = [];
  for (const v of via) {
    if (typeof v !== 'string') return { ok: false, list: [] };
    list.push(v);
  }
  return { ok: true, list };
}

/**
 * 路线规划。
 * @param {{dest?:string, via?:string[]}} input
 * @returns {{ok:true, route:{nodeIds:string[],names:string[],legs:object[],distance:number}, ...route}
 *          |{ok:false, reason:'bad-dest'|'bad-via'|'no-route'}}
 *
 * 成功时同时返回 `route` 和展开后的 nodeIds/names/legs/distance：
 * 规格写的是「返回 route」，接口写的是 `{ok, route}`，两种读法都能用。
 */
export function planRoute(input = {}) {
  const { dest, via = [] } = input && typeof input === 'object' ? input : {};

  const graph = buildGraph();
  const destId = typeof dest === 'string' ? dest : '';
  const destNode = graph.nodes.get(destId);
  if (!destNode || destNode.kind === 'home') return { ok: false, reason: 'bad-dest' };

  const v = normalizeVia(via);
  if (!v.ok || v.list.length > MAX_VIA) return { ok: false, reason: 'bad-via' };

  const seen = new Set();
  for (const id of v.list) {
    const node = graph.nodes.get(id);
    if (!node || node.kind !== 'deep') return { ok: false, reason: 'bad-via' };
    if (seen.has(id)) return { ok: false, reason: 'bad-via' };
    if (id === destId) return { ok: false, reason: 'bad-via' };
    seen.add(id);
  }

  const stops = [ROUTE_HOME, ...v.list, destId];
  const nodeIds = [];
  for (let i = 0; i < stops.length - 1; i++) {
    const seg = dijkstra(graph, stops[i], stops[i + 1]);
    if (!Number.isFinite(seg.cost) || !seg.path.length) return { ok: false, reason: 'no-route' };
    const startAt = i === 0 ? 0 : 1;
    for (let k = startAt; k < seg.path.length; k++) nodeIds.push(seg.path[k]);
  }

  const legs = [];
  for (let i = 0; i < nodeIds.length - 1; i++) {
    const edge = graph.edges.get(nodeIds[i]).get(nodeIds[i + 1]);
    if (!edge) return { ok: false, reason: 'no-route' };
    legs.push({ from: edge.from, to: edge.to, way: edge.way, cost: edge.cost });
  }

  const route = {
    nodeIds,
    names: nodeIds.map((id) => graph.nodes.get(id).name),
    legs,
    distance: legs.reduce((n, leg) => n + leg.cost, 0),
  };
  return { ok: true, route, ...route };
}

/* ── 确定性随机 ──────────────────────────────────────────────────────────── */

/** FNV-1a 32 位字符串哈希。 */
function fnv1a(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/** mulberry32：小而稳的 32 位 PRNG，返回 [0,1)。 */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1));
}

function clampInt(value, min, max, dflt) {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n)) return dflt;
  return Math.max(min, Math.min(max, n));
}

function seedKeyOf({ nodeIds, style, choice, bento, seed }) {
  return [
    seed == null ? '' : String(seed),
    nodeIds.join('>'),
    style == null ? '' : String(style),
    choice == null ? '' : String(choice),
    bento.join(','),
  ].join('|');
}

/** 天气：确定性抽取（顺序也固定）。 */
function pickWeather(rng) {
  const r = rng();
  if (r < 0.45) return 'clear';
  if (r < 0.7) return 'sunset';
  if (r < 0.9) return 'rain';
  return 'season';
}

/** 照片：sceneKey/title 一律取城市卡（深度城取第 1 张；标准城只有 1 张）。 */
function makePhoto(rng, city, nodeId, nodeName, index, tag) {
  const card = city && Array.isArray(city.cards) && city.cards.length ? city.cards[0] : null;
  const sceneKey = (card && card.sceneKey) || 'street';
  const title = (card && card.title) || `${nodeName}街景`;
  const r = rng();
  const rarity = r < PHOTO_RULES.rarityNormal ? 'normal' : r < PHOTO_RULES.rarityTools ? 'tools' : 'unique';
  return {
    id: `${city ? city.id : nodeId}-p${index + 1}-${tag}`,
    cityId: city ? city.id : nodeId,
    sceneKey,
    rarity,
    title,
    line: PHOTO_LINE[rarity],
  };
}

function makeJournal({ destName, viaNames, legCount, photoCount }) {
  const via = viaNames.length ? `，经${viaNames.join('、')}` : '';
  return `从家里出发${via}，到${destName}，走了 ${legCount} 段路，带回 ${photoCount} 张照片。`;
}

/**
 * 路线模拟（确定性）。
 *
 * @param {{dest?:string, via?:string[], style?:string, choice?:string, slots?:string[],
 *          attrs?:object, now?:number, seed?:string|number, stamina?:number}} input
 *   `attrs` 与 `now` 接受但不参与计算：体力/时间只由本模块常量决定，
 *   `now` 留给调用方拼事件时间戳与照片落库时间。
 *   `stamina` 是可选起始体力（默认 100，收敛到 1..100）：规格里每段只扣 6–14，
 *   100 体力 + 最多 4 段永远耗不尽，休息/野宿需要调用方给一个更低的起始值（见测试）。
 * @returns {{ok:true, route:object, events:object[], stamina:number, photos:object[],
 *            weather:string, totalMin:number, journal:string}
 *          |{ok:false, reason:string}}
 */
export function simulateRoute(input = {}) {
  const opts = input && typeof input === 'object' ? input : {};
  const dest = typeof opts.dest === 'string' ? opts.dest : '';
  const planned = planRoute({ dest, via: opts.via });
  if (!planned.ok) return { ok: false, reason: planned.reason };

  const route = planned.route;
  const bento = Array.isArray(opts.slots)
    ? opts.slots.filter((k) => typeof k === 'string').slice(0, 3)
    : [];
  const viaList = (() => {
    const v = normalizeVia(opts.via);
    return v.ok ? v.list : [];
  })();
  const seedKey = seedKeyOf({ nodeIds: route.nodeIds, style: opts.style, choice: opts.choice, bento, seed: opts.seed });
  const seedHash = fnv1a(seedKey);
  const tag = seedHash.toString(16).padStart(8, '0').slice(0, 6);
  const rng = mulberry32(seedHash);

  let stamina = clampInt(opts.stamina, 1, STAMINA_RULES.base, STAMINA_RULES.base);
  const weather = pickWeather(rng);
  const wet = weather === 'rain' || weather === 'season';
  const hasTool = bento.some((k) => k.toLowerCase().includes('tool'));
  const photoChance = Math.min(
    0.95,
    PHOTO_RULES.baseChance +
      PHOTO_RULES.perBento * bento.length +
      (hasTool ? PHOTO_RULES.toolBonus : 0) +
      (viaList.length ? PHOTO_RULES.viaBonus : 0),
  );
  const encounterChance = ENCOUNTER_CHANCE[opts.style] || ENCOUNTER_CHANCE.fair;
  const detour = opts.choice === 'detour';

  const destName = route.names[route.names.length - 1];
  const events = [{
    t: 0,
    code: 'depart',
    cityId: ROUTE_HOME,
    label: '出发',
    detail: `背好便当，从家里出发去${destName}。`,
    val: 0,
  }];
  const photos = [];

  let clock = 0;
  let exhausted = 0;
  let shortcuts = 0;
  let encounters = 0;

  for (let i = 0; i < route.legs.length; i++) {
    const leg = route.legs[i];
    const toName = route.names[i + 1];
    const fromName = route.names[i];
    const city = cityById(leg.to);
    const span = WAY_MINUTES[leg.way] || [30, 45];
    let minutes = randInt(rng, span[0], span[1]);

    if (detour && shortcuts < 1 && rng() < SHORTCUT_CHANCE) {
      shortcuts++;
      const saved = randInt(rng, SHORTCUT_SAVE[0], SHORTCUT_SAVE[1]);
      minutes = Math.max(5, minutes - saved);
      events.push({
        t: clock,
        code: 'shortcut',
        cityId: leg.to,
        label: '抄近道',
        detail: `绕开大路，省了 ${saved} 分钟。`,
        val: saved,
      });
    }

    clock += minutes;
    events.push({
      t: clock,
      code: 'leg',
      cityId: leg.to,
      label: '在路上',
      detail: `${fromName} → ${toName}（${WAY_LABEL[leg.way] || '赶路'}）`,
      val: minutes,
    });

    const drain = randInt(rng, STAMINA_RULES.legCost[0], STAMINA_RULES.legCost[1]) + (wet ? STAMINA_RULES.badWeatherCost : 0);
    stamina = Math.max(0, stamina - drain);
    if (stamina <= 0) {
      const camp = exhausted >= 1;
      exhausted++;
      const recover = camp ? STAMINA_RULES.campRecover : STAMINA_RULES.restRecover;
      const restMin = camp ? STAMINA_RULES.campMinutes : STAMINA_RULES.restMinutes;
      clock += restMin;
      stamina = Math.min(STAMINA_RULES.base, stamina + recover);
      events.push({
        t: clock,
        code: camp ? 'camp' : 'rest',
        cityId: leg.to,
        label: camp ? '野外过夜' : '歇一会儿',
        detail: camp
          ? `天黑了，在${toName}找处避风的地方睡一觉。`
          : `走不动了，在${toName}坐下歇一会儿。`,
        val: recover,
      });
    }

    if (photos.length < PHOTO_RULES.max && rng() < photoChance) {
      const photo = makePhoto(rng, city, leg.to, toName, photos.length, tag);
      photos.push(photo);
      events.push({
        t: clock,
        code: 'photo',
        cityId: photo.cityId,
        label: '拍下照片',
        detail: photo.title,
        val: RARITY_INDEX[photo.rarity] || 1,
      });
    }

    if (encounters < ENCOUNTER_MAX && rng() < encounterChance) {
      encounters++;
      const who = city && city.npc ? city.npc.name : '本地人';
      events.push({
        t: clock,
        code: 'encounter',
        cityId: leg.to,
        label: '遇到人',
        detail: `${who}说了几句${toName}的事。`,
        val: encounters,
      });
    }
  }

  // 总时长收敛到 60–300；需要时按比例缩放事件时间（保持非降序）。
  const raw = clock;
  const totalMin = Math.max(ROUTE_TOTAL_MIN.min, Math.min(ROUTE_TOTAL_MIN.max, Math.round(raw)));
  if (raw > 0 && totalMin !== raw) {
    const k = totalMin / raw;
    let last = 0;
    for (const e of events) {
      const t = Math.round(e.t * k);
      e.t = t < last ? last : t;
      last = e.t;
    }
  }

  events.push({
    t: totalMin,
    code: 'arrive',
    cityId: dest,
    label: '到达',
    detail: `到${destName}了，走了 ${route.legs.length} 段路。`,
    val: totalMin,
  });

  const viaNames = viaList.map((id) => (cityById(id) || {}).name || id);
  return {
    ok: true,
    route,
    events,
    stamina,
    photos,
    weather,
    totalMin,
    journal: makeJournal({ destName, viaNames, legCount: route.legs.length, photoCount: photos.length }),
  };
}

/** 天气的中文名（给 UI 用；不参与计算）。 */
export function weatherLabel(weather) {
  return WEATHER_LABEL[weather] || WEATHER_LABEL.clear;
}
