#!/usr/bin/env node
/**
 * 委托抽签原型 + 60 天模拟（只用于设计验证，不属于插件运行时）
 *
 * 目的：在写 core/quests.js 之前先证明三件事
 *   1) 同一天同种子 → 三张牌完全一致（可复现）
 *   2) 维度组合永远合法：身体 1 + 节奏 1 + 第三张 1（互不重复）
 *   3) 60 天里同一张纸条不会密到发腻，也不会稀到看不见
 *
 * 用法：node design/quests-proto.mjs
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
function pickWeighted(list, rng) {
  const total = list.reduce((a, q) => a + (q.weight ?? 1), 0);
  let x = rng() * total;
  for (const q of list) {
    x -= q.weight ?? 1;
    if (x <= 0) return q;
  }
  return list[list.length - 1];
}

// ---------------------------------------------------------------- 池子
// dim: body 身体 / rhythm 节奏 / focus 专注 / mind 心思 / trust 托付
export const POOL = [
  // —— 身体（零输入，随时可做）
  { id: 'q_touch', dim: 'body', text: '摸摸头，五下就好', goal: { kind: 'counter', on: 'pet.click', need: 5 }, reward: 'common' },
  { id: 'q_triple', dim: 'body', text: '连着戳我三下，我会害羞的', goal: { kind: 'counter', on: 'pet.poke', need: 3 }, reward: 'common' },
  { id: 'q_feed', dim: 'body', text: '喂我一口，什么都行', goal: { kind: 'counter', on: 'feed', need: 1 }, reward: 'common' },
  { id: 'q_newfood', dim: 'body', text: '换换口味，喂我一种没吃过的', goal: { kind: 'counter', on: 'feed.new', need: 1 }, reward: 'rare' },
  { id: 'q_drag', dim: 'body', text: '把我拖到桌子角落待一会儿', goal: { kind: 'flag', on: 'pet.drag' }, reward: 'common' },
  { id: 'q_pin', dim: 'body', text: '把我钉住，别让我乱跑', goal: { kind: 'flag', on: 'panel.pin' }, reward: 'common', weight: 0.7 },
  { id: 'q_look', dim: 'body', text: '翻开图鉴，看看我吃过什么', goal: { kind: 'flag', on: 'panel.open.canteen' }, reward: 'common' },
  { id: 'q_wheel', dim: 'body', text: '转个盘玩玩', goal: { kind: 'counter', on: 'wheel', need: 1 }, reward: 'common', weight: 0.8 },

  // —— 节奏（时间/作息，最贴近日常）
  { id: 'q_lunch', dim: 'rhythm', text: '十一点半前后，记得吃午饭', goal: { kind: 'derived', rule: 'lunch' }, reward: 'rare' },
  { id: 'q_sleep_early', dim: 'rhythm', text: '十一点前，放我睡觉', goal: { kind: 'absence', of: 'app.open', from: '23:00', to: '24:00' }, reward: 'rare' },
  { id: 'q_greet', dim: 'rhythm', text: '来了先跟我打个招呼', goal: { kind: 'counter', on: 'pet.click.today', need: 1 }, reward: 'common' },
  { id: 'q_standup', dim: 'rhythm', text: '坐满五十分钟，就站起来走走', goal: { kind: 'derived', rule: 'standup' }, reward: 'rare' },
  { id: 'q_dinner', dim: 'rhythm', text: '七点前后，去吃口热的', goal: { kind: 'derived', rule: 'dinner' }, reward: 'rare' },
  { id: 'q_off_work', dim: 'rhythm', text: '今日只忙到六点半', goal: { kind: 'absence', of: 'focus.start', from: '18:30', to: '24:00' }, reward: 'ticket' },
  { id: 'q_weekend', dim: 'rhythm', text: '周末也来看看我', goal: { kind: 'derived', rule: 'weekend' }, reward: 'rare', weight: 0.6 },
  { id: 'q_water', dim: 'rhythm', text: '中途离开三次，记得喝口水', goal: { kind: 'derived', rule: 'away3' }, reward: 'common' },
  { id: 'q_slow', dim: 'rhythm', text: '换一个时长试试，别老是二十五', goal: { kind: 'derived', rule: 'not25' }, reward: 'common' },

  // —— 专注（不限开发）
  { id: 'q_round1', dim: 'focus', text: '陪我坐满二十五分钟', goal: { kind: 'counter', on: 'focus.complete', need: 1 }, reward: 'rare' },
  { id: 'q_round2', dim: 'focus', text: '陪我跑完两轮嘛', goal: { kind: 'counter', on: 'focus.complete', need: 2 }, reward: 'rare' },
  { id: 'q_nogiveup', dim: 'focus', text: '一整轮都不许弃权', goal: { kind: 'derived', rule: 'nogiveup' }, reward: 'ticket' },
  { id: 'q_am', dim: 'focus', text: '上午完成一轮，一天都顺', goal: { kind: 'window', on: 'focus.complete', from: '06:00', to: '12:00', need: 1 }, reward: 'rare' },
  { id: 'q_nopause', dim: 'focus', text: '这一轮，一次都别按暂停', goal: { kind: 'derived', rule: 'nopause' }, reward: 'common' },

  // —— 心思（要输入）
  { id: 'q_mood', dim: 'mind', text: '今日心情：晴、阴，还是雨？', goal: { kind: 'choice', need: 1 }, reward: 'flower', needs: 'choice' },
  { id: 'q_hole', dim: 'mind', text: '说一句给我听，我不告诉别人', goal: { kind: 'text' }, reward: 'flower', needs: 'text' },
  { id: 'q_meal', dim: 'mind', text: '跟我说说今日吃了什么', goal: { kind: 'text' }, reward: 'flower', needs: 'text', weight: 0.8 },
  { id: 'q_laugh', dim: 'mind', text: '有没有什么事让你笑了一下', goal: { kind: 'choice', need: 1 }, reward: 'flower', needs: 'choice', weight: 0.8 },
  { id: 'q_name', dim: 'mind', text: '给我起个外号吧', goal: { kind: 'text', once: true }, reward: 'flower', needs: 'text', weight: 0.5 },

  // —— 托付（反向委托）
  { id: 'q_remember', dim: 'trust', text: '帮我把这句话记住', goal: { kind: 'text', once: true }, reward: 'rare', needs: 'text' },
  { id: 'q_remind', dim: 'trust', text: '明天这个点，提醒我喝口水', goal: { kind: 'flag', on: 'trust.remind' }, reward: 'flower', needs: 'confirm' },
  { id: 'q_spicy', dim: 'trust', text: '我今日想吃辣的', goal: { kind: 'counter', on: 'feed.spicy', need: 1 }, reward: 'rare' },
  { id: 'q_count', dim: 'trust', text: '帮我数数，我今日点你几次了', goal: { kind: 'choice', need: 1 }, reward: 'flower', needs: 'choice', weight: 0.7 },
];

const byDim = (d) => POOL.filter((q) => q.dim === d);

/**
 * 当日抽签（纯函数）。
 * @param {string} day 'YYYY-MM-DD'
 * @param {{activeToday:boolean, lastSeen?:Record<string,string>}} ctx
 *        activeToday：当日是否已经做过至少一件事（决定第三张给"专注"还是"心思"）
 *        lastSeen：每张纸条上次出现的日期（用于冷启动补偿，超过 14 天没出现就提权）
 * @returns {Array} 三张纸条，顺序固定 [body, rhythm, third]
 */
