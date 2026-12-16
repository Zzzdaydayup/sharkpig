    /* ═══════════════════════════════════════════════════════════════════════════
     * V7 · 壳层（lead）：旅行世界打开时让页面桌宠退场。
     * 进入旅行面板（TrevelWorld）后，里面本来就有一只活的鲨猪；页面上的运行时桌宠若还在，
     * 就是“两只猪同框”。这里只隐藏 main runtime root；关闭面板/换面板即恢复。
     * （旧 dsh-pet-root 由 86 的 spg-runtime-hidden 样式一直隐藏；这里补的是新运行时根。）
     * ═══════════════════════════════════════════════════════════════════════════ */
    PANEL_CSS += `
html[data-spg-travel-open] [data-spg-runtime-root]{display:none!important;visibility:hidden!important;pointer-events:none!important;}
`;
