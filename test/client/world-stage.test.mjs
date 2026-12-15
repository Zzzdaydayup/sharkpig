/**
 * V5 世界舞台（88-world-stage.js + 33-world-stage-css.js）的源码守卫、纯函数与假 React 渲染测试。
 *
 * 守的东西：
 *  1) 源码守卫：真实 /runtime/atlas 自主猪、新素材路径、data-v5-* 锚点、无禁用词、无旧页签/旧舞台残留。
 *  2) 纯函数（vm 直接跑 88，读 globalThis.SPG_WORLD_STAGE）：锚点/热点/选路/帧索引/绘制锚点/摆位/短句长度。
 *  3) 假 React（只实现 hooks 的最小渲染器）真跑 WorldStage：room/garden/post、away、returning、newPostcard、
 *     clovers、charms、reduced、paused 的 DOM 结构与点击回调（哪些回调 onHotspot、哪些由引擎自己接）。
 *
 * 不启动浏览器、不读 lib/client.js；真实截图与整包构建由 Lead 负责。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const PART_DIR = new URL('../../lib/client/parts/', import.meta.url);
const readPart = (name) => readFileSync(new URL(name, PART_DIR), 'utf8');
const SRC_88 = readPart('88-world-stage.js');
const SRC_33 = readPart('33-world-stage-css.js');
const SRC_89 = readPart('89-travel-world.js');
const SRC_34 = readPart('34-travel-css.js');

const BANNED = [
  '出发', '目的地', '选城', '选目的地', '排路线', '路线', '行囊',
  '失败', '倒计时', '归期', '领取', '属性', '点数',
  '100城', '100/100', '100 / 100', '进度',
  '奖励', '等级', '签到', '排行', '每日任务', '剩余',
  '充值', '购买', '付费', '限时', '体力', '广告',
];

// ───────────────────────────── 源码守卫 ─────────────────────────────

test('源码守卫：88 用真实 /runtime/atlas 动作图集，不是静态贴图', () => {
  assert.ok(SRC_88.includes("'/runtime/atlas/atlas.json'") || SRC_88.includes('/runtime/atlas/atlas.json'), '必须从 /runtime/atlas 读 atlas.json');
  assert.ok(SRC_88.includes('runtime/atlas/'), '必须从 /runtime/atlas/ 取页图');
  assert.ok(SRC_88.includes('tgLoadActionAtlas') || SRC_88.includes('v5wOwnLoadActionAtlas'), '可复用 81f loader 或自建 loader');
  for (const act of ['idle', 'walk', 'react', 'hop', 'shy', 'lookup', 'sleep', 'eat', 'celebrate', 'work', 'wait', 'aftertaste']) {
    assert.ok(SRC_88.includes("'" + act + "'"), '动作表应包含 ' + act);
  }
  assert.ok(SRC_88.includes('function WorldStage('), '必须导出 WorldStage React 组件函数');
  assert.ok(!/data:image\/|\.jpg['"]\s*\)\s*;?\s*\/\/\s*猪/.test(SRC_88), '不应用静态图冒充猪');
});

test('源码守卫：写范围只碰 88/33（89/34 只读对照），不接旧 87/TgStage 的 DOM 热点', () => {
  assert.ok(SRC_88.includes("const V5W_API = (typeof API === 'string' && API)"), '应复用 build 作用域的 API（/sharkpig-games）');
  assert.ok(!SRC_88.includes('sl-tabs') && !SRC_88.includes('tg-hot') && !SRC_88.includes('sl-root'), '不应残留旧页签/旧舞台类名');
  assert.ok(!SRC_88.includes('AwayPanel') && !SRC_88.includes('TgStage'), '不复用旧面板/旧舞台');
  assert.ok(SRC_33.includes('PANEL_CSS +='), '样式必须追加到 PANEL_CSS（30-css 的一次性注入）');
  assert.ok(!SRC_89.includes('WorldStage') || SRC_89.includes("typeof WorldStage === 'function'"), '89 应做 WorldStage 兜底（只读对照）');
  assert.ok(SRC_34.includes('v5w'), '34 应给 88 的 .v5w 16:10 根留位（只读对照）');
});

test('源码守卫：data-v5-* 锚点齐全，默认不常显文字（只有 .v5w-tip 小字）', () => {
  for (const attr of [
    'data-v5-world', 'data-v5-scene', 'data-v5-away', 'data-v5-returning', 'data-v5-new-postcard',
    'data-v5-pig-action', 'data-v5-pig-pos', 'data-v5-pig-moving', 'data-v5-daypart',
    'data-v5-hot', 'data-v5-wall-card', 'data-v5-wall-new', 'data-v5-parcel', 'data-v5-clover',
    'data-v5-clover-bare', 'data-v5-charm', 'data-v5-charm-rarity', 'data-v5-bg', 'data-v5-fg',
    'data-v5-far', 'data-v5-bubble', 'data-v5-note', 'data-v5-machine', 'data-v5-postbox', 'data-v5-diary',
    'data-v5-old-object', 'data-v5-old-slot', 'data-v5-old-friend', 'data-v5-old-times',
    'data-v5-old-objects', 'data-v5-old-friends',
  ]) {
    assert.ok(SRC_88.includes(attr), '缺少锚点 ' + attr);
  }
  assert.ok(SRC_88.includes("className: 'v5w-tip'"), 'hover/focus 小字必须走 .v5w-tip（CSS 默认 opacity:0）');
  assert.ok(SRC_33.includes('.v5w-tip{') && SRC_33.includes('visibility:hidden'), '.v5w-tip 默认必须不可见');
  assert.ok(SRC_33.includes('.v5w-hot:hover>.v5w-tip') && SRC_33.includes(':focus-visible>.v5w-tip'), 'hover/focus 才浮出小字');
  assert.ok(SRC_88.includes("'aria-label': s.label"), '每个热点 button 必须有 aria-label');
  assert.ok(SRC_88.includes("type: 'button'"), '热点必须是真实 DOM button');
});

test('源码守卫：禁用文案（BANNED）在 88/33 里为 0；短句不写倒计时/期限', () => {
  for (const word of BANNED) {
    assert.ok(!SRC_88.includes(word), '88 含禁用词：' + word);
    assert.ok(!SRC_33.includes(word), '33 含禁用词：' + word);
  }
  assert.doesNotMatch(SRC_88, /还剩|还有\s*\d+\s*(?:天|小时|分钟)/, '不应有期限类文案');
  assert.ok(SRC_33.includes('@media (prefers-reduced-motion: reduce)'), '循环动画必须在 reduced-motion 下可停');
});

test('源码守卫：CSS 覆盖 88 用到的全部 v5w- 类；关键氛围/降级样式存在', () => {
  const tokens = [...new Set(SRC_88.match(/v5w-[a-z0-9-]+/g) || [])];
  const missing = tokens.filter((t) => !SRC_33.includes('.' + t) && !SRC_33.includes('--' + t));
  assert.deepEqual(missing, [], '这些类在 33 里没有样式：' + missing.join(', '));
  for (const k of ['v5wDust', 'v5wSteam', 'v5wLeaf', 'v5wSmoke', 'v5wRipple', 'v5wTrain', 'v5wRain', 'v5wWallGlow',
    'v5wCharmFloat', 'v5wParcelGlow', 'v5wDiaryGlow', 'v5wOldGlow', 'v5wSceneIn', 'v5wBubbleIn', 'v5wMusic']) {
    assert.ok(SRC_33.includes('@keyframes ' + k), '缺少动画 ' + k);
  }
  // V5.3 旧日回忆纸卡（旧物/旧识）
  for (const sel of ['.v5w-oldobj{', '.v5w-oldobj::after', '.v5w-oldobj-card{', '.v5w-oldobj-img{', '.v5w-oldobj-fallback{',
    '.v5w-oldobj-tape{', '.v5w-oldfriends{', '.v5w-oldfriends-line{', '.v5w-oldfriend{', '.v5w-oldfriend-card{',
    '.v5w-oldfriend-img{', '.v5w-oldfriend-fallback{', '.v5w-oldfriend-pin{']) {
    assert.ok(SRC_33.includes(sel), '33 缺旧日回忆样式：' + sel);
  }
  assert.ok(SRC_33.includes('.v5w[data-v5-daypart="night"] .v5w-oldobj-card'), '旧物纸卡夜间要亮出来');
  assert.ok(SRC_33.includes('.v5w[data-v5-daypart="night"] .v5w-oldfriend-card'), '旧识照片夜间要亮出来');
  assert.ok(SRC_33.includes('.v5w[data-v5-daypart="night"] .v5w-oldobj::after'), '旧物夜间暖晕');
  assert.ok(SRC_33.includes('.v5w[data-v5-daypart="night"] .v5w-oldfriend::after'), '旧识夜间暖晕');
  assert.ok(SRC_33.includes('.v5w-oldobj.is-missing .v5w-oldobj-fallback'), '旧物缺图退首字纸卡');
  assert.ok(SRC_33.includes('.v5w-oldfriend.is-missing .v5w-oldfriend-fallback'), '旧识缺图退首字纸卡');
  assert.ok(SRC_33.includes('.v5w-hot.v5w-oldobj::before') && SRC_33.includes('.v5w-hot.v5w-oldfriend::before'), '旧物/旧识用自己的纸卡暖晕，不叠通用高亮块');
  // V5.2 日记本小道具（CSS 画的纸本）：样式/夜间提亮/不挡猪层级
  for (const sel of ['.v5w-diary{', '.v5w-diary::after', '.v5w-diary-book{', '.v5w-diary-pages{', '.v5w-diary-cover{',
    '.v5w-diary-spine{', '.v5w-diary-band{', '.v5w-diary-mark{', '.v5w-diary-ribbon{', '.v5w-diary-pencil{']) {
    assert.ok(SRC_33.includes(sel), '33 缺日记本样式：' + sel);
  }
  assert.match(SRC_33, /\.v5w-diary\{[^}]*z-index:4/, '日记本 z-index:4（热点之上、猪 z-index:5 之下 → 不挡猪）');
  assert.ok(SRC_33.includes('.v5w[data-v5-daypart="night"] .v5w-diary::after'), '夜间日记本要更亮（暖晕）');
  assert.ok(SRC_33.includes('.v5w[data-v5-daypart="night"] .v5w-diary-cover'), '夜间书封要提亮，不能被夜色压没');
  assert.ok(SRC_33.includes('.v5w-hot.v5w-diary::before'), '日记本用自己的暖晕，去掉通用热点高亮块');
  assert.ok(SRC_33.includes('@media (prefers-reduced-motion: reduce)'), '必须尊重 prefers-reduced-motion');
  assert.ok(SRC_33.includes('.v5w.v5w-reduced'), 'props.reduced 也要能静态化（不能只靠 media query）');
  assert.ok(SRC_33.includes('.v5w.is-paused *{animation-play-state:paused'), 'paused 时冻结循环动画');
  assert.ok(SRC_33.includes("data-v5-daypart=\"night\""), '夜间暖光/压暗必须按 data-v5-daypart 走');
  assert.ok(SRC_33.includes('.v5w-fg{') && SRC_33.includes('z-index:6'), '前景层必须盖在猪（z-index:5）前面');
  assert.ok(SRC_33.includes('.v5w-pig{') && SRC_33.includes('z-index:5'), '猪要独立成层（在图集 canvas 与热点之上）');
  assert.ok(!/\.v5w-hot\{[^}]*z-index:\s*[1-9]/.test(SRC_33), '热点本体不要建正 z-index 栈（tooltip 才能浮到最上层）');
});

test('源码守卫：素材路径 v5 优先、旧图兜底；capsule-machine 是可点贴图', () => {
  for (const art of ['room-v5.jpg', 'room-v5-fg.png', 'post-v5.jpg', 'post-v5-fg.png', 'capsule-machine.png']) {
    assert.ok(SRC_88.includes(art), '应引用素材 ' + art);
  }
  assert.ok(SRC_88.includes("'/travel/art/room.jpg'"), 'room-v5 缺图时退回旧 room.jpg');
  assert.ok(SRC_88.includes("'/life/art/scene-post.jpg'"), 'post-v5 缺图时退回 v3 scene-post');
  assert.ok(SRC_88.includes("'/travel/art/yard.jpg'"), 'garden 沿用旧 yard.jpg');
  assert.ok(SRC_88.includes('parcel.png') && SRC_88.includes('clover.png') && SRC_88.includes('postbox.png'), '沿用 v3 贴片');
  assert.ok(SRC_88.includes('/life/art/charm-') && SRC_88.includes("c.id + '.png'"), 'charms 读 /life/art/charm-<id>.png');
  assert.ok(SRC_88.includes('data-v5-hot=\': \'machine\'') || SRC_88.includes("'data-v5-hot': 'machine'"), '扭蛋机必须是 machine 热点');
  assert.ok(SRC_88.includes('capsule-machine.png'), '扭蛋机贴图');
  assert.ok(SRC_33.includes('.v5w-prop.is-missing'), '贴片缺图要有 emoji 兜底（默认 display:none）');
  assert.ok(SRC_33.includes('.v5w-prop-emoji{display:none'), 'emoji 兜底默认不能常显');
});

// ───────────────────────────── 纯函数（vm） ─────────────────────────────

const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(SRC_88, sandbox);
const W = sandbox.SPG_WORLD_STAGE;
// vm 里造出来的数组/对象跨 realm，deepStrictEqual 会嫌原型不同；统一 JSON 化后再比
const J = (v) => JSON.parse(JSON.stringify(v));

test('vm 冒烟：SPG_WORLD_STAGE 导出完整（供测试/预览/坐标表）', () => {
  assert.ok(W && typeof W === 'object', '应挂 globalThis.SPG_WORLD_STAGE');
  for (const key of ['ANCHORS', 'HOTSPOTS', 'PROPS', 'ART', 'SSR_IDS', 'SR_IDS', 'R_IDS', 'chooseNext', 'frameIndex',
    'drawPigFrame', 'normalizePostcards', 'normalizeCharms', 'charmLayout', 'daypartForHour', 'expectedHotspotIds']) {
    assert.ok(key in W, '缺少导出 ' + key);
  }
  assert.deepEqual(J(W.SCENES), ['room', 'garden', 'post']);
});

test('锚点：room ≥5（+墙/包裹 2 个状态位）、garden ≥4、post 1–2；全部落在画面内且不压前景', () => {
  assert.ok(W.ANCHORS.room.length >= 5, 'room 至少 5 个站位');
  assert.ok(W.ANCHORS.garden.length >= 4, 'garden 至少 4 个站位');
  assert.ok(W.ANCHORS.post.length >= 1 && W.ANCHORS.post.length <= 2, 'post 1–2 个站位');
  const ids = (list) => list.map((a) => a.id);
  for (const id of ['window', 'desk', 'rug', 'bed', 'door', 'shelf']) assert.ok(ids(W.ANCHORS.room).includes(id), 'room 缺站位 ' + id);
  for (const id of ['pond', 'tree', 'gate', 'door']) assert.ok(ids(W.ANCHORS.garden).includes(id), 'garden 缺站位 ' + id);
  assert.ok(W.ROOM_SPECIAL.wall && W.ROOM_SPECIAL.parcel, 'room 要有看墙/看包裹两个特殊站位');
  const all = [...W.ANCHORS.room, ...W.ANCHORS.garden, ...W.ANCHORS.post, W.ROOM_SPECIAL.wall, W.ROOM_SPECIAL.parcel];
  for (const a of all) {
    assert.ok(a.x >= 0 && a.x <= 100 && a.y >= 0 && a.y <= 100, a.id + ' 坐标越界');
    assert.ok(Array.isArray(a.acts) && a.acts.length > 0, a.id + ' 要有活动');
    for (const act of a.acts) assert.ok(W.POKE_ACTS.concat(['idle', 'lookup', 'work', 'sleep', 'wait', 'eat', 'hop', 'react', 'shy', 'celebrate', 'aftertaste']).includes(act), a.id + ' 的 activity 不在图集动作表: ' + act);
  }
  // 新图 fg：左下椅背 x0–17%/y81–100%、右下大叶 x89–100%/y82–100% —— 猪的脚底不能落在这些区域
  for (const a of W.ANCHORS.room) {
    assert.ok(!(a.x < 17 && a.y > 81), a.id + ' 落在左下椅背后');
    assert.ok(!(a.x > 89 && a.y > 82), a.id + ' 落在右下大叶后');
    assert.ok(a.y >= 74 && a.y <= 94, a.id + ' 应落在地面带（y 74–94）');
  }
  // 活动种类：room 至少 5 种动作
  const roomActs = new Set(W.ANCHORS.room.flatMap((a) => a.acts));
  assert.ok(roomActs.size >= 5, 'room 应有 ≥5 种活动，现有 ' + [...roomActs].join(','));
  const allActs = new Set([...W.ANCHORS.room, ...W.ANCHORS.garden, ...W.ANCHORS.post].flatMap((a) => a.acts));
  for (const act of ['lookup', 'work', 'sleep', 'eat', 'celebrate', 'wait', 'aftertaste', 'hop']) {
    assert.ok(allActs.has(act), '站位活动表应覆盖图集动作 ' + act);
  }
  // 站位 x 不能压住门/桌等热点主体区域之外的古怪位置（在画面中段的可行走带里）
  for (const a of W.ANCHORS.room) assert.ok(a.x >= 20 && a.x <= 80, a.id + ' 应避开左右两角前景');
});

test('热点：三场景清单与 internal/parent 分工与 spec 对齐（V5.2 room + diary）', () => {
  assert.deepEqual(J(W.HOTSPOTS.room.map((s) => s.id)), ['door', 'window', 'shelf', 'radio', 'desk', 'diary']);
  assert.deepEqual(J(W.HOTSPOTS.garden.map((s) => s.id)), ['tree', 'pond', 'gate', 'door']);
  assert.deepEqual(J(W.HOTSPOTS.post.map((s) => s.id)), ['door', 'rack', 'pigeon']);
  assert.ok(!W.INTERNAL_IDS.includes('diary'), 'diary 必须交给 89（parent 热点），不能由引擎自吞');
  assert.ok(W.PROP_HOT_IDS === undefined || !Array.isArray(W.PROP_HOT_IDS) || W.PROP_HOT_IDS.includes('diary'), '道具热点表登记 diary');
  assert.equal(W.hotspotById('room', 'diary').internal === true, false, 'diary 不是 internal 热点');
  assert.deepEqual(J([...W.INTERNAL_IDS].sort()), ['pond', 'radio', 'tree', 'window', 'pigeon'].sort());
  const internal = new Set(W.INTERNAL_IDS);
  for (const sc of W.SCENES) {
    for (const s of W.HOTSPOTS[sc]) {
      assert.ok(s.x >= 0 && s.y >= 0 && s.x + s.w <= 101 && s.y + s.h <= 101, sc + '/' + s.id + ' 热点越界');
      assert.ok(s.label && s.label.length <= 12, sc + '/' + s.id + ' 需要短 aria-label');
      assert.equal(internal.has(s.id), s.internal === true, sc + '/' + s.id + ' 的 internal 与引擎表不一致');
    }
  }
  assert.deepEqual(J(W.expectedHotspotIds('room', { returning: true, hasPostcards: true, away: false }).sort()),
    ['desk', 'diary', 'door', 'parcel', 'pig', 'postcard', 'radio', 'shelf', 'window'].sort());
  assert.deepEqual(J(W.expectedHotspotIds('garden', { clovers: 2, away: false }).sort()),
    ['clover', 'door', 'gate', 'pig', 'pond', 'postbox', 'tree'].sort());
  assert.deepEqual(J(W.expectedHotspotIds('post', { away: false }).sort()), ['door', 'machine', 'pig', 'pigeon', 'rack'].sort());
  assert.deepEqual(J(W.expectedHotspotIds('room', { returning: true, hasPostcards: true, away: true }).sort()),
    ['desk', 'diary', 'door', 'parcel', 'postcard', 'radio', 'shelf', 'window'].sort(), 'away 时不应有 pig（diary 仍在屋里）');
  assert.deepEqual(J(W.expectedHotspotIds('garden', { clovers: 0, away: true }).sort()), ['door', 'gate', 'pond', 'postbox', 'tree'].sort());
  assert.deepEqual(J(W.expectedHotspotIds('post', { away: true }).sort()), ['door', 'machine', 'pigeon', 'rack'].sort());
  // 热点 id 不重名（场景内）
  for (const sc of W.SCENES) {
    const ids = W.HOTSPOTS[sc].map((s) => s.id);
    assert.equal(new Set(ids).size, ids.length, sc + ' 热点 id 重名');
  }
  // 热点与站位：门/窗/书桌/书架 等都要有对应可停留点
  assert.equal(W.hotspotById('room', 'door').id, 'door');
  assert.equal(W.hotspotById('garden', 'pond').internal, true);
  assert.equal(W.hotspotById('post', 'machine'), null, 'machine 是贴图按钮，不在 HOTSPOTS 列表里（单独渲染）');
  assert.ok(W.PROPS.post.machine.x > 70, '扭蛋机要在 post 右侧');
  assert.ok(W.PROPS.room.parcel.y > 80, '包裹要落在地毯/地面');
  assert.ok(W.PROPS.room.wall.w > 15 && W.PROPS.room.wall.h > 12, '明信片墙容器要够大');
});

test('V5.2 日记本 hotspot：床边软垫、不与已有热点/前景/站位重叠过大；可见纸本道具（非隐形热区）', () => {
  const d = W.hotspotById('room', 'diary');
  assert.ok(d, 'room 应有 diary 热点');
  assert.equal(d.internal === true, false, 'diary 走 onHotspot 交给 89');
  assert.ok(d.label.includes('日记') && d.tip.includes('日记'), 'label/tip 要提日记本');
  assert.ok(d.label.length <= 12 && d.tip.length <= 12);
  assert.ok(d.x >= 40 && d.x + d.w <= 51.2, '日记本在床右端、窗与书架之间（不压窗/书架）');
  assert.ok(d.y >= 48 && d.y + d.h <= 72, '日记本落在床边被褥带（y 48–72）');
  assert.ok(d.x > 17 && d.x + d.w < 89, '在左右前景遮挡之外（可见可点）');
  assert.ok(d.y < 81, '不在左下椅背前景里');
  assert.ok(W.PROP_HOT_IDS.includes('diary'), '道具热点表应登记 diary');
  assert.equal(W.hotspotById('garden', 'diary'), null, 'garden 没有日记本');
  assert.equal(W.hotspotById('post', 'diary'), null, 'post 没有日记本');
  const inter = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x))
    * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  for (const s of W.HOTSPOTS.room) {
    if (s.id === 'diary') continue;
    assert.equal(inter(d, s), 0, 'diary 不能和 ' + s.id + ' 热点重叠');
  }
  assert.equal(inter(d, W.PROPS.room.wall), 0, 'diary 不压明信片墙容器');
  // 猪的命中框（与 CSS 同一套：wrapper 22.1354%×31.25%，hit 盒 left/right 26%、top 9%、bottom 3%）
  const hitOf = (a) => ({ x: a.x - 5.3125, y: a.y - 26.3542, w: 10.625, h: 27.5 });
  const area = d.w * d.h;
  const cx = d.x + d.w / 2;
  const cy = d.y + d.h / 2;
  for (const a of W.ANCHORS.room.concat([W.ROOM_SPECIAL.wall, W.ROOM_SPECIAL.parcel])) {
    const h = hitOf(a);
    const covered = inter(d, h) / area;
    assert.ok(covered <= 0.3, '猪站在 ' + a.id + ' 时会盖住日记本 ' + Math.round(covered * 100) + '%（上限 30%）');
    const coversCenter = cx > h.x && cx < h.x + h.w && cy > h.y && cy < h.y + h.h;
    assert.ok(!coversCenter, '日记本中心不能被猪的站位命中框盖住（' + a.id + '）');
  }
  // 可见道具：CSS/HTML 画的小纸本（不是隐形热区、不靠图片素材）
  assert.ok(SRC_88.includes('function v5wDiaryBody('), '要有 v5wDiaryBody 纸本结构');
  assert.ok(SRC_88.includes('data-v5-diary'), '按钮要有 data-v5-diary 锚点');
  assert.ok(SRC_88.includes("className: 'v5w-hot' + (isDiary ? ' v5w-diary' : '')"), 'diary 热点 button 挂 v5w-diary 类');
  for (const cls of ['v5w-diary-book', 'v5w-diary-pages', 'v5w-diary-cover', 'v5w-diary-spine', 'v5w-diary-band',
    'v5w-diary-mark', 'v5w-diary-ribbon', 'v5w-diary-pencil']) {
    assert.ok(SRC_88.includes(cls), '道具结构缺 ' + cls);
    assert.ok(SRC_33.includes('.' + cls + '{'), '样式缺 .' + cls);
  }
  assert.ok(/\.v5w-diary-cover\{[^}]*background:linear-gradient/.test(SRC_33), '书封用 CSS 渐变画，不依赖图片素材');
  assert.ok(/\.v5w-diary-ribbon\{[^}]*clip-path/.test(SRC_33), '书签带用 CSS 裁剪画');
});

test('V5.3 oldObjects 归一化：≤3、去重、去 object: 前缀、缺图推导 /life/art/object-<id>.jpg、首字兜底', () => {
  assert.deepEqual(J(W.normalizeOldObjects(null)), []);
  assert.deepEqual(J(W.normalizeOldObjects('x')), []);
  assert.deepEqual(J(W.normalizeOldObjects({})), []);
  assert.deepEqual(J(W.normalizeOldObjects([{}, null, 'bad', { name: '没 id' }])), []);
  const list = J(W.normalizeOldObjects([
    { id: 'object:key', name: '旧钥匙', image: '/sharkpig-games/life/art/object-key.jpg', line: '留在屋里' },
    { id: 'object:postcard', name: '旧明信片', image: '', line: '' },
    { id: 'key', name: '重复' }, // 去重（object: 前缀剥掉后同 key）
    { id: 'object:ticket', name: '', image: 'https://example.com/t.jpg' },
    { id: 'object:fourth', name: '第四件' },
  ]));
  assert.equal(list.length, 3, '最多 3 件');
  assert.deepEqual(list.map((o) => o.id), ['object:key', 'object:postcard', 'object:ticket'], '保留 89 的原 id（data 锚点/回调都用它）');
  assert.deepEqual(list.map((o) => o.key), ['key', 'postcard', 'ticket'], '去前缀 key 用于推导缺省图/纸类判断');
  assert.equal(list[0].name, '旧钥匙');
  assert.equal(list[0].image, '/sharkpig-games/life/art/object-key.jpg');
  assert.equal(list[0].line, '留在屋里');
  assert.equal(list[1].image, '/sharkpig-games/life/art/object-postcard.jpg', '缺 image 时推导旧物图 URL');
  assert.equal(list[1].name, '旧明信片');
  assert.equal(list[2].image, 'https://example.com/t.jpg');
  assert.equal(list[2].name, 'ticket', '缺 name 时用 key');
  // 相对路径补 /life/art；/sharkpig-games 前缀不重复
  const rel = J(W.normalizeOldObjects([{ id: 'button', image: 'object-button.jpg' }, { id: 'bell', image: '/life/art/object-bell.jpg' }]));
  assert.equal(rel[0].image, '/sharkpig-games/life/art/object-button.jpg');
  assert.equal(rel[1].image, '/sharkpig-games/life/art/object-bell.jpg');
  assert.equal(W.initialOf('旧钥匙'), '钥');
  assert.equal(W.initialOf('旧明信片'), '明');
  assert.equal(W.initialOf('旧日车票'), '车');
  assert.equal(W.initialOf('钥匙'), '钥');
  assert.equal(W.initialOf(''), '·');
  assert.equal(W.OLD_MAX, 3);
});

test('V5.3 旧物摆位：纸类上左墙、其余落 3 个地面留白位；与 room 热点/日记本/明信片墙/包裹/猪/前景零重叠', () => {
  const key = W.oldObjectLayout([{ id: 'object:key', name: '旧钥匙' }, { id: 'object:postcard', name: '旧明信片' }]);
  assert.deepEqual(J(key.map((o) => [o.id, o.slot])), [['object:key', 'floor'], ['object:postcard', 'wall']]);
  const wall = key.find((o) => o.slot === 'wall');
  assert.deepEqual([wall.x, wall.y, wall.w, wall.h], [15.2, 27.2, 6.8, 10.8], '旧明信片钉左墙（门与窗之间）');
  assert.equal(wall.rot, -4);
  const floor0 = key.find((o) => o.id === 'object:key');
  assert.deepEqual([floor0.x, floor0.y, floor0.w, floor0.h], [20, 88.5, 6.2, 9.9], '旧钥匙落门口左下地面');
  assert.equal(floor0.rot, 5);
  // 3 件非纸类不撞位；4 件只留 3
  const floors = W.oldObjectLayout([{ id: 'object:key' }, { id: 'object:button' }, { id: 'object:shell' }, { id: 'object:fourth' }]);
  assert.equal(floors.length, 3);
  assert.deepEqual(J(floors.map((o) => o.slot)), ['floor', 'floor', 'floor']);
  assert.equal(new Set(floors.map((o) => o.x + ',' + o.y)).size, 3, '3 个地面位互不重叠');
  // 两张纸类：第一张上墙，第二张去地面
  const papers = W.oldObjectLayout([{ id: 'object:postcard' }, { id: 'object:ticket' }]);
  assert.deepEqual(J(papers.map((o) => o.slot)), ['wall', 'floor']);
  // 所有留白位都在舞台内，且与 room 既有热点/日记本/明信片墙/包裹/猪/前景零重叠
  const slots = [W.OLD_OBJECT_SLOTS.wall, ...W.OLD_OBJECT_SLOTS.floor];
  assert.equal(slots.length, 4);
  for (const s of slots) {
    assert.ok(s.x >= 0 && s.y >= 0 && s.x + s.w <= 100 && s.y + s.h <= 100, '旧物槽越界');
    const rect = { x: s.x, y: s.y, w: s.w, h: s.h };
    for (const h of W.HOTSPOTS.room) assert.equal(rectInter(rect, h), 0, '旧物槽与 ' + h.id + ' 热点重叠');
    assert.equal(rectInter(rect, W.PROPS.room.wall), 0, '旧物槽压明信片墙');
    assert.equal(rectInter(rect, PARCEL_RECT), 0, '旧物槽压包裹位');
    for (const a of W.ANCHORS.room.concat([W.ROOM_SPECIAL.wall, W.ROOM_SPECIAL.parcel])) {
      assert.equal(rectInter(rect, pigHitRect(a)), 0, '旧物槽压在 ' + a.id + ' 站的猪命中框上');
    }
    // 前景安全：左藤蔓 x<17,y<24；左下椅背 x<19,y>72；右下叶 x>81.4,y>73
    assert.ok(!(s.x < 17 && s.y < 24), '旧物槽压左上藤蔓');
    assert.ok(!(s.x < 19 && s.y + s.h > 72), '旧物槽压左下椅背');
    assert.ok(!(s.x + s.w > 81.4 && s.y + s.h > 73), '旧物槽压右下大叶');
  }
});

test('V5.3 oldFriends 归一化与邮局右墙摆位：≤3 位、去 friend: 前缀、times；不挡机器/货架/门/鸽子/猪/前景', () => {
  assert.deepEqual(J(W.normalizeOldFriends(null)), []);
  assert.deepEqual(J(W.normalizeOldFriends('x')), []);
  assert.deepEqual(J(W.normalizeOldFriends([{}, 'bad'])), []);
  const norm = J(W.normalizeOldFriends([
    { id: 'friend:grandma', name: '阿婆', role: '邻居', image: '/sharkpig-games/life/art/friend-grandma.jpg', line: '旧话', times: 2 },
    { id: 'friend:bookstore_owner', name: '旧书店老板', image: '', times: 'x' },
    { id: 'grandma', name: '重复' },
    { id: 'friend:tea_owner', name: '茶馆老板', times: 0 },
    { id: 'friend:fourth', name: '第四位' },
  ]));
  assert.equal(norm.length, 3, '最多 3 位');
  assert.deepEqual(norm.map((f) => f.id), ['friend:grandma', 'friend:bookstore_owner', 'friend:tea_owner'], '保留 89 的原 id');
  assert.deepEqual(norm.map((f) => f.key), ['grandma', 'bookstore_owner', 'tea_owner']);
  assert.equal(norm[0].role, '邻居');
  assert.equal(norm[0].times, 2);
  assert.equal(norm[0].line, '旧话');
  assert.equal(norm[1].image, '/sharkpig-games/life/art/friend-bookstore_owner.jpg', '缺 image 推导旧友图 URL');
  assert.equal(norm[1].name, '旧书店老板');
  assert.equal(norm[1].times, 1, '坏 times 退回 1');
  assert.equal(norm[2].times, 1);
  const layout = J(W.oldFriendLayout(OLD_FRIENDS));
  assert.equal(layout.length, 3, '传 4 位只显示 3 位');
  assert.deepEqual(layout.map((f) => f.id), ['friend:grandma', 'friend:bookstore_owner', 'friend:tea_owner']);
  const g = W.OLD_FRIEND_GROUP;
  for (const f of layout) {
    assert.ok(f.x >= 0 && f.y >= 0 && f.x + f.w <= 100 && f.y + f.h <= 100, f.id + ' 摆位越界');
    assert.ok(Math.abs(g.x + (f.relLeft / 100) * g.w - f.x) < 1e-6, 'relLeft 与 stage 坐标一致');
    assert.ok(Math.abs(g.y + (f.relTop / 100) * g.h - f.y) < 1e-6, 'relTop 与 stage 坐标一致');
    assert.ok(Math.abs((f.relW / 100) * g.w - f.w) < 1e-6 && Math.abs((f.relH / 100) * g.h - f.h) < 1e-6);
    const rect = { x: f.x, y: f.y, w: f.w, h: f.h };
    for (const h of W.HOTSPOTS.post) assert.equal(rectInter(rect, h), 0, '旧识卡与 ' + h.id + ' 热点重叠');
    assert.equal(rectInter(rect, MACHINE_RECT), 0, '旧识卡压扭蛋机');
    for (const a of W.ANCHORS.post) assert.equal(rectInter(rect, pigHitRect(a)), 0, '旧识卡压 ' + a.id + ' 站的猪命中框');
    assert.ok(f.x + f.w <= 89.2, '旧识卡不压右侧藤蔓前景（x≥90）');
    assert.ok(f.y + f.h < 51, '旧识卡在扭蛋机（y≥51）之上');
    assert.ok(!(f.x < 11 && f.y < 14), '不压左上干花');
    assert.ok(!(f.x < 22.6 && f.y + f.h > 70), '不压左下柜台角');
    assert.ok(!(f.x + f.w > 84 && f.y + f.h > 73), '不压右下叶片');
  }
  const one = J(W.oldFriendLayout([OLD_FRIENDS[0]]));
  assert.equal(one.length, 1);
  assert.deepEqual([one[0].x, one[0].y], [72.6, 26.4]);
});

test('选路 chooseNext：首次去窗边/池塘/柜台；有包裹先看包裹；新明信片去墙边；否则换点换事', () => {
  const r0 = () => 0;
  const r9 = () => 0.999;
  assert.equal(W.chooseNext({ scene: 'room', current: 'rug', first: true, rand: r0 }).id, 'window');
  assert.equal(W.chooseNext({ scene: 'garden', current: 'gate', first: true, rand: r0 }).id, 'pond');
  assert.equal(W.chooseNext({ scene: 'post', current: 'counter', first: true, rand: r0 }).id, 'counter-right');
  assert.equal(W.chooseNext({ scene: 'room', current: 'window', returning: true, flags: { parcelDone: false }, rand: r0 }).id, 'parcel');
  assert.equal(W.chooseNext({ scene: 'room', current: 'window', returning: true, flags: { parcelDone: true }, rand: r0 }).why, 'normal');
  assert.equal(W.chooseNext({ scene: 'room', current: 'window', hasPostcards: true, flags: { wallVisit: false }, rand: r0 }).id, 'wall');
  assert.equal(W.chooseNext({ scene: 'room', current: 'window', hasPostcards: true, newPostcard: true, flags: { wallVisit: true, wallNewSeen: false }, rand: r0 }).id, 'wall');
  assert.equal(W.chooseNext({ scene: 'room', current: 'window', hasPostcards: true, flags: { wallVisit: true, wallNewSeen: false }, rand: r0 }).why, 'normal', '看过且无新卡就不反复去墙边');
  // 已站在包裹/墙边时不再选它，避免原地死循环
  assert.equal(W.chooseNext({ scene: 'room', current: 'parcel', returning: true, flags: { parcelDone: false }, rand: r0 }).id !== 'parcel', true);
  assert.equal(W.chooseNext({ scene: 'room', current: 'wall', hasPostcards: true, flags: { wallVisit: false }, rand: r0 }).id !== 'wall', true);
  // normal 一定换点、动作来自锚点的 acts
  for (const sc of W.SCENES) {
    for (const a of W.ANCHORS[sc]) {
      for (const r of [r0, () => 0.37, () => 0.5, r9]) {
        const pick = W.chooseNext({ scene: sc, current: a.id, rand: r });
        assert.notEqual(pick.id, a.id, sc + ': 不该原地选同一个点');
        const target = W.anchorAt(sc, pick.id);
        assert.ok(target, sc + ' 选了不存在的锚点 ' + pick.id);
        assert.ok((target.acts || []).includes(pick.act), sc + '/' + pick.id + ' 的 act 不在 acts 里：' + pick.act);
      }
    }
  }
  // 特殊锚点也能被 anchorAt 找到
  assert.ok(W.anchorAt('room', 'wall') && W.anchorAt('room', 'parcel'));
  assert.equal(W.anchorAt('garden', 'wall'), null);
  assert.equal(W.startAnchor('room').id, 'rug');
  assert.equal(W.startAnchor('garden').id, 'gate');
  assert.equal(W.startAnchor('post').id, 'counter');
  assert.ok(W.anchorAt('room', 'window').x === 37);
});

test('节奏：每段停留 6–14s；走路 1.5–2.9s；气泡 ≤22 字；内部小字更短', () => {
  assert.equal(W.dwellMs(() => 0), 6000);
  assert.equal(W.dwellMs(() => 1), 14000);
  assert.ok(W.dwellMs(() => 0.5) > 6000 && W.dwellMs(() => 0.5) < 14000);
  assert.ok(W.walkMs({ x: 0, y: 0 }, { x: 0, y: 0 }) >= 1500);
  assert.ok(W.walkMs({ x: 0, y: 0 }, { x: 100, y: 100 }) <= 2900);
  assert.ok(W.walkMs({ x: 37, y: 79 }, { x: 53, y: 84 }) >= 1500);
  for (const sc of W.SCENES) {
    const lines = W.bubbleLines(sc);
    assert.ok(lines.length >= 12, sc + ' 短句池太少');
    for (const line of lines) assert.ok(line.length <= 22, sc + ' 气泡超 22 字：' + line + ' (' + line.length + ')');
    for (const r of [0, 0.25, 0.5, 0.75, 0.999]) assert.ok(lines.includes(W.pickBubble(sc, () => r)));
  }
  for (const [k, arr] of Object.entries(W.INTERNAL_LINES)) {
    for (const line of arr) assert.ok(line.length <= 16, '内部小字太长：' + line);
  }
  for (const [k, line] of Object.entries(W.ACT_LINES)) assert.ok(line.length <= 22, '到站短句超 22 字：' + k + '=' + line);
  for (const act of W.POKE_ACTS) assert.ok(['react', 'hop', 'shy'].includes(act), '摸猪只应触发 react/hop/shy');
  // 短句不含禁用词
  const allText = [...W.BUBBLES, ...Object.values(W.SCENE_BUBBLES).flat(), ...Object.values(W.INTERNAL_LINES).flat(), ...Object.values(W.ACT_LINES)].join('\n');
  for (const word of BANNED) assert.ok(!allText.includes(word), '短句含禁用词：' + word);
});

test('帧索引 frameIndex：cycle / pingpong / 停末帧，尊重 fps', () => {
  const cyc = { frames: [0, 0, 0], fps: 10, loop: 'cycle' };
  assert.equal(W.frameIndex(cyc, 0), 0);
  assert.equal(W.frameIndex(cyc, 100), 1);
  assert.equal(W.frameIndex(cyc, 200), 2);
  assert.equal(W.frameIndex(cyc, 300), 0);
  assert.equal(W.frameIndex(cyc, -50), 0);
  const pp = { frames: [0, 0, 0], fps: 10, loop: 'pingpong' };
  assert.deepEqual([0, 100, 200, 300, 400, 500].map((t) => W.frameIndex(pp, t)), [0, 1, 2, 1, 0, 1]);
  const once = { frames: [0, 0, 0], fps: 10, loop: false };
  assert.equal(W.frameIndex(once, 10000), 2);
  assert.equal(W.frameIndex({ frames: [], fps: 24 }, 100), -1);
  assert.equal(W.frameIndex(null, 100), -1);
});

test('drawPigFrame：按 off 把锚点对到脚底（dx=ax-off.x*s, dy=ay-off.y*s）', () => {
  const calls = [];
  const ctx = { drawImage: (...args) => calls.push(args) };
  const page = { fakePage: true };
  const atlas = {
    fps: 10, loop: 'cycle', pages: { p0: page },
    frames: [{ page: 'p0', rect: [10, 20, 200, 268], off: [100, 270] }, { page: 'p0', rect: [210, 20, 200, 268], off: [100, 270] }],
  };
  const box = { w: 340, h: 300, ax: 170, ay: 280 };
  assert.equal(W.drawPigFrame(ctx, atlas, 0, box, 0.9), true);
  assert.equal(calls.length, 1);
  const a = calls[0];
  assert.equal(a[0], page);
  assert.deepEqual(a.slice(1, 5), [10, 20, 200, 268]);
  assert.ok(Math.abs(a[5] - (170 - 100 * 0.9)) < 1e-9, 'dx 应按 off 对齐锚点');
  assert.ok(Math.abs(a[6] - (280 - 270 * 0.9)) < 1e-9, 'dy 应按 off 对齐锚点');
  assert.ok(Math.abs(a[7] - 200 * 0.9) < 1e-9 && Math.abs(a[8] - 268 * 0.9) < 1e-9);
  assert.equal(W.drawPigFrame(ctx, atlas, 100, box, 0.9), true);
  assert.equal(calls[1][1], 210, '第二帧应换 rect');
  assert.equal(W.drawPigFrame(ctx, { ...atlas, pages: {} }, 0, box, 0.9), false, '缺页不画也不抛');
  assert.equal(W.drawPigFrame(null, atlas, 0, box, 0.9), false);
  assert.equal(W.drawPigFrame(ctx, { frames: [] }, 0, box, 0.9), false);
});

test('actorStyle：340×300 的盒子按脚底锚点换算 left/top（百分比）', () => {
  const s = W.actorStyle(37, 79);
  assert.ok(Math.abs(parseFloat(s.left) - (37 - (170 / 1536) * 100)) < 0.01);
  assert.ok(Math.abs(parseFloat(s.top) - (79 - (280 / 960) * 100)) < 0.01);
  for (const sc of W.SCENES) {
    for (const a of W.ANCHORS[sc]) {
      const st = W.actorStyle(a.x, a.y);
      const l = parseFloat(st.left);
      const t = parseFloat(st.top);
      assert.ok(l >= 0 && l + 22.14 <= 100.1, sc + '/' + a.id + ' 盒子出左/右边界');
      assert.ok(t >= 0 && t + 31.25 <= 100.1, sc + '/' + a.id + ' 盒子出上/下边界');
    }
  }
  assert.ok(Math.abs(W.ACTOR_BOX.ax - 170) < 1e-9 && Math.abs(W.ACTOR_BOX.ay - 280) < 1e-9);
});

test('daypartForHour：真实本地小时 → dawn/day/dusk/night；非法值退回 day', () => {
  assert.equal(W.daypartForHour(5), 'dawn');
  assert.equal(W.daypartForHour(6), 'dawn');
  assert.equal(W.daypartForHour(7), 'day');
  assert.equal(W.daypartForHour(12), 'day');
  assert.equal(W.daypartForHour(16), 'day');
  assert.equal(W.daypartForHour(17), 'dusk');
  assert.equal(W.daypartForHour(18), 'dusk');
  assert.equal(W.daypartForHour(19), 'night');
  assert.equal(W.daypartForHour(23), 'night');
  assert.equal(W.daypartForHour(0), 'night');
  assert.equal(W.daypartForHour(4), 'night');
  assert.equal(W.daypartForHour(NaN), 'day');
  assert.equal(W.daypartForHour('x'), 'day');
  assert.equal(W.daypartForHour(30), 'dawn', '25 → 1 点应为 night（30→6 点 dawn）');
});

test('normalizePostcards：新→旧保序、去重、补齐图片；无图丢；最多保留 8（墙上再截 4）', () => {
  const list = J(W.normalizePostcards([
    { id: 'a', image: '/sharkpig-games/life/art/postcard-hobart.jpg', title: '霍巴特', cityId: 'hobart', seen: false },
    { id: 'a', image: '/x.jpg' }, // 重复 id
    { image: '/travel/photo/kyoto.jpg', cityName: '京都' }, // 无 id → 用 image 作为图片保留，id=pc-2
    { title: '没图' }, // 丢弃
    null, 42, 'str',
    { id: 'h', image: '', cityId: 'hobart', city: '霍巴特' }, // 无图但有 cityId → 拼 /life/art/postcard-<id>.jpg
    { id: 'i', illustration: '/ill.jpg', title: '插画' },
  ]));
  assert.equal(list.length, 4);
  assert.equal(list[0].id, 'a');
  assert.equal(list[0].title, '霍巴特');
  assert.equal(list[0].seen, false);
  assert.equal(list[1].image, '/travel/photo/kyoto.jpg');
  assert.equal(list[2].image, '/sharkpig-games/life/art/postcard-hobart.jpg');
  assert.equal(list[3].image, '/ill.jpg');
  assert.deepEqual(J(W.normalizePostcards(null)), []);
  assert.deepEqual(J(W.normalizePostcards('x')), []);
  assert.equal(W.WALL_MAX, 4);
  // 跨页 fallback：有 cityId 且原图不是城市照 → 返回城市照；本身已是城市照 → ''
  assert.equal(W.postcardFallback({ cityId: 'hobart', image: '/sharkpig-games/life/art/postcard-hobart.jpg' }), '/sharkpig-games/travel/photo/hobart.jpg');
  assert.equal(W.postcardFallback({ cityId: 'hobart', image: '/sharkpig-games/travel/photo/hobart.jpg' }), '');
  assert.equal(W.postcardFallback({ image: '/x.jpg' }), '');
});

test('normalizeCharms：只收 SSR/SR（R/未知不进房间）；SSR 固定序；SR 保序去重；对象带 owned:false 跳过', () => {
  assert.deepEqual(W.SSR_IDS.length, 8);
  assert.deepEqual(W.SR_IDS.length, 16);
  assert.deepEqual(W.R_IDS.length, 16);
  const norm = J(W.normalizeCharms([
    'tea_time', 'cloud', 'moon_cat', 'stamp', 'sticker', 'unknown_x', 'cloud',
    { id: 'cactus', rarity: 'SR', owned: true },
    { id: 'candle', rarity: 'SR', owned: false },
    { id: 'shell_radio', rarity: 'SR', owned: 2 },
    { id: 'salt' },
  ]));
  assert.deepEqual(norm.ssr.map((c) => c.id), ['cloud', 'moon_cat', 'tea_time'], 'SSR 应按固定顺序（cloud…tea_time）');
  assert.deepEqual(norm.sr.map((c) => c.id), ['cactus', 'shell_radio', 'salt']);
  assert.ok(!norm.ssr.concat(norm.sr).some((c) => c.id === 'stamp' || c.id === 'sticker' || c.id === 'unknown_x'), 'R/未知不能进屋');
  assert.deepEqual(J(W.normalizeCharms(null)), { ssr: [], sr: [] });
  assert.deepEqual(J(W.normalizeCharms('cloud')), { ssr: [], sr: [] });
});

test('charmLayout：SSR 8 个固定位；SR 最多 8 个、位不重复、先偏好位；全 24 只不挤爆', () => {
  const all = J(W.SSR_IDS.concat(W.SR_IDS));
  const layout = J(W.charmLayout(all));
  assert.equal(layout.length, 16, '8 SSR + 最多 8 SR');
  assert.equal(layout.filter((c) => c.rarity === 'SSR').length, 8);
  assert.equal(layout.filter((c) => c.rarity === 'SR').length, 8);
  for (const c of layout) {
    assert.ok(c.x > 0 && c.x < 100 && c.y > 0 && c.y < 100, c.id + ' 越界');
    assert.ok(c.w >= 3 && c.w <= 8, c.id + ' 尺寸离谱');
    assert.ok(c.anim && c.anim !== 'none');
  }
  // SSR 固定位：每个 id 的位置就是 SSR_POS 里的值
  for (const c of layout.filter((x) => x.rarity === 'SSR')) {
    const pos = W.SSR_POS[c.id];
    assert.equal(c.x, pos.x);
    assert.equal(c.y, pos.y);
  }
  // SR 落点互不重复
  const sr = layout.filter((c) => c.rarity === 'SR');
  const keys = new Set(sr.map((c) => c.x + ',' + c.y + ',' + c.w));
  assert.equal(keys.size, sr.length, 'SR 摆位不应重叠到同一格');
  for (const c of sr) {
    const slot = W.SR_SLOTS.find((s) => s.x === c.x && s.y === c.y);
    assert.ok(slot, c.id + ' 的落点必须来自 SR_SLOTS（书架/窗台/桌面）');
  }
  // 偏好位：cactus 上窗台（slot 0）；只有一只 SR 时它应去自己的偏好位
  const one = J(W.charmLayout(['cactus']));
  assert.equal(one.length, 1);
  assert.deepEqual([one[0].x, one[0].y], [W.SR_SLOTS[0].x, W.SR_SLOTS[0].y]);
  const two = J(W.charmLayout(['cactus', 'candle']));
  assert.deepEqual([two[1].x, two[1].y], [W.SR_SLOTS[6].x, W.SR_SLOTS[6].y], 'candle 应上桌面左位');
  // 不传/空
  assert.deepEqual(J(W.charmLayout([])), []);
  assert.deepEqual(J(W.charmLayout(['cloud']).map((c) => c.id)), ['cloud']);
  // SSR/SR 的坐标不应压在主热点 label 之上太离谱：所有 charms 的 w 之和是克制的（<= 8×7% + 8×4.5%）
  const area = layout.reduce((n, c) => n + c.w, 0);
  assert.ok(area < 80, 'charms 总面积过大，会挡房间');
});

test('clampClovers：0..3；杂物安全', () => {
  assert.equal(W.clampClovers(0), 0);
  assert.equal(W.clampClovers(1), 1);
  assert.equal(W.clampClovers(3), 3);
  assert.equal(W.clampClovers(9), 3);
  assert.equal(W.clampClovers(-2), 0);
  assert.equal(W.clampClovers('2'), 2);
  assert.equal(W.clampClovers('x'), 0);
  assert.equal(W.clampClovers(null), 0);
  assert.equal(W.clampClovers(2.9), 2);
});

test('v5wUrl：相对文件名走 /life/art；/travel 等绝对路径补 API 前缀；已带前缀或外链不动', () => {
  assert.equal(W.url('room-v5.jpg'), '/sharkpig-games/life/art/room-v5.jpg');
  assert.equal(W.url('/travel/art/yard.jpg'), '/sharkpig-games/travel/art/yard.jpg');
  assert.equal(W.url('/sharkpig-games/life/art/postcard-hobart.jpg'), '/sharkpig-games/life/art/postcard-hobart.jpg');
  assert.equal(W.url('https://example.com/a.jpg'), 'https://example.com/a.jpg');
  assert.equal(W.url(''), '');
  assert.ok(W.ART.room.bg[0].includes('room-v5.jpg') && W.ART.room.bg[1].includes('/travel/art/room.jpg'));
  assert.ok(W.ART.post.bg[0].includes('post-v5.jpg') && W.ART.post.bg[1].includes('/life/art/scene-post.jpg'));
  assert.ok(W.ART.garden.bg[0].includes('yard.jpg'));
  assert.ok(W.ART.room.fg.includes('room-v5-fg.png') && W.ART.post.fg.includes('post-v5-fg.png'));
});

test('氛围配置：三场景各有 ≥3 类粒子/光效；远离位置都在 0–100', () => {
  for (const sc of W.SCENES) {
    const a = W.AMBIENT[sc] || {};
    const kinds = Object.keys(a).filter((k) => Array.isArray(a[k]) && a[k].length);
    assert.ok(kinds.length >= 1, sc + ' 至少一类粒子');
    for (const k of kinds) {
      for (const p of a[k]) {
        assert.ok(p.x >= 0 && p.x <= 100 && p.y >= 0 && p.y <= 100, sc + '/' + k + ' 粒子位置越界');
      }
    }
  }
  assert.ok(Object.keys(W.AMBIENT.room).length >= 2, 'room：尘埃 + 蒸汽 (+光柱)');
  assert.ok(Object.keys(W.AMBIENT.garden).length >= 3, 'garden：落叶 + 涟漪 + 炊烟');
  assert.ok(Object.keys(W.AMBIENT.post).length >= 2, 'post：尘埃 + 纸屑 (+暖灯)');
  assert.ok(W.AMBIENT.garden.leaves.length >= 5 && W.AMBIENT.garden.smoke.length >= 3 && W.AMBIENT.garden.ripples.length >= 2);
  assert.ok(W.AMBIENT.room.dust.length >= 6 && W.AMBIENT.room.steam.length >= 2);
  assert.ok(W.AMBIENT.post.papers.length >= 3);
});

// ───────────────────────────── 假 React 渲染 ─────────────────────────────

function createFakeReact() {
  const instances = new Map();
  let rendering = null;
  function createElement(type, props, ...children) {
    const next = Object.assign({}, props || {});
    if (children.length === 1) next.children = children[0];
    else if (children.length > 1) next.children = children;
    return { __el: true, type, props: next };
  }
  function useState(init) {
    const cur = rendering;
    const i = cur.index++;
    if (!cur.inst.hooks[i]) {
      const slot = { value: typeof init === 'function' ? init() : init };
      slot.set = (u) => { slot.value = typeof u === 'function' ? u(slot.value) : u; };
      cur.inst.hooks[i] = slot;
    }
    return [cur.inst.hooks[i].value, cur.inst.hooks[i].set];
  }
  function useRef(init) {
    const cur = rendering;
    const i = cur.index++;
    if (!cur.inst.hooks[i]) cur.inst.hooks[i] = { current: init };
    return cur.inst.hooks[i];
  }
  function useEffect() { /* 静态渲染不跑副作用（不含 setState 的初始值） */ }
  function useMemo(fn) { return fn(); }
  const React = { Fragment: 'frag', createElement, useState, useRef, useEffect, useMemo };
  function render(el) {
    if (el == null || el === false || el === true) return null;
    if (typeof el === 'string' || typeof el === 'number') return { text: String(el) };
    if (Array.isArray(el)) {
      const out = [];
      for (const child of el) {
        const node = render(child);
        if (node == null) continue;
        if (Array.isArray(node)) out.push(...node); else out.push(node);
      }
      return out;
    }
    if (!el.__el) return null;
    if (el.type === 'frag') return render(el.props.children);
    if (typeof el.type === 'function') {
      const key = el.type.name || 'fn';
      if (!instances.has(key)) instances.set(key, { hooks: [] });
      const prev = rendering;
      rendering = { inst: instances.get(key), index: 0 };
      let out;
      try { out = el.type(el.props); } finally { rendering = prev; }
      return render(out);
    }
    const node = { tag: el.type, props: el.props, children: [] };
    const kids = render(el.props.children);
    if (Array.isArray(kids)) node.children = kids.filter(Boolean);
    else if (kids) node.children = [kids];
    return node;
  }
  return { React, render };
}

