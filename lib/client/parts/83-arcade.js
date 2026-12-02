// =====================================================================
// 游乐园 · 猜词（83-arcade.js）：食堂第四个页签，一页一天（docs/ARCADE-WORD-DESIGN.md §6）
//
// 契约（2026-12-03 冻结，后端按此实现）：
//   /state.arcade = {
//     day: '2026-12-03', count: 7, solved: false,
//     asks: [{ q: '是能吃的吗', a: '不是' }],
//     word: '',                 // 未猜中恒为空串；solved=true 才有值
//     reward: null,             // 猜中后 { key, name, rarity }
//   }
//   POST /arcade/word { text }
//     → { ok:true, a:'是'|'不是'|'不好说', solved:boolean, arcade:{...} }
//     → { ok:false, reason:'solved-today'|'empty'|'too-long'|'readonly' }
//
// 四条硬规矩（设计稿 §6 + 本轮验收）：
//   1) 两个输入框（问 / 猜）都发同一个接口；猜中后只禁用，不隐藏；
//   2) 未猜中时答案词绝不出现在页面任何位置——word 只在 solved=true 时才渲；
//   3) 等模型先显示「它想了想…」，1.5 秒不回来就落成「不好说」，不让人干等；
//   4) 列表保留全部问答，只折叠更早的；新问答追加后自动滚到底。
//
// 为什么直接 fetch 而不走 Panels 的 act()：act() 会把响应当成整份 /state 覆盖进 st，
// 而 /arcade/word 只返回 { ok, a, solved, arcade }。这里成功后把 arcade 记进本地
// 覆盖层，下一次 /state 轮询若带上同一天的数据会自然对齐；后端未接上时面板也不会空。
// =====================================================================
const ARCADE_ANS_CLASS = { '是': 'yes', '不是': 'no', '不好说': 'unsure' };
const ARCADE_RAR_LABEL = { common: '普通', rare: '稀有', epic: '史诗', legendary: '传说' };
const ARCADE_TEXT_MAX = 200;      // 与输入框 maxLength 同值；服务端再判一次 too-long
const ARCADE_THINK_MS = 1500;     // 超过它先答「不好说」（设计稿 §6）
const ARCADE_HARD_MS = 8000;      // 请求彻底没回来：收掉等待行，按「不好说」落一行，别一直锁着
const ARCADE_FOLD_AT = 7;         // 全量超过 7 条才折叠
const ARCADE_FOLD_KEEP = 5;       // 折叠时默认留最近 5 条

/** 回答 → 三色 class；未知回答返回空串（渲染成铅笔灰，不猜颜色）。 */
function arcadeAnswerClass(a) {
  return ARCADE_ANS_CLASS[String(a || '').trim()] || '';
}

/** asks 洗净：坏条目跳过，q 为空的行不渲染（绝不出现 undefined/NaN 行）。 */
function arcadeAsksOf(arcade) {
  const list = arcade && Array.isArray(arcade.asks) ? arcade.asks : [];
  const out = [];
  for (const it of list) {
    if (!it || typeof it !== 'object') continue;
    const q = String(it.q || '').trim();
    if (!q) continue;
    out.push({ q, a: String(it.a || '').trim() });
  }
  return out;
}

/** 本地兜底：响应里没带 arcade 时自己追加一行，count = 原 count + 1。 */
function arcadeAppend(base, text, a, solved) {
  const b = base && typeof base === 'object' ? base : {};
  return Object.assign({}, b, {
    count: Math.max(0, Math.floor(Number(b.count) || 0)) + 1,
    solved: !!solved,
    asks: arcadeAsksOf(b).concat([{ q: String(text), a: String(a || '') }]),
  });
}

/** 失败原因 → 纸面上的一句话（不弹窗，不打断）。 */
function arcadeErrText(res) {
  const r = res && res.reason;
  return r === 'solved-today' ? '今天已经猜出来了，明天吧'
    : r === 'empty' ? '先写一句再问'
      : r === 'too-long' ? '太长了，精简一点'
        : r === 'readonly' ? '存档只读，先问不了'
          : '没问成，再试一次';
}

/**
 * 猜词页。
 * props.st —— /state 快照（只读；本组件不写回父级状态）。
 * 本地覆盖层 local 只记「本次打开期间服务端返回的 arcade」，切走再回来是新的挂载，
 * 自然回到 /state 那一份——这就是「它记得你问过什么」的落点。
 */