export function rollDay(day, ctx = {}) {
  const rng = mulberry32(hash32('sharkpig-quests:' + day));
  const lastSeen = ctx.lastSeen || {};
  const dayMs = Date.parse(day + 'T00:00:00');
  const used = new Set();
  const boost = (q) => {
    const prev = lastSeen[q.id];
    if (!prev) return 3.0;                       // 从没出现过：优先登场（也顺便覆盖新加的纸条）
    const gapDays = Math.max(0, (dayMs - Date.parse(prev + 'T00:00:00')) / 86400000);
    return 1 + Math.min(3, Math.max(0, (gapDays - 10) / 5));   // 10 天起提权，最多 ×4
  };
  const take = (list) => {
    const avail = list.filter((q) => !used.has(q.id));
    if (!avail.length) return null;
    const q = pickWeighted(avail.map((x) => ({ ...x, weight: (x.weight ?? 1) * boost(x) })), rng);
    used.add(q.id);
    return POOL.find((x) => x.id === q.id);
  };
  const body = take(byDim('body'));
  const rhythm = take(byDim('rhythm'));
  // 第三张：今天已经在做事的人 → 给要动脑/要说话的；还没开始的人 → 给一个动作就能完成的
  const thirdPool = ctx.activeToday
    ? [...byDim('mind'), ...byDim('trust')]
    : byDim('focus');
  const third = take(thirdPool) || take(byDim('focus')) || take(byDim('body'));
  return [body, rhythm, third].filter(Boolean);
}