function loadStageForRender(props) {
  const fake = createFakeReact();
  const ctx = { React: fake.React, h: fake.React.createElement };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(SRC_88, ctx);
  const tree = fake.render(fake.React.createElement(ctx.WorldStage, props));
  const flat = [];
  const walk = (n) => {
    if (!n) return;
    if (Array.isArray(n)) { n.forEach(walk); return; }
    if (n.tag) { flat.push(n); walk(n.children); }
  };
  walk(tree);
  const all = (pred) => flat.filter(pred);
  const attr = (name, val) => flat.filter((n) => n.props && n.props[name] != null && (val === undefined || n.props[name] === val));
  const one = (name, val) => {
    const hit = attr(name, val);
    assert.equal(hit.length, 1, '期望唯一的 [' + name + '=' + val + ']，实际 ' + hit.length);
    return hit[0];
  };
  const text = (n) => {
    if (!n) return '';
    if (n.text != null) return n.text;
    return (n.children || []).map(text).join('');
  };
  const hots = () => flat.filter((n) => n.props && n.props['data-v5-hot'] != null).map((n) => n.props['data-v5-hot']);
  return { tree, flat, all, attr, one, text, hots, React: fake.React };
}

const ALL_SSR = ['cloud', 'moon_cat', 'crane', 'sun_lamp', 'dew', 'star_snail', 'chime_ray', 'tea_time'];
const SR_OWNED = ['cactus', 'candle', 'music_box', 'compass', 'ink', 'pudding', 'salt', 'star_jar'];
const POSTCARDS = [
  { id: 'return-hobart', image: '/sharkpig-games/life/art/postcard-hobart.jpg', title: '霍巴特', cityId: 'hobart', seen: false },
  { id: 'return-chengdu', image: '/sharkpig-games/life/art/postcard-chengdu.jpg', title: '成都', cityId: 'chengdu', seen: false },
  { id: 'return-kyoto', image: '/sharkpig-games/life/art/postcard-kyoto.jpg', title: '京都', cityId: 'kyoto', seen: false },
  { id: 'return-lisbon', image: '/sharkpig-games/life/art/postcard-lisbon.jpg', title: '里斯本', cityId: 'lisbon', seen: false },
  { id: 'return-tokyo', image: '/sharkpig-games/life/art/postcard-tokyo.jpg', title: '东京', cityId: 'tokyo', seen: false },
];

