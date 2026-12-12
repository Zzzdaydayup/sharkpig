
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


