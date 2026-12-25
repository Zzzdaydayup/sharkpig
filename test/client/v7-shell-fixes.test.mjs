/**
 * V7 壳层修复测试（无 DOM）：
 *   1) 出门木牌可拖动：夹取纯函数/位置存储键/拖动事件源码契约；
 *   2) 进入旅行世界时，页面上的运行时桌宠隐藏（html[data-spg-travel-open] + root 属性）；
 *   3) 桌面浮窗里的出门木牌也可拖动（assets/desktop/desktop.js 源码契约）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ROOT = new URL('../../', import.meta.url);
const read = (p) => readFileSync(new URL(p, ROOT), 'utf8');
const MOUNT = read('lib/client/parts/86-runtime-mount.js');
const PANELS = read('lib/client/parts/50-panels-core.js');
const SHELL_CSS = read('lib/client/parts/36-v7-shell.js');
const DESKTOP = read('assets/desktop/desktop.js');

const sandbox = { console };
sandbox.globalThis = sandbox;
vm.runInNewContext(MOUNT, sandbox, { filename: '86-runtime-mount.js' });
const M = sandbox.SPG_RUNTIME_MOUNT;

test('V7 木牌拖动纯函数：整块木牌（含头像）始终夹在视口内', () => {
  assert.equal(typeof M.signClamp, 'function', 'signClamp 必须导出给测试');
  // 正常位置原样保留
  const mid = M.signClamp(400, 500, 1, 800, 600);
  assert.equal(mid.x, 400);
  assert.equal(mid.y, 500);
  // 左上角：底边中点至少 164+6 高（120 板身 + 44 头像），左/右边至少 92+6
  const tl = M.signClamp(-999, -999, 1, 800, 600);
  assert.equal(Math.round(tl.x), 98);
  assert.equal(Math.round(tl.y), 170);
  // 右下角：留 6px 边距
  const br = M.signClamp(9999, 9999, 1, 800, 600);
  assert.equal(Math.round(br.x), 800 - 98);
  assert.equal(Math.round(br.y), 594);
  // 缩放 2×：整体 368×328，左上角不能出屏
  const big = M.signClamp(-999, -999, 2, 900, 800);
  assert.equal(Math.round(big.x), 190);
  assert.equal(Math.round(big.y), 334);
  // 极小视口：夹取不返回 NaN/负值（返回最小值，由 CSS 溢出兜底）
  const tiny = M.signClamp(0, 0, 1, 100, 100);
  assert.ok(Number.isFinite(tiny.x) && Number.isFinite(tiny.y));
  assert.ok(tiny.x >= 98 && tiny.y >= 170);
  // 位置持久化键
  assert.equal(M.signStorageKey, 'sharkpig-games:away-sign-pos-v1');
});

test('V7 木牌拖动源码契约：pointer 拖动、本地持久化、双击复位、右键菜单仍在', () => {
  for (const token of [
    "addEventListener('pointerdown', onSignPointerDown)",
    "addEventListener('pointermove', onSignPointerMove)",
    "addEventListener('pointerup', onSignPointerUp)",
    "addEventListener('dblclick', onSignDoubleClick)",
    "addEventListener('contextmenu', onSignContextMenu)",
    "localStorage.setItem(SIGN_POS_KEY",
    "localStorage.removeItem(SIGN_POS_KEY)",
    'signSavedPos',
    'spg-sign-dragging',
    'touch-action:none',
    'cursor:grab',
  ]) assert.ok(MOUNT.includes(token), '缺少木牌拖动契约：' + token);
  assert.ok(MOUNT.includes('if (signDrag) return;'), '拖动中 placeSign 不能把木牌抢回 pose 位置');
  assert.ok(MOUNT.includes('data-spg-runtime-root'), '运行时根需有 data 标记供隐藏');
});

test('V7 进入旅行世界隐藏页面桌宠：Panels 置 html 属性、壳层 CSS 隐藏 runtime root', () => {
  assert.ok(PANELS.includes("which === 'travel'"), 'Panels 仍需识别 travel');
  assert.ok(PANELS.includes("de.setAttribute('data-spg-travel-open', '1')"), '旅行面板打开时设置 html 标志');
  assert.ok(PANELS.includes("de.removeAttribute('data-spg-travel-open')"), '关闭/切换时清除标志');
  assert.ok(PANELS.includes('which === \'travel\'') && PANELS.includes('[which]'), 'effect 依赖 which');
  assert.ok(SHELL_CSS.includes('html[data-spg-travel-open] [data-spg-runtime-root]'), 'CSS 必须只在旅行打开时隐藏运行时根');
  assert.ok(/display\s*:\s*none\s*!important/.test(SHELL_CSS), '隐藏需 !important（inline/其它规则不能覆盖）');
  assert.ok(!SHELL_CSS.includes('.dsh-pet-root{display:none'), '不要重复隐藏旧 dsh-pet-root（86 已处理）');
});

test('V7 桌面浮窗出门木牌可拖动：pointer 拖动 + 本机记忆 + 双击归中 + 仍可收到 at=away', () => {
  for (const token of [
    "const DSIGN_KEY = 'sharkpig-games:desk-sign-pos-v1'",
    "sign.addEventListener('pointerdown'",
    "sign.addEventListener('pointermove'",
    "sign.addEventListener('dblclick'",
    'pointer-events:auto;cursor:grab;touch-action:none',
    'applyDsPos()',
    'sign.style.display = \'block\'',
  ]) assert.ok(DESKTOP.includes(token), '缺少桌面木牌拖动契约：' + token);
  assert.ok(DESKTOP.includes('window.localStorage.setItem(DSIGN_KEY'), '桌面木牌位置记忆');
  assert.ok(DESKTOP.includes('ev.stopPropagation()'), '拖木牌不能带动整个桌面窗/宠物');
});

test('桌面浮窗位移动作同步：与 86 同一套 5 个 move clips，apply 的 setPose 带 100ms 过渡/非移动清空', () => {
  const m = /const MOVE_ACTIONS = (\[[^\]]*\]);/.exec(DESKTOP);
  assert.ok(m, 'desktop 要有 MOVE_ACTIONS 表');
  const list = JSON.parse(m[1].replace(/'/g, '"'));
  assert.deepEqual(list, [...M.moveActions], 'desktop 与 86 的位移动作表必须一致（walk + 4 段移动 clip）');
  assert.ok(!list.includes('转向-原地转一圈'), '转向不位移，不能进过渡表');
  assert.ok(DESKTOP.includes('const MOVE_TRANSITION_MS = 100;'), '过渡时长 100ms（与 86 的 SPG_WALK_SMOOTH_MS 一致）');
  assert.ok(DESKTOP.includes('function isMoveAction(action)'), '桌面窗要抽统一的 isMoveAction 判定');
  assert.ok(DESKTOP.includes('const moving = !!(snap.intent && isMoveAction(snap.intent.action));'), 'apply 按 snap.intent.action 判位移动作');
  assert.ok(DESKTOP.includes('renderer.setPose(pose, moving ? { transitionMs: MOVE_TRANSITION_MS } : null);'), '移动带过渡，非移动（含离开移动动作）传 null 清掉');
  assert.ok(!DESKTOP.includes("=== 'walk'"), '桌面窗不能残留只认 walk 的特判');
  // 拖拽/抛出的 setPose 仍不传 opts（setPose 会立刻清过渡，不拖慢跟手）。
  assert.ok(DESKTOP.includes('try { renderer.setPose(lastPose); } catch { /* ignore */ }'));
});