// V5.3 旧日回忆夹具（当前用户：旧物 key/postcard；旧友为夹具，当前用户还没有旧友卡）
// 89 实际传的 id 是旧卡 id（object:key / friend:grandma）——88 保留原 id 作 data 锚点/回调，另存去前缀 key 推导缺省图
const OLD_OBJECTS = [
  { id: 'object:key', name: '旧钥匙', image: '/sharkpig-games/life/art/object-key.jpg', line: '那把旧钥匙一直留在屋里。' },
  { id: 'object:postcard', name: '旧明信片', image: '/sharkpig-games/life/art/object-postcard.jpg', line: '旧明信片还留着。' },
  { id: 'object:ticket', name: '旧车票', image: '', line: '' },
];
const OLD_FRIENDS = [
  { id: 'friend:grandma', name: '阿婆', role: '巷口邻居', image: '/sharkpig-games/life/art/friend-grandma.jpg', line: '它总记得你。', times: 2 },
  { id: 'friend:bookstore_owner', name: '旧书店老板', role: '旧识', image: '', line: '', times: 1 },
  { id: 'friend:tea_owner', name: '茶馆老板', role: '旧识', image: '/sharkpig-games/life/art/friend-tea_owner.jpg', line: '', times: 3 },
  { id: 'friend:fourth', name: '第四位', role: '', image: '', line: '', times: 1 },
];
const rectInter = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x))
  * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
