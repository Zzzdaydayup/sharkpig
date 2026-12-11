#!/usr/bin/env node
/**
 * 「旅行青蛙化 + 属性系统」90 天节奏验证（只用于设计，不进插件运行时）
 *
 * 目的：先回答三个数字问题，再写文档：
 *   1) 四条属性（见识/知识/手艺/体力）在 90 天内长到什么级别，会不会一周就满；
 *   2) 六个目的地分别在什么时候解锁，会不会前一个月只有三个地方；
 *   3) 36 张明信片 / 18 件纪念品 / 称号，能不能撑住 90 天的"想再走一趟"。
 *
 * 用法：node design/progression-proto.mjs
 * 固定种子；模拟的是"一个正常作息的玩家"，不是线上统计。
 */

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
const dayKey = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

// ---------------------------------------------------------------- 参数
// 每个属性单独一套阈值：L1 快、L5 慢；120 天模拟里大多能到 L4，L5 是长线
const THRESH = {
  insight: [6, 18, 38, 65, 90],
  knowledge: [8, 24, 55, 100, 160],
  craft: [5, 14, 28, 42, 55],
  vitality: [10, 30, 65, 100, 125],
};
const LEVEL_NAMES = {
  insight: ['井底之蛙', '认得路', '看得远', '见过世面', '走南闯北', '行万里路'],
  knowledge: ['一问三不知', '记名字', '记见闻', '半个先生', '有学问', '活字典'],
  craft: ['只会泡面', '会热饭', '能炒两个菜', '食堂主厨', '私房菜', '食神'],
  vitality: ['走两步就喘', '能逛半天', '走不累', '翻山越岭', '铁打的身体', '不知疲倦'],
};
const ATTR_LABEL = { insight: '见识', knowledge: '知识', craft: '手艺', vitality: '体力' };

const DESTS = [
  { id: 'chengdu', name: '成都', gate: null },
  { id: 'lisbon', name: '里斯本', gate: null },
  { id: 'mexicocity', name: '墨西哥城', gate: null },
  { id: 'capetown', name: '开普敦', gate: { insight: 2, vitality: 2 } },
  { id: 'lima', name: '利马', gate: { insight: 2, craft: 3 } },
  { id: 'melbourne', name: '墨尔本', gate: { insight: 3, knowledge: 4 } },
];

// 36 张明信片：6 目的地 × 5 + 冬季 6
const POSTCARDS = [];
for (const d of DESTS) for (let i = 1; i <= 5; i++) POSTCARDS.push(d.id + '-' + i);
for (const d of DESTS) POSTCARDS.push(d.id + '-season');

const SOUVENIRS = [];
for (const d of DESTS) {
  SOUVENIRS.push({ id: d.id + '-a', dest: d.id, need: 2 });
  SOUVENIRS.push({ id: d.id + '-b', dest: d.id, need: 3 });
  SOUVENIRS.push({ id: d.id + '-c', dest: d.id, need: 5 });
}

// ---------------------------------------------------------------- 属性
function makeAttrs() {
  return { insight: 0, knowledge: 0, craft: 0, vitality: 0 };
}
function levelOf(points, key) {
  let lv = 0;
  for (const t of (THRESH[key] || [])) if (points >= t) lv++;
  return lv;
}
function add(attrs, key, n) {
  attrs[key] = Math.max(0, attrs[key] + n);
}
function nextNeed(points, key) {
  for (const t of (THRESH[key] || [])) if (points < t) return t - points;
  return 0;
}

