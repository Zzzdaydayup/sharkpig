// =====================================================================
// R71 对话 + 设置（85-chat-settings.js）
//
// 为什么是面板而不是气泡：对话要历史、输入、表情包；设置要一组开关和提示词。
// 两者都复用 Panels 的 panel 壳（root/head/act/busy），不新增第二套浮层。
// =====================================================================

function SpgChatPage(props) {
  const st = props.st || {};
  const act = props.act;
  const busy = !!props.busy;
  const chat = st.chat || {};
  const messages = Array.isArray(chat.messages) ? chat.messages : [];
  const memes = Array.isArray(st.memes) ? st.memes : [];
  const [input, setInput] = React.useState('');
  const [memeOpen, setMemeOpen] = React.useState(false);
  const [sending, setSending] = React.useState(false);
  const listRef = React.useRef(null);

  React.useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    try { el.scrollTop = el.scrollHeight; } catch { /* ignore */ }
  }, [messages.length, sending]);

  const memeUrl = (name) => {
    const hit = memes.find((m) => m && m.name === name);
    return hit ? hit.url : '/sharkpig-games/meme/' + encodeURIComponent(name) + '.png';
  };

  const send = async (meme) => {
    if (sending || busy) return;
    const text = String(input || '').trim();
    if (!text && !meme) return;
    setSending(true);
    setMemeOpen(false);
    setInput('');
    try { await act('/chat', meme ? { meme } : { text }); } finally { setSending(false); }
  };

  return h('div', { className: 'spg-chat' },
    h('div', { className: 'spg-chat-list', ref: listRef, 'aria-live': 'polite' },
      messages.length === 0
        ? h('div', { className: 'spg-chat-empty' },
            h('div', { className: 'spg-chat-empty-emoji' }, '🐷'),
            h('div', null, '我在这儿。想说什么都行，或者发张表情。'))
        : messages.map((m, i) => {
            const mine = m.who === 'user';
            return h('div', { key: i, className: 'spg-chat-row' + (mine ? ' mine' : '') },
              h('div', { className: 'spg-chat-bubble' },
                m.meme ? h('img', {
                  className: 'spg-chat-meme',
                  src: memeUrl(m.meme),
                  alt: m.meme,
                  draggable: false,
                  onError: (e) => { try { e.currentTarget.style.display = 'none'; } catch { /* ignore */ } },
                }) : null,
                m.text ? h('span', { className: 'spg-chat-text' }, m.text) : null,
              ),
            );
          }),
      sending
        ? h('div', { className: 'spg-chat-row' },
            h('div', { className: 'spg-chat-bubble spg-chat-thinking' }, '它想了想…'))
        : null,
    ),
    memeOpen
      ? h('div', { className: 'spg-chat-memes' },
          memes.map((m) => h('button', {
            key: m.name,
            type: 'button',
            className: 'spg-chat-meme-btn',
            title: m.name,
            onClick: () => { void send(m.name); },
          }, h('img', { src: m.url, alt: m.name, draggable: false }))),
        )
      : null,
    h('div', { className: 'spg-chat-composer' },
      h('button', {
        type: 'button',
        className: 'spg-chat-sticker' + (memeOpen ? ' on' : ''),
        title: '发表情',
        'aria-label': '发表情',
        onClick: () => setMemeOpen((v) => !v),
      }, '😀'),
      h('input', {
        className: 'spg-chat-input',
        type: 'text',
        maxLength: 300,
        placeholder: '跟它说点什么…',
        value: input,
        disabled: sending,
        onChange: (e) => setInput(e.target.value),
        onKeyDown: (e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            void send('');
          }
        },
      }),
      h('button', {
        type: 'button',
        className: 'spg-chat-send',
        disabled: sending || (!String(input || '').trim()),
        onClick: () => { void send(''); },
      }, '发送'),
    ),
  );
}

