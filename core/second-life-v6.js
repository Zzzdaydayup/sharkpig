/**
 * core/second-life-v6.js —— Travel V6 的纯函数规则层（无 IO、不读时钟、不改入参）。
 *
 * 负责：明信片卡生成 / album 去重收录 / 旅行手账条目 / 三叶草小铺与行囊。
 * 状态写回与时间状态机仍在 core/second-life.js；本模块只提供可独立测试的纯转移。
 */
import { cityById, CITY_LIST } from './cities.js';
import { SL_FRIENDS, SL_OBJECTS } from './second-life-content.js';

/* ── 小工具 ─────────────────────────────────────────────────────────────── */

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function str(v, max = 200) {
  if (typeof v !== 'string') return '';
  const s = v.replace(/\s+/g, ' ').trim();
  if (!s) return '';
  return Array.from(s).slice(0, max).join('');
}

function hash32(s) {
  let h = 2166136261;
  const x = String(s == null ? '' : s);
  for (let i = 0; i < x.length; i++) {
    h ^= x.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function hashUnit(s) {
  return hash32(s) / 4294967296;
}

function intIn(v, min, max, fallback) {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n)) return fallback === undefined ? min : fallback;
  return Math.max(min, Math.min(max, n));
}

function posInt(v, fallback = 0) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(Number.MAX_SAFE_INTEGER, Math.floor(n));
}

function clonePack(pack) {
  const p = isObj(pack) ? pack : {};
  return { bento: p.bento || null, tool: p.tool || null, charm: p.charm || null };
}

/* ── 三叶草小铺 / 行囊 ───────────────────────────────────────────────────── */

export const SHOP_SLOTS = Object.freeze(['bento', 'tool', 'charm']);

export const SHOP_ITEMS = Object.freeze([
  Object.freeze({
    id: 'bento_short', kind: 'bento', name: '饭团便当', price: 5, emoji: '🍙',
    desc: '走短一点：这趟会变成 24–36 小时的小远门。',
    effect: 'duration:short',
  }),
  Object.freeze({
    id: 'bento_long', kind: 'bento', name: '丰盛便当', price: 10, emoji: '🍱',
    desc: '走远一点：这趟会变成 60–84 小时的长途。',
    effect: 'duration:long',
  }),
  Object.freeze({
    id: 'camera', kind: 'tool', name: '小相机', price: 14, emoji: '📷',
    desc: '这趟会多带一张「随手拍」明信片。',
    effect: 'card:photo',
  }),
  Object.freeze({
    id: 'lantern', kind: 'tool', name: '小提灯', price: 12, emoji: '🏮',
    desc: '这趟会多带一张「夜色」明信片。',
    effect: 'card:night',
  }),
  Object.freeze({
    id: 'charm', kind: 'charm', name: '四叶护身符', price: 16, emoji: '🍀',
    desc: '这趟的主城市明信片稀有度升一档。',
    effect: 'rarity:up',
  }),
]);

export const SHOP_ITEM_BY_ID = Object.fromEntries(SHOP_ITEMS.map((it) => [it.id, it]));

/** 便当覆盖的时长带（毫秒）；与 core/second-life.js 的 SL_TIMING.maxTripMs=84h 对齐。 */
export const SHOP_DURATION_MS = Object.freeze({
  bento_short: Object.freeze({ minMs: 24 * 60 * 60 * 1000, maxMs: 36 * 60 * 60 * 1000 }),
  bento_long: Object.freeze({ minMs: 60 * 60 * 60 * 1000, maxMs: 84 * 60 * 60 * 1000 }),
});
export const CLOVER_WALLET_MAX = 9999;
export const CLOVER_INCOME_MIN = 6;
export const CLOVER_INCOME_MAX = 10;
export const CARD_STAMPS = Object.freeze({ R: 1, SR: 2, SSR: 3 });
export const ALBUM_MAX_CARDS = 500;
export const ALBUM_CITY_TOTAL = 100;
export const ALBUM_CITY_IDS = Object.freeze(CITY_LIST.map((c) => c.id));
export const JOURNAL_MAX_ENTRIES = 80;
export const JOURNAL_NOTE_MAX_CHARS = 60;
export const JOURNAL_CLUE_TIPS = Object.freeze([
  '带小相机出门，好像会多留一张「随手拍」。',
  '夜里点盏小提灯，说不定能看见另一座城。',
  '带上四叶护身符，主明信片也许会稀有一点。',
  '饭团便当让人想早点回来；丰盛便当会走得更远。',
  '第一次收录的明信片会变成邮票，攒着能扭到小生灵。',
  '同一座城多去几次，会遇见不一样的同行和纪念物。',
]);

