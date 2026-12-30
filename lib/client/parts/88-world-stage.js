/* ═══════════════════ V5 世界舞台：PigActor + WorldStage（88-world-stage.js） ═══════════════════
 * 用户否掉了 V4 的「背景图 + 站桩猪 + 常显标签」；这一版是活的：
 *   · 猪是真实 /runtime/atlas 图集帧（canvas，24fps 逐帧），自己在 room / garden / post 里走位、坐下、
 *     看窗、写信、打盹、发呆；click 打断 → react/hop/shy + ≤22 字气泡 → 继续过日子。
 *     V7 自由漫游：可行走带内随机取点 + 按权重在「去锚点做事 / 随机漫步」间选（不再固定套路），
 *     走路按距离用真实移动片段（移动-小跑 / 移动-摇摆走 / 移动-滑行 / 移动-蹦跳前进），偶发小跑/蹦跳/滑行/原地转圈；
 *     漫游后只停 1–5 秒、偶有连续漫游；花园去树下会绕池塘走。
 *   · 场景是 1536×960 的新画（assets/travel/v5/，走 /life/art/<name>），前景层盖在猪前面做遮挡，
 *     日夜色调跟随真实本地小时，粒子按场景各有呼吸（房间尘埃/蒸汽/光柱，院子落叶/涟漪/炊烟，邮局纸屑/暖灯）。
 *   · 可点物件全部是真实 <button data-v5-hot>，默认不写一个字，hover/focus 才亮起并浮小字；键盘可达。
 *   · room 里有：明信片墙（悬绳小卡，最新一张微光）、未读归来包裹、已拥有小生灵（SSR 固定位 + SR 上柜/桌面/窗台）、
 *     床边日记本（V5.2：纯 CSS 画的纸本小道具 + diary 热点，点了交给 89 开日记本 overlay）。
 *     garden 有三叶草（按 clovers 数量）、小邮筒与「三叶草小铺」（V6：纯 CSS 小摊 + shop 热点，点了交给 89 开小铺）；
 *     post 有可点的扭蛋机（capsule-machine.png 叠在右侧）。
 *     away 时屋里没有猪，但窗里开着一扇「远方的窗」：它不在的空夜——缓行火车 + 雨 + 天际线 + 没熄的小灯 + 慢慢开过的邮车
 *     （V7 起窗里不再画任何猪/剪影；没有 far canvas，整屏唯一的猪 canvas 在 away 时也不渲染）；明信片墙照旧发光。
 *   · V5.3 的旧物/旧识 props 已在 V6 退役（传入也忽略，不渲染任何旧物旧识；旧素材仍留在仓库、不再引用）。
 *   · 写作用域：本文件 + 33-world-stage-css.js（类名前缀 v5w-，CSS 追加在 PANEL_CSS）。不改 87/89/80/31/81。
 *
 * 组件接口（给 89 TravelWorld 挂载；同一 build 作用域，直接 h(WorldStage, props)）：
 *   scene: 'room'|'garden'|'post'；away / returning / newPostcard: boolean；
 *   postcards: [{id?, image, title?, cityName?, cityId?, city?, seen?}]（新→旧，墙上最多 4 张）；
 *   clovers: 0..3；charms: 已拥有 SSR/SR 的 id 数组（也兼容 {id,rarity,owned} 对象；R 不进屋）；
 *   onHotspot(id) 只回调：room door/desk/shelf/diary/parcel/postcard；garden door/gate/shop/postbox/clover；
 *     post door/machine/rack；window/radio/pond/tree/pigeon/pig 由引擎自己演（不回调）。
 *   V6 已退役的旧物/旧识 props：传入也不会渲染（见 §2 旧卡退役），无任何旧物/旧识 DOM 或 data 锚点。
 *   可选：paused（89 浮层打开时冻结 AI/粒子）、reduced（默认跟随 prefers-reduced-motion）、hour（仅预览用）。
 *
 * 纯函数与坐标表挂在 globalThis.SPG_WORLD_STAGE，供 test/client/world-stage.test.mjs 直接测。
 * ═══════════════════════════════════════════════════════════════════════════════════════════════ */

const V5W_API = (typeof API === 'string' && API) ? API : '/sharkpig-games';
const V5W_SCENES = ['room', 'garden', 'post'];
const V5W_SCENE_LABEL = { room: '小屋', garden: '小院', post: '小邮局' };
const V5W_DWELL_MIN = 6000;          // 到达锚点后停留（发呆/做事）6–14 秒
const V5W_DWELL_MAX = 14000;
const V5W_WALK_MIN = 1500;           // 锚点间基础步行时长（会被移动片段速度折算）
const V5W_WALK_MAX = 2900;
const V5W_WALL_MAX = 4;              // 墙上最多 4 张
const V5W_POKE_ACTS = ['react', 'hop', 'shy'];
/* V7：把 atlas 里已有的 4 个移动片段 + 原地转圈接进自主引擎（idle/walk/…仍然保留） */
const V5W_MOVE_CLIPS = ['移动-小跑', '移动-摇摆走', '移动-滑行', '移动-蹦跳前进'];
const V5W_SPIN_CLIP = '转向-原地转一圈';
/* 动作菜单隐藏规则的同步（86-runtime-mount.js 的 spgMountActionMenuVisible）：
 * 「状态」「进食」整组 + 两段回味（aftertaste / 吃什么-舔嘴回味）只由系统机制触发，
 * 随机池、锚点 acts、加载表一律不放；V5W_HIDDEN_ACTS 对不上时用 v5wRandomActs 兜底。 */
const V5W_HIDDEN_ACTS = [
  'sleep', 'eat', 'aftertaste',
  '状态-好饱-循环', '状态-好饱-进入', '状态-好饱-退出',
  '状态-昏迷-进入', '状态-昏迷-退出',
  '进食-张嘴接食', '进食-狼吞虎咽', '吃什么-舔嘴回味',
];
function v5wIsHiddenAct(name) {
  const s = String(name || '');
  if (!s) return true;
  if (V5W_HIDDEN_ACTS.indexOf(s) >= 0) return true;
  return s.indexOf('状态-') === 0 || s.indexOf('进食-') === 0;
}
/** 随机池过滤 + 兜底：剔除系统专属动作；过滤后为空（误配）时退到 allowed 的 lookup，绝不返回空数组。 */
function v5wRandomActs(pool) {
  const list = (Array.isArray(pool) ? pool : []).filter((a) => typeof a === 'string' && a && !v5wIsHiddenAct(a));
  return list.length ? list : ['lookup'];
}
const V5W_ATLAS_ACTIONS = [
  'idle', 'walk', '移动-小跑', '移动-摇摆走', '移动-滑行', '移动-蹦跳前进', '转向-原地转一圈',
  'lookup', 'work', 'wait', 'hop', 'react', 'shy', 'celebrate',
];
// 只预取通用走路兜底，其余片段在决定动作或落脚点时再取。外出时不请求图集。
const V5W_OPTIONAL_ACTIONS = new Set(V5W_ATLAS_ACTIONS.filter((n) => n !== 'idle'));

/* —— V7 自由漫游：三场景可行走带（脚底 x/y %）+ 别让猪站进去的避让区 ——
 * room 木地板一带、garden 池塘右侧的草坪、post 柜台前地板；锚点仍可用作“去做事”的落脚点。
 * avoid 只用于“随机漫游取点”（不踩池塘水 / 不站在 z8 包裹·邮筒正前方被道具盖住）；
 * 走路时花园还会绕池塘（见 V5W_WALK_AVOID / V5W_WALK_HUBS）。 */
const V5W_WALKABLE = {
  room: {
    xMin: 22, xMax: 76, yMin: 78, yMax: 89,
    avoid: [{ xMin: 52.5, xMax: 73.2, yMin: 86.4, yMax: 89 }],     // 包裹正前方（z8 包裹会盖住站这儿的猪）
  },
  garden: {
    xMin: 12, xMax: 75, yMin: 80, yMax: 91,
    avoid: [
      { xMin: 0, xMax: 35, yMin: 76, yMax: 94 },                   // 池塘水域（树/池西岸不走）→ 实际 roam 带 x35–75
      { xMin: 51, xMax: 71, yMin: 88.2, yMax: 91 },               // 邮筒正前方（站这儿会被 z8 邮筒盖住；筒后/旁边可走）
    ],
  },
  post: { xMin: 24, xMax: 72, yMin: 84, yMax: 91, avoid: [] },
};
const V5W_WALK_AVOID = {
  garden: [{ xMin: 0, xMax: 35, yMin: 76, yMax: 94 }],            // 路径绕池塘
};
const V5W_WALK_HUBS = {
  garden: [{ x: 36.4, y: 74.7 }],                                 // 池塘北岸草带（右岸 ↔ 树下）
};
const V5W_ROAM_WEIGHT = 0.42;         // 到站后：随机漫游 vs 去锚点做事的权重
const V5W_ROAM_CHAIN_WEIGHT = 0.62;   // 上一站是 roam/burst → 更可能接着逛（偶尔连续 roam）
const V5W_ROAM_MIN_DIST = 7;          // 随机漫游点至少离当前位置多远（%）
const V5W_ROAM_DWELL_MIN = 1000;      // 漫游后随机停 1–5 秒
const V5W_ROAM_DWELL_MAX = 5000;
const V5W_ROAM_ACTS = ['idle', 'lookup', 'wait', 'hop'];
const V5W_BURST_CHANCE = 0.11;        // 每次决定下一站：11% 偶发 playful burst（V7.1：16%→11%，别像赶地铁）
const V5W_BURST_COOLDOWN = 2;         // 一次 burst 后至少隔 2 站再掷骰（冷却期只走普通 roam/锚点）
const V5W_BURST_KINDS = ['trot', 'hop', 'slide', 'spin'];
const V5W_BURST_CLIPS = { trot: '移动-小跑', hop: '移动-蹦跳前进', slide: '移动-滑行' };
const V5W_BURST_MIN_DIST = 14;        // 突然小跑至少跑这么远（%）
const V5W_MOVE_SPEED = { walk: 1, '移动-摇摆走': 0.92, '移动-滑行': 1.24, '移动-蹦跳前进': 1.4, '移动-小跑': 1.9 };
const V5W_MOVE_RATE = { walk: 1, '移动-摇摆走': 0.95, '移动-滑行': 1, '移动-蹦跳前进': 1.1, '移动-小跑': 1.5 };
const V5W_MOVE_MIN_MS = 620;

/* —— 猪的 canvas 盒子（逻辑像素；锚点=脚底中点） —— */
const V5W_ACTOR_BOX = { w: 340, h: 300, ax: 170, ay: 280 };
const V5W_PIG_SCALE = { room: 0.92, garden: 0.9, post: 0.86 };
const V5W_ACTOR_W_PCT = (340 / 1536) * 100;   // 22.1354%
const V5W_ACTOR_H_PCT = (300 / 960) * 100;    // 31.25%
const V5W_ACTOR_OFF_X = (170 / 1536) * 100;   // 11.0677%
const V5W_ACTOR_OFF_Y = (280 / 960) * 100;    // 29.1667%

/* —— 场景美术（v5 优先；缺图退回旧图，不白屏） —— */
const V5W_ART = {
  room: {
    bg: ['/life/art/room-v5.jpg', '/travel/art/room.jpg'],
    fg: '/life/art/room-v5-fg.png',
    glows: [{ x: 45, y: 4, w: 12, h: 20 }, { x: 82.4, y: 37, w: 10.5, h: 16 }],
    shaft: true,
  },
  garden: {
    bg: ['/travel/art/yard.jpg'],
    fg: '',
    glows: [{ x: 63, y: 51, w: 8, h: 13 }, { x: 76.5, y: 51, w: 8, h: 13 }],
    shaft: false,
  },
  post: {
    bg: ['/life/art/post-v5.jpg', '/life/art/scene-post.jpg'],
    fg: '/life/art/post-v5-fg.png',
    glows: [{ x: 17.6, y: 11, w: 10, h: 15 }, { x: 42, y: 11, w: 11, h: 15 }, { x: 53, y: 45, w: 9.5, h: 13 }],
    shaft: false,
  },
};

/* —— 场景里能点的东西（百分比；x,y,w,h 都是占舞台的百分比）——
 * internal:true 表示引擎自己接（window/radio/pond/tree/pigeon），不回调 onHotspot。
 * 其余 id 一律 onHotspot(id)。post 的 machine 是单独画的贴图按钮（见 V5W_PROPS.post.machine）。
 */
const V5W_HOTSPOTS = {
  room: [
    { id: 'door', x: 2.4, y: 18.2, w: 11.4, h: 65.2, label: '去小院', tip: '去小院' },
    { id: 'window', x: 22.8, y: 17.4, w: 22.8, h: 30.4, label: '看看窗外', tip: '看看窗外', internal: true },
    { id: 'shelf', x: 51.2, y: 29.6, w: 19.4, h: 39.8, label: '小生灵柜', tip: '小生灵柜' },
    { id: 'radio', x: 52.5, y: 52.6, w: 9.4, h: 8.8, label: '唱片机', tip: '放点声音', internal: true },
    { id: 'desk', x: 72.4, y: 48.4, w: 26.4, h: 38.8, label: '翻开手账', tip: '翻开手账' },
    // V5.2 日记归家：床右端软垫上的日记本（x 42.5–49.7% × y 56.4–67.2%），
    // 不压窗（y≤47.8）/书架（x≥51.2）/书桌/门；猪在它前面（z-index 4 < pig 5）。
    { id: 'diary', x: 42.5, y: 56.4, w: 7.2, h: 10.8, label: '翻翻日记', tip: '翻翻日记' },
  ],
  garden: [
    { id: 'tree', x: 0.5, y: 0.5, w: 39, h: 69.5, label: '看看树', tip: '看看树', internal: true, tipPos: 'bottom' },
    { id: 'pond', x: 1, y: 72.5, w: 35, h: 23, label: '看看池塘', tip: '看看池塘', internal: true },
    // V6 三叶草小铺：院子中央草坪（x45–57% × y43.4–61.0%）——树/池塘/院门/屋门/邮筒/三叶草/猪站位全部让开；
    // 视觉是纯 CSS 小摊（条纹雨棚 + 木柜台 + 三叶草招牌 + 小罐），点它 → onHotspot('shop') 交给 89 开小铺 overlay。
    { id: 'shop', x: 45, y: 43.4, w: 12, h: 17.6, label: '三叶草小铺', tip: '三叶草小铺' },
    { id: 'gate', x: 37.8, y: 82.5, w: 24.6, h: 16.6, label: '去小邮局', tip: '去小邮局' },
    { id: 'door', x: 67.2, y: 47.6, w: 12.4, h: 32.4, label: '回小屋', tip: '回小屋' },
  ],
  post: [
    { id: 'door', x: 3.4, y: 21.2, w: 16.8, h: 62.6, label: '回小院', tip: '回小院' },
    { id: 'rack', x: 21.2, y: 25.4, w: 14.6, h: 28.8, label: '翻翻手账', tip: '翻翻手账' },
    { id: 'pigeon', x: 38.6, y: 31.6, w: 19.4, h: 28.4, label: '和鸽子打个招呼', tip: '和鸽子打个招呼', internal: true },
  ],
};
const V5W_INTERNAL_IDS = ['window', 'radio', 'pond', 'tree', 'pigeon'];
const V5W_PROP_HOT_IDS = ['machine', 'postbox', 'clover', 'parcel', 'postcard', 'diary'];

