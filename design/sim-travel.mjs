#!/usr/bin/env node
/**
 * design/sim-travel.mjs —— 旅行节奏模拟（设计工具，不进插件）
 *
 * 目的：改 core 之前先算账。按"一天操作一次"的真实节奏，模拟多日旅程 + 归来休息 +
 * 自发出行 + 硬闯失败，看 100 城要多久、失败率多少、猪在家的时间占比。
 *
 * 用法：node design/sim-travel.mjs [--days 365] [--rest 24] [--detour 0.25] [--self 0.08]
 */
import { CITY_LIST } from '../core/cities.js';

const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 0 && process.argv[i + 1] ? Number(process.argv[i + 1]) : d;
};

const DAYS = arg('days', 365);
const REST_H = arg('rest', 24);        // 归来休息（小时）
const DETOUR = arg('detour', 0.25);    // 顺路盖章概率
const SELF = arg('self', 0.08);        // 每天触发自发出行的概率

// —— 规则（与拟定的 S1 一致）——
const DAY_MS = 24 * 60 * 60 * 1000;
const TRIP_DAYS = { 1: 1, 2: 2, 3: 3, 4: 4 };
const FOOD_NEED = { 1: 1, 2: 2, 3: 2, 4: 3 };
const SLOT_CAP = { 1: 3, 2: 4, 3: 4, 4: 5 };
const ATTR_NEED = { 2: { insight: 18, vitality: 30 }, 3: { insight: 38, vitality: 65 }, 4: { insight: 65, vitality: 100 } };
// 原值 10/40/70 有死锁：T1+T2+T3 只有 60 座城，70 章永远达不到，40 座 T4 城永远开不了。
// 改成 8/28/50，给「顺路打卡」留缓冲，保证 100 城可达。
const STAMP_NEED = { 2: 8, 3: 28, 4: 50 };

const cityById = new Map(CITY_LIST.map((c) => [c.id, c]));
const difficultyOf = (c) => c.tier;
const tripDaysOf = (c) => TRIP_DAYS[c.tier] + (c.deep ? 1 : 0);
const foodNeedOf = (c) => FOOD_NEED[c.tier] + (c.deep ? 1 : 0);
const failChance = (hungry, tier) => (hungry <= 0 ? 0 : Math.min(0.75, 0.15 * hungry + 0.05 * (tier - 1)));

const s = {
  day: 0,
  stamps: 0,
  visited: new Set(),
  photos: 0,
  attrs: { insight: 0, knowledge: 0, craft: 0, vitality: 0 },
  tier: 1,
  status: 'home',      // home | away | rest
  until: 0,            // 当前状态结束的 day
  trip: null,
  food: 3,             // 干粮库存（食堂+院子，每天补 2）
  fails: 0,
  trips: 0,
  selfTrips: 0,
  awayDays: 0,
  restDays: 0,
  milestones: {},
  photoLog: [],
};

function refreshTier() {
  for (const n of [4, 3, 2]) {
    const need = ATTR_NEED[n];
    const ok = !need || (s.attrs.insight >= need.insight && s.attrs.vitality >= need.vitality);
    const stampOk = s.stamps >= STAMP_NEED[n];
    if (ok && stampOk) { s.tier = n; return; }
  }
  s.tier = 1;
}

function pickDestination() {
  const pool = CITY_LIST.filter((c) => c.tier <= s.tier && !s.visited.has(c.id));
  if (!pool.length) return null;
  // 想快点推进：优先能去的最难城市（盖章价值高），同难度按 tier 升序
  pool.sort((a, b) => (b.tier - a.tier) || (a.deep === b.deep ? 0 : a.deep ? -1 : 1));
  return pool[0];
}

