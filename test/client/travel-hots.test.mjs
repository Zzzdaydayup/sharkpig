import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

/**
 * 旅行面板「热区 / 发光 / 场景」接线回归守卫。
 *
 * 这里守的都是"跑不了纯函数测试"的运行时 props 问题——每一条都对应一次真实事故：
 *  - active 传成 React 元素 → 面板崩 "hotspots.map is not a function"
 *  - tgPaint 引用组件作用域的 activeRef → 每帧 ReferenceError，画布整块不画
 *  - 发光与命中不同源 → 物件发光但点不动
 *  - 多日旅程整趟显示火车 → 玩家以为它一直在路上没到
 */
const root = join(process.cwd(), 'lib', 'client', 'parts');
const read = (f) => readFileSync(join(root, f), 'utf8');

test('旅行面板：active 来自 hotList，而不是 React 元素', () => {
  const src = read('81d-travel-game.js');
  assert.ok(src.includes('active: hotList.map('), 'active 必须由 hotList 派生');
  assert.ok(!src.includes('active: hotspots.map('), 'hotspots 是 React 元素，不能 .map');
});

test('TgStage：active 不是数组时退回不过滤，不抛', () => {
  const src = read('81f-travel-stage.js');
  assert.ok(
    src.includes('activeRef.current = Array.isArray(props.active) ? props.active : null;'),
    'TgStage 必须对 active 做类型防御',
  );
});

test('发光与命中都经过 active 过滤（否则会「发光但点不动」）', () => {
  const src = read('81f-travel-stage.js');
  const at = (name) => src.indexOf('function ' + name + '(');
  const hit = src.slice(at('tgHitTest'), at('tgHitTest') + 1200);
  assert.ok(hit.includes('Array.isArray(active)'), '命中测试要接受 active');
  const glow = src.slice(at('tgDrawGlow'), at('tgDrawGlow') + 1200);
  assert.ok(glow.includes('Array.isArray(active)'), '发光也要接受 active');
  assert.ok(src.includes('tgHitTest(place, p.x, p.y, activeRef.current)'), '命中调用要传 activeRef');
});

test('tgPaint 是模块级函数：不许引用组件里的 activeRef', () => {
  const src = read('81f-travel-stage.js');
  const startPaint = src.indexOf('function tgPaint(');
  const endPaint = src.indexOf('function TgStage(', startPaint);
  const paint = src.slice(startPaint, endPaint > startPaint ? endPaint : startPaint + 4200);
  assert.ok(!paint.includes('activeRef'), 'tgPaint 里引用 activeRef 会每帧抛 ReferenceError（画布整块不画）');
  assert.ok(paint.includes('active'), 'tgPaint 应以参数接收 active');
  assert.ok(src.includes('applesRef.current, activeRef.current)'), '渲染循环要把 activeRef.current 传给 tgPaint');
});

test('猪的命中框独立于发光表：任何场景都点得到它', () => {
  const src = read('81f-travel-stage.js');
  assert.ok(src.includes('function tgPigBox(place)'), '猪要有独立的命中框');
  assert.ok(src.includes('.concat([{ id: \'shark\', ...tgPigBox(place) }])'), '命中表要并入猪的框（它不发光）');
  assert.ok(src.includes("place === 'city' ? TG_CITY_STAND"), '城市场景要用自己的落地点');
});

test('多日旅程分「在路上 / 到了」：到达后换城市场景，信封只在路上', () => {
  const src = read('81d-travel-game.js');
  assert.ok(src.includes("awayPhase === 'staying' ? 'city' : 'train'"), '到达后必须换场景');
  assert.ok(src.includes("if (awayPhase !== 'staying') {"), '到达后不应该再画一枚不存在的信封');
  assert.ok(src.includes("label: trip.due ? '拆开信' : '还在路上'"), '信封标签要区分到点/没到点');
  assert.ok(src.includes("say('它还在路上，信还没到。')"), '没到点点击要给面板内解释');
  assert.ok(src.includes("'📮 拆信'"), '到达后到点要有 HUD 拆信按钮');
  assert.ok(src.includes("('在' + ((trip.city"), '到达后标题要写成"在<城市>"');
});

/* ───────── V5.2：日记归家 —— V5 小屋床边的日记本入口（world-smith 88/33） ───────── */