/* —— 猪的落脚点（脚底锚点 x%, y%）与可做事 —— */
const V5W_ANCHORS = {
  room: [
    { id: 'window', x: 37, y: 79, face: 'right', acts: ['lookup', 'lookup', 'wait', 'hop'] },
    { id: 'desk', x: 73.5, y: 86.5, face: 'right', acts: ['work', 'work', 'wait', 'lookup'] },
    { id: 'rug', x: 53, y: 84, face: 'right', acts: ['wait', 'hop', 'celebrate', 'lookup'] },
    // bed 原来全是 sleep/aftertaste（系统专属）→ 清空后换几段用户可选的普通动作，保证 acts 不为空。
    { id: 'bed', x: 27, y: 79, face: 'right', acts: ['lookup', 'wait', 'hop'] },
    { id: 'door', x: 23, y: 87, face: 'left', acts: ['wait', 'lookup', 'hop'] },
    { id: 'shelf', x: 62.5, y: 77, face: 'left', acts: ['lookup', 'work', 'wait'] },
  ],
  garden: [
    { id: 'pond', x: 39, y: 82, face: 'left', acts: ['lookup', 'lookup', 'wait', 'hop'] },
    // V7：原来 tree 站位 (13.5,81.5) 落在池塘水面里；挪到池塘北岸树下的草带 (14,75.4)，
    // 从右岸去/回树下会经 V5W_WALK_HUBS 的池北草岸绕行（不穿水）。
    { id: 'tree', x: 14, y: 75.4, face: 'right', acts: ['lookup', 'wait', 'hop', 'celebrate'] },
    { id: 'gate', x: 50, y: 88, face: 'right', acts: ['wait', 'hop', 'lookup'] },
    { id: 'door', x: 73, y: 83, face: 'left', acts: ['wait', 'lookup', 'hop'] },
  ],
  post: [
    { id: 'counter', x: 34, y: 89, face: 'right', acts: ['work', 'wait', 'hop', 'lookup'] },
    { id: 'counter-right', x: 71, y: 88.5, face: 'left', acts: ['wait', 'lookup', 'hop', 'celebrate', 'lookup'] },
  ],
};
const V5W_ROOM_SPECIAL = {
  wall: { id: 'wall', x: 57.5, y: 82.5, face: 'right', acts: ['lookup'] },
  parcel: { id: 'parcel', x: 40.5, y: 88.5, face: 'right', acts: ['lookup'] },
};
const V5W_START_ANCHOR = { room: 'rug', garden: 'gate', post: 'counter' };
const V5W_FIRST_TARGET = { room: 'window', garden: 'pond', post: 'counter-right' };

/* —— 场景里的道具（不是热点列表里的按钮；各自单独画） —— */
const V5W_PROPS = {
  room: {
    wall: { x: 54.2, y: 5.4, w: 18.2, h: 16.4 },
    parcel: { x: 63, y: 86.5, w: 8.6 },
  },
  garden: {
    postbox: { x: 61.5, y: 88.5, w: 6.4 },
    clover: [
      { x: 8.5, y: 91, w: 6.0 },
      { x: 15.6, y: 93.6, w: 6.0 },
      { x: 22.6, y: 91.4, w: 6.0 },
    ],
  },
  post: {
    machine: { x: 81.6, y: 51, w: 14.8 },
  },
};
const V5W_WALL_SLOTS = [
  { l: 0, t: 6, r: -7 },
  { l: 14, t: 0, r: 4 },
  { l: 28, t: 7, r: -3 },
  { l: 42, t: 1, r: 6 },
];
const V5W_WALL_CARD_W = 48;   // 卡片占墙容器宽度的百分比

/* —— 小生灵：SSR 8 固定位 + SR 16 只挑 8 个位（书架/桌面/窗台）；R 不进房间 —— */
const V5W_SSR_IDS = ['cloud', 'moon_cat', 'crane', 'sun_lamp', 'dew', 'star_snail', 'chime_ray', 'tea_time'];
const V5W_SR_IDS = [
  'snore_pot', 'salt', 'postmark', 'snowball', 'music_box', 'cactus', 'candle', 'magnifier',
  'compass', 'pudding', 'wind_chime', 'knit_spider', 'shell_radio', 'star_jar', 'ink', 'travel_pillow',
];
const V5W_R_IDS = [
  'stamp', 'paper_boat', 'keyring', 'badge', 'shell', 'button', 'feather', 'pebble',
  'candy_wrap', 'dried_flower', 'ticket', 'map_scrap', 'bell', 'cap', 'clothespin', 'sticker',
];
const V5W_SSR_POS = {
  cloud: { x: 30.5, y: 26.4, w: 6.2, anim: 'float', delay: 0 },
  moon_cat: { x: 34.5, y: 45.2, w: 5.0, anim: 'breathe', delay: 0.8 },
  crane: { x: 57.6, y: 15.6, w: 4.8, anim: 'sway', delay: 1.4 },
  sun_lamp: { x: 85.4, y: 50.2, w: 4.4, anim: 'glow', delay: 0.3 },
  dew: { x: 43.8, y: 44.0, w: 3.8, anim: 'float', delay: 2.1 },
  star_snail: { x: 66.6, y: 45.8, w: 4.8, anim: 'breathe', delay: 1.7 },
  chime_ray: { x: 42.6, y: 21.8, w: 4.8, anim: 'sway', delay: 0.5 },
  tea_time: { x: 94.2, y: 50.6, w: 4.6, anim: 'float', delay: 1.1 },
};
const V5W_SR_SLOTS = [
  { x: 26.3, y: 46.8, w: 3.8 },   // 窗台左
  { x: 53.8, y: 36.8, w: 4.0 },   // 书架上层左
  { x: 66.4, y: 36.2, w: 4.0 },   // 书架上层右
  { x: 54.0, y: 45.8, w: 4.0 },   // 书架中层左
  { x: 60.4, y: 47.6, w: 4.0 },   // 书架中层
  { x: 66.3, y: 55.0, w: 4.0 },   // 书架下层右
  { x: 77.4, y: 53.4, w: 3.8 },   // 桌面左
  { x: 82.6, y: 54.8, w: 3.8 },   // 桌面中
];
const V5W_SR_PREF = {
  cactus: [0], snowball: [0], travel_pillow: [0],
  music_box: [2], star_jar: [1], shell_radio: [1], wind_chime: [2],
  postmark: [3], compass: [4], magnifier: [4],
  salt: [5], snore_pot: [5], knit_spider: [2],
  candle: [6, 7], ink: [6], pudding: [7],
};
const V5W_CHARM_EMOJI = {
  cloud: '☁️', moon_cat: '🐱', crane: '🕊', sun_lamp: '☀️', dew: '🌱', star_snail: '🐌', chime_ray: '🎐', tea_time: '🍵',
  snore_pot: '🍵', salt: '🧂', postmark: '🔖', snowball: '⛄', music_box: '🎵', cactus: '🌵', candle: '🕯', magnifier: '🔍',
  compass: '🧭', pudding: '🍮', wind_chime: '🎐', knit_spider: '🕷', shell_radio: '📻', star_jar: '✨', ink: '🖋', travel_pillow: '💤',
};

/* —— 场景氛围（粒子/光效的固定摆位，确定性，不随重渲染乱跳） —— */
const V5W_AMBIENT = {
  room: {
    dust: [
      { x: 12, y: 20, s: 4, d: 12, dl: -2, dx: 24, dy: -52 },
      { x: 24, y: 38, s: 5, d: 15, dl: -7, dx: 30, dy: -64 },
      { x: 33, y: 56, s: 3, d: 11, dl: -4, dx: 18, dy: -44 },
      { x: 48, y: 30, s: 4, d: 13, dl: -9, dx: 22, dy: -58 },
      { x: 62, y: 44, s: 3, d: 14, dl: -3, dx: 26, dy: -50 },
      { x: 71, y: 24, s: 5, d: 16, dl: -11, dx: 16, dy: -70 },
      { x: 82, y: 38, s: 4, d: 12, dl: -5, dx: 20, dy: -46 },
      { x: 56, y: 68, s: 3, d: 15, dl: -8, dx: 24, dy: -60 },
      { x: 40, y: 12, s: 4, d: 13, dl: -1, dx: 20, dy: -48 },
    ],
    steam: [
      { x: 93.2, y: 50.2, s: 15, d: 5.4, dl: 0, dx: 6, dy: -56 },
      { x: 93.9, y: 49.6, s: 13, d: 6.0, dl: -1.8, dx: 10, dy: -64 },
      { x: 92.8, y: 50.4, s: 17, d: 5.8, dl: -3.4, dx: 4, dy: -52 },
    ],
  },
  garden: {
    leaves: [
      { x: 31, y: 8, s: 12, d: 9, dl: -1, dx: -46, dy: 250, rot: 300 },
      { x: 47, y: 18, s: 15, d: 11, dl: -4, dx: -82, dy: 280, rot: 420 },
      { x: 62, y: 6, s: 11, d: 10, dl: -7, dx: -60, dy: 240, rot: 260 },
      { x: 74, y: 22, s: 14, d: 12, dl: -2, dx: -96, dy: 300, rot: 380 },
      { x: 88, y: 12, s: 12, d: 9, dl: -5, dx: -70, dy: 260, rot: 340 },
      { x: 26, y: 28, s: 13, d: 10, dl: -8, dx: -92, dy: 270, rot: 460 },
      { x: 56, y: 32, s: 10, d: 11, dl: -3, dx: -76, dy: 250, rot: 240 },
    ],
    smoke: [
      { x: 84, y: 28.4, s: 14, d: 5.4, dl: 0, dx: 9, dy: -70 },
      { x: 84.5, y: 27.8, s: 18, d: 6.2, dl: -1.5, dx: 14, dy: -84 },
      { x: 83.8, y: 28.2, s: 16, d: 6.8, dl: -3.1, dx: 6, dy: -78 },
      { x: 84.2, y: 27.4, s: 20, d: 6.4, dl: -4.6, dx: 12, dy: -92 },
    ],
    ripples: [
      { x: 19, y: 84.2, dl: 0 },
      { x: 24.5, y: 85.6, dl: 1.9 },
      { x: 15.5, y: 86.2, dl: 3.7 },
    ],
  },
  post: {
    dust: [
      { x: 10, y: 16, s: 4, d: 13, dl: -3, dx: 22, dy: -54 },
      { x: 30, y: 28, s: 3, d: 14, dl: -8, dx: 18, dy: -48 },
      { x: 44, y: 20, s: 5, d: 12, dl: -5, dx: 26, dy: -62 },
      { x: 58, y: 36, s: 3, d: 15, dl: -10, dx: 20, dy: -56 },
      { x: 68, y: 20, s: 4, d: 13, dl: -1, dx: 16, dy: -50 },
      { x: 92, y: 34, s: 4, d: 14, dl: -6, dx: 22, dy: -60 },
    ],
    papers: [
      { x: 24, y: 33, s: 10, d: 11, dl: -2, dx: -22, dy: -64, rot: 160 },
      { x: 36, y: 42, s: 12, d: 13, dl: -6, dx: -36, dy: -78, rot: 220 },
      { x: 48, y: 30, s: 9, d: 12, dl: -9, dx: -18, dy: -58, rot: 140 },
      { x: 56, y: 46, s: 11, d: 14, dl: -4, dx: -30, dy: -70, rot: 260 },
      { x: 70, y: 36, s: 10, d: 12, dl: -7, dx: -24, dy: -62, rot: 180 },
    ],
  },
};

/* —— 短句（全部 ≤22 字；不出现任何禁用词） ——
 * V7.1 P2：公共池只留三场景都说得通的；带屋/窗/书/信纸/地毯/铅笔/明信片的房间专属句挪进 room 池
 * （否则花园/邮局里猪会说「这页写得不错」「地毯踩着软软的」）。 */
const V5W_BUBBLES = [
  '今天也慢慢来。', '想喝一口热的。', '有点想吃甜的了。', '你来了呀。', '风铃响了一下。', '发会儿呆也挺好。',
  '嘘，让我打个盹。', '今天也见到你啦。', '慢慢来，不着急。',
];
const V5W_SCENE_BUBBLES = {
  room: [
    '窗边那朵云走得好慢。', '桌上有支铅笔在等我。', '墙上又多了张明信片。',
    '窗外的云好软。', '在屋里转两圈。', '这页写得不错。', '书翻到一半，先歇会儿。',
    '信纸有太阳的味道。', '地毯踩着软软的。',
  ],
  garden: ['池塘里有个小泡泡。', '叶子落在头上了。', '院子里的风刚睡醒。'],
  post: ['邮票闻起来像纸。', '鸽子又在打瞌睡了。', '柜台上有新到的信。'],
};
const V5W_ACT_LINES = {
  window: '窗外的云好软。',
  desk: '写两行，再发会儿呆。',
  rug: '地毯软软的。',
  bed: '再躺一小会儿。',
  door: '门口风凉凉的。',
  shelf: '书脊排得真整齐。',
  pond: '池塘里有小泡泡。',
  tree: '树荫底下真舒服。',
  gate: '小邮筒在晒太阳。',
  counter: '柜台边暖烘烘的。',
  'counter-right': '小票闻起来像新纸。',
  wall: '墙上的新明信片，真好看。',
  parcel: '咦，门口有个包裹。',
};
const V5W_INTERNAL_LINES = {
  window: ['窗外的云走得好慢。', '风从窗缝里溜进来了。', '今天的光很软。'],
  pond: ['水面晃了一下。', '池塘里有个小泡泡。', '鱼影一闪就没了。'],
  tree: ['树上有叶子落下来。', '风把树梢翻了个身。'],
  radioOn: ['唱片转起来了。', '有点声音，屋里就暖了。'],
  radioOff: ['屋里静下来了。'],
  pigeon: ['咕咕——信都放好啦。', '咕咕，今天也精神。'],
};

/* ═════════════════════ 纯函数（可测；不读 DOM） ═════════════════════ */

/** 真实本地小时 → 轻量日夜档（5–7 晨，7–17 昼，17–19 暮，其余夜）。 */
function v5wDaypartForHour(hour) {
  let h = Number(hour);
  if (!Number.isFinite(h)) h = 12;
  h = ((h % 24) + 24) % 24;
  if (h >= 5 && h < 7) return 'dawn';
  if (h >= 7 && h < 17) return 'day';
  if (h >= 17 && h < 19) return 'dusk';
  return 'night';
}

