/**
 * 猪猪委托 · 数据表（M1：body / rhythm / focus 三维 + grow 长本事模板，共 22 条自动委托）
 *
 * 这一层只有数据，没有逻辑：
 *   - 加一条委托 = 加一行，不改判定代码
 *   - 基础池子搬自 design/quests-proto.mjs 的 POOL（M1 取 body/rhythm/focus 三个维度；
 *     grow 是 GROW_QUEST 模板，由宿主按周配额和题库填充）；
 *     其中 q_greet / q_look / q_exchange 已按真实事件名对齐，原型可能滞后
 *   - weight 是抽签基础权重；原型省略 weight 的条目在这里显式写 1
 *   - reward 保留：claim() 的返回值要带 reward（见 docs/QUEST-DESIGN.md §7.2）
 *
 * 展示字段（前端契约，docs/AI-CHAT.md / QUEST-DESIGN 的 UI 部分）：
 *   text      标题：动词开头、说人话、≤14 字
 *   how       可选补充说明：只写「标题看不出来的判定条件」；≤22 字
 *             （和它说话的单句上限一致，见 core/chat.js）。标题已经说清就留空（''），
 *             不要换句话重复。前端只在非空时渲染第二行。
 *   where     'canteen' | 'focus' | 'desktop' | 'none'（只决定按钮，不参与文案）
 *   doneLine  做完时它说的一句、≤16 字
 *
 * 文案术语硬规则（产品侧冻结）：
 *   - 不许出现内部词：弃权 → 放弃、换时长 → 改分钟数、
 *     三份一样的 → 同种食材、转个盘 → 饭点转盘
 *   - 标题必须是动词开头（点 / 喂 / 凑 / 打开 / 转 / 跑 / 离开 / 起来 / 换…）
 *   - 时间一律写 24 小时制（23:00 / 18:30），不写「十一点 / 六点半」；
 *     讲专注必须写「番茄钟」，不写「一轮 / 开钟」这些只有产品自己听得懂的简写
 *   - 不用跨夜才判的 absence 题：用户可能已经离开工位，奖励要等他回来才领得到
 *   - how 里出现的时间窗必须与 goal 里的 from/to 一致，不许手写两套；
 *     lunch / dinner 的窗口由 core/quests.js 的 MEAL_RULES 决定，这里是镜像，改 core 要同步。
 *
 * 判定字段（goal）的约定：
 *   counter  { kind, on, need, match? }   事件到达即计数
 *   flag     { kind, on, match? }         做过一次即达成
 *   window   { kind, on, from, to, need } 时间窗内的事件数（读时算）
 *   absence  { kind, of, from, to }       窗口内没有该类事件（窗口结束后才判）
 *   derived  { kind, rule }               复合规则，规则名见 DERIVED_RULES
 *   match    { 负载字段: 期望值 }          可选；match 列出的负载字段全部相等才认（如 panel.open.which）
 *   from / to 是 'HH:MM'，to 允许 '24:00'
 *
 * 可抽窗口（when，声明式，由 core/quests.js 的 drawable 解释）：
 *   when: { days: [0, 6] }        只在周日/周六抽（0=周日，6=周六）
 *   when: { before: '12:00' }     只在 12:00 前抽（左闭右开：11:59 可抽、12:00 不可）
 *   两者可组合；没有 when = 全天可抽；when 形状不合法也当“全天可抽”（宁可多抽，不要静默消池）。
 *
 * 为什么需要它：委托是“当天抽、当天做”。如果抽到的那一刻，纸条要求的窗口已经过去
 * （比如周三抽到「周末也来露个面」、15:00 抽到「上午跑完一轮番茄钟」），用户就只能干等或放弃。
 * 这张表只声明“什么时候可以抽”，不改判定规则，也不把题目延后到能做的日子。
 */

/** M1 启用的维度（顺序即抽签顺序：body → rhythm → third） */
export const DIMS = ['body', 'rhythm', 'focus', 'grow'];

/** 判定器认识的目标类型（grow 的 teach 由宿主对话收场时标 done） */
export const GOAL_KINDS = ['counter', 'flag', 'absence', 'derived', 'window', 'teach'];

/** 派生规则名：与 goal.rule 一一对应，交给 deriveProgress 解释 */
export const DERIVED_RULES = ['standup', 'weekend', 'nogiveup', 'away3', 'not25', 'lunch', 'dinner', 'nopause'];

