/* ═══════════════════ V5 世界舞台：PigActor + WorldStage（88-world-stage.js） ═══════════════════
 * 用户否掉了 V4 的「背景图 + 站桩猪 + 常显标签」；这一版是活的：
 *   · 猪是真实 /runtime/atlas 图集帧（canvas，24fps 逐帧），自己在 room / garden / post 里走位、坐下、
 *     看窗、写信、打盹、发呆；click 打断 → react/hop/shy + ≤22 字气泡 → 继续过日子。
 *   · 场景是 1536×960 的新画（assets/travel/v5/，走 /life/art/<name>），前景层盖在猪前面做遮挡，
 *     日夜色调跟随真实本地小时，粒子按场景各有呼吸（房间尘埃/蒸汽/光柱，院子落叶/涟漪/炊烟，邮局纸屑/暖灯）。
 *   · 可点物件全部是真实 <button data-v5-hot>，默认不写一个字，hover/focus 才亮起并浮小字；键盘可达。
 *   · room 里有：明信片墙（悬绳小卡，最新一张微光）、未读归来包裹、已拥有小生灵（SSR 固定位 + SR 上柜/桌面/窗台）、
 *     床边日记本（V5.2：纯 CSS 画的纸本小道具 + diary 热点，点了交给 89 开日记本 overlay）、
 *     旧日旧物（V5.3：oldObjects ≤3，左墙旧卡 + 地面 3 个留白位的旧物小卡，独立按钮）。
 *     garden 有三叶草（按 clovers 数量）与小邮筒；post 有可点的扭蛋机（capsule-machine.png 叠在右侧）、
 *     旧识旧照片（V5.3：oldFriends ≤3，钉在右侧空墙，独立按钮）。
 *     away 时屋里没有猪，但窗里开着一扇「远方的窗」：迷你图集猪 + 缓行火车 + 雨 + 天际线；明信片墙照旧发光。
 *   · 写作用域：本文件 + 33-world-stage-css.js（类名前缀 v5w-，CSS 追加在 PANEL_CSS）。不改 87/89/80/31/81。
 *
 * 组件接口（给 89 TravelWorld 挂载；同一 build 作用域，直接 h(WorldStage, props)）：
 *   scene: 'room'|'garden'|'post'；away / returning / newPostcard: boolean；
 *   postcards: [{id?, image, title?, cityName?, cityId?, city?, seen?}]（新→旧，墙上最多 4 张）；
 *   clovers: 0..3；charms: 已拥有 SSR/SR 的 id 数组（也兼容 {id,rarity,owned} 对象；R 不进屋）；
 *   oldObjects: [{id,name,image,line}]（V5.3 旧物进屋，room 最多 3 件）；oldFriends: [{id,name,role,image,line,times}]（post 旧识小卡，最多 3 位）；
 *   onHotspot(id) 只回调：room door/desk/shelf/diary/parcel/postcard；garden door/gate/postbox/clover；
 *     post door/machine/rack；旧物/旧识是独立按钮（不进 HOTSPOTS）：'old-object:'+id / 'old-friend:'+id；
 *     window/radio/pond/tree/pigeon/pig 由引擎自己演（不回调）。
 *   可选：paused（89 浮层打开时冻结 AI/粒子）、reduced（默认跟随 prefers-reduced-motion）、hour（仅预览用）。
 *
 * 纯函数与坐标表挂在 globalThis.SPG_WORLD_STAGE，供 test/client/world-stage.test.mjs 直接测。
 * ═══════════════════════════════════════════════════════════════════════════════════════════════ */

const V5W_API = (typeof API === 'string' && API) ? API : '/sharkpig-games';
const V5W_SCENES = ['room', 'garden', 'post'];
const V5W_SCENE_LABEL = { room: '小屋', garden: '小院', post: '小邮局' };
const V5W_DWELL_MIN = 6000;          // 到达后停留（发呆/做事）6–14 秒
const V5W_DWELL_MAX = 14000;
const V5W_WALK_MIN = 1500;
const V5W_WALK_MAX = 2900;
const V5W_WALL_MAX = 4;              // 墙上最多 4 张
const V5W_POKE_ACTS = ['react', 'hop', 'shy'];
const V5W_ATLAS_ACTIONS = ['idle', 'walk', 'lookup', 'work', 'sleep', 'wait', 'eat', 'hop', 'react', 'shy', 'celebrate', 'aftertaste'];

