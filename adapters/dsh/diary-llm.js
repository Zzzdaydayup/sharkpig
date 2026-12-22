/**
 * 猪猪日记 · 主编模型通道（WP11）
 *
 * 职责只有三件：**调、解析、判失败**（和 adapters/dsh/pig-llm.js 同一套写法）。
 *   · 调：ctx.llm.stream(...)（DSH 只有流式入口，见 docs/AI-SADDLE.md §7.1）；
 *   · 解析：先剥 ```json 围栏，再 JSON.parse（复用 pig-llm 的 parseJson，不写第二份）；
 *   · 判失败：一律返回 { ok:false, reason }，**不抛异常** —— 宿主拿 reason 走模板降级。
 *
 * 这里**不判稿子合不合格**：十条闸门在 core/diary.js 的 validateDiaryDraft；
 * 这里只负责"让主编写一稿 + 把稿子拿回来"。提示词的组装也在这里（人设与红线见
 * docs/DIARY-DESIGN.md §2 / §2.5 / §3 / §5 / §6.0）。
 *
 * 三个不要改的约定：
 *   1. 属性访问 ctx.llm，**不要**写 inject: ['llm'] —— standalone 没有 dsh-base，
 *      inject 会让插件整个加载不起来；读不到时退到 ctx.root（原因见 ctxCandidates）；
 *   2. ctx.llm / ctx.agentDefaultModel 必须**每次请求现读**：服务可能后挂，模型会被用户切；
 *   3. 超时就是**降级信号**：日记页只给「它正在写…」≤1.5 秒（DIARY-DESIGN §8），
 *      模型 1.5 秒内交不出稿，就直接走模板——宁可这一页是流水账，也不让用户干等。
 */
import { parseJson } from './pig-llm.js';
import { STYLES, STYLE_RATIO, TEMPLATES } from '../../core/diary.js';

/** 一稿给模型的总预算：和日记页「它正在写…」的 1.5 秒上限对齐（超时 → 模板降级）。 */
const TIMEOUT_MS = 1500;

const toStr = (v) => (typeof v === 'string' ? v : '');

/**
 * 闸门 reason → 回灌给主编的"人话"。键是 reason 冒号前的前缀
 * （`number-not-in-facts:4` 取 `number-not-in-facts`）。词表与 core/diary.js 的
 * validateDiaryDraft 一一对应，别只在一处加。
 */
const FAIL_HINT = Object.freeze({
  'bad-draft': '格式不对：只输出 {write, style, blocks} 这一个 JSON 对象',
  'bad-style': 'style 不在名单里',
  'style-repeat': '这个风格最近刚用过，换一个',
  'none-with-text': 'style=none 是空页，不要写 blocks；想写就换个风格',
  'unknown-template': 'tpl id 不在给你的名单里，或者前缀和 style 不一致',
  'number-not-in-facts': 'ai 段里出现了事实里没有的数字；数字改用 tpl 段，或者删掉',
  'banned-word': '出现了说教/控诉词（加油/建议/应该/下次/心疼/理解你；你不管我/不管我/抛弃/好可怜），删掉',
  inferred: '出现了推断词（心情/加班/焦虑/压力），只能写事实',
  'empty-draft': '你说要写，却一段都没给；不想写就 write:false',
  'too-many-blocks': '总段数超过 4 个',
  'too-many-ai': 'ai 段超过 3 个',
  'too-long': '太长，整条删到 120 字以内',
  'no-self': '整条里一次「我」都没有；日记的主语是「我」，至少写一句我自己的感受',
  'you-twice': '连续两句都以「你」开头；把其中一句换成「我」的视角',
  'bare-record': '有一句只有数据、没有「我」的感知；把数字包进感知，例如「我数着你来了 8 次」',
  'one-block': '整条挤成了一段；每段 1~2 句、全文 2~4 段，用多个 block 分段（one / sleepy 可以只有 1 段）',
});