test('新运行时无旧 pet 时直接喂：!pet+idle 早退必须给 fly/placing/food 让路，flyNode 在两种收起态都在', () => {
  // 2026-12-25 用户实测：点喂给它后只张嘴没有食物——setWhich(null) 后 !pet+idle 早退 return null，
  // flyNode 从未挂载。此断言锁住修复条件；真 DOM 行为由 test/harness/test.js 的 no-pet 用例兜底。
  assert.ok(PANELS.includes('let virtualPet = false;'), '需标记虚拟锚点，避免早退后新露出 idle chip');
  assert.ok(PANELS.includes('if (!which && st.phase === \'idle\' && !fly && !placing && !food) return null;'),
    'idle 早退必须检查 fly/placing/food 三个瞬时叠层');
  assert.ok(PANELS.includes('virtualPet ? null : mealReady'), '虚拟锚点时不露出领饭/开始专注 chip');
  const closed = PANELS.slice(PANELS.indexOf('// ---------- 收起态小胶囊'), PANELS.indexOf('// ---------- 通用小部件'));
  assert.ok(closed.includes('flyNode'), '收起态 idle 分支要有 flyNode');
  const nonIdle = closed.slice(closed.indexOf('const chipCls'));
  assert.ok(nonIdle.includes('flyNode') && nonIdle.includes('foodNode'), 'focus/break/paused 收起态也要带 flyNode（任何相位喂食都有演出）');
});
