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

test('源码守卫：88 用真实 /runtime/atlas 动作图集，不是静态贴图；V7 移动 clip 全在加载表里', () => {
  assert.ok(SRC_88.includes("'/runtime/atlas/atlas.json'") || SRC_88.includes('/runtime/atlas/atlas.json'), '必须从 /runtime/atlas 读 atlas.json');
  assert.ok(SRC_88.includes('runtime/atlas/'), '必须从 /runtime/atlas/ 取页图');
  assert.ok(SRC_88.includes('tgLoadActionAtlas') || SRC_88.includes('v5wOwnLoadActionAtlas'), '可复用 81f loader 或自建 loader');
  const at = SRC_88.indexOf('const V5W_ATLAS_ACTIONS = [');
  assert.ok(at >= 0, '应有 V5W_ATLAS_ACTIONS 加载表');
  const atlasList = SRC_88.slice(at, SRC_88.indexOf('];', at));
  for (const act of ['idle', 'walk', 'react', 'hop', 'shy', 'lookup', 'celebrate', 'work', 'wait']) {
    assert.ok(atlasList.includes("'" + act + "'"), '动作表应包含 ' + act);
  }
  // 系统专属动作（状态/进食整组 + 两段回味）不进加载表：随机池里已经不用它们。
  for (const act of ['sleep', 'eat', 'aftertaste']) {
    assert.ok(!atlasList.includes("'" + act + "'"), '加载表不应再有系统专属动作 ' + act);
  }
  // 4 个移动片段 + 原地转圈都必须能按需加载并播放。
  for (const clip of ['移动-小跑', '移动-摇摆走', '移动-滑行', '移动-蹦跳前进', '转向-原地转一圈']) {
    assert.ok(atlasList.includes("'" + clip + "'"), 'V5W_ATLAS_ACTIONS 缺移动片段 ' + clip);
  }
  assert.ok(SRC_88.includes("V5W_OPTIONAL_ACTIONS.has(name)"), '按需加载的动作须在图集表内');
  assert.ok(SRC_88.includes('loadOne(ai.walk.act)'), '出发时备好到站动作');
  assert.ok(SRC_88.includes('V5W_MOVE_RATE[action]'), 'drawMain 按片段调步频（小跑更快）');
  assert.ok(SRC_88.includes("atlas = (ai.phase === 'walk' && atl.walk) ? atl.walk : atl.idle"), '新片段还没加载时走路先退 walk');
  assert.ok(SRC_88.includes('function WorldStage('), '必须导出 WorldStage React 组件函数');
  assert.ok(!/data:image\/|\.jpg['"]\s*\)\s*;?\s*\/\/\s*猪/.test(SRC_88), '不应用静态图冒充猪');
});

test('源码守卫：V7 远窗无猪——删掉 far canvas / drawFar / farCanvasRef / far-pig；火车/雨/天际线/小灯/邮车仍在', () => {
  for (const bad of ['v5w-far-pig', 'drawFar', 'farCanvasRef', 'V5W_FAR_BOX', 'V5W_FAR_SCALE', 'lastFarSig', 'v5wDrawPigFrame(ctx, atlas, elapsed, V5W_FAR']) {
    assert.ok(!SRC_88.includes(bad), '88 不应再有远窗猪残留：' + bad);
  }
  assert.ok(!SRC_33.includes('v5w-far-pig'), '33 不应再有 .v5w-far-pig 样式');
  for (const cls of ['v5w-far-train', 'v5w-far-rain', 'v5w-far-skyline', 'v5w-far-lamp', 'v5w-far-van', 'v5w-far-ground', 'v5w-far-glow']) {
    assert.ok(SRC_88.includes(cls), '远窗空夜应保留/新增：' + cls);
  }
  assert.ok(SRC_88.includes("'data-v5-far-empty': '1'"), '远窗要标 data-v5-far-empty');
  // 88 里只能有主猪这一个 canvas（远窗不再有 canvas）
  const canvases = SRC_88.match(/h\('canvas'/g) || [];
  assert.equal(canvases.length, 1, '88 只应有主猪一个 canvas，实际 ' + canvases.length);
  assert.ok(SRC_88.includes('ref: pigCanvasRef'), '唯一 canvas 必须是主猪');
  assert.ok(!SRC_88.includes("h('canvas', { key: 'pig', ref: farCanvasRef"), '远窗不能再有 canvas');
});

test('源码守卫：V7 引擎接线——漫游点/移动 clip/burst/绕池路线/recent 防固定顺序 都已接进 rAF 引擎', () => {
  assert.ok(SRC_88.includes("if (pick.id === 'roam')"), '选择结果 id=roam → 走去随机点');
  assert.ok(SRC_88.includes("startWalkTo({ id: 'roam', x: pick.x, y: pick.y }, pick.act || 'idle', 'roam', clock)"), '漫游点走 startWalkTo(roam)');
  assert.ok(SRC_88.includes('const burst = v5wBurstKind(Math.random)'), '每次决定下一站掷 burst');
  assert.ok(SRC_88.includes("burst === 'spin'") && SRC_88.includes('ai.action = V5W_SPIN_CLIP'), 'spin burst → 原地转圈 clip');
  assert.ok(SRC_88.includes('V5W_BURST_CLIPS[burst]') && SRC_88.includes("V5W_BURST_MIN_DIST"), 'trot/hop/slide burst 用真实移动 clip + 最少跑距');
  assert.ok(SRC_88.includes('const route = v5wPlanRoute(scene, from, target)'), '走路前规划路线（花园绕池塘）');
  assert.ok(SRC_88.includes('v5wRoutePos(w.from, w.route || [w.to], e)'), 'rAF 沿折线 route 推进');
  assert.ok(SRC_88.includes('v5wRoamDwellMs(Math.random)'), '漫游/burst 后停 1–5 秒');
  assert.ok(SRC_88.includes('lastWhy: ai.lastWhy') && SRC_88.includes('recent: ai.recent') && SRC_88.includes('currentPos: { x: ai.pos.x, y: ai.pos.y }'),
    'chooseNext 拿到当前坐标 / recent / lastWhy（权重 + 不固定顺序 + 连续 roam）');
  assert.ok(SRC_88.includes("walk.anchor !== 'roam'") && SRC_88.includes('walk.anchor !== \'parcel\''), 'recent 只记锚点，不记 roam/parcel/wall');
  assert.ok(SRC_88.includes("if (ai.anchor === anchorId)") && SRC_88.includes('startWalkTo(target, \'lookup\', \'nudge\', ai.clock)'), 'nudge 仍可把猪叫到热点旁（走后也成立）');
  assert.ok(SRC_88.includes("ai.action = V5W_POKE_ACTS[Math.floor(Math.random() * V5W_POKE_ACTS.length)]"), 'poke 仍走 react/hop/shy');
  assert.ok(SRC_88.includes("ai.phase === 'walk' && atl.walk"), '新 clip 未加载时退 walk（不会不动）');
  assert.ok(SRC_88.includes('V5W_MOVE_RATE[action]'), '按 clip 调步频');
  // V7.1：burst 冷却 + 空地召唤 + 小铺透明命中层
  assert.ok(SRC_88.includes('ai.burstCool') && SRC_88.includes('ai.burstCool = V5W_BURST_COOLDOWN'), 'burst 要隔站冷却');
  assert.ok(SRC_88.includes('const goTo = (raw) =>') && SRC_88.includes('engineRef.current = { poke, nudge, goTo }'), '引擎要有 goTo（空地召唤）');
  assert.ok(SRC_88.includes('const pt = v5wCallPoint(scene, raw)') && SRC_88.includes("startWalkTo({ id: 'roam', x: pt.x, y: pt.y }, 'lookup', 'summon', ai.clock, { clip: '移动-小跑' })"),
    '空地召唤：取点吸附 + 用 移动-小跑 跑过去（why=summon）');
  assert.ok(SRC_88.includes("walk.why === 'roam' || walk.why === 'burst' || walk.why === 'summon'"), 'summon 落点只小停 1–5s');
  assert.ok(SRC_88.includes('const onStageClick = (e) =>') && SRC_88.includes('onClick: onStageClick'), '根节点空白点击走 onStageClick');
  assert.ok(SRC_88.includes("t.closest('[data-v5-hot],button,a,input,select,textarea,[data-v5-pig],[data-v5-shop-hit]')"), '召唤不抢热点/猪/按钮点击');
  assert.ok(SRC_88.includes("'data-v5-shop-hit': '1'") && SRC_88.includes('className: \'v5w-hot v5w-shop-hit\''), '小铺要有独立透明命中层（不占 data-v5-hot）');
  assert.ok(SRC_88.includes("onClick: () => handleHot(s.id)"), 'shop 命中层 click → handleHot(shop)');
  assert.ok(!SRC_88.includes("'data-v5-hot': 'shop-hit'"), '命中层不能挂 data-v5-hot（清单必须唯一）');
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
    'data-v5-far', 'data-v5-far-empty', 'data-v5-bubble', 'data-v5-note', 'data-v5-machine', 'data-v5-postbox', 'data-v5-diary',
    'data-v5-shop',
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
  for (const k of ['v5wDust', 'v5wSteam', 'v5wLeaf', 'v5wSmoke', 'v5wRipple', 'v5wTrain', 'v5wRain', 'v5wFarLamp', 'v5wFarVan',
    'v5wWallGlow', 'v5wCharmFloat', 'v5wParcelGlow', 'v5wDiaryGlow', 'v5wShopGlow', 'v5wSceneIn', 'v5wBubbleIn', 'v5wMusic']) {
    assert.ok(SRC_33.includes('@keyframes ' + k), '缺少动画 ' + k);
  }
  // V7 远窗空夜细节：没熄的小灯（呼吸）+ 邮车（缓行）；reduced 下隐藏动的
  for (const sel of ['.v5w-far-lamp{', '.v5w-far-lamp::before', '.v5w-far-lamp::after', '.v5w-far-van{',
    '.v5w-far-van::before', '.v5w-far-van::after']) {
    assert.ok(SRC_33.includes(sel), '33 缺远窗空夜细节样式：' + sel);
  }
  assert.ok(SRC_33.includes('.v5w-reduced .v5w-far-van') || /\.v5w-reduced[^{]*\.v5w-far-van/.test(SRC_33), 'reduced 下隐藏移动的邮车');
  assert.ok(SRC_33.includes('.v5w-far-train{') && SRC_33.includes('.v5w-far-rain{'), '缓行火车/雨仍保留');
  // V6 三叶草小铺（garden）：纯 CSS 小摊（条纹雨棚/木招牌/木柜台/小罐/草叶/暖灯）+ 夜间提亮 + 暖晕
  for (const sel of ['.v5w-shop{', '.v5w-shop::after', '.v5w-shop-stall{', '.v5w-shop-awning{', '.v5w-shop-awning::after',
    '.v5w-shop-sign{', '.v5w-shop-mark{', '.v5w-shop-counter{', '.v5w-shop-jar{', '.v5w-shop-sprig{', '.v5w-shop-lamp{']) {
    assert.ok(SRC_33.includes(sel), '33 缺三叶草小铺样式：' + sel);
  }
  assert.ok(SRC_33.includes('.v5w[data-v5-daypart="night"] .v5w-shop::after'), '小铺夜间暖晕');
  assert.ok(SRC_33.includes('.v5w[data-v5-daypart="night"] .v5w-shop-awning'), '小铺夜间雨棚提亮');
  assert.ok(SRC_33.includes('.v5w[data-v5-daypart="night"] .v5w-shop-lamp'), '小铺夜间暖灯更亮');
  assert.match(SRC_33, /\.v5w-shop\{[^}]*z-index:8/, '小铺基础 z-index:8');
  // V7：猪会在院子里自由走动常到摊前 → garden 里小铺降到 z4（< 猪 5），猪不被摊子盖头；hover 仍抬 12
  assert.ok(SRC_33.includes('.v5w[data-v5-scene="garden"] .v5w-shop{z-index:4}'), 'garden 里小铺要降到 z4（< 猪 5）');
  assert.ok(SRC_33.includes('.v5w[data-v5-scene="garden"] .v5w-shop:hover'), 'garden 小铺 hover 仍抬回 12');
  assert.ok(SRC_33.includes('.v5w-hot.v5w-shop::before'), '小铺用自己的暖晕，不叠通用高亮块');
  // V7.1：小铺透明命中层 z6 在猪之上（仅点击、无视觉）；视觉摊位仍 z4；hover 经 :has(+ hit) 让摊位抬起
  assert.match(SRC_33, /\.v5w-hot\.v5w-shop-hit\{[^}]*z-index:6/, '小铺透明命中层 z-index:6（> 猪 5）');
  assert.match(SRC_33, /\.v5w-hot\.v5w-shop-hit\{[^}]*pointer-events:auto/, '小铺命中层必须可点');
  assert.match(SRC_33, /\.v5w-hot\.v5w-shop-hit\{[^}]*background:transparent/, '命中层透明无视觉');
  assert.ok(SRC_33.includes('.v5w-hot.v5w-shop-hit::before{display:none}'), '命中层不叠通用高亮块');
  assert.ok(SRC_33.includes('.v5w-shop:has(+ .v5w-shop-hit:hover)'), 'hover 命中层时下方视觉摊位同样抬起');
  assert.ok(!/\.v5w\[data-v5-scene="garden"\] \.v5w-shop\{z-index:8/.test(SRC_33), '不能把 garden 视觉摊位抬回 z8');
  // V7.1：pig 盒 pointer-events:none 但命中按钮必须 auto（真鼠标才点得到猪 → poke）
  assert.match(SRC_33, /\.v5w-pighit\{[^}]*pointer-events:auto/, 'pighit 必须重新开启 pointer-events（父盒是 none）');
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
  assert.ok(SRC_33.includes('.v5w-pig.is-left .v5w-pig-canvas{transform:scaleX(-1)}'), '向左走用 scaleX(-1) 翻面');
  assert.match(SRC_33, /\.v5w-pig-canvas\{[^}]*transition:none/, 'V7：换向直接翻转，不能走 scaleX 过渡（否则会压成纸片猪）');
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
    'drawPigFrame', 'normalizePostcards', 'normalizeCharms', 'charmLayout', 'daypartForHour', 'expectedHotspotIds',
    'ATLAS_ACTIONS', 'HIDDEN_ACTS', 'isHiddenAct', 'randomActs', 'MOVE_CLIPS', 'MOVE_SPEED', 'MOVE_RATE', 'WALKABLE', 'WALK_AVOID', 'WALK_HUBS',
    'ROAM_WEIGHT', 'ROAM_CHAIN_WEIGHT', 'ROAM_MIN_DIST', 'ROAM_ACTS', 'ROAM_DWELL_MIN', 'ROAM_DWELL_MAX',
    'BURST_CHANCE', 'BURST_COOLDOWN', 'BURST_KINDS', 'BURST_CLIPS', 'BURST_MIN_DIST',
    'roamPoint', 'callPoint', 'roamDwellMs', 'moveClip', 'moveMs', 'burstKind', 'planRoute', 'routeLen', 'routePos']) {
    assert.ok(key in W, '缺少导出 ' + key);
  }
  assert.ok(!('FAR_BOX' in W) && !('FAR_SCALE' in W), 'V7 远窗猪退役：FAR_BOX / FAR_SCALE 不再导出');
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
    for (const act of a.acts) assert.ok(W.ATLAS_ACTIONS.includes(act), a.id + ' 的 activity 不在图集动作表: ' + act);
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
  for (const act of ['lookup', 'work', 'celebrate', 'wait', 'hop']) {
    assert.ok(allActs.has(act), '站位活动表应覆盖图集动作 ' + act);
  }
  for (const act of ['sleep', 'eat', 'aftertaste']) {
    assert.ok(!allActs.has(act), '站位活动表不应再有系统专属动作 ' + act);
  }
  // 站位 x 不能压住门/桌等热点主体区域之外的古怪位置（在画面中段的可行走带里）
  for (const a of W.ANCHORS.room) assert.ok(a.x >= 20 && a.x <= 80, a.id + ' 应避开左右两角前景');
  // V7：原 tree 锚点 (13.5,81.5) 在池塘水面里 → 挪到池北草岸 (14,75.4)；所有 garden 锚点都不踩池水/不在避让区
  const pondAvoid = W.WALKABLE.garden.avoid[0];
  for (const a of W.ANCHORS.garden) {
    assert.ok(!(a.x >= pondAvoid.xMin && a.x <= pondAvoid.xMax && a.y >= pondAvoid.yMin && a.y <= pondAvoid.yMax),
      'garden 锚点 ' + a.id + ' 不能落在池塘水域里');
  }
  assert.deepEqual([W.anchorAt('garden', 'tree').x, W.anchorAt('garden', 'tree').y], [14, 75.4], 'tree 锚点在池北草岸');
  assert.ok(W.anchorAt('garden', 'tree').y < pondAvoid.yMin, 'tree 在池塘北岸（水面上方）');
});

test('热点：三场景清单与 internal/parent 分工与 spec 对齐（V5.2 room diary + V6 garden shop）', () => {
  assert.deepEqual(J(W.HOTSPOTS.room.map((s) => s.id)), ['door', 'window', 'shelf', 'radio', 'desk', 'diary']);
  assert.deepEqual(J(W.HOTSPOTS.garden.map((s) => s.id)), ['tree', 'pond', 'shop', 'gate', 'door']);
  assert.deepEqual(J(W.HOTSPOTS.post.map((s) => s.id)), ['door', 'rack', 'pigeon']);
  assert.ok(!W.INTERNAL_IDS.includes('diary'), 'diary 必须交给 89（parent 热点），不能由引擎自吞');
  assert.ok(!W.INTERNAL_IDS.includes('shop'), 'shop 必须交给 89（parent 热点），不能由引擎自吞');
  assert.ok(W.PROP_HOT_IDS === undefined || !Array.isArray(W.PROP_HOT_IDS) || W.PROP_HOT_IDS.includes('diary'), '道具热点表登记 diary');
  assert.equal(W.hotspotById('room', 'diary').internal === true, false, 'diary 不是 internal 热点');
  const shop = W.hotspotById('garden', 'shop');
  assert.ok(shop, 'garden 应有 shop 热点（三叶草小铺）');
  assert.equal(shop.internal === true, false, 'shop 不是 internal 热点（交给 89 开小铺）');
  assert.equal(shop.label, '三叶草小铺');
  assert.equal(shop.tip, '三叶草小铺');
  assert.deepEqual([shop.x, shop.y, shop.w, shop.h], [45, 43.4, 12, 17.6], 'shop 精确坐标/尺寸（院子中央草坪）');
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
    ['clover', 'door', 'gate', 'pig', 'pond', 'postbox', 'shop', 'tree'].sort());
  assert.deepEqual(J(W.expectedHotspotIds('post', { away: false }).sort()), ['door', 'machine', 'pig', 'pigeon', 'rack'].sort());
  assert.deepEqual(J(W.expectedHotspotIds('room', { returning: true, hasPostcards: true, away: true }).sort()),
    ['desk', 'diary', 'door', 'parcel', 'postcard', 'radio', 'shelf', 'window'].sort(), 'away 时不应有 pig（diary 仍在屋里）');
  assert.deepEqual(J(W.expectedHotspotIds('garden', { clovers: 0, away: true }).sort()), ['door', 'gate', 'pond', 'postbox', 'shop', 'tree'].sort());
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

test('V6 三叶草小铺摆位：garden 中央草坪 x45–57% × y43.4–61.0%；不挡树/池塘/院门/屋门/邮筒/三叶草/猪/前景', () => {
  const shop = W.hotspotById('garden', 'shop');
  assert.ok(shop, 'garden 必须有 shop 热点');
  assert.equal(shop.internal === true, false, 'shop 必须是 parent 热点（交给 89 开小铺）');
  assert.deepEqual([shop.x, shop.y, shop.w, shop.h], [45, 43.4, 12, 17.6]);
  assert.equal(shop.label, '三叶草小铺');
  assert.equal(shop.tip, '三叶草小铺');
  const rect = { x: shop.x, y: shop.y, w: shop.w, h: shop.h };
  assert.ok(rect.x >= 0 && rect.y >= 0 && rect.x + rect.w <= 100 && rect.y + rect.h <= 100, 'shop 越界');
  // 同场景其它热点（树/池塘/院门/屋门）零重叠
  for (const h of W.HOTSPOTS.garden) {
    if (h.id === 'shop') continue;
    assert.equal(rectInter(rect, h), 0, 'shop 与 garden 热点 ' + h.id + ' 重叠');
  }
  // 邮筒 / 三叶草 / 猪站位命中框 零重叠（贴图按保守外接框算）
  const gp = W.PROPS.garden;
  const postbox = { x: gp.postbox.x - gp.postbox.w / 2, y: gp.postbox.y - 14, w: gp.postbox.w, h: 14 };
  assert.equal(rectInter(rect, postbox), 0, 'shop 压小邮筒');
  gp.clover.forEach((c, i) => {
    const cr = { x: c.x - c.w / 2, y: c.y - 12, w: c.w, h: 12 };
    assert.equal(rectInter(rect, cr), 0, 'shop 压第 ' + (i + 1) + ' 株三叶草');
    assert.ok(cr.y >= 0 && c.y <= 100, '三叶草桩位仍在院子内');
  });
  for (const a of W.ANCHORS.garden) {
    assert.equal(rectInter(rect, pigHitRect(a)), 0, 'shop 压在 ' + a.id + ' 站的猪命中框上');
    assert.ok(a.x >= 0 && a.x <= 100 && a.y >= 0 && a.y <= 100);
  }
  // 前景/底边安全（garden 前景只有底部渐隐带 y≥86%；shop 底 61 远在其上）
  assert.ok(rect.y + rect.h <= 84, 'shop 不落进底部前景渐隐');
  // 与全部猪站位命中框都有正间距（猪走到哪都不会被小铺灯箱/按钮盖住）
  let minGap = 100;
  for (const a of W.ANCHORS.garden) {
    const hit = pigHitRect(a);
    const gap = Math.max(hit.y - (rect.y + rect.h), rect.y - (hit.y + hit.h), hit.x - (rect.x + rect.w), rect.x - (hit.x + hit.w));
    minGap = Math.min(minGap, gap);
  }
  assert.ok(minGap > 0, 'shop 与全部猪命中框要有正间距（gap=' + minGap + '）');
  // expectedHotspotIds 同步含 shop（有/无三叶草、away 都在）
  assert.deepEqual(J(W.expectedHotspotIds('garden', { clovers: 3, away: false }).sort()),
    ['clover', 'door', 'gate', 'pig', 'pond', 'postbox', 'shop', 'tree'].sort());
  assert.deepEqual(J(W.expectedHotspotIds('garden', { clovers: 0, away: true }).sort()),
    ['door', 'gate', 'pond', 'postbox', 'shop', 'tree'].sort());
  // 旧物旧识整套退役：88 不再导出/渲染任何旧物旧识
  for (const k of ['normalizeOldObjects', 'normalizeOldFriends', 'oldObjectLayout', 'oldFriendLayout', 'OLD_OBJECT_SLOTS', 'OLD_FRIEND_SLOTS']) {
    assert.ok(!(k in W), '88 不应再导出 ' + k);
  }
  assert.ok(!('oldObjects' in W) && !('oldFriends' in W));
});

test('V7 选路 chooseNext：首站/包裹/明信片优先；按权重在锚点与随机漫游间选、不固定顺序、可连续 roam', () => {
  const r0 = () => 0;
  const r1 = () => 0.999;
  // 首站引导不变
  assert.equal(W.chooseNext({ scene: 'room', current: 'rug', first: true, rand: r0 }).id, 'window');
  assert.equal(W.chooseNext({ scene: 'garden', current: 'gate', first: true, rand: r0 }).id, 'pond');
  assert.equal(W.chooseNext({ scene: 'post', current: 'counter', first: true, rand: r0 }).id, 'counter-right');
  // 包裹 / 明信片优先不变（即使 rand 会掷到漫游）
  assert.equal(W.chooseNext({ scene: 'room', current: 'window', returning: true, flags: { parcelDone: false }, rand: r0 }).id, 'parcel');
  assert.equal(W.chooseNext({ scene: 'room', current: 'window', returning: true, flags: { parcelDone: false }, rand: r0 }).why, 'parcel');
  assert.equal(W.chooseNext({ scene: 'room', current: 'window', hasPostcards: true, flags: { wallVisit: false }, rand: r0 }).id, 'wall');
  assert.equal(W.chooseNext({ scene: 'room', current: 'window', hasPostcards: true, newPostcard: true, flags: { wallVisit: true, wallNewSeen: false }, rand: r0 }).id, 'wall');
  // 包裹看过、新卡看过 → 不再反复去包裹/墙；r1 去锚点（normal），r0 去漫游
  assert.equal(W.chooseNext({ scene: 'room', current: 'window', returning: true, flags: { parcelDone: true }, rand: r1 }).why, 'normal');
  const afterWall = W.chooseNext({ scene: 'room', current: 'window', hasPostcards: true, flags: { wallVisit: true, wallNewSeen: false }, rand: r1 });
  assert.equal(afterWall.why, 'normal');
  assert.notEqual(afterWall.id, 'wall', '看过且无新卡就不反复去墙边');
  assert.equal(W.chooseNext({ scene: 'room', current: 'window', hasPostcards: true, flags: { wallVisit: true, wallNewSeen: false }, rand: r0 }).why, 'roam');
  // 已站在包裹/墙边时不再选它，避免原地死循环
  assert.notEqual(W.chooseNext({ scene: 'room', current: 'parcel', returning: true, flags: { parcelDone: false }, rand: r1 }).id, 'parcel');
  assert.notEqual(W.chooseNext({ scene: 'room', current: 'wall', hasPostcards: true, flags: { wallVisit: false }, rand: r1 }).id, 'wall');
  // 漫游：r0 → id 'roam'，落在 walkable 带内 + 不在 avoid 区 + 离当前位置 ≥ ROAM_MIN_DIST + act 在 ROAM_ACTS
  const roam = W.chooseNext({ scene: 'room', current: 'rug', currentPos: { x: 53, y: 84 }, rand: r0 });
  assert.equal(roam.id, 'roam');
  assert.equal(roam.why, 'roam');
  assert.ok(Number.isFinite(roam.x) && Number.isFinite(roam.y));
  const band = W.WALKABLE.room;
  assert.ok(roam.x >= band.xMin && roam.x <= band.xMax && roam.y >= band.yMin && roam.y <= band.yMax, '漫游点在可行走带内');
  assert.equal(roam.face, roam.x < 53 ? 'left' : 'right');
  assert.ok(W.ROAM_ACTS.includes(roam.act));
  assert.ok(Math.hypot(roam.x - 53, roam.y - 84) >= W.ROAM_MIN_DIST - 1e-9, '漫游点不贴脸');
  // 权重 & 连续 roam：0.5 普通时去锚点（0.5 ≥ 0.42）；刚 roam/burst 完 0.5 < 0.62 → 继续 roam
  assert.equal(W.chooseNext({ scene: 'room', current: 'rug', currentPos: { x: 53, y: 84 }, rand: () => 0.5 }).why, 'normal');
  assert.equal(W.chooseNext({ scene: 'room', current: 'rug', currentPos: { x: 53, y: 84 }, lastWhy: 'roam', rand: () => 0.5 }).why, 'roam');
  assert.equal(W.chooseNext({ scene: 'room', current: 'rug', currentPos: { x: 53, y: 84 }, lastWhy: 'burst', rand: () => 0.5 }).why, 'roam');
  assert.ok(W.ROAM_WEIGHT > 0 && W.ROAM_WEIGHT < 0.5 && W.ROAM_CHAIN_WEIGHT > 0.5 && W.ROAM_CHAIN_WEIGHT <= 1, 'ROAM_WEIGHT < 0.5 < ROAM_CHAIN_WEIGHT');
  // 锚点分支：一定换点、动作来自锚点 acts（r=0.5/0.99 都不会掷进 roam）
  for (const sc of W.SCENES) {
    for (const a of W.ANCHORS[sc]) {
      for (const r of [() => 0.5, () => 0.99]) {
        const pick = W.chooseNext({ scene: sc, current: a.id, rand: r });
        assert.equal(pick.why, 'normal', sc + '/' + a.id + ' 应去锚点');
        assert.notEqual(pick.id, a.id, sc + ': 不该原地选同一个点');
        const target = W.anchorAt(sc, pick.id);
        assert.ok(target, sc + ' 选了不存在的锚点 ' + pick.id);
        assert.ok((target.acts || []).includes(pick.act), sc + '/' + pick.id + ' 的 act 不在 acts 里：' + pick.act);
      }
    }
  }
  // recent：刚去过的 2 个点不马上回访（还有别的锚点可选时）
  const avoidRecent = W.chooseNext({ scene: 'room', current: 'rug', recent: ['window', 'desk'], rand: r1 });
  assert.ok(avoidRecent.why === 'normal' && avoidRecent.id !== 'window' && avoidRecent.id !== 'desk' && avoidRecent.id !== 'rug', '刚去过的点不马上回访');
  // 特殊锚点也能被 anchorAt 找到
  assert.ok(W.anchorAt('room', 'wall') && W.anchorAt('room', 'parcel'));
  assert.equal(W.anchorAt('garden', 'wall'), null);
  assert.equal(W.startAnchor('room').id, 'rug');
  assert.equal(W.startAnchor('garden').id, 'gate');
  assert.equal(W.startAnchor('post').id, 'counter');
  assert.ok(W.anchorAt('room', 'window').x === 37);
});

test('V5 随机池同步：状态/进食整组 + 两段回味不进 ATLAS_ACTIONS / ROAM_ACTS / 锚点 acts，空池有兜底', () => {
  const forbidden = new Set([
    'sleep', 'eat', 'aftertaste',
    '状态-好饱-循环', '状态-好饱-进入', '状态-好饱-退出',
    '状态-昏迷-进入', '状态-昏迷-退出',
    '进食-张嘴接食', '进食-狼吞虎咽', '吃什么-舔嘴回味',
  ]);
  // 隐藏规则本身（与 86 的动作菜单共用同一套动作集合）。
  for (const act of forbidden) assert.ok(W.isHiddenAct(act), '应判为系统专属动作：' + act);
  for (const act of ['idle', 'walk', 'lookup', 'work', 'wait', 'hop', 'react', 'shy', 'celebrate', '吃什么-啃玉米', '吃什么-捧肚打嗝']) {
    assert.ok(!W.isHiddenAct(act), '不能误伤非受限动作：' + act);
  }
  // 加载表 / 漫游池 / 所有锚点 acts 都不得混入系统专属动作。
  for (const act of W.ATLAS_ACTIONS) assert.ok(!forbidden.has(act), 'ATLAS_ACTIONS 不能含系统专属动作：' + act);
  assert.ok(W.ROAM_ACTS.length > 0, 'ROAM_ACTS 不能为空（pickFrom 会取到 undefined）');
  for (const act of W.ROAM_ACTS) assert.ok(!forbidden.has(act), 'ROAM_ACTS 不能含系统专属动作：' + act);
  const anchors = [...W.ANCHORS.room, ...W.ANCHORS.garden, ...W.ANCHORS.post, W.ROOM_SPECIAL.wall, W.ROOM_SPECIAL.parcel];
  for (const a of anchors) {
    assert.ok(Array.isArray(a.acts) && a.acts.length > 0, a.id + ' 的 acts 不能为空（random 会越界）');
    for (const act of a.acts) {
      assert.ok(!forbidden.has(act), a.id + ' 的 acts 混入系统专属动作：' + act);
      assert.ok(W.ATLAS_ACTIONS.includes(act), a.id + ' 的 act 不在加载表：' + act);
    }
  }
  // 空池 / 全受限池 → 退到允许的 lookup，永远返回非空数组。
  assert.deepEqual(J(W.randomActs([])), ['lookup']);
  assert.deepEqual(J(W.randomActs(null)), ['lookup']);
  assert.deepEqual(J(W.randomActs(['sleep', 'eat', 'aftertaste'])), ['lookup']);
  assert.deepEqual(J(W.randomActs(['lookup', 'sleep', '状态-好饱-循环'])), ['lookup']);
  // 多 seed 抽样 chooseNext：roam 与锚点分支返回的 act 都不能是系统专属动作。
  for (const sc of W.SCENES) {
    for (let i = 0; i < 90; i += 1) {
      const r = () => ((i * 37 + 11) % 90) / 90;
      const pick = W.chooseNext({ scene: sc, current: W.ANCHORS[sc][0].id, rand: r });
      assert.ok(pick && typeof pick.act === 'string' && pick.act, sc + ' chooseNext 返回了空 act');
      assert.ok(!forbidden.has(pick.act), sc + ' chooseNext 返回了系统专属动作：' + pick.act);
    }
  }
});

test('V7 节奏：锚点停 6–14s、漫游停 1–5s；移动片段按速度折算（小跑明显更快）、按距离选片段、偶发 burst', () => {
  assert.equal(W.dwellMs(() => 0), 6000);
  assert.equal(W.dwellMs(() => 1), 14000);
  assert.ok(W.dwellMs(() => 0.5) > 6000 && W.dwellMs(() => 0.5) < 14000);
  assert.equal(W.roamDwellMs(() => 0), 1000);
  assert.equal(W.roamDwellMs(() => 1), 5000);
  assert.ok(W.roamDwellMs(() => 0.5) > 1000 && W.roamDwellMs(() => 0.5) < 5000);
  assert.equal(W.ROAM_DWELL_MIN, 1000);
  assert.equal(W.ROAM_DWELL_MAX, 5000);
  assert.ok(W.walkMs({ x: 0, y: 0 }, { x: 0, y: 0 }) >= 1500);
  assert.ok(W.walkMs({ x: 0, y: 0 }, { x: 100, y: 100 }) <= 2900);
  assert.ok(W.walkMs({ x: 37, y: 79 }, { x: 53, y: 84 }) >= 1500);
  // 4 个移动片段的映射与速度：小跑最快（并且步频加快）
  assert.deepEqual(J(W.MOVE_CLIPS), ['移动-小跑', '移动-摇摆走', '移动-滑行', '移动-蹦跳前进']);
  assert.ok(W.MOVE_SPEED['移动-小跑'] > W.MOVE_SPEED['移动-滑行'], '小跑比滑行快');
  assert.ok(W.MOVE_SPEED['移动-小跑'] > W.MOVE_SPEED['移动-蹦跳前进'] && W.MOVE_SPEED['移动-蹦跳前进'] > W.MOVE_SPEED['walk']);
  assert.ok(W.MOVE_SPEED['移动-滑行'] > W.MOVE_SPEED['walk'] && W.MOVE_SPEED['walk'] > W.MOVE_SPEED['移动-摇摆走']);
  assert.ok(W.MOVE_RATE['移动-小跑'] > 1, '小跑步频加快（drawMain 用 MOVE_RATE）');
  const a30 = { x: 0, y: 0 };
  const b30 = { x: 30, y: 0 };
  const base = W.walkMs(a30, b30);
  assert.equal(W.moveMs(a30, b30, 'walk'), base, 'walk 片段 = 基础时长');
  assert.ok(W.moveMs(a30, b30, '移动-小跑') <= base * 0.58, '小跑明显更快（duration 缩短到约一半）');
  assert.ok(W.moveMs(a30, b30, '移动-小跑') < W.moveMs(a30, b30, '移动-滑行'));
  assert.ok(W.moveMs(a30, b30, '移动-滑行') < W.moveMs(a30, b30, 'walk'));
  assert.ok(W.moveMs(a30, b30, '移动-摇摆走') > W.walkMs(a30, b30), '摇摆走略慢于 walk（duration 稍长）');
  assert.ok(W.moveMs(a30, b30, '移动-小跑') >= W.MOVE_MIN_MS, '再快也不瞬移');
  // 距离决定片段池：远 → 更容易小跑；很近 → 不会小跑；force 优先
  assert.equal(W.moveClip({ from: a30, to: b30, rand: () => 0 }), '移动-小跑');
  assert.equal(W.moveClip({ from: a30, to: b30, rand: () => 0.999 }), '移动-蹦跳前进');
  assert.equal(W.moveClip({ from: { x: 0, y: 0 }, to: { x: 4, y: 0 }, rand: () => 0 }), 'walk');
  assert.equal(W.moveClip({ from: a30, to: b30, rand: () => 0.3, force: '移动-滑行' }), '移动-滑行');
  const seen = {};
  for (let i = 0; i < 200; i += 1) {
    const r = ((i * 37) % 100) / 100;
    seen[W.moveClip({ from: a30, to: b30, rand: () => r })] = (seen[W.moveClip({ from: a30, to: b30, rand: () => r })] || 0) + 1;
  }
  for (const c of W.MOVE_CLIPS) assert.ok(seen[c], '长距离片段池应覆盖 ' + c);
  // burst 掷骰：V7.1 调到 11% + 2 站冷却（更像慢日子里偶尔撒欢，不赶地铁）；kind 四选一；否则 null
  const seq = (arr) => { let i = 0; return () => arr[Math.min(i++, arr.length - 1)]; };
  assert.equal(W.burstKind(seq([0.05, 0.05])), 'trot');
  assert.equal(W.burstKind(seq([0.05, 0.3])), 'hop');
  assert.equal(W.burstKind(seq([0.05, 0.55])), 'slide');
  assert.equal(W.burstKind(seq([0.05, 0.8])), 'spin');
  assert.equal(W.burstKind(seq([0.11, 0.1])), null, '≥11% 不触发');
  assert.equal(W.burstKind(seq([0.16, 0.1])), null);
  assert.equal(W.burstKind(seq([0.5, 0.1])), null);
  assert.ok(W.BURST_CHANCE >= 0.08 && W.BURST_CHANCE <= 0.12, 'burst 是偶发（10–12%），当前 ' + W.BURST_CHANCE);
  assert.equal(W.BURST_CHANCE, 0.11);
  assert.equal(W.BURST_COOLDOWN, 2, '一次 burst 后至少隔 2 站再掷');
  assert.deepEqual(J(W.BURST_CLIPS), { trot: '移动-小跑', hop: '移动-蹦跳前进', slide: '移动-滑行' });
  assert.equal(W.SPIN_CLIP, '转向-原地转一圈');
  // V7.1 长距小跑占比 42%→36%（保留跑动，但没那么多）；滑行/摇摆/walk 略增
  let longTrot = 0;
  for (let i = 0; i < 1000; i += 1) {
    if (W.moveClip({ from: a30, to: b30, rand: () => (i + 0.5) / 1000 }) === '移动-小跑') longTrot += 1;
  }
  assert.ok(longTrot >= 330 && longTrot <= 390, '长距小跑占比应约 36%（当前 ' + longTrot + '/1000）');
  assert.equal(W.moveClip({ from: a30, to: b30, rand: () => 0.5 }), 'walk', '长距 0.5 落在 walk 段');
  assert.equal(W.moveClip({ from: a30, to: b30, rand: () => 0.8 }), '移动-摇摆走', '长距 0.8 落在摇摆走段');
  assert.equal(W.moveClip({ from: a30, to: b30, rand: () => 0.9 }), '移动-蹦跳前进', '长距 0.9 落在蹦跳段');
  // 短句/气泡不回归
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
  const allText = [...W.BUBBLES, ...Object.values(W.SCENE_BUBBLES).flat(), ...Object.values(W.INTERNAL_LINES).flat(), ...Object.values(W.ACT_LINES)].join('\n');
  for (const word of BANNED) assert.ok(!allText.includes(word), '短句含禁用词：' + word);
});

test('V7 漫游范围：三场景可行走带 + 避让区（不踩池塘水/不站 z8 道具正前）；随机点始终在带内且不贴脸', () => {
  assert.deepEqual([W.WALKABLE.room.xMin, W.WALKABLE.room.xMax, W.WALKABLE.room.yMin, W.WALKABLE.room.yMax], [22, 76, 78, 89], 'room 木地板带约 x22–76/y78–89');
  assert.deepEqual([W.WALKABLE.garden.xMin, W.WALKABLE.garden.xMax, W.WALKABLE.garden.yMin, W.WALKABLE.garden.yMax], [12, 75, 80, 91], 'garden 带约 x12–75/y80–91');
  assert.deepEqual([W.WALKABLE.post.xMin, W.WALKABLE.post.xMax, W.WALKABLE.post.yMin, W.WALKABLE.post.yMax], [24, 72, 84, 91], 'post 带约 x24–72/y84–91');
  const inBand = (sc, p) => { const b = W.WALKABLE[sc]; return p.x >= b.xMin - 1e-9 && p.x <= b.xMax + 1e-9 && p.y >= b.yMin - 1e-9 && p.y <= b.yMax + 1e-9; };
  const inAvoid = (sc, p) => (W.WALKABLE[sc].avoid || []).some((r) => p.x >= r.xMin && p.x <= r.xMax && p.y >= r.yMin && p.y <= r.yMax);
  const lcg = (seed) => { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; };
  for (const sc of W.SCENES) {
    for (const a of W.ANCHORS[sc]) {
      for (let k = 0; k < 40; k += 1) {
        const p = W.roamPoint(sc, { x: a.x, y: a.y }, lcg(k * 977 + 13));
        assert.ok(inBand(sc, p), sc + '/' + a.id + ' 漫游点越界：' + JSON.stringify(p));
        assert.ok(!inAvoid(sc, p), sc + '/' + a.id + ' 漫游点落在避让区（池塘/道具正前）：' + JSON.stringify(p));
        assert.ok(Math.hypot(p.x - a.x, p.y - a.y) >= W.ROAM_MIN_DIST - 0.02, sc + '/' + a.id + ' 漫游点离当前位置太近：' + JSON.stringify(p));
        assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y));
        assert.equal(p.face, p.x < a.x ? 'left' : 'right');
      }
    }
  }
  // 池塘避让：garden 有效 roam 带在池塘右侧（x≥35）；池北岸 tree 锚点不在水域内
  const gp = W.roamPoint('garden', { x: 50, y: 88 }, () => 0);
  assert.ok(gp.x >= 35, 'garden 漫游点不落池塘水域（x≥35）：' + JSON.stringify(gp));
  assert.ok(gp.x <= 75 && gp.y >= 80 && gp.y <= 91);
  assert.ok(W.WALKABLE.garden.avoid.some((r) => r.xMin <= 0 && r.xMax >= 35 && r.yMin <= 80 && r.yMax >= 91), '池塘水域在 garden avoid 里');
  // 所有锚点都不在避让区（room 的 desk 贴着包裹前方但 x 73.5 已在 73.2 外）
  for (const sc of W.SCENES) {
    for (const a of W.ANCHORS[sc]) assert.ok(!inAvoid(sc, a), sc + '/' + a.id + ' 锚点落在避让区');
  }
  // room / post 锚点仍在各自地板带里（room shelf y77 贴近书架，留 1% 余量）
  for (const a of W.ANCHORS.room) assert.ok(a.y >= 76 && a.y <= 89.5 && a.x >= 22 && a.x <= 76, 'room 锚点 ' + a.id + ' 应在木地板带');
  for (const a of W.ANCHORS.post) assert.ok(a.x >= 24 && a.x <= 72 && a.y >= 84 && a.y <= 91, 'post 锚点 ' + a.id + ' 应在柜台前地板带');
  // 避让区本身：parcel 正前、邮筒正前
  const parcel = W.PROPS.room.parcel;
  assert.ok(W.WALKABLE.room.avoid.some((r) => r.xMin < parcel.x && r.xMax > parcel.x && r.yMin > 84 && r.yMax >= 89), 'room 要走避包裹正前方');
  const postbox = W.PROPS.garden.postbox;
  assert.ok(W.WALKABLE.garden.avoid.some((r) => r.xMin < postbox.x && r.xMax > postbox.x && r.yMin >= 88), 'garden 要走避邮筒正前方');
});

test('V7 路线 planRoute / routePos：花园去/回树下绕池塘北岸（不穿水），右岸内部直达；沿折线走完整条路', () => {
  const pond = W.WALK_AVOID.garden[0];
  const seg = (a, b, r) => {
    for (let i = 0; i <= 28; i += 1) {
      const t = i / 28;
      const x = a.x + (b.x - a.x) * t;
      const y = a.y + (b.y - a.y) * t;
      if (x > r.xMin + 0.4 && x < r.xMax - 0.4 && y > r.yMin + 0.4 && y < r.yMax - 0.4) return true;
    }
    return false;
  };
  const tree = W.anchorAt('garden', 'tree');
  const pondA = W.anchorAt('garden', 'pond');
  const gate = W.anchorAt('garden', 'gate');
  for (const [from, to] of [[pondA, tree], [gate, tree], [tree, pondA], [tree, { x: 70, y: 86 }], [{ x: 70, y: 86 }, tree]]) {
    const route = W.planRoute('garden', from, to);
    assert.ok(route.length >= 2, '跨池塘的路线应经 hub 绕行：' + JSON.stringify(from) + '→' + JSON.stringify(to));
    let prev = from;
    for (const p of route) {
      assert.equal(seg(prev, p, pond), false, '绕行段不应穿过池塘水域');
      prev = p;
    }
    assert.deepEqual([route[route.length - 1].x, route[route.length - 1].y], [to.x, to.y], '路线终点 = 目标点');
  }
  // 右岸两点直达；room / post 无绕路
  assert.deepEqual(J(W.planRoute('garden', pondA, gate)), [{ x: 50, y: 88 }]);
  assert.deepEqual(J(W.planRoute('garden', { x: 60, y: 86 }, { x: 70, y: 84 })), [{ x: 70, y: 84 }]);
  assert.deepEqual(J(W.planRoute('room', { x: 37, y: 79 }, { x: 53, y: 84 })), [{ x: 53, y: 84 }]);
  assert.deepEqual(J(W.planRoute('post', { x: 34, y: 89 }, { x: 71, y: 88.5 })), [{ x: 71, y: 88.5 }]);
  // routePos：0=起点，1=终点，中间沿折线；跨池路线更长但采样点全程不进水
  const r = W.planRoute('garden', pondA, tree);
  assert.deepEqual(J(W.routePos(pondA, r, 0)), { x: 39, y: 82 });
  assert.deepEqual(J(W.routePos(pondA, r, 1)), { x: 14, y: 75.4 });
  const total = W.routeLen(pondA, r);
  assert.ok(total > W.dist(pondA, tree), '绕行路线比直线长');
  assert.ok(Math.abs(W.routeLen(pondA, [r[0]]) - W.dist(pondA, r[0])) < 1e-9);
  for (const e of [0.05, 0.1, 0.25, 0.5, 0.75, 0.9, 0.99]) {
    const p = W.routePos(pondA, r, e);
    assert.ok(!seg(pondA, p, pond) || p.x > pond.xMax || p.y < pond.yMin, '沿路采样不穿水：e=' + e + ' ' + JSON.stringify(p));
  }
  const mid = W.routePos(pondA, r, 0.5);
  assert.ok(mid.x >= 14 && mid.x <= 39 && mid.y >= 74 && mid.y <= 82, '中点仍在池北/池右岸之间');
  // 单段路线 / 空 route 也不崩
  assert.deepEqual(J(W.routePos({ x: 0, y: 0 }, [{ x: 10, y: 0 }], 0.5)), { x: 5, y: 0 });
  assert.deepEqual(J(W.routePos({ x: 3, y: 4 }, [], 0.5)), { x: 3, y: 4 });
});

test('V7.1 P2 短句分池：房间专属句只在 room 池（花园/邮局不说「这页写得不错/地毯/信纸/屋里」）；公共池三场景通用', () => {
  const roomOnly = ['这页写得不错。', '书翻到一半，先歇会儿。', '信纸有太阳的味道。', '地毯踩着软软的。', '在屋里转两圈。', '窗外的云好软。'];
  const common = W.BUBBLES;
  assert.ok(common.length >= 6, '公共池不能空');
  for (const line of roomOnly) {
    assert.ok(!common.includes(line), '房间专属句不应留在公共池：' + line);
    assert.ok(W.SCENE_BUBBLES.room.includes(line), '房间专属句应挪进 room 池：' + line);
    assert.ok(W.bubbleLines('room').includes(line), 'room 池应能说到：' + line);
    assert.ok(!W.bubbleLines('garden').includes(line), 'garden 不该说房间专属句：' + line);
    assert.ok(!W.bubbleLines('post').includes(line), 'post 不该说房间专属句：' + line);
  }
  // 公共池只留真正通用词（不带屋里/窗/书/信纸/地毯/铅笔/明信片/院子/池塘/邮票/柜台/鸽子这类地点专属词）
  for (const word of ['屋里', '窗', '书', '信纸', '地毯', '铅笔', '明信片', '院子', '池塘', '邮票', '柜台', '鸽子']) {
    for (const line of common) assert.ok(!line.includes(word), '公共池混入场景专属词「' + word + '」：' + line);
  }
  // 每个场景池都非空、短句长度 ≤22、都含公共句
  for (const sc of W.SCENES) {
    assert.ok(W.SCENE_BUBBLES[sc].length >= 3, sc + ' 场景池太少');
    assert.ok(W.bubbleLines(sc).length >= 12, sc + ' 短句池太少');
    for (const line of W.bubbleLines(sc)) assert.ok(line.length <= 22, sc + ' 气泡超 22 字：' + line);
  }
});

test('V7.1 callPoint 空地召唤取点：夹进 walkable 带 + 推出 avoid 区（取最近合法点）', () => {
  const inBand = (sc, p) => { const b = W.WALKABLE[sc]; return p.x >= b.xMin - 1e-9 && p.x <= b.xMax + 1e-9 && p.y >= b.yMin - 1e-9 && p.y <= b.yMax + 1e-9; };
  const inAvoid = (sc, p) => W.WALKABLE[sc].avoid.some((r) => p.x >= r.xMin && p.x <= r.xMax && p.y >= r.yMin && p.y <= r.yMax);
  // 带内合法点：原样吸附（保留两位小数）
  assert.deepEqual(J(W.callPoint('room', { x: 40, y: 84 })), { x: 40, y: 84 });
  assert.deepEqual(J(W.callPoint('garden', { x: 50, y: 85 })), { x: 50, y: 85 });
  assert.deepEqual(J(W.callPoint('post', { x: 40, y: 88 })), { x: 40, y: 88 });
  // 带外：夹进带内（点墙/桌面 → 最近可行走点）
  assert.deepEqual(J(W.callPoint('room', { x: 40, y: 10 })), { x: 40, y: 78 }, '点墙 → 夹到木地板带顶');
  assert.deepEqual(J(W.callPoint('room', { x: 95, y: 84 })), { x: 76, y: 84 }, '点右侧大叶 → 夹到 x76');
  assert.deepEqual(J(W.callPoint('post', { x: 5, y: 50 })), { x: 24, y: 84 }, 'post 左上 → 夹到带角');
  assert.deepEqual(J(W.callPoint('garden', { x: 80, y: 50 })), { x: 75, y: 80 }, 'garden 右上 → 夹到带角');
  // 点进 avoid：沿边缘推到最近合法点
  assert.deepEqual(J(W.callPoint('garden', { x: 20, y: 84 })), { x: 35.8, y: 84 }, '池塘里 → 推到池右岸');
  assert.deepEqual(J(W.callPoint('garden', { x: 60, y: 90 })), { x: 60, y: 87.4 }, '邮筒正前 → 推到筒后草地');
  assert.deepEqual(J(W.callPoint('room', { x: 60, y: 88 })), { x: 60, y: 85.6 }, '包裹正前 → 推到包裹上方');
  assert.deepEqual(J(W.callPoint('room', { x: 40, y: 86 })), { x: 40, y: 86 }, 'room 左边地板 valid');
  // 大量随机点击：结果永远在带内 + 不在 avoid
  const lcg = (seed) => { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; };
  for (const sc of W.SCENES) {
    for (let i = 0; i < 120; i += 1) {
      const raw = { x: (lcg(i * 31 + 7)() * 2 - 0.5) * 100, y: (lcg(i * 17 + 3)() * 2 - 0.5) * 100 };
      const p = W.callPoint(sc, raw);
      assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y));
      assert.ok(inBand(sc, p), sc + ' callPoint 越界: ' + JSON.stringify(p));
      assert.ok(!inAvoid(sc, p), sc + ' callPoint 落 avoid: ' + JSON.stringify(p));
    }
  }
  // 缺省/坏入参：落到带内合法点，不崩
  for (const bad of [null, {}, { x: 'x', y: NaN }, { x: 1e9, y: -1e9 }]) {
    const p = W.callPoint('garden', bad);
    assert.ok(inBand('garden', p) && !inAvoid('garden', p), '坏入参也要落到合法点：' + JSON.stringify(p));
  }
});

