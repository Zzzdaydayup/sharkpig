
    /* ───────────────────────── Travel V2 主页面（四页签） ───────────────────────── */
    function TravelPageV2(props) {
      const { st, act, setToast } = props;
      const tr = st && st.travel && typeof st.travel === 'object' ? st.travel : null;
      const [view, setView] = React.useState('trip');
      const [continent, setContinent] = React.useState('asia');
      const [cityId, setCityId] = React.useState('');
      const [slots, setSlots] = React.useState([]);
      const [via, setVia] = React.useState([]);
      const [aiPs, setAiPs] = React.useState('');
      const [brief, setBrief] = React.useState(null);
      const [choice, setChoice] = React.useState('follow');
      const [routePreview, setRoutePreview] = React.useState(null);
      const [atlasOpen, setAtlasOpen] = React.useState(false);
      const [photoOpen, setPhotoOpen] = React.useState(null);
      const [, setBusy] = React.useState(false);
      const cities = tr && tr.atlas && Array.isArray(tr.atlas.cities) ? tr.atlas.cities : [];
      const available = cities.filter((c) => !c.locked);
      const selectedCity = cities.find((c) => c.id === cityId) || available[0] || null;
      const effectiveCity = selectedCity ? selectedCity.id : '';
      const trip = tr ? (tr.trip || {}) : {};
      const cardIdForPs = trip && trip.card ? trip.card.id : '';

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

      React.useEffect(() => {
        if (!effectiveCity || trip.status !== 'idle') { setRoutePreview(null); return undefined; }
        let live = true;
        fetch(API + '/travel/route', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ dest: effectiveCity, via }),
        }).then((r) => r.json()).then((j) => {
          if (live && j && j.ok && j.route) setRoutePreview(j.route);
        }).catch(() => { /* 本地兜底 */ });
        return () => { live = false; };
      }, [effectiveCity, via.join(','), trip.status]);

      const say = (text) => {
        if (setToast) { setToast(text); window.setTimeout(() => setToast(''), 2600); }
      };
      if (!tr) {
        return h('div', { className: 'spg-travel-empty' }, '旅行数据还没准备好，等它把地图铺开。');
      }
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

      const fallbackRoute = (() => {
        const dest = selectedCity ? selectedCity.name : '目的地';
        const names = ['家门口'];
        for (const id of via) {
          const c = cities.find((x) => x.id === id);
          if (c) names.push(c.name);
        }
        names.push(dest);
        return { nodeIds: [], names, legs: [], distance: 0 };
      })();
      const activeRoute = (trip.route && Array.isArray(trip.route.names) && trip.route.names.length)
        ? trip.route
        : (routePreview || fallbackRoute);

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
          dest: effectiveCity, slots, via,
          premise: briefView.premise, choice,
        });
        setBusy(false);
        if (!r || r.ok === false) {
          say(r && r.reason === 'locked' ? '这座城还没开'
            : r && r.reason === 'no-stock' ? '背包里不够了'
              : r && r.reason === 'card-pending' ? '先把上一张卡收进护照'
                : r && r.reason === 'bad-via' ? '经由城市还没开'
                  : '没走成，再试一次');
          return;
        }
        setSlots([]);
        setVia([]);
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
          ? '带回来 ' + ((trip.photos && trip.photos.length) || 0) + ' 张照片'
          : ((selectedCity && selectedCity.country) || '挑一座城，装一盒饭');
      const hero = h('div', { className: 'spg-tv-hero spg-tv-hero-' + (trip.status || 'idle') },
        h(TravelScene, { city: selectedCity || trip.city, mode: 'hero' }),
        h('div', { className: 'spg-tv-hero-top' },
          h('span', { className: 'spg-tv-kicker' }, trip.status === 'away' ? '在路上' : trip.status === 'home' ? '旅行手账' : '下一站'),
          h('div', { className: 'spg-tv-stamp' }, h('b', null, passportNow.stamps || 0), h('small', null, '/ 100')),
        ),
        h('div', { className: 'spg-tv-hero-city' }, heroCity),
        h('div', { className: 'spg-tv-hero-sub' }, heroSub),
      );
      const subnav = h('div', { className: 'spg-tv-tabs', role: 'tablist' },
        sub('trip', '出发'), sub('atlas', '地图'), sub('album', '相册'), sub('passport', '护照'));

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

      const routeBox = (opts) => h('div', { className: 'spg-v2-routebox' },
        h('div', { className: 'spg-v2-routebox-top' },
          h('b', null, (opts && opts.title) || '这一趟的路线'),
          h('span', { className: 'spg-v2-weather' },
            trip.weather === 'rain' ? '有雨'
              : trip.weather === 'sunset' ? '傍晚'
                : trip.weather === 'season' ? '季节' : '晴'),
        ),
        h(TravelRouteStrip, { route: opts && opts.route || activeRoute, compact: true }),
        h('div', { className: 'spg-v2-stamina' },
          h('span', null, '体力'),
          h('i', null, h('b', { style: { width: Math.max(0, Math.min(100, Number(opts && opts.stamina))) + '%' } })),
          h('span', null, Math.max(0, Math.min(100, Number(opts && opts.stamina))) + '%'),
        ),
        (opts && opts.journal) ? h('div', { className: 'spg-v2-journal' }, opts.journal) : null,
      );

      const tripIdle = h('div', { className: 'spg-tr-panel' },
        h('div', { className: 'spg-tr-row' },
          h('span', { className: 'spg-tr-label' }, '这次去哪'),
          h('select', {
            className: 'spg-tr-select',
            value: effectiveCity,
            onChange: (e) => {
              const id = e.target.value;
              setCityId(id);
              setVia((old) => old.filter((x) => x !== id));
            },
          }, available.map((c) => h('option', { key: c.id, value: c.id }, c.name + (c.deep ? ' · S' : '') + ' · ' + c.country))),
        ),
        h('div', { className: 'spg-tr-muted' }, available.length + ' 座已开 · ' + (cities.length - available.length) + ' 座待开'),
        h('div', { className: 'spg-v2-route-line' },
          h('span', null, '路线'),
          h(TravelRouteStrip, { route: activeRoute, compact: true }),
        ),
        h(TravelViaPicker, {
          cities, via, dest: effectiveCity,
          onChange: (next) => setVia(next),
        }),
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
      );

      const tripAway = h('div', { className: 'spg-tr-panel' },
        h('div', { className: 'spg-v2-routebox-top' },
          h('b', null, '它出门了'),
          h('small', null, (trip.city ? trip.city.name : '') + ' · ' + (trip.styleLabel || '')),
        ),
        routeBox({ route: activeRoute, stamina: trip.stamina, journal: trip.journal }),
        h('div', { className: 'spg-v2-ticket' },
          h('div', { className: 'spg-v2-ticket-top' },
            h('span', null, 'TRIP TICKET'),
            h('small', null, (trip.route && trip.route.legs ? trip.route.legs.length : 0) + ' 段 · ' + (trip.route && trip.route.distance || 0) + ' 里'),
          ),
          h('div', { className: 'spg-v2-ticket-route' }, (activeRoute.names || []).map((name, i) => h('span', {
            key: i,
            className: 'spg-v2-ticket-stop' + (i === 0 ? ' home' : '') + (i === (activeRoute.names || []).length - 1 ? ' dest' : ''),
          }, h('i', null), h('b', null, name)))),
          h('div', { className: 'spg-v2-ticket-foot' },
            h('span', null, '目的地 · ' + (trip.city ? trip.city.name : '')),
            h('span', null, '预计 ' + (trip.remainMs ? Math.max(0, Math.ceil(trip.remainMs / 60000)) : 0) + ' 分钟'),
          ),
        ),
        h('div', { className: 'spg-tr-briefline' }, '出发前：' + (trip.premise || '没说太多，背上包就走了。')),
        trip.choiceLabel ? h('div', { className: 'spg-tr-briefline' }, '它选了：' + trip.choiceLabel) : null,
        h('div', { className: 'spg-tr-note' }, '45 分钟后回来；你不需要等它。'),
      );

      const tripHome = h('div', { className: 'spg-tr-panel' },
        h('div', { className: 'spg-v2-result-head' },
          h('b', null, '它回来了'),
          h('small', null, (trip.city ? trip.city.name : '') + ' · ' + (trip.totalMin || 0) + ' 分钟'),
        ),
        routeBox({ route: activeRoute, stamina: trip.stamina, journal: trip.journal }),
        (trip.events || []).length ? h(TravelEventLog, { events: trip.events }) : h('div', { className: 'spg-v2-empty' }, '这一趟只带回一张明信片。'),
        (trip.photos || []).length ? h('div', { className: 'spg-v2-photo-strip' },
          trip.photos.map((p, i) => h(TravelPhotoCard, {
            key: p.id || i, photo: p, city: selectedCity || trip.city,
            onClick: () => setPhotoOpen(p),
          }))) : null,
        cardNode,
        h('div', { className: 'spg-tr-note' }, '读和收都完成，下一趟才会放行。'),
      );

      const tripNode = trip.status === 'away' ? tripAway : trip.status === 'home' ? tripHome : tripIdle;

      const atlasNode = (() => {
        const conts = (tr.atlas && tr.atlas.continents) || [];
        const shown = cities.filter((c) => c.continent === continent);
        const detail = cities.find((c) => c.id === cityId) || shown[0] || null;
        return h('div', { className: 'spg-tr-panel spg-tr-atlas' },
          routeBox({ title: '正在看的路线', route: activeRoute, stamina: trip.stamina || 100, journal: trip.journal }),
          h('div', { className: 'spg-tr-conts' }, conts.map((c) => h('button', {
            key: c.key,
            type: 'button',
            className: 'spg-tr-cont' + (continent === c.key ? ' on' : ''),
            onClick: () => { setContinent(c.key); setCityId(''); setVia([]); },
          }, c.label + ' ' + c.stamps + '/' + c.total))),
          h('button', { className: 'spg-tr-mapbtn', type: 'button', onClick: () => setAtlasOpen(true) }, '打开 640 大图 · 100 图钉'),
          h('div', { className: 'spg-tr-citylist' }, shown.map((c) => h('button', {
            key: c.id,
            type: 'button',
            className: 'spg-tr-city' + (c.locked ? ' locked' : '') + (c.deep ? ' deep' : '') + (cityId === c.id ? ' on' : ''),
            onClick: () => { setCityId(c.id); setVia((old) => old.filter((x) => x !== c.id)); },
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

      const albumNode = (() => {
        const album = tr.album || { photos: [], total: 0, byRarity: {} };
        return h('div', { className: 'spg-tr-panel spg-v2-album' },
          h('div', { className: 'spg-v2-album-head' },
            h('b', null, '旅行相册'),
            h('small', null, (album.total || 0) + ' 张 · 普通 ' + (album.byRarity.normal || 0) + ' / 道具 ' + (album.byRarity.tools || 0) + ' / 唯一 ' + (album.byRarity.unique || 0)),
          ),
          h('p', { className: 'spg-v2-album-note' }, '照片是这一趟发生过什么的证据；点开看大图。'),
          h(TravelPhotoGrid, {
            photos: album.photos || [], cities, onOpen: (p) => setPhotoOpen(p),
          }),
        );
      })();

      const passportNode = (() => {
        const p = tr.passport || {};
        const attrs = (p.attrs && p.attrs.list) || [];
        return h('div', { className: 'spg-tr-panel spg-tr-passport' },
          h('div', { className: 'spg-tr-big' }, '鲨猪的护照'),
          h('div', { className: 'spg-tr-muted' }, (p.stamps || 0) + ' / 100 城 · ' + (p.cards || 0) + ' / 160 张卡 · ' + (p.photoCount || 0) + ' 张照片 · T' + (p.tier || 1) + ' ' + (p.tierName || '')),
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
                m.routeNames && m.routeNames.length ? h('small', { className: 'spg-v2-mem-route' }, m.routeNames.join(' → ')) : null,
                h('span', null, m.journal || m.line || ''),
                m.photoCount ? h('small', { className: 'spg-v2-mem-route' }, '照片 ' + m.photoCount + ' 张' + (m.photoRarity ? ' · ' + (V2_RARITY[m.photoRarity] || {}).label : '')) : null,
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
              className: 'spg-atlas-pin' + (c.stamp ? ' on' : '') + (c.locked ? ' locked' : '') + ((cityId === c.id || via.includes(c.id)) ? ' sel' : ''),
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
              h('div', { className: 'spg-atlas-hint' }, '100 个点 = 100 城；亮 = 已盖章，暗 = 待开；选中 = 目的地/经由'),
            ),
            h('div', { className: 'spg-atlas-detail' }, detail
              ? [h('b', null, detail.name), h('span', null, detail.country + ' · ' + (detail.deep ? '深度' : '标准') + ' · ' + detail.cards + '/' + detail.total + ' 卡'), h('p', null, detail.fact || '')]
              : '点一个图钉，看这座城。'),
          ),
        );
      })();

      const footNode = view !== 'trip' ? null : (trip.status === 'away'
        ? (trip.due
          ? h('div', { className: 'spg-v2-foot' }, h('button', { className: 'spg-tr-primary', onClick: doSettle }, '它到门口了 · 收照片'))
          : h('div', { className: 'spg-v2-foot' }, h('div', { className: 'spg-v2-foot-note' }, '在路上 · 还有 ' + Math.max(0, Math.ceil(Number(trip.remainMs || 0) / 60000)) + ' 分钟')))
        : trip.status === 'home'
          ? h('div', { className: 'spg-v2-foot' },
            h('button', { className: 'spg-tr-primary', onClick: doRead, disabled: !!trip.readAt }, trip.readAt ? '读过了' : '读这张 · 知识 +1'),
            h('button', { className: 'spg-tr-second', onClick: doCollect, disabled: !!trip.collectedAt }, trip.collectedAt ? '已收进护照' : '收进护照'))
          : h('div', { className: 'spg-v2-foot' },
            h('button', { className: 'spg-tr-primary', onClick: doPack }, slots.length ? '带饭出门' : '空手出门 · 赶集')));

      return h('div', { className: 'spg-tv spg-tr' },
        hero,
        subnav,
        h('div', { className: 'spg-tv-body spg-tr-body' },
          view === 'atlas' ? atlasNode : view === 'album' ? albumNode : view === 'passport' ? passportNode : tripNode),
        footNode,
        atlasOverlayNode,
        h(TravelPhotoViewer, {
          photo: photoOpen,
          city: photoOpen ? (cities.find((c) => c.id === photoOpen.cityId) || null) : null,
          onClose: () => setPhotoOpen(null),
        }),
      );
    }
