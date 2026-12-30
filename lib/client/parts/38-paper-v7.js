    /* ═══════════════════════════════════════════════════════════════════════════
     * V7 · 纸品工坊（38-paper-v7.js）
     * 旅行手账拼贴 / 三叶草小摊 / 小邮筒 共用的纸感样式、轻量 WebAudio、几个纯函数。
     * 服务手账、小铺、信箱和归来明信片的回信纸条；类名一律 tw7-*。
     * 不读写后端；不写长文；不出现整页滚动 / 嵌套滚动。
     * ═══════════════════════════════════════════════════════════════════════════ */

    var TW7_API = (typeof API !== 'undefined' && API) ? API : '/sharkpig-games';
    var TW7_SOUND_KEY = 'tw7-sound';

    function tw7Str(v) { return v == null ? '' : String(v); }
    function tw7Num(v, fallback) { var n = Number(v); return Number.isFinite(n) ? n : fallback; }
    function tw7List(v) { return Array.isArray(v) ? v : []; }
    function tw7Clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }
    function tw7Art(name) { return TW7_API + '/life/art/' + String(name || '').replace(/^\/+/, ''); }
    function tw7DateText(at) {
      var ms = tw7Num(at, 0);
      if (!ms) return '';
      try { var d = new Date(ms); return (d.getMonth() + 1) + '月' + d.getDate() + '日'; } catch (e) { return ''; }
    }
    function tw7Hash(str) {
      var s = String(str == null ? '' : str);
      var h = 2166136261;
      for (var i = 0; i < s.length; i += 1) { h ^= s.charCodeAt(i); h = Math.imul ? Math.imul(h, 16777619) : ((h * 16777619) | 0); }
      return h >>> 0;
    }

    /* ── 声音：纸页、图钉、布袋、三叶草…全是短小的 WebAudio 合成，不加载任何文件 ── */
    function tw7PrefersReduced() {
      try {
        return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
          && window.matchMedia('(prefers-reduced-motion: reduce)').matches === true;
      } catch (e) { return false; }
    }
    function tw7SoundOn() {
      // V7 统一静音键是 tw-sfx（on/off；album/gacha 也用它）；旧 tw7-sound 只做迁移兜底。
      try {
        if (typeof localStorage === 'undefined') return true;
        var sfx = localStorage.getItem('tw-sfx');
        if (sfx === 'off') return false;
        if (sfx === 'on') return true;
        return localStorage.getItem(TW7_SOUND_KEY) !== '0';
      } catch (e) { return true; }
    }
    function tw7SetSound(on) {
      try {
        if (typeof localStorage === 'undefined') return;
        localStorage.setItem('tw-sfx', on ? 'on' : 'off');
        localStorage.setItem(TW7_SOUND_KEY, on ? '1' : '0');   // 给旧版本/旧缓存留个兼容值
        localStorage.setItem('tw-gacha-mute', on ? '0' : '1'); // 旧扭蛋静音键一起清，避免双 key 打架
      } catch (e) { /* ignore */ }
    }
    var tw7Ctx = null;
    function tw7AudioCtx() {
      try {
        if (tw7Ctx) return tw7Ctx;
        if (typeof window === 'undefined') return null;
        var AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        tw7Ctx = new AC();
        return tw7Ctx;
      } catch (e) { return null; }
    }
    function tw7Sfx(kind) {
      if (!tw7SoundOn()) return;
      var ctx = tw7AudioCtx();
      if (!ctx) return;
      try {
        if (ctx.state === 'suspended' && typeof ctx.resume === 'function') { try { ctx.resume(); } catch (e0) { /* ignore */ } }
        var t = tw7Num(ctx.currentTime, 0);
        var master = ctx.createGain();
        master.gain.value = 0.55;
        master.connect(ctx.destination);
        function tone(freq, at, dur, type, vol, to) {
          try {
            var o = ctx.createOscillator(); var g = ctx.createGain();
            o.type = type || 'sine';
            o.frequency.setValueAtTime(freq, t + at);
            if (to) o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + at + dur);
            g.gain.setValueAtTime(0.0001, t + at);
            g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + at + 0.014);
            g.gain.exponentialRampToValueAtTime(0.0001, t + at + dur);
            o.connect(g); g.connect(master); o.start(t + at); o.stop(t + at + dur + 0.03);
          } catch (e1) { /* ignore */ }
        }
        function noise(at, dur, hz, q, vol) {
          try {
            var len = Math.max(1, Math.floor(ctx.sampleRate * dur));
            var buf = ctx.createBuffer(1, len, ctx.sampleRate);
            var data = buf.getChannelData(0);
            for (var i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
            var src = ctx.createBufferSource(); src.buffer = buf;
            var f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = hz; f.Q.value = q || 0.7;
            var g = ctx.createGain();
            g.gain.setValueAtTime(0.0001, t + at);
            g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + at + 0.02);
            g.gain.exponentialRampToValueAtTime(0.0001, t + at + dur);
            src.connect(f); f.connect(g); g.connect(master); src.start(t + at);
          } catch (e2) { /* ignore */ }
        }
        if (kind === 'flip') { noise(0, 0.2, 2200, 0.8, 0.17); noise(0.07, 0.19, 900, 0.9, 0.11); }
        else if (kind === 'pin') { tone(190, 0, 0.1, 'sine', 0.14, 130); noise(0, 0.05, 1400, 1, 0.06); }
        else if (kind === 'bag') { tone(120, 0, 0.16, 'sine', 0.22, 70); noise(0, 0.09, 480, 0.8, 0.11); }
        else if (kind === 'clover') { tone(880, 0, 0.1, 'triangle', 0.09, 1320); tone(1320, 0.05, 0.12, 'sine', 0.06, 1760); }
        else if (kind === 'coin') { tone(1560, 0, 0.09, 'triangle', 0.07, 1900); tone(1180, 0.05, 0.12, 'sine', 0.06, 1320); }
        else if (kind === 'stamp') { tone(96, 0, 0.16, 'sine', 0.2, 60); noise(0, 0.06, 800, 1.2, 0.08); }
        else if (kind === 'letter') { noise(0, 0.22, 2600, 0.7, 0.11); noise(0.09, 0.16, 1200, 1, 0.07); }
        else if (kind === 'error') { tone(180, 0, 0.12, 'triangle', 0.1, 140); tone(150, 0.11, 0.16, 'triangle', 0.09, 110); }
        else { tone(520, 0, 0.055, 'sine', 0.06); }
      } catch (e) { /* 声音永远只是点缀，不能影响操作 */ }
    }

    /* ── 小图标：三叶草（inline SVG，不依赖 emoji 字体） ── */
    function Tw7Clover(props) {
      var p = props || {};
      var leaf = 'M12 12.4C9.6 8.7 5.2 8.1 5.2 5.4 5.2 3.2 8 2.4 9.6 4 10.7 5.1 11.6 6.8 12 8.2 12.4 6.8 13.3 5.1 14.4 4 16 2.4 18.8 3.2 18.8 5.4 18.8 8.1 14.4 8.7 12 12.4Z';
      return h('svg', { className: p.className || 'tw7-clover', viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false' },
        h('g', { fill: 'currentColor' },
          h('path', { d: leaf }),
          h('path', { d: leaf, transform: 'rotate(120 12 12)' }),
          h('path', { d: leaf, transform: 'rotate(240 12 12)' }),
        ),
        h('path', { d: 'M12 12.4C12 15.6 12.5 18.4 14.4 20.8', fill: 'none', stroke: 'currentColor', strokeWidth: '1.7', strokeLinecap: 'round' }),
      );
    }

    /* ── 图：主图坏了换 fallback，再坏给 fallbackNode（emoji / 手绘占位） ── */
    function Tw7Img(props) {
      var p = props || {};
      var cands = [p.src, p.fallbackSrc].filter(Boolean);
      var st = React.useState(0); var bad = st[0]; var setBad = st[1];
      React.useEffect(function () { setBad(0); }, [p.src, p.fallbackSrc]);
      var src = cands[bad] || '';
      if (!src || bad >= cands.length) return p.fallbackNode || null;
      return h('img', {
        className: p.className, src: src, alt: p.alt || '', draggable: false,
        loading: p.eager ? 'eager' : 'lazy',
        onError: function () { setBad(function (n) { return n + 1; }); },
      });
    }

    /* ── 钱包数字滚动：浏览器里用 rAF 慢慢滚；无 rAF / reduced-motion 时直接给目标值 ── */
    function tw7CanRoll() {
      return !tw7PrefersReduced() && typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function';
    }
    function tw7UseRollingNumber(target) {
      var tgt = Math.max(0, Math.round(tw7Num(target, 0)));
      var st = React.useState(tgt); var shown = st[0]; var setShown = st[1];
      var fromRef = React.useRef(tgt);
      var rafRef = React.useRef(0);
      var roll = tw7CanRoll();
      React.useEffect(function () {
        if (!roll) { fromRef.current = tgt; setShown(tgt); return undefined; }
        var from = fromRef.current;
        if (from === tgt) { setShown(tgt); return undefined; }
        var start = 0; var dur = 420;
        var tick = function (ts) {
          if (!start) start = ts;
          var k = Math.min(1, (ts - start) / dur);
          var e = 1 - Math.pow(1 - k, 3);
          setShown(Math.round(from + (tgt - from) * e));
          if (k < 1) { try { rafRef.current = window.requestAnimationFrame(tick); } catch (e1) { setShown(tgt); fromRef.current = tgt; } }
          else { fromRef.current = tgt; }
        };
        try { rafRef.current = window.requestAnimationFrame(tick); } catch (e2) { setShown(tgt); fromRef.current = tgt; }
        /* 保险：无头/后台标签页 rAF 可能不推进，0.52s 后必落到目标值 */
        var fallback = window.setTimeout(function () { fromRef.current = tgt; setShown(tgt); }, 520);
        return function () {
          try { if (typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(rafRef.current); } catch (e3) { /* ignore */ }
          try { if (typeof window.clearTimeout === 'function') window.clearTimeout(fallback); } catch (e4) { /* ignore */ }
          fromRef.current = tgt;
        };
      }, [tgt]);
      return roll ? shown : tgt;
    }

    /* ═══════════════════════════════════════════════════════════════════════════
     * CSS · 通用 veil / 手账拼贴
     * ═══════════════════════════════════════════════════════════════════════════ */
    PANEL_CSS += `
/* ───────── V7 · 纸品 veil 基础 ───────── */
.tw7-veil{position:fixed;inset:0;z-index:2147483500;display:flex;align-items:center;justify-content:center;padding:10px;overflow:hidden;
  font-family:"Microsoft YaHei UI","Segoe UI",sans-serif;color:#3d2f22;user-select:none;-webkit-user-select:none;
  background:radial-gradient(ellipse at 42% 34%,rgba(96,72,42,.48),rgba(22,16,10,.87));
  backdrop-filter:blur(5px) saturate(.82);-webkit-backdrop-filter:blur(5px) saturate(.82);animation:tw7-veil-in .22s ease-out both}
.tw7-veil *{box-sizing:border-box}
.tw7-veil:focus{outline:none}
.tw7-veil button{font-family:inherit}
.tw7-veil img{-webkit-user-drag:none}
.tw7-veil ::selection{background:rgba(186,120,70,.28)}
@keyframes tw7-veil-in{from{opacity:0}to{opacity:1}}
@keyframes tw7-pop{from{opacity:0;transform:translateY(10px) scale(.985)}to{opacity:1;transform:none}}
@keyframes tw7-fade{from{opacity:.2}to{opacity:1}}
.tw7-clover{display:inline-block;width:1em;height:1em;vertical-align:-.14em}

/* ───────── V7 · 旅行手账：一本摊开的拼贴簿 ───────── */
.tw7-book{position:relative;width:min(880px,calc(100vw - 16px));height:min(700px,calc(100vh - 16px));
  border-radius:16px;padding:12px 14px 10px 30px;
  background:
    linear-gradient(150deg,rgba(255,236,200,.16),rgba(255,236,200,0) 42%),
    repeating-linear-gradient(90deg,rgba(0,0,0,.055) 0 1px,rgba(0,0,0,0) 1px 5px),
    linear-gradient(160deg,#5e4b37 0%,#463625 48%,#31251a 100%);
  box-shadow:0 36px 90px rgba(0,0,0,.62),0 4px 14px rgba(0,0,0,.42),inset 0 0 0 1px rgba(255,226,180,.15),inset 0 1px 0 rgba(255,236,205,.2);
  animation:tw7-pop .28s cubic-bezier(.2,.9,.3,1.04) both}
.tw7-stitch{position:absolute;inset:5px;border-radius:12px;border:1px dashed rgba(240,214,168,.28);pointer-events:none}
.tw7-rings{position:absolute;left:9px;top:48px;bottom:44px;width:30px;display:flex;flex-direction:column;justify-content:space-between;z-index:6;pointer-events:none}
.tw7-rings i{display:block;height:9px;border-radius:99px;background:linear-gradient(180deg,#fbf0cf 0%,#cbb386 32%,#8a6f45 52%,#5a4527 60%,#b29763 82%,#f3e3bb 100%);
  box-shadow:0 2px 2px rgba(0,0,0,.55),inset 0 1px 0 rgba(255,255,255,.7);position:relative}
.tw7-rings i:before{content:"";position:absolute;left:6px;top:-4px;width:12px;height:17px;border-radius:50%;box-shadow:inset 0 0 0 2px rgba(36,25,14,.5);z-index:-1}
.tw7-page{position:relative;z-index:1;width:100%;height:100%;border-radius:5px 9px 9px 5px;display:flex;flex-direction:column;
  padding:12px 16px 8px 12px;overflow:hidden;
  background:
    radial-gradient(120% 100% at 10% 0%,rgba(255,252,242,.96),rgba(255,252,242,0) 52%),
    radial-gradient(80% 70% at 92% 96%,rgba(184,146,84,.3),transparent 62%),
    radial-gradient(50% 40% at 66% 10%,rgba(255,244,220,.7),transparent 70%),
    linear-gradient(168deg,#fbf4e3 0%,#f5e9d0 46%,#eedebf 100%);
  box-shadow:inset 0 0 48px rgba(112,78,32,.17),inset 0 0 0 1px rgba(255,255,255,.55),0 0 0 1px rgba(64,44,22,.55);
  color:#3b2d20}
.tw7-grain{position:absolute;inset:0;z-index:0;pointer-events:none;opacity:.6;mix-blend-mode:multiply;
  background-image:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='150' height='150'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.82' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 .34 0 0 0 0 .26 0 0 0 0 .16 0 0 0 .5 0'/></filter><rect width='150' height='150' filter='url(%23n)'/></svg>")}
.tw7-jhead{position:relative;z-index:5;flex:0 0 auto;display:flex;align-items:flex-end;justify-content:space-between;gap:10px;padding:0 2px 5px 2px}
.tw7-jhead-l{min-width:0;display:flex;flex-direction:column;gap:1px}
.tw7-jkicker{display:flex;align-items:center;gap:6px;color:#8a6c47;font-weight:700;line-height:1.3}
.tw7-jkicker-t{font-family:"KaiTi","STKaiti","Kaiti SC",serif;font-size:12.5px;letter-spacing:.32em;color:#5d472e;font-weight:400}
.tw7-jkicker .tw7-clover{width:13px;height:13px;color:#7f9052;transform:rotate(-12deg);flex:0 0 auto}
.tw7-jkicker small.tw7-jhintline{font-family:"KaiTi",serif;font-size:11px;letter-spacing:.08em;color:#a58a62;font-weight:400;white-space:nowrap;transition:opacity .45s ease}
.tw7-jkicker small.tw7-jhintline.is-off{opacity:0}
/* away 时日记本变手账：页头小签 */
.tw7-jkicker .tw7-jaway{font-family:"KaiTi",serif;font-size:10px;font-weight:400;letter-spacing:.05em;color:#a06b3d;white-space:nowrap}
.tw7-jtitle{display:flex;align-items:baseline;gap:9px;flex-wrap:wrap;min-width:0}
.tw7-jtitle b{font-family:"KaiTi","STKaiti","Kaiti SC",serif;font-size:25px;line-height:1.02;font-weight:400;color:#3a2a1b;letter-spacing:.02em;white-space:nowrap}
.tw7-jtitle em{font-family:"FangSong","STFangsong",serif;font-style:normal;font-size:13px;color:#7c6040;letter-spacing:.04em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:290px}
.tw7-jhead-r{display:flex;align-items:center;gap:6px;flex:0 0 auto;padding-bottom:1px}
.tw7-jdate{font-family:"KaiTi",serif;font-size:12px;color:#8a6c47;letter-spacing:.08em;margin-right:2px;white-space:nowrap}
.tw7-round{width:28px;height:28px;border-radius:50%;border:1px solid rgba(140,104,62,.5);background:radial-gradient(circle at 34% 28%,#fffdf5,#f2e4c6);color:#6f5638;
  font-size:14px;line-height:1;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;box-shadow:0 1px 2px rgba(80,55,20,.2),inset 0 1px 0 rgba(255,255,255,.75);padding:0;
  transition:transform .15s,background .15s;position:relative}
.tw7-round:hover{background:#fff7e2;transform:translateY(-1px)}
.tw7-round:focus-visible{outline:2px dashed #7f9052;outline-offset:2px}
.tw7-close{font-size:19px;font-weight:300}
.tw7-round.is-off{color:#a5937a;background:radial-gradient(circle at 34% 28%,#f8f0dd,#eadcc0)}
.tw7-round.is-off:after{content:"";position:absolute;left:50%;top:50%;width:20px;height:1.5px;background:#9d8a6d;transform:translate(-50%,-50%) rotate(-42deg);border-radius:2px}
.tw7-textbtn{border:1px solid rgba(140,104,62,.42);background:rgba(255,250,238,.6);color:#7a603e;border-radius:4px;padding:3px 7px;font-family:"KaiTi",serif;font-size:11.5px;letter-spacing:.04em;cursor:pointer;line-height:1.2;transition:background .15s,transform .15s}
.tw7-textbtn:hover{background:#fff7e2;transform:translateY(-1px)}
.tw7-textbtn:focus-visible{outline:2px dashed #7f9052;outline-offset:2px}

/* 页码 / 翻页：手写页码 + 页脚两角的翻页签，不做居中胶囊 */
.tw7-jfoot{position:relative;z-index:5;flex:0 0 auto;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:2px 2px 0 2px;min-height:30px}
.tw7-turn{display:inline-flex;align-items:center;gap:4px;height:26px;padding:0 10px;border-radius:3px;border:0;cursor:pointer;
  background:linear-gradient(180deg,#fdf6e4,#f1e2c3);color:#6c5233;font-family:"KaiTi",serif;font-size:12.5px;letter-spacing:.06em;
  box-shadow:0 2px 5px rgba(70,45,15,.2),inset 0 0 0 1px rgba(160,125,78,.35);transition:transform .15s,box-shadow .15s,opacity .15s}
.tw7-turn b{font-weight:400}
.tw7-turn i{font-style:normal;font-size:15px;line-height:1;margin-top:-2px}
.tw7-turn:hover:not(:disabled){transform:translateY(-1px) rotate(-.8deg);box-shadow:0 4px 9px rgba(70,45,15,.25),inset 0 0 0 1px rgba(160,125,78,.45)}
.tw7-turn:focus-visible{outline:2px dashed #7f9052;outline-offset:2px}
.tw7-turn:disabled{opacity:.28;cursor:default;box-shadow:none;background:transparent;transform:none}
.tw7-turn-next{transform:rotate(.5deg)}
.tw7-turn-next:hover:not(:disabled){transform:translateY(-1px) rotate(.8deg)}
.tw7-pageno{display:flex;flex-direction:column;align-items:center;line-height:1;gap:2px;color:#6c5233;min-width:0}
.tw7-pageno b{font-family:"KaiTi",serif;font-size:19px;font-weight:400;letter-spacing:.14em}
.tw7-pageno b:before,.tw7-pageno b:after{content:"—";font-size:11px;color:#a58a62;vertical-align:2px;margin:0 4px;letter-spacing:0}
.tw7-pageno i{font-style:normal;font-family:"KaiTi",serif;font-size:9px;color:#9b8260;letter-spacing:.08em}
.tw7-jhint{position:absolute;left:50%;top:100%;transform:translateX(-50%);margin-top:1px;font-family:"KaiTi",serif;font-size:8.5px;color:#ad9878;letter-spacing:.05em;white-space:nowrap;pointer-events:none}
.tw7-savemsg{position:absolute;right:18px;top:50px;z-index:45;pointer-events:none;font-family:"KaiTi",serif;font-size:11px;letter-spacing:.05em;
  color:#5f7248;background:rgba(252,248,234,.9);border:1px dashed rgba(112,132,88,.55);border-radius:3px;padding:2px 7px;
  transform:rotate(-1.5deg);box-shadow:0 2px 5px rgba(60,40,15,.16);animation:tw7-fade .18s ease-out both}
.tw7-savemsg.is-saving{color:#8a6c47;border-color:rgba(160,125,78,.5)}
.tw7-savemsg.is-error{color:#a3472e;border-color:rgba(164,79,51,.55);background:rgba(255,247,231,.94)}
@media (max-height: 560px){ .tw7-savemsg{top:33px;right:12px;font-size:9.5px;padding:1px 6px} }

/* 拼贴舞台：绝对定位的纸片们，全部可拖 */
.tw7-stage{position:relative;z-index:2;flex:1 1 auto;min-height:0;overflow:hidden;border-radius:4px}
.tw7-stage-inner{position:absolute;inset:0}
.tw7-stage-inner:after{content:"";position:absolute;left:0;right:0;bottom:0;height:34px;pointer-events:none;z-index:1;
  background:linear-gradient(180deg,rgba(190,152,92,0),rgba(190,152,92,.14))}
.tw7-stage.is-turn-next .tw7-stage-inner{animation:tw7-page-next .36s cubic-bezier(.2,.7,.3,1) both}
.tw7-stage.is-turn-prev .tw7-stage-inner{animation:tw7-page-prev .36s cubic-bezier(.2,.7,.3,1) both}
@keyframes tw7-page-next{0%{opacity:.05;transform:translateX(30px) rotate(.7deg)}55%{opacity:.9}100%{opacity:1;transform:none}}
@keyframes tw7-page-prev{0%{opacity:.05;transform:translateX(-30px) rotate(-.7deg)}55%{opacity:.9}100%{opacity:1;transform:none}}
.tw7-curl{position:absolute;right:0;bottom:0;width:34px;height:34px;z-index:3;pointer-events:none;
  background:linear-gradient(135deg,#fbf4e2 0%,#efe0c2 45%,#d6be93 100%);
  clip-path:polygon(100% 0,100% 100%,0 100%);filter:drop-shadow(-2px -2px 3px rgba(80,55,20,.22))}
.tw7-stage.is-turn-next .tw7-curl{animation:tw7-curl-next .42s ease-out both}
@keyframes tw7-curl-next{0%{width:14px;height:14px;opacity:.4}45%{width:64px;height:64px;opacity:1}100%{width:34px;height:34px;opacity:1}}

/* 纸片通用 */
.tw7-piece{position:absolute;margin:0;border:0;padding:0;background:none;color:inherit;font:inherit;text-align:left;cursor:grab;
  transform:translate(-50%,-50%) rotate(var(--rot,0deg));transform-origin:50% 50%;touch-action:none;
  transition:transform .16s ease,filter .16s ease;user-select:none;-webkit-user-select:none;outline:none;-webkit-tap-highlight-color:transparent}
.tw7-piece:focus-visible{outline:2px dashed #6d8150;outline-offset:5px;border-radius:3px}
.tw7-piece.is-dragging{cursor:grabbing;transition:none;z-index:300!important;filter:drop-shadow(0 20px 22px rgba(48,30,10,.42)) brightness(1.03);
  transform:translate(-50%,-50%) rotate(var(--rot,0deg)) scale(1.045)}
.tw7-piece.is-dragging *{cursor:grabbing}
.tw7-piece.is-dragging .tw7-tape{opacity:.9}

/* 纸片一律绝对定位在舞台上（.tw7-photo 等自带 position:relative 用于内部伪元素，这里用更高优先级压回来） */
.tw7-veil .tw7-piece{position:absolute}

/* 票根 */
.tw7-ticket{width:300px;height:68px;filter:drop-shadow(0 3px 4px rgba(58,38,14,.3))}
.tw7-ticket-body{position:relative;display:flex;width:100%;height:100%;
  clip-path:polygon(0 12%,3% 0,70.5% 0,71.3% 5%,72.1% 8%,73% 5%,73.8% 0,100% 0,100% 100%,73.8% 100%,73% 95%,72.1% 92%,71.3% 95%,70.5% 100%,3% 100%,0 88%);
  background:
    repeating-linear-gradient(45deg,rgba(150,108,44,.07) 0 1px,rgba(150,108,44,0) 1px 6px),
    radial-gradient(120% 160% at 8% 0%,rgba(255,250,225,.85),rgba(255,250,225,0) 55%),
    linear-gradient(180deg,#f8e5b4 0%,#efd498 62%,#e6c684 100%);
  box-shadow:inset 0 0 0 1px rgba(132,92,42,.5)}
.tw7-ticket-main{flex:1 1 auto;min-width:0;padding:6px 8px 6px 13px;display:flex;flex-direction:column;justify-content:space-between;position:relative}
.tw7-ticket-kicker{display:flex;align-items:center;justify-content:space-between;gap:4px;font-family:"KaiTi","Georgia",serif;font-size:11px;letter-spacing:.06em;color:#84642f;line-height:1;white-space:nowrap}
.tw7-ticket-kicker .tw7-clover{width:11px;height:11px;color:#8a723f;margin-right:3px}
.tw7-ticket-kicker span:last-child{font-family:"Georgia",serif;font-size:11px;letter-spacing:.04em}
.tw7-ticket-row{display:flex;align-items:baseline;gap:7px;min-width:0}
.tw7-ticket-code{font-family:"Consolas","Courier New",monospace;font-size:11px;font-weight:700;letter-spacing:.04em;color:#4c361c;white-space:nowrap;flex:0 0 auto}
.tw7-ticket-route{font-family:"KaiTi",serif;font-size:18px;line-height:1.05;color:#44301c;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.tw7-ticket-foot{display:flex;align-items:center;justify-content:space-between;gap:6px;font-family:"KaiTi",serif;font-size:11px;color:#74572d;letter-spacing:.04em;line-height:1;white-space:nowrap}
.tw7-ticket-foot em{font-style:normal;font-family:"KaiTi",serif;font-size:11px;letter-spacing:.06em}
.tw7-ticket-stub{flex:0 0 26.2%;border-left:1.4px dashed rgba(118,82,38,.55);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;padding:3px 2px;position:relative}
.tw7-ticket-stub b{font-family:"KaiTi",serif;font-size:14px;font-weight:400;color:#4c361c;line-height:1;letter-spacing:.02em;white-space:nowrap}
.tw7-ticket-stub small{font-family:"KaiTi",serif;font-size:11px;color:#7b5c31;letter-spacing:.1em;line-height:1}
.tw7-barcode{display:block;width:48px;height:9px;opacity:.62;background:repeating-linear-gradient(90deg,#3c2c1b 0 1.5px,transparent 1.5px 3px,#3c2c1b 3px 3.6px,transparent 3.6px 5px,#3c2c1b 5px 7px,transparent 7px 8px)}
.tw7-ticket:after{content:"";position:absolute;right:17%;top:50%;width:22px;height:22px;border-radius:50%;border:1px solid rgba(166,72,44,.28);pointer-events:none;z-index:2;transform:translate(50%,-50%)}
.tw7-ticket:after{box-shadow:0 0 0 2px rgba(166,72,44,.1)}

/* 明信片 / 照片（click 打开正反面，drag 不会误触） */
.tw7-photo{position:relative;display:block;width:var(--pcw,160px);padding:6px 6px 0;border-radius:2px;
  background:linear-gradient(180deg,#fffdf7 0%,#faf5e8 62%,#f3ecd9 100%);
  box-shadow:0 3px 8px rgba(55,36,14,.3),0 0 0 1px rgba(150,120,80,.22);cursor:pointer;color:#3d2e1e}
.tw7-photo[data-card-slot="0"]{--pcw:172px}
.tw7-photo[data-card-slot="1"]{--pcw:146px}
.tw7-photo[data-card-slot="2"]{--pcw:138px}
.tw7-photo[data-card-slot="3"]{--pcw:134px}
.tw7-photo[data-card-slot="4"]{--pcw:128px}
.tw7-photo-art{position:relative;display:block;aspect-ratio:8/5;overflow:hidden;background:#d9c9ab;border-radius:1px;
  box-shadow:inset 0 0 0 1px rgba(70,50,25,.22)}
.tw7-photo-art img{display:block;width:100%;height:100%;object-fit:cover;filter:saturate(.92) sepia(.06) contrast(.98)}
.tw7-photo-fb{display:flex;align-items:center;justify-content:center;width:100%;height:100%;font-family:"KaiTi",serif;font-size:26px;color:#a58a5e;background:radial-gradient(circle at 40% 30%,#f4ead4,#e5d3b0)}
.tw7-photo--night .tw7-photo-art:after{content:"";position:absolute;inset:0;background:linear-gradient(160deg,rgba(38,48,84,.28),rgba(24,28,56,.52));mix-blend-mode:multiply;pointer-events:none}
.tw7-photo--night .tw7-photo-art:before{content:"夜";position:absolute;right:5px;top:4px;z-index:2;font-family:"KaiTi",serif;font-size:10px;color:#f4e8c6;background:rgba(40,44,70,.62);border-radius:2px;padding:1px 4px;letter-spacing:.1em}
.tw7-photo-cap{display:flex;flex-direction:column;gap:0;padding:4px 2px 6px;min-width:0}
.tw7-photo-cap b{display:block;font-family:"KaiTi",serif;font-size:13px;font-weight:400;line-height:1.28;color:#3e2f1f;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tw7-photo-cap small{display:flex;align-items:center;gap:4px;font-family:"KaiTi","Georgia",serif;font-size:11px;letter-spacing:.05em;color:#9b8361;line-height:1.5;white-space:nowrap;overflow:hidden}
.tw7-photo-cap small i{font-style:normal;width:4px;height:4px;border-radius:50%;background:#b48a54;display:inline-block;flex:0 0 auto}
.tw7-photo-ov{position:absolute;right:-6px;top:-6px;z-index:3;transform:rotate(7deg);font-family:"KaiTi",serif;font-size:11px;line-height:1;color:#a44f33;
  background:rgba(255,250,238,.92);border:1px dashed rgba(164,79,51,.62);border-radius:2px;padding:2px 4px;letter-spacing:.04em}
.tw7-tape{position:absolute;z-index:4;display:block;height:13px;width:48px;pointer-events:none;
  background:
    repeating-linear-gradient(90deg,rgba(255,255,255,.24) 0 4px,rgba(255,255,255,0) 4px 8px),
    linear-gradient(180deg,rgba(228,209,164,.86),rgba(214,190,136,.8));
  box-shadow:0 1px 2px rgba(60,40,15,.22);opacity:.88;
  clip-path:polygon(0 14%,4% 0,96% 0,100% 14%,98% 50%,100% 86%,96% 100%,4% 100%,0 86%,2% 50%)}
.tw7-tape-tc{left:50%;top:-7px;transform:translateX(-50%) rotate(-2deg)}
.tw7-tape-tr{right:-14px;top:-7px;transform:rotate(24deg);width:42px}
.tw7-tape-tl{left:-14px;top:-6px;transform:rotate(-26deg);width:42px}
.tw7-pc-corner{position:absolute;width:13px;height:13px;z-index:5;pointer-events:none;background:linear-gradient(135deg,rgba(92,70,42,.72),rgba(60,44,24,.86));opacity:.85}
.tw7-pc-corner.tl{left:-2px;top:-2px;clip-path:polygon(0 0,100% 0,0 100%)}
.tw7-pc-corner.br{right:-2px;bottom:-2px;clip-path:polygon(100% 0,100% 100%,0 100%)}

/* 短句纸条 */
.tw7-copy{filter:drop-shadow(0 3px 4px rgba(60,40,15,.24));width:312px}
.tw7-copy--lines{width:302px}
.tw7-copy-paper{display:block;padding:9px 16px 10px 19px;position:relative;color:#3d2e1c;font-family:"KaiTi","STKaiti","Kaiti SC",serif;font-size:15px;line-height:1.42;
  background:
    radial-gradient(100% 130% at 0% 0%,rgba(255,255,255,.72),rgba(255,255,255,0) 55%),
    linear-gradient(180deg,#fffbf0 0%,#f8f0dd 100%);
  clip-path:polygon(0 8%,1.3% 0,14% 5%,27% 0,41% 4%,56% 0,72% 5%,86% 1%,99.2% 6%,100% 12%,100% 88%,98.8% 100%,84% 94%,68% 100%,52% 95%,36% 100%,20% 95%,7% 100%,0 92%)}
.tw7-copy-paper:before{content:"";position:absolute;left:10px;top:8px;bottom:8px;width:1px;background:rgba(190,110,80,.28)}
.tw7-copy-k{display:block;font-family:"KaiTi",serif;font-size:11px;letter-spacing:.16em;color:#a1654c;margin-bottom:1px;line-height:1.4}
.tw7-copy-t{display:block;white-space:pre-wrap;overflow-wrap:anywhere}
.tw7-copy--note .tw7-copy-paper{font-size:16.5px;padding:8px 18px 11px 21px}
.tw7-copy--note .tw7-copy-t:before{content:"“";color:#b08a58;font-family:"Georgia",serif;margin-right:1px}
.tw7-copy--note .tw7-copy-t:after{content:"”";color:#b08a58;font-family:"Georgia",serif;margin-left:1px}
.tw7-copy--lines .tw7-copy-paper{padding:9px 16px 10px 21px;font-size:14.5px}
.tw7-copy--lines p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}
.tw7-copy--lines p + p{margin-top:1px}
.tw7-copy--lines p:nth-child(2){color:#5f4a31}
.tw7-copy-tape{position:absolute;left:42px;top:-8px;z-index:5;width:52px;height:14px;transform:rotate(-3deg);
  background:linear-gradient(180deg,rgba(210,196,158,.8),rgba(196,176,130,.72));box-shadow:0 1px 2px rgba(60,40,15,.18);opacity:.86;
  clip-path:polygon(0 16%,5% 0,95% 0,100% 16%,98% 84%,95% 100%,5% 100%,0 84%,2% 50%)}

/* 小抄便签 */
.tw7-clue{filter:drop-shadow(0 2px 4px rgba(48,34,12,.26));width:368px}
.tw7-clue-paper{display:flex;align-items:center;gap:8px;padding:7px 18px 8px 12px;color:#46351f;font-family:"KaiTi",serif;font-size:13.5px;line-height:1.34;
  background:
    radial-gradient(120% 140% at 0% 0%,rgba(255,252,240,.55),rgba(255,252,240,0) 60%),
    repeating-linear-gradient(0deg,rgba(120,90,45,.035) 0 1px,rgba(120,90,45,0) 1px 5px),
    linear-gradient(94deg,#ecdcba 0%,#e3cfa8 55%,#d8c197 100%);
  clip-path:polygon(0 18%,1.6% 0,12% 8%,24% 0,36% 6%,50% 0,64% 7%,78% 0,90% 5%,99.4% 0,100% 24%,98.6% 44%,100% 64%,98.8% 84%,99.4% 100%,88% 93%,74% 100%,60% 94%,46% 100%,32% 95%,18% 100%,6% 94%,0 97%,1% 78%,0 58%,1.2% 38%)}
.tw7-clue-k{flex:0 0 auto;font-family:"KaiTi",serif;font-size:11px;letter-spacing:.12em;color:#a3472e;border:1.4px solid rgba(163,71,46,.72);border-radius:2px;padding:1px 5px;transform:rotate(-3.5deg);background:rgba(255,250,236,.42);box-shadow:inset 0 0 0 1px rgba(163,71,46,.18)}
.tw7-clue-t{min-width:0;overflow-wrap:anywhere}
.tw7-clue-pin{position:absolute;left:24px;top:-5px;width:9px;height:9px;border-radius:50%;z-index:4;
  background:radial-gradient(circle at 35% 30%,#f6d1a6,#b45336 58%,#7d3622);box-shadow:0 1px 2px rgba(40,25,10,.4)}
.tw7-clue-paper:after{content:"";position:absolute;inset:3px 6px;pointer-events:none;opacity:.4;
  background:repeating-linear-gradient(0deg,rgba(120,88,42,0),rgba(120,88,42,0) 22px,rgba(120,88,42,.16) 23px)}

/* 回信：另一种字迹、蓝灰信纸、红夹子与红线连到便签 */
.tw7-reply{filter:drop-shadow(0 3px 5px rgba(48,32,12,.26));width:240px}
.tw7-reply-paper{display:block;position:relative;padding:8px 15px 10px 21px;color:#2f3c48;font-family:"FangSong","STFangsong","SimSun",serif;font-size:13.5px;line-height:1.5;
  background:
    linear-gradient(180deg,rgba(104,134,162,0) 0,rgba(104,134,162,0) 17px,rgba(104,134,162,.16) 18px) 0 4px/100% 18px,
    linear-gradient(180deg,#f5f7f6 0%,#e9eef1 100%);
  border-left:2.5px solid rgba(190,86,64,.7);
  clip-path:polygon(0 5%,2% 0,16% 5%,36% 0,58% 5%,82% 0,98% 6%,100% 14%,100% 92%,98% 100%,80% 95%,62% 100%,42% 95%,22% 100%,6% 95%,0 88%)}
.tw7-reply-k{display:block;font-family:"KaiTi",serif;font-size:11px;letter-spacing:.16em;color:#a9614c;margin-bottom:1px;line-height:1.3}
.tw7-reply-paper p{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}
.tw7-clip{position:absolute;left:9px;top:-9px;width:12px;height:27px;z-index:5;border:2px solid #b1543b;border-radius:7px 7px 2px 2px;transform:rotate(13deg);
  box-shadow:0 1px 2px rgba(40,20,10,.3)}
.tw7-clip:before{content:"";position:absolute;left:2px;top:3px;right:2px;bottom:-3px;border:1.6px solid #b1543b;border-radius:5px 5px 2px 2px}
.tw7-thread{position:absolute;inset:0;width:100%;height:100%;z-index:4;pointer-events:none;overflow:visible}
.tw7-thread path{fill:none;stroke:#b5563a;stroke-width:1.7;vector-effect:non-scaling-stroke;stroke-linecap:round;filter:drop-shadow(0 1px 1px rgba(70,30,15,.28))}

/* 压好的便签 */
.tw7-note{position:relative;width:205px;border-radius:2px 2px 8px 2px;padding:11px 10px 7px;cursor:grab;touch-action:none;
  background:
    linear-gradient(178deg,rgba(255,250,214,.72) 0%,rgba(255,250,214,0) 40%),
    linear-gradient(178deg,#fbeaa9 0%,#f6dd90 68%,#efd27a 100%);
  box-shadow:0 5px 11px rgba(60,40,12,.3),0 1px 0 rgba(255,255,255,.45) inset}
.tw7-note:before{content:"";position:absolute;left:50%;top:-8px;width:56px;height:15px;transform:translateX(-50%) rotate(-2deg);z-index:5;
  background:linear-gradient(180deg,rgba(204,190,148,.85),rgba(182,163,116,.78));box-shadow:0 1px 2px rgba(60,40,15,.2);
  clip-path:polygon(0 16%,5% 0,95% 0,100% 16%,98% 84%,95% 100%,5% 100%,0 84%,2% 50%)}
.tw7-note:after{content:"";position:absolute;right:0;bottom:0;border-width:0 0 13px 13px;border-style:solid;border-color:transparent transparent rgba(204,171,88,.9) transparent;z-index:1;pointer-events:none}
.tw7-note.is-pinned{box-shadow:0 4px 8px rgba(60,40,12,.26),0 1px 0 rgba(255,255,255,.45) inset,inset 0 0 0 1px rgba(170,120,50,.14)}
.tw7-note-head{display:flex;align-items:center;justify-content:space-between;gap:4px;margin-bottom:2px;cursor:grab}
.tw7-note-k{font-family:"KaiTi",serif;font-size:11px;letter-spacing:.12em;color:#97703e}
.tw7-note-grip{font-size:9px;color:#b0915a;letter-spacing:2px;line-height:1}
.tw7-note textarea{display:block;width:100%;height:38px;border:0;outline:none;background:
    repeating-linear-gradient(180deg,rgba(150,110,50,0) 0 18px,rgba(150,110,50,.2) 19px);
  resize:none;font-family:"KaiTi","STKaiti",serif;font-size:14.5px;line-height:19px;color:#3e301d;padding:0 1px;margin:0;overflow:hidden;user-select:text;-webkit-user-select:text;cursor:text}
.tw7-note textarea::placeholder{color:#a68e5e;opacity:.85}
.tw7-note textarea:focus{background:
    repeating-linear-gradient(180deg,rgba(150,110,50,0) 0 18px,rgba(150,110,50,.2) 19px),rgba(255,250,225,.44);border-radius:2px}
.tw7-note-foot{display:flex;align-items:center;justify-content:space-between;gap:4px;margin-top:2px}
.tw7-note-count{font-family:"KaiTi",serif;font-size:11px;color:#a08350;letter-spacing:.02em;white-space:nowrap}
.tw7-note-save{margin-left:auto;border:1px solid rgba(160,84,58,.6);background:rgba(255,250,235,.55);color:#9b4a30;border-radius:3px;padding:2px 8px;font-family:"KaiTi",serif;font-size:12px;letter-spacing:.04em;cursor:pointer;line-height:1.3;transition:background .15s,transform .15s}
.tw7-note-save:hover:not(:disabled){background:#fff7e0;transform:translateY(-1px)}
.tw7-note-save:focus-visible{outline:2px dashed #7f9052;outline-offset:2px}
.tw7-note-save:disabled{opacity:.55;cursor:default}
.tw7-note-save.is-dirty{background:#fdf0cf;box-shadow:0 1px 0 rgba(120,70,30,.2)}
.tw7-note-stamp{flex:0 0 auto;font-family:"KaiTi",serif;font-size:11px;letter-spacing:.04em;color:#9d5338;border:1.3px solid rgba(165,80,55,.62);border-radius:3px;padding:0 4px;transform:rotate(7deg);opacity:.82;pointer-events:none;background:rgba(255,250,232,.5);line-height:1.45;white-space:nowrap}
.tw7-note-status{display:block;font-family:"KaiTi",serif;font-size:11px;line-height:1.35;color:#8a5a3a;margin-top:2px;min-height:0;overflow-wrap:anywhere}
.tw7-note-status.is-err{color:#a3472e}

/* 装饰贴纸：邮戳、鲨猪本猪、复本叠印 */
.tw7-sticker{filter:drop-shadow(0 2px 3px rgba(50,35,12,.25))}
.tw7-postmark{display:flex;flex-direction:column;align-items:center;justify-content:center;width:60px;height:60px;border-radius:50%;
  border:1.6px solid rgba(66,92,112,.68);color:rgba(56,82,102,.84);font-family:"KaiTi",serif;position:relative;opacity:.84;
  box-shadow:inset 0 0 0 2px rgba(244,236,214,.8),inset 0 0 0 3.2px rgba(66,92,112,.4)}
.tw7-postmark b{font-size:12.5px;font-weight:400;letter-spacing:.06em;line-height:1.15;white-space:nowrap}
.tw7-postmark i{font-style:normal;font-family:"Georgia",serif;font-size:10.5px;letter-spacing:.02em;line-height:1.35;opacity:.9;white-space:nowrap}
.tw7-postmark:before{content:"";position:absolute;inset:4px;border-radius:50%;border:1px dashed rgba(66,92,112,.55)}
.tw7-leafstamp{display:flex;flex-direction:column;align-items:center;justify-content:center;width:46px;height:52px;background:linear-gradient(180deg,#f9f1dd,#eee0c1);
  border-radius:2px;box-shadow:0 0 0 1px rgba(150,120,70,.35);position:relative}
.tw7-leafstamp:after{content:"";position:absolute;inset:2px;border:1px dashed rgba(140,110,62,.45);border-radius:1px;pointer-events:none}
.tw7-leafstamp .tw7-clover{width:26px;height:26px;color:#7f8f54;transform:rotate(-14deg)}
.tw7-leafstamp small{font-family:"KaiTi",serif;font-size:11px;letter-spacing:.05em;color:#8c7a4f;line-height:1.1;margin-top:-1px}
.tw7-copystamp{display:flex;flex-direction:column;align-items:center;justify-content:center;width:54px;height:54px;border-radius:50%;
  border:2px double rgba(166,82,50,.72);color:rgba(162,78,48,.88);font-family:"KaiTi",serif;line-height:1.05;opacity:.9;
  background:radial-gradient(circle,rgba(255,250,238,.42),rgba(255,250,238,0) 70%)}
.tw7-copystamp b{font-size:12px;font-weight:400;letter-spacing:.08em}
.tw7-copystamp small{font-family:"Georgia",serif;font-size:11px;letter-spacing:.02em}

/* 空手账：留白与未贴上的纸片幽灵 */
.tw7-jempty{position:relative;z-index:2;flex:1 1 auto;min-height:0;display:flex;align-items:center;justify-content:center;overflow:hidden}
.tw7-jempty-ghost{position:absolute;pointer-events:none;opacity:.55}
.tw7-jempty-ticket{left:9%;top:15%;width:240px;height:60px;border:1.5px dashed rgba(160,126,72,.5);border-radius:3px;transform:rotate(-5deg);
  background:repeating-linear-gradient(45deg,rgba(190,160,100,.1) 0 1px,rgba(190,160,100,0) 1px 7px)}
.tw7-jempty-ticket:before,.tw7-jempty-ticket:after{content:"";position:absolute;top:7px;bottom:7px;border-left:1px dashed rgba(160,126,72,.5)}
.tw7-jempty-ticket:before{left:24px}
.tw7-jempty-ticket:after{right:24px}
.tw7-jempty-photo{right:11%;top:11%;width:150px;height:168px;background:#fffdf5;box-shadow:0 5px 12px rgba(70,48,18,.14);transform:rotate(5deg);padding:7px 7px 0;border-radius:2px;opacity:.72}
.tw7-jempty-photo i{display:block;height:112px;background:repeating-linear-gradient(45deg,rgba(190,166,120,.2) 0 4px,rgba(190,166,120,.06) 4px 8px);border:1px dashed rgba(160,130,80,.4)}
.tw7-jempty-photo b{display:block;margin-top:8px;font-family:"KaiTi",serif;font-size:11px;font-weight:400;color:#aa9472;text-align:center;letter-spacing:.12em}
.tw7-jempty-leaf{left:12%;bottom:14%;width:54px;height:54px;color:rgba(126,146,94,.5);transform:rotate(-22deg)}
.tw7-jempty-leaf .tw7-clover{width:100%;height:100%}
.tw7-jempty-scribble{position:absolute;right:13%;bottom:17%;font-family:"KaiTi",serif;font-size:12px;color:#b3a07f;letter-spacing:.12em;transform:rotate(-3deg)}
.tw7-jempty-text{position:relative;z-index:2;text-align:center;display:flex;flex-direction:column;gap:5px;padding:22px 26px;max-width:340px;
  background:radial-gradient(ellipse at center,rgba(255,252,240,.86),rgba(255,252,240,0) 72%)}
.tw7-jempty-text b{font-family:"KaiTi",serif;font-size:24px;font-weight:400;color:#5a4630;letter-spacing:.08em}
.tw7-jempty-text small{font-family:"KaiTi",serif;font-size:12.5px;line-height:1.65;color:#8d7859;letter-spacing:.02em}
.tw7-jempty-text i{font-style:normal;font-family:"KaiTi",serif;font-size:11px;color:#ad9878;letter-spacing:.08em;margin-top:2px}

/* 手账 · 小屏（856×495 等短窗口）紧凑排版：一屏放下整页拼贴，不出现整页滚动 */
@media (max-height: 560px){
  .tw7-book{width:min(880px,calc(100vw - 12px));height:calc(100vh - 10px);padding:8px 10px 7px 24px;border-radius:13px}
  .tw7-rings{left:5px;top:34px;bottom:30px;width:24px}
  .tw7-rings i{height:7px}
  .tw7-page{padding:7px 11px 5px 9px}
  .tw7-jhead{padding-bottom:2px;gap:8px}
  .tw7-jkicker{gap:5px}
  .tw7-jkicker-t{font-size:11px}
  .tw7-jkicker small.tw7-jhintline{font-size:11px;letter-spacing:.02em}
  .tw7-jkicker .tw7-clover{width:11px;height:11px}
  .tw7-jtitle{gap:7px}
  .tw7-jtitle b{font-size:20px}
  .tw7-jtitle em{font-size:12px;max-width:230px}
  .tw7-jdate{font-size:11px}
  .tw7-round{width:25px;height:25px;font-size:12.5px}
  .tw7-textbtn{padding:2px 6px;font-size:11px}
  .tw7-jfoot{min-height:26px;padding-top:0}
  .tw7-turn{height:23px;padding:0 8px;font-size:11.5px}
  .tw7-pageno b{font-size:16px}
  .tw7-pageno i{font-size:11px}
  .tw7-ticket{width:254px;height:60px}
  .tw7-ticket-main{padding:4px 6px 4px 10px}
  .tw7-ticket-route{font-size:15.5px}
  .tw7-ticket-code{font-size:11px}
  .tw7-ticket-kicker{font-size:11px;letter-spacing:.02em}
  .tw7-ticket-kicker span:last-child{font-size:11px}
  .tw7-ticket-foot{font-size:11px}
  .tw7-ticket-foot em{font-size:11px}
  .tw7-ticket-stub b{font-size:12.5px}
  .tw7-ticket-stub small{font-size:11px}
  .tw7-barcode{width:38px;height:7px}
  .tw7-photo{padding:4px 4px 0}
  .tw7-photo[data-card-slot="0"]{--pcw:150px}
  .tw7-photo[data-card-slot="1"]{--pcw:130px}
  .tw7-photo[data-card-slot="2"]{--pcw:124px}
  .tw7-photo[data-card-slot="3"]{--pcw:120px}
  .tw7-photo[data-card-slot="4"]{--pcw:114px}
  .tw7-photo-cap{padding:2px 2px 4px}
  .tw7-photo-cap b{font-size:12px}
  .tw7-photo-cap small{font-size:11px}
  .tw7-tape{height:10px;width:38px}
  .tw7-copy{width:290px}
  .tw7-copy--lines{width:284px}
  .tw7-copy--note{width:290px}
  .tw7-copy-paper{padding:6px 12px 7px 15px;font-size:13px}
  .tw7-copy--note .tw7-copy-paper{font-size:14px;padding:6px 14px 8px 17px}
  .tw7-copy--lines .tw7-copy-paper{font-size:13px;padding:6px 12px 7px 17px}
  .tw7-copy-k{font-size:11px}
  .tw7-clue{width:334px}
  .tw7-clue-paper{padding:5px 14px 6px 9px;font-size:12px;gap:6px}
  .tw7-clue-k{font-size:11px}
  .tw7-reply{width:230px}
  .tw7-reply-paper{font-size:12px;padding:6px 12px 8px 17px;line-height:1.45}
  .tw7-reply-k{font-size:11px}
  .tw7-clip{width:9px;height:22px;left:7px;top:-7px;border-width:1.6px}
  .tw7-note{width:182px;padding:8px 8px 5px}
  .tw7-note textarea{height:34px;font-size:13px;line-height:17px;background:repeating-linear-gradient(180deg,rgba(150,110,50,0) 0 16px,rgba(150,110,50,.2) 17px)}
  .tw7-note textarea:focus{background:repeating-linear-gradient(180deg,rgba(150,110,50,0) 0 16px,rgba(150,110,50,.2) 17px),rgba(255,250,225,.44)}
  .tw7-note-k{font-size:11px}
  .tw7-note-count{font-size:11px}
  .tw7-note-save{font-size:12px;padding:1px 6px}
  .tw7-note-stamp{font-size:11px}
  .tw7-note-status{font-size:11px;line-height:1.3}
  .tw7-postmark{width:56px;height:56px}
  .tw7-postmark b{font-size:12px}
  .tw7-postmark i{font-size:11px}
  .tw7-leafstamp{width:42px;height:48px}
  .tw7-leafstamp .tw7-clover{width:22px;height:22px}
  .tw7-leafstamp small{font-size:11px}
  .tw7-copystamp{width:54px;height:54px}
  .tw7-copystamp b{font-size:11.5px}
  .tw7-copystamp small{font-size:11px}
  .tw7-jempty-ticket{width:200px;height:50px}
  .tw7-jempty-photo{width:120px;height:132px}
  .tw7-jempty-photo i{height:84px}
  .tw7-jempty-photo b{font-size:11px}
  .tw7-jempty-text b{font-size:20px}
  .tw7-jempty-text small{font-size:11.5px}
  .tw7-jempty-scribble{font-size:11px}
}

/* ═══════════════════════════════════════════════════════════════════════════
 * V7 · 三叶草小铺：雨后院子里的条纹棚小摊 + 一只旧行囊
 * ═══════════════════════════════════════════════════════════════════════════ */
.tw7-veil-shop{padding:8px;background:radial-gradient(ellipse at 50% 40%,rgba(72,66,38,.34),rgba(18,15,9,.86));backdrop-filter:blur(2.5px) saturate(.95);-webkit-backdrop-filter:blur(2.5px) saturate(.95)}
.tw7-stall{position:relative;width:min(900px,calc(100vw - 16px));height:min(720px,calc(100vh - 16px));border-radius:20px;overflow:hidden;isolation:isolate;
  background:
    radial-gradient(120% 80% at 50% 0%,rgba(255,248,220,.85),rgba(255,248,220,0) 58%),
    linear-gradient(180deg,#cfd9bb 0%,#c2cfa8 22%,#a8ba8c 44%,#8a9e70 60%,#718356 100%);
  box-shadow:0 36px 90px rgba(0,0,0,.6),0 6px 16px rgba(0,0,0,.4),inset 0 0 0 1px rgba(255,246,220,.35),inset 0 2px 0 rgba(255,252,236,.5);
  animation:tw7-pop .3s cubic-bezier(.2,.9,.3,1.04) both}
.tw7-stall *{box-sizing:border-box}
.tw7-stall-sky{position:absolute;inset:0;z-index:0;pointer-events:none;
  background:
    radial-gradient(60% 42% at 14% 30%,rgba(255,247,216,.5),rgba(255,247,216,0) 70%),
    radial-gradient(46% 36% at 86% 26%,rgba(247,244,205,.42),rgba(247,244,205,0) 70%),
    radial-gradient(22% 34% at 8% 74%,rgba(74,94,56,.5),rgba(74,94,56,0) 74%),
    radial-gradient(26% 40% at 94% 78%,rgba(66,86,48,.46),rgba(66,86,48,0) 74%)}
.tw7-stall-rain{position:absolute;inset:0;z-index:1;pointer-events:none;opacity:.36;
  background:repeating-linear-gradient(104deg,rgba(255,255,255,0) 0 46px,rgba(255,255,255,.38) 47px,rgba(255,255,255,0) 48px 92px)}
.tw7-stall:after{content:"";position:absolute;inset:0;z-index:90;pointer-events:none;border-radius:inherit;
  box-shadow:inset 0 0 70px rgba(40,34,14,.34),inset 0 0 0 1.5px rgba(95,74,38,.55)}

/* 雨棚：绿白条纹 + 扇贝弧边 */
.tw7-awning{position:absolute;left:0;right:0;top:0;height:70px;z-index:20;display:flex;pointer-events:none;
  filter:drop-shadow(0 9px 12px rgba(40,32,14,.38))}
.tw7-awning i{flex:1 1 0;position:relative;top:-16px;height:88px;border-radius:0 0 44% 44% / 0 0 20px 20px;box-shadow:inset 0 -10px 12px rgba(50,36,12,.15),inset 0 10px 12px rgba(255,255,255,.16)}
.tw7-awning i:nth-child(odd){background:linear-gradient(180deg,#fbf1da 0%,#f3e4c4 70%,#e6d3ad 100%)}
.tw7-awning i:nth-child(even){background:linear-gradient(180deg,#8b9d6c 0%,#7c8f5d 66%,#6c7f51 100%)}
.tw7-awning:after{content:"";position:absolute;inset:0;background:repeating-linear-gradient(90deg,rgba(0,0,0,.07) 0 1px,rgba(0,0,0,0) 1px 46px);pointer-events:none}
.tw7-awning:before{content:"";position:absolute;left:0;right:0;top:0;height:16px;background:linear-gradient(180deg,rgba(60,46,24,.4),rgba(60,46,24,0));z-index:2;pointer-events:none}

/* 屋檐下的干叶串 + 今日开张小木签 */
.tw7-garland{position:absolute;left:6%;right:6%;top:78px;height:66px;z-index:9;pointer-events:none;
  border-bottom:2px solid rgba(78,56,28,.5);border-radius:0 0 50% 50% / 0 0 48px 48px}
.tw7-garland i{position:absolute;display:flex;align-items:center;justify-content:center;transform:translateX(-50%)}
.tw7-garland-leaf{width:22px;height:22px;color:#8a9a5e;filter:drop-shadow(0 2px 2px rgba(30,20,8,.35));transform:translateX(-50%) rotate(-14deg)!important}
.tw7-garland-leaf:nth-child(2n){color:#b3a067;transform:translateX(-50%) rotate(16deg)!important}
.tw7-garland-leaf .tw7-clover{width:100%;height:100%}
.tw7-garland-tag{font-family:"KaiTi",serif;font-size:11px;line-height:1.2;color:#523b22;background:linear-gradient(180deg,#f8edd4,#ead7b2);padding:2px 7px 3px;border-radius:2px;
  box-shadow:0 3px 6px rgba(20,14,6,.4),0 0 0 1px rgba(120,88,46,.4);transform:translateX(-50%) rotate(-3deg)!important;white-space:nowrap}
.tw7-garland-tag:before{content:"";position:absolute;left:50%;top:-7px;width:1.5px;height:8px;background:rgba(100,74,40,.6)}
.tw7-garland-bell{width:14px;height:16px;border-radius:50% 50% 40% 40%;background:radial-gradient(circle at 38% 28%,#ffe7a2,#d6a24b 62%,#9a6c2e);box-shadow:0 2px 3px rgba(30,20,8,.45)}
.tw7-garland-bell:before{content:"";position:absolute;left:50%;top:-8px;width:1.5px;height:9px;background:rgba(100,74,40,.6)}

.tw7-tools{position:absolute;top:10px;right:12px;z-index:90;display:flex;align-items:center;gap:6px}

/* 木牌招牌 */
.tw7-sign{position:absolute;left:50%;top:36px;transform:translateX(-50%) rotate(-1.2deg);z-index:34;display:flex;align-items:center;gap:7px;
  padding:6px 22px 7px 15px;border-radius:4px;color:#fbf1d6;
  background:
    repeating-linear-gradient(90deg,rgba(255,240,200,.08) 0 1px,rgba(255,240,200,0) 1px 12px),
    linear-gradient(180deg,#a4744a 0%,#8a5c35 55%,#6f4728 100%);
  box-shadow:0 5px 10px rgba(30,20,8,.5),inset 0 0 0 1px rgba(255,232,190,.26),inset 0 1px 0 rgba(255,242,214,.35)}
.tw7-sign:before,.tw7-sign:after{content:"";position:absolute;top:-15px;width:2px;height:16px;background:linear-gradient(180deg,rgba(70,52,30,.2),#6c5433)}
.tw7-sign:before{left:22px;transform:rotate(-9deg)}
.tw7-sign:after{right:22px;transform:rotate(8deg)}
.tw7-sign .tw7-clover{width:24px;height:24px;color:#d9d9a0}
.tw7-sign b{font-family:"KaiTi","STKaiti",serif;font-size:27px;font-weight:400;letter-spacing:.08em;line-height:1;text-shadow:0 -1px 0 rgba(40,24,8,.55)}
.tw7-sign i{font-style:normal;font-family:"KaiTi",serif;font-size:12px;letter-spacing:.1em;color:#e8d4a8;margin-left:4px;padding-left:9px;border-left:1px solid rgba(240,220,170,.35);white-space:nowrap}

/* 暖灯 */
.tw7-lamp{position:absolute;right:11%;top:24px;z-index:22;width:0;height:0;pointer-events:none}
.tw7-lamp-cord{position:absolute;left:-1px;top:0;width:2px;height:40px;background:linear-gradient(180deg,#4c3c26,#6b5434);transform:rotate(2deg)}
.tw7-lamp-bulb{position:absolute;left:-11px;top:38px;width:22px;height:27px;border-radius:46% 46% 50% 50% / 38% 38% 62% 62%;
  background:radial-gradient(circle at 42% 28%,#fff7cf 0%,#ffdc86 45%,#e7a949 100%);box-shadow:0 0 12px 4px rgba(255,214,120,.75),0 0 26px 10px rgba(255,205,100,.32);animation:tw7-lamp-breathe 4.2s ease-in-out infinite}
.tw7-lamp-glow{position:absolute;left:-170px;top:-116px;width:340px;height:340px;border-radius:50%;pointer-events:none;
  background:radial-gradient(circle,rgba(255,222,140,.34) 0%,rgba(255,214,120,.16) 38%,rgba(255,214,120,0) 68%)}
@keyframes tw7-lamp-breathe{0%,100%{filter:brightness(1)}50%{filter:brightness(1.12)}}

/* 木墙与货架 */
.tw7-woodwall{position:absolute;left:22px;right:22px;top:64px;bottom:236px;z-index:2;border-radius:8px 8px 3px 3px;
  background:
    repeating-linear-gradient(0deg,rgba(70,42,16,.28) 0 1px,rgba(70,42,16,0) 1px 46px),
    repeating-linear-gradient(90deg,rgba(255,236,196,.08) 0 2px,rgba(255,236,196,0) 2px 7px),
    radial-gradient(80% 60% at 50% 10%,rgba(255,238,196,.35),rgba(255,238,196,0) 62%),
    linear-gradient(180deg,#c79b69 0%,#b88957 46%,#a57644 100%);
  box-shadow:inset 0 14px 22px rgba(52,32,10,.42),inset 0 0 0 1px rgba(72,45,18,.4),0 12px 22px rgba(24,18,8,.36)}
.tw7-woodwall:before{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;
  background:repeating-linear-gradient(90deg,transparent 0 88px,rgba(70,42,16,.26) 89px,rgba(70,42,16,0) 90px 92px)}
.tw7-shelf-zone{position:absolute;left:22px;right:22px;top:64px;bottom:236px;z-index:10}
/* 两层木架：上层 行粮×2 + 护身符，下层 随身物×2；按商品 id 摆位，大小/朝向错落 */
.tw7-lots{position:absolute;inset:0;z-index:2}
.tw7-lots:before,.tw7-lots:after{content:"";position:absolute;left:0;right:0;height:17px;border-radius:3px;z-index:1;
  background:linear-gradient(180deg,#d9ad78 0%,#b98753 48%,#8c5f34 100%);
  box-shadow:0 8px 12px rgba(26,16,6,.46),inset 0 1px 0 rgba(255,240,210,.55),inset 0 0 0 1px rgba(80,52,22,.4)}
.tw7-lots:before{top:200px}
.tw7-lots:after{top:384px}
.tw7-lot{position:absolute;transform:translateX(-50%);width:144px;display:flex;flex-direction:column;align-items:center;z-index:2}
.tw7-lot[data-shop-id="bento_short"]{left:24%;top:30px}
.tw7-lot[data-shop-id="bento_long"]{left:50%;top:30px}
.tw7-lot[data-shop-id="charm"]{left:76%;top:30px}
.tw7-lot[data-shop-id="lantern"]{left:37%;top:228px}
.tw7-lot[data-shop-id="camera"]{left:63%;top:228px}
.tw7-lot-btn{display:flex;flex-direction:column;align-items:center;gap:2px;border:0;background:none;padding:0 0 2px;cursor:pointer;font-family:inherit;color:inherit;outline:none;touch-action:none;transition:transform .16s ease}
.tw7-lot-btn:focus-visible{outline:2px dashed #f4e6ae;outline-offset:4px;border-radius:6px}
.tw7-lot-art{position:relative;display:flex;align-items:center;justify-content:center;width:138px;height:122px;transform:rotate(-2.2deg);
  transition:transform .2s cubic-bezier(.2,.9,.3,1.06),filter .18s ease;pointer-events:none;filter:drop-shadow(0 9px 9px rgba(30,20,8,.42))}
.tw7-lot[data-shop-id="bento_short"] .tw7-lot-art{width:140px;height:124px;transform:rotate(-2.6deg)}
.tw7-lot[data-shop-id="bento_long"] .tw7-lot-art{width:134px;height:118px;transform:rotate(2.4deg)}
.tw7-lot[data-shop-id="charm"] .tw7-lot-art{width:126px;height:112px;transform:rotate(-3.2deg)}
.tw7-lot[data-shop-id="lantern"] .tw7-lot-art{width:118px;height:108px;transform:rotate(2deg);transform-origin:50% -30%;animation:tw7-lantern-sway 5.6s ease-in-out infinite}
.tw7-lot[data-shop-id="camera"] .tw7-lot-art{width:134px;height:118px;transform:rotate(-2.4deg)}
@keyframes tw7-lantern-sway{0%,100%{transform:rotate(2deg)}50%{transform:rotate(-1.8deg)}}
.tw7-lot-art img{display:block;width:100%;height:100%;object-fit:cover;border-radius:2px;
  clip-path:polygon(.8% 2%,3% .5%,14% 1.4%,27% .3%,41% 1.2%,55% .4%,70% 1.5%,85% .5%,98.8% 1.6%,99.8% 12%,99% 26%,99.9% 41%,98.9% 56%,99.7% 72%,99% 86%,99.5% 98%,86% 99.2%,72% 98.2%,57% 99.6%,42% 98.4%,26% 99.5%,12% 98.6%,1.2% 99.2%,.2% 86%,1% 70%,.1% 54%,1.1% 38%,.3% 22%,1% 10%)}
.tw7-lot-fb{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;width:100%;height:100%;
  background:radial-gradient(circle at 40% 28%,#f9f0dc,#e8d7b6);border:1.5px dashed rgba(150,112,62,.55);color:#7a5f38;border-radius:3px}
.tw7-lot-fb-emoji{font-size:44px;line-height:1}
.tw7-lot-fb small{font-family:"KaiTi",serif;font-size:11px;color:#8d7450}
.tw7-lot .tw7-lot-fb small{display:none}
.tw7-lot-btn:hover .tw7-lot-art{transform:translateY(-5px) rotate(0deg) scale(1.02);filter:drop-shadow(0 14px 12px rgba(30,20,8,.46)) drop-shadow(0 0 14px rgba(255,224,150,.32))}
.tw7-lot.is-sel{z-index:80}
.tw7-stall.is-selecting .tw7-shelf-zone{z-index:75}
.tw7-lot.is-sel .tw7-lot-art{transform:translateY(-8px) rotate(0deg) scale(1.045);filter:drop-shadow(0 16px 14px rgba(30,20,8,.48)) drop-shadow(0 0 20px rgba(255,222,140,.7))}
.tw7-lot.is-owned .tw7-lot-art{filter:saturate(.66) brightness(.9) drop-shadow(0 6px 7px rgba(30,20,8,.34));opacity:.72}
.tw7-lot.is-owned .tw7-lot-btn{cursor:default}
.tw7-lot.is-blocked .tw7-lot-art{filter:saturate(.84) brightness(.92) drop-shadow(0 8px 9px rgba(30,20,8,.4))}
.tw7-lot.is-returned .tw7-lot-art{animation:tw7-lot-back .55s cubic-bezier(.2,.9,.3,1.08) both}
@keyframes tw7-lot-back{0%{transform:translateY(-12px) scale(.92);opacity:.4}60%{transform:translateY(2px) scale(1.02);opacity:1}100%{transform:rotate(-2deg)}}
.tw7-lot-meta{display:flex;flex-direction:column;align-items:center;gap:0;min-width:0}
.tw7-lot-name{display:block;margin-top:5px;font-family:"KaiTi",serif;font-size:14.5px;line-height:1.2;letter-spacing:.03em;color:#3d2d19;
  background:linear-gradient(180deg,#fff8e6,#f2e3c5);padding:1px 9px 2px;border-radius:2px;box-shadow:0 2px 4px rgba(30,20,8,.32),0 0 0 1px rgba(130,96,52,.28);transform:rotate(-.8deg);white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis}
.tw7-lot:nth-child(even) .tw7-lot-name{transform:rotate(.9deg)}
.tw7-lot-price{display:inline-flex;align-items:center;gap:3px;margin-top:4px;padding:1px 8px 2px 5px;border-radius:3px;color:#5c4124;
  background:linear-gradient(180deg,#f2e2bd,#e5cfa0);box-shadow:0 2px 3px rgba(24,16,6,.36),0 0 0 1px rgba(120,86,44,.42);font-family:"Georgia","KaiTi",serif;font-size:14px;line-height:1.15}
.tw7-lot-price .tw7-clover{width:12px;height:12px;color:#6e8a4c}
.tw7-lot-price b{font-weight:700;letter-spacing:.01em}
.tw7-lot-owned{position:absolute;right:2px;top:2px;z-index:5;transform:rotate(7deg);font-family:"KaiTi",serif;font-size:12px;line-height:1.2;color:#f9eecd;
  background:linear-gradient(180deg,#a35438,#8a4029);padding:2px 7px;border-radius:2px;box-shadow:0 2px 4px rgba(30,15,5,.42),inset 0 0 0 1px rgba(255,226,190,.25);letter-spacing:.06em}
.tw7-lot-empty{display:flex;flex-direction:column;align-items:center;gap:6px;font-family:"KaiTi",serif;font-size:15px;color:#fbf0d4;text-shadow:0 1px 2px rgba(30,20,8,.5)}
.tw7-lot-empty .tw7-clover{width:34px;height:34px;color:#dfe4b2}

/* 摊上的实物陈设：格子布、红绒垫、挂绳、层架标签、开张小木签 */
.tw7-cloth{position:absolute;left:10%;top:88px;width:54%;height:136px;z-index:0;transform:rotate(-1.8deg);border-radius:6px;pointer-events:none;
  background:
    repeating-linear-gradient(0deg,rgba(158,130,68,.34) 0 11px,rgba(255,250,228,.48) 11px 22px),
    repeating-linear-gradient(90deg,rgba(158,130,68,.34) 0 11px,rgba(255,250,228,.48) 11px 22px),
    #ead9ac;
  box-shadow:0 8px 14px rgba(20,14,6,.36),inset 0 0 0 1px rgba(120,90,44,.3)}
.tw7-cushion{position:absolute;left:65.5%;top:140px;width:22%;height:96px;z-index:0;border-radius:50%;pointer-events:none;transform:rotate(-2deg);
  background:radial-gradient(ellipse at 50% 38%,#cb7e5e 0%,#a95940 62%,#81402c 100%);
  box-shadow:0 8px 13px rgba(20,12,4,.42),inset 0 2px 4px rgba(255,224,196,.32)}
.tw7-cushion:after{content:"";position:absolute;left:50%;top:7px;width:11px;height:11px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#ffe3b0,#c39445 60%,#8e652b);transform:translateX(-50%);box-shadow:0 1px 2px rgba(30,18,6,.4)}
.tw7-hang-cord{position:absolute;left:50%;top:-38px;height:46px;width:2px;z-index:1;transform:translateX(-50%);pointer-events:none;
  background:linear-gradient(180deg,rgba(74,54,30,.85),rgba(118,88,50,.9))}
.tw7-hang-cord:before{content:"";position:absolute;left:-4px;top:-5px;width:10px;height:10px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#f3d9ae,#a57d46 60%,#6c4c24);box-shadow:0 1px 2px rgba(20,12,4,.5)}
.tw7-shelf-label{position:absolute;z-index:4;font-family:"KaiTi",serif;font-size:11px;letter-spacing:.1em;color:#f7e9c6;opacity:.94;text-shadow:0 1px 1px rgba(40,26,10,.55);pointer-events:none;
  padding:1px 8px 2px;background:rgba(76,50,24,.58);border-radius:2px;border:1px solid rgba(245,231,194,.22);white-space:nowrap}
.tw7-sl-a{right:16px;top:196px}
.tw7-sl-b{right:16px;top:380px}
.tw7-open-tag{position:absolute;left:26px;top:92px;z-index:12;transform:rotate(-4deg);font-family:"KaiTi",serif;font-size:12px;letter-spacing:.08em;color:#fbf1d6;
  background:linear-gradient(180deg,#a76141,#8a4a30);padding:2px 9px 3px 20px;border-radius:2px;box-shadow:0 3px 6px rgba(20,12,4,.45),inset 0 0 0 1px rgba(255,226,190,.24);pointer-events:none;white-space:nowrap}
.tw7-open-tag i{position:absolute;left:7px;top:50%;width:7px;height:7px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#ffe8be,#c9a05a 60%,#7f5a2a);transform:translateY(-50%)}

/* 手写吊牌：只有选中才出现 */
.tw7-hangtag{position:absolute;left:50%;bottom:calc(100% + 3px);transform:translateX(-50%) rotate(-1.4deg);z-index:96;width:238px;padding:8px 11px 8px;border-radius:3px;text-align:left;
  background:
    repeating-linear-gradient(0deg,rgba(150,118,64,.075) 0 1px,rgba(150,118,64,0) 1px 21px),
    linear-gradient(180deg,#fff9ea 0%,#f4e7cb 100%);
  box-shadow:0 10px 20px rgba(20,14,6,.46),0 0 0 1px rgba(128,94,48,.38);animation:tw7-tag-in .22s cubic-bezier(.2,.9,.3,1.06) both}
@keyframes tw7-tag-in{from{opacity:0;transform:translateX(-50%) translateY(6px) rotate(-1.4deg) scale(.96)}to{opacity:1;transform:translateX(-50%) rotate(-1.4deg)}}
/* 下排的随身物：吊牌挂在侧边空处，不压上排的价签与名称 */
.tw7-lot[data-shop-id="camera"] .tw7-hangtag{left:calc(100% - 44px);right:auto;bottom:auto;top:6px;transform:rotate(1.6deg);animation-name:tw7-tag-in-r}
.tw7-lot[data-shop-id="lantern"] .tw7-hangtag{left:auto;right:calc(100% - 44px);bottom:auto;top:6px;transform:rotate(-1.6deg);animation-name:tw7-tag-in-l}
.tw7-lot[data-shop-id="camera"] .tw7-hangtag:after,.tw7-lot[data-shop-id="lantern"] .tw7-hangtag:after{display:none}
@keyframes tw7-tag-in-l{from{opacity:0;transform:translateY(6px) rotate(-1.6deg) scale(.96)}to{opacity:1;transform:rotate(-1.6deg)}}
@keyframes tw7-tag-in-r{from{opacity:0;transform:translateY(6px) rotate(1.6deg) scale(.96)}to{opacity:1;transform:rotate(1.6deg)}}
.tw7-hangtag:after{content:"";position:absolute;left:50%;bottom:-12px;width:1.5px;height:13px;background:linear-gradient(180deg,rgba(120,88,44,.7),rgba(120,88,44,.15));transform:translateX(-50%)}
.tw7-hangtag-pin{position:absolute;left:50%;top:-7px;width:12px;height:12px;border-radius:50%;transform:translateX(-50%);
  background:radial-gradient(circle at 36% 30%,#fbe4c0,#c96a46 55%,#8d3d25);box-shadow:0 2px 3px rgba(20,12,4,.45)}
.tw7-hangtag-line{margin:0 2px 6px;font-family:"KaiTi","STKaiti",serif;font-size:13px;line-height:1.38;color:#45321d;letter-spacing:.01em}
.tw7-hangtag-foot{display:flex;align-items:center;justify-content:space-between;gap:8px}
.tw7-hangtag-price{display:inline-flex;align-items:center;gap:3px;font-family:"Georgia",serif;font-size:13.5px;color:#6a4c28}
.tw7-hangtag-price .tw7-clover{width:12px;height:12px;color:#6e8a4c}
.tw7-tag-btn{min-height:30px;padding:3px 12px;border:0;border-radius:2px;cursor:pointer;font-family:"KaiTi",serif;font-size:13.5px;letter-spacing:.04em;color:#fff5dd;
  background:linear-gradient(180deg,#a96442 0%,#8e4e31 100%);box-shadow:0 2px 0 #6a3a24,0 4px 7px rgba(24,14,4,.35),inset 0 1px 0 rgba(255,224,186,.28);transition:transform .12s ease,box-shadow .12s ease}
.tw7-tag-btn:hover:not(:disabled){transform:translateY(-1px);box-shadow:0 3px 0 #6a3a24,0 6px 9px rgba(24,14,4,.4)}
.tw7-tag-btn:active:not(:disabled){transform:translateY(1px);box-shadow:0 1px 0 #6a3a24}
.tw7-tag-btn:focus-visible{outline:2px dashed #6d8150;outline-offset:2px}
.tw7-tag-btn:disabled{cursor:default;color:#f5ecd8;background:linear-gradient(180deg,#b6a183 0%,#9a8668 100%);box-shadow:0 1px 0 #7b6a52,inset 0 1px 0 rgba(255,244,224,.22);opacity:.94}

/* 前景：地面 / 旧行囊 / 三叶草罐 */
.tw7-floor{position:absolute;left:0;right:0;bottom:0;height:236px;z-index:14;display:flex;align-items:flex-end;justify-content:space-between;gap:14px;padding:0 34px 16px 42px;
  background:
    radial-gradient(52% 62% at 18% 92%,rgba(214,226,224,.26),rgba(214,226,224,0) 70%),
    radial-gradient(38% 54% at 82% 88%,rgba(214,226,224,.24),rgba(214,226,224,0) 70%),
    linear-gradient(180deg,rgba(64,78,48,0) 0%,rgba(88,102,64,.8) 24%,#5f6f48 100%)}
.tw7-floor:before{content:"";position:absolute;left:0;right:0;top:0;height:26px;background:linear-gradient(180deg,rgba(38,34,16,.32),rgba(38,34,16,0));pointer-events:none}

.tw7-bag{position:relative;flex:0 1 auto;width:min(492px,62%);min-width:0;padding:24px 12px 10px;border-radius:12px 12px 20px 20px;
  background:
    repeating-linear-gradient(90deg,rgba(90,66,34,.07) 0 2px,rgba(90,66,34,0) 2px 6px),
    repeating-linear-gradient(0deg,rgba(255,244,214,.07) 0 1px,rgba(255,244,214,0) 1px 5px),
    linear-gradient(180deg,#cbb587 0%,#bda476 48%,#a98f62 100%);
  box-shadow:0 14px 26px rgba(20,14,6,.5),inset 0 0 0 1px rgba(86,60,28,.5),inset 0 2px 0 rgba(255,242,210,.35);
  transition:transform .2s ease,box-shadow .2s ease}
.tw7-bag:before{content:"";position:absolute;inset:5px;border-radius:9px 9px 15px 15px;border:1.5px dashed rgba(80,56,26,.4);pointer-events:none}
.tw7-bag.is-dragging{box-shadow:0 16px 30px rgba(20,14,6,.55),inset 0 0 0 1px rgba(86,60,28,.5),0 0 0 3px rgba(255,230,160,.24)}
.tw7-bag-handle{position:absolute;left:50%;top:-26px;width:138px;height:42px;transform:translateX(-50%);border:10px solid #a98f62;border-bottom:0;border-radius:70px 70px 0 0;
  box-shadow:0 2px 0 rgba(255,240,206,.25) inset,0 3px 4px rgba(20,14,6,.4);pointer-events:none;z-index:-1}
.tw7-bag-flap{position:absolute;left:8px;right:8px;top:-8px;height:32px;border-radius:10px 10px 22px 22px;
  background:linear-gradient(180deg,#d8c295,#bda476 70%,#a88d60);
  box-shadow:0 5px 8px rgba(20,14,6,.38),inset 0 1px 0 rgba(255,244,214,.45),inset 0 0 0 1px rgba(86,60,28,.4);pointer-events:none}
.tw7-bag-flap:before,.tw7-bag-flap:after{content:"";position:absolute;top:9px;width:16px;height:13px;border-radius:3px;background:linear-gradient(180deg,#d6b072,#9d7742);box-shadow:0 1px 2px rgba(20,14,6,.45),inset 0 1px 0 rgba(255,240,206,.45)}
.tw7-bag-flap:before{left:34px}
.tw7-bag-flap:after{right:34px}
.tw7-bag-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:0 4px 6px;position:relative;z-index:2}
.tw7-bag-tag{font-family:"KaiTi",serif;font-size:15px;letter-spacing:.16em;color:#f7edcf;text-shadow:0 1px 1px rgba(40,26,10,.6);padding:1px 8px 2px;border-bottom:1.5px solid rgba(247,237,207,.45)}
.tw7-bag-sub{font-family:"KaiTi",serif;font-size:12px;color:#f2e4bf;opacity:.85;letter-spacing:.04em;text-shadow:0 1px 1px rgba(40,26,10,.5)}
.tw7-slots{display:flex;gap:8px;position:relative;z-index:2}
.tw7-slot{position:relative;flex:1 1 0;min-width:0;height:106px;border-radius:9px 9px 12px 12px;border:1px solid rgba(72,48,22,.55);padding:5px 5px 4px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;overflow:hidden;
  background:linear-gradient(180deg,rgba(70,46,20,.28),rgba(70,46,20,.1));
  box-shadow:inset 0 3px 7px rgba(40,26,10,.45),inset 0 -1px 0 rgba(255,240,210,.18);font-family:inherit;color:inherit;text-align:center;outline:none}
.tw7-slot--bento{background:linear-gradient(180deg,#b79a62,#a38550)}
.tw7-slot--tool{background:linear-gradient(180deg,#9aa37a,#879268)}
.tw7-slot--charm{background:linear-gradient(180deg,#bb8a70,#a5765c)}
.tw7-slot:before{content:"";position:absolute;inset:3px;border-radius:7px 7px 10px 10px;border:1.2px dashed rgba(255,244,214,.36);pointer-events:none}
.tw7-slot-kind{font-family:"KaiTi",serif;font-size:12px;letter-spacing:.12em;color:#fbf1d8;line-height:1.1;text-shadow:0 1px 1px rgba(40,26,10,.55);flex:0 0 auto}
.tw7-slot-empty{font-family:"KaiTi",serif;font-size:11.5px;color:rgba(255,246,226,.62);letter-spacing:.06em;margin-top:6px}
.tw7-slot-stitch{display:block;width:30px;height:22px;margin-top:3px;border-radius:50% 50% 45% 45%;border:1.3px dashed rgba(255,246,226,.4);opacity:.75}
.tw7-slot-stitch:before{content:"+";display:block;font-family:"KaiTi",serif;font-size:13px;line-height:20px;color:rgba(255,246,226,.65)}
.tw7-slot.is-filled{cursor:pointer;padding:4px 4px 3px;transition:transform .15s ease,box-shadow .15s ease;border-width:1.5px;animation:tw7-slot-pop .46s cubic-bezier(.2,.9,.3,1.08) both}
@keyframes tw7-slot-pop{0%{transform:scale(.86) translateY(6px);box-shadow:0 0 0 3px rgba(255,235,170,.8)}55%{transform:scale(1.045) translateY(-2px)}100%{transform:none}}
.tw7-slot.is-filled:hover{transform:translateY(-2px);box-shadow:inset 0 2px 5px rgba(40,26,10,.35),0 5px 10px rgba(18,12,4,.42),0 0 0 1.5px rgba(255,231,164,.55)}
.tw7-slot.is-filled:focus-visible{outline:2px dashed #f6e9b4;outline-offset:2px}
.tw7-slot.is-filled:disabled{opacity:.7;cursor:default}
.tw7-slot-art{width:42px;height:42px;border-radius:5px;box-shadow:0 3px 6px rgba(20,12,4,.4),0 0 0 1px rgba(70,44,18,.45);background:#f6efdc;overflow:hidden;flex:0 0 auto;margin:1px 0 2px}
.tw7-slot-art img{width:100%;height:100%;object-fit:cover;display:block}
.tw7-slot-art .tw7-lot-fb-emoji{font-size:23px;line-height:1}
.tw7-slot-art .tw7-lot-fb small{display:none}
.tw7-slot-fb{font-family:"KaiTi",serif;font-size:17px;color:#f8ecd0}
.tw7-slot-name{font-family:"KaiTi",serif;font-size:12px;line-height:1.2;color:#fbf2da;letter-spacing:.01em;max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-shadow:0 1px 1px rgba(40,26,10,.55)}
.tw7-slot-take{font-family:"KaiTi",serif;font-size:11.5px;color:#f9e9c4;border:1px solid rgba(249,233,196,.55);border-radius:9px;padding:0 8px 1px;line-height:1.5;margin-top:1px;background:rgba(40,26,10,.24)}
.tw7-slot.is-over{transform:translateY(-4px) scale(1.03);box-shadow:0 0 0 2.5px rgba(255,232,160,.95),0 10px 18px rgba(18,12,4,.48),inset 0 2px 5px rgba(40,26,10,.3)}
.tw7-slot.is-ready{box-shadow:0 0 0 2px rgba(255,232,160,.6),inset 0 3px 7px rgba(40,26,10,.4);animation:tw7-slot-ready 1.4s ease-in-out infinite}
@keyframes tw7-slot-ready{0%,100%{box-shadow:0 0 0 2px rgba(255,232,160,.38),inset 0 3px 7px rgba(40,26,10,.4)}50%{box-shadow:0 0 0 3px rgba(255,232,160,.82),0 0 18px 4px rgba(255,220,136,.28),inset 0 3px 7px rgba(40,26,10,.4)}}

/* 三叶草玻璃罐 + 木牌数字 */
.tw7-jarwrap{position:relative;flex:0 0 auto;display:flex;flex-direction:column;align-items:center;padding-bottom:4px;z-index:2}
.tw7-jar{position:relative;display:flex;flex-direction:column;align-items:center;border:0;background:none;padding:0;margin:0 0 18px;cursor:pointer;outline:none;font-family:inherit;transition:transform .16s ease;filter:drop-shadow(0 8px 10px rgba(16,10,4,.46))}
.tw7-jar:hover{transform:translateY(-3px) rotate(-1deg)}
.tw7-jar:focus-visible{outline:2px dashed #f6e9b4;outline-offset:5px;border-radius:12px}
.tw7-jar-lid{display:block;width:82px;height:20px;border-radius:6px 6px 3px 3px;z-index:2;margin-bottom:-5px;
  background:repeating-linear-gradient(90deg,rgba(90,58,26,.35) 0 2px,rgba(90,58,26,0) 2px 6px),linear-gradient(180deg,#c69b66,#a27545 55%,#836033);
  box-shadow:0 2px 4px rgba(20,12,4,.45),inset 0 1px 0 rgba(255,238,208,.5)}
.tw7-jar-glass{position:relative;display:block;width:124px;height:124px;border-radius:16px 16px 30px 30px;overflow:hidden;
  background:linear-gradient(150deg,rgba(238,248,240,.82) 0%,rgba(196,222,206,.5) 34%,rgba(160,196,176,.42) 62%,rgba(222,238,226,.72) 100%);
  border:1.5px solid rgba(255,255,255,.68);box-shadow:inset -8px -10px 18px rgba(40,64,50,.2),inset 10px 10px 20px rgba(255,255,255,.5),0 1px 0 rgba(255,255,255,.5)}
.tw7-jar-glass:before{content:"";position:absolute;left:9px;top:12px;width:22px;height:62px;border-radius:50%;background:linear-gradient(180deg,rgba(255,255,255,.7),rgba(255,255,255,0));transform:rotate(8deg);pointer-events:none;z-index:3}
.tw7-jar-glass:after{content:"";position:absolute;left:0;right:0;bottom:0;height:26px;background:linear-gradient(180deg,rgba(70,96,74,0),rgba(60,82,62,.28));border-radius:0 0 28px 28px;pointer-events:none}
.tw7-jar.is-empty .tw7-jar-glass{background:linear-gradient(150deg,rgba(236,244,238,.62),rgba(204,222,212,.36) 55%,rgba(228,240,230,.58));border-style:dashed;border-color:rgba(255,255,255,.6)}
.tw7-jar-leaf{position:absolute;display:flex;align-items:center;justify-content:center;color:#628d4c;z-index:2;filter:drop-shadow(0 1px 1px rgba(24,40,16,.35));transform:rotate(calc(var(--i) * 47deg - 20deg)) translateY(calc(var(--i) * 1px));animation:tw7-leaf-sway 4.5s ease-in-out infinite;animation-delay:calc(var(--i) * -.6s)}
.tw7-jar-leaf .tw7-clover{width:28px;height:28px}
.tw7-jar-leaf:nth-child(1){left:14px;top:34px}
.tw7-jar-leaf:nth-child(2){left:58px;top:32px}
.tw7-jar-leaf:nth-child(3){left:34px;top:10px}
.tw7-jar-leaf:nth-child(4){left:44px;top:44px}
.tw7-jar-leaf:nth-child(5){left:14px;top:56px}
.tw7-jar-leaf:nth-child(6){left:66px;top:52px}
.tw7-jar-leaf:nth-child(7){left:26px;top:22px}
.tw7-jar-leaf:nth-child(8){left:56px;top:16px}
@keyframes tw7-leaf-sway{0%,100%{margin-top:0}50%{margin-top:-2px}}
.tw7-jar-emptyword{position:absolute;left:0;right:0;top:42%;z-index:4;text-align:center;font-family:"KaiTi",serif;font-size:13px;color:rgba(96,112,98,.72);letter-spacing:.12em}
.tw7-jar-tag{position:absolute;left:50%;bottom:8px;transform:translateX(-50%) rotate(-2.4deg);z-index:6;display:flex;flex-direction:column;align-items:center;min-width:82px;padding:3px 12px 4px;border-radius:2px;
  background:linear-gradient(180deg,#fff8e6,#f0dfbb);box-shadow:0 3px 6px rgba(20,14,6,.45),0 0 0 1px rgba(124,90,46,.4);color:#5a3f22}
.tw7-jar-tag:before{content:"";position:absolute;left:-14px;right:-14px;top:-14px;height:16px;border-top:1.5px dashed rgba(110,82,44,.55);border-radius:50% 50% 0 0;pointer-events:none}
.tw7-jar-tag i{font-style:normal;font-family:"KaiTi",serif;font-size:11px;line-height:1.1;letter-spacing:.14em;color:#8c6a3e}
.tw7-jar-tag b{font-family:"Georgia","KaiTi",serif;font-size:27px;line-height:1.02;font-weight:700;color:#4d361c;letter-spacing:.02em;display:inline-block;animation:tw7-num-roll .44s cubic-bezier(.2,.8,.3,1.08) both}
@keyframes tw7-num-roll{0%{transform:translateY(10px);opacity:.15}55%{transform:translateY(-2px);opacity:1}100%{transform:none;opacity:1}}
.tw7-jarwrap.is-empty .tw7-jar-tag b{color:#8f7a5c}

/* 场景短反馈（一次性，自动淡出） */
.tw7-shop-say{position:absolute;left:50%;bottom:242px;transform:translateX(-50%) rotate(-.8deg);z-index:150;pointer-events:none;max-width:74%;padding:5px 16px 6px;border-radius:3px;
  font-family:"KaiTi","STKaiti",serif;font-size:14.5px;line-height:1.35;color:#4a3420;text-align:center;
  background:linear-gradient(180deg,#fff9e9,#f4e7cb);box-shadow:0 7px 16px rgba(16,10,4,.45),0 0 0 1px rgba(128,94,48,.4);animation:tw7-say-in .2s ease-out both}
.tw7-shop-say:after{content:"";position:absolute;left:50%;bottom:-7px;width:12px;height:12px;background:#f4e7cb;transform:translateX(-50%) rotate(45deg);box-shadow:1px 1px 0 rgba(128,94,48,.3)}
@keyframes tw7-say-in{from{opacity:0;transform:translateX(-50%) translateY(5px) rotate(-.8deg)}to{opacity:1;transform:translateX(-50%) rotate(-.8deg)}}

/* 拖动中的商品幽灵 */
.tw7-drag-ghost{position:absolute;z-index:210;pointer-events:none;display:flex;flex-direction:column;align-items:center;gap:4px;transform:translate(-50%,-50%) rotate(-4deg) scale(1.06);filter:drop-shadow(0 16px 18px rgba(16,10,4,.52))}
.tw7-drag-ghost img{display:block;width:124px;height:124px;object-fit:cover;border-radius:8px;background:#f7f0de;box-shadow:0 0 0 1px rgba(90,62,28,.5)}
.tw7-drag-ghost .tw7-lot-fb{width:124px;height:124px}
.tw7-drag-ghost-name{font-family:"KaiTi",serif;font-size:15px;color:#3d2d19;background:linear-gradient(180deg,#fff8e6,#f2e3c5);padding:1px 10px 2px;border-radius:2px;box-shadow:0 2px 4px rgba(30,20,8,.32)}

/* 飞走 / 飞回的三叶草 */
.tw7-fly{position:absolute;z-index:200;pointer-events:none;color:#6c9a4d;opacity:0;width:20px;height:20px;filter:drop-shadow(0 2px 2px rgba(24,40,16,.38));will-change:transform,opacity;
  animation:tw7-fly .66s cubic-bezier(.22,.68,.3,1) forwards;animation-delay:var(--delay,0s)}
.tw7-fly .tw7-clover{width:100%;height:100%;display:block}
@keyframes tw7-fly{
  0%{opacity:0;transform:translate(-50%,-50%) scale(.4) rotate(0deg)}
  14%{opacity:1}
  72%{opacity:1}
  100%{opacity:0;transform:translate(calc(-50% + var(--tx,0px)),calc(-50% + var(--ty,0px))) scale(1.16) rotate(var(--spin,140deg))}
}

/* 小铺 · 矮屏（856×495）：摊位更紧凑，所有内容一屏放下 */
@media (max-height: 560px){
  .tw7-veil-shop{padding:6px}
  .tw7-stall{width:min(900px,calc(100vw - 12px));height:calc(100vh - 10px);border-radius:15px}
  .tw7-awning{height:56px}
  .tw7-awning i{top:-14px;height:70px;border-radius:0 0 44% 44% / 0 0 15px 15px}
  .tw7-tools{top:4px;right:8px;gap:5px}
  .tw7-sign{top:27px;padding:4px 16px 5px 11px;gap:5px}
  .tw7-sign b{font-size:21px}
  .tw7-sign i{font-size:11px;margin-left:2px;padding-left:7px}
  .tw7-sign .tw7-clover{width:18px;height:18px}
  .tw7-sign:before,.tw7-sign:after{top:-12px;height:13px}
  .tw7-lamp{right:7%;top:16px}
  .tw7-lamp-cord{height:30px}
  .tw7-lamp-bulb{top:28px;width:16px;height:20px}
  .tw7-lamp-glow{left:-120px;top:-96px;width:240px;height:240px}
  .tw7-open-tag{left:16px;top:60px;font-size:11px;padding:1px 7px 2px 17px}
  .tw7-woodwall{left:16px;right:16px;top:48px;bottom:160px;border-radius:6px 6px 3px 3px}
  .tw7-shelf-zone{left:16px;right:16px;top:48px;bottom:160px}
  .tw7-lots:before,.tw7-lots:after{height:10px}
  .tw7-lots:before{top:148px}
  .tw7-lots:after{top:266px}
  .tw7-lot{width:118px}
  .tw7-lot[data-shop-id="bento_short"]{left:24%;top:42px}
  .tw7-lot[data-shop-id="bento_long"]{left:50%;top:42px}
  .tw7-lot[data-shop-id="charm"]{left:76%;top:42px}
  .tw7-lot[data-shop-id="lantern"]{left:37%;top:162px}
  .tw7-lot[data-shop-id="camera"]{left:63%;top:162px}
  .tw7-lot-art{width:84px;height:78px}
  .tw7-lot[data-shop-id="bento_short"] .tw7-lot-art{width:88px;height:80px}
  .tw7-lot[data-shop-id="bento_long"] .tw7-lot-art{width:84px;height:76px}
  .tw7-lot[data-shop-id="charm"] .tw7-lot-art{width:76px;height:70px}
  .tw7-lot[data-shop-id="lantern"] .tw7-lot-art{width:72px;height:70px}
  .tw7-lot[data-shop-id="camera"] .tw7-lot-art{width:84px;height:76px}
  .tw7-lot-fb-emoji{font-size:28px}
  .tw7-lot-meta{flex-direction:row;align-items:center;gap:4px;margin-top:2px}
  .tw7-lot-name{font-size:12px;margin-top:0;padding:0 6px 1px}
  .tw7-lot-price{font-size:12px;margin-top:0;padding:0 5px 1px 3px}
  .tw7-lot-price .tw7-clover{width:10px;height:10px}
  .tw7-lot-owned{font-size:11px;padding:1px 5px;top:0;right:-4px}
  .tw7-lot[data-shop-id="camera"] .tw7-lot-owned{top:-6px}
  .tw7-cloth{left:8%;top:62px;width:58%;height:96px}
  .tw7-cushion{left:64%;top:88px;width:24%;height:62px}
  .tw7-hang-cord{top:-34px;height:40px}
  .tw7-shelf-label{font-size:11px;padding:0 5px 1px}
  .tw7-sl-a{right:10px;top:144px}
  .tw7-sl-b{right:10px;top:262px}
  .tw7-hangtag{width:220px;padding:5px 8px 6px;bottom:calc(100% + 1px)}
  .tw7-hangtag-line{font-size:12px;line-height:1.32;margin-bottom:4px}
  .tw7-hangtag-price{font-size:12.5px}
  .tw7-tag-btn{min-height:28px;padding:2px 10px;font-size:12.5px}
  .tw7-hangtag-pin{width:10px;height:10px;top:-5px}
  .tw7-floor{height:160px;padding:0 20px 8px 24px;gap:10px}
  .tw7-bag{width:min(440px,59%);padding:20px 9px 8px;border-radius:10px 10px 16px 16px}
  .tw7-bag-handle{width:116px;height:36px;top:-22px;border-width:8px}
  .tw7-bag-flap{height:27px;top:-7px}
  .tw7-bag-flap:before{left:26px}
  .tw7-bag-flap:after{right:26px}
  .tw7-bag-head{padding:0 3px 4px}
  .tw7-bag-tag{font-size:13px}
  .tw7-bag-sub{font-size:11px}
  .tw7-slot{height:92px;padding:4px 4px 3px;border-radius:7px 7px 10px 10px;gap:1px}
  .tw7-slot-kind{font-size:11px;line-height:1.05}
  .tw7-slot-empty{font-size:11px;margin-top:3px}
  .tw7-slot-stitch{width:24px;height:16px;margin-top:2px}
  .tw7-slot-stitch:before{line-height:14px;font-size:11px}
  .tw7-slot.is-filled{padding:4px 3px 3px}
  .tw7-slot-art{width:34px;height:34px;margin:1px 0 2px}
  .tw7-slot-name{font-size:11px;line-height:1.15;max-width:100%;flex:0 0 auto}
  .tw7-slot-take{position:absolute;right:4px;top:4px;margin:0;padding:0 5px 1px;font-size:11px;line-height:1.4;border-radius:9px;background:rgba(40,26,10,.46);border-color:rgba(249,233,196,.55)}
  .tw7-jar{margin-bottom:12px}
  .tw7-jar-lid{width:68px;height:16px}
  .tw7-jar-glass{width:104px;height:104px;border-radius:13px 13px 25px 25px}
  .tw7-jar-leaf .tw7-clover{width:23px;height:23px}
  .tw7-jar-leaf:nth-child(1){left:16px;top:40px}
  .tw7-jar-leaf:nth-child(2){left:54px;top:38px}
  .tw7-jar-leaf:nth-child(3){left:33px;top:18px}
  .tw7-jar-leaf:nth-child(4){left:36px;top:57px}
  .tw7-jar-leaf:nth-child(5){left:13px;top:60px}
  .tw7-jar-leaf:nth-child(6){left:60px;top:60px}
  .tw7-jar-leaf:nth-child(7){left:24px;top:28px}
  .tw7-jar-leaf:nth-child(8){left:48px;top:17px}
  .tw7-jar-tag{min-width:70px;padding:2px 10px 3px;bottom:6px}
  .tw7-jar-tag i{font-size:11px}
  .tw7-jar-tag b{font-size:23px}
  .tw7-shop-say{bottom:166px;font-size:13px;padding:4px 12px 5px}
  .tw7-drag-ghost img,.tw7-drag-ghost .tw7-lot-fb{width:100px;height:100px}
  .tw7-fly{width:17px;height:17px}
}

/* ═══════════════════════════════════════════════════════════════════════════
 * V7 · 小邮筒：院里的旧信箱（原地小互动，不是小邮局）
 * ═══════════════════════════════════════════════════════════════════════════ */
.tw7-veil-mail{padding:10px;background:radial-gradient(ellipse at 46% 40%,rgba(80,66,38,.44),rgba(20,16,10,.85));backdrop-filter:blur(3px) saturate(.92);-webkit-backdrop-filter:blur(3px) saturate(.92)}
.tw7-mail{position:relative;width:min(770px,calc(100vw - 20px));max-height:calc(100vh - 16px);border-radius:16px;padding:12px 16px 14px;display:flex;flex-direction:column;gap:7px;overflow:hidden;color:#3d2e1e;
  background:
    radial-gradient(120% 100% at 8% 0%,rgba(255,249,230,.94),rgba(255,249,230,0) 58%),
    radial-gradient(80% 70% at 92% 96%,rgba(150,112,62,.24),transparent 62%),
    linear-gradient(165deg,#f9f0dd 0%,#f0e3c8 52%,#e7d5b4 100%);
  box-shadow:0 32px 84px rgba(0,0,0,.62),0 6px 16px rgba(0,0,0,.42),inset 0 0 0 1px rgba(255,255,255,.55),0 0 0 1px rgba(74,52,26,.55);
  animation:tw7-pop .3s cubic-bezier(.2,.9,.3,1.04) both}
.tw7-mail:before{content:"";position:absolute;inset:5px;border-radius:11px;border:1px dashed rgba(140,104,60,.36);pointer-events:none}
.tw7-mail-grain{position:absolute;inset:0;pointer-events:none;opacity:.55;mix-blend-mode:multiply;
  background-image:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='150' height='150'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.82' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 .34 0 0 0 0 .26 0 0 0 0 .16 0 0 0 .5 0'/></filter><rect width='150' height='150' filter='url(%23n)'/></svg>")}
.tw7-mhead{position:relative;z-index:4;display:flex;align-items:flex-end;justify-content:space-between;gap:10px;padding:0 2px 6px;border-bottom:1px dashed rgba(140,104,60,.34)}
.tw7-mkicker{display:block;font-family:"KaiTi",serif;font-size:11px;letter-spacing:.32em;color:#8a6c47;line-height:1.3}
.tw7-mtitle{display:flex;align-items:baseline;gap:9px;flex-wrap:wrap}
.tw7-mtitle b{font-family:"KaiTi","STKaiti",serif;font-size:27px;font-weight:400;letter-spacing:.05em;color:#3a2a1b;line-height:1.05}
.tw7-mtitle i{font-style:normal;font-family:"KaiTi",serif;font-size:13px;color:#8c6f49;letter-spacing:.05em}
.tw7-mhead-r{display:flex;align-items:center;gap:6px;padding-bottom:1px}
.tw7-mbody{position:relative;z-index:3;display:grid;grid-template-columns:236px minmax(0,1fr);gap:14px;align-items:stretch;min-height:0}

/* 左侧：立在院子里的旧邮筒 + 慢递木牌 + 一封待寄的信 */
.tw7-mside{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;border-radius:10px;padding:26px 8px 12px;overflow:hidden;
  background:
    radial-gradient(90% 54% at 50% 100%,rgba(92,110,66,.92),rgba(92,110,66,0) 78%),
    radial-gradient(120% 100% at 50% 0%,rgba(255,246,214,.62),rgba(255,246,214,0) 60%),
    linear-gradient(180deg,#c8d1af 0%,#b7c29b 42%,#95a47c 100%);
  box-shadow:inset 0 0 0 1px rgba(255,255,255,.4),inset 0 0 34px rgba(90,70,30,.22)}
.tw7-mside:before{content:"";position:absolute;left:0;right:0;bottom:0;height:42%;background:linear-gradient(180deg,rgba(70,88,48,0),rgba(70,88,48,.58));pointer-events:none}
.tw7-mtag{position:absolute;left:8px;top:8px;z-index:4;transform:rotate(-4deg);font-family:"KaiTi",serif;font-size:13px;letter-spacing:.18em;color:#fbf1d6;
  background:linear-gradient(180deg,#a4744a,#7d532f);padding:3px 8px 4px;border-radius:3px;box-shadow:0 4px 7px rgba(20,12,4,.45),inset 0 0 0 1px rgba(255,232,190,.26)}
.tw7-mtag:before{content:"";position:absolute;left:50%;top:-9px;width:1.5px;height:10px;background:rgba(90,66,36,.75)}
.tw7-mpostbox{position:relative;z-index:2;display:flex;align-items:flex-end;justify-content:center;width:190px;height:178px;margin-top:4px}
.tw7-mpostbox img{display:block;max-width:100%;max-height:100%;width:auto;height:100%;object-fit:contain;filter:drop-shadow(0 10px 10px rgba(40,28,12,.42))}
.tw7-mpostbox-fb{display:flex;align-items:center;justify-content:center;width:112px;height:140px;border-radius:14px 14px 8px 8px;background:linear-gradient(180deg,#d2795a,#b9563d 55%,#8f3e2b);color:#fff1d6;font-family:"KaiTi",serif;font-size:46px;box-shadow:0 8px 14px rgba(30,18,8,.45),inset 0 0 0 2px rgba(255,230,200,.25)}
.tw7-mpost-shadow{position:absolute;left:50%;bottom:2px;width:150px;height:16px;transform:translateX(-50%);border-radius:50%;background:radial-gradient(ellipse,rgba(28,24,10,.42),rgba(28,24,10,0) 70%);z-index:-1}
.tw7-menvelope{position:absolute;left:2px;bottom:86px;z-index:3;width:56px;height:36px;transform:rotate(-13deg);border-radius:2px;
  background:linear-gradient(180deg,#fffaf0,#f1e4c8);box-shadow:0 4px 7px rgba(24,16,6,.4),inset 0 0 0 1px rgba(140,108,64,.45);
  display:flex;align-items:center;justify-content:center}
.tw7-menvelope:before{content:"";position:absolute;left:0;right:0;top:0;height:4px;background:repeating-linear-gradient(45deg,#b9583e 0 5px,#fbf4e3 5px 10px,#6e8ba1 10px 15px,#fbf4e3 15px 20px);opacity:.85}
.tw7-menvelope:after{content:"";position:absolute;left:50%;top:3px;border-left:27px solid transparent;border-right:27px solid transparent;border-top:19px solid rgba(214,196,158,.55);transform:translateX(-50%)}
.tw7-menvelope i{position:absolute;right:5px;top:9px;width:13px;height:15px;background:linear-gradient(180deg,#ead7ac,#dcc493);border:1px solid rgba(140,104,60,.5);border-radius:1px;z-index:2}
.tw7-mside-line{position:relative;z-index:2;font-family:"KaiTi",serif;font-size:13px;letter-spacing:.08em;color:#fbf2d9;text-shadow:0 1px 2px rgba(30,24,10,.55)}
.tw7-munseen{position:relative;z-index:2;display:inline-flex;align-items:center;gap:5px;margin-top:3px;padding:2px 8px 3px;border-radius:2px;font-family:"KaiTi",serif;font-size:11.5px;color:#5a4327;
  background:linear-gradient(180deg,#fdf4df,#f0e1c2);box-shadow:0 3px 6px rgba(24,16,6,.35),0 0 0 1px rgba(140,108,64,.42);transform:rotate(-1.6deg)}
.tw7-munseen i{display:inline-block;width:13px;height:11px;background:linear-gradient(180deg,#d4a26b,#b5824f);border-radius:1px;position:relative;box-shadow:inset 0 0 0 1px rgba(80,52,22,.4)}
.tw7-munseen i:before{content:"";position:absolute;left:50%;top:0;bottom:0;width:2px;background:#8d5a2f;transform:translateX(-50%)}
.tw7-munseen i:after{content:"";position:absolute;left:0;right:0;top:50%;height:2px;background:#8d5a2f;transform:translateY(-50%)}

/* 右侧：航空边信纸 + 邮票 + 手写正文 + 投进邮筒 */
.tw7-mmain{display:flex;flex-direction:column;gap:8px;min-width:0}
.tw7-letter{position:relative;border-radius:4px;padding:11px 14px 11px 16px;overflow:hidden;
  background:
    linear-gradient(180deg,rgba(110,140,166,0) 0,rgba(110,140,166,0) 29px,rgba(110,140,166,.13) 30px) 0 0/100% 30px,
    linear-gradient(180deg,#fffdf6 0%,#fbf5e7 100%);
  box-shadow:0 7px 16px rgba(50,32,12,.3),0 0 0 1px rgba(140,108,64,.35);transition:box-shadow .18s ease,transform .18s ease}
.tw7-letter:before,.tw7-letter:after{content:"";position:absolute;left:0;right:0;height:4px;background:repeating-linear-gradient(45deg,#b9583e 0 7px,#fbf4e3 7px 14px,#6e8ba1 14px 21px,#fbf4e3 21px 28px);opacity:.82;pointer-events:none}
.tw7-letter:before{top:0}
.tw7-letter:after{bottom:0}
.tw7-letter.is-focus{box-shadow:0 9px 22px rgba(50,32,12,.34),0 0 0 2px rgba(127,144,82,.5)}
.tw7-letter.is-sent{box-shadow:0 10px 22px rgba(50,32,12,.36),0 0 0 1px rgba(160,120,60,.52);transform:rotate(-.3deg)}
.tw7-letter-head{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;position:relative;z-index:2}
.tw7-letter-addr{min-width:0;padding-top:2px}
.tw7-letter-to{display:block;font-family:"Georgia","KaiTi",serif;font-size:11.5px;letter-spacing:.14em;color:#7c603c;line-height:1.3}
.tw7-letter-page{display:block;font-family:"KaiTi",serif;font-size:12.5px;color:#9a805c;letter-spacing:.03em;margin-top:1px;line-height:1.3}
.tw7-stamp{flex:0 0 auto;position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;width:48px;height:58px;transform:rotate(3.5deg);border-radius:2px;
  background:linear-gradient(180deg,#f8e9c6 0%,#efd9aa 100%);box-shadow:0 3px 6px rgba(40,26,10,.35),0 0 0 1px rgba(140,104,60,.45);color:#5f7a4c}
.tw7-stamp:before{content:"";position:absolute;inset:3px;border:1px dashed rgba(120,86,40,.55);border-radius:1px;pointer-events:none}
.tw7-stamp .tw7-clover{width:22px;height:22px;color:#6e8a4c}
.tw7-stamp b{font-family:"KaiTi",serif;font-size:11px;font-weight:400;letter-spacing:.12em;color:#7a5c36;line-height:1}
.tw7-letter-input{position:relative;z-index:2;display:block;width:100%;height:92px;margin:5px 0 3px;padding:0 2px;border:0;outline:none;resize:none;overflow:hidden;
  font-family:"KaiTi","STKaiti",serif;font-size:18px;line-height:25px;color:#33414d;letter-spacing:.01em;cursor:text;user-select:text;-webkit-user-select:text;
  background:repeating-linear-gradient(180deg,rgba(104,132,158,0) 0 24px,rgba(104,132,158,.24) 25px)}
.tw7-letter-input::placeholder{color:#b09a78}
.tw7-letter-input:focus{background:repeating-linear-gradient(180deg,rgba(104,132,158,0) 0 24px,rgba(104,132,158,.24) 25px),rgba(255,252,235,.55);border-radius:2px}
.tw7-letter-foot{position:relative;z-index:2;display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:32px}
.tw7-letter-count{font-family:"KaiTi",serif;font-size:11px;color:#a08350;letter-spacing:.03em;white-space:nowrap}
.tw7-postscript{position:relative;align-self:flex-start;margin:6px 4px 3px;padding:8px 16px 9px;border-left:3px solid #b56752;background:repeating-linear-gradient(#f3f7ef 0 21px,#d8e2d6 22px);box-shadow:0 2px 4px #634b2a28;transform:rotate(-1deg);max-width:92%;color:#344c45}
.tw7-postscript:before{content:"";position:absolute;right:9%;top:-5px;width:42px;height:12px;background:#e0bb6a7d;transform:rotate(7deg)}
.tw7-postscript b{display:block;color:#99513e;font:600 12px/16px KaiTi,serif;letter-spacing:2px}
.tw7-postscript p{margin:0;font:15px/22px KaiTi,serif;overflow-wrap:anywhere}
.tw7-write-next{background:#556642;color:#fffbee;border-color:#4b5d37}
.tw7-write-next:hover{background:#485a38}
.tw7-ideas{display:flex;gap:5px;flex-wrap:wrap}
.tw7-ideas button{border:1px dashed #b39767;border-radius:5px;padding:4px 7px;color:#73542f;background:#fff7dd;cursor:pointer;font:600 12px/1.3 KaiTi,serif}
.tw7-ideas button:hover,.tw7-ideas button:focus-visible{background:#f3dc9c;transform:translateY(-1px)}
.tw7-letter-foot .tw7-post-btn{flex-shrink:0}
.tw7-letter-wait{font-family:"KaiTi",serif;font-size:12px;color:#a08350;letter-spacing:.08em}
.tw7-post-btn{min-height:34px;padding:3px 16px;border:0;border-radius:3px;cursor:pointer;font-family:"KaiTi",serif;font-size:14.5px;letter-spacing:.06em;color:#fff5dd;
  background:linear-gradient(180deg,#ab6040 0%,#8a4a2f 100%);box-shadow:0 3px 0 #663823,0 5px 9px rgba(24,14,4,.36),inset 0 1px 0 rgba(255,226,190,.3);transition:transform .12s ease,box-shadow .12s ease}
.tw7-post-btn:hover:not(:disabled){transform:translateY(-1px);box-shadow:0 4px 0 #663823,0 7px 11px rgba(24,14,4,.4)}
.tw7-post-btn:active:not(:disabled){transform:translateY(1px);box-shadow:0 1px 0 #663823}
.tw7-post-btn:focus-visible{outline:2px dashed #6d8150;outline-offset:2px}
.tw7-post-btn:disabled{opacity:.72;cursor:default}
.tw7-post-btn.is-clear{background:linear-gradient(180deg,#8c7a5c,#73634a);box-shadow:0 3px 0 #554735,0 4px 8px rgba(24,14,4,.3)}
.tw7-sent-stamp{position:absolute;right:78px;top:56px;z-index:5;transform:rotate(-8deg);font-family:"KaiTi",serif;font-size:17px;letter-spacing:.1em;color:rgba(164,72,48,.88);
  border:2px solid rgba(164,72,48,.7);border-radius:3px;padding:1px 8px 2px;background:rgba(255,250,236,.42);animation:tw7-stamp-in .3s cubic-bezier(.2,.9,.3,1.06) both;pointer-events:none}
@keyframes tw7-stamp-in{0%{opacity:0;transform:rotate(-8deg) scale(1.5)}60%{opacity:1;transform:rotate(-8deg) scale(.94)}100%{opacity:1;transform:rotate(-8deg) scale(1)}}
.tw7-mmsg{position:relative;z-index:2;display:block;margin-top:3px;font-family:"KaiTi",serif;font-size:12.5px;line-height:1.4;color:#5f7248;letter-spacing:.02em}
.tw7-mmsg.is-err{color:#a3472e}

/* 看信：它上次回你 + 最近便签 */
.tw7-mafter{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.tw7-mreply,.tw7-mnote{position:relative;min-width:0;padding:6px 9px 7px 11px;border-radius:2px;box-shadow:0 3px 7px rgba(40,26,10,.22),0 0 0 1px rgba(130,100,58,.3)}
.tw7-mreply{background:linear-gradient(180deg,#f7f9f7,#eaf0f2);border-left:3px solid rgba(168,88,68,.62);transform:rotate(-.5deg)}
.tw7-mnote{background:linear-gradient(180deg,#fdf6e2,#f5e9cc);transform:rotate(.6deg)}
.tw7-mreply-k,.tw7-mnote-k{display:block;font-family:"KaiTi",serif;font-size:11px;letter-spacing:.14em;color:#9a604a;margin-bottom:1px}
.tw7-mnote-k{color:#97703e}
.tw7-mreply p,.tw7-mnote p{margin:0;font-family:"FangSong","STFangsong",serif;font-size:13px;line-height:1.45;color:#34414c;white-space:pre-wrap;overflow-wrap:anywhere}
.tw7-mnote p{font-family:"KaiTi",serif;font-size:13.5px;color:#40311e}
.tw7-mreply p.is-none,.tw7-mnote p.is-none{color:#a8946f;font-family:"KaiTi",serif;font-size:12px}

/* 空信纸 */
.tw7-letter--empty{min-height:210px;display:flex;flex-direction:column}
.tw7-mempty{position:relative;z-index:2;flex:1 1 auto;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;text-align:center;padding:16px 20px 8px}
.tw7-mempty-line{display:block;width:74px;height:34px;margin-bottom:2px;border-radius:50% 50% 46% 46%;border:1.6px dashed rgba(150,118,70,.5);position:relative;opacity:.85}
.tw7-mempty-line:before{content:"";position:absolute;left:50%;top:50%;width:30px;height:20px;transform:translate(-50%,-50%);border:1.5px solid rgba(150,118,70,.5);border-radius:2px;background:linear-gradient(180deg,rgba(248,238,214,.7),rgba(238,224,194,.6))}
.tw7-mempty-line:after{content:"";position:absolute;left:50%;top:calc(50% - 10px);border-left:15px solid transparent;border-right:15px solid transparent;border-top:10px solid rgba(150,118,70,.38);transform:translateX(-50%)}
.tw7-mempty b{font-family:"KaiTi",serif;font-size:19px;font-weight:400;color:#5a4630;letter-spacing:.06em}
.tw7-mempty p{margin:0;font-family:"KaiTi",serif;font-size:12.5px;line-height:1.65;color:#8d7859;max-width:330px}
.tw7-mempty small{font-family:"KaiTi",serif;font-size:11px;color:#ad9878;letter-spacing:.06em}

/* 邮筒 · 矮屏（856×495） */
@media (max-height: 560px){
  .tw7-veil-mail{padding:6px}
  .tw7-mail{padding:9px 12px 10px;width:min(770px,calc(100vw - 12px));border-radius:13px;gap:5px}
  .tw7-mhead{padding-bottom:4px}
  .tw7-mtitle b{font-size:22px}
  .tw7-mtitle i{font-size:12px}
  .tw7-mkicker{font-size:11px}
  .tw7-mbody{grid-template-columns:196px minmax(0,1fr);gap:10px}
  .tw7-mside{padding:22px 6px 9px}
  .tw7-mtag{font-size:11.5px;padding:2px 6px 3px}
  .tw7-mpostbox{width:150px;height:138px;margin-top:2px}
  .tw7-menvelope{left:2px;bottom:70px;width:46px;height:30px}
  .tw7-menvelope:after{border-left:22px solid transparent;border-right:22px solid transparent;border-top:16px solid rgba(214,196,158,.55)}
  .tw7-mside-line{font-size:12px}
  .tw7-munseen{font-size:11px;padding:1px 6px 2px}
  .tw7-mmain{gap:6px}
  .tw7-letter{padding:8px 11px 8px 12px}
  .tw7-letter-to{font-size:11px}
  .tw7-letter-page{font-size:11.5px}
  .tw7-stamp{width:42px;height:52px}
  .tw7-stamp .tw7-clover{width:19px;height:19px}
  .tw7-stamp b{font-size:11px}
  .tw7-letter-input{height:72px;font-size:16.5px;line-height:24px;margin:3px 0 2px;background:repeating-linear-gradient(180deg,rgba(104,132,158,0) 0 23px,rgba(104,132,158,.24) 24px)}
  .tw7-letter-input:focus{background:repeating-linear-gradient(180deg,rgba(104,132,158,0) 0 23px,rgba(104,132,158,.24) 24px),rgba(255,252,235,.55)}
  .tw7-letter-count{font-size:11px}
  .tw7-post-btn{min-height:32px;font-size:13.5px;padding:2px 13px}
  .tw7-sent-stamp{right:64px;top:44px;font-size:15px}
  .tw7-mmsg{font-size:11.5px}
  .tw7-mreply,.tw7-mnote{padding:4px 7px 5px 9px}
  .tw7-mreply-k,.tw7-mnote-k{font-size:11px}
  .tw7-mreply p,.tw7-mnote p{font-size:11.5px;line-height:1.42}
  .tw7-mnote p{font-size:12px}
  .tw7-letter--empty{min-height:200px}
  .tw7-mempty{padding:8px 14px 4px}
  .tw7-mempty b{font-size:17px}
  .tw7-mempty p{font-size:11.5px}
}

@media (prefers-reduced-motion: reduce){
  .tw7-veil,.tw7-book,.tw7-stage-inner,.tw7-curl,.tw7-piece,.tw7-note,.tw7-stall,.tw7-hangtag,.tw7-shop-say,.tw7-lot-back,.tw7-lot-art,.tw7-jar,.tw7-lamp-bulb,.tw7-jar-leaf,.tw7-letter,.tw7-sent-stamp,.tw7-mail{animation:none!important;transition:none!important}
  .tw7-fly{display:none!important}
}

/* ═════════════ V8 · 日记本统一：旅行手账页也像同一本皮革活页簿（与 35 的日记页同纹） ═════════════ */
.tw7-veil-journal{padding:10px;
  background:
    radial-gradient(ellipse at 50% 24%,rgba(255,214,144,.22),transparent 46%),
    radial-gradient(ellipse at 50% 48%,rgba(64,48,28,.34),rgba(14,10,6,.92) 80%);
  backdrop-filter:blur(5px) saturate(.82);-webkit-backdrop-filter:blur(5px) saturate(.82)}
.tw7-veil-journal:before{content:"";position:absolute;inset:0;z-index:0;pointer-events:none;opacity:.55;
  background:
    radial-gradient(circle at 16% 20%,rgba(255,224,166,.75) 0 1.5px,transparent 2.5px),
    radial-gradient(circle at 74% 32%,rgba(255,224,166,.55) 0 1.2px,transparent 2.2px),
    radial-gradient(circle at 40% 82%,rgba(255,224,166,.5) 0 1.4px,transparent 2.4px),
    radial-gradient(circle at 90% 66%,rgba(255,224,166,.55) 0 1.2px,transparent 2.2px);
  background-size:340px 280px;background-repeat:repeat;
  animation:tw7-diary-bokeh 18s ease-in-out infinite alternate}
@keyframes tw7-diary-bokeh{0%{transform:translate3d(0,0,0);opacity:.35}60%{opacity:.7}100%{transform:translate3d(14px,-16px,0);opacity:.45}}
.tw7-journal .tw7-page:before{content:"";position:absolute;left:0;top:0;bottom:0;width:16px;z-index:1;pointer-events:none;border-radius:5px 0 0 5px;
  background:linear-gradient(90deg,rgba(70,46,22,.25),rgba(70,46,22,.05) 55%,transparent)}
.tw7-journal .tw7-page{box-shadow:inset 0 0 48px rgba(112,78,32,.17),inset 0 0 0 1px rgba(255,255,255,.55),0 0 0 1px rgba(64,44,22,.55),5px 5px 0 #d7c59f,9px 9px 0 #c7b184,14px 16px 22px rgba(0,0,0,.38)}
.tw7-jkicker-t{letter-spacing:.2em}
.tw7-diary-seal{position:relative;flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:38px;height:38px;border-radius:50%;margin-right:2px;
  background:radial-gradient(circle at 34% 26%,#c85b42,#9e392b 58%,#74231b);color:#ffead9;
  border:2px solid rgba(255,224,196,.42);font-family:"KaiTi","STKaiti",serif;font-size:9.5px;font-weight:700;letter-spacing:.02em;line-height:1;
  box-shadow:0 4px 10px rgba(60,20,10,.38),inset 0 1px 2px rgba(255,220,190,.45),inset 0 -3px 6px rgba(60,20,10,.3);transform:rotate(5deg)}
.tw7-diary-seal:before{content:"";position:absolute;inset:3px;border-radius:50%;border:1px dashed rgba(255,223,198,.55);pointer-events:none}
/* 统一日记本：手账内页只交出舞台，外壳/页眉/页脚由 TwDiaryBook 托管 */
.tw7-jembed{position:relative;display:flex;flex-direction:column;flex:1 1 auto;width:100%;height:auto;min-height:0;overflow:hidden}
.tw7-jembed *{box-sizing:border-box}
.tw7-jembed .tw7-piece{position:absolute}
.tw7-jembed-tools{position:relative;z-index:6;flex:0 0 auto;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:0 2px 4px;min-height:22px}
.tw7-jembed-tools .tw7-jkicker{gap:4px}
.tw7-jembed-tools .tw7-jkicker-t{font-size:11.5px;letter-spacing:.16em}
.tw7-jembed-tools .tw7-jkicker small.tw7-jhintline{font-size:10.5px;letter-spacing:.03em}
.tw7-jembed-tools .tw7-textbtn{padding:2px 7px;font-size:11px}
.tw7-jembed .tw7-stage{flex:1 1 auto;min-height:0}
.tw7-jembed .tw7-savemsg{top:22px;right:10px}
@media (max-height: 560px){
  .tw7-diary-seal{width:29px;height:29px;font-size:8px}
  .tw7-jkicker-t{font-size:10.5px;letter-spacing:.12em}
  .tw7-jembed-tools{min-height:19px;padding-bottom:2px}
  .tw7-jembed-tools .tw7-jkicker-t{font-size:10px}
  .tw7-jembed-tools .tw7-jkicker small.tw7-jhintline{display:none}
}
@media (prefers-reduced-motion: reduce){
  .tw7-veil-journal:before{animation:none!important;opacity:.5}
}

/* ═════════════ V9 · 海盐手账：清爽、明亮、大字好读的拼贴页（与日记同一套白日梦配色） ═════════════ */
.tw7-veil-journal{
  background:
    radial-gradient(ellipse at 50% 10%,rgba(152,215,255,.30),transparent 46%),
    radial-gradient(ellipse at 50% 46%,rgba(22,52,84,.32),rgba(7,17,32,.94) 78%);
}
.tw7-veil-journal:before{
  background:
    radial-gradient(circle at 15% 20%,rgba(255,255,255,.9) 0 1.3px,transparent 2px),
    radial-gradient(circle at 76% 16%,rgba(255,224,140,.9) 0 1.6px,transparent 2.4px),
    radial-gradient(circle at 88% 66%,rgba(159,216,245,.85) 0 1.4px,transparent 2.2px),
    radial-gradient(circle at 26% 80%,rgba(255,255,255,.7) 0 1px,transparent 1.8px);
  background-size:240px 220px,310px 280px,260px 300px,220px 260px;opacity:.72;
}
.tw7-journal{
  background:
    radial-gradient(circle at 14% 16%,rgba(255,255,255,.22) 0 1.3px,transparent 2.2px) 0 0/46px 44px,
    radial-gradient(circle at 72% 26%,rgba(255,215,120,.42) 0 1.7px,transparent 2.7px) 0 0/73px 66px,
    radial-gradient(circle at 42% 80%,rgba(143,211,244,.35) 0 1.4px,transparent 2.4px) 0 0/58px 56px,
    linear-gradient(148deg,#3b6a94 0%,#2b4f74 34%,#1c3858 68%,#122842 100%);
  box-shadow:0 34px 80px rgba(2,14,30,.68),0 8px 20px rgba(2,14,30,.45),inset 0 1px 0 rgba(227,245,255,.42);
}
.tw7-journal .tw7-stitch{border-top-color:rgba(196,229,255,.42);border-bottom-color:rgba(196,229,255,.22)}
.tw7-journal .tw7-page{
  background:
    radial-gradient(circle at 20px 20px,rgba(47,127,193,.13) 1.15px,transparent 1.7px) 0 0/23px 23px,
    radial-gradient(75% 64% at 94% 0%,rgba(159,216,245,.34),transparent 68%),
    radial-gradient(52% 46% at 2% 100%,rgba(255,209,102,.22),transparent 70%),
    linear-gradient(165deg,#fffefb 0%,#fbfdff 50%,#eef8ff 100%);
  box-shadow:0 0 0 1px rgba(164,209,240,.55),5px 5px 0 #cfe5f7,9px 9px 0 #b9d8f0,15px 16px 26px rgba(1,12,27,.55);
}
.tw7-journal .tw7-page:before{background:linear-gradient(90deg,rgba(19,52,86,.26),rgba(19,52,86,.05) 40%,transparent 70%)}
.tw7-journal .tw7-grain{opacity:.22;background:
  radial-gradient(circle at 25% 25%,rgba(47,127,193,.18) 0 1px,transparent 1.4px),
  radial-gradient(circle at 70% 60%,rgba(255,107,91,.12) 0 1px,transparent 1.4px);
  background-size:29px 31px,37px 43px}
.tw7-journal .tw7-jkicker-t{font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:11.5px;font-weight:700;letter-spacing:.1em;color:#2d78b8}
.tw7-journal .tw7-jkicker small{font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;color:#5f748d}
.tw7-journal .tw7-jtitle{font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-weight:800;color:#18304c;text-shadow:none}
.tw7-journal .tw7-jsub{font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;color:#5f748d}
.tw7-journal .tw7-textbtn{font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;border-radius:999px;border-color:rgba(47,127,193,.28);color:#245f91;background:#fff}
.tw7-journal .tw7-textbtn:hover{background:#e9f6ff;border-color:#7fc5ee}
.tw7-journal .tw7-jfoot .tw7-turn{border-radius:999px;border:1.5px solid rgba(47,127,193,.28);background:#fff;color:#225b8d;font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-weight:700;box-shadow:0 2px 5px rgba(26,72,112,.10)}
.tw7-journal .tw7-jfoot .tw7-turn:hover:not(:disabled){background:#e9f6ff;border-color:#7fc5ee}
.tw7-journal .tw7-pageno b{font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-weight:800;color:#1c4068}
.tw7-journal .tw7-pageno i{font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;color:#6c85a0}

/* 内嵌工具行：只留一句轻提示 + 一颗摊回原样 */
.tw7-jembed-tools{justify-content:space-between;gap:6px;padding:0 2px 5px;min-height:24px}
.tw7-jembed-hint{display:inline-flex;align-items:center;gap:5px;padding:3px 10px 3px 7px;border-radius:999px;border:1px dashed #9ed4f0;background:#edf9ff;color:#3b739e;
  font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:10.5px;font-weight:600;letter-spacing:.01em;line-height:1.35;white-space:nowrap}
.tw7-jembed-hint .tw7-clover{width:13px;height:13px;color:#3ba796;margin:0;flex:0 0 auto}
.tw7-jembed-tools .tw7-textbtn{padding:4px 11px;border-radius:999px;border:1.5px solid #a9d9f2;background:#fff;color:#245f91;font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:11px;font-weight:700;box-shadow:0 2px 5px rgba(26,72,112,.10)}
.tw7-jembed-tools .tw7-textbtn:hover{background:#e9f6ff;border-color:#7fc5ee;transform:translateY(-1px)}
.tw7-jembed-tools .tw7-textbtn:focus-visible{outline:2px dashed #2f7fc1;outline-offset:2px}
.tw7-jembed .tw7-savemsg{top:28px;right:10px;font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;border-radius:999px;border-color:#b8e0f4;background:#f4fbff;color:#2a698f;font-weight:600}
.tw7-jembed .tw7-savemsg.is-error{color:#b4424e;border-color:#ffc3c9;background:#fff5f5}
.tw7-jembed .tw7-stage{background:transparent}
.tw7-jembed .tw7-stage-inner:after{background:linear-gradient(180deg,transparent,rgba(227,244,255,.55));height:28px}

/* 票根：柠檬黄 × 蓝色小字，亮起来 */
.tw7-ticket{width:300px;height:70px;filter:drop-shadow(0 5px 7px rgba(22,67,105,.22))}
.tw7-ticket-body{
  background:
    radial-gradient(120% 160% at 6% 0%,rgba(255,255,255,.8),rgba(255,255,255,0) 55%),
    repeating-linear-gradient(45deg,rgba(47,127,193,.07) 0 1px,transparent 1px 7px),
    linear-gradient(135deg,#fff5cf 0%,#ffe49a 52%,#ffd166 100%);
  box-shadow:inset 0 0 0 1.5px rgba(214,162,66,.55),0 1px 0 rgba(255,255,255,.8);
}
.tw7-ticket-kicker{font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:10.5px;font-weight:700;letter-spacing:.03em;color:#4a6f8d}
.tw7-ticket-kicker .tw7-clover{color:#ff6b5b}
.tw7-ticket-kicker span:last-child{font-family:"Consolas","Courier New",monospace;font-size:10.5px;color:#86632a}
.tw7-ticket-code{font-family:"Consolas","Courier New",monospace;font-size:11px;font-weight:700;color:#245b89;letter-spacing:.03em}
.tw7-ticket-route{font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:20px;font-weight:800;line-height:1.1;color:#18304c;letter-spacing:.01em}
.tw7-ticket-foot{font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:11px;font-weight:600;color:#3c6288}
.tw7-ticket-foot em{font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:11px;letter-spacing:.02em}
.tw7-ticket-stub{border-left:1.5px dashed rgba(47,127,193,.42)}
.tw7-ticket-stub b{font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:14px;font-weight:800;color:#1b3a57}
.tw7-ticket-stub small{font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:10px;color:#40678c;letter-spacing:.03em}
.tw7-barcode{opacity:.45;background:repeating-linear-gradient(90deg,#1c4670 0 1.5px,transparent 1.5px 3px,#1c4670 3px 3.6px,transparent 3.6px 5px,#1c4670 5px 7px,transparent 7px 8px)}
.tw7-ticket:after{border-color:rgba(255,107,91,.35);box-shadow:0 0 0 2px rgba(255,107,91,.1)}

/* 照片卡：干净白边、饱和度正常，告别土黄滤镜 */
.tw7-photo{padding:7px 7px 0;border-radius:5px;background:linear-gradient(180deg,#ffffff 0%,#fffefa 70%,#f9fcff 100%);
  box-shadow:0 8px 20px rgba(20,65,105,.20),0 0 0 1px rgba(47,127,193,.16);color:#20364d}
.tw7-photo[data-card-slot="0"]{--pcw:184px}
.tw7-photo[data-card-slot="1"]{--pcw:158px}
.tw7-photo[data-card-slot="2"]{--pcw:148px}
.tw7-photo[data-card-slot="3"]{--pcw:144px}
.tw7-photo[data-card-slot="4"]{--pcw:136px}
.tw7-photo-art{background:#e8f3fb;border-radius:4px;box-shadow:inset 0 0 0 1px rgba(30,75,115,.10)}
.tw7-photo-art img{filter:saturate(1.05) contrast(1.02)}
.tw7-photo-fb{font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;color:#5f88aa;background:radial-gradient(circle at 40% 30%,#f2faff,#dceffb)}
.tw7-photo-cap{padding:6px 3px 7px}
.tw7-photo-cap b{font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:13.5px;font-weight:700;line-height:1.35;color:#1b3550}
.tw7-photo-cap small{font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:10.5px;font-weight:500;letter-spacing:.01em;color:#6b8298;line-height:1.55}
.tw7-photo-cap small i{background:#ff6b5b}
.tw7-photo-ov{font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-weight:700;color:#ff5f59;background:#fff;border:1.5px dashed rgba(255,102,94,.65);border-radius:999px;padding:2px 7px}
.tw7-tape{background:repeating-linear-gradient(90deg,rgba(255,255,255,.4) 0 4px,rgba(255,255,255,0) 4px 8px),linear-gradient(180deg,rgba(143,211,244,.82),rgba(104,189,233,.72));box-shadow:0 1px 2px rgba(30,84,127,.18);opacity:.9}
.tw7-pc-corner{background:linear-gradient(135deg,rgba(28,66,100,.75),rgba(15,42,68,.9))}

/* 短句卡：圆角白卡 + 蓝色竖线，字号放大好读 */
.tw7-copy{filter:drop-shadow(0 7px 16px rgba(20,62,99,.16));width:322px}
.tw7-copy--lines{width:312px}
.tw7-copy-paper{padding:12px 18px 12px 22px;border-radius:12px;clip-path:none;color:#20364d;
  background:linear-gradient(165deg,#ffffff 0%,#f8fcff 100%);border:1px solid rgba(47,127,193,.20);
  box-shadow:0 1px 0 #fff inset;font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:15.5px;line-height:1.72;font-weight:500}
.tw7-copy-paper:before{left:10px;top:11px;bottom:11px;width:3px;border-radius:3px;background:linear-gradient(180deg,#9bd8f5,#3f9fd8)}
.tw7-copy--note .tw7-copy-paper{font-size:16px;padding:12px 19px 13px 23px;background:linear-gradient(160deg,#f3fbff 0%,#e7f6ff 100%);border-color:#b8e2f7}
.tw7-copy--lines .tw7-copy-paper{padding:11px 18px 12px 23px;font-size:15px;background:linear-gradient(160deg,#fffefa 0%,#fff8e8 100%);border-color:#f3dfaa}
.tw7-copy-k{font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:10.5px;font-weight:700;letter-spacing:.05em;color:#2c7caf;margin-bottom:4px;line-height:1.45}
.tw7-copy--lines .tw7-copy-k{color:#a37a2c}
.tw7-copy--note .tw7-copy-t:before,.tw7-copy--note .tw7-copy-t:after{color:#68b8e3;font-family:Georgia,serif;font-size:1.15em}
.tw7-copy--lines p{color:#394b5f}
.tw7-copy--lines p:nth-child(2){color:#394b5f}
.tw7-copy-tape{background:repeating-linear-gradient(90deg,rgba(255,255,255,.42) 0 4px,rgba(255,255,255,0) 4px 8px),linear-gradient(180deg,rgba(255,185,193,.88),rgba(255,153,169,.8));box-shadow:0 1px 2px rgba(120,50,60,.18)}

/* 小提示：薄荷便签 */
.tw7-clue{filter:drop-shadow(0 5px 11px rgba(21,88,73,.16));width:320px}
.tw7-clue-paper{padding:8px 16px 9px 13px;border-radius:11px;clip-path:none;gap:9px;color:#1e4d46;border:1px solid #a9e5d8;background:linear-gradient(135deg,#eefcf7 0%,#d9f6ed 100%);font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:13.5px;line-height:1.55;font-weight:500}
.tw7-clue-k{font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:10.5px;font-weight:700;letter-spacing:.03em;color:#1c8777;border:1.4px solid rgba(28,135,119,.5);border-radius:999px;padding:2px 8px;transform:rotate(-2deg);background:#fff}
.tw7-clue-pin{background:radial-gradient(circle at 35% 30%,#ffd7dc,#ff6b7b 58%,#cc3f57);box-shadow:0 1px 2px rgba(50,15,25,.32)}
.tw7-clue-paper:after{display:none}

/* 回信：淡紫信纸卡 */
.tw7-reply{filter:drop-shadow(0 6px 14px rgba(62,48,120,.16));width:258px}
.tw7-reply-paper{padding:10px 16px 12px 22px;border-radius:12px;clip-path:none;border-left:3px solid #8b88df;background:linear-gradient(160deg,#f7f5ff 0%,#ecebff 100%);color:#2c3555;font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:14px;line-height:1.65;font-weight:500}
.tw7-reply-k{font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:10.5px;font-weight:700;letter-spacing:.05em;color:#6b66b5;margin-bottom:2px}
.tw7-clip{border-color:#7a77d0}
.tw7-clip:before{border-color:#7a77d0}
.tw7-thread path{stroke:#8c88de}

/* 便签：柠檬便利贴，按钮换成珊瑚色行动 */
.tw7-note{width:250px;border-radius:11px;padding:11px 10px 8px;background:linear-gradient(165deg,#fff8d6 0%,#ffedaa 65%,#ffe58e 100%);border:1px solid #ffe08a;
  box-shadow:0 9px 20px rgba(90,70,14,.22),0 1px 0 rgba(255,255,255,.65) inset}
.tw7-note:before{width:58px;height:15px;background:linear-gradient(180deg,rgba(255,190,197,.9),rgba(255,155,173,.82));box-shadow:0 1px 2px rgba(90,40,45,.18)}
.tw7-note:after{border-color:transparent transparent rgba(255,199,92,.95) transparent}
.tw7-note.is-pinned{box-shadow:0 7px 15px rgba(90,70,14,.2),0 1px 0 rgba(255,255,255,.65) inset,inset 0 0 0 1px rgba(210,155,40,.18)}
.tw7-note-k{font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:10.5px;font-weight:700;letter-spacing:.04em;color:#8e651b}
.tw7-note-grip{color:#b18a3f}
.tw7-note textarea{height:40px;background:repeating-linear-gradient(180deg,rgba(150,110,50,0) 0 19px,rgba(173,133,55,.2) 20px);font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:13.5px;line-height:20px;color:#3d321b;padding:0 1px}
.tw7-note textarea::placeholder{color:#a18a54;opacity:.9}
.tw7-note textarea:focus{background:repeating-linear-gradient(180deg,rgba(150,110,50,0) 0 19px,rgba(173,133,55,.2) 20px),rgba(255,252,228,.55);border-radius:6px}
.tw7-note-count{font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:10px;color:#9a7c3b}
.tw7-note-save{margin-left:auto;border:0;background:linear-gradient(180deg,#ff8371,#ff5f59);color:#fff;border-radius:999px;padding:4px 12px;font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:11px;font-weight:700;letter-spacing:.02em;line-height:1.35;box-shadow:0 2px 6px rgba(191,64,52,.28);cursor:pointer;transition:transform .15s,filter .15s,box-shadow .15s}
.tw7-note-save:hover:not(:disabled){background:linear-gradient(180deg,#ff8f7e,#ff6861);transform:translateY(-1px);box-shadow:0 4px 9px rgba(191,64,52,.32)}
.tw7-note-save:focus-visible{outline:2px dashed #2f7fc1;outline-offset:2px}
.tw7-note-save.is-dirty{background:linear-gradient(180deg,#ff9f55,#ff7c45);box-shadow:0 3px 8px rgba(190,100,35,.3)}
.tw7-note-stamp{font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:10px;font-weight:700;color:#c14c55;border:1.5px solid rgba(214,88,98,.55);border-radius:999px;padding:1px 6px;transform:rotate(5deg);background:#fff8;letter-spacing:.02em}
.tw7-note-status{font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:10px;line-height:1.4;color:#87672f;margin-top:2px}

/* 贴纸：蓝墨邮戳 / 绿叶子 / 珊瑚叠印 */
.tw7-sticker{filter:drop-shadow(0 3px 5px rgba(25,65,100,.2))}
.tw7-postmark{border-color:rgba(47,127,193,.75);color:#2c73a5;background:rgba(240,250,255,.7);font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;opacity:.88;box-shadow:inset 0 0 0 2px rgba(236,249,255,.85),inset 0 0 0 3.2px rgba(47,127,193,.35)}
.tw7-postmark b{font-weight:700;letter-spacing:.04em;font-size:12px}
.tw7-postmark i{font-family:"Consolas","Courier New",monospace;font-size:10px;color:#3a80b0}
.tw7-postmark:before{border-color:rgba(47,127,193,.5)}
.tw7-leafstamp{background:linear-gradient(180deg,#f4fcf4,#dff5e4);box-shadow:0 0 0 1px rgba(86,157,102,.35);border-radius:6px}
.tw7-leafstamp:after{border-color:rgba(75,152,92,.45);border-radius:4px}
.tw7-leafstamp .tw7-clover{color:#3d9b72}
.tw7-leafstamp small{font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:10px;font-weight:700;color:#3e7c5c}
.tw7-copystamp{border-color:rgba(255,107,91,.72);color:#e45c58;font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif}
.tw7-copystamp b{font-weight:800;letter-spacing:.02em;font-size:11px}
.tw7-copystamp small{font-family:"Consolas","Courier New",monospace;font-size:10px}

@media (max-height: 560px){
  .tw7-jembed-tools{min-height:20px;padding-bottom:3px}
  .tw7-jembed-hint{font-size:9.5px;padding:2px 8px 2px 6px}
  .tw7-jembed-tools .tw7-textbtn{padding:3px 9px;font-size:10px}
  .tw7-copy-paper{font-size:13.5px;line-height:1.62;padding:9px 14px 9px 18px}
  .tw7-copy--note .tw7-copy-paper{font-size:14px}
  .tw7-copy--lines .tw7-copy-paper{font-size:13px}
  .tw7-copy-k{font-size:9.5px;margin-bottom:2px}
  .tw7-clue-paper{font-size:12px;padding:5px 12px 6px 9px}
  .tw7-clue-k{font-size:9.5px;padding:1px 6px}
  .tw7-reply-paper{font-size:12px;line-height:1.55;padding:7px 12px 8px 16px}
  .tw7-ticket{height:64px}
  .tw7-ticket-route{font-size:18px}
  .tw7-ticket-kicker{font-size:9.5px}
  .tw7-ticket-foot{font-size:10px}
  .tw7-photo-cap b{font-size:12px}
  .tw7-photo-cap small{font-size:9.5px}
  .tw7-note{padding:8px 8px 6px;width:212px}
  .tw7-note textarea{height:34px;font-size:12.5px;line-height:18px}
  .tw7-note-k{font-size:9.5px}
  .tw7-note-save{padding:2px 10px;font-size:10px}
  .tw7-postmark{width:52px;height:52px}
  .tw7-leafstamp{width:40px;height:46px}
}
@media (prefers-reduced-motion: reduce){
  .tw7-jembed-hint,.tw7-jembed-tools .tw7-textbtn,.tw7-note-save{transition:none!important}
  .tw7-jembed-hint,.tw7-note-save{animation:none!important}
}

/* V9.1：手账里的鲨猪本猪贴纸 + 便签 60 字完整可见 */
.tw7-bongostamp{width:84px;padding:4px 4px 2px;border-radius:9px;background:linear-gradient(180deg,#ffffff,#f2fbff);border:1px solid rgba(47,127,193,.22);
  box-shadow:0 7px 16px rgba(20,66,102,.20);overflow:hidden}
.tw7-bongo-img{display:block;width:100%;height:auto;border-radius:5px;background:#eaf6ff;pointer-events:none;user-select:none;-webkit-user-drag:none}
.tw7-bongo-cap{display:block;text-align:center;font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:10px;font-weight:700;color:#245f91;margin-top:2px;line-height:1.25;letter-spacing:.01em}
.tw7-note textarea{height:auto;min-height:64px;max-height:96px;overflow-y:auto;line-height:20px;scrollbar-width:thin;scrollbar-color:#c9b06a transparent}
@media (max-height: 560px){
  .tw7-bongostamp{display:none!important}
  .tw7-note{width:236px}
  .tw7-note textarea{min-height:56px;max-height:72px;line-height:18px;font-size:12.5px}
}

/* V9.2：4 张卡 + 回信的压力页——只重排、不缩正文，仍要零遮挡 */
.tw7-stage.is-crowded .tw7-bongostamp,.tw7-stage.is-crowded .tw7-postmark,.tw7-stage.is-crowded .tw7-leafstamp{display:none!important}
.tw7-stage.is-crowded .tw7-photo[data-card-slot="0"]{--pcw:140px}
.tw7-stage.is-crowded .tw7-photo[data-card-slot="1"]{--pcw:128px}
.tw7-stage.is-crowded .tw7-photo[data-card-slot="2"]{--pcw:122px}
.tw7-stage.is-crowded .tw7-photo[data-card-slot="3"]{--pcw:120px}
.tw7-stage.is-crowded .tw7-photo[data-card-slot="4"]{--pcw:120px}
.tw7-stage.is-crowded .tw7-copy{width:300px}
.tw7-stage.is-crowded .tw7-copy--lines{width:290px}
.tw7-stage.is-crowded .tw7-clue{width:320px}
.tw7-stage.is-crowded .tw7-note{width:340px}
.tw7-stage.is-crowded .tw7-reply{width:340px}
.tw7-stage.is-crowded .tw7-reply-paper{font-size:13px;line-height:1.55;padding:7px 13px 8px 17px}
.tw7-stage.is-crowded .tw7-note textarea{height:64px;min-height:64px;max-height:64px;overflow-y:auto}
@media (max-height: 560px){
  .tw7-stage.is-crowded .tw7-photo[data-card-slot="0"]{--pcw:102px}
  .tw7-stage.is-crowded .tw7-photo[data-card-slot="1"]{--pcw:96px}
  .tw7-stage.is-crowded .tw7-photo[data-card-slot="2"]{--pcw:92px}
  .tw7-stage.is-crowded .tw7-photo[data-card-slot="3"]{--pcw:90px}
  .tw7-stage.is-crowded .tw7-photo[data-card-slot="4"]{--pcw:90px}
  .tw7-stage.is-crowded .tw7-photo{padding:5px 5px 0}
  .tw7-stage.is-crowded .tw7-photo-cap{padding:4px 2px 5px}
  .tw7-stage.is-crowded .tw7-photo-cap b{font-size:11px}
  .tw7-stage.is-crowded .tw7-photo-cap small{font-size:8.5px}
  .tw7-stage.is-crowded .tw7-copy{width:300px}
  .tw7-stage.is-crowded .tw7-copy--lines{width:290px}
  .tw7-stage.is-crowded .tw7-copy-paper{font-size:12px;line-height:1.52;padding:7px 11px 7px 15px}
  .tw7-stage.is-crowded .tw7-copy--lines .tw7-copy-paper{font-size:11.5px;line-height:1.52}
  .tw7-stage.is-crowded .tw7-copy-k{font-size:8.5px;margin-bottom:1px}
  .tw7-stage.is-crowded .tw7-note{width:400px;padding:8px 8px 6px}
  .tw7-stage.is-crowded .tw7-reply{width:400px}
  .tw7-stage.is-crowded .tw7-reply-paper{font-size:11.5px;line-height:1.5;padding:6px 11px 7px 14px}
  .tw7-stage.is-crowded .tw7-reply-k{font-size:9px}
  .tw7-stage.is-crowded .tw7-note textarea{height:56px;min-height:56px;max-height:56px;font-size:12px;line-height:18px}
  .tw7-stage.is-crowded .tw7-note-k{font-size:9px}
  .tw7-stage.is-crowded .tw7-note-save{padding:2px 9px;font-size:9.5px}
  .tw7-stage.is-crowded .tw7-clue{width:300px}
  .tw7-stage.is-crowded .tw7-clue-paper{font-size:11px;padding:4px 10px 5px 8px;line-height:1.45}
  .tw7-stage.is-crowded .tw7-clue-k{font-size:8.5px;padding:1px 5px}
}

/* ═════════════ V9.3：把字号/对比度/便签自动长高统一拉回可读线（短屏正文≥14，标签按钮≥12） ═════════════ */
.tw7-photo[data-card-slot="0"]{--pcw:172px}
.tw7-photo[data-card-slot="1"]{--pcw:148px}
.tw7-photo[data-card-slot="2"]{--pcw:140px}
.tw7-photo[data-card-slot="3"]{--pcw:136px}
.tw7-photo[data-card-slot="4"]{--pcw:128px}
.tw7-copy-paper{font-size:16px;line-height:1.68;padding:11px 17px 11px 21px}
.tw7-copy--note .tw7-copy-paper{font-size:16.5px;padding:11px 18px 12px 22px}
.tw7-copy--lines .tw7-copy-paper{font-size:16px;padding:10px 17px 11px 22px}
.tw7-copy-k{font-size:12px;color:#1c628c;letter-spacing:.03em;margin-bottom:3px}
.tw7-copy--lines .tw7-copy-k{color:#876215}
.tw7-clue{width:300px}
.tw7-clue-paper{font-size:14px;line-height:1.55;padding:8px 15px 9px 11px}
.tw7-clue-k{font-size:12px;color:#147a6b;padding:1px 7px}
.tw7-reply-paper{font-size:14.5px;line-height:1.62;padding:9px 15px 11px 20px}
.tw7-reply-k{font-size:12px;color:#5a55a6}
.tw7-photo-cap b{font-size:14px;line-height:1.35}
.tw7-photo-cap small{font-size:11.5px;color:#4a637b}
.tw7-photo-ov{font-size:12px}
.tw7-ticket-kicker{font-size:11.5px}
.tw7-ticket-code{font-size:11.5px}
.tw7-ticket-foot{font-size:12px}
.tw7-ticket-stub small{font-size:11px}
.tw7-note{width:300px;padding:10px 11px 7px}
.tw7-note textarea{field-sizing:content;height:auto;min-height:84px;max-height:none;overflow-y:hidden;font-size:14.5px;line-height:21px}
.tw7-note textarea::placeholder{color:#6b5526;opacity:1}
.tw7-note-k{font-size:12px;color:#6f4d12}
.tw7-note-count{font-size:11.5px;color:#76601f}
.tw7-note-save{display:inline-flex;align-items:center;justify-content:center;min-height:32px;padding:0 15px;font-size:13px;background:linear-gradient(180deg,#c13b4d,#a42a3c);box-shadow:0 3px 8px rgba(130,28,43,.28);letter-spacing:.02em}
.tw7-note-save:hover:not(:disabled){background:linear-gradient(180deg,#d04658,#b13043);box-shadow:0 4px 10px rgba(130,28,43,.34)}
.tw7-note-save.is-dirty{background:linear-gradient(180deg,#a95320,#8a4015);box-shadow:0 3px 8px rgba(105,55,12,.28)}
.tw7-note-save.tw7-note-save-done{background:linear-gradient(180deg,#e7f6ec,#cdebd8);color:#1d6145;border:1px solid #a2d5b5;box-shadow:none;opacity:1;cursor:default}
.tw7-note-stamp{font-size:11px}
.tw7-note-status{font-size:11.5px;line-height:1.45;color:#6f521b}
.tw7-jembed-tools{min-height:36px;padding-bottom:4px}
.tw7-jembed-hint{font-size:12px;padding:4px 11px 4px 8px;color:#2b6388}
.tw7-jembed-tools .tw7-textbtn{display:inline-flex;align-items:center;justify-content:center;min-height:32px;padding:0 13px;font-size:12.5px;line-height:1.2;background:#fff;color:#174f7c}
.tw7-jembed-tools .tw7-textbtn:hover{background:#e6f5ff;border-color:#5cb6e5}
.tw7-bongo-cap{font-size:11px;color:#174f7c}
.tw7-postmark b{font-size:13px}
.tw7-postmark i{font-size:11px}

/* 拥挤页（4 卡 + 回信 / ≥3 卡）——正文维持 14 以上，只缩卡片与装饰 */
.tw7-stage.is-crowded .tw7-copy{width:300px}
.tw7-stage.is-crowded .tw7-copy--lines{width:290px}
.tw7-stage.is-crowded .tw7-copy-paper{font-size:16px;line-height:1.55;padding:8px 15px 8px 18px}
.tw7-stage.is-crowded .tw7-copy--note .tw7-copy-paper{font-size:16.5px}
.tw7-stage.is-crowded .tw7-copy--lines .tw7-copy-paper{font-size:16px}
.tw7-stage.is-crowded .tw7-copy-k{font-size:12px}
.tw7-stage.is-crowded .tw7-clue{width:320px}
.tw7-stage.is-crowded .tw7-clue-paper{font-size:14px}
.tw7-stage.is-crowded .tw7-clue-k{font-size:12px}
.tw7-stage.is-crowded .tw7-reply{width:340px}
.tw7-stage.is-crowded .tw7-reply-paper{font-size:14.5px;line-height:1.5;padding:7px 13px 8px 17px}
.tw7-stage.is-crowded .tw7-reply-k{font-size:12px}
.tw7-stage.is-crowded .tw7-note{width:340px;padding:8px 10px 6px}
.tw7-stage.is-crowded .tw7-note textarea{min-height:63px;height:auto;max-height:none;overflow-y:hidden;font-size:14.5px;line-height:21px}
.tw7-stage.is-crowded .tw7-note-k{font-size:12px}
.tw7-stage.is-crowded .tw7-note-save{min-height:32px;padding:0 13px;font-size:12.5px}
.tw7-stage.is-crowded .tw7-photo[data-card-slot="0"]{--pcw:132px}
.tw7-stage.is-crowded .tw7-photo[data-card-slot="1"]{--pcw:120px}
.tw7-stage.is-crowded .tw7-photo[data-card-slot="2"]{--pcw:116px}
.tw7-stage.is-crowded .tw7-photo[data-card-slot="3"]{--pcw:114px}
.tw7-stage.is-crowded .tw7-photo[data-card-slot="4"]{--pcw:114px}
.tw7-stage.is-crowded .tw7-photo-cap b{font-size:12.5px}
.tw7-stage.is-crowded .tw7-photo-cap small{font-size:11px}
.tw7-stage.is-crowded .tw7-note textarea{field-sizing:content}
@media (max-height: 560px){
  .tw7-copy-paper{font-size:14px;line-height:1.5;padding:8px 13px 8px 17px}
  .tw7-copy--note .tw7-copy-paper{font-size:14.5px}
  .tw7-copy--lines .tw7-copy-paper{font-size:14px}
  .tw7-copy-k{font-size:12px}
  .tw7-note-k{font-size:12px}
  .tw7-copy-k{font-size:11.5px;margin-bottom:2px}
  .tw7-clue{width:300px}
  .tw7-clue-paper{font-size:13.5px;line-height:1.48;padding:6px 12px 7px 10px}
  .tw7-clue-k{font-size:11px;padding:1px 6px}
  .tw7-reply{width:390px}
  .tw7-reply-paper{font-size:13.5px;line-height:1.52;padding:7px 13px 8px 16px}
  .tw7-reply-k{font-size:11px}
  .tw7-photo-cap b{font-size:13px}
  .tw7-photo-cap small{font-size:11px;color:#48627b}
  .tw7-ticket-route{font-size:19px}
  .tw7-ticket-foot{font-size:11.5px}
  .tw7-ticket-kicker{font-size:11px}
  .tw7-ticket-code{font-size:11px}
  .tw7-note{width:300px;padding:8px 10px 6px}
  .tw7-note textarea{min-height:80px;height:auto;max-height:none;overflow-y:hidden;font-size:14px;line-height:20px}
  .tw7-note-k{font-size:11.5px}
  .tw7-note-count{font-size:11px}
  .tw7-note-save{min-height:32px;padding:0 13px;font-size:12.5px}
  .tw7-jembed-hint{font-size:12px;padding:3px 9px 3px 7px}
  .tw7-jembed-tools .tw7-textbtn{min-height:32px;padding:0 11px;font-size:12px}
  .tw7-jembed-tools{min-height:36px}
  /* 短屏拥挤页：正文 14/14.5，字号不再往下砍 */
  .tw7-stage.is-crowded .tw7-copy{width:300px}
  .tw7-stage.is-crowded .tw7-copy--lines{width:290px}
  .tw7-stage.is-crowded .tw7-copy-paper{font-size:14px;line-height:1.48;padding:8px 13px 8px 17px}
  .tw7-stage.is-crowded .tw7-copy--note .tw7-copy-paper{font-size:14.5px}
  .tw7-stage.is-crowded .tw7-copy--lines .tw7-copy-paper{font-size:14px}
  .tw7-stage.is-crowded .tw7-copy-k{font-size:11px}
  .tw7-stage.is-crowded .tw7-clue{width:300px}
  .tw7-stage.is-crowded .tw7-clue-paper{font-size:13px;line-height:1.45;padding:5px 11px 6px 9px}
  .tw7-stage.is-crowded .tw7-clue-k{font-size:10.5px}
  .tw7-stage.is-crowded .tw7-reply{width:400px}
  .tw7-stage.is-crowded .tw7-reply-paper{font-size:14px;line-height:1.48;padding:6px 12px 7px 15px}
  .tw7-stage.is-crowded .tw7-reply-k{font-size:11px}
  .tw7-stage.is-crowded .tw7-note{width:400px;padding:8px 10px 6px}
  .tw7-stage.is-crowded .tw7-note textarea{min-height:60px;height:auto;max-height:none;overflow-y:hidden;font-size:14px;line-height:20px}
  .tw7-stage.is-crowded .tw7-note-k{font-size:12px}
  .tw7-stage.is-crowded .tw7-note-count{font-size:11px}
  .tw7-stage.is-crowded .tw7-note-save{min-height:32px;padding:0 12px;font-size:12px}
  .tw7-stage.is-crowded .tw7-photo[data-card-slot="0"]{--pcw:96px}
  .tw7-stage.is-crowded .tw7-photo[data-card-slot="1"]{--pcw:88px}
  .tw7-stage.is-crowded .tw7-photo[data-card-slot="2"]{--pcw:84px}
  .tw7-stage.is-crowded .tw7-photo[data-card-slot="3"]{--pcw:82px}
  .tw7-stage.is-crowded .tw7-photo[data-card-slot="4"]{--pcw:82px}
  .tw7-stage.is-crowded .tw7-photo-cap{padding:4px 2px 5px}
  .tw7-stage.is-crowded .tw7-photo-cap b{font-size:12px}
  .tw7-stage.is-crowded .tw7-photo-cap small{font-size:11px}
}

/* ═════════════ V9.4：短屏只重排不缩字（default 2 卡 / crowded 4 卡+回信） ═════════════ */
@media (max-height: 560px){
  .tw7-photo[data-card-slot="0"]{--pcw:150px}
  .tw7-photo[data-card-slot="1"]{--pcw:128px}
  .tw7-copy-tape{display:none}
  .tw7-clue{width:420px}
  .tw7-clue-paper{font-size:14px;line-height:1.42;padding:6px 12px 7px 9px}
  .tw7-clue-k{font-size:12px}
  .tw7-note{width:300px;padding:8px 10px 6px}
  .tw7-note textarea{min-height:80px;font-size:14px;line-height:20px}
  .tw7-note-save{min-height:32px;padding:0 13px;font-size:12.5px}
  .tw7-photo-cap b{font-size:13px}
  .tw7-photo-cap small{font-size:11px}
  .tw7-copy-paper{font-size:14px;line-height:1.5;padding:8px 13px 8px 17px}
  .tw7-copy--note .tw7-copy-paper{font-size:14.5px}
  .tw7-copy--lines .tw7-copy-paper{font-size:14px}
  .tw7-copy-k{font-size:12px}
  .tw7-note-k{font-size:12px}
  /* 短屏拥挤页：左栏 ticket+两张纸条+小抄；右栏 4 卡一排、回信、便签 */
  .tw7-stage.is-crowded .tw7-copy{width:330px}
  .tw7-stage.is-crowded .tw7-copy--lines{width:310px}
  .tw7-stage.is-crowded .tw7-copy-paper{font-size:14px;line-height:1.34;padding:4px 10px 4px 12px}
  .tw7-stage.is-crowded .tw7-copy--note .tw7-copy-paper{font-size:14px}
  .tw7-stage.is-crowded .tw7-copy--lines .tw7-copy-paper{font-size:14px}
  .tw7-stage.is-crowded .tw7-copy-k{font-size:12px;margin-bottom:0}
  .tw7-stage.is-crowded .tw7-clue{width:300px}
  .tw7-stage.is-crowded .tw7-clue-paper{font-size:14px;line-height:1.34;padding:3px 10px 4px 8px}
  .tw7-stage.is-crowded .tw7-clue-k{font-size:12px;padding:1px 6px}
  .tw7-stage.is-crowded .tw7-reply{width:400px}
  .tw7-stage.is-crowded .tw7-reply-paper{font-size:14px;line-height:1.48;padding:6px 12px 7px 15px}
  .tw7-stage.is-crowded .tw7-reply-k{font-size:11px}
  .tw7-stage.is-crowded .tw7-note{width:400px;padding:8px 10px 6px}
  .tw7-stage.is-crowded .tw7-note textarea{min-height:60px;font-size:14px;line-height:20px}
  .tw7-stage.is-crowded .tw7-note-k{font-size:12px}
  .tw7-stage.is-crowded .tw7-note-count{font-size:11px}
  .tw7-stage.is-crowded .tw7-note-save{min-height:32px;padding:0 12px;font-size:12px}
  .tw7-stage.is-crowded .tw7-photo[data-card-slot="0"]{--pcw:96px}
  .tw7-stage.is-crowded .tw7-photo[data-card-slot="1"]{--pcw:88px}
  .tw7-stage.is-crowded .tw7-photo[data-card-slot="2"]{--pcw:84px}
  .tw7-stage.is-crowded .tw7-photo[data-card-slot="3"]{--pcw:82px}
  .tw7-stage.is-crowded .tw7-photo[data-card-slot="4"]{--pcw:82px}
  .tw7-stage.is-crowded .tw7-photo-cap{padding:4px 2px 5px}
  .tw7-stage.is-crowded .tw7-photo-cap b{font-size:12px}
  .tw7-stage.is-crowded .tw7-photo-cap small{font-size:11px}
}

@media (max-height: 560px){
  /* 短屏四卡+回信这种极限页：允许舞台竖向滚动（最多约 10% 高），换正文/标签字号不降 */
  .tw7-stage.is-crowded{overflow-y:auto;overscroll-behavior:contain}
  .tw7-stage.is-crowded .tw7-stage-inner{height:106%;bottom:auto}
}

@media (max-height: 560px){
  .tw7-postmark{display:none!important}
}

/* ═════════════ V9.5：便签卡/按钮整体收回舞台（含 60 字自动长高），拥挤卡缩小让位 ═════════════ */
@media (min-height: 561px){
  .tw7-stage.is-crowded .tw7-photo{padding:5px 5px 0}
  .tw7-stage.is-crowded .tw7-photo-cap{padding:4px 3px 5px}
  .tw7-stage.is-crowded .tw7-photo-cap b{font-size:12px}
  .tw7-stage.is-crowded .tw7-photo-cap small{font-size:11px}
  .tw7-stage.is-crowded .tw7-photo[data-card-slot="0"]{--pcw:122px}
  .tw7-stage.is-crowded .tw7-photo[data-card-slot="1"]{--pcw:112px}
  .tw7-stage.is-crowded .tw7-photo[data-card-slot="2"]{--pcw:108px}
  .tw7-stage.is-crowded .tw7-photo[data-card-slot="3"]{--pcw:106px}
  .tw7-stage.is-crowded .tw7-photo[data-card-slot="4"]{--pcw:106px}
  .tw7-stage.is-crowded .tw7-copy--lines{width:320px}
  .tw7-stage.is-crowded .tw7-note{width:350px;padding:8px 10px 6px}
  .tw7-stage.is-crowded .tw7-note textarea{min-height:63px;font-size:14.5px;line-height:21px}
}
@media (max-height: 560px){
  .tw7-note{width:400px;padding:5px 10px 4px}
  .tw7-note-head{margin-bottom:0}
  .tw7-note-foot{margin-top:0}
  .tw7-note textarea{min-height:60px}
  .tw7-stage.is-crowded .tw7-note{width:400px;padding:5px 10px 4px}
  .tw7-stage.is-crowded .tw7-photo{padding:5px 5px 0}
  .tw7-stage.is-crowded .tw7-photo-cap{padding:4px 2px 5px}
  .tw7-stage.is-crowded .tw7-photo-cap b{font-size:12px}
  .tw7-stage.is-crowded .tw7-photo-cap small{font-size:11px}
}

/* V9.5b：便签再收 6–8px 内边距 + 空状态占位，四态都留足 8px 底/右边距 */
@media (min-height: 561px){
  .tw7-note{width:290px}
  .tw7-stage.is-crowded .tw7-note{width:345px}
}
@media (max-height: 560px){
  .tw7-note{padding:3px 10px 2px}
  .tw7-stage.is-crowded .tw7-note{padding:3px 10px 2px}
  .tw7-note-head{line-height:1.1}
  .tw7-note-k{line-height:1.15}
  .tw7-note-status:empty{display:none}
}

/* 贴牢了印章绝对定位：不再把便签头撑高 7px（60 字卡与空卡同高） */
.tw7-note-head{position:relative;padding-right:60px}
.tw7-note-head .tw7-note-stamp{position:absolute;right:0;top:50%;transform:translateY(-50%) rotate(5deg)}

@media (max-height: 560px){
  .tw7-stage:not(.is-crowded) .tw7-copy--lines .tw7-copy-paper{padding-bottom:6px}
}

@media (max-height: 560px){
  /* 四卡+回信+60字便签的极限短屏：小抄整卡滚到首屏下方，和路上小记留 42px，不再遮字 */
  .tw7-stage.is-crowded [data-v7-piece="clue"]{top:calc(100% + 24px)!important}
}
`;
