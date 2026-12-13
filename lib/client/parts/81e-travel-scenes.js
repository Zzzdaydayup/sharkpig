/* ══════════════════ Travel 照片：100 城各自的插画 / 程序化兜底 ══════════════════ */
// 场景本身已改由 81f 的 Canvas 舞台渲染（预渲染底图 + 分层 + 粒子）。
// 这里只保留「照片」这一种产物：相册缩略图、明信片、大图查看都用它。
/**
 * 城市照片：优先加载 assets/travel/photos/<cityId>.jpg（每城一张专属插画）。
 * 加载失败（老存档、新城市、离线）回退到下面那套按大洲调色的程序化小图——
 * 照片墙永远不会有破图。
 */
function TgCityPhoto(props) {
  const city = (props && props.city) || {};
  const [broken, setBroken] = React.useState(false);
  const id = typeof city.id === 'string' ? city.id : '';
  if (id && !broken) {
    return h('img', {
      className: 'tg-city-photo',
      src: API + '/travel/photo/' + id + '.jpg?v=1',
      alt: '',
      loading: 'lazy',
      draggable: false,
      onError: () => setBroken(true),
    });
  }
  return h(TgCityPhotoSvg, props);
}

function TgCityPhotoSvg(props) {
      const city = props && props.city ? props.city : {};
      const photo = props && props.photo ? props.photo : {};
      const continent = city.continent || 'asia';
      const palettes = {
        asia: { sky: '#f6efd9', hill: '#c7dca9', deep: '#8fb175', water: '#b8dcd4', accent: '#d99867', dark: '#5f7356' },
        europe: { sky: '#edf4ee', hill: '#bdd4bd', deep: '#89a98e', water: '#b7d6d8', accent: '#c98f6a', dark: '#5b6d63' },
        africa: { sky: '#f7edd7', hill: '#dbc38d', deep: '#b99a61', water: '#c9d6b2', accent: '#c97d4e', dark: '#756044' },
        'north-america': { sky: '#eef5ed', hill: '#b9d0b1', deep: '#829d78', water: '#b4d0d0', accent: '#b3774e', dark: '#52634f' },
        'south-america': { sky: '#eef7ea', hill: '#a9c98c', deep: '#789b68', water: '#a9d0c9', accent: '#d99867', dark: '#4f6650' },
        oceania: { sky: '#eff8f2', hill: '#b7d7c0', deep: '#83ab8f', water: '#a9d6d9', accent: '#d99867', dark: '#4f6a5d' },
      };
      const p = palettes[continent] || palettes.asia;
      const variant = (photo.sceneKey || '').indexOf('water') >= 0 ? 'water'
        : (photo.sceneKey || '').indexOf('mountain') >= 0 ? 'mountain'
          : (photo.sceneKey || '').indexOf('temple') >= 0 ? 'temple'
            : (String(city.id || '').length % 3 === 0 ? 'water' : String(city.id || '').length % 3 === 1 ? 'mountain' : 'street');
      return h('svg', { className: 'tg-city-photo', viewBox: '0 0 240 150', preserveAspectRatio: 'xMidYMid slice', 'aria-hidden': 'true' },
        h('rect', { width: '240', height: '150', fill: p.sky }),
        h('circle', { cx: '190', cy: '34', r: '18', fill: '#f3d79a', opacity: '.8' }),
        h('ellipse', { cx: '68', cy: '34', rx: '24', ry: '7', fill: '#fffdf6', opacity: '.8' }),
        h('ellipse', { cx: '82', cy: '31', rx: '14', ry: '9', fill: '#fffdf6', opacity: '.8' }),
        h('path', { d: 'M0 92 Q62 58 122 84 T240 76 V150 H0Z', fill: p.hill }),
        h('path', { d: 'M0 112 Q80 88 152 106 T240 98 V150 H0Z', fill: p.deep, opacity: '.85' }),
        variant === 'water' ? h('g', null,
          h('path', { d: 'M0 118 H240 V150 H0Z', fill: p.water }),
          h('path', { d: 'M0 122 q30 3 60 0 t60 0 t60 0 t60 0', fill: 'none', stroke: '#f4fbf6', strokeWidth: '1.2', opacity: '.8' }),
          h('path', { d: 'M0 136 q34 4 68 0 t68 0 t68 0', fill: 'none', stroke: '#f4fbf6', strokeWidth: '1', opacity: '.55' }),
          h('path', { d: 'M174 104 l22 0 l8 18 l-38 0Z', fill: p.accent, stroke: p.dark, strokeWidth: '1' }),
          h('path', { d: 'M196 104 v-12 l14 10Z', fill: '#fffdf6', stroke: p.dark, strokeWidth: '1' }),
        ) : variant === 'mountain' ? h('g', null,
          h('path', { d: 'M0 110 L44 58 L82 94 L120 48 L166 102 L206 70 L240 104 V150 H0Z', fill: p.deep, opacity: '.8' }),
          h('path', { d: 'M44 58 L52 82 L36 82Z M120 48 L130 78 L108 78Z M206 70 L214 90 L196 90Z', fill: '#fffdf6', opacity: '.75' }),
          h('path', { d: 'M0 124 Q60 112 118 126 T240 120 V150 H0Z', fill: p.hill }),
          h('path', { d: 'M102 150 Q106 128 120 126 Q134 128 138 150Z', fill: '#d8c8a4' }),
        ) : variant === 'temple' ? h('g', null,
          h('path', { d: 'M0 112 H240 V150 H0Z', fill: p.hill }),
          h('path', { d: 'M78 112 L120 70 L162 112Z', fill: p.accent, stroke: p.dark, strokeWidth: '1' }),
          h('path', { d: 'M92 112 L120 82 L148 112Z', fill: '#f8ead6', stroke: p.dark, strokeWidth: '1' }),
          h('rect', { x: '108', y: '104', width: '24', height: '34', fill: '#a97e5a', stroke: p.dark, strokeWidth: '1' }),
          h('path', { d: 'M0 126 Q60 118 120 128 T240 122 V150 H0Z', fill: p.deep, opacity: '.75' }),
          h('circle', { cx: '54', cy: '108', r: '10', fill: p.hill }),
          h('path', { d: 'M54 118 v14', stroke: p.dark, strokeWidth: '2' }),
        ) : h('g', null,
          h('path', { d: 'M0 116 H240 V150 H0Z', fill: p.hill }),
          [24, 46, 68, 92, 118, 146, 172, 198].map((x, i) => h('g', { key: x },
            h('rect', { x: x, y: 98 - (i % 3) * 10, width: '12', height: 40, fill: i % 2 ? p.accent : p.water, stroke: p.dark, strokeWidth: '.8', opacity: '.9' }),
            h('path', { d: 'M' + (x + 2) + ' ' + (108 - (i % 3) * 10) + ' h8 M' + (x + 2) + ' ' + (116 - (i % 3) * 10) + ' h8', stroke: '#fffdf6', strokeWidth: '.8', opacity: '.65' }),
          )),
          h('path', { d: 'M0 128 Q60 118 120 128 T240 124 V150 H0Z', fill: p.deep }),
          h('path', { d: 'M110 150 q10 -26 30 -26 q20 0 30 26Z', fill: '#e3d6b7' }),
        ),
        // 前景草/树
        variant !== 'water' ? h('g', { fill: p.dark, opacity: '.65' },
          h('path', { d: 'M14 150 q4 -24 -2 -34 M22 150 q8 -18 2 -28 M32 150 q-2 -16 8 -24' }),
          h('path', { d: 'M214 150 q4 -22 -2 -32 M222 150 q8 -16 2 -26' }),
        ) : null,
        h('path', { d: 'M0 146 H240', stroke: '#fffdf6', strokeWidth: '2', opacity: '.4' }),
      );
    }
