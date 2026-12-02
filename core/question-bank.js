/**
 * 题库（纯数据 + 纯函数）
 *
 * 60 条题面逐条抄自 docs/QUEST-QUESTION-BANK.md 第 6 节（六张表，每格 2 条）：
 * id、领域、题面、提示、难度一律照原文，不改写、不增删。
 * 理解行 10 条的 `verified` 取自同一文件第 7 节「出处表」，按 id 对应。
 *
 * 本文件不读文件、不碰网络、不起定时器、不读环境变量：
 * 数据全是常量，函数只做筛选、抽签与校验（随机源可由调用方注入）。
 */

export const ACTIONS = ['观察', '记忆', '表达', '理解', '创造', '身体'];
export const FIELDS = ['自然', '人文', '语言', '数字', '生活'];

// 难度三档：light 30s / mid 3min / heavy 10min（见文档第 1 节）
const DIFFICULTIES = ['light', 'mid', 'heavy'];

// 题面允许出现的常用标点（文档第 5 节 QA #2 的清单，外加题库里实际用到的半角符号）
const PUNCT = new Set([
  '，', '。', '？', '！', '、', '…', '—', '「', '」', '“', '”', '‘', '’', '（', '）',
  '：', '.', ' ',        // 题库原文用到：全角冒号、小数点、数字间的空格
]);
// 中文引号“”‘’在名单内；半角英文双引号刻意不在名单，题面出现它会被判 bad-chars

// ---------------------------------------------------------------- 题库 v1（60 条）

