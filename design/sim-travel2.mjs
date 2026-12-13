#!/usr/bin/env node
/**
 * design/sim-travel2.mjs —— 用**真实规则模块**跑旅行节奏模拟（设计工具，不进插件）
 *
 * 和 `sim-travel.mjs` 的区别：那份是原型（数值写死在脚本里），这份直接 import
 * `core/travel-plan.js`，所以"模拟用的数值"和"游戏用的数值"是同一个来源，不会漂移。
 *
 * 模拟口径（尽量贴近真实玩）：
 *   - 一天一次操作；在家且不在休息时才可能出发
 *   - 出发前按"能带多少带多少"装干粮（食堂 + 院子），带不够就硬闯
 *   - 每趟归来后休息 TRIP_RULES.restMs（1 天）
 *   - 每次回到家的那一天做一轮专注：体力 +1（这是解锁层级的主要来源）
 *   - 属性按真实规则：首访 +3 insight、新卡 +1 insight、风格随机 +1
 *
 * 用法：node design/sim-travel2.mjs [--days 540] [--detour 0.25] [--self 0.08] [--seed s1]
 */
import { CITY_LIST } from '../core/cities.js';
import {
  TRIP_RULES, planTrip, failChanceOf, rollFail, autoPickDestination, tripDaysOf,
} from '../core/travel-plan.js';

const arg = (n, d) => {
  const i = process.argv.indexOf('--' + n);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : d;
};
const DAYS = Number(arg('days', 540));
const DETOUR = Number(arg('detour', 0.25));
const SELF = Number(arg('self', 0.08));
const SEED = String(arg('seed', 'sim'));

const DAY_MS = 24 * 60 * 60 * 1000;
// 与 core/attributes.js 的 TRAVEL_TIERS 一致（门槛已按死锁修正为 8/28/50）
const STAMP_GATE = { 2: 8, 3: 28, 4: 50 };
const ATTR_GATE = { 2: { insight: 18, vitality: 30 }, 3: { insight: 38, vitality: 65 }, 4: { insight: 65, vitality: 100 } };

const cityById = new Map(CITY_LIST.map((c) => [c.id, c]));
const seen = new Set();
const attrs = { insight: 0, knowledge: 0, craft: 0, vitality: 0 };
let stamps = 0;
let tier = 1;
let day = 0;
let status = 'home';       // home | away | rest
let until = 0;
let trip = null;
let food = 4;              // 干粮库存（食堂 + 院子，粗略按每天补 2 份）
const stat = {
  trips: 0, selfTrips: 0, fails: 0, hungryTrips: 0, photos: 0,
  awayDays: 0, restDays: 0, milestones: {}, photoCounts: [],
};

const pct = (x) => (x * 100).toFixed(0) + '%';

function refreshTier() {
  for (const n of [4, 3, 2]) {
    const need = ATTR_GATE[n];
    const okAttr = !need || (attrs.insight >= need.insight && attrs.vitality >= need.vitality);
    if (okAttr && stamps >= STAMP_GATE[n]) { tier = n; return; }
  }
  tier = 1;
}

function pickDestination() {
  const pool = CITY_LIST.filter((c) => c.tier <= tier && !seen.has(c.id));
  if (!pool.length) return null;
  // 玩家策略：优先能去的最高难度（盖章价值最大），同难度优先深度城
  pool.sort((a, b) => (b.tier - a.tier) || (a.id < b.id ? -1 : 1) || (a.deep === b.deep ? 0 : a.deep ? -1 : 1));
  return pool[0];
}

function addCity(id) {
  if (seen.has(id)) return false;
  seen.add(id);
  stamps++;
  attrs.insight += 3;   // 首访
  attrs.insight += 1;   // 新卡
  const r = Number((rollFail(SEED + ':style:' + id, 0.667) ? 1 : 0));
  if (r) attrs.vitality += 1; else attrs.knowledge += 1;
  const key = [10, 40, 70, 100].find((k) => stamps >= k && !stat.milestones[k]);
  if (key) stat.milestones[key] = day;
  refreshTier();
  return true;
}

