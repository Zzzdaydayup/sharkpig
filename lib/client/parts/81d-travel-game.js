
    /* ───────────────────────── Travel Game：可交互庭院 / 旅途 / 归来 ───────────────────────── */
    // 场景本身就是导航：门=出发，地图=选目的地，行囊=装饭，相框=相册，
    // 护照=盖章，邮箱=行程，猪=说话。没有页签、没有下拉框。

    function TgHot(props) {
      // 指针事件全部交给 canvas（81f 的 tgHitTest）——DOM 热区只保留两个职责：
      // 1) 给标签一个挂点；2) 让键盘 Tab 能聚焦并显示名字。
      // pointer-events:none 是关键：它再也不会挡住 canvas 的点击，也不会因为
      // 标签在光标下方反复进出而产生「气泡一直闪」。
      return h('button', {
        type: 'button',
        className: 'tg-hot ' + (props.cls || '') + (props.on ? ' on' : ''),
        'data-tg-hot': props.id || '',
        'aria-label': props.label,
        tabIndex: 0,
        style: { '--tg-x': props.x + '%', '--tg-y': props.y + '%', width: props.w + '%', height: props.h + '%' },
        onClick: (ev) => { ev.preventDefault(); if (props.onClick) props.onClick(ev); },
        onKeyDown: (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); if (props.onClick) props.onClick(ev); } },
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
      // 多日旅程分两段：前 35% 在路上（火车），之后算到达（用该城照片当底图在玩）。
      // 整趟都显示火车会让玩家以为它一直在路上没到。
      const planMs = Number(trip.planMs) || 0;
      const elapsedMs = Math.max(0, planMs - (Number(trip.remainMs) || 0));
      const awayPhase = mode !== 'away' ? '' : (planMs > 0 && elapsedMs >= planMs * 0.35 ? 'staying' : 'traveling');
      const cityPhoto = awayPhase === 'staying' && trip.city && trip.city.id ? API + '/travel/photo/' + trip.city.id + '.jpg' : '';
      const [overlay, setOverlay] = React.useState(null);
      const [place, setPlace] = React.useState(mode === 'home' ? 'room' : 'yard');
      const [curtain, setCurtain] = React.useState('');
      const [dest, setDest] = React.useState(trip.dest || '');
      const [via, setVia] = React.useState(Array.isArray(trip.via) ? trip.via : []);
      const [slots, setSlots] = React.useState(Array.isArray(trip.slots) ? trip.slots : []);
      const [choice, setChoice] = React.useState(trip.choice || 'follow');
      const [brief, setBrief] = React.useState(null);
      const [speech, setSpeech] = React.useState('点一点院子里的东西。');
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
        // 面板内的对话只显示在 HUD 里。原来的 setToast 会把它弹到屏幕底部（离面板很远，
        // 玩家正在看面板时根本注意不到），所以这里不再往外转发。
      };

      React.useEffect(() => {
        if (mode === 'home') setPlace('room');
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [mode]);

      React.useEffect(() => {
        if (mode === 'away') {
          const segs = Array.isArray(trip.segments) ? trip.segments : [];
          const last = segs.length ? segs[segs.length - 1] : null;
          const staying = awayPhase === 'staying';
          setSpeech(staying
            ? (last && last.text ? last.text : '它在' + ((trip.city && trip.city.name) || '那边') + '玩，还没想回来。')
            : '它出门了，正在路上。');
        }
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
          const why = r && r.reason;
          say(why === 'no-stock' ? '背包里不够了。'
            : why === 'locked' ? '这座城还没开。'
              : why === 'resting' ? '它还在休息，别急着赶它出门。'
                : why === 'card-pending' ? '上一趟的卡还没收。'
                  : why === 'bad-via' ? '经由里有一座去不了。'
                    : why === 'too-many-slots' ? '行囊塞不下了。'
                      : '门没开，再试一次。');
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
        if (!r || r.ok === false) { say(r && r.reason === 'too-early' ? '信还没到，它还在路上。' : '再等等。'); return; }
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
        if (!r || r.ok === false) {
          const why = r && r.reason;
          say(why === 'already-collected' ? '已经收进护照了。' : why === 'not-read' ? '先读一读这张卡，再盖章。' : '现在收不了。');
          return;
        }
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
      // 模型文案：只在玩家真的打开时才调；服务端自己判断"已经换过/不需要"，重复调用是空转。
      React.useEffect(() => {
        if (mode !== 'away') return;
        if (trip.origin !== 'self' || !trip.note || trip.noteSource === 'model') return;
        Promise.resolve(act('/travel/note', { kind: 'wander' })).catch(() => { /* 模板兜底 */ });
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [mode, trip.origin, trip.noteSource]);
      const doDayChoice = async (kind) => {
        const r = await act('/travel/choice', { kind });
        if (r && r.ok === false && r.reason === 'no-food') { say('背包里没有能寄的东西。'); return; }
        say(kind === 'stay' ? '那就再多待一天。' : kind === 'shortcut' ? '抄近道，早点回来。' : '给它寄点吃的。');
      };
      const doAckFail = async () => {
        await act('/travel/ack', {});
        setOverlay(null);
        say('下次多带点吃的。');
      };
      const enrichNote = (kind) => {
        // act 会自己刷新快照；失败就算了——模板文案已经在界面上，不能因为模型挂了空着。
        Promise.resolve(act('/travel/note', { kind })).catch(() => { /* 模板兜底 */ });
      };
      const openMail = () => {
        setOverlay('journal');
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
      // 槽位上限跟旅行层级走（T1=3 / T2=4 / T3=4 / T4=5），且**同一种食物可以带多份**——
      // core 是按"份数"算 hungry 的，之前 UI 做成"同种 toggle + 固定 3 格"，
      // 高难度玩家永远少带 1–2 份，白白提高失败率。
      const travelTier = Number(
        (tr && tr.passport && tr.passport.tier && (tr.passport.tier.tier || tr.passport.tier)) || 1,
      );
      const slotCap = travelTier >= 4 ? 5 : travelTier >= 2 ? 4 : 3;
      const addSlot = (key) => {
        setSlots((old) => {
          if (old.length >= slotCap) { say('行囊只有 ' + slotCap + ' 格。'); return old; }
          return [...old, key];
        });
      };
      const removeSlotAt = (i) => setSlots((old) => old.filter((_, idx) => idx !== i));
      // 地图组件自己维护选中态，点「去这里/经由」时把城市对象传进来。
      // 以前这里读的是 picked（地图重构后再没有人写它），所以选城永远无效、也出不了门。
      const chooseDest = (city) => {
        const c = city && city.id ? city : cities.find((x) => x.id === picked);
        if (!c) { say('先在地图上点一座城。'); return; }
        if (c.locked) { say('这座城还没解锁。'); return; }
        setDest(c.id);
        setVia((old) => old.filter((x) => x !== c.id));
        setOverlay(null);
        setPicked('');
        say('去' + c.name + '。点门出发。');
      };
      const addVia = (city) => {
        const c = city && city.id ? city : cities.find((x) => x.id === picked);
        if (!c) { say('先在地图上点一座城。'); return; }
        if (!c.deep) { say('只有深度城市能当经由。'); return; }
        if (c.locked) { say('这座城还没解锁。'); return; }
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
        // 没到点就没有这枚热区：可点的东西必须真的能改变状态，不能只弹一句'还没到'。
        // 信封是「状态指示器」，不是装饰物：它一直可点。
        // 没到点时点它，只解释「为什么现在还不能拆」；到点就直接打开结算。
        // 提示走面板内气泡（say），不会再弹到屏幕底部。
        // 信封是火车桌上的那封：只有"在路上"才有它。
        // 到达之后（城市场景）用 HUD 的「拆信」按钮，不去凭空画一个不存在的物件。
        if (awayPhase !== 'staying') {
          hotList.push({
            id: 'envelope',
            label: trip.due ? '拆开信' : '还在路上',
            onClick: () => { if (trip.due) void doSettle(); else say('它还在路上，信还没到。'); },
          });
        }
      }
      hotList.push({ id: 'shark', label: '鲨猪', onClick: () => say(mode === 'home' ? '它累了，但还想出门。' : mode === 'away' ? (awayPhase === 'staying' ? '它说这里比家里热闹。' : '它看着窗外。') : '它等着你安排这一趟。') });

      const scenePlace = !homeScene ? (awayPhase === 'staying' ? 'city' : 'train') : place;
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
          h('div', { className: 'tg-speech' }, h('i', { className: 'tg-speech-dot' }), (mode === 'away' && trip.origin === 'self' && trip.note) ? '便条：' + trip.note : speech),
          // 出门期间**不显示归期**：只给"第几天"。等它自己回来才是惊喜。
          mode === 'away' ? h('div', { className: 'tg-count' }, '出门第 ' + (Number(trip.day) || 1) + ' 天') : null,
          mode === 'home' ? h('div', { className: 'tg-count' }, (trip.photos && trip.photos.length) || 0, ' 张照片') : null,
        ),
        mode === 'away' && trip.pending ? h('div', { className: 'tg-line tg-day-row' },
          h('div', { className: 'tg-day-q' }, '第 ' + (trip.pending.day || 1) + ' 天，它停下来问你：'),
          h('div', { className: 'tg-choice' },
            h('button', { type: 'button', className: 'tg-choice-tag', onClick: () => doDayChoice('stay') }, '多留一天'),
            h('button', { type: 'button', className: 'tg-choice-tag', onClick: () => doDayChoice('shortcut') }, '抄近道'),
            h('button', { type: 'button', className: 'tg-choice-tag', onClick: () => doDayChoice('feed') }, '寄点吃的'),
          ),
        ) : null,
        h('div', { className: 'tg-line' },
          h('div', { className: 'tg-tools' },
            h('button', { type: 'button', className: 'tg-tool', onClick: openMail }, '📜 行程'),
            mode === 'away' && trip.mid ? h('button', { type: 'button', className: 'tg-tool', onClick: () => { setOverlay('mid'); enrichNote('mid'); say('它寄回来一张。'); } }, '💌 明信片') : null,
            mode === 'away' && awayPhase === 'staying' && trip.due
              ? h('button', { type: 'button', className: 'tg-tool tg-tool-mail', onClick: () => { void doSettle(); } }, '📮 拆信')
              : null,
            mode !== 'away' && trip.failed ? h('button', { type: 'button', className: 'tg-tool tg-tool-fail', onClick: () => { setOverlay('result'); enrichNote('fail'); } }, '💌 它没走完') : null,
            mode === 'away' && trip.origin === 'self' ? h('div', { className: 'tg-count tg-self' }, '它自己走的') : null,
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

      /* ---------- 覆盖层：地图（真经纬度 + 洲级缩放） ---------- */
      const mapNode = h(TravelMap, {
        cities,
        continents: (tr && tr.atlas && tr.atlas.continents) || [],
        dest,
        via,
        onPick: chooseDest,
        onVia: addVia,
        onClose: () => setOverlay(null),
      });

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
          h('div', { className: 'tg-bag-slots' }, Array.from({ length: slotCap }).map((_, i) => {
            const k = slots[i];
            return h('button', { key: i, type: 'button', className: 'tg-bag-slot' + (k ? ' filled' : ''), onClick: () => k && removeSlotAt(i) },
              k ? h('span', null, metaOf(k).emoji || '🍱') : h('span', { className: 'tg-plus' }, '+'),
              h('small', null, k ? metaOf(k).name || k : '空'),
            );
          })),
          h('div', { className: 'tg-bag-strap' }),
        ),
        h('div', { className: 'tg-food' }, bagItems.map((it) => {
          const on = slots.indexOf(it.key) >= 0;
          // 同种可以带多份：显示已装几份
          return h('button', { key: it.key, type: 'button', className: 'tg-food-item' + (on ? ' on' : ''), onClick: () => addSlot(it.key), title: metaOf(it.key).name || it.key },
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
        h(TravelPhotoGrid, { photos: album.photos || [], cities, onOpen: (p) => setPhotoOpen(p), onPlan: () => setOverlay('map') }),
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
        // 失败归来：没有卡，也没有照片，只有一段"为什么没走完"。以前这里会渲染成空面板。
        if (!card && trip.failed) {
          const cityName = (trip.city && trip.city.name) || '那边';
          return h('div', { className: 'tg-result tg-result-fail' },
            h('div', { className: 'tg-sheet-title' }, h('b', null, '它半路回来了'), h('small', null, cityName)),
            h('div', { className: 'tg-fail-note' }, trip.journal || '它在半路上把干粮吃完了。'),
            h('div', { className: 'tg-result-actions' },
              h('button', { type: 'button', className: 'tg-tag primary', onClick: doAckFail }, '知道了'),
            ),
          );
        }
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
            h('button', { type: 'button', className: 'tg-tag primary', disabled: !trip.readAt && !trip.collectedAt, onClick: doCollect }, trip.collectedAt ? '✓ 已盖章' : trip.readAt ? '盖进护照' : '先读卡'),
          ),
        );
      })();

      const segList = Array.isArray(trip.segments) && trip.segments.length ? trip.segments : (trip.mid ? [trip.mid] : []);
      const midNode = segList.length ? h('div', { className: 'tg-mid' },
        h('div', { className: 'tg-sheet-title' }, h('b', null, '它寄回来的'), h('small', null, '一天一张，不写归期')),
        h('div', { className: 'tg-mid-stack' }, segList.map((seg, i) => h('div', { key: i, className: 'tg-mid-card' },
          h('div', { className: 'tg-mid-body' },
            h('small', null, '第 ' + (Number(seg.day) || i + 1) + ' 天'),
            h('p', null, seg.text),
          ),
        ))),
        h('div', { className: 'tg-mid-foot' }, h('small', null, '它没写什么时候回来。')),
      ) : h('div', { className: 'tg-mid' }, h('div', { className: 'tg-mid-empty' }, h('b', null, '还没有信'), h('small', null, '它走到一半才会寄。')));
      const overlayNode = !overlay ? null : h('div', { className: 'tg-overlay', onClick: (e) => { if (e.target === e.currentTarget) setOverlay(null); } },
        h('div', { className: 'tg-sheet tg-sheet-' + overlay },
          h('button', { type: 'button', className: 'tg-close', onClick: () => setOverlay(null) }, '×'),
          overlay === 'map' ? mapNode
            : overlay === 'bag' ? bagNode
              : overlay === 'album' ? albumNode
                : overlay === 'passport' ? passportNode
                  : overlay === 'journal' ? journalNode
                    : overlay === 'result' ? resultNode
                      : overlay === 'mid' ? midNode : null,
        ));

      return h('div', { className: 'spg-tg tg-mode-' + mode + ' tg-place-' + place },
        h('div', { className: 'tg-top' },
          h('span', { className: 'tg-seal' }, '旅'),
          h('span', null, mode === 'away'
            ? (awayPhase === 'staying' ? ('在' + ((trip.city && trip.city.name) || '外面')) : '在路上')
            : mode === 'home' ? '回来了' : place === 'room' ? '小屋里' : '院子里'),
          h('span', { className: 'tg-top-right' }, stamps + ' / 100 · ' + (trip.weather === 'rain' ? '雨' : trip.weather === 'sunset' ? '傍晚' : '晴')),
        ),
        h('div', { className: 'tg-scene', key: mode === 'away' ? 'away' : place },
          h(TgStage, { place: scenePlace, cityPhoto, hover, apples: gardenRipe, active: hotList.map((x) => x.id), onHot: setHover, onActivate: activate }, hotspots),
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