function SpgSettingsPage(props) {
  const st = props.st || {};
  const act = props.act;
  const busy = !!props.busy;
  const s = st.settings || {};
  const [chatPrompt, setChatPrompt] = React.useState(String(s.chatPrompt || ''));
  const [whisperPrompt, setWhisperPrompt] = React.useState(String(s.whisperPrompt || ''));
  const [saved, setSaved] = React.useState('');

  React.useEffect(() => {
    setChatPrompt(String(s.chatPrompt || ''));
    setWhisperPrompt(String(s.whisperPrompt || ''));
  }, [s.chatPrompt, s.whisperPrompt]);

  const toggle = (key) => {
    if (busy) return;
    if (key === 'desktop') {
      if (s.desktop) {
        try { window.__spgCloseDesktop && window.__spgCloseDesktop(); } catch { /* ignore */ }
        void act('/settings', { desktop: false });
        return;
      }
      void (async () => {
        let ok = false;
        try { ok = !!(window.__spgOpenDesktop && await window.__spgOpenDesktop()); } catch { ok = false; }
        if (ok) await act('/settings', { desktop: true });
        else {
          setSaved('当前浏览器不支持置顶桌面窗，试试 Chrome/Edge');
          window.setTimeout(() => setSaved(''), 2200);
        }
      })();
      return;
    }
    void act('/settings', { [key]: !s[key] });
  };
  const savePrompt = async (key, value) => {
    if (busy) return;
    const res = await act('/settings', { [key]: String(value || '') });
    setSaved(res && res.ok === false ? '没保存成功：' + (res.reason || '') : '已保存');
    window.setTimeout(() => setSaved(''), 1600);
  };
  const num = (key, lo, hi) => h('input', {
    className: 'spg-set-num',
    type: 'number',
    min: lo,
    max: hi,
    value: Number(s[key]) || lo,
    disabled: busy,
    onChange: (e) => {
      const v = Math.max(lo, Math.min(hi, Math.floor(Number(e.target.value) || lo)));
      if (v !== Number(s[key])) void act('/settings', { [key]: v });
    },
  });

  const row = (key, title, hint) => h('label', { className: 'spg-set-row' },
    h('span', { className: 'spg-set-label' },
      h('b', null, title),
      hint ? h('small', null, hint) : null,
    ),
    h('button', {
      type: 'button',
      className: 'spg-switch' + (s[key] ? ' on' : ''),
      role: 'switch',
      'aria-checked': !!s[key],
      'aria-label': title,
      disabled: busy,
      onClick: () => toggle(key),
    }, s[key] ? '开' : '关'),
  );

  return h('div', { className: 'spg-settings' },
    h('div', { className: 'spg-set-section' }, '声音与动作'),
    row('clickSound', '点击音效', '点它时播 click-duck（独立于提示音）'),
    row('physics', '物理抛掷', '拖起来甩出去会飞、会弹'),
    row('desktop', '桌面模式', '独立置顶浮窗（Chrome/Edge）'),
    h('div', { className: 'spg-set-section' }, '对话'),
    row('chatEnabled', '允许对话', '右键「💬 对话」可聊天'),
    h('div', { className: 'spg-set-line' },
      h('span', null, '记忆轮数'),
      num('chatMemoryRounds', 0, 30),
      h('small', null, '每次带给模型最近几轮'),
    ),
    h('div', { className: 'spg-set-field' },
      h('span', null, '对话人设（留空用默认鲨猪）'),
      h('textarea', {
        className: 'spg-set-textarea',
        rows: 3,
        maxLength: 600,
        value: chatPrompt,
        disabled: busy,
        onChange: (e) => setChatPrompt(e.target.value),
        onBlur: () => savePrompt('chatPrompt', chatPrompt),
      }),
    ),
    h('div', { className: 'spg-set-section' }, '碎碎念与配图'),
    row('whisperEnabled', '自动碎碎念', '饿了/渴了/闲着时自己嘟囔'),
    row('whisperImage', '碎碎念配图', '偶尔带一张表情包'),
    h('div', { className: 'spg-set-line' },
      h('span', null, '间隔（分钟）'),
      num('whisperEveryMin', 5, 180),
      h('small', null, '到点才可能说，不保证每次都说'),
    ),
    h('div', { className: 'spg-set-field' },
      h('span', null, '碎碎念人设（留空用默认）'),
      h('textarea', {
        className: 'spg-set-textarea',
        rows: 2,
        maxLength: 300,
        value: whisperPrompt,
        disabled: busy,
        onChange: (e) => setWhisperPrompt(e.target.value),
        onBlur: () => savePrompt('whisperPrompt', whisperPrompt),
      }),
    ),
    saved ? h('div', { className: 'spg-set-saved', role: 'status' }, saved) : null,
  );
}