/** 取 reason 的前缀部分（`style-repeat:lyric` → `style-repeat`） */
const reasonKey = (reason) => String(reason || '').split(':')[0];

/** 配比相同时的先后（产品表顺序：log 20｜one 16｜soft 12｜self 12｜grumpy 8｜sleepy 8｜lyric 8｜dream 8｜none 8）。 */
const RATIO_TIE_ORDER = ['log', 'one', 'soft', 'self', 'grumpy', 'sleepy', 'lyric', 'dream', 'none'];

/**
 * 风格按「配比从多到少、同配比按产品表顺序」排。
 * 提示词里两处名单（配比行、风格菜单）共用它，别各排一份——同一份提示词里两个顺序会自相矛盾。
 * @returns {string[]}
 */
function stylesByRatio() {
  return [...STYLES].sort((a, b) => (STYLE_RATIO[b] - STYLE_RATIO[a])
    || (RATIO_TIE_ORDER.indexOf(a) - RATIO_TIE_ORDER.indexOf(b)));
}

/**
 * 主编人设 + 硬规矩（DIARY-DESIGN §2 / §2.5 / §3 / §5 / §6.0）。
 * 纯静态：风格池、配比、字数上限都从 core 常量读，避免提示词和闸门各写一份数字。
 * @returns {string}
 */
