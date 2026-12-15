    /* ═══════════════ V5 · 鲨猪的慢日子（34-travel-css.js） ═══════════════
     * 只服务 89 TravelWorld（tw- 前缀）；旧 31/87 的 sl- 样式不动。
     * 无页签、无常显标签；所有场景文字只在 hover/focus 的小提示里。 */
    PANEL_CSS += `
.tw-root{position:relative;flex:1 1 auto;min-height:0;width:100%;display:flex;flex-direction:column;align-items:stretch;overflow:hidden;
  background:linear-gradient(180deg,#fbf6ea 0%,#f4ead7 100%);font-family:"Microsoft YaHei UI","Segoe UI",sans-serif;color:#4f3d29;user-select:none}
.tw-root *{box-sizing:border-box}
.tw-root button{font-family:inherit}
.tw-corner{position:absolute;right:10px;top:10px;z-index:14;display:flex;align-items:center;gap:6px}
.tw-sound{width:32px;height:32px;border-radius:50%;border:1px solid rgba(176,146,102,.42);background:rgba(255,253,246,.9);color:#6b5335;
  font-size:15px;line-height:1;cursor:pointer;box-shadow:0 3px 9px rgba(70,50,25,.12);display:flex;align-items:center;justify-content:center;transition:background .16s,transform .16s}
.tw-sound:hover{background:#fffdf6;transform:translateY(-1px)}
.tw-sound.tw-on{background:#fff7e2;border-color:rgba(200,150,80,.7);box-shadow:0 0 0 3px rgba(227,165,90,.16),0 3px 9px rgba(70,50,25,.12)}
.tw-sound:focus-visible{outline:2px dashed rgba(111,131,102,.7);outline-offset:2px}
.tw-stage-wrap{position:relative;width:100%;flex:0 0 auto;overflow:hidden;animation:tw-scene-in .38s cubic-bezier(.2,.8,.3,1) both}
.tw-stage-wrap .v5w{display:block;width:100%;aspect-ratio:16/10;position:relative;overflow:hidden}
.tw-stage-wrap .v5w canvas{display:block}
@keyframes tw-scene-in{0%{opacity:.25;transform:scale(1.012)}100%{opacity:1;transform:none}}
.tw-stage-fallback{position:relative;width:100%;aspect-ratio:16/10;overflow:hidden;background:#f4e8d1}
.tw-stage-fallback-bg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}
.tw-stage-fallback-color{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:72px;background:linear-gradient(160deg,#f8efd9,#e8dcc0)}
.tw-stage-fallback-note{position:absolute;left:50%;bottom:18px;transform:translateX(-50%);background:rgba(255,253,246,.86);border:1px solid rgba(176,146,102,.36);border-radius:999px;padding:5px 13px;font-size:12px;color:#6b5335;white-space:nowrap}
.tw-say{position:absolute;left:50%;bottom:16px;transform:translateX(-50%);z-index:60;max-width:86%;background:rgba(255,253,246,.97);border:1px solid rgba(176,146,102,.46);border-radius:999px;
  padding:7px 16px;font-size:12.5px;line-height:1.5;color:#5a472f;box-shadow:0 8px 22px rgba(70,50,25,.2);animation:tw-say-in .24s ease-out both;text-align:center}
@keyframes tw-say-in{0%{opacity:0;transform:translate(-50%,6px)}100%{opacity:1;transform:translate(-50%,0)}}
.tw-leaf-fly{position:absolute;left:18%;bottom:16%;z-index:35;font-size:26px;pointer-events:none;animation:tw-leaf-fly 1.1s ease-out both}
@keyframes tw-leaf-fly{0%{opacity:0;transform:translate(0,0) rotate(0deg) scale(.7)}18%{opacity:1}100%{opacity:0;transform:translate(26px,-96px) rotate(46deg) scale(1.1)}}

/* ── 浮层通用 ── */
.tw-veil{position:fixed;inset:0;z-index:2147483500;display:flex;align-items:center;justify-content:center;padding:14px;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;
  background:radial-gradient(ellipse at 50% 40%,rgba(58,45,28,.42),rgba(40,30,18,.72));backdrop-filter:blur(3px);animation:tw-veil-in .22s ease-out both;
  font-family:"Microsoft YaHei UI","Segoe UI",sans-serif;color:#4f3d29;user-select:none;-webkit-user-select:none}
.tw-veil *{box-sizing:border-box}
.tw-veil button{font-family:inherit}
@keyframes tw-veil-in{0%{opacity:0}100%{opacity:1}}
.tw-x{position:absolute;right:9px;top:9px;z-index:6;width:28px;height:28px;border-radius:50%;border:1px solid #dcc9a6;background:#fffaf0;color:#6b5335;font-size:17px;line-height:1;cursor:pointer;display:flex;align-items:center;justify-content:center}
.tw-x:hover{background:#f7eedb}
.tw-x:focus-visible{outline:2px dashed rgba(111,131,102,.7);outline-offset:2px}

/* ── 明信片实物 ── */
.tw-postcard-veil{padding:16px}
.tw-pc-modal{position:relative;width:min(600px,100%);max-height:calc(100vh - 32px);overflow-y:auto;overscroll-behavior:contain;display:flex;flex-direction:column;align-items:center;gap:8px;padding:12px 12px 10px;border-radius:16px;
  background:linear-gradient(180deg,rgba(255,253,246,.98),rgba(248,240,224,.98));border:1px solid rgba(176,146,102,.6);box-shadow:0 24px 60px rgba(35,24,12,.45);animation:tw-pop .3s cubic-bezier(.2,.9,.3,1.06) both}
@keyframes tw-pop{0%{opacity:0;transform:translateY(14px) scale(.97)}100%{opacity:1;transform:none}}
.tw-pc{position:relative;width:100%;aspect-ratio:4/3;perspective:1400px;cursor:pointer;outline:none;flex:0 0 auto}
.tw-pc:focus-visible .tw-pc-inner{box-shadow:0 0 0 3px rgba(227,165,90,.45)}
.tw-pc-inner{position:absolute;inset:0;transform-style:preserve-3d;transition:transform .46s cubic-bezier(.3,.8,.3,1);border-radius:10px}
.tw-pc-flipped .tw-pc-inner{transform:rotateY(180deg)}
.tw-pc-face{position:absolute;inset:0;backface-visibility:hidden;-webkit-backface-visibility:hidden;border-radius:10px;overflow:hidden;box-shadow:0 10px 26px rgba(60,42,20,.24),0 1px 0 rgba(255,255,255,.7) inset}
.tw-pc-front{background:linear-gradient(180deg,#fffdf7,#f9f1df);border:1px solid rgba(176,146,102,.42);padding:11px}
.tw-pc-art{position:absolute;left:11px;right:11px;top:11px;bottom:62px;width:calc(100% - 22px);height:calc(100% - 73px);object-fit:cover;border-radius:5px;display:block;box-shadow:0 2px 9px rgba(50,32,12,.16)}
.tw-pc-art-fallback{position:absolute;left:11px;right:11px;top:11px;bottom:62px;border-radius:5px;display:flex;align-items:center;justify-content:center;font-size:44px;color:#b9a47c;background:linear-gradient(160deg,#fbf2dc,#eaddc0)}
.tw-pc-tape{position:absolute;left:50%;top:-9px;z-index:3;width:86px;height:21px;transform:translateX(-50%) rotate(-2.2deg);background:rgba(247,229,184,.82);border-left:1px dashed rgba(170,140,90,.35);border-right:1px dashed rgba(170,140,90,.35);box-shadow:0 2px 5px rgba(70,50,25,.12);pointer-events:none}
.tw-pc-front-body{position:absolute;left:18px;right:96px;bottom:11px}
.tw-pc-city{font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC","SimSun",serif;font-size:27px;font-weight:800;line-height:1.08;color:#4a3a27;letter-spacing:.03em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tw-pc-sentence{margin:3px 0 0;font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC","SimSun",serif;font-size:12.5px;line-height:1.45;color:#6b5335;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.tw-pc-stamp{position:absolute;right:18px;top:18px;z-index:3;width:44px;height:52px;background:#fffdf6;border:1px dashed #b79c74;border-radius:4px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;
  box-shadow:0 3px 8px rgba(60,42,20,.2);transform:rotate(3deg);color:#a65a3d}
.tw-pc-stamp i{font-style:normal;font-size:19px;font-weight:800;line-height:1}
.tw-pc-stamp small{font-size:8px;letter-spacing:.16em;color:#8a7659}
.tw-pc-mark{position:absolute;right:22px;top:64px;z-index:3;width:64px;height:64px;border-radius:50%;border:1.6px solid rgba(150,92,62,.52);color:rgba(150,92,62,.68);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;transform:rotate(-11deg);background:rgba(255,250,240,.3)}
.tw-pc-mark b{font-size:9px;line-height:1.1;max-width:54px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tw-pc-mark small{font-size:8px;opacity:.9}
.tw-pc-back{transform:rotateY(180deg);background:linear-gradient(180deg,#fffdf7,#f7efdc);border:1px solid rgba(176,146,102,.46);padding:20px 24px 16px;display:flex;flex-direction:column;gap:7px;overflow-y:auto}
.tw-pc-back:before{content:"";position:absolute;inset:0;pointer-events:none;opacity:.35;background:repeating-linear-gradient(0deg,transparent 0,transparent 24px,rgba(176,146,102,.16) 25px)}
.tw-pc-back:after{content:"邮";position:absolute;right:28px;bottom:22px;width:86px;height:86px;border-radius:50%;border:2px dashed rgba(150,92,62,.24);display:flex;align-items:center;justify-content:center;font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC",serif;font-size:34px;color:rgba(150,92,62,.2);transform:rotate(-9deg);pointer-events:none}
.tw-pc-back-head{position:relative;display:flex;align-items:baseline;justify-content:space-between;gap:10px;padding-right:30px}
.tw-pc-back-title{font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC",serif;font-size:20px;color:#4a3a27;line-height:1.25}
.tw-pc-back-date{font-size:10px;color:#9a8768;white-space:nowrap}
.tw-pc-note{position:relative;margin:2px 0 0;font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC",serif;font-size:15px;line-height:1.7;color:#58452e;white-space:pre-wrap}
.tw-pc-lines{position:relative;display:flex;flex-direction:column;gap:2px}
.tw-pc-line{margin:0;font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC",serif;font-size:12px;line-height:1.7;color:#77634a}
.tw-pc-chips{position:relative;display:flex;flex-wrap:wrap;gap:5px;margin-top:2px}
.tw-pc-back-away{position:relative;display:inline-flex;align-items:center;gap:5px;margin-top:3px;width:max-content;max-width:100%;padding:2px 9px 2px 3px;border-radius:999px;background:rgba(255,247,230,.82);border:1px dashed rgba(176,146,102,.5)}
.tw-pc-back-away-tag{font-size:9px;font-weight:700;letter-spacing:.08em;color:#8a5a2a;background:#fff1c9;border:1px solid rgba(200,150,80,.46);border-radius:999px;padding:1px 6px;line-height:1.5}
.tw-pc-back-away-date{font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC",serif;font-size:11px;color:#8a7659}
.tw-pc-back-away-doodle{font-style:normal;font-size:14px;line-height:1;transform:rotate(-8deg);color:#b07a48;margin-left:1px}
.tw-pc-chip{display:inline-flex;align-items:center;gap:3px;background:#f6ebd3;border:1px solid rgba(176,146,102,.36);border-radius:999px;padding:2px 8px;font-size:10.5px;color:#6b5335}
.tw-pc-journal{position:relative;margin-top:4px;padding-top:7px;border-top:1px dashed rgba(176,146,102,.46);display:flex;flex-direction:column;gap:4px}
.tw-pc-journal-row{display:flex;gap:8px;font-size:11px;line-height:1.55;color:#6b5335}
.tw-pc-journal-row b{flex:0 0 auto;color:#8a6a45;font-weight:700}
.tw-pc-actions{display:flex;flex-wrap:wrap;gap:7px;justify-content:center;align-items:center;padding:1px 4px}
.tw-pc-btn{border:1px solid rgba(176,146,102,.5);background:#fffdf7;color:#5f4b34;border-radius:999px;padding:5px 14px;font-size:11.5px;font-weight:700;cursor:pointer;box-shadow:0 2px 6px rgba(70,50,25,.08);transition:background .14s,transform .14s}
.tw-pc-btn:hover{background:#fff5e0;transform:translateY(-1px)}
.tw-pc-btn-soft{background:#f5ecd9}
.tw-pc-btn:focus-visible{outline:2px dashed rgba(111,131,102,.7);outline-offset:2px}
.tw-pc-hint{font-size:10px;color:#a08a68;letter-spacing:.04em}
.tw-pc-from-parcel .tw-pc{animation:tw-pc-tear .5s ease-out both}
@keyframes tw-pc-tear{0%{opacity:0;transform:scale(.9) rotate(-2deg)}60%{opacity:1;transform:scale(1.015) rotate(.6deg)}100%{transform:none}}
.tw-unseal{position:absolute;left:50%;top:14px;transform:translateX(-50%);z-index:8;display:flex;align-items:center;gap:6px;background:#fff8e7;border:1px dashed rgba(176,146,102,.7);border-radius:999px;padding:5px 12px;font-size:11px;color:#8a6a45;box-shadow:0 4px 12px rgba(60,42,20,.18);animation:tw-unseal 1.1s ease-out both;pointer-events:none}
.tw-unseal i{font-style:normal;font-size:14px}
@keyframes tw-unseal{0%{opacity:0;transform:translate(-50%,-8px)}25%{opacity:1}100%{opacity:0;transform:translate(-50%,-30px)}}
.tw-keepsake-pop{display:flex;align-items:center;gap:6px;background:#fff6e2;border:1px solid rgba(200,160,100,.5);border-radius:10px;padding:4px 12px;font-size:11px;color:#6b5335;box-shadow:0 3px 8px rgba(70,50,25,.08)}
.tw-keepsake-pop small{color:#a08a68;font-size:9.5px;letter-spacing:.04em}
.tw-keepsake-pop-ico{font-size:15px}
.tw-keepsake-pop em{font-style:normal;color:#9a8768;font-size:10px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:150px}

/* ── 手账书 ── */
.tw-book-veil{padding:12px}
.tw-book{position:relative;width:min(680px,100%);max-height:calc(100vh - 32px);display:flex;flex-direction:column;gap:7px;padding:14px 16px 12px;border-radius:16px;
  background:linear-gradient(180deg,#fffdf7,#f4ead4);border:1px solid rgba(176,146,102,.62);box-shadow:0 24px 60px rgba(35,24,12,.45),inset 0 0 0 1px rgba(255,255,255,.6);animation:tw-pop .3s cubic-bezier(.2,.9,.3,1.06) both}
.tw-book:before{content:"";position:absolute;left:10px;top:0;bottom:0;width:3px;border-radius:2px;background:linear-gradient(180deg,rgba(176,146,102,.28),rgba(176,146,102,.08));pointer-events:none}
.tw-book-head{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:0 30px 2px 2px}
.tw-book-title{font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC",serif;font-size:19px;font-weight:800;color:#4a3a27;letter-spacing:.04em}
.tw-book-stamps{font-size:11px;color:#7c6a50;background:#f8efdc;border:1px solid rgba(176,146,102,.34);border-radius:999px;padding:2px 9px;white-space:nowrap}
.tw-book-stage{position:relative;min-height:330px;max-height:calc(100% - 110px);overflow-y:auto;display:flex;align-items:center;justify-content:center;padding:4px 2px}
.tw-book-stage .tw-pc{max-width:520px;width:min(520px,100%);cursor:default}
.tw-book-foot{display:flex;align-items:center;gap:6px;justify-content:center;flex-wrap:wrap;padding-top:2px}
.tw-book-nav{border:1px solid rgba(176,146,102,.46);background:#fffdf7;color:#5f4b34;border-radius:999px;padding:5px 12px;font-size:11.5px;font-weight:700;cursor:pointer;white-space:nowrap;transition:background .14s,transform .14s}
.tw-book-nav:hover:not(:disabled){background:#fff4de;transform:translateY(-1px)}
.tw-book-nav:disabled{opacity:.36;cursor:default}
.tw-book-btn{border:1px solid rgba(176,146,102,.52);background:#fffdf7;color:#5f4b34;border-radius:999px;padding:5px 12px;font-size:11.5px;font-weight:700;cursor:pointer;white-space:nowrap}
.tw-book-btn:hover{background:#fff4de}
.tw-book-btn-soft{background:#f5ecd9}
.tw-book-count{font-size:11px;color:#8a7659;min-width:44px;text-align:center;letter-spacing:.05em}
.tw-book-stickers{display:flex;align-items:center;justify-content:center;gap:5px;flex-wrap:wrap;padding:1px 4px 0}
.tw-book-sticker{width:24px;height:24px;object-fit:contain;border-radius:6px;background:rgba(255,252,244,.7);border:1px solid rgba(176,146,102,.26);padding:1px;transform:rotate(-3deg)}
.tw-book-sticker:nth-child(even){transform:rotate(3deg)}
.tw-book-sticker-fb{display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:6px;background:#f6ebd3;border:1px solid rgba(176,146,102,.3);font-size:10px;color:#8a6a45}
.tw-old{width:100%;display:flex;flex-direction:column;gap:8px;padding:2px 4px}
.tw-old-title{font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC",serif;font-size:16px;color:#5f4b34}
.tw-old-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(86px,1fr));gap:8px;max-height:340px;overflow-y:auto;padding:2px}
.tw-old-card{display:flex;flex-direction:column;gap:2px;padding:6px;border-radius:10px;background:#fffaf0;border:1px solid rgba(176,146,102,.4);box-shadow:0 2px 6px rgba(70,50,25,.08);transform:rotate(-.7deg)}
.tw-old-card:nth-child(3n){transform:rotate(.8deg)}
.tw-old-img{width:100%;aspect-ratio:1/1;object-fit:cover;border-radius:6px;display:block;background:#f4ead4}
.tw-old-emoji{display:flex;align-items:center;justify-content:center;width:100%;aspect-ratio:1/1;border-radius:6px;background:#f4ead4;font-size:24px}
.tw-old-card b{font-size:10.5px;color:#5f4b34;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tw-old-card small{font-size:8.5px;color:#9a8768}
.tw-empty{font-size:12px;color:#9a8768;padding:30px 10px;text-align:center}

/* ── 小生灵柜 ── */
.tw-cab-veil{padding:12px}
.tw-cab{position:relative;width:min(690px,100%);max-height:calc(100vh - 32px);overflow-y:auto;overscroll-behavior:contain;display:flex;flex-direction:column;gap:8px;padding:13px 14px 12px;border-radius:16px;
  background:linear-gradient(180deg,#fffdf7,#f3e8d1);border:1px solid rgba(176,146,102,.62);box-shadow:0 24px 60px rgba(35,24,12,.45);animation:tw-pop .3s cubic-bezier(.2,.9,.3,1.06) both}
.tw-cab-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:0 32px 0 2px;flex-wrap:wrap}
.tw-cab-title{font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC",serif;font-size:19px;font-weight:800;color:#4a3a27;letter-spacing:.04em}
.tw-cab-up{display:inline-flex;align-items:center;gap:4px;font-size:10.5px;font-weight:700;color:#8a5a2a;background:#fff2d0;border:1px solid rgba(200,150,80,.55);border-radius:999px;padding:2px 9px 2px 4px;box-shadow:0 0 0 3px rgba(227,165,90,.1)}
.tw-cab-up-img{width:22px;height:22px;object-fit:contain;border-radius:50%;background:#fffaf0}
.tw-cab-body{display:flex;gap:10px;align-items:stretch;min-height:0}
.tw-cab-shelves{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:8px;max-height:470px;overflow-y:auto;padding-right:2px}
.tw-cab-shelf{border-radius:10px;padding:5px 7px 7px;background:linear-gradient(180deg,rgba(228,203,165,.55),rgba(196,163,120,.55));border:1px solid rgba(140,106,68,.42);box-shadow:inset 0 1px 0 rgba(255,245,225,.55),0 3px 8px rgba(70,50,25,.1);position:relative}
.tw-cab-shelf:after{content:"";position:absolute;left:4px;right:4px;bottom:0;height:5px;border-radius:0 0 7px 7px;background:linear-gradient(180deg,#b08859,#8d6a43);opacity:.8}
.tw-cab-shelf-label{font-size:9px;font-weight:700;letter-spacing:.08em;color:#7a5c38;margin:0 1px 3px}
.tw-cab-items{display:grid;grid-template-columns:repeat(8,minmax(0,1fr));gap:4px;padding-bottom:3px}
.tw-cab-shelf-ssr .tw-cab-items{grid-template-columns:repeat(8,minmax(0,1fr))}
.tw-charm{position:relative;display:flex;flex-direction:column;align-items:center;gap:1px;border:0;background:transparent;padding:2px 1px;border-radius:8px;cursor:pointer;min-width:0;transition:background .14s,transform .14s}
.tw-charm:hover{background:rgba(255,250,235,.6);transform:translateY(-1px)}
.tw-charm:focus-visible{outline:2px dashed rgba(111,131,102,.75);outline-offset:1px}
.tw-charm.tw-on{background:rgba(255,248,226,.9);box-shadow:0 0 0 1px rgba(200,150,80,.6)}
.tw-charm-img{width:38px;height:38px;object-fit:contain;display:block;filter:drop-shadow(0 2px 2px rgba(60,40,20,.2))}
.tw-charm-fb{display:flex;align-items:center;justify-content:center;width:38px;height:38px;border-radius:9px;background:#f8efdc;font-size:15px;color:#8a6a45}
.tw-charm.tw-locked .tw-charm-img{filter:brightness(0) saturate(0) opacity(.25);transform:scale(.9)}
.tw-charm.tw-locked .tw-charm-fb{background:#e7d7bb;color:#b9a47c}
.tw-charm-name{font-size:8px;line-height:1.2;color:#5f4b34;text-align:center;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tw-charm.tw-locked .tw-charm-name{color:#9a8768;letter-spacing:.04em}
.tw-charm-n{position:absolute;right:0;top:0;font-style:normal;font-size:7.5px;background:#fff6e2;border:1px solid rgba(200,150,80,.5);border-radius:999px;padding:0 3px;color:#8a5a2a}
.tw-cab-view{flex:0 0 174px;display:flex;flex-direction:column;align-items:center;gap:4px;padding:8px 8px 7px;border-radius:12px;background:linear-gradient(180deg,#fffdf7,#f8f0de);border:1px solid rgba(176,146,102,.44);box-shadow:0 4px 12px rgba(70,50,25,.1);align-self:flex-start;position:sticky;top:0}
.tw-cab-view-art{width:112px;height:112px;display:flex;align-items:center;justify-content:center;border-radius:12px;background:radial-gradient(circle at 50% 45%,#fff8e8,#f2e6cf);border:1px solid rgba(176,146,102,.3)}
.tw-cab-view-img{width:100%;height:100%;object-fit:contain;display:block}
.tw-cab-view-art.tw-locked .tw-cab-view-img{filter:brightness(0) saturate(0) opacity(.26)}
.tw-cab-view-fb{font-size:38px;color:#b9a47c}
.tw-cab-view-info{display:flex;flex-direction:column;align-items:center;gap:3px;text-align:center;width:100%}
.tw-cab-view-name{font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC",serif;font-size:17px;color:#4a3a27;line-height:1.2}
.tw-cab-view-quirk{margin:0;font-size:10.5px;line-height:1.55;color:#77634a}
.tw-cab-view-own{font-size:10px;color:#8a7659;background:#f6ebd3;border-radius:999px;padding:1px 8px}
.tw-cab-view-up{font-size:9px;font-weight:700;color:#8a5a2a;background:#fff2d0;border:1px solid rgba(200,150,80,.5);border-radius:999px;padding:1px 7px}
.tw-rarity{display:inline-flex;align-items:center;border-radius:999px;padding:1px 7px;font-size:9px;font-weight:800;letter-spacing:.04em;line-height:1.5}
.tw-rarity-ssr{background:#fff1c9;color:#8a5a14;border:1px solid #e3bd6a}
.tw-rarity-sr{background:#f1e6fb;color:#6e4a91;border:1px solid #c3a6de}
.tw-rarity-r{background:#e8f2f5;color:#3f6b7a;border:1px solid #a9cbd5}

/* ── 扭蛋机近景 ── */
.tw-gacha-veil{padding:10px}
.tw-gacha{position:relative;width:min(700px,100%);max-height:calc(100vh - 32px);overflow-y:auto;overscroll-behavior:contain;display:flex;flex-direction:column;gap:7px;padding:12px 14px 11px;border-radius:16px;
  background:linear-gradient(180deg,#fffcf5,#f6ecd7);border:1px solid rgba(176,146,102,.62);box-shadow:0 24px 64px rgba(35,24,12,.48);animation:tw-pop .3s cubic-bezier(.2,.9,.3,1.06) both}
.tw-gacha-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:0 32px 0 2px}
.tw-gacha-title{font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC",serif;font-size:19px;font-weight:800;color:#4a3a27;letter-spacing:.04em}
.tw-gacha-jar{display:inline-flex;align-items:center;gap:3px;background:#fff6e2;border:1px solid rgba(200,150,80,.5);border-radius:999px;padding:2px 9px;box-shadow:0 2px 6px rgba(70,50,25,.08)}
.tw-gacha-jar i{font-style:normal;font-size:12px}
.tw-gacha-jar b{font-size:13px;color:#8a5a2a;line-height:1}
.tw-gacha-jar small{font-size:8px;color:#9a8768}
.tw-gacha-body{display:flex;gap:10px;align-items:flex-start;min-height:0}
.tw-gacha-left{flex:0 0 228px;display:flex;flex-direction:column;align-items:center;gap:6px;min-width:0}
.tw-machine{position:relative;width:100%;max-width:214px;aspect-ratio:4/5;border-radius:14px;overflow:hidden;background:radial-gradient(circle at 50% 28%,#fff6e4,#eddcc0);border:1px solid rgba(176,146,102,.46);box-shadow:0 6px 16px rgba(70,50,25,.14)}
.tw-machine-art{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;display:block}
.tw-machine-fb{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:0;background:linear-gradient(180deg,#f7e6c8,#e8cfa8)}
.tw-machine-dome{font-size:46px;line-height:1}
.tw-machine-body{font-size:34px;line-height:1}
.tw-machine-tray{font-size:16px;letter-spacing:1px;margin-top:2px}
.tw-crank{position:absolute;right:9%;top:43%;z-index:3;width:50px;height:50px;border-radius:50%;border:2px solid #9a6b3c;background:radial-gradient(circle at 35% 30%,#fbe2b0,#e2a95e);color:#6b3f1c;cursor:grab;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:0;box-shadow:0 4px 10px rgba(60,35,10,.3),inset 0 1px 0 rgba(255,255,255,.6);touch-action:none;transition:transform .16s,box-shadow .16s}
.tw-crank:hover{transform:scale(1.05)}
.tw-crank:active{cursor:grabbing}
.tw-crank:focus-visible{outline:2px dashed rgba(111,131,102,.85);outline-offset:3px}
.tw-crank:disabled{opacity:.62;cursor:default}
.tw-crank-busy{animation:tw-crank-spin .55s linear infinite}
.tw-crank-knob{font-size:19px;line-height:1;font-weight:800}
.tw-crank-label{font-size:7.5px;font-weight:700;line-height:1.1;white-space:nowrap}
@keyframes tw-crank-spin{0%{transform:rotate(0)}100%{transform:rotate(360deg)}}
.tw-machine-chute{position:absolute;left:50%;bottom:6px;transform:translateX(-50%);font-size:11px;color:#9a6b3c;background:rgba(255,250,238,.7);border-radius:999px;padding:0 7px}
.tw-machine-rolling{animation:tw-machine-shake .16s ease-in-out 3}
@keyframes tw-machine-shake{0%,100%{transform:translateX(0)}25%{transform:translateX(-2px) rotate(-.4deg)}75%{transform:translateX(2px) rotate(.4deg)}}
.tw-gacha-coins{display:flex;gap:5px;flex-wrap:wrap;justify-content:center}
.tw-coin{display:inline-flex;align-items:center;gap:3px;border:1px solid rgba(176,146,102,.44);background:#fffdf7;color:#6b5335;border-radius:999px;padding:3px 9px;font-size:10px;font-weight:700;cursor:pointer;white-space:nowrap;transition:background .14s,border-color .14s,transform .14s}
.tw-coin:hover:not(:disabled){background:#fff5e2;transform:translateY(-1px)}
.tw-coin.tw-on{background:#fff1c9;border-color:#d8b16a;color:#7a4d1e;box-shadow:0 0 0 2px rgba(227,165,90,.16)}
.tw-coin:disabled{opacity:.42;cursor:default}
.tw-coin:focus-visible{outline:2px dashed rgba(111,131,102,.7);outline-offset:2px}
.tw-gacha-ticket-btn{border:0;background:transparent;color:#9a8768;font-size:9.5px;text-decoration:underline dotted;cursor:pointer;padding:1px 4px}
.tw-gacha-ticket-btn:hover{color:#6b5335}
.tw-ticket{width:100%;background:#fffdf5;border:1px dashed rgba(176,146,102,.6);border-radius:8px;padding:6px 8px;display:flex;flex-direction:column;gap:3px;box-shadow:0 3px 8px rgba(70,50,25,.07)}
.tw-ticket-row{display:flex;gap:6px;font-size:8.5px;line-height:1.5;color:#6b5335}
.tw-ticket-row b{flex:0 0 44px;color:#8a6a45;font-weight:700}
.tw-ticket-pity{display:flex;flex-wrap:wrap;gap:4px 8px;font-size:8px;color:#8a7659;border-top:1px dotted rgba(176,146,102,.44);padding-top:3px}
.tw-ticket-g{color:#a35d3d;font-weight:700}
.tw-gacha-up{display:inline-flex;align-items:center;gap:5px;background:#fff6e2;border:1px solid rgba(200,150,80,.46);border-radius:999px;padding:3px 9px 3px 4px;max-width:100%}
.tw-gacha-up-img{width:26px;height:26px;object-fit:contain;border-radius:50%;background:#fffaf0;flex:0 0 auto}
.tw-gacha-up-fb{display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:50%;background:#fffaf0;font-size:13px;color:#b08a4d}
.tw-gacha-up-info{display:flex;flex-direction:column;line-height:1.15;min-width:0}
.tw-gacha-up-info small{font-size:7.5px;color:#9a8768;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tw-gacha-up-info b{font-size:10px;color:#7a4d1e}
.tw-gacha-right{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:5px}
.tw-gacha-window{position:relative;border-radius:12px;background:linear-gradient(180deg,#fffdf7,#f8efdd);border:1px solid rgba(176,146,102,.42);padding:8px 9px;display:flex;flex-direction:column;gap:5px;min-height:300px;max-height:452px;overflow-y:auto;box-shadow:inset 0 1px 0 rgba(255,255,255,.7)}
.tw-gacha-window-head{display:flex;align-items:baseline;justify-content:space-between;gap:6px;flex-wrap:wrap}
.tw-gacha-window-head b{font-family:"Kaiti SC","KaiTi","STKaiti","Songti SC",serif;font-size:15px;color:#4a3a27}
.tw-gacha-window-head small{font-size:8.5px;color:#a08a68}
.tw-gacha-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;flex:1;min-height:190px;padding:10px;text-align:center}
.tw-gacha-empty-egg{font-size:46px;opacity:.8;animation:tw-egg-wob 3.2s ease-in-out infinite}
@keyframes tw-egg-wob{0%,100%{transform:rotate(-3deg)}50%{transform:rotate(4deg) translateY(-2px)}}
.tw-gacha-empty p{margin:0;font-size:10.5px;color:#a08a68;line-height:1.6;max-width:230px}
.tw-gacha-rolling{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;gap:8px;font-size:22px;color:#c58b4a;background:rgba(255,253,246,.62);backdrop-filter:blur(1px);border-radius:12px;animation:tw-dots 1s ease-in-out infinite;letter-spacing:6px}
@keyframes tw-dots{0%,100%{opacity:.45}50%{opacity:1}}
.tw-gacha-short{font-size:10.5px;line-height:1.55;color:#a35d3d;background:#fff4e5;border:1px solid rgba(200,140,90,.36);border-radius:8px;padding:4px 9px}
.tw-gacha-tray{display:flex;flex-direction:column;gap:5px}
.tw-gacha-tray-head{display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:9px;color:#8a7659}
.tw-gacha-tray-count{white-space:nowrap}
.tw-gacha-caps{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:5px}
.tw-gacha-caps-ten .tw-gacha-cap{min-height:84px}
.tw-gacha-cap{position:relative;border:1px solid rgba(176,146,102,.42);border-radius:10px;background:linear-gradient(180deg,#fffdf8,#f8efdf);padding:4px 3px;cursor:pointer;min-width:0;display:flex;align-items:stretch;justify-content:center;text-align:left;transition:transform .15s,box-shadow .15s,border-color .15s;color:#5a472f;overflow:hidden}
.tw-gacha-cap:hover:not(:disabled){transform:translateY(-2px);box-shadow:0 5px 12px rgba(70,50,25,.14);border-color:rgba(200,150,80,.7)}
.tw-gacha-cap:focus-visible{outline:2px dashed rgba(111,131,102,.75);outline-offset:2px}
.tw-gacha-cap::after{content:"";position:absolute;inset:0;pointer-events:none;opacity:0;transition:opacity .25s}
.tw-gacha-cap.tw-gacha-open::after{opacity:1}
.tw-gacha-cap.tw-rar-ssr.tw-gacha-open{background:linear-gradient(180deg,#fff9e6,#ffefc2);border-color:#dcb45f;box-shadow:0 0 0 2px rgba(227,180,90,.2),0 4px 12px rgba(180,130,40,.18)}
.tw-gacha-cap.tw-rar-ssr.tw-gacha-open::after{background:radial-gradient(circle at 50% 42%,rgba(255,218,130,.45),transparent 68%)}
.tw-gacha-cap.tw-rar-sr.tw-gacha-open{background:linear-gradient(180deg,#fbf5ff,#f1e5fb);border-color:#c2a5df}
.tw-gacha-cap.tw-rar-sr.tw-gacha-open::after{background:radial-gradient(circle at 50% 42%,rgba(196,160,230,.3),transparent 68%)}
.tw-gacha-cap.tw-rar-r.tw-gacha-open{background:linear-gradient(180deg,#f8fcff,#e9f2f5);border-color:#a9cbd5}
.tw-gacha-cap.tw-rar-r.tw-gacha-open::after{background:radial-gradient(circle at 50% 42%,rgba(160,205,220,.26),transparent 68%)}
.tw-gacha-closed{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;flex:1;width:100%}
.tw-gacha-egg{font-size:26px;line-height:1;filter:drop-shadow(0 3px 3px rgba(70,50,25,.2));transition:transform .16s}
.tw-gacha-cap:hover .tw-gacha-egg{transform:rotate(-8deg) translateY(-2px)}
.tw-gacha-tap{font-size:8.5px;color:#9a8768;letter-spacing:.04em}
.tw-gacha-reveal{position:relative;z-index:1;display:flex;flex-direction:column;align-items:center;gap:2px;width:100%;min-width:0;animation:tw-reveal .34s cubic-bezier(.2,.9,.3,1.1) both}
@keyframes tw-reveal{0%{opacity:0;transform:scale(.82) rotate(-3deg)}100%{opacity:1;transform:none}}
.tw-gacha-charm{width:44px;height:44px;object-fit:contain;display:block;filter:drop-shadow(0 3px 3px rgba(60,40,20,.22))}
.tw-gacha-charm-fb{display:flex;align-items:center;justify-content:center;width:44px;height:44px;border-radius:10px;background:#f8efdc;font-size:19px;color:#8a6a45}
.tw-gacha-info{display:flex;flex-direction:column;align-items:center;gap:1px;width:100%;min-width:0}
.tw-gacha-badges{display:flex;flex-wrap:wrap;gap:2px;justify-content:center;align-items:center}
.tw-gacha-badges .tw-rarity{font-size:7.5px;padding:0 4px}
.tw-gacha-new{font-style:normal;font-size:7px;font-weight:800;background:#e9f6df;color:#4d7a3a;border:1px solid #b9d6a6;border-radius:999px;padding:0 4px;line-height:1.5}
.tw-gacha-up{font-style:normal;font-size:7px;font-weight:800;background:#fff1c9;color:#8a5a14;border:1px solid #e3bd6a;border-radius:999px;padding:0 4px;line-height:1.5}
.tw-gacha-name{font-size:10px;font-weight:800;color:#4a3a27;line-height:1.2;text-align:center;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tw-gacha-quirk{font-size:8px;line-height:1.35;color:#77634a;text-align:center;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.tw-gacha-dup{font-size:8px;color:#8a5a2a;line-height:1.3;text-align:center}
.tw-gacha-tray-foot{display:flex;align-items:center;gap:6px;flex-wrap:wrap;justify-content:center;min-height:24px}
.tw-gacha-openall,.tw-gacha-again{border:1px solid rgba(176,146,102,.54);background:#fffdf7;color:#5f4b34;border-radius:999px;padding:4px 13px;font-size:10.5px;font-weight:700;cursor:pointer;box-shadow:0 2px 6px rgba(70,50,25,.08);transition:background .14s,transform .14s}
.tw-gacha-openall:hover,.tw-gacha-again:hover:not(:disabled){background:#fff3dd;transform:translateY(-1px)}
.tw-gacha-again{background:#f8e8c9;border-color:#d8b16a;color:#6b431b}
.tw-gacha-again:disabled{opacity:.45;cursor:default}
.tw-gacha-gain{font-size:9.5px;color:#8a5a2a;background:#fff6e2;border-radius:999px;padding:1px 8px}

/* 88 缺位时极简兜底舞台（真实入口仍由 88 接管） */
.tw-fb-stage{position:relative;width:100%;aspect-ratio:16/10;overflow:hidden;background:#f4e8d1}
.tw-fb-pig{position:absolute;left:50%;bottom:7%;transform:translateX(-50%);font-size:62px;line-height:1;filter:drop-shadow(0 8px 8px rgba(60,40,20,.25));pointer-events:none}
.tw-fb-hot{position:absolute;border:0;background:transparent;cursor:pointer;border-radius:12px;padding:0}
.tw-fb-hot:hover,.tw-fb-hot:focus-visible{background:rgba(255,248,225,.24);outline:2px dashed rgba(255,244,208,.92);outline-offset:2px}
.tw-fb-tip{position:absolute;left:50%;bottom:100%;transform:translate(-50%,-4px);white-space:nowrap;background:rgba(255,253,246,.97);border:1px solid rgba(176,146,102,.46);border-radius:999px;color:#5a472f;font-size:10.5px;font-weight:700;padding:2px 8px;opacity:0;transition:opacity .14s;pointer-events:none;box-shadow:0 2px 6px rgba(90,70,40,.14)}
.tw-fb-hot:hover .tw-fb-tip,.tw-fb-hot:focus-visible .tw-fb-tip{opacity:1}
.tw-fb-wall{position:absolute;width:76px;height:58px;border:2px solid #fffaf0;border-radius:6px;padding:0;background:#fffaf0;box-shadow:0 4px 10px rgba(50,30,10,.28);cursor:pointer;overflow:hidden;transform:rotate(-2deg)}
.tw-fb-wall:nth-of-type(even){transform:rotate(2deg)}
.tw-fb-wall.tw-fb-new{box-shadow:0 0 0 3px rgba(255,214,120,.82),0 0 20px rgba(255,200,100,.8),0 4px 10px rgba(50,30,10,.28)}
.tw-fb-wall-img{width:100%;height:100%;object-fit:cover;display:block}
.tw-fb-wall-fb{display:flex;align-items:center;justify-content:center;width:100%;height:100%;font-size:22px;color:#b9a47c}
.tw-fb-charm{position:absolute;width:44px;height:44px;object-fit:contain;pointer-events:none;filter:drop-shadow(0 3px 3px rgba(60,40,20,.22))}
.tw-fb-clovers{position:absolute;bottom:8%;font-size:26px;letter-spacing:-4px;pointer-events:none}
.tw-scene-room,.tw-scene-garden,.tw-scene-post{background:#f6ecd8}
.tw-stage-room,.tw-stage-garden,.tw-stage-post{background:#f4e8d1}
.tw-has-overlay .tw-stage-wrap{filter:saturate(.94)}
.tw-coin-ico{font-size:12px;line-height:1}
.tw-coin-ten .tw-coin-ico{letter-spacing:-3px;margin-right:2px}

/* 手账/明信片在窄屏的兜底 */
@media (max-width: 620px){
  .tw-gacha-body{flex-direction:column;align-items:stretch}
  .tw-gacha-left{flex:0 0 auto;flex-direction:row;flex-wrap:wrap;align-items:center;justify-content:center}
  .tw-machine{max-width:150px}
  .tw-gacha-left .tw-ticket,.tw-gacha-left .tw-gacha-up{flex-basis:100%}
  .tw-cab-body{flex-direction:column-reverse}
  .tw-cab-view{flex:0 0 auto;flex-direction:row;width:100%;text-align:left;position:static}
  .tw-cab-view-art{width:74px;height:74px;flex:0 0 auto}
  .tw-cab-view-info{align-items:flex-start;text-align:left}
  .tw-cab-items{grid-template-columns:repeat(8,minmax(0,1fr))}
  .tw-charm-img{width:30px;height:30px}
  .tw-book-stage .tw-pc{max-width:100%}
  .tw-pc-city{font-size:22px}
}
@media (prefers-reduced-motion: reduce){
  .tw-root *,.tw-veil *{animation-duration:.001ms!important;animation-iteration-count:1!important;animation-delay:0s!important;transition-duration:.001ms!important;transition-delay:0s!important}
  .tw-pc-inner{transition:none!important}
  .tw-gacha-rolling{animation:none!important}
}
`;
