    /* ═══════════════════════════════════════════════════════════════════
     * V5.2 · 日记归家 + 寄便当（89a-travel-diary.js）
     *  - TwDiaryBook：V5 家「日记本」浮层外壳；内层直接复用 82-diary.js 的 DiaryPage（逻辑/默认昨天/
     *    懒生成/空页/翻页/旧 5 篇全不动），只加慢日子纸本风标题与关闭。
     *  - CanteenBento：独立食堂面板（80-canteen.js）在 secondLife.status==='away' 时用的便当盒 +
     *    空饭盒回执。只调 POST /bento {keys}，绝不调 /feed；一趟一份、不催不诱。
     *  两组件都只在客户端；本文件排在 89 之后、90 之前，函数声明在同一 build 作用域内提升。
     * ═══════════════════════════════════════════════════════════════════ */

    function TwDiaryBook(props) {
      const p = props || {};
      const st = p.st || {};
      return h('div', {
        className: 'tw-veil tw-diary-veil', 'data-v5-overlay': 'diary', 'data-v5-diary-book': '1',
        role: 'dialog', 'aria-label': '鲨猪的日记本', tabIndex: -1,
        onClick: (ev) => { if (ev.target === ev.currentTarget && p.onClose) p.onClose(); },
        onKeyDown: (ev) => { if (ev && ev.key === 'Escape' && p.onClose) { try { ev.preventDefault(); } catch (err) { /* ignore */ } p.onClose(); } },
      },
        h('div', { className: 'tw-diary-book' },
          h('button', { type: 'button', className: 'tw-diary-x', 'data-v5-action': 'close', 'data-v5-diary-close': '1', 'aria-label': '合上日记本', onClick: p.onClose }, '×'),
          h('div', { className: 'tw-diary-head' },
            h('div', { className: 'tw-diary-titles' },
              h('span', { className: 'tw-diary-title' }, '鲨猪的日记本'),
              h('small', { className: 'tw-diary-sub' }, '一天一页 · 没写的那天就空着，慢慢补'),
            ),
            h('span', { className: 'tw-diary-seal', 'aria-hidden': 'true' }, '日 记'),
          ),
          h('div', { className: 'tw-diary-sheet', 'data-v5-diary-sheet': '1' }, h(DiaryPage, { st: st })),
        ),
      );
    }

    /* ───────────── 食堂 · 寄便当（away）与空饭盒回执 ───────────── */

    /**
     * 旧日回忆小卡：旧物（room 的 object: 卡）与旧识（post 的 friend: 卡）共用一张慢日子小卡。
     * data-v5-overlay="old-object" | "old-friend"；在 .spg portal 内，×/遮罩/ESC 可关；不进明信片册。
     */
    function TwOldMemory(props) {
      const p = props || {};
      const item = p.item || {};
      const isFriend = p.kind === 'friend';
      const id = twStr(item.id || item.oldCardId || '');
      const name = twStr(item.name) || '旧日';
      const role = twStr(item.role) || '旧识';
      const line = twStr(item.line) || (isFriend ? '旧日认识的朋友。' : '一件旧物，安安静静留在屋里。');
      const times = Math.max(1, Math.floor(twNum(item.times, 1)));
      let img = twStr(item.image);
      if (!img && !isFriend) {
        const key = id.replace(/^object:/, '');
        try { if (typeof twArt === 'function') img = twArt('object-' + key + '.jpg'); } catch (err) { img = ''; }
      }
      return h('div', {
        className: 'tw-veil tw-oldmem-veil' + (isFriend ? ' tw-oldmem-is-friend' : ' tw-oldmem-is-object'),
        'data-v5-overlay': isFriend ? 'old-friend' : 'old-object',
        'data-v5-old-memory': isFriend ? 'friend' : 'object',
        'data-v5-old-object': isFriend ? undefined : id,
        'data-v5-old-friend': isFriend ? id : undefined,
        role: 'dialog', 'aria-label': isFriend ? '旧识' : '旧物', tabIndex: -1,
        onClick: (ev) => { if (ev.target === ev.currentTarget && p.onClose) p.onClose(); },
        onKeyDown: (ev) => { if (ev && ev.key === 'Escape' && p.onClose) { try { ev.preventDefault(); } catch (err) { /* ignore */ } p.onClose(); } },
      },
        h('div', { className: 'tw-oldmem-card' + (isFriend ? ' tw-oldmem-friend' : ' tw-oldmem-object') },
          h('button', { type: 'button', className: 'tw-oldmem-x', 'data-v5-action': 'close', 'data-v5-oldmem-close': '1', 'aria-label': isFriend ? '合上旧识小卡' : '合上旧物小卡', onClick: p.onClose }, '×'),
          h('span', { className: 'tw-oldmem-badge', 'data-v5-old-mark': '1' }, '旧日'),
          h('div', { className: 'tw-oldmem-art' },
            h(TwImg, {
              className: 'tw-oldmem-img', src: img, alt: '',
              fallbackNode: h('span', { className: 'tw-oldmem-img-fb', 'aria-hidden': 'true' }, isFriend ? '友' : '旧'),
            }),
          ),
          h('div', { className: 'tw-oldmem-body' },
            h('div', { className: 'tw-oldmem-type', 'data-v5-oldmem-type': isFriend ? 'friend' : 'object' }, isFriend ? '旧识 · 以前在路上认识的朋友' : '旧物 · 一直留在屋里'),
            h('b', { className: 'tw-oldmem-name' }, name),
            isFriend ? h('span', { className: 'tw-oldmem-role' }, role) : null,
            h('p', { className: 'tw-oldmem-line' }, line),
            isFriend ? h('span', { className: 'tw-oldmem-times', 'data-v5-oldmem-times': String(times), 'data-v5-oldmem-reunions': String(times) }, '重逢 ×' + times) : null,
          ),
          h('div', { className: 'tw-oldmem-hint' }, isFriend ? '旧日认识的人 · 合上回邮局' : '旧日的小东西 · 合上回小屋'),
        ),
      );
    }

    function bentoGainOf(item) {
      const v = { common: 22, rare: 30, epic: 38, legendary: 48 }[(item && item.rarity) || 'common'] || 22;
      return (item && item.kind === 'drink') ? { food: 2, water: v } : { food: v, water: 3 };
    }

    function bentoImg(key, item, size) {
      const emoji = (item && item.emoji) || '🍱';
      try { if (typeof foodImg === 'function') return foodImg(key, size || 28, emoji); } catch (err) { /* ignore */ }
      return h('span', { className: 'spg-tiffin-emoji', 'aria-hidden': 'true' }, emoji);
    }

    function CanteenBento(props) {
      const p = props || {};
      const st = p.st || {};
      const c = st.canteen || {};
      const cat = st.catalog || {};
      const inv = st.inventory || {};
      const sl = st.secondLife || {};
      const away = p.away != null ? !!p.away : (sl.status === 'away');
      const actFn = typeof p.act === 'function' ? p.act : null;
      const trip = sl.trip || {};
      const tripId = String(trip.startedAt != null ? trip.startedAt : (sl.awaySince != null ? sl.awaySince : (sl.startedAt != null ? sl.startedAt : '')));
      const [open, setOpen] = React.useState(false);
      const [picked, setPicked] = React.useState([]);
      const [busy, setBusy] = React.useState(false);
      const [note, setNote] = React.useState('');
      const [sentLocal, setSentLocal] = React.useState(null); // {tripId, keys}
      const busyRef = React.useRef(false);

      const remoteBento = c.bento && typeof c.bento === 'object' ? c.bento : null;
      const remoteSent = !!(remoteBento && Array.isArray(remoteBento.keys) && remoteBento.keys.length
        && (remoteBento.tripId == null || String(remoteBento.tripId) === tripId));
      const localSent = !!(sentLocal && sentLocal.tripId === tripId && sentLocal.keys && sentLocal.keys.length);
      const sent = remoteSent || localSent;
      const sentKeys = localSent ? sentLocal.keys : (remoteSent ? remoteBento.keys : []);
      const receipt = c.bentoReceipt && typeof c.bentoReceipt === 'object' ? c.bentoReceipt : null;
      const activeKeys = sent ? sentKeys : picked;
      const showBox = open && away;

      React.useEffect(() => {
        if (!away && open) { setOpen(false); setNote(''); }
      }, [away, open]);

      if (!away && !receipt && !showBox) return null;

      // 目录顺序的库存（只列背包里还有的）；同 key 可以装多件，按库存扣。
      const stockKeys = Object.keys(cat).filter((k) => (Number(inv[k]) || 0) > 0);
      const nameOf = (k) => (cat[k] && cat[k].name) || k;
      const gainOf = (k) => bentoGainOf(cat[k] || {});
      const totalKeys = sent ? sentKeys : picked;
      const totalFood = totalKeys.reduce((n, k) => n + gainOf(k).food, 0);
      const totalWater = totalKeys.reduce((n, k) => n + gainOf(k).water, 0);
      const usedOf = (k) => picked.filter((x) => x === k).length;

      const addKey = (k) => {
        if (busyRef.current || sent) return;
        if (picked.length >= 3) { setNote('便当盒只有三格，先拿掉一格再装。'); return; }
        if ((Number(inv[k]) || 0) - usedOf(k) <= 0) { setNote('背包里的「' + nameOf(k) + '」不够了，换一样吧。'); return; }
        setPicked(picked.concat([k]));
        setNote('');
      };
      const removeKey = (k) => {
        if (busyRef.current) return;
        const i = picked.lastIndexOf(k);
        if (i < 0) return;
        setPicked(picked.slice(0, i).concat(picked.slice(i + 1)));
        setNote('');
      };
      const closeBox = () => { if (busyRef.current) return; setOpen(false); };
      const send = async () => {
        if (busyRef.current) return;
        if (!away) { setNote('它已经回来了，这一份不用寄啦。'); return; }
        if (sent) { setNote('这一趟已经寄过一份了，等它回来吧。'); return; }
        if (!picked.length) { setNote('先往便当盒里装一样食物，再交给鸽子。'); return; }
        if (!actFn) { setNote('鸽子还没来，等一下再试。'); return; }
        busyRef.current = true;
        setBusy(true);
        setNote('');
        let res = null;
        try { res = await actFn('/bento', { keys: picked.slice() }); } catch (err) { res = null; }
        busyRef.current = false;
        setBusy(false);
        if (res && res.ok !== false) {
          const keys = picked.slice();
          setSentLocal({ tripId, keys });
          setPicked([]);
          setNote('已寄出，鸽子带上便当飞走了。它在外面会自己吃，这份是加餐。');
          if (typeof p.setToast === 'function') {
            try { p.setToast('寄出啦 · 鸽子的翅膀捎去一份加餐'); } catch (err) { /* ignore */ }
          }
          return;
        }
        const reason = res && res.reason;
        const msg = !res ? '没连上，便当还在手里；稍后再交给鸽子。'
          : reason === 'already-sent' ? '这一趟已经寄过一份了，等它回来吧。'
            : reason === 'not-away' ? '它已经回来了，这一份不用寄啦。'
              : reason === 'out-of-stock' ? '背包里的这份不够了，换一样再装。'
                : reason === 'bad-bento' ? '便当还没装好，检查一下再交给鸽子。'
                  : reason === 'readonly' ? '存档只读，先寄不出去。'
                    : reason === 'inflight' ? '鸽子还没飞回来，等一小会儿。'
                      : '没寄出去，便当还在手里；再试一次。';
        setNote(msg);
        if (typeof p.setToast === 'function') { try { p.setToast(msg); } catch (err) { /* ignore */ } }
      };

      const receiptNames = receipt
        ? (Array.isArray(receipt.foodNames) && receipt.foodNames.length
            ? receipt.foodNames
            : (Array.isArray(receipt.keys) ? receipt.keys.map(nameOf) : []))
        : [];
      const receiptText = receipt
        ? ('空饭盒回执 · ' + (receipt.cityName || '远方') + (receiptNames.length ? ' · ' + receiptNames.join('、') : '') + ' · 吃光啦')
        : '';
      const receiptNode = receipt
        ? h('div', { className: 'spg-tiffin-receipt' + (showBox ? ' spg-tiffin-receipt-in' : ''), 'data-v5-bento-receipt': '1', role: 'note' },
            h('b', { className: 'spg-tiffin-receipt-t' }, '空饭盒回执'),
            h('span', { className: 'spg-tiffin-receipt-main' }, (receipt.cityName || '远方') + (receiptNames.length ? ' · ' + receiptNames.join('、') : '') + ' · 吃光啦'),
          )
        : null;

      const banner = away && !showBox
        ? h('div', { className: 'spg-tiffin-away', 'data-v5-bento-away': '1', role: 'note' },
            h('span', { className: 'spg-tiffin-away-t' }, '它出门了 · 可以寄一份便当'),
            h('button', {
              type: 'button', className: 'spg-tiffin-open', 'data-v5-bento-open': '1', 'aria-label': '打开便当盒，寄一份便当',
              onClick: () => { setOpen(true); setNote(''); },
            }, '装便当'),
          )
        : null;

      const slotNode = (i) => {
        const k = activeKeys[i];
        const it = k ? (cat[k] || { name: k }) : null;
        return h('div', {
          key: 'slot-' + i, className: 'spg-tiffin-slot' + (k ? ' spg-tiffin-slot-filled' : ''), 'data-v5-bento-slot': String(i), 'data-key': k || '',
        },
          k
            ? h(React.Fragment, null,
                h('span', { className: 'spg-tiffin-slot-art' }, bentoImg(k, it, 30)),
                h('span', { className: 'spg-tiffin-slot-name' }, it.name || k),
                !sent ? h('button', {
                  type: 'button', className: 'spg-tiffin-slot-x', 'data-v5-bento-item': 'remove', 'data-key': k,
                  'aria-label': '拿掉 ' + (it.name || k), disabled: busy, onClick: () => removeKey(k),
                }, '×') : null,
              )
            : h('span', { className: 'spg-tiffin-slot-empty' }, '空位'),
        );
      };

      const box = showBox ? h('div', {
        className: 'spg-tiffin-veil', 'data-v5-bento-veil': '1',
        onClick: (ev) => { if (ev.target === ev.currentTarget) closeBox(); },
      },
        h('div', {
          className: 'spg-tiffin', 'data-v5-bento-box': '1', 'data-v5-bento-away': '1', role: 'dialog', 'aria-label': '给它装一份便当', 'aria-modal': 'true',
        },
          h('button', { type: 'button', className: 'spg-tiffin-x', 'data-v5-bento-close': '1', 'aria-label': '合上便当盒', onClick: closeBox }, '×'),
          h('div', { className: 'spg-tiffin-head' },
            h('div', { className: 'spg-tiffin-titles' },
              h('span', { className: 'spg-tiffin-title' }, '给它寄一份便当'),
              h('small', { className: 'spg-tiffin-sub' }, '它出门了 · 可以寄一份便当；它在外面会自己吃，这份是加餐'),
            ),
            h('span', { className: 'spg-tiffin-stamp', 'aria-hidden': 'true' }, '便 当'),
          ),
          h('div', { className: 'spg-tiffin-slots' }, [0, 1, 2].map(slotNode)),
          h('div', { className: 'spg-tiffin-totals', 'data-v5-bento-totals': '1' },
            h('span', { className: 'spg-tiffin-total', 'data-v5-bento-total-food': String(totalFood) }, '饱食 +' + totalFood),
            h('span', { className: 'spg-tiffin-dot', 'aria-hidden': 'true' }, '·'),
            h('span', { className: 'spg-tiffin-total', 'data-v5-bento-total-drink': String(totalWater) }, '水分 +' + totalWater),
            h('small', { className: 'spg-tiffin-total-hint' }, sent ? '已经交给鸽子啦' : '3 格内，装几样都行'),
          ),
          sent
            ? h('div', { className: 'spg-tiffin-sent', 'data-v5-bento-sent': '1', role: 'status' },
                '这一趟已经寄出：' + sentKeys.map(nameOf).join('、') + '。一趟一份，剩下的等它回来。')
            : null,
          note ? h('div', { className: 'spg-tiffin-note', 'data-v5-bento-note': '1', role: 'status' }, note) : null,
          h('button', {
            type: 'button', className: 'spg-tiffin-send', 'data-v5-bento-send': '1',
            disabled: busy || sent || !picked.length,
            onClick: send,
          }, sent ? '已寄出' : busy ? '鸽子正在打包…' : '装好了，交给鸽子'),
          h('div', { className: 'spg-tiffin-stock-head' },
            h('span', null, '背包里的食材'),
            h('small', null, '点一下装进盒子；同一份可以装多件，按库存来'),
          ),
          stockKeys.length
            ? h('div', { className: 'spg-tiffin-stock' },
                stockKeys.map((k) => {
                  const it = cat[k] || { name: k };
                  const left = (Number(inv[k]) || 0) - usedOf(k);
                  const canAdd = !busy && !sent && left > 0 && picked.length < 3;
                  return h('button', {
                    key: k, type: 'button',
                    className: 'spg-tiffin-food' + (!canAdd ? ' spg-tiffin-food-off' : ''),
                    'data-v5-bento-item': 'add', 'data-key': k, 'data-left': String(Math.max(0, left)),
                    'aria-label': '装入 ' + (it.name || k) + (left > 0 ? '，还剩 ' + left + ' 份' : '，已装完'),
                    'aria-disabled': canAdd ? 'false' : 'true',
                    disabled: busy || sent,
                    onClick: () => addKey(k),
                  },
                    h('span', { className: 'spg-tiffin-food-art' }, bentoImg(k, it, 26)),
                    h('span', { className: 'spg-tiffin-food-info' },
                      h('b', null, it.name || k),
                      h('small', null, (it.kind === 'drink' ? '水分 +' + gainOf(k).water : '饱食 +' + gainOf(k).food) + ' · 剩 ' + Math.max(0, left)),
                    ),
                  );
                }),
              )
            : h('div', { className: 'spg-tiffin-empty', 'data-v5-bento-empty': '1', role: 'note' },
                '背包里没有可以装的食物；先去做点好吃的，或等它带东西回来。'),
          receiptNode,
        ),
      ) : null;

      return h(React.Fragment, null,
        receipt && !showBox ? receiptNode : null,
        banner,
        box,
      );
    }
