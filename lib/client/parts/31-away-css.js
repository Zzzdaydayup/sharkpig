
    /* ── 第二生活手账（AwayPanel）皮肤：暖纸张 + 胶带 + 邮票 + 手写便条 ──
     * 由 30-css.js 的 let PANEL_CSS 追加；类名一律 sl- 前缀，避免影响旧面板。
     * 只做静态纸感与轻微过渡，不做常驻动画，保证面板打开/滚动不卡。 */
    PANEL_CSS += `
/* ================= 第二生活 · 手账（sl-） ================= */
.sl-root{position:relative;flex:1 1 auto;min-height:0;display:flex;flex-direction:column;overflow:hidden;
  background:linear-gradient(180deg,#fbf7ee 0%,#f7f1e3 54%,#f4ecda 100%);color:#43382d;
  font-family:"Microsoft YaHei UI","Segoe UI","PingFang SC",sans-serif;font-size:12px;line-height:1.5;
  -webkit-font-smoothing:antialiased}
.sl-root *{box-sizing:border-box}
.sl-root button{font-family:inherit}
.sl-root button:focus-visible{outline:2px solid rgba(201,130,76,.65);outline-offset:2px}
.sl-root ::-webkit-scrollbar{width:6px;height:6px}
.sl-root ::-webkit-scrollbar-thumb{background:#dccbb0;border-radius:99px}
.sl-root ::-webkit-scrollbar-track{background:transparent}

/* —— 顶部轻提示 + 页签 —— */
.sl-hint{flex:0 0 auto;display:flex;align-items:center;gap:7px;margin:8px 14px 0;padding:6px 12px 6px 9px;
  background:linear-gradient(180deg,rgba(255,252,244,.95),rgba(253,247,233,.9));border:1px dashed rgba(176,146,102,.5);
  border-radius:8px;color:#7c6749;font-size:11.5px;letter-spacing:.01em;
  box-shadow:0 1px 0 rgba(255,255,255,.7) inset}
.sl-hint-mark{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;
  border-radius:50%;background:#f0e2c8;border:1px solid #dcc7a2;color:#9a7443;font-size:11px;line-height:1;transform:rotate(-8deg)}
.sl-hint > span:last-child{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sl-tabs{flex:0 0 auto;display:flex;align-items:center;gap:6px;padding:8px 14px 7px;border-bottom:1px solid rgba(178,152,112,.28)}
.sl-tab{display:inline-flex;align-items:center;gap:5px;height:28px;padding:0 12px;border-radius:99px;cursor:pointer;
  border:1px solid transparent;background:transparent;color:#8a7a65;font-size:12px;font-weight:600;letter-spacing:.02em;
  transition:background .15s ease,color .15s ease,border-color .15s ease}
.sl-tab:hover{background:rgba(255,252,243,.8);color:#5f5040}
.sl-tab.sl-on{background:linear-gradient(180deg,#fffdf7,#f7ecd7);border-color:#d9c29b;color:#5b4630;
  box-shadow:0 2px 6px rgba(120,90,50,.12),0 1px 0 rgba(255,255,255,.8) inset}
.sl-tab-ico{font-size:13px;line-height:1;filter:saturate(.85)}
.sl-body{flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;padding:11px 14px 14px;position:relative;
  scrollbar-width:thin;scrollbar-color:#d9c7a8 transparent}
.sl-body-scene{padding:0;display:flex;flex-direction:column}
.sl-subpage .sl-body{background:linear-gradient(180deg,#fbf7ee 0%,#f6f0e2 60%,#f3ebda 100%)}

/* —— 场景通用 —— */
.sl-scene{position:relative;flex:1 0 auto;min-height:100%;display:flex;flex-direction:column;overflow:hidden;
  background:radial-gradient(120% 90% at 50% 0%,#f6ecd8 0%,#eedfc3 55%,#e8d7b8 100%)}
.sl-scene-img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:0;pointer-events:none;user-select:none}
.sl-scene-veil{position:absolute;inset:0;z-index:1;pointer-events:none;
  background:linear-gradient(180deg,rgba(255,250,238,.16) 0%,rgba(255,250,238,0) 26%,rgba(252,246,233,.34) 55%,rgba(250,243,229,.9) 86%,rgba(249,241,226,.98) 100%)}
.sl-scene-home{background:radial-gradient(120% 90% at 50% 0%,#f7eedb 0%,#f1e3c9 55%,#ead9ba 100%)}
.sl-scene-home .sl-scene-veil{background:linear-gradient(180deg,rgba(255,250,238,.14) 0%,rgba(255,250,238,0) 24%,rgba(252,246,233,.36) 54%,rgba(250,243,229,.9) 84%,rgba(249,241,226,.98) 100%)}
.sl-scene-away .sl-scene-veil{background:linear-gradient(180deg,rgba(244,247,240,.2) 0%,rgba(244,247,240,0) 26%,rgba(248,245,234,.38) 55%,rgba(249,243,230,.9) 86%,rgba(247,240,226,.98) 100%)}
.sl-scene-return .sl-scene-veil{background:linear-gradient(180deg,rgba(255,248,234,.18) 0%,rgba(255,248,234,0) 26%,rgba(252,243,228,.42) 55%,rgba(250,241,226,.92) 86%,rgba(248,238,222,.98) 100%)}
.sl-scene-inner{position:relative;z-index:2;flex:1 1 auto;display:flex;flex-direction:column;gap:10px;padding:13px 18px 14px;min-height:0}
.sl-scene-head{flex:0 0 auto;display:flex;align-items:flex-start;justify-content:space-between;gap:10px}
.sl-scene-mid{flex:1 1 auto;display:flex;flex-direction:column;justify-content:flex-start;gap:10px;min-height:0}
/* 内容比可视区矮时用 auto margin 垂直居中；内容更高时 auto margin 归零，从顶部顺排、由 .sl-body 滚动 */
.sl-scene-mid > *{margin-top:auto;margin-bottom:auto}
.sl-scene-foot{flex:0 0 auto;display:flex;flex-direction:column;gap:8px}
.sl-titlecard{align-self:flex-start;max-width:min(76%,450px);padding:9px 15px 10px;border-radius:5px 14px 14px 14px;
  background:linear-gradient(180deg,rgba(255,253,247,.96),rgba(253,248,237,.9));border:1px solid rgba(170,140,96,.32);
  box-shadow:0 7px 20px rgba(92,66,32,.16),0 1px 0 rgba(255,255,255,.8) inset;transform:rotate(-.35deg)}
.sl-kicker{font-size:10px;font-weight:700;letter-spacing:.22em;color:#a58a63;text-transform:uppercase}
.sl-title{margin:1px 0 0;font-family:"Songti SC","STSong","SimSun",serif;font-size:24px;line-height:1.22;font-weight:800;
  color:#3f3428;letter-spacing:.04em}
.sl-sub{margin:3px 0 0;font-size:11.5px;line-height:1.6;color:#75634c}
.sl-daytag{display:inline-flex;align-items:center;margin-top:6px;padding:2px 9px;border-radius:99px;
  background:rgba(238,226,204,.9);border:1px solid rgba(176,146,102,.42);color:#806846;font-size:10.5px;font-weight:700;letter-spacing:.04em}
.sl-seal{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:40px;height:40px;margin-top:2px;
  border-radius:50%;border:2px solid rgba(196,122,68,.72);color:#b46f3e;background:rgba(255,250,240,.74);
  font-family:"Songti SC","STSong","SimSun",serif;font-size:17px;font-weight:800;transform:rotate(9deg);
  box-shadow:0 2px 6px rgba(120,80,40,.14);opacity:.9;user-select:none}
.sl-seal-home{border-color:rgba(196,122,68,.72);color:#b46f3e}
.sl-seal-away{border-color:rgba(112,134,150,.68);color:#5f7b8c;transform:rotate(-7deg)}
.sl-seal-return{border-color:rgba(196,122,68,.76);color:#b46f3e;transform:rotate(10deg)}

/* —— 胶带 / 便条 / 手写 —— */
.sl-tape{position:absolute;display:block;width:58px;height:16px;background:linear-gradient(180deg,rgba(236,222,190,.92),rgba(224,205,166,.88));
  border-left:1px dashed rgba(150,120,78,.35);border-right:1px dashed rgba(150,120,78,.35);
  box-shadow:0 1px 2px rgba(90,65,30,.14);opacity:.92;pointer-events:none;z-index:3;transform:rotate(-2deg)}
.sl-tape-top{left:50%;top:-8px;margin-left:-29px;transform:rotate(-2.5deg)}
.sl-tape-mini{left:50%;top:-7px;width:40px;height:12px;margin-left:-20px;transform:rotate(-3deg)}
.sl-note{position:relative;align-self:flex-end;max-width:min(64%,360px);padding:9px 13px 10px;border-radius:3px;
  background:linear-gradient(180deg,#fff7df,#f8eccd);border:1px solid #e3cf9f;box-shadow:0 6px 14px rgba(100,72,32,.16);transform:rotate(-1.2deg)}
.sl-note b{display:block;font-size:10px;letter-spacing:.14em;color:#a1814f;font-weight:700}
.sl-note p{margin:3px 0 0;font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC","SimSun",serif;font-size:13.5px;line-height:1.55;color:#5d4a31}
.sl-note:before{content:"";position:absolute;left:50%;top:-8px;width:34px;height:14px;margin-left:-17px;transform:rotate(-3deg);
  background:rgba(236,224,196,.9);border-left:1px dashed rgba(150,120,78,.3);border-right:1px dashed rgba(150,120,78,.3)}

/* —— 在家：门口小篮子 —— */
.sl-door{position:relative;padding:11px 13px 12px;border-radius:14px;border:1px solid rgba(170,140,96,.34);
  background:linear-gradient(180deg,rgba(255,253,247,.97),rgba(252,246,233,.95));
  box-shadow:0 10px 26px rgba(92,66,32,.16),0 1px 0 rgba(255,255,255,.8) inset}
.sl-door.sl-door-full{border-color:rgba(205,168,116,.62);box-shadow:0 10px 26px rgba(92,66,32,.2),0 1px 0 rgba(255,255,255,.8) inset}
.sl-door-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin-bottom:7px}
.sl-door-title{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}
.sl-door-title b{font-family:"Songti SC","STSong","SimSun",serif;font-size:15px;color:#4a3b2a;letter-spacing:.03em}
.sl-door-title small{font-size:10.5px;color:#9a8668}
.sl-door-badge{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;min-width:24px;height:22px;padding:0 8px;
  border-radius:99px;background:#f4e3c8;border:1px solid #dcc29a;color:#8a6638;font-size:10.5px;font-weight:700;transform:rotate(3deg)}
.sl-slots{display:flex;gap:8px}
.sl-slot{position:relative;flex:1 1 0;min-width:0;min-height:58px;display:flex;align-items:center;gap:8px;padding:7px 9px;
  border-radius:11px;text-align:left;font-family:inherit}
.sl-slot.sl-slot-empty{border:1.5px dashed #d5c3a3;background:rgba(255,253,247,.55);color:#b3a184;justify-content:center;flex-direction:column;gap:1px;min-height:58px}
.sl-slot.sl-slot-filled{cursor:pointer;border:1px solid #d9c29b;background:linear-gradient(180deg,#fffdf7,#f9f0dd);
  box-shadow:0 3px 8px rgba(120,90,50,.1),0 1px 0 rgba(255,255,255,.8) inset;color:#4d3d2b;transition:transform .12s ease,box-shadow .12s ease}
.sl-slot.sl-slot-filled:hover{transform:translateY(-1px);box-shadow:0 5px 12px rgba(120,90,50,.16),0 1px 0 rgba(255,255,255,.8) inset}
.sl-slot.sl-slot-filled:active{transform:translateY(0)}
.sl-slot.sl-slot-busy{opacity:.6;cursor:progress}
.sl-slot-plus{font-size:16px;line-height:1;color:#c3b08e}
.sl-slot-empty-text{font-size:11px;color:#a79577;letter-spacing:.08em}
.sl-slot-pic{flex:0 0 auto;width:36px;height:36px;border-radius:8px;object-fit:cover;display:block;background:#f3e9d4}
.sl-slot-emoji{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:36px;height:36px;border-radius:8px;
  background:#f6ecd9;font-size:20px;line-height:1}
.sl-slot-info{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:1px}
.sl-slot-name{font-size:12px;font-weight:700;color:#4a3b2a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sl-slot-from{font-size:9.5px;color:#a08a68;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sl-slot-x{flex:0 0 auto;width:18px;height:18px;display:inline-flex;align-items:center;justify-content:center;border-radius:50%;
  background:#f3e7d3;color:#a58c67;font-size:12px;line-height:1}
.sl-door-tip{margin:7px 1px 2px;font-size:10.5px;color:#9a8668;line-height:1.5}
.sl-offer-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin:6px 1px 5px;padding-top:7px;border-top:1px dashed rgba(176,146,102,.38)}
.sl-offer-head b{font-size:11px;color:#77624a;font-weight:700;letter-spacing:.04em}
.sl-offer-head small{font-size:9.5px;color:#ab987b}
.sl-offers{display:flex;flex-wrap:wrap;gap:6px;max-height:128px;overflow-y:auto;padding:2px 2px 3px;scrollbar-width:thin}
.sl-offer{flex:0 0 auto;display:inline-flex;align-items:center;gap:6px;height:36px;padding:3px 9px 3px 4px;border-radius:99px;
  border:1px solid #e2d2b5;background:#fffdf8;color:#5b4832;cursor:pointer;text-align:left;transition:background .12s ease,border-color .12s ease,transform .12s ease}
.sl-offer:hover{background:#fff8ea;border-color:#d6bd92;transform:translateY(-1px)}
.sl-offer:active{transform:translateY(0)}
.sl-offer.sl-offer-in{background:#f6edda;border-color:#d3b98d;box-shadow:0 1px 0 rgba(255,255,255,.7) inset}
.sl-offer.sl-offer-full{opacity:.62;cursor:not-allowed}
.sl-offer.sl-offer-full:hover{transform:none;background:#fffdf8;border-color:#e2d2b5}
.sl-offer.sl-offer-busy{opacity:.55;cursor:progress}
.sl-offer-pic{width:26px;height:26px;border-radius:50%;object-fit:cover;display:block;background:#f5ebd8;flex:0 0 auto}
.sl-offer-emoji{display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:50%;background:#f7eedc;font-size:15px;line-height:1;flex:0 0 auto}
.sl-offer-info{display:flex;flex-direction:column;gap:0;min-width:0}
.sl-offer-name{font-size:11.5px;font-weight:700;line-height:1.25;white-space:nowrap;max-width:96px;overflow:hidden;text-overflow:ellipsis}
.sl-offer-from{font-size:9px;color:#a08a68;line-height:1.2;white-space:nowrap}
.sl-offer-mark{font-size:9.5px;color:#a08863;white-space:nowrap;margin-left:1px}
.sl-offer.sl-offer-in .sl-offer-mark{color:#7c8c5b;font-weight:700}
.sl-home-links{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;padding:0 2px 2px}
.sl-link{display:inline-flex;align-items:center;height:26px;padding:0 11px;border-radius:99px;border:1px solid rgba(170,140,96,.36);
  background:rgba(255,252,245,.86);color:#7a6448;font-size:10.5px;font-weight:600;cursor:pointer;letter-spacing:.02em;
  transition:background .12s ease,border-color .12s ease}
.sl-link:hover{background:#fffdf8;border-color:#d3b98d;color:#5b4832}
.sl-see-all{display:flex;justify-content:center;margin-top:8px}

/* —— 不在家：空家 + 信封 —— */
.sl-env-wrap{display:flex;flex-direction:column;align-items:center;gap:8px;padding:4px 0}
.sl-envelope{position:relative;display:block;width:min(370px,100%);padding:36px 22px 18px;border:1px solid #d9c5a0;border-radius:7px;
  background:linear-gradient(165deg,#fffaf0 0%,#fbf1dc 58%,#f6ead2 100%);color:#4c3a27;text-align:left;cursor:pointer;
  box-shadow:0 12px 28px rgba(94,68,32,.2),0 1px 0 rgba(255,255,255,.8) inset;transform:rotate(-.7deg);font-family:inherit;
  transition:transform .16s ease,box-shadow .16s ease}
.sl-envelope:hover{transform:rotate(-.7deg) translateY(-2px);box-shadow:0 16px 32px rgba(94,68,32,.24),0 1px 0 rgba(255,255,255,.8) inset}
.sl-envelope:active{transform:rotate(-.7deg) translateY(0)}
.sl-env-flap{position:absolute;left:0;right:0;top:0;height:58px;border-radius:7px 7px 0 0;
  background:linear-gradient(180deg,rgba(226,206,168,.9),rgba(238,222,190,.72));
  clip-path:polygon(0 0,100% 0,50% 100%);border-bottom:1px solid rgba(170,140,96,.28);pointer-events:none}
.sl-env-flap:after{content:"";position:absolute;left:50%;top:46px;width:9px;height:9px;margin-left:-5px;border-radius:50%;
  background:#c98a55;box-shadow:0 1px 2px rgba(90,60,25,.35)}
.sl-env-stamp{position:absolute;right:15px;top:13px;width:42px;height:50px;display:flex;align-items:center;justify-content:center;
  background:linear-gradient(160deg,#f3d6bd,#eabf9c);border:1px solid #d9a982;color:#8c4f32;
  font-family:"Songti SC","STSong","SimSun",serif;font-size:19px;font-weight:800;transform:rotate(4deg);
  box-shadow:0 2px 0 rgba(150,100,60,.18);z-index:2}
.sl-env-stamp:before{content:"";position:absolute;inset:3px;border:1px dashed rgba(140,79,50,.55);pointer-events:none}
.sl-env-postmark{position:absolute;right:66px;top:20px;width:40px;height:40px;border-radius:50%;border:1.5px solid rgba(122,100,74,.5);
  display:flex;align-items:center;justify-content:center;color:rgba(112,90,64,.72);font-size:8px;letter-spacing:.06em;
  transform:rotate(-12deg);z-index:2;font-family:"Songti SC","STSong","SimSun",serif}
.sl-env-postmark:before{content:"";position:absolute;inset:3px;border-radius:50%;border:1px dashed rgba(122,100,74,.42)}
.sl-env-city{display:block;font-size:11px;font-weight:700;letter-spacing:.12em;color:#a07f54;margin-bottom:3px}
.sl-env-title{display:block;font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC","SimSun",serif;font-size:19px;font-weight:700;
  color:#4b3826;line-height:1.35;letter-spacing:.03em;margin-bottom:7px}
.sl-env-hint{display:inline-flex;align-items:center;gap:3px;font-size:11px;color:#9a7c54;border-bottom:1px dashed rgba(154,124,84,.55);padding-bottom:1px}
.sl-quiet{margin:8px 1px 0;padding:9px 10px;border:1px dashed rgba(176,146,102,.45);border-radius:9px;
  background:rgba(255,253,247,.6);font-size:10.5px;line-height:1.6;color:#9a8668;text-align:center}
.sl-quiet-card{position:relative;align-self:center;width:min(360px,100%);display:flex;flex-direction:column;align-items:center;gap:4px;
  padding:20px 22px 18px;border-radius:13px;border:1px dashed rgba(170,140,96,.5);
  background:linear-gradient(180deg,rgba(255,253,247,.92),rgba(250,245,233,.88));box-shadow:0 8px 20px rgba(92,66,32,.1);text-align:center}
.sl-env-ghost{font-size:30px;line-height:1;opacity:.55;transform:rotate(-5deg);filter:grayscale(.3)}
.sl-quiet-card b{font-family:"Songti SC","STSong","SimSun",serif;font-size:14.5px;color:#5a4832;letter-spacing:.03em}
.sl-quiet-card p{margin:0;font-size:11px;line-height:1.65;color:#9a8668}
.sl-away-left{display:flex;align-items:center;flex-wrap:wrap;gap:5px;justify-content:center;padding:2px 0 1px;font-size:10.5px;color:#8a765b}
.sl-away-chip{display:inline-flex;align-items:center;gap:3px;height:23px;padding:0 8px;border-radius:99px;
  background:rgba(255,252,245,.9);border:1px solid rgba(170,140,96,.36);color:#6f5b42;font-size:10.5px}

/* —— 明信片弹层 —— */
.sl-veil{position:absolute;inset:0;z-index:40;display:flex;align-items:center;justify-content:center;padding:16px;
  background:rgba(58,43,26,.44);animation:sl-fade-in .16s ease-out both}
@keyframes sl-fade-in{from{opacity:0}to{opacity:1}}
.sl-postcard{position:relative;width:min(520px,100%);max-height:100%;overflow-y:auto;display:flex;flex-direction:column;
  background:linear-gradient(180deg,#fffdf7 0%,#fbf5e7 100%);border:1px solid #d9c6a2;border-radius:5px 5px 12px 12px;
  box-shadow:0 20px 46px rgba(45,32,16,.34),0 1px 0 rgba(255,255,255,.8) inset;padding:11px 12px 13px;
  animation:sl-rise .2s cubic-bezier(.2,.9,.3,1.1) both}
@keyframes sl-rise{from{opacity:0;transform:translateY(8px) rotate(-.8deg)}to{opacity:1;transform:translateY(0) rotate(-.5deg)}}
.sl-postcard .sl-tape-top{top:6px}
.sl-veil-close{position:absolute;right:9px;top:9px;z-index:4;width:24px;height:24px;border-radius:50%;border:1px solid #dcc9a6;
  background:#fffdf7;color:#8a7454;font-size:14px;line-height:1;cursor:pointer;display:inline-flex;align-items:center;justify-content:center}
.sl-veil-close:hover{background:#f7eedb;color:#5b4832}
.sl-postcard-photo{position:relative;border-radius:4px;overflow:hidden;background:#efe3c9;border:1px solid #e2d2b2;box-shadow:0 6px 16px rgba(90,65,30,.16);aspect-ratio:16/9}
.sl-postcard-img{width:100%;height:100%;object-fit:cover;display:block}
.sl-postcard-noimg{width:100%;height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;
  background:radial-gradient(80% 80% at 40% 30%,#f6ead2,#e9d7b6);color:#8f7857}
.sl-postcard-noimg span{font-size:28px;line-height:1;opacity:.7}
.sl-postcard-noimg b{font-family:"Songti SC","STSong","SimSun",serif;font-size:14px;letter-spacing:.08em}
.sl-postcard-stamp{position:absolute;right:10px;bottom:10px;padding:2px 8px;border-radius:3px;background:rgba(255,250,240,.88);
  border:1px solid rgba(180,140,90,.5);color:#9a7443;font-size:9.5px;letter-spacing:.14em;transform:rotate(-4deg);backdrop-filter:blur(1px)}
.sl-postcard-body{padding:11px 8px 2px}
.sl-postcard-kicker{font-size:9.5px;font-weight:700;letter-spacing:.2em;color:#a58a63;text-transform:uppercase}
.sl-postcard-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin-top:2px}
.sl-postcard-city{font-family:"Songti SC","STSong","SimSun",serif;font-size:19px;font-weight:800;color:#43362a;letter-spacing:.04em}
.sl-postcard-head small{font-size:10px;color:#a89474}
.sl-postcard-text{margin:8px 0 0;font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC","SimSun",serif;font-size:14px;line-height:1.8;color:#574634}
.sl-postcard-cap{margin:7px 0 0;font-size:10.5px;color:#9a8668;border-top:1px dashed rgba(176,146,102,.4);padding-top:6px}
.sl-postcard-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:11px}
.sl-postcard-sign{font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC","SimSun",serif;font-size:12px;color:#8f7a5c}

/* —— 归来：包裹 + 拆开后的手账页 —— */
.sl-parcel{display:flex;align-items:center;gap:20px;flex-wrap:wrap;padding:16px 18px;border-radius:14px;
  border:1px solid rgba(170,140,96,.36);background:linear-gradient(180deg,rgba(255,253,247,.96),rgba(252,245,232,.94));
  box-shadow:0 12px 30px rgba(92,66,32,.18),0 1px 0 rgba(255,255,255,.8) inset}
.sl-parcel-box{position:relative;flex:0 0 142px;height:108px;margin:10px 8px 10px 4px;border-radius:9px;border:1px solid #a98158;
  background:linear-gradient(160deg,#dcbd90 0%,#caa476 56%,#b98f62 100%);
  box-shadow:inset 0 1px 0 rgba(255,240,210,.6),inset 0 -8px 14px rgba(90,58,28,.16),0 7px 16px rgba(80,55,30,.2);transform:rotate(-1.6deg)}
.sl-parcel-box:before{content:"";position:absolute;left:0;right:0;top:50%;height:8px;margin-top:-4px;
  background:repeating-linear-gradient(90deg,#8b5a3a 0 8px,#a06b45 8px 12px);opacity:.86;box-shadow:0 1px 0 rgba(255,230,200,.25)}
.sl-parcel-box:after{content:"";position:absolute;top:0;bottom:0;left:50%;width:8px;margin-left:-4px;
  background:repeating-linear-gradient(180deg,#8b5a3a 0 8px,#a06b45 8px 12px);opacity:.86;box-shadow:0 1px 0 rgba(255,230,200,.25)}
.sl-parcel-box-mark{position:absolute;left:50%;top:50%;width:30px;height:30px;margin:-15px 0 0 -15px;border-radius:50%;
  background:radial-gradient(circle at 35% 30%,#f0d6ae,#d9b07d);border:1px solid rgba(122,80,44,.55);z-index:2;
  display:flex;align-items:center;justify-content:center;font-size:14px;box-shadow:0 2px 4px rgba(70,45,20,.24)}
.sl-parcel-tag{position:absolute;right:-13px;bottom:-9px;z-index:3;padding:3px 9px;border-radius:2px;background:#fffaf0;
  border:1px solid #d9c39d;color:#806846;font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC","SimSun",serif;font-size:11px;
  letter-spacing:.08em;transform:rotate(5deg);box-shadow:0 2px 5px rgba(90,65,30,.18)}
.sl-parcel-tag:before{content:"";position:absolute;left:6px;top:-1px;width:1px;height:5px;background:#b99a6d;transform:translateY(-5px) rotate(12deg)}
.sl-parcel-info{flex:1 1 240px;min-width:0}
.sl-parcel-kicker{font-size:9.5px;font-weight:700;letter-spacing:.2em;color:#a58a63}
.sl-parcel-city{margin-top:2px;font-family:"Songti SC","STSong","SimSun",serif;font-size:18px;font-weight:800;color:#43362a;letter-spacing:.03em;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sl-parcel-text{margin:6px 0 10px;font-size:11.5px;line-height:1.7;color:#7c6a52}
.sl-parcel-actions{display:flex;align-items:center;gap:9px;flex-wrap:wrap}
.sl-parcel-more{display:block;margin-top:8px;font-size:10px;color:#a08a68}

/* —— 按钮 —— */
.sl-btn{display:inline-flex;align-items:center;justify-content:center;gap:4px;height:32px;padding:0 16px;border-radius:99px;
  font-size:12px;font-weight:700;letter-spacing:.03em;cursor:pointer;white-space:nowrap;
  transition:transform .12s ease,box-shadow .12s ease,background .12s ease,border-color .12s ease}
.sl-btn:active{transform:translateY(1px)}
.sl-btn:disabled{opacity:.55;cursor:progress;transform:none}
.sl-btn-main{color:#fff9ef;border:1px solid #bf7a45;background:linear-gradient(180deg,#e3a36b 0%,#d58d54 60%,#c97f47 100%);
  box-shadow:0 4px 10px rgba(160,100,50,.26),0 1px 0 rgba(255,255,255,.34) inset;text-shadow:0 1px 0 rgba(120,70,30,.28)}
.sl-btn-main:hover{background:linear-gradient(180deg,#e8ad77 0%,#da9560 60%,#cd854e 100%);box-shadow:0 6px 13px rgba(160,100,50,.3),0 1px 0 rgba(255,255,255,.34) inset}
.sl-btn-unpack{height:36px;padding:0 22px;font-size:13px;letter-spacing:.08em;animation:sl-nudge 2.8s ease-in-out infinite}
@keyframes sl-nudge{0%,88%,100%{transform:translateY(0)}92%{transform:translateY(-2px)}96%{transform:translateY(0)}}
.sl-btn-soft{height:29px;padding:0 12px;border:1px solid #d9c5a2;background:linear-gradient(180deg,#fffdf7,#f9f1e0);color:#6f5a3f;
  font-weight:600;font-size:11px;box-shadow:0 2px 5px rgba(110,80,40,.08),0 1px 0 rgba(255,255,255,.8) inset}
.sl-btn-soft:hover{background:linear-gradient(180deg,#fffefb,#fbf5e8);border-color:#cfb68c;color:#54422d}
.sl-btn-soft.sl-on{background:linear-gradient(180deg,#f6ecd8,#efe1c7);border-color:#cdb48a;color:#7a5f3c}
.sl-back{display:inline-flex;align-items:center;height:26px;padding:0 10px;border-radius:99px;border:1px solid rgba(170,140,96,.36);
  background:rgba(255,252,245,.88);color:#7a6448;font-size:10.5px;font-weight:600;cursor:pointer}
.sl-back:hover{background:#fffdf8;border-color:#d3b98d;color:#5b4832}

/* —— 拆开后的故事 —— */
.sl-story{display:flex;flex-direction:column;gap:10px;padding:14px 15px 13px;border-radius:14px;
  border:1px solid rgba(170,140,96,.36);background:linear-gradient(180deg,rgba(255,253,247,.97),rgba(252,246,234,.95));
  box-shadow:0 12px 30px rgba(92,66,32,.17),0 1px 0 rgba(255,255,255,.8) inset}
.sl-story-top{display:flex;align-items:flex-start;gap:16px;flex-wrap:wrap}
.sl-photo-wrap{position:relative;flex:0 0 250px;max-width:100%;padding-top:5px}
.sl-photo{position:relative;background:#fffdf8;padding:7px 7px 8px;border:1px solid #e5d8bd;border-radius:2px;
  box-shadow:0 9px 20px rgba(80,58,28,.2),0 1px 0 rgba(255,255,255,.8) inset;transform-origin:50% 40%}
.sl-photo-img{width:100%;height:172px;object-fit:cover;display:block;border-radius:1px;background:#eee2c9}
.sl-photo-fallback{width:100%;height:172px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;
  background:radial-gradient(80% 80% at 40% 30%,#f4e8d0,#e6d3b0);color:#8f7857;border-radius:1px}
.sl-photo-fallback span{font-size:28px;line-height:1;opacity:.7}
.sl-photo-fallback b{font-family:"Songti SC","STSong","SimSun",serif;font-size:13px;letter-spacing:.1em}
.sl-photo-cap{display:flex;align-items:baseline;justify-content:space-between;gap:8px;padding:7px 3px 0}
.sl-photo-cap span{font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC","SimSun",serif;font-size:11.5px;color:#7d6a50;min-width:0;
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sl-photo-cap em{flex:0 0 auto;font-style:normal;font-size:9.5px;color:#a89474;letter-spacing:.04em}
.sl-story-main{flex:1 1 260px;min-width:0;display:flex;flex-direction:column;gap:6px}
.sl-story-title{margin:0;font-family:"Songti SC","STSong","SimSun",serif;font-size:21px;line-height:1.3;font-weight:800;color:#3f3428;letter-spacing:.03em}
.sl-lines{display:flex;flex-direction:column;gap:2px;margin-top:1px}
.sl-line{margin:0;font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC","SimSun",serif;font-size:13.5px;line-height:1.7;color:#574634}
.sl-line:before{content:"·";margin-right:5px;color:#c98a55;font-weight:700}
.sl-story-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:8px;margin-top:1px}
.sl-card{position:relative;padding:8px 10px 9px;border-radius:10px;border:1px solid #e6d8be;
  background:linear-gradient(180deg,#fffdf8,#fbf4e6);box-shadow:0 3px 8px rgba(100,72,32,.08)}
.sl-card-friend{background:linear-gradient(180deg,#fffdf8,#fbf5e9)}
.sl-card-guest{background:linear-gradient(180deg,#fffdf8,#fbf4ee)}
.sl-card-change{background:linear-gradient(180deg,#fffdf7,#faf4e4)}
.sl-card-promise{background:linear-gradient(180deg,#fffdf7,#faf5ea)}
.sl-card-kicker{font-size:9px;font-weight:700;letter-spacing:.16em;color:#a58a63;margin-bottom:4px}
.sl-card-row{display:flex;align-items:center;gap:8px;min-width:0}
.sl-avatar{flex:0 0 auto;width:38px;height:38px;border-radius:9px;object-fit:cover;display:block;background:#f3e8d3;
  border:1px solid #e2d2b5;box-shadow:0 2px 5px rgba(100,72,32,.12)}
.sl-avatar-fallback{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:38px;height:38px;border-radius:9px;
  background:#f5ebd8;border:1px solid #e2d2b5;font-size:21px;line-height:1}
.sl-card-body{min-width:0;display:flex;flex-direction:column;gap:1px}
.sl-card-name{font-size:12px;font-weight:700;color:#4a3b2a;display:flex;align-items:center;gap:5px;flex-wrap:wrap;min-width:0}
.sl-card-sub{font-size:9.5px;color:#9a8668;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sl-card-note{margin:6px 0 0;font-size:10.5px;line-height:1.6;color:#7c6a52}
.sl-card-text{margin:3px 0 0;font-size:11.5px;line-height:1.65;color:#5d4a33}
.sl-card-quote{margin:6px 0 0;font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC","SimSun",serif;font-size:12px;line-height:1.65;color:#6d5942}
.sl-card-keep .sl-keep-pic{flex:0 0 auto;width:38px;height:38px;border-radius:9px;object-fit:cover;display:block;background:#f3e8d3;border:1px solid #e2d2b5}
.sl-keep-emoji{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:38px;height:38px;border-radius:9px;
  background:#f5ebd8;border:1px solid #e2d2b5;font-size:20px;line-height:1}
.sl-badge{display:inline-flex;align-items:center;height:16px;padding:0 6px;border-radius:99px;background:#f3e2c4;border:1px solid #dcc096;
  color:#8a6638;font-style:normal;font-size:9px;font-weight:700;letter-spacing:.04em}
.sl-badge-soft{background:#f5efe1;border-color:#e3d6bd;color:#937d5c;font-weight:600}
.sl-story-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding-top:8px;border-top:1px dashed rgba(176,146,102,.4)}
.sl-story-more{font-size:10.5px;color:#a08a68}
.sl-story-actions{display:flex;align-items:center;gap:8px;margin-left:auto;flex-wrap:wrap}

/* —— 记忆相册 —— */
.sl-page{display:flex;flex-direction:column;gap:10px;padding-bottom:2px}
.sl-album-page .sl-story{margin-top:1px}
.sl-page-head{display:flex;flex-direction:column;gap:2px;padding:1px 2px 0}
.sl-page-head h3{margin:0;font-family:"Songti SC","STSong","SimSun",serif;font-size:19px;font-weight:800;color:#3f3428;letter-spacing:.05em}
.sl-page-head p{margin:0;font-size:11px;line-height:1.6;color:#94805f}
.sl-page-head-row{flex-direction:row;align-items:center;gap:10px;flex-wrap:wrap}
.sl-page-titles{display:flex;flex-direction:column;gap:2px;min-width:0}
.sl-album{display:grid;grid-template-columns:repeat(auto-fill,minmax(178px,1fr));gap:11px;padding:4px 2px 2px}
.sl-album-card{position:relative;display:flex;flex-direction:column;gap:0;padding:8px 8px 9px;border-radius:4px 4px 9px 9px;
  border:1px solid #e3d4b8;background:linear-gradient(180deg,#fffdf8 0%,#fbf5e8 100%);text-align:left;cursor:pointer;font-family:inherit;
  box-shadow:0 6px 14px rgba(92,66,32,.13),0 1px 0 rgba(255,255,255,.8) inset;transition:transform .15s ease,box-shadow .15s ease;transform:rotate(-.5deg)}
.sl-album-card:nth-child(even){transform:rotate(.6deg)}
.sl-album-card:hover{transform:translateY(-2px) rotate(0);box-shadow:0 10px 20px rgba(92,66,32,.2),0 1px 0 rgba(255,255,255,.8) inset}
.sl-album-card.sl-album-unseen{border-color:#d8b98a}
.sl-album-photo{position:relative;display:block;width:100%;aspect-ratio:4/3;border-radius:2px;overflow:hidden;background:#eee2c9;
  border:1px solid #e8dcc4;box-shadow:inset 0 0 0 3px rgba(255,253,247,.7)}
.sl-album-img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}
.sl-album-fallback{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:28px;opacity:.55}
.sl-album-new{position:absolute;left:6px;top:6px;z-index:2;padding:2px 7px;border-radius:99px;background:rgba(255,250,240,.94);
  border:1px solid #d9b98c;color:#9a6a3c;font-size:9px;font-weight:700;letter-spacing:.05em;box-shadow:0 2px 5px rgba(90,60,30,.14)}
.sl-album-info{display:flex;flex-direction:column;gap:1px;padding:7px 2px 0;min-width:0}
.sl-album-title{font-family:"Songti SC","STSong","SimSun",serif;font-size:13px;font-weight:800;color:#4a3b2a;letter-spacing:.02em;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sl-album-sub{font-size:9.5px;color:#a08a68;letter-spacing:.03em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sl-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;text-align:center;padding:26px 18px;
  border:1px dashed rgba(170,140,96,.48);border-radius:13px;background:linear-gradient(180deg,rgba(255,253,247,.85),rgba(250,245,233,.8))}
.sl-empty-art{font-size:30px;line-height:1;opacity:.65;margin-bottom:2px;filter:grayscale(.25)}
.sl-empty b{font-family:"Songti SC","STSong","SimSun",serif;font-size:14.5px;color:#5a4832;letter-spacing:.03em}
.sl-empty p{margin:0;max-width:320px;font-size:11px;line-height:1.7;color:#9a8668}
.sl-root-empty .sl-empty{flex:1 1 auto;margin:10px 14px 14px}

/* —— 它去过的地方（地图） —— */
.sl-map-wrap{display:flex;flex-direction:column;gap:9px}
.sl-map{position:relative;width:100%;max-width:640px;margin:0 auto;aspect-ratio:2/1;border-radius:11px;overflow:hidden;
  border:1px solid #dcc8a2;background:radial-gradient(90% 90% at 42% 36%,#f7efdc,#eadcbf 70%,#e2d0ad 100%);
  box-shadow:0 8px 20px rgba(92,66,32,.16),inset 0 0 0 4px rgba(255,252,244,.5)}
.sl-map-bg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;z-index:0;opacity:.94}
.sl-map-veil{position:absolute;inset:0;z-index:1;pointer-events:none;
  background:radial-gradient(90% 90% at 50% 50%,rgba(255,250,238,0) 40%,rgba(250,241,224,.24) 100%),linear-gradient(180deg,rgba(255,250,240,.16),rgba(255,250,240,0) 35%)}
.sl-pin{position:absolute;z-index:3;transform:translate(-50%,-50%);display:flex;flex-direction:column;align-items:center;gap:2px;
  border:0;background:transparent;padding:2px;cursor:pointer;font-family:inherit;color:#5b4630}
.sl-pin-dot{position:relative;display:block;width:11px;height:11px;border-radius:50% 50% 50% 0;background:#d58d54;border:1.5px solid #fffaf0;
  transform:rotate(-45deg);box-shadow:0 2px 4px rgba(80,50,20,.35),0 0 0 1px rgba(180,110,60,.55);transition:transform .14s ease}
.sl-pin-name{display:inline-flex;align-items:center;height:20px;padding:0 7px;border-radius:99px;background:rgba(255,252,245,.94);
  border:1px solid rgba(170,140,96,.42);font-size:9.5px;font-weight:700;letter-spacing:.02em;white-space:nowrap;
  box-shadow:0 2px 5px rgba(90,65,30,.14);opacity:0;transform:translateY(-1px);transition:opacity .14s ease;pointer-events:none}
.sl-pin:hover .sl-pin-name,.sl-pin:focus-visible .sl-pin-name,.sl-pin.sl-on .sl-pin-name{opacity:1}
.sl-pin:hover .sl-pin-dot,.sl-pin.sl-on .sl-pin-dot{transform:rotate(-45deg) scale(1.22)}
.sl-pin.sl-on .sl-pin-dot{background:#c47a44;box-shadow:0 2px 5px rgba(80,50,20,.4),0 0 0 3px rgba(213,141,84,.22)}
.sl-map-empty{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);z-index:3;display:flex;flex-direction:column;align-items:center;gap:4px;
  padding:12px 18px;border-radius:11px;background:rgba(255,252,245,.92);border:1px dashed rgba(170,140,96,.5);text-align:center;
  box-shadow:0 6px 16px rgba(92,66,32,.12);max-width:78%}
.sl-map-empty b{font-family:"Songti SC","STSong","SimSun",serif;font-size:13px;color:#5a4832}
.sl-map-empty small{font-size:10px;color:#9a8668;line-height:1.5}
.sl-visit-card{display:flex;flex-direction:column;gap:7px;padding:9px 11px;border-radius:11px;border:1px solid #e3d4b8;
  background:linear-gradient(180deg,#fffdf8,#fbf5e8);box-shadow:0 4px 10px rgba(92,66,32,.1)}
.sl-visit-main{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}
.sl-visit-name{font-family:"Songti SC","STSong","SimSun",serif;font-size:15px;font-weight:800;color:#4a3b2a;letter-spacing:.03em}
.sl-visit-sub{font-size:10px;color:#9a8668}
.sl-visit-list{display:flex;flex-wrap:wrap;gap:5px}
.sl-visit-chip{display:inline-flex;align-items:center;height:24px;padding:0 9px;border-radius:99px;border:1px solid #e2d2b5;
  background:#fffdf8;color:#7c6a52;font-size:10px;font-weight:600;cursor:pointer;transition:background .12s ease,border-color .12s ease,color .12s ease}
.sl-visit-chip:hover{background:#fbf3e4;border-color:#d3b98d}
.sl-visit-chip.sl-on{background:#f6ecd8;border-color:#cdb48a;color:#6f552f}

/* —— 物件架 —— */
.sl-shelf{position:relative;padding:14px 14px 0;border-radius:13px 13px 6px 6px;border:1px solid #e0cfb2;
  background:linear-gradient(180deg,#fbf4e4 0%,#f6ecd8 62%,#f0e3ca 100%);box-shadow:0 8px 18px rgba(92,66,32,.12),0 1px 0 rgba(255,255,255,.7) inset;
  overflow:hidden}
.sl-shelf-board{min-height:86px;display:flex;align-items:flex-end;justify-content:flex-start;gap:14px;flex-wrap:wrap;padding:0 6px 9px}
.sl-shelf-item{display:flex;flex-direction:column;align-items:center;gap:4px;width:64px}
.sl-shelf-pic{width:50px;height:50px;border-radius:9px;object-fit:cover;display:block;background:#fffdf8;border:1px solid #e2d2b5;
  box-shadow:0 4px 9px rgba(92,66,32,.16),0 1px 0 rgba(255,255,255,.8) inset}
.sl-shelf-emoji{display:inline-flex;align-items:center;justify-content:center;width:50px;height:50px;border-radius:9px;background:#fffdf8;
  border:1px solid #e2d2b5;font-size:25px;line-height:1;box-shadow:0 4px 9px rgba(92,66,32,.16)}
.sl-shelf-name{font-size:9.5px;color:#6f5b42;font-weight:600;max-width:64px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sl-shelf-empty{display:flex;align-items:center;justify-content:center;width:100%;min-height:70px;font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC","SimSun",serif;
  font-size:12px;color:#a08a68;letter-spacing:.04em}
.sl-shelf-ledge{height:11px;margin:0 -14px;background:linear-gradient(180deg,#c9a375 0%,#b98f62 55%,#a67e54 100%);
  border-top:1px solid #d9b98c;box-shadow:0 3px 6px rgba(70,45,20,.22),0 1px 0 rgba(255,240,215,.35) inset}
.sl-shelf-count{display:flex;align-items:baseline;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:0 2px;font-size:10.5px;color:#8a765b}
.sl-shelf-count small{font-size:9.5px;color:#a89474}
.sl-keeps{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:8px;padding:1px 0 2px}
.sl-keep{display:flex;align-items:center;gap:9px;padding:7px 8px;border-radius:11px;border:1px solid #e6d8be;
  background:linear-gradient(180deg,#fffdf8,#fbf4e6);box-shadow:0 3px 8px rgba(100,72,32,.08);transition:border-color .12s ease,box-shadow .12s ease}
.sl-keep.sl-on{border-color:#d3b98d;box-shadow:0 4px 10px rgba(110,80,40,.12),0 1px 0 rgba(255,255,255,.8) inset}
.sl-keep-pic{flex:0 0 auto;width:46px;height:46px;border-radius:9px;background:#f5ebd8;border:1px solid #e6d8be;overflow:hidden;
  display:flex;align-items:center;justify-content:center}
.sl-keep-img{width:100%;height:100%;object-fit:cover;display:block}
.sl-keep-info{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:1px}
.sl-keep-name{display:flex;align-items:center;gap:5px;flex-wrap:wrap;font-size:12px;font-weight:700;color:#4a3b2a;min-width:0}
.sl-keep-note{font-size:9.5px;color:#9a8668;line-height:1.45;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.sl-keep .sl-btn{flex:0 0 auto;height:28px;padding:0 10px;font-size:10.5px}

/* —— 轻提示条（面板内） —— */
.sl-flash{position:absolute;left:50%;bottom:12px;z-index:50;transform:translateX(-50%);max-width:calc(100% - 40px);
  padding:6px 14px;border-radius:99px;background:rgba(64,48,30,.9);color:#fff8ea;font-size:11px;font-weight:600;letter-spacing:.02em;
  box-shadow:0 8px 20px rgba(40,28,12,.3);pointer-events:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;
  animation:sl-flash-in .18s ease-out both}
@keyframes sl-flash-in{from{opacity:0;transform:translate(-50%,5px)}to{opacity:1;transform:translate(-50%,0)}}
.sl-img{display:block}

/* ================= V3.1：轻文本手账 · 摆件 · 旅行邮局 ================= */

/* —— 页签：5 项时允许换行；窄屏更紧凑 —— */
.sl-tabs{flex-wrap:wrap;gap:4px 6px;padding:7px 12px 6px}
.sl-tab{height:27px;padding:0 10px}

/* —— 玄关小架：只摆真摆出来的物件（最多 3 件），在场景底部的纸面/木沿上 —— */
.sl-decor{align-self:flex-end;display:flex;flex-direction:column;gap:0;width:max-content;max-width:100%;margin:0 2px 0 auto;
  padding:4px 9px 0;border-radius:10px 10px 4px 4px;border:1px solid rgba(170,140,96,.36);
  background:linear-gradient(180deg,rgba(255,252,245,.9),rgba(247,238,220,.92));
  box-shadow:0 5px 14px rgba(92,66,32,.14),0 1px 0 rgba(255,255,255,.75) inset;animation:sl-fade-in .22s ease-out both}
.sl-scene-away .sl-decor{align-self:center;margin:0 auto}
.sl-decor-board{display:flex;align-items:flex-end;gap:7px;padding:2px 3px 5px}
.sl-decor-item{display:inline-flex;align-items:center;justify-content:center;width:40px;height:40px;border-radius:9px;
  background:#fffdf8;border:1px solid #e2d2b5;box-shadow:0 3px 7px rgba(92,66,32,.16),0 1px 0 rgba(255,255,255,.8) inset;overflow:hidden}
.sl-decor-img{width:100%;height:100%;object-fit:cover;display:block}
.sl-decor-emoji{display:inline-flex;align-items:center;justify-content:center;width:100%;height:100%;font-size:21px;line-height:1;background:#f7eedc}
.sl-decor-ledge{height:6px;margin:0 -9px;border-radius:0 0 4px 4px;background:linear-gradient(180deg,#c9a375,#a67e54);
  box-shadow:0 2px 4px rgba(70,45,20,.22),0 1px 0 rgba(255,240,215,.35) inset}

/* —— 拆包 / 翻页轻反馈（不阻塞；reduced-motion 下直接显示结果） —— */
.sl-parcel.sl-parcel-opening .sl-parcel-box{animation:sl-box-lift .3s cubic-bezier(.2,.9,.3,1.2) both}
.sl-parcel.sl-parcel-opening .sl-parcel-tag{animation:sl-tag-swing .32s ease-out both}
.sl-parcel.sl-parcel-opening .sl-parcel-box-mark{animation:sl-mark-pop .3s ease-out both}
@keyframes sl-box-lift{0%{transform:rotate(-1.6deg) scale(1)}55%{transform:rotate(1.8deg) scale(1.04) translateY(-3px)}100%{transform:rotate(-1.6deg) scale(1.05) translateY(-4px)}}
@keyframes sl-tag-swing{0%{transform:rotate(5deg)}50%{transform:rotate(-8deg)}100%{transform:rotate(2deg)}}
@keyframes sl-mark-pop{0%{transform:scale(1)}50%{transform:scale(1.14)}100%{transform:scale(1)}}
.sl-story{animation:sl-paper-in .3s cubic-bezier(.2,.9,.3,1.05) both}
@keyframes sl-paper-in{0%{opacity:0;transform:translateY(9px) scale(.988)}100%{opacity:1;transform:none}}
.sl-story-open{display:flex;flex-direction:column;gap:8px;margin-top:2px;padding-top:9px;border-top:1px dashed rgba(176,146,102,.42);
  animation:sl-open-in .24s ease-out both}
@keyframes sl-open-in{0%{opacity:0;transform:translateY(-4px)}100%{opacity:1;transform:none}}
.sl-story-open .sl-lines{margin-top:1px}

/* —— 紧凑手账：题名 + 1 句（优先便条）+ 同伴/物件小图 —— */
.sl-story-main{gap:0}
.sl-story-title{margin:0 0 6px}
.sl-lead{display:flex;align-items:flex-start;flex-wrap:wrap;gap:6px;padding:1px 0 1px 11px;border-left:3px solid rgba(213,141,84,.55)}
.sl-lead-text{margin:0;font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC","SimSun",serif;font-size:14.5px;line-height:1.72;color:#4c3c2b;
  letter-spacing:.01em;word-break:break-word}
.sl-lead-tag{flex:0 0 auto;display:inline-flex;align-items:center;height:17px;padding:0 7px;border-radius:99px;margin-top:4px;
  background:rgba(255,253,247,.8);border:1px solid rgba(176,146,102,.45);color:#9a8768;font-style:normal;font-size:9px;letter-spacing:.04em}
.sl-peeks{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}
.sl-peek{display:inline-flex;align-items:center;gap:5px;height:32px;max-width:150px;padding:2px 9px 2px 3px;border-radius:99px;
  background:linear-gradient(180deg,#fffdf8,#fbf4e6);border:1px solid #e6d8be;box-shadow:0 2px 5px rgba(100,72,32,.08);color:#5d4a33}
.sl-peek-pic{flex:0 0 auto;width:26px;height:26px;border-radius:50%;object-fit:cover;display:block;background:#f3e8d3;border:1px solid #e6d8be}
.sl-peek-emoji{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:50%;
  background:#f7eedc;border:1px solid #e6d8be;font-size:15px;line-height:1}
.sl-peek-name{font-size:10.5px;font-weight:600;color:#6a5741;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.sl-story-toggle{flex:0 0 auto}
.sl-story-expanded .sl-story-foot{border-top-color:rgba(176,146,102,.5)}

/* —— 邮局首页 —— */
.sl-post{display:flex;flex-direction:column;gap:9px;padding-bottom:2px}
.sl-post-head{display:flex;align-items:center;justify-content:space-between;gap:6px 8px;flex-wrap:wrap;padding:1px 2px 0}
.sl-post-head-right{display:flex;align-items:center;justify-content:flex-end;gap:6px;flex-wrap:wrap;margin-left:auto}
.sl-post-progress{display:inline-flex;align-items:center;height:27px;padding:0 10px;border-radius:99px;background:#fffdf8;border:1px solid #e6d8be;
  color:#7a664c;font-size:10.5px;font-weight:700;letter-spacing:.02em;font-variant-numeric:tabular-nums;white-space:nowrap}
.sl-post-heading{display:flex;align-items:center;gap:7px;min-width:0}
.sl-post-ico{font-size:17px;line-height:1;filter:saturate(.85)}
.sl-post-title{margin:0;font-family:"Songti SC","STSong","SimSun",serif;font-size:20px;line-height:1.2;font-weight:800;color:#3f3428;letter-spacing:.05em}
.sl-post-stamps{flex:0 0 auto;display:inline-flex;align-items:center;gap:6px;height:29px;padding:0 11px 0 8px;border-radius:99px;
  background:linear-gradient(180deg,#fffdf7,#f6ecd8);border:1px solid #dcc9a6;color:#6f552f;font-size:11.5px;font-weight:800;letter-spacing:.02em;
  box-shadow:0 2px 5px rgba(110,80,40,.1),0 1px 0 rgba(255,255,255,.8) inset}
.sl-post-stamps:before{content:"邮";display:inline-flex;align-items:center;justify-content:center;width:17px;height:19px;border-radius:2px;
  border:1px dashed rgba(180,120,70,.75);background:#fbf1df;color:#b46f3e;font-family:"Songti SC","STSong","SimSun",serif;font-size:10px;
  font-weight:800;line-height:1;transform:rotate(-4deg)}
.sl-post-hero{position:relative;flex:0 0 auto;min-height:168px;border-radius:13px;overflow:hidden;border:1px solid rgba(170,140,96,.4);
  background:radial-gradient(90% 90% at 35% 35%,#f7eedb,#ead9ba 75%,#e4d0ac 100%);
  box-shadow:0 9px 22px rgba(92,66,32,.16),0 1px 0 rgba(255,255,255,.7) inset}
.sl-post-hero-img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block;z-index:0}
.sl-post-hero-veil{position:absolute;inset:0;z-index:1;pointer-events:none;
  background:linear-gradient(90deg,rgba(255,250,238,.94) 0%,rgba(255,250,238,.82) 40%,rgba(255,250,238,.3) 76%,rgba(255,250,238,.06) 100%)}
.sl-post-hero-body{position:relative;z-index:2;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;
  min-height:168px;padding:12px 15px}
.sl-post-hero-main{flex:1 1 190px;min-width:0;display:flex;flex-direction:column;gap:3px}
.sl-post-badge{align-self:flex-start;display:inline-flex;align-items:center;gap:4px;padding:2px 9px;border-radius:99px;
  background:linear-gradient(180deg,#fbe9c9,#f6dfb6);border:1px solid #d9b35c;color:#8a5a1c;font-size:9.5px;font-weight:800;letter-spacing:.1em;
  box-shadow:0 2px 4px rgba(160,110,40,.14);transform:rotate(-1.5deg)}
.sl-post-badge:before{content:"✦";font-size:8px;line-height:1}
.sl-post-feature-name{font-family:"Songti SC","STSong","SimSun",serif;font-size:24px;line-height:1.22;font-weight:800;color:#3a3024;letter-spacing:.04em;
  text-shadow:0 1px 0 rgba(255,255,255,.6)}
.sl-post-feature-sub{font-size:10.5px;color:#8a7659;letter-spacing:.06em}
.sl-post-feature-line{margin:3px 0 0;max-width:330px;font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC","SimSun",serif;font-size:12.5px;line-height:1.65;color:#5d4a33}
.sl-post-feature-card{position:relative;flex:0 0 116px;padding:5px 5px 6px;border-radius:3px;background:#fffdf8;border:1px solid #e2d2b5;
  box-shadow:0 7px 16px rgba(80,55,30,.22),0 1px 0 rgba(255,255,255,.8) inset;transform:rotate(2deg)}
.sl-post-feature-card:before{content:"";position:absolute;left:50%;top:-6px;width:36px;height:11px;margin-left:-18px;transform:rotate(-3deg);
  background:rgba(236,222,190,.92);border-left:1px dashed rgba(150,120,78,.35);border-right:1px dashed rgba(150,120,78,.35);box-shadow:0 1px 2px rgba(90,65,30,.14)}
.sl-post-feature-img{width:100%;height:82px;object-fit:cover;display:block;border-radius:1px;background:#eee2c9}
.sl-post-feature-emoji{display:flex;align-items:center;justify-content:center;width:100%;height:82px;background:#f4ead4;font-size:32px;line-height:1}
.sl-post-feature-rar{position:absolute;left:9px;top:9px;padding:1px 6px;border-radius:99px;background:rgba(255,250,240,.94);border:1px solid #d9b35c;
  color:#8a5a1c;font-size:8px;font-weight:800;letter-spacing:.06em}
.sl-post-actions{display:flex;gap:8px}
.sl-post-btn{flex:1 1 0;height:38px;font-size:12.5px;letter-spacing:.04em}
.sl-post-short{padding:5px 9px;border-radius:9px;border:1px dashed rgba(200,130,80,.45);background:rgba(255,238,222,.72);color:#9a5a34;
  font-size:10.5px;text-align:center;letter-spacing:.02em}
.sl-post-beginner{padding:5px 10px;border-radius:9px;border:1px solid rgba(190,155,100,.4);background:linear-gradient(180deg,#fffdf7,#faf3e3);
  color:#7f6339;font-size:10.5px;text-align:center;letter-spacing:.02em;font-variant-numeric:tabular-nums}
.sl-pity{display:flex;flex-direction:column;gap:7px;padding:9px 11px;border-radius:11px;border:1px solid #e6d8be;
  background:linear-gradient(180deg,#fffdf8,#fbf4e6);box-shadow:0 3px 8px rgba(100,72,32,.07)}
.sl-pity-item{display:flex;flex-direction:column;gap:4px}
.sl-pity-top{display:flex;align-items:baseline;gap:7px;flex-wrap:wrap}
.sl-pity-label{font-size:10.5px;font-weight:800;color:#5f4c36;letter-spacing:.03em}
.sl-pity-num{font-size:11px;font-weight:800;color:#4a3b2a;font-variant-numeric:tabular-nums}
.sl-pity-hint{margin-left:auto;font-size:9.5px;color:#a08a68;letter-spacing:.02em}
.sl-pity-bar{display:block;height:5px;border-radius:99px;background:#f0e6d3;overflow:hidden;box-shadow:inset 0 1px 1px rgba(120,90,50,.1)}
.sl-pity-bar i{display:block;height:100%;border-radius:99px;background:linear-gradient(90deg,#e5b76f,#d58d54);transition:width .25s ease}
.sl-pity-item[data-sl-pity-row="ssr"] .sl-pity-bar i{background:linear-gradient(90deg,#e7c16f,#d9a84e)}
.sl-guarantee{align-self:flex-start;display:inline-flex;align-items:center;gap:4px;height:21px;padding:0 9px;border-radius:99px;
  background:#f5edda;border:1px solid #e2d2b5;color:#8a6d45;font-size:9.5px;font-weight:700;letter-spacing:.03em}
.sl-guarantee:before{content:"✦";font-size:8px;line-height:1;color:#c9a35a}
.sl-guarantee.sl-on{background:#fbe9c9;border-color:#d9b35c;color:#8a5a1c;box-shadow:0 2px 5px rgba(160,110,40,.14)}
.sl-post-links{display:flex;align-items:center;gap:8px;padding:0 1px}
.sl-post-links .sl-btn{flex:0 0 auto;height:29px;padding:0 15px;font-size:11.5px}
.sl-post-rules{animation:sl-open-in .22s ease-out both}
.sl-rules-card{display:flex;flex-direction:column;gap:5px;padding:10px 12px;border-radius:11px;border:1px dashed #dcc9a6;
  background:linear-gradient(180deg,#fffdf7,#faf4e5);box-shadow:0 3px 8px rgba(100,72,32,.06)}
.sl-rules-row{display:flex;align-items:flex-start;gap:8px;font-size:10.5px;line-height:1.6}
.sl-rules-k{flex:0 0 58px;color:#9a8668;font-weight:700;letter-spacing:.02em}
.sl-rules-v{flex:1 1 auto;min-width:0;color:#5d4a33}
.sl-rules-row-beginner{padding:4px 7px;border-radius:7px;background:rgba(251,238,214,.75);border:1px dashed rgba(190,155,100,.45)}
.sl-rules-row-beginner .sl-rules-v{font-weight:700;color:#7f5a24}

/* —— 卡种 / 稀有度 / 光晕共用变量（V3.2：稀有度不再当卡种） —— */
.sl-rar-ssr{--rar:#d9b35c;--rar-soft:rgba(217,179,92,.32);--rar-ink:#8a5a1c;--rar-bg:#fbf3dc}
.sl-rar-sr{--rar:#b07fca;--rar-soft:rgba(176,127,202,.30);--rar-ink:#6c4a86;--rar-bg:#fbf1f8}
.sl-rar-r{--rar:#7fa9c4;--rar-soft:rgba(127,169,196,.28);--rar-ink:#3f6b86;--rar-bg:#f3f8fb}
.sl-kind-city{--kind-ink:#3f6b5a;--kind-bg:#eaf3ed;--kind-bd:#b9d2c5}
.sl-kind-friend{--kind-ink:#7a4f70;--kind-bg:#f8edf4;--kind-bd:#dcc0d0}
.sl-kind-object{--kind-ink:#7a5a2e;--kind-bg:#f8f0e0;--kind-bd:#e0cda8}
.sl-kind-other{--kind-ink:#6f5b42;--kind-bg:#f5edda;--kind-bd:#e2d2b5}
.sl-aura-ssr{--aura:#d9b35c;--aura-soft:rgba(217,179,92,.38);--aura-ink:#8a5a1c}
.sl-aura-sr{--aura:#a97bc4;--aura-soft:rgba(169,123,196,.36);--aura-ink:#6c4a86}
.sl-aura-r{--aura:#7fa9c4;--aura-soft:rgba(127,169,196,.34);--aura-ink:#3f6b86}

/* —— 拆信 / 翻牌仪式 overlay（V3.2） —— */
.sl-gacha-veil{padding:16px}
.sl-gacha-sheet{position:relative;width:min(660px,100%);max-height:100%;overflow-y:auto;padding:12px 13px 13px;
  border-radius:8px 8px 14px 14px;border:1px solid #d9c6a2;background:linear-gradient(180deg,#fffdf7,#fbf5e7);
  box-shadow:0 22px 48px rgba(45,32,16,.34),0 1px 0 rgba(255,255,255,.8) inset;
  animation:sl-rise .22s cubic-bezier(.2,.9,.3,1.1) both;scrollbar-width:thin;scrollbar-color:#d9c7a8 transparent}
.sl-ritual-sheet{width:min(660px,100%);border-color:var(--aura,#d9c6a2);
  box-shadow:0 0 0 1px var(--aura-soft,rgba(176,146,102,.22)),0 0 30px var(--aura-soft,rgba(176,146,102,.18)),0 22px 48px rgba(45,32,16,.34),0 1px 0 rgba(255,255,255,.8) inset}
.sl-ritual-sheet.sl-ten{width:min(660px,100%)}
.sl-ritual-sheet.sl-single{width:min(480px,100%)}
.sl-ritual-sheet.sl-aura-ssr{border-color:rgba(217,179,92,.8)}
.sl-ritual-sheet.sl-aura-sr{border-color:rgba(176,127,202,.8)}
.sl-ritual-sheet.sl-aura-r{border-color:rgba(127,169,196,.8)}
.sl-ritual-sheet.sl-done{padding-bottom:13px}
.sl-ritual-sheet.sl-done .sl-flip-grid{padding-bottom:0}

/* 封信阶段：暖色封信 + 火漆 + 按最高稀有度着色的光晕；必须点 pull-seal 才进翻牌 */
.sl-seal-stage{position:relative;display:flex;flex-direction:column;align-items:center;gap:8px;padding:10px 6px 5px}
.sl-seal-glow{position:absolute;left:50%;top:45%;width:calc(100% + 26px);height:calc(100% + 18px);transform:translate(-50%,-50%);border-radius:22px;pointer-events:none;
  background:radial-gradient(ellipse at 50% 50%,var(--aura-soft,rgba(217,179,92,.38)) 0%,var(--aura-soft,rgba(217,179,92,.38)) 42%,transparent 74%);
  filter:blur(3px);opacity:.94;animation:sl-glow-pulse 2.8s ease-in-out infinite}
@keyframes sl-glow-pulse{0%,100%{opacity:.6;transform:translate(-50%,-50%) scale(.96)}50%{opacity:1;transform:translate(-50%,-50%) scale(1.05)}}
.sl-seal-btn{position:relative;z-index:2;display:flex;flex-direction:column;align-items:center;gap:8px;width:100%;padding:0;border:0;background:none;cursor:pointer;font-family:inherit}
.sl-seal-img{display:block;width:100%;aspect-ratio:16/10;object-fit:cover;border-radius:13px;border:1px solid rgba(170,140,96,.45);
  background:#f6ead2;box-shadow:0 14px 30px rgba(80,55,30,.26),0 1px 0 rgba(255,255,255,.7) inset;transition:transform .2s ease,box-shadow .2s ease}
.sl-seal-btn:hover .sl-seal-img{transform:translateY(-2px) scale(1.006);box-shadow:0 18px 36px rgba(80,55,30,.3),0 0 0 3px var(--aura-soft,rgba(217,179,92,.38))}
.sl-seal-fallback{position:relative;display:block;width:100%;aspect-ratio:16/10;border-radius:13px;overflow:hidden;
  border:1px solid rgba(170,140,96,.45);background:linear-gradient(160deg,#fdf6e6 0%,#f6e8cc 55%,#efdcb8 100%);
  box-shadow:0 14px 30px rgba(80,55,30,.26),0 1px 0 rgba(255,255,255,.7) inset}
.sl-seal-fallback::before{content:"";position:absolute;inset:6% 7%;border-radius:7px;border:1px dashed rgba(170,130,80,.5);
  background:repeating-linear-gradient(45deg,rgba(210,185,140,.16) 0 6px,transparent 6px 12px)}
.sl-seal-flap{position:absolute;left:9%;right:9%;top:9%;height:44%;border-radius:6px 6px 50% 50%/6px 6px 22% 22%;
  background:linear-gradient(180deg,#f8edda,#efdcb8);border:1px solid rgba(170,140,96,.45);box-shadow:0 4px 10px rgba(110,80,40,.16)}
.sl-seal-wax{position:absolute;left:50%;top:48%;width:54px;height:54px;margin:-27px 0 0 -27px;border-radius:50%;
  background:radial-gradient(circle at 36% 30%,#d9735f,#b4453a 62%,#8d2f28 100%);border:2px solid rgba(120,45,35,.7);
  box-shadow:0 5px 12px rgba(90,30,20,.35),0 0 0 5px var(--aura-soft,rgba(217,179,92,.38))}
.sl-seal-wax::after{content:"邮";position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#fbe9d2;
  font-family:"Songti SC","STSong","SimSun",serif;font-size:21px;font-weight:800;transform:rotate(-6deg);text-shadow:0 1px 1px rgba(80,20,15,.4)}
.sl-seal-hint{font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC","SimSun",serif;font-size:13px;color:#7f6339;letter-spacing:.08em;
  padding:3px 12px;border-radius:99px;background:rgba(255,253,247,.86);border:1px dashed rgba(176,146,102,.5)}

/* 卡背 / 翻牌：先背面，data-sl-revealed=1 时 3D 翻到正面 */
.sl-ritual-body{position:relative;display:flex;flex-direction:column;gap:8px}
.sl-seal-burst{position:absolute;inset:0;z-index:6;pointer-events:none;border-radius:12px;
  background:radial-gradient(circle at 50% 36%,var(--aura-soft,rgba(217,179,92,.38)) 0%,rgba(255,250,235,.42) 40%,transparent 72%);
  animation:sl-seal-burst .42s ease-out both}
@keyframes sl-seal-burst{0%{opacity:0}30%{opacity:1}100%{opacity:0}}
.sl-gacha-head{display:flex;align-items:baseline;justify-content:space-between;gap:8px;padding:1px 34px 4px 3px}
.sl-gacha-head b{font-family:"Songti SC","STSong","SimSun",serif;font-size:17px;font-weight:800;color:#3f3428;letter-spacing:.08em}
.sl-gacha-head-sub{font-size:9.5px;color:#a08a68;letter-spacing:.02em;font-variant-numeric:tabular-nums}
.sl-flip-grid{display:grid;gap:8px;padding:1px 2px}
.sl-flip-grid-single{grid-template-columns:minmax(0,300px);justify-content:center;gap:0}
.sl-flip-grid-ten{grid-template-columns:repeat(5,minmax(0,1fr))}
.sl-flip-card{position:relative;display:block;width:100%;aspect-ratio:4/5;padding:0;border:0;background:none;font-family:inherit;cursor:pointer;
  perspective:900px;-webkit-tap-highlight-color:transparent;outline:none}
.sl-flip-card.sl-flip-single{width:min(300px,100%);aspect-ratio:8/9}
.sl-flip-card:focus-visible .sl-flip-inner{box-shadow:0 0 0 2px var(--aura,#c9a35a)}
.sl-flip-inner{position:absolute;inset:0;display:block;transform-style:preserve-3d;-webkit-transform-style:preserve-3d;
  transition:transform .4s cubic-bezier(.22,.8,.28,1);border-radius:10px}
.sl-flip-card.sl-revealed .sl-flip-inner{transform:rotateY(180deg)}
.sl-flip-card.sl-face-down .sl-flip-inner{transform:rotateY(0deg)}
.sl-flip-card.sl-face-down:hover .sl-flip-inner{transform:rotateY(-5deg) translateY(-2px)}
.sl-flip-face{position:absolute;inset:0;display:flex;flex-direction:column;border-radius:10px;overflow:hidden;
  backface-visibility:hidden;-webkit-backface-visibility:hidden;border:1px solid #e0d2b8;background:linear-gradient(180deg,#fffdf8,#faf3e3);
  box-shadow:0 5px 12px rgba(92,66,32,.13),0 1px 0 rgba(255,255,255,.8) inset}
.sl-flip-back{background:#f4ead6;align-items:stretch;justify-content:center}
.sl-flip-front{transform:rotateY(180deg);padding:5px 5px 6px;gap:4px}
.sl-flip-card.sl-flip-single .sl-flip-front{padding:8px 8px 10px;gap:6px}
.sl-flip-card.sl-rar-ssr.sl-revealed .sl-flip-front{border-color:#d9b35c;background:linear-gradient(180deg,#fffdf7,#fbf3dc);
  box-shadow:0 0 0 1px rgba(217,179,92,.55),0 0 20px rgba(217,179,92,.32),0 7px 16px rgba(160,120,40,.2),0 1px 0 rgba(255,255,255,.85) inset}
.sl-flip-card.sl-rar-sr.sl-revealed .sl-flip-front{border-color:#c9a0d8;background:linear-gradient(180deg,#fffdfc,#fbf2fa);
  box-shadow:0 0 0 1px rgba(176,127,202,.45),0 0 18px rgba(176,127,202,.26),0 6px 14px rgba(130,90,160,.18),0 1px 0 rgba(255,255,255,.8) inset}
.sl-flip-card.sl-rar-r.sl-revealed .sl-flip-front{border-color:#b9d0dd;background:linear-gradient(180deg,#fffdfb,#f4f9fc);
  box-shadow:0 0 0 1px rgba(127,169,196,.4),0 6px 14px rgba(90,130,160,.14),0 1px 0 rgba(255,255,255,.8) inset}
.sl-cardback-img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}
.sl-cardback-fallback{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;
  background:radial-gradient(circle at 50% 42%,rgba(255,250,238,.9) 0 26%,transparent 27%),
    repeating-linear-gradient(45deg,rgba(196,160,104,.23) 0 7px,transparent 7px 14px),
    repeating-linear-gradient(-45deg,rgba(196,160,104,.16) 0 7px,transparent 7px 14px),
    linear-gradient(160deg,#f6e8cb,#e9d4ad 70%,#e2c99c)}
.sl-cardback-fallback::before{content:"";position:absolute;inset:6%;border-radius:7px;border:1px dashed rgba(160,120,70,.55);box-shadow:inset 0 0 0 3px rgba(255,250,238,.5)}
.sl-cardback-fallback::after{content:"邮";position:relative;z-index:1;display:flex;align-items:center;justify-content:center;width:44%;aspect-ratio:1;border-radius:50%;
  background:radial-gradient(circle at 38% 30%,#d9735f,#b4453a 64%,#8d2f28 100%);border:2px solid rgba(120,45,35,.7);color:#fbe9d2;
  font-family:"Songti SC","STSong","SimSun",serif;font-size:24px;font-weight:800;transform:rotate(-5deg);box-shadow:0 5px 12px rgba(90,30,20,.3)}
.sl-gacha-art{position:relative;display:block;width:100%;aspect-ratio:4/3;border-radius:6px;overflow:hidden;background:#eee2c9;
  border:1px solid rgba(220,200,165,.7);box-shadow:inset 0 0 0 2px rgba(255,253,247,.55);flex:0 0 auto}
.sl-gacha-img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}
.sl-gacha-emoji{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:30px;line-height:1;
  background:radial-gradient(80% 80% at 40% 30%,#f6ead2,#e7d4b2);color:#8f7857}
.sl-gacha-rar{position:absolute;left:5px;top:5px;z-index:2;display:inline-flex;align-items:center;height:19px;padding:0 7px;border-radius:99px;
  font-size:9px;font-weight:800;letter-spacing:.05em;background:var(--rar-bg,#fffdf7);border:1px solid var(--rar,#dcc9a6);color:var(--rar-ink,#7a6448);
  box-shadow:0 2px 4px rgba(80,55,30,.14)}
.sl-gacha-kind{position:absolute;left:5px;bottom:5px;z-index:2;display:inline-flex;align-items:center;height:18px;padding:0 6px;border-radius:99px;
  font-size:8.5px;font-weight:800;letter-spacing:.03em;background:var(--kind-bg,#f5edda);border:1px solid var(--kind-bd,#e2d2b5);color:var(--kind-ink,#6f5b42);
  box-shadow:0 2px 4px rgba(80,55,30,.14)}
.sl-gacha-feat{position:absolute;right:5px;top:5px;z-index:2;display:inline-flex;align-items:center;height:19px;padding:0 7px;border-radius:99px;
  font-size:8.5px;font-weight:800;letter-spacing:.06em;background:linear-gradient(180deg,#fbe9c9,#f4d9a8);border:1px solid #d9b35c;color:#8a5a1c;
  box-shadow:0 2px 4px rgba(140,95,35,.18)}
.sl-gacha-info{display:flex;flex-direction:column;text-align:left;gap:2px;min-width:0;padding:0 1px;flex:1 1 auto}
.sl-gacha-name{font-size:11px;font-weight:700;color:#4a3b2a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.35}
.sl-flip-card.sl-flip-single .sl-gacha-name{font-family:"Songti SC","STSong","SimSun",serif;font-size:17px;font-weight:800;letter-spacing:.03em}
.sl-gacha-sub{font-size:9.5px;color:#9a8668;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sl-gacha-line{display:block;margin:2px 0 0;font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC","SimSun",serif;font-size:12.5px;line-height:1.62;color:#5d4a33}
.sl-gacha-tags{display:flex;align-items:center;flex-wrap:wrap;gap:4px;margin-top:2px}
.sl-gacha-tag{display:inline-flex;align-items:center;height:18px;padding:0 7px;border-radius:99px;
  font-size:8.5px;font-weight:800;letter-spacing:.03em;white-space:nowrap}
.sl-gacha-tag.sl-new{background:linear-gradient(180deg,#e9f0dc,#dbe7c8);border:1px solid #b9cda8;color:#4f6849}
.sl-gacha-tag.sl-dup{background:#f5edda;border:1px solid #e2d2b5;color:#8a6d45}
.sl-flip-card.sl-flip-single .sl-gacha-tag{height:21px;padding:0 9px;font-size:9.5px}
.sl-ritual-tools{display:flex;align-items:center;justify-content:center;margin-top:2px;padding:1px 0}
.sl-flip-all{height:31px;padding:0 22px;font-size:11.5px;letter-spacing:.04em}
.sl-gacha-sum{display:flex;flex-direction:column;gap:8px;margin-top:8px;padding-top:9px;border-top:1px dashed rgba(176,146,102,.42)}
.sl-summary{animation:sl-fade-in .22s ease-out both}
.sl-gacha-sum-line{display:flex;align-items:center;flex-wrap:wrap;gap:7px}
.sl-gacha-gain{display:inline-flex;align-items:center;height:25px;padding:0 10px;border-radius:99px;background:#f6edda;border:1px solid #e2d2b5;
  color:#7a5f3c;font-size:10.5px;font-weight:700;letter-spacing:.02em}
.sl-gacha-balance{display:inline-flex;align-items:center;height:25px;padding:0 10px;border-radius:99px;background:#fffdf7;border:1px solid #e6d8be;
  color:#6f5b42;font-size:10.5px;font-weight:700}
.sl-gacha-sum-actions{display:flex;align-items:center;justify-content:flex-end;gap:8px;flex-wrap:wrap}
.sl-gacha-sum-actions .sl-btn{height:34px;padding:0 18px;font-size:12px}
.sl-gacha-sum-actions .sl-btn-main{min-width:128px}
.sl-gacha-again-short{font-size:10px;color:#9a5a34;text-align:right;letter-spacing:.02em}

/* —— 邮册 overlay（V3.2：132 张 + 卡种/稀有度双筛选） —— */
.sl-album-sheet{position:relative;width:min(660px,100%);max-height:100%;overflow-y:auto;padding:13px 13px 13px;
  border-radius:8px 8px 14px 14px;border:1px solid #d9c6a2;background:linear-gradient(180deg,#fffdf7,#fbf5e7);
  box-shadow:0 22px 48px rgba(45,32,16,.34),0 1px 0 rgba(255,255,255,.8) inset;
  animation:sl-rise .22s cubic-bezier(.2,.9,.3,1.1) both;scrollbar-width:thin;scrollbar-color:#d9c7a8 transparent}
.sl-album-head{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;padding:1px 30px 9px 3px}
.sl-album-sheet-title{font-family:"Songti SC","STSong","SimSun",serif;font-size:17px;font-weight:800;color:#3f3428;letter-spacing:.07em}
.sl-album-collected{font-size:10.5px;color:#8a7659;letter-spacing:.03em;font-variant-numeric:tabular-nums}
.sl-album-filters{display:flex;flex-wrap:wrap;align-items:center;gap:5px;padding:0 2px 6px}
.sl-filter-label{font-size:9.5px;color:#9a8668;font-weight:800;letter-spacing:.08em;margin-right:1px;min-width:34px}
.sl-filter{display:inline-flex;align-items:center;height:26px;padding:0 10px;border-radius:99px;border:1px solid #e2d2b5;
  background:#fffdf8;color:#7c6a52;font-size:10.5px;font-weight:600;cursor:pointer;letter-spacing:.02em;font-variant-numeric:tabular-nums;
  transition:background .12s ease,border-color .12s ease,color .12s ease}
.sl-filter:hover{background:#fbf3e4;border-color:#d3b98d}
.sl-filter.sl-on{background:linear-gradient(180deg,#fbeed6,#f5e4c4);border-color:#cdb48a;color:#6f552f;box-shadow:0 2px 5px rgba(120,90,50,.1)}
.sl-album-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(104px,1fr));gap:8px;padding:1px 2px 2px}
.sl-album-empty{margin:2px 2px 4px}
.sl-acard{position:relative;display:flex;flex-direction:column;gap:3px;padding:5px 5px 6px;border-radius:9px;border:1px solid #e4d6bd;
  background:linear-gradient(180deg,#fffdf8,#faf3e4);text-align:left;cursor:pointer;font-family:inherit;
  box-shadow:0 3px 8px rgba(92,66,32,.09);transition:transform .12s ease,box-shadow .12s ease,border-color .12s ease}
.sl-acard:hover{transform:translateY(-2px);box-shadow:0 7px 14px rgba(92,66,32,.16);border-color:#d3b98d}
.sl-acard.sl-rar-sr{border-color:#dcc0cc}
.sl-acard.sl-rar-ssr{border-color:#d9b35c;background:linear-gradient(180deg,#fffdf7,#fbf3dd);box-shadow:0 3px 9px rgba(160,120,40,.16)}
.sl-acard-art{position:relative;display:block;width:100%;aspect-ratio:4/3;border-radius:6px;overflow:hidden;background:#efe3c9;border:1px solid #e8dcc4}
.sl-acard-img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}
.sl-acard-emoji{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:26px;line-height:1;
  background:radial-gradient(80% 80% at 40% 30%,#f6ead2,#e7d4b2);color:#8f7857}
.sl-acard-rar{position:absolute;left:4px;top:4px;z-index:2;display:inline-flex;align-items:center;height:17px;padding:0 6px;border-radius:99px;
  font-size:8px;font-weight:800;letter-spacing:.04em;background:var(--rar-bg,#fffdf7);border:1px solid var(--rar,#dcc9a6);color:var(--rar-ink,#7a6448)}
.sl-acard-kind{position:absolute;right:4px;top:4px;z-index:2;display:inline-flex;align-items:center;height:17px;padding:0 5px;border-radius:99px;
  font-size:8px;font-weight:800;letter-spacing:.02em;background:var(--kind-bg,#f5edda);border:1px solid var(--kind-bd,#e2d2b5);color:var(--kind-ink,#6f5b42);
  box-shadow:0 1px 3px rgba(80,55,30,.12)}
.sl-acard-name{font-size:10.5px;font-weight:700;color:#4a3b2a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:0 1px}
.sl-acard-times{font-size:8.5px;color:#a08a68;letter-spacing:.02em;padding:0 1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sl-acard.sl-owned .sl-acard-times{color:#7c8c5b;font-weight:700}
.sl-acard.sl-locked{border-style:dashed;background:linear-gradient(180deg,#fbf8f0,#f5efe2);box-shadow:none}
.sl-acard.sl-locked .sl-acard-art{filter:grayscale(1) brightness(.62) contrast(.85);opacity:.55}
.sl-acard.sl-locked .sl-acard-name{color:#9a8b74}
.sl-acard.sl-locked .sl-acard-rar,
.sl-acard.sl-locked .sl-acard-kind{opacity:.6}
.sl-card-focus{display:flex;align-items:flex-start;gap:16px;flex-wrap:wrap;padding:2px 2px 3px;animation:sl-fade-in .18s ease-out both}
.sl-card-focus-art{position:relative;flex:0 0 250px;max-width:100%;border-radius:8px;overflow:hidden;background:#efe3c9;
  border:1px solid #e2d2b5;box-shadow:0 9px 20px rgba(80,55,30,.2);aspect-ratio:4/3}
.sl-card-focus-img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}
.sl-card-focus-emoji{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:44px;line-height:1;
  background:radial-gradient(80% 80% at 40% 30%,#f6ead2,#e7d4b2);color:#8f7857}
.sl-card-focus-art.sl-locked{filter:grayscale(1) brightness(.64) contrast(.86);opacity:.7}
.sl-card-focus-info{flex:1 1 220px;min-width:0;display:flex;flex-direction:column;gap:3px;padding-top:2px}
.sl-card-focus-tags{display:flex;align-items:center;flex-wrap:wrap;gap:5px;margin-bottom:1px}
.sl-card-focus-rar{display:inline-flex;align-items:center;height:20px;padding:0 8px;border-radius:99px;
  font-size:9px;font-weight:800;letter-spacing:.05em;background:var(--rar-bg,#f5edda);border:1px solid var(--rar,#e2d2b5);color:var(--rar-ink,#8a6d45)}
.sl-card-focus-kind{display:inline-flex;align-items:center;height:20px;padding:0 8px;border-radius:99px;
  font-size:9px;font-weight:800;letter-spacing:.04em;background:var(--kind-bg,#f5edda);border:1px solid var(--kind-bd,#e2d2b5);color:var(--kind-ink,#6f5b42)}
.sl-card-focus-name{font-family:"Songti SC","STSong","SimSun",serif;font-size:22px;font-weight:800;color:#3f3428;letter-spacing:.04em;line-height:1.3}
.sl-card-focus-sub{font-size:10.5px;color:#8a7659;letter-spacing:.04em}
.sl-card-focus-line{margin:4px 0 0;font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC","SimSun",serif;font-size:14px;line-height:1.75;color:#5a472f}
.sl-card-focus-line.sl-muted{color:#a08a68;font-family:"Microsoft YaHei UI","Segoe UI",sans-serif;font-size:11px}
.sl-card-focus-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-top:10px;padding-top:8px;
  border-top:1px dashed rgba(176,146,102,.42)}
.sl-card-focus-times{font-size:10.5px;color:#7c6c54;font-weight:700;letter-spacing:.02em}

/* ───────────── V4：旅行小院世界 ───────────── */
.sl-world{display:flex;flex-direction:column;align-items:stretch;gap:6px;width:100%;max-width:600px;margin:0 auto;padding:0 0 2px}
.sl-world-top{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:26px;padding:0 2px}
.sl-world-say{display:flex;align-items:center;gap:6px;min-width:0;flex:1 1 auto;background:rgba(255,253,246,.94);border:1px solid rgba(176,146,102,.36);border-radius:999px;padding:5px 12px;font-size:12px;line-height:1.5;color:#5a472f;box-shadow:0 2px 6px rgba(90,70,40,.06)}
.sl-world-say > span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sl-world-dot{flex:0 0 auto;width:6px;height:6px;border-radius:50%;background:#e3a55a;box-shadow:0 0 0 3px rgba(227,165,90,.16);animation:sl-world-pulse 2.2s ease-in-out infinite}
@keyframes sl-world-pulse{0%,100%{transform:scale(1);opacity:.85}50%{transform:scale(1.25);opacity:1}}
.sl-world-chip{flex:0 0 auto;font-size:11px;font-weight:700;letter-spacing:.06em;color:#7a6240;background:rgba(255,250,238,.88);border:1px solid rgba(176,146,102,.34);border-radius:999px;padding:4px 10px;white-space:nowrap}
.sl-world-stage{position:relative;width:100%;max-width:560px;margin:0 auto;aspect-ratio:760/560;border-radius:16px;overflow:hidden;background:#f6e7c8;border:1px solid rgba(176,146,102,.5);box-shadow:0 10px 26px rgba(70,52,24,.16),0 1px 0 rgba(255,255,255,.6) inset}
.sl-world-stage .tg-stagewrap{position:absolute;inset:0}
.sl-stage-fallback{position:absolute;inset:0;overflow:hidden;background:#f6e7c8}
.sl-stage-bg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}
.sl-stage-bg-fallback{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:64px;background:linear-gradient(160deg,#f8efd9,#e8dcc0)}
.sl-pig-fallback{position:absolute;left:50%;bottom:8%;transform:translateX(-50%);font-size:58px;line-height:1;filter:drop-shadow(0 6px 6px rgba(80,60,30,.18));pointer-events:none}
.sl-world-hots{position:absolute;inset:0;z-index:6;pointer-events:none}
.sl-world .sl-hot-fallback,.sl-world .tg-hots .sl-hot-fallback{margin:0;padding:0;border:0;background:transparent;border-radius:10px;cursor:pointer;pointer-events:auto;z-index:7}
.sl-world .sl-hot-fallback:focus-visible{outline:2px dashed rgba(255,244,208,.95);outline-offset:2px}
/* V4 发现性：标准热点标签常显成小药丸（不再只能靠猜）；摸猪仍以短句/悬停提示。 */
.sl-world .tg-hot:not(.sl-hot-shark) .tg-hot-tag,
.sl-world .sl-hot-fallback:not(.sl-hot-shark) .tg-hot-tag{opacity:.94;transform:translate(-50%,-6px);background:rgba(255,253,246,.92);border:1px solid rgba(176,146,102,.36);color:#6b5335;font-size:10.5px;font-weight:700;padding:3px 8px;box-shadow:0 2px 6px rgba(90,70,40,.12);transition:opacity .14s,background .14s,border-color .14s}
.sl-world .tg-hot:hover .tg-hot-tag,.sl-world .tg-hot:focus-visible .tg-hot-tag,.sl-world .tg-hot.on .tg-hot-tag,
.sl-world .sl-hot-fallback:hover .tg-hot-tag,.sl-world .sl-hot-fallback:focus-visible .tg-hot-tag,.sl-world .sl-hot-fallback.sl-on .tg-hot-tag{opacity:1;background:rgba(255,253,246,.99);border-color:rgba(176,146,102,.62)}
.sl-world .sl-hot-fallback.sl-hot-shark .tg-hot-tag{opacity:0}
.sl-world .sl-hot-fallback.sl-hot-shark:hover .tg-hot-tag,.sl-world .sl-hot-fallback.sl-hot-shark:focus-visible .tg-hot-tag,.sl-world .sl-hot-fallback.sl-hot-shark.sl-on .tg-hot-tag{opacity:1}
/* 玄关小架子：标一个「玄关」小签 + 木质搁板 + 最多 3 件摆出的物件；不挡热点。 */
.sl-world-decor{position:absolute;left:3%;top:3%;z-index:4;display:flex;align-items:flex-start;gap:4px;width:max-content;max-width:48%;pointer-events:none}
.sl-world-decor-label{flex:0 0 auto;margin-top:2px;font-size:9px;font-weight:700;letter-spacing:.1em;color:#8a7659;background:rgba(255,250,238,.92);border:1px solid rgba(176,146,102,.34);border-radius:6px;padding:2px 5px;box-shadow:0 2px 5px rgba(90,70,40,.08)}
.sl-world-decor .sl-decor{align-self:auto;display:flex;flex-direction:column;gap:0;width:auto;max-width:none;margin:0;padding:5px 6px 3px;border-radius:10px;border:1px solid rgba(170,140,96,.44);background:linear-gradient(180deg,rgba(255,252,245,.94),rgba(247,238,220,.96));box-shadow:0 5px 14px rgba(92,66,32,.18),0 1px 0 rgba(255,255,255,.75) inset;animation:none}
.sl-world-decor .sl-decor-board{display:flex;align-items:flex-end;flex-wrap:nowrap;gap:5px;max-width:none;padding:0 1px 4px;background:transparent;border:0;box-shadow:none;border-radius:0}
.sl-world-decor .sl-decor-item{flex:0 0 auto;width:30px;height:30px;border-radius:7px;box-shadow:0 2px 4px rgba(70,52,24,.16)}
.sl-world-decor .sl-decor-img{width:100%;height:100%;object-fit:contain}
.sl-world-decor .sl-decor-emoji{font-size:16px}
.sl-world-decor .sl-decor-ledge{display:block;height:4px;margin:0 -5px;border-radius:0 0 3px 3px;background:linear-gradient(180deg,#c9a375,#a67e54);box-shadow:0 2px 4px rgba(70,45,20,.22),0 1px 0 rgba(255,240,215,.35) inset}
.sl-world-objs{position:absolute;inset:0;z-index:7;pointer-events:none}
.sl-obj-hot{position:absolute;display:flex;align-items:center;justify-content:center;border:0;background:transparent;padding:0;cursor:pointer;pointer-events:auto;border-radius:14px;transition:filter .15s}
.sl-obj-hot:hover{filter:brightness(1.05)}
.sl-obj-hot:focus-visible{outline:2px dashed rgba(255,244,208,.95);outline-offset:3px}
.sl-obj-hot:disabled{cursor:default;opacity:.78}
.sl-obj-art{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;display:block;filter:drop-shadow(0 5px 5px rgba(70,50,25,.24));pointer-events:none}
.sl-obj-emoji{display:flex;align-items:center;justify-content:center;width:100%;height:100%;font-size:30px;line-height:1;filter:drop-shadow(0 4px 4px rgba(70,50,25,.2))}
.sl-obj-tag{position:absolute;left:50%;bottom:100%;transform:translate(-50%,-2px);white-space:nowrap;background:rgba(255,253,246,.97);border:1px solid rgba(176,146,102,.45);border-radius:999px;color:#5a472f;font-size:10.5px;font-weight:700;padding:2px 8px;opacity:0;transition:opacity .14s;pointer-events:none;box-shadow:0 2px 6px rgba(90,70,40,.12)}
.sl-obj-hot:hover .sl-obj-tag,.sl-obj-hot:focus-visible .sl-obj-tag,.sl-obj-hot.sl-obj-labelled .sl-obj-tag{opacity:1}
.sl-obj-hot.sl-obj-ghost{border-radius:12px}
.sl-obj-hot.sl-obj-ghost .sl-obj-tag{opacity:0}
.sl-obj-hot.sl-obj-ghost:hover .sl-obj-tag,.sl-obj-hot.sl-obj-ghost:focus-visible .sl-obj-tag{opacity:1}
.sl-obj-hot.sl-obj-busy{animation:sl-obj-pulse 1s ease-in-out infinite}
@keyframes sl-obj-pulse{0%,100%{transform:translate(-50%,-50%) scale(1)}50%{transform:translate(-50%,-50%) scale(1.06)}}
/* 状态/热点类：让世界根与热点的状态类都有明确规则，也方便自动截图定位。 */
.sl-world-home .sl-world-chip{color:#7a6240}
.sl-world-return .sl-world-chip{color:#a35d3d;border-color:rgba(200,130,80,.42);background:rgba(255,246,236,.92)}
.sl-world-away .sl-world-chip{color:#5f7890;border-color:rgba(120,150,180,.42);background:rgba(246,250,255,.9)}
.sl-place-room .sl-world-stage,.sl-place-yard .sl-world-stage,.sl-place-train .sl-world-stage,.sl-place-city .sl-world-stage{background-color:#f6e7c8}
.sl-world-away .sl-world-stage{border-color:rgba(127,169,196,.58)}
.sl-world-return .sl-world-stage{border-color:rgba(217,179,92,.68)}
.sl-hot{cursor:pointer}
.sl-hot-door,.sl-hot-map,.sl-hot-photo,.sl-hot-bag,.sl-hot-passport,.sl-hot-gate,.sl-hot-pond,.sl-hot-tree,.sl-hot-window,.sl-hot-postbox,.sl-hot-clover,.sl-hot-parcel,.sl-hot-postcard,.sl-hot-view,.sl-hot-shark{cursor:pointer;border-radius:10px}
.sl-hot-gate,.sl-hot-bag{border-radius:14px}
.sl-world-tools{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:24px;padding:0 4px}
.sl-world-tool{display:inline-flex;align-items:center;gap:4px;border:1px solid rgba(176,146,102,.42);background:rgba(255,252,244,.92);color:#6b5335;border-radius:999px;padding:4px 11px;font-size:11px;font-weight:700;cursor:pointer;box-shadow:0 2px 5px rgba(90,70,40,.06);transition:background .14s,border-color .14s,transform .14s}
.sl-world-tool:hover{background:#fffdf6;border-color:rgba(176,146,102,.72);transform:translateY(-1px)}
.sl-world-tool:focus-visible{outline:2px dashed rgba(111,131,102,.6);outline-offset:2px}
.sl-world-tip{font-size:10.5px;color:#9a8768;letter-spacing:.02em;margin-left:auto}
.sl-basket-veil{z-index:44}
.sl-basket-sheet{position:relative;width:min(600px,100%);max-height:100%;overflow-y:auto;padding:12px 12px 10px;border-radius:16px;background:linear-gradient(180deg,rgba(255,253,246,.99),rgba(250,244,230,.99));border:1px solid rgba(176,146,102,.55);box-shadow:0 20px 46px rgba(45,32,16,.36);animation:sl-paper-in .26s cubic-bezier(.2,.9,.3,1.05) both}
.sl-basket-sheet .sl-veil-close{position:absolute;top:8px;right:8px;z-index:3}
.sl-basket-sheet .sl-door{margin:0;border:0;background:transparent;box-shadow:none;padding:6px 2px 2px}
.sl-basket-foot{display:flex;justify-content:flex-end;margin-top:8px;padding-top:8px;border-top:1px dashed rgba(176,146,102,.36)}
.sl-story-veil{z-index:45}
.sl-story-sheet{position:relative;width:min(640px,100%);max-height:100%;overflow-y:auto;padding:10px;border-radius:16px;background:linear-gradient(180deg,rgba(255,253,246,.99),rgba(250,244,230,.99));border:1px solid rgba(176,146,102,.55);box-shadow:0 20px 46px rgba(45,32,16,.36);animation:sl-paper-in .26s cubic-bezier(.2,.9,.3,1.05) both}
.sl-story-sheet .sl-veil-close{position:absolute;top:9px;right:9px;z-index:5}
.sl-story-sheet .sl-story{background:transparent;border:0;box-shadow:none;padding:6px 8px 6px;animation:none}
.sl-postcard-veil{z-index:46}
.sl-postcard{position:relative}

@media (max-width: 520px){
  .sl-world-top{flex-wrap:wrap;gap:4px}
  .sl-world-say{font-size:11px;padding:4px 9px;flex-basis:100%}
  .sl-world-chip{font-size:10px;padding:3px 8px}
  .sl-world-decor{left:2%;top:3%;max-width:58%;gap:2px}
  .sl-world-decor-label{font-size:8px;padding:1px 4px;margin-top:1px}
  .sl-world-decor .sl-decor{padding:4px 4px 2px}
  .sl-world-decor .sl-decor-board{gap:3px;padding:0 0 3px}
  .sl-world-decor .sl-decor-item{width:24px;height:24px}
  .sl-world-tip{display:none}
  .sl-world-tool{padding:3px 9px;font-size:10px}
  .sl-story-sheet,.sl-basket-sheet{padding:8px}
  .sl-obj-tag{font-size:9.5px;padding:1px 6px}
  .sl-titlecard{max-width:100%}
  .sl-photo-wrap{flex-basis:100%}
  .sl-story-main{flex-basis:100%}
  .sl-parcel{justify-content:center;text-align:center}
  .sl-parcel-info{flex-basis:100%}
  .sl-parcel-actions{justify-content:center}
  .sl-env-postmark{display:none}
  .sl-hint > span:last-child{white-space:normal}
  .sl-tab{padding:0 9px}
  .sl-post-feature-name{font-size:21px}
  .sl-post-feature-card{flex-basis:100px}
  .sl-ritual-sheet{width:100%}
  .sl-flip-grid-ten{grid-template-columns:repeat(2,minmax(0,1fr))}
  .sl-flip-grid-single{grid-template-columns:minmax(0,260px)}
  .sl-flip-card.sl-flip-single{width:min(260px,100%)}
  .sl-seal-wax{width:44px;height:44px;margin:-22px 0 0 -22px}
  .sl-seal-wax::after{font-size:17px}
  .sl-album-grid{grid-template-columns:repeat(auto-fill,minmax(96px,1fr))}
  .sl-card-focus-art{flex-basis:100%}
  .sl-card-focus-info{flex-basis:100%}
  .sl-filter-label{flex-basis:100%;margin-bottom:1px}
  .sl-decor{align-self:flex-end}
}
@media (prefers-reduced-motion: reduce){
  .sl-root *{animation-duration:.001ms!important;animation-iteration-count:1!important;animation-delay:0s!important;transition-duration:.001ms!important;transition-delay:0s!important}
}
`;