// ---------------------------------------------------------------- 主模拟
function simulate(days = 120) {
  const start = new Date(2026, 11, 1);
  const rng = mulberry32(20261203);
  const attrs = makeAttrs();
  const levelDays = { insight: [], knowledge: [], craft: [], vitality: [] };
  const destUnlock = {};
  const owned = new Set();
  const cardDays = [];
  const souvenirs = new Set();
  const pagesDone = new Set();
  const titles = [];
  const trips = [];
  const visited = new Set();
  let dayIndex = 0;
  let readCards = 0;
  let talks = 0;
  let recipes = new Set();
  let cookCount = 0;
  let dupStreak = 0;

  function checkLevels(day) {
    for (const k of Object.keys(attrs)) {
      const lv = levelOf(attrs[k], k);
      while (levelDays[k].length < lv) levelDays[k].push(day);
    }
  }
  function checkDest(day) {
    for (const d of DESTS) {
      if (destUnlock[d.id] !== undefined) continue;
      if (!d.gate) { destUnlock[d.id] = day; continue; }
      const ok = Object.entries(d.gate).every(([k, lv]) => levelOf(attrs[k], k) >= lv);
      if (ok) destUnlock[d.id] = day;
    }
  }
  function checkTitles() {
    const L = (k) => levelOf(attrs[k], k);
    const addTitle = (id, name, cond) => {
      if (!titles.find((t) => t.id === id) && cond) titles.push({ id, name, day: dayIndex });
    };
    addTitle('t1', '见习旅行家', L('insight') >= 2);
    addTitle('t2', '食堂主厨', L('craft') >= 3);
    addTitle('t3', '半个先生', L('knowledge') >= 3);
    addTitle('t4', '走不累', L('vitality') >= 3);
    addTitle('t5', '见过世面的猪', L('insight') >= 3 && L('knowledge') >= 3);
    addTitle('t6', '猪生赢家', L('insight') >= 4 && L('knowledge') >= 4 && L('craft') >= 4 && L('vitality') >= 4);
    addTitle('t7', '环球旅行家', pagesDone.size >= 6);
  }

  checkDest(0);
  checkLevels(0);

  for (let i = 0; i < days; i++) {
    const d = new Date(start.getTime() + i * 86400000);
    const wd = d.getDay();
    const isWeekend = wd === 0 || wd === 6;
    dayIndex = i;
    const key = dayKey(d);

    // —— 知识：长本事 2.6 次/周；新题 +1 ——
    const talkChance = isWeekend ? 0.25 : 0.42;
    if (rng() < talkChance) {
      talks++;
      add(attrs, 'knowledge', 2);
      if (rng() < 0.6) add(attrs, 'knowledge', 1);
      checkLevels(key);
    }

    // —— 手艺：每周学一道新菜；一周做 1~2 次 ——
    if (i % 7 === 0 && recipes.size < 9) {
      recipes.add('r' + recipes.size);
      add(attrs, 'craft', 3);
      checkLevels(key);
    }
    if (rng() < 0.28) {
      cookCount++;
      add(attrs, 'craft', 1);
      checkLevels(key);
    }

    // —— 体力：一天最多 +1；均衡/一起吃饭/完成 3 轮都算 ——
    const balanced = rng() < 0.72;
    const mealTogether = rng() < 0.35;
    const focus3 = rng() < 0.45;
    if (balanced || mealTogether || focus3) {
      add(attrs, 'vitality', 1);
      checkLevels(key);
    }

    // —— 旅行：约 3.5 次/周 ——
    const goes = rng() < 0.5;
    if (goes) {
      const unlocked = DESTS.filter((x) => destUnlock[x.id] !== undefined);
      const withNew = unlocked.filter((d) =>
        POSTCARDS.some((id) => id.startsWith(d.id + '-') && !owned.has(id)));
      const dest = withNew.length && rng() < 0.75 ? pick(withNew, rng) : pick(unlocked, rng);
      const firstVisit = !visited.has(dest.id);
      if (firstVisit) {
        visited.add(dest.id);
        add(attrs, 'insight', 3);
      }
      // 新明信片：先给未拥有
      const pool = POSTCARDS.filter((id) => id.startsWith(dest.id + '-') && !owned.has(id));
      let card = null;
      if (pool.length) {
        card = pick(pool, rng);
        owned.add(card);
        add(attrs, 'insight', 1);
        add(attrs, 'knowledge', 1);   // 读明信片，学一点
        readCards++;
        cardDays.push(key);
        dupStreak = 0;
      } else {
        dupStreak++;
        // 保底：连续 5 次重复后，从全池里给一张还没拥有的（对应产品里的"连续 5 次重复强制新卡"）
        if (dupStreak >= 5) {
          const any = POSTCARDS.filter((id) => !owned.has(id));
          if (any.length) {
            card = pick(any, rng);
            owned.add(card);
            add(attrs, 'insight', 1);
            add(attrs, 'knowledge', 1);
            readCards++;
            cardDays.push(key);
            dupStreak = 0;
          }
        }
      }
      // 纪念品
      for (const s of SOUVENIRS) {
        if (souvenirs.has(s.id) || s.dest !== dest.id) continue;
        const n = [...owned].filter((id) => id.startsWith(dest.id + '-')).length;
        if (n >= s.need) {
          souvenirs.add(s.id);
          add(attrs, 'insight', 1);
        }
      }
      // 目的地页完成：5 张
      const n = [...owned].filter((id) => id.startsWith(dest.id + '-')).length;
      if (n >= 5 && !pagesDone.has(dest.id)) {
        pagesDone.add(dest.id);
        add(attrs, 'insight', 2);
      }
      // 旅行风格：由便当主味决定；这里随机模拟
      const style = pick(['rush', 'wander', 'visit'], rng);
      if (style === 'rush') add(attrs, 'vitality', 1);
      else if (style === 'wander') add(attrs, 'insight', 1);
      else add(attrs, 'knowledge', 1);
      checkLevels(key);
      checkDest(key);
      checkTitles();
      trips.push({ day: key, dest: dest.id, style, card });
    }
    checkTitles();
  }

  // 最终等级
  const finalLevels = Object.fromEntries(Object.keys(attrs).map((k) => [k, levelOf(attrs[k], k)]));
  const destDays = Object.fromEntries(DESTS.map((d) => [d.name, destUnlock[d.id] ?? '未解锁']));
  const levelDayList = Object.fromEntries(Object.entries(levelDays).map(([k, arr]) => [k, arr.map((d) => d)]));

  return {
    days, attrs, finalLevels, levelDayList, destDays, titles,
    owned: [...owned], souvenirs: [...souvenirs], pagesDone: [...pagesDone],
    cardDays,
    trips: trips.length, tripsList: trips, readCards, talks, recipes: recipes.size, cookCount,
  };
}