// 带时间窗的 goal 先提出来：判定、抽签闸门与测试共用同一份窗口定义。
// 旧版这两张是 absence（23:00–24:00 别开电脑 / 18:30–24:00 别开新一轮），
// 要等窗口结束才判得出来，用户离开工位就没法当场领取。现在改成「截止前跑完一轮」
// 的正向窗口目标：跑完就立刻能领，不再需要熬到零点。
const GOAL_SLEEP_EARLY = { kind: 'window', on: 'focus.complete', from: '06:00', to: '23:00', need: 1 };
const GOAL_OFF_WORK = { kind: 'window', on: 'focus.complete', from: '06:00', to: '18:30', need: 1 };
const GOAL_AM = { kind: 'window', on: 'focus.complete', from: '06:00', to: '12:00', need: 1 };

/** 午饭/晚饭窗口文案：与 core/quests.js MEAL_RULES 同步（这里只做格式化） */
const mealHow = (from, to) => from + '–' + to + '，离开 20 分钟以上';

export const QUEST_POOL = [
  // —— 身体（零输入，随时可做）——
  { id: 'q_touch', dim: 'body', text: '点我五下', how: '', where: 'desktop', doneLine: '你摸了我五下，今天值了', goal: { kind: 'counter', on: 'pet.click', need: 5 }, reward: 'common', weight: 1 },
  { id: 'q_triple', dim: 'body', text: '连戳我三下', how: '', where: 'desktop', doneLine: '别戳了，我耳朵会红', goal: { kind: 'counter', on: 'pet.poke', need: 3 }, reward: 'common', weight: 1 },
  { id: 'q_feed', dim: 'body', text: '喂我一口', how: '', where: 'canteen', doneLine: '好吃，再来一口？', goal: { kind: 'counter', on: 'feed', need: 1 }, reward: 'common', weight: 1 },
  { id: 'q_exchange', dim: 'body', text: '凑三份同款，换份好的', how: '同种食材凑 3 份，换 1 份更好的', where: 'canteen', doneLine: '你居然真凑齐了', goal: { kind: 'counter', on: 'exchange', need: 1 }, reward: 'common', weight: 1 },
  { id: 'q_drag', dim: 'body', text: '把我拖到角落', how: '', where: 'desktop', doneLine: '这儿挺好，我待着', goal: { kind: 'flag', on: 'pet.drag' }, reward: 'common', weight: 1 },
  { id: 'q_pin', dim: 'body', text: '把我钉在桌上', how: '', where: 'desktop', doneLine: '钉住了，我跑不掉了', goal: { kind: 'flag', on: 'panel.pin' }, reward: 'common', weight: 0.7 },
  { id: 'q_look', dim: 'body', text: '打开食堂看一眼', how: '', where: 'none', doneLine: '来啦，看看今天有什么', goal: { kind: 'flag', on: 'panel.open', match: { which: 'canteen' } }, reward: 'common', weight: 1 },
  { id: 'q_wheel', dim: 'body', text: '转一次饭点转盘', how: '', where: 'canteen', doneLine: '转盘转了，看运气吧', goal: { kind: 'counter', on: 'wheel', need: 1 }, reward: 'common', weight: 0.8 },

  // —— 节奏（时间/作息，最贴近日常）——
  { id: 'q_lunch', dim: 'rhythm', text: '中午离开电脑吃个饭', how: mealHow('11:30', '13:30'), where: 'none', doneLine: '吃上了就好', goal: { kind: 'derived', rule: 'lunch' }, reward: 'rare', weight: 1, when: { before: '13:10' } },
  // 23:00 截止、22:30 停止抽：22:59 抽到只剩 1 分钟，按默认 25 分钟一轮根本跑不完。
  // 跑完这轮立刻可领，不再有“等今晚过了才知道”的跨夜领奖。
  { id: 'q_sleep_early', dim: 'rhythm', text: '23:00 前跑完一轮番茄钟', how: '', where: 'focus', doneLine: '赶在 23:00 前跑完，厉害', goal: GOAL_SLEEP_EARLY, reward: 'rare', weight: 1, when: { before: '22:30' } },
  { id: 'q_greet', dim: 'rhythm', text: '点我一下，打个招呼', how: '', where: 'desktop', doneLine: '你来啦', goal: { kind: 'counter', on: 'pet.click', need: 1 }, reward: 'common', weight: 1 },
  { id: 'q_standup', dim: 'rhythm', text: '跑完一轮番茄钟，起来走走', how: '完成一轮番茄钟 + 离开电脑 10 分钟以上', where: 'focus', doneLine: '站起来了，腰好受点', goal: { kind: 'derived', rule: 'standup' }, reward: 'rare', weight: 1, when: { before: '22:30' } },
  { id: 'q_dinner', dim: 'rhythm', text: '晚上离开电脑吃个饭', how: mealHow('18:00', '19:30'), where: 'none', doneLine: '热乎的，好', goal: { kind: 'derived', rule: 'dinner' }, reward: 'rare', weight: 1, when: { before: '19:10' } },
  // 18:30 截止、18:00 停止抽（同样留 30 分钟给默认 25 分钟的一轮）；跑完即可领取。
  { id: 'q_off_work', dim: 'rhythm', text: '18:30 前跑完一轮番茄钟', how: '', where: 'focus', doneLine: '赶在 18:30 前跑完，顺', goal: GOAL_OFF_WORK, reward: 'ticket', weight: 1, when: { before: '18:00' } },
  { id: 'q_weekend', dim: 'rhythm', text: '周末也来露个面', how: '', where: 'none', doneLine: '周末还来看我', goal: { kind: 'derived', rule: 'weekend' }, reward: 'rare', weight: 0.6, when: { days: [6, 0] } },
  { id: 'q_water', dim: 'rhythm', text: '起来三次，顺便喝水', how: '离开电脑 10 分钟以上，共 3 次', where: 'none', doneLine: '你喝了吗，我当你喝了', goal: { kind: 'derived', rule: 'away3' }, reward: 'common', weight: 1 },
  { id: 'q_slow', dim: 'rhythm', text: '换个番茄钟时长', how: '跑完一轮番茄钟，且不是 25 分钟', where: 'focus', doneLine: '换个时长，脑子也换个挡', goal: { kind: 'derived', rule: 'not25' }, reward: 'common', weight: 1, when: { before: '22:30' } },

  // —— 专注（不限开发场景）——
  // 这一组都要“跑完一轮番茄钟 / 不放弃 / 不暂停 / 换时长”：按默认 25 分钟留够余量再抽，
  // 22:30 后不再发单轮题、21:30 后不再发两轮题，避免抽到却来不及跑完。
  { id: 'q_round1', dim: 'focus', text: '陪我跑完一轮番茄钟', how: '', where: 'focus', doneLine: '一轮到手', goal: { kind: 'counter', on: 'focus.complete', need: 1 }, reward: 'rare', weight: 1, when: { before: '22:30' } },
  { id: 'q_round2', dim: 'focus', text: '陪我跑完两轮番茄钟', how: '', where: 'focus', doneLine: '两轮，够了', goal: { kind: 'counter', on: 'focus.complete', need: 2 }, reward: 'rare', weight: 1, when: { before: '21:30' } },
  { id: 'q_nogiveup', dim: 'focus', text: '今天不点放弃，跑完一轮番茄钟', how: '', where: 'focus', doneLine: '你没放弃，我记着', goal: { kind: 'derived', rule: 'nogiveup' }, reward: 'ticket', weight: 1, when: { before: '22:30' } },
  // q_am 再收紧到 11:30：12:00 是判定窗口的终点，11:59 抽到只剩 1 分钟，一轮 25 分钟根本跑不完。
  { id: 'q_am', dim: 'focus', text: '上午跑完一轮番茄钟', how: '', where: 'focus', doneLine: '上午就搞定，顺', goal: GOAL_AM, reward: 'rare', weight: 1, when: { before: '11:30' } },
  { id: 'q_nopause', dim: 'focus', text: '跑完一轮番茄钟，中途不暂停', how: '', where: 'focus', doneLine: '一口气跑完，厉害', goal: { kind: 'derived', rule: 'nopause' }, reward: 'common', weight: 1, when: { before: '22:30' } },
];

