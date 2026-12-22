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
}

/* ═══════════════ V6 · 明信片册 / 旅行手账 / 小铺 / 钱包 / 羁绊 ═══════════════ */
.tw-wallet{position:absolute;left:12px;bottom:12px;z-index:24;display:inline-flex;align-items:center;gap:4px;padding:3px 9px;border-radius:999px;background:rgba(255,251,240,.9);border:1px solid rgba(176,146,102,.55);box-shadow:0 2px 6px rgba(70,50,25,.14);font-size:10px;color:#5c4a32;pointer-events:none}
.tw-wallet i{font-style:normal;font-size:9px;font-weight:700;color:#6b7a4c}
.tw-wallet b{font-size:11px;color:#4f3a24}

.tw-book-head{gap:8px;flex-wrap:wrap}
.tw-book-tabs{display:flex;align-items:center;gap:3px;margin-left:auto;flex:0 0 auto}
.tw-book-tab{display:inline-flex;align-items:center;border:1px solid rgba(176,146,102,.46);background:rgba(255,252,244,.6);color:#8a7659;border-radius:6px 6px 2px 2px;padding:2px 9px;font-size:10px;font-weight:700;line-height:1.5;cursor:pointer;font-family:"KaiTi SC","KaiTi","STKaiti",serif}
.tw-book-tab.tw-on{background:linear-gradient(180deg,#fff7e3,#f4e1bc);border-color:rgba(170,130,80,.72);color:#5c4226;box-shadow:0 1px 0 rgba(255,255,255,.6)}
.tw-book-tab:hover{background:#fff3dd;color:#5c4226}
.tw-book-veil .tw-book-stamps{margin-left:2px}
.tw-book-stats{display:flex;align-items:center;gap:5px;flex-wrap:wrap;padding:0 3px 1px;font-size:9px;line-height:1.5;color:#8a7659;letter-spacing:.01em}
.tw-book-stat b{font-size:10px;color:#5c462b;font-weight:800}
.tw-book-stats i{font-style:normal;color:#c2b08f}
.tw-book-stat-hint{margin-left:auto;font-size:8.5px;color:#a08a6b}
.tw-bk-rar{position:absolute;left:7px;bottom:4px;z-index:4;display:inline-flex;align-items:center;height:15px;padding:0 4px;border-radius:2px;border:1px solid rgba(176,146,102,.52);background:#fffaf0;color:#7a654b;font-size:7.5px;font-weight:800;letter-spacing:.03em;line-height:13px}
.tw-bk-rar-ssr{background:#fff3cc;border-color:#d6ae58;color:#8a5a1c}
.tw-bk-rar-sr{background:#f3ecff;border-color:#b9a4df;color:#5f4a8a}
.tw-bk-rar-r{background:#fffaf0;border-color:rgba(176,146,102,.52);color:#7a654b}
.tw-bk-r-r{filter:none}
.tw-bk-r-sr{box-shadow:0 0 0 1px rgba(185,164,223,.45),0 2px 6px rgba(70,50,25,.13)}
.tw-bk-r-ssr{box-shadow:0 0 0 1px rgba(214,174,88,.55),0 2px 7px rgba(120,85,35,.16)}
.tw-bk-kindmark{position:absolute;left:7px;top:7px;z-index:4;display:inline-flex;align-items:center;height:15px;padding:0 4px;border-radius:2px;background:#f4e7cf;border:1px solid rgba(160,120,70,.55);color:#7a5a35;font-size:7.5px;font-weight:700;letter-spacing:.04em;line-height:13px;transform:rotate(-2deg)}
.tw-bk-freshmark{position:absolute;right:25px;top:5px;z-index:4;display:inline-flex;align-items:center;height:16px;padding:0 5px;border-radius:999px;background:#eef6e2;border:1px solid rgba(110,145,80,.62);color:#4f6c38;font-size:8px;font-weight:800}
.tw-bk-copies{position:absolute;right:6px;bottom:4px;z-index:4;display:inline-flex;align-items:center;height:15px;padding:0 5px;border-radius:999px;background:rgba(255,248,232,.94);border:1px solid rgba(170,130,80,.5);color:#7a5a35;font-size:8px;font-weight:700;line-height:13px}
.tw-bk-nightveil{position:absolute;inset:0;z-index:2;pointer-events:none;background:linear-gradient(180deg,rgba(24,34,64,.12),rgba(22,30,58,.46));border-radius:3px}
.tw-bk-nightveil:after{content:"月";position:absolute;right:6px;top:4px;width:17px;height:17px;border-radius:50%;background:#f7e6ad;color:#8a6a35;font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:10px;line-height:17px;text-align:center;box-shadow:0 0 8px rgba(255,228,160,.8)}
.tw-bk-card.tw-bk-night{background:linear-gradient(180deg,#f5f1e6,#e9e2cf)}
.tw-bk-card.tw-bk-photo .tw-bk-img{filter:saturate(1.02) contrast(1.02)}
.tw-bk-card.tw-bk-companion .tw-bk-img,.tw-bk-card.tw-bk-keepsake .tw-bk-img{object-fit:contain;background:#fdf8ed;padding:2px}
.tw-bk-card.tw-bk-fresh{box-shadow:0 0 0 2px rgba(160,200,120,.42),0 2px 6px rgba(70,50,25,.13)}

.tw-pc-kindmark,.tw-pc-rarmark,.tw-pc-copies,.tw-pc-newmark{display:inline-flex;align-items:center;padding:1px 6px;border-radius:999px;font-size:8.5px;font-weight:700;line-height:1.5;border:1px solid rgba(170,130,80,.5);background:#fff7e6;color:#7a5a35}
.tw-pc-rarmark{border-radius:3px;font-size:8px;letter-spacing:.03em}
.tw-pc-rar-ssr{background:#fff3cc;border-color:#d6ae58;color:#8a5a1c}
.tw-pc-rar-sr{background:#f3ecff;border-color:#b9a4df;color:#5f4a8a}
.tw-pc-newmark{background:#eef6e2;border-color:rgba(110,145,80,.6);color:#4f6c38}
.tw-pc-copies{background:rgba(255,248,232,.94)}
.tw-pc-back-tags{display:flex;flex-wrap:wrap;gap:4px;margin-top:3px}
.tw-pc-night .tw-pc-art{filter:brightness(.78) saturate(.88)}
.tw-pc-night .tw-pc-front:after{content:"";position:absolute;inset:0;pointer-events:none;background:linear-gradient(180deg,rgba(24,34,64,.16),rgba(20,28,54,.42));z-index:1}
.tw-pc-night .tw-pc-front-body,.tw-pc-night .tw-pc-marks,.tw-pc-night .tw-pc-mark{z-index:2}
.tw-pc-album .tw-pc-city{letter-spacing:.02em}
.tw-pc-title{display:block;font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC",serif;font-size:11px;line-height:1.25;color:#6b4c2e;font-weight:700;margin-top:-2px}

.tw-gacha-bond{font-style:normal;font-size:7px;font-weight:800;background:#f1ecff;color:#5f4a8a;border:1px solid #c4b2e6;border-radius:999px;padding:0 4px;line-height:1.5}
.tw-charm-bond{position:absolute;left:2px;bottom:2px;font-style:normal;font-size:6.5px;font-weight:700;color:#8a6a45;background:rgba(255,250,238,.9);border:1px solid rgba(170,140,95,.4);border-radius:999px;padding:0 3px;line-height:1.4}
.tw-cab-view-bond{display:inline-flex;align-items:center;margin-top:2px;padding:1px 7px;border-radius:999px;background:#f3ecff;border:1px solid #c4b2e6;color:#5f4a8a;font-size:8.5px;font-weight:700;line-height:1.5}

/* 旅行手账 */
.tw-journal-veil{background:radial-gradient(ellipse at 50% 42%,rgba(62,50,32,.38),rgba(42,32,20,.7))}
.tw-journal{position:relative;width:min(640px,100%);max-height:calc(100vh - 32px);overflow-y:auto;overscroll-behavior:contain;display:flex;flex-direction:column;gap:5px;padding:11px 13px 10px;border-radius:14px;
  background:linear-gradient(180deg,#fffbf0,#f3e7cf);border:1px solid rgba(176,146,102,.66);box-shadow:0 24px 60px rgba(35,24,12,.48),inset 0 0 0 1px rgba(255,255,255,.55)}
.tw-journal-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:0 28px 0 2px;flex:0 0 auto}
.tw-journal-titles{display:flex;flex-direction:column;gap:1px;min-width:0}
.tw-journal-title{font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC",serif;font-size:20px;line-height:1.15;color:#4f3a24}
.tw-journal-sub{font-size:8.5px;line-height:1.4;color:#9a8466;font-weight:600}
.tw-journal-seal{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:42px;height:42px;border-radius:50%;border:2px dashed rgba(176,72,50,.5);color:rgba(160,70,48,.72);font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:8px;letter-spacing:.08em;transform:rotate(7deg)}
.tw-journal-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;min-height:180px;border:1px dashed rgba(176,146,102,.42);border-radius:9px;color:#7a654b;font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:16px;background:rgba(255,252,244,.5)}
.tw-journal-empty small{font-family:"Microsoft YaHei UI","Segoe UI",sans-serif;font-size:9px;color:#a08a6b}
.tw-journal-empty-t{font-weight:700;color:#5b472f}
.tw-journal-paper{position:relative;flex:0 0 auto;display:flex;flex-direction:column;gap:4px;padding:8px 11px 9px;border-radius:6px;background:linear-gradient(180deg,#fffdf7,#faf1dd);border:1px solid rgba(180,150,105,.46);box-shadow:0 2px 6px rgba(70,50,25,.1),inset 0 0 0 3px rgba(255,255,255,.3)}
.tw-journal-ticket{display:flex;align-items:center;gap:7px;flex-wrap:wrap;padding:4px 8px;border-radius:4px;background:linear-gradient(180deg,#f8ebcf,#efdcb9);border:1px dashed rgba(150,110,65,.62);font-size:9px;color:#6b4e2c}
.tw-journal-ticket-code{font-weight:800;letter-spacing:.06em;font-size:9px;background:#fff8e8;border:1px solid rgba(160,120,70,.5);border-radius:2px;padding:1px 5px}
.tw-journal-ticket-route{font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:12px;font-weight:700;color:#5c4026}
.tw-journal-ticket-date{margin-left:auto;font-size:8.5px;color:#9a7c55}
.tw-journal-ticket-cut{flex:0 0 auto;width:9px;height:18px;border-left:1px dashed rgba(150,110,65,.55);border-right:1px dashed rgba(150,110,65,.55);border-radius:2px;margin-left:2px;opacity:.7}
.tw-journal-headline{display:flex;align-items:baseline;gap:7px;flex-wrap:wrap}
.tw-journal-city{font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:15px;color:#4f3a24;font-weight:700}
.tw-journal-entry-title{font-size:9px;color:#9a7c55}
.tw-journal-lines{display:flex;flex-direction:column;gap:1px}
.tw-journal-lines p{margin:0;font-family:"Kaiti SC","KaiTi","STKaiti",serif;font-size:12.5px;line-height:1.65;color:#5b4a35}
.tw-journal-note-short,.tw-journal-clue,.tw-journal-reply{display:flex;gap:6px;font-size:9.5px;line-height:1.55;padding:3px 7px;border-radius:5px}
.tw-journal-note-short{background:#fff7e6;border:1px dashed rgba(176,146,102,.48);color:#6b5237}
.tw-journal-clue{background:#f3f6ea;border:1px solid rgba(120,150,90,.4);color:#52653c}
.tw-journal-reply{background:#f1ecff;border:1px solid rgba(150,130,200,.4);color:#5c4a86}
.tw-journal-note-short b,.tw-journal-clue b,.tw-journal-reply b{flex:0 0 auto;font-size:8.5px;letter-spacing:.04em}
.tw-journal-cards-wrap{display:flex;flex-direction:column;gap:3px;margin-top:1px}
.tw-journal-cards-head{display:flex;align-items:baseline;justify-content:space-between;font-size:8.5px;color:#8a7659}
.tw-journal-cards-head small{font-size:8px;color:#a08a6b}
.tw-journal-cards{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:5px}
.tw-jcard{display:flex;align-items:center;gap:4px;min-width:0;padding:3px 4px;border:1px solid rgba(176,146,102,.46);border-radius:5px;background:#fffdf7;cursor:pointer;text-align:left;color:#5a472f;box-shadow:0 1px 3px rgba(70,50,25,.08)}
.tw-jcard:hover{border-color:rgba(186,140,82,.75);box-shadow:0 2px 5px rgba(70,50,25,.14)}
.tw-jcard-art{flex:0 0 auto;width:30px;height:26px;border-radius:2px;overflow:hidden;background:#f2e6d0;display:inline-flex;align-items:center;justify-content:center}
.tw-jcard-img{width:100%;height:100%;object-fit:cover;display:block}
.tw-jcard-fb{font-family:"Kaiti SC","KaiTi",serif;font-size:12px;color:#b09a74}
.tw-jcard-meta{display:flex;flex-direction:column;min-width:0;gap:0;line-height:1.25}
.tw-jcard-meta b{font-size:8px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tw-jcard-meta small{font-size:6.5px;color:#9a8569;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tw-jcard-night .tw-jcard-art{filter:brightness(.78) saturate(.9)}
.tw-journal-cards-empty{font-size:9px;color:#a08a6b;padding:4px 2px}
.tw-journal-note-wrap{display:flex;flex-direction:column;gap:2px;padding:0 2px;flex:0 0 auto}
.tw-journal-note-label{display:flex;align-items:baseline;gap:6px;font-size:9px;font-weight:700;color:#6b5237}
.tw-journal-note-label small{font-size:8px;font-weight:600;color:#a08a6b}
.tw-journal-note-input{width:100%;resize:none;border:1px solid rgba(176,146,102,.5);border-radius:6px;padding:4px 7px;font-family:"Microsoft YaHei UI","Segoe UI",sans-serif;font-size:10px;line-height:1.5;color:#5a472f;background:#fffdf7;outline:none}
.tw-journal-note-input:focus{border-color:rgba(176,126,70,.86);box-shadow:0 0 0 2px rgba(227,180,110,.2)}
.tw-journal-note-foot{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
.tw-journal-save{border:1px solid rgba(160,110,60,.68);border-radius:999px;background:linear-gradient(180deg,#fff3d6,#efd49a);color:#5c3f20;padding:3px 12px;font-size:10px;font-weight:800;cursor:pointer;box-shadow:0 1px 0 rgba(255,255,255,.6),0 2px 4px rgba(70,50,25,.12)}
.tw-journal-save:hover:not(:disabled){background:linear-gradient(180deg,#fff8e4,#f5dcaa)}
.tw-journal-save:disabled{opacity:.55;cursor:not-allowed}
.tw-journal-status{font-size:9px;line-height:1.4;color:#6b7a4c}
.tw-journal-status[data-v5-journal-status="0"]{color:transparent}
.tw-journal-nav{display:flex;align-items:center;justify-content:center;gap:8px;flex:0 0 auto}
.tw-journal-btn{border:1px solid rgba(176,146,102,.5);border-radius:999px;background:#fffdf7;color:#5f4b34;padding:3px 12px;font-size:10px;font-weight:700;cursor:pointer}
.tw-journal-btn:hover:not(:disabled){background:#fff3dd}
.tw-journal-btn:disabled{opacity:.4;cursor:default}
.tw-journal-page{font-size:9.5px;color:#8a7659;letter-spacing:.02em}

/* 三叶草小铺 + 行装 */
.tw-shop-veil{background:radial-gradient(ellipse at 50% 42%,rgba(58,50,32,.38),rgba(40,32,20,.68))}
.tw-shop{position:relative;width:min(620px,100%);max-height:calc(100vh - 32px);overflow-y:auto;overscroll-behavior:contain;display:flex;flex-direction:column;gap:6px;padding:11px 13px 10px;border-radius:14px;
  background:linear-gradient(180deg,#fffdf4,#f2e8d0);border:1px solid rgba(166,146,100,.68);box-shadow:0 24px 60px rgba(35,24,12,.48),inset 0 0 0 1px rgba(255,255,255,.55)}
.tw-shop-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:0 28px 0 2px}
.tw-shop-titles{display:flex;flex-direction:column;gap:1px;min-width:0}
.tw-shop-title{font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC",serif;font-size:20px;line-height:1.15;color:#4f3a24}
.tw-shop-sub{font-size:8.5px;line-height:1.4;color:#9a8466;font-weight:600}
.tw-shop-wallet{flex:0 0 auto;display:inline-flex;align-items:center;gap:5px;padding:3px 10px;border-radius:999px;background:linear-gradient(180deg,#f4f7e8,#e4edcf);border:1px solid rgba(120,150,90,.55);box-shadow:inset 0 1px 0 rgba(255,255,255,.6)}
.tw-shop-wallet i{font-style:normal;font-size:8.5px;font-weight:700;color:#5d7245;letter-spacing:.02em}
.tw-shop-wallet b{font-size:13px;line-height:1;color:#425a30;font-weight:800}
.tw-shop-pack{display:flex;flex-direction:column;gap:3px}
.tw-shop-pack-head,.tw-shop-list-head{display:flex;align-items:baseline;gap:6px;font-size:9.5px;font-weight:700;color:#6b5237;padding:0 2px}
.tw-shop-pack-head small,.tw-shop-list-head small{font-size:8px;font-weight:600;color:#a08a6b}
.tw-shop-slots{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
.tw-shop-slot{min-height:48px;display:flex;flex-direction:column;align-items:flex-start;justify-content:center;gap:1px;padding:4px 7px;border:1px dashed rgba(166,140,96,.58);border-radius:7px;background:linear-gradient(180deg,#fffdf7,#f8efdc)}
.tw-shop-slot.tw-is-on{border-style:solid;border-color:rgba(150,120,70,.68);background:linear-gradient(180deg,#fffdf7,#f7eed9);box-shadow:0 2px 5px rgba(70,50,25,.1)}
.tw-shop-slot-kind{font-size:8px;font-weight:700;color:#9a7c55;letter-spacing:.04em}
.tw-shop-slot-name{font-size:11px;font-weight:800;color:#4f3b25;line-height:1.3}
.tw-shop-slot-empty{font-size:9px;color:#b3a284;font-family:"Kaiti SC","KaiTi",serif}
.tw-shop-slot-x{position:absolute;right:4px;top:4px;border:0;background:rgba(255,248,232,.9);border-radius:999px;padding:0 5px;font-size:8px;font-weight:700;color:#8a5a35;cursor:pointer;line-height:1.6}
.tw-shop-slot{position:relative}
.tw-shop-slot-x:hover{background:#fff0d4;color:#5c3f20}
.tw-shop-note{font-size:9.5px;line-height:1.5;color:#6b5237;background:#fff7e6;border:1px dashed rgba(176,146,102,.5);border-radius:6px;padding:3px 8px}
.tw-shop-list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:5px}
.tw-shop-item{display:flex;align-items:center;justify-content:space-between;gap:6px;min-width:0;padding:5px 7px;border:1px solid rgba(176,146,102,.46);border-radius:7px;background:linear-gradient(180deg,#fffdf7,#faf1df);box-shadow:0 1px 3px rgba(70,50,25,.07)}
.tw-shop-item.tw-is-owned{border-color:rgba(120,150,90,.6);background:linear-gradient(180deg,#fcfdf6,#f1f6e7)}
.tw-shop-item.tw-is-off{opacity:.72}
.tw-shop-item-main{display:flex;flex-direction:column;gap:1px;min-width:0}
.tw-shop-item-kind{font-size:7.5px;font-weight:700;color:#9a7c55;letter-spacing:.04em}
.tw-shop-item-name{font-size:11px;font-weight:800;color:#4f3b25;line-height:1.25}
.tw-shop-item-effect{font-size:8px;line-height:1.35;color:#77634a}
.tw-shop-item-why{font-size:7.5px;line-height:1.35;color:#a05a3a}
.tw-shop-item-buy{flex:0 0 auto;display:flex;flex-direction:column;align-items:flex-end;gap:2px}
.tw-shop-price{display:inline-flex;align-items:center;gap:2px;font-size:10px;font-weight:800;color:#52653c}
.tw-shop-price i{font-style:normal;font-size:7.5px;font-weight:700;color:#7a8a60}
.tw-shop-buy{border:1px solid rgba(160,110,60,.68);border-radius:999px;background:linear-gradient(180deg,#fff3d6,#efd49a);color:#5c3f20;padding:2px 10px;font-size:9.5px;font-weight:800;cursor:pointer;box-shadow:0 1px 0 rgba(255,255,255,.6)}
.tw-shop-buy:hover:not(:disabled){background:linear-gradient(180deg,#fff8e4,#f5dcaa)}
.tw-shop-buy:disabled{opacity:.44;cursor:not-allowed;box-shadow:none}
.tw-shop-empty{font-size:10px;color:#9a8466;text-align:center;padding:12px 6px;border:1px dashed rgba(176,146,102,.42);border-radius:8px;background:rgba(255,252,244,.5)}
.tw-shop-foot{font-size:8.5px;line-height:1.45;color:#a08a6b;text-align:center;padding:1px 2px 0}

/* away 时日记本变手账：页头小签 */
.tw-journal-head{flex-wrap:wrap;row-gap:3px}
.tw-journal-away{font-family:"KaiTi",serif;font-size:10px;color:#a06b3d;white-space:nowrap}

@media (max-height: 560px){
  .tw-journal{max-height:calc(100vh - 18px);padding:8px 10px 8px;gap:3px}
  .tw-journal-title{font-size:17px}
  .tw-journal-paper{padding:5px 8px 6px;gap:2px}
  .tw-journal-lines p{font-size:11px;line-height:1.5}
  .tw-journal-note-input{height:36px;font-size:9.5px}
  .tw-jcard-art{width:24px;height:20px}
  .tw-journal-seal{width:34px;height:34px;font-size:7px}
  .tw-shop{max-height:calc(100vh - 18px);padding:8px 10px 8px;gap:4px}
  .tw-shop-title{font-size:17px}
  .tw-shop-slot{min-height:40px;padding:2px 6px}
  .tw-shop-slot-name{font-size:10px}
  .tw-shop-item{padding:3px 6px}
  .tw-shop-item-name{font-size:10px}
  .tw-shop-item-effect{font-size:7.5px}
  .tw-shop-foot{display:none}
}

/* ═════════════ V8 · 日记本焕新：与旅行手账同一本皮革活页簿 ═════════════ */
.tw-diary-veil{padding:10px;
  background:
    radial-gradient(ellipse at 50% 24%,rgba(255,214,144,.22),transparent 46%),
    radial-gradient(ellipse at 50% 48%,rgba(64,48,28,.34),rgba(14,10,6,.92) 80%);
  backdrop-filter:blur(5px) saturate(.82);-webkit-backdrop-filter:blur(5px) saturate(.82);
  animation:tw-diary-veil-in .24s ease-out both}
@keyframes tw-diary-veil-in{from{opacity:0}to{opacity:1}}
.tw-diary-veil:before{content:"";position:absolute;inset:0;z-index:0;pointer-events:none;opacity:.55;
  background:
    radial-gradient(circle at 18% 22%,rgba(255,224,166,.75) 0 1.5px,transparent 2.5px),
    radial-gradient(circle at 72% 30%,rgba(255,224,166,.55) 0 1.2px,transparent 2.2px),
    radial-gradient(circle at 38% 78%,rgba(255,224,166,.5) 0 1.4px,transparent 2.4px),
    radial-gradient(circle at 88% 68%,rgba(255,224,166,.55) 0 1.2px,transparent 2.2px);
  background-size:340px 280px;background-repeat:repeat;
  animation:tw-diary-bokeh 18s ease-in-out infinite alternate}
@keyframes tw-diary-bokeh{0%{transform:translate3d(0,0,0);opacity:.35}60%{opacity:.7}100%{transform:translate3d(14px,-16px,0);opacity:.45}}
.tw-diary-dust{position:absolute;inset:0;z-index:1;overflow:hidden;pointer-events:none}
.tw-diary-dust i{position:absolute;width:4px;height:4px;border-radius:50%;background:rgba(255,231,178,.85);
  box-shadow:0 0 8px 2px rgba(255,218,150,.5);opacity:.2;animation:tw-diary-mote 9s ease-in-out infinite alternate}
.tw-diary-dust i:nth-child(1){left:7%;top:22%;animation-delay:-1s}
.tw-diary-dust i:nth-child(2){left:14%;top:68%;width:3px;height:3px;animation-delay:-4s}
.tw-diary-dust i:nth-child(3){left:86%;top:18%;animation-delay:-2s}
.tw-diary-dust i:nth-child(4){left:92%;top:58%;width:3px;height:3px;animation-delay:-6s}
.tw-diary-dust i:nth-child(5){left:28%;top:12%;width:2px;height:2px;animation-delay:-3s}
.tw-diary-dust i:nth-child(6){left:66%;top:82%;animation-delay:-7s}
.tw-diary-dust i:nth-child(7){left:44%;top:88%;width:2px;height:2px;animation-delay:-5s}
.tw-diary-dust i:nth-child(8){left:78%;top:44%;width:2px;height:2px;animation-delay:-1.5s}
@keyframes tw-diary-mote{0%{transform:translate3d(0,0,0);opacity:.12}50%{opacity:.85}100%{transform:translate3d(16px,-24px,0);opacity:.18}}

.tw-diary-book{position:relative;z-index:2;width:min(880px,100%);height:min(700px,calc(100vh - 20px));padding:12px 14px 10px 30px;border-radius:16px;
  background:
    linear-gradient(150deg,rgba(255,236,200,.16),rgba(255,236,200,0) 42%),
    repeating-linear-gradient(90deg,rgba(0,0,0,.055) 0 1px,rgba(0,0,0,0) 1px 5px),
    linear-gradient(160deg,#5e4b37 0%,#463625 48%,#31251a 100%);
  box-shadow:0 36px 90px rgba(0,0,0,.62),0 4px 14px rgba(0,0,0,.42),inset 0 0 0 1px rgba(255,226,180,.15),inset 0 1px 0 rgba(255,236,205,.2);
  animation:tw-diary-book-in .34s cubic-bezier(.2,.9,.3,1.04) both}
.tw-diary-book:before{content:none}
.tw-diary-book:after{content:"";position:absolute;inset:0;z-index:0;border-radius:16px;pointer-events:none;
  background:radial-gradient(60% 50% at 22% 0%,rgba(255,208,140,.13),transparent 70%)}
@keyframes tw-diary-book-in{from{opacity:0;transform:translateY(12px) scale(.985)}to{opacity:1;transform:none}}
.tw-diary-stitch{position:absolute;inset:5px;z-index:5;border-radius:12px;border:1px dashed rgba(240,214,168,.28);pointer-events:none}
.tw-diary-rings{position:absolute;left:9px;top:48px;bottom:44px;width:30px;z-index:6;display:flex;flex-direction:column;justify-content:space-between;pointer-events:none}
.tw-diary-rings i{display:block;height:9px;border-radius:99px;position:relative;
  background:linear-gradient(180deg,#fbf0cf 0%,#cbb386 32%,#8a6f45 52%,#5a4527 60%,#b29763 82%,#f3e3bb 100%);
  box-shadow:0 2px 2px rgba(0,0,0,.55),inset 0 1px 0 rgba(255,255,255,.7)}
.tw-diary-rings i:before{content:"";position:absolute;left:6px;top:-4px;width:12px;height:17px;border-radius:50%;box-shadow:inset 0 0 0 2px rgba(36,25,14,.5);z-index:-1}
.tw-diary-ribbon{position:absolute;right:7px;top:-4px;width:19px;height:82px;z-index:8;pointer-events:none;
  background:linear-gradient(180deg,#b94d37,#8e3025 72%,#6a2019);
  clip-path:polygon(0 0,100% 0,100% 100%,50% 84%,0 100%);
  box-shadow:0 4px 7px rgba(0,0,0,.42);opacity:.94;transform-origin:50% 0;animation:tw-diary-ribbon 5.2s ease-in-out infinite alternate}
@keyframes tw-diary-ribbon{0%{transform:rotate(-.8deg)}100%{transform:rotate(1.2deg)}}

.tw-diary-page{position:relative;z-index:1;width:100%;height:100%;border-radius:5px 9px 9px 5px;display:flex;flex-direction:column;
  padding:12px 18px 8px 14px;overflow:hidden;color:#3b2d20;
  background:
    radial-gradient(120% 100% at 10% 0%,rgba(255,252,242,.96),rgba(255,252,242,0) 52%),
    radial-gradient(80% 70% at 92% 96%,rgba(184,146,84,.3),transparent 62%),
    radial-gradient(50% 40% at 66% 10%,rgba(255,244,220,.7),transparent 70%),
    linear-gradient(168deg,#fbf4e3 0%,#f5e9d0 46%,#eedebf 100%);
  box-shadow:inset 0 0 48px rgba(112,78,32,.17),inset 0 0 0 1px rgba(255,255,255,.55),0 0 0 1px rgba(64,44,22,.55),5px 5px 0 #d7c59f,9px 9px 0 #c7b184,14px 16px 22px rgba(0,0,0,.38)}
.tw-diary-page:before{content:"";position:absolute;left:0;top:0;bottom:0;width:18px;z-index:4;pointer-events:none;border-radius:5px 0 0 5px;
  background:linear-gradient(90deg,rgba(70,46,22,.34),rgba(70,46,22,.08) 55%,transparent)}
.tw-diary-grain{position:absolute;inset:0;z-index:0;pointer-events:none;opacity:.5;mix-blend-mode:multiply;
  background-image:
    repeating-linear-gradient(37deg,rgba(110,80,40,.035) 0 1px,transparent 1px 4px),
    repeating-linear-gradient(127deg,rgba(255,250,230,.06) 0 1px,transparent 1px 6px),
    radial-gradient(circle at 22% 30%,rgba(120,90,50,.05) 0 1px,transparent 2px);
  background-size:auto,auto,7px 7px}
.tw-diary-glow{position:absolute;inset:0;z-index:0;pointer-events:none;
  background:radial-gradient(46% 38% at 64% 8%,rgba(255,247,218,.7),transparent 70%),radial-gradient(60% 60% at 8% 100%,rgba(160,112,52,.12),transparent 68%);
  animation:tw-diary-breathe 8s ease-in-out infinite alternate}
@keyframes tw-diary-breathe{0%{opacity:.72}100%{opacity:1}}
.tw-diary-flip{position:absolute;inset:0;z-index:5;overflow:hidden;border-radius:5px 9px 9px 5px;pointer-events:none}
.tw-diary-flip:before{content:"";position:absolute;inset:-15% -6%;background:linear-gradient(103deg,transparent 0 37%,rgba(255,252,237,.88) 48%,rgba(120,82,42,.2) 52%,rgba(255,249,229,.32) 57%,transparent 67%);
  transform:translateX(-120%) skewX(-7deg);animation:tw-diary-leaf .68s cubic-bezier(.25,.65,.35,1) both}
@keyframes tw-diary-leaf{0%{transform:translateX(-120%) skewX(-7deg);opacity:0}28%{opacity:.9}100%{transform:translateX(120%) skewX(-7deg);opacity:0}}

.tw-diary-x{position:relative;right:auto;top:auto;z-index:8;flex:0 0 auto;width:32px;height:32px;border:1px solid rgba(140,104,62,.5);border-radius:50%;
  background:radial-gradient(circle at 34% 28%,#fffdf5,#f2e4c6);color:#6f5638;font:400 20px/30px "Microsoft YaHei UI",sans-serif;cursor:pointer;
  box-shadow:0 2px 5px rgba(80,55,20,.2),inset 0 1px 0 rgba(255,255,255,.8);transition:transform .16s,background .16s}
.tw-diary-x:hover{background:#fff7e2;transform:translateY(-1px) rotate(4deg)}
.tw-diary-x:focus-visible{outline:2px dashed #7f9052;outline-offset:2px}
.tw-diary-head{position:relative;z-index:3;flex:0 0 auto;display:flex;align-items:flex-start;justify-content:space-between;gap:10px;padding:0 2px 5px 3px}
.tw-diary-head-r{flex:0 0 auto;display:flex;align-items:center;gap:6px;padding-top:4px}
.tw-diary-sound{flex:0 0 auto;width:32px;height:32px;padding:0;border:1px solid rgba(140,104,62,.5);border-radius:50%;cursor:pointer;position:relative;
  background:radial-gradient(circle at 34% 28%,#fffdf5,#f2e4c6);color:#6f5638;font-size:15px;line-height:1;display:inline-flex;align-items:center;justify-content:center;
  box-shadow:0 2px 5px rgba(80,55,20,.2),inset 0 1px 0 rgba(255,255,255,.8);transition:transform .16s,background .16s}
.tw-diary-sound:hover{background:#fff7e2;transform:translateY(-1px)}
.tw-diary-sound:focus-visible{outline:2px dashed #7f9052;outline-offset:2px}
.tw-diary-sound-off{color:#a5937a;background:radial-gradient(circle at 34% 28%,#f8f0dd,#eadcc0)}
.tw-diary-sound-off:after{content:"";position:absolute;left:50%;top:50%;width:21px;height:1.5px;background:#9d8a6d;transform:translate(-50%,-50%) rotate(-42deg);border-radius:2px}
.tw-diary-titles{min-width:0;display:flex;flex-direction:column;gap:0}
.tw-diary-kicker{display:inline-flex;align-items:center;gap:5px;font-family:"KaiTi","STKaiti",serif;font-size:12px;line-height:1.35;letter-spacing:.26em;color:#8a6c47}
.tw-diary-kicker:before{content:"✦";font-size:10px;letter-spacing:0;color:#a06b45}
.tw-diary-title{font-family:"KaiTi","STKaiti","Kaiti SC",serif;font-size:32px;line-height:1.08;font-weight:400;letter-spacing:.05em;color:#3a2a1b;text-shadow:0 1px 0 rgba(255,248,230,.8)}
.tw-diary-sub{font-family:"KaiTi",serif;font-size:11.5px;line-height:1.4;letter-spacing:.04em;color:#9a8260;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%}
.tw-diary-seal{position:relative;flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:50px;height:50px;border-radius:50%;
  background:radial-gradient(circle at 34% 26%,#c85b42,#9e392b 58%,#74231b);color:#ffead9;
  border:2px solid rgba(255,224,196,.42);font-family:"KaiTi","STKaiti",serif;font-size:12px;font-weight:700;letter-spacing:.04em;line-height:1;
  box-shadow:0 4px 10px rgba(60,20,10,.38),inset 0 1px 2px rgba(255,220,190,.45),inset 0 -3px 6px rgba(60,20,10,.3);transform:rotate(5deg)}
.tw-diary-seal:before{content:"";position:absolute;inset:4px;border-radius:50%;border:1px dashed rgba(255,223,198,.55);pointer-events:none}

.tw-diary-sheet{position:relative;z-index:3;flex:1 1 0;min-height:0;display:flex;flex-direction:column;overflow:hidden;padding:0 2px 3px}
.tw-diary-nav-shared .spg-diary-arrow{display:none!important}
.tw-diary-foot{position:relative;z-index:5;flex:0 0 auto;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:2px 2px 0;min-height:30px}
.tw-diary-turn{display:inline-flex;align-items:center;gap:4px;height:27px;padding:0 10px;border-radius:3px;border:1px solid rgba(160,126,74,.38);cursor:pointer;
  background:linear-gradient(180deg,#fdf6e4,#f1e2c3);color:#6c5233;font-family:"KaiTi",serif;font-size:12.5px;letter-spacing:.06em;line-height:1;
  box-shadow:0 1px 2px rgba(80,55,20,.14),inset 0 1px 0 rgba(255,255,255,.6);transition:background .15s,transform .15s,box-shadow .15s}
.tw-diary-turn:hover:not(:disabled){background:linear-gradient(180deg,#fff8e8,#f5e6c9);transform:translateY(-1px);box-shadow:0 2px 5px rgba(80,55,20,.2),inset 0 1px 0 rgba(255,255,255,.65)}
.tw-diary-turn:disabled{opacity:.38;cursor:default;box-shadow:none}
.tw-diary-turn:focus-visible{outline:2px dashed #7f9052;outline-offset:2px}
.tw-diary-turn-prev,.tw-diary-turn-next{white-space:nowrap}
.tw-diary-turn i{font-style:normal;font-size:17px;line-height:1;transform:translateY(-1px)}
.tw-diary-pageno{display:flex;flex-direction:column;align-items:center;gap:2px;line-height:1;color:#6c5233;min-width:0}
.tw-diary-pageno b{font-family:"KaiTi",serif;font-size:19px;font-weight:400;letter-spacing:.14em}
.tw-diary-pageno b:before,.tw-diary-pageno b:after{content:"—";font-size:11px;color:#a58a62;vertical-align:2px;margin:0 4px;letter-spacing:0}
.tw-diary-pageno i{font-style:normal;font-family:"KaiTi",serif;font-size:9.5px;color:#9b8260;letter-spacing:.08em}
.tw-diary-sheet .spg-diary-page{position:relative;top:auto;left:auto;right:auto;bottom:auto;flex:1 1 auto;min-height:0;height:100%;width:100%;padding:0;display:flex;flex-direction:column;gap:4px}
.tw-diary-sheet .spg-diary-top{flex:0 0 auto;display:flex;flex-direction:row;align-items:center;justify-content:space-between;gap:8px;width:100%;padding:0 4px 3px;color:#6b5a40}
.tw-diary-sheet .spg-diary-kicker{display:inline-flex;align-items:center;gap:4px;font-family:"KaiTi","STKaiti",serif;font-size:13.5px;font-weight:400;letter-spacing:.14em;color:#6d573b;white-space:nowrap}
.tw-diary-sheet .spg-diary-kicker:before{content:"✎";font-size:12px;color:#a06b45;transform:rotate(-10deg)}
.tw-diary-sheet .spg-diary-meta{display:inline-flex;align-items:center;justify-content:flex-end;flex-wrap:wrap;gap:3px 5px;min-width:0;font-size:9px;font-weight:600;color:#8a7354}
.tw-diary-sheet .spg-diary-week,.tw-diary-sheet .spg-diary-style,.tw-diary-sheet .spg-diary-count{padding:1px 7px;border-radius:999px;border:1px solid rgba(166,136,92,.32);background:rgba(255,251,240,.55);line-height:1.45}
.tw-diary-sheet .spg-diary-paper{position:relative;flex:1 1 auto;min-height:0;border-radius:4px 8px 7px 5px;border:1px solid rgba(154,120,72,.34);overflow:hidden;
  padding:30px 38px 42px;transform:rotate(-.18deg);
  background:
    radial-gradient(100% 80% at 12% 0%,rgba(255,253,245,.94),rgba(255,253,245,0) 55%),
    repeating-linear-gradient(0deg,rgba(120,90,50,.05) 0 1px,transparent 1px 29px),
    linear-gradient(170deg,#fffaf0,#f9efdc 55%,#f2e3c7);
  box-shadow:0 8px 20px rgba(75,50,22,.16),inset 0 1px 0 #fff,inset 0 0 28px rgba(150,110,60,.08)}
.tw-diary-sheet .spg-diary-paper:before{content:"";position:absolute;left:38px;top:16px;width:92px;height:22px;z-index:3;pointer-events:none;transform:rotate(-3deg);
  background:repeating-linear-gradient(45deg,rgba(203,173,118,.48) 0 6px,rgba(247,232,200,.62) 6px 12px);border-left:1px dashed rgba(120,90,50,.32);border-right:1px dashed rgba(120,90,50,.32);box-shadow:0 1px 2px rgba(70,45,20,.16)}
.tw-diary-sheet .spg-diary-paper:after{content:"";position:absolute;left:34px;top:16px;bottom:16px;width:1px;pointer-events:none;background:rgba(184,92,70,.16)}
.tw-diary-sheet .spg-diary-date{flex:0 0 auto;align-self:center;text-align:center;font-family:"KaiTi","STKaiti",serif;font-size:16px;font-weight:400;letter-spacing:.2em;color:#7a5a35;
  padding:2px 16px;border-top:1px solid rgba(170,136,88,.4);border-bottom:1px solid rgba(170,136,88,.4);border-radius:2px;background:rgba(255,252,243,.52);font-variant-numeric:tabular-nums}
.tw-diary-sheet .spg-diary-writing{margin-top:8px;font-size:10.5px;color:#9a8466;letter-spacing:.08em;text-align:center}
.tw-diary-sheet .spg-diary-body{flex:1 1 auto;min-height:0;margin-top:14px;overflow-y:auto;scrollbar-width:none;word-break:break-word;padding:0 4px;
  font-family:"KaiTi","STKaiti","Kaiti SC",serif;font-size:16px;line-height:2.03;color:#4b3a27;text-shadow:0 1px 0 rgba(255,250,235,.55)}
.tw-diary-sheet .spg-diary-body::-webkit-scrollbar{width:0;height:0}
.tw-diary-sheet .spg-diary-p{animation:tw-diary-ink .55s cubic-bezier(.2,.7,.3,1) both}
.tw-diary-sheet .spg-diary-p:nth-child(2){animation-delay:.07s}
.tw-diary-sheet .spg-diary-p:nth-child(3){animation-delay:.14s}
.tw-diary-sheet .spg-diary-p:nth-child(4){animation-delay:.21s}
.tw-diary-sheet .spg-diary-p:nth-child(5){animation-delay:.28s}
@keyframes tw-diary-ink{from{opacity:0;transform:translateY(5px);filter:blur(2px)}to{opacity:1;transform:none;filter:none}}
.tw-diary-sheet .spg-diary-sign{position:absolute;left:50%;bottom:9px;transform:translateX(-50%) rotate(-2.4deg);z-index:4;padding:2px 12px;border-radius:4px;
  border:1.8px solid rgba(164,75,57,.72);background:rgba(255,247,232,.42);color:#9c3f30;font-family:"KaiTi",serif;font-size:10px;font-weight:700;letter-spacing:.18em;line-height:1.55;white-space:nowrap;pointer-events:none;
  box-shadow:inset 0 0 0 1px rgba(164,75,57,.12),0 1px 2px rgba(70,40,20,.12);animation:tw-diary-stamp .42s cubic-bezier(.2,.8,.3,1.2) .16s both}
@keyframes tw-diary-stamp{0%{opacity:0;transform:translateX(-50%) rotate(-7deg) scale(1.35)}65%{opacity:1}100%{opacity:1;transform:translateX(-50%) rotate(-2.4deg) scale(1)}}
.tw-diary-sheet .spg-diary-blanknote{flex:0 0 auto;align-self:center;margin-top:5px;padding:3px 12px;border-radius:4px;border:1px dashed rgba(166,136,92,.42);background:rgba(255,249,232,.6);
  text-align:center;font-family:"KaiTi",serif;font-size:10.5px;color:#9a8260;transform:rotate(-1.2deg)}
.tw-diary-sheet .spg-diary-arrow{position:absolute;bottom:6px;width:36px;height:29px;border:1px solid rgba(160,126,74,.45);border-radius:999px;
  background:linear-gradient(180deg,#fffaf0,#f1e2c6);color:#6c5233;font:700 20px/27px "KaiTi",serif;cursor:pointer;z-index:5;
  box-shadow:0 2px 5px rgba(70,50,25,.15),inset 0 1px 0 #fff;transition:transform .14s,background .14s,box-shadow .14s}
.tw-diary-sheet .spg-diary-arrow[aria-label="前一天"]{left:8px}
.tw-diary-sheet .spg-diary-arrow[aria-label="后一天"]{right:8px}
.tw-diary-sheet .spg-diary-arrow:hover:not(:disabled){background:#fff7e2;transform:translateY(-1px);box-shadow:0 3px 7px rgba(70,50,25,.2),inset 0 1px 0 #fff}
.tw-diary-sheet .spg-diary-arrow:active:not(:disabled){transform:translateY(0) scale(.96)}
.tw-diary-sheet .spg-diary-arrow:disabled{opacity:.3;filter:saturate(.5);cursor:default;box-shadow:none}
.tw-diary-sheet .spg-diary-arrow:focus-visible{outline:2px dashed #7f9052;outline-offset:2px}
.tw-diary-sheet .spg-diary-edge{position:absolute;top:0;bottom:0;width:38px;padding:0;border:0;background:transparent;cursor:pointer;z-index:3}
.tw-diary-sheet .spg-diary-edge[aria-label="前一天"]{left:0}
.tw-diary-sheet .spg-diary-edge[aria-label="后一天"]{right:0}
.tw-diary-sheet .spg-diary-edge[aria-label="前一天"]:hover:not(:disabled){background:linear-gradient(90deg,rgba(150,110,60,.09),transparent)}
.tw-diary-sheet .spg-diary-edge[aria-label="后一天"]:hover:not(:disabled){background:linear-gradient(270deg,rgba(150,110,60,.09),transparent)}
.tw-diary-sheet .spg-diary-edge:disabled{cursor:default}
.tw-diary-footmark{position:absolute;right:11px;bottom:34px;z-index:4;writing-mode:vertical-rl;font-family:"KaiTi",serif;font-size:10px;letter-spacing:.28em;color:rgba(120,90,55,.42);pointer-events:none}
/* 旧手账兜底内容嵌进统一书壳（V7 时走内嵌舞台） */
.tw-journal-embed{position:relative;display:flex;flex-direction:column;gap:5px;width:100%;height:100%;min-height:0;overflow-y:auto;padding:0 2px 2px}
.tw-journal-embed .tw-journal-paper{flex:0 0 auto}

@media (max-height: 560px){
  .tw-diary-book{padding:10px 12px 8px 30px;border-radius:13px}
  .tw-diary-page{padding:8px 12px 5px 10px;box-shadow:inset 0 0 48px rgba(112,78,32,.17),inset 0 0 0 1px rgba(255,255,255,.55),0 0 0 1px rgba(64,44,22,.55),4px 4px 0 #d7c59f,8px 8px 0 #c7b184,12px 14px 18px rgba(0,0,0,.35)}
  .tw-diary-rings{top:36px;bottom:26px}
  .tw-diary-ribbon{height:60px}
  .tw-diary-head{padding:0 2px 2px 2px;align-items:flex-start}
  .tw-diary-head-r{gap:5px;padding-top:2px}
  .tw-diary-kicker{font-size:10px;letter-spacing:.18em}
  .tw-diary-title{font-size:25px}
  .tw-diary-sub{display:none}
  .tw-diary-seal{width:36px;height:36px;font-size:9.5px}
  .tw-diary-seal:before{inset:3px}
  .tw-diary-x{width:28px;height:28px;font-size:18px;line-height:26px}
  .tw-diary-sound{width:28px;height:28px;font-size:13px}
  .tw-diary-sheet{padding:0 0 3px}
  .tw-diary-foot{min-height:27px;padding-top:1px}
  .tw-diary-turn{height:24px;font-size:11px;padding:0 8px}
  .tw-diary-turn i{font-size:14px}
  .tw-diary-pageno b{font-size:16px}
  .tw-diary-pageno i{font-size:8.5px}
  .tw-diary-sheet .spg-diary-top{padding:0 3px 2px}
  .tw-diary-sheet .spg-diary-kicker{font-size:12px}
  .tw-diary-sheet .spg-diary-meta{font-size:8px;gap:2px 4px}
  .tw-diary-sheet .spg-diary-week,.tw-diary-sheet .spg-diary-style,.tw-diary-sheet .spg-diary-count{padding:0 6px;font-size:8px}
  .tw-diary-sheet .spg-diary-paper{padding:22px 26px 31px;background:
    radial-gradient(100% 80% at 12% 0%,rgba(255,253,245,.94),rgba(255,253,245,0) 55%),
    repeating-linear-gradient(0deg,rgba(120,90,50,.05) 0 1px,transparent 1px 25px),
    linear-gradient(170deg,#fffaf0,#f9efdc 55%,#f2e3c7)}
  .tw-diary-sheet .spg-diary-paper:before{left:26px;top:12px;width:74px;height:17px}
  .tw-diary-sheet .spg-diary-paper:after{left:22px;top:12px;bottom:12px}
  .tw-diary-sheet .spg-diary-date{font-size:13px;padding:1px 11px}
  .tw-diary-sheet .spg-diary-body{font-size:13px;line-height:1.85;margin-top:7px;padding:0 2px}
  .tw-diary-sheet .spg-diary-sign{bottom:4px;font-size:8px;padding:1px 8px}
  .tw-diary-sheet .spg-diary-arrow{width:30px;height:25px;font-size:17px;bottom:2px;line-height:23px}
  .tw-diary-sheet .spg-diary-arrow[aria-label="前一天"]{left:5px}
  .tw-diary-sheet .spg-diary-arrow[aria-label="后一天"]{right:5px}
  .tw-diary-sheet .spg-diary-blanknote{font-size:9px;margin-top:2px;padding:1px 9px}
  .tw-diary-footmark{display:none}
}
@media (max-width: 620px){
  .tw-diary-book{padding-left:25px}
  .tw-diary-rings{left:5px;width:24px}
  .tw-diary-title{font-size:26px}
  .tw-diary-seal{width:40px;height:40px;font-size:10px}
  .tw-diary-sheet .spg-diary-paper{padding-left:26px;padding-right:26px}
  .tw-diary-sheet .spg-diary-paper:before{left:22px}
  .tw-diary-sheet .spg-diary-paper:after{left:18px}
}
@media (prefers-reduced-motion: reduce){
  .tw-diary-veil,.tw-diary-veil:before,.tw-diary-book,.tw-diary-grain,.tw-diary-glow,.tw-diary-flip:before,.tw-diary-dust i,
  .tw-diary-sheet .spg-diary-p,.tw-diary-sheet .spg-diary-sign,.tw-diary-sheet .spg-diary-body.spg-diary-fresh,.tw-diary-ribbon,
  .tw-diary-seal,.tw-diary-x,.tw-diary-sheet .spg-diary-arrow{animation:none!important;transition:none!important}
  .tw-diary-veil:before,.tw-diary-glow{opacity:.55}
  .tw-diary-dust{display:none}
  .tw-diary-flip{display:none}
}


/* ═════════════ V9 · 海盐手账：清爽白日梦，把日记本变成一本好看的杂志手账 ═════════════ */
.tw-diary-veil{
  background:
    radial-gradient(ellipse at 50% 10%,rgba(152,215,255,.30),transparent 46%),
    radial-gradient(ellipse at 50% 46%,rgba(22,52,84,.32),rgba(7,17,32,.94) 78%);
}
.tw-diary-veil:before{
  background:
    radial-gradient(circle at 15% 20%,rgba(255,255,255,.9) 0 1.3px,transparent 2px),
    radial-gradient(circle at 76% 16%,rgba(255,224,140,.9) 0 1.6px,transparent 2.4px),
    radial-gradient(circle at 88% 66%,rgba(159,216,245,.85) 0 1.4px,transparent 2.2px),
    radial-gradient(circle at 26% 80%,rgba(255,255,255,.7) 0 1px,transparent 1.8px),
    radial-gradient(circle at 58% 88%,rgba(255,224,140,.8) 0 1.4px,transparent 2px);
  background-size:240px 220px,310px 280px,260px 300px,220px 260px,340px 300px;
}
.tw-diary-book{
  background:
    radial-gradient(circle at 14% 16%,rgba(255,255,255,.22) 0 1.3px,transparent 2.2px) 0 0/46px 44px,
    radial-gradient(circle at 72% 26%,rgba(255,215,120,.42) 0 1.7px,transparent 2.7px) 0 0/73px 66px,
    radial-gradient(circle at 42% 80%,rgba(143,211,244,.35) 0 1.4px,transparent 2.4px) 0 0/58px 56px,
    linear-gradient(148deg,#3b6a94 0%,#2b4f74 34%,#1c3858 68%,#122842 100%);
  box-shadow:0 34px 80px rgba(2,14,30,.68),0 8px 20px rgba(2,14,30,.45),inset 0 1px 0 rgba(227,245,255,.42),inset 0 -2px 0 rgba(5,18,35,.38);
}
.tw-diary-book:before{box-shadow:inset 0 0 26px rgba(5,19,36,.35),inset 0 0 0 1px rgba(218,241,255,.16);border-color:rgba(198,230,255,.28)}
.tw-diary-book:after{background:radial-gradient(ellipse at 50% 45%,rgba(108,179,225,.22),transparent 65%)}
.tw-diary-stitch{border-top-color:rgba(196,229,255,.42);border-bottom-color:rgba(196,229,255,.22)}
.tw-diary-rings i{background:linear-gradient(180deg,#fff6c9 0%,#ffd168 28%,#e9a93a 62%,#b87820 100%);box-shadow:0 2px 5px rgba(2,14,30,.55),inset 0 1px 0 rgba(255,255,255,.9)}
.tw-diary-ribbon{background:linear-gradient(180deg,#ff8272 0%,#ff5f65 45%,#da3f57 100%);box-shadow:0 5px 12px rgba(28,5,10,.45)}
.tw-diary-page{
  border-radius:14px 18px 18px 14px;
  background:
    radial-gradient(circle at 20px 20px,rgba(47,127,193,.13) 1.15px,transparent 1.7px) 0 0/23px 23px,
    radial-gradient(75% 64% at 94% 0%,rgba(159,216,245,.34),transparent 68%),
    radial-gradient(52% 46% at 2% 100%,rgba(255,209,102,.22),transparent 70%),
    linear-gradient(165deg,#fffefb 0%,#fbfdff 50%,#eef8ff 100%);
  box-shadow:0 0 0 1px rgba(164,209,240,.55),5px 5px 0 #cfe5f7,9px 9px 0 #b9d8f0,15px 16px 26px rgba(1,12,27,.55);
}
.tw-diary-page:before{background:linear-gradient(90deg,rgba(19,52,86,.26),rgba(19,52,86,.05) 40%,transparent 70%)}
.tw-diary-grain{opacity:.22;background:
  radial-gradient(circle at 25% 25%,rgba(47,127,193,.18) 0 1px,transparent 1.4px),
  radial-gradient(circle at 70% 60%,rgba(255,107,91,.12) 0 1px,transparent 1.4px);
  background-size:29px 31px,37px 43px}
.tw-diary-glow{background:radial-gradient(42% 36% at 86% 4%,rgba(255,231,164,.72),transparent 70%),radial-gradient(40% 40% at 8% 96%,rgba(143,211,244,.31),transparent 72%);opacity:.9}
.tw-diary-head{padding:0 2px 4px 3px;align-items:center}
.tw-diary-kicker{font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:11.5px;font-weight:700;letter-spacing:.14em;color:#2d78b8;gap:5px}
.tw-diary-kicker:before{content:"✦";font-size:10px;color:#ffb63d}
.tw-diary-title{font-family:"Microsoft YaHei UI","Microsoft YaHei","PingFang SC",sans-serif;font-size:29px;font-weight:800;line-height:1.16;letter-spacing:.005em;color:#18304c;text-shadow:none}
.tw-diary-sub{font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:11.5px;font-weight:500;letter-spacing:.02em;color:#5f748d;line-height:1.5}
.tw-diary-head-r{gap:7px;padding-top:0}
.tw-diary-seal{
  width:54px;height:54px;background:radial-gradient(circle at 34% 26%,#ff8d78,#ff5f62 54%,#db3f59 100%);
  border:2px solid #fff6e7;color:#fffdf3;font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:12.5px;font-weight:800;letter-spacing:.02em;
  box-shadow:0 4px 12px rgba(163,36,54,.42),inset 0 1px 2px rgba(255,236,220,.6),inset 0 -3px 6px rgba(118,15,34,.32);transform:rotate(6deg)
}
.tw-diary-seal:before{border-color:rgba(255,244,225,.78);inset:4px}
.tw-diary-seal:after{display:none}
.tw-diary-sound,.tw-diary-x{width:32px;height:32px;background:#fff;border:1.5px solid rgba(47,127,193,.35);color:#2b5f8d;box-shadow:0 2px 6px rgba(20,61,98,.15),inset 0 1px 0 #fff}
.tw-diary-sound:hover,.tw-diary-x:hover{background:#eaf6ff;border-color:#7fc5ee;color:#1d5d92}
.tw-diary-sound-off{color:#9aa9ba;background:#f3f8fc}
.tw-diary-sound-off:after{background:#a4b7c9}
.tw-diary-sheet{flex:1 1 0;min-height:0;padding:0 2px 3px}
.tw-diary-foot{padding:2px 2px 0;min-height:35px}
.tw-diary-turn{height:32px;padding:0 12px;border-radius:999px;border:1.5px solid rgba(47,127,193,.28);background:#fff;color:#225b8d;font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:12px;font-weight:700;letter-spacing:.02em;box-shadow:0 2px 5px rgba(26,72,112,.10)}
.tw-diary-turn:hover:not(:disabled){background:#e9f6ff;border-color:#7fc5ee;box-shadow:0 3px 8px rgba(26,72,112,.16)}
.tw-diary-turn:disabled{opacity:.34}
.tw-diary-turn:focus-visible,.tw-diary-sound:focus-visible,.tw-diary-x:focus-visible{outline:2px dashed #2f7fc1;outline-offset:2px}
.tw-diary-pageno b{font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:17px;font-weight:800;letter-spacing:.08em;color:#1c4068}
.tw-diary-pageno b:before,.tw-diary-pageno b:after{color:#8fb3d0}
.tw-diary-pageno i{font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:9.5px;font-weight:500;color:#6c85a0;letter-spacing:.03em}
.tw-diary-nav-shared .spg-diary-arrow{display:none!important}
.tw-diary-sheet .spg-diary-page{position:relative;flex:1 1 auto;min-height:0;display:flex;flex-direction:column;gap:2px}
.tw-diary-sheet .spg-diary-top{padding:0 3px 4px;align-items:center;gap:8px}
.tw-diary-sheet .spg-diary-kicker{font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:12px;font-weight:700;letter-spacing:.02em;color:#2f6fa6;gap:4px}
.tw-diary-sheet .spg-diary-kicker:before{content:"✎";font-size:12px;color:#ff6b5b;transform:rotate(-8deg)}
.tw-diary-sheet .spg-diary-meta{gap:4px;font-size:10px;font-weight:600}
.tw-diary-sheet .spg-diary-week,.tw-diary-sheet .spg-diary-style,.tw-diary-sheet .spg-diary-count{padding:2px 8px;border-radius:999px;line-height:1.4;border:1px solid transparent}
.tw-diary-sheet .spg-diary-week{background:#e8f5ff;border-color:#b9e0f7;color:#246a9f}
.tw-diary-sheet .spg-diary-style{background:#fff0ea;border-color:#ffd1c5;color:#bb5946}
.tw-diary-sheet .spg-diary-count{background:#fff7d9;border-color:#ffe7a3;color:#96702a}
.tw-diary-sheet .spg-diary-paper{
  position:relative;flex:1 1 auto;min-height:0;display:flex;flex-direction:column;gap:2px;padding:15px 22px 14px;
  border:1px solid rgba(122,183,224,.36);border-radius:16px;
  background:
    radial-gradient(circle at 18px 18px,rgba(47,127,193,.105) 1.1px,transparent 1.6px) 0 0/22px 22px,
    linear-gradient(180deg,#ffffff 0%,#fbfdff 100%);
  box-shadow:0 10px 26px rgba(24,74,120,.11),inset 0 1px 0 #fff;overflow:hidden;
}
.tw-diary-sheet .spg-diary-paper:before{
  content:"";position:absolute;left:26px;top:-9px;width:74px;height:19px;border-radius:2px;
  background:repeating-linear-gradient(90deg,rgba(255,255,255,.55) 0 5px,rgba(255,255,255,0) 5px 10px),linear-gradient(180deg,#a9dcf8,#7cc5ef);
  box-shadow:0 2px 4px rgba(31,93,140,.16);transform:rotate(-3deg);opacity:.9;z-index:4;
}
.tw-diary-sheet .spg-diary-paper:after{display:none}
.tw-diary-sheet .spg-diary-date{
  position:relative;z-index:3;align-self:flex-start;flex:0 0 auto;margin:0 0 2px 1px;padding:0;border:0;background:none;box-shadow:none;
  font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:29px;font-weight:800;line-height:1.1;letter-spacing:0;color:#17304d;text-shadow:none;
}
.tw-diary-sheet .spg-diary-date:after{content:"";display:block;width:38px;height:3px;margin-top:5px;border-radius:3px;background:linear-gradient(90deg,#ff6b5b,#ffd166)}
.tw-diary-sheet .spg-diary-writing{z-index:3;flex:0 0 auto;padding:6px 2px;color:#7087a0;font-size:12px}
.tw-diary-sheet .spg-diary-layout{position:relative;z-index:2;display:flex;flex:1 1 auto;min-height:0;gap:16px;align-items:stretch}
.tw-diary-sheet .spg-diary-main{position:relative;display:flex;flex:1 1 auto;flex-direction:column;min-width:0;min-height:0;padding:2px 2px 0 1px}
.tw-diary-sheet .spg-diary-body{
  flex:1 1 auto;min-height:0;overflow-y:auto;padding:3px 3px 2px;margin:0;font-family:"Microsoft YaHei UI","Microsoft YaHei","PingFang SC",sans-serif;
  font-size:16.5px;font-weight:500;line-height:1.95;letter-spacing:.012em;color:#22374f;text-shadow:none;scrollbar-width:thin;scrollbar-color:#b7d9ee transparent;
}
.tw-diary-sheet .spg-diary-body.spg-diary-center{display:flex;flex-direction:column;justify-content:center}
.tw-diary-sheet .spg-diary-p{margin:0 0 9px;max-width:100%;overflow-wrap:anywhere}
.tw-diary-sheet .spg-diary-p:last-child{margin-bottom:0}
.tw-diary-sheet .spg-diary-body .spg-diary-p:first-child{color:#152c45}
.tw-diary-sheet .spg-diary-body.spg-diary-short{
  display:flex;flex-direction:column;justify-content:center;align-items:flex-start;padding:10px 4px 8px;gap:2px;
  font-size:25px;font-weight:800;line-height:1.72;letter-spacing:.01em;color:#152e49;
}
.tw-diary-sheet .spg-diary-body.spg-diary-short .spg-diary-p{margin-bottom:4px;position:relative;padding-left:22px}
.tw-diary-sheet .spg-diary-body.spg-diary-short .spg-diary-p:before{content:"“";position:absolute;left:-2px;top:-5px;font-size:44px;line-height:1;color:#8cd0f1;font-family:Georgia,serif;font-weight:400}
.tw-diary-sheet .spg-diary-body.spg-diary-short .spg-diary-p:last-child:after{content:"”";font-size:34px;line-height:.6;color:#8cd0f1;font-family:Georgia,serif;font-weight:400;vertical-align:-8px;margin-left:3px}
.tw-diary-sheet .spg-diary-sign{
  position:static;align-self:flex-start;flex:0 0 auto;margin-top:auto;margin-bottom:2px;margin-left:2px;padding:5px 13px 4px;border-radius:999px;border:0;
  background:linear-gradient(180deg,#e9f6ff,#d8efff);color:#236b9e;font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:11px;font-weight:700;letter-spacing:.04em;
  box-shadow:0 2px 4px rgba(40,104,152,.13);transform:rotate(-1.5deg);opacity:1;filter:none;mix-blend-mode:normal;
}
.tw-diary-sheet .spg-diary-emptyart{flex:1 1 auto;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;margin-top:-16px}
.tw-diary-sheet .spg-diary-emptyart-bubble{display:inline-flex;align-items:center;justify-content:center;width:112px;height:76px;border-radius:34px 34px 34px 12px;border:2px dashed #9fd3ef;background:linear-gradient(160deg,#f3fbff,#e2f4ff);color:#3273a2;font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:22px;font-weight:800;letter-spacing:.05em;transform:rotate(-5deg);box-shadow:0 7px 16px rgba(30,96,140,.10);position:relative}
.tw-diary-sheet .spg-diary-emptyart-bubble:after{content:"";position:absolute;left:14px;bottom:-8px;width:14px;height:14px;background:#e6f6ff;border-left:2px dashed #9fd3ef;border-bottom:2px dashed #9fd3ef;transform:rotate(-28deg);border-radius:0 0 0 4px}
.tw-diary-sheet .spg-diary-emptyart-cap{font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:11px;font-weight:600;color:#7191aa;letter-spacing:.04em}
.tw-diary-sheet .spg-diary-side{display:flex;flex:0 0 226px;flex-direction:column;gap:8px;min-height:0;padding:1px 0 1px 1px;z-index:3}
.tw-diary-sheet .spg-diary-award{
  display:flex;flex-direction:column;gap:1px;padding:8px 11px 7px;border-radius:12px;border:1px solid #ffe0a1;
  background:linear-gradient(135deg,#fff9e3,#fff1c8);box-shadow:0 3px 9px rgba(160,113,25,.12);transform:rotate(.6deg);
}
.tw-diary-sheet .spg-diary-award small,.tw-diary-sheet .spg-diary-fortune small,.tw-diary-sheet .spg-diary-moodbox > small{
  display:block;font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:9.5px;font-weight:700;letter-spacing:.1em;color:#9a7734;line-height:1.4;
}
.tw-diary-sheet .spg-diary-award b{font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:16px;font-weight:800;line-height:1.35;color:#594116;letter-spacing:.01em}
.tw-diary-sheet .spg-diary-fortune{
  display:flex;flex-direction:column;gap:2px;padding:9px 11px 8px;border-radius:12px;border:1px solid #a7dbf7;
  background:linear-gradient(135deg,#eaf8ff,#d8f1ff);box-shadow:0 3px 9px rgba(24,99,148,.12);transform:rotate(-.6deg);
}
.tw-diary-sheet .spg-diary-fortune small{color:#2c7dae}
.tw-diary-sheet .spg-diary-fortune b{font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:14px;font-weight:700;line-height:1.55;color:#164a70}
.tw-diary-sheet .spg-diary-moodbox{
  display:flex;flex-direction:column;gap:5px;padding:8px 8px 8px;border-radius:12px;border:1px dashed #9fd3f1;background:rgba(249,253,255,.95);box-shadow:0 3px 9px rgba(24,99,148,.07);
}
.tw-diary-sheet .spg-diary-moodbox > small{color:#5280a3;margin-left:2px}
.tw-diary-sheet .spg-diary-moodbar{display:flex;gap:3px;align-items:stretch;justify-content:space-between}
.tw-diary-sheet .spg-diary-mood{
  display:flex;flex:1 1 0;flex-direction:column;align-items:center;justify-content:center;gap:1px;min-width:0;padding:4px 1px 3px;border:1px solid transparent;border-radius:9px;
  background:transparent;color:#61758b;font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;cursor:pointer;transition:transform .16s,background .16s,border-color .16s,box-shadow .16s;
}
.tw-diary-sheet .spg-diary-mood:hover{background:#eff9ff;border-color:#c4e5f8;transform:translateY(-1px)}
.tw-diary-sheet .spg-diary-mood:focus-visible{outline:2px dashed #2f7fc1;outline-offset:1px}
.tw-diary-sheet .spg-diary-mood-emoji{display:block;font-size:19px;line-height:1.05;filter:saturate(.85);transition:transform .16s,filter .16s}
.tw-diary-sheet .spg-diary-mood-label{display:block;font-style:normal;font-size:9px;line-height:1.25;white-space:nowrap;letter-spacing:0}
.tw-diary-sheet .spg-diary-mood-on{background:linear-gradient(180deg,#e7f7ff,#d5efff);border-color:#73bfe9;color:#164f78;box-shadow:0 2px 6px rgba(38,121,175,.2);transform:translateY(-1px) rotate(-1.5deg)}
.tw-diary-sheet .spg-diary-mood-on .spg-diary-mood-emoji{transform:scale(1.14) rotate(4deg);filter:saturate(1.08)}
.tw-diary-sheet .spg-diary-moodstamp{
  display:inline-flex;align-self:flex-start;align-items:center;gap:4px;margin-left:2px;padding:3px 10px 3px 8px;border-radius:999px;
  background:linear-gradient(135deg,#fff0f4,#ffe1ea);border:1px solid #ffc1d2;color:#b74761;font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:11px;font-weight:700;
  animation:tw-diary-moodpop .28s cubic-bezier(.2,1.35,.4,1) both;
}
.tw-diary-sheet .spg-diary-moodstamp span{font-size:16px;line-height:1}
.tw-diary-sheet .spg-diary-backtip{
  margin-top:auto;display:flex;gap:5px;align-items:flex-start;padding:7px 9px;border-radius:10px;border:1px dashed #c3e2f5;background:rgba(241,250,255,.9);
  font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:10.5px;line-height:1.55;color:#6383a0;letter-spacing:.01em;
}
.tw-diary-sheet .spg-diary-backtip span{font-size:14px;line-height:1.1;color:#ff6b5b;font-weight:700}
@keyframes tw-diary-moodpop{0%{opacity:0;transform:scale(.7) rotate(-8deg)}100%{opacity:1;transform:scale(1) rotate(0)}}
.tw-diary-blanknote{background:linear-gradient(135deg,#eaf7ff,#d9f0ff);border:1px dashed #8fccef;color:#25658f;font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-weight:600;box-shadow:0 3px 8px rgba(30,106,157,.12);border-radius:999px;padding:5px 15px;font-size:11px}
.tw-diary-sheet .spg-diary-arrow{background:#fff;color:#2a6b9f;border:1.5px solid #a8d9f4;box-shadow:0 2px 6px rgba(20,70,110,.16)}
.tw-diary-page .spg-diary-edge:before,.tw-diary-page .spg-diary-edge:after{background:rgba(47,127,193,.06)}
@media (max-height: 560px){
  .tw-diary-head{padding:0 2px 2px 2px}
  .tw-diary-title{font-size:24px}
  .tw-diary-kicker{font-size:10.5px}
  .tw-diary-seal{width:42px;height:42px;font-size:10.5px}
  .tw-diary-sound,.tw-diary-x{width:28px;height:28px}
  .tw-diary-sheet .spg-diary-paper{padding:10px 16px 10px;border-radius:13px}
  .tw-diary-sheet .spg-diary-date{font-size:23px;margin-bottom:0}
  .tw-diary-sheet .spg-diary-date:after{width:30px;height:2px;margin-top:3px}
  .tw-diary-sheet .spg-diary-top{padding-bottom:2px}
  .tw-diary-sheet .spg-diary-layout{gap:11px}
  .tw-diary-sheet .spg-diary-body{font-size:14.5px;line-height:1.8;padding:2px 2px 0}
  .tw-diary-sheet .spg-diary-body.spg-diary-short{font-size:20px;line-height:1.6}
  .tw-diary-sheet .spg-diary-side{flex-basis:188px;gap:5px}
  .tw-diary-sheet .spg-diary-award{padding:5px 9px 5px}
  .tw-diary-sheet .spg-diary-award b{font-size:13.5px}
  .tw-diary-sheet .spg-diary-fortune{padding:6px 9px 5px}
  .tw-diary-sheet .spg-diary-fortune b{font-size:12px;line-height:1.45}
  .tw-diary-sheet .spg-diary-moodbox{padding:5px 6px 5px;gap:3px}
  .tw-diary-sheet .spg-diary-mood{padding:2px 1px 2px}
  .tw-diary-sheet .spg-diary-mood-emoji{font-size:16px}
  .tw-diary-sheet .spg-diary-mood-label{font-size:8.5px}
  .tw-diary-sheet .spg-diary-moodstamp{margin-top:1px;padding:1px 7px 1px 6px;font-size:10px}
  .tw-diary-sheet .spg-diary-backtip{display:none}
  .tw-diary-sheet .spg-diary-sign{padding:3px 9px 2px;font-size:10px}
  .tw-diary-foot{min-height:35px;padding-top:1px}
  .tw-diary-turn{height:32px;font-size:12px;padding:0 10px}
  .tw-diary-pageno b{font-size:15px}
  .tw-diary-pageno i{font-size:8.5px}
  .tw-diary-blanknote{padding:3px 11px;font-size:10px}
}
@media (max-width: 700px){
  .tw-diary-sheet .spg-diary-layout{flex-direction:column;gap:7px;overflow-y:auto}
  .tw-diary-sheet .spg-diary-main{flex:0 0 auto;min-height:auto}
  .tw-diary-sheet .spg-diary-side{flex:0 0 auto;width:100%;display:grid;grid-template-columns:1fr 1fr;gap:6px;padding:0}
  .tw-diary-sheet .spg-diary-award,.tw-diary-sheet .spg-diary-fortune{min-height:0}
  .tw-diary-sheet .spg-diary-moodbox{grid-column:1/-1}
  .tw-diary-sheet .spg-diary-backtip{display:none}
  .tw-diary-sheet .spg-diary-body{flex:none;overflow:visible}
}
@media (prefers-reduced-motion: reduce){
  .tw-diary-sheet .spg-diary-mood,.tw-diary-sheet .spg-diary-mood-emoji,.tw-diary-sheet .spg-diary-moodstamp{animation:none!important;transition:none!important}
  .tw-diary-sound,.tw-diary-x,.tw-diary-turn{transition:none!important}
}

/* ── V9.1 日记页：鲨猪本猪 + 本周集章 + 小日期贴 ── */
.tw-diary-sheet .spg-diary-mainfoot{position:relative;z-index:3;display:flex;align-items:stretch;gap:8px;flex:0 0 auto;margin-top:6px}
.tw-diary-sheet .spg-diary-mainfoot .spg-diary-bongo{margin-top:0;align-self:flex-end;min-height:0}
.tw-diary-sheet .spg-diary-coupon{position:relative;flex:1 1 auto;min-width:0;display:flex;flex-direction:column;justify-content:center;gap:0;padding:8px 11px 7px 14px;border:1.5px dashed #bcd5e7;border-radius:10px;
  background:linear-gradient(165deg,#fffef8 0%,#f5fbff 100%);box-shadow:0 4px 10px rgba(26,80,116,.08);transform:rotate(.5deg);overflow:hidden}
.tw-diary-sheet .spg-diary-coupon:before{content:"";position:absolute;left:6px;top:8px;bottom:8px;border-left:1px dashed #c6dcec}
.tw-diary-sheet .spg-diary-coupon small{font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:9.5px;font-weight:700;letter-spacing:.1em;color:#d15d4f;line-height:1.5}
.tw-diary-sheet .spg-diary-coupon b{font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:12.5px;font-weight:800;color:#244d70;line-height:1.55;margin-bottom:1px}
.tw-diary-sheet .spg-diary-coupon span{font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:11px;font-weight:600;color:#42698b;line-height:1.55}
.tw-diary-sheet .spg-diary-coupon span:before{content:"· ";color:#ff6b5b}
.tw-diary-sheet .spg-diary-coupon i{font-style:normal;font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:8.5px;color:#8ea6bb;margin-top:2px;letter-spacing:.02em;line-height:1.4}
.tw-diary-kicker{gap:6px}
.tw-diary-kicker:before{display:none}
.tw-diary-mini{display:inline-block;width:22px;height:22px;border-radius:50%;object-fit:cover;object-position:center 34%;background:#eaf6ff;border:1.5px solid #fff;box-shadow:0 1px 4px rgba(20,70,108,.2);flex:0 0 auto}
.tw-diary-sheet .spg-diary-date{align-self:flex-start;display:inline-flex;align-items:center;gap:4px;margin:0 0 5px 1px;padding:2px 10px 2px 9px;border-radius:999px;border:1px solid #bfe3f7;background:#eef9ff;
  font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:13px;font-weight:800;line-height:1.35;letter-spacing:.02em;color:#226a9d;box-shadow:0 2px 5px rgba(35,111,158,.08)}
.tw-diary-sheet .spg-diary-date:after{display:none}
.tw-diary-sheet .spg-diary-bongo{position:relative;display:flex;align-items:flex-end;gap:8px;flex:0 0 auto;margin-top:6px;min-height:88px;z-index:3}
.tw-diary-sheet .spg-diary-bongo-btn{position:relative;flex:0 0 auto;width:224px;max-width:48%;padding:0;border:1.5px solid #a9d9f2;border-radius:16px;background:linear-gradient(180deg,#f3fbff,#e2f4ff);overflow:hidden;cursor:pointer;
  box-shadow:0 8px 18px rgba(26,86,127,.14),inset 0 1px 0 #fff;transition:transform .16s,box-shadow .16s;display:block}
.tw-diary-sheet .spg-diary-bongo-btn:hover{transform:translateY(-2px) rotate(-.6deg);box-shadow:0 11px 22px rgba(26,86,127,.2),inset 0 1px 0 #fff}
.tw-diary-sheet .spg-diary-bongo-btn:active{transform:translateY(0) scale(.985)}
.tw-diary-sheet .spg-diary-bongo-btn:focus-visible{outline:2px dashed #2f7fc1;outline-offset:3px}
.tw-diary-sheet .spg-diary-bongo-btn img{display:block;width:100%;height:auto;max-height:128px;object-fit:cover;object-position:center top;pointer-events:none;user-select:none}
.tw-diary-sheet .spg-diary-bongo-cap{position:absolute;left:8px;bottom:7px;padding:2px 8px;border-radius:999px;background:rgba(255,255,255,.9);color:#28648f;font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:9.5px;font-weight:700;line-height:1.4;pointer-events:none;box-shadow:0 1px 3px rgba(27,77,112,.12);z-index:2}
.tw-diary-sheet .spg-diary-bongo-say{position:absolute;left:2px;bottom:calc(100% + 6px);z-index:8;margin:0;padding:6px 10px;border-radius:12px 12px 12px 4px;background:#fff;border:1.5px solid #ffc4d1;color:#b74460;font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:11.5px;font-weight:700;line-height:1.55;white-space:nowrap;
  box-shadow:0 4px 10px rgba(150,56,80,.12);animation:tw-diary-bongopop .22s ease-out both}
.tw-diary-sheet .spg-diary-bongo-say:before{content:"";position:absolute;left:14px;bottom:-7px;width:10px;height:10px;background:#fff;border-left:1.5px solid #ffc4d1;border-bottom:1.5px solid #ffc4d1;transform:rotate(-45deg)}
@keyframes tw-diary-bongopop{0%{opacity:0;transform:translateY(5px) scale(.94)}100%{opacity:1;transform:none}}
.tw-diary-sheet .spg-diary-weekmoods{margin-top:4px;padding-top:5px;border-top:1px dashed #cbe6f6}
.tw-diary-sheet .spg-diary-weekmoods > small{display:block;font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:9px;font-weight:700;letter-spacing:.08em;color:#5b86a7;line-height:1.4}
.tw-diary-sheet .spg-diary-weekrow{display:flex;gap:3px;justify-content:space-between;margin-top:4px}
.tw-diary-sheet .spg-diary-weekday{flex:1 1 0;min-width:0;height:24px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:#f4fafd;border:1px solid #d9edf9;color:#8ca2b7;font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:9.5px;font-weight:700;line-height:1}
.tw-diary-sheet .spg-diary-weekday-now{border-color:#ffb7c8;background:#fff3f6;color:#c04b67;box-shadow:0 0 0 2px rgba(255,187,202,.28)}
.tw-diary-sheet .spg-diary-weekday-on{background:#e6f7ff;border-color:#8bcfec;color:#185e8c;font-size:14px}
.tw-diary-sheet .spg-diary-weekday-on.spg-diary-weekday-now{border-color:#ffb7c8;background:#fff0f5}
@media (max-height: 560px){
  .tw-diary-sheet .spg-diary-mainfoot{gap:6px;margin-top:3px}
  .tw-diary-sheet .spg-diary-coupon{display:none}
  .tw-diary-mini{width:18px;height:18px}
  .tw-diary-sheet .spg-diary-bongo{gap:6px;margin-top:3px;min-height:68px}
  .tw-diary-sheet .spg-diary-bongo-btn{width:168px;border-radius:12px}
  .tw-diary-sheet .spg-diary-bongo-btn img{max-height:94px}
  .tw-diary-sheet .spg-diary-bongo-cap{font-size:8px;padding:1px 6px;left:5px;bottom:4px}
  .tw-diary-sheet .spg-diary-bongo-say{font-size:10px;padding:5px 8px;bottom:calc(100% + 4px)}
  .tw-diary-sheet .spg-diary-weekday{height:20px;font-size:8.5px}
  .tw-diary-sheet .spg-diary-weekday-on{font-size:12px}
  .tw-diary-sheet .spg-diary-weekmoods > small{font-size:8px}
  .tw-diary-sheet .spg-diary-date{font-size:11px;padding:1px 8px;margin-bottom:3px}
}
@media (max-width: 700px){
  .tw-diary-sheet .spg-diary-bongo-btn{width:190px;max-width:55%}
  .tw-diary-sheet .spg-diary-bongo{padding-bottom:2px}
}
@media (prefers-reduced-motion: reduce){
  .tw-diary-sheet .spg-diary-bongo-btn{transition:none!important}
  .tw-diary-sheet .spg-diary-bongo-say{animation:none!important}
}

/* ═════════════ V9.4：日记页辅文字号/对比与 32px 触控统一 ═════════════ */
.tw-diary-kicker{color:#216392}
.tw-diary-sub{color:#4b6179}
.tw-diary-sheet .spg-diary-week,.tw-diary-sheet .spg-diary-style,.tw-diary-sheet .spg-diary-count{font-size:11px}
.tw-diary-sheet .spg-diary-award small,.tw-diary-sheet .spg-diary-fortune small,.tw-diary-sheet .spg-diary-moodbox > small{font-size:11px}
.tw-diary-sheet .spg-diary-award small{color:#76571b}
.tw-diary-sheet .spg-diary-fortune small{color:#1c6795}
.tw-diary-sheet .spg-diary-award b{font-size:16.5px}
.tw-diary-sheet .spg-diary-fortune b{font-size:14.5px;color:#123f61}
.tw-diary-sheet .spg-diary-moodbox > small{color:#35678c}
.tw-diary-sheet .spg-diary-mood{color:#3f566f}
.tw-diary-sheet .spg-diary-mood-label{font-size:11px}
.tw-diary-sheet .spg-diary-mood-on{color:#123f64}
.tw-diary-sheet .spg-diary-moodstamp{font-size:12px}
.tw-diary-sheet .spg-diary-weekmoods > small{font-size:11px;color:#386887}
.tw-diary-sheet .spg-diary-weekday{height:26px;font-size:11px;color:#40566d;border-color:#bcd9eb;background:#f1f8fc}
.tw-diary-sheet .spg-diary-weekday-now{color:#a63b55}
.tw-diary-sheet .spg-diary-weekday-on{font-size:14px;color:#14577f}
.tw-diary-sheet .spg-diary-backtip{font-size:12px;color:#3f627e;line-height:1.55}
.tw-diary-sheet .spg-diary-sign{font-size:12px;color:#1a5b87;background:linear-gradient(180deg,#e4f4ff,#cfeaff)}
.tw-diary-sheet .spg-diary-bongo-cap{font-size:11px;color:#1c5a86}
.tw-diary-sheet .spg-diary-bongo-say{font-size:12.5px}
.tw-diary-sheet .spg-diary-coupon small{font-size:11px;color:#b4403a}
.tw-diary-sheet .spg-diary-coupon b{font-size:13.5px}
.tw-diary-sheet .spg-diary-coupon span{font-size:12.5px;color:#34607f}
.tw-diary-sheet .spg-diary-coupon i{font-size:10.5px;color:#496782}
.tw-diary-pageno i{font-size:11px;color:#45627d}
.tw-diary-pageno b{font-size:18px}
.tw-diary-blanknote{font-size:12px;color:#1e5f8a}
.tw-diary-sheet .spg-diary-coupon{text-align:left;cursor:pointer;font:inherit;appearance:none;transition:transform .16s,border-color .16s,background .16s,box-shadow .16s}
.tw-diary-sheet .spg-diary-coupon:hover{border-color:#74bfe8;background:linear-gradient(165deg,#fffef8,#eef9ff);transform:rotate(.15deg) translateY(-1px);box-shadow:0 6px 13px rgba(26,80,116,.12)}
.tw-diary-sheet .spg-diary-coupon:focus-visible{outline:2px dashed #2f7fc1;outline-offset:2px}
.tw-diary-sheet .spg-diary-coupon-used{border-style:solid;border-color:#e8c36a;background:linear-gradient(165deg,#fffdf1,#fff8da);transform:rotate(-.4deg);padding-right:52px}
.tw-diary-sheet .spg-diary-coupon-stamp{position:absolute;right:10px;top:12px;padding:2px 6px;border:2px solid #bd4250;border-radius:6px;color:#b23745;background:rgba(255,250,240,.82);
  font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:13px;font-weight:800;letter-spacing:.1em;transform:rotate(8deg);opacity:.92;pointer-events:none}
@media (max-height: 560px){
  .tw-diary-sound,.tw-diary-x{width:32px;height:32px}
  .tw-diary-sheet .spg-diary-side{flex-basis:196px}
  .tw-diary-sheet .spg-diary-award small,.tw-diary-sheet .spg-diary-fortune small,.tw-diary-sheet .spg-diary-moodbox > small{font-size:11px}
  .tw-diary-sheet .spg-diary-mood-label{font-size:11px}
  .tw-diary-sheet .spg-diary-weekmoods > small{font-size:11px}
  .tw-diary-sheet .spg-diary-weekday{height:24px;font-size:11px}
  .tw-diary-sheet .spg-diary-moodstamp{font-size:11px}
  .tw-diary-sheet .spg-diary-sign{font-size:11.5px}
  .tw-diary-sheet .spg-diary-bongo-cap{font-size:11px}
  .tw-diary-sheet .spg-diary-bongo-say{font-size:11.5px}
  .tw-diary-pageno i{font-size:11px}
  .tw-diary-pageno b{font-size:17px}
  .tw-diary-blanknote{font-size:11.5px}
.tw-diary-sheet .spg-diary-mood{padding:3px 1px 3px}
}

/* V9.5：签名贴纸改回真实内边距，旧 translateX(-50%) 关键帧会把胶囊拉到纸外 */
.tw-diary-sheet .spg-diary-sign{margin-left:8px;animation:tw-diary-signpop .28s cubic-bezier(.2,1.2,.4,1) both;transform:rotate(-1.5deg)}
.tw-diary-sheet .spg-diary-moodnone{margin-left:2px;padding:3px 0 2px;font-family:"Microsoft YaHei UI","Microsoft YaHei",sans-serif;font-size:12px;font-weight:600;line-height:1.5;color:#42647d;letter-spacing:.01em}
@keyframes tw-diary-signpop{
  0%{opacity:0;transform:translateY(5px) rotate(-4deg) scale(.92)}
  100%{opacity:1;transform:translateY(0) rotate(-1.5deg) scale(1)}
}
`;