const r = simulate(120);
console.log('== 120 天「旅行青蛙 + 属性」节奏模拟 ==');
console.log('');
console.log('属性点数：' + Object.entries(r.attrs).map(([k, v]) => ATTR_LABEL[k] + ' ' + v).join(' · '));
console.log('最终等级：' + Object.entries(r.finalLevels).map(([k, v]) => ATTR_LABEL[k] + ' L' + v + '「' + LEVEL_NAMES[k][v] + '」').join(' · '));
console.log('');
for (const k of Object.keys(LEVEL_NAMES)) {
  const arr = r.levelDayList[k];
  console.log(ATTR_LABEL[k] + '：L1 ' + (arr[0] || '—') + ' · L2 ' + (arr[1] || '—') + ' · L3 ' + (arr[2] || '—') + ' · L4 ' + (arr[3] || '—') + ' · L5 ' + (arr[4] || '—'));
}
console.log('');
console.log('目的地解锁：' + Object.entries(r.destDays).map(([n, d]) => n + ' ' + d).join(' · '));
console.log('称号：' + r.titles.map((t) => t.name + '（' + t.day + '）').join(' · '));
console.log('');
console.log('明信片：' + r.owned.length + '/36；纪念品：' + r.souvenirs.length + '/18；目的地页：' + r.pagesDone.length + '/6');
console.log('  第 12 张：' + (r.cardDays[11] || '—') + ' · 第 24 张：' + (r.cardDays[23] || '—') + ' · 第 36 张：' + (r.cardDays[35] || '—'));
console.log('出行：' + r.trips + ' 次；长本事：' + r.talks + ' 次；菜谱：' + r.recipes + '/9；做菜：' + r.cookCount + ' 次');
console.log('');
console.log('前 10 次出行：');
for (const t of r.tripsList.slice(0, 10)) {
  console.log('  ' + t.day + '  ' + t.dest + '  ' + t.style + '  ' + (t.card || '重复'));
}
