    /* ═══════════════ V5.2 · 日记本 overlay + 食堂寄便当 ═══════════════
     * 只服务 89a-travel-diary.js（TwDiaryBook / CanteenBento）；复用 30/32 的 spg-diary-* 基础纸面样式。
     * 全部追加在 PANEL_CSS（30-css.js 之后、40 之前）。
     */
    PANEL_CSS += `
/* ─────────── V5 家的日记本（床边本子，不是书桌的明信片册） ─────────── */
.tw-diary-veil{background:radial-gradient(ellipse at 50% 42%,rgba(62,50,32,.38),rgba(42,32,20,.7))}
.tw-diary-book{position:relative;width:min(560px,100%);height:min(560px,calc(100vh - 32px));max-height:calc(100vh - 32px);display:flex;flex-direction:column;gap:6px;padding:11px 12px 12px;border-radius:14px;
  background:linear-gradient(180deg,#fffaf0,#f3e7cf);border:1px solid rgba(176,146,102,.66);box-shadow:0 24px 60px rgba(35,24,12,.48),inset 0 0 0 1px rgba(255,255,255,.55);
  animation:tw-pop .3s cubic-bezier(.2,.9,.3,1.06) both}
.tw-diary-book:before{content:"";position:absolute;inset:5px;border-radius:10px;border:1px dashed rgba(176,146,102,.35);pointer-events:none}
.tw-diary-x{position:absolute;right:9px;top:9px;z-index:6;width:28px;height:28px;border:0;border-radius:50%;background:rgba(255,253,246,.92);color:#7a654b;font:700 19px/26px "Microsoft YaHei UI",sans-serif;cursor:pointer;box-shadow:0 1px 0 rgba(120,85,55,.24),0 2px 6px rgba(70,50,25,.14)}
.tw-diary-x:hover{background:#fff3dd;color:#5f4b34}
.tw-diary-head{position:relative;flex:0 0 auto;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:2px 32px 3px 4px}
.tw-diary-titles{display:flex;flex-direction:column;gap:1px;min-width:0}
.tw-diary-title{font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC",serif;font-size:21px;line-height:1.15;color:#4f3a24;letter-spacing:.02em}
.tw-diary-sub{font-size:9.5px;line-height:1.35;font-weight:600;color:#9a8466;letter-spacing:.02em}
.tw-diary-seal{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:38px;height:38px;border-radius:50%;border:2px dashed rgba(176,72,50,.55);color:rgba(160,70,48,.78);font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:10px;letter-spacing:.1em;transform:rotate(7deg);background:rgba(255,246,230,.55)}
.tw-diary-sheet{position:relative;flex:1 1 auto;min-height:0;display:flex;flex-direction:column;overflow:hidden}
.tw-diary-sheet .spg-diary-page{position:relative;top:auto;left:auto;right:auto;bottom:auto;flex:1 1 auto;min-height:0;height:100%;width:100%;padding:0;display:flex;flex-direction:column;gap:4px}
.tw-diary-sheet .spg-diary-top{flex:0 0 auto;display:flex;flex-direction:row;align-items:center;justify-content:space-between;gap:8px;width:100%;padding:0 3px 3px;color:#6b5a40}
.tw-diary-sheet .spg-diary-paper{flex:1 1 auto;min-height:0;border-radius:6px;box-shadow:0 2px 6px rgba(80,55,25,.16),inset 0 1px 0 #fff,inset 0 0 20px rgba(150,110,60,.08);padding:10px 26px 36px}
.tw-diary-sheet .spg-diary-kicker{display:inline-flex;align-items:center;font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:15px;font-weight:700;letter-spacing:.04em;color:#5c4a32;text-shadow:none;white-space:nowrap}
.tw-diary-sheet .spg-diary-meta{display:inline-flex;align-items:center;justify-content:flex-end;flex-wrap:wrap;gap:3px 6px;min-width:0;font-size:9px;font-weight:700;color:#8a7659}
.tw-diary-sheet .spg-diary-blanknote{flex:0 0 auto;margin-top:5px;text-align:center;font-size:9.5px;color:#a08a6b}
.tw-diary-sheet .spg-diary-arrow{bottom:5px;width:26px;height:24px;font-size:16px;border-radius:5px;background:rgba(255,250,238,.6)}
.tw-diary-sheet .spg-diary-body{font-size:13.5px;line-height:1.95}
.tw-diary-sheet .spg-diary-sign{position:absolute;left:50%;bottom:10px;transform:translateX(-50%) rotate(-2deg);z-index:2;padding:2px 9px;border-radius:8px;
  border:1.5px dashed rgba(190,145,85,.62);background:#fff3d8;color:#8a5a2a;font-size:9.5px;font-weight:800;letter-spacing:.06em;line-height:1.5;white-space:nowrap;pointer-events:none;
  box-shadow:0 1px 0 rgba(80,55,25,.12)}

/* ─────────── 食堂 · away 寄便当（独立 340 面板内的物件层；不 portal） ─────────── */
.spg-tiffin-away{position:absolute;left:10px;right:10px;top:102px;z-index:25;display:flex;align-items:center;justify-content:space-between;gap:6px;padding:5px 7px 5px 10px;border-radius:9px;
  background:linear-gradient(180deg,rgba(255,250,236,.97),rgba(246,232,203,.97));border:1px solid rgba(176,146,102,.62);box-shadow:0 3px 10px rgba(50,35,15,.2)}
.spg-tiffin-away-t{font-size:10px;line-height:1.35;font-weight:700;color:#5c4629;letter-spacing:.01em}
.spg-tiffin-open{flex:0 0 auto;border:1px solid rgba(160,115,65,.64);border-radius:999px;background:linear-gradient(180deg,#fff4d8,#efd49a);color:#5c3f20;padding:3px 10px;font-size:10px;font-weight:700;cursor:pointer;box-shadow:0 1px 0 rgba(255,255,255,.6),0 2px 4px rgba(70,50,25,.14);white-space:nowrap}
.spg-tiffin-open:hover{background:linear-gradient(180deg,#fff8e4,#f5dcaa)}
.spg-tiffin-receipt{position:absolute;left:12px;right:12px;top:210px;bottom:auto;z-index:21;pointer-events:none;display:flex;align-items:center;gap:5px;flex-wrap:wrap;padding:3px 9px;border-radius:4px;
  background:linear-gradient(180deg,#fffdf6,#fbf3de);border:1px dashed rgba(170,130,80,.62);box-shadow:0 2px 5px rgba(70,50,25,.14);transform:rotate(-.5deg);font-size:9px;line-height:1.45;color:#77603f}
.spg-tiffin-receipt-t{flex:0 0 auto;font-size:8.5px;font-weight:800;color:#8a5a2a;letter-spacing:.04em;border-right:1px solid rgba(170,130,80,.38);padding-right:6px}
.spg-tiffin-receipt-main{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.spg-tiffin-receipt-in{position:relative;left:auto;right:auto;bottom:auto;margin-top:2px;transform:rotate(-.3deg);z-index:1}

.spg-tiffin-veil{position:fixed;inset:0;z-index:2147483450;display:flex;align-items:center;justify-content:center;padding:12px;overflow-y:auto;overscroll-behavior:contain;
  background:radial-gradient(ellipse at 50% 40%,rgba(58,45,28,.35),rgba(40,30,18,.66));backdrop-filter:blur(3px);
  font-family:"Microsoft YaHei UI","Segoe UI",sans-serif;color:#4f3d29;user-select:none;-webkit-user-select:none;animation:tw-veil-in .2s ease-out both}
.spg-tiffin-veil *{box-sizing:border-box}
.spg-tiffin{position:relative;width:min(520px,100%);max-height:calc(100vh - 24px);overflow-y:auto;overscroll-behavior:contain;display:flex;flex-direction:column;gap:6px;padding:11px 13px 11px;border-radius:14px;
  background:linear-gradient(180deg,#fffcf5,#f4e8d1);border:1px solid rgba(176,146,102,.66);box-shadow:0 24px 60px rgba(35,24,12,.5),inset 0 0 0 1px rgba(255,255,255,.55);
  animation:tw-pop .3s cubic-bezier(.2,.9,.3,1.06) both}
.spg-tiffin-x{position:absolute;right:8px;top:8px;z-index:6;width:26px;height:26px;border:0;border-radius:50%;background:rgba(255,253,246,.92);color:#7a654b;font:700 18px/24px "Microsoft YaHei UI",sans-serif;cursor:pointer;box-shadow:0 1px 0 rgba(120,85,55,.24),0 2px 6px rgba(70,50,25,.14)}
.spg-tiffin-x:hover{background:#fff3dd;color:#5f4b34}
.spg-tiffin-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:1px 28px 2px 2px}
.spg-tiffin-titles{display:flex;flex-direction:column;gap:1px;min-width:0}
.spg-tiffin-title{font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC",serif;font-size:19px;line-height:1.15;color:#4f3a24}
.spg-tiffin-sub{font-size:8.5px;line-height:1.4;font-weight:600;color:#9a8466}
.spg-tiffin-stamp{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:36px;height:36px;border-radius:50%;border:2px dashed rgba(176,72,50,.52);color:rgba(160,70,48,.76);font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:9px;letter-spacing:.08em;transform:rotate(-7deg);background:rgba(255,246,230,.55)}

.spg-tiffin-slots{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
.spg-tiffin-slot{position:relative;min-height:58px;display:flex;align-items:center;justify-content:center;gap:5px;padding:5px 7px;border-radius:8px;background:linear-gradient(180deg,#fffdf7,#f7eedc);border:1px dashed rgba(176,146,102,.58);box-shadow:inset 0 1px 0 rgba(255,255,255,.7)}
.spg-tiffin-slot.spg-tiffin-slot-filled{border-style:solid;border-color:rgba(166,124,74,.66);background:linear-gradient(180deg,#fffdf7,#f8efdb);box-shadow:0 2px 6px rgba(70,50,25,.12),inset 0 1px 0 rgba(255,255,255,.7)}
.spg-tiffin-slot-art{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px}
.spg-tiffin-slot-art img{width:30px;height:30px;object-fit:contain;display:block}
.spg-tiffin-slot-name{min-width:0;font-size:10px;line-height:1.3;font-weight:700;color:#4f3b25;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.spg-tiffin-slot-empty{font-size:9.5px;color:#b0a084;letter-spacing:.08em;font-family:"Kaiti SC","KaiTi","STKaiti",serif}
.spg-tiffin-slot-x{position:absolute;right:2px;top:0;width:18px;height:18px;border:0;border-radius:50%;background:rgba(255,253,246,.9);color:#9a7b55;font:700 13px/16px "Microsoft YaHei UI",sans-serif;cursor:pointer;padding:0}
.spg-tiffin-slot-x:hover{background:#fff0d6;color:#6b4a28}
.spg-tiffin-emoji{font-size:22px;line-height:1}
.spg-tiffin-food-art .spg-tiffin-emoji{font-size:20px}

.spg-tiffin-totals{display:flex;align-items:center;gap:5px;flex-wrap:wrap;padding:1px 2px;font-size:10.5px;font-weight:700;color:#6b4e2c}
.spg-tiffin-dot{color:#b9a47f}
.spg-tiffin-total-hint{margin-left:auto;font-size:8.5px;font-weight:600;color:#a08a6b}
.spg-tiffin-sent{font-size:9.5px;line-height:1.5;color:#5a6f45;background:#f1f6e8;border:1px solid rgba(120,150,90,.38);border-radius:7px;padding:4px 8px}
.spg-tiffin-note{font-size:9.5px;line-height:1.5;color:#9a5436;background:#fff4e5;border:1px solid rgba(200,140,90,.36);border-radius:7px;padding:4px 8px}
.spg-tiffin-send{align-self:center;min-width:168px;border:1px solid #a9763c;border-radius:9px;background:linear-gradient(180deg,#ffe7ad,#edc372);color:#5a3a19;padding:6px 18px;font-size:11.5px;font-weight:800;letter-spacing:.02em;cursor:pointer;box-shadow:0 2px 0 rgba(140,95,40,.28),0 4px 8px rgba(70,50,25,.14)}
.spg-tiffin-send:hover:not(:disabled){background:linear-gradient(180deg,#fff0c2,#f3ce84)}
.spg-tiffin-send:disabled{opacity:.5;cursor:not-allowed;box-shadow:none}
.spg-tiffin-stock-head{display:flex;align-items:baseline;justify-content:space-between;gap:6px;font-size:9.5px;font-weight:700;color:#8a6a45;padding:0 2px}
.spg-tiffin-stock-head small{font-size:8px;font-weight:600;color:#a89472}
.spg-tiffin-stock{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:5px}
.spg-tiffin-food{display:flex;align-items:center;gap:4px;min-width:0;min-height:44px;padding:3px 5px;border:1px solid rgba(176,146,102,.5);border-radius:7px;background:linear-gradient(180deg,#fffdf8,#faf1df);color:#5a472f;text-align:left;cursor:pointer;box-shadow:0 1px 3px rgba(70,50,25,.08);transition:transform .12s,box-shadow .12s,border-color .12s}
.spg-tiffin-food:hover:not(:disabled){transform:translateY(-1px);box-shadow:0 3px 7px rgba(70,50,25,.14);border-color:rgba(186,140,82,.75)}
.spg-tiffin-food.spg-tiffin-food-off{opacity:.45;cursor:not-allowed}
.spg-tiffin-food:disabled{cursor:not-allowed}
.spg-tiffin-food-art{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px}
.spg-tiffin-food-art img{width:26px;height:26px;object-fit:contain;display:block}
.spg-tiffin-food-info{display:flex;flex-direction:column;gap:0;min-width:0;line-height:1.25}
.spg-tiffin-food-info b{font-size:9px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.spg-tiffin-food-info small{font-size:7px;font-weight:600;color:#9a8569;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.spg-tiffin-empty{font-size:9.5px;line-height:1.6;color:#9a8466;text-align:center;padding:8px 6px;border:1px dashed rgba(176,146,102,.42);border-radius:8px;background:rgba(255,252,244,.5)}

@media (max-height: 560px){
  .tw-diary-book{height:calc(100vh - 22px);max-height:calc(100vh - 22px);padding:8px 10px 9px;gap:4px}
  .tw-diary-title{font-size:17px}
  .tw-diary-sub{font-size:8.5px}
  .tw-diary-seal{width:32px;height:32px;font-size:9px}
  .tw-diary-sheet .spg-diary-paper{padding:7px 20px 30px}
  .tw-diary-sheet .spg-diary-sign{bottom:6px;font-size:8.5px;padding:1px 7px}
  .tw-diary-sheet .spg-diary-kicker{font-size:13.5px}
  .tw-diary-sheet .spg-diary-body{font-size:12.5px;line-height:1.8}
  .tw-diary-sheet .spg-diary-arrow{width:23px;height:21px;font-size:14px;bottom:3px}
  .spg-tiffin{max-height:calc(100vh - 18px);padding:8px 10px 8px;gap:4px}
  .spg-tiffin-title{font-size:16px}
  .spg-tiffin-sub{font-size:8px}
  .spg-tiffin-stamp{width:30px;height:30px;font-size:8px}
  .spg-tiffin-slot{min-height:48px;padding:3px 5px}
  .spg-tiffin-slot-art,.spg-tiffin-slot-art img{width:25px;height:25px}
  .spg-tiffin-slot-name{font-size:9px}
  .spg-tiffin-totals{font-size:9.5px;padding:0 2px}
  .spg-tiffin-send{padding:4px 15px;font-size:10.5px;min-width:148px}
  .spg-tiffin-stock{grid-template-columns:repeat(4,minmax(0,1fr));gap:4px}
  .spg-tiffin-food{min-height:38px;padding:2px 4px;gap:3px}
  .spg-tiffin-food-art,.spg-tiffin-food-art img{width:22px;height:22px}
  .spg-tiffin-food-info b{font-size:8.5px}
  .spg-tiffin-food-info small{font-size:6.5px}
  .spg-tiffin-away{top:96px}
}

/* ─────────── V5.3 旧日明信片（册页标 + 单张标）与旧物/旧识小卡 ─────────── */
.tw-bk-card.tw-bk-old{background:linear-gradient(180deg,#fbf4e4,#f2e5cb);border-color:rgba(170,140,95,.62)}
.tw-bk-old .tw-bk-art{filter:saturate(.88) sepia(.08)}
.tw-bk-oldmark{position:absolute;left:7px;top:7px;z-index:4;display:inline-flex;align-items:center;height:16px;padding:0 4px;border-radius:2px;background:#f3e0c0;border:1px solid rgba(150,100,55,.65);color:#8a5226;font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:9px;font-weight:700;letter-spacing:.05em;transform:rotate(-3deg);box-shadow:0 1px 2px rgba(70,50,25,.12)}
.tw-bk-revisit{position:absolute;right:5px;bottom:4px;z-index:4;display:inline-flex;align-items:center;height:16px;padding:0 5px;border-radius:999px;background:#fff1d0;border:1px solid rgba(170,120,60,.6);color:#7a5228;font-size:8px;font-weight:700;line-height:14px;letter-spacing:.01em;white-space:nowrap}
.tw-bk-revisit-new{left:7px;right:auto;top:7px;bottom:auto;background:#eef5e4;border-color:rgba(110,140,80,.6);color:#536b3c}
.tw-bk-old .tw-bk-stamp{background:#f4e5c7;border-color:rgba(150,110,70,.6);color:#8a5b30;opacity:.82}
.tw-bk-old .tw-bk-date{color:#9a7d55}
.tw-pc-marks{display:flex;gap:5px;align-items:center;flex-wrap:wrap;margin-top:2px}
.tw-pc-oldmark{display:inline-flex;align-items:center;padding:1px 6px;border-radius:2px;background:#f4e2c2;border:1px solid rgba(150,100,55,.62);color:#8a5226;font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:10px;font-weight:700;line-height:1.45;transform:rotate(-2deg)}
.tw-pc-revisit{display:inline-flex;align-items:center;padding:1px 7px;border-radius:999px;background:#fff1d0;border:1px solid rgba(170,120,60,.58);color:#7a5228;font-size:9px;font-weight:700;line-height:1.5}
.tw-pc-revisit-new{background:#eef5e4;border-color:rgba(110,140,80,.58);color:#536b3c}

.tw-oldmem-veil{background:radial-gradient(ellipse at 50% 42%,rgba(62,50,32,.38),rgba(42,32,20,.7))}
.tw-oldmem-is-object .tw-oldmem-card,.tw-oldmem-object{--tw-oldmem-warm:1}
.tw-oldmem-is-friend .tw-oldmem-card,.tw-oldmem-friend{--tw-oldmem-friend:1}
.tw-oldmem-card{position:relative;width:min(420px,100%);max-height:calc(100vh - 32px);overflow-y:auto;display:flex;flex-direction:column;align-items:center;gap:6px;padding:20px 22px 16px;border-radius:14px;
  background:linear-gradient(180deg,#fffaf0,#f2e5cc);border:1px solid rgba(170,140,95,.66);box-shadow:0 24px 60px rgba(35,24,12,.48),inset 0 0 0 1px rgba(255,255,255,.55);
  animation:tw-pop .3s cubic-bezier(.2,.9,.3,1.06) both;text-align:center}
.tw-oldmem-x{position:absolute;right:9px;top:9px;z-index:6;width:28px;height:28px;border:0;border-radius:50%;background:rgba(255,253,246,.92);color:#7a654b;font:700 19px/26px "Microsoft YaHei UI",sans-serif;cursor:pointer;box-shadow:0 1px 0 rgba(120,85,55,.24),0 2px 6px rgba(70,50,25,.14)}
.tw-oldmem-x:hover{background:#fff3dd;color:#5f4b34}
.tw-oldmem-badge{display:inline-flex;align-items:center;justify-content:center;padding:1px 9px;border-radius:2px;background:#f1ddbc;border:1px solid rgba(150,100,55,.62);color:#8a5226;font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:11px;font-weight:700;letter-spacing:.1em;transform:rotate(-2deg);margin-top:-4px}
.tw-oldmem-art{width:min(240px,86%);height:min(168px,31vh);display:flex;align-items:center;justify-content:center;background:radial-gradient(circle at 50% 40%,#fffaf0,#f1e3c8);border:1px solid rgba(176,146,102,.52);border-radius:9px;box-shadow:inset 0 2px 8px rgba(120,90,55,.1),0 3px 8px rgba(70,50,25,.12);overflow:hidden}
.tw-oldmem-img{width:100%;height:100%;object-fit:contain;display:block;padding:4px}
.tw-oldmem-friend .tw-oldmem-art{width:min(146px,62%);height:min(146px,29vh);border-radius:50%;background:radial-gradient(circle at 45% 35%,#fffaf0,#f2e4c9)}
.tw-oldmem-img-fb{font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:44px;color:#b59a70}
.tw-oldmem-body{display:flex;flex-direction:column;align-items:center;gap:3px;width:100%;min-width:0}
.tw-oldmem-type{font-size:9px;font-weight:700;color:#9a7c55;letter-spacing:.04em}
.tw-oldmem-name{font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC",serif;font-size:22px;line-height:1.2;color:#4f3a24}
.tw-oldmem-role{font-size:10px;line-height:1.4;color:#8a6a45;font-weight:600}
.tw-oldmem-line{font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:13.5px;line-height:1.8;color:#5b4a35;margin:3px 0 1px;padding:5px 12px;border-top:1px dashed rgba(176,146,102,.45);border-bottom:1px dashed rgba(176,146,102,.45);max-width:100%;word-break:break-word}
.tw-oldmem-times{display:inline-flex;align-items:center;padding:1px 9px;border-radius:999px;background:#fff1d0;border:1px solid rgba(170,120,60,.58);color:#7a5228;font-size:10px;font-weight:700;line-height:1.5}
.tw-oldmem-hint{font-size:9px;line-height:1.4;color:#a08a6b;letter-spacing:.02em;padding-bottom:1px}
@media (max-height: 560px){
  .tw-oldmem-card{padding:12px 16px 10px;gap:4px}
  .tw-oldmem-art{height:min(108px,26vh);width:min(190px,72%)}
  .tw-oldmem-friend .tw-oldmem-art{width:min(108px,48%);height:min(108px,26vh)}
  .tw-oldmem-name{font-size:18px}
  .tw-oldmem-line{font-size:12px;line-height:1.62;padding:4px 8px;margin:2px 0 0}
  .tw-oldmem-role{font-size:9px}
  .tw-oldmem-times{font-size:9px}
}
`;