test('渲染 · V7.1 小铺透明命中层：z6 盖猪只接点击（data-v5-shop-hit，不占 data-v5-hot），点三处都 → shop', () => {
  const got = [];
  const r = loadStageForRender({ scene: 'garden', clovers: 3, onHotspot: (id) => got.push(id), hour: 15 });
  assert.equal(r.attr('data-v5-hot', 'shop').length, 1, 'data-v5-hot=shop 仍唯一（命中层不占 hot 清单）');
  assert.equal(r.attr('data-v5-shop-hit').length, 1, '应有唯一的透明 shop 命中层');
  const hit = r.one('data-v5-shop-hit', '1');
  assert.equal(hit.tag, 'button');
  assert.equal(hit.props['data-v5-hot'], undefined, '命中层不能挂 data-v5-hot');
  assert.equal(hit.props['aria-hidden'], 'true');
  assert.equal(hit.props.tabIndex, -1, '命中层不抢 tab 顺序（可见 shop 按钮仍可键盘访问）');
  assert.ok(hit.props.className.includes('v5w-shop-hit'));
  assert.equal(hit.props.title, undefined, '命中层无视觉/无原生 title；小字用 .v5w-tip');
  assert.deepEqual([hit.props.style.left, hit.props.style.top, hit.props.style.width, hit.props.style.height],
    ['45%', '43.4%', '12%', '17.6%'], '命中层覆盖整个小铺热区（雨棚/招牌/柜台）');
  // 无视觉：不含 stall/awning/sign/counter 等任何摊位部件；只有 tooltip
  assert.deepEqual(hit.children.map((c) => c.props.className), ['v5w-tip']);
  assert.equal(hit.children[0].props.children, '三叶草小铺');
  // 紧跟在可见 shop 按钮后（CSS :has(+ .v5w-shop-hit:hover) 才能联动抬起）
  const inner = r.tree.children.find((c) => c.props && c.props.className === 'v5w-inner');
  const shopIdx = inner.children.findIndex((c) => c.props && c.props['data-v5-hot'] === 'shop');
  assert.ok(shopIdx >= 0);
  assert.equal(inner.children[shopIdx + 1], hit, '命中层必须紧邻 shop 按钮之后');
  assert.equal(inner.children.filter((c) => c.props && c.props['data-v5-hot'] === 'shop').length, 1);
  assert.equal(r.hots().filter((x) => x === 'shop').length, 1, 'hots 清单仍只有 1 个 shop');
  // 点命中层 → onHotspot('shop')；点可见 shop 本体也仍可
  hit.props.onClick();
  r.one('data-v5-hot', 'shop').props.onClick();
  assert.deepEqual(got, ['shop', 'shop']);
  // room / post 不渲染命中层
  assert.equal(loadStageForRender({ scene: 'room', onHotspot: () => {}, hour: 15 }).attr('data-v5-shop-hit').length, 0);
  assert.equal(loadStageForRender({ scene: 'post', onHotspot: () => {}, hour: 15 }).attr('data-v5-shop-hit').length, 0);
});