function v5wUrl(path) {
  const p = String(path == null ? '' : path);
  if (!p) return '';
  if (/^https?:\/\//i.test(p) || /^data:/i.test(p)) return p;
  if (p.indexOf(V5W_API + '/') === 0) return p;
  if (p.charAt(0) === '/') return V5W_API + p;
  return V5W_API + '/life/art/' + p;
}

/** 明信片数组归一化：新→旧沿用入参顺序；容错、去重、补图片地址。 */
function v5wNormalizePostcards(input) {
  const list = Array.isArray(input) ? input : [];
  const out = [];
  const seen = Object.create(null);
  for (let i = 0; i < list.length && out.length < 8; i += 1) {
    const it = list[i];
    if (!it || typeof it !== 'object') continue;
    let image = typeof it.image === 'string' ? it.image : (typeof it.illustration === 'string' ? it.illustration : '');
    const cityId = String(it.cityId || it.city || '').trim();
    if (!image && cityId) image = V5W_API + '/life/art/postcard-' + encodeURIComponent(cityId) + '.jpg';
    if (!image) continue;
    const id = String(it.id != null && it.id !== '' ? it.id : (cityId || ('pc-' + i)));
    if (seen['k' + id]) continue;
    seen['k' + id] = 1;
    out.push({
      id,
      image,
      title: String(it.title || it.cityName || it.city || '').trim(),
      cityId,
      city: String(it.city || it.cityName || '').trim(),
      seen: it.seen !== false,
    });
  }
  return out;
}

/** 明信片缺图时的第二级地址：城市照（/travel/photo/<id>.jpg）；没有 cityId 返回 ''。 */
function v5wPostcardFallback(card) {
  if (!card || !card.cityId) return '';
  const fb = V5W_API + '/travel/photo/' + encodeURIComponent(String(card.cityId)) + '.jpg';
  return card.image === fb ? '' : fb;
}

/** charms 归一化：id 字符串或 {id,rarity,owned} 均可；R/未知不进房间；SSR 按固定顺序、SR 保留入参顺序。 */
function v5wNormalizeCharms(input) {
  const list = Array.isArray(input) ? input : [];
  const ssr = [];
  const sr = [];
  const seen = Object.create(null);
  for (let i = 0; i < list.length; i += 1) {
    const it = list[i];
    let id = '';
    let owned = true;
    if (typeof it === 'string') id = it;
    else if (it && typeof it === 'object') {
      id = String(it.id || it.charmId || it.charId || '');
      owned = it.owned !== false;
    }
    id = id.trim();
    if (!id || !owned || seen[id]) continue;
    if (V5W_SSR_IDS.indexOf(id) >= 0) { seen[id] = 1; ssr.push({ id, rarity: 'SSR' }); continue; }
    if (V5W_SR_IDS.indexOf(id) >= 0) { seen[id] = 1; sr.push({ id, rarity: 'SR' }); continue; }
    // R（小贴纸）与未知 id：不进屋
  }
  ssr.sort((a, b) => V5W_SSR_IDS.indexOf(a.id) - V5W_SSR_IDS.indexOf(b.id));
  return { ssr, sr };
}

/** 小生灵摆位：SSR 8 个固定位；SR 最多 8 个（优先偏好位，其次任意空位）。 */
function v5wCharmLayout(input) {
  const norm = input && Array.isArray(input.ssr) && Array.isArray(input.sr) ? input : v5wNormalizeCharms(input);
  const out = [];
  for (let i = 0; i < norm.ssr.length; i += 1) {
    const id = norm.ssr[i].id;
    const pos = V5W_SSR_POS[id];
    if (!pos) continue;
    out.push({ id, rarity: 'SSR', x: pos.x, y: pos.y, w: pos.w, anim: pos.anim, delay: pos.delay });
  }
  const used = Object.create(null);
  for (let i = 0; i < norm.sr.length && out.length < V5W_SSR_IDS.length + V5W_SR_SLOTS.length; i += 1) {
    const id = norm.sr[i].id;
    const pref = V5W_SR_PREF[id] || [];
    let pick = -1;
    for (let p = 0; p < pref.length; p += 1) {
      if (!used[pref[p]]) { pick = pref[p]; break; }
    }
    if (pick < 0) {
      for (let s = 0; s < V5W_SR_SLOTS.length; s += 1) {
        if (!used[s]) { pick = s; break; }
      }
    }
    if (pick < 0) break;
    used[pick] = 1;
    const sl = V5W_SR_SLOTS[pick];
    out.push({
      id, rarity: 'SR', x: sl.x, y: sl.y, w: sl.w,
      anim: ['float', 'breathe', 'sway'][pick % 3],
      delay: ((pick * 1.7) % 4.2),
    });
  }
  return out;
}

function v5wClampClovers(v) {
  const n = Math.floor(Number(v));
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(3, n));
}

function v5wHotspotById(scene, id) {
  const list = V5W_HOTSPOTS[scene] || [];
  for (let i = 0; i < list.length; i += 1) if (list[i].id === id) return list[i];
  return null;
}

/** 这个状态下 DOM 里应当出现的 hotspot id 列表（含 pig / 动态道具）。 */
function v5wExpectedHotspotIds(scene, opts) {
  const o = opts || {};
  const sc = V5W_SCENES.indexOf(scene) >= 0 ? scene : 'room';
  const ids = [];
  const list = V5W_HOTSPOTS[sc] || [];
  for (let i = 0; i < list.length; i += 1) ids.push(list[i].id);
  if (sc === 'room') {
    if (o.returning) ids.push('parcel');
    if (o.hasPostcards) ids.push('postcard');
  }
  if (sc === 'garden') {
    ids.push('postbox');
    if (v5wClampClovers(o.clovers) > 0) ids.push('clover');
  }
  if (sc === 'post') ids.push('machine');
  if (!o.away) ids.push('pig');
  return ids;
}

function v5wStartAnchor(scene) {
  const sc = V5W_SCENES.indexOf(scene) >= 0 ? scene : 'room';
  return v5wAnchorAt(sc, V5W_START_ANCHOR[sc]) || V5W_ANCHORS[sc][0];
}

function v5wAnchorAt(scene, id) {
  const sc = V5W_SCENES.indexOf(scene) >= 0 ? scene : 'room';
  const base = V5W_ANCHORS[sc] || V5W_ANCHORS.room;
  for (let i = 0; i < base.length; i += 1) if (base[i].id === id) return base[i];
  if (sc === 'room' && V5W_ROOM_SPECIAL[id]) return V5W_ROOM_SPECIAL[id];
  return null;
}

function v5wDist(a, b) {
  const dx = (Number(b && b.x) || 0) - (Number(a && a.x) || 0);
  const dy = (Number(b && b.y) || 0) - (Number(a && a.y) || 0);
  return Math.sqrt(dx * dx + dy * dy);
}

function v5wWalkMs(from, to) {
  return Math.round(Math.max(V5W_WALK_MIN, Math.min(V5W_WALK_MAX, 1150 + v5wDist(from, to) * 38)));
}

/** 按移动片段速度折算的走路耗时（小跑明显更快：基础耗时 ÷ 速度倍率，最短 620ms）。 */
function v5wMoveMs(from, to, clip, distOverride) {
  const d = Number.isFinite(Number(distOverride)) ? Math.max(0, Number(distOverride)) : v5wDist(from, to);
  const base = Math.max(V5W_WALK_MIN, Math.min(V5W_WALK_MAX, 1150 + d * 38));
  const sp = V5W_MOVE_SPEED[clip] || 1;
  return Math.max(V5W_MOVE_MIN_MS, Math.round(base / sp));
}

/** 走动片段：按距离选池（远→偏小跑/滑行；近→偏摇摆走/walk；蹦跳前进随机穿插）。rand 可注入。 */
function v5wMoveClip(opts) {
  const o = opts || {};
  const rand = typeof o.rand === 'function' ? o.rand : Math.random;
  const r = Math.max(0, Math.min(0.999999, Number(rand()) || 0));
  if (o.force && V5W_MOVE_CLIPS.indexOf(o.force) >= 0) return o.force;
  const from = o.from || {};
  const to = o.to || o.target || {};
  const d = v5wDist(from, to);
  let table;
  // V7.1：长距小跑 42%→36%（保留小跑，但别像赶地铁）；多出来的份额给 walk/滑行/摇摆走
  if (d >= 20) table = [['移动-小跑', 0.36], ['walk', 0.22], ['移动-滑行', 0.18], ['移动-摇摆走', 0.14], ['移动-蹦跳前进', 0.1]];
  else if (d >= 10) table = [['移动-摇摆走', 0.28], ['walk', 0.26], ['移动-小跑', 0.2], ['移动-滑行', 0.14], ['移动-蹦跳前进', 0.12]];
  else table = [['walk', 0.38], ['移动-摇摆走', 0.3], ['移动-蹦跳前进', 0.18], ['移动-滑行', 0.14]];
  let acc = 0;
  for (let i = 0; i < table.length; i += 1) {
    acc += table[i][1];
    if (r < acc) return table[i][0];
  }
  return table[table.length - 1][0];
}

function v5wDwellMs(rand) {
  const r = typeof rand === 'function' ? rand() : Math.random();
  const c = Math.max(0, Math.min(1, Number(r) || 0));
  return Math.round(V5W_DWELL_MIN + (V5W_DWELL_MAX - V5W_DWELL_MIN) * c);
}

/** 随机漫游后的小停：1–5 秒（明显短于在锚点做事的 6–14 秒）。 */
function v5wRoamDwellMs(rand) {
  const r = typeof rand === 'function' ? rand() : Math.random();
  const c = Math.max(0, Math.min(1, Number(r) || 0));
  return Math.round(V5W_ROAM_DWELL_MIN + (V5W_ROAM_DWELL_MAX - V5W_ROAM_DWELL_MIN) * c);
}

/** 在场景可行走带里随机取一个漫游点：避开 avoid 区；离 from 至少 minDist；始终夹在带内。 */
function v5wRoamPoint(scene, from, rand, minDist) {
  const sc = V5W_SCENES.indexOf(scene) >= 0 ? scene : 'room';
  const band = V5W_WALKABLE[sc] || V5W_WALKABLE.room;
  const rnd = typeof rand === 'function' ? rand : Math.random;
  const c01 = (v) => Math.max(0, Math.min(0.999999, Number.isFinite(Number(v)) ? Number(v) : 0));
  const fx = Number(from && from.x);
  const fy = Number(from && from.y);
  const hasFrom = Number.isFinite(fx) && Number.isFinite(fy);
  const avoid = band.avoid || [];
  const md = Number.isFinite(Number(minDist)) ? Math.max(0, Number(minDist)) : V5W_ROAM_MIN_DIST;
  const inside = (p) => avoid.some((r) => p.x >= r.xMin && p.x <= r.xMax && p.y >= r.yMin && p.y <= r.yMax);
  let pt = null;
  for (let i = 0; i < 14; i += 1) {
    const x = band.xMin + (band.xMax - band.xMin) * c01(rnd());
    const y = band.yMin + (band.yMax - band.yMin) * c01(rnd());
    pt = { x, y };
    if (inside(pt)) continue;
    if (!hasFrom || v5wDist(pt, { x: fx, y: fy }) >= md) break;
  }
  if (inside(pt)) {
    // 兜底：在带内取一个避开 avoid 的网格点（尽量远离 from）——r0 这种恒定 rand 时也能落到合法点。
    let best = null;
    let bestD = -1;
    for (let iy = 0; iy <= 7; iy += 1) {
      for (let ix = 0; ix <= 6; ix += 1) {
        const p = { x: band.xMin + (band.xMax - band.xMin) * (ix / 6), y: band.yMin + (band.yMax - band.yMin) * (iy / 7) };
        if (inside(p)) continue;
        const d = hasFrom ? v5wDist(p, { x: fx, y: fy }) : 0;
        if (d > bestD) { bestD = d; best = p; }
      }
    }
    if (best) pt = best;
  } else if (hasFrom && v5wDist(pt, { x: fx, y: fy }) < md) {
    // 太近：试关于带中心镜像（取更远的那个合法点）
    const mir = {
      x: Math.max(band.xMin, Math.min(band.xMax, band.xMin + band.xMax - pt.x)),
      y: Math.max(band.yMin, Math.min(band.yMax, band.yMin + band.yMax - pt.y)),
    };
    if (!inside(mir) && v5wDist(mir, { x: fx, y: fy }) > v5wDist(pt, { x: fx, y: fy })) pt = mir;
  }
  const x = Math.max(band.xMin, Math.min(band.xMax, pt.x));
  const y = Math.max(band.yMin, Math.min(band.yMax, pt.y));
  return { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100, face: hasFrom ? (x < fx ? 'left' : 'right') : 'right' };
}

/** 空地召唤取点（V7.1）：把点击的舞台 % 夹进可行走带，并推出 avoid 区（取最近的合法点）。
 *  点墙/桌面等非行走区域 → 吸附到最近的地板/草坪；永远落在 walkable 且不在 avoid 里。 */
function v5wCallPoint(scene, raw) {
  const sc = V5W_SCENES.indexOf(scene) >= 0 ? scene : 'room';
  const band = V5W_WALKABLE[sc] || V5W_WALKABLE.room;
  const avoid = band.avoid || [];
  const clampX = (v) => Math.max(band.xMin, Math.min(band.xMax, v));
  const clampY = (v) => Math.max(band.yMin, Math.min(band.yMax, v));
  const rx = Number(raw && raw.x);
  const ry = Number(raw && raw.y);
  const tx = clampX(Number.isFinite(rx) ? rx : (band.xMin + band.xMax) / 2);
  const ty = clampY(Number.isFinite(ry) ? ry : (band.yMin + band.yMax) / 2);
  const r2 = (v) => Math.round(v * 100) / 100;
  const valid = (p) => p.x >= band.xMin - 1e-9 && p.x <= band.xMax + 1e-9 && p.y >= band.yMin - 1e-9 && p.y <= band.yMax + 1e-9
    && !avoid.some((r) => p.x >= r.xMin && p.x <= r.xMax && p.y >= r.yMin && p.y <= r.yMax);
  if (valid({ x: tx, y: ty })) return { x: r2(tx), y: r2(ty) };
  // 点进了 avoid（池塘/包裹·邮筒正前）：沿 avoid 边缘往外推 0.8%，取最近合法点
  const cands = [];
  for (let i = 0; i < avoid.length; i += 1) {
    const r = avoid[i];
    if (!(tx >= r.xMin && tx <= r.xMax && ty >= r.yMin && ty <= r.yMax)) continue;
    cands.push({ x: clampX(r.xMin - 0.8), y: ty });
    cands.push({ x: clampX(r.xMax + 0.8), y: ty });
    cands.push({ x: tx, y: clampY(r.yMin - 0.8) });
    cands.push({ x: tx, y: clampY(r.yMax + 0.8) });
  }
  let best = null;
  let bestD = Infinity;
  for (const p of cands) {
    if (!valid(p)) continue;
    const d = v5wDist(p, { x: tx, y: ty });
    if (d < bestD) { bestD = d; best = p; }
  }
  if (best) return { x: r2(best.x), y: r2(best.y) };
  // 兜底：带内网格扫一个离点击最近的合法点
  for (let iy = 0; iy <= 22; iy += 1) {
    for (let ix = 0; ix <= 24; ix += 1) {
      const p = { x: band.xMin + (band.xMax - band.xMin) * (ix / 24), y: band.yMin + (band.yMax - band.yMin) * (iy / 22) };
      if (!valid(p)) continue;
      const d = v5wDist(p, { x: tx, y: ty });
      if (d < bestD) { bestD = d; best = p; }
    }
  }
  const f = best || { x: band.xMin, y: band.yMin };
  return { x: r2(f.x), y: r2(f.y) };
}