function settle() {
  const t = s.trip;
  const city = cityById.get(t.cityId);
  if (!t.self) s.trips++;
  const fail = Math.random() < t.failChance;
  s.food += 2; // 每天补货
  if (fail) {
    s.fails++;
    s.attrs.insight = Math.max(0, s.attrs.insight - 1); // 失败也长见识，但这是"饿着回来"的代价
    return;
  }
  const gained = [city.id];
  if (Math.random() < DETOUR) {
    const near = CITY_LIST.filter((c) => c.continent === city.continent && c.id !== city.id && !s.visited.has(c.id) && c.tier <= s.tier);
    if (near.length) gained.push(near[Math.floor(Math.random() * near.length)].id);
  }
  for (const id of gained) {
    if (s.visited.has(id)) continue;
    s.visited.add(id);
    s.stamps++;
    s.attrs.insight += 3;            // 首访 +3
    s.attrs.insight += 1;            // 新卡 +1
    const style = Math.random();
    if (style < 0.34) s.attrs.vitality += 1;      // 赶路
    else if (style < 0.67) s.attrs.insight += 1;  // 闲逛
    else s.attrs.knowledge += 1;                  // 串门
    const key = [10, 40, 70, 100].find((k) => s.stamps >= k && !s.milestones[k]);
    if (key) s.milestones[key] = s.day;
    refreshTier();
  }
  const hungry = t.hungry;
  const n = Math.max(0, Math.round((3 + Math.random() * 2) - (hungry ? 2 : 0)));
  s.photos += n;
  s.photoLog.push(n);
}

function tick() {
  s.day++;
  if (s.status === 'away') s.awayDays++;
  else if (s.status === 'rest') s.restDays++;
  refreshTier();   // 层级是动态的：属性/章数一变就能解锁，不能等下一次拿城
  if (s.status === 'away' && s.day >= s.until) {
    settle();
    s.status = 'rest';
    s.until = s.day + Math.round(REST_H / 24);
    return;
  }
  if (s.status === 'rest' && s.day >= s.until) {
    s.status = 'home';
    return;
  }
  if (s.status !== 'home') return;
  // 在家的一天：做一轮专注 → 体力 +1（这是层级解锁的真实来源）
  s.attrs.vitality += 1;

  // 自发出行：低概率，且只在在家时
  if (Math.random() < SELF) {
    const pool = CITY_LIST.filter((x) => x.tier <= s.tier && !s.visited.has(x.id));
    const c = (pool.length ? pool : CITY_LIST.filter((x) => x.tier <= s.tier))[Math.floor(Math.random() * (pool.length || CITY_LIST.filter((x) => x.tier <= s.tier).length))];
    s.selfTrips++;
    s.trips--;  // 自发出行不计入"玩家安排的旅程"
    s.status = 'away';
    s.trip = { cityId: c.id, failChance: 0, hungry: 0, self: true };
    s.until = s.day + 1;
    return;
  }
  const dest = pickDestination();
  if (!dest) { s.status = 'home'; return; }
  const need = foodNeedOf(dest);
  const give = Math.min(need, s.food);
  s.food -= give;
  const hungry = need - give;
  s.trip = { cityId: dest.id, failChance: failChance(hungry, dest.tier), hungry };
  s.status = 'away';
  s.until = s.day + tripDaysOf(dest);
}

for (let i = 0; i < DAYS; i++) tick();

const pct = (x) => (x * 100).toFixed(0) + '%';
const avgPhotos = s.photoLog.length ? (s.photoLog.reduce((a, b) => a + b, 0) / s.photoLog.length).toFixed(2) : '0';
console.log(`模拟 ${DAYS} 天（休息 ${REST_H}h / 顺路 ${DETOUR} / 自发 ${SELF}）`);
console.log(`城市 ${s.stamps}/100   旅程 ${s.trips} 趟（自发出行 ${s.selfTrips}）   失败 ${s.fails}（${pct(s.trips ? s.fails / s.trips : 0)}）`);
console.log(`照片 ${s.photos}（每趟平均 ${avgPhotos}）`);
console.log(`属性 insight=${s.attrs.insight.toFixed(0)} knowledge=${s.attrs.knowledge.toFixed(0)} craft=${s.attrs.craft.toFixed(0)} vitality=${s.attrs.vitality.toFixed(0)}  旅行层级 T${s.tier}`);
console.log(`在状态占比：外出 ${pct(s.awayDays / DAYS)} / 休息 ${pct(s.restDays / DAYS)} / 在家 ${pct(1 - (s.awayDays + s.restDays) / DAYS)}`);
console.log('里程碑：' + Object.entries(s.milestones).map(([k, v]) => `${k} 城=第 ${v} 天`).join('  '));
const per = s.stamps ? (DAYS / s.stamps) : 0;
console.log(`按当前速度，集齐 100 城约需 ${Math.round(per * 100)} 天`);
