;(() => {
  const API = '/sharkpig-games';
  let PET_NAME = '鲨猪';   // 首次渲染用默认值；拿到 /state.character 后按角色档案覆盖
  const PANEL_W = 208;
  const PANEL_H_EST = 190;

  // 客户端能力清单：变了就当版本横幅。
  // 用途只有一个——`/debug/console` 能一眼看出"浏览器里跑的是哪一代客户端"，
  // 不用再去猜是不是缓存（2026-11-28 喂食看不到，就卡在这个问题上）。
  // 改了客户端行为，在这里加/改一条；`scripts/debug.ps1` 会拿它和仓库里的比对。
  const CLIENT_CAPS = [
    'caps-1',
    'fly-overlay',        // 直接喂的食物叠层
    'fly-portal',         // 叠层用 createPortal 挂 body（否则被宠物盖住）
    'fly-wallclock',      // 叠层时间轴用墙钟（不用 petApi7340）
    'no-quickfeed',       // 快速投喂已删除：任何相位喂食都演
    'reward-toast',       // 完成一轮用 toast 报奖励
    'panel-lean',         // 番茄钟面板只留标题/计时/操作
    'minutes-25-120',     // 步进器 25~120
  ];

  // 多宠物：记住最后交互的那只，面板跟着它走（而不是永远第一只）
  let lastPetRoot = null;
  let petElCache = null;
  // 用户点了宠物身体：dsh-pet 的点击动作是**纯客户端**播放的，宿主侧 /state 看不到，
  // 所以姿态引擎无从让路（会被下一段昏迷 cue 顶掉）。这里由我们自己的客户端上报一次。
  // 只认宠物本体（.dsh-pet-hit / video）：菜单项也在 .dsh-pet-root 里，点「猪猪食堂」不算点宠物，
  // 否则每次开面板都会开一个 11 秒的用户动作窗口，小猪就站着不动了。
  let lastPetClickAt = 0;
  const reportPetClick = () => {
    const now = Date.now();
    if (now - lastPetClickAt < 250) return;   // 极快连点去抖（250ms 足够区分两次点击，又不挡双击反馈）
    lastPetClickAt = now;
    fetch(API + '/click', { method: 'POST' }).catch(() => { /* 上报失败不影响宠物 */ });
  };
  // 按下时不立刻上报：等 pointerup 再报（点击反馈不用再等 700ms 防抖），
  // 并且拖拽（移动 >8px）、长按（>900ms）、右键都不算点击。
  let petPress = null;
  try {
    document.addEventListener('pointerdown', (e) => {
      // 只认左键（触摸/笔也是 0）：右键是打开菜单，不该产生"点击回应"——
      // 否则每次开右键菜单都会播一段点击动作，把正在演的动作顶掉。
      if (typeof e.button === 'number' && e.button !== 0) return;
      const raw = e.target;
      const t = raw && raw.closest ? raw.closest('.dsh-pet-root') : null;
      if (t) { lastPetRoot = t; petElCache = t; }
      const onBody = raw && raw.closest ? raw.closest('.dsh-pet-hit, .dsh-pet-video') : null;
      petPress = onBody ? { x: e.clientX, y: e.clientY, at: Date.now(), moved: false } : null;
    }, true);
    document.addEventListener('pointermove', (e) => {
      if (!petPress || petPress.moved) return;
      if (Math.hypot(e.clientX - petPress.x, e.clientY - petPress.y) > 8) petPress.moved = true;
    }, true);
    document.addEventListener('pointerup', () => {
      const press = petPress;
      petPress = null;
      if (!press || press.moved) return;
      if (Date.now() - press.at > 900) return;
      reportPetClick();
    }, true);
    document.addEventListener('pointercancel', () => { petPress = null; }, true);
  } catch { /* ignore */ }