function settle() {
  const city = cityById.get(trip.cityId);
  if (!trip.self) stat.trips++;
  const failed = rollFail(SEED + ':fail:' + trip.cityId + ':' + trip.leftDay, trip.failChance);
  food = Math.min(6, food + 2);
  if (failed) {
    stat.fails++;
    return;   // 白跑：不盖章、不加属性
  }
  addCity(city.id);
  // 顺路打卡：同洲、已解锁、没去过的城
  if (rollFail(SEED + ':detour:' + city.id + ':' + trip.leftDay, DETOUR)) {
    const near = CITY_LIST.filter((c) => c.continent === city.continent && c.id !== city.id && c.tier <= tier && !seen.has(c.id));
    if (near.length) addCity(near[Math.floor(Number(rollFail(SEED + ':near:' + city.id, 0.999)) * 0 + near.length * 0.5) % near.length].id);
  }
  const base = trip.hungry > 0 ? 2 : 4;
  const n = Math.max(0, base - (trip.hungry > 0 ? 2 : 0));
  stat.photos += n;
  stat.photoCounts.push(n);
}

for (let i = 0; i < DAYS; i++) {
  day++;
  if (status === 'away') stat.awayDays++;
  else if (status === 'rest') stat.restDays++;
  refreshTier();

  if (status === 'away' && day >= until) {
    settle();
    status = 'rest';
    until = day + Math.ceil(TRIP_RULES.restMs / DAY_MS);
    continue;
  }
  if (status === 'rest') {
    if (day >= until) status = 'home';
    continue;
  }
  // 还在路上/还在休息：这一天什么也不做（否则会重复出发、把在途旅程覆盖掉）
  if (status !== 'home') continue;

  // 在家：专注一轮 → 体力 +1
  attrs.vitality += 1;

  // 自发出行（低概率；这里只模拟"它在 idle 时自己走了"的总体频率）
  if (rollFail(SEED + ':self:' + day, SELF)) {
    const id = autoPickDestination({ cities: CITY_LIST, tier, seen, seed: SEED + ':auto:' + day });
    if (id) {
      stat.selfTrips++;
      trip = { cityId: id, self: true, hungry: 0, failChance: 0, leftDay: day };
      status = 'away';
      until = day + 1;
      continue;
    }
  }

  const dest = pickDestination();
  if (!dest) { status = 'home'; continue; }
  const need = planTrip({ city: dest, slots: [], tier }).foodNeed;
  const give = Math.min(need, food);
  food -= give;
  const slots = Array.from({ length: give }, () => 'rice.bowl');
  const plan = planTrip({ city: dest, slots, tier });
  if (plan.hungry > 0) stat.hungryTrips++;
  trip = { cityId: dest.id, self: false, hungry: plan.hungry, failChance: plan.failChance, leftDay: day };
  status = 'away';
  until = day + tripDaysOf(dest);
}

const total = stat.trips + stat.selfTrips;
const avgPhotos = stat.photoCounts.length ? (stat.photoCounts.reduce((a, b) => a + b, 0) / stat.photoCounts.length).toFixed(2) : '0';
console.log(`真实模块模拟 ${DAYS} 天（seed=${SEED}，顺路 ${pct(DETOUR)}，自发 ${pct(SELF)}）`);
console.log(`城市 ${stamps}/100   玩家旅程 ${stat.trips}   自发出行 ${stat.selfTrips}（合计 ${total}）`);
console.log(`失败 ${stat.fails}（${pct(total ? stat.fails / total : 0)}）   硬闯 ${stat.hungryTrips}   照片 ${stat.photos}（均 ${avgPhotos}）`);
console.log(`属性 insight=${attrs.insight} knowledge=${attrs.knowledge} vitality=${attrs.vitality}   层级 T${tier}`);
console.log(`在状态：外出 ${pct(stat.awayDays / DAYS)} / 休息 ${pct(stat.restDays / DAYS)} / 在家 ${pct(1 - (stat.awayDays + stat.restDays) / DAYS)}`);
console.log('里程碑：' + Object.entries(stat.milestones).map(([k, v]) => `${k} 城=第 ${v} 天`).join('  '));