// ---------------------------------------------------------------- 模拟
function simulate(days = 60) {
  const start = new Date(2026, 9, 1);
  // 固定种子：模拟用户行为也要可复现，否则每次跑出来的"最冷门/最长空窗"都不一样，文档里没法引用数字
  const simRand = mulberry32(20261129);
  const seen = new Map();
  const thirdKind = { focus: 0, mind: 0, trust: 0 };
  const dayDims = new Set();
  let dupDays = 0;
  const lastSeenDay = new Map();
  const lastSeenByQuest = {};   // id -> 'YYYY-MM-DD'

  for (let i = 0; i < days; i++) {
    const d = new Date(start.getTime() + i * 86400000);
    const key = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    // 模拟用户：周一到周五 70% 会做一轮，周末 30%
    const wd = d.getDay();
    const active = simRand() < (wd === 0 || wd === 6 ? 0.3 : 0.7);
    const hist = { ...lastSeenByQuest };
    const list = rollDay(key, { activeToday: active, lastSeen: hist });
    const ids = list.map((q) => q.id);
    if (new Set(ids).size !== ids.length) dupDays++;
    for (const q of list) {
      seen.set(q.id, (seen.get(q.id) || 0) + 1);
      dayDims.add(q.dim);
      const prev = lastSeenDay.get(q.id);
      if (prev !== undefined) {
        const gap = i - prev;
        lastSeenDay.set(q.id + ':maxgap', Math.max(lastSeenDay.get(q.id + ':maxgap') || 0, gap));
      }
      lastSeenDay.set(q.id, i);
      lastSeenByQuest[q.id] = key;
    }
    thirdKind[list[2].dim]++;
    // 复现性自检：同一天同样历史再抽一次必须一致
    const again = rollDay(key, { activeToday: active, lastSeen: hist }).map((q) => q.id).join(',');
    if (again !== ids.join(',')) throw new Error('同日重抽不一致：' + key);
  }

  const rows = [...seen.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([id, n]) => {
      const q = POOL.find((x) => x.id === id);
      return { id, dim: q.dim, n, maxGap: lastSeenDay.get(id + ':maxgap') || 0 };
    });

  return { days, rows, thirdKind, dayDims: [...dayDims], dupDays, poolSize: POOL.length, used: seen.size };
}

const r = simulate(60);
console.log('池子 ' + r.poolSize + ' 张，60 天用掉 ' + r.used + ' 张，维度覆盖：' + r.dayDims.join(' / '));
console.log('同日重复：' + r.dupDays + ' 天（应为 0）');
console.log('第三张牌分布：focus ' + r.thirdKind.focus + ' / mind ' + r.thirdKind.mind + ' / trust ' + r.thirdKind.trust);
console.log('');
console.log('出现次数   最长间隔(天)  维度    ID');
for (const x of r.rows) {
  console.log(String(x.n).padStart(6) + '   ' + String(x.maxGap).padStart(9) + '      ' + x.dim.padEnd(6) + '  ' + x.id);
}
const avg = (r.rows.reduce((a, x) => a + x.n, 0) / r.rows.length).toFixed(1);
const avgGap = (60 / Number(avg)).toFixed(1);
console.log('\n平均每张出现 ' + avg + ' 次 / 60 天 ≈ 每 ' + avgGap + ' 天一次');
console.log('样例：' + rollDay('2026-11-29', { activeToday: true }).map((q) => q.dim + ':' + q.id).join('  |  '));