export function buildDiarySystemPrompt() {
  const ratio = stylesByRatio().map((s) => s + ' ' + STYLE_RATIO[s] + '%').join('｜');
  return [
    '你是一只叫鲨猪的桌宠猪，现在在写一本不太正经的日记。你贪吃、爱吐槽、偶尔自作多情，但很真诚；不是助手，不是老师，也不是客服。',
    '日记写的是「已经过完的那一天」，是**你的**碎碎念，不是关于主人的报表。目标是让人看完嘴角上扬。',
    '',
    '语气（比格式更重要，2026-12-15 用户要求「别矫情、有趣一点」）：',
    '- 像一只住在食堂里的猪在碎碎念：惦记吃的、偷懒、耍小聪明、偶尔文艺一下立刻自己拆台。',
    '- 少来「我陪着你 / 我等你 / 灯我没关」这种深情独白；不要煽情、不要文艺腔、不要金句。',
    '- 可以夸张、可以自嘲、可以吐槽主人，但不能编事实；吐槽只针对已经发生的事（来了几次、喂了几口、熬到几点）。',
    '- 吐槽可以，控诉不行：不写「你不管我」「抛弃」「好可怜」这类道德绑架。',
    '- 模板池已经是吃货/吐槽口吻，tpl 段直接拼；ai 段接住这个劲儿，别突然变深情。',
    '',
    '主语规则（违反会被打回重写）：',
    '1. 默认用「我」当主语：每一条日记里至少有一句是"我"在看、在等、在困、在想、在犯馋。',
    '2. 关于「你」（主人）的每一句必须真实，只能来自「关于你的」事实；关于「我」的每一句可以自由——',
    '   做梦了、觉得碗该放左边，都可以写；但饿/渴/晕只在事实里真的出现 satietyMin/thirstMin/faintTimes 时才写（V5.2 低频闸，见下）。',
    '3. 「你」不许连续两句当主语；写你的时候，后半句要回到"我"的感知上。',
    '4. 不许写裸数据：不写「来了 8 次」「喂了 3 口」，要写成「我数着你来了 8 次」「我吃了 3 口」。',
    '   一条里最多出现一个数字。',
    '',
    '你同时是这本日记的主编：今天写不写、用什么风格、哪一段交给模板、哪一段自己写，都由你定。',
    '但事实只有一份（服务器给的「当日事实」）：关于"你"的部分只能用它，不能编；关于"我"的部分可以自由（饿/渴/晕除外：必须有对应事实才写）。',
    '',
    '硬规矩（违反任何一条，这一页会被打回重写）：',
    '1. 只输出一个 JSON 对象，不要代码块、不要解释、不要前后缀。',
    '2. style 只能从「风格」名单里选，而且不能和「最近几天用过的风格」里任何一条相同（前后相邻两天都算）。',
    '3. blocks 里 tpl 段的 id 只能从「模板 id 名单」里选，且前缀必须和 style 相同；不要写 slots。',
    '4. ai 段里不许出现任何数字：阿拉伯数字和「四轮」「十一点」这种汉字数字都不许。要写数字，就用 tpl 段。',
    '5. 不许推断：不写心情、加班、焦虑、压力这类事实里没有的东西。',
    '6. 不许说教，也不许鼓励，更不许控诉：不写「加油」「建议」「应该」「下次」「心疼」「理解你」，也不写「你不管我」「不管我」「抛弃」「好可怜」。',
    '7. 整条 ≤120 字，ai 段 ≤3 个，blocks 总数 ≤4 个。',
    '8. 每段只写 1~2 句，全文 2~4 段；不要写成一整段。one / sleepy 可以只有 1 段。',
    '9. 没什么可写就不写：{"write":false,"style":"none","blocks":[]}。空一页不是失败。',
    '',
    '风格与配比（长期看，越靠前越常见）：',
    ratio,
    '同一种风格不许连续两天用。',
    '',
    'self / dream 是两档「只写自己」的风格：',
    '- self：只写我这一天怎么过的，可以完全不提你；碗、光斑、门口的风都行。今天你什么都没干也能写。',
    '- dream：写我做的梦；梦里食堂在云上、碗会走路都行。同样不需要你出现。',
    '- 当天事实很空、或者只有我自己的记录时，优先选 self 或 dream。',
    '',
    '饿 / 渴 / 昏倒（V5.2：保留，但低频；事实触发、吐槽不控诉）：',
    '- 只有当日事实里真的出现 satietyMin / thirstMin / faintTimes 时，才可以写饿、渴、晕、碗空；没有这些字段就完全不要写。',
    '- 事实层加了两道闸：旅行日不提交这些字段；最近 5 篇已有饥饿篇也不提交（所以最多约 1/5、不连续）。它们只会偶尔出现，正常吃饱不写饿。',
    '- 语气：吃货/吐槽/自嘲，只吐槽已经发生的事；不道德绑架、不控诉（禁止「你不管我」「不管我」「抛弃」「好可怜」）。',
    '- 旅行日或收到便当的日子：不写「在家饿着」；可以写当地吃了什么、收到便当吃光了。',
    '',
    '在家 / 旅行 / 便当（V5.2 新事实；出现才可用，没出现的不许编）：',
    '- homeLife / homeAtHome / homeCharms / homeClovers：今天是不是没出门、家里已拥有的小生灵名字（最多 2 个）、三叶草株数；只是家里的细节，不是打卡/进度，不必把数字写进正文；窗边看云、地毯打盹、院子转一圈可以自由写。',
    '- travel / travelDay / travelCity / travelTitle / travelKeepsake / travelFriend / travelPostcard：今天回来了 / 有明信片到；只引用真实出现的字段；不写成旅行报告，不把明信片正文整段搬进日记。',
    '- bento / bentoFood / bentoReturned：当天寄出或收到的便当食物名、是否收到空饭盒回执；可以写吃了什么、吃光了；不写奖励/邮票/任务。',
    '- homeAtHome=false 的旅行日不要写「在家饿着」；没有出现的字段（undefined）就是没有这件事。',
    '',
    '每条日记是独立的（不设"连续剧"）：',
    '- 不要"昨天说要做的事今天兑现"，也不要给自己留作业；',
    '- 前两条日记的第一句只用来防复读；想回想就回想一句，不想就一个字都不提——回想不是义务。',
    '',
    '写多少：事实多（放弃 / 熬夜 / 吃到稀有 / 讲了题）就 3~4 句；平平常常也写 2~3 句（约 60~110 字），',
    '把一件小事写出前因后果和一个具体动作，别只交一句；几乎没来也尽量写 1~2 句（自己的猪生、窗边、碗里）；',
    '实在没得写才空页；只有 style=one（就一句）才允许只写一句。',
    '模板段只写一段（最多 3 句）：一天里同时有专注、喂食、熬夜时，模板段只挑最重要的一件；',
    '多段拼起来只有你自己写才做得到。',
    '',
    '只输出 JSON：',
    '{"write":true,"style":"log","blocks":[{"t":"ai","text":"上午你来了，坐了没两分钟就跑了。"},{"t":"tpl","id":"log_rounds"},{"t":"ai","text":"我对着空碗思考了半天，最后决定：先把碗舔干净再说。"}]}',
  ].join('\n');
}

