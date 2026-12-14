
    // ═══════════════════════════════════════════════════════════════════════
    // 猪猪食堂 V4 · 外显层
    //   · 手绘小店底图 + 前景柜台分层（同一张图二次裁切，角色真的站在柜台后面）
    //   · 会呼吸/眨眼/按心情换表情的鲨猪主厨（矢量，零外部动画依赖）
    //   · 12 道菜全部可翻看（图鉴/菜单），木牌只挂「当前有货」的
    //   · 详情卡、转盘、空店、升级/离线提示统一到同一套暖木+奶油纸语言
    //   · 独立 <style>（晚于 PANEL_CSS 注入），旧像素皮肤规则一律被覆盖
    // ═══════════════════════════════════════════════════════════════════════

    // 截图/本地夹具可注入 window.__spgCanteenArtBase 指向 assets/canteen（生产走宿主路由）。
    const CANTEEN_ART_BASE = (typeof window !== 'undefined' && window.__spgCanteenArtBase)
      ? String(window.__spgCanteenArtBase).replace(/\/+$/, '')
      : API + '/canteen/art';
    const CANTEEN_BG_URL = CANTEEN_ART_BASE + '/bg-dusk.jpg?v=4';

    // 旧存档 / 测试夹具的 catalog 没有 desc：前端兜底一份，与 core/economy.js 的 desc 同文。
    const CANTEEN_FLAVOR = Object.freeze({
      'snack.corn': '烤得焦香，咬下去会爆汁。',
      'snack.jianbing': '刷了两遍酱，芝麻掉了一桌。',
      'snack.noodle': '深夜的坏主意，但真的香。',
      'snack.chips': '咔嚓一声，烦恼少一半。',
      'snack.rice': '外婆灶台上的味道，油亮亮一碗。',
      'snack.chicken': '麻到舌头跳舞，还是停不下筷子。',
      'snack.hotpot': '咕嘟咕嘟，什么都能往里涮。',
      'drink.water': '最不起眼，却最解渴。',
      'drink.tea': '不甜，但回甘很长。',
      'drink.mangopomelo': '芒果和西柚，夏天装在杯子里。',
      'drink.chagee': '奶香很轻，茶味很稳。',
      'drink.luckin': '今天的续命水，冰块还没化。',
    });

    // 心情 → 主厨气泡文案。ok 不冒泡（保持画面安静）；full 不催喂（仍然允许喂）。
    const CANTEEN_MOOD_SAY = Object.freeze({
      faint: { text: '饿…晕…了…', action: '点一份吃的 ›', pick: 'snack' },
      hungry: { text: '肚子咕咕叫…', action: '点一份吃的 ›', pick: 'snack' },
      thirsty: { text: '好渴呀…', action: '点一份喝的 ›', pick: 'drink' },
      full: { text: '嗝…吃不下啦', action: '', pick: '' },
    });

    /** 木牌两行排字：2 字一行；3 字 2+1；4 字 2+2；更长的按 2 字折行。 */
    function canteenNameLines(name) {
      const chars = Array.from(String(name || ''));
      if (chars.length <= 2) return [chars.join('')];
      const out = [];
      for (let i = 0; i < chars.length; i += 2) out.push(chars.slice(i, i + 2).join(''));
      return out.slice(0, 2);
    }

    /**
     * 主厨鲨猪（矢量）：
     *   mood = ok | hungry | thirsty | full | faint
     *   bite = true 时（食物飞行叠层正在演）张嘴「啊呜」
     * 造型与 traveling 的原创鲨猪同源，但戴厨师帽、系围裙；表情/姿态按心情切换。
     */
    function CanteenChef(props) {
      const mood = (props && props.mood) || 'ok';
      const bite = !!(props && props.bite);
      const closed = mood === 'full' || mood === 'faint';
      const happy = mood === 'full';
      const faint = mood === 'faint';
      const thirsty = mood === 'thirsty';
      const hungry = mood === 'hungry';
      const openMouth = bite || hungry;

      // 眼睛（open 组挂 blink 动画；闭眼/开心/昏迷不走 blink）
      const eye = (x, y) => h('g', { key: 'e' + x, className: 'cs-eye' },
        h('ellipse', { cx: x, cy: y, rx: 3.4, ry: 4.4, fill: '#4c3d34' }),
        h('circle', { cx: x + 1.1, cy: y - 2, r: 1.15, fill: '#fffaf0' }),
      );
      const eyeHappy = (x, y) => h('path', { key: 'eh' + x, d: 'M' + (x - 4.6) + ' ' + (y + 1.4) + ' q4.6 -5.4 9.2 0', fill: 'none', stroke: '#4c3d34', strokeWidth: 2.3, strokeLinecap: 'round' });
      const eyeFaint = (x, y) => h('path', { key: 'ef' + x, d: 'M' + (x - 4) + ' ' + (y - 3.6) + ' l8 7.2 M' + (x + 4) + ' ' + (y - 3.6) + ' l-8 7.2', fill: 'none', stroke: '#4c3d34', strokeWidth: 2.2, strokeLinecap: 'round' });
      const eyeHalf = (x, y) => h('g', { key: 'ehf' + x },
        h('path', { d: 'M' + (x - 4.6) + ' ' + (y - 2.4) + ' q4.6 3.4 9.2 0', fill: 'none', stroke: '#4c3d34', strokeWidth: 2.2, strokeLinecap: 'round' }),
        h('ellipse', { cx: x, cy: y + 1.4, rx: 2.4, ry: 1.8, fill: '#4c3d34' }),
      );

      let eyes;
      if (faint) eyes = h(React.Fragment, null, eyeFaint(-10.5, -119), eyeFaint(10.5, -119));
      else if (happy) eyes = h(React.Fragment, null, eyeHappy(-10.5, -119), eyeHappy(10.5, -119));
      else if (thirsty) eyes = h(React.Fragment, null, eyeHalf(-10.5, -119), eyeHalf(10.5, -119));
      else eyes = h('g', { className: 'cs-eyes' }, eye(-10.5, -119), eye(10.5, -119));

      // 嘴
      let mouth;
      if (bite) {
        mouth = h('g', null,
          h('ellipse', { cx: 0, cy: -93, rx: 8, ry: 6.4, fill: '#8a4a45', stroke: '#7a3f3a', strokeWidth: 1.8 }),
          h('ellipse', { cx: 0, cy: -90.5, rx: 5.2, ry: 3, fill: '#ef8f86' }),
        );
      } else if (faint) {
        mouth = h('path', { d: 'M-4 -95 q4 -2.6 8 0', fill: 'none', stroke: '#96645a', strokeWidth: 1.6, strokeLinecap: 'round' });
      } else if (happy) {
        mouth = h('path', { d: 'M-8 -97 q8 8 16 0', fill: '#8a4a45', stroke: '#7a3f3a', strokeWidth: 1.6, strokeLinejoin: 'round' });
      } else if (thirsty) {
        mouth = h('g', null,
          h('path', { d: 'M-5 -96 q5 3.4 10 0', fill: 'none', stroke: '#96645a', strokeWidth: 1.6, strokeLinecap: 'round' }),
          h('path', { d: 'M-2 -94 q-1 7 3 5 q3 -2 1 -5Z', fill: '#ef8f86', stroke: '#b56666', strokeWidth: 1 }),
        );
      } else if (hungry) {
        mouth = h('g', null,
          h('path', { d: 'M-6 -96 q6 4.6 12 0', fill: 'none', stroke: '#96645a', strokeWidth: 1.6, strokeLinecap: 'round' }),
          h('path', { d: 'M2 -93 q1.4 5.6 -1 8.2', fill: 'none', stroke: '#cfe8f4', strokeWidth: 2.2, strokeLinecap: 'round', opacity: '.9' }),
        );
      } else {
        mouth = h('path', { d: 'M-5 -95 q5 3.4 10 0', fill: 'none', stroke: '#96645a', strokeWidth: 1.6, strokeLinecap: 'round' });
      }

      return h('svg', {
        viewBox: '0 0 220 246',
        className: 'spg-chef-svg cs-svg',
        'aria-hidden': 'true',
        focusable: 'false',
      },
        h('defs', null,
          h('linearGradient', { id: 'spgHoodG', x1: '0', y1: '0', x2: '0', y2: '1' },
            h('stop', { offset: '0', stopColor: '#b6cad4' }), h('stop', { offset: '1', stopColor: '#8ea6b2' })),
          h('linearGradient', { id: 'spgHatG', x1: '0', y1: '0', x2: '0', y2: '1' },
            h('stop', { offset: '0', stopColor: '#fffaf0' }), h('stop', { offset: '1', stopColor: '#f0e2c8' })),
          h('linearGradient', { id: 'spgApronG', x1: '0', y1: '0', x2: '0', y2: '1' },
            h('stop', { offset: '0', stopColor: '#fdf6e6' }), h('stop', { offset: '1', stopColor: '#f4e7d0' })),
        ),
        h('ellipse', { cx: 110, cy: 240, rx: 62, ry: 9, fill: '#1c0f07', opacity: '.32' }),
        h('g', { transform: 'translate(110 238) scale(1.06)' },
          // 尾巴 / 脚
          h('path', { d: 'M-34 -26 q-22 -7 -20 7 q2 14 22 5', fill: '#efb4a5', stroke: '#9a6e60', strokeWidth: 2.2, strokeLinecap: 'round' }),
          h('ellipse', { cx: -21, cy: -7, rx: 14, ry: 7, fill: '#e8ab9c', stroke: '#9a6e60', strokeWidth: 1.8 }),
          h('ellipse', { cx: 21, cy: -7, rx: 14, ry: 7, fill: '#e8ab9c', stroke: '#9a6e60', strokeWidth: 1.8 }),
          // 身体
          h('path', { d: 'M-39 -72 Q0 -86 39 -72 L34 -24 Q0 -13 -34 -24Z', fill: '#f2c3b4', stroke: '#9a6e60', strokeWidth: 2.4 }),
          h('path', { d: 'M-29 -66 Q0 -74 29 -66 L25 -36 Q0 -28 -25 -36Z', fill: '#f8d7ca' }),
          // 围裙
          h('path', { d: 'M-25 -65 L25 -65 L22 -22 Q0 -15 -22 -22Z', fill: 'url(#spgApronG)', stroke: '#b99a78', strokeWidth: 1.9 }),
          h('path', { d: 'M-22 -56 h44', stroke: '#e3cba6', strokeWidth: 2 }),
          h('path', { d: 'M-22 -28 q22 7 44 0', fill: 'none', stroke: '#e3cba6', strokeWidth: 1.6 }),
          h('path', { d: 'M0 -45 c-7 -7 -15 3 0 12 c15 -9 7 -19 0 -12Z', fill: '#e8795f', opacity: '.92' }),
          // 手臂
          h('path', { d: 'M-38 -62 q-16 6 -19 20 q10 8 19 2', fill: '#f2c3b4', stroke: '#9a6e60', strokeWidth: 2.2, strokeLinejoin: 'round' }),
          h('path', { d: 'M38 -62 q16 6 19 20 q-10 8 -19 2', fill: '#f2c3b4', stroke: '#9a6e60', strokeWidth: 2.2, strokeLinejoin: 'round' }),
          // 猪耳
          h('path', { d: 'M-27 -137 L-36 -160 L-11 -147Z', fill: '#eeb5a5', stroke: '#9a6e60', strokeWidth: 2, strokeLinejoin: 'round' }),
          h('path', { d: 'M27 -137 L36 -160 L11 -147Z', fill: '#eeb5a5', stroke: '#9a6e60', strokeWidth: 2, strokeLinejoin: 'round' }),
          // 鲨鱼帽
          h('path', { d: 'M-47 -113 Q-48 -147 -18 -154 L0 -159 L18 -154 Q48 -147 47 -113 L41 -79 Q22 -67 0 -67 Q-22 -67 -41 -79Z', fill: 'url(#spgHoodG)', stroke: '#5f7785', strokeWidth: 2.5 }),
          h('path', { d: 'M-43 -115 Q-41 -143 -16 -149 L0 -153 L16 -149 Q41 -143 43 -115 L38 -86 Q20 -77 0 -77 Q-20 -77 -38 -86Z', fill: '#a9bdc6' }),
          // 背鳍
          h('path', { d: 'M-4 -158 L9 -188 L21 -156Z', fill: '#7893a1', stroke: '#5f7785', strokeWidth: 2.2, strokeLinejoin: 'round' }),
          h('path', { d: 'M2 -160 L9 -177 L15 -158Z', fill: '#9db3bd' }),
          // 帽齿
          h('path', { d: 'M-30 -89 l5 5 l5 -5 l5 5 l5 -5 l5 5 l5 -5 l5 5 l5 -5 l5 5 l5 -5 l5 5 l5 -5', fill: 'none', stroke: '#fffaf0', strokeWidth: 3.6, strokeLinejoin: 'round', strokeLinecap: 'round' }),
          // 脸
          h('ellipse', { cx: 0, cy: -112, rx: 28, ry: 25, fill: '#f2c3b4', stroke: '#9a6e60', strokeWidth: 1.8 }),
          h('ellipse', { cx: 0, cy: -104, rx: 21, ry: 8, fill: '#f6cdbf', opacity: '.9' }),
          h('ellipse', { cx: 0, cy: -101, rx: 13.5, ry: 9.2, fill: '#e7ab9b', stroke: '#b88779', strokeWidth: 1.5 }),
          h('ellipse', { cx: -5, cy: -101, rx: 1.7, ry: 2.3, fill: '#96645a' }),
          h('ellipse', { cx: 5, cy: -101, rx: 1.7, ry: 2.3, fill: '#96645a' }),
          // 眼睛
          eyes,
          // 腮红
          h('ellipse', { cx: -20, cy: -108, rx: 4.8, ry: 3, fill: '#ea9f91', opacity: happy ? '.95' : '.8' }),
          h('ellipse', { cx: 20, cy: -108, rx: 4.8, ry: 3, fill: '#ea9f91', opacity: happy ? '.95' : '.8' }),
          // 嘴
          mouth,
          // 渴 / 饿的小表情
          thirsty ? h('path', { d: 'M35 -131 q4 5 0 8 q-4 -3 0 -8Z', fill: '#9fd3ec', stroke: '#5f9fc2', strokeWidth: 1.2 }) : null,
          hungry ? h('path', { d: 'M-36 -124 q-5 4 -2 9 q5 -2 2 -9Z', fill: '#9fd3ec', stroke: '#5f9fc2', strokeWidth: 1.1, opacity: '.85' }) : null,
          // 厨师帽：帽箍 + 三团云
          h('path', { d: 'M-35 -153 Q-50 -158 -45 -171 Q-40 -181 -26 -177 Q-22 -193 -5 -190 Q5 -203 20 -192 Q36 -196 42 -182 Q56 -176 48 -163 Q44 -157 36 -154 L-35 -154Z', fill: 'url(#spgHatG)', stroke: '#b99a78', strokeWidth: 2.4, strokeLinejoin: 'round' }),
          h('path', { d: 'M-39 -153 Q0 -160 39 -153 L37 -143 Q0 -149 -37 -143Z', fill: '#f8ecd6', stroke: '#b99a78', strokeWidth: 2 }),
          h('path', { d: 'M-29 -164 q9 -7 19 -6 M4 -180 q8 -2 14 4 M26 -165 q7 1 10 6', fill: 'none', stroke: '#e3cba6', strokeWidth: 2.2, strokeLinecap: 'round', opacity: '.9' }),
          h('path', { d: 'M-35 -146 q35 -5 70 0', fill: 'none', stroke: '#e6d2ad', strokeWidth: 1.4, opacity: '.9' }),
        ),
      );
    }

    const CANTEEN_V4_CSS = `
/* ══════════════ 猪猪食堂 V4：暖木小店 + 手绘主厨 ══════════════ */
.spg.spg-pixel{
  height:500px;border:2px solid #2b1a0e;border-radius:14px;background:#2a1b10;
  box-shadow:0 22px 44px rgba(0,0,0,.55),0 4px 0 rgba(22,12,6,.5),inset 0 0 0 2px rgba(255,224,180,.2);
  padding:0;overflow:hidden;position:fixed;color:#3a2410}

/* —— 顶部木梁（标题 / 两条状态 / 三枚页签）—— */
.spg.spg-pixel .spg-top{
  position:absolute;left:0;right:0;top:0;height:92px;z-index:20;padding:4px 10px 0;
  display:flex;flex-direction:column;gap:3px;box-sizing:border-box;pointer-events:auto;
  background:
    radial-gradient(120% 140% at 50% -40%,rgba(255,214,150,.25),transparent 55%),
    repeating-linear-gradient(180deg,rgba(0,0,0,.10) 0 1px,transparent 1px 7px),
    linear-gradient(180deg,#7a4f2c,#5c3820 58%,#452714);
  border-bottom:2px solid #24150b;
  box-shadow:inset 0 1px 0 #a8713e,0 4px 14px rgba(0,0,0,.4)}
.spg.spg-pixel .spg-top .spg-head{
  position:relative;left:auto;right:auto;top:auto;margin:0;padding:0;height:31px;flex:0 0 31px;
  background:none;clip-path:none;box-shadow:none;border:0;display:flex;align-items:center;justify-content:space-between;
  border-bottom:0}
.spg.spg-pixel .spg-top .spg-title{
  color:#ffecc8;font-size:14px;letter-spacing:1.4px;gap:7px;text-shadow:1px 1px 0 #2a160a;font-weight:900}
.spg.spg-pixel .spg-top .spg-title .spg-dot{
  width:23px;height:23px;border-radius:8px;font-size:12px;
  background:linear-gradient(180deg,#f9b66d,#e8792b);border:1.5px solid #2a160a;
  box-shadow:inset 0 1px 0 rgba(255,255,255,.55),0 1px 0 rgba(0,0,0,.35)}
.spg.spg-pixel .spg-top .spg-headright{gap:4px}
.spg.spg-pixel .spg-top .spg-badge{
  height:19px;padding:0 6px;border-radius:4px;font-size:9.5px;letter-spacing:.2px;
  background:linear-gradient(180deg,#fff6e4,#efdcbd);border:1.5px solid #3f2712;color:#4a2c14;
  text-shadow:none;box-shadow:inset 0 -2px 0 rgba(120,80,40,.22),0 1px 0 rgba(0,0,0,.35);
  display:inline-flex;align-items:center;gap:3px;font-weight:900}
.spg.spg-pixel .spg-top .spg-badge.spg-mood{color:#fff;border-color:#2b1a0e;text-shadow:0 1px 1px rgba(40,20,0,.45)}
.spg.spg-pixel .spg-top .spg-mood-full{background:linear-gradient(180deg,#f3a64f,#cf6a1c)}
.spg.spg-pixel .spg-top .spg-mood-hungry{background:linear-gradient(180deg,#ffe07c,#e0ad25);color:#4a3208;text-shadow:0 1px 0 rgba(255,255,255,.45)}
.spg.spg-pixel .spg-top .spg-mood-thirsty{background:linear-gradient(180deg,#82c9ef,#3888bd)}
.spg.spg-pixel .spg-top .spg-mood-faint{background:linear-gradient(180deg,#c0b0da,#7b6899)}
.spg.spg-pixel .spg-top .spg-pin,
.spg.spg-pixel .spg-top .spg-dnd,
.spg.spg-pixel .spg-top .spg-close{
  width:23px;height:23px;border-radius:5px;border:1.5px solid #24150b;margin:0;padding:0;
  background:linear-gradient(180deg,#d9b57e,#b78d55);
  box-shadow:inset 0 1px 0 rgba(255,240,210,.6),0 1.5px 0 #2a160a;color:#3a2113}
.spg.spg-pixel .spg-top .spg-pin.on,
.spg.spg-pixel .spg-top .spg-dnd.on{background:linear-gradient(180deg,#ffd98a,#e8a63c)}
.spg.spg-pixel .spg-top .spg-close:hover,
.spg.spg-pixel .spg-top .spg-pin:hover,
.spg.spg-pixel .spg-top .spg-dnd:hover{filter:brightness(1.07)}

/* 两条状态：挂在木梁下的深色小木牌 */
.spg.spg-pixel .spg-top .spg-gauges{
  position:relative;left:auto;right:auto;top:auto;display:flex;flex-direction:row;gap:7px;
  height:27px;flex:0 0 27px;z-index:auto;padding:0 1px}
.spg.spg-pixel .spg-top .spg-stat{
  flex:1 1 0;min-width:0;margin:0;padding:2px 6px 3px;border:1.5px solid #1a0e07;border-radius:6px;
  background:linear-gradient(180deg,rgba(34,20,11,.95),rgba(22,12,6,.95));
  box-shadow:inset 0 1px 0 rgba(255,214,170,.22),0 1px 0 rgba(0,0,0,.35);box-sizing:border-box}
.spg.spg-pixel .spg-top .spg-stat-top{
  color:#f4dcb4;font-size:10px;line-height:12px;margin-bottom:2px;text-shadow:1px 1px 0 #1e120a;font-weight:800}
.spg.spg-pixel .spg-top .spg-stat-top span{gap:3px}
.spg.spg-pixel .spg-top .spg-stat-top b{color:#fff6e2;font-size:11px;font-variant-numeric:tabular-nums}
.spg.spg-pixel .spg-top .spg-track{
  height:5px;border-radius:99px;background:#120a05;border:1px solid #5a3a1e;margin-top:1px;
  box-shadow:inset 0 1px 0 rgba(0,0,0,.75);overflow:hidden}
.spg.spg-pixel .spg-top .spg-fill{border-radius:99px;box-shadow:none}
.spg.spg-pixel .spg-top .spg-fill.food{background:linear-gradient(90deg,#ffb35f,#e8792b)}
.spg.spg-pixel .spg-top .spg-fill.drink{background:linear-gradient(90deg,#7cc8f2,#2f7fc4)}
.spg.spg-pixel .spg-top .spg-eta{display:none}

/* 三枚木牌页签 */
.spg.spg-pixel .spg-top .spg-tabs{
  position:relative;left:auto;right:auto;top:auto;margin:0;height:23px;flex:0 0 23px;
  display:flex;gap:5px;justify-content:stretch;pointer-events:auto;z-index:auto}
.spg.spg-pixel .spg-top .spg-tab{
  flex:1 1 0;width:auto;min-width:0;height:23px;padding:0 6px;border-radius:6px 6px 0 0;
  border:1.5px solid #24150b;border-bottom:0;justify-content:center;gap:4px;
  font-size:10px;font-weight:900;letter-spacing:1.2px;color:#d8b987;
  background:linear-gradient(180deg,#4c2d18,#3a2113);
  box-shadow:inset 0 1px 0 rgba(255,220,170,.18);box-sizing:border-box}
.spg.spg-pixel .spg-top .spg-tab.on{
  color:#3a2410;background:linear-gradient(180deg,#fbecc8,#e7cc98);border-color:#8d6a3a;
  box-shadow:inset 0 1px 0 #fff8e8,0 -1px 0 rgba(0,0,0,.18)}
.spg.spg-pixel .spg-top .spg-tab:hover{filter:brightness(1.08)}
.spg.spg-pixel .spg-top .spg-tab-badge{background:#c0392b;border-color:#7a1f16;color:#fff}

/* —— 场景底板 —— */
.spg.spg-pixel .spg-scene{
  position:absolute;inset:0;z-index:0;margin:0;height:auto;border:0;border-radius:0;box-shadow:none;
  overflow:hidden;background:
    radial-gradient(120% 80% at 50% 0%,#6b4428,#3a2416 58%,#24150c);
  image-rendering:auto;isolation:isolate}
.spg.spg-pixel .spg-scene .spg-bg,
.spg.spg-pixel .spg-scene .spg-counterfg{
  position:absolute;inset:0;background-size:100% 100%;background-position:center center;background-repeat:no-repeat;pointer-events:none}
.spg.spg-pixel .spg-scene .spg-bg{z-index:0;transition:filter .5s ease}
.spg.spg-pixel .spg-scene.mood-faint .spg-bg{filter:saturate(.82) brightness(.93)}
.spg.spg-pixel .spg-scene.mood-hungry .spg-bg{filter:saturate(.94) brightness(.98)}
.spg.spg-pixel .spg-scene.mood-thirsty .spg-bg{filter:saturate(.9) brightness(.97)}
.spg.spg-pixel .spg-scene:after{display:none}
.spg.spg-pixel .spg-scene .spg-counterfg{
  z-index:6;clip-path:inset(var(--spg-counter-y,309px) 0 0 0);-webkit-clip-path:inset(var(--spg-counter-y,309px) 0 0 0)}
.spg.spg-pixel .spg-scene .spg-counterfg:after{
  content:"";position:absolute;left:0;right:0;top:var(--spg-counter-y,309px);height:3px;
  background:linear-gradient(180deg,rgba(255,236,200,.62),rgba(80,48,22,.6));
  box-shadow:0 2px 6px rgba(20,10,4,.35)}
.spg.spg-pixel .spg-scene .spg-vignette{
  position:absolute;inset:0;z-index:3;pointer-events:none;
  background:
    radial-gradient(118% 74% at 50% 42%,transparent 48%,rgba(18,10,5,.34) 100%),
    linear-gradient(180deg,rgba(24,13,6,.42) 0,rgba(24,13,6,0) 16%),
    linear-gradient(0deg,rgba(12,7,3,.62) 0,rgba(12,7,3,0) 24%)}
.spg.spg-pixel .spg-scene .spg-ambient{position:absolute;inset:0;z-index:5;pointer-events:none;overflow:hidden}
.spg.spg-pixel .spg-scene .spg-ambient:before,
.spg.spg-pixel .spg-scene .spg-ambient:after{
  content:"";position:absolute;top:84px;width:130px;height:150px;pointer-events:none;filter:blur(3px);
  background:radial-gradient(ellipse at 50% 22%,rgba(255,208,136,.34),rgba(255,190,100,.1) 44%,transparent 72%);
  animation:spgLamp 5.6s ease-in-out infinite}
.spg.spg-pixel .spg-scene .spg-ambient:before{left:-44px}
.spg.spg-pixel .spg-scene .spg-ambient:after{right:-44px;animation-delay:1.8s}
@keyframes spgLamp{0%,100%{opacity:.5}50%{opacity:1}}
.spg.spg-pixel .spg-scene .spg-ambient i{
  position:absolute;width:4px;height:4px;border-radius:50%;background:#ffe6ae;
  box-shadow:0 0 9px 3px rgba(255,204,128,.6);opacity:.3;animation:spgTwinkle 4.6s ease-in-out infinite}
.spg.spg-pixel .spg-scene .spg-ambient i.stm{
  left:calc(50% - 10px);top:calc(var(--spg-counter-y,309px) - 20px);width:10px;height:10px;border-radius:50%;
  background:radial-gradient(circle,rgba(255,246,225,.55),rgba(255,246,225,0) 70%);
  box-shadow:none;opacity:0;filter:blur(1.5px);animation:spgSteam 5.2s ease-out infinite}
.spg.spg-pixel .spg-scene .spg-ambient i.stm:nth-child(6){left:calc(50% + 4px);animation-delay:1.2s}
.spg.spg-pixel .spg-scene .spg-ambient i.stm:nth-child(7){left:calc(50% + 20px);animation-delay:2.5s}
@keyframes spgSteam{0%{opacity:0;transform:translateY(0) scale(.6)}20%{opacity:.72}100%{opacity:0;transform:translateY(-38px) scale(1.9)}}
.spg.spg-pixel .spg-scene .spg-ambient i:nth-child(1){left:16%;top:25%;animation-delay:.2s}
.spg.spg-pixel .spg-scene .spg-ambient i:nth-child(2){left:83%;top:34%;animation-delay:1.4s}
.spg.spg-pixel .spg-scene .spg-ambient i:nth-child(3){left:72%;top:20%;animation-delay:2.3s;width:3px;height:3px}
.spg.spg-pixel .spg-scene .spg-ambient i:nth-child(4){left:28%;top:44%;animation-delay:3.1s;width:3px;height:3px}
.spg.spg-pixel .spg-scene .spg-ambient i:nth-child(5){left:50%;top:18%;animation-delay:.8s;width:3px;height:3px}
@keyframes spgTwinkle{0%,100%{opacity:.18;transform:scale(.8)}50%{opacity:.92;transform:scale(1.25)}}

/* 主厨 */
.spg.spg-pixel .spg-chef{
  position:absolute;left:50%;bottom:calc(100% - var(--spg-counter-y,309px) - 14px);
  transform:translateX(-50%);z-index:4;width:172px;pointer-events:none;
  filter:drop-shadow(0 7px 8px rgba(20,10,4,.38));transition:transform .35s ease,filter .35s ease}
.spg.spg-pixel .spg-chef .spg-chef-svg{display:block;width:100%;height:auto;overflow:visible}
.spg.spg-pixel .spg-chef .cs-svg{animation:spgChefBob 4.6s ease-in-out infinite;transform-origin:50% 100%}
.spg.spg-pixel .spg-chef .cs-eyes{animation:spgChefBlink 5.6s ease-in-out infinite;transform-box:fill-box;transform-origin:center}
@keyframes spgChefBob{0%,100%{transform:translateY(0) rotate(0)}50%{transform:translateY(-2.5px) rotate(.35deg)}}
@keyframes spgChefBlink{0%,91%,100%{transform:scaleY(1)}94%,96%{transform:scaleY(.12)}}
.spg.spg-pixel .spg-chef.mood-faint{transform:translateX(-50%) translateY(12px) rotate(-5deg);filter:saturate(.82) drop-shadow(0 5px 7px rgba(20,10,4,.34))}
.spg.spg-pixel .spg-chef.mood-faint .cs-svg{animation:none}
.spg.spg-pixel .spg-chef.mood-full{transform:translateX(-50%) translateY(3px) rotate(1.6deg)}
.spg.spg-pixel .spg-chef.bite .cs-svg{animation:spgChefBite .42s cubic-bezier(.2,.9,.3,1.4) both}
@keyframes spgChefBite{0%{transform:translateY(0) scale(1)}32%{transform:translateY(6px) scale(1.03,.98)}100%{transform:translateY(0) scale(1)}}
.spg.spg-pixel .spg-stars{
  position:absolute;left:50%;top:-2px;width:120px;height:46px;transform:translateX(-50%);
  pointer-events:none;font-size:15px;line-height:1;color:#ffe08a;text-shadow:0 0 8px rgba(255,214,120,.8)}
.spg.spg-pixel .spg-stars i{position:absolute;font-style:normal;animation:spgStar 2.8s ease-in-out infinite}
.spg.spg-pixel .spg-stars i:nth-child(1){left:4px;top:18px}
.spg.spg-pixel .spg-stars i:nth-child(2){left:52px;top:0;animation-delay:.7s;font-size:12px}
.spg.spg-pixel .spg-stars i:nth-child(3){left:100px;top:16px;animation-delay:1.4s}
@keyframes spgStar{0%,100%{opacity:.35;transform:translateY(0) scale(.9)}50%{opacity:1;transform:translateY(-5px) scale(1.15)}}

/* 心情气泡（只在不舒服/吃撑时出现；能点就直接选中对应食物） */
.spg.spg-pixel .spg-chefsay{
  position:absolute;left:calc(50% + 42px);top:132px;z-index:9;max-width:122px;
  padding:7px 9px 6px;border:1.5px solid #4a2c14;border-radius:9px;background:linear-gradient(180deg,#fffaf0,#f6e8cd);
  color:#3a2410;text-align:left;box-shadow:0 4px 10px rgba(20,10,4,.38),inset 0 1px 0 #fff;
  font-family:inherit;cursor:default;display:flex;flex-direction:column;gap:2px;align-items:flex-start;
  animation:spgSayIn .28s cubic-bezier(.2,.9,.3,1.2) both}
.spg.spg-pixel .spg-chefsay:before{
  content:"";position:absolute;left:-7px;top:20px;width:11px;height:11px;background:#f8ecd6;
  border-left:1.5px solid #4a2c14;border-bottom:1.5px solid #4a2c14;transform:rotate(45deg);border-radius:0 0 0 2px}
.spg.spg-pixel .spg-chefsay.act{cursor:pointer;border-color:#8a5a2b}
.spg.spg-pixel .spg-chefsay.act:hover{filter:brightness(1.04);transform:translateY(-1px)}
.spg.spg-pixel .spg-chefsay-t{font-size:11px;font-weight:900;line-height:1.3;letter-spacing:.2px}
.spg.spg-pixel .spg-chefsay-a{font-size:9.5px;font-weight:900;color:#b0541a;line-height:1.2;letter-spacing:.2px}
@keyframes spgSayIn{from{opacity:0;transform:translateY(4px) scale(.94)}to{opacity:1;transform:none}}

/* 墙上的菜单入口 + 发饭票时间牌 */
.spg.spg-pixel .spg-allbtn{
  position:absolute;left:10px;top:96px;z-index:14;height:28px;padding:0 9px;border-radius:5px;
  border:1.5px solid #3a2414;background:linear-gradient(180deg,#fbf0d8,#e6cfa5);color:#3a2410;
  font-family:inherit;font-size:10px;font-weight:900;letter-spacing:.3px;cursor:pointer;
  display:inline-flex;align-items:center;gap:4px;box-shadow:inset 0 1px 0 #fff,0 2px 0 rgba(20,10,4,.42);
  transition:filter .12s,transform .1s}
.spg.spg-pixel .spg-allbtn:hover{filter:brightness(1.05);transform:translateY(-1px)}
.spg.spg-pixel .spg-allbtn:active{transform:translateY(1px)}
.spg.spg-pixel .spg-allbtn b{font-weight:900;color:#a2531a;font-variant-numeric:tabular-nums}
.spg.spg-pixel .spg-allbtn .spg-allbtn-ico{display:inline-flex;color:#7a4a20}
.spg.spg-pixel .spg-meal-sign{
  position:absolute;right:10px;top:96px;bottom:auto;left:auto;transform:none;z-index:14;
  height:28px;padding:0 9px;display:inline-flex;align-items:center;gap:4px;border-radius:5px;
  background:linear-gradient(180deg,#e7c48c,#c9985a 64%,#ad7c42);border:1.5px solid #3a2414;
  box-shadow:inset 0 1px 0 #fff0d0,inset 0 -2px 0 rgba(74,47,24,.22),0 2px 0 rgba(20,10,4,.42);
  color:#3a2410;font-size:9.5px;font-weight:800;letter-spacing:.2px;white-space:nowrap}
.spg.spg-pixel .spg-meal-sign:before,
.spg.spg-pixel .spg-meal-sign:after{display:none}
.spg.spg-pixel .spg-meal-sign .spg-meal-ico{display:inline-flex;color:#7a3f1a}
.spg.spg-pixel .spg-meal-line{font-family:inherit;font-size:9.5px;line-height:1;color:#3a2410;white-space:nowrap;text-shadow:0 1px 0 rgba(255,236,200,.45)}

/* 墙面挂的「有货」木牌：贴在柜台正面，12 块两排 */
.spg.spg-pixel .spg-signs{
  position:absolute;left:0;right:0;top:var(--spg-counter-y,309px);bottom:50px;z-index:12;
  display:flex;flex-wrap:wrap;align-content:center;justify-content:center;gap:4px;
  padding:2px 8px;margin:0;pointer-events:none;box-sizing:border-box}
.spg.spg-pixel .spg-sign{
  position:relative;width:48px;height:46px;flex:0 0 auto;padding:0;border:0;background:none;
  cursor:pointer;font-family:inherit;pointer-events:auto;border-radius:4px;
  transition:transform .13s cubic-bezier(.2,.9,.3,1.4),filter .12s;transform-origin:50% 100%}
.spg.spg-pixel .spg-sign:hover{transform:translateY(-2px);filter:brightness(1.05)}
.spg.spg-pixel .spg-sign:active{transform:translateY(0) scale(.97)}
.spg.spg-pixel .spg-sign .spg-sign-board{
  position:relative;display:flex;align-items:center;gap:2px;width:100%;height:100%;box-sizing:border-box;
  padding:4px 3px 3px;border:1.5px solid #3a2414;border-radius:4px;
  background:linear-gradient(180deg,#e9c58a,#cb9a59 58%,#af7d41);
  box-shadow:inset 0 1px 0 #ffe9bd,inset 0 -2px 0 rgba(74,47,24,.24),0 2px 0 rgba(15,6,2,.58);
  overflow:hidden}
.spg.spg-pixel .spg-sign .spg-sign-board:before{
  content:"";position:absolute;left:3px;top:2px;width:3px;height:3px;border-radius:50%;
  background:#5a3a1e;box-shadow:inset 0 1px 0 rgba(255,225,180,.45)}
.spg.spg-pixel .spg-sign .spg-sign-board:after{
  content:"";position:absolute;right:3px;top:2px;width:3px;height:3px;border-radius:50%;
  background:#5a3a1e;box-shadow:inset 0 1px 0 rgba(255,225,180,.45)}
.spg.spg-pixel .spg-sign .spg-sign-pic{
  flex:0 0 auto;width:20px;height:20px;border-radius:50%;overflow:hidden;background:#fbf3e2;
  border:1px solid #6b4526;box-shadow:0 1px 2px rgba(20,10,4,.35);display:flex;align-items:center;justify-content:center}
.spg.spg-pixel .spg-sign .spg-sign-pic > span{width:100%!important;height:100%!important}
.spg.spg-pixel .spg-sign .spg-sign-pic img{width:100%;height:100%;object-fit:cover;display:block}
.spg.spg-pixel .spg-sign .spg-sign-stack{
  flex:1 1 auto;min-width:0;display:flex;flex-direction:column;align-items:center;justify-content:center;
  gap:0;margin-top:2px}
.spg.spg-pixel .spg-sign .spg-sign-ch{
  display:block;font-family:'Microsoft YaHei UI','SimSun',serif;font-size:9.5px;line-height:10px;
  font-weight:900;letter-spacing:0;color:#3a2410;white-space:nowrap;
  text-shadow:0 1px 0 rgba(255,236,200,.5);-webkit-text-stroke:0}
.spg.spg-pixel .spg-sign .spg-sign-n{
  position:absolute;right:-3px;top:-4px;bottom:auto;min-width:14px;height:14px;padding:0 3px;border-radius:8px;
  background:#fff5e2;border:1px solid #7a4a20;color:#5a3410;font-size:8.5px;font-weight:900;
  line-height:12px;text-align:center;box-shadow:0 1px 0 rgba(20,10,4,.4);font-variant-numeric:tabular-nums}
.spg.spg-pixel .spg-sign.rare .spg-sign-board{
  border-color:#8a5a22;box-shadow:inset 0 0 0 1px rgba(111,184,224,.78),inset 0 1px 0 #ffe9bd,0 2px 0 rgba(15,6,2,.58)}
.spg.spg-pixel .spg-sign.epic .spg-sign-board{
  background:linear-gradient(180deg,#edcb9a,#c99e68 58%,#aa7c4a);
  box-shadow:inset 0 0 0 1px rgba(185,140,230,.9),inset 0 1px 0 #ffe9bd,0 2px 0 rgba(15,6,2,.58)}
.spg.spg-pixel .spg-sign.legendary .spg-sign-board{
  background:linear-gradient(180deg,#f6d393,#dca75f 58%,#b58040);
  box-shadow:inset 0 0 0 1px rgba(255,172,64,.98),inset 0 0 12px rgba(255,192,96,.38),0 2px 0 rgba(15,6,2,.58)}
.spg.spg-pixel .spg-sign.sel{transform:translateY(-3px)}
.spg.spg-pixel .spg-sign.sel .spg-sign-board{
  outline:2px solid #ffe9a8;outline-offset:1px;
  box-shadow:inset 0 0 0 1px rgba(255,232,170,.9),0 0 14px rgba(255,216,140,.65),0 3px 0 rgba(15,6,2,.55)}
.spg.spg-pixel .spg-sign .spg-new{
  left:-3px;top:-4px;padding:0 3px;border-radius:4px;font-size:7.5px;line-height:11px;
  background:linear-gradient(180deg,#ff7a6e,#d9362b);border:1px solid #7a1f16;box-shadow:0 1px 0 rgba(0,0,0,.35)}
.spg.spg-pixel .spg-sign:focus-visible{outline:2px solid #ffe9a8;outline-offset:2px;border-radius:5px}
/* 30-css.js 里旧「窄木牌」有 !important 宽度/隐藏规则：V4 木牌必须用同等优先级覆盖回来 */
.spg.spg-pixel .spg-signs .spg-sign{width:48px!important;height:46px!important;min-width:0!important}
.spg.spg-pixel .spg-signs .spg-sign .spg-sign-board{
  display:flex!important;width:100%!important;height:100%!important;min-width:0!important;
  padding:4px 3px 3px!important;gap:2px!important;box-sizing:border-box!important}
.spg.spg-pixel .spg-signs .spg-sign .spg-sign-pic{display:flex!important}
.spg.spg-pixel .spg-signs .spg-sign .spg-sign-n{display:block!important}

/* 紧凑高度：木牌变矮，仍保持两排完整可见 */
.spg.compact.spg-pixel .spg-chef{width:150px}
.spg.compact.spg-pixel .spg-chefsay{top:116px;max-width:112px;padding:5px 8px 4px}
.spg.compact.spg-pixel .spg-signs .spg-sign{width:46px!important;height:37px!important}
.spg.compact.spg-pixel .spg-signs .spg-sign .spg-sign-board{padding:3px 2px 2px!important;gap:1px!important}
.spg.compact.spg-pixel .spg-sign .spg-sign-pic{width:16px;height:16px}
.spg.compact.spg-pixel .spg-sign .spg-sign-pic img{width:15px;height:15px}
.spg.compact.spg-pixel .spg-sign .spg-sign-ch{font-size:8.5px;line-height:9px}
.spg.compact.spg-pixel .spg-sign .spg-sign-n{min-width:12px;height:12px;font-size:7.5px;line-height:10px}
.spg.compact.spg-pixel .spg-signs{gap:3px;padding:1px 8px}
.spg.compact.spg-pixel .spg-empty{top:110px;bottom:58px;padding:8px 12px}
.spg.compact.spg-pixel .spg-empty-emoji{font-size:22px;margin-bottom:3px}
.spg.compact.spg-pixel .spg-empty-t{font-size:15px;margin-bottom:3px}
.spg.compact.spg-pixel .spg-empty-d{font-size:10px;line-height:1.45}
.spg.compact.spg-pixel .spg-empty-btn{height:28px;margin-top:8px;font-size:11px}
.spg.compact.spg-pixel .spg-empty-menu{margin-top:4px;padding:2px 9px;font-size:9.5px}
.spg.spg-pixel.tiny .spg-chef{width:132px}
.spg.spg-pixel.tiny .spg-chefsay{display:none}
.spg.spg-pixel.tiny .spg-signs .spg-sign{height:33px!important;width:44px!important}
.spg.spg-pixel.tiny .spg-sign .spg-sign-pic{display:none!important}
.spg.spg-pixel.tiny .spg-sign .spg-sign-ch{font-size:8px;line-height:9px}
.spg.spg-pixel.tiny .spg-signs{gap:2px}

/* —— 详情卡：奶油纸 + 木框，盖在柜台上，不挡主厨的脸 —— */
.spg.spg-pixel .spg-detailwrap-float{
  position:absolute;left:10px;right:10px;bottom:56px;z-index:24;margin:0}
.spg.spg-pixel .spg-detail{
  position:relative;display:flex;gap:10px;align-items:flex-start;margin:0;padding:11px 11px 10px;
  border-radius:9px;border:2px solid #3a2414;
  background:
    radial-gradient(120% 90% at 20% 0%,rgba(255,255,255,.6),transparent 55%),
    linear-gradient(180deg,#fffaf0,#f5e8d1 72%,#eeddc0);
  box-shadow:0 6px 16px rgba(12,6,2,.5),inset 0 1px 0 #fff,inset 0 -2px 0 rgba(150,110,60,.16);
  animation:spgDetailIn .22s cubic-bezier(.2,.9,.3,1.2) both}
@keyframes spgDetailIn{from{opacity:0;transform:translateY(8px) scale(.98)}to{opacity:1;transform:none}}
.spg.spg-pixel .spg-detail.rarity-rare{border-color:#6b4a24;box-shadow:0 6px 16px rgba(12,6,2,.5),inset 0 1px 0 #fff,0 0 0 1px rgba(111,184,224,.55)}
.spg.spg-pixel .spg-detail.rarity-epic{border-color:#6b4a24;box-shadow:0 6px 16px rgba(12,6,2,.5),inset 0 1px 0 #fff,0 0 0 1px rgba(185,140,230,.62)}
.spg.spg-pixel .spg-detail.rarity-legendary{border-color:#a46a1c;box-shadow:0 6px 16px rgba(12,6,2,.5),inset 0 1px 0 #fff,0 0 0 1px rgba(245,190,80,.85),0 0 18px rgba(255,190,90,.25)}
.spg.spg-pixel .spg-detailback{
  position:absolute;left:-7px;top:-8px;width:24px;height:24px;border-radius:50%;z-index:3;
  border:1.5px solid #3a2414;background:linear-gradient(180deg,#fffaf0,#efdcbb);color:#6b3f16;
  font-family:inherit;font-size:15px;font-weight:900;line-height:1;cursor:pointer;
  display:flex;align-items:center;justify-content:center;box-shadow:0 2px 0 rgba(20,10,4,.38),inset 0 1px 0 #fff}
.spg.spg-pixel .spg-detailback:hover{filter:brightness(1.04)}
.spg.spg-pixel .spg-detail .spg-ribbon{
  position:absolute;top:-2px;left:12px;padding:2px 9px 3px;border-radius:0 0 7px 7px;
  font-size:9.5px;font-weight:900;letter-spacing:.7px;color:#fff;
  background:linear-gradient(180deg,#bcb3a8,#8f857b);box-shadow:0 2px 4px rgba(0,0,0,.22)}
.spg.spg-pixel .spg-detail .spg-ribbon.rare{background:linear-gradient(180deg,#7cbdf0,#3b82c4)}
.spg.spg-pixel .spg-detail .spg-ribbon.epic{background:linear-gradient(180deg,#c09ae8,#8b56c9)}
.spg.spg-pixel .spg-detail .spg-ribbon.legendary{background:linear-gradient(180deg,#f9d574,#d19712);color:#4a3200}
.spg.spg-pixel .spg-detail .spg-frame{
  width:78px;height:78px;flex:0 0 78px;border-radius:16px;display:grid;place-items:center;margin-top:7px;
  background:radial-gradient(120% 120% at 50% 0%,#fffdf7,#f4e9d8 60%,#e8d5b6);
  border:2px solid #d9c39c;box-shadow:inset 0 2px 6px rgba(90,60,30,.18),0 2px 0 rgba(255,255,255,.6);
  overflow:hidden;position:relative}
.spg.spg-pixel .spg-detail .spg-frame:after{
  content:"";position:absolute;inset:4px;border-radius:12px;border:1px dashed rgba(150,110,60,.32);pointer-events:none}
.spg.spg-pixel .spg-detail .spg-frame img{width:72px;height:72px;object-fit:contain;display:block;filter:drop-shadow(0 3px 3px rgba(60,40,20,.18))}
.spg.spg-pixel .spg-detail.rarity-rare .spg-frame{border-color:#9cc4e6;box-shadow:inset 0 2px 6px rgba(90,60,30,.14),0 0 0 2px rgba(111,184,224,.25),0 2px 0 rgba(255,255,255,.6)}
.spg.spg-pixel .spg-detail.rarity-epic .spg-frame{border-color:#c8aee8;box-shadow:inset 0 2px 6px rgba(90,60,30,.14),0 0 0 2px rgba(185,140,230,.28),0 2px 0 rgba(255,255,255,.6)}
.spg.spg-pixel .spg-detail.rarity-legendary .spg-frame{border-color:#f0c26a;box-shadow:inset 0 2px 6px rgba(90,60,30,.14),0 0 0 2px rgba(245,190,80,.4),0 0 16px rgba(255,190,90,.35),0 2px 0 rgba(255,255,255,.6)}
.spg.spg-pixel .spg-detail .spg-name{
  font-size:17px;font-weight:900;color:#33261b;line-height:1.15;letter-spacing:.3px;margin:6px 0 0;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.spg.spg-pixel .spg-detail .spg-chips{display:flex;gap:5px;margin-top:5px;flex-wrap:wrap;align-items:center}
.spg.spg-pixel .spg-detail .spg-chip{font-size:9.5px;font-weight:800;padding:2px 7px;border-radius:999px;color:#fff;letter-spacing:.2px}
.spg.spg-pixel .spg-detail .spg-chip.ghost{background:rgba(120,85,55,.11);color:#6b5747;box-shadow:none;border:1px solid rgba(120,85,55,.14)}
.spg.spg-pixel .spg-detail .spg-effpill{
  display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:999px;
  font-size:10px;font-weight:900;color:#fff;background:linear-gradient(180deg,#ffa054,#e8590c);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.35),0 1px 0 rgba(120,50,10,.35)}
.spg.spg-pixel .spg-detail .spg-effpill.drink{background:linear-gradient(180deg,#6fc0f0,#2f7fc4);box-shadow:inset 0 1px 0 rgba(255,255,255,.35),0 1px 0 rgba(20,70,120,.35)}
.spg.spg-pixel .spg-detail .spg-desc{
  margin:6px 0 0;font-family:'KaiTi','STKaiti','Microsoft YaHei UI',serif;font-size:11px;line-height:1.45;
  color:#6b5747;letter-spacing:.1px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.spg.spg-pixel .spg-detail .spg-detail-foot{
  margin-top:5px;font-size:9px;font-weight:800;color:#9a7a50;letter-spacing:.3px;display:flex;align-items:center;gap:5px}
.spg.spg-pixel .spg-detail .spg-detail-foot b{color:#a2531a;font-variant-numeric:tabular-nums}
.spg.spg-pixel .spg-detail .spg-exrow{
  display:flex;align-items:center;gap:7px;margin:8px 0 0;padding-top:7px;
  border-top:1px dashed rgba(150,110,60,.32);flex-wrap:wrap}
.spg.spg-pixel .spg-detail .spg-exchange{
  margin:0;padding:4px 10px;border-radius:6px;cursor:pointer;font-family:inherit;
  font-size:10px;font-weight:900;color:#5a3410;letter-spacing:.2px;
  background:linear-gradient(180deg,#fde9b9,#efcf83);border:1.5px solid #b8893f;
  box-shadow:inset 0 1px 0 #fff8e2,0 2px 0 #7a4a20;transition:filter .12s,transform .08s}
.spg.spg-pixel .spg-detail .spg-exchange:hover{filter:brightness(1.04)}
.spg.spg-pixel .spg-detail .spg-exchange:active{transform:translateY(1px)}
.spg.spg-pixel .spg-detail .spg-exchange:disabled{opacity:.55;cursor:default}
.spg.spg-pixel .spg-detail .spg-exnote{font-size:9px;font-weight:700;color:#8a6a3c;line-height:1.3;flex:1 1 auto;min-width:0}
.spg.spg-pixel .spg-detail .spg-exnote b{color:#a2531a}

/* —— 空店：一张放在柜台上的奶油纸卡 —— */
.spg.spg-pixel .spg-empty{
  position:absolute;left:22px;right:22px;top:124px;bottom:66px;z-index:26;margin:0;padding:16px 14px;
  display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;
  background:
    radial-gradient(120% 90% at 50% 0%,rgba(255,255,255,.55),transparent 55%),
    linear-gradient(180deg,#fffaf0,#f4e6cd 72%,#ead8b8);
  border:2px solid #3a2414;border-radius:10px;
  box-shadow:0 8px 20px rgba(12,6,2,.5),inset 0 1px 0 #fff;
  animation:spgDetailIn .24s cubic-bezier(.2,.9,.3,1.2) both}
.spg.spg-pixel .spg-empty-emoji{font-size:30px;line-height:1;margin-bottom:7px;filter:drop-shadow(0 2px 2px rgba(80,50,20,.25));opacity:.95}
.spg.spg-pixel .spg-empty-t{font-family:'KaiTi','STKaiti','Microsoft YaHei UI',serif;font-size:17px;font-weight:900;color:#4a321c;margin-bottom:5px;letter-spacing:.6px}
.spg.spg-pixel .spg-empty-d{font-size:11px;color:#7a6248;line-height:1.6;max-width:220px}
.spg.spg-pixel .spg-empty-btn{
  margin-top:11px;height:32px;padding:0 16px;border-radius:7px;cursor:pointer;
  border:1.5px solid #6b3a12;color:#3a1c06;font-family:inherit;font-size:11.5px;font-weight:900;
  background:linear-gradient(180deg,#f6b565,#e07f26);
  box-shadow:inset 0 1px 0 rgba(255,244,220,.7),0 2px 0 #6b3a12}
.spg.spg-pixel .spg-empty-btn:hover{filter:brightness(1.05)}
.spg.spg-pixel .spg-empty-btn:active{transform:translateY(1px)}
.spg.spg-pixel .spg-empty-menu{
  margin-top:7px;padding:3px 10px;border-radius:6px;cursor:pointer;font-family:inherit;
  font-size:10px;font-weight:900;color:#7a4a20;background:transparent;border:1px dashed rgba(120,85,55,.4)}
.spg.spg-pixel .spg-empty-menu:hover{background:rgba(120,85,55,.07)}

/* —— 食材图鉴 / 菜单：翻开的一本奶油纸册 —— */
.spg.spg-pixel .spg-allwrap{
  position:absolute;left:0;right:0;top:92px;bottom:0;z-index:30;margin:0;padding:8px 10px 10px;
  display:flex;align-items:stretch;justify-content:center;
  background:linear-gradient(180deg,rgba(20,12,6,.72),rgba(12,7,3,.86));
  border-radius:0;overflow:hidden;animation:spgFadeIn .18s ease-out both}
@keyframes spgFadeIn{from{opacity:0}to{opacity:1}}
.spg.spg-pixel .spg-menubook{
  position:relative;flex:1 1 auto;min-height:0;display:flex;flex-direction:column;box-sizing:border-box;
  padding:8px 10px 9px;border:2px solid #3a2414;border-radius:9px;
  background:
    radial-gradient(110% 70% at 50% 0%,rgba(255,255,255,.55),transparent 60%),
    linear-gradient(180deg,#fffaf0,#f6e9d2 70%,#efdfc3);
  box-shadow:0 10px 24px rgba(0,0,0,.55),inset 0 1px 0 #fff;
  overflow-y:auto;scrollbar-width:thin;scrollbar-color:#c9a875 transparent;animation:spgMenuIn .24s cubic-bezier(.2,.9,.3,1.2) both}
@keyframes spgMenuIn{from{opacity:0;transform:translateY(10px) scale(.985)}to{opacity:1;transform:none}}
.spg.spg-pixel .spg-menubook::-webkit-scrollbar{width:5px}
.spg.spg-pixel .spg-menubook::-webkit-scrollbar-thumb{background:#c9a875;border-radius:9px}
.spg.spg-pixel .spg-all-head{
  display:flex;align-items:center;gap:6px;color:#3a2410;font-size:11px;font-weight:900;flex:0 0 auto;
  padding-bottom:5px;border-bottom:1px dashed rgba(150,110,60,.32)}
.spg.spg-pixel .spg-all-kicker{
  display:inline-flex;align-items:center;gap:4px;font-family:'KaiTi','STKaiti',serif;font-size:15px;
  font-weight:900;letter-spacing:1px;color:#4a2c14}
.spg.spg-pixel .spg-all-cnt{
  margin-left:2px;padding:1px 6px;border-radius:5px;background:#f3e2c0;border:1px solid #c9a96b;
  font-size:9px;font-weight:900;color:#7a5410;font-variant-numeric:tabular-nums;letter-spacing:.3px}
.spg.spg-pixel .spg-all-x{
  margin-left:auto;padding:3px 10px;border-radius:5px;border:1.5px solid #6b4526;background:linear-gradient(180deg,#fff2d6,#e8cfa0);
  color:#5a3410;font-family:inherit;font-size:9.5px;font-weight:900;cursor:pointer;
  box-shadow:0 1px 0 rgba(80,50,20,.3),inset 0 1px 0 #fff}
.spg.spg-pixel .spg-all-x:hover{filter:brightness(1.04)}
.spg.spg-pixel .spg-all-sub{
  flex:0 0 auto;display:flex;align-items:center;gap:7px;flex-wrap:wrap;
  padding:5px 0 6px;font-size:9px;color:#8a6a3c;font-weight:700;line-height:1.3}
.spg.spg-pixel .spg-all-sub .spg-legend-i{display:inline-flex;align-items:center;gap:3px}
.spg.spg-pixel .spg-all-sub .spg-legend-dot{width:6px;height:6px;border-radius:50%;display:inline-block}
.spg.spg-pixel .spg-all-sub .spg-legend-dot.common{background:#b0a79c}
.spg.spg-pixel .spg-all-sub .spg-legend-dot.rare{background:#5ba3e0}
.spg.spg-pixel .spg-all-sub .spg-legend-dot.epic{background:#a678d8}
.spg.spg-pixel .spg-all-sub .spg-legend-dot.legendary{background:#e3ae36}
.spg.spg-pixel .spg-all-sub .spg-all-tip{margin-left:auto;color:#a08a6a;font-weight:600}
.spg.spg-pixel .spg-grid{
  display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;flex:0 0 auto;margin:0;padding:0}
.spg.spg-pixel .spg-allwrap .spg-slot{
  position:relative;aspect-ratio:auto;height:84px;min-width:0;padding:5px 3px 4px;border-radius:7px;
  display:flex;flex-direction:column;align-items:center;justify-content:flex-start;gap:2px;
  background:linear-gradient(180deg,#fffdf8,#f6edda);border:1.5px solid #e2d3b8;
  box-shadow:inset 0 1px 0 #fff,0 1px 0 rgba(120,80,40,.12);
  transition:transform .12s cubic-bezier(.2,.9,.3,1.4),box-shadow .13s,border-color .13s;cursor:pointer;overflow:visible}
.spg.spg-pixel .spg-allwrap .spg-slot:hover{transform:translateY(-2px);box-shadow:0 5px 10px rgba(80,50,20,.18),inset 0 1px 0 #fff}
.spg.spg-pixel .spg-allwrap .spg-slot:active{transform:translateY(0) scale(.97)}
.spg.spg-pixel .spg-allwrap .spg-slot-art{
  width:48px;height:48px;flex:0 0 auto;display:flex;align-items:center;justify-content:center}
.spg.spg-pixel .spg-allwrap .spg-slot-art > span{width:100%!important;height:100%!important}
.spg.spg-pixel .spg-allwrap .spg-slot-art img{
  width:100%!important;height:100%!important;object-fit:contain;display:block;pointer-events:none;filter:drop-shadow(0 2px 2px rgba(80,50,20,.18))}
.spg.spg-pixel .spg-allwrap .spg-slot .spg-slot-name{
  font-size:10px;font-weight:900;color:#3a2410;line-height:1.15;white-space:nowrap;letter-spacing:.1px;max-width:100%;overflow:hidden;text-overflow:ellipsis}
.spg.spg-pixel .spg-allwrap .spg-slot .spg-slot-meta{
  font-size:8.5px;font-weight:800;line-height:1.1;color:#a08a6a;white-space:nowrap;letter-spacing:.1px}
.spg.spg-pixel .spg-allwrap .spg-slot .spg-slot-meta b{color:#b0561a;font-weight:900;font-variant-numeric:tabular-nums}
.spg.spg-pixel .spg-allwrap .spg-slot .spg-slot-rar{
  position:absolute;left:4px;top:4px;width:7px;height:7px;border-radius:50%;border:1px solid rgba(60,40,20,.25);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.5)}
.spg.spg-pixel .spg-allwrap .spg-slot .spg-slot-rar.common{background:#b0a79c}
.spg.spg-pixel .spg-allwrap .spg-slot .spg-slot-rar.rare{background:#5ba3e0}
.spg.spg-pixel .spg-allwrap .spg-slot .spg-slot-rar.epic{background:#a678d8}
.spg.spg-pixel .spg-allwrap .spg-slot .spg-slot-rar.legendary{background:#e3ae36}
.spg.spg-pixel .spg-allwrap .spg-slot.rare{border-color:#b9d6ee;background:linear-gradient(180deg,#fdfeff,#f0f6fc)}
.spg.spg-pixel .spg-allwrap .spg-slot.epic{border-color:#d4c2ee;background:linear-gradient(180deg,#fefcff,#f6f1fc)}
.spg.spg-pixel .spg-allwrap .spg-slot.legendary{border-color:#edd08d;background:linear-gradient(180deg,#fffdf5,#fdf5e3);box-shadow:inset 0 1px 0 #fff,0 0 10px rgba(245,190,80,.22)}
.spg.spg-pixel .spg-allwrap .spg-slot.unseen{filter:saturate(.55);opacity:.88}
.spg.spg-pixel .spg-allwrap .spg-slot.unseen:after{
  content:"未见过";position:absolute;right:3px;top:3px;padding:0 3px;border-radius:3px;
  background:rgba(80,60,40,.72);color:#fff7e6;font-size:7.5px;font-weight:800;line-height:11px;letter-spacing:.2px}
.spg.spg-pixel .spg-allwrap .spg-slot.seen:not(.owned):after{
  content:"吃完了";position:absolute;right:3px;top:3px;padding:0 3px;border-radius:3px;
  background:rgba(160,110,60,.78);color:#fff7e6;font-size:7.5px;font-weight:800;line-height:11px;letter-spacing:.2px}
.spg.spg-pixel .spg-allwrap .spg-slot .spg-count{
  position:absolute;right:-3px;top:-4px;bottom:auto;min-width:15px;height:15px;padding:0 4px;border-radius:9px;
  background:#fff7e8;border:1.5px solid #7a4a20;color:#5a3410;font-size:9px;font-weight:900;
  line-height:12px;text-align:center;box-shadow:0 1px 0 rgba(20,10,4,.35);font-variant-numeric:tabular-nums}
.spg.spg-pixel .spg-allwrap .spg-slot .spg-new{
  left:-3px;top:-4px;padding:0 3px;border-radius:4px;font-size:7.5px;line-height:11px;
  background:linear-gradient(180deg,#ff7a6e,#d9362b);border:1px solid #7a1f16}
.spg.spg-pixel .spg-all-foot{
  flex:0 0 auto;display:flex;align-items:center;justify-content:center;gap:5px;padding-top:6px;
  font-size:9px;font-weight:700;color:#a08a6a;letter-spacing:.2px}
.spg.compact.spg-pixel .spg-allwrap{padding:5px 7px 6px}
.spg.compact.spg-pixel .spg-allwrap .spg-slot{height:62px;padding:3px 2px 2px;gap:0}
.spg.compact.spg-pixel .spg-allwrap .spg-slot-art{width:30px;height:30px}
.spg.compact.spg-pixel .spg-allwrap .spg-slot-name{font-size:9px}
.spg.compact.spg-pixel .spg-allwrap .spg-slot-meta{font-size:7.5px}
.spg.compact.spg-pixel .spg-allwrap .spg-slot .spg-slot-rar{width:6px;height:6px;left:3px;top:3px}
.spg.compact.spg-pixel .spg-all-sub{padding:2px 0 3px;font-size:8.5px}
.spg.compact.spg-pixel .spg-all-foot{padding-top:3px;font-size:8px}
.spg.compact.spg-pixel .spg-menubook{padding:6px 8px 7px}

/* —— 底部操作栏 —— */
.spg.spg-pixel .spg-actions{
  position:absolute;left:0;right:0;bottom:0;z-index:22;height:50px;margin:0;padding:8px 12px;
  display:flex;gap:8px;align-items:center;box-sizing:border-box;
  background:
    repeating-linear-gradient(90deg,rgba(0,0,0,.14) 0 1px,transparent 1px 22px),
    linear-gradient(180deg,#4a2e18,#2c1a0d 68%,#21130a);
  border-top:2px solid #6b4526;
  box-shadow:inset 0 1px 0 rgba(255,200,140,.22),0 -3px 8px rgba(0,0,0,.3);gap:8px}
.spg.spg-pixel .spg-actions .spg-btn{
  flex:1;height:34px;border-radius:6px;border:1.5px solid #24150b;
  background:linear-gradient(180deg,#5a3a20,#33200f);color:#ffecc8;
  font-family:inherit;font-size:12px;font-weight:900;letter-spacing:.3px;
  text-shadow:1px 1px 0 #1e120a;box-shadow:inset 0 1px 0 rgba(255,220,170,.2),0 2px 0 #150c05;
  display:flex;align-items:center;justify-content:center;gap:6px;overflow:hidden;
  transition:transform .09s,filter .12s}
.spg.spg-pixel .spg-actions .spg-btn:before{display:none}
.spg.spg-pixel .spg-actions .spg-btn.primary{
  flex:1.55;border-color:#5a2e10;
  background:linear-gradient(180deg,#f7b764,#e88528 58%,#d9761f);color:#3a1a05;
  text-shadow:0 1px 0 rgba(255,240,210,.5);
  box-shadow:inset 0 1px 0 rgba(255,246,226,.7),0 2px 0 #6b3a12,0 4px 10px rgba(120,50,10,.3)}
.spg.spg-pixel .spg-actions .spg-btn:hover{filter:brightness(1.05)}
.spg.spg-pixel .spg-actions .spg-btn.primary:active{transform:translateY(2px);box-shadow:0 1px 0 #6b3a12}
.spg.spg-pixel .spg-actions .spg-btn:disabled{opacity:.55;filter:saturate(.55);cursor:default;box-shadow:inset 0 1px 0 rgba(255,220,170,.12)}

/* 喂食失败/投放提示：贴底浮在操作栏上方，不再被场景吞掉 */
.spg.spg-pixel .spg-note{
  position:absolute;left:16px;right:16px;bottom:58px;z-index:31;margin:0;padding:7px 10px;border-radius:8px;
  text-align:center;font-size:11px;font-weight:800;line-height:1.4;color:#7a2f12;
  background:linear-gradient(180deg,#fff6e4,#fbe7c8);border:1.5px solid #c98a4b;
  box-shadow:0 4px 12px rgba(20,10,4,.42),inset 0 1px 0 #fff;pointer-events:none}
/* 成就 / 里程碑 / 离线 / 首次引导：全部抬成可读的顶部浮层 */
.spg.spg-pixel .spg-achieve,
.spg.spg-pixel .spg-milestone,
.spg.spg-pixel .spg-offline,
.spg.spg-pixel .spg-guide{
  position:absolute;left:12px;right:12px;top:98px;z-index:32;margin:0;
  border:1.5px solid #3a2414;border-radius:8px;
  background:linear-gradient(180deg,#fffaf0,#f5e7cd);color:#4a321c;
  box-shadow:0 6px 16px rgba(12,6,2,.45),inset 0 1px 0 #fff;
  animation:spgDetailIn .22s cubic-bezier(.2,.9,.3,1.2) both}
.spg.spg-pixel .spg-achieve{padding:10px 12px;text-align:center}
.spg.spg-pixel .spg-achieve-t{font-family:'KaiTi','STKaiti',serif;font-size:16px;font-weight:900;color:#8a5a10;margin-bottom:3px}
.spg.spg-pixel .spg-achieve-d{font-size:10.5px;color:#7a6248;line-height:1.55}
.spg.spg-pixel .spg-achieve-ok{margin-top:7px;padding:4px 14px;border-radius:6px;border:1.5px solid #b8893f;background:linear-gradient(180deg,#fbe3a8,#edc96f);color:#4a3200;font-family:inherit;font-size:10.5px;font-weight:900;cursor:pointer;box-shadow:inset 0 1px 0 #fff8e2,0 2px 0 #7a4a20}
.spg.spg-pixel .spg-milestone{padding:8px 10px;display:flex;align-items:center;justify-content:center;gap:8px;font-size:11px;font-weight:900;color:#7a5410}
.spg.spg-pixel .spg-milestone-ok{padding:3px 10px;border-radius:6px;border:1.5px solid #b8893f;background:linear-gradient(180deg,#fbe3a8,#edc96f);color:#4a3200;font-family:inherit;font-size:10px;font-weight:900;cursor:pointer}
.spg.spg-pixel .spg-offline{padding:8px 10px;text-align:center;font-size:11px;font-weight:800;color:#8a4a12;background:linear-gradient(180deg,#fff4dc,#fbe3bd);border-color:#c98a4b}
.spg.spg-pixel .spg-guide{padding:10px 12px;line-height:1.65;font-size:10.5px;color:#6b5747}
.spg.spg-pixel .spg-guide-t{font-size:12px;font-weight:900;color:#8a4b12;margin-bottom:3px}
.spg.spg-pixel .spg-guide-ok{margin-top:7px;width:100%;height:28px;border-radius:6px;cursor:pointer;border:1.5px solid #b8893f;background:linear-gradient(180deg,#fbe3a8,#edc96f);color:#4a3200;font-family:inherit;font-size:11px;font-weight:900}
.spg.spg-pixel .spg-guide-ok:hover{filter:brightness(1.04)}

/* —— 饭点转盘：保留 190px 盘面几何，只升级舞台与奖品卡 —— */
.spg.spg-pixel .spg-wheelwrap{
  position:absolute;left:0;right:0;top:92px;bottom:50px;z-index:18;margin:0;
  display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;
  background:radial-gradient(circle at 50% 44%,rgba(30,18,9,.42),rgba(10,6,3,.78) 78%);
  animation:spgFadeIn .2s ease-out both}
.spg.spg-pixel .spg-wheelboard{
  position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;
  box-sizing:content-box;width:190px;padding:10px 13px 13px;
  background:
    radial-gradient(circle at 0 0,rgba(46,25,10,.34),transparent 22px),
    radial-gradient(circle at 100% 0,rgba(46,25,10,.28),transparent 22px),
    radial-gradient(circle at 0 100%,rgba(46,25,10,.3),transparent 22px),
    radial-gradient(circle at 100% 100%,rgba(46,25,10,.34),transparent 22px),
    radial-gradient(circle at 9px 9px,#fff4d2 0 1.1px,#d8ae66 1.6px,#7c5327 2.8px,rgba(30,16,6,.6) 3.4px,transparent 3.8px),
    radial-gradient(circle at calc(100% - 9px) 9px,#fff4d2 0 1.1px,#d8ae66 1.6px,#7c5327 2.8px,rgba(30,16,6,.6) 3.4px,transparent 3.8px),
    radial-gradient(circle at 9px calc(100% - 9px),#fff4d2 0 1.1px,#d8ae66 1.6px,#7c5327 2.8px,rgba(30,16,6,.6) 3.4px,transparent 3.8px),
    radial-gradient(circle at calc(100% - 9px) calc(100% - 9px),#fff4d2 0 1.1px,#d8ae66 1.6px,#7c5327 2.8px,rgba(30,16,6,.6) 3.4px,transparent 3.8px),
    radial-gradient(ellipse 120px 30px at 24% 20%,rgba(122,76,36,.18),transparent 72%),
    radial-gradient(ellipse 90px 26px at 76% 78%,rgba(110,66,28,.16),transparent 72%),
    radial-gradient(ellipse 2.4px 1.8px at 88% 30%,rgba(66,38,14,.55) 0 60%,transparent 72%),
    linear-gradient(90deg,transparent calc(33.4% - .5px),rgba(58,34,14,.38) calc(33.4% - .5px) calc(33.4% + .5px),transparent calc(33.4% + .5px),transparent calc(66.6% - .5px),rgba(58,34,14,.38) calc(66.6% - .5px) calc(66.6% + .5px),transparent calc(66.6% + .5px)),
    repeating-linear-gradient(179deg,rgba(70,42,18,.16) 0 1px,transparent 1px 4px),
    repeating-linear-gradient(178.2deg,rgba(60,35,14,.08) 0 2px,transparent 2px 9px),
    repeating-linear-gradient(180.7deg,rgba(255,236,200,.1) 0 1px,transparent 1px 7px),
    linear-gradient(125deg,rgba(255,242,214,.22),rgba(255,242,214,0) 42%,rgba(50,28,10,.2)),
    linear-gradient(180deg,#bb8b52,#a97640 55%,#8f5d2d);
  border:2px solid #3a2412;border-radius:7px;
  box-shadow:inset 0 0 0 1px rgba(255,230,190,.35),inset 2px 0 0 rgba(255,235,200,.22),
    inset 0 -3px 5px rgba(50,28,10,.35),0 9px 18px rgba(10,6,2,.55),0 1px 0 rgba(0,0,0,.4)}
.spg.spg-pixel .spg-wheelboard:before{content:"";position:absolute;inset:3px;border-radius:5px;pointer-events:none;border:1px solid rgba(255,238,206,.3);box-shadow:0 0 0 1px rgba(58,34,14,.42),inset 0 0 12px rgba(40,22,8,.16)}
.spg.spg-pixel .spg-wheelhead{
  position:relative;z-index:2;display:flex;flex-direction:column;align-items:center;gap:1px;margin-bottom:5px;text-align:center;pointer-events:none}
.spg.spg-pixel .spg-wheelhead-t{
  font-family:'KaiTi','STKaiti','Microsoft YaHei UI',serif;font-size:14px;font-weight:900;color:#3a2410;letter-spacing:1.6px;
  text-shadow:0 1px 0 rgba(255,240,210,.6)}
.spg.spg-pixel .spg-wheelhead-s{font-size:8.5px;font-weight:800;color:#7a4a20;letter-spacing:.5px;opacity:.9}
.spg.spg-pixel .spg-wheelboard .spg-prize{
  position:relative;z-index:6;box-sizing:border-box;width:216px;padding:12px 12px 11px;margin:0;
  display:flex;flex-direction:column;align-items:center;gap:5px;text-align:center;
  background:
    radial-gradient(120% 90% at 50% 0%,rgba(255,255,255,.9),transparent 60%),
    linear-gradient(180deg,#fffdf7,#fbf0d9 58%,#f0dfc0);
  border:2px solid #4a2c14;border-radius:10px;
  box-shadow:0 0 0 1px #d8b170,0 10px 20px rgba(10,6,2,.5),inset 0 1px 0 #fff;
  animation:spgPrizeIn .36s cubic-bezier(.18,.9,.28,1.25) both}
@keyframes spgPrizeIn{0%{opacity:0;transform:translateY(10px) scale(.86) rotate(-1.4deg)}100%{opacity:1;transform:none}}
.spg.spg-pixel .spg-wheelboard .spg-prize:before{
  content:"";position:absolute;inset:-22px;z-index:-1;pointer-events:none;border-radius:50%;
  background:repeating-conic-gradient(from 0deg,rgba(255,220,140,.34) 0 7deg,transparent 7deg 19deg);
  -webkit-mask:radial-gradient(circle,transparent 38%,#000 60%,transparent 82%);
  mask:radial-gradient(circle,transparent 38%,#000 60%,transparent 82%);
  animation:spgRays 14s linear infinite}
@keyframes spgRays{to{transform:rotate(360deg)}}
.spg.spg-pixel .spg-prize-kicker{font-size:9px;font-weight:900;letter-spacing:3.4px;color:#9a6428;margin-top:-1px}
.spg.spg-pixel .spg-prize-pic{
  width:86px;height:86px;border-radius:18px;overflow:hidden;display:flex;align-items:center;justify-content:center;
  background:radial-gradient(circle at 42% 30%,#fffefb,#fdf6e8 56%,#f1e2c4);
  border:2px solid #c09a5c;box-shadow:inset 0 1px 1px rgba(255,255,255,.95),inset 0 -2px 3px rgba(150,105,60,.14),0 2px 4px rgba(120,80,40,.14)}
.spg.spg-pixel .spg-prize-pic img{width:82px;height:82px;object-fit:contain;display:block}
.spg.spg-pixel .spg-prize-name{font-size:19px;font-weight:900;color:#3a2410;text-shadow:0 1px 0 rgba(255,255,255,.65);line-height:1.15;letter-spacing:.3px}
.spg.spg-pixel .spg-prize-meta{
  display:inline-flex;align-items:center;gap:4px;padding:2px 9px;border-radius:999px;
  font-size:9.5px;font-weight:900;color:#fff;letter-spacing:.3px;
  background:linear-gradient(180deg,#c9b39a,#9a8672);box-shadow:inset 0 1px 0 rgba(255,255,255,.35)}
.spg.spg-pixel .spg-prize-meta.rare{background:linear-gradient(180deg,#7cbdf0,#3b82c4)}
.spg.spg-pixel .spg-prize-meta.epic{background:linear-gradient(180deg,#c09ae8,#8b56c9)}
.spg.spg-pixel .spg-prize-meta.legendary{background:linear-gradient(180deg,#f9d574,#d19712);color:#4a3200}
.spg.spg-pixel .spg-prize-desc{font-family:'KaiTi','STKaiti',serif;font-size:10.5px;color:#7a6248;line-height:1.35;max-width:190px}
.spg.spg-pixel .spg-prize-btn{
  margin-top:3px;padding:5px 22px;font-family:inherit;font-size:11.5px;font-weight:900;cursor:pointer;border-radius:5px;
  border:1.5px solid #6b4526;background:linear-gradient(180deg,#f6d79f,#d6ac69 55%,#b8893f);color:#3a2410;
  box-shadow:inset 0 1px 0 rgba(255,248,226,.7),0 2px 0 #3a2113;transition:filter .12s,transform .08s}
.spg.spg-pixel .spg-prize-btn:hover{filter:brightness(1.05)}
.spg.spg-pixel .spg-prize-btn:active{transform:translateY(2px);box-shadow:0 0 0 #3a2113}

/* 转盘原有几何（190 / 65 / 指针 / 中心钮）不动，只调表面 */
.spg.spg-pixel .spg-wheelring{width:190px;height:190px;flex:0 0 auto}
.spg.spg-pixel .spg-wheeldisc{position:absolute;inset:0}
.spg.spg-pixel .spg-wheeldisc.spinning{transition:transform 1.8s cubic-bezier(.16,1,.3,1)}
.spg.spg-pixel .spg-wheeldisc.spinning .spg-segpos{transition:transform 1.8s cubic-bezier(.16,1,.3,1)}
.spg.spg-pixel .spg-segpos{
  background:radial-gradient(circle at 42% 30%,#fffdf7,#f8ead1 56%,#e7cfa8);
  border:1px solid #b28a58;box-shadow:0 2px 3px rgba(20,10,4,.3),inset 0 1px 1px rgba(255,255,255,.95),inset 0 -2px 3px rgba(150,105,60,.22),0 0 0 1px rgba(255,250,238,.35)}
.spg.spg-pixel .spg-segpos img{width:24px;height:24px;object-fit:contain;border-radius:50%}
.spg.spg-pixel .spg-wheelfoot{
  position:relative;display:flex;align-items:center;justify-content:center;gap:9px;max-width:100%;padding:4px 17px;border-radius:5px;
  background:linear-gradient(180deg,#58391d,#37200f 62%,#241407);border:1px solid #150c05;
  box-shadow:inset 0 1px 0 rgba(255,228,184,.28),inset 0 -2px 3px rgba(0,0,0,.45),0 2px 6px rgba(0,0,0,.45)}
.spg.spg-pixel .spg-wheelmsg{color:#ffecc8;font-size:11px;font-weight:800;line-height:13px;letter-spacing:.4px;white-space:nowrap}
.spg.spg-pixel .spg-wheelmsg.dim{color:rgba(255,236,200,.68);font-weight:600}
.spg.spg-pixel .spg-wheelmsg-l1{font-variant-numeric:tabular-nums}
.spg.spg-pixel .spg-wheelclose{
  font-family:inherit;font-size:10px;font-weight:900;color:#3a2410;padding:2px 9px;border:1px solid #6b4526;border-radius:3px;
  background:linear-gradient(180deg,#f2d79f,#d6ac69 55%,#b8893f);cursor:pointer;letter-spacing:.5px;
  box-shadow:inset 0 1px 0 rgba(255,248,226,.7),0 1px 0 #3a2113}
.spg.spg-pixel .spg-wheelclose:hover{filter:brightness(1.08)}

/* 小屏 / 降动效 */
@media (prefers-reduced-motion: reduce){
  .spg.spg-pixel .spg-chef .cs-svg,
  .spg.spg-pixel .spg-chef .cs-eyes,
  .spg.spg-pixel .spg-stars i,
  .spg.spg-pixel .spg-ambient i,
  .spg.spg-pixel .spg-scene .spg-ambient:before,
  .spg.spg-pixel .spg-scene .spg-ambient:after,
  .spg.spg-pixel .spg-wheelboard .spg-prize:before{animation:none!important}
  .spg.spg-pixel .spg-scene .spg-ambient i.stm{opacity:.35;transform:translateY(-10px) scale(1.15)}
  .spg.spg-pixel .spg-chef,.spg.spg-pixel .spg-chef .cs-svg{transition:none!important}
}
`;

    /** 注入食堂 V4 皮肤（页面只注入一次；必须晚于 PANEL_CSS 才能覆盖旧像素规则） */
    function ensureCanteenV4Css() {
      try {
        if (typeof document === 'undefined' || !document.head) return;
        if (document.getElementById('sharkpig-games-canteen-v4-css')) return;
        const el = document.createElement('style');
        el.id = 'sharkpig-games-canteen-v4-css';
        el.textContent = CANTEEN_V4_CSS;
        document.head.appendChild(el);
      } catch {
        /* ignore */
      }
    }