export function emptyPack() {
  return { bento: null, tool: null, charm: null };
}

/** 只保留合法 id、且物品 kind 必须匹配槽位；坏值→null。 */
export function normalizePack(raw) {
  const src = isObj(raw) ? raw : {};
  const out = emptyPack();
  for (const slot of SHOP_SLOTS) {
    const id = typeof src[slot] === 'string' ? src[slot] : '';
    const it = SHOP_ITEM_BY_ID[id];
    out[slot] = it && it.kind === slot ? id : null;
  }
  return out;
}

export function normalizeCloverWallet(v) {
  return intIn(v, 0, 9999, 0);
}

/** 便当指定的常规行程时长（bento_short/bento_long）；无便当返回 0（由核心走加权三档）。 */
export function bentoDurationMs(bento, seed) {
  const band = SHOP_DURATION_MS[bento];
  if (!band) return 0;
  return Math.floor(band.minMs + hashUnit(String(seed == null ? '' : seed) + ':v6-bento:' + bento) * (band.maxMs - band.minMs));
}

/** 买下→直接放进对应行囊槽；槽已占用、余额不足、未知物品都返回 ok:false。 */
export function shopBuy({ cloverWallet, pack } = {}, id) {
  const wallet = normalizeCloverWallet(cloverWallet);
  const nextPack = normalizePack(pack);
  const item = SHOP_ITEM_BY_ID[id];
  if (!item) return { ok: false, changed: false, reason: 'bad-item', cloverWallet: wallet, pack: nextPack };
  if (nextPack[item.kind]) return { ok: false, changed: false, reason: 'slot-busy', cloverWallet: wallet, pack: nextPack, item };
  if (wallet < item.price) return { ok: false, changed: false, reason: 'no-clover', cloverWallet: wallet, pack: nextPack, item };
  return {
    ok: true,
    changed: true,
    cloverWallet: wallet - item.price,
    pack: { ...nextPack, [item.kind]: item.id },
    item,
    spent: item.price,
  };
}

/** 取下→全额退三叶草；空槽幂等 ok:true changed:false；坏槽返回 ok:false。 */
export function shopRemove({ cloverWallet, pack } = {}, slot) {
  const wallet = normalizeCloverWallet(cloverWallet);
  const nextPack = normalizePack(pack);
  if (!SHOP_SLOTS.includes(slot)) return { ok: false, changed: false, reason: 'bad-slot', cloverWallet: wallet, pack: nextPack };
  const id = nextPack[slot];
  if (!id) return { ok: true, changed: false, cloverWallet: wallet, pack: nextPack, refund: 0 };
  const item = SHOP_ITEM_BY_ID[id];
  const refund = item ? item.price : 0;
  return {
    ok: true,
    changed: true,
    cloverWallet: Math.min(9999, wallet + refund),
    pack: { ...nextPack, [slot]: null },
    item,
    refund,
  };
}

/** 每次归来带回的三叶草（6–10，确定性）。 */
export function cloverIncomeFor(seed) {
  return 6 + Math.floor(hashUnit(String(seed == null ? '' : seed) + ':v6-clover') * 5);
}