// 猪站位命中框：与 CSS 同一套（wrapper 22.1354%×31.25%；hit 盒 left/right 26%、top 9%、bottom 3%）
const pigHitRect = (a) => ({ x: a.x - 5.3125, y: a.y - 26.3542, w: 10.625, h: 27.5 });
// 包裹贴图实际占位（x63 中心、底 86.5、宽 8.6、512×512 方图）
const PARCEL_RECT = { x: 58.7, y: 72.7, w: 8.6, h: 13.8 };
// 扭蛋机贴图（x81.6, y51, w14.8, 640×800；高度 = 14.8%*1536*800/640/960 = 29.6%）
const MACHINE_RECT = { x: 81.6, y: 51, w: 14.8, h: 29.6 };

test('渲染 · room 在家+归来+新明信片：热点/墙/包裹/小生灵/根锚点一次看全', () => {
  const r = loadStageForRender({
    scene: 'room', away: false, returning: true, newPostcard: true,
    postcards: POSTCARDS, clovers: 2,
    charms: ALL_SSR.concat(SR_OWNED, ['stamp', 'sticker', 'unknown_x']),
    onHotspot: () => {}, hour: 15,
  });
  const root = r.one('data-v5-world', '1');
  assert.equal(root.props['data-v5-scene'], 'room');
  assert.equal(root.props['data-v5-away'], '0');
  assert.equal(root.props['data-v5-returning'], '1');
  assert.equal(root.props['data-v5-new-postcard'], '1');
  assert.equal(root.props['data-v5-daypart'], 'day');
  assert.equal(root.props['data-v5-pig-action'], 'idle');
  assert.equal(root.props['data-v5-pig-pos'], 'rug');
  assert.equal(root.props['data-v5-clovers'], '2');
  assert.equal(root.props['data-v5-postcards'], '4', '墙上最多 4 张（传 5 张）');
  const hots = r.hots();
  for (const id of ['door', 'window', 'shelf', 'radio', 'desk', 'diary', 'pig', 'parcel', 'postcard']) {
    assert.ok(hots.includes(id), 'room 缺热点 ' + id);
  }
  assert.equal(hots.filter((x) => x === 'postcard').length, 4, '4 张墙卡都是 postcard 热点');
  assert.equal(hots.filter((x) => x === 'pig').length, 1);
  // V5.2 日记本：可见纸本小道具就在 diary 热点 button 里（不是隐形热区）
  const diaryBtn = r.one('data-v5-hot', 'diary');
  assert.equal(diaryBtn.tag, 'button');
  assert.equal(diaryBtn.props['data-v5-diary'], '1');
  assert.ok(diaryBtn.props.className.includes('v5w-diary'));
  assert.equal(diaryBtn.props['aria-label'], '翻翻日记');
  assert.equal(diaryBtn.props['data-v5-hot-label'], '翻翻日记');
  assert.deepEqual(
    [diaryBtn.props.style.left, diaryBtn.props.style.top, diaryBtn.props.style.width, diaryBtn.props.style.height],
    ['42.5%', '56.4%', '7.2%', '10.8%'],
    'diary hotspot 精确坐标/尺寸（床边软垫 x42.5–49.7% × y56.4–67.2%）',
  );
  const bookNode = diaryBtn.children.find((c) => c.props && c.props.className === 'v5w-diary-book');
  assert.ok(bookNode, 'diary 热点里必须有 v5w-diary-book 纸本道具');
  const bookKids = bookNode.children.map((c) => c.props && c.props.className).filter(Boolean);
  assert.deepEqual(bookKids, ['v5w-diary-pages', 'v5w-diary-cover', 'v5w-diary-ribbon', 'v5w-diary-pencil'],
    '纸本 = 纸页 + 封面(书脊/松紧带/月牙) + 书签带 + 小铅笔');
  const coverKids = bookNode.children.find((c) => c.props.className === 'v5w-diary-cover').children.map((c) => c.props.className);
  assert.deepEqual(coverKids, ['v5w-diary-spine', 'v5w-diary-band', 'v5w-diary-mark']);
  assert.ok(diaryBtn.children.some((c) => c.props.className === 'v5w-tip' && c.props.children === '翻翻日记'), 'diary 带 hover/focus 小字');
  assert.equal(r.attr('data-v5-wall-card').length, 4);
  assert.deepEqual(r.attr('data-v5-wall-card').map((n) => n.props['data-v5-wall-card']), ['return-hobart', 'return-chengdu', 'return-kyoto', 'return-lisbon']);
  assert.equal(r.attr('data-v5-wall-new', '1').length, 1, '只有最新一张带新卡微光');
  assert.equal(r.attr('data-v5-wall-new', '1')[0].props['data-v5-wall-card'], 'return-hobart');
  const wallEls = r.attr('data-v5-wall-card');
  assert.ok(wallEls[0].props.className.includes('is-latest') && wallEls[0].props.className.includes('is-new'), '最新一张同时带 is-latest 与 is-new');
  assert.ok(!wallEls[1].props.className.includes('is-latest'), '非最新卡片不带 is-latest');
  assert.equal(r.attr('data-v5-parcel').length, 1);
  assert.equal(r.attr('data-v5-parcel')[0].props['data-v5-hot'], 'parcel');
  assert.equal(r.attr('data-v5-clover').length, 0, 'room 不显示三叶草');
  assert.equal(r.attr('data-v5-clover-bare').length, 0);
  // 小生灵：8 SSR + 8 SR；R(stamp/sticker) 与 unknown 不入屋
  assert.equal(r.attr('data-v5-charm').length, 16);
  const charmIds = r.attr('data-v5-charm').map((n) => n.props['data-v5-charm']);
  assert.deepEqual(charmIds, ALL_SSR.concat(SR_OWNED));
  assert.ok(!charmIds.includes('stamp') && !charmIds.includes('sticker'));
  assert.equal(r.attr('data-v5-charm-rarity', 'SSR').length, 8);
  assert.equal(r.attr('data-v5-charm-rarity', 'SR').length, 8);
  // 背景/前景/远近图层
  assert.equal(r.attr('data-v5-bg', 'room').length, 1);
  assert.ok(r.attr('data-v5-bg', 'room')[0].props.src.includes('/sharkpig-games/life/art/room-v5.jpg'));
  assert.equal(r.attr('data-v5-fg', 'room').length, 1);
  assert.equal(r.attr('data-v5-far').length, 0, '在家时没有远窗');
  // 静止时没有气泡/小字
  assert.equal(r.attr('data-v5-bubble').length, 0);
  assert.equal(r.attr('data-v5-note').length, 0);
  // 所有热点都是 button + aria-label + 隐藏 tooltip（不常显文字）
  for (const n of r.attr('data-v5-hot')) {
    assert.equal(n.tag, 'button', '热点必须是 <button>');
    assert.equal(n.props.type, 'button');
    assert.ok(n.props['aria-label'] && n.props['aria-label'].length > 0, '热点缺 aria-label');
    assert.ok(n.props.className.includes('v5w-hot'));
  }
  // 猪：一个 canvas（真实图集帧）、影、可点按钮；根/猪元素都带 data-v5-pig-*
  const pig = r.one('data-v5-pig', 'room');
  assert.equal(pig.props['data-v5-pig-action'], 'idle');
  assert.equal(pig.props['data-v5-pig-pos'], 'rug');
  assert.equal(pig.children.filter((c) => c.tag === 'canvas').length, 1);
  assert.ok(pig.children.find((c) => c.tag === 'canvas').props.className.includes('v5w-pig-canvas'));
  assert.equal(pig.children.filter((c) => c.tag === 'button' && c.props['data-v5-hot'] === 'pig').length, 1);
  // 悬停小字只在 .v5w-tip 里；工具条不带常显文字节点
  const tips = r.attr('data-v5-tip', undefined).length; // data-v5-tip 不存在，下面用 class 查
  assert.equal(tips, 0);
  const tipNodes = r.all((n) => n.props && typeof n.props.className === 'string' && n.props.className.includes('v5w-tip'));
  assert.equal(tipNodes.length, 6 + 1 + 1 + 4, '每个场景热点（含 diary）+ 猪 + 包裹 + 4 张墙卡都要带 .v5w-tip');
  assert.ok(tipNodes.every((n) => n.props['aria-hidden'] === 'true'), 'tooltip 对读屏隐藏（aria-label 才是可达名）');
});

