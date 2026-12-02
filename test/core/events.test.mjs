import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EVENT_CAP,
  DAYS_KEEP,
  EVENT_KINDS,
  eventDay,
  appendEvent,
  settleDay,
  addAwayGap,
  pruneDays,
} from '../../core/events.js';

/**
 * 固定本地时刻。用 Date 的本地构造器造时间戳，和 dayKey() 的「本地日」口径一致，
 * 用例因此不依赖真实时钟，换台机器跑也一样。
 */
const at = (y, m, d, hh = 12, mm = 0, ss = 0) => new Date(y, m - 1, d, hh, mm, ss).getTime();

const DAY = '2026-11-29';
const NEXT_DAY = '2026-11-30';

// ---------------------------------------------------------------- 契约常量

test('EVENT_KINDS：22 种、都是字符串、不重复', () => {
  assert.equal(EVENT_KINDS.length, 22);
  assert.equal(new Set(EVENT_KINDS).size, EVENT_KINDS.length);
  for (const k of EVENT_KINDS) assert.equal(typeof k, 'string');
  // WP3 的委托池依赖这两个名字：必须先在名单里，客户端将来上报时才合法
  assert.ok(EVENT_KINDS.includes('pet.drag'));
  assert.ok(EVENT_KINDS.includes('panel.pin'));
  assert.equal(EVENT_CAP, 3000);
  assert.equal(DAYS_KEEP, 365);
});

// ---------------------------------------------------------------- 追加 / 环形淘汰

test('环形淘汰：追加 3005 条后只剩 3000 条，首条是第 6 条', () => {
  let patch = { events: [], seq: 0 };
  const total = EVENT_CAP + 5; // 3005
  for (let i = 1; i <= total; i += 1) {
    patch = appendEvent(patch, 'pet.click', i, at(2026, 11, 29, 9, 0) + i);
  }

  assert.equal(patch.events.length, EVENT_CAP);
  assert.equal(patch.events[0].v, 6); // 第 1–5 条被从最旧的一端切掉
  assert.equal(patch.events[0].s, 6);
  assert.equal(patch.events.at(-1).v, total); // 最新的还在
  assert.equal(patch.seq, total);
});

test('追加：seq 单调递增，且不改入参数组', () => {
  const before = [{ t: at(2026, 11, 29, 8, 0), k: 'app.open', v: null, s: 7 }];
  const snapshot = JSON.parse(JSON.stringify(before));

  const r = appendEvent({ events: before, seq: 7 }, 'app.open', null, at(2026, 11, 29, 9, 0));

  assert.equal(r.seq, 8);
  assert.equal(r.event.s, 8);
  assert.equal(r.event.k, 'app.open');
  assert.equal(r.event.t, at(2026, 11, 29, 9, 0));
  assert.notEqual(r.events, before); // 新数组，不是同一个引用
  assert.deepEqual(before, snapshot); // 入参一个字节都没动
  assert.equal(r.events.length, 2);

  const r2 = appendEvent(r, 'feed', { key: 'snack.rice' }, at(2026, 11, 29, 9, 1));
  assert.equal(r2.seq, 9);
  assert.equal(r2.events.at(-1).s, 9);
  assert.deepEqual(r2.events.at(-1).v, { key: 'snack.rice' });
});

test('追加：seq 脏值/负数回落到 0，序号只进不退', () => {
  assert.equal(appendEvent({ events: [], seq: 'oops' }, 'feed', null, 1).seq, 1);
  assert.equal(appendEvent({ events: [], seq: -5 }, 'feed', null, 1).seq, 1);
  assert.equal(appendEvent({ events: [], seq: NaN }, 'feed', null, 1).seq, 1);
});

// ---------------------------------------------------------------- 聚合

