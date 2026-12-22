    /* ═══════════════════════════════════════════════════════════════════════
     * V7 · 寄便当「后厨木桌小仪式」（39-bento-v7.js）
     *   · 暖木桌 + 夜窗 + 三格漆盒 + 食材篮（12 种大图）+ 鸽邮差 + 盒边两枚小票
     *   · 点 / 拖食材入盒 → 合盖 → 拉紧丝带 → 鸽衔便当飞向夜窗 → 邮戳「已寄出」
     *   · 归来：食堂里一张实体「空饭盒回执」（空盒 + 吃光痕迹 + 食物名 + 城市 + 吃光啦）
     * 规则不动：只调 POST /bento {keys}；≤3 格、同 key 可多件、按库存扣、一趟一份；
     * 不碰喂食接口、不自行 fetch、不读行程城名（城名只在归来回执里出现，不剧透）。
     * 80-canteen 仍以 CanteenBento 挂载；此处导出 BentoV7，若缺失回退 89a 旧件。
     * ═══════════════════════════════════════════════════════════════════════ */

    PANEL_CSS += `
/* ───────────────────────── V7 · 寄便当（后厨木桌） ───────────────────────── */
.spg-bv7-veil{position:fixed;inset:0;z-index:2147483450;display:flex;align-items:center;justify-content:center;padding:8px;overflow:hidden;overscroll-behavior:contain;
  background:
    radial-gradient(ellipse at 50% 36%,rgba(72,44,24,.32),rgba(12,7,4,.88) 72%),
    linear-gradient(180deg,rgba(24,13,7,.74),rgba(9,5,3,.93)),
    url("${CANTEEN_BG_URL}") center/cover no-repeat;
  font-family:"Microsoft YaHei UI","Segoe UI",sans-serif;color:#3f2a16;user-select:none;-webkit-user-select:none;
  animation:bv7VeilIn .22s ease-out both}
.spg-bv7-veil *{box-sizing:border-box}
.spg-bv7{position:relative;width:min(980px,100%);max-height:calc(100vh - 16px);overflow-y:auto;overscroll-behavior:contain;display:flex;flex-direction:column;gap:5px;padding:7px 14px 9px;border-radius:16px;
  border:2px solid #120a06;
  background:
    radial-gradient(70% 46% at 16% 0%,rgba(255,186,104,.2),transparent 64%),
    radial-gradient(60% 50% at 86% 100%,rgba(255,170,90,.09),transparent 70%),
    repeating-linear-gradient(91deg,rgba(255,220,170,.05) 0 2px,transparent 2px 11px),
    repeating-linear-gradient(90deg,rgba(0,0,0,.17) 0 2px,transparent 2px 98px),
    linear-gradient(180deg,#472a16 0%,#35200f 44%,#231409 100%);
  box-shadow:0 26px 68px rgba(0,0,0,.66),inset 0 0 0 1px rgba(255,220,170,.2),inset 0 2px 0 rgba(255,220,170,.14);
  animation:bv7Pop .3s cubic-bezier(.2,.9,.3,1.06) both}
@keyframes bv7VeilIn{from{opacity:0}to{opacity:1}}
@keyframes bv7Pop{from{opacity:0;transform:translateY(10px) scale(.985)}to{opacity:1;transform:none}}

/* 顶：手写木牌 + 两枚圆木钮 */
.spg-bv7-top{position:relative;z-index:9;display:flex;align-items:center;justify-content:space-between;gap:10px;flex:0 0 auto;min-height:36px}
.spg-bv7-brand{position:relative;display:inline-flex;align-items:center;gap:8px;padding:4px 12px 4px 16px;border-radius:4px;max-width:100%;
  background:linear-gradient(180deg,#f6e5c2,#dcbf8e 62%,#c9a76f);border:1.5px solid #2b180a;color:#3a2410;
  font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC",serif;font-size:21px;font-weight:700;line-height:1.1;letter-spacing:.07em;
  box-shadow:inset 0 1px 0 #fff7e4,inset 0 -2px 0 rgba(120,84,40,.28),0 3px 0 rgba(0,0,0,.45),0 6px 12px rgba(0,0,0,.28);transform:rotate(-.6deg)}
.spg-bv7-brand:before{content:"";position:absolute;left:6px;top:50%;width:5px;height:5px;margin-top:-2.5px;border-radius:50%;background:#4a2d15;box-shadow:inset 0 1px 0 rgba(255,220,160,.6)}
.spg-bv7-brand em{font-style:normal;font-size:12.5px;letter-spacing:.12em;color:#9b3a24;border-left:1px solid rgba(122,84,40,.45);padding-left:8px;white-space:nowrap}
.spg-bv7-top-r{display:flex;align-items:center;gap:8px;flex:0 0 auto}
.spg-bv7-tool{width:36px;height:36px;border-radius:50%;border:1.5px solid #1c0e07;padding:0;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;
  background:radial-gradient(circle at 34% 28%,#f8e8ca,#d9b27c 62%,#b07a40);color:#4a2c14;
  box-shadow:inset 0 1px 0 #fff3d9,0 2px 0 rgba(0,0,0,.5),0 4px 10px rgba(0,0,0,.25);transition:transform .12s,filter .12s}
.spg-bv7-tool:hover{filter:brightness(1.07);transform:translateY(-1px)}
.spg-bv7-tool:active{transform:translateY(1px)}
.spg-bv7-tool-x{font-size:22px;line-height:1;font-weight:700;padding-bottom:2px;font-family:"Microsoft YaHei UI",sans-serif}
.spg-bv7-tool-mute[aria-pressed="true"]{background:radial-gradient(circle at 34% 28%,#b9a88e,#7c6a54 62%,#5a4a38);color:#f1e4cb}
.spg-bv7-tool:focus-visible,.spg-bv7-send:focus-visible,.spg-bv7-food:focus-visible,.spg-bv7-slot-in:focus-visible,.spg-bv7-tie:focus-visible,.spg-bv7-receipt:focus-visible,.spg-bv7-recard-x:focus-visible{outline:2px solid #ffe6a8;outline-offset:2px}

/* 夜窗：暮色、月、星、窗棂、窗台 */
.spg-bv7-sky{position:relative;z-index:2;flex:0 0 auto;height:112px;border-radius:12px;overflow:hidden;border:3px solid #1f1209;
  background:
    radial-gradient(70% 90% at 78% 22%,rgba(250,226,170,.22),transparent 64%),
    linear-gradient(180deg,#111d32 0%,#1f3352 42%,#3d5878 76%,#6d7d8a 100%);
  box-shadow:0 3px 0 rgba(0,0,0,.35),inset 0 0 0 2px #7a5330,inset 0 0 0 4px #1b0f08,inset 0 14px 30px rgba(0,0,0,.55)}
.spg-bv7-stars{position:absolute;inset:0;pointer-events:none;opacity:.85;background-image:
  radial-gradient(1.7px 1.7px at 12% 24%,#fff8e0 50%,transparent 52%),
  radial-gradient(1.4px 1.4px at 26% 14%,#ffefc6 50%,transparent 52%),
  radial-gradient(1.2px 1.2px at 43% 28%,#fff5d8 50%,transparent 52%),
  radial-gradient(1.8px 1.8px at 58% 12%,#fff8e0 50%,transparent 52%),
  radial-gradient(1.3px 1.3px at 66% 34%,#ffefc6 50%,transparent 52%),
  radial-gradient(1.5px 1.5px at 82% 42%,#fff5d8 50%,transparent 52%),
  radial-gradient(1.2px 1.2px at 91% 16%,#fff8e0 50%,transparent 52%),
  radial-gradient(1.1px 1.1px at 34% 44%,#fff5d8 50%,transparent 52%)}
.spg-bv7-moon{position:absolute;right:15%;top:11%;width:44px;height:44px;border-radius:50%;z-index:1;opacity:.94;
  background:radial-gradient(circle at 36% 32%,#fff8db,#f3e2ab 58%,#dcc383 100%);
  box-shadow:0 0 18px 5px rgba(250,227,170,.45),0 0 48px 18px rgba(250,227,170,.16)}
.spg-bv7-moon:after{content:"";position:absolute;left:26%;top:48%;width:8px;height:8px;border-radius:50%;background:rgba(193,166,104,.35);box-shadow:12px -8px 0 -2px rgba(193,166,104,.28)}
.spg-bv7-cloud{position:absolute;height:20px;border-radius:50%;background:rgba(190,206,222,.17);filter:blur(6px);z-index:1;pointer-events:none}
.spg-bv7-cloud.c1{left:36%;bottom:14%;width:160px}
.spg-bv7-cloud.c2{right:5%;bottom:22%;width:110px}
.spg-bv7-town{position:absolute;left:0;right:0;bottom:9px;width:100%;height:52px;z-index:1;pointer-events:none;opacity:.96}
.spg-bv7-town path{vector-effect:non-scaling-stroke}
.spg-bv7-bar{position:absolute;top:0;bottom:0;width:6px;z-index:2;opacity:.82;pointer-events:none;background:linear-gradient(90deg,#1a0e07,#7a5330 42%,#3a2311);box-shadow:0 0 0 1px rgba(0,0,0,.35)}
.spg-bv7-bar.b1{left:36%}
.spg-bv7-bar.b2{left:70%}
.spg-bv7-sill{position:absolute;left:0;right:0;bottom:0;height:10px;z-index:3;pointer-events:none;background:linear-gradient(180deg,#8a6038,#5b3a1e 55%,#3a2311);border-top:1px solid #b78a55;box-shadow:0 2px 5px rgba(0,0,0,.55)}
.spg-bv7-pigeon{position:absolute;left:3%;bottom:2px;z-index:5;width:108px;pointer-events:none;transform-origin:55% 92%;filter:drop-shadow(0 5px 5px rgba(0,0,0,.42));animation:bv7Perch 4.8s ease-in-out infinite}
.spg-bv7-pigeon svg{display:block;width:100%;height:auto;overflow:visible}
@keyframes bv7Perch{0%,100%{transform:translateY(0) rotate(-1deg)}50%{transform:translateY(-2.5px) rotate(1deg)}}
.spg-bv7-carry{position:absolute;right:-10px;top:42%;width:38px;height:30px;z-index:3;opacity:0;border-radius:5px;pointer-events:none;
  background:linear-gradient(180deg,#7c3320,#4a1b11);border:1.5px solid #190b06;box-shadow:inset 0 1px 0 rgba(255,200,150,.4),0 3px 6px rgba(0,0,0,.35);transform:rotate(8deg);transition:opacity .15s}
.spg-bv7-carry:before{content:"";position:absolute;inset:0;margin:auto;width:8px;height:100%;background:linear-gradient(90deg,#d8b06a,#f1d395,#d8b06a);border-left:1px solid rgba(80,45,15,.45);border-right:1px solid rgba(80,45,15,.45)}
.spg-bv7-carry:after{content:"";position:absolute;left:50%;top:50%;width:14px;height:10px;margin:-5px 0 0 -7px;border-radius:50%;border:2px solid #f1d395;border-left-color:transparent;border-right-color:transparent}
.spg-bv7.is-closing .spg-bv7-carry,.spg-bv7.is-flying .spg-bv7-carry{opacity:1}
.spg-bv7-say{position:absolute;left:calc(3% + 116px);bottom:22px;z-index:7;max-width:min(280px,54%);padding:6px 11px 5px;border-radius:12px 12px 12px 3px;
  background:linear-gradient(180deg,#fff9ec,#f3e3c6);border:1.5px solid #4b321c;color:#4a331c;
  font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:13px;font-weight:700;line-height:1.38;letter-spacing:.02em;
  box-shadow:0 3px 8px rgba(0,0,0,.32),inset 0 1px 0 #fff}
.spg-bv7-say:after{content:"";position:absolute;left:-7px;bottom:9px;width:11px;height:11px;background:#f3e3c6;border-left:1.5px solid #4b321c;border-bottom:1.5px solid #4b321c;transform:rotate(45deg)}
.spg-bv7-say.is-note{border-color:#a14627;background:linear-gradient(180deg,#fff3e2,#f8dcc0);color:#7a2f12}
.spg-bv7.is-closing .spg-bv7-pigeon{animation:bv7Hop .42s cubic-bezier(.2,.9,.3,1.2) both}
@keyframes bv7Hop{0%{transform:translateY(0)}45%{transform:translateY(-10px) rotate(-5deg)}100%{transform:translateY(0)}}
.spg-bv7.is-flying .spg-bv7-pigeon{animation:bv7Fly .9s cubic-bezier(.42,.12,.6,.9) both}
@keyframes bv7Fly{0%{left:3%;bottom:2px;transform:rotate(0) scale(1);opacity:1}
  16%{left:10%;bottom:10%;transform:rotate(-7deg) scale(1.02)}
  50%{left:34%;bottom:42%;transform:rotate(-14deg) scale(.8)}
  82%{left:56%;bottom:72%;transform:rotate(-20deg) scale(.42);opacity:.85}
  100%{left:68%;bottom:92%;transform:rotate(-24deg) scale(.24);opacity:0}}
.spg-bv7.is-sent .spg-bv7-pigeon{opacity:0;visibility:hidden;animation:none}

/* 主区：竖屏叠放 / 宽矮屏左右分栏 */
.spg-bv7-main{display:flex;flex-direction:column;gap:8px;flex:1 1 auto;min-height:0;position:relative;z-index:2}
.spg-bv7-craft{position:relative;flex:0 0 auto;min-width:0;display:flex;flex-direction:column;align-items:center;gap:4px}
.spg-bv7-stage{position:relative;width:100%;display:flex;justify-content:center;padding:8px 0 6px}
.spg-bv7-cloth{position:absolute;left:50%;top:50%;width:min(98%,550px);height:calc(100% + 8px);transform:translate(-50%,-48%) rotate(-2.2deg);z-index:0;border-radius:14px;
  background:
    repeating-linear-gradient(0deg,rgba(255,232,190,.2) 0 9px,transparent 9px 27px),
    repeating-linear-gradient(90deg,rgba(255,232,190,.17) 0 9px,transparent 9px 27px),
    repeating-linear-gradient(0deg,rgba(255,240,210,.14) 0 1px,transparent 1px 27px),
    repeating-linear-gradient(90deg,rgba(255,240,210,.12) 0 1px,transparent 1px 27px),
    linear-gradient(140deg,#a8412c,#87301f 58%,#6d2417);
  box-shadow:0 12px 22px rgba(0,0,0,.42),inset 0 0 0 2px rgba(255,222,180,.18),inset 0 0 30px rgba(30,8,4,.35)}
.spg-bv7-boxwrap{position:relative;z-index:2;width:min(100%,480px);display:flex;flex-direction:column;align-items:center;gap:3px}
.spg-bv7-box{position:relative;z-index:2;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px;width:100%;padding:8px;border-radius:16px;
  background:linear-gradient(160deg,#7a301c 0%,#4d1c11 40%,#2b0e08 100%);
  border:2px solid #120805;
  box-shadow:0 14px 24px rgba(0,0,0,.5),inset 0 2px 0 rgba(255,190,140,.4),inset 0 -2px 0 rgba(0,0,0,.55),0 0 0 2px rgba(216,174,104,.34)}
.spg-bv7-box:before{content:"";position:absolute;inset:3px;border-radius:13px;border:1px solid rgba(240,200,130,.26);pointer-events:none;z-index:3}
.spg-bv7-box.is-shake{animation:bv7Shake .36s ease-in-out both}
@keyframes bv7Shake{0%,100%{transform:translateX(0)}20%{transform:translateX(-4px) rotate(-.4deg)}45%{transform:translateX(4px) rotate(.4deg)}70%{transform:translateX(-2px)}85%{transform:translateX(2px)}}
.spg-bv7-slot{position:relative;height:142px;border-radius:10px;display:flex;align-items:center;justify-content:center;min-width:0;
  background:
    repeating-linear-gradient(92deg,rgba(150,100,55,.14) 0 1px,transparent 1px 8px),
    linear-gradient(180deg,#f4e2bf,#e8cf9f 56%,#d6b47f);
  box-shadow:inset 0 5px 12px rgba(84,48,16,.42),inset 0 -2px 0 rgba(255,248,224,.55),inset 0 0 0 1px rgba(120,78,32,.5);
  transition:box-shadow .16s,filter .16s,transform .16s}
.spg-bv7-slot.is-filled{background:radial-gradient(92% 84% at 50% 38%,#fff7e5 0%,#f2dfb8 62%,#ddc08c 100%);
  box-shadow:inset 0 5px 12px rgba(84,48,16,.38),inset 0 -2px 0 rgba(255,252,238,.65),inset 0 0 0 1px rgba(120,78,32,.55),0 2px 4px rgba(0,0,0,.18)}
.spg-bv7-slot.is-over{filter:brightness(1.08);background:radial-gradient(92% 84% at 50% 38%,#fffaf0 0%,#f7e8c8 62%,#ecd3a4 100%);box-shadow:inset 0 0 0 2px #ffd98a,inset 0 5px 12px rgba(84,48,16,.22),0 0 0 3px rgba(255,217,138,.45),0 0 24px rgba(255,210,122,.55);transform:translateY(-2px) scale(1.02)}
.spg-bv7-slot.is-over .spg-bv7-slot-empty{color:#7c4e1e;opacity:1;letter-spacing:.14em}
.spg-bv7-slot.is-over .spg-bv7-slot-plus{border-style:solid;border-color:#b9793a;background:rgba(255,222,160,.45)}
.spg-bv7-slot-empty{display:flex;flex-direction:column;align-items:center;gap:5px;color:#94764b;font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:12.5px;letter-spacing:.12em;opacity:.82;pointer-events:none}
.spg-bv7-slot-plus{position:relative;width:40px;height:40px;border-radius:50%;border:1.5px dashed rgba(126,88,44,.62);display:inline-flex;align-items:center;justify-content:center}
.spg-bv7-slot-plus:before,.spg-bv7-slot-plus:after{content:"";position:absolute;left:50%;top:50%;background:#9a7a4e;border-radius:2px}
.spg-bv7-slot-plus:before{width:15px;height:2px;transform:translate(-50%,-50%)}
.spg-bv7-slot-plus:after{width:2px;height:15px;transform:translate(-50%,-50%)}
.spg-bv7-slot-in{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;width:100%;height:100%;padding:10px 6px 6px;border:0;background:none;font-family:inherit;color:#4a3118;cursor:pointer;border-radius:10px;text-align:center}
.spg-bv7-slot-in:hover .spg-bv7-slot-x{opacity:1;transform:scale(1.06);background:#8f3320;color:#fff3dd}
.spg-bv7-slot-art{display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto}
.spg-bv7-slot-art img{width:64px;height:64px;object-fit:contain;display:block;filter:drop-shadow(0 5px 5px rgba(60,35,12,.3))}
.spg-bv7-slot-name{max-width:100%;font-size:13px;font-weight:800;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;letter-spacing:.01em;text-shadow:0 1px 0 rgba(255,248,230,.7)}
.spg-bv7-slot-x{position:absolute;right:5px;top:5px;width:22px;height:22px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;background:rgba(66,36,16,.72);color:#f6e3c1;font:700 14px/1 "Microsoft YaHei UI",sans-serif;opacity:.62;transition:opacity .15s,background .15s,transform .15s;pointer-events:none}
.spg-bv7-slot.is-pop{animation:bv7SlotDrop .52s cubic-bezier(.2,.9,.3,1.35) both}
@keyframes bv7SlotDrop{0%{transform:translateY(-16px) scale(.9)}44%{transform:translateY(3px) scale(1.035)}68%{transform:translateY(-3px) scale(.99)}100%{transform:none}}
.spg-bv7-slot.is-pop .spg-bv7-slot-art{animation:bv7FoodDrop .5s cubic-bezier(.2,.9,.3,1.35) both}
@keyframes bv7FoodDrop{0%{transform:translateY(-26px) scale(.72) rotate(-8deg);opacity:.2}55%{transform:translateY(3px) scale(1.08) rotate(2deg);opacity:1}78%{transform:translateY(-2px) scale(.99)}100%{transform:none}}
.spg-bv7-steam{position:absolute;left:50%;top:2px;width:74px;height:56px;transform:translateX(-50%);pointer-events:none;z-index:2;overflow:visible}
.spg-bv7-steam i{position:absolute;bottom:0;width:7px;height:26px;border-radius:50%;background:linear-gradient(0deg,rgba(255,248,230,.55),rgba(255,248,230,0));filter:blur(1.5px);opacity:0;animation:bv7Steam 3.4s ease-out infinite}
.spg-bv7-steam i:nth-child(1){left:12px;animation-delay:.2s}
.spg-bv7-steam i:nth-child(2){left:32px;height:32px;animation-delay:1.2s}
.spg-bv7-steam i:nth-child(3){left:50px;animation-delay:2.1s}
@keyframes bv7Steam{0%{opacity:0;transform:translateY(6px) scale(.7)}28%{opacity:.7}100%{opacity:0;transform:translateY(-30px) translateX(5px) scale(1.5)}}
.spg-bv7.is-closing .spg-bv7-steam,.spg-bv7.is-tie .spg-bv7-steam,.spg-bv7.is-flying .spg-bv7-steam,.spg-bv7.is-sent .spg-bv7-steam{display:none}

/* 盒盖（布包）+ 丝带结 + 邮戳 */
.spg-bv7-lid{position:absolute;inset:-6px;z-index:7;border-radius:20px;pointer-events:none;opacity:0;transform:translateY(-16px) rotate(-1.6deg) scale(1.015);
  transition:opacity .26s ease-out,transform .42s cubic-bezier(.2,.9,.3,1.12);
  background:
    radial-gradient(80% 62% at 30% 16%,rgba(255,214,160,.28),transparent 60%),
    linear-gradient(158deg,#87361f 0%,#521c11 46%,#2c0d08 100%);
  border:2px solid #120805;
  box-shadow:inset 0 2px 0 rgba(255,200,150,.42),inset 0 0 0 2px rgba(216,174,104,.3),0 16px 28px rgba(0,0,0,.58)}
.spg-bv7.is-closing .spg-bv7-lid,.spg-bv7.is-tie .spg-bv7-lid,.spg-bv7.is-flying .spg-bv7-lid,.spg-bv7.is-sent .spg-bv7-lid{opacity:1;transform:none}
.spg-bv7-lid-cloth{position:absolute;left:9%;right:9%;top:12%;bottom:12%;border-radius:12px;transform:rotate(-1.6deg);
  background:
    radial-gradient(circle at 22% 28%,rgba(170,60,40,.5) 0 3px,transparent 4px),
    radial-gradient(circle at 68% 62%,rgba(170,60,40,.42) 0 3px,transparent 4px),
    repeating-linear-gradient(45deg,rgba(170,60,40,.16) 0 2px,transparent 2px 12px),
    linear-gradient(140deg,#fff4dc,#ecd8b2 58%,#d9bd8d);
  box-shadow:inset 0 0 0 2px rgba(160,105,55,.35),inset 0 2px 10px rgba(255,255,255,.55),0 2px 5px rgba(0,0,0,.35)}
.spg-bv7-lid-tag{position:absolute;left:20%;top:46%;transform:translate(-50%,-50%) rotate(-2.5deg);padding:4px 11px;border-radius:3px;
  background:linear-gradient(180deg,#fff9ea,#f3e3c4);border:1px dashed rgba(150,100,55,.6);color:#7a4a25;
  font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:12.5px;letter-spacing:.1em;box-shadow:0 2px 4px rgba(60,30,10,.25);white-space:nowrap;z-index:2}
.spg-bv7-bow{position:absolute;left:62%;top:52%;width:66px;height:50px;z-index:3;pointer-events:none;opacity:0;transform:translate(-50%,-50%) rotate(-4deg) scale(.72);transition:opacity .2s,transform .35s cubic-bezier(.2,.9,.3,1.3)}
.spg-bv7.is-tie .spg-bv7-bow,.spg-bv7.is-flying .spg-bv7-bow,.spg-bv7.is-sent .spg-bv7-bow{opacity:1;transform:translate(-50%,-50%) rotate(-4deg) scale(1)}
.spg-bv7.is-tie .spg-bv7-bow{animation:bv7BowWobble 1.1s ease-in-out infinite}
@keyframes bv7BowWobble{0%,100%{transform:translate(-50%,-50%) rotate(-6deg) scale(1)}50%{transform:translate(-50%,-50%) rotate(2deg) scale(1.05)}}

/* 开着时露在盒后的盖沿（表示「合上盖」的盖是真实存在的一件东西） */
.spg-bv7-lidle{position:absolute;left:7%;right:7%;top:-13px;height:34px;z-index:1;border-radius:12px 12px 5px 5px;pointer-events:none;
  background:linear-gradient(180deg,#8a3a22 0%,#572014 56%,#33100a 100%);border:1.5px solid #120805;
  box-shadow:inset 0 2px 0 rgba(255,200,150,.42),inset 0 0 0 2px rgba(216,174,104,.28),0 4px 8px rgba(0,0,0,.32);transform:rotate(-1.3deg);transition:opacity .2s,transform .3s ease}
.spg-bv7-lidle:after{content:"";position:absolute;left:11%;right:11%;bottom:6px;height:8px;border-radius:4px;background:linear-gradient(180deg,#fff2d6,#e2c79b);box-shadow:0 1px 0 rgba(80,45,15,.35),inset 0 1px 0 #fff}
.spg-bv7-lidle:before{content:"";position:absolute;left:50%;top:-5px;width:34px;height:12px;margin-left:-17px;border-radius:8px 8px 3px 3px;background:linear-gradient(180deg,#a78956,#6b4a25);box-shadow:inset 0 1px 0 rgba(255,230,180,.5);z-index:2}
.spg-bv7.is-closing .spg-bv7-lidle,.spg-bv7.is-tie .spg-bv7-lidle,.spg-bv7.is-flying .spg-bv7-lidle,.spg-bv7.is-sent .spg-bv7-lidle{opacity:0;transform:translateY(10px) rotate(-1.3deg) scale(.97)}
.spg-bv7-bow i{position:absolute;top:11px;width:30px;height:23px;border-radius:52% 48% 55% 45%;border:2px solid #5c1f12;background:linear-gradient(155deg,#c4573a,#8d2e1e);box-shadow:inset 0 1px 0 rgba(255,220,170,.4)}
.spg-bv7-bow i.l{left:2px;transform:rotate(-16deg)}
.spg-bv7-bow i.r{right:2px;transform:rotate(16deg)}
.spg-bv7-bow b{position:absolute;left:50%;top:14px;width:17px;height:17px;margin-left:-8.5px;border-radius:50%;z-index:2;background:radial-gradient(circle at 35% 30%,#e4a066,#b4502f);border:2px solid #5c1f12}
.spg-bv7-bow u{position:absolute;top:27px;width:8px;height:20px;border-radius:4px;background:linear-gradient(180deg,#a23d24,#7e2817);border:1px solid #551b0f;text-decoration:none}
.spg-bv7-bow u.t1{left:24px;transform:rotate(17deg)}
.spg-bv7-bow u.t2{right:24px;transform:rotate(-17deg)}
.spg-bv7-postmark{position:absolute;right:2px;top:-20px;z-index:11;width:88px;height:88px;border-radius:50%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:0;
  pointer-events:none;border:3px solid rgba(162,44,27,.95);color:rgba(162,44,27,.96);background:radial-gradient(circle,rgba(255,244,225,.2),rgba(255,244,225,.05));
  box-shadow:inset 0 0 0 3px rgba(255,244,225,.3),inset 0 0 0 5px rgba(162,44,27,.42);transform:rotate(13deg);opacity:0}
.spg-bv7-postmark:before{content:"";position:absolute;inset:7px;border-radius:50%;border:1px dashed rgba(168,52,34,.55)}
.spg-bv7-postmark b{font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:21px;line-height:1.05;letter-spacing:.06em}
.spg-bv7-postmark small{font-size:11px;letter-spacing:.14em;font-weight:700;margin-top:1px}
.spg-bv7.is-sent .spg-bv7-postmark{animation:bv7Stamp .5s cubic-bezier(.2,1.25,.4,1) .08s both}
@keyframes bv7Stamp{0%{opacity:0;transform:rotate(22deg) scale(2.2)}58%{opacity:1;transform:rotate(11deg) scale(.9)}100%{opacity:.96;transform:rotate(13deg) scale(1)}}

/* 盒边小票 + 完成度 + 丝带结按钮 */
.spg-bv7-meters{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;padding:0 2px;flex-wrap:wrap}
/* 完成度只留三颗小圆点（文字交给鸽邮差说）：不再与气泡/小票重复同一句话 */
.spg-bv7-progress{display:inline-flex;align-items:center;gap:4px;min-height:26px;padding:2px 10px;border-radius:999px;background:rgba(23,12,6,.6);border:1px solid rgba(240,210,160,.28)}
.spg-bv7-progress.is-full{background:linear-gradient(180deg,#f5dfae,#d8b577);border-color:#7c5529;box-shadow:0 1px 0 rgba(255,240,200,.5),0 2px 4px rgba(0,0,0,.3)}
.spg-bv7-pips{display:inline-flex;gap:4px}
.spg-bv7-pips i{width:8px;height:8px;border-radius:50%;background:rgba(255,240,210,.2);box-shadow:inset 0 0 0 1px rgba(255,240,210,.3)}
.spg-bv7-pips i.on{background:#ffd27a;box-shadow:0 0 5px rgba(255,210,122,.8)}
.spg-bv7-progress.is-full .spg-bv7-pips i.on{background:#a8492b;box-shadow:none}
.spg-bv7-sr{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);clip-path:inset(50%);white-space:nowrap;border:0}
.spg-bv7-tickets{display:inline-flex;align-items:center;gap:9px;margin-left:auto}
.spg-bv7-ticket{position:relative;display:inline-flex;align-items:center;gap:4px;padding:4px 9px 4px 7px;border-radius:3px;
  background:linear-gradient(180deg,#fffaee,#f2e2c3);border:1px solid #b49058;color:#5a3f22;
  font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:12.5px;font-weight:700;line-height:1;white-space:nowrap;
  box-shadow:0 2px 4px rgba(0,0,0,.26),inset 0 1px 0 #fff;transform:rotate(-1.8deg)}
.spg-bv7-ticket.is-drink{transform:rotate(1.6deg)}
.spg-bv7-ticket:before{content:"";position:absolute;left:50%;top:-7px;height:7px;width:1px;background:rgba(242,222,188,.75)}
.spg-bv7-ticket:after{content:"";position:absolute;left:4px;top:50%;width:4px;height:4px;margin-top:-2px;border-radius:50%;background:#8a7048;opacity:.5}
.spg-bv7-ticket-ico{display:inline-flex;color:#a9602f;margin-left:2px}
.spg-bv7-ticket-num{font-family:"Microsoft YaHei UI","Segoe UI",sans-serif;font-size:19px;font-weight:900;font-variant-numeric:tabular-nums;color:#7c3a1c;line-height:1;animation:bv7NumPop .3s cubic-bezier(.2,.9,.3,1.4) both}
@keyframes bv7NumPop{0%{transform:translateY(-5px) scale(1.3);color:#c05a28}100%{transform:none}}

/* 状态行 + 主按钮（红漆木牌） */
.spg-bv7-msgs{min-height:26px;display:flex;align-items:center;justify-content:center;width:100%;padding:0 4px;gap:6px;flex-wrap:wrap}
.spg-bv7-sent{display:block;width:100%;padding:4px 12px;border-radius:6px;background:rgba(25,13,7,.62);border:1px solid rgba(240,210,160,.28);color:#f5e4c5;font-size:12.5px;line-height:1.35;text-align:center}
.spg-bv7-sent b{color:#ffd58a;font-weight:800}
.spg-bv7-send{position:relative;display:inline-flex;align-items:center;justify-content:center;gap:8px;min-width:230px;max-width:100%;min-height:44px;padding:7px 24px 8px;border-radius:10px;border:1.5px solid #3f1a0b;cursor:pointer;
  background:linear-gradient(180deg,#d15433 0%,#a93b23 52%,#8a2c18 100%);color:#fff4dc;
  font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:18px;font-weight:800;letter-spacing:.06em;line-height:1.15;
  text-shadow:0 1px 1px rgba(50,12,4,.6);
  box-shadow:inset 0 1px 0 rgba(255,220,170,.55),inset 0 0 0 2px rgba(255,217,150,.24),0 3px 0 #4d1b0d,0 8px 18px rgba(0,0,0,.42);
  transition:transform .12s,filter .12s}
.spg-bv7-send:hover:not(:disabled){filter:brightness(1.08);transform:translateY(-1px)}
.spg-bv7-send:active:not(:disabled){transform:translateY(2px);box-shadow:inset 0 1px 0 rgba(255,220,170,.4),0 1px 0 #4d1b0d}
.spg-bv7-send:disabled{filter:saturate(.55) brightness(.84);opacity:.85;cursor:not-allowed;box-shadow:inset 0 1px 0 rgba(255,220,170,.3),0 2px 0 #3a140a}
.spg-bv7-send-ico{display:inline-flex;align-items:center}
.spg-bv7-lock{display:inline-flex;align-items:center;margin-right:2px}

/* 拉紧丝带（tie 步）：搭在布包结上的小木签钮 */
.spg-bv7-tie{position:absolute;right:4%;top:50%;z-index:13;display:inline-flex;align-items:center;gap:5px;min-height:44px;padding:7px 13px 8px;transform:translateY(-50%) rotate(-2deg);
  border-radius:8px;border:1.5px solid #6b2613;cursor:pointer;
  background:linear-gradient(180deg,#fff2cb,#eccb7e 60%,#d3a85b);color:#5a2c0e;
  font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:15px;font-weight:800;letter-spacing:.04em;
  box-shadow:0 2px 0 #5d2a12,0 6px 12px rgba(0,0,0,.42),inset 0 1px 0 #fff8e0;animation:bv7TiePulse 1.1s ease-in-out infinite}
.spg-bv7-tie:before{content:"";position:absolute;left:50%;top:-12px;width:2px;height:12px;background:#d8b06a;box-shadow:1px 0 0 rgba(60,25,8,.4)}
.spg-bv7-tie:hover{filter:brightness(1.06)}
.spg-bv7-tie-arrow{display:inline-flex;align-items:center;font-family:"Microsoft YaHei UI",sans-serif;font-size:15px;line-height:1;letter-spacing:-.1em}
@keyframes bv7TiePulse{0%,100%{transform:translateY(-50%) rotate(-2deg)}50%{transform:translateY(calc(-50% - 2px)) rotate(1.5deg)}}
.spg-bv7-tie-line{position:absolute;left:-46px;top:50%;width:42px;height:2px;transform:translateY(-50%);background:repeating-linear-gradient(90deg,rgba(255,230,180,.85) 0 5px,transparent 5px 9px);opacity:.8;pointer-events:none}
.spg-bv7-tie-line:after{content:"";position:absolute;left:-3px;top:-3px;width:8px;height:8px;border-left:2px solid rgba(255,230,180,.85);border-bottom:2px solid rgba(255,230,180,.85);transform:rotate(45deg)}

/* 食材篮（藤编外圈 + 深色木托） */
.spg-bv7-pantry{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;justify-content:flex-end}
.spg-bv7-basket{position:relative;width:100%;padding:7px;border-radius:16px;border:2px solid #2a170a;
  background:
    repeating-linear-gradient(45deg,rgba(255,225,170,.22) 0 4px,rgba(74,40,15,.36) 4px 8px),
    repeating-linear-gradient(-45deg,rgba(255,225,170,.14) 0 4px,rgba(74,40,15,.3) 4px 8px),
    linear-gradient(180deg,#b17f45 0%,#8b5d2e 52%,#6b441f 100%);
  box-shadow:inset 0 2px 0 rgba(255,230,180,.36),inset 0 -3px 0 rgba(40,20,8,.5),0 8px 16px rgba(0,0,0,.4)}
.spg-bv7-basket-in{position:relative;padding:5px 6px 6px;border-radius:10px;
  background:radial-gradient(120% 80% at 50% 0%,rgba(255,220,170,.14),transparent 60%),linear-gradient(180deg,#3d2513,#2b1a0d);
  box-shadow:inset 0 3px 8px rgba(0,0,0,.55),inset 0 0 0 1px rgba(255,220,170,.14)}
.spg-bv7-basket-tag{position:absolute;left:13px;top:-9px;z-index:3;display:inline-flex;align-items:center;gap:5px;padding:2px 10px 3px;border-radius:4px;
  background:linear-gradient(180deg,#f8e9c9,#dcc08f);border:1.5px solid #3a2410;color:#3f2a15;
  font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:14px;font-weight:700;letter-spacing:.08em;line-height:1.2;
  box-shadow:0 2px 0 rgba(0,0,0,.35),inset 0 1px 0 #fff4de;transform:rotate(-1.5deg)}
.spg-bv7-basket-tag:before{content:"";width:5px;height:5px;border-radius:50%;background:#6b4424;box-shadow:inset 0 1px 0 rgba(255,230,190,.5)}
.spg-bv7-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:5px;margin-top:5px}
.spg-bv7-food{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:1px;min-width:0;min-height:82px;padding:3px 2px 4px;border-radius:9px;border:1px solid transparent;background:rgba(255,236,200,.045);color:#f8e9cc;cursor:pointer;font-family:inherit;
  transition:transform .14s cubic-bezier(.2,.9,.3,1.35),background .14s,border-color .14s,box-shadow .14s}
.spg-bv7-food:hover:not(:disabled){background:rgba(255,236,200,.11);border-color:rgba(255,220,160,.35);transform:translateY(-2px);box-shadow:0 5px 10px rgba(0,0,0,.35)}
.spg-bv7-food:active:not(:disabled){transform:translateY(0) scale(.97)}
.spg-bv7-food[draggable="true"]{cursor:grab;touch-action:none}
.spg-bv7-food.is-empty{opacity:.42;filter:saturate(.45) brightness(.8)}
.spg-bv7-food.is-blocked{opacity:.56}
.spg-bv7-food.is-dragging{opacity:.55;transform:scale(.96)}
.spg-bv7-food:disabled{cursor:default}
.spg-bv7-food-art{display:inline-flex;align-items:center;justify-content:center;width:100%;height:56px}
.spg-bv7-food-art img{width:54px;height:54px;object-fit:contain;display:block;filter:drop-shadow(0 3px 4px rgba(0,0,0,.4))}
.spg-bv7-food-name{font-size:12.5px;font-weight:700;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;text-shadow:0 1px 1px rgba(20,10,4,.5)}
.spg-bv7-food-n{position:absolute;right:3px;top:3px;min-width:22px;height:20px;padding:0 4px;border-radius:10px;display:inline-flex;align-items:center;justify-content:center;font-size:11px;font-weight:800;line-height:1;font-variant-numeric:tabular-nums;background:rgba(20,10,5,.72);color:#ffe9be;border:1px solid rgba(255,220,160,.3)}
.spg-bv7-food.is-empty .spg-bv7-food-n{color:#cbb99e;background:rgba(20,10,5,.5)}
.spg-bv7-empty{position:relative;margin:6px 2px 2px;padding:9px 12px;border-radius:8px;text-align:center;pointer-events:none;
background:linear-gradient(180deg,#fff7e6,#efdcc0);border:1.5px dashed #a67b45;color:#6a4a28;font-size:12.5px;line-height:1.5;box-shadow:0 6px 14px rgba(0,0,0,.35)}
.spg-bv7-pantry.is-locked .spg-bv7-food{opacity:.42;filter:saturate(.45) brightness(.86);cursor:default}
.spg-bv7-pantry.is-locked .spg-bv7-basket{filter:brightness(.9)}
.spg-bv7-emoji{font-size:26px;line-height:1;display:inline-block}

/* 宽矮屏（856×495 等）：左右分栏，天窗压扁，食材图保持 ≥44 */
@media (min-width:720px) and (max-height:640px){
  .spg-bv7{padding:7px 14px 8px;gap:5px}
  .spg-bv7-brand{font-size:20px;padding:3px 11px 3px 15px}
  .spg-bv7-sky{height:88px}
  .spg-bv7-moon{width:36px;height:36px;right:16%;top:9%}
  .spg-bv7-pigeon{width:94px}
  .spg-bv7-say{left:calc(3% + 100px);bottom:17px;font-size:13px;padding:5px 10px 4px;max-width:min(280px,44%)}
  .spg-bv7-main{flex-direction:row;gap:12px;align-items:stretch}
  .spg-bv7-craft{flex:0 0 54%;align-self:stretch;justify-content:center}
  .spg-bv7-pantry{flex:1 1 46%;align-self:stretch;justify-content:flex-end}
  .spg-bv7-stage{padding:4px 0 4px}
  .spg-bv7-boxwrap{width:min(100%,424px);gap:2px}
  .spg-bv7-slot{height:126px}
  .spg-bv7-slot-art img{width:58px;height:58px}
  .spg-bv7-lid-tag{font-size:12.5px;padding:3px 9px}
  .spg-bv7-bow{width:58px;height:44px}
  .spg-bv7-bow i{width:26px;height:20px;top:9px}
  .spg-bv7-bow b{top:11px}
  .spg-bv7-bow u{top:23px;height:18px}
  .spg-bv7-postmark{width:76px;height:76px;right:2px;top:-16px}
  .spg-bv7-postmark b{font-size:18px}
  .spg-bv7-progress{min-height:26px;font-size:12px;padding:2px 9px}
  .spg-bv7-send{min-height:42px;font-size:17px;padding:6px 22px 7px}
  .spg-bv7-msgs{min-height:22px}
  .spg-bv7-basket{padding:6px}
  .spg-bv7-basket-in{padding:4px 5px 5px}
  .spg-bv7-grid{gap:4px;margin-top:4px}
  .spg-bv7-food{min-height:80px}
  .spg-bv7-food-art{height:54px}
  .spg-bv7-food-art img{width:52px;height:52px}
  .spg-bv7-basket-tag{left:11px;top:-8px;font-size:12.5px;padding:2px 9px}
  .spg-bv7-ticket{font-size:12px;padding:3px 8px 3px 6px}
  .spg-bv7-ticket-num{font-size:17px}
  .spg-bv7-tie{right:5%;padding:6px 11px 7px;font-size:14px}
.spg-bv7-empty{margin:4px 2px 1px;padding:7px 10px}
}

/* ───── 食堂边角的「空饭盒回执」夹：小纸袋 + 空盒 + 红「吃光啦」小章（点开才看大回执，不抢主场景） ───── */
.spg-bv7-receipt{position:absolute;left:8px;top:160px;z-index:11;width:92px;display:flex;flex-direction:column;align-items:center;gap:0;padding:7px 3px 2px;border-radius:6px;border:1.5px solid #3a2410;text-align:center;cursor:pointer;font-family:inherit;color:#4a321c;
  background:
    radial-gradient(circle at 84% 20%,rgba(170,60,40,.1) 0 14px,transparent 16px),
    repeating-linear-gradient(0deg,rgba(150,110,60,.06) 0 1px,transparent 1px 5px),
    linear-gradient(180deg,#fbf1de,#efdfc4 64%,#e3cfae);
  box-shadow:0 4px 10px rgba(20,10,4,.42),inset 0 1px 0 #fff,inset 0 0 0 2px rgba(255,255,255,.28);transform:rotate(-1.2deg)}
.spg-bv7-receipt:before{content:"";position:absolute;left:50%;top:-8px;width:30px;height:13px;margin-left:-15px;border-radius:2px 2px 4px 4px;z-index:2;
  background:linear-gradient(180deg,#c9a76f,#9b7a45);border:1.5px solid #3a2410;box-shadow:inset 0 1px 0 rgba(255,240,210,.5),0 2px 2px rgba(0,0,0,.32)}
.spg-bv7-receipt:hover{filter:brightness(1.04);transform:rotate(-1.2deg) translateY(-2px)}
.spg-bv7-receipt:active{transform:rotate(-1.2deg) translateY(0)}
.spg-bv7-receipt:after{content:"›";position:absolute;right:4px;bottom:0;font-size:15px;line-height:1;color:#9a6a36;font-weight:700}
.spg-bv7-re-mini{position:relative;flex:0 0 auto;width:46px;height:27px;border-radius:5px;border:1.5px solid #140a05;display:grid;grid-template-columns:repeat(3,1fr);gap:2px;padding:2px;
  background:linear-gradient(160deg,#7a301c,#3c160e);box-shadow:inset 0 0 0 1.5px rgba(216,174,104,.3),0 2px 3px rgba(0,0,0,.3);transform:rotate(-1.5deg)}
.spg-bv7-re-mini i{display:block;border-radius:2px;background:linear-gradient(180deg,#f1dfbd,#d9bd8c);box-shadow:inset 0 2px 3px rgba(90,55,20,.35)}
.spg-bv7-re-mini b{position:absolute;inset:0;pointer-events:none;opacity:.85;background:
  radial-gradient(circle at 24% 62%,#a76832 0 1.2px,transparent 1.8px),
  radial-gradient(circle at 42% 42%,#8f5a2c 0 1.4px,transparent 2px),
  radial-gradient(circle at 62% 60%,#9f6332 0 1.2px,transparent 1.8px),
  radial-gradient(circle at 78% 44%,#8f5a2c 0 1.2px,transparent 1.8px),
  radial-gradient(circle at 54% 78%,#b98a4a 0 1px,transparent 1.6px)}
.spg-bv7-re-seal{position:absolute;right:-10px;bottom:-9px;z-index:2;width:30px;height:30px;border-radius:50%;display:inline-flex;flex-direction:column;align-items:center;justify-content:center;
  border:1.5px solid rgba(168,52,34,.85);color:#a63422;font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:11px;line-height:1.05;font-weight:700;letter-spacing:.01em;text-align:center;
  background:rgba(255,246,230,.93);transform:rotate(9deg);box-shadow:inset 0 0 0 1.5px rgba(255,244,225,.6);font-style:normal}
.spg-bv7-re-k{display:block;margin-top:1px;font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:12px;font-weight:700;line-height:1.25;color:#4a2d12;letter-spacing:.02em;white-space:nowrap}
.spg-bv7-re-city{display:block;font-size:11.5px;font-weight:700;line-height:1.25;color:#7a5a34;white-space:nowrap;max-width:100%;overflow:hidden;text-overflow:ellipsis;padding-right:8px}

/* ───── 空饭盒回执（翻开后的实体卡片） ───── */
.spg-bv7-rv{background:
    radial-gradient(ellipse at 50% 38%,rgba(70,42,22,.34),rgba(12,7,4,.86) 72%),
    linear-gradient(180deg,rgba(24,13,7,.74),rgba(9,5,3,.93)),
    url("${CANTEEN_BG_URL}") center/cover no-repeat}
.spg-bv7-recard{position:relative;width:min(600px,100%);max-height:calc(100vh - 20px);overflow-y:auto;padding:22px 26px 18px;border-radius:5px;
  background:
    radial-gradient(circle at 88% 12%,rgba(170,60,40,.07) 0 30px,transparent 34px),
    repeating-linear-gradient(0deg,rgba(150,110,60,.055) 0 1px,transparent 1px 6px),
    linear-gradient(180deg,#fffaf0,#f5e8cf 60%,#efdec1);
  border:1px solid #b79b6e;box-shadow:0 24px 60px rgba(0,0,0,.62),inset 0 0 0 1px rgba(255,255,255,.5),inset 0 0 40px rgba(150,110,60,.08);
  transform:rotate(-.5deg);animation:bv7ReOpen .36s cubic-bezier(.2,.9,.3,1.08) both}
@keyframes bv7ReOpen{0%{opacity:0;transform:translateY(16px) rotate(-2deg) scale(.96)}100%{opacity:1;transform:rotate(-.5deg) scale(1)}}
.spg-bv7-recard:before{content:"";position:absolute;inset:7px;border:1px dashed rgba(160,120,70,.34);border-radius:3px;pointer-events:none}
.spg-bv7-recard-x{position:absolute;right:12px;top:12px;z-index:6;width:36px;height:36px;background:radial-gradient(circle at 34% 28%,#f8e8ca,#d9b27c 62%,#b07a40)}
.spg-bv7-repaper{position:relative;display:flex;flex-direction:column;gap:9px;min-width:0}
.spg-bv7-repaper-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding-right:38px}
.spg-bv7-repaper-k{font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:24px;font-weight:700;letter-spacing:.1em;line-height:1.15;color:#4a2e14}
.spg-bv7-repaper-date{font-size:11.5px;font-weight:700;color:#8a6a44;letter-spacing:.04em;white-space:nowrap}
.spg-bv7-repaper-title{font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:22px;line-height:1.2;color:#5a3a1c;letter-spacing:.03em}
.spg-bv7-repaper-title b{color:#a83922;font-weight:700}
.spg-bv7-ebox{position:relative;width:100%;padding:8px;border-radius:16px;border:2px solid #120805;
  background:linear-gradient(160deg,#7a301c 0%,#4d1c11 40%,#2b0e08 100%);
  box-shadow:0 12px 22px rgba(0,0,0,.42),inset 0 2px 0 rgba(255,190,140,.34),inset 0 -2px 0 rgba(0,0,0,.5),0 0 0 2px rgba(216,174,104,.28);transform:rotate(-.8deg)}
.spg-bv7-ebox-in{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px}
.spg-bv7-ecell{position:relative;height:104px;border-radius:9px;overflow:hidden;
  background:
    repeating-linear-gradient(92deg,rgba(150,100,55,.14) 0 1px,transparent 1px 8px),
    radial-gradient(90% 80% at 50% 42%,#f7ebd2 0%,#eddbb9 60%,#dcc08f 100%);
  box-shadow:inset 0 5px 12px rgba(84,48,16,.4),inset 0 -2px 0 rgba(255,248,224,.5),inset 0 0 0 1px rgba(120,78,32,.5)}
.spg-bv7-ecell:before{content:"";position:absolute;left:16%;top:20%;width:44%;height:36%;border-radius:50%;background:radial-gradient(ellipse at 50% 50%,rgba(150,86,38,.42),rgba(150,86,38,.14) 55%,transparent 72%);filter:blur(1px);transform:rotate(-14deg)}
.spg-bv7-ecell:nth-child(2):before{left:38%;top:44%;width:36%;height:26%;background:radial-gradient(ellipse at 50% 50%,rgba(120,70,30,.3),transparent 70%)}
.spg-bv7-ecell:nth-child(3):before{left:22%;top:48%;width:40%;height:30%;background:radial-gradient(ellipse at 50% 50%,rgba(160,96,44,.34),transparent 72%)}
.spg-bv7-ecell-crumbs{position:absolute;inset:0;pointer-events:none;opacity:.94;background:
  radial-gradient(circle at 24% 62%,#ab7438 0 1.6px,transparent 2.2px),
  radial-gradient(circle at 38% 40%,#8f5a2c 0 1.9px,transparent 2.6px),
  radial-gradient(circle at 58% 56%,#b98243 0 1.5px,transparent 2.2px),
  radial-gradient(circle at 70% 34%,#9d6632 0 1.7px,transparent 2.4px),
  radial-gradient(circle at 48% 72%,#b8864a 0 1.3px,transparent 2px),
  radial-gradient(circle at 80% 68%,#8f5a2c 0 1.5px,transparent 2.2px),
  radial-gradient(circle at 16% 34%,#b8864a 0 1.2px,transparent 1.8px),
  radial-gradient(circle at 64% 82%,#9d6632 0 1.2px,transparent 1.8px)}
.spg-bv7-ecell:nth-child(2) .spg-bv7-ecell-crumbs{background:
  radial-gradient(circle at 30% 54%,#ab7438 0 1.5px,transparent 2.2px),
  radial-gradient(circle at 54% 38%,#8f5a2c 0 1.6px,transparent 2.3px),
  radial-gradient(circle at 66% 66%,#b98243 0 1.8px,transparent 2.5px),
  radial-gradient(circle at 42% 74%,#9d6632 0 1.2px,transparent 1.8px),
  radial-gradient(circle at 80% 30%,#b8864a 0 1.3px,transparent 1.9px),
  radial-gradient(circle at 18% 30%,#9d6632 0 1.2px,transparent 1.8px)}
.spg-bv7-ecell:nth-child(3) .spg-bv7-ecell-crumbs{background:
  radial-gradient(circle at 26% 44%,#ab7438 0 1.6px,transparent 2.2px),
  radial-gradient(circle at 46% 64%,#8f5a2c 0 1.8px,transparent 2.4px),
  radial-gradient(circle at 68% 40%,#b98243 0 1.4px,transparent 2px),
  radial-gradient(circle at 76% 70%,#9d6632 0 1.6px,transparent 2.2px),
  radial-gradient(circle at 36% 26%,#b8864a 0 1.2px,transparent 1.8px),
  radial-gradient(circle at 56% 82%,#8f5a2c 0 1.4px,transparent 2px)}
.spg-bv7-ecell-tag{position:absolute;left:50%;top:10px;transform:translateX(-50%) rotate(-3deg);padding:2px 8px 3px;border-radius:3px;white-space:nowrap;z-index:2;
  background:linear-gradient(180deg,#fff7e4,#eeddbd);border:1px dashed rgba(150,100,55,.6);color:#7a4a25;font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:12.5px;font-weight:700;letter-spacing:.06em;box-shadow:0 2px 4px rgba(60,30,10,.22)}
.spg-bv7-ecell:nth-child(2) .spg-bv7-ecell-tag{transform:translateX(-50%) rotate(2deg)}
.spg-bv7-echop{position:absolute;z-index:2;height:5px;border-radius:3px;background:linear-gradient(180deg,#d9b278,#9c6b38);box-shadow:0 1px 2px rgba(0,0,0,.4);pointer-events:none}
.spg-bv7-echop.c1{left:10%;right:24%;bottom:8%;transform:rotate(-7deg)}
.spg-bv7-echop.c2{left:24%;right:8%;bottom:2%;transform:rotate(-3deg);opacity:.9;background:linear-gradient(180deg,#c9a168,#84582c)}
.spg-bv7-esmear{position:absolute;right:5%;bottom:4%;width:60px;height:34px;border-radius:50%;background:radial-gradient(ellipse at 50% 50%,rgba(250,240,220,.32),transparent 70%);filter:blur(1px);pointer-events:none}
.spg-bv7-refoods{display:flex;align-items:center;flex-wrap:wrap;gap:6px 8px}
.spg-bv7-rechip{display:inline-flex;align-items:center;gap:4px;padding:3px 9px 4px;border-radius:999px;border:1px solid rgba(125,90,50,.42);background:rgba(255,252,242,.7);color:#5a3d20;font-size:12.5px;font-weight:700;line-height:1.3;box-shadow:0 1px 0 #fff}
.spg-bv7-rechip b{color:#a63a22;font-weight:800}
.spg-bv7-rechip i{width:6px;height:6px;border-radius:50%;background:#7e9b5b;box-shadow:0 0 0 1px rgba(60,80,35,.25)}
.spg-bv7-refoot{display:flex;align-items:center;justify-content:space-between;gap:12px;padding-top:4px;border-top:1px dashed rgba(160,120,70,.42)}
.spg-bv7-reback{font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:14px;color:#6a4c2c;letter-spacing:.02em}
.spg-bv7-reseal{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:66px;height:66px;border-radius:50%;border:2.5px solid rgba(168,52,34,.8);color:#a63422;font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:19px;font-weight:700;letter-spacing:.04em;transform:rotate(8deg);background:radial-gradient(circle,rgba(255,244,225,.35),rgba(255,244,225,.06));box-shadow:inset 0 0 0 3px rgba(255,244,225,.35),inset 0 0 0 5px rgba(168,52,34,.32)}
@media (max-height:640px){
  .spg-bv7-recard{padding:16px 22px 14px}
  .spg-bv7-repaper-k{font-size:21px}
  .spg-bv7-repaper-title{font-size:19px}
  .spg-bv7-ecell{height:76px}
  .spg-bv7-ecell-tag{bottom:7px;font-size:12px;padding:1px 7px 2px}
  .spg-bv7-reseal{width:54px;height:54px;font-size:16px}
  .spg-bv7-reback{font-size:12.5px}
}

/* 减少动态：不动、不飞、直接落定（也覆盖 JS 时间线：读 matchMedia 直进已寄出） */
@media (prefers-reduced-motion: reduce){
  .spg-bv7-veil,.spg-bv7,.spg-bv7 *{animation:none!important;transition:none!important}
  .spg-bv7-pigeon,.spg-bv7-steam i{animation:none!important}
  .spg-bv7.is-closing .spg-bv7-lid,.spg-bv7.is-tie .spg-bv7-lid,.spg-bv7.is-flying .spg-bv7-lid,.spg-bv7.is-sent .spg-bv7-lid{opacity:1;transform:none}
  .spg-bv7.is-sent .spg-bv7-postmark{opacity:.96;transform:rotate(13deg)}
  .spg-bv7.is-tie .spg-bv7-bow,.spg-bv7.is-flying .spg-bv7-bow,.spg-bv7.is-sent .spg-bv7-bow{opacity:1;transform:translate(-50%,-50%) rotate(-4deg) scale(1)}
  .spg-bv7.is-sent .spg-bv7-pigeon{display:none}
  .spg-bv7-steam{display:none}
}
`;

    /* ───────────── V7 便当：小工具 ───────────── */

    const BV7_TIMING = { close: 420, tieAuto: 2600, fly: 950, reduce: 40 };