test('渲染 · away 的 room：没有猪，但窗里有远窗（迷你猪/火车/雨）、明信片墙照旧微光、小生灵还在', () => {
  const r = loadStageForRender({
    scene: 'room', away: true, returning: true, newPostcard: true,
    postcards: POSTCARDS.slice(0, 4), clovers: 3, charms: ALL_SSR, onHotspot: () => {}, hour: 18.8,
  });
  const root = r.one('data-v5-world', '1');
  assert.equal(root.props['data-v5-away'], '1');
  assert.equal(root.props['data-v5-returning'], '0', 'away 时不算 returning（没有包裹）');
  assert.equal(root.props['data-v5-pig-action'], 'none');
  assert.equal(root.props['data-v5-pig-pos'], 'away');
  assert.equal(root.props['data-v5-daypart'], 'dusk');
  const hots = r.hots();
  assert.ok(!hots.includes('pig'), 'away 时没有猪热点');
  assert.ok(!hots.includes('parcel'), 'away 时没有包裹');
  assert.ok(hots.includes('diary'), 'away 时床边的日记本仍在（可以翻日记）');
  assert.equal(hots.filter((x) => x === 'postcard').length, 4);
  assert.equal(r.attr('data-v5-parcel').length, 0);
  const far = r.one('data-v5-far', '1');
  assert.ok(far, 'away 的 room 要有远窗');
  assert.ok(far.children.some((c) => c.tag === 'canvas' && c.props.className.includes('v5w-far-pig')), '远窗里要画迷你猪（同一图集 canvas）');
  assert.ok(far.children.some((c) => (c.props.className || '').includes('v5w-far-train')), '远窗里要有缓行火车');
  assert.ok(far.children.some((c) => (c.props.className || '').includes('v5w-far-rain')), '远窗里要有雨');
  assert.ok(far.children.some((c) => (c.props.className || '').includes('v5w-far-skyline')), '远窗里要有城市剪影');
  assert.equal(r.attr('data-v5-wall-new', '1').length, 1, 'away 时 newPostcard 仍让最新墙卡发光');
  assert.equal(r.attr('data-v5-charm').length, 8, '小生灵还住在屋里');
  // 点击 window/radio 引擎自己接（不回调）
  const seen = [];
  const r2 = loadStageForRender({ scene: 'room', away: true, postcards: POSTCARDS.slice(0, 2), onHotspot: (id) => seen.push(id), hour: 18.8 });
  r2.one('data-v5-hot', 'window').props.onClick();
  r2.one('data-v5-hot', 'radio').props.onClick();
  r2.one('data-v5-hot', 'diary').props.onClick();
  assert.deepEqual(seen, ['diary'], 'away 时 window/radio 不回调；diary 仍回调 onHotspot("diary")');
});

