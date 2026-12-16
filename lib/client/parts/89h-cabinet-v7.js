    /* ═══════════════════════════════════════════════════════════════════
     * V7 · 木质小生灵柜 —— TwCabinetV7（89h-cabinet-v7.js）
     * 暖灯胡桃木展柜：三层展架（SSR 小生灵 / SR 小物 / R 小贴纸）+ 右侧大图展台。
     *  - 已拥有=彩色立绘 + 名字 + 三枚羁绊铜印（亮到当前阶）；
     *  - 未拥有=玻璃罩里的剪影 + 「？」黄铜牌（不给名字/怪癖）；
     *  - 新住客：扭蛋里新得到的小生灵写 `tw-cab-new:v1`，首次开柜高亮「新住客」并亮灯，看过即消；
     *  - 选中：大图 ≥140px（820 下 200+）+ quip + 下一阶还差几份；不筛选（三层按稀有度）。
     * 只读 caps（catalog/owned/bonds/featured）；点击不发请求。由 89 以 h(TwCabinetV7,{caps,onClose}) 挂载。
     * ═══════════════════════════════════════════════════════════════════ */

    const TW_CAB_NEW_KEY = 'tw-cab-new:v1';
    const TW_CAB_SEL_KEY = 'tw-cab-sel:v1';
    const TW_CAB_SEAL_NAMES = ['', '初见', '熟悉', '旅伴'];
    // 第二系列「旅装季」24 只（只用于小铜牌/标识；目录仍完全来自后端 catalog，40/64 动态）。
    const TW_CAB_S2_IDS = ['suitcase_sprite', 'atlas_moth', 'ticket_grub', 'postmark_bird', 'harbor_lighthouse', 'cloud_cable', 'raincoat_sprite', 'stargazer',
      'bento_box', 'picnic_cloth', 'ticket_punch', 'umbrella', 'thermos', 'map_fold', 'snow_globe', 'walking_stick',
      'luggage_tag', 'striped_sock', 'sleep_mask', 'film_roll', 'train_whistle', 'enamel_mug', 'bus_token', 'bandaid'];
    // 旅装异画目前只有老 8 只 SSR 有 trip-<id>.png；新系列 SSR 满阶暂用普通图（不挂「旅装」标，避免空标）。
    const TW_CAB_TRIP_IDS = ['cloud', 'moon_cat', 'crane', 'sun_lamp', 'dew', 'star_snail', 'chime_ray', 'tea_time'];

    function twCabIsS2(id) {
      return TW_CAB_S2_IDS.indexOf(twStr(id)) >= 0;
    }

    function twCabNewRead() {
      try {
        if (typeof localStorage === 'undefined') return [];
        const raw = JSON.parse(localStorage.getItem(TW_CAB_NEW_KEY) || '[]');
        if (!Array.isArray(raw)) return [];
        return raw.map((x) => twStr(x)).filter(Boolean).slice(0, 20);
      } catch (err) { return []; }
    }

    function twCabNewWrite(ids) {
      try {
        if (typeof localStorage === 'undefined') return;
        if (!ids || !ids.length) localStorage.removeItem(TW_CAB_NEW_KEY);
        else localStorage.setItem(TW_CAB_NEW_KEY, JSON.stringify(ids.slice(0, 20)));
      } catch (err) { /* ignore */ }
    }

    function twCabBondOf(caps, id, n) {
      const raw = caps && caps.bonds && typeof caps.bonds === 'object' ? twNum(caps.bonds[id], 0) : 0;
      if (raw > 0) return Math.max(1, Math.min(3, Math.floor(raw)));
      return twBondLevel(n);
    }

    function TwCabinetV7(props) {
      const p = props || {};
      const caps = p.caps || {};
      const catalog = twList(caps.catalog).filter((c) => c && c.id);
      const owned = caps.owned && typeof caps.owned === 'object' ? caps.owned : {};
      const featured = caps.featured || catalog.find((c) => c.id === caps.featuredId) || null;
      const featuredId = twStr(caps.featuredId) || (featured && featured.id) || '';
      const [newIds, setNewIds] = React.useState(() => {
        const fromProp = twList(p.newIds).map((x) => twStr(x));
        const fromLs = twCabNewRead();
        const out = fromProp.slice();
        fromLs.forEach((id) => { if (out.indexOf(id) < 0) out.push(id); });
        return out;
      });
      const [selId, setSelId] = React.useState(() => {
        try {
          if (typeof localStorage !== 'undefined') {
            const saved = twStr(localStorage.getItem(TW_CAB_SEL_KEY));
            if (saved && catalog.some((c) => c.id === saved)) return saved;
          }
        } catch (err) { /* ignore */ }
        // 默认选已拥有的一只（UP 若已拥有优先；否则第一只已拥有；都没有才落到 UP/首只）。
        const featuredOwned = featuredId && twNum(owned[featuredId], 0) > 0;
        if (featuredOwned) return featuredId;
        const firstOwned = catalog.find((c) => twNum(owned[c.id], 0) > 0);
        if (firstOwned) return firstOwned.id;
        if (featuredId) return featuredId;
        return (catalog[0] && catalog[0].id) || '';
      });
      const [flash, setFlash] = React.useState(0);
      const sel = catalog.find((c) => c.id === selId) || catalog[0] || null;
      const selN = sel ? Math.max(0, Math.floor(twNum(owned[sel.id], 0))) : 0;
      const selBond = sel && selN > 0 ? twCabBondOf(caps, sel.id, selN) : 0;
      const selBondName = selBond ? (twBondName(selBond) || TW_CAB_SEAL_NAMES[selBond]) : '';
      const selIsNew = !!(sel && newIds.indexOf(sel.id) >= 0);
      const hasNew = catalog.some((c) => twNum(owned[c.id], 0) > 0 && newIds.indexOf(c.id) >= 0);
      // 旅装：羁绊满阶（旅伴）的老 8 只 SSR 优先用异画 trip-<id>.png（缺图 TwImg 自动回落 charm-<id>.png）。
      const selTrip = !!(sel && selN > 0 && selBond >= 3 && sel.rarity === 'SSR' && TW_CAB_TRIP_IDS.indexOf(sel.id) >= 0);
      const selS2 = !!(sel && twCabIsS2(sel.id));

      // 首次开柜：把「新住客」标记消费掉（本次仍高亮）。
      React.useEffect(() => {
        twCabNewWrite([]);
      }, []);

      const select = (id) => {
        setSelId(id);
        setFlash((v) => v + 1);
        try { if (typeof localStorage !== 'undefined') localStorage.setItem(TW_CAB_SEL_KEY, id); } catch (err) { /* ignore */ }
        try {
          if (typeof document !== 'undefined' && typeof document.querySelector === 'function') {
            const el = document.querySelector('.tw-cabv7-row [data-v5-charm="' + id + '"]');
            if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest', inline: 'center' });
          }
        } catch (err) { /* ignore */ }
      };

      // 展架横向可滑：页头左右箭头一次翻 ~3/4 屏；边缘渐隐 + 「共 n 只」让全部小生灵可发现（40/64 动态）。
      const scrollRow = (ev, dir) => {
        try {
          const cur = ev && ev.currentTarget;
          let shelf = null;
          if (cur && typeof cur.closest === 'function') shelf = cur.closest('.tw-cabv7-shelf');
          if (!shelf && cur && cur.parentNode) shelf = cur.parentNode.parentNode || cur.parentNode;
          const row = shelf && shelf.querySelector ? shelf.querySelector('.tw-cabv7-row') : null;
          if (!row) return;
          const step = Math.max(150, Math.round((row.clientWidth || 480) * 0.72));
          row.scrollLeft = Math.max(0, (row.scrollLeft || 0) + dir * step);
        } catch (err) { /* ignore */ }
      };

      const onKey = (ev) => {
        if (!ev || !ev.key) return;
        if (ev.key === 'Escape') {
          ev.preventDefault();
          if (typeof p.onClose === 'function') p.onClose();
          return;
        }
        if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight' && ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown') return;
        if (!catalog.length) return;
        ev.preventDefault();
        const cur = catalog.findIndex((c) => c.id === selId);
        const dir = (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') ? -1 : 1;
        const next = catalog[(cur + dir + catalog.length) % catalog.length];
        if (next) select(next.id);
      };

      const shelves = [['SSR', '最上层 · 小生灵'], ['SR', '中间层 · 小物'], ['R', '下层 · 小贴纸']];

      const sealRow = (bond, large) => h('span', { className: 'tw-cabv7-seals' + (large ? ' tw-cabv7-seals-lg' : '') },
        [1, 2, 3].map((lv) => h('span', {
          key: lv,
          className: 'tw-cabv7-seal' + (lv <= bond ? ' tw-cabv7-seal-on' : ' tw-cabv7-seal-off') + (lv === bond ? ' tw-cabv7-seal-cur' : ''),
        }, TW_CAB_SEAL_NAMES[lv])),
      );

      let nextText = '';
      if (selN > 0) {
        if (selBond >= 3) nextText = '已满阶 · 旅伴';
        else if (selBond <= 1) nextText = '再 ' + Math.max(0, 2 - selN) + ' 份 · 熟悉';
        else nextText = '再 ' + Math.max(0, 4 - selN) + ' 份 · 旅伴';
      }

      const shelfNodes = shelves.map(([rar, label]) => {
        const items = catalog.filter((c) => c.rarity === rar).sort((a, b) => {
          const na = twNum(owned[a.id], 0); const nb = twNum(owned[b.id], 0);
          if ((na > 0) !== (nb > 0)) return na > 0 ? -1 : 1;
          return (a.index == null ? 0 : a.index) - (b.index == null ? 0 : b.index);
        });
        const more = Math.max(0, items.length - 8);
        const scrollable = more > 0;
        return h('div', { key: rar, className: 'tw-cabv7-shelf tw-cabv7-shelf-' + rar.toLowerCase(), 'data-v5-shelf': rar },
          h('div', { className: 'tw-cabv7-shelfhead' },
            h('span', { className: 'tw-cabv7-shelflabel' }, label),
            h('span', { className: 'tw-cabv7-shelfrule', 'aria-hidden': 'true' }),
            scrollable ? h('span', { className: 'tw-cabv7-more' }, '共 ' + items.length + ' 只 · 左右滑动') : null,
            scrollable ? h('button', { type: 'button', className: 'tw-cabv7-arrow tw-cabv7-arrow-l', 'data-cab-arrow': 'l', 'data-cab-rar': rar, 'aria-label': label + '：往左看更多', title: '往左看', onClick: (ev) => scrollRow(ev, -1) }, '‹') : null,
            scrollable ? h('button', { type: 'button', className: 'tw-cabv7-arrow tw-cabv7-arrow-r', 'data-cab-arrow': 'r', 'data-cab-rar': rar, 'aria-label': label + '：往右看更多', title: '往右看', onClick: (ev) => scrollRow(ev, 1) }, '›') : null,
          ),
          items.length === 0
            ? h('div', { className: 'tw-cabv7-shelfnone' }, '这一层还空着')
            : h('div', { className: 'tw-cabv7-rowwrap' + (scrollable ? ' tw-cabv7-rowwrap-scroll' : '') },
                h('div', { className: 'tw-cabv7-row', role: 'group', 'aria-label': label },
                  items.map((c) => {
                  const n = Math.max(0, Math.floor(twNum(owned[c.id], 0)));
                  const bond = n > 0 ? twCabBondOf(caps, c.id, n) : 0;
                  const bname = bond ? (twBondName(bond) || TW_CAB_SEAL_NAMES[bond]) : '';
                  const isNew = n > 0 && newIds.indexOf(c.id) >= 0;
                  const isSel = !!(sel && sel.id === c.id);
                  const isTrip = !!(n > 0 && bond >= 3 && c.rarity === 'SSR' && TW_CAB_TRIP_IDS.indexOf(c.id) >= 0);
                  const isS2 = twCabIsS2(c.id);
                  return h('button', {
                    key: c.id, type: 'button',
                    className: 'tw-cabv7-cell' + (n > 0 ? ' tw-cabv7-own' : ' tw-cabv7-lock')
                      + (isSel ? ' tw-cabv7-on' : '') + (isNew ? ' tw-cabv7-new' : '') + (isTrip ? ' tw-cabv7-trip' : '') + (isS2 ? ' tw-cabv7-s2' : ''),
                    'data-v5-charm': c.id,
                    'data-v5-rarity': c.rarity,
                    'data-v5-owned': n > 0 ? '1' : '0',
                    'data-v5-bond': n > 0 ? String(bond) : undefined,
                    'data-v5-bond-name': n > 0 ? bname : undefined,
                    'data-v5-bond-badge': n > 0 ? bname : undefined,
                    'data-v5-cab-new': isNew ? '1' : undefined,
                    'data-v5-trip': isTrip ? '1' : undefined,
                    'data-v5-series': isS2 ? 's2' : undefined,
                    'aria-label': (isS2 ? '旅装季 · ' : '') + (n > 0 ? c.name + '，已拥有 ' + n + ' 只，羁绊 ' + bname : '还没遇见的小生灵'),
                    'aria-pressed': isSel ? 'true' : 'false',
                    title: n > 0 ? c.name : '？',
                    onClick: () => select(c.id),
                  },
                    isNew ? h('span', { className: 'tw-cabv7-newflag', 'aria-hidden': 'true' }, '新') : null,
                    isTrip ? h('span', { className: 'tw-cabv7-tripflag', 'aria-hidden': 'true' }, '旅装') : null,
                    isS2 ? h('span', { className: 'tw-cabv7-s2flag', 'aria-hidden': 'true' }, '季') : null,
                    h('span', { className: 'tw-cabv7-dome' },
                      h(TwImg, {
                        className: 'tw-cabv7-img', src: isTrip ? twArt('trip-' + c.id + '.png') : c.image, fallbackSrc: c.image, alt: '',
                        fallbackNode: h('span', { className: 'tw-cabv7-fb', 'aria-hidden': 'true' }, n > 0 ? c.name.slice(0, 1) : '？'),
                      }),
                      n > 0 ? null : h('span', { className: 'tw-cabv7-q', 'aria-hidden': 'true' }, '？'),
                    ),
                    h('span', { className: 'tw-cabv7-nm' }, n > 0 ? c.name : '？？？'),
                    n > 0 ? h('span', { className: 'tw-cabv7-dots', 'aria-hidden': 'true' },
                      [1, 2, 3].map((lv) => h('i', { key: lv, className: lv <= bond ? 'tw-cabv7-dot-on' : 'tw-cabv7-dot-off' })),
                    ) : h('span', { className: 'tw-cabv7-dots tw-cabv7-dots-off', 'aria-hidden': 'true' }, h('i', null), h('i', null), h('i', null)),
                    );
                  }),
                ),
              ),
        );
      });

      const viewNode = sel ? h('div', {
        className: 'tw-cabv7-view' + (selN > 0 ? '' : ' tw-cabv7-view-lock') + (selIsNew ? ' tw-cabv7-view-new' : '') + (selTrip ? ' tw-cabv7-view-trip' : '') + (selS2 ? ' tw-cabv7-view-s2' : ''),
        'data-v5-charm-view': sel.id,
        'data-v5-rarity': sel.rarity,
        'data-v5-trip': selTrip ? '1' : undefined,
        'data-v5-series': selS2 ? 's2' : undefined,
        key: 'cabview-' + sel.id + '-' + flash,
      },
        h('span', { className: 'tw-cabv7-viewlamp', 'aria-hidden': 'true' }),
        h('div', { className: 'tw-cabv7-bigart' },
          h(TwImg, {
            className: 'tw-cabv7-bigimg', src: selTrip ? twArt('trip-' + sel.id + '.png') : sel.image, fallbackSrc: sel.image, alt: selN > 0 ? sel.name : '',
            fallbackNode: h('span', { className: 'tw-cabv7-bigfb', 'aria-hidden': 'true' }, selN > 0 ? sel.name.slice(0, 1) : '？'),
          }),
          h('span', { className: 'tw-cabv7-pedestal', 'aria-hidden': 'true' }),
        ),
        h('div', { className: 'tw-cabv7-viewtags' },
          h('span', { className: 'tw-cabv7-rar tw-cabv7-rar-' + sel.rarity.toLowerCase() }, sel.rarity),
          sel.id === featuredId ? h('span', { className: 'tw-cabv7-vup' }, '本期 UP') : null,
          selIsNew ? h('span', { className: 'tw-cabv7-vnew' }, '新住客') : null,
          selTrip ? h('span', { className: 'tw-cabv7-vtrip' }, '旅装') : null,
          selS2 ? h('span', { className: 'tw-cabv7-vs2' }, '旅装季') : null,
        ),
        h('b', { className: 'tw-cabv7-viewname' }, selN > 0 ? sel.name : '？？？'),
        h('p', { className: 'tw-cabv7-viewquip' }, selN > 0 ? sel.quirk : '还没遇见。它藏在一颗扭蛋里。'),
        selN > 0 ? h('div', { className: 'tw-cabv7-viewbond', 'data-v5-bond': String(selBond), 'data-v5-bond-name': selBondName },
          sealRow(selBond, true),
          h('span', { className: 'tw-cabv7-viewnext' }, nextText),
        ) : null,
        h('span', { className: 'tw-cabv7-viewowned', 'data-v5-charm-owned': String(selN) }, selN > 0 ? '已拥有 ×' + selN : '未拥有'),
      ) : null;

      return h('div', {
        className: 'tw-veil tw-cabv7-veil' + (hasNew ? ' tw-cabv7-hasnew' : ''),
        'data-v5-overlay': 'cabinet', 'data-v7-overlay': 'cabinet',
        role: 'dialog', 'aria-label': '木质小生灵柜', tabIndex: 0,
        onKeyDown: onKey,
        onClick: (ev) => { if (ev.target === ev.currentTarget && typeof p.onClose === 'function') p.onClose(); },
      },
        h('div', { className: 'tw-cabv7-stage' },
          h('div', { className: 'tw-cabv7-wall', 'aria-hidden': 'true' }),
          h('div', { className: 'tw-cabv7-lamps', 'aria-hidden': 'true' }, h('i', null), h('i', null), h('i', null)),
          h('div', { className: 'tw-cabv7-top' },
            h('div', { className: 'tw-cabv7-brand' },
              h('span', { className: 'tw-cabv7-brandpin', 'aria-hidden': 'true' }),
              h('b', null, '木质小生灵柜'),
              h('span', { className: 'tw-cabv7-brandsub' }, '暖灯展台'),
            ),
            h('div', { className: 'tw-cabv7-hud' },
              featured ? h('span', { className: 'tw-cabv7-upchip', 'data-v5-up': featuredId, title: featured.quirk || featured.name },
                h(TwImg, { className: 'tw-cabv7-upimg', src: featured.image, alt: '', fallbackNode: null }),
                h('span', null, '本期 UP · ' + featured.name),
              ) : null,
              h('button', { type: 'button', className: 'tw-cabv7-x', 'data-v5-action': 'close', 'aria-label': '关上小生灵柜', onClick: p.onClose }, '×'),
            ),
          ),
          catalog.length === 0
            ? h('div', { className: 'tw-cabv7-empty' },
                h('span', { className: 'tw-cabv7-emptyt' }, '柜子还空着'),
                h('small', null, '等第一颗扭蛋落下来，就有小生灵住进来了。'),
              )
            : h('div', { className: 'tw-cabv7-main' },
                h('div', { className: 'tw-cabv7-left' }, shelfNodes),
                h('div', { className: 'tw-cabv7-right' }, viewNode),
              ),
        ),
      );
    }
