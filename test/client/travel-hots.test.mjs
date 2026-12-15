import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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

/* ───────── V5.3：旧日旅行 —— 旧物进屋（room）/ 旧识小卡（post），独立按钮不进 V5W_HOTSPOTS ───────── */

test('V5.3 旧日回忆：oldObjects/oldFriends 走独立按钮 + onHotspot 前缀，不混进 HOTSPOTS 清单', () => {
  const src = read('88-world-stage.js');
  assert.ok(src.includes('oldObjects') && src.includes('oldFriends'), 'WorldStage 要接 oldObjects / oldFriends props');
  assert.ok(src.includes("'data-v5-old-object': o.id"), '旧物按钮 data-v5-old-object');
  assert.ok(src.includes("'data-v5-old-friend': o.id"), '旧识按钮 data-v5-old-friend');
  assert.ok(src.includes("'data-v5-old-slot': o.slot"), '旧物带 data-v5-old-slot（wall/floor）');
  assert.ok(src.includes("'data-v5-old-times': String(o.times)"), '旧识带 data-v5-old-times');
  assert.ok(src.includes("fire('old-object:' + o.id)"), '旧物 click → onHotspot("old-object:" + id)');
  assert.ok(src.includes("fire('old-friend:' + o.id)"), '旧识 click → onHotspot("old-friend:" + id)');
  assert.ok(src.includes("'旧物 · ' + o.name") && src.includes("'旧识 · ' + o.name"), 'aria-label/title 用 旧物/旧识 · 名字');
  assert.ok(src.includes("title: '旧物 · ' + o.name"), '旧物 button 带 title');
  assert.ok(src.includes("aria-label': '旧物 · ' + o.name"), '旧物 button 带 aria-label');
  // 关键：不写进 V5W_HOTSPOTS 清单（独立按钮，避免热点碰撞/计数断言被改）
  const hs = src.slice(src.indexOf('const V5W_HOTSPOTS = {'), src.indexOf('const V5W_INTERNAL_IDS'));
  assert.ok(hs.includes("id: 'diary'"), 'V5.2 diary 仍在');
  assert.ok(!hs.includes('old-object') && !hs.includes('old-friend'), 'V5W_HOTSPOTS 不应出现旧物/旧识');
  assert.ok(src.includes("const V5W_INTERNAL_IDS = ['window', 'radio', 'pond', 'tree', 'pigeon'];"), 'INTERNAL_IDS 保持 5 个');
  // 无数据不渲染：归一化返回空 + 条件渲染
  assert.ok(src.includes("if (scene === 'room' && oldObjectList.length)"), 'room 旧物：无数据不渲染');
  assert.ok(src.includes("if (scene === 'post' && oldFriendList.length)"), 'post 旧识：无数据不渲染');
  assert.ok(src.includes('V5W_OLD_MAX = 3'), '最多 3 件/位');
});

test('V5.3 旧日回忆样式：纸卡 + 缺图首字兜底 + 夜间可见 + 不挡（选位在留白区）', () => {
  const css = read('33-world-stage-css.js');
  for (const sel of ['.v5w-oldobj{', '.v5w-oldobj-card{', '.v5w-oldobj-img{', '.v5w-oldobj-fallback{', '.v5w-oldobj-tape{',
    '.v5w-oldfriends{', '.v5w-oldfriends-line{', '.v5w-oldfriend{', '.v5w-oldfriend-card{', '.v5w-oldfriend-img{',
    '.v5w-oldfriend-fallback{', '.v5w-oldfriend-pin{']) {
    assert.ok(css.includes(sel), 'CSS 缺 ' + sel);
  }
  assert.ok(css.includes('.v5w-oldobj.is-missing .v5w-oldobj-fallback{display:flex}'), '旧物缺图显示首字纸卡');
  assert.ok(css.includes('.v5w-oldfriend.is-missing .v5w-oldfriend-fallback{display:flex}'), '旧识缺图显示首字纸卡');
  assert.ok(css.includes('.v5w[data-v5-daypart="night"] .v5w-oldobj-card'), '旧物夜间可见（纸卡+暖边）');
  assert.ok(css.includes('.v5w[data-v5-daypart="night"] .v5w-oldfriend-card'), '旧识夜间可见（照片+暖边）');
  assert.ok(css.includes('@keyframes v5wOldGlow'), '旧物/旧识暖晕动画');
  assert.ok(/\.v5w-oldobj\{[^}]*z-index:8/.test(css), '旧物 z-index 8（纸卡浮在场景上）');
  assert.ok(/\.v5w-oldfriends\{[^}]*pointer-events:none/.test(css), '挂绳组不挡点击，只有照片按钮可点');
  assert.ok(/\.v5w-oldfriend\{[^}]*pointer-events:auto/.test(css), '旧照片按钮可点');
});

