    /* ═══════════════════════════════════════════════════════════════════════════
     * V7 · 旅行手账（TwJournalBookV7）——「它带回来的一页拼贴手账」
     * 票根 / 明信片 / 短句纸条 / 小抄便签 / 便签 + 回信，全是可以拖的纸片。
     * props 同 V6 TwJournalBook：journal, pcs, act, initialPage, onClose, onOpenCard(pc, jpage)
     * 可选：st / atlas / compact。
     * 接口：POST /life/journal-note {entryId,text}；POST /life/journal-collage {entryId,collage}。
     * 不写长文、不复制日常日记、不显示旧卡；不整页滚动。
     * ═══════════════════════════════════════════════════════════════════════════ */

    var TW7_J_KINDS = ['ticket', 'card', 'copy', 'note', 'clue', 'sticker', 'reply'];
    var TW7_J_SAVE_DELAY = 520;

    /* 自动拼贴的落点（0..1000 的页面坐标，x/y 为纸片中心；rot 是手摆的歪度）。
     * 两套：tall（820×780 等）与 compact（856×495 等短窗口，由窗口高度 <= 560 触发）。
     * 只是「没摆过」时的初稿；一旦玩家挪动，位置就存进 entry.collage。 */
    var TW7_J_SLOTS = {
      /* 槽位按「最长文案」预留：note ≤50 字（3 行）、lines 各 ≤30 字（各 2 行）、
       * clue 两行、reply 最长约 75 字（5 行）都放得下，互不压字。 */
      tall: {
        ticket: { x: 220, y: 105, rot: -3.2 },
        copyNote: { x: 280, y: 360, rot: 1.0 },
        copyLines: { x: 280, y: 670, rot: -1.2 },
        clue: { x: 350, y: 915, rot: 0.8 },
        cards: [
          { x: 635, y: 180, rot: -3.4 }, { x: 885, y: 190, rot: 3.4 }, { x: 635, y: 515, rot: 2.2 },
          { x: 885, y: 520, rot: -2.4 }, { x: 635, y: 800, rot: 1.4 },
        ],
        note: { x: 780, y: 811, rot: -1.2 },
        reply: { x: 810, y: 690, rot: 2.4 },
        postmark: { x: 480, y: 100, rot: 8 },
        leaf: { x: 60, y: 920, rot: -10 },
        stamp: { dx: 81, dy: -77 },
      },
      compact: {
        ticket: { x: 230, y: 106, rot: -3.2 },
        copyNote: { x: 236, y: 437, rot: 1.0 },
        copyLines: { x: 236, y: 797, rot: -1.2 },
        clue: { x: 718, y: 65, rot: 0.8 },
        cards: [
          { x: 608, y: 350, rot: -3.2 }, { x: 840, y: 357, rot: 3.2 }, { x: 608, y: 530, rot: 2.0 },
          { x: 840, y: 537, rot: -2.2 }, { x: 608, y: 520, rot: 1.4 },
        ],
        note: { x: 720, y: 785, rot: -1.2 },
        reply: { x: 757, y: 580, rot: 2.2 },
        postmark: { x: 487, y: 140, rot: 8 },
        leaf: { x: 62, y: 920, rot: -10 },
        stamp: { dx: 71, dy: -104 },
      },
      /* 4 张卡 + 回信（或 ≥3 张卡）的拥挤页：卡片缩成 2×2，便签/回信占右下；
       * 不缩字、不裁字，只重排。 */
      tallCrowded: {
        ticket: { x: 220, y: 105, rot: -3.2 },
        copyNote: { x: 280, y: 360, rot: 1.0 },
        copyLines: { x: 247, y: 680, rot: -1.2 },
        clue: { x: 250, y: 915, rot: 0.8 },
        cards: [
          { x: 630, y: 147, rot: -3.0 }, { x: 870, y: 150, rot: 3.0 }, { x: 630, y: 390, rot: 2.0 },
          { x: 870, y: 393, rot: -2.0 }, { x: 630, y: 390, rot: 1.4 },
        ],
        note: { x: 740, y: 834, rot: -1.0 },
        reply: { x: 744, y: 594, rot: 1.6 },
        postmark: { x: 480, y: 100, rot: 8 },
        leaf: { x: 60, y: 920, rot: -10 },
        stamp: { dx: 81, dy: -77 },
      },
      compactCrowded: {
        ticket: { x: 216, y: 105, rot: -3.2 },
        copyNote: { x: 216, y: 389, rot: 1.0 },
        copyLines: { x: 216, y: 730, rot: -1.2 },
        clue: { x: 216, y: 1047, rot: 0.8 },
        cards: [
          { x: 508, y: 165, rot: -2.4 }, { x: 639, y: 165, rot: 2.4 }, { x: 764, y: 165, rot: 1.8 },
          { x: 890, y: 165, rot: -1.8 }, { x: 508, y: 165, rot: 1.0 },
        ],
        note: { x: 720, y: 721, rot: -1.0 },
        reply: { x: 720, y: 430, rot: 1.4 },
        postmark: { x: 487, y: 140, rot: 8 },
        leaf: { x: 62, y: 920, rot: -10 },
        stamp: { dx: 71, dy: -104 },
      },
    };

    /** 第几趟：按页序（最早一趟为 1，最新一趟为 total）；票根上的「第 N 次」是这座城第几次去。 */
    function tw7JournalNth(entry, safePage, total) {
      return Math.max(1, total - safePage);
    }

    function tw7JournalEntries(journal) {
      var list = tw7List(journal && journal.entries).filter(function (e) { return e && typeof e === 'object'; });
      return list.slice().sort(function (a, b) {
        var d = tw7Num(b.at, 0) - tw7Num(a.at, 0);
        if (d) return d;
        return tw7Str(a.id) < tw7Str(b.id) ? -1 : tw7Str(a.id) > tw7Str(b.id) ? 1 : 0;
      });
    }

    /** 旧 entry 没 collage 时的确定性自动拼贴：同一 entry 永远得到同一页。 */
    function tw7JournalAuto(entry, pcs, compact) {
      var e = entry || {};
      var seed = tw7Str(e.id);
      var out = [];
      var byId = {};
      tw7List(pcs).forEach(function (pc) { if (pc && pc.id != null) byId[tw7Str(pc.id)] = pc; });
      var previewCardIds = [];
      tw7List(e.cardIds).forEach(function (cid) {
        var id = tw7Str(cid);
        if (byId[id] && previewCardIds.indexOf(id) < 0) previewCardIds.push(id);
      });
      var crowded = !!tw7Str(e.reply) || previewCardIds.slice(0, 4).length >= 3;
      var slots = crowded
        ? (compact ? TW7_J_SLOTS.compactCrowded : TW7_J_SLOTS.tallCrowded)
        : (compact ? TW7_J_SLOTS.compact : TW7_J_SLOTS.tall);
      function add(kind, id, ref, spot, z) {
        if (!spot || out.length >= 16) return;
        var hx = (tw7Hash(seed + '|' + id) % 7) - 3;
        var hy = (tw7Hash(seed + '|' + id + '|y') % 5) - 2;
        out.push({
          id: id, kind: kind, ref: ref == null ? '' : tw7Str(ref),
          x: tw7Clamp(Math.round(spot.x + hx * 0.45), 8, 992),
          y: tw7Clamp(Math.round(spot.y + hy * 0.45), 8, 992),
          rot: Math.round(spot.rot * 10) / 10,
          z: z,
        });
      }
      var lines = tw7List(e.lines).map(tw7Str).filter(Boolean).slice(0, 2);
      var noteText = tw7Str(e.note);
      var clueText = tw7Str(e.clue);
      var replyText = tw7Str(e.reply);
      add('ticket', 'ticket', 'ticket', slots.ticket, 12);
      if (noteText) add('copy', 'copy-note', 'note', slots.copyNote, 16);
      if (lines.length) add('copy', 'copy-lines', 'lines', slots.copyLines, 13);
      if (clueText) add('clue', 'clue', 'clue', slots.clue, 15);
      var cardIds = [];
      tw7List(e.cardIds).forEach(function (cid) {
        var id = tw7Str(cid);
        if (byId[id] && cardIds.indexOf(id) < 0) cardIds.push(id);
      });
      var cards = cardIds.slice(0, 4);
      var cardZ = [22, 24, 20, 23, 21];
      cards.forEach(function (cid, i) {
        add('card', 'card:' + cid, cid, slots.cards[i], cardZ[i] || 20);
      });
      var copiesList = tw7List(e.copies).map(tw7Str);
      /* 复本＝盖在主卡角上的一枚「复本 ×n」叠印；其余有复本的卡在相纸角上叠一张小印。 */
      if (cards.length && copiesList.filter(function (x) { return x === cards[0]; }).length) {
        var c0 = slots.cards[0];
        add('sticker', 'copy:' + cards[0], 'copy:' + cards[0], {
          x: tw7Clamp(c0.x + slots.stamp.dx, 24, 976),
          y: tw7Clamp(c0.y + slots.stamp.dy, 24, 976),
          rot: 8,
        }, 25);
      }
      add('sticker', 'postmark', 'postmark', slots.postmark, 27);
      add('sticker', 'leaf', 'leaf', slots.leaf, 28);
      if (replyText) add('reply', 'reply', 'reply', slots.reply, 30);
      add('note', 'note', 'user', slots.note, 34);
      return out.slice(0, 16);
    }

    /** 当前这一页是不是「4 卡 + 回信」或 ≥3 卡的拥挤页（用于卡片缩小、装饰让位）。 */
    function tw7JournalCrowded(items) {
      var cards = 0; var reply = false;
      tw7List(items).forEach(function (it) {
        if (!it) return;
        if (it.kind === 'card') cards += 1;
        if (it.kind === 'reply') reply = true;
      });
      return reply || cards >= 3;
    }

    /** entry.collage 优先；没摆过 / 缺件就用自动拼贴补齐（内容永不丢）。 */
    function tw7JournalItems(entry, pcs, compact) {
      var auto = tw7JournalAuto(entry, pcs, compact);
      var stored = tw7List(entry && entry.collage).filter(function (it) {
        return it && typeof it === 'object' && tw7Str(it.id) && TW7_J_KINDS.indexOf(tw7Str(it.kind)) >= 0;
      });
      if (!stored.length) return auto;
      var seen = {};
      var out = [];
      stored.slice(0, 16).forEach(function (it) {
        var id = tw7Str(it.id);
        if (seen[id]) return;
        seen[id] = true;
        out.push({
          id: id, kind: tw7Str(it.kind), ref: tw7Str(it.ref),
          x: tw7Clamp(tw7Num(it.x, 500), 0, 1000),
          y: tw7Clamp(tw7Num(it.y, 500), 0, 1000),
          rot: tw7Clamp(tw7Num(it.rot, 0), -45, 45),
          z: tw7Clamp(tw7Num(it.z, 20), 0, 999),
        });
      });
      auto.forEach(function (a) {
        if (out.length < 16 && !seen[a.id]) { seen[a.id] = true; out.push(a); }
      });
      return out;
    }

    function TwJournalBookV7(props) {
      var p = props || {};
      var entries = tw7JournalEntries(p.journal);
      var albumPcs = tw7List(p.pcs).filter(function (x) { return x && typeof x === 'object' && x.id != null; });
      var byId = {};
      albumPcs.forEach(function (pc) { byId[tw7Str(pc.id)] = pc; });
      var total = entries.length;
      var compact = typeof p.compact === 'boolean' ? p.compact
        : (typeof window !== 'undefined' && tw7Num(window.innerHeight, 800) > 0 && tw7Num(window.innerHeight, 800) <= 560);
      var away = p.away === true;
      var nav = p.nav && typeof p.nav === 'object' ? p.nav : null;
      var embedded = p.embedded === true;

      var stPage = React.useState(function () {
        return Math.max(0, Math.min(Math.max(0, total - 1), tw7Num(p.initialPage, 0)));
      });
      var page = stPage[0]; var setPage = stPage[1];
      var safePage = total ? Math.max(0, Math.min(total - 1, page)) : 0;
      var entry = entries[safePage] || null;
      var entryId = entry ? tw7Str(entry.id) : '';

      var stItems = React.useState(function () { return entry ? tw7JournalItems(entry, albumPcs, compact) : []; });
      var items = stItems[0]; var setItems = stItems[1];
      var stDrag = React.useState(''); var dragId = stDrag[0]; var setDragId = stDrag[1];
      var stSound = React.useState(function () { return tw7SoundOn(); }); var sound = stSound[0]; var setSound = stSound[1];
      var stTurn = React.useState(''); var turn = stTurn[0]; var setTurn = stTurn[1];
      var stSaveState = React.useState(''); var saveState = stSaveState[0]; var setSaveState = stSaveState[1];
      var stSaveMsg = React.useState(''); var saveMsg = stSaveMsg[0]; var setSaveMsg = stSaveMsg[1];
      var stResetArm = React.useState(false); var resetArm = stResetArm[0]; var setResetArm = stResetArm[1];
      var stNotes = React.useState({}); var notes = stNotes[0]; var setNotes = stNotes[1];
      var stSavedNotes = React.useState({}); var savedNotes = stSavedNotes[0]; var setSavedNotes = stSavedNotes[1];
      var stNoteBusy = React.useState(false); var noteBusy = stNoteBusy[0]; var setNoteBusy = stNoteBusy[1];
      var stNoteMsg = React.useState(''); var noteMsg = stNoteMsg[0]; var setNoteMsg = stNoteMsg[1];
      var stNoteFocus = React.useState(false); var noteFocus = stNoteFocus[0]; var setNoteFocus = stNoteFocus[1];
      var stHint = React.useState(function () {
        try { return typeof localStorage === 'undefined' || localStorage.getItem('tw7-journal-hinted') !== '1'; } catch (e) { return true; }
      });
      var hintOn = stHint[0]; var setHintOn = stHint[1];

      var rootRef = React.useRef(null);
      var stageRef = React.useRef(null);
      var dragRef = React.useRef(null);
      var dragCleanRef = React.useRef(null);
      var movedRef = React.useRef(false);
      var itemsRef = React.useRef(items);
      var entryIdRef = React.useRef(entryId);
      var actRef = React.useRef(typeof p.act === 'function' ? p.act : null);
      var savedMapRef = React.useRef({});
      var pendingRef = React.useRef(null);
      var timerRef = React.useRef(0);
      var msgTimerRef = React.useRef(0);
      var turnTimerRef = React.useRef(0);
      var seqRef = React.useRef(0);
      var noteBusyRef = React.useRef(false);

      itemsRef.current = items;
      entryIdRef.current = entryId;
      actRef.current = typeof p.act === 'function' ? p.act : null;

      var lines = entry ? tw7List(entry.lines).map(tw7Str).filter(Boolean).slice(0, 2) : [];
      var noteText = entry ? tw7Str(entry.note) : '';
      var clueText = entry ? tw7Str(entry.clue) : '';
      var replyText = entry ? tw7Str(entry.reply) : '';
      var ticket = entry && entry.ticket && typeof entry.ticket === 'object' ? entry.ticket : {};
      var tcode = tw7Str(ticket.code) || (entry ? ('J-' + (entry.tripId || safePage + 1)) : '');
      var troute = tw7Str(ticket.route) || ((entry && entry.cityName ? entry.cityName : '远方') + ' → 路上');
      var tdate = entry ? tw7DateText(entry.at) : '';
      var copiesList = entry ? tw7List(entry.copies).map(tw7Str) : [];
      var cardSlotMap = {};
      var stampIds = {};
      if (entry) {
        var ci = 0;
        tw7JournalAuto(entry, albumPcs, compact).forEach(function (a) {
          if (a.kind === 'card') { cardSlotMap[tw7Str(a.ref)] = ci; ci += 1; }
          if (a.kind === 'sticker' && tw7Str(a.ref).indexOf('copy:') === 0) stampIds[tw7Str(a.ref).slice(5)] = true;
        });
      }
      var savedNote = '';
      if (entryId) {
        if (Object.prototype.hasOwnProperty.call(savedNotes, entryId)) savedNote = tw7Str(savedNotes[entryId]);
        else if (entry && entry.userNote != null) savedNote = tw7Str(entry.userNote);
      }
      var draft = '';
      if (entryId) draft = Object.prototype.hasOwnProperty.call(notes, entryId) ? tw7Str(notes[entryId]) : savedNote;
      var dirty = draft !== savedNote;
      var pinned = !dirty && !!savedNote;
      var canPrev = nav ? !!nav.canPrev : safePage > 0;
      var canNext = nav ? !!nav.canNext : safePage < total - 1;
      var pno = ('0' + (safePage + 1)).slice(-2);
      var nth = entry ? (p.ordinal != null ? Math.max(1, tw7Num(p.ordinal, 1)) : tw7JournalNth(entry, safePage, total)) : 1;

      /* ── 存档 ── */
      async function doSaveCollage(eid, list) {
        var actFn = actRef.current;
        if (!actFn) {
          if (entryIdRef.current === eid) { setSaveState('error'); setSaveMsg('没连上，纸片先放回去了。'); }
          return;
        }
        var payload = list.slice(0, 16).map(function (it) {
          return {
            id: it.id, kind: it.kind, ref: tw7Str(it.ref),
            x: Math.round(tw7Num(it.x, 500)), y: Math.round(tw7Num(it.y, 500)),
            rot: Math.round(tw7Num(it.rot, 0)), z: Math.round(tw7Num(it.z, 0)),
          };
        });
        seqRef.current += 1;
        var seq = seqRef.current;
        setSaveState('saving');
        setSaveMsg('正在摆好…');
        var res = null;
        try { res = await actFn('/life/journal-collage', { entryId: eid, collage: payload }); } catch (err) { res = null; }
        if (res && res.ok !== false) {
          savedMapRef.current[eid] = list;
          if (entryIdRef.current === eid && seq === seqRef.current) {
            setSaveState('saved'); setSaveMsg('摆好了');
            if (msgTimerRef.current) { try { window.clearTimeout(msgTimerRef.current); } catch (e1) { /* ignore */ } }
            msgTimerRef.current = window.setTimeout(function () {
              msgTimerRef.current = 0;
              if (entryIdRef.current === eid) { setSaveMsg(''); setSaveState(''); }
            }, 1900);
          }
          return;
        }
        if (seq === seqRef.current && entryIdRef.current === eid) {
          var back = savedMapRef.current[eid];
          if (!back || !back.length) back = tw7JournalItems(entry, albumPcs, compact);
          itemsRef.current = back;
          setItems(back);
          setSaveState('error');
          var reason = res && res.reason;
          setSaveMsg(!res ? '没连上，纸片先回原位了。'
            : reason === 'bad-entry' ? '这页没找着，纸片先回原位了。'
              : reason === 'readonly' ? '本子锁住了，纸片先滑回去。'
                : '没摆稳，纸片先回原位了。');
          tw7Sfx('error');
          if (msgTimerRef.current) { try { window.clearTimeout(msgTimerRef.current); } catch (e2) { /* ignore */ } }
          msgTimerRef.current = window.setTimeout(function () {
            msgTimerRef.current = 0;
            if (entryIdRef.current === eid) { setSaveMsg(''); setSaveState(''); }
          }, 3200);
        }
      }
      function flushPending() {
        if (timerRef.current) { try { window.clearTimeout(timerRef.current); } catch (e) { /* ignore */ } timerRef.current = 0; }
        var pd = pendingRef.current;
        pendingRef.current = null;
        if (pd) doSaveCollage(pd.eid, pd.list);
      }
      function queueSave(nextList) {
        if (!entryId) return;
        pendingRef.current = { eid: entryId, list: nextList };
        if (timerRef.current) { try { window.clearTimeout(timerRef.current); } catch (e) { /* ignore */ } }
        timerRef.current = window.setTimeout(function () {
          timerRef.current = 0;
          var pd = pendingRef.current;
          pendingRef.current = null;
          if (pd) doSaveCollage(pd.eid, pd.list);
        }, TW7_J_SAVE_DELAY);
      }

      /* ── 切页 / 焦点 ── */
      React.useEffect(function () {
        if (!entry) { setItems([]); return undefined; }
        var cached = savedMapRef.current[entryId];
        var next = cached && cached.length ? cached : tw7JournalItems(entry, albumPcs, compact);
        if (!savedMapRef.current[entryId]) savedMapRef.current[entryId] = next;
        itemsRef.current = next;
        setItems(next);
        setDragId('');
        setSaveState(''); setSaveMsg(''); setNoteMsg('');
        return undefined;
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [entryId]);
      React.useEffect(function () {
        /* 打开就把焦点放进手账：Esc/方向键由本层先接住（stopPropagation），不会连旅行面板一起关掉 */
        try { if (rootRef.current && typeof rootRef.current.focus === 'function') rootRef.current.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
        return function () {
          try { if (timerRef.current) window.clearTimeout(timerRef.current); } catch (e) { /* ignore */ }
          try { if (msgTimerRef.current) window.clearTimeout(msgTimerRef.current); } catch (e) { /* ignore */ }
          try { if (turnTimerRef.current) window.clearTimeout(turnTimerRef.current); } catch (e) { /* ignore */ }
          try { if (dragCleanRef.current) dragCleanRef.current(); } catch (e) { /* ignore */ }
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, []);

      function hideHint() {
        if (!hintOn) return;
        setHintOn(false);
        try { if (typeof localStorage !== 'undefined') localStorage.setItem('tw7-journal-hinted', '1'); } catch (e) { /* ignore */ }
      }
      function go(delta) {
        if (nav) {
          flushPending();
          if (delta < 0) { if (nav.canPrev && typeof nav.onPrev === 'function') nav.onPrev(); }
          else if (delta > 0) { if (nav.canNext && typeof nav.onNext === 'function') nav.onNext(); }
          return;
        }
        var next = tw7Clamp(safePage + delta, 0, total - 1);
        if (next === safePage) return;
        flushPending();
        setPage(next);
        setTurn(delta > 0 ? 'next' : 'prev');
        setNoteMsg('');
        tw7Sfx('flip');
        if (turnTimerRef.current) { try { window.clearTimeout(turnTimerRef.current); } catch (e) { /* ignore */ } }
        turnTimerRef.current = window.setTimeout(function () { turnTimerRef.current = 0; setTurn(''); }, 430);
      }
      function onRootKey(ev) {
        if (!ev || !ev.key) return;
        var t = ev.target;
        var typing = t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT');
        if (ev.key === 'Escape') {
          if (ev.preventDefault) ev.preventDefault();
          if (ev.stopPropagation) ev.stopPropagation();
          if (typing && t.blur) t.blur();
          if (p.onClose) p.onClose();
          return;
        }
        if (typing) return;
        if (ev.key === 'ArrowLeft') { if (ev.preventDefault) ev.preventDefault(); if (ev.stopPropagation) ev.stopPropagation(); go(-1); }
        else if (ev.key === 'ArrowRight') { if (ev.preventDefault) ev.preventDefault(); if (ev.stopPropagation) ev.stopPropagation(); go(1); }
      }
      function toggleSound() {
        var next = !sound;
        setSound(next);
        tw7SetSound(next);
        if (next) tw7Sfx('tap');
      }

      /* ── 便签 ── */
      function setDraft(v) {
        if (!entryId) return;
        var val = tw7Str(v).slice(0, 60);
        setNotes(function (m) { var n = Object.assign({}, m); n[entryId] = val; return n; });
        setNoteMsg('');
      }
      async function saveNote() {
        if (noteBusyRef.current || !entryId) return;
        var actFn = actRef.current;
        if (!actFn) { setNoteMsg('没连上，这句先留着，等会儿再贴。'); return; }
        var eid = entryId;
        var text = tw7Str(draft).trim().slice(0, 60);
        noteBusyRef.current = true;
        setNoteBusy(true);
        setNoteMsg('');
        var res = null;
        try { res = await actFn('/life/journal-note', { entryId: eid, text: text }); } catch (err) { res = null; }
        noteBusyRef.current = false;
        setNoteBusy(false);
        if (res && res.ok !== false) {
          setNotes(function (m) { var n = Object.assign({}, m); n[eid] = text; return n; });
          setSavedNotes(function (m) { var n = Object.assign({}, m); n[eid] = text; return n; });
          setNoteMsg(text ? '贴上了。它回来先翻这儿。' : '那张便签撕掉了。');
          tw7Sfx(text ? 'pin' : 'flip');
          return;
        }
        var r = res && res.reason;
        setNoteMsg(!res ? '没连上，字还在，等会儿再贴。'
          : r === 'bad-text' ? '最多 60 个字，短一点它才看得完。'
            : r === 'bad-entry' || r === 'no-entry' ? '这页没找着。'
              : r === 'readonly' ? '现在不能改，便签先留在手里。'
                : '没贴稳，字还在，再试一次。');
        tw7Sfx('error');
      }

      /* ── 移动 / 复位 ── */
      function topZ() {
        var m = 0;
        itemsRef.current.forEach(function (x) { if (tw7Num(x.z, 0) > m) m = tw7Num(x.z, 0); });
        return m;
      }
      function nudge(it, dx, dy) {
        var tz = topZ() + 1;
        var next = itemsRef.current.map(function (x) {
          if (x.id !== it.id) return x;
          return Object.assign({}, x, {
            x: Math.round(tw7Clamp(tw7Num(x.x, 500) + dx, 26, 974)),
            y: Math.round(tw7Clamp(tw7Num(x.y, 500) + dy, 14, 986)),
            z: tz,
          });
        });
        itemsRef.current = next;
        setItems(next);
        queueSave(next);
        hideHint();
        tw7Sfx('tap');
      }
      function autoMap() {
        var m = {};
        tw7JournalAuto(entry, albumPcs, compact).forEach(function (a) { m[a.id] = a; });
        return m;
      }
      function resetOne(it) {
        var a = autoMap()[it.id];
        if (!a) return;
        var next = itemsRef.current.map(function (x) {
          return x.id === it.id ? Object.assign({}, x, { x: a.x, y: a.y, rot: a.rot, z: a.z }) : x;
        });
        itemsRef.current = next;
        setItems(next);
        queueSave(next);
        tw7Sfx('pin');
      }
      function resetAll() {
        if (!resetArm) {
          setResetArm(true);
          setSaveMsg('再点一下，全部摊回原样');
          return;
        }
        setResetArm(false);
        var auto = tw7JournalAuto(entry, albumPcs, compact);
        var extra = itemsRef.current.filter(function (x) {
          return !auto.some(function (a) { return a.id === x.id; });
        });
        var next = auto.concat(extra).slice(0, 16);
        itemsRef.current = next;
        setItems(next);
        setSaveMsg('');
        setSaveState('');
        queueSave(next);
        tw7Sfx('flip');
      }

      /* ── 拖动：跟手、抬影、限边界；挪 > 6px 不算点卡 ── */
      function bindDragWindow() {
        if (dragCleanRef.current || typeof window === 'undefined' || !window.addEventListener) return;
        function mv(ev) { onWindowMove(ev); }
        function up(ev) { onWindowUp(ev); }
        window.addEventListener('pointermove', mv);
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', up);
        dragCleanRef.current = function () {
          try {
            window.removeEventListener('pointermove', mv);
            window.removeEventListener('pointerup', up);
            window.removeEventListener('pointercancel', up);
          } catch (e) { /* ignore */ }
          dragCleanRef.current = null;
        };
      }
      function onWindowMove(ev) {
        var d = dragRef.current;
        if (!d || !ev) return;
        var dx = tw7Num(ev.clientX, 0) - d.sx;
        var dy = tw7Num(ev.clientY, 0) - d.sy;
        if (!d.moved) {
          if (Math.sqrt(dx * dx + dy * dy) <= 6) return;
          d.moved = true;
          movedRef.current = true;
          hideHint();
        }
        var nx = d.ox + dx / d.sw * 1000;
        var ny = d.oy + dy / d.sh * 1000;
        var cx = Math.round(tw7Clamp(nx, d.hw, 1000 - d.hw));
        var cy = Math.round(tw7Clamp(ny, d.hh, 1000 - d.hh));
        d.x = cx; d.y = cy;
        var next = d.items.map(function (x) { return x.id === d.id ? Object.assign({}, x, { x: cx, y: cy }) : x; });
        d.items = next;
        itemsRef.current = next;
        setItems(next);
      }
      function onWindowUp() {
        var d = dragRef.current;
        if (!d) return;
        try { if (dragCleanRef.current) dragCleanRef.current(); } catch (e) { /* ignore */ }
        dragRef.current = null;
        setDragId('');
        try { if (d.el && d.el.releasePointerCapture && d.pid != null) d.el.releasePointerCapture(d.pid); } catch (e) { /* ignore */ }
        if (!d.moved) return;
        var tz = 0;
        d.items.forEach(function (x) { if (tw7Num(x.z, 0) > tz) tz = tw7Num(x.z, 0); });
        var finalList = d.items.map(function (x) {
          return x.id === d.id ? Object.assign({}, x, { x: d.x, y: d.y, z: tz + 1 }) : x;
        });
        itemsRef.current = finalList;
        setItems(finalList);
        tw7Sfx('pin');
        queueSave(finalList);
      }
      function onPieceDown(ev, it) {
        if (ev && ev.button != null && ev.button !== 0) return;
        var t = ev && ev.target;
        if (t && t.closest) {
          if (t.closest('textarea,input,button')) return;
        }
        var stage = stageRef.current || (ev && ev.currentTarget);
        if (!stage || typeof stage.getBoundingClientRect !== 'function') return;
        var sr = stage.getBoundingClientRect();
        if (!sr || !(sr.width > 0) || !(sr.height > 0)) return;
        var el = ev.currentTarget;
        var er = el && typeof el.getBoundingClientRect === 'function' ? el.getBoundingClientRect() : { width: 120, height: 60 };
        dragRef.current = {
          id: it.id, sx: tw7Num(ev.clientX, 0), sy: tw7Num(ev.clientY, 0), ox: it.x, oy: it.y,
          hw: tw7Clamp((tw7Num(er && er.width, 120) / 2) / sr.width * 1000, 6, 480),
          hh: tw7Clamp((tw7Num(er && er.height, 60) / 2) / sr.height * 1000, 4, 480),
          sw: sr.width, sh: sr.height, moved: false, x: it.x, y: it.y,
          items: itemsRef.current.slice(), el: el, pid: ev.pointerId,
        };
        movedRef.current = false;
        setDragId(it.id);
        try { if (el && el.setPointerCapture && ev.pointerId != null) el.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
        bindDragWindow();
      }
      function onPieceClick(it, ev) {
        if (ev && ev.stopPropagation) ev.stopPropagation();
        if (movedRef.current) { movedRef.current = false; return; }
        if (it.kind === 'card') openCard(it);
      }
      function openCard(it) {
        var pc = byId[tw7Str(it.ref)];
        if (!pc || !p.onOpenCard) return;
        tw7Sfx('tap');
        p.onOpenCard(pc, safePage);
      }
      function pieceKey(ev, it) {
        if (!ev || !ev.key) return;
        var t = ev.target;
        if (t && (t.tagName === 'TEXTAREA' || t.tagName === 'INPUT')) return;
        if (t && t.tagName === 'BUTTON') return;
        var k = ev.key;
        if (k === 'ArrowLeft' || k === 'ArrowRight' || k === 'ArrowUp' || k === 'ArrowDown') {
          if (ev.preventDefault) ev.preventDefault();
          if (ev.stopPropagation) ev.stopPropagation();
          var step = ev.shiftKey ? 24 : 8;
          nudge(it, k === 'ArrowLeft' ? -step : k === 'ArrowRight' ? step : 0, k === 'ArrowUp' ? -step : k === 'ArrowDown' ? step : 0);
          return;
        }
        if (k === 'Delete' || k === 'Backspace') {
          if (ev.preventDefault) ev.preventDefault();
          if (ev.stopPropagation) ev.stopPropagation();
          resetOne(it);
          return;
        }
        if ((k === 'Enter' || k === ' ') && it.kind === 'card') {
          if (ev.preventDefault) ev.preventDefault();
          if (ev.stopPropagation) ev.stopPropagation();
          openCard(it);
        }
      }

      /* ── 渲染 ── */
      function itemStyle(it) {
        return {
          left: (tw7Clamp(tw7Num(it.x, 500), 0, 1000) / 10) + '%',
          top: (tw7Clamp(tw7Num(it.y, 500), 0, 1000) / 10) + '%',
          zIndex: Math.round(tw7Num(it.z, 20)),
          '--rot': tw7Num(it.rot, 0) + 'deg',
        };
      }
      function pieceProps(it, cls) {
        var card = it.kind === 'card';
        return {
          key: it.id,
          className: 'tw7-piece ' + cls + (dragId === it.id ? ' is-dragging' : ''),
          style: itemStyle(it),
          'data-v7-piece': it.id,
          'data-v7-kind': it.kind,
          'data-v7-journal-drag': it.id,
          tabIndex: 0,
          role: card ? 'button' : 'group',
          'aria-roledescription': '能拖的纸片',
          'aria-label': tw7PieceAria(it),
          title: '拖它挪窝 · 方向键也行 · Delete 回原位',
          onPointerDown: function (ev) { onPieceDown(ev, it); },
          onKeyDown: function (ev) { pieceKey(ev, it); },
          onClick: function (ev) { onPieceClick(it, ev); },
          onDragStart: function (ev) { if (ev && ev.preventDefault) ev.preventDefault(); },
        };
      }
      function tw7PieceAria(it) {
        if (it.kind === 'ticket') return '票根 ' + tcode + '，' + troute + '。能拖，方向键挪，Delete 回原位';
        if (it.kind === 'card') {
          var c = byId[tw7Str(it.ref)];
          return (c ? (c.title || c.cityName || '明信片') : '明信片') + '，按回车翻正反面；能拖，方向键挪，Delete 回原位';
        }
        if (it.kind === 'copy') return (tw7Str(it.ref) === 'note' ? '它写的：' + noteText : '路上碎碎念：' + lines.join(' ')) + '。能拖，方向键挪，Delete 回原位';
        if (it.kind === 'clue') return '小抄：' + clueText + '。能拖，方向键挪，Delete 回原位';
        if (it.kind === 'reply') return '它回你的：' + replyText + '。能拖，方向键挪，Delete 回原位';
        if (it.kind === 'note') return '便签：写给鲨猪，60 字以内；能拖，方向键挪，Delete 回原位';
        if (it.kind === 'sticker') {
          var sr = tw7Str(it.ref);
          if (sr === 'postmark') return '邮戳贴纸「到此一游」。能拖，方向键挪，Delete 回原位';
          if (sr.indexOf('copy:') === 0) return '叠印贴纸。能拖，方向键挪，Delete 回原位';
          return '鲨猪贴纸。能拖，方向键挪，Delete 回原位';
        }
        return '拼贴纸片。能拖，方向键挪，Delete 回原位';
      }

      function renderPiece(it) {
        if (!it) return null;
        if (it.kind === 'ticket') {
          return h('div', Object.assign(pieceProps(it, 'tw7-ticket'), { 'data-v5-journal-ticket': '1' }),
            h('span', { className: 'tw7-ticket-body' },
              h('span', { className: 'tw7-ticket-main' },
                h('span', { className: 'tw7-ticket-kicker' }, h('span', null, h(Tw7Clover, { className: 'tw7-clover' }), '单程票 · 有座'), h('span', null, 'No. ' + pno)),
                h('span', { className: 'tw7-ticket-row' },
                  h('span', { className: 'tw7-ticket-route', 'data-v5-journal-ticket-route': '1' }, troute)),
                h('span', { className: 'tw7-ticket-foot' },
                  h('span', { className: 'tw7-ticket-code', 'data-v5-journal-ticket-code': '1' }, tcode),
                  h('span', null, tdate)),
              ),
              h('span', { className: 'tw7-ticket-stub' },
                h('b', null, '第 ' + ('0' + nth).slice(-2) + ' 趟'),
                h('small', null, '存根'),
                h('span', { className: 'tw7-barcode', 'aria-hidden': 'true' }),
              ),
            ),
          );
        }
        if (it.kind === 'card') {
          var cid = tw7Str(it.ref);
          var pc = byId[cid];
          if (!pc) return null;
          var copyN = copiesList.filter(function (x) { return x === cid; }).length;
          var slotIdx = typeof cardSlotMap[cid] === 'number' && cardSlotMap[cid] >= 0 ? cardSlotMap[cid] : 0;
          var kindTxt = pc.kind === 'city' ? '城市' : pc.kind === 'photo' ? '随手拍' : pc.kind === 'companion' ? '同行' : '纪念物';
          var wrapCls = 'tw7-photo' + (pc.variant === 'night' ? ' tw7-photo--night' : '') + (pc.kind === 'photo' ? ' tw7-photo--snap' : '');
          var props = pieceProps(it, wrapCls);
          props['data-card-slot'] = String(slotIdx);
          props['data-v5-journal-card'] = pc.id;
          props['data-v5-journal-card-kind'] = pc.kind || 'city';
          if (copyN) props['data-v5-journal-card-copy'] = String(copyN);
          return h('div', props,
            h('span', { className: 'tw7-photo-art' },
              h(Tw7Img, {
                src: pc.illustration || '', fallbackSrc: pc.photoSrc || '', alt: '',
                fallbackNode: h('span', { className: 'tw7-photo-fb', 'aria-hidden': 'true' }, '邮'),
              }),
            ),
            h('span', { className: 'tw7-photo-cap' },
              h('b', null, pc.title || pc.cityName || '明信片'),
              h('small', null, h('i', { 'aria-hidden': 'true' }), kindTxt + (pc.rarity ? ' · ' + pc.rarity : '')),
            ),
            copyN && !stampIds[cid] ? h('span', { className: 'tw7-photo-ov', 'aria-hidden': 'true' }, '复本 ×' + copyN) : null,
            h('span', { className: 'tw7-tape ' + (slotIdx % 2 ? 'tw7-tape-tr' : 'tw7-tape-tc'), 'aria-hidden': 'true' }),
          );
        }
        if (it.kind === 'copy') {
          var cref = tw7Str(it.ref);
          if (cref === 'note') {
            if (!noteText) return null;
            return h('div', Object.assign(pieceProps(it, 'tw7-copy tw7-copy--note'), { 'data-v5-journal-short': '1' }),
              h('span', { className: 'tw7-copy-paper' },
                h('i', { className: 'tw7-copy-k' }, '它写的'),
                h('span', { className: 'tw7-copy-t' }, noteText),
              ),
              h('span', { className: 'tw7-copy-tape', 'aria-hidden': 'true' }),
            );
          }
          if (!lines.length) return null;
          return h('div', Object.assign(pieceProps(it, 'tw7-copy tw7-copy--lines'), { 'data-v5-journal-quote': '1' }),
            h('span', { className: 'tw7-copy-paper' },
              h('i', { className: 'tw7-copy-k' }, '路上小记'),
              lines.map(function (ln, i) { return h('p', { key: 'ln-' + i, 'data-v5-journal-line': String(i) }, ln); }),
            ),
            h('span', { className: 'tw7-copy-tape', 'aria-hidden': 'true' }),
          );
        }
        if (it.kind === 'clue') {
          if (!clueText) return null;
          return h('div', Object.assign(pieceProps(it, 'tw7-clue'), { 'data-v5-journal-clue': '1' }),
            h('span', { className: 'tw7-clue-paper' },
              h('i', { className: 'tw7-clue-k' }, '小抄'),
              h('span', { className: 'tw7-clue-t' }, clueText),
            ),
            h('span', { className: 'tw7-clue-pin', 'aria-hidden': 'true' }),
          );
        }
        if (it.kind === 'reply') {
          if (!replyText) return null;
          return h('div', Object.assign(pieceProps(it, 'tw7-reply'), { 'data-v5-journal-reply': '1' }),
            h('span', { className: 'tw7-reply-paper' },
              h('i', { className: 'tw7-reply-k' }, '它回你的'),
              h('p', null, replyText),
            ),
            h('span', { className: 'tw7-clip', 'aria-hidden': 'true' }),
          );
        }
        if (it.kind === 'sticker') {
          var sref = tw7Str(it.ref);
          if (sref === 'postmark') {
            return h('div', Object.assign(pieceProps(it, 'tw7-sticker tw7-postmark'), { 'data-v7-journal-sticker': 'postmark' }),
              h('b', null, '到此一游'),
              h('i', null, tdate || '· · ·'),
            );
          }
          if (sref.indexOf('copy:') === 0) {
            var ccid = sref.slice(5);
            var cn = copiesList.filter(function (x) { return x === ccid; }).length;
            if (!cn) return null;
            return h('div', Object.assign(pieceProps(it, 'tw7-sticker tw7-copystamp'), {
              'data-v7-journal-sticker': 'copy', 'data-v7-journal-copy': ccid, 'data-v5-journal-copy-stamp': ccid,
            }),
              h('b', null, '复本'), h('small', null, '× ' + cn));
          }
          return h('div', Object.assign(pieceProps(it, 'tw7-sticker tw7-bongostamp'), { 'data-v7-journal-sticker': 'leaf', 'data-v5-journal-bongo': '1' }),
            h('img', { className: 'tw7-bongo-img', src: ((typeof API !== 'undefined' && API) ? API : '/sharkpig-games') + '/bongo/states/base-idle.webp', alt: '', draggable: false }),
            h('small', { className: 'tw7-bongo-cap' }, '鲨猪本猪'),
          );
        }
        if (it.kind === 'note') {
          var remain = 60 - draft.length;
          var noteCls = 'tw7-note' + (pinned ? ' is-pinned' : '') + (dirty ? ' is-dirty' : '');
          var nprops = pieceProps(it, noteCls);
          nprops['data-v5-journal-note-piece'] = '1';
          nprops['aria-label'] = '便签：写给鲨猪，60 字以内；能拖，方向键挪，Delete 回原位';
          return h('div', nprops,
            h('span', { className: 'tw7-note-head' },
              h('span', { className: 'tw7-note-k' }, '给鲨猪留话'),
              pinned ? h('span', { className: 'tw7-note-stamp', 'aria-hidden': 'true' }, '贴牢了')
                : h('span', { className: 'tw7-note-grip', 'aria-hidden': 'true' }, '✥'),
            ),
            h('textarea', {
              id: 'tw7-jnote-' + entryId, className: 'tw7-jnote-input', 'data-v5-journal-note': '1', 'data-v5-journal-note-entry': entryId,
              'aria-label': '写给鲨猪的便签，最多 60 字', value: draft, maxLength: 60, rows: (compact || tw7JournalCrowded(items)) ? 3 : 4, placeholder: '写点啥？它不挑。',
              onChange: function (ev) { setDraft(ev && ev.target ? ev.target.value : ''); },
              onFocus: function () { setNoteFocus(true); },
              onBlur: function () { setNoteFocus(false); },
              onPointerDown: function (ev) { if (ev && ev.stopPropagation) ev.stopPropagation(); },
              onKeyDown: function (ev) { if (ev && ev.key === 'Escape' && ev.stopPropagation) ev.stopPropagation(); },
            }),
            h('div', { className: 'tw7-note-foot' },
              (noteFocus || draft.length >= 50)
                ? h('span', { className: 'tw7-note-count', 'data-v7-note-count': '1' }, draft ? ('还能写 ' + remain + ' 字') : '≤ 60 字')
                : null,
              h('button', {
                type: 'button', className: 'tw7-note-save' + (dirty ? ' is-dirty' : '') + ((!dirty && pinned) ? ' tw7-note-save-done' : ''),
                'data-v5-action': 'journal-save', 'data-v5-journal-save': '1', disabled: noteBusy || !entryId || (!dirty && pinned),
                onClick: saveNote,
              }, noteBusy ? '抹胶水…' : ((!dirty && pinned) ? '贴好了' : (dirty ? '就这句，贴这儿' : '贴这儿'))),
            ),
            h('span', {
              className: 'tw7-note-status' + (noteMsg && /没|太|找不到|只读|稍后|再试/.test(noteMsg) ? ' is-err' : ''),
              'data-v5-journal-status': noteMsg ? '1' : '0', role: 'status', 'aria-live': 'polite',
            }, noteMsg || ''),
          );
        }
        return null;
      }

      var ordered = items.slice().sort(function (a, b) { return tw7Num(a.z, 0) - tw7Num(b.z, 0); });
      var pieceNodes = ordered.map(renderPiece).filter(Boolean);

      var noteIt = null; var replyIt = null;
      items.forEach(function (x) { if (x.kind === 'note') noteIt = x; if (x.kind === 'reply') replyIt = x; });
      var threadPath = '';
      if (noteIt && replyIt) {
        var ax = tw7Num(noteIt.x, 500), ay = tw7Num(noteIt.y, 500), bx = tw7Num(replyIt.x, 500), by = tw7Num(replyIt.y, 500);
        var mx = (ax + bx) / 2 + (by - ay) * 0.14;
        var my = (ay + by) / 2 - (bx - ax) * 0.14;
        threadPath = 'M ' + ax + ' ' + ay + ' Q ' + mx + ' ' + my + ' ' + bx + ' ' + by;
      }

      var header = h('header', { className: 'tw7-jhead' },
        h('div', { className: 'tw7-jhead-l' },
          h('div', { className: 'tw7-jkicker' },
            h('span', { className: 'tw7-jkicker-t' }, '日记本 · 旅行手账'),
            h(Tw7Clover, { className: 'tw7-clover' }),
            h('small', { className: 'tw7-jhintline', 'data-v7-journal-hint': '1' }, '纸片随便拖，叠歪了算你的。'),
            away ? h('small', { className: 'tw7-jaway', 'data-v5-journal-away': '1' }, '它还没回来') : null,
          ),
          entry ? h('div', { className: 'tw7-jtitle' },
            h('b', { 'data-v5-journal-city': entryId }, '第 ' + nth + ' 趟 · ' + (entry.cityName || '远方')),
            entry.title ? h('em', null, entry.title) : null,
          ) : h('div', { className: 'tw7-jtitle' }, h('b', null, '还没有第一页')),
        ),
        h('div', { className: 'tw7-jhead-r' },
          h('span', { className: 'tw7-diary-seal', 'aria-hidden': 'true' }, '日 记'),
          entry && tdate ? h('span', { className: 'tw7-jdate' }, tdate) : null,
          entry ? h('button', {
            type: 'button', className: 'tw7-textbtn', 'data-v7-journal-reset': 'all', 'data-v5-action': 'journal-reset',
            title: resetArm ? '再点一下确认' : '把纸片全摊回原位', 'aria-label': resetArm ? '再点一下确认全部摊回原位' : '把纸片全摊回原位', onClick: resetAll,
          }, resetArm ? '再点一下' : '摊回原样') : null,
          h('button', {
            type: 'button', className: 'tw7-round' + (sound ? '' : ' is-off'), 'data-v7-journal-sound': sound ? 'on' : 'off',
            'aria-label': sound ? '关掉翻纸声' : '打开翻纸声', 'aria-pressed': sound ? 'true' : 'false',
            title: sound ? '翻纸声：开' : '翻纸声：关', onClick: toggleSound,
          }, '♪'),
          h('button', {
            type: 'button', className: 'tw7-round tw7-close', 'data-v5-action': 'close',
            'aria-label': '合上旅行手账', title: '合上（Esc）', onClick: p.onClose || undefined,
          }, '×'),
        ),
      );

      var emptyNode = h('div', { className: 'tw7-jempty', 'data-v5-journal-empty': '1' },
        h('span', { className: 'tw7-jempty-ghost tw7-jempty-ticket', 'aria-hidden': 'true' }),
        h('span', { className: 'tw7-jempty-ghost tw7-jempty-photo', 'aria-hidden': 'true' }, h('i'), h('b', null, '第一张照片')),
        h('span', { className: 'tw7-jempty-ghost tw7-jempty-leaf', 'aria-hidden': 'true' }, h(Tw7Clover)),
        h('span', { className: 'tw7-jempty-ghost tw7-jempty-scribble', 'aria-hidden': 'true' }, '等它回来，再贴第一张票根'),
        h('div', { className: 'tw7-jempty-text' },
          away ? h('b', null, '它还没回来') : h('b', null, '这页还没贴上东西'),
          h('small', null, away
            ? '等它回来，票根和照片就都有了。'
            : '等它回来，这里就有票根和照片了。'),
          h('i', null, away ? '等它回来，这页就有东西贴了。' : '等它回来，这页就有东西贴了。'),
        ),
      );

      var stageNode = h('div', {
        className: 'tw7-stage' + (turn ? ' is-turn-' + turn : '') + (tw7JournalCrowded(items) ? ' is-crowded' : ''),
        ref: stageRef,
        'data-v5-journal-entry': entryId, 'data-v5-journal-page': String(safePage), 'data-v5-journal-total': String(total),
        'data-v7-journal-stage': '1', 'data-v7-journal-entry': entryId, 'data-v7-journal-page': String(safePage),
      },
        h('div', { className: 'tw7-stage-inner' },
          threadPath ? h('svg', { className: 'tw7-thread', viewBox: '0 0 1000 1000', preserveAspectRatio: 'none', 'aria-hidden': 'true' },
            h('path', { d: threadPath }),
          ) : null,
          pieceNodes,
        ),
        h('span', { className: 'tw7-curl', 'aria-hidden': 'true' }),
      );

      var footer = h('footer', { className: 'tw7-jfoot' },
        h('button', {
          type: 'button', className: 'tw7-turn', 'data-v5-action': 'journal-prev', 'data-v7-action': 'journal-prev',
          disabled: !canPrev, 'aria-label': '上一页', onClick: function () { go(-1); },
        }, h('i', { 'aria-hidden': 'true' }, '‹'), h('b', null, '上一页')),
        nav
          ? h('div', { className: 'tw7-pageno' }, h('b', null, '第 ' + nth + ' 趟'), h('i', null, '日记 · 旅行手账'))
          : h('div', { className: 'tw7-pageno' },
              h('b', { 'data-v5-journal-page-indicator': '1', 'data-v7-journal-page-no': String(safePage + 1) }, pno),
              h('i', null, '共 ' + total + ' 页'),
            ),
        h('button', {
          type: 'button', className: 'tw7-turn tw7-turn-next', 'data-v5-action': 'journal-next', 'data-v7-action': 'journal-next',
          disabled: !canNext, 'aria-label': '下一页', onClick: function () { go(1); },
        }, h('b', null, '下一页'), h('i', { 'aria-hidden': 'true' }, '›')),
      );

      var saveMsgNode = saveMsg ? h('span', {
        className: 'tw7-savemsg is-' + (saveState || 'saved'),
        'data-v7-journal-save-msg': '1', role: 'status', 'aria-live': 'polite',
      }, saveMsg) : null;
      var embedTools = embedded ? h('div', { className: 'tw7-jembed-tools' },
        h('div', { className: 'tw7-jembed-hint' },
          h(Tw7Clover, { className: 'tw7-clover' }),
          h('span', { className: 'tw7-jhintline', 'data-v7-journal-hint': '1' }, '纸片随便拖，叠歪了算你的。'),
        ),
        entry ? h('button', {
          type: 'button', className: 'tw7-textbtn', 'data-v7-journal-reset': 'all', 'data-v5-action': 'journal-reset',
          title: resetArm ? '再点一下确认' : '把纸片全摊回原位', 'aria-label': resetArm ? '再点一下确认全部摊回原位' : '把纸片全摊回原位', onClick: resetAll,
        }, resetArm ? '再点一下' : '摊回原样') : null,
      ) : null;

      // 统一日记本里：只交出手账内页（工具行 + 拼贴舞台），书壳/页眉/页脚/翻页都由 TwDiaryBook 统一托管。
      if (embedded) {
        return h('div', {
          ref: rootRef,
          className: 'tw7-jembed',
          'data-v7': 'journal', 'data-v7-journal': '1', 'data-v7-journal-embedded': '1',
          'data-v7-journal-compact': compact ? '1' : '0',
          'data-v7-journal-save-state': saveState || 'idle',
          role: 'group', 'aria-label': '旅行手账',
          onKeyDown: onRootKey,
        },
          embedTools,
          saveMsgNode,
          total === 0 ? emptyNode : stageNode,
        );
      }

      return h('div', {
        ref: rootRef,
        className: 'tw7-veil tw7-veil-journal',
        'data-v5-overlay': 'journal', 'data-v5-journal-book': '1', 'data-v7': 'journal',
        'data-v7-journal': '1', 'data-v7-journal-compact': compact ? '1' : '0',
        'data-v7-journal-save-state': saveState || 'idle',
        role: 'dialog', 'aria-modal': 'true', 'aria-label': '旅行手账', tabIndex: -1,
        onClick: function (ev) { if (ev.target === ev.currentTarget && p.onClose) p.onClose(); },
        onKeyDown: onRootKey,
      },
        h('div', { className: 'tw7-book tw7-journal' },
          h('span', { className: 'tw7-stitch', 'aria-hidden': 'true' }),
          h('span', { className: 'tw7-rings', 'aria-hidden': 'true' }, [0, 1, 2, 3, 4].map(function (i) { return h('i', { key: 'ring-' + i }); })),
          h('div', { className: 'tw7-page' },
            h('span', { className: 'tw7-grain', 'aria-hidden': 'true' }),
            header,
            saveMsgNode,
            total === 0 ? emptyNode : stageNode,
            total === 0 ? null : footer,
          ),
        ),
      );
    }