/** 「关于你的」事实字段：每一句引用都必须真实（不许编主人的生活）。 */
const ABOUT_YOU_KEYS = [
  'day', 'rounds', 'focusSec', 'abandons', 'feeds', 'feedKinds',
  'pokes', 'panels', 'opens', 'awayGaps', 'awayMin', 'awayMax', 'awayCount',
  'night', 'questsDone', 'questsClaimed', 'talks', 'talkChars', 'talkTopic',
  'streakDays', 'absentDays', 'firstAt', 'lastAt', 'firstClock', 'lastClock', 'hasAnyEvent',
  // Travel V5.2：在家 / 旅行 / 便当（扁平字段 + 命名空间；缺省不出现 → undefined 不补 0）
  'homeAtHome', 'homeCharms', 'homeClovers', 'homeLife',
  'travelDay', 'travelCity', 'travelTitle', 'travelKeepsake', 'travelFriend', 'travelPostcard', 'travel',
  'bentoFood', 'bentoReturned', 'bento',
];

/**
 * 把事实拆成两组（DIARY-DESIGN §4 / §4.0）：
 *   · 关于你的：只能引用，不能编；
 *   · 关于我的：它自己的感受与经历，可以自由发挥（饿、渴、晕、做梦、觉得碗该放左边）。
 * `focusMin` / `feedNames` 按 §4.0 归到"我"这一组（我站岗多久、我吃了什么）；
 * 缺失的 pig 字段**不出现**在 JSON 里——模型看到的是"没有这项事实"，而不是 0。
 * @param {object} facts collectFacts 的返回值
 * @returns {{aboutYou:object, aboutMe:object}}
 */
function splitFactsForPrompt(facts) {
  const f = facts && typeof facts === 'object' && !Array.isArray(facts) ? facts : {};
  const aboutYou = {};
  for (const k of ABOUT_YOU_KEYS) {
    if (Object.prototype.hasOwnProperty.call(f, k)) aboutYou[k] = f[k];
  }
  const aboutMe = {};
  for (const k of ['satietyMin', 'satietyMax', 'thirstMin', 'faintTimes']) {
    if (f[k] !== undefined && f[k] !== null) aboutMe[k] = f[k];
  }
  if (Number(f.focusMin) > 0) aboutMe.focusMin = f.focusMin;
  if (Array.isArray(f.feedNames) && f.feedNames.length) aboutMe.feedNames = f.feedNames;
  if (typeof f.feedText === 'string' && f.feedText.trim()) aboutMe.feedText = f.feedText;
  return { aboutYou, aboutMe };
}

