    /* ═══════════════════════════════════════════════════════════════════════════
     * V7 · 三叶草小铺 + 行囊（TwShopBookV7）——「雨后院子里的条纹棚小摊 + 一只旧行囊」
     * props 同 V6 TwShopBook：shop, wallet, act, onClose（可加 st）。
     * 五件商品 = 摊上实物（assets/travel/v7/shop-<id>.png，缺图回退手绘占位）。
     * 常态只有图 + 名 + 价签；选中才弹手写吊牌（1 行效果 + 装进行囊）。
     * 点/拖商品装袋 → /life/shop {action:'buy', id}；袋口「取下」→ {action:'remove', slot}。
     * 成功后以后端 res.shop / res.secondLife.shop 为准；失败回滚 + 场景短反馈。
     * ═══════════════════════════════════════════════════════════════════════════ */

    var TW7_SHOP_SLOTS = ['bento', 'tool', 'charm'];
    var TW7_SHOP_SLOT_NAME = { bento: '行粮', tool: '随身物', charm: '护身符' };
    var TW7_SHOP_COPY = {
      'no-clover': '三叶草不够，去院子里再采几株吧。',
      'slot-busy': '这一格已经装着了，先把布袋里的取出来。',
      'slot-empty': '这一格本来就是空的。',
      'bad-item': '小铺里没有这件东西。',
      'bad-slot': '小铺没听懂，再点一次。',
      'bad-action': '小铺没听懂，再点一次。',
      'readonly': '存档只读，先买不了。',
    };

    function tw7ShopItems(shop) {
      var raw = shop && shop.items;
      var list = [];
      if (Array.isArray(raw)) raw.forEach(function (it) { if (it && typeof it === 'object' && it.id != null) list.push(it); });
      else if (raw && typeof raw === 'object') Object.keys(raw).forEach(function (id) { var it = raw[id]; if (it && typeof it === 'object') list.push(Object.assign({ id: id }, it)); });
      var order = { bento: 0, tool: 1, charm: 2 };
      var slotOf = function (it) { return tw7Str(it && (it.slot || it.kind)); };
      return list.slice().sort(function (a, b) {
        var oa = order[slotOf(a)] == null ? 9 : order[slotOf(a)];
        var ob = order[slotOf(b)] == null ? 9 : order[slotOf(b)];
        return oa - ob || tw7Num(a.price, 0) - tw7Num(b.price, 0);
      });
    }
    function tw7ShopPack(pack) {
      var p = pack && typeof pack === 'object' ? pack : {};
      return { bento: p.bento || null, tool: p.tool || null, charm: p.charm || null };
    }
    function tw7ShopSlotOf(it) {
      var s = tw7Str(it && (it.slot || it.kind));
      return s === 'bento' || s === 'tool' || s === 'charm' ? s : 'tool';
    }
    function tw7ShopPriceOf(it) { return Math.max(0, tw7Num(it && it.price, tw7Num(it && it.cost, 0))); }
    function tw7ShopEffectOf(it) {
      var t = tw7Str(it && (it.desc || it.effectLine || it.line || it.text || it.note));
      if (t.indexOf('duration:') === 0) t = '';
      return t || '出门路上多一样照应。';
    }
    function tw7ShopArt(id) { return tw7Art('shop-' + tw7Str(id) + '.png'); }

    function TwShopBookV7(props) {
      var p = props || {};
      var shop = p.shop && typeof p.shop === 'object' ? p.shop : {};
      var items = tw7ShopItems(shop);
      var propWallet = Math.max(0, Math.floor(tw7Num(shop.wallet, tw7Num(p.wallet, 0))));
      var propPack = tw7ShopPack(shop.pack);
      var stLocal = React.useState(null); var local = stLocal[0]; var setLocal = stLocal[1];
      var stBusy = React.useState(false); var busy = stBusy[0]; var setBusy = stBusy[1];
      var stSel = React.useState(''); var selected = stSel[0]; var setSelected = stSel[1];
      var stNote = React.useState(''); var note = stNote[0]; var setNote = stNote[1];
      var stSound = React.useState(function () { return tw7SoundOn(); }); var sound = stSound[0]; var setSound = stSound[1];
      var stDrag = React.useState(null); var drag = stDrag[0]; var setDrag = stDrag[1];
      var stOver = React.useState(''); var overSlot = stOver[0]; var setOverSlot = stOver[1];
      var stFly = React.useState([]); var flyers = stFly[0]; var setFlyers = stFly[1];
      var stReturned = React.useState(''); var returnedId = stReturned[0]; var setReturnedId = stReturned[1];

      var wallet = local ? local.wallet : propWallet;
      var pack = local ? local.pack : propPack;
      var shownWallet = tw7UseRollingNumber(wallet);

      var rootRef = React.useRef(null);
      var jarRef = React.useRef(null);
      var bagRef = React.useRef(null);
      var slotEls = React.useRef({});
      var busyRef = React.useRef(false);
      var noteTimer = React.useRef(0);
      var flyTimer = React.useRef(0);
      var flySeq = React.useRef(0);
      var movedRef = React.useRef(false);
      var dragRef = React.useRef(null);
      var dragCleanRef = React.useRef(null);
      var overRef = React.useRef('');
      var returnedTimer = React.useRef(0);

      var itemById = {};
      items.forEach(function (it) { itemById[tw7Str(it.id)] = it; });
      var nameOf = function (id) { var it = itemById[tw7Str(id)]; return it ? (tw7Str(it.name) || tw7Str(id)) : (tw7Str(id) || '空'); };
      var totalLeaves = wallet <= 0 ? 0 : Math.min(8, Math.max(1, Math.ceil(wallet / 4)));

      function say(text) {
        var msg = tw7Str(text).slice(0, 80);
        setNote(msg);
        if (noteTimer.current) { try { window.clearTimeout(noteTimer.current); } catch (e) { /* ignore */ } }
        noteTimer.current = window.setTimeout(function () { noteTimer.current = 0; setNote(''); }, 2800);
      }
      function whyOf(it) {
        if (!it) return '';
        var slot = tw7ShopSlotOf(it);
        var id = tw7Str(it.id);
        var price = tw7ShopPriceOf(it);
        if (pack[slot] === id) return 'already';
        if (pack[slot]) return 'slot-busy';
        if (wallet < price) return 'no-clover';
        return '';
      }
      function whyText(it, code) {
        if (code === 'already') return '已经在行囊里了';
        if (code === 'slot-busy') return '这格已经装着了';
        if (code === 'no-clover') return '还差 ' + Math.max(0, tw7ShopPriceOf(it) - wallet) + ' 株';
        return '装进行囊';
      }
      function failMsg(res) {
        if (!res) return '没连上，行囊还没动；稍后再试。';
        var r = res.reason;
        return TW7_SHOP_COPY[r] || '没买成，三叶草还在。';
      }

      function applyShop(res, nextPack, nextWallet) {
        var fresh = res && res.shop && typeof res.shop === 'object' ? res.shop
          : (res && res.secondLife && res.secondLife.shop && typeof res.secondLife.shop === 'object' ? res.secondLife.shop : null);
        if (fresh) {
          setLocal({ wallet: Math.max(0, Math.floor(tw7Num(fresh.wallet, nextWallet))), pack: tw7ShopPack(fresh.pack) });
        } else {
          setLocal({ wallet: Math.max(0, Math.floor(nextWallet)), pack: nextPack });
        }
      }

      function pick(id) {
        if (busyRef.current) return;
        var it = itemById[tw7Str(id)];
        if (!it) return;
        if (selected !== tw7Str(id)) { setSelected(tw7Str(id)); tw7Sfx('tap'); }
        var why = whyOf(it);
        if (why) { say(why === 'already' ? '它已经在行囊里了。' : why === 'slot-busy' ? '「' + TW7_SHOP_SLOT_NAME[tw7ShopSlotOf(it)] + '」的布袋已经装满了，先把里面的取出来。' : '三叶草还差 ' + Math.max(0, tw7ShopPriceOf(it) - wallet) + ' 株。'); tw7Sfx('error'); }
      }

      function bindDrag() {
        if (dragCleanRef.current || typeof window === 'undefined' || !window.addEventListener) return;
        function mv(ev) { onWinMove(ev); }
        function up(ev) { onWinUp(ev); }
        window.addEventListener('pointermove', mv);
        window.addEventListener('pointerup', up);
        window.addEventListener('pointercancel', up);
        dragCleanRef.current = function () {
          try { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); } catch (e) { /* ignore */ }
          dragCleanRef.current = null;
        };
      }
      function onLotDown(ev, it) {
        if (ev && ev.button != null && ev.button !== 0) return;
        var root = rootRef.current;
        if (!root || typeof root.getBoundingClientRect !== 'function') return;
        var rr = root.getBoundingClientRect();
        if (!rr || !(rr.width > 0)) return;
        dragRef.current = { id: tw7Str(it.id), sx: tw7Num(ev.clientX, 0), sy: tw7Num(ev.clientY, 0), rx: rr.left, ry: rr.top, moved: false, slot: tw7ShopSlotOf(it) };
        movedRef.current = false;
        bindDrag();
      }
      function hitSlot(slot, clientX, clientY) {
        var sEl = slotEls.current[slot];
        var bEl = bagRef.current;
        for (var i = 0; i < 2; i += 1) {
          var el = i === 0 ? sEl : bEl;
          if (!el || typeof el.getBoundingClientRect !== 'function') continue;
          var r = el.getBoundingClientRect();
          if (r && r.width > 0 && clientX >= r.left - 12 && clientX <= r.right + 12 && clientY >= r.top - 12 && clientY <= r.bottom + 12) return true;
        }
        return false;
      }
      function onWinMove(ev) {
        var d = dragRef.current;
        if (!d || !ev) return;
        var dx = tw7Num(ev.clientX, 0) - d.sx;
        var dy = tw7Num(ev.clientY, 0) - d.sy;
        if (!d.moved) {
          if (Math.sqrt(dx * dx + dy * dy) <= 6) return;
          d.moved = true;
          movedRef.current = true;
          setSelected(d.id);
        }
        setDrag({ id: d.id, x: tw7Num(ev.clientX, 0) - d.rx, y: tw7Num(ev.clientY, 0) - d.ry });
        var hit = hitSlot(d.slot, tw7Num(ev.clientX, 0), tw7Num(ev.clientY, 0));
        var nextOver = hit ? d.slot : '';
        overRef.current = nextOver;
        setOverSlot(nextOver);
      }
      function onWinUp() {
        var d = dragRef.current;
        if (!d) return;
        try { if (dragCleanRef.current) dragCleanRef.current(); } catch (e) { /* ignore */ }
        dragRef.current = null;
        setDrag(null);
        var hit = overRef.current;
        overRef.current = '';
        setOverSlot('');
        if (!d.moved) return;
        if (hit && hit === d.slot) attemptBuy(d.id);
        movedRef.current = false;
      }

      async function attemptBuy(id) {
        if (busyRef.current) return;
        var it = itemById[tw7Str(id)];
        if (!it) { say('小铺里没有这件东西。'); return; }
        var slot = tw7ShopSlotOf(it);
        var price = tw7ShopPriceOf(it);
        var why = whyOf(it);
        if (why) {
          say(why === 'already' ? '它已经在行囊里了。' : why === 'slot-busy' ? '「' + TW7_SHOP_SLOT_NAME[slot] + '」的布袋已经装满了，先把里面的取出来。' : '三叶草还差 ' + Math.max(0, price - wallet) + ' 株。');
          tw7Sfx('error');
          return;
        }
        var actFn = typeof p.act === 'function' ? p.act : null;
        if (!actFn) { say('小铺还没开张，稍等一下。'); return; }
        busyRef.current = true;
        setBusy(true);
        setNote('');
        var res = null;
        try { res = await actFn('/life/shop', { action: 'buy', id: tw7Str(it.id) }); } catch (err) { res = null; }
        busyRef.current = false;
        setBusy(false);
        if (!res || res.ok === false) {
          say(failMsg(res));
          tw7Sfx('error');
          return;
        }
        var nextPack = Object.assign({}, pack);
        nextPack[slot] = tw7Str(it.id);
        applyShop(res, nextPack, wallet - price);
        setSelected('');
        setReturnedId('');
        spawnFlyers('buy', slot);
        say('装进行囊：' + (tw7Str(it.name) || tw7Str(it.id)) + '。这趟出门就会带上。');
        tw7Sfx('clover'); tw7Sfx('bag'); tw7Sfx('coin');
      }

      async function attemptRemove(slot) {
        if (busyRef.current) return;
        if (TW7_SHOP_SLOTS.indexOf(slot) < 0) return;
        var cur = pack[slot];
        if (!cur) { say('这一格本来就是空的。'); return; }
        var it = itemById[tw7Str(cur)];
        var refund = it ? tw7ShopPriceOf(it) : 0;
        var actFn = typeof p.act === 'function' ? p.act : null;
        if (!actFn) { say('小铺还没开张，稍等一下。'); return; }
        busyRef.current = true;
        setBusy(true);
        setNote('');
        var res = null;
        try { res = await actFn('/life/shop', { action: 'remove', slot: slot }); } catch (err) { res = null; }
        busyRef.current = false;
        setBusy(false);
        if (!res || res.ok === false) {
          say(failMsg(res));
          tw7Sfx('error');
          return;
        }
        var nextPack = Object.assign({}, pack);
        nextPack[slot] = null;
        applyShop(res, nextPack, wallet + refund);
        if (selected === tw7Str(cur)) setSelected('');
        setReturnedId(tw7Str(cur));
        if (returnedTimer.current) { try { window.clearTimeout(returnedTimer.current); } catch (e) { /* ignore */ } }
        returnedTimer.current = window.setTimeout(function () { returnedTimer.current = 0; setReturnedId(''); }, 900);
        spawnFlyers('remove', slot);
        say('取下了「' + nameOf(cur) + '」，退回 ' + refund + ' 株三叶草。');
        tw7Sfx('bag'); tw7Sfx('clover'); tw7Sfx('coin');
      }

      function spawnFlyers(dir, slot) {
        if (tw7PrefersReduced()) return;
        var root = rootRef.current;
        var jar = jarRef.current;
        var sEl = slotEls.current[slot];
        if (!root || !jar || !sEl || typeof root.getBoundingClientRect !== 'function') return;
        var rr = root.getBoundingClientRect();
        var jr = jar.getBoundingClientRect();
        var sr = sEl.getBoundingClientRect();
        if (!rr.width || !jr.width || !sr.width) return;
        var from = dir === 'remove' ? sr : jr;
        var to = dir === 'remove' ? jr : sr;
        var fx = from.left + from.width / 2 - rr.left;
        var fy = from.top + from.height * 0.42 - rr.top;
        var tx = to.left + to.width / 2 - rr.left - fx;
        var ty = to.top + to.height * 0.45 - rr.top - fy;
        var list = [];
        for (var i = 0; i < 6; i += 1) {
          var ang = (i / 6) * Math.PI * 2;
          list.push({
            key: 'fly-' + (flySeq.current + i),
            x: fx + Math.cos(ang) * 12, y: fy + Math.sin(ang) * 9,
            tx: tx + Math.cos(ang) * (20 + i * 4), ty: ty + Math.sin(ang) * (16 + i * 3),
            delay: (i * 0.045).toFixed(2), spin: (i % 2 ? 1 : -1) * (120 + i * 26),
          });
        }
        flySeq.current += 6;
        setFlyers(list);
        if (flyTimer.current) { try { window.clearTimeout(flyTimer.current); } catch (e) { /* ignore */ } }
        flyTimer.current = window.setTimeout(function () { flyTimer.current = 0; setFlyers([]); }, 1000);
      }

      function tapJar() {
        if (wallet <= 0) { say('罐子空空的，去院子里采几株三叶草吧。'); tw7Sfx('error'); return; }
        say('罐子里还有 ' + wallet + ' 株三叶草，挑一件带出门吧。');
        tw7Sfx('coin');
      }
      function toggleSound() {
        var next = !sound;
        setSound(next);
        tw7SetSound(next);
        if (next) tw7Sfx('tap');
      }
      function close() {
        if (busyRef.current) return;
        if (p.onClose) p.onClose();
      }
      function onRootKey(ev) {
        if (!ev || ev.key !== 'Escape') return;
        if (ev.preventDefault) ev.preventDefault();
        if (ev.stopPropagation) ev.stopPropagation();
        if (selected) { setSelected(''); setNote(''); return; }
        if (busyRef.current) return;
        if (p.onClose) p.onClose();
      }
      function onSlotClick(slot) {
        if (busyRef.current) return;
        if (pack[slot]) return;
        if (!selected) return;
        var it = itemById[selected];
        if (it && tw7ShopSlotOf(it) === slot) attemptBuy(selected);
      }
      React.useEffect(function () {
        /* 打开就把焦点放进摊位：Esc 由本层先接住（不会连旅行面板一起关） */
        try { if (rootRef.current && typeof rootRef.current.focus === 'function') rootRef.current.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
        return function () {
          try { if (noteTimer.current) window.clearTimeout(noteTimer.current); } catch (e) { /* ignore */ }
          try { if (flyTimer.current) window.clearTimeout(flyTimer.current); } catch (e) { /* ignore */ }
          try { if (returnedTimer.current) window.clearTimeout(returnedTimer.current); } catch (e) { /* ignore */ }
          try { if (dragCleanRef.current) dragCleanRef.current(); } catch (e) { /* ignore */ }
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, []);

      /* ── 渲染 ── */
      function lotArt(it, cls) {
        var id = tw7Str(it.id);
        var fb = h('span', { className: 'tw7-lot-fb', 'aria-hidden': 'true' },
          h('span', { className: 'tw7-lot-fb-emoji' }, tw7Str(it.emoji) || '物'),
          h('small', null, tw7Str(it.name) || id),
        );
        return h('span', { className: cls || 'tw7-lot-art', 'data-v5-shop-art': id },
          h(Tw7Img, { src: tw7ShopArt(id), alt: tw7Str(it.name) || id, eager: false, fallbackNode: fb }),
        );
      }

      function lotNode(it) {
        var id = tw7Str(it.id);
        var slot = tw7ShopSlotOf(it);
        var price = tw7ShopPriceOf(it);
        var owned = pack[slot] === id;
        var blockedCode = owned ? 'already' : pack[slot] ? 'slot-busy' : wallet < price ? 'no-clover' : '';
        var isSel = selected === id;
        var cls = 'tw7-lot' + (isSel ? ' is-sel' : '') + (owned ? ' is-owned' : '') + (blockedCode && !isSel ? ' is-blocked' : '') + (returnedId === id ? ' is-returned' : '');
        return h('div', { key: id, className: cls, 'data-v7-shop-lot': id, 'data-shop-id': id },
          (id === 'lantern' || id === 'camera') ? h('span', { className: 'tw7-hang-cord', 'aria-hidden': 'true' }) : null,
          h('button', {
            type: 'button', className: 'tw7-lot-btn', 'data-v7-shop-pick': id, 'data-v5-shop-item': id,
            'data-v5-shop-slot-ref': slot, 'data-v5-shop-price': String(price),
            'aria-label': (tw7Str(it.name) || id) + '，' + price + ' 株三叶草' + (blockedCode === 'already' ? '，已装进行囊' : blockedCode ? '，暂时拿不了' : '，点一下看吊牌'),
            'aria-pressed': isSel ? 'true' : 'false',
            onClick: function (ev) {
              if (ev && ev.stopPropagation) ev.stopPropagation();
              if (movedRef.current) { movedRef.current = false; return; }
              pick(id);
            },
            onFocus: function () { if (!movedRef.current) pick(id); },
            onPointerDown: function (ev) { onLotDown(ev, it); },
            onDragStart: function (ev) { if (ev && ev.preventDefault) ev.preventDefault(); },
          },
            lotArt(it),
            h('span', { className: 'tw7-lot-meta' },
              h('span', { className: 'tw7-lot-name' }, tw7Str(it.name) || id),
              h('span', { className: 'tw7-lot-price', 'data-v7-shop-price-piece': '1' }, h(Tw7Clover, { className: 'tw7-clover' }), h('b', null, String(price))),
            ),
          ),
          owned ? h('span', { className: 'tw7-lot-owned', 'aria-hidden': 'true' }, '已取走') : null,
          isSel ? h('div', {
            className: 'tw7-hangtag', 'data-v7-shop-tag': id, role: 'group',
            'aria-label': (tw7Str(it.name) || id) + ' 的吊牌：' + tw7ShopEffectOf(it),
          },
            h('span', { className: 'tw7-hangtag-pin', 'aria-hidden': 'true' }),
            h('p', { className: 'tw7-hangtag-line', 'data-v5-shop-desc': '1' }, tw7ShopEffectOf(it)),
            h('div', { className: 'tw7-hangtag-foot' },
              h('span', { className: 'tw7-hangtag-price' }, h(Tw7Clover, { className: 'tw7-clover' }), h('b', null, String(price))),
              h('button', {
                type: 'button', className: 'tw7-tag-btn' + (blockedCode ? ' is-off' : ''),
                'data-v7-shop-bag-btn': id, 'data-v5-shop-buy': id, 'data-v5-action': 'shop-buy',
                'data-v7-shop-why': blockedCode || '',
                'aria-label': blockedCode ? whyText(it, blockedCode) : ('把 ' + (tw7Str(it.name) || id) + ' 装进行囊，花 ' + price + ' 株三叶草'),
                disabled: busy || !!blockedCode,
                onClick: function (ev) { if (ev && ev.stopPropagation) ev.stopPropagation(); attemptBuy(id); },
              }, busy ? '正在装…' : whyText(it, blockedCode)),
            ),
          ) : null,
        );
      }

      function slotNode(slot) {
        var id = pack[slot];
        var it = id ? itemById[tw7Str(id)] : null;
        var label = TW7_SHOP_SLOT_NAME[slot];
        var cls = 'tw7-slot tw7-slot--' + slot + (id ? ' is-filled' : '') + (overSlot === slot ? ' is-over' : '');
        var common = {
          key: 'slot-' + slot,
          ref: function (el) { if (el) slotEls.current[slot] = el; else delete slotEls.current[slot]; },
          'data-v7-shop-slot': slot, 'data-v5-shop-slot': slot, 'data-v5-shop-slot-item': id || '',
          'data-v7-shop-over': overSlot === slot ? '1' : '0',
        };
        if (id) {
          var price = it ? tw7ShopPriceOf(it) : 0;
          return h('button', Object.assign({}, common, {
            type: 'button', className: cls, 'data-v5-action': 'shop-remove', 'data-v5-shop-remove': slot, 'data-v7-shop-remove': slot,
            disabled: busy,
            'aria-label': '取下 ' + nameOf(id) + '，退回 ' + price + ' 株三叶草',
            onClick: function (ev) { if (ev && ev.stopPropagation) ev.stopPropagation(); attemptRemove(slot); },
          }),
            h('span', { className: 'tw7-slot-kind' }, label),
            it ? lotArt(it, 'tw7-slot-art') : h('span', { className: 'tw7-slot-fb', 'aria-hidden': 'true' }, tw7Str(id).slice(0, 2)),
            h('span', { className: 'tw7-slot-name' }, nameOf(id)),
            h('span', { className: 'tw7-slot-take' }, '取出'),
          );
        }
        return h('div', Object.assign({}, common, {
          className: cls + (selected && itemById[selected] && tw7ShopSlotOf(itemById[selected]) === slot ? ' is-ready' : ''),
          role: 'button', tabIndex: -1,
          onClick: function (ev) { if (ev && ev.stopPropagation) ev.stopPropagation(); onSlotClick(slot); },
        }),
          h('span', { className: 'tw7-slot-kind' }, label),
          h('span', { className: 'tw7-slot-empty' }, '空着'),
          h('span', { className: 'tw7-slot-stitch', 'aria-hidden': 'true' }),
        );
      }

      var jarLeaves = [];
      for (var li = 0; li < totalLeaves; li += 1) jarLeaves.push(li);

      var selectedIt = selected ? itemById[selected] : null;

      return h('div', {
        ref: rootRef,
        className: 'tw7-veil tw7-veil-shop',
        'data-v5-overlay': 'shop', 'data-v5-shop-book': '1', 'data-v5-shop-wallet': String(wallet),
        'data-v7': 'shop', 'data-v7-shop': '1', 'data-v7-shop-selected': selected,
        'data-v7-shop-busy': busy ? '1' : '0',
        role: 'dialog', 'aria-modal': 'true', 'aria-label': '三叶草小铺', tabIndex: -1,
        onClick: function (ev) { if (ev.target === ev.currentTarget) close(); },
        onKeyDown: onRootKey,
      },
        h('div', { className: 'tw7-stall' + (drag ? ' is-dragging' : '') + (selected ? ' is-selecting' : ''), 'data-v7-shop-stall': '1' },
          h('span', { className: 'tw7-stall-sky', 'aria-hidden': 'true' }),
          h('span', { className: 'tw7-stall-rain', 'aria-hidden': 'true' }),
          h('span', { className: 'tw7-woodwall', 'aria-hidden': 'true' }),
          h('div', { className: 'tw7-awning', 'aria-hidden': 'true' },
            [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map(function (i) { return h('i', { key: 'aw-' + i }); }),
          ),
          h('div', { className: 'tw7-sign', 'aria-hidden': 'true' },
            h(Tw7Clover, { className: 'tw7-clover' }),
            h('b', null, '三叶草小铺'),
            h('i', null, '出门前，挑一样'),
          ),
          h('div', { className: 'tw7-lamp', 'aria-hidden': 'true' }, h('i', { className: 'tw7-lamp-cord' }), h('i', { className: 'tw7-lamp-bulb' }), h('i', { className: 'tw7-lamp-glow' })),
          h('span', { className: 'tw7-open-tag', 'aria-hidden': 'true' }, h('i', null), '雨后开张'),
          h('div', { className: 'tw7-tools' },
            h('button', {
              type: 'button', className: 'tw7-round' + (sound ? '' : ' is-off'), 'data-v7-shop-sound': sound ? 'on' : 'off',
              'aria-label': sound ? '关掉小摊声' : '打开小摊声', 'aria-pressed': sound ? 'true' : 'false',
              title: sound ? '小摊声：开' : '小摊声：关', onClick: toggleSound,
            }, '♪'),
            h('button', {
              type: 'button', className: 'tw7-round tw7-close', 'data-v5-action': 'close', 'data-v7-shop-close': '1',
              'aria-label': '合上小铺', title: '合上（Esc）', onClick: close,
            }, '×'),
          ),
          h('div', { className: 'tw7-shelf-zone' },
            h('span', { className: 'tw7-cloth', 'aria-hidden': 'true' }),
            h('span', { className: 'tw7-cushion', 'aria-hidden': 'true' }),
            items.length
              ? h('div', { className: 'tw7-lots', 'data-v7-shop-lots': '1' }, items.map(lotNode))
              : h('div', { className: 'tw7-lot-empty', 'data-v5-shop-empty': '1' },
                  h(Tw7Clover, { className: 'tw7-clover' }),
                  h('span', null, '摊上今天空着，等它收拾好再来。'),
                ),
            h('span', { className: 'tw7-shelf-label tw7-sl-a', 'aria-hidden': 'true' }, '行粮 · 护身符'),
            h('span', { className: 'tw7-shelf-label tw7-sl-b', 'aria-hidden': 'true' }, '随身物'),
          ),
          h('div', { className: 'tw7-floor' },
            h('div', { className: 'tw7-bag' + (drag ? ' is-dragging' : ''), 'data-v5-shop-pack': '1', ref: bagRef },
              h('span', { className: 'tw7-bag-handle', 'aria-hidden': 'true' }),
              h('span', { className: 'tw7-bag-flap', 'aria-hidden': 'true' }),
              h('div', { className: 'tw7-bag-head' },
                h('span', { className: 'tw7-bag-tag' }, '旧 行 囊'),
                h('span', { className: 'tw7-bag-sub' }, '这趟要带的'),
              ),
              h('div', { className: 'tw7-slots', 'data-v7-shop-slots': '1' }, TW7_SHOP_SLOTS.map(slotNode)),
            ),
            h('div', { className: 'tw7-jarwrap' + (wallet <= 0 ? ' is-empty' : ''), 'data-v7-shop-jarwrap': '1' },
              h('button', {
                type: 'button', className: 'tw7-jar' + (wallet <= 0 ? ' is-empty' : ''), ref: jarRef,
                'data-v7-shop-jar': '1', 'data-v5-shop-wallet-chip': '1',
                'aria-label': '三叶草罐，里面还有 ' + wallet + ' 株三叶草', title: '三叶草罐',
                onClick: tapJar,
              },
                h('span', { className: 'tw7-jar-lid', 'aria-hidden': 'true' }),
                h('span', { className: 'tw7-jar-glass', 'aria-hidden': 'true' },
                  jarLeaves.map(function (i) {
                    return h('span', { key: 'leaf-' + i, className: 'tw7-jar-leaf', style: { '--i': String(i) } }, h(Tw7Clover, { className: 'tw7-clover' }));
                  }),
                  wallet <= 0 ? h('span', { className: 'tw7-jar-emptyword' }, '空空的') : null,
                ),
                h('span', { className: 'tw7-jar-tag' },
                  h('i', null, '三叶草'),
                  h('b', { key: 'wnum-' + wallet, 'data-v7-shop-wallet-num': '1' }, String(shownWallet)),
                ),
              ),
            ),
          ),
          note ? h('div', { className: 'tw7-shop-say', 'data-v5-shop-note': '1', 'data-v7-shop-say': '1', role: 'status', 'aria-live': 'polite' }, note) : null,
          drag ? (function () {
            var dit = itemById[drag.id];
            if (!dit) return null;
            return h('div', { className: 'tw7-drag-ghost', 'aria-hidden': 'true', style: { left: drag.x + 'px', top: drag.y + 'px' } },
              h(Tw7Img, {
                src: tw7ShopArt(dit.id), alt: '', eager: true,
                fallbackNode: h('span', { className: 'tw7-lot-fb', 'aria-hidden': 'true' }, tw7Str(dit.emoji) || '物'),
              }),
              h('span', { className: 'tw7-drag-ghost-name' }, tw7Str(dit.name) || tw7Str(dit.id)),
            );
          })() : null,
          flyers.map(function (f) {
            return h('span', {
              key: f.key, className: 'tw7-fly', 'aria-hidden': 'true',
              style: { left: f.x + 'px', top: f.y + 'px', '--tx': Math.round(f.tx) + 'px', '--ty': Math.round(f.ty) + 'px', '--delay': f.delay + 's', '--spin': f.spin + 'deg' },
            }, h(Tw7Clover, { className: 'tw7-clover' }));
          }),
        ),
      );
    }