test('V5.2 日记入口：room 的 diary 热点 + 可见纸本小道具（不是隐形热区），点击交给 onHotspot', () => {
  const src = read('88-world-stage.js');
  assert.ok(src.includes("id: 'diary'"), 'V5W_HOTSPOTS.room 要新增 diary');
  assert.ok(src.includes("label: '翻翻日记'"), 'diary 的 aria-label / tip');
  assert.ok(src.includes('v5wDiaryBody'), '要画可见的纸本道具（不是只有隐形热区）');
  for (const cls of ['v5w-diary', 'v5w-diary-book', 'v5w-diary-pages', 'v5w-diary-cover', 'v5w-diary-spine',
    'v5w-diary-band', 'v5w-diary-mark', 'v5w-diary-ribbon', 'v5w-diary-pencil']) {
    assert.ok(src.includes(cls), '88 缺日记本结构/样式类 ' + cls);
  }
  assert.ok(src.includes("'data-v5-diary'"), '要留 data-v5-diary 锚点');
  assert.ok(src.includes("'data-v5-hot': s.id") && src.includes("'aria-label': s.label"), '沿用真实 button + data-v5-hot + aria-label');
  assert.ok(src.includes('handleHot(s.id)') && src.includes('const handleHot ='), 'click 经 handleHot → fire(id) → onHotspot');
  assert.ok(src.includes('const V5W_INTERNAL_IDS = [\'window\', \'radio\', \'pond\', \'tree\', \'pigeon\'];'), 'diary 不能进内部热点表（交给 89）');
});

test('V5.2 日记本样式：床边纸本与房间纸感一致、夜间可见、不挡猪（z-index 4 < 猪 5）', () => {
  const css = read('33-world-stage-css.js');
  assert.ok(css.includes('.v5w-diary{'), '缺 .v5w-diary 样式');
  assert.ok(/\.v5w-diary\{[^}]*z-index:4/.test(css), '日记本 z-index:4 在猪（z-index:5）之下 → 不挡猪');
  assert.ok(css.includes('.v5w[data-v5-daypart="night"] .v5w-diary::after'), '夜间暖晕要更亮');
  assert.ok(css.includes('.v5w[data-v5-daypart="night"] .v5w-diary-cover'), '夜间书封要提亮（不被夜色压没）');
  assert.ok(css.includes('.v5w-hot.v5w-diary::before'), '日记本用自己的纸本/暖晕，去掉通用高亮块');
  const at = css.indexOf('.v5w-diary-book{');
  assert.ok(at >= 0 && css.slice(at, at + 300).includes('pointer-events:none'), '纸本内部不抢点击（button 本体接）');
  assert.ok(css.includes('.v5w-diary-ribbon{') && css.includes('clip-path'), '书签带是 CSS 画的');
});

/* ───────── V6：旧卡退役（旧物/旧识撤掉）+ garden 三叶草小铺入口（world-smith 88/33） ───────── */

test('V6 三叶草小铺入口：garden 新增 shop 热点（data-v5-hot、aria-label、可见小摊、click → onHotspot("shop")）', () => {
  const src = read('88-world-stage.js');
  assert.ok(src.includes("{ id: 'shop', x: 45, y: 43.4, w: 12, h: 17.6, label: '三叶草小铺', tip: '三叶草小铺' }"),
    'V5W_HOTSPOTS.garden 要登记 shop（x45,y43.4,w12,h17.6）');
  assert.ok(src.includes("const isShop = s.id === 'shop'"), 'shop 走可见道具型热点（同 diary）');
  assert.ok(src.includes('v5wShopBody'), '要画可见小摊（不是只有隐形热区）');
  for (const cls of ['v5w-shop-stall', 'v5w-shop-awning', 'v5w-shop-lamp', 'v5w-shop-sign', 'v5w-shop-mark',
    'v5w-shop-counter', 'v5w-shop-jar', 'v5w-shop-sprig']) {
    assert.ok(src.includes(cls), '88 缺小摊结构类 ' + cls);
  }
  assert.ok(src.includes("'data-v5-shop'") && src.includes('btnProps.title = s.label'), 'shop 留 data-v5-shop 锚点 + title');
  assert.ok(src.includes("'data-v5-hot': s.id") && src.includes("'aria-label': s.label"), '沿用真实 button + data-v5-hot + aria-label');
  assert.ok(src.includes('handleHot(s.id)') && src.includes('const handleHot ='), 'click 经 handleHot → fire(id) → onHotspot');
  assert.ok(src.includes("const V5W_INTERNAL_IDS = ['window', 'radio', 'pond', 'tree', 'pigeon'];"), 'shop 不能进内部热点表（交给 89 开小铺）');
  assert.ok(!src.slice(src.indexOf('const V5W_INTERNAL_IDS = '), src.indexOf('const V5W_PROP_HOT_IDS = ')).includes('shop'), 'shop 不在 internal 表');
  // V5 原有 garden 热点/道具仍在
  for (const s of ["id: 'tree', x: 0.5", "id: 'pond', x: 1", "id: 'gate', x: 37.8", "id: 'door', x: 67.2", 'postbox', 'clover']) {
    assert.ok(src.includes(s), 'garden 原有 ' + s + ' 不能丢');
  }
  // 89 侧接线由 panel-maker 负责：88 只保证回调 id 是 'shop'
  assert.ok(src.includes("onClick: () => handleHot(s.id)"), 'shop button 的 click 走 handleHot(s.id)');
});

