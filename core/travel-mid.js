/**
 * core/travel-mid.js —— 旅途过半时寄回的一张明信片
 *
 * 为什么需要它：S1 把单趟拉到 1–5 天，玩家会有大段"什么也看不到"的时间。
 * 这一层在旅程走到 45% 时塞一张"它还活着，在这里玩"的凭据，让等待有中途反馈；
 * 同时**不给归期**——明信片只说"现在"，不说"什么时候回"。
 *
 * 与 S5 的分工：这里只产**确定性模板**（同一趟永远同一句，重开面板不会变），
 * 模型生成的版本以后由宿主侧替换文案，`textSource` 会标 `template` 还是 `model`。
 *
 * 纯函数：不读时钟、不读文件、不用 Math.random。
 */

const RATIO = 0.45;

/** 旅程走到 45% 且还没寄过 → 该寄了。 */
export function midDue(travel, now) {
  const t = travel && typeof travel === 'object' ? travel : {};
  if (t.status !== 'away') return false;
  if (t.mid && t.mid.at) return false;
  const plan = Math.floor(Number(t.planMs) || 0);
  if (plan <= 0) return false;
  const elapsed = Number(now) - (Number(t.leftAt) || 0);
  return elapsed >= plan * RATIO;
}

/** 第几天（从 1 开始）：玩家看到的是"第 3 天"，不是"还剩 41 小时"。 */
export function dayOf(travel, now) {
  const t = travel && typeof travel === 'object' ? travel : {};
  const left = Number(t.leftAt) || 0;
  if (!left) return 0;
  return Math.floor((Number(now) - left) / (24 * 60 * 60 * 1000)) + 1;
}

function hash32(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

// 按场景气质分的几句话：不承诺时间、不剧透结局，只描述"此刻"。
const LINES = Object.freeze({
  water: ['它蹲在河边看了很久的水，说水流得比它走路快。', '水边有人在洗菜，它被允许摸了一下那条鱼。'],
  mountain: ['它在半山腰停下来，说上面的云看起来像被子。', '山路有点陡，它把包换到另一侧肩膀上。'],
  market: ['它在早市上闻到一种没见过的香料，站着闻了三分钟。', '摊主塞给它一颗枣，它没舍得吃，收进了口袋。'],
  street: ['它找到一家没人排队的店，坐在门口的小板凳上。', '街角有人在修伞，它蹲下来看到一半被叫走了。'],
  temple: ['它在檐下躲了一会儿雨，顺手把功德箱前的垫子摆正了。', '院子里有人扫地，扫帚声让它差点睡着。'],
});

const DEFAULT_LINE = '它在一个没记住名字的地方歇脚，说这里的风不一样。';

/**
 * 生成一张中途明信片。同一趟（cityId + leftAt）永远得到同一张。
 * @returns {{at:number, cityId:string, day:number, scene:string, text:string, textSource:'template'}}
 */
export function makeMid({ travel, city, now } = {}) {
  const t = travel && typeof travel === 'object' ? travel : {};
  const c = city && typeof city === 'object' ? city : {};
  // 寄出时刻固定在"45% 那一刻"，而不是调用时的 now：
  // 同一趟无论刷新多少次，明信片的时间戳与文案都不变。
  const plan = Math.floor(Number(t.planMs) || 0);
  const left = Number(t.leftAt) || 0;
  const at = plan > 0 && left > 0 ? left + Math.floor(plan * RATIO) : Number(now) || 0;
  const seed = String(c.id || t.dest || '') + ':' + String(t.leftAt || 0);
  const scenes = ['water', 'mountain', 'market', 'street', 'temple'];
  const scene = scenes[hash32(seed + ':scene') % scenes.length];
  const pool = LINES[scene] || [DEFAULT_LINE];
  const text = pool[hash32(seed + ':line') % pool.length];
  return {
    at,
    cityId: String(c.id || t.dest || ''),
    day: dayOf(t, at),
    scene,
    text,
    textSource: 'template',
  };
}