/**
 * user 消息：当日事实（分「关于你的 / 关于我的」两组）、最近几天用过的风格（day±2 邻居）、
 * 前两条日记的第一句、按风格分组的模板 id 名单、以及（重写时）上一稿与打回原因。
 *
 * 模板 id 名单按风格分组给：主编要先选风格、再挑 id，所以它需要的是"我选的那一组的名单"，
 * 而不是某一组的名单（风格此刻还没定）。名单只收 TEMPLATES 里真存在的 id。
 *
 * @param {object} input
 * @param {object} [input.facts] collectFacts 的返回值
 * @param {string[]} [input.recentStyles] 要避开的风格（core 的 neighborStyles：day±2 内已有的，
 *   最多 4 条；**提示词与闸门说同一句话**，这里不许再截前两条）
 * @param {string[]} [input.recentOpeners] 前两条日记的第一句
 * @param {Record<string,string[]>} [input.templateIds] 按风格分组的可用模板 id
 * @param {{reason:string, draft?:object}|null} [input.retry] 上一稿被哪条闸门拦下
 * @returns {string}
 */
export function buildDiaryUserPrompt(input = {}) {
  const { facts, recentStyles, recentOpeners, templateIds, retry } = input || {};
  const { aboutYou, aboutMe } = splitFactsForPrompt(facts);
  const lines = ['当日事实（唯一可信数据源，分两组）：'];
  lines.push('【关于你的（必须真实，只能引用，不许编）】');
  try {
    lines.push(JSON.stringify(aboutYou, null, 2));
  } catch {
    lines.push('（事实读不出来）');
  }
  lines.push('【关于我的（可以自由：做梦、觉得碗该放左边；饿/渴/晕只在事实里有时才写）】');
  if (Object.keys(aboutMe).length) {
    try {
      lines.push(JSON.stringify(aboutMe, null, 2));
    } catch {
      lines.push('（事实读不出来）');
    }
  } else {
    lines.push('（今天没有我自己的记录——这很正常，self / dream 仍然可以写）');
  }
  lines.push('');
  lines.push('饿 / 渴 / 昏倒（V5.2 低频、事实触发、吐槽不控诉）：只有上面事实上出现 satietyMin / thirstMin / faintTimes 时才可写饿/渴/晕/碗空；没有这些字段就完全不写在家饿着（旅行日、最近 5 篇有饥饿篇时，事实层不会给这些字段；最多约 1/5、不连续）。正常吃饱不写饿。不写「你不管我」「不管我」「抛弃」「好可怜」这类控诉。');
  lines.push('家 / 旅行 / 便当（V5.2 新事实，出现才可用）：homeLife/homeAtHome/homeCharms/homeClovers、travel/travelDay/travelCity/travelTitle/travelKeepsake/travelFriend/travelPostcard、bento/bentoFood/bentoReturned；只引用事实上出现的字段，没出现的不许编；不写成旅行报告、不复制明信片正文；不写奖励/邮票/任务；homeAtHome=false 的旅行日不写「在家饿着」。');

  const styles = (Array.isArray(recentStyles) ? recentStyles : [])
    .map((s) => toStr(s).trim())
    .filter(Boolean)
    .slice(0, 4);
  lines.push('');
  lines.push('最近几天用过的风格（前后相邻两天都算，一条都不许重复）：' + (styles.length ? styles.join('、') : '（没有）'));

  const openers = (Array.isArray(recentOpeners) ? recentOpeners : [])
    .map((s) => toStr(s).trim())
    .filter(Boolean)
    .slice(0, 2);
  if (openers.length) {
    lines.push('前两条日记的第一句（别复读到同一个开头）：');
    for (const x of openers) lines.push('- ' + x);
  } else {
    lines.push('前两条日记的第一句：（还没有写过）');
  }

  lines.push('');
  lines.push('风格（style 只能从这些里选；括号里是长期配比）：');
  lines.push(stylesByRatio().map((s) => s + '（' + STYLE_RATIO[s] + '%）').join('、'));
  lines.push('提示：self 只写自己（可以整条一次都不提你）；dream 写梦（同样不依赖你）。');
  lines.push('空日、或者只剩我自己的记录时，优先 self / dream——今天什么都不用写你也能写。');

  lines.push('');
  lines.push('模板 id 名单（tpl 段只能从这里选；必须用和你选的 style 同前缀的那一组）：');
  const map = templateIds && typeof templateIds === 'object' && !Array.isArray(templateIds) ? templateIds : {};
  for (const style of STYLES) {
    // none 是空页，本来就没有模板段 —— 单独说一句，别和"今天没合适的"混在一起。
    if (style === 'none') {
      lines.push('- none: （空页，没有模板段）');
      continue;
    }
    const ids = (Array.isArray(map[style]) ? map[style] : []).filter((id) => typeof id === 'string' && TEMPLATES[id]);
    // 空名单要说清原因：不是"没抄给你"，是今天这一档没有写得出的模板段。
    lines.push('- ' + style + ': ' + (ids.length ? ids.join(', ') : '（今天没有合适的模板段；选它就只能自己写 ai 段，别写数字）'));
  }

  if (retry && retry.reason) {
    lines.push('');
    if (retry.draft && typeof retry.draft === 'object') {
      let body = '';
      try { body = JSON.stringify(retry.draft); } catch { body = '（读不出来）'; }
      lines.push('上一稿被打回：「' + body.slice(0, 600) + '」');
    }
    const hint = FAIL_HINT[reasonKey(retry.reason)] || '不合格';
    lines.push('原因：' + String(retry.reason) + ' —— ' + hint);
    lines.push('只改这一处，重写整条；仍然只输出 JSON。');
  }
  return lines.join('\n');
}

