#!/usr/bin/env node
/**
 * 第二季「小窝与远行」设计验证原型（只用于设计，不进插件运行时）
 *
 * 目的：在写 core/trip.js、core/habits.js、core/room.js 之前，先把四个数字问题跑出来：
 *   1) 90 天里「带饭出门」能不能把 91 份玉米这种溢出库存吃掉，又不把人饿死；
 *   2) 36 张明信片 + 18 件纪念品的收集节奏，会不会一周刷完或三个月见不到头；
 *   3) 每日一猜的「猜对率」落在多少才既有趣又不吓人；
 *   4) 屋子里的物件在 30 / 60 / 90 天各长到多少，会不会第一周就摆满。
 *
 * 所有随机都固定种子；同一天、同样选择、同样历史，结果可复现。
 * 2026-12-11：目的地改为真实城市（见 docs/WORLD-TOUR-2026-12-11.md）；
 * 本文件里的旧虚构地名只保留作历史模拟，不再代表最终内容。
 * 用法：node design/season2-proto.mjs
 */

// ---------------------------------------------------------------- 随机
function hash32(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (arr, rng) => arr[Math.min(arr.length - 1, Math.floor(rng() * arr.length))];

// ---------------------------------------------------------------- 数据
const FOODS = {
  'snack.corn': { kind: 'snack', rarity: 'rare' },
  'snack.jianbing': { kind: 'snack', rarity: 'epic' },
  'snack.noodle': { kind: 'snack', rarity: 'common' },
  'snack.chips': { kind: 'snack', rarity: 'rare' },
  'snack.rice': { kind: 'snack', rarity: 'legendary' },
  'snack.chicken': { kind: 'snack', rarity: 'legendary' },
  'snack.hotpot': { kind: 'snack', rarity: 'legendary' },
  'drink.water': { kind: 'drink', rarity: 'common' },
  'drink.tea': { kind: 'drink', rarity: 'epic' },
  'drink.mangopomelo': { kind: 'drink', rarity: 'rare' },
  'drink.chagee': { kind: 'drink', rarity: 'epic' },
  'drink.luckin': { kind: 'drink', rarity: 'common' },
};
const KEYS = Object.keys(FOODS);
const RARITY = ['common', 'rare', 'epic', 'legendary'];
const RARITY_W = { legendary: 2, epic: 12, rare: 30, common: 56 };

const DESTS = [
  { id: 'chengdu', name: '成都', tag: '清' },
  { id: 'lisbon', name: '里斯本', tag: '咸' },
  { id: 'mexicocity', name: '墨西哥城', tag: '闹' },
  { id: 'capetown', name: '开普敦', tag: '冷' },
  { id: 'lima', name: '利马', tag: '绿' },
  { id: 'melbourne', name: '墨尔本', tag: '暖' },
];

// 30 张基础明信片：6 目的地 × 5；再加 6 张冬季限定 = 36
const POSTCARDS = [];
for (const d of DESTS) for (let i = 1; i <= 5; i++) POSTCARDS.push(d.id + '-' + i);
for (const d of DESTS) POSTCARDS.push(d.id + '-winter');

// 18 件纪念品：按目的地明信片数 / 总明信片数 / 出行次数解锁
const SOUVENIRS = [];
for (const d of DESTS) {
  SOUVENIRS.push({ id: d.id + '-a', kind: 'dest', dest: d.id, need: 2 });
  SOUVENIRS.push({ id: d.id + '-b', kind: 'dest', dest: d.id, need: 3 });
  SOUVENIRS.push({ id: d.id + '-c', kind: 'dest', dest: d.id, need: 5 });
}
SOUVENIRS.push({ id: 'total-8', kind: 'total', need: 8 });
SOUVENIRS.push({ id: 'total-16', kind: 'total', need: 16 });
SOUVENIRS.push({ id: 'total-24', kind: 'total', need: 24 });
SOUVENIRS.push({ id: 'total-30', kind: 'total', need: 30 });
// 18 + 4 = 22；删掉 4 件，保留 18（6 目的地 × 3 = 18，总件作为额外展示，不计入 18）
const SOUVENIRS_18 = SOUVENIRS.filter((s) => s.kind === 'dest').slice(0, 18);

// 食谱：9 道；每道 2~3 种食材。这里只用于验证"每周能学会一道"的节奏。
const RECIPES = [
  { id: 'r1', need: ['snack.corn', 'drink.tea'] },
  { id: 'r2', need: ['snack.noodle', 'snack.chips'] },
  { id: 'r3', need: ['snack.rice', 'snack.chicken'] },
  { id: 'r4', need: ['snack.hotpot', 'drink.water'] },
  { id: 'r5', need: ['drink.chagee', 'drink.mangopomelo'] },
  { id: 'r6', need: ['snack.jianbing', 'drink.luckin'] },
  { id: 'r7', need: ['snack.corn', 'snack.chips', 'drink.water'] },
  { id: 'r8', need: ['snack.rice', 'snack.hotpot', 'drink.tea'] },
  { id: 'r9', need: ['snack.chicken', 'snack.jianbing', 'drink.chagee'] },
];

const START_INV = {
  'snack.corn': 91, 'snack.jianbing': 2, 'snack.noodle': 4, 'snack.chips': 2,
  'snack.hotpot': 3, 'drink.water': 5, 'drink.mangopomelo': 2, 'drink.chagee': 8,
  'drink.tea': 5, 'snack.rice': 0, 'snack.chicken': 0, 'drink.luckin': 0,
};

// ---------------------------------------------------------------- 工具
function rollRarity(rng) {
  const x = rng() * 100;
  let acc = 0;
  for (const r of ['legendary', 'epic', 'rare']) {
    acc += RARITY_W[r];
    if (x < acc) return r;
  }
  return 'common';
}
function rollFood(rng, rarity) {
  const pool = KEYS.filter((k) => FOODS[k].rarity === rarity);
  return pool.length ? pick(pool, rng) : pick(KEYS, rng);
}
function consume(inv, key, n = 1) {
  inv[key] = Math.max(0, (inv[key] || 0) - n);
  if (inv[key] === 0) delete inv[key];
}
function grant(inv, key, n = 1) {
  inv[key] = Math.min(99, (inv[key] || 0) + n);
}
function totalFood(inv) {
  return Object.values(inv).reduce((a, b) => a + b, 0);
}
function mostAbundant(inv, kind) {
  return Object.entries(inv)
    .filter(([k, n]) => n > 0 && (!kind || FOODS[k].kind === kind))
    .sort((a, b) => b[1] - a[1])[0]?.[0] || '';
}

// ---------------------------------------------------------------- 主模拟
function simulate(days = 90) {
  const start = new Date(2026, 11, 1); // 2026-12-01，冬季
  const rng = mulberry32(20261202);

  // 每天的行为：工作日更可能专注、更可能离开；周末更少
  const inv = { ...START_INV };
  const owned = new Set();
  const dup = { n: 0, stamps: 0 };
  const souvenirs = new Set();
  const recipes = new Set();
  const trips = [];
  const guesses = [];
  const marks = new Set();
  let feedTotal = 0;
  let foodIn = 0;
  let foodOut = 0;
  let packDays = 0;
  let tripDays = 0;
  let duplicatesWithoutNew = 0;

  const destSeen = Object.fromEntries(DESTS.map((d) => [d.id, 0]));

  for (let i = 0; i < days; i++) {
    const d = new Date(start.getTime() + i * 86400000);
    const weekday = d.getDay();
    const isWeekend = weekday === 0 || weekday === 6;
    const dayKey = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    marks.add(dayKey);

    // —— 当天的专注轮数（工作日 0~4，周末 0~2）——
    const rounds = isWeekend
      ? (rng() < 0.35 ? 1 + Math.floor(rng() * 2) : 0)
      : Math.floor(rng() * 3.2) + (rng() < 0.55 ? 1 : 0);
    for (let r = 0; r < rounds; r++) {
      const key = rollFood(rng, rollRarity(rng));
      grant(inv, key);
      foodIn++;
    }
    // —— 饭点转盘：每天最多 2 张票，按 60% 用掉 ——
    const wheels = rng() < 0.6 ? 2 : 1;
    for (let w = 0; w < wheels; w++) {
      const key = rollFood(rng, rollRarity(rng));
      grant(inv, key);
      foodIn++;
    }

    // —— 喂食：每天 2~3 口（按每天掉 96 点、每口 30 点校准）；50% 优先吃最富余的 ——
    const feedN = 2 + (rng() < 0.5 ? 1 : 0);
    for (let f = 0; f < feedN; f++) {
      let key = '';
      if (rng() < 0.5) key = mostAbundant(inv);
      if (!key) {
        const ownedKeys = Object.keys(inv).filter((k) => inv[k] > 0);
        if (ownedKeys.length) key = pick(ownedKeys, rng);
      }
      if (!key) break;
      consume(inv, key);
      feedTotal++;
      foodOut++;
    }

    // —— 出门：50% 有 >=45 分钟的离开（约 3.5 次/周）；有饭可带就带（90%）——
    const goesOut = rng() < 0.5;
    if (goesOut) {
      const hasPack = rng() < 0.9 && totalFood(inv) >= 2;
      // 便当：一份主食 + 一份饮料（没有饮料就只带主食）
      let main = '';
      if (hasPack) {
        main = mostAbundant(inv, 'snack') || mostAbundant(inv);
        if (main) consume(inv, main);
        const drink = mostAbundant(inv, 'drink');
        if (hasPack && drink) consume(inv, drink);
        if (main) packDays++;
      }
      // 目的地：当天三选一（这里用日期种子）
      const dr = mulberry32(hash32('spg-trip:' + dayKey));
      const dayDests = [pick(DESTS, dr), pick(DESTS, dr), pick(DESTS, dr)];
      const dest = dayDests[Math.floor(rng() * dayDests.length)];
      destSeen[dest.id]++;

      // 归来：1 份食材（最高史诗，绝不传说）+ 1 张明信片
      const back = rollFood(rng, hasPack && rng() < 0.18 ? 'epic' : 'rare');
      grant(inv, back);
      foodIn++;
      const pool = POSTCARDS.filter((id) => !owned.has(id));
      if (pool.length) {
        const id = pick(pool, rng);
        owned.add(id);
        duplicatesWithoutNew = 0;
      } else {
        dup.n++;
        dup.stamps++;
        duplicatesWithoutNew++;
        // 保底：连续 5 次重复后，若还有未拥有的（这里没有），强制新；已全满则给邮票
      }
      trips.push({ day: dayKey, dest: dest.id, packed: !!main, card: pool.length });
      tripDays++;
    }

    // —— 纪念品：按目的地明信片数 / 总数解锁 ——
    for (const s of SOUVENIRS_18) {
      if (souvenirs.has(s.id)) continue;
      if (s.kind === 'dest') {
        const n = [...owned].filter((id) => id.startsWith(s.dest + '-')).length;
        if (n >= s.need) souvenirs.add(s.id);
      }
    }

    // —— 食谱：每周学会一道（只要食材够）——
    if (i % 7 === 0) {
      const r = RECIPES.find((x) => !recipes.has(x.id) && x.need.every((k) => (inv[k] || 0) > 0));
      if (r) {
        for (const k of r.need) consume(inv, k);
        recipes.add(r.id);
      }
    }

    // —— 每日一猜：工作日猜"会跑两轮"，周末猜"不会跑两轮" ——
    // 真实行为按上面 rounds 生成：工作日平均 2.2 轮，周末平均 0.9 轮
    const guessYes = !isWeekend;
    const truthYes = rounds >= 2;
    const abstain = isWeekend && rng() < 0.25; // 周末没把握时弃权
    if (!abstain) guesses.push({ day: dayKey, kind: guessYes ? 'weekday-2rounds' : 'weekend-rest', correct: guessYes === truthYes });
  }

  const guessTotal = guesses.length;
  const guessHit = guesses.filter((g) => g.correct).length;
  const rooms = {
    d30: roomObjects(30, owned, souvenirs, recipes),
    d60: roomObjects(60, owned, souvenirs, recipes),
    d90: roomObjects(90, owned, souvenirs, recipes),
  };

  return {
    days, inv, owned: [...owned], dup, souvenirs: [...souvenirs], recipes: [...recipes],
    trips, guessTotal, guessHit, marks: marks.size, rooms,
    feedTotal, foodIn, foodOut, packDays, tripDays, destSeen,
    avgRounds: (foodIn - tripDays) / days,
  };
}

function roomObjects(days, owned, souvenirs, recipes) {
  // 房间可见物件：明信片墙只常驻最新 6 张（其余进手账）；纪念品架上 6；食谱书页 9；日历 1；门牌 1；
  // 一起住满 7/30/60/90 天各长出一件"屋子自己的东西"（植物、地毯、窗边垫、猫）
  const postcards = Math.min(6, owned.size);
  const shelf = Math.min(6, souvenirs.size);
  const book = Math.min(9, recipes.size);
  const calendar = 1;
  const door = 1;
  const upgrades = [7, 30, 60, 90].filter((d) => days >= d).length;
  return { total: postcards + shelf + book + calendar + door + upgrades, postcards, shelf, book, calendar, door, upgrades };
}

// 第 N 张新明信片是在第几天拿到的
function milestones(trips, total) {
  const seen = new Set();
  const out = [];
  let i = 0;
  for (const t of trips) {
    if (t.card === 0) continue;
    i++;
    if (i === 12 || i === 24 || i === 36) out.push({ n: i, day: t.day });
    if (i >= total) break;
  }
  return out;
}

const r = simulate(90);
console.log('== 90 天模拟：带饭出门 / 明信片 / 纪念品 / 每日一猜 ==');
console.log('');
console.log('食材：进 ' + r.foodIn + ' 份，出 ' + r.foodOut + ' 份（含便当），期末库存 ' + totalFood(r.inv) + ' 份');
console.log('玉米：91 → ' + (r.inv['snack.corn'] || 0) + ' 份');
console.log('出行：' + r.tripDays + ' 天，带了便当 ' + r.packDays + ' 天（' + Math.round(r.packDays / Math.max(1, r.tripDays) * 100) + '%）');
console.log('全程喂食 ' + r.feedTotal + ' 次，平均每日 ' + (r.feedTotal / r.days).toFixed(1) + ' 口');
console.log('');
console.log('明信片：' + r.owned.length + '/36 已拥有；重复 ' + r.dup.n + ' 次，邮票 ' + r.dup.stamps + ' 张');
for (const m of milestones(r.trips, r.owned.length)) {
  console.log('  第 ' + m.n + ' 张新明信片：' + m.day);
}
console.log('纪念品：' + r.souvenirs.length + '/18');
console.log('食谱：' + r.recipes.length + '/9');
console.log('');
console.log('目的地到访：' + DESTS.map((d) => d.name + ' ' + r.destSeen[d.id]).join(' · '));
console.log('每日一猜：' + r.guessHit + '/' + r.guessTotal + ' 猜对（' + Math.round(r.guessHit / Math.max(1, r.guessTotal) * 100) + '%）');
console.log('');
console.log('房间物件：30 天 ' + r.rooms.d30.total + ' 件 / 60 天 ' + r.rooms.d60.total + ' 件 / 90 天 ' + r.rooms.d90.total + ' 件');
console.log('  30 天明细：明信片 ' + r.rooms.d30.postcards + ' · 纪念品 ' + r.rooms.d30.shelf + ' · 食谱 ' + r.rooms.d30.book + ' · 屋子 ' + r.rooms.d30.upgrades);
console.log('  60 天明细：明信片 ' + r.rooms.d60.postcards + ' · 纪念品 ' + r.rooms.d60.shelf + ' · 食谱 ' + r.rooms.d60.book + ' · 屋子 ' + r.rooms.d60.upgrades);
console.log('  90 天明细：明信片 ' + r.rooms.d90.postcards + ' · 纪念品 ' + r.rooms.d90.shelf + ' · 食谱 ' + r.rooms.d90.book + ' · 屋子 ' + r.rooms.d90.upgrades);
console.log('');
console.log('前 12 天出行与收获：');
for (const t of r.trips.slice(0, 12)) {
  const d = DESTS.find((x) => x.id === t.dest);
  console.log('  ' + t.day + '  ' + d.name + (t.packed ? '  带饭' : '  空手') + '  新明信片 ' + t.card);
}