const BV7_MUTE_KEY = 'sharkpig-games:bento-v7-mute';
const BV7_RECEIPT_SEEN_KEY = 'sharkpig-games:bento-receipt-seen-v1';

    function bv7GainOf(item) {
      const v = { common: 22, rare: 30, epic: 38, legendary: 48 }[(item && item.rarity) || 'common'] || 22;
      return (item && item.kind === 'drink') ? { food: 2, water: v } : { food: v, water: 3 };
    }

    function bv7Food(key, size, emoji) {
      const px = size || 54;
      try { if (typeof foodImg === 'function') return foodImg(key, px, emoji || '🍱'); } catch (err) { /* ignore */ }
      return h('span', { className: 'spg-bv7-emoji', 'aria-hidden': 'true' }, emoji || '🍱');
    }

    function bv7Reduced() {
      try {
        return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
          && !!window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      } catch (err) { return false; }
    }

    function bv7Wait(ms) {
      return new Promise((resolve) => {
        try { setTimeout(resolve, Math.max(0, Number(ms) || 0)); } catch (err) { resolve(); }
      });
    }

    function bv7ReadMute() {
      try {
        if (typeof window === 'undefined' || !window.localStorage) return false;
        return window.localStorage.getItem(BV7_MUTE_KEY) === '1';
      } catch (err) { return false; }
    }

