    /* ═══════════════════════════════════════════════════════════════════════
     * V7 · 明信片册（37-album-v7.js，CSS）
     *    「桌上摊开的旧旅行册 + 世界集邮折页」—— 只服务 89c-album-v7.js 的 tw-alb-* 类。
     *    旧 34 的 .tw-book / .tw-bk-card 类仍挂在节点上（少改旧守卫），本文件在后覆盖旧样式。
     *    双尺寸：856×495 与 820×780 一屏完整；禁止 <11px 可读字；所有可点 ≥36px。
     * ═══════════════════════════════════════════════════════════════════════ */
    PANEL_CSS += `
/* ─────────── 书桌场景：房间压暗、台灯暖光、一本摊开的旧旅行册 ─────────── */
.tw-alb-veil{position:fixed;inset:0;z-index:2147483500;display:block;padding:0;overflow:hidden;background:#17110b;color:#4b3824;
  font-family:"Microsoft YaHei UI","PingFang SC","Segoe UI",sans-serif;line-height:1.35;-webkit-font-smoothing:antialiased}
.tw-alb-veil *{box-sizing:border-box}
.tw-alb-veil button{font-family:inherit;color:inherit}
.tw-alb-backdrop{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:center 44%;z-index:0;pointer-events:none;
  filter:blur(2.6px) brightness(.34) saturate(.8);transform:scale(1.07)}
.tw-alb-desklight{position:absolute;inset:0;z-index:1;pointer-events:none;
  background:radial-gradient(ellipse 62% 56% at 50% 34%,rgba(255,206,132,.26),rgba(255,206,132,0) 62%),
    linear-gradient(180deg,rgba(18,12,7,.28),rgba(16,10,6,.58) 62%,rgba(8,5,3,.86))}
.tw-alb-desklight:after{content:"";position:absolute;inset:0;background:radial-gradient(ellipse at 50% 50%,transparent 52%,rgba(5,3,2,.62) 100%)}
.tw-alb-stage{position:absolute;inset:0;z-index:2;display:flex;align-items:center;justify-content:center;padding:8px}
.tw-alb-wrap{position:relative;width:min(900px,100%);height:min(664px,calc(100vh - 16px));flex:0 0 auto;padding:0 40px 0 8px;
  transform-origin:50% 62%;animation:tw-alb-open .42s cubic-bezier(.2,.9,.3,1.06) both}

/* ─────────── 封皮 / 书脊（布面压纹 + 烫金竖题） ─────────── */
.tw-alb-book.tw-book{position:relative;z-index:2;width:100%;height:100%;max-height:none;display:flex;flex-direction:row;align-items:stretch;gap:0;padding:0;
  border:0;border-radius:0;background:transparent;box-shadow:none;overflow:visible;animation:none;transform-style:preserve-3d}
.tw-alb-book.tw-book:before{content:none}
.tw-alb-cover{position:absolute;z-index:0;left:-6px;top:-6px;right:-8px;bottom:-8px;border-radius:15px 12px 12px 15px;pointer-events:none;
  background:
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.82' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='.5'/%3E%3C/svg%3E"),
    repeating-linear-gradient(45deg,rgba(255,240,205,.035) 0 1px,transparent 1px 4px),
    linear-gradient(180deg,#566148 0%,#404c37 48%,#333d2c 100%);
  box-shadow:0 34px 64px rgba(0,0,0,.62),0 10px 22px rgba(0,0,0,.45),inset 0 1px 0 rgba(255,242,208,.2),inset 0 -2px 5px rgba(0,0,0,.4)}
.tw-alb-cover:before{content:"";position:absolute;inset:6px;border-radius:10px;border:1px solid rgba(224,192,126,.4);
  box-shadow:inset 0 0 0 1px rgba(20,14,8,.35),inset 0 0 26px rgba(0,0,0,.25)}
.tw-alb-cover:after{content:"";position:absolute;left:12px;top:12px;bottom:12px;width:1px;background:linear-gradient(180deg,transparent,rgba(230,200,140,.35),transparent)}
.tw-alb-spine{position:relative;z-index:4;flex:0 0 36px;width:36px;display:flex;flex-direction:column;align-items:center;gap:6px;padding:9px 0 12px;
  border-radius:8px 0 0 8px;color:#e8cc90;
  background:linear-gradient(90deg,rgba(0,0,0,.42),rgba(0,0,0,.02) 32%,rgba(255,238,198,.08) 68%,rgba(0,0,0,.36)),
    linear-gradient(180deg,#586548 0%,#434f39 55%,#394430 100%);
  box-shadow:inset 2px 0 0 rgba(255,240,204,.1),inset -9px 0 16px rgba(0,0,0,.38),3px 0 7px rgba(0,0,0,.32)}
.tw-alb-mute{position:relative;flex:0 0 auto;width:28px;height:28px;border-radius:50%;border:1px solid rgba(232,204,144,.5);
  background:rgba(18,14,9,.42);color:#f2dcaa;display:flex;align-items:center;justify-content:center;cursor:pointer;padding:0;
  transition:background .16s,color .16s,transform .16s}
.tw-alb-mute:hover{background:rgba(18,14,9,.7);transform:scale(1.06)}
.tw-alb-mute:focus-visible{outline:2px dashed #ffe2a8;outline-offset:2px}
.tw-alb-mute .tw-alb-mute-wave{transition:opacity .16s}
.tw-alb-mute-slash{position:absolute;left:50%;top:50%;width:20px;height:2px;border-radius:2px;background:#f5d7a0;transform:translate(-50%,-50%) rotate(-42deg);opacity:0;transition:opacity .16s;pointer-events:none}
.tw-alb-mute.is-muted .tw-alb-mute-wave{opacity:0}
.tw-alb-mute.is-muted .tw-alb-mute-slash{opacity:1}
.tw-alb-mute.is-muted{color:#b9a886;border-color:rgba(232,204,144,.3)}
.tw-alb-spine-mark{font-size:11px;line-height:1;color:rgba(236,214,164,.55);margin-top:2px}
.tw-alb-spine-title{display:flex;flex-direction:column;align-items:center;gap:9px;min-height:0}
.tw-alb-spine-title small{writing-mode:vertical-rl;text-orientation:upright;font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC",serif;font-size:11.5px;
  letter-spacing:.2em;color:rgba(238,216,170,.82);font-weight:600}
.tw-alb-spine-title b{writing-mode:vertical-rl;text-orientation:upright;font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC",serif;font-size:18px;
  font-weight:700;letter-spacing:.2em;color:#efd69c;text-shadow:0 1px 0 rgba(0,0,0,.6),0 -1px 0 rgba(255,246,214,.14)}
.tw-alb-spine-rule{flex:0 0 auto;width:1px;height:22px;background:linear-gradient(180deg,rgba(232,204,144,0),rgba(232,204,144,.6),rgba(232,204,144,0))}
.tw-alb-spine-vol{writing-mode:vertical-rl;text-orientation:upright;font-family:Georgia,"Times New Roman",serif;font-size:11px;letter-spacing:.14em;color:rgba(236,214,164,.62)}

/* ─────────── 纸页：两页 + 装订中缝 + 页堆厚度 ─────────── */
.tw-alb-pages{position:relative;z-index:2;flex:1 1 auto;min-width:0;height:100%;perspective:1800px;border-radius:0 8px 8px 0;background:#f0e3ca;
  box-shadow:0 18px 36px rgba(0,0,0,.46),0 3px 8px rgba(0,0,0,.32)}
.tw-alb-pages:after{content:"";position:absolute;z-index:1;top:5px;bottom:5px;right:calc(-1 * var(--tw7-stack,5px));width:var(--tw7-stack,5px);border-radius:0 5px 5px 0;pointer-events:none;
  background:repeating-linear-gradient(90deg,#f4ead4 0,#f4ead4 1px,#d8c5a2 1px,#d8c5a2 2px);
  box-shadow:1px 0 0 rgba(70,48,22,.25),2px 4px 8px rgba(0,0,0,.32)}
.tw-alb-spread{position:absolute;inset:0;z-index:2;display:flex;align-items:stretch;overflow:hidden;border-radius:0 8px 8px 0;background:#f1e4cb}
.tw-alb-page{position:relative;flex:1 1 0;min-width:0;height:100%;display:flex;flex-direction:column;overflow:hidden;padding:30px 12px 16px;
  background-image:
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.78' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='.33'/%3E%3C/svg%3E"),
    radial-gradient(120% 85% at 32% 0%,rgba(255,251,240,.9),rgba(255,251,240,0) 62%),
    linear-gradient(90deg,#f3e7cf 0%,#f6ecd7 34%,#f2e6cd 84%,#e6d5b5 100%);
  background-size:180px 180px,auto,auto;background-blend-mode:multiply,normal,normal}
.tw-alb-page-right{background-image:
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.78' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='.33'/%3E%3C/svg%3E"),
    radial-gradient(120% 85% at 68% 0%,rgba(255,251,240,.9),rgba(255,251,240,0) 62%),
    linear-gradient(270deg,#f3e7cf 0%,#f6ecd7 34%,#f2e6cd 84%,#e6d5b5 100%);
  background-size:180px 180px,auto,auto;background-blend-mode:multiply,normal,normal}
.tw-alb-page:before{content:"";position:absolute;z-index:1;inset:9px;border:1px solid rgba(150,112,62,.17);border-radius:2px;pointer-events:none;
  box-shadow:inset 0 0 30px rgba(140,100,52,.08)}
.tw-alb-page-left:after{content:"";position:absolute;z-index:1;top:0;bottom:0;right:0;width:44px;pointer-events:none;
  background:linear-gradient(270deg,rgba(86,58,26,.22),rgba(86,58,26,0))}
.tw-alb-page-right:after{content:"";position:absolute;z-index:1;top:0;bottom:0;left:0;width:44px;pointer-events:none;
  background:linear-gradient(90deg,rgba(86,58,26,.22),rgba(86,58,26,0))}
.tw-alb-pagebody{position:relative;z-index:2;flex:1 1 auto;min-height:0;display:flex;align-items:center;justify-content:center;width:100%}
.tw-alb-gutter{position:relative;z-index:3;flex:0 0 16px;width:16px;pointer-events:none;
  background:linear-gradient(90deg,rgba(70,48,22,0) 0%,rgba(70,48,22,.14) 24%,rgba(54,34,14,.48) 50%,rgba(70,48,22,.14) 76%,rgba(70,48,22,0) 100%);
  box-shadow:inset 0 0 16px rgba(50,30,10,.3),0 0 12px rgba(60,40,20,.16)}
.tw-alb-stitch{position:absolute;left:50%;width:2px;height:26px;transform:translateX(-50%);border-radius:2px;opacity:.5;
  background:repeating-linear-gradient(180deg,#f4e7c9 0 6px,rgba(0,0,0,0) 6px 10px)}
.tw-alb-stitch-top{top:20px}
.tw-alb-stitch-bot{bottom:20px}

/* ─────────── 页角：手写页码 / 邮戳 / 贴纸 / 翻页折角 ─────────── */
.tw-alb-pageno{position:absolute;z-index:6;top:11px;font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC",serif;font-size:16px;line-height:1.2;
  color:#7d664a;letter-spacing:.06em;transform:rotate(-2.6deg);padding:2px 6px 3px;pointer-events:none;text-shadow:0 1px 0 rgba(255,250,240,.6);
  border-bottom:1px dashed rgba(125,102,74,.35)}
.tw-alb-page-left .tw-alb-pageno{left:16px;transform:rotate(-2.6deg)}
.tw-alb-page-right .tw-alb-pageno{right:16px;transform:rotate(2.2deg)}
.tw-alb-postmark{position:absolute;z-index:1;bottom:15px;width:52px;height:52px;border-radius:50%;border:1.5px solid rgba(128,74,48,.3);
  display:flex;align-items:center;justify-content:center;font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:17px;line-height:1;
  color:rgba(128,74,48,.44);transform:rotate(-11deg);pointer-events:none;opacity:.9;
  background:radial-gradient(circle,rgba(170,80,55,.05),rgba(170,80,55,0) 70%);box-shadow:inset 0 0 0 3px rgba(243,231,207,.55),inset 0 0 0 4px rgba(128,74,48,.18)}
.tw-alb-page-left .tw-alb-postmark{right:24px}
.tw-alb-page-right .tw-alb-postmark{left:24px;transform:rotate(9deg)}
.tw-alb-stick{position:absolute;z-index:5;top:12px;width:34px;height:34px;object-fit:contain;opacity:.94;pointer-events:none;
  filter:drop-shadow(0 2px 2px rgba(60,40,20,.28))}
.tw-alb-stick-left{right:20px;transform:rotate(7deg)}
.tw-alb-stick-right{left:20px;transform:rotate(-6deg)}

.tw-alb-turn{position:absolute;z-index:8;bottom:0;width:58px;height:58px;min-width:36px;min-height:36px;padding:0;border:0;background:transparent;cursor:pointer;
  -webkit-tap-highlight-color:transparent;color:#7d6447}
.tw-alb-turn-prev{left:0}
.tw-alb-turn-next{right:0}
.tw-alb-turn:before{content:"";position:absolute;inset:5px;transition:inset .16s ease,filter .16s ease;filter:drop-shadow(-2px -2px 3px rgba(70,48,22,.16))}
.tw-alb-turn-next:before{clip-path:polygon(100% 0,100% 100%,0 100%);background:linear-gradient(135deg,#fdf6e8 0%,#f3e7cf 42%,#ddcaa7 70%,#bca27a 100%)}
.tw-alb-turn-prev:before{clip-path:polygon(0 0,100% 100%,0 100%);background:linear-gradient(225deg,#fdf6e8 0%,#f3e7cf 42%,#ddcaa7 70%,#bca27a 100%)}
.tw-alb-turn:hover:not(:disabled):before{inset:1px;filter:drop-shadow(-3px -3px 5px rgba(70,48,22,.22))}
.tw-alb-turn:active:not(:disabled):before{inset:9px}
.tw-alb-turn:focus-visible{outline:2px dashed #8a6b45;outline-offset:-7px;border-radius:4px}
.tw-alb-turn-arrow{position:absolute;z-index:2;bottom:7px;font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:23px;line-height:1;opacity:.74;transition:transform .16s ease}
.tw-alb-turn-next .tw-alb-turn-arrow{right:12px}
.tw-alb-turn-prev .tw-alb-turn-arrow{left:12px}
.tw-alb-turn-next:hover:not(:disabled) .tw-alb-turn-arrow{transform:translate(2px,2px)}
.tw-alb-turn-prev:hover:not(:disabled) .tw-alb-turn-arrow{transform:translate(-2px,2px)}
.tw-alb-turn:disabled{cursor:default}
.tw-alb-turn:disabled:before{clip-path:none;background:linear-gradient(135deg,rgba(0,0,0,0) 58%,rgba(120,90,55,.13) 59%,rgba(255,255,255,.2) 70%,rgba(0,0,0,0) 74%);filter:none;inset:5px}
.tw-alb-turn:disabled .tw-alb-turn-arrow{opacity:0}

/* ─────────── 相纸卡：白边 + 微错角 + 胶带 + 相角 + 火漆 ─────────── */
.tw-alb-slot{position:relative;width:100%;height:100%;min-height:0;display:flex;align-items:center;justify-content:center}
.tw-alb-card.tw-bk-card{position:relative;display:block;flex:0 0 auto;width:min(100%,336px);height:auto;max-height:none;padding:0;border:0;border-radius:0;
  background:none;box-shadow:none;overflow:visible;cursor:pointer;text-align:left;color:#4b3824;
  transform:rotate(var(--tw-alb-tilt,0deg));transition:transform .22s cubic-bezier(.2,.8,.3,1.12),filter .2s;
  -webkit-tap-highlight-color:transparent}
.tw-alb-card.tw-bk-card:hover,.tw-alb-card.tw-bk-card:focus-visible{transform:translateY(-5px) rotate(0deg) scale(1.012);z-index:7}
.tw-alb-card.tw-bk-card:focus-visible{outline:2px dashed #8a6b45;outline-offset:7px;border-radius:4px}
.tw-alb-card.tw-bk-card:active{transform:translateY(-1px) rotate(0deg) scale(.996)}
.tw-alb-card.tw-bk-card:hover .tw-alb-paper{box-shadow:0 18px 32px rgba(50,32,14,.34),0 4px 9px rgba(50,32,14,.22),inset 0 0 0 1px rgba(255,255,255,.8)}
.tw-alb-under{position:absolute;z-index:0;left:7px;right:7px;top:8px;bottom:0;border-radius:3px;background:#fbf4e4;border:1px solid rgba(160,128,86,.42);
  box-shadow:0 4px 8px rgba(60,40,20,.2);transform:rotate(calc(var(--u,1) * 1.1deg)) translate(calc(var(--u,1) * 5px),calc(var(--u,1) * 4px))}
.tw-alb-paper{position:relative;z-index:2;display:block;padding:9px 9px 0;border-radius:3px;
  background:linear-gradient(180deg,#fffdf7 0%,#fcf7ea 70%,#f8f0df 100%);
  box-shadow:0 13px 26px rgba(52,35,16,.3),0 3px 6px rgba(52,35,16,.2),inset 0 0 0 1px rgba(255,255,255,.75);
  transition:box-shadow .22s ease}
.tw-alb-tape,.tw-alb-tape-sage{position:absolute;z-index:9;top:-10px;left:50%;width:68px;height:20px;margin-left:-34px;border-radius:1px;opacity:.9;pointer-events:none;
  transform:rotate(-1.8deg);box-shadow:0 2px 5px rgba(70,50,25,.22);
  background-image:repeating-linear-gradient(112deg,rgba(255,255,255,.22) 0 2px,rgba(255,255,255,0) 2px 7px),linear-gradient(180deg,rgba(170,188,148,.92),rgba(144,164,122,.92))}
.tw-alb-tape-rust{background-image:repeating-linear-gradient(112deg,rgba(255,245,225,.24) 0 2px,rgba(255,245,225,0) 2px 7px),linear-gradient(180deg,rgba(206,142,110,.92),rgba(180,110,80,.92))}
.tw-alb-tape-gold{background-image:repeating-linear-gradient(112deg,rgba(255,255,255,.24) 0 2px,rgba(255,255,255,0) 2px 7px),linear-gradient(180deg,rgba(228,201,136,.93),rgba(210,180,110,.93))}
.tw-alb-art{position:relative;display:block;aspect-ratio:4 / 3;overflow:hidden;border-radius:1px;background:#e7dbc2;
  box-shadow:inset 0 0 0 1px rgba(90,70,40,.18),0 1px 3px rgba(60,40,20,.2)}
.tw-alb-art .tw-alb-img,.tw-alb-sleeve-art .tw-alb-sleeve-img,.tw-alb-newart .tw-alb-img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}
.tw-alb-art .tw-alb-img{filter:saturate(.96) contrast(.98) sepia(.03)}
.tw-alb-art-fb{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:38px;
  color:#b3a07e;background:radial-gradient(circle at 40% 32%,#f6eeda,#e6d7b8)}
.tw-alb-nightveil{position:absolute;inset:0;pointer-events:none;
  background:radial-gradient(circle at 72% 24%,rgba(255,198,120,.28),rgba(255,198,120,0) 46%),linear-gradient(180deg,rgba(26,22,58,.3),rgba(14,12,36,.44))}
.tw-alb-phcorner{position:absolute;z-index:8;width:26px;height:26px;pointer-events:none;
  background:linear-gradient(135deg,#c99f68 0%,#ab814c 55%,#8d6738 100%);box-shadow:0 1px 2px rgba(50,35,15,.38);filter:drop-shadow(0 1px 0 rgba(255,246,224,.35))}
.tw-alb-phcorner-tl{left:2px;top:2px;clip-path:polygon(0 0,100% 0,0 100%)}
.tw-alb-phcorner-tr{right:2px;top:2px;clip-path:polygon(0 0,100% 0,100% 100%)}
.tw-alb-phcorner-bl{left:2px;bottom:2px;clip-path:polygon(0 0,0 100%,100% 100%)}
.tw-alb-phcorner-br{right:2px;bottom:2px;clip-path:polygon(100% 0,100% 100%,0 100%)}
.tw-alb-wax,.tw-alb-newwax{display:flex;align-items:center;justify-content:center;border-radius:50%;font-family:Georgia,"Times New Roman","Songti SC",serif;
  font-weight:800;letter-spacing:.02em;text-align:center;line-height:1;
  background:radial-gradient(circle at 36% 30%,#d97a5a,#b0503a 45%,#8a3527 78%,#6f281d);
  box-shadow:0 3px 6px rgba(50,25,10,.42),inset 0 2px 3px rgba(255,220,190,.42),inset 0 -3px 5px rgba(60,20,10,.48)}
.tw-alb-wax{position:absolute;z-index:9;top:-11px;right:-10px;width:42px;height:42px;font-size:12.5px;color:#fff4dd;transform:rotate(7deg);
  text-shadow:0 1px 0 rgba(0,0,0,.35)}
.tw-alb-wax:before,.tw-alb-newwax:before{content:"";position:absolute;inset:4px;border-radius:50%;border:1.5px solid rgba(255,235,210,.4);box-shadow:inset 0 0 0 1px rgba(70,25,15,.28)}
.tw-alb-newwax{position:absolute;z-index:5;top:-12px;right:-12px;width:46px;height:46px;font-size:13px;color:#fff4dd;transform:rotate(8deg);text-shadow:0 1px 0 rgba(0,0,0,.35)}
.tw-alb-wax-r{background:radial-gradient(circle at 36% 30%,#93a6ad,#657c85 45%,#465d66 78%,#334750)}
.tw-alb-wax-sr{background:radial-gradient(circle at 36% 30%,#d3857c,#a8424c 46%,#7e2b39 78%,#64202c)}
.tw-alb-wax-ssr{background:radial-gradient(circle at 36% 30%,#ffecac,#ddb861 42%,#b58a3a 75%,#7e5d28);color:#4b3413;text-shadow:0 1px 0 rgba(255,240,200,.55);box-shadow:0 3px 8px rgba(50,30,10,.42),0 0 14px rgba(255,214,130,.5),inset 0 2px 3px rgba(255,240,200,.55),inset 0 -3px 5px rgba(90,60,20,.45)}
.tw-alb-wax-ssr:before,.tw-alb-newwax.tw-alb-wax-ssr:before{border-color:rgba(90,60,20,.35)}
.tw-alb-kindtag{display:inline-flex;align-items:center;height:22px;padding:0 7px;border-radius:2px;flex:0 0 auto;white-space:nowrap;
  font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:12.5px;font-weight:700;letter-spacing:.06em;line-height:1;color:#5a452c;
  background:linear-gradient(180deg,#f1dfb8,#e4cb9c);border:1px solid rgba(150,115,65,.45);transform:rotate(-1.8deg);
  box-shadow:0 1px 2px rgba(70,50,25,.22)}
.tw-alb-kindtag-companion{background:linear-gradient(180deg,#f2d8c8,#e8c4ae);color:#7c4b30}
.tw-alb-kindtag-keepsake{background:linear-gradient(180deg,#dfe8cf,#cfdbbc);color:#50643c}
.tw-alb-kindtag-night{background:linear-gradient(180deg,#dcd9ec,#cbc7e0);color:#4d466c}
.tw-alb-kindtag-photo{background:linear-gradient(180deg,#f1e7c9,#e8dab5);color:#6d5731}
.tw-alb-cap{position:relative;z-index:5;display:flex;flex-direction:column;gap:2px;padding:8px 3px 9px;min-width:0}
.tw-alb-cap-row{display:flex;align-items:baseline;gap:7px;min-width:0}
.tw-alb-city{flex:0 1 auto;min-width:0;font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC",serif;font-size:24px;line-height:1.12;letter-spacing:.02em;
  color:#463421;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tw-alb-date{margin-left:auto;flex:0 0 auto;font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:12.5px;line-height:1.3;color:#8d765a;
  letter-spacing:.02em;white-space:nowrap}
.tw-alb-cap-sub{display:flex;align-items:center;gap:6px;min-height:17px}
.tw-alb-sub{flex:1 1 auto;min-width:0;font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:13.5px;line-height:1.2;color:#7a6348;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tw-alb-copies{margin-left:auto;flex:0 0 auto;font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:13px;line-height:17px;color:#8f6038;
  background:rgba(230,205,160,.62);border:1px solid rgba(160,120,70,.36);border-radius:2px;padding:0 5px;transform:rotate(2deg)}
.tw-alb-excerpt{display:none;font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:13.5px;line-height:1.55;color:#6b5740;
  margin-top:4px;border-top:1px dashed rgba(150,115,70,.26);padding-top:4px;overflow:hidden}
.tw-alb-newmark{position:absolute;z-index:10;left:-8px;top:-8px;font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:12.5px;font-weight:700;
  color:#fff3dc;background:linear-gradient(180deg,#c2583e,#9c3b29);padding:2px 6px 3px;border-radius:2px;transform:rotate(-6deg);
  box-shadow:0 2px 4px rgba(40,20,10,.35)}
.tw-alb-slap{position:absolute;z-index:10;inset:4px;border-radius:4px;pointer-events:none;animation:tw-alb-slap .55s ease-out both;
  background:radial-gradient(circle at 52% 46%,rgba(255,246,214,.6),rgba(255,246,214,0) 62%)}
.tw-alb-slap:after{content:"啪";position:absolute;right:10px;top:-24px;font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:21px;font-weight:700;
  color:#9a4a2c;text-shadow:0 1px 0 rgba(255,246,224,.7);animation:tw-alb-slapword .55s ease-out both}
.tw-alb-card.tw-alb-just{animation:tw-alb-stick .55s cubic-bezier(.2,.9,.3,1.06) both}
.tw-alb-card.tw-alb-focus .tw-alb-paper{animation:tw-alb-focuspulse 1.25s ease-out both}
.tw-alb-card.tw-alb-focus{z-index:8}

/* ─────────── 空位 / 空册（留白不是空表） ─────────── */
.tw-alb-slot-empty .tw-alb-emptyframe{position:relative;width:min(86%,292px);aspect-ratio:4 / 3;border-radius:3px;display:flex;flex-direction:column;align-items:center;
  justify-content:center;gap:5px;color:#9a8466;transform:rotate(-1deg);
  background:rgba(255,251,240,.42);border:1.5px dashed rgba(150,115,70,.36);box-shadow:inset 0 0 26px rgba(160,120,70,.09)}
.tw-alb-emptyframe .tw-alb-tape{top:-9px;width:52px;margin-left:-26px;height:17px;opacity:.72}
.tw-alb-emptyframe-mark{display:flex;align-items:center;justify-content:center;width:46px;height:46px;border-radius:50%;border:1px solid rgba(150,115,70,.3);
  font-size:22px;line-height:1;color:rgba(150,115,70,.5);transform:rotate(-8deg)}
.tw-alb-emptyframe-note{font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:20px;letter-spacing:.1em;color:#8d7759;transform:rotate(-1.5deg)}
.tw-alb-emptyframe-sub{font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:12.5px;letter-spacing:.04em;color:#a89472}
.tw-alb-ec{position:absolute;z-index:7;width:26px;height:26px;pointer-events:none;background:linear-gradient(135deg,#c99f68,#ab814c 55%,#8d6738);
  box-shadow:0 1px 2px rgba(50,35,15,.35);opacity:.92}
.tw-alb-ec-tl{left:-6px;top:-6px;clip-path:polygon(0 0,100% 0,0 100%)}
.tw-alb-ec-tr{right:-6px;top:-6px;clip-path:polygon(0 0,100% 0,100% 100%)}
.tw-alb-ec-bl{left:-6px;bottom:-6px;clip-path:polygon(0 0,0 100%,100% 100%)}
.tw-alb-ec-br{right:-6px;bottom:-6px;clip-path:polygon(100% 0,100% 100%,0 100%)}
.tw-alb-slot-empty.is-target .tw-alb-emptyframe{border-color:rgba(190,110,70,.62);background:rgba(255,247,228,.74);animation:tw-alb-targetpulse 1.5s ease-in-out infinite}
.tw-alb-emptyblank{position:relative;width:min(90%,300px);aspect-ratio:4 / 3;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;
  background:linear-gradient(180deg,#fffdf6,#fbf4e5);border-radius:3px;transform:rotate(-1.6deg);
  box-shadow:0 13px 26px rgba(55,38,18,.28),inset 0 0 0 1px rgba(255,255,255,.7)}
.tw-alb-emptyblank-art{display:flex;align-items:center;justify-content:center;width:64px;height:64px;border-radius:50%;border:1px dashed rgba(150,115,70,.38);
  color:rgba(150,115,70,.42);font-size:26px;line-height:1;transform:rotate(-6deg)}
.tw-alb-emptyblank-line{font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC",serif;font-size:26px;line-height:1.2;color:#6f5b42;letter-spacing:.05em;transform:rotate(-1.5deg)}
.tw-alb-emptyblank-sub{font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:13px;color:#9a8569;letter-spacing:.04em}
.tw-alb-emptyalbum-next{display:flex;flex-direction:column;align-items:center;gap:8px;color:#9a8466}
.tw-alb-emptystamp{position:relative;width:76px;height:88px;display:flex;align-items:center;justify-content:center;background:linear-gradient(180deg,#fffdf5,#f6eedb);
  border-radius:2px;transform:rotate(4deg);color:#c3ae87;font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:30px;line-height:1;
  box-shadow:0 4px 10px rgba(55,38,18,.24),0 0 0 1px rgba(140,110,70,.25)}
.tw-alb-emptystamp:before{content:"";position:absolute;inset:5px;border:1px dashed rgba(150,115,70,.32);border-radius:1px}
.tw-alb-emptystamp i{font-style:normal;opacity:.7}
.tw-alb-emptyalbum-note{font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:22px;color:#8a7356;letter-spacing:.08em;transform:rotate(-2deg)}
.tw-alb-emptyalbum-sub{font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:12.5px;color:#a89472;letter-spacing:.03em}
.tw-alb-pencilline{width:120px;height:10px;border-radius:50%;transform:rotate(-2deg);background:radial-gradient(ellipse at 50% 50%,rgba(130,105,70,.24),rgba(130,105,70,0) 70%)}

/* ─────────── 右下角 ·「刚寄到 · n 张」硫酸纸封套 ─────────── */
.tw-alb-spread.has-envelope .tw-alb-pagebody{padding-bottom:118px}
.tw-alb-envelope{position:absolute;z-index:16;right:10px;bottom:60px;width:270px;height:92px;
  border:1px solid rgba(255,252,242,.92);border-radius:5px 5px 6px 6px;transform:rotate(-1.2deg);
  background:linear-gradient(150deg,rgba(252,248,238,.97),rgba(240,231,214,.97) 52%,rgba(247,240,225,.97));
  box-shadow:0 12px 24px rgba(30,20,10,.4),0 2px 5px rgba(30,20,10,.24),inset 0 0 0 1px rgba(255,255,255,.72);
  transition:transform .18s ease,box-shadow .18s ease}
.tw-alb-envelope:hover{transform:translateY(-4px) rotate(-.4deg);box-shadow:0 18px 30px rgba(30,20,10,.44),0 3px 7px rgba(30,20,10,.26),inset 0 0 0 1px rgba(255,255,255,.82)}
.tw-alb-envelope:before{content:"";position:absolute;left:0;right:0;top:52%;height:1px;pointer-events:none;z-index:2;
  background:linear-gradient(90deg,rgba(255,255,255,0),rgba(255,255,255,.75),rgba(255,255,255,0));box-shadow:0 1px 0 rgba(130,105,70,.18)}
.tw-alb-envelope:after{content:"";position:absolute;right:0;top:0;width:40px;height:40px;pointer-events:none;border-radius:0 5px 0 0;z-index:2;
  background:linear-gradient(225deg,rgba(255,255,255,.62) 0,rgba(255,255,255,.62) 44%,rgba(130,105,70,.18) 46%,rgba(130,105,70,0) 51%)}
.tw-alb-veil .tw-alb-env-main{position:absolute;inset:0;z-index:1;display:flex;align-items:center;gap:8px;padding:9px 12px 9px 9px;cursor:pointer;text-align:left;
  color:#463421;border:0;border-radius:5px 5px 6px 6px;background:transparent}
.tw-alb-veil .tw-alb-env-main:focus-visible{outline:2px dashed #8a6b45;outline-offset:3px;border-radius:6px}
.tw-alb-veil .tw-alb-env-all{position:absolute;z-index:4;right:10px;bottom:6px;min-height:36px;padding:0 9px;cursor:pointer;display:inline-flex;align-items:center;
  font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:13px;font-weight:700;letter-spacing:.04em;color:#7a4a2c;transform:rotate(1.6deg);
  background:rgba(255,250,238,.82);border:1px solid rgba(150,115,65,.45);border-radius:2px;box-shadow:0 1px 2px rgba(60,40,20,.16)}
.tw-alb-veil .tw-alb-env-all:hover{background:#fff7e6;color:#5f3820}
.tw-alb-veil .tw-alb-env-all:focus-visible{outline:2px dashed #8a6b45;outline-offset:2px}
.tw-alb-env-thumb{position:relative;z-index:1;flex:0 0 96px;width:96px;height:70px;border-radius:2px;overflow:hidden;transform:rotate(-3.5deg);pointer-events:none;
  background:#e7dbc2;border:3px solid #fffdf7;box-shadow:0 3px 8px rgba(40,25,10,.35)}
.tw-alb-env-img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}
.tw-alb-env-glass{position:absolute;inset:0;pointer-events:none;
  background:linear-gradient(150deg,rgba(255,255,255,.42) 0%,rgba(255,255,255,.05) 36%,rgba(252,246,230,.52) 100%)}
.tw-alb-env-copy{position:relative;z-index:1;display:flex;flex-direction:column;gap:5px;min-width:0;flex:1 1 auto;padding-left:5px}
.tw-alb-env-tag{font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:14px;font-weight:700;letter-spacing:.02em;color:#5a4327;white-space:nowrap}
.tw-alb-env-cta{align-self:flex-start;font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:14px;font-weight:700;color:#8a4526;border-bottom:1px dashed rgba(138,69,38,.6);padding-bottom:1px;text-shadow:0 1px 0 rgba(255,250,240,.55)}
.tw-alb-envelope:hover .tw-alb-env-cta{color:#6f3419}
.tw-alb-env-seal{position:absolute;z-index:3;top:-12px;right:-8px;width:36px;height:36px;border-radius:50%;display:flex;align-items:center;justify-content:center;
  font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:13.5px;font-weight:700;color:#fff2dc;transform:rotate(8deg);
  background:radial-gradient(circle at 36% 30%,#d97a5a,#b0503a 45%,#8a3527 78%,#6f281d);
  box-shadow:0 3px 6px rgba(50,25,10,.42),inset 0 2px 3px rgba(255,220,190,.42),0 0 0 2px rgba(255,235,210,.22)}
.tw-alb-slot-empty.is-pending .tw-alb-emptyframe{border-color:rgba(160,120,70,.5);background:rgba(255,249,235,.58)}

/* ─────────── 新到 · 硫酸纸封套里的明信片（旧 in-slot 方案保留样式；当前用右下角封套） ─────────── */
.tw-alb-slotbox{position:relative;width:min(100%,324px);display:flex;justify-content:center}
.tw-alb-sleeve{position:relative;width:100%;display:flex;flex-direction:column;padding:9px 9px 7px;border-radius:6px 6px 5px 5px;cursor:grab;text-align:left;color:#4b3824;
  border:1px solid rgba(255,252,242,.92);touch-action:none;-webkit-tap-highlight-color:transparent;
  background:linear-gradient(140deg,rgba(252,247,235,.96),rgba(238,228,208,.94) 55%,rgba(246,237,218,.96));
  box-shadow:0 14px 28px rgba(50,33,15,.34),0 2px 5px rgba(50,33,15,.22),inset 0 0 0 1px rgba(255,255,255,.6),inset 0 0 26px rgba(255,255,255,.38);
  transform:rotate(-1.4deg);transition:transform .2s cubic-bezier(.2,.8,.3,1.1),box-shadow .2s}
.tw-alb-sleeve:hover{transform:translateY(-4px) rotate(-.5deg);box-shadow:0 20px 36px rgba(50,33,15,.4),0 3px 8px rgba(50,33,15,.24),inset 0 0 0 1px rgba(255,255,255,.7),inset 0 0 26px rgba(255,255,255,.45)}
.tw-alb-sleeve:active{cursor:grabbing}
.tw-alb-sleeve:focus-visible{outline:2px dashed #8a6b45;outline-offset:5px;border-radius:6px}
.tw-alb-sleeve-art{position:relative;display:block;aspect-ratio:4 / 3;overflow:hidden;border-radius:2px;background:#e7dbc2;
  box-shadow:inset 0 0 0 1px rgba(90,70,40,.16),0 2px 5px rgba(60,40,20,.18)}
.tw-alb-sleeve-img{filter:saturate(.93) brightness(1.02) contrast(.97)}
.tw-alb-sleeve-film{position:absolute;inset:0;pointer-events:none;z-index:2;
  background:linear-gradient(158deg,rgba(255,255,255,.36) 0%,rgba(255,255,255,.05) 30%,rgba(255,252,242,.25) 54%,rgba(252,246,229,.66) 100%)}
.tw-alb-sleeve-film:after{content:"";position:absolute;left:0;right:0;top:57%;height:1px;background:linear-gradient(90deg,rgba(255,255,255,0),rgba(255,255,255,.85),rgba(255,255,255,0));
  box-shadow:0 1px 0 rgba(120,95,60,.22)}
.tw-alb-sleeve-gloss{position:absolute;inset:0;z-index:3;pointer-events:none;transform:translateX(-12%);transition:transform .5s ease;
  background:linear-gradient(118deg,rgba(255,255,255,0) 22%,rgba(255,255,255,.42) 34%,rgba(255,255,255,.06) 43%,rgba(255,255,255,0) 56%)}
.tw-alb-sleeve:hover .tw-alb-sleeve-gloss{transform:translateX(10%)}
.tw-alb-sleeve-tag{position:absolute;z-index:6;top:15px;left:-8px;padding:2px 9px;border-radius:2px;transform:rotate(-3deg);white-space:nowrap;
  font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:12.5px;font-weight:700;color:#5a4327;letter-spacing:.03em;
  background:linear-gradient(180deg,#f4e3bd,#e7d0a4);border:1px solid rgba(150,115,65,.45);box-shadow:0 2px 4px rgba(60,40,20,.26)}
.tw-alb-sleeve-seal{position:absolute;z-index:7;top:-12px;right:-9px;width:38px;height:38px;border-radius:50%;display:flex;align-items:center;justify-content:center;
  font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:14px;font-weight:700;color:#fff2dc;transform:rotate(8deg);
  background:radial-gradient(circle at 36% 30%,#d97a5a,#b0503a 45%,#8a3527 78%,#6f281d);
  box-shadow:0 3px 6px rgba(50,25,10,.42),inset 0 2px 3px rgba(255,220,190,.42),0 0 0 2px rgba(255,235,210,.25)}
.tw-alb-sleeve-foot{display:flex;align-items:baseline;gap:7px;padding:8px 3px 0;min-width:0}
.tw-alb-sleeve-name{flex:0 1 auto;min-width:0;font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:22px;line-height:1.15;font-weight:700;color:#463421;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tw-alb-sleeve-meta{flex:0 0 auto;font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:12.5px;color:#8d765a}
.tw-alb-sleeve-cta{margin-left:auto;flex:0 0 auto;font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:12.5px;color:#a05b3b;white-space:nowrap;
  border-bottom:1px dashed rgba(160,91,59,.55);padding-bottom:1px}
.tw-alb-sleeve:hover .tw-alb-sleeve-cta{color:#8a4526}
.tw-alb-newcue{position:absolute;z-index:16;right:10px;bottom:60px;min-height:44px;display:inline-flex;align-items:center;gap:7px;padding:7px 12px 7px 10px;
  cursor:pointer;color:#4b3824;font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:14px;font-weight:700;letter-spacing:.02em;transform:rotate(-1.2deg);
  background:linear-gradient(180deg,#fbf1da,#efdfbd);border:1px solid rgba(150,115,65,.5);border-radius:4px 4px 8px 8px;
  box-shadow:0 8px 16px rgba(30,20,10,.34),0 2px 4px rgba(30,20,10,.2),inset 0 1px 0 rgba(255,255,255,.6);transition:transform .16s,box-shadow .16s}
.tw-alb-newcue:hover{transform:translateY(-3px) rotate(-.4deg);box-shadow:0 12px 20px rgba(30,20,10,.38),0 2px 5px rgba(30,20,10,.22)}
.tw-alb-newcue:focus-visible{outline:2px dashed #8a6b45;outline-offset:3px}
.tw-alb-newcue-dot{flex:0 0 auto;width:10px;height:10px;border-radius:50%;background:radial-gradient(circle at 36% 30%,#d97a5a,#a64631 70%);box-shadow:0 0 0 2px rgba(180,80,55,.16)}
.tw-alb-newcue-go{font-size:19px;line-height:1;color:#8a5a34;margin-left:1px}

/* ─────────── 翻页：一整张纸翻过去（rotateY + 阴影） ─────────── */
.tw-alb-leaf{position:absolute;z-index:20;top:0;bottom:0;width:50%;pointer-events:none;transform-style:preserve-3d;backface-visibility:hidden;overflow:hidden;
  border-radius:2px;box-shadow:0 10px 26px rgba(40,25,10,.38);
  background:linear-gradient(90deg,#f6ecd7 0%,#f1e2c7 55%,#e4d1b0 100%)}
.tw-alb-leaf:before{content:"";position:absolute;inset:0;background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.78' numOctaves='2'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='.3'/%3E%3C/svg%3E");mix-blend-mode:multiply}
.tw-alb-leaf:after{content:"";position:absolute;inset:8px;border:1px solid rgba(150,112,62,.16);border-radius:2px}
.tw-alb-leaf-next{left:50%;transform-origin:left center;animation:tw-alb-turn-next .4s cubic-bezier(.4,.05,.35,1) both}
.tw-alb-leaf-prev{right:50%;transform-origin:right center;animation:tw-alb-turn-prev .4s cubic-bezier(.4,.05,.35,1) both}

/* ─────────── 世界集邮折页：地图 + 6 洲页签 + 100 枚邮票 ─────────── */
.tw-alb-atlas{position:absolute;inset:0;z-index:5;display:flex;flex-direction:column;gap:5px;padding:10px 12px 8px;overflow:hidden;border-radius:0 8px 8px 0;
  background:linear-gradient(180deg,#faf2e1 0%,#f4e9d3 50%,#eddfc4 100%);animation:tw-alb-unfold .36s cubic-bezier(.2,.9,.3,1.06) both}
.tw-alb-atlas:before{content:"";position:absolute;z-index:1;inset:8px;border:1px solid rgba(150,112,62,.18);border-radius:2px;pointer-events:none}
.tw-alb-atlas-mapbg{position:absolute;z-index:0;left:0;right:0;top:0;height:44%;width:100%;object-fit:cover;object-position:center 42%;opacity:.14;
  filter:sepia(.55) saturate(.72);pointer-events:none;-webkit-mask-image:linear-gradient(180deg,#000 20%,transparent 100%);mask-image:linear-gradient(180deg,#000 20%,transparent 100%)}
.tw-alb-atlas-head{position:relative;z-index:2;flex:0 0 auto;display:flex;align-items:center;gap:10px;height:46px}
.tw-alb-foldtag{flex:0 0 auto;margin-left:2px;padding:2px 8px 3px;font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:12.5px;line-height:1.2;color:#6b5335;white-space:nowrap;
  background:linear-gradient(180deg,#f7ecd4,#ecdcbb);border:1px solid rgba(150,115,65,.42);border-radius:2px;transform:rotate(-1.4deg);box-shadow:0 1px 2px rgba(60,40,20,.16)}
.tw-alb-mapchip{position:relative;flex:0 0 auto;width:92px;height:46px;display:block;border-radius:2px;transform:rotate(-1.4deg);background:#e6dcc4;
  box-shadow:0 3px 8px rgba(50,35,15,.28),0 0 0 3px #fdf8ec,0 0 0 4px rgba(150,115,70,.34)}
.tw-alb-mapimg{width:100%;height:100%;object-fit:cover;object-position:center 42%;display:block;filter:sepia(.34) saturate(.9) contrast(.95)}
.tw-alb-mapfb{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-family:"Kaiti SC","KaiTi",serif;color:#a08a6a;font-size:16px;background:#efe4cc}
.tw-alb-mapchip-tape{position:absolute;left:50%;top:-8px;width:36px;height:13px;margin-left:-18px;transform:rotate(-3deg);background:rgba(228,203,152,.9);
  box-shadow:0 1px 2px rgba(60,40,20,.22);z-index:2}
.tw-alb-atlas-titles{display:flex;flex-direction:column;gap:1px;min-width:0}
.tw-alb-atlas-title{font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC",serif;font-size:23px;line-height:1.15;color:#463421;letter-spacing:.05em;font-weight:700}
.tw-alb-atlas-sub{font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:12.5px;line-height:1.3;color:#9a8466;letter-spacing:.09em}
.tw-alb-plaque{margin-left:auto;flex:0 0 auto;position:relative;display:flex;align-items:baseline;gap:4px;padding:4px 13px 3px;border-radius:3px;color:#4b3415;
  background:linear-gradient(180deg,#f7e1a8 0%,#dcb96c 55%,#c59c4a 100%);border:1px solid #9a7532;
  box-shadow:0 2px 5px rgba(60,40,15,.3),inset 0 1px 0 rgba(255,245,210,.75),inset 0 -1px 0 rgba(90,60,20,.32);font-family:Georgia,"Times New Roman",serif}
.tw-alb-plaque:before,.tw-alb-plaque:after{content:"";position:absolute;top:4px;width:3px;height:3px;border-radius:50%;background:rgba(90,60,20,.42)}
.tw-alb-plaque:before{left:4px}
.tw-alb-plaque:after{right:4px}
.tw-alb-plaque-label{font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:12.5px;letter-spacing:.05em}
.tw-alb-plaque-num{font-size:22px;line-height:1;font-weight:700}
.tw-alb-plaque-total{font-size:12.5px;line-height:1}
.tw-alb-plaque i{font-style:normal;font-size:13px;opacity:.55}

.tw-alb-conttabs{position:relative;z-index:2;flex:0 0 auto;display:flex;align-items:center;gap:6px;height:36px;padding:0 1px}
.tw-alb-veil .tw-alb-cstep{flex:0 0 36px;width:36px;height:36px;min-width:36px;min-height:36px;display:flex;align-items:center;justify-content:center;padding:0;
  cursor:pointer;border:1px solid rgba(150,115,65,.45);border-radius:3px;color:#6b5335;font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:21px;line-height:1;
  background:linear-gradient(180deg,#fbf3e1,#eddfc4);box-shadow:0 2px 4px rgba(60,40,20,.16);transform:rotate(-1deg);transition:background .14s,transform .14s}
.tw-alb-veil .tw-alb-cstep:hover{background:#fff7e6;transform:translateY(-2px)}
.tw-alb-veil .tw-alb-cstep:focus-visible{outline:2px dashed #8a6b45;outline-offset:2px}
.tw-alb-veil .tw-alb-contab{flex:0 0 auto;height:34px;display:inline-flex;align-items:center;justify-content:center;gap:5px;padding:0 11px;cursor:pointer;overflow:hidden;
  border:1px solid rgba(150,115,65,.42);border-bottom-color:rgba(150,115,65,.62);
  clip-path:polygon(0 0,calc(100% - 7px) 0,100% 7px,100% 100%,0 100%);
  background:linear-gradient(180deg,#fbf4e4 0%,#f0e3cb 100%);color:#6b5335;font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC",serif;
  box-shadow:0 2px 4px rgba(60,40,20,.14);transition:background .14s,transform .14s,color .14s}
.tw-alb-veil .tw-alb-contab:nth-child(odd){transform:rotate(-.7deg)}
.tw-alb-veil .tw-alb-contab:nth-child(even){transform:rotate(.5deg)}
.tw-alb-contab b{font-size:14px;font-weight:700;letter-spacing:.02em;white-space:nowrap}
.tw-alb-contab small{font-family:"Microsoft YaHei UI","PingFang SC",sans-serif;font-size:11.5px;line-height:1;color:#886a45;white-space:nowrap;letter-spacing:0}
.tw-alb-veil .tw-alb-contab:hover{background:linear-gradient(180deg,#fff9ec,#f6ead3);transform:translateY(-2px) rotate(0deg)}
.tw-alb-veil .tw-alb-contab:focus-visible{outline:2px dashed #8a6b45;outline-offset:2px}
.tw-alb-veil .tw-alb-contab.is-on{background:linear-gradient(180deg,#58634b,#3f4a35);color:#f6e8c8;border-color:#37412d;transform:translateY(-1px) rotate(0deg);
  box-shadow:0 3px 7px rgba(30,20,10,.35),inset 0 1px 0 rgba(255,240,200,.2)}
.tw-alb-contab.is-on small{color:#e2cf9c}

.tw-alb-stampwrap{position:relative;z-index:2;flex:1 1 auto;min-height:0}
.tw-alb-stampgridwrap{height:100%;min-height:0}
.tw-alb-stampgridwrap[hidden]{display:none !important}
.tw-alb-stampgrid{height:100%;display:grid;grid-template-columns:repeat(var(--tw-cols,5),minmax(0,1fr));grid-template-rows:repeat(var(--tw-rows,3),minmax(0,1fr));gap:7px 8px;padding:1px 1px}
.tw-alb-stamp{position:relative;display:flex;flex-direction:column;min-width:0;min-height:0;padding:4px 4px 0;overflow:hidden;cursor:pointer;text-align:left;
  border:0;border-radius:2px;background:linear-gradient(180deg,#fffef9,#fbf5e6);color:#463421;box-shadow:0 3px 7px rgba(60,40,20,.26),0 0 0 1px rgba(140,110,70,.24);
  transform:rotate(var(--tw-alb-tilt,0deg));transition:transform .16s cubic-bezier(.2,.8,.3,1.15),box-shadow .16s;-webkit-tap-highlight-color:transparent}
.tw-alb-stamp:before{content:"";position:absolute;inset:0;z-index:3;pointer-events:none;border-radius:2px;
  background:
    radial-gradient(circle at 50% 0,#f7f0e2 2.1px,rgba(247,240,226,0) 2.6px) 0 0 / 7px 4px repeat-x,
    radial-gradient(circle at 50% 100%,#f7f0e2 2.1px,rgba(247,240,226,0) 2.6px) 0 100% / 7px 4px repeat-x,
    radial-gradient(circle at 0 50%,#f7f0e2 2.1px,rgba(247,240,226,0) 2.6px) 0 0 / 4px 7px repeat-y,
    radial-gradient(circle at 100% 50%,#f7f0e2 2.1px,rgba(247,240,226,0) 2.6px) 100% 0 / 4px 7px repeat-y}
.tw-alb-stamp.is-owned:hover{transform:translateY(-3px) rotate(0deg) scale(1.035);box-shadow:0 9px 18px rgba(50,30,10,.36),0 0 0 1px rgba(140,110,70,.36);z-index:6}
.tw-alb-stamp:active{transform:translateY(0) scale(.985)}
.tw-alb-stamp:focus-visible{outline:2px dashed #8a6b45;outline-offset:2px;z-index:7}
.tw-alb-stamp.is-empty{background:linear-gradient(180deg,#eee1c9,#e6d6b8);box-shadow:inset 0 0 0 1px rgba(140,110,70,.24),inset 0 0 22px rgba(160,125,80,.12),0 1px 2px rgba(60,40,20,.12)}
.tw-alb-stamp.is-empty:hover{transform:translateY(-1px) rotate(0deg);box-shadow:inset 0 0 0 1px rgba(140,110,70,.3),inset 0 0 22px rgba(160,125,80,.16),0 3px 6px rgba(60,40,20,.18)}
.tw-alb-stamp.is-shake{animation:tw-alb-shake .4s cubic-bezier(.36,.07,.19,.97) both}
.tw-alb-stamp-img{flex:1 1 0;min-height:0;width:100%;height:auto;object-fit:cover;display:block;border-radius:1px;background:#e7dbc2}
.tw-alb-stamp-fb{flex:1 1 0;min-height:0;display:flex;align-items:center;justify-content:center;font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:24px;
  color:#b3a07e;background:#e7dbc2;border-radius:1px}
.tw-alb-stamp-void{flex:1 1 0;min-height:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;border-radius:1px;color:rgba(130,100,62,.56);
  background:radial-gradient(ellipse at 50% 42%,rgba(255,251,238,.4),rgba(255,251,238,0) 72%)}
.tw-alb-voidsvg{width:62%;height:auto;max-height:60%;display:block;filter:drop-shadow(0 1px 0 rgba(255,250,235,.78))}
.tw-alb-voidmark{font-style:normal;font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:12px;line-height:1.1;letter-spacing:.2em;text-indent:.2em;
  color:rgba(120,92,58,.56);text-shadow:0 1px 0 rgba(255,250,235,.65)}
.tw-alb-stamp-pm{position:absolute;z-index:4;top:10px;right:9px;width:22px;height:22px;border-radius:50%;pointer-events:none;opacity:.82;transform:rotate(-10deg);
  border:2px solid rgba(168,62,44,.72);box-shadow:inset 0 0 0 2px rgba(255,250,235,.5),0 0 0 1px rgba(255,250,235,.35);background:rgba(180,80,55,.07)}
.tw-alb-stamp-pm:after{content:"";position:absolute;left:50%;top:50%;width:5px;height:5px;margin:-2.5px 0 0 -2.5px;border-radius:50%;background:rgba(168,62,44,.55)}
.tw-alb-stamp-foot{position:relative;z-index:2;flex:0 0 auto;display:flex;flex-direction:column;gap:0;padding:3px 3px 2px;min-width:0}
.tw-alb-stamp-name{font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC",serif;font-size:13.5px;line-height:17px;font-weight:700;color:#463421;
  letter-spacing:.01em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
.tw-alb-stamp-sub{font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:11.5px;line-height:14px;color:#8d765a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tw-alb-stamp.is-empty .tw-alb-stamp-name{color:#a89474;font-weight:600}
.tw-alb-atlasfoot{position:relative;z-index:2;flex:0 0 auto;height:26px;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:0 2px}
.tw-alb-legend{display:inline-flex;align-items:center;gap:5px;font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:12px;line-height:1;color:#8a7356;white-space:nowrap}
.tw-alb-legend-void{flex:0 0 auto;width:13px;height:15px;border-radius:1px;background:linear-gradient(180deg,#f2e7d1,#e8d9bd);border:1px solid rgba(140,110,70,.4);
  box-shadow:inset 0 0 0 1px rgba(255,250,235,.4);margin-right:1px}
.tw-alb-legend-ring{flex:0 0 auto;width:12px;height:12px;border-radius:50%;border:1.5px solid rgba(168,62,44,.72);margin-left:8px}
.tw-alb-foldinfo{font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:12.5px;line-height:1;color:#7d664a;letter-spacing:.04em;white-space:nowrap}
.tw-alb-atlastip{position:absolute;z-index:30;left:50%;bottom:44px;transform:translateX(-50%) rotate(-1.4deg);white-space:nowrap;padding:6px 17px;
  font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:15px;letter-spacing:.04em;color:#5a4327;
  background:linear-gradient(180deg,#fbf0d6,#efddb9);border:1px solid rgba(150,115,65,.5);border-radius:3px;box-shadow:0 5px 12px rgba(50,35,15,.32);
  animation:tw-alb-tip .24s ease both}

/* ─────────── 把封套里的相纸抽出来 → 贴进相角 ─────────── */
.tw-alb-newlayer{position:absolute;z-index:40;inset:0;display:flex;align-items:center;justify-content:center;padding:16px 18px;overflow:hidden;border-radius:8px;
  background:rgba(20,13,7,.56);backdrop-filter:blur(3px) saturate(.9);-webkit-backdrop-filter:blur(3px) saturate(.9);animation:tw-alb-fade .2s ease both}
.tw-alb-newstage{display:flex;align-items:center;justify-content:center;gap:26px;max-width:100%;max-height:100%}
.tw-alb-veil .tw-alb-newcard{position:relative;flex:0 0 auto;display:block;width:clamp(280px,42vw,400px);max-width:62%;padding:0;border:0;background:none;cursor:pointer;
  text-align:left;color:#4b3824;touch-action:none;-webkit-tap-highlight-color:transparent;filter:drop-shadow(0 22px 28px rgba(0,0,0,.48));
  transform:rotate(-2.2deg);transition:transform .18s ease;animation:tw-alb-lift .3s cubic-bezier(.2,.9,.3,1.06) both}
.tw-alb-veil .tw-alb-newcard:hover{transform:rotate(-.8deg) translateY(-4px)}
.tw-alb-veil .tw-alb-newcard:focus-visible{outline:2px dashed #ffe2a8;outline-offset:6px;border-radius:4px}
.tw-alb-veil .tw-alb-newcard.is-dragging{transition:none;cursor:grabbing;z-index:4;animation:none;filter:drop-shadow(0 30px 34px rgba(0,0,0,.55))}
.tw-alb-newpaper{display:block;padding:10px 10px 0;border-radius:3px;background:linear-gradient(180deg,#fffdf7,#faf3e4);
  box-shadow:0 24px 44px rgba(20,12,6,.5),inset 0 0 0 1px rgba(255,255,255,.82)}
.tw-alb-newart{position:relative;display:block;aspect-ratio:4 / 3;overflow:hidden;border-radius:1px;background:#e7dbc2;box-shadow:inset 0 0 0 1px rgba(90,70,40,.18)}
.tw-alb-newcap{display:flex;flex-direction:column;gap:3px;padding:9px 3px 10px;min-width:0}
.tw-alb-newcaprow{display:flex;align-items:baseline;gap:8px;min-width:0}
.tw-alb-newcity{flex:0 1 auto;min-width:0;font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC",serif;font-size:26px;line-height:1.15;font-weight:700;color:#463421;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tw-alb-newdate{margin-left:auto;flex:0 0 auto;font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:13px;color:#8d765a;white-space:nowrap}
.tw-alb-newsub{font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:14px;line-height:1.25;color:#7a6348}
.tw-alb-newnote{font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:13.5px;line-height:1.55;color:#6b5740;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.tw-alb-newprompt{flex:0 0 auto;width:166px;display:flex;flex-direction:column;align-items:flex-start;gap:9px;color:#f4e6cb}
.tw-alb-newtag{font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:15px;letter-spacing:.08em;color:#f0dcb6;border-bottom:1px solid rgba(240,220,180,.36);padding-bottom:4px}
.tw-alb-veil .tw-alb-stickbtn{min-height:44px;padding:9px 18px;cursor:pointer;font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC",serif;font-size:19px;font-weight:700;letter-spacing:.1em;
  color:#fff4e0;background:linear-gradient(180deg,#bb5a3e,#9d4029);border:1px solid rgba(255,225,185,.46);border-radius:3px;transform:rotate(-1.2deg);
  box-shadow:0 6px 14px rgba(20,10,5,.46),inset 0 1px 0 rgba(255,230,200,.36);transition:transform .16s,box-shadow .16s}
.tw-alb-veil .tw-alb-stickbtn:hover{transform:translateY(-2px) rotate(0deg);box-shadow:0 10px 18px rgba(20,10,5,.5),inset 0 1px 0 rgba(255,230,200,.42)}
.tw-alb-veil .tw-alb-stickbtn:focus-visible{outline:2px dashed #ffe2a8;outline-offset:3px}
.tw-alb-newhint{font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:12.5px;line-height:1.4;color:rgba(244,230,203,.78);letter-spacing:.03em}
.tw-alb-veil .tw-alb-newcancel{min-height:36px;padding:6px 2px;cursor:pointer;background:none;border:0;border-bottom:1px dashed rgba(240,220,180,.55);
  font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:13px;color:rgba(244,230,203,.9)}
.tw-alb-veil .tw-alb-newcancel:hover{color:#fff2d6;border-bottom-color:#f6e2b4}
.tw-alb-veil .tw-alb-newcancel:focus-visible{outline:2px dashed #ffe2a8;outline-offset:3px}

/* ─────────── 右侧书签 / 布带合上 / 邮票夹 / 静音 ─────────── */
.tw-alb-rail{position:absolute;z-index:22;top:-4px;right:0;bottom:-2px;width:38px;display:flex;flex-direction:column;align-items:flex-end;gap:6px;pointer-events:none}
.tw-alb-rail>*{pointer-events:auto}
.tw-alb-close{flex:0 0 auto;width:34px;height:62px;padding:9px 0 0;margin:0;cursor:pointer;display:flex;align-items:flex-start;justify-content:center;
  clip-path:polygon(0 0,100% 0,100% 100%,50% 82%,0 100%);color:#f5e3be;
  background:linear-gradient(180deg,#b24b32,#943927 55%,#7d2c1f);box-shadow:0 6px 12px rgba(20,10,5,.46);transform-origin:top center;transition:transform .16s,filter .16s}
.tw-alb-close:hover{transform:translateY(3px);filter:brightness(1.07)}
.tw-alb-close:focus-visible{outline:2px dashed #ffe2a8;outline-offset:2px}
.tw-alb-close-txt{writing-mode:vertical-rl;text-orientation:upright;font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:13.5px;font-weight:700;letter-spacing:.14em;line-height:1.2;
  text-shadow:0 1px 0 rgba(0,0,0,.35)}
.tw-alb-tabs{width:100%;display:flex;flex-direction:column;align-items:flex-end;gap:5px}
.tw-alb-veil .tw-alb-tab{flex:0 0 auto;width:36px;height:72px;padding:8px 0 6px;margin:0;cursor:pointer;display:flex;align-items:center;justify-content:center;
  writing-mode:vertical-rl;text-orientation:upright;font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:13.5px;font-weight:700;letter-spacing:.14em;line-height:1.1;
  border:1px solid rgba(130,100,60,.4);border-right:0;border-radius:5px 0 0 5px;color:#5a4629;transform-origin:right center;
  background:linear-gradient(90deg,#d2bf9c,#e4d3b2);box-shadow:-2px 3px 6px rgba(20,12,6,.32);transition:transform .16s,background .16s,color .16s}
.tw-alb-veil .tw-alb-tab:hover{transform:translateX(-3px);background:linear-gradient(90deg,#f1e4c9,#fbf2df)}
.tw-alb-veil .tw-alb-tab:focus-visible{outline:2px dashed #ffe2a8;outline-offset:2px}
.tw-alb-veil .tw-alb-tab.is-on{transform:translateX(-3px);color:#463421;border-color:rgba(150,115,65,.35);
  background:linear-gradient(90deg,#f7ecd6,#fef8ea);box-shadow:-3px 4px 9px rgba(20,12,6,.42),inset 0 0 0 1px rgba(255,255,255,.5)}
.tw-alb-veil .tw-alb-tab-album.is-on{background:linear-gradient(90deg,#f7ecd6,#fef8ea)}
.tw-alb-railfill{flex:1 1 auto;min-height:4px}
.tw-alb-stampclip{position:relative;flex:0 0 auto;width:38px;display:flex;flex-direction:column;align-items:center;padding-top:4px}
.tw-alb-ministamp{position:relative;width:34px;padding:4px 2px 3px;display:flex;flex-direction:column;align-items:center;gap:0;transform:rotate(3deg);
  background:linear-gradient(180deg,#fffdf5,#f5ecd7);border-radius:1px;box-shadow:0 4px 8px rgba(10,7,4,.5),0 0 0 1px rgba(140,110,70,.3)}
.tw-alb-ministamp b{font-family:Georgia,"Times New Roman",serif;font-size:16px;line-height:1.05;font-weight:700;color:#7a3a24}
.tw-alb-ministamp small{font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:11px;line-height:1.15;color:#8a6a45;letter-spacing:.06em}
.tw-alb-clip{position:absolute;z-index:3;top:1px;left:-5px;width:14px;height:26px;border:2px solid #c8a25d;border-bottom-color:transparent;border-radius:8px 8px 4px 4px;
  transform:rotate(12deg);box-shadow:0 1px 2px rgba(0,0,0,.45)}
.tw-alb-sr{position:absolute !important;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);clip-path:inset(50%);white-space:nowrap;border:0}

/* ─────────── 稀有度/类别修饰（纸感微差、不抢标记）+ 小件补充 ─────────── */
.tw-alb-slot-card{align-items:center}
.tw-alb-r-ssr .tw-alb-paper{box-shadow:0 13px 26px rgba(52,35,16,.3),0 3px 6px rgba(52,35,16,.2),inset 0 0 0 1px rgba(255,224,148,.58)}
.tw-alb-r-sr .tw-alb-tape{filter:saturate(1.06)}
.tw-alb-r-r .tw-alb-tape{filter:saturate(.9)}
.tw-alb-k-photo .tw-alb-paper{background:linear-gradient(180deg,#fffdf7,#fbf5e9 70%,#f6efdf 100%)}
.tw-alb-k-companion .tw-alb-paper{background:linear-gradient(180deg,#fffdf7,#fcf6ec 70%,#f8f0e2 100%)}
.tw-alb-k-keepsake .tw-alb-paper{background:linear-gradient(180deg,#fffdf7,#fbf7eb 70%,#f6f1e1 100%)}
.tw-alb-night .tw-alb-paper{background:linear-gradient(180deg,#fbf8f0,#f3edde 70%,#ece5d2 100%)}
.tw-alb-leaf-face{position:absolute;inset:0;display:block}
.tw-alb-newcue-tag{font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:14px;line-height:1.2;color:#4b3824;letter-spacing:.02em}
.tw-alb-veil .tw-alb-tab-atlas{background:linear-gradient(90deg,#c9c7a6,#ddd9b8)}
.tw-alb-veil .tw-alb-tab-journal{background:linear-gradient(90deg,#cbb48d,#e0cba6)}
.tw-alb-veil .tw-alb-tab-atlas.is-on{background:linear-gradient(90deg,#f7ecd6,#fef8ea)}
.tw-alb-veil .tw-alb-tab-journal:hover{background:linear-gradient(90deg,#f0e2c8,#fbf2df)}
.tw-alb-veil .tw-alb-cstep-prev{padding-right:2px}
.tw-alb-veil .tw-alb-cstep-next{padding-left:2px}

/* ─────────── V7：从册页拿起来的单张明信片（89 TwPostcardModal 的深桌纸卡语气） ───────────
 * 只作用在 data-v5-pc-from-book="1"（从册页/手账拿起来的那张）：深胡桃木桌板 + 册页同款暖金细边；
 * 删掉旧的「从明信片册拿起来看的」系统提示句；「翻到背面看看」变木牌；关闭钮 ≥36px。
 * 途中卡/拆包裹的明信片不走这套（fromBook=0），不受影响。 */
.tw-postcard-veil[data-v5-pc-from-book="1"]{padding:14px;background:radial-gradient(ellipse 64% 58% at 50% 32%,rgba(104,76,46,.6),rgba(22,15,10,.94) 72%),#17110b;backdrop-filter:blur(4px)}
.tw-postcard-veil[data-v5-pc-from-book="1"] .tw-pc-modal{position:relative;width:min(620px,100%);max-height:calc(100vh - 24px);padding:14px 14px 12px;gap:10px;border-radius:12px;
  background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.82' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix type='saturate' values='0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='.42'/%3E%3C/svg%3E"),
    linear-gradient(180deg,#4b3a28 0%,#372a1c 55%,#2a1f15 100%);
  border:1px solid rgba(214,180,110,.42);box-shadow:0 30px 60px rgba(0,0,0,.68),inset 0 0 0 1px rgba(255,238,200,.1),inset 0 0 46px rgba(0,0,0,.42);animation:tw-pop .3s cubic-bezier(.2,.9,.3,1.06) both}
.tw-postcard-veil[data-v5-pc-from-book="1"] .tw-pc-modal:before{content:"";position:absolute;inset:6px;border-radius:8px;border:1px solid rgba(224,192,126,.24);pointer-events:none}
.tw-postcard-veil[data-v5-pc-from-book="1"] .tw-x{right:10px;top:10px;width:36px;height:36px;font-size:20px;line-height:1;color:#5a3f22;background:#f7eedb;border-color:rgba(214,180,110,.65);box-shadow:0 2px 5px rgba(0,0,0,.35)}
.tw-postcard-veil[data-v5-pc-from-book="1"] .tw-x:hover{background:#fff7e5}
.tw-postcard-veil[data-v5-pc-from-book="1"] .tw-pc{box-shadow:0 14px 30px rgba(0,0,0,.55)}
.tw-postcard-veil[data-v5-pc-from-book="1"] .tw-pc-face,.tw-postcard-veil[data-v5-pc-from-book="1"] .tw-pc-inner{border-radius:4px}
.tw-postcard-veil[data-v5-pc-from-book="1"] .tw-pc-front,.tw-postcard-veil[data-v5-pc-from-book="1"] .tw-pc-back{border-radius:4px}
.tw-postcard-veil[data-v5-pc-from-book="1"] .tw-pc-hint{display:none}
.tw-postcard-veil[data-v5-pc-from-book="1"] .tw-pc-actions{padding-top:0}
.tw-postcard-veil[data-v5-pc-from-book="1"] .tw-pc-btn{min-height:38px;padding:7px 20px;font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC",serif;font-size:14.5px;font-weight:700;letter-spacing:.06em;
  color:#463421;border:1px solid #a88445;border-radius:3px;background:linear-gradient(180deg,#f5e3b8,#dfc183);transform:rotate(-.8deg);
  box-shadow:0 3px 8px rgba(0,0,0,.42),inset 0 1px 0 rgba(255,246,214,.72);transition:transform .16s,filter .16s}
.tw-postcard-veil[data-v5-pc-from-book="1"] .tw-pc-btn:hover{transform:translateY(-2px) rotate(0deg);filter:brightness(1.05)}
.tw-postcard-veil[data-v5-pc-from-book="1"] .tw-pc-btn:focus-visible{outline:2px dashed #ffe2a8;outline-offset:3px}
.tw-postcard-veil[data-v5-pc-from-book="1"] .tw-pc-btn-soft{background:linear-gradient(180deg,#e9d7ad,#d1b074)}
.tw-postcard-veil[data-v5-pc-from-book="1"] .tw-pc-back-date{font-size:11.5px}
.tw-postcard-veil[data-v5-pc-from-book="1"] .tw-pc-mark b{font-size:11px}
.tw-postcard-veil[data-v5-pc-from-book="1"] .tw-pc-mark small{font-size:11px}
.tw-postcard-veil[data-v5-pc-from-book="1"] .tw-pc-stamp small{font-size:11px;letter-spacing:.08em}

/* ─────────── 高屏：多露一点手记；矮屏收紧装饰不缩字 ─────────── */
@media (min-height: 600px){
  .tw-alb-excerpt{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
  .tw-alb-city{font-size:26px}
  .tw-alb-sleeve-name{font-size:24px}
  .tw-alb-page{padding:32px 14px 18px}
}
@media (max-height: 560px){
  .tw-alb-page{padding:27px 11px 12px}
  .tw-alb-spread.has-envelope .tw-alb-card.tw-bk-card{width:min(100%,278px)}
  .tw-alb-spread.has-envelope .tw-alb-city{font-size:22px}
  .tw-alb-city{font-size:23px}
  .tw-alb-pageno{font-size:15px;top:9px}
  .tw-alb-spine-title b{font-size:16px}
  .tw-alb-spine-title small{font-size:11px}
  .tw-alb-spine-vol,.tw-alb-spine-rule{display:none}
  .tw-alb-atlas{padding:8px 10px 6px;gap:4px}
  .tw-alb-atlas-title{font-size:21px}
  .tw-alb-atlas-head{height:42px}
  .tw-alb-mapchip{width:80px;height:40px}
  .tw-alb-conttabs{height:34px}
  .tw-alb-veil .tw-alb-contab{height:32px;padding:0 9px}
  .tw-alb-veil .tw-alb-cstep{flex-basis:34px;width:34px;height:34px;min-width:34px;min-height:34px}
  .tw-alb-stampgrid{gap:5px 7px}
  .tw-alb-stamp-name{font-size:13px;line-height:16px}
  .tw-alb-stamp-foot{padding:2px 3px 1px}
  .tw-alb-atlasfoot{height:22px}
  .tw-alb-veil .tw-alb-newcard{width:clamp(270px,40vw,360px)}
  .tw-alb-newcity{font-size:24px}
  .tw-postcard-veil[data-v5-pc-from-book="1"]{padding:10px}
  .tw-postcard-veil[data-v5-pc-from-book="1"] .tw-pc-modal{width:min(540px,100%);padding:10px 10px 8px;gap:6px}
  .tw-postcard-veil[data-v5-pc-from-book="1"] .tw-pc-btn{min-height:36px;padding:5px 16px;font-size:14px}
}
@media (max-width: 760px){
  .tw-alb-newstage{flex-direction:column;gap:12px}
  .tw-alb-veil .tw-alb-newcard{max-width:84%;width:min(78vw,360px)}
  .tw-alb-newprompt{width:100%;align-items:center;flex-direction:row;flex-wrap:wrap;justify-content:center;gap:8px 12px}
  .tw-alb-newtag{display:none}
  .tw-alb-spine-title small{display:none}
  .tw-alb-veil .tw-alb-contab small{display:none}
}
@media (prefers-reduced-motion: reduce){
  .tw-alb-leaf{display:none !important}
  .tw-alb-card.tw-alb-just{animation:none !important}
  .tw-alb-slap{display:none !important}
  .tw-alb-sleeve,.tw-alb-card.tw-bk-card,.tw-alb-veil .tw-alb-newcard{transition:none !important}
  .tw-alb-slot-empty.is-target .tw-alb-emptyframe{animation:none !important}
}

/* ─────────── 关键帧 ─────────── */
@keyframes tw-alb-open{0%{opacity:0;transform:translateY(20px) scale(.955)}100%{opacity:1;transform:translateY(0) scale(1)}}
@keyframes tw-alb-turn-next{0%{transform:rotateY(0deg)}100%{transform:rotateY(-170deg)}}
@keyframes tw-alb-turn-prev{0%{transform:rotateY(0deg)}100%{transform:rotateY(170deg)}}
@keyframes tw-alb-stick{0%{opacity:.2;transform:translateY(-30px) rotate(-7deg) scale(1.07)}58%{opacity:1;transform:translateY(3px) rotate(.5deg) scale(.992)}100%{opacity:1;transform:translateY(0) rotate(var(--tw-alb-tilt,0deg)) scale(1)}}
@keyframes tw-alb-slap{0%{opacity:0;transform:scale(.72)}22%{opacity:1}100%{opacity:0;transform:scale(1.24)}}
@keyframes tw-alb-slapword{0%{opacity:0;transform:translateY(8px) rotate(8deg) scale(.7)}22%{opacity:1;transform:translateY(0) rotate(8deg) scale(1.08)}68%{opacity:.9}100%{opacity:0;transform:translateY(-14px) rotate(8deg) scale(1)}}
@keyframes tw-alb-shake{0%,100%{transform:rotate(var(--tw-alb-tilt,0deg)) translateX(0)}20%{transform:rotate(-2deg) translateX(-3px)}40%{transform:rotate(1.5deg) translateX(3px)}60%{transform:rotate(-1deg) translateX(-2px)}80%{transform:rotate(.6deg) translateX(2px)}}
@keyframes tw-alb-focuspulse{0%{box-shadow:0 0 0 0 rgba(255,214,140,.85),0 13px 26px rgba(52,35,16,.3)}100%{box-shadow:0 0 0 12px rgba(255,214,140,0),0 13px 26px rgba(52,35,16,.3)}}
@keyframes tw-alb-targetpulse{0%,100%{box-shadow:0 0 0 3px rgba(255,214,140,.25),inset 0 0 26px rgba(255,214,140,.18)}50%{box-shadow:0 0 0 5px rgba(255,214,140,.52),inset 0 0 34px rgba(255,214,140,.34)}}
@keyframes tw-alb-unfold{0%{opacity:0;transform:rotateY(-10deg) translateX(-8px)}100%{opacity:1;transform:rotateY(0deg) translateX(0)}}
@keyframes tw-alb-lift{0%{opacity:0;transform:translateY(24px) scale(.94) rotate(-2.2deg)}100%{opacity:1;transform:translateY(0) scale(1) rotate(-2.2deg)}}
@keyframes tw-alb-tip{0%{opacity:0;transform:translateX(-50%) translateY(7px) rotate(-1.4deg)}100%{opacity:1;transform:translateX(-50%) translateY(0) rotate(-1.4deg)}}
@keyframes tw-alb-fade{0%{opacity:0}100%{opacity:1}}

`;