function v5wSegHitsRect(a, b, r) {
  if (!a || !b || !r) return false;
  for (let i = 0; i <= 28; i += 1) {
    const t = i / 28;
    const x = a.x + (b.x - a.x) * t;
    const y = a.y + (b.y - a.y) * t;
    if (x > r.xMin + 0.4 && x < r.xMax - 0.4 && y > r.yMin + 0.4 && y < r.yMax - 0.4) return true;
  }
  return false;
}

/** 路径规划：直线不穿 avoid 就直达；否则经场景 hub（garden=池北草岸）绕行。返回不含 from 的路径点列表。 */
function v5wPlanRoute(scene, from, to) {
  const sc = V5W_SCENES.indexOf(scene) >= 0 ? scene : 'room';
  const end = { x: Number(to && to.x) || 0, y: Number(to && to.y) || 0 };
  const start = { x: Number(from && from.x) || 0, y: Number(from && from.y) || 0 };
  const avoid = V5W_WALK_AVOID[sc] || [];
  if (!avoid.length) return [end];
  const hit = (a, b) => avoid.some((r) => v5wSegHitsRect(a, b, r));
  if (!hit(start, end)) return [end];
  const hubs = V5W_WALK_HUBS[sc] || [];
  let best = null;
  for (let i = 0; i < hubs.length; i += 1) {
    const hb = { x: hubs[i].x, y: hubs[i].y };
    if (hit(start, hb) || hit(hb, end)) continue;
    const score = v5wDist(start, hb) + v5wDist(hb, end);
    if (!best || score < best.score) best = { score, hub: hb };
  }
  return best ? [best.hub, end] : [end];
}

function v5wRouteLen(from, route) {
  let total = 0;
  let prev = from || { x: 0, y: 0 };
  for (let i = 0; i < (route || []).length; i += 1) {
    total += v5wDist(prev, route[i]);
    prev = route[i];
  }
  return total;
}

/** 沿 from→route… 折线按比例 e（0..1，按长度）取坐标。关键帧、点击接管和 rAF 共用。 */
function v5wRoutePos(from, route, e) {
  const pts = [{ x: Number(from && from.x) || 0, y: Number(from && from.y) || 0 }];
  for (let i = 0; i < (route || []).length; i += 1) pts.push({ x: Number(route[i].x) || 0, y: Number(route[i].y) || 0 });
  if (pts.length < 2) return pts[0];
  const lens = [];
  let total = 0;
  for (let i = 1; i < pts.length; i += 1) {
    const d = v5wDist(pts[i - 1], pts[i]);
    lens.push(d);
    total += d;
  }
  if (!(total > 0)) return pts[pts.length - 1];
  let remain = Math.max(0, Math.min(1, Number(e) || 0)) * total;
  for (let i = 0; i < lens.length; i += 1) {
    if (remain <= lens[i] || i === lens.length - 1) {
      const f = lens[i] > 0 ? Math.max(0, Math.min(1, remain / lens[i])) : 1;
      return {
        x: pts[i].x + (pts[i + 1].x - pts[i].x) * f,
        y: pts[i].y + (pts[i + 1].y - pts[i].y) * f,
      };
    }
    remain -= lens[i];
  }
  return pts[pts.length - 1];
}

/** playful burst 掷骰：r1 < 16% → 在 trot/hop/slide/spin 里挑一个；否则 null。 */
function v5wBurstKind(rand) {
  const rnd = typeof rand === 'function' ? rand : Math.random;
  const r1 = Number(rnd());
  if (!(r1 < V5W_BURST_CHANCE)) return null;
  const r2 = Math.max(0, Math.min(0.999999, Number(rnd()) || 0));
  const i = Math.max(0, Math.min(V5W_BURST_KINDS.length - 1, Math.floor(r2 * V5W_BURST_KINDS.length)));
  return V5W_BURST_KINDS[i];
}

/** 选下一站（纯函数，rand 可注入）：
 *  首次出门 → 窗边/池塘/柜台；有未读包裹 → 先去看包裹；有新明信片/墙上有卡 → 去看墙；
 *  否则按权重：随机漫游（1–5s 小停；刚逛完更可能接着逛）或去锚点做事（避开刚去过的 2 个点 → 不固定顺序）。 */
function v5wChooseNext(opts) {
  const o = opts || {};
  const scene = V5W_SCENES.indexOf(o.scene) >= 0 ? o.scene : 'room';
  const rand = typeof o.rand === 'function' ? o.rand : Math.random;
  const flags = o.flags || {};
  const returning = o.returning === true;
  const hasPostcards = o.hasPostcards === true;
  const newPostcard = o.newPostcard === true;
  const list = V5W_ANCHORS[scene] || V5W_ANCHORS.room;
  const pickFrom = (pool) => {
    const i = Math.max(0, Math.min(pool.length - 1, Math.floor(rand() * pool.length)));
    return pool[i];
  };
  if (o.first === true) {
    const fa = list.find((a) => a.id === V5W_FIRST_TARGET[scene]);
    if (fa) return { id: fa.id, act: v5wRandomActs(fa.acts)[0], why: 'first' };
  }
  if (scene === 'room' && returning && !flags.parcelDone && o.current !== 'parcel') {
    return { id: 'parcel', act: 'lookup', why: 'parcel' };
  }
  if (scene === 'room' && hasPostcards && o.current !== 'wall'
    && (!flags.wallVisit || (newPostcard && !flags.wallNewSeen))) {
    return { id: 'wall', act: 'lookup', why: 'wall' };
  }
  // 按权重：漫游 vs 去锚点做事；刚 roam/burst 完 → 更可能接着逛（偶尔连续 roam）
  const roamW = (o.lastWhy === 'roam' || o.lastWhy === 'burst') ? V5W_ROAM_CHAIN_WEIGHT : V5W_ROAM_WEIGHT;
  if (rand() < roamW) {
    const cp = o.currentPos;
    const from = (cp && Number.isFinite(Number(cp.x)) && Number.isFinite(Number(cp.y)))
      ? { x: Number(cp.x), y: Number(cp.y) }
      : (v5wAnchorAt(scene, o.current) || list[0]);
    const pt = v5wRoamPoint(scene, from, rand);
    const act = pickFrom(v5wRandomActs(V5W_ROAM_ACTS));
    return { id: 'roam', x: pt.x, y: pt.y, face: pt.face, act, why: 'roam' };
  }
  const recent = Array.isArray(o.recent) ? o.recent : [];
  let options = list.filter((a) => a.id !== o.current && recent.indexOf(a.id) < 0);
  if (!options.length) options = list.filter((a) => a.id !== o.current);
  if (!options.length) options = list;
  const target = pickFrom(options);
  const acts = v5wRandomActs(target.acts);
  return { id: target.id, act: pickFrom(acts), why: 'normal' };
}

function v5wBubbleLines(scene) {
  const sc = V5W_SCENES.indexOf(scene) >= 0 ? scene : 'room';
  return V5W_BUBBLES.concat(V5W_SCENE_BUBBLES[sc] || []);
}

function v5wPickBubble(scene, rand) {
  const pool = v5wBubbleLines(scene);
  const r = typeof rand === 'function' ? rand() : Math.random();
  const i = Math.max(0, Math.min(pool.length - 1, Math.floor((Number(r) || 0) * pool.length)));
  return pool[i];
}

function v5wPickInternalLine(kind, rand) {
  const pool = V5W_INTERNAL_LINES[kind] || [];
  if (!pool.length) return '';
  const r = typeof rand === 'function' ? rand() : Math.random();
  const i = Math.max(0, Math.min(pool.length - 1, Math.floor((Number(r) || 0) * pool.length)));
  return pool[i];
}

/** 图集帧下标：与 81f 的 tgAtlasFrameIndex 同一套规则（cycle / pingpong / 停在末帧）。 */
function v5wFrameIndex(atlas, elapsed) {
  const frames = atlas && Array.isArray(atlas.frames) ? atlas.frames : [];
  const n = frames.length;
  if (!n) return -1;
  const fps = Number(atlas.fps) > 0 ? Number(atlas.fps) : 24;
  const t = Math.max(0, Number(elapsed) || 0);
  const step = Math.floor((t / 1000) * fps);
  if (atlas.loop === 'pingpong' && n > 1) {
    const period = 2 * n - 2;
    const p = ((step % period) + period) % period;
    return p < n ? p : period - p;
  }
  if (atlas.loop === false) return Math.min(step, n - 1);
  return ((step % n) + n) % n;
}

/** 在 ctx 里按「锚点=脚底中点」画当前帧；返回是否真的画了。 */
function v5wDrawPigFrame(ctx, atlas, elapsed, box, scale) {
  if (!ctx || !atlas || !Array.isArray(atlas.frames) || !atlas.frames.length) return false;
  const i = v5wFrameIndex(atlas, elapsed);
  if (i < 0) return false;
  const f = atlas.frames[i];
  const page = atlas.pages && atlas.pages[f.page];
  if (!page || !f.rect) return false;
  const off = Array.isArray(f.off) ? f.off : [box.ax, box.ay];
  const s = Number(scale) > 0 ? Number(scale) : 0.9;
  const dx = box.ax - off[0] * s;
  const dy = box.ay - off[1] * s;
  ctx.drawImage(page, f.rect[0], f.rect[1], f.rect[2], f.rect[3], dx, dy, f.rect[2] * s, f.rect[3] * s);
  return true;
}

/** 舞台百分比锚点 → 猪盒子的 left/top（盒子 340×300，锚点在盒子内的 170,280）。 */
function v5wActorStyle(x, y) {
  return {
    left: (Number(x) - V5W_ACTOR_OFF_X).toFixed(3) + '%',
    top: (Number(y) - V5W_ACTOR_OFF_Y).toFixed(3) + '%',
  };
}

// left/top 固定脚底原点。translate 的百分比相对于角色盒子，不受视口或 DPR 变化影响。
function v5wTranslate(x, y) {
  return 'translate3d(' + (100 * x / V5W_ACTOR_W_PCT).toFixed(4) + '%,'
    + (100 * y / V5W_ACTOR_H_PCT).toFixed(4) + '%,0)';
}

function v5wWalkEase(t) {
  return t < .5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t);
}

function v5wWalkKeyframes(w) {
  // 保留绕行拐点。额外按时间采样二次缓动，在 720px 舞台上插值误差小于半个像素。
  const times = new Set(Array.from({length: 41}, (_, i) => i / 40));
  for (let i = 1; i < w.route.length && w.routeLen > 0; i++) {
    const d = v5wRouteLen(w.from, w.route.slice(0, i)) / w.routeLen;
    times.add(d < .5 ? Math.sqrt(d / 2) : 1 - Math.sqrt((1 - d) / 2));
  }
  return Array.from(times).sort((a,b) => a-b).map((offset) => {
    const p = v5wRoutePos(w.from, w.route, v5wWalkEase(offset));
    return { offset, transform: v5wTranslate(p.x, p.y) };
  });
}

/* ═════════════════════ 图集加载（生产复用 81f 的 tgLoadActionAtlas；否则自建同形状 loader） ═════════════════════ */
const V5W_ATLAS = { meta: null, metaTask: null, actions: Object.create(null), pending: Object.create(null), images: Object.create(null), imagePending: Object.create(null) };