export const QUESTIONS = [
  // 6.1 观察
  { id: 'obs-nat-01', action: '观察', field: '自然', text: '窗外的天，现在有几种颜色？', hint: '我猜最上面最浅', difficulty: 'light', safety: 'normal', source: 'bank' },
  { id: 'obs-nat-02', action: '观察', field: '自然', text: '外面有风吗？你怎么知道的', hint: '看树、看云、看别人的伞', difficulty: 'light', safety: 'normal', source: 'bank' },
  { id: 'obs-hum-01', action: '观察', field: '人文', text: '你身边最旧的东西是什么？它几岁了', hint: '不用值钱，一根旧笔也算', difficulty: 'light', safety: 'normal', source: 'bank' },
  { id: 'obs-hum-02', action: '观察', field: '人文', text: '你手机里最早的一张照片是什么', hint: '模糊的也算', difficulty: 'light', safety: 'normal', source: 'bank' },
  { id: 'obs-lang-01', action: '观察', field: '语言', text: '有没有哪个词，你听着觉得用得特别好', hint: '广告里、弹幕里都算', difficulty: 'light', safety: 'normal', source: 'bank' },
  { id: 'obs-lang-02', action: '观察', field: '语言', text: '谁有句口头禅，一听就知道是他', hint: '家里人算', difficulty: 'light', safety: 'normal', source: 'bank' },
  { id: 'obs-num-01', action: '观察', field: '数字', text: '不拿尺子，估一下你面前这块屏幕有多宽', hint: '我猜比你的手大一点', difficulty: 'light', safety: 'normal', source: 'bank' },
  { id: 'obs-num-02', action: '观察', field: '数字', text: '你手边那样东西，大概多重', hint: '我猜比一瓶水轻', difficulty: 'light', safety: 'normal', source: 'bank' },
  { id: 'obs-life-01', action: '观察', field: '生活', text: '你桌上最没用的东西是什么', hint: '我桌上只有我的碗，挺有用的', difficulty: 'light', safety: 'normal', source: 'bank' },
  { id: 'obs-life-02', action: '观察', field: '生活', text: '你抽屉里最乱的一格，装的是什么', hint: '我猜有根数据线', difficulty: 'light', safety: 'normal', source: 'bank' },

  // 6.2 记忆
  { id: 'mem-nat-01', action: '记忆', field: '自然', text: '你亲眼见过的野东西，说三种', hint: '动物园里的不算', difficulty: 'light', safety: 'normal', source: 'bank' },
  { id: 'mem-nat-02', action: '记忆', field: '自然', text: '你见过最大的一场雨，是什么样', hint: '哪年都行', difficulty: 'light', safety: 'normal', source: 'bank' },
  { id: 'mem-hum-01', action: '记忆', field: '人文', text: '说一个你记得的年份，和那年的一件事', hint: '哪年都行，你出生那年也算', difficulty: 'light', safety: 'normal', source: 'bank' },
  { id: 'mem-hum-02', action: '记忆', field: '人文', text: '说一件你小时候以为是真的、后来发现不是的事', hint: '比如电视里的人', difficulty: 'mid', safety: 'normal', source: 'bank' },
  { id: 'mem-lang-01', action: '记忆', field: '语言', text: '背一句诗给我听，一句就够', hint: '古诗现代诗都行，我都不懂', difficulty: 'light', safety: 'normal', source: 'bank' },
  { id: 'mem-lang-02', action: '记忆', field: '语言', text: '说一句你妈常说的话', hint: '或者你爸的', difficulty: 'light', safety: 'normal', source: 'bank' },
  { id: 'mem-num-01', action: '记忆', field: '数字', text: '小时候的乘法口诀，现在还能背全吗', hint: '三七二十一…后面是什么来着', difficulty: 'light', safety: 'normal', source: 'bank' },
  { id: 'mem-num-02', action: '记忆', field: '数字', text: '你收过的最大一笔压岁钱，大概多少', hint: '不用真数，说个印象', difficulty: 'light', safety: 'normal', source: 'bank' },
  { id: 'mem-life-01', action: '记忆', field: '生活', text: '你冰箱里现在有什么？说五样', hint: '我猜一半是过期的', difficulty: 'light', safety: 'normal', source: 'bank' },
  { id: 'mem-life-02', action: '记忆', field: '生活', text: '你现在这件衣服，穿了几年了', hint: '我猜比你以为的久', difficulty: 'light', safety: 'normal', source: 'bank' },

  // 6.3 表达
  { id: 'exp-nat-01', action: '表达', field: '自然', text: '用一句话形容外面的天，要好听的', hint: '别说"像画一样"，太敷衍', difficulty: 'mid', safety: 'normal', source: 'bank' },
  { id: 'exp-nat-02', action: '表达', field: '自然', text: '用一句话说服我，下雨天不用带伞', hint: '反正我不出门', difficulty: 'mid', safety: 'normal', source: 'bank' },
  { id: 'exp-hum-01', action: '表达', field: '人文', text: '给你手头这件事，起个新闻标题', hint: '越短越像真的', difficulty: 'mid', safety: 'normal', source: 'bank' },
  { id: 'exp-hum-02', action: '表达', field: '人文', text: '给你今日见过最普通的一个人写句介绍', hint: '只说一个细节', difficulty: 'mid', safety: 'normal', source: 'bank' },
  { id: 'exp-lang-01', action: '表达', field: '语言', text: '「我很累，但还想再撑一会儿」用英文怎么说', hint: 'but、though、yet 都行', difficulty: 'mid', safety: 'normal', source: 'bank' },
  { id: 'exp-lang-02', action: '表达', field: '语言', text: '用一个词替换“还行”，但不能是“还可以”', hint: '要具体点', difficulty: 'mid', safety: 'normal', source: 'bank' },
  { id: 'exp-num-01', action: '表达', field: '数字', text: '用一句话解释：1TB 的硬盘怎么只有 931G', hint: '好像跟 1024 有关', difficulty: 'mid', safety: 'normal', source: 'bank' },
  { id: 'exp-num-02', action: '表达', field: '数字', text: '不用数字，形容一下你钱包现在有多鼓', hint: '用吃的比', difficulty: 'mid', safety: 'normal', source: 'bank' },
  { id: 'exp-life-01', action: '表达', field: '生活', text: '把你手上那件事，讲给一个外行听', hint: '不许用行话', difficulty: 'mid', safety: 'normal', source: 'bank' },
  { id: 'exp-life-02', action: '表达', field: '生活', text: '给你的工作起一个只有同行才懂的暗号', hint: '像口令一样短', difficulty: 'mid', safety: 'normal', source: 'bank' },

  // 6.4 理解（每条带第 7 节出处）
  { id: 'und-nat-01', action: '理解', field: '自然', text: '冰为什么是滑的？我一直想不通', hint: '听说冰的表面不全是硬的', difficulty: 'mid', safety: 'normal', source: 'bank', verified: 'Faraday 1859 提出预融；de Koning 等，PRL 2017 观测到表面类液层' },
  { id: 'und-nat-02', action: '理解', field: '自然', text: '飞机窗户为什么是圆的', hint: '跟"角"有关', difficulty: 'mid', safety: 'normal', source: 'bank', verified: '1954 年彗星号事故调查；航空结构常识（应力集中）' },
  { id: 'und-hum-01', action: '理解', field: '人文', text: '都江堰两千多年了还在用，它怎么做到的', hint: '听说它连大坝都没有', difficulty: 'mid', safety: 'normal', source: 'bank', verified: '《史记·河渠书》；都江堰管理局公开资料（鱼嘴/飞沙堰/宝瓶口）' },
  { id: 'und-hum-02', action: '理解', field: '人文', text: '「一字千金」是谁的故事', hint: '跟一本书有关', difficulty: 'mid', safety: 'normal', source: 'bank', verified: '《史记·吕不韦列传》' },
  { id: 'und-lang-01', action: '理解', field: '语言', text: '「逃之夭夭」原来是夸人的，夸的是什么', hint: '跟一个谐音有关', difficulty: 'mid', safety: 'normal', source: 'bank', verified: '《诗经·周南·桃夭》「桃之夭夭，灼灼其华」；因"桃"谐"逃"转义' },
  { id: 'und-lang-02', action: '理解', field: '语言', text: '为什么说“买东西”，不说“买南北”', hint: '跟两个地方有关', difficulty: 'mid', safety: 'normal', source: 'bank', verified: '《唐两京城坊考》等；"买东西"由此而来的说法为主流解释之一（另有五行说，属民间）' },
  { id: 'und-num-01', action: '理解', field: '数字', text: '0.9999…一直写下去，为什么就等于 1', hint: '三分之一写成小数是多少', difficulty: 'mid', safety: 'normal', source: 'bank', verified: '实数系与极限的标准结论（中学教材）' },
  { id: 'und-num-02', action: '理解', field: '数字', text: '一张纸对折 42 次，能到月球吗', hint: '每折一次翻一倍', difficulty: 'mid', safety: 'normal', source: 'bank', verified: '指数计算：0.1mm × 2^42 ≈ 4.4×10⁵ km；地月平均距离约 3.84×10⁵ km' },
  { id: 'und-life-01', action: '理解', field: '生活', text: '剩菜放进冰箱，第二天为什么还是变味了', hint: '我猜不是温度越低越好', difficulty: 'mid', safety: 'normal', source: 'bank', verified: '食品微生物学：低温抑制多数细菌，嗜冷菌仍生长；淀粉回生、脂肪氧化继续' },
  { id: 'und-life-02', action: '理解', field: '生活', text: '可乐为什么冰过更好喝', hint: '跟气泡有关', difficulty: 'light', safety: 'normal', source: 'bank', verified: '气体溶解度随温度下降；低温对甜味受体敏感度的影响（食品化学常识）' },

  // 6.5 创造
  { id: 'cre-nat-01', action: '创造', field: '自然', text: '给一朵云起个名字，说说它长什么样', hint: '像羊、像棉花、像鱼鳞', difficulty: 'mid', safety: 'normal', source: 'bank' },
  { id: 'cre-nat-02', action: '创造', field: '自然', text: '给今日的天气起个名字，像菜名那样', hint: '比如"微辣转晴"', difficulty: 'light', safety: 'normal', source: 'bank' },
  { id: 'cre-hum-01', action: '创造', field: '人文', text: '给我编一句台词，像我会说的那种', hint: '越短越好，最好带个"嗝"', difficulty: 'light', safety: 'normal', source: 'bank' },
  { id: 'cre-hum-02', action: '创造', field: '人文', text: '给我编一条朋友圈，配今日的心情', hint: '别超过两行', difficulty: 'mid', safety: 'normal', source: 'bank' },
  { id: 'cre-lang-01', action: '创造', field: '语言', text: '用三个词，编个三十字以内的小故事', hint: '越不搭越好玩', difficulty: 'mid', safety: 'normal', source: 'bank' },
  { id: 'cre-lang-02', action: '创造', field: '语言', text: '把“我饿了”写成一句诗', hint: '五言七言都行', difficulty: 'mid', safety: 'normal', source: 'bank' },
  { id: 'cre-num-01', action: '创造', field: '数字', text: '编一道答案是 7 的题，但不许出现 7', hint: '可以绕个弯，先减后加', difficulty: 'mid', safety: 'normal', source: 'bank' },
  { id: 'cre-num-02', action: '创造', field: '数字', text: '用三个数字讲一个你的故事', hint: '比如 3、12、2020', difficulty: 'mid', safety: 'normal', source: 'bank' },
  { id: 'cre-life-01', action: '创造', field: '生活', text: '设计一道新菜，三样材料加个名字', hint: '接进食神之路更好', difficulty: 'mid', safety: 'normal', source: 'bank' },
  { id: 'cre-life-02', action: '创造', field: '生活', text: '设计一个只有你会的动作，教我', hint: '像打招呼那样', difficulty: 'light', safety: 'normal', source: 'bank' },

  // 6.6 身体
  { id: 'bod-nat-01', action: '身体', field: '自然', text: '杯子里放一枚回形针，它会浮起来吗', hint: '跟水面那层"皮"有关', difficulty: 'light', safety: 'normal', source: 'bank' },
  { id: 'bod-nat-02', action: '身体', field: '自然', text: '把一张纸对折七次，能折成吗', hint: '别用太厚的纸', difficulty: 'light', safety: 'normal', source: 'bank' },
  { id: 'bod-hum-01', action: '身体', field: '人文', text: '走到窗边看一眼天，回来告诉我它像什么', hint: '十秒就够', difficulty: 'light', safety: 'normal', source: 'bank' },
  { id: 'bod-hum-02', action: '身体', field: '人文', text: '闭眼十秒再睁开，说说第一眼看到什么', hint: '别睁太猛', difficulty: 'light', safety: 'normal', source: 'bank' },
  { id: 'bod-lang-01', action: '身体', field: '语言', text: '大声念一句绕口令，念完告诉我卡在哪', hint: '四是四，十是十…', difficulty: 'light', safety: 'normal', source: 'bank' },
  { id: 'bod-lang-02', action: '身体', field: '语言', text: '连着说十遍「红鲤鱼绿鲤鱼」，说错就停', hint: '慢一点', difficulty: 'light', safety: 'normal', source: 'bank' },
  { id: 'bod-num-01', action: '身体', field: '数字', text: '把一枚硬币立在桌上，试三次', hint: '手要稳，别急', difficulty: 'light', safety: 'normal', source: 'bank' },
  { id: 'bod-num-02', action: '身体', field: '数字', text: '用步子量一下你房间有多长', hint: '一步大概七十五厘米', difficulty: 'light', safety: 'normal', source: 'bank' },
  { id: 'bod-life-01', action: '身体', field: '生活', text: '起来接一杯水，顺便看看窗外变没变', hint: '顺便走走，别坐着喝', difficulty: 'light', safety: 'normal', source: 'bank' },
  { id: 'bod-life-02', action: '身体', field: '生活', text: '现在去把一样东西放回它该在的地方', hint: '就一样', difficulty: 'light', safety: 'normal', source: 'bank' },
];

