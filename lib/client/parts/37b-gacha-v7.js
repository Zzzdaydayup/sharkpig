    /* ═══════════════════════════════════════════════════════════════════
     * V7 · 夜场「慢吞吞扭蛋剧场」（37b-gacha-v7.js，CSS）
     * 深靛夜场 + 暖黄铜 + 木台/纸云/灯串；机台是主角。只服务 89d 的 tw-gc-*。
     * 与旧 34 的 tw-gacha-* 互不覆盖：旧 TwCapsule 仍是缺件兜底。
     * ═══════════════════════════════════════════════════════════════════ */
    PANEL_CSS += `
/* —— V7 邮筒兜底（89g 未到位时才出现） —— */
.tw-mailfall-veil{background:radial-gradient(ellipse at 50% 40%,rgba(58,45,28,.42),rgba(40,30,18,.72))}
.tw-mailfall{position:relative;width:min(420px,calc(100vw - 40px));background:linear-gradient(180deg,#fff9ec,#f3e6cd);border:1px solid #c9a877;
  border-radius:18px;padding:26px 28px 24px;box-shadow:0 24px 60px rgba(20,14,8,.42)}
.tw-mailfall-title{display:block;font-size:20px;font-weight:700;color:#4f3d29;letter-spacing:.04em}
.tw-mailfall-text{margin:12px 0 0;font-size:13px;line-height:1.7;color:#7a6347}

/* ══════════════ 1. 根 / 大舞台 ══════════════ */
.tw-gc-veil{overflow:hidden!important;padding:10px!important;background:radial-gradient(ellipse at 50% 26%,#111834 0%,#070a18 55%,#020309 100%);color:#f4e6c8}
.tw-gc-veil button{font-family:inherit}
.tw-gc-veil button:focus-visible{outline:2px dashed #ffd88e;outline-offset:2px}
.tw-gc-stage{position:relative;width:min(1020px,calc(100vw - 20px));height:min(670px,calc(100vh - 20px));border-radius:24px;overflow:hidden;isolation:isolate;
  background:#0b1128;box-shadow:0 34px 90px rgba(0,0,0,.65),inset 0 0 0 1px rgba(232,183,101,.28),inset 0 0 90px rgba(0,0,0,.5);font-family:"Microsoft YaHei UI","Segoe UI",sans-serif;color:#f4e6c8;user-select:none}
.tw-gc-sky{position:absolute;inset:0;z-index:0;pointer-events:none;
  background:
    radial-gradient(120% 82% at 42% -12%,rgba(64,92,160,.55) 0%,rgba(20,28,66,.18) 46%,transparent 70%),
    radial-gradient(70% 60% at 84% 16%,rgba(126,86,164,.34) 0%,transparent 64%),
    radial-gradient(84% 62% at 48% 108%,rgba(231,180,90,.24) 0%,transparent 58%),
    linear-gradient(180deg,#080d22 0%,#101a3a 40%,#1a2147 66%,#2b1d1e 100%)}
.tw-gc-sky::before{content:'';position:absolute;inset:0;opacity:.65;
  background-image:
    radial-gradient(1.6px 1.6px at 8% 16%,#ffe9b8 50%,transparent 52%),radial-gradient(1.2px 1.2px at 16% 30%,#fff3d2 50%,transparent 52%),
    radial-gradient(1.8px 1.8px at 24% 12%,#ffe1a3 50%,transparent 52%),radial-gradient(1.1px 1.1px at 33% 24%,#dfe6ff 50%,transparent 52%),
    radial-gradient(1.6px 1.6px at 43% 9%,#fff0c8 50%,transparent 52%),radial-gradient(1.2px 1.2px at 52% 19%,#ffe1a3 50%,transparent 52%),
    radial-gradient(1.9px 1.9px at 61% 8%,#fff3d2 50%,transparent 52%),radial-gradient(1.3px 1.3px at 69% 26%,#dfe6ff 50%,transparent 52%),
    radial-gradient(1.5px 1.5px at 78% 14%,#ffe9b8 50%,transparent 52%),radial-gradient(1.2px 1.2px at 88% 22%,#fff3d2 50%,transparent 52%),
    radial-gradient(1.7px 1.7px at 94% 9%,#ffe1a3 50%,transparent 52%),radial-gradient(1.2px 1.2px at 6% 46%,#dfe6ff 50%,transparent 52%),
    radial-gradient(1.5px 1.5px at 97% 44%,#ffe9b8 50%,transparent 52%),radial-gradient(1.3px 1.3px at 37% 38%,#fff0c8 50%,transparent 52%),
    radial-gradient(1.2px 1.2px at 72% 40%,#ffe1a3 50%,transparent 52%)}
.tw-gc-cloud{position:absolute;z-index:1;pointer-events:none;border-radius:50%;filter:blur(3px)}
.tw-gc-cloud-a{left:-60px;top:46px;width:300px;height:92px;background:radial-gradient(closest-side,rgba(250,228,190,.26),rgba(250,228,190,0))}
.tw-gc-cloud-b{right:-50px;top:104px;width:240px;height:74px;background:radial-gradient(closest-side,rgba(214,210,250,.2),rgba(214,210,250,0))}
.tw-gc-floor{position:absolute;left:-5%;right:-5%;bottom:0;height:31%;z-index:1;pointer-events:none;
  background:linear-gradient(180deg,rgba(46,28,18,0) 0%,rgba(62,38,24,.65) 16%,#3a2216 58%,#1d110d 100%);
  box-shadow:0 -18px 70px rgba(0,0,0,.5),inset 0 2px 0 rgba(255,214,150,.16)}
.tw-gc-floor::before{content:'';position:absolute;inset:14% 0 0;opacity:.35;
  background:repeating-linear-gradient(90deg,rgba(0,0,0,.36) 0 1px,transparent 1px 116px),repeating-linear-gradient(180deg,rgba(255,220,160,.1) 0 1px,transparent 1px 30px)}
.tw-gc-lamp{position:absolute;left:46%;top:40%;width:76%;height:84%;z-index:0;pointer-events:none;transform:translate(-50%,-50%);
  background:radial-gradient(closest-side,rgba(255,196,110,.3),rgba(255,170,80,.11) 46%,transparent 72%);filter:blur(8px)}
.tw-gc-strings{position:absolute;left:0;right:0;top:0;height:88px;z-index:1;pointer-events:none;overflow:hidden}
.tw-gc-strings::before{content:'';position:absolute;left:-6%;right:-6%;top:18px;height:80px;border-top:2px solid rgba(232,183,101,.3);border-radius:50%}
.tw-gc-strings i{position:absolute;top:42px;left:calc(8% + var(--i) * 9.2%);width:8px;height:12px;border-radius:50%;
  background:radial-gradient(circle at 35% 30%,#fff4cc,#ffca66 55%,#c8852f);box-shadow:0 0 14px 4px rgba(255,196,100,.5);animation:tw-gc-twinkle 2.9s ease-in-out infinite;animation-delay:calc(var(--i) * .22s)}
.tw-gc-strings i:nth-child(2n){top:58px}
.tw-gc-strings i:nth-child(3n){top:50px}
.tw-gc-strings i:nth-child(5n){top:66px;width:6px;height:9px}

/* ══════════════ 2. 顶部（木牌标题 / 邮票罐 / 静音 / 关闭 / 跳过） ══════════════ */
.tw-gc-top{position:absolute;left:0;right:0;top:0;height:54px;z-index:20;display:flex;align-items:center;justify-content:space-between;padding:10px 16px 0;pointer-events:none}
.tw-gc-top>*{pointer-events:auto}
.tw-gc-brand{display:flex;align-items:center;gap:7px;padding:5px 14px 6px 10px;border-radius:10px;position:relative;
  background:linear-gradient(180deg,#3c2619,#1e120d);border:1px solid rgba(232,183,101,.48);box-shadow:0 5px 16px rgba(0,0,0,.45),inset 0 1px 0 rgba(255,220,160,.22)}
.tw-gc-brand-pin{width:8px;height:8px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#ffe8b4,#c38a3c);box-shadow:0 0 7px rgba(255,210,120,.7);flex:0 0 auto}
.tw-gc-brand-main{font-size:17px;letter-spacing:.05em;color:#ffe7b4;font-family:"KaiTi","STKaiti","Microsoft YaHei UI",serif;font-weight:700;white-space:nowrap}
.tw-gc-brand-sub{font-size:11px;color:#d0a973;border:1px solid rgba(232,183,101,.42);border-radius:6px;padding:1px 5px;letter-spacing:.16em;white-space:nowrap}
.tw-gc-hud{display:flex;align-items:center;gap:7px}
.tw-gc-skip{height:36px;padding:0 14px;border-radius:18px;border:1px solid rgba(255,222,160,.55);background:rgba(20,14,26,.78);color:#ffe9bb;font-size:13px;cursor:pointer;letter-spacing:.04em;
  box-shadow:0 4px 14px rgba(0,0,0,.4),inset 0 1px 0 rgba(255,235,190,.14);backdrop-filter:blur(4px);animation:tw-gc-skip-breathe 2.2s ease-in-out infinite}
.tw-gc-skip:hover{background:rgba(48,32,22,.92);color:#fff3d2}
.tw-gc-jar{display:flex;align-items:center;gap:5px;height:36px;padding:0 11px 0 5px;border-radius:18px;
  background:linear-gradient(180deg,rgba(54,37,27,.94),rgba(24,16,13,.94));border:1px solid rgba(232,183,101,.52);box-shadow:0 4px 14px rgba(0,0,0,.4);color:#ffe7b4}
.tw-gc-jar-coin{display:flex;width:25px;height:25px;border-radius:50%;align-items:center;justify-content:center;font-style:normal;font-size:12px;font-weight:800;color:#5a3716;
  background:radial-gradient(circle at 35% 30%,#ffe7b0,#d9a04b 60%,#8f5c22);box-shadow:inset 0 0 0 1px rgba(255,240,200,.55),0 2px 4px rgba(0,0,0,.35)}
.tw-gc-jar-n{font-size:17px;line-height:1;min-width:18px;text-align:center;font-weight:700}
.tw-gc-jar small{font-size:11px;color:#d8b481}
.tw-gc-snd{width:36px;height:36px;border-radius:50%;border:1px solid rgba(232,183,101,.5);background:linear-gradient(180deg,rgba(54,37,27,.94),rgba(24,16,13,.94));color:#ffe7b4;font-size:16px;line-height:1;cursor:pointer;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 14px rgba(0,0,0,.4)}
.tw-gc-snd:hover{background:rgba(66,45,30,.96)}
.tw-gc-snd-off{color:#8f7e69;background:rgba(20,16,22,.9);border-color:rgba(150,130,100,.42)}
.tw-gc-x{width:36px;height:36px;border-radius:50%;border:1px solid rgba(232,183,101,.42);background:rgba(20,14,24,.72);color:#e9d3ac;font-size:20px;line-height:1;cursor:pointer;display:flex;align-items:center;justify-content:center;box-shadow:0 4px 14px rgba(0,0,0,.4)}
.tw-gc-x:hover{background:rgba(52,34,22,.92);color:#fff1cf}
.tw-gc-main{position:absolute;left:0;right:0;top:52px;bottom:0;z-index:3;display:flex;flex-direction:column;min-height:0;overflow:hidden}
.tw-gc-fx{position:absolute;inset:0;width:100%;height:100%;z-index:15;pointer-events:none;display:block}
.tw-gc-is-reduced .tw-gc-fx{display:none}

/* ══════════════ 3. 待机：夜场 + 机台 + 海报 + 票币 ══════════════ */
.tw-gc-idle{flex:1 1 auto;min-height:0;display:flex;align-items:stretch;justify-content:center;gap:min(3vw,26px);padding:0 4.2% 8px}
.tw-gc-hero{position:relative;flex:1 1 54%;min-width:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;padding-bottom:2px}
.tw-gc-machine{position:relative;flex:0 0 auto;height:clamp(250px,65vh,480px);aspect-ratio:4/5;max-width:100%;z-index:2;
  filter:drop-shadow(0 20px 28px rgba(0,0,0,.55)) drop-shadow(0 0 32px rgba(255,180,90,.16));transition:filter .25s}
.tw-gc-machine-art{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;z-index:1;pointer-events:none}
.tw-gc-machine-fb{position:absolute;inset:10% 12%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;border-radius:26px;background:linear-gradient(180deg,#f4dfb6,#d8b073);border:2px solid #b98a4a;color:#6b4a28;font-size:12px}
.tw-gc-machine-fb i{display:block;width:44%;height:24%;border-radius:50%;background:radial-gradient(circle at 40% 30%,#fff7dc,#e8c078 60%,#b98a4a)}
.tw-gc-machine-shade{position:absolute;left:2%;right:2%;bottom:0;height:24%;z-index:2;pointer-events:none;background:linear-gradient(180deg,transparent,rgba(20,12,8,.34));border-radius:0 0 18px 18px}
.tw-gc-globe{position:absolute;left:21%;top:13%;width:59%;height:34%;z-index:3;border-radius:50%;pointer-events:none;opacity:0;transition:opacity .3s;
  background:radial-gradient(ellipse at 46% 42%,rgba(255,236,184,.5),rgba(255,196,110,.18) 55%,transparent 74%);box-shadow:0 0 34px 10px rgba(255,196,110,.28),inset 0 0 28px rgba(255,238,196,.45)}
.tw-gc-has-coin .tw-gc-globe{opacity:1}
.tw-gc-ready .tw-gc-globe{animation:tw-gc-globe-pulse 1.5s ease-in-out infinite}
.tw-gc-globe-on{opacity:1;animation:tw-gc-globe-pulse .55s ease-in-out infinite}
.tw-gc-slot{position:absolute;left:52.6%;top:53.4%;width:12.5%;height:9%;z-index:5;border-radius:50%;pointer-events:none;box-shadow:0 0 0 1px rgba(255,220,150,0),0 0 0 rgba(255,200,110,0);transition:box-shadow .25s}
.tw-gc-slot i{position:absolute;inset:22% 34%;border-radius:40%;background:rgba(90,52,20,.85);box-shadow:inset 0 1px 2px rgba(255,230,180,.4)}
.tw-gc-slot-on{box-shadow:0 0 0 2px rgba(255,226,160,.75),0 0 22px 8px rgba(255,196,100,.55);animation:tw-gc-slot-glow 1.4s ease-in-out infinite}
.tw-gc-inserted{position:absolute;right:-4%;top:58%;z-index:8;padding:3px 9px;border-radius:3px;background:linear-gradient(180deg,#f8ecd2,#e7d2a8);border:1px solid #c9a875;color:#5b3e22;font-size:11.5px;font-weight:700;white-space:nowrap;transform:rotate(-4deg);box-shadow:0 4px 10px rgba(0,0,0,.35)}
.tw-gc-coinfly{position:absolute;left:20%;bottom:12%;z-index:8;pointer-events:none;width:30px;height:30px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;color:#5a3716;
  background:radial-gradient(circle at 35% 30%,#fff0c2,#e9ba66 52%,#b5803a);box-shadow:0 0 18px rgba(255,210,130,.7);animation:tw-gc-coinfly .62s cubic-bezier(.3,.7,.3,1) both}
.tw-gc-crank{position:absolute;left:67%;top:41%;width:31%;height:27%;z-index:9;border:none;background:transparent;padding:0;cursor:pointer;border-radius:50%;touch-action:none;-webkit-tap-highlight-color:transparent}
.tw-gc-crank:disabled{cursor:default}
.tw-gc-crank-ring{position:absolute;inset:7%;border-radius:50%;border:2px dashed transparent;pointer-events:none;transition:border-color .2s}
.tw-gc-crank-arrow{position:absolute;left:50%;top:50%;width:13px;height:13px;margin:-10px 0 0 -9px;border-left:2px solid transparent;border-top:2px solid transparent;border-radius:3px;opacity:0;transition:opacity .2s}
.tw-gc-crank-on .tw-gc-crank-ring{border-color:rgba(255,226,160,.72);box-shadow:0 0 18px rgba(255,200,110,.5),inset 0 0 16px rgba(255,206,120,.26);animation:tw-gc-crank-halo 1.6s ease-in-out infinite}
.tw-gc-crank-on .tw-gc-crank-arrow{opacity:.9;border-color:#ffe4a8;box-shadow:0 0 8px rgba(255,210,130,.7)}
.tw-gc-crank-on:active .tw-gc-crank-ring{box-shadow:0 0 26px rgba(255,214,130,.75),inset 0 0 20px rgba(255,214,130,.4)}
.tw-gc-crank-busy .tw-gc-crank-ring{border-color:rgba(255,226,160,.8);animation:tw-gc-crank-halo .5s ease-in-out infinite}
.tw-gc-crank-tip{position:absolute;left:66%;top:69%;z-index:10;font-size:11.5px;color:#5a3a1c;background:linear-gradient(180deg,#ffeab5,#e8bb6d);padding:3px 9px;border-radius:10px;white-space:nowrap;box-shadow:0 3px 8px rgba(0,0,0,.4);animation:tw-gc-tip-bounce 1.8s ease-in-out infinite;pointer-events:none}
.tw-gc-steps{display:flex;align-items:center;gap:6px;font-size:11.5px;color:#bfa67f;margin-top:1px;z-index:7;padding:4px 12px;border-radius:14px;background:linear-gradient(180deg,rgba(18,13,24,.72),rgba(18,13,24,.36));border:1px solid rgba(232,183,101,.16);flex:0 0 auto}
.tw-gc-step{display:inline-flex;align-items:center;gap:4px;white-space:nowrap}
.tw-gc-step i{display:inline-flex;width:16px;height:16px;border-radius:50%;align-items:center;justify-content:center;font-style:normal;font-size:10.5px;border:1px solid rgba(232,183,101,.42);color:#d8bc8a}
.tw-gc-step-on{color:#ffe8b6}
.tw-gc-step-on i{background:#e7b45a;color:#3a2412;border-color:#ffe4a8;box-shadow:0 0 8px rgba(255,204,120,.55)}
.tw-gc-step-line{width:14px;height:1px;background:rgba(232,183,101,.28)}
.tw-gc-side{flex:0 1 42%;min-width:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:clamp(8px,2.2vh,20px);position:relative;z-index:4;padding-bottom:2px}
.tw-gc-up{position:relative;width:min(76%,286px);padding:12px 14px 11px;display:flex;flex-direction:column;align-items:center;gap:2px;
  background:linear-gradient(165deg,#2b2b48 0%,#1b1b32 55%,#181427 100%);border:2px solid #b58746;border-radius:6px;transform:rotate(1.4deg);
  box-shadow:0 13px 30px rgba(0,0,0,.5),inset 0 0 0 1px rgba(255,228,170,.16),0 0 28px rgba(255,190,90,.12)}
.tw-gc-up::before{content:'';position:absolute;inset:4px;border:1px solid rgba(232,183,101,.26);border-radius:3px;pointer-events:none}
.tw-gc-up-tape{position:absolute;left:50%;top:-9px;width:58px;height:16px;transform:translateX(-50%) rotate(-3deg);background:linear-gradient(180deg,rgba(238,214,168,.88),rgba(210,182,128,.8));box-shadow:0 2px 3px rgba(0,0,0,.28);border-radius:2px}
.tw-gc-up-kicker{font-size:11.5px;letter-spacing:.26em;color:#ffda95;font-weight:700}
.tw-gc-up-frame{width:clamp(74px,14vh,112px);height:clamp(74px,14vh,112px);border-radius:50%;display:flex;align-items:center;justify-content:center;
  background:radial-gradient(circle at 50% 42%,rgba(255,214,140,.34),rgba(255,190,90,.05) 70%);margin-top:2px}
.tw-gc-up-img{width:100%;height:100%;object-fit:contain;filter:drop-shadow(0 4px 10px rgba(0,0,0,.35))}
.tw-gc-up-fb{font-size:34px;color:#ffe3a8}
.tw-gc-up-name{font-size:17px;color:#ffedc2;letter-spacing:.04em}
.tw-gc-up-quip{font-size:12.5px;color:#d7c19a;text-align:center;line-height:1.42}
.tw-gc-coinbox{display:flex;flex-direction:column;align-items:center;gap:8px;width:100%}
.tw-gc-coins{display:flex;gap:clamp(8px,1.8vw,22px);align-items:flex-end;justify-content:center}
.tw-gc-coin{position:relative;display:flex;align-items:center;gap:8px;min-height:44px;padding:6px 12px 6px 7px;border-radius:14px;cursor:pointer;color:#ffe8b8;
  border:1px solid rgba(232,183,101,.42);background:linear-gradient(180deg,rgba(50,35,29,.94),rgba(25,18,16,.96));box-shadow:0 6px 16px rgba(0,0,0,.42),inset 0 1px 0 rgba(255,226,170,.16);
  transition:transform .16s,box-shadow .16s,filter .16s}
.tw-gc-coin:hover{transform:translateY(-2px);box-shadow:0 10px 22px rgba(0,0,0,.45),0 0 18px rgba(255,196,110,.25)}
.tw-gc-coin:active{transform:translateY(0) scale(.985)}
.tw-gc-coin-off{filter:grayscale(.55) brightness(.72);opacity:.78}
.tw-gc-coin-used{border-color:#ffd88e;box-shadow:0 0 0 2px rgba(255,214,140,.26),0 0 20px rgba(255,196,110,.36)}
.tw-gc-coinart{display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;position:relative;flex:0 0 auto}
.tw-gc-coin-face{display:flex;width:30px;height:30px;border-radius:50%;align-items:center;justify-content:center;font-style:normal;font-size:13px;font-weight:800;color:#5a3716;
  background:radial-gradient(circle at 34% 28%,#fff0c2,#e9ba66 52%,#b5803a 100%);box-shadow:inset 0 0 0 2px rgba(255,238,196,.5),0 2px 4px rgba(0,0,0,.4)}
.tw-gc-coin-stack{position:relative;display:inline-block;width:32px;height:32px}
.tw-gc-coin-stack i{position:absolute;width:22px;height:22px;border-radius:50%;font-style:normal;font-size:10px;color:#5a3716;display:flex;align-items:center;justify-content:center;
  background:radial-gradient(circle at 34% 28%,#fff0c2,#e9ba66 52%,#b5803a 100%);box-shadow:inset 0 0 0 1px rgba(255,238,196,.4),0 2px 3px rgba(0,0,0,.35)}
.tw-gc-coin-stack i:nth-child(1){left:0;top:9px}
.tw-gc-coin-stack i:nth-child(2){left:4px;top:5px}
.tw-gc-coin-stack i:nth-child(3){left:8px;top:1px}
.tw-gc-coin-stack i:nth-child(4){left:9px;top:7px;z-index:2}
.tw-gc-coinlab{display:flex;flex-direction:column;align-items:flex-start;line-height:1.24}
.tw-gc-coinlab b{font-size:13px;color:#ffe8b8;white-space:nowrap}
.tw-gc-coinlab small{font-size:11px;color:#c9ad7f;white-space:nowrap}
.tw-gc-coinfoot{display:flex;align-items:center;gap:10px;flex-wrap:wrap;justify-content:center}
.tw-gc-ticket-tag{position:relative;min-height:36px;padding:6px 12px 6px 20px;background:linear-gradient(180deg,#f6ead1,#e5d3ae);color:#5b4326;border:1px solid #c8ad7c;border-radius:3px;font-size:12px;cursor:pointer;box-shadow:0 3px 9px rgba(0,0,0,.35);transform:rotate(-1.2deg)}
.tw-gc-ticket-tag::before{content:'';position:absolute;left:8px;top:50%;width:5px;height:5px;border-radius:50%;background:#8a6a3e;transform:translateY(-50%)}
.tw-gc-ticket-tag:hover{background:linear-gradient(180deg,#fff4dd,#eddcbb)}
.tw-gc-tag-on{background:linear-gradient(180deg,#fff4dd,#eddcbb);box-shadow:0 0 0 2px rgba(255,220,160,.35),0 3px 9px rgba(0,0,0,.35)}
.tw-gc-pity{font-size:11px;color:#b89d74;white-space:nowrap}

/* ══════════════ 4. 落蛋 / 木托盘 ══════════════ */
.tw-gc-play{flex:1 1 auto;min-height:0;display:flex;align-items:stretch;gap:min(2.4vw,20px);padding:0 3% 8px}
.tw-gc-playleft{flex:0 0 40%;min-width:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;position:relative}
.tw-gc-machine-s{height:clamp(226px,52vh,350px)}
.tw-gc-machine-s .tw-gc-machine-shade{height:18%}
.tw-gc-rolling{animation:tw-gc-roll .4s ease-in-out infinite;filter:drop-shadow(0 16px 24px rgba(0,0,0,.55)) drop-shadow(0 0 38px rgba(255,190,90,.42)) brightness(1.06)}
.tw-gc-rolling .tw-gc-crank-ring{animation:tw-gc-crank-spin .5s linear infinite!important}
.tw-gc-plaque{display:inline-block;z-index:7;font-size:13px;color:#ffe4ad;padding:4px 15px;border-radius:11px;background:rgba(22,15,12,.84);border:1px solid rgba(232,183,101,.4);box-shadow:0 4px 10px rgba(0,0,0,.35);white-space:nowrap}
.tw-gc-trayside{flex:1 1 auto;min-width:0;display:flex;align-items:center;justify-content:center;position:relative}
.tw-gc-traytw{width:100%;display:flex;flex-direction:column;align-items:center;gap:4px}
.tw-gc-tray{position:relative;width:100%;padding:12px 13px 12px;border-radius:20px;
  background:linear-gradient(180deg,#5e3d24 0%,#402817 46%,#29180e 100%);
  box-shadow:inset 0 2px 0 rgba(255,214,150,.26),inset 0 -7px 16px rgba(0,0,0,.55),0 18px 34px rgba(0,0,0,.5),0 0 0 1px rgba(160,110,60,.5),0 0 34px rgba(255,180,90,.12)}
.tw-gc-tray::before{content:'';position:absolute;inset:0;border-radius:20px;pointer-events:none;opacity:.22;
  background:repeating-linear-gradient(180deg,rgba(0,0,0,.4) 0 1px,transparent 1px 13px)}
.tw-gc-tray::after{content:'';position:absolute;left:9px;right:9px;top:6px;height:1px;background:linear-gradient(90deg,transparent,rgba(255,226,170,.45),transparent);pointer-events:none}
.tw-gc-tray-inner{position:relative;z-index:1;border-radius:14px;padding:10px 10px 20px;display:grid;justify-items:center;align-items:center;gap:22px 8px;
  background:radial-gradient(ellipse at 50% 20%,rgba(255,210,140,.16),rgba(16,10,7,.45) 72%);box-shadow:inset 0 2px 8px rgba(0,0,0,.45)}
.tw-gc-tray-ten{grid-template-columns:repeat(5,minmax(0,1fr))}
.tw-gc-tray-one{grid-template-columns:1fr}
.tw-gc-tray-edge{display:none}
.tw-gc-trayacts{display:flex;align-items:center;justify-content:center;gap:12px;min-height:36px}
.tw-gc-openall{min-height:36px;padding:0 17px;border-radius:18px;border:1px solid rgba(255,220,160,.6);background:linear-gradient(180deg,#f8e6bc,#dcb776);color:#4a3218;font-size:13px;font-weight:700;cursor:pointer;letter-spacing:.04em;box-shadow:0 4px 12px rgba(0,0,0,.38),0 0 18px rgba(255,196,100,.18)}
.tw-gc-openall:hover{background:linear-gradient(180deg,#fff1cf,#e7c486);transform:translateY(-1px)}
.tw-gc-trayhint{font-size:11.5px;color:#c9ad7f;white-space:nowrap}
.tw-gc-rollwait{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;min-height:170px;color:#e6cfa4;font-size:13px}
.tw-gc-rollwait i{display:inline-block;width:8px;height:8px;border-radius:50%;background:#ffd88e;box-shadow:0 0 10px rgba(255,200,110,.8);margin:0 3px;animation:tw-gc-dot-bounce .9s ease-in-out infinite}
.tw-gc-rollwait i:nth-child(2){animation-delay:.15s}
.tw-gc-rollwait i:nth-child(3){animation-delay:.3s}

/* 胶囊：未开一律奶油色（不泄露稀有度） */
.tw-gc-cap{position:relative;width:70px;height:70px;border:none;background:transparent;padding:0;cursor:pointer;filter:drop-shadow(0 6px 8px rgba(0,0,0,.48));transition:transform .2s cubic-bezier(.2,.9,.3,1.06);-webkit-tap-highlight-color:transparent}
.tw-gc-cap:hover{transform:translateY(-4px) scale(1.05)}
.tw-gc-cap:active{transform:translateY(0) scale(.97)}
.tw-gc-cap:disabled{cursor:default;transform:none}
.tw-gc-cap-top,.tw-gc-cap-bot{position:absolute;left:4%;width:92%;height:54%;border-radius:50%/62%;display:block}
.tw-gc-cap-top{top:0;background:radial-gradient(ellipse at 38% 28%,#fffbe8 0%,#f7e6b8 30%,#e6bf78 62%,#c08b45 100%);box-shadow:inset 0 3px 6px rgba(255,255,240,.7),inset 0 -4px 5px rgba(130,80,30,.4)}
.tw-gc-cap-bot{bottom:0;background:radial-gradient(ellipse at 40% 22%,#fff5d8 0%,#f4dba6 34%,#d6a45c 70%,#a8783a 100%);box-shadow:inset 0 5px 5px rgba(255,246,214,.5),inset 0 -5px 8px rgba(90,50,20,.55),0 4px 6px rgba(0,0,0,.32)}
.tw-gc-cap::after{content:'';position:absolute;left:8%;right:8%;top:47%;height:7%;border-radius:50%;pointer-events:none;background:linear-gradient(180deg,rgba(112,70,34,.6),rgba(255,240,200,.5))}
.tw-gc-cap-shine{position:absolute;left:21%;top:11%;width:22%;height:14%;border-radius:50%;background:rgba(255,255,255,.72);filter:blur(1px);transform:rotate(-28deg);pointer-events:none}
.tw-gc-cap-tap{position:absolute;left:50%;bottom:-17px;transform:translateX(-50%);font-size:11px;color:#ffe4ae;white-space:nowrap;background:rgba(20,12,8,.8);padding:1px 7px;border-radius:8px;pointer-events:none;border:1px solid rgba(232,183,101,.35)}
.tw-gc-cap:disabled .tw-gc-cap-tap{display:none}
.tw-gc-cap-in{animation:tw-gc-cap-drop .48s cubic-bezier(.2,.9,.3,1.12) both}
.tw-gc-tray-one .tw-gc-cap{width:108px;height:108px}
.tw-gc-tray-one .tw-gc-cap-tap{bottom:-14px;font-size:12px;padding:2px 10px}
.tw-gc-tray-one .tw-gc-cap-top,.tw-gc-tray-one .tw-gc-cap-bot{border-radius:50%/62%}

/* 已开的小结果（托盘内） */
.tw-gc-mini{position:relative;width:80px;min-height:82px;border-radius:10px;padding:4px 2px 3px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:0;
  background:linear-gradient(180deg,#fff8e8,#efdfc0);color:#4a3520;border:1px solid rgba(180,140,90,.5);box-shadow:0 5px 10px rgba(0,0,0,.38);animation:tw-gc-card-pop .34s cubic-bezier(.2,.9,.3,1.06) both}
.tw-gc-mini-sr{background:linear-gradient(180deg,#f3ecff,#d9c9f6);border-color:#a98fe0;box-shadow:0 5px 12px rgba(0,0,0,.38),0 0 14px rgba(170,130,255,.35)}
.tw-gc-mini-ssr{background:linear-gradient(180deg,#fff6dd,#f0d493 55%,#e3b96b);border-color:#ffd98a;box-shadow:0 5px 12px rgba(0,0,0,.4),0 0 18px rgba(255,196,90,.5)}
.tw-gc-mini-img{width:42px;height:42px;object-fit:contain;flex:0 0 auto}
.tw-gc-mini-fb{font-size:20px;font-weight:700}
.tw-gc-mini-name{font-size:11.5px;font-weight:700;max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;line-height:1.25}
.tw-gc-mini-rar{font-size:11px;font-weight:700;letter-spacing:.04em;line-height:1.15;opacity:.8}
.tw-gc-mini-new{position:absolute;right:2px;top:2px;font-size:11px;font-weight:700;color:#274437;background:#b8e6c6;border-radius:3px;padding:0 4px;line-height:1.35}

/* ══════════════ 5. 结算：单抽立牌 ══════════════ */
.tw-gc-final{flex:1 1 auto;min-height:0;display:flex;position:relative;z-index:3;padding:0 3% 8px}
.tw-gc-final-one{align-items:center;justify-content:center;gap:min(4vw,36px);padding:0 5% 8px}
.tw-gc-final-glow{position:absolute;left:6%;top:4%;width:54%;height:92%;border-radius:50%;pointer-events:none;z-index:0;background:radial-gradient(closest-side,rgba(255,203,120,.28),rgba(255,170,90,.08) 55%,transparent 72%)}
.tw-gc-final-sr .tw-gc-final-glow{background:radial-gradient(closest-side,rgba(190,160,255,.32),rgba(140,110,240,.08) 55%,transparent 72%)}
.tw-gc-final-r .tw-gc-final-glow{background:radial-gradient(closest-side,rgba(255,232,190,.24),rgba(170,220,200,.06) 55%,transparent 72%)}
.tw-gc-final-art{position:relative;flex:0 0 auto;width:clamp(170px,30vh,240px);height:clamp(170px,30vh,240px);display:flex;align-items:center;justify-content:center;z-index:1}
.tw-gc-final-ssr .tw-gc-final-art{width:clamp(196px,31vh,260px);height:clamp(196px,31vh,260px)}
.tw-gc-final-img{width:100%;height:100%;object-fit:contain;position:relative;z-index:2;filter:drop-shadow(0 16px 26px rgba(0,0,0,.55)) drop-shadow(0 0 26px rgba(255,210,140,.26));animation:tw-gc-art-pop .6s cubic-bezier(.2,.9,.3,1.06) both}
.tw-gc-final-fb{font-size:44px;font-weight:700;color:#ffe4b0}
.tw-gc-final-pool{position:absolute;left:50%;bottom:4%;width:86%;height:22%;transform:translateX(-50%);border-radius:50%;background:radial-gradient(closest-side,rgba(255,206,130,.45),transparent 72%);filter:blur(4px);z-index:1}
.tw-gc-final-info{position:relative;z-index:1;flex:1 1 auto;min-width:0;max-width:440px;display:flex;flex-direction:column;gap:5px}
.tw-gc-final-kicker{font-size:11.5px;letter-spacing:.24em;color:#d6ac6a}
.tw-gc-final-titlerow{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.tw-gc-final-rar{font-size:13px;font-weight:800;padding:2px 9px;border-radius:6px;letter-spacing:.08em;line-height:1.5}
.tw-gc-rar-ssr{background:linear-gradient(180deg,#ffe3a2,#e8ae4d);color:#553311;box-shadow:0 0 16px rgba(255,196,90,.45)}
.tw-gc-rar-sr{background:linear-gradient(180deg,#e3d8ff,#b49cf3);color:#35245f}
.tw-gc-rar-r{background:linear-gradient(180deg,#e9f5e6,#b6d9c6);color:#2f4c3c}
.tw-gc-final-name{margin:0;font-size:clamp(26px,4.6vh,38px);line-height:1.12;color:#fff3d6;letter-spacing:.04em;font-family:"KaiTi","STKaiti","Microsoft YaHei UI",serif;font-weight:700;text-shadow:0 3px 18px rgba(255,190,90,.35)}
.tw-gc-final-quip{margin:0;font-size:13.5px;color:#e2ccaa;line-height:1.5}
.tw-gc-final-badges{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:2px}
.tw-gc-final-bond{display:flex;align-items:center;gap:10px;margin-top:2px}
.tw-gc-final-bt{font-size:12.5px;color:#ecd3a6;line-height:1.4}
.tw-gc-final-foot{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:6px}
.tw-gc-gain{font-size:12.5px;color:#f0d8a8;margin-right:auto;min-width:0;line-height:1.4}
.tw-gc-btn{min-height:38px;padding:0 18px;border-radius:19px;font-size:13.5px;font-weight:700;cursor:pointer;border:1px solid transparent;white-space:nowrap;transition:transform .15s,box-shadow .15s,background .15s}
.tw-gc-btn:hover{transform:translateY(-1px)}
.tw-gc-btn:disabled{filter:grayscale(.5) brightness(.72);cursor:default;box-shadow:none;transform:none}
.tw-gc-again{background:linear-gradient(180deg,#f8e5b7,#dcb473);color:#4b3317;border-color:#ffe9bb;box-shadow:0 5px 14px rgba(0,0,0,.35),0 0 18px rgba(255,196,100,.22)}
.tw-gc-again:hover{background:linear-gradient(180deg,#fff0cc,#e7c486)}
.tw-gc-accept{background:rgba(28,20,30,.78);color:#ffe6b6;border-color:rgba(232,183,101,.5)}
.tw-gc-accept:hover{background:rgba(52,36,24,.92)}
.tw-gc-ribbon{font-size:11.5px;font-weight:700;color:#4b1f14;background:linear-gradient(180deg,#ffcf8a,#e8915a);padding:2px 9px;border-radius:3px;box-shadow:0 2px 6px rgba(0,0,0,.3);letter-spacing:.06em;line-height:1.5}
.tw-gc-badge-new{font-size:11.5px;font-weight:700;color:#274437;background:linear-gradient(180deg,#d7f2d4,#9fd3b7);padding:2px 9px;border-radius:3px;line-height:1.5}
.tw-gc-badge-up{font-size:11.5px;font-weight:700;color:#4d2a66;background:linear-gradient(180deg,#f1d6ff,#caa7f0);padding:2px 9px;border-radius:3px;line-height:1.5}
.tw-gc-seals{display:inline-flex;align-items:center;gap:5px;flex:0 0 auto;vertical-align:middle}
.tw-gc-seals-lg{gap:6px}
.tw-gc-seal{display:inline-flex;align-items:center;justify-content:center;position:relative;width:34px;height:34px;border-radius:50%;flex:0 0 auto;transform:rotate(-6deg);
  background:radial-gradient(circle at 36% 30%,#e9a76f,#a5522e 56%,#652b1b 100%);color:#fff4dc;font-size:12px;font-weight:700;text-shadow:0 1px 2px rgba(0,0,0,.6);
  box-shadow:0 4px 12px rgba(0,0,0,.55),inset 0 0 0 2px rgba(255,225,170,.42),inset 0 0 0 4px rgba(70,30,15,.4)}
.tw-gc-seal-ring{position:absolute;inset:5px;border-radius:50%;border:1px dashed rgba(255,230,190,.65);pointer-events:none}
.tw-gc-seal b{position:relative;z-index:1;letter-spacing:.02em;line-height:1.1}
.tw-gc-seals-lg .tw-gc-seal{width:50px;height:50px;font-size:13px}
.tw-gc-seal-off{background:rgba(40,32,28,.74);color:#9b8a73;border:1px dashed rgba(210,180,130,.38);box-shadow:none;filter:grayscale(.7) brightness(.72);transform:rotate(-4deg) scale(.88);text-shadow:none}
.tw-gc-seal-off .tw-gc-seal-ring{border-color:rgba(210,180,130,.28)}
.tw-gc-seal-cur{box-shadow:0 0 0 2px rgba(255,230,170,.78),0 0 20px rgba(255,196,110,.5),0 4px 12px rgba(0,0,0,.55),inset 0 0 0 2px rgba(255,225,170,.42)}

/* 十连结算托盘 */
.tw-gc-final-ten{flex-direction:column;padding:0 2.4% 6px;gap:4px}
.tw-gc-sumhead{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:0 6px;flex:0 0 auto;min-height:28px}
.tw-gc-sumtitle{display:flex;align-items:baseline;gap:10px;min-width:0;flex-wrap:wrap}
.tw-gc-sumtitle b{font-size:clamp(18px,3vh,24px);color:#ffedc6;font-family:"KaiTi","STKaiti",serif;letter-spacing:.04em;white-space:nowrap}
.tw-gc-sumtitle .tw-gc-gain{font-size:12px;margin:0}
.tw-gc-sumseals{display:flex;gap:5px;align-items:center;flex-wrap:wrap;justify-content:flex-end}
.tw-gc-sumseal{font-size:11px;color:#5a3c1c;background:linear-gradient(180deg,#f0d7a3,#cfae75);padding:2px 7px;border-radius:3px;font-weight:700;transform:rotate(-1deg);white-space:nowrap}
.tw-gc-sumseal-pity{background:rgba(30,22,34,.72);color:#e4c99a;border:1px solid rgba(232,183,101,.35);transform:none;font-weight:400}
.tw-gc-grid{flex:1 1 auto;min-height:0;display:grid;grid-template-columns:repeat(5,minmax(0,1fr));grid-auto-rows:1fr;gap:clamp(6px,1.2vh,12px);padding:2px 4px;align-content:stretch}
.tw-gc-card{position:relative;min-height:0;min-width:0;border-radius:12px;padding:4px 4px 4px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;overflow:hidden;
  background:linear-gradient(180deg,#fff7e7,#ecd9b6);border:1px solid rgba(180,140,90,.5);box-shadow:0 6px 14px rgba(0,0,0,.38);color:#4a3520;
  animation:tw-gc-card-in .42s cubic-bezier(.2,.9,.3,1.06) both;animation-delay:calc(var(--i) * 34ms)}
.tw-gc-card-sr{background:linear-gradient(180deg,#f3ecff,#d8c9f6);border-color:#a98fe0;box-shadow:0 6px 16px rgba(0,0,0,.38),0 0 16px rgba(170,130,255,.28)}
.tw-gc-card-ssr{background:linear-gradient(180deg,#fff6dd,#f2d79c 55%,#e5bd72);border-color:#ffd98a;box-shadow:0 6px 18px rgba(0,0,0,.4),0 0 20px rgba(255,196,90,.45)}
.tw-gc-best{box-shadow:0 0 0 2px rgba(255,224,150,.78),0 0 26px rgba(255,196,90,.55),0 8px 18px rgba(0,0,0,.4);z-index:2;padding-top:16px}
.tw-gc-besttag{position:absolute;left:50%;top:3px;transform:translateX(-50%) rotate(-2deg);font-size:11px;font-weight:700;color:#4d2c12;background:linear-gradient(180deg,#ffeab5,#f0c06b);padding:1px 7px;border-radius:3px;box-shadow:0 2px 4px rgba(0,0,0,.25);white-space:nowrap;z-index:3;line-height:1.45}
.tw-gc-card-art{position:relative;display:flex;align-items:center;justify-content:center;width:100%;height:clamp(48px,14vh,128px);flex:0 0 auto}
.tw-gc-card-img{max-width:100%;max-height:100%;width:auto;height:auto;object-fit:contain;filter:drop-shadow(0 3px 5px rgba(0,0,0,.3))}
.tw-gc-card-fb{font-size:26px;font-weight:700;color:#6b4b2a}
.tw-gc-card-up{position:absolute;right:3px;top:2px;font-size:11px;font-weight:800;color:#5a2418;background:#ffd28e;padding:0 4px;border-radius:3px;line-height:1.45;box-shadow:0 1px 3px rgba(0,0,0,.2)}
.tw-gc-card-star{position:absolute;left:4px;top:2px;color:rgba(255,200,90,.75);font-size:15px;text-shadow:0 0 8px rgba(255,200,90,.7)}
.tw-gc-card-meta{display:flex;flex-direction:column;align-items:center;gap:0;min-width:0;width:100%;line-height:1.28}
.tw-gc-card-rar{font-size:11px;font-weight:800;letter-spacing:.04em;opacity:.72}
.tw-gc-card-name{font-size:clamp(12px,1.9vh,15px);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;color:#46311d;font-weight:700}
.tw-gc-card-sub{font-size:11px;color:#7a5c3a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
.tw-gc-upg{outline:1px solid rgba(255,220,150,.7);outline-offset:-3px}
.tw-gc-sumfoot{flex:0 0 auto;display:flex;align-items:center;justify-content:flex-end;gap:8px;padding:2px 6px 0;min-height:38px}
.tw-gc-sumfoot-note{font-size:11.5px;color:#cdb180;margin-right:auto;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}

/* ══════════════ 6. R / SR 揭示层 ══════════════ */
.tw-gc-rv{position:absolute;inset:0;z-index:8;display:flex;align-items:center;justify-content:center;overflow:hidden;cursor:pointer;background:rgba(4,6,16,.62);animation:tw-gc-veil-in .18s ease-out both}
.tw-gc-rv-aura{position:absolute;left:50%;top:50%;width:min(76vh,540px);height:min(76vh,540px);transform:translate(-50%,-50%);border-radius:50%;pointer-events:none;
  background:radial-gradient(closest-side,rgba(255,226,170,.44),rgba(255,196,120,.14) 55%,transparent 72%)}
.tw-gc-rv-sr{background:radial-gradient(ellipse at 50% 50%,rgba(38,24,80,.84),rgba(7,6,22,.93))}
.tw-gc-rv-sr .tw-gc-rv-aura{background:radial-gradient(closest-side,rgba(196,168,255,.5),rgba(120,86,230,.2) 55%,transparent 74%)}
.tw-gc-rv-ring{position:absolute;left:50%;top:50%;width:min(80vh,580px);height:min(80vh,580px);transform:translate(-50%,-50%);border-radius:50%;border:2px solid rgba(200,170,255,.34);
  box-shadow:0 0 40px rgba(160,120,255,.35),inset 0 0 60px rgba(160,120,255,.18);animation:tw-gc-ring-spin 9s linear infinite;pointer-events:none}
.tw-gc-rv-ring::before{content:'';position:absolute;inset:9%;border-radius:50%;border:1px dashed rgba(220,200,255,.34)}
.tw-gc-rv-stars{position:absolute;inset:0;pointer-events:none;overflow:hidden}
.tw-gc-rv-star{position:absolute;left:var(--x);top:var(--y);font-size:var(--s);color:#ffe4ad;text-shadow:0 0 8px rgba(255,210,130,.7);animation:tw-gc-star-fall 1.2s ease-in both;animation-delay:var(--d);line-height:1}
.tw-gc-rv-sr .tw-gc-rv-star{color:#e6dbff;text-shadow:0 0 10px rgba(190,160,255,.8)}
.tw-gc-rv-card{position:relative;z-index:2;display:flex;flex-direction:column;align-items:center;gap:3px;padding:22px 34px 14px;border-radius:22px;max-width:78%;max-height:calc(100% - 30px);
  background:linear-gradient(180deg,rgba(36,28,40,.93),rgba(18,14,25,.95));border:1px solid rgba(255,220,160,.35);box-shadow:0 26px 64px rgba(0,0,0,.58);
  animation:tw-gc-card-pop .42s cubic-bezier(.2,.9,.3,1.06) both}
.tw-gc-rv-sr .tw-gc-rv-card{border-color:rgba(206,180,255,.5);box-shadow:0 26px 64px rgba(0,0,0,.58),0 0 44px rgba(150,110,255,.32)}
.tw-gc-rv-shell{position:absolute;left:50%;top:0;width:56px;height:56px;transform:translate(-50%,-50%);pointer-events:none}
.tw-gc-rv-shell i{position:absolute;left:0;width:56px;height:29px;background:radial-gradient(ellipse at 40% 30%,#fff4d8,#f0d39c 40%,#c99752 100%);box-shadow:inset 0 2px 4px rgba(255,255,240,.6),0 3px 6px rgba(0,0,0,.4)}
.tw-gc-rv-shell i:first-child{top:0;border-radius:50% 50% 40% 40%/80% 80% 30% 30%;animation:tw-gc-shell-top .55s cubic-bezier(.2,.9,.3,1.06) both}
.tw-gc-rv-shell i:last-child{top:29px;border-radius:40% 40% 50% 50%/30% 30% 80% 80%;animation:tw-gc-shell-bot .55s cubic-bezier(.2,.9,.3,1.06) both}
.tw-gc-rv-art{width:clamp(118px,24vh,176px);height:clamp(118px,24vh,176px);display:flex;align-items:center;justify-content:center;flex:0 0 auto}
.tw-gc-rv-sr .tw-gc-rv-art{width:clamp(138px,28vh,196px);height:clamp(138px,28vh,196px)}
.tw-gc-rv-img{width:100%;height:100%;object-fit:contain;filter:drop-shadow(0 12px 20px rgba(0,0,0,.5)) drop-shadow(0 0 20px rgba(255,214,150,.26));animation:tw-gc-art-pop .5s cubic-bezier(.2,.9,.3,1.06) both}
.tw-gc-rv-sr .tw-gc-rv-img{filter:drop-shadow(0 12px 22px rgba(0,0,0,.5)) drop-shadow(0 0 26px rgba(188,158,255,.5))}
.tw-gc-rv-fb{font-size:42px;font-weight:700;color:#ffe4b0}
.tw-gc-rv-info{display:flex;flex-direction:column;align-items:center;gap:2px;text-align:center;min-width:0}
.tw-gc-rv-rar{font-size:13px;font-weight:800;letter-spacing:.16em;color:#ffd88e}
.tw-gc-rv-sr .tw-gc-rv-rar{color:#d7c4ff}
.tw-gc-rv-name{font-size:clamp(24px,4.2vh,34px);font-family:"KaiTi","STKaiti",serif;letter-spacing:.04em;color:#fff3d8;line-height:1.15}
.tw-gc-rv-quip{font-size:12.5px;color:#d9c3a2;line-height:1.45}
.tw-gc-rv-tags{display:flex;gap:5px;justify-content:center;flex-wrap:wrap;margin-top:2px}
.tw-gc-rv-bond{display:flex;align-items:center;gap:8px;margin-top:3px;font-size:12px;color:#ecd3a6}
.tw-gc-rv-hint{position:absolute;left:50%;bottom:10px;transform:translateX(-50%);font-size:11.5px;color:rgba(255,235,200,.6);letter-spacing:.12em;z-index:3}
.tw-gc-rv-quick .tw-gc-rv-card{animation-duration:.28s}

/* ══════════════ 7. SSR 全屏揭示：八只 SSR 各自母题 ══════════════ */
.tw-gc-ssr{display:block;background:#04050d;cursor:pointer;z-index:9}
.tw-gc-ssr::after{content:'';position:absolute;inset:0;z-index:5;pointer-events:none;background:radial-gradient(ellipse at 50% 47%,transparent 34%,rgba(2,3,8,.46) 68%,rgba(2,3,8,.86) 100%)}
.tw-gc-ssr-seam{position:absolute;left:50%;top:0;width:3px;height:100%;transform:translateX(-50%) scaleY(0);opacity:0;z-index:2;pointer-events:none;
  background:linear-gradient(180deg,transparent 0%,var(--gc-a) 20%,#fff9e8 50%,var(--gc-a) 80%,transparent 100%);box-shadow:0 0 30px 12px var(--gc-glow)}
.tw-gc-ssr-sky{position:absolute;inset:0;z-index:0;opacity:.22;pointer-events:none;transition:opacity .5s ease;
  background:
    radial-gradient(46% 52% at 47% 47%,rgba(8,10,24,.78) 0%,rgba(8,10,24,.5) 58%,transparent 82%),
    radial-gradient(84% 86% at 52% 46%,rgba(30,26,44,.55) 0%,rgba(10,12,28,.72) 52%,#04050d 100%),
    radial-gradient(62% 60% at 84% 12%,var(--gc-glow) 0%,transparent 68%),
    radial-gradient(56% 56% at 10% 86%,var(--gc-glow) 0%,transparent 66%)}
.tw-gc-ssr-rays{position:absolute;left:50%;top:46%;width:180vmin;height:180vmin;max-width:1200px;max-height:1200px;transform:translate(-50%,-50%);z-index:1;opacity:0;pointer-events:none;mix-blend-mode:screen;
  background:repeating-conic-gradient(from 0deg,var(--gc-a) 0deg 1.7deg,transparent 1.7deg 15deg);
  -webkit-mask-image:radial-gradient(closest-side,rgba(0,0,0,.9) 0%,rgba(0,0,0,.42) 24%,transparent 52%);mask-image:radial-gradient(closest-side,rgba(0,0,0,.9) 0%,rgba(0,0,0,.42) 24%,transparent 52%);
  animation:tw-gc-rays-turn 40s linear infinite;transition:opacity .5s ease}
.tw-gc-ssr-beam{position:absolute;left:50%;top:47%;width:min(54vh,430px);height:min(118vh,920px);transform:translate(-50%,-50%) scaleX(.16);z-index:1;opacity:0;pointer-events:none;mix-blend-mode:screen;
  background:linear-gradient(180deg,transparent 0%,var(--gc-glow) 24%,#fff8e6 50%,var(--gc-glow) 76%,transparent 100%);filter:blur(12px);transition:opacity .35s ease,transform .35s ease}
.tw-gc-ssr-flash{position:absolute;inset:0;z-index:4;opacity:0;pointer-events:none;
  background:radial-gradient(ellipse at 50% 46%,#fffdf2 0%,var(--gc-a) 26%,rgba(255,220,150,.4) 46%,transparent 72%)}
.tw-gc-ssr-deco{position:absolute;inset:0;z-index:2;overflow:hidden;pointer-events:none}
.tw-gc-ssr-deco .tw-gc-mo{opacity:0;transition:opacity .45s ease}
.tw-gc-ssr-inner{position:absolute;inset:0;z-index:3;display:flex;align-items:center;justify-content:center;gap:min(3.6vw,34px);padding:54px 5% 26px}
.tw-gc-ssr-artwrap{position:relative;flex:0 0 auto;width:clamp(196px,38vh,300px);height:clamp(196px,38vh,300px);display:flex;align-items:center;justify-content:center;opacity:0;transform:translateY(26px) scale(.92);transition:opacity .45s ease,transform .6s cubic-bezier(.2,.9,.3,1.06)}
.tw-gc-ssr-artwrap::before{content:'';position:absolute;inset:-9%;border-radius:50%;z-index:0;pointer-events:none;background:radial-gradient(closest-side,rgba(5,7,20,.92) 0%,rgba(5,7,20,.78) 44%,rgba(5,7,20,.28) 68%,transparent 82%);box-shadow:0 0 0 1px rgba(255,226,160,.22),0 0 46px var(--gc-glow)}
.tw-gc-ssr-img{position:relative;z-index:2;width:100%;height:100%;object-fit:contain;filter:drop-shadow(0 0 28px var(--gc-glow)) drop-shadow(0 18px 28px rgba(0,0,0,.6));animation:tw-gc-ssr-rise .8s cubic-bezier(.2,.9,.3,1.06) both}
.tw-gc-ssr-fb{font-size:60px;font-weight:700;color:#fff0cc}
.tw-gc-ssr-pool{position:absolute;left:50%;bottom:5%;width:90%;height:24%;transform:translateX(-50%);border-radius:50%;background:radial-gradient(closest-side,var(--gc-glow),transparent 72%);filter:blur(5px);z-index:1}
.tw-gc-ssr-copy{position:relative;z-index:3;display:flex;flex-direction:column;align-items:flex-start;gap:3px;max-width:min(46%,430px);text-align:left;opacity:0;transform:translateY(18px);transition:opacity .45s ease,transform .55s cubic-bezier(.2,.9,.3,1.06);
  padding:16px 26px 17px 28px;border-radius:20px;border:1px solid rgba(255,226,170,.26);
  background:linear-gradient(100deg,rgba(5,7,18,.94) 0%,rgba(6,8,22,.9) 66%,rgba(6,8,22,.62) 100%);box-shadow:0 18px 48px rgba(0,0,0,.48),inset 0 1px 0 rgba(255,230,180,.16);backdrop-filter:blur(5px)}
.tw-gc-ssr-rar{font-size:clamp(22px,4.4vh,36px);font-weight:800;letter-spacing:.18em;color:var(--gc-a);text-shadow:0 2px 3px rgba(0,0,0,.7),0 0 22px var(--gc-glow);font-family:"KaiTi","STKaiti",serif;line-height:1.1}
.tw-gc-ssr-world{font-size:12px;letter-spacing:.3em;color:#ffe3ae;line-height:1.5;text-shadow:0 1px 3px rgba(0,0,0,.7)}
.tw-gc-ssr-name{margin:0;font-size:clamp(30px,5.6vh,48px);line-height:1.12;color:#fffaf0;font-family:"KaiTi","STKaiti",serif;letter-spacing:.04em;font-weight:700;text-shadow:0 3px 4px rgba(0,0,0,.75),0 0 26px var(--gc-glow)}
.tw-gc-ssr-quip{margin:1px 0 3px;font-size:13.5px;color:#f3e2c4;line-height:1.5;text-shadow:0 1px 3px rgba(0,0,0,.6)}
.tw-gc-ssr-tags,.tw-gc-ssr-bond{opacity:0;transform:translateY(8px);transition:opacity .35s ease,transform .35s ease}
.tw-gc-ssr-tags{display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-top:2px}
.tw-gc-ssr-bond{display:flex;flex-direction:column;align-items:flex-start;gap:5px;margin-top:3px}
.tw-gc-ssr-bt{font-size:12.5px;color:#ecd3a6;line-height:1.4}
.tw-gc-ssr-tags.tw-gc-on,.tw-gc-ssr-bond.tw-gc-on{opacity:1;transform:none}
.tw-gc-ssr-accept{margin-top:7px;min-height:38px;padding:0 22px;border-radius:19px;border:1px solid var(--gc-a);background:rgba(28,20,14,.78);color:#fff2d4;font-size:13.5px;font-weight:700;cursor:pointer;letter-spacing:.06em;box-shadow:0 4px 16px rgba(0,0,0,.4),0 0 18px var(--gc-glow);backdrop-filter:blur(3px)}
.tw-gc-ssr-accept:hover{background:rgba(80,54,22,.9)}
.tw-gc-ssr-hint{position:absolute;left:50%;bottom:10px;transform:translateX(-50%);font-size:11.5px;color:rgba(255,235,200,.6);letter-spacing:.12em;z-index:4}
.tw-gc-ssr-skipnote{position:absolute;right:16px;bottom:10px;font-size:11px;color:rgba(255,235,200,.4);z-index:4}

/* 阶段可见性（CSS 状态机；不依赖 JS 动画值） */
.tw-gc-ssr[data-v5-reveal-stage="seam"] .tw-gc-ssr-seam{opacity:1;transform:translateX(-50%) scaleY(.86);animation:tw-gc-seam-grow .5s ease-out both}
.tw-gc-ssr[data-v5-reveal-stage="burst"] .tw-gc-ssr-seam{opacity:.5;transform:translateX(-50%) scaleY(1)}
.tw-gc-ssr[data-v5-reveal-stage="burst"] .tw-gc-ssr-sky,
.tw-gc-ssr[data-v5-reveal-stage="world"] .tw-gc-ssr-sky,
.tw-gc-ssr[data-v5-reveal-stage="identity"] .tw-gc-ssr-sky,
.tw-gc-ssr[data-v5-reveal-stage="ascend"] .tw-gc-ssr-sky,
.tw-gc-ssr[data-v5-reveal-stage="settle"] .tw-gc-ssr-sky{opacity:1}
.tw-gc-ssr[data-v5-reveal-stage="burst"] .tw-gc-ssr-rays{opacity:.7}
.tw-gc-ssr[data-v5-reveal-stage="world"] .tw-gc-ssr-rays,
.tw-gc-ssr[data-v5-reveal-stage="identity"] .tw-gc-ssr-rays,
.tw-gc-ssr[data-v5-reveal-stage="ascend"] .tw-gc-ssr-rays,
.tw-gc-ssr[data-v5-reveal-stage="settle"] .tw-gc-ssr-rays{opacity:.36}
.tw-gc-ssr[data-v5-reveal-stage="burst"] .tw-gc-ssr-beam{opacity:.95;transform:translate(-50%,-50%) scaleX(1);animation:tw-gc-beam-burst .55s ease-out both}
.tw-gc-ssr[data-v5-reveal-stage="world"] .tw-gc-ssr-beam,
.tw-gc-ssr[data-v5-reveal-stage="identity"] .tw-gc-ssr-beam,
.tw-gc-ssr[data-v5-reveal-stage="ascend"] .tw-gc-ssr-beam,
.tw-gc-ssr[data-v5-reveal-stage="settle"] .tw-gc-ssr-beam{opacity:.1;transform:translate(-50%,-50%) scaleX(1)}
.tw-gc-ssr[data-v5-reveal-stage="burst"] .tw-gc-ssr-flash{animation:tw-gc-ssr-flash .55s ease-out both}
.tw-gc-ssr[data-v5-reveal-stage="ascend"] .tw-gc-ssr-flash{animation:tw-gc-ssr-flash .5s ease-out both}
.tw-gc-ssr[data-v5-reveal-stage="burst"] .tw-gc-ssr-deco .tw-gc-mo{opacity:.55}
.tw-gc-ssr[data-v5-reveal-stage="world"] .tw-gc-ssr-deco .tw-gc-mo,
.tw-gc-ssr[data-v5-reveal-stage="identity"] .tw-gc-ssr-deco .tw-gc-mo,
.tw-gc-ssr[data-v5-reveal-stage="ascend"] .tw-gc-ssr-deco .tw-gc-mo,
.tw-gc-ssr[data-v5-reveal-stage="settle"] .tw-gc-ssr-deco .tw-gc-mo{opacity:1}
.tw-gc-ssr[data-v5-reveal-stage="world"] .tw-gc-ssr-artwrap,
.tw-gc-ssr[data-v5-reveal-stage="identity"] .tw-gc-ssr-artwrap,
.tw-gc-ssr[data-v5-reveal-stage="ascend"] .tw-gc-ssr-artwrap,
.tw-gc-ssr[data-v5-reveal-stage="settle"] .tw-gc-ssr-artwrap{opacity:1;transform:none}
.tw-gc-ssr[data-v5-reveal-stage="world"] .tw-gc-ssr-copy,
.tw-gc-ssr[data-v5-reveal-stage="identity"] .tw-gc-ssr-copy,
.tw-gc-ssr[data-v5-reveal-stage="ascend"] .tw-gc-ssr-copy,
.tw-gc-ssr[data-v5-reveal-stage="settle"] .tw-gc-ssr-copy{opacity:1;transform:none}
.tw-gc-ssr[data-v5-reveal-stage="burst"]{animation:tw-gc-shake .36s cubic-bezier(.36,.07,.19,.97) both}
.tw-gc-ssr[data-v5-reveal-stage="ascend"] .tw-gc-ssr-inner{animation:tw-gc-shake-sm .3s ease-out both}
.tw-gc-ssr[data-v5-reveal-stage="ascend"] .tw-gc-ssr-rays{animation:tw-gc-rays-pulse .5s ease-out both}
.tw-gc-ssr[data-v5-reveal-stage="ascend"] .tw-gc-ssr-artwrap{animation:tw-gc-art-ascend .5s cubic-bezier(.2,.9,.3,1.06) both}

/* 八只 SSR 的主题色 + 母题元素 */
.tw-gc-motif-sun{--gc-a:#ffd27a;--gc-b:#ff9a4a;--gc-c:#fff2c8;--gc-glow:rgba(255,180,80,.5)}
.tw-gc-motif-cloud{--gc-a:#f2f7ff;--gc-b:#ffb9d6;--gc-c:#fff8ec;--gc-glow:rgba(190,220,255,.52)}
.tw-gc-motif-cloud .tw-gc-ssr-sky{background:
  radial-gradient(58% 58% at 50% 44%,rgba(170,206,255,.5) 0%,rgba(255,190,224,.3) 36%,rgba(14,16,38,.74) 68%,#04050d 100%),
  radial-gradient(92% 80% at 50% 102%,rgba(255,190,224,.22),transparent 70%)}
.tw-gc-motif-cloud .tw-gc-mo-puff{background:radial-gradient(ellipse at 50% 55%,rgba(255,250,240,.96),rgba(255,196,222,.6) 40%,rgba(176,214,255,.36) 62%,transparent 78%);filter:blur(7px);box-shadow:0 0 40px rgba(188,220,255,.4)}
.tw-gc-motif-cloud .tw-gc-mo-star{color:#fff8da;text-shadow:0 0 12px rgba(255,214,236,.95),0 0 22px rgba(180,216,255,.75)}
.tw-gc-motif-cloud .tw-gc-mo-cloudlet{background:radial-gradient(ellipse,rgba(255,196,222,.44),rgba(176,214,255,.26) 56%,transparent 76%)}
.tw-gc-motif-cloud .tw-gc-ssr-artwrap::before{box-shadow:0 0 0 1px rgba(255,226,240,.26),0 0 46px rgba(188,220,255,.5)}
.tw-gc-motif-moon{--gc-a:#d8dcff;--gc-b:#8e9cff;--gc-c:#fff4cc;--gc-glow:rgba(150,168,255,.44)}
.tw-gc-motif-crane{--gc-a:#ffe8c2;--gc-b:#e98f6a;--gc-c:#fff5e0;--gc-glow:rgba(255,206,150,.44)}
.tw-gc-motif-dew{--gc-a:#bcf4c8;--gc-b:#5cc89a;--gc-c:#f0fff0;--gc-glow:rgba(140,240,180,.42)}
.tw-gc-motif-snail{--gc-a:#e4c6ff;--gc-b:#ffd78a;--gc-c:#f4ecff;--gc-glow:rgba(180,140,255,.48)}
.tw-gc-motif-ray{--gc-a:#b6e8ff;--gc-b:#6ec8ee;--gc-c:#f0fbff;--gc-glow:rgba(120,208,250,.46)}
.tw-gc-motif-tea{--gc-a:#ffd59c;--gc-b:#d69a5c;--gc-c:#fff2da;--gc-glow:rgba(255,196,120,.44)}
.tw-gc-motif-star{--gc-a:#ffe0a0;--gc-b:#d8bcff;--gc-c:#fff6e2;--gc-glow:rgba(230,190,255,.42)}

.tw-gc-mo{position:absolute;pointer-events:none;display:block}
.tw-gc-mo-ray{left:50%;top:46%;width:2px;height:38%;margin-left:-1px;background:linear-gradient(180deg,var(--gc-a),transparent);transform-origin:50% 0;transform:rotate(var(--a)) translateY(-100%);opacity:.45;animation:tw-gc-mo-breathe 2.8s ease-in-out infinite;animation-delay:var(--d)}
.tw-gc-mo-dust{left:var(--x);top:var(--y);width:var(--s);height:var(--s);border-radius:50%;background:radial-gradient(circle,#fff6d8,var(--gc-a) 60%,transparent);filter:blur(.4px);animation:tw-gc-dust-float 3.4s ease-in-out infinite;animation-delay:var(--d)}
.tw-gc-mo-puff{left:var(--x);top:var(--y);width:var(--s);height:calc(var(--s) * .55);border-radius:50%;background:radial-gradient(ellipse at 50% 60%,rgba(255,246,230,.65),var(--gc-glow) 50%,transparent 72%);filter:blur(9px);animation:tw-gc-cloud-drift 7s ease-in-out infinite;animation-delay:var(--d)}
.tw-gc-mo-star{left:var(--x);top:var(--y);font-size:var(--s);line-height:1;color:#fff3cf;text-shadow:0 0 10px var(--gc-glow);animation:tw-gc-star-fall 2.8s ease-in infinite;animation-delay:var(--d)}
.tw-gc-mo-moon{left:8%;top:11%;width:120px;height:120px;border-radius:50%;box-shadow:inset -34px 8px 0 0 #f6edc9;transform:rotate(-18deg);filter:drop-shadow(0 0 24px rgba(220,225,255,.7));opacity:.9!important}
.tw-gc-mo-cloudlet{left:var(--x);top:var(--y);width:170px;height:52px;border-radius:50%;background:radial-gradient(ellipse,rgba(210,225,255,.36),transparent 70%);filter:blur(6px);animation:tw-gc-cloud-drift 9s ease-in-out infinite;animation-delay:var(--d)}
.tw-gc-mo-env{left:var(--x);top:var(--y);width:44px;height:29px;border-radius:3px;background:linear-gradient(160deg,#fff3d8,#f2d6a4);border:1px solid #d8ad72;box-shadow:0 0 16px var(--gc-glow);transform:rotate(var(--r));animation:tw-gc-env-fly 3.8s ease-in-out infinite;animation-delay:var(--d)}
.tw-gc-mo-env::before{content:'';position:absolute;left:5px;right:5px;top:2px;height:14px;border-left:1px solid rgba(150,110,70,.55);border-bottom:1px solid rgba(150,110,70,.55);transform:skewY(22deg);border-radius:0 0 2px 2px}
.tw-gc-mo-post{left:var(--x);top:var(--y);width:74px;height:74px;border-radius:50%;border:2px dashed rgba(255,226,170,.5);box-shadow:inset 0 0 0 6px rgba(255,226,170,.08);transform:rotate(-12deg)}
.tw-gc-mo-post-b{width:56px;height:56px;border-width:1px;opacity:.6}
.tw-gc-mo-feather{left:var(--x);top:var(--y);width:22px;height:8px;border-radius:60% 10% 60% 10%;background:linear-gradient(90deg,#fff3d8,#f0c89a);transform:rotate(-24deg);opacity:.7!important;animation:tw-gc-env-fly 5s ease-in-out infinite;animation-delay:var(--d)}
.tw-gc-mo-leaf{left:var(--x);top:var(--y);width:var(--s);height:calc(var(--s) * .5);border-radius:0 100% 0 100%;background:linear-gradient(135deg,#d8ffd6,#79c89a 65%,#3d8a64);transform:rotate(var(--r));opacity:.82;box-shadow:0 0 18px rgba(140,240,170,.35);animation:tw-gc-leaf-sway 4.2s ease-in-out infinite;animation-delay:var(--d)}
.tw-gc-mo-drop{left:var(--x);top:var(--y);width:var(--s);height:var(--s);border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:radial-gradient(circle at 35% 30%,#f2fff4,#a8e8cc 45%,rgba(90,180,160,.5));box-shadow:0 0 12px rgba(160,255,210,.6);animation:tw-gc-drop-float 3s ease-in-out infinite;animation-delay:var(--d)}
.tw-gc-mo-fly{left:var(--x);top:var(--y);width:6px;height:6px;border-radius:50%;background:#eaffc8;box-shadow:0 0 14px 4px rgba(190,255,160,.65);animation:tw-gc-fly-blink 2.4s ease-in-out infinite;animation-delay:var(--d)}
.tw-gc-mo-spiral{left:50%;top:47%;width:var(--s);height:var(--s);margin-left:calc(var(--s) / -2);margin-top:calc(var(--s) / -2);border-radius:50%;border:1px solid rgba(220,190,255,.38);border-left-color:transparent;border-bottom-color:transparent;transform:rotate(25deg);box-shadow:0 0 30px rgba(170,130,255,.18);animation:tw-gc-spiral 24s linear infinite;animation-delay:var(--d)}
.tw-gc-mo-neb{left:var(--x);top:var(--y);width:var(--s);height:var(--s);border-radius:50%;background:radial-gradient(circle,rgba(200,160,255,.4),rgba(120,90,230,.18) 45%,transparent 70%);filter:blur(10px)}
.tw-gc-mo-chime{left:var(--x);top:0;width:2px;height:var(--l);background:linear-gradient(180deg,rgba(210,245,255,.1),rgba(210,245,255,.7));transform-origin:50% 0;animation:tw-gc-chime-swing 3.2s ease-in-out infinite;animation-delay:var(--d)}
.tw-gc-mo-chime::after{content:'';position:absolute;left:-7px;bottom:-12px;width:16px;height:18px;border-radius:8px 8px 3px 3px;background:linear-gradient(180deg,#f2fbff,#8fd4ea);box-shadow:0 0 12px rgba(160,230,255,.7)}
.tw-gc-mo-wave{left:-10%;width:120%;top:var(--y);height:30px;border-radius:50%;border-top:1px solid rgba(180,235,255,.45);box-shadow:0 -4px 18px rgba(130,210,255,.18);animation:tw-gc-wave 4.2s ease-in-out infinite;animation-delay:var(--d)}
.tw-gc-mo-bubble{left:var(--x);top:var(--y);width:var(--s);height:var(--s);border-radius:50%;border:1px solid rgba(190,240,255,.55);background:radial-gradient(circle at 34% 30%,rgba(255,255,255,.7),transparent 60%);animation:tw-gc-bubble-up 4.4s ease-in infinite;animation-delay:var(--d)}
.tw-gc-mo-clock{left:50%;top:47%;width:var(--s);height:var(--s);margin-left:calc(var(--s) / -2);margin-top:calc(var(--s) / -2);border-radius:50%;border:2px solid rgba(255,220,160,.25);box-shadow:inset 0 0 0 8px rgba(255,220,160,.05);background:repeating-conic-gradient(from 0deg,rgba(255,225,170,.65) 0deg 1deg,transparent 1deg 30deg);animation:tw-gc-clock 70s linear infinite}
.tw-gc-mo-gear{left:var(--x);top:var(--y);width:var(--s);height:var(--s);border-radius:50%;border:6px dashed rgba(255,220,160,.35);animation:tw-gc-gear 18s linear infinite}
.tw-gc-mo-gear-b{border-width:8px;opacity:.6}
.tw-gc-mo-steam{left:var(--x);top:20%;width:76px;height:58%;background:radial-gradient(ellipse at 50% 100%,rgba(255,240,215,.4),transparent 70%);filter:blur(9px);border-radius:50%;animation:tw-gc-steam 5.5s ease-in-out infinite;animation-delay:var(--d)}

/* ══════════════ 8. 小票 · 规则（默认折叠） ══════════════ */
.tw-gc-ticketwrap{position:absolute;inset:0;z-index:13;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(4,6,16,.64);backdrop-filter:blur(2px)}
.tw-gc-ticketcard{position:relative;width:min(580px,94%);max-height:calc(100% - 8px);overflow-y:auto;padding:17px 20px 12px;border-radius:6px;color:#4b3824;border:1px solid #c7ab7c;
  background:linear-gradient(180deg,#fbf1dc,#eddec0);box-shadow:0 24px 60px rgba(0,0,0,.58);transform:rotate(-.5deg);font-size:12.5px;cursor:default}
.tw-gc-ticketclip{position:absolute;left:50%;top:-8px;width:54px;height:16px;transform:translateX(-50%) rotate(2deg);background:linear-gradient(180deg,rgba(238,214,168,.9),rgba(210,182,128,.8));border-radius:2px;box-shadow:0 2px 3px rgba(0,0,0,.25)}
.tw-gc-tickettitle{display:block;font-size:17px;font-family:"KaiTi","STKaiti",serif;color:#5b3e22;margin:0 0 6px;letter-spacing:.06em}
.tw-gc-trow{display:flex;gap:10px;padding:5px 0;border-bottom:1px dashed rgba(120,90,50,.28);line-height:1.48}
.tw-gc-trow b{flex:0 0 54px;color:#7a4c24;font-size:12px}
.tw-gc-trow span{flex:1 1 auto;color:#5a442b;font-size:12px}
.tw-gc-ticketpity{display:flex;gap:10px;flex-wrap:wrap;margin-top:8px;font-size:11.5px;color:#7a5a34}
.tw-gc-ticketg{color:#9a4a2a;font-weight:700}
.tw-gc-ticketclose{display:block;margin:10px auto 0;min-height:36px;padding:0 18px;border-radius:18px;border:1px solid #b99460;background:linear-gradient(180deg,#fff3d9,#e6cfa2);color:#563c1f;font-size:12.5px;font-weight:700;cursor:pointer}
.tw-gc-ticketclose:hover{background:linear-gradient(180deg,#fff8e8,#efdab2)}

/* ══════════════ 8.5 邮局上新 · 本周小报 / 邮戳 · 金箔（V7 内容层） ══════════════ */
/* 待机 UP 海报下：一张克制的小纸签（不抢机台，只露一角「新」） */
.tw-gc-up-lore{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;max-width:100%;margin-top:1px;font-size:11.5px;line-height:1.5;color:#c4ad85;text-align:center}
.tw-gc-posttag{position:relative;display:flex;align-items:center;gap:8px;flex:0 0 auto;max-width:min(88%,300px);min-height:42px;padding:5px 12px 5px 7px;border-radius:5px;border:1px solid #c9a66c;cursor:pointer;text-align:left;color:#4c3520;
  background:linear-gradient(180deg,#f8ecd2,#e8d4aa);box-shadow:0 6px 16px rgba(0,0,0,.38),inset 0 1px 0 rgba(255,250,230,.65);transform:rotate(-1.3deg);transition:transform .18s,box-shadow .18s}
.tw-gc-posttag::before{content:'';position:absolute;inset:3px;border:1px dashed rgba(150,110,62,.35);border-radius:3px;pointer-events:none}
.tw-gc-posttag-new::after{content:'NEW';position:absolute;right:-7px;top:-8px;padding:1px 5px;border-radius:2px;background:linear-gradient(180deg,#d4603c,#a83e25);color:#fff2da;font-size:8.5px;font-weight:800;letter-spacing:.08em;box-shadow:0 2px 5px rgba(0,0,0,.32);transform:rotate(5deg)}
.tw-gc-posttag:hover{transform:rotate(-.4deg) translateY(-2px);box-shadow:0 10px 22px rgba(0,0,0,.42),0 0 20px rgba(255,196,110,.25)}
.tw-gc-posttag:active{transform:translateY(0) scale(.985)}
.tw-gc-posttag-on{box-shadow:0 0 0 2px rgba(255,220,160,.55),0 10px 22px rgba(0,0,0,.42)}
.tw-gc-posttag-stamp{flex:0 0 auto;width:30px;height:34px;border:1.5px dashed #b04a2e;background:#fff7e4;color:#a8402a;display:flex;align-items:center;justify-content:center;font-family:"KaiTi","STKaiti",serif;font-size:16px;font-weight:700;transform:rotate(-3deg);box-shadow:inset 0 0 0 2px rgba(176,74,46,.16)}
.tw-gc-posttag-text{display:flex;flex-direction:column;line-height:1.25;min-width:0}
.tw-gc-posttag-k{font-size:14px;color:#4d341b;letter-spacing:.06em;font-family:"KaiTi","STKaiti","Microsoft YaHei UI",serif;white-space:nowrap}
.tw-gc-posttag-sub{font-size:10.5px;color:#826440;white-space:nowrap}
.tw-gc-posttag-arrow{font-size:18px;color:#9a7646;line-height:1;margin-left:2px}

/* 小报浮层：纸、胶带、邮戳、版心 */
.tw-gc-paperwrap{position:absolute;inset:0;z-index:24;display:flex;align-items:center;justify-content:center;padding:14px;
  background:radial-gradient(ellipse at 50% 45%,rgba(30,20,10,.55),rgba(2,4,12,.84));backdrop-filter:blur(3px);animation:tw-gc-veil-in .2s ease-out both}
.tw-gc-paper{position:relative;width:min(880px,96%);max-height:calc(100% - 8px);overflow-y:auto;padding:19px 26px 12px;border-radius:4px;color:#3f2f1d;cursor:default;transform:rotate(-.45deg);
  background:linear-gradient(180deg,rgba(255,251,238,.96),rgba(246,235,210,.97) 60%,rgba(238,223,192,.98));border:1px solid #bfa273;
  box-shadow:0 30px 70px rgba(0,0,0,.6),inset 0 0 60px rgba(196,150,84,.18),0 0 0 4px rgba(255,244,220,.14);animation:tw-gc-paper-in .42s cubic-bezier(.2,.9,.3,1.04) both}
.tw-gc-paper::before{content:'';position:absolute;inset:0;pointer-events:none;opacity:.42;
  background:repeating-linear-gradient(180deg,transparent 0 27px,rgba(120,90,50,.07) 27px 28px),radial-gradient(ellipse at 18% 8%,rgba(255,255,255,.5),transparent 58%)}
.tw-gc-paper::after{content:'';position:absolute;inset:7px;border:1px solid rgba(150,110,62,.26);pointer-events:none}
.tw-gc-paper-still{animation:none!important}
.tw-gc-paperclip{position:absolute;left:30px;top:-11px;z-index:3;width:58px;height:20px;border-radius:2px;transform:rotate(-3deg);background:linear-gradient(180deg,rgba(238,220,182,.96),rgba(206,182,134,.92));box-shadow:0 3px 4px rgba(0,0,0,.28)}
.tw-gc-paper-x{position:absolute;right:10px;top:9px;z-index:4;width:36px;height:36px;border-radius:50%;border:1px solid #b38a58;background:rgba(255,249,232,.92);color:#5a3c1e;font-size:20px;line-height:1;cursor:pointer;display:flex;align-items:center;justify-content:center;box-shadow:0 3px 9px rgba(0,0,0,.2)}
.tw-gc-paper-x:hover{background:#fff8e6;color:#3e2913}
.tw-gc-paper-masthead{position:relative;display:flex;align-items:flex-end;gap:10px;padding:0 98px 6px 0;border-bottom:3px double #6f4d2a}
.tw-gc-paper-mast-l{display:flex;flex-direction:column;gap:1px;min-width:0}
.tw-gc-paper-kicker{font-size:10.5px;letter-spacing:.28em;color:#9a5a30;font-weight:700}
.tw-gc-paper-title{font-family:"KaiTi","STKaiti","Microsoft YaHei UI",serif;font-size:clamp(26px,4.2vh,36px);line-height:1.05;letter-spacing:.1em;color:#3a2612;text-shadow:0 1px 0 rgba(255,247,226,.8);font-weight:700}
.tw-gc-paper-mast-r{display:flex;align-items:baseline;gap:8px;margin-left:auto;padding-bottom:3px}
.tw-gc-paper-issue{font-size:12px;color:#7b5632;font-weight:700;letter-spacing:.06em;white-space:nowrap}
.tw-gc-paper-week{font-size:10.5px;color:#9a7646;border:1px solid rgba(150,110,62,.45);padding:1px 5px;border-radius:2px;white-space:nowrap}
.tw-gc-paper-stamp{position:absolute;right:22px;top:13px;z-index:3;width:68px;height:68px;border-radius:50%;border:2px dashed rgba(178,66,40,.82);display:flex;flex-direction:column;align-items:center;justify-content:center;color:#ae432c;background:rgba(255,246,224,.5);--sr:-10deg;transform:rotate(var(--sr));box-shadow:inset 0 0 0 2px rgba(178,66,40,.16);font-family:"KaiTi","STKaiti",serif;opacity:.92;animation:tw-gc-stamp-slam .42s .16s cubic-bezier(.2,.9,.3,1.1) both}
.tw-gc-paper-stamp b{font-size:17px;line-height:1.05;letter-spacing:.08em}
.tw-gc-paper-stamp small{font-size:8.5px;letter-spacing:.12em;border-top:1px solid rgba(178,66,40,.52);padding-top:1px;margin-top:1px}
.tw-gc-paper-headline{margin:9px 0 3px;font-family:"KaiTi","STKaiti","Microsoft YaHei UI",serif;font-size:clamp(19px,2.8vh,24px);line-height:1.24;letter-spacing:.03em;color:#3a2612;font-weight:700}
.tw-gc-paper-deck{margin:0;font-size:12.5px;line-height:1.62;color:#5c4428}
.tw-gc-paper-rule{height:1px;margin:9px 0 10px;background:linear-gradient(90deg,rgba(110,78,42,.55),rgba(110,78,42,.16) 70%,transparent)}
.tw-gc-paper-body{display:grid;grid-template-columns:minmax(0,1.32fr) minmax(220px,.85fr);gap:18px;align-items:start}
.tw-gc-paper-news{min-width:0}
.tw-gc-paper-sec{display:flex;align-items:baseline;gap:8px;margin-bottom:5px}
.tw-gc-paper-sec-t{font-size:14px;color:#3f2c17;letter-spacing:.12em;border-left:3px solid #b05a34;padding-left:7px;font-family:"KaiTi","STKaiti",serif}
.tw-gc-paper-sec-s{font-size:10.5px;color:#8b6b44}
.tw-gc-paper-item{position:relative;display:flex;align-items:center;gap:10px;padding:5px 8px;border-radius:3px;border-bottom:1px dashed rgba(120,90,50,.25)}
.tw-gc-paper-item:last-child{border-bottom:none}
.tw-gc-paper-item-sr{background:linear-gradient(90deg,rgba(156,130,220,.1),transparent 70%)}
.tw-gc-paper-item-ssr{background:linear-gradient(90deg,rgba(232,174,77,.18),transparent 74%)}
.tw-gc-paper-item-r{background:linear-gradient(90deg,rgba(120,170,130,.1),transparent 70%)}
.tw-gc-paper-item-art{position:relative;flex:0 0 auto;width:74px;height:74px;display:flex;align-items:center;justify-content:center;border-radius:50%;background:radial-gradient(circle at 50% 45%,rgba(255,248,226,.85),rgba(224,198,148,.28) 62%,transparent 75%)}
.tw-gc-paper-item-img{width:100%;height:100%;object-fit:contain;filter:drop-shadow(0 5px 8px rgba(70,45,20,.35))}
.tw-gc-paper-item-fb{font-size:28px;font-weight:700;color:#6b4b2a}
.tw-gc-paper-num{position:absolute;left:-2px;top:0;font-size:10px;font-weight:700;color:#a4582f;letter-spacing:.04em;font-family:"Georgia","Times New Roman",serif}
.tw-gc-paper-item-meta{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:1px}
.tw-gc-paper-item-rar{font-size:10px;font-weight:800;letter-spacing:.12em;color:#9a6a3a}
.tw-gc-paper-item-ssr .tw-gc-paper-item-rar{color:#a86a16}
.tw-gc-paper-item-sr .tw-gc-paper-item-rar{color:#6a55a8}
.tw-gc-paper-item-r .tw-gc-paper-item-rar{color:#3f6e58}
.tw-gc-paper-item-name{font-size:14px;color:#3b2915;letter-spacing:.03em;line-height:1.25}
.tw-gc-paper-item-story{margin:1px 0 0;font-size:11.5px;line-height:1.52;color:#523d24;font-family:"KaiTi","STKaiti","Microsoft YaHei UI",serif}
.tw-gc-paper-item-quip{font-size:10.5px;color:#8c6c46;line-height:1.35;margin-top:1px}
.tw-gc-paper-up{position:relative;min-width:0;padding:10px 12px;border-radius:4px;border:1px solid rgba(170,130,80,.6);transform:rotate(.7deg);
  background:linear-gradient(170deg,rgba(255,246,222,.96),rgba(241,224,188,.94));box-shadow:0 8px 22px rgba(80,50,20,.2),inset 0 0 0 1px rgba(255,250,230,.7)}
.tw-gc-paper-up::before{content:'';position:absolute;inset:4px;border:1px dashed rgba(150,110,62,.3);pointer-events:none}
.tw-gc-paper-up>*{position:relative;z-index:1}
.tw-gc-paper-up-k{display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:10.5px;letter-spacing:.24em;color:#9a5a30;font-weight:700}
.tw-gc-paper-up-k b{font-size:10px;letter-spacing:.1em;border:1px solid rgba(154,90,48,.5);padding:0 5px;border-radius:2px}
.tw-gc-paper-up-art{width:clamp(88px,14vh,118px);height:clamp(88px,14vh,118px);margin:2px auto 1px;display:flex;align-items:center;justify-content:center}
.tw-gc-paper-up-img{width:100%;height:100%;object-fit:contain;filter:drop-shadow(0 8px 12px rgba(70,45,20,.35)) drop-shadow(0 0 16px rgba(255,196,100,.3))}
.tw-gc-paper-up-fb{font-size:38px;font-weight:700;color:#8a5c2e}
.tw-gc-paper-up-name{display:block;text-align:center;font-family:"KaiTi","STKaiti",serif;font-size:21px;letter-spacing:.05em;color:#3b2712;line-height:1.2}
.tw-gc-paper-up-story{margin:4px 0 0;font-size:12px;line-height:1.55;color:#4c3821;text-align:center;font-family:"KaiTi","STKaiti","Microsoft YaHei UI",serif}
.tw-gc-paper-note{margin-top:6px;padding-top:5px;border-top:1px dashed rgba(140,100,55,.36)}
.tw-gc-paper-note-k{display:inline-block;font-size:9.5px;letter-spacing:.2em;color:#a25732;font-weight:700;border-bottom:1px solid rgba(162,87,50,.45);padding-bottom:1px}
.tw-gc-paper-note-t{margin:2px 0 0;font-size:11.5px;line-height:1.5;color:#6a4526;text-align:left;font-family:"KaiTi","STKaiti","Microsoft YaHei UI",serif}
.tw-gc-paper-foot{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:10px;padding-top:7px;border-top:1px solid rgba(110,78,42,.35);font-size:10.5px;color:#7a5a38}
.tw-gc-paper-ps{flex:1 1 auto;min-width:160px;line-height:1.45}
.tw-gc-paper-sign{white-space:nowrap;color:#8a5a34;font-family:"KaiTi","STKaiti",serif}
.tw-gc-paper-fold{flex:0 0 auto;min-height:32px;padding:0 12px;border-radius:16px;border:1px solid #b38a58;background:linear-gradient(180deg,#fff5df,#ead4ac);color:#553a1d;font-size:11.5px;font-weight:700;cursor:pointer;white-space:nowrap}
.tw-gc-paper-fold:hover{background:linear-gradient(180deg,#fff9ea,#f0dcb8)}

/* SSR 揭示新增：金环扩散 / 纸屑金箔 / 便笺信纸 / 邮戳落纸 / NEW 印章 */
.tw-gc-ssr-goldring{position:absolute;left:50%;top:47%;z-index:2;width:min(62vh,480px);height:min(62vh,480px);transform:translate(-50%,-50%);pointer-events:none}
.tw-gc-ssr-goldring i{position:absolute;inset:0;border-radius:50%;border:2px solid rgba(255,226,160,.74);box-shadow:0 0 26px rgba(255,206,110,.5),inset 0 0 30px rgba(255,214,130,.3);opacity:0;transform:scale(.28)}
.tw-gc-ssr-goldring i:nth-child(2){inset:9%;border-color:rgba(255,214,150,.5)}
.tw-gc-ssr-goldring i:nth-child(3){inset:18%;border-color:rgba(255,238,200,.36)}
.tw-gc-ssr-foil{position:absolute;inset:0;z-index:4;overflow:hidden;pointer-events:none}
.tw-gc-ssr-foil i{position:absolute;left:var(--x);top:-6%;width:var(--s);height:calc(var(--s) * .62);border-radius:1px;background:var(--c);opacity:0;transform:rotate(var(--r));box-shadow:0 0 8px rgba(255,214,130,.45)}
.tw-gc-ssr-note{position:relative;margin:3px 0 1px;padding:7px 12px 7px 12px;border-radius:4px;max-width:100%;text-align:left;color:#4b3723;transform:rotate(-.5deg);
  background:linear-gradient(180deg,#fbf0d8,#efdfbe);border:1px solid #cfb387;box-shadow:0 6px 16px rgba(0,0,0,.42),inset 0 1px 0 rgba(255,250,230,.7)}
.tw-gc-ssr-note::before{content:'';position:absolute;left:0;top:0;bottom:0;width:3px;border-radius:4px 0 0 4px;background:linear-gradient(180deg,#c47a4a,#e8b982)}
.tw-gc-ssr-note-k{display:inline-block;margin-bottom:2px;padding-bottom:1px;border-bottom:1px dashed rgba(162,87,50,.5);font-size:10px;font-weight:700;letter-spacing:.2em;color:#a25732}
.tw-gc-ssr-note-t{margin:0;padding-right:56px;font-size:12.5px;line-height:1.55;color:#4b3723;letter-spacing:.01em;font-family:"KaiTi","STKaiti","Microsoft YaHei UI",serif}
.tw-gc-ssr-note-sign{margin:3px 0 0;padding-right:48px;font-size:11px;line-height:1.4;color:#8a5a36;font-family:"KaiTi","STKaiti","Microsoft YaHei UI",serif}
.tw-gc-ssr-postmark{position:absolute;right:-14px;top:-18px;width:84px;height:84px;border-radius:50%;border:2px solid rgba(178,66,40,.82);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;color:rgba(178,66,40,.92);--sr:-13deg;transform:rotate(var(--sr));opacity:0;pointer-events:none;
  background:radial-gradient(circle,rgba(255,244,220,.94),rgba(247,230,200,.88));box-shadow:inset 0 0 0 4px rgba(178,66,40,.12),0 4px 12px rgba(0,0,0,.28);font-family:"KaiTi","STKaiti",serif}
.tw-gc-ssr-postmark::before{content:'';position:absolute;inset:5px;border-radius:50%;border:1px dashed rgba(178,66,40,.66);pointer-events:none}
.tw-gc-ssr-postmark b{font-size:13px;letter-spacing:.08em;line-height:1.2}
.tw-gc-ssr-postmark small{font-size:8.5px;letter-spacing:.16em;line-height:1.2;border-top:1px solid rgba(178,66,40,.5);padding-top:1px}
.tw-gc-ssr-newstamp{position:absolute;left:-6%;top:2%;z-index:4;width:92px;height:92px;border-radius:50%;border:3px double rgba(190,58,38,.88);display:flex;flex-direction:column;align-items:center;justify-content:center;color:#bb3e27;--sr:-14deg;transform:rotate(var(--sr));opacity:0;pointer-events:none;
  background:radial-gradient(circle,rgba(255,246,224,.94),rgba(250,229,196,.78));box-shadow:0 0 0 2px rgba(255,240,210,.4),0 6px 18px rgba(0,0,0,.35);text-shadow:0 1px 0 rgba(255,244,220,.8);font-family:"Georgia","Times New Roman",serif}
.tw-gc-ssr-newstamp b{font-size:25px;letter-spacing:.04em;line-height:1;font-weight:800}
.tw-gc-ssr-newstamp small{font-size:10px;letter-spacing:.28em;margin-top:2px;font-family:"KaiTi","STKaiti",serif}
.tw-gc-rv-lore{max-width:100%;margin-top:2px;padding:6px 12px;border-radius:4px;font-size:12px;line-height:1.55;color:#4b3723;text-align:left;position:relative;
  background:linear-gradient(180deg,#fbf0d8,#efdfbe);border:1px solid rgba(196,156,102,.76);box-shadow:0 4px 12px rgba(0,0,0,.35);font-family:"KaiTi","STKaiti","Microsoft YaHei UI",serif}
.tw-gc-rv-sr .tw-gc-rv-lore{border-color:rgba(196,166,246,.6);box-shadow:0 4px 12px rgba(0,0,0,.35),0 0 14px rgba(160,120,255,.18)}
.tw-gc-final-lore{position:relative;max-width:100%;margin:2px 0;padding:7px 12px 7px 13px;border-radius:4px;color:#4b3723;
  background:linear-gradient(180deg,rgba(250,237,210,.97),rgba(236,219,184,.95));border:1px solid rgba(214,176,118,.72);box-shadow:0 6px 18px rgba(0,0,0,.32)}
.tw-gc-final-lore::before{content:'';position:absolute;left:0;top:0;bottom:0;width:3px;border-radius:4px 0 0 4px;background:linear-gradient(180deg,#c47a4a,#e8b982)}
.tw-gc-final-lore-k{display:block;margin-bottom:1px;font-size:10px;font-weight:700;letter-spacing:.2em;color:#a25732}
.tw-gc-final-lore-t{margin:0;font-size:12.5px;line-height:1.55;color:#4b3723;font-family:"KaiTi","STKaiti","Microsoft YaHei UI",serif}
.tw-gc-final-lore-sign{display:block;margin-top:2px;font-size:11px;line-height:1.4;color:#8a5a36;font-family:"KaiTi","STKaiti","Microsoft YaHei UI",serif}
.tw-gc-sumfoot-note{flex:1 1 auto;min-width:0;max-width:46%}
.tw-gc-ssr-note,.tw-gc-rv-lore,.tw-gc-final-lore{overflow-wrap:anywhere}

@keyframes tw-gc-paper-in{0%{opacity:0;transform:translateY(28px) rotate(-2.2deg) scale(.94)}62%{opacity:1;transform:translateY(-3px) rotate(-.3deg) scale(1.006)}100%{opacity:1;transform:translateY(0) rotate(-.45deg) scale(1)}}
@keyframes tw-gc-stamp-slam{0%{opacity:0;transform:translateY(-46px) rotate(calc(var(--sr) - 16deg)) scale(1.5)}58%{opacity:1;transform:translateY(3px) rotate(var(--sr)) scale(.96)}78%{transform:translateY(-1px) rotate(var(--sr)) scale(1.03)}100%{opacity:1;transform:translateY(0) rotate(var(--sr)) scale(1)}}
@keyframes tw-gc-goldring-out{0%{opacity:.95;transform:scale(.28);border-width:3px}55%{opacity:.55}100%{opacity:0;transform:scale(1.65);border-width:1px}}
@keyframes tw-gc-foil-fall{0%{opacity:0;transform:translate3d(0,-12vh,0) rotate(0)}12%{opacity:.95}70%{opacity:.85}100%{opacity:0;transform:translate3d(var(--dx),84vh,0) rotate(calc(var(--r) + 260deg))}}

.tw-gc-ssr[data-v5-reveal-stage="burst"] .tw-gc-ssr-goldring i,
.tw-gc-ssr[data-v5-reveal-stage="world"] .tw-gc-ssr-goldring i{animation:tw-gc-goldring-out 1.35s cubic-bezier(.16,.7,.22,1) both}
.tw-gc-ssr[data-v5-reveal-stage="burst"] .tw-gc-ssr-goldring i:nth-child(2),
.tw-gc-ssr[data-v5-reveal-stage="world"] .tw-gc-ssr-goldring i:nth-child(2){animation-delay:.14s}
.tw-gc-ssr[data-v5-reveal-stage="burst"] .tw-gc-ssr-goldring i:nth-child(3),
.tw-gc-ssr[data-v5-reveal-stage="world"] .tw-gc-ssr-goldring i:nth-child(3){animation-delay:.28s}
.tw-gc-ssr[data-v5-reveal-stage="ascend"] .tw-gc-ssr-goldring i{animation:tw-gc-goldring-out 1.05s cubic-bezier(.16,.7,.22,1) both}
.tw-gc-ssr[data-v5-reveal-stage="ascend"] .tw-gc-ssr-goldring i:nth-child(2){animation-delay:.12s}
.tw-gc-ssr[data-v5-reveal-stage="ascend"] .tw-gc-ssr-goldring i:nth-child(3){animation-delay:.24s}
.tw-gc-ssr[data-v5-reveal-stage="world"] .tw-gc-ssr-foil i,
.tw-gc-ssr[data-v5-reveal-stage="identity"] .tw-gc-ssr-foil i,
.tw-gc-ssr[data-v5-reveal-stage="ascend"] .tw-gc-ssr-foil i,
.tw-gc-ssr[data-v5-reveal-stage="settle"] .tw-gc-ssr-foil i{animation:tw-gc-foil-fall 2.6s cubic-bezier(.22,.55,.35,1) both;animation-delay:var(--d)}
.tw-gc-ssr[data-v5-reveal-stage="identity"] .tw-gc-ssr-postmark,
.tw-gc-ssr[data-v5-reveal-stage="ascend"] .tw-gc-ssr-postmark,
.tw-gc-ssr[data-v5-reveal-stage="settle"] .tw-gc-ssr-postmark{opacity:1;animation:tw-gc-stamp-slam .46s cubic-bezier(.2,.9,.3,1.1) both}
.tw-gc-ssr[data-v5-reveal-stage="identity"] .tw-gc-ssr-newstamp,
.tw-gc-ssr[data-v5-reveal-stage="ascend"] .tw-gc-ssr-newstamp,
.tw-gc-ssr[data-v5-reveal-stage="settle"] .tw-gc-ssr-newstamp{opacity:1;animation:tw-gc-stamp-slam .42s .08s cubic-bezier(.2,.9,.3,1.1) both}

/* ══════════════ 9. 短提示 / 动画 / 降级 / 短屏 ══════════════ */
.tw-gc-short{position:absolute;left:50%;bottom:12px;transform:translateX(-50%);z-index:30;padding:7px 16px;border-radius:18px;background:rgba(20,14,24,.94);border:1px solid rgba(255,220,160,.45);color:#ffe6b6;font-size:12.5px;box-shadow:0 8px 24px rgba(0,0,0,.45);pointer-events:none;max-width:88%;text-align:center;line-height:1.4}

@keyframes tw-gc-twinkle{0%,100%{opacity:.55;box-shadow:0 0 10px 3px rgba(255,196,100,.35)}50%{opacity:1;box-shadow:0 0 17px 6px rgba(255,206,120,.65)}}
@keyframes tw-gc-crank-halo{0%,100%{box-shadow:0 0 14px rgba(255,200,110,.35),inset 0 0 12px rgba(255,206,120,.2)}50%{box-shadow:0 0 26px rgba(255,206,120,.7),inset 0 0 20px rgba(255,206,120,.36)}}
@keyframes tw-gc-tip-bounce{0%,100%{transform:translateY(0)}50%{transform:translateY(-3px)}}
@keyframes tw-gc-globe-pulse{0%,100%{opacity:.72;filter:brightness(.95)}50%{opacity:1;filter:brightness(1.18)}}
@keyframes tw-gc-slot-glow{0%,100%{filter:brightness(1)}50%{filter:brightness(1.25)}}
@keyframes tw-gc-roll{0%,100%{transform:translate(0,0) rotate(0)}20%{transform:translate(-2.5px,1px) rotate(-.7deg)}40%{transform:translate(2.5px,-1px) rotate(.6deg)}60%{transform:translate(-2px,-1px) rotate(-.4deg)}80%{transform:translate(2px,1px) rotate(.4deg)}}
@keyframes tw-gc-crank-spin{to{transform:rotate(360deg)}}
@keyframes tw-gc-coinfly{0%{opacity:0;transform:translate(-30px,26px) scale(.8) rotate(-30deg)}25%{opacity:1}70%{opacity:1;transform:translate(76px,-96px) scale(1.1) rotate(160deg)}100%{opacity:0;transform:translate(104px,-122px) scale(.6) rotate(260deg)}}
@keyframes tw-gc-cap-drop{0%{opacity:0;transform:translateY(-46px) scale(.68) rotate(-22deg)}62%{opacity:1;transform:translateY(5px) scale(1.07) rotate(3deg)}82%{transform:translateY(-3px) scale(.98) rotate(-1deg)}100%{opacity:1;transform:translateY(0) scale(1) rotate(0)}}
@keyframes tw-gc-card-pop{0%{opacity:0;transform:scale(.82) rotate(-2deg)}100%{opacity:1;transform:scale(1) rotate(0)}}
@keyframes tw-gc-card-in{0%{opacity:0;transform:translateY(14px) scale(.92)}100%{opacity:1;transform:translateY(0) scale(1)}}
@keyframes tw-gc-veil-in{0%{opacity:0}100%{opacity:1}}
@keyframes tw-gc-art-pop{0%{opacity:0;transform:translateY(14px) scale(.84) rotate(-3deg)}70%{opacity:1;transform:translateY(-3px) scale(1.03) rotate(1deg)}100%{opacity:1;transform:translateY(0) scale(1) rotate(0)}}
@keyframes tw-gc-ring-spin{to{transform:translate(-50%,-50%) rotate(360deg)}}
@keyframes tw-gc-star-fall{0%{opacity:0;transform:translateY(-14px) scale(.6) rotate(0)}25%{opacity:1}100%{opacity:.1;transform:translateY(26px) scale(1.1) rotate(90deg)}}
@keyframes tw-gc-shell-top{0%{opacity:0;transform:translateY(18px) rotate(0) scale(.7)}45%{opacity:1;transform:translateY(-6px) rotate(-16deg) scale(1.05)}100%{opacity:0;transform:translateY(-38px) rotate(-34deg) scale(.8)}}
@keyframes tw-gc-shell-bot{0%{opacity:0;transform:translateY(-16px) rotate(0) scale(.7)}45%{opacity:1;transform:translateY(5px) rotate(14deg) scale(1.05)}100%{opacity:0;transform:translateY(34px) rotate(30deg) scale(.8)}}
@keyframes tw-gc-rays-turn{to{transform:translate(-50%,-50%) rotate(360deg)}}
@keyframes tw-gc-ssr-rise{0%{opacity:0;transform:translateY(34px) scale(1.12) rotate(-2deg)}62%{opacity:1;transform:translateY(-4px) scale(.99) rotate(.6deg)}100%{opacity:1;transform:translateY(0) scale(1) rotate(0)}}
@keyframes tw-gc-ssr-flash{0%{opacity:0}10%{opacity:.85}36%{opacity:.5}100%{opacity:0}}
@keyframes tw-gc-seam-grow{0%{transform:translateX(-50%) scaleY(0);opacity:0}100%{transform:translateX(-50%) scaleY(.86);opacity:1}}
@keyframes tw-gc-beam-burst{0%{opacity:0;transform:translate(-50%,-50%) scaleX(.12)}35%{opacity:1;transform:translate(-50%,-50%) scaleX(1.08)}100%{opacity:.7;transform:translate(-50%,-50%) scaleX(1)}}
@keyframes tw-gc-shake{0%,100%{transform:translate(0,0)}12%{transform:translate(-3px,2px)}25%{transform:translate(3px,-2px)}38%{transform:translate(-2.5px,-2px)}50%{transform:translate(2.5px,2px)}63%{transform:translate(-2px,1.5px)}76%{transform:translate(2px,-1.5px)}88%{transform:translate(-1px,1px)}}
@keyframes tw-gc-shake-sm{0%,100%{transform:translate(0,0)}25%{transform:translate(-2px,1.5px)}50%{transform:translate(2px,-1.5px)}75%{transform:translate(-1.5px,1px)}}
@keyframes tw-gc-rays-pulse{0%{opacity:.9;transform:translate(-50%,-50%) scale(1)}45%{opacity:1;transform:translate(-50%,-50%) scale(1.06)}100%{opacity:.9;transform:translate(-50%,-50%) scale(1)}}
@keyframes tw-gc-art-ascend{0%{transform:scale(1)}40%{transform:scale(1.055)}100%{transform:scale(1)}}
@keyframes tw-gc-dust-float{0%,100%{transform:translateY(0);opacity:.5}50%{transform:translateY(-12px);opacity:1}}
@keyframes tw-gc-cloud-drift{0%,100%{transform:translateX(-14px)}50%{transform:translateX(16px)}}
@keyframes tw-gc-env-fly{0%,100%{transform:translate(0,0) rotate(var(--r,0deg))}50%{transform:translate(10px,-12px) rotate(calc(var(--r,0deg) + 6deg))}}
@keyframes tw-gc-leaf-sway{0%,100%{transform:rotate(var(--r,0deg)) translateY(0)}50%{transform:rotate(calc(var(--r,0deg) + 8deg)) translateY(-8px)}}
@keyframes tw-gc-drop-float{0%,100%{transform:rotate(-45deg) translateY(0)}50%{transform:rotate(-45deg) translateY(-10px)}}
@keyframes tw-gc-fly-blink{0%,100%{opacity:.25;transform:scale(.8)}50%{opacity:1;transform:scale(1.25)}}
@keyframes tw-gc-spiral{to{transform:rotate(385deg)}}
@keyframes tw-gc-chime-swing{0%,100%{transform:rotate(-5deg)}50%{transform:rotate(5deg)}}
@keyframes tw-gc-wave{0%,100%{transform:translateX(-8px)}50%{transform:translateX(8px)}}
@keyframes tw-gc-bubble-up{0%{opacity:0;transform:translateY(20px) scale(.7)}25%{opacity:.9}100%{opacity:0;transform:translateY(-66px) scale(1.1)}}
@keyframes tw-gc-clock{to{transform:rotate(360deg)}}
@keyframes tw-gc-gear{to{transform:rotate(-360deg)}}
@keyframes tw-gc-steam{0%,100%{opacity:.35;transform:translateY(6px) scaleX(.94)}50%{opacity:.8;transform:translateY(-14px) scaleX(1.04)}}
@keyframes tw-gc-mo-breathe{0%,100%{opacity:.3}50%{opacity:.7}}
@keyframes tw-gc-dot-bounce{0%,100%{transform:translateY(0);opacity:.5}50%{transform:translateY(-6px);opacity:1}}
@keyframes tw-gc-skip-breathe{0%,100%{box-shadow:0 4px 14px rgba(0,0,0,.4),0 0 0 0 rgba(255,214,140,0)}50%{box-shadow:0 4px 14px rgba(0,0,0,.4),0 0 0 5px rgba(255,214,140,.16)}}

/* 运行时组合类 / 状态修饰（补齐 89d 拼接出来的类名） */
.tw-gc-stage-idle .tw-gc-floor{height:31%}
.tw-gc-stage-roll .tw-gc-floor,.tw-gc-stage-tray .tw-gc-floor{bottom:0}
.tw-gc-stage-overview .tw-gc-floor{opacity:.5}
.tw-gc-coinx10{padding-right:14px}
.tw-gc-traying .tw-gc-machine-s{filter:drop-shadow(0 16px 24px rgba(0,0,0,.55)) brightness(.96)}
.tw-gc-in-reveal .tw-gc-top{background:linear-gradient(180deg,rgba(4,6,16,.5),transparent)}
.tw-gc-in-reveal .tw-gc-main{filter:blur(1px) brightness(.8)}
.tw-gc-is-muted .tw-gc-snd{color:#8f7e69}
.tw-gc-seal-new{background:radial-gradient(circle at 36% 30%,#ffe4b0,#d99a5c 56%,#a8653e 100%)}
.tw-gc-mo-neb-b{background:radial-gradient(circle,rgba(255,215,150,.34),rgba(140,100,230,.16) 45%,transparent 70%)}
.tw-gc-ssr-upg .tw-gc-ssr-rar{filter:drop-shadow(0 0 12px var(--gc-glow))}
.tw-gc-rv-upg .tw-gc-rv-card{border-color:rgba(255,226,160,.7);box-shadow:0 26px 64px rgba(0,0,0,.58),0 0 36px rgba(255,206,130,.3)}
.tw-gc-rv-r .tw-gc-rv-aura{background:radial-gradient(closest-side,rgba(255,232,190,.44),rgba(255,200,130,.12) 55%,transparent 74%)}
.tw-gc-card-r{background:linear-gradient(180deg,#fff7e7,#ecd9b6)}
.tw-gc-mini-r{background:linear-gradient(180deg,#fff8e8,#efdfc0)}
.tw-gc-idle-plaque{margin-top:2px}
.tw-gc-seal-on{opacity:1}
.tw-gc-tocab{background:linear-gradient(180deg,rgba(48,34,26,.92),rgba(24,16,14,.94));color:#ffe9c0;border-color:rgba(232,183,101,.5)}
.tw-gc-tocab:hover{background:rgba(66,45,28,.96)}
.tw-gc-sumtitle b{text-shadow:0 2px 8px rgba(0,0,0,.55)}
.tw-gc-traying .tw-gc-cap{animation:tw-gc-cap-bob 2.4s ease-in-out infinite;animation-delay:calc(var(--i) * .16s)}
.tw-gc-traying .tw-gc-cap:hover{animation:none}
@keyframes tw-gc-cap-bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-4px)}}

@media (max-height:560px){
  .tw-gc-top{height:48px;padding:7px 12px 0}
  .tw-gc-main{top:46px}
  .tw-gc-brand-main{font-size:15px}
  .tw-gc-brand{padding:4px 11px 5px 8px}
  .tw-gc-up{padding:8px 10px 7px;width:min(78%,250px)}
  .tw-gc-up-kicker{font-size:11px}
  .tw-gc-up-name{font-size:15px}
  .tw-gc-up-quip{font-size:11.5px;line-height:1.32}
  .tw-gc-up-frame{width:clamp(58px,13vh,82px);height:clamp(58px,13vh,82px)}
  .tw-gc-side{gap:6px}
  .tw-gc-coins{gap:8px}
  .tw-gc-coin{min-height:40px;padding:4px 9px 4px 5px;gap:5px}
  .tw-gc-coinlab small{font-size:11px}
  .tw-gc-coinart{width:28px;height:28px}
  .tw-gc-coin-face{width:26px;height:26px}
  .tw-gc-coin-stack{width:28px;height:28px}
  .tw-gc-coin-stack i{width:19px;height:19px}
  .tw-gc-ticket-tag{min-height:34px;padding:4px 9px 4px 17px}
  .tw-gc-idle{gap:12px;padding:0 3.4% 4px}
  .tw-gc-machine{height:clamp(236px,64vh,300px)}
  .tw-gc-steps{padding:2px 9px}
  .tw-gc-play{padding:0 2.4% 4px;gap:12px}
  .tw-gc-machine-s{height:clamp(212px,50vh,260px)}
  .tw-gc-plaque{padding:3px 11px;font-size:12px}
  .tw-gc-tray{padding:8px 9px 8px;border-radius:16px}
  .tw-gc-tray-inner{padding:8px 8px 17px;gap:17px 6px}
  .tw-gc-cap{width:62px;height:62px}
  .tw-gc-tray-one .tw-gc-cap{width:92px;height:92px}
  .tw-gc-mini{width:66px;min-height:72px}
  .tw-gc-mini-img{width:34px;height:34px}
  .tw-gc-trayacts{gap:8px;min-height:32px}
  .tw-gc-openall{min-height:32px;font-size:12px;padding:0 13px}
  .tw-gc-final-one{padding:0 4% 4px;gap:16px}
  .tw-gc-final-art{width:clamp(160px,29vh,190px);height:clamp(160px,29vh,190px)}
  .tw-gc-final-ssr .tw-gc-final-art{width:clamp(190px,31vh,210px);height:clamp(190px,31vh,210px)}
  .tw-gc-final-name{font-size:27px}
  .tw-gc-final-quip{font-size:12.5px}
  .tw-gc-final-foot{margin-top:2px}
  .tw-gc-btn{min-height:34px;font-size:12.5px;padding:0 14px}
  .tw-gc-final-ten{padding:0 1.8% 4px;gap:2px}
  .tw-gc-sumhead{min-height:24px}
  .tw-gc-sumtitle b{font-size:18px}
  .tw-gc-grid{gap:5px 6px}
  .tw-gc-card{padding:2px 3px;border-radius:9px}
  .tw-gc-best{padding-top:14px}
.tw-gc-card-art{height:clamp(44px,11.5vh,64px)}
  .tw-gc-card-name{font-size:12px}
  .tw-gc-card-sub{font-size:11px}
  .tw-gc-sumfoot{min-height:34px}
  .tw-gc-rv-card{padding:18px 26px 10px}
  .tw-gc-rv-art{width:clamp(100px,23vh,130px);height:clamp(100px,23vh,130px)}
  .tw-gc-rv-sr .tw-gc-rv-art{width:clamp(120px,26vh,150px);height:clamp(120px,26vh,150px)}
  .tw-gc-rv-name{font-size:24px}
  .tw-gc-ssr-inner{padding:48px 4% 22px;gap:18px}
  .tw-gc-ssr-artwrap{width:clamp(196px,38vh,220px);height:clamp(196px,38vh,220px)}
  .tw-gc-ssr-name{font-size:30px}
  .tw-gc-ssr-quip{font-size:12.5px}
  .tw-gc-ssr-accept{margin-top:5px;min-height:34px}
  .tw-gc-ticketcard{padding:12px 16px 8px}
  .tw-gc-trow{padding:4px 0}
  .tw-gc-tickettitle{font-size:15px;margin-bottom:3px}
  .tw-gc-ticketclose{min-height:32px;margin-top:6px}
}
@media (prefers-reduced-motion:reduce){
  .tw-gc-veil *,.tw-gc-veil *::before,.tw-gc-veil *::after{animation-duration:.001ms!important;animation-delay:0s!important;transition-duration:.001ms!important;transition-delay:0s!important}
  .tw-gc-fx{display:none!important}
  .tw-gc-ssr{animation:none!important}
}

/* ── V7 邮局上新 / 本周小报 / 新特效：短屏、窄屏与 reduced-motion 的静态降级 ── */
@media (max-height:560px){
  .tw-gc-up-lore{display:none}
  .tw-gc-posttag{min-height:36px;gap:6px;padding:3px 9px 3px 5px}
  .tw-gc-posttag-stamp{width:24px;height:27px;font-size:13px}
  .tw-gc-posttag-k{font-size:12.5px}
  .tw-gc-posttag-sub{font-size:10px}
  .tw-gc-paper{padding:12px 18px 9px}
  .tw-gc-paper-title{font-size:24px}
  .tw-gc-paper-headline{margin:5px 0 2px;font-size:18px}
  .tw-gc-paper-deck{font-size:11.5px;line-height:1.5}
  .tw-gc-paper-body{gap:12px}
  .tw-gc-paper-stamp{width:54px;height:54px;right:16px;top:10px}
  .tw-gc-paper-stamp b{font-size:13px}
  .tw-gc-paper-x{width:32px;height:32px;font-size:17px;top:6px;right:6px}
  .tw-gc-paper-item{padding:3px 6px}
  .tw-gc-paper-item-art{width:56px;height:56px}
  .tw-gc-paper-item-story{font-size:11px;line-height:1.45}
  .tw-gc-paper-item-quip{display:none}
  .tw-gc-paper-up{padding:7px 10px}
  .tw-gc-paper-up-art{width:76px;height:76px}
  .tw-gc-paper-up-name{font-size:18px}
  .tw-gc-paper-up-story{font-size:11px}
  .tw-gc-paper-note-t{font-size:10.5px}
  .tw-gc-paper-foot{margin-top:6px;padding-top:5px}
  .tw-gc-ssr-note{padding:5px 9px;margin-top:1px}
  .tw-gc-ssr-note-t{font-size:11.5px;line-height:1.45;padding-right:44px}
  .tw-gc-ssr-note-sign{font-size:10px;padding-right:40px}
  .tw-gc-ssr-postmark{width:68px;height:68px;right:-10px;top:-13px}
  .tw-gc-ssr-postmark b{font-size:11px}
  .tw-gc-ssr-newstamp{width:72px;height:72px;left:-3%;top:0}
  .tw-gc-ssr-newstamp b{font-size:19px}
  .tw-gc-ssr-newstamp small{font-size:8.5px;letter-spacing:.18em}
  .tw-gc-rv-lore{font-size:11px;line-height:1.45;padding:4px 9px}
  .tw-gc-final-lore{padding:4px 9px}
  .tw-gc-final-lore-t{font-size:11px;line-height:1.45}
  .tw-gc-final-lore-sign{font-size:10px}
  .tw-gc-sumfoot-note{max-width:36%}
}
@media (max-width:760px){
  .tw-gc-paper{padding:16px 16px 12px}
  .tw-gc-paper-masthead{padding-right:74px}
  .tw-gc-paper-stamp{width:52px;height:52px;right:16px;top:11px}
  .tw-gc-paper-stamp b{font-size:13px}
  .tw-gc-paper-body{grid-template-columns:1fr;gap:12px}
  .tw-gc-paper-up{transform:none}
  .tw-gc-paper-mast-r{flex-direction:column;align-items:flex-end;gap:2px}
}
.tw-gc-is-reduced .tw-gc-ssr-foil,.tw-gc-is-reduced .tw-gc-ssr-goldring{display:none!important}
.tw-gc-is-reduced .tw-gc-paper,.tw-gc-is-reduced .tw-gc-posttag{animation:none!important;transition:none!important}
@media (prefers-reduced-motion:reduce){
  .tw-gc-ssr-foil,.tw-gc-ssr-goldring{display:none!important}
  .tw-gc-paper,.tw-gc-posttag{animation:none!important;transition:none!important}
  .tw-gc-posttag-new::after{transform:rotate(5deg)}
}
`;
