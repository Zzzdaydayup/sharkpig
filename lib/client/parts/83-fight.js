// =====================================================================
// 打鲨猪（老七拳 / 乐恩脚）—— 本体游戏态
//
// 目标：右键菜单进入后，仍然是 DSH 页面里的同一只鲨猪。
//   · 桌宠本体继续由 84-runtime 的同一个 renderer / 同一份 atlas 绘制；
//   · 本文件只负责游戏状态机、输入、HUD 和一层 Canvas2D 特效（不是第二只猪）；
//   · 不切窗口。仅金锅四段成功后向宿主提交一次食堂奖励。
//
// 与宿主的契约（由 86-runtime-mount 调用 SPG_FIGHT_UI.create）：
//   { shadow, renderer, shadowRoot, api, atlasBase, basePose, getViewport,
//     clockNow, onExit, setPetVisual }
//   · basePose 是进入游戏那一刻的 { x, y, scale, flip }（归一化锚点）；
//   · 退出时由挂载层重新同步宿主快照，本层只负责移除自己和清掉视觉残留。
// =====================================================================

;(function (root) {
  'use strict';

  var VERSION = 'fight-ui-2';
  // 乐恩脚 BOSS =「金锅大满贯」；保留开关，关闭时入口会显示「制作中」并强制回纯揍版。
  var KICK_BOSS_ENABLED = true;
  var FXS = 0.56;
  var KICK_GRAV = 2300;
  var KICK_STEP = 1 / 120;
  var BOTTOM_LIMIT = 16;

  var stateLabels = {
    idle: '待机', walk: '游走', tel: '起手', attack: '出招', block: '格挡',
    shell: '铁壁', hurt: '受击', stagger: '破防', teleport: '瞬移',
    launched: '打飞', downed: '倒地', morph: '变身', mole: '地鼠', ko: '倒地',
  };
  var stateColors = {
    idle: '#3a4354', walk: '#2f5b8f', tel: '#8a2b1e', attack: '#8a2b1e',
    block: '#1f5f66', shell: '#6b5416', hurt: '#7a4a1e', stagger: '#4f2f7a',
    teleport: '#3b2f7a', launched: '#6b5416', downed: '#3a3f48',
    morph: '#4a4a4a', mole: '#1f6b3a', ko: '#5a1b14',
  };

  /* 这些 CSS 只在运行时 shadow root 里出现，名字全部带 fg- 前缀。 */
  var CSS = [
    '.fg-root{position:fixed;inset:0;z-index:2147482000;overflow:hidden;pointer-events:auto;background:transparent;',
    'font-family:"Microsoft YaHei","PingFang SC","Noto Sans SC",system-ui,sans-serif;font-size:13px;line-height:1.25;',
    'color:#f4f6fb;user-select:none;-webkit-user-select:none;touch-action:none;cursor:default;text-align:left}',
    '.fg-root *{box-sizing:border-box}',
    '.fg-root button:focus-visible{outline:2px solid #fff;outline-offset:2px}',
    '.fg-fx{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:1}',
    '.fg-fxdom{position:absolute;inset:0;pointer-events:none;z-index:4;overflow:hidden}',
    '.fg-hud{position:absolute;inset:0;z-index:5;pointer-events:none}',
    '.fg-panel{position:absolute;left:18px;top:18px;display:flex;flex-direction:column;gap:8px;pointer-events:none}',
    '.fg-brand{display:inline-flex;align-self:flex-start;align-items:center;padding:5px 11px;border-radius:999px;background:rgba(12,15,24,.78);border:2px solid rgba(255,255,255,.14);backdrop-filter:blur(8px);font-weight:900;letter-spacing:.18em;font-size:12px;color:#ffd76a;text-shadow:0 2px 4px rgba(0,0,0,.55)}',
    '.fg-controls{display:flex;flex-wrap:wrap;gap:6px;align-items:center;pointer-events:none}',
    '.fg-controls button{pointer-events:auto}',
    '.fg-seg{display:inline-flex;gap:2px;padding:2px;border-radius:999px;background:rgba(12,15,24,.78);border:2px solid rgba(255,255,255,.14);backdrop-filter:blur(8px)}',
    '.fg-seg button{border:0;border-radius:999px;background:transparent;color:#cfd8ea;font:inherit;font-size:12px;font-weight:800;padding:6px 10px;cursor:pointer;white-space:nowrap}',
    '.fg-seg button:disabled{opacity:.4;cursor:not-allowed}',
    '.fg-seg button.on{background:#ffd76a;color:#241a06}',
    '.fg-icon{width:34px;height:34px;border-radius:50%;border:2px solid rgba(255,255,255,.14);background:rgba(12,15,24,.78);color:#eef3ff;font:inherit;font-size:14px;font-weight:800;cursor:pointer;backdrop-filter:blur(8px)}',
    '.fg-icon:hover{background:rgba(40,48,68,.92)}',
    '.fg-icon:active{transform:translateY(1px)}',
    '.fg-icon:disabled{opacity:.35;cursor:not-allowed}',
    '.fg-exit{color:#ffb2a8}',
    '.fg-help{position:absolute;right:18px;top:18px;z-index:6;pointer-events:auto;border:2px solid rgba(255,255,255,.16);background:rgba(12,15,24,.78);color:#e9eefb;font:inherit;font-size:12px;font-weight:800;border-radius:999px;padding:7px 12px;cursor:pointer;backdrop-filter:blur(8px);display:none}',
    '.fg-root.fg-kickboss .fg-help{display:inline-flex;align-items:center;gap:4px}',
    '.fg-help:hover{background:rgba(40,48,68,.92)}',
    '.fg-help:disabled{opacity:.35;cursor:not-allowed}',
    '.fg-stats{display:flex;flex-wrap:wrap;gap:6px;pointer-events:none}',
    '.fg-chip{display:inline-flex;align-items:center;gap:6px;background:rgba(12,15,24,.76);border:2px solid rgba(255,255,255,.14);border-radius:999px;padding:6px 10px;font-size:12px;font-weight:800;color:#eef3ff;backdrop-filter:blur(8px);font-variant-numeric:tabular-nums;text-shadow:0 1px 2px rgba(0,0,0,.35)}',
    '.fg-chip small{opacity:.6;font-size:10px;margin-left:2px}',
    '.fg-chip[data-fg-hearts]{color:#ffc9bc;letter-spacing:1px}',
    '.fg-chip[data-fg-pending]{color:#ffe2a0}',
    '.fg-chip[data-fg-pending] b{color:#ffd76a;font-variant-numeric:tabular-nums}',
    '.fg-boss{position:absolute;left:50%;top:16px;transform:translateX(-50%);width:300px;padding:8px 12px;background:rgba(12,15,24,.78);border:2px solid rgba(255,255,255,.14);border-radius:16px;backdrop-filter:blur(8px);box-shadow:0 8px 24px rgba(0,0,0,.25);font-size:12px}',
    '.fg-boss-top{display:flex;align-items:center;gap:8px}',
    '.fg-boss-name{font-weight:900;font-size:14px;letter-spacing:.04em}',
    '.fg-boss-wave{font-size:11px;opacity:.55;font-weight:700}',
    '.fg-boss-tag{margin-left:auto;font-size:11px;font-weight:800;padding:2px 9px;border-radius:999px;background:#3a4354;color:#dfe8ff}',
    '.fg-root.fg-kickboss .fg-boss-tag{background:#7a5410}',
    '.fg-root.fg-kickboss .fg-bar i{background:linear-gradient(90deg,#ffd76a,#ff9a3d)}',
    '.fg-bar{position:relative;height:9px;border-radius:99px;background:rgba(255,255,255,.14);overflow:hidden;margin-top:6px}',
    '.fg-bar i{position:absolute;left:0;top:0;bottom:0;width:0;border-radius:99px;background:linear-gradient(90deg,#ff7a5a,#ff4b2b)}',
    '.fg-posture{height:6px;margin-top:4px}',
    '.fg-posture i{background:linear-gradient(90deg,#9ad7ff,#5aa8ff)}',
    '.fg-barnum{position:absolute;right:7px;top:-1px;font-size:9px;opacity:.7;font-variant-numeric:tabular-nums}',
    '.fg-hint{position:absolute;left:50%;bottom:26px;transform:translateX(-50%);max-width:min(780px,90vw);white-space:normal;text-align:center;background:rgba(12,15,24,.78);border:2px solid rgba(255,255,255,.16);color:#e9eefb;padding:9px 16px;border-radius:18px;font-size:12px;font-weight:700;line-height:1.45;backdrop-filter:blur(8px)}',
    '.fg-root.fg-kickboss .fg-hint{top:96px;bottom:auto}',
    '.fg-hint b{color:#ffd76a}',
    '.fg-power{position:fixed;z-index:9;width:168px;height:18px;border-radius:99px;background:rgba(10,12,20,.72);border:2px solid rgba(255,255,255,.3);display:none;overflow:visible;box-shadow:0 3px 10px rgba(0,0,0,.35);pointer-events:none}',
    '.fg-power > i{position:absolute;inset:0;width:0%;border-radius:99px;overflow:hidden;background:linear-gradient(90deg,#ffd76a,#ff8a3d,#e8503a)}',
    '.fg-power .fg-sweet{position:absolute;left:78%;width:14%;top:0;bottom:0;z-index:2;background:linear-gradient(rgba(255,230,150,.55),rgba(255,180,80,.35));border-left:1px solid rgba(255,246,214,.95);border-right:1px solid rgba(255,246,214,.95);box-shadow:0 0 10px rgba(255,220,140,.55) inset}',
    '.fg-power em{position:absolute;left:0;top:-4px;bottom:-4px;width:3px;margin-left:-1.5px;z-index:3;background:#fff;border-radius:2px;box-shadow:0 0 8px rgba(255,240,200,.9)}',
    '.fg-banner{position:fixed;left:50%;top:32%;transform:translate(-50%,-50%) scale(.7);z-index:12;font-family:KaiTi,STKaiti,serif;font-weight:900;font-size:74px;letter-spacing:12px;color:#ffe9b0;-webkit-text-stroke:5px #1b1b1b;paint-order:stroke fill;opacity:0;pointer-events:none;white-space:nowrap;text-shadow:0 10px 30px rgba(255,120,40,.5)}',
    // 金锅模式只给大字横幅加暗底，不铺整屏背景：猪是宿主 renderer 画在游戏层下面的，整屏铺底会把它盖没。
    '.fg-root.fg-kickboss .fg-banner{padding:2px 28px 8px;background:rgba(8,13,24,.78);border:2px solid rgba(255,255,255,.16);border-radius:28px;backdrop-filter:blur(8px);box-shadow:0 14px 40px rgba(0,0,0,.35)}',
    '.fg-banner.on{animation:fgBannerIn .9s ease-out both}',
    '@keyframes fgBannerIn{0%{opacity:0;transform:translate(-50%,-50%) scale(.55)}18%{opacity:1;transform:translate(-50%,-50%) scale(1.08)}30%{transform:translate(-50%,-50%) scale(1)}70%{opacity:1}100%{opacity:0;transform:translate(-50%,-50%) scale(1.04)}}',
    '.fg-combo{position:fixed;z-index:9;pointer-events:none;display:none;text-align:center;transform:translate(-50%,-50%);left:0;top:0}',
    '.fg-combo b{display:block;font-family:KaiTi,STKaiti,"Kaiti SC",serif;font-weight:900;font-size:60px;line-height:.9;color:#fff;-webkit-text-stroke:3px #1b1b1b;paint-order:stroke fill;text-shadow:0 6px 0 rgba(0,0,0,.25)}',
    '.fg-combo small{display:block;font-weight:900;font-size:15px;letter-spacing:3px;color:#ffd76a;-webkit-text-stroke:1px #1b1b1b}',
    '.fg-flash{position:absolute;inset:0;pointer-events:none;z-index:8;opacity:0;background:radial-gradient(circle at 50% 45%,rgba(232,80,58,0) 35%,rgba(232,80,58,.55) 100%);transition:opacity .12s}',
    '.fg-dmg{position:absolute;font-family:KaiTi,STKaiti,"Kaiti SC",serif;font-weight:900;font-size:34px;color:#fff;-webkit-text-stroke:3px #1b1b1b;paint-order:stroke fill;text-shadow:0 3px 0 rgba(0,0,0,.35),0 0 12px rgba(0,0,0,.45);transform:translate(-50%,-50%);will-change:transform,opacity;white-space:nowrap;pointer-events:none}',
    '.fg-comic{position:absolute;font-weight:900;font-size:56px;letter-spacing:1px;color:#ffd76a;-webkit-text-stroke:4px #1b1b1b;paint-order:stroke fill;text-shadow:0 8px 0 rgba(0,0,0,.28);transform:translate(-50%,-50%);will-change:transform,opacity;white-space:nowrap;pointer-events:none}',
    '.fg-result{position:absolute;inset:0;z-index:20;display:none;place-items:center;background:rgba(6,8,14,.62);backdrop-filter:blur(6px);pointer-events:auto}',
    '.fg-result.on{display:grid}',
    '.fg-card{width:min(380px,92vw);max-height:92vh;overflow:auto;background:#f8f1e2;border:4px solid #171a21;border-radius:22px;box-shadow:0 30px 80px rgba(0,0,0,.6);padding:22px 24px 18px;color:#2a2114;animation:fgCardIn .28s cubic-bezier(.2,1.4,.4,1) both;text-align:center}',
    '@keyframes fgCardIn{from{transform:translateY(18px) scale(.94);opacity:0}to{transform:none;opacity:1}}',
    '.fg-rank{font-weight:900;font-size:84px;line-height:.8;letter-spacing:-4px;-webkit-text-stroke:2px #2a2114;color:#e8503a}',
    '.fg-rank.s{color:#e8a21c}.fg-rank.a{color:#e8503a}.fg-rank.b{color:#3f6fd8}.fg-rank.c{color:#8a7f6d}',
    '.fg-rank.lose{font-size:52px;color:#8a7f6d;letter-spacing:0}',
    '.fg-rtitle{font-weight:900;font-size:18px;margin-top:10px}',
    '.fg-record{display:none;margin-top:6px;font-size:11px;font-weight:800;color:#b97912;letter-spacing:.12em}',
    '.fg-record.on{display:block}',
    '.fg-score{display:flex;justify-content:space-between;gap:12px;font-size:14px;font-weight:700;color:#4b3d28;margin-top:10px}',
    '.fg-score b{color:#2a2114;font-variant-numeric:tabular-nums}',
    '.fg-rbtns{display:flex;gap:8px;margin-top:16px}',
    '.fg-rbtns button{flex:1;font:inherit;font-weight:900;font-size:13px;cursor:pointer;border-radius:12px;padding:11px 6px;border:3px solid #171a21;background:#fff;color:#2a2114}',
    '.fg-rbtns .fg-primary{background:#ffd76a}',
    '.fg-rbtns button:active{transform:translateY(2px)}',
    // 金锅大满贯开场/帮助卡：第一次进乐恩脚 BOSS 时暂停，先说清“怎么踢、没进怎么办、怎么赢”。
    '.fg-intro{position:absolute;inset:0;z-index:19;display:none;place-items:center;background:rgba(6,8,14,.66);backdrop-filter:blur(6px);pointer-events:auto}',
    '.fg-intro.on{display:grid}',
    '.fg-intro-card{width:min(590px,92vw);max-height:92vh;overflow:auto;background:#f8f1e2;border:4px solid #171a21;border-radius:22px;box-shadow:0 30px 80px rgba(0,0,0,.6);padding:22px 26px 20px;color:#2a2114;text-align:left;animation:fgCardIn .28s cubic-bezier(.2,1.4,.4,1) both}',
    '.fg-intro-kicker{font-size:11px;font-weight:900;letter-spacing:.16em;color:#b97912}',
    '.fg-intro-title{font-size:30px;font-weight:900;letter-spacing:.02em;line-height:1.12;margin-top:2px;color:#171a21}',
    '.fg-intro-title span{font-size:17px;color:#7a6648;font-weight:800;margin-left:8px}',
    '.fg-intro-flow{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:14px 0 13px}',
    '.fg-intro-flow b{background:#2a2114;color:#ffe9b0;font-size:13px;font-weight:900;padding:6px 12px;border-radius:999px}',
    '.fg-intro-flow i{font-style:normal;font-weight:900;color:#b97912}',
    '.fg-intro-steps{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:11px;counter-reset:fgstep}',
    '.fg-intro-steps li{position:relative;padding-left:42px;font-size:14px;line-height:1.55;font-weight:600;color:#3f3322}',
    '.fg-intro-steps li::before{counter-increment:fgstep;content:counter(fgstep);position:absolute;left:0;top:0;width:28px;height:28px;border-radius:50%;background:#ffd76a;border:2px solid #171a21;font-weight:900;color:#241a06;display:flex;align-items:center;justify-content:center;font-size:14px}',
    '.fg-intro-steps li > b{display:block;color:#171a21;font-size:15px;font-weight:900;margin-bottom:1px}',
    '.fg-intro-steps li > span{display:block;font-weight:600;color:#5b4a32;font-size:13px}',
    '.fg-intro-steps .fg-good{color:#1f7a43;font-weight:900}',
    '.fg-intro-tip{margin-top:14px;padding-top:10px;border-top:2px dashed rgba(42,33,20,.18);font-size:12px;line-height:1.55;color:#6b5b44;font-weight:600}',
    '.fg-intro-tip b{color:#2a2114}',
    '.fg-intro-go{display:block;width:100%;margin-top:16px;border:3px solid #171a21;border-radius:14px;background:#ffd76a;color:#241a06;font:inherit;font-size:17px;font-weight:900;padding:12px;cursor:pointer;box-shadow:0 5px 0 #c99d36}',
    '.fg-intro-go:active{transform:translateY(2px);box-shadow:0 3px 0 #c99d36}',
    // —— 金锅大满贯 v2：一锅到底（切配 → 打料 → 掌火 → 上菜）——
    '.fg-root.fg-feast .fg-hud,.fg-root.fg-feast .fg-result,.fg-root.fg-feast .fg-intro{display:none!important}',
    '.fg-feast-ui{display:none;position:absolute;inset:0;z-index:7;pointer-events:none;color:#f4f6fb}',
    '.fg-root.fg-feast .fg-feast-ui{display:block}',
    '.fg-feast-top{position:absolute;left:16px;right:16px;top:12px;display:flex;align-items:center;gap:10px;flex-wrap:wrap;pointer-events:none}',
    '.fg-feast-brand{display:inline-flex;align-items:center;padding:6px 12px;border-radius:999px;background:rgba(12,15,24,.8);border:2px solid rgba(255,255,255,.14);backdrop-filter:blur(8px);font-weight:900;letter-spacing:.08em;font-size:12px;color:#ffd76a;white-space:nowrap}',
    '.fg-feast-steps{display:flex;gap:5px;flex-wrap:wrap;justify-content:center;flex:1;min-width:290px;pointer-events:none}',
    '.fg-feast-step{display:inline-flex;align-items:center;gap:4px;padding:6px 10px;border-radius:999px;background:rgba(12,15,24,.76);border:2px solid rgba(255,255,255,.14);font-size:12px;font-weight:800;color:#cfd8ea;backdrop-filter:blur(8px);white-space:nowrap;transition:background .16s,color .16s}',
    '.fg-feast-step.on{background:#ffd76a;color:#241a06;border-color:#ffd76a}',
    '.fg-feast-step.done{background:rgba(31,103,62,.9);color:#d9ffe4;border-color:rgba(168,255,190,.38)}',
    '.fg-feast-step.fail{background:rgba(125,35,28,.92);color:#ffd9d4;border-color:rgba(255,150,140,.45)}',
    '.fg-feast-total{display:inline-flex;align-items:center;gap:5px;background:rgba(12,15,24,.8);border:2px solid rgba(255,255,255,.14);border-radius:999px;padding:5px 12px;font-size:11px;font-weight:800;color:#cfd8ea;backdrop-filter:blur(8px);white-space:nowrap}',
    '.fg-feast-total b{font-size:17px;color:#ffd76a;font-variant-numeric:tabular-nums}',
    '.fg-feast-actions{display:flex;gap:6px;margin-left:auto}',
    '.fg-feast-actions button{border:2px solid rgba(255,255,255,.16);background:rgba(12,15,24,.8);color:#e9eefb;font:inherit;font-size:12px;font-weight:800;border-radius:999px;padding:7px 12px;cursor:pointer;backdrop-filter:blur(8px);pointer-events:auto}',
    '.fg-feast-actions button[data-fg-act="feast-exit"]{color:#ffb2a8;padding:7px 11px}',
    '.fg-feast-hint{position:absolute;left:50%;top:62px;transform:translateX(-50%);max-width:min(900px,94vw);padding:8px 16px;background:rgba(12,15,24,.82);border:2px solid rgba(255,255,255,.14);border-radius:18px;backdrop-filter:blur(8px);font-size:13px;font-weight:700;line-height:1.5;text-align:center;pointer-events:none;box-shadow:0 8px 24px rgba(0,0,0,.25)}',
    '.fg-feast-hint b{color:#ffd76a}',
    '.fg-feast-progress{position:absolute;right:16px;top:62px;padding:6px 11px;border-radius:999px;background:rgba(12,15,24,.82);border:2px solid rgba(255,255,255,.14);font-size:12px;font-weight:800;color:#ffe2a0;backdrop-filter:blur(8px);white-space:nowrap;pointer-events:none}',
    '.fg-feast-banner{position:absolute;left:50%;top:25%;transform:translate(-50%,-50%);z-index:8;padding:10px 30px 12px;border-radius:26px;background:rgba(8,13,24,.84);border:2px solid rgba(255,255,255,.16);box-shadow:0 14px 40px rgba(0,0,0,.35);font-family:KaiTi,STKaiti,"Kaiti SC",serif;font-weight:900;font-size:44px;letter-spacing:5px;line-height:1.25;color:#ffe9b0;text-align:center;white-space:pre-line;opacity:0;pointer-events:none}',
    '.fg-feast-banner.on{animation:fgBannerIn .9s ease-out both}',
    '.fg-feast-overlay{position:absolute;inset:0;z-index:9;display:none;place-items:center;background:rgba(6,8,14,.58);backdrop-filter:blur(6px);pointer-events:auto}',
    '.fg-feast-overlay.on{display:grid}',
    '.fg-feast-card{width:min(580px,92vw);max-height:92vh;overflow:auto;background:#f8f1e2;border:4px solid #171a21;border-radius:22px;box-shadow:0 30px 80px rgba(0,0,0,.6);padding:22px 26px 20px;color:#2a2114;text-align:left;animation:fgCardIn .28s cubic-bezier(.2,1.4,.4,1) both}',
    '.fg-feast-kicker{font-size:11px;font-weight:900;letter-spacing:.16em;color:#b97912}',
    '.fg-feast-title{font-size:29px;font-weight:900;letter-spacing:.02em;line-height:1.15;margin-top:2px;color:#171a21}',
    '.fg-feast-title small{font-size:16px;color:#7a6648;font-weight:800;margin-left:8px}',
    '.fg-feast-steps-list{list-style:none;margin:14px 0 0;padding:0;display:flex;flex-direction:column;gap:10px}',
    '.fg-feast-steps-list li{position:relative;padding-left:10px;font-size:13px;line-height:1.6;font-weight:600;color:#4b3d28;border-left:3px solid #ffd76a;padding-left:12px}',
    '.fg-feast-steps-list li > b{display:block;color:#171a21;font-size:14px;font-weight:900;margin-bottom:1px}',
    '.fg-feast-steps-list li b{font-weight:900;color:#171a21}',
    '.fg-feast-note{margin-top:14px;padding-top:10px;border-top:2px dashed rgba(42,33,20,.18);font-size:12px;line-height:1.6;color:#6b5b44;font-weight:600}',
    '.fg-feast-row{display:flex;justify-content:space-between;align-items:center;gap:16px;padding:9px 0;border-bottom:1px dashed rgba(42,33,20,.18);font-size:14px;font-weight:800;color:#3f3322}',
    '.fg-feast-row>span{font-weight:700;color:#6b5b44}',
    '.fg-feast-row b{font-size:19px;color:#171a21;font-variant-numeric:tabular-nums}',
    '.fg-feast-row.total{border-bottom:0;padding-top:12px;font-size:17px}',
    '.fg-feast-row.total b{font-size:26px;color:#a1650c}',
    '.fg-feast-reward{margin-top:12px;padding:12px 14px;border-radius:14px;background:#1b2638;color:#e8eefb;font-size:13px;line-height:1.65;font-weight:600}',
    '.fg-feast-reward b{color:#ffd76a}',
    '.fg-feast-reward .ok{color:#b8ffb6}',
    '.fg-feast-reward .warn{color:#ffd0a0}',
    '.fg-feast-reward button{pointer-events:auto;margin-left:6px;border:2px solid #171a21;background:#ffd76a;color:#241a06;font:inherit;font-size:12px;font-weight:900;border-radius:8px;padding:5px 9px;cursor:pointer}',
    '.fg-feast-result .fg-rbtns{margin-top:16px}',
    `
    .fg-arena{position:absolute;inset:0;pointer-events:none;overflow:hidden;color:#ffdc85;backdrop-filter:blur(10px);
      background:radial-gradient(ellipse 60% 55% at 50% 65%,#ffeda8a8,transparent),linear-gradient(#493568e8,#e76969ce 46%,#ffb561ed 72%,#423165c7)}
    .fg-arena[data-game=kick]{color:#8af4ff;background:linear-gradient(#4b56c3e0,#4daff4bf 44%,#abf1efda 70%,#3970b9d6)}
    .fg-arena[data-game=kick] .fg-night,.fg-arena[data-game=fist] .fg-air{display:none}
    .fg-root{--ink:#191934;--paper:#fff7df;--accent:#ffce43;--highlight:#ff674b;font-family:"Microsoft YaHei UI","PingFang SC",sans-serif}
    .fg-root[data-game=kick]:not(.fg-feast){--accent:#7ff3f1;--highlight:#239dea}
    .fg-panel,.fg-boss,.fg-hint,.fg-feast-top,.fg-feast-hint,.fg-feast-progress{
      background:#252440;border:3px solid var(--ink);box-shadow:0 4px 0 var(--ink),inset 0 2px #ffffff24,0 10px 18px #25143130;
      border-radius:16px;backdrop-filter:none;color:#fff9eb}
    .fg-panel{top:16px;left:18px;padding:8px 11px;gap:6px}
    .fg-panel .fg-brand{display:none}
    .fg-seg,.fg-icon{border-radius:11px;border:2px solid #484462;background:var(--ink);backdrop-filter:none}
    .fg-seg button{font-size:13px;border-radius:7px;padding:7px 13px;color:#dddaf2}
    .fg-seg button.on{background:var(--accent);box-shadow:inset 0 -3px #27153122}
    .fg-seg button:not(.on):hover,.fg-feast-actions button:hover,.fg-icon:hover{background:#504a74;color:white}
    .fg-icon{width:36px;height:36px}
    .fg-panel .fg-chip{padding:0 8px;border:0;border-radius:0;background:transparent;backdrop-filter:none;font-size:14px;line-height:21px}
    .fg-chip[data-fg-hearts]{color:#ff7468;font-size:19px;letter-spacing:3px}
    [data-fg-score]{font-size:18px;color:var(--accent);font-style:italic}
    .fg-chip small,.fg-boss-wave{color:#c0bdda;opacity:1;font-size:11px}
    .fg-boss{left:auto;right:18px;transform:none;padding:10px 15px;top:16px;width:clamp(275px,30vw,384px)}
    .fg-boss-tag{padding:2px 11px;border:1px solid #ffffff30;color:white}
    .fg-bar{height:11px;margin-top:5px;box-shadow:0 0 0 2px #16152f;background:#17162e}
    .fg-bar i{background:repeating-linear-gradient(110deg,transparent 0 21px,#20213d66 21px 24px),linear-gradient(#ffffff30,transparent),var(--highlight);transition:width .13s ease-out}
    .fg-barnum{color:white;font-size:10px;top:-2px;opacity:1;text-shadow:0 1px 2px #111}
    .fg-posture{height:6px}
    .fg-posture i{background:linear-gradient(90deg,#61a3ff,#69e4f6);transition:none}
    .fg-skill{display:flex;align-items:center;gap:7px;margin-top:6px;color:#efedf9;font-weight:800;font-size:12px}
    .fg-stars{letter-spacing:2px;font-size:17px;line-height:18px;color:#ffce58;text-shadow:0 1px 0 #a25300}
    .fg-skill.ready{color:#ffda65;text-shadow:0 0 12px #ffbe4888}
    .fg-skill.ready .fg-stars{filter:drop-shadow(0 0 4px #ffbf5388)}
    .fg-hint{width:max-content;bottom:21px;padding:9px 22px;font-size:14px}
    .fg-hint b{color:var(--accent)}
    .fg-hint:before,.fg-hint:after{content:"";display:inline-block;width:7px;height:7px;background:var(--accent);transform:rotate(45deg);margin:0 14px 2px 0}
    .fg-hint:after{margin:0 0 2px 14px}
    .fg-combo{left:50%;top:65px;transform:translate(-50%,-50%) rotate(-7deg) skew(-6deg)}
    .fg-combo b{color:#fff4cc;font:1000 58px/.86 Impact,"Arial Black",sans-serif;-webkit-text-stroke:7px var(--ink);text-shadow:2px 5px 0 #ff654b,3px 8px 0 var(--ink)}
    .fg-combo small{display:block;color:#ffdc62;font:1000 16px/1 Impact,sans-serif;background:var(--ink);padding:4px 14px;margin-top:6px;-webkit-text-stroke:0;letter-spacing:2px;border-radius:5px}
    .fg-combo i{display:block;height:4px;transform-origin:left;background:#ffcd57}
    .fg-banner,.fg-feast-banner{top:24%;font:1000 italic clamp(25px,3.7vw,52px)/1.12 "Microsoft YaHei UI",sans-serif;letter-spacing:2px;
      color:#ffdc5c;-webkit-text-stroke:7px var(--ink);paint-order:stroke fill;text-shadow:2px 5px #202040}
    .fg-feast-banner{background:none;box-shadow:none;border:none;backdrop-filter:none;top:35%}
    .fg-comic{font-size:clamp(21px,2.6vw,38px);text-shadow:1px 4px var(--ink);-webkit-text-stroke:5px var(--ink)}
    .fg-dmg{font-family:Impact,"Microsoft YaHei",sans-serif;font-style:italic;-webkit-text-stroke:5px var(--ink);text-shadow:2px 3px var(--ink)}
    .fg-power{height:16px;background:var(--ink);border:3px solid var(--ink)}
    .fg-power .fg-sweet{background:#ffbc27c9;border-color:#fff6b1}
    .fg-power em{background:#fff;border:2px solid var(--ink);width:7px;margin-left:-3px;border-radius:5px;top:-6px;bottom:-6px}
    .fg-recap{font-weight:800;font-size:14px;margin:6px 0 15px;color:#5e526a}
    .fg-card,.fg-feast-card{border:4px solid var(--ink);border-radius:24px;box-shadow:0 8px var(--ink),0 20px 64px #150e3e50;background:
      radial-gradient(#ebb57c42 1.4px,transparent 1.6px) 0 0/9px 9px,linear-gradient(#fffdf4,#fff0cd);color:var(--ink)}
    .fg-card{padding:27px 24px 22px;width:min(395px,94vw)}
    .fg-rank{margin:0 auto 15px;transform:rotate(-8deg);font:1000 italic 94px/.88 Impact,"Arial Black",sans-serif;-webkit-text-stroke:8px var(--ink);paint-order:stroke fill;text-shadow:2px 5px var(--ink),4px 9px #ffb448}
    .fg-rank.s{color:#ffda47}.fg-rank.a{color:#ff794b}.fg-rank.b{color:#6eecec}
    .fg-rtitle,.fg-feast-title{font-size:26px;font-weight:1000}
    .fg-record{font-size:13px;margin:0 auto 10px;color:#a83a13}
    .fg-score,.fg-feast-row{margin:0;padding:6px 0;color:#413349;border-bottom:2px dashed #d9bf9a}
    .fg-score b{font:italic 22px/1 Impact,sans-serif}
    .fg-rbtns button,.fg-intro-go{box-shadow:0 3px var(--ink);border-color:var(--ink)}
    .fg-rbtns button:hover,.fg-intro-go:hover{background:#fff0a5;transform:translateY(-1px)}
    .fg-rbtns .fg-primary{background:var(--accent)}
    .fg-feast-top{top:14px;padding:7px 11px;max-width:1080px;margin:auto;gap:7px}
    .fg-feast-top>*:not(.fg-feast-steps),.fg-feast-step,.fg-feast-actions button{backdrop-filter:none}
    .fg-feast-brand,.fg-feast-total{border:none;background:none;padding:4px 7px}
    .fg-feast-steps{min-width:248px}
    .fg-feast-step{border-radius:9px;background:#17172e;padding:6px 12px}
    .fg-feast-step.done{background:#284b52;color:#94ffcd;border-color:#519779}
    .fg-feast-actions button{background:#383758;border-radius:10px}
    .fg-feast-hint,.fg-feast-progress{top:82px;box-shadow:0 3px var(--ink);padding:7px 14px;border-width:2px;border-radius:12px;font-size:13px}
    .fg-feast-progress{right:max(16px,calc(50% - 540px));color:#fff0a8}
    .fg-feast-reward{background:#272644}
    .fg-feast-card{overscroll-behavior:contain}
    @media(max-width:1000px){.fg-panel{transform:scale(.86);transform-origin:0 0}.fg-boss{width:264px}.fg-combo{left:55%}
      .fg-feast-top{gap:4px}.fg-feast-brand{font-size:11px}.fg-feast-step{padding:5px 8px}
      .fg-feast-hint{left:16px;transform:none;width:max-content;max-width:calc(100% - 242px);text-align:left}}
    @media(max-width:790px){.fg-panel{transform:scale(.72);left:9px}.fg-boss{width:241px;right:9px;font-size:11px;padding:6px 8px}
      .fg-combo{top:127px;left:50%}.fg-combo b{font-size:36px}.fg-combo small{font-size:12px}
      .fg-feast-brand{display:none}.fg-feast-step{padding:4px 6px}.fg-feast-steps{min-width:210px}.fg-feast-actions button{padding:6px 8px}}
    @media(max-width:590px){.fg-boss{top:89px;transform:scale(.83);transform-origin:100% 0}.fg-hint{font-size:12px;padding:7px 11px}
      .fg-feast-steps{order:3;flex-basis:100%}.fg-feast-top{top:6px;left:6px;right:6px;padding:4px 6px}
      .fg-feast-hint,.fg-feast-progress{top:88px;padding:5px 8px;font-size:11px;max-width:57%;left:6px}
      .fg-feast-progress{left:auto;right:6px;max-width:40%;white-space:normal}}
    @media(max-height:590px){.fg-feast-overlay .fg-feast-card{max-height:95vh;overflow:auto;padding:13px 18px}.fg-hint{bottom:10px}
      .fg-feast-row{padding:4px 0}.fg-feast-reward{padding:7px 12px;line-height:1.42}.fg-feast-title{font-size:22px}}
    @media(prefers-reduced-motion:reduce){.fg-root *{animation-duration:1ms!important;transition:none!important}.fg-banner.on,.fg-feast-banner.on{animation:none;opacity:0}}
    `,
  ].join('');

  // 只在拳击与穿环时装饰同一个桌面。景物在宠物画布下，界面与特效在画布上。
  function arenaArt() {
    var hills = '', towers = '', lights = '', rays = '', stars = '';
    for (var i = 0; i < 44; i++) {
      var x = i * 30, y = Math.floor(502 - h1(i) * 125 + 66 * Math.sin(i / 14));
      towers += '<path d="M' + x + ' 608V' + y + 'h28V608Z"/>';
      if (i % 4 === 0) towers += '<path d="M' + (x+7) + ' ' + y + 'v-22h2v22Z"/>';
      for (var w = 0; w < 6; w++) {
        if (h1(i*6+w) < .48) continue;
        lights += '<rect x="' + (x+5+11*(w%2)) + '" y="' + (y+10+13*Math.floor(w/2)) + '" width="6" height="5" rx="1"/>';
      }
      var sx = Math.round(h1(i+12)*1280), sy = Math.round(105+h1(i+108)*285);
      stars += '<path transform="translate('+sx+' '+sy+') scale('+(i%6===0?1:.35)+')" d="M0 -8Q1 -1 6 0Q1 1 0 8Q-1 1 -6 0Q-1 -1 0 -8" fill="white" opacity=".74"/>';
      var angle = i * 360 / 44;
      rays += '<path transform="translate(640 408) rotate('+angle+')" d="M-22 -820L0 -'+(365+Math.round(h1(i+3)*260))+'L12 -820Z"/>';
    }
    for (var n=0;n<3;n++) hills += '<path transform="translate(0 '+n*18+')" d="M0 500Q100 434 252 492T600 521T886 498T1280 468V610H0Z" opacity=".16"/>';
    return `<svg viewBox="0 0 1280 800" width="100%" height="100%" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <pattern id="fg-grid" width="11" height="11" patternUnits="userSpaceOnUse" patternTransform="rotate(20)"><circle cx="3" cy="3" r="2.2" fill="#231d4e" opacity=".23"/></pattern>
        <pattern id="fg-lamp" width="21" height="15" patternUnits="userSpaceOnUse"><rect x="3" y="2" width="14" height="10" rx="4" fill="#fffced"/></pattern>
        <linearGradient id="fg-base" x2="0" y2="1"><stop stop-color="#201c45"/><stop offset="1" stop-color="#151331" stop-opacity=".62"/></linearGradient>
        <linearGradient id="fg-flood" x2="0" y2="1"><stop stop-color="white" stop-opacity=".48"/><stop offset="1" stop-color="white" stop-opacity="0"/></linearGradient>
        <g id="fg-bank"><rect x="-66" y="-21" width="132" height="42" rx="8" fill="#272443"/><rect x="-63" y="-17" width="126" height="33" fill="url(#fg-lamp)"/></g>
        <g id="fg-post"><path d="M-7 0V-220H7V0" fill="#342b54"/><rect x="-20" y="-206" width="40" height="212" rx="14" stroke="#1d2040" stroke-width="5" fill="currentColor"/><path d="M-11 -190V-22" stroke="#fff" stroke-opacity=".42" stroke-width="4"/></g>
        <g id="fg-cloud" fill="#fff" opacity=".68"><path d="M0 0q4 -17 34 -16c12 -44 73 -63 99 -12q39 -12 54 13q36 0 40 15Z"/><rect x="26" y="10" width="104" height="5" rx="3"/><rect x="145" y="10" width="31" height="5" rx="3"/></g>
      </defs>
      <g fill="white" opacity=".23">${rays}</g><path d="M0 0H1280L1210 94H60ZM0 150L105 460H0ZM1280 178V510H1200Z" fill="url(#fg-grid)"/>
      ${stars}
      <g class="fg-night">
        <g fill="#473572">${hills}</g>
        <path d="M125 160L118 600H790L210 130ZM1155 160L1162 600H490L1070 130Z" fill="url(#fg-flood)"/>
        <use href="#fg-bank" transform="translate(160 148) rotate(-20)"/><use href="#fg-bank" transform="translate(1120 148) rotate(20)"/>
      </g>
      <g class="fg-air"><use href="#fg-cloud" transform="translate(76 268)"/><use href="#fg-cloud" transform="translate(915 345) scale(.84)"/><use href="#fg-cloud" transform="translate(700 173) scale(.45)"/><g fill="#5f86bc">${hills}</g></g>
      <g fill="#29254f" opacity=".56">${towers}</g><g fill="#fff2ac" opacity=".78">${lights}</g>
      <path d="M0 588H1280V800H0Z" fill="url(#fg-base)"/>
      <g stroke="#b5a9ed" stroke-width="2" opacity=".27"><path d="M0 614H1280M0 656H1280M0 721H1280M420 588L0 786M545 588L370 800M735 588L910 800M860 588L1280 786"/></g>
      <g class="fg-night">
        <g fill="none" stroke="#261f42" stroke-width="14"><path d="M0 448L78 420Q640 478 1202 420L1280 448M0 511L78 483Q640 541 1202 483L1280 511M0 570L78 542Q640 600 1202 542L1280 570"/></g>
        <g fill="none" stroke-width="7"><path d="M0 448L78 420Q640 478 1202 420L1280 448" stroke="#fc5851"/><path d="M0 511L78 483Q640 541 1202 483L1280 511" stroke="#fff6dd"/><path d="M0 570L78 542Q640 600 1202 542L1280 570" stroke="#7188f8"/></g>
        <use href="#fg-post" transform="translate(78 608)" color="#fc5851"/><use href="#fg-post" transform="translate(1202 608)" color="#7188f8"/>
      </g>
      <g class="fg-air"><path d="M0 592H1280" stroke="#82f3ed" stroke-width="8" stroke-dasharray="44 12"/></g>
      <ellipse cx="640" cy="666" rx="304" ry="43" fill="none" stroke="currentColor" stroke-width="4" opacity=".36"/>
      <g fill="currentColor" opacity=".58"><path d="M595 684Q621 670 610 640Q662 646 674 677L713 678Q676 689 595 684"/><path d="M552 677Q598 668 703 680Q629 676 552 677"/></g>
    </svg>`;
  }

  var MARKUP = [
    '<canvas class="fg-fx"></canvas>',
    '<div class="fg-fxdom" data-fg-fxdom></div>',
    '<div class="fg-hud">',
    '  <div class="fg-panel">',
    '    <div class="fg-brand">打 鲨 猪</div>',
    '    <div class="fg-controls">',
    '      <div class="fg-seg" data-fg-seg="mode">',
    '        <button type="button" data-fg-act="mode" data-fg-value="fist">🥊 老七拳</button>',
    '        <button type="button" data-fg-act="mode" data-fg-value="kick">🦵 乐恩脚</button>',
    '      </div>',
    '      <div class="fg-seg" data-fg-seg="variant">',
    '        <button type="button" data-fg-act="variant" data-fg-value="pure">纯揍版</button>',
    '        <button type="button" data-fg-act="variant" data-fg-value="boss">BOSS版</button>',
    '      </div>',
    '      <button type="button" class="fg-icon" data-fg-act="sound" title="音效" aria-label="音效开关">🔊</button>',
    '      <button type="button" class="fg-icon fg-exit" data-fg-act="exit" title="退出游戏" aria-label="退出游戏">✕</button>',
    '    </div>',
    '    <div class="fg-stats">',
    '      <span class="fg-chip" data-fg-hearts></span>',
    '      <span class="fg-chip" data-fg-wave></span>',
    '      <span class="fg-chip" data-fg-pending title="本脚飞行的踢技分：进锅才结算，没进就作废"></span>',
    '      <span class="fg-chip"><span data-fg-score>0</span><small>分</small></span>',
    '      <span class="fg-chip">🏆 <span data-fg-best>0</span></span>',
    '    </div>',
    '  </div>',
    '  <div class="fg-boss">',
    '    <div class="fg-boss-top">',
    '      <span class="fg-boss-name">鲨猪</span>',
    '      <span class="fg-boss-wave" data-fg-bosswave></span>',
    '      <span class="fg-boss-tag" data-fg-bosstag>待机</span>',
    '    </div>',
    '    <div class="fg-bar"><i data-fg-bossbar></i><span class="fg-barnum" data-fg-bossnum></span></div>',
    '    <div class="fg-bar fg-posture" data-fg-posture><i data-fg-posturebar></i></div>',
    '    <div class="fg-skill"><span class="fg-stars" data-fg-stars></span><span data-fg-skill></span></div>',
    '  </div>',
    '  <button type="button" class="fg-help" data-fg-act="howto" title="怎么玩（暂停本局）" aria-label="怎么玩">? 怎么玩</button>',
    '  <div class="fg-hint" data-fg-hint></div>',
    '  <div class="fg-power" data-fg-power><i data-fg-powerbar></i><span class="fg-sweet"></span><em data-fg-powerneedle></em></div>',
    '  <div class="fg-banner" data-fg-banner></div>',
    '  <div class="fg-combo" data-fg-combo><b data-fg-combonum>0</b><small>COMBO</small><i></i></div>',
    '</div>',
    '<div class="fg-result" data-fg-result>',
    '  <div class="fg-card">',
    '    <div class="fg-rank" data-fg-rank>C</div>',
    '    <div class="fg-rtitle" data-fg-title></div>',
    '    <div class="fg-recap" data-fg-recap></div>',
    '    <div class="fg-record" data-fg-record>新纪录</div>',
    '    <div class="fg-score"><span>本局得分</span><b data-fg-rscore>0</b></div>',
    '    <div class="fg-score"><span>历史最高</span><b data-fg-rbest>0</b></div>',
    '    <div class="fg-rbtns">',
    '      <button type="button" class="fg-primary" data-fg-act="again">再来一局</button>',
    '      <button type="button" data-fg-act="switch">换一款</button>',
    '      <button type="button" data-fg-act="quit">退出</button>',
    '    </div>',
    '  </div>',
    '</div>',
    '<div class="fg-intro" data-fg-intro>',
    '  <div class="fg-intro-card">',
    '    <div class="fg-intro-kicker" data-fg-intro-kicker>乐恩脚 · BOSS 版</div>',
    '    <div class="fg-intro-title">金锅大满贯 <span>怎么玩</span></div>',
    '    <div class="fg-intro-flow"><b>按住蓄力</b><i>→</i><b>瞄准金锅</b><i>→</i><b>松手踢飞</b></div>',
    '    <ol class="fg-intro-steps">',
    '      <li><b>把猪踢进金锅</b><span>按住猪，拖动指针，让<b class="fg-good">落点圈</b>落进锅口；圆圈变绿显示「进锅!」时松手。</span></li>',
    '      <li><b>没进？再来一脚</b><span>锅会留在原地，也不扣心；猪马上回到原位，再按住它踢一次。没进的那一脚不计分，进了才换下一口锅。</span></li>',
    '      <li><b>上菜 3 次获胜</b><span>被 Boss 的食物打空 3 颗心就输。鲨猪站着扔食物，瞄准时不会乱跑；食物左键点掉，按住蓄力时右键也能弹反。</span></li>',
    '    </ol>',
    '    <div class="fg-intro-tip">进阶分：第一脚就进 <b>一杆上菜 +300</b> · 零反弹 <b>干净利落 +200</b> · 踢飞/撞墙/追踢也有本脚分，进锅才结算；没进就作废。</div>',
    '    <button type="button" class="fg-intro-go" data-fg-act="intro-start">开踢！</button>',
    '  </div>',
    '</div>',
    '<div class="fg-feast-ui" data-feast-ui>',
    '  <div class="fg-feast-top">',
    '    <div class="fg-feast-brand">乐恩脚 · 金锅大满贯</div>',
    '    <div class="fg-feast-steps" data-feast-steps>',
    '      <span class="fg-feast-step on" data-feast-step="1">① 切配</span>',
    '      <span class="fg-feast-step" data-feast-step="2">② 打料</span>',
    '      <span class="fg-feast-step" data-feast-step="3">③ 掌火</span>',
    '      <span class="fg-feast-step" data-feast-step="4">④ 上菜</span>',
    '    </div>',
    '    <div class="fg-feast-total">总分 <b data-feast-total>0</b></div>',
    '    <div class="fg-feast-actions">',
    '      <button type="button" data-fg-act="feast-pure" title="结束这锅，改玩三脚穿环">纯揍版</button>',
    '      <button type="button" data-fg-act="feast-help" title="怎么玩">? 怎么玩</button>',
    '      <button type="button" data-fg-act="feast-exit" title="退出游戏" aria-label="退出游戏">✕</button>',
    '    </div>',
    '  </div>',
    '  <div class="fg-feast-hint" data-feast-hint></div>',
    '  <div class="fg-feast-progress" data-feast-progress></div>',
    '  <div class="fg-feast-banner" data-feast-banner></div>',
    '  <div class="fg-feast-overlay fg-feast-help" data-feast-help>',
    '    <div class="fg-feast-card">',
    '      <div class="fg-feast-kicker">乐恩脚 · 金锅大满贯</div>',
    '      <div class="fg-feast-title">金锅大满贯 <small>一锅到底</small></div>',
    '      <ol class="fg-feast-steps-list">',
    '        <li><b>① 切配</b>按住鼠标划过食材，切满 8 份好料；切到炸弹 / 漏 3 份 / 超时 = 整锅重来。</li>',
    '        <li><b>② 打料</b>看准节奏圈踩料；硬料按住蓄力、松手重踩。踩空或漏 3 份 / 超时 = 重来。</li>',
    '        <li><b>③ 掌火</b>按住鼠标抬火，松开降温；把火心稳在金区。火候条掉空 = 烧焦重来。</li>',
    '        <li><b>④ 上菜</b>鲨猪和锅位置随机；方向箭头上下摆、力度条大小摆，<b>点鲨猪锁当前方向+力度出脚</b>。没进可一直试，每次扣 15 分；不失败。</li>',
    '      </ol>',
    '      <div class="fg-feast-note">四段各自计分（满分 400），全部成功才结算一次：总分决定猪猪食堂的饱食度和渴度奖励（最高各 +100）。每天只有第一次成功有奖励；失败/重来不发奖。</div>',
    '      <button type="button" class="fg-intro-go" data-fg-act="feast-help-close">知道了，继续</button>',
    '    </div>',
    '  </div>',
    '  <div class="fg-feast-overlay fg-feast-result" data-feast-result>',
    '    <div class="fg-feast-card">',
    '      <div class="fg-feast-kicker">乐恩脚 · 金锅大满贯</div>',
    '      <div class="fg-feast-title" data-feast-rtitle>满贯出锅！</div>',
    '      <div data-feast-rows></div>',
    '      <div class="fg-feast-reward" data-feast-reward></div>',
    '      <div class="fg-rbtns">',
    '        <button type="button" class="fg-primary" data-fg-act="feast-again">再来一锅</button>',
    '        <button type="button" data-fg-act="feast-pure">三脚穿环</button>',
    '        <button type="button" data-fg-act="feast-exit">退出</button>',
    '      </div>',
    '    </div>',
    '  </div>',
    '</div>',
    '<div class="fg-flash" data-fg-flash></div>',
  ].join('');

  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function pick(arr) { return arr[(Math.random() * arr.length) | 0]; }
  function h1(n) { var x = Math.sin(n * 12.9898 + 4.1414) * 43758.5453; return x - Math.floor(x); }
  function eo(p) { return 1 - Math.pow(1 - clamp(p, 0, 1), 3); }
  function eio(p) { var v = clamp(p, 0, 1); return v < .5 ? 2 * v * v : 1 - Math.pow(-2 * v + 2, 2) / 2; }
  function isThenable(value) { return !!value && typeof value.then === 'function'; }

  /**
   * 一局游戏的全部运行期。
   * 注意：所有 DOM/event/network 都发生在 create() 之后——顶层只定义函数，方便 node --test 用 vm 加载。
   */
  function createFightLayer(options) {
    var opts = options || {};
    var shadow = opts.shadow;
    var renderer = opts.renderer;
    var API = typeof opts.api === 'string' ? opts.api : '/sharkpig-games';
    var atlasBase = typeof opts.atlasBase === 'string' ? opts.atlasBase : '';
    var base = opts.basePose || { x: 0.5, y: 0.9, scale: 1, flip: false };
    var getViewport = typeof opts.getViewport === 'function'
      ? opts.getViewport : function () { return { w: window.innerWidth, h: window.innerHeight }; };
    var clockNow = typeof opts.clockNow === 'function' ? opts.clockNow : function () { return Date.now(); };
    var hostExit = typeof opts.onExit === 'function' ? opts.onExit : function () {};
    var setPetVisual = typeof opts.setPetVisual === 'function' ? opts.setPetVisual : function () {};
    var F = root.SPG_FIGHT;
    if (!F) throw new Error('SPG_FIGHT 缺失');
    if (!shadow || !renderer) throw new Error('fight layer 需要 shadow 与运行中 renderer');
    if (typeof renderer.play !== 'function' || typeof renderer.setPose !== 'function') {
      throw new Error('renderer 不满足 fight 契约');
    }

    var doc = shadow.ownerDocument || document;
    var active = false;
    var destroyed = false;
    var layerEl = null;
    var styleEl = null;
    var rafId = 0;
    var lastTs = 0;
    var timers = new Set();
    var roundSeq = 0;
    var pointer = null;
    var hover = { x: 0, y: 0, inside: false };
    var reduced = !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
    var trail = [];
    var landing = null;
    var recoil = null;
    var S = F.initialFightState({ mode: 'fist', variant: 'boss' });
    var soundOn = true;
    var side = 1;
    var baseGeometry = null;
    var baseNorm = { x: Number(base.x), y: Number(base.y), flip: !!base.flip };
    var baseScale = Number(base.scale) > 0 ? Number(base.scale) : 1;
    if (!Number.isFinite(baseNorm.x)) baseNorm.x = 0.5;
    if (!Number.isFinite(baseNorm.y)) baseNorm.y = 0.9;
    var baseDir = baseNorm.flip ? -1 : 1;
    var chaseHits = 0;
    var introOpen = false;
    var introSeen = false;
    var introFromHelp = false;
    var feast = null;
    var feastGen = 0;
    var aimPreview = null;
    var kickTime = 0;
    var wallHits = 0;
    var potResolve = ''; // '' | 'hit' | 'miss'（金锅判定的短暂演出阶段）
    var potHitAt = 0;
    var potMissAt = 0;
    var audioCtx = null;
    var images = { fist: null, boot: null, food: {} };
    var refs = {};
    var shakeX = 0;
    var shakeY = 0;

    /* 把视图元数据放到闭包里；窗口变化时刷新。 */
    function refreshGeometry() {
      var b = renderer.bounds ? renderer.bounds() : null;
      if (!b) throw new Error('renderer.bounds 不可用');
      var sw = Number(b.sourceW) > 0 ? Number(b.sourceW) : 640;
      var sh = Number(b.sourceH) > 0 ? Number(b.sourceH) : 360;
      var ax = Number.isFinite(Number(b.sourceAnchorX)) ? Number(b.sourceAnchorX) : 0;
      var ay = Number.isFinite(Number(b.sourceAnchorY)) ? Number(b.sourceAnchorY) : 0;
      var vp = getViewport() || { w: window.innerWidth, h: window.innerHeight };
      baseGeometry = {
        W: sw * baseScale, H: sh * baseScale,
        anchorX: ax * baseScale, anchorY: ay * baseScale,
        vpW: vp.w, vpH: vp.h,
      };
      return baseGeometry;
    }

    function viewport() {
      var vp = getViewport() || { w: window.innerWidth, h: window.innerHeight };
      // 某些 Jest/vm 桩没有 innerWidth；至少保证正数。
      return { w: Math.max(320, Number(vp.w) || 1024), h: Math.max(320, Number(vp.h) || 768) };
    }

    function homeTopLeft() {
      var vp = viewport();
      return {
        x: clamp(clamp(baseNorm.x, .22, .78) * vp.w - baseGeometry.anchorX, 0, Math.max(0, vp.w - baseGeometry.W)),
        y: clamp(.83 * vp.h - baseGeometry.anchorY, 0, Math.max(0, vp.h - baseGeometry.H - BOTTOM_LIMIT)),
      };
    }

    function clampPos() {
      var vp = viewport();
      S.pos.x = clamp(S.pos.x, 0, Math.max(0, vp.w - baseGeometry.W));
      S.pos.y = clamp(S.pos.y, 0, Math.max(0, vp.h - baseGeometry.H - BOTTOM_LIMIT));
    }

    function petCenter() {
      return { x: S.pos.x + baseGeometry.W * 0.5, y: S.pos.y + baseGeometry.H * 0.5 };
    }

    function petBox() { return { x: S.pos.x, y: S.pos.y, w: baseGeometry.W, h: baseGeometry.H }; }

    function hitPet(clientX, clientY) {
      // 本体命中用椭圆，不依赖 canvas 的实时翻转/旋转；点透明边也不算。
      var cx = S.pos.x + baseGeometry.W * 0.5;
      var cy = bodyY();
      var rx = baseGeometry.W * 0.27;
      var ry = baseGeometry.H * 0.46;
      var dx = (clientX - cx) / rx;
      var dy = (clientY - cy) / ry;
      return dx * dx + dy * dy <= 1;
    }

    function bodyY() {
      return S.bouncing || landing ? S.pos.y + baseGeometry.anchorY - 96 * baseScale
        : S.pos.y + baseGeometry.H * .5;
    }

    function applyPetPose() {
      var vp = viewport();
      shakeX = S.shake > 0.2 ? rnd(-S.shake, S.shake) : 0;
      shakeY = S.shake > 0.2 ? rnd(-S.shake, S.shake) : 0;
      var push = recoil ? (nowMs() - recoil.start) / 175 : 1;
      var ax = S.pos.x + baseGeometry.anchorX + shakeX
        + (push < 1 ? recoil.dx * Math.sin(push * Math.PI) * (1 - push) : 0);
      var ay = S.pos.y + baseGeometry.anchorY + shakeY;
      try {
        renderer.setPose({
          x: clamp(ax / vp.w, 0, 1),
          y: clamp(ay / vp.h, 0, 1),
          scale: baseScale,
          flip: S.bs.dir < 0 ? -1 : 1,
          rot: reduced ? 0 : S.pos.rot,
          spinY: (S.bouncing || landing) ? -96 : -168,
        });
      } catch (_) { /* 渲染失败不能打断游戏逻辑 */ }
      if (refs.canvas) {
        refs.canvas.style.transform = (S.shake > 0.2)
          ? 'translate(' + (-shakeX).toFixed(1) + 'px,' + (-shakeY).toFixed(1) + 'px)' : '';
      }
    }

    function playAction(name, rate) {
      var action = name;
      if (typeof renderer.hasAction === 'function' && !renderer.hasAction(action)) action = 'idle';
      try {
        renderer.play({ action: action, at: clockNow() }, undefined, rate);
        return true;
      } catch (_) { return false; }
    }

    function ensureStyle() {
      if (styleEl && styleEl.parentNode) return;
      try {
        styleEl = shadow.querySelector('[data-spg-fight-style]');
        if (!styleEl) {
          styleEl = doc.createElement('style');
          styleEl.setAttribute('data-spg-fight-style', '');
          styleEl.textContent = CSS;
          shadow.appendChild(styleEl);
        }
      } catch (_) { styleEl = null; }
    }

    function q(sel) { return layerEl ? layerEl.querySelector(sel) : null; }
    function qa(sel) { return layerEl ? Array.prototype.slice.call(layerEl.querySelectorAll(sel)) : []; }

    function buildLayer() {
      ensureStyle();
      layerEl = doc.createElement('div');
      layerEl.className = 'fg-root';
      layerEl.setAttribute('data-spg-fight-layer', '');
      layerEl.innerHTML = MARKUP;
      shadow.appendChild(layerEl);
      refs.layer = layerEl;
      var scenery = doc.createElement('div');
      scenery.className = 'fg-arena';
      scenery.setAttribute('aria-hidden', 'true');
      scenery.innerHTML = arenaArt();
      shadow.insertBefore(scenery, shadow.querySelector('[data-spg-stage]'));
      refs.scenery = scenery;
      refs.canvas = q('.fg-fx');
      refs.ctx = refs.canvas ? refs.canvas.getContext('2d') : null;
      refs.fxdom = q('[data-fg-fxdom]');
      refs.hud = q('.fg-hud');
      refs.hearts = q('[data-fg-hearts]');
      refs.wave = q('[data-fg-wave]');
      refs.pending = q('[data-fg-pending]');
      refs.score = q('[data-fg-score]');
      refs.best = q('[data-fg-best]');
      refs.bosswave = q('[data-fg-bosswave]');
      refs.bosstag = q('[data-fg-bosstag]');
      refs.bossbar = q('[data-fg-bossbar]');
      refs.bossnum = q('[data-fg-bossnum]');
      refs.stars = q('[data-fg-stars]');
      refs.skill = q('[data-fg-skill]');
      refs.recap = q('[data-fg-recap]');
      refs.posture = q('[data-fg-posture]');
      refs.posturebar = q('[data-fg-posturebar]');
      refs.hint = q('[data-fg-hint]');
      refs.power = q('[data-fg-power]');
      refs.powerbar = q('[data-fg-powerbar]');
      refs.powerneedle = q('[data-fg-powerneedle]');
      refs.banner = q('[data-fg-banner]');
      refs.intro = q('[data-fg-intro]');
      refs.introGo = q('[data-fg-act="intro-start"]');
      refs.introKicker = q('[data-fg-intro-kicker]');
      refs.howButton = q('[data-fg-act="howto"]');
      refs.combo = q('[data-fg-combo]');
      refs.combonum = q('[data-fg-combonum]');
      refs.comboTime = q('[data-fg-combo] i');
      refs.result = q('[data-fg-result]');
      refs.rank = q('[data-fg-rank]');
      refs.title = q('[data-fg-title]');
      refs.record = q('[data-fg-record]');
      refs.rscore = q('[data-fg-rscore]');
      refs.rbest = q('[data-fg-rbest]');
      refs.flash = q('[data-fg-flash]');
      refs.modeButtons = qa('[data-fg-seg="mode"] button');
      refs.variantButtons = qa('[data-fg-seg="variant"] button');
      refs.soundButton = q('[data-fg-act="sound"]');
      refs.feastUi = q('[data-feast-ui]');
      refs.feastSteps = qa('[data-feast-step]');
      refs.feastStepWrap = q('[data-feast-steps]');
      refs.feastTotal = q('[data-feast-total]');
      refs.feastHint = q('[data-feast-hint]');
      refs.feastProgress = q('[data-feast-progress]');
      refs.feastBanner = q('[data-feast-banner]');
      refs.feastHelp = q('[data-feast-help]');
      refs.feastResult = q('[data-feast-result]');
      refs.feastRows = q('[data-feast-rows]');
      refs.feastReward = q('[data-feast-reward]');
      refs.feastRtitle = q('[data-feast-rtitle]');
      resizeCanvas();
    }

    function resizeCanvas() {
      if (!refs.canvas || !refs.ctx) return;
      var vp = viewport();
      var dpr = Math.min(2, Math.max(1, Number(root.devicePixelRatio) || 1));
      refs.canvas.width = Math.max(1, Math.floor(vp.w * dpr));
      refs.canvas.height = Math.max(1, Math.floor(vp.h * dpr));
      refs.canvas.style.width = vp.w + 'px';
      refs.canvas.style.height = vp.h + 'px';
      refs.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    /* ---------- 小工具 ---------- */

    function setPetOpacity(value) {
      try { setPetVisual({ opacity: value }); } catch (_) { /* ignore */ }
    }

    function setPetFilter(value) {
      try { setPetVisual({ filter: value }); } catch (_) { /* ignore */ }
    }

    function flashRed() {
      if (!refs.flash) return;
      try { refs.flash.style.opacity = '1'; } catch (_) { /* ignore */ }
      later(220, function () { try { if (refs.flash) refs.flash.style.opacity = '0'; } catch (_) { /* ignore */ } });
    }

    function later(ms, fn) {
      var r = roundSeq;
      var id = setTimeout(function () {
        timers.delete(id);
        if (!destroyed && active && r === roundSeq) {
          try { fn(); } catch (err) { warn('fight timer', err); }
        }
      }, ms);
      timers.add(id);
      return id;
    }

    function clearTimers() {
      timers.forEach(function (id) { try { clearTimeout(id); } catch (_) { /* ignore */ } });
      timers.clear();
    }

    function warn(message, err) {
      try { console.warn('[sharkpig-fight] ' + message, err || ''); } catch (_) { /* ignore */ }
    }

    /* ---------- 音效（合成；不依赖外部音频文件） ---------- */
    function audio() {
      if (!soundOn) return null;
      try {
        if (!audioCtx) {
          var Ctor = root.AudioContext || root.webkitAudioContext;
          if (!Ctor) return null;
          audioCtx = new Ctor();
        }
        if (audioCtx.state === 'suspended') audioCtx.resume();
        return audioCtx;
      } catch (_) { return null; }
    }

    function noiseBurst(dur, freq, gain, type) {
      var c = audio(); if (!c) return;
      var n = Math.floor(c.sampleRate * dur);
      if (n <= 0) return;
      try {
        var buf = c.createBuffer(1, n, c.sampleRate);
        var d = buf.getChannelData(0);
        for (var i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
        var src = c.createBufferSource(); src.buffer = buf;
        var f = c.createBiquadFilter(); f.type = type || 'lowpass'; f.frequency.value = freq;
        var g = c.createGain(); g.gain.value = gain;
        g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + dur);
        src.connect(f); f.connect(g); g.connect(c.destination); src.start();
      } catch (_) { /* ignore */ }
    }

    function tone(freq, dur, gain, type, slideTo) {
      var c = audio(); if (!c) return;
      try {
        var o = c.createOscillator(); o.type = type || 'sine'; o.frequency.value = freq;
        if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, c.currentTime + dur);
        var g = c.createGain(); g.gain.value = gain;
        g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + dur);
        o.connect(g); g.connect(c.destination); o.start(); o.stop(c.currentTime + dur + 0.02);
      } catch (_) { /* ignore */ }
    }

    function sfx(kind) {
      if (!soundOn) return;
      if (kind === 'punch') { noiseBurst(.09, 1400, .3); tone(150, .09, .22, 'sine', 60); }
      else if (kind === 'heavy') { noiseBurst(.16, 900, .4); tone(110, .18, .3, 'sine', 45); }
      else if (kind === 'clang') { tone(880, .18, .18, 'square', 520); noiseBurst(.08, 3000, .16, 'highpass'); }
      else if (kind === 'whoosh') { noiseBurst(.22, 1200, .16, 'bandpass'); }
      else if (kind === 'wall') { noiseBurst(.13, 700, .35); tone(90, .16, .26, 'sine', 40); }
      else if (kind === 'ding') { tone(1046, .12, .16, 'triangle'); setTimeout(function () { tone(1568, .16, .14, 'triangle'); }, 90); }
      else if (kind === 'pot') {
        // 上菜：短促的三连音 + 锅底闷响，和击打/格挡音区分开。
        tone(784, .1, .17, 'triangle');
        setTimeout(function () { tone(1046, .11, .16, 'triangle'); }, 85);
        setTimeout(function () { tone(1318, .18, .16, 'triangle'); }, 170);
        noiseBurst(.1, 2400, .12, 'highpass');
        tone(150, .18, .18, 'sine', 70);
      }
      else if (kind === 'miss') { tone(300, .15, .16, 'triangle', 180); setTimeout(function () { tone(220, .18, .12, 'triangle', 150); }, 90); }
      else if (kind === 'ko') { tone(220, .5, .26, 'sawtooth', 60); noiseBurst(.5, 500, .26); }
    }

    /* ---------- 图片（FX 精灵/食材） ---------- */
    function loadImg(url, onload) {
      if (!url) return null;
      try {
        var im = new Image();
        im.onload = function () { try { onload(im); } catch (_) { /* ignore */ } };
        im.onerror = function () { /* 缺图不阻断游戏 */ };
        im.src = url;
        if (im.complete && im.naturalWidth) onload(im);
        return im;
      } catch (_) { return null; }
    }

    function loadAssets() {
      if (!atlasBase) return;
      var baseUrl = String(atlasBase).replace(/\/+$/, '');
      loadImg(baseUrl + '/fight-fx-fist.webp', function (im) { images.fist = im; });
      loadImg(baseUrl + '/fight-fx-boot.webp', function (im) { images.boot = im; });
      ['corn', 'jianbing', 'hotpot'].forEach(function (k) {
        loadImg(API + '/pic/snack.' + k + '.png', function (im) { images.food[k] = im; });
      });
      // 金锅 v2 专用大金锅原画（独立新素材，不复用带粉色背景残留的 snack.hotpot.png）
      loadImg(API + '/pic/fight.goldpot.png', function (im) { images.food.goldpot = im; });
    }

    /* ---------- 最高分 / 偏好 ---------- */
    function readSoundPref() {
      try { return root.localStorage.getItem('spg-fight-sound-v1') !== '0'; } catch (_) { return true; }
    }
    function writeSoundPref(value) {
      try { root.localStorage.setItem('spg-fight-sound-v1', value ? '1' : '0'); } catch (_) { /* ignore */ }
    }
    function loadBest(mode, variant) {
      try {
        var v = parseInt(root.localStorage.getItem(F.bestKey(mode, variant)) || '0', 10) || 0;
        if (v > 0) return v;
        // 老样片的最高分只有按 mode 分的 key；只迁移到 BOSS 版，避免纯揍/BOSS 混在一起。
        if (variant === 'boss') {
          var legacy = parseInt(root.localStorage.getItem('spg-fight-best-' + mode) || '0', 10) || 0;
          if (legacy > 0) return legacy;
        }
        return 0;
      } catch (_) { return 0; }
    }
    function saveBest(mode, variant, value) {
      try { root.localStorage.setItem(F.bestKey(mode, variant), String(Math.max(0, Math.round(value)))); }
      catch (_) { /* 隐私模式：只丢记录 */ }
    }

    function setText(el, text) {
      if (!el) return;
      var s = String(text);
      if (el._fgText === s) return;
      el._fgText = s;
      el.textContent = s;
    }
    function setHtml(el, html) {
      if (!el) return;
      var s = String(html);
      if (el._fgHtml === s) return;
      el._fgHtml = s;
      el.innerHTML = s;
    }
    function setShown(el, shown) {
      if (!el) return;
      var display = shown ? '' : 'none';
      if (el.style.display !== display) el.style.display = display;
    }
    function nowMs() {
      try { if (root.performance && typeof root.performance.now === 'function') return root.performance.now(); } catch (_) { /* ignore */ }
      return Date.now();
    }

    function cancelPointer() {
      if (pointer && layerEl) {
        try { layerEl.releasePointerCapture(pointer.id); } catch (_) { /* ignore */ }
      }
      pointer = null;
      S.charging = false;
      S.holdCharging = false;
      S.charge = 0;
      S.meterPos = 0;
      if (refs.power) refs.power.style.display = 'none';
    }

    /* ---------- 生命周期 ---------- */
    function bindEvents() {
      layerEl.addEventListener('pointerdown', onPointerDown, { passive: false });
      layerEl.addEventListener('mousedown', onMouseDown, { passive: false });
      layerEl.addEventListener('pointermove', onPointerMove, { passive: false });
      layerEl.addEventListener('pointerup', onPointerUp, { passive: false });
      layerEl.addEventListener('pointercancel', onPointerCancel);
      layerEl.addEventListener('pointerenter', onPointerEnter);
      layerEl.addEventListener('pointerleave', onPointerLeave);
      layerEl.addEventListener('click', onClick);
      layerEl.addEventListener('wheel', onWheel, { passive: false });
      layerEl.addEventListener('contextmenu', onContextMenu, true);
      root.addEventListener('keydown', onKeyDown);
      root.addEventListener('resize', onResize);
      root.addEventListener('blur', onBlur);
      root.addEventListener('contextmenu', onWinContextMenu, true);
    }

    function unbindEvents() {
      if (layerEl) {
        layerEl.removeEventListener('pointerdown', onPointerDown);
        layerEl.removeEventListener('mousedown', onMouseDown);
        layerEl.removeEventListener('pointermove', onPointerMove);
        layerEl.removeEventListener('pointerup', onPointerUp);
        layerEl.removeEventListener('pointercancel', onPointerCancel);
        layerEl.removeEventListener('pointerenter', onPointerEnter);
        layerEl.removeEventListener('pointerleave', onPointerLeave);
        layerEl.removeEventListener('click', onClick);
        layerEl.removeEventListener('wheel', onWheel);
        layerEl.removeEventListener('contextmenu', onContextMenu, true);
      }
      root.removeEventListener('keydown', onKeyDown);
      root.removeEventListener('resize', onResize);
      root.removeEventListener('blur', onBlur);
      root.removeEventListener('contextmenu', onWinContextMenu, true);
    }

    function destroy() {
      if (destroyed) return;
      destroyed = true;
      active = false;
      roundSeq++;
      clearTimers();
      if (rafId) {
        try { root.cancelAnimationFrame(rafId); } catch (_) { /* ignore */ }
        rafId = 0;
      }
      try { cancelPointer(); } catch (_) { /* ignore */ }
      try { unbindEvents(); } catch (_) { /* ignore */ }
      try { renderer.setPose({ rot:0 }); } catch (_) { /* ignore */ }
      if (refs.scenery) refs.scenery.remove();
      if (styleEl && styleEl.parentNode) styleEl.parentNode.removeChild(styleEl);
      try { setPetOpacity(1); setPetFilter(''); } catch (_) { /* ignore */ }
      if (layerEl && layerEl.parentNode) {
        try { layerEl.parentNode.removeChild(layerEl); } catch (_) { /* ignore */ }
      }
      layerEl = null;
      refs = {};
      FX.length = 0;
      cracks.length = 0;
    }

    function startLoop() {
      if (rafId || destroyed) return;
      lastTs = 0;
      var step = function (ts) {
        rafId = 0;
        if (destroyed || !active) return;
        if (!lastTs) lastTs = ts;
        var dt = Math.min(0.05, Math.max(0, (ts - lastTs) / 1000));
        lastTs = ts;
        try { tick(dt, ts); } catch (err) { warn('tick', err); }
        if (!destroyed && active) rafId = root.requestAnimationFrame(step);
      };
      rafId = root.requestAnimationFrame(step);
    }

    /* ---------- 一局的渲染清场 ---------- */
    function resetRoundVisuals() {
      landing = recoil = null;
      trail.length = 0;
      if (refs.fxdom) refs.fxdom.innerHTML = '';
      if (refs.power) refs.power.style.display = 'none';
      if (refs.banner) refs.banner.classList.remove('on');
      if (refs.combo) refs.combo.style.display = 'none';
      if (refs.result) refs.result.classList.remove('on');
      if (refs.flash) refs.flash.style.opacity = '0';
      if (refs.ctx) {
        try {
          refs.ctx.setTransform(1, 0, 0, 1, 0, 0);
          refs.ctx.clearRect(0, 0, refs.canvas.width, refs.canvas.height);
          refs.ctx.setTransform(Math.min(2, Math.max(1, Number(root.devicePixelRatio) || 1)), 0, 0,
            Math.min(2, Math.max(1, Number(root.devicePixelRatio) || 1)), 0, 0);
        } catch (_) { /* ignore */ }
      }
      FX.length = 0;
      cracks.length = 0;
      aimPreview = null;
      potResolve = '';
      potHitAt = 0;
      potMissAt = 0;
      if (refs.intro) refs.intro.classList.remove('on');
      if (layerEl) layerEl.classList.remove('fg-intro-open', 'fg-feast');
      if (refs.feastHelp) refs.feastHelp.classList.remove('on');
      if (refs.feastResult) refs.feastResult.classList.remove('on');
      if (refs.feastBanner) refs.feastBanner.classList.remove('on');
      feast = null;
      setPetOpacity(1);
      setPetFilter('');
    }

    /* ---------- 金锅开场 / 暂停帮助 ---------- */
    function openIntro(fromHelp) {
      introOpen = true;
      introFromHelp = !!fromHelp;
      if (layerEl) layerEl.classList.add('fg-intro-open');
      if (refs.intro) refs.intro.classList.add('on');
      if (refs.introKicker) refs.introKicker.textContent = fromHelp ? '暂停中 · 乐恩脚 BOSS' : '乐恩脚 · BOSS 版';
      if (refs.introGo) {
        refs.introGo.textContent = fromHelp ? '继续开踢' : '开踢！';
        try { refs.introGo.focus({ preventScroll: true }); } catch (_) { try { refs.introGo.focus(); } catch (__) { /* ignore */ } }
      }
      updateHud();
      updateHint();
      updateCursor();
    }

    function closeIntro() {
      if (!introOpen) return;
      introOpen = false;
      introFromHelp = false;
      if (refs.intro) refs.intro.classList.remove('on');
      if (layerEl) layerEl.classList.remove('fg-intro-open');
      if (isKickBoss() && !S.ended) {
        S.aiStarted = true;
        S.bs.state = 'idle';
        S.bs.t = 0.55;
        S.bs.atkCd = Math.max(S.bs.atkCd || 0, 1.4);
        S.bs.lastAct = '';
        playAction(F.FIGHT_ACTIONS.idle, 1);
      }
      updateHud();
      updateHint();
      updateCursor();
    }

    /** 点“怎么玩”：暂存当前锅/分/心，清掉正在飞的这一脚和弹幕，暂停 Boss，看完再继续。 */
    function openHelp() {
      if (!active || destroyed || !isKickBoss() || S.ended || introOpen) return;
      if (S.flurry || S.pos.flying || S.pos.returning || potResolve) return;
      cancelPointer();
      clearTimers();
      S.charging = false;
      S.holdCharging = false;
      S.charge = 0;
      S.meterPos = 0;
      S.kickPending = 0;
      S.proj = [];
      S.reticle = null;
      S.tpWind = 0;
      S.flurry = false;
      S.pos.x = S.home.x;
      S.pos.y = S.home.y;
      S.pos.vx = 0;
      S.pos.vy = 0;
      S.pos.rot = 0;
      S.pos.flying = false;
      S.pos.returning = false;
      S.bs.state = 'idle';
      S.bs.t = 99;
      S.bs.atkCd = 1.4;
      S.bs.lastAct = '';
      S.aiStarted = false;
      if (refs.power) refs.power.style.display = 'none';
      playAction(F.FIGHT_ACTIONS.idle, 1);
      openIntro(true);
    }

    function startRound(mode, variant) {
      mode = mode === 'kick' ? 'kick' : 'fist';
      variant = variant === 'pure' ? 'pure' : 'boss';
      if (mode === 'kick' && variant === 'boss' && !KICK_BOSS_ENABLED) variant = 'pure';
      roundSeq++;
      clearTimers();
      cancelPointer();
      resetRoundVisuals();
      introOpen = false;
      introFromHelp = false;
      F.resetFightState(S, { mode: mode, variant: variant });
      refreshGeometry();
      var home = homeTopLeft();
      S.home.x = home.x; S.home.y = home.y;
      S.pos.x = home.x; S.pos.y = home.y;
      if (mode === 'kick' && variant === 'pure') prepareRing();
      S.bs.dir = baseDir;
      S.bs.tpCd = mode === 'kick' ? 999 : 6;
      var kickBoss = mode === 'kick' && variant === 'boss';
      layerEl.dataset.game = mode;
      refs.scenery.hidden = kickBoss;
      refs.scenery.dataset.game = mode;
      if (layerEl) layerEl.classList.toggle('fg-kickboss', kickBoss);
      if (kickBoss) {
        // 金锅大满贯 v2：一锅到底（切配→打料→掌火→上菜）。旧三锅/弹幕/三心退役。
        startFeast();
        return;
      }
      if (layerEl) layerEl.classList.remove('fg-feast');
      if (refs.feastHelp) refs.feastHelp.classList.remove('on');
      if (refs.feastResult) refs.feastResult.classList.remove('on');
      if (refs.feastBanner) refs.feastBanner.classList.remove('on');
      feast = null;
      S.best = loadBest(mode, variant);
      S.sound = soundOn;
      S.newRecord = false;
      S.holdCharging = false;
      S.charge = 0;
      side = 1;
      chaseHits = 0;
      lastChaseAt = 0;
      lastTs = 0;
      setPetOpacity(1);
      setPetFilter('');
      applyPetPose();
      playAction(F.FIGHT_ACTIONS.idle, 1);
      updateModeButtons();
      updateHud();
      updateHint();
      updateCursor();
    }

    /* ---------- 模式按钮 / 提示 ---------- */
    function updateModeButtons() {
      if (refs.modeButtons) {
        refs.modeButtons.forEach(function (btn) {
          btn.classList.toggle('on', btn.getAttribute('data-fg-value') === S.mode);
        });
      }
      if (refs.variantButtons) {
        refs.variantButtons.forEach(function (btn) {
          var isBoss = btn.getAttribute('data-fg-value') === 'boss';
          var locked = isBoss && S.mode === 'kick' && !KICK_BOSS_ENABLED;
          if (isBoss) {
            var label = locked ? '制作中' : 'BOSS版';
            if (btn.textContent !== label) btn.textContent = label;
            btn.disabled = locked;
            if (locked) {
              btn.title = '乐恩脚 BOSS 版制作中，暂未开放；先玩纯揍版';
              btn.setAttribute('aria-label', '乐恩脚 BOSS 版制作中，暂未开放');
            } else {
              btn.removeAttribute('title');
              btn.removeAttribute('aria-label');
            }
          } else {
            btn.disabled = false;
          }
          btn.classList.toggle('on', !locked && btn.getAttribute('data-fg-value') === S.variant);
        });
      }
      if (refs.soundButton) setText(refs.soundButton, soundOn ? '🔊' : '🔇');
    }

    function updateHint() {
      if (!refs.hint) return;
      if (!active || S.ended || introOpen) {
        refs.hint.style.opacity = '0';
        return;
      }
      refs.hint.style.opacity = '1';
      var cfg = F.fightConfig(S.mode, S.variant);
      var html;
      if (S.mode === 'kick' && S.variant === 'boss') {
        // 金锅大满贯：先说清“下一步做什么”，进阶分交给开场卡与进锅飘字，不再挤在提示条里。
        if (potResolve === 'hit') { refs.hint.style.opacity = '0'; return; }
        if (potResolve === 'miss') html = '没进！<b>锅还在原地</b>，再按住猪踢一脚（本脚不计分）';
        else if (S.flurry && !S.pos.flying) { refs.hint.style.opacity = '0'; return; }
        else if (S.charging) html = '拖指针对准金锅 · <b>松手踢飞</b>（右键也能点掉食物）';
        else if (S.pos.flying) html = '还在飞：<b>点它追踢</b>可加速/修正落点';
        else if (S.bs.state === 'tel' || S.bs.state === 'attack') html = 'Boss 要扔食物了：<b>左键/右键点掉</b>，也可以松手抢踢';
        else if (S.potMisses > 0) html = '没进那脚不计分；<b>锅还在原地</b>，按住猪再踢一脚';
        else html = '按住猪蓄力 → 落点对准金锅 → <b>松手踢飞</b>；没进就<b>再踢一脚</b>';
      } else if (S.bs.state === 'mole') html = '地鼠模式：<b>快速点头</b>';
      else if (S.bs.state === 'shell') {
        html = S.bs.shellPhase === 'open'
          ? '开缝了！<b>现在松手</b>（按住蓄力打出重拳）'
          : '它缩壳了，<b>等光缝张开再松手</b>';
      } else if (S.bs.state === 'stagger') {
        html = '破防了！<b>继续打</b>（打飞后还能追打）';
      } else if (S.bs.immune > 0 && S.mode === 'fist') {
        html = '起身保护 · <b>等护盾消失再打</b>';
      } else if (S.bs.state === 'downed') {
        html = '它倒地了，<b>等它爬起来</b>';
      } else if (S.bs.state === 'tel') {
        html = '它要出手了！<b>准备点掉飞来的食物</b>';
      } else if (S.bs.state === 'block') {
        html = '它在格挡，<b>连打三下破防</b>';
      } else if (S.bs.state === 'teleport') {
        html = '它要瞬移了，<b>打中可打断</b>';
      } else if (S.bs.state === 'blurred') {
        html = '追不上啦 · 等它落地';
      } else if (S.bs.state === 'launched') {
        html = S.mode === 'fist' ? '追着点！<b>越打越快</b>' : '下落时<b>点鲨猪追踢</b>，还能借墙反弹穿环';
      } else if (S.mode === 'kick' && S.charging) {
        html = !S.ring ? '拖动瞄准 · 力度到<b>金区</b>松手'
          : aimPreview?.aligned ? '<b>瞄准了！松手穿环</b>'
          : '往斜上方拖动 · <b>虚线穿过星环</b>时松手';
      } else if (S.mode === 'fist' && S.holdCharging) {
        html = F.isPerfectCharge(S.charge)
          ? (S.stars === F.STAR_POWER ? '<b>松手！三星重拳</b>' : '<b>现在松手！</b>')
          : S.charge > .9 ? '错过金区了，松手再来 · <b>星星会保留</b>' : '按住蓄力 · 指针进<b>金区</b>松手';
      } else if (S.mode === 'kick') {
        html = cfg.ai
          ? '按住它蓄力，拉方向瞄准，松手踢飞；<b>飞来的食物点掉</b>'
          : S.pos.returning ? '鲨猪回位中…' : S.ring ? '按住鲨猪，往<b>星环</b>拖 · 力度到金区松手' : '按住它蓄力，拉方向瞄准，松手踢飞';
      } else {
        html = S.proj.some(function (p) { return p.mode === 'throw'; })
          ? '<b>点掉飞来的食物</b> · 最后一刻弹反直接攒满三星'
          : S.stars === F.STAR_POWER ? '三星就绪！<b>按住鲨猪</b>，力道到金区松手'
          : '点鲨猪攒星 · <b>第三拳按住</b>，金区松手打出三星重拳';
      }
      setHtml(refs.hint, html);
    }

    /* ---------- HUD ---------- */
    function updateHud() {
      if (!layerEl) return;
      var cfg = F.fightConfig(S.mode, S.variant);
      var score = F.runScore(S);
      var isKickBoss = S.mode === 'kick' && S.variant === 'boss';

      if (refs.hearts) {
        var showHearts = cfg.threat;
        setShown(refs.hearts, showHearts);
        if (showHearts) {
          var h = '';
          for (var i = 0; i < Math.max(1, S.heartMax); i++) h += i < S.hearts ? '♥' : '♡';
          setText(refs.hearts, h);
        }
      }
      if (refs.wave) {
        setShown(refs.wave, !!cfg.waves || isKickBoss);
        if (cfg.waves) setText(refs.wave, 'W' + S.wave);
        else if (isKickBoss) setText(refs.wave, '上菜 ' + S.pots + '/' + S.potGoal);
      }
      if (refs.pending) {
        var pending = isKickBoss && !S.ended ? Math.round(S.kickPending || 0) : 0;
        setShown(refs.pending, pending > 0);
        if (pending > 0) setText(refs.pending, '本脚 +' + pending);
      }
      setText(refs.score, score);
      setText(refs.best, Math.max(S.best || 0, score));
      var fist = S.mode === 'fist';
      var stars = fist ? S.stars : S.ringsHit;
      if (refs.stars) {
        setText(refs.stars, '★★★'.slice(0, stars) + '☆☆☆'.slice(stars));
        refs.stars.parentNode.classList.toggle('ready', stars === 3);
      }
      setText(refs.skill, fist
        ? (S.staggering ? '破防双倍 · ' + S.staggerT.toFixed(1) + ' 秒'
          : S.bouncing ? '空中追打  × ' + chaseHits
          : stars === F.STAR_POWER ? '三星就绪 · 重拳额外 160' : '重拳 ' + stars + '/3  ·  架势 ' + Math.round(S.posture) + '%')
        : ('穿环 ' + stars + '/3' + (S.ring ? '  ·  本环 +' + S.ring.points : '')));

      // Boss 条：老七拳=血量，乐恩脚纯揍=踢飞进度，金锅=上菜进度。
      if (refs.bosswave) {
        setText(refs.bosswave, isKickBoss
          ? ('上菜 ' + S.pots + '/' + S.potGoal)
          : (S.mode === 'kick' ? ('第 ' + Math.min(3,S.kicks + (S.flurry || S.pos.flying ? 0 : 1)) + ' 脚 / 3')
            : (S.variant === 'boss' ? '第 ' + S.wave + ' 波' : '纯揍') + '  ·  ' + Math.min(S.winDmg,S.dmg) + ' / ' + S.winDmg));
      }
      if (refs.bossbar) {
        var ratio;
        if (isKickBoss) ratio = S.potGoal > 0 ? S.pots / S.potGoal : 0;
        else if (S.mode === 'kick') ratio = S.kickMax > 0 ? S.kicks / S.kickMax : 0;
        else ratio = S.winDmg > 0 ? S.dmg / S.winDmg : 0;
        refs.bossbar.style.width = (clamp(ratio, 0, 1) * 100).toFixed(1) + '%';
      }
      if (refs.bossnum) {
        if (S.mode === 'kick') {
          setShown(refs.bossnum, false);
        } else {
          setShown(refs.bossnum, true);
          setText(refs.bossnum, Math.round(clamp(S.dmg / (S.winDmg || 1), 0, 1) * 100) + '%');
        }
      }
      if (refs.posture) {
        setShown(refs.posture, S.mode === 'fist');
        if (refs.posturebar) {
          refs.posturebar.style.width = (S.staggering ? 100 * S.staggerT / F.FIGHT_NUMBERS.staggerDuration : clamp(S.posture || 0, 0, 100)).toFixed(0) + '%';
        }
      }
      if (refs.bosstag) {
        var st = S.bs.state || 'idle';
        var label = stateLabels[st] || st;
        if (st === 'shell') label = S.bs.shellPhase === 'open' ? '开缝!' : '铁壁';
        if (S.bs.immune > 0 && (st === 'idle' || st === 'walk')) label = '免疫';
        if (st === 'blurred') label = '追不上';
        if (isKickBoss && st === 'launched') label = '飞行';
        if (isKickBoss && potResolve === 'hit') label = '上菜!';
        else if (isKickBoss && potResolve === 'miss') label = '没进!';
        if (introOpen) label = '暂停';
        setText(refs.bosstag, label);
        refs.bosstag.style.background = introOpen ? '#7a5410' : (stateColors[st] || '#3a4354');
      }
      if (refs.howButton) {
        var howBusy = introOpen || S.ended || !isKickBoss || S.flurry || S.pos.flying || S.pos.returning || !!potResolve;
        refs.howButton.disabled = howBusy;
        refs.howButton.title = howBusy ? '怎么玩' : '怎么玩（暂停本局）';
      }

      // 连击数
      if (refs.combo) {
        var showCombo = S.mode === 'fist' && S.combo > 1 && !S.ended;
        refs.combo.style.display = showCombo ? 'block' : 'none';
        if (showCombo) {
          if (!reduced && refs.combonum._fgText !== String(S.combo) && refs.combonum.animate) {
            refs.combonum.animate([{transform:'scale(1.32)'},{transform:'scale(1)'}], {duration:140,easing:'ease-out'});
          }
          refs.comboTime.style.transform = 'scaleX(' + clamp(1 - (nowMs() - S.lastHit) / S.comboWindow,0,1) + ')';
          setText(refs.combonum, S.combo);
        }
      }

      // 乐恩脚力度表
      if (refs.power) {
        var showPower = S.mode === 'kick' && S.charging && !S.ended && !introOpen;
        refs.power.style.display = showPower ? 'block' : 'none';
        if (showPower) {
          var vp = viewport();
          var cx = S.pos.x + baseGeometry.W * 0.5;
          refs.power.style.left = clamp(cx - 84, 8, Math.max(8, vp.w - 176)) + 'px';
          var below = S.pos.y + baseGeometry.H + 6;
          refs.power.style.top = (below + 28 < vp.h - 66 ? below : Math.max(98, S.pos.y - 16)) + 'px';
          if (refs.powerbar) refs.powerbar.style.width = (clamp(S.meterPos, 0, 1) * 100).toFixed(1) + '%';
          if (refs.powerneedle) refs.powerneedle.style.left = (clamp(S.meterPos, 0, 1) * 100).toFixed(1) + '%';
        }
      }

      updateHint();
    }

    /* ---------- 结算 ---------- */
    /**
     * 结算一瞬间就落盘：KO 演出还有 1.5s，玩家如果直接点 ✕ 或按 Esc 退出，
     * 不能因此丢掉刚打出来的最高分。showResult 只消费结果，不再改记录。
     */
    function commitBest() {
      var score = F.runScore(S);
      var record = score > (S.best || 0);
      if (record) {
        S.best = score;
        saveBest(S.mode, S.variant, score);
      }
      S.newRecord = record;
      return score;
    }

    function showResult(win) {
      if (!refs.result) return;
      var score = F.runScore(S);
      var record = !!S.newRecord;
      var rank = win ? F.rankFor(S.mode, S.variant, score) : '';
      if (refs.rank) {
        refs.rank.textContent = win ? rank : '败';
        refs.rank.className = 'fg-rank ' + (win ? rank.toLowerCase() : 'lose');
      }
      setText(refs.title, win
        ? (S.mode === 'kick' ? (S.variant === 'boss' ? '金锅大满贯' : S.ringsHit === 3 ? '三环全中！' : '踢飞了') : '打倒它了')
        : '你被打倒了');
      if (refs.record) refs.record.classList.toggle('on', !!(win && record));
      setText(refs.rscore, score);
      setText(refs.recap, S.mode === 'fist'
        ? '最高连击 ' + S.maxCombo + '  ·  三星重拳 ' + S.starHits + ' 次'
        : '穿环 ' + S.ringsHit + '/3  ·  滞空 ' + S.airTotal.toFixed(1) + ' 秒');
      setText(refs.rbest, Math.max(S.best || 0, score));
      refs.result.classList.add('on');
      updateHud();
      updateHint();
    }

    function finishRound(win) {
      if (S.ended) return;
      S.won = !!win;
      S.ended = true;
      S.playing = false;
      cancelPointer();
      S.proj = [];
      S.reticle = null;
      S.bouncing = null;
      S.mole = null;
      S.pos.flying = false;
      S.pos.returning = false;
      S.pos.rot = 0;
      S.staggering = false;
      S.staggerT = 0;
      S.tpWind = 0;
      S.flurry = false;
      S.bs.state = 'ko';
      S.bs.t = 0;
      S.bs.guard = 0;
      commitBest();
      setPetOpacity(1);
      setPetFilter('');
      clampPos();
      if (refs.power) refs.power.style.display = 'none';
      if (refs.combo) refs.combo.style.display = 'none';
      var kickBossWin = win && S.mode === 'kick' && S.variant === 'boss' && S.potGoal > 0;
      if (win) {
        playAction(F.FIGHT_ACTIONS.ko, S.mode === 'kick' ? 0.7 : 0.55);
        sfx('ko'); addShake(24);
        if (S.mode === 'fist') {
          fxPush({ type: 'flash', life: .4, a: .25 });
          fxPush({ type: 'ring', x: S.pos.x + baseGeometry.W * 0.5, y: S.pos.y + baseGeometry.H * 0.4, r1: 300, w: 14, life: .9 });
          fxPush({ type: 'char', ch: '倒', x: S.pos.x + baseGeometry.W * 0.5 + 70, y: S.pos.y + baseGeometry.H * 0.05, size: 130, life: 1.6, rot: -.1 });
          comic(S.pos.x + baseGeometry.W * 0.5, S.pos.y + baseGeometry.H * 0.3, 'K.O.', '#ffd76a');
        } else if (kickBossWin) {
          // 金锅大满贯：最后一口锅端上来，满屏金雨 + 大满贯。
          banner('大 满 贯');
          sfx('pot');
          var px = S.pot ? S.pot.x : S.pos.x + baseGeometry.W * 0.5;
          var py = S.pot ? S.pot.y - 80 : viewport().h - 90;
          fxPush({ type: 'flash', life: .38, a: .22 });
          fxPush({ type: 'ring', x: px, y: py, r1: 340, w: 15, life: 1.0 });
          fxPush({ type: 'ring', x: px, y: py, r1: 230, w: 8, life: .7 });
          fxPush({ type: 'char', ch: '满', x: Math.min(viewport().w - 110, px + 150), y: Math.max(110, py - 120), size: 120, life: 1.5, rot: .1 });
          for (var fi = 0; fi < 26; fi++) {
            fxPush({ type: 'ink', x: px + rnd(-80, 80), y: py - rnd(20, 150), ang: rnd(0, 6.28), spd: rnd(130, 420),
              r0: rnd(5, 14), r1: 1.5, life: rnd(.45, .95), seed: rnd(0, 999), dark: false, a: .85 });
          }
          for (var fj = 0; fj < 8; fj++) {
            fxPush({ type: 'streak', x: px + rnd(-80, 80), y: py - rnd(20, 120), ang: rnd(0, 6.28),
              len: rnd(110, 260), w: rnd(2, 5), life: rnd(.25, .55) });
          }
          later(1700, function () { showResult(true); });
        } else {
          banner('踢 飞');
          fxPush({ type: 'flash', life: .3, a: .2 });
        }
        if (!kickBossWin) later(S.mode === 'kick' ? 1200 : 1500, function () { showResult(true); });
      } else {
        playAction(F.FIGHT_ACTIONS.smug, 1);
        sfx('ding'); addShake(20);
        banner('倒 下');
        later(1200, function () { showResult(false); });
      }
      updateHud();
      updateHint();
      updateCursor();
    }

    function tick(dt, ts) {
      if (!active) return;
      if (feast && feast.active) { feastTick(dt, ts); return; }
      S.shake = Math.max(0, S.shake - dt * 90);

      if (!S.ended && !introOpen) {
        if (S.mode === 'fist' && S.holdCharging) {
          S.charge = fistCharge();
        }
        if (S.mode === 'kick' && S.charging) {
          S.meterPos += S.meterDir * dt / 0.8;
          if (S.meterPos >= 1) { S.meterPos = 1; S.meterDir = -1; }
          else if (S.meterPos <= 0) { S.meterPos = 0; S.meterDir = 1; }
        }

        var cfg = F.fightConfig(S.mode, S.variant);
        var aiOn = !cfg.ai || S.aiStarted;
        if (S.dmgBoostT > 0) S.dmgBoostT = Math.max(0, S.dmgBoostT - dt);
        if (S.frenzyT > 0) S.frenzyT = Math.max(0, S.frenzyT - dt);
        if (S.invuln > 0) S.invuln = Math.max(0, S.invuln - dt);
        if (S.tpWind > 0) {
          S.tpWind -= dt;
          if (S.tpWind <= 0) { S.tpWind = 0; teleport(); }
        }
        if (S.mode === 'fist' && S.combo > 0 && nowMs() - S.lastHit > S.comboWindow) S.combo = 0;

        if (S.staggering) {
          S.staggerT -= dt;
          if (S.staggerT <= 0 || S.staggerDmg >= F.FIGHT_EVENTS.launchThreshold) launchBoss();
        } else if (S.posture > 0) {
          S.posture = Math.max(0, S.posture - dt * 6);
        }

        if (aiOn && !S.flurry && !S.pos.flying && !S.pos.returning) updateBoss(dt);

        if (S.mode === 'fist' && S.bouncing) updateFistFlight(dt);
        if (S.mode === 'kick' && S.pos.flying) updateKickFlight(dt);
        if (!S.ended) updateProjectiles(dt);

        if (!S.ended && cfg.ai && S.aiStarted && !S.bs.immune && S.mode === 'fist') {
          S.nextMole -= dt;
          S.nextShell -= dt;
          if (S.nextMole <= 0 && (S.bs.state === 'idle' || S.bs.state === 'walk') && hasAtlasAction(F.FIGHT_ACTIONS.peek)) {
            S.nextMole = rnd(F.FIGHT_EVENTS.moleSlot[0], F.FIGHT_EVENTS.moleSlot[1]);
            bossMole();
          }
          if (S.nextShell <= 0 && (S.bs.state === 'idle' || S.bs.state === 'walk')) {
            S.nextShell = rnd(F.FIGHT_EVENTS.shellSlot[0], F.FIGHT_EVENTS.shellSlot[1]);
            bossShell();
          }
        }

        if (!S.ended && cfg.waves && aiOn) {
          S.waveT += dt;
          if (S.waveT >= F.FIGHT_EVENTS.waveMs / 1000 && S.wave < F.FIGHT_EVENTS.wavesMax) {
            S.wave++;
            S.waveT = 0;
            banner('第 ' + S.wave + ' 波');
            if (Math.random() < F.FIGHT_EVENTS.waveEventChance) rollEvent();
          }
        }

        if (S.mode === 'kick' && S.pos.returning && !S.pos.flying) updateKickReturn(dt);
      }

      applyPetPose();
      fxStep(ts);
      updateHud();
      updateCursor();
    }

    /* ============================================================
     * 输入
     * ============================================================ */
    function onPointerDown(evt) {
      if (!active || destroyed || introOpen || pointer) return;
      if (feast && feast.active) { feastPointerDown(evt); return; }
      if (S.ended) return;
      var target = evt.target;
      if (target && target.closest && target.closest('button[data-fg-act], .fg-result, .fg-panel')) return;
      if (typeof evt.button === 'number' && evt.button !== 0) return;
      hover.x = evt.clientX;
      hover.y = evt.clientY;
      hover.inside = true;
      updateCursor();
      try { evt.preventDefault(); } catch (_) { /* ignore */ }
      audio();
      if (S.proj.length && parryAt(evt.clientX, evt.clientY)) return;
      if (S.mole) {
        moleHit(evt.clientX, evt.clientY);
        return;
      }
      if (S.mode === 'kick') {
        if (S.pos.flying) {
          if (hitPet(evt.clientX, evt.clientY)) chaseKick(evt.clientX, evt.clientY);
          return;
        }
        if (S.pos.returning || S.flurry || S.charging) return;
        if (S.bs.state !== 'morph' && hitPet(evt.clientX, evt.clientY)) kickStart(evt);
        return;
      }
      if (S.bs.state !== 'morph' && hitPet(evt.clientX, evt.clientY)) {
        punch();
        if (!S.ended && S.bs.state !== 'launched' && S.bs.state !== 'blurred' && S.bs.state !== 'downed') {
          S.holdCharging = true;
          S.holdStart = nowMs();
          S.charge = 0;
          pointer = { id: evt.pointerId };
          try { layerEl.setPointerCapture(evt.pointerId); } catch (_) { /* ignore */ }
        }
      }
    }

    /**
     * 右键弹反（含左键按住蓄力时的第二键）。
     * 浏览器在左键已按下时不会再派发第二次 pointerdown（只发 mousedown），
     * 所以右键必须走 mousedown；否则“一边瞄准一边弹反”会完全收不到事件。
     */
    function onMouseDown(evt) {
      if (!active || destroyed || S.ended || introOpen) return;
      if (feast && feast.active) return;
      if (typeof evt.button === 'number' && evt.button === 2) {
        var target = evt.target;
        if (target && target.closest && target.closest('button[data-fg-act], .fg-result, .fg-panel')) return;
        hover.x = evt.clientX;
        hover.y = evt.clientY;
        hover.inside = true;
        audio();
        if (S.proj.length && parryAt(evt.clientX, evt.clientY)) {
          try { evt.preventDefault(); } catch (_) { /* ignore */ }
        }
        updateCursor();
      }
    }

    function onPointerMove(evt) {
      if (!active || destroyed) return;
      if (pointer && pointer.id !== undefined && evt.pointerId !== undefined && pointer.id !== evt.pointerId) return;
      hover.x = evt.clientX;
      hover.y = evt.clientY;
      hover.inside = true;
      if (feast && feast.active) { feastPointerMove(evt); updateCursor(); return; }
      if (S.mode === 'kick' && S.charging) {
        var c = petCenter();
        var dx = evt.clientX - c.x;
        var dy = evt.clientY - c.y;
        var len = Math.hypot(dx, dy);
        if (len > 14) { S.aimX = dx / len; S.aimY = dy / len; }
      }
      updateCursor();
    }

    /**
     * 游戏层盖住宿主 canvas 后，宿主的 pointer 光标逻辑收不到事件，必须由本层接管。
     * 光标与真正可点的判定保持同一套规则：能点击猪身/地鼠头/飞行食物时是 pointer，
     * 正在按住蓄力/瞄准时保持 pointer（拖出猪身也不掉），其余区域 default。
     * 结果卡/按钮仍由各自 CSS 决定（按钮本来就是 pointer）。
     */
    function isClickableAt(x, y) {
      if (!active || destroyed || S.ended || !S.playing || introOpen) return false;
      for (var i = S.proj.length - 1; i >= 0; i--) {
        var p = S.proj[i];
        if (p.mode === 'throw' && Math.hypot(x - p.x, y - p.y) <= p.r + 30) return true;
      }
      if (S.mole) {
        if (S.mole.pending) return false;
        return Math.hypot(x - S.mole.x, y - S.mole.y) <= 52;
      }
      if (S.bs.state === 'mole' || S.bs.state === 'morph') return false;
      if (S.mode === 'kick') {
        if (S.pos.flying) return hitPet(x, y);
        if (S.pos.returning || S.flurry) return false;
        if (S.kickMax > 0 && S.kicks >= S.kickMax) return false;
        return hitPet(x, y);
      }
      if (S.bs.state === 'blurred' || S.bs.state === 'downed') return false;
      return hitPet(x, y);
    }

    function updateCursor() {
      if (!layerEl || !layerEl.style) return;
      if (feast && feast.active) {
        var fc = feastCursorNow();
        if (layerEl.style.cursor !== fc) layerEl.style.cursor = fc;
        return;
      }
      var cursor = 'default';
      if (!S.ended && !introOpen && hover.inside) {
        if (S.charging || S.holdCharging || pointer || isClickableAt(hover.x, hover.y)) {
          cursor = 'pointer';
        }
      }
      if (layerEl.style.cursor !== cursor) layerEl.style.cursor = cursor;
    }

    function onPointerEnter(evt) {
      if (!active || destroyed) return;
      hover.x = evt.clientX;
      hover.y = evt.clientY;
      hover.inside = true;
      updateCursor();
    }

    function onPointerLeave() {
      hover.inside = false;
      updateCursor();
    }

    function onPointerUp(evt) {
      if (!active || destroyed) return;
      // 右键弹反的 pointerup 不能误触发左键松手（否则瞄准中右键会被当成“踢出去”）。
      if (typeof evt.button === 'number' && evt.button !== 0) return;
      if (pointer && pointer.id !== undefined && evt.pointerId !== undefined && pointer.id !== evt.pointerId) return;
      if (feast && feast.active) { feastPointerUp(evt); return; }
      if (S.mode === 'kick' && S.charging) {
        kickRelease();
      } else if (S.mode === 'fist' && S.holdCharging) {
        var c = fistCharge();
        S.holdCharging = false;
        S.charge = 0;
        if (c >= 0.15 && !S.ended) releaseCharge(c);
      }
      finishPointer();
      updateCursor();
    }

    function onPointerCancel(evt) {
      if (!active || destroyed) return;
      if (pointer && evt && evt.pointerId !== undefined && pointer.id !== evt.pointerId) return;
      if (feast && feast.active) { feastCancelInputs(); updateCursor(); return; }
      S.charging = false;
      S.holdCharging = false;
      S.charge = 0;
      S.meterPos = 0;
      if (refs.power) refs.power.style.display = 'none';
      finishPointer();
      updateCursor();
    }

    function finishPointer() {
      if (pointer && layerEl) {
        try { layerEl.releasePointerCapture(pointer.id); } catch (_) { /* ignore */ }
      }
      pointer = null;
    }

    function onContextMenu(evt) {
      try { evt.preventDefault(); evt.stopPropagation(); } catch (_) { /* ignore */ }
    }
    function onWinContextMenu(evt) {
      if (!active || destroyed) return;
      var path = null;
      try { path = evt.composedPath ? evt.composedPath() : null; } catch (_) { path = null; }
      if (path && path.indexOf(layerEl) < 0) return;
      try { evt.preventDefault(); evt.stopImmediatePropagation(); } catch (_) { /* ignore */ }
    }

    function onKeyDown(evt) {
      if (!active || destroyed) return;
      if (feast && feast.active) {
        if (evt && (evt.key === 'Escape' || evt.key === 'Esc')) {
          try { evt.preventDefault(); } catch (_) { /* ignore */ }
          if (feast.helpOpen) feastCloseHelp();
          else hostExit();
        }
        return;
      }
      if (evt && (evt.key === 'Escape' || evt.key === 'Esc')) {
        try { evt.preventDefault(); } catch (_) { /* ignore */ }
        if (introOpen) { closeIntro(); return; }
        hostExit();
      }
    }

    /** 游戏是整页接管态：滚轮不要穿透去滚下面的宿主页面。 */
    function onWheel(evt) {
      if (!active || destroyed) return;
      if (evt.target && evt.target.closest && evt.target.closest('.fg-feast-card,.fg-card')) return;
      try { evt.preventDefault(); } catch (_) { /* ignore */ }
    }

    /** 切走窗口/失焦时指针不会再 up：取消蓄力，避免回来后一直“按住”。 */
    function onBlur() {
      if (!active || destroyed) return;
      hover.inside = false;
      if (feast && feast.active) { feastOpenHelp(); feastCancelInputs(); updateCursor(); return; }
      if (S.charging || S.holdCharging) onPointerCancel();
      updateCursor();
    }

    function onResize() {
      if (!active || destroyed) return;
      try { refreshGeometry(); } catch (_) { /* ignore */ }
      resizeCanvas();
      if (feast && feast.active) { feastOnResize(); return; }
      if (!S.pos.flying) clampPos();
      var home = homeTopLeft();
      S.home.x = home.x;
      S.home.y = home.y;
      if (S.mode === 'kick' && S.variant === 'pure' && !S.ended) {
        if (!S.pos.flying && !S.pos.returning) {
          S.pos.x = home.x;
          S.pos.y = home.y;
        }
        if (!S.pos.flying || S.ring) prepareRing();
      }
      if (S.pot) {
        var range = potXRange();
        S.pot.r = F.FIGHT_NUMBERS.potRadius;
        S.pot.x = clamp(S.pot.x, range.min, range.max);
        S.pot.y = potFloorY();
      }
      aimPreview = null;
      updateHud();
    }

    function onClick(evt) {
      var btn = evt.target && evt.target.closest ? evt.target.closest('[data-fg-act]') : null;
      if (!btn) return;
      try { evt.preventDefault(); evt.stopPropagation(); } catch (_) { /* ignore */ }
      var act = btn.getAttribute('data-fg-act');
      if (feast && feast.active) {
        if (act === 'feast-help') { feastOpenHelp(); return; }
        if (act === 'feast-help-close') { feastCloseHelp(); return; }
        if (act === 'feast-exit') { hostExit(); return; }
        if (act === 'feast-again') { startRound('kick', 'boss'); return; }
        if (act === 'feast-pure') { startRound('kick', 'pure'); return; }
        if (act === 'feast-reward-retry') {
          if (feast.reward) feastRequestReward(feast.reward.total || feastTotalNow());
          return;
        }
        return;
      }
      if (act === 'intro-start') {
        closeIntro();
        return;
      }
      if (act === 'howto') {
        openHelp();
        return;
      }
      if (act === 'mode' || act === 'variant') {
        var value = btn.getAttribute('data-fg-value');
        if (act === 'mode') {
          if (value !== S.mode) startRound(value, S.variant);
        } else if (value !== S.variant) {
          startRound(S.mode, value);
        }
        return;
      }
      if (act === 'sound') {
        soundOn = !soundOn;
        writeSoundPref(soundOn);
        updateModeButtons();
        return;
      }
      if (act === 'exit' || act === 'quit') {
        hostExit();
        return;
      }
      if (act === 'again') {
        startRound(S.mode, S.variant);
        return;
      }
      if (act === 'switch') {
        startRound(S.mode === 'fist' ? 'kick' : 'fist', S.variant);
      }
    }

    function hasAtlasAction(name) {
      try { return !!(renderer && typeof renderer.hasAction === 'function' && renderer.hasAction(name)); }
      catch (_) { return false; }
    }

    function addShake(n) {
      if (!reduced) S.shake = Math.min(10, S.shake + n * .48);
    }

    function hitFeedback(dir) {
      try { renderer.squash(); } catch (_) { /* ignore */ }
      if (!reduced) {
        recoil = { start:nowMs(), dx:dir * 24 };
        setPetFilter('brightness(1.15) saturate(1.28) drop-shadow(0 0 5px #ffb142)');
        later(75, function () { if (!S.ended) setPetFilter(''); });
      }
      S.bs.lastHitDir = dir;
    }

    /* ============================================================
     * 老七拳
     * ============================================================ */
    function punch() {
      if (!active || !S.playing || S.mode !== 'fist' || S.ended) return;
      var t = nowMs();
      if (t < S.nextPunch) return;
      S.nextPunch = t + 84;

      var W = baseGeometry.W, H = baseGeometry.H;
      var px = S.pos.x + W * 0.52 + rnd(-26, 26);
      var py = S.pos.y + H * 0.34 + rnd(-18, 18);
      side = -side;
      var st = S.bs.state;

      if (st === 'tel' || st === 'attack') return;
      if (st === 'blurred') { comic(px, py, '追不上！', '#9aa4b2'); return; }
      if (st === 'downed') return;
      if (st === 'launched') { chaseHit(px, py); return; }
      if (S.invuln > 0 || S.bs.immune > 0) {
        comic(px, py, '扑空', '#9aa4b2');
        sfx('whoosh');
        return;
      }
      if (st === 'shell') {
        fxPunch(px, py, side, false, function () {
          sfx('clang'); addShake(5); spark(px, py, false);
          spawnDmg(px, py, '叮', '#9fd0ff', 24);
          renderer.squash();
        });
        S.combo = 0;
        return;
      }
      if (st === 'block') {
        fxPunch(px, py, side, false, function () {
          sfx('clang'); addShake(8); spark(px, py, false);
          spawnDmg(px, py, '被挡', '#9fd0ff', 26);
          renderer.squash();
        });
        S.bs.guard = (S.bs.guard || 0) + 1;
        S.combo = 0;
        if (S.bs.guard >= 3) {
          comic(px, py - 70, '破防！', '#ffd76a');
          startStagger();
        }
        return;
      }

      if (t - S.lastHit > S.comboWindow) S.combo = 0;
      S.lastHit = t;
      S.combo++;
      S.maxCombo = Math.max(S.maxCombo, S.combo);
      S.hits++;
      S.stars = Math.min(F.STAR_POWER, S.stars + 1);
      var heavy = S.combo % 7 === 0;
      var stag = S.staggering;
      var dmg = F.punchDamage(S.combo, Math.random, {
        dmgBoost: S.dmgBoostT > 0,
        stagger: stag,
      });
      S.dmg += dmg;
      if (!stag) addPosture(F.FIGHT_NUMBERS.postureOnLight);
      if (stag) S.staggerDmg = (S.staggerDmg || 0) + dmg;

      if (S.tpWind > 0) {
        S.tpWind = 0;
        S.bs.tpCd = 4;
        S.breaks = (S.breaks || 0) + 1;
        comic(px, py - 88, '打断瞬移！', '#ffd76a');
        addShake(12);
        sfx('heavy');
        // 必须先把状态从 teleport 拉出来：否则轻拳撞上 hurtCd 时，它会永久停在 teleport。
        if (!S.staggering && st !== 'ko') {
          S.bs.lastAct = 'hurt';
          bossSet('hurt', 0.4, true);
        }
      }

      if (!S.staggering && st !== 'ko') {
        if (heavy) {
          S.bs.lastAct = 'hurt';
          bossSet('hurt', 0.4, true);
        } else if (!(S.bs.hurtCd > 0)) {
          S.bs.hurtCd = 0.9;
          S.bs.lastAct = 'hurt';
          bossSet('hurt', 0.32, true);
        }
      }
      hitFeedback(side > 0 ? 1 : -1);

      fxPunch(px, py, side, heavy, function () {
        sfx(heavy ? 'heavy' : 'punch');
        spawnDmg(px - 86, py - 46 + (S.combo % 3) * 11,
          (stag ? '×2 ' : '') + '+' + dmg,
          stag ? '#ff9a4a' : (heavy ? '#ffd76a' : '#ffffff'),
          heavy ? 44 : 32);
        if (heavy) comic(px + 104, py - 86, pick(['啪！', '咚！', '砰！']), '#ffd76a');
      });

      S.aiStarted = S.aiStarted || F.fightConfig(S.mode, S.variant).ai;
      if (S.dmg >= S.winDmg) { finishRound(true); return; }
      updateHud();
    }

    function fistCharge() {
      return clamp((nowMs() - S.holdStart - 120) / 1000, 0, 1.25);
    }

    function releaseCharge(c) {
      if (!active || !S.playing || S.mode !== 'fist' || S.ended) return;
      var perfect = F.isPerfectCharge(c);
      var W = baseGeometry.W, H = baseGeometry.H;
      var px = S.pos.x + W * 0.52 + rnd(-14, 14);
      var py = S.pos.y + H * 0.34 + rnd(-10, 10);
      var st = S.bs.state;
      if (st === 'tel' || st === 'attack') {
        comic(S.pos.x + W * 0.5, S.pos.y + H * 0.1, '打空了', '#9aa4b2');
        return;
      }
      if (st === 'mole' || st === 'morph') return;
      if (S.bs.immune > 0 || S.invuln > 0) {
        comic(S.pos.x + W * 0.5, S.pos.y + H * 0.1, '扑空', '#9aa4b2');
        return;
      }
      side = -side;

      if (st === 'shell') {
        if (S.bs.shellPhase !== 'open' || c < 0.15) {
          spawnDmg(px, py, '叮', '#9fd0ff', 30);
          comic(px, py - 40, S.bs.shellPhase === 'open' ? '不够重' : '缝没开', '#9fd0ff');
          sfx('clang'); addShake(6);
          return;
        }
        fxPunch(px, py, side, true, function () {
          breakShell();
        });
        return;
      }

      var dmg = F.chargeDamage(c, perfect, { dmgBoost: S.dmgBoostT > 0 });
      if (st === 'downed' || st === 'launched' || st === 'blurred') return;
      var bonus = F.starPunch(S.stars, c);
      if (bonus) {
        S.stars = 0;
        S.starHits++;
        dmg += bonus;
        fxPush({ type: 'ring', x: px, y: py, r1: 230, w: 13, life: .48 });
        spark(px, py, true);
        addShake(15);
      }
      S.combo++;
      S.maxCombo = Math.max(S.maxCombo, S.combo);
      S.hits++;
      S.dmg += dmg;
      S.lastHit = nowMs();
      addPosture(10);
      if (S.tpWind > 0) {
        S.tpWind = 0;
        S.bs.tpCd = 4;
        S.breaks = (S.breaks || 0) + 1;
        comic(px, py - 88, '打断瞬移！', '#ffd76a');
        if (!S.staggering && st !== 'ko') {
          S.bs.lastAct = 'hurt';
          bossSet('hurt', 0.45, true);
        }
      }
      if (S.staggering) S.staggerDmg = (S.staggerDmg || 0) + dmg;
      hitFeedback(side > 0 ? 1 : -1);
      fxPunch(px, py, side, true, function () {
        sfx(perfect ? 'heavy' : 'punch');
        spawnDmg(px - 136, py - 108,
          (perfect ? '完美 ' : '') + '+' + dmg,
          perfect ? '#ffe08a' : '#ffd76a', perfect ? 36 : 32);
        comic(px + 112, py - 92, bonus ? '三星爆发！' : perfect ? '寸劲！' : '重拳！', '#ffd76a');
      });
      S.aiStarted = S.aiStarted || F.fightConfig(S.mode, S.variant).ai;
      if (S.dmg >= S.winDmg) { finishRound(true); return; }
      updateHud();
    }

    function addPosture(n) {
      if (S.mode !== 'fist' || S.ended || S.staggering || S.bouncing || S.bs.state === 'downed' || S.bs.immune > 0) return;
      if (!Number.isFinite(n) || n <= 0) return;
      S.posture = Math.min(100, (S.posture || 0) + n);
      if (S.posture >= 100) startStagger();
    }

    function startStagger() {
      if (S.ended || S.staggering || S.mode !== 'fist') return;
      S.bs.state = 'stagger';
      S.bs.t = 0;
      S.bs.guard = 0;
      S.bs.lastAct = 'stagger';
      S.staggering = true;
      S.staggerT = F.FIGHT_NUMBERS.staggerDuration;
      S.staggerDmg = 0;
      S.posture = 0;
      S.staggerCount = (S.staggerCount || 0) + 1;
      S.reticle = null;
      bossSet('stagger', 0, true);
      banner('破 防');
      sfx('ko');
      addShake(18);
      fxPush({ type: 'flash', life: .22, a: .16 });
      fxPush({ type: 'ring', x: S.pos.x + baseGeometry.W * .5, y: S.pos.y + baseGeometry.H * .5, r1: 240, w: 12, life: .7 });
      fxPush({ type: 'dust', x: S.pos.x + baseGeometry.W * .5, y: S.pos.y + baseGeometry.H * .85, life: .7, seed: rnd(0, 99) });
    }

    function launchBoss() {
      if (S.mode !== 'fist' || S.ended) return;
      S.staggering = false;
      S.staggerT = 0;
      S.staggerDmg = 0;
      S.bs.lastAct = 'launched';
      bossSet('launched', 0, true);
      var vp = viewport();
      var dir = S.pos.x + baseGeometry.W * .5 > vp.w * .5 ? -1 : 1;
      S.bouncing = { vx: dir * rnd(620, 820), vy: -rnd(380, 560), bounces: 0, t: 0, spin: dir * 340 };
      S.combo = 0;
      S.posture = 0;
      recoil = null;
      S.reticle = null;
      chaseHits = 0;
      lastChaseAt = 0;
      banner('打 飞 了');
      sfx('heavy');
      addShake(26);
      fxPush({ type: 'flash', life: .2, a: .2 });
    }

    function chaseHit(px, py) {
      if (S.ended) return;
      var t = nowMs();
      if (t - lastChaseAt < 110) return;
      lastChaseAt = t;
      chaseHits++;
      var dmg = F.chaseDamage(chaseHits);
      S.dmg += dmg;
      S.combo++;
      S.maxCombo = Math.max(S.maxCombo, S.combo);
      S.hits++;
      S.lastHit = t;
      if (S.staggering) S.staggerDmg = (S.staggerDmg || 0) + dmg;
      var sideC = (px > viewport().w * .5) ? 1 : -1;
      fxPunch(px, py, sideC, false, null);
      spawnDmg(px - 80, py - 40, '+' + dmg, '#ffd76a', 28);
      comic(px + 66, py - 80, '连打 ×' + chaseHits, '#ffd76a');
      spark(px, py, false);
      addShake(6);
      sfx('punch');
      renderer.squash();
      if (S.bouncing) { S.bouncing.vx *= 1.20; S.bouncing.vy *= 1.14; }
      if (S.dmg >= S.winDmg) { finishRound(true); return; }
      if (chaseHits >= F.FIGHT_EVENTS.chaseMax
        || (S.bouncing && Math.hypot(S.bouncing.vx, S.bouncing.vy) > 3000)) {
        S.bs.state = 'blurred';
        S.bs.t = 0.9;
        if (S.bouncing) { S.bouncing.vx *= 1.9; S.bouncing.vy *= 1.9; }
        comic(S.pos.x + baseGeometry.W * .5, S.pos.y + baseGeometry.H * .2, '追不上了！', '#ff8a5a');
        addShake(16);
        sfx('whoosh');
      }
      updateHud();
    }

    function updateFistFlight(dt) {
      var bo = S.bouncing;
      if (!bo || S.ended) return;
      var vp = viewport(), p = S.pos;
      var right = Math.max(0, vp.w - baseGeometry.W);
      var floor = Math.max(0, vp.h - baseGeometry.H - BOTTOM_LIMIT);
      var cy = baseGeometry.anchorY - 96 * baseScale;
      // 短步积分，追打加速后也按实际碰撞面反射；同一角落不重复计数。
      var steps = Math.max(1, Math.ceil(dt * 120)), step = dt / steps;
      for (var i = 0; i < steps; i++) {
        bo.t += step;
        p.x += bo.vx * step;
        p.y += (bo.vy + 950 * step) * step;
        bo.vy += 1900 * step;
        var contact = null;
        if (!right) { p.x = 0; }
        else if (p.x < 0 || p.x > right) {
          var sign = p.x < 0 ? 1 : -1;
          p.x = clamp(p.x, 0, right);
          bo.vx = sign * Math.max(420, Math.abs(bo.vx) * .92);
          contact = { x:p.x + baseGeometry.W / 2 - sign * baseGeometry.H * .30, y:p.y + cy, normal:sign > 0 ? 0 : Math.PI };
        }
        if (p.y < 0 || p.y > floor) {
          var ground = p.y > floor;
          p.y = ground ? floor : 0;
          bo.vy = ground ? -Math.abs(bo.vy) * .72 : Math.abs(bo.vy) * .9;
          contact = { x:p.x + baseGeometry.W / 2, y:p.y + cy + (ground ? 1 : -1) * baseGeometry.H * .28,
            normal:ground ? -Math.PI / 2 : Math.PI / 2 };
        }
        if (contact) {
          bo.bounces++;
          addShake(9);
          sfx('clang');
          fxPush({type:'rebound', x:contact.x, y:contact.y, angle:contact.normal, life:.38});
        }
        // 用身体半径把线速度换成角速度。反弹时保留惯性，再平滑反转。
        var spin = clamp(bo.vx / (96 * baseScale) * 180 / Math.PI, -820, 820);
        bo.spin += (spin - bo.spin) * (1 - Math.exp(-step * 12));
        p.rot += bo.spin * step;
        if (bo.bounces >= F.FIGHT_EVENTS.launchBounceMax || bo.t >= F.FIGHT_EVENTS.launchTimeMax) {
          landBoss();
          break;
        }
      }
    }

    function landBoss() {
      var bo = S.bouncing;
      if (!bo) return;
      var p = S.pos, vp = viewport();
      var floor = Math.max(0, vp.h - baseGeometry.H - BOTTOM_LIMIT);
      var duration = clamp(Math.sqrt(Math.max(0, floor - p.y) / 1300), .29, .66);
      var target = Math.round((p.rot + bo.spin * duration * .5) / 360) * 360;
      landing = { t:0, duration:duration, x:p.x, y:p.y, rot:p.rot, endRot:target,
        endX:clamp(p.x + bo.vx * duration * .34, 0, Math.max(0, vp.w - baseGeometry.W)) };
      S.bouncing = null;
      S.bs.state = 'downed';
      S.bs.t = 1.2;
      S.bs.lastAct = 'downed';
      chaseHits = 0;
    }

    function updateLanding(dt) {
      var a = landing, p = S.pos;
      a.t += dt;
      var t = Math.min(1, a.t / a.duration);
      var ease = 1 - (1 - t) * (1 - t);
      var floor = Math.max(0, viewport().h - baseGeometry.H - BOTTOM_LIMIT);
      p.x = a.x + (a.endX - a.x) * ease;
      p.y = a.y + (floor - a.y) * t * t;
      p.rot = a.rot + (a.endRot - a.rot) * ease;
      clampPos();
      if (t < 1) return;
      landing = null;
      p.rot = 0;
      fxPush({ type:'dust', x:petCenter().x, y:p.y + baseGeometry.anchorY, life:.4, seed:rnd(0,99) });
      playAction(F.FIGHT_ACTIONS.getup, 1);
    }

    /* ============================================================
     * 乐恩脚
     * ============================================================ */
    function isKickBoss() {
      return S.mode === 'kick' && S.variant === 'boss';
    }

    /** 纯揍/老七拳即时入账；金锅模式先记在“本脚”，进锅才结算，踢空作废。 */
    function earnKick(points) {
      if (isKickBoss()) S.kickPending += points;
      else S.score += points;
    }

    function potFloorY() {
      return viewport().h - 14;
    }

    /**
     * 金锅可落点范围：猪的落地中心只能在 [W/2, 屏宽-W/2] 内，
     * 所以锅心必须落在这个范围外扩 r 之内，否则会出现“踢到天边也进不了锅”的死位。
     * 同时让锅身在屏幕内、且不正好压在猪的出生点上（出生时不在锅里）。
     */
    function potXRange() {
      var vp = viewport();
      var W = baseGeometry.W;
      var r = F.FIGHT_NUMBERS.potRadius;
      var cMin = W * 0.5;
      var cMax = Math.max(cMin, vp.w - W * 0.5);
      var minX = Math.max(cMin - r + 36, r + 18);
      var maxX = Math.min(cMax + r - 36, vp.w - r - 18);
      if (maxX < minX) { minX = cMin; maxX = Math.max(cMin, cMax); }
      return { min: minX, max: maxX };
    }

    /** 在可达范围随机摆一口金锅：避开猪的出生位和上一口锅，保证每道菜都得重新瞄。 */
    function placePot() {
      var vp = viewport();
      var W = baseGeometry.W;
      var r = F.FIGHT_NUMBERS.potRadius;
      var range = potXRange();
      var prevX = S.pot ? S.pot.x : null;
      var homeX = S.home.x + W * 0.5;
      var minHome = Math.min(100, vp.w * 0.12);
      var prevGap = Math.min(240, vp.w * 0.32);
      var chosen = null;
      for (var i = 0; i < 40; i++) {
        var x = rnd(range.min, range.max);
        var prevOk = prevX === null || Math.abs(x - prevX) >= prevGap;
        var homeOk = Math.abs(x - homeX) >= minHome;
        if (prevOk && homeOk) { chosen = x; break; }
        if (chosen === null) chosen = x;
      }
      if (chosen === null) chosen = rnd(range.min, range.max);
      S.pot = { x: chosen, y: potFloorY(), r: r };
      potHitAt = 0;
      potMissAt = 0;
      aimPreview = null;
      return S.pot;
    }

    function prepareRing() {
      var shot = S.kicks - (S.pos.flying || S.flurry ? 1 : 0);
      S.ring = F.kickRing(S.home, baseGeometry, viewport(), BOTTOM_LIMIT, shot);
    }

    function kickStart(evt) {
      if (!active || !S.playing || S.mode !== 'kick' || S.ended || S.flurry || S.charging) return;
      if (S.pos.flying) return;
      if (S.pos.returning || (S.kickMax > 0 && S.kicks >= S.kickMax)) return;
      S.charging = true;
      S.meterPos = 0;
      S.meterDir = 1;
      S.aimX = S.ring && S.ring.x < petCenter().x ? -0.85 : 0.85;
      S.aimY = -0.5;
      pointer = { id: evt && evt.pointerId };
      if (evt && layerEl) {
        try { layerEl.setPointerCapture(evt.pointerId); } catch (_) { /* ignore */ }
      }
    }

    function launchVelocity(power, perfect, ax, ay) {
      var speed = (620 + power * 1520) * (perfect ? 1.28 : 1);
      return { vx: ax * speed, vy: Math.min(ay, -0.15) * speed * 0.85 };
    }

    function kickRelease() {
      if (!active || !S.charging || S.mode !== 'kick' || S.ended) return;
      S.charging = false;
      if (refs.power) refs.power.style.display = 'none';
      var power = clamp(S.meterPos, 0.18, 1);
      var perfect = power >= 0.78 && power <= 0.92;
      var ax = S.aimX, ay = S.aimY;
      if (Math.abs(ax) < 0.01 && Math.abs(ay) < 0.01) { ax = 1; ay = -0.35; }
      var ang = Math.atan2(ay, ax);
      var c = petCenter();
      S.flurry = true;
      S.kicks++;
      if (S.kickMax > 0) S.kicks = Math.min(S.kicks, S.kickMax);
      S.bounces = 0;
      wallHits = 0;
      S.settleT = 0;
      S.kickPending = 0;
      earnKick(F.FIGHT_SCORE.kickBase);
      S.lastHit = nowMs();
      if (perfect) {
        earnKick(F.FIGHT_SCORE.kickPerfect);
        spawnDmg(c.x, c.y - 74, '完美 +80', '#ffd76a', 30);
        fxPush({ type: 'ring', x: c.x, y: c.y, r1: 190, w: 10, life: .5 });
        addShake(8);
        sfx('ding');
      }
      S.reticle = null;
      S.tpWind = 0;
      updateHud();
      fxKickFlurry(c.x, c.y, ang);
      later(440, function () {
        if (S.ended) return;
        S.flurry = false;
        var velocity = launchVelocity(power, perfect, ax, ay);
        kickTime = 0;
        S.pos.flying = true;
        S.pos.vx = velocity.vx;
        S.pos.vy = velocity.vy;
        S.pos.rot = 0;
        S.bs.state = 'launched';
        S.bs.t = 0;
        S.reticle = null;
        S.bs.lastAct = 'launched';
        if (F.fightConfig(S.mode, S.variant).ai) S.aiStarted = true;
        playAction(F.FIGHT_ACTIONS.air, 1);
        sfx('whoosh');
        addShake(10);
        updateHud();
      });
    }

    function chaseKick(x, y) {
      if (!S.pos.flying || S.ended) return;
      S.pos.vx *= 1.12;
      S.pos.vy = Math.min(S.pos.vy, 0) - 620;
      earnKick(F.FIGHT_SCORE.chaseKick);
      S.lastHit = nowMs();
      sfx('heavy');
      addShake(10);
      var tx = S.pos.x + baseGeometry.W * .5;
      var ty = S.pos.y + baseGeometry.H * .35;
      spawnDmg(tx, ty, '追踢 +90', '#9fe0ff', 26);
      fxPush({ type: 'foot', x: tx, y: ty, rot: Math.atan2(S.pos.vy, S.pos.vx), life: .2, sc: .95 });
      fxPush({ type: 'ring', x: tx, y: ty, r1: 120, w: 7, life: .4 });
      for (var q = 0; q < 8; q++) {
        fxPush({ type: 'ink', x: tx, y: ty, ang: rnd(0, 6.28), spd: rnd(120, 320),
          r0: rnd(5, 12), r1: 2, life: rnd(.25, .45), seed: rnd(0, 999), dark: Math.random() < .4 });
      }
      renderer.squash();
      updateHud();
    }

    // 预览和实踢共享积分步长，碰壁、触地摩擦不随屏幕刷新率改变。
    function advanceKick(p, dt) {
      p.vy += KICK_GRAV * dt;
      p.vx *= (1 - 0.28 * dt);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }

    function updateKickFlight(dt) {
      kickTime += dt;
      var vp = viewport();
      while (kickTime >= KICK_STEP && S.pos.flying && !S.ended) {
        kickTime -= KICK_STEP;
        stepKickFlight(KICK_STEP, vp);
      }
    }

    function stepKickFlight(dt, vp) {
      var before = petCenter(), p = S.pos;
      advanceKick(p, dt);
      p.rot += (clamp(p.vx / 45, -38, 38) - p.rot) * dt * 12;
      S.airTotal += dt;
      earnKick(dt * F.FIGHT_SCORE.airPerSecond);
      var bd = {
        left: 0, right: Math.max(0, vp.w - baseGeometry.W),
        top: 0, floor: Math.max(0, vp.h - baseGeometry.H - BOTTOM_LIMIT),
      };
      if (p.x < bd.left) { p.x = bd.left; p.vx = Math.abs(p.vx) * 0.78; kickWallHit(8, p.y + baseGeometry.H * .5, Math.abs(p.vx)); }
      if (p.x > bd.right) { p.x = bd.right; p.vx = -Math.abs(p.vx) * 0.78; kickWallHit(vp.w - 8, p.y + baseGeometry.H * .5, Math.abs(p.vx)); }
      if (p.y < bd.top) { p.y = bd.top; p.vy = Math.abs(p.vy) * 0.78; kickWallHit(p.x + baseGeometry.W * .5, 8, Math.abs(p.vy)); }
      if (p.y > bd.floor) {
        p.y = bd.floor;
        // 第一跳保留追踢机会，之后迅速收住，避免一次轻点就靠地板弹十几次刷满分。
        if (Math.abs(p.vy) > 160 && (isKickBoss() || S.bounces < 3)) {
          p.vy = -Math.abs(p.vy) * 0.78;
          // 自然落地保留弹跳和追踢时间，不再把地板连弹算作多次撞墙。
          S.bounces++;
          var floorX = p.x + baseGeometry.W / 2;
          fxPush({ type:'dust', x:floorX, y:vp.h - 18, life:.34, seed:rnd(0,99) });
          if (!reduced) fxPush({ type:'rebound', x:floorX, y:vp.h - 20, angle:-Math.PI/2, life:.24 });
          addShake(4);
          sfx('wall');
        } else {
          p.vy = 0;
        }
        p.vx *= !isKickBoss() && S.bounces >= 3 ? 0.6 : 0.86;
      }
      if (S.ring && F.crossesRing(S.ring, before, petCenter())) {
        var ring = S.ring;
        S.ring = null;
        S.ringsHit++;
        earnKick(ring.points);
        spark(ring.x, ring.y, true);
        sfx('ding');
        spawnDmg(ring.x, ring.y, '穿环 +' + ring.points, '#ffd76a', 34);
        fxPush({ type: 'ring', x: ring.x, y: ring.y, r1: 132, w: 8, life: .38 });
      }
      var speed = Math.hypot(p.vx, p.vy);
      if (p.y >= bd.floor - 1 && speed < 70) {
        S.settleT += dt;
        if (S.settleT > 0.22) settleKick();
      } else {
        S.settleT = 0;
      }
    }

    function kickWallHit(x, y, impact) {
      S.bounces++;
      wallHits++;
      var gain = Math.round(F.FIGHT_SCORE.wall * Math.max(0.35, 1 - wallHits * 0.12));
      earnKick(gain);
      sfx('wall');
      addShake(clamp(impact / 40, 6, 20));
      addCrack(x, y);
      var normal = y <= 8 ? Math.PI / 2 : x <= 8 ? 0 : Math.PI;
      if (!reduced) fxPush({ type:'rebound', x:x, y:y, angle:normal, life:.36 });
      comic(x + 130 * Math.cos(normal), y + 114 * Math.sin(normal), pick(['咚！', '哐！', '砰！']), '#ffd76a');
      spawnDmg(x, y, '+' + gain, '#ffd76a', 26);
      fxPush({ type: 'ring', x: x, y: y, r1: 90, w: 6, life: .4 });
      for (var i = 0; i < 6; i++) {
        fxPush({ type: 'ink', x: x, y: y, ang: rnd(0, 6.28), spd: rnd(60, 180),
          r0: rnd(6, 14), r1: 2, life: rnd(.25, .5), seed: rnd(0, 999), dark: true });
      }
      fxPush({ type: 'dust', x: x, y: y, life: .4, seed: rnd(0, 99) });
      updateHud();
    }

    function settleKick() {
      S.pos.flying = false;
      S.pos.vx = 0;
      S.pos.vy = 0;
      S.pos.rot = 0;
      S.settleT = 0;
      S.bs.t = 0;
      if (isKickBoss()) {
        resolveKickLanding();
        return;
      }
      if (S.kicks >= S.kickMax) {
        finishRound(true);
        return;
      }
      S.bs.state = 'idle';
      S.bs.t = 3;
      S.bs.lastAct = '';
      S.pos.returning = true;
      prepareRing();
      S.reticle = null;
      playAction(F.FIGHT_ACTIONS.sigh, 1);
      clampPos();
    }

    /**
     * 金锅大满贯的落点判定：
     *   · 进锅：本脚待结算踢技分 + 上菜/一杆/干净奖励一并入账；3 锅即 KO；
     *   · 没进：本脚分数作废（不惩罚爱心，但食物还在飞），猪得意一下再回原位，锅不动，可再踢。
     */
    function resolveKickLanding() {
      var pot = S.pot;
      var pigX = S.pos.x + baseGeometry.W * 0.5;
      var hit = !!pot && Math.abs(pigX - pot.x) <= pot.r;
      S.reticle = null;
      S.flurry = true;
      S.bs.t = 3;
      S.bs.lastAct = '';
      S.bs.state = 'idle';

      if (!hit) {
        // 没进：不扣心、锅不动、当前弹幕清掉；只冻结 0.42s 给一个明确的“没进”横幅，
        // 随后猪直接 poof 回原位（不再滑行），玩家马上可以再踢一脚。
        S.potMisses++;
        S.kickPending = 0;
        S.proj = [];
        S.reticle = null;
        potResolve = 'miss';
        potMissAt = nowMs();
        playAction(F.FIGHT_ACTIONS.smug, 1);
        sfx('miss');
        addShake(4);
        banner('没 进');
        spawnDmg(pigX, S.pos.y - 42, '本脚不计分', '#aeb9cc', 24);
        if (pot) fxPush({ type: 'ring', x: pot.x, y: pot.y - 72, r1: 150, w: 5, life: .42 });
        updateHud();
        var missX = pigX, missY = S.pos.y + baseGeometry.H * 0.55;
        later(420, function () {
          if (S.ended || !active || destroyed) return;
          poof(missX, missY, false);
          potResolve = '';
          S.flurry = false;
          S.pos.flying = false;
          S.pos.returning = false;
          S.pos.vx = 0; S.pos.vy = 0; S.pos.rot = 0;
          S.pos.x = S.home.x;
          S.pos.y = S.home.y;
          S.bs.state = 'idle';
          S.bs.t = rnd(0.5, 0.8);
          S.bs.atkCd = Math.max(S.bs.atkCd || 0, 1.2);
          S.bs.lastAct = '';
          S.reticle = null;
          playAction(F.FIGHT_ACTIONS.idle, 1);
          poof(S.pos.x + baseGeometry.W * 0.5, S.pos.y + baseGeometry.H * 0.55, false);
          setPetOpacity(1);
          setPetFilter('');
          updateHud();
          updateHint();
          updateCursor();
        });
        return;
      }

      var firstTry = S.potMisses === 0;
      var clean = S.bounces === 0;
      var pending = Math.max(0, Math.round(S.kickPending || 0));
      var bonus = F.potBonus(firstTry, clean);
      S.kickPending = 0;
      S.potMisses = 0;
      S.pots++;
      S.score += pending + bonus;
      potResolve = 'hit';
      potHitAt = nowMs();
      S.proj = [];
      S.reticle = null;
      S.bs.t = 3;
      S.bs.lastAct = '';
      S.bs.state = 'idle';
      playAction(F.FIGHT_ACTIONS.sigh, 1);

      var px = pot.x, py = pot.y;
      var finalPot = S.pots >= S.potGoal;
      sfx('pot');
      sfx('ding');
      addShake(finalPot ? 22 : 16);
      fxPush({ type: 'flash', life: .24, a: .16 });
      fxPush({ type: 'ring', x: px, y: py - 74, r1: 250, w: 11, life: .7 });
      fxPush({ type: 'ring', x: px, y: py - 74, r1: 160, w: 6, life: .45 });
      fxPush({ type: 'burst', x: px, y: py - 86, r: 120, life: .22 });
      for (var i = 0; i < 18; i++) {
        fxPush({ type: 'ink', x: px + rnd(-48, 48), y: py - 84, ang: rnd(-2.6, -0.5), spd: rnd(130, 380),
          r0: rnd(5, 13), r1: 1.5, life: rnd(.4, .85), seed: rnd(0, 999), dark: false, a: .8 });
      }
      for (var j = 0; j < 6; j++) {
        fxPush({ type: 'streak', x: px + rnd(-30, 30), y: py - 92, ang: rnd(-2.6, -0.5), len: rnd(100, 220),
          w: rnd(2, 5), life: rnd(.22, .42) });
      }
      // 分数拆开飘在锅口上方：上菜底分 / 本脚踢技 / 一杆上菜 · 干净利落（零反弹）
      spawnDmg(px, py - 252, '上菜 +' + F.FIGHT_SCORE.pot, '#ffd76a', 38);
      if (pending > 0) spawnDmg(px, py - 216, '本脚 +' + pending, '#9fe0ff', 25);
      var bonusBits = [];
      if (firstTry) bonusBits.push('一杆上菜 +' + F.FIGHT_SCORE.potFirstTry);
      if (clean) bonusBits.push('干净利落 +' + F.FIGHT_SCORE.potClean);
      if (bonusBits.length) spawnDmg(px, py - 180, bonusBits.join(' · '), '#b8ffb6', 24);
      if (!finalPot) banner(firstTry ? '一 杆 上 菜' : '上 菜');
      updateHud();

      if (finalPot) {
        finishRound(true);
        return;
      }

      var oldPot = { x: px, y: py };
      later(1250, function () {
        if (S.ended || !active || destroyed) return;
        potResolve = '';
        S.potMisses = 0;
        S.pos.returning = false;
        S.pos.flying = false;
        S.pos.vx = 0; S.pos.vy = 0; S.pos.rot = 0;
        S.pos.x = S.home.x; S.pos.y = S.home.y;
        S.flurry = false;
        S.bs.state = 'idle';
        S.bs.t = rnd(0.55, 0.95);
        S.bs.atkCd = Math.max(S.bs.atkCd || 0, 1.2);
        S.reticle = null;
        S.proj = [];
        playAction(F.FIGHT_ACTIONS.idle, 1);
        setPetOpacity(1);
        setPetFilter('');
        poof(oldPot.x, oldPot.y - 80, false);
        placePot();
        if (S.pot) {
          poof(S.pot.x, S.pot.y - 80, false);
          fxPush({ type: 'ring', x: S.pot.x, y: S.pot.y - 78, r1: 220, w: 8, life: .7 });
          comic(S.pot.x, S.pot.y - 196, '下一道！', '#ffd76a');
        }
        sfx('ding');
        updateHud();
        updateHint();
        updateCursor();
      });
    }

    function updateKickReturn(dt) {
      var k = Math.min(1, dt * 6);
      S.pos.x += (S.home.x - S.pos.x) * k;
      S.pos.y += (S.home.y - S.pos.y) * k;
      S.pos.rot *= (1 - k);
      if (Math.abs(S.pos.x - S.home.x) < 1 && Math.abs(S.pos.y - S.home.y) < 1) {
        S.pos.x = S.home.x;
        S.pos.y = S.home.y;
        S.pos.rot = 0;
        S.pos.returning = false;
        S.bs.state = 'idle';
        S.bs.t = rnd(0.35, 0.8);
        bossSet('idle', S.bs.t, true);
      }
    }

    /* ============================================================
     * Boss 状态机
     * ============================================================ */
    function bossCenter() {
      return { x: S.pos.x + baseGeometry.W * 0.5, y: S.pos.y + baseGeometry.H * 0.42 };
    }

    function foodKind(wave) {
      if (S.mode === 'kick' && S.variant === 'boss') {
        // 金锅模式：金锅本身用 hotpot 图，飞来的食材只用玉米/煎饼，避免和锅看混。
        var kb = ['corn', 'jianbing', 'corn'];
        return kb[Math.min(kb.length - 1, S.pots)] || 'corn';
      }
      var kinds = ['corn', 'jianbing', 'hotpot'];
      return kinds[Math.min(kinds.length - 1, Math.floor((wave - 1) / 2))] || 'corn';
    }

    function pickReticle() {
      var vp = viewport();
      return {
        x: vp.w * (0.20 + Math.random() * 0.26),
        y: vp.h * (0.38 + Math.random() * 0.24),
        r: 62, t: 0, life: 0.62, hit: false,
      };
    }

    function bossSet(state, t, restart) {
      if (S.ended && state !== 'ko') return;
      if (S.bs.state === state && !restart) {
        S.bs.t = t || 0;
        return;
      }
      S.bs.state = state;
      S.bs.t = t || 0;
      var action = null;
      if (state === 'idle') action = F.FIGHT_ACTIONS.idle;
      else if (state === 'walk') action = F.FIGHT_ACTIONS.walk;
      else if (state === 'block') action = F.FIGHT_ACTIONS.block;
      else if (state === 'hurt') action = F.FIGHT_ACTIONS.hurt;
      else if (state === 'tel') action = F.FIGHT_ACTIONS.windup;
      else if (state === 'attack') action = F.FIGHT_ACTIONS.attack;
      else if (state === 'stagger') action = F.FIGHT_ACTIONS.stagger;
      else if (state === 'shell') action = F.FIGHT_ACTIONS.shell;
      else if (state === 'tumble') action = F.FIGHT_ACTIONS.tumble;
      else if (state === 'launched') action = F.FIGHT_ACTIONS.tumble;
      else if (state === 'downed') action = F.FIGHT_ACTIONS.getup;
      else if (state === 'mole') action = F.FIGHT_ACTIONS.peek;
      else if (state === 'ko') action = F.FIGHT_ACTIONS.ko;
      if (state === 'idle') setPetOpacity(1);
      if (state === 'ko') setPetFilter('');
      if (action) playAction(action, state === 'tel' ? 0.75 : (state === 'ko' ? 0.55 : 1));
    }

    function bossWalkTo() {
      var vp = viewport();
      var W = baseGeometry.W;
      var center = S.pos.x + W * 0.5;
      var tx;
      if (center > vp.w * 0.5) tx = vp.w * (0.02 + Math.random() * 0.16);
      else tx = vp.w * (0.60 + Math.random() * 0.34);
      tx = clamp(tx, 0, Math.max(0, vp.w - W));
      S.bs.tx = tx;
      S.bs.dir = tx >= S.pos.x ? 1 : -1;
      S.bs.walkT = 0;
      S.bs.lastAct = 'walk';
      bossSet('walk', 0);
      later(120, function () {
        if (S.ended || S.bs.state !== 'walk') return;
        fxPush({ type: 'dust', x: S.pos.x + baseGeometry.W * .5, y: S.pos.y + baseGeometry.H * .92, life: .45, seed: rnd(0, 99) });
      });
    }

    function bossDecide() {
      if (S.ended) return;
      var cfg = F.fightConfig(S.mode, S.variant);
      if (!cfg.ai) {
        if (S.mode === 'kick' && S.ring) { S.bs.t = 1; return; }
        bossWalkTo(); return;
      }
      var t = nowMs();
      var charging = S.mode === 'kick' ? S.charging : (S.holdCharging && S.charge > 0.3);
      var idlePlayer = t - (S.lastHit || 0) > 2500;
      var pool = F.bossActionPool({
        mode: S.mode,
        variant: S.variant,
        combo: S.combo,
        charging: charging,
        idlePlayer: idlePlayer,
        angry: (S.parryStreak || 0) >= 2,
        atkCd: S.bs.atkCd,
        blkCd: S.bs.blkCd,
        tpCd: S.mode === 'kick' ? 999 : S.bs.tpCd,
        lastAct: S.bs.lastAct,
      });
      var chosen = F.pickBossAction(pool, Math.random());
      S.bs.lastAct = chosen;
      if (chosen === 'attack') { bossTelegraph(); return; }
      if (chosen === 'block') { bossBlock(); return; }
      if (chosen === 'teleport') { startTeleport(); return; }
      // 金锅模式 Boss 永远不游走：玩家在瞄准/读屏时，猪不能自己挪位置。
      if (S.mode === 'kick' && S.variant === 'boss') { bossSet('idle', rnd(0.55, 0.9), true); return; }
      // 乐恩脚纯揍蓄力时也不游走，避免瞄准目标自己跑。
      if (S.mode === 'kick' && S.charging) { bossSet('idle', 0.25, true); return; }
      bossWalkTo();
    }

    function bossBlock() {
      S.bs.lastAct = 'block';
      S.bs.guard = 0;
      S.bs.lastAct = 'block';
      S.bs.blkCd = 6.5;
      bossSet('block', 1.25, true);
      fxPush({ type: 'ring', x: S.pos.x + baseGeometry.W * .5, y: S.pos.y + baseGeometry.H * .45, r1: 150, w: 5, life: .3 });
    }

    function bossTelegraph() {
      var W = baseGeometry.W, H = baseGeometry.H;
      S.bs.lastAct = 'attack';
      S.reticle = pickReticle();
      // 金锅模式：每进一锅 Boss 更急（cd 2.4 → 2.0 → 1.6，留出瞄准/弹反窗口）；老七拳仍按波次。
      S.bs.atkCd = (S.mode === 'kick' && S.variant === 'boss')
        ? Math.max(1.0, 2.4 - S.pots * 0.4) * (S.frenzyT > 0 ? 0.55 : 1)
        : Math.max(1.2, 2.2 - S.wave * 0.1) * (S.frenzyT > 0 ? 0.55 : 1);
      bossSet('tel', 0.62, true);
      sfx('whoosh');
      comic(S.pos.x + W * 0.5, S.pos.y + H * 0.02, '!', '#ff5a3c');
      addShake(4);
    }

    function throwFood(target, speed, kind) {
      var c = bossCenter();
      var ang = Math.atan2(target.y - c.y, target.x - c.x);
      S.proj.push({
        mode: 'throw', kind: kind || foodKind(S.wave),
        x: c.x, y: c.y, vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed,
        r: 32, t: 0, life: 2.2,
        d0: Math.max(1, Math.hypot(target.x - c.x, target.y - c.y)),
        target: { x: target.x, y: target.y },
        rot: rnd(-.3, .3), spin: rnd(-8, 8),
      });
    }

    function bossFire() {
      if (S.ended) return;
      var r = S.reticle;
      if (!r) { bossSet('idle', 0.35, true); return; }
      var kickBoss = S.mode === 'kick' && S.variant === 'boss';
      var speed = kickBoss ? (1000 + S.pots * 60) : (1050 + S.wave * 45);
      throwFood(r, speed);
      S.bs.lastAct = 'attack';
      bossSet('attack', 1.0, true);
      sfx('whoosh');
      try { renderer.squash(); } catch (_) { /* ignore */ }
      // 金锅：0/1/2 锅 → 1/2/3 连发；老七拳按波次 1/2/3 连发。
      var extra = S.mode === 'fist' ? (S.wave >= 5 ? 2 : (S.wave >= 3 ? 1 : 0)) : (kickBoss ? S.pots : 0);
      for (var i = 0; i < extra; i++) {
        (function (k) {
          later(200 + k * 190, function () {
            if (S.ended || S.bs.state === 'ko') return;
            if (S.mode === 'kick' && (S.flurry || S.pos.flying || S.pos.returning || potResolve)) return;
            var r2 = pickReticle();
            throwFood(r2, kickBoss ? (1000 + S.pots * 60) : (1000 + S.wave * 45));
            if (!S.reticle) S.reticle = r2;
            sfx('whoosh');
          });
        })(i);
      }
    }

    function startTeleport() {
      if (S.ended || S.tpWind > 0 || S.invuln > 0) return;
      S.bs.lastAct = 'teleport';
      S.tpWind = F.FIGHT_EVENTS.teleportWind;
      S.bs.state = 'teleport';
      S.bs.t = F.FIGHT_EVENTS.teleportWind;
      S.reticle = null;
      playAction(F.FIGHT_ACTIONS.idle, 1);
      sfx('clang');
      fxPush({ type: 'ring', x: S.pos.x + baseGeometry.W * .5, y: S.pos.y + baseGeometry.H * .5, r1: 170, w: 5, life: .34 });
      for (var k = 0; k < 5; k++) {
        fxPush({ type: 'ink', x: S.pos.x + baseGeometry.W * .5, y: S.pos.y + baseGeometry.H * .5,
          ang: rnd(0, 6.28), spd: rnd(40, 120), r0: rnd(5, 10), r1: 2,
          life: rnd(.2, .35), seed: rnd(0, 999), dark: true, a: .5 });
      }
    }

    function teleport() {
      if (S.ended) return;
      S.invuln = F.FIGHT_EVENTS.teleportInvuln;
      S.bs.tpCd = 5;
      S.bs.state = 'idle';
      S.bs.t = 0.5;
      S.bs.lastAct = '';
      S.tpWind = 0;
      var vp = viewport();
      S.pos.x = clamp(rnd(vp.w * 0.06, vp.w * 0.62), 0, Math.max(0, vp.w - baseGeometry.W));
      S.pos.y = clamp(rnd(vp.h * 0.03, vp.h * 0.24), 0, Math.max(0, vp.h - baseGeometry.H - BOTTOM_LIMIT));
      clampPos();
      S.home.x = S.pos.x;
      S.home.y = S.pos.y;
      bossSet('idle', 0.5, true);
      sfx('whoosh');
      var nx = S.pos.x + baseGeometry.W * .5, ny = S.pos.y + baseGeometry.H * .5;
      for (var j = 0; j < 8; j++) {
        fxPush({ type: 'ink', x: nx, y: ny, ang: rnd(0, 6.28), spd: rnd(60, 190),
          r0: rnd(6, 14), r1: 2, life: rnd(.3, .5), seed: rnd(0, 999), dark: true, a: .6 });
      }
      fxPush({ type: 'ring', x: nx, y: ny, r1: 210, w: 8, life: .42 });
      fxPush({ type: 'flash', life: .18, a: .16 });
    }

    function parryAt(x, y) {
      for (var i = S.proj.length - 1; i >= 0; i--) {
        var p = S.proj[i];
        if (p.mode !== 'throw') continue;
        if (Math.hypot(x - p.x, y - p.y) > p.r + 30) continue;
        S.proj.splice(i, 1);
        S.deflects++;
        S.parryStreak = (S.parryStreak || 0) + 1;
        if (S.mode === 'kick') S.score += F.FIGHT_SCORE.parry;
        var remain = Math.hypot(p.target.x - p.x, p.target.y - p.y);
        var perfect = F.isPerfectParry(remain, p.d0);
        if (perfect && S.mode === 'fist') S.stars = F.STAR_POWER;
        if (S.mode === 'fist') addPosture(perfect ? 34 : 20);
        var c = bossCenter();
        var ang = Math.atan2(c.y - p.y, c.x - p.x);
        var sp = 1500;
        S.proj.push({
          mode: 'back', perfect: perfect, kind: p.kind,
          x: p.x, y: p.y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp,
          r: 30, t: 0, life: 1.2, rot: 0, spin: 16,
        });
        if (!S.proj.some(function (q) { return q.mode === 'throw'; })) S.reticle = null;
        spark(p.x, p.y, perfect);
        sfx(perfect ? 'clang' : 'punch');
        addShake(perfect ? 12 : 6);
        comic(p.x, p.y - 46, perfect ? '完美格挡' : '格挡', perfect ? '#ffd76a' : '#9fe0ff');
        updateHud();
        return true;
      }
      return false;
    }

    function updateProjectiles(dt) {
      if (S.ended) return;
      for (var i = S.proj.length - 1; i >= 0; i--) {
        var p = S.proj[i];
        p.t += dt;
        p.rot += p.spin * dt;
        if (p.t > p.life) { S.proj.splice(i, 1); continue; }
        if (p.mode === 'throw') {
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          var d = Math.hypot(p.target.x - p.x, p.target.y - p.y);
          if (d < 30 + Math.hypot(p.vx, p.vy) * dt) {
            S.proj.splice(i, 1);
            S.reticle = null;
            impactAt(p.target.x, p.target.y);
            hurtPlayer();
            if (S.ended) return;
          }
        } else {
          var cc = bossCenter();
          var ang2 = Math.atan2(cc.y - p.y, cc.x - p.x);
          var spd2 = Math.hypot(p.vx, p.vy) || 1400;
          p.vx = Math.cos(ang2) * spd2;
          p.vy = Math.sin(ang2) * spd2;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          var d2 = Math.hypot(cc.x - p.x, cc.y - p.y);
          if (d2 < 54 + spd2 * dt) {
            S.proj.splice(i, 1);
            bossTakeThrow(p);
          }
        }
      }
    }

    function bossTakeThrow(p) {
      if (S.ended) return;
      // 已经扔回的食物也算“打中”：瞬移前摇被打断，不能带着受击状态瞬走。
      if (S.tpWind > 0) {
        S.tpWind = 0;
        S.bs.tpCd = 4;
      }
      var dmg = p.perfect ? 170 : 90;
      var c = S.pos.x + baseGeometry.W * 0.5;
      var cy = S.pos.y + baseGeometry.H * 0.15;
      if (S.mode === 'fist') {
        S.dmg = Math.min(S.winDmg, S.dmg + dmg);
        addPosture(p.perfect ? 26 : 14);
        spawnDmg(c, cy, (p.perfect ? '完美反击 +' : '扔回 +') + dmg, '#ffd76a', p.perfect ? 34 : 26);
        if (!S.staggering && S.bs.state !== 'launched' && S.bs.state !== 'blurred'
          && S.bs.state !== 'downed' && S.bs.state !== 'mole' && S.bs.state !== 'morph') {
          bossSet('hurt', 0.45, true);
        }
        if (S.dmg >= S.winDmg) { finishRound(true); return; }
      } else {
        S.score += p.perfect ? 120 : 60;
        spawnDmg(c, cy, (p.perfect ? '完美反击 +' : '扔回 +') + (p.perfect ? 120 : 60), '#ffd76a', p.perfect ? 34 : 26);
        if (!S.staggering && S.bs.state !== 'launched' && S.bs.state !== 'downed'
          && S.bs.state !== 'mole' && S.bs.state !== 'morph' && !S.pos.flying && !S.pos.returning) {
          bossSet('hurt', 0.45, true);
        }
      }
      addShake(p.perfect ? 18 : 10);
      sfx(p.perfect ? 'heavy' : 'punch');
      try { renderer.squash(); } catch (_) { /* ignore */ }
      updateHud();
    }

    function impactAt(x, y) {
      addCrack(x, y);
      addShake(30);
      flashRed();
      comic(x, y - 40, '砸中！', '#ff6b6b');
      fxPush({ type: 'burst', x: x, y: y, r: 90, life: .22 });
      fxPush({ type: 'flash', life: .16, a: .18 });
      for (var i = 0; i < 12; i++) {
        fxPush({ type: 'ink', x: x, y: y, ang: rnd(0, 6.28), spd: rnd(120, 340),
          r0: rnd(8, 18), r1: 2, life: rnd(.35, .7), seed: rnd(0, 999), dark: Math.random() < .5 });
      }
    }

    function hurtPlayer() {
      if (S.ended) return;
      var cfg = F.fightConfig(S.mode, S.variant);
      if (!cfg.threat) return;
      S.hearts--;
      S.combo = 0;
      S.parryStreak = 0;
      var vp = viewport();
      spawnDmg(vp.w * 0.34, vp.h * 0.52, '-1 ♥', '#ff6b6b', 40);
      if (S.hearts <= 0) {
        finishRound(false);
        return;
      }
      updateHud();
    }

    function updateBoss(dt) {
      if (S.ended) return;
      var b = S.bs;
      b.atkCd = Math.max(0, (b.atkCd || 0) - dt);
      b.blkCd = Math.max(0, (b.blkCd || 0) - dt);
      b.tpCd = Math.max(0, (b.tpCd || 0) - dt);
      b.immune = Math.max(0, (b.immune || 0) - dt);
      b.hurtCd = Math.max(0, (b.hurtCd || 0) - dt);
      var vp = viewport();

      if (b.state === 'idle') {
        b.t -= dt;
        if (b.t <= 0) bossDecide();
        return;
      }
      if (b.state === 'walk') {
        // 金锅模式永不走位；纯揍也只在未蓄力时走。瞄准时目标必须钉住。
        if (S.mode === 'kick' && (S.variant === 'boss' || S.charging)) { bossSet('idle', 0.35, true); return; }
        var dx = b.tx - S.pos.x;
        var step = 360 * dt;
        b.walkT = (b.walkT || 0) + dt;
        if (Math.abs(dx) <= step || b.walkT > 4.2) {
          if (Math.abs(dx) <= step) S.pos.x = b.tx;
          bossSet('idle', rnd(0.35, 0.95));
        } else {
          S.pos.x += Math.sign(dx) * step;
          b.dustT = (b.dustT || 0) - dt;
          if (b.dustT <= 0) {
            b.dustT = 0.26;
            fxPush({ type: 'dust', x: S.pos.x + baseGeometry.W * .5, y: S.pos.y + baseGeometry.H * .93, life: .45, seed: rnd(0, 99) });
          }
        }
        return;
      }
      if (b.state === 'tel') {
        if (S.reticle) S.reticle.t += dt;
        b.t -= dt;
        if (b.t <= 0) bossFire();
        return;
      }
      if (b.state === 'attack') {
        b.t -= dt;
        if (b.t <= 0) bossSet('idle', rnd(0.3, 0.7));
        return;
      }
      if (b.state === 'block') {
        b.t -= dt;
        if (b.t <= 0) bossSet('idle', rnd(0.3, 0.7));
        return;
      }
      if (b.state === 'hurt') {
        b.t -= dt;
        if (b.t <= 0) bossSet('idle', rnd(0.2, 0.5));
        return;
      }
      if (b.state === 'shell') {
        b.t -= dt;
        b.shellT -= dt;
        if (b.shellT <= 0) {
          if (b.shellPhase === 'closed') {
            b.shellPhase = 'open';
            b.shellT = F.FIGHT_EVENTS.shellOpen;
            sfx('ding');
            fxPush({ type: 'ring', x: S.pos.x + baseGeometry.W * .5, y: S.pos.y + baseGeometry.H * .45, r1: 150, w: 6, life: .3 });
          } else {
            b.shellPhase = 'closed';
            b.shellT = F.FIGHT_EVENTS.shellClosed;
            b.shellCycles++;
            if (b.shellCycles >= F.FIGHT_EVENTS.maxShellCycles) {
              bossSet('idle', 0.5, true);
              b.immune = 0;
              comic(S.pos.x + baseGeometry.W * .5, S.pos.y + baseGeometry.H * .1, '没破开…', '#9aa4b2');
              fxPush({ type: 'ring', x: S.pos.x + baseGeometry.W * .5, y: S.pos.y + baseGeometry.H * .45, r1: 150, w: 4, life: .3 });
              return;
            }
          }
        }
        if (b.t <= 0) bossSet('idle', 0.5);
        return;
      }
      if (b.state === 'mole') {
        var m = S.mole;
        if (!m) { bossSet('idle', 0.3, true); return; }
        m.t += dt;
        m.until -= dt;
        if (m.until <= 0 || m.hits >= 8) {
          endMole();
          return;
        }
        if (!m.pending && m.t > 1.05) molePop();
        return;
      }
      if (b.state === 'blurred') {
        b.t -= dt;
        if (b.t <= 0) landBoss();
        return;
      }
      if (b.state === 'downed') {
        if (landing) { updateLanding(dt); return; }
        b.t -= dt;
        if (b.t <= 0) {
          b.immune = 1.5;
          bossSet('idle', 0.25, true);
        }
        return;
      }
      if (b.state === 'stagger' || b.state === 'launched' || b.state === 'teleport' || b.state === 'morph' || b.state === 'ko') {
        return;
      }
      // 未知状态：回待机，避免永久卡死
      bossSet('idle', 0.35, true);
    }

    function bossMole() {
      if (S.mode !== 'fist' || S.ended) return;
      cancelPointer();
      S.bs.lastAct = 'mole';
      S.mole = null;
      S.reticle = null;
      S.bs.state = 'morph';
      S.bs.t = 0.5;
      S.bs.tpCd = 6;
      var cx = S.pos.x + baseGeometry.W * .5, cy = S.pos.y + baseGeometry.H * .45;
      poof(cx, cy, true);
      later(90, function () { setPetOpacity(0); });
      later(240, function () {
        if (S.ended) return;
        var vp = viewport();
        S.bs.state = 'mole';
        S.bs.t = 0;
        S.mole = { x: 0, y: 0, t: 0, hits: 0, until: 6.5, pending: false };
        setPetOpacity(1);
        molePop();
        playAction(F.FIGHT_ACTIONS.peek, 1);
        banner('打 地 鼠');
        sfx('ding');
        updateHud();
      });
    }

    function molePop() {
      var m = S.mole;
      if (!m) return;
      var vp = viewport();
      m.x = rnd(vp.w * 0.12, vp.w * 0.88);
      m.y = rnd(vp.h * 0.18, vp.h * 0.82);
      m.t = 0;
      // 只露头：把“头”的中心放到随机的洞口位置（和独立样片一致）。
      S.pos.x = m.x - baseGeometry.W * 0.5;
      S.pos.y = m.y - baseGeometry.H * 0.64;
      fxPush({ type: 'dust', x: m.x, y: m.y + 30, life: .45, seed: rnd(0, 99) });
      fxPush({ type: 'dust', x: m.x + rnd(-20, 20), y: m.y + 26, life: .4, seed: rnd(0, 99) });
      sfx('whoosh');
    }

    function endMole() {
      var hx = S.mole ? S.mole.x : S.pos.x + baseGeometry.W * .5;
      var hy = S.mole ? S.mole.y : S.pos.y + baseGeometry.H * .5;
      S.mole = null;
      S.bs.state = 'morph';
      S.bs.t = 0.6;
      S.bs.lastAct = '';
      poof(hx, hy, false);
      setPetOpacity(0);
      later(220, function () {
        if (S.ended) return;
        var vp = viewport();
        S.pos.x = clamp(rnd(vp.w * 0.12, Math.max(vp.w * 0.12, vp.w - baseGeometry.W - 12)), 0, Math.max(0, vp.w - baseGeometry.W));
        S.pos.y = clamp(rnd(vp.h * 0.08, Math.max(vp.h * 0.08, vp.h - baseGeometry.H - 24)), 0, Math.max(0, vp.h - baseGeometry.H - BOTTOM_LIMIT));
        setPetOpacity(1);
        bossSet('idle', 0.6, true);
        poof(S.pos.x + baseGeometry.W * .5, S.pos.y + baseGeometry.H * .45, true);
        updateHud();
      });
    }

    function moleHit(x, y) {
      var m = S.mole;
      if (!m || m.pending) return false;
      if (Math.hypot(x - m.x, y - m.y) > 52) return false;
      m.pending = true;
      m.hits++;
      var dmg = F.moleHitDamage(S.combo);
      var sideM = (m.x > viewport().w * 0.5) ? 1 : -1;
      fxPunch(m.x, m.y, sideM, false, function () {
        if (S.ended) return;
        S.dmg += dmg;
        S.combo++;
        S.maxCombo = Math.max(S.maxCombo, S.combo);
        S.hits++;
        S.lastHit = nowMs();
        spawnDmg(m.x, m.y - 96, '+' + dmg, '#ffd76a', 30);
        comic(m.x, m.y - 130, pick(['咚！', '啪！', 'bop']), '#ffd76a');
        spark(m.x, m.y, false);
        addShake(7);
        sfx('punch');
        try { renderer.squash(); } catch (_) { /* ignore */ }
        if (S.dmg >= S.winDmg) { finishRound(true); return; }
        if (S.mole === m) {
          m.pending = false;
          molePop();
        }
        updateHud();
      });
      return true;
    }

    function bossShell() {
      if (S.mode !== 'fist' || S.ended) return;
      S.bs.lastAct = 'shell';
      S.bs.reticle = null;
      S.bs.tpCd = 6;
      S.bs.state = 'shell';
      S.bs.t = 6.5;
      S.bs.shellPhase = 'closed';
      S.bs.shellT = F.FIGHT_EVENTS.shellClosed;
      S.bs.shellCycles = 0;
      playAction(F.FIGHT_ACTIONS.shell, 1);
      banner('缩 壳');
      sfx('clang');
      fxPush({ type: 'ring', x: S.pos.x + baseGeometry.W * .5, y: S.pos.y + baseGeometry.H * .45, r1: 190, w: 6, life: .4 });
      updateHud();
    }

    function breakShell() {
      if (S.ended) return;
      S.dmg += 360;
      spawnDmg(S.pos.x + baseGeometry.W * .5, S.pos.y + baseGeometry.H * .05, '破壳 +360', '#ffd76a', 40);
      comic(S.pos.x + baseGeometry.W * .5, S.pos.y + baseGeometry.H * .2, '破 壳', '#ffd76a');
      addShake(26);
      sfx('heavy');
      fxPush({ type: 'flash', life: .25, a: .22 });
      for (var i = 0; i < 18; i++) {
        fxPush({ type: 'ink', x: S.pos.x + baseGeometry.W * .5, y: S.pos.y + baseGeometry.H * .4,
          ang: rnd(0, 6.28), spd: rnd(120, 380), r0: rnd(6, 16), r1: 2,
          life: rnd(.3, .7), seed: rnd(0, 999), dark: Math.random() < .5 });
      }
      if (S.dmg >= S.winDmg) { finishRound(true); return; }
      startStagger();
    }

    function rollEvent() {
      if (S.ended) return;
      var r = Math.random();
      if (r < 0.30) {
        S.hearts = Math.min(S.heartMax, S.hearts + 1);
        banner('加 餐');
        spawnDmg(S.pos.x + baseGeometry.W * .5, S.pos.y + baseGeometry.H * .1, '+1 ♥', '#9fe0a0', 34);
        sfx('ding');
      } else if (r < 0.58) {
        S.dmgBoostT = 8;
        banner('双 倍');
        sfx('ding');
      } else if (r < 0.78) {
        S.frenzyT = 6;
        banner('暴 走');
        sfx('clang');
      } else {
        banner('食 材 雨');
        for (var i = 0; i < 3; i++) {
          (function (k) {
            later(k * 260, function () {
              if (S.ended) return;
              throwFood(pickReticle(), 1100);
            });
          })(i);
        }
      }
      updateHud();
    }

    /* ============================================================
     * 特效 / 绘制
     * ============================================================ */
    var FX = [];
    var cracks = [];
    var lastChaseAt = 0;

    function inkBlob(g, x, y, r, seed) {
      var n = 12;
      g.beginPath();
      for (var i = 0; i <= n; i++) {
        var a = i / n * Math.PI * 2;
        var rr = r * (0.34 + 0.8 * h1(seed + i * 3.1));
        var px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr;
        if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
      }
      g.closePath();
    }

    function R(g, x, y, w, h, r) {
      g.beginPath();
      if (g.roundRect) { g.roundRect(x, y, w, h, r); return; }
      g.moveTo(x + r, y);
      g.arcTo(x + w, y, x + w, y + h, r);
      g.arcTo(x + w, y + h, x, y + h, r);
      g.arcTo(x, y + h, x, y, r);
      g.arcTo(x, y, x + w, y, r);
      g.closePath();
    }

    function drawArt(g, img, x, y, rot, alpha, h, ax, comp, ay) {
      if (!img || alpha <= 0.002) return;
      var w = h * img.width / img.height;
      g.save();
      g.globalAlpha = Math.min(1, alpha);
      g.globalCompositeOperation = comp || 'source-over';
      g.translate(x, y);
      g.rotate(rot);
      g.drawImage(img, -w * (ax || 0.5), -h * (ay == null ? 0.5 : ay), w, h);
      g.restore();
    }

    function fallbackFist(g, x, y, rot, alpha, size) {
      g.save();
      g.globalAlpha = alpha * 0.95;
      g.translate(x, y); g.rotate(rot);
      var grd = g.createRadialGradient(0, 0, 4, 0, 0, size * .5);
      grd.addColorStop(0, '#fff4cf');
      grd.addColorStop(.55, '#f2c14e');
      grd.addColorStop(1, 'rgba(242,193,78,.1)');
      g.fillStyle = grd;
      g.beginPath(); g.ellipse(0, 0, size * .5, size * .34, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#d99a34';
      g.strokeStyle = '#fff0c4'; g.lineWidth = 3;
      R(g, -size * .28, -size * .18, size * .55, size * .36, size * .12); g.fill(); g.stroke();
      g.restore();
    }

    function fallbackBoot(g, x, y, rot, alpha, size) {
      g.save();
      g.globalAlpha = alpha;
      g.translate(x, y); g.rotate(rot);
      g.fillStyle = '#d99a34';
      g.strokeStyle = '#fff0c4'; g.lineWidth = 3;
      R(g, -size * .22, -size * .55, size * .34, size * .72, size * .12); g.fill(); g.stroke();
      R(g, -size * .16, -size * .04, size * .55, size * .30, size * .13); g.fill(); g.stroke();
      g.restore();
    }

    function addCrack(x, y) {
      if (cracks.length >= 16) cracks.shift();
      var lines = [];
      for (var i = 0; i < 8; i++) {
        lines.push({ a: rnd(0, Math.PI * 2), r0: rnd(8, 22), r1: rnd(40, 110), w: rnd(1, 2.4) });
      }
      cracks.push({ x: x, y: y, lines: lines });
    }

    function drawCracks(g) {
      for (var i = 0; i < cracks.length; i++) {
        var c = cracks[i];
        g.save();
        g.globalAlpha = 0.36;
        g.strokeStyle = '#f5e7c4';
        g.lineWidth = 1.4;
        for (var j = 0; j < c.lines.length; j++) {
          var l = c.lines[j];
          g.beginPath();
          g.moveTo(c.x + Math.cos(l.a) * l.r0, c.y + Math.sin(l.a) * l.r0);
          g.lineTo(c.x + Math.cos(l.a) * l.r1, c.y + Math.sin(l.a) * l.r1);
          g.stroke();
        }
        g.restore();
      }
    }

    function drawStateTag(g) {
      var st = S.bs && S.bs.state;
      if (!st || st === 'idle' || st === 'walk' || st === 'ko') return;
      var lab = stateLabels[st] || st;
      if (st === 'shell') lab = (S.bs.shellPhase === 'open') ? '开缝！' : '铁壁';
      if (st === 'tel') lab = '起手';
      if (st === 'attack') lab = '出招';
      if (st === 'launched') lab = '打飞';
      if (st === 'blurred') lab = '追不上';
      var cx = S.pos.x + baseGeometry.W * 0.5;
      var cy = S.pos.y + baseGeometry.H + 22;
      var col = stateColors[st] || '#3a4354';
      g.save();
      g.font = '800 13px "PingFang SC","Microsoft YaHei",sans-serif';
      var w = g.measureText(lab).width + 20;
      g.globalAlpha = .92;
      g.fillStyle = 'rgba(10,12,20,.82)';
      var rr = 10;
      g.beginPath();
      g.moveTo(cx - w / 2 + rr, cy - 26);
      g.lineTo(cx + w / 2 - rr, cy - 26);
      g.quadraticCurveTo(cx + w / 2, cy - 26, cx + w / 2, cy - 26 + rr);
      g.lineTo(cx + w / 2, cy - 4 - rr);
      g.quadraticCurveTo(cx + w / 2, cy - 4, cx + w / 2 - rr, cy - 4);
      g.lineTo(cx - w / 2 + rr, cy - 4);
      g.quadraticCurveTo(cx - w / 2, cy - 4, cx - w / 2, cy - 4 - rr);
      g.lineTo(cx - w / 2, cy - 26 + rr);
      g.quadraticCurveTo(cx - w / 2, cy - 26, cx - w / 2 + rr, cy - 26);
      g.closePath();
      g.fill();
      g.strokeStyle = col; g.lineWidth = 2; g.stroke();
      g.fillStyle = '#fff3d6';
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(lab, cx, cy - 15);
      g.restore();
    }

    function drawTelGlow(g) {
      var st = S.bs.state;
      if (st !== 'tel' && st !== 'teleport') return;
      var cx = S.pos.x + baseGeometry.W * .5, cy = S.pos.y + baseGeometry.H * .5;
      var t = nowMs() / 1000;
      g.save();
      g.translate(cx, cy);
      g.globalAlpha = .45 + .35 * Math.sin(t * 22);
      g.strokeStyle = st === 'tel' ? '#ff5a3c' : '#9b7cff';
      g.lineWidth = 5;
      g.beginPath(); g.arc(0, 0, baseGeometry.W * .42, 0, Math.PI * 2); g.stroke();
      g.restore();
    }

    function drawGuard(g) {
      if (S.bs.state !== 'block') return;
      var cx = S.pos.x + baseGeometry.W * .5, cy = S.pos.y + baseGeometry.H * .48;
      var t = nowMs() / 1000;
      g.save();
      g.translate(cx, cy);
      g.globalAlpha = .30 + .10 * Math.sin(t * 9);
      var grd = g.createRadialGradient(0, 0, baseGeometry.W * .22, 0, 0, baseGeometry.W * .38);
      grd.addColorStop(0, 'rgba(110,180,255,0)');
      grd.addColorStop(.75, 'rgba(120,190,255,.55)');
      grd.addColorStop(1, 'rgba(80,130,255,0)');
      g.fillStyle = grd;
      g.beginPath(); g.arc(0, 0, baseGeometry.W * .38, 0, Math.PI * 2); g.fill();
      g.globalAlpha = .55 + .15 * Math.sin(t * 9);
      g.strokeStyle = 'rgba(160,215,255,.9)';
      g.lineWidth = 3;
      g.beginPath(); g.arc(0, 0, baseGeometry.W * .30, -2.3, 0.9); g.stroke();
      g.restore();
    }

    function drawShellAura(g) {
      if (S.bs.state !== 'shell') return;
      var open = S.bs.shellPhase === 'open';
      var cx = S.pos.x + baseGeometry.W * .5, cy = S.pos.y + baseGeometry.H * .48;
      var t = nowMs() / 1000;
      g.save();
      g.translate(cx, cy);
      g.globalAlpha = .35 + .12 * Math.sin(t * 7);
      var grd = g.createRadialGradient(0, 0, baseGeometry.W * .18, 0, 0, baseGeometry.W * .40);
      grd.addColorStop(0, 'rgba(255,214,120,0)');
      grd.addColorStop(.8, 'rgba(255,206,90,.65)');
      grd.addColorStop(1, 'rgba(255,180,40,0)');
      g.fillStyle = grd;
      g.beginPath(); g.arc(0, 0, baseGeometry.W * .40, 0, Math.PI * 2); g.fill();
      g.globalAlpha = open ? .95 : .7;
      g.strokeStyle = open ? 'rgba(255,255,255,.98)' : 'rgba(255,226,140,.95)';
      g.lineWidth = open ? 8 : 4;
      g.beginPath(); g.arc(0, 0, baseGeometry.W * .34, t * 1.2, t * 1.2 + 4.4); g.stroke();
      if (open) {
        g.globalAlpha = .45 + .2 * Math.sin(t * 26);
        var gd3 = g.createRadialGradient(0, 0, 10, 0, 0, baseGeometry.W * .34);
        gd3.addColorStop(0, 'rgba(255,255,255,.85)');
        gd3.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gd3;
        g.beginPath(); g.arc(0, 0, baseGeometry.W * .34, 0, Math.PI * 2); g.fill();
        g.globalAlpha = .9 + .1 * Math.sin(t * 30);
        var grd2 = g.createLinearGradient(-30, 0, 30, 0);
        grd2.addColorStop(0, 'rgba(255,255,255,0)');
        grd2.addColorStop(.35, 'rgba(255,255,255,.35)');
        grd2.addColorStop(.5, 'rgba(255,255,255,1)');
        grd2.addColorStop(.65, 'rgba(255,255,255,.35)');
        grd2.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = grd2;
        g.fillRect(-34, -baseGeometry.W * .34, 68, baseGeometry.W * .68);
        g.globalAlpha = .95;
        g.strokeStyle = 'rgba(255,255,255,.95)';
        g.lineWidth = 3;
        g.beginPath(); g.moveTo(-22, -baseGeometry.W * .26); g.lineTo(-22, baseGeometry.W * .26); g.stroke();
        g.beginPath(); g.moveTo(22, -baseGeometry.W * .26); g.lineTo(22, baseGeometry.W * .26); g.stroke();
      }
      g.restore();
    }

    function drawBruises(g) {
      if (S.mode !== 'fist' || S.bouncing || landing) return;
      var stage = S.dmg >= 2000 ? 3 : S.dmg >= 1300 ? 2 : S.dmg >= 700 ? 1 : 0;
      if (!stage) return;
      var W = baseGeometry.W, H = baseGeometry.H;
      g.save();
      g.translate(S.pos.x, S.pos.y);
      function bruise(nx, ny, rw, rh, rot, alpha, color) {
        var gx = W * nx, gy = H * ny;
        var grd = g.createRadialGradient(gx, gy, 1, gx, gy, rw);
        grd.addColorStop(0, 'rgba(' + color + ',' + alpha + ')');
        grd.addColorStop(.7, 'rgba(' + color + ',' + (alpha * 0.55) + ')');
        grd.addColorStop(1, 'rgba(' + color + ',0)');
        g.save();
        g.translate(gx, gy); g.rotate(rot);
        g.scale(1, rh / rw);
        g.fillStyle = grd;
        g.beginPath(); g.arc(0, 0, rw, 0, Math.PI * 2); g.fill();
        g.restore();
      }
      if (stage >= 1) bruise(0.355, 0.615, 24, 15, -0.4, .6, '92,58,96');
      if (stage >= 2) {
        bruise(0.545, 0.520, 22, 17, 0.2, .85, '58,40,72');
        g.save();
        g.translate(W * 0.475, H * 0.405); g.rotate(-0.35);
        g.fillStyle = '#e8c9a0'; g.strokeStyle = 'rgba(90,60,40,.55)'; g.lineWidth = 1.4;
        R(g, -16, -6, 32, 12, 4); g.fill(); g.stroke();
        g.fillStyle = '#c79a6b';
        R(g, -6, -6, 12, 12, 2); g.fill();
        g.restore();
      }
      if (stage >= 3) {
        bruise(0.402, 0.515, 22, 17, -0.2, .85, '58,40,72');
        for (var i = 0; i < 3; i++) {
          var a = nowMs() / 520 + i * 2.1;
          var sx = W * 0.47 + Math.cos(a) * 52, sy = H * 0.38 + Math.sin(a) * 13;
          g.save();
          g.globalAlpha = .85;
          g.fillStyle = '#ffe08a';
          g.translate(sx, sy); g.rotate(a);
          g.beginPath();
          for (var k = 0; k < 5; k++) {
            var ang = -Math.PI / 2 + k * Math.PI * 2 / 5;
            var ang2 = ang + Math.PI / 5;
            g.lineTo(Math.cos(ang) * 7, Math.sin(ang) * 7);
            g.lineTo(Math.cos(ang2) * 3, Math.sin(ang2) * 3);
          }
          g.closePath(); g.fill();
          g.restore();
        }
      }
      g.restore();
    }

    function drawCharge(g) {
      if (S.mode !== 'fist' || !S.holdCharging || S.charge <= 0.02 || S.ended) return;
      var cx = S.pos.x + baseGeometry.W * .5, cy = S.pos.y + baseGeometry.H * .5;
      var p = Math.min(1, S.charge / 1.25);
      var sweet = F.isPerfectCharge(S.charge);
      var r = Math.min(baseGeometry.H * .43, viewport().w * .28);
      g.save();
      g.translate(cx, cy);
      g.globalAlpha = .35;
      g.strokeStyle = '#2a2118';
      g.lineWidth = 10;
      g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.stroke();
      g.globalAlpha = 1;
      g.strokeStyle = '#f5aa21';
      g.lineWidth = 16;
      g.beginPath(); g.arc(0, 0, r, Math.PI * .46, Math.PI * .94); g.stroke();
      var dial = -Math.PI / 2 + Math.PI * 2 * p;
      g.fillStyle = sweet ? '#ffcd38' : '#fffaf0';
      g.strokeStyle = '#242242'; g.lineWidth = 4;
      g.beginPath(); g.arc(Math.cos(dial)*r, Math.sin(dial)*r, 8, 0, Math.PI*2); g.fill(); g.stroke();
      g.strokeStyle = sweet ? '#ffd76a' : 'rgba(160,200,255,.9)';
      g.lineWidth = 8;
      g.lineCap = 'round';
      g.beginPath(); g.arc(0, 0, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p); g.stroke();
      if (sweet) {
        g.globalAlpha = .55 + .3 * Math.sin(nowMs() / 60);
        g.lineWidth = 16;
        g.strokeStyle = 'rgba(255,215,106,.5)';
        g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.stroke();
      }
      g.restore();
    }

    /**
     * 穿环只预演第一次碰壁前的弧线。金锅四关走独立的 feastDraw，不显示弹道。
     */
    function computeKickPreview() {
      if (!S.ring || !S.charging || S.ended) return null;
      var vp = viewport(), W = baseGeometry.W, H = baseGeometry.H;
      var right = Math.max(0, vp.w - W), floor = Math.max(0, vp.h - H - BOTTOM_LIMIT);
      var power = clamp(S.meterPos, .18, 1);
      var p = launchVelocity(power, power >= .78 && power <= .92, S.aimX, S.aimY);
      p.x = S.pos.x; p.y = S.pos.y;
      var prev = petCenter(), pts = [prev];
      for (var step = 0; step < .75 / KICK_STEP; step++) {
        advanceKick(p, KICK_STEP);
        var next = { x: clamp(p.x, 0, right) + W / 2, y: clamp(p.y, 0, floor) + H / 2 };
        pts.push(next);
        if (F.crossesRing(S.ring, prev, next)) return { pts: pts, aligned: true, x: next.x };
        prev = next;
        if (p.x < 0 || p.x > right || p.y < 0 || p.y > floor) break;
      }
      return { pts: pts, aligned: false, x: prev.x };
    }
    function updateAimPreview() {
      aimPreview = computeKickPreview();
    }

    function drawPot(g) {
      if (S.mode !== 'kick' || S.variant !== 'boss' || !S.pot) return;
      var p = S.pot;
      var now = nowMs();
      var t = now / 1000;
      var size = p.r * 1.75;
      var baseY = p.y;
      var hitAge = potHitAt ? (now - potHitAt) / 1000 : 99;
      var missAge = potMissAt ? (now - potMissAt) / 1000 : 99;
      var bounce = 0;
      if (hitAge >= 0 && hitAge < 0.75) bounce = Math.sin(clamp(hitAge / 0.75, 0, 1) * Math.PI) * 16;
      var wobble = (missAge >= 0 && missAge < 0.38) ? Math.sin(missAge / 0.38 * Math.PI * 3) * 5 * (1 - missAge / 0.38) : 0;
      var aligned = !!(aimPreview && aimPreview.aligned);
      var glowCol = aligned ? '160,255,180' : '255,215,106';

      g.save();
      // 锅底光圈
      var gy = baseY - 80;
      var grd = g.createRadialGradient(p.x, gy, 8, p.x, gy, 150);
      grd.addColorStop(0, 'rgba(' + glowCol + ',' + (aligned ? .42 : .32) + ')');
      grd.addColorStop(1, 'rgba(' + glowCol + ',0)');
      g.fillStyle = grd;
      g.beginPath(); g.arc(p.x, gy, 150, 0, Math.PI * 2); g.fill();

      // 落点圈：与真实判定同一个 r（外圈略大，提示“锅口范围”）
      g.save();
      g.translate(p.x, baseY - 4);
      g.strokeStyle = aligned ? 'rgba(160,255,180,.95)' : 'rgba(255,215,106,.82)';
      g.lineWidth = aligned ? 5 : 3.5;
      g.setLineDash([11, 9]);
      g.lineDashOffset = -((t * 26) % 20);
      g.beginPath(); g.ellipse(0, 0, p.r + 10, 20, 0, 0, Math.PI * 2); g.stroke();
      g.setLineDash([]);
      g.restore();

      // 蒸汽（锅热着等猪来）
      g.save();
      g.globalCompositeOperation = 'lighter';
      for (var s = 0; s < 4; s++) {
        var ph = (t * 0.6 + s * 0.27) % 1;
        var sx = p.x + Math.sin(t * 1.7 + s * 2.1) * 26 + (s - 1.5) * 17;
        var sy = baseY - size - 6 - ph * 62;
        g.globalAlpha = (1 - ph) * 0.22;
        g.fillStyle = '#fff0c8';
        g.beginPath(); g.ellipse(sx, sy, 12 + ph * 14, 7 + ph * 11, 0, 0, Math.PI * 2); g.fill();
      }
      g.restore();

      // 金锅本体（吃现有食材图；锅在 FX 层上，猪落进去时被锅挡住，像被“端进锅”）
      var im = images.food && images.food.hotpot;
      g.save();
      g.translate(p.x + wobble, baseY - 6 - bounce);
      var sc = 1 + (hitAge >= 0 && hitAge < 0.75 ? Math.sin(clamp(hitAge / 0.75, 0, 1) * Math.PI) * 0.08 : 0);
      g.scale(sc, sc);
      if (im) {
        g.shadowColor = 'rgba(0,0,0,.55)';
        g.shadowBlur = 20;
        g.shadowOffsetY = 9;
        g.drawImage(im, -size / 2, -size, size, size);
      } else {
        g.fillStyle = '#6e2c20';
        g.beginPath(); g.ellipse(0, -size * 0.42, size * 0.48, size * 0.4, 0, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#ffd76a';
        g.beginPath(); g.ellipse(0, -size * 0.78, size * 0.5, size * 0.13, 0, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#b83a28';
        g.beginPath(); g.ellipse(0, -size * 0.76, size * 0.42, size * 0.09, 0, 0, Math.PI * 2); g.fill();
      }
      g.restore();

      // 锅名：进锅瞬间收起，给分数飘字让位
      if (potResolve !== 'hit') {
        g.save();
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.font = '900 14px "Microsoft YaHei","PingFang SC",sans-serif';
        g.lineWidth = 5;
        g.strokeStyle = 'rgba(10,10,14,.88)';
        var ty = baseY - size - 28;
        var potLabel = S.potMisses > 0 ? '金 锅 · 再踢一脚' : '金 锅';
        g.strokeText(potLabel, p.x, ty);
        g.fillStyle = aligned ? '#b8ffb0' : '#ffe2a0';
        g.fillText(potLabel, p.x, ty);
        g.restore();
      }

      // 金光小点
      g.save();
      g.globalCompositeOperation = 'lighter';
      for (var k = 0; k < 5; k++) {
        var a2 = t * 1.3 + k * 1.257;
        var rx = p.x + Math.cos(a2) * (p.r + 22);
        var ry = baseY - 78 + Math.sin(a2 * 1.4) * 62;
        g.globalAlpha = .35 + .3 * Math.sin(t * 5 + k);
        g.fillStyle = '#ffe9b0';
        g.beginPath(); g.arc(rx, ry, 2.6, 0, Math.PI * 2); g.fill();
      }
      g.restore();
      g.restore();
    }

    function drawStarRing(g) {
      var ring = S.ring;
      if (!ring || S.ended || S.pos.returning) return;
      g.save();
      g.translate(ring.x, ring.y);
      var tau = 2 * Math.PI;
      var aligned = S.charging && aimPreview && aimPreview.aligned;
      g.beginPath(); g.arc(0, 0, ring.r, 0, tau);
      g.fillStyle = aligned ? '#21ffb640' : '#ffb93825'; g.fill();
      g.strokeStyle = '#382c49'; g.lineWidth = 14; g.stroke();
      g.strokeStyle = aligned ? '#51efbe' : '#ffc138'; g.lineWidth = 9; g.stroke();
      g.save(); if (!reduced) g.rotate(nowMs() / 850);
      g.setLineDash([ring.r * Math.PI / 6, ring.r * Math.PI / 6]);
      g.strokeStyle = '#fff6bd'; g.lineWidth = 3;
      g.beginPath(); g.arc(0, 0, ring.r, 0, tau); g.stroke();
      g.restore();
      g.beginPath();
      for (var i = 0; i < 10; i++) {
        var a = i * tau / 10 - Math.PI / 2;
        var r = ring.r * (i % 2 ? .21 : .47);
        g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      g.closePath(); g.lineJoin = 'round'; g.strokeStyle = '#603f38'; g.lineWidth = 4; g.stroke();
      g.fillStyle = aligned ? '#e1fff0' : '#ffdb58'; g.fill();
      if (ring.r > 34) {
        g.font = 'italic 900 18px Arial,sans-serif'; g.textAlign = 'center';
        g.strokeStyle = '#282342'; g.lineWidth = 7;
        g.strokeText('+' + ring.points, 0, ring.r + 8);
        g.fillStyle = '#fff'; g.fillText('+' + ring.points, 0, ring.r + 8);
      }
      g.restore();
    }

    function drawAim(g) {
      if (S.mode !== 'kick' || !S.charging || S.ended) return;
      var c = petCenter();
      var ang = Math.atan2(S.aimY, S.aimX);
      var len = baseGeometry.H * .37 + S.meterPos * 76;
      var x2 = c.x + Math.cos(ang) * len, y2 = c.y + Math.sin(ang) * len;
      g.save();
      clipBody(g, c.x, c.y, baseGeometry.H * .31);
      if (S.ring && aimPreview) {
        g.save();
        g.lineCap = 'round'; g.setLineDash([2, 13]);
        g.beginPath();
        aimPreview.pts.forEach(function (pt) { g.lineTo(pt.x, pt.y); });
        g.lineWidth = 8; g.strokeStyle = '#2b2b46'; g.stroke();
        g.lineWidth = 5; g.strokeStyle = aimPreview.aligned ? '#51efbe' : '#ffcf5e'; g.stroke();
        g.restore();
      }
      g.globalAlpha = .85;
      var grd = g.createLinearGradient(c.x, c.y, x2, y2);
      grd.addColorStop(0, 'rgba(255,215,106,.15)');
      grd.addColorStop(1, 'rgba(255,215,106,.95)');
      g.strokeStyle = grd;
      g.lineWidth = isKickBoss() ? 4 : 6;
      g.lineCap = 'round';
      g.beginPath(); g.moveTo(c.x, c.y); g.lineTo(x2, y2); g.stroke();
      g.fillStyle = 'rgba(255,230,160,.95)';
      g.beginPath();
      g.moveTo(x2 + Math.cos(ang) * 13, y2 + Math.sin(ang) * 13);
      g.lineTo(x2 + Math.cos(ang + 2.2) * 12, y2 + Math.sin(ang + 2.2) * 12);
      g.lineTo(x2 + Math.cos(ang - 2.2) * 12, y2 + Math.sin(ang - 2.2) * 12);
      g.closePath(); g.fill();
      g.restore();
    }

    function drawReticle(g) {
      var r = S.reticle;
      if (!r) return;
      var p = Math.min(1, r.t / r.life);
      g.save();
      g.translate(r.x, r.y);
      g.globalAlpha = .9;
      g.strokeStyle = 'rgba(255,86,64,.95)';
      g.lineWidth = 3;
      g.beginPath(); g.arc(0, 0, r.r, 0, Math.PI * 2); g.stroke();
      g.globalAlpha = .55 + .35 * Math.sin(r.t * 30);
      g.strokeStyle = '#ff5a3c';
      g.lineWidth = 5;
      g.beginPath(); g.arc(0, 0, r.r * (1 - p * 0.55), 0, Math.PI * 2); g.stroke();
      g.globalAlpha = .85;
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(-r.r - 10, 0); g.lineTo(-r.r + 6, 0);
      g.moveTo(r.r - 6, 0); g.lineTo(r.r + 10, 0);
      g.moveTo(0, -r.r - 10); g.lineTo(0, -r.r + 6);
      g.moveTo(0, r.r - 6); g.lineTo(0, r.r + 10);
      g.stroke();
      g.restore();
    }

    function drawProjectiles(g) {
      for (var i = 0; i < S.proj.length; i++) {
        var p = S.proj[i];
        if (p.mode === 'throw' && p.target) {
          var tt = nowMs() / 1000;
          g.save();
          g.globalAlpha = .55 + .3 * Math.sin(tt * 18);
          g.strokeStyle = '#ff5a3c';
          g.lineWidth = 2;
          g.beginPath(); g.arc(p.target.x, p.target.y, 26, 0, Math.PI * 2); g.stroke();
          g.restore();
        }
        var img = images.food[p.kind];
        for (var ghost = 2; ghost >= 1; ghost--) {
          var tx = p.x - p.vx * 0.012 * ghost, ty = p.y - p.vy * 0.012 * ghost;
          g.save();
          g.globalAlpha = 0.18 * (3 - ghost);
          g.translate(tx, ty); g.rotate(p.rot);
          if (img) g.drawImage(img, -30, -30, 60, 60);
          else { g.fillStyle = '#f2c14e'; g.beginPath(); g.arc(0, 0, 24, 0, Math.PI * 2); g.fill(); }
          g.restore();
        }
        g.save();
        g.translate(p.x, p.y); g.rotate(p.rot);
        if (img) {
          var sz = p.mode === 'back' ? 60 : 66;
          g.shadowColor = 'rgba(0,0,0,.4)'; g.shadowBlur = 12; g.shadowOffsetY = 5;
          g.drawImage(img, -sz / 2, -sz / 2, sz, sz);
        } else {
          g.fillStyle = '#f7c94c'; g.strokeStyle = '#8a6a1f'; g.lineWidth = 2;
          g.beginPath(); g.arc(0, 0, p.r * .6, 0, Math.PI * 2); g.fill(); g.stroke();
        }
        g.restore();
      }
    }

    // 尾迹按时间采点，在急转时沿碰撞折线收束；只在出现位移时画。
    // 特效画布在桌宠之上，给脸和身体留出透明区。
    function clipBody(g, x, y, radius) {
      var vp = viewport();
      g.beginPath(); g.rect(0, 0, vp.w, vp.h);
      g.moveTo(x + radius, y); g.arc(x, y, radius, 0, Math.PI * 2);
      g.clip('evenodd');
    }

    function drawMotion(g, ts) {
      var flight = S.bouncing || S.pos.flying || landing;
      var cx = petCenter().x, cy = bodyY(), vp = viewport();
      var foot = Math.min(vp.h - 14, S.pos.y + baseGeometry.anchorY);
      var ground = flight ? vp.h - 20 : foot;
      var scale = clamp(1 - (ground - foot) / vp.h, .24, 1);
      if (!S.mole) {
        g.save();
        g.translate(cx, ground + 2);
        g.scale(scale * baseGeometry.W * .21, scale * 14);
        var sh = g.createRadialGradient(0,0,.2,0,0,1);
        sh.addColorStop(0,'#26163564'); sh.addColorStop(1,'#26163500');
        g.fillStyle=sh; g.fillRect(-1,-1,2,2);
        g.restore();
      }
      if (reduced || !flight) { trail.length = 0; return; }
      while (trail.length && ts - trail[0].t > 175) trail.shift();
      var prev = trail[trail.length-1];
      if (!prev || ts - prev.t > 9) trail.push({ x:cx, y:cy, t:ts });
      if (trail.length < 2) return;
      g.save();
      clipBody(g, cx, cy, baseGeometry.H * .255);
      g.lineCap = 'round'; g.lineJoin = 'round';
      var hue = S.mode === 'fist' ? '#ff8644' : '#47e8ff';
      for (var j = -1; j <= 1; j++) {
        for (var i = 1; i < trail.length; i++) {
          var a = trail[i-1], b = trail[i], t = i / trail.length;
          if (Math.hypot(b.x-a.x,b.y-a.y)<1) continue;
          g.globalAlpha = t * .88;
          g.lineWidth = (j ? 5 : 22) * t;
          g.strokeStyle = j ? '#fff9ce' : hue;
          g.beginPath();
          g.moveTo(a.x,a.y+j*23); g.lineTo(b.x,b.y+j*23); g.stroke();
        }
      }
      g.restore();
    }

    function drawImpactLines(g, o, p) {
      var rebound = o.type === 'rebound';
      var a = 1 - p, k = eo(p), count = rebound ? 9 : o.heavy ? 18 : 10;
      var size = rebound ? 82 : o.heavy ? 164 : 112;
      g.save(); g.translate(o.x, o.y);
      g.globalAlpha = Math.min(1, a * 1.7);
      g.lineJoin='round';
      for (var i=0;i<count;i++) {
        var seed = h1(i + 25);
        var ang = rebound ? o.angle + (i/(count-1)-.5)*2.75 : i*2*Math.PI/count + seed*.22;
        var r = size * (rebound ? .12 : .45) + k * size * .42;
        var len = (seed*.76+.24) * size * a;
        g.save(); g.rotate(ang);
        g.fillStyle = i%3===0 ? '#fffbe5' : i%3===1 ? '#ffce37' : rebound ? '#66e8ff' : '#ff6742';
        g.strokeStyle = '#2e2148'; g.lineWidth = Math.max(1,2.8*a);
        g.beginPath(); g.moveTo(r-5,0); g.lineTo(r+len*.25,-len*.10);
        g.lineTo(r+len,0); g.lineTo(r+len*.24,len*.065);
        g.closePath(); g.stroke(); g.fill();
        g.restore();
      }
      g.restore();
    }

    function drawFx(g, o, p) {
      p = clamp(p, 0, 1);
      if (o.type === 'rebound' || o.type === 'impact') { drawImpactLines(g,o,p); return; }
      var a = 1 - p;
      var W = baseGeometry.W;
      if (o.type === 'fist') {
        var k = p < .4 ? eo(p / .4) : (p < .56 ? 1 : 1 - eio((p - .56) / .44) * 0.9);
        var x = o.x0 + (o.x1 - o.x0) * k;
        var alpha = p < .08 ? p / .08 : (p < .62 ? 1 : 1 - (p - .62) / .38);
        var rot = o.side > 0 ? 0 : Math.PI;
        if (images.fist) drawArt(g, images.fist, x, o.y, rot, alpha, (o.heavy ? 215 : 196) * FXS, 0.90);
        else fallbackFist(g, x, o.y, rot, alpha, (o.heavy ? 140 : 125) * FXS);
        return;
      }
      if (o.type === 'foot') {
        var fk = o.x0 === undefined ? 1 : eo(Math.min(1, p / 0.62));
        var px0 = o.x0 === undefined ? o.x : o.x0 + (o.x1 - o.x0) * fk;
        var py0 = o.y0 === undefined ? o.y : o.y0 + (o.y1 - o.y0) * fk;
        if (o.x0 !== undefined) {
          var fkk = Math.max(0, fk - 0.14);
          var gx = o.x0 + (o.x1 - o.x0) * fkk, gy = o.y0 + (o.y1 - o.y0) * fkk;
          if (images.boot) drawArt(g, images.boot, gx, gy, o.rot, a * 0.06, (o.sc || 1) * 164, 0.94, null, 0.50);
        }
        // 脚部原画已收紧裁切并用 clean-boot.py 重做轮廓：按可见脚身约 172px 画，锚点贴住脚尖/脚背。
        if (images.boot) drawArt(g, images.boot, px0, py0, o.rot, a * (o.ghost ? 0.45 : 1.15), (o.sc || 1) * 172, 0.94, null, 0.50);
        else fallbackBoot(g, px0, py0, o.rot, a * (o.ghost ? 0.5 : 1.15), (o.sc || 1) * 160);
        return;
      }
      if (o.type === 'burst') {
        var rb = o.r * (0.35 + eo(p));
        var gd0 = g.createRadialGradient(o.x, o.y, 0, o.x, o.y, rb);
        gd0.addColorStop(0, 'rgba(255,255,255,' + (a * 0.95).toFixed(3) + ')');
        gd0.addColorStop(0.45, 'rgba(255,233,176,' + (a * 0.55).toFixed(3) + ')');
        gd0.addColorStop(1, 'rgba(255,233,176,0)');
        g.fillStyle = gd0;
        g.beginPath(); g.arc(o.x, o.y, rb, 0, Math.PI * 2); g.fill();
        return;
      }
      if (o.type === 'ink') {
        var pr = eo(p);
        var r = o.r0 + (o.r1 - o.r0) * pr;
        var x2 = o.x + Math.cos(o.ang) * o.spd * pr * o.life;
        var y2 = o.y + Math.sin(o.ang) * o.spd * pr * o.life + 120 * pr * pr * o.life;
        g.save();
        g.globalAlpha = a * (o.a || 0.7) * 0.32;
        g.fillStyle = o.dark ? '#000000' : '#ffe9b0';
        inkBlob(g, x2, y2, r * 1.55, o.seed);
        g.fill();
        g.globalAlpha = a * (o.a || 0.55);
        g.fillStyle = o.dark ? '#0b0b10' : '#f6eeda';
        inkBlob(g, x2, y2, r, o.seed);
        g.fill();
        g.globalAlpha = a * 0.45;
        g.strokeStyle = '#f2c14e';
        g.lineWidth = 1.2;
        g.stroke();
        g.restore();
        return;
      }
      if (o.type === 'ring') {
        var rr = Math.max(1, 18 + (o.r1 - 18) * eo(p));
        g.save();
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = a * 0.9;
        g.strokeStyle = '#ffe9b0';
        g.lineWidth = o.w * a;
        g.beginPath(); g.arc(o.x, o.y, rr, 0, Math.PI * 2); g.stroke();
        g.globalAlpha = a * 0.55;
        g.strokeStyle = '#ffffff';
        g.lineWidth = o.w * 0.4 * a;
        g.beginPath(); g.arc(o.x, o.y, rr * 0.82, 0, Math.PI * 2); g.stroke();
        g.setLineDash([5, 10]);
        g.globalAlpha = a * 0.5;
        g.strokeStyle = '#f2c14e';
        g.lineWidth = 1.6;
        g.beginPath(); g.arc(o.x, o.y, rr * 1.18, 0, Math.PI * 2); g.stroke();
        g.setLineDash([]);
        g.restore();
        return;
      }
      if (o.type === 'streak') {
        var len = o.len * (0.35 + 0.65 * eo(p));
        var x3 = o.x + Math.cos(o.ang) * 12, y3 = o.y + Math.sin(o.ang) * 12;
        g.save();
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = a * 0.95;
        var gd = g.createLinearGradient(x3, y3, x3 + Math.cos(o.ang) * len, y3 + Math.sin(o.ang) * len);
        gd.addColorStop(0, 'rgba(255,240,200,.95)');
        gd.addColorStop(1, 'rgba(242,193,78,0)');
        g.strokeStyle = gd;
        g.lineWidth = o.w * a;
        g.lineCap = 'round';
        g.beginPath(); g.moveTo(x3, y3); g.lineTo(x3 + Math.cos(o.ang) * len, y3 + Math.sin(o.ang) * len); g.stroke();
        g.restore();
        return;
      }
      if (o.type === 'arc') {
        for (var j = 0; j < 2; j++) {
          g.save();
          g.globalCompositeOperation = 'lighter';
          g.globalAlpha = a * (0.9 - j * 0.28);
          g.strokeStyle = j === 0 ? '#fff3d0' : '#f2c14e';
          g.lineWidth = o.w * (1 - j * 0.3) * a;
          g.lineCap = 'round';
          g.beginPath();
          g.arc(o.x, o.y, o.r + j * 7, o.a0 + j * 0.05, o.a1 - j * 0.05);
          g.stroke();
          g.restore();
        }
        return;
      }
      if (o.type === 'char') {
        var sc = 1.35 - 0.35 * eo(Math.min(1, p / 0.3));
        var al = p < 0.12 ? p / 0.12 : a;
        g.save();
        g.translate(o.x, o.y);
        g.rotate(o.rot || -0.06);
        g.scale(sc, sc);
        g.globalAlpha = al;
        g.font = '900 ' + o.size + 'px KaiTi, STKaiti, "Kaiti SC", serif';
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.lineWidth = 6; g.strokeStyle = 'rgba(10,10,14,.9)';
        g.strokeText(o.ch, 0, 0);
        g.shadowColor = 'rgba(242,193,78,.8)'; g.shadowBlur = 22;
        g.fillStyle = '#ffe9b0';
        g.fillText(o.ch, 0, 0);
        g.restore();
        return;
      }
      if (o.type === 'seal') {
        var al2 = p < 0.1 ? p / 0.1 : (p < 0.72 ? 1 : 1 - (p - 0.72) / 0.28);
        g.save();
        g.translate(o.x, o.y); g.rotate(o.rot);
        g.globalAlpha = al2 * 0.95;
        g.fillStyle = '#c8342b';
        R(g, -23, -15, 46, 30, 4); g.fill();
        g.strokeStyle = 'rgba(255,240,200,.7)'; g.lineWidth = 1.6; g.stroke();
        g.fillStyle = '#fff4e2';
        g.font = '700 13px KaiTi, STKaiti, serif';
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(o.ch, 0, 1);
        g.restore();
        return;
      }
      if (o.type === 'flash') {
        g.save();
        g.globalAlpha = a * (o.a || 0.16);
        g.fillStyle = o.color || '#ffe9b0';
        g.fillRect(0, 0, viewport().w, viewport().h);
        g.restore();
        return;
      }
      if (o.type === 'dust') {
        for (var d = 0; d < 9; d++) {
          var ang = d / 9 * Math.PI * 2 + h1(o.seed + d) * 0.5;
          var dist = 30 + 120 * eo(p) * (0.6 + h1(o.seed + d * 2) * 0.6);
          var pr2 = 8 + 26 * eo(p);
          g.save();
          g.globalAlpha = a * 0.35;
          g.fillStyle = '#d9cdb6';
          g.beginPath(); g.arc(o.x + Math.cos(ang) * dist, o.y + Math.sin(ang) * dist * 0.45, pr2, 0, Math.PI * 2); g.fill();
          g.restore();
        }
        return;
      }
    }

    function fxPush(o) {
      if (reduced && !['ring','impact','burst'].includes(o.type)) return o;
      if (FX.length >= 144) FX.shift();
      o.t0 = nowMs();
      FX.push(o);
      return o;
    }

    function fxStep(ts) {
      var g = refs.ctx;
      if (!g) return;
      var vp = viewport();
      g.clearRect(0, 0, vp.w, vp.h);
      updateAimPreview();
      drawMotion(g, ts);
      drawStateTag(g);
      drawTelGlow(g);
      drawBruises(g);
      drawGuard(g);
      drawShellAura(g);
      drawCharge(g);
      drawPot(g);
      drawStarRing(g);
      drawAim(g);
      drawReticle(g);
      drawProjectiles(g);
      drawCracks(g);
      var tnow = typeof ts === 'number' && Number.isFinite(ts) ? ts : nowMs();
      for (var i = FX.length - 1; i >= 0; i--) {
        var o = FX[i];
        var p = (tnow - o.t0) / (o.life * 1000);
        if (p >= 1) { FX.splice(i, 1); continue; }
        drawFx(g, o, p);
      }
    }

    function spawnDmg(x, y, text, color, size) {
      if (!refs.fxdom) return;
      var d = doc.createElement('div');
      d.className = 'fg-dmg';
      d.textContent = text;
      d.style.left = clamp(x,65,viewport().w-65) + 'px';
      d.style.top = clamp(y,145,viewport().h-28) + 'px';
      if (color) d.style.color = color;
      if (size) d.style.fontSize = size + 'px';
      refs.fxdom.appendChild(d);
      if (typeof d.animate === 'function') {
        var anim = d.animate([
          { transform: 'translate(-50%,-50%) scale(.55)', opacity: 0 },
          { transform: 'translate(-50%,-95%) scale(1.18)', opacity: 1, offset: .22 },
          { transform: 'translate(-50%,-190%) scale(1)', opacity: 0 },
        ], { duration: 760, easing: 'cubic-bezier(.2,.75,.3,1)' });
        anim.onfinish = function () { try { d.remove(); } catch (_) { /* ignore */ } };
      } else {
        setTimeout(function () { try { d.remove(); } catch (_) { /* ignore */ } }, 760);
      }
    }

    function comic(x, y, text, color) {
      if (!refs.fxdom) return;
      var c = doc.createElement('div');
      c.className = 'fg-comic';
      c.textContent = text;
      var rot = Math.round(rnd(-14, 14));
      c.style.left = clamp(x,120,viewport().w-120) + 'px';
      c.style.top = clamp(y,132,viewport().h-38) + 'px';
      if (color) c.style.color = color;
      refs.fxdom.appendChild(c);
      if (typeof c.animate === 'function') {
        var anim = c.animate([
          { transform: 'translate(-50%,-50%) rotate(' + rot + 'deg) scale(.3)', opacity: 0 },
          { transform: 'translate(-50%,-50%) rotate(' + rot + 'deg) scale(1.12)', opacity: 1, offset: .3 },
          { transform: 'translate(-50%,-50%) rotate(' + rot + 'deg) scale(1)', opacity: 1, offset: .55 },
          { transform: 'translate(-50%,-50%) rotate(' + rot + 'deg) scale(1.02)', opacity: 0 },
        ], { duration: 780, easing: 'ease-out' });
        anim.onfinish = function () { try { c.remove(); } catch (_) { /* ignore */ } };
      } else {
        setTimeout(function () { try { c.remove(); } catch (_) { /* ignore */ } }, 780);
      }
    }

    function banner(text) {
      if (!refs.banner) return;
      refs.banner.textContent = text;
      refs.banner.classList.remove('on');
      void refs.banner.offsetWidth;
      refs.banner.classList.add('on');
    }

    function fxImpact(x, y, power, heavy) {
      fxPush({ type:'impact', x:x, y:y, life:heavy ? .4 : .26, heavy:heavy });
      fxPush({ type: 'burst', x: x, y: y, r: (40 + 40 * power) * FXS, life: .16 });
      fxPush({ type: 'ring', x: x, y: y, r1: (120 + 110 * power) * FXS, w: 11 * FXS, life: .55 });
      var n = Math.round(3 + 4 * power);
      for (var i = 0; i < n; i++) {
        fxPush({ type: 'ink', x: x, y: y, ang: rnd(0, Math.PI * 2), spd: rnd(80, 380) * power,
          r0: rnd(14, 34) * power * FXS, r1: rnd(4, 10) * FXS, life: rnd(.45, .9),
          seed: rnd(0, 999), dark: Math.random() < .22 });
      }
      for (var j = 0; j < 9; j++) {
        fxPush({ type: 'streak', x: x, y: y, ang: rnd(0, Math.PI * 2),
          len: rnd(90, 240) * power * FXS, w: rnd(2, 6) * FXS, life: rnd(.15, .32) });
      }
      fxPush({ type: 'arc', x: x, y: y, r: 70 * power, a0: rnd(0, 6.28), a1: rnd(0, 6.28) + 2.2, w: 8, life: .28 });
      addShake(heavy ? 18 : 9);
    }

    function fxPunch(x, y, sideArg, heavy, onHit) {
      fxPush({ type: 'fist', x0: x - sideArg * 360, x1: x - sideArg * 32, y: y, side: sideArg,
        life: heavy ? 0.26 : 0.19, heavy: heavy });
      fxPush({ type: 'streak', x: x, y: y, ang: sideArg > 0 ? Math.PI : 0, len: 340 * FXS, w: 7 * FXS, life: .24 });
      fxPush({ type: 'streak', x: x, y: y, ang: sideArg > 0 ? Math.PI - 0.12 : 0.12, len: 260 * FXS, w: 3 * FXS, life: .2 });
      var delay = heavy ? 104 : 76;
      later(delay, function () {
        fxImpact(x, y, heavy ? 1.65 : 1, heavy);
        if (typeof onHit === 'function') onHit();
      });
    }

    function fxKickThump(cx, cy, ang, index) {
      var a = ang + (index - 1.5) * 0.08;
      var ax = Math.cos(a), ay = Math.sin(a);
      fxPush({ type: 'foot', x0: cx - ax * 340, y0: cy - ay * 340, x1: cx + ax * 10, y1: cy + ay * 10,
        rot: a, life: .13, sc: .96 });
      fxPush({ type: 'streak', x: cx - ax * 300, y: cy - ay * 300, ang: a, len: 340, w: 6, life: .16 });
      later(78, function () {
        if (S.ended || !active || destroyed) return;
        fxPush({ type: 'burst', x: cx, y: cy, r: 52, life: .13 });
        fxPush({ type: 'arc', x: cx - ax * 20, y: cy - ay * 10, r: 86, a0: a - 0.9, a1: a + 0.35, w: 8, life: .2 });
        for (var k = 0; k < 5; k++) {
          fxPush({ type: 'ink', x: cx, y: cy, ang: a + rnd(-.7, .7), spd: rnd(140, 340),
            r0: rnd(5, 10), r1: 2, life: rnd(.2, .38), seed: rnd(0, 999),
            dark: Math.random() < .5, a: .55 });
        }
        try { renderer.squash(); } catch (_) { /* ignore */ }
        addShake(7);
        sfx('punch');
        if (S.mode === 'kick') { earnKick(12); updateHud(); }
      });
    }

    function fxKickFlurry(cx, cy, ang) {
      for (var i = 0; i < 4; i++) {
        (function (index) {
          later(index * 92, function () {
            fxKickThump(cx, cy, ang + (index - 1.5) * 0.06, index);
          });
        })(i);
      }
      later(380, function () {
        if (S.ended || !active || destroyed) return;
        fxPush({ type: 'ring', x: cx, y: cy, r1: 150, w: 8, life: .5 });
        fxPush({ type: 'seal', ch: '乐恩', x: cx + 48, y: cy + 46, life: 1.0, rot: -.1 });
        addShake(10);
        sfx('heavy');
      });
    }

    function spark(x, y, perfect) {
      fxPush({ type: 'burst', x: x, y: y, r: perfect ? 70 : 46, life: .16 });
      fxPush({ type: 'ring', x: x, y: y, r1: perfect ? 130 : 90, w: perfect ? 8 : 6, life: .35 });
      var n = perfect ? 12 : 7;
      for (var i = 0; i < n; i++) {
        fxPush({ type: 'ink', x: x, y: y, ang: rnd(0, 6.28), spd: rnd(100, 280),
          r0: rnd(3, 8), r1: 1.5, life: rnd(.18, .36), seed: rnd(0, 999), dark: false, a: .7 });
      }
    }

    function poof(x, y, big) {
      fxPush({ type: 'flash', life: .18, a: big ? .22 : .14 });
      fxPush({ type: 'ring', x: x, y: y, r1: big ? 230 : 150, w: big ? 9 : 6, life: .38 });
      var n = big ? 16 : 9;
      for (var i = 0; i < n; i++) {
        fxPush({ type: 'dust', x: x + rnd(-40, 40), y: y + rnd(-26, 26), life: rnd(.35, .65), seed: rnd(0, 99) });
      }
      for (var j = 0; j < (big ? 10 : 6); j++) {
        fxPush({ type: 'ink', x: x, y: y, ang: rnd(0, 6.28), spd: rnd(90, 260),
          r0: rnd(6, 15), r1: 2, life: rnd(.3, .6), seed: rnd(0, 999), dark: Math.random() < .5 });
      }
      sfx('whoosh');
    }

    /* ============================================================
     * 金锅大满贯 v2 · 一锅到底
     *   ① 切配（水果忍者式划切） → ② 打料（乐恩脚踩）
     *   → ③ 掌火（星露谷式拉条） → ④ 上菜（随机位置 + 方向/力度摆动，一键锁定）
     * 1/2/3 各有自己的失败线，失败整锅重来；上菜不失败，只扣上菜分。
     * 成功上菜后按四段总分恢复猪猪食堂饱食/渴度（每天首次成功才发）。
     * ============================================================ */
    var FEAST_C = {
      CUT_TARGET: 8, CUT_MISS_LIMIT: 3, CUT_TIME: 22,
      STOMP_TARGET: 6, STOMP_MISS_LIMIT: 3, STOMP_TIME: 20,
      STOMP_RING_MS: 1180, STOMP_HARD_HOLD_MS: 360,
      FIRE_START: 55, FIRE_GAIN: 30, FIRE_LOSS: 16,
      SERVE_START: 100, SERVE_MISS: 15,
      MAX_TOTAL: 400, REWARD_MAX: 100
    };

    function feastScore(key) { return Math.max(0, Math.round((feast && feast.score && feast.score[key]) || 0)); }
    function feastTotalNow() {
      if (!feast) return 0;
      var t = feastScore('cut') + feastScore('stomp') + feastScore('fire');
      if (feast.phase === 4 && feast.serve) t += Math.max(0, Math.round(feast.serve.score));
      else t += feastScore('serve');
      return t;
    }
    function feastSetPot(x, baseY) {
      if (!feast) return;
      var margin = feastPotMargin();
      x = clamp(x, margin, Math.max(margin, viewport().w - margin));
      feast.potX = x;
      feast.potBase = baseY;
      S.pot = { x: x, y: baseY, r: feast.potR };
    }
    function feastPotMargin() {
      return Math.min(viewport().w * .245, ((feast && feast.potR) || 96) * 1.75 + 12);
    }
    function feastPlacePig(frac, bottomGap) {
      var vp = viewport();
      var bottom = vp.h - (bottomGap == null ? 26 : bottomGap);
      S.pos.x = clamp(frac * vp.w - baseGeometry.W / 2, 8, Math.max(8, vp.w - baseGeometry.W - 8));
      S.pos.y = clamp(bottom - baseGeometry.H, 64, Math.max(64, vp.h - baseGeometry.H - 14));
      S.pos.vx = 0; S.pos.vy = 0; S.pos.rot = 0;
      S.pos.flying = false; S.pos.returning = false;
      S.charging = false; S.holdCharging = false;
      S.bs.dir = 1;
    }
    function feastRoundRect(g, x, y, w, h, r) {
      var rr = Math.min(r, w / 2, h / 2);
      g.beginPath();
      g.moveTo(x + rr, y); g.lineTo(x + w - rr, y);
      g.quadraticCurveTo(x + w, y, x + w, y + rr);
      g.lineTo(x + w, y + h - rr);
      g.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
      g.lineTo(x + rr, y + h);
      g.quadraticCurveTo(x, y + h, x, y + h - rr);
      g.lineTo(x, y + rr);
      g.quadraticCurveTo(x, y, x + rr, y);
      g.closePath();
    }
    function feastSegDist(px, py, x1, y1, x2, y2) {
      var dx = x2 - x1, dy = y2 - y1;
      var l2 = dx * dx + dy * dy;
      var t = l2 > 0 ? ((px - x1) * dx + (py - y1) * dy) / l2 : 0;
      t = Math.max(0, Math.min(1, t));
      var qx = x1 + t * dx, qy = y1 + t * dy;
      return Math.hypot(px - qx, py - qy);
    }

    function feastDrawFood(g, sub, x, y, r, rot) {
      g.save();
      g.translate(x, y);
      g.rotate(rot || 0);
      if (sub === 'corn' && images.food && images.food.corn && images.food.corn.width) {
        g.drawImage(images.food.corn, -r * 1.2, -r * 1.25, r * 2.4, r * 2.5);
        g.restore();
        return;
      }
      g.lineWidth = 4;
      g.strokeStyle = '#241a0e';
      if (sub === 'bomb') {
        g.fillStyle = '#161a22';
        g.beginPath(); g.arc(0, 2, r * 0.78, 0, Math.PI * 2); g.fill(); g.stroke();
        g.strokeStyle = '#ffe2a0'; g.lineWidth = 4;
        g.beginPath(); g.moveTo(r * 0.25, -r * 0.55); g.quadraticCurveTo(r * 0.8, -r * 1.15, r * 0.42, -r * 1.42); g.stroke();
        g.fillStyle = '#ff9a3d';
        g.beginPath(); g.arc(r * 0.42, -r * 1.45, r * 0.15, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#ffd76a'; g.font = '900 ' + Math.round(r * 0.9) + 'px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('!', 0, 3);
      } else if (sub === 'tomato') {
        g.fillStyle = '#ff6b60'; g.beginPath(); g.arc(0, 2, r * 0.82, 0, Math.PI * 2); g.fill(); g.stroke();
        g.fillStyle = '#7ddb67'; g.beginPath(); g.moveTo(0, -r * 0.52); g.lineTo(r * 0.48, -r * 0.94); g.lineTo(r * 0.12, -r * 0.36); g.closePath(); g.fill();
        g.beginPath(); g.moveTo(0, -r * 0.52); g.lineTo(-r * 0.48, -r * 0.92); g.lineTo(-r * 0.12, -r * 0.36); g.closePath(); g.fill();
      } else if (sub === 'mushroom') {
        g.fillStyle = '#f7e7c8'; g.beginPath(); g.roundRect ? g.roundRect(-r * 0.3, -r * 0.08, r * 0.6, r * 0.86, r * 0.2) : g.rect(-r * 0.3, -r * 0.08, r * 0.6, r * 0.86); g.fill(); g.stroke();
        g.fillStyle = '#b87b4f'; g.beginPath(); g.ellipse(0, -r * 0.22, r * 0.9, r * 0.62, 0, Math.PI, Math.PI * 2); g.fill(); g.stroke();
        g.fillStyle = '#ffe7c1'; g.beginPath(); g.arc(-r * 0.35, -r * 0.38, r * 0.13, 0, Math.PI * 2); g.fill();
      } else if (sub === 'greens') {
        g.fillStyle = '#58c86b';
        for (var i = 0; i < 3; i++) {
          g.save(); g.rotate((i - 1) * 0.55); g.beginPath(); g.ellipse(0, -r * 0.28, r * 0.3, r * 0.78, 0, 0, Math.PI * 2); g.fill(); g.stroke(); g.restore();
        }
        g.fillStyle = '#2f8a45'; g.beginPath(); g.ellipse(0, r * 0.36, r * 0.35, r * 0.32, 0, 0, Math.PI * 2); g.fill();
      } else if (sub === 'garlic') {
        g.fillStyle = '#fff4d8'; g.beginPath(); g.ellipse(0, 2, r * 0.72, r * 0.82, 0, 0, Math.PI * 2); g.fill(); g.stroke();
        g.strokeStyle = '#c69a56'; g.lineWidth = 2.5;
        g.beginPath(); g.moveTo(-r * 0.35, -r * 0.3); g.quadraticCurveTo(0, -r * 0.55, r * 0.35, -r * 0.3); g.stroke();
      } else if (sub === 'meat') {
        g.fillStyle = '#d98264'; g.beginPath(); g.ellipse(0, 2, r * 0.88, r * 0.66, -0.2, 0, Math.PI * 2); g.fill(); g.stroke();
        g.strokeStyle = '#ffd0b5'; g.lineWidth = 4; g.beginPath(); g.moveTo(-r * 0.45, r * 0.1); g.quadraticCurveTo(0, -r * 0.4, r * 0.45, r * 0.02); g.stroke();
        g.fillStyle = '#f7e1c8'; g.beginPath(); g.arc(-r * 0.15, r * 0.1, r * 0.2, 0, Math.PI * 2); g.fill();
      } else {
        g.fillStyle = '#ffcc66'; g.beginPath(); g.arc(0, 0, r * 0.8, 0, Math.PI * 2); g.fill(); g.stroke();
      }
      g.restore();
    }

    function feastDrawPot(g, x, baseY) {
      var t = nowMs() / 1000;
      var r = (feast && feast.potR) || 96;
      var img = images.food && images.food.goldpot;
      // 新金锅原画 768×481：宽口双耳铜锅 + 金元宝徽记；尺寸约旧锅的 2.3 倍。
      var potW = r * 3.35;
      potW = Math.min(potW, viewport().w * .47);
      var asp = (img && img.width && img.height) ? img.height / img.width : 481 / 768;
      var potH = potW * asp;
      var top = baseY - potH + 8;
      g.save();
      var gy = top + potH * .55;
      var gr = potW * .78;
      var grd = g.createRadialGradient(x, gy, 10, x, gy, gr);
      grd.addColorStop(0, 'rgba(255,205,100,.38)');
      grd.addColorStop(.55, 'rgba(255,180,80,.15)');
      grd.addColorStop(1, 'rgba(255,180,80,0)');
      g.fillStyle = grd; g.beginPath(); g.arc(x, gy, gr, 0, Math.PI * 2); g.fill();
      // 蒸汽
      g.save(); g.globalCompositeOperation = 'lighter';
      for (var i = 0; i < 5; i++) {
        var ph = (t * .34 + i * .21) % 1;
        g.fillStyle = 'rgba(255,245,220,' + ((1 - ph) * .09).toFixed(3) + ')';
        g.beginPath();
        g.arc(x + Math.sin(t * 1.2 + i * 1.6) * (potW * .075), top + potH * .2 - ph * (potH * .48),
          potW * .055 + ph * potW * .075, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();
      // 地面光圈（静态目标圈，不是落点预测）
      g.strokeStyle = 'rgba(255,215,106,.58)'; g.lineWidth = 3; g.setLineDash([11, 10]);
      g.beginPath(); g.ellipse(x, baseY - 3, r + 12, 22, 0, 0, Math.PI * 2); g.stroke();
      g.setLineDash([]);
      if (img && img.width) {
        g.shadowColor = 'rgba(0,0,0,.32)'; g.shadowBlur = 22; g.shadowOffsetY = 9;
        g.drawImage(img, x - potW / 2, top, potW, potH);
        g.shadowColor = 'transparent'; g.shadowBlur = 0; g.shadowOffsetY = 0;
      } else {
        // 缺图兜底：只画简化的金色双耳大锅，绝不复用带粉色残留的旧 hotpot 图。
        g.fillStyle = '#d8892d'; g.strokeStyle = '#6b3a11'; g.lineWidth = 6;
        g.beginPath(); g.ellipse(x, top + potH * .58, potW * .43, potH * .43, 0, 0, Math.PI * 2); g.fill(); g.stroke();
        g.fillStyle = '#ffcf6b'; g.beginPath(); g.ellipse(x, top + potH * .28, potW * .45, potH * .2, 0, 0, Math.PI * 2); g.fill(); g.stroke();
        g.fillStyle = '#d5522c'; g.beginPath(); g.ellipse(x, top + potH * .3, potW * .35, potH * .13, 0, 0, Math.PI * 2); g.fill();
      }
      g.restore();
    }

    function feastDrawFx(g, ts) {
      var tnow = typeof ts === 'number' && Number.isFinite(ts) ? ts : nowMs();
      for (var i = FX.length - 1; i >= 0; i--) {
        var o = FX[i];
        var p = (tnow - o.t0) / (o.life * 1000);
        if (p >= 1) { FX.splice(i, 1); continue; }
        drawFx(g, o, p);
      }
    }

    function feastBanner(text) {
      if (!refs.feastBanner) return;
      refs.feastBanner.textContent = text;
      refs.feastBanner.classList.remove('on');
      void refs.feastBanner.offsetWidth;
      refs.feastBanner.classList.add('on');
    }

    function feastUpdateUi() {
      if (!feast || !refs.feastUi) return;
      setText(refs.feastTotal, feastTotalNow());
      for (var i = 0; i < refs.feastSteps.length; i++) {
        var el = refs.feastSteps[i];
        var n = i + 1;
        var done = !!(feast.done && ((n === 1 && feast.done.cut) || (n === 2 && feast.done.stomp)
          || (n === 3 && feast.done.fire) || (n === 4 && feast.done.serve)));
        var cls = 'fg-feast-step';
        if (done) cls += ' done';
        else if (feast.phase === n) cls += (feast.over && n < 4) ? ' fail' : ' on';
        if (el.className !== cls) el.className = cls;
      }
      var hint = '', prog = '';
      if (feast.phase === 1 && feast.cut) {
        hint = '按住划过 <b>8 份好料</b> · 躲开炸弹，漏 3 份重来';
        prog = '好料 ' + feast.cut.good + '/' + FEAST_C.CUT_TARGET + ' · 漏 ' + feast.cut.miss + '/' + FEAST_C.CUT_MISS_LIMIT;
      } else if (feast.phase === 2 && feast.stomp) {
        var st = feast.stomp;
        if (st.active && st.active.hard) {
          hint = st.holding ? (nowMs() - st.holdStart >= FEAST_C.STOMP_HARD_HOLD_MS
            ? '<b>可以松手了！</b> 金圈内重踩更高分' : '按住蓄力，等内圈蓄满') : '硬料 · <b>按住蓄力后松手</b>';
        } else {
          hint = '点一下踩料 · <b>等圈变金</b> 再踩更高分';
        }
        prog = '打料 ' + st.hits + '/' + FEAST_C.STOMP_TARGET + ' · 连击 ' + st.maxCombo + ' · 漏 ' + st.miss + '/' + FEAST_C.STOMP_MISS_LIMIT;
      } else if (feast.phase === 3 && feast.fire) {
        var fire = feast.fire;
        hint = '按住升温，松手降温 · 火心稳在<b>金区</b>';
        var ratio = fire.total > 0 ? Math.round(fire.inZone / fire.total * 100) : 0;
        prog = '起锅 ' + Math.round(fire.progress) + '% · 稳火 ' + ratio + '%';
        if (fire.total === 0) hint = '准备掌火 · 按住升温，松手降温';
      } else if (feast.phase === 4 && feast.serve) {
        var sv = feast.serve;
        if (sv.state === 'aim' || sv.state === 'miss') {
          hint = sv.feedback
            ? sv.feedback + ' · ' + (sv.state === 'miss' ? '回位中' : '等指针进入金区再点鲨猪')
            : '看准方向和力度 · <b>指针进金区时点鲨猪</b>';
        } else if (sv.state === 'flight') {
          hint = '出脚！';
        } else if (sv.state === 'hit') {
          hint = '<b>金锅接住了！</b>';
        }
        prog = '上菜分 ' + sv.score + ' · 踢空 ' + sv.misses + ' 次';
      }
      if (feast.over && feast.failReason && !feast.resultOpen) {
        hint = '<b>翻车了！</b>' + (feast.failReason || '') + ' — 整锅重来';
      }
      if (feast.helpOpen) hint = '已暂停 · 看完说明再继续';
      setHtml(refs.feastHint, hint);
      setText(refs.feastProgress, prog);
    }

    function feastStartCut() {
      var vp = viewport();
      var plan = [];
      var subs = ['tomato', 'mushroom', 'greens', 'corn', 'mushroom', 'tomato', 'greens', 'corn', 'tomato', 'mushroom'];
      for (var i = 0; i < 10; i++) plan.push({ kind: 'good', sub: subs[i % subs.length] });
      plan.push({ kind: 'bad', sub: 'bomb' });
      plan.push({ kind: 'bad', sub: 'bomb' });
      for (var j = plan.length - 1; j > 0; j--) {
        var k = Math.floor(Math.random() * (j + 1));
        var tmp = plan[j]; plan[j] = plan[k]; plan[k] = tmp;
      }
      for (var q = 0; q < 2; q++) {
        if (plan[q].kind !== 'good') {
          for (var z = 2; z < plan.length; z++) {
            if (plan[z].kind === 'good') { var tp = plan[q]; plan[q] = plan[z]; plan[z] = tp; break; }
          }
        }
      }
      feast.cut = { plan: plan, next: 0, spawnT: 0.3, items: [], trail: [], slicing: false, good: 0, miss: 0, combo: 0, maxCombo: 0, lastSliceAt: -9 };
      feast.done.cut = false; feast.score.cut = 0;
      feastPlacePig(0.14, 26);
      feastSetPot(Math.max(100, vp.w - 94), vp.h - 14);
    }

    function feastStartStomp() {
      var vp = viewport();
      var plan = [
        { sub: 'meat', hard: false }, { sub: 'garlic', hard: false }, { sub: 'mushroom', hard: false },
        { sub: 'meat', hard: true }, { sub: 'garlic', hard: false }, { sub: 'meat', hard: true },
        // 漏 3 份才失败，前两次失误后仍须有足够的料完成 6 次。
        { sub: 'mushroom', hard: false }, { sub: 'garlic', hard: false }
      ];
      feast.stomp = { plan: plan, next: 0, active: null, hits: 0, miss: 0, perfect: 0, heavy: 0, combo: 0, maxCombo: 0, nextAt: 0.55, holding: false, holdStart: 0 };
      feast.done.stomp = false; feast.score.stomp = 0;
      feastPlacePig(0.5, 96);
      feastSetPot(Math.max(100, vp.w - 94), vp.h - 14);
    }

    function feastStartFire() {
      var vp = viewport();
      feast.fire = {
        progress: FEAST_C.FIRE_START, marker: 0.46, zone: 0.5, zoneHalf: 0.13,
        zoneVel: (Math.random() < .5 ? -1 : 1) * rnd(.18, .32), nextT: 1.15,
        hold: false, inZone: 0, total: 0, warm: 1.15
      };
      feast.done.fire = false; feast.score.fire = 0;
      feastPlacePig(0.16, 26);
      feastSetPot(Math.max(150, vp.w * 0.5), vp.h - 14);
    }

    function feastServeLayout(previous) {
      var vp = viewport();
      var seed = previous ? previous.seed : { start: Math.random(), pot: Math.random(), angle: Math.random() };
      var plan = F.servePlan(vp, baseGeometry, seed);
      var s = feast.serve = Object.assign(plan, {
        seed: seed, state: 'aim', misses: previous ? previous.misses : 0,
        score: previous ? previous.score : FEAST_C.SERVE_START,
        oscT: previous ? previous.oscT : rnd(.35, 1.35),
        feedback: previous ? previous.feedback : '', flightT: 0
      });
      Object.assign(s, F.serveAim(s, s.oscT));
      Object.assign(S.pos, s.pigHome, { vx:0, vy:0, rot:0, flying:false, returning:false });
      S.bs.dir = 1;
      feastSetPot(s.potX, vp.h - 14);
    }
    function feastStartServe() {
      feast.done.serve = false; feast.score.serve = 0;
      feastServeLayout();
    }


    function startFeast() {
      if (!layerEl) return;
      if (refs.feastHelp) refs.feastHelp.classList.remove('on');
      if (refs.feastResult) refs.feastResult.classList.remove('on');
      if (refs.feastBanner) refs.feastBanner.classList.remove('on');
      S.mode = 'kick'; S.variant = 'boss'; S.ended = false; S.won = false; S.playing = true; S.score = 0;
      S.aiStarted = false; S.charging = false; S.holdCharging = false; S.flurry = false;
      S.pos.flying = false; S.pos.returning = false; S.pos.vx = 0; S.pos.vy = 0; S.pos.rot = 0;
      S.bs.state = 'idle'; S.bs.t = 99; S.bs.dir = 1; S.pot = null; S.kickPending = 0; S.shake = 0;
      S.proj = []; S.reticle = null; S.sound = soundOn;
      feast = {
        active: true, gen: ++feastGen, phase: 1, phaseT: 0, busy: false, over: false,
        resultOpen: false, helpOpen: false, failReason: '',
        done: { cut: false, stomp: false, fire: false, serve: false },
        score: { cut: 0, stomp: 0, fire: 0, serve: 0 },
        potX: 0, potBase: 0, potR: F.SERVE.radius, reward: null,
        cut: null, stomp: null, fire: null, serve: null
      };
      layerEl.classList.add('fg-kickboss', 'fg-feast');
      FX.length = 0; cracks.length = 0;
      if (refs.fxdom) refs.fxdom.innerHTML = '';
      setPetOpacity(1); setPetFilter('');
      startFeastPhase(1);
    }

    function startFeastPhase(n) {
      if (!feast || !feast.active) return;
      feast.phase = n; feast.phaseT = 0; feast.busy = false; feast.over = false; feast.failReason = '';
      S.ended = false; S.playing = true; S.won = false; S.shake = 0;
      S.pos.flying = false; S.pos.returning = false; S.pos.vx = 0; S.pos.vy = 0; S.pos.rot = 0;
      S.charging = false; S.holdCharging = false; S.bs.state = 'idle'; S.bs.t = 99; S.bs.dir = 1;
      FX.length = 0; cracks.length = 0;
      if (refs.fxdom) refs.fxdom.innerHTML = '';
      if (refs.feastBanner) refs.feastBanner.classList.remove('on');
      if (n === 1) feastStartCut();
      else if (n === 2) feastStartStomp();
      else if (n === 3) feastStartFire();
      else feastStartServe();
      feastUpdateUi();
      updateCursor();
      applyPetPose();
    }

    /* ---------- ① 切配 ---------- */
    function feastCutSpawn() {
      var c = feast && feast.cut;
      if (!c || c.next >= c.plan.length) return;
      var vp = viewport();
      var p = c.plan[c.next++];
      var r = rnd(29, 36);
      c.items.push({
        kind: p.kind, sub: p.sub, x: rnd(vp.w * 0.16, vp.w * 0.84), y: vp.h + 36,
        vx: rnd(-150, 150), vy: -rnd(720, 950) * Math.min(1, Math.sqrt((vp.h - 100) / 460)),
        r: r, rot: rnd(0, 6.28), vr: rnd(-2.4, 2.4), sliced: false
      });
    }

    function feastTickCut(dt) {
      var c = feast.cut;
      if (!c || c.stopped) return;
      c.spawnT -= dt;
      if (c.spawnT <= 0 && c.next < c.plan.length) {
        feastCutSpawn();
        c.spawnT = 0.5;
      }
      var vp = viewport();
      for (var i = c.items.length - 1; i >= 0; i--) {
        var it = c.items[i];
        it.vy += 980 * dt;
        it.x += it.vx * dt;
        it.y += it.vy * dt;
        if (it.x < it.r + 4) { it.x = it.r + 4; it.vx = Math.abs(it.vx); }
        if (it.x > vp.w - it.r - 4) { it.x = vp.w - it.r - 4; it.vx = -Math.abs(it.vx); }
        it.rot += it.vr * dt;
        if (it.y > vp.h + 60) {
          c.items.splice(i, 1);
          if (it.kind === 'good' && !it.sliced) {
            c.miss++;
            c.combo = 0;
            sfx('miss'); addShake(3);
            if (c.miss >= FEAST_C.CUT_MISS_LIMIT) { feastFail('好料漏太多了！'); return; }
          }
        }
      }
      var now = nowMs();
      while (c.trail.length && now - c.trail[0].t > 190) c.trail.shift();
      if (feast.phaseT > FEAST_C.CUT_TIME) { feastFail('备菜超时了！'); return; }
    }

    function feastCutCheckPoint(x, y) {
      var c = feast && feast.cut;
      if (!c || c.stopped || feast.over || feast.busy) return;
      for (var i = 0; i < c.items.length; i++) {
        var it = c.items[i];
        if (!it.sliced && Math.hypot(x - it.x, y - it.y) <= it.r + 13) feastCutSliceItem(i);
      }
    }

    function feastCutCheckSegment(x1, y1, x2, y2) {
      var c = feast && feast.cut;
      if (!c || c.stopped || feast.over || feast.busy) return;
      for (var i = 0; i < c.items.length; i++) {
        var it = c.items[i];
        if (!it.sliced && feastSegDist(it.x, it.y, x1, y1, x2, y2) <= it.r + 9) feastCutSliceItem(i);
      }
    }

    function feastCutSliceItem(index) {
      var c = feast && feast.cut;
      if (!c || feast.over) return;
      var it = c.items[index];
      if (!it || it.sliced) return;
      it.sliced = true;
      if (it.kind === 'bad') { feastFail('切到炸弹了！'); return; }
      c.good++;
      c.combo = (nowMs() - c.lastSliceAt < 650) ? c.combo + 1 : 1;
      c.lastSliceAt = nowMs();
      c.maxCombo = Math.max(c.maxCombo, c.combo);
      c.items.splice(index, 1);
      sfx('punch'); addShake(2);
      spawnDmg(it.x, it.y - 26, c.combo > 1 ? ('连切 x' + c.combo) : '切!', '#ffe2a0', 24);
      for (var k = 0; k < 7; k++) {
        fxPush({ type: 'ink', x: it.x, y: it.y, ang: rnd(0, 6.28), spd: rnd(100, 280),
          r0: rnd(4, 9), r1: 1.5, life: rnd(.22, .46), seed: rnd(0, 999), dark: false, a: .8 });
      }
      fxPush({ type: 'ring', x: it.x, y: it.y, r1: 75, w: 5, life: .28 });
      if (c.good >= FEAST_C.CUT_TARGET) {
        c.stopped = true;
        var ratio = clamp((c.good / FEAST_C.CUT_TARGET) * 0.55 + clamp((c.maxCombo - 1) / 4, 0, 1) * 0.25 + (c.miss === 0 ? 0.20 : 0), 0, 1);
        var score = Math.round(clamp(60 + 40 * ratio, 60, 100));
        feastCompletePhase('cut', score, '备菜完成');
      }
    }

    /* ---------- ② 打料 ---------- */
    function feastStompSpawn() {
      var st = feast && feast.stomp;
      if (!st || st.next >= st.plan.length) return;
      var p = st.plan[st.next];
      var idx = st.next++;
      var vp = viewport();
      st.active = {
        index: idx, sub: p.sub, hard: !!p.hard, spawnedAt: nowMs(),
        ringMs: p.hard ? 1380 : FEAST_C.STOMP_RING_MS,
        x: S.pos.x + baseGeometry.W * 0.5, y: vp.h - 64, r: 44
      };
    }

    function feastTickStomp(dt) {
      var st = feast.stomp;
      if (!st) return;
      if (!st.active && st.next < st.plan.length && feast.phaseT >= st.nextAt) feastStompSpawn();
      if (st.active) {
        var el = nowMs() - st.active.spawnedAt;
        if (el >= st.active.ringMs) {
          st.active = null; st.miss++; st.combo = 0; st.holding = false; st.holdStart = 0;
          sfx('miss'); addShake(3);
          spawnDmg(S.pos.x + baseGeometry.W * 0.5, viewport().h - 110, '漏了', '#aeb9cc', 24);
          if (st.miss >= FEAST_C.STOMP_MISS_LIMIT) { feastFail('漏料太多了！'); return; }
          st.nextAt = feast.phaseT + 0.32;
        }
      }
      if (st.next >= st.plan.length && !st.active) { feastFail('料没打完！'); return; }
      if (feast.phaseT > FEAST_C.STOMP_TIME) { feastFail('打料超时了！'); return; }
    }

    function feastStompHit(heavy) {
      var st = feast && feast.stomp;
      if (!st || !st.active || feast.over || feast.busy) return;
      var a = st.active;
      var p = clamp((nowMs() - a.spawnedAt) / a.ringMs, 0, 1);
      var perfect = p >= 0.52 && p <= 0.95;
      st.active = null; st.hits++;
      if (perfect) st.perfect++;
      if (heavy) st.heavy++;
      st.combo = (perfect || heavy) ? st.combo + 1 : 0;
      st.maxCombo = Math.max(st.maxCombo, st.combo);
      st.holding = false; st.holdStart = 0;
      playAction(F.FIGHT_ACTIONS.attack, 1.35);
      later(150, function () { if (feast && feast.active && feast.phase === 2 && !feast.over) playAction(F.FIGHT_ACTIONS.idle, 1); });
      sfx(heavy ? 'heavy' : 'punch'); addShake(heavy ? 10 : 4);
      fxPush({ type: 'foot', x0: a.x, y0: a.y - 170, x1: a.x, y1: a.y + 8, rot: Math.PI / 2, life: .13, sc: .96 });
      fxPush({ type: 'ring', x: a.x, y: a.y, r1: heavy ? 150 : 100, w: heavy ? 8 : 5, life: .38 });
      fxPush({ type: 'burst', x: a.x, y: a.y, r: heavy ? 90 : 62, life: .17 });
      for (var k = 0; k < (heavy ? 10 : 6); k++) {
        fxPush({ type: 'ink', x: a.x, y: a.y, ang: rnd(-Math.PI, 0), spd: rnd(80, 250),
          r0: rnd(4, 10), r1: 1.5, life: rnd(.2, .42), seed: rnd(0, 999), dark: false, a: .8 });
      }
      spawnDmg(a.x, a.y - 60, perfect ? '完美踩!' : (heavy ? '重踩!' : '踩中!'), perfect ? '#b8ffb0' : '#ffe2a0', 27);
      if (st.hits >= FEAST_C.STOMP_TARGET) {
        var bonus = Math.round(40 * clamp((st.perfect + st.heavy * 0.5) / FEAST_C.STOMP_TARGET, 0, 1));
        var score = Math.round(clamp(60 + bonus - st.miss * 8, 0, 100));
        feastCompletePhase('stomp', score, '打料完成');
      } else {
        st.nextAt = feast.phaseT + 0.30;
      }
    }

    /* ---------- ③ 掌火 ---------- */
    function feastTickFire(dt) {
      var fire = feast.fire;
      if (!fire) return;
      if (fire.warm > 0) { fire.warm = Math.max(0, fire.warm - dt); return; }
      fire.total += dt;
      fire.zone += fire.zoneVel * dt;
      if (fire.zone < 0.16) { fire.zone = 0.16; fire.zoneVel = Math.abs(fire.zoneVel); }
      if (fire.zone > 0.84) { fire.zone = 0.84; fire.zoneVel = -Math.abs(fire.zoneVel); }
      fire.nextT -= dt;
      if (fire.nextT <= 0) {
        fire.nextT = rnd(0.9, 2.0);
        var nv = rnd(-0.62, 0.62);
        if (Math.abs(nv) < 0.12) nv = nv < 0 ? -0.2 : 0.2;
        fire.zoneVel = nv;
        fire.zoneHalf = rnd(0.105, 0.16);
      }
      if (fire.hold) fire.marker += 0.92 * dt; else fire.marker -= 0.86 * dt;
      fire.marker = clamp(fire.marker, 0, 1);
      var inside = Math.abs(fire.marker - fire.zone) <= fire.zoneHalf;
      if (inside) { fire.inZone += dt; fire.progress += FEAST_C.FIRE_GAIN * dt; }
      else { fire.progress -= FEAST_C.FIRE_LOSS * dt; }
      if (fire.progress >= 100) {
        fire.progress = 100;
        var ratio = fire.total > 0 ? clamp(fire.inZone / fire.total, 0, 1) : 0;
        var score = Math.round(clamp(60 + 40 * ratio, 60, 100));
        feastCompletePhase('fire', score, '掌火完成');
        return;
      }
      if (fire.progress <= 0) { fire.progress = 0; feastFail('烧焦了！'); }
    }

    /* ---------- ④ 上菜 ---------- */
    function feastServeLaunch() {
      var s = feast && feast.serve;
      if (!s || s.state !== 'aim' || feast.over || feast.busy) return;
      s.state = 'flight'; s.feedback = ''; s.flightT = 0;
      s.shot = F.serveShot(s.angle, s.power);
      s.diff = s.shot.range + s.pigHome.x + baseGeometry.W / 2 - s.potX;
      S.pos.vx = s.shot.vx;
      S.pos.vy = s.shot.vy;
      S.pos.flying = true; S.pos.rot = 0; S.bs.dir = 1;
      var cx = S.pos.x + baseGeometry.W / 2, cy = S.pos.y + baseGeometry.H / 2;
      addShake(8); sfx('whoosh');
      fxKickFlurry(cx, cy, -s.angle);
      later(90, function () {
        if (feast && feast.active && feast.phase === 4 && feast.serve && feast.serve.state === 'flight') playAction(F.FIGHT_ACTIONS.air, 1);
      });
      feastUpdateUi();
    }

    function feastTickServe(dt) {
      var s = feast.serve;
      if (!s) return;
      if (s.state === 'aim') {
        s.oscT += dt;
        Object.assign(s, F.serveAim(s, s.oscT));
        return;
      }
      if (s.state !== 'flight') return;
      s.flightT += dt;
      var p = S.pos;
      var point = F.servePosition(s, s.shot, s.flightT);
      p.x = point.x; p.y = point.y;
      p.vy = s.shot.vy + F.SERVE.gravity * s.flightT;
      p.rot = Math.sin(Math.PI * Math.min(1, s.flightT / s.shot.duration)) * 22;
      if (!point.done) return;
      p.vy = 0; p.vx = 0; p.rot = 0; p.flying = false;
      var diff = s.diff;
      if (Math.abs(diff) <= feast.potR) feastServeHit();
      else feastServeMiss(diff);
    }
    function feastServeHit() {
      var s = feast && feast.serve;
      if (!s) return;
      s.state = 'hit';
      var vp = viewport();
      S.pos.x = clamp(s.potX - baseGeometry.W / 2, 8, Math.max(8, vp.w - baseGeometry.W - 8));
      S.pos.y = clamp(s.floor - baseGeometry.H - 4, 64, Math.max(64, vp.h - baseGeometry.H - 10));
      S.pos.vx = 0; S.pos.vy = 0; S.pos.rot = 0; S.pos.flying = false; S.bs.dir = 1;
      feast.score.serve = Math.max(0, Math.round(s.score));
      feast.done.serve = true;
      feast.over = true; feast.busy = true; S.playing = false;
      S.potHitAt = nowMs();
      sfx('pot'); addShake(18);
      playAction(F.FIGHT_ACTIONS.smug, 1);
      fxPush({ type: 'flash', life: .3, a: .16 });
      fxPush({ type: 'ring', x: s.potX, y: s.floor - 84, r1: 290, w: 13, life: .85 });
      fxPush({ type: 'ring', x: s.potX, y: s.floor - 84, r1: 185, w: 7, life: .55 });
      for (var i = 0; i < 18; i++) {
        fxPush({ type: 'ink', x: s.potX + rnd(-55, 55), y: s.floor - 120, ang: rnd(-2.6, -0.5),
          spd: rnd(130, 380), r0: rnd(5, 12), r1: 1.5, life: rnd(.4, .85), seed: rnd(0, 999), dark: false, a: .8 });
      }
      spawnDmg(s.potX, s.floor - 170, '上菜 +' + s.score, '#ffd76a', 36);
      feastBanner('大 满 贯');
      // 命中的这一刻就提交。提前关掉 1.2 秒的庆祝动画也不丢奖励。
      feastRequestReward(feastTotalNow());
      feastUpdateUi();
      later(1200, function () { if (feast && feast.active) feastShowResult(); });
    }

    function feastServeMiss(diff) {
      var s = feast && feast.serve;
      if (!s) return;
      s.state = 'miss';
      s.misses++;
      s.score = Math.max(0, s.score - FEAST_C.SERVE_MISS);
      s.feedback = (diff > 0 ? '踢远了，下次轻些' : '差一点，再用力些') + '（' + Math.abs(Math.round(diff)) + ' px）';
      S.pos.flying = false; S.pos.vx = 0; S.pos.vy = 0; S.pos.rot = 0; S.bs.dir = 1;
      S.potMissAt = nowMs();
      addShake(5); sfx('miss');
      playAction(F.FIGHT_ACTIONS.sigh, 1);
      feastBanner('没 进');
      feastUpdateUi();
      var thisServe = s;
      later(980, function () {
        if (!feast || !feast.active || !feast.serve || feast.serve !== thisServe || thisServe.state !== 'miss') return;
        S.pos.x = thisServe.pigHome.x;
        S.pos.y = thisServe.pigHome.y;
        S.pos.rot = 0; S.pos.flying = false; S.bs.dir = 1;
        thisServe.state = 'aim';
        thisServe.oscT = rnd(.35, 1.35);
        Object.assign(thisServe, F.serveAim(thisServe, thisServe.oscT));
        playAction(F.FIGHT_ACTIONS.idle, 1);
        feastUpdateUi();
        applyPetPose();
      });
    }

    /* ---------- 四段流转 ---------- */
    function feastCompletePhase(key, score, title) {
      if (!feast || feast.over || feast.busy) return;
      feast.score[key] = Math.max(0, Math.round(score));
      feast.done[key] = true;
      feast.busy = true; S.playing = false;
      feastCancelInputs();
      if (key === 'cut' && feast.cut) feast.cut.stopped = true;
      feastUpdateUi();
      feastBanner(title + '\n+' + score + ' 分');
      sfx('ding'); addShake(8);
      var order = ['cut', 'stomp', 'fire', 'serve'];
      var idx = order.indexOf(key) + 1;
      if (idx > 0 && idx < 4) {
        later(1000, function () {
          if (feast && feast.active && !feast.over) startFeastPhase(idx + 1);
        });
      }
    }

    function feastFail(reason) {
      if (!feast || feast.over) return;
      feast.over = true; feast.busy = true; S.playing = false;
      feast.failReason = reason || '翻车了';
      if (feast.cut) feast.cut.stopped = true;
      feastUpdateUi();
      feastBanner(feast.failReason + '\n整锅重来');
      sfx('miss'); addShake(10);
      playAction(F.FIGHT_ACTIONS.smug, 1);
      later(1100, function () {
        if (feast && feast.active) startRound('kick', 'boss');
      });
    }

    function feastShowResult() {
      if (!feast || !feast.active || feast.resultOpen) return;
      var s = feast.serve || { score: 0, misses: 0 };
      feast.score.serve = Math.max(0, Math.round(s.score));
      feast.done.serve = true;
      feast.over = true; feast.busy = true; feast.resultOpen = true; feast.helpOpen = false;
      S.ended = true; S.won = true; S.playing = false;
      feastCancelInputs();
      var total = feastTotalNow();
      var rows = [
        ['① 切配', feast.score.cut, ''],
        ['② 打料', feast.score.stomp, ''],
        ['③ 掌火', feast.score.fire, ''],
        ['④ 上菜', feast.score.serve, '（踢空 ' + s.misses + ' 次）']
      ];
      var html = '';
      for (var i = 0; i < rows.length; i++) {
        html += '<div class="fg-feast-row"><span>' + rows[i][0] + rows[i][2] + '</span><b>' + rows[i][1] + '</b></div>';
      }
      html += '<div class="fg-feast-row total"><span>总分（满分 400）</span><b>' + total + '</b></div>';
      setHtml(refs.feastRows, html);
      setText(refs.feastRtitle, '金锅大满贯');
      if (refs.feastResult) refs.feastResult.classList.add('on');
      feastRenderReward();
      feastUpdateUi();
      updateCursor();
    }

    function feastRewardNumber(n) {
      var v = Number(n) || 0;
      return (Math.round(v * 10) / 10).toString().replace(/\.0$/, '');
    }

    function feastRenderReward() {
      if (!refs.feastReward || !feast) return;
      var r = feast.reward;
      if (!r) { setHtml(refs.feastReward, ''); return; }
      if (r.state === 'loading') {
        setHtml(refs.feastReward, '🐷 <b>猪猪食堂</b>：正在给鲨猪开饭…');
        return;
      }
      if (r.state === 'error') {
        setHtml(refs.feastReward, '🐷 <b>猪猪食堂</b>：奖励结算失败（<span></span>）'
          + ' <button type="button" data-fg-act="feast-reward-retry">重试领奖</button>');
        refs.feastReward.querySelector('span').textContent = r.error || '网络错误';
        return;
      }
      var d = r.data || {};
      if (d.already) {
        setHtml(refs.feastReward, '🐷 <b>猪猪食堂</b>：今天第一次成功的满贯奖励已经领过啦（每天仅首次成功发放）；这锅只记成绩。');
        return;
      }
      if (d.ok === false) {
        setHtml(refs.feastReward, '🐷 <b>猪猪食堂</b>：这次没能领到奖励（<span></span>）');
        refs.feastReward.querySelector('span').textContent = d.reason || '结算失败';
        return;
      }
      var ap = d.applied || {};
      var food = Number(ap.food) || 0;
      var drink = Number(ap.drink) || 0;
      var full = (food === 0 && drink === 0 && Number(d.reward) > 0);
      var html2 = '🐷 <b>猪猪食堂</b> · 今日首次成功奖励<br>'
        + '<span class="' + (full ? 'warn' : 'ok') + '">饱食 +' + feastRewardNumber(food) + ' · 渴度 +' + feastRewardNumber(drink) + '</span>';
      if (full) html2 += '<br><span class="warn">鲨猪已经吃饱喝足了，实际没有再加；今日首次奖励已用掉。</span>';
      else if (Number(d.reward) > 0 && (food < Number(d.reward) || drink < Number(d.reward))) {
        html2 += '<br>食堂数值已接近上限，本次按实际封顶发放（原奖励 ' + Number(d.reward) + '）。';
      }
      html2 += '<br>按四段总分 ' + (Number(d.total) || r.total) + ' / 400 换算，满分对应饱食、渴度各 +100。每天只有第一次成功有奖励。';
      setHtml(refs.feastReward, html2);
    }

    function feastRequestReward(total) {
      if (!feast) return;
      var gen = feast.gen;
      if (feast.reward && (feast.reward.state === 'loading' || feast.reward.state === 'done')) return;
      feast.reward = { state: 'loading', total: total, data: null, error: '' };
      feastRenderReward();
      var fetchFn = root.fetch || (typeof fetch === 'function' ? fetch : null);
      if (!fetchFn) {
        feast.reward = { state: 'error', total: total, data: null, error: 'fetch 不可用' };
        feastRenderReward(); return;
      }
      try {
        fetchFn.call(root, API + '/feast/reward', {
          method: 'POST', credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ win: true, total: total })
        }).then(function (resp) {
          return resp.text().then(function (txt) {
            var data;
            try { data = JSON.parse(txt); }
            catch (_) { data = { ok: false, reason: String(txt || '').trim().slice(0, 120) || ('HTTP ' + resp.status) }; }
            return { ok: resp.ok, status: resp.status, data: data };
          });
        }).then(function (resp) {
          if (!feast || feast.gen !== gen) return;
          if (!resp.ok || !resp.data || resp.data.ok === false) {
            feast.reward = { state: 'error', total: total, data: resp.data || null, error: (resp.data && resp.data.reason) || ('HTTP ' + resp.status) };
          } else {
            feast.reward = { state: 'done', total: total, data: resp.data };
          }
          feastRenderReward();
        }).catch(function (err) {
          if (!feast || feast.gen !== gen) return;
          feast.reward = { state: 'error', total: total, data: null, error: String((err && err.message) || err) };
          feastRenderReward();
        });
      } catch (err) {
        feast.reward = { state: 'error', total: total, data: null, error: String((err && err.message) || err) };
        feastRenderReward();
      }
    }

    function feastOpenHelp() {
      if (!feast || !feast.active || feast.resultOpen || feast.helpOpen || feast.over || feast.busy) return;
      feast.helpOpen = true;
      feast.pausedAt = nowMs();
      feastCancelInputs();
      if (refs.feastHelp) refs.feastHelp.classList.add('on');
      feastUpdateUi();
    }
    function feastCloseHelp() {
      if (!feast || !feast.helpOpen) return;
      if (feast.stomp && feast.stomp.active) feast.stomp.active.spawnedAt += nowMs() - feast.pausedAt;
      feast.helpOpen = false;
      if (refs.feastHelp) refs.feastHelp.classList.remove('on');
      feastUpdateUi();
      updateCursor();
    }

    function feastCancelInputs() {
      if (feast) {
        if (feast.cut) feast.cut.slicing = false;
        if (feast.stomp) { feast.stomp.holding = false; feast.stomp.holdStart = 0; }
        if (feast.fire) feast.fire.hold = false;
      }
      try { finishPointer(); } catch (_) { /* ignore */ }
    }

    function feastPointerDown(evt) {
      if (!feast || !feast.active || feast.helpOpen || feast.resultOpen || feast.over || feast.busy) return;
      var target = evt.target;
      if (target && target.closest && target.closest('button[data-fg-act], .fg-feast-overlay, .fg-feast-card')) return;
      if (typeof evt.button === 'number' && evt.button !== 0) return;
      hover.x = evt.clientX; hover.y = evt.clientY; hover.inside = true;
      updateCursor();
      try { evt.preventDefault(); } catch (_) { /* ignore */ }
      audio();
      if (feast.phase === 1) {
        var c = feast.cut;
        if (c && !c.stopped) {
          c.slicing = true;
          c.trail = [{ x: evt.clientX, y: evt.clientY, t: nowMs() }];
          pointer = { id: evt.pointerId };
          try { layerEl.setPointerCapture(evt.pointerId); } catch (_) { /* ignore */ }
          feastCutCheckPoint(evt.clientX, evt.clientY);
        }
      } else if (feast.phase === 2) {
        var st = feast.stomp;
        if (!st || !st.active) return;
        if (st.active.hard) {
          st.holding = true; st.holdStart = nowMs();
          pointer = { id: evt.pointerId };
          try { layerEl.setPointerCapture(evt.pointerId); } catch (_) { /* ignore */ }
          playAction(F.FIGHT_ACTIONS.windup, 1.2);
        } else {
          feastStompHit(false);
        }
      } else if (feast.phase === 3) {
        if (feast.fire) {
          feast.fire.hold = true;
          pointer = { id: evt.pointerId };
          try { layerEl.setPointerCapture(evt.pointerId); } catch (_) { /* ignore */ }
        }
      } else if (feast.phase === 4) {
        var s = feast.serve;
        if (!s || s.state !== 'aim') return;
        if (hitPet(evt.clientX, evt.clientY)) feastServeLaunch();
      }
      feastUpdateUi();
    }

    function feastPointerMove(evt) {
      if (!feast || !feast.active) return;
      if (feast.phase === 1 && feast.cut && feast.cut.slicing) {
        var c = feast.cut;
        var now = nowMs();
        var tr = c.trail;
        var last = tr.length ? tr[tr.length - 1] : null;
        var x = evt.clientX, y = evt.clientY;
        if (last) feastCutCheckSegment(last.x, last.y, x, y);
        if (feast.over) { c.slicing = false; return; }
        feastCutCheckPoint(x, y);
        tr.push({ x: x, y: y, t: now });
        while (tr.length > 36) tr.shift();
        while (tr.length && now - tr[0].t > 190) tr.shift();
      }
    }

    function feastPointerUp(evt) {
      if (!feast || !feast.active) return;
      if (feast.phase === 1 && feast.cut) feast.cut.slicing = false;
      if (feast.phase === 2 && feast.stomp) {
        var st = feast.stomp;
        if (st.holding) {
          var held = nowMs() - st.holdStart;
          st.holding = false; st.holdStart = 0;
          if (st.active && st.active.hard) {
            if (held >= FEAST_C.STOMP_HARD_HOLD_MS) feastStompHit(true);
            else {
              spawnDmg(st.active.x, st.active.y - 54, '要按住蓄力再松手', '#ffe2a0', 22);
              playAction(F.FIGHT_ACTIONS.idle, 1);
            }
          }
        }
      }
      if (feast.phase === 3 && feast.fire) feast.fire.hold = false;
      finishPointer();
      updateCursor();
      feastUpdateUi();
    }

    function feastTick(dt, ts) {
      if (!feast || !feast.active) return;
      S.shake = Math.max(0, S.shake - dt * 90);
      if (!feast.over && !feast.busy && !feast.helpOpen && !feast.resultOpen) {
        feast.phaseT += dt;
        if (feast.phase === 1) feastTickCut(dt);
        else if (feast.phase === 2) feastTickStomp(dt);
        else if (feast.phase === 3) feastTickFire(dt);
        else if (feast.phase === 4) feastTickServe(dt);
      }
      applyPetPose();
      if (feastDraw) feastDraw(ts);
      feastUpdateUi();
      updateCursor();
    }

    /* ---------- 金锅 v2 画面 ---------- */
    function feastDrawCut(g) {
      feastDrawPot(g, feast.potX, feast.potBase);
      var c = feast.cut;
      if (!c) return;
      for (var i = 0; i < c.items.length; i++) {
        var it = c.items[i];
        g.save();
        g.globalAlpha = .97;
        feastDrawFood(g, it.sub, it.x, it.y, it.r, it.rot);
        g.restore();
      }
      var now = nowMs();
      if (c.trail.length > 1) {
        g.save();
        g.lineCap = 'round'; g.lineJoin = 'round';
        for (var pass = 0; pass < 2; pass++) {
          for (var j = 1; j < c.trail.length; j++) {
            var a = c.trail[j - 1], b = c.trail[j];
            var age = now - b.t;
            if (age > 190) continue;
            var al = clamp(1 - age / 190, 0, 1);
            g.strokeStyle = pass === 0 ? '#243358' : '#5bffec';
            g.globalAlpha = al;
            g.lineWidth = pass === 0 ? 12 : 6;
            g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
          }
        }
        g.restore();
      }
    }

    function feastDrawStomp(g) {
      feastDrawPot(g, feast.potX, feast.potBase);
      var st = feast.stomp;
      if (!st) return;
      var vp = viewport();
      var cx = S.pos.x + baseGeometry.W * 0.5;
      // 案板
      g.save();
      var w = Math.min(408, vp.w * .58);
      g.translate(cx, vp.h - 64);
      g.strokeStyle = '#422038'; g.lineWidth = 4;
      g.fillStyle = '#a34e2e';
      feastRoundRect(g, -w / 2, -27, w, 80, 27); g.fill(); g.stroke();
      var wood = g.createLinearGradient(0, -38, 0, 40);
      wood.addColorStop(0, '#ffefad'); wood.addColorStop(.12, '#f8bd66');
      wood.addColorStop(.9, '#ec934a'); wood.addColorStop(1, '#ffd987');
      g.fillStyle = wood;
      feastRoundRect(g, -w / 2, -38, w, 78, 28); g.fill(); g.stroke();
      g.clip();
      g.strokeStyle = '#a14a2d66'; g.lineWidth = 2;
      for (var k = 1; k < 4; k++) {
        g.beginPath(); g.moveTo(-w / 2, k * 19 - 38); g.lineTo(w / 2, k * 19 - 38); g.stroke();
      }
      g.fillStyle = '#864933';
      for (var side = -1; side <= 1; side += 2) {
        g.beginPath(); g.ellipse(side * (w / 2 - 26), 1, 9, 16, 0, 0, Math.PI * 2); g.fill();
      }
      g.restore();
      if (!st.active) return;
      var a = st.active;
      var p = clamp((nowMs() - a.spawnedAt) / a.ringMs, 0, 1);
      var sweet = p >= 0.52 && p <= 0.95;
      // 目标圈
      g.save();
      g.setLineDash([7, 7]);
      g.strokeStyle = '#673228'; g.lineWidth = 2.5;
      g.beginPath(); g.arc(a.x, a.y, a.r * 1.08, 0, Math.PI * 2); g.stroke();
      g.setLineDash([]);
      g.restore();
      g.save();
      g.translate(a.x, a.y);
      var wob = Math.sin(nowMs() / 130) * 0.055;
      feastDrawFood(g, a.sub, 0, 0, a.r * 0.9, wob);
      g.restore();
      // 收缩节奏圈
      var rr = a.r * (1.95 - (1.95 - 0.85) * p);
      g.save();
      g.lineWidth = sweet ? 7 : 4;
      g.strokeStyle = sweet ? '#ffcb32' : '#55d1f8';
      g.shadowColor = sweet ? '#ff8123' : '#382848';
      g.shadowBlur = sweet ? 18 : 8;
      g.beginPath(); g.arc(a.x, a.y, rr, 0, Math.PI * 2); g.stroke();
      g.restore();
      if (a.hard) {
        g.save();
        g.font = '900 13px "Microsoft YaHei",sans-serif'; g.textAlign = 'center';
        g.lineWidth = 4; g.strokeStyle = 'rgba(8,10,18,.9)';
        var txt = !st.holding ? '硬料 · 按住蓄力'
          : nowMs() - st.holdStart >= FEAST_C.STOMP_HARD_HOLD_MS ? '松手重踩！' : '蓄力中…';
        g.strokeText(txt, a.x, a.y - a.r - 20);
        g.fillStyle = st.holding ? '#fff2b8' : '#ffb8a6';
        g.fillText(txt, a.x, a.y - a.r - 20);
        if (st.holding) {
          var hf = clamp((nowMs() - st.holdStart) / FEAST_C.STOMP_HARD_HOLD_MS, 0, 1);
          g.strokeStyle = hf >= 1 ? '#b8ffb0' : '#ffd76a';
          g.lineWidth = 7; g.lineCap = 'round';
          g.beginPath(); g.arc(a.x, a.y, a.r * 1.45, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * hf); g.stroke();
        }
        g.restore();
      }
    }

    function feastDrawFire(g) {
      var vp = viewport();
      var fire = feast.fire;
      if (!fire) return;
      // 火苗随火心高低变化，火花只在稳火时升起。
      var heat = fire.marker, steady = Math.abs(heat - fire.zone) <= fire.zoneHalf;
      var t = reduced ? 0 : feast.phaseT;
      g.save();
      g.translate(feast.potX, feast.potBase - 8);
      var scale = Math.min(1, vp.w * .47 / 322);
      g.scale(scale, scale);
      for (var i = -4; i <= 4; i++) {
        var x = i * 31, wave = Math.sin(t * 8 + i * 2.7);
        var h = (42 + 75 * heat) * (1 + wave * .13);
        g.save(); g.translate(x, 8 - Math.abs(i) * 4);
        g.fillStyle = '#ff672c'; g.strokeStyle = '#9d3535'; g.lineWidth = 3;
        g.beginPath(); g.moveTo(-22,0);
        g.bezierCurveTo(-40,-h*.4,5,-h*.54,14*wave,-h);
        g.bezierCurveTo(12,-h*.84,40,-h*.25,19,0);
        g.quadraticCurveTo(0,13,-22,0); g.fill(); g.stroke();
        g.fillStyle = '#ffe767';
        g.beginPath(); g.ellipse(0,-h*.22,12,h*.28, wave*.34,0,Math.PI*2); g.fill();
        if (steady) {
          var sparkT = (t * .83 + i * .49 + 3) % 1;
          g.fillStyle = '#ff9735'; g.globalAlpha = 1 - sparkT;
          g.beginPath(); g.arc(x*.2+wave*8,-h-90*sparkT,5,0,Math.PI*2); g.fill();
        }
        g.restore();
      }
      g.restore();
      feastDrawPot(g, feast.potX, feast.potBase);
      var top = Math.max(182, vp.h * 0.23);
      var barH = clamp(vp.h - top - 78, 80, 470);
      var bx = Math.min(vp.w / 2 + 240, vp.w - 58);
      var bw = 34;
      // 进度条（横）
      var pw = Math.min(290, vp.w - 204), ph = 17;
      var px = vp.w * 0.5 - pw / 2, py = top - 26;
      g.save();
      g.fillStyle = 'rgba(8,12,22,.78)';
      feastRoundRect(g, px - 3, py - 3, pw + 6, ph + 6, 12); g.fill();
      g.fillStyle = '#ffd76a';
      feastRoundRect(g, px, py, Math.max(2, pw * clamp(fire.progress / 100, 0, 1)), ph, 8); g.fill();
      g.font = '900 13px "Microsoft YaHei",sans-serif'; g.textAlign = 'center';
      g.lineWidth = 4; g.strokeStyle = 'rgba(8,10,18,.9)';
      g.strokeText('起锅进度 ' + Math.round(fire.progress) + '%', vp.w * 0.5, py - 9);
      g.fillStyle = '#ffe9b0'; g.fillText('起锅进度 ' + Math.round(fire.progress) + '%', vp.w * 0.5, py - 9);
      g.restore();
      // 竖向火候条
      g.save();
      g.fillStyle = 'rgba(8,12,22,.82)';
      feastRoundRect(g, bx - bw / 2 - 3, top - 3, bw + 6, barH + 6, 20); g.fill();
      g.strokeStyle = 'rgba(255,255,255,.18)'; g.lineWidth = 2;
      feastRoundRect(g, bx - bw / 2 - 3, top - 3, bw + 6, barH + 6, 20); g.stroke();
      var zy = top + (1 - fire.zone) * barH;
      var zh = Math.max(18, fire.zoneHalf * 2 * barH);
      var gz = g.createLinearGradient(0, zy - zh / 2, 0, zy + zh / 2);
      gz.addColorStop(0, '#ff9126');
      gz.addColorStop(.5, 'rgba(255,224,130,.95)');
      gz.addColorStop(1, '#ff9126');
      g.fillStyle = gz;
      feastRoundRect(g, bx - bw / 2, zy - zh / 2, bw, zh, 15); g.fill();
      g.strokeStyle = 'rgba(255,250,220,.55)'; g.lineWidth = 2;
      feastRoundRect(g, bx - bw / 2, zy - zh / 2, bw, zh, 15); g.stroke();
      var my = top + (1 - fire.marker) * barH;
      g.shadowColor = steady ? 'rgba(170,255,180,.8)' : 'rgba(255,180,90,.65)';
      g.shadowBlur = 16;
      g.fillStyle = steady ? '#d2ffbf' : '#ffb45e';
      g.beginPath(); g.arc(bx, my, 17, 0, Math.PI * 2); g.fill();
      g.shadowBlur = 0;
      g.strokeStyle = '#1b1309'; g.lineWidth = 4; g.stroke();
      g.fillStyle = '#fff6d6'; g.beginPath(); g.arc(bx - 5, my - 6, 4, 0, Math.PI * 2); g.fill();
      g.restore();
      g.save();
      g.font = '900 14px "Microsoft YaHei",sans-serif'; g.textAlign = 'center';
      g.lineWidth = 4; g.strokeStyle = 'rgba(8,10,18,.9)';
      g.strokeText('火候', bx, top - 22);
      g.fillStyle = '#ffe9b0'; g.fillText('火候', bx, top - 22);
      g.font = '800 12px "Microsoft YaHei",sans-serif';
      g.strokeText(fire.hold ? '按住 ↑ 抬火' : '松开 ↓ 降温', bx, top + barH + 28);
      g.fillStyle = '#dfe8ff'; g.fillText(fire.hold ? '按住 ↑ 抬火' : '松开 ↓ 降温', bx, top + barH + 28);
      g.restore();
    }

    function feastDrawServe(g) {
      var vp = viewport();
      var s = feast.serve;
      if (!s) return;
      feastDrawPot(g, feast.potX, feast.potBase);
      if (s.state !== 'aim') return;
      var W = baseGeometry.W, H = baseGeometry.H;
      var cx = S.pos.x + W / 2, cy = S.pos.y + H / 2;
      var len = Math.min(145, (s.potX - cx) * .62);
      var ex = cx + Math.cos(s.angle) * len;
      var ey = cy - Math.sin(s.angle) * len;
      g.save();
      g.lineCap = 'round';
      g.strokeStyle = 'rgba(8,10,18,.86)'; g.lineWidth = 12;
      var fromX = cx + Math.cos(s.angle) * len * .53, fromY = cy - Math.sin(s.angle) * len * .53;
      g.beginPath(); g.moveTo(fromX, fromY); g.lineTo(ex, ey); g.stroke();
      g.strokeStyle = '#ffd76a'; g.lineWidth = 5;
      g.beginPath(); g.moveTo(fromX, fromY); g.lineTo(ex, ey); g.stroke();
      var ah = Math.atan2(ey - cy, ex - cx);
      g.fillStyle = '#ffd76a';
      g.beginPath();
      g.moveTo(ex + Math.cos(ah) * 8, ey + Math.sin(ah) * 8);
      g.lineTo(ex - Math.cos(ah - 0.55) * 20, ey - Math.sin(ah - 0.55) * 20);
      g.lineTo(ex - Math.cos(ah + 0.55) * 20, ey - Math.sin(ah + 0.55) * 20);
      g.closePath(); g.fill();
      g.strokeStyle = '#1b1309'; g.lineWidth = 3; g.stroke();
      g.restore();
      // 力度条：挂在大金锅时代改到鲨猪头顶上方，避免被放大的锅遮住/压住。
      var bw = Math.min(285, vp.w * 0.42), bh = 19;
      var bx = clamp(cx - bw / 2, 18, Math.max(18, vp.w - bw - 18));
      var by = clamp(S.pos.y - 26, 146, Math.max(146, vp.h - 130));
      var bcx = bx + bw / 2;
      g.save();
      g.fillStyle = 'rgba(8,12,22,.8)';
      feastRoundRect(g, bx - 3, by - 3, bw + 6, bh + 6, 12); g.fill();
      g.strokeStyle = 'rgba(255,255,255,.16)'; g.lineWidth = 2;
      feastRoundRect(g, bx - 3, by - 3, bw + 6, bh + 6, 12); g.stroke();
      var band = F.serveBand(s.angle, s.potX - cx);
      var inBand = band && s.power >= band.min && s.power <= band.max;
      g.fillStyle = '#497dae';
      feastRoundRect(g, bx, by, Math.max(3, bw * s.power), bh, 9); g.fill();
      if (band) {
        g.fillStyle = inBand ? '#83ffd4' : '#ffcb48';
        g.fillRect(bx + bw * band.min,by,bw*(band.max-band.min),bh);
      }
      var needle = bx + bw*s.power;
      g.fillStyle = '#fff'; g.lineWidth=2.5; g.strokeStyle='#1c1938';
      feastRoundRect(g,needle-3.5,by-6,7,bh+12,3); g.fill(); g.stroke();
      g.font = '900 14px "Microsoft YaHei",sans-serif'; g.textAlign = 'center';
      g.lineWidth = 4; g.strokeStyle = 'rgba(8,10,18,.9)';
      var strength = '力度 ' + Math.round(s.power * 100) + '%' + (inBand ? '  ·  点鲨猪！' : '');
      g.strokeText(strength, bcx, by - 12);
      g.fillStyle = inBand ? '#83ffd4' : '#ffe9b0'; g.fillText(strength, bcx, by - 12);
      g.restore();
    }

    function feastDraw(ts) {
      var g = refs.ctx;
      if (!g) return;
      var vp = viewport();
      g.clearRect(0, 0, vp.w, vp.h);
      if (!feast) return;
      drawMotion(g, ts);
      if (feast.phase === 1) feastDrawCut(g);
      else if (feast.phase === 2) feastDrawStomp(g);
      else if (feast.phase === 3) feastDrawFire(g);
      else if (feast.phase === 4) feastDrawServe(g);
      feastDrawFx(g, ts);
    }

    function feastCursorNow() {
      if (!feast || !feast.active || feast.helpOpen || feast.resultOpen || feast.over || feast.busy) return 'default';
      if (feast.phase === 4) {
        if (feast.serve && feast.serve.state === 'aim' && hover.inside && hitPet(hover.x, hover.y)) return 'pointer';
        return 'default';
      }
      if (feast.phase === 1) return 'crosshair';
      return 'pointer';
    }

    function feastOnResize() {
      if (!feast || !feast.active) return;
      var vp = viewport();
      if (feast.phase === 1) {
        feastPlacePig(0.14, 26);
        feastSetPot(Math.max(100, vp.w - 94), vp.h - 14);
      } else if (feast.phase === 2) {
        feastPlacePig(0.5, 96);
        feastSetPot(Math.max(100, vp.w - 94), vp.h - 14);
        if (feast.stomp && feast.stomp.active) {
          feast.stomp.active.x = S.pos.x + baseGeometry.W * 0.5;
          feast.stomp.active.y = vp.h - 64;
        }
      } else if (feast.phase === 3) {
        feastPlacePig(0.16, 26);
        feastSetPot(Math.max(150, vp.w * 0.5), vp.h - 14);
      } else if (feast.phase === 4) {
        var s = feast.serve;
        if (s && !feast.over) {
          // 保持锁定的落点相对锅心的偏差，缩放不会改变这一脚的输赢。
          if (s.state === 'aim') feastServeLayout(s);
          else {
            Object.assign(s, F.servePlan(vp, baseGeometry, s.seed));
            feastSetPot(s.potX, vp.h - 14);
            if (s.state === 'flight') s.shot.vx = (s.potX + s.diff - s.pigHome.x - baseGeometry.W / 2) / s.shot.duration;
            else { S.pos.x = s.potX + s.diff - baseGeometry.W / 2; S.pos.y = s.pigHome.y; }
          }
        }
      }
      feastUpdateUi();
    }

    function debugSnapshot() {
      return {
        active: active,
        mode: S.mode,
        variant: S.variant,
        ended: S.ended,
        won: S.won,
        dmg: S.dmg,
        charge: S.charge, stars: S.stars, starHits: S.starHits,
        ring: S.ring ? Object.assign({}, S.ring) : null, ringsHit: S.ringsHit,
        score: F.runScore(S),
        hearts: S.hearts,
        state: S.bs.state,
        kicks: S.kicks,
        pots: S.pots,
        potGoal: S.potGoal,
        potMisses: S.potMisses,
        potPending: Math.round(S.kickPending || 0),
        potResolve: potResolve,
        pot: S.pot ? { x: Math.round(S.pot.x), y: Math.round(S.pot.y), r: S.pot.r } : null,
        shotPreview: aimPreview ? { x: Math.round(aimPreview.x), aligned: !!aimPreview.aligned } : null,
        projPos: S.proj.map(function (pp) { return { mode: pp.mode, x: Math.round(pp.x), y: Math.round(pp.y) }; }),
        reticle: S.reticle ? { x: Math.round(S.reticle.x), y: Math.round(S.reticle.y), r: S.reticle.r } : null,
        aiStarted: S.aiStarted,
        flying: S.pos.flying,
        returning: S.pos.returning,
        mole: S.mole ? { x: Math.round(S.mole.x), y: Math.round(S.mole.y), hits: S.mole.hits } : null,
        charging: S.charging,
        holdCharging: S.holdCharging,
        proj: S.proj.length,
        best: S.best,
        geometry: { W: baseGeometry.W, H: baseGeometry.H },
        hit: { x: S.pos.x + baseGeometry.W / 2, y: bodyY() },
        pos: { x: S.pos.x, y: S.pos.y, rot: S.pos.rot },
        posture: S.posture, immune: S.bs.immune, landing: !!landing,
        bounces: S.bouncing ? S.bouncing.bounces : S.bounces,
        wallHits: S.mode === 'kick' && S.kicks ? wallHits : 0,
        chaseHits: chaseHits, maxCombo: S.maxCombo, deflects: S.deflects,
        aim: { x: S.aimX, y: S.aimY, meter: S.meterPos },
        feast: feast ? {
          active: !!feast.active, gen: feast.gen, phase: feast.phase, phaseT: Math.round(feast.phaseT * 100) / 100,
          busy: !!feast.busy, over: !!feast.over, resultOpen: !!feast.resultOpen, helpOpen: !!feast.helpOpen,
          failReason: feast.failReason || '', total: feastTotalNow(),
          score: { cut: feastScore('cut'), stomp: feastScore('stomp'), fire: feastScore('fire'), serve: feastScore('serve') },
          done: { cut: !!feast.done.cut, stomp: !!feast.done.stomp, fire: !!feast.done.fire, serve: !!feast.done.serve },
          cut: feast.cut ? { good: feast.cut.good, miss: feast.cut.miss, combo: feast.cut.combo, maxCombo: feast.cut.maxCombo, items: feast.cut.items.length, slicing: !!feast.cut.slicing, itemPos: feast.cut.items.map(function (it) { return { kind: it.kind, sub: it.sub, x: Math.round(it.x), y: Math.round(it.y), r: Math.round(it.r) }; }) } : null,
          stomp: feast.stomp ? { hits: feast.stomp.hits, miss: feast.stomp.miss, perfect: feast.stomp.perfect, heavy: feast.stomp.heavy, combo: feast.stomp.combo, maxCombo: feast.stomp.maxCombo, holding: !!feast.stomp.holding, active: feast.stomp.active ? { index: feast.stomp.active.index, sub: feast.stomp.active.sub, hard: !!feast.stomp.active.hard, x: Math.round(feast.stomp.active.x), y: Math.round(feast.stomp.active.y), ringMs: feast.stomp.active.ringMs, ringP: Math.round((nowMs() - feast.stomp.active.spawnedAt) / feast.stomp.active.ringMs * 1000) / 1000 } : null } : null,
          fire: feast.fire ? { progress: Math.round(feast.fire.progress * 10) / 10, marker: Math.round(feast.fire.marker * 1000) / 1000, zone: Math.round(feast.fire.zone * 1000) / 1000, zoneHalf: Math.round(feast.fire.zoneHalf * 1000) / 1000, hold: !!feast.fire.hold, inZone: Math.round(feast.fire.inZone * 100) / 100, total: Math.round(feast.fire.total * 100) / 100, warm: Math.round(feast.fire.warm * 100) / 100 } : null,
          serve: feast.serve ? { state: feast.serve.state, misses: feast.serve.misses, score: feast.serve.score, angle: Math.round(feast.serve.angle * 1000) / 1000, power: Math.round(feast.serve.power * 1000) / 1000, targetAngle: Math.round(feast.serve.targetAngle * 1000) / 1000, targetPower: Math.round(feast.serve.targetPower * 1000) / 1000, angMin: feast.serve.angMin, angMax: feast.serve.angMax, powMin: feast.serve.powMin, powMax: feast.serve.powMax, feedback: feast.serve.feedback, potX: Math.round(feast.serve.potX), floor: Math.round(feast.serve.floor), pigHome: feast.serve.pigHome, oscT: Math.round(feast.serve.oscT * 1000) / 1000 } : null,
          reward: feast.reward ? { state: feast.reward.state, total: feast.reward.total, error: feast.reward.error || '', data: feast.reward.data || null } : null,
        } : null,
      };
    }

    var api = {


      destroy: function () { destroy(); },
      stop: function () { hostExit(); },
      restart: function (mode, variant) { startRound(mode || S.mode, variant || S.variant); },
      state: function () { return S; },
      isActive: function () { return active; },
      refresh: function () { onResize(); },
      debug: function () { return debugSnapshot(); },
    };

    // Start only after every function above is defined (function declarations are hoisted).
    soundOn = readSoundPref();
    loadAssets();
    refreshGeometry();
    buildLayer();
    bindEvents();
    active = true;
    startRound('fist', 'boss');
    startLoop();
    return api;
  }

  root.SPG_FIGHT_UI = {
    version: VERSION,
    create: createFightLayer,
  };
})(typeof globalThis !== 'undefined' ? globalThis : typeof self !== 'undefined' ? self : this);