test('V6 三叶草小铺样式：纯 CSS 小摊 + 夜间暖灯/暖晕 + z-index 8（不挡猪，选位零重叠）', () => {
  const css = read('33-world-stage-css.js');
  for (const sel of ['.v5w-shop{', '.v5w-shop::after', '.v5w-shop-stall{', '.v5w-shop-awning{', '.v5w-shop-awning::after',
    '.v5w-shop-sign{', '.v5w-shop-mark{', '.v5w-shop-counter{', '.v5w-shop-jar{', '.v5w-shop-sprig{', '.v5w-shop-lamp{']) {
    assert.ok(css.includes(sel), 'CSS 缺 ' + sel);
  }
  assert.ok(css.includes('@keyframes v5wShopGlow'), '小铺暖晕动画');
  assert.ok(/\.v5w-shop\{[^}]*z-index:8/.test(css), '小铺 z-index 8');
  assert.ok(css.includes('.v5w-hot.v5w-shop::before'), '小铺用自己的暖晕，去掉通用高亮块');
  assert.ok(css.includes('.v5w[data-v5-daypart="night"] .v5w-shop::after'), '夜间暖晕');
  assert.ok(css.includes('.v5w[data-v5-daypart="night"] .v5w-shop-awning'), '夜间雨棚提亮');
  assert.ok(css.includes('.v5w[data-v5-daypart="night"] .v5w-shop-sign'), '夜间招牌暖边');
  assert.ok(css.includes('.v5w[data-v5-daypart="night"] .v5w-shop-lamp'), '夜间暖灯更亮');
  assert.ok(css.includes('.v5w-shop-stall{') && css.slice(css.indexOf('.v5w-shop-stall{'), css.indexOf('.v5w-shop-stall{') + 220).includes('pointer-events:none'),
    '小摊内部不抢点击（button 本体接）');
});

test('V6 旧卡退役：88/33 不再有旧物/旧识渲染、props 消费、data 锚点、样式与导出（旧素材仍保留）', () => {
  const src = read('88-world-stage.js');
  const css = read('33-world-stage-css.js');
  for (const bad of ['oldObjects', 'oldFriends', 'old-object', 'old-friend', 'data-v5-old', 'v5w-old', 'v5wOldGlow',
    'v5wOldObject', 'normalizeOldObjects', 'oldObjectLayout', 'oldFriendLayout', 'v5wInitialOf']) {
    assert.ok(!src.includes(bad), '88 不应再有旧物/旧识残留：' + bad);
  }
  for (const bad of ['v5w-oldobj', 'v5w-oldfriend', 'v5w-oldfriends', 'v5wOldGlow', 'v5wOld']) {
    assert.ok(!css.includes(bad), '33 不应再有旧物/旧识样式：' + bad);
  }
  // 旧 assets 保留（退役不删素材）
  for (const f of ['object-key.jpg', 'object-postcard.jpg', 'friend-grandma.jpg']) {
    assert.ok(existsSync(join(process.cwd(), 'assets', 'travel', 'v3', f)), '旧素材应保留：' + f);
  }
  // V5 原有 world 能力没被拆坏：room 明信片墙/包裹/小生灵/日记 仍在 88
  for (const s of ['v5w-wall', 'v5w-parcel', 'v5w-charm', 'v5w-diary', 'v5w-far', 'v5w-pig', 'v5w-clover']) {
    assert.ok(src.includes(s), 'V5 原有能力 ' + s + ' 不能丢');
  }
});
