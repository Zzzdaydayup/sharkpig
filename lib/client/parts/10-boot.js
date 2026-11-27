;(() => {
  const API = '/sharkpig-games';
  const PET_NAME = '鲨猪';
  const PANEL_W = 208;
  const PANEL_H_EST = 190;

  // 多宠物：记住最后交互的那只，面板跟着它走（而不是永远第一只）
  let lastPetRoot = null;
  let petElCache = null;
  // 用户点了宠物身体：dsh-pet 的点击动作是**纯客户端**播放的，宿主侧 /state 看不到，
  // 所以姿态引擎无从让路（会被下一段昏迷 cue 顶掉）。这里由我们自己的客户端上报一次。
  let lastPetClickAt = 0;
  const reportPetClick = () => {
    const now = Date.now();
    if (now - lastPetClickAt < 700) return;   // 连点只算一次，别把接口打爆
    lastPetClickAt = now;
    fetch(API + '/click', { method: 'POST' }).catch(() => { /* 上报失败不影响宠物 */ });
  };
  try {
    document.addEventListener('pointerdown', (e) => {
      const t = e.target && e.target.closest ? e.target.closest('.dsh-pet-root') : null;
      if (t) { lastPetRoot = t; petElCache = t; reportPetClick(); }
    }, true);
  } catch { /* ignore */ }
