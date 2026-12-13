    const PANEL_CSS = `
/* ================= 面板皮肤 v7 ================= */
.spg{position:fixed;z-index:2147483000;font-family:"Microsoft YaHei UI","Segoe UI",sans-serif;color:#3b2f28;
  pointer-events:auto;border-radius:18px;padding:0 0 13px;
  background:radial-gradient(130% 90% at 50% -10%,#fffdf8 0%,#fdf3e3 46%,#f4e2ca 100%);
  border:1px solid rgba(120,85,55,.24);
  box-shadow:0 20px 46px rgba(40,25,15,.32),inset 0 0 0 3px rgba(255,255,255,.45);
  animation:spgIn .18s cubic-bezier(.2,.9,.3,1.2);user-select:none;overflow:hidden}
@keyframes spgIn{from{opacity:0;transform:translate3d(0,4px,0)}to{opacity:1;transform:none}}

@media (prefers-reduced-motion: reduce){
  .spg,.spg *{animation-duration:.001ms!important;animation-iteration-count:1!important;transition-duration:.001ms!important}
  .spg-idlechip,.spg-fill.low{animation:none!important}
}

/* —— 非饭点文字行 / 图标微调 —— */
.spg-mealtext{padding:8px 0;text-align:center;font-size:11px;font-weight:700;color:rgba(59,47,40,.7)}
.spg-mealeta{margin-top:2px;font-size:11px;color:rgba(59,47,40,.72);text-align:center}
.spg-qf-ico{display:inline-flex;align-items:center}
.spg-sv-ico{display:inline-flex;align-items:center;margin-right:2px}
.spg-idlechip.still{animation:none!important}
.spg-eta{font-style:normal}

/* —— 宠物不在时的悬浮胶囊 —— */
.spg-mini-fixed{left:auto!important;top:auto!important;transform:none!important;right:18px;bottom:18px}

/* —— 矮视口紧凑模式 —— */
.spg.compact{padding-bottom:9px}
.spg.compact .spg-head{padding:7px 13px 12px;margin-bottom:8px}
.spg.compact .spg-legend{display:none}
.spg.compact .spg-gridwrap{margin:8px 13px;padding:4px}
.spg.compact .spg-grid{gap:6px}
.spg.compact .spg-mealhint{display:none}
.spg.compact .spg-hint{display:none}
.spg.compact .spg-detail{margin-bottom:6px}
.spg.compact .spg-actions{display:flex;gap:8px;margin:10px 13px 0;padding-top:9px;border-top:1px solid rgba(120,85,55,.12)}

/* —— 离开提示 —— */
.spg-away{display:flex;align-items:center;gap:7px;margin:0 13px 9px;padding:6px 10px;border-radius:11px;
  font-size:10.5px;font-weight:700;color:#8a5a10;background:rgba(255,214,140,.28);border:1px solid rgba(200,150,40,.35)}
.spg-away-x{margin-left:auto;padding:2px 9px;border-radius:999px;border:1px solid rgba(200,150,40,.45);background:#fff;color:#7a5410;font-family:inherit;font-size:10px;font-weight:800;cursor:pointer}

/* —— 离线提示 —— */
.spg-offline{margin:0 13px 8px;padding:6px 10px;border-radius:10px;font-size:11px;font-weight:700;
  color:#8a4a12;background:rgba(255,196,120,.28);border:1px solid rgba(200,130,40,.35);text-align:center}

/* —— 里程碑 —— */
.spg-milestone{display:flex;align-items:center;justify-content:center;gap:8px;margin:0 13px 9px;
  padding:7px 10px;border-radius:11px;font-size:11px;font-weight:800;color:#7a5410;
  background:linear-gradient(180deg,#fff6dc,#fbe9bd);border:1px solid rgba(200,160,60,.45)}
.spg-milestone-ok{padding:2px 10px;border-radius:999px;border:1px solid rgba(200,160,60,.6);
  background:#fff;color:#7a5410;font-family:inherit;font-size:10px;font-weight:800;cursor:pointer}

/* —— 环形上方标签 / 免费说明 / 紧凑留白 —— */
.spg-diallabel{text-align:center;font-size:11px;font-weight:700;color:rgba(59,47,40,.55);margin:2px 0 6px}
.spg-freenote{margin:-4px 13px 8px;text-align:center;font-size:10.5px;color:rgba(59,47,40,.6)}
.spg.compact .spg-gridwrap{padding-bottom:4px;overflow:visible}
.spg.tiny .spg-gridwrap{overflow:visible}
.spg.compact .spg-freenote{display:none}
.spg.tiny .spg-freenote,.spg.tiny .spg-mealhint,.spg.tiny .spg-legend,.spg.tiny .spg-pity,.spg.tiny .spg-supervise{display:none}
.spg.tiny .spg-actions{padding-top:6px}
.spg.tiny{padding-bottom:8px}
.spg.tiny .spg-mealeta{display:none}
.spg.tiny .spg-gridwrap{margin:6px 13px;padding:4px}
.spg.tiny .spg-grid{gap:6px}

/* —— 面板纵向布局：网格滚动，操作栏常驻底部 —— */
.spg > *{flex:0 0 auto}
.spg-gridwrap{flex:1 1 auto;min-height:56px;overflow-y:auto}

/* —— 图例里的收集度 —— */
.spg-collect{padding:0 6px;border-radius:999px;background:rgba(120,85,55,.10);color:rgba(59,47,40,.72);font-weight:800}

/* —— 最近 7 天趋势 —— */
.spg-spark{display:flex;align-items:flex-end;justify-content:center;gap:5px;margin:9px 13px 0;min-height:50px}
.spg-spark-col{display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:2px;width:16px}
.spg-spark-n{font-style:normal;font-size:10.5px;line-height:1;color:rgba(59,47,40,.55)}
.spg-spark-bar{display:block;width:16px;border-radius:3px 3px 1px 1px;background:#f0c9a3}
.spg-spark-bar.zero{background:#e6dccf}
.spg-spark-bar.today{background:linear-gradient(180deg,#ffa04e,#e8590c)}
.spg-spark-d{font-style:normal;text-decoration:none;font-size:10.5px;line-height:1;color:rgba(59,47,40,.72)}
.spg.tiny .spg-spark{display:none}

/* ══════════ 像素小店（手绘 SVG 场景 + DOM 木牌） ══════════ */
.spg-scene{position:relative;margin:6px 10px 0;height:196px;border-radius:12px;overflow:hidden;
  border:2px solid #2b1c12;box-shadow:inset 0 0 0 2px #6b4a2f,0 3px 0 rgba(60,35,15,.35);
  background:#1a1108;image-rendering:pixelated;flex:0 0 auto}
/* 背景整图 / 前景出餐台：两张内联 SVG，各自一层，厨师夹在中间 */
.spg-art{position:absolute;left:0;top:0;display:block;width:100%;height:100%;z-index:0;pointer-events:none}
.spg-frontart{position:absolute;left:0;bottom:0;display:block;width:100%;height:150px;z-index:6;pointer-events:none}
/* —— 竖木牌（参照店铺挂牌：两根绳 + 图案 + 竖排数量） —— */
.spg-signs{position:absolute;left:0;right:0;top:96px;z-index:8;display:flex;justify-content:flex-start;
  align-items:flex-start;gap:2px;pointer-events:none;padding:0 0 0 6px}
.spg-sign{position:relative;width:18px;padding:0;border:0;background:none;cursor:pointer;font-family:inherit;
  display:flex;flex-direction:column;align-items:center;pointer-events:auto;
  transition:filter .1s,transform .1s;transform-origin:50% 0}
.spg-sign:hover{filter:brightness(1.08)}
.spg-sign:active{transform:translateY(1px)}
.spg-sign-ropes{position:relative;display:flex;justify-content:space-between;width:12px;height:10px}
.spg-sign-ropes i{width:1px;height:10px;background:repeating-linear-gradient(180deg,#d8c39a 0 2px,#9d8963 2px 4px);
  box-shadow:1px 0 0 rgba(0,0,0,.2)}
.spg-sign-board{position:relative;width:18px;height:100%;border:1px solid #4a2f18;border-radius:1px;
  background:
    repeating-linear-gradient(180deg,rgba(96,58,26,.14) 0 1px,transparent 1px 8px),
    linear-gradient(180deg,#d9a865,#c08f52 62%,#ad7c42);
  box-shadow:inset 0 1px 0 #f2d2a0,inset 0 -3px 0 rgba(74,47,24,.25),0 2px 0 rgba(20,10,4,.4);
  display:flex;flex-direction:column;align-items:center;padding-top:3px;gap:0}
.spg-sign-board:before,.spg-sign-board:after{content:"";position:absolute;top:3px;width:3px;height:3px;
  border-radius:50%;background:#6b4526;box-shadow:inset 0 1px 0 rgba(255,220,170,.5)}
.spg-sign-board:before{left:3px}.spg-sign-board:after{right:3px}
.spg-sign-pic{display:flex;align-items:center;justify-content:center;height:30px;
  filter:drop-shadow(0 1px 0 rgba(60,30,10,.35))}
.spg-sign-stack{display:flex;flex-direction:column;align-items:center;line-height:11px;margin-top:2px}
.spg-sign-stack i{font-style:normal;font-size:11px;font-weight:900;color:#3a2410;
  text-shadow:0 1px 0 rgba(255,236,200,.75)}
.spg-sign-ch{display:block;font-family:'SimSun','宋体',serif;font-size:12px;line-height:13px;font-weight:400;letter-spacing:0;color:#3a2410;-webkit-font-smoothing:antialiased;text-rendering:optimizeSpeed;-webkit-text-stroke:.35px #3a2410;
  text-shadow:0 1px 0 rgba(255,236,200,.7)}\n/* 覆盖旧「长条菜单」遗留的宽度规则，保证 12 块窄牌能一排放下 */
.spg-signs .spg-sign{width:19px!important;min-width:0!important}
.spg-signs .spg-sign-board{width:19px!important;min-width:0!important;height:100%!important;padding:0!important;gap:0!important}
.spg-signs .spg-sign-name,.spg-signs .spg-sign-n,.spg-signs .spg-sign-pic{display:none!important}/* 领饭入口 / 转盘：像素面板里所有内容都是绝对定位，这两个也必须显式定位，否则被场景盖住 */
.spg.spg-pixel .spg-mealrow{position:absolute;left:0;right:0;bottom:96px;z-index:14;
  display:flex;justify-content:center;margin:0;padding:0 10px}
.spg.spg-pixel .spg-mealrow .spg-btn{box-shadow:inset 0 2px 0 rgba(255,240,210,.5),0 3px 0 #3a2113}
.spg.spg-pixel .spg-wheelclose{border-radius:2px}
.spg.spg-pixel .spg-wheelmsg{color:#ffe9b8}/* 桌上的布包便当盒（领饭入口） */
.spg-bento{position:absolute;left:50%;transform:translateX(-50%);bottom:62px;z-index:18;padding:0;border:0;background:none;
  cursor:pointer;line-height:0;pointer-events:auto;transition:transform .12s,filter .12s;
  filter:drop-shadow(0 2px 0 rgba(20,10,4,.35))}
.spg-bento:hover{transform:translateX(-50%) translateY(-2px) scale(1.05);filter:drop-shadow(0 4px 0 rgba(20,10,4,.3)) brightness(1.06)}
.spg-bento:active{transform:translateX(-50%) translateY(0) scale(.98)}
.spg-bento:focus-visible{outline:2px solid #ffe9a8;outline-offset:2px}
.spg-bento svg{display:block;image-rendering:pixelated}
/* 台面上的营业时间木牌 */
.spg-meal-sign{position:absolute;left:50%;transform:translateX(-50%);bottom:9px;z-index:20;
  display:flex;flex-direction:column;align-items:center;gap:1px;padding:4px 10px 5px;
  background:repeating-linear-gradient(180deg,rgba(96,58,26,.12) 0 1px,transparent 1px 6px),
             linear-gradient(180deg,#d9a865,#c08f52 62%,#ad7c42);
  border:1px solid #4a2f18;border-radius:1px;
  box-shadow:inset 0 1px 0 #f2d2a0,inset 0 -3px 0 rgba(74,47,24,.25),0 2px 0 rgba(20,10,4,.45)}
.spg-meal-sign:before,.spg-meal-sign:after{content:"";position:absolute;top:3px;width:3px;height:3px;border-radius:50%;
  background:#6b4526}
.spg-meal-sign:before{left:3px}.spg-meal-sign:after{right:3px}
.spg-meal-line{font-family:'SimSun','宋体',serif;font-size:9px;line-height:11px;color:#3a2410;
  -webkit-text-stroke:.3px #3a2410;white-space:nowrap}

.spg-sign.rare .spg-sign-board{box-shadow:inset 0 -3px 0 #6fb8e0,inset 0 1px 0 #f2d2a0,0 2px 0 rgba(20,10,4,.4)}
.spg-sign.epic .spg-sign-board{box-shadow:inset 0 -3px 0 #b98ce6,inset 0 1px 0 #f2d2a0,0 2px 0 rgba(20,10,4,.4)}
.spg-sign.legendary .spg-sign-board{box-shadow:inset 0 -3px 0 #ff8a1f,inset 0 -6px 0 rgba(255,138,31,.35),inset 0 1px 0 #f2d2a0,0 2px 0 rgba(20,10,4,.4)}
.spg-sign.sel .spg-sign-board{outline:2px solid #ffe9a8;outline-offset:1px}
.spg-sign{position:relative;width:50px;padding:0;border:0;background:none;cursor:pointer;font-family:inherit;
  display:flex;flex-direction:column;align-items:center;pointer-events:auto;transition:filter .1s,transform .1s}
.spg-sign:hover{filter:brightness(1.06)}
.spg-sign:active{transform:translateY(1px)}
.spg-sign-rope{position:relative;width:3px;margin:0 auto;flex:0 0 auto;
  background:repeating-linear-gradient(180deg,#d8c39a 0 2px,#9d8963 2px 4px);
  box-shadow:1px 0 0 rgba(0,0,0,.22)}
.spg-sign-rope:before{content:"";position:absolute;left:-3px;top:-1px;width:7px;height:5px;
  border:1px solid #57503f;border-bottom:0;border-radius:3px 3px 0 0;background:#8b8474;
  box-shadow:inset 0 1px 0 #c9c2ae}
.spg-sign-board{position:relative;width:46px;border:1px solid #4a2f18;border-radius:0;flex:0 0 auto;
  background:
    radial-gradient(circle at 5px 5px,#6b4526 1.5px,transparent 1.8px),
    radial-gradient(circle at 41px 5px,#6b4526 1.5px,transparent 1.8px),
    repeating-linear-gradient(180deg,rgba(96,58,26,.16) 0 1px,transparent 1px 7px),
    linear-gradient(180deg,#d8a662,#c08f52 60%,#b07f44);
  box-shadow:inset 0 1px 0 #f2d2a0,inset 0 -4px 0 rgba(74,47,24,.22),0 2px 0 rgba(20,10,4,.38);
  display:flex;align-items:center;justify-content:center}
.spg-sign-ch{display:block;font-family:'SimSun','宋体',serif;font-size:12px;line-height:13px;font-weight:400;letter-spacing:0;color:#3a2410;-webkit-font-smoothing:antialiased;text-rendering:optimizeSpeed;-webkit-text-stroke:.35px #3a2410;
  text-shadow:0 1px 0 rgba(255,236,200,.7)}\n/* 覆盖旧「长条菜单」遗留的宽度规则，保证 12 块窄牌能一排放下 */
.spg-signs .spg-sign{width:19px!important;min-width:0!important}
.spg-signs .spg-sign-board{width:19px!important;min-width:0!important;height:100%!important;padding:0!important;gap:0!important}
.spg-signs .spg-sign-name,.spg-signs .spg-sign-n,.spg-signs .spg-sign-pic{display:none!important}/* 领饭入口 / 转盘：像素面板里所有内容都是绝对定位，这两个也必须显式定位，否则被场景盖住 */
.spg.spg-pixel .spg-mealrow{position:absolute;left:0;right:0;bottom:96px;z-index:14;
  display:flex;justify-content:center;margin:0;padding:0 10px}
.spg.spg-pixel .spg-mealrow .spg-btn{box-shadow:inset 0 2px 0 rgba(255,240,210,.5),0 3px 0 #3a2113}
.spg.spg-pixel .spg-wheelclose{border-radius:2px}
.spg.spg-pixel .spg-wheelmsg{color:#ffe9b8}/* 桌上的布包便当盒（领饭入口） */

.spg-bento:hover{transform:translateX(-50%) translateY(-2px) scale(1.05);filter:drop-shadow(0 4px 0 rgba(20,10,4,.3)) brightness(1.06)}
.spg-bento:active{transform:translateX(-50%) translateY(0) scale(.98)}
.spg-bento:focus-visible{outline:2px solid #ffe9a8;outline-offset:2px}
.spg-bento svg{display:block;image-rendering:pixelated}
/* 台面上的营业时间木牌 */

.spg-meal-sign:before,.spg-meal-sign:after{content:"";position:absolute;top:3px;width:3px;height:3px;border-radius:50%;
  background:#6b4526}
.spg-meal-sign:before{left:3px}.spg-meal-sign:after{right:3px}


.spg-sign.rare .spg-sign-board{box-shadow:inset 0 -3px 0 #6fb8e0,inset 0 1px 0 #f2d2a0,0 2px 0 rgba(20,10,4,.38)}
.spg-sign.epic .spg-sign-board{box-shadow:inset 0 -3px 0 #b98ce6,inset 0 1px 0 #f2d2a0,0 2px 0 rgba(20,10,4,.38)}
.spg-sign.legendary .spg-sign-board{box-shadow:inset 0 -3px 0 #ff8a1f,inset 0 -6px 0 rgba(255,138,31,.35),inset 0 1px 0 #f2d2a0,0 2px 0 rgba(20,10,4,.38)}
.spg-sign.sel .spg-sign-board{outline:2px solid #ffe9a8;outline-offset:1px}
.spg-sign-pic{display:flex;align-items:center;justify-content:center;height:30px;
  filter:drop-shadow(0 1px 0 rgba(60,30,10,.4))}
.spg-sign-n{position:absolute;right:3px;bottom:1px;font-size:10px;font-weight:900;line-height:10px;
  color:#3a2410;text-shadow:0 1px 0 rgba(255,232,190,.7),1px 0 0 rgba(255,232,190,.4)}
.spg-sign-more{position:static;flex:0 0 auto;align-self:center;margin-top:19px;width:40px;height:28px;padding:0;
  border:1px solid #4a2f18;border-radius:0;background:linear-gradient(180deg,#3a2414,#241509);
  color:#ffecc8;font-family:inherit;font-size:12px;font-weight:900;cursor:pointer;pointer-events:auto;
  display:flex;align-items:center;justify-content:center;
  box-shadow:inset 0 1px 0 #7a5a34,inset 0 -2px 0 rgba(0,0,0,.4),0 2px 0 rgba(20,10,4,.4)}
.spg-sign-more:before{content:"";position:absolute;left:50%;top:-20px;margin-left:-1px;width:3px;height:20px;
  background:repeating-linear-gradient(180deg,#d8c39a 0 2px,#9d8963 2px 4px);
  box-shadow:1px 0 0 rgba(0,0,0,.22)}
.spg-sign-more:hover{filter:brightness(1.12)}
/* 无场景时（选中/空店）也保留店铺背景，别露出大块空白 */
.spg-detailbg{position:absolute;inset:0;z-index:0;overflow:hidden;pointer-events:none}
.spg-scene:after{content:"";position:absolute;inset:0;z-index:7;pointer-events:none;
  box-shadow:inset 0 0 22px 4px rgba(0,0,0,.42)}
.spg-chef{position:absolute;left:118px;bottom:58px;transform:translateX(-50%);z-index:4;pointer-events:none;
  filter:drop-shadow(0 2px 0 rgba(0,0,0,.35))}
.spg-allwrap{position:absolute;inset:0;z-index:9;background:rgba(20,14,8,.95);padding:8px 6px;
  display:flex;flex-direction:column;gap:6px;border-radius:10px;overflow-y:auto}
.spg-all-head{display:flex;align-items:center;justify-content:space-between;color:#f0dcc0;font-size:11px;font-weight:800}
.spg-all-x{padding:2px 8px;border-radius:3px;border:1px solid #8d7a55;background:#4a2f18;color:#f0dcc0;
  font-family:inherit;font-size:10px;font-weight:800;cursor:pointer}
.spg-px{display:block;image-rendering:pixelated}
/* ══════════ 整屏像素：食堂面板 = 那家店本身 ══════════ */
.spg.spg-pixel{
  height:392px;
  background:#241710;border:3px solid #4a2f18;border-radius:10px;
  box-shadow:inset 0 0 0 3px #6b4526,0 6px 0 rgba(30,18,8,.55),0 10px 22px rgba(0,0,0,.35);
  padding:0;overflow:hidden;position:fixed}
.spg.spg-pixel .spg-scene{
  position:absolute;inset:0;margin:0;height:auto;border:0;border-radius:0;box-shadow:none;z-index:0}
/* 顶部：木牌招牌 + 三个木质按钮 */
.spg.spg-pixel .spg-head{
  position:absolute;left:0;right:0;top:0;z-index:20;margin:0;padding:5px 9px 6px;
  background:
    repeating-linear-gradient(180deg,rgba(0,0,0,.10) 0 1px,transparent 1px 7px),
    linear-gradient(180deg,#7a4f2c,#5a3520 62%,#4a2b18);
  border-bottom:2px solid #2b1c12;box-shadow:inset 0 1px 0 #a8713e,0 3px 0 rgba(0,0,0,.4)}
.spg.spg-pixel .spg-title{color:#ffecc8;text-shadow:2px 2px 0 #3a2113;letter-spacing:1px}
.spg.spg-pixel .spg-head .spg-chip{
  background:#f0dcc0;border:2px solid #3f2712;color:#3a2410;border-radius:3px;
  text-shadow:none;box-shadow:inset 0 -2px 0 rgba(120,80,40,.35)}
.spg.spg-pixel .spg-pin,.spg.spg-pixel .spg-dnd,.spg.spg-pixel .spg-close{
  width:24px;height:24px;border-radius:3px;border:2px solid #2b1c12;
  background:linear-gradient(180deg,#d9b57e,#b78d55);
  box-shadow:inset 0 2px 0 rgba(255,240,210,.6),0 2px 0 #3a2113;color:#3a2113}
.spg.spg-pixel .spg-pin.on,.spg.spg-pixel .spg-dnd.on{background:linear-gradient(180deg,#ffd98a,#e8a63c)}
/* 状态条：两块小木牌并排挂在横梁下 */
.spg.spg-pixel .spg-gauges{
  position:absolute;left:40px;right:40px;top:55px;z-index:15;display:flex;flex-direction:row;gap:6px}
.spg.spg-pixel .spg-stat{
  flex:1 1 0;min-width:0;margin:0;padding:3px 6px 4px;border:2px solid #1c0f07;border-radius:0;
  background:linear-gradient(180deg,#3f2817,#2a170c);
  box-shadow:inset 0 1px 0 #8a5a34,inset 0 -2px 0 rgba(0,0,0,.5),0 2px 0 rgba(0,0,0,.45)}
.spg.spg-pixel .spg-stat-top{color:#f4dcb4;font-size:10px;line-height:12px;text-shadow:1px 1px 0 #1e120a;
  margin-bottom:4px;white-space:nowrap}
.spg.spg-pixel .spg-stat-top span{gap:3px}
.spg.spg-pixel .spg-stat-top b{color:#fff6e2;font-size:11px}
.spg.spg-pixel .spg-eta{display:none}
.spg.spg-pixel .spg-track{
  height:5px;background:#130b06;border:1px solid #5a3a1e;border-radius:0;margin-top:1px;
  box-shadow:inset 0 1px 0 rgba(0,0,0,.8),inset 0 -1px 0 rgba(255,220,170,.08);overflow:hidden}
.spg.spg-pixel .spg-fill{border-radius:0;box-shadow:none}
.spg.spg-pixel .spg-fill.food{background:repeating-linear-gradient(90deg,#e8792b 0 6px,#f09340 6px 12px)}
.spg.spg-pixel .spg-fill.drink{background:repeating-linear-gradient(90deg,#3d8fbf 0 6px,#5aa8d0 6px 12px)}
/* 底部：柜台前的两块木按钮（不再是奶油卡片） */
.spg.spg-pixel .spg-actions{
  position:absolute;left:0;right:0;bottom:0;z-index:20;margin:0;padding:7px 10px 8px;
  background:
    repeating-linear-gradient(90deg,rgba(0,0,0,.16) 0 1px,transparent 1px 22px),
    linear-gradient(180deg,#4a2f18,#2b1c12 70%,#22140b);
  border-top:2px solid #6b4526;box-shadow:inset 0 1px 0 rgba(255,200,140,.22),0 -2px 0 rgba(0,0,0,.4);gap:8px}
.spg.spg-pixel .spg-btn{
  height:32px;border-radius:2px;border:2px solid #2b1c12;background:linear-gradient(180deg,#4a2f18,#33200f);
  color:#ffecc8;text-shadow:1px 1px 0 #1e120a;box-shadow:inset 0 2px 0 rgba(255,220,170,.18),0 3px 0 #170e07}
.spg.spg-pixel .spg-btn.pri{
  background:linear-gradient(180deg,#f0a03d,#d9761f);color:#3a1c06;text-shadow:1px 1px 0 rgba(255,236,200,.5)}
.spg.spg-pixel .spg-detailwrap{
  position:absolute;left:8px;right:8px;bottom:58px;z-index:18;margin:0}
.spg.spg-pixel .spg-detail{
  background:linear-gradient(180deg,#f3e3c6,#e0c9a4);border:2px solid #3f2712;border-radius:3px;
  box-shadow:0 3px 0 #2b1c12}
.spg.spg-pixel .spg-empty{
  position:absolute;inset:94px 8px 58px;z-index:15;margin:0;
  background:rgba(20,14,8,.9);border:2px solid #4a2f18;border-radius:3px;justify-content:center}
.spg.spg-pixel .spg-empty-t,.spg.spg-pixel .spg-empty-d{color:#ffecc8}

/* —— 详情浮层：点招牌时原地展开，场景不消失 —— */
.spg-detailwrap-float{position:absolute;left:8px;right:8px;bottom:74px;z-index:19}
.spg-detailwrap-float .spg-detail{box-shadow:0 4px 0 rgba(20,10,4,.5),0 0 0 2px #4a2f18}

/* —— 可访问性：焦点环 / 触摸目标 / 降动效 —— */
.spg-idlechip,.spg-undo,.spg-mini,.spg-away-x,.spg-exchange,.spg-milestone-ok{min-height:24px;min-width:24px}
.spg-quickfeed button{min-height:30px}
.spg button:focus-visible{outline:2px solid #c74f0d;outline-offset:2px;border-radius:8px}
.spg-slot:focus-visible,.spg-step:focus-visible{outline:2px solid #c74f0d;outline-offset:2px}
.spg-close:focus-visible,.spg-pin:focus-visible,.spg-dnd:focus-visible{outline:2px solid #7a3f10;outline-offset:2px}
@media (prefers-reduced-motion: reduce){
  .spg-fill,.spg-fill.low,.spg-idlechip,.spg-spark-bar,
  .spg-toastfixed,.spg-toast,.spg-undo,.spg-mini,.spg-slot,.spg-note{animation:none!important;transition:none!important;animation-delay:0s!important}
}

/* —— 头部缎带 —— */
.spg-head{position:relative;margin:0 0 11px;padding:9px 13px 15px;
  background:linear-gradient(180deg,#f9b169,#e8792b);
  clip-path:polygon(0 0,100% 0,100% 100%,50% 84%,0 100%);
  display:flex;align-items:center;justify-content:space-between;
  box-shadow:0 2px 6px rgba(180,90,20,.22)}
.spg-title{display:flex;align-items:center;gap:8px;font-size:13.5px;font-weight:800;letter-spacing:.7px;
  color:#fff;text-shadow:0 1px 2px rgba(150,60,0,.35)}
.spg-dot{width:21px;height:21px;border-radius:7px;display:flex;align-items:center;justify-content:center;font-size:12px;
  background:rgba(255,255,255,.26);box-shadow:inset 0 1px 0 rgba(255,255,255,.55)}
.spg-headright{display:flex;align-items:center;gap:6px}
.spg-badge{display:inline-flex;align-items:center;height:18px;padding:0 8px;border-radius:999px;
  font-size:10px;font-weight:800;letter-spacing:.4px;color:#a9571a;
  background:linear-gradient(180deg,#fffaf0,#ffeccd);border:1px solid rgba(255,255,255,.75);
  box-shadow:0 1px 2px rgba(120,60,10,.18)}
/* 状态徽章（P4）：好饱=橙 / 好饿=黄 / 好渴=蓝 / 昏迷=灰紫；ok 不渲染 */
.spg-badge.spg-mood{border:1px solid rgba(255,255,255,.85);color:#fff;text-shadow:0 1px 1px rgba(60,30,0,.35);
  box-shadow:0 1px 2px rgba(80,40,0,.22),inset 0 1px 0 rgba(255,255,255,.35)}
.spg-mood-full{background:linear-gradient(180deg,#f2a24a,#cf6a1c)}
.spg-mood-hungry{background:linear-gradient(180deg,#ffe07c,#e0ad25);color:#4a3208;text-shadow:0 1px 0 rgba(255,255,255,.45)}
.spg-mood-thirsty{background:linear-gradient(180deg,#82c9ef,#3888bd)}
.spg-mood-faint{background:linear-gradient(180deg,#c0b0da,#7b6899)}
/* 像素食堂标题栏窄：徽章缩一号，别把 10/12 和三个按钮挤出去 */
.spg.spg-pixel .spg-head .spg-badge{height:16px;padding:0 5px;font-size:9px;letter-spacing:.2px}
.spg.spg-pixel .spg-headright{gap:4px}
.spg-close{width:24px;height:24px;border-radius:999px;border:1.5px solid #fff;background:#fff;color:#8a4a12;display:flex;align-items:center;justify-content:center;cursor:pointer;transition:transform .1s}
.spg-close:hover{background:rgba(255,255,255,.38)}
.spg-close:active{transform:scale(.92)}


/* —— 状态条 —— */
.spg-stat{margin:0 13px 8px}
.spg-stat-top{display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;
  font-size:11px;font-weight:700;color:rgba(59,47,40,.68);letter-spacing:.3px}
.spg-stat-top span{display:inline-flex;align-items:center;gap:5px}
/* —— 饭点转盘 —— */
.spg-mealrow{margin:0 13px 9px}
.spg-mealtip{margin:0 13px 9px;padding:7px 10px;border-radius:11px;text-align:center;
  font-size:10.5px;font-weight:700;color:rgba(59,47,40,.72);
  background:rgba(120,85,55,.06);border:1px dashed rgba(120,85,55,.18)}
.spg-wheelwrap{display:flex;flex-direction:column;align-items:center;gap:5px;margin:0 13px 10px}
/* 中奖气泡：图 + 名字 + 稀有度 + 两个按钮 */
.spg-prize.on-wheel{position:relative;z-index:20;width:186px;min-height:186px;margin:0;padding:14px 10px 12px;
  display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px}
  background:linear-gradient(180deg,#fff8e8,#f2e3c6);
  border:2px solid #8a5a2b;border-radius:10px;
  box-shadow:0 6px 0 rgba(20,10,4,.45),inset 0 1px 0 #fff;
  display:flex;flex-direction:column;align-items:center;gap:6px}
.spg-prize-tail{position:absolute;left:50%;top:-9px;transform:translateX(-50%);
  width:16px;height:9px;background:#fff8e8;border-left:2px solid #8a5a2b;border-top:2px solid #8a5a2b;
  transform:translateX(-50%) rotate(45deg);border-radius:2px 0 0 0}
.spg-prize-pic{width:70px;height:70px;border-radius:8px;background:#fff;border:2px solid #d9b57e;
  display:flex;align-items:center;justify-content:center;overflow:hidden}
.spg-prize-pic img{width:100%;height:100%;object-fit:contain;padding:6px}
.spg-prize-info{text-align:center;line-height:1.3}
.spg-prize-name{font-size:14px;font-weight:900;color:#3a2410}
.spg-prize-meta{font-size:10px;font-weight:700;color:#8a5a2b;margin-top:1px}
.spg-prize-btns{display:flex;gap:6px;margin-top:2px}
.spg-prize-eat,.spg-prize-x{font-family:inherit;font-size:11px;font-weight:900;cursor:pointer;
  padding:4px 12px;border-radius:6px;border:2px solid #8a5a2b}
.spg-prize-eat{background:linear-gradient(180deg,#f0a03d,#d9761f);color:#3a1c06;
  box-shadow:inset 0 1px 0 rgba(255,244,220,.7),0 2px 0 #7a4210}
.spg-prize-x{background:#f2e3c6;color:#6b4526;box-shadow:0 2px 0 rgba(20,10,4,.2)}
.spg-prize-eat:active,.spg-prize-x:active{transform:translateY(1px)}

/* 转盘悬浮层：透明，不遮店 */
.spg.spg-pixel .spg-wheelwrap{position:absolute;left:0;right:0;top:54px;bottom:84px;z-index:16;margin:0;
  background:none;border:0;box-shadow:none;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px}.spg-wheelring.won{filter:brightness(.55) saturate(.85)}\n/* 转盘背板：一块钉在墙上的木板，转盘像被钉在板上 */
.spg-wheelboard{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;
  box-sizing:content-box;width:190px;padding:14px 13px;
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
  border:2px solid #3a2412;border-radius:5px;
  box-shadow:inset 0 0 0 1px rgba(255,230,190,.35),inset 2px 0 0 rgba(255,235,200,.22),
    inset 0 -3px 5px rgba(50,28,10,.35),0 7px 13px rgba(10,6,2,.5),0 1px 0 rgba(0,0,0,.4)}
.spg-wheelboard:before{content:"";position:absolute;inset:3px;border-radius:3px;pointer-events:none;
  border:1px solid rgba(255,238,206,.3);
  box-shadow:0 0 0 1px rgba(58,34,14,.42),inset 0 0 12px rgba(40,22,8,.16)}

.spg-wheelring{position:relative;width:190px;height:190px;flex:0 0 auto;background:none;border:0;border-radius:0;box-shadow:none;
  filter:drop-shadow(0 4px 4px rgba(28,15,6,.38))}
.spg-wheeldisc{position:absolute;inset:0;background:none;border:0}
.spg-wheeldisc.spinning{transition:transform 1.8s cubic-bezier(.16,1,.3,1)}
/* 图标跟盘面一起转，但每个图标反向自转同样角度：静止时严格正向，旋转中不滞后 */
.spg-wheeldisc.spinning .spg-segpos{transition:transform 1.8s cubic-bezier(.16,1,.3,1)}
.spg-wheelfan{position:absolute;inset:0;border-radius:50%}
.spg-segwrap{position:absolute;inset:0;pointer-events:none}
.spg-segpos{position:absolute;left:50%;top:50%;
  width:28px;height:28px;display:flex;align-items:center;justify-content:center;
  background:radial-gradient(circle at 42% 30%,#fffdf7,#f8ead1 56%,#e7cfa8);
  border:1px solid #b28a58;border-radius:50%;
  box-shadow:0 2px 3px rgba(20,10,4,.3),inset 0 1px 1px rgba(255,255,255,.95),
    inset 0 -2px 3px rgba(150,105,60,.22),0 0 0 1px rgba(255,250,238,.35)}
.spg-segpos img{width:20px;height:20px;object-fit:contain}
.spg-pointer{position:absolute;left:50%;top:-15px;transform:translateX(-50%);width:18px;height:28px;
  z-index:6;clip-path:polygon(50% 100%,0 26%,17% 0,83% 0,100% 26%);
  background:
    linear-gradient(90deg,rgba(255,244,214,0) 36%,rgba(255,246,220,.45) 50%,rgba(255,244,214,0) 64%),
    linear-gradient(180deg,#d8b273 0 13%,#b98a4c 26%,#8f5f2f 64%,#5f3a1c 100%);
  box-shadow:inset 0 1px 0 rgba(255,240,206,.7),inset 1px 0 0 rgba(255,240,206,.24),
    inset -1px 0 0 rgba(50,26,8,.45),inset 0 -8px 10px rgba(50,26,8,.45);
  filter:drop-shadow(0 0 1px rgba(30,16,6,.95)) drop-shadow(0 3px 4px rgba(20,10,4,.5))}
.spg-pointer:before{content:"";position:absolute;left:50%;top:5px;width:6px;height:6px;
  transform:translateX(-50%) rotate(45deg);
  background:linear-gradient(135deg,#fff0c0,#d8ae63 45%,#9a6d29);
  box-shadow:0 1px 1px rgba(40,20,5,.55)}
.spg-hub{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);
  width:58px;height:58px;border-radius:50%;border:0;cursor:pointer;z-index:4;
  background:
    repeating-radial-gradient(circle at 50% 50%,rgba(112,68,30,.10) 0 1px,transparent 1px 4px),
    radial-gradient(circle at 37% 27%,#fdf0d0 0%,#f0d3a1 32%,#d4a56b 62%,#a9763c 100%);
  color:#2f1a0a;font-family:inherit;font-size:18px;font-weight:900;letter-spacing:1px;
  text-shadow:0 1px 0 rgba(255,246,222,.72),0 -1px 0 rgba(58,30,10,.35);
  box-shadow:
    inset 0 2px 2px rgba(255,248,230,.6),
    inset 0 -5px 8px rgba(80,45,15,.42),
    0 0 0 1.5px #4a2c14,
    0 0 0 3.5px #ecd08e,
    0 0 0 4.5px #3a2110,
    0 3px 7px rgba(10,6,2,.45);
  transition:transform .1s,filter .12s,box-shadow .1s}
.spg-hub:hover{filter:brightness(1.06)}
.spg-hub:active{transform:translate(-50%,-50%) translateY(1px) scale(.97);
  box-shadow:
    inset 0 4px 5px rgba(80,45,15,.5),
    inset 0 -2px 2px rgba(255,248,230,.35),
    0 0 0 1.5px #4a2c14,
    0 0 0 3.5px #ecd08e,
    0 0 0 4.5px #3a2110,
    0 1px 2px rgba(10,6,2,.4)}
.spg-hub.busy{filter:saturate(.9) brightness(.97)}
.spg-hub:disabled{cursor:default}
.spg-wheelfoot{position:relative;display:flex;align-items:center;justify-content:center;gap:9px;
  max-width:100%;padding:3px 17px;border-radius:4px;
  background:linear-gradient(180deg,#58391d,#37200f 62%,#241407);
  border:1px solid #150c05;
  box-shadow:inset 0 1px 0 rgba(255,228,184,.28),inset 0 -2px 3px rgba(0,0,0,.45),0 2px 6px rgba(0,0,0,.45)}
.spg-wheelfoot:before,.spg-wheelfoot:after{content:"";position:absolute;top:50%;width:4px;height:4px;
  transform:translateY(-50%) rotate(45deg);
  background:linear-gradient(135deg,#ffe9b4,#c39a52 55%,#8a6025);
  box-shadow:0 1px 1px rgba(0,0,0,.55)}
.spg-wheelfoot:before{left:6px}.spg-wheelfoot:after{right:6px}
.spg-wheelmsg{display:flex;flex-direction:column;align-items:center;gap:1px;line-height:1.25;font-size:11px;font-weight:800;color:#ffecc8;min-height:13px;line-height:13px;
  text-shadow:0 1px 1px rgba(8,4,1,.85);letter-spacing:.4px;white-space:nowrap}
.spg-wheelmsg.dim{color:rgba(255,236,200,.66);font-weight:600}
.spg-wheelclose{font-family:inherit;font-size:10px;font-weight:900;color:#3a2410;
  padding:1px 8px;border:1px solid #6b4526;border-radius:2px;
  background:linear-gradient(180deg,#f2d79f,#d6ac69 55%,#b8893f);cursor:pointer;letter-spacing:.5px;
  box-shadow:inset 0 1px 0 rgba(255,248,226,.7),0 1px 0 #3a2113;
  transition:filter .14s}
.spg-wheelclose:hover{filter:brightness(1.08)}
.spg-wheelclose:active{transform:translateY(1px);box-shadow:inset 0 1px 2px rgba(60,30,10,.4)}
.spg-stat-top b{font-weight:800;font-size:13px;color:#7a5a3c;font-variant-numeric:tabular-nums;
  text-shadow:0 1px 0 rgba(255,255,255,.7)}
.spg-track{height:10px;border-radius:999px;background:#ebdcc6;
  box-shadow:inset 0 2px 3px rgba(120,90,60,.35),0 1px 0 rgba(255,255,255,.7);overflow:hidden;position:relative}
.spg-fill{height:100%;border-radius:999px;position:relative;transition:width .32s cubic-bezier(.22,.9,.3,1)}
.spg-fill:after{content:"";position:absolute;left:2px;right:2px;top:1px;height:42%;border-radius:999px;
  background:linear-gradient(180deg,rgba(255,255,255,.6),rgba(255,255,255,0))}
.spg-fill.food{background:linear-gradient(180deg,#ffb470,#ef7e1e)}
.spg-fill.drink{background:linear-gradient(180deg,#7cc8f2,#2f7fc4)}
.spg-fill.low{background:linear-gradient(180deg,#ff8a72,#d62f2f);animation:spgPulse 1.1s ease-in-out infinite}
@keyframes spgPulse{0%,100%{filter:brightness(1)}50%{filter:brightness(1.18)}}

/* —— 道具格 —— */
.spg-gridwrap{margin:10px 13px;padding:5px;border-radius:14px;background:linear-gradient(180deg,rgba(255,255,255,.42),rgba(255,255,255,.16));box-shadow:inset 0 2px 6px rgba(120,90,60,.14)}
.spg-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}
.spg-slot{position:relative;aspect-ratio:1/1;border-radius:13px;cursor:pointer;padding:0;
  display:grid;place-items:center;overflow:visible;
  background:#fbf7ef;border:1px solid #e7dccb;
  box-shadow:inset 0 -3px 6px rgba(120,90,60,.10);
  transition:transform .13s cubic-bezier(.2,.9,.3,1.5),box-shadow .13s,background .15s,border-color .15s}
.spg-slot img{width:84%;height:84%;object-fit:contain;filter:drop-shadow(0 2px 3px rgba(60,40,25,.22));pointer-events:none}
.spg-slot:after{content:"";position:absolute;left:-30%;top:-60%;width:70%;height:180%;pointer-events:none;
  background:linear-gradient(105deg,rgba(255,255,255,0) 38%,rgba(255,255,255,.5) 50%,rgba(255,255,255,0) 62%);
  transform:rotate(8deg);opacity:0;transition:opacity .18s}
.spg-slot:hover{transform:translateY(-2px);box-shadow:inset 0 -3px 6px rgba(120,90,60,.10),0 8px 16px rgba(60,40,25,.20)}
.spg-slot:hover:after{opacity:1}
.spg-slot:active{transform:translateY(-1px) scale(.96)}
.spg-slot.rare{border-color:#8ec1ea;background:linear-gradient(180deg,#fbfdff,#eef6fd)}
.spg-slot.epic{border-color:#c4a6e8;background:linear-gradient(180deg,#fdfbff,#f4eefc)}
.spg-slot.legendary{border-color:#e3ae36;background:linear-gradient(180deg,#fffdf3,#fdf4dc)}
.spg-slot.legendary .spg-count{background:#fffdf6;border-color:rgba(200,160,60,.55);color:#8a5a10}
.spg-slot.sel{outline:2px solid #ee8a3c;outline-offset:3px;transform:translateY(-2px) scale(1.04)}
.spg-slot.sel:hover{transform:translateY(-3px) scale(1.04)}
.spg-slot.empty{cursor:default;border:2px solid #eadfcf;box-shadow:none;
  background:repeating-linear-gradient(45deg,#faf5ec 0 6px,#f5ecdc 6px 12px)}
.spg-slot.empty:before{content:'+';position:absolute;inset:0;display:grid;place-items:center;
  font-size:16px;font-weight:700;color:rgba(150,120,90,.22)}
.spg-slot.empty:after{display:none}
.spg-count{position:absolute;right:-3px;bottom:-3px;padding:1px 5px;font-weight:800;font-size:11px;line-height:1.3;color:#7a5410;background:#fffdf6;border:1px solid rgba(160,120,60,.35);border-radius:999px;box-shadow:0 1px 3px rgba(90,60,30,.2)}

.spg-slot.pop{animation:spgPop .18s cubic-bezier(.2,.8,.4,1) both}
@keyframes spgPop{from{opacity:0;transform:translateY(6px) scale(.92)}to{opacity:1;transform:none}}

/* —— 详情卡 —— */
/* —— 轻提示 / 引导 / 投放遮罩 —— */
.spg-toast{margin:9px 13px 0;padding:6px 10px;border-radius:10px;text-align:center;
  font-size:11px;font-weight:700;color:#2f7e3d;background:rgba(47,158,68,.10);
  border:1px solid rgba(47,158,68,.22);animation:spgIn .16s ease-out}
.spg-guide{margin:0 13px 10px;padding:9px 11px;border-radius:12px;line-height:1.6;
  font-size:10.5px;color:#6b5747;background:linear-gradient(180deg,#fffdf5,#fbf3e3);
  border:1px solid rgba(200,160,60,.30);box-shadow:inset 0 1px 0 #fff}
.spg-guide-t{font-size:11.5px;font-weight:800;color:#8a4b12;margin-bottom:4px}
.spg-guide-ok{margin-top:7px;width:100%;height:26px;border-radius:9px;cursor:pointer;
  border:1px solid rgba(200,160,60,.45);background:linear-gradient(180deg,#ffe6b0,#f7cf6b);
  color:#6b4708;font-family:inherit;font-size:11px;font-weight:800}
.spg-guide-ok:hover{filter:brightness(1.04)}
.spg-place{position:fixed;inset:0;z-index:2147483000;cursor:crosshair;background:rgba(0,0,0,.02)}
/* 注意：投放提示只有「桌面浮层」这一份样式（见文件后段 .spg-placehint）。
   这里曾经还留着一份 position:absolute;top:18px 的旧定义：两条规则叠加后
   元素同时有 top 和 bottom，被拉成整屏高的「巨大气泡」——别再重复定义。 */
.spg-placecancel{padding:2px 10px;border-radius:999px;border:1px solid rgba(255,255,255,.5);
  background:rgba(255,255,255,.16);color:#fff;font-family:inherit;font-size:12px;cursor:pointer}
.spg-placecancel:hover{background:rgba(255,255,255,.3)}
.spg-mealeta{margin-top:5px;font-size:10px;color:rgba(59,47,40,.72);text-align:center;line-height:1.4}

/* —— 空闲入口角标 / 奖励卡 —— */
.spg-idlechip.meal{background:linear-gradient(180deg,#8fd07a,#4fa83c);box-shadow:0 3px 9px rgba(79,168,60,.35),inset 0 1px 0 rgba(255,255,255,.45)}
.spg-idlechip{position:fixed;z-index:2147483000;pointer-events:auto;cursor:pointer;border:none;
  display:inline-flex;align-items:center;gap:4px;padding:3px 9px;border-radius:999px;
  font-family:inherit;font-size:11px;font-weight:800;color:#fff;
  background:linear-gradient(180deg,#ffa04e,#e8792b);
  box-shadow:0 3px 9px rgba(232,89,12,.35),inset 0 1px 0 rgba(255,255,255,.45);
  animation:spgNudge 2.4s ease-in-out infinite}
.spg-idlechip:hover{filter:brightness(1.05)}
.spg-idlechip-ico{font-size:12px;line-height:1}
@keyframes spgNudge{0%,100%{transform:translate(-50%,-100%) translateY(0)}50%{transform:translate(-50%,-100%) translateY(-3px)}}

/* —— 弱化按钮 / 快捷喂食 —— */
.spg-linkbtn{flex:0 0 auto;min-width:56px;height:36px;border-radius:12px;cursor:pointer;
  border:1px dashed rgba(120,85,55,.28);background:transparent;color:rgba(90,70,54,.72);
  font-family:inherit;font-size:11.5px;font-weight:700;padding:0 8px;
  transition:background .12s,color .12s,border-color .12s}
.spg-linkbtn:hover{background:rgba(120,85,55,.07);color:#8a5a30}
.spg-linkbtn.danger{border-style:solid;border-color:#d64545;color:#fff;background:linear-gradient(180deg,#e9605c,#d64545)}
.spg-quickfeed{display:flex;align-items:center;gap:6px;margin:8px 13px 0;padding:5px 10px;
  border-radius:10px;cursor:pointer;font-family:inherit;font-size:11px;font-weight:700;
  color:#6b5747;border:1px solid rgba(120,85,55,.18);background:rgba(255,255,255,.5)}
.spg-quickfeed:hover{background:#fff;border-color:rgba(120,85,55,.32)}
.spg-quickfeed-n{color:rgba(59,47,40,.72);font-weight:600}

/* —— 空食堂引导 —— */
.spg-empty{margin:0 13px 10px;padding:16px 12px;border-radius:14px;text-align:center;
  background:linear-gradient(180deg,#fffdf7,#f9f0e1);border:1px dashed rgba(150,120,90,.35)}
.spg-empty-emoji{font-size:26px;line-height:1;margin-bottom:6px;opacity:.85}
.spg-empty-t{font-size:12.5px;font-weight:800;color:#6b5747;margin-bottom:3px}
.spg-empty-d{font-size:10.5px;color:rgba(59,47,40,.74);line-height:1.5}
.spg-empty-btn{margin-top:9px;height:28px;padding:0 14px;border-radius:999px;cursor:pointer;
  border:1px solid #c74f0d;color:#fff;font-family:inherit;font-size:11px;font-weight:800;
  background:linear-gradient(180deg,#ffa04e,#e8792b);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.45),0 2px 6px rgba(232,89,12,.3)}
.spg-empty-btn:hover{filter:brightness(1.05)}

/* —— 图鉴：剪影 / NEW / 图例 —— */
.spg-slot.locked{background:rgba(255,255,255,.35);border:1px dashed rgba(150,120,90,.35);box-shadow:none;cursor:pointer}
.spg-slot.locked .spg-slot-emoji{font-size:22px;line-height:1;filter:grayscale(1);opacity:.28}
.spg-slot.locked.seen .spg-slot-emoji{opacity:.45}
.spg-slot.locked.sel{outline:2px solid #ee8a3c;outline-offset:3px}
.spg-slot-q{position:absolute;right:5px;bottom:4px;font-size:10.5px;font-weight:800;color:rgba(150,120,90,.6)}
.spg-new{position:absolute;left:-4px;top:-5px;padding:1px 4px;border-radius:5px;font-size:9.5px;font-weight:800;
  color:#fff;background:linear-gradient(180deg,#ff6b6b,#e03131);box-shadow:0 1px 3px rgba(200,40,40,.4);letter-spacing:.4px}
.spg-legend{display:flex;gap:9px;justify-content:center;margin:5px 13px 0;padding-top:7px;border-top:1px solid rgba(120,85,55,.14);font-size:11px;color:rgba(59,47,40,.7)}
.spg-legend-i{display:inline-flex;align-items:center;gap:3px;font-weight:700}
.spg-legend-dot{width:7px;height:7px;border-radius:50%;display:inline-block}
.spg-legend-dot.common{background:#b0a79c}
.spg-legend-dot.rare{background:#5ba3e0}
.spg-legend-dot.epic{background:#a678d8}
.spg-legend-dot.legendary{background:#e3ae36}

/* —— 全局浮动提示（两个面板都能看到） —— */
.spg-toastfixed{position:fixed;left:50%;bottom:26px;transform:translateX(-50%);z-index:2147483001;
  max-width:280px;padding:7px 14px;border-radius:999px;text-align:center;
  font-family:"Microsoft YaHei UI","Segoe UI",sans-serif;font-size:11.5px;font-weight:700;
  color:#2f7e3d;background:rgba(255,255,255,.96);border:1px solid rgba(47,158,68,.30);
  box-shadow:0 6px 18px rgba(40,25,15,.18);animation:spgToastIn .18s ease-out}
@keyframes spgToastIn{from{opacity:0;transform:translateX(-50%) translateY(6px)}to{opacity:1;transform:translateX(-50%) translateY(0)}}
/* 投放态提示：面板已收起，提示要独立浮在桌面上（否则跟着面板一起消失） */
.spg-placehint{position:fixed;left:50%;bottom:26px;top:auto;right:auto;width:auto;height:auto;transform:translateX(-50%);z-index:2147483002;
  max-width:300px;padding:7px 14px;border-radius:999px;text-align:center;pointer-events:none;
  font-family:"Microsoft YaHei UI","Segoe UI",sans-serif;font-size:11.5px;font-weight:800;
  color:#7a3d06;background:rgba(255,247,231,.97);border:1px solid rgba(200,150,80,.55);
  box-shadow:0 6px 18px rgba(40,25,15,.20)}
.spg-chip.legendary{background:linear-gradient(180deg,#f7cf6b,#d19712);color:#4a3200}

.spg-quickfeed-row{display:flex;gap:6px;margin:8px 13px 0}
.spg-quickfeed-row .spg-quickfeed{margin:0;flex:1;justify-content:center;padding:5px 8px;gap:7px;min-width:0}
.spg-quickfeed-n{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
/* —— 监督语状态条 —— */
.spg-supervise{display:flex;align-items:center;gap:6px;margin:9px 13px 0;padding:5px 8px;border-radius:9px;
  background:rgba(120,85,55,.06);font-size:10px;color:rgba(59,47,40,.55)}
.spg-supervise-t{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.spg-supervise-btn{flex:0 0 auto;padding:2px 8px;border-radius:999px;cursor:pointer;font-family:inherit;
  font-size:11px;font-weight:800;color:#8a5a30;background:rgba(255,255,255,.7);
  border:1px solid rgba(120,85,55,.22)}
.spg-supervise-btn.on{color:#5a6b8a;border-color:rgba(90,107,138,.35);background:rgba(90,107,138,.10)}

/* —— 钉住 / 撤销条 —— */
.spg-pin,.spg-dnd,.spg-close{width:24px;height:24px;border-radius:999px;border:1.5px solid #fff;background:rgba(255,255,255,.92);color:#8a4a12;cursor:pointer;display:flex;align-items:center;justify-content:center;margin:0;padding:0;box-shadow:0 1px 3px rgba(120,60,10,.22)}
.spg-pin.on,.spg-dnd.on{background:#fff;border-color:#fff;box-shadow:0 0 0 2px rgba(255,255,255,.5)}
.spg-undo{position:fixed;left:50%;bottom:26px;transform:translateX(-50%);z-index:2147483002;
  display:flex;align-items:center;gap:10px;padding:7px 12px;border-radius:999px;
  font-family:"Microsoft YaHei UI","Segoe UI",sans-serif;font-size:11.5px;font-weight:700;
  color:#6b5747;background:rgba(255,255,255,.97);border:1px solid rgba(120,85,55,.22);
  box-shadow:0 6px 18px rgba(40,25,15,.18);animation:spgToastIn .18s ease-out}
.spg-undo-btn{padding:3px 10px;border-radius:999px;cursor:pointer;font-family:inherit;
  font-size:11px;font-weight:800;color:#fff;border:none;
  background:linear-gradient(180deg,#ffa04e,#e8792b);box-shadow:0 2px 6px rgba(232,89,12,.3)}
.spg-undo-btn:hover{filter:brightness(1.05)}

/* —— 最近获得 —— */
.spg-hist{display:flex;align-items:center;gap:5px;margin:6px 13px 0;font-size:11px;color:rgba(59,47,40,.72)}
.spg-hist-t{font-weight:700}
.spg-hist-i{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;
  border-radius:5px;background:rgba(255,255,255,.6);border:1px solid rgba(120,85,55,.14)}

/* —— 暂停横幅 —— */
.spg-resume{display:flex;align-items:center;justify-content:center;gap:8px;margin:0 13px 9px;
  padding:6px 10px;border-radius:11px;font-size:11px;font-weight:700;color:#6b5747;
  background:linear-gradient(180deg,#f4f1ee,#ece7e1);border:1px solid rgba(120,85,55,.18)}
.spg-resume-btn{padding:3px 12px;border-radius:999px;border:none;cursor:pointer;font-family:inherit;
  font-size:11px;font-weight:800;color:#fff;background:linear-gradient(180deg,#ffa04e,#e8792b);
  box-shadow:0 2px 6px rgba(232,89,12,.3)}

/* —— 合成 / 成就 —— */
.spg-exchange{margin-top:6px;padding:3px 9px;border-radius:9px;cursor:pointer;font-family:inherit;
  font-size:10px;font-weight:800;color:#7a5410;background:linear-gradient(180deg,#fdf3d5,#f7e2b3);
  border:1px solid rgba(200,160,60,.45)}
.spg-exchange:hover{filter:brightness(1.04)}
.spg-achieve{margin:0 13px 10px;padding:10px 12px;border-radius:13px;text-align:center;
  background:linear-gradient(180deg,#fff8e6,#fdeecb);border:1px solid rgba(217,160,33,.45);
  box-shadow:0 4px 12px rgba(217,160,33,.18)}
.spg-achieve-t{font-size:12.5px;font-weight:800;color:#8a5a10;margin-bottom:4px}
.spg-achieve-d{font-size:10.5px;color:rgba(90,70,30,.7);line-height:1.5}
.spg-achieve-ok{margin-top:8px;padding:3px 14px;border-radius:999px;cursor:pointer;font-family:inherit;
  font-size:11px;font-weight:800;color:#4a3200;border:1px solid rgba(200,160,60,.5);
  background:linear-gradient(180deg,#f7cf6b,#e0b23c)}

/* —— 合成行 / 保底 —— */
.spg-exrow{display:flex;align-items:center;gap:8px;margin:0 13px 9px}
.spg-exnote{font-size:11px;color:rgba(59,47,40,.72)}
.spg-pity{margin:6px 13px 0;font-size:11px;color:rgba(200,120,20,.75);font-weight:700}

.spg-detailback{position:absolute;left:-4px;top:-6px;width:22px;height:22px;border-radius:999px;
  border:1px solid rgba(140,90,40,.28);background:#fff;color:#8a5a10;font-family:inherit;font-size:14px;font-weight:800;
  line-height:1;cursor:pointer;display:flex;align-items:center;justify-content:center;z-index:2}
.spg-detailwrap{margin:8px 8px 0;flex:0 0 auto}
.spg-detail{position:relative;display:flex;gap:11px;align-items:center;margin:0 13px;padding:10px;
  border-radius:14px;background:linear-gradient(180deg,#fffdf7,#f8eee0);
  border:1px solid rgba(120,85,55,.18);
  box-shadow:inset 0 1px 0 #fff,0 2px 6px rgba(60,40,25,.09)}
.spg-ribbon{position:absolute;top:-1px;left:10px;padding:2px 9px;border-radius:0 0 8px 8px;
  font-size:10.5px;font-weight:800;letter-spacing:.6px;color:#fff;
  background:linear-gradient(180deg,#bcb3a8,#8f857b);box-shadow:0 2px 4px rgba(0,0,0,.16)}
.spg-ribbon.rare{background:linear-gradient(180deg,#7cbdf0,#3b82c4)}
.spg-ribbon.epic{background:linear-gradient(180deg,#b98ce6,#8b56c9)}
.spg-ribbon.legendary{background:linear-gradient(180deg,#f7cf6b,#d19712);color:#4a3200}
.spg-frame{width:56px;height:56px;border-radius:13px;flex:0 0 auto;
  display:grid;place-items:center;background:radial-gradient(120% 120% at 50% 0%,#fff,#f7efe4);
  border:1px solid #dbcfc0;box-shadow:inset 0 2px 6px rgba(60,40,25,.14)}
.spg-frame img{width:46px;height:46px;object-fit:contain;filter:drop-shadow(0 2px 3px rgba(60,40,25,.18))}
.spg-name{font-size:15.5px;font-weight:800;color:#33291f;line-height:1.15;letter-spacing:.3px;
  white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:5px}
.spg-chips{display:flex;gap:6px;margin-top:5px;flex-wrap:wrap;align-items:center}
.spg-chip{font-size:10px;font-weight:800;padding:2px 8px;border-radius:999px;color:#fff;letter-spacing:.4px;
  box-shadow:inset 0 1px 0 rgba(255,255,255,.35)}
.spg-chip.ghost{background:rgba(120,85,55,.12);color:#6b5747;box-shadow:none}
.spg-effect{font-size:11px;color:#6b5747}
.spg-effpill{display:inline-flex;align-items:center;gap:5px;padding:2px 8px;border-radius:999px;
  font-size:11px;font-weight:800;color:#fff;background:linear-gradient(180deg,#ffa054,#e8590c);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.35)}
.spg-effpill.drink{background:linear-gradient(180deg,#6fc0f0,#2f7fc4)}

.spg-hint{margin:0 13px;padding:18px 6px;text-align:center;font-size:11.5px;color:rgba(59,47,40,.46);line-height:1.6}

/* —— 按钮托盘 —— */
.spg-actions{display:flex;gap:8px;margin:10px 13px 0;padding-top:9px;border-top:1px solid rgba(120,85,55,.12)}
.spg-btn{position:relative;flex:1;height:36px;border-radius:12px;border:1px solid rgba(120,85,55,.26);cursor:pointer;
  background:linear-gradient(180deg,#fffdf9,#f2e6d6);color:#5a4636;font-family:inherit;font-size:12.5px;font-weight:800;
  letter-spacing:.3px;box-shadow:inset 0 1px 0 rgba(255,255,255,.9),0 2px 5px rgba(60,40,25,.12);
  display:flex;align-items:center;justify-content:center;gap:6px;overflow:hidden;
  transition:transform .09s,box-shadow .13s,filter .13s}
.spg-btn.primary{flex:1.55;border-color:#c74f0d;color:#fff;background:linear-gradient(180deg,#ffa04e,#e8792b);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.5),0 3px 9px rgba(232,89,12,.36)}
.spg-btn:before{content:"";position:absolute;left:0;right:0;top:0;height:50%;pointer-events:none;
  background:linear-gradient(180deg,rgba(255,255,255,.5),rgba(255,255,255,0))}
.spg-btn:hover{filter:brightness(1.04)}
.spg-btn.primary:active{transform:translateY(2px);box-shadow:0 1px 0 #b85a12}
.spg-btn:disabled{opacity:.42;cursor:default;transform:none;filter:none;box-shadow:none}
.spg-note{margin:8px 13px 0;font-size:11px;color:#d62f2f;text-align:center;line-height:1.4}
.spg-foot{margin:9px 13px 0;font-size:11px;color:rgba(59,47,40,.66);text-align:center}

/* —— 番茄钟 —— */
.spg-big{text-align:center;font-variant-numeric:tabular-nums;font-weight:800;letter-spacing:2px;
  font-size:36px;line-height:1.08;margin:2px 0 10px;text-shadow:0 1px 0 rgba(255,255,255,.8)}
.spg-big.idle{color:#a2520f}
.spg-big.focus{color:#c2450a}
.spg-big.break{color:#2f9e44}
.spg-big.pausd{color:#7d7168}
.spg-stepper{display:flex;align-items:center;justify-content:center;gap:12px;margin:10px 0 12px}
.spg-step{width:32px;height:32px;border-radius:11px;border:1px solid rgba(120,85,55,.26);cursor:pointer;
  background:linear-gradient(180deg,#fffdf9,#f2e6d6);font-size:16px;font-weight:800;color:#5a4636;font-family:inherit;
  box-shadow:inset 0 1px 0 rgba(255,255,255,.9),0 2px 5px rgba(60,40,25,.12)}
.spg-step:active{transform:translateY(1px)}
.spg-stepval{font-size:24px;font-weight:800;color:#33291f;min-width:84px;text-align:center;font-variant-numeric:tabular-nums}
.spg-dial{width:118px;height:118px;border-radius:50%;margin:4px auto 12px;padding:7px;position:relative;
  background:conic-gradient(var(--dial,#e8590c) calc(var(--p,0)*1%),rgba(120,85,55,.13) 0);
  box-shadow:0 3px 10px rgba(60,40,25,.14),inset 0 1px 0 rgba(255,255,255,.7)}
.spg-dial-in{width:100%;height:100%;border-radius:50%;display:flex;align-items:center;justify-content:center;
  background:radial-gradient(120% 120% at 50% 0%,#fffdf8,#f7ecdc);
  box-shadow:inset 0 3px 8px rgba(60,40,25,.14)}
.spg-dial .spg-big{margin:0;font-size:27px;letter-spacing:1px}
.spg-dial.break{--dial:#2f9e44}
.spg-dial.pausd{--dial:#9c8f86}

/* —— 收起态胶囊 —— */
.spg-mini{position:fixed;z-index:2147483000;pointer-events:auto;cursor:pointer;border:none;border-radius:999px;
  padding:2px 10px;display:inline-flex;align-items:center;gap:3px;font-family:inherit;font-size:12px;font-weight:800;
  font-variant-numeric:tabular-nums;color:#fff;
  box-shadow:0 3px 10px rgba(0,0,0,.24),inset 0 1px 0 rgba(255,255,255,.40);transition:transform .1s}
.spg-mini:hover{transform:translateY(-1px)}
.spg-mini.focus{background:linear-gradient(180deg,#ffa054,#e8590c)}
.spg-mini.break{background:linear-gradient(180deg,#63cd79,#2f9e44)}
.spg-mini.pausd{background:linear-gradient(180deg,#aea197,#7d7168)}

/* ══════════ 食堂页签 + 委托布告栏 + 对话纸 ══════════ */
/* 委托 / 日记页签共用同一套木框面板（320 宽，高度由 root() 的内联样式决定）。 */
/* 日记只是把中间的木牌布告栏换成一整页牛皮纸：壳子同源，内容更素（DIARY-DESIGN §8）。 */
.spg.spg-quests,.spg.spg-diary{
  padding:0;overflow:hidden;border:2px solid #2c1a0e;border-radius:10px;
  background:linear-gradient(180deg,#5b3721,#432614 40%,#3a2113);
  box-shadow:0 18px 30px rgba(0,0,0,.5),inset 0 1px 0 rgba(255,220,170,.25);
  /* 只过渡高度/left：宽度若也做 .12s，无头 Chrome 在虚拟时间下会把 getBoundingClientRect
     卡在过渡起点（280），「扩建到 320」的断言就永远红。宽度直接跳变，视觉上反而更干脆。 */
  transition:height .12s,left .12s}
.spg.spg-quests .spg-head,.spg.spg-diary .spg-head{
  position:relative;margin:0;padding:9px 11px 10px;clip-path:none;
  background:linear-gradient(180deg,#7a4f2c,#5a3520 62%,#4a2b18);
  border-bottom:2px solid #2c1a0e;
  box-shadow:inset 0 1px 0 #a8713e,0 3px 0 rgba(0,0,0,.4)}
.spg.spg-quests .spg-title,.spg.spg-diary .spg-title{color:#ffeccb;text-shadow:1px 1px 0 #2c1a0e;font-size:13px;letter-spacing:.6px}
.spg.spg-quests .spg-head .spg-badge,.spg.spg-diary .spg-head .spg-badge{
  height:16px;padding:0 6px;font-size:9px;letter-spacing:.2px;
  background:#f0dcc0;border:2px solid #3f2712;color:#3a2410;border-radius:3px;
  text-shadow:none;box-shadow:inset 0 -2px 0 rgba(120,80,40,.35)}
.spg.spg-quests .spg-pin,.spg.spg-quests .spg-dnd,.spg.spg-quests .spg-close,
.spg.spg-diary .spg-pin,.spg.spg-diary .spg-dnd,.spg.spg-diary .spg-close{
  width:24px;height:24px;border-radius:3px;border:2px solid #2b1c12;
  background:linear-gradient(180deg,#d9b57e,#b78d55);
  box-shadow:inset 0 2px 0 rgba(255,240,210,.6),0 2px 0 #3a2113;color:#3a2113}
.spg.spg-quests .spg-pin.on,.spg.spg-quests .spg-dnd.on,
.spg.spg-diary .spg-pin.on,.spg.spg-diary .spg-dnd.on{background:linear-gradient(180deg,#ffd98a,#e8a63c)}
.spg.spg-quests .spg-offline,.spg.spg-diary .spg-offline{
  margin:7px 10px 0;color:#ffe2a8;background:rgba(255,196,120,.16);
  border:1px solid rgba(240,190,120,.35)}

/* 页签条：三枚木牌等宽。食堂页签里绝对定位挂在标题栏下沿，不占场景坐标。 */
.spg-tabs{display:flex;gap:4px;position:relative;z-index:22;flex:0 0 auto}
.spg.spg-pixel .spg-tabs{position:absolute;left:10px;right:10px;top:33px;margin:0;justify-content:center;pointer-events:none}
.spg.spg-quests .spg-tabs,.spg.spg-diary .spg-tabs{margin:8px 10px 0}
.spg-tab{
  /* 三块均分整条页签栏（flex:1 1 0）：320 面板内容宽 300px，每块约 96px。
     等宽比「按字数取宽」更稳。box-sizing 必须显式给，因为 .spg 没有全局 border-box。 */
  box-sizing:border-box;flex:1 1 0;width:auto;min-width:0;justify-content:center;
  white-space:nowrap;
  pointer-events:auto;height:20px;padding:0 6px;border:1px solid #2c1a0e;border-bottom:0;
  border-radius:4px 4px 0 0;cursor:pointer;font-family:inherit;font-size:10px;font-weight:900;letter-spacing:1px;
  color:#c9a875;background:linear-gradient(180deg,#4c2d18,#3a2113);
  box-shadow:inset 0 1px 0 rgba(255,220,170,.18);
  display:inline-flex;align-items:center;gap:5px;transition:filter .12s,transform .08s}
.spg-tab:hover{filter:brightness(1.1)}
.spg-tab:active{transform:translateY(1px)}
.spg-tab.on{
  color:#3a2410;background:linear-gradient(180deg,#f6e2b8,#e3c692);border-color:#8d6a3a;
  box-shadow:inset 0 1px 0 #fff8e8,0 -1px 0 rgba(0,0,0,.18)}
.spg-tab-badge{
  min-width:13px;height:13px;padding:0 3px;border-radius:7px;background:#c0392b;color:#fff;
  border:1px solid #7a1f16;font-size:8px;line-height:11px;text-align:center;letter-spacing:0;
  box-shadow:0 1px 0 rgba(0,0,0,.35)}

/* 布告栏：只有纸条区滚动；标题与 footer 固定在板内，三张永远完整可见。 */
.spg.spg-quests .spg-board{flex:0 1 auto;min-height:0}
.spg-board{
  display:flex;flex-direction:column;flex:0 1 auto;min-height:0;max-height:100%;overflow:hidden;
  background:
    radial-gradient(90% 60% at 50% 0%,rgba(255,220,160,.10),transparent 70%),
    repeating-linear-gradient(180deg,rgba(0,0,0,.14) 0 1px,transparent 1px 9px),
    repeating-linear-gradient(90deg,rgba(0,0,0,.10) 0 1px,transparent 1px 34px),
    linear-gradient(180deg,#6b4226,#4d2c18 55%,#3f2313)}
/* 有展开的对话纸时才把板撑满；普通三张纸条按内容高度收，footer 紧跟最后一张。 */
.spg.spg-quests-expanded .spg-board{flex:1 1 auto}
.spg-board-scroll{
  flex:0 1 auto;min-height:0;overflow-y:auto;display:flex;flex-direction:column;gap:7px;
  padding:4px 10px 8px;overscroll-behavior:contain}
.spg.spg-quests-expanded .spg-board-scroll{flex:1 1 auto}
.spg-board-scroll-empty{justify-content:center}
/* 布告栏底部的窄木边条：和食堂底部操作栏同一套木纹，避免纸板直接切到面板边缘 */
.spg-questbar{
  flex:0 0 10px;height:10px;border-top:2px solid #2c1a0e;
  background:repeating-linear-gradient(90deg,rgba(0,0,0,.16) 0 1px,transparent 1px 22px),
    linear-gradient(180deg,#4a2b18,#38200f);
  box-shadow:inset 0 1px 0 rgba(255,220,170,.18);pointer-events:none}
.spg-board-head{display:flex;align-items:center;gap:6px;flex:0 0 auto;padding:8px 10px 2px}
.spg-board-lbl{font-size:9.5px;font-weight:900;letter-spacing:3px;color:#e8cfa4;text-shadow:0 1px 0 rgba(0,0,0,.6)}
.spg-board-cnt{
  margin-left:auto;font-size:9px;font-weight:800;color:#c9a875;
  border:1px solid #7a5636;border-radius:2px;padding:1px 6px;background:rgba(0,0,0,.18)}
.spg-board-foot{
  flex:0 0 auto;padding:5px 10px 7px;text-align:center;font-size:8.5px;color:#a9927a;letter-spacing:.4px;
  border-top:1px solid rgba(0,0,0,.18);background:rgba(0,0,0,.05)}
.spg-board-empty{
  flex:1 1 auto;display:flex;flex-direction:column;align-items:center;justify-content:center;
  gap:5px;padding:14px 8px;text-align:center}
.spg-board-emoji{font-size:34px;line-height:1;filter:drop-shadow(0 3px 3px rgba(0,0,0,.35))}
.spg-board-t{font-size:12.5px;font-weight:900;color:#ffecc8;text-shadow:1px 1px 0 #2c1a0e;letter-spacing:.4px}
.spg-board-d{font-size:10px;line-height:1.6;color:#c9b295}

/* 日记：一页一天。没有布告栏、没有奖励、没有按钮栏——只有一张纸（DIARY-DESIGN §8）。
   日期刻度极小、铅笔灰；正文按段渲染（.spg-diary-p，一个 block 一段），
   段间靠 0.6em 的 margin 撑开，不用空行；空页就真的什么都不写。 */
.spg-diary-page{flex:1 1 auto;min-height:0;display:flex;padding:0 10px 10px}
.spg-diary-paper{
  position:relative;flex:1 1 auto;min-height:0;display:flex;flex-direction:column;
  padding:9px 24px 26px;border:1px solid #b99b62;border-radius:2px;
  background:linear-gradient(160deg,#fdf6e6,#f3e4c3 70%,#ecd9b2);
  box-shadow:0 3px 6px rgba(20,10,2,.45),inset 0 1px 0 #fff,inset 0 0 22px rgba(150,110,60,.10);
  overflow:hidden}
.spg-diary-date{flex:0 0 auto;text-align:center;font-size:9px;font-weight:700;letter-spacing:1.5px;
  color:#9a8f80;font-variant-numeric:tabular-nums;user-select:none}
.spg-diary-writing{flex:0 0 auto;margin-top:8px;font-size:10.5px;color:#9a9188;letter-spacing:.4px}
.spg-diary-body{flex:1 1 auto;min-height:0;margin-top:12px;overflow-y:auto;scrollbar-width:none;
  word-break:break-word;
  font-family:"KaiTi","STKaiti","Microsoft YaHei UI",serif;font-size:13px;line-height:2;color:#5b5349}
.spg-diary-body::-webkit-scrollbar{width:0;height:0}
/* 写好的正文淡入（DIARY-DESIGN §8）：只在"本次打开期间刚生成"时挂 .spg-diary-fresh，
   200ms 透明度过渡，别让字"啪"地跳出来；服务端预生成好的页打开即见，不重演。 */
@keyframes spg-diary-fadein{from{opacity:0}to{opacity:1}}
.spg-diary-body.spg-diary-fresh{animation:spg-diary-fadein .2s ease-out both}
/* 一段一行：首行不缩进，段间 0.6em；行高沿用纸面的 line-height:2，不另起一套。 */
.spg-diary-p{margin:0 0 0.6em;text-indent:0}
.spg-diary-p:last-child{margin-bottom:0}
.spg-diary-arrow{position:absolute;bottom:3px;width:22px;height:20px;padding:0;border:0;border-radius:3px;
  background:transparent;color:#9a8f80;font:900 14px/18px "Microsoft YaHei UI",sans-serif;
  cursor:pointer;z-index:2;transition:background .12s,color .12s}
.spg-diary-arrow.prev{left:5px}
.spg-diary-arrow.next{right:5px}
.spg-diary-arrow:hover:not(:disabled){background:rgba(150,110,60,.10);color:#6b5c49}
.spg-diary-arrow:disabled{opacity:.22;cursor:default}
/* 纸的左右边缘也能翻页：比箭头更“隐形”，和箭头等价 */
.spg-diary-edge{position:absolute;top:0;bottom:0;width:22px;padding:0;border:0;background:transparent;
  cursor:pointer;z-index:1}
.spg-diary-edge.prev{left:0}
.spg-diary-edge.next{right:0}
.spg-diary-edge.prev:hover:not(:disabled){background:linear-gradient(90deg,rgba(150,110,60,.07),transparent)}
.spg-diary-edge.next:hover:not(:disabled){background:linear-gradient(270deg,rgba(150,110,60,.07),transparent)}
.spg-diary-edge:disabled{cursor:default}


/* 纸条：牛皮纸 + 图钉；标题 / 进度 / 奖励一行；how 非空时才多一行（没有就按内容收成单行）。 */
.spg-qnote{
  position:relative;display:flex;flex-wrap:wrap;align-items:flex-start;gap:6px;flex:0 0 auto;
  padding:8px 9px 7px 11px;border-radius:2px;border:1px solid #b99b62;
  background:linear-gradient(160deg,#fdf6e6,#f3e4c3 70%,#ecd9b2);
  box-shadow:0 3px 6px rgba(20,10,2,.45),inset 0 1px 0 #fff;
  color:#4a2c14;cursor:pointer;transition:transform .12s,filter .12s,opacity .2s}
.spg-qnote:before{
  content:"";position:absolute;left:50%;top:-5px;width:9px;height:9px;margin-left:-4px;border-radius:50%;
  background:radial-gradient(circle at 35% 30%,#e8705f,#a82c22 70%);
  box-shadow:0 1px 2px rgba(0,0,0,.5)}
.spg-qnote:hover{filter:brightness(1.03);transform:translateY(-1px)}
.spg-qnote:active{transform:translateY(0)}
.spg-qnote:not(.grow){cursor:default}
.spg-qnote:not(.grow):hover{filter:none;transform:none}
.spg-qnote.grow{margin-top:7px;background:linear-gradient(160deg,#fffaf0,#f6e8cb 68%,#efdcb8);border-color:#c09050}
.spg-qnote.done{box-shadow:inset 0 0 0 1px rgba(63,122,58,.35),0 3px 6px rgba(20,10,2,.45)}
.spg-qnote.claimed{filter:grayscale(.85) brightness(.92);opacity:.82;cursor:default;transform:none}
.spg-qnote.claimed:hover{filter:grayscale(.85) brightness(.92);transform:none}
.spg-note-box{
  flex:0 0 13px;width:13px;height:13px;margin-top:2px;border-radius:2px;
  border:1.5px solid #8a5a2b;background:#fffdf6;display:inline-flex;align-items:center;justify-content:center;
  font-size:10px;font-weight:900;line-height:1;color:#fff;box-shadow:inset 0 1px 1px rgba(120,80,40,.12)}
.spg-note-box.done{background:#3f7a3a;border-color:#2c5a28}
.spg-note-main{flex:1 1 auto;min-width:0}
.spg-note-top{display:flex;align-items:center;gap:5px;min-width:0}
.spg-note-q{flex:1 1 auto;min-width:0;font-size:14px;font-weight:900;line-height:1.35;word-break:break-word}
.spg-qnote.grow .spg-note-q{font-family:"KaiTi","STKaiti",serif;font-size:14px}
.spg-prog-num{flex:0 0 auto;font-size:10px;font-weight:900;color:#8a5a2b;font-variant-numeric:tabular-nums;
  background:rgba(138,90,43,.08);border:1px solid rgba(138,90,43,.22);border-radius:2px;padding:0 4px;line-height:13px}
.spg-note-howrow{display:flex;align-items:center;gap:6px;margin-top:3px;min-width:0}
.spg-note-how{flex:1 1 auto;min-width:0;font-size:11px;line-height:1.35;color:#8a6a3c;word-break:break-word}
.spg-note-where{
  flex:0 0 auto;padding:2px 7px;border-radius:3px;border:1px solid #c9a96b;cursor:pointer;
  font-family:inherit;font-size:9px;font-weight:900;color:#6b4a24;white-space:nowrap;
  background:linear-gradient(180deg,#fff6dc,#f0dfbc);box-shadow:0 1px 0 rgba(120,90,50,.18)}
.spg-note-where:hover{filter:brightness(1.06)}
.spg-note-talkgo{flex:0 0 auto;font-size:9.5px;font-weight:900;color:#a82c22;letter-spacing:.3px;white-space:nowrap}
/* 奖励：稀有度色标签 + 食物小图 / 饭票 / 记进日记（数据来自 quests.list[i].reward） */
.spg-reward{display:inline-flex;align-items:center;gap:3px;margin-left:auto;min-width:0;white-space:nowrap}
.spg-reward img{width:15px;height:15px;object-fit:contain;display:block;filter:drop-shadow(0 1px 0 rgba(255,255,255,.6))}
.spg-reward-swatch{width:10px;height:10px;border-radius:2px;border:1px solid rgba(60,40,20,.28);box-shadow:inset 0 1px 0 rgba(255,255,255,.25)}
.spg-reward-swatch.common{background:#9b8c7c}
.spg-reward-swatch.rare{background:#5ba3e0}
.spg-reward-swatch.epic{background:#a678d8}
.spg-reward-swatch.legendary{background:#e3ae36}
.spg-reward-rar{display:inline-block;padding:0 3px;border-radius:2px;font-size:8px;font-weight:900;line-height:12px;
  letter-spacing:.2px;color:#fff;background:#8a6a3c}
.spg-reward-rar.common{background:#9b8c7c}
.spg-reward-rar.rare{background:#5ba3e0}
.spg-reward-rar.epic{background:#a678d8}
.spg-reward-rar.legendary{background:#e3ae36;color:#4a3200}
.spg-reward-rar.ticket{background:#b5651d}
.spg-reward-rar.knowledge{background:#5b6fa8}
.spg-reward-rar.flower{background:#c26a8a}
.spg-reward-txt{font-size:8.5px;font-weight:700;color:#8a6a3c}
.spg-note-claimed{font-size:8.5px;font-weight:800;color:#8a6a3c;border:1px solid #c9a96b;border-radius:2px;padding:0 4px}
.spg-note-claim{
  padding:2px 8px;border-radius:3px;border:1px solid #2c5a28;cursor:pointer;font-family:inherit;
  font-size:9px;font-weight:900;color:#f4ffe9;background:linear-gradient(180deg,#5a9e50,#3f7a3a);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.35),0 1px 0 #24401f}
.spg-note-claim:hover{filter:brightness(1.08)}
.spg-note-flag{
  position:absolute;right:7px;top:-6px;padding:1px 6px;border-radius:2px;border:1px solid #8d6a3a;
  background:linear-gradient(180deg,#e8cf9c,#cdae74);color:#5b3a1e;
  font-size:8px;font-weight:900;letter-spacing:.5px;box-shadow:0 2px 3px rgba(0,0,0,.32)}
.spg-qnote.claimed .spg-note-main{padding-right:44px}
.spg-stamp{
  position:absolute;right:9px;top:50%;width:42px;height:42px;margin-top:-21px;border-radius:50%;
  border:2px dashed rgba(179,52,42,.62);color:rgba(179,52,42,.72);
  display:flex;align-items:center;justify-content:center;text-align:center;
  font-size:8.5px;font-weight:900;letter-spacing:.5px;line-height:1.1;
  transform:rotate(-12deg);pointer-events:none;animation:spgStamp .25s cubic-bezier(.2,1.4,.4,1)}
@keyframes spgStamp{from{transform:rotate(-12deg) scale(1.6);opacity:0}to{transform:rotate(-12deg) scale(1);opacity:1}}

/* 展开时另外两张收成 32px 标题条 */
.spg-strip{
  display:flex;align-items:center;gap:6px;flex:0 0 32px;height:32px;padding:0 9px;border-radius:2px;
  border:1px dashed #a88554;background:linear-gradient(160deg,#f7ecd6,#e9d7b4);
  box-shadow:0 2px 4px rgba(20,10,2,.28);color:#6b4a24;font-size:9.5px;font-weight:800}
.spg-strip .spg-note-box{width:11px;height:11px;flex:0 0 11px;margin:0}
.spg-strip-t{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.spg-strip-tag{font-size:8px;font-weight:800;color:#8a6a3c;border:1px solid #c9a96b;border-radius:2px;padding:0 4px}
.spg-strip.claimed{filter:grayscale(.85);opacity:.8}
.spg-strip-claim{
  padding:1px 7px;border-radius:3px;border:1px solid #2c5a28;cursor:pointer;font-family:inherit;
  font-size:8.5px;font-weight:900;color:#f4ffe9;background:linear-gradient(180deg,#5a9e50,#3f7a3a)}

/* 对话纸：题面 + 交替对话行 + 输入框；两种笔迹（你的黑墨、它的铅笔楷体）。 */
.spg-sheet{
  position:relative;flex:1 1 auto;min-height:0;display:flex;flex-direction:column;padding:9px 9px 8px;
  border-radius:3px;border:1px solid #b99b62;color:#3a2410;overflow:hidden;
  background:
    repeating-linear-gradient(180deg,transparent 0 23px,rgba(120,90,50,.11) 23px 24px),
    linear-gradient(160deg,#fffdf6,#f7edd6);
  box-shadow:inset 0 2px 8px rgba(120,90,50,.12),0 3px 6px rgba(20,10,2,.4)}
.spg-sheet-q{
  flex:0 0 auto;padding-bottom:6px;margin-bottom:6px;border-bottom:1px dashed rgba(120,90,50,.35);
  font-family:"KaiTi","STKaiti",serif;font-size:12px;font-weight:700;line-height:1.5}
.spg-sheet-turns{flex:1 1 auto;min-height:0;overflow-y:auto;padding-right:2px}
.spg-turn{display:flex;gap:6px;margin-bottom:5px}
.spg-who{flex:0 0 14px;padding-top:2px;font-size:8px;font-weight:900;color:#a88554;letter-spacing:0}
.spg-turn-me .spg-who{color:#7a5a2e}
.spg-turn-txt{flex:1 1 auto;min-width:0;font-size:11px;line-height:1.62;word-break:break-word}
.spg-turn-pig .spg-turn-txt{font-family:"KaiTi","STKaiti",serif;color:#6b5a42}
.spg-turn-me .spg-turn-txt{color:#2f2114;font-weight:700}
.spg-thinking .spg-turn-txt{color:#a08a6a;letter-spacing:2px;animation:spgThink 1s ease-in-out infinite}
@keyframes spgThink{0%,100%{opacity:.35}50%{opacity:1}}
.spg-sleepy{margin:-1px 0 4px 20px;font-family:"KaiTi","STKaiti",serif;font-size:9.5px;color:#8a6a3c;letter-spacing:2px}
.spg-sheet-err{flex:0 0 auto;margin-top:4px;font-size:9px;font-weight:800;color:#b3342a}
/* 短答软提示：不拦发送，用纸面上的铅笔灰小字（和 .spg-sleepy 同一套灰） */
.spg-sheet-hint{flex:0 0 auto;margin-top:4px;font-size:9px;line-height:1.4;color:#8a6a3c}
.spg-say{display:flex;align-items:center;gap:5px;flex:0 0 auto;margin-top:7px}
.spg-inp{
  flex:1 1 auto;min-width:0;height:26px;padding:0 7px;border-radius:3px;border:1px solid #c9a96b;
  background:#fffdf6;box-shadow:inset 0 2px 5px rgba(120,90,50,.12);
  font-family:"KaiTi","STKaiti",serif;font-size:10.5px;color:#3a2410;outline:none}
.spg-inp:focus{border-color:#a8763a;box-shadow:inset 0 2px 5px rgba(120,90,50,.12),0 0 0 2px rgba(200,150,70,.18)}
.spg-inp::placeholder{color:#a9927a}
.spg-send{
  flex:0 0 30px;width:30px;height:26px;border-radius:3px;border:1px solid #2c1a0e;cursor:pointer;
  font-family:inherit;font-size:12px;font-weight:900;color:#3a2410;
  background:linear-gradient(180deg,#f2d79f,#cfa662 60%,#ab7f3c);box-shadow:0 2px 0 #2c1a0e}
.spg-send:disabled{opacity:.42;cursor:default;filter:grayscale(.4);box-shadow:none}
.spg-closelink{
  flex:0 0 auto;height:26px;padding:0 2px;border:0;background:none;cursor:pointer;
  font-family:inherit;font-size:9px;font-weight:800;color:#8a5a2b;text-decoration:underline;text-underline-offset:2px}
.spg-sheet-end{display:flex;align-items:center;gap:7px;flex:0 0 auto;margin-top:7px;min-height:42px}
.spg-seal{
  flex:0 0 40px;width:40px;height:40px;border-radius:50%;border:2px dashed rgba(179,52,42,.62);
  color:rgba(179,52,42,.72);display:flex;align-items:center;justify-content:center;text-align:center;
  font-size:8px;font-weight:900;line-height:1.1;transform:rotate(-12deg)}
.spg-wake{
  margin-left:auto;padding:4px 8px;border-radius:3px;border:1px solid #c9a96b;cursor:pointer;
  font-family:inherit;font-size:9px;font-weight:900;color:#6b4a24;background:linear-gradient(180deg,#fff6dc,#f0dfbc)}
.spg-wake:hover{filter:brightness(1.05)}
.spg-accept{
  margin-left:auto;padding:5px 14px;border-radius:3px;border:1px solid #2c1a0e;cursor:pointer;
  font-family:inherit;font-size:10.5px;font-weight:900;color:#3a2410;
  background:linear-gradient(180deg,#f2d79f,#d6ac69 55%,#b8893f);
  box-shadow:inset 0 1px 0 rgba(255,248,226,.7),0 2px 0 #2c1a0e}
.spg-accept:hover{filter:brightness(1.05)}
.spg-wake + .spg-accept{margin-left:0}
.spg.compact .spg-qnote{padding:6px 8px 5px 10px}
.spg.tiny .spg-qnote{padding:5px 7px 4px 9px}
.spg.tiny .spg-board-scroll{gap:5px;padding:3px 8px 5px}
.spg.tiny .spg-reward-txt{display:none}

/* ── R71 对话 ─────────────────────────────────────────────────────── */
.spg.spg-chatpanel,.spg.spg-setpanel{padding:0}
.spg-chat{display:flex;flex:1 1 auto;min-height:0;flex-direction:column;gap:6px;padding:2px 10px 10px}
.spg-chat-list{flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain;display:flex;flex-direction:column;gap:6px;padding:2px 0}
.spg-chat-empty{display:flex;flex-direction:column;align-items:center;gap:8px;padding:26px 12px;color:#8a6a3c;font-size:11px;text-align:center}
.spg-chat-empty-emoji{font-size:30px;filter:grayscale(.15)}
.spg-chat-row{display:flex;justify-content:flex-start}
.spg-chat-row.mine{justify-content:flex-end}
.spg-chat-bubble{max-width:82%;padding:7px 10px;border-radius:10px;background:#fff8e8;color:#3a2410;font-size:12px;line-height:1.45;border:1px solid #d9c39a;box-shadow:0 1px 2px rgba(60,35,10,.08);word-break:break-word}
.spg-chat-row.mine .spg-chat-bubble{background:#e4f0ff;border-color:#b9cfe8}
.spg-chat-text{white-space:pre-wrap}
.spg-chat-meme{display:block;max-width:180px;max-height:150px;border-radius:8px;margin-bottom:4px}
.spg-chat-thinking{color:#8a6a3c;font-style:italic}
.spg-chat-composer{display:flex;align-items:center;gap:6px;flex:0 0 auto}
.spg-chat-sticker{flex:0 0 auto;width:30px;height:30px;border-radius:8px;border:1px solid #c9ab78;background:#fff8e8;cursor:pointer;font-size:16px;line-height:1}
.spg-chat-sticker.on{background:#ffe7b0}
.spg-chat-input{flex:1 1 auto;min-width:0;height:30px;padding:0 9px;border-radius:8px;border:1px solid #c9ab78;background:#fffdf6;color:#3a2410;font:12px/1.2 inherit;outline:none}
.spg-chat-input:focus{border-color:#b5651d;box-shadow:0 0 0 2px rgba(181,101,29,.14)}
.spg-chat-send{flex:0 0 auto;height:30px;padding:0 11px;border-radius:8px;border:1px solid #2c1a0e;background:linear-gradient(180deg,#f2d79f,#d6ac69);color:#3a2410;font:900 11px/1 inherit;cursor:pointer}
.spg-chat-send:disabled{opacity:.45;cursor:default}
.spg-chat-memes{display:grid;grid-template-columns:repeat(4,1fr);gap:5px;max-height:132px;overflow-y:auto;padding:4px;border:1px solid #d9c39a;border-radius:8px;background:#fff8e8}
.spg-chat-meme-btn{padding:0;border:0;background:transparent;cursor:pointer;border-radius:6px;overflow:hidden}
.spg-chat-meme-btn img{display:block;width:100%;height:58px;object-fit:cover}
.spg-chat-meme-btn:hover{outline:2px solid #b5651d}

/* ── R71 设置 ─────────────────────────────────────────────────────── */
.spg-settings{flex:1 1 auto;min-height:0;overflow-y:auto;padding:2px 12px 12px;font-size:11.5px;color:#3a2410}
.spg-set-section{margin:10px 0 5px;font-size:10px;font-weight:900;letter-spacing:.8px;color:#8a6a3c;border-top:1px dashed #d9c39a;padding-top:8px}
.spg-set-section:first-child{border-top:0;margin-top:2px;padding-top:0}
.spg-set-row{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:5px 0}
.spg-set-label{display:flex;flex-direction:column;gap:2px;min-width:0}
.spg-set-label small,.spg-set-line small{color:#9a8468;font-size:9.5px;font-weight:400}
.spg-switch{flex:0 0 auto;min-width:38px;height:22px;padding:0 7px;border-radius:11px;border:1px solid #b99b62;background:#efe2c8;color:#8a6a3c;font:900 9px/1 inherit;cursor:pointer}
.spg-switch.on{background:#7fc08a;border-color:#4c8a58;color:#fff}
.spg-set-line{display:flex;align-items:center;gap:8px;padding:5px 0}
.spg-set-num{width:54px;height:24px;border-radius:6px;border:1px solid #c9ab78;background:#fffdf6;color:#3a2410;font:11px/1 inherit;padding:0 6px}
.spg-set-field{display:flex;flex-direction:column;gap:4px;padding:5px 0}
.spg-set-textarea{width:100%;box-sizing:border-box;resize:vertical;border-radius:8px;border:1px solid #c9ab78;background:#fffdf6;color:#3a2410;font:11px/1.45 inherit;padding:6px 8px}
.spg-set-saved{position:sticky;bottom:0;margin-top:8px;padding:5px 8px;border-radius:6px;background:#e8f4e4;color:#3f6b3f;font-size:10px;text-align:center}

/* ── 100 城旅行 / 属性 / 护照 ───────────────────────────────────── */
.spg.spg-travel{background:linear-gradient(180deg,#4a2f1c,#3a2113 42%,#2f1a0e);color:#f0dcc0}
.spg-travel .spg-head{background:linear-gradient(180deg,#7a4f2c,#5a3520 62%,#4a2b18)}
.spg-tr{display:flex;flex-direction:column;flex:1 1 auto;min-height:0;padding:0 10px 8px}
.spg-tr-head{display:flex;align-items:baseline;gap:6px;padding:7px 1px 5px;border-bottom:1px solid #6b4526}
.spg-tr-title{font:900 13px/1 "Microsoft YaHei UI",sans-serif;color:#ffeccb;letter-spacing:1px}
.spg-tr-meta{margin-left:auto;font-size:9px;color:#c9a96b;font-weight:900}
.spg-tr-subnav{display:flex;gap:4px;padding:6px 0 5px;flex:0 0 auto}
.spg-tr-sub{flex:1;padding:4px 0;border-radius:3px;border:1px solid #6b4526;background:#3a2113;color:#d8b98a;font:900 9px/1 inherit;cursor:pointer}
.spg-tr-sub.on{background:linear-gradient(180deg,#f2d79f,#d6ac69);color:#3a2410;border-color:#2c1a0e}
.spg-tr-body{flex:1 1 auto;min-height:0;overflow-y:auto;scrollbar-width:thin;scrollbar-color:#6b4526 transparent}
.spg-tr-body::-webkit-scrollbar{width:5px}.spg-tr-body::-webkit-scrollbar-thumb{background:#6b4526;border-radius:3px}
.spg-tr-panel{display:flex;flex-direction:column;gap:6px;padding-top:4px}
.spg-tr-big{font:900 14px/1.3 "SimSun","宋体",serif;color:#ffe9b8;letter-spacing:1px}
.spg-tr-muted{font-size:9px;color:#b9a184;line-height:1.5}
.spg-tr-note{font-size:8.5px;color:#a9927a;line-height:1.5;border-left:2px solid #8a5a2b;padding-left:6px}
.spg-tr-row{display:flex;align-items:center;gap:6px}
.spg-tr-label{font-size:9px;color:#d8b98a;font-weight:900;flex:0 0 auto}
.spg-tr-select{flex:1;min-width:0;height:26px;border-radius:4px;border:1px solid #8a5a2b;background:#fff6dc;color:#3a2410;font:11px/1 inherit;padding:0 5px}
.spg-tr-slots{gap:5px}
.spg-tr-slot{flex:1;min-width:0;height:52px;border-radius:3px;border:1px dashed #8a5a2b;background:rgba(20,10,4,.25);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;color:#b9a184}
.spg-tr-slot.filled{border-style:solid;background:linear-gradient(160deg,#fff6dc,#e9d7b4);color:#3a2410}
.spg-tr-emoji{font-size:18px;line-height:1}
.spg-tr-plus{font-size:16px;line-height:1}
.spg-tr-slot small{font-size:7.5px;font-weight:800}
.spg-tr-inv{display:grid;grid-template-columns:repeat(6,1fr);gap:4px;padding:2px 0}
.spg-tr-item{position:relative;border:1px solid #6b4526;border-radius:3px;background:#3a2113;color:#f0dcc0;padding:4px 0 3px;display:flex;flex-direction:column;align-items:center;gap:1px;font-size:15px;cursor:pointer}
.spg-tr-item small{font-size:7px;color:#c9a96b}
.spg-tr-item.on{background:linear-gradient(160deg,#fff6dc,#e9d7b4);color:#3a2410;border-color:#c9a24a}
.spg-tr-item.on small{color:#6b4a24}
.spg-tr-style{font-size:9px;color:#f0d48a;line-height:1.55;padding:5px 6px;border-radius:3px;background:rgba(214,172,105,.1);border:1px solid rgba(214,172,105,.25)}
.spg-tr-primary{width:100%;padding:8px 0;border-radius:4px;border:1px solid #2c1a0e;background:linear-gradient(180deg,#f2d79f,#d6ac69 55%,#b8893f);color:#3a2410;font:900 11px/1 inherit;cursor:pointer}
.spg-tr-primary:disabled{opacity:.55;cursor:default}
.spg-tr-second{width:100%;padding:7px 0;border-radius:4px;border:1px solid #6b4526;background:#4a2b18;color:#e8c98a;font:900 10px/1 inherit;cursor:pointer}
.spg-tr-second:disabled{opacity:.55;cursor:default}
.spg-tr-actions{display:flex;gap:6px}
.spg-tr-card{border:1px solid #c9a96b;border-radius:3px;background:linear-gradient(160deg,#fffaf0,#f3e2c4 60%,#e8d2aa);color:#4a2c14;padding:8px 9px;box-shadow:0 4px 8px rgba(0,0,0,.35)}
.spg-tr-card-top{display:flex;align-items:baseline;gap:6px;border-bottom:1px dashed rgba(138,106,60,.45);padding-bottom:4px}
.spg-tr-card-top b{font:900 12px/1.3 "SimSun","宋体",serif;color:#3a2410}
.spg-tr-card-top span{margin-left:auto;font-size:7px;color:#a88554;font-weight:900}
.spg-tr-lines p{margin:4px 0 0;font:9px/1.55 "SimSun","宋体",serif}
.spg-tr-extras p{margin:3px 0 0;font:8px/1.5 "SimSun","宋体",serif;color:#6b4a24}
.spg-tr-ps{margin-top:5px;padding-top:4px;border-top:1px dashed rgba(138,106,60,.45);font:8.5px/1.5 "SimSun","宋体",serif;color:#6b4a24}
.spg-tr-card-foot{margin-top:4px;font-size:7px;color:#a88554;text-align:right}
.spg-tr-conts{display:grid;grid-template-columns:repeat(3,1fr);gap:3px}
.spg-tr-cont{padding:4px 0;border-radius:3px;border:1px solid #6b4526;background:#3a2113;color:#d8b98a;font:800 8px/1.2 inherit;cursor:pointer}
.spg-tr-cont.on{background:#f2d79f;color:#3a2410;border-color:#c9a24a}
.spg-tr-citylist{display:grid;grid-template-columns:repeat(2,1fr);gap:3px;margin-top:4px}
.spg-tr-city{display:flex;flex-direction:column;align-items:flex-start;gap:1px;padding:4px 5px;border-radius:3px;border:1px solid #6b4526;background:#3a2113;color:#f0dcc0;cursor:pointer;text-align:left}
.spg-tr-city b{font-size:10px;font-weight:900}
.spg-tr-city small{font-size:7px;color:#b9a184}
.spg-tr-city.deep b{color:#ffd98a}
.spg-tr-city.on{border-color:#f0d48a;background:#5a3520}
.spg-tr-city.locked{opacity:.48}
.spg-tr-citydetail{border-top:1px solid #6b4526;margin-top:5px;padding-top:5px}
.spg-tr-citydetail p{margin:3px 0;font-size:8.5px;line-height:1.5;color:#d8c3a0}
.spg-tr-passport .spg-tr-attr{border:1px solid #6b4526;border-radius:3px;background:rgba(20,10,4,.22);padding:5px 6px}
.spg-tr-attr-top{display:flex;align-items:baseline;gap:6px}
.spg-tr-attr-top b{font:900 10px/1 "SimSun","宋体",serif;color:#ffe9b8}
.spg-tr-attr-top span{margin-left:auto;font-size:7.5px;color:#c9a96b;font-weight:900}
.spg-tr-stamps{display:flex;gap:3px;margin-top:3px}
.spg-tr-stamps i{width:15px;height:15px;border-radius:50%;border:1px solid rgba(214,172,105,.3);font-style:normal;font-size:7px;display:flex;align-items:center;justify-content:center;color:rgba(214,172,105,.35)}
.spg-tr-stamps i.on{border-color:#c9745a;color:#ffe9c8;background:radial-gradient(circle at 38% 32%,#c9584a,#8a2a22)}
.spg-tr-attr small{display:block;margin-top:2px;font-size:7px;color:#a9927a}
.spg-tr-stampgrid{display:grid;grid-template-columns:repeat(10,1fr);gap:2px;margin-top:5px}
.spg-tr-stampgrid i{display:block;height:10px;border-radius:1px;border:1px solid rgba(214,172,105,.22);background:rgba(20,10,4,.25)}
.spg-tr-stampgrid i.on{background:#c9584a;border-color:#e8a04a}
.spg-tr-titles{display:flex;flex-wrap:wrap;gap:3px;margin-top:4px}
.spg-tr-titles span{font-size:7.5px;padding:2px 5px;border-radius:8px;border:1px solid #8a5a2b;color:#f0d48a;background:rgba(214,172,105,.1)}
.spg-tr-brief{margin-top:6px;padding:6px 7px;border:1px solid rgba(214,172,105,.35);border-radius:4px;background:rgba(20,12,7,.55)}
.spg-tr-brief-top{display:flex;justify-content:space-between;gap:6px;align-items:baseline}
.spg-tr-brief-top b{font-size:10px;color:#ffd98a}
.spg-tr-brief-top small{font-size:7px;color:#b9a184}
.spg-tr-brief-premise{margin:4px 0 5px;font:10px/1.6 "SimSun","宋体",serif;color:#f0dcc0}
.spg-tr-choices{display:grid;grid-template-columns:1fr 1fr;gap:4px}
.spg-tr-choice{display:flex;flex-direction:column;gap:2px;padding:5px 6px;border-radius:4px;border:1px solid #6b4526;background:#3a2113;color:#f0dcc0;text-align:left;cursor:pointer}
.spg-tr-choice b{font-size:9px;color:#f0d48a}
.spg-tr-choice small{font-size:7px;color:#b9a184;line-height:1.3}
.spg-tr-choice.on{background:linear-gradient(180deg,#f2d79f,#d6ac69);border-color:#c9a24a}
.spg-tr-choice.on b,.spg-tr-choice.on small{color:#3a2410}
.spg-tr-briefline{margin-top:3px;font-size:8px;line-height:1.5;color:#d8b98a}
.spg-tr-memlist{margin-top:7px;border-top:1px dashed rgba(214,172,105,.3);padding-top:5px}
.spg-tr-memtitle{font-size:9px;font-weight:900;color:#ffd98a;margin-bottom:3px}
.spg-tr-mem{display:flex;gap:4px;align-items:baseline;padding:2px 0;font-size:8px;line-height:1.45;color:#d8c4a4}
.spg-tr-mem b{flex:0 0 auto;color:#f0d48a;font-size:8px}
.spg-tr-mem span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.spg-tr-mapbtn{width:100%;margin-top:5px;padding:6px 0;border-radius:4px;border:1px solid #6b4526;background:#3a2113;color:#f0d48a;font:900 9px/1 inherit;cursor:pointer}
.spg-atlas-mask{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;background:rgba(6,4,2,.72);backdrop-filter:blur(2px)}
.spg-atlas-640{position:relative;width:640px;max-width:94vw;height:480px;max-height:90vh;border:2px solid #c9a96b;border-radius:6px;background:radial-gradient(ellipse at 40% 35%,#f6e6c8,#e7cfa6 55%,#d8b987);box-shadow:0 18px 50px rgba(0,0,0,.6);overflow:hidden;color:#3a2410}
.spg-atlas-head{display:flex;align-items:baseline;gap:8px;padding:10px 12px 6px;border-bottom:1px dashed rgba(90,60,30,.35)}
.spg-atlas-head b{font:900 14px/1.2 "SimSun","宋体",serif}
.spg-atlas-head span{font-size:8px;color:#7b5a35}
.spg-atlas-close{margin-left:auto;width:22px;height:22px;border-radius:50%;border:1px solid #8a5a2b;background:#3a2113;color:#f0d48a;font:900 14px/1 inherit;cursor:pointer}
.spg-atlas-canvas{position:relative;width:640px;height:360px;background:radial-gradient(ellipse at 30% 40%,rgba(255,255,255,.35),transparent 60%)}
.spg-atlas-zone{position:absolute;border:1px dashed rgba(90,60,30,.35);border-radius:40% 30% 45% 35%;background:rgba(214,172,105,.12)}
.spg-atlas-zone>span{position:absolute;left:6px;top:3px;font-size:7px;color:rgba(90,60,30,.6);font-weight:900}
.spg-atlas-pin{position:absolute;transform:translate(-50%,-50%);display:flex;flex-direction:column;align-items:center;gap:0;padding:0;border:0;background:transparent;cursor:pointer;z-index:2}
.spg-atlas-pin i{width:7px;height:7px;border-radius:50%;background:#8a7354;border:1px solid #5a3a1e;box-shadow:0 0 0 1px rgba(255,255,255,.4)}
.spg-atlas-pin.on i{background:#d23b2f;border-color:#7a1b12;box-shadow:0 0 0 2px rgba(210,59,47,.22)}
.spg-atlas-pin.locked i{opacity:.45}
.spg-atlas-pin.sel i{width:10px;height:10px;background:#f2c14e;border-color:#8a5a2b;box-shadow:0 0 0 3px rgba(242,193,78,.35)}
.spg-atlas-pin span{font-size:5.5px;line-height:1;color:#5a3a1e;white-space:nowrap;opacity:0;transition:opacity .12s}
.spg-atlas-pin:hover span,.spg-atlas-pin.sel span{opacity:1}
.spg-atlas-hint{position:absolute;right:10px;bottom:8px;font-size:7px;color:rgba(90,60,30,.6)}
.spg-atlas-detail{position:relative;margin:0 12px;height:58px;overflow:hidden;border-top:1px dashed rgba(90,60,30,.35);padding-top:5px;font-size:8px;line-height:1.45}
.spg-atlas-detail b{font-size:10px;margin-right:5px}
.spg-atlas-detail span{color:#6b4a28}
.spg-atlas-detail p{margin:2px 0 0;color:#5a3a1e;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.spg-travelpanel{background:#0d1712;border:1px solid #2d473a;color:#f2e8d4;padding:0;overflow:hidden;box-shadow:0 18px 40px rgba(0,0,0,.45),inset 0 1px 0 rgba(255,255,255,.06)}
.spg-travelpanel .spg-head{background:linear-gradient(180deg,#17261e,#101b15);border-bottom:1px solid #2d473a;padding:9px 12px}
.spg-travelpanel .spg-title{color:#f4ead2}
.spg-travelpanel .spg-dot{background:#e07a5f;box-shadow:0 0 0 3px rgba(224,122,95,.14)}
.spg-travelpanel .spg-badge{background:#223a2d;border-color:#3d5b49;color:#b9d8c2}
.spg-tv{display:flex;flex-direction:column;height:100%;min-height:0;background:linear-gradient(180deg,#101b15,#0b1410);font-family:"Segoe UI","Microsoft YaHei",sans-serif}
.spg-tv-hero{position:relative;flex:0 0 auto;padding:12px 16px 10px;background:radial-gradient(ellipse at 82% 10%,rgba(224,122,95,.18),transparent 55%),linear-gradient(135deg,#1b3025,#122019)}
.spg-tv-hero:after{content:"";position:absolute;left:16px;right:16px;bottom:0;height:1px;background:linear-gradient(90deg,transparent,#3d5b49,transparent)}
.spg-tv-hero-top{display:flex;align-items:center;justify-content:space-between;gap:8px}
.spg-tv-kicker{font-size:7px;letter-spacing:.18em;font-weight:900;color:#7fae92}
.spg-tv-stamp{display:flex;align-items:baseline;gap:2px;color:#f2c14e}
.spg-tv-stamp b{font:900 18px/1 "Georgia",serif}
.spg-tv-stamp small{font-size:7px;color:#9bb7a4}
.spg-tv-hero-city{margin-top:3px;font:900 24px/1.15 "Georgia","SimSun",serif;color:#f6edd9;letter-spacing:.02em;text-shadow:0 2px 0 rgba(0,0,0,.25)}
.spg-tv-hero-sub{margin-top:3px;font-size:8px;color:#a9c4b2;letter-spacing:.04em}
.spg-tv-hero-away{background:radial-gradient(ellipse at 82% 10%,rgba(126,178,255,.16),transparent 55%),linear-gradient(135deg,#1b2e3a,#12201a)}
.spg-tv-hero-home{background:radial-gradient(ellipse at 82% 10%,rgba(242,193,78,.2),transparent 55%),linear-gradient(135deg,#33291a,#1b2018)}
.spg-tv-tabs{display:flex;gap:5px;padding:7px 10px;background:#0a120e;border-bottom:1px solid #23382b}
.spg-tv-tab{flex:1;display:flex;align-items:center;justify-content:center;gap:4px;padding:6px 0;border-radius:5px;border:1px solid transparent;background:transparent;color:#8fae9b;cursor:pointer;font:800 9px/1 inherit}
.spg-tv-tab-ico{font-size:11px;filter:grayscale(.4);opacity:.8}
.spg-tv-tab.on{background:#21382b;border-color:#3d5b49;color:#f4ead2;box-shadow:inset 0 0 0 1px rgba(244,234,210,.04)}
.spg-tv-tab.on .spg-tv-tab-ico{filter:none;opacity:1}
.spg-tv-body{flex:1 1 auto;min-height:0;overflow-y:auto;padding:10px 12px 14px;scrollbar-width:thin}
.spg-tv .spg-tr-panel{display:flex;flex-direction:column;gap:6px}
.spg-tv .spg-tr-row{gap:7px}
.spg-tv .spg-tr-label{color:#9bb7a4;font-size:8px}
.spg-tv .spg-tr-select{background:#17261e;border:1px solid #3d5b49;color:#f2e8d4;border-radius:5px;padding:6px 7px;font-size:9px}
.spg-tv .spg-tr-muted{color:#8fae9b;font-size:8px;line-height:1.5}
.spg-tv .spg-tr-brief{background:linear-gradient(160deg,#f6eedb,#e9d9b8);color:#24352b;border:1px solid #c9b78d;border-left:4px solid #e07a5f;border-radius:5px;padding:8px 9px;box-shadow:0 4px 10px rgba(0,0,0,.18)}
.spg-tv .spg-tr-brief-top b{color:#1f3a2a;font:900 10px/1.2 "Georgia","SimSun",serif}
.spg-tv .spg-tr-brief-top small{color:#8a6b45;font-size:7px}
.spg-tv .spg-tr-brief-premise{color:#33463a;font:10px/1.55 "SimSun",serif;margin:4px 0 6px}
.spg-tv .spg-tr-choice{background:#fffaf0;border:1px solid #cdbb95;color:#33463a;border-radius:4px;padding:6px}
.spg-tv .spg-tr-choice b{color:#1f3a2a;font-size:9px}
.spg-tv .spg-tr-choice small{color:#8a6b45;font-size:7px}
.spg-tv .spg-tr-choice.on{background:#1f3a2a;border-color:#1f3a2a}
.spg-tv .spg-tr-choice.on b,.spg-tv .spg-tr-choice.on small{color:#f6eedb}
.spg-tv .spg-tr-slots{gap:5px}
.spg-tv .spg-tr-slot{background:#13221a;border:1px dashed #3d5b49;border-radius:6px;min-height:45px}
.spg-tv .spg-tr-slot.filled{background:#1b3025;border-style:solid;border-color:#6f9a7f}
.spg-tv .spg-tr-plus{color:#6f9a7f}
.spg-tv .spg-tr-slot small{color:#9bb7a4}
.spg-tv .spg-tr-inv{display:flex;gap:4px;overflow-x:auto;padding-bottom:2px;scrollbar-width:thin}
.spg-tv .spg-tr-item{flex:0 0 auto;background:#17261e;border:1px solid #2d473a;border-radius:5px;color:#d9e8dd}
.spg-tv .spg-tr-item.on{background:#e07a5f;border-color:#f0a48f;color:#fff8ee}
.spg-tv .spg-tr-style{background:#101b15;border:1px solid #2d473a;color:#b9d8c2;border-radius:5px;font-size:8px;padding:6px 7px}
.spg-tv .spg-tr-primary{background:linear-gradient(180deg,#f08a6e,#d85f43);border:1px solid #b34a32;color:#fff8ee;border-radius:5px;font-weight:900;letter-spacing:.04em;box-shadow:0 4px 0 #7e2e1d,0 8px 16px rgba(0,0,0,.25)}
.spg-tv .spg-tr-primary:active{transform:translateY(2px);box-shadow:0 2px 0 #7e2e1d}
.spg-tv .spg-tr-second{background:#1b3025;border:1px solid #3d5b49;color:#cfe6d6;border-radius:5px}
.spg-tv .spg-tr-big{font:900 18px/1.2 "Georgia","SimSun",serif;color:#f6edd9;margin:2px 0}
.spg-tv .spg-tr-note{color:#8fae9b;font-size:8px;line-height:1.5}
.spg-tv .spg-tr-briefline{background:#13221a;border-left:2px solid #e07a5f;color:#cfe6d6;font-size:8px;padding:4px 6px;border-radius:0 4px 4px 0}
.spg-tv .spg-tr-card{background:linear-gradient(160deg,#fffaf0,#f1e2c4);border:1px solid #c9a96b;border-radius:5px;color:#3a2a1a;box-shadow:0 6px 14px rgba(0,0,0,.28)}
.spg-tv .spg-tr-card-top{border-bottom-color:rgba(120,90,50,.3)}
.spg-tv .spg-tr-card-foot{color:#8a6b45}
.spg-tv .spg-tr-ps{color:#6b4a2c;border-top:1px dashed rgba(120,90,50,.3)}
.spg-tv .spg-tr-extras p{color:#6b4a2c}
.spg-tv .spg-tr-conts{gap:4px}
.spg-tv .spg-tr-cont{background:#13221a;border:1px solid #2d473a;color:#9bb7a4;border-radius:5px;padding:5px 0}
.spg-tv .spg-tr-cont.on{background:#e07a5f;border-color:#f0a48f;color:#fff8ee}
.spg-tv .spg-tr-mapbtn{background:#1b3025;border:1px solid #6f9a7f;color:#d9e8dd;border-radius:5px;padding:7px 0;margin-top:2px}
.spg-tv .spg-tr-citylist{gap:4px}
.spg-tv .spg-tr-city{background:#13221a;border:1px solid #2d473a;color:#d9e8dd;border-radius:5px;padding:5px 6px}
.spg-tv .spg-tr-city.deep b{color:#f2c14e}
.spg-tv .spg-tr-city.on{border-color:#e07a5f;background:#20362a}
.spg-tv .spg-tr-city.locked{opacity:.55}
.spg-tv .spg-tr-city small{color:#8fae9b}
.spg-tv .spg-tr-citydetail{background:#13221a;border:1px solid #2d473a;border-radius:5px;padding:7px}
.spg-tv .spg-tr-citydetail b{color:#f6edd9}
.spg-tv .spg-tr-citydetail p{color:#b9d8c2}
.spg-tv .spg-tr-attr{background:#13221a;border:1px solid #2d473a;border-radius:6px;padding:7px 8px;margin-bottom:5px}
.spg-tv .spg-tr-attr-top b{color:#f6edd9}
.spg-tv .spg-tr-attr-top span{color:#f2c14e;font-size:7px;font-weight:800}
.spg-tv .spg-tr-stamps i{border-color:#3d5b49;color:#7fae92;background:#0d1712}
.spg-tv .spg-tr-stamps i.on{background:#f2c14e;border-color:#f2c14e;color:#2a2110}
.spg-tv .spg-tr-attr small{color:#8fae9b}
.spg-tv .spg-tr-stampgrid i{background:#13221a;border:1px solid #2d473a;border-radius:2px}
.spg-tv .spg-tr-stampgrid i.on{background:#e07a5f;border-color:#e07a5f;box-shadow:0 0 0 1px rgba(255,255,255,.15) inset}
.spg-tv .spg-tr-titles span{background:#1b3025;border-color:#3d5b49;color:#f2c14e;border-radius:9px}
.spg-tv .spg-tr-memlist{border-top-color:#2d473a}
.spg-tv .spg-tr-memtitle{color:#f2c14e;font:900 9px/1.2 "Georgia","SimSun",serif}
.spg-tv .spg-tr-mem{border-bottom:1px solid rgba(61,91,73,.35);padding:4px 0;font-size:8px;color:#cfe6d6}
.spg-tv .spg-tr-mem b{color:#e07a5f}
.spg-tv .spg-tr-mem span{white-space:normal;line-height:1.4}
.spg-tv .spg-tr-empty{color:#8fae9b}
.spg-tv .spg-tr-card-foot{font-size:7px}
.spg-travel .spg-tab{font-size:9px;padding:4px 0}

/* ── R7.4 旅行青蛙式清新主题（覆盖上面的深绿实验皮肤） ───────────────── */
.spg-travelpanel{background:#f8f6ec;border:1px solid #d9ddcb;border-radius:16px;box-shadow:0 14px 34px rgba(78,92,66,.18),0 2px 0 rgba(255,255,255,.7) inset;color:#4e5b49;padding:0;overflow:hidden}
.spg-travelpanel .spg-head{background:rgba(255,253,246,.9);border-bottom:1px solid #e4e5d6;padding:10px 14px}
.spg-travelpanel .spg-title{color:#52654d;font-weight:800;letter-spacing:.02em}
.spg-travelpanel .spg-dot{background:#edf3e4;box-shadow:0 0 0 3px rgba(167,190,146,.12);color:#5b7354}
.spg-travelpanel .spg-badge{background:#f0f4e7;border-color:#d7dfc9;color:#72856a}
.spg-tv{background:linear-gradient(180deg,#fbfaf3,#f3f6ea);color:#4e5b49;font-family:"Segoe UI","Microsoft YaHei",sans-serif}
.spg-tv-hero{background:radial-gradient(ellipse at 86% 14%,rgba(178,205,158,.4),transparent 48%),radial-gradient(ellipse at 10% 100%,rgba(244,216,180,.28),transparent 45%),linear-gradient(135deg,#f2f7e9,#eaf2df 70%,#f7f4e6);padding:12px 18px 10px;overflow:hidden;min-height:144px}
.spg-tv-hero .spg-scene{position:absolute;inset:0;opacity:.94}
.spg-tv-hero-top,.spg-tv-hero-city,.spg-tv-hero-sub{position:relative;z-index:2}
.spg-scene{position:absolute;inset:0;overflow:hidden;pointer-events:none}
.spg-scene svg{display:block;width:100%;height:100%}
.spg-scene-card{position:relative;height:104px;border-radius:7px 7px 0 0;overflow:hidden;margin:-8px -9px 7px}
.spg-tv .spg-tr-card .spg-scene-card{margin:-8px -9px 7px}
.spg-tv .spg-tr-card .spg-scene-card svg{opacity:.95}
.spg-tv-hero:after{background:linear-gradient(90deg,transparent,#dfe6d3,transparent)}
.spg-tv-kicker{color:#8b9c82;font-size:7px;letter-spacing:.22em}
.spg-tv-stamp b{color:#d99867;font-family:"Georgia",serif;font-size:19px}
.spg-tv-stamp small{color:#9aa993}
.spg-tv-hero-city{color:#4d6249;font-family:"Songti SC","SimSun",serif;font-weight:800;font-size:25px;text-shadow:0 1px 0 rgba(255,255,255,.65);letter-spacing:.04em}
.spg-tv-hero-sub{color:#84937d;font-size:8px;letter-spacing:.03em}
.spg-tv-hero-away{background:radial-gradient(ellipse at 86% 14%,rgba(172,199,203,.38),transparent 48%),linear-gradient(135deg,#f0f6f4,#e8f0e7 70%,#f8f4e8)}
.spg-tv-hero-home{background:radial-gradient(ellipse at 86% 14%,rgba(244,213,165,.4),transparent 48%),linear-gradient(135deg,#fbf4e4,#f1f0df 70%,#f8f4e8)}
.spg-tv-leaves{position:absolute;right:16px;bottom:8px;width:52px;height:30px;opacity:.8;pointer-events:none}
.spg-tv-leaves i{position:absolute;display:block;width:15px;height:22px;border-radius:0 100% 0 100%;background:linear-gradient(135deg,#b8cfa5,#8eac7d);transform-origin:bottom right;box-shadow:inset 0 0 0 1px rgba(255,255,255,.3)}
.spg-tv-leaves i:nth-child(1){left:2px;bottom:2px;transform:rotate(-32deg) scale(.8)}
.spg-tv-leaves i:nth-child(2){left:15px;bottom:0;transform:rotate(-8deg)}
.spg-tv-leaves i:nth-child(3){left:29px;bottom:3px;transform:rotate(20deg) scale(.85)}
.spg-tv-tabs{background:#f7f5ea;border-bottom:1px solid #e4e6d7;padding:8px 12px;gap:6px}
.spg-tv-tab{background:#fdfcf7;border:1px solid #e4e7d8;color:#8c9b84;border-radius:999px;padding:7px 0;box-shadow:0 1px 2px rgba(100,110,90,.04)}
.spg-tv-tab-ico{filter:grayscale(.25);opacity:.85}
.spg-tv-tab.on{background:#e6f0dc;border-color:#c4d6b6;color:#526b4c;box-shadow:0 2px 6px rgba(110,130,90,.12)}
.spg-tv-body{background:#faf9f1;padding:8px 13px 10px;scrollbar-width:thin;scrollbar-color:#cbd7bf transparent}
.spg-tv-body::-webkit-scrollbar{width:4px;height:4px}
.spg-tv-body::-webkit-scrollbar-thumb{background:#cbd7bf;border-radius:99px}
.spg-tv-body::-webkit-scrollbar-track{background:transparent}
.spg-tv .spg-tr-big{color:#56684f;font-family:"Songti SC","SimSun",serif;font-size:18px}
.spg-tv .spg-tr-note,.spg-tv .spg-tr-muted{color:#95a08e;font-size:8px;line-height:1.55}
.spg-tv .spg-tr-label{color:#8b9b84}
.spg-tv .spg-tr-select{background:#fffdf6;border:1px solid #dfe2d2;color:#55654f;border-radius:8px;padding:7px 8px;font-size:9px;box-shadow:0 1px 2px rgba(120,130,100,.05)}
.spg-tv .spg-tr-brief{background:#fffdf6;border:1px solid #e5e2cf;border-left:3px solid #b9cda8;border-radius:10px;box-shadow:0 3px 10px rgba(110,120,90,.08);padding:9px 10px}
.spg-tv .spg-tr-brief-top b{color:#5f7356;font:800 10px/1.2 "Segoe UI","Microsoft YaHei",sans-serif}
.spg-tv .spg-tr-brief-top small{color:#a3ab97;font-size:7px}
.spg-tv .spg-tr-brief-premise{color:#5f6d58;font:10px/1.65 "Songti SC","SimSun",serif;margin:5px 0 7px}
.spg-tv .spg-tr-choice{background:#fbfaf3;border:1px solid #e1e2d2;border-radius:8px;padding:7px;box-shadow:none}
.spg-tv .spg-tr-choice b{color:#5f7356;font-size:9px;font-weight:800}
.spg-tv .spg-tr-choice small{color:#a0aa95;font-size:7px}
.spg-tv .spg-tr-choice.on{background:#e7f1dd;border-color:#b9cda8;box-shadow:0 2px 6px rgba(120,140,100,.1)}
.spg-tv .spg-tr-choice.on b{color:#4f6849}.spg-tv .spg-tr-choice.on small{color:#78906e}
.spg-tv .spg-tr-slots{gap:6px}
.spg-tv .spg-tr-slot{background:#fdfcf6;border:1px dashed #d6ddc8;border-radius:10px;min-height:46px;box-shadow:none}
.spg-tv .spg-tr-slot.filled{background:#f1f7ea;border:1px solid #bfd2b0}
.spg-tv .spg-tr-plus{color:#a9b9a0}
.spg-tv .spg-tr-slot small{color:#9aa792}
.spg-tv .spg-tr-inv{gap:5px}
.spg-tv .spg-tr-item{background:#fffdf6;border:1px solid #e2e3d3;color:#6f7d67;border-radius:8px;box-shadow:0 1px 2px rgba(120,130,100,.05)}
.spg-tv .spg-tr-item.on{background:#e7f1dd;border-color:#b9cda8;color:#536b4d;box-shadow:0 2px 5px rgba(120,140,100,.12)}
.spg-tv .spg-tr-style{background:#f2f5e9;border:1px solid #e0e5d4;color:#718568;border-radius:8px;font-size:8px;padding:6px 8px}
.spg-tv .spg-tr-primary{background:linear-gradient(180deg,#a8c397,#91af81);border:1px solid #85a374;color:#2c3d2a;border-radius:999px;font-weight:800;letter-spacing:.06em;box-shadow:0 4px 10px rgba(120,145,105,.22);padding:9px 0}
.spg-tv .spg-tr-primary:active{transform:translateY(1px);box-shadow:0 2px 5px rgba(120,145,105,.2)}
.spg-tv .spg-tr-second{background:#fffdf6;border:1px solid #d7dfca;color:#6f8366;border-radius:999px}
.spg-tv .spg-tr-briefline{background:#f2f6ea;border-left:2px solid #b9cda8;color:#718568;border-radius:0 7px 7px 0}
.spg-tv .spg-tr-card{background:#fffdf7;border:1px solid #e6dfcb;border-radius:10px;box-shadow:0 5px 16px rgba(105,115,85,.12);color:#545044}
.spg-tv .spg-tr-card-top{border-bottom:1px dashed #e2dcc9}
.spg-tv .spg-tr-card-top b{color:#5b5a4a;font-family:"Songti SC","SimSun",serif}
.spg-tv .spg-tr-card-foot{color:#a49b83}
.spg-tv .spg-tr-ps{color:#7c6a51;border-top:1px dashed #e4dcc9}
.spg-tv .spg-tr-extras p{color:#7c6a51}
.spg-tv .spg-tr-conts{gap:5px}
.spg-tv .spg-tr-cont{background:#fffdf6;border:1px solid #e2e3d3;color:#8a9982;border-radius:999px;padding:6px 0}
.spg-tv .spg-tr-cont.on{background:#e6f0dc;border-color:#c0d3b2;color:#536b4d;box-shadow:0 2px 5px rgba(120,140,100,.1)}
.spg-tv .spg-tr-mapbtn{background:#fffdf6;border:1px solid #cfdcc3;color:#6f8366;border-radius:999px;padding:8px 0;box-shadow:0 2px 6px rgba(120,140,100,.08)}
.spg-tv .spg-tr-citylist{gap:5px}
.spg-tv .spg-tr-city{background:#fffdf6;border:1px solid #e2e3d3;color:#687660;border-radius:9px;padding:6px;box-shadow:0 1px 2px rgba(120,130,100,.04)}
.spg-tv .spg-tr-city b{color:#5f7058;font-weight:800}
.spg-tv .spg-tr-city.deep b{color:#7f9a6c}
.spg-tv .spg-tr-city.on{background:#eef6e7;border-color:#b9cda8;box-shadow:0 2px 6px rgba(120,140,100,.1)}
.spg-tv .spg-tr-city.locked{opacity:.5}
.spg-tv .spg-tr-city small{color:#a3ad9b}
.spg-tv .spg-tr-citydetail{background:#fffdf6;border:1px solid #e4e1cf;border-radius:10px;padding:8px;box-shadow:0 3px 9px rgba(110,120,90,.07)}
.spg-tv .spg-tr-citydetail b{color:#5c6e55}
.spg-tv .spg-tr-citydetail p{color:#7f8d78}
.spg-tv .spg-tr-attr{background:#fffdf6;border:1px solid #e3e2d1;border-radius:10px;padding:8px;margin-bottom:6px;box-shadow:0 2px 6px rgba(110,120,90,.05)}
.spg-tv .spg-tr-attr-top b{color:#5e7057}
.spg-tv .spg-tr-attr-top span{color:#93a487;font-size:7px;font-weight:700}
.spg-tv .spg-tr-stamps i{border-color:#d7dfca;color:#9fac96;background:#f8f7ef}
.spg-tv .spg-tr-stamps i.on{background:#dceccf;border-color:#b4cba4;color:#536b4d}
.spg-tv .spg-tr-attr small{color:#9aa792}
.spg-tv .spg-tr-stampgrid i{background:#f5f3e8;border:1px solid #e2e3d3;border-radius:3px}
.spg-tv .spg-tr-stampgrid i.on{background:#cfe2c0;border-color:#b4cba4;box-shadow:none}
.spg-tv .spg-tr-titles span{background:#f0f5e8;border-color:#d7dfca;color:#7f9a6c;border-radius:999px}
.spg-tv .spg-tr-memlist{border-top:1px dashed #e1e3d5;margin-top:8px;padding-top:6px}
.spg-tv .spg-tr-memtitle{color:#7f9a6c;font:800 9px/1.2 "Segoe UI","Microsoft YaHei",sans-serif}
.spg-tv .spg-tr-mem{border-bottom:1px solid #eeeee2;padding:5px 0;color:#7c8a74}
.spg-tv .spg-tr-mem b{color:#93a487}
.spg-atlas-mask{background:rgba(80,92,72,.3);backdrop-filter:blur(4px)}
.spg-atlas-640{background:linear-gradient(180deg,#fdfbf3,#f3f6ea);border:1px solid #d8ddc9;border-radius:16px;box-shadow:0 20px 50px rgba(70,80,60,.22);color:#4e5b49}
.spg-atlas-head{border-bottom:1px solid #e4e6d7;padding:11px 14px 7px}
.spg-atlas-head b{color:#53664d;font:800 14px/1.2 "Songti SC","SimSun",serif}
.spg-atlas-head span{color:#9aa792}
.spg-atlas-close{background:#f6f4e8;border:1px solid #d9ddcb;color:#72856a}
.spg-atlas-canvas{background:radial-gradient(ellipse at 30% 40%,rgba(255,255,255,.5),transparent 60%)}
.spg-atlas-zone{background:#eef4e6;border:1px dashed #cfdcc3;border-radius:40% 30% 45% 35%}
.spg-atlas-zone>span{color:#9aa792}
.spg-atlas-pin i{background:#c6d3bb;border:1px solid #aebe9f;box-shadow:0 0 0 1px rgba(255,255,255,.5)}
.spg-atlas-pin.on i{background:#d99867;border-color:#bd7f50;box-shadow:0 0 0 2px rgba(217,152,103,.18)}
.spg-atlas-pin.locked i{opacity:.35}
.spg-atlas-pin.sel i{background:#a8c397;border-color:#7f9a6c;box-shadow:0 0 0 3px rgba(168,195,151,.22)}
.spg-atlas-pin span{color:#7c8a74}
.spg-atlas-hint{color:#a3ad9b}
.spg-atlas-detail{border-top:1px dashed #e1e3d5;padding-top:6px;color:#7c8a74}
.spg-atlas-detail b{color:#5c6e55}
.spg-atlas-detail span{color:#93a487}
.spg-atlas-detail p{color:#7c8a74}

/* ── Travel V2：路线 / 事件 / 相册 ─────────────────────────────── */
.spg-v2-route{display:flex;align-items:center;gap:2px;overflow-x:auto;padding:7px 8px;background:#fffdf6;border:1px dashed #d8dfc9;border-radius:10px;scrollbar-width:none}
.spg-v2-route::-webkit-scrollbar{display:none}
.spg-v2-route.empty{color:#9aa792;font-size:8px;justify-content:center}
.spg-v2-route.compact{padding:5px 7px}
.spg-v2-route-node{font-size:9px;font-weight:800;color:#65775d;white-space:nowrap;padding:2px 3px;border-radius:4px}
.spg-v2-route-node.home{color:#9aa792;font-weight:600}
.spg-v2-route-node.dest{color:#4f6849;background:#e7f1dd;padding:2px 6px}
.spg-v2-route-arrow{font-style:normal;color:#a9b9a0;font-size:11px;padding:0 1px}
.spg-v2-route-distance{margin-left:auto;font-style:normal;color:#a0ac97;font-size:7px;white-space:nowrap;padding-left:5px}
.spg-v2-via{margin-top:6px;background:#fffdf6;border:1px solid #e4e3d2;border-radius:9px;padding:6px 7px}
.spg-v2-via-head{display:flex;align-items:baseline;justify-content:space-between;gap:6px}
.spg-v2-via-head b{font-size:8px;color:#6c7d64}
.spg-v2-via-head small{font-size:7px;color:#a2ad99}
.spg-v2-via-row{display:flex;gap:4px;overflow-x:auto;padding-top:5px;scrollbar-width:none}
.spg-v2-via-row::-webkit-scrollbar{display:none}
.spg-v2-via-chip{flex:0 0 auto;border:1px solid #e0e4d3;background:#fbfaf3;color:#7d8c74;border-radius:99px;padding:4px 7px;font-size:7px;font-weight:700;cursor:pointer}
.spg-v2-via-chip.on{background:#e7f1dd;border-color:#b9cda8;color:#4f6849}
.spg-v2-timeline{position:relative;padding:1px 0 2px 3px;margin:2px 0 7px}
.spg-v2-ev{position:relative;display:flex;gap:7px;padding:4px 0 6px 0;border-left:1px solid #dfe7d4;margin-left:5px}
.spg-v2-ev:before{content:"";position:absolute;left:-4px;top:10px;width:7px;height:7px;border-radius:50%;background:#b9cda8;border:1px solid #fffdf6;box-shadow:0 0 0 1px #b9cda8}
.spg-v2-ev.depart:before{background:#9fbb8e}.spg-v2-ev.arrive:before{background:#d99867}.spg-v2-ev.photo:before{background:#e5b76f}.spg-v2-ev.rest:before,.spg-v2-ev.camp:before{background:#a9c3c6}
.spg-v2-ev-mark{position:absolute;left:-14px;top:7px;width:12px;text-align:center;font-size:7px;color:#8b9b84;background:#faf9f1}
.spg-v2-ev-body{flex:1;min-width:0;padding-left:6px}
.spg-v2-ev-head{display:flex;align-items:baseline;justify-content:space-between;gap:5px}
.spg-v2-ev-head b{font-size:8px;color:#5f7356}
.spg-v2-ev-head small{font-size:6px;color:#a7b19c;white-space:nowrap}
.spg-v2-ev-body p{margin:2px 0 0;color:#93a08a;font-size:7px;line-height:1.45;word-break:break-word}
.spg-v2-rarity{display:inline-block;margin-top:3px;border-radius:3px;padding:1px 4px;font-size:6px;font-weight:800}
.spg-v2-rarity.normal{background:#f2f0e4;color:#9d947c}
.spg-v2-rarity.tools{background:#e8f1de;color:#6d8a5d}
.spg-v2-rarity.unique{background:#f5e8ca;color:#a97934}
.spg-v2-photo-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;padding:2px 1px 5px}
.spg-v2-photo{position:relative;display:block;width:100%;text-align:left;border:1px solid #e3ddca;background:#fffdf7;border-radius:4px;padding:4px 4px 5px;cursor:pointer;box-shadow:0 3px 7px rgba(110,120,90,.1);transform:rotate(-.6deg)}
.spg-v2-photo:nth-child(2n){transform:rotate(.7deg)}
.spg-v2-photo:hover{box-shadow:0 5px 12px rgba(110,120,90,.16);transform:rotate(0)}
.spg-v2-photo-art{display:block;position:relative;height:78px;border-radius:2px;overflow:hidden;background:#eef4e6;contain:layout}
.spg-v2-photo-art .spg-scene{position:absolute;top:0;left:0;width:100%;height:100%;right:auto;bottom:auto}
.spg-v2-photo-art .spg-scene svg{display:block;width:100%;height:100%}
.spg-v2-photo-tape{position:absolute;left:50%;top:-4px;width:32px;height:9px;margin-left:-16px;background:rgba(221,226,202,.75);border:1px solid rgba(255,255,255,.5);transform:rotate(-2deg)}
.spg-v2-photo-meta{display:flex;flex-direction:column;gap:1px;padding:4px 1px 0}
.spg-v2-photo-meta b{font-size:8px;color:#5f6d58;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.spg-v2-photo-meta small{font-size:6px;color:#a3ad9b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.spg-v2-photo.unique{background:#fffaf0;border-color:#d9c28f}
.spg-v2-photo.tools{background:#fbfdf6;border-color:#cbdcc0}
.spg-v2-album-empty{background:#fffdf6;border:1px dashed #d9dfcd;border-radius:9px;padding:16px 12px;text-align:center}
.spg-v2-album-empty b{font-size:9px;color:#72856a}
.spg-v2-album-empty p{margin:4px 0 0;font-size:7px;color:#a3ad9b}
.spg-v2-empty{color:#9aa792;font-size:8px;padding:8px 2px}
.spg-v2-mem-route{display:block;color:#a3ad9b;font-size:6px;line-height:1.4;margin-top:1px}

/* ── Travel Game：场景即界面 ───────────────────────────────────── */
.spg-tg{flex:1 1 auto;min-height:0;height:auto;display:flex;flex-direction:column;background:#faf9f1;position:relative;overflow:hidden;color:#4f634c;font-family:"Segoe UI","Microsoft YaHei",sans-serif}
.tg-top{flex:0 0 26px;display:flex;align-items:center;gap:6px;padding:5px 12px;background:#f5f3e6;border-bottom:1px solid #e6e4d4;font-size:7px;color:#8b9b84;letter-spacing:.05em}
.tg-seal{display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:3px;background:#d99867;color:#fff8ee;font:800 8px/1 "Songti SC","SimSun",serif;box-shadow:inset 0 0 0 1px rgba(255,255,255,.3)}
.tg-top-right{margin-left:auto;color:#9aa792;font-size:6px}
.tg-scene{position:relative;flex:1;min-height:0;overflow:hidden;background:#eaf3e0;animation:tg-scene-in .42s ease-out}
.tg-scene:before{content:"";position:absolute;inset:0;z-index:2;pointer-events:none;background:radial-gradient(ellipse at 32% 16%,rgba(255,247,205,.14),transparent 40%),radial-gradient(ellipse at 65% 45%,rgba(255,255,255,.08),transparent 52%)}
.tg-scene:after{content:"";position:absolute;inset:0;z-index:3;pointer-events:none;box-shadow:inset 0 0 38px rgba(70,86,58,.1)}
.tg-art{position:absolute;inset:0;display:block;width:100%;height:100%}
/* 舞台：canvas 铺满，热区层与「画面矩形」严丝合缝（contain 适配，两边留奶油色纸边） */
.tg-stagewrap{position:absolute;inset:0;overflow:hidden;background:#f6e7c8}
.tg-stage-canvas{position:absolute;inset:0;width:100%;height:100%}
.tg-hots{position:absolute;pointer-events:none}
.tg-hots .tg-hot{width:56px;height:56px;margin:-28px 0 0 -28px}
.tg-cloud-a{animation:tg-drift 18s linear infinite}
.tg-cloud-b{animation:tg-drift 26s linear infinite reverse}
.tg-road-line{animation:tg-dash 1.6s linear infinite}
.tg-birds{animation:tg-birds 5s ease-in-out infinite}
@keyframes tg-drift{0%{transform:translateX(-8px)}50%{transform:translateX(12px)}100%{transform:translateX(-8px)}}
@keyframes tg-bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-3px)}}
@keyframes tg-dash{to{stroke-dashoffset:-44}}
@keyframes tg-birds{0%,100%{transform:translateY(0)}50%{transform:translateY(-6px)}}
.tg-hot{position:absolute;left:var(--tg-x);top:var(--tg-y);width:46px;height:46px;margin:-23px 0 0 -23px;z-index:5;border:0;background:transparent;border-radius:50%;cursor:pointer;padding:0}
.tg-hot:hover,.tg-hot:focus-visible{background:transparent;border:0;outline:none;box-shadow:none;transform:none}
.tg-hot:focus-visible{outline:1px dashed rgba(111,131,102,.55);outline-offset:3px}
.tg-hot-tag{position:absolute;left:50%;bottom:-9px;transform:translateX(-50%);white-space:nowrap;background:#fffdf6;border:1px solid #d9dfcd;border-radius:99px;color:#66785e;font-size:6px;padding:2px 6px;opacity:0;transition:opacity .14s;pointer-events:none;box-shadow:0 2px 5px rgba(90,100,70,.1)}

.tg-hot-shark .tg-hot-tag{opacity:0}
.tg-hot-envelope.on{background:transparent;border:0;animation:none}
.tg-hot-envelope.on:after{content:"";position:absolute;left:50%;top:50%;width:8px;height:8px;margin:-4px;border-radius:50%;background:#e5b76f;box-shadow:0 0 0 4px rgba(229,183,111,.16);animation:tg-pulse 1.5s ease-in-out infinite}
.tg-hot-envelope.on .tg-hot-tag{opacity:1}
@keyframes tg-scene-in{0%{opacity:.2;transform:scale(1.015)}100%{opacity:1;transform:scale(1)}}
.tg-curtain{position:absolute;inset:0;z-index:60;pointer-events:none;background:linear-gradient(100deg,#fbf8ef,#f4efdf 55%,#fbf8ef);box-shadow:inset 0 0 60px rgba(120,130,100,.06)}
.tg-curtain-out{animation:tg-curtain-out .18s ease-in both}
.tg-curtain-in{animation:tg-curtain-in .28s ease-out both}
.tg-curtain-travel{animation:tg-curtain-out .34s ease-in both;background:linear-gradient(100deg,#f8f2df,#e9efd8)}
@keyframes tg-curtain-out{0%{opacity:0;clip-path:inset(0 0 100% 0)}100%{opacity:1;clip-path:inset(0 0 0 0)}}
@keyframes tg-curtain-in{0%{opacity:1;clip-path:inset(0 0 0 0)}100%{opacity:0;clip-path:inset(100% 0 0 0)}}
.tg-smoke{animation:tg-smoke 4s ease-in-out infinite;transform-box:fill-box;transform-origin:50% 100%}
.tg-train-scroll{animation:tg-scroll 18s linear infinite}
.tg-train-poles{animation:tg-poles 4s linear infinite}
.tg-canopy{animation:tg-sway 4.5s ease-in-out infinite;transform-box:fill-box;transform-origin:50% 100%}
@keyframes tg-smoke{0%,100%{transform:translateY(0);opacity:.5}50%{transform:translateY(-6px);opacity:.75}}
@keyframes tg-scroll{0%{transform:translateX(0)}100%{transform:translateX(-120px)}}
@keyframes tg-poles{0%{transform:translateX(0);opacity:.45}100%{transform:translateX(-150px);opacity:.2}}
@keyframes tg-sway{0%,100%{transform:rotate(-1deg)}50%{transform:rotate(1deg)}}
.tg-home-stamp{position:absolute;pointer-events:none;right:18%;top:21%;z-index:5;color:#d99867;border:1px solid #d99867;border-radius:50%;width:38px;height:38px;display:flex;align-items:center;justify-content:center;font:800 8px/1 "Songti SC","SimSun",serif;transform:rotate(13deg);opacity:.75;animation:tg-stamp-in .5s ease-out both}
@keyframes tg-pulse{0%,100%{box-shadow:0 0 0 0 rgba(217,152,103,.25)}50%{box-shadow:0 0 0 8px rgba(217,152,103,0)}}
@keyframes tg-stamp-in{0%{transform:rotate(13deg) scale(1.8);opacity:0}100%{transform:rotate(13deg) scale(1);opacity:.75}}
.tg-hud{flex:0 0 auto;min-height:60px;display:flex;flex-wrap:wrap;align-items:center;gap:5px 8px;padding:8px 12px 9px;background:#fbf8ef;border-top:1px solid #e6e4d4}
.tg-speech{flex:1 1 250px;min-width:0;font:9px/1.35 "Songti SC","SimSun",serif;color:#66785e;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tg-speech-dot{display:inline-block;width:5px;height:5px;border-radius:50%;background:#a8c397;margin-right:5px;vertical-align:1px}
.tg-choice{display:flex;gap:4px;flex:0 0 auto}
.tg-choice-tag{border:1px solid #dfe4d2;background:#fffdf6;color:#8b9b84;border-radius:99px;padding:3px 7px;font-size:7px;cursor:pointer}
.tg-choice-tag.on{background:#e6f0dc;border-color:#b9cda8;color:#4f6849}
.tg-count{flex:0 0 auto;font-size:7px;color:#a0ab97;background:#f1f5e9;border:1px solid #dfe7d3;border-radius:99px;padding:3px 7px}
.tg-overlay{position:absolute;inset:0;z-index:40;background:rgba(70,80,60,.32);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;padding:7px}
.tg-sheet{position:relative;width:100%;max-height:calc(100% - 4px);overflow-y:auto;background:linear-gradient(180deg,#fffdf6,#f7f5e8);border:1px solid #d9dfcd;border-radius:14px;padding:10px 12px 12px;box-shadow:0 18px 44px rgba(70,80,60,.25);scrollbar-width:thin;scrollbar-color:#cbd7bf transparent}
.tg-sheet::-webkit-scrollbar{width:4px}.tg-sheet::-webkit-scrollbar-thumb{background:#cbd7bf;border-radius:9px}
.tg-close{position:absolute;right:6px;top:6px;z-index:2;width:20px;height:20px;border:1px solid #e1e3d4;background:#f8f7ef;color:#7c8a74;border-radius:50%;padding:0;line-height:17px;cursor:pointer}
.tg-sheet-title{display:flex;align-items:baseline;justify-content:space-between;gap:6px;margin:1px 20px 8px 1px}
.tg-sheet-title b{font:800 13px/1.2 "Songti SC","SimSun",serif;color:#56684f}
.tg-sheet-title small{font-size:6px;color:#a3ad9b}
.tg-tag{border:1px solid #d9dfcd;background:#fffdf6;color:#6f8366;border-radius:99px;padding:5px 9px;font-size:7px;cursor:pointer;white-space:nowrap}
.tg-tag.primary{background:#e6f0dc;border-color:#b9cda8;color:#4f6849;font-weight:800}
.tg-tag.done{background:#f2f0e4;color:#9d947c}
.tg-tag.wide{width:100%;margin-top:8px;padding:8px}
.tg-empty{color:#9aa792;font-size:8px;text-align:center;padding:12px}
.tg-world{position:relative;height:330px;margin-top:4px;background:radial-gradient(ellipse at 45% 40%,#f4f8ec,#e8f0de);border:1px dashed #d7dfc9;border-radius:12px;overflow:hidden}
.tg-blob{position:absolute;border:1px solid rgba(159,187,142,.45);background:rgba(220,235,207,.75);border-radius:46% 34% 42% 38%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;cursor:pointer;color:#698060;box-shadow:inset 0 0 12px rgba(255,255,255,.4)}
.tg-blob:hover{border-color:#8faf7e;background:#dcebd0}
.tg-blob b{font:800 8px/1 "Songti SC","SimSun",serif}.tg-blob small{font-size:6px;color:#9aa792}
.tg-world-home{position:absolute;left:12px;bottom:10px;border:1px solid #d99867;background:#fffdf6;color:#b37a4e;border-radius:99px;font-size:7px;padding:3px 7px}
.tg-map-back{position:absolute;left:2px;top:24px;border:0;background:none;color:#8b9b84;font-size:8px;cursor:pointer}
.tg-region{position:relative;height:330px;margin-top:20px;background:radial-gradient(ellipse at 50% 50%,#f4f8ec,#e8f0de);border:1px dashed #d7dfc9;border-radius:12px;overflow:hidden}
.tg-region-land{position:absolute;left:4%;top:8%;width:92%;height:84%;background:rgba(183,208,164,.35);border:1px solid rgba(159,187,142,.45);border-radius:48% 32% 44% 36% / 38% 44% 34% 48%;box-shadow:inset 0 0 30px rgba(255,255,255,.3)}
.tg-compass{position:absolute;right:9px;top:8px;width:24px;height:24px;border:1px solid #b9cda8;border-radius:50%;color:#8b9b84;font-size:7px;display:flex;align-items:center;justify-content:center;background:#fbf8ef}
.tg-compass:after{content:"";position:absolute;left:50%;top:2px;width:1px;height:7px;background:#d99867;transform:translateX(-50%) rotate(18deg)}
.tg-scale{position:absolute;left:9px;bottom:7px;color:#a3ad9b;font-size:8px;letter-spacing:2px}
.tg-pin{position:absolute;width:18%;min-height:30px;border:1px solid transparent;background:transparent;border-radius:7px;display:flex;flex-direction:column;align-items:flex-start;gap:2px;padding:3px 2px;cursor:pointer;text-align:left}
.tg-pin:hover{background:rgba(255,253,246,.65);border-color:#d7dfc9}
.tg-pin i{position:relative;width:7px;height:7px;border-radius:50%;background:#b9cda8;border:1px solid #fffdf6;box-shadow:0 0 0 1px #b9cda8}
.tg-pin.deep i{background:#d99867;box-shadow:0 0 0 1px #d99867}
.tg-pin span{font:7px/1.1 "Segoe UI","Microsoft YaHei",sans-serif;color:#6f8366;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
.tg-pin.locked{opacity:.38;cursor:not-allowed}.tg-pin.locked i{background:#b9b9a7;box-shadow:none}
.tg-pin.dest i{background:#8faf7e;box-shadow:0 0 0 3px rgba(143,175,126,.2)}
.tg-pin.via i{background:#e5b76f;box-shadow:0 0 0 3px rgba(229,183,111,.18)}
.tg-pin.picked{background:#fffdf6;border-color:#b9cda8}
.tg-map-route{display:flex;align-items:center;gap:3px;overflow-x:auto;margin:7px 0 5px;padding:5px 6px;background:#fffdf6;border:1px dashed #d7dfc9;border-radius:8px;color:#708269;font-size:8px;scrollbar-width:none}
.tg-map-route em{font-style:normal;color:#b6c3ac}.tg-map-route span.dest{color:#4f6849;background:#e6f0dc;border-radius:4px;padding:1px 4px}.tg-map-route small{margin-left:auto;color:#a3ad9b;font-size:6px}
.tg-map-via{display:flex;gap:4px;flex-wrap:wrap;margin-bottom:5px}.tg-map-via .tg-tag{padding:3px 6px;font-size:6px}
.tg-pin-card{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:6px 7px;background:#f7f5e8;border:1px solid #e5e1cf;border-radius:8px;margin:3px 0}
.tg-pin-card b{display:block;font-size:9px;color:#56684f}.tg-pin-card small{font-size:6px;color:#9aa792}.tg-pin-actions{display:flex;gap:4px}
.tg-map-foot{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-top:6px}.tg-map-foot span{font-size:7px;color:#9aa792}
.tg-bag-open{position:relative;background:linear-gradient(160deg,#b58a70,#9d735b);border:1px solid #8d6c56;border-radius:18px 18px 12px 12px;padding:14px 12px 12px;margin:4px 0 10px;box-shadow:inset 0 0 0 2px rgba(255,255,255,.12)}
.tg-bag-open:before{content:"";position:absolute;left:50%;top:-9px;width:48px;height:18px;margin-left:-24px;border:3px solid #8d6c56;border-bottom:0;border-radius:12px 12px 0 0}
.tg-bag-slots{display:flex;gap:7px;justify-content:center;position:relative;z-index:2}
.tg-bag-slot{width:84px;height:62px;border:1px dashed rgba(255,253,246,.6);background:rgba(255,253,246,.14);border-radius:9px;color:#fffdf6;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;cursor:pointer}
.tg-bag-slot.filled{background:rgba(255,253,246,.8);border-style:solid;color:#5f6d58}
.tg-bag-slot span{font-size:19px}.tg-bag-slot small{font-size:6px;color:inherit;opacity:.8}
.tg-plus{font-size:16px!important;opacity:.6}
.tg-bag-strap{position:absolute;left:24px;right:24px;bottom:6px;height:1px;background:rgba(255,253,246,.25)}
.tg-food{display:flex;flex-wrap:wrap;gap:5px;padding:1px 1px 3px}
.tg-food-item{width:47px;height:44px;border:1px solid #e2e3d3;background:#fffdf6;border-radius:8px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;cursor:pointer;color:#6f7d67}
.tg-food-item span{font-size:16px}.tg-food-item small{font-size:6px;color:#a3ad9b}.tg-food-item.on{background:#e6f0dc;border-color:#b9cda8}
.tg-city-photo{display:block;width:100%;height:100%;object-fit:cover}
.tg-album .spg-v2-photo-grid{grid-template-columns:repeat(3,minmax(0,1fr))}
.tg-album .spg-v2-photo-art{height:70px}.tg-album .spg-v2-photo-meta b{font-size:7px}
.tg-passport{font-size:8px}
.tg-attr-row{display:grid;grid-template-columns:1fr 1fr;gap:5px;margin-bottom:7px}
.tg-attr{border:1px solid #e4e2d1;background:#fffdf6;border-radius:8px;padding:6px}
.tg-attr b{display:block;font-size:8px;color:#5f7356}.tg-attr span{font-size:6px;color:#a3ad9b}.tg-attr i{display:flex;gap:2px;margin-top:4px}
.tg-attr em{width:9px;height:9px;border:1px solid #d7dfca;border-radius:50%;background:#f8f7ef}.tg-attr em.on{background:#dceccf;border-color:#b4cba4}
.tg-seal-grid{display:grid;grid-template-columns:repeat(20,1fr);gap:2px;padding:5px;background:#fffdf6;border:1px solid #e4e2d1;border-radius:7px;margin-bottom:7px}
.tg-seal-grid i{aspect-ratio:1;border:1px solid #e2e3d3;border-radius:2px;background:#f8f7ef}.tg-seal-grid i.on{background:#cfe2c0;border-color:#b4cba4}
.tg-mem{max-height:120px;overflow:auto}.tg-mem>div{padding:4px 0;border-bottom:1px dashed #e6e6d8}.tg-mem b{font-size:8px;color:#66785e}.tg-mem span{display:block;font-size:7px;color:#8b9b84}.tg-mem small{font-size:6px;color:#a3ad9b}
.tg-letter{font-size:8px;color:#66785e}.tg-letter-head{display:flex;justify-content:space-between;border-bottom:1px dashed #e5e4d3;padding-bottom:5px;margin-bottom:5px}.tg-letter-head b{font:800 13px/1.2 "Songti SC","SimSun",serif;color:#56684f}.tg-letter-head small{font-size:7px;color:#9aa792}.tg-letter-note{margin:7px 0 0;padding:6px;background:#f5f7ea;border-left:2px solid #b9cda8;font-size:7px;line-height:1.5;color:#7c8a74}
.tg-result .spg-v2-timeline{max-height:170px;overflow:auto;margin-bottom:6px}
.tg-result-photos{display:flex;gap:5px;overflow-x:auto;padding:2px 0 6px;scrollbar-width:none}.tg-result-photos .spg-v2-photo{flex:0 0 94px}.tg-result-photos .spg-v2-photo-art{height:58px}
.tg-postcard{display:block;width:100%;border:1px solid #e3dcc8;background:#fffdf7;border-radius:9px;padding:4px;text-align:left;cursor:pointer;margin:5px 0}
.tg-postcard-art{display:block;position:relative;height:78px;overflow:hidden;border-radius:5px;background:#eef4e6;contain:layout}.tg-postcard-art .spg-scene{position:absolute;top:0;left:0;width:100%;height:100%}
.tg-postcard b{display:block;font-size:9px;color:#5f6d58;padding:4px 2px 0}.tg-postcard small{display:block;font-size:6px;color:#a3ad9b;padding:1px 2px 2px}
.tg-postcard.read{opacity:.7}
.tg-result-actions{display:flex;gap:5px;margin-top:5px}.tg-result-actions .tg-tag{flex:1;text-align:center}
@media (prefers-reduced-motion: reduce){.tg-pig,.tg-cloud-a,.tg-cloud-b,.tg-road-line,.tg-birds,.tg-hot-envelope.on{animation:none}}
/* ── 空相册：三张空拍立得，别做成"报错页" ── */
.tg-album-empty{display:flex;flex-direction:column;align-items:center;gap:10px;padding:22px 16px 26px;border:1px dashed #dccfb0;border-radius:14px;background:linear-gradient(180deg,#fffdf6,#f7f2e4)}
.tg-album-empty b{font:800 15px/1.3 "Songti SC","SimSun",serif;color:#5a6a4f}
.tg-album-empty p{margin:0;font-size:11.5px;color:#9aa78f}
.tg-empty-row{display:flex;gap:12px;margin-bottom:2px}
.tg-empty-shot{position:relative;display:flex;align-items:flex-end;justify-content:center;width:86px;height:104px;background:#fffdf6;border:1px solid #e7dcc4;border-radius:3px;box-shadow:0 6px 14px rgba(90,70,35,.10);transform:rotate(-2deg)}
.tg-empty-shot:nth-child(2){transform:rotate(1.2deg)}
.tg-empty-shot:nth-child(3){transform:rotate(-.8deg)}
.tg-empty-shot::before{content:"";position:absolute;left:50%;top:-6px;transform:translateX(-50%) rotate(-1deg);width:40px;height:12px;background:rgba(232,214,176,.75);border-radius:1px}
.tg-empty-shot::after{content:"";position:absolute;inset:7px 7px 22px;border-radius:2px;background:repeating-linear-gradient(45deg,#eef2e6,#eef2e6 6px,#e6ecdb 6px,#e6ecdb 12px)}
.tg-empty-shot em{position:relative;z-index:1;margin-bottom:6px;font-style:normal;font-size:9px;color:#b3ab90;letter-spacing:.08em}
/* ── 旅途明信片：不写归期，只写"此刻" ── */
.tg-mid-stack{display:flex;flex-direction:column;gap:8px;width:100%;max-width:420px}
.tg-mid-stack .tg-mid-card{transform:none}
.tg-day-row{flex-wrap:wrap;gap:8px}
.tg-day-q{font-size:11.5px;color:#8b9b84}
.tg-mid{display:flex;flex-direction:column;gap:12px;align-items:center}
.tg-mid-card{width:100%;max-width:420px;background:#fffdf6;border:1px solid #ded0b0;border-radius:12px;padding:10px;box-shadow:0 8px 22px rgba(80,60,30,.14);transform:rotate(-.6deg)}
.tg-mid-art{width:100%;aspect-ratio:8/5;overflow:hidden;border-radius:8px;background:#eef4e6}
.tg-mid-art img{width:100%;height:100%;object-fit:cover;display:block}
.tg-mid-body{padding:8px 4px 2px}
.tg-mid-body b{display:block;font:800 15px/1.3 "Songti SC","SimSun",serif;color:#4f5f47}
.tg-mid-body small{display:block;margin-top:2px;font-size:10.5px;color:#9aa78f}
.tg-mid-body p{margin:8px 0 0;font-size:12.5px;line-height:1.65;color:#5d6b52}
.tg-mid-foot small{font-size:11px;color:#a5a08c}
.tg-mid-empty{display:flex;flex-direction:column;align-items:center;gap:4px;padding:28px 0;color:#8b9b84}
/* ── 旅行地图：真经纬度 + 洲级缩放 ── */
.tg-sheet-map{width:min(700px,100%)}
.tg-count.tg-self{background:#f6ead3;border-color:#dcc49a;color:#8a6a3c}
.tgm{display:flex;flex-direction:column;gap:10px}
.tgm-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.tgm-title{font:800 18px/1.2 "Songti SC","SimSun",serif;color:#4f5f47}
.tgm-chips{display:flex;gap:6px;flex-wrap:wrap;margin-left:auto}
.tgm-chip{border:1px solid #e0d2b3;background:#fffdf6;border-radius:999px;padding:4px 10px;font-size:11px;color:#6b7a5f;cursor:pointer;transition:background .14s,border-color .14s,transform .14s}
.tgm-chip:hover{background:#f4f8ec;transform:translateY(-1px)}
.tgm-chip.on{background:#e6f0dc;border-color:#b9cda8;color:#47603f;font-weight:700}
.tgm-stage{position:relative;width:100%;aspect-ratio:2/1;overflow:hidden;border-radius:14px;border:1px solid #d9c9a6;background:#dfe9e2;box-shadow:inset 0 0 26px rgba(90,80,50,.14)}
.tgm-inner{position:absolute;inset:0;transform-origin:0 0;transition:transform .42s cubic-bezier(.2,.8,.2,1)}
.tgm-img{position:absolute;inset:0;width:100%;height:100%;object-fit:fill;user-select:none;-webkit-user-drag:none}
.tgm-route{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.tgm-route-line{fill:none;stroke:#c9793f;stroke-width:.55;stroke-dasharray:2 1.6;stroke-linecap:round;opacity:.9}
/* 针脚：印刷地图风格的小圆点——细深色描边 + 实心，不用白圈（白圈会变成"气泡"） */
.tgm-cluster{position:absolute;width:17px;height:17px;margin:-8.5px 0 0 -8.5px;padding:0;border-radius:50%;border:1.2px solid #8a6132;background:rgba(255,250,238,.96);color:#7a5a35;font:700 9px/15px "Microsoft YaHei UI",sans-serif;text-align:center;cursor:pointer;box-shadow:0 1px 4px rgba(60,44,20,.3);transform:scale(var(--tgm-inv,1));transform-origin:center;transition:transform .14s}
.tgm-cluster:hover{border-color:#b8663a;box-shadow:0 2px 8px rgba(60,44,20,.35)}
.tgm-pin{position:absolute;width:7px;height:7px;margin:-3.5px 0 0 -3.5px;padding:0;border-radius:50%;border:1.1px solid #4e6a3a;background:#a6c885;box-shadow:0 1px 1.5px rgba(40,32,16,.28);cursor:pointer;transform:scale(var(--tgm-inv,1));transform-origin:center;transition:box-shadow .16s,background .16s}
.tgm-pin.deep{background:#d9843f;border-color:#8a4f33}
.tgm-pin.locked{background:#cfcfbe;border-color:#a8a894;opacity:.6}
.tgm-pin.stamp{background:#6f9350;border-color:#3c5628}
.tgm-pin.dest{background:#43702f;border-color:#2f4d21;box-shadow:0 0 0 3px rgba(67,112,47,.22),0 1px 1.5px rgba(40,32,16,.28)}
.tgm-pin.via{background:#e0ab5e;border-color:#8a6132;box-shadow:0 0 0 3px rgba(224,171,94,.22),0 1px 1.5px rgba(40,32,16,.28)}
.tgm-pin.sel{box-shadow:0 0 0 4px rgba(201,121,63,.3),0 0 0 1.4px #b8663a,0 1px 2px rgba(40,32,16,.3);z-index:3}
.tgm-pin:hover{box-shadow:0 0 0 3px rgba(255,255,255,.55),0 0 0 1.4px #4e6a3a;z-index:4}
.tgm-pin-name{position:absolute;left:50%;bottom:190%;transform:translateX(-50%);white-space:nowrap;background:rgba(255,253,246,.98);border:1px solid #dcc9a4;border-radius:999px;padding:2px 8px;font-size:11px;color:#4f5f47;box-shadow:0 3px 10px rgba(70,50,25,.2);pointer-events:none;z-index:5}
.tgm-legend{position:absolute;left:10px;bottom:8px;display:flex;align-items:center;gap:5px;padding:4px 8px;border-radius:999px;background:rgba(255,253,246,.9);border:1px solid #ddd0b2;font-size:10px;color:#6b7a5f;box-shadow:0 2px 8px rgba(70,50,25,.12)}
.tgm-dot{width:7px;height:7px;border-radius:50%;background:#a6c885;border:1.1px solid #4e6a3a;display:inline-block;margin-left:4px}
.tgm-dot.deep{background:#d9843f;border-color:#8a4f33}
.tgm-dot.stamp{background:#6f9350;border-color:#3c5628}
.tgm-dot.locked{background:#cfcfbe;border-color:#a8a894;opacity:.7}
.tgm-compass{position:absolute;right:10px;top:8px;width:26px;height:26px;border:1px solid #b9a982;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:10px;color:#8a7a55;background:rgba(255,253,246,.92)}
.tgm-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;min-height:46px}
.tgm-info b{display:block;font-size:15px;color:#4f5f47}
.tgm-info small{display:block;font-size:11px;color:#8b9b84;margin-top:2px}
.tgm-actions{display:flex;gap:8px;flex-wrap:wrap}
/* ── 旅行面板 R9：可交互提示 + 纸面排版（只在 .spg-tg 内生效） ── */
/* 热区不可见：可见的是画在物件上的高亮（81f tgDrawGlow）。这里只放大命中范围。 */
.tg-hots .tg-hot{margin:0;padding:0;border:0;background:transparent;border-radius:0;display:block;pointer-events:none;cursor:inherit;transform:translate(-50%,-50%)}
.tg-hot:focus-visible{background:transparent;border:0;box-shadow:none;transform:none;outline:1px dashed rgba(255,244,208,.85);outline-offset:2px}
.tg-hot:focus-visible{outline:1px dashed rgba(255,244,208,.8);outline-offset:2px}
.tg-hot-tag{left:50%;right:auto;top:auto;bottom:100%;transform:translate(-50%,0);white-space:nowrap;background:rgba(255,253,246,.97);border:1px solid #dcc9a4;border-radius:999px;color:#5a6a4f;font-size:12px;padding:5px 12px;box-shadow:0 8px 22px rgba(70,50,25,.24);opacity:0;transition:opacity .16s ease,transform .16s ease;pointer-events:none}
.tg-hot.on .tg-hot-tag,.tg-hot:focus-visible .tg-hot-tag{opacity:1;transform:translate(-50%,-6px)}
.spg-tg{--tg-ink:#5f6f53;--tg-paper:#fffdf7;--tg-line:#e3d3b2;--tg-accent:#c9793f}
.tg-hud{flex:0 0 auto;display:flex;flex-direction:column;gap:6px;padding:10px 14px 12px;background:linear-gradient(180deg,#fdf8ec,#f6efdd);border-top:1px solid #e6d8bd}
.tg-line{display:flex;align-items:center;gap:10px;min-height:22px}
.tg-speech{flex:1 1 auto;min-width:0;font:12.5px/1.4 "Songti SC","SimSun",serif;color:var(--tg-ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tg-tools{display:flex;gap:6px;flex-wrap:wrap;flex:1 1 auto}
.tg-tool{border:1px solid #e0d2b3;background:var(--tg-paper);border-radius:999px;padding:5px 11px;font-size:11px;color:#6b7a5f;cursor:pointer;transition:transform .14s,background .14s,border-color .14s}
.tg-tool:hover{background:#f2f7e8;border-color:#bfd3a8;transform:translateY(-1px)}
.tg-tool:active{transform:translateY(0) scale(.97)}
.tg-count{flex:0 0 auto;font-size:11px;color:#8b9b7f;background:#f1f5e9;border:1px solid #dfe7d3;border-radius:999px;padding:3px 10px}
.tg-choice{gap:6px}.tg-choice-tag{font-size:11px;padding:5px 11px}







.tg-hot:hover .tg-hot-tag,.tg-hot:focus-visible .tg-hot-tag{opacity:1}

.tg-top{flex:0 0 34px;font-size:11px;letter-spacing:.06em;padding:0 14px}
.tg-seal{width:20px;height:20px;font-size:10px;border-radius:4px}
.tg-overlay{background:rgba(52,44,32,.44);backdrop-filter:blur(7px);padding:22px;animation:tg-fade-in .18s ease-out}
.tg-sheet{width:min(580px,100%);max-height:calc(100% - 6px);padding:20px 22px 22px;border-radius:20px;background:linear-gradient(180deg,#fffdf7,#fbf5e6);border:1px solid var(--tg-line);box-shadow:0 26px 64px rgba(60,44,24,.34),inset 0 0 0 1px rgba(255,255,255,.65);animation:tg-sheet-in .26s cubic-bezier(.2,.9,.3,1.08)}
@keyframes tg-sheet-in{0%{opacity:0;transform:translateY(16px) scale(.965)}100%{opacity:1;transform:none}}
@keyframes tg-fade-in{0%{opacity:0}100%{opacity:1}}
.tg-sheet-title{margin:2px 30px 14px 2px;align-items:flex-end}
.tg-sheet-title b{font:800 20px/1.2 "Songti SC","SimSun",serif;color:#4f5f47}
.tg-sheet-title small{font-size:11px;color:#a09a86}
.tg-close{width:30px;height:30px;font-size:17px;line-height:26px;right:10px;top:10px;border-color:#e6dcc6;background:#faf6ea}
.tg-close:hover{background:#f1ead9;color:#5f6f53}
.tg-sheet .tg-tag{font-size:11.5px;padding:7px 13px;border-radius:999px}
.tg-sheet .tg-tag.primary{padding:7px 15px}
.tg-sheet .tg-tag.wide{padding:11px}
.tg-sheet .tg-empty{font-size:12px;padding:22px}
.tg-sheet .tg-food{display:grid;grid-template-columns:repeat(auto-fill,minmax(76px,1fr));gap:8px}
.tg-sheet .tg-food-item{width:auto;height:64px;border-radius:10px}
.tg-sheet .tg-food-item span{font-size:22px}.tg-sheet .tg-food-item small{font-size:9px}
.tg-sheet .tg-bag-open{padding:18px 16px 16px}
.tg-sheet .tg-bag-slot{width:112px;height:82px;border-radius:12px}
.tg-sheet .tg-bag-slot span{font-size:26px}.tg-sheet .tg-bag-slot small{font-size:9px}
.tg-sheet .tg-world,.tg-sheet .tg-region{height:320px;border-radius:14px}
.tg-sheet .tg-blob b{font-size:11px}.tg-sheet .tg-blob small{font-size:9px}
.tg-sheet .tg-world-home{font-size:10px;padding:4px 10px}
.tg-sheet .tg-map-back{font-size:11px;top:26px}
.tg-sheet .tg-pin{width:17%;min-height:38px}.tg-sheet .tg-pin i{width:9px;height:9px}
.tg-sheet .tg-pin span{font-size:10px}
.tg-sheet .tg-map-route{font-size:11px;padding:8px 10px}
.tg-sheet .tg-map-via .tg-tag{padding:4px 9px;font-size:10px}
.tg-sheet .tg-pin-card{padding:10px 12px;border-radius:10px}
.tg-sheet .tg-pin-card b{font-size:13px}.tg-sheet .tg-pin-card small{font-size:10px}
.tg-sheet .tg-map-foot span{font-size:10px}
.tg-sheet .tg-compass{width:30px;height:30px;font-size:9px}
.tg-sheet .tg-scale{font-size:10px}
.tg-sheet .tg-letter{font-size:12.5px;line-height:1.65}
.tg-sheet .tg-letter-head b{font-size:18px}.tg-sheet .tg-letter-head small{font-size:11px}
.tg-sheet .tg-letter-note{font-size:11.5px;padding:10px 12px;border-left-width:3px}
.tg-sheet .tg-attr-row{gap:10px}.tg-sheet .tg-attr{padding:10px;border-radius:10px}
.tg-sheet .tg-attr b{font-size:12px}.tg-sheet .tg-attr span{font-size:10px}.tg-sheet .tg-attr em{width:13px;height:13px}
.tg-sheet .tg-seal-grid{grid-template-columns:repeat(20,1fr);gap:3px;padding:10px;border-radius:12px;background:#fdfaf1}
.tg-sheet .tg-seal-grid i{aspect-ratio:1;border:1px dashed #e6dcc6;border-radius:4px;background:#fbf7ec;position:relative}
.tg-sheet .tg-seal-grid i.on{border:1px solid #a9c48e;background:radial-gradient(circle at 50% 45%,#dceccb 0 46%,#cbe0b6 47% 100%)}
.tg-sheet .tg-seal-grid i.on:after{content:"";position:absolute;inset:28%;border:1.4px solid rgba(79,104,73,.55);border-radius:50%}
.tg-sheet .tg-mem{max-height:200px;padding-right:2px}.tg-sheet .tg-mem>div{padding:10px 2px;border-bottom:1px dashed #ece3cf}.tg-sheet .tg-mem b{font-size:12.5px}.tg-sheet .tg-mem span{font-size:11px}.tg-sheet .tg-mem small{font-size:10px}
.tg-sheet .tg-result .spg-v2-timeline{max-height:220px}
.tg-sheet .tg-postcard-art{height:96px}
.tg-sheet .tg-postcard b{font-size:14px}.tg-sheet .tg-postcard small{font-size:11px}
.tg-sheet .tg-result-photos .spg-v2-photo{flex:0 0 128px}.tg-sheet .tg-result-photos .spg-v2-photo-art{height:84px}
.tg-sheet .tg-album .spg-v2-photo-grid{grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
.tg-sheet .tg-album .spg-v2-photo-art{height:104px}
.tg-sheet .tg-album .spg-v2-photo-meta b{font-size:11px}
.tg-sheet .tg-album .spg-v2-photo-meta small{font-size:9px}
.spg-v2-photo-mask{position:fixed;inset:0;z-index:2147483002;background:rgba(70,80,60,.38);backdrop-filter:blur(3px);display:flex;align-items:center;justify-content:center}
.spg-v2-photo-view{position:relative;width:300px;background:#fffdf7;border:1px solid #e0dcc9;border-radius:14px;padding:8px;box-shadow:0 18px 50px rgba(60,70,50,.28)}
.spg-v2-photo-close{position:absolute;right:7px;top:6px;z-index:2;border:1px solid #e1e3d4;background:#f8f7ef;color:#7c8a74;border-radius:50%;width:19px;height:19px;line-height:15px;padding:0;cursor:pointer}
.spg-v2-photo-view-art{position:relative;height:190px;overflow:hidden;border-radius:9px;background:#eef4e6;contain:layout}
.spg-v2-photo-view-art .spg-scene{position:absolute;top:0;left:0;width:100%;height:100%;right:auto;bottom:auto}
.spg-v2-photo-view-art .spg-scene svg{display:block;width:100%;height:100%}
.spg-v2-photo-view-info{padding:8px 4px 2px;display:flex;flex-direction:column;gap:2px}
.spg-v2-photo-view-info b{font:800 12px/1.3 "Songti SC","SimSun",serif;color:#56684f}
.spg-v2-photo-view-info small{font-size:7px;color:#a0ab97}
.spg-v2-photo-view-info p{margin:4px 0 0;font-size:8px;line-height:1.5;color:#7c8a74}
.spg-v2-route-line{display:flex;align-items:center;gap:5px;min-width:0}
.spg-v2-route-line>span{font-size:7px;color:#9aa792;white-space:nowrap}
.spg-v2-route-line .spg-v2-route{flex:1;min-width:0;border-style:solid;background:#f8f7ef}
.spg-v2-route-line .spg-v2-route-distance{display:none}
.spg-v2-routebox{background:#fffdf6;border:1px solid #e3e3d2;border-radius:10px;padding:7px}
.spg-v2-routebox-top{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:5px}
.spg-v2-routebox-top b{font-size:8px;color:#6d7e64}
.spg-v2-weather{font-size:7px;color:#8b9b84;background:#f1f5e9;border:1px solid #dfe7d3;border-radius:99px;padding:2px 6px}
.spg-v2-stamina{margin-top:6px;display:flex;align-items:center;gap:6px}
.spg-v2-stamina span{font-size:6px;color:#9aa792;white-space:nowrap}
.spg-v2-stamina i{flex:1;height:5px;border-radius:99px;background:#edf0e4;overflow:hidden}
.spg-v2-stamina i b{display:block;height:100%;border-radius:99px;background:linear-gradient(90deg,#b9cda8,#9fbb8e)}
.spg-v2-journal{background:#f5f7ea;border-left:2px solid #b9cda8;border-radius:0 7px 7px 0;padding:6px 7px;color:#74836b;font-size:8px;line-height:1.55;margin-top:6px}
.spg-v2-result-head{display:flex;align-items:baseline;justify-content:space-between;gap:6px;margin:1px 0 4px}
.spg-v2-result-head b{font:800 14px/1.2 "Songti SC","SimSun",serif;color:#56684f}
.spg-v2-result-head small{font-size:7px;color:#a0ab97}
.spg-v2-photo-strip{display:flex;gap:5px;overflow-x:auto;padding:3px 1px 4px;scrollbar-width:none}
.spg-v2-photo-strip::-webkit-scrollbar{display:none}
.spg-v2-photo-strip .spg-v2-photo{flex:0 0 112px}
.spg-v2-photo-strip .spg-v2-photo-art{height:62px}
.spg-v2-photo-strip .spg-v2-photo-meta b{font-size:7px}
.spg-v2-photo-strip .spg-v2-photo-meta small{font-size:6px}
.spg-v2-album-head{display:flex;align-items:baseline;justify-content:space-between;gap:6px;margin-bottom:5px}
.spg-v2-album-head b{font:800 13px/1.2 "Songti SC","SimSun",serif;color:#56684f}
.spg-v2-album-head small{font-size:7px;color:#a0ab97}
.spg-v2-album-note{font-size:7px;color:#9aa792;margin:0 0 5px;line-height:1.5}
.spg-v2-foot{flex:0 0 auto;display:flex;gap:6px;padding:8px 12px 10px;background:#faf9f1;border-top:1px solid #e4e6d7;box-shadow:0 -4px 10px rgba(110,120,90,.04)}
.spg-v2-foot .spg-tr-primary,.spg-v2-foot .spg-tr-second{flex:1;padding:9px 6px}
.spg-v2-foot .spg-tr-second{flex:0 0 96px}
.spg-v2-foot-note{flex:1;text-align:center;color:#9aa792;font-size:8px;padding:9px 0}
.spg-v2-ticket{position:relative;background:#fffdf6;border:1px dashed #d6ddc8;border-radius:8px;padding:7px 9px 6px;margin:1px 0}
.spg-v2-ticket:before,.spg-v2-ticket:after{content:"";position:absolute;top:50%;width:8px;height:14px;margin-top:-7px;border-radius:50%;background:#faf9f1}
.spg-v2-ticket:before{left:-5px;border-right:1px dashed #d6ddc8}
.spg-v2-ticket:after{right:-5px;border-left:1px dashed #d6ddc8}
.spg-v2-ticket-top{display:flex;justify-content:space-between;gap:6px;color:#a3ad9b;font-size:6px;letter-spacing:.16em}
.spg-v2-ticket-top small{color:#b0b8a6;font-size:6px;letter-spacing:.04em}
.spg-v2-ticket-route{display:flex;align-items:center;gap:2px;overflow-x:auto;padding:6px 0 5px;scrollbar-width:none}
.spg-v2-ticket-route::-webkit-scrollbar{display:none}
.spg-v2-ticket-stop{display:flex;align-items:center;gap:3px;flex:0 0 auto}
.spg-v2-ticket-stop i{width:5px;height:5px;border-radius:50%;background:#b9cda8;border:1px solid #fffdf6;box-shadow:0 0 0 1px #b9cda8}
.spg-v2-ticket-stop b{font-size:8px;color:#6d7e64;font-weight:700}
.spg-v2-ticket-stop.home b{color:#9aa792;font-weight:500}
.spg-v2-ticket-stop.dest b{color:#4f6849;background:#e7f1dd;border-radius:4px;padding:1px 4px}
.spg-v2-ticket-stop+.spg-v2-ticket-stop:before{content:"›";color:#b6c3ac;font-size:9px;margin-right:1px}
.spg-v2-ticket-foot{display:flex;justify-content:space-between;gap:6px;border-top:1px dashed #e5e4d3;padding-top:4px;color:#a3ad9b;font-size:6px}


`;


    /** 注入面板皮肤（页面只注入一次） */
    function ensurePanelCss() {
      try {
        if (document.getElementById('sharkpig-games-css')) return;
        const el = document.createElement('style');
        el.id = 'sharkpig-games-css';
        el.textContent = PANEL_CSS;
        document.head.appendChild(el);
      } catch {
        /* ignore */
      }
    }