test('渲染 · garden：三叶草按数量、光秃态、小邮筒、池塘/树/门/院门热点；away 无猪', () => {
  for (const n of [1, 2, 3]) {
    const r = loadStageForRender({ scene: 'garden', clovers: n, away: false, onHotspot: () => {}, hour: 15 });
    const root = r.one('data-v5-world', '1');
    assert.equal(root.props['data-v5-scene'], 'garden');
    assert.equal(root.props['data-v5-clovers'], String(n));
    assert.equal(root.props['data-v5-pig-pos'], 'gate');
    const cl = r.attr('data-v5-clover');
    assert.equal(cl.length, n, 'clovers=' + n + ' 应渲染 ' + n + ' 株');
    assert.deepEqual(cl.map((x) => x.props['data-v5-clover']), Array.from({ length: n }, (_, i) => String(i + 1)));
    assert.ok(cl.every((x) => x.props['data-v5-hot'] === 'clover' && x.tag === 'button' && x.props['aria-label'].includes('三叶草')));
    assert.equal(r.attr('data-v5-clover-bare').length, 0);
    assert.equal(r.attr('data-v5-postbox').length, 1);
    assert.equal(r.attr('data-v5-postbox')[0].props['data-v5-hot'], 'postbox');
    const hots = r.hots();
    for (const id of ['tree', 'pond', 'gate', 'door', 'pig', 'postbox', 'clover']) assert.ok(hots.includes(id), 'garden 缺热点 ' + id);
    assert.equal(r.attr('data-v5-wall-card').length, 0, 'garden 没有明信片墙');
    assert.equal(r.attr('data-v5-charm').length, 0, '小生灵只住在屋里');
    assert.equal(r.attr('data-v5-far').length, 0);
  }
  const zero = loadStageForRender({ scene: 'garden', clovers: 0, away: false, onHotspot: () => {}, hour: 15 });
  assert.equal(zero.attr('data-v5-clover').length, 0, 'clovers=0 不应有可采的三叶草');
  assert.equal(zero.attr('data-v5-clover-bare').length, 1, 'clovers=0 要显示光秃的小土包');
  assert.ok(!zero.hots().includes('clover'), 'clovers=0 时没有 clover 热点');
  const away = loadStageForRender({ scene: 'garden', clovers: 3, away: true, onHotspot: () => {}, hour: 15 });
  assert.ok(!away.hots().includes('pig'), 'away 的院子没有猪');
  assert.equal(away.one('data-v5-world', '1').props['data-v5-pig-action'], 'none');
});

test('渲染 · post：柜台边猪 + 扭蛋机贴图按钮（在机器上）+ 门/架/鸽；away 无猪', () => {
  const r = loadStageForRender({ scene: 'post', away: false, onHotspot: () => {}, hour: 15 });
  const root = r.one('data-v5-world', '1');
  assert.equal(root.props['data-v5-scene'], 'post');
  assert.equal(root.props['data-v5-pig-pos'], 'counter');
  const hots = r.hots();
  for (const id of ['door', 'rack', 'pigeon', 'pig', 'machine']) assert.ok(hots.includes(id), 'post 缺热点 ' + id);
  const machine = r.one('data-v5-hot', 'machine');
  assert.equal(machine.tag, 'button');
  assert.equal(machine.props['data-v5-machine'], '1');
  assert.ok(machine.props['aria-label'].includes('扭蛋'), 'machine aria-label 要是扭蛋机');
  assert.ok(machine.props.style.left && parseFloat(machine.props.style.left) > 70, '扭蛋机在右侧');
  const img = machine.children.find((c) => c.tag === 'img');
  assert.ok(img && img.props.src.includes('capsule-machine.png'), '扭蛋机按钮里就是贴图（不是空白热点）');
  assert.equal(r.attr('data-v5-wall-card').length, 0);
  assert.equal(r.attr('data-v5-clover').length, 0);
  assert.equal(r.attr('data-v5-charm').length, 0);
  assert.equal(r.attr('data-v5-far').length, 0, 'post 没有远窗');
  assert.ok(root.props['data-v5-returning'] === '0');
  const away = loadStageForRender({ scene: 'post', away: true, onHotspot: () => {}, hour: 15 });
  assert.ok(!away.hots().includes('pig'), 'away 的邮局没有猪');
  assert.ok(away.hots().includes('machine'), 'away 也能去扭蛋机');
});

