
    /* ───────────────────────── Travel V2 小部件（路线/事件/照片/经由） ───────────────────────── */
    // 这些函数只读快照，不写状态；TravelPage 负责 act()。

    const V2_EVENT_META = {
      depart: { mark: '●', label: '出发' },
      leg: { mark: '·', label: '在路上' },
      shortcut: { mark: '↗', label: '近道' },
      encounter: { mark: '✦', label: '遇见' },
      rest: { mark: '○', label: '休息' },
      camp: { mark: '△', label: '野宿' },
      photo: { mark: '▣', label: '照片' },
      arrive: { mark: '◎', label: '到达' },
    };

    const V2_RARITY = {
      normal: { label: '普通', cls: 'normal' },
      tools: { label: '道具', cls: 'tools' },
      unique: { label: '唯一', cls: 'unique' },
    };
    const V2_RARITY_BY_VAL = { 1: 'normal', 2: 'tools', 3: 'unique' };

    function v2City(cities, id) {
      return (Array.isArray(cities) ? cities : []).find((c) => c && c.id === id) || null;
    }

    function TravelRouteStrip(props) {
      const route = props && props.route;
      const names = route && Array.isArray(route.names) ? route.names : [];
      const compact = !!(props && props.compact);
      if (!names.length) {
        return h('div', { className: 'spg-v2-route empty' }, h('span', null, '路线正在铺开'));
      }
      return h('div', { className: 'spg-v2-route' + (compact ? ' compact' : '') },
        names.map((name, i) => h(React.Fragment, { key: i },
          i ? h('i', { className: 'spg-v2-route-arrow' }, '›') : null,
          h('span', { className: 'spg-v2-route-node' + (i === 0 ? ' home' : '') + (i === names.length - 1 ? ' dest' : '') }, name),
        )),
        route && route.distance ? h('em', { className: 'spg-v2-route-distance' }, route.distance + ' 里') : null,
      );
    }

    function TravelEventLog(props) {
      const events = (props && Array.isArray(props.events)) ? props.events : [];
      if (!events.length) {
        return h('div', { className: 'spg-v2-empty' }, '这一趟还没留下脚印。');
      }
      return h('div', { className: 'spg-v2-timeline' }, events.map((ev, i) => {
        const meta = V2_EVENT_META[ev.code] || { mark: '·', label: ev.code || '路上' };
        const rare = ev.code === 'photo' && ev.val ? (V2_RARITY[V2_RARITY_BY_VAL[ev.val]] || V2_RARITY.normal) : null;
        return h('div', { key: (ev.t || 0) + '-' + i, className: 'spg-v2-ev ' + (ev.code || '') },
          h('span', { className: 'spg-v2-ev-mark' }, meta.mark),
          h('div', { className: 'spg-v2-ev-body' },
            h('div', { className: 'spg-v2-ev-head' },
              h('b', null, ev.label || meta.label),
              h('small', null, '+' + Math.max(0, Math.round(Number(ev.t) || 0)) + ' 分'),
            ),
            ev.detail ? h('p', null, ev.detail) : null,
            rare ? h('span', { className: 'spg-v2-rarity ' + rare.cls }, rare.label + '照片') : null,
          ),
        );
      }));
    }

    function TravelPhotoCard(props) {
      const { photo, city, onClick } = props || {};
      if (!photo) return null;
      const rare = V2_RARITY[photo.rarity] || V2_RARITY.normal;
      return h('button', {
        type: 'button',
        className: 'spg-v2-photo ' + rare.cls,
        onClick: onClick || undefined,
        title: (photo.title || '旅行照片') + ' · ' + rare.label,
      },
        h('span', { className: 'spg-v2-photo-art' }, h(TgCityPhoto, { city, photo })),
        h('span', { className: 'spg-v2-photo-tape' }),
        h('span', { className: 'spg-v2-photo-meta' },
          h('b', null, photo.title || (city && city.name) || '旅行照片'),
          h('small', null, (city && city.name ? city.name : '') + ' · ' + rare.label),
        ),
      );
    }

    function TravelPhotoGrid(props) {
      const { photos, cities, onOpen } = props || {};
      const list = Array.isArray(photos) ? photos : [];
      if (!list.length) {
        // 空相册用一张「贴纸感空白相册页」做底，中间留白正好放字；不再用 CSS 拼假相框。
        return h('div', { className: 'spg-v2-album-empty tg-album-empty' },
          h('img', { className: 'tg-empty-art', src: API + '/travel/art/album-empty.jpg?v=1', alt: '', draggable: false }),
          h('div', { className: 'tg-empty-body' },
            h('b', null, '照片墙还是空的'),
            h('p', null, '出门回来，照片会落在这一页。'),
            props && typeof props.onPlan === 'function'
              ? h('button', { type: 'button', className: 'tg-tag primary', onClick: props.onPlan }, '去看看地图')
              : null,
          ),
        );
      }
      return h('div', { className: 'spg-v2-photo-grid' },
        list.map((p, i) => h(TravelPhotoCard, {
          key: p.id || i,
          photo: p,
          city: v2City(cities, p.cityId),
          onClick: () => { if (onOpen) onOpen(p); },
        })),
      );
    }

    function TravelViaPicker(props) {
      const { cities, via, dest, onChange } = props || {};
      const deep = (Array.isArray(cities) ? cities : []).filter((c) => c && c.deep && !c.locked && c.id !== dest);
      const selected = Array.isArray(via) ? via : [];
      return h('div', { className: 'spg-v2-via' },
        h('div', { className: 'spg-v2-via-head' },
          h('b', null, '经由'),
          h('small', null, selected.length + ' / 2 · 可选深度城市绕路'),
        ),
        h('div', { className: 'spg-v2-via-row' }, deep.map((c) => {
          const on = selected.includes(c.id);
          return h('button', {
            key: c.id,
            type: 'button',
            className: 'spg-v2-via-chip' + (on ? ' on' : ''),
            onClick: () => {
              if (!on && selected.length >= 2) return;
              const next = on ? selected.filter((x) => x !== c.id) : [...selected, c.id];
              if (onChange) onChange(next);
            },
          }, c.name);
        })),
      );
    }

    function TravelPhotoViewer(props) {
      const { photo, city, onClose } = props || {};
      if (!photo) return null;
      const rare = V2_RARITY[photo.rarity] || V2_RARITY.normal;
      return h('div', { className: 'spg-v2-photo-mask', onClick: (e) => { if (e.target === e.currentTarget && onClose) onClose(); } },
        h('div', { className: 'spg-v2-photo-view' },
          h('button', { type: 'button', className: 'spg-v2-photo-close', onClick: onClose }, '×'),
          h('div', { className: 'spg-v2-photo-view-art' }, h(TgCityPhoto, { city, photo })),
          h('div', { className: 'spg-v2-photo-view-info' },
            h('span', { className: 'spg-v2-rarity ' + rare.cls }, rare.label),
            h('b', null, photo.title || (city && city.name) || '旅行照片'),
            h('small', null, (city && city.name ? city.name : '') + (photo.at ? ' · ' + new Date(photo.at).toLocaleDateString('zh-CN') : '')),
            photo.line ? h('p', null, photo.line) : null,
          ),
        ),
      );
    }