/**
 * 「长本事」模板委托（不在 QUEST_POOL 里，由宿主按周配额和题库填充）。
 *
 * 它不靠事件判定：`goal.kind === 'teach'`，宿主在 /quests/chat 收场时直接标 doneAt；
 * `text` 由宿主换成当天题库的题面，`meta` 里带 questionId/hint 供前端展示与复习。
 * 奖励是 knowledge（只记账，不发食材，防止为了食材刷题）。
 */
export const GROW_QUEST = {
  id: 'grow-teach',
  dim: 'grow',
  text: '',                       // 由宿主填成题库里的题面
  // 长本事没有判定条件可写（讲完就算），「讲讲看 ›」按钮已经说明下一步；
  // 第三次文案反馈的结论：how 留空，卡片单行，不再写「讲完，陪它聊几句」解释功能。
  how: '',
  where: 'none',
  doneLine: '我记下了，讲得挺好',
  // minChars 只为防空（至少 1 字），不拦短答：题库里大量「起个名字 / 形容一下」的题，
  // 「蓝天炒白云」5 个字就是最好的答案形态；奖励只有 knowledge，不发食材，没人有动机灌水。
  goal: { kind: 'teach', minChars: 1 },
  reward: { kind: 'knowledge' },  // 只记账，不发食材
  needs: 'text',
};