function v5wLoadImage(src) {
  return new Promise((resolve) => {
    if (typeof Image !== 'function') { resolve(null); return; }
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

async function v5wLoadMeta() {
  if (V5W_ATLAS.meta) return V5W_ATLAS.meta;
  if (V5W_ATLAS.metaTask) return V5W_ATLAS.metaTask;
  const task = (async () => {
    try {
      if (typeof fetch !== 'function') return null;
      const r = await fetch(V5W_API + '/runtime/atlas/atlas.json');
      if (!r || r.ok === false) return null;
      const meta = await r.json();
      if (!meta || typeof meta !== 'object' || !meta.actions || typeof meta.actions !== 'object') return null;
      V5W_ATLAS.meta = meta;
      return meta;
    } catch (_) {
      return null;
    }
  })().finally(() => {
    if (V5W_ATLAS.metaTask === task) V5W_ATLAS.metaTask = null;
  });
  V5W_ATLAS.metaTask = task;
  return task;
}

function v5wLoadPage(pageMeta) {
  const url = V5W_API + '/runtime/atlas/' + pageMeta.image;
  if (V5W_ATLAS.images[url]) return Promise.resolve(V5W_ATLAS.images[url]);
  if (V5W_ATLAS.imagePending[url]) return V5W_ATLAS.imagePending[url];
  const task = v5wLoadImage(url).then((img) => {
    if (img) V5W_ATLAS.images[url] = img;
    return img;
  }).finally(() => {
    if (V5W_ATLAS.imagePending[url] === task) delete V5W_ATLAS.imagePending[url];
  });
  V5W_ATLAS.imagePending[url] = task;
  return task;
}

async function v5wOwnLoadActionAtlas(name) {
  const requested = typeof name === 'string' && name ? name : 'idle';
  const meta = await v5wLoadMeta();
  if (!meta) return null;
  const actions = meta.actions || {};
  const usable = (n) => {
    const a = actions[n];
    return a && Array.isArray(a.frames) && a.frames.length ? a : null;
  };
  const resolved = usable(requested) ? requested : (usable('idle') ? 'idle' : '');
  if (!resolved) return null;
  if (V5W_ATLAS.actions[resolved]) return V5W_ATLAS.actions[resolved];
  if (V5W_ATLAS.pending[resolved]) return V5W_ATLAS.pending[resolved];
  const action = actions[resolved];
  const pageList = Array.isArray(meta.pages) ? meta.pages : [];
  const task = (async () => {
    try {
      const pageIds = [];
      for (let i = 0; i < action.frames.length; i += 1) {
        const f = action.frames[i];
        if (f && f.page && pageIds.indexOf(f.page) < 0) pageIds.push(f.page);
      }
      const pages = {};
      for (let j = 0; j < pageIds.length; j += 1) {
        const id = pageIds[j];
        const pm = pageList.find((p) => p && p.id === id);
        if (!pm || !pm.image) continue;
        pages[id] = await v5wLoadPage(pm);
      }
      const atlas = {
        action: resolved,
        requested,
        frames: action.frames,
        pages,
        anchor: Array.isArray(action.anchor) ? action.anchor : (Array.isArray(meta.anchor) ? meta.anchor : [0, 0]),
        fps: Number(action.fps) > 0 ? Number(action.fps) : 24,
        loop: action.loop === 'pingpong' || action.loop === false ? action.loop : 'cycle',
      };
      V5W_ATLAS.actions[resolved] = atlas;
      return atlas;
    } catch (_) {
      return null;
    }
  })().finally(() => {
    if (V5W_ATLAS.pending[resolved] === task) delete V5W_ATLAS.pending[resolved];
  });
  V5W_ATLAS.pending[resolved] = task;
  return task;
}

/** 生产里 81f 已在同作用域：优先复用它的图集缓存（和旧舞台共用页图）；不在时走 88 自己的 loader。 */
function v5wLoadActionAtlas(name) {
  if (typeof tgLoadActionAtlas === 'function') return tgLoadActionAtlas(name);
  return v5wOwnLoadActionAtlas(name);
}

/**
 * V5.2 床边日记本：纯 CSS/HTML 画的小纸本（封面 / 纸页 / 书脊 / 松紧带 / 月牙徽记 / 书签带 / 小铅笔）。
 * 返回一组子节点，塞进 room 的 diary 热点 <button> 里——道具本身就是热区，不是隐形热区；
 * 样式在 33-world-stage-css.js 的「床边日记本」段（含夜间提亮 + 暖晕）。
 */
function v5wDiaryBody() {
  return [
    h('span', { key: 'book', className: 'v5w-diary-book', 'aria-hidden': 'true' },
      h('span', { key: 'pages', className: 'v5w-diary-pages' }),
      h('span', { key: 'cover', className: 'v5w-diary-cover' },
        h('span', { key: 'spine', className: 'v5w-diary-spine' }),
        h('span', { key: 'band', className: 'v5w-diary-band' }),
        h('span', { key: 'mark', className: 'v5w-diary-mark' }),
      ),
      h('span', { key: 'ribbon', className: 'v5w-diary-ribbon' }),
      h('span', { key: 'pencil', className: 'v5w-diary-pencil' }),
    ),
  ];
}

/**
 * V6 三叶草小铺：纯 CSS/HTML 画的小摊（绿白条纹雨棚 / 三叶草木招牌 / 木柜台 / 小罐 / 草叶 / 暖灯）。
 * 返回一组子节点，塞进 garden 的 shop 热点 <button> 里——小摊本身就是可点热区；
 * 样式在 33-world-stage-css.js 的「三叶草小铺」段（含夜间暖灯 + 暖晕）。
 */
function v5wShopBody() {
  return [
    h('span', { key: 'stall', className: 'v5w-shop-stall', 'aria-hidden': 'true' },
      h('span', { key: 'awning', className: 'v5w-shop-awning' }),
      h('span', { key: 'lamp', className: 'v5w-shop-lamp' }),
      h('span', { key: 'sign', className: 'v5w-shop-sign' },
        h('span', { key: 'mark', className: 'v5w-shop-mark' }),
      ),
      h('span', { key: 'counter', className: 'v5w-shop-counter' }),
      h('span', { key: 'jar-a', className: 'v5w-shop-jar v5w-shop-jar-a' }),
      h('span', { key: 'jar-b', className: 'v5w-shop-jar v5w-shop-jar-b' }),
      h('span', { key: 'sprig-a', className: 'v5w-shop-sprig v5w-shop-sprig-a' }),
      h('span', { key: 'sprig-b', className: 'v5w-shop-sprig v5w-shop-sprig-b' }),
    ),
  ];
}

/* ═════════════════════ WorldStage 组件 ═════════════════════ */

function WorldStage(props) {
  const p = props || {};
  const scene = V5W_SCENES.indexOf(p.scene) >= 0 ? p.scene : 'room';
  const away = p.away === true;
  const returning = !away && p.returning === true && scene === 'room';
  const newPostcard = p.newPostcard === true;
  const postcards = v5wNormalizePostcards(p.postcards);
  const wallCards = postcards.slice(0, V5W_WALL_MAX);
  const clovers = v5wClampClovers(p.clovers);
  const charms = v5wNormalizeCharms(p.charms);
  const charmList = v5wCharmLayout(charms);
  const paused = p.paused === true;
  const hourOverride = p.hour != null && p.hour !== '' && Number.isFinite(Number(p.hour)) ? Number(p.hour) : null;

  const [mediaReduced, setMediaReduced] = React.useState(false);
  const reduced = p.reduced === true || (p.reduced !== false && mediaReduced);
  const [daypart, setDaypart] = React.useState(() => v5wDaypartForHour(hourOverride != null ? hourOverride : new Date().getHours()));
  const [ui, setUi] = React.useState(() => {
    const s = v5wStartAnchor(scene);
    return { scene, action: 'idle', pos: s.id, moving: false, left: s.face === 'left' };
  });
  const [bubble, setBubble] = React.useState(null);
  const [note, setNote] = React.useState(null);
  const [musicOn, setMusicOn] = React.useState(false);
  const [pondFx, setPondFx] = React.useState(0);
  const [treeFx, setTreeFx] = React.useState(0);
  const [pigeonFx, setPigeonFx] = React.useState(0);
  const [windowFx, setWindowFx] = React.useState(0);

  const rootRef = React.useRef(null);
  const pigCanvasRef = React.useRef(null);
  const actorRef = React.useRef(null);
  const engineRef = React.useRef(null);
  const cbRef = React.useRef({});
  cbRef.current = { onHotspot: p.onHotspot };
  const pausedRef = React.useRef(false);
  pausedRef.current = paused;
  // 720px 舞台上角色盒约 159×141 CSS px。按源帧密度绘制，高于 2x DPR 再加采样。
  const density = Math.max(1, Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio || 1) / 2));
  const returningRef = React.useRef(false);
  returningRef.current = returning;
  const newPostcardRef = React.useRef(false);
  newPostcardRef.current = newPostcard;
  const postcardsRef = React.useRef([]);
  postcardsRef.current = wallCards;
  const atlasRef = React.useRef({});
  const posRef = React.useRef(v5wStartAnchor(scene));
  const bubbleSeqRef = React.useRef(0);
  const noteSeqRef = React.useRef(0);
  const musicOnRef = React.useRef(false);

  // 系统偏好：prefers-reduced-motion（props.reduced 可强制覆盖）
  React.useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setMediaReduced(!!mq.matches);
    on();
    if (mq.addEventListener) mq.addEventListener('change', on);
    else if (mq.addListener) mq.addListener(on);
    return () => {
      if (mq.removeEventListener) mq.removeEventListener('change', on);
      else if (mq.removeListener) mq.removeListener(on);
    };
  }, []);

  // 真实本地小时 → 日夜色调（每 2 分钟对一次表；hour 仅预览时可固定）
  React.useEffect(() => {
    const calc = () => {
      const h = hourOverride != null ? hourOverride : new Date().getHours();
      setDaypart(v5wDaypartForHour(h));
    };
    calc();
    if (hourOverride != null) return undefined;
    const t = setInterval(calc, 120000);
    return () => clearInterval(t);
  }, [hourOverride]);

  // 气泡 / 场景小字自动收声
  React.useEffect(() => {
    if (!bubble) return undefined;
    const t = setTimeout(() => {
      setBubble((cur) => (cur && cur.id === bubble.id ? null : cur));
    }, bubble.ttl || 2900);
    return () => clearTimeout(t);
  }, [bubble]);
  React.useEffect(() => {
    if (!note) return undefined;
    const t = setTimeout(() => {
      setNote((cur) => (cur && cur.id === note.id ? null : cur));
    }, 2500);
    return () => clearTimeout(t);
  }, [note]);

  // 引擎：自主 AI + 图集逐帧 + 气泡（scene / away / reduced 变化就整段重来；图集缓存跨场景复用）
  React.useEffect(() => {
    const start = v5wStartAnchor(scene);
    const atl = atlasRef.current;
    const reducedNow = reduced;
    const isAway = away;
    let disposed = false;
    let rafId = 0;
    let wakeTimer = 0;
    let motion = null;
    const stopMotion = () => { if (motion) motion.cancel(); motion = null; };
    let lastReal = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    let lastMainSig = '';
    let firstBubbleTimer = 0;
    let lastPokeBubbleAt = -1e9;

    const ai = {
      clock: 0,
      pos: { x: start.x, y: start.y },
      anchor: start.id,
      face: start.face || 'right',
      action: 'idle',
      actionSince: 0,
      phase: 'act',
      nextAt: reducedNow ? Infinity : 1250,
      walk: null,
      first: true,
      resumeAt: 0,
      recent: [],
      lastWhy: '',
      burstCool: 0,
      flags: { parcelDone: false, wallVisit: false, wallNewSeen: false, wallTopId: '' },
    };
    posRef.current = { x: start.x, y: start.y };
    engineRef.current = null;
    if (isAway) return undefined;

    const loading = new Set();
    const loadOne = (name) => {
      if (disposed || atl[name] || loading.has(name)) return;
      if (name !== 'idle' && !V5W_OPTIONAL_ACTIONS.has(name)) return;
      loading.add(name);
      v5wLoadActionAtlas(name).then((a) => {
        if (disposed || !a) return;
        atl[name] = a;
        if (name === ai.action || name === 'idle') {
          if (pausedRef.current && !document.hidden && !lastMainSig) drawMain(ai.clock);
          else schedule(0);
        }
      }).catch(() => {}).finally(() => loading.delete(name));
    };

    const pushUi = (patch) => {
      if (disposed) return;
      loadOne(ai.action);
      setUi(Object.assign({
        scene,
        action: ai.action,
        pos: ai.anchor,
        moving: ai.phase === 'walk',
        left: ai.face === 'left',
      }, patch || {}));
    };

    const moveActor = (x, y) => {
      posRef.current = { x, y };
      ai.pos = posRef.current;
      const el = actorRef.current;
      if (!motion && el && el.style) el.style.transform = v5wTranslate(x, y);
    };

    // 点击会落在两次图集绘制之间，按屏幕上正在播放的时间接管位置。
    const interruptWalk = () => {
      const w = ai.walk;
      if (!w) return;
      const t = motion && motion.currentTime != null && w.dur > 0
        ? Math.max(0, Math.min(1, motion.currentTime / w.dur)) : null;
      const p = t == null ? ai.pos : v5wRoutePos(w.from, w.route, v5wWalkEase(t));
      stopMotion();
      moveActor(p.x, p.y);
      ai.walk = null;
    };

    const showBubble = (text, x, y, ttl) => {
      if (disposed || !text) return;
      bubbleSeqRef.current += 1;
      setBubble({
        id: bubbleSeqRef.current,
        text: String(text).slice(0, 22),
        x: Math.max(20, Math.min(80, Number(x) || 50)),
        y: Math.max(8, (Number(y) || 70) - 27),
        ttl: ttl || 2900,
      });
    };

    const arrive = (walk, clock) => {
      stopMotion();
      ai.pos = { x: walk.to.x, y: walk.to.y };
      ai.anchor = walk.anchor;
      ai.face = walk.face || ai.face;
      ai.phase = 'act';
      ai.walk = null;
      ai.action = walk.act || 'lookup';
      ai.actionSince = clock;
      ai.lastWhy = walk.why || 'normal';
      // V7：漫游 / burst / 被召唤后只小停 1–5 秒；去锚点做事仍是 6–14 秒
      const isRoamStop = walk.why === 'roam' || walk.why === 'burst' || walk.why === 'summon';
      let dwell = isRoamStop ? v5wRoamDwellMs(Math.random) : v5wDwellMs(Math.random);
      if (walk.why === 'parcel' || walk.why === 'wall') dwell = Math.min(dwell, 9000);
      // 有包裹 / 新明信片在等它时，这一站不坐太久：过一会儿就自己踱过去看
      if (scene === 'room' && !ai.flags.parcelDone && returningRef.current) dwell = Math.min(dwell, 2800);
      else if (scene === 'room' && newPostcardRef.current && !ai.flags.wallNewSeen && postcardsRef.current.length) dwell = Math.min(dwell, 2800);
      ai.nextAt = clock + dwell;
      if (walk.why === 'parcel') ai.flags.parcelDone = true;
      if (walk.why === 'wall') {
        ai.flags.wallVisit = true;
        if (newPostcardRef.current) ai.flags.wallNewSeen = true;
      }
      // 记住最近去过的 2 个锚点 → 下一站不按固定顺序回访
      if (walk.anchor && walk.anchor !== 'roam' && walk.anchor !== 'parcel' && walk.anchor !== 'wall') {
        ai.recent = [walk.anchor].concat(ai.recent.filter((id) => id !== walk.anchor)).slice(0, 2);
      }
      moveActor(ai.pos.x, ai.pos.y);
      pushUi({ action: ai.action, pos: ai.anchor, moving: false, left: ai.face === 'left' });
      if (walk.why === 'parcel' || walk.why === 'wall') {
        showBubble(V5W_ACT_LINES[walk.anchor] || '', ai.pos.x, ai.pos.y, 3300);
      } else if (isRoamStop ? (Math.random() < 0.22) : (Math.random() < 0.16)) {
        const line = isRoamStop ? v5wPickBubble(scene, Math.random) : V5W_ACT_LINES[walk.anchor];
        if (line) showBubble(line, ai.pos.x, ai.pos.y);
      }
    };

    const startWalkTo = (target, act, why, clock, moveOpts) => {
      if (!target) return false;
      if (!atl.walk && !reducedNow) { loadOne('walk'); ai.nextAt = clock + 450; return false; }
      const from = { x: ai.pos.x, y: ai.pos.y };
      const left = target.x < from.x;
      const route = v5wPlanRoute(scene, from, target);
      const routeLen = v5wRouteLen(from, route);
      const forced = moveOpts && V5W_MOVE_CLIPS.indexOf(moveOpts.clip) >= 0 ? moveOpts.clip : '';
      const clip = forced || v5wMoveClip({ from, to: target, rand: Math.random });
      ai.phase = 'walk';
      ai.face = left ? 'left' : 'right';
      ai.walk = {
        from,
        fromAnchor: ai.anchor,
        to: { x: target.x, y: target.y },
        route,
        routeLen,
        start: clock,
        dur: v5wMoveMs(from, target, clip, routeLen),
        anchor: target.id,
        act: act || v5wRandomActs(target.acts)[0],
        why: why || 'normal',
        face: ai.face,
        clip,
      };
      ai.action = clip;
      ai.actionSince = clock;
      ai.lastWhy = why || 'normal';
      loadOne(ai.walk.act);
      stopMotion();
      const el = actorRef.current;
      if (el && typeof el.animate === 'function' && ai.walk.dur > 0) {
        try {
          motion = el.animate(v5wWalkKeyframes(ai.walk), {duration: ai.walk.dur, fill:'forwards'});
        } catch (_) { motion = null; } // 宿主不支持百分比关键帧时走 rAF
      }
      pushUi({ action: clip, pos: target.id, moving: true, left: ai.face === 'left' });
      return true;
    };

    const startNext = (clock) => {
      if (!returningRef.current) ai.flags.parcelDone = false;
      const topCardId = postcardsRef.current.length ? postcardsRef.current[0].id : '';
      if (!topCardId) { ai.flags.wallVisit = false; ai.flags.wallNewSeen = false; ai.flags.wallTopId = ''; }
      else if (topCardId !== ai.flags.wallTopId) {
        // 墙上最新一张换了（刚钉上新明信片）：当回事，踱过去看一眼
        ai.flags.wallTopId = topCardId;
        ai.flags.wallVisit = false;
        ai.flags.wallNewSeen = false;
      }
      if (!newPostcardRef.current) ai.flags.wallNewSeen = false;

      // V7.1 playful burst：没有首站/包裹/明信片在等时 → 11% 偶发（trot/hop/slide/spin）；一次 burst 后冷却 2 站
      const returningNow = returningRef.current && scene === 'room';
      const hasPcNow = postcardsRef.current.length > 0 && scene === 'room';
      const newPcNow = newPostcardRef.current && scene === 'room';
      const forcedNow = ai.first === true
        || (returningNow && !ai.flags.parcelDone && ai.anchor !== 'parcel')
        || (hasPcNow && ai.anchor !== 'wall' && (!ai.flags.wallVisit || (newPcNow && !ai.flags.wallNewSeen)));
      if (!forcedNow) {
        if (ai.burstCool > 0) {
          ai.burstCool -= 1;               // 冷却：这几站只走普通 roam / 锚点，不掷 burst
        } else {
          const burst = v5wBurstKind(Math.random);
          if (burst === 'spin') {
            ai.phase = 'act';
            ai.action = V5W_SPIN_CLIP;
            ai.actionSince = clock;
            ai.lastWhy = 'burst';
            ai.burstCool = V5W_BURST_COOLDOWN;
            ai.nextAt = clock + 1500 + Math.round(Math.random() * 900);
            pushUi({ action: ai.action, pos: ai.anchor, moving: false, left: ai.face === 'left' });
            if (Math.random() < 0.35) showBubble(v5wPickBubble(scene, Math.random), ai.pos.x, ai.pos.y);
            return;
          }
          if (burst && V5W_BURST_CLIPS[burst]) {
            const from = { x: ai.pos.x, y: ai.pos.y };
            const pt = v5wRoamPoint(scene, from, Math.random, burst === 'trot' ? V5W_BURST_MIN_DIST : 8);
            if (startWalkTo({ id: 'roam', x: pt.x, y: pt.y }, 'idle', 'burst', clock, { clip: V5W_BURST_CLIPS[burst] })) {
              ai.burstCool = V5W_BURST_COOLDOWN;
              return;
            }
          }
        }
      }

      const pick = v5wChooseNext({
        scene,
        current: ai.anchor,
        currentPos: { x: ai.pos.x, y: ai.pos.y },
        returning: returningNow,
        hasPostcards: hasPcNow,
        newPostcard: newPcNow,
        flags: ai.flags,
        first: ai.first,
        recent: ai.recent,
        lastWhy: ai.lastWhy,
        rand: Math.random,
      });
      ai.first = false;
      if (pick.id === 'roam') {
        // 随机漫游点（不是锚点）：过去后随机停 1–5 秒；data-v5-pig-pos 会是 'roam'
        startWalkTo({ id: 'roam', x: pick.x, y: pick.y }, pick.act || 'idle', 'roam', clock);
        return;
      }
      const target = v5wAnchorAt(scene, pick.id);
      if (!target) { ai.nextAt = clock + 1200; return; }
      if (target.id === ai.anchor) {
        ai.phase = 'act';
        ai.action = pick.act;
        ai.actionSince = clock;
        ai.nextAt = clock + v5wDwellMs(Math.random);
        pushUi({ action: ai.action, pos: ai.anchor, moving: false });
        return;
      }
      startWalkTo(target, pick.act, pick.why, clock);
    };

    const advanceAi = (clock) => {
      if (ai.phase === 'walk' && ai.walk) {
        const w = ai.walk;
        const t = w.dur > 0 ? Math.max(0, Math.min(1, (clock - w.start) / w.dur)) : 1;
        const e = v5wWalkEase(t);
        const p = v5wRoutePos(w.from, w.route || [w.to], e);
        moveActor(p.x, p.y);
        if (t >= 1) arrive(w, clock);
        return;
      }
      if (ai.phase === 'interrupt') {
        if (clock >= ai.resumeAt) {
          ai.phase = 'act';
          ai.action = 'idle';
          ai.actionSince = clock;
          ai.nextAt = clock + 420;
          pushUi({ action: 'idle', pos: ai.anchor, moving: false });
        }
        return;
      }
      if (clock >= ai.nextAt) startNext(clock);
    };

    const tickReduced = (clock) => {
      if (ai.phase === 'interrupt' && clock >= ai.resumeAt) {
        ai.phase = 'act';
        ai.action = 'idle';
        ai.actionSince = clock;
        ai.nextAt = Infinity;
        pushUi({ action: 'idle', pos: ai.anchor, moving: false });
      }
    };

    const poke = () => {
      if (disposed || isAway) return;
      if (reducedNow) lastReal = performance.now();
      schedule(0);
      const clock = ai.clock;
      if (ai.phase === 'walk' && ai.walk) {
        // 半路被摸：停在原地，但「还没到那一站」——恢复后仍会重新走去（如包裹/明信片墙）
        ai.anchor = ai.walk.fromAnchor || ai.anchor;
        interruptWalk();
      }
      ai.phase = 'interrupt';
      ai.action = V5W_POKE_ACTS[Math.floor(Math.random() * V5W_POKE_ACTS.length)];
      ai.actionSince = clock;
      ai.resumeAt = clock + 1700;
      ai.nextAt = Infinity;
      pushUi({ action: ai.action, pos: ai.anchor, moving: false, left: ai.face === 'left' });
      const realNow = Date.now();
      if (realNow - lastPokeBubbleAt >= 2300) {
        lastPokeBubbleAt = realNow;
        showBubble(v5wPickBubble(scene, Math.random), ai.pos.x, ai.pos.y);
      }
    };

    const nudge = (anchorId) => {
      if (disposed || isAway || reducedNow) return;
      schedule(0);
      const target = v5wAnchorAt(scene, anchorId);
      if (!target || ai.phase === 'walk' || ai.phase === 'interrupt') return;
      if (ai.anchor === anchorId) {
        ai.phase = 'act';
        ai.action = 'lookup';
        ai.actionSince = ai.clock;
        ai.nextAt = ai.clock + 7000;
        pushUi({ action: 'lookup', pos: ai.anchor, moving: false });
        return;
      }
      ai.first = false;
      startWalkTo(target, 'lookup', 'nudge', ai.clock);
    };

    /** V7.1 空地召唤：舞台空白点击 → 吸附到最近可行走点 → 用「移动-小跑」跑过去（why='summon'，小停 1–5s 后继续过日子）。 */
    const goTo = (raw) => {
      if (disposed || isAway || reducedNow || pausedRef.current) return false;
      const pt = v5wCallPoint(scene, raw);
      if (!pt) return false;
      schedule(0);
      interruptWalk();
      const from = { x: ai.pos.x, y: ai.pos.y };
      if (v5wDist(from, pt) < 1.2) {
        // 点的就是脚边：不原地瞎跑，停下来张望一下
        ai.phase = 'act';
        ai.action = 'lookup';
        ai.actionSince = ai.clock;
        ai.lastWhy = 'summon';
        ai.nextAt = ai.clock + v5wRoamDwellMs(Math.random);
        pushUi({ action: 'lookup', pos: ai.anchor, moving: false, left: ai.face === 'left' });
        return true;
      }
      ai.first = false;
      return startWalkTo({ id: 'roam', x: pt.x, y: pt.y }, 'lookup', 'summon', ai.clock, { clip: '移动-小跑' });
    };

    const drawMain = (clock) => {
      if (isAway) return;
      const cv = pigCanvasRef.current;
      if (!cv || typeof cv.getContext !== 'function') return;
      const action = ai.action || 'idle';
      let atlas = atl[action];
      if (!atlas || !Array.isArray(atlas.frames) || !atlas.frames.length) {
        // 新移动片段还在加载（或缺失）时：走路先退 walk，其余退 idle（画面不空白）
        atlas = (ai.phase === 'walk' && atl.walk) ? atl.walk : atl.idle;
      }
      if (!atlas || !Array.isArray(atlas.frames) || !atlas.frames.length) return;
      const elapsed = reducedNow ? 0 : Math.max(0, clock - ai.actionSince);
      const rate = ai.phase === 'walk' ? (V5W_MOVE_RATE[action] || 1) : 1;   // 小跑步频更快
      const fi = v5wFrameIndex(atlas, elapsed * rate);
      const frameMs = 1000 / ((atlas.fps || 24) * rate);
      const wait = frameMs - elapsed % frameMs;
      const sig = cv.width + '|' + action + '|' + (atlas.action || '') + '|' + fi;
      if (sig === lastMainSig) return wait;
      const ctx = cv.getContext('2d');
      if (!ctx) return;
      lastMainSig = sig;
      ctx.setTransform(cv.width / V5W_ACTOR_BOX.w, 0, 0, cv.height / V5W_ACTOR_BOX.h, 0, 0);
      ctx.clearRect(0, 0, V5W_ACTOR_BOX.w, V5W_ACTOR_BOX.h);
      // 轻量景深：越靠近画面下沿（离镜头越近）越大一点，0.94×–1.08×
      const depth = 0.94 + Math.max(0, Math.min(1, (ai.pos.y - 76) / 16)) * 0.14;
      v5wDrawPigFrame(ctx, atlas, elapsed * rate, V5W_ACTOR_BOX, (V5W_PIG_SCALE[scene] || 0.9) * depth);
      return wait;
    };

    const tick = () => {
      rafId = 0;
      if (blocked()) return;
      const nowReal = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      let dt = nowReal - lastReal;
      lastReal = nowReal;
      if (!(dt > 0)) dt = 0;
      if (!reducedNow && dt > 200) dt = 200;
      ai.clock += dt;
      if (reducedNow) tickReduced(ai.clock);
      else advanceAi(ai.clock);
      const wait = drawMain(ai.clock);
      if (reducedNow) {
        if (ai.phase === 'interrupt') schedule(ai.resumeAt - ai.clock);
        return;
      }
      const next = ai.phase === 'walk' && ai.walk ? ai.walk.start + ai.walk.dur
        : ai.phase === 'interrupt' ? ai.resumeAt : ai.nextAt;
      // 移动由合成器插值，主线程按图集帧和状态边界醒来。老环境仍按 rAF 沿折线走。
      // 不提前轮询。高刷下提前 7ms 会在同一张图集帧内反复唤醒。
      schedule(ai.walk && !motion ? 0 : Math.min(wait || 100, next - ai.clock));
    };

    const blocked = () => disposed || pausedRef.current || document.hidden;
    const schedule = (delay) => {
      if (wakeTimer) clearTimeout(wakeTimer);
      wakeTimer = 0;
      if (blocked() || rafId) return;
      if (delay > 1) wakeTimer = setTimeout(() => schedule(0), delay);
      else rafId = window.requestAnimationFrame(tick);
    };
    const stopFrames = () => {
      if (wakeTimer) clearTimeout(wakeTimer);
      if (rafId) window.cancelAnimationFrame(rafId);
      wakeTimer = rafId = 0;
    };
    const syncVisibility = () => {
      stopFrames();
      if (blocked()) {
        if (motion) motion.pause();
        if (!disposed && !document.hidden) drawMain(ai.clock);
        return;
      }
      lastReal = performance.now();
      if (motion) motion.play();
      schedule(0);
    };
    document.addEventListener('visibilitychange', syncVisibility);
    engineRef.current = { poke, nudge, goTo };
    engineRef.current.syncVisibility = syncVisibility;
    moveActor(start.x, start.y);
    pushUi({ action: 'idle', pos: start.id, moving: false, left: start.face === 'left' });
    if (!reducedNow) loadOne('walk');
    else firstBubbleTimer = setTimeout(() => {
      if (!disposed) showBubble(v5wPickBubble(scene, Math.random), ai.pos.x, ai.pos.y, 4200);
    }, 550);
    schedule(0);

    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', syncVisibility);
      stopFrames();
      stopMotion();
      if (firstBubbleTimer) clearTimeout(firstBubbleTimer);
      engineRef.current = null;
    };
  }, [scene, away, reduced]);
  React.useEffect(() => {
    if (engineRef.current) engineRef.current.syncVisibility();
  }, [paused, density]);

  /* —— 内部热点（window/radio/pond/tree/pigeon）：自己演一小下，不回调 89 —— */
  const showNote = (spotId, text) => {
    const spot = v5wHotspotById(scene, spotId);
    if (!spot || !text) return;
    noteSeqRef.current += 1;
    setNote({ id: noteSeqRef.current, text, x: spot.x + spot.w / 2, y: spot.y + spot.h / 2 });
  };

  const fire = (id) => {
    const cb = cbRef.current.onHotspot;
    if (typeof cb !== 'function') return;
    try { cb(id); } catch (_) { /* 上层异常不拖垮舞台 */ }
  };

  const handleInternal = (id) => {
    if (id === 'window') {
      setWindowFx((n) => n + 1);
      showNote('window', v5wPickInternalLine('window', Math.random));
      if (engineRef.current) engineRef.current.nudge('window');
      return;
    }
    if (id === 'radio') {
      const next = !musicOnRef.current;
      musicOnRef.current = next;
      setMusicOn(next);
      showNote('radio', v5wPickInternalLine(next ? 'radioOn' : 'radioOff', Math.random));
      return;
    }
    if (id === 'pond') {
      setPondFx((n) => n + 1);
      showNote('pond', v5wPickInternalLine('pond', Math.random));
      if (engineRef.current) engineRef.current.nudge('pond');
      return;
    }
    if (id === 'tree') {
      setTreeFx((n) => n + 1);
      showNote('tree', v5wPickInternalLine('tree', Math.random));
      if (engineRef.current) engineRef.current.nudge('tree');
      return;
    }
    if (id === 'pigeon') {
      setPigeonFx((n) => n + 1);
      showNote('pigeon', v5wPickInternalLine('pigeon', Math.random));
    }
  };

  const handleHot = (id) => {
    const spot = v5wHotspotById(scene, id);
    if (spot && spot.internal) { handleInternal(id); return; }
    fire(id);
  };

  const onPigClick = (e) => {
    if (e && e.stopPropagation) e.stopPropagation();
    if (engineRef.current) engineRef.current.poke();
  };

  /** V7.1 舞台空白点击 → 叫猪过来（不抢热点/猪/按钮的点击；reduced / paused / away 不响应）。 */
  const onStageClick = (e) => {
    if (away || reduced || paused) return;
    const t = e && e.target;
    if (!t || typeof t.closest !== 'function') return;
    if (t.closest('[data-v5-hot],button,a,input,select,textarea,[data-v5-pig],[data-v5-shop-hit]')) return;
    const root = rootRef.current;
    const eng = engineRef.current;
    if (!root || typeof root.getBoundingClientRect !== 'function' || !eng || typeof eng.goTo !== 'function') return;
    const r = root.getBoundingClientRect();
    if (!(r.width > 0) || !(r.height > 0)) return;
    eng.goTo({ x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 });
  };

  /* —— 渲染派生值 —— */
  const art = V5W_ART[scene] || V5W_ART.room;
  const start = v5wStartAnchor(scene);
  const same = ui.scene === scene;
  const pigAction = away ? 'none' : (same ? ui.action : 'idle');
  const pigPos = away ? 'away' : (same ? ui.pos : start.id);
  const pigMoving = !away && same && ui.moving;
  const pigLeft = same ? ui.left : (start.face === 'left');
  const actorPos = same ? posRef.current : { x: start.x, y: start.y };
  const actorStyle = { ...v5wActorStyle(0, 0), transform: v5wTranslate(actorPos.x, actorPos.y) };
  const bgSrc = v5wUrl(art.bg[0]);
  const bgFallback = art.bg[1] ? v5wUrl(art.bg[1]) : '';
  const wallRect = V5W_PROPS.room.wall;
  const parcelRect = V5W_PROPS.room.parcel;
  const gardenProps = V5W_PROPS.garden;
  const machineRect = V5W_PROPS.post.machine;

  const children = [];

  // 1) 底图 + 色调 + 暖光
  children.push(h('img', {
    key: 'bg',
    className: 'v5w-bg',
    'data-v5-bg': scene,
    src: bgSrc,
    alt: '',
    draggable: false,
    onError: (e) => {
      const img = e.currentTarget;
      if (!img) return;
      if (img.dataset && img.dataset.fb !== '1' && bgFallback && img.getAttribute('src') !== bgFallback) {
        img.dataset.fb = '1';
        img.src = bgFallback;
      } else {
        img.style.display = 'none';
      }
    },
  }));
  children.push(h('div', { key: 'tint', className: 'v5w-tint', 'aria-hidden': 'true' }));
  art.glows.forEach((g, i) => {
    children.push(h('span', {
      key: 'glow-' + i, className: 'v5w-glow', 'aria-hidden': 'true',
      style: { left: g.x + '%', top: g.y + '%', width: g.w + '%', height: g.h + '%' },
    }));
  });
  if (art.shaft && daypart !== 'night') children.push(h('span', { key: 'shaft', className: 'v5w-shaft', 'aria-hidden': 'true' }));
  if (scene === 'garden') children.push(h('div', { key: 'sky', className: 'v5w-sky', 'aria-hidden': 'true' },
    h('span', { className: 'v5w-orb' }),
    h('svg', { className: 'v5w-clouds', viewBox: '0 0 720 450', fill: 'currentColor' },
      h('path', { d: 'M274 124q12-6 25-4q9-18 25-10q15-31 43-15q11 5 14 16q18-4 25 8q17-2 29 4q-82 6-161 1M298 135q47-4 69 0q-33 4-69 0' }),
      h('path', { d: 'M477 80q22-6 41-5q7-10 25-7q12-24 35-11q8 3 11 14q16-6 30 3q18-1 29 5q-75 5-171 1M554 89q40-3 59 0q-22 4-59 0', opacity: '.68' })),
    daypart === 'night' ? h('svg', { className: 'v5w-stars', viewBox: '0 0 720 450', fill: 'currentColor' },
      h('path', { d: 'M322 39q0 6 5 6q-5 0-5 6q0-6-5-6q5 0 5-6M501 91q0 6 5 6q-5 0-5 6q0-6-5-6q5 0 5-6M611 32q0 5 4 5q-4 0-4 5q0-5-4-5q4 0 4-5' }),
      h('path', { stroke: 'currentColor', strokeLinecap: 'round', strokeWidth: '2', d: 'M289 17h.2M352 69h.2M380 26h.2M489 42h.2M532 21h.2M596 97h.2M665 73h.2M327 149h.2M438 123h.2M574 48h.2M299 94h.2M700 115h.2' })) : null,
    daypart === 'night' && !reduced ? h('i', { className: 'v5w-meteor' }) : null));
  if (scene === 'room' && !away && daypart === 'night') {
    children.push(h('span', { key:'pane', className:'v5w-pane', 'aria-hidden':'true' }));
  }

  // 2) 远方的窗（away 的 room：它不在的空夜——缓行火车 + 雨 + 天际线 + 没熄的小灯 + 慢慢开过的邮车；没有猪）
  if (away && scene === 'room') {
    children.push(h('div', {
      key: 'far', className: 'v5w-far', 'data-v5-far': '1', 'data-v5-far-empty': '1', 'aria-hidden': 'true',
      style: { left: '25.6%', top: '20.2%', width: '18.9%', height: '25.2%' },
    },
      h('span', { key: 'sky', className: 'v5w-far-sky' }),
      h('span', { key: 'skyline', className: 'v5w-far-skyline' }),
      h('span', { key: 'ground', className: 'v5w-far-ground' }),
      h('span', { key: 'warm', className: 'v5w-far-glow' }),
      h('span', { key: 'lamp', className: 'v5w-far-lamp' }),
      h('span', { key: 'train', className: 'v5w-far-train' }, h('i', { key: 'a' }), h('i', { key: 'b' }), h('i', { key: 'c' })),
      h('span', { key: 'van', className: 'v5w-far-van' }),
      h('span', { key: 'rain', className: 'v5w-far-rain' }),
    ));
  }

  // 3) 场景热点（button，默认无字；hover/focus 才浮 tooltip）
  //    V5.2 room 的 diary、V6 garden 的 shop 是「可见道具型热点」——button 里直接画纸本/小摊（不是隐形热区）；
  //    click → onHotspot('diary' / 'shop')，交给 89 开日记本 / 三叶草小铺 overlay。
  (V5W_HOTSPOTS[scene] || []).forEach((s) => {
    const isDiary = s.id === 'diary';
    const isShop = s.id === 'shop';
    const kids = [];
    if (isDiary) v5wDiaryBody().forEach((n) => kids.push(n));
    if (isShop) v5wShopBody().forEach((n) => kids.push(n));
    kids.push(h('span', { key: 'tip', className: 'v5w-tip', 'data-pos': s.tipPos || 'top', 'aria-hidden': 'true' }, s.tip || s.label));
    const btnProps = {
      key: 'hot-' + s.id,
      type: 'button',
      className: 'v5w-hot' + (isDiary ? ' v5w-diary' : '') + (isShop ? ' v5w-shop' : ''),
      'data-v5-hot': s.id,
      'data-v5-hot-label': s.label,
      'aria-label': s.label,
      style: { left: s.x + '%', top: s.y + '%', width: s.w + '%', height: s.h + '%' },
      onClick: () => handleHot(s.id),
    };
    if (isDiary) btnProps['data-v5-diary'] = '1';
    if (isShop) { btnProps['data-v5-shop'] = '1'; btnProps.title = s.label; }
    children.push(h('button', btnProps, kids));
    if (isShop) {
      // V7.1：透明命中层（z6，仅点击、无视觉）盖在猪（z5）之上；视觉摊位仍 z4 在猪身后 →
      // 猪站在摊前时，雨棚/招牌/柜台三处都点得开（否则下半截会被 .v5w-pighit 截走）。
      // 不挂 data-v5-hot（保持 data-v5-hot 清单唯一）；tabIndex -1 + aria-hidden，可见 shop 按钮仍是可访问控件。
      children.push(h('button', {
        key: 'shop-hit',
        type: 'button',
        className: 'v5w-hot v5w-shop-hit',
        'data-v5-shop-hit': '1',
        'aria-hidden': 'true',
        tabIndex: -1,
        style: { left: s.x + '%', top: s.y + '%', width: s.w + '%', height: s.h + '%' },
        onClick: () => handleHot(s.id),
      }, h('span', { key: 'tip', className: 'v5w-tip', 'aria-hidden': 'true' }, s.tip || s.label)));
    }
  });

  // 4) 猪（真实图集帧；click 只回调引擎）
  if (!away) {
    children.push(h('div', {
      key: 'pig',
      ref: actorRef,
      className: 'v5w-pig' + (pigLeft ? ' is-left' : ''),
      'data-v5-pig': scene,
      'data-v5-pig-action': pigAction,
      'data-v5-pig-pos': pigPos,
      'data-v5-pig-moving': pigMoving ? '1' : '0',
      style: actorStyle,
    },
      h('span', { key: 'sh', className: 'v5w-pig-shadow', 'aria-hidden': 'true' }),
      h('canvas', { key: 'cv', ref: pigCanvasRef, className: 'v5w-pig-canvas', width: Math.round(340*density), height: Math.round(300*density), 'aria-hidden': 'true' }),
      h('button', {
        key: 'hit', type: 'button',
        className: 'v5w-hot v5w-pighit',
        'data-v5-hot': 'pig', 'data-v5-pig-hit': '1',
        'aria-label': '摸摸鲨猪',
        onClick: onPigClick,
      }, h('span', { className: 'v5w-tip', 'aria-hidden': 'true' }, '摸摸它')),
    ));
  }

  // 5) 前景层（盖在猪前；pointer-events:none，不挡点击）
  children.push(h('div', { key: 'fg', className: 'v5w-fg', 'data-v5-fg': scene, 'aria-hidden': 'true' },
    art.fg ? h('img', {
      src: v5wUrl(art.fg), alt: '', draggable: false,
      onError: (e) => { if (e.currentTarget) e.currentTarget.style.display = 'none'; },
    }) : null,
  ));

  // 6) 明信片墙（room）
  if (scene === 'room' && wallCards.length) {
    const cards = wallCards.map((card, i) => {
      const slot = V5W_WALL_SLOTS[i] || V5W_WALL_SLOTS[V5W_WALL_SLOTS.length - 1];
      const isNew = newPostcard && i === 0;
      const fb = v5wPostcardFallback(card);
      return h('button', {
        key: 'wall-' + card.id + '-' + i,
        type: 'button',
        className: 'v5w-hot v5w-wallcard' + (i === 0 ? ' is-latest' : '') + (isNew ? ' is-new' : ''),
        'data-v5-hot': 'postcard',
        'data-v5-wall-card': card.id,
        'data-v5-wall-new': isNew ? '1' : '0',
        'data-v5-postcard-id': card.id,
        'data-fallback-src': fb,
        'aria-label': card.title ? ('看明信片：' + card.title) : '看明信片',
        style: { left: slot.l + '%', top: slot.t + '%', width: V5W_WALL_CARD_W + '%', zIndex: 20 - i, '--v5w-rot': slot.r + 'deg' },
        onClick: () => fire('postcard'),
      },
        h('img', {
          src: card.image, alt: '', draggable: false,
          onError: (e) => {
            const img = e.currentTarget;
            const host = img && img.closest ? img.closest('.v5w-wallcard') : null;
            const fbSrc = host && host.getAttribute ? host.getAttribute('data-fallback-src') : '';
            if (img && img.dataset && img.dataset.fb !== '1' && fbSrc && img.getAttribute('src') !== fbSrc) {
              img.dataset.fb = '1';
              img.src = fbSrc;
              return;
            }
            if (host && host.classList) host.classList.add('is-missing');
          },
        }),
        h('span', { key: 'fb', className: 'v5w-wallcard-fb', 'aria-hidden': 'true' }, '✉'),
        isNew ? h('span', { key: 'new', className: 'v5w-wall-newdot', 'aria-hidden': 'true' }) : null,
        h('span', { key: 'tip', className: 'v5w-tip', 'data-pos': 'bottom', 'aria-hidden': 'true' }, '看看明信片'),
      );
    });
    children.push(h('div', {
      key: 'wall', className: 'v5w-wall',
      style: { left: wallRect.x + '%', top: wallRect.y + '%', width: wallRect.w + '%', height: wallRect.h + '%' },
    }, cards));
  }

  // 7) 归来包裹（room + returning）
  if (returning) {
    children.push(h('button', {
      key: 'parcel', type: 'button',
      className: 'v5w-hot v5w-prop v5w-parcel',
      'data-v5-hot': 'parcel', 'data-v5-parcel': '1',
      'aria-label': '拆开包裹',
      style: { left: parcelRect.x + '%', top: parcelRect.y + '%', width: parcelRect.w + '%' },
      onClick: () => fire('parcel'),
    },
      h('img', {
        src: v5wUrl('/life/art/parcel.png'), alt: '', draggable: false,
        onError: (e) => {
          const img = e.currentTarget;
          const host = img && img.closest ? img.closest('.v5w-prop') : null;
          if (host && host.classList) host.classList.add('is-missing');
        },
      }),
      h('span', { key: 'emo', className: 'v5w-prop-emoji', 'aria-hidden': 'true' }, '📦'),
      h('span', { key: 'tip', className: 'v5w-tip', 'aria-hidden': 'true' }, '拆开看看'),
    ));
  }

  // 8) 院子的三叶草 / 小邮筒
  if (scene === 'garden') {
    children.push(h('button', {
      key: 'postbox', type: 'button',
      className: 'v5w-hot v5w-prop v5w-postbox',
      'data-v5-hot': 'postbox', 'data-v5-postbox': '1',
      'aria-label': '小邮筒',
      style: { left: gardenProps.postbox.x + '%', top: gardenProps.postbox.y + '%', width: gardenProps.postbox.w + '%' },
      onClick: () => fire('postbox'),
    },
      h('img', {
        src: v5wUrl('/life/art/postbox.png'), alt: '', draggable: false,
        onError: (e) => {
          const img = e.currentTarget;
          const host = img && img.closest ? img.closest('.v5w-prop') : null;
          if (host && host.classList) host.classList.add('is-missing');
        },
      }),
      h('span', { key: 'emo', className: 'v5w-prop-emoji', 'aria-hidden': 'true' }, '📮'),
      h('span', { key: 'tip', className: 'v5w-tip', 'aria-hidden': 'true' }, '小邮筒'),
    ));
    if (clovers > 0) {
      for (let i = 0; i < clovers; i += 1) {
        const c = gardenProps.clover[i] || gardenProps.clover[gardenProps.clover.length - 1];
        children.push(h('button', {
          key: 'clover-' + i, type: 'button',
          className: 'v5w-hot v5w-prop v5w-clover',
          'data-v5-hot': 'clover',
          'data-v5-clover': String(i + 1),
          'aria-label': '采一株三叶草',
          style: { left: c.x + '%', top: c.y + '%', width: c.w + '%' },
          onClick: () => fire('clover'),
        },
          h('img', {
            src: v5wUrl('/life/art/clover.png'), alt: '', draggable: false,
            onError: (e) => {
              const img = e.currentTarget;
              const host = img && img.closest ? img.closest('.v5w-prop') : null;
              if (host && host.classList) host.classList.add('is-missing');
            },
          }),
          h('span', { key: 'emo', className: 'v5w-prop-emoji', 'aria-hidden': 'true' }, '🍀'),
          h('span', { key: 'tip', className: 'v5w-tip', 'aria-hidden': 'true' }, '采一株三叶草'),
        ));
      }
    } else {
      children.push(h('span', {
        key: 'clover-bare', className: 'v5w-clover-bare', 'data-v5-clover-bare': '1', 'aria-hidden': 'true',
        style: { left: '17.2%', top: '93.2%', width: '9%', height: '6.5%' },
      }));
    }
  }

  // 9) 邮局扭蛋机（capsule-machine.png 叠在右侧；按钮本体就是机器）
  if (scene === 'post') {
    children.push(h('button', {
      key: 'machine', type: 'button',
      className: 'v5w-hot v5w-prop v5w-machine',
      'data-v5-hot': 'machine', 'data-v5-machine': '1',
      'aria-label': '扭蛋机',
      style: { left: machineRect.x + '%', top: machineRect.y + '%', width: machineRect.w + '%' },
      onClick: () => fire('machine'),
    },
      h('img', {
        src: v5wUrl('/life/art/capsule-machine.png'), alt: '', draggable: false,
        onError: (e) => {
          const img = e.currentTarget;
          const host = img && img.closest ? img.closest('.v5w-prop') : null;
          if (host && host.classList) host.classList.add('is-missing');
        },
      }),
      h('span', { key: 'emo', className: 'v5w-prop-emoji', 'aria-hidden': 'true' }, '🎰'),
      h('span', { key: 'tip', className: 'v5w-tip', 'aria-hidden': 'true' }, '扭蛋机'),
    ));
  }

  // 10) 小生灵（room）：SSR 固定位 + SR 书桌/书架/窗台；缺图退 emoji，再缺就藏起来
  if (scene === 'room') {
    charmList.forEach((c) => {
      const emoji = V5W_CHARM_EMOJI[c.id] || '';
      children.push(h('span', {
        key: 'charm-' + c.id,
        className: 'v5w-charm',
        'data-v5-charm': c.id,
        'data-v5-charm-rarity': c.rarity,
        'data-anim': c.anim || 'float',
        'aria-hidden': 'true',
        style: { left: c.x + '%', top: c.y + '%', width: c.w + '%', '--v5w-delay': (c.delay || 0) + 's' },
      },
        h('img', {
          src: v5wUrl('/life/art/charm-' + c.id + '.png'), alt: '', draggable: false,
          onError: (e) => {
            const img = e.currentTarget;
            const host = img && img.parentElement ? img.parentElement : null;
            if (img) img.style.display = 'none';
            const em = host && host.querySelector ? host.querySelector('.v5w-charm-emoji') : null;
            if (em) {
              if (emoji) { em.style.display = 'inline-flex'; if (host) host.style.display = 'flex'; }
              else if (host) host.style.display = 'none';
            } else if (host) {
              host.style.display = 'none';
            }
          },
        }),
        h('span', { key: 'em', className: 'v5w-charm-emoji', style: { fontSize: Math.max(12, Math.round(c.w * 3.7)) + 'px' } }, emoji),
      ));
    });
  }

  // 11) 氛围粒子（全部 pointer-events:none；reduced 下 CSS 隐藏）
  const ambient = reduced ? {} : V5W_AMBIENT[scene] || {};
  const particleEls = [];
  (ambient.dust || []).forEach((q, i) => particleEls.push(h('span', {
    key: 'dust-' + i, className: 'v5w-dust', 'aria-hidden': 'true',
    style: { left: q.x + '%', top: q.y + '%', '--s': q.s + 'px', '--d': q.d + 's', '--dl': q.dl + 's', '--dx': q.dx + 'px', '--dy': q.dy + 'px' },
  })));
  (ambient.steam || []).forEach((q, i) => particleEls.push(h('span', {
    key: 'steam-' + i, className: 'v5w-steam', 'aria-hidden': 'true',
    style: { left: q.x + '%', top: q.y + '%', '--s': q.s + 'px', '--d': q.d + 's', '--dl': q.dl + 's', '--dx': q.dx + 'px', '--dy': q.dy + 'px' },
  })));
  (ambient.leaves || []).forEach((q, i) => particleEls.push(h('span', {
    key: 'leaf-' + i, className: 'v5w-leaf', 'aria-hidden': 'true',
    style: { left: q.x + '%', top: q.y + '%', '--s': q.s + 'px', '--d': q.d + 's', '--dl': q.dl + 's', '--dx': q.dx + 'px', '--dy': q.dy + 'px', '--rot': q.rot + 'deg' },
  })));
  (ambient.smoke || []).forEach((q, i) => particleEls.push(h('span', {
    key: 'smoke-' + i, className: 'v5w-smoke', 'aria-hidden': 'true',
    style: { left: q.x + '%', top: q.y + '%', '--s': q.s + 'px', '--d': q.d + 's', '--dl': q.dl + 's', '--dx': q.dx + 'px', '--dy': q.dy + 'px' },
  })));
  (ambient.ripples || []).forEach((q, i) => particleEls.push(h('span', {
    key: 'ripple-' + i, className: 'v5w-ripple v5w-ripple--idle', 'aria-hidden': 'true',
    style: { left: q.x + '%', top: q.y + '%', animationDelay: q.dl + 's' },
  })));
  (ambient.papers || []).forEach((q, i) => particleEls.push(h('span', {
    key: 'paper-' + i, className: 'v5w-paper', 'aria-hidden': 'true',
    style: { left: q.x + '%', top: q.y + '%', '--s': q.s + 'px', '--d': q.d + 's', '--dl': q.dl + 's', '--dx': q.dx + 'px', '--dy': q.dy + 'px', '--rot': q.rot + 'deg' },
  })));

  // 12) 互动反馈小动画：窗光 / 池塘涟漪 / 树上落叶 / 鸽子咕咕 / 唱片音符
  if (scene === 'room' && windowFx > 0) {
    particleEls.push(h('span', {
      key: 'flash-' + windowFx, className: 'v5w-flash', 'aria-hidden': 'true', 'data-v5-fx': 'window',
      style: { left: '25.5%', top: '21%', width: '18.8%', height: '24.6%' },
    }));
  }
  if (scene === 'garden' && pondFx > 0) {
    particleEls.push(h('span', { key: 'splash-' + pondFx, className: 'v5w-splash', 'aria-hidden': 'true' }));
    [0, 1, 2].forEach((i) => particleEls.push(h('span', {
      key: 'rip-' + pondFx + '-' + i, className: 'v5w-ripple', 'aria-hidden': 'true', 'data-v5-fx': 'ripple',
      style: { left: (17.5 + i * 2.6) + '%', top: (84.4 + i * 0.4) + '%', animationDelay: (i * 0.16) + 's' },
    })));
  }
  if (scene === 'garden' && treeFx > 0) {
    [0, 1, 2, 3, 4].forEach((i) => particleEls.push(h('span', {
      key: 'leafx-' + treeFx + '-' + i, className: 'v5w-leaf v5w-leaf--burst', 'aria-hidden': 'true', 'data-v5-fx': 'leaves',
      style: {
        left: (11 + i * 3.4) + '%', top: (27 + i * 3.1) + '%',
        '--s': (11 + i * 2) + 'px', '--dx': (-28 - i * 16) + 'px', '--dy': (190 + i * 24) + 'px',
        '--rot': (260 + i * 42) + 'deg', animationDuration: (2.3 + i * 0.22) + 's', animationDelay: (i * 0.06) + 's',
      },
    })));
  }
  if (scene === 'post' && pigeonFx > 0) {
    [0, 1].forEach((i) => particleEls.push(h('span', {
      key: 'coo-' + pigeonFx + '-' + i, className: 'v5w-coo', 'aria-hidden': 'true', 'data-v5-fx': 'pigeon',
      style: { left: (46 + i * 4) + '%', top: (33 - i * 2) + '%', animationDelay: (i * 0.18) + 's' },
    }, '♪')));
  }
  if (scene === 'room' && musicOn) {
    [0, 1, 2, 3].forEach((i) => particleEls.push(h('span', {
      key: 'music-' + i, className: 'v5w-musicnote', 'aria-hidden': 'true',
      style: { left: (55.4 + (i % 2) * 1.6) + '%', top: (52.6 + (i % 2) * 1.4) + '%', '--dl': (i * 0.58) + 's', '--dx': (i % 2 ? 16 : -12) + 'px', '--rot': (i % 2 ? 16 : -12) + 'deg' },
    }, i % 2 ? '♫' : '♪')));
  }
  children.push(h('div', { key: 'particles', className: 'v5w-particles', 'aria-hidden': 'true' }, particleEls));

  // 13) 气泡 / 场景小字（出现在最上层）
  if (bubble) {
    children.push(h('div', {
      key: 'bubble-' + bubble.id,
      className: 'v5w-bubble',
      'data-v5-bubble': '1',
      role: 'status',
      'aria-live': 'polite',
      style: { left: bubble.x + '%', top: bubble.y + '%' },
    }, bubble.text));
  }
  if (note) {
    children.push(h('div', {
      key: 'note-' + note.id,
      className: 'v5w-note',
      'data-v5-note': '1',
      role: 'status',
      'aria-live': 'polite',
      style: { left: note.x + '%', top: note.y + '%' },
    }, note.text));
  }

  return h('div', {
    ref: rootRef,
    className: 'v5w' + (reduced ? ' v5w-reduced' : '') + (paused ? ' is-paused' : ''),
    onClick: onStageClick,
    'data-v5-world': '1',
    'data-v5-scene': scene,
    'data-v5-away': away ? '1' : '0',
    'data-v5-returning': returning ? '1' : '0',
    'data-v5-new-postcard': newPostcard ? '1' : '0',
    'data-v5-pig-action': pigAction,
    'data-v5-pig-pos': pigPos,
    'data-v5-pig-moving': pigMoving ? '1' : '0',
    'data-v5-daypart': daypart,
    'data-v5-music': musicOn ? 'on' : 'off',
    'data-v5-paused': paused ? '1' : '0',
    'data-v5-reduced': reduced ? '1' : '0',
    'data-v5-postcards': String(wallCards.length),
    'data-v5-clovers': String(clovers),
    'data-v5-charms': String(charmList.length),
    'aria-label': '鲨猪的' + (V5W_SCENE_LABEL[scene] || '小屋'),
  }, h('div', { key: scene, className: 'v5w-inner' }, children));
}

