
    /* ═══════════════════ V5 世界舞台（v5w-）皮肤 ═══════════════════
     * 由 30-css.js 的 PANEL_CSS 追加；类名统一 v5w- 前缀，不碰旧面板与 89 的 tw-。
     * 分层：底图 0 → 日夜色调 1 → 暖光 2 → 可点物件 3（z-auto）→ 粒子 4 → 猪 5 → 前景 6 → 信物/明信片 8 → 小字 9 → 气泡 10。
     * 只做轻量过渡与循环小动画，不挡点击；prefers-reduced-motion 下统一退成静态帧。
     */
    PANEL_CSS += `
/* ================= V5 世界舞台 · v5w- ================= */
.v5w{position:relative;isolation:isolate;width:100%;aspect-ratio:16/10;overflow:hidden;border-radius:16px;
  background:#e9d6b4;color:#4b3725;font-family:"Microsoft YaHei UI","PingFang SC","Segoe UI",sans-serif;
  font-size:12px;line-height:1.45;-webkit-font-smoothing:antialiased;user-select:none;-webkit-user-select:none;
  box-shadow:inset 0 0 0 1px rgba(91,63,35,.22),0 10px 26px rgba(72,48,24,.16)}
.v5w *{box-sizing:border-box}
.v5w button{font-family:inherit;color:inherit;-webkit-tap-highlight-color:transparent}
.v5w button:focus{outline:none}
.v5w button:focus-visible{outline:2px solid #fff3c4;outline-offset:2px}
.v5w-inner{position:absolute;inset:0;overflow:hidden;border-radius:inherit;animation:v5wSceneIn .38s cubic-bezier(.2,.8,.3,1) both}
@keyframes v5wSceneIn{from{opacity:0;transform:scale(1.012)}to{opacity:1;transform:none}}

/* —— 底图 / 前景 / 色调 —— */
.v5w-bg{position:absolute;inset:0;z-index:0;width:100%;height:100%;object-fit:cover;object-position:center;display:block;
  pointer-events:none;transition:filter .8s ease}
.v5w-fg{position:absolute;inset:0;z-index:6;pointer-events:none;overflow:hidden;transition:filter .8s ease}
.v5w-fg img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;pointer-events:none}
.v5w[data-v5-scene="garden"] .v5w-fg::after{content:'';position:absolute;left:0;right:0;bottom:0;height:14%;
  background:linear-gradient(180deg,rgba(46,56,22,0),rgba(46,56,22,.34));pointer-events:none}
.v5w-tint{position:absolute;inset:0;z-index:1;pointer-events:none;transition:background .8s ease,opacity .8s ease}
.v5w[data-v5-daypart="day"] .v5w-tint{background:linear-gradient(180deg,rgba(255,241,201,.08),rgba(255,211,146,.04) 55%,rgba(88,57,24,.05))}
.v5w[data-v5-daypart="dawn"] .v5w-tint{background:linear-gradient(180deg,rgba(255,186,150,.24),rgba(255,213,160,.10) 50%,rgba(90,70,110,.10))}
.v5w[data-v5-daypart="dusk"] .v5w-tint{background:linear-gradient(180deg,rgba(240,126,78,.28),rgba(160,80,70,.16) 55%,rgba(60,40,70,.24))}
.v5w[data-v5-daypart="dusk"] .v5w-bg{filter:brightness(.92) saturate(1.06) sepia(.14)}
.v5w[data-v5-daypart="dawn"] .v5w-bg{filter:brightness(.98) saturate(1.02) sepia(.05)}
/* 颜色留在静止的纸上，灯罩、柜台、窗格各有自己的光源。只在局部移动高光。 */
.v5w[data-v5-daypart="night"] .v5w-tint{mix-blend-mode:multiply;background:
  radial-gradient(ellipse 29% 58% at 51% 16%,#fff0b9 0%,#edbd95 14%,transparent 100%),
  radial-gradient(ellipse 24% 39% at 87% 46%,#ffe0ab 0%,transparent 100%),
  radial-gradient(ellipse 45% 38% at 44% 75%,#879abb 0%,transparent 100%),
  linear-gradient(148deg,#454f81,#7a72a0 50%,#625e85)}
.v5w[data-v5-scene="post"][data-v5-daypart="night"] .v5w-tint{background:
  radial-gradient(ellipse 24% 56% at 23% 25%,#ffe7ac,transparent),
  radial-gradient(ellipse 27% 51% at 47% 26%,#ffdfac,transparent),
  radial-gradient(ellipse 27% 34% at 59% 57%,#ffde9e,transparent),
  radial-gradient(ellipse 22% 42% at 90% 69%,#cfa9a3,transparent),
  linear-gradient(178deg,#69628d,#67618a 60%,#554d75)}
.v5w[data-v5-daypart="night"] .v5w-fg{filter:brightness(.68) saturate(.8)}
.v5w[data-v5-daypart="night"] .v5w-pig-canvas{filter:brightness(.94) saturate(.97)}
.v5w[data-v5-daypart="night"] .v5w-far{filter:brightness(.88)}
.v5w[data-v5-scene="garden"][data-v5-daypart="night"] .v5w-tint{background:
  radial-gradient(ellipse 22% 27% at 74% 59%,#edaa7a 0%,transparent 100%),
  radial-gradient(ellipse 17% 18% at 51% 61%,#e3bd82 0%,transparent 100%),
  radial-gradient(ellipse 30% 20% at 20% 84%,#9aebff,transparent),
  linear-gradient(180deg,#213570 0%,#37589a 24%,#8278a8 47%,#9780a0 56%,#597e9f 66%,#4e708e 90%,#2c456c)}
.v5w[data-v5-scene="garden"][data-v5-daypart="day"] .v5w-tint{background:
  radial-gradient(ellipse 22% 12% at 18% 85%,#5cfbff50,transparent),
  linear-gradient(180deg,#fff0b500 52%,#69482103 76%,#70461f29)}
.v5w[data-v5-scene="garden"][data-v5-daypart="day"] .v5w-sky::before{content:'';position:absolute;inset:0;
  background:linear-gradient(180deg,#64c5eadb,#8dd6f269 30%,transparent 49%);
  mask-image:radial-gradient(ellipse 44% 69% at 0 10%,transparent 79%,#000 98%)}
.v5w[data-v5-scene="garden"][data-v5-daypart="dusk"] .v5w-tint{background:linear-gradient(#8a68aaa6,#ff96675c 37%,#ffa85826 60%,#533a632b 88%,#35305b63)}
.v5w[data-v5-scene="garden"][data-v5-daypart="dawn"] .v5w-tint{background:linear-gradient(#95a3e7ad,#ffb49b66 30%,#fff2a929 64%,#75628c47)}
.v5w-sky{position:absolute;inset:0;z-index:2;pointer-events:none;overflow:hidden;color:#fffef3}
.v5w-orb{position:absolute;top:10%;left:53%;width:7%;aspect-ratio:1;border-radius:50%;corner-shape:round;background:#fff9cd;box-shadow:0 0 15px 6px #fff9b9b0,0 0 46px 22px #fffcb06e}
.v5w[data-v5-daypart="dawn"] .v5w-orb,.v5w[data-v5-daypart="dusk"] .v5w-orb{top:24%;left:48%;width:8%;background:#fff0a6}
.v5w-clouds,.v5w-stars{position:absolute;inset:0;width:100%;height:100%}
.v5w-clouds{opacity:.68}
.v5w[data-v5-daypart="night"] .v5w-clouds{color:#c7d0ef;opacity:.15}
.v5w[data-v5-daypart="night"] .v5w-orb{background:
  radial-gradient(circle at 28% 35%,#e6d9ad 0 8%,transparent 9%),radial-gradient(circle at 35% 24%,#e6d9ad 0 4%,transparent 5%),
  radial-gradient(circle at 77% 65%,#e6d9ad 0 6%,transparent 7%),linear-gradient(155deg,#ffffe9,#ffedb7);
  box-shadow:inset -4px -4px #efdb9e92,0 0 10px #ffea96b0,0 0 31px 10px #fff0ac64,0 0 68px 32px #c9f7ff36}
.v5w-stars{color:#fff4cc;opacity:.94}
.v5w-meteor{position:absolute;left:77%;top:5%;width:11%;height:1.5px;border-radius:10px;background:linear-gradient(90deg,#fffadf,transparent);opacity:0;animation:v5wMeteor 14s 2s linear infinite}
.v5w-meteor::before{content:'';position:absolute;top:-1px;left:0;width:3px;height:3px;border-radius:50%;background:#fffee1;box-shadow:0 0 6px 2px #ffefad}
@keyframes v5wMeteor{0%{opacity:0;transform:translate(0,0) rotate(-24deg) scaleX(.1)}2%{opacity:.94}5%{opacity:0;transform:translate(-160%,55px) rotate(-24deg) scaleX(1.2)}100%{opacity:0}}
.v5w-sky::after{content:'';position:absolute;left:12%;top:83%;width:6%;height:2px;opacity:.68;border-radius:50%;
  box-shadow:20px -4px #fffcd8,4px 1px #fffcd8bb,30px 5px #fffcd8,0 8px #fffcd86e;animation:v5wGlint 4.8s ease-in-out alternate infinite}
@keyframes v5wGlint{from{transform:scaleX(.35);opacity:.12}to{transform:scaleX(1);opacity:.87}}
.v5w[data-v5-daypart="night"] .v5w-sky::before{content:'';position:absolute;width:4px;height:4px;left:14%;top:62%;border-radius:50%;background:#fff69b;
  box-shadow:0 0 8px 3px #f8db58,46px 28px #fff9b1,46px 28px 8px 3px #f8db58,140px -24px #fff9b1,140px -24px 7px 2px #fdd349,208px 19px #fffc9d,208px 19px 9px 3px #ffda50;
  animation:v5wFirefly 7.4s ease-in-out infinite alternate}
@keyframes v5wFirefly{0%{transform:translate(-7px,3px);opacity:.35}35%{opacity:1}65%{transform:translate(22px,-20px);opacity:.25}100%{transform:translate(8px,-10px);opacity:.95}}

/* 左右两片窗留出木框和窗台，出门时换回原本的远窗。 */
.v5w-pane{position:absolute;z-index:1;pointer-events:none;left:26.2%;top:22.7%;width:17.7%;height:22.4%;
  background:linear-gradient(180deg,#1d3560dc,#4364a8a8 66%,#5bb7de48);
  clip-path:polygon(0 0,45% 0,45% 34%,0 34%,0 42%,45% 42%,45% 100%,56% 100%,56% 42%,100% 42%,100% 34%,56% 34%,56% 0,100% 0,100% 100%,0 100%)}
.v5w-pane::after{content:'';position:absolute;top:6%;left:18%;width:15%;aspect-ratio:1;border-radius:50%;corner-shape:round;background:#fff2c5;box-shadow:0 0 10px #ffd072,0 0 25px #ffda8e}
.v5w-glow{position:absolute;z-index:2;pointer-events:none;border-radius:50%;opacity:.32;transform:scale(1.85);
  background:radial-gradient(ellipse,#fff1b3e0,#ffc26765 30%,#ffae4128 47%,transparent 70%)}
.v5w[data-v5-daypart="night"] .v5w-glow{opacity:.94}
.v5w[data-v5-daypart="dusk"] .v5w-glow{opacity:.72}
.v5w[data-v5-daypart="dawn"] .v5w-glow{opacity:.42}
.v5w[data-v5-scene="garden"][data-v5-daypart="night"] .v5w-glow::before{content:'';position:absolute;inset:33% 39% 35%;border-radius:50% 50% 10% 10%;background:#ffdc70c4;box-shadow:0 0 11px #ffc75d}
.v5w-shaft{position:absolute;z-index:2;pointer-events:none;left:14%;top:21%;width:32%;height:69%;
  background:linear-gradient(180deg,#fff9c964,transparent),linear-gradient(110deg,transparent 55%,#fffad32b 55% 61%,transparent 61%);
  clip-path:polygon(45% 0,93% 0,70% 100%,0 100%);animation:v5wShaft 9s ease-in-out infinite}
@keyframes v5wShaft{0%,100%{opacity:.5}50%{opacity:.82}}

/* —— 可点热点：默认无字，hover / focus 才亮起并浮小字 —— */
.v5w-hot{position:absolute;display:block;margin:0;padding:0;border:0;background:transparent;cursor:pointer;border-radius:16px;
  z-index:auto;transition:background .22s ease}
.v5w-hot::before{content:'';position:absolute;inset:-3%;border-radius:18px;pointer-events:none;opacity:0;transition:opacity .24s ease;
  background:radial-gradient(ellipse at 50% 48%,rgba(255,243,196,.34),rgba(255,234,170,.14) 52%,rgba(255,234,170,0) 76%);
  box-shadow:0 0 0 1px rgba(255,242,200,.38),0 0 24px rgba(255,214,128,.4)}
.v5w-hot:hover::before,.v5w-hot:focus-visible::before{opacity:1}
.v5w-hot.v5w-pighit::before,.v5w-hot.v5w-parcel::before,.v5w-hot.v5w-wallcard::before,
.v5w-hot.v5w-clover::before,.v5w-hot.v5w-postbox::before,.v5w-hot.v5w-machine::before,
.v5w-hot.v5w-diary::before,.v5w-hot.v5w-shop::before{display:none}
.v5w-tip{position:absolute;left:50%;top:-7px;z-index:9;pointer-events:none;white-space:nowrap;
  padding:4px 10px 5px;border-radius:999px;background:rgba(56,39,24,.9);color:#fff4dc;font-size:11px;letter-spacing:.03em;
  box-shadow:0 4px 12px rgba(30,18,8,.25);opacity:0;visibility:hidden;
  transform:translate(-50%,-100%) translateY(5px);transition:opacity .18s ease,transform .18s ease,visibility .18s}
.v5w-hot:hover>.v5w-tip,.v5w-hot:focus-visible>.v5w-tip{opacity:1;visibility:visible;transform:translate(-50%,-100%) translateY(0)}
.v5w-tip[data-pos="bottom"]{top:auto;bottom:-7px;transform:translate(-50%,100%) translateY(-5px)}
.v5w-hot:hover>.v5w-tip[data-pos="bottom"],.v5w-hot:focus-visible>.v5w-tip[data-pos="bottom"]{transform:translate(-50%,100%) translateY(0)}

/* —— 猪：真实图集帧画在 canvas 上，DOM 负责落脚与点击 —— */
.v5w-pig{position:absolute;z-index:5;width:22.1354%;height:31.25%;pointer-events:none;will-change:transform}
.v5w-pig-shadow{position:absolute;left:26%;right:26%;bottom:2.2%;height:12%;border-radius:50%;pointer-events:none;
  background:radial-gradient(ellipse at 50% 50%,rgba(43,27,12,.5) 0%,rgba(43,27,12,.27) 46%,rgba(43,27,12,0) 74%);
  filter:blur(2px);animation:v5wShadow 3.8s ease-in-out infinite}
.v5w-pig.is-left .v5w-pig-canvas{transform:scaleX(-1)}
/* V7：换向直接翻转（不做 scaleX 过渡）——过渡会经过 0，把猪压成一条纸片；自由漫游常转身，必须瞬时翻。 */
.v5w-pig-canvas{position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none;
  transform-origin:50% 62%;transition:none}
/* V7.1：pig 盒 pointer-events:none 但它的命中按钮要 auto（否则真鼠标点不到猪 → poke 失效；之前只有 JS click 测到）。 */
.v5w-pighit{left:26%;right:26%;top:9%;bottom:3%;border-radius:46%;padding:0;pointer-events:auto}
.v5w-pighit:hover,.v5w-pighit:focus-visible{background:radial-gradient(ellipse at 50% 58%,rgba(255,240,186,.28),rgba(255,240,186,0) 68%)}
.v5w-pig:hover .v5w-pig-shadow{opacity:.8}
@keyframes v5wShadow{0%,100%{transform:scale(1);opacity:.92}50%{transform:scale(.93);opacity:.76}}

/* —— 气泡与场景小字 —— */
.v5w-bubble{position:absolute;z-index:10;max-width:46%;padding:6px 11px 6px;border-radius:13px 13px 13px 4px;
  background:linear-gradient(180deg,#fffdf5,#fff4df);border:1px solid rgba(112,78,42,.34);color:#553a22;
  font-size:12px;line-height:1.45;letter-spacing:.01em;text-align:left;white-space:normal;pointer-events:none;
  transform:translate(-50%,-100%);transform-origin:50% 100%;box-shadow:0 6px 16px rgba(56,33,12,.24),inset 0 1px 0 rgba(255,255,255,.8);
  animation:v5wBubbleIn .24s cubic-bezier(.2,.9,.3,1.2) both}
.v5w-bubble::after{content:'';position:absolute;left:50%;bottom:-5px;width:9px;height:9px;background:#fff5e2;
  border-right:1px solid rgba(112,78,42,.34);border-bottom:1px solid rgba(112,78,42,.34);transform:translateX(-50%) rotate(45deg)}
@keyframes v5wBubbleIn{from{opacity:0;transform:translate(-50%,-92%) scale(.9)}to{opacity:1;transform:translate(-50%,-100%) scale(1)}}
.v5w-note{position:absolute;z-index:10;max-width:44%;padding:5px 11px;border-radius:999px;pointer-events:none;
  background:rgba(255,249,233,.95);border:1px solid rgba(112,78,42,.32);color:#5a3f26;font-size:11.5px;letter-spacing:.02em;
  white-space:nowrap;box-shadow:0 5px 14px rgba(56,33,12,.22);transform:translate(-50%,-50%);animation:v5wNoteIn .22s ease both}
@keyframes v5wNoteIn{from{opacity:0;transform:translate(-50%,-42%) scale(.94)}to{opacity:1;transform:translate(-50%,-50%) scale(1)}}

/* —— 远方的窗（away 的小小窗口：它不在的空夜——缓行火车 + 雨 + 天际线 + 没熄的小灯 + 邮车；没有任何猪/silhouette） —— */
.v5w-far{position:absolute;z-index:4;pointer-events:none;border-radius:11px;overflow:hidden;isolation:isolate;
  background:linear-gradient(180deg,#33466e 0%,#686b91 32%,#c48377 62%,#edac74 82%,#f6c48e 100%);
  box-shadow:0 0 0 2px rgba(255,248,228,.92),0 0 0 4px rgba(96,63,33,.38),inset 0 0 26px rgba(22,18,52,.42),0 10px 22px rgba(20,12,26,.32)}
.v5w-far-sky{position:absolute;inset:0;background:radial-gradient(120% 60% at 72% 30%,rgba(255,220,160,.55),rgba(255,220,160,0) 62%)}
.v5w-far-skyline{position:absolute;left:0;right:0;bottom:19%;height:30%;opacity:.85;
  background:
    linear-gradient(#2c2e49,#2c2e49) 4% 60%/10% 40% no-repeat,
    linear-gradient(#2c2e49,#2c2e49) 16% 30%/8% 70% no-repeat,
    linear-gradient(#2c2e49,#2c2e49) 27% 48%/12% 52% no-repeat,
    linear-gradient(#2c2e49,#2c2e49) 42% 22%/7% 78% no-repeat,
    linear-gradient(#2c2e49,#2c2e49) 52% 55%/11% 45% no-repeat,
    linear-gradient(#2c2e49,#2c2e49) 66% 38%/9% 62% no-repeat,
    linear-gradient(#2c2e49,#2c2e49) 78% 56%/12% 44% no-repeat,
    linear-gradient(#2c2e49,#2c2e49) 92% 42%/8% 58% no-repeat}
.v5w-far-ground{position:absolute;left:0;right:0;bottom:0;height:22%;background:linear-gradient(180deg,#3a3344,#241f2f)}
.v5w-far-train{position:absolute;left:0;bottom:20%;height:13%;width:46%;display:flex;gap:2px;align-items:flex-end;
  animation:v5wTrain 14s linear -4.2s infinite;will-change:transform}
.v5w-far-train i{display:block;height:100%;flex:1;background:#282a41;border-radius:2px 2px 0 0;position:relative;box-shadow:0 0 0 1px rgba(255,214,140,.16)}
.v5w-far-train i::after{content:'';position:absolute;left:16%;right:16%;top:24%;height:32%;border-radius:1px;
  background:repeating-linear-gradient(90deg,#ffd58a 0 4px,transparent 4px 8px);opacity:.9}
.v5w-far-train i:first-child{flex:1.3;height:122%;border-radius:4px 2px 0 0}
@keyframes v5wTrain{0%{transform:translateX(100%)}100%{transform:translateX(-100%)}}
.v5w-far-rain{position:absolute;inset:-30% 0 0;pointer-events:none;opacity:.5;
  background:repeating-linear-gradient(103deg,transparent 0 8px,rgba(224,234,255,.36) 8px 9px,transparent 9px 15px);
  background-size:100% 38px;animation:v5wRain .92s linear infinite}
@keyframes v5wRain{to{transform:translateY(38px)}}
.v5w-far-glow{position:absolute;left:8%;bottom:18%;width:26%;height:24%;border-radius:50%;
  background:radial-gradient(ellipse,rgba(255,216,140,.6),rgba(255,216,140,0) 70%);filter:blur(5px);mix-blend-mode:screen;pointer-events:none}
/* V7：窗里不再有猪。空夜的小细节：岸边没熄的一盏小灯 + 沿路慢慢开过的邮车（纯 CSS，都无脸无剪影）。 */
.v5w-far-lamp{position:absolute;left:11%;bottom:22%;width:10%;height:27%;pointer-events:none;z-index:2}
.v5w-far-lamp::before{content:'';position:absolute;left:46%;top:34%;bottom:0;width:8%;background:#26283e;border-radius:1px}
.v5w-far-lamp::after{content:'';position:absolute;left:12%;top:2%;width:76%;height:24%;border-radius:50%;
  background:radial-gradient(circle at 42% 38%,#fff6cf,#ffd07c 58%,#e9a24b);
  box-shadow:0 0 10px 3px rgba(255,206,116,.86);animation:v5wFarLamp 4.6s ease-in-out infinite}
@keyframes v5wFarLamp{0%,100%{opacity:.72}50%{opacity:1}}
.v5w-far-van{position:absolute;left:0;bottom:7%;width:15%;height:9%;border-radius:3px 5px 2px 2px;pointer-events:none;z-index:2;
  background:linear-gradient(180deg,#4c4f6e,#33354f);box-shadow:0 0 0 1px rgba(255,214,140,.16),0 0 7px rgba(255,206,116,.28);
  animation:v5wFarVan 24s linear infinite}
.v5w-far-van::before{content:'';position:absolute;right:-16%;top:18%;width:28%;height:58%;border-radius:2px 4px 0 0;background:#3d405c}
.v5w-far-van::after{content:'';position:absolute;right:2%;top:40%;width:18%;height:30%;border-radius:50%;
  background:#ffe09a;box-shadow:0 0 7px 2px rgba(255,206,116,.85)}
@keyframes v5wFarVan{0%{transform:translateX(-30%)}100%{transform:translateX(780%)}}

/* —— 明信片墙（悬绳 + 软木小卡 + 胶带） —— */
.v5w-wall{position:absolute;z-index:8;pointer-events:none}
.v5w-wall::before{content:'';position:absolute;left:-9%;right:-9%;top:0;height:24%;pointer-events:none;
  border-bottom:1.6px solid rgba(92,61,30,.62);border-radius:0 0 50% 50%/0 0 100% 100%}
.v5w-wallcard{position:absolute;display:block;margin:0;padding:4px 4px 7px;border:0;border-radius:3px;background:#fffaf0;
  cursor:pointer;pointer-events:auto;transform:rotate(var(--v5w-rot,0deg));transform-origin:50% 8%;
  box-shadow:0 3px 9px rgba(52,30,10,.28),0 1px 2px rgba(52,30,10,.2);
  transition:transform .22s ease,box-shadow .22s ease}
.v5w-wallcard img{display:block;width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:2px;background:#eadfc8;pointer-events:none}
.v5w-wallcard::after{content:'';position:absolute;left:50%;top:-6%;width:32%;height:19%;transform:translateX(-50%) rotate(-2deg);
  background:linear-gradient(180deg,rgba(246,229,178,.94),rgba(226,204,146,.9));border-radius:1px;pointer-events:none;
  box-shadow:0 1px 2px rgba(52,30,10,.16);z-index:2}
.v5w-wallcard:hover,.v5w-wallcard:focus-visible{transform:rotate(calc(var(--v5w-rot,0deg) * .3)) translateY(-8%) scale(1.12);z-index:12;
  box-shadow:0 12px 22px rgba(52,30,10,.34)}
.v5w-wallcard.is-latest{box-shadow:0 0 0 1px rgba(255,231,160,.72),0 0 10px 1px rgba(255,200,110,.32),0 3px 9px rgba(52,30,10,.28)}
.v5w-wallcard.is-new{box-shadow:0 0 0 2px #ffe69aeb,0 0 18px 4px #ffc46094,0 3px 9px #341e0a47}
.v5w-hot.v5w-wallcard.is-new::before{display:block;inset:0;border-radius:3px;background:none;box-shadow:0 0 20px 6px #ffcb71c7;animation:v5wWallGlow 2.6s ease-in-out infinite}
@keyframes v5wWallGlow{0%,100%{opacity:.14}50%{opacity:1}}
.v5w-wall-newdot{position:absolute;right:-6%;top:-9%;width:19%;height:19%;border-radius:50%;pointer-events:none;z-index:3;
  background:radial-gradient(circle at 38% 34%,#fff8d4,#ffc95e 58%,#f09a37);
  box-shadow:0 0 8px rgba(255,210,120,.92),0 1px 2px rgba(90,50,10,.3)}
.v5w-wallcard-fb{display:none;width:100%;aspect-ratio:4/3;border-radius:2px;align-items:center;justify-content:center;
  font-size:20px;background:linear-gradient(135deg,#f6e8ca,#ead4a9);pointer-events:none}
.v5w-wallcard.is-missing img{display:none}
.v5w-wallcard.is-missing .v5w-wallcard-fb{display:flex}

/* —— 信物：包裹 / 三叶草 / 邮筒 / 扭蛋机 —— */
.v5w-prop{z-index:8;transform-origin:50% 94%;transition:transform .22s ease;filter:drop-shadow(0 6px 8px rgba(40,24,10,.3))}
.v5w-prop img{display:block;width:100%;height:auto;pointer-events:none}
.v5w-parcel{transform:translate(-50%,-100%)}
.v5w-parcel:hover,.v5w-parcel:focus-visible{transform:translate(-50%,-100%) translateY(-4%) scale(1.05)}
.v5w-parcel::after{content:'';position:absolute;inset:-22%;border-radius:50%;z-index:-1;pointer-events:none;
  background:radial-gradient(ellipse at 50% 55%,rgba(255,228,144,.6),rgba(255,228,144,0) 68%);animation:v5wParcelGlow 2.6s ease-in-out infinite}
@keyframes v5wParcelGlow{0%,100%{opacity:.55;transform:scale(.92)}50%{opacity:1;transform:scale(1.08)}}
.v5w-clover{transform:translate(-50%,-100%);filter:drop-shadow(0 3px 4px rgba(38,44,16,.28))}
.v5w-clover:hover,.v5w-clover:focus-visible{transform:translate(-50%,-100%) scale(1.13) rotate(-3deg)}
.v5w-clover img{width:100%;height:auto;display:block;pointer-events:none}
.v5w-clover-bare{position:absolute;z-index:8;pointer-events:none;transform:translate(-50%,-100%);
  background:radial-gradient(ellipse at 50% 84%,rgba(84,62,28,.32),rgba(84,62,28,0) 70%)}
.v5w-clover-bare::before{content:'';position:absolute;left:42%;bottom:12%;width:16%;height:50%;border-left:2px solid #71823a;
  border-top:2px solid #829343;border-radius:60% 0 0 0;transform:rotate(-14deg);opacity:.85}
.v5w-clover-bare::after{content:'';position:absolute;left:58%;bottom:10%;width:14%;height:38%;border-left:2px solid #71823a;
  border-radius:60% 0 0 0;transform:rotate(12deg);opacity:.72}
.v5w-postbox{transform:translate(-50%,-100%)}
.v5w-hot.v5w-machine::before,.v5w-hot.v5w-postbox::before{display:block;inset:auto 0 -1%;height:13%;opacity:1;box-shadow:none;z-index:-1;transform:none;background:radial-gradient(ellipse,#271021bd,transparent 71%)}
.v5w-postbox:hover,.v5w-postbox:focus-visible{transform:translate(-50%,-100%) scale(1.09) rotate(-2deg)}
.v5w-machine:hover,.v5w-machine:focus-visible{transform:translateY(-2%) scale(1.025)}
.v5w-machine::after{content:'';position:absolute;inset:8% -4% 0;border-radius:50%;z-index:-1;pointer-events:none;
  background:radial-gradient(ellipse at 50% 60%,#ffe09688,transparent 70%)}
.v5w-machine img{transform-origin:50% 95%;transition:transform .22s ease}
.v5w-machine:is(:hover,:focus-visible) img{transform:rotate(-3deg)}
/* 贴图缺图时的兜底 emoji：默认完全不占位，只有 img onError 给按钮加上 .is-missing 才出现 */
.v5w-prop-emoji{display:none;align-items:center;justify-content:center;font-size:32px;line-height:1;pointer-events:none;user-select:none}
.v5w-prop.is-missing img{display:none}
.v5w-prop.is-missing .v5w-prop-emoji{display:flex}

/* —— 床边日记本（V5.2 room 的 diary 入口）：纯 CSS/HTML 画的纸本小道具，不靠图片素材 ——
 * 位置在床右端软垫上（x 42.5–49.7%、y 56.4–67.2%），z-index:4 在热点之上、猪之下：
 * 猪永远盖在它前面（不挡猪），也不压窗/书架/书桌/门。夜里书封纸页不被夜色压没，月牙与暖晕更亮。 */
.v5w-diary{z-index:4;border-radius:12px;transform-origin:50% 72%;transition:transform .22s ease}
.v5w-diary::after{content:'';position:absolute;left:-26%;right:-26%;top:-30%;bottom:-32%;z-index:-1;border-radius:50%;pointer-events:none;
  background:radial-gradient(ellipse at 50% 52%,rgba(255,236,174,.5),rgba(255,222,140,.16) 46%,rgba(255,222,140,0) 70%);
  opacity:.5;animation:v5wDiaryGlow 4.2s ease-in-out infinite}
.v5w-diary:hover,.v5w-diary:focus-visible{transform:translateY(-4%) scale(1.06)}
.v5w-diary:hover::after,.v5w-diary:focus-visible::after{opacity:.95}
@keyframes v5wDiaryGlow{0%,100%{opacity:.42;transform:scale(.94)}50%{opacity:.8;transform:scale(1.06)}}
.v5w-diary-book{position:absolute;left:5%;top:9%;width:82%;height:76%;display:block;pointer-events:none;
  transform:rotate(-6deg);transform-origin:50% 62%;filter:drop-shadow(0 4px 5px rgba(46,28,12,.4))}
.v5w-diary-pages{position:absolute;left:9%;top:8%;width:87%;height:85%;border-radius:2px 5px 5px 2px;
  background:linear-gradient(180deg,#fff9e9,#f1dfbd);box-shadow:1px 2px 0 #dfcba4,2px 3px 0 #f7ecd2,3px 4px 0 #d8c197}
.v5w-diary-cover{position:absolute;left:0;top:0;width:87%;height:86%;border-radius:2px 7px 7px 2px;overflow:hidden;
  background:linear-gradient(135deg,#87935a 0%,#6b7841 46%,#4f5a2f 100%);border:1px solid rgba(38,36,14,.7);
  box-shadow:inset -5px 0 7px -4px rgba(20,22,8,.55),inset 0 1px 0 rgba(255,246,200,.3),inset 0 -4px 6px -4px rgba(20,22,8,.5)}
.v5w-diary-cover::before{content:'';position:absolute;inset:0;pointer-events:none;
  background:linear-gradient(116deg,rgba(255,250,214,.24) 0 24%,rgba(255,250,214,0) 40%)}
.v5w-diary-spine{position:absolute;left:0;top:0;bottom:0;width:17%;border-radius:2px 0 0 2px;
  background:linear-gradient(90deg,rgba(24,28,10,.68),rgba(60,68,32,.28));border-right:1px solid rgba(255,244,196,.2)}
.v5w-diary-band{position:absolute;right:17%;top:-1%;bottom:-1%;width:9%;
  background:linear-gradient(90deg,#a9462f,#d77852 52%,#a23f29);box-shadow:0 0 2px rgba(30,16,8,.5)}
.v5w-diary-mark{position:absolute;left:27%;top:17%;width:21%;height:26%;border-radius:50%;overflow:hidden;
  background:radial-gradient(circle at 36% 34%,#fff0b8,#f5c35d 58%,#d99a3c);box-shadow:0 0 5px rgba(255,214,120,.75)}
.v5w-diary-mark::after{content:'';position:absolute;left:40%;top:-18%;width:86%;height:94%;border-radius:50%;background:#68743f}
.v5w-diary-ribbon{position:absolute;left:17%;bottom:-19%;width:11%;height:48%;z-index:2;
  background:linear-gradient(180deg,#d36a4a,#b44c34);border-radius:0 0 45% 45%;
  clip-path:polygon(0 0,100% 0,100% 100%,50% 78%,0 100%);transform:rotate(7deg);box-shadow:0 2px 3px rgba(40,20,8,.32)}
.v5w-diary-pencil{position:absolute;right:-3%;bottom:2%;width:6%;height:34%;border-radius:1px;transform:rotate(26deg);
  background:linear-gradient(180deg,#f7d581 0 68%,#e8b24e 68% 100%);box-shadow:0 1px 2px rgba(40,20,8,.34)}
.v5w-diary-pencil::after{content:'';position:absolute;left:0;bottom:-24%;width:100%;height:26%;background:#5b4328;
  clip-path:polygon(0 0,100% 0,50% 100%)}
/* 夜间：书封/纸页不被夜色压没；月牙与暖晕更亮 */
.v5w[data-v5-daypart="night"] .v5w-diary::after{opacity:.95}
.v5w[data-v5-daypart="night"] .v5w-diary-cover{filter:brightness(1.14) saturate(1.08)}
.v5w[data-v5-daypart="night"] .v5w-diary-pages{filter:brightness(1.08)}
.v5w[data-v5-daypart="night"] .v5w-diary-mark{box-shadow:0 0 9px rgba(255,220,140,.95)}

/* —— 三叶草小铺（V6 garden 入口）：纯 CSS 小摊——绿白条纹雨棚 + 木柜台 + 三叶草木招牌 + 小罐/草叶 + 暖灯 ——
 * hotspot x45–57% × y43.4–61.0%（院子中央草坪）；不挡树/池塘/院门/屋门/邮筒/三叶草/猪。
 * 点击/键盘 → onHotspot('shop')；hover/focus 才出「三叶草小铺」小字。夜间暖灯 + 暖晕更亮。 */
.v5w-shop{z-index:8;border-radius:14px;transform-origin:50% 86%;transition:transform .22s ease}
.v5w-shop:hover,.v5w-shop:focus-visible{transform:translateY(-2%) scale(1.03);z-index:12}
.v5w-shop::after{content:'';position:absolute;left:-18%;right:-18%;top:-14%;bottom:-18%;z-index:-1;border-radius:50%;pointer-events:none;
  background:radial-gradient(ellipse at 50% 56%,rgba(255,236,172,.46),rgba(255,222,140,.15) 48%,rgba(255,222,140,0) 72%);
  opacity:.55;transition:opacity .22s ease;animation:v5wShopGlow 4.8s ease-in-out infinite}
.v5w-shop:hover::after,.v5w-shop:focus-visible::after{opacity:.95}
@keyframes v5wShopGlow{0%,100%{opacity:.45;transform:scale(.96)}50%{opacity:.82;transform:scale(1.05)}}
.v5w-shop-stall{position:absolute;inset:0;pointer-events:none;filter:drop-shadow(0 3px 3px rgba(46,28,12,.32))}
.v5w-shop-stall::before{content:'';position:absolute;inset:18% 11% -12%;border-inline:5px solid #8c5436;background:linear-gradient(90deg,#653f33e3,#be8055b8 50%,#714533e3) 0 28%/100% 52% no-repeat;box-shadow:inset 1px 0 #613622,inset -1px 0 #613622}
.v5w-shop-stall::after{content:'';position:absolute;inset:103% -13% -21%;background:radial-gradient(ellipse,#3f291fa6,transparent 70%);z-index:-1}
.v5w-shop-awning{position:absolute;left:2%;right:2%;top:4%;height:28%;border-radius:16px 16px 6px 6px;
  background:repeating-linear-gradient(90deg,#7f9a4f 0 10%,#f8eed5 10% 20%);
  border:1px solid rgba(72,58,26,.6);box-shadow:inset 0 2px 0 rgba(255,255,255,.4),inset 0 -3px 4px rgba(60,40,16,.22),0 3px 4px rgba(40,24,10,.28)}
.v5w-shop-awning::after{content:'';position:absolute;left:-1%;right:-1%;bottom:-13%;height:24%;pointer-events:none;
  background:radial-gradient(circle at 50% 0,#f8eed5 0 46%,rgba(248,238,213,0) 48%);background-size:20% 100%;
  filter:drop-shadow(0 1px 1px rgba(40,24,10,.2))}
.v5w-shop-sign{position:absolute;left:50%;top:25.5%;width:46%;height:23%;transform:translateX(-50%) rotate(-2.5deg);border-radius:5px;
  background:linear-gradient(180deg,#fffaf0,#f3e5c6);border:1px solid rgba(92,62,30,.62);
  box-shadow:0 2px 4px rgba(40,24,10,.3),inset 0 0 0 2px rgba(127,154,79,.28);display:flex;align-items:center;justify-content:center}
.v5w-shop-sign::before,.v5w-shop-sign::after{content:'';position:absolute;top:-24%;width:2px;height:28%;background:rgba(92,62,30,.62)}
.v5w-shop-sign::before{left:22%}
.v5w-shop-sign::after{right:22%}
.v5w-shop-mark{position:relative;width:42%;height:64%;display:block}
.v5w-shop-mark::before{content:'';position:absolute;inset:0 0 24% 0;
  background:
    radial-gradient(circle at 26% 32%,#6f9a45 0 19%,rgba(111,154,69,0) 21%),
    radial-gradient(circle at 74% 32%,#7da94e 0 19%,rgba(125,169,78,0) 21%),
    radial-gradient(circle at 50% 72%,#5f8a3b 0 19%,rgba(95,138,59,0) 21%)}
.v5w-shop-mark::after{content:'';position:absolute;left:47%;bottom:0;width:7%;height:34%;background:#5f8a3b;border-radius:0 0 60% 60%;transform:rotate(8deg)}
.v5w-shop-counter{position:absolute;left:8%;right:8%;top:59%;height:31%;border-radius:3px 3px 5px 5px;
  background:linear-gradient(180deg,#cf9555 0%,#b6763c 42%,#9a5f31 100%);border:1px solid rgba(72,46,20,.62);
  box-shadow:inset 0 2px 0 rgba(255,236,196,.35),inset 0 -4px 5px rgba(50,28,10,.35),0 3px 5px rgba(40,24,10,.3)}
.v5w-shop-counter::before{content:'';position:absolute;left:-5%;right:-5%;top:-9%;height:20%;border-radius:4px;
  background:linear-gradient(180deg,#edc185,#d59a56);border:1px solid rgba(72,46,20,.62)}
.v5w-shop-counter::after{content:'';position:absolute;inset:14% 6% 10%;pointer-events:none;border-radius:2px;
  background:repeating-linear-gradient(180deg,rgba(94,56,24,.28) 0 1px,rgba(94,56,24,0) 1px 26%)}
.v5w-shop-jar{position:absolute;bottom:41%;width:10%;height:12%;border-radius:34% 34% 28% 28%;border:1px solid rgba(72,46,20,.6);pointer-events:none;z-index:2}
.v5w-shop-jar::before{content:'';position:absolute;left:12%;right:12%;top:-26%;height:30%;border-radius:2px;background:#c66a3e;border:1px solid rgba(72,46,20,.55)}
.v5w-shop-jar-a{left:16%;background:linear-gradient(180deg,#ffe9ad,#eab55e)}
.v5w-shop-jar-b{right:15%;background:linear-gradient(180deg,#e7f2c4,#b6ce7f)}
.v5w-shop-sprig{position:absolute;bottom:40.5%;width:9%;height:15%;pointer-events:none;z-index:2}
.v5w-shop-sprig::before{content:'';position:absolute;inset:0 0 26% 0;
  background:
    radial-gradient(circle at 30% 40%,#6f9a45 0 26%,rgba(111,154,69,0) 28%),
    radial-gradient(circle at 72% 38%,#83ac52 0 26%,rgba(131,172,82,0) 28%),
    radial-gradient(circle at 50% 70%,#5c8a39 0 26%,rgba(92,138,57,0) 28%)}
.v5w-shop-sprig::after{content:'';position:absolute;left:47%;bottom:0;width:7%;height:36%;background:#5c8a39;border-radius:0 0 60% 60%;transform:rotate(8deg)}
.v5w-shop-sprig-a{left:33%}
.v5w-shop-sprig-b{right:31%;transform:scale(.85) rotate(-8deg)}
.v5w-shop-lamp{position:absolute;left:7%;top:31%;width:8%;height:11%;border-radius:46% 46% 40% 40%;z-index:3;
  background:radial-gradient(circle at 42% 36%,#fff4c4,#ffd272 58%,#e8a23e);box-shadow:0 0 8px 2px rgba(255,214,120,.85),0 1px 2px rgba(40,24,10,.3)}
.v5w-shop-lamp::before{content:'';position:absolute;left:44%;bottom:100%;width:12%;height:60%;background:rgba(92,62,30,.65)}
.v5w[data-v5-daypart="night"] .v5w-shop::after{opacity:.95}
.v5w[data-v5-daypart="night"] .v5w-shop-awning{filter:brightness(1.08) saturate(1.06)}
.v5w[data-v5-daypart="night"] .v5w-shop-sign{box-shadow:0 0 0 1px rgba(255,232,170,.4),0 2px 4px rgba(20,12,8,.45),0 0 12px rgba(255,214,130,.4)}
.v5w[data-v5-daypart="night"] .v5w-shop-lamp{box-shadow:0 0 12px 4px rgba(255,214,120,.95),0 1px 2px rgba(40,24,10,.3)}

/* V7：猪会在 garden 里自由漫游、常走到摊位前。小铺是后景摊位（y43–61，猪脚底在 80–91），
 * 所以在 garden 里把小铺从 8 降到 4（< 猪 5）：猪从摊前走过时不会被摊子盖住头；
 * hover/focus 仍抬到 12。garden 前景只有底部渐隐（y≥86），盖不住摊位，层级不变。 */
.v5w[data-v5-scene="garden"] .v5w-shop{z-index:4}
.v5w[data-v5-scene="garden"] .v5w-shop:hover,.v5w[data-v5-scene="garden"] .v5w-shop:focus-visible{z-index:12}
/* V7.1 小铺透明命中层：z6 在猪（z5）之上、只接点击不画视觉；视觉摊位仍 z4 在猪身后（猪头在前）。
 * 猪站摊前时雨棚/招牌/柜台三处都点得开（否则下半截会被 .v5w-pighit 截走）。 */
.v5w-hot.v5w-shop-hit{position:absolute;z-index:6;background:transparent;border:0;border-radius:14px;cursor:pointer;pointer-events:auto}
.v5w-hot.v5w-shop-hit::before{display:none}
.v5w-shop:has(+ .v5w-shop-hit:hover){z-index:12;transform:translateY(-2%) scale(1.03)}
.v5w-shop:has(+ .v5w-shop-hit:hover)::after{opacity:.95}

/* —— 小生灵（住进屋里，不挡热点） —— */
.v5w-charm{position:absolute;z-index:4;display:flex;align-items:center;justify-content:center;pointer-events:none;
  transform:translate(-50%,-50%);will-change:transform;filter:drop-shadow(0 3px 4px rgba(46,28,12,.28));
  animation:v5wCharmFloat 4.8s ease-in-out infinite;animation-delay:var(--v5w-delay,0s)}
.v5w-charm img{display:block;width:100%;height:auto;pointer-events:none;user-select:none}
.v5w-charm-emoji{display:none;line-height:1;pointer-events:none}
.v5w-charm[data-anim="sway"]{animation-name:v5wCharmSway;transform-origin:50% 0}
.v5w-charm[data-anim="breathe"]{animation-name:v5wCharmBreathe}
.v5w-charm[data-anim="glow"]{animation-name:v5wCharmGlow}
@keyframes v5wCharmFloat{0%,100%{transform:translate(-50%,-50%) translateY(0)}50%{transform:translate(-50%,-50%) translateY(-7%)}}
@keyframes v5wCharmSway{0%,100%{transform:translate(-50%,-50%) rotate(-4deg)}50%{transform:translate(-50%,-50%) rotate(5deg)}}
@keyframes v5wCharmBreathe{0%,100%{transform:translate(-50%,-50%) scale(1)}50%{transform:translate(-50%,-50%) scale(1.06)}}
@keyframes v5wCharmGlow{0%,100%{transform:translate(-50%,-50%) scale(1);filter:drop-shadow(0 3px 4px rgba(46,28,12,.28)) drop-shadow(0 0 3px rgba(255,214,120,.3))}
  50%{transform:translate(-50%,-51%) scale(1.05);filter:drop-shadow(0 3px 4px rgba(46,28,12,.28)) drop-shadow(0 0 12px rgba(255,214,120,.82))}}

/* —— 氛围粒子层（全部 pointer-events:none） —— */
.v5w-particles{position:absolute;inset:0;z-index:4;overflow:hidden;pointer-events:none}
.v5w-dust{position:absolute;left:var(--x);top:var(--y);width:var(--s,4px);height:var(--s,4px);border-radius:50%;opacity:0;
  background:radial-gradient(circle,rgba(255,248,214,.95),rgba(255,248,214,0) 70%);
  animation:v5wDust var(--d,10s) linear var(--dl,0s) infinite}
@keyframes v5wDust{0%{opacity:0;transform:translate3d(0,0,0)}18%{opacity:.75}78%{opacity:.4}100%{opacity:0;transform:translate3d(var(--dx,18px),var(--dy,-58px),0)}}
.v5w-steam{position:absolute;left:var(--x);top:var(--y);width:var(--s,16px);height:var(--s,16px);border-radius:50%;opacity:0;
  background:radial-gradient(circle,rgba(255,250,236,.72),rgba(255,250,236,0) 70%);
  animation:v5wSteam var(--d,5.6s) ease-out var(--dl,0s) infinite}
@keyframes v5wSteam{0%{opacity:0;transform:translate3d(0,0,0) scale(.6)}22%{opacity:.62}100%{opacity:0;transform:translate3d(var(--dx,8px),var(--dy,-60px),0) scale(1.9)}}
.v5w-leaf{position:absolute;left:var(--x);top:var(--y);width:var(--s,14px);height:calc(var(--s,14px) * .6);opacity:0;
  border-radius:84% 12% 84% 12%;background:linear-gradient(135deg,#bfca72,#8b9c46);
  animation:v5wLeaf var(--d,8s) linear var(--dl,0s) infinite}
.v5w-leaf--burst{animation-iteration-count:1;animation-fill-mode:both}
@keyframes v5wLeaf{0%{opacity:0;transform:translate3d(0,0,0) rotate(0)}
  12%{opacity:.85}32%{transform:translate3d(calc(var(--dx)*.65),calc(var(--dy)*.32),0) rotate(90deg) scaleY(.52)}
  64%{transform:translate3d(calc(var(--dx)*.38),calc(var(--dy)*.68),0) rotate(188deg) scaleY(.94)}
  82%{opacity:.73}100%{opacity:0;transform:translate3d(var(--dx),var(--dy),0) rotate(var(--rot))}}
.v5w-smoke{position:absolute;left:var(--x);top:var(--y);width:var(--s,16px);height:var(--s,16px);border-radius:50%;opacity:0;
  background:radial-gradient(circle,rgba(240,235,224,.7),rgba(240,235,224,0) 70%);
  animation:v5wSmoke var(--d,6s) ease-out var(--dl,0s) infinite}
@keyframes v5wSmoke{0%{opacity:0;transform:translate3d(0,0,0) scale(.5)}18%{opacity:.58}100%{opacity:0;transform:translate3d(var(--dx,14px),var(--dy,-92px),0) scale(2.1)}}
.v5w-paper{position:absolute;left:var(--x);top:var(--y);width:var(--s,11px);height:calc(var(--s,11px) * .66);opacity:0;
  border-radius:1px;background:linear-gradient(32deg,transparent 47%,#b87651 50%,transparent 58%) 0 0/52% 70% no-repeat,
  linear-gradient(-32deg,transparent 47%,#b87651 50%,transparent 58%) 100% 0/52% 70% no-repeat,#fff0c6;box-shadow:0 1px 2px rgba(60,40,16,.2);
  animation:v5wPaper var(--d,11s) linear var(--dl,0s) infinite}
@keyframes v5wPaper{0%{opacity:0;transform:translate3d(0,0,0) rotate(0)}14%{opacity:.78}82%{opacity:.6}100%{opacity:0;transform:translate3d(var(--dx,-42px),var(--dy,-70px),0) rotate(var(--rot,180deg))}}
.v5w-ripple{position:absolute;width:15%;height:6%;border-radius:50%;border:1.5px solid rgba(240,250,250,.78);pointer-events:none;
  animation:v5wRipple 2.8s ease-out both}
.v5w-ripple--idle{width:12%;height:3.8%;animation:v5wRipple 5.5s ease-out infinite both}
.v5w-splash{position:absolute;left:20%;top:83%;width:3px;height:4px;border-radius:50%;color:#d9ffff;
  box-shadow:-5px -3px,7px -2px,3px -9px,-2px -11px,11px 2px,-12px 2px;animation:v5wSplash .72s ease-out both}
@keyframes v5wSplash{0%{opacity:0;transform:scale(.1)}30%{opacity:1;transform:translateY(-10px) scale(1)}100%{opacity:0;transform:translateY(5px) scale(1.6,.5)}}
@keyframes v5wRipple{0%{transform:translate(-50%,-50%) scale(.11);opacity:.85}100%{transform:translate(-50%,-50%) scale(1);opacity:0}}
.v5w-flash{position:absolute;z-index:7;pointer-events:none;border-radius:50%;
  background:radial-gradient(ellipse at 50% 50%,rgba(255,244,198,.55),rgba(255,244,198,0) 70%);animation:v5wFlash .9s ease-out both}
@keyframes v5wFlash{0%{opacity:.9;transform:scale(.7)}100%{opacity:0;transform:scale(1.35)}}
.v5w-musicnote{position:absolute;z-index:7;pointer-events:none;color:#8a5a2c;font-size:13px;font-weight:700;opacity:0;
  text-shadow:0 1px 0 rgba(255,250,232,.85);animation:v5wMusic 2.6s ease-out var(--dl,0s) infinite}
.v5w-musicnote:nth-child(2){color:#a06b35}
@keyframes v5wMusic{0%{opacity:0;transform:translate3d(0,0,0) rotate(-8deg) scale(.8)}18%{opacity:.95}100%{opacity:0;transform:translate3d(var(--dx,16px),-46px,0) rotate(var(--rot,14deg)) scale(1.12)}}
.v5w-coo{position:absolute;z-index:9;pointer-events:none;color:#4f6c5c;font-size:14px;font-weight:700;text-shadow:0 1px 0 rgba(255,250,232,.9);
  animation:v5wCoo 1.5s ease-out both}
@keyframes v5wCoo{0%{opacity:0;transform:translateY(4px) scale(.8)}20%{opacity:1}100%{opacity:0;transform:translate(10px,-26px) scale(1.15)}}

/* —— 暂停（89 浮层打开时）：冻结所有循环小动画 —— */
.v5w.is-paused *{animation-play-state:paused!important}
.v5w.is-paused .v5w-inner{animation-delay:-.38s}
.v5w.is-paused *::before,.v5w.is-paused *::after{animation-play-state:paused!important}

/* —— 静态档：尊重系统偏好，或 89 传 reduced —— */
@media (prefers-reduced-motion: reduce){
  .v5w *,.v5w *::before,.v5w *::after{animation-duration:.001ms!important;animation-iteration-count:1!important;animation-delay:0s!important;transition-duration:.001ms!important;transition-delay:0s!important}
  .v5w-particles,.v5w-far-train,.v5w-far-rain,.v5w-far-van,.v5w-musicnote,.v5w-coo{display:none!important}
  .v5w-pig-canvas{transition:none}
}
.v5w.v5w-reduced *,.v5w.v5w-reduced *::before,.v5w.v5w-reduced *::after{animation-duration:.001ms!important;animation-iteration-count:1!important;animation-delay:0s!important;transition-duration:.001ms!important;transition-delay:0s!important}
.v5w.v5w-reduced .v5w-particles,.v5w.v5w-reduced .v5w-far-train,.v5w.v5w-reduced .v5w-far-rain,
.v5w.v5w-reduced .v5w-far-van,.v5w.v5w-reduced .v5w-musicnote,.v5w.v5w-reduced .v5w-coo{display:none!important}
.v5w.v5w-reduced .v5w-pig-canvas{transition:none}
`;
