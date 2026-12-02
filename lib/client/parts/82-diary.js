// =====================================================================
// 猪猪日记（82-diary.js）：食堂第三个页签，一页一天（docs/DIARY-DESIGN.md §8）
//
// 契约（2026-12-02 冻结，后端按此实现）：
//   /state.diary = { entries: [{ day:'YYYY-MM-DD', style, source, text, at }], today:'YYYY-MM-DD' }
//   POST /diary/compose { day } → { ok:true, entry } | { ok:false, reason:'bad-day'|'future-day'|'no-facts' }
//
// 三条硬规矩：
//   1) 打开只停在昨天（今天还没过完，不写）；右翻最多到昨天，左翻最多回 365 天；
//   2) 一页一天，正文按 text 里的空行/换行分段渲染（一个 block 一段）；text 为空就是空页
//      ——不渲染任何段落节点，也不写任何占位字；
//   3) 翻到没有条目的日子才惰性生成，生成中最多等 1.5 秒；失败也只显示空页，不报错。
//
// 为什么不走 Panels 里的 act()：act() 会把响应当成整份 /state 覆盖进 st，
// 而 /diary/compose 只返回 { ok, entry }。这里直接 fetch，成功后把 entry 记进本地缓存，
// 下一次 /state 轮询若带上同一天，自然对齐；即使后端还没接上，也不会把面板打空。
// =====================================================================
const DIARY_DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DIARY_MAX_BACK = 365;   // 存档只留 365 天事实，再往前翻也不会写出内容

/** 'YYYY-MM-DD' → UTC 零点毫秒；非法（含 2 月 31 日这种被 Date 归一化的）返回 NaN。 */
function diaryDayMs(day) {
  const m = DIARY_DAY_RE.exec(String(day || ''));
  if (!m) return NaN;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return NaN;
  const ms = Date.UTC(y, mo - 1, d);
  // 回环比对：库里若出现 2026-02-31，Date.UTC 会悄悄归一成 3 月 3 日，翻页刻度就会跳。
  return diaryDayFromMs(ms) === m[1] + '-' + m[2] + '-' + m[3] ? ms : NaN;
}

/** UTC 毫秒 → 'YYYY-MM-DD'（按 UTC 取回，和 diaryDayMs 同一套口径）。 */
function diaryDayFromMs(ms) {
  const d = new Date(ms);
  return d.getUTCFullYear() + '-' +
    String(d.getUTCMonth() + 1).padStart(2, '0') + '-' +
    String(d.getUTCDate()).padStart(2, '0');
}

/** 日期前后平移 N 天。day 非法时原样返回，调用方不会拿到 NaN/undefined。 */
function diaryShift(day, delta) {
  const ms = diaryDayMs(day);
  if (!Number.isFinite(ms)) return String(day || '');
  return diaryDayFromMs(ms + Number(delta || 0) * 86400000);
}