test('渲染 · reduced / paused：根节点带标记；reduced 静态帧（无 walk 启动）；paused 加 is-paused', () => {
  const reduced = loadStageForRender({ scene: 'room', reduced: true, postcards: POSTCARDS.slice(0, 2), charms: ['cloud'], onHotspot: () => {}, hour: 15 });
  const rr = reduced.one('data-v5-world', '1');
  assert.equal(rr.props['data-v5-reduced'], '1');
  assert.ok(rr.props.className.includes('v5w-reduced'));
  // reduced 初始仍是静态 idle 帧、起始位（不走动）
  assert.equal(rr.props['data-v5-pig-action'], 'idle');
  assert.equal(rr.props['data-v5-pig-pos'], 'rug');
  assert.equal(rr.props['data-v5-pig-moving'], '0');
  assert.equal(reduced.attr('data-v5-hot', 'pig').length, 1);
  const paused = loadStageForRender({ scene: 'room', paused: true, onHotspot: () => {}, hour: 15 });
  const pr = paused.one('data-v5-world', '1');
  assert.equal(pr.props['data-v5-paused'], '1');
  assert.ok(pr.props.className.includes('is-paused'));
  assert.equal(pr.props['data-v5-reduced'], '0');
});

test('渲染 · 点击回调：parent 热点回调 onHotspot；window/radio/pond/tree/pigeon/pig 不回调；回调异常不拖垮舞台', () => {
  // room
  const got = [];
  const room = loadStageForRender({ scene: 'room', returning: true, postcards: POSTCARDS.slice(0, 3), charms: ['cloud'], onHotspot: (id) => got.push(id), hour: 15 });
  room.one('data-v5-hot', 'door').props.onClick();
  room.one('data-v5-hot', 'desk').props.onClick();
  room.one('data-v5-hot', 'shelf').props.onClick();
  room.one('data-v5-hot', 'diary').props.onClick();
  room.one('data-v5-hot', 'parcel').props.onClick();
  room.attr('data-v5-hot', 'postcard')[0].props.onClick();
  room.one('data-v5-hot', 'window').props.onClick();
  room.one('data-v5-hot', 'radio').props.onClick();
  room.one('data-v5-hot', 'pig').props.onClick({ stopPropagation() {} });
  assert.deepEqual(got, ['door', 'desk', 'shelf', 'diary', 'parcel', 'postcard'], 'room 只应回调这 6 个（按点击顺序；diary 交给 89）');
  // garden
  const got2 = [];
  const garden = loadStageForRender({ scene: 'garden', clovers: 2, onHotspot: (id) => got2.push(id), hour: 15 });
  garden.one('data-v5-hot', 'door').props.onClick();
  garden.one('data-v5-hot', 'gate').props.onClick();
  garden.one('data-v5-hot', 'postbox').props.onClick();
  garden.attr('data-v5-hot', 'clover')[1].props.onClick();
  garden.one('data-v5-hot', 'pond').props.onClick();
  garden.one('data-v5-hot', 'tree').props.onClick();
  garden.one('data-v5-hot', 'pig').props.onClick({ stopPropagation() {} });
  assert.deepEqual(got2, ['door', 'gate', 'postbox', 'clover'], 'garden 只应回调这 4 个');
  // post
  const got3 = [];
  const post = loadStageForRender({ scene: 'post', onHotspot: (id) => got3.push(id), hour: 15 });
  post.one('data-v5-hot', 'door').props.onClick();
  post.one('data-v5-hot', 'rack').props.onClick();
  post.one('data-v5-hot', 'machine').props.onClick();
  post.one('data-v5-hot', 'pigeon').props.onClick();
  post.one('data-v5-hot', 'pig').props.onClick({ stopPropagation() {} });
  assert.deepEqual(got3, ['door', 'rack', 'machine'], 'post 只应回调这 3 个');
  // 回调抛错也不能冒泡出事件处理（不拖垮舞台）
  const boom = loadStageForRender({ scene: 'room', postcards: POSTCARDS.slice(0, 1), onHotspot: () => { throw new Error('boom'); }, hour: 15 });
  assert.doesNotThrow(() => boom.one('data-v5-hot', 'door').props.onClick());
  assert.doesNotThrow(() => boom.attr('data-v5-hot', 'postcard')[0].props.onClick());
});

test('渲染 · 无数据也能活：空 postcards/charms/clovers、缺 onHotspot、异常入参都不崩', () => {
  for (const props of [
    { scene: 'room', onHotspot: () => {}, hour: 15 },
    { scene: 'room', postcards: null, charms: 'bad', clovers: 'bad', away: false, hour: 15 },
    { scene: 'garden', onHotspot: undefined, hour: 15 },
    { scene: 'post', hour: 15 },
    { scene: 'nonsense', onHotspot: () => {}, hour: 15 },
    { onHotspot: () => {} },
  ]) {
    const r = loadStageForRender(props);
    const root = r.one('data-v5-world', '1');
    assert.ok(['room', 'garden', 'post'].includes(root.props['data-v5-scene']), '非法 scene 应落到 room');
    assert.ok(r.attr('data-v5-bg').length === 1 && r.attr('data-v5-fg').length === 1);
  }
  const empty = loadStageForRender({ scene: 'room', postcards: [], charms: [], clovers: 0, returning: false, away: false, onHotspot: () => {}, hour: 15 });
  assert.equal(empty.attr('data-v5-wall-card').length, 0);
  assert.equal(empty.attr('data-v5-hot', 'postcard').length, 0, '没有明信片就没有 postcard 热点');
  assert.equal(empty.attr('data-v5-parcel').length, 0);
  assert.equal(empty.attr('data-v5-charm').length, 0);
  assert.equal(empty.attr('data-v5-wall').length, 0, '空墙不渲染墙面容器');
  // 缺 onHotspot：点击不抛
  assert.doesNotThrow(() => empty.one('data-v5-hot', 'door').props.onClick());
});

test('渲染 · 明信片缺图兜底：img onError 先退城市照，再不行标 is-missing（不出现破图）', () => {
  const r = loadStageForRender({
    scene: 'room', newPostcard: false,
    postcards: [{ id: 'pc-x', image: '/sharkpig-games/life/art/postcard-hobart.jpg', title: '霍巴特', cityId: 'hobart' }],
    onHotspot: () => {}, hour: 15,
  });
  const card = r.one('data-v5-wall-card', 'pc-x');
  assert.equal(card.props['data-fallback-src'], '/sharkpig-games/travel/photo/hobart.jpg');
  const img = card.children.find((c) => c.tag === 'img');
  // 假 img：onError 第一次把 src 换成城市照；第二次给卡片加 is-missing
  const attrs = { src: img.props.src, 'data-fallback-src': card.props['data-fallback-src'] };
  const classes = new Set();
  const host = { getAttribute: (k) => attrs[k] || null, classList: { add: (c) => classes.add(c) } };
  const fakeImg = {
    dataset: {}, style: {},
    getAttribute: (k) => (k === 'src' ? fakeImg.src : null),
    closest: () => host,
  };
  fakeImg.src = img.props.src;
  img.props.onError({ currentTarget: fakeImg });
  assert.equal(fakeImg.src, '/sharkpig-games/travel/photo/hobart.jpg', '第一次 onError 退到城市照');
  img.props.onError({ currentTarget: fakeImg });
  assert.ok(classes.has('is-missing'), '第二次 onError 标记缺图，由 CSS 显示信封兜底');
  // 没有 cityId 的卡片没有 fallback，直接 is-missing
  const r2 = loadStageForRender({ scene: 'room', postcards: [{ id: 'p1', image: '/missing.jpg' }], onHotspot: () => {}, hour: 15 });
  const c2 = r2.one('data-v5-wall-card', 'p1');
  assert.equal(c2.props['data-fallback-src'], '');
  const img2 = c2.children.find((c) => c.tag === 'img');
  const cls2 = new Set();
  const fake2 = { dataset: {}, style: {}, getAttribute: () => '/missing.jpg', closest: () => ({ getAttribute: () => '', classList: { add: (c) => cls2.add(c) } }) };
  img2.props.onError({ currentTarget: fake2 });
  assert.ok(cls2.has('is-missing'));
});

test('渲染 · 小生灵缺图：img.onError 隐藏图片、显示 emoji 兜底；没有 emoji 就整只隐藏（不挡热点）', () => {
  const r = loadStageForRender({ scene: 'room', charms: ['cloud', 'cactus'], onHotspot: () => {}, hour: 15 });
  const cloud = r.one('data-v5-charm', 'cloud');
  assert.equal(cloud.props['data-v5-charm-rarity'], 'SSR');
  assert.equal(cloud.tag, 'span');
  assert.ok((cloud.props.className || '').includes('v5w-charm'));
  const img = cloud.children.find((c) => c.tag === 'img');
  const em = cloud.children.find((c) => c.tag === 'span');
  assert.ok(img.props.src.includes('/sharkpig-games/life/art/charm-cloud.png'));
  assert.equal(em.props.className, 'v5w-charm-emoji');
  assert.ok(em.props.children.length > 0, '应配 emoji 兜底');
  // 模拟 onError：img 隐藏、emoji 显示
  const fakeImg = { style: {}, parentElement: { style: {}, querySelector: () => ({ style: {} }) } };
  assert.doesNotThrow(() => img.props.onError({ currentTarget: fakeImg }));
  assert.equal(fakeImg.style.display, 'none');
  // 未知/无 emoji 的兜底不崩：构造一个只带 emoji 表外的 SSR id 不会出现（名单过滤），直接验证 CSS 默认隐藏 emoji
  assert.ok(SRC_33.includes('.v5w-charm-emoji{display:none'), 'emoji 默认隐藏（图正常时不能显示）');
  // 小生灵整层 pointer-events:none，不能挡热点
  assert.ok(/\.v5w-charm\{[^}]*pointer-events:none/.test(SRC_33), '小生灵不能挡热点点击');
  assert.ok(/\.v5w-particles\{[^}]*pointer-events:none/.test(SRC_33), '粒子层不能挡点击');
  assert.ok(/\.v5w-fg\{[^}]*pointer-events:none/.test(SRC_33), '前景层不能挡点击');
});