test('settleDay：五类计数 + focusSec 求和 + firstAt/lastAt', () => {
  const events = [
    { t: at(2026, 11, 29, 9, 0), k: 'app.open', v: null },
    { t: at(2026, 11, 29, 9, 5), k: 'app.open', v: null },
    { t: at(2026, 11, 29, 9, 30), k: 'panel.open', v: null },
    { t: at(2026, 11, 29, 9, 31), k: 'panel.open', v: null },
    { t: at(2026, 11, 29, 9, 32), k: 'panel.open', v: null },
    { t: at(2026, 11, 29, 10, 0), k: 'focus.complete', v: { sec: 1500 } },
    { t: at(2026, 11, 29, 10, 30), k: 'focus.complete', v: { sec: 900 } },
    { t: at(2026, 11, 29, 11, 0), k: 'focus.abandon', v: null },
    { t: at(2026, 11, 29, 12, 0), k: 'feed', v: { key: 'snack.rice' } },
    { t: at(2026, 11, 29, 12, 1), k: 'feed', v: { key: 'drink.water' } },
    { t: at(2026, 11, 29, 13, 0), k: 'pet.click', v: null },
    { t: at(2026, 11, 29, 14, 0), k: 'wheel', v: null },
    { t: at(2026, 11, 29, 15, 0), k: 'box.open', v: null },
    // 别的日子：一条都不该算进来
    { t: at(2026, 11, 28, 9, 0), k: 'feed', v: null },
  ];

  const r = settleDay(events, DAY, { awayGaps: [] });

  assert.equal(r.opens, 2);
  assert.equal(r.panels, 3);
  assert.equal(r.rounds, 2);
  assert.equal(r.focusSec, 2400); // 1500 + 900
  assert.equal(r.abandons, 1);
  assert.equal(r.feeds, 2);
  assert.equal(r.pokes, 1);
  assert.equal(r.wheels, 1);
  assert.equal(r.boxes, 1);
  assert.equal(r.night, false);
  assert.equal(r.firstAt, at(2026, 11, 29, 9, 0));
  assert.equal(r.lastAt, at(2026, 11, 29, 15, 0));
});

test('settleDay：focusSec 只认 v.sec 的有限正值，别的种类不贡献时长', () => {
  const events = [
    { t: at(2026, 11, 29, 10, 0), k: 'focus.complete', v: { sec: 60 } },
    { t: at(2026, 11, 29, 10, 1), k: 'focus.complete', v: null }, // 缺 v：计数 +1，时长 +0
    { t: at(2026, 11, 29, 10, 2), k: 'focus.complete', v: { sec: 'abc' } },
    { t: at(2026, 11, 29, 10, 3), k: 'feed', v: { sec: 9999 } }, // 非专注事件不该加时长
  ];
  const r = settleDay(events, DAY);
  assert.equal(r.rounds, 3);
  assert.equal(r.focusSec, 60);
});

test('settleDay：跨天结算保留 prev.awayGaps（离席不能凭空消失）', () => {
  const prev = { awayGaps: [12, 25], focusSec: 999, legacyField: { a: 1 } };

  // 没有任何当天事件（比如事件流已被环形淘汰）时，离席也必须还在
  const empty = settleDay([], DAY, prev);
  assert.deepEqual(empty.awayGaps, [12, 25]);
  assert.notEqual(empty.awayGaps, prev.awayGaps); // 不共享引用，改新对象不污染旧记录
  assert.equal(empty.focusSec, 0); // 已知字段按事件重算，不沿用 prev 的旧值
  assert.deepEqual(empty.legacyField, { a: 1 }); // 未知字段原样保留（向后兼容）

  // 有当天事件时同样要有
  const withNow = settleDay([{ t: at(2026, 11, 29, 10, 0), k: 'feed', v: null }], DAY, prev);
  assert.deepEqual(withNow.awayGaps, [12, 25]);
  assert.equal(withNow.feeds, 1);

  // 入参没被改
  assert.deepEqual(prev.awayGaps, [12, 25]);
});

test('settleDay：跨零点归属——23:59 归当天，次日 00:01 归次日', () => {
  const late = at(2026, 11, 29, 23, 59);
  const early = at(2026, 11, 30, 0, 1);
  const events = [
    { t: late, k: 'feed', v: null },
    { t: early, k: 'wheel', v: null },
  ];

  assert.equal(eventDay(late), DAY);
  assert.equal(eventDay(early), NEXT_DAY);

  const d1 = settleDay(events, DAY);
  assert.equal(d1.feeds, 1);
  assert.equal(d1.wheels, 0);
  assert.equal(d1.lastAt, late);

  const d2 = settleDay(events, NEXT_DAY);
  assert.equal(d2.feeds, 0);
  assert.equal(d2.wheels, 1);
  assert.equal(d2.firstAt, early);
});