function bv7WriteMute(v) {
      try {
        if (typeof window === 'undefined' || !window.localStorage) return;
        window.localStorage.setItem(BV7_MUTE_KEY, v ? '1' : '0');
      } catch (err) { /* ignore */ }
}

/** 回执指纹：同一趟、同一次归来才视为同一份；新回执换 sig，会重新提示。 */
function bv7ReceiptSig(receipt) {
  if (!receipt || typeof receipt !== 'object') return '';
  return String(receipt.tripId || '') + '|' + String(receipt.returnedAt || 0);
}

function bv7ReadReceiptSeen() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return '';
    return String(window.localStorage.getItem(BV7_RECEIPT_SEEN_KEY) || '');
  } catch (err) { return ''; }
}

function bv7WriteReceiptSeen(sig) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(BV7_RECEIPT_SEEN_KEY, String(sig || ''));
  } catch (err) { /* ignore */ }
}

// 便当音效合成器：落盒/取出/合盖/丝带/咕咕/振翅/飞远/邮戳/回执/出错；可静音；无 AudioContext 静默降级。
    let bv7Ac = null;
    function bv7Sfx(kind, muted) {
      if (muted) return;
      try {
        if (typeof window === 'undefined') return;
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        if (!bv7Ac || bv7Ac.state === 'closed') bv7Ac = new AC();
        const ac = bv7Ac;
        if (ac.state === 'suspended' && typeof ac.resume === 'function') {
          try { const p = ac.resume(); if (p && typeof p.catch === 'function') p.catch(function () {}); } catch (err) { /* ignore */ }
        }
        if (typeof ac.createOscillator !== 'function' || typeof ac.createGain !== 'function') return;
        const base = (typeof ac.currentTime === 'number' ? ac.currentTime : 0) + 0.005;
        const tone = (freq, dur, vol, type, slideTo, delay) => {
          try {
            const osc = ac.createOscillator();
            const g = ac.createGain();
            osc.type = type || 'sine';
            const t = base + (delay || 0);
            osc.frequency.setValueAtTime(freq, t);
            if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t + dur);
            g.gain.setValueAtTime(0.0001, t);
            g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + 0.012);
            g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
            osc.connect(g);
            g.connect(ac.destination);
            osc.start(t);
            osc.stop(t + dur + 0.03);
          } catch (err) { /* ignore */ }
        };
        if (kind === 'pick') { tone(210, 0.12, 0.14, 'triangle', 95); tone(760, 0.05, 0.028, 'sine', 520, 0.01); }
        else if (kind === 'remove') { tone(300, 0.09, 0.055, 'sine', 420); }
        else if (kind === 'close') { tone(150, 0.16, 0.13, 'triangle', 70); tone(420, 0.08, 0.035, 'square', 260, 0.1); }
        else if (kind === 'tie') { tone(520, 0.16, 0.045, 'sine', 900); tone(300, 0.2, 0.045, 'triangle', 180, 0.05); }
        else if (kind === 'gugu') { tone(340, 0.1, 0.055, 'sine', 300); tone(300, 0.12, 0.05, 'sine', 250, 0.14); }
        else if (kind === 'fly') { tone(240, 0.5, 0.06, 'triangle', 760); tone(680, 0.25, 0.03, 'sine', 920, 0.22); tone(180, 0.3, 0.045, 'triangle', 90, 0.55); }
        else if (kind === 'stamp') { tone(118, 0.26, 0.18, 'sine', 52); tone(900, 0.03, 0.035, 'square', 240, 0.005); }
        else if (kind === 'fail') { tone(210, 0.2, 0.07, 'sine', 170); tone(170, 0.24, 0.06, 'sine', 130, 0.18); }
        else if (kind === 'open') { tone(660, 0.14, 0.035, 'sine', 880); }
        else if (kind === 'receipt') { tone(520, 0.12, 0.04, 'sine', 700); tone(780, 0.18, 0.035, 'sine', 980, 0.12); }
      } catch (err) { /* 无 AudioContext / 被策略拦：静默降级 */ }
    }

    /* 鸽邮差：戴邮差帽、背信袋、揣着一封没说城名的信（SVG 手绘） */
    function BentoV7Pigeon() {
      return h('svg', { viewBox: '0 0 232 190', width: '100%', 'aria-hidden': 'true', focusable: 'false' },
        h('defs', null,
          h('linearGradient', { id: 'bv7pBody', x1: '0', y1: '0', x2: '0', y2: '1' },
            h('stop', { offset: '0', stopColor: '#f5f0e6' }),
            h('stop', { offset: '.55', stopColor: '#d8d1c4' }),
            h('stop', { offset: '1', stopColor: '#a39b8f' })),
          h('linearGradient', { id: 'bv7pWing', x1: '0', y1: '0', x2: '.6', y2: '1' },
            h('stop', { offset: '0', stopColor: '#8c9aa8' }),
            h('stop', { offset: '.6', stopColor: '#627382' }),
            h('stop', { offset: '1', stopColor: '#4b5b6a' })),
          h('linearGradient', { id: 'bv7pNeck', x1: '0', y1: '0', x2: '1', y2: '1' },
            h('stop', { offset: '0', stopColor: '#7fa6a0' }),
            h('stop', { offset: '.55', stopColor: '#6e8aa8' }),
            h('stop', { offset: '1', stopColor: '#7b6a9a' }))),
        h('ellipse', { cx: 118, cy: 177, rx: 74, ry: 8, fill: 'rgba(0,0,0,.26)' }),
        h('path', { d: 'M84 138 C58 142 28 150 8 162 C20 172 52 170 90 158 Z', fill: '#5c6875' }),
        h('path', { d: 'M92 128 C66 130 36 138 14 148 C26 156 58 154 96 144 Z', fill: '#7d8895' }),
        h('g', { stroke: '#cc7a44', strokeWidth: 5, strokeLinecap: 'round', fill: 'none' },
          h('path', { d: 'M112 158 L108 176 M108 176 L98 182 M108 176 L117 183' }),
          h('path', { d: 'M146 158 L147 176 M147 176 L138 182 M147 176 L157 183' })),
        h('path', { d: 'M36 122 C36 86 68 60 112 60 C152 60 180 84 180 118 C180 146 152 164 114 164 C74 164 36 150 36 122 Z', fill: 'url(#bv7pBody)', stroke: '#6d675d', strokeWidth: 1.6 }),
        h('path', { d: 'M58 108 C84 86 126 82 160 106 C158 132 128 150 96 148 C72 144 54 130 58 108 Z', fill: 'url(#bv7pWing)', stroke: '#44525f', strokeWidth: 1.6 }),
        h('path', { d: 'M86 116 C102 108 122 106 140 110 M86 126 C102 120 122 118 142 122 M90 136 C104 132 120 130 134 132', fill: 'none', stroke: '#3d4b57', strokeWidth: 1.5, strokeLinecap: 'round', opacity: '.65' }),
        h('path', { d: 'M136 74 C148 84 160 88 170 90 C170 100 162 108 152 112 C144 100 136 88 136 74 Z', fill: 'url(#bv7pNeck)', opacity: '.85' }),
        h('circle', { cx: 168, cy: 64, r: 29, fill: 'url(#bv7pBody)', stroke: '#6d675d', strokeWidth: 1.6 }),
        h('path', { d: 'M195 64 L222 71 L196 78 Z', fill: '#e7a65e', stroke: '#b87436', strokeWidth: 1.3, strokeLinejoin: 'round' }),
        h('path', { d: 'M196 73 L211 74 L196 80 Z', fill: '#c58448' }),
        h('ellipse', { cx: 196, cy: 62, rx: 7, ry: 4.5, fill: '#f6ead8' }),
        h('circle', { cx: 180, cy: 56, r: 5.6, fill: '#2a2018' }),
        h('circle', { cx: 182, cy: 54, r: 1.9, fill: '#fff' }),
        h('circle', { cx: 172, cy: 69, r: 6, fill: '#eaa28e', opacity: '.4' }),
        h('path', { d: 'M141 48 C145 24 174 14 192 27 C200 33 204 41 204 49 L197 53 C184 41 162 40 150 49 Z', fill: '#a53a2b', stroke: '#6f2219', strokeWidth: 1.5 }),
        h('path', { d: 'M190 47 C206 45 220 51 229 60 C219 64 204 63 191 59 Z', fill: '#8f2f23', stroke: '#6f2219', strokeWidth: 1.2 }),
        h('path', { d: 'M147 44 C160 37 180 36 198 48', fill: 'none', stroke: '#6f2219', strokeWidth: 1.2, opacity: '.7' }),
        h('circle', { cx: 165, cy: 36, r: 3.8, fill: '#f0cc7d', stroke: '#8c6523', strokeWidth: 1 }),
        h('path', { d: 'M148 94 C158 101 172 103 185 99 C180 109 164 111 152 106 Z', fill: '#b8492f', stroke: '#7f2c18', strokeWidth: 1 }),
        h('path', { d: 'M142 88 C132 104 118 124 106 140', fill: 'none', stroke: '#6b4427', strokeWidth: 6, strokeLinecap: 'round' }),
        h('path', { d: 'M142 88 C132 104 118 124 106 140', fill: 'none', stroke: '#b57c48', strokeWidth: 1.6, strokeLinecap: 'round', strokeDasharray: '2 6' }),
        h('path', { d: 'M98 118 L122 108 L128 130 L106 142 Z', fill: '#fbf1dc', stroke: '#a88a5c', strokeWidth: 1.2 }),
        h('path', { d: 'M98 118 L112 123 L122 108 M112 123 L128 130', fill: 'none', stroke: '#b99b6b', strokeWidth: 1 }),
        h('circle', { cx: 121, cy: 121, r: 3.4, fill: '#b8492f' }),
        h('rect', { x: 56, y: 118, width: 54, height: 44, rx: 11, fill: '#8d5a33', stroke: '#5a351b', strokeWidth: 1.6 }),
        h('path', { d: 'M56 128 C64 140 102 140 110 128 L110 121 C100 112 66 112 56 121 Z', fill: '#a56f43', stroke: '#5a351b', strokeWidth: 1.3 }),
        h('rect', { x: 73, y: 130, width: 14, height: 11, rx: 2.5, fill: '#f0cd7c', stroke: '#8c6523', strokeWidth: 1 }),
        h('circle', { cx: 80, cy: 135.5, r: 1.5, fill: '#8c6523' }),
      );
    }

    /* 喇叭（声音开关）：不用铃铛，免得读成通知/提醒 */
    function BentoV7SoundIcon(props) {
      const muted = !!(props && props.muted);
      return h('svg', { viewBox: '0 0 24 24', width: 17, height: 17, fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
        h('path', { d: 'M4 9.5h3.2L11.5 6v12l-4.3-3.5H4z', fill: 'currentColor', stroke: 'none' }),
        muted
          ? h('path', { d: 'M15.3 9.2l5.2 5.6M20.5 9.2l-5.2 5.6' })
          : [h('path', { key: 'w1', d: 'M14.7 9.2a4 4 0 0 1 0 5.6' }), h('path', { key: 'w2', d: 'M17.5 6.6a8 8 0 0 1 0 10.8' })],
      );
    }

    /* 窗外远景：屋顶剪影 + 几扇暖窗 + 一盏邮灯（不写任何城名，不剧透） */
    function BentoV7Skyline() {
      return h('svg', { className: 'spg-bv7-town', viewBox: '0 0 800 90', preserveAspectRatio: 'none', 'aria-hidden': 'true', focusable: 'false' },
        h('path', { d: 'M0 90 V72 C60 56 120 62 180 70 C240 78 300 60 380 66 C470 72 540 52 620 62 C700 70 750 56 800 64 V90 Z', fill: '#1a2a40', opacity: '.85' }),
        h('path', { d: 'M292 90 V64 H316 V52 L336 38 L356 52 V64 H374 V48 H398 V64 H412 V74 H436 V58 L456 42 L476 58 V74 H506 V54 H534 V74 H548 V60 H580 V46 L598 34 L616 46 V60 H646 V74 H670 V56 H702 V68 H722 V50 L742 36 L762 50 V68 H792 V90 Z', fill: '#111c2c' }),
        h('path', { d: 'M346 90 V78 H378 V72 H408 V80 H438 V74 H470 V82 H512 V74 H552 V82 H600 V74 H648 V84 H698 V76 H752 V84 H800 V90 Z', fill: '#0b1320' }),
        h('g', { fill: '#f2c678', opacity: '.82' },
          h('rect', { x: 326, y: 56, width: 6, height: 7, rx: 1 }),
          h('rect', { x: 340, y: 56, width: 6, height: 7, rx: 1, opacity: '.5' }),
          h('rect', { x: 382, y: 53, width: 5, height: 6, rx: 1 }),
          h('rect', { x: 450, y: 49, width: 6, height: 7, rx: 1 }),
          h('rect', { x: 462, y: 49, width: 6, height: 7, rx: 1, opacity: '.55' }),
          h('rect', { x: 518, y: 60, width: 5, height: 6, rx: 1 }),
          h('rect', { x: 592, y: 43, width: 6, height: 7, rx: 1 }),
          h('rect', { x: 736, y: 43, width: 6, height: 7, rx: 1, opacity: '.7' }),
          h('rect', { x: 678, y: 60, width: 5, height: 6, rx: 1 }),
          h('rect', { x: 558, y: 64, width: 5, height: 6, rx: 1, opacity: '.6' }),
        ),
        h('circle', { cx: 770, cy: 73, r: 14, fill: 'rgba(246,196,110,.22)' }),
        h('rect', { x: 768, y: 69, width: 4, height: 14, rx: 1, fill: '#e9b45e', opacity: '.9' }),
        h('rect', { x: 766, y: 67, width: 8, height: 3, rx: 1.5, fill: '#2a1a0e' }),
      );
    }

    /* 金色小锁：已寄出后的木牌按钮上，表明这一趟锁好了 */
    function BentoV7LockIcon() {
      return h('svg', { viewBox: '0 0 24 24', width: 16, height: 16, fill: 'currentColor', 'aria-hidden': 'true', className: 'spg-bv7-lock' },
        h('path', { d: 'M12 2.5a5 5 0 0 0-5 5V10H5.5A2.5 2.5 0 0 0 3 12.5v7A2.5 2.5 0 0 0 5.5 22h13a2.5 2.5 0 0 0 2.5-2.5v-7A2.5 2.5 0 0 0 18.5 10H17V7.5a5 5 0 0 0-5-5Zm-3 5a3 3 0 0 1 6 0V10H9V7.5Zm3 6.3a2 2 0 0 1 1 3.73V19h-2v-1.47a2 2 0 0 1 1-3.73Z' }),
      );
    }

    /* ───────────── V7 便当：主体 ───────────── */

    function BentoV7(props) {
      const p = props || {};
      const st = p.st || {};
      const c = st.canteen || {};
      const cat = st.catalog || {};
      const inv = st.inventory || {};
      const sl = st.secondLife || {};
      const away = p.away != null ? !!p.away : (sl.status === 'away');
      const actFn = typeof p.act === 'function' ? p.act : null;
      const trip = sl.trip || {};
      const tripId = String(trip.startedAt != null ? trip.startedAt : (sl.awaySince != null ? sl.awaySince : (sl.startedAt != null ? sl.startedAt : '')));
      const timing = Object.assign({}, BV7_TIMING, (p.timing && typeof p.timing === 'object') ? p.timing : {});

      const [open, setOpen] = React.useState(false);
      const [slots, setSlots] = React.useState([null, null, null]);
      const [busy, setBusy] = React.useState(false);
      const [stage, setStage] = React.useState('pack');
      const [note, setNote] = React.useState('');
      const [sentLocal, setSentLocal] = React.useState(null);
      const [receiptOpen, setReceiptOpen] = React.useState(false);
      const [muted, setMuted] = React.useState(function () { return bv7ReadMute(); });
      const [dragKey, setDragKey] = React.useState('');
      const [overSlot, setOverSlot] = React.useState(-1);
      const [popSlot, setPopSlot] = React.useState(-1);
      const [shake, setShake] = React.useState(false);
      const busyRef = React.useRef(false);
      const stepRef = React.useRef('pack');
      const mutedRef = React.useRef(muted);
      const dragRef = React.useRef('');
      const tripRef = React.useRef(tripId);
      const popTimer = React.useRef(null);
      const shakeTimer = React.useRef(null);
      const tieRef = React.useRef(null);
      mutedRef.current = muted;

      const remoteBento = c.bento && typeof c.bento === 'object' ? c.bento : null;
      const remoteSent = !!(remoteBento && Array.isArray(remoteBento.keys) && remoteBento.keys.length
        && (remoteBento.tripId == null || String(remoteBento.tripId) === tripId));
      const localSent = !!(sentLocal && sentLocal.tripId === tripId && Array.isArray(sentLocal.keys) && sentLocal.keys.length);
      const sent = remoteSent || localSent;
      const sentKeys = localSent ? sentLocal.keys : (remoteSent ? remoteBento.keys : []);
      const receipt = c.bentoReceipt && typeof c.bentoReceipt === 'object' ? c.bentoReceipt : null;
      const receiptSig = bv7ReceiptSig(receipt);
      const [receiptSeenSig, setReceiptSeenSig] = React.useState(() => bv7ReadReceiptSeen());
      const receiptDismissed = !!receiptSig && receiptSeenSig === receiptSig;
      const overlayOpen = !!p.overlayOpen;   // 转盘/详情/图鉴/委托打开时，回执夹让位、不抢点击
      const showBox = open && away;
      // 已寄出（本地/远端）但动画还在走时，按 stage 显示「系丝带 / 飞走 / 邮戳」；其余 sent 情况直接落定。
      const viewStage = (sent && (stage === 'pack' || stage === 'closing')) ? 'sent' : stage;
      const activeKeys = (sent ? sentKeys : slots.filter(Boolean)).filter((k) => typeof k === 'string' && k);
      const count = activeKeys.length;
      const totalFood = activeKeys.reduce((n, k) => n + bv7GainOf(cat[k] || {}).food, 0);
      const totalWater = activeKeys.reduce((n, k) => n + bv7GainOf(cat[k] || {}).water, 0);
      const locked = busy || sent;

      const nameOf = (k) => ((cat[k] && cat[k].name) || k);
      // sent 之后 activeKeys 只是「已寄内容回显」，服务端 /bento 已经扣过 inv；
      // 只有尚未寄出的 slots 才需要从库存里扣，否则会把库存二次扣成 0 → 误报空篮。
      const packedKeys = sent ? [] : slots.filter(Boolean);
      const leftOf = (k) => Math.max(0, (Number(inv[k]) || 0) - packedKeys.filter((x) => x === k).length);
      const allKeys = Object.keys(cat || {});
      const anyStock = allKeys.some((k) => leftOf(k) > 0);
      const full = count >= 3;

      // ── 回执数据（缺字段安全：foodNames 空用 keys；城名空写「远方」） ──
      const receiptNames = (() => {
        if (!receipt) return [];
        const src = (Array.isArray(receipt.foodNames) && receipt.foodNames.length)
          ? receipt.foodNames
          : (Array.isArray(receipt.keys) ? receipt.keys.map((k) => nameOf(k)) : []);
        return src.filter((x) => typeof x === 'string' && x).slice(0, 12);
      })();
      const receiptGroups = (() => {
        const out = [];
        const seen = {};
        receiptNames.forEach((n) => {
          if (seen[n] == null) { seen[n] = out.length; out.push({ name: n, n: 1 }); }
          else out[seen[n]].n += 1;
        });
        return out;
      })();
      const receiptCity = receipt ? (String(receipt.cityName || '').trim() || '远方') : '';
      const receiptGroupText = receiptGroups.map((g) => g.name + (g.n > 1 ? ' ×' + g.n : '')).join('、');
      const receiptDate = (() => {
        if (!receipt) return '';
        try {
          const t = Number(receipt.returnedAt);
          if (!Number.isFinite(t) || t <= 0) return '';
          const d = new Date(t);
          if (isNaN(d.getTime())) return '';
          return (d.getMonth() + 1) + '月' + d.getDate() + '日';
        } catch (err) { return ''; }
      })();

      // ── 清理 ──
      React.useEffect(() => {
        if (!away && open) { setOpen(false); setNote(''); }
      }, [away, open]);

      React.useEffect(() => {
        if (tripRef.current === tripId) return;
        tripRef.current = tripId;
        busyRef.current = false;
        stepRef.current = 'pack';
        setSlots([null, null, null]);
        setSentLocal(null);
        setStage('pack');
        setBusy(false);
        setNote('');
        setOpen(false);
        setOverSlot(-1);
        setDragKey('');
      }, [tripId]);

      React.useEffect(() => {
        if ((!receipt || away) && receiptOpen) setReceiptOpen(false);
      }, [!!receipt, receiptOpen, away]);

      React.useEffect(() => {
        if (overlayOpen && receiptOpen) setReceiptOpen(false);
      }, [overlayOpen, receiptOpen]);

      React.useEffect(() => {
        if (!open && !receiptOpen) return undefined;
        if (typeof document === 'undefined' || !document.addEventListener) return undefined;
        const onKey = (ev) => {
          if (!ev || (ev.key !== 'Escape' && ev.key !== 'Esc' && ev.keyCode !== 27)) return;
          if (busyRef.current) return;
          if (open) { setOpen(false); setNote(''); }
          if (receiptOpen) closeReceipt();
        };
        document.addEventListener('keydown', onKey);
        return () => { try { document.removeEventListener('keydown', onKey); } catch (err) { /* ignore */ } };
      }, [open, receiptOpen]);

      React.useEffect(() => () => {
        try { if (popTimer.current) clearTimeout(popTimer.current); } catch (err) { /* ignore */ }
        try { if (shakeTimer.current) clearTimeout(shakeTimer.current); } catch (err) { /* ignore */ }
      }, []);

      // 系丝带：可以点/回车立即系紧；超时自动系好（不卡人、无惩罚）。
      React.useEffect(() => {
        if (viewStage !== 'tie') return undefined;
        let done = false;
        const t = setTimeout(() => {
          if (done) return;
          done = true;
          try { finishTie(); } catch (err) { /* ignore */ }
        }, Math.max(10, Number(timing.tieAuto) || 10));
        return () => { done = true; try { clearTimeout(t); } catch (err) { /* ignore */ } };
      }, [viewStage, tripId]);

      // 系丝带时把焦点送到丝带签上，回车/空格可直接系好。
      React.useEffect(() => {
        if (viewStage !== 'tie') return;
        try { if (tieRef.current && typeof tieRef.current.focus === 'function') tieRef.current.focus(); } catch (err) { /* ignore */ }
      }, [viewStage]);

      if (!away && !receipt && !showBox && !receiptOpen) return null;

      function setStep(s) { stepRef.current = s; setStage(s); }

      function bumpPop(i) {
        setPopSlot(i);
        try {
          if (popTimer.current) clearTimeout(popTimer.current);
          popTimer.current = setTimeout(() => { try { setPopSlot(-1); } catch (err) { /* ignore */ } }, 620);
        } catch (err) { /* ignore */ }
      }

      function doShake() {
        setShake(true);
        try {
          if (shakeTimer.current) clearTimeout(shakeTimer.current);
          shakeTimer.current = setTimeout(() => { try { setShake(false); } catch (err) { /* ignore */ } }, 460);
        } catch (err) { /* ignore */ }
      }

      function toggleMute() {
        const next = !muted;
        setMuted(next);
        bv7WriteMute(next);
        if (!next) bv7Sfx('open', false);
      }

      function closeBox() {
        if (busyRef.current) return;
        setOpen(false);
        setNote('');
      }

      function openBox() {
        setNote('');
        setReceiptOpen(false);
        setOpen(true);
      }

      function openReceipt() {
        setReceiptOpen(true);
        bv7Sfx('receipt', mutedRef.current);
      }

      function closeReceipt() {
        setReceiptOpen(false);
        // 用户点「把回执收好」/×/背景/Esc 后就算看过：同一份回执不再在食堂边角反复提示。
        // 只记本机指纹（不影响 canteen.bentoReceipt 存档，也不影响日记的便当事实）；
        // 新回执（新 tripId/returnedAt）会自动重新出现。
        if (receiptSig) {
          try { setReceiptSeenSig(receiptSig); } catch (err) { /* ignore */ }
          bv7WriteReceiptSeen(receiptSig);
        }
      }

      function addKey(k) {
        if (busyRef.current || sent || viewStage !== 'pack') return;
        if (slots.filter(Boolean).length >= 3) {
          setNote('三格满啦，先拿掉一格再装。');
          doShake();
          bv7Sfx('gugu', mutedRef.current);
          return;
        }
        const left = (Number(inv[k]) || 0) - slots.filter((x) => x === k).length;
        if (left <= 0) {
          setNote('背包里的「' + nameOf(k) + '」不够了，换一样吧。');
          bv7Sfx('fail', mutedRef.current);
          return;
        }
        const before = slots.slice();
        const idx = before.indexOf(null);
        if (idx < 0) {
          setNote('三格满啦，先拿掉一格再装。');
          doShake();
          bv7Sfx('gugu', mutedRef.current);
          return;
        }
        before[idx] = k;
        setSlots(before);
        setNote('');
        bumpPop(idx);
        bv7Sfx('pick', mutedRef.current);
      }

      function dropOnSlot(k, i) {
        if (!k || busyRef.current || sent || viewStage !== 'pack') return;
        if (i < 0 || i > 2) return;
        if (slots[i] === k) { setNote('这一格已经是「' + nameOf(k) + '」啦。'); return; }
        const otherUsed = slots.filter((x, j) => j !== i && x === k).length;
        if ((Number(inv[k]) || 0) - otherUsed <= 0) {
          setNote('背包里的「' + nameOf(k) + '」不够了，换一样吧。');
          bv7Sfx('fail', mutedRef.current);
          return;
        }
        const next = slots.slice();
        next[i] = k;
        setSlots(next);
        setNote('');
        bumpPop(i);
        bv7Sfx('pick', mutedRef.current);
      }

      function removeAt(i) {
        if (busyRef.current || sent || viewStage !== 'pack') return;
        if (!slots[i]) return;
        const next = slots.slice();
        next[i] = null;
        setSlots(next);
        setNote('');
        setOverSlot(-1);
        bv7Sfx('remove', mutedRef.current);
      }

      function startDrag(ev, k) {
        if (locked || leftOf(k) <= 0) {
          try { if (ev && ev.preventDefault) ev.preventDefault(); } catch (err) { /* ignore */ }
          return;
        }
        dragRef.current = k;
        setDragKey(k);
        try {
          if (ev && ev.dataTransfer) {
            ev.dataTransfer.effectAllowed = 'copy';
            try { ev.dataTransfer.setData('text/plain', k); } catch (err) { /* ignore */ }
          }
        } catch (err) { /* ignore */ }
      }

      function endDrag() {
        dragRef.current = '';
        setDragKey('');
        setOverSlot(-1);
      }

      function dragOverSlot(ev, i) {
        if (locked) return;
        try { if (ev && ev.preventDefault) ev.preventDefault(); } catch (err) { /* ignore */ }
        try { if (ev && ev.dataTransfer) ev.dataTransfer.dropEffect = 'copy'; } catch (err) { /* ignore */ }
        if (overSlot !== i) setOverSlot(i);
      }

      function dropAt(ev, i) {
        try { if (ev && ev.preventDefault) ev.preventDefault(); } catch (err) { /* ignore */ }
        let k = dragRef.current || dragKey;
        try { if (!k && ev && ev.dataTransfer && ev.dataTransfer.getData) k = ev.dataTransfer.getData('text/plain') || ''; } catch (err) { /* ignore */ }
        dragRef.current = '';
        setDragKey('');
        setOverSlot(-1);
        dropOnSlot(k, i);
      }

      async function finishTie() {
        if (stepRef.current !== 'tie') return;
        stepRef.current = 'flying';
        setStage('flying');
        bv7Sfx('tie', mutedRef.current);
        bv7Sfx('fly', mutedRef.current);
        await bv7Wait((typeof timing.fly === 'number' ? timing.fly : BV7_TIMING.fly));
        if (stepRef.current !== 'flying') return;
        stepRef.current = 'sent';
        setStage('sent');
        busyRef.current = false;
        setBusy(false);
        bv7Sfx('stamp', mutedRef.current);
      }

      async function send() {
        if (busyRef.current) return;
        if (!away) { setNote('它已经回来了，这一份不用寄啦。'); return; }
        if (sent) { setNote('这一趟已经寄过一份了，等它回来吧。'); return; }
        const pickedNow = slots.filter(Boolean).slice();
        if (!pickedNow.length) { setNote('先往便当盒里装一样食物，再交给鸽子。'); return; }
        if (!actFn) { setNote('鸽子还没来，等一下再试。'); return; }
        busyRef.current = true;
        setBusy(true);
        setNote('');
        setStep('closing');
        bv7Sfx('close', mutedRef.current);
        const t0 = Date.now();
        let res = null;
        try { res = await actFn('/bento', { keys: pickedNow }); } catch (err) { res = null; }
        const reducedNow = bv7Reduced();
        const minClose = reducedNow ? 60 : Math.max(0, Number(timing.close) || 0);
        const spent = Date.now() - t0;
        if (spent < minClose) await bv7Wait(minClose - spent);
        if (res && res.ok !== false) {
          const keys = pickedNow.slice();
          setSentLocal({ tripId: tripId, keys: keys });
          setSlots([null, null, null]);
          if (reducedNow) {
            stepRef.current = 'sent';
            setStage('sent');
            busyRef.current = false;
            setBusy(false);
            bv7Sfx('stamp', mutedRef.current);
            return;
          }
          // 合盖 / 布包已盖好（is-closing 的盖布动画已挂上）：停在「拉紧丝带」——
          // 点一下丝带签 / 回车立刻系紧；超时自动系好（见 tieAuto effect），不卡人。
          stepRef.current = 'tie';
          setStage('tie');
          bv7Sfx('gugu', mutedRef.current);
          return;
        }
        // 没寄出去：停在打包前，便当还在盒里、可重试、不标已寄出。
        busyRef.current = false;
        setBusy(false);
        stepRef.current = 'pack';
        setStage('pack');
        const reason = res && res.reason;
        const msg = !res ? '没连上，便当还在手里；稍后再交给鸽子。'
          : reason === 'already-sent' ? '这一趟已经寄过一份了，等它回来吧。'
            : reason === 'not-away' ? '它已经回来了，这一份不用寄啦。'
              : reason === 'out-of-stock' ? '背包里的这份不够了，换一样再装。'
                : reason === 'bad-bento' ? '便当还没装好，检查一下再交给鸽子。'
                  : reason === 'readonly' ? '存档只读，先寄不出去。'
                    : reason === 'inflight' ? '鸽子还没飞回来，等一小会儿。'
                      : '没寄出去，便当还在手里；再试一次。';
        // 错误只由鸽邮差气泡说一句（不再另弹全局 toast，免得盖住木桌/主按钮）。
        setNote(msg);
        doShake();
        bv7Sfx('fail', mutedRef.current);
      }

      /* ── 渲染：入口（away 时贴菜单正下方的木牌，保持原坐标） ── */
      // 一趟只寄一份：寄出成功后入口木牌消失（远端 canteen.bento 仍在也能判断 sent），
      // 不再留一个「点开只能看到已寄出」的按钮；新一趟/未寄才重新出现。
      const banner = away && !showBox && !sent
        ? h('button', {
            type: 'button', className: 'spg-allbtn spg-tiffin-entry',
            'data-v5-bento-away': '1', 'data-v5-bento-open': '1',
            'aria-label': '打开便当盒，寄一份便当', 'aria-haspopup': 'dialog',
            title: '它出门了，给它寄一份便当',
            onClick: openBox,
          },
            h('span', { className: 'spg-allbtn-ico', 'aria-hidden': 'true' }, Ico('bowl', { size: 12 })),
            '寄便当',
          )
        : null;

      /* ── 渲染：回执入口（食堂主场景里一张可翻开的实体小票，不挡按钮） ── */
      // 旧回执：在家才算提示；收好后（本机记指纹）不再显示，也不在 away 新行程中挂着旧回执。
      const receiptEntry = receipt && !showBox && !away && !receiptDismissed && !overlayOpen
        ? h('button', {
            type: 'button', className: 'spg-bv7-receipt',
            'data-v5-bento-receipt': '1', 'data-v5-bento-receipt-open': '1',
            'aria-label': '翻开空饭盒回执：' + receiptCity + '，' + (receiptGroupText || '吃光啦') + '，吃光啦',
            title: '翻开空饭盒回执：' + receiptCity + ' · ' + (receiptGroupText || '吃光啦') + ' · 吃光啦',
            onClick: openReceipt,
          },
            h('span', { className: 'spg-bv7-re-mini', 'aria-hidden': 'true' },
              h('i'), h('i'), h('i'), h('b'),
              h('em', { className: 'spg-bv7-re-seal' }, '吃光啦'),
            ),
            h('span', { className: 'spg-bv7-re-k' }, '空饭盒回执'),
            h('span', { className: 'spg-bv7-re-city' }, receiptCity),
          )
        : null;

      /* ── 渲染：回执翻开后的实体卡片 ── */
      const receiptView = receiptOpen && receipt
        ? h('div', {
            className: 'spg-bv7-veil spg-bv7-rv', 'data-v5-bento-receipt-view': '1',
            role: 'dialog', 'aria-modal': 'true', 'aria-label': '空饭盒回执',
            onClick: (ev) => { if (ev.target === ev.currentTarget) closeReceipt(); },
          },
            h('div', { className: 'spg-bv7-recard' },
              h('button', { type: 'button', className: 'spg-bv7-tool spg-bv7-recard-x', 'data-v5-bento-receipt-close': '1', 'aria-label': '把回执收好', onClick: closeReceipt }, '×'),
              h('div', { className: 'spg-bv7-repaper' },
                h('div', { className: 'spg-bv7-repaper-head' },
                  h('span', { className: 'spg-bv7-repaper-k' }, '空饭盒回执'),
                  h('span', { className: 'spg-bv7-repaper-date' }, '鸽邮 · 已送达' + (receiptDate ? ' · ' + receiptDate : '')),
                ),
                h('div', { className: 'spg-bv7-repaper-title' }, '在 ', h('b', null, receiptCity), ' 吃光啦'),
                h('div', { className: 'spg-bv7-ebox', 'data-v5-bento-receipt-empty': '1', 'aria-hidden': 'true' },
                  h('div', { className: 'spg-bv7-ebox-in' },
                    [0, 1, 2].map((i) => h('div', { key: 'ec' + i, className: 'spg-bv7-ecell' },
                      h('span', { className: 'spg-bv7-ecell-crumbs' }),
                      h('span', { className: 'spg-bv7-ecell-tag' }, i === 0 ? '一粒不剩' : i === 1 ? '连汤都喝了' : '舔得发亮'),
                    )),
                  ),
                  h('span', { className: 'spg-bv7-echop c1' }),
                  h('span', { className: 'spg-bv7-echop c2' }),
                  h('span', { className: 'spg-bv7-esmear' }),
                ),
                receiptGroups.length
                  ? h('div', { className: 'spg-bv7-refoods' },
                      receiptGroups.map((g) => h('span', { key: 'rf-' + g.name, className: 'spg-bv7-rechip' },
                        h('i', { 'aria-hidden': 'true' }),
                        h('span', null, g.name),
                        g.n > 1 ? h('b', null, '×' + g.n) : null,
                      )),
                    )
                  : null,
                h('div', { className: 'spg-bv7-refoot' },
                  h('span', { className: 'spg-bv7-reback' }, '空盒带回，吃得干干净净。'),
                  h('span', { className: 'spg-bv7-reseal' }, '吃光啦'),
                ),
              ),
            ),
          )
        : null;

      /* ── 渲染：鸽邮差那句短话（报错也让它来说） ── */
      let sayText = '';
      if (note) sayText = note;
      else if (viewStage === 'tie') sayText = '';   // 丝带签自己会说话；气泡让位，不三处重复
      else if (viewStage === 'flying') sayText = '扑棱棱——一会儿见。';
      else if (viewStage === 'sent') sayText = '飞远啦。等它把空盒带回来。';
      else if (viewStage === 'closing') sayText = '系好丝带，我叼走啦。';
      else if (count === 0) sayText = '今晚的便当，交给我吧。';
      else if (count >= 3) sayText = '装满了！合上盖，我就带走。';
      else sayText = '还差 ' + (3 - count) + ' 格，再挑一样？';

      /* ── 渲染：三格里的食物（装盒/取出/拖放） ── */
      // 注意：槽位必须按「原槽位」显示（slots 可以中间留空，比如先拖进第 3 格 / 拿掉第 1 格）；
      // activeKeys 是压缩后的表，只用于合计/计数/发送，不能拿来渲染 slot，否则会串格。
      const slotView = sent ? sentKeys : slots;
      const slotNode = (i) => {
        const k = slotView[i] || null;
        const it = k ? (cat[k] || { name: k }) : null;
        const filled = !!k;
        const over = overSlot === i && !locked;
        const cls = 'spg-bv7-slot' + (filled ? ' is-filled' : ' is-empty') + (over ? ' is-over' : '') + (popSlot === i ? ' is-pop' : '');
        return h('div', {
          key: 'slot-' + i,
          className: cls,
          'data-v5-bento-slot': String(i),
          'data-key': k || '',
          onDragOver: (ev) => dragOverSlot(ev, i),
          onDragLeave: () => { if (overSlot === i) setOverSlot(-1); },
          onDrop: (ev) => dropAt(ev, i),
        },
          filled
            ? (sent
                ? h('span', { className: 'spg-bv7-slot-in' },
                    h('span', { className: 'spg-bv7-slot-art' }, bv7Food(k, 64, it && it.emoji)),
                    h('span', { className: 'spg-bv7-slot-name' }, (it && it.name) || k),
                  )
                : h('button', {
                    type: 'button', className: 'spg-bv7-slot-in',
                    'data-v5-bento-item': 'remove', 'data-key': k, 'data-slot': String(i),
                    disabled: busy,
                    'aria-label': '拿出 ' + ((it && it.name) || k),
                    title: '点一下，把「' + ((it && it.name) || k) + '」拿出来',
                    onClick: (ev) => { try { if (ev && ev.stopPropagation) ev.stopPropagation(); } catch (err) { /* ignore */ } removeAt(i); },
                  },
                    h('span', { className: 'spg-bv7-slot-art' }, bv7Food(k, 64, it && it.emoji)),
                    h('span', { className: 'spg-bv7-slot-name' }, (it && it.name) || k),
                    h('span', { className: 'spg-bv7-slot-x', 'aria-hidden': 'true' }, '×'),
                  ))
            : h('span', { className: 'spg-bv7-slot-empty', 'aria-hidden': 'true' },
                h('span', { className: 'spg-bv7-slot-plus' }),
                h('span', null, over ? '放这里' : '空位'),
              ),
          filled && !sent && viewStage === 'pack'
            ? h('span', { className: 'spg-bv7-steam', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'))
            : null,
        );
      };

      /* ── 渲染：食材篮 12 格（4 列 × 3 行；大图 + 名字 + ×N 小角标） ── */
      const foodNode = (k) => {
        const it = cat[k] || { name: k };
        const left = leftOf(k);
        const g = bv7GainOf(it);
        const blocked = left <= 0;
        const usable = !locked && !blocked && count < 3;
        return h('button', {
          key: k, type: 'button',
          className: 'spg-bv7-food' + (blocked ? ' is-empty' : '') + (left > 0 && count >= 3 ? ' is-blocked' : '') + (dragKey === k ? ' is-dragging' : ''),
          'data-v5-bento-item': 'add', 'data-key': k, 'data-left': String(left),
          draggable: !locked && left > 0,
          'aria-label': (it.name || k) + '，' + (it.kind === 'drink' ? '水分 +' + g.water : '饱食 +' + g.food) + '，篮里还有 ' + left + ' 份；点一下装进便当盒，也可以拖进某一格',
          'aria-disabled': usable ? 'false' : 'true',
          disabled: locked,
          title: left > 0 ? ((it.name || k) + ' · ' + (it.kind === 'drink' ? '水分 +' + g.water : '饱食 +' + g.food) + ' · 篮里 ' + left + ' 份') : ((it.name || k) + ' · 篮里空了'),
          onClick: () => addKey(k),
          onDragStart: (ev) => startDrag(ev, k),
          onDragEnd: endDrag,
        },
          h('span', { className: 'spg-bv7-food-art' }, bv7Food(k, 54, it.emoji)),
          h('span', { className: 'spg-bv7-food-name' }, it.name || k),
          h('span', { className: 'spg-bv7-food-n', 'aria-hidden': 'true' }, left > 0 ? ('×' + left) : '空'),
        );
      };

      /* ── 渲染：主浮层（后厨木桌） ── */
      const box = showBox ? h('div', {
        className: 'spg-bv7-veil', 'data-v5-bento-veil': '1',
        onClick: (ev) => { if (ev.target === ev.currentTarget) closeBox(); },
      },
        h('div', {
          className: 'spg-bv7 is-' + viewStage + (shake ? ' is-shake' : ''),
          'data-v5-bento-box': '1', 'data-v5-bento-away': '1', 'data-v5-bento-stage': viewStage,
          role: 'dialog', 'aria-label': '后厨木桌上的便当盒', 'aria-modal': 'true',
        },
          // 顶：手写木牌 + 静音 + 合上
          h('div', { className: 'spg-bv7-top' },
            h('span', { className: 'spg-bv7-brand' }, h('b', null, '给它寄一份便当'), h('em', null, '后厨 · 夜')),
            h('div', { className: 'spg-bv7-top-r' },
              h('button', {
                type: 'button', className: 'spg-bv7-tool spg-bv7-tool-mute', 'data-v5-bento-mute': '1',
                'aria-label': muted ? '打开便当音效' : '关掉便当音效', 'aria-pressed': muted ? 'true' : 'false',
                title: muted ? '便当音效：关' : '便当音效：开',
                onClick: toggleMute,
              }, h(BentoV7SoundIcon, { muted: muted })),
              h('button', {
                type: 'button', className: 'spg-bv7-tool spg-bv7-tool-x', 'data-v5-bento-close': '1',
                'aria-label': '合上木桌，先不寄', title: '合上木桌',
                disabled: busy || viewStage === 'closing' || viewStage === 'tie' || viewStage === 'flying',
                onClick: closeBox,
              }, '×'),
            ),
          ),
          // 夜窗 + 鸽邮差 + 它说的话
          h('div', { className: 'spg-bv7-sky' },
            h('div', { className: 'spg-bv7-stars', 'aria-hidden': 'true' }),
            h('div', { className: 'spg-bv7-moon', 'aria-hidden': 'true' }),
            h('div', { className: 'spg-bv7-cloud c1', 'aria-hidden': 'true' }),
            h('div', { className: 'spg-bv7-cloud c2', 'aria-hidden': 'true' }),
            h(BentoV7Skyline, null),
            h('div', { className: 'spg-bv7-bar b1', 'aria-hidden': 'true' }),
            h('div', { className: 'spg-bv7-bar b2', 'aria-hidden': 'true' }),
            h('div', { className: 'spg-bv7-sill', 'aria-hidden': 'true' }),
            h('div', { className: 'spg-bv7-pigeon', 'data-v5-bento-pigeon': '1', 'aria-hidden': 'true' },
              h(BentoV7Pigeon, null),
              h('span', { className: 'spg-bv7-carry' }),
            ),
            sayText
              ? h('div', {
                  className: 'spg-bv7-say' + (note ? ' is-note' : ''),
                  'data-v5-bento-say': '1',
                  ...(note ? { 'data-v5-bento-note': '1' } : {}),
                  role: 'status', 'aria-live': 'polite',
                }, sayText)
              : null,
          ),
          // 主区：左/上 = 便当盒 + 小票 + 木牌按钮；右/下 = 食材篮
          h('div', { className: 'spg-bv7-main' },
            h('div', { className: 'spg-bv7-craft' },
              h('div', { className: 'spg-bv7-stage' },
                h('div', { className: 'spg-bv7-cloth', 'aria-hidden': 'true' }),
                h('div', { className: 'spg-bv7-boxwrap' },
                  h('div', { className: 'spg-bv7-lidle', 'aria-hidden': 'true' }),
                  h('div', { className: 'spg-bv7-box' + (shake ? ' is-shake' : '') },
                    [0, 1, 2].map(slotNode),
                    h('div', { className: 'spg-bv7-lid', 'aria-hidden': 'true' },
                      h('div', { className: 'spg-bv7-lid-cloth' }),
                      h('div', { className: 'spg-bv7-lid-tag' }, '给远行的它'),
                      h('div', { className: 'spg-bv7-bow' }, h('i', { className: 'l' }), h('i', { className: 'r' }), h('b'), h('u', { className: 't1' }), h('u', { className: 't2' })),
                    ),
                    viewStage === 'sent'
                      ? h('div', { className: 'spg-bv7-postmark', 'data-v5-bento-postmark': '1', 'aria-hidden': 'true' },
                          h('b', null, '已寄出'), h('small', null, '鸽邮 · 夜班'))
                      : null,
                    viewStage === 'tie'
                      ? h('button', {
                          type: 'button', ref: tieRef, className: 'spg-bv7-tie', 'data-v5-bento-tie': '1',
                          'aria-label': '拉紧丝带，交给鸽子', title: '点一下 / 回车 = 系紧丝带',
                          onClick: finishTie,
                        },
                          h('span', { className: 'spg-bv7-tie-line', 'aria-hidden': 'true' }),
                          h('span', { className: 'spg-bv7-tie-arrow', 'aria-hidden': 'true' }, '← '),
                          '拉紧丝带',
                        )
                      : null,
                  ),
                  h('div', { className: 'spg-bv7-meters', 'data-v5-bento-totals': '1' },
                    h('span', {
                      className: 'spg-bv7-progress' + (full && viewStage === 'pack' ? ' is-full' : ''),
                      'data-v5-bento-progress': String(count), role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true',
                    },
                      h('span', { className: 'spg-bv7-pips', 'aria-hidden': 'true' }, [0, 1, 2].map((i) => h('i', { key: 'pip' + i, className: i < count ? 'on' : '' }))),
                      h('span', { className: 'spg-bv7-sr' }, '便当盒已装好 ' + count + ' / 3 格'),
                    ),
                    h('span', { className: 'spg-bv7-tickets' },
                      h('span', {
                        className: 'spg-bv7-ticket', 'data-v5-bento-total-food': String(totalFood),
                        title: '这一盒合计：饱食 +' + totalFood,
                      },
                        h('span', { className: 'spg-bv7-ticket-ico', 'aria-hidden': 'true' }, Ico('bowl', { size: 12 })),
                        h('span', { className: 'spg-bv7-ticket-l' }, '饱足'),
                        ' ',
                        h('b', { key: 'tf' + totalFood, className: 'spg-bv7-ticket-num' }, '+' + totalFood),
                      ),
                      h('span', {
                        className: 'spg-bv7-ticket is-drink', 'data-v5-bento-total-drink': String(totalWater),
                        title: '这一盒合计：水分 +' + totalWater,
                      },
                        h('span', { className: 'spg-bv7-ticket-ico', 'aria-hidden': 'true' }, Ico('drop', { size: 12 })),
                        h('span', { className: 'spg-bv7-ticket-l' }, '水分'),
                        ' ',
                        h('b', { key: 'tw' + totalWater, className: 'spg-bv7-ticket-num' }, '+' + totalWater),
                      ),
                    ),
                  ),
                ),
              ),
              h('div', { className: 'spg-bv7-msgs' },
                viewStage === 'sent'
                  ? h('div', {
                      className: 'spg-bv7-sent', 'data-v5-bento-sent': '1', role: 'status',
                      'aria-label': '这一趟已经寄出：' + (activeKeys.map(nameOf).join('、') || '便当') + '。一趟一份，等它回来。',
                    },
                      '已寄出 · ', h('b', null, activeKeys.map(nameOf).join('、') || '便当'))
                  : null,
              ),
              h('button', {
                type: 'button', className: 'spg-bv7-send', 'data-v5-bento-send': '1',
                disabled: busy || sent || count === 0,
                'aria-disabled': (busy || sent || count === 0) ? 'true' : 'false',
                onClick: send,
              },
                viewStage === 'sent'
                  ? h(React.Fragment, null, h(BentoV7LockIcon, null), '已寄出 · 这一趟锁好了')
                  : viewStage === 'flying' ? '鸽子衔着便当飞走了…'
                    : viewStage === 'tie' ? '正在系丝带…'
                      : viewStage === 'closing' ? '正在合盖…'
                        : count === 0 ? '先装点吃的' : '合上盖 · 交给鸽子',
              ),
            ),
            h('div', { className: 'spg-bv7-pantry' + (viewStage === 'sent' ? ' is-locked' : '') },
              h('div', { className: 'spg-bv7-basket' },
                h('span', { className: 'spg-bv7-basket-tag' }, viewStage === 'sent' ? '这一趟封盒了' : '食材篮'),
                h('div', { className: 'spg-bv7-basket-in' },
                  h('div', { className: 'spg-bv7-grid' }, allKeys.map(foodNode)),
                  !anyStock ? h('div', { className: 'spg-bv7-empty', 'data-v5-bento-empty': '1', role: 'note' }, '篮子空着，先去做点吃的。') : null,
                ),
              ),
            ),
          ),
        ),
      ) : null;

      return h(React.Fragment, null,
        receiptEntry,
        banner,
        box,
        receiptView,
      );
    }
