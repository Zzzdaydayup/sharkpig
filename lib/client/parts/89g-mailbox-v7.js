    /* ═══════════════════════════════════════════════════════════════════════════
     * V7 · 小邮筒（TwMailboxV7）—— 原地信箱小互动（不是小邮局）
     * 89 在 garden 点 postbox 时开这层 overlay；绝不切 scene。
     * 可看信（它上次回你）/ 最近便签 / 给正在路上的它留一句（≤60 字，走 /life/journal-note 对最新手账页）。
     * 无手账页时是空信纸 + 一句等它回来的话；unseenReturns 只作提示，不复制邮局、不领取。
     * ═══════════════════════════════════════════════════════════════════════════ */

    function TwMailboxV7(props) {
      var p = props || {};
      var src = p.journal || p.journalData || {};
      var entries = tw7JournalEntries(src);
      var latest = entries[0] || null;
      var latestId = latest ? tw7Str(latest.id) : '';
      var raw = p.st && p.st.secondLife && typeof p.st.secondLife === 'object' ? p.st.secondLife : null;
      var away = !!(raw && (raw.status === 'away' || raw.away === true));
      var unseen = Math.max(0, Math.floor(tw7Num(raw && raw.unseenReturns, tw7Num(p.unseenReturns, 0))));
      if (raw && !unseen) {
        tw7List(raw.returns).forEach(function (r) { if (r && r.seen === false) unseen += 1; });
      }
      /* 它大多时间在家：在家时不是「正在路上」，这封便签是收进手账、下次出门才读。 */
      var toLabel = away ? 'TO · 正在路上的它' : 'TO · 下一次出门的它';
      var sideLine = away ? '给正在路上的它' : '给下一次上路的它';
      var sendMsg = away ? '投进邮筒了 · 等它回来会读到。' : '收进手账了 · 下次出门它会读到。';
      var stampWord = away ? '已 投 递' : '记 下 了';
      var btnIdle = away ? '投进邮筒' : '收进手账';
      var waitWord = away ? '等它回来' : '下次带上';
      var emptySmall = away ? '等它回来，这页就会有第一句回信。' : '等它下次出门，这页就会有第一句回信。';
      var sayOk = away ? '小邮筒收下了 · 等它回来会读到' : '收进手账了 · 下次出门它会读到';
      var baseNote = latest ? tw7Str(latest.userNote) : '';
      var cityName = latest ? (tw7Str(latest.cityName) || '远方') : '';
      var tdate = latest ? tw7DateText(latest.at) : '';
      var total = entries.length;
      var nth = latest ? tw7JournalNth(latest, 0, total) : 0;
      var reply = '';
      if (latest) reply = tw7Str(latest.reply);
      if (!reply) {
        for (var ri = 0; ri < entries.length; ri += 1) {
          if (tw7Str(entries[ri].reply)) { reply = tw7Str(entries[ri].reply); break; }
        }
      }

      var stDraft = React.useState(baseNote); var draft = stDraft[0]; var setDraft = stDraft[1];
      var stSaved = React.useState(baseNote); var saved = stSaved[0]; var setSaved = stSaved[1];
      var stBusy = React.useState(false); var busy = stBusy[0]; var setBusy = stBusy[1];
      var stMsg = React.useState(''); var msg = stMsg[0]; var setMsg = stMsg[1];
      var stErr = React.useState(false); var err = stErr[0]; var setErr = stErr[1];
      var stFocus = React.useState(false); var focusOn = stFocus[0]; var setFocusOn = stFocus[1];
      var stSent = React.useState(false); var sent = stSent[0]; var setSent = stSent[1];
      var stSound = React.useState(function () { return tw7SoundOn(); }); var sound = stSound[0]; var setSound = stSound[1];

      var rootRef = React.useRef(null);
      var busyRef = React.useRef(false);
      var entryRef = React.useRef(latestId);
      entryRef.current = latestId;
      var draftRef = React.useRef(draft);
      var savedRef = React.useRef(saved);
      draftRef.current = draft;
      savedRef.current = saved;

      React.useEffect(function () {
        var s = latest ? tw7Str(latest.userNote) : '';
        setSaved(s); setDraft(s); setMsg(''); setErr(false); setSent(false); setFocusOn(false);
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [latestId]);
      React.useEffect(function () {
        /* 打开就把焦点放进邮筒：Esc 先由本层接住并 stopPropagation，只合上信箱、不关旅行面板 */
        try { if (rootRef.current && typeof rootRef.current.focus === 'function') rootRef.current.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
      }, []);

      function edit(v) {
        var val = tw7Str(v).slice(0, 60);
        setDraft(val);
        setMsg(''); setErr(false);
        if (sent) setSent(false);
      }
      async function send() {
        if (busyRef.current || !latestId || sent) return;
        var actFn = typeof p.act === 'function' ? p.act : null;
        if (!actFn) { setMsg('邮筒还没连上，信先留在手里。'); setErr(true); tw7Sfx('error'); return; }
        var submitted = draftRef.current;
        var text = tw7Str(submitted).trim().slice(0, 60);
        if (!text && !savedRef.current) { setMsg('还没写呢，先留一句短的给它。'); setErr(true); tw7Sfx('error'); return; }
        busyRef.current = true;
        setBusy(true); setMsg(''); setErr(false);
        var eid = latestId;
        var res = null;
        try { res = await actFn('/life/journal-note', { entryId: eid, text: text }); } catch (e) { res = null; }
        busyRef.current = false;
        setBusy(false);
        if (entryRef.current !== eid) return;
        if (res && res.ok !== false) {
          text = res.entry ? tw7Str(res.entry.userNote) : text;
          setSaved(text);
          if (draftRef.current !== submitted) {
            setMsg('上一句收好了。改过的这句还没寄。');
            return;
          }
          setDraft(text);
          setSent(!!text);
          setMsg(text ? sendMsg : '便签取下来了。');
          setErr(false);
          tw7Sfx('letter'); tw7Sfx('stamp');
          if (p.onSay) { try { p.onSay(text ? sayOk : '便签取下来了'); } catch (e1) { /* ignore */ } }
          return;
        }
        var r = res && res.reason;
        setErr(true);
        setMsg(!res ? '没连上，信还在手里；稍后再投。'
          : r === 'bad-text' ? '一句话太长，留一句短的就好。'
            : r === 'bad-entry' || r === 'no-entry' ? '这一页手账找不到了。'
              : r === 'readonly' ? '存档只读，信先投不进去。'
                : '没投进去，信还在手里；再试一次。');
        tw7Sfx('error');
      }
      function toggleSound() {
        var next = !sound;
        setSound(next); tw7SetSound(next);
        if (next) tw7Sfx('tap');
      }
      function close() {
        if (p.onClose) p.onClose();
      }
      function onRootKey(ev) {
        if (!ev || !ev.key) return;
        var t = ev.target;
        var typing = t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT');
        if (ev.key === 'Escape') {
          if (ev.preventDefault) ev.preventDefault();
          if (ev.stopPropagation) ev.stopPropagation();
          if (typing && t.blur) t.blur();
          close();
          return;
        }
        if (typing && ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) {
          if (ev.preventDefault) ev.preventDefault();
          if (ev.stopPropagation) ev.stopPropagation();
          send();
        }
      }

      var showCount = focusOn || draft.length >= 50;
      var toEmpty = !latest;
      var canClear = !draft.trim() && !!saved;
      var btnText = busy ? '正在投…' : (sent ? (away ? '已寄出' : '已收好') : (canClear ? '取下便签' : btnIdle));

      var sideNode = h('aside', { className: 'tw7-mside' },
        h('span', { className: 'tw7-mtag', 'aria-hidden': 'true' }, '慢 递'),
        h('span', { className: 'tw7-mpostbox' },
          h(Tw7Img, {
            src: tw7Art('postbox.png'), alt: '', eager: true,
            fallbackNode: h('span', { className: 'tw7-mpostbox-fb', 'aria-hidden': 'true' }, '邮'),
          }),
          h('span', { className: 'tw7-mpost-shadow', 'aria-hidden': 'true' }),
        ),
        h('span', { className: 'tw7-menvelope', 'aria-hidden': 'true' }, h('i', null)),
        h('span', { className: 'tw7-mside-line' }, sideLine),
        (!away && unseen > 0) ? h('span', { className: 'tw7-munseen', 'data-v7-mail-unseen-hint': '1', title: '回屋里拆邮包' },
          h('i', { 'aria-hidden': 'true' }),
          '屋里还留着 ' + unseen + ' 个邮包',
        ) : null,
      );

      var letterNode = toEmpty
        ? h('div', { className: 'tw7-letter tw7-letter--empty', 'data-v7-mail-letter': '1', 'data-v7-mail-empty': '1' },
            h('span', { className: 'tw7-letter-air', 'aria-hidden': 'true' }),
            h('div', { className: 'tw7-letter-head' },
              h('div', { className: 'tw7-letter-addr' },
                h('span', { className: 'tw7-letter-to' }, toLabel),
                h('span', { className: 'tw7-letter-page' }, '手账还没有第一页'),
              ),
              h('span', { className: 'tw7-stamp', 'aria-hidden': 'true' }, h(Tw7Clover, { className: 'tw7-clover' }), h('b', null, '慢递')),
            ),
            h('div', { className: 'tw7-mempty' },
              h('span', { className: 'tw7-mempty-line', 'aria-hidden': 'true' }),
              h('b', null, '信纸先压在邮筒底下'),
              h('p', null, '等它从远方带回第一张票根，手账有了第一页，这里就能给它留话了。'),
              h('small', null, emptySmall),
            ),
            h('div', { className: 'tw7-letter-foot' },
              h('span', { className: 'tw7-letter-wait' }, waitWord),
            ),
          )
        : h('div', { className: 'tw7-letter' + (sent ? ' is-sent' : '') + (focusOn ? ' is-focus' : ''), 'data-v7-mail-letter': '1' },
            h('span', { className: 'tw7-letter-air', 'aria-hidden': 'true' }),
            h('div', { className: 'tw7-letter-head' },
              h('div', { className: 'tw7-letter-addr' },
                h('span', { className: 'tw7-letter-to' }, toLabel),
                h('span', { className: 'tw7-letter-page', 'data-v7-mail-entry': latestId }, '第 ' + nth + ' 趟 · ' + cityName + (tdate ? ' · ' + tdate : '')),
              ),
              h('span', { className: 'tw7-stamp', 'aria-hidden': 'true' }, h(Tw7Clover, { className: 'tw7-clover' }), h('b', null, '慢递')),
            ),
            h('textarea', {
              className: 'tw7-letter-input', 'data-v7-mail-input': '1', 'data-v7-mail-draft': String(draft.length),
              'aria-label': (away ? '给正在路上的它留一句话，最多 60 字' : '给下一次出门的它留一句话，最多 60 字'),
              value: draft, maxLength: 60, rows: 3, placeholder: away ? '写一句，给正在路上的它…' : '写一句，给下一次出门的它…',
              onChange: function (ev) { edit(ev && ev.target ? ev.target.value : ''); },
              onFocus: function () { setFocusOn(true); },
              onBlur: function () { setFocusOn(false); },
            }),
            h('div', { className: 'tw7-letter-foot' },
              !draft && !saved
                ? h('span', { className: 'tw7-ideas' }, [
                    ['听一听', '替我听听，这座城有什么声音？'],
                    ['尝一口', '替我尝尝当地的小吃，告诉我味道。'],
                    ['看风景', '想看看路上最难忘的风景。'],
                  ].map(function (idea) {
                    return h('button', { type: 'button', key: idea[0], title: idea[1], 'data-v7-mail-idea': idea[0],
                      onClick: function () { edit(idea[1]); tw7Sfx('tap'); } }, idea[0]);
                  }))
                : showCount
                ? h('span', { className: 'tw7-letter-count', 'data-v7-mail-count': '1' }, draft ? ('还剩 ' + (60 - draft.length) + ' 字') : '≤ 60 字')
                : h('span', { className: 'tw7-letter-count' }, ''),
              h('button', {
                type: 'button', className: 'tw7-post-btn' + (canClear ? ' is-clear' : ''), 'data-v7-mail-send': '1', 'data-v5-action': 'mail-send',
                disabled: busy || sent, 'aria-label': sent ? (away ? '已经投进邮筒了' : '已经收进手账了') : (canClear ? '取下这一页的便签' : (away ? '把这句话投进小邮筒' : '把这句话收进手账，下次出门它会读到')), onClick: send,
              }, btnText),
            ),
            sent ? h('span', { className: 'tw7-sent-stamp', 'aria-hidden': 'true' }, stampWord) : null,
            msg ? h('span', { className: 'tw7-mmsg' + (err ? ' is-err' : ''), 'data-v7-mail-msg': '1', role: 'status', 'aria-live': 'polite' }, msg) : null,
          );

      var afterNode = toEmpty ? null : h('div', { className: 'tw7-mafter' },
        h('div', { className: 'tw7-mreply', 'data-v7-mail-reply': '1' },
          h('span', { className: 'tw7-mreply-k' }, '它 上 次 回 你'),
          reply ? h('p', null, '“' + reply + '”') : h('p', { className: 'is-none' }, away ? '还没有回信，等它回来。' : '还没有回信。'),
        ),
        h('div', { className: 'tw7-mnote', 'data-v7-mail-recent': '1' },
          h('span', { className: 'tw7-mnote-k' }, '最 近 便 签'),
          saved ? h('p', null, saved) : h('p', { className: 'is-none' }, '这一页还没留话。'),
        ),
      );

      return h('div', {
        ref: rootRef,
        className: 'tw7-veil tw7-veil-mail',
        'data-v5-overlay': 'mailbox', 'data-v7': 'mailbox', 'data-v7-mailbox': '1',
        'data-v7-mail-has-entry': latestId ? '1' : '0', 'data-v7-mail-unseen': String(away ? 0 : unseen),
        'data-v7-mail-away': away ? '1' : '0',
        role: 'dialog', 'aria-modal': 'true', 'aria-label': '小邮筒', tabIndex: -1,
        onClick: function (ev) { if (ev.target === ev.currentTarget && !busyRef.current) close(); },
        onKeyDown: onRootKey,
      },
        h('div', { className: 'tw7-mail' + (toEmpty ? ' is-empty' : '') },
          h('span', { className: 'tw7-mail-grain', 'aria-hidden': 'true' }),
          h('header', { className: 'tw7-mhead' },
            h('div', { className: 'tw7-mhead-l' },
              h('span', { className: 'tw7-mkicker' }, '院 里 的 旧 信 箱'),
              h('div', { className: 'tw7-mtitle' },
                h('b', null, '小邮筒'),
                h('i', null, '只收一句话，慢慢寄'),
              ),
            ),
            h('div', { className: 'tw7-mhead-r' },
              h('button', {
                type: 'button', className: 'tw7-round' + (sound ? '' : ' is-off'), 'data-v7-mail-sound': sound ? 'on' : 'off',
                'aria-label': sound ? '关掉投递声' : '打开投递声', 'aria-pressed': sound ? 'true' : 'false',
                title: sound ? '投递声：开' : '投递声：关', onClick: toggleSound,
              }, '♪'),
              h('button', {
                type: 'button', className: 'tw7-round tw7-close', 'data-v5-action': 'close', 'data-v7-mail-close': '1',
                'aria-label': '合上小邮筒', title: '合上（Esc）', onClick: close,
              }, '×'),
            ),
          ),
          h('div', { className: 'tw7-mbody' },
            sideNode,
            h('section', { className: 'tw7-mmain' }, letterNode, afterNode),
          ),
        ),
      );
    }
