    /* ═══════════════════════════════════════════════════════════════════
     * V7 · 木质小生灵柜（37c-cabinet-v7.js，CSS）
     * 暖灯胡桃木展台：三层展架 + 右侧大图展台 + 三枚羁绊铜印 + 新住客/旅装铜牌。
     * 只服务 89h 的 tw-cabv7-*；与 34 的旧 tw-cab-* 互不覆盖。
     * ═══════════════════════════════════════════════════════════════════ */
    PANEL_CSS += `
.tw-cabv7-veil{overflow:hidden!important;padding:10px!important;background:radial-gradient(ellipse at 50% 26%,#2a1a12 0%,#140d0a 58%,#060403 100%);color:#f4e6c8}
.tw-cabv7-veil button{font-family:inherit}
.tw-cabv7-veil button:focus-visible{outline:2px dashed #ffd88e;outline-offset:2px}
.tw-cabv7-stage{position:relative;width:min(1020px,calc(100vw - 20px));height:min(670px,calc(100vh - 20px));border-radius:24px;overflow:hidden;isolation:isolate;
  background:#1c120c;box-shadow:0 34px 90px rgba(0,0,0,.72),inset 0 0 0 1px rgba(232,183,101,.3),inset 0 0 90px rgba(0,0,0,.55);
  font-family:"Microsoft YaHei UI","Segoe UI",sans-serif;color:#f4e6c8;user-select:none}
.tw-cabv7-wall{position:absolute;inset:0;z-index:0;pointer-events:none;
  background:
    radial-gradient(86% 66% at 50% -10%,rgba(255,196,110,.34) 0%,rgba(130,76,42,.2) 44%,transparent 74%),
    repeating-linear-gradient(90deg,rgba(0,0,0,.15) 0 2px,transparent 2px 94px),
    linear-gradient(180deg,#3a2418 0%,#2b1a11 46%,#1a100b 100%)}
.tw-cabv7-wall::before{content:'';position:absolute;inset:0;background:repeating-linear-gradient(180deg,rgba(255,210,150,.05) 0 1px,transparent 1px 62px);opacity:.8}
.tw-cabv7-wall::after{content:'';position:absolute;left:0;right:0;bottom:0;height:24%;background:linear-gradient(180deg,transparent,rgba(6,4,3,.62));pointer-events:none}
.tw-cabv7-lamps{position:absolute;left:0;right:0;top:0;height:90px;z-index:1;pointer-events:none}
.tw-cabv7-lamps i{position:absolute;top:0;width:2px;height:32px;background:linear-gradient(180deg,rgba(255,220,160,.5),rgba(255,220,160,.16))}
.tw-cabv7-lamps i::after{content:'';position:absolute;left:50%;top:30px;width:74px;height:44px;transform:translateX(-50%);border-radius:50% 50% 46% 46%/70% 70% 30% 30%;
  background:radial-gradient(ellipse at 50% 25%,#fff2cc,#ffc76a 46%,#a5652c 100%);box-shadow:0 0 34px 12px rgba(255,196,110,.34),0 8px 16px rgba(0,0,0,.42)}
.tw-cabv7-lamps i:nth-child(1){left:23%;height:28px}
.tw-cabv7-lamps i:nth-child(2){left:50%;height:40px}
.tw-cabv7-lamps i:nth-child(3){left:77%;height:24px}
.tw-cabv7-top{position:absolute;left:0;right:0;top:0;height:52px;z-index:6;display:flex;align-items:center;justify-content:space-between;padding:9px 16px 0;pointer-events:none}
.tw-cabv7-top>*{pointer-events:auto}
.tw-cabv7-brand{display:flex;align-items:center;gap:7px;padding:5px 13px 6px 9px;border-radius:10px;position:relative;
  background:linear-gradient(180deg,#3c2619,#1e120d);border:1px solid rgba(232,183,101,.48);box-shadow:0 5px 16px rgba(0,0,0,.45),inset 0 1px 0 rgba(255,220,160,.22)}
.tw-cabv7-brandpin{width:8px;height:8px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#ffe8b4,#c38a3c);box-shadow:0 0 7px rgba(255,210,120,.7);flex:0 0 auto}
.tw-cabv7-brand b{font-size:18px;letter-spacing:.05em;color:#ffe7b4;font-family:"KaiTi","STKaiti","Microsoft YaHei UI",serif;font-weight:700;white-space:nowrap}
.tw-cabv7-brandsub{font-size:11px;color:#d0a973;border:1px solid rgba(232,183,101,.42);border-radius:6px;padding:1px 5px;letter-spacing:.1em;white-space:nowrap}
.tw-cabv7-hud{display:flex;align-items:center;gap:7px}
.tw-cabv7-upchip{display:flex;align-items:center;gap:5px;height:36px;padding:0 11px 0 4px;border-radius:18px;white-space:nowrap;
  background:linear-gradient(180deg,rgba(54,37,27,.94),rgba(24,16,13,.94));border:1px solid rgba(232,183,101,.5);color:#ffe7b4;font-size:12px;box-shadow:0 4px 14px rgba(0,0,0,.4)}
.tw-cabv7-upimg{width:28px;height:28px;object-fit:contain;flex:0 0 auto}
.tw-cabv7-x{width:36px;height:36px;border-radius:50%;border:1px solid rgba(232,183,101,.42);background:rgba(20,14,24,.72);color:#e9d3ac;font-size:20px;line-height:1;cursor:pointer;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 14px rgba(0,0,0,.4)}
.tw-cabv7-x:hover{background:rgba(52,34,22,.92);color:#fff1cf}
.tw-cabv7-main{position:absolute;left:0;right:0;top:50px;bottom:0;z-index:3;display:flex;gap:16px;padding:2px 18px 10px;min-height:0}
.tw-cabv7-left{flex:1 1 auto;min-width:0;min-height:0;display:flex;flex-direction:column;justify-content:center;gap:8px}
.tw-cabv7-right{position:relative;flex:0 0 30%;min-width:230px;max-width:292px;min-height:0;display:flex;flex-direction:column;align-items:center;justify-content:center}
.tw-cabv7-shelf{position:relative;border-radius:14px;padding:5px 10px 6px;
  background:linear-gradient(180deg,#402818 0%,#2f1c11 46%,#24150d 100%);border:1px solid rgba(190,130,70,.42);
  box-shadow:inset 0 2px 0 rgba(255,214,150,.2),inset 0 -6px 12px rgba(0,0,0,.5),0 10px 22px rgba(0,0,0,.35)}
.tw-cabv7-shelf-ssr{border-color:rgba(232,183,101,.55);box-shadow:inset 0 2px 0 rgba(255,214,150,.26),inset 0 -6px 12px rgba(0,0,0,.5),0 10px 22px rgba(0,0,0,.35),0 0 22px rgba(255,190,90,.12)}
.tw-cabv7-shelf-sr{border-color:rgba(188,160,230,.36)}
.tw-cabv7-shelf-r{border-color:rgba(160,150,120,.32)}
.tw-cabv7-shelfhead{display:flex;align-items:center;gap:6px;min-height:36px}
.tw-cabv7-shelflabel{font-size:11.5px;color:#f0d6a6;letter-spacing:.08em;white-space:nowrap;font-weight:700;text-shadow:0 1px 2px rgba(0,0,0,.5)}
.tw-cabv7-shelfrule{flex:1 1 auto;height:1px;background:linear-gradient(90deg,rgba(255,220,160,.32),transparent)}
.tw-cabv7-rowwrap{position:relative;display:flex;align-items:center}
.tw-cabv7-row{flex:1 1 auto;min-width:0;display:flex;gap:3px;overflow-x:auto;overflow-y:hidden;padding:1px 2px 2px;scrollbar-width:none;overscroll-behavior-x:contain;scroll-snap-type:x proximity}
.tw-cabv7-row::-webkit-scrollbar{display:none}
.tw-cabv7-rowwrap-scroll::before,.tw-cabv7-rowwrap-scroll::after{content:'';position:absolute;top:0;bottom:0;width:36px;pointer-events:none;z-index:2}
.tw-cabv7-rowwrap-scroll::before{left:0;background:linear-gradient(90deg,#2d1b10 6%,rgba(45,27,16,0))}
.tw-cabv7-rowwrap-scroll::after{right:0;background:linear-gradient(270deg,#2d1b10 6%,rgba(45,27,16,0))}
.tw-cabv7-arrow{flex:0 0 auto;width:36px;height:36px;padding:0;border-radius:10px;cursor:pointer;display:flex;align-items:center;justify-content:center;
  border:1px solid rgba(255,220,160,.58);background:linear-gradient(180deg,rgba(76,48,27,.97),rgba(34,20,12,.97));color:#ffe7b4;font-size:22px;line-height:1;box-shadow:0 3px 9px rgba(0,0,0,.5)}
.tw-cabv7-arrow:hover{background:linear-gradient(180deg,#7a5230,#3c2414);color:#fff3d2}
.tw-cabv7-arrow-l{margin-left:2px}
.tw-cabv7-arrow-r{margin-left:0}
.tw-cabv7-more{font-size:11px;color:#e8c891;white-space:nowrap;letter-spacing:.02em;opacity:.95}
.tw-cabv7-cell{position:relative;flex:0 0 auto;width:58px;min-height:82px;padding:2px 1px 2px;border:none;background:transparent;border-radius:10px;cursor:pointer;color:#f2e0bf;
  display:flex;flex-direction:column;align-items:center;gap:0;transition:transform .16s,background .16s;touch-action:pan-x;-webkit-tap-highlight-color:transparent;scroll-snap-align:start}
.tw-cabv7-cell:hover{transform:translateY(-2px);background:rgba(255,214,150,.1)}
.tw-cabv7-on{background:radial-gradient(ellipse at 50% 38%,rgba(255,206,120,.34),rgba(255,196,110,.06) 60%,transparent 78%);box-shadow:inset 0 0 0 1px rgba(255,220,160,.6),0 0 16px rgba(255,196,100,.22)}
.tw-cabv7-own .tw-cabv7-nm{color:#f6e4c2}
.tw-cabv7-dome{position:relative;width:47px;height:47px;border-radius:50%;display:flex;align-items:center;justify-content:center;flex:0 0 auto;
  background:radial-gradient(circle at 50% 30%,rgba(255,224,170,.22),rgba(18,10,6,.62) 74%);box-shadow:inset 0 0 0 1px rgba(255,220,160,.26),inset 0 -5px 9px rgba(0,0,0,.55)}
.tw-cabv7-on .tw-cabv7-dome{box-shadow:inset 0 0 0 1px rgba(255,228,170,.85),0 0 16px rgba(255,200,110,.5),inset 0 -5px 9px rgba(0,0,0,.4)}
.tw-cabv7-img{width:41px;height:41px;object-fit:contain;filter:drop-shadow(0 2px 3px rgba(0,0,0,.45))}
.tw-cabv7-lock .tw-cabv7-img{filter:brightness(0) opacity(.48)}
.tw-cabv7-fb{font-size:18px;font-weight:700;color:#ffe3ae}
.tw-cabv7-q{position:absolute;right:-1px;top:-1px;width:17px;height:17px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:800;color:#43290f;
  background:linear-gradient(180deg,#ffe7ae,#bf8a48);box-shadow:0 1px 4px rgba(0,0,0,.45)}
.tw-cabv7-nm{font-size:11.5px;line-height:1.16;max-width:100%;white-space:normal;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;color:#f0dcb8;margin-top:1px;font-weight:600;text-align:center;word-break:break-all;min-height:27px}
.tw-cabv7-lock .tw-cabv7-nm{color:#b09a7c;font-weight:400}
.tw-cabv7-dots{display:flex;gap:2px;height:5px;align-items:center;margin-top:1px}
.tw-cabv7-dots i{display:block;width:4px;height:4px;border-radius:50%;background:rgba(255,220,160,.18);border:1px solid rgba(255,220,160,.3)}
.tw-cabv7-dot-on{background:#ffd27a!important;border-color:#ffe4a8!important;box-shadow:0 0 5px rgba(255,196,90,.8)}
.tw-cabv7-dot-off{opacity:.85}
.tw-cabv7-dots-off{opacity:.45}
.tw-cabv7-newflag{position:absolute;left:1px;top:0;z-index:2;font-size:11px;font-weight:800;line-height:1.35;color:#53330f;background:linear-gradient(180deg,#ffe7a8,#eebd66);border-radius:3px;padding:0 4px;box-shadow:0 1px 4px rgba(0,0,0,.4)}
.tw-cabv7-tripflag{position:absolute;right:0;top:0;z-index:2;font-size:11px;font-weight:700;line-height:1.35;color:#4a2b0e;background:linear-gradient(180deg,#ffe2a1,#d9a24f);border-radius:3px;padding:0 4px;box-shadow:0 1px 4px rgba(0,0,0,.4)}
.tw-cabv7-s2flag{position:absolute;right:0;top:17px;z-index:2;font-size:11px;font-weight:700;line-height:1.35;color:#eaf3ff;background:linear-gradient(180deg,#5a7fa6,#2f4a6b);border-radius:3px;padding:0 4px;box-shadow:0 1px 4px rgba(0,0,0,.4)}
.tw-cabv7-s2 .tw-cabv7-dome{box-shadow:inset 0 0 0 1px rgba(168,206,240,.55),inset 0 -5px 9px rgba(0,0,0,.55)}
.tw-cabv7-new .tw-cabv7-dome{box-shadow:inset 0 0 0 1px rgba(255,230,170,.9),0 0 16px rgba(255,200,110,.65),inset 0 -5px 9px rgba(0,0,0,.4)}
.tw-cabv7-trip .tw-cabv7-dome{box-shadow:inset 0 0 0 1px rgba(255,232,170,.92),0 0 18px rgba(255,206,130,.6),inset 0 -5px 9px rgba(0,0,0,.4)}
.tw-cabv7-shelfnone{font-size:11.5px;color:#b09a7c;padding:14px 6px;text-align:center}

/* 右侧大图展台 */
.tw-cabv7-view{position:relative;width:100%;height:100%;max-height:100%;border-radius:20px;padding:10px 12px;overflow:hidden;
  display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;
  background:linear-gradient(180deg,rgba(56,35,21,.88),rgba(26,16,10,.94));border:1px solid rgba(232,183,101,.32);
  box-shadow:0 14px 34px rgba(0,0,0,.45),inset 0 1px 0 rgba(255,224,170,.18)}
.tw-cabv7-viewlamp{position:absolute;left:50%;top:2%;width:94%;height:56%;transform:translateX(-50%);border-radius:50%;pointer-events:none;
  background:radial-gradient(closest-side,rgba(255,204,120,.38),rgba(255,186,90,.12) 55%,transparent 76%)}
.tw-cabv7-view-lock .tw-cabv7-viewlamp{opacity:.34}
.tw-cabv7-bigart{position:relative;flex:0 0 auto;width:clamp(140px,26vh,206px);height:clamp(140px,26vh,206px);display:flex;align-items:center;justify-content:center;z-index:1}
.tw-cabv7-bigimg{width:100%;height:100%;object-fit:contain;position:relative;z-index:2;filter:drop-shadow(0 10px 16px rgba(0,0,0,.55)) drop-shadow(0 0 22px rgba(255,206,130,.3));animation:tw-cabv7-pop .32s cubic-bezier(.2,.9,.3,1.06) both}
.tw-cabv7-view-lock .tw-cabv7-bigimg{filter:brightness(0) opacity(.55) drop-shadow(0 8px 14px rgba(0,0,0,.5));animation:none}
.tw-cabv7-bigfb{font-size:46px;font-weight:700;color:#ffe3ae}
.tw-cabv7-pedestal{position:absolute;left:50%;bottom:1%;width:86%;height:20%;transform:translateX(-50%);border-radius:50%;z-index:1;background:radial-gradient(closest-side,rgba(255,206,130,.42),transparent 72%);filter:blur(3px)}
.tw-cabv7-viewtags{display:flex;align-items:center;gap:5px;justify-content:center;flex-wrap:wrap;z-index:1}
.tw-cabv7-rar{font-size:12px;font-weight:800;padding:1px 8px;border-radius:5px;letter-spacing:.06em;line-height:1.5}
.tw-cabv7-rar-ssr{background:linear-gradient(180deg,#ffe3a2,#e8ae4d);color:#553311;box-shadow:0 0 12px rgba(255,196,90,.45)}
.tw-cabv7-rar-sr{background:linear-gradient(180deg,#e3d8ff,#b49cf3);color:#35245f}
.tw-cabv7-rar-r{background:linear-gradient(180deg,#e9f5e6,#b6d9c6);color:#2f4c3c}
.tw-cabv7-vup{font-size:11px;font-weight:700;color:#4b1f14;background:linear-gradient(180deg,#ffcf8a,#e8915a);padding:1px 7px;border-radius:3px;line-height:1.5}
.tw-cabv7-vnew{font-size:11px;font-weight:700;color:#274437;background:linear-gradient(180deg,#d7f2d4,#9fd3b7);padding:1px 7px;border-radius:3px;line-height:1.5}
.tw-cabv7-vtrip{font-size:11px;font-weight:700;color:#4a2b0e;background:linear-gradient(180deg,#ffe2a1,#d9a24f);padding:1px 7px;border-radius:3px;line-height:1.5}
.tw-cabv7-vs2{font-size:11px;font-weight:700;color:#eaf3ff;background:linear-gradient(180deg,#5a7fa6,#2f4a6b);padding:1px 7px;border-radius:3px;line-height:1.5}
.tw-cabv7-view-s2 .tw-cabv7-viewlamp{background:radial-gradient(closest-side,rgba(190,220,255,.44),rgba(120,170,230,.14) 55%,transparent 78%)}
.tw-cabv7-view-trip .tw-cabv7-viewlamp{background:radial-gradient(closest-side,rgba(255,214,140,.46),rgba(255,190,90,.16) 55%,transparent 78%)}
.tw-cabv7-view-new{box-shadow:0 14px 34px rgba(0,0,0,.45),inset 0 1px 0 rgba(255,224,170,.18),0 0 0 1px rgba(255,220,150,.5),0 0 26px rgba(255,196,100,.28)}
.tw-cabv7-viewname{font-size:clamp(20px,3.8vh,28px);font-family:"KaiTi","STKaiti",serif;color:#fff2d2;line-height:1.18;text-shadow:0 2px 10px rgba(0,0,0,.55);z-index:1;text-align:center}
.tw-cabv7-viewquip{margin:0;font-size:12px;line-height:1.42;color:#dcc6a2;text-align:center;z-index:1;max-width:100%}
.tw-cabv7-viewbond{display:flex;flex-direction:column;align-items:center;gap:3px;margin-top:2px;z-index:1}
.tw-cabv7-seals{display:inline-flex;align-items:center;gap:4px}
.tw-cabv7-seal{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:50%;font-size:11px;font-weight:700;transform:rotate(-5deg);color:#fff4dc;text-shadow:0 1px 2px rgba(0,0,0,.6);
  background:radial-gradient(circle at 36% 30%,#e9a76f,#a5522e 56%,#652b1b 100%);box-shadow:0 3px 8px rgba(0,0,0,.5),inset 0 0 0 2px rgba(255,225,170,.42)}
.tw-cabv7-seals-lg .tw-cabv7-seal{width:42px;height:42px;font-size:12.5px}
.tw-cabv7-seal-on{opacity:1}
.tw-cabv7-seal-off{background:rgba(40,32,28,.74);color:#9b8a73;border:1px dashed rgba(210,180,130,.38);box-shadow:none;filter:grayscale(.7) brightness(.72);transform:rotate(-4deg) scale(.9);text-shadow:none}
.tw-cabv7-seal-cur{box-shadow:0 0 0 2px rgba(255,230,170,.78),0 0 16px rgba(255,196,110,.5),0 3px 8px rgba(0,0,0,.5),inset 0 0 0 2px rgba(255,225,170,.42)}
.tw-cabv7-viewnext{font-size:11.5px;color:#f0d6a4}
.tw-cabv7-viewowned{font-size:11.5px;color:#e2c591;z-index:1}
.tw-cabv7-view-lock .tw-cabv7-viewowned{color:#b6a184}
.tw-cabv7-empty{position:absolute;left:0;right:0;top:50px;bottom:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;z-index:3}
.tw-cabv7-emptyt{font-size:24px;font-family:"KaiTi","STKaiti",serif;color:#ffe7b4}
.tw-cabv7-empty small{font-size:12px;color:#c9ad7f}
.tw-cabv7-hasnew .tw-cabv7-lamps i::after{animation:tw-cabv7-lamp 1.7s ease-in-out infinite}

@keyframes tw-cabv7-pop{0%{opacity:0;transform:translateY(10px) scale(.88)}65%{opacity:1;transform:translateY(-2px) scale(1.03)}100%{opacity:1;transform:translateY(0) scale(1)}}
@keyframes tw-cabv7-lamp{0%,100%{box-shadow:0 0 34px 12px rgba(255,196,110,.34),0 8px 16px rgba(0,0,0,.42)}50%{box-shadow:0 0 50px 20px rgba(255,206,126,.55),0 8px 16px rgba(0,0,0,.42)}}

@media (max-height:560px){
  .tw-cabv7-top{height:46px;padding:7px 12px 0}
  .tw-cabv7-main{top:44px;padding:2px 14px 6px;gap:12px}
  .tw-cabv7-brand b{font-size:16px}
  .tw-cabv7-brand{padding:4px 10px 5px 7px}
  .tw-cabv7-upchip{height:32px;font-size:11px;padding:0 9px 0 3px}
  .tw-cabv7-upimg{width:24px;height:24px}
  .tw-cabv7-x{width:32px;height:32px;font-size:18px}
  .tw-cabv7-lamps{height:72px}
  .tw-cabv7-lamps i::after{top:24px;width:56px;height:34px}
  .tw-cabv7-lamps i:nth-child(1){height:22px}
  .tw-cabv7-lamps i:nth-child(2){height:32px}
  .tw-cabv7-lamps i:nth-child(3){height:20px}
  .tw-cabv7-left{gap:5px}
  .tw-cabv7-shelf{padding:3px 8px 4px;border-radius:12px}
  .tw-cabv7-shelfhead{min-height:36px;gap:4px}
  .tw-cabv7-shelflabel{font-size:11px}
  .tw-cabv7-cell{width:56px;min-height:74px;padding-top:1px}
  .tw-cabv7-rowwrap-scroll::before,.tw-cabv7-rowwrap-scroll::after{width:30px}
  .tw-cabv7-dome{width:42px;height:42px}
  .tw-cabv7-img{width:36px;height:36px}
  .tw-cabv7-nm{font-size:11px;line-height:1.12;min-height:25px}
  .tw-cabv7-view{padding:7px 9px;border-radius:16px;gap:2px}
  .tw-cabv7-bigart{width:clamp(130px,25vh,150px);height:clamp(130px,25vh,150px)}
  .tw-cabv7-viewname{font-size:20px}
  .tw-cabv7-viewquip{font-size:11.5px;line-height:1.35}
  .tw-cabv7-seals-lg .tw-cabv7-seal{width:36px;height:36px;font-size:11.5px}
  .tw-cabv7-viewnext,.tw-cabv7-viewowned{font-size:11px}
  .tw-cabv7-right{min-width:210px}
}
@media (prefers-reduced-motion:reduce){
  .tw-cabv7-stage *,.tw-cabv7-stage *::before,.tw-cabv7-stage *::after{animation-duration:.001ms!important;animation-delay:0s!important;transition-duration:.001ms!important}
}
`;
