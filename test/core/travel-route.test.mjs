/**
 * test/core/travel-route.test.mjs —— 旅行 V2 路线引擎单测
 *
 * 只测纯函数：不启宿主、不读存档、不联网。
 * `node --test test/core/travel-route.test.mjs`
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ROUTE_HOME, MAX_VIA, ROUTE_COST, ROUTE_TOTAL_MIN, STAMINA_RULES, PHOTO_RULES,
  buildGraph, dijkstra, planRoute, simulateRoute,
} from '../../core/travel-route.js';
import { CITY_LIST, DEEP_CITIES, cityById } from '../../core/cities.js';

const EVENT_CODES = new Set(['depart', 'leg', 'shortcut', 'encounter', 'rest', 'camp', 'photo', 'arrive']);
const RARITIES = new Set(PHOTO_RULES.rarities);

test('建图：12 deep + 88 standard + __home；home 只连 deep，standard 是叶子', () => {
  const graph = buildGraph();
  assert.ok(graph.nodes instanceof Map);
  assert.ok(graph.edges instanceof Map);
  assert.equal(graph.home, ROUTE_HOME);
  assert.equal(graph.nodes.size, 1 + 12 + 88);
  assert.equal(graph.nodes.get(ROUTE_HOME).kind, 'home');
  assert.equal([...graph.nodes.values()].filter((n) => n.kind === 'deep').length, 12);
  assert.equal([...graph.nodes.values()].filter((n) => n.kind === 'standard').length, 88);
  assert.equal(DEEP_CITIES.length, 12);
  assert.equal(CITY_LIST.length, 100);

  // home ↔ deep，cost 4，双向对称
  const homeAdj = graph.edges.get(ROUTE_HOME);
  assert.equal(homeAdj.size, 12);
  for (const [id, edge] of homeAdj) {
    assert.equal(graph.nodes.get(id).kind, 'deep');
    assert.equal(edge.cost, ROUTE_COST.homeToDeep);
    assert.equal(graph.edges.get(id).get(ROUTE_HOME).cost, ROUTE_COST.homeToDeep);
  }

  // 所有边双向同权
  for (const [from, adj] of graph.edges) {
    for (const [to, edge] of adj) {
      const back = graph.edges.get(to).get(from);
      assert.ok(back, `${from}→${to} 缺少反向边`);
      assert.equal(back.cost, edge.cost);
      assert.equal(back.way, edge.way);
    }
  }

  // standard 度 = 1，连到同洲 deep，cost 3
  for (const [id, node] of graph.nodes) {
    if (node.kind !== 'standard') continue;
    const adj = graph.edges.get(id);
    assert.equal(adj.size, 1, `${id} 不是叶子`);
    const [to, edge] = [...adj][0];
    assert.equal(graph.nodes.get(to).kind, 'deep');
    assert.equal(edge.cost, ROUTE_COST.standardToDeep);
    assert.equal(edge.way, 'bus');
  }

  // 同洲 vs 跨洲：成都—京都（同洲，同 tier）比 成都—里斯本（跨洲）便宜
  const same = graph.edges.get('chengdu').get('kyoto').cost;
  const cross = graph.edges.get('chengdu').get('lisbon').cost;
  assert.equal(same, ROUTE_COST.deepToDeep);
  assert.equal(cross, ROUTE_COST.deepToDeep + ROUTE_COST.crossContinent);
  assert.ok(cross > same);
});

test('dijkstra：最短路、同点、不可达、跨洲', () => {
  const graph = buildGraph();

  let r = dijkstra(graph, ROUTE_HOME, 'chengdu');
  assert.equal(r.cost, ROUTE_COST.homeToDeep);
  assert.deepEqual(r.path, [ROUTE_HOME, 'chengdu']);

  // standard 必须经过它的 deep 锚点
  r = dijkstra(graph, ROUTE_HOME, 'xian');
  assert.equal(r.cost, ROUTE_COST.homeToDeep + ROUTE_COST.standardToDeep);
  assert.equal(r.path.length, 3);
  assert.equal(r.path[0], ROUTE_HOME);
  assert.equal(r.path[r.path.length - 1], 'xian');
  assert.equal(graph.nodes.get(r.path[1]).kind, 'deep');

  // 自己到自己
  r = dijkstra(graph, 'xian', 'xian');
  assert.deepEqual(r, { cost: 0, path: ['xian'] });

  // 不可达 / 不存在的节点
  assert.deepEqual(dijkstra(graph, ROUTE_HOME, 'nowhere'), { cost: Infinity, path: [] });
  assert.deepEqual(dijkstra(graph, 'nowhere', ROUTE_HOME), { cost: Infinity, path: [] });
  assert.deepEqual(dijkstra(null, ROUTE_HOME, 'chengdu'), { cost: Infinity, path: [] });

  // 跨洲 deep→deep：直达，不绕路
  r = dijkstra(graph, 'chengdu', 'lisbon');
  assert.deepEqual(r.path, ['chengdu', 'lisbon']);
  assert.equal(r.cost, graph.edges.get('chengdu').get('lisbon').cost);
});

test('planRoute：无 via 走最短路，route 字段齐全', () => {
  assert.equal(MAX_VIA, 2);

  const direct = planRoute({ dest: 'chengdu' });
  assert.equal(direct.ok, true);
  assert.deepEqual(direct.route.nodeIds, [ROUTE_HOME, 'chengdu']);
  assert.deepEqual(direct.route.names, ['家', '成都']);
  assert.equal(direct.route.legs.length, 1);
  assert.equal(direct.route.legs[0].way, 'train');
  assert.equal(direct.route.distance, ROUTE_COST.homeToDeep);
  // 兼容两种读法：route 里和顶层都能拿到
  assert.deepEqual(direct.nodeIds, direct.route.nodeIds);
  assert.equal(direct.legs, direct.route.legs);

  const leaf = planRoute({ dest: 'xian' });
  assert.equal(leaf.ok, true);
  const ids = leaf.route.nodeIds;
  assert.equal(ids[0], ROUTE_HOME);
  assert.equal(ids[ids.length - 1], 'xian');
  assert.equal(leaf.route.names.length, ids.length);
  assert.equal(leaf.route.legs.length, ids.length - 1);
  assert.equal(leaf.route.legs[leaf.route.legs.length - 1].way, 'bus');
  assert.equal(leaf.route.distance, leaf.route.legs.reduce((n, l) => n + l.cost, 0));
  // 每段首尾相接
  for (let i = 0; i < leaf.route.legs.length; i++) {
    assert.equal(leaf.route.legs[i].from, ids[i]);
    assert.equal(leaf.route.legs[i].to, ids[i + 1]);
  }
});

test('planRoute：via 按 home→via[0]→via[1]→dest 顺序拼接', () => {
  const p = planRoute({ dest: 'paris', via: ['chengdu', 'kyoto'] });
  assert.equal(p.ok, true);
  const ids = p.route.nodeIds;

  assert.equal(ids[0], ROUTE_HOME);
  assert.equal(ids[ids.length - 1], 'paris');
  assert.ok(ids.indexOf('chengdu') < ids.indexOf('kyoto'));
  assert.ok(ids.indexOf('kyoto') < ids.indexOf('paris'));
  // 每个 via 恰好出现一次（不折返）
  assert.equal(ids.filter((id) => id === 'chengdu').length, 1);
  assert.equal(ids.filter((id) => id === 'kyoto').length, 1);
  assert.equal(p.route.names[ids.indexOf('chengdu')], '成都');
  assert.equal(p.route.legs.length, ids.length - 1);

  // 有 via 一定不比直达短，且段数更多
  const direct = planRoute({ dest: 'paris' });
  assert.ok(p.route.distance > direct.route.distance);
  assert.ok(p.route.legs.length > direct.route.legs.length);
  // __home 只出现在起点，不会在中途折返
  assert.equal(ids.filter((id) => id === ROUTE_HOME).length, 1);

  // 单个 via 也成立
  const one = planRoute({ dest: 'paris', via: ['chengdu'] });
  assert.equal(one.ok, true);
  assert.ok(one.route.nodeIds.indexOf('chengdu') < one.route.nodeIds.indexOf('paris'));

  // 空 via 等价于无 via
  assert.deepEqual(planRoute({ dest: 'paris', via: [] }).route.nodeIds, direct.route.nodeIds);
});

test('planRoute：bad-via（超 2 个/重复/不存在/非 deep/等于 dest/非数组）', () => {
  const bad = [
    { dest: 'xian', via: ['chengdu', 'kyoto', 'lisbon'] }, // 超过 2 个
    { dest: 'xian', via: ['chengdu', 'chengdu'] }, // 重复
    { dest: 'xian', via: ['nowhere'] }, // 不存在
    { dest: 'xian', via: ['paris'] }, // standard 不能当 via
    { dest: 'chengdu', via: ['chengdu'] }, // 与 dest 相同
    { dest: 'xian', via: 'chengdu' }, // 不是数组
    { dest: 'xian', via: ['chengdu', 42] }, // 含非字符串
    { dest: 'xian', via: [ROUTE_HOME] }, // 家不能当 via
  ];
  for (const input of bad) {
    const r = planRoute(input);
    assert.equal(r.ok, false, JSON.stringify(input));
    assert.equal(r.reason, 'bad-via', JSON.stringify(input));
  }
});

test('planRoute：bad-dest（空/不存在/家/null/数字）', () => {
  const bad = [
    {},
    { dest: '' },
    { dest: 'nowhere' },
    { dest: ROUTE_HOME },
    { dest: null },
    { dest: 42 },
    { dest: {} },
  ];
  for (const input of bad) {
    const r = planRoute(input);
    assert.equal(r.ok, false, JSON.stringify(input));
    assert.equal(r.reason, 'bad-dest', JSON.stringify(input));
  }
  // 无参数也不能抛
  assert.equal(planRoute().ok, false);
});

test('simulateRoute：同 seed 同输入完全一致，且与 now / 入参对象无关', () => {
  const args = {
    dest: 'lisbon',
    via: ['chengdu'],
    style: 'wander',
    choice: 'detour',
    slots: ['snack.corn', 'drink.tea'],
    seed: 'trip-1',
  };
  const a = simulateRoute({ ...args, now: 1 });
  const b = simulateRoute({ ...args, now: 1_900_000_000_000 });
  assert.equal(a.ok, true);
  assert.deepEqual(a, b);

  // 入参对象不被改写
  const snapshot = JSON.parse(JSON.stringify(args));
  simulateRoute(args);
  assert.deepEqual(args, snapshot);

  // 不同 seed 至少有一种不同（不是「seed 无效」）
  const outs = ['s1', 's2', 's3', 's4'].map((seed) => JSON.stringify(simulateRoute({ ...args, seed })));
  assert.ok(new Set(outs).size > 1);
});

test('simulateRoute：结构/事件顺序/中文文案/总时长范围', () => {
  for (const input of [
    { dest: 'xian', seed: 'a1' },
    { dest: 'paris', via: ['chengdu', 'kyoto'], style: 'rush', choice: 'follow', seed: 'a2' },
    { dest: 'sydney', via: ['melbourne'], slots: ['snack.corn'], seed: 'a3' },
  ]) {
    const r = simulateRoute(input);
    assert.equal(r.ok, true);
    assert.ok(Array.isArray(r.events) && r.events.length >= 2);
    assert.ok(Array.isArray(r.photos));
    assert.ok(Number.isInteger(r.stamina));
    assert.ok(r.stamina >= 0 && r.stamina <= STAMINA_RULES.base);
    assert.ok(['clear', 'rain', 'sunset', 'season'].includes(r.weather));
    assert.ok(Number.isInteger(r.totalMin));
    assert.ok(r.totalMin >= ROUTE_TOTAL_MIN.min && r.totalMin <= ROUTE_TOTAL_MIN.max);

    assert.equal(r.events[0].code, 'depart');
    assert.equal(r.events[0].t, 0);
    assert.equal(r.events[r.events.length - 1].code, 'arrive');
    assert.equal(r.events[r.events.length - 1].t, r.totalMin);

    let t = 0;
    for (const e of r.events) {
      for (const key of ['t', 'code', 'cityId', 'label', 'detail', 'val']) {
        assert.ok(key in e, `${e.code} 缺字段 ${key}`);
      }
      assert.ok(EVENT_CODES.has(e.code), `未定义事件 ${e.code}`);
      assert.equal(typeof e.label, 'string');
      assert.ok(e.label.length > 0);
      assert.equal(typeof e.detail, 'string');
      assert.ok(e.detail.length > 0);
      assert.ok(Number.isFinite(e.t));
      assert.ok(e.t >= t, `事件时间倒退：${e.code}`);
      t = e.t;
    }

    assert.equal(r.events.filter((e) => e.code === 'leg').length, r.route.legs.length);
    assert.equal(typeof r.journal, 'string');
    assert.ok(r.journal.startsWith('从家里出发'));
    assert.ok(r.journal.endsWith('。'));
    assert.ok(r.journal.includes('段路'));
    assert.ok(r.journal.includes(`${r.photos.length} 张照片`));
  }
});

test('simulateRoute：照片上限 4、稀有度范围、sceneKey/title 来自城市卡', () => {
  const seen = new Set();
  for (let i = 0; i < 40; i++) {
    const r = simulateRoute({
      dest: 'kyoto',
      via: ['chengdu'],
      slots: ['snack.corn', 'snack.chips', 'drink.tea'],
      seed: `photo-${i}`,
    });
    assert.equal(r.ok, true);
    assert.ok(r.photos.length <= PHOTO_RULES.max);
    const ids = new Set();
    for (const p of r.photos) {
      assert.ok(RARITIES.has(p.rarity));
      assert.equal(typeof p.id, 'string');
      assert.ok(!ids.has(p.id), '照片 id 重复');
      ids.add(p.id);
      const city = cityById(p.cityId);
      assert.ok(city, `照片城市不存在：${p.cityId}`);
      const card = city.cards[0];
      assert.equal(p.sceneKey, card.sceneKey || 'street');
      assert.equal(p.title, card.title);
      assert.equal(typeof p.line, 'string');
      assert.ok(p.line.length > 0);
      seen.add(p.rarity);
    }
    // 每张照片都必须在事件里出现，且 val = 1/2/3（normal/tools/unique）
    const photoEvents = r.events.filter((e) => e.code === 'photo');
    assert.equal(photoEvents.length, r.photos.length);
    const index = { normal: 1, tools: 2, unique: 3 };
    for (let k = 0; k < r.photos.length; k++) {
      assert.equal(photoEvents[k].val, index[r.photos[k].rarity]);
      assert.equal(photoEvents[k].cityId, r.photos[k].cityId);
      assert.equal(photoEvents[k].detail, r.photos[k].title);
    }
  }
  assert.ok(seen.size >= 1);
  assert.ok(seen.has('normal'), '40 趟里一张 normal 都没有');
  assert.ok([...seen].every((r) => RARITIES.has(r)));
});

test('simulateRoute：休息/野宿可触发，体力不为负、恢复值正确', () => {
  const seen = new Set();
  let longest = 0;
  for (let start = 5; start <= 45; start += 5) {
    for (const seed of ['r1', 'r2', 'r3', 'r4']) {
      const r = simulateRoute({ dest: 'paris', via: ['chengdu', 'kyoto'], stamina: start, seed });
      assert.equal(r.ok, true);
      assert.ok(r.stamina >= 0 && r.stamina <= STAMINA_RULES.base);
      longest = Math.max(longest, r.events.length);
      for (const e of r.events) {
        if (e.code !== 'rest' && e.code !== 'camp') continue;
        seen.add(e.code);
        assert.equal(e.val, e.code === 'rest' ? STAMINA_RULES.restRecover : STAMINA_RULES.campRecover);
      }
      // 事件里不出现负数体力/负时间
      for (const e of r.events) assert.ok(e.t >= 0);
    }
  }
  assert.ok(seen.has('rest'), '没有触发休息');
  assert.ok(seen.has('camp'), '没有触发野宿');
  assert.ok(longest > 4);
});

test('simulateRoute：坏输入原样返回 reason（不抛异常）', () => {
  assert.deepEqual(simulateRoute({ dest: 'nowhere' }), { ok: false, reason: 'bad-dest' });
  assert.deepEqual(simulateRoute(), { ok: false, reason: 'bad-dest' });
  assert.deepEqual(simulateRoute({ dest: 'xian', via: ['chengdu', 'kyoto', 'lisbon'] }), { ok: false, reason: 'bad-via' });
  assert.deepEqual(simulateRoute(null), { ok: false, reason: 'bad-dest' });
});

test('simulateRoute：journal 带经由，且段数/距离与 route 一致', () => {
  const r = simulateRoute({ dest: 'paris', via: ['chengdu', 'kyoto'], seed: 'j1' });
  assert.equal(r.ok, true);
  assert.equal(r.journal, `从家里出发，经成都、京都，到巴黎，走了 ${r.route.legs.length} 段路，带回 ${r.photos.length} 张照片。`);
  assert.equal(r.route.distance, r.route.legs.reduce((n, l) => n + l.cost, 0));

  // 无经由时不出现「经」
  const plain = simulateRoute({ dest: 'chengdu', seed: 'j2' });
  assert.equal(plain.journal, `从家里出发，到成都，走了 ${plain.route.legs.length} 段路，带回 ${plain.photos.length} 张照片。`);
  assert.ok(!plain.journal.includes('经'));
});