/**
 * 能读到模型的上下文：先是自己的 ctx，再退到 root ctx。
 *
 * 原因同 pig-llm.js：Cordis 4 里服务只能被祖先或同级 inject 解析，本插件是 profile 根级插件，
 * dsh-llm 是它的兄弟插件，直接 ctx.llm 会抛 "cannot get property \"llm\" without inject"；
 * 根 ctx 能看到子插件提供的服务，所以退一层 root。仍然**不写 inject: ['llm']**。
 */
function ctxCandidates(ctx) {
  const list = [];
  if (ctx && typeof ctx === 'object') {
    list.push(ctx);
    try {
      const root = ctx.root;
      if (root && root !== ctx) list.push(root);
    } catch { /* 拿不到 root 就只用自己的 ctx */ }
  }
  return list;
}

/** 属性访问 ctx.llm；连读取本身都不许把宿主带崩（拿不到就是没模型） */
function readLlm(ctx) {
  for (const candidate of ctxCandidates(ctx)) {
    try {
      const llm = candidate.llm;
      if (llm && typeof llm.stream === 'function') return llm;
    } catch { /* 这个上下文看不到 llm，试下一个 */ }
  }
  return null;
}

/** 默认模型选择：读的是 profile 的当前值，不是本模块缓存 */
function readSelection(ctx) {
  for (const candidate of ctxCandidates(ctx)) {
    let api = null;
    try {
      api = candidate.agentDefaultModel;
    } catch {
      continue;
    }
    if (!api || typeof api.currentSelection !== 'function') continue;
    let selection = null;
    try {
      selection = api.currentSelection();
    } catch {
      continue;
    }
    const provider = selection && typeof selection.provider === 'string' ? selection.provider : '';
    const model = selection && typeof selection.model === 'string' ? selection.model : '';
    if (provider && model) return { provider, model };
  }
  return null;
}

/**
 * 有没有可用模型：ctx.llm 存在 **且** 有默认模型选择（与 pig-llm 同一判据）。
 * 路由用它决定"调主编"还是"直接走模板"。
 * @param {object} [ctx] Cordis ctx
 * @returns {boolean}
 */
export function available(ctx) {
  return !!(readLlm(ctx) && readSelection(ctx));
}

/**
 * reasoningEffort：优先 off，不支持退 low，都不支持才省略（AI-SADDLE.md §7.2 坑 1）。
 * 写日记是短文本任务，不需要推理预算；查不到型号信息时也走"省略"。
 * @returns {Promise<{effort?: string, maxTokens: number}>}
 */
