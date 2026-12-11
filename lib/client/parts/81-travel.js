
    /* ───────────────────────── 旅行手账插画（原创 SVG） ───────────────────────── */
    // 只借用“箱庭/庭院/明信片”的构图语言，不复制《旅行青蛙》的素材。
    function TravelScene(props) {
      const { city, card, mode } = props;
      const cont = (city && city.continent) || 'asia';
      const palettes = {
        asia: { sky1: '#f6faec', sky2: '#dfeed2', hill1: '#cfe4bd', hill2: '#b3d0a1', water: '#dcebe3', roof: '#c98f6a', wall: '#f8ecd5' },
        europe: { sky1: '#f5f8f4', sky2: '#dfe9e6', hill1: '#c9ddcf', hill2: '#aecab9', water: '#d8e8e7', roof: '#b58a70', wall: '#f7eee1' },
        africa: { sky1: '#fbf7e8', sky2: '#f1e6c6', hill1: '#ddcfa8', hill2: '#c7b78b', water: '#e5e4cf', roof: '#bd865b', wall: '#f9efd9' },
        'north-america': { sky1: '#f6f9f1', sky2: '#e0ead7', hill1: '#cbdcbc', hill2: '#abc79b', water: '#d9e8e1', roof: '#a97b62', wall: '#f8eedc' },
        'south-america': { sky1: '#f2f8f1', sky2: '#d8e9df', hill1: '#c1dcc9', hill2: '#9fc7ad', water: '#d3e8e1', roof: '#b97c67', wall: '#f8edda' },
        oceania: { sky1: '#f1f8f8', sky2: '#d8e9ea', hill1: '#c4ded8', hill2: '#9fc9c1', water: '#d2e7e8', roof: '#b9846e', wall: '#f8eedc' },
      };
      const p = palettes[cont] || palettes.asia;
      const scene = (card && card.sceneKey) || (mode === 'card' ? 'street' : 'street');
      const sunset = scene === 'sunset';
      const rain = scene === 'rain';
      const market = scene === 'market';
      const water = scene === 'water';
      const gid = 'spg-scene-' + String((city && city.id) || 'world') + '-' + String(mode || 'hero');
      return h('div', { className: 'spg-scene' + (mode === 'card' ? ' spg-scene-card' : '') },
        h('svg', { viewBox: '0 0 400 160', preserveAspectRatio: 'xMidYMid slice', 'aria-hidden': 'true' },
          h('defs', null,
            h('linearGradient', { id: gid, x1: '0', y1: '0', x2: '0', y2: '1' },
              h('stop', { offset: '0%', stopColor: sunset ? '#f9e7c9' : p.sky1 }),
              h('stop', { offset: '100%', stopColor: sunset ? '#efcba6' : p.sky2 }),
            ),
          ),
          h('rect', { width: '400', height: '160', fill: 'url(#' + gid + ')' }),
          h('circle', { cx: '326', cy: '38', r: '17', fill: sunset ? '#f6c987' : '#f5e8bd', opacity: '0.8' }),
          h('path', { d: 'M0 116 Q55 78 130 108 T270 100 T400 114 V160 H0Z', fill: p.hill1 }),
          h('path', { d: 'M0 132 Q72 100 150 126 T300 120 T400 130 V160 H0Z', fill: p.hill2, opacity: '0.9' }),
          water
            ? h('ellipse', { cx: '300', cy: '134', rx: '78', ry: '16', fill: p.water })
            : h('ellipse', { cx: '318', cy: '138', rx: '48', ry: '12', fill: p.water, opacity: '0.85' }),
          h('g', { transform: 'translate(252 74)' },
            h('rect', { x: '0', y: '20', width: '76', height: '52', rx: '3', fill: p.wall, stroke: '#bda98c', 'stroke-width': '1.2' }),
            h('path', { d: 'M-8 22 L38 -8 L84 22Z', fill: p.roof, stroke: '#a87755', 'stroke-width': '1.2' }),
            h('rect', { x: '10', y: '36', width: '16', height: '16', rx: '1', fill: '#f8e4b5', stroke: '#b99b6f' }),
            h('rect', { x: '50', y: '36', width: '16', height: '16', rx: '1', fill: '#f8e4b5', stroke: '#b99b6f' }),
            h('rect', { x: '33', y: '48', width: '12', height: '24', rx: '1', fill: '#a97e5a' }),
            h('path', { d: 'M6 36 h16 M50 36 h16', stroke: '#b99b6f', 'stroke-width': '1' }),
          ),
          h('g', { transform: 'translate(48 72)' },
            h('path', { d: 'M14 74 L18 34 L22 74Z', fill: '#9a7658' }),
            h('circle', { cx: '18', cy: '24', r: '22', fill: '#b9d3a2' }),
            h('circle', { cx: '2', cy: '34', r: '13', fill: '#c8dcb2' }),
            h('circle', { cx: '34', cy: '36', r: '14', fill: '#c8dcb2' }),
            h('circle', { cx: '18', cy: '8', r: '12', fill: '#cfe3bd' }),
          ),
          h('g', { transform: 'translate(174 102)' },
            h('ellipse', { cx: '0', cy: '20', rx: '25', ry: '15', fill: '#f2c6b7', stroke: '#c99b8d', 'stroke-width': '1.2' }),
            h('circle', { cx: '19', cy: '8', r: '15', fill: '#f5cdbd', stroke: '#c99b8d', 'stroke-width': '1.2' }),
            h('path', { d: 'M9 0 L5 -11 L16 -3Z', fill: '#edb7a5', stroke: '#c99b8d', 'stroke-width': '1' }),
            h('path', { d: 'M27 0 L32 -10 L34 1Z', fill: '#edb7a5', stroke: '#c99b8d', 'stroke-width': '1' }),
            h('ellipse', { cx: '25', cy: '11', rx: '7', ry: '5', fill: '#e7b1a0' }),
            h('circle', { cx: '20', cy: '5', r: '1.5', fill: '#5b4a3f' }),
            h('rect', { x: '-23', y: '2', width: '15', height: '22', rx: '4', fill: '#8fb996', stroke: '#6f9977', 'stroke-width': '1' }),
            h('path', { d: 'M-18 4 h6', stroke: '#5f8768', 'stroke-width': '2' }),
            h('path', { d: 'M-8 18 q8 5 14 0', stroke: '#c99b8d', 'stroke-width': '1.2', fill: 'none' }),
            h('path', { d: 'M-5 23 v6 M7 22 v7', stroke: '#c99b8d', 'stroke-width': '2' }),
          ),
          market ? h('g', { fill: '#e5a06f', opacity: '0.9' },
            h('circle', { cx: '118', cy: '60', r: '5' }), h('circle', { cx: '138', cy: '54', r: '4' }),
            h('circle', { cx: '158', cy: '62', r: '4.5' }),
          ) : null,
          h('g', { fill: '#8faf7e', opacity: '0.85' },
            h('circle', { cx: '96', cy: '138', r: '5' }), h('circle', { cx: '105', cy: '136', r: '4' }),
            h('circle', { cx: '90', cy: '144', r: '4' }), h('circle', { cx: '356', cy: '142', r: '5' }),
            h('circle', { cx: '365', cy: '139', r: '4' }), h('circle', { cx: '348', cy: '147', r: '3.5' }),
          ),
          rain ? h('g', { stroke: '#a9c6cf', 'stroke-width': '1.2', opacity: '0.55' },
            [[70, 24], [112, 42], [148, 18], [226, 30], [282, 52], [330, 18], [370, 42]].map(([x, y], i) =>
              h('path', { key: i, d: 'M' + x + ' ' + y + ' l-6 14' })),
          ) : null,
        ),
      );
    }


    // 这个组件只读 st.travel（快照投影），写操作一律走 act()；不自己算奖励、不自己写存档。
    function TravelPage(props) {
      const { st, act, setToast } = props;
      const tr = st && st.travel && typeof st.travel === 'object' ? st.travel : null;
      const [view, setView] = React.useState('trip');
      const [continent, setContinent] = React.useState('asia');
      const [cityId, setCityId] = React.useState('');
      const [slots, setSlots] = React.useState([]);
      const [aiPs, setAiPs] = React.useState('');
      const [brief, setBrief] = React.useState(null);
      const [choice, setChoice] = React.useState('follow');
      const [atlasOpen, setAtlasOpen] = React.useState(false);
      const [, setBusy] = React.useState(false);
      const cities = tr && tr.atlas && Array.isArray(tr.atlas.cities) ? tr.atlas.cities : [];
      const available = cities.filter((c) => !c.locked);
      const selectedCity = cities.find((c) => c.id === cityId) || available[0] || null;
      const effectiveCity = selectedCity ? selectedCity.id : '';
      const cardIdForPs = tr && tr.trip && tr.trip.card ? tr.trip.card.id : '';
      React.useEffect(() => {
        setAiPs('');
        if (!cardIdForPs) return undefined;
        let live = true;
        fetch(API + '/travel/ps', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ cardId: cardIdForPs }),
        }).then((r) => r.json()).then((j) => {
          if (live && j && j.ok && typeof j.ps === 'string') setAiPs(j.ps);
        }).catch(() => { /* 人工 PS 兜底 */ });
        return () => { live = false; };
      }, [cardIdForPs]);
      React.useEffect(() => {
        setBrief(null);
        setChoice('follow');
        if (!effectiveCity) return undefined;
        let live = true;
        fetch(API + '/travel/brief', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ cityId: effectiveCity }),
        }).then((r) => r.json()).then((j) => {
          if (live && j && j.ok && j.brief) setBrief(j.brief);
        }).catch(() => { /* 本地前提兜底 */ });
        return () => { live = false; };
      }, [effectiveCity]);

      const say = (text) => {
        if (setToast) { setToast(text); window.setTimeout(() => setToast(''), 2600); }
      };
      if (!tr) {
        return h('div', { className: 'spg-travel-empty' }, '旅行数据还没准备好，等它把地图铺开。');
      }
      const trip = tr.trip || {};
      const catalog = st.catalog || {};
      const inv = st.inventory || {};
      const tastes = tr.tastes || {};
      const briefView = brief || {
        premise: (selectedCity && selectedCity.premise) || '今天出门，看看会遇见什么。',
        choices: [
          { id: 'follow', attr: 'knowledge', label: '跟着本地人走', note: '多听一句，知识 +1' },
          { id: 'detour', attr: 'craft', label: '自己绕远路', note: '多走一段，手艺 +1' },
        ],
      };

      // 便当味道预览：和 core/travel.js 同一套规则；只用于显示，不写状态。
      const stylePreview = (() => {
        if (!slots.length) return { key: 'fair', label: '赶集', line: '不带饭也能出门，去集市转一圈。' };
        const c = { rush: 0, wander: 0, visit: 0 };
        for (const k of slots) {
          const t = tastes[k];
          if (t === 'spicy' || t === 'savory') c.rush++;
          else if (t === 'sweet' || t === 'cool') c.wander++;
          else c.visit++;
        }
        const key = c.rush >= c.wander && c.rush >= c.visit ? 'rush' : c.wander >= c.visit ? 'wander' : 'visit';
        return key === 'rush'
          ? { key, label: '赶路', line: '它会把路走完，体力 +1。' }
          : key === 'wander'
            ? { key, label: '闲逛', line: '它不赶路，见识 +1。' }
            : { key, label: '串门', line: '它去本地人门口坐坐，知识 +1。' };
      })();

      const toggleSlot = (key) => {
        setSlots((old) => {
          if (old.includes(key)) return old.filter((k) => k !== key);
          if (old.length >= 3) { say('最多带三样'); return old; }
          return [...old, key];
        });
      };

      const doPack = async () => {
        if (!effectiveCity) { say('先选一座城'); return; }
        setBusy(true);
        const r = await act('/travel/pack', {
          dest: effectiveCity, slots,
          premise: briefView.premise, choice,
        });
        setBusy(false);
        if (!r || r.ok === false) {
          say(r && r.reason === 'locked' ? '这座城还没开'
            : r && r.reason === 'no-stock' ? '背包里不够了'
              : r && r.reason === 'card-pending' ? '先把上一张卡收进护照'
                : '没走成，再试一次');
          return;
        }
        setSlots([]);
        setView('trip');
        say('它出门了');
      };
      const doSettle = async () => {
        const r = await act('/travel/settle', {});
        if (!r || r.ok === false) say(r && r.reason === 'too-early' ? '还没到 45 分钟' : '还没回来');
      };
      const doRead = async () => {
        const r = await act('/travel/read', {});
        if (!r || r.ok === false) say(r && r.reason === 'already-read' ? '这张读过了' : '现在读不了');
        else say('知识 +1');
      };
      const doCollect = async () => {
        const r = await act('/travel/collect', {});
        if (!r || r.ok === false) say(r && r.reason === 'already-collected' ? '已经收过了' : '现在收不了');
        else say('收进护照');
      };

      const sub = (key, label) => h('button', {
        type: 'button',
        className: 'spg-tv-tab' + (view === key ? ' on' : ''),
        onClick: () => setView(key),
      }, h('b', null, label));

      const passportNow = tr.passport || {};
      const heroCity = (trip.city && trip.city.name) || (selectedCity && selectedCity.name) || '世界在等你';
      const heroSub = trip.status === 'away'
        ? (trip.styleLabel || '在路上') + ' · 还有 ' + Math.max(0, Math.ceil(Number(trip.remainMs || 0) / 60000)) + ' 分钟'
        : trip.status === 'home'
          ? '带回来一张明信片'
          : ((selectedCity && selectedCity.country) || '挑一座城，装一盒饭');
      const hero = h('div', { className: 'spg-tv-hero spg-tv-hero-' + (trip.status || 'idle') },
        h(TravelScene, { city: selectedCity || trip.city, mode: 'hero' }),
        h('div', { className: 'spg-tv-hero-top' },
          h('span', { className: 'spg-tv-kicker' }, trip.status === 'away' ? '在路上' : trip.status === 'home' ? '带回了明信片' : '下一站'),
          h('div', { className: 'spg-tv-stamp' }, h('b', null, passportNow.stamps || 0), h('small', null, '/ 100')),
        ),
        h('div', { className: 'spg-tv-hero-city' }, heroCity),
        h('div', { className: 'spg-tv-hero-sub' }, heroSub),
      );
      const subnav = h('div', { className: 'spg-tv-tabs', role: 'tablist' },
        sub('trip', '出发'), sub('atlas', '地图'), sub('passport', '护照'));

      const card = trip.card;
      const cardNode = card ? h('div', { className: 'spg-tr-card' },
        h(TravelScene, { city: selectedCity || trip.city, card, mode: 'card' }),
        h('div', { className: 'spg-tr-card-top' },
          h('b', null, card.title),
          h('span', null, card.season ? '季节卡' : '城市卡'),
        ),
        h('div', { className: 'spg-tr-lines' }, (card.lines || []).map((x, i) => h('p', { key: i }, x))),
        (card.extras || []).length ? h('div', { className: 'spg-tr-extras' }, card.extras.map((x, i) => h('p', { key: i }, x))) : null,
        h('div', { className: 'spg-tr-ps' }, 'PS：' + (aiPs || card.ps || '')),
        h('div', { className: 'spg-tr-card-foot' }, '风格：' + (card.style || '') + (trip.cardNew ? ' · 新卡' : ' · 重复卡')),
      ) : null;

      const tripNode = (() => {
        if (trip.status === 'away') {
          const min = Math.max(0, Math.ceil(Number(trip.remainMs || 0) / 60000));
          return h('div', { className: 'spg-tr-panel' },
            h('div', { className: 'spg-tr-big' }, '它出门了'),
            h('div', { className: 'spg-tr-muted' }, (trip.city ? trip.city.name : '') + ' · ' + (trip.styleLabel || '') + (min ? ' · 约 ' + min + ' 分钟' : '')),
            trip.premise ? h('div', { className: 'spg-tr-briefline' }, '出发前：' + trip.premise) : null,
            trip.choiceLabel ? h('div', { className: 'spg-tr-briefline' }, '它选了：' + trip.choiceLabel) : null,
            h('div', { className: 'spg-tr-note' }, '45 分钟后回来；你不需要等它。'),
            trip.due ? h('button', { className: 'spg-tr-primary', onClick: doSettle }, '它到门口了 · 收卡') : null,
          );
        }
        if (trip.status === 'home') {
          return h('div', { className: 'spg-tr-panel' },
            h('div', { className: 'spg-tr-big' }, '它回来了'),
            cardNode,
            h('div', { className: 'spg-tr-actions' },
              h('button', { className: 'spg-tr-primary', onClick: doRead, disabled: !!trip.readAt }, trip.readAt ? '读过了' : '读这张 · 知识 +1'),
              h('button', { className: 'spg-tr-second', onClick: doCollect, disabled: !!trip.collectedAt }, trip.collectedAt ? '已收进护照' : '收进护照'),
            ),
            h('div', { className: 'spg-tr-note' }, '读和收都完成，下一趟才会放行。'),
          );
        }
        return h('div', { className: 'spg-tr-panel' },
          h('div', { className: 'spg-tr-row' },
            h('span', { className: 'spg-tr-label' }, '这次去哪'),
            h('select', {
              className: 'spg-tr-select',
              value: effectiveCity,
              onChange: (e) => setCityId(e.target.value),
            }, available.map((c) => h('option', { key: c.id, value: c.id }, c.name + (c.deep ? ' · S' : '') + ' · ' + c.country))),
          ),
          h('div', { className: 'spg-tr-muted' }, available.length + ' 座已开 · ' + (cities.length - available.length) + ' 座待开'),
          h('div', { className: 'spg-tr-brief' },
            h('div', { className: 'spg-tr-brief-top' }, h('b', null, 'AI 导演简报'), h('small', null, '只影响这一趟的 1 点属性')),
            h('p', { className: 'spg-tr-brief-premise' }, briefView.premise || ''),
            h('div', { className: 'spg-tr-choices' }, (briefView.choices || []).map((c) => h('button', {
              key: c.id,
              type: 'button',
              className: 'spg-tr-choice' + (choice === c.id ? ' on' : ''),
              onClick: () => setChoice(c.id),
            }, h('b', null, c.label), h('small', null, c.note || '')))),
          ),
          h('div', { className: 'spg-tr-row spg-tr-slots' }, [0, 1, 2].map((i) => {
            const k = slots[i];
            return h('div', { key: i, className: 'spg-tr-slot' + (k ? ' filled' : '') },
              k ? h('span', { className: 'spg-tr-emoji' }, (catalog[k] && catalog[k].emoji) || '🍱') : h('span', { className: 'spg-tr-plus' }, '+'),
              h('small', null, k ? (catalog[k] && catalog[k].name) || k : (i === 0 ? '主食' : i === 1 ? '配菜' : '饮料')),
            );
          })),
          h('div', { className: 'spg-tr-inv' },
            Object.keys(catalog).filter((k) => Number(inv[k]) > 0).map((k) => {
              const on = slots.includes(k);
              return h('button', {
                key: k,
                type: 'button',
                className: 'spg-tr-item' + (on ? ' on' : ''),
                onClick: () => toggleSlot(k),
                title: (catalog[k] && catalog[k].name) || k,
              }, h('span', null, (catalog[k] && catalog[k].emoji) || '🍱'), h('small', null, '×' + inv[k]));
            }),
          ),
          h('div', { className: 'spg-tr-style' }, '味道 → ' + stylePreview.label + '：' + stylePreview.line),
          h('button', { className: 'spg-tr-primary', onClick: doPack }, slots.length ? '带饭出门' : '空手出门 · 赶集'),
        );
      })();

      const atlasNode = (() => {
        const conts = (tr.atlas && tr.atlas.continents) || [];
        const shown = cities.filter((c) => c.continent === continent);
        const detail = cities.find((c) => c.id === cityId) || shown[0] || null;
        return h('div', { className: 'spg-tr-panel spg-tr-atlas' },
          h('div', { className: 'spg-tr-conts' }, conts.map((c) => h('button', {
            key: c.key,
            type: 'button',
            className: 'spg-tr-cont' + (continent === c.key ? ' on' : ''),
            onClick: () => { setContinent(c.key); setCityId(''); },
          }, c.label + ' ' + c.stamps + '/' + c.total))),
          h('button', { className: 'spg-tr-mapbtn', type: 'button', onClick: () => setAtlasOpen(true) }, '打开 640 大图 · 100 图钉'),
          h('div', { className: 'spg-tr-citylist' }, shown.map((c) => h('button', {
            key: c.id,
            type: 'button',
            className: 'spg-tr-city' + (c.locked ? ' locked' : '') + (c.deep ? ' deep' : '') + (cityId === c.id ? ' on' : ''),
            onClick: () => setCityId(c.id),
          }, h('b', null, c.name), h('small', null, c.country + (c.deep ? ' · S' : '') + (c.locked ? ' · T' + c.tier : ' · ' + c.cards + '/' + c.total))))),
          detail ? h('div', { className: 'spg-tr-citydetail' },
            h('div', { className: 'spg-tr-card-top' }, h('b', null, detail.name), h('span', null, detail.deep ? '深度城市' : '标准城市')),
            h('div', { className: 'spg-tr-muted' }, detail.tags ? detail.tags.join(' · ') : ''),
            h('p', null, detail.fact || ''),
            h('p', { className: 'spg-tr-muted' }, detail.premise || ''),
            detail.locked
              ? h('div', { className: 'spg-tr-note' }, '还没开：T' + detail.tier + ' 旅行层级。先盖 10/40/70 枚章。')
              : h('button', { className: 'spg-tr-primary', onClick: () => { setCityId(detail.id); setView('trip'); } }, '去这里'),
          ) : null,
        );
      })();

      const passportNode = (() => {
        const p = tr.passport || {};
        const attrs = (p.attrs && p.attrs.list) || [];
        return h('div', { className: 'spg-tr-panel spg-tr-passport' },
          h('div', { className: 'spg-tr-big' }, '鲨猪的护照'),
          h('div', { className: 'spg-tr-muted' }, (p.stamps || 0) + ' / 100 城 · ' + (p.cards || 0) + ' / 160 张卡 · T' + (p.tier || 1) + ' ' + (p.tierName || '')),
          attrs.map((a) => h('div', { className: 'spg-tr-attr', key: a.key },
            h('div', { className: 'spg-tr-attr-top' }, h('b', null, a.label), h('span', null, a.levelName)),
            h('div', { className: 'spg-tr-stamps' }, [1, 2, 3, 4, 5].map((i) => h('i', { key: i, className: i <= a.stamps ? 'on' : '' }, i))),
            h('small', null, a.nextAt ? '下一级：再走走' : '已满级'),
          )),
          h('div', { className: 'spg-tr-stampgrid' }, cities.map((c) => h('i', {
            key: c.id,
            className: c.stamp ? 'on' : '',
            title: c.name + (c.stamp ? ' · 已盖章' : ''),
          }))),
          h('div', { className: 'spg-tr-titles' }, (p.titles || []).length
            ? p.titles.map((t) => h('span', { key: t.id, title: t.line }, t.name))
            : h('span', { className: 'spg-tr-muted' }, '还没有称号；先出门。')),
          h('div', { className: 'spg-tr-memlist' },
            h('div', { className: 'spg-tr-memtitle' }, '它记得的事'),
            (p.memories || []).length
              ? p.memories.slice().reverse().map((m, i) => h('div', { className: 'spg-tr-mem', key: m.at + '-' + i },
                h('b', null, m.cityName || ''),
                h('span', null, m.line || ''),
              ))
              : h('div', { className: 'spg-tr-muted' }, '还没有记忆；回来读一张卡。'),
          ),
        );
      })();

      const atlasOverlayNode = (() => {
        if (!atlasOpen) return null;
        const boxes = {
          asia: { x: 18, y: 34, w: 176, h: 142 },
          europe: { x: 208, y: 28, w: 142, h: 120 },
          africa: { x: 192, y: 156, w: 128, h: 112 },
          'north-america': { x: 14, y: 190, w: 160, h: 118 },
          'south-america': { x: 188, y: 286, w: 126, h: 66 },
          oceania: { x: 330, y: 278, w: 286, h: 74 },
        };
        const groups = {};
        for (const c of cities) (groups[c.continent] = groups[c.continent] || []).push(c);
        const pins = [];
        for (const [key, box] of Object.entries(boxes)) {
          const list = groups[key] || [];
          const cols = Math.max(1, Math.ceil(Math.sqrt(list.length)));
          list.forEach((c, i) => {
            const col = i % cols;
            const row = Math.floor(i / cols);
            const x = box.x + 10 + col * ((box.w - 20) / Math.max(1, cols - 1));
            const y = box.y + 10 + row * ((box.h - 22) / Math.max(1, Math.ceil(list.length / cols) - 1));
            pins.push(h('button', {
              key: c.id,
              type: 'button',
              className: 'spg-atlas-pin' + (c.stamp ? ' on' : '') + (c.locked ? ' locked' : '') + (cityId === c.id ? ' sel' : ''),
              style: { left: x + 'px', top: y + 'px' },
              title: c.name + ' · ' + c.country + (c.locked ? ' · T' + c.tier + ' 未开' : ''),
              onClick: () => { setCityId(c.id); setContinent(c.continent); },
            }, h('i', null), h('span', null, c.name)));
          });
        }
        const detail = cities.find((c) => c.id === cityId) || null;
        return h('div', { className: 'spg-atlas-mask', onClick: (e) => { if (e.target === e.currentTarget) setAtlasOpen(false); } },
          h('div', { className: 'spg-atlas-640' },
            h('div', { className: 'spg-atlas-head' },
              h('b', null, '鲨猪的世界地图 · 100 城'),
              h('span', null, '图钉为聚合示意，不是地理边界'),
              h('button', { type: 'button', className: 'spg-atlas-close', onClick: () => setAtlasOpen(false) }, '×'),
            ),
            h('div', { className: 'spg-atlas-canvas' },
              Object.entries(boxes).map(([key, box]) => h('div', {
                key,
                className: 'spg-atlas-zone',
                style: { left: box.x + 'px', top: box.y + 'px', width: box.w + 'px', height: box.h + 'px' },
              }, h('span', null, (tr.atlas && tr.atlas.continents.find((x) => x.key === key) || {}).label || key))),
              pins,
              h('div', { className: 'spg-atlas-hint' }, '100 个点 = 100 城；亮 = 已盖章，暗 = 待开'),
            ),
            h('div', { className: 'spg-atlas-detail' }, detail
              ? [h('b', null, detail.name), h('span', null, detail.country + ' · ' + (detail.deep ? '深度' : '标准') + ' · ' + detail.cards + '/' + detail.total + ' 卡'), h('p', null, detail.fact || '')]
              : '点一个图钉，看这座城。'),
          ),
        );
      })();

      return h('div', { className: 'spg-tv spg-tr' },
        hero,
        subnav,
        h('div', { className: 'spg-tv-body spg-tr-body' }, view === 'atlas' ? atlasNode : view === 'passport' ? passportNode : tripNode),
        atlasOverlayNode,
      );
    }