/** 状态里的 today；缺失/损坏时退回本机日期，保证页签永远能打开。 */
function diaryTodayOf(diary) {
  const t = diary && typeof diary === 'object' ? String(diary.today || '') : '';
  if (DIARY_DAY_RE.test(t)) return t;
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

/** 顶部刻度：只有「月/日」，不写年份（12/01）。 */
function diaryTick(day) {
  const m = DIARY_DAY_RE.exec(String(day || ''));
  return m ? m[2] + '/' + m[3] : '';
}

/** /state.diary.entries → { 'YYYY-MM-DD': entry }；坏条目直接跳过，绝不渲染 undefined。 */
function diaryEntryMap(diary) {
  const out = {};
  const list = diary && Array.isArray(diary.entries) ? diary.entries : [];
  for (const e of list) {
    if (!e || typeof e !== 'object') continue;
    const day = String(e.day || '');
    if (!DIARY_DAY_RE.test(day) || !Number.isFinite(diaryDayMs(day))) continue;
    out[day] = e;
  }
  return out;
}

/**
 * 日记页：一页一天。
 * props.st —— /state 快照（只读；本组件不写回父级状态）。
 * 组件自己的 day 只在挂载时取「昨天」：切走再回来是新的挂载，自然回到昨天。
 */
function DiaryPage(props) {
  const st = (props && props.st) || {};
  const diary = st.diary && typeof st.diary === 'object' ? st.diary : {};
  const today = diaryTodayOf(diary);
  const latest = diaryShift(today, -1);                       // 只能翻到昨天
  const earliest = diaryShift(latest, -DIARY_MAX_BACK);
  const serverMap = diaryEntryMap(diary);

  const [day, setDay] = useState(latest);
  const [extra, setExtra] = useState({});                     // 本次打开期间生成出来的条目
  const [writing, setWriting] = useState(false);
  const tried = useRef({});                                   // 生成失败也别每秒重试
  const reqSeq = useRef(0);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  const entryOf = (d) => extra[d] || serverMap[d] || null;

  // 翻到没写过的日子才生成；已有条目直接渲染。最多等 1.5 秒，之后先把「它正在写…」收掉。
  useEffect(() => {
    reqSeq.current += 1;                                      // 翻页即作废上一天还在等的请求
    const seq = reqSeq.current;
    if (entryOf(day) || tried.current[day] || day > latest || day < earliest) {
      setWriting(false);
      return undefined;
    }
    tried.current[day] = true;
    setWriting(true);
    let timer = 0;
    const finish = (entry) => {
      if (!alive.current) return;
      window.clearTimeout(timer);
      if (entry && typeof entry === 'object' && DIARY_DAY_RE.test(String(entry.day || ''))) {
        setExtra((prev) => (prev[entry.day] ? prev : Object.assign({}, prev, { [entry.day]: entry })));
        // 服务端未接 diary 时（404/坏 JSON）也走这里：entry 为空，页面上什么都不留。
      }
      if (seq === reqSeq.current) setWriting(false);
    };
    timer = window.setTimeout(() => finish(null), 1500);
    fetch(API + '/diary/compose', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ day }),
    })
      .then((r) => r.json())
      .then((j) => finish(j && j.ok && j.entry ? j.entry : null))
      .catch(() => finish(null));
    return () => { window.clearTimeout(timer); };
    // 只按「翻到哪一天」触发：轮询换 st 不重发生成请求；tried 兜住失败后的重复调用。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day, latest, earliest]);

  const entry = entryOf(day);
  const body = entry && typeof entry.text === 'string' ? entry.text : '';
  // 分段：core 的 renderBlocks 用 '\n\n' 落盘，旧条目里也有单个 '\n'——两种都算段边界。
  // 每段一个 .spg-diary-p，段距由 CSS 给（0.6em），不靠空行撑。
  const paragraphs = body ? body.split(/\n+/).map((s) => s.trim()).filter(Boolean) : [];
  const canPrev = day > earliest;
  const canNext = day < latest;
  const go = (delta) => {
    if (delta < 0 && !canPrev) return;
    if (delta > 0 && !canNext) return;
    setDay(diaryShift(day, delta));
  };

  return h('div', { className: 'spg-diary-page' },
    h('div', { className: 'spg-diary-paper' },
      h('div', { className: 'spg-diary-date' }, diaryTick(day)),
      writing ? h('div', { className: 'spg-diary-writing', role: 'status' }, '它正在写…') : null,
      // 一段一行；空 text 时 paragraphs 为空数组，这里真的什么都不渲染。
      h('div', { className: 'spg-diary-body' },
        paragraphs.map((p, i) => h('div', { className: 'spg-diary-p', key: 'p' + i }, p))),
      h('button', {
        className: 'spg-diary-arrow prev',
        type: 'button',
        'aria-label': '前一天',
        disabled: !canPrev,
        onClick: () => go(-1),
      }, '‹'),
      h('button', {
        className: 'spg-diary-arrow next',
        type: 'button',
        'aria-label': '后一天',
        disabled: !canNext,
        onClick: () => go(1),
      }, '›'),
      // 纸的左右边缘也能翻：没按钮那么显眼，但点和箭头等价。
      h('button', {
        className: 'spg-diary-edge prev',
        type: 'button',
        tabIndex: -1,
        'aria-label': '前一天',
        disabled: !canPrev,
        onClick: () => go(-1),
      }),
      h('button', {
        className: 'spg-diary-edge next',
        type: 'button',
        tabIndex: -1,
        'aria-label': '后一天',
        disabled: !canNext,
        onClick: () => go(1),
      }),
    ),
  );
}