function ArcadePage(props) {
  const st = (props && props.st) || {};
  const server = st.arcade && typeof st.arcade === 'object' ? st.arcade : {};

  const [local, setLocal] = useState(null);
  const [askText, setAskText] = useState('');
  const [guessText, setGuessText] = useState('');
  const [pending, setPending] = useState(null);   // { text, answer:'' }  answer='' → 它想了想…
  const [error, setError] = useState('');
  const [openEarlier, setOpenEarlier] = useState(false);
  const listRef = useRef(null);
  const thinkTimer = useRef(0);
  const hardTimer = useRef(0);
  const reqSeq = useRef(0);
  const alive = useRef(true);
  useEffect(() => () => {
    alive.current = false;
    if (thinkTimer.current) window.clearTimeout(thinkTimer.current);
    if (hardTimer.current) window.clearTimeout(hardTimer.current);
  }, []);

  // 同一天才认同本地覆盖层；count 更大说明服务端更新（另一处问过），以服务端为准。
  const localUsable = !!local && (!local.day || !server.day || local.day === server.day)
    && Number(local.count || 0) >= Number(server.count || 0);
  const arc = localUsable ? local : server;

  const asks = arcadeAsksOf(arc);
  const solved = !!arc.solved;
  const count = Number.isFinite(Number(arc.count)) ? Math.max(0, Math.floor(Number(arc.count))) : asks.length;
  // 未猜中时 word 一律当空串：页面任何位置都不许把服务端藏的那个词带出来。
  const word = solved && typeof arc.word === 'string' ? arc.word.trim() : '';
  const reward = arc.reward && typeof arc.reward === 'object' && !Array.isArray(arc.reward) ? arc.reward : null;
  const rewardKey = reward && typeof reward.key === 'string' ? reward.key : '';
  const rewardName = reward && reward.name ? String(reward.name) : '';
  const rewardRarity = reward && ARCADE_RAR_LABEL[reward.rarity] ? reward.rarity : '';
  const rewardItem = rewardKey && st.catalog ? st.catalog[rewardKey] : null;
  const busy = !!pending;

  // 新问答追加 / 等待行落定后自动滚到底（保留全部历史，但视线永远在最新一行）。
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [asks.length, pending && pending.answer, solved]);

  const clearTimers = () => {
    if (thinkTimer.current) { window.clearTimeout(thinkTimer.current); thinkTimer.current = 0; }
    if (hardTimer.current) { window.clearTimeout(hardTimer.current); hardTimer.current = 0; }
  };

  const submit = (kind) => {
    const raw = kind === 'guess' ? guessText : askText;
    const text = String(raw || '').trim();
    if (solved || busy) return;
    if (!text) { setError('先写一句再问'); return; }
    if (text.length > ARCADE_TEXT_MAX) { setError('太长了，精简一点'); return; }
    setError('');
    if (kind === 'guess') setGuessText(''); else setAskText('');
    const seq = reqSeq.current + 1;
    reqSeq.current = seq;
    clearTimers();
    setPending({ text, answer: '' });
    // 1.5 秒不回来就先落「不好说」；后端真回来时整段 arcade 会覆盖这一行。
    thinkTimer.current = window.setTimeout(() => {
      thinkTimer.current = 0;
      if (!alive.current || seq !== reqSeq.current) return;
      setPending((p) => (p && !p.answer ? Object.assign({}, p, { answer: '不好说' }) : p));
    }, ARCADE_THINK_MS);
    // 再久就收掉等待行，按「不好说」落进本地；否则按钮会一直锁着，像卡死。
    hardTimer.current = window.setTimeout(() => {
      hardTimer.current = 0;
      if (!alive.current || seq !== reqSeq.current) return;
      setLocal((cur) => arcadeAppend(cur || server, text, '不好说', false));
      setPending(null);
    }, ARCADE_HARD_MS);

    fetch(API + '/arcade/word', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text }),
    })
      .then((r) => r.json())
      .then((j) => {
        if (!alive.current || seq !== reqSeq.current) return;
        clearTimers();
        if (j && j.ok) {
          // 契约给了 arcade 就用它（含服务端 count / asks / reward）；没给就本地追加一行。
          if (j.arcade && typeof j.arcade === 'object') setLocal(j.arcade);
          else setLocal((cur) => arcadeAppend(cur || server, text, j.a, !!j.solved));
          setPending(null);
          setError('');
          return;
        }
        setPending(null);
        setError(arcadeErrText(j));
      })
      .catch(() => {
        if (!alive.current || seq !== reqSeq.current) return;
        clearTimers();
        setPending(null);
        setError('没连上，再试一次');
      });
  };

  const stop = (e) => e.stopPropagation();
  const onInputKey = (kind) => (e) => {
    // DSH 有全局快捷键：输入框自己吃掉事件，别让打字变成开关面板 / 开番茄钟。
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); submit(kind); }
  };

  const inputRow = (kind, value, setValue, placeholder) => {
    const show = String(value || '').trim();
    return h('div', { className: 'spg-arcade-form' },
      h('input', {
        className: 'spg-arcade-inp',
        type: 'text',
        value,
        placeholder,
        maxLength: ARCADE_TEXT_MAX,
        disabled: solved,
        'aria-label': placeholder,
        onPointerDown: stop,
        onMouseDown: stop,
        onClick: stop,
        onKeyDown: onInputKey(kind),
        onChange: (e) => setValue(e.target.value),
      }),
      h('button', {
        className: 'spg-arcade-send',
        type: 'button',
        disabled: solved || busy || !show,
        onClick: (e) => { e.stopPropagation(); submit(kind); },
      }, kind === 'guess' ? '猜' : '问'),
    );
  };

  // 折叠只影响「更早的」：默认留最近 5 条，点一下展开全部；展开后还能收回去。
  const folded = !openEarlier && asks.length > ARCADE_FOLD_AT;
  const hiddenCount = folded ? asks.length - ARCADE_FOLD_KEEP : 0;
  const shown = folded ? asks.slice(hiddenCount) : asks;

  const rows = shown.map((it, i) => h('div', { className: 'spg-arcade-ask', key: 'a' + (hiddenCount + i) },
    h('span', { className: 'spg-arcade-who' }, '你'),
    h('span', { className: 'spg-arcade-q' }, it.q),
    h('span', { className: 'spg-arcade-a ' + (arcadeAnswerClass(it.a) || 'thinking') }, it.a || '不好说'),
  ));

  const pendingRow = pending
    ? h('div', { className: 'spg-arcade-ask pending', key: 'pending' },
        h('span', { className: 'spg-arcade-who' }, '你'),
        h('span', { className: 'spg-arcade-q' }, pending.text),
        h('span', { className: 'spg-arcade-a ' + (pending.answer ? arcadeAnswerClass(pending.answer) : 'thinking') },
          pending.answer || '它想了想…'),
      )
    : null;

  const list = asks.length || pending
    ? h('div', { className: 'spg-arcade-list', ref: listRef },
        asks.length > ARCADE_FOLD_AT
          ? h('button', {
              className: 'spg-arcade-more',
              type: 'button',
              onClick: () => setOpenEarlier((v) => !v),
            }, openEarlier ? '收起更早的' : '更早的 ' + (asks.length - ARCADE_FOLD_KEEP) + ' 问')
          : null,
        ...rows,
        pendingRow,
      )
    : h('div', { className: 'spg-arcade-empty' }, '它守着一个词，等你自己问出来。');

  const win = solved
    ? h('div', { className: 'spg-arcade-win' },
        h('span', { className: 'spg-arcade-stamp', 'aria-label': '猜中了' }, '猜中了'),
        word ? h('div', { className: 'spg-arcade-word' }, word) : null,
        h('div', { className: 'spg-arcade-hum' }, '……被你逮住了。就是它。'),
        rewardKey || rewardName
          ? h('div', { className: 'spg-arcade-reward' },
              rewardKey
                ? foodImg(rewardKey, 26, (rewardItem && rewardItem.emoji) || '🍽')
                : h('span', { className: 'spg-arcade-reward-emoji' }, '🍽'),
              h('span', { className: 'spg-arcade-reward-name' }, rewardName || '一份吃的'),
              rewardRarity
                ? h('span', { className: 'spg-arcade-rar ' + rewardRarity }, ARCADE_RAR_LABEL[rewardRarity])
                : null,
            )
          : null,
        h('div', { className: 'spg-arcade-tomorrow' }, '明天吧，换一个词。'),
      )
    : null;

  return h('div', { className: 'spg-arcade-page' },
    h('div', { className: 'spg-arcade-paper' },
      h('div', { className: 'spg-arcade-top' },
        h('span', { className: 'spg-arcade-title' }, '它藏了一个词'),
        // 第 N 问直接取服务端 count：asks 可能被折叠/截断，不能拿数组长度当「第几问」。
        h('span', { className: 'spg-arcade-count' }, '第 ' + count + ' 问'),
      ),
      solved ? win : list,
      error ? h('div', { className: 'spg-arcade-err', role: 'status' }, error) : null,
      // 两个输入框永远在：猜中后禁用（不是隐藏），让「今天结束了」这件事有实体。
      inputRow('ask', askText, setAskText, '问它一句…'),
      h('div', { className: 'spg-arcade-or' }, '或者'),
      inputRow('guess', guessText, setGuessText, '我猜是……'),
    ),
  );
}
