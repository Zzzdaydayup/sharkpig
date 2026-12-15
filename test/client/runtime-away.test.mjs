/**
 * S3 出门木牌 / 归来休息 / 菜单收敛的纯函数测试（无真实浏览器）。
 *
 * 加载套路与 runtime-mount.test.mjs 相同：vm 直接跑 86-runtime-mount.js，
 * 沙箱里不提供 DOM/React。加载成功本身就是一条断言——这些函数必须留在
 * 纯逻辑层，不能被 document/location 之类的浏览器对象绑住。
 *
 * 这里只测「快照 → 视图」与「视图 → 菜单 label」两段纯计算；
 * 木牌的真实位置/CSS 动画/右键入口由 design/scene/desktop-sign.png 真机验收。
 *
 * 注意：vm 里的数组/对象来自另一个 realm，deepStrictEqual 会连原型一起比，
 * 所以跨 realm 的返回值一律先 `[...]` / `{ ... }` 摊进本 realm 再断言。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const SOURCE = readFileSync(new URL('../../lib/client/parts/86-runtime-mount.js', import.meta.url), 'utf8');
const SERVER = readFileSync(new URL('../../lib/index.js', import.meta.url), 'utf8');

const sandbox = { console };
sandbox.globalThis = sandbox;
vm.runInNewContext(SOURCE, sandbox, { filename: '86-runtime-mount.js' });
const M = sandbox.SPG_RUNTIME_MOUNT;

/** 构造服务端 core/travel-view.js 的形状：snap.travel.trip。 */
function withTrip(trip) {
  return { travel: { trip } };
}

const IDLE_TRIP = { status: 'idle', day: 0, resting: false, city: null };

test('S3 导出：awayView / menuItemsFor 挂在 SPG_RUNTIME_MOUNT 上，片段仍是普通脚本', () => {
  assert.equal(typeof M, 'object');
  assert.equal(typeof M.awayView, 'function', 'awayView 必须可测');
  assert.equal(typeof M.menuItemsFor, 'function', 'menuItemsFor 必须可测');
  assert.equal(typeof M.menuItems, 'function', '旧入口 menuItems 不能消失');
  assert.doesNotMatch(SOURCE, /^\s*(?:import|export)\b/m, '客户端片段不能出现 import/export');
});

test('awayView：status=away → away；day 与 cityName 原样透传（day 向下取整）', () => {
  const view = M.awayView(withTrip({
    status: 'away',
    day: 3,
    resting: false,
    city: { id: 'kyoto', name: '京都', country: 'JP', continent: 'asia', deep: true },
  }));
  assert.deepEqual({ ...view }, { away: true, sleeping: false, day: 3, cityName: '京都' });

  // 服务端可能给出小数/0/负数/字符串：出门至少是第 1 天，别在木牌上写「第 0 天」。
  assert.equal(M.awayView(withTrip({ status: 'away', day: 3.9 })).day, 3);
  assert.equal(M.awayView(withTrip({ status: 'away', day: 0 })).day, 1);
  assert.equal(M.awayView(withTrip({ status: 'away', day: -2 })).day, 1);
  assert.equal(M.awayView(withTrip({ status: 'away', day: '3' })).day, 1);
  assert.equal(M.awayView(withTrip({ status: 'away' })).day, 1);

  // 出门期间即使 resting=true 也不显示 💤（木牌才是唯一画面）。
  const both = M.awayView(withTrip({ status: 'away', day: 5, resting: true }));
  assert.equal(both.away, true);
  assert.equal(both.sleeping, false, 'away 优先于 resting');

  // city 缺失/类型不对时 cityName 退空串。
  assert.equal(M.awayView(withTrip({ status: 'away', day: 1, city: null })).cityName, '');
  assert.equal(M.awayView(withTrip({ status: 'away', day: 1, city: { name: 5 } })).cityName, '');
});

test('awayView：resting=true 且非 away → sleeping；回家/在家都不算出门', () => {
  const home = M.awayView(withTrip({ status: 'home', day: 2, resting: true, city: { name: '京都' } }));
  assert.deepEqual({ ...home }, { away: false, sleeping: true, day: 0, cityName: '' },
    'home + resting：保留宠物、显示 💤；day/cityName 不参与休息态');

  const idle = M.awayView(withTrip({ status: 'idle', resting: true }));
  assert.equal(idle.sleeping, true, '只要非 away 且 resting 就睡');
  assert.equal(idle.away, false);
  assert.equal(idle.day, 0, '非 away 时 day 归零，避免木牌误读');

  assert.equal(M.awayView(withTrip({ status: 'home', resting: false })).sleeping, false);
  assert.equal(M.awayView(withTrip({ status: 'idle', resting: 'true' })).sleeping, false,
    'resting 只认真正的 boolean');
  assert.equal(M.awayView(withTrip({ status: 'home' })).sleeping, false);
});

test('awayView：脏快照/旧服务端（无 travel）不抛错，返回安全默认', () => {
  const safe = { away: false, sleeping: false, day: 0, cityName: '' };
  for (const dirty of [
    undefined, null, {}, 0, 'x', [],
    { travel: null }, { travel: 'x' }, { travel: 42 }, { travel: [] },
    { travel: {} }, { travel: { trip: null } }, { travel: { trip: [] } },
    { travel: { trip: 'away' } }, { travel: { trip: { status: 42 } } },
    { travel: { trip: { status: 'away', day: '3', city: { name: 5 } } } },
  ]) {
    let got;
    assert.doesNotThrow(() => { got = M.awayView(dirty); }, '脏快照不能抛：' + JSON.stringify(dirty));
    if (dirty && typeof dirty === 'object' && dirty.travel && dirty.travel.trip
      && dirty.travel.trip.status === 'away') {
      // 唯一「脏但确实是 away」的样本：away 保住、day/city 退回安全值。
      assert.equal(got.away, true);
      assert.equal(got.day, 1);
      assert.equal(got.cityName, '');
    } else {
      assert.deepEqual({ ...got }, safe, '非 away 快照必须退成安全默认：' + JSON.stringify(dirty));
    }
  }
  assert.deepEqual({ ...M.awayView(withTrip({ status: 'away', day: 0 })) }, {
    away: true, sleeping: false, day: 1, cityName: '',
  });
});

