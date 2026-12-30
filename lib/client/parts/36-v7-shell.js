    /* ═══════════════════════════════════════════════════════════════════════════
     * V7 · 壳层（lead）：旅行世界打开时让页面桌宠退场。
     * 进入 TravelWorld 后，主页面的画布通过同一属性隐藏并停止绘制。关掉面板后按当前相位续播。
     * （旧 dsh-pet-root 由 86 的 spg-runtime-hidden 样式一直隐藏；这里补的是新运行时根。）
     * ═══════════════════════════════════════════════════════════════════════════ */
    PANEL_CSS += `
html[data-spg-travel-open] [data-spg-runtime-root]{display:none!important;visibility:hidden!important;pointer-events:none!important;}
.spg.spg-travelpanel{padding:0;box-sizing:content-box;border-radius:15px}
.spg.spg-travelpanel .spg-head{flex:none;box-sizing:border-box;height:44px;padding:0 13px;clip-path:none;margin:0;box-shadow:none}
.spg.spg-travelpanel .spg-title{text-shadow:none;letter-spacing:.08em}
.spg-travelpanel .tw-stage-wrap .v5w{border-radius:0;box-shadow:none}
.spg-travelpanel:has(.v5w[data-v5-daypart="night"]){border-color:#514956;background:#2a3044}
.spg-travelpanel:has(.v5w[data-v5-daypart="night"]) .spg-head{background:linear-gradient(100deg,#293249,#35374a);border-color:#605466}
.spg-travelpanel:has(.v5w[data-v5-daypart="night"]) .spg-title{color:#ffe5b8}
.spg-travelpanel:has(.v5w[data-v5-daypart="night"]) :is(.spg-dot,.spg-headright button:not(.on),.tw-sound:not(.tw-on)){
  color:#ffe3b0;background:#414355;border-color:#716371;box-shadow:inset 0 0 0 1px #ffedd017}
.spg-travelpanel:has(.v5w[data-v5-daypart="night"]) .spg-headright button:hover{background:#5a5261}
.spg-travelpanel:has(.v5w[data-v5-daypart="night"]) .spg-headright button:not(.on) svg{fill:#ffe9c3}
.spg-travelpanel:has(.v5w[data-v5-daypart="night"]) .spg-headright button.on{background:#ffd292;border-color:#ffecc9}
.spg-travelpanel:has(.v5w[data-v5-daypart="night"]) .tw-wallet{background:#212836dd;border-color:#ffe6aa61}
.spg-travelpanel:has(.v5w[data-v5-daypart="night"]) .tw-wallet :is(i,b){color:#fff0ca}
.spg-travelpanel .tw-wallet i{font-size:11px}
.spg-travelpanel .tw-wallet b{font-size:13px}
.spg-travelpanel .tw-wallet{display:flex;gap:6px;align-items:center}
.spg-travelpanel:has(.v5w[data-v5-daypart="night"]) .tw-root{background:#292d40}
`;
