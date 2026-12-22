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

`;