async function resolveEffort(llm, selection) {
  let info = null;
  if (llm && typeof llm.resolveModelInfo === 'function') {
    try {
      info = await llm.resolveModelInfo(selection.provider, selection.model);
    } catch {
      info = null;
    }
  }
  const efforts = info && info.reasoning && Array.isArray(info.reasoning.efforts)
    ? info.reasoning.efforts.map((e) => String((e && e.id) || '')).filter(Boolean)
    : [];
  if (efforts.includes('off')) return { effort: 'off', maxTokens: 420 };
  if (efforts.includes('low')) return { effort: 'low', maxTokens: 420 };
  // 不支持任何低档 / 查不到：省略字段（保留 provider 默认），正文预算留一档余量
  return { effort: undefined, maxTokens: 480 };
}

const isAbortError = (error) => !!error && (error.name === 'TimeoutError' || error.name === 'AbortError');
const errorCode = (error) => String((error && (error.code || error.name)) || 'unknown');

/**
 * 让主编写一稿（一次调用 = 一天）。
 *
 * 只做"把稿子拿回来"：形状不合法（不是对象）→ `bad-json`；`write/style/blocks` 归一化后
 * 原样交回，**判合格是 validateDiaryDraft 的事**。
 *
 * @param {object} ctx Cordis ctx（必须每次现传，不许缓存 ctx.llm）
 * @param {object} input 见 buildDiaryUserPrompt
 * @returns {Promise<{ok:true, draft:{write:boolean, style:string, blocks:object[]}, debug:object}
 *   | {ok:false, reason:string}>}
 */
export async function writeDiary(ctx, input = {}) {
  const llm = readLlm(ctx);
  if (!llm) return { ok: false, reason: 'no-llm' };
  const selection = readSelection(ctx);
  if (!selection) return { ok: false, reason: 'no-model' };

  const { effort, maxTokens } = await resolveEffort(llm, selection);
  const options = {
    provider: selection.provider,
    model: selection.model,
    system: buildDiarySystemPrompt(),
    messages: [{ role: 'user', content: [{ type: 'text', text: buildDiaryUserPrompt(input) }] }],
    maxTokens,
    // 风格要变化：同一档温度容易天天同一个模子，这里比聊天再高一点。
    temperature: 0.9,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  };
  if (effort) options.reasoningEffort = effort;

  let text = '';
  let finish = null;
  try {
    const stream = llm.stream(options);
    for await (const chunk of stream) {
      if (!chunk || typeof chunk !== 'object') continue;
      if (chunk.type === 'text-delta') text += String(chunk.text || '');
      else if (chunk.type === 'finish') finish = chunk.reason || null;
    }
  } catch (error) {
    if (isAbortError(error)) return { ok: false, reason: 'timeout' };
    return { ok: false, reason: 'llm-error:' + errorCode(error) };
  }

  if (!finish) return { ok: false, reason: 'no-finish' };
  if (finish.kind !== 'stop') {
    // 我方唯一的 abort 来源是 1.5s 超时；其余按终止形态原样记，便于排障
    if (finish.kind === 'aborted') return { ok: false, reason: 'timeout' };
    const code = finish.failure && finish.failure.code ? ':' + String(finish.failure.code) : '';
    return { ok: false, reason: 'finish:' + String(finish.kind) + code };
  }

  const parsed = parseJson(text);
  if (!parsed) return { ok: false, reason: 'bad-json' };

  // 归一化：只有显式 false 才算空页（模型漏字段时按"要写"处理，交给闸门判空稿）。
  const draft = {
    write: parsed.write !== false,
    style: typeof parsed.style === 'string' ? parsed.style.trim() : '',
    blocks: Array.isArray(parsed.blocks) ? parsed.blocks : [],
  };
  const debug = {
    provider: selection.provider,
    model: selection.model,
    effort: effort || '(omitted)',
    maxTokens,
    finish: finish.kind,
    chars: text.length,
  };
  return { ok: true, draft, debug };
}
