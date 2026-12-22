    /* ═══════════════════════════════════════════════════════════════════
     * V6 · 旅行手账（TwJournalBook）与三叶草小铺 / 行囊（TwShopBook）
     * 独立 overlay 组件，由 89 以 h(TwJournalBook/TwShopBook, {...}) 挂载；
     * 与 82 日常日记本无关；不写长日记；只走 act('/life/journal-note' | '/life/shop')。
     * ═══════════════════════════════════════════════════════════════════ */

    function twJournalEntries(journal) {
      const list = twList(journal && journal.entries).filter((e) => e && typeof e === 'object');
      return list.slice().sort((a, b) => twNum(b.at, 0) - twNum(a.at, 0));
    }

    function TwJournalBook(props) {
      const p = props || {};
      const entries = twJournalEntries(p.journal);
      const away = p.away === true;
      const embedded = p.embedded === true;
      const nav = p.nav && typeof p.nav === 'object' ? p.nav : null;
      const albumPcs = twList(p.pcs);
      const byId = {};
      albumPcs.forEach((pc) => { if (pc && pc.id) byId[String(pc.id)] = pc; });
      const total = Math.max(1, entries.length);
      const [page, setPage] = React.useState(() => Math.max(0, Math.min(total - 1, twNum(p.initialPage, 0))));
      const [drafts, setDrafts] = React.useState({});
      const [busy, setBusy] = React.useState(false);
      const [status, setStatus] = React.useState('');
      const busyRef = React.useRef(false);
      const safePage = Math.max(0, Math.min(total - 1, page));
      const entry = entries[safePage] || null;
      const entryId = entry ? twStr(entry.id) : '';
      const baseNote = entry && entry.userNote != null ? twStr(entry.userNote) : '';
      const draft = Object.prototype.hasOwnProperty.call(drafts, entryId) ? drafts[entryId] : baseNote;
      const canPrev = nav ? !!nav.canPrev : safePage > 0;
      const canNext = nav ? !!nav.canNext : safePage < entries.length - 1;
      const nth = entry ? (p.ordinal != null ? Math.max(1, twNum(p.ordinal, 1)) : safePage + 1) : 1;
      const go = (delta) => {
        if (nav) {
          if (delta < 0) { if (nav.canPrev && typeof nav.onPrev === 'function') nav.onPrev(); }
          else if (delta > 0) { if (nav.canNext && typeof nav.onNext === 'function') nav.onNext(); }
          return;
        }
        const next = Math.max(0, Math.min(entries.length - 1, safePage + delta));
        if (next !== safePage) { setPage(next); setStatus(''); }
      };
      const onKey = (ev) => {
        if (!ev || !ev.key) return;
        if (ev.key === 'ArrowLeft') { ev.preventDefault(); go(-1); }
        else if (ev.key === 'ArrowRight') { ev.preventDefault(); go(1); }
        else if (ev.key === 'Escape') { ev.preventDefault(); if (p.onClose) p.onClose(); }
      };
      const setDraft = (v) => {
        if (!entryId) return;
        setDrafts((old) => Object.assign({}, old, { [entryId]: String(v == null ? '' : v).slice(0, 60) }));
        setStatus('');
      };
      const save = async () => {
        if (busyRef.current || !entryId) return;
        const text = String(draft == null ? '' : draft).trim().slice(0, 60);
        const actFn = typeof p.act === 'function' ? p.act : null;
        if (!actFn) { setStatus('便签还没连上，稍后再存。'); return; }
        busyRef.current = true;
        setBusy(true);
        setStatus('');
        let res = null;
        try { res = await actFn('/life/journal-note', { entryId, text }); } catch (err) { res = null; }
        busyRef.current = false;
        setBusy(false);
        if (res && res.ok !== false) {
          setDrafts((old) => Object.assign({}, old, { [entryId]: text }));
          setStatus(text ? '便签收好了，等它下次回来会看到。' : '便签擦掉了。');
          return;
        }
        const r = res && res.reason;
        setStatus(!res ? '没连上，便签还在手里；稍后再存。'
          : r === 'bad-text' ? '便签太长了，留一句短的就好。'
            : r === 'bad-entry' || r === 'no-entry' ? '这页手账找不到了。'
              : r === 'readonly' ? '存档只读，先存不进去。'
                : '没存上，便签还在手里；再试一次。');
      };
      const cardNodes = entry ? twList(entry.cardIds).map((cid) => {
        const pc = byId[String(cid)] || null;
        if (!pc) return null;
        const copies = entry.copies || [];
        const copyN = twList(copies).filter((x) => String(x) === String(cid)).length;
        return h('button', {
          key: 'jcard-' + cid, type: 'button', className: 'tw-jcard' + (pc.variant === 'night' ? ' tw-jcard-night' : '') + (pc.kind === 'photo' ? ' tw-jcard-photo' : ''),
          'data-v5-journal-card': pc.id, 'data-v5-journal-card-kind': pc.kind || 'city', 'data-v5-journal-card-copy': copyN ? String(copyN) : undefined,
          onClick: () => { if (p.onOpenCard) p.onOpenCard(pc, safePage); },
        },
          h('span', { className: 'tw-jcard-art' }, h(TwImg, {
            className: 'tw-jcard-img', src: pc.illustration || '', fallbackSrc: pc.photoSrc || '', alt: '',
            fallbackNode: h('span', { className: 'tw-jcard-fb', 'aria-hidden': 'true' }, '邮'),
          })),
          h('span', { className: 'tw-jcard-meta' },
            h('b', null, pc.title || pc.cityName || '明信片'),
            h('small', null, (pc.kind === 'city' ? '城市' : pc.kind === 'photo' ? '随手拍' : pc.kind === 'companion' ? '同行' : '纪念物') + (pc.rarity ? ' · ' + pc.rarity : '') + (copyN ? ' · 复本 ×' + copyN : '')),
          ),
        );
      }).filter(Boolean) : [];
      const copyList = entry ? twList(entry.copies) : [];
      const ticket = entry && entry.ticket && typeof entry.ticket === 'object' ? entry.ticket : {};
      if (embedded) {
        if (!entry) {
          return h('div', { className: 'tw-journal-embed', 'data-v7-journal-embedded': '1', onKeyDown: onKey },
            h('div', { className: 'tw-journal-empty', 'data-v5-journal-empty': '1' },
              h('span', { className: 'tw-journal-empty-t' }, '旅行手账还空着'),
              h('small', null, '等它从远方回来，就会带回第一页票根和短签。'),
            ),
          );
        }
        return h('div', { className: 'tw-journal-embed', 'data-v7-journal-embedded': '1', onKeyDown: onKey },
          h('div', { className: 'tw-journal-paper', 'data-v5-journal-entry': entryId, 'data-v5-journal-page': String(safePage), 'data-v5-journal-total': String(entries.length) },
            h('div', { className: 'tw-journal-ticket', 'data-v5-journal-ticket': '1' },
              h('span', { className: 'tw-journal-ticket-code' }, ticket.code || ('J-' + (entry.tripId || safePage + 1))),
              h('span', { className: 'tw-journal-ticket-route' }, ticket.route || ((entry.cityName || '远方') + ' → 路上')),
              h('small', { className: 'tw-journal-ticket-date' }, twDateText(entry.at) || ''),
              h('i', { className: 'tw-journal-ticket-cut', 'aria-hidden': 'true' }),
            ),
            h('div', { className: 'tw-journal-headline' },
              h('b', { className: 'tw-journal-city', 'data-v5-journal-city': entryId }, '第 ' + nth + ' 趟 · ' + (entry.cityName || '远方')),
              h('small', { className: 'tw-journal-entry-title' }, entry.title || ''),
            ),
            twList(entry.lines).length
              ? h('div', { className: 'tw-journal-lines' }, twList(entry.lines).slice(0, 2).map((line, i) => h('p', { key: 'jl-' + i, 'data-v5-journal-line': String(i) }, line)))
              : null,
            entry.note ? h('div', { className: 'tw-journal-note-short', 'data-v5-journal-short': '1' }, h('b', null, '它写：'), h('span', null, entry.note)) : null,
            entry.clue ? h('div', { className: 'tw-journal-clue', 'data-v5-journal-clue': '1' }, h('b', null, '线索'), h('span', null, entry.clue)) : null,
            entry.reply ? h('div', { className: 'tw-journal-reply', 'data-v5-journal-reply': '1' }, h('b', null, '它说'), h('span', null, entry.reply)) : null,
            h('div', { className: 'tw-journal-cards-wrap' },
              h('div', { className: 'tw-journal-cards-head' },
                h('span', null, '这趟贴下的明信片'),
                h('small', { 'data-v5-journal-copies': '1' }, copyList.length ? '复本 ' + copyList.length + ' 张' : '没有复本'),
              ),
              cardNodes.length
                ? h('div', { className: 'tw-journal-cards' }, cardNodes)
                : h('div', { className: 'tw-journal-cards-empty' }, '这趟没有新贴下的卡片，票根还在。'),
            ),
          ),
          h('div', { className: 'tw-journal-note-wrap' },
            h('label', { className: 'tw-journal-note-label', htmlFor: 'tw-journal-note-' + entryId }, '在页脚留一句便签', h('small', null, '≤60 字 · 它下次回来会看到')),
            h('textarea', {
              id: 'tw-journal-note-' + entryId, className: 'tw-journal-note-input', 'data-v5-journal-note': '1', 'data-v5-journal-note-entry': entryId,
              value: draft, maxLength: 60, rows: 2, placeholder: '想对它说的一句话…',
              onChange: (ev) => setDraft(ev && ev.target ? ev.target.value : ''),
            }),
            h('div', { className: 'tw-journal-note-foot' },
              h('button', { type: 'button', className: 'tw-journal-save', 'data-v5-action': 'journal-save', 'data-v5-journal-save': '1', disabled: busy || !entryId, onClick: save }, busy ? '正在收好…' : '收好这句'),
              h('span', { className: 'tw-journal-status', 'data-v5-journal-status': status ? '1' : '0', role: 'status' }, status || ''),
            ),
          ),
        );
      }

      return h('div', {
        className: 'tw-veil tw-journal-veil', 'data-v5-overlay': 'journal', 'data-v5-journal-book': '1',
        role: 'dialog', 'aria-label': '旅行手账', tabIndex: -1,
        onClick: (ev) => { if (ev.target === ev.currentTarget && p.onClose) p.onClose(); },
        onKeyDown: onKey,
      },
        h('div', { className: 'tw-journal' },
          h('button', { type: 'button', className: 'tw-x', 'data-v5-action': 'close', 'aria-label': '合上旅行手账', onClick: p.onClose }, '×'),
          h('div', { className: 'tw-journal-head' },
            h('div', { className: 'tw-journal-titles' },
              h('span', { className: 'tw-journal-title' }, '旅行手账'),
              h('small', { className: 'tw-journal-sub' }, '每趟一页 · 票根、短签、线索，还有贴下来的明信片'),
            ),
            away ? h('small', { className: 'tw-journal-away', 'data-v5-journal-away': '1' }, '它还在路上') : null,
            h('span', { className: 'tw-journal-seal', 'aria-hidden': 'true' }, '在 路 上'),
          ),
          entries.length === 0
            ? h('div', { className: 'tw-journal-empty', 'data-v5-journal-empty': '1' },
                h('span', { className: 'tw-journal-empty-t' }, away ? '它正在路上' : '旅行手账还空着'),
                h('small', null, away
                  ? '这一趟的票根和短签还在路上，等它回来，这一页就会贴满。'
                  : '等它从远方回来，就会带回第一页票根和短签。'),
              )
            : h(React.Fragment, null,
                h('div', { className: 'tw-journal-paper', 'data-v5-journal-entry': entryId, 'data-v5-journal-page': String(safePage), 'data-v5-journal-total': String(entries.length) },
                  h('div', { className: 'tw-journal-ticket', 'data-v5-journal-ticket': '1' },
                    h('span', { className: 'tw-journal-ticket-code' }, ticket.code || ('J-' + (entry.tripId || safePage + 1))),
                    h('span', { className: 'tw-journal-ticket-route' }, ticket.route || ((entry.cityName || '远方') + ' → 路上')),
                    h('small', { className: 'tw-journal-ticket-date' }, twDateText(entry.at) || ''),
                    h('i', { className: 'tw-journal-ticket-cut', 'aria-hidden': 'true' }),
                  ),
                  h('div', { className: 'tw-journal-headline' },
                    h('b', { className: 'tw-journal-city', 'data-v5-journal-city': entryId }, '第 ' + nth + ' 趟 · ' + (entry.cityName || '远方')),
                    h('small', { className: 'tw-journal-entry-title' }, entry.title || ''),
                  ),
                  twList(entry.lines).length
                    ? h('div', { className: 'tw-journal-lines' }, twList(entry.lines).slice(0, 2).map((line, i) => h('p', { key: 'jl-' + i, 'data-v5-journal-line': String(i) }, line)))
                    : null,
                  entry.note ? h('div', { className: 'tw-journal-note-short', 'data-v5-journal-short': '1' }, h('b', null, '它写：'), h('span', null, entry.note)) : null,
                  entry.clue ? h('div', { className: 'tw-journal-clue', 'data-v5-journal-clue': '1' }, h('b', null, '线索'), h('span', null, entry.clue)) : null,
                  entry.reply ? h('div', { className: 'tw-journal-reply', 'data-v5-journal-reply': '1' }, h('b', null, '它说'), h('span', null, entry.reply)) : null,
                  h('div', { className: 'tw-journal-cards-wrap' },
                    h('div', { className: 'tw-journal-cards-head' },
                      h('span', null, '这趟贴下的明信片'),
                      h('small', { 'data-v5-journal-copies': '1' }, copyList.length ? '复本 ' + copyList.length + ' 张' : '没有复本'),
                    ),
                    cardNodes.length
                      ? h('div', { className: 'tw-journal-cards' }, cardNodes)
                      : h('div', { className: 'tw-journal-cards-empty' }, '这趟没有新贴下的卡片，票根还在。'),
                  ),
                ),
                h('div', { className: 'tw-journal-note-wrap' },
                  h('label', { className: 'tw-journal-note-label', htmlFor: 'tw-journal-note-' + entryId }, '在页脚留一句便签', h('small', null, '≤60 字 · 它下次回来会看到')),
                  h('textarea', {
                    id: 'tw-journal-note-' + entryId, className: 'tw-journal-note-input', 'data-v5-journal-note': '1', 'data-v5-journal-note-entry': entryId,
                    value: draft, maxLength: 60, rows: 2, placeholder: '想对它说的一句话…',
                    onChange: (ev) => setDraft(ev && ev.target ? ev.target.value : ''),
                  }),
                  h('div', { className: 'tw-journal-note-foot' },
                    h('button', { type: 'button', className: 'tw-journal-save', 'data-v5-action': 'journal-save', 'data-v5-journal-save': '1', disabled: busy || !entryId, onClick: save }, busy ? '正在收好…' : '收好这句'),
                    h('span', { className: 'tw-journal-status', 'data-v5-journal-status': status ? '1' : '0', role: 'status' }, status || ''),
                  ),
                ),
                h('div', { className: 'tw-journal-nav' },
                  h('button', { type: 'button', className: 'tw-journal-btn', 'data-v5-action': 'journal-prev', disabled: !canPrev, onClick: () => go(-1), 'aria-label': '上一页' }, '‹ 上一页'),
                nav
                  ? h('span', { className: 'tw-journal-page' }, '日记 · 旅行手账')
                  : h('span', { className: 'tw-journal-page', 'data-v5-journal-page-indicator': '1' }, (safePage + 1) + ' / ' + entries.length),
                  h('button', { type: 'button', className: 'tw-journal-btn', 'data-v5-action': 'journal-next', disabled: !canNext, onClick: () => go(1), 'aria-label': '下一页' }, '下一页 ›'),
                ),
              ),
        ),
      );
    }

    /* ───────────── 三叶草小铺 + 行囊 ───────────── */

    function twShopItems(shop) {
      const raw = shop && shop.items;
      const list = [];
      if (Array.isArray(raw)) raw.forEach((it) => { if (it && typeof it === 'object' && it.id != null) list.push(it); });
      else if (raw && typeof raw === 'object') Object.keys(raw).forEach((id) => { const it = raw[id]; if (it && typeof it === 'object') list.push(Object.assign({ id }, it)); });
      const order = { bento: 0, tool: 1, charm: 2 };
      const slotOf = (it) => twStr(it && (it.slot || it.kind));
      return list.slice().sort((a, b) => (order[slotOf(a)] == null ? 9 : order[slotOf(a)]) - (order[slotOf(b)] == null ? 9 : order[slotOf(b)]) || twNum(a.price, 0) - twNum(b.price, 0));
    }

    function twShopPack(pack) {
      const p = pack && typeof pack === 'object' ? pack : {};
      return { bento: p.bento || null, tool: p.tool || null, charm: p.charm || null };
    }

    function TwShopBook(props) {
      const p = props || {};
      const shop = p.shop && typeof p.shop === 'object' ? p.shop : {};
      const items = twShopItems(shop);
      const propWallet = twNum(shop.wallet, twNum(p.wallet, 0));
      const propPack = twShopPack(shop.pack);
      const [local, setLocal] = React.useState(null);
      const [busy, setBusy] = React.useState(false);
      const [note, setNote] = React.useState('');
      const busyRef = React.useRef(false);
      const wallet = local ? local.wallet : propWallet;
      const pack = local ? local.pack : propPack;
      const itemById = {};
      items.forEach((it) => { itemById[twStr(it.id)] = it; });
      const priceOf = (it) => Math.max(0, twNum(it && it.price, twNum(it && it.cost, 0)));
      const nameOf = (id) => { const it = itemById[twStr(id)]; return it ? (twStr(it.name) || twStr(id)) : twStr(id) || '空'; };
      const effectOf = (it) => twStr(it && (it.desc || it.effect || it.line || it.text || it.note));
      const slotNames = { bento: '行粮', tool: '随身物', charm: '护身符' };
      const slotOf = (it) => { const s = twStr(it && (it.slot || it.kind)); return s === 'bento' || s === 'tool' || s === 'charm' ? s : 'tool'; };
      const close = () => { if (!busyRef.current && p.onClose) p.onClose(); };
      const applyShop = (res, nextPack, nextWallet) => {
        const fresh = res && res.shop && typeof res.shop === 'object' ? res.shop
          : (res && res.secondLife && res.secondLife.shop && typeof res.secondLife.shop === 'object' ? res.secondLife.shop : null);
        if (fresh) {
          setLocal({ wallet: twNum(fresh.wallet, nextWallet), pack: twShopPack(fresh.pack) });
        } else {
          setLocal({ wallet: Math.max(0, nextWallet), pack: nextPack });
        }
      };
      const failMsg = (res) => {
        if (!res) return '没连上，行囊还没动；稍后再试。';
        const r = res.reason;
        return r === 'no-clover' ? '三叶草不够，去院子里再采几株吧。'
          : r === 'slot-busy' ? '这一格已经装着东西了，先取下再换。'
            : r === 'slot-empty' ? '这一格本来就是空的，不用取。'
            : r === 'bad-item' ? '小铺里没有这件东西。'
              : r === 'bad-action' ? '小铺没听懂，再点一次。'
                : r === 'readonly' ? '存档只读，先买不了。'
                  : '没买成，三叶草还在。';
      };
      const buy = async (id) => {
        if (busyRef.current) return;
        const it = itemById[twStr(id)];
        if (!it) { setNote('小铺里没有这件东西。'); return; }
        const slot = slotOf(it);
        const price = priceOf(it);
        if (pack[slot]) { setNote('「' + slotNames[slot] + '」这格已经装着「' + nameOf(pack[slot]) + '」了，先取下再买。'); return; }
        if (wallet < price) { setNote('三叶草不够，还差 ' + (price - wallet) + ' 株。'); return; }
        const actFn = typeof p.act === 'function' ? p.act : null;
        if (!actFn) { setNote('小铺还没开张，稍等一下。'); return; }
        busyRef.current = true;
        setBusy(true);
        setNote('');
        let res = null;
        try { res = await actFn('/life/shop', { action: 'buy', id: twStr(it.id) }); } catch (err) { res = null; }
        busyRef.current = false;
        setBusy(false);
        if (!res || res.ok === false) { setNote(failMsg(res)); return; }
        const nextPack = Object.assign({}, pack, { [slot]: twStr(it.id) });
        applyShop(res, nextPack, wallet - price);
        setNote('装进行囊：' + (twStr(it.name) || twStr(it.id)) + '。这趟出门就会带上。');
      };
      const remove = async (slot) => {
        if (busyRef.current) return;
        const cur = pack[slot];
        if (!cur) return;
        const it = itemById[twStr(cur)];
        const refund = it ? priceOf(it) : 0;
        const actFn = typeof p.act === 'function' ? p.act : null;
        if (!actFn) { setNote('小铺还没开张，稍等一下。'); return; }
        busyRef.current = true;
        setBusy(true);
        setNote('');
        let res = null;
        try { res = await actFn('/life/shop', { action: 'remove', slot }); } catch (err) { res = null; }
        busyRef.current = false;
        setBusy(false);
        if (!res || res.ok === false) { setNote(failMsg(res)); return; }
        const nextPack = Object.assign({}, pack, { [slot]: null });
        applyShop(res, nextPack, wallet + refund);
        setNote('取下了「' + nameOf(cur) + '」，退回 ' + refund + ' 株三叶草。');
      };
      const slotBlock = (slot) => {
        const id = pack[slot];
        return h('div', { className: 'tw-shop-slot' + (id ? ' tw-is-on' : ''), 'data-v5-shop-slot': slot, 'data-v5-shop-slot-item': id || '' },
          h('span', { className: 'tw-shop-slot-kind' }, slotNames[slot]),
          id
            ? h(React.Fragment, null,
                h('b', { className: 'tw-shop-slot-name' }, nameOf(id)),
                h('button', { type: 'button', className: 'tw-shop-slot-x', 'data-v5-action': 'shop-remove', 'data-v5-shop-remove': slot, disabled: busy, 'aria-label': '取下 ' + nameOf(id), onClick: () => remove(slot) }, '取下'),
              )
            : h('span', { className: 'tw-shop-slot-empty' }, '空着'),
        );
      };
      const itemNode = (it) => {
        const id = twStr(it.id);
        const slot = slotOf(it);
        const price = priceOf(it);
        const occupied = pack[slot];
        const isOwned = occupied === id;
        const poor = wallet < price;
        const disabled = busy || !!occupied || poor;
        const why = isOwned ? '已经装进这趟的行囊了'
          : occupied ? '先取下「' + slotNames[slot] + '」里的东西'
            : poor ? '三叶草还差 ' + (price - wallet) + ' 株'
              : '';
        return h('div', {
          key: id, className: 'tw-shop-item' + (isOwned ? ' tw-is-owned' : '') + (disabled ? ' tw-is-off' : ''),
          'data-v5-shop-item': id, 'data-v5-shop-slot-ref': slot, 'data-v5-shop-price': String(price),
        },
          h('div', { className: 'tw-shop-item-main' },
            h('span', { className: 'tw-shop-item-kind' }, slotNames[slot] || slot),
            h('b', { className: 'tw-shop-item-name' }, twStr(it.name) || id),
            h('small', { className: 'tw-shop-item-effect' }, effectOf(it)),
            why ? h('small', { className: 'tw-shop-item-why', 'data-v5-shop-why': '1' }, why) : null,
          ),
          h('div', { className: 'tw-shop-item-buy' },
            h('span', { className: 'tw-shop-price' }, h('i', { 'aria-hidden': 'true' }, '三叶草'), String(price)),
            h('button', {
              type: 'button', className: 'tw-shop-buy', 'data-v5-action': 'shop-buy', 'data-v5-shop-buy': id,
              disabled, 'aria-label': '买下 ' + (twStr(it.name) || id) + '，' + price + ' 株三叶草', onClick: () => buy(id),
            }, isOwned ? '已装上' : '买下'),
          ),
        );
      };
      return h('div', {
        className: 'tw-veil tw-shop-veil', 'data-v5-overlay': 'shop', 'data-v5-shop-book': '1', 'data-v5-shop-wallet': String(wallet),
        role: 'dialog', 'aria-label': '三叶草小铺', tabIndex: -1,
        onClick: (ev) => { if (ev.target === ev.currentTarget) close(); },
        onKeyDown: (ev) => { if (ev && ev.key === 'Escape' && !busyRef.current && p.onClose) { try { ev.preventDefault(); } catch (err) { /* ignore */ } p.onClose(); } },
      },
        h('div', { className: 'tw-shop' },
          h('button', { type: 'button', className: 'tw-x', 'data-v5-action': 'close', 'aria-label': '合上小铺', onClick: close }, '×'),
          h('div', { className: 'tw-shop-head' },
            h('div', { className: 'tw-shop-titles' },
              h('span', { className: 'tw-shop-title' }, '三叶草小铺'),
              h('small', { className: 'tw-shop-sub' }, '院子里的三叶草，可以换这趟出门的行粮和随身物；和家里寄的便当不是一回事'),
            ),
            h('span', { className: 'tw-shop-wallet', 'data-v5-shop-wallet-chip': '1', title: '三叶草钱包' }, h('i', { 'aria-hidden': 'true' }, '三叶草'), h('b', null, String(wallet))),
          ),
          h('div', { className: 'tw-shop-pack', 'data-v5-shop-pack': '1' },
            h('div', { className: 'tw-shop-pack-head' }, '这趟行囊', h('small', null, '有空位就能买；取下会全额退回三叶草')),
            h('div', { className: 'tw-shop-slots' }, slotBlock('bento'), slotBlock('tool'), slotBlock('charm')),
          ),
          note ? h('div', { className: 'tw-shop-note', 'data-v5-shop-note': '1', role: 'status' }, note) : null,
          h('div', { className: 'tw-shop-list-head' }, '小铺里的东西', h('small', null, '行粮改这趟的远近；相机/提灯/护身符让归来的明信片多一种样子')),
          items.length
            ? h('div', { className: 'tw-shop-list' }, items.map(itemNode))
            : h('div', { className: 'tw-shop-empty', 'data-v5-shop-empty': '1' }, '小铺今天还没摆东西，等它收拾好再来。'),
          h('div', { className: 'tw-shop-foot' }, '三叶草不够就去院子采一株；买下后行囊里能看见，取下全额退回。'),
        ),
      );
    }