test('settleDay：night 只认 00:00–05:00 之间的事件', () => {
  const night = settleDay([{ t: at(2026, 11, 29, 4, 30), k: 'focus.start', v: null }], DAY);
  assert.equal(night.night, true);

  const noon = settleDay([{ t: at(2026, 11, 29, 10, 0), k: 'focus.start', v: null }], DAY);
  assert.equal(noon.night, false);

  const midnight = settleDay([{ t: at(2026, 11, 29, 0, 0), k: 'app.open', v: null }], DAY);
  assert.equal(midnight.night, true);

  const five = settleDay([{ t: at(2026, 11, 29, 5, 0), k: 'app.open', v: null }], DAY);
  assert.equal(five.night, false); // 05:00 整起不算夜里
});

test('settleDay：不计数/未知的种类只进事件流，不动计数器，也不改 prev', () => {
  const prev = { opens: 7, awayGaps: [3] };
  const events = [
    { t: at(2026, 11, 29, 9, 0), k: 'app.hide', v: null },
    { t: at(2026, 11, 29, 9, 1), k: 'dnd.toggle', v: null },
    { t: at(2026, 11, 29, 9, 2), k: 'future.kind', v: { x: 1 } },
  ];
  const r = settleDay(events, DAY, prev);
  assert.equal(r.opens, 0); // 计数按当天事件重算
  assert.equal(r.panels, 0);
  assert.deepEqual(r.awayGaps, [3]);
  assert.deepEqual(prev, { opens: 7, awayGaps: [3] }); // prev 没被改
  assert.equal(r.night, false);
});

test('settleDay：新入名单的 pet.drag / panel.pin 只进事件流、不动计数器', () => {
  // 这两个名字加进 EVENT_KINDS 只是「允许上报」，不改变任何运行时统计行为
  let patch = appendEvent({ events: [], seq: 0 }, 'pet.drag', { from: 'pet', to: 'panel' }, at(2026, 11, 29, 9, 0));
  patch = appendEvent(patch, 'panel.pin', { pinned: true }, at(2026, 11, 29, 9, 1));
  assert.equal(patch.events.length, 2);
  assert.equal(patch.events[0].k, 'pet.drag');
  assert.equal(patch.events[1].k, 'panel.pin');

  const r = settleDay(patch.events, DAY);
  assert.equal(r.opens, 0);
  assert.equal(r.panels, 0);
  assert.equal(r.pokes, 0); // pet.drag 不该混进 pokes
  assert.equal(r.focusSec, 0);
  assert.equal(r.night, false);
  // 但它们仍然是「当天的事件」：首末时间照常更新
  assert.equal(r.firstAt, at(2026, 11, 29, 9, 0));
  assert.equal(r.lastAt, at(2026, 11, 29, 9, 1));
});

test('settleDay：pokes 数点击（pet.click），pet.poke 是彩蛋不计数', () => {
  // 产品口径：days.pokes 只服务 q_count（「我今日点你几次了」），数的是点击；
  // pet.poke 是 M2 的戳猪彩蛋，现在只进事件流，不能混进同一个字段。
  const events = [
    { t: at(2026, 11, 29, 9, 0), k: 'pet.click', v: null },
    { t: at(2026, 11, 29, 9, 1), k: 'pet.click', v: null },
    { t: at(2026, 11, 29, 9, 2), k: 'pet.poke', v: null },
  ];
  const r = settleDay(events, DAY);

  assert.equal(r.pokes, 2); // 只有两次点击
  // pet.poke 一个计数器都不进
  assert.equal(r.opens, 0);
  assert.equal(r.panels, 0);
  assert.equal(r.rounds, 0);
  assert.equal(r.abandons, 0);
  assert.equal(r.feeds, 0);
  assert.equal(r.wheels, 0);
  assert.equal(r.boxes, 0);
  assert.equal(r.focusSec, 0);
});

// ---------------------------------------------------------------- 离席