test('渲染 · V7.1 空地召唤：根节点有 onClick；不是热点/按钮/猪的点击才走 goTo；没有引擎时安全不崩', () => {
  const r = loadStageForRender({ scene: 'room', onHotspot: () => {}, hour: 15 });
  const root = r.one('data-v5-world', '1');
  assert.equal(typeof root.props.onClick, 'function', '根节点应挂 onStageClick');
  // 假 React 不跑 effect → engineRef 为空：空白点击也不能崩
  const ev = (target) => ({ target, clientX: 300, clientY: 300, stopPropagation() {} });
  assert.doesNotThrow(() => root.props.onClick(ev({ closest: () => ({}) })));
  assert.doesNotThrow(() => root.props.onClick(ev(null)));
  assert.doesNotThrow(() => root.props.onClick(undefined));
  // 源码已有：不抢热点/猪/按钮；goTo 用 移动-小跑；reduced/paused/away 不响应；点脚边只张望
  assert.ok(SRC_88.includes('if (away || reduced || paused) return;'));
  assert.ok(SRC_88.includes("if (t.closest('[data-v5-hot],button,a,input,select,textarea,[data-v5-pig],[data-v5-shop-hit]')) return;"));
  assert.ok(SRC_88.includes('if (disposed || isAway || reducedNow || pausedRef.current) return false;'));
  assert.ok(SRC_88.includes('eng.goTo({ x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 })'));
  assert.ok(SRC_88.includes('v5wDist(from, pt) < 1.2'), '点脚边不原地瞎跑');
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

test('合成器插值沿原有缓动和绕行折线行走，720px 舞台脚底误差小于半像素', () => {
  for (const scene of W.SCENES) for (const from of W.ANCHORS[scene]) for (const to of W.ANCHORS[scene]) {
    if (from === to) continue;
    const route = W.planRoute(scene, from, to);
    const frames = W.walkKeyframes({ from, route, routeLen: W.routeLen(from, route) }).map(f => {
      const m = /^translate3d\(([^%]+)%,([^%]+)%,0\)$/.exec(f.transform);
      return { t:f.offset, x:Number(m[1])*7.2*340/1536, y:Number(m[2])*4.5*300/960 };
    });
    assert.equal(frames[0].t, 0);
    assert.equal(frames.at(-1).t, 1);
    let j=1;
    for (let i=0; i<=400; i++) {
      const t=i/400;
      while (frames[j].t<t) j++;
      const a=frames[j-1], b=frames[j], s=(t-a.t)/(b.t-a.t);
      const p=W.routePos(from,route,t<.5 ? 2*t*t : 1-2*(1-t)**2);
      const err=Math.hypot(a.x+(b.x-a.x)*s-p.x*7.2, a.y+(b.y-a.y)*s-p.y*4.5);
      assert.ok(err<.5, scene+' '+from.id+' → '+to.id+' @ '+t+' 偏差 '+err);
    }
  }
});

test('水纹只插值变换与透明度，不按帧改尺寸', () => {
  const ripple=SRC_33.split('@keyframes v5wRipple{')[1].split('}}')[0];
  assert.match(ripple,/scale\(/);
  assert.doesNotMatch(ripple,/width|height|left|top/);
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

const rectInter = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x))
  * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
// 猪站位命中框：与 CSS 同一套（wrapper 22.1354%×31.25%；hit 盒 left/right 26%、top 9%、bottom 3%）
const pigHitRect = (a) => ({ x: a.x - 5.3125, y: a.y - 26.3542, w: 10.625, h: 27.5 });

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

test('渲染 · away 的 room：整屏无猪（主猪/远窗猪都不画），远窗是空夜（火车/雨/天际线/小灯/邮车）、明信片墙照旧微光、小生灵还在', () => {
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
  assert.equal(far.props['data-v5-far-empty'], '1', '远窗标 data-v5-far-empty（它不在的空夜）');
  // V7：away 整屏没有任何猪：主猪不渲染，远窗里的图集猪 canvas 也撤了
  assert.equal(r.all((n) => n.tag === 'canvas').length, 0, 'away 时整屏不能有任何 canvas（主猪与远窗猪都不画）');
  assert.equal(r.attr('data-v5-pig').length, 0, 'away 时没有主猪节点（data-v5-pig）');
  assert.equal(far.children.filter((c) => c.tag === 'canvas').length, 0, '远窗里绝不能有 canvas / 猪');
  assert.ok(!far.children.some((c) => /far-pig/.test(c.props.className || '')), '远窗里没有 far-pig');
  assert.ok(far.children.every((c) => c.tag === 'span'), '远窗只由纯 CSS span 组成（无 img/canvas/猪）');
  // 空夜的细节仍在：缓行火车 + 雨 + 天际线 + 没熄的小灯 + 邮车 + 地面/暖光
  for (const cls of ['v5w-far-train', 'v5w-far-rain', 'v5w-far-skyline', 'v5w-far-lamp', 'v5w-far-van', 'v5w-far-ground', 'v5w-far-glow']) {
    assert.ok(far.children.some((c) => (c.props.className || '').includes(cls)), '远窗空夜应有 ' + cls);
  }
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

test('渲染 · V6 三叶草小铺（garden）：真实 button[data-v5-hot="shop"] + 纯 CSS 小摊 + click → onHotspot("shop")', () => {
  const got = [];
  const r = loadStageForRender({ scene: 'garden', clovers: 2, onHotspot: (id) => got.push(id), hour: 15 });
  const root = r.one('data-v5-world', '1');
  assert.equal(root.props['data-v5-scene'], 'garden');
  assert.ok(r.hots().includes('shop'), 'garden data-v5-hot 清单要有 shop');
  const btn = r.one('data-v5-hot', 'shop');
  assert.equal(btn.tag, 'button');
  assert.equal(btn.props['aria-label'], '三叶草小铺');
  assert.equal(btn.props.title, '三叶草小铺');
  assert.equal(btn.props['data-v5-shop'], '1');
  assert.equal(btn.props['data-v5-hot-label'], '三叶草小铺');
  assert.ok(btn.props.className.includes('v5w-shop'));
  assert.deepEqual([btn.props.style.left, btn.props.style.top, btn.props.style.width, btn.props.style.height],
    ['45%', '43.4%', '12%', '17.6%'], 'shop 按钮精确坐标/尺寸');
  // 可见小摊（不是隐形热区）：雨棚/招牌+三叶草标/木柜台/小罐/草叶/暖灯
  for (const cls of ['v5w-shop-stall', 'v5w-shop-awning', 'v5w-shop-lamp', 'v5w-shop-sign', 'v5w-shop-mark',
    'v5w-shop-counter', 'v5w-shop-jar', 'v5w-shop-sprig']) {
    const hits = r.all((n) => n.props && typeof n.props.className === 'string' && n.props.className.split(' ').includes(cls));
    assert.ok(hits.length > 0, '小铺缺少可见部件 ' + cls);
  }
  assert.equal(r.all((n) => n.props && typeof n.props.className === 'string' && n.props.className.split(' ').includes('v5w-shop-jar')).length, 2, '柜台上 2 只小罐');
  assert.equal(r.all((n) => n.props && typeof n.props.className === 'string' && n.props.className.split(' ').includes('v5w-shop-sprig')).length, 2, '柜台上 2 簇三叶草');
  assert.ok(btn.children.some((c) => c.props && c.props.className === 'v5w-tip' && c.props.children === '三叶草小铺'), 'hover/focus 小字「三叶草小铺」');
  assert.equal(btn.children.filter((c) => c.props && c.props['aria-hidden'] === 'true' && c.props.className === 'v5w-shop-stall').length, 1, '小摊视觉对读屏隐藏，aria-label 在按钮上');
  // 点击 → onHotspot('shop')（只回调，由 89 开小铺 overlay）
  btn.props.onClick();
  assert.deepEqual(got, ['shop'], '点击小铺只回调 onHotspot("shop")');
  // 小铺在 garden 常驻：clovers=0 / away / 夜间都在；其它场景不出现
  for (const p of [{ clovers: 0, away: false, hour: 15 }, { clovers: 3, away: true, hour: 22.5 }]) {
    const rr = loadStageForRender(Object.assign({ scene: 'garden', onHotspot: () => {} }, p));
    assert.equal(rr.attr('data-v5-hot', 'shop').length, 1, 'garden 小铺常驻（clovers/away/夜间都在）');
    assert.equal(rr.one('data-v5-hot', 'shop').props['aria-label'], '三叶草小铺');
  }
  const room = loadStageForRender({ scene: 'room', onHotspot: () => {}, hour: 15 });
  assert.equal(room.attr('data-v5-hot', 'shop').length, 0, 'room 没有小铺');
  const post = loadStageForRender({ scene: 'post', onHotspot: () => {}, hour: 15 });
  assert.equal(post.attr('data-v5-hot', 'shop').length, 0, 'post 没有小铺');
});

test('渲染 · V6 旧物/旧识退役：旧 props 传入被忽略（无旧按钮/旧 data/旧文案），原有场景与热点照常', () => {
  const oldObjects = [
    { id: 'object:key', name: '旧钥匙', image: '/sharkpig-games/life/art/object-key.jpg', line: '旧物' },
    { id: 'object:postcard', name: '旧明信片', image: '/sharkpig-games/life/art/object-postcard.jpg', line: '旧物' },
  ];
  const oldFriends = [
    { id: 'friend:grandma', name: '阿婆', role: '旧识', image: '/sharkpig-games/life/art/friend-grandma.jpg', line: '旧识', times: 2 },
  ];
  for (const sc of ['room', 'garden', 'post']) {
    const r = loadStageForRender({
      scene: sc, oldObjects, oldFriends, onHotspot: () => {}, hour: 15,
      postcards: POSTCARDS.slice(0, 2), clovers: 2, charms: ['cloud', 'cactus'],
    });
    assert.equal(r.attr('data-v5-old-object').length, 0, sc + ' 不应渲染旧物按钮');
    assert.equal(r.attr('data-v5-old-friend').length, 0, sc + ' 不应渲染旧识按钮');
    assert.equal(r.attr('data-v5-old-objects').length, 0, sc + ' 不应有旧物 data 计数');
    assert.equal(r.attr('data-v5-old-friends').length, 0, sc + ' 不应有旧识 data 计数');
    assert.equal(r.attr('data-v5-old-slot').length, 0, sc + ' 不应有旧物 slot data');
    assert.equal(r.attr('data-v5-old-times').length, 0, sc + ' 不应有旧识 times data');
    const oldCls = r.all((n) => n.props && typeof n.props.className === 'string' && /v5w-old/.test(n.props.className));
    assert.equal(oldCls.length, 0, sc + ' 不应有旧物旧识 DOM 类');
    const allText = r.flat.map((n) => r.text(n)).join(' ');
    assert.ok(!allText.includes('旧物') && !allText.includes('旧识'), sc + ' 不应出现旧物/旧识文案');
    assert.equal(r.one('data-v5-world', '1').props['data-v5-scene'], sc);
  }
  // 原有 room diary / garden shop / post machine 照常，旧 props 不影响任何正常热点
  const room = loadStageForRender({ scene: 'room', oldObjects, oldFriends, onHotspot: () => {}, hour: 15 });
  assert.ok(room.hots().includes('diary'), '旧 props 传入不影响 room diary');
  assert.ok(!room.hots().some((x) => /old/.test(x)), '旧物旧识不能进 data-v5-hot 清单');
  assert.deepEqual(J(room.hots()), ['door', 'window', 'shelf', 'radio', 'desk', 'diary', 'pig']);
  const garden = loadStageForRender({ scene: 'garden', oldObjects, oldFriends, clovers: 0, onHotspot: () => {}, hour: 15 });
  assert.ok(garden.hots().includes('shop'));
  assert.ok(garden.hots().includes('postbox'));
  const post = loadStageForRender({ scene: 'post', oldObjects, oldFriends, onHotspot: () => {}, hour: 15 });
  assert.deepEqual(J(post.hots()), ['door', 'rack', 'pigeon', 'pig', 'machine']);
  // 无旧 props / 空数组 / 异常入参也不崩
  for (const bad of [undefined, null, [], 'x', { oldObjects: 'bad', oldFriends: 7 }]) {
    assert.doesNotThrow(() => loadStageForRender(Object.assign({ scene: 'room', onHotspot: () => {}, hour: 15 }, bad)));
  }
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