test('渲染 · V5.3 旧物进屋（room）：可见 button[data-v5-old-object]、旧明信片钉墙/旧钥匙落地、点击 old-object:<id>、不进热点清单', () => {
  const got = [];
  const r = loadStageForRender({
    scene: 'room', oldObjects: OLD_OBJECTS.slice(0, 2), oldFriends: OLD_FRIENDS,
    onHotspot: (id) => got.push(id), hour: 15,
  });
  const root = r.one('data-v5-world', '1');
  assert.equal(root.props['data-v5-old-objects'], '2', 'room 显示 2 件旧物（当前用户 key/postcard）');
  assert.equal(root.props['data-v5-old-friends'], '0', 'room 不显示旧识');
  const btns = r.attr('data-v5-old-object');
  assert.equal(btns.length, 2);
  assert.deepEqual(btns.map((b) => b.props['data-v5-old-object']), ['object:key', 'object:postcard'], 'data 锚点用 89 传来的原 id');
  assert.deepEqual(btns.map((b) => b.props['data-v5-old-slot']), ['floor', 'wall'], '旧钥匙落地、旧明信片钉墙');
  const key = btns[0];
  const pc = btns[1];
  assert.equal(key.tag, 'button');
  assert.equal(key.props['data-v5-hot'], undefined, '旧物是独立按钮，不能混进 data-v5-hot 热点');
  assert.equal(key.props['aria-label'], '旧物 · 旧钥匙');
  assert.equal(key.props.title, '旧物 · 旧钥匙');
  assert.ok(key.props.className.includes('v5w-oldobj'));
  assert.deepEqual([key.props.style.left, key.props.style.top, key.props.style.width, key.props.style.height],
    ['20%', '88.5%', '6.2%', '9.9%'], '旧钥匙在门口左下地面留白位');
  assert.equal(key.props.style['--v5w-rot'], '5deg');
  assert.deepEqual([pc.props.style.left, pc.props.style.top, pc.props.style.width, pc.props.style.height],
    ['15.2%', '27.2%', '6.8%', '10.8%'], '旧明信片在左墙（门与窗之间）');
  assert.equal(pc.props.style['--v5w-rot'], '-4deg');
  const keyCard = key.children.find((c) => c.props.className === 'v5w-oldobj-card');
  assert.ok(keyCard, '旧物要有可见纸卡（不是隐形热区）');
  assert.equal(keyCard.children.find((c) => c.props.className === 'v5w-oldobj-img').props.src, '/sharkpig-games/life/art/object-key.jpg');
  assert.equal(keyCard.children.find((c) => c.props.className === 'v5w-oldobj-fallback').props.children, '钥');
  assert.ok(keyCard.children.some((c) => c.props.className === 'v5w-oldobj-tape'));
  assert.ok(key.children.some((c) => c.props.className === 'v5w-tip' && c.props.children === '旧物 · 旧钥匙'));
  const pcCard = pc.children.find((c) => c.props.className === 'v5w-oldobj-card');
  assert.equal(pcCard.children.find((c) => c.props.className === 'v5w-oldobj-img').props.src, '/sharkpig-games/life/art/object-postcard.jpg');
  assert.equal(pcCard.children.find((c) => c.props.className === 'v5w-oldobj-fallback').props.children, '明');
  // 热点清单保持原样（旧物不进 data-v5-hot / HOTSPOTS）
  assert.deepEqual(J(r.hots()), ['door', 'window', 'shelf', 'radio', 'desk', 'diary', 'pig']);
  assert.ok(!J(W.HOTSPOTS.room).some((s) => s.id.indexOf('old') === 0), 'V5W_HOTSPOTS 不能新增旧物项');
  // 点击 → onHotspot('old-object:' + id)（id = 89 的原 id → 89 的 old-object: 查找能命中）
  key.props.onClick();
  pc.props.onClick();
  assert.deepEqual(got, ['old-object:object:key', 'old-object:object:postcard']);
  // 第 3 件（缺 image）→ 推导 object-ticket.jpg；最多 3 件
  const three = loadStageForRender({ scene: 'room', oldObjects: OLD_OBJECTS, onHotspot: () => {}, hour: 15 });
  assert.equal(three.attr('data-v5-old-object').length, 3);
  const ticketBtn = three.one('data-v5-old-object', 'object:ticket');
  assert.equal(ticketBtn.props['data-v5-old-slot'], 'floor');
  assert.ok(ticketBtn.children.find((c) => c.props.className === 'v5w-oldobj-card')
    .children.find((c) => c.props.className === 'v5w-oldobj-img').props.src.includes('/life/art/object-ticket.jpg'));
  // away 时旧物仍在屋里（可点）
  const seen = [];
  const away = loadStageForRender({ scene: 'room', away: true, oldObjects: OLD_OBJECTS.slice(0, 2), onHotspot: (id) => seen.push(id), hour: 22.5 });
  assert.equal(away.attr('data-v5-old-object').length, 2);
  away.one('data-v5-old-object', 'object:key').props.onClick();
  assert.deepEqual(seen, ['old-object:object:key']);
  // 无旧物 → 不渲染、根计数 0；其他场景不渲染
  const none = loadStageForRender({ scene: 'room', onHotspot: () => {}, hour: 15 });
  assert.equal(none.attr('data-v5-old-object').length, 0);
  assert.equal(none.all((n) => n.props && typeof n.props.className === 'string' && n.props.className.includes('v5w-oldobj')).length, 0);
  assert.equal(none.one('data-v5-world', '1').props['data-v5-old-objects'], '0');
  for (const sc of ['garden', 'post']) {
    const x = loadStageForRender({ scene: sc, oldObjects: OLD_OBJECTS, onHotspot: () => {}, hour: 15 });
    assert.equal(x.attr('data-v5-old-object').length, 0, sc + ' 不显示旧物');
    assert.equal(x.one('data-v5-world', '1').props['data-v5-old-objects'], '0');
  }
  // 异常入参不崩
  const weird = loadStageForRender({ scene: 'room', oldObjects: 'bad', oldFriends: {}, onHotspot: () => {}, hour: 15 });
  assert.equal(weird.attr('data-v5-old-object').length, 0);
  // 缺图：onError → is-missing → CSS 显示首字纸卡
  const keyImg = keyCard.children.find((c) => c.props.className === 'v5w-oldobj-img');
  const cls = new Set();
  keyImg.props.onError({ currentTarget: { closest: () => ({ classList: { add: (c) => cls.add(c) } }) } });
  assert.ok(cls.has('is-missing'));
  // 回调抛错不拖垮
  const boom = loadStageForRender({ scene: 'room', oldObjects: OLD_OBJECTS.slice(0, 1), onHotspot: () => { throw new Error('boom'); }, hour: 15 });
  assert.doesNotThrow(() => boom.attr('data-v5-old-object')[0].props.onClick());
});

test('渲染 · V5.3 旧识小卡（post）：最多 3 位、data-v5-old-friend、挂绳组、点击 old-friend:<id>、无数据不渲染', () => {
  const got = [];
  const r = loadStageForRender({ scene: 'post', oldFriends: OLD_FRIENDS, oldObjects: OLD_OBJECTS, onHotspot: (id) => got.push(id), hour: 15 });
  const root = r.one('data-v5-world', '1');
  assert.equal(root.props['data-v5-old-friends'], '3', '传 4 位只显示 3 位');
  assert.equal(root.props['data-v5-old-objects'], '0', 'post 不显示旧物');
  const btns = r.attr('data-v5-old-friend');
  assert.equal(btns.length, 3);
  assert.deepEqual(btns.map((b) => b.props['data-v5-old-friend']), ['friend:grandma', 'friend:bookstore_owner', 'friend:tea_owner'], 'data 锚点用 89 传来的原 id');
  assert.deepEqual(btns.map((b) => b.props['data-v5-old-times']), ['2', '1', '3']);
  const first = btns[0];
  assert.equal(first.tag, 'button');
  assert.equal(first.props['aria-label'], '旧识 · 阿婆');
  assert.equal(first.props.title, '旧识 · 阿婆');
  assert.equal(first.props['data-v5-hot'], undefined, '旧识是独立按钮，不是 data-v5-hot 热点');
  assert.ok(first.props.className.includes('v5w-oldfriend'));
  const card = first.children.find((c) => c.props.className === 'v5w-oldfriend-card');
  assert.ok(card, '旧识要有可见旧照片小卡');
  const img = card.children.find((c) => c.props.className === 'v5w-oldfriend-img');
  assert.equal(img.props.src, '/sharkpig-games/life/art/friend-grandma.jpg');
  assert.ok(card.children.some((c) => c.props.className === 'v5w-oldfriend-pin'), '旧照片带图钉');
  assert.equal(card.children.find((c) => c.props.className === 'v5w-oldfriend-fallback').props.children, '阿');
  assert.ok(first.children.some((c) => c.props.className === 'v5w-tip' && c.props.children === '旧识 · 阿婆'));
  // 第 2 位缺 image → 推导 friend-<id>.jpg
  const img1 = btns[1].children.find((c) => c.props.className === 'v5w-oldfriend-card')
    .children.find((c) => c.props.className === 'v5w-oldfriend-img');
  assert.ok(img1.props.src.includes('/life/art/friend-bookstore_owner.jpg'));
  // 挂绳组（右墙；data-v5-old-friends 计数在组上）
  const group = r.all((n) => n.props && n.props.className === 'v5w-oldfriends')[0];
  assert.ok(group, '旧照片要挂在 .v5w-oldfriends 挂绳组里');
  assert.equal(group.props['data-v5-old-friends'], '3');
  assert.deepEqual([group.props.style.left, group.props.style.top, group.props.style.width, group.props.style.height],
    ['71.4%', '22.2%', '18.2%', '18.4%']);
  assert.ok(group.children.some((c) => c.props.className === 'v5w-oldfriends-line'), '挂绳/细线');
  assert.equal(group.children.filter((c) => c.tag === 'button').length, 3);
  // 不在 data-v5-hot 清单里；既有 post 热点不变
  assert.deepEqual(J(r.hots()), ['door', 'rack', 'pigeon', 'pig', 'machine']);
  assert.ok(!J(W.HOTSPOTS.post).some((s) => s.id.indexOf('old') === 0), 'V5W_HOTSPOTS 不能新增旧识项');
  // 点击 → onHotspot('old-friend:' + id)（id = 89 的原 id → 89 的 old-friend: 查找能命中）
  btns[0].props.onClick();
  btns[2].props.onClick();
  assert.deepEqual(got, ['old-friend:friend:grandma', 'old-friend:friend:tea_owner']);
  // away 的邮局仍显示旧识
  const away = loadStageForRender({ scene: 'post', away: true, oldFriends: OLD_FRIENDS.slice(0, 2), onHotspot: () => {}, hour: 15 });
  assert.equal(away.attr('data-v5-old-friend').length, 2);
  // 无数据 → 不渲染旧照片组 / 旧识按钮
  const none = loadStageForRender({ scene: 'post', onHotspot: () => {}, hour: 15 });
  assert.equal(none.attr('data-v5-old-friend').length, 0);
  assert.equal(none.all((n) => n.props && n.props.className === 'v5w-oldfriends').length, 0);
  assert.equal(none.one('data-v5-world', '1').props['data-v5-old-friends'], '0');
  // room 不渲染 oldFriends
  const room = loadStageForRender({ scene: 'room', oldFriends: OLD_FRIENDS, onHotspot: () => {}, hour: 15 });
  assert.equal(room.attr('data-v5-old-friend').length, 0);
  assert.equal(room.one('data-v5-world', '1').props['data-v5-old-friends'], '0');
  // 缺图 fallback：onError → is-missing
  const cls = new Set();
  img.props.onError({ currentTarget: { closest: () => ({ classList: { add: (c) => cls.add(c) } }) } });
  assert.ok(cls.has('is-missing'));
});

test('集成（只读对照）：89 传入的 props 形状与 88 的正常化兼容（charms 为 id 数组；postcards 含 cityName/cityId/seen）', () => {
  assert.ok(SRC_89.includes('charms: roomCharms.map((c) => c.id)'), '89 实际传的是 SSR/SR id 数组');
  assert.ok(SRC_89.includes('postcards: wallPcs.map'), '89 传 postcards 数组');
  assert.ok(SRC_89.includes('paused: !!overlay'), '89 浮层打开时传 paused');
  // 89 没传 hour / reduced：88 的缺省必须安全（hour 未传 → 用真实小时；reduced 未传 → follow media）
  assert.ok(SRC_88.includes('hourOverride != null ? hourOverride : new Date().getHours()'), 'hour 缺省应读本地小时');
  assert.ok(SRC_88.includes("p.reduced === true || (p.reduced !== false && mediaReduced)"), 'reduced 缺省应跟随 matchMedia');
  // 89 处理集合 = 88 的 parent 热点集合
  for (const id of ['door', 'gate', 'postbox', 'desk', 'shelf', 'rack', 'machine', 'parcel', 'clover', 'postcard']) {
    assert.ok(SRC_89.includes("'" + id + "'"), '89 的 onHotspot 应接 ' + id);
  }
});

test('集成（只读对照）：diary 由 88 交给 onHotspot；89 的接线状态只做诊断，不据此判红', (t) => {
  // 88 侧（我负责）：diary 是 room 的 parent 热点，绝不进 INTERNAL_IDS；点它必须回调 onHotspot('diary')
  assert.ok(!W.INTERNAL_IDS.includes('diary'), 'diary 不该进 INTERNAL_IDS（引擎不吞）');
  assert.ok(W.HOTSPOTS.room.some((s) => s.id === 'diary'), '88 的 room 热点表含 diary');
  const parentHot = W.expectedHotspotIds('room', { away: false, returning: false, hasPostcards: false });
  assert.ok(parentHot.includes('diary'), 'diary 属于 room 的常驻 parent 热点');
  assert.ok(W.expectedHotspotIds('garden', { clovers: 3, away: false }).indexOf('diary') < 0, 'garden 没有 diary');
  assert.ok(W.expectedHotspotIds('post', { away: false }).indexOf('diary') < 0, 'post 没有 diary');
  // 89 侧（panel-maker 负责）：onHotspot('diary') → 日记本 overlay。尚未接线时只记诊断，不判红。
  const wired = /hot\s*===\s*['"]diary['"]/.test(SRC_89) || /['"]diary['"]\s*:\s*/.test(SRC_89.slice(SRC_89.indexOf('const onHotspot'), SRC_89.indexOf('const onHotspot') + 3500));
  t.diagnostic('89 diary handler: ' + (wired ? 'wired' : 'pending（panel-maker 负责；88 侧已就绪）'));
  if (wired) {
    assert.ok(SRC_89.includes('DiaryPage') || SRC_89.includes('diary'), '89 接了 diary 后应有日记本 overlay');
  }
});