/* —— 猪的 canvas 盒子（逻辑像素；锚点=脚底中点） —— */
const V5W_ACTOR_BOX = { w: 340, h: 300, ax: 170, ay: 280 };
const V5W_FAR_BOX = { w: 240, h: 240, ax: 120, ay: 232 };
const V5W_PIG_SCALE = { room: 0.92, garden: 0.9, post: 0.86 };
const V5W_FAR_SCALE = 0.5;
const V5W_ACTOR_W_PCT = (340 / 1536) * 100;   // 22.1354%
const V5W_ACTOR_H_PCT = (300 / 960) * 100;    // 31.25%
const V5W_ACTOR_OFF_X = (170 / 1536) * 100;   // 11.0677%
const V5W_ACTOR_OFF_Y = (280 / 960) * 100;    // 29.1667%

/* —— 场景美术（v5 优先；缺图退回旧图，不白屏） —— */
const V5W_ART = {
  room: {
    bg: ['/life/art/room-v5.jpg', '/travel/art/room.jpg'],
    fg: '/life/art/room-v5-fg.png',
    glows: [{ x: 45, y: 3, w: 12, h: 20 }, { x: 82.4, y: 34.5, w: 10.5, h: 16 }],
    shaft: true,
  },
  garden: {
    bg: ['/travel/art/yard.jpg'],
    fg: '',
    glows: [{ x: 62.4, y: 53.5, w: 10.5, h: 14 }, { x: 76.5, y: 51, w: 8, h: 10 }],
    shaft: false,
  },
  post: {
    bg: ['/life/art/post-v5.jpg', '/life/art/scene-post.jpg'],
    fg: '/life/art/post-v5-fg.png',
    glows: [{ x: 18, y: 11, w: 10, h: 15 }, { x: 43.6, y: 10, w: 11, h: 15 }, { x: 60, y: 45.5, w: 9.5, h: 13 }],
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
    { id: 'window', x: 37, y: 79, face: 'right', acts: ['lookup', 'lookup', 'wait', 'aftertaste'] },
    { id: 'desk', x: 73.5, y: 86.5, face: 'right', acts: ['work', 'work', 'aftertaste', 'lookup'] },
    { id: 'rug', x: 53, y: 84, face: 'right', acts: ['sleep', 'aftertaste', 'wait', 'hop', 'celebrate'] },
    { id: 'bed', x: 27, y: 79, face: 'right', acts: ['sleep', 'sleep', 'aftertaste'] },
    { id: 'door', x: 23, y: 87, face: 'left', acts: ['wait', 'lookup', 'hop'] },
    { id: 'shelf', x: 62.5, y: 77, face: 'left', acts: ['lookup', 'work', 'aftertaste'] },
  ],
  garden: [
    { id: 'pond', x: 39, y: 82, face: 'left', acts: ['lookup', 'lookup', 'wait', 'aftertaste'] },
    { id: 'tree', x: 13.5, y: 81.5, face: 'right', acts: ['lookup', 'sleep', 'hop', 'eat'] },
    { id: 'gate', x: 50, y: 88, face: 'right', acts: ['wait', 'hop', 'lookup'] },
    { id: 'door', x: 73, y: 83, face: 'left', acts: ['wait', 'lookup', 'hop'] },
  ],
  post: [
    { id: 'counter', x: 34, y: 89, face: 'right', acts: ['work', 'wait', 'aftertaste', 'lookup'] },
    { id: 'counter-right', x: 71, y: 88.5, face: 'left', acts: ['wait', 'lookup', 'aftertaste', 'hop', 'celebrate'] },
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

/* —— V5.3 旧日回忆（独立按钮，不进 V5W_HOTSPOTS；坐标按 room-v5 / post-v5 的真实留白选）——
 * 旧物（room，≤3）：纸类（旧明信片/信/票据…）优先钉左墙（门与窗之间，x15.2–22.0 / y27.2–38.0），
 *   其余落地面 3 个留白位（门口左下 20.0–26.2/88.5–98.4、书桌右地面 75.2–81.2/88.5–98.1、地毯右下 58.0–64.0/88.8–98.4）；
 * 旧识（post，≤3）：邮局右侧空墙（扭蛋机上方，x72.6–89.1 / y24.2–38.3）一串旧照片。
 * 这些位置与既有 hotspot、日记本、明信片墙、包裹、扭蛋机、猪的站位命中框全部零重叠（见测试）。 */
const V5W_OLD_MAX = 3;
const V5W_OLD_OBJECT_SLOTS = {
  wall: { x: 15.2, y: 27.2, w: 6.8, h: 10.8, rot: -4 },
  floor: [
    { x: 20.0, y: 88.5, w: 6.2, h: 9.9, rot: 5 },
    { x: 75.2, y: 88.5, w: 6.0, h: 9.6, rot: -6 },
    { x: 58.0, y: 88.8, w: 6.0, h: 9.6, rot: 3 },
  ],
};
const V5W_OLD_PAPER_RE = /postcard|card|letter|photo|stamp|ticket|map|paper|note|book|mark/i;
const V5W_OLD_FRIEND_SLOTS = [
  { x: 72.6, y: 26.4, w: 6.5, h: 10.3, rot: -5 },
  { x: 77.7, y: 24.2, w: 6.5, h: 10.3, rot: 3 },
  { x: 82.6, y: 28.0, w: 6.5, h: 10.3, rot: 6 },
];
const V5W_OLD_FRIEND_GROUP = { x: 71.4, y: 22.2, w: 18.2, h: 18.4 };   // 旧照片串的挂绳/定位容器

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

/* —— 短句（全部 ≤22 字；不出现任何禁用词） —— */
const V5W_BUBBLES = [
  '今天也慢慢来。', '窗外的云好软。', '想喝一口热的。', '这页写得不错。', '在屋里转两圈。',
  '有点想吃甜的了。', '书翻到一半，先歇会儿。', '你来了呀。', '风铃响了一下。', '发会儿呆也挺好。',
  '信纸有太阳的味道。', '地毯踩着软软的。', '嘘，让我打个盹。', '今天也见到你啦。', '慢慢来，不着急。',
];
const V5W_SCENE_BUBBLES = {
  room: ['窗边那朵云走得好慢。', '桌上有支铅笔在等我。', '墙上又多了张明信片。'],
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

/* ── V5.3 旧日回忆：旧物 / 旧识的归一化、缺图首字、留白位摆位（纯函数，可测） ── */

/** 缺图时的纸卡首字：旧物去掉开头的「旧/旧日」再取首字（旧钥匙→钥、旧明信片→明）；旧识取名字首字。 */
function v5wInitialOf(name) {
  const s = String(name == null ? '' : name).trim();
  if (!s) return '·';
  const t = s.replace(/^旧(日)?/, '').trim();
  return (t || s).charAt(0);
}

/** oldObjects 归一化：取前 3 件、去重；**保留 89 传来的原 id**（如 `object:key`，data 锚点/回调都用它，
 *  与 89 的 `old-object:<id>` 查找兼容），另存去前缀的 key 用于推导缺省图 URL / 纸类判断；缺 image 用 /life/art/object-<key>.jpg。 */
function v5wNormalizeOldObjects(input) {
  const list = Array.isArray(input) ? input : [];
  const out = [];
  const seen = Object.create(null);
  for (let i = 0; i < list.length && out.length < V5W_OLD_MAX; i += 1) {
    const it = list[i];
    if (!it || typeof it !== 'object') continue;
    const id = String(it.id != null ? it.id : '').trim();
    const key = id.replace(/^object:/, '').trim();
    if (!key || seen[key]) continue;
    seen[key] = 1;
    const name = String(it.name || it.title || key).trim() || key;
    const rawImg = typeof it.image === 'string' ? it.image.trim() : '';
    const image = rawImg ? v5wUrl(rawImg) : v5wUrl('/life/art/object-' + encodeURIComponent(key) + '.jpg');
    out.push({ id, key, name, image, line: String(it.line || '').trim() });
  }
  return out;
}

/** oldFriends 归一化：取前 3 位、去重；同样保留原 id（如 `friend:grandma`）；缺 image 用 /life/art/friend-<key>.jpg。 */
function v5wNormalizeOldFriends(input) {
  const list = Array.isArray(input) ? input : [];
  const out = [];
  const seen = Object.create(null);
  for (let i = 0; i < list.length && out.length < V5W_OLD_MAX; i += 1) {
    const it = list[i];
    if (!it || typeof it !== 'object') continue;
    const id = String(it.id != null ? it.id : '').trim();
    const key = id.replace(/^friend:/, '').trim();
    if (!key || seen[key]) continue;
    seen[key] = 1;
    const name = String(it.name || it.title || key).trim() || key;
    const rawImg = typeof it.image === 'string' ? it.image.trim() : '';
    const image = rawImg ? v5wUrl(rawImg) : v5wUrl('/life/art/friend-' + encodeURIComponent(key) + '.jpg');
    const t = Math.floor(Number(it.times));
    out.push({
      id,
      key,
      name,
      role: String(it.role || it.sub || '').trim(),
      image,
      line: String(it.line || '').trim(),
      times: Number.isFinite(t) && t > 0 ? t : 1,
    });
  }
  return out;
}

/** 旧物摆位：纸类优先钉左墙（wall），其余按序落 3 个地面留白位；最多 3 件。 */
function v5wOldObjectLayout(input) {
  const items = v5wNormalizeOldObjects(input);
  const out = [];
  let floorIdx = 0;
  let wallUsed = false;
  for (let i = 0; i < items.length; i += 1) {
    const it = items[i];
    const paper = V5W_OLD_PAPER_RE.test(it.key || it.id) || V5W_OLD_PAPER_RE.test(it.name);
    let slot;
    let kind;
    if (paper && !wallUsed) {
      slot = V5W_OLD_OBJECT_SLOTS.wall;
      kind = 'wall';
      wallUsed = true;
    } else {
      slot = V5W_OLD_OBJECT_SLOTS.floor[Math.min(floorIdx, V5W_OLD_OBJECT_SLOTS.floor.length - 1)];
      kind = 'floor';
      floorIdx += 1;
    }
    out.push({
      id: it.id, key: it.key, name: it.name, image: it.image, line: it.line,
      slot: kind, x: slot.x, y: slot.y, w: slot.w, h: slot.h, rot: slot.rot,
    });
  }
  return out;
}

/** 旧识摆位：3 个右墙照片位；同时给出相对挂绳容器的百分比（渲染用）。 */
function v5wOldFriendLayout(input) {
  const items = v5wNormalizeOldFriends(input);
  const g = V5W_OLD_FRIEND_GROUP;
  return items.map((it, i) => {
    const s = V5W_OLD_FRIEND_SLOTS[Math.min(i, V5W_OLD_FRIEND_SLOTS.length - 1)];
    return {
      id: it.id, key: it.key, name: it.name, role: it.role, image: it.image, line: it.line, times: it.times,
      slot: i, x: s.x, y: s.y, w: s.w, h: s.h, rot: s.rot,
      relLeft: ((s.x - g.x) / g.w) * 100,
      relTop: ((s.y - g.y) / g.h) * 100,
      relW: (s.w / g.w) * 100,
      relH: (s.h / g.h) * 100,
    };
  });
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

/** 选下一站（纯函数，rand 可注入）：
 *  首次出门 → 窗边/池塘/柜台；有未读包裹 → 先去看包裹；有新明信片/墙上有卡 → 去看墙；否则随机换点换事。 */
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
    if (fa) return { id: fa.id, act: fa.acts[0] || 'lookup', why: 'first' };
  }
  if (scene === 'room' && returning && !flags.parcelDone && o.current !== 'parcel') {
    return { id: 'parcel', act: 'lookup', why: 'parcel' };
  }
  if (scene === 'room' && hasPostcards && o.current !== 'wall'
    && (!flags.wallVisit || (newPostcard && !flags.wallNewSeen))) {
    return { id: 'wall', act: 'lookup', why: 'wall' };
  }
  const options = list.filter((a) => a.id !== o.current);
  const pool = options.length ? options : list;
  const target = pickFrom(pool);
  const acts = target.acts && target.acts.length ? target.acts : ['lookup'];
  return { id: target.id, act: pickFrom(acts), why: 'normal' };
}

function v5wWalkMs(from, to) {
  const dx = (Number(to && to.x) || 0) - (Number(from && from.x) || 0);
  const dy = (Number(to && to.y) || 0) - (Number(from && from.y) || 0);
  const d = Math.sqrt(dx * dx + dy * dy);
  return Math.round(Math.max(V5W_WALK_MIN, Math.min(V5W_WALK_MAX, 1150 + d * 38)));
}

function v5wDwellMs(rand) {
  const r = typeof rand === 'function' ? rand() : Math.random();
  const c = Math.max(0, Math.min(1, Number(r) || 0));
  return Math.round(V5W_DWELL_MIN + (V5W_DWELL_MAX - V5W_DWELL_MIN) * c);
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
  const farCanvasRef = React.useRef(null);
  const actorRef = React.useRef(null);
  const engineRef = React.useRef(null);
  const cbRef = React.useRef({});
  cbRef.current = { onHotspot: p.onHotspot };
  const pausedRef = React.useRef(false);
  pausedRef.current = paused;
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
    let lastReal = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    let lastMainSig = '';
    let lastFarSig = '';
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
      flags: { parcelDone: false, wallVisit: false, wallNewSeen: false, wallTopId: '' },
    };
    posRef.current = { x: start.x, y: start.y };
    engineRef.current = null;

    const pushUi = (patch) => {
      if (disposed) return;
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
      const el = actorRef.current;
      if (el && el.style) {
        el.style.left = (x - V5W_ACTOR_OFF_X).toFixed(3) + '%';
        el.style.top = (y - V5W_ACTOR_OFF_Y).toFixed(3) + '%';
      }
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
      ai.pos = { x: walk.to.x, y: walk.to.y };
      ai.anchor = walk.anchor;
      ai.face = walk.face || ai.face;
      ai.phase = 'act';
      ai.walk = null;
      ai.action = walk.act || 'lookup';
      ai.actionSince = clock;
      let dwell = v5wDwellMs(Math.random);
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
      moveActor(ai.pos.x, ai.pos.y);
      pushUi({ action: ai.action, pos: ai.anchor, moving: false, left: ai.face === 'left' });
      if (walk.why === 'parcel' || walk.why === 'wall') {
        showBubble(V5W_ACT_LINES[walk.anchor] || '', ai.pos.x, ai.pos.y, 3300);
      } else if (Math.random() < 0.16) {
        const line = V5W_ACT_LINES[walk.anchor];
        if (line) showBubble(line, ai.pos.x, ai.pos.y);
      }
    };

    const startWalkTo = (target, act, why, clock) => {
      if (!target) return false;
      if (!atl.walk && !reducedNow) { ai.nextAt = clock + 450; return false; }
      const from = { x: ai.pos.x, y: ai.pos.y };
      const left = target.x < from.x;
      ai.phase = 'walk';
      ai.face = left ? 'left' : 'right';
      ai.walk = {
        from,
        fromAnchor: ai.anchor,
        to: { x: target.x, y: target.y },
        start: clock,
        dur: v5wWalkMs(from, target),
        anchor: target.id,
        act: act || (target.acts && target.acts[0]) || 'lookup',
        why: why || 'normal',
        face: ai.face,
      };
      ai.action = 'walk';
      ai.actionSince = clock;
      pushUi({ action: 'walk', pos: target.id, moving: true, left: ai.face === 'left' });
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
      const pick = v5wChooseNext({
        scene,
        current: ai.anchor,
        returning: returningRef.current && scene === 'room',
        hasPostcards: postcardsRef.current.length > 0 && scene === 'room',
        newPostcard: newPostcardRef.current && scene === 'room',
        flags: ai.flags,
        first: ai.first,
        rand: Math.random,
      });
      ai.first = false;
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
        const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
        moveActor(w.from.x + (w.to.x - w.from.x) * e, w.from.y + (w.to.y - w.from.y) * e);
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
      const clock = ai.clock;
      if (ai.phase === 'walk' && ai.walk) {
        // 半路被摸：停在原地，但「还没到那一站」——恢复后仍会重新走去（如包裹/明信片墙）
        ai.anchor = ai.walk.fromAnchor || ai.anchor;
        ai.walk = null;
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

    engineRef.current = { poke, nudge };

    const drawMain = (clock) => {
      if (isAway) return;
      const cv = pigCanvasRef.current;
      if (!cv || typeof cv.getContext !== 'function') return;
      const action = ai.action || 'idle';
      let atlas = atl[action];
      if (!atlas || !Array.isArray(atlas.frames) || !atlas.frames.length) atlas = atl.idle;
      if (!atlas || !Array.isArray(atlas.frames) || !atlas.frames.length) return;
      const elapsed = reducedNow ? 0 : Math.max(0, clock - ai.actionSince);
      const fi = v5wFrameIndex(atlas, elapsed);
      const sig = action + '|' + (atlas.action || '') + '|' + fi + '|' + (reducedNow ? 'r' : 'm');
      if (sig === lastMainSig) return;
      const ctx = cv.getContext('2d');
      if (!ctx) return;
      lastMainSig = sig;
      ctx.setTransform(2, 0, 0, 2, 0, 0);
      ctx.clearRect(0, 0, V5W_ACTOR_BOX.w, V5W_ACTOR_BOX.h);
      // 轻量景深：越靠近画面下沿（离镜头越近）越大一点，0.94×–1.08×
      const depth = 0.94 + Math.max(0, Math.min(1, (ai.pos.y - 76) / 16)) * 0.14;
      v5wDrawPigFrame(ctx, atlas, elapsed, V5W_ACTOR_BOX, (V5W_PIG_SCALE[scene] || 0.9) * depth);
    };

    const drawFar = (clock) => {
      if (!isAway || scene !== 'room') return;
      const cv = farCanvasRef.current;
      if (!cv || typeof cv.getContext !== 'function') return;
      const atlas = atl.idle;
      if (!atlas || !Array.isArray(atlas.frames) || !atlas.frames.length) return;
      const elapsed = reducedNow ? 0 : clock * 0.55;
      const fi = v5wFrameIndex(atlas, elapsed);
      const sig = 'far|' + fi + '|' + (reducedNow ? 'r' : 'm');
      if (sig === lastFarSig) return;
      const ctx = cv.getContext('2d');
      if (!ctx) return;
      lastFarSig = sig;
      ctx.setTransform(2, 0, 0, 2, 0, 0);
      ctx.clearRect(0, 0, V5W_FAR_BOX.w, V5W_FAR_BOX.h);
      v5wDrawPigFrame(ctx, atlas, elapsed, V5W_FAR_BOX, V5W_FAR_SCALE);
    };

    const tick = () => {
      if (disposed) return;
      const nowReal = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      let dt = nowReal - lastReal;
      lastReal = nowReal;
      if (!(dt > 0)) dt = 0;
      if (dt > 200) dt = 200;
      if (!pausedRef.current) {
        ai.clock += dt;
        if (!isAway) {
          if (reducedNow) tickReduced(ai.clock);
          else advanceAi(ai.clock);
        }
      }
      drawMain(ai.clock);
      drawFar(ai.clock);
      if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
        rafId = window.requestAnimationFrame(tick);
      } else {
        rafId = setTimeout(tick, 33);
      }
    };

    pushUi({ action: 'idle', pos: start.id, moving: false, left: start.face === 'left' });

    const loadOne = (name) => v5wLoadActionAtlas(name).then((a) => {
      if (!disposed && a) atlasRef.current[name] = a;
      return a;
    });
    loadOne('idle').then(() => {
      if (disposed) return;
      if (reducedNow) {
        firstBubbleTimer = setTimeout(() => {
          if (disposed) return;
          showBubble(v5wPickBubble(scene, Math.random), ai.pos.x, ai.pos.y, 4200);
        }, 550);
      }
      V5W_ATLAS_ACTIONS.filter((n) => n !== 'idle').reduce(
        (chain, name) => chain.then(() => loadOne(name)),
        Promise.resolve(),
      );
    });

    tick();

    return () => {
      disposed = true;
      if (rafId) {
        if (typeof window !== 'undefined' && typeof window.cancelAnimationFrame === 'function') window.cancelAnimationFrame(rafId);
        else clearTimeout(rafId);
      }
      if (firstBubbleTimer) clearTimeout(firstBubbleTimer);
      if (engineRef.current && engineRef.current.poke === poke) engineRef.current = null;
    };
  }, [scene, away, reduced]);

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

  /* —— 渲染派生值 —— */
  const art = V5W_ART[scene] || V5W_ART.room;
  const start = v5wStartAnchor(scene);
  const same = ui.scene === scene;
  const pigAction = away ? 'none' : (same ? ui.action : 'idle');
  const pigPos = away ? 'away' : (same ? ui.pos : start.id);
  const pigMoving = !away && same && ui.moving;
  const pigLeft = same ? ui.left : (start.face === 'left');
  const actorPos = same ? posRef.current : { x: start.x, y: start.y };
  const actorStyle = v5wActorStyle(actorPos.x, actorPos.y);
  const bgSrc = v5wUrl(art.bg[0]);
  const bgFallback = art.bg[1] ? v5wUrl(art.bg[1]) : '';
  const wallRect = V5W_PROPS.room.wall;
  const parcelRect = V5W_PROPS.room.parcel;
  const gardenProps = V5W_PROPS.garden;
  const machineRect = V5W_PROPS.post.machine;
  // V5.3 旧日回忆（旧物/旧识都是独立按钮，不进 HOTSPOTS；无数据 → 空数组、不渲染）
  const oldObjectList = v5wOldObjectLayout(p.oldObjects);
  const oldFriendList = v5wOldFriendLayout(p.oldFriends);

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
  if (art.shaft) children.push(h('span', { key: 'shaft', className: 'v5w-shaft', 'aria-hidden': 'true' }));

  // 2) 远方的窗（away 的 room：迷你图集猪 + 火车 + 雨 + 天际线）
  if (away && scene === 'room') {
    children.push(h('div', {
      key: 'far', className: 'v5w-far', 'data-v5-far': '1', 'aria-hidden': 'true',
      style: { left: '25.6%', top: '20.2%', width: '18.9%', height: '25.2%' },
    },
      h('span', { key: 'sky', className: 'v5w-far-sky' }),
      h('span', { key: 'skyline', className: 'v5w-far-skyline' }),
      h('span', { key: 'ground', className: 'v5w-far-ground' }),
      h('span', { key: 'warm', className: 'v5w-far-glow' }),
      h('span', { key: 'train', className: 'v5w-far-train' }, h('i', { key: 'a' }), h('i', { key: 'b' }), h('i', { key: 'c' })),
      h('span', { key: 'rain', className: 'v5w-far-rain' }),
      h('canvas', { key: 'pig', ref: farCanvasRef, className: 'v5w-far-pig', width: 480, height: 480, 'aria-hidden': 'true' }),
    ));
  }

  // 3) 场景热点（button，默认无字；hover/focus 才浮 tooltip）
  //    V5.2：room 的 diary 是「可见道具型热点」——button 里直接画纸本小道具（v5wDiaryBody），不是隐形热区；
  //    click → onHotspot('diary')（89 开日记本 overlay）。
  (V5W_HOTSPOTS[scene] || []).forEach((s) => {
    const isDiary = s.id === 'diary';
    const kids = [];
    if (isDiary) v5wDiaryBody().forEach((n) => kids.push(n));
    kids.push(h('span', { key: 'tip', className: 'v5w-tip', 'data-pos': s.tipPos || 'top', 'aria-hidden': 'true' }, s.tip || s.label));
    const btnProps = {
      key: 'hot-' + s.id,
      type: 'button',
      className: 'v5w-hot' + (isDiary ? ' v5w-diary' : ''),
      'data-v5-hot': s.id,
      'data-v5-hot-label': s.label,
      'aria-label': s.label,
      style: { left: s.x + '%', top: s.y + '%', width: s.w + '%', height: s.h + '%' },
      onClick: () => handleHot(s.id),
    };
    if (isDiary) btnProps['data-v5-diary'] = '1';
    children.push(h('button', btnProps, kids));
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
      h('canvas', { key: 'cv', ref: pigCanvasRef, className: 'v5w-pig-canvas', width: 680, height: 600, 'aria-hidden': 'true' }),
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

  // 7b) 旧日回忆 · 旧物进屋（V5.3）：oldObjects ≤3，独立按钮（不在 V5W_HOTSPOTS / data-v5-hot 里）。
  //     纸类（旧明信片…）钉左墙；其余落地面留白位；click → onHotspot('old-object:' + id)，缺图退首字纸卡。
  if (scene === 'room' && oldObjectList.length) {
    oldObjectList.forEach((o) => {
      children.push(h('button', {
        key: 'oldobj-' + o.id,
        type: 'button',
        className: 'v5w-hot v5w-oldobj',
        'data-v5-old-object': o.id,
        'data-v5-old-slot': o.slot,
        'aria-label': '旧物 · ' + o.name,
        title: '旧物 · ' + o.name,
        style: { left: o.x + '%', top: o.y + '%', width: o.w + '%', height: o.h + '%', '--v5w-rot': o.rot + 'deg' },
        onClick: () => fire('old-object:' + o.id),
      },
        h('span', { key: 'card', className: 'v5w-oldobj-card', 'aria-hidden': 'true' },
          h('img', {
            key: 'img', className: 'v5w-oldobj-img', src: o.image, alt: '', draggable: false,
            onError: (e) => {
              const img = e.currentTarget;
              const host = img && img.closest ? img.closest('.v5w-oldobj') : null;
              if (host && host.classList) host.classList.add('is-missing');
            },
          }),
          h('span', { key: 'fb', className: 'v5w-oldobj-fallback', 'aria-hidden': 'true' }, v5wInitialOf(o.name)),
          h('span', { key: 'tape', className: 'v5w-oldobj-tape', 'aria-hidden': 'true' }),
        ),
        h('span', { key: 'tip', className: 'v5w-tip', 'aria-hidden': 'true' }, '旧物 · ' + o.name),
      ));
    });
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

  // 9b) 旧日回忆 · 旧识小卡（V5.3）：oldFriends ≤3，钉在邮局右侧空墙（扭蛋机上方），独立按钮（不在 HOTSPOTS）。
  //     旧照片小卡 + 挂绳 + 图钉；click → onHotspot('old-friend:' + id)，缺图退首字纸卡。
  if (scene === 'post' && oldFriendList.length) {
    const friendGroup = V5W_OLD_FRIEND_GROUP;
    children.push(h('div', {
      key: 'oldfriends',
      className: 'v5w-oldfriends',
      'data-v5-old-friends': String(oldFriendList.length),
      style: { left: friendGroup.x + '%', top: friendGroup.y + '%', width: friendGroup.w + '%', height: friendGroup.h + '%' },
    }, [
      h('span', { key: 'line', className: 'v5w-oldfriends-line', 'aria-hidden': 'true' }),
      oldFriendList.map((o) => h('button', {
        key: 'oldfriend-' + o.id,
        type: 'button',
        className: 'v5w-hot v5w-oldfriend',
        'data-v5-old-friend': o.id,
        'data-v5-old-times': String(o.times),
        'aria-label': '旧识 · ' + o.name,
        title: '旧识 · ' + o.name,
        style: {
          left: o.relLeft.toFixed(2) + '%', top: o.relTop.toFixed(2) + '%',
          width: o.relW.toFixed(2) + '%', height: o.relH.toFixed(2) + '%',
          '--v5w-rot': o.rot + 'deg',
        },
        onClick: () => fire('old-friend:' + o.id),
      },
        h('span', { key: 'card', className: 'v5w-oldfriend-card', 'aria-hidden': 'true' },
          h('img', {
            key: 'img', className: 'v5w-oldfriend-img', src: o.image, alt: '', draggable: false,
            onError: (e) => {
              const img = e.currentTarget;
              const host = img && img.closest ? img.closest('.v5w-oldfriend') : null;
              if (host && host.classList) host.classList.add('is-missing');
            },
          }),
          h('span', { key: 'fb', className: 'v5w-oldfriend-fallback', 'aria-hidden': 'true' }, v5wInitialOf(o.name)),
          h('span', { key: 'pin', className: 'v5w-oldfriend-pin', 'aria-hidden': 'true' }),
        ),
        h('span', { key: 'tip', className: 'v5w-tip', 'aria-hidden': 'true' }, '旧识 · ' + o.name),
      )),
    ]));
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
  const ambient = V5W_AMBIENT[scene] || {};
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
    'data-v5-old-objects': String(scene === 'room' ? oldObjectList.length : 0),
    'data-v5-old-friends': String(scene === 'post' ? oldFriendList.length : 0),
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
    OLD_MAX: V5W_OLD_MAX,
    OLD_OBJECT_SLOTS: V5W_OLD_OBJECT_SLOTS,
    OLD_FRIEND_SLOTS: V5W_OLD_FRIEND_SLOTS,
    OLD_FRIEND_GROUP: V5W_OLD_FRIEND_GROUP,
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
    DWELL_MIN: V5W_DWELL_MIN,
    DWELL_MAX: V5W_DWELL_MAX,
    WALK_MIN: V5W_WALK_MIN,
    WALK_MAX: V5W_WALK_MAX,
    WALL_MAX: V5W_WALL_MAX,
    ACTOR_BOX: V5W_ACTOR_BOX,
    FAR_BOX: V5W_FAR_BOX,
    PIG_SCALE: V5W_PIG_SCALE,
    FAR_SCALE: V5W_FAR_SCALE,
    daypartForHour: v5wDaypartForHour,
    url: v5wUrl,
    normalizePostcards: v5wNormalizePostcards,
    postcardFallback: v5wPostcardFallback,
    normalizeCharms: v5wNormalizeCharms,
    charmLayout: v5wCharmLayout,
    initialOf: v5wInitialOf,
    normalizeOldObjects: v5wNormalizeOldObjects,
    normalizeOldFriends: v5wNormalizeOldFriends,
    oldObjectLayout: v5wOldObjectLayout,
    oldFriendLayout: v5wOldFriendLayout,
    clampClovers: v5wClampClovers,
    hotspotById: v5wHotspotById,
    expectedHotspotIds: v5wExpectedHotspotIds,
    startAnchor: v5wStartAnchor,
    anchorAt: v5wAnchorAt,
    chooseNext: v5wChooseNext,
    walkMs: v5wWalkMs,
    dwellMs: v5wDwellMs,
    bubbleLines: v5wBubbleLines,
    pickBubble: v5wPickBubble,
    pickInternalLine: v5wPickInternalLine,
    frameIndex: v5wFrameIndex,
    drawPigFrame: v5wDrawPigFrame,
    actorStyle: v5wActorStyle,
    loadActionAtlas: v5wLoadActionAtlas,
    ownLoadActionAtlas: v5wOwnLoadActionAtlas,
    atlasCache: V5W_ATLAS,
  };
}