test('addAwayGap：9 分钟不记、10 分钟记，门槛可配', () => {
  const rec = { awayGaps: [], feeds: 2 };

  const short = addAwayGap(rec, 9);
  assert.deepEqual(short.awayGaps, []); // 差 1 分钟就是不记
  assert.equal(short.feeds, 2); // 其它字段保留
  assert.deepEqual(rec.awayGaps, []); // 入参未动

  const ok = addAwayGap(short, 10);
  assert.deepEqual(ok.awayGaps, [10]); // 正好 10 分钟要记
  assert.deepEqual(short.awayGaps, []); // 上一次的结果也没被改

  assert.deepEqual(addAwayGap({ awayGaps: [4] }, 15).awayGaps, [4, 15]); // 追加到末尾
  assert.deepEqual(addAwayGap(ok, 15, { minMinutes: 20 }).awayGaps, [10]); // 门槛可配
  assert.deepEqual(addAwayGap(ok, 20, { minMinutes: 20 }).awayGaps, [10, 20]); // 含端点
});

test('addAwayGap：非有限分钟数不记账', () => {
  assert.deepEqual(addAwayGap({}, NaN).awayGaps, []);
  assert.deepEqual(addAwayGap({}, undefined).awayGaps, []);
  assert.deepEqual(addAwayGap({ awayGaps: [5] }, Infinity).awayGaps, [5]); // 无限时长是脏值
});

// ---------------------------------------------------------------- 裁剪

test('pruneDays：370 天输入只留最新 365 天', () => {
  const days = {};
  for (let i = 0; i < 370; i += 1) {
    // 用 Date 本地构造 + eventDay 生成键：和业务侧同一套「本地日」口径。
    // 取中午 12 点而不是 0 点：有些时区的夏令时切在零点，0 点可能不存在/被跳过，
    // 那样「换台机器跑也一样」的承诺就不成立了。
    days[eventDay(new Date(2025, 0, 1 + i, 12).getTime())] = { i };
  }
  const keys = Object.keys(days).sort();
  assert.equal(keys.length, 370);

  const kept = pruneDays(days);

  assert.equal(Object.keys(kept).length, DAYS_KEEP);
  assert.equal(kept[keys.at(-1)].i, 369); // 最新的一天在
  assert.equal(kept[keys.at(-DAYS_KEEP)].i, 5); // 保留最后 365 个（索引 5..369）
  assert.equal(kept[keys[0]], undefined); // 最旧的被裁掉
  assert.equal(kept[keys[4]], undefined);
  assert.equal(Object.keys(days).length, 370); // 入参未动
});

test('pruneDays：少于 keep 时原样拷贝，keep=0 时清空', () => {
  const days = { '2026-11-28': { a: 1 }, '2026-11-29': { a: 2 } };
  const same = pruneDays(days);
  assert.deepEqual(same, days);
  assert.notEqual(same, days);
  assert.deepEqual(pruneDays(days, 0), {});
});

// ---------------------------------------------------------------- 兜底

test('空输入兜底：null / undefined / 空数组都不抛异常', () => {
  const e0 = appendEvent();
  assert.equal(e0.events.length, 1);
  assert.equal(e0.seq, 1);
  assert.equal(e0.event.k, '');

  const e1 = appendEvent(null, 'feed', 1, 0);
  assert.equal(e1.seq, 1);
  assert.equal(e1.events.length, 1);

  const s0 = settleDay(null, DAY, null);
  assert.equal(s0.opens, 0);
  assert.equal(s0.focusSec, 0);
  assert.equal(s0.night, false);
  assert.equal(s0.firstAt, null);
  assert.equal(s0.lastAt, null);
  assert.deepEqual(s0.awayGaps, []);

  assert.equal(settleDay(undefined).feeds, 0); // day 缺失 → 没有匹配
  assert.equal(settleDay([], DAY).rounds, 0);

  assert.deepEqual(addAwayGap(null, 10).awayGaps, [10]);
  assert.deepEqual(addAwayGap(undefined, 10, {}).awayGaps, [10]);

  assert.deepEqual(pruneDays(null), {});
  assert.deepEqual(pruneDays(undefined, 5), {});
  assert.deepEqual(pruneDays([], 5), {});

  assert.match(eventDay(undefined), /^\d{4}-\d{2}-\d{2}$/); // 脏时间戳仍返回日期键
  assert.match(eventDay(null), /^\d{4}-\d{2}-\d{2}$/);
});

test('eventDay：数字时间戳与 Date 两种入参等价', () => {
  const ts = at(2026, 11, 29, 9, 0);
  assert.equal(eventDay(ts), DAY);
  assert.equal(eventDay(new Date(ts)), DAY);
});
