;(() => {
  const API = '/sharkpig-games';
  let PET_NAME = '鲨猪';   // 首次渲染用默认值；拿到 /state.character 后按角色档案覆盖
  const PANEL_W = 208;
  const PANEL_H_EST = 190;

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
    if (now - lastPetClickAt < 700) return;   // 连点只算一次，别把接口打爆
    lastPetClickAt = now;
    fetch(API + '/click', { method: 'POST' }).catch(() => { /* 上报失败不影响宠物 */ });
  };
  try {
    document.addEventListener('pointerdown', (e) => {
      const raw = e.target;
      const t = raw && raw.closest ? raw.closest('.dsh-pet-root') : null;
      if (t) { lastPetRoot = t; petElCache = t; }
      const onBody = raw && raw.closest ? raw.closest('.dsh-pet-hit, .dsh-pet-video') : null;
      if (onBody) reportPetClick();
    }, true);
  } catch { /* ignore */ }
