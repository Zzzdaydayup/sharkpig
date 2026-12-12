
    /* ───────────────────────── Travel Game：可交互庭院 / 旅途 / 归来 ───────────────────────── */
    // 场景本身就是导航：门=出发，地图=选目的地，行囊=装饭，相框=相册，
    // 护照=盖章，邮箱=行程，猪=说话。没有页签、没有下拉框。

    const TG_CONTINENT_POS = Object.freeze({
      asia: { left: 18, top: 34, w: 176, h: 132, label: '亚洲' },
      europe: { left: 206, top: 30, w: 118, h: 104, label: '欧洲' },
      africa: { left: 194, top: 146, w: 108, h: 104, label: '非洲' },
      'north-america': { left: 14, top: 176, w: 150, h: 116, label: '北美' },
      'south-america': { left: 176, top: 262, w: 104, h: 84, label: '南美' },
      oceania: { left: 300, top: 250, w: 140, h: 96, label: '大洋洲' },
    });

    function TgHot(props) {
      // 指针事件全部交给 canvas（81f 的 tgHitTest）——DOM 热区只保留两个职责：
      // 1) 给标签一个挂点；2) 让键盘 Tab 能聚焦并显示名字。
      // pointer-events:none 是关键：它再也不会挡住 canvas 的点击，也不会因为
      // 标签在光标下方反复进出而产生「气泡一直闪」。
      return h('button', {
        type: 'button',
        className: 'tg-hot ' + (props.cls || '') + (props.on ? ' on' : ''),
        'aria-label': props.label,
        tabIndex: 0,
        style: { '--tg-x': props.x + '%', '--tg-y': props.y + '%', width: props.w + '%', height: props.h + '%' },
        onFocus: () => { if (props.onHot) props.onHot(props.id || ''); },
        onBlur: () => { if (props.onHot) props.onHot(''); },
      }, h('span', { className: 'tg-hot-tag' }, props.label));
    }

    function TravelGame(props) {
      const { st, act, setToast } = props;
      const tr = st && st.travel && typeof st.travel === 'object' ? st.travel : null;
      const trip = tr && tr.trip ? tr.trip : {};
      const cities = tr && tr.atlas && Array.isArray(tr.atlas.cities) ? tr.atlas.cities : [];
      const catalog = st && st.catalog ? st.catalog : {};
      const inv = st && st.inventory ? st.inventory : {};
      const mode = trip.status === 'away' ? 'away' : trip.status === 'home' && !trip.collectedAt ? 'home' : 'idle';
      const [overlay, setOverlay] = React.useState(null);
      const [place, setPlace] = React.useState(mode === 'home' ? 'room' : 'yard');
      const [curtain, setCurtain] = React.useState('');
      const [dest, setDest] = React.useState(trip.dest || '');
      const [via, setVia] = React.useState(Array.isArray(trip.via) ? trip.via : []);
      const [slots, setSlots] = React.useState(Array.isArray(trip.slots) ? trip.slots : []);
      const [choice, setChoice] = React.useState(trip.choice || 'follow');
      const [brief, setBrief] = React.useState(null);
      const [speech, setSpeech] = React.useState('点一点院子里的东西。');
      const [mapRegion, setMapRegion] = React.useState(null);
      const [picked, setPicked] = React.useState('');
      const [photoOpen, setPhotoOpen] = React.useState(null);
      const [busy, setBusy] = React.useState(false);
      const [hover, setHover] = React.useState('');
      // 场景里所有热区都通过这里上报悬停，舞台据此把对应物件点亮
      const Hot = (p) => h(TgHot, Object.assign({ onHot: setHover }, p));

      const selectedCity = cities.find((c) => c.id === dest) || null;
      const available = cities.filter((c) => !c.locked);
      const stamps = (tr && tr.passport && tr.passport.stamps) || 0;
      const album = (tr && tr.album) || { photos: [], total: 0, byRarity: {} };

      const say = (text) => {
        setSpeech(text);
        if (setToast && text) {
          setToast(text);
          window.setTimeout(() => setToast(''), 2200);
        }
      };

      React.useEffect(() => {
        if (mode === 'home') setPlace('room');
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [mode]);

      React.useEffect(() => {
        if (mode === 'away') setSpeech('它出门了，正在路上。');
        else if (mode === 'home') setSpeech('它回来了。行李还摊在地上。');
        else if (place === 'room' && !dest) setSpeech('地图在桌上，行囊在床边。');
        else if (place === 'yard' && !dest) setSpeech('先回屋，地图在桌上。');
        else setSpeech('去' + (selectedCity ? selectedCity.name : '那里') + '？到院门口出发。');
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [mode, dest, place]);

      React.useEffect(() => {
        if (!dest) { setBrief(null); return undefined; }
        let live = true;
        fetch(API + '/travel/brief', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ cityId: dest }),
        }).then((r) => r.json()).then((j) => {
          if (live && j && j.ok && j.brief) setBrief(j.brief);
        }).catch(() => { /* 规则兜底 */ });
        return () => { live = false; };
      }, [dest]);

      if (!tr) return h('div', { className: 'spg-travel-empty' }, '旅行数据还没准备好，等它把地图铺开。');

      const doPack = async () => {
        if (!dest) { say('地图还没看。先回屋。'); return; }
        if (mode !== 'idle') { say(mode === 'away' ? '它还在路上。' : '先把行李里的东西收好。'); return; }
        setBusy(true);
        setCurtain('travel');
        const r = await act('/travel/pack', {
          dest, slots, via, choice,
          premise: (brief && brief.premise) || '今天出门，看看会遇见什么。',
        });
        setBusy(false);
        if (!r || r.ok === false) {
          setCurtain('');
          say(r && r.reason === 'no-stock' ? '背包里不够了。' : r && r.reason === 'locked' ? '这座城还没开。' : '门没开，再试一次。');
          return;
        }
        setOverlay(null);
        window.setTimeout(() => setCurtain(''), 260);
        say('门一关，它上路了。');
      };
      const doWater = async () => {
        const r = await act('/travel/water', {});
        if (!r || r.ok === false) { say(r && r.reason === 'full' ? '水瓶已经满着了。' : '水没打上来。'); return; }
        say('灌满了。出门时能带上。');
      };
      const doPick = async () => {
        const r = await act('/travel/apple', {});
        if (!r || r.ok === false) { say(r && r.reason === 'not-ripe' ? '还没熟。' : '摘不下来。'); return; }
        say('摘了 ' + (r.picked || 1) + ' 个苹果。');
      };
      const doSettle = async () => {
        const r = await act('/travel/settle', {});
        if (!r || r.ok === false) { say(r && r.reason === 'too-early' ? '它还没到门口。' : '再等等。'); return; }
        setOverlay('result');
        say('它回来了。');
      };
      const doRead = async () => {
        const r = await act('/travel/read', {});
        if (!r || r.ok === false) { say(r && r.reason === 'already-read' ? '这张已经读过了。' : '现在读不了。'); return; }
        say('它把路上的事讲给你听。');
      };
      const doCollect = async () => {
        const r = await act('/travel/collect', {});
        if (!r || r.ok === false) { say(r && r.reason === 'already-collected' ? '已经收进护照了。' : '现在收不了。'); return; }
        setOverlay(null);
        say('照片和章都收进护照了。');
      };

      const switchPlace = (next) => {
        if (curtain) return;
        setCurtain('out');
        window.setTimeout(() => {
          setPlace(next);
          setCurtain('in');
          window.setTimeout(() => setCurtain(''), 280);
        }, 170);
      };
      const openMap = () => {
        setPicked('');
        setMapRegion(null);
        setOverlay('map');
        say('地图摊开了。');
      };
      const openBag = () => {
        setOverlay('bag');
        say('看看行囊里还有什么。');
      };
      const openAlbum = () => {
        setOverlay('album');
        say(album.total ? '照片都在这面墙上。' : '还没有照片，先出门。');
      };
      const openPassport = () => {
        setOverlay('passport');
        say('护照翻到这一页。');
      };
      const openMail = () => {
        setOverlay(trip.events && trip.events.length ? 'journal' : 'album');
        say(trip.events && trip.events.length ? '邮箱里有一张行程纸。' : '邮箱空着。');
      };
      const handleDoor = () => {
        if (mode === 'away') { say('它在路上，门先别关。'); return; }
        switchPlace(place === 'room' ? 'yard' : 'room');
        say(place === 'room' ? '到院子里透透气。' : '回屋看看地图。');
      };
      const handleGate = () => {
        if (mode === 'home') { setOverlay('result'); return; }
        if (mode === 'away') { say('它在路上。'); return; }
        if (!dest) { say('地图还没看。先回屋。'); return; }
        void doPack();
      };
      const toggleSlot = (key) => {
        setSlots((old) => {
          if (old.includes(key)) return old.filter((k) => k !== key);
          if (old.length >= 3) { say('最多带三样。'); return old; }
          return [...old, key];
        });
      };
      const pickCity = (c) => {
        if (!c || c.locked) { say('这座城还没开。'); return; }
        setPicked(c.id);
      };
      const chooseDest = () => {
        if (!picked) return;
        const c = cities.find((x) => x.id === picked);
        if (!c) return;
        setDest(c.id);
        setVia((old) => old.filter((x) => x !== c.id));
        setOverlay(null);
        setMapRegion(null);
        setPicked('');
        say('去' + c.name + '。点门出发。');
      };
      const addVia = () => {
        const c = cities.find((x) => x.id === picked);
        if (!c || !c.deep) { say('只有深度城市能当经由。'); return; }
        if (via.length >= 2) { say('最多两个经由。'); return; }
        if (c.id === dest) { say('目的地和经由不能是同一座城。'); return; }
        setVia((old) => old.includes(c.id) ? old : [...old, c.id]);
        setPicked('');
        say('把它加进路线。');
      };

      const activeRoute = (trip.route && Array.isArray(trip.route.names) && trip.route.names.length)
        ? trip.route
        : { names: ['家'].concat(via.map((id) => (cities.find((c) => c.id === id) || {}).name).filter(Boolean)).concat(selectedCity ? [selectedCity.name] : []), distance: 0 };
      const briefView = brief || {
        premise: (selectedCity && selectedCity.premise) || '它背上包，准备出门。',
        choices: [
          { id: 'follow', label: '跟着本地人走', note: '多听一句 · 知识 +1' },
          { id: 'detour', label: '自己绕远路', note: '多走一段 · 手艺 +1' },
        ],
      };

      const homeScene = mode !== 'away';

      // 热区：位置由 81f 的物件包围盒推出（tgHotCenter），这里只声明「有什么、点了做什么」。
      // 之前坐标在两个文件里各写一份，改底图时必然对不上——这也是「点了没反应」的来源之一。
      const gardenView = (tr && tr.trip && tr.trip.garden) || { water: 0, apples: 0, ripe: 0 };
      const gardenWater = Number(gardenView.water) || 0;
      const gardenRipe = Number(gardenView.ripe) || 0;
      const hotList = [];
      if (homeScene) hotList.push({ id: 'door', label: place === 'room' ? '出门' : '进屋', onClick: handleDoor });
      if (homeScene && place === 'yard') {
        hotList.push({ id: 'gate', label: '出发', onClick: handleGate });
        hotList.push({ id: 'pond', label: gardenWater >= 1 ? '水瓶满了' : '打水', onClick: doWater });
        if (gardenRipe > 0) hotList.push({ id: 'tree', label: '摘苹果 ×' + gardenRipe, onClick: doPick });
      }
      if (homeScene && place === 'room') {
        hotList.push({ id: 'map', label: '摊开地图', onClick: openMap });
        hotList.push({ id: 'passport', label: '护照', onClick: openPassport });
        hotList.push({ id: 'bag', label: '行囊', onClick: mode === 'home' ? () => setOverlay('result') : openBag });
        hotList.push({ id: 'photo', label: '照片墙', onClick: openAlbum });
      }
      if (!homeScene) {
        hotList.push({ id: 'envelope', label: trip.due ? '拆开信' : '在路上', onClick: () => { if (trip.due) void doSettle(); else say('还没到门口。'); } });
      }
      hotList.push({ id: 'shark', label: '鲨猪', onClick: () => say(mode === 'home' ? '它累了，但还想出门。' : mode === 'away' ? '它看着窗外。' : '它等着你安排这一趟。') });

      const scenePlace = !homeScene ? 'train' : place;
      const activate = (id) => {
        const it = hotList.find((x) => x.id === id);
        if (it) it.onClick();
      };
      const hotspots = h(React.Fragment, null, hotList.map((it) => {
        const box = tgHotBox(scenePlace, it.id);
        return h(Hot, {
          key: it.id, id: it.id, cls: 'tg-hot-' + it.id, label: it.label,
          x: box.cx, y: box.cy, w: box.w, h: box.h, on: hover === it.id, onClick: it.onClick,
        });
      }));

      // HUD = 第一行「它在想什么」+ 第二行「现在能做什么」。
      // 场景里靠「物件自己发光 + 悬停给名字」，HUD 负责「这一屏有哪几件事可做」，两条腿都站稳。
      const hud = h('div', { className: 'tg-hud' },
        h('div', { className: 'tg-line' },
          h('div', { className: 'tg-speech' }, h('i', { className: 'tg-speech-dot' }), speech),
          mode === 'away' ? h('div', { className: 'tg-count' }, '还有 ' + Math.max(0, Math.ceil(Number(trip.remainMs || 0) / 60000)) + ' 分钟') : null,
          mode === 'home' ? h('div', { className: 'tg-count' }, (trip.photos && trip.photos.length) || 0, ' 张照片') : null,
        ),
        h('div', { className: 'tg-line' },
          h('div', { className: 'tg-tools' },
            h('button', { type: 'button', className: 'tg-tool', onClick: openMail }, '📜 行程'),
            mode !== 'away' ? h('button', { type: 'button', className: 'tg-tool', onClick: openMap }, '🗺️ 地图') : null,
            mode !== 'away' ? h('button', { type: 'button', className: 'tg-tool', onClick: openAlbum }, '🖼️ 照片墙') : null,
            mode !== 'away' ? h('button', { type: 'button', className: 'tg-tool', onClick: openPassport }, '📕 护照') : null,
          ),
          mode === 'idle' && dest ? h('div', { className: 'tg-choice' },
            h('button', { type: 'button', className: 'tg-choice-tag' + (choice === 'follow' ? ' on' : ''), onClick: () => { setChoice('follow'); say('跟着本地人的脚步。'); } }, '跟着走'),
            h('button', { type: 'button', className: 'tg-choice-tag' + (choice === 'detour' ? ' on' : ''), onClick: () => { setChoice('detour'); say('自己绕一段路。'); } }, '绕路'),
          ) : null,
        ),
      );

      /* ---------- 覆盖层：地图 ---------- */
      const mapNode = (() => {
        const regionCities = mapRegion ? cities.filter((c) => c.continent === mapRegion) : [];
        const regionLabel = (TG_CONTINENT_POS[mapRegion] && TG_CONTINENT_POS[mapRegion].label) || '';
        const tried = picked ? cities.find((c) => c.id === picked) : null;
        const routeNames = ['家'].concat(via.map((id) => (cities.find((c) => c.id === id) || {}).name).filter(Boolean)).concat(selectedCity ? [selectedCity.name] : []);
        return h('div', { className: 'tg-map' },
          h('div', { className: 'tg-sheet-title' },
            h('b', null, mapRegion ? regionLabel : '摊开地图'),
            h('small', null, mapRegion ? '点图钉；深色星标是深度城市' : '先选一块大陆，再点图钉'),
          ),
          mapRegion ? h('button', { type: 'button', className: 'tg-map-back', onClick: () => { setMapRegion(null); setPicked(''); } }, '‹ 世界') : null,
          !mapRegion ? h('div', { className: 'tg-world' },
            (tr.atlas.continents || []).map((c) => {
              const p = TG_CONTINENT_POS[c.key] || TG_CONTINENT_POS.asia;
              return h('button', {
                key: c.key,
                type: 'button',
                className: 'tg-blob',
                style: { left: p.left + 'px', top: p.top + 'px', width: p.w + 'px', height: p.h + 'px' },
                onClick: () => { setMapRegion(c.key); setPicked(''); },
              }, h('b', null, p.label), h('small', null, c.stamps + ' / ' + c.total));
            }),
            h('div', { className: 'tg-world-home' }, '家'),
          ) : h('div', { className: 'tg-region' },
            h('div', { className: 'tg-region-land' }),
            h('div', { className: 'tg-compass' }, 'N'),
            h('div', { className: 'tg-scale' }, '···'),
            regionCities.map((c, i) => {
              const hsh = String(c.id).split('').reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) >>> 0, 7);
              const col = i % 5;
              const row = Math.floor(i / 5);
              const x = 4 + col * 19 + ((hsh % 5) - 2);
              const y = 6 + row * 19 + (((hsh >> 3) % 5) - 2);
              return h('button', {
                key: c.id,
                type: 'button',
                className: 'tg-pin' + (c.deep ? ' deep' : '') + (c.locked ? ' locked' : '') + (dest === c.id ? ' dest' : '') + (via.includes(c.id) ? ' via' : '') + (picked === c.id ? ' picked' : ''),
                style: { left: x + '%', top: y + '%' },
                onClick: () => pickCity(c),
                title: c.name + ' · ' + c.country,
              }, h('i', null), h('span', null, c.name));
            }),
          ),
          h('div', { className: 'tg-map-route' },
            routeNames.map((n, i) => h(React.Fragment, { key: i }, i ? h('em', null, '→') : null, h('span', { className: i === routeNames.length - 1 ? 'dest' : '' }, n))),
            h('small', null, activeRoute.distance ? activeRoute.distance + ' 里' : ''),
          ),
          via.length ? h('div', { className: 'tg-map-via' }, via.map((id) => {
            const c = cities.find((x) => x.id === id);
            return h('button', { key: id, type: 'button', className: 'tg-tag', onClick: () => setVia((old) => old.filter((x) => x !== id)) }, (c && c.name) || id, ' ×');
          })) : null,
          tried ? h('div', { className: 'tg-pin-card' },
            h('div', null, h('b', null, tried.name), h('small', null, tried.country + (tried.deep ? ' · 深度' : '') + ' · ' + tried.cards + '/' + tried.total)),
            h('div', { className: 'tg-pin-actions' },
              h('button', { type: 'button', className: 'tg-tag primary', onClick: chooseDest }, '去这里'),
              tried.deep ? h('button', { type: 'button', className: 'tg-tag', onClick: addVia }, '经由') : null,
            ),
          ) : null,
          h('div', { className: 'tg-map-foot' },
            h('button', { type: 'button', className: 'tg-tag primary', onClick: () => setOverlay(null) }, dest ? '合上地图' : '先不选'),
            selectedCity ? h('span', null, '目的地：' + selectedCity.name) : h('span', null, '点一个图钉'),
          ),
        );
      })();

      /* ---------- 行囊 ---------- */
      // 院子储备（水/苹果）不属于食堂图鉴，但可以塞进行囊；这里给它们一份本地元数据。
      const GARDEN_META = { 'garden.water': { name: '一瓶水', emoji: '💧' }, 'garden.apple': { name: '一个苹果', emoji: '🍎' } };
      const garden = (tr && tr.trip && tr.trip.garden) || { water: 0, apples: 0, ripe: 0 };
      const metaOf = (k) => GARDEN_META[k] || catalog[k] || {};
      const bagItems = [];
      Object.keys(catalog).forEach((k) => { if (Number(inv[k]) > 0) bagItems.push({ key: k, n: Number(inv[k]) }); });
      if (garden.water > 0) bagItems.push({ key: 'garden.water', n: garden.water });
      if (garden.apples > 0) bagItems.push({ key: 'garden.apple', n: garden.apples });

      const bagNode = h('div', { className: 'tg-bag' },
        h('div', { className: 'tg-sheet-title' }, h('b', null, '行囊'), h('small', null, '点食物放进去，点格子拿出来')),
        h('div', { className: 'tg-bag-open' },
          h('div', { className: 'tg-bag-slots' }, [0, 1, 2].map((i) => {
            const k = slots[i];
            return h('button', { key: i, type: 'button', className: 'tg-bag-slot' + (k ? ' filled' : ''), onClick: () => k && toggleSlot(k) },
              k ? h('span', null, metaOf(k).emoji || '🍱') : h('span', { className: 'tg-plus' }, '+'),
              h('small', null, k ? metaOf(k).name || k : '空'),
            );
          })),
          h('div', { className: 'tg-bag-strap' }),
        ),
        h('div', { className: 'tg-food' }, bagItems.map((it) => {
          const on = slots.indexOf(it.key) >= 0;
          return h('button', { key: it.key, type: 'button', className: 'tg-food-item' + (on ? ' on' : ''), onClick: () => toggleSlot(it.key), title: metaOf(it.key).name || it.key },
            h('span', null, metaOf(it.key).emoji || '🍱'),
            h('small', null, '×' + it.n),
          );
        })),
        !bagItems.length ? h('div', { className: 'tg-empty' }, '行囊空空的。池塘里能打水，树上会结苹果。') : null,
        h('button', { type: 'button', className: 'tg-tag primary wide', onClick: () => setOverlay(null) }, '扎好行囊'),
      );

      /* ---------- 相册 ---------- */
      const albumNode = h('div', { className: 'tg-album' },
        h('div', { className: 'tg-sheet-title' }, h('b', null, '照片墙'), h('small', null, album.total + ' 张 · 普通 ' + (album.byRarity.normal || 0) + ' / 道具 ' + (album.byRarity.tools || 0) + ' / 唯一 ' + (album.byRarity.unique || 0))),
        h(TravelPhotoGrid, { photos: album.photos || [], cities, onOpen: (p) => setPhotoOpen(p) }),
      );

      /* ---------- 护照 ---------- */
      const passportNode = (() => {
        const p = tr.passport || {};
        const attrs = (p.attrs && p.attrs.list) || [];
        return h('div', { className: 'tg-passport' },
          h('div', { className: 'tg-sheet-title' }, h('b', null, '鲨猪的护照'), h('small', null, (p.stamps || 0) + ' / 100 城 · ' + (p.photoCount || 0) + ' 张照片')),
          h('div', { className: 'tg-attr-row' }, attrs.map((a) => h('div', { className: 'tg-attr', key: a.key },
            h('b', null, a.label), h('span', null, a.levelName || ''),
            h('i', null, [1, 2, 3, 4, 5].map((n) => h('em', { key: n, className: n <= a.stamps ? 'on' : '' }))),
          ))),
          h('div', { className: 'tg-seal-grid' }, cities.map((c) => h('i', { key: c.id, className: c.stamp ? 'on' : '', title: c.name }))),
          h('div', { className: 'tg-mem' }, (p.memories || []).slice().reverse().slice(0, 4).map((m, i) => h('div', { key: i },
            h('b', null, m.cityName || ''), h('span', null, m.journal || m.line || ''),
            m.routeNames && m.routeNames.length ? h('small', null, m.routeNames.join(' → ')) : null,
          ))),
        );
      })();

      /* ---------- 行程纸 ---------- */
      const journalNode = h('div', { className: 'tg-letter' },
        h('div', { className: 'tg-letter-head' }, h('b', null, '这一趟'), h('small', null, selectedCity ? selectedCity.name : '')),
        h(TravelEventLog, { events: trip.events || [] }),
        trip.journal ? h('p', { className: 'tg-letter-note' }, trip.journal) : null,
      );

      /* ---------- 归来：摊开的行李 ---------- */
      const resultNode = (() => {
        const card = trip.card;
        return h('div', { className: 'tg-result' },
          h('div', { className: 'tg-sheet-title' }, h('b', null, '行李摊开了'), h('small', null, (trip.photos || []).length + ' 张照片 · ' + (trip.totalMin || 0) + ' 分钟')),
          h(TravelEventLog, { events: trip.events || [] }),
          (trip.photos || []).length ? h('div', { className: 'tg-result-photos' }, trip.photos.map((p, i) => h(TravelPhotoCard, {
            key: p.id || i, photo: p, city: cities.find((c) => c.id === p.cityId),
            onClick: () => setPhotoOpen(p),
          }))) : null,
          card ? h('button', { type: 'button', className: 'tg-postcard' + (trip.readAt ? ' read' : ''), onClick: doRead },
            h('span', { className: 'tg-postcard-art' }, h(TgCityPhoto, { city: selectedCity || trip.city, photo: { sceneKey: 'photo' } })),
            h('b', null, card.title),
            h('small', null, trip.readAt ? '读过了' : '点这张卡，读一读'),
          ) : null,
          h('div', { className: 'tg-result-actions' },
            h('button', { type: 'button', className: 'tg-tag' + (trip.readAt ? ' done' : ''), onClick: doRead }, trip.readAt ? '✓ 读过' : '读卡'),
            h('button', { type: 'button', className: 'tg-tag primary', onClick: doCollect }, trip.collectedAt ? '✓ 已盖章' : '盖进护照'),
          ),
        );
      })();

      const overlayNode = !overlay ? null : h('div', { className: 'tg-overlay', onClick: (e) => { if (e.target === e.currentTarget) setOverlay(null); } },
        h('div', { className: 'tg-sheet tg-sheet-' + overlay },
          h('button', { type: 'button', className: 'tg-close', onClick: () => setOverlay(null) }, '×'),
          overlay === 'map' ? mapNode
            : overlay === 'bag' ? bagNode
              : overlay === 'album' ? albumNode
                : overlay === 'passport' ? passportNode
                  : overlay === 'journal' ? journalNode
                    : overlay === 'result' ? resultNode : null,
        ));

      return h('div', { className: 'spg-tg tg-mode-' + mode + ' tg-place-' + place },
        h('div', { className: 'tg-top' },
          h('span', { className: 'tg-seal' }, '旅'),
          h('span', null, mode === 'away' ? '在路上' : mode === 'home' ? '回来了' : place === 'room' ? '小屋里' : '院子里'),
          h('span', { className: 'tg-top-right' }, stamps + ' / 100 · ' + (trip.weather === 'rain' ? '雨' : trip.weather === 'sunset' ? '傍晚' : '晴')),
        ),
        h('div', { className: 'tg-scene', key: mode === 'away' ? 'away' : place },
          h(TgStage, { place: scenePlace, hover, apples: gardenRipe, onHot: setHover, onActivate: activate }, hotspots),
          mode === 'home' ? h('div', { className: 'tg-home-stamp' }, '到家') : null,
        ),
        hud,
        overlayNode,
        curtain ? h('div', { className: 'tg-curtain tg-curtain-' + curtain }) : null,
        h(TravelPhotoViewer, {
          photo: photoOpen,
          city: photoOpen ? (cities.find((c) => c.id === photoOpen.cityId) || null) : null,
          onClose: () => setPhotoOpen(null),
        }),
      );
    }
