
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

    function TgPig(props) {
      const scale = props && props.scale ? props.scale : 1;
      return h('g', { transform: 'translate(' + (props.x || 0) + ' ' + (props.y || 0) + ') scale(' + scale + ')' },
        h('g', { className: 'tg-pig' },
        h('ellipse', { cx: 0, cy: 22, rx: 38, ry: 24, fill: '#f2c6b7', stroke: '#b98778', strokeWidth: '2' }),
        h('path', { d: 'M-34 26 q-8 8 2 10', fill: 'none', stroke: '#b98778', strokeWidth: '2', strokeLinecap: 'round' }),
        h('circle', { cx: 30, cy: 6, r: 21, fill: '#f5cdbd', stroke: '#b98778', strokeWidth: '2' }),
        h('path', { d: 'M18 -8 L13 -22 L27 -12Z', fill: '#edb7a5', stroke: '#b98778', strokeWidth: '1.6' }),
        h('path', { d: 'M40 -8 L47 -20 L50 -6Z', fill: '#edb7a5', stroke: '#b98778', strokeWidth: '1.6' }),
        h('ellipse', { cx: 39, cy: 12, rx: 9, ry: 6, fill: '#e7b1a0', stroke: '#c99b8d', strokeWidth: '1.2' }),
        h('circle', { cx: 32, cy: 4, r: '2', fill: '#5b4a3f' }),
        h('circle', { cx: 43, cy: 4, r: '2', fill: '#5b4a3f' }),
        h('path', { d: 'M29 19 q5 3 9 0', fill: 'none', stroke: '#9a6256', strokeWidth: '1.4' }),
        h('rect', { x: -35, y: 4, width: 23, height: 34, rx: 6, fill: '#8fb996', stroke: '#5f8768', strokeWidth: '1.6' }),
        h('path', { d: 'M-29 7 h10 M-26 15 h7', stroke: '#5f8768', strokeWidth: '1.8', strokeLinecap: 'round' }),
        h('path', { d: 'M-22 26 q10 7 20 0', fill: 'none', stroke: '#5f8768', strokeWidth: '1.2' }),
        h('path', { d: 'M-17 37 v9 M11 38 v8', stroke: '#b98778', strokeWidth: '3', strokeLinecap: 'round' }),
        ),
      );
    }

    function TgHomeArt(props) {
      const mode = props && props.mode ? props.mode : 'idle';
      const home = mode === 'home';
      return h('svg', { className: 'tg-art', viewBox: '0 0 460 500', preserveAspectRatio: 'xMidYMid slice', 'aria-hidden': 'true' },
        h('defs', null,
          h('linearGradient', { id: 'tg-sky', x1: '0', y1: '0', x2: '0', y2: '1' },
            h('stop', { offset: '0%', stopColor: '#f8fbf1' }),
            h('stop', { offset: '100%', stopColor: '#dcebd2' }),
          ),
          h('linearGradient', { id: 'tg-ground', x1: '0', y1: '0', x2: '0', y2: '1' },
            h('stop', { offset: '0%', stopColor: '#e7efd9' }),
            h('stop', { offset: '100%', stopColor: '#cfe0bd' }),
          ),
        ),
        h('rect', { width: '460', height: '500', fill: 'url(#tg-sky)' }),
        h('circle', { cx: '392', cy: '58', r: '25', fill: '#f6e8bc', opacity: '0.8' }),
        h('g', { className: 'tg-cloud tg-cloud-a' },
          h('ellipse', { cx: '100', cy: '58', rx: '28', ry: '10', fill: '#fbfdf6', opacity: '.9' }),
          h('ellipse', { cx: '122', cy: '52', rx: '18', ry: '12', fill: '#fbfdf6', opacity: '.9' }),
          h('ellipse', { cx: '80', cy: '52', rx: '16', ry: '9', fill: '#fbfdf6', opacity: '.9' }),
        ),
        h('g', { className: 'tg-cloud tg-cloud-b' },
          h('ellipse', { cx: '300', cy: '105', rx: '22', ry: '8', fill: '#fbfdf6', opacity: '.7' }),
          h('ellipse', { cx: '318', cy: '101', rx: '14', ry: '10', fill: '#fbfdf6', opacity: '.7' }),
        ),
        h('path', { d: 'M0 188 Q80 134 170 172 T330 166 T460 180 V500 H0Z', fill: '#dcebcf' }),
        h('path', { d: 'M0 220 Q110 178 220 214 T400 206 T460 212 V500 H0Z', fill: '#c9dfb5', opacity: '.9' }),
        h('path', { d: 'M0 300 Q160 260 280 296 T460 286 V500 H0Z', fill: 'url(#tg-ground)' }),
        // 树
        h('g', { transform: 'translate(25 180)' },
          h('path', { d: 'M34 190 L40 80 L48 190Z', fill: '#9a7658' }),
          h('circle', { cx: '38', cy: '72', r: '32', fill: '#a9c994', stroke: '#88ad77', strokeWidth: '1.5' }),
          h('circle', { cx: '12', cy: '92', r: '21', fill: '#b9d6a4', stroke: '#88ad77', strokeWidth: '1.5' }),
          h('circle', { cx: '64', cy: '94', r: '24', fill: '#b9d6a4', stroke: '#88ad77', strokeWidth: '1.5' }),
          h('circle', { cx: '38', cy: '48', r: '21', fill: '#c4dcaf' }),
        ),
        // 房子
        h('g', { transform: 'translate(292 158)' },
          h('rect', { x: '0', y: '67', width: '124', height: '110', rx: '2', fill: '#f7ecd7', stroke: '#b9a488', strokeWidth: '1.6' }),
          h('path', { d: 'M-12 70 L62 0 L136 70Z', fill: '#c98f6a', stroke: '#a87755', strokeWidth: '1.6' }),
          h('rect', { x: '56', y: '112', width: '30', height: '65', rx: '2', fill: '#a97e5a', stroke: '#8c6647', strokeWidth: '1.4' }),
          h('circle', { cx: '80', cy: '146', r: '2', fill: '#f6e1b9' }),
          h('rect', { x: '12', y: '96', width: '28', height: '26', rx: '2', fill: '#f7e4b5', stroke: '#b99b6f', strokeWidth: '1.2' }),
          h('path', { d: 'M26 96 v26 M12 109 h28', stroke: '#b99b6f', strokeWidth: '1' }),
          h('rect', { x: '88', y: '96', width: '24', height: '24', rx: '2', fill: '#f7e4b5', stroke: '#b99b6f', strokeWidth: '1.2' }),
          h('g', { transform: 'translate(54 34)' },
            h('rect', { x: '0', y: '0', width: '30', height: '24', rx: '1', fill: '#fffdf6', stroke: '#c9b89a', strokeWidth: '1.4' }),
            h('rect', { x: '3', y: '3', width: '24', height: '18', fill: '#dcebd0' }),
            h('circle', { cx: '9', cy: '15', r: '3', fill: '#b2ce9b' }),
          ),
        ),
        // 池塘
        h('ellipse', { cx: '66', cy: '350', rx: '54', ry: '20', fill: '#d3e8df', stroke: '#a9c6b4', strokeWidth: '1.2' }),
        h('ellipse', { cx: '58', cy: '346', rx: '22', ry: '6', fill: '#e8f4ec', opacity: '.6' }),
        // 三叶草
        h('g', { className: 'tg-clover', transform: 'translate(46 400)' },
          [0, 1, 2, 3, 4, 5].map((i) => h('g', { key: i, transform: 'translate(' + ((i % 3) * 18) + ' ' + (Math.floor(i / 3) * 15) + ')' },
            h('circle', { cx: '0', cy: '0', r: '5', fill: '#8fbb73' }),
            h('circle', { cx: '6', cy: '-4', r: '4.5', fill: '#a4c98b' }),
            h('circle', { cx: '-5', cy: '-4', r: '4.5', fill: '#a4c98b' }),
            h('path', { d: 'M0 4 v7', stroke: '#79a661', strokeWidth: '1.2' }),
          )),
        ),
        // 行囊
        h('g', { transform: 'translate(112 402)' },
          h('rect', { x: '0', y: '8', width: '58', height: '44', rx: '8', fill: '#b58a70', stroke: '#8d6c56', strokeWidth: '1.6' }),
          h('path', { d: 'M16 8 v-9 h26 v9', fill: 'none', stroke: '#8d6c56', strokeWidth: '4', strokeLinecap: 'round' }),
          h('path', { d: 'M0 24 h58 M29 8 v44', stroke: '#8d6c56', strokeWidth: '1.2', opacity: '.5' }),
          h('rect', { x: '36', y: '22', width: '13', height: '15', rx: '2', fill: '#e5b36f' }),
        ),
        // 地图桌
        h('g', { transform: 'translate(280 386)' },
          h('rect', { x: '0', y: '24', width: '94', height: '8', rx: '3', fill: '#a97e5a' }),
          h('path', { d: 'M14 32 L8 64 M80 32 L86 64', stroke: '#8d6c56', strokeWidth: '3' }),
          h('path', { d: 'M10 4 Q40 -8 78 8 L84 34 Q48 24 8 30Z', fill: '#fffdf6', stroke: '#c9b89a', strokeWidth: '1.4' }),
          h('path', { d: 'M28 12 Q42 8 56 14 M28 20 Q46 16 64 22', fill: 'none', stroke: '#b9cda8', strokeWidth: '1.2' }),
          h('circle', { cx: '34', cy: '18', r: '2.2', fill: '#d99867' }),
          h('circle', { cx: '62', cy: '12', r: '2.2', fill: '#8faf7e' }),
        ),
        // 邮箱
        h('g', { transform: 'translate(396 300)' },
          h('path', { d: 'M10 74 v-38', stroke: '#8d6c56', strokeWidth: '4' }),
          h('rect', { x: '0', y: '0', width: '40', height: '38', rx: '4', fill: '#d99867', stroke: '#ad7048', strokeWidth: '1.6' }),
          h('path', { d: 'M0 10 h40', stroke: '#ad7048', strokeWidth: '1.2' }),
          h('path', { d: 'M10 18 h18 M10 24 h12', stroke: '#f8ead6', strokeWidth: '1.2' }),
          h('path', { d: 'M40 4 v22 l-9 -6Z', fill: '#f2c14e', stroke: '#b58a3f', strokeWidth: '1' }),
        ),
        // 护照
        h('g', { transform: 'translate(382 438)' },
          h('rect', { x: '0', y: '0', width: '40', height: '30', rx: '3', fill: '#8fb996', stroke: '#5f8768', strokeWidth: '1.4' }),
          h('rect', { x: '4', y: '4', width: '32', height: '22', rx: '2', fill: '#f7f2df' }),
          h('circle', { cx: '20', cy: '15', r: '7', fill: 'none', stroke: '#8fb996', strokeWidth: '1.2' }),
          h('path', { d: 'M20 8 v14 M13 15 h14', stroke: '#8fb996', strokeWidth: '1' }),
        ),
        // 猪
        h(TgPig, { x: 206, y: 300, scale: 1.2 }),
        // 归来：地上散落的照片
        home ? h('g', { className: 'tg-home-photos' },
          [0, 1, 2].map((i) => h('g', { key: i, transform: 'translate(' + (128 + i * 58) + ' ' + (432 - i * 8) + ') rotate(' + (-8 + i * 7) + ')' },
            h('rect', { x: '0', y: '0', width: '46', height: '34', rx: '2', fill: '#fffdf6', stroke: '#d9cfb8', strokeWidth: '1.2' }),
            h('rect', { x: '4', y: '4', width: '38', height: '22', fill: '#dcebd0' }),
            h('circle', { cx: '14', cy: '20', r: '3', fill: '#b2ce9b' }),
          )),
        ) : null,
      );
    }

    function TgAwayArt(props) {
      const city = props && props.city;
      return h('svg', { className: 'tg-art', viewBox: '0 0 460 500', preserveAspectRatio: 'xMidYMid slice', 'aria-hidden': 'true' },
        h('defs', null,
          h('linearGradient', { id: 'tg-away-sky', x1: '0', y1: '0', x2: '0', y2: '1' },
            h('stop', { offset: '0%', stopColor: '#f8f3df' }),
            h('stop', { offset: '100%', stopColor: '#dbe9d4' }),
          ),
        ),
        h('rect', { width: '460', height: '500', fill: 'url(#tg-away-sky)' }),
        h('circle', { cx: '82', cy: '74', r: '30', fill: '#f3d79a', opacity: '.8' }),
        h('g', { className: 'tg-cloud tg-cloud-a' },
          h('ellipse', { cx: '300', cy: '84', rx: '34', ry: '11', fill: '#fbfdf6', opacity: '.85' }),
          h('ellipse', { cx: '326', cy: '78', rx: '20', ry: '13', fill: '#fbfdf6', opacity: '.85' }),
        ),
        h('path', { d: 'M0 190 Q90 130 190 176 T360 160 T460 180 V500 H0Z', fill: '#cfe2bd' }),
        h('path', { d: 'M0 230 Q130 180 250 222 T460 206 V500 H0Z', fill: '#b9d4a6' }),
        h('path', { d: 'M0 330 Q110 260 240 300 T460 286 V500 H0Z', fill: '#e5d3aa' }),
        h('path', { d: 'M0 380 Q150 330 260 360 T460 350 V500 H0Z', fill: '#8fbb8d' }),
        // 路
        h('path', { d: 'M-20 470 Q120 390 210 360 Q330 322 480 300', fill: 'none', stroke: '#c9b58d', strokeWidth: '34', strokeLinecap: 'round', opacity: '.9' }),
        h('path', { d: 'M-20 470 Q120 390 210 360 Q330 322 480 300', fill: 'none', stroke: '#fffdf6', strokeWidth: '3', strokeDasharray: '10 12', className: 'tg-road-line' }),
        // 远山
        h('path', { d: 'M0 300 L80 210 L150 290 L230 220 L310 300 L390 230 L460 300Z', fill: '#a9c994', opacity: '.6' }),
        // 路牌
        h('g', { transform: 'translate(340 238)' },
          h('path', { d: 'M24 100 v-74', stroke: '#8d6c56', strokeWidth: '5' }),
          h('rect', { x: '6', y: '0', width: '78', height: '38', rx: '4', fill: '#fffdf6', stroke: '#c9b89a', strokeWidth: '1.4' }),
          h('path', { d: 'M14 12 h62 M14 20 h38', stroke: '#9aa98c', strokeWidth: '1.4' }),
          h('path', { d: 'M0 30 l12 -8 v16Z', fill: '#d99867' }),
        ),
        // 猪在路上
        h(TgPig, { x: 180, y: 330, scale: 1.1 }),
        // 鸟
        h('g', { className: 'tg-birds', fill: 'none', stroke: '#8b9b84', strokeWidth: '1.2' },
          h('path', { d: 'M250 130 q8 -8 16 0 q8 -8 16 0' }),
          h('path', { d: 'M330 154 q7 -7 14 0 q7 -7 14 0' }),
        ),
        // 目的地小旗
        city ? h('g', { transform: 'translate(60 356)' },
          h('path', { d: 'M0 0 v48', stroke: '#8d6c56', strokeWidth: '3' }),
          h('path', { d: 'M0 2 q32 -12 58 2 q-28 12 -58 2Z', fill: '#d99867', stroke: '#ad7048', strokeWidth: '1.2' }),
        ) : null,
      );
    }

    function TgHot(props) {
      return h('button', {
        type: 'button',
        className: 'tg-hot ' + (props.cls || ''),
        'aria-label': props.label,
        onClick: props.onClick,
      }, h('span', { className: 'tg-hot-tag' }, props.label));
    }

    function TravelGame(props) {
      const { st, act, setToast } = props;
      const tr = st && st.travel && typeof st.travel === 'object' ? st.travel : null;
      const trip = tr && tr.trip ? tr.trip : {};
      const cities = tr && tr.atlas && Array.isArray(tr.atlas.cities) ? tr.atlas.cities : [];
      const catalog = st && st.catalog ? st.catalog : {};
      const inv = st && st.inventory ? st.inventory : {};
      const mode = trip.status === 'away' ? 'away' : trip.status === 'home' ? 'home' : 'idle';
      const [overlay, setOverlay] = React.useState(null);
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
        if (mode === 'away') setSpeech('它出门了，正在路上。');
        else if (mode === 'home') setSpeech('它回来了。行李还摊在地上。');
        else if (!dest) setSpeech('先摊开地图，挑一个地方。');
        else setSpeech('去' + (selectedCity ? selectedCity.name : '那里') + '？点门就出发。');
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [mode, dest]);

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
        if (!dest) { say('地图还没摊开。先去桌上看看。'); setOverlay('map'); return; }
        if (mode !== 'idle') { say(mode === 'away' ? '它还在路上。' : '先把行李里的东西收好。'); return; }
        setBusy(true);
        const r = await act('/travel/pack', {
          dest, slots, via, choice,
          premise: (brief && brief.premise) || '今天出门，看看会遇见什么。',
        });
        setBusy(false);
        if (!r || r.ok === false) {
          say(r && r.reason === 'no-stock' ? '背包里不够了。' : r && r.reason === 'locked' ? '这座城还没开。' : '门没开，再试一次。');
          return;
        }
        setOverlay(null);
        say('门一关，它上路了。');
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
        if (mode === 'idle') void doPack();
        else if (mode === 'home') setOverlay('result');
        else say('它在路上，门先别关。');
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
      const scene = homeScene
        ? h(TgHomeArt, { mode, city: selectedCity || trip.city })
        : h(TgAwayArt, { city: selectedCity || trip.city });

      const hotspots = h(React.Fragment, null,
        h(TgHot, { cls: 'tg-hot-door', label: mode === 'home' ? '门' : '门', onClick: handleDoor }),
        h(TgHot, { cls: 'tg-hot-pig', label: '猪', onClick: () => say(mode === 'away' ? '它还在路上。' : mode === 'home' ? '它累了，但还想出门。' : '它等着你安排这一趟。') }),
        homeScene ? h(TgHot, { cls: 'tg-hot-map', label: '地图', onClick: openMap }) : null,
        homeScene ? h(TgHot, { cls: 'tg-hot-bag', label: '行囊', onClick: mode === 'home' ? () => setOverlay('result') : openBag }) : null,
        homeScene ? h(TgHot, { cls: 'tg-hot-photo', label: '相框', onClick: openAlbum }) : null,
        homeScene ? h(TgHot, { cls: 'tg-hot-passport', label: '护照', onClick: openPassport }) : null,
        homeScene ? h(TgHot, { cls: 'tg-hot-mail', label: '邮箱', onClick: openMail }) : null,
        homeScene ? h(TgHot, { cls: 'tg-hot-clover', label: '三叶草', onClick: () => say('三叶草搖了搖。今天运气不错。') }) : null,
        mode === 'away' ? h(TgHot, {
          cls: 'tg-hot-envelope' + (trip.due ? ' on' : ''),
          label: trip.due ? '拆开信' : '在路上',
          onClick: () => { if (trip.due) void doSettle(); else say('还没到门口。'); },
        }) : null,
      );

      const hud = h('div', { className: 'tg-hud' },
        h('div', { className: 'tg-speech' }, h('i', { className: 'tg-speech-dot' }), speech),
        mode === 'idle' && dest ? h('div', { className: 'tg-choice' },
          h('button', { type: 'button', className: 'tg-choice-tag' + (choice === 'follow' ? ' on' : ''), onClick: () => { setChoice('follow'); say('跟着本地人的脚步。'); } }, '跟着走'),
          h('button', { type: 'button', className: 'tg-choice-tag' + (choice === 'detour' ? ' on' : ''), onClick: () => { setChoice('detour'); say('自己绕一段路。'); } }, '绕路'),
        ) : null,
        mode === 'away' ? h('div', { className: 'tg-count' }, '还有 ' + Math.max(0, Math.ceil(Number(trip.remainMs || 0) / 60000)) + ' 分钟') : null,
        mode === 'home' ? h('div', { className: 'tg-count' }, (trip.photos && trip.photos.length) || 0, ' 张照片') : null,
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
      const bagNode = h('div', { className: 'tg-bag' },
        h('div', { className: 'tg-sheet-title' }, h('b', null, '行囊'), h('small', null, '点食物放进去，点格子拿出来')),
        h('div', { className: 'tg-bag-open' },
          h('div', { className: 'tg-bag-slots' }, [0, 1, 2].map((i) => {
            const k = slots[i];
            return h('button', { key: i, type: 'button', className: 'tg-bag-slot' + (k ? ' filled' : ''), onClick: () => k && toggleSlot(k) },
              k ? h('span', null, (catalog[k] && catalog[k].emoji) || '🍱') : h('span', { className: 'tg-plus' }, '+'),
              h('small', null, k ? (catalog[k] && catalog[k].name) || k : '空'),
            );
          })),
          h('div', { className: 'tg-bag-strap' }),
        ),
        h('div', { className: 'tg-food' }, Object.keys(catalog).filter((k) => Number(inv[k]) > 0).map((k) => {
          const on = slots.includes(k);
          return h('button', { key: k, type: 'button', className: 'tg-food-item' + (on ? ' on' : ''), onClick: () => toggleSlot(k), title: (catalog[k] && catalog[k].name) || k },
            h('span', null, (catalog[k] && catalog[k].emoji) || '🍱'),
            h('small', null, '×' + inv[k]),
          );
        })),
        !Object.keys(catalog).some((k) => Number(inv[k]) > 0) ? h('div', { className: 'tg-empty' }, '行囊空空的。') : null,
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
            h('span', { className: 'tg-postcard-art' }, h(TravelScene, { city: selectedCity || trip.city, card, mode: 'card' })),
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

      return h('div', { className: 'spg-tg tg-mode-' + mode },
        h('div', { className: 'tg-top' },
          h('span', { className: 'tg-seal' }, '旅'),
          h('span', null, mode === 'away' ? '在路上' : mode === 'home' ? '回来了' : '院子里'),
          h('span', { className: 'tg-top-right' }, stamps + ' / 100 · ' + (trip.weather === 'rain' ? '雨' : trip.weather === 'sunset' ? '傍晚' : '晴')),
        ),
        h('div', { className: 'tg-scene' }, scene, hotspots,
          mode === 'home' ? h('div', { className: 'tg-home-stamp' }, '到家') : null,
        ),
        hud,
        overlayNode,
        h(TravelPhotoViewer, {
          photo: photoOpen,
          city: photoOpen ? (cities.find((c) => c.id === photoOpen.cityId) || null) : null,
          onClose: () => setPhotoOpen(null),
        }),
      );
    }