// ---------------------------------------------------------------- 查询

/** 取某格（动作 × 领域）的题，按文档顺序返回 */
export function byCell(action, field) {
  return QUESTIONS.filter((q) => q.action === action && q.field === field);
}

/**
 * 从某格里抽一条：先剔除 recentIds（近 30 天出过的），再等概率抽。
 * 格子为空或全被过滤掉时返回 null。
 */
export function pickQuestion({ action, field, recentIds = [], rand = Math.random } = {}) {
  const recent = new Set(Array.isArray(recentIds) ? recentIds : []);
  const pool = byCell(action, field).filter((q) => !recent.has(q.id));
  if (!pool.length) return null;
  const i = Math.min(pool.length - 1, Math.floor(rand() * pool.length));
  return pool[i];
}

// ---------------------------------------------------------------- 校验

/**
 * 题面是否只含中文、数字、题库用到的标点，以及紧跟数字的单位字母（1TB / 931G）。
 * 中文引号在 PUNCT 内；半角英文单词、半角双引号一律算 bad-chars。
 */
function hasBadChars(text) {
  // 连续的拉丁字母只允许作为数字后的单位；独立英文单词 / 专名一律拒绝
  for (const m of text.matchAll(/[A-Za-z]+/g)) {
    const prev = text[m.index - 1];
    if (!(prev >= '0' && prev <= '9')) return true;
  }
  for (const ch of text) {
    if (/[\u3400-\u4dbf\u4e00-\u9fff]/.test(ch)) continue;   // 汉字
    if (ch >= '0' && ch <= '9') continue;                    // 阿拉伯数字
    if (/[A-Za-z]/.test(ch)) continue;                       // 单位字母（上面已校验位置）
    if (PUNCT.has(ch)) continue;
    return true;
  }
  return false;
}