/* —— 测试与调试出口（纯函数 + 摆位表；不碰运行时状态） —— */
if (typeof globalThis !== 'undefined') {
  globalThis.SPG_WORLD_STAGE = {
    VERSION: 'v5.0',
    SCENES: V5W_SCENES,
    API: V5W_API,
    ART: V5W_ART,
    ANCHORS: V5W_ANCHORS,
    ROOM_SPECIAL: V5W_ROOM_SPECIAL,
    START_ANCHOR: V5W_START_ANCHOR,
    FIRST_TARGET: V5W_FIRST_TARGET,
    HOTSPOTS: V5W_HOTSPOTS,
    INTERNAL_IDS: V5W_INTERNAL_IDS,
    PROPS: V5W_PROPS,
    PROP_HOT_IDS: V5W_PROP_HOT_IDS,
    WALL_SLOTS: V5W_WALL_SLOTS,
    WALL_CARD_W: V5W_WALL_CARD_W,
    SSR_IDS: V5W_SSR_IDS,
    SR_IDS: V5W_SR_IDS,
    R_IDS: V5W_R_IDS,
    SSR_POS: V5W_SSR_POS,
    SR_SLOTS: V5W_SR_SLOTS,
    CHARM_EMOJI: V5W_CHARM_EMOJI,
    AMBIENT: V5W_AMBIENT,
    BUBBLES: V5W_BUBBLES,
    SCENE_BUBBLES: V5W_SCENE_BUBBLES,
    ACT_LINES: V5W_ACT_LINES,
    INTERNAL_LINES: V5W_INTERNAL_LINES,
    POKE_ACTS: V5W_POKE_ACTS,
    ATLAS_ACTIONS: V5W_ATLAS_ACTIONS,
    HIDDEN_ACTS: V5W_HIDDEN_ACTS,
    isHiddenAct: v5wIsHiddenAct,
    randomActs: v5wRandomActs,
    MOVE_CLIPS: V5W_MOVE_CLIPS,
    SPIN_CLIP: V5W_SPIN_CLIP,
    MOVE_SPEED: V5W_MOVE_SPEED,
    MOVE_RATE: V5W_MOVE_RATE,
    MOVE_MIN_MS: V5W_MOVE_MIN_MS,
    WALKABLE: V5W_WALKABLE,
    WALK_AVOID: V5W_WALK_AVOID,
    WALK_HUBS: V5W_WALK_HUBS,
    ROAM_WEIGHT: V5W_ROAM_WEIGHT,
    ROAM_CHAIN_WEIGHT: V5W_ROAM_CHAIN_WEIGHT,
    ROAM_MIN_DIST: V5W_ROAM_MIN_DIST,
    ROAM_DWELL_MIN: V5W_ROAM_DWELL_MIN,
    ROAM_DWELL_MAX: V5W_ROAM_DWELL_MAX,
    ROAM_ACTS: V5W_ROAM_ACTS,
    BURST_CHANCE: V5W_BURST_CHANCE,
    BURST_COOLDOWN: V5W_BURST_COOLDOWN,
    BURST_KINDS: V5W_BURST_KINDS,
    BURST_CLIPS: V5W_BURST_CLIPS,
    BURST_MIN_DIST: V5W_BURST_MIN_DIST,
    DWELL_MIN: V5W_DWELL_MIN,
    DWELL_MAX: V5W_DWELL_MAX,
    WALK_MIN: V5W_WALK_MIN,
    WALK_MAX: V5W_WALK_MAX,
    WALL_MAX: V5W_WALL_MAX,
    ACTOR_BOX: V5W_ACTOR_BOX,
    PIG_SCALE: V5W_PIG_SCALE,
    daypartForHour: v5wDaypartForHour,
    url: v5wUrl,
    normalizePostcards: v5wNormalizePostcards,
    postcardFallback: v5wPostcardFallback,
    normalizeCharms: v5wNormalizeCharms,
    charmLayout: v5wCharmLayout,
    clampClovers: v5wClampClovers,
    hotspotById: v5wHotspotById,
    expectedHotspotIds: v5wExpectedHotspotIds,
    startAnchor: v5wStartAnchor,
    anchorAt: v5wAnchorAt,
    chooseNext: v5wChooseNext,
    walkMs: v5wWalkMs,
    dwellMs: v5wDwellMs,
    moveMs: v5wMoveMs,
    moveClip: v5wMoveClip,
    roamPoint: v5wRoamPoint,
    callPoint: v5wCallPoint,
    roamDwellMs: v5wRoamDwellMs,
    burstKind: v5wBurstKind,
    planRoute: v5wPlanRoute,
    routeLen: v5wRouteLen,
    routePos: v5wRoutePos,
    dist: v5wDist,
    bubbleLines: v5wBubbleLines,
    pickBubble: v5wPickBubble,
    pickInternalLine: v5wPickInternalLine,
    frameIndex: v5wFrameIndex,
    drawPigFrame: v5wDrawPigFrame,
    actorStyle: v5wActorStyle,
    walkKeyframes: v5wWalkKeyframes, translate: v5wTranslate, walkEase: v5wWalkEase,
    loadActionAtlas: v5wLoadActionAtlas,
    ownLoadActionAtlas: v5wOwnLoadActionAtlas,
    atlasCache: V5W_ATLAS,
  };
}