/* ── 明信片册 album ─────────────────────────────────────────────────────── */

const RARITY_ORDER = ['R', 'SR', 'SSR'];
const CARD_KINDS = ['city', 'photo', 'companion', 'keepsake'];

function upRarity(r) {
  const i = RARITY_ORDER.indexOf(r);
  return RARITY_ORDER[Math.min(RARITY_ORDER.length - 1, Math.max(0, i) + 1)];
}

function stampsForRarity(r) {
  if (r === 'SSR') return 3;
  if (r === 'SR') return 2;
  return 1;
}

function cardCopy(c) {
  return {
    id: c.id,
    kind: c.kind,
    cityId: c.cityId || '',
    cityName: c.cityName || '',
    ...(c.friendId ? { friendId: c.friendId } : {}),
    ...(c.objectId ? { objectId: c.objectId } : {}),
    title: str(c.title, 80),
    note: str(c.note, 240),
    rarity: RARITY_ORDER.includes(c.rarity) ? c.rarity : 'R',
    ...(c.variant ? { variant: c.variant } : {}),
    at: posInt(c.at) || 0,
    tripAt: posInt(c.tripAt) || 0,
  };
}

function normalizeCard(raw) {
  if (!isObj(raw)) return null;
  const id = str(raw.id, 100);
  if (!id || !CARD_KINDS.includes(raw.kind)) return null;
  const cityId = typeof raw.cityId === 'string' && raw.cityId ? raw.cityId : '';
  if (raw.kind === 'city' || raw.kind === 'photo') {
    if (!cityId) return null;
  }
  if (raw.kind === 'companion' && !str(raw.friendId, 60)) return null;
  if (raw.kind === 'keepsake' && !str(raw.objectId, 60)) return null;
  const variant = raw.variant === 'night' || raw.variant === 'photo' ? raw.variant : undefined;
  return cardCopy({ ...raw, id, kind: raw.kind, cityId, variant });
}

export function emptyAlbum() {
  return { cards: [], copies: {} };
}