/**
 * 单条题目自检。reason 固定字符串：
 * too-long / bad-chars / no-hint / bad-action / bad-field / bad-difficulty / no-verified / bad-question
 */
export function validateQuestion(q) {
  if (!q || typeof q !== 'object') return { ok: false, reason: 'bad-question' };
  const text = String(q.text ?? '');
  if (text.length > 28) return { ok: false, reason: 'too-long' };
  if (hasBadChars(text)) return { ok: false, reason: 'bad-chars' };
  if (!String(q.hint ?? '').trim()) return { ok: false, reason: 'no-hint' };
  if (!ACTIONS.includes(q.action)) return { ok: false, reason: 'bad-action' };
  if (!FIELDS.includes(q.field)) return { ok: false, reason: 'bad-field' };
  if (!DIFFICULTIES.includes(q.difficulty)) return { ok: false, reason: 'bad-difficulty' };
  if (q.action === '理解' && !String(q.verified ?? '').trim()) return { ok: false, reason: 'no-verified' };
  return { ok: true };
}

/**
 * 整池自检：id 唯一、动作/领域合法、每格恰好 2 条、每条 validateQuestion 通过。
 * problems 为空数组才算通过。
 */
export function checkBank(bank = QUESTIONS) {
  if (!Array.isArray(bank)) return { ok: false, problems: ['bank-not-array'] };
  const problems = [];
  const seen = new Set();
  const cells = new Map();
  for (const q of bank) {
    const id = q && q.id;
    if (!id) {
      problems.push(`缺少 id：${JSON.stringify(q)}`);
      continue;
    }
    if (seen.has(id)) problems.push(`重复 id：${id}`);
    seen.add(id);
    if (!ACTIONS.includes(q.action)) problems.push(`${id}：bad-action（${q.action}）`);
    if (!FIELDS.includes(q.field)) problems.push(`${id}：bad-field（${q.field}）`);
    const key = `${q.action}|${q.field}`;
    cells.set(key, (cells.get(key) || 0) + 1);
    const v = validateQuestion(q);
    if (!v.ok) problems.push(`${id}：${v.reason}`);
  }
  for (const action of ACTIONS) {
    for (const field of FIELDS) {
      const n = cells.get(`${action}|${field}`) || 0;
      if (n !== 2) problems.push(`格 ${action}×${field} 应为 2 条，实际 ${n} 条`);
    }
  }
  return { ok: problems.length === 0, problems };
}

// AI 产线第 2 道校验：题面必须有一个让用户做的动作（与文档第 3.2 节的 11 个词一致）
const AI_ACTIONS = ['看', '听', '闻', '数', '摸', '估', '说', '编', '试', '写', '想'];

/**
 * AI 出题产线的五道校验（文档第 3.2 节）：
 * 关于你 → 有动作 → 不陈述事实 → 不引外部 → 长度。
 * reason：no-you / no-action / has-fact / has-external / too-long
 */
export function validateAiQuestion(text) {
  const s = String(text ?? '');
  if (!s.includes('你')) return { ok: false, reason: 'no-you' };
  if (!AI_ACTIONS.some((w) => s.includes(w))) return { ok: false, reason: 'no-action' };
  if (/\d{3,4}\s*年/.test(s) || /\d{3,}/.test(s)) return { ok: false, reason: 'has-fact' };
  if (/[《》]/.test(s) || /[A-Za-z]{2,}/.test(s)) return { ok: false, reason: 'has-external' };
  if (s.length > 28) return { ok: false, reason: 'too-long' };
  return { ok: true };
}