test('menuItemsFor：出门期间恰好两项且顺序固定（不看 dnd）', () => {
  const away = ['🐷 猪猪食堂', '🍀 旅行'];
  assert.deepEqual([...M.menuItemsFor(false, true)], away);
  assert.deepEqual([...M.menuItemsFor(true, true)], away, '勿扰开着也只留两项');
  assert.deepEqual([...M.menuItemsFor(undefined, true)], away);
  assert.equal(M.menuItemsFor(false, true).length, 2);

  const list = M.menuItemsFor(false, true);
  list.push('污染');
  assert.deepEqual([...M.menuItemsFor(false, true)], away, '每次返回新数组，调用方改不动共享状态');
});

test('menuItemsFor：非 away 是十项；勿扰项跟随 dnd；旧调用 menuItems(dnd) 不变', () => {
  const normal = ['🍅 番茄钟', '🐷 猪猪食堂', '🍀 旅行', '🥊 打鲨猪', '💬 对话', '⚙ 设置', '🔔 勿扰：关', '🌀 碎碎念', '🎬 动作', '⌨️ 敲键盘模式'];
  const dndOn = ['🍅 番茄钟', '🐷 猪猪食堂', '🍀 旅行', '🥊 打鲨猪', '💬 对话', '⚙ 设置', '🔕 勿扰：开', '🌀 碎碎念', '🎬 动作', '⌨️ 敲键盘模式'];

  assert.deepEqual([...M.menuItemsFor(false, false)], normal);
  assert.deepEqual([...M.menuItemsFor(true, false)], dndOn);
  assert.deepEqual([...M.menuItemsFor(false)], normal, 'away 省略 = false，兼容旧调用');
  assert.deepEqual([...M.menuItems(false)], normal);
  assert.deepEqual([...M.menuItems(true)], dndOn);
  assert.equal(M.menuItemsFor(false, false).length, 10);
  assert.equal(M.menuItemKind('🥊 打鲨猪'), 'fight', '菜单项类型必须由文案推导出新加的 fight');
  assert.equal(M.menuItemKind('🔔 勿扰：关'), 'dnd');
  assert.equal(M.menuItemKind('🌀 碎碎念'), 'whisper');
  assert.equal(M.menuItemKind('🎬 动作'), 'actions');
  assert.equal(M.menuItemKind('🍅 番茄钟'), '');
});

test('菜单 label：全部是服务端/挂载层认识的 10 个之一，没有拼写漂移', () => {
  const canonical = M.menuItems(false);
  assert.equal(canonical.length, 10);
  assert.equal(new Set(canonical).size, 10, '十项不能重复');

  // handleLabel（lib/index.js）按这些关键字分支；label 里少了关键字就等于点了没反应。
  for (const keyword of ['番茄钟', '猪猪食堂', '旅行', '对话', '设置', '勿扰']) {
    assert.ok(SERVER.includes(keyword), '服务端 handleLabel 应认识：' + keyword);
    assert.ok(canonical.some((label) => label.includes(keyword)), '十项里缺少服务端关键字：' + keyword);
  }
  // 碎碎念 / 动作 / 打鲨猪是挂载层本地处理（whisper / 动作菜单 / 本体游戏态），不进 /menu/action。
  for (const local of ['碎碎念', '动作', '打鲨猪', '敲键盘']) {
    assert.ok(SOURCE.includes(local), '挂载层应处理：' + local);
    assert.ok(canonical.some((label) => label.includes(local)), '十项里缺少本地项：' + local);
  }

  // 两个状态产出的每个 label 都必须落在固定十项里（勿扰开/关两种文案都算合法）。
  const pool = new Set([...canonical, ...M.menuItems(true)]);
  for (const list of [M.menuItemsFor(false, true), M.menuItemsFor(false, false), M.menuItemsFor(true, false)]) {
    for (const label of list) assert.ok(pool.has(label), '未知菜单 label：' + label);
  }
  // away 的两项必须是「食堂 / 旅行」，且沿用十项里的原顺序（食堂在旅行前）。
  assert.deepEqual([...M.menuItemsFor(false, true)], [canonical[1], canonical[2]]);
  assert.deepEqual({ ...M.awayView(withTrip({ ...IDLE_TRIP, status: 'idle' })) }, {
    away: false, sleeping: false, day: 0, cityName: '',
  });
});

test('awayView 与 menuItemsFor 组合：away → 两项；resting → 十项 + 💤', () => {
  const awayTrip = withTrip({ status: 'away', day: 4, city: { name: '里斯本' } });
  const view = M.awayView(awayTrip);
  assert.equal(view.away, true);
  assert.equal(view.day, 4);
  assert.deepEqual([...M.menuItemsFor(false, view.away)], ['🐷 猪猪食堂', '🍀 旅行']);

  const restTrip = withTrip({ status: 'home', resting: true, city: { name: '里斯本' } });
  const rest = M.awayView(restTrip);
  assert.equal(rest.away, false);
  assert.equal(rest.sleeping, true);
  assert.equal(M.menuItemsFor(false, rest.away).length, 10, '只是休息，不该收敛菜单');
});