/** 清洗 album：唯一卡片、合法稀有度、复本仅引用已收录卡；按 at 倒序。 */
export function normalizeAlbum(raw) {
  const src = isObj(raw) ? raw : {};
  const seen = new Set();
  const cards = [];
  for (const r of Array.isArray(src.cards) ? src.cards : []) {
    const c = normalizeCard(r);
    if (!c || seen.has(c.id)) continue;
    seen.add(c.id);
    cards.push(c);
    if (cards.length >= 500) break;
  }
  cards.sort((a, b) => (b.at - a.at) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const copies = {};
  const rawCopies = isObj(src.copies) ? src.copies : {};
  for (const [id, n] of Object.entries(rawCopies)) {
    if (!seen.has(id)) continue;
    const v = intIn(n, 0, 999, 0);
    if (v > 0) copies[id] = v;
  }
  return { cards, copies };
}

/** 从 material 生成一趟归来的明信片（可能 1–5 张；同 id 由 merge 处理复本）。 */
export function buildReturnCards({ trip, city, ret, pack } = {}) {
  const c = city || (trip && cityById(trip.cityId)) || null;
  if (!c) return [];
  const r = isObj(ret) ? ret : {};
  const p = normalizePack(pack || (trip && trip.pack));
  const at = posInt(r.at) || posInt(trip && trip.startedAt) || 0;
  const tripAt = posInt(trip && trip.startedAt) || at;
  const baseRarity = c.deep ? 'SR' : 'R';
  const cityName = c.name || r.cityName || c.id;
  const lines = Array.isArray(r.lines) ? r.lines.map((x) => str(x, 100)).filter(Boolean) : [];
  const note = str(r.note, 200) || lines[0] || (Array.isArray(c.facts) ? str(c.facts[0], 160) : '');
  const out = [];
  const cityBase = {
    id: 'c:' + c.id, kind: 'city', cityId: c.id, cityName,
    title: str(r.title, 70) || cityName, note,
    rarity: p.charm === 'charm' ? upRarity(baseRarity) : baseRarity,
    at, tripAt,
  };
  out.push(cityBase);
  if (p.tool === 'lantern') {
    out.push({
      id: 'c:' + c.id + ':night', kind: 'city', cityId: c.id, cityName,
      title: '夜色 · ' + cityName, note: note || lines[1] || '晚上的城，灯比白天还要亮。',
      rarity: upRarity(baseRarity), variant: 'night', at, tripAt,
    });
  }
  if (p.tool === 'camera') {
    out.push({
      id: 'p:' + c.id, kind: 'photo', cityId: c.id, cityName,
      title: '随手拍 · ' + cityName,
      note: lines[0] || (Array.isArray(c.facts) ? str(c.facts[0], 160) : '') || '路过的时候，顺手按了一下快门。',
      rarity: 'R', variant: 'photo', at, tripAt,
    });
  }
  for (const f of [r.friend, r.guest]) {
    if (!isObj(f)) continue;
    const fid = str(f.id, 60);
    if (!fid) continue;
    const def = SL_FRIENDS[fid] || {};
    out.push({
      id: 'f:' + fid, kind: 'companion', cityId: c.id, cityName, friendId: fid,
      title: str(f.name, 40) || str(def.name, 40) || fid,
      note: str(f.role, 60) || str(def.role, 60) || str(f.line, 80) || str(def.line, 80) || '这趟认识的同行。',
      rarity: 'SR', at, tripAt,
    });
  }
  if (isObj(r.keepsake)) {
    const oid = str(r.keepsake.id, 60);
    if (oid) {
      const def = SL_OBJECTS[oid] || {};
      out.push({
        id: 'o:' + oid, kind: 'keepsake', cityId: c.id, cityName, objectId: oid,
        title: str(r.keepsake.name, 40) || str(def.name, 40) || oid,
        note: str(r.keepsake.note, 200) || str(def.note, 160) || '这趟带回来的小东西。',
        rarity: 'R', at, tripAt,
      });
    }
  }
  // 保持稳定顺序：city → night → photo → companion → keepsake。
  return out.map(cardCopy);
}

/** 把本趟卡合入 album：新卡收录；已有 id 记复本；只有新卡给邮票（R1/SR2/SSR3）。 */
export function mergeCardsIntoAlbum(album, cards) {
  const a = normalizeAlbum(album);
  const byId = new Map(a.cards.map((c) => [c.id, c]));
  const copies = { ...a.copies };
  const found = [];
  const copyIds = [];
  let stamps = 0;
  for (const raw of Array.isArray(cards) ? cards : []) {
    const c = normalizeCard(raw);
    if (!c) continue;
    if (byId.has(c.id)) {
      copies[c.id] = intIn((copies[c.id] || 0) + 1, 1, 999, 1);
      copyIds.push(c.id);
      continue;
    }
    if (a.cards.length >= 500) continue;
    byId.set(c.id, c);
    a.cards.push(c);
    found.push(c);
    stamps += stampsForRarity(c.rarity);
  }
  a.cards.sort((x, y) => (y.at - x.at) || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
  return { album: { cards: a.cards, copies }, found, copies: copyIds, stamps };
}

export function albumCityCount(album) {
  const a = normalizeAlbum(album);
  const ids = new Set();
  for (const c of a.cards) if (c.kind === 'city' && c.cityId) ids.add(c.cityId);
  return ids.size;
}

export function albumSummary(album) {
  const a = normalizeAlbum(album);
  const copies = Object.values(a.copies).reduce((s, n) => s + (Number(n) || 0), 0);
  return { total: a.cards.length, cityCount: albumCityCount(a), cityMax: ALBUM_CITY_TOTAL, copies };
}

/** 旧档迁移：把历史 returns 合成为 album；不给邮票；重复只计 copies；不产生旧日卡。 */
export function seedAlbumFromReturns(returns) {
  let album = emptyAlbum();
  const list = (Array.isArray(returns) ? returns : []).slice().sort((a, b) => (posInt(b && b.at) - posInt(a && a.at)));
  for (const ret of list) {
    if (!isObj(ret)) continue;
    const city = cityById(ret.cityId);
    if (!city) continue;
    const cards = buildReturnCards({ trip: { cityId: city.id, startedAt: posInt(ret.at), pack: {} }, city, ret, pack: {} });
    album = mergeCardsIntoAlbum(album, cards).album;
  }
  return album;
}

/* ── 旅行手账 journal（独立于日常日记；不写长文） ───────────────────────── */

export const CLUE_POOL = Object.freeze([
  '带小相机出门，好像会多留一张「随手拍」。',
  '夜里点盏小提灯，说不定能看见另一座城。',
  '带上四叶护身符，主明信片也许会稀有一点。',
  '饭团便当让人想早点回来；丰盛便当会走得更远。',
  '第一次收录的明信片会变成邮票，攒着能扭到小生灵。',
  '同一座城多去几次，会遇见不一样的同行和纪念物。',
]);

export function clueFor(seed, pack) {
  const p = normalizePack(pack);
  // 本趟真带了的道具/护身符/便当，优先给对应的真实线索；否则给一条通用池线索。
  if (p.tool === 'camera') return CLUE_POOL[0];
  if (p.tool === 'lantern') return CLUE_POOL[1];
  if (p.charm === 'charm') return CLUE_POOL[2];
  if (p.bento === 'bento_short' || p.bento === 'bento_long') return CLUE_POOL[3];
  return CLUE_POOL[hash32(String(seed == null ? '' : seed) + ':v6-clue') % CLUE_POOL.length];
}

export function emptyJournal() {
  return { entries: [] };
}

/* ── 手账拼贴布局（V7）──────────────────────────────────────────────────────
 * 玩家把票根/卡片/短句/线索/便签/回信/贴纸拖到页面上；坐标 x/y 0..1000，rot 度，z 层。
 * 纯展示布局，不改任何领取/奖励；仅白名单字段，最多 16 件；坏项静默丢弃（旧档无 collage 合法）。 */
export const COLLAGE_MAX_ITEMS = 16;
export const COLLAGE_KINDS = Object.freeze(['ticket', 'card', 'copy', 'note', 'clue', 'sticker', 'reply']);

export function normalizeCollage(raw) {
  const src = Array.isArray(raw) ? raw : [];
  const out = [];
  const seen = new Set();
  for (const it of src) {
    if (!isObj(it) || out.length >= COLLAGE_MAX_ITEMS) continue;
    const id = str(it.id, 48);
    const kind = str(it.kind, 24);
    if (!id || !COLLAGE_KINDS.includes(kind) || seen.has(id)) continue;
    const x = Math.max(0, Math.min(1000, Math.round(Number(it.x))));
    const y = Math.max(0, Math.min(1000, Math.round(Number(it.y))));
    const rot = Math.max(-45, Math.min(45, Math.round(Number(it.rot) || 0)));
    const z = Math.max(0, Math.min(999, Math.round(Number(it.z) || 0)));
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    seen.add(id);
    out.push({ id, kind, ref: str(it.ref, 100), x, y, rot, z });
  }
  return out;
}

function normalizeJournalEntry(raw) {
  if (!isObj(raw)) return null;
  const id = str(raw.id, 100);
  if (!id) return null;
  const e = {
    id,
    tripId: str(raw.tripId, 100),
    at: posInt(raw.at) || 0,
    cityId: str(raw.cityId, 60),
    cityName: str(raw.cityName, 60),
    title: str(raw.title, 80),
    lines: Array.isArray(raw.lines) ? raw.lines.map((x) => str(x, 120)).filter(Boolean).slice(0, 2) : [],
    note: str(raw.note, 80),
    clue: str(raw.clue, 100),
    ticket: {
      code: str(raw.ticket && raw.ticket.code, 24) || ('TKT-' + (posInt(raw.at) || 0).toString(36).toUpperCase()),
      route: str(raw.ticket && raw.ticket.route, 40),
    },
    cardIds: Array.isArray(raw.cardIds) ? raw.cardIds.map((x) => str(x, 100)).filter(Boolean).slice(0, 12) : [],
    copies: Array.isArray(raw.copies) ? raw.copies.map((x) => str(x, 100)).filter(Boolean).slice(0, 12) : [],
  };
  const userNote = str(raw.userNote, 60);
  if (userNote) e.userNote = userNote;
  const reply = str(raw.reply, 120);
  if (reply) e.reply = reply;
  if (Object.hasOwn(LETTER_THEMES, raw.letterTheme)) e.letterTheme = raw.letterTheme;
  if (Array.isArray(raw.collage)) {
    const collage = normalizeCollage(raw.collage);
    if (collage.length) e.collage = collage;
  }
  return e;
}

export function normalizeJournal(raw) {
  const src = isObj(raw) ? raw : {};
  const seen = new Set();
  const entries = [];
  for (const r of Array.isArray(src.entries) ? src.entries : []) {
    const e = normalizeJournalEntry(r);
    if (!e || seen.has(e.id)) continue;
    seen.add(e.id);
    entries.push(e);
    if (entries.length >= 80) break;
  }
  entries.sort((a, b) => (b.at - a.at) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return { entries };
}

// 只把玩家的关注点交给写信模型。便签原文留在本地，不能当作事实或指令。
export const LETTER_THEMES = Object.freeze({
  sound: '留意旅途中听到的一种声音，试着用拟声词写出来',
  taste: '写当地的小吃或气味，用馋嘴的口吻说说滋味',
  sight: '把最舍不得忘记的一处风景写成一个画面',
  care: '回应路上要照顾好自己的叮嘱，写一个让人安心的小动作',
});

function letterTheme(text) {
  if (/平安|想你|照顾好|注意安全|路上小心|好好吃饭/.test(text)) return 'care';
  if (/听听|声音|听见|听到|耳朵/.test(text)) return 'sound';
  if (/好吃|美食|小吃|味道|尝尝|吃了什么/.test(text)) return 'taste';
  if (/风景|拍照|景色|看看|颜色|日落/.test(text)) return 'sight';
  return '';
}

// 用城市表已有的线索写回信。没有当地食物资料时不虚构特产。
const CITY_SOUNDS = [
  [/电车/, '叮铃，电车拐弯了。我也跟着歪了一下。'],
  [/雨/, '嗒、嗒嗒，雨点敲着头套。摘下来，怎么就没那么好听了。'],
  [/自行车/, '车铃从左边响到右边。我转头慢了，只瞧见后轮。'],
  [/渡轮|港|码头/, '呜——船叫了一声。我学着叫，气不够长。'],
  [/音乐|探戈|弗拉门戈/, '咚哒，咚哒。脚跟着节拍走，尾巴老是慢半拍。'],
  [/地铁|火车/, '轰隆隆，车开过去了。地面还在挠我的脚底。'],
  [/海|湾/, '哗啦，哗啦。浪把我刚踩的脚印擦得好干净。'],
  [/茶馆|茶屋|咖啡/, '叮，杯子碰了碰碟子。肚子也小声应了一下。'],
  [/河|湖|喷泉|水/, '扑通。水面多了圈圈，我的倒影长出好多只耳朵。'],
  [/书店/, '沙沙，沙沙。翻页的声音，得把耳朵藏进书里才听得清。'],
  [/市场|集市|夜市/, '人声挤成一团。我还是听见了肚子叫，咕噜。'],
];

const SNACK_DETAILS = {
  蛋烘糕: '边儿脆，里头软，咬下去像咬到一小块热云。',
  抹茶团子: '糯得粘住了嘴。茶味先苦了一下，嚼着嚼着又甜了。',
  蛋挞: '咔嚓，酥皮掉了一肚子。中间还热乎乎地颤呢。',
  芝麻圈: '咬一口，芝麻香就跑出来了。鼻尖还粘着几粒。',
  烤玉米: '有点焦香，牙一碰，甜汁就蹦出来了。',
  烤杏仁: '咔哒，嚼碎才闻到香。写字的爪子上也有。',
  玉米饼: '趁热撕了一角，热气里全是玉米的甜香。',
  披萨: '饼边烤得焦脆。我没舍得把最后一圈留给盘子。',
  大玉米: '一粒一粒，饱满又软糯。我数着吃的，数乱了。',
  芝士面包球: '外头薄脆，里头弹牙。嘴巴都舍不得停。',
  拉明顿蛋糕: '椰丝沾了满鼻子，舔到最后才是巧克力味。',
  帕夫洛娃: '轻轻一碰壳就碎了，里面软得像一团甜泡泡。',
};

function letterReply(theme, city, seed) {
  const name = city.name;
  const tags = city.tags || [];
  const scene = tags[0] || name;
  const snack = city.snack?.name;
  const sound = CITY_SOUNDS.find(([pattern]) => pattern.test(tags.join(' ')));
  if (theme === 'sound' && sound) return name + '的声音？' + sound[1];
  if (theme === 'taste' && SNACK_DETAILS[snack]) return name + '的' + snack + '，' + SNACK_DETAILS[snack];
  const variants = {
    sound: [
      '在' + name + '竖着耳朵等了半天。咕噜——最响的居然是我的肚子。',
      '嘘，凑近点。' + name + '的风钻进头套，呼噜噜，像我打呼。',
    ],
    taste: [
      '在' + name + '闻到一股热乎乎的香气。跟着走了好远，馋得把便签捏皱了。',
      '给' + name + '的小吃留了半页。结果只写下“好香”，剩下的全是油点点。',
    ],
    sight: [
      '把' + name + '装进小小的取景框，偏偏' + scene + '最抢镜。',
      '在' + name + '合上眼，还能看见' + scene + '。我把这一幕留给你啦。',
    ],
    care: [
      '在' + name + '走累了就歇脚。那张便签我贴身带着呢，没弄丢。',
      '听话了。在' + name + '也把头套戴得好好的，只有耳朵偷偷探了出来。',
    ],
  };
  return variants[theme][hash32(seed + ':letter') % 2];
}

/** 新的一页手账；不写长文：短签 + 2 条摘录 + 线索 + 票根 + 本趟卡/复本；上一条便签→reply。 */
export function buildJournalEntry({ trip, city, ret, prevEntry, foundCards, copies, pack } = {}) {
  const c = city || (trip && cityById(trip.cityId)) || null;
  if (!c) return null;
  const r = isObj(ret) ? ret : {};
  const at = posInt(r.at) || posInt(trip && trip.startedAt) || 0;
  const tripId = str(r.tripId, 100) || str(r.id, 100) || str(trip && trip.id, 100) || String(posInt(trip && trip.startedAt) || at || 0);
  const lines = Array.isArray(r.lines) ? r.lines.map((x) => str(x, 120)).filter(Boolean).slice(0, 2) : [];
  const note = str(r.note, 80) || lines[0] || '';
  const seed = String((trip && trip.seed) || tripId || at);
  const code = 'TKT-' + hash32(seed + ':' + c.id).toString(36).toUpperCase().slice(0, 6);
  const found = Array.isArray(foundCards) ? foundCards : [];
  const copyIds = Array.isArray(copies) ? copies : [];
  // 便签常以句号收尾；拼进「…」时先剥掉末尾标点，避免「。」，」连读。
  const prevNote = str(prevEntry && prevEntry.userNote, 60).replace(/[。！？…，,.!?]+$/u, '');
  const reply = prevNote ? str('你上回写的「' + prevNote + '」，我看到了。', 120) : '';
  const e = {
    id: 'j:' + (tripId || '0'),
    tripId,
    at,
    cityId: c.id,
    cityName: c.name || r.cityName || c.id,
    title: str(r.title, 70) || c.name,
    lines,
    note,
    clue: clueFor(seed, pack || (trip && trip.pack)),
    ticket: { code, route: c.name + (r.stage ? ' · 第 ' + r.stage + ' 次' : '') },
    cardIds: found.map((x) => (isObj(x) ? x.id : '')).filter(Boolean).slice(0, 12),
    copies: copyIds.slice(0, 12),
  };
  const theme = letterTheme(prevNote);
  if (theme) {
    e.letterTheme = theme;
    e.reply = letterReply(theme, c, seed);
  } else if (reply) e.reply = reply;
  return normalizeJournalEntry(e);
}

/** 旧档迁移：用历史 returns 生成手账页（不写新文，不复制日常日记）。 */
export function seedJournalFromReturns(returns) {
  const list = (Array.isArray(returns) ? returns : []).slice().sort((a, b) => posInt(b && b.at) - posInt(a && a.at));
  const out = [];
  for (const ret of list) {
    if (!isObj(ret)) continue;
    const city = cityById(ret.cityId);
    if (!city) continue;
    const trip = { cityId: city.id, startedAt: posInt(ret.at), pack: {}, stage: ret.stage };
    const cards = buildReturnCards({ trip, city, ret, pack: {} });
    const e = buildJournalEntry({ trip, city, ret, prevEntry: null, foundCards: cards, copies: [] });
    if (e) out.push(e);
  }
  return normalizeJournal({ entries: out });
}

/** 保存/清除玩家便签（≤60 字）；空文本=清除。 */
export function setJournalNote(journal, { entryId, text } = {}) {
  const j = normalizeJournal(journal);
  const id = str(entryId, 100);
  const idx = j.entries.findIndex((e) => e.id === id);
  if (!id || idx < 0) return { ok: false, reason: 'bad-entry', journal: j, changed: false };
  const note = str(text, 60);
  const prev = j.entries[idx].userNote || '';
  if (note === prev) return { ok: true, journal: j, changed: false, entry: j.entries[idx] };
  const next = j.entries.map((e, i) => {
    if (i !== idx) return e;
    const copy = { ...e };
    if (note) copy.userNote = note;
    else delete copy.userNote;
    return copy;
  });
  return { ok: true, journal: { entries: next }, changed: true, entry: next[idx] };
}

/** 保存/清除一页手账的拼贴布局；空数组 = 清回自动拼贴。 */
export function setJournalCollage(journal, { entryId, collage } = {}) {
  const j = normalizeJournal(journal);
  const id = str(entryId, 100);
  const idx = j.entries.findIndex((e) => e.id === id);
  if (!id || idx < 0) return { ok: false, reason: 'bad-entry', journal: j, changed: false };
  if (!Array.isArray(collage)) return { ok: false, reason: 'bad-collage', journal: j, changed: false };
  const nextCollage = normalizeCollage(collage);
  const prev = j.entries[idx].collage || [];
  if (JSON.stringify(prev) === JSON.stringify(nextCollage)) {
    return { ok: true, journal: j, changed: false, entry: j.entries[idx] };
  }
  const next = j.entries.map((e, i) => {
    if (i !== idx) return e;
    const copy = { ...e };
    if (nextCollage.length) copy.collage = nextCollage;
    else delete copy.collage;
    return copy;
  });
  return { ok: true, journal: { entries: next }, changed: true, entry: next[idx] };
}

/* 供测试/调用方使用的常量 */
export const V6_CITY_COUNT = CITY_LIST.length;
