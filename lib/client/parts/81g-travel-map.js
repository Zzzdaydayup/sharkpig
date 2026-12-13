/* ══════════════════ Travel Map：真经纬度世界地图 + 洲级缩放 ══════════════════ */
// 为什么是组件：地图有缩放、选中、路线三层状态，塞在 TravelGame 里会继续膨胀。
// 坐标来自服务端（travel.atlas.cities[].x/y），和烘焙好的底图共用同一套投影，
// 所以针脚永远落在海岸线的正确位置——客户端不复制任何经纬度数据。
function TravelMap(props) {
  const cities = Array.isArray(props.cities) ? props.cities : [];
  const continents = Array.isArray(props.continents) ? props.continents : [];
  const dest = props.dest || '';
  const via = Array.isArray(props.via) ? props.via : [];
  const [zoomKey, setZoomKey] = React.useState(props.defaultZoom || '');
  const [sel, setSel] = React.useState(dest || '');
  const [peek, setPeek] = React.useState('');

  const selCity = cities.find((c) => c.id === sel) || null;
  const shown = zoomKey ? cities.filter((c) => c.continent === zoomKey) : cities;

  // 世界视图按格子聚合：一个格子里超过 3 座城就折叠成一个带数字的点。
  // 不然欧洲/东亚那一片会糊成一团——这是地图类 UI 的标准做法。
  const clusters = React.useMemo(() => {
    if (zoomKey) return null;
    const cellX = 0.045;
    const cellY = 0.06;
    const groups = new Map();
    for (const c of cities) {
      const key = Math.floor(c.x / cellX) + ':' + Math.floor(c.y / cellY);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(c);
    }
    const out = [];
    for (const [key, list] of groups) {
      if (list.length > 3) {
        const x = list.reduce((s, c) => s + c.x, 0) / list.length;
        const y = list.reduce((s, c) => s + c.y, 0) / list.length;
        const tally = {};
        for (const c of list) tally[c.continent] = (tally[c.continent] || 0) + 1;
        const top = Object.keys(tally).sort((a, b) => tally[b] - tally[a])[0];
        out.push({ id: 'cluster-' + key, x, y, n: list.length, continent: top, cities: list });
      } else {
        for (const c of list) out.push({ id: c.id, x: c.x, y: c.y, city: c });
      }
    }
    return out;
  }, [cities, zoomKey]);

  // 缩放：把该洲的城市包围盒放到画面中心（transform-origin 0 0，用百分比位移）
  const view = (() => {
    if (!zoomKey || !shown.length) return { s: 1, tx: 0, ty: 0 };
    let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
    for (const c of shown) {
      x0 = Math.min(x0, c.x); x1 = Math.max(x1, c.x);
      y0 = Math.min(y0, c.y); y1 = Math.max(y1, c.y);
    }
    const w = Math.max(0.04, x1 - x0);
    const h = Math.max(0.04, y1 - y0);
    const s = Math.max(1, Math.min(3.4, 0.86 / Math.max(w, h)));
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    return { s, tx: (0.5 - cx * s) * 100, ty: (0.5 - cy * s) * 100 };
  })();

  const pinClass = (c) => {
    let cls = 'tgm-pin';
    if (c.locked) cls += ' locked';
    if (c.deep) cls += ' deep';
    if (c.id === dest) cls += ' dest';
    if (via.indexOf(c.id) >= 0) cls += ' via';
    if (c.id === sel) cls += ' sel';
    if (c.stamp) cls += ' stamp';
    return cls;
  };

  return h('div', { className: 'tgm' },
    h('div', { className: 'tgm-head' },
      h('b', { className: 'tgm-title' }, '🗺️ 世界地图'),
      h('div', { className: 'tgm-chips' },
        h('button', {
          type: 'button',
          className: 'tgm-chip' + (zoomKey ? '' : ' on'),
          onClick: () => setZoomKey(''),
        }, '全世界'),
        continents.map((c) => h('button', {
          key: c.key,
          type: 'button',
          className: 'tgm-chip' + (zoomKey === c.key ? ' on' : ''),
          onClick: () => setZoomKey(zoomKey === c.key ? '' : c.key),
        }, c.label + ' ' + c.stamps + '/' + c.total)),
      ),
    ),
    h('div', { className: 'tgm-stage' },
      h('div', {
        className: 'tgm-inner',
        style: { transform: 'translate(' + view.tx + '%,' + view.ty + '%) scale(' + view.s + ')', '--tgm-inv': Math.max(0.6, 1 / view.s).toFixed(3) },
      },
        h('img', { className: 'tgm-img', src: API + '/travel/art/map-world.jpg?v=2', alt: '', draggable: false }),
        // 路线：经由 → 目的地，虚线
        h('svg', { className: 'tgm-route', viewBox: '0 0 100 100', preserveAspectRatio: 'none', 'aria-hidden': 'true' },
          (() => {
            const pts = (via.length ? via : []).map((id) => cities.find((c) => c.id === id)).filter(Boolean);
            const last = cities.find((c) => c.id === (dest || sel));
            if (!last) return null;
            const seq = pts.concat([last]);
            if (seq.length < 2) return null;
            const d = seq.map((c, i) => (i ? 'L' : 'M') + (c.x * 100).toFixed(2) + ' ' + (c.y * 100).toFixed(2)).join(' ');
            return h('path', { d, className: 'tgm-route-line' });
          })(),
        ),
        clusters
          ? clusters.map((k) => (k.city
            ? h('button', {
                key: k.id,
                type: 'button',
                className: pinClass(k.city),
                style: { left: (k.x * 100) + '%', top: (k.y * 100) + '%' },
                title: k.city.name,
                onMouseEnter: () => setPeek(k.city.id),
                onMouseLeave: () => setPeek(''),
                onClick: () => setSel(k.city.id),
              }, peek === k.city.id || k.city.id === sel ? h('span', { className: 'tgm-pin-name' }, k.city.name) : null)
            : h('button', {
                key: k.id,
                type: 'button',
                className: 'tgm-cluster',
                style: { left: (k.x * 100) + '%', top: (k.y * 100) + '%' },
                title: k.n + ' 座城市（点一下放大）',
                onClick: () => setZoomKey(k.continent || ''),
              }, String(k.n))))
          : cities.map((c) => h('button', {
              key: c.id,
              type: 'button',
              className: pinClass(c),
              style: { left: (c.x * 100) + '%', top: (c.y * 100) + '%' },
              title: c.name + (c.locked ? '（未解锁）' : ''),
              onMouseEnter: () => setPeek(c.id),
              onMouseLeave: () => setPeek(''),
              onClick: () => setSel(c.id),
            },
              peek === c.id || c.id === sel ? h('span', { className: 'tgm-pin-name' }, c.name) : null,
            )),
      ),
      h('div', { className: 'tgm-compass', 'aria-hidden': 'true' }, 'N'),
      h('div', { className: 'tgm-legend', 'aria-hidden': 'true' },
        h('i', { className: 'tgm-dot' }), '城市',
        h('i', { className: 'tgm-dot deep' }), '深度',
        h('i', { className: 'tgm-dot stamp' }), '去过',
        h('i', { className: 'tgm-dot locked' }), '未解锁',
      ),
    ),
    h('div', { className: 'tgm-foot' },
      selCity
        ? h(React.Fragment, null,
            h('div', { className: 'tgm-info' },
              h('b', null, selCity.name),
              h('small', null, (selCity.country || '') + ' · ' + (selCity.deep ? '深度城市' : '标准城市') + (selCity.locked ? ' · 还没解锁' : '') + ' · ' + selCity.cards + '/' + selCity.total + ' 张卡'),
            ),
            h('div', { className: 'tgm-actions' },
              h('button', {
                type: 'button',
                className: 'tg-tag primary',
                disabled: !!selCity.locked,
                onClick: () => props.onPick && props.onPick(selCity),
              }, selCity.locked ? '还没解锁' : '去这里'),
              selCity.deep ? h('button', {
                type: 'button',
                className: 'tg-tag',
                onClick: () => props.onVia && props.onVia(selCity),
              }, via.indexOf(selCity.id) >= 0 ? '取消经由' : '经由') : null,
              h('button', { type: 'button', className: 'tg-tag', onClick: () => props.onClose && props.onClose() }, '合上地图'),
            ))
        : h('div', { className: 'tgm-info' },
            h('b', null, '点亮的地方都去过了'),
            h('small', null, '点一座城看详情；点上面的洲可以放大。'),
          ),
      !selCity ? h('button', { type: 'button', className: 'tg-tag', onClick: () => props.onClose && props.onClose() }, '合上地图') : null,
    ),
  );
}
